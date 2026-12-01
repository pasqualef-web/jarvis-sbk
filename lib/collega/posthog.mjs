// PostHog della persona, letto con una sua chiave API personale («personal API key», comincia con phx_) che ha solo
// permessi di lettura: «Project» → «Read» e «Query» → «Read». Solo in lettura.
//
// Si chiamano SOLO due cose, di un elenco chiuso:
// - GET `/api/projects/:id/`: il nome e il fuso orario del progetto (permesso `project:read`);
// - POST `/api/projects/:id/query/` con una query HogQL (`SELECT`): l'API delle query di PostHog legge così, con un
//   POST, ma non cambia niente (permesso `query:read`, l'unico che esiste per le query).
// Per lettura parte UNA query piccola, con un nome (`NOME_QUERY`, come chiede la documentazione): utenti attivi, pagine
// viste ed eventi degli ultimi 7 giorni, giorno per giorno e in tutto.
//
// L'host: US cloud (us.posthog.com), EU cloud (eu.posthog.com) o il server della persona. Per l'API privata servono
// proprio questi, non quelli con «.i.» (che ricevono gli eventi). La rete passa solo da `chiediJson` di web.mjs: https,
// mai verso la rete interna (anche se il server lo sceglie la persona), un tempo massimo.
// La chiave va solo all'host scelto e non finisce mai in un errore o nel riassunto.

import { ErroreJarvis } from '../errori.mjs';
import { chiediJson, CODICI, erroreDiRete, indirizzoSicuro } from './web.mjs';

/** Ogni quanti minuti al massimo si rilegge: i numeri sono per giorno, e la documentazione chiede poche query ripetute. */
export const MINIMO_MINUTI = 60;

/** Gli host del cloud di PostHog per l'API privata. Un server proprio della persona va bene lo stesso. */
export const HOST_PERMESSI = Object.freeze(['us.posthog.com', 'eu.posthog.com']);

/** I permessi (scope) che la chiave deve avere: solo letture. */
export const PERMESSI_POSTHOG = Object.freeze(['project:read', 'query:read']);

/** Il nome della query, come la si ritrova nel «query_log» di PostHog. */
export const NOME_QUERY = 'assistente_ultimi_7_giorni';

const MASSIMO_VOCI = 20;
const GIORNI = 7;
const ALIAS = new Map([
  ['us', 'us.posthog.com'], ['us cloud', 'us.posthog.com'], ['stati uniti', 'us.posthog.com'], ['usa', 'us.posthog.com'],
  ['eu', 'eu.posthog.com'], ['eu cloud', 'eu.posthog.com'], ['europa', 'eu.posthog.com'], ['europe', 'eu.posthog.com'],
  // gli host che ricevono gli eventi e quello vecchio: per l'API privata si usano gli altri
  ['us.i.posthog.com', 'us.posthog.com'], ['app.posthog.com', 'us.posthog.com'], ['eu.i.posthog.com', 'eu.posthog.com'],
]);
const NOME_HOST = /^(?=.{4,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/;
const SCOPE_IN_ITALIANO = { 'project:read': '«Project» → «Read»', 'query:read': '«Query» → «Read»' };

const NON_RISPONDE = 'PostHog non risponde: controlla la connessione a internet e l\'host (US cloud, EU cloud o il tuo server), poi riprova.';
const RALLENTA = 'PostHog chiede di rallentare: riprova fra qualche minuto.';

// ----- testi e numeri puliti -------------------------------------------------------------------------------------

/** Una riga di testo sicura: senza caratteri di controllo (anche quelli che girano il verso del testo), accorciata. */
function riga(valore, massimo) {
  if (typeof valore !== 'string') return '';
  // eslint-disable-next-line no-control-regex
  const t = valore.replace(/[\x00-\x1f\x7f-\x9f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]/g, ' ').replace(/\s+/g, ' ').trim();
  return t.length > massimo ? `${t.slice(0, massimo - 1).trimEnd()}…` : t;
}

/** Un conteggio: intero non negativo da un numero o da un testo; 0 se non c'è. */
function conteggio(valore) {
  const n = typeof valore === 'number' ? valore : typeof valore === 'string' && /^\s*\d+\s*$/.test(valore) ? Number(valore) : NaN;
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : 0;
}

function nomeArea(host) {
  if (host === 'us.posthog.com') return 'PostHog US';
  if (host === 'eu.posthog.com') return 'PostHog EU';
  return host;
}

// ----- le credenziali --------------------------------------------------------------------------------------------

/** L'host scelto dalla persona: US, EU, o il nome del suo server (un `https://` davanti si toglie). */
function hostDa(valore) {
  let h = typeof valore === 'string' ? valore.trim().toLowerCase() : '';
  if (!h) throw new ErroreJarvis('Scegli dove sta il tuo PostHog: US cloud, EU cloud, oppure scrivi il nome del tuo server (per esempio posthog.miazienda.it).', { http: 400 });
  if (ALIAS.has(h)) return ALIAS.get(h);
  if (/^http:\/\//.test(h)) throw new ErroreJarvis('Il server di PostHog deve usare https: scrivi solo il nome, per esempio posthog.miazienda.it.', { http: 400 });
  h = h.replace(/^https:\/\//, '').replace(/\/+$/, '').replace(/\.$/, '');
  if (ALIAS.has(h)) return ALIAS.get(h);
  try {
    indirizzoSicuro(`https://${h}/`);
  } catch (e) {
    if (e?.code === CODICI.interno) throw new ErroreJarvis('Quell\'host è un indirizzo di questo computer o della rete interna (casa, ufficio), non un PostHog su internet: non ci si collega.', { http: 400 });
    throw new ErroreJarvis('L\'host di PostHog non è valido: scrivi solo il nome del server, per esempio posthog.miazienda.it, senza percorso né porta.', { http: 400 });
  }
  // i nomi che per definizione sono di questo computer o della rete di casa e dell'ufficio (gli altri si controllano
  // quando ci si collega: `chiediJson` risolve il nome e rifiuta gli indirizzi interni)
  if (/(^|\.)(localhost|local|internal|lan|home\.arpa)$/.test(h)) {
    throw new ErroreJarvis('Quell\'host è un indirizzo di questo computer o della rete interna (casa, ufficio), non un PostHog su internet: non ci si collega.', { http: 400 });
  }
  if (!NOME_HOST.test(h)) throw new ErroreJarvis('L\'host di PostHog non è valido: scrivi solo il nome del server, per esempio posthog.miazienda.it, senza percorso né porta.', { http: 400 });
  return h;
}

/**
 * Le credenziali pulite dai campi incollati dalla persona:
 * - `chiave`: la chiave API personale, comincia con `phx_` (non la chiave del progetto, `phc_`);
 * - `host`: `us`, `eu` (o `us.posthog.com`, `eu.posthog.com`, anche con `https://` davanti) o il nome del proprio server;
 * - `progetto`: l'ID del progetto, un numero (va bene anche un indirizzo di PostHog con `/project/123/` dentro).
 * Se manca qualcosa o non ha la forma giusta, un ErroreJarvis (http 400) che dice cosa fare, senza la chiave dentro.
 * @param {{ chiave?: string, host?: string, progetto?: string|number }} campi
 * @returns {{ chiave: string, host: string, progetto: string }}
 */
export function credenzialiPosthog(campi) {
  const c = campi && typeof campi === 'object' ? campi : {};
  const chiave = (typeof c.chiave === 'string' ? c.chiave.trim() : '').replace(/^bearer\s+/i, '');
  const testoProgetto = typeof c.progetto === 'number' ? String(c.progetto) : typeof c.progetto === 'string' ? c.progetto.trim() : '';
  const mancano = [!chiave && 'la chiave API personale (comincia con phx_)', !testoProgetto && 'l\'ID del progetto'].filter(Boolean);
  if (mancano.length) throw new ErroreJarvis(`Per collegare PostHog ${mancano.length > 1 ? 'mancano' : 'manca'} ${mancano.join(' e ')}.`, { http: 400 });
  if (/^phc_/.test(chiave) || /^phc_/.test(testoProgetto)) throw new ErroreJarvis('Questa è la chiave del progetto (phc_), che serve a mandare gli eventi: per leggere serve una chiave API personale, che comincia con phx_. La crei in «Settings» → «Personal API keys».', { http: 400 });
  if (/\s/.test(chiave)) throw new ErroreJarvis('Nella chiave di PostHog ci sono degli spazi: copiala di nuovo, tutta attaccata.', { http: 400 });
  if (!/^phx_[A-Za-z0-9_-]{16,200}$/.test(chiave)) throw new ErroreJarvis('La chiave di PostHog non ha la forma giusta: la chiave API personale comincia con phx_ ed è tutta attaccata. PostHog la mostra una volta sola, quando la crei: se non l\'hai copiata, creane una nuova.', { http: 400 });
  const progetto = /^\d{1,12}$/.test(testoProgetto) ? testoProgetto : /\/project\/(\d{1,12})(?:[/?#]|$)/.exec(testoProgetto)?.[1] ?? '';
  if (!progetto || Number(progetto) < 1) throw new ErroreJarvis('L\'ID del progetto di PostHog è un numero: lo trovi nelle impostazioni del progetto, oppure è il numero dopo /project/ nell\'indirizzo di PostHog (in https://us.posthog.com/project/2/insights è 2).', { http: 400 });
  return { chiave, host: hostDa(c.host), progetto: String(Number(progetto)) };
}

// ----- le chiamate -----------------------------------------------------------------------------------------------

function erroreRete(e) {
  if (e?.code === CODICI.interno) return new ErroreJarvis('L\'host di PostHog porta a questo computer o alla rete interna (casa, ufficio), non a internet: non ci si collega.', { http: 400 });
  if (e?.code === CODICI.indirizzo) return new ErroreJarvis('L\'host di PostHog non è valido: scrivi solo il nome del server, per esempio posthog.miazienda.it.', { http: 400 });
  if (e?.code === CODICI.tempo) return new ErroreJarvis('PostHog non ha risposto in tempo: riprova fra qualche minuto.', { http: 504 });
  if (e?.code === CODICI.rimando) return new ErroreJarvis('PostHog ha risposto rimandando a un\'altra pagina: controlla l\'host (per l\'API si usa us.posthog.com o eu.posthog.com, non l\'indirizzo del sito).', { http: 400 });
  if (e?.code === CODICI.json) return new ErroreJarvis('A quell\'host non risponde l\'API di PostHog: controlla di aver scelto US cloud, EU cloud o il nome giusto del tuo server.', { http: 400 });
  if (e?.code === CODICI.grande) return new ErroreJarvis('PostHog ha mandato una risposta troppo grande: non la leggo.', { http: 502 });
  return new ErroreJarvis(NON_RISPONDE, { http: 502 });
}

function errorePosthog(stato, json, credenziali) {
  const dettaglio = typeof json?.detail === 'string' ? json.detail : '';
  const codice = typeof json?.code === 'string' ? json.code.replace(/[^a-z_]/gi, '').slice(0, 60) : '';
  const area = nomeArea(credenziali.host);
  let messaggio;
  let http = 400;
  if (stato === 401) {
    messaggio = `PostHog non accetta questa chiave: forse è sbagliata, scaduta o cancellata, oppure è di un'altra regione (una chiave di US cloud non vale su EU cloud). Controlla di aver scelto ${area === 'PostHog US' ? 'US cloud' : area === 'PostHog EU' ? 'EU cloud' : 'il server giusto'} e crea una chiave nuova in «Settings» → «Personal API keys».`;
  } else if (stato === 403 && /scope/i.test(dettaglio)) {
    const manca = PERMESSI_POSTHOG.find((s) => dettaglio.includes(s));
    messaggio = `Alla chiave di PostHog manca un permesso di lettura${manca ? `: ${SCOPE_IN_ITALIANO[manca]}` : ''}. Crea una chiave nuova (o modifica questa) in «Settings» → «Personal API keys» con «Project» → «Read» e «Query» → «Read».`;
  } else if (stato === 403 && /project|team|environment/i.test(dettaglio)) {
    messaggio = `La chiave di PostHog non può leggere il progetto ${credenziali.progetto}: in «Settings» → «Personal API keys», alla voce «Organization & project access», scegli anche questo progetto (o crea una chiave per lui).`;
  } else if (stato === 403) {
    messaggio = 'PostHog riconosce la chiave ma non le permette di leggere questi dati: servono «Project» → «Read» e «Query» → «Read», e l\'accesso a questo progetto.';
  } else if (stato === 404 || (stato === 400 && codice === 'invalid_project')) {
    messaggio = `Su ${area} non c'è un progetto con ID ${credenziali.progetto}: controlla l'ID (è il numero dopo /project/ nell'indirizzo di PostHog) e di aver scelto la regione giusta.`;
  } else if (stato === 429) {
    messaggio = codice === 'api_queries_budget_exceeded' ? 'Per quest\'ora PostHog ha finito le letture concesse: riprova fra un\'ora.' : RALLENTA;
    http = 429;
  } else if (stato >= 500) {
    messaggio = `PostHog ha un problema in questo momento (codice ${stato}): riprova più tardi.`;
    http = 502;
  } else {
    messaggio = `PostHog ha risposto con un errore («${codice || `codice ${stato}`}»).`;
    http = 502;
  }
  const errore = new ErroreJarvis(messaggio, { http });
  errore.posthog = codice || String(stato);
  return errore;
}

/** Le sole due richieste permesse: il progetto (GET) e una query HogQL `SELECT` (POST, che in PostHog legge e basta). */
async function chiamaPosthog(cosa, credenziali, { query = '', fetch, risolvi, tempoMs } = {}) {
  const c = credenzialiPosthog(credenziali);
  const base = `https://${c.host}/api/projects/${c.progetto}/`;
  let richiesta;
  if (cosa === 'progetto') richiesta = { url: base, metodo: 'GET' };
  else if (cosa === 'query' && /^\s*select\b/i.test(query) && !/;/.test(query)) {
    richiesta = { url: `${base}query/`, metodo: 'POST', corpo: JSON.stringify({ query: { kind: 'HogQLQuery', query }, name: NOME_QUERY }), intestazioni: { 'content-type': 'application/json' } };
  } else throw new ErroreJarvis('Questa richiesta a PostHog non è permessa: da PostHog si legge soltanto.', { http: 400 });
  let risposta;
  try {
    risposta = await chiediJson({ ...richiesta, intestazioni: { ...richiesta.intestazioni, authorization: `Bearer ${c.chiave}` }, fetch, risolvi, tempoMs });
  } catch (e) {
    if (erroreDiRete(e)) throw erroreRete(e);
    throw e;
  }
  if (risposta.stato !== 200) throw errorePosthog(risposta.stato, risposta.json, c);
  if (!risposta.json || typeof risposta.json !== 'object') throw new ErroreJarvis('A quell\'host non risponde l\'API di PostHog: controlla di aver scelto US cloud, EU cloud o il nome giusto del tuo server.', { http: 400 });
  return risposta.json;
}

/** Le righe di una risposta HogQL, come oggetti `{ colonna: valore }`. Senza `results` la query non è finita. */
function righe(risposta, colonne) {
  if (!Array.isArray(risposta?.results)) throw new ErroreJarvis('PostHog sta ancora calcolando i numeri: riprova fra qualche minuto.', { http: 503 });
  const nomi = Array.isArray(risposta.columns) && risposta.columns.length === colonne.length ? risposta.columns.map(String) : colonne;
  return risposta.results.filter(Array.isArray).map((r) => Object.fromEntries(nomi.map((n, i) => [n, r[i]])));
}

// ----- prova e lettura -------------------------------------------------------------------------------------------

function zonaValida(nome) {
  if (typeof nome !== 'string' || !/^[A-Za-z0-9_+/-]{1,64}$/.test(nome)) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: nome });
    return true;
  } catch {
    return false;
  }
}

/** I 7 giorni fino a oggi, `AAAA-MM-GG`, contati nel fuso del progetto (come li conta PostHog). */
function ultimiGiorni(adesso, zona) {
  const parti = {};
  for (const p of new Intl.DateTimeFormat('en-US', { timeZone: zona, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(adesso)) parti[p.type] = p.value;
  const oggi = Date.UTC(Number(parti.year), Number(parti.month) - 1, Number(parti.day));
  return Array.from({ length: GIORNI }, (_, i) => new Date(oggi - (GIORNI - 1 - i) * 86400000).toISOString().slice(0, 10));
}

/** La query di sola lettura: per ogni giorno e per tutta la settimana, utenti attivi (persone diverse), pagine viste, eventi. */
function queryUltimiGiorni(dal, al) {
  const dove = `timestamp >= now() - INTERVAL ${GIORNI + 2} DAY AND toDate(timestamp) >= toDate('${dal}') AND toDate(timestamp) <= toDate('${al}')`;
  const colonne = "count(DISTINCT person_id) AS utenti, countIf(event = '$pageview') AS pagine, count() AS eventi";
  return `SELECT toString(toDate(timestamp)) AS giorno, ${colonne} FROM events WHERE ${dove} GROUP BY giorno UNION ALL SELECT 'settimana' AS giorno, ${colonne} FROM events WHERE ${dove}`;
}

/**
 * Prova il collegamento: legge il progetto (il nome) e fa una query minima (`SELECT 1`), così si sa subito se manca
 * uno dei due permessi di lettura. Se non va, un ErroreJarvis con una frase che dice cosa fare (chiave sbagliata o di
 * un'altra regione, permesso mancante, progetto inesistente, host sbagliato o della rete interna, PostHog che non
 * risponde), mai con la chiave o l'indirizzo dentro. `fetch` e `risolvi` servono solo alle prove.
 * @returns {Promise<{ chi: string }>} per esempio «Sito principale (PostHog EU)»
 */
export async function provaPosthog({ credenziali, fetch, risolvi, tempoMs } = {}) {
  const c = credenzialiPosthog(credenziali);
  const progetto = await chiamaPosthog('progetto', c, { fetch, risolvi, tempoMs });
  await chiamaPosthog('query', c, { query: 'SELECT 1', fetch, risolvi, tempoMs });
  const nome = riga(progetto.name, 120) || `Progetto ${c.progetto}`;
  return { chi: `${nome} (${nomeArea(c.host)})` };
}

/**
 * Legge i numeri degli ultimi 7 giorni (oggi compreso), nel fuso orario del progetto: due passi, il progetto e una
 * query (`avanzamento` dice a che punto è: «progetto», poi «numeri»).
 *
 * Il riassunto, piccolo e senza segreti:
 * - `progetto`: il nome del progetto (al massimo 120 caratteri); `area`: «PostHog US», «PostHog EU» o il server;
 * - `fuso`: il fuso orario del progetto, con cui si contano i giorni;
 * - `dal`, `al`: il primo e l'ultimo giorno (`AAAA-MM-GG`);
 * - `giorni`: 7 voci (al massimo 20), dalla più vecchia, ognuna `{ giorno, utenti, pagine, eventi }`: le persone
 *   diverse che hanno fatto qualcosa, le pagine viste (`$pageview`) e tutti gli eventi di quel giorno (0 se nessuno);
 * - `settimana`: `{ utenti, pagine, eventi }` su tutti i 7 giorni (gli utenti contati una volta sola);
 * - `letto`: quando (ISO).
 * @returns {Promise<{ riassunto: { progetto: string, area: string, fuso: string, dal: string, al: string, giorni: { giorno: string, utenti: number, pagine: number, eventi: number }[], settimana: { utenti: number, pagine: number, eventi: number }, letto: string } }>}
 */
export async function leggiPosthog({ credenziali, adesso = new Date(), fetch, risolvi, tempoMs, avanzamento = () => {} } = {}) {
  const c = credenzialiPosthog(credenziali);
  avanzamento({ fatti: 0, totale: 2, fase: 'progetto' });
  const progetto = await chiamaPosthog('progetto', c, { fetch, risolvi, tempoMs });
  const fuso = zonaValida(progetto.timezone) ? progetto.timezone : 'UTC';
  const elenco = ultimiGiorni(adesso, fuso);
  const [dal, al] = [elenco[0], elenco[elenco.length - 1]];
  avanzamento({ fatti: 1, totale: 2, fase: 'numeri' });
  const risposta = await chiamaPosthog('query', c, { query: queryUltimiGiorni(dal, al), fetch, risolvi, tempoMs });
  avanzamento({ fatti: 2, totale: 2, fase: 'fatto' });
  const perGiorno = new Map();
  let settimana = { utenti: 0, pagine: 0, eventi: 0 };
  for (const r of righe(risposta, ['giorno', 'utenti', 'pagine', 'eventi'])) {
    const numeri = { utenti: conteggio(r.utenti), pagine: conteggio(r.pagine), eventi: conteggio(r.eventi) };
    const giorno = typeof r.giorno === 'string' ? r.giorno.slice(0, 10) : '';
    if (r.giorno === 'settimana') settimana = numeri;
    else if (/^\d{4}-\d{2}-\d{2}$/.test(giorno)) perGiorno.set(giorno, numeri);
  }
  return {
    riassunto: {
      progetto: riga(progetto.name, 120) || `Progetto ${c.progetto}`,
      area: nomeArea(c.host),
      fuso,
      dal,
      al,
      giorni: elenco.slice(-MASSIMO_VOCI).map((giorno) => ({ giorno, ...(perGiorno.get(giorno) ?? { utenti: 0, pagine: 0, eventi: 0 }) })),
      settimana,
      letto: adesso.toISOString(),
    },
  };
}
