// Microsoft Clarity del sito della persona, letto con il token dell'API di esportazione dei dati («Data Export API»).
// Solo in lettura.
//
// Un amministratore del progetto crea il token in Clarity: «Settings» → «Data Export» → «Generate new API token». Con
// quel token qui si chiama UNA sola cosa, una GET: `project-live-insights`, i numeri del progetto delle ultime 24, 48 o
// 72 ore (sessioni, utenti, pagine per sessione, scorrimento, clic di rabbia, clic morti…).
//
// Clarity permette al massimo 10 chiamate al giorno per progetto (la documentazione: «Maximum of 10 API requests are
// allowed per project per day»), e la prova del collegamento ne usa una. Per questo si rilegge al massimo ogni
// `MINIMO_MINUTI` minuti: 180 minuti fanno 8 letture al giorno e lasciano 2 chiamate per le prove.
//
// La rete passa solo da `chiediJson` di web.mjs: https, mai verso la rete interna, un tempo massimo. Il token non
// finisce mai in un errore o nel riassunto.

import { ErroreJarvis } from '../errori.mjs';
import { chiediJson, CODICI, erroreDiRete } from './web.mjs';

/** Le chiamate che Clarity concede al giorno, per progetto. */
export const CHIAMATE_AL_GIORNO = 10;

/** Ogni quanti minuti al massimo si rilegge: 8 letture al giorno, e restano 2 chiamate per le prove. */
export const MINIMO_MINUTI = 180;

/** L'unico computer a cui si parla. */
export const HOST_PERMESSI = Object.freeze(['www.clarity.ms']);

const URL_INSIGHTS = 'https://www.clarity.ms/export-data/api/v1/project-live-insights';
const MASSIMO_VOCI = 20;

const NON_RISPONDE = 'Clarity non risponde: controlla la connessione a internet e riprova.';
const TOKEN_NON_VALE = 'Clarity non accetta questo token: forse è sbagliato, incompleto o non vale più. In Clarity apri il progetto, «Settings» → «Data Export», crea un token nuovo con «Generate new API token» e incollalo qui.';
const LIMITE = `Per oggi le letture di Clarity sono finite (Clarity ne concede ${CHIAMATE_AL_GIORNO} al giorno per progetto): riprova domani.`;

// ----- testi e numeri puliti -------------------------------------------------------------------------------------

/** Una riga di testo sicura: senza caratteri di controllo (anche quelli che girano il verso del testo), accorciata. */
function riga(valore, massimo) {
  if (typeof valore !== 'string') return '';
  // eslint-disable-next-line no-control-regex
  const t = valore.replace(/[\x00-\x1f\x7f-\x9f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]/g, ' ').replace(/\s+/g, ' ').trim();
  return t.length > massimo ? `${t.slice(0, massimo - 1).trimEnd()}…` : t;
}

/** Un numero non negativo da un numero o da un testo («9554»: Clarity manda i conteggi come testo); `null` se non c'è. */
function numero(valore) {
  const n = typeof valore === 'number' ? valore : typeof valore === 'string' && /^\s*-?\d+(\.\d+)?\s*$/.test(valore) ? Number(valore) : NaN;
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null;
}

/** Il primo campo che c'è fra quelli dati, senza badare a maiuscole e minuscole. */
function campo(oggetto, nomi) {
  if (!oggetto || typeof oggetto !== 'object') return null;
  const chiavi = new Map(Object.keys(oggetto).map((k) => [k.toLowerCase(), k]));
  for (const nome of nomi) {
    const k = chiavi.get(nome.toLowerCase());
    if (k !== undefined) {
      const n = numero(oggetto[k]);
      if (n !== null) return n;
    }
  }
  return null;
}

// ----- le credenziali --------------------------------------------------------------------------------------------

/**
 * Le credenziali pulite dal campo incollato dalla persona: `token`, il token dell'API di esportazione dei dati (un
 * JWT: tre pezzi separati da punti, comincia di solito con «eyJ»). Un «Bearer » davanti si toglie. Se manca o non ha
 * la forma giusta, un ErroreJarvis (http 400) che dice cosa fare, senza il token dentro.
 * @param {{ token?: string }} campi
 * @returns {{ token: string }}
 */
export function credenzialiClarity(campi) {
  const c = campi && typeof campi === 'object' ? campi : {};
  const token = (typeof c.token === 'string' ? c.token.trim() : '').replace(/^bearer\s+/i, '');
  if (!token) throw new ErroreJarvis('Incolla il token di Clarity: lo crei nel progetto, in «Settings» → «Data Export» → «Generate new API token».', { http: 400 });
  if (/\s/.test(token)) throw new ErroreJarvis('Nel token di Clarity ci sono degli spazi: copialo di nuovo, tutto attaccato.', { http: 400 });
  if (token.length < 20 || token.length > 8192 || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*$/.test(token)) {
    throw new ErroreJarvis('Il token di Clarity non ha la forma giusta: è un testo lungo, con due punti in mezzo, che di solito comincia con «eyJ». Copia il valore che Clarity mostra dopo «Generate new API token» (non il nome del token, né l\'ID del progetto).', { http: 400 });
  }
  return { token };
}

// ----- la chiamata -----------------------------------------------------------------------------------------------

function erroreRete(e) {
  if (e?.code === CODICI.interno) return new ErroreJarvis('L\'indirizzo di Clarity porta a questo computer o alla rete interna, non a internet: non ci si collega. Controlla la rete o il DNS di questo computer.', { http: 400 });
  if (e?.code === CODICI.tempo) return new ErroreJarvis('Clarity non ha risposto in tempo: riprova fra qualche minuto.', { http: 504 });
  if (e?.code === CODICI.json || e?.code === CODICI.rimando) return new ErroreJarvis('Clarity ha risposto in un modo che non capisco: riprova più tardi.', { http: 502 });
  if (e?.code === CODICI.grande) return new ErroreJarvis('Clarity ha mandato una risposta troppo grande: non la leggo.', { http: 502 });
  return new ErroreJarvis(NON_RISPONDE, { http: 502 });
}

function erroreClarity(stato) {
  if (stato === 401) return new ErroreJarvis(TOKEN_NON_VALE, { http: 400 });
  if (stato === 403) return new ErroreJarvis('Clarity riconosce il token ma non gli permette di leggere questi dati: crea un token nuovo da «Settings» → «Data Export» (può farlo solo un amministratore del progetto) e incollalo qui.', { http: 400 });
  if (stato === 429) return new ErroreJarvis(LIMITE, { http: 429 });
  if (stato >= 500) return new ErroreJarvis(`Clarity ha un problema in questo momento (codice ${stato}): riprova più tardi.`, { http: 502 });
  return new ErroreJarvis(`Clarity ha risposto con un errore (codice ${stato}).`, { http: 502 });
}

/** La sola chiamata: GET di `project-live-insights` per gli ultimi `giorni` giorni (1, 2 o 3). Restituisce le metriche. */
async function chiediInsights({ credenziali, giorni, fetch, risolvi, tempoMs }) {
  const { token } = credenzialiClarity(credenziali);
  const url = new URL(URL_INSIGHTS);
  url.searchParams.set('numOfDays', String(giorni));
  let risposta;
  try {
    risposta = await chiediJson({ url: url.href, metodo: 'GET', intestazioni: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, fetch, risolvi, tempoMs });
  } catch (e) {
    if (erroreDiRete(e)) throw erroreRete(e);
    throw e;
  }
  if (risposta.stato !== 200) throw erroreClarity(risposta.stato);
  if (!Array.isArray(risposta.json)) throw new ErroreJarvis('Clarity ha risposto in un modo che non capisco: riprova più tardi.', { http: 502 });
  return risposta.json;
}

/** Le metriche per nome, senza spazi e in minuscolo («Dead Click Count» e «DeadClickCount» → `deadclickcount`). */
function perNome(metriche) {
  const fuori = new Map();
  for (const m of metriche) {
    const nome = typeof m?.metricName === 'string' ? m.metricName.replace(/[^A-Za-z]/g, '').toLowerCase() : '';
    if (nome && !fuori.has(nome) && Array.isArray(m.information)) fuori.set(nome, m.information.filter((x) => x && typeof x === 'object'));
  }
  return fuori;
}

/** Il traffico: sessioni, sessioni dei bot, utenti, pagine per sessione (i nomi dei campi come nell'esempio della documentazione). */
function traffico(metriche) {
  const info = metriche.get('traffic')?.[0];
  return {
    sessioni: campo(info, ['totalSessionCount']),
    sessioniBot: campo(info, ['totalBotSessionCount']),
    // la documentazione scrive proprio «distantUserCount»
    utenti: campo(info, ['distantUserCount', 'distinctUserCount']),
    paginePerSessione: campo(info, ['PagesPerSessionPercentage', 'pagesPerSession']),
  };
}

/**
 * Una metrica «a sessioni» (clic di rabbia, clic morti…): in quante sessioni è successo e che percentuale. La
 * documentazione non scrive i campi di queste metriche: si cercano i nomi più probabili, e se non ci sono resta `null`.
 */
function aSessioni(metriche, nome) {
  const info = metriche.get(nome)?.[0];
  if (!info) return null;
  return {
    sessioni: campo(info, ['sessionsCount', 'sessionCount']),
    percentuale: campo(info, ['sessionsWithMetricPercentage', 'percentage']),
  };
}

/**
 * L'indirizzo di una pagina senza la parte dopo «?» e «#» (lì possono esserci dati delle persone o chiavi), al
 * massimo 200 caratteri.
 */
function pagina(valore) {
  if (typeof valore !== 'string') return '';
  const senza = valore.trim().split(/[?#]/)[0];
  return riga(senza.replace(/^https?:\/\//i, ''), 200);
}

/**
 * Prova il collegamento: una lettura delle ultime 24 ore (usa una delle 10 chiamate del giorno). Se non va, un
 * ErroreJarvis con una frase che dice cosa fare (token sbagliato o scaduto, token senza permesso, chiamate del giorno
 * finite, Clarity che non risponde), mai con il token dentro. Clarity non dice il nome del progetto: `chi` dice quante
 * sessioni ha visto. `fetch` e `risolvi` servono solo alle prove.
 * @returns {Promise<{ chi: string }>}
 */
export async function provaClarity({ credenziali, fetch, risolvi, tempoMs } = {}) {
  const metriche = perNome(await chiediInsights({ credenziali, giorni: 1, fetch, risolvi, tempoMs }));
  const { sessioni } = traffico(metriche);
  // le migliaia con il punto, sempre (senza dipendere dalla lingua di questo computer)
  const conPunti = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return { chi: sessioni === null ? 'Progetto Clarity' : `Progetto Clarity (${conPunti(sessioni)} sessioni nelle ultime 24 ore)` };
}

/**
 * Legge i numeri del progetto delle ultime 24 ore (`giorni`: 1, 2 o 3), con una sola chiamata. Clarity li dà in UTC.
 *
 * Il riassunto, piccolo e senza segreti (un numero che Clarity non manda è `null`):
 * - `giorni`: la finestra letta (1 = ultime 24 ore);
 * - `sessioni`, `sessioniBot`, `utenti`, `paginePerSessione`: dal traffico;
 * - `scorrimentoMedio`: quanto in giù si scorre la pagina, in media (percentuale);
 * - `tempo`: `{ totale, attivo }` in secondi, se Clarity lo manda;
 * - `segnali`: i comportamenti di frustrazione, ognuno `{ sessioni, percentuale }` o `null`: `clicRabbia`, `clicMorti`,
 *   `scorrimentoEccessivo`, `ritornoRapido`, `erroriScript`, `clicErrore`;
 * - `pagine`: le pagine più viste, al massimo 20, `{ indirizzo, visite }` (l'indirizzo senza `https://`, senza la parte
 *   dopo «?» e «#», al massimo 200 caratteri);
 * La documentazione scrive solo i campi del traffico (`totalSessionCount`, `totalBotSessionCount`, `distantUserCount`,
 * `PagesPerSessionPercentage`): quelli delle altre metriche sono i nomi più probabili, e un campo che non c'è resta
 * `null` invece di far fallire la lettura.
 * - `letto`: quando (ISO).
 * @returns {Promise<{ riassunto: object }>}
 */
export async function leggiClarity({ credenziali, adesso = new Date(), fetch, risolvi, tempoMs, giorni = 1 } = {}) {
  if (![1, 2, 3].includes(giorni)) throw new ErroreJarvis('Da Clarity si leggono gli ultimi 1, 2 o 3 giorni.', { http: 400 });
  const metriche = perNome(await chiediInsights({ credenziali, giorni, fetch, risolvi, tempoMs }));
  const scorrimento = metriche.get('scrolldepth')?.[0];
  const tempo = metriche.get('engagementtime')?.[0];
  const pagine = (metriche.get('popularpages') ?? [])
    .map((p) => ({ indirizzo: pagina(typeof p.url === 'string' ? p.url : p.URL), visite: campo(p, ['visitsCount', 'visits', 'sessionsCount', 'count']) }))
    .filter((p) => p.indirizzo)
    .sort((a, b) => (b.visite ?? 0) - (a.visite ?? 0))
    .slice(0, MASSIMO_VOCI);
  return {
    riassunto: {
      giorni,
      ...traffico(metriche),
      scorrimentoMedio: campo(scorrimento, ['averageScrollDepth']),
      tempo: tempo ? { totale: campo(tempo, ['totalTime']), attivo: campo(tempo, ['activeTime']) } : null,
      segnali: {
        clicRabbia: aSessioni(metriche, 'rageclickcount'),
        clicMorti: aSessioni(metriche, 'deadclickcount'),
        scorrimentoEccessivo: aSessioni(metriche, 'excessivescroll'),
        ritornoRapido: aSessioni(metriche, 'quickbackclick'),
        erroriScript: aSessioni(metriche, 'scripterrorcount'),
        clicErrore: aSessioni(metriche, 'errorclickcount'),
      },
      pagine,
      letto: adesso.toISOString(),
    },
  };
}
