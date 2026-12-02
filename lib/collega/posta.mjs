// La posta della persona, letta via IMAP con una password per le app. Solo in lettura.
//
// Gmail, iCloud, Yahoo, Libero, Aruba e quasi tutte le caselle si leggono con IMAP sulla porta 993 (TLS), con una
// «password per le app» al posto di quella normale. La posta di Microsoft (Outlook.com, Hotmail, Microsoft 365) non
// accetta più utente e password: per ora non è supportata, e lo si dice subito.
//
// Qui c'è un piccolo client IMAP, senza dipendenze. Può mandare SOLO i comandi di un elenco chiuso (vedi
// `COMANDI_PERMESSI`): le cartelle si aprono con EXAMINE, cioè in sola lettura, e dei messaggi si chiede solo la
// «busta» (ENVELOPE: chi, a chi, quando, oggetto), mai il testo, mai gli allegati. Comandi come STORE, COPY, MOVE,
// APPEND, EXPUNGE, DELETE o SELECT il client non li manda: si fermano prima di uscire.
//
// Una sola eccezione, a parte e solo a richiesta (`mieiMessaggiPosta`, per `node jarvis.mjs stile campioni`): un
// pezzo del testo dei messaggi che la persona ha INVIATO, letto dalla cartella della posta inviata con BODY.PEEK (che
// non segna niente come letto), per imparare come scrive. La posta in arrivo, cioè il testo degli altri, non si legge
// mai; gli allegati nemmeno. Quel testo non si salva da nessuna parte: esiste solo in quello che la funzione restituisce.
//
// Utente e password non finiscono mai in un errore, in un registro o in quello che si restituisce.
//
// Ci si collega solo a server su internet, solo sulla porta 993 (IMAP con TLS): un server della rete interna o di
// questo computer si rifiuta prima di collegarsi (vedi `lib/collega/indirizzi.mjs`).

import crypto from 'node:crypto';
import net from 'node:net';
import tls from 'node:tls';
import { ErroreJarvis } from '../errori.mjs';
import { CODICE_INTERNO, erroreInterno, ipPubblico, ipScritto, lookupControllata } from './indirizzi.mjs';

const GIORNO = 86400000;
const TEMPO_MS = 30000;
const MASSIMO_MESSAGGI = 3000;
const LOTTO = 200;
const MASSIMO_RISPOSTA = 32 * 1024 * 1024;
const MASSIMO_LETTERALE = 16 * 1024 * 1024;
const EMAIL = /^[^\s<>@,;:"]+@[^\s<>@,;:"]+\.[^\s<>@,;:"]+$/;
const MESI = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** I soli comandi IMAP che questo client può mandare. Nessuno cambia qualcosa nella casella. */
export const COMANDI_PERMESSI = Object.freeze(['CAPABILITY', 'LOGIN', 'LIST', 'EXAMINE', 'UID SEARCH', 'UID FETCH', 'LOGOUT']);
const PERMESSI = new Set(COMANDI_PERMESSI);
/**
 * Le letture di FETCH che segnerebbero i messaggi come letti: `BODY[…]` senza `.PEEK`, `BINARY[…]` senza `.PEEK` e
 * `RFC822` (tranne `RFC822.SIZE` e `RFC822.HEADER`, che non cambiano niente). Il testo si legge solo con `BODY.PEEK[…]`.
 */
const LETTURA_CHE_SEGNA = /\b(BODY|BINARY)\[|\bRFC822(?!\.(SIZE|HEADER)\b)/i;

const MICROSOFT = /(^|\.)(office365\.com|outlook\.com|hotmail\.com|live\.com|msn\.com|office\.com)$/i;
const PASSWORD_SBAGLIATA = 'Il server della posta non accetta utente e password. Serve una «password per le app», non quella normale: per Gmail si crea da myaccount.google.com/apppasswords (con la verifica in due passaggi attiva); per iCloud da account.apple.com, «Password specifiche per le app»; per gli altri nelle impostazioni di sicurezza della casella.';
const NON_RISPONDE = 'Il server della posta non risponde: controlla il nome del server, la porta (di solito 993) e la connessione a internet.';
const TEMPO_SCADUTO = 'Il server della posta non ha risposto in tempo: riprova fra qualche minuto.';
const TLS_ROTTO = 'Il collegamento sicuro (TLS) con il server della posta non riesce: controlla il nome del server e che la porta sia quella con TLS (di solito 993).';
const CHIUSO = 'Il server della posta ha chiuso la connessione: riprova fra qualche minuto.';
const NON_CAPISCO = 'Il server della posta ha risposto in un modo che non capisco: mi fermo.';
const RETE_INTERNA = 'Il server della posta deve essere su internet: questo porta a questo computer o alla rete interna (casa, ufficio), e lì non mi collego. Scrivi il nome del server della tua casella, per esempio imap.gmail.com.';
const SOLO_993 = 'La posta si legge solo con IMAP con TLS, sulla porta 993: scrivi 993 come porta.';

// ----- testi: parole codificate (RFC 2047), nomi delle cartelle, date ------------------------------------------

function riga(valore, massimo) {
  if (typeof valore !== 'string') return '';
  // eslint-disable-next-line no-control-regex
  const t = valore.replace(/[\x00-\x1f\x7f]/g, ' ').replace(/\s+/g, ' ').trim();
  return t.length > massimo ? t.slice(0, massimo) : t;
}

const ETICHETTE = { utf8: 'utf-8', latin1: 'iso-8859-1', 'us-ascii': 'windows-1252', ascii: 'windows-1252' };

function decodifica(byte, charset) {
  const etichetta = ETICHETTE[charset] ?? charset;
  try {
    return new TextDecoder(etichetta).decode(byte);
  } catch {
    return new TextDecoder('utf-8').decode(byte);
  }
}

function daQ(testo) {
  const byte = [];
  for (let i = 0; i < testo.length; i += 1) {
    const c = testo[i];
    if (c === '_') byte.push(0x20);
    else if (c === '=' && /^[0-9A-Fa-f]{2}$/.test(testo.slice(i + 1, i + 3))) {
      byte.push(parseInt(testo.slice(i + 1, i + 3), 16));
      i += 2;
    } else byte.push(c.charCodeAt(0) & 0xff);
  }
  return Buffer.from(byte);
}

/**
 * Le «parole codificate» degli oggetti e dei nomi (`=?UTF-8?B?…?=`, `=?iso-8859-1?Q?…?=`) tornano testo. Due parole
 * codificate vicine si uniscono prima di decodificarle (una lettera può stare a metà fra le due) e lo spazio fra
 * loro si toglie, come vuole la regola.
 */
export function decodificaParole(testo) {
  if (typeof testo !== 'string') return '';
  if (!testo.includes('=?')) return testo;
  const pezzi = [];
  const parola = /=\?([^?\s]+)\?([BbQq])\?([^?\s]*)\?=/g;
  let ultimo = 0;
  let m;
  while ((m = parola.exec(testo))) {
    const fra = testo.slice(ultimo, m.index);
    const prima = pezzi[pezzi.length - 1];
    if (fra && !(prima?.codificata && /^\s+$/.test(fra))) pezzi.push({ testo: fra });
    const charset = m[1].split('*')[0].toLowerCase();
    const byte = m[2].toUpperCase() === 'B' ? Buffer.from(m[3], 'base64') : daQ(m[3]);
    const vicino = pezzi[pezzi.length - 1];
    if (vicino?.codificata && vicino.charset === charset) vicino.byte = Buffer.concat([vicino.byte, byte]);
    else pezzi.push({ codificata: true, charset, byte });
    ultimo = m.index + m[0].length;
  }
  if (ultimo < testo.length) pezzi.push({ testo: testo.slice(ultimo) });
  return pezzi.map((p) => (p.codificata ? decodifica(p.byte, p.charset) : p.testo)).join('');
}

/** Il testo di una stringa IMAP (byte): UTF-8 se lo è, altrimenti windows-1252. */
function testoDi(valore) {
  if (valore === null || valore === undefined) return '';
  if (typeof valore === 'string') return valore;
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(valore);
  } catch {
    return new TextDecoder('windows-1252').decode(valore);
  }
}

/** I nomi delle cartelle in «UTF-7 modificato» (RFC 3501): `Envoy&AOk-s` diventa «Envoyés». */
function daUtf7Imap(testo) {
  return testo.replace(/&([^-]*)-/g, (_, b64) => {
    if (b64 === '') return '&';
    const byte = Buffer.from(b64.replace(/,/g, '/'), 'base64');
    let s = '';
    for (let i = 0; i + 1 < byte.length; i += 2) s += String.fromCharCode((byte[i] << 8) | byte[i + 1]);
    return s;
  });
}

/** Il giorno nella forma di IMAP: `1-Mar-2026`, nel giorno locale. */
function dataImap(d) {
  return `${d.getDate()}-${MESI[d.getMonth()]}-${d.getFullYear()}`;
}

/** INTERNALDATE (`17-Jul-1996 02:44:25 -0700`) o la data della busta, in ISO UTC; `null` se non si legge. */
function leggiData(testo) {
  const t = testoDi(testo).trim();
  const m = /^(\d{1,2})-([A-Za-z]{3})-(\d{4}) (\d{2}):(\d{2}):(\d{2}) ([+-])(\d{2})(\d{2})$/.exec(t);
  if (m) {
    const mese = MESI.findIndex((x) => x.toLowerCase() === m[2].toLowerCase());
    if (mese < 0) return null;
    const scarto = (Number(m[8]) * 60 + Number(m[9])) * (m[7] === '-' ? -1 : 1);
    const ms = Date.UTC(Number(m[3]), mese, Number(m[1]), Number(m[4]), Number(m[5]), Number(m[6])) - scarto * 60000;
    return Number.isNaN(ms) ? null : new Date(ms).toISOString();
  }
  if (!t || t.length > 100) return null;
  const ms = Date.parse(t.replace(/\([^)]*\)/g, '').trim());
  return Number.isNaN(ms) ? null : new Date(ms).toISOString();
}

// ----- il lettore delle risposte IMAP ---------------------------------------------------------------------------

/**
 * Dove finisce la prima risposta completa nel buffer (dopo il suo CRLF), contando i letterali `{n}` che portano
 * n byte dentro la risposta; -1 se non è ancora arrivata tutta.
 */
export function fineRisposta(buf) {
  let pos = 0;
  for (;;) {
    const cr = buf.indexOf('\r\n', pos);
    if (cr < 0) return -1;
    if (buf[cr - 1] === 0x7d) {
      let k = cr - 2;
      if (buf[k] === 0x2b) k -= 1;
      let cifre = '';
      while (k >= 0 && buf[k] >= 0x30 && buf[k] <= 0x39 && cifre.length < 12) {
        cifre = String.fromCharCode(buf[k]) + cifre;
        k -= 1;
      }
      if (cifre && buf[k] === 0x7b) {
        const n = Number(cifre);
        if (n > MASSIMO_LETTERALE) throw new ErroreJarvis('Il server della posta ha mandato un pezzo troppo grande: mi fermo.');
        if (buf.length < cr + 2 + n) return -1;
        pos = cr + 2 + n;
        continue;
      }
    }
    return cr + 2;
  }
}

/**
 * Legge i valori IMAP da un buffer: liste fra parentesi, stringhe fra virgolette (con `\"` e `\\`), letterali
 * `{n}\r\n…`, NIL e atomi. Le stringhe e i letterali restano byte (Buffer), gli atomi sono testo, NIL è `null`.
 */
export class LettoreImap {
  constructor(buf, pos = 0) {
    this.buf = buf;
    this.pos = pos;
  }

  spazi() {
    while (this.buf[this.pos] === 0x20) this.pos += 1;
  }

  finito() {
    this.spazi();
    return this.pos >= this.buf.length;
  }

  valore() {
    this.spazi();
    const c = this.buf[this.pos];
    if (c === undefined) throw new ErroreJarvis(NON_CAPISCO);
    if (c === 0x28) {
      this.pos += 1;
      const lista = [];
      for (;;) {
        this.spazi();
        if (this.pos >= this.buf.length) throw new ErroreJarvis(NON_CAPISCO);
        if (this.buf[this.pos] === 0x29) {
          this.pos += 1;
          return lista;
        }
        lista.push(this.valore());
      }
    }
    if (c === 0x22) return this.quotata();
    if (c === 0x7b) return this.letterale();
    const atomo = this.atomo();
    return atomo.toUpperCase() === 'NIL' ? null : atomo;
  }

  quotata() {
    this.pos += 1;
    const byte = [];
    for (;;) {
      const b = this.buf[this.pos];
      this.pos += 1;
      if (b === undefined) throw new ErroreJarvis(NON_CAPISCO);
      if (b === 0x22) return Buffer.from(byte);
      if (b === 0x5c) {
        const dopo = this.buf[this.pos];
        if (dopo === undefined) throw new ErroreJarvis(NON_CAPISCO);
        byte.push(dopo);
        this.pos += 1;
      } else byte.push(b);
    }
  }

  letterale() {
    const chiusa = this.buf.indexOf(0x7d, this.pos);
    const m = chiusa > 0 ? /^\{(\d{1,12})\+?$/.exec(this.buf.subarray(this.pos, chiusa).toString('latin1')) : null;
    if (!m || this.buf[chiusa + 1] !== 0x0d || this.buf[chiusa + 2] !== 0x0a) throw new ErroreJarvis(NON_CAPISCO);
    const n = Number(m[1]);
    const inizio = chiusa + 3;
    if (inizio + n > this.buf.length) throw new ErroreJarvis(NON_CAPISCO);
    this.pos = inizio + n;
    return Buffer.from(this.buf.subarray(inizio, inizio + n));
  }

  atomo() {
    const inizio = this.pos;
    let quadre = 0;
    for (; this.pos < this.buf.length; this.pos += 1) {
      const b = this.buf[this.pos];
      if (b === 0x5b) quadre += 1;
      else if (b === 0x5d && quadre > 0) quadre -= 1;
      else if (quadre === 0 && (b === 0x20 || b === 0x28 || b === 0x29 || b === 0x0d || b === 0x0a)) break;
    }
    if (this.pos === inizio) throw new ErroreJarvis(NON_CAPISCO);
    return this.buf.subarray(inizio, this.pos).toString('latin1');
  }

  /** Il resto della riga, come testo. */
  resto() {
    this.spazi();
    const t = this.buf.subarray(this.pos).toString('latin1');
    this.pos = this.buf.length;
    return t;
  }
}

/** `OK [CODICE …] testo`: il codice fra quadre (se c'è) e il testo. */
function leggiStato(testo) {
  const m = /^\[([^\]]*)\]\s*(.*)$/s.exec(testo);
  return m ? { codice: m[1].trim().toUpperCase(), testo: m[2] } : { codice: '', testo };
}

function coppie(lista) {
  const dati = {};
  if (!Array.isArray(lista)) return dati;
  for (let i = 0; i + 1 < lista.length; i += 2) if (typeof lista[i] === 'string') dati[lista[i].toUpperCase()] = lista[i + 1];
  return dati;
}

/** Una risposta senza etichetta (`* …`), già senza l'asterisco. */
function leggiNonEtichettata(buf) {
  const l = new LettoreImap(buf);
  const primo = l.atomo();
  if (/^\d+$/.test(primo)) {
    l.spazi();
    const tipo = l.atomo().toUpperCase();
    if (tipo === 'FETCH') return { tipo, numero: Number(primo), dati: coppie(l.valore()) };
    return { tipo, numero: Number(primo) };
  }
  const tipo = primo.toUpperCase();
  if (['OK', 'NO', 'BAD', 'BYE', 'PREAUTH'].includes(tipo)) return { tipo, ...leggiStato(l.resto()) };
  if (tipo === 'CAPABILITY') return { tipo, valori: l.resto().split(' ').filter(Boolean).map((x) => x.toUpperCase()) };
  if (tipo === 'SEARCH') return { tipo, numeri: l.resto().split(' ').filter((x) => /^\d+$/.test(x)).map(Number) };
  if (tipo === 'LIST' || tipo === 'LSUB') {
    const segni = l.valore();
    const separatore = l.valore();
    const nome = l.valore();
    return {
      tipo: 'LIST',
      segni: (Array.isArray(segni) ? segni : []).filter((s) => typeof s === 'string').map((s) => s.toUpperCase()),
      separatore: separatore === null ? null : testoDi(separatore),
      nome: typeof nome === 'string' ? Buffer.from(nome, 'latin1') : Buffer.isBuffer(nome) ? nome : Buffer.alloc(0),
    };
  }
  return { tipo };
}

// ----- il client -----------------------------------------------------------------------------------------------

/** Come si scrive un argomento: un atomo (testo semplice) o una stringa (fra virgolette, o letterale). */
function argomento(valore) {
  if (typeof valore === 'string') {
    // niente a capo, niente caratteri di controllo, niente letterali nascosti: una riga sola, un comando solo
    if (!valore || !/^[\x20-\x7e]+$/.test(valore) || valore.includes('{')) throw new ErroreJarvis('Un argomento del comando IMAP non è valido: mi fermo.');
    return { testo: valore };
  }
  if (valore && typeof valore === 'object' && 'stringa' in valore) {
    const byte = Buffer.isBuffer(valore.stringa) ? valore.stringa : Buffer.from(String(valore.stringa), 'utf8');
    if (byte.includes(0)) throw new ErroreJarvis('Un argomento del comando IMAP non è valido: mi fermo.');
    if (byte.length <= 1000 && byte.every((b) => b >= 0x20 && b <= 0x7e)) {
      return { testo: `"${byte.toString('latin1').replace(/[\\"]/g, (c) => `\\${c}`)}"` };
    }
    return { letterale: byte };
  }
  throw new ErroreJarvis('Un argomento del comando IMAP non è valido: mi fermo.');
}

function erroreDiRete(e) {
  if (e instanceof ErroreJarvis) return e;
  const codice = String(e?.code ?? '');
  if (codice === CODICE_INTERNO) return new ErroreJarvis(RETE_INTERNA);
  if (['ENOTFOUND', 'EAI_AGAIN', 'EAI_FAIL', 'EAI_NONAME', 'EAI_NODATA'].includes(codice)) {
    return new ErroreJarvis('Non trovo il server della posta: controlla il nome (per Gmail è imap.gmail.com, per iCloud imap.mail.me.com).');
  }
  if (codice === 'ETIMEDOUT') return new ErroreJarvis(TEMPO_SCADUTO);
  if (/^(ERR_TLS|ERR_SSL|CERT_|UNABLE_TO|DEPTH_ZERO|SELF_SIGNED|EPROTO|HOSTNAME_|ERR_OSSL)/.test(codice) || /ssl|tls|certificat/i.test(String(e?.message ?? ''))) {
    return new ErroreJarvis(TLS_ROTTO);
  }
  return new ErroreJarvis(NON_RISPONDE);
}

/**
 * Un client IMAP su una connessione già aperta (`socket`, un Duplex). Un comando alla volta, solo quelli permessi.
 * Ogni comando aspetta al massimo `tempoMs` di silenzio dal server.
 */
export class ClienteImap {
  #socket;
  #buffer = Buffer.alloc(0);
  #numero = 0;
  #attesa = null;
  #raccolte = [];
  #saluto = null;
  #errore = null;
  #timer = null;
  #tempoMs;

  constructor(socket, { tempoMs = TEMPO_MS } = {}) {
    this.#socket = socket;
    this.#tempoMs = tempoMs;
    /** Le capacità dichiarate dal server (CAPABILITY), in maiuscolo. */
    this.capacita = new Set();
    socket.on('data', (pezzo) => this.#ricevi(pezzo));
    socket.on('error', (e) => this.#guasto(erroreDiRete(e)));
    socket.on('close', () => this.#guasto(new ErroreJarvis(CHIUSO)));
  }

  #riarma() {
    clearTimeout(this.#timer);
    if (this.#attesa) this.#timer = setTimeout(() => this.#guasto(new ErroreJarvis(TEMPO_SCADUTO)), this.#tempoMs);
  }

  #guasto(errore) {
    if (!this.#errore) this.#errore = errore;
    clearTimeout(this.#timer);
    const attesa = this.#attesa;
    this.#attesa = null;
    if (attesa) {
      attesa.continua?.rifiuta(this.#errore);
      attesa.rifiuta(this.#errore);
    }
    this.#socket.destroy();
  }

  #ricevi(pezzo) {
    this.#buffer = this.#buffer.length ? Buffer.concat([this.#buffer, pezzo]) : Buffer.from(pezzo);
    if (this.#buffer.length > MASSIMO_RISPOSTA) {
      this.#guasto(new ErroreJarvis('Il server della posta ha mandato una risposta troppo grande: mi fermo.'));
      return;
    }
    this.#riarma();
    try {
      for (;;) {
        const fine = fineRisposta(this.#buffer);
        if (fine < 0) break;
        const risposta = this.#buffer.subarray(0, fine - 2);
        this.#buffer = this.#buffer.subarray(fine);
        this.#gestisci(risposta);
      }
    } catch (e) {
      this.#guasto(e instanceof ErroreJarvis ? e : new ErroreJarvis(NON_CAPISCO));
    }
  }

  #gestisci(risposta) {
    const attesa = this.#attesa;
    if (risposta[0] === 0x2b) {
      // «+»: il server aspetta il letterale
      if (attesa?.continua) {
        const c = attesa.continua;
        attesa.continua = null;
        c.risolvi(true);
      }
      return;
    }
    if (risposta[0] === 0x2a && risposta[1] === 0x20) {
      const r = leggiNonEtichettata(risposta.subarray(2));
      if (r.tipo === 'CAPABILITY') this.capacita = new Set(r.valori);
      if (r.codice?.startsWith('CAPABILITY ')) this.capacita = new Set(r.codice.split(' ').slice(1));
      if (!this.#saluto && ['OK', 'PREAUTH', 'BYE'].includes(r.tipo)) {
        this.#saluto = r;
        if (attesa?.saluto) {
          this.#attesa = null;
          clearTimeout(this.#timer);
          if (r.tipo === 'BYE') attesa.rifiuta(new ErroreJarvis('Il server della posta ha rifiutato la connessione: riprova fra qualche minuto.'));
          else attesa.risolvi(r);
        }
        return;
      }
      this.#raccolte.push(r);
      return;
    }
    const spazio = risposta.indexOf(0x20);
    const etichetta = risposta.subarray(0, spazio < 0 ? risposta.length : spazio).toString('latin1');
    if (!attesa || attesa.etichetta !== etichetta) return;
    const l = new LettoreImap(risposta, spazio + 1);
    const stato = l.atomo().toUpperCase();
    const { codice, testo } = leggiStato(l.resto());
    if (codice.startsWith('CAPABILITY ')) this.capacita = new Set(codice.split(' ').slice(1));
    this.#attesa = null;
    clearTimeout(this.#timer);
    attesa.continua?.risolvi(false);
    attesa.risolvi({ stato, codice, testo, risposte: this.#raccolte });
    this.#raccolte = [];
  }

  /** Aspetta il saluto del server. */
  attendiSaluto() {
    if (this.#errore) return Promise.reject(this.#errore);
    if (this.#saluto) return this.#saluto.tipo === 'BYE' ? Promise.reject(new ErroreJarvis(CHIUSO)) : Promise.resolve(this.#saluto);
    return new Promise((risolvi, rifiuta) => {
      this.#attesa = { saluto: true, risolvi, rifiuta };
      this.#riarma();
    });
  }

  /** Vero se il server ha salutato con PREAUTH (già entrati). */
  get giaDentro() {
    return this.#saluto?.tipo === 'PREAUTH';
  }

  /**
   * Manda un comando dell'elenco permesso e aspetta la sua risposta finale. Gli argomenti sono atomi (testo
   * semplice, una riga) o `{ stringa }` (fra virgolette o come letterale). Un comando fuori elenco non parte.
   * @returns {Promise<{ stato: string, codice: string, testo: string, risposte: object[] }>}
   */
  async comando(verbo, argomenti = []) {
    const nome = typeof verbo === 'string' ? verbo.trim().toUpperCase().replace(/\s+/g, ' ') : '';
    if (!PERMESSI.has(nome)) throw new ErroreJarvis(`Il comando IMAP «${riga(nome, 30)}» non è permesso: qui la posta si legge soltanto.`);
    // una lettura del testo che segnerebbe i messaggi come letti non parte: solo BODY.PEEK, che non cambia niente
    if (nome === 'UID FETCH' && argomenti.some((a) => LETTURA_CHE_SEGNA.test(typeof a === 'string' ? a : Buffer.isBuffer(a?.stringa) ? a.stringa.toString('latin1') : String(a?.stringa ?? '')))) {
      throw new ErroreJarvis('Questa lettura della posta segnerebbe i messaggi come letti: qui il testo si legge solo con BODY.PEEK, che non cambia niente.');
    }
    const pezzi = argomenti.map(argomento);
    if (this.#errore) throw this.#errore;
    if (this.#attesa) throw new ErroreJarvis('Il client IMAP fa un comando alla volta.');
    // la riga si divide dove ci sono i letterali: dopo ognuno si aspetta il «+» del server
    const righe = [];
    const letterali = [];
    let corrente = nome;
    for (const p of pezzi) {
      if (p.letterale) {
        righe.push(Buffer.from(`${corrente} {${p.letterale.length}}\r\n`, 'latin1'));
        letterali.push(p.letterale);
        corrente = '';
      } else corrente += ` ${p.testo}`;
    }
    righe.push(Buffer.from(`${corrente}\r\n`, 'latin1'));
    const etichetta = `J${String((this.#numero += 1)).padStart(3, '0')}`;
    this.#raccolte = [];
    const fatto = new Promise((risolvi, rifiuta) => {
      this.#attesa = { etichetta, risolvi, rifiuta, continua: null };
    });
    fatto.catch(() => {});
    this.#riarma();
    this.#socket.write(Buffer.concat([Buffer.from(`${etichetta} `, 'latin1'), righe[0]]));
    for (let i = 0; i < letterali.length; i += 1) {
      const attesa = this.#attesa;
      if (!attesa) break;
      const avanti = await new Promise((risolvi, rifiuta) => {
        attesa.continua = { risolvi, rifiuta };
      }).catch(() => false);
      if (!avanti) break;
      this.#socket.write(Buffer.concat([letterali[i], righe[i + 1]]));
    }
    return fatto;
  }

  /** Esce (LOGOUT, aspettando al massimo 3 secondi) e chiude la connessione. Non lancia mai. */
  async esci() {
    let attesa = null;
    try {
      if (!this.#errore && !this.#attesa) {
        await Promise.race([this.comando('LOGOUT'), new Promise((risolvi) => { attesa = setTimeout(risolvi, 3000); })]);
      }
    } catch {
      // già chiusa: va bene così
    } finally {
      clearTimeout(attesa);
      clearTimeout(this.#timer);
      this.#errore ??= new ErroreJarvis(CHIUSO);
      this.#socket.destroy();
    }
  }
}

// ----- la casella ----------------------------------------------------------------------------------------------

/**
 * La connessione di base: TLS, con la verifica del certificato. Il nome del server si risolve una volta sola, dentro
 * la connessione, e ci si collega solo agli indirizzi pubblici controllati (`lookupControllata`): un nome che porta
 * alla rete interna fa fallire la connessione prima che parta. Un IP scritto non passa dal DNS: lo ha già controllato
 * `controllaServer`, qui lo si ricontrolla. `risolvi` serve solo alle prove.
 */
function connettiTls({ host, port, servername, risolvi }) {
  if (net.isIP(host) && !ipPubblico(host)) throw erroreInterno();
  return tls.connect({ host, port, servername, lookup: lookupControllata({ risolvi }), minVersion: 'TLSv1.2', rejectUnauthorized: true });
}

/**
 * Il nome del server e la porta, controllati prima di collegarsi: un nome scritto bene, non di Microsoft, non un IP
 * della rete interna o di questo computer (anche scritto come 127.1 o 0x7f.0.0.1), e solo la porta 993.
 * @returns {string} il nome (o l'IP, nella sua forma normale) a cui collegarsi
 */
function controllaServer(server, porta) {
  const nome = typeof server === 'string' ? server.trim().toLowerCase().replace(/\.$/, '') : '';
  if (!nome) throw new ErroreJarvis('Scrivi il server della posta: per Gmail è imap.gmail.com, per iCloud imap.mail.me.com.');
  if (!/^[a-z0-9.-]{1,253}$/.test(nome) || !nome.includes('.') || nome.startsWith('.') || nome.includes('..')) {
    throw new ErroreJarvis('Scrivi solo il nome del server della posta, per esempio imap.gmail.com: senza https://, senza la porta, senza il tuo indirizzo.');
  }
  if (MICROSOFT.test(nome)) {
    throw new ErroreJarvis('La posta di Microsoft (Outlook.com, Hotmail, Microsoft 365) non accetta più l\'accesso con utente e password: per ora non è supportata. Si può collegare un\'altra casella.');
  }
  const ip = ipScritto(nome);
  if (ip && !ipPubblico(ip)) throw new ErroreJarvis(RETE_INTERNA);
  if (porta !== 993) throw new ErroreJarvis(SOLO_993);
  return ip ?? nome;
}

function controllaCredenziali(utente, password, server) {
  const chi = typeof utente === 'string' ? utente.trim() : '';
  if (!chi || chi.length > 320 || /[\r\n\0]/.test(chi)) throw new ErroreJarvis('Scrivi l\'utente della casella: di solito è il tuo indirizzo email.');
  if (typeof password !== 'string' || !password || password.length > 1024 || /[\r\n\0]/.test(password)) {
    throw new ErroreJarvis('Scrivi la password per le app della casella (non quella normale).');
  }
  // Google mostra la password per le app a gruppi di quattro lettere: gli spazi non ne fanno parte
  const chiave = /(^|\.)(gmail|googlemail)\.com$/.test(server) && /^[a-z]{4}( [a-z]{4}){3}$/.test(password.trim()) ? password.replace(/ /g, '') : password;
  return { chi, chiave };
}

function controllaSettimane(settimane) {
  if (typeof settimane !== 'number' || !(settimane > 0) || settimane > 104) throw new ErroreJarvis('Le settimane da leggere vanno da 1 a 104.');
}

/**
 * Apre la connessione, aspetta il saluto ed entra. Restituisce il client pronto. Il tempo massimo del saluto vale
 * anche per la risoluzione del nome, che avviene dentro la connessione.
 */
async function entra({ server, porta, utente, password, connetti, risolvi, tempoMs }) {
  let socket;
  try {
    socket = connetti({ host: server, port: porta, servername: net.isIP(server) ? undefined : server, risolvi });
  } catch (e) {
    throw erroreDiRete(e);
  }
  const cliente = new ClienteImap(socket, { tempoMs });
  try {
    await cliente.attendiSaluto();
    if (!cliente.giaDentro) {
      await cliente.comando('CAPABILITY');
      if (cliente.capacita.has('LOGINDISABLED')) throw new ErroreJarvis('Il server della posta non accetta l\'accesso con utente e password su questa connessione.');
      const esito = await cliente.comando('LOGIN', [{ stringa: utente }, { stringa: password }]);
      if (esito.stato !== 'OK') throw new ErroreJarvis(PASSWORD_SBAGLIATA);
    }
    await cliente.comando('CAPABILITY');
    return cliente;
  } catch (e) {
    await cliente.esci();
    throw e;
  }
}

async function eseguiOk(cliente, verbo, argomenti, messaggio) {
  const esito = await cliente.comando(verbo, argomenti);
  if (esito.stato !== 'OK') throw new ErroreJarvis(messaggio);
  return esito;
}

async function elencaCartelle(cliente) {
  const esito = await eseguiOk(cliente, 'LIST', [{ stringa: '' }, { stringa: '*' }], 'Il server della posta non dà l\'elenco delle cartelle.');
  return esito.risposte
    .filter((r) => r.tipo === 'LIST')
    .map((r) => ({ nome: r.nome, leggibile: daUtf7Imap(testoDi(r.nome)), separatore: r.separatore, segni: r.segni }));
}

const NOMI_INVIATA = ['sent', 'sent mail', 'sent items', 'sent messages', 'posta inviata', 'inviata', 'inviati', 'messaggi inviati', 'elementi inviati', 'gesendet', 'gesendete elemente', 'envoyés', 'éléments envoyés', 'enviados'];

/** La cartella della posta inviata: quella segnata \Sent, altrimenti la prima con un nome che si riconosce. */
function trovaInviata(cartelle) {
  const apribili = cartelle.filter((c) => !c.segni.includes('\\NOSELECT') && !c.segni.includes('\\NONEXISTENT'));
  const segnata = apribili.find((c) => c.segni.includes('\\SENT'));
  if (segnata) return segnata;
  const ultimo = (c) => (c.separatore ? c.leggibile.split(c.separatore).pop() : c.leggibile).trim().toLowerCase();
  for (const nome of NOMI_INVIATA) {
    const trovata = apribili.find((c) => ultimo(c) === nome);
    if (trovata) return trovata;
  }
  return null;
}

/** Apre una cartella in sola lettura (EXAMINE, mai SELECT). */
async function esamina(cliente, nome) {
  const esito = await eseguiOk(cliente, 'EXAMINE', [{ stringa: nome }], 'Il server della posta non apre la cartella in sola lettura.');
  if (esito.codice === 'READ-WRITE') throw new ErroreJarvis('Il server della posta ha aperto la cartella in scrittura anche se l\'ho chiesta in sola lettura: mi fermo.');
  const validita = esito.risposte.find((r) => r.tipo === 'OK' && r.codice.startsWith('UIDVALIDITY '))?.codice.split(' ')[1] ?? '';
  return { esistenti: esito.risposte.find((r) => r.tipo === 'EXISTS')?.numero ?? 0, validita };
}

async function cerca(cliente, dal) {
  const esito = await eseguiOk(cliente, 'UID SEARCH', ['SINCE', dataImap(dal)], 'Il server della posta non fa la ricerca dei messaggi.');
  return [...new Set(esito.risposte.filter((r) => r.tipo === 'SEARCH').flatMap((r) => r.numeri))].sort((a, b) => a - b);
}

/** `1:5,7,9:12`: gli UID in poco spazio. */
function insieme(uid) {
  const pezzi = [];
  for (let i = 0; i < uid.length; i += 1) {
    let j = i;
    while (j + 1 < uid.length && uid[j + 1] === uid[j] + 1) j += 1;
    pezzi.push(j > i ? `${uid[i]}:${uid[j]}` : String(uid[i]));
    i = j;
  }
  return pezzi.join(',');
}

function indirizzi(lista) {
  if (!Array.isArray(lista)) return [];
  const fuori = [];
  for (const a of lista) {
    if (!Array.isArray(a) || a.length < 4) continue;
    // (NIL NIL gruppo NIL) apre un gruppo, (NIL NIL NIL NIL) lo chiude: non sono persone
    if (a[2] === null || a[3] === null) continue;
    const email = `${testoDi(a[2])}@${testoDi(a[3])}`.trim().toLowerCase();
    if (!EMAIL.test(email)) continue;
    let nome = riga(decodificaParole(testoDi(a[0])), 120).replace(/^["']+|["']+$/g, '').trim();
    if (nome.toLowerCase() === email) nome = '';
    fuori.push({ nome, email });
  }
  return fuori;
}

/** Le buste dei messaggi (chi, a chi, quando, oggetto), a lotti. Mai il testo. */
async function buste(cliente, uid, cartella, validita, avanzamento) {
  const elementi = cliente.capacita.has('X-GM-EXT-1') ? '(UID ENVELOPE INTERNALDATE X-GM-THRID)' : '(UID ENVELOPE INTERNALDATE)';
  const trovate = [];
  for (let i = 0; i < uid.length; i += LOTTO) {
    const lotto = uid.slice(i, i + LOTTO);
    const esito = await eseguiOk(cliente, 'UID FETCH', [insieme(lotto), elementi], 'Il server della posta non dà le buste dei messaggi.');
    for (const r of esito.risposte) {
      if (r.tipo !== 'FETCH' || !Array.isArray(r.dati.ENVELOPE)) continue;
      const e = r.dati.ENVELOPE;
      const numero = Number(testoDi(r.dati.UID));
      if (!lotto.includes(numero)) continue;
      const thrid = testoDi(r.dati['X-GM-THRID']);
      trovate.push({
        cartella,
        uid: numero,
        validita,
        quando: leggiData(r.dati.INTERNALDATE) ?? leggiData(e[0]),
        oggetto: riga(decodificaParole(testoDi(e[1])), 200),
        da: indirizzi(e[2]),
        a: indirizzi(e[5]),
        cc: indirizzi(e[6]),
        inRisposta: riga(testoDi(e[8]), 400).split(/\s+/)[0] ?? '',
        idMessaggio: riga(testoDi(e[9]), 400),
        // l'id del thread di Gmail, scritto come lo scrive Gmail (esadecimale)
        thread: /^\d{1,20}$/.test(thrid) ? BigInt(thrid).toString(16) : '',
      });
    }
    avanzamento(lotto.length);
  }
  return trovate;
}

/**
 * Prova il collegamento: entra, legge l'elenco delle cartelle e apre la posta in arrivo in sola lettura.
 * Errori in italiano, mai con utente o password dentro. `connetti` (la connessione) e `risolvi` (il DNS, usato solo
 * dalla connessione di base) servono solo alle prove.
 * @returns {Promise<{ ok: true, cartelle: number, messaggi: number, inviata: string|null }>}
 */
export async function provaPosta({ server, porta = 993, utente, password, connetti = connettiTls, risolvi, tempoMs = TEMPO_MS } = {}) {
  const host = controllaServer(server, porta);
  const { chi, chiave } = controllaCredenziali(utente, password, host);
  const cliente = await entra({ server: host, porta, utente: chi, password: chiave, connetti, risolvi, tempoMs });
  try {
    const cartelle = await elencaCartelle(cliente);
    const arrivo = await esamina(cliente, 'INBOX');
    const inviata = trovaInviata(cartelle);
    return { ok: true, cartelle: cartelle.length, messaggi: arrivo.esistenti, inviata: inviata ? inviata.leggibile : null };
  } finally {
    await cliente.esci();
  }
}

/**
 * Legge le buste della posta delle ultime `settimane` settimane: la posta in arrivo (verso «ricevuto», le persone
 * sono chi scrive e chi è in copia) e la posta inviata (verso «inviato», le persone sono i destinatari e chi è in
 * copia). Il proprio indirizzo non è fra le persone. Al massimo 3000 messaggi, i più recenti. Nella forma dello
 * storico per SBK (`normalizzaStorico`), con `fonte: 'gmail'`, l'etichetta che il registro usa per la posta.
 * `avanzamento({ fatti, totale, fase })` si chiama dopo ogni lotto; `fase` è «inviata» o «arrivo». `connetti` e
 * `risolvi` servono solo alle prove, come in `provaPosta`.
 * @returns {Promise<{ messaggi: object[], persone: { nome: string, email: string }[] }>}
 */
export async function leggiPosta({ server, porta = 993, utente, password, settimane = 4, adesso = new Date(), connetti = connettiTls, risolvi, tempoMs = TEMPO_MS, avanzamento = () => {} } = {}) {
  const host = controllaServer(server, porta);
  const { chi, chiave } = controllaCredenziali(utente, password, host);
  controllaSettimane(settimane);
  const dal = new Date(adesso.getTime() - settimane * 7 * GIORNO);
  const io = new Set(EMAIL.test(chi.toLowerCase()) ? [chi.toLowerCase()] : []);
  const cliente = await entra({ server: host, porta, utente: chi, password: chiave, connetti, risolvi, tempoMs });
  let lette = [];
  try {
    const inviata = trovaInviata(await elencaCartelle(cliente));
    await esamina(cliente, 'INBOX');
    const uidArrivo = await cerca(cliente, dal);
    let uidInviata = [];
    let validitaInviata = '';
    if (inviata) {
      validitaInviata = (await esamina(cliente, inviata.nome)).validita;
      uidInviata = await cerca(cliente, dal);
    }
    // un terzo almeno alla posta inviata, se c'è: dice a chi scrive la persona
    const quotaInviata = Math.min(uidInviata.length, Math.max(MASSIMO_MESSAGGI - uidArrivo.length, Math.floor(MASSIMO_MESSAGGI / 3)));
    const quotaArrivo = Math.min(uidArrivo.length, MASSIMO_MESSAGGI - quotaInviata);
    const totale = quotaInviata + quotaArrivo;
    let fatti = 0;
    const passo = (fase) => (n) => {
      fatti += n;
      avanzamento({ fatti, totale, fase });
    };
    // prima la posta inviata (la cartella è già aperta): dice anche con quali indirizzi scrive la persona
    if (quotaInviata) lette = lette.concat(await buste(cliente, uidInviata.slice(-quotaInviata), 'inviata', validitaInviata, passo('inviata')));
    if (quotaArrivo) {
      const { validita } = await esamina(cliente, 'INBOX');
      lette = lette.concat(await buste(cliente, uidArrivo.slice(-quotaArrivo), 'arrivo', validita, passo('arrivo')));
    }
  } finally {
    await cliente.esci();
  }

  for (const m of lette) if (m.cartella === 'inviata') for (const p of m.da) io.add(p.email);
  // il thread fuori da Gmail: si risale la catena delle risposte fra i messaggi letti
  const genitore = new Map(lette.filter((m) => m.idMessaggio && m.inRisposta).map((m) => [m.idMessaggio, m.inRisposta]));
  const radice = (id) => {
    let r = id;
    for (let i = 0; i < 50 && genitore.has(r); i += 1) r = genitore.get(r);
    return r;
  };
  const minimo = dal.getTime();
  const massimo = adesso.getTime() + GIORNO;
  const messaggi = [];
  const visti = new Set();
  const persone = new Map();
  for (const m of lette) {
    if (!m.quando || Date.parse(m.quando) < minimo || Date.parse(m.quando) > massimo) continue;
    const inviato = m.cartella === 'inviata';
    if (!inviato && (m.da.length === 0 || m.da.some((p) => io.has(p.email)))) continue;
    const chi = [];
    for (const p of inviato ? [...m.a, ...m.cc] : [...m.da, ...m.cc]) {
      if (io.has(p.email) || chi.some((x) => x.email === p.email)) continue;
      chi.push(p);
    }
    if (chi.length === 0) continue;
    const id = m.idMessaggio || `${m.cartella}:${m.validita}:${m.uid}`;
    if (visti.has(id)) continue;
    visti.add(id);
    const filo = m.thread || (m.idMessaggio ? `t${crypto.createHash('sha1').update(radice(m.idMessaggio)).digest('hex').slice(0, 16)}` : '');
    messaggi.push({ id, fonte: 'gmail', quando: m.quando, verso: inviato ? 'inviato' : 'ricevuto', persone: chi.slice(0, 50), titolo: m.oggetto, ...(filo ? { thread: filo } : {}) });
    for (const p of chi) {
      const prima = persone.get(p.email);
      if (!prima || (!prima.nome && p.nome)) persone.set(p.email, { nome: p.nome, email: p.email });
    }
  }
  messaggi.sort((a, b) => (a.quando < b.quando ? -1 : a.quando > b.quando ? 1 : 0));
  return { messaggi: messaggi.slice(-MASSIMO_MESSAGGI), persone: [...persone.values()].slice(0, 2000) };
}

// ----- i messaggi inviati, con un pezzo di testo (solo per imparare come scrive la persona) ----------------------

/** Quanti byte del testo di un messaggio si chiedono al massimo: bastano per qualche centinaio di caratteri. */
const PEZZO_TESTO = 8192;
/** Quanti messaggi in più dei richiesti si guardano: alcuni, puliti, restano vuoti (solo un inoltro, solo una citazione). */
const MARGINE = 10;
const NIENTE_INVIATA = 'Non trovo la cartella della posta inviata: nella casella non c\'è una cartella segnata come posta inviata, né una con un nome che riconosco (Sent, Posta inviata, Inviati…).';

/** Un valore IMAP (atomo o stringa) come parola in minuscolo; '' se è NIL o una lista. */
function parolaImap(valore) {
  return Buffer.isBuffer(valore) || typeof valore === 'string' ? testoDi(valore).trim().toLowerCase() : '';
}

/** I parametri di una parte (`("CHARSET" "UTF-8" "NAME" "x.txt")`), con i nomi in minuscolo. */
function parametriImap(lista) {
  const parametri = {};
  if (!Array.isArray(lista)) return parametri;
  for (let i = 0; i + 1 < lista.length; i += 2) {
    const nome = parolaImap(lista[i]);
    if (nome) parametri[nome] = Buffer.isBuffer(lista[i + 1]) || typeof lista[i + 1] === 'string' ? testoDi(lista[i + 1]).trim() : '';
  }
  return parametri;
}

/**
 * Le parti di testo di un messaggio (text/plain e text/html), lette dalla sua BODYSTRUCTURE, nell'ordine in cui
 * stanno. `sezione` è il numero della parte come lo vuole IMAP («1», «1.2»…): un messaggio fatto di una parte sola è
 * la parte «1». Gli allegati (anche di testo) e i messaggi inoltrati dentro (message/rfc822) non ci sono.
 */
function partiDiTesto(struttura, prefisso = '', profondita = 0) {
  if (!Array.isArray(struttura) || profondita > 10) return [];
  if (Array.isArray(struttura[0])) {
    // multipart: prima le parti, una lista ciascuna, poi il sottotipo
    const parti = [];
    for (let i = 0; i < struttura.length && Array.isArray(struttura[i]); i += 1) {
      parti.push(...partiDiTesto(struttura[i], prefisso ? `${prefisso}.${i + 1}` : String(i + 1), profondita + 1));
    }
    return parti;
  }
  const tipo = parolaImap(struttura[0]);
  const sottotipo = parolaImap(struttura[1]);
  if (tipo !== 'text' || (sottotipo !== 'plain' && sottotipo !== 'html')) return [];
  const parametri = parametriImap(struttura[2]);
  // in una parte di testo: tipo, sottotipo, parametri, id, descrizione, codifica, misura, righe, MD5, disposizione…
  const disposizione = Array.isArray(struttura[9]) ? parolaImap(struttura[9][0]) : '';
  if (disposizione === 'attachment' || parametri.name || parametri['name*']) return [];
  return [{ sezione: prefisso || '1', sottotipo, charset: (parametri.charset ?? '').toLowerCase(), codifica: parolaImap(struttura[5]) }];
}

/** Base64 anche tagliato a metà (si chiede solo il primo pezzo): si usano solo i gruppi di quattro lettere interi. */
function daBase64(byte) {
  const t = byte.toString('latin1').replace(/[^A-Za-z0-9+/=]/g, '');
  return Buffer.from(t.slice(0, t.length - (t.length % 4)), 'base64');
}

/** Quoted-printable: gli a capo «morbidi» (`=` in fondo alla riga) si tolgono, `=XX` torna il suo byte. */
function daQuotedPrintable(byte) {
  const t = byte.toString('latin1').replace(/=\r?\n/g, '');
  const fuori = [];
  for (let i = 0; i < t.length; i += 1) {
    const c = t[i];
    if (c === '=') {
      const esadecimale = t.slice(i + 1, i + 3);
      if (/^[0-9A-Fa-f]{2}$/.test(esadecimale)) {
        fuori.push(parseInt(esadecimale, 16));
        i += 2;
        continue;
      }
      if (i + 3 > t.length) break; // tagliato a metà: il pezzo che resta non si legge
    }
    fuori.push(c.charCodeAt(0) & 0xff);
  }
  return Buffer.from(fuori);
}

const ENTITA_HTML = {
  nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: '\'', agrave: 'à', aacute: 'á', egrave: 'è', eacute: 'é', igrave: 'ì',
  iacute: 'í', ograve: 'ò', oacute: 'ó', ugrave: 'ù', uacute: 'ú', Agrave: 'À', Egrave: 'È', Eacute: 'É', Igrave: 'Ì', Ograve: 'Ò',
  Ugrave: 'Ù', laquo: '«', raquo: '»', hellip: '…', euro: '€', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', ndash: '–', mdash: '—',
};

/** Il testo di una pagina HTML: senza script, stili, citazioni (blockquote, la citazione di Gmail e di Outlook) e tag. */
function daHtml(html) {
  let t = String(html).replace(/<!--[\s\S]*?(-->|$)/g, ' ').replace(/<(script|style|head|title)\b[\s\S]*?(<\/\1\s*>|$)/gi, ' ');
  // la risposta citata: dalla citazione di Gmail o di Outlook in giù non è più la persona che scrive
  t = t.replace(/<div\b[^>]*\b(class|id)\s*=\s*["']?[^"'>]*(gmail_quote|divRplyFwdMsg|appendonsend)[\s\S]*$/i, ' ');
  // le citazioni, dalla più interna; una aperta e mai chiusa (il pezzo è tagliato) va via fino in fondo
  for (let i = 0; i < 20; i += 1) {
    const dopo = t.replace(/<blockquote\b[^>]*>(?:(?!<blockquote\b)[\s\S])*?<\/blockquote\s*>/gi, ' ');
    if (dopo === t) break;
    t = dopo;
  }
  t = t.replace(/<blockquote\b[\s\S]*$/i, ' ');
  return t
    .replace(/\s+/g, ' ')
    .replace(/<(br|p|div|li|tr|h[1-6]|\/p|\/div|\/li|\/tr|\/h[1-6]|\/table)\b[^>]*>/gi, '\n')
    .replace(/<\/?t[dh]\b[^>]*>/gi, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/<[^>]*$/, '')
    .replace(/&(#\d{1,7}|#x[0-9a-f]{1,6}|[a-z]{2,8});/gi, (intera, nome) => {
      if (nome[0] !== '#') return ENTITA_HTML[nome] ?? intera;
      const codice = nome[1] === 'x' || nome[1] === 'X' ? parseInt(nome.slice(2), 16) : parseInt(nome.slice(1), 10);
      return codice > 0 && codice <= 0x10ffff && !(codice >= 0xd800 && codice <= 0xdfff) ? String.fromCodePoint(codice) : ' ';
    });
}

/** Dove finisce quello che ha scritto la persona: l'intestazione di una risposta o di un inoltro, oppure la firma. */
const FINE_DEL_MIO = [
  /^[ \t]*(?:il giorno|in data|on)\b[^\n]*(?:\n[^\n]*){0,3}?(?:ha scritto|wrote)[ \t]*:[ \t]*$/im,
  /^[^\n]*\b(?:ha scritto|wrote)[ \t]*:[ \t]*$/im,
  /^[ \t]*-{2,}[ \t]*(?:original message|messaggio originale)[ \t]*-{2,}/im,
  /^[ \t]*-{3,}[ \t]*(?:forwarded message|messaggio inoltrato)/im,
  /^[ \t]*(?:inizio messaggio inoltrato|inizio del messaggio inoltrato|begin forwarded message)[ \t]*:/im,
  /^[ \t]*(?:da|from)[ \t]*:[^\n]*\n[ \t]*(?:inviato|sent|data|date|a|to|oggetto|subject)[ \t]*:/im,
  /^[ \t]*_{10,}[ \t]*$/m,
  /^--[ \t]?$/m,
];
const INDIRIZZO_WEB = /\b(?:https?:\/\/|www\.)[^\s<>"'\])]+/gi;
const EMAIL_NEL_TESTO = /\b(?:mailto:)?[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}\b/g;

/**
 * Il testo che ha scritto la persona, pulito: senza le parti citate (righe con «>»), senza l'intestazione di una
 * risposta o di un inoltro e quello che segue, senza la firma; gli indirizzi web diventano «[link]» e quelli email
 * «[email]»; spazi e a capo compressi; accorciato a `caratteri` con «…». Funzione pura.
 */
export function testoMio(grezzo, caratteri = 400) {
  let t = String(grezzo ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u00a0\u2007\u202f]/g, ' ')
    .replace(/[\u200b-\u200d\u2060\ufeff]/g, '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, ' ')
    .replace(/\ufffd+$/, '');
  let fine = t.length;
  for (const schema of FINE_DEL_MIO) {
    const m = schema.exec(t);
    if (m && m.index < fine) fine = m.index;
  }
  t = t.slice(0, fine).split('\n').filter((r) => !/^[ \t]*>/.test(r)).join('\n');
  t = t.replace(INDIRIZZO_WEB, '[link]').replace(EMAIL_NEL_TESTO, '[email]');
  t = t.split('\n').map((r) => r.replace(/[ \t]+/g, ' ').trim()).join('\n').replace(/\n{3,}/g, '\n\n').trim();
  const lettere = Array.from(t);
  return lettere.length > caratteri ? `${lettere.slice(0, caratteri - 1).join('').trimEnd()}…` : t;
}

/** Il testo di una parte, dai suoi byte: la codifica del trasporto, poi il charset, poi (se è HTML) senza i tag. */
function testoDellaParte(byte, parte) {
  const grezzi = parte.codifica === 'base64' ? daBase64(byte) : parte.codifica === 'quoted-printable' ? daQuotedPrintable(byte) : byte;
  const testo = (parte.charset ? decodifica(grezzi, parte.charset) : testoDi(grezzi)).replace(/\ufffd+$/, '');
  return parte.sottotipo === 'html' ? daHtml(testo) : testo;
}

/**
 * I messaggi INVIATI dalla persona, con un pezzo del loro testo: servono solo a `node jarvis.mjs stile campioni`
 * (imparare come scrive). Si legge SOLO la cartella della posta inviata, aperta con EXAMINE: la posta in arrivo, cioè
 * il testo degli altri, non si apre mai. Dei messaggi degli ultimi `giorni` si guardano i più recenti: la busta e la
 * struttura, poi della prima parte di testo (text/plain, altrimenti text/html) solo il primo pezzo, con BODY.PEEK (non
 * segna niente come letto). Allegati e messaggi inoltrati dentro non si leggono. Il testo si pulisce (`testoMio`):
 * niente citazioni, niente firma, indirizzi web ed email tolti, accorciato a `caratteri`. I messaggi solo a sé stessi
 * o che puliti restano vuoti si saltano.
 *
 * Niente si scrive su disco e niente va in un registro: il testo esiste solo in quello che si restituisce. Utente e
 * password mai negli errori. `connetti` e `risolvi` servono solo alle prove, come in `provaPosta`.
 * @returns {Promise<{ messaggi: { quando: string, a: string[], oggetto: string, testo: string }[], cartella: string }>}
 *   dal più recente, al massimo `massimo`; `a`: i destinatari (A e Cc, mai la persona) come «Nome <email>» o l'email,
 *   al massimo 5; `cartella`: il nome della cartella letta
 */
export async function mieiMessaggiPosta({ server, porta = 993, utente, password, massimo = 40, giorni = 30, caratteri = 400, adesso = new Date(), connetti = connettiTls, risolvi, tempoMs = TEMPO_MS } = {}) {
  const host = controllaServer(server, porta);
  const { chi, chiave } = controllaCredenziali(utente, password, host);
  if (!Number.isInteger(massimo) || massimo < 1 || massimo > 100) throw new ErroreJarvis('I messaggi inviati da leggere vanno da 1 a 100.');
  if (typeof giorni !== 'number' || !(giorni >= 1) || giorni > 90) throw new ErroreJarvis('I giorni da leggere vanno da 1 a 90.');
  if (!Number.isInteger(caratteri) || caratteri < 50 || caratteri > 2000) throw new ErroreJarvis('Il pezzo di testo di ogni messaggio va da 50 a 2000 caratteri.');
  const dal = new Date(adesso.getTime() - giorni * GIORNO);
  const io = new Set(EMAIL.test(chi.toLowerCase()) ? [chi.toLowerCase()] : []);
  const cliente = await entra({ server: host, porta, utente: chi, password: chiave, connetti, risolvi, tempoMs });
  let cartella = '';
  const buste = [];
  const corpi = new Map(); // uid → i primi byte della parte di testo
  try {
    const inviata = trovaInviata(await elencaCartelle(cliente));
    if (!inviata) throw new ErroreJarvis(NIENTE_INVIATA);
    cartella = riga(inviata.leggibile, 200);
    await esamina(cliente, inviata.nome);
    const uid = (await cerca(cliente, dal)).slice(-(massimo + MARGINE));
    if (uid.length) {
      const esito = await eseguiOk(cliente, 'UID FETCH', [insieme(uid), '(UID ENVELOPE INTERNALDATE BODYSTRUCTURE)'], 'Il server della posta non dà le buste dei messaggi.');
      for (const r of esito.risposte) {
        if (r.tipo !== 'FETCH' || !Array.isArray(r.dati.ENVELOPE)) continue;
        const numero = Number(testoDi(r.dati.UID));
        if (!uid.includes(numero) || buste.some((b) => b.uid === numero)) continue;
        const e = r.dati.ENVELOPE;
        const parti = partiDiTesto(r.dati.BODYSTRUCTURE);
        buste.push({
          uid: numero,
          quando: leggiData(r.dati.INTERNALDATE) ?? leggiData(e[0]),
          oggetto: riga(decodificaParole(testoDi(e[1])), 200),
          da: indirizzi(e[2]),
          a: [...indirizzi(e[5]), ...indirizzi(e[6])],
          parte: parti.find((p) => p.sottotipo === 'plain') ?? parti.find((p) => p.sottotipo === 'html') ?? null,
        });
      }
      // chi è la persona: l'utente della casella, se è un indirizzo, e il mittente che torna più spesso nella posta
      // inviata (un alias). Un messaggio di un altro finito nella posta inviata (spostato lì a mano) non è suo: si salta
      const conti = new Map();
      for (const b of buste) for (const p of b.da) conti.set(p.email, (conti.get(p.email) ?? 0) + 1);
      const frequente = [...conti].sort((x, y) => y[1] - x[1])[0]?.[0];
      if (frequente) io.add(frequente);
      // del testo si chiede solo il primo pezzo, una richiesta per ogni numero di parte, e solo per i messaggi che
      // contano: della persona, nella finestra, con una parte di testo e qualcuno oltre a lei fra i destinatari
      const perSezione = new Map();
      for (const b of buste) {
        const t = Date.parse(b.quando ?? '');
        if (!b.da.some((p) => io.has(p.email))) continue;
        if (!b.parte || !Number.isFinite(t) || t < dal.getTime() || t > adesso.getTime() + GIORNO || !b.a.some((p) => !io.has(p.email))) continue;
        if (!perSezione.has(b.parte.sezione)) perSezione.set(b.parte.sezione, []);
        perSezione.get(b.parte.sezione).push(b.uid);
      }
      for (const [sezione, quali] of perSezione) {
        if (!/^\d{1,3}(\.\d{1,3}){0,9}$/.test(sezione)) continue;
        quali.sort((x, y) => x - y);
        const testi = await eseguiOk(cliente, 'UID FETCH', [insieme(quali), `(UID BODY.PEEK[${sezione}]<0.${PEZZO_TESTO}>)`], 'Il server della posta non dà il testo dei messaggi inviati.');
        for (const r of testi.risposte) {
          if (r.tipo !== 'FETCH') continue;
          const numero = Number(testoDi(r.dati.UID));
          const voce = Object.keys(r.dati).find((k) => k.startsWith('BODY['));
          const valore = voce ? r.dati[voce] : null;
          if (!quali.includes(numero) || corpi.has(numero) || !(Buffer.isBuffer(valore) || typeof valore === 'string')) continue;
          corpi.set(numero, (Buffer.isBuffer(valore) ? valore : Buffer.from(valore, 'latin1')).subarray(0, PEZZO_TESTO));
        }
      }
    }
  } finally {
    await cliente.esci();
  }

  const messaggi = [];
  for (const b of buste) {
    const byte = corpi.get(b.uid);
    if (!byte) continue;
    const testo = testoMio(testoDellaParte(byte, b.parte), caratteri);
    if (!testo) continue;
    const a = [];
    for (const p of b.a) {
      if (io.has(p.email) || a.some((x) => x.email === p.email)) continue;
      a.push(p);
    }
    messaggi.push({ quando: b.quando, a: a.slice(0, 5).map((p) => (p.nome ? `${p.nome} <${p.email}>` : p.email)), oggetto: b.oggetto, testo });
  }
  messaggi.sort((x, y) => (x.quando < y.quando ? 1 : x.quando > y.quando ? -1 : 0));
  return { messaggi: messaggi.slice(0, massimo), cartella };
}
