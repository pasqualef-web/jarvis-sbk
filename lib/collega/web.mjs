// Le richieste ai servizi collegati dal pannello (GitHub, Sentry, PostHog, Clarity, CloudWatch): una sola strada,
// sempre la stessa, così le regole valgono per tutti.
//
// - Solo https. Niente rimandi: un'API che rimanda altrove è una risposta che non si segue.
// - Mai verso la rete interna, anche quando l'indirizzo lo sceglie la persona (Sentry o PostHog sul proprio server):
//   un IP scritto si controlla prima, un nome si risolve una volta sola e la connessione va proprio agli indirizzi
//   controllati (lib/collega/indirizzi.mjs).
// - Un tempo massimo e una dimensione massima della risposta.
// - Gli errori hanno solo un `code` (vedi CODICI): mai l'indirizzo, mai le intestazioni (dove sta la chiave), mai il
//   testo della risposta. Ogni connettore li traduce nelle sue frasi.
//
// Nelle prove si passa `fetch` (un finto, con la forma del fetch di Node): allora gli IP scritti si controllano lo
// stesso, i nomi no (non si risolve niente). `risolvi` sostituisce il DNS della strada vera.

import https from 'node:https';
import { CODICE_INTERNO, ipPubblico, ipScritto, lookupControllata } from './indirizzi.mjs';

export const CODICI = Object.freeze({
  rete: 'ERR_WEB_RETE',
  tempo: 'ERR_WEB_TEMPO',
  interno: CODICE_INTERNO,
  indirizzo: 'ERR_WEB_INDIRIZZO',
  rimando: 'ERR_WEB_RIMANDO',
  grande: 'ERR_WEB_TROPPO_GRANDE',
  json: 'ERR_WEB_NON_JSON',
});

const TEMPO_MS = 20000;
const MASSIMO_BYTE = 8 * 1024 * 1024;

const errore = (code) => Object.assign(new Error(`richiesta non riuscita (${code})`), { code });

/** L'indirizzo, controllato: https, niente utente o password dentro, niente IP della rete interna. */
export function indirizzoSicuro(valore) {
  let url;
  try {
    url = new URL(valore);
  } catch {
    throw errore(CODICI.indirizzo);
  }
  if (url.protocol !== 'https:' || url.username || url.password || !url.hostname) throw errore(CODICI.indirizzo);
  const ip = ipScritto(url.hostname);
  if (ip && !ipPubblico(ip)) throw errore(CODICI.interno);
  url.hash = '';
  return url;
}

function richiestaVera(url, { metodo, intestazioni, corpo, segnale, risolvi }) {
  return new Promise((risolto, rifiuta) => {
    const r = https.request(url, { method: metodo, headers: intestazioni, agent: false, signal: segnale, lookup: lookupControllata({ risolvi }) }, (risposta) => {
      risolto({
        status: risposta.statusCode,
        headers: { get: (nome) => { const v = risposta.headers[String(nome).toLowerCase()]; return v === undefined ? null : Array.isArray(v) ? v.join(', ') : String(v); } },
        leggi: async (massimo) => {
          const pezzi = [];
          let totale = 0;
          for await (const pezzo of risposta) {
            totale += pezzo.length;
            if (totale > massimo) {
              risposta.destroy();
              throw errore(CODICI.grande);
            }
            pezzi.push(pezzo);
          }
          if (!risposta.complete) throw errore(CODICI.rete);
          return Buffer.concat(pezzi);
        },
        chiudi: () => risposta.destroy(),
      });
    });
    r.on('error', rifiuta);
    if (corpo !== null && corpo !== undefined) r.write(corpo);
    r.end();
  });
}

function daFetch(risposta) {
  return {
    status: risposta.status,
    headers: risposta.headers,
    leggi: async (massimo) => {
      const b = Buffer.from(await risposta.arrayBuffer());
      if (b.length > massimo) throw errore(CODICI.grande);
      return b;
    },
    chiudi: () => risposta.body?.cancel?.().catch(() => {}),
  };
}

/**
 * Una richiesta che si aspetta JSON. Restituisce `{ stato, intestazione(nome), json }`; `json` è `null` se il corpo è
 * vuoto. Lancia solo errori con un `code` di CODICI (o quelli del DNS), mai con segreti dentro.
 * @param {object} cosa
 * @param {string} cosa.url
 * @param {string} [cosa.metodo] di base GET (un POST solo per le API che leggono così, per esempio una query)
 * @param {Record<string, string>} [cosa.intestazioni]
 * @param {string|Buffer|null} [cosa.corpo]
 * @param {Function} [cosa.fetch] solo per le prove
 * @param {Function} [cosa.risolvi] solo per le prove: il DNS della strada vera
 */
export async function chiediJson({ url, metodo = 'GET', intestazioni = {}, corpo = null, tempoMs = TEMPO_MS, massimoByte = MASSIMO_BYTE, fetch, risolvi } = {}) {
  const u = indirizzoSicuro(url);
  const controllo = new AbortController();
  const timer = setTimeout(() => controllo.abort(), tempoMs);
  const testa = { accept: 'application/json', 'user-agent': 'assistente-ai', ...intestazioni };
  try {
    let risposta;
    try {
      risposta = typeof fetch === 'function'
        ? daFetch(await fetch(u.href, { method: metodo, headers: testa, body: corpo ?? undefined, redirect: 'manual', signal: controllo.signal }))
        : await richiestaVera(u, { metodo, intestazioni: testa, corpo, segnale: controllo.signal, risolvi });
    } catch (e) {
      if (e?.code === CODICE_INTERNO) throw errore(CODICI.interno);
      throw errore(controllo.signal.aborted ? CODICI.tempo : CODICI.rete);
    }
    if (risposta.status >= 300 && risposta.status < 400) {
      risposta.chiudi();
      throw errore(CODICI.rimando);
    }
    let byte;
    try {
      byte = await risposta.leggi(massimoByte);
    } catch (e) {
      if (e?.code === CODICI.grande) throw e;
      throw errore(controllo.signal.aborted ? CODICI.tempo : CODICI.rete);
    }
    const testo = byte.toString('utf8').trim();
    let json = null;
    if (testo) {
      try {
        json = JSON.parse(testo);
      } catch {
        if (risposta.status < 400) throw errore(CODICI.json);
        json = null; // una pagina d'errore non in JSON: conta il codice
      }
    }
    return { stato: risposta.status, intestazione: (nome) => risposta.headers.get(nome), json };
  } finally {
    clearTimeout(timer);
  }
}

/** Vero se `e` è un errore di questo modulo (o del DNS): i connettori lo traducono, tutto il resto è inatteso. */
export function erroreDiRete(e) {
  return Object.values(CODICI).includes(e?.code) || ['ENOTFOUND', 'EAI_AGAIN', 'EAI_FAIL', 'EAI_NONAME', 'EAI_NODATA'].includes(e?.code);
}
