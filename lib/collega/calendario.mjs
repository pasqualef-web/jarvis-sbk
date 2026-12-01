// Il calendario della persona, letto dal suo indirizzo iCal privato. Solo in lettura.
//
// Google Calendar («Indirizzo segreto in formato iCal»), Outlook («Pubblica calendario», il link ICS) e iCloud (il
// link pubblico) danno un indirizzo che restituisce tutto il calendario come un file di testo. Qui lo si scarica con
// una sola richiesta GET (verso il calendario non si scrive niente). Il file intero (fino a 25 MB) passa in memoria
// per essere letto, ma di ogni riunione si tengono SOLO chi, quando, il titolo e la durata: la descrizione, il luogo, i
// collegamenti e gli allegati si scartano subito, e non si salvano né si restituiscono mai.
//
// L'indirizzo è segreto come una password (chi lo ha legge il calendario): non finisce mai in un messaggio d'errore.

import crypto from 'node:crypto';
import http from 'node:http';
import https from 'node:https';
import { ErroreJarvis } from '../errori.mjs';
import { CODICE_INTERNO, erroreInterno, ipPubblico, ipScritto, lookupControllata } from './indirizzi.mjs';

const GIORNO = 86400000;
const MASSIMO_INDIRIZZO = 2048;
const TEMPO_MS = 20000;
const MASSIMO_BYTE = 25 * 1024 * 1024;
const MASSIMO_EVENTI = 2000;
/** Gli eventi letti da un file: oltre, il file non è un calendario di una persona. */
const MASSIMO_VEVENT = 200000;
const MASSIMO_RIMANDI = 5;
/** I periodi (giorni, settimane, mesi, anni) guardati per ogni regola che si ripete. */
const MASSIMO_PERIODI = 100000;
const EMAIL = /^[^\s<>@,;:"]+@[^\s<>@,;:"]+\.[^\s<>@,;:"]+$/;
/** L'ora di questo computer: per gli orari scritti senza fuso, o con un fuso che non si riconosce. */
const LOCALE = 'locale';

const COSA_INCOLLARE = 'Incolla l\'indirizzo del calendario in formato iCal: in Google Calendar è nelle impostazioni del calendario, «Indirizzo segreto in formato iCal»; in Outlook è il link ICS di «Pubblica calendario». Comincia con https:// o webcal://.';
const NON_RAGGIUNGIBILE = 'Il calendario non risponde: controlla la connessione a internet e riprova. Se succede ancora, ricopia l\'indirizzo.';
const TEMPO_SCADUTO = 'Il calendario non ha risposto in tempo: riprova fra qualche minuto.';
const LINK_NON_VALIDO = 'Il calendario non accetta questo indirizzo: forse è sbagliato, oppure non vale più (succede quando lo si reimposta). Copialo di nuovo dalle impostazioni del calendario e incollalo qui.';
const NON_CALENDARIO = 'A quell\'indirizzo non c\'è un calendario in formato iCal: copia l\'«Indirizzo segreto in formato iCal» (Google) o il link ICS (Outlook), non l\'indirizzo della pagina web.';
const TROPPO_GRANDE = 'Il calendario è troppo grande da leggere (oltre 25 MB): prova con un calendario con meno anni di storia.';
const RIMANDO_NON_SICURO = 'L\'indirizzo del calendario rimanda a una pagina non sicura: non la seguo. Controlla di aver copiato il link giusto.';
const RETE_INTERNA = 'L\'indirizzo del calendario porta a questo computer o alla rete interna (casa, ufficio), non a un calendario su internet: non lo apro. Copia l\'indirizzo iCal dalle impostazioni del calendario.';
const INTESTAZIONI = { accept: 'text/calendar, text/plain;q=0.9, */*;q=0.5' };

// ----- l'indirizzo ---------------------------------------------------------------------------------------------

/**
 * Controlla l'indirizzo incollato dalla persona e lo restituisce pulito. Vanno bene `https://` e `webcal://` (che
 * diventa `https://`); niente nome utente o password dentro; niente IP della rete interna o di questo computer (anche
 * scritti come 127.1, 0x7f000001 o [::ffff:127.0.0.1]): con un IP la richiesta non passa dal DNS, quindi si controlla
 * qui. I nomi si controllano quando si collega (`lookupControllata`). `http://127.0.0.1` passa SOLO con
 * `{ perProva: true }`: serve alle prove, che non escono da questo computer.
 * @returns {string} l'indirizzo, pronto per la richiesta
 */
export function indirizzoCalendario(valore, { perProva = false } = {}) {
  const testo = typeof valore === 'string' ? valore.trim() : '';
  if (!testo) throw new ErroreJarvis(COSA_INCOLLARE);
  if (testo.length > MASSIMO_INDIRIZZO) throw new ErroreJarvis('L\'indirizzo del calendario è troppo lungo: copia solo il link, senza altro testo.');
  if (/\s/.test(testo)) throw new ErroreJarvis('Nell\'indirizzo del calendario ci sono degli spazi: copia solo il link, tutto attaccato.');
  let url;
  try {
    url = new URL(/^webcals?:\/\//i.test(testo) ? testo.replace(/^webcals?:\/\//i, 'https://') : testo);
  } catch {
    throw new ErroreJarvis(COSA_INCOLLARE);
  }
  if (url.username || url.password) throw new ErroreJarvis('L\'indirizzo del calendario non deve contenere un nome utente o una password: copia il link così come lo dà il calendario.');
  const diProva = perProva === true && url.protocol === 'http:' && url.hostname === '127.0.0.1';
  if (url.protocol !== 'https:' && !diProva) throw new ErroreJarvis(COSA_INCOLLARE);
  const ip = ipScritto(url.hostname);
  if (ip && !diProva && !ipPubblico(ip)) throw new ErroreJarvis(RETE_INTERNA);
  url.hash = '';
  return url.href;
}

// ----- il file iCal --------------------------------------------------------------------------------------------

function riga(valore, massimo) {
  if (typeof valore !== 'string') return '';
  // eslint-disable-next-line no-control-regex
  const t = valore.replace(/[\x00-\x1f\x7f]/g, ' ').replace(/\s+/g, ' ').trim();
  return t.length > massimo ? t.slice(0, massimo) : t;
}

/** Il testo di un valore iCal: `\,` `\;` `\\` e `\n` tornano quello che erano. */
function testoIcs(valore) {
  return valore.replace(/\\([\\;,nN])/g, (_, c) => (c === 'n' || c === 'N' ? '\n' : c));
}

/** Il valore di un parametro (RFC 6868): `^n` a capo, `^'` virgolette, `^^` l'accento circonflesso. */
function testoParametro(valore) {
  return valore.replace(/\^(n|'|\^)/g, (_, c) => (c === 'n' ? '\n' : c === '\'' ? '"' : '^'));
}

/** Divide sul separatore, ma non dentro le virgolette. */
function dividi(testo, separatore) {
  const pezzi = [];
  let inizio = 0;
  let tra = false;
  for (let i = 0; i < testo.length; i += 1) {
    if (testo[i] === '"') tra = !tra;
    else if (testo[i] === separatore && !tra) {
      pezzi.push(testo.slice(inizio, i));
      inizio = i + 1;
    }
  }
  pezzi.push(testo.slice(inizio));
  return pezzi;
}

/** Una riga iCal: `NOME;PARAMETRO=valore;PARAMETRO="valore: con i due punti":valore`. */
function leggiProprieta(linea) {
  let i = 0;
  let tra = false;
  for (; i < linea.length; i += 1) {
    if (linea[i] === '"') tra = !tra;
    else if (linea[i] === ':' && !tra) break;
  }
  if (i >= linea.length) return null;
  const pezzi = dividi(linea.slice(0, i), ';');
  const parametri = {};
  for (const p of pezzi.slice(1)) {
    const uguale = p.indexOf('=');
    if (uguale < 1) continue;
    let v = p.slice(uguale + 1);
    if (v.length >= 2 && v.startsWith('"') && v.endsWith('"')) v = v.slice(1, -1);
    parametri[p.slice(0, uguale).trim().toUpperCase()] = testoParametro(v);
  }
  return { nome: pezzi[0].trim().toUpperCase(), parametri, valore: linea.slice(i + 1) };
}

// ----- fusi orari ----------------------------------------------------------------------------------------------

// I nomi di Windows che Outlook scrive al posto dei fusi veri: i più comuni.
const ZONE_WINDOWS = {
  'w. europe standard time': 'Europe/Berlin',
  'central europe standard time': 'Europe/Budapest',
  'central european standard time': 'Europe/Warsaw',
  'romance standard time': 'Europe/Paris',
  'gmt standard time': 'Europe/London',
  'eastern standard time': 'America/New_York',
  'central standard time': 'America/Chicago',
  'mountain standard time': 'America/Denver',
  'pacific standard time': 'America/Los_Angeles',
  'utc': 'UTC',
  'coordinated universal time': 'UTC',
};
// I nomi descrittivi di Outlook, «(UTC+01:00) Amsterdam, Berlin, Bern, Rome, Stockholm, Vienna»: dalle città.
const ZONE_DESCRITTE = [
  [/amsterdam|berlin|rome|stockholm|vienna/i, 'Europe/Berlin'],
  [/brussels|copenhagen|madrid|paris/i, 'Europe/Paris'],
  [/belgrade|bratislava|budapest|ljubljana|prague/i, 'Europe/Budapest'],
  [/sarajevo|skopje|warsaw|zagreb/i, 'Europe/Warsaw'],
  [/dublin|edinburgh|lisbon|london/i, 'Europe/London'],
  [/eastern time/i, 'America/New_York'],
  [/central time/i, 'America/Chicago'],
  [/mountain time/i, 'America/Denver'],
  [/pacific time/i, 'America/Los_Angeles'],
];
const zoneViste = new Map();
const formati = new Map();

function zonaValida(nome) {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: nome });
    return true;
  } catch {
    return false;
  }
}

/** Il fuso IANA di un TZID, o `null` se non si riconosce. */
function zonaNota(tzid) {
  const nome = tzid.trim();
  if (zoneViste.has(nome)) return zoneViste.get(nome);
  let zona = ZONE_WINDOWS[nome.toLowerCase()] ?? null;
  if (!zona && /^\((UTC|GMT)/i.test(nome)) zona = ZONE_DESCRITTE.find(([re]) => re.test(nome))?.[1] ?? null;
  if (!zona && /^[A-Za-z0-9_+/-]{1,64}$/.test(nome) && zonaValida(nome)) zona = nome;
  if (!zona) {
    // «/mozilla.org/20050126_1/Europe/Rome» e simili: il fuso è in fondo
    const m = /([A-Za-z]+\/[A-Za-z0-9_+-]+(?:\/[A-Za-z0-9_+-]+)?)$/.exec(nome);
    if (m && zonaValida(m[1])) zona = m[1];
  }
  if (zoneViste.size < 500) zoneViste.set(nome, zona);
  return zona;
}

/** Quanti millisecondi è avanti il fuso rispetto a UTC, in quell'istante. */
function scostamento(zona, istante) {
  let formato = formati.get(zona);
  if (!formato) {
    formato = new Intl.DateTimeFormat('en-US', { timeZone: zona, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' });
    formati.set(zona, formato);
  }
  const v = {};
  for (const p of formato.formatToParts(new Date(istante))) v[p.type] = p.value;
  const comeMuro = Date.UTC(Number(v.year), Number(v.month) - 1, Number(v.day), Number(v.hour) % 24, Number(v.minute), Number(v.second));
  return comeMuro - Math.floor(istante / 1000) * 1000;
}

// Un orario «da muro» è l'ora scritta sull'orologio di quel fuso, tenuta come se fosse UTC: le ripetizioni si
// contano così (la riunione delle 10 resta alle 10 anche quando cambia l'ora legale), poi si porta all'istante vero.

/** L'istante vero (ms UTC) di un orario da muro in un fuso. */
function istante(muro, zona) {
  if (zona === 'UTC') return muro;
  if (zona === LOCALE) {
    const d = new Date(muro);
    return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds()).getTime();
  }
  const primo = muro - scostamento(zona, muro);
  return muro - scostamento(zona, primo);
}

/** L'orario da muro di un istante vero, in un fuso. */
function muroDa(ass, zona) {
  if (zona === 'UTC') return ass;
  if (zona === LOCALE) return ass - new Date(ass).getTimezoneOffset() * 60000;
  return ass + scostamento(zona, ass);
}

/** Una data o un orario iCal. `zonaSenza` è il fuso da usare quando l'orario non ne dice uno. */
function leggiData(valore, parametri, zonaSenza) {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/i.exec(String(valore).trim());
  if (!m) return null;
  const [a, me, g, h, mi, s] = [m[1], m[2], m[3], m[4] ?? '0', m[5] ?? '0', m[6] ?? '0'].map(Number);
  const muro = Date.UTC(a, me - 1, g, h, mi, Math.min(s, 59));
  const d = new Date(muro);
  if (a < 1900 || a > 2200 || d.getUTCMonth() !== me - 1 || d.getUTCDate() !== g || h > 23 || mi > 59) return null;
  const giorno = !m[4] || String(parametri.VALUE ?? '').toUpperCase() === 'DATE';
  if (giorno) return { muro: Date.UTC(a, me - 1, g), zona: LOCALE, giorno: true };
  const zona = m[7] ? 'UTC' : parametri.TZID ? zonaNota(parametri.TZID) ?? LOCALE : zonaSenza ?? LOCALE;
  return { muro, zona, giorno: false };
}

/** Una durata iCal (`PT1H30M`, `P1D`, `-PT15M`) in millisecondi. */
function leggiDurata(valore) {
  const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/i.exec(String(valore).trim());
  if (!m) return null;
  const ms = ((Number(m[2] ?? 0) * 7 + Number(m[3] ?? 0)) * 86400 + Number(m[4] ?? 0) * 3600 + Number(m[5] ?? 0) * 60 + Number(m[6] ?? 0)) * 1000;
  return m[1] === '-' ? -ms : ms;
}

// ----- le ripetizioni (RRULE) ----------------------------------------------------------------------------------

const SIGLE = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };
const CHIAVI_REGOLA = new Set(['FREQ', 'INTERVAL', 'COUNT', 'UNTIL', 'BYDAY', 'BYMONTHDAY', 'BYMONTH', 'BYSETPOS', 'WKST']);
const giornoDi = (muro) => Math.floor(muro / GIORNO) * GIORNO;
const giorniNelMese = (a, m) => new Date(Date.UTC(a, m + 1, 0)).getUTCDate();

/** `MO,TU` o `2TU,-1FR`; `undefined` se c'è qualcosa che non si capisce. */
function leggiGiorni(v) {
  if (!v) return null;
  const giorni = [];
  for (const p of v.split(',')) {
    const m = /^([+-]?\d{1,2})?(SU|MO|TU|WE|TH|FR|SA)$/.exec(p.trim());
    if (!m || (m[1] && (Number(m[1]) === 0 || Math.abs(Number(m[1])) > 5))) return undefined;
    giorni.push({ n: m[1] ? Number(m[1]) : null, g: SIGLE[m[2]] });
  }
  return giorni;
}

function leggiNumeri(v, massimo, negativi = true) {
  if (!v) return null;
  const numeri = [];
  for (const p of v.split(',')) {
    if (!/^[+-]?\d{1,3}$/.test(p.trim())) return undefined;
    const n = Number(p);
    if (n === 0 || Math.abs(n) > massimo || (!negativi && n < 0)) return undefined;
    numeri.push(n);
  }
  return numeri;
}

/**
 * La regola di ripetizione, pronta per contare. `null` se usa parti che qui non si contano (BYHOUR, BYWEEKNO,
 * BYYEARDAY, FREQ=HOURLY…): allora dell'evento si tiene solo la prima volta, che è sempre giusta.
 */
function preparaRegola(testo, inizio) {
  const r = {};
  for (const pezzo of testo.split(';')) {
    const i = pezzo.indexOf('=');
    if (i > 0) r[pezzo.slice(0, i).trim().toUpperCase()] = pezzo.slice(i + 1).trim().toUpperCase();
  }
  if (!['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'].includes(r.FREQ)) return null;
  if (Object.keys(r).some((k) => !CHIAVI_REGOLA.has(k))) return null;
  const intervallo = r.INTERVAL ? Number(r.INTERVAL) : 1;
  const conta = r.COUNT ? Number(r.COUNT) : null;
  const giorni = leggiGiorni(r.BYDAY);
  const giorniMese = leggiNumeri(r.BYMONTHDAY, 31);
  const mesi = leggiNumeri(r.BYMONTH, 12, false);
  const posizioni = leggiNumeri(r.BYSETPOS, 366);
  const wkst = r.WKST ? SIGLE[r.WKST] : 1;
  if (!Number.isInteger(intervallo) || intervallo < 1 || intervallo > 1000) return null;
  if (conta !== null && (!Number.isInteger(conta) || conta < 1)) return null;
  if ([giorni, giorniMese, mesi, posizioni, wkst].includes(undefined)) return null;
  // «il secondo martedì» ha senso solo dentro un mese
  if (giorni?.some((x) => x.n !== null) && !(r.FREQ === 'MONTHLY' || (r.FREQ === 'YEARLY' && mesi))) return null;
  // BYDAY su tutto l'anno (senza BYMONTH): non si conta
  if (r.FREQ === 'YEARLY' && giorni && !mesi) return null;
  let fino = null;
  if (r.UNTIL) {
    const d = leggiData(r.UNTIL, {}, inizio.zona);
    if (!d) return null;
    // fino a quel giorno compreso; un orario in UTC si porta sull'orologio dell'evento
    fino = d.giorno ? d.muro + GIORNO - 1 : d.zona === 'UTC' ? muroDa(d.muro, inizio.zona) : d.muro;
  }
  return { freq: r.FREQ, intervallo, conta, giorni, giorniMese, mesi, posizioni, wkst, fino };
}

function giorniDelMese(r, a, m, giornoBase) {
  const quanti = giorniNelMese(a, m);
  const primo = new Date(Date.UTC(a, m, 1)).getUTCDay();
  let giorni = null;
  if (r.giorniMese) giorni = r.giorniMese.map((n) => (n > 0 ? n : quanti + n + 1)).filter((n) => n >= 1 && n <= quanti);
  else if (!r.giorni) giorni = giornoBase <= quanti ? [giornoBase] : [];
  if (r.giorni) {
    const scelti = [];
    for (const { n, g } of r.giorni) {
      const tutti = [];
      for (let d = 1 + ((g - primo + 7) % 7); d <= quanti; d += 7) tutti.push(d);
      if (n === null) scelti.push(...tutti);
      else {
        const i = n > 0 ? n - 1 : tutti.length + n;
        if (i >= 0 && i < tutti.length) scelti.push(tutti[i]);
      }
    }
    giorni = giorni ? giorni.filter((d) => scelti.includes(d)) : scelti;
  }
  return giorni.map((d) => Date.UTC(a, m, d));
}

function inizioSettimana(r, base) {
  return giornoDi(base.muro) - ((new Date(base.muro).getUTCDay() - r.wkst + 7) % 7) * GIORNO;
}

/** Dove comincia il periodo `p` (un giorno, una settimana, un mese, un anno), come orario da muro. */
function inizioPeriodo(r, base, p) {
  const b = new Date(base.muro);
  if (r.freq === 'DAILY') return giornoDi(base.muro) + p * r.intervallo * GIORNO;
  if (r.freq === 'WEEKLY') return inizioSettimana(r, base) + p * r.intervallo * 7 * GIORNO;
  if (r.freq === 'MONTHLY') return Date.UTC(b.getUTCFullYear(), b.getUTCMonth() + p * r.intervallo, 1);
  return Date.UTC(b.getUTCFullYear() + p * r.intervallo, 0, 1);
}

/** Quanti periodi interi stanno prima di `daMuro`: senza COUNT si possono saltare. */
function periodiPrima(r, base, daMuro) {
  const b = new Date(base.muro);
  const d = new Date(daMuro);
  if (r.freq === 'DAILY') return Math.floor((daMuro - giornoDi(base.muro)) / (r.intervallo * GIORNO)) - 1;
  if (r.freq === 'WEEKLY') return Math.floor((daMuro - inizioSettimana(r, base)) / (r.intervallo * 7 * GIORNO)) - 1;
  if (r.freq === 'MONTHLY') return Math.floor(((d.getUTCFullYear() - b.getUTCFullYear()) * 12 + d.getUTCMonth() - b.getUTCMonth()) / r.intervallo) - 1;
  return Math.floor((d.getUTCFullYear() - b.getUTCFullYear()) / r.intervallo) - 1;
}

/** Gli orari da muro del periodo `p`, in ordine. */
function candidati(r, base, p) {
  const b = new Date(base.muro);
  const ora = base.muro - giornoDi(base.muro);
  let giorni = [];
  if (r.freq === 'DAILY') giorni = [inizioPeriodo(r, base, p)];
  else if (r.freq === 'WEEKLY') {
    const settimana = inizioPeriodo(r, base, p);
    const quali = r.giorni ? r.giorni.map((x) => x.g) : [b.getUTCDay()];
    giorni = quali.map((g) => settimana + ((g - r.wkst + 7) % 7) * GIORNO);
  } else if (r.freq === 'MONTHLY') {
    const mese = new Date(inizioPeriodo(r, base, p));
    giorni = giorniDelMese(r, mese.getUTCFullYear(), mese.getUTCMonth(), b.getUTCDate());
  } else {
    const anno = b.getUTCFullYear() + p * r.intervallo;
    for (const m of r.mesi ? r.mesi.map((x) => x - 1) : [b.getUTCMonth()]) giorni.push(...giorniDelMese(r, anno, m, b.getUTCDate()));
  }
  giorni = giorni.filter((g) => {
    const d = new Date(g);
    if (r.mesi && !r.mesi.includes(d.getUTCMonth() + 1)) return false;
    if (r.freq === 'DAILY' || r.freq === 'WEEKLY') {
      if (r.giorniMese && !r.giorniMese.some((n) => (n > 0 ? n : giorniNelMese(d.getUTCFullYear(), d.getUTCMonth()) + n + 1) === d.getUTCDate())) return false;
      if (r.freq === 'DAILY' && r.giorni && !r.giorni.some((x) => x.g === d.getUTCDay())) return false;
    }
    return true;
  });
  giorni = [...new Set(giorni)].sort((x, y) => x - y);
  if (r.posizioni) {
    const scelti = r.posizioni.map((pos) => giorni[pos > 0 ? pos - 1 : giorni.length + pos]).filter((g) => g !== undefined);
    giorni = [...new Set(scelti)].sort((x, y) => x - y);
  }
  return giorni.map((g) => g + ora);
}

/**
 * Gli istanti di inizio di un evento che si ripete, dentro [daAss, aAss]. La prima volta (DTSTART) conta sempre,
 * anche per COUNT; UNTIL è compreso.
 */
function espandi(ev, daAss, aAss) {
  const base = ev.inizio;
  const istanti = [];
  const prima = istante(base.muro, base.zona);
  if (prima >= daAss && prima <= aAss) istanti.push(prima);
  const r = ev.regola;
  if (r) {
    // margini di un giorno: l'orario da muro e l'istante vero distano al massimo qualche ora
    const daMuro = muroDa(daAss, base.zona) - GIORNO;
    const aMuro = muroDa(aAss, base.zona) + GIORNO;
    const primo = r.conta === null ? Math.max(0, periodiPrima(r, base, daMuro)) : 0;
    let fatte = 1;
    let basta = false;
    for (let p = primo; p < primo + MASSIMO_PERIODI && !basta; p += 1) {
      const comincia = inizioPeriodo(r, base, p);
      if (comincia > aMuro || (r.fino !== null && comincia > r.fino)) break;
      for (const muro of candidati(r, base, p)) {
        if (muro <= base.muro) continue;
        if ((r.fino !== null && muro > r.fino) || (r.conta !== null && fatte >= r.conta) || muro > aMuro) {
          basta = true;
          break;
        }
        fatte += 1;
        if (muro < daMuro) continue;
        const ass = istante(muro, base.zona);
        if (ass >= daAss && ass <= aAss) istanti.push(ass);
      }
    }
  }
  for (const ass of ev.rdate) if (ass >= daAss && ass <= aAss && !istanti.includes(ass)) istanti.push(ass);
  return istanti;
}

// ----- gli eventi ----------------------------------------------------------------------------------------------

// Le sole righe di un evento che si leggono. Tutto il resto (DESCRIPTION, LOCATION, URL, ATTACH, CONFERENCE…)
// non viene nemmeno tenuto in memoria.
const PROPRIETA_UNA = new Set(['UID', 'SUMMARY', 'DTSTART', 'DTEND', 'DURATION', 'STATUS', 'RRULE', 'RECURRENCE-ID', 'ORGANIZER']);
const PROPRIETA_TANTE = new Set(['ATTENDEE', 'EXDATE', 'RDATE']);

/** Un partecipante: email (da `mailto:`) e nome (CN). Sale e risorse no: non sono persone. */
function persona(prop) {
  const tipo = String(prop.parametri.CUTYPE ?? '').toUpperCase();
  if (tipo === 'ROOM' || tipo === 'RESOURCE') return null;
  const valore = prop.valore.trim();
  const posta = (/^mailto:/i.test(valore) ? valore.slice(7) : prop.parametri.EMAIL ?? '').trim().toLowerCase();
  const email = EMAIL.test(posta) && !/(^|\.)calendar\.google\.com$/.test(posta.split('@')[1]) ? posta : '';
  if (!email && EMAIL.test(posta)) return null;
  let nome = riga(testoIcs(prop.parametri.CN ?? ''), 120);
  if (nome.toLowerCase() === email) nome = '';
  return email || nome ? { nome, email } : null;
}

function prepara(grezzo, zonaCalendario) {
  const dtstart = grezzo.DTSTART;
  const inizio = dtstart ? leggiData(dtstart.valore, dtstart.parametri, zonaCalendario) : null;
  if (!inizio) return null;
  let durata = 0;
  if (grezzo.DTEND) {
    const fine = leggiData(grezzo.DTEND.valore, grezzo.DTEND.parametri, inizio.zona);
    if (fine && !fine.giorno && !inizio.giorno) durata = istante(fine.muro, fine.zona) - istante(inizio.muro, inizio.zona);
  } else if (grezzo.DURATION) durata = leggiDurata(grezzo.DURATION.valore) ?? 0;
  const istanti = (props) => {
    const fuori = [];
    for (const p of props ?? []) {
      for (const v of p.valore.split(',')) {
        const d = leggiData(v, p.parametri, inizio.zona);
        if (d && !d.giorno) fuori.push(Math.floor(istante(d.muro, d.zona) / 1000) * 1000);
      }
    }
    return fuori;
  };
  const ricorrenza = grezzo['RECURRENCE-ID'] ? istanti([grezzo['RECURRENCE-ID']])[0] ?? null : null;
  const uid = riga(grezzo.UID?.valore ?? '', 400) || `senza-uid-${crypto.createHash('sha1').update(`${dtstart.valore}|${grezzo.SUMMARY?.valore ?? ''}`).digest('hex').slice(0, 16)}`;
  const partecipanti = [];
  const viste = new Set();
  for (const p of [grezzo.ORGANIZER, ...(grezzo.ATTENDEE ?? [])]) {
    const chi = p ? persona(p) : null;
    const chiave = chi ? chi.email || `nome:${chi.nome.toLowerCase()}` : '';
    if (!chi || viste.has(chiave)) continue;
    viste.add(chiave);
    partecipanti.push(chi);
  }
  return {
    uid,
    titolo: riga(testoIcs(grezzo.SUMMARY?.valore ?? ''), 200) || 'Senza titolo',
    inizio,
    minuti: durata > 0 ? Math.max(1, Math.round(durata / 60000)) : 30,
    annullato: String(grezzo.STATUS?.valore ?? '').trim().toUpperCase() === 'CANCELLED',
    ricorrente: Boolean(grezzo.RRULE || grezzo.RDATE),
    regola: grezzo.RRULE && !inizio.giorno ? preparaRegola(grezzo.RRULE.valore, inizio) : null,
    rdate: istanti(grezzo.RDATE),
    exdate: new Set(istanti(grezzo.EXDATE)),
    ricorrenza,
    partecipanti: partecipanti.slice(0, 50),
  };
}

/** `20260312T090000Z`: il segno di una volta di un evento che si ripete, come lo scrive Google. */
function timbro(ass) {
  return new Date(ass).toISOString().replace(/\.\d{3}/, '').replace(/[-:]/g, '');
}

function controllaFinestra(settimane, avanti) {
  if (typeof settimane !== 'number' || !(settimane > 0) || settimane > 104) throw new ErroreJarvis('Le settimane da leggere vanno da 1 a 104.');
  if (typeof avanti !== 'number' || !(avanti >= 0) || avanti > 31) throw new ErroreJarvis('I giorni avanti da leggere vanno da 0 a 31.');
}

/**
 * Legge un file iCal e restituisce le riunioni che cominciano fra `settimane` settimane fa e `avanti` giorni da
 * adesso, nella forma dello storico per SBK. Funzione pura.
 *
 * Si saltano gli eventi annullati e quelli di tutto il giorno (non sono riunioni). Le ripetizioni si contano
 * (giornaliere, settimanali, mensili, annuali, con le eccezioni e le volte spostate). Dei partecipanti si tengono
 * nome ed email; il proprietario del calendario (quando il calendario si chiama con la sua email, come fa Google)
 * non è fra i partecipanti. Un evento senza invitati resta, con `partecipanti: []`: decide chi lo usa.
 * @returns {{ riunioni: { id: string, titolo: string, inizio: string, minuti: number, partecipanti: { nome: string, email: string }[] }[], nome: string|null, proprietario: string|null }}
 */
export function leggiIcs(testo, { adesso = new Date(), settimane = 4, avanti = 14 } = {}) {
  if (typeof testo !== 'string') throw new ErroreJarvis(NON_CALENDARIO);
  controllaFinestra(settimane, avanti);
  const daAss = adesso.getTime() - settimane * 7 * GIORNO;
  const aAss = adesso.getTime() + avanti * GIORNO;

  // le righe lunghe vanno a capo con uno spazio o un tab all'inizio della riga dopo: si rimettono insieme
  const righe = testo.replace(/^﻿/, '').replace(/\r\n[ \t]|\n[ \t]|\r[ \t]/g, '').split(/\r\n|\n|\r/);
  const pila = [];
  const grezzi = [];
  const testa = {};
  let evento = null;
  for (const linea of righe) {
    if (!linea) continue;
    const p = leggiProprieta(linea);
    if (!p) continue;
    if (p.nome === 'BEGIN') {
      const tipo = p.valore.trim().toUpperCase();
      pila.push(tipo);
      if (tipo === 'VEVENT' && !evento) {
        if (grezzi.length >= MASSIMO_VEVENT) break;
        evento = {};
      }
      continue;
    }
    if (p.nome === 'END') {
      const tipo = pila.pop();
      if (tipo === 'VEVENT' && evento && !pila.includes('VEVENT')) {
        grezzi.push(evento);
        evento = null;
      }
      continue;
    }
    const dove = pila[pila.length - 1];
    if (dove === 'VEVENT' && evento) {
      if (PROPRIETA_UNA.has(p.nome) && !evento[p.nome]) evento[p.nome] = p;
      else if (PROPRIETA_TANTE.has(p.nome)) (evento[p.nome] ??= []).push(p);
    } else if (dove === 'VCALENDAR' && (p.nome === 'X-WR-CALNAME' || p.nome === 'X-WR-TIMEZONE')) {
      testa[p.nome] ??= p.valore;
    }
  }

  const nome = riga(testoIcs(testa['X-WR-CALNAME'] ?? ''), 120) || null;
  const proprietario = nome && EMAIL.test(nome.toLowerCase()) ? nome.toLowerCase() : null;
  const zonaCalendario = testa['X-WR-TIMEZONE'] ? zonaNota(testa['X-WR-TIMEZONE']) ?? LOCALE : LOCALE;
  const eventi = grezzi.map((g) => prepara(g, zonaCalendario)).filter(Boolean);
  const serie = eventi.filter((e) => e.ricorrenza === null);
  const spostate = eventi.filter((e) => e.ricorrenza !== null);
  const sostituite = new Set(spostate.map((e) => `${e.uid}|${e.ricorrenza}`));
  const serieAnnullate = new Set(serie.filter((e) => e.annullato).map((e) => e.uid));

  const trovate = new Map();
  const tieni = (e, ass, id) => {
    if (trovate.has(id)) return;
    trovate.set(id, {
      id,
      titolo: e.titolo,
      inizio: new Date(ass).toISOString(),
      minuti: e.minuti,
      partecipanti: e.partecipanti.filter((p) => !proprietario || p.email !== proprietario).map((p) => ({ nome: p.nome, email: p.email })),
    });
  };
  for (const e of serie) {
    if (e.annullato || e.inizio.giorno) continue;
    if (!e.ricorrente) {
      const ass = istante(e.inizio.muro, e.inizio.zona);
      if (ass >= daAss && ass <= aAss) tieni(e, ass, e.uid);
      continue;
    }
    for (const ass of espandi(e, daAss, aAss)) {
      const chiave = Math.floor(ass / 1000) * 1000;
      if (e.exdate.has(chiave) || sostituite.has(`${e.uid}|${chiave}`)) continue;
      tieni(e, ass, `${e.uid}_${timbro(ass)}`);
    }
  }
  // le volte spostate o cambiate di una serie: ognuna con il suo orario, i suoi invitati e il suo stato
  for (const e of spostate) {
    if (e.annullato || e.inizio.giorno || serieAnnullate.has(e.uid)) continue;
    const ass = istante(e.inizio.muro, e.inizio.zona);
    if (ass >= daAss && ass <= aAss) tieni(e, ass, `${e.uid}_${timbro(e.ricorrenza)}`);
  }

  // troppe: si tengono le più vicine ad adesso
  const ora = adesso.getTime();
  const riunioni = [...trovate.values()]
    .sort((x, y) => Math.abs(Date.parse(x.inizio) - ora) - Math.abs(Date.parse(y.inizio) - ora))
    .slice(0, MASSIMO_EVENTI)
    .sort((x, y) => (x.inizio < y.inizio ? -1 : x.inizio > y.inizio ? 1 : x.id < y.id ? -1 : 1));
  return { riunioni, nome, proprietario };
}

// ----- la lettura ----------------------------------------------------------------------------------------------

/** Una risposta di `node:http(s)` nella forma che `scarica` legge, quella di `fetch`: stato, intestazioni, corpo a pezzi. */
function comeFetch(risposta) {
  const stato = risposta.statusCode;
  const chiudi = async () => {
    risposta.destroy();
  };
  return {
    status: stato,
    ok: stato >= 200 && stato <= 299,
    headers: {
      get(nome) {
        const valore = risposta.headers[String(nome).toLowerCase()];
        return valore === undefined ? null : Array.isArray(valore) ? valore.join(', ') : String(valore);
      },
    },
    body: {
      cancel: chiudi,
      getReader() {
        const pezzi = risposta[Symbol.asyncIterator]();
        return {
          cancel: chiudi,
          async read() {
            const { done, value } = await pezzi.next();
            if (!done) return { done: false, value };
            // la connessione chiusa a metà non dà un file intero
            if (!risposta.complete) throw new Error('Risposta interrotta.');
            return { done: true, value: undefined };
          },
        };
      },
    },
  };
}

/**
 * La richiesta vera, senza `fetch` (che non accetta una `lookup` propria): una GET con `node:https`, che risolve il
 * nome una volta sola e si collega solo agli indirizzi pubblici controllati (`lookupControllata`). Un IP scritto non
 * passa dal DNS: lo ha già controllato `indirizzoCalendario`, e qui si ricontrolla. `http:` arriva solo verso
 * 127.0.0.1 con `perProva` (lo decide `indirizzoCalendario`). Ogni richiesta ha la sua connessione, senza riusarne.
 */
function richiestaVera(url, { risolvi, segnale }) {
  const u = new URL(url);
  const ip = ipScritto(u.hostname);
  if (u.protocol === 'https:' && ip && !ipPubblico(ip)) return Promise.reject(erroreInterno());
  const modulo = u.protocol === 'http:' ? http : https;
  return new Promise((risolto, rifiuta) => {
    const richiesta = modulo.request(u, {
      method: 'GET',
      headers: { ...INTESTAZIONI, 'user-agent': 'node' },
      agent: false,
      signal: segnale,
      lookup: lookupControllata({ risolvi }),
    }, (risposta) => risolto(comeFetch(risposta)));
    richiesta.on('error', rifiuta);
    richiesta.end();
  });
}

/**
 * Scarica il calendario: una GET, al massimo 5 rimandi e ognuno ricontrollato (solo verso https, mai verso la rete
 * interna), un tempo e una dimensione massimi. Senza `fetch` la richiesta è quella vera (`richiestaVera`); con un
 * `fetch` (le prove) si controllano gli IP scritti nell'indirizzo e nei rimandi, ma i nomi non si risolvono.
 */
async function scarica(indirizzo, { fetch, risolvi, perProva, tempoMs, massimoByte }) {
  if (fetch !== undefined && fetch !== null && typeof fetch !== 'function') throw new ErroreJarvis(NON_RAGGIUNGIBILE);
  const controllo = new AbortController();
  const timer = setTimeout(() => controllo.abort(), tempoMs);
  const guasto = () => new ErroreJarvis(controllo.signal.aborted ? TEMPO_SCADUTO : NON_RAGGIUNGIBILE);
  const chiedi = typeof fetch === 'function'
    ? (url) => fetch(url, { method: 'GET', redirect: 'manual', signal: controllo.signal, headers: { ...INTESTAZIONI } })
    : (url) => richiestaVera(url, { risolvi, segnale: controllo.signal });
  try {
    let url = indirizzo;
    for (let rimandi = 0; ; rimandi += 1) {
      let risposta;
      try {
        risposta = await chiedi(url);
      } catch (e) {
        // il nome porta alla rete interna: quello incollato, o quello di un rimando
        if (e?.code === CODICE_INTERNO) throw new ErroreJarvis(rimandi > 0 ? RIMANDO_NON_SICURO : RETE_INTERNA);
        throw guasto();
      }
      if ([301, 302, 303, 307, 308].includes(risposta.status)) {
        await risposta.body?.cancel().catch(() => {});
        const dove = risposta.headers.get('location');
        if (!dove || rimandi >= MASSIMO_RIMANDI) throw new ErroreJarvis(LINK_NON_VALIDO);
        try {
          url = indirizzoCalendario(new URL(dove, url).href, { perProva });
        } catch {
          throw new ErroreJarvis(RIMANDO_NON_SICURO);
        }
        continue;
      }
      if ([401, 403, 404, 410].includes(risposta.status)) {
        await risposta.body?.cancel().catch(() => {});
        throw new ErroreJarvis(LINK_NON_VALIDO);
      }
      if (!risposta.ok) {
        await risposta.body?.cancel().catch(() => {});
        throw new ErroreJarvis(`Il calendario ha risposto con un errore (codice ${risposta.status}): riprova più tardi.`);
      }
      if (Number(risposta.headers.get('content-length')) > massimoByte) {
        await risposta.body?.cancel().catch(() => {});
        throw new ErroreJarvis(TROPPO_GRANDE);
      }
      const pezzi = [];
      let totale = 0;
      if (risposta.body) {
        const lettore = risposta.body.getReader();
        try {
          for (;;) {
            const { done, value } = await lettore.read();
            if (done) break;
            totale += value.byteLength;
            if (totale > massimoByte) {
              await lettore.cancel().catch(() => {});
              throw new ErroreJarvis(TROPPO_GRANDE);
            }
            pezzi.push(value);
          }
        } catch (e) {
          if (e instanceof ErroreJarvis) throw e;
          throw guasto();
        }
      }
      return new TextDecoder('utf-8').decode(Buffer.concat(pezzi));
    }
  } finally {
    clearTimeout(timer);
  }
}

async function scaricaCalendario({ indirizzo, fetch, risolvi, perProva, tempoMs, massimoByte }) {
  const url = indirizzoCalendario(indirizzo, { perProva });
  const testo = await scarica(url, { fetch, risolvi, perProva, tempoMs, massimoByte });
  if (!/^BEGIN:VCALENDAR/i.test(testo.replace(/^﻿/, '').trimStart())) throw new ErroreJarvis(NON_CALENDARIO);
  return testo;
}

/**
 * Prova il collegamento: scarica il calendario (in sola lettura) e conta le riunioni delle ultime 4 settimane e dei
 * prossimi 14 giorni. Errori in italiano, senza mai l'indirizzo dentro. `fetch` (al posto della richiesta vera),
 * `risolvi` (il DNS della richiesta vera) e `perProva` servono solo alle prove.
 * @returns {Promise<{ ok: true, eventi: number, nome: string|null }>}
 */
export async function provaCalendario({ indirizzo, fetch, risolvi, adesso = new Date(), perProva = false, tempoMs = TEMPO_MS, massimoByte = MASSIMO_BYTE } = {}) {
  const testo = await scaricaCalendario({ indirizzo, fetch, risolvi, perProva, tempoMs, massimoByte });
  const { riunioni, nome } = leggiIcs(testo, { adesso });
  return { ok: true, eventi: riunioni.length, nome };
}

/**
 * Legge le riunioni delle ultime `settimane` settimane (e dei prossimi 14 giorni), nella forma dello storico per SBK
 * (`normalizzaStorico`). Le riunioni senza invitati ci sono, con `partecipanti: []`. `fetch`, `risolvi` e
 * `perProva` servono solo alle prove, come in `provaCalendario`.
 * @returns {Promise<{ riunioni: object[], proprietario: string|null, nome: string|null }>}
 */
export async function leggiCalendario({ indirizzo, settimane = 4, adesso = new Date(), fetch, risolvi, perProva = false, avanti = 14, tempoMs = TEMPO_MS, massimoByte = MASSIMO_BYTE } = {}) {
  controllaFinestra(settimane, avanti);
  const testo = await scaricaCalendario({ indirizzo, fetch, risolvi, perProva, tempoMs, massimoByte });
  const { riunioni, proprietario, nome } = leggiIcs(testo, { adesso, settimane, avanti });
  return { riunioni, proprietario, nome };
}
