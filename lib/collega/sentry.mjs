// Sentry della persona, letto con un suo token personale (Personal Token). Solo in lettura.
//
// La persona crea in Sentry un token personale con i soli permessi di lettura (`org:read`, `project:read`,
// `event:read`: si scelgono alla creazione e poi non si cambiano più) e lo incolla nella pagina con lo slug della sua
// organizzazione. Se non usa sentry.io scrive anche il server: la regione (`de.sentry.io`, `us.sentry.io`) o il suo
// Sentry sul proprio server.
//
// Da qui partono SOLO richieste GET, sempre attraverso `chiediJson` (lib/collega/web.mjs): solo https, niente rimandi,
// mai verso la rete interna, un tempo e una dimensione massimi. Una lettura è UNA richiesta: la prima pagina dei
// problemi non risolti delle ultime 24 ore, senza andare alle pagine dopo.
//
// Il token va solo al server indicato e non finisce mai in un errore o in quello che si restituisce. Dei problemi si
// tengono solo titolo, codice, progetto, quante volte, quante persone, livello, ultima volta e link: niente dettagli
// degli eventi, niente dati delle persone coinvolte.
//
// Documentazione ufficiale: https://docs.sentry.io/api/auth/ (token e errori), https://docs.sentry.io/api/permissions/
// (permessi), https://docs.sentry.io/api/organizations/retrieve-an-organization/ e
// https://docs.sentry.io/api/events/list-an-organizations-issues/ (le due richieste), https://docs.sentry.io/api/pagination/
// (l'intestazione Link), https://docs.sentry.io/security-legal-pii/security/token-formats/ (la forma dei token).

import { ErroreJarvis } from '../errori.mjs';
import { ipPubblico, ipScritto } from './indirizzi.mjs';
import { CODICI, chiediJson, erroreDiRete } from './web.mjs';

/** Ogni quanti minuti al massimo si legge Sentry. */
export const MINIMO_MINUTI = 15;

const HOST_DI_BASE = 'sentry.io';
const ORE = 24;
const ORA = 3600000;
const PER_PAGINA = 25;
const MASSIMO_PROBLEMI = 10;
const MASSIMO_TITOLO = 120;
const MASSIMO_BYTE = 2 * 1024 * 1024;
const LIVELLI = new Set(['fatal', 'error', 'warning', 'info', 'debug']);
const PERMESSI = '«org:read», «project:read» e «event:read»';

const DOVE_TOKEN = 'in Sentry, «User settings» → «Personal Tokens»';
const TOKEN_FORMA = `Il token di Sentry non ha la forma giusta: il token personale comincia con sntryu_ ed è tutto attaccato, senza spazi. Lo crei ${DOVE_TOKEN}.`;
const RETE_INTERNA = 'Il server di Sentry indicato porta a questo computer o alla rete interna (casa, ufficio), non a internet: non ci si collega. Lascia sentry.io, oppure scrivi l\'indirizzo pubblico del tuo Sentry.';
const NON_RISPONDE = 'Sentry non risponde: controlla la connessione a internet e il nome del server, poi riprova.';
const NON_CAPISCO = 'A quell\'indirizzo Sentry risponde in un modo che non capisco: controlla il nome del server (per esempio sentry.io o de.sentry.io).';
const NON_SENTRY = 'A quell\'indirizzo non risponde l\'API di Sentry: controlla il nome del server (per esempio sentry.io o de.sentry.io).';

// ----- i campi incollati ---------------------------------------------------------------------------------------

function riga(valore, massimo) {
  if (typeof valore !== 'string') return '';
  // eslint-disable-next-line no-control-regex
  const t = valore.replace(/[\x00-\x1f\x7f-\x9f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]/g, ' ').replace(/\s+/g, ' ').trim();
  // si conta per caratteri veri (un'emoji è uno), così il taglio non la spezza a metà
  const caratteri = [...t];
  return caratteri.length > massimo ? `${caratteri.slice(0, massimo - 1).join('').trimEnd()}…` : t;
}

const testo = (x) => (typeof x === 'string' ? x.trim() : '');

function controllaToken(token) {
  if (/\s/.test(token)) throw new ErroreJarvis(TOKEN_FORMA, { http: 400 });
  if (/^sntrys_/.test(token)) {
    throw new ErroreJarvis(`Questo è un token dell'organizzazione (comincia con sntrys_): i suoi permessi non si scelgono e non bastano per leggere i problemi. Serve un token personale, che comincia con sntryu_: lo crei ${DOVE_TOKEN}.`, { http: 400 });
  }
  if (/^https?:\/\/[^/\s]*@/i.test(token)) {
    throw new ErroreJarvis(`Questo è il DSN di un progetto (l'indirizzo con la @ che si mette nel codice), non un token: serve un token personale, che comincia con sntryu_. Lo crei ${DOVE_TOKEN}.`, { http: 400 });
  }
  // il token personale (sntryu_ e 64 cifre esadecimali) e quello di prima, senza prefisso (64 cifre esadecimali)
  if (!/^(?:sntryu_)?[a-f0-9]{64}$/i.test(token)) throw new ErroreJarvis(TOKEN_FORMA, { http: 400 });
  return token;
}

function controllaOrganizzazione(valore) {
  const slug = valore.toLowerCase();
  if (/[/:.\s]/.test(slug)) {
    throw new ErroreJarvis('Scrivi solo lo slug dell\'organizzazione, non l\'indirizzo: è la parte prima di .sentry.io (in https://acme.sentry.io è acme), oppure quella dopo /organizations/.', { http: 400 });
  }
  if (!/^[a-z0-9](?:[a-z0-9-]{0,48}[a-z0-9])?$/.test(slug)) {
    throw new ErroreJarvis('Lo slug dell\'organizzazione ha solo lettere minuscole, cifre e trattini (al massimo 50, senza trattini all\'inizio o alla fine): copialo dall\'indirizzo di Sentry.', { http: 400 });
  }
  return slug;
}

function controllaHost(valore) {
  const SOLO_NOME = 'Il server di Sentry si scrive solo col nome, senza percorsi: per esempio sentry.io, de.sentry.io o sentry.tuaazienda.it.';
  let h = valore.toLowerCase();
  if (h.startsWith('https://')) h = h.slice('https://'.length);
  else if (/^[a-z][a-z0-9+.-]*:\/\//.test(h)) throw new ErroreJarvis('Il server di Sentry si raggiunge solo in https: scrivi solo il nome, per esempio sentry.io.', { http: 400 });
  h = h.replace(/\/+$/, '');
  if (!h || h.length > 260 || /[/?#@\\\s]/.test(h)) throw new ErroreJarvis(SOLO_NOME, { http: 400 });
  let url;
  try {
    url = new URL(`https://${h}/`);
  } catch {
    throw new ErroreJarvis(SOLO_NOME, { http: 400 });
  }
  if (!url.hostname || url.pathname !== '/' || url.search || url.username || url.password) throw new ErroreJarvis(SOLO_NOME, { http: 400 });
  const ip = ipScritto(url.hostname);
  if (ip && !ipPubblico(ip)) throw new ErroreJarvis(RETE_INTERNA, { http: 400 });
  if (!ip && !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9-]{2,63}\.?$/.test(url.hostname)) throw new ErroreJarvis(SOLO_NOME, { http: 400 });
  // `url.host` toglie già la porta 443 (quella di https); il punto finale del nome (sentry.io.) si toglie qui
  return url.host.replace(/\.(?=:|$)/, '');
}

/**
 * Le credenziali di Sentry dai campi della pagina, pulite: `token` (il token personale, `sntryu_…`), `organizzazione`
 * (lo slug: minuscole, cifre, trattini) e `host` (facoltativo, di base `sentry.io`; senza `https://` e senza la barra
 * finale, solo un nome o nome:porta, mai un IP della rete interna). Se manca qualcosa o non va, un ErroreJarvis
 * (http 400) con una frase che lo dice, senza il token dentro.
 * @param {{ token?: string, organizzazione?: string, host?: string }} campi
 * @returns {{ token: string, organizzazione: string, host: string }}
 */
export function credenzialiSentry(campi) {
  const v = campi && typeof campi === 'object' && !Array.isArray(campi) ? campi : {};
  const token = testo(v.token);
  const organizzazione = testo(v.organizzazione);
  const mancano = [];
  if (!token) mancano.push('il token personale (comincia con sntryu_)');
  if (!organizzazione) mancano.push('lo slug dell\'organizzazione');
  if (mancano.length) throw new ErroreJarvis(`Per collegare Sentry ${mancano.length > 1 ? 'mancano' : 'manca'} ${mancano.join(' e ')}.`, { http: 400 });
  if (v.host !== undefined && v.host !== null && typeof v.host !== 'string') throw new ErroreJarvis('Il server di Sentry si scrive solo col nome, per esempio sentry.io.', { http: 400 });
  const host = testo(v.host);
  return { token: controllaToken(token), organizzazione: controllaOrganizzazione(organizzazione), host: host ? controllaHost(host) : HOST_DI_BASE };
}

// ----- le richieste ----------------------------------------------------------------------------------------------

/** L'errore di rete di web.mjs (o del DNS) in una frase per la persona. Mai l'indirizzo, mai il token. */
function fraseDiRete(e) {
  if (e?.code === CODICI.interno) return RETE_INTERNA;
  if (e?.code === CODICI.tempo) return 'Sentry non ha risposto in tempo: riprova fra poco.';
  if (e?.code === CODICI.rimando) return 'Il server di Sentry rimanda a un altro indirizzo e il rimando non si segue: controlla il nome del server (per esempio de.sentry.io se la tua organizzazione è in Europa).';
  if (e?.code === CODICI.indirizzo) return 'Il server di Sentry si scrive solo col nome, per esempio sentry.io.';
  if (e?.code === CODICI.grande) return 'Sentry ha mandato una risposta troppo grande: non la leggo.';
  if (e?.code === CODICI.json) return NON_SENTRY;
  if (['ENOTFOUND', 'EAI_NONAME', 'EAI_NODATA', 'EAI_FAIL'].includes(e?.code)) return 'Il server di Sentry non si trova: controlla di averne scritto bene il nome (per esempio sentry.io o de.sentry.io).';
  return NON_RISPONDE;
}

/** Una risposta di Sentry che non è andata, in una frase. */
function fraseDiStato(stato, organizzazione) {
  if (stato === 401) return `Sentry non accetta questo token: forse è scaduto o è stato revocato. Creane uno nuovo ${DOVE_TOKEN}, con i permessi ${PERMESSI}.`;
  if (stato === 403) return `Il token di Sentry non ha i permessi per leggere: servono ${PERMESSI}. I permessi di un token non si cambiano dopo: creane uno nuovo ${DOVE_TOKEN} con questi tre.`;
  if (stato === 404) return `Sentry non trova l'organizzazione «${organizzazione}»: controlla lo slug (è la parte prima di .sentry.io nell'indirizzo) e che il token sia di una persona che ne fa parte. Se usi la regione europea o un tuo Sentry, controlla anche il server.`;
  if (stato === 429) return 'Sentry chiede di rallentare: riprova fra qualche minuto.';
  if (stato >= 500) return `Sentry ha risposto con un errore (codice ${stato}): riprova più tardi.`;
  return `Sentry ha risposto con un errore (codice ${stato}).`;
}

/** Una richiesta GET all'API di Sentry, con il token; gli errori diventano frasi senza segreti. */
async function chiedi(credenziali, percorso, parametri, { fetch, risolvi, tempoMs }) {
  const url = new URL(`https://${credenziali.host}/api/0/organizations/${encodeURIComponent(credenziali.organizzazione)}/${percorso}`);
  for (const [k, v] of Object.entries(parametri)) url.searchParams.set(k, v);
  let risposta;
  try {
    risposta = await chiediJson({ url: url.href, intestazioni: { authorization: `Bearer ${credenziali.token}` }, tempoMs, massimoByte: MASSIMO_BYTE, fetch, risolvi });
  } catch (e) {
    throw new ErroreJarvis(erroreDiRete(e) ? fraseDiRete(e) : NON_RISPONDE, { http: 400 });
  }
  if (risposta.stato < 200 || risposta.stato >= 300) throw new ErroreJarvis(fraseDiStato(risposta.stato, credenziali.organizzazione), { http: 400 });
  return risposta;
}

/**
 * Prova il collegamento: chiede a Sentry la sua organizzazione (`GET /api/0/organizations/<slug>/`, una richiesta
 * sola, senza progetti e squadre). Errori in italiano, senza mai il token: 401 (token scaduto o revocato), 403
 * (permessi: dice quali servono), 404 (organizzazione non trovata), rete, tempo, server della rete interna.
 * `fetch` (al posto della richiesta vera) e `risolvi` (il DNS della richiesta vera) servono solo alle prove.
 * @param {{ credenziali: { token: string, organizzazione: string, host?: string }, fetch?: Function, risolvi?: Function, tempoMs?: number }} opzioni
 * @returns {Promise<{ chi: string }>} `chi`: il nome dell'organizzazione
 */
export async function provaSentry({ credenziali, fetch, risolvi, tempoMs } = {}) {
  const c = credenzialiSentry(credenziali);
  const { json } = await chiedi(c, '', { detailed: '0' }, { fetch, risolvi, tempoMs });
  if (!json || typeof json !== 'object' || Array.isArray(json)) throw new ErroreJarvis(NON_CAPISCO, { http: 400 });
  return { chi: riga(json.name, 120) || riga(json.slug, 60) || c.organizzazione };
}

// ----- la lettura ------------------------------------------------------------------------------------------------

function quandoDa(valore) {
  if (typeof valore !== 'string' || valore.length > 40) return null;
  const t = Date.parse(valore);
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
}

function interoDa(valore) {
  const n = typeof valore === 'string' && /^\d{1,15}$/.test(valore.trim()) ? Number(valore.trim()) : valore;
  return Number.isSafeInteger(n) && n >= 0 ? n : 0;
}

/** Il link di un problema: solo https, e solo sul server collegato o su sentry.io (anche acme.sentry.io). */
function linkDa(valore, host) {
  if (typeof valore !== 'string' || valore.length > 500) return '';
  let url;
  try {
    url = new URL(valore);
  } catch {
    return '';
  }
  if (url.protocol !== 'https:' || url.username || url.password) return '';
  const diSentry = url.hostname === 'sentry.io' || url.hostname.endsWith('.sentry.io');
  return diSentry || url.host === host ? url.href : '';
}

function problemaDa(p, host) {
  const progetto = p?.project && typeof p.project === 'object' ? p.project : {};
  return {
    titolo: riga(p?.title, MASSIMO_TITOLO) || 'Problema senza titolo',
    codice: typeof p?.shortId === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(p.shortId) ? p.shortId : '',
    progetto: riga(progetto.name, 80) || riga(progetto.slug, 80),
    volte: interoDa(p?.count),
    persone: interoDa(p?.userCount),
    livello: typeof p?.level === 'string' && LIVELLI.has(p.level) ? p.level : '',
    ultimaVolta: quandoDa(p?.lastSeen),
    link: linkDa(p?.permalink, host),
  };
}

/** Vero se l'intestazione Link dice che c'è una pagina dopo con dei risultati (`rel="next"; results="true"`). */
function altrePagine(link) {
  if (typeof link !== 'string') return false;
  return link.split(',').some((pezzo) => /rel="?next"?/.test(pezzo) && /results="?true"?/.test(pezzo));
}

/**
 * Legge i problemi non risolti visti nelle ultime 24 ore, i più frequenti prima: UNA richiesta GET
 * (`/api/0/organizations/<slug>/issues/?query=is:unresolved&statsPeriod=24h&sort=freq&limit=25`), senza le pagine
 * dopo. Restituisce un riassunto piccolo e senza segreti:
 * - `quando`: l'ora della lettura (ISO);
 * - `ore`: il periodo guardato, 24;
 * - `nonRisolti`: quanti problemi non risolti visti nel periodo. Se Sentry dice il totale (l'intestazione `X-Hits`)
 *   è quello, altrimenti quelli letti (al massimo 25);
 * - `piuDi`: vero se i problemi sono di più di `nonRisolti` (Sentry ha altre pagine e non ha detto il totale);
 * - `nuovi`: fra i problemi letti (al massimo 25), quelli visti per la prima volta nelle ultime 24 ore;
 * - `problemi`: i primi 10, ognuno `{ titolo, codice, progetto, volte, persone, livello, ultimaVolta, link }`.
 *   `titolo` è ripulito e accorciato (120 caratteri), `codice` è lo shortId (PROGETTO-12), `volte` e `persone` sono
 *   numeri, `livello` è fatal/error/warning/info/debug o vuoto, `ultimaVolta` è ISO o null, `link` è vuoto se non è
 *   https sul server collegato o su sentry.io.
 * Gli errori sono quelli di `provaSentry`. `fetch` e `risolvi` servono solo alle prove.
 * @param {{ credenziali: { token: string, organizzazione: string, host?: string }, adesso?: Date, fetch?: Function, risolvi?: Function, tempoMs?: number, avanzamento?: (passo: { fatti: number, totale: number, fase: string }) => void }} opzioni
 * @returns {Promise<{ riassunto: { quando: string, ore: number, nonRisolti: number, piuDi: boolean, nuovi: number, problemi: { titolo: string, codice: string, progetto: string, volte: number, persone: number, livello: string, ultimaVolta: string|null, link: string }[] } }>}
 */
export async function leggiSentry({ credenziali, adesso = new Date(), fetch, risolvi, tempoMs, avanzamento = () => {} } = {}) {
  const c = credenzialiSentry(credenziali);
  if (!(adesso instanceof Date) || !Number.isFinite(adesso.getTime())) throw new ErroreJarvis('L\'ora della lettura non è valida.', { http: 400 });
  avanzamento({ fatti: 0, totale: 1, fase: 'problemi' });
  const risposta = await chiedi(c, 'issues/', { query: 'is:unresolved', statsPeriod: `${ORE}h`, sort: 'freq', limit: String(PER_PAGINA) }, { fetch, risolvi, tempoMs });
  if (!Array.isArray(risposta.json)) throw new ErroreJarvis(NON_CAPISCO, { http: 400 });
  const letti = risposta.json.slice(0, PER_PAGINA).filter((p) => p && typeof p === 'object' && !Array.isArray(p));
  const dal = adesso.getTime() - ORE * ORA;
  const nuovi = letti.filter((p) => {
    const t = Date.parse(typeof p.firstSeen === 'string' ? p.firstSeen : '');
    return Number.isFinite(t) && t >= dal && t <= adesso.getTime() + ORA;
  }).length;
  // il totale: l'intestazione X-Hits, se Sentry la manda (la pagina dell'endpoint non la descrive)
  const testoHits = risposta.intestazione('x-hits');
  const hits = typeof testoHits === 'string' && /^\d{1,9}$/.test(testoHits.trim()) ? Number(testoHits.trim()) : null;
  const nonRisolti = hits === null ? letti.length : Math.max(hits, letti.length);
  const piuDi = hits === null && altrePagine(risposta.intestazione('link'));
  avanzamento({ fatti: 1, totale: 1, fase: 'fatto' });
  return {
    riassunto: {
      quando: adesso.toISOString(),
      ore: ORE,
      nonRisolti,
      piuDi,
      nuovi,
      problemi: letti.slice(0, MASSIMO_PROBLEMI).map((p) => problemaDa(p, c.host)),
    },
  };
}
