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

import path from 'node:path';
import { ErroreJarvis } from '../errori.mjs';
import { aggiornaJson, aggiungiRiga, leggiJson } from '../file.mjs';
import { DIRETTE, statoDirette } from '../collega/dirette.mjs';
import { CONNETTORI } from '../collega/connettori.mjs';
import { cartellaArrivi, leggiPorta, slug } from './cassetta.mjs';
import { togliSegreti } from './segreti.mjs';

const MASSIMO_CONNETTORI = 100;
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
  return DIRETTE.map((d) => ({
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
  if (!leggiPorta(cartellaDati).fonti) {
    throw new ErroreJarvis('«Può collegarmi le fonti» è spento: la persona lo accende nella pagina dell\'assistente, in Collega, «Il tuo SBK, il tuo Jarvis, i tuoi md».', { http: 409 });
  }
  const definita = DIRETTE.find((d) => d.id === fonte);
  if (!definita) throw new ErroreJarvis(`Fonte sconosciuta. Quelle che so collegare: ${DIRETTE.map((d) => d.id).join(', ')}.`, { http: 400 });
  if (typeof daDove?.collegaDaDove !== 'function') {
    throw new ErroreJarvis('Collegare una fonte dalla porta non è ancora disponibile in questa versione: per ora si collega a mano, in Collega.', { http: 501 });
  }
  const { servizi, ...altri } = oggetto(prove) ?? {};
  const esito = await daDove.collegaDaDove({
    config: { ...(oggetto(config) ?? { modo: 'vero' }), cartellaDati },
    id: fonte,
    campi,
    da: riga(origine?.nome, 80) || 'la porta',
    adesso,
    prove: servizi ?? {},
    ...altri,
  });
  aggiungiRiga(fileRegistro(cartellaDati), { quando: adesso.toISOString(), origine: origine?.id ?? '', nome: riga(origine?.nome, 80), via: 'porta', azione: 'collega-fonte', quante: {}, segretiTolti: 0, scartate: 0, esito: `${definita.nome} collegata` });
  return { ok: true, messaggio: riga(esito?.messaggio, 300) || `${definita.nome} collegata.` };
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
  if (/task|wevion/.test(n)) return 'task';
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
  aggiornaJson(fileConnettori(cartellaDati), {}, (prima) => ({ ...(oggetto(prima) ?? {}), [oid]: { nome, quando: adesso.toISOString(), connettori: unici } }));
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
