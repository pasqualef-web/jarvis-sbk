// Il travaso dal proprio Jarvis (o da un altro orchestratore) attraverso la porta MCP: le fonti che l'assistente sa
// collegare, i connettori che l'altra parte usa, e il collegamento di una fonte «da dove sta la chiave».
//
// Punto fermo: le chiavi le prende il programma, mai un modello. Né il cervello dell'assistente né il Claude
// dell'altra parte vedono il valore di una chiave:
// - `fontiPerLaPorta` dà solo i NOMI dei campi che servono e se la fonte è già collegata, mai valori;
// - `riceviConnettori` tiene solo nome, tipo e indirizzo (o il nome del programma) dei connettori dell'altra parte:
//   intestazioni, variabili, token e argomenti non entrano;
// - `collegaFonte` riceve solo «da dove» (un file e il nome della variabile, o un comando noto già autenticato): il
//   valore lo legge il processo della porta e lo passa alla strada che usa la pagina quando si collega una fonte a
//   mano (cassaforte + prova in sola lettura). Quella lettura sta in lib/configura/da-dove.mjs (`collegaDaDove`, la
//   stessa di «Configurati da solo»): qui c'è l'aggancio, con l'interruttore «può collegarmi le fonti».

import os from 'node:os';
import path from 'node:path';
import { ErroreJarvis } from '../errori.mjs';
import { recintoDisponibile } from '../recinto.mjs';
import { aggiornaJson, aggiungiRiga, leggiJson } from '../file.mjs';
import { DIRETTE, credenzialiDi, scollegaDiretta, statoDirette } from '../collega/dirette.mjs';
import { interrogaDatabase } from '../collega/database.mjs';
import { CONNETTORI, conClaude } from '../collega/connettori.mjs';
import { leggiGh } from '../collega/gh.mjs';
import { cartellaArrivi, leggiPorta, slug } from './cassetta.mjs';
import { togliSegreti } from './segreti.mjs';

const MASSIMO_CONNETTORI = 100;
const MASSIMO_ORIGINI_CONNETTORI = 20;
const TIPI_CONNETTORE = ['http', 'sse', 'stdio'];
const oggetto = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : null);

function riga(valore, massimo) {
  if (typeof valore !== 'string') return '';
  // eslint-disable-next-line no-control-regex
  const t = valore.replace(/[\x00-\x1f\x7f]/g, ' ').replace(/\s+/g, ' ').trim();
  return t.length > massimo ? t.slice(0, massimo) : t;
}

const fileConnettori = (c) => path.join(cartellaArrivi(c), 'connettori.json');
const fileRegistro = (c) => path.join(cartellaArrivi(c), 'registro.jsonl');

const nomeSenzaSegreti = (nome) => riga(togliSegreti(riga(nome, 80)).testo, 80);

export const SLACK_SOLO_DALLA_PAGINA = 'Slack con la chiave non lo collego da qui: una chiave trovata in un file può essere di un altro spazio di lavoro. Se è la tua, collegala tu nella pagina dell\'assistente, in Collega, dove vedi di chi è.';
export const SENZA_RECINTO = 'Su questo computer le fonti dalla porta non si collegano: manca il recinto del sistema che tiene il cervello lontano dalle chiavi. Si collegano a mano, in Collega.';

/** Vero se `cartellaDati` è quella dell'assistente installato (o della sua variante di prova) nella casa della persona. */
export function datiDellInstallato(config, cartellaDati, casa = os.homedir(), piattaforma = process.platform) {
  if (oggetto(config)?.installato !== true || typeof cartellaDati !== 'string') return false;
  const base = piattaforma === 'win32' ? process.env.LOCALAPPDATA : path.join(casa ?? os.homedir(), 'Library', 'Application Support');
  if (!base) return false;
  const vera = path.resolve(cartellaDati);
  return ['Assistente AI', 'Assistente AI Prova'].some((n) => vera === path.join(base, n, 'dati'));
}

async function facoltativo(percorso) {
  try {
    return await import(percorso);
  } catch (e) {
    if (e?.code === 'ERR_MODULE_NOT_FOUND') return null;
    throw e;
  }
}

// «collega una fonte da dove sta la chiave» e il segno «da chi e quando»: lib/configura/da-dove.mjs. In una versione
// che non lo porta, la porta risponde «non ancora disponibile».
const daDove = await facoltativo('../configura/da-dove.mjs');

/**
 * Le fonti che l'assistente sa collegare per la strada diretta (quelle di Collega), con i NOMI dei campi che servono e
 * se sono già collegate (e da chi). Mai valori, nemmeno il nome del conto collegato.
 */
export function fontiPerLaPorta(cartellaDati) {
  const stato = statoDirette(cartellaDati);
  const da = fontiDaPerLaPagina(cartellaDati, stato);
  // Slack con la chiave non si collega dalla porta (vedi SLACK_SOLO_DALLA_PAGINA): non si propone nemmeno
  return DIRETTE.filter((d) => d.id !== 'slack').map((d) => ({
    id: d.id,
    nome: d.nome,
    campi: d.campi.map((c) => ({ id: c.id, etichetta: c.etichetta, segreto: c.segreto === true, facoltativo: c.facoltativo === true || c.predefinito !== undefined })),
    collegata: stato[d.id]?.collegata === true,
    collegataDa: da[d.id] ?? null,
  }));
}

/** Chi ha collegato le fonti collegate adesso e quando: `{ [id]: { nome, quando } }` (vuoto senza da-dove). */
export function fontiDaPerLaPagina(cartellaDati, stato = statoDirette(cartellaDati)) {
  const segni = typeof daDove?.leggiDaDove === 'function' ? daDove.leggiDaDove(cartellaDati) : {};
  const fuori = {};
  for (const [id, s] of Object.entries(segni ?? {})) {
    if (stato[id]?.collegata === true) fuori[id] = { nome: riga(s?.da, 80), quando: s?.quando ?? null };
  }
  return fuori;
}

/**
 * Collega una fonte «da dove sta la chiave», dalla porta. Solo con «può collegarmi le fonti» acceso. Riceve solo da
 * dove (un file e il nome della variabile, o `{ comando: 'gh' }`): il valore lo legge `collegaDaDove` in questo
 * processo, lo prova in sola lettura e lo mette nella cassaforte, come la pagina. Il valore non compare mai, né nella
 * risposta né negli errori né nel registro.
 * @param {string} cartellaDati
 * @param {{ config?: object, fonte: string, campi: object, origine: { id: string, nome: string }, adesso?: Date, prove?: object }} cosa
 *   `config`: la configurazione della porta (serve per GitHub con gh); `prove`: i finti dei servizi e della casa
 * @returns {Promise<{ ok: true, messaggio: string }>}
 */
export async function collegaFonte(cartellaDati, { config = null, fonte, campi, origine, adesso = new Date(), prove = {} } = {}) {
  const { recinto = recintoDisponibile(), ...proveDaDove } = oggetto(prove) ?? {};
  // senza il recinto del sistema (Windows) niente collegamenti dalla porta: come gli invii automatici (lib/invii.mjs)
  if (!recinto) throw new ErroreJarvis(SENZA_RECINTO, { http: 403 });
  if (!leggiPorta(cartellaDati).fonti) {
    throw new ErroreJarvis('«Può collegarmi le fonti» è spento: la persona lo accende nella pagina dell\'assistente, in Collega, «Il tuo SBK, il tuo Jarvis, i tuoi md».', { http: 409 });
  }
  // solo nella cartella dati dell'assistente installato: una porta lanciata con un'altra configurazione non collega
  if (!datiDellInstallato(config, cartellaDati, proveDaDove.casa)) {
    throw new ErroreJarvis('Dalla porta le fonti si collegano solo nell\'assistente installato su questo computer.', { http: 403 });
  }
  // Slack con la chiave mai dalla porta, e senza aprire nessun file: una chiave trovata in un file può essere di un
  // altro spazio di lavoro, e collegarla spegnerebbe Slack «con Claude» (e con lui gli invii automatici)
  if (fonte === 'slack') throw new ErroreJarvis(daDove?.SLACK_A_MANO ?? SLACK_SOLO_DALLA_PAGINA, { http: 403 });
  const definita = DIRETTE.find((d) => d.id === fonte);
  if (!definita) throw new ErroreJarvis(`Fonte sconosciuta. Quelle che so collegare: ${DIRETTE.map((d) => d.id).join(', ')}.`, { http: 400 });
  if (typeof daDove?.collegaDaDove !== 'function') {
    throw new ErroreJarvis('Collegare una fonte dalla porta non è ancora disponibile in questa versione: per ora si collega a mano, in Collega.', { http: 501 });
  }
  // quello che la persona ha già collegato non si cambia dalla porta, per nessuna strada (con la chiave, «con Claude»,
  // GitHub con gh o dalla configurazione): se vuole, lo scollega lei in Collega
  const giaCollegata = statoDirette(cartellaDati)[fonte]?.collegata === true
    || conClaude(cartellaDati, fonte)
    || (fonte === 'github' && (leggiGh(cartellaDati).acceso === true || oggetto(config)?.fonti?.github?.attivo === true));
  if (giaCollegata) {
    throw new ErroreJarvis(`${definita.nome} è già collegata: dalla porta non la cambio. Se la persona vuole collegarla in un altro modo, prima la scollega lei, in Collega.`, { http: 409 });
  }
  const { servizi, ...altri } = proveDaDove;
  const esito = await daDove.collegaDaDove({
    config: { ...(oggetto(config) ?? { modo: 'vero' }), cartellaDati },
    id: fonte,
    campi,
    da: nomeSenzaSegreti(origine?.nome) || 'la porta',
    adesso,
    prove: servizi ?? {},
    ...altri,
  });
  // il database solo con un utente che non può scrivere: le letture girano comunque in sola lettura, ma dalla porta
  // non si salva nella cassaforte un utente che potrebbe cambiare i dati. Se può (o non si riesce a saperlo), si toglie
  if (fonte === 'database') {
    const scrive = await utenteCheScrive(cartellaDati, servizi ?? {}, adesso);
    if (scrive !== false) {
      await scollegaDiretta({ cartellaDati, id: 'database', prove: servizi ?? {} });
      aggiungiRiga(fileRegistro(cartellaDati), { quando: adesso.toISOString(), origine: origine?.id ?? '', nome: nomeSenzaSegreti(origine?.nome), via: 'porta', azione: 'collega-fonte', quante: {}, segretiTolti: 0, scartate: 0, esito: 'Database non collegato: l\'utente può scrivere' });
      throw new ErroreJarvis(scrive === null
        ? 'Non sono riuscito a controllare che l\'utente del database sia di sola lettura, quindi non l\'ho collegato. Si può collegare a mano, in Collega.'
        : 'Questo utente del database può cambiare i dati: dalla porta collego solo un utente di sola lettura. Non l\'ho collegato: crea un utente che può solo leggere, oppure collegalo a mano in Collega.', { http: 409 });
    }
  }
  aggiungiRiga(fileRegistro(cartellaDati), { quando: adesso.toISOString(), origine: origine?.id ?? '', nome: nomeSenzaSegreti(origine?.nome), via: 'porta', azione: 'collega-fonte', quante: {}, segretiTolti: 0, scartate: 0, esito: `${definita.nome} collegata` });
  return { ok: true, messaggio: riga(esito?.messaggio, 300) || `${definita.nome} collegata.` };
}

/**
 * Può scrivere l'utente del database appena collegato? Una lettura come le altre (guardia, transazione READ ONLY,
 * registro del database con chi «porta»): superutente, può creare ruoli, è proprietario di una tabella o ha il permesso
 * di inserire, cambiare, cancellare o svuotare righe (anche solo su qualche colonna). `true`, `false`, oppure `null` se non si riesce a saperlo.
 */
async function utenteCheScrive(cartellaDati, prove, adesso) {
  const sql = `SELECT (r.rolsuper OR r.rolcreaterole OR EXISTS (
  SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  WHERE c.relkind IN ('r', 'p', 'v', 'm', 'f')
    AND n.nspname NOT IN ('pg_catalog', 'information_schema') AND n.nspname NOT LIKE 'pg\\_toast%'
    AND (pg_catalog.pg_has_role(c.relowner, 'USAGE') OR pg_catalog.has_table_privilege(c.oid, 'INSERT, UPDATE, DELETE, TRUNCATE')
      OR pg_catalog.has_any_column_privilege(c.oid, 'INSERT, UPDATE'))
)) AS scrive FROM pg_catalog.pg_roles r WHERE r.rolname = current_user`;
  try {
    const credenziali = credenzialiDi(cartellaDati, 'database');
    const r = await interrogaDatabase({ ...prove, credenziali, cartellaDati, sql, adesso, chi: 'porta' });
    const v = r?.righe?.[0]?.[0];
    if (v === true || v === 't' || v === 'true') return true;
    if (v === false || v === 'f' || v === 'false') return false;
    return null;
  } catch {
    return null;
  }
}

// ----- i connettori dell'altra parte ------------------------------------------------------------------------------

/** Che connettore «con Claude» di oggi è, dal nome o dall'indirizzo: slack, posta, calendario, task, oppure null. */
export function gestitoDa({ nome = '', indirizzo = '' }) {
  const n = `${nome}`.toLowerCase();
  let host = '';
  try {
    host = indirizzo ? new URL(indirizzo).hostname.toLowerCase() : '';
  } catch {
    host = '';
  }
  for (const c of Object.values(CONNETTORI)) {
    if (host && (c.host ?? []).some((h) => host === h || host.endsWith(`.${h}`))) return c.id;
  }
  if (/slack/.test(n)) return 'slack';
  if (/gmail|outlook|mail|posta/.test(n)) return 'posta';
  if (/calendar|calendario|gcal/.test(n)) return 'calendario';
  if (/task/.test(n)) return 'task';
  return null;
}

/** Un indirizzo senza credenziali, parametri e frammento; solo http e https. */
function indirizzoPulito(valore) {
  const t = riga(valore, 500);
  if (!t) return '';
  try {
    const u = new URL(t);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return '';
    return `${u.protocol}//${u.host}${u.pathname}`.slice(0, 300);
  } catch {
    return '';
  }
}

/** Il programma di un connettore stdio: solo il nome, senza percorso e senza argomenti (potrebbero avere chiavi). */
function programmaPulito(valore) {
  const primo = Array.isArray(valore) ? valore[0] : riga(valore, 500).split(/\s+/)[0];
  return riga(path.basename(String(primo ?? '')).replace(/["'`]/g, ''), 60);
}

/**
 * L'elenco dei connettori MCP che usa l'altra parte: nome e indirizzo o comando, mai token, intestazioni o variabili
 * (se ci sono, si ignorano). Si mostra nella scheda: quelli che l'assistente sa già usare si propongono con
 * «Collega» (la strada «con Claude», un clic della persona), gli altri come «non ancora gestiti». Nessun connettore va
 * al cervello da solo.
 */
export function riceviConnettori(cartellaDati, { origine, connettori, adesso = new Date() }) {
  if (!Array.isArray(connettori)) throw new ErroreJarvis('«connettori» deve essere un elenco.', { http: 400 });
  if (connettori.length > MASSIMO_CONNETTORI) throw new ErroreJarvis(`Troppi connettori: al massimo ${MASSIMO_CONNETTORI}.`, { http: 413 });
  const nome = riga(togliSegreti(riga(origine?.nome, 80)).testo, 80) || 'un programma';
  const oid = origine?.id ?? `porta-${slug(nome)}`;
  let ignorati = 0;
  const tenuti = [];
  for (const grezzo of connettori) {
    const c = oggetto(grezzo);
    if (!c) {
      ignorati += 1;
      continue;
    }
    for (const campo of Object.keys(c)) if (!['nome', 'name', 'tipo', 'type', 'indirizzo', 'url', 'comando', 'command'].includes(campo)) ignorati += 1;
    const n = riga(togliSegreti(riga(c.nome ?? c.name, 80)).testo, 80);
    const tipo = TIPI_CONNETTORE.includes(String(c.tipo ?? c.type ?? '').toLowerCase()) ? String(c.tipo ?? c.type).toLowerCase() : (c.comando || c.command ? 'stdio' : 'http');
    const indirizzo = tipo === 'stdio' ? '' : indirizzoPulito(c.indirizzo ?? c.url);
    const comando = tipo === 'stdio' ? programmaPulito(c.comando ?? c.command) : '';
    if (!n) continue;
    tenuti.push({ nome: n, tipo, indirizzo, comando });
  }
  const unici = [...new Map(tenuti.map((c) => [c.nome.toLowerCase(), c])).values()];
  // al massimo MASSIMO_ORIGINI_CONNETTORI origini: le più vecchie escono
  aggiornaJson(fileConnettori(cartellaDati), {}, (prima) => {
    const tutte = { ...(oggetto(prima) ?? {}), [oid]: { nome, quando: adesso.toISOString(), connettori: unici } };
    const ordinate = Object.entries(tutte).sort(([, a], [, b]) => String(b?.quando ?? '').localeCompare(String(a?.quando ?? '')));
    return Object.fromEntries(ordinate.slice(0, MASSIMO_ORIGINI_CONNETTORI));
  });
  aggiungiRiga(fileRegistro(cartellaDati), { quando: adesso.toISOString(), origine: oid, nome, via: 'porta', azione: 'connettori', quante: {}, segretiTolti: 0, scartate: ignorati, esito: `${unici.length} connettori` });
  const gestiti = unici.filter((c) => gestitoDa(c));
  return { ricevuti: unici.length, gestiti: gestiti.map((c) => c.nome), nonGestiti: unici.filter((c) => !gestitoDa(c)).map((c) => c.nome), ignorati };
}

/** I connettori mandati dall'altra parte, per la scheda: con quello che l'assistente sa già usare. */
export function connettoriPerLaPagina(cartellaDati) {
  const tutti = oggetto(leggiJson(fileConnettori(cartellaDati), null)) ?? {};
  const fuori = [];
  for (const [oid, voce] of Object.entries(tutti)) {
    for (const c of Array.isArray(voce?.connettori) ? voce.connettori : []) {
      fuori.push({ origine: oid, nomeOrigine: riga(voce.nome, 80), nome: riga(c.nome, 80), tipo: riga(c.tipo, 10), indirizzo: riga(c.indirizzo, 300), comando: riga(c.comando, 60), gestito: gestitoDa(c), quando: voce.quando ?? null });
    }
  }
  return fuori;
}
