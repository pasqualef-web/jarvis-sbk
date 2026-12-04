// Il cervello è fermo? Se un ordine per lui resta «nuovo» per qualche minuto e lui non è in attesa, qualcosa non va:
// il suo account ha finito il limite d'uso, il login è scaduto, oppure aspetta qualcosa nel suo terminale. Il pannello
// non legge il terminale: lo deduce dagli ordini e dall'attesa, e il motivo lo sa dal gancio `StopFailure` di Claude
// Code (`cervello/ganci/errore.mjs`), che scatta quando un turno finisce per un errore dell'API e scrive qui
// `cervello-errore.json`.
//
// Il controllo lo fa il pannello ogni mezzo minuto (`controllaSveglia`, in avvia.mjs) e lo salva in `sveglia.json`;
// la pagina lo mostra come avviso nella barra.

import path from 'node:path';
import { attesaViva, statoCervello } from './cervello.mjs';
import { leggiJson, scriviJson } from './file.mjs';
import { istanteValido } from './ore.mjs';

/** Dopo quanto un ordine «nuovo» non preso vuol dire che il cervello non si sveglia. */
export const MINUTI_ORDINE_FERMO = 3;
/** Dopo quanto un ordine «preso» senza nessun passo avanti vuol dire che il cervello si è fermato a metà. */
export const MINUTI_PRESO_FERMO = 20;

/** I tipi di errore che manda il gancio `StopFailure` (documentazione di Claude Code, pagina degli hooks). */
const ERRORI = [
  'rate_limit', 'authentication_failed', 'oauth_org_not_allowed', 'billing_error', 'account_on_hold', 'server_error',
  'invalid_request', 'model_not_found', 'max_output_tokens', 'cloud_credential_error', 'unknown',
];

function riga(valore, massimo) {
  if (typeof valore !== 'string') return null;
  // eslint-disable-next-line no-control-regex
  const t = valore.replace(/[\x00-\x1f\x7f]/g, ' ').replace(/\s+/g, ' ').trim();
  return t ? t.slice(0, massimo) : null;
}

const GIORNI_INGLESI = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

/**
 * Quando torna il limite, dal testo del messaggio di Claude Code: «You've hit your session limit · resets 3:45pm»,
 * «… · resets Mon 12:00am» (forme della pagina «errors» della documentazione), oppure la forma vecchia
 * «Claude AI usage limit reached|<secondi>». L'ora è quella di questo computer (la documentazione non dice il fuso:
 * dedotto). `null` se il testo non lo dice.
 * @returns {string|null} un istante ISO
 */
export function oraDiRitorno(testo, adesso = new Date()) {
  if (typeof testo !== 'string') return null;
  const epoca = testo.match(/\|(\d{10})(?!\d)/);
  if (epoca) return new Date(Number(epoca[1]) * 1000).toISOString();
  const m = testo.match(/resets?\s+(?:(sun|mon|tue|wed|thu|fri|sat)[a-z]*\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/i);
  if (!m) return null;
  let ore = Number(m[2]);
  const minuti = m[3] ? Number(m[3]) : 0;
  const meridiano = m[4]?.toLowerCase();
  if (ore > 23 || minuti > 59 || (meridiano && (ore < 1 || ore > 12))) return null;
  if (meridiano === 'pm' && ore !== 12) ore += 12;
  if (meridiano === 'am' && ore === 12) ore = 0;
  const quando = new Date(adesso.getFullYear(), adesso.getMonth(), adesso.getDate(), ore, minuti, 0, 0);
  if (m[1]) {
    const giorno = GIORNI_INGLESI.indexOf(m[1].toLowerCase());
    let avanti = (giorno - quando.getDay() + 7) % 7;
    if (avanti === 0 && quando <= adesso) avanti = 7;
    quando.setDate(quando.getDate() + avanti);
  } else if (quando <= adesso) {
    quando.setDate(quando.getDate() + 1);
  }
  return quando.toISOString();
}

/**
 * Quello che il gancio `StopFailure` scrive per il pannello. Si tengono solo il tipo d'errore, il dettaglio tecnico e
 * l'ultima riga del messaggio d'errore (quella che dice quando torna il limite); niente altro della conversazione.
 * Funzione pura.
 * @returns {object|null} `null` se l'ingresso non è un errore di fine turno
 */
export function erroreDaGancio(evento, adesso = new Date()) {
  if (!evento || typeof evento !== 'object' || evento.hook_event_name !== 'StopFailure') return null;
  const errore = ERRORI.includes(evento.error) ? evento.error : 'unknown';
  // dell'ultimo messaggio si tiene solo se parla del limite o di un errore dell'API: è il testo dell'errore, non una
  // risposta del cervello
  const messaggio = riga(evento.last_assistant_message, 200);
  const diErrore = messaggio && /limit|rate|resets?|api error|overloaded|login|auth|billing|credit/i.test(messaggio) ? messaggio : null;
  return {
    quando: adesso.toISOString(),
    errore,
    dettaglio: riga(evento.error_details, 120),
    messaggio: diErrore,
    torna: oraDiRitorno(diErrore ?? '', adesso),
  };
}

export function scriviErroreCervello(dati, evento, adesso = new Date()) {
  const errore = erroreDaGancio(evento, adesso);
  if (errore) scriviJson(path.join(dati.cartella, 'cervello-errore.json'), errore);
  return errore;
}

export function leggiErroreCervello(dati) {
  const e = leggiJson(path.join(dati.cartella, 'cervello-errore.json'), null);
  return e && istanteValido(e.quando) && ERRORI.includes(e.errore) ? e : null;
}

/** Il segno di vita del cervello: lo lascia il gancio del freno a ogni strumento che usa. Solo l'ora. */
export function segnaVita(dati, adesso = new Date()) {
  scriviJson(path.join(dati.cartella, 'cervello-vivo.json'), { quando: adesso.toISOString() });
}

export function leggiVita(dati) {
  const v = leggiJson(path.join(dati.cartella, 'cervello-vivo.json'), null);
  return v && istanteValido(v.quando) ? v.quando : null;
}

/** Vero se il segno di vita `vita` è venuto dopo l'accensione `dal` della sessione (tutti e due in ISO). */
export function vitaDopo(vita, dal) {
  if (!istanteValido(vita) || !istanteValido(dal)) return false;
  return new Date(vita).getTime() >= new Date(dal).getTime();
}

/**
 * Il cervello acceso è partito davvero? «Acceso» nasce quando `cervello/sessione.mjs` lancia Claude Code; «partito»
 * quando, da quell'accensione, il gancio del freno ha lasciato almeno un segno di vita: Claude Code ha superato le sue
 * domande della prima volta («Is this a project you trust?», «Claude in Chrome») e lavora. Prima, il gancio non gira.
 * @returns {boolean|null} `null` con il cervello spento
 */
export function cervelloPartito(dati, stato = statoCervello(dati)) {
  if (!stato?.acceso) return null;
  return vitaDopo(leggiVita(dati), stato.dal);
}

const minutiFra = (da, a) => Math.floor((a.getTime() - new Date(da).getTime()) / 60000);
const plurale = (n, uno, tanti) => (n === 1 ? uno : tanti);
const GIORNI = ['domenica', 'lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato'];

/** «alle 14:00», «domani alle 14:00», «lunedì alle 00:00»: l'ora di ritorno detta con il giorno quando non è oggi. */
export function quandoTorna(iso, adesso) {
  const d = new Date(iso);
  const alle = `alle ${d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}`;
  const giorno = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const fra = Math.round((giorno(d) - giorno(adesso)) / 86400000);
  if (fra === 0) return alle;
  if (fra === 1) return `domani ${alle}`;
  if (fra > 1 && fra < 7) return `${GIORNI[d.getDay()]} ${alle}`;
  return `il ${d.toLocaleDateString('it-IT', { day: 'numeric', month: 'long' })} ${alle}`;
}

const LIMITE = ['rate_limit', 'billing_error'];
const LOGIN = ['authentication_failed', 'cloud_credential_error', 'oauth_org_not_allowed'];

/**
 * Il cervello è fermo? Funzione pura.
 *
 * - Con un errore dell'API scritto dal gancio dopo l'ultimo segno di vita (e in questa sessione): fermo subito, anche
 *   a metà di un ordine, con il motivo.
 * - Senza errore: fermo se nessun segno di vita da 3 minuti e un ordine nuovo aspetta da almeno 3 minuti (contati
 *   dall'accensione della sessione, se è arrivato prima); oppure se ha un ordine in mano e nessun segno di vita da 20.
 *   Mai prima del primo segno di vita del gancio da questa accensione: fino ad allora Claude Code aspetta le risposte
 *   alle sue domande della prima volta, e lo dice la pagina.
 * I segni di vita: il gancio del freno a ogni strumento (`cervello-vivo.json`), quando prende un ordine o scrive un
 * passo avanti, l'accensione della sessione.
 * @param {object} cosa
 * @param {{ acceso: boolean, dal: string|null }} cosa.stato
 * @param {boolean} cosa.inAttesa c'è un'attesa accesa
 * @param {object[]} cosa.ordini gli ordini affidati al cervello, nuovi e presi
 * @param {object|null} cosa.errore l'ultimo errore scritto dal gancio `StopFailure`
 * @param {string|null} [cosa.vivo] l'ultimo segno di vita lasciato dal gancio del freno
 * @param {Date} cosa.adesso
 * @returns {null | { dal: string, minuti: number, ordini: number, motivo: 'limite'|'login'|'errore'|'senza-attesa'|'a-meta', torna: string|null, testo: string, breve: string }}
 */
export function diagnosiCervello({ stato, inAttesa, ordini, errore, vivo = null, adesso }) {
  if (!stato?.acceso || inAttesa) return null;
  const nuovi = ordini.filter((o) => o.stato === 'nuovo' && istanteValido(o.creato));
  const presi = ordini.filter((o) => o.stato === 'preso');
  const passi = presi.flatMap((o) => [o.preso, ...(Array.isArray(o.risposte) ? o.risposte.map((r) => r?.quando) : [])]).filter((q) => istanteValido(q));
  const segni = [vivo, stato.dal, ...passi].filter((q) => istanteValido(q)).map((q) => new Date(q).toISOString()).sort();
  const ultimoSegno = segni.at(-1) ?? null;
  const zitto = ultimoSegno ? minutiFra(ultimoSegno, adesso) : Infinity;
  const quanti = nuovi.length + presi.length;
  const coda = quanti
    ? `${quanti} ${plurale(quanti, 'ordine resta', 'ordini restano')} in coda`
    : 'Gli ordini che arrivano restano in coda';

  // l'errore conta se è di questa sessione e nessun segno di vita è venuto dopo
  const valido = errore && istanteValido(stato.dal) && errore.quando >= new Date(stato.dal).toISOString() && (!ultimoSegno || errore.quando >= ultimoSegno) ? errore : null;
  if (valido) {
    const base = { dal: valido.quando, minuti: minutiFra(valido.quando, adesso), ordini: quanti };
    if (LIMITE.includes(valido.errore)) {
      const passato = valido.torna && new Date(valido.torna) <= adesso;
      const quando = !valido.torna ? 'non so quando torna: lo dice il suo terminale'
        : passato ? `doveva tornare ${quandoTorna(valido.torna, adesso)}` : `torna ${quandoTorna(valido.torna, adesso)}`;
      return {
        ...base, motivo: 'limite', torna: valido.torna ?? null,
        breve: `cervello fermo · limite d'uso${valido.torna && !passato ? `, torna ${quandoTorna(valido.torna, adesso)}` : ''}`,
        testo: `Il cervello è fermo: il suo account ha finito il limite d'uso (${quando}). ${coda}. ` +
          `${passato ? 'Adesso' : 'Quando torna'} scrivi /avvio nel suo terminale.`,
      };
    }
    if (LOGIN.includes(valido.errore)) {
      return {
        ...base, motivo: 'login', torna: null,
        breve: 'cervello fermo · login scaduto',
        testo: `Il cervello è fermo: il login del suo account non vale più. ${coda}. Rifai il login nel suo terminale, poi scrivi /avvio.`,
      };
    }
    const detto = valido.messaggio ?? valido.dettaglio ?? valido.errore;
    return {
      ...base, motivo: 'errore', torna: null,
      breve: 'cervello fermo · errore dell\'API',
      testo: `Il cervello è fermo per un errore dell'API («${detto}»). ${coda}. Guarda il suo terminale, poi scrivi /avvio.`,
    };
  }

  // senza errore e senza un segno di vita da questa accensione Claude Code non è ancora partito: aspetta, nella sua
  // finestra, le risposte alle sue domande della prima volta («Is this a project you trust?»). Non è «fermo»: la pagina
  // dice di rispondere lì (lo sa da `vivo`), e non deve consigliare /comandi, che in quella finestra con Invio
  // sceglierebbe «No, exit»
  if (!vitaDopo(vivo, stato.dal)) return null;

  // senza errore: un ordine arrivato prima che la sessione si accendesse aspetta da quando si è accesa
  const inizioAttesa = (o) => [o.creato, stato.dal].filter((q) => istanteValido(q)).map((q) => new Date(q).toISOString()).sort().at(-1);
  const aspettano = nuovi.filter((o) => minutiFra(inizioAttesa(o), adesso) >= MINUTI_ORDINE_FERMO);
  if (aspettano.length && zitto >= MINUTI_ORDINE_FERMO) {
    const dal = aspettano.map(inizioAttesa).sort()[0];
    const minuti = minutiFra(dal, adesso);
    return {
      dal, minuti, ordini: aspettano.length, motivo: 'senza-attesa', torna: null,
      breve: 'cervello fermo · non prende gli ordini',
      testo: `Il cervello non prende gli ordini: ${aspettano.length} ${plurale(aspettano.length, 'ordine aspetta', 'ordini aspettano')} da ${minuti} minuti ` +
        'e non è in attesa. Guarda il suo terminale: di solito basta scrivergli /comandi.',
    };
  }
  if (presi.length && zitto >= MINUTI_PRESO_FERMO) {
    return {
      dal: ultimoSegno, minuti: zitto, ordini: presi.length, motivo: 'a-meta', torna: null,
      breve: 'cervello fermo a metà di un ordine',
      testo: `Il cervello ha un ordine in mano e non dà segni di vita da ${zitto} minuti, e non è in attesa. Guarda il suo terminale: forse aspetta una risposta.`,
    };
  }
  return null;
}

/** Fa il controllo e lo salva in `sveglia.json`. Non dà mai errore: al peggio non dice niente. */
export async function controllaSveglia({ dati, adesso = new Date() }) {
  let fermo = null;
  try {
    const stato = statoCervello(dati);
    if (stato.acceso) {
      const inAttesa = Boolean(await attesaViva(dati.cartella));
      fermo = diagnosiCervello({ stato, inAttesa, ordini: dati.ordiniPerCervello({ tutti: true }), errore: leggiErroreCervello(dati), vivo: leggiVita(dati), adesso });
    }
  } catch {
    fermo = null;
  }
  scriviJson(path.join(dati.cartella, 'sveglia.json'), { controllato: adesso.toISOString(), fermo });
  return fermo;
}

/**
 * Quello che il pannello mostra: il cervello fermo, se lo è ancora. Con il cervello spento non si dice niente, e un
 * controllo di più di due minuti fa (il pannello appena riacceso) non vale; nemmeno uno di prima di questa accensione:
 * parla della sessione di prima (per esempio il suo limite d'uso), e la pagina lo direbbe al posto delle domande
 * della prima volta.
 */
export function leggiSveglia(dati, stato = statoCervello(dati), adesso = new Date()) {
  if (!stato.acceso) return null;
  const s = leggiJson(path.join(dati.cartella, 'sveglia.json'), null);
  if (!s?.fermo || typeof s.fermo.testo !== 'string' || !istanteValido(s.controllato)) return null;
  if (istanteValido(stato.dal) && new Date(s.controllato).getTime() < new Date(stato.dal).getTime()) return null;
  return adesso.getTime() - new Date(s.controllato).getTime() <= 2 * 60000 ? s.fermo : null;
}
