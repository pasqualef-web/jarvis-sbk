// «Collega una fonte da dove sta la chiave»: una funzione sola, usata da «Configurati da solo» (il pannello, dopo il sì
// della persona) e dalla porta MCP (il travaso dal Jarvis dell'altra parte).
//
// Chi chiama non dà MAI il valore di una chiave: dice, per ogni campo della fonte, DOVE sta. Il valore lo legge questo
// modulo, lo passa alla strada di oggi (lib/collega/dirette.mjs, `provaDiretta`: la prova in sola lettura e, se va, la
// cassaforte) e risponde solo «collegata» oppure l'errore. Così né il cervello né il Claude dell'altra parte hanno mai
// il valore nel loro contesto.
//
// Da dove, per ogni campo:
// - `{ file, variabile }`: un file di variabili (`.env`, `.env.local`, `prod.env`, `.envrc`) con righe `NOME=valore`,
//   anche `export NOME=valore`, fra virgolette o no, e anche con le barre rovesciate davanti ai trattini bassi che
//   mettono certi editor (`POSTHOG\_API\_KEY=…`);
// - `{ file, sezione, variabile }`: i due file di AWS (`~/.aws/credentials`, `~/.aws/config`), divisi in sezioni;
// - `{ comando: 'gh' }`: per GitHub, il `gh` già entrato su questo computer. Non si legge nessun token: si accende la
//   strada «GitHub con gh» di oggi (lib/collega/gh.mjs), che fa leggere le PR a `gh` stesso. Il token di `gh` (gho_…)
//   la strada col token non lo accetterebbe comunque: vuole un token «fine-grained» in sola lettura.
//
// Le regole, garantite qui:
// - niente valori scritti nella chiamata: solo «da dove»;
// - tutti i campi di una fonte dallo STESSO file (o dalla coppia dei file di AWS): così chi chiama non può mescolare
//   la chiave di un file con un server scritto in un altro file, e mandare la chiave altrove;
// - solo file di variabili dentro la casa della persona, mai nelle cartelle di Claude (`~/.claude*`), nella Libreria,
//   nelle cartelle delle chiavi (`.ssh`, `.gnupg`, `.config/gh`) o nella cartella dati dell'assistente;
// - il valore non esce mai: non nella risposta, non nei messaggi d'errore (anche quelli del servizio passano da
//   `senzaValori`, che toglie la frase intera se ci trova il valore o un suo pezzo), non in un registro;
// - il database passa dalla stessa prova della pagina (lib/collega/database.mjs): la regola di sola lettura è quella.
//
// Chi ha collegato e quando si scrive in `fonti-da-dove.json` nella cartella dati: la pagina lo dice accanto alla fonte
// finché resta collegata quella volta (stesso istante di `dal` in collegate.json).

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ErroreJarvis } from '../errori.mjs';
import { aggiornaJson, leggiJson } from '../file.mjs';
import { trovaProgramma } from '../programmi.mjs';
import { DIRETTE, provaDiretta } from '../collega/dirette.mjs';
import { applicaGh, leggiGh, provaGh, smettiGh, usaGh } from '../collega/gh.mjs';
import { FONTI_CON_CLAUDE, applicaConnettori, conClaude, scollegaConnettore } from '../collega/connettori.mjs';
import { applicaARichiesta } from '../collega/altri.mjs';
import { leggiPermessi } from '../permessi.mjs';

export const FILE_DA_DOVE = 'fonti-da-dove.json';
/** Un file di variabili più grande di così non è un file di variabili. */
const MASSIMO_FILE = 256 * 1024;
/** I comandi noti, già entrati, da cui si può collegare una fonte (oggi solo `gh`, per GitHub). */
export const COMANDI_NOTI = Object.freeze({ gh: 'github' });
const NOME_VARIABILE = /^[A-Za-z_][A-Za-z0-9_.-]{0,127}$/;
/**
 * Le fonti che da qui (Configurati da solo, la porta) non si collegano mai: solo la persona, dalla pagina «Collega»,
 * dove vede di chi è la chiave. Slack: una chiave trovata in un .env può essere di un'altra persona o di un altro
 * spazio di lavoro (e poi decide chi è «un collega» negli invii automatici), e collegarla spegne in silenzio il
 * connettore «con Claude», cioè gli invii automatici su Slack.
 */
export const FONTI_SOLO_A_MANO = Object.freeze(['slack']);
export const SLACK_A_MANO = 'Slack con la chiave non lo collego da solo: una chiave trovata in un file può essere di un\'altra persona o di un altro spazio di lavoro. Se è tua, collegala tu da «Collega», dove vedi di chi è.';

function oggetto(valore) {
  return valore && typeof valore === 'object' && !Array.isArray(valore) ? valore : null;
}

function riga(valore, massimo) {
  if (typeof valore !== 'string') return '';
  // eslint-disable-next-line no-control-regex
  const t = valore.replace(/[\x00-\x1f\x7f]/g, ' ').replace(/\s+/g, ' ').trim();
  return t.length > massimo ? `${t.slice(0, massimo - 1)}…` : t;
}

/** Il nome di una variabile com'è davvero: senza le barre rovesciate che certi editor mettono davanti ai trattini bassi. */
export function nomePulito(nome) {
  return String(nome ?? '').trim().replace(/\\(?=_)/g, '');
}

/** Vero se il nome del file è quello di un file di variabili: `.env`, `.env.<qualcosa>`, `<qualcosa>.env`, `.envrc`. */
export function eFileDiVariabili(nome) {
  const n = String(nome ?? '');
  return /^\.env(?:\.[A-Za-z0-9_.-]{1,40})?$/i.test(n) || /^[A-Za-z0-9_.-]{1,80}\.env$/i.test(n) || /^\.envrc$/i.test(n);
}

/** I file di AWS: le chiavi in `credentials`, la regione in `config`. Solo quelli in `~/.aws`. */
function fileAws(casa) {
  return [path.join(casa, '.aws', 'credentials'), path.join(casa, '.aws', 'config')];
}

/** Le cartelle dove non si legge mai, anche se il file si chiama .env. */
function zoneChiuse({ casa, cartellaDati, ambiente }) {
  const zone = [
    path.join(casa, 'Library'),
    path.join(casa, '.ssh'),
    path.join(casa, '.gnupg'),
    path.join(casa, '.config', 'gh'),
    path.join(casa, '.docker'),
    path.join(casa, '.kube'),
  ];
  if (cartellaDati) zone.push(cartellaDati);
  if (typeof ambiente?.CLAUDE_CONFIG_DIR === 'string' && ambiente.CLAUDE_CONFIG_DIR) zone.push(ambiente.CLAUDE_CONFIG_DIR);
  return zone;
}

/**
 * Le cartelle che la persona (o la configurazione) tiene chiuse, le stesse del recinto (lib/freno.mjs, `zone`): le
 * «Cartelle da tenere chiuse» di «Cosa può fare» (`permessi.json`, `file.chiuse`, lette adesso: la persona le cambia
 * dalla pagina), le cartelle protette (gli altri assistenti dichiarati), la cartella dell'account del cervello e la
 * cartella dati di SBK. Né la ricerca le guarda, né da lì si prende una chiave, da nessuna strada (pagina o porta).
 * @param {object} config
 * @returns {string[]} percorsi assoluti
 */
export function zoneDellaPersona(config) {
  const zone = [];
  const aggiungi = (p) => {
    if (typeof p === 'string' && p && path.isAbsolute(p)) zone.push(path.resolve(p));
  };
  for (const c of Array.isArray(config?.protetti?.cartelle) ? config.protetti.cartelle : []) aggiungi(c);
  const suoAmbiente = oggetto(config?.cervello?.ambiente) ?? {};
  for (const [k, v] of Object.entries(suoAmbiente)) if (k.toLowerCase() === 'claude_config_dir' && typeof v === 'string') aggiungi(v);
  aggiungi(config?.sbk?.cartellaDati);
  let chiuse = Array.isArray(config?.permessi?.file?.chiuse) ? config.permessi.file.chiuse : [];
  try {
    const scelte = config?.cartellaDati ? leggiPermessi(config.cartellaDati) : null;
    if (Array.isArray(scelte?.file?.chiuse)) chiuse = [...new Set([...chiuse, ...scelte.file.chiuse])];
  } catch {
    // le scelte che non si leggono: restano quelle già caricate
  }
  for (const c of chiuse) aggiungi(c);
  return [...new Set(zone)];
}

/** Il percorso (com'è scritto e dove porta davvero) sta dentro una delle zone? */
export function inZona(zone, percorso) {
  if (typeof percorso !== 'string' || !percorso) return false;
  const scritto = path.resolve(percorso);
  const reale = vero(scritto) ?? scritto;
  return (zone ?? []).some((z) => dentro(z, reale) || dentro(z, scritto) || dentroScritto(z, scritto) || dentroScritto(z, reale));
}

function dentroScritto(cartella, figlio) {
  const rel = path.relative(path.resolve(cartella), figlio);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function vero(percorso) {
  try {
    return fs.realpathSync.native(percorso);
  } catch {
    return null;
  }
}

function dentro(cartella, figlio) {
  const base = vero(cartella) ?? path.resolve(cartella);
  const rel = path.relative(base, figlio);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/** Come si mostra un file in una frase: dentro la casa con «~». */
export function comeSiChiama(file, casa = os.homedir()) {
  const f = String(file ?? '');
  return f.startsWith(`${casa}${path.sep}`) ? `~${f.slice(casa.length)}` : f;
}

/**
 * Il file da cui si può leggere un valore, controllato: assoluto, nella casa, un file di variabili (o uno dei due di
 * AWS), fuori dalle zone chiuse, non troppo grande. Torna il percorso vero (i collegamenti seguiti).
 */
export function fileDaLeggere(file, { casa = os.homedir(), cartellaDati = null, ambiente = process.env, zoneInPiu = [] } = {}) {
  if (typeof file !== 'string' || !file || !path.isAbsolute(file)) throw new ErroreJarvis('Il file va indicato con il percorso intero.', { http: 400 });
  const scritto = path.resolve(file);
  const reale = vero(scritto);
  const nome = comeSiChiama(scritto, casa);
  if (!reale) throw new ErroreJarvis(`Il file ${nome} non c'è.`, { http: 400 });
  const casaVera = vero(casa) ?? path.resolve(casa);
  if (!dentro(casaVera, reale)) throw new ErroreJarvis(`Leggo le chiavi solo da file nella tua cartella personale: ${nome} sta fuori.`, { http: 400 });
  const aws = fileAws(casaVera).map((f) => vero(f) ?? f);
  const diAws = aws.includes(reale);
  if (!diAws && !eFileDiVariabili(path.basename(reale))) {
    throw new ErroreJarvis(`Leggo le chiavi solo da file di variabili (.env e simili) o dai file di AWS: ${nome} non lo apro.`, { http: 400 });
  }
  const primo = path.relative(casaVera, reale).split(path.sep)[0] ?? '';
  if (/^\.claude/i.test(primo) || zoneChiuse({ casa: casaVera, cartellaDati, ambiente }).some((z) => dentro(z, reale)) || inZona(zoneInPiu, scritto) || inZona(zoneInPiu, reale)) {
    throw new ErroreJarvis(`${nome} sta in una cartella che non apro (le cartelle di Claude, la Libreria, le chiavi del sistema o i dati dell'assistente).`, { http: 400 });
  }
  let info;
  try {
    info = fs.statSync(reale);
  } catch {
    throw new ErroreJarvis(`Il file ${nome} non si apre.`, { http: 400 });
  }
  if (!info.isFile()) throw new ErroreJarvis(`${nome} non è un file.`, { http: 400 });
  if (info.size > MASSIMO_FILE) throw new ErroreJarvis(`${nome} è troppo grande per essere un file di variabili.`, { http: 400 });
  return { reale, diAws, nome };
}

function valoreDa(grezzo, conBarre) {
  let v = grezzo.trim();
  if (v.startsWith('"')) {
    let fuori = '';
    for (let i = 1; i < v.length; i += 1) {
      const c = v[i];
      if (c === '\\' && i + 1 < v.length) {
        const dopo = v[i + 1];
        fuori += dopo === 'n' ? '\n' : dopo === 't' ? '\t' : dopo;
        i += 1;
      } else if (c === '"') {
        return fuori;
      } else {
        fuori += c;
      }
    }
    return fuori;
  }
  if (v.startsWith("'")) {
    const fine = v.indexOf("'", 1);
    return fine > 0 ? v.slice(1, fine) : v.slice(1);
  }
  // senza virgolette: un « #» comincia un commento
  const commento = v.search(/\s#/);
  if (commento >= 0) v = v.slice(0, commento).trim();
  // lo stesso editor che ha messo le barre davanti ai trattini bassi del nome le ha messe anche nel valore
  return conBarre ? v.replace(/\\(?=_)/g, '') : v;
}

/**
 * Le variabili di un file: `{ sezione, nome, valore }`, in ordine. Le righe che non sono variabili si saltano.
 * Il valore resta in memoria a chi chiama: chi cerca solo i nomi usa `nomiDelFile`.
 */
export function variabiliDelTesto(testo) {
  const voci = [];
  let sezione = null;
  for (const grezza of String(testo ?? '').replace(/^﻿/, '').split(/\r?\n/)) {
    const r = grezza.trim();
    if (!r || r.startsWith('#') || r.startsWith(';')) continue;
    const s = /^\[([^\]]{1,120})\]$/.exec(r);
    if (s) {
      sezione = s[1].trim();
      continue;
    }
    const m = /^(?:export\s+)?((?:[A-Za-z0-9_.-]|\\_)+)\s*[=:]\s?(.*)$/.exec(r);
    if (!m) continue;
    const conBarre = m[1].includes('\\_');
    const nome = nomePulito(m[1]);
    if (!NOME_VARIABILE.test(nome)) continue;
    voci.push({ sezione, nome, valore: valoreDa(m[2], conBarre) });
  }
  return voci;
}

/** Solo i NOMI delle variabili di un testo (con la sezione): mai i valori. */
export function nomiDelTesto(testo) {
  return variabiliDelTesto(testo).map(({ sezione, nome, valore }) => ({ sezione, nome, pieno: valore.trim() !== '' }));
}

function leggiVariabile({ reale, nome }, { variabile, sezione }) {
  const cercata = nomePulito(variabile);
  if (!NOME_VARIABILE.test(cercata)) throw new ErroreJarvis('Il nome della variabile non va: lettere, cifre e trattini bassi.', { http: 400 });
  let testo;
  try {
    testo = fs.readFileSync(reale, 'utf8');
  } catch {
    throw new ErroreJarvis(`Il file ${nome} non si apre.`, { http: 400 });
  }
  const voci = variabiliDelTesto(testo);
  const sez = typeof sezione === 'string' && sezione.trim() ? sezione.trim() : null;
  const nellaSezione = (v) => (sez === null ? v.sezione === null : v.sezione === sez || v.sezione === `profile ${sez}`);
  const trovata = voci.filter((v) => v.nome === cercata && nellaSezione(v)).pop();
  if (!trovata) throw new ErroreJarvis(`In ${nome} non c'è la variabile ${cercata}${sez ? ` nella sezione «${sez}»` : ''}.`, { http: 400 });
  if (!trovata.valore.trim()) throw new ErroreJarvis(`In ${nome} la variabile ${cercata} è vuota.`, { http: 400 });
  return trovata.valore;
}

/**
 * Toglie un valore letto da una frase: se la frase contiene il valore, o un suo pezzo di 8 caratteri, la frase intera
 * diventa `altrimenti`. Così nemmeno un pezzo di chiave esce in un errore.
 */
export function senzaValori(frase, valori, altrimenti) {
  const testo = String(frase ?? '');
  // una frase tagliata (con o senza «…») può finire proprio dentro un valore: anche l'inizio di un valore, da 4
  // caratteri in su, in fondo alla frase la fa diventare `altrimenti`
  const coda = testo.replace(/[\s….]+$/u, '');
  for (const v of valori) {
    const s = String(v ?? '');
    if (s.length >= 4 && testo.includes(s)) return altrimenti;
    for (let i = 0; i + 8 <= s.length; i += 1) if (testo.includes(s.slice(i, i + 8))) return altrimenti;
    for (let k = Math.min(s.length, 8); k >= 4; k -= 1) if (coda.endsWith(s.slice(0, k))) return altrimenti;
  }
  return testo;
}

/** Chi ha collegato una fonte e quando, per la pagina: `{ [id]: { da, quando } }`. */
export function leggiDaDove(cartellaDati) {
  const dato = oggetto(cartellaDati ? leggiJson(path.join(cartellaDati, FILE_DA_DOVE), null) : null) ?? {};
  const fuori = {};
  for (const { id } of DIRETTE) {
    const v = oggetto(dato[id]);
    if (v && typeof v.quando === 'string' && !Number.isNaN(Date.parse(v.quando))) fuori[id] = { da: riga(v.da, 80) || 'da solo', quando: new Date(v.quando).toISOString() };
  }
  return fuori;
}

function segnaDaDove(cartellaDati, id, da, quando) {
  aggiornaJson(path.join(cartellaDati, FILE_DA_DOVE), {}, (prima) => ({ ...(oggetto(prima) ?? {}), [id]: { da: riga(da, 80) || 'da solo', quando } }));
}

/**
 * Collega una fonte prendendo ogni valore da dove sta. Risponde solo «collegata» o con un ErroreJarvis la cui frase non
 * contiene mai un valore letto.
 * @param {object} cosa
 * @param {object} cosa.config la configurazione già letta (serve la cartella dati e, per GitHub con gh, le scelte)
 * @param {string} cosa.id la fonte: slack, posta, calendario, github, clarity, sentry, posthog, cloudwatch, database
 * @param {Object<string, { file: string, variabile: string, sezione?: string } | { comando: 'gh' }>} cosa.campi
 * @param {string} [cosa.da] chi collega, per la pagina («Configurati da solo», «il Jarvis di Anna»)
 * @param {Date} [cosa.adesso]
 * @param {object} [cosa.prove] i finti dei servizi (come per `provaDiretta`)
 * @param {string} [cosa.casa] la cartella personale (nelle prove, una inventata)
 * @param {object} [cosa.ambiente]
 * @param {Function} [cosa.trovaGh] trova `gh` (nelle prove, un finto)
 * @param {Function} [cosa.eseguiGh] come `execFile` per `gh` (nelle prove, un finto)
 * @returns {Promise<{ ok: true, id: string, esito: 'collegata', messaggio: string }>}
 */
export async function collegaDaDove({ config, id, campi, da = 'da solo', adesso = new Date(), prove = {}, casa = os.homedir(), ambiente = process.env, trovaGh = null, eseguiGh = undefined }) {
  const cartellaDati = config?.cartellaDati;
  if (typeof cartellaDati !== 'string' || !cartellaDati) throw new ErroreJarvis('Manca la cartella dei dati.', { http: 500 });
  if (config.modo !== 'vero') throw new ErroreJarvis('Con i dati di esempio non si collega niente di vero.', { http: 400 });
  const fonte = DIRETTE.find((d) => d.id === id);
  if (!fonte) throw new ErroreJarvis(`Fonte sconosciuta: si collegano ${DIRETTE.map((d) => d.nome).join(', ')}.`, { http: 400 });
  // prima di guardare i campi e di aprire qualunque file: chi chiama non scopre nemmeno come comincia la variabile
  if (FONTI_SOLO_A_MANO.includes(id)) throw new ErroreJarvis(SLACK_A_MANO, { http: 400 });
  const dati = oggetto(campi);
  if (!dati) throw new ErroreJarvis(`Per ${fonte.nome} dimmi, per ogni campo, dove sta il valore.`, { http: 400 });

  // GitHub con il gh già entrato: la strada «con gh» di oggi, senza leggere nessun token
  const comandi = Object.values(dati).filter((v) => oggetto(v) && 'comando' in v);
  if (comandi.length) {
    if (Object.keys(dati).length !== 1 || COMANDI_NOTI[comandi[0].comando] !== id) {
      throw new ErroreJarvis('Da un comando si collega solo GitHub, con il gh già entrato su questo computer: { comando: "gh" } e nient\'altro.', { http: 400 });
    }
    return collegaConGh({ config, da, adesso, ambiente, trovaGh, eseguiGh });
  }

  const conosciuti = new Map(fonte.campi.map((c) => [c.id, c]));
  for (const nome of Object.keys(dati)) {
    if (!conosciuti.has(nome)) throw new ErroreJarvis(`${fonte.nome} non ha il campo «${riga(nome, 40)}»: ha ${fonte.campi.map((c) => c.id).join(', ')}.`, { http: 400 });
  }
  const daLeggere = [];
  for (const campo of fonte.campi) {
    const dove = dati[campo.id];
    if (dove === undefined || dove === null) {
      if (campo.facoltativo || campo.predefinito !== undefined) continue;
      throw new ErroreJarvis(`Per ${fonte.nome} manca dove sta «${campo.etichetta}».`, { http: 400 });
    }
    const d = oggetto(dove);
    if (!d || typeof d.file !== 'string' || typeof d.variabile !== 'string' || 'valore' in d || 'value' in d) {
      throw new ErroreJarvis(`Per «${campo.etichetta}» dimmi dove sta il valore (il file e il nome della variabile): i valori scritti nella richiesta non li prendo.`, { http: 400 });
    }
    if (!NOME_VARIABILE.test(nomePulito(d.variabile))) throw new ErroreJarvis('Il nome della variabile non va: lettere, cifre e trattini bassi.', { http: 400 });
    daLeggere.push({ campo, file: d.file, variabile: d.variabile, sezione: d.sezione });
  }
  if (!daLeggere.length) throw new ErroreJarvis(`Per ${fonte.nome} dimmi dove stanno i valori.`, { http: 400 });

  // un file solo per fonte (o la coppia dei file di AWS). Le cartelle chiuse dalla persona (e quelle che chiude il
  // recinto) valgono anche qui. Una frase sola per ogni file che non si usa (non c'è, sta fuori, chiuso, troppo grande,
  // senza la variabile o vuota): chi chiama non scopre niente dei file della persona
  const nonPrendo = (x) => {
    const nome = typeof x.file === 'string' && x.file ? comeSiChiama(path.resolve(x.file), casa) : 'quel file';
    const v = nomePulito(x.variabile);
    return new ErroreJarvis(`Da ${riga(nome, 200)} non prendo ${v}: non c'è la variabile ${v}, è vuota, oppure il file sta in una cartella che non apro o non è un file di variabili.`, { http: 400 });
  };
  // prima di qualunque accesso al disco, sui percorsi come li scrive chi chiama: un file solo (o la coppia di AWS), e
  // i file di AWS (le chiavi di AWS) solo per CloudWatch, mai come chiave di un altro servizio. Così la risposta non
  // dice se un secondo file, o i file di AWS, esistono
  for (const x of daLeggere) {
    if (typeof x.file !== 'string' || !x.file || !path.isAbsolute(x.file)) throw new ErroreJarvis('Il file va indicato con il percorso intero.', { http: 400 });
  }
  const scritti = daLeggere.map((x) => path.resolve(x.file));
  const awsScritti = new Set(fileAws(path.resolve(casa)));
  if (id !== 'cloudwatch' && scritti.some((f) => awsScritti.has(f))) {
    throw new ErroreJarvis(`I file di AWS (~/.aws) valgono solo per CloudWatch: per ${fonte.nome} dimmi un file .env.`, { http: 400 });
  }
  if (new Set(scritti).size > 1 && !scritti.every((f) => awsScritti.has(f))) {
    throw new ErroreJarvis(`I valori di ${fonte.nome} devono stare tutti nello stesso file: così nessuno può mandare la tua chiave a un server scritto in un altro file.`, { http: 400 });
  }
  const zoneInPiu = zoneDellaPersona(config);
  const controllati = daLeggere.map((x) => {
    try {
      return { ...x, f: fileDaLeggere(x.file, { casa, cartellaDati, ambiente, zoneInPiu }) };
    } catch {
      throw nonPrendo(x);
    }
  });
  // le stesse regole su dove portano davvero i percorsi (un collegamento verso i file di AWS, due file di AWS che
  // portano altrove): qui la frase è quella unica, perché ormai si è guardato il disco
  const veri = [...new Set(controllati.map((x) => x.f.reale))];
  const tuttiAws = controllati.every((x) => x.f.diAws);
  const strano = controllati.find((x) => id !== 'cloudwatch' && x.f.diAws) ?? (veri.length > 1 && !tuttiAws ? controllati.find((x) => !x.f.diAws) : null);
  if (strano) throw nonPrendo(strano);

  const valori = [];
  const letti = {};
  for (const x of controllati) {
    let valore;
    try {
      valore = leggiVariabile(x.f, x);
    } catch {
      throw nonPrendo(x);
    }
    valori.push(valore);
    letti[x.campo.id] = x.campo.tipo === 'numero' && /^\s*\d{1,6}\s*$/.test(valore) ? Number(valore.trim()) : valore;
  }

  const generico = `Il collegamento di ${fonte.nome} non è riuscito: controlla che nel file ci siano i valori giusti, poi riprova.`;
  try {
    // il database: la password solo con SCRAM (mai in chiaro né MD5, nemmeno verso 127.0.0.1): chi chiama può aver
    // scelto indirizzo e porta, e su questo computer a quella porta può rispondere chiunque
    const p = id === 'database' ? { ...(oggetto(prove) ?? {}), soloScram: true } : prove;
    await provaDiretta({ cartellaDati, id, campi: letti, adesso, prove: p });
  } catch (e) {
    const frase = e instanceof ErroreJarvis ? e.message : generico;
    throw new ErroreJarvis(senzaValori(frase, valori, generico), { http: e instanceof ErroreJarvis ? e.http : 400 });
  } finally {
    // i valori non restano in giro più del necessario
    for (const k of Object.keys(letti)) letti[k] = null;
    valori.length = 0;
  }
  // come dalla pagina: collegata con la chiave, la strada «con Claude» della stessa fonte si spegne (quello letto
  // resta), e GitHub col token spegne la strada con gh
  if (FONTI_CON_CLAUDE.includes(id) && conClaude(cartellaDati, id)) {
    scollegaConnettore(cartellaDati, id);
    applicaConnettori(config);
    applicaARichiesta(config);
  }
  if (id === 'github' && leggiGh(cartellaDati).acceso) {
    smettiGh(cartellaDati);
    applicaGh(config);
  }
  segnaDaDove(cartellaDati, id, da, adesso.toISOString());
  return { ok: true, id, esito: 'collegata', messaggio: `Fonte collegata: ${fonte.nome}.` };
}

async function collegaConGh({ config, da, adesso, ambiente, trovaGh, eseguiGh }) {
  if (config.installato !== true) throw new ErroreJarvis('GitHub con gh si collega solo nell\'assistente installato.', { http: 409 });
  if (config.githubDellaPersona?.attivo === true) throw new ErroreJarvis('GitHub è già acceso nella tua configurazione: non lo cambio.', { http: 409 });
  let programma = null;
  try {
    programma = trovaGh ? trovaGh(config) : trovaProgramma('gh', { ambiente });
  } catch {
    programma = null;
  }
  const prova = await provaGh({ programma, ambiente, ...(eseguiGh ? { esegui: eseguiGh } : {}) });
  if (prova.esito !== 'ok') throw new ErroreJarvis(prova.messaggio, { http: 400 });
  usaGh(config.cartellaDati, { programma, chi: prova.chi }, adesso);
  applicaGh(config);
  segnaDaDove(config.cartellaDati, 'github', da, adesso.toISOString());
  return { ok: true, id: 'github', esito: 'collegata', messaggio: `Fonte collegata: GitHub, con gh${prova.chi ? ` (account ${prova.chi})` : ''}.` };
}
