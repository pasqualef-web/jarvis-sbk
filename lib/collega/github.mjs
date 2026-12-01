// GitHub della persona, letto con un suo token «fine-grained» in sola lettura (comincia con `github_pat_`).
//
// SOLO LETTURA, garantita qui dentro: si chiama soltanto api.github.com, soltanto con GET, e soltanto cinque
// strade (`/user`, `/search/issues`, `/repos/{owner}/{repo}/pulls/{numero}`, `/repos/{owner}/{repo}/commits/{sha}/status`,
// `/repos/{owner}/{repo}/actions/runs`). La rete passa da `chiediJson` (lib/collega/web.mjs): solo https, niente
// rimandi, tempo e dimensione massimi.
//
// Il token serve con quattro permessi dei repository, tutti in sola lettura: «Pull requests», «Commit statuses»,
// «Actions» e «Metadata». I token fine-grained non possono chiamare la Checks API
// (https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens):
// per questo i controlli si leggono dal «combined status» del commit. Le GitHub Actions però scrivono check run e non
// commit status: quando il combined status è vuoto si guardano le run delle Actions per lo stesso commit
// (https://docs.github.com/en/rest/actions/workflow-runs). Senza il permesso «Actions», o con le Actions spente, i
// controlli restano «nessuno».
//
// Il token va solo a api.github.com e non finisce mai in un errore o in quello che si restituisce. Di una PR si tiene
// solo titolo, repository, numero, indirizzo, data e stato dei controlli: mai il testo, i commenti o il codice.

import { codiceTask } from '../codice.mjs';
import { ErroreJarvis } from '../errori.mjs';
import { istanteValido } from '../ore.mjs';
import { CODICI, chiediJson, erroreDiRete } from './web.mjs';

const BASE = 'https://api.github.com';
const TEMPO_MS = 20000;
const MASSIMO_BYTE = 4 * 1024 * 1024;
const MASSIMO_PR = 20;
const MASSIMO_STATI = 10;
const MASSIMO_TITOLO = 200;
const VERSIONE_API = '2022-11-28';

/**
 * Ogni quanti minuti, al minimo, si rilegge GitHub. Una lettura fa al massimo 22 richieste (2 ricerche, fino a 10 PR,
 * 10 fra stati e run delle Actions): ogni 15 minuti sono meno di 100 l'ora, contro le 5000 l'ora che GitHub concede a un token
 * (https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api), e 2 ricerche contro le 30 al
 * minuto della ricerca (https://docs.github.com/en/rest/search/search).
 */
export const MINIMO_MINUTI = 15;

/**
 * @typedef {'verdi'|'rossi'|'in corso'|'nessuno'|'sconosciuto'} StatoControlli
 * Dal `state` del combined status: `success` → verdi, `failure` (o `error`) → rossi, `pending` → in corso.
 * Se il commit non ha nessuno status (GitHub allora dice `pending` con `total_count` 0), dalle run delle Actions:
 * rossi se una run completata ha `conclusion` failure, timed_out, cancelled, action_required o startup_failure;
 * altrimenti in corso se una run non è `completed`; verdi se sono completate con success, neutral o skipped;
 * `nessuno` se non ci sono run, o se l'API delle Actions risponde 403 o 404 (permesso non dato, Actions spente).
 * `sconosciuto` quando non si è letto (una chiamata non è riuscita, o le chiamate della lettura sono finite).
 */

/**
 * @typedef {object} VoceGithub una PR nel riassunto
 * @property {string} repo `owner/nome`
 * @property {number} numero
 * @property {string} titolo su una riga, ripulito, al massimo 200 caratteri
 * @property {string} link sempre `https://github.com/<owner>/<nome>/pull/<numero>`
 * @property {string} aggiornata istante ISO dell'ultimo aggiornamento
 * @property {boolean} bozza
 * @property {StatoControlli} controlli
 */

/**
 * @typedef {object} RiassuntoGithub piccolo e senza segreti: niente token, niente testo delle PR
 * @property {string} letta istante ISO della lettura
 * @property {VoceGithub[]} mie le PR aperte scritte dalla persona (al massimo 20, le aggiornate più di recente prima)
 * @property {VoceGithub[]} revisioni le PR aperte dove le chiedono una revisione, anche come membro di un team (al massimo 20)
 * @property {{ mie: number, revisioni: number }} totali quante sono per GitHub (possono essere più di 20)
 */

// ----- testi ------------------------------------------------------------------------------------------------

/** Qualcosa che somiglia a un token di GitHub (`github_pat_…`, `ghp_…`, `gho_…`, `ghu_…`, `ghs_…`, `ghr_…`). */
const SOMIGLIA_TOKEN = /github_pat_[A-Za-z0-9_]+|gh[pousr]_[A-Za-z0-9_]+/g;

/** Un testo su una riga sola, senza caratteri di controllo né invisibili, senza niente che somigli a un token. */
function riga(valore, massimo, token = '') {
  let t = typeof valore === 'string' ? valore : '';
  if (token) t = t.split(token).join('…');
  // eslint-disable-next-line no-control-regex
  t = t.replace(SOMIGLIA_TOKEN, '…').replace(/[\x00-\x1f\x7f-\x9f​-‏‪-‮⁠-⁩﻿]/g, ' ').replace(/\s+/g, ' ').trim();
  return t.length > massimo ? `${t.slice(0, massimo - 1).trimEnd()}…` : t;
}

// ----- errori -----------------------------------------------------------------------------------------------

const FRASI = {
  accesso: 'GitHub non accetta questo token: è sbagliato, scaduto o revocato. Creane uno nuovo «Fine-grained», in sola lettura, e incollalo qui.',
  limite: 'GitHub chiede di rallentare: troppe richieste in poco tempo. Riprova più tardi.',
  rifiutato: 'GitHub non permette questa lettura con questo token: controlla che abbia, in sola lettura, i permessi «Pull requests», «Commit statuses», «Actions» e «Metadata».',
  rete: 'GitHub non risponde: controlla la connessione a internet e riprova.',
  tempo: 'GitHub non ha risposto in tempo: riprova fra poco.',
  interno: 'L\'indirizzo di GitHub porta a un computer della rete interna: non mi collego. Controlla la rete.',
  formato: 'GitHub ha risposto in un modo che non capisco: riprova più tardi.',
};

const HTTP = { accesso: 400, rifiutato: 400, limite: 503, rete: 503, tempo: 503, guasto: 503 };

/**
 * Un errore da mostrare alla persona, mai con il token dentro. `tipo` dice cosa è successo: `accesso` (401),
 * `limite` (403 o 429 per il limite di richieste), `rifiutato` (un altro 403), `rete`, `tempo`, `interno`,
 * `formato`, `guasto` (un 5xx), `errore` (un altro codice).
 */
function erroreGithub(tipo, stato = 0) {
  let frase = FRASI[tipo];
  if (tipo === 'guasto') frase = `GitHub ha un problema in questo momento (codice ${stato}): riprova più tardi.`;
  if (!frase) frase = `GitHub ha risposto con un errore (codice ${stato}).`;
  const errore = new ErroreJarvis(frase, { http: HTTP[tipo] ?? 502 });
  errore.tipo = tipo;
  errore.stato = stato;
  return errore;
}

/** Il limite di richieste: 429, oppure un 403 con i segni del limite (https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api). */
function eLimite(risposta) {
  if (risposta.stato === 429) return true;
  if (risposta.stato !== 403) return false;
  const messaggio = typeof risposta.json?.message === 'string' ? risposta.json.message : '';
  return risposta.intestazione('x-ratelimit-remaining') === '0' || risposta.intestazione('retry-after') !== null || /rate limit/i.test(messaggio);
}

function erroreDaStato(risposta) {
  const s = risposta.stato;
  if (s === 401) return erroreGithub('accesso', s);
  if (eLimite(risposta)) return erroreGithub('limite', s);
  if (s === 403) return erroreGithub('rifiutato', s);
  if (s >= 500) return erroreGithub('guasto', s);
  return erroreGithub('errore', Number.isInteger(s) ? s : 0);
}

function erroreDaCodice(code) {
  if (code === CODICI.tempo) return erroreGithub('tempo');
  if (code === CODICI.interno) return erroreGithub('interno');
  if (code === CODICI.rimando || code === CODICI.json || code === CODICI.grande || code === CODICI.indirizzo) return erroreGithub('formato');
  return erroreGithub('rete');
}

// ----- il token ---------------------------------------------------------------------------------------------

const FINE_GRAINED = /^github_pat_[A-Za-z0-9_]{20,300}$/;

/**
 * Il token dai campi della pagina (`campi.token`), pulito dagli spazi intorno. Deve essere un token fine-grained
 * (comincia con `github_pat_`, https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/about-authentication-to-github):
 * un token classico (`ghp_`) si rifiuta, perché vede tutto quello che vedi tu e non si limita alla sola lettura.
 * @param {{ token?: string }} campi
 * @returns {{ token: string }}
 * @throws {ErroreJarvis} (http 400) con una frase, senza mai il token dentro
 */
export function credenzialiGithub(campi) {
  const v = campi && typeof campi === 'object' && !Array.isArray(campi) ? campi : {};
  const token = typeof v.token === 'string' ? v.token.trim() : '';
  const errore = (frase) => new ErroreJarvis(frase, { http: 400 });
  if (!token) throw errore('Incolla il token di GitHub: un token «Fine-grained» in sola lettura, che comincia con github_pat_.');
  if (/^ghp_/.test(token)) {
    throw errore('Questo è un token classico (comincia con ghp_): vede tutto quello che vedi tu, anche in scrittura. Creane uno «Fine-grained» in sola lettura (Settings → Developer settings → Personal access tokens → Fine-grained tokens): comincia con github_pat_.');
  }
  if (/^gh[ousr]_/.test(token)) throw errore('Questo non è un token personale: serve un token «Fine-grained» in sola lettura, che comincia con github_pat_.');
  if (!FINE_GRAINED.test(token)) throw errore('Il token di GitHub non ha la forma giusta: un token «Fine-grained» comincia con github_pat_ ed è tutto attaccato, senza spazi.');
  return { token };
}

// ----- le richieste ------------------------------------------------------------------------------------------

/** Una GET a api.github.com: il dato JSON se GitHub risponde 2xx, altrimenti un `ErroreJarvis` con un `tipo`. */
async function chiedi(percorso, parametri, { token, fetch, risolvi, tempoMs }) {
  const url = new URL(percorso, BASE);
  for (const [k, v] of Object.entries(parametri ?? {})) url.searchParams.set(k, String(v));
  let risposta;
  try {
    risposta = await chiediJson({
      url: url.href,
      intestazioni: { accept: 'application/vnd.github+json', authorization: `Bearer ${token}`, 'x-github-api-version': VERSIONE_API },
      tempoMs,
      massimoByte: MASSIMO_BYTE,
      fetch,
      risolvi,
    });
  } catch (e) {
    if (!erroreDiRete(e)) throw e;
    throw erroreDaCodice(e.code);
  }
  if (risposta.stato < 200 || risposta.stato >= 300) throw erroreDaStato(risposta);
  if (!risposta.json || typeof risposta.json !== 'object') throw erroreGithub('formato');
  return risposta.json;
}

function opzioniDi({ credenziali, fetch, risolvi, tempoMs }) {
  const { token } = credenzialiGithub(credenziali);
  const tempo = Number.isFinite(tempoMs) && tempoMs > 0 ? Math.min(tempoMs, 60000) : TEMPO_MS;
  return { token, fetch, risolvi, tempoMs: tempo };
}

// ----- la prova ----------------------------------------------------------------------------------------------

const LOGIN = /^[A-Za-z0-9](?:[A-Za-z0-9_-]{0,98})$/;

/**
 * Prova il collegamento: `GET /user`. Il token classico si rifiuta prima di chiamare.
 * @param {{ credenziali: { token: string }, fetch?: Function, risolvi?: Function, tempoMs?: number }} opzioni
 *   `fetch` e `risolvi` solo per le prove
 * @returns {Promise<{ chi: string }>} «login (nome)», oppure solo il login se il nome non c'è
 * @throws {ErroreJarvis} con una frase in italiano e un `tipo`, senza mai il token
 */
export async function provaGithub({ credenziali, fetch, risolvi, tempoMs } = {}) {
  const o = opzioniDi({ credenziali, fetch, risolvi, tempoMs });
  const io = await chiedi('/user', null, o);
  const login = typeof io.login === 'string' && LOGIN.test(io.login) ? io.login : '';
  if (!login) throw erroreGithub('formato');
  const nome = riga(io.name, 120, o.token);
  return { chi: nome && nome !== login ? `${login} (${nome})` : login };
}

// ----- la lettura --------------------------------------------------------------------------------------------

const INDIRIZZO_PR = /^https:\/\/github\.com\/([A-Za-z0-9][A-Za-z0-9_-]{0,99})\/([A-Za-z0-9_.-]{1,100})\/pull\/([1-9][0-9]{0,9})$/;
const SHA = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/;

/** L'indirizzo di una PR, solo se è proprio `https://github.com/<owner>/<nome>/pull/<numero>`; altrimenti `null`. */
function indirizzoPr(valore) {
  if (typeof valore !== 'string') return null;
  const pezzi = valore.match(INDIRIZZO_PR);
  if (!pezzi) return null;
  let u;
  try {
    u = new URL(valore);
  } catch {
    return null;
  }
  const percorso = `/${pezzi[1]}/${pezzi[2]}/pull/${pezzi[3]}`;
  // `new URL` risolve i pezzi come `..`: se il percorso cambia, l'indirizzo non era quello che sembrava
  if (u.hostname !== 'github.com' || u.port || u.pathname !== percorso) return null;
  return { link: `https://github.com${percorso}`, owner: pezzi[1], nome: pezzi[2], numero: Number(pezzi[3]) };
}

/** Una voce della ricerca nella forma del riassunto, oppure `null` se è malfatta (e allora si scarta). */
function voceDa(item, token) {
  if (!item || typeof item !== 'object' || !item.pull_request || typeof item.pull_request !== 'object') return null;
  const indirizzo = indirizzoPr(item.html_url);
  if (!indirizzo || item.number !== indirizzo.numero) return null;
  const titolo = riga(item.title, MASSIMO_TITOLO, token);
  const aggiornata = istanteValido(item.updated_at);
  if (!titolo || !aggiornata) return null;
  return { repo: `${indirizzo.owner}/${indirizzo.nome}`, numero: indirizzo.numero, titolo, link: indirizzo.link, aggiornata, bozza: item.draft === true, controlli: 'sconosciuto' };
}

/** Prima le aggiornate più di recente; a parità per repository e poi per numero. */
function piuRecentiPrima(a, b) {
  const differenza = Date.parse(b.aggiornata) - Date.parse(a.aggiornata);
  if (differenza !== 0) return differenza;
  if (a.repo !== b.repo) return a.repo < b.repo ? -1 : 1;
  return b.numero - a.numero;
}

async function cerca(qualificatore, o) {
  const risposta = await chiedi('/search/issues', { q: `is:pr is:open ${qualificatore}`, sort: 'updated', order: 'desc', per_page: MASSIMO_PR }, o);
  if (!Array.isArray(risposta.items)) throw erroreGithub('formato');
  const viste = new Set();
  const voci = [];
  for (const item of risposta.items) {
    const voce = voceDa(item, o.token);
    if (!voce || viste.has(voce.link)) continue;
    viste.add(voce.link);
    voci.push(voce);
  }
  voci.sort(piuRecentiPrima);
  const totale = Number.isSafeInteger(risposta.total_count) && risposta.total_count >= 0 ? risposta.total_count : voci.length;
  return { voci: voci.slice(0, MASSIMO_PR), totale: Math.max(totale, Math.min(voci.length, MASSIMO_PR)) };
}

/** Il combined status in una parola (https://docs.github.com/en/rest/commits/statuses). */
function traduciStato(json) {
  if (json?.total_count === 0 && (!Array.isArray(json.statuses) || json.statuses.length === 0)) return 'nessuno';
  if (json?.state === 'success') return 'verdi';
  if (json?.state === 'failure' || json?.state === 'error') return 'rossi';
  if (json?.state === 'pending') return 'in corso';
  return 'sconosciuto';
}

const RUN_ROSSE = new Set(['failure', 'timed_out', 'cancelled', 'action_required', 'startup_failure']);
const RUN_BUONE = new Set(['success', 'neutral', 'skipped']);

/** Le run delle Actions di un commit in una parola (https://docs.github.com/en/rest/actions/workflow-runs). */
function traduciRuns(json, sha) {
  if (!Array.isArray(json?.workflow_runs)) throw erroreGithub('formato');
  let buone = 0;
  let inCorso = false;
  for (const run of json.workflow_runs) {
    if (!run || typeof run !== 'object' || (typeof run.head_sha === 'string' && run.head_sha.toLowerCase() !== sha)) continue;
    const status = typeof run.status === 'string' ? run.status : null;
    if (status !== null && status !== 'completed') {
      inCorso = true;
      continue;
    }
    if (RUN_ROSSE.has(run.conclusion)) return 'rossi';
    if (RUN_BUONE.has(run.conclusion)) buone += 1;
  }
  if (inCorso) return 'in corso';
  return buone > 0 ? 'verdi' : 'nessuno';
}

/**
 * Lo stato dei controlli di una PR: lo sha dell'ultimo commit (`head.sha`), il suo combined status e, se è vuoto,
 * le run delle Actions. `giro.chiamate` conta insieme stati e run (al massimo `MASSIMO_STATI` per lettura);
 * `giro.actions` diventa falso quando GitHub dice che il token non ha il permesso «Actions», così non si chiede più.
 */
async function controlliDi(voce, o, giro) {
  const [owner, nome] = voce.repo.split('/');
  const radice = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(nome)}`;
  const pr = await chiedi(`${radice}/pulls/${voce.numero}`, null, o);
  const sha = typeof pr?.head?.sha === 'string' ? pr.head.sha.toLowerCase() : '';
  if (!SHA.test(sha)) throw erroreGithub('formato');
  if (typeof pr.draft === 'boolean') voce.bozza = pr.draft;
  giro.chiamate += 1;
  const combinato = traduciStato(await chiedi(`${radice}/commits/${sha}/status`, null, o));
  if (combinato !== 'nessuno' || !giro.actions) return combinato;
  // le chiamate della lettura sono finite: le Actions di questo commit non si sono guardate
  if (giro.chiamate >= MASSIMO_STATI) return 'sconosciuto';
  giro.chiamate += 1;
  try {
    return traduciRuns(await chiedi(`${radice}/actions/runs`, { head_sha: sha, per_page: 20 }, o), sha);
  } catch (e) {
    // 403 (permesso «Actions» non dato) o 404 (Actions spente): nessun controllo, e la lettura continua
    if (e instanceof ErroreJarvis && e.tipo === 'rifiutato') {
      giro.actions = false;
      return 'nessuno';
    }
    if (e instanceof ErroreJarvis && e.tipo === 'errore' && e.stato === 404) return 'nessuno';
    throw e;
  }
}

/** Gli errori dopo i quali non si chiama più: insistere non serve (o peggiora il limite). */
const SI_FERMA = new Set(['accesso', 'limite', 'rete', 'tempo', 'interno']);

/**
 * Legge le PR aperte della persona e quelle dove le chiedono una revisione, con lo stato dei controlli (prima le sue,
 * poi le revisioni; le aggiornate più di recente prima) finché bastano 10 chiamate fra combined status e run delle
 * Actions. Se lo stato di una PR non si legge, resta «sconosciuto» e la lettura continua; dopo un errore di accesso,
 * di limite, di rete o di tempo non si leggono altri stati. Il token classico si rifiuta prima di chiamare.
 *
 * Ricerche: `is:pr is:open author:@me` e `is:pr is:open review-requested:@me`
 * (https://docs.github.com/en/search-github/searching-on-github/searching-issues-and-pull-requests).
 *
 * @param {object} opzioni
 * @param {{ token: string }} opzioni.credenziali
 * @param {Date} [opzioni.adesso]
 * @param {Function} [opzioni.fetch] solo per le prove
 * @param {Function} [opzioni.risolvi] solo per le prove: il DNS della strada vera
 * @param {number} [opzioni.tempoMs] il tempo massimo di ogni richiesta
 * @param {(passo: { fatti: number, totale: number, fase: string }) => void} [opzioni.avanzamento]
 *   fasi `pr` (le ricerche), `controlli` (gli stati, uno per uno), `fatto`
 * @returns {Promise<{ riassunto: RiassuntoGithub }>}
 * @throws {ErroreJarvis} con una frase in italiano e un `tipo` se il token non va o una ricerca non riesce
 */
export async function leggiGithub({ credenziali, adesso = new Date(), fetch, risolvi, tempoMs, avanzamento = () => {} } = {}) {
  const o = opzioniDi({ credenziali, fetch, risolvi, tempoMs });
  const letta = adesso instanceof Date && Number.isFinite(adesso.getTime()) ? adesso.toISOString() : new Date().toISOString();

  avanzamento({ fatti: 0, totale: 0, fase: 'pr' });
  const mie = await cerca('author:@me', o);
  const revisioni = await cerca('review-requested:@me', o);

  const daLeggere = [];
  const viste = new Set();
  for (const voce of [...mie.voci, ...revisioni.voci]) {
    if (daLeggere.length >= MASSIMO_STATI) break;
    if (viste.has(voce.link)) continue;
    viste.add(voce.link);
    daLeggere.push(voce);
  }
  const giro = { chiamate: 0, actions: true };
  for (let i = 0; i < daLeggere.length && giro.chiamate < MASSIMO_STATI; i += 1) {
    avanzamento({ fatti: i, totale: daLeggere.length, fase: 'controlli' });
    try {
      daLeggere[i].controlli = await controlliDi(daLeggere[i], o, giro);
    } catch (e) {
      // un errore di programmazione non si nasconde; tutto il resto lascia la PR con i controlli «sconosciuto»
      if (!(e instanceof ErroreJarvis)) throw e;
      if (SI_FERMA.has(e.tipo)) break;
    }
  }
  // la stessa PR può stare in tutte e due le liste: lo stato letto vale per tutte e due
  const letti = new Map(daLeggere.map((v) => [v.link, v]));
  const copia = (v) => ({ ...(letti.get(v.link) ?? v) });
  avanzamento({ fatti: daLeggere.length, totale: daLeggere.length, fase: 'fatto' });
  return {
    riassunto: {
      letta,
      mie: mie.voci.map(copia),
      revisioni: revisioni.voci.map(copia),
      totali: { mie: mie.totale, revisioni: revisioni.totale },
    },
  };
}

// ----- per il riquadro «Le tue PR» -------------------------------------------------------------------------------

const CONTROLLI_PANNELLO = new Set(['verdi', 'rossi', 'in corso', 'nessuno']);

/**
 * Le PR del riassunto nella forma del riquadro «Le tue PR» del pannello (la stessa di `leggiPr` in lib/github.mjs):
 * `{ numero, titolo, repo, link, bozza, aggiornata, controlli, revisione, task }`. Solo le PR scritte dalla persona
 * (`mie`): quelle dove le chiedono una revisione restano nel riassunto. `controlli` «sconosciuto» diventa `null`;
 * `revisione` è sempre `null` (il combined status non la dice); `task` è il codice trovato nel titolo con `regola`
 * (`fonti.orca.codice`), altrimenti `null`. Funzione pura: le voci malfatte si scartano, non dà mai errore.
 * @param {RiassuntoGithub} riassunto
 * @param {{ schema: string, forma: string } | null} [regola]
 * @returns {object[]}
 */
export function prDalRiassunto(riassunto, regola = null) {
  const mie = Array.isArray(riassunto?.mie) ? riassunto.mie : [];
  const pr = [];
  const viste = new Set();
  for (const v of mie) {
    if (!v || typeof v !== 'object') continue;
    const indirizzo = indirizzoPr(v.link);
    if (!indirizzo || v.numero !== indirizzo.numero || v.repo !== `${indirizzo.owner}/${indirizzo.nome}` || viste.has(indirizzo.link)) continue;
    const titolo = riga(v.titolo, MASSIMO_TITOLO);
    const aggiornata = istanteValido(v.aggiornata);
    if (!titolo || !aggiornata) continue;
    viste.add(indirizzo.link);
    pr.push({
      numero: indirizzo.numero,
      titolo,
      repo: v.repo,
      link: indirizzo.link,
      bozza: v.bozza === true,
      aggiornata,
      controlli: CONTROLLI_PANNELLO.has(v.controlli) ? v.controlli : null,
      revisione: null,
      task: codiceTask(titolo, regola),
    });
    if (pr.length >= MASSIMO_PR) break;
  }
  return pr;
}
