// Un database PostgreSQL, letto in SOLA LETTURA. Senza dipendenze: qui c'è un piccolo client del protocollo v3.
//
// Le difese, una sopra l'altra:
// - la guardia (lib/collega/guardia-sql.mjs) controlla il testo PRIMA di aprire qualsiasi connessione: passa solo
//   una lettura, una istruzione sola, senza comandi che scrivono e senza le funzioni che toccano il server;
// - ogni lettura gira su una connessione nuova, dentro `BEGIN TRANSACTION READ ONLY`, con un tempo massimo
//   (`statement_timeout`), e finisce sempre con ROLLBACK;
// - il testo passa da Parse (protocollo esteso), che di suo rifiuta due istruzioni insieme;
// - al massimo 200 righe, 2000 caratteri per cella, circa 1 MB in tutto; oltre, `troncato: true`. L'elenco delle
//   tabelle si legge a pagine da 200, ognuna con questi stessi freni (solo la cella con i nomi delle colonne può
//   arrivare a 131072 caratteri), fino a 5000 tabelle (`leggiSchema`);
// - se il database non risponde in tempo, si manda la richiesta di annullare (CancelRequest) e si chiude;
// - una lettura alla volta, mai in parallelo (la coda di questo modulo).
//
// La password non finisce mai in un errore, in un registro o in quello che si restituisce. Le frasi di errore non
// contengono neanche l'indirizzo o l'utente.
//
// La password parte solo cifrata o «firmata» (SCRAM-SHA-256, di cui si controlla anche la firma del server, oppure
// MD5). In chiaro solo verso questo computer (il caso del tunnel) o su TLS con un certificato valido.

import crypto from 'node:crypto';
import net from 'node:net';
import tls from 'node:tls';
import { ErroreJarvis } from '../errori.mjs';
import { controllaLettura } from './guardia-sql.mjs';
import { ipScritto } from './indirizzi.mjs';

const PORTA = 5432;
const TEMPO_MS = 10000;
const SECONDI = 10;
const MASSIMO_SECONDI = 60;
const MASSIMO_RIGHE = 200;
const MASSIMO_CELLA = 2000;
const MASSIMO_DATI = 1024 * 1024;
const MASSIMO_MESSAGGIO = 16 * 1024 * 1024;
const MASSIMO_RICEVUTI = 64 * 1024 * 1024;
const MARGINE_MS = 5000;
const ITERAZIONI_MASSIME = 1000000;
const APPLICAZIONE = 'assistente-sola-lettura';
const SEPARATORE = '\x1f';

/**
 * L'impronta di una tabella, calcolata dal database: i primi 64 bit dell'md5 del suo nome (lo schema con la sua lunghezza
 * davanti, così due coppie diverse non danno mai lo stesso testo), come numero intero. È un numero e non un testo perché
 * il client copre la password in ogni testo che riceve: un nome con la password dentro arriva con «…», ma la sua
 * impronta arriva intera. Il client non la ricalcola mai: la somma soltanto (`improntaElenco`).
 */
const SQL_IMPRONTA_TABELLA = "('x' || left(md5(length(table_schema::text)::text || ':' || table_schema::text || table_name::text), 16))::bit(64)::bigint";

/** La lettura dello schema: una riga per tabella, con i nomi delle colonne in ordine, separati da chr(31), e l'impronta. */
const testoSchema = (filtro = '') => [
  `SELECT table_schema, table_name, string_agg(column_name::text, chr(31) ORDER BY ordinal_position) AS colonne, ${SQL_IMPRONTA_TABELLA} AS impronta`,
  'FROM information_schema.columns',
  `WHERE table_schema NOT IN ('pg_catalog', 'information_schema')${filtro}`,
  'GROUP BY table_schema, table_name',
  'ORDER BY table_schema, table_name',
].join('\n');
export const SQL_SCHEMA = testoSchema();

/** Un testo fra apici (con `standard_conforming_strings`, che il client controlla, basta raddoppiare gli apici). */
const letterale = (testo) => `'${String(testo).replace(/'/g, "''")}'`;

/**
 * Lo schema si legge a pagine: ogni pagina è una lettura come le altre (al massimo 200 righe, 10 secondi, una alla
 * volta). Ogni pagina comincia DOPO l'ultima tabella della pagina prima (schema e nome, nello stesso ordine di ORDER BY:
 * lo stesso tipo `name` e lo stesso confronto da tutte e due le parti, senza cast né COLLATE), non con OFFSET: se una
 * tabella si toglie o si aggiunge fra due pagine, le altre non scorrono e nessuna salta. Al massimo TETTO_TABELLE
 * tabelle; alla fine si controlla sempre l'elenco letto (`sqlControlloSchema`).
 */
export const RIGHE_PAGINA = 200;
export const TETTO_TABELLE = 5000;
export const sqlSchemaPagina = (dopo = null, quante = RIGHE_PAGINA, salto = 0) =>
  `${testoSchema(dopo ? `\n  AND (table_schema, table_name) > (${letterale(dopo[0])}, ${letterale(dopo[1])})` : '')}\nLIMIT ${quante}${salto > 0 ? `\nOFFSET ${salto}` : ''}`;
/** La pausa fra una pagina e l'altra, fuori dalla serratura: chi aspetta (ci riprova ogni 100 ms) entra. */
export const RESPIRO_MS = 250;
/** Un nome che può fare da segnalibro: senza caratteri di controllo (la guardia li rifiuta) e senza «…» (la password coperta). */
const nomeDaSegnalibro = (nome) => !/[\x00-\x08\x0b\x0e-\x1f\x7f]/.test(nome) && !nome.includes('…');
/**
 * Il controllo alla fine di ogni elenco, in una lettura sola: quante tabelle ci sono in tutto, e l'impronta delle prime
 * `lette` in ordine (le impronte delle tabelle, in fila separate da virgole, poi i primi 64 bit dell'md5, come numero).
 * Se il database non è cambiato mentre lo leggevo, le prime `lette` sono proprio quelle lette e l'impronta torna; allora
 * quelle dopo l'ultima letta sono esattamente `tabelle - lette` (anche al tetto). Se non torna, l'elenco è cambiato a
 * metà lettura: può mancare una tabella anche se il numero torna (una tolta fra quelle già lette e una aggiunta prima
 * del segnalibro), e va riletto.
 */
export const sqlControlloSchema = (lette) => [
  'SELECT count(*) AS tabelle,',
  `  ('x' || left(md5(coalesce(string_agg(impronta::text, ',' ORDER BY table_schema, table_name) FILTER (WHERE posto <= ${lette}), '')), 16))::bit(64)::bigint AS impronta`,
  'FROM (',
  `  SELECT table_schema, table_name, ${SQL_IMPRONTA_TABELLA} AS impronta, row_number() OVER (ORDER BY table_schema, table_name) AS posto`,
  '  FROM information_schema.columns',
  '  WHERE table_schema NOT IN (\'pg_catalog\', \'information_schema\')',
  '  GROUP BY table_schema, table_name',
  ') AS elenco',
].join('\n');

/**
 * La stessa impronta di `sqlControlloSchema`, fatta dal client sulle impronte delle tabelle che ha letto, nello stesso
 * ordine: i primi 64 bit dell'md5 del testo, come intero con il segno (come `bit(64)::bigint` di PostgreSQL), in cifre.
 */
export function improntaElenco(impronte) {
  const esadecimale = crypto.createHash('md5').update(impronte.join(','), 'utf8').digest('hex').slice(0, 16);
  return BigInt.asIntN(64, BigInt(`0x${esadecimale}`)).toString();
}

/**
 * Un intero di PostgreSQL (bigint) come arriva dal client, nelle cifre che ha mandato il database; `null` se non lo è.
 * `valore()` dà un numero solo se `String(numero)` è proprio il testo arrivato: anche per un bigint grande e «tondo»
 * (-1467964073209666000), che come numero non è esatto ma si scrive con le stesse cifre. Quindi le cifre sono quelle.
 */
function cifreIntere(valore) {
  const cifre = typeof valore === 'number' ? String(valore) : valore;
  return typeof cifre === 'string' && /^-?\d{1,20}$/.test(cifre) ? BigInt(cifre).toString() : null;
}
/** Una cella di nomi di colonne: anche 1600 colonne da 63 caratteri ci stanno intere. */
const MASSIMO_CELLA_SCHEMA = 131072;

const OID = { bool: 16, bytea: 17, int8: 20, int2: 21, int4: 23, float4: 700, float8: 701, numeric: 1700 };

const NON_RISPONDE = 'Il database non risponde all\'indirizzo e alla porta che hai scritto. Se ci arrivi con un tunnel, aprilo prima e poi riprova.';
const CHIUSO = 'Il database ha chiuso la connessione a metà: riprova fra qualche minuto.';
const NON_CAPISCO = 'Il database ha risposto in un modo che non capisco: mi fermo.';
const TLS_ROTTO = 'Il collegamento cifrato (TLS) con il database non riesce: riprova, e se continua controlla l\'indirizzo e la porta.';
const PASSWORD_SBAGLIATA = 'Il database non accetta utente e password: controlla di averli scritti giusti (sono quelli del database, non quelli del computer).';
const SENZA_PASSWORD = 'Il database chiede la password: scrivila e riprova.';
const NON_AMMESSO = 'Il database non lascia entrare questo utente da qui: chiedi a chi gestisce il database di darti l\'accesso, poi riprova.';
const DATABASE_SCONOSCIUTO = 'Il database con il nome che hai scritto non esiste: controlla il nome del database.';
const TROPPE_CONNESSIONI = 'Il database ha già troppe connessioni aperte: riprova fra qualche minuto.';
const PERMESSO = 'L\'utente del database non ha il permesso di leggere questi dati: leggi un\'altra tabella, oppure chiedi a chi gestisce il database di dargli il permesso.';
const SOLA_LETTURA = 'Il database ha rifiutato la lettura perché cercava di scrivere qualcosa, e qui si legge soltanto: togli la parte che cambia i dati.';
const CHIARO_NO = 'Il database chiede la password in chiaro su una connessione non protetta: non la mando. Collegati con un tunnel (indirizzo 127.0.0.1), oppure chiedi a chi gestisce il database di usare SCRAM o un certificato valido.';
const FIRMA_SBAGLIATA = 'Il database non ha dimostrato di conoscere la password (la firma della sua risposta non torna): mi fermo. Controlla l\'indirizzo e la porta.';
const ACCESSO_SCONOSCIUTO = 'Il database chiede un modo di entrare che non so usare (so usare la password, con SCRAM o MD5): chiedi a chi gestisce il database.';
const TROPPO_GRANDE = 'Il database ha mandato una riga troppo grande: leggi meno colonne o accorcia i testi (per esempio con left(colonna, 200)) e riprova.';
const TESTI_VECCHI = 'Il database usa un\'impostazione vecchia per i testi (standard_conforming_strings spenta) e così non posso controllare bene la lettura: mi fermo. Chiedi a chi gestisce il database di accenderla per il tuo utente, poi riprova.';
const tempoScaduto = (secondi) => `La lettura ha superato i ${secondi} secondi: l'ho fermata. Leggi meno righe o aggiungi un filtro (WHERE) e riprova.`;

/** Le frasi di errore, per chi integra il modulo (e per le prove). */
export const FRASI = Object.freeze({
  NON_RISPONDE, CHIUSO, NON_CAPISCO, TLS_ROTTO, PASSWORD_SBAGLIATA, SENZA_PASSWORD, NON_AMMESSO, DATABASE_SCONOSCIUTO,
  TROPPE_CONNESSIONI, PERMESSO, SOLA_LETTURA, CHIARO_NO, FIRMA_SBAGLIATA, ACCESSO_SCONOSCIUTO, TROPPO_GRANDE, TESTI_VECCHI,
  tempoScaduto,
});

const errore = (frase, http = 502) => new ErroreJarvis(frase, { http });

// ----- i messaggi del protocollo -------------------------------------------------------------------------------

const cstringa = (testo) => Buffer.from(`${testo}\0`, 'utf8');

function int16(n) {
  const b = Buffer.alloc(2);
  b.writeInt16BE(n);
  return b;
}

function int32(n) {
  const b = Buffer.alloc(4);
  b.writeInt32BE(n);
  return b;
}

/** Un messaggio con il suo tipo (una lettera) e la lunghezza. */
function messaggio(tipo, ...pezzi) {
  const corpo = Buffer.concat(pezzi);
  return Buffer.concat([Buffer.from(tipo, 'latin1'), int32(corpo.length + 4), corpo]);
}

/** I messaggi senza tipo dell'inizio: la richiesta di TLS, quella di partenza e quella di annullare. */
function senzaTipo(...pezzi) {
  const corpo = Buffer.concat(pezzi);
  return Buffer.concat([int32(corpo.length + 4), corpo]);
}

const richiestaTls = () => senzaTipo(int32(80877103));

function partenza(parametri) {
  const coppie = Object.entries(parametri).flatMap(([nome, valore]) => [cstringa(nome), cstringa(valore)]);
  return senzaTipo(int32(196608), ...coppie, Buffer.from([0]));
}

/** I testi di un corpo fatto di stringhe chiuse da uno zero. */
function stringhe(corpo) {
  const fuori = [];
  let pos = 0;
  while (pos < corpo.length) {
    const fine = corpo.indexOf(0, pos);
    if (fine < 0) throw errore(NON_CAPISCO);
    if (fine === pos) break;
    fuori.push(corpo.toString('utf8', pos, fine));
    pos = fine + 1;
  }
  return fuori;
}

/** I campi di un ErrorResponse o NoticeResponse: `{ C: 'SQLSTATE', M: 'messaggio', … }`. */
function campiErrore(corpo) {
  const campi = {};
  let pos = 0;
  while (pos < corpo.length && corpo[pos] !== 0) {
    const chiave = String.fromCharCode(corpo[pos]);
    const fine = corpo.indexOf(0, pos + 1);
    if (fine < 0) break;
    campi[chiave] = corpo.toString('utf8', pos + 1, fine);
    pos = fine + 1;
  }
  return campi;
}

// ----- SCRAM-SHA-256 (RFC 5802 e 7677) e MD5 --------------------------------------------------------------------

const hmac = (chiave, testo) => crypto.createHmac('sha256', chiave).update(testo).digest();
const sha256 = (dati) => crypto.createHash('sha256').update(dati).digest();
const md5 = (dati) => crypto.createHash('md5').update(dati).digest('hex');

/**
 * La password come la prepara SCRAM (SASLprep, RFC 4013), in modo semplice: una password di sole lettere ASCII resta
 * com'è; altrimenti gli spazi speciali diventano spazi, i caratteri «invisibili» si tolgono e si normalizza (NFKC).
 * Se restano caratteri proibiti si usa la password così com'è, come fa PostgreSQL.
 */
function prepara(password) {
  if (/^[\x20-\x7e]*$/.test(password)) return password;
  let mappata = '';
  for (const lettera of password) {
    const codice = lettera.codePointAt(0);
    if (dentro(codice, SASL_VIA)) continue;
    mappata += dentro(codice, SASL_SPAZI) ? ' ' : lettera;
  }
  mappata = mappata.normalize('NFKC');
  for (const lettera of mappata) if (dentro(lettera.codePointAt(0), SASL_PROIBITI)) return password;
  return mappata || password;
}

// i caratteri di SASLprep scritti come numeri: molti sono invisibili
const SASL_SPAZI = [[0xa0], [0x1680], [0x2000, 0x200b], [0x202f], [0x205f], [0x3000]];
const SASL_VIA = [[0xad], [0x34f], [0x1806], [0x180b, 0x180d], [0x200c, 0x200d], [0x2060], [0xfe00, 0xfe0f], [0xfeff]];
const SASL_PROIBITI = [[0x0, 0x1f], [0x7f, 0x9f], [0x6dd], [0x70f], [0x180e], [0x200e, 0x200f], [0x2028, 0x202e], [0x2061, 0x2064],
  [0x206a, 0x206f], [0xd800, 0xdfff], [0xe000, 0xf8ff], [0xfff9, 0xfffd], [0xf0000, 0x10ffff]];
const dentro = (codice, intervalli) => intervalli.some(([da, a = da]) => codice >= da && codice <= a);

/**
 * Il primo messaggio del client. PostgreSQL non guarda il nome dentro SCRAM (usa quello della partenza): come fa
 * libpq, lo si lascia vuoto. `utente` serve solo per le prove con il vettore dell'RFC.
 * @returns {{ primo: string, primoNudo: string }}
 */
export function scramPrimoMessaggio(nonce, utente = '') {
  const nome = String(utente).replace(/=/g, '=3D').replace(/,/g, '=2C');
  const primoNudo = `n=${nome},r=${nonce}`;
  return { primo: `n,,${primoNudo}`, primoNudo };
}

/**
 * Il messaggio finale del client, dalla risposta del server (`r=…,s=…,i=…`), e la firma che il server dovrà mostrare
 * nel suo messaggio finale. Lancia se la risposta del server non torna (nonce diverso, sale vuoto, iterazioni assurde).
 * @returns {{ finale: string, firmaServer: string }}
 */
export function scramClientFinale({ password, nonceClient, primoNudo, primoServer }) {
  const attributi = {};
  for (const pezzo of String(primoServer).split(',')) {
    const uguale = pezzo.indexOf('=');
    if (uguale !== 1) throw errore(NON_CAPISCO);
    attributi[pezzo[0]] = pezzo.slice(2);
  }
  const { r: nonce, s: sale, i: iterazioni } = attributi;
  if (attributi.m !== undefined || !nonce || !nonce.startsWith(nonceClient) || nonce.length <= nonceClient.length) throw errore(NON_CAPISCO);
  if (!sale || !/^[A-Za-z0-9+/]+={0,2}$/.test(sale) || !/^\d{1,7}$/.test(iterazioni ?? '')) throw errore(NON_CAPISCO);
  const giri = Number(iterazioni);
  if (giri < 1 || giri > ITERAZIONI_MASSIME) throw errore(NON_CAPISCO);
  const salata = crypto.pbkdf2Sync(prepara(password), Buffer.from(sale, 'base64'), giri, 32, 'sha256');
  const chiaveClient = hmac(salata, 'Client Key');
  const senzaProva = `c=biws,r=${nonce}`;
  const daFirmare = `${primoNudo},${primoServer},${senzaProva}`;
  const firmaClient = hmac(sha256(chiaveClient), daFirmare);
  const prova = Buffer.alloc(chiaveClient.length);
  for (let k = 0; k < prova.length; k += 1) prova[k] = chiaveClient[k] ^ firmaClient[k];
  const firmaServer = hmac(hmac(salata, 'Server Key'), daFirmare).toString('base64');
  return { finale: `${senzaProva},p=${prova.toString('base64')}`, firmaServer };
}

/** Vero se il messaggio finale del server (`v=…`) porta proprio la firma attesa. */
export function scramVerificaFinale(finaleServer, firmaServer) {
  const m = /^v=([A-Za-z0-9+/]+={0,2})(,|$)/.exec(String(finaleServer));
  if (!m) return false;
  const vista = Buffer.from(m[1], 'base64');
  const attesa = Buffer.from(String(firmaServer), 'base64');
  return vista.length === attesa.length && attesa.length > 0 && crypto.timingSafeEqual(vista, attesa);
}

/** La risposta MD5 di PostgreSQL: `md5` + md5(md5(password + utente) + sale). */
export function rispostaMd5(utente, password, sale) {
  return `md5${md5(Buffer.concat([Buffer.from(md5(`${password}${utente}`), 'latin1'), sale]))}`;
}

// ----- la connessione --------------------------------------------------------------------------------------------

function erroreDiRete(e, frase) {
  if (e instanceof ErroreJarvis) return e;
  const codice = String(e?.code ?? '');
  if (/^(ERR_TLS|ERR_SSL|ERR_OSSL|EPROTO|CERT_|UNABLE_TO|DEPTH_ZERO|SELF_SIGNED|HOSTNAME_)/.test(codice)) return errore(TLS_ROTTO);
  // ECONNREFUSED, ETIMEDOUT, EHOSTUNREACH, ENOTFOUND, ECONNRESET…: per la persona è la stessa cosa
  return errore(frase);
}

/**
 * Una connessione al database: legge i messaggi del server (tipo + lunghezza + corpo) e li mette in fila. Il primo
 * è un byte solo, la risposta alla richiesta di TLS. Un messaggio più lungo di 16 MB ferma tutto.
 */
class Canale {
  #socket = null;
  #ascolti = null;
  #pezzi = [];
  #totale = 0;
  #messaggi = [];
  #attesa = null;
  #errore = null;
  #byte = true;
  #fermo = false;

  constructor(socket) {
    /** La frase da dare se la connessione si chiude o si rompe: prima di entrare è quella del tunnel. */
    this.fraseChiusura = NON_RISPONDE;
    this.cifrato = false;
    this.verificato = false;
    this.ricevuti = 0;
    this.#aggancia(socket);
  }

  get rotto() {
    return this.#errore !== null;
  }

  #aggancia(socket) {
    this.#socket = socket;
    this.#ascolti = {
      data: (pezzo) => this.#ricevi(pezzo),
      error: (e) => this.#guasto(erroreDiRete(e, this.fraseChiusura)),
      close: () => this.#guasto(errore(this.fraseChiusura)),
    };
    for (const [evento, funzione] of Object.entries(this.#ascolti)) socket.on(evento, funzione);
  }

  #guasto(e) {
    if (!this.#errore) this.#errore = e;
    const attesa = this.#attesa;
    this.#attesa = null;
    attesa?.rifiuta(this.#errore);
    this.#socket.destroy();
  }

  /** I primi `n` byte arrivati, in un pezzo solo (si chiama solo quando ci sono). */
  #primi(n) {
    if (this.#pezzi[0].length < n) this.#pezzi = [Buffer.concat(this.#pezzi, this.#totale)];
    return this.#pezzi[0];
  }

  #consuma(n) {
    let resto = n;
    while (resto > 0) {
      const p = this.#pezzi[0];
      if (p.length <= resto) {
        this.#pezzi.shift();
        resto -= p.length;
      } else {
        this.#pezzi[0] = p.subarray(resto);
        resto = 0;
      }
    }
    this.#totale -= n;
  }

  #estrai() {
    if (this.#byte) {
      if (this.#totale === 0) return null;
      // dopo la risposta alla richiesta di TLS non deve arrivare altro: byte in più sarebbero infilati da qualcuno
      if (this.#totale > 1) throw errore(NON_CAPISCO);
      const b = this.#primi(1)[0];
      this.#consuma(1);
      this.#byte = false;
      return { tipo: String.fromCharCode(b), corpo: Buffer.alloc(0) };
    }
    if (this.#totale < 5) return null;
    const lunghezza = this.#primi(5).readUInt32BE(1);
    if (lunghezza < 4) throw errore(NON_CAPISCO);
    if (lunghezza > MASSIMO_MESSAGGIO) throw errore(TROPPO_GRANDE);
    if (this.#totale < 1 + lunghezza) return null;
    const tutto = this.#primi(1 + lunghezza);
    const fuori = { tipo: String.fromCharCode(tutto[0]), corpo: tutto.subarray(5, 1 + lunghezza) };
    this.#consuma(1 + lunghezza);
    return fuori;
  }

  #ricevi(pezzo) {
    if (this.#fermo || this.#errore) return;
    this.ricevuti += pezzo.length;
    this.#pezzi.push(pezzo);
    this.#totale += pezzo.length;
    try {
      for (let m = this.#estrai(); m; m = this.#estrai()) this.#messaggi.push(m);
    } catch (e) {
      this.#guasto(e instanceof ErroreJarvis ? e : errore(NON_CAPISCO));
      return;
    }
    if (this.#attesa && this.#messaggi.length) {
      const attesa = this.#attesa;
      this.#attesa = null;
      attesa.risolvi(this.#messaggi.shift());
    }
  }

  /** Il prossimo messaggio del server. Quelli già arrivati escono prima dell'errore di una connessione chiusa. */
  prossimo() {
    if (this.#messaggi.length) return Promise.resolve(this.#messaggi.shift());
    if (this.#errore) return Promise.reject(this.#errore);
    return new Promise((risolvi, rifiuta) => {
      this.#attesa = { risolvi, rifiuta };
    });
  }

  scrivi(dati) {
    if (this.#errore) throw this.#errore;
    this.#socket.write(dati);
  }

  /** Passa a TLS sulla stessa connessione. `verificato` dice se il certificato è valido per l'indirizzo. */
  async cifra(avvolgi, opzioni) {
    const grezzo = this.#socket;
    for (const [evento, funzione] of Object.entries(this.#ascolti)) grezzo.removeListener(evento, funzione);
    grezzo.on('error', () => {}); // gli errori arrivano anche dalla connessione cifrata
    let protetto;
    try {
      protetto = avvolgi({ socket: grezzo, ...opzioni });
    } catch {
      grezzo.destroy();
      throw errore(TLS_ROTTO);
    }
    const prima = this.fraseChiusura;
    this.fraseChiusura = TLS_ROTTO;
    const pronto = new Promise((risolvi, rifiuta) => {
      this.#attesa = { risolvi, rifiuta };
    });
    protetto.once('secureConnect', () => {
      const attesa = this.#attesa;
      this.#attesa = null;
      attesa?.risolvi();
    });
    this.#aggancia(protetto);
    await pronto;
    this.fraseChiusura = prima;
    this.cifrato = true;
    this.verificato = protetto.authorized === true;
  }

  /** Smette di leggere e fa fallire l'attesa con `e`, senza chiudere: serve prima di mandare l'annullamento. */
  ferma(e) {
    this.#fermo = true;
    this.#messaggi = [];
    if (!this.#errore) this.#errore = e;
    const attesa = this.#attesa;
    this.#attesa = null;
    attesa?.rifiuta(this.#errore);
  }

  distruggi() {
    if (!this.#errore) this.#errore = errore(CHIUSO);
    this.#messaggi = [];
    this.#socket.destroy();
  }

  /** Terminate, poi chiude (aspettando al massimo 2 secondi). Non lancia mai. */
  async chiudi() {
    const socket = this.#socket;
    try {
      if (!this.#errore) {
        socket.end(messaggio('X'));
        await new Promise((risolvi) => {
          const t = setTimeout(risolvi, 2000);
          socket.once('close', () => {
            clearTimeout(t);
            risolvi();
          });
        });
      }
    } catch {
      // già chiusa: va bene così
    } finally {
      this.#errore ??= errore(CHIUSO);
      socket.destroy();
    }
  }
}

/** Vero se l'indirizzo è questo computer (il caso del tunnel): 127.x.x.x, ::1 o localhost. */
function suQuestoComputer(indirizzo) {
  const h = indirizzo.toLowerCase();
  if (h === 'localhost') return true;
  const ip = ipScritto(h);
  if (!ip) return false;
  if (net.isIPv4(ip)) return ip.startsWith('127.');
  return ip === '::1' || /^::ffff:127\./.test(ip) || /^(0+:){7}0*1$/.test(ip);
}

/** La connessione di base: TCP semplice. Il tempo massimo lo tiene chi la usa. */
function connettiNet({ host, port }) {
  return net.connect({ host, port });
}

/**
 * Il passaggio a TLS quando il database lo accetta. Il certificato NON si rifiuta se non è valido
 * (`rejectUnauthorized: false`): di solito ci si arriva con un tunnel su 127.0.0.1, dove nessun certificato può
 * combaciare con l'indirizzo. La password resta protetta lo stesso: in chiaro parte solo verso questo computer o con un
 * certificato valido, e con SCRAM il database deve dimostrare di conoscerla.
 */
function avvolgiTlsBase({ socket, host, servername }) {
  return tls.connect({ socket, host, servername, rejectUnauthorized: false, minVersion: 'TLSv1.2' });
}

/** Le credenziali pulite, o un ErroreJarvis (400) che dice cosa manca. Mai i valori dentro i messaggi. */
function controllaCredenziali(credenziali) {
  const c = credenziali && typeof credenziali === 'object' ? credenziali : {};
  const indirizzo = typeof c.indirizzo === 'string' ? c.indirizzo.trim().replace(/^\[(.*)\]$/, '$1') : '';
  if (!indirizzo || indirizzo.length > 253 || !/^[A-Za-z0-9._:-]+$/.test(indirizzo)) {
    throw errore('Scrivi l\'indirizzo del database, senza https:// e senza la porta: con un tunnel di solito è 127.0.0.1.', 400);
  }
  const porta = c.porta === undefined || c.porta === null || c.porta === '' ? PORTA : Number(c.porta);
  if (!Number.isInteger(porta) || porta < 1 || porta > 65535) throw errore('La porta del database è un numero fra 1 e 65535 (di solito 5432).', 400);
  const nome = (v) => (typeof v === 'string' ? v.trim() : '');
  const database = nome(c.database);
  const utente = nome(c.utente);
  if (!database || database.length > 128 || database.includes('\0')) throw errore('Scrivi il nome del database.', 400);
  if (!utente || utente.length > 128 || utente.includes('\0')) throw errore('Scrivi l\'utente del database.', 400);
  const password = c.password === undefined || c.password === null ? '' : c.password;
  if (typeof password !== 'string' || password.length > 1024 || password.includes('\0')) throw errore('La password del database non è valida: riscrivila.', 400);
  return { indirizzo, porta, database, utente, password };
}

function controllaLimiti(maxRighe, secondi) {
  if (!Number.isInteger(maxRighe) || maxRighe < 1 || maxRighe > MASSIMO_RIGHE) throw errore(`Le righe da leggere vanno da 1 a ${MASSIMO_RIGHE}.`, 400);
  if (!Number.isInteger(secondi) || secondi < 1 || secondi > MASSIMO_SECONDI) throw errore(`Il tempo massimo di una lettura va da 1 a ${MASSIMO_SECONDI} secondi.`, 400);
}

// ----- testi del server, senza segreti --------------------------------------------------------------------------

/**
 * Toglie password, utente e indirizzo da un testo. Con una password cortissima il testo del server non si usa
 * (`testoServer`). Utente e indirizzo si tolgono solo da 4 caratteri in su: uno più corto toglierebbe pezzi di parole.
 */
function pulisci(testo, segreti) {
  let t = testo;
  if (segreti.password) t = t.split(segreti.password).join('…');
  for (const s of [segreti.utente, segreti.indirizzo]) if (s && s.length >= 4) t = t.split(s).join('…');
  return t;
}

/** Il testo di un errore del server, da mettere fra «» in una frase: corto, su una riga, senza segreti. */
function testoServer(testo, segreti) {
  if (typeof testo !== 'string' || (segreti.password && segreti.password.length < 4)) return '';
  // eslint-disable-next-line no-control-regex
  const t = pulisci(testo.replace(/[\x00-\x1f\x7f]/g, ' ').replace(/\s+/g, ' ').trim(), segreti);
  return t.length > 200 ? `${t.slice(0, 200)}…` : t;
}

/** L'errore del database in una frase per la persona, con il passo da fare. */
function erroreDelDatabase(campi, { secondi, segreti }) {
  const codice = /^[0-9A-Z]{5}$/.test(campi.C ?? '') ? campi.C : '';
  const fra = (t) => (t ? ` («${t}»)` : '');
  switch (codice) {
    case '28P01':
      return errore(PASSWORD_SBAGLIATA, 400);
    case '28000':
      return errore(NON_AMMESSO, 400);
    case '3D000':
      return errore(DATABASE_SCONOSCIUTO, 400);
    case '53300':
      return errore(TROPPE_CONNESSIONI, 503);
    case '57014':
      return errore(tempoScaduto(secondi), 504);
    case '42501':
      return errore(PERMESSO, 400);
    case '42P01':
    case '42703':
      return errore(`Nella lettura c'è una tabella o una colonna che il database non conosce${fra(testoServer(campi.M, segreti))}: controlla i nomi e riprova.`, 400);
    case '42601':
      return errore(`Il database dice che la lettura non è scritta bene${fra(testoServer(campi.M, segreti))}: controllala e riprova.`, 400);
    case '25006':
      return errore(SOLA_LETTURA, 400);
    default:
      return errore(`Il database ha risposto con un errore${codice ? ` (codice ${codice})` : ''}: controlla la lettura e riprova.`);
  }
}

/** Ultima rete: nessun errore esce con dentro la password, e nessun errore di Node esce così com'è. */
function sicuro(e, segreti) {
  const fuori = e instanceof ErroreJarvis ? e : errore(NON_CAPISCO);
  const p = segreti.password;
  if (p && p.length >= 4 && (fuori.message.includes(p) || String(fuori.stack).includes(p))) return errore(NON_CAPISCO);
  return fuori;
}

// ----- entrare ----------------------------------------------------------------------------------------------------

/** L'accesso: risponde alle richieste del server finché dice AuthenticationOk. */
async function autentica(canale, { utente, password, vicino, segreti }) {
  let scram = null;
  let chiesta = false;
  const manda = (...pezzi) => canale.scrivi(messaggio('p', ...pezzi));
  const unaVolta = () => {
    // un server che chiede la password due volte, in modi diversi, sta provando a prenderla: ci si ferma
    if (chiesta) throw errore(NON_CAPISCO);
    chiesta = true;
    if (!password) throw errore(SENZA_PASSWORD, 400);
  };
  for (;;) {
    const m = await canale.prossimo();
    if (m.tipo === 'N' || m.tipo === 'v') continue;
    if (m.tipo === 'E') throw erroreDelDatabase(campiErrore(m.corpo), { secondi: SECONDI, segreti });
    if (m.tipo !== 'R' || m.corpo.length < 4) throw errore(NON_CAPISCO);
    const codice = m.corpo.readInt32BE(0);
    const resto = m.corpo.subarray(4);
    if (codice === 0) {
      // con SCRAM si entra solo dopo aver controllato la firma del server
      if (scram && !scram.verificata) throw errore(FIRMA_SBAGLIATA);
      return;
    }
    if (codice === 3) {
      unaVolta();
      if (!vicino && !canale.verificato) throw errore(CHIARO_NO, 400);
      manda(cstringa(password));
    } else if (codice === 5) {
      unaVolta();
      if (resto.length !== 4) throw errore(NON_CAPISCO);
      manda(cstringa(rispostaMd5(utente, password, resto)));
    } else if (codice === 10) {
      unaVolta();
      if (!stringhe(resto).includes('SCRAM-SHA-256')) throw errore(ACCESSO_SCONOSCIUTO, 400);
      const nonce = crypto.randomBytes(18).toString('base64');
      const { primo, primoNudo } = scramPrimoMessaggio(nonce);
      scram = { nonce, primoNudo, firmaServer: null, verificata: false };
      const dati = Buffer.from(primo, 'utf8');
      manda(cstringa('SCRAM-SHA-256'), int32(dati.length), dati);
    } else if (codice === 11) {
      if (!scram || scram.firmaServer) throw errore(NON_CAPISCO);
      const { finale, firmaServer } = scramClientFinale({ password, nonceClient: scram.nonce, primoNudo: scram.primoNudo, primoServer: resto.toString('utf8') });
      scram.firmaServer = firmaServer;
      manda(Buffer.from(finale, 'utf8'));
    } else if (codice === 12) {
      if (!scram?.firmaServer || scram.verificata) throw errore(NON_CAPISCO);
      if (!scramVerificaFinale(resto.toString('utf8'), scram.firmaServer)) throw errore(FIRMA_SBAGLIATA);
      scram.verificata = true;
    } else {
      throw errore(ACCESSO_SCONOSCIUTO, 400);
    }
  }
}

/**
 * Apre la connessione ed entra: richiesta di TLS, partenza, accesso, fino al primo ReadyForQuery. Tutto entro
 * `tempoMs`. Restituisce il canale pronto e la chiave per annullare (pid e segreto di BackendKeyData).
 */
async function entra({ c, connetti, avvolgiTls, tempoMs, segreti }) {
  let socket;
  try {
    socket = connetti({ host: c.indirizzo, port: c.porta });
  } catch (e) {
    throw erroreDiRete(e, NON_RISPONDE);
  }
  const canale = new Canale(socket);
  const timer = setTimeout(() => canale.ferma(errore(NON_RISPONDE, 504)), tempoMs);
  try {
    canale.scrivi(richiestaTls());
    const risposta = await canale.prossimo();
    if (risposta.tipo === 'S') {
      await canale.cifra(avvolgiTls, { host: c.indirizzo, servername: net.isIP(c.indirizzo) ? undefined : c.indirizzo });
    } else if (risposta.tipo !== 'N') {
      throw errore(NON_CAPISCO);
    }
    canale.scrivi(partenza({ user: c.utente, database: c.database, application_name: APPLICAZIONE, client_encoding: 'UTF8' }));
    await autentica(canale, { utente: c.utente, password: c.password, vicino: suQuestoComputer(c.indirizzo), segreti });
    const parametri = {};
    let chiave = null;
    for (;;) {
      const m = await canale.prossimo();
      if (m.tipo === 'Z') break;
      if (m.tipo === 'S') {
        const [nome, valore] = stringhe(m.corpo);
        parametri[nome] = valore;
      } else if (m.tipo === 'K') {
        if (m.corpo.length < 8 || m.corpo.length > 260) throw errore(NON_CAPISCO);
        chiave = { pid: m.corpo.readInt32BE(0), segreto: Buffer.from(m.corpo.subarray(4)) };
      } else if (m.tipo === 'E') {
        throw erroreDelDatabase(campiErrore(m.corpo), { secondi: SECONDI, segreti });
      } else if (m.tipo !== 'N') {
        throw errore(NON_CAPISCO);
      }
    }
    // la guardia legge i testi con le regole di oggi (la barra rovesciata è una lettera): il database deve confermarlo
    if (parametri.standard_conforming_strings !== 'on') throw errore(TESTI_VECCHI);
    canale.fraseChiusura = CHIUSO;
    return { canale, chiave };
  } catch (e) {
    canale.distruggi();
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

/** Manda CancelRequest su una connessione nuova, con pid e segreto. Aspetta al massimo 2 secondi; non lancia mai. */
function annulla({ c, connetti, chiave }) {
  if (!chiave) return Promise.resolve();
  return new Promise((risolvi) => {
    let socket = null;
    let finito = false;
    const fine = () => {
      if (finito) return;
      finito = true;
      clearTimeout(timer);
      socket?.destroy();
      risolvi();
    };
    const timer = setTimeout(fine, 2000);
    try {
      socket = connetti({ host: c.indirizzo, port: c.porta });
    } catch {
      fine();
      return;
    }
    socket.on('error', fine);
    socket.on('close', fine);
    socket.end(senzaTipo(int32(80877102), int32(chiave.pid), chiave.segreto));
  });
}

// ----- leggere --------------------------------------------------------------------------------------------------

function taglia(testo, massimo) {
  if (testo.length <= massimo) return testo;
  let fine = massimo;
  const ultimo = testo.charCodeAt(fine - 1);
  if (ultimo >= 0xd800 && ultimo <= 0xdbff) fine -= 1; // non si spezza una lettera fatta di due pezzi
  return `${testo.slice(0, fine)}…`;
}

const utf8 = new TextDecoder('utf-8');

/** Un valore in formato testo, secondo il suo tipo. */
function valore(byte, tipo, maxCella, segreti) {
  if (tipo === OID.bytea) return '[dati binari]';
  // di un testo enorme basta il primo pezzo: 4 byte per lettera al massimo
  const t = utf8.decode(byte.length > maxCella * 4 + 4 ? byte.subarray(0, maxCella * 4 + 4) : byte);
  if (tipo === OID.bool) return t === 't';
  if (tipo === OID.int2 || tipo === OID.int4) {
    const n = Number(t);
    return Number.isSafeInteger(n) ? n : t;
  }
  if (tipo === OID.int8 || tipo === OID.numeric) {
    const n = Number(t);
    // un numero solo se torna identico (12.5 sì, 12.50 o 9007199254740993 restano testo)
    return Number.isFinite(n) && String(n) === t ? n : taglia(t, maxCella);
  }
  if (tipo === OID.float4 || tipo === OID.float8) {
    const n = Number(t);
    return Number.isFinite(n) ? n : t; // NaN e Infinity restano testo
  }
  const p = segreti.password;
  return taglia(p && p.length >= 4 ? t.split(p).join('…') : t, maxCella);
}

function descrizione(corpo, segreti) {
  const n = corpo.readInt16BE(0);
  let pos = 2;
  const colonne = [];
  const tipi = [];
  for (let k = 0; k < n; k += 1) {
    const fine = corpo.indexOf(0, pos);
    if (fine < 0 || fine + 19 > corpo.length) throw errore(NON_CAPISCO);
    const nome = corpo.toString('utf8', pos, fine);
    colonne.push(taglia(segreti.password && segreti.password.length >= 4 ? nome.split(segreti.password).join('…') : nome, 200));
    tipi.push(corpo.readUInt32BE(fine + 7));
    pos = fine + 19;
  }
  return { colonne, tipi };
}

function rigaDati(corpo, tipi, maxCella, segreti) {
  const n = corpo.readInt16BE(0);
  if (n !== tipi.length) throw errore(NON_CAPISCO);
  let pos = 2;
  const valori = [];
  let misura = 0;
  for (let k = 0; k < n; k += 1) {
    const lunghezza = corpo.readInt32BE(pos);
    pos += 4;
    if (lunghezza === -1) {
      valori.push(null);
      misura += 4;
      continue;
    }
    if (lunghezza < 0 || pos + lunghezza > corpo.length) throw errore(NON_CAPISCO);
    const v = valore(corpo.subarray(pos, pos + lunghezza), tipi[k], maxCella, segreti);
    pos += lunghezza;
    valori.push(v);
    misura += typeof v === 'string' ? v.length : 8;
  }
  return { valori, misura };
}

/** Legge fino a ReadyForQuery dopo una Simple Query. Restituisce lo stato della transazione e l'eventuale errore. */
async function finoAPronto(canale) {
  let sbaglio = null;
  for (;;) {
    const m = await canale.prossimo();
    if (m.tipo === 'Z') return { stato: String.fromCharCode(m.corpo[0] ?? 0), sbaglio };
    if (m.tipo === 'E') sbaglio ??= campiErrore(m.corpo);
    else if (!['C', 'N', 'S', 'I', 'A'].includes(m.tipo)) throw errore(NON_CAPISCO);
  }
}

/** Il preambolo di ogni lettura: transazione in sola lettura e i suoi tempi massimi. */
export function preambolo(secondi = SECONDI) {
  return [
    'BEGIN TRANSACTION READ ONLY',
    `SET LOCAL statement_timeout = '${secondi}s'`,
    `SET LOCAL lock_timeout = '${Math.min(2, secondi)}s'`,
    `SET LOCAL idle_in_transaction_session_timeout = '${secondi * 2}s'`,
  ].join('; ');
}

/**
 * Una lettura su una connessione già aperta: la transazione in sola lettura con i suoi tempi, poi Parse, Bind,
 * Describe, Execute (al massimo maxRighe + 1 righe) e Sync. Lancia solo se la risposta si rompe a metà; un errore
 * del database torna in `sbaglio`, dopo ReadyForQuery, con la connessione ancora in ordine.
 */
async function esegui(canale, { sql, maxRighe, secondi, maxCella, segreti }) {
  canale.scrivi(messaggio('Q', cstringa(preambolo(secondi))));
  const inizio = await finoAPronto(canale);
  if (inizio.sbaglio) return { sbaglio: inizio.sbaglio };
  // senza una transazione aperta la lettura non parte
  if (inizio.stato !== 'T') throw errore(NON_CAPISCO);

  canale.scrivi(Buffer.concat([
    messaggio('P', cstringa(''), cstringa(sql), int16(0)),
    messaggio('B', cstringa(''), cstringa(''), int16(0), int16(0), int16(0)),
    messaggio('D', Buffer.from('P', 'latin1'), cstringa('')),
    messaggio('E', cstringa(''), int32(maxRighe + 1)),
    messaggio('S'),
  ]));
  const partenzaDati = canale.ricevuti;
  let colonne = null;
  let tipi = [];
  const righe = [];
  let troncato = false;
  let dati = 0;
  let sbaglio = null;
  for (;;) {
    const m = await canale.prossimo();
    if (m.tipo === 'Z') break;
    if (m.tipo === 'D') {
      if (sbaglio) continue;
      if (!colonne) throw errore(NON_CAPISCO);
      if (righe.length >= maxRighe || dati >= MASSIMO_DATI) {
        troncato = true;
      } else {
        const riga = rigaDati(m.corpo, tipi, maxCella, segreti);
        righe.push(riga.valori);
        dati += riga.misura;
      }
      // troppi dati in arrivo anche senza tenerli: si smette di ascoltare, il database annulla da solo alla chiusura
      if (canale.ricevuti - partenzaDati > MASSIMO_RICEVUTI) {
        canale.distruggi();
        return { colonne, righe, troncato: true, sbaglio: null };
      }
    } else if (m.tipo === 'T') {
      ({ colonne, tipi } = descrizione(m.corpo, segreti));
    } else if (m.tipo === 's') {
      troncato = true;
    } else if (m.tipo === 'E') {
      sbaglio ??= campiErrore(m.corpo);
    } else if (!['1', '2', 'n', 'C', 'I', 'N', 'S', 'A'].includes(m.tipo)) {
      throw errore(NON_CAPISCO);
    }
  }
  return { colonne: colonne ?? [], righe, troncato, sbaglio };
}

/** ROLLBACK e Terminate, se la connessione si può ancora usare; poi chiude. Non lancia mai. */
async function chiudiBene(canale) {
  if (!canale.rotto) {
    const timer = setTimeout(() => canale.ferma(errore(CHIUSO)), 3000);
    try {
      canale.scrivi(messaggio('Q', cstringa('ROLLBACK')));
      await finoAPronto(canale);
    } catch {
      // la connessione si chiude lo stesso: il database annulla da solo la transazione
    } finally {
      clearTimeout(timer);
    }
  }
  await canale.chiudi();
}

/** Una lettura intera, dalla connessione alla chiusura, con la scadenza dalla parte del client. */
async function lettura({ c, sql, connetti, avvolgiTls, tempoMs, maxRighe, secondi, scadenzaMs, maxCella }) {
  const segreti = { password: c.password, utente: c.utente, indirizzo: c.indirizzo };
  const inizio = performance.now();
  try {
    const { canale, chiave } = await entra({ c, connetti, avvolgiTls, tempoMs, segreti });
    let scaduta = false;
    const timer = setTimeout(() => {
      scaduta = true;
      canale.ferma(errore(tempoScaduto(secondi), 504));
    }, scadenzaMs);
    let risultato;
    try {
      risultato = await esegui(canale, { sql, maxRighe, secondi, maxCella, segreti });
    } catch (e) {
      if (scaduta) {
        // il database non ha risposto in tempo: prima gli si chiede di annullare, poi si chiude
        await annulla({ c, connetti, chiave });
        canale.distruggi();
        throw errore(tempoScaduto(secondi), 504);
      }
      // rotta a metà di una risposta: la connessione non si può più usare, niente ROLLBACK (lo fa il database)
      canale.distruggi();
      throw e;
    } finally {
      clearTimeout(timer);
    }
    await chiudiBene(canale);
    if (risultato.sbaglio) throw erroreDelDatabase(risultato.sbaglio, { secondi, segreti });
    return { colonne: risultato.colonne, righe: risultato.righe, troncato: risultato.troncato, ms: Math.round(performance.now() - inizio) };
  } catch (e) {
    throw sicuro(e, segreti);
  }
}

// ----- una lettura alla volta -----------------------------------------------------------------------------------

let coda = Promise.resolve();

/** Mette un lavoro in fila: parte quando quello prima è finito (bene o male). */
function inFila(lavoro) {
  const giro = coda.then(lavoro, lavoro);
  coda = giro.then(() => {}, () => {});
  return giro;
}

/**
 * Una lettura nel database. Il testo passa PRIMA dalla guardia: se non è una lettura non si apre nessuna connessione.
 * `connetti({ host, port })` e `avvolgiTls({ socket, host, servername })` servono solo alle prove. `tempoMs` è il
 * tempo massimo per collegarsi ed entrare; `scadenzaMs` quello della lettura dalla parte del client (di base
 * `secondi` + 5 secondi), dopo il quale si annulla e si chiude.
 * @returns {Promise<{ colonne: string[], righe: Array<Array<string|number|boolean|null>>, troncato: boolean, ms: number }>}
 */
export async function leggiDb({ credenziali, sql, connetti = connettiNet, avvolgiTls = avvolgiTlsBase, tempoMs = TEMPO_MS, maxRighe = MASSIMO_RIGHE, secondi = SECONDI, scadenzaMs } = {}) {
  const testo = controllaLettura(sql);
  const c = controllaCredenziali(credenziali);
  controllaLimiti(maxRighe, secondi);
  const scadenza = scadenzaMs ?? secondi * 1000 + MARGINE_MS;
  return inFila(() => lettura({ c, sql: testo, connetti, avvolgiTls, tempoMs, maxRighe, secondi, scadenzaMs: scadenza, maxCella: MASSIMO_CELLA }));
}

/**
 * Le tabelle e le colonne che l'utente vede, solo i nomi: `[{ schema, tabella, colonne: [nomi] }]`. Si leggono TUTTE,
 * a pagine da 200: ogni pagina è una lettura con le stesse difese e gli stessi freni delle altre (guardia, READ ONLY,
 * 10 secondi, una alla volta; solo la cella con i nomi delle colonne può essere più lunga, MASSIMO_CELLA_SCHEMA).
 * `inSerratura(lavoro)` avvolge ogni pagina (la serratura fra processi di lib/collega/database.mjs), e fra una pagina e
 * l'altra c'è una pausa di `respiroMs` fuori dalla serratura: lì passa una lettura del cervello che aspettava. Oltre
 * `tetto` tabelle ci si ferma. Alla fine si controlla sempre (`sqlControlloSchema`): quante sono in tutto, e se le prime
 * del database sono proprio quelle lette (l'impronta). `mancano` dice quante ce ne sono dopo l'ultima letta; `cambiato`
 * che l'elenco è cambiato mentre lo leggevo, e allora può mancarne qualcuna anche se il numero torna: va riletto.
 * `troncato` se manca qualcosa, per l'una o per l'altra ragione.
 * @returns {Promise<{ tabelle: { schema: string, tabella: string, colonne: string[] }[], troncato: boolean, cambiato: boolean, totale: number, mancano: number, pagine: number }>}
 */
export async function leggiSchema({ credenziali, connetti = connettiNet, avvolgiTls = avvolgiTlsBase, tempoMs = TEMPO_MS, scadenzaMs, tetto = TETTO_TABELLE, inSerratura = (lavoro) => lavoro(), respiroMs = RESPIRO_MS } = {}) {
  const c = controllaCredenziali(credenziali);
  if (!Number.isInteger(tetto) || tetto < 1 || tetto > TETTO_TABELLE) throw errore('Il tetto delle tabelle da leggere non è valido.', 500);
  const scadenza = scadenzaMs ?? SECONDI * 1000 + MARGINE_MS;
  let lette = 0;
  const leggiUna = async (sql, maxRighe) => {
    const testo = controllaLettura(sql);
    if (lette > 0 && respiroMs > 0) await new Promise((risolvi) => setTimeout(risolvi, respiroMs));
    lette += 1;
    return inSerratura(() => inFila(() => lettura({ c, sql: testo, connetti, avvolgiTls, tempoMs, maxRighe, secondi: SECONDI, scadenzaMs: scadenza, maxCella: MASSIMO_CELLA_SCHEMA })));
  };
  const tabelle = [];
  // l'impronta di ogni tabella tenuta, nello stesso ordine: servono al controllo finale
  const impronte = [];
  const viste = new Set();
  let dopo = null;
  let salto = 0;
  let pagine = 0;
  // un freno in più: le pagine vanno sempre avanti, ma se una portasse poche tabelle nuove non si gira all'infinito
  const massimoPagine = 2 * Math.ceil(tetto / RIGHE_PAGINA) + 2;
  while (tabelle.length < tetto && pagine < massimoPagine) {
    const quante = Math.min(RIGHE_PAGINA, tetto - tabelle.length);
    const r = await leggiUna(sqlSchemaPagina(dopo, quante, salto), RIGHE_PAGINA);
    pagine += 1;
    let segnalibro = null;
    let nuove = 0;
    for (const [schema, tabella, colonne, improntaRiga] of r.righe) {
      // senza la sua impronta una tabella non si potrebbe controllare: la risposta non è quella di PostgreSQL
      const impronta = cifreIntere(improntaRiga);
      if (typeof schema !== 'string' || typeof tabella !== 'string' || impronta === null) throw errore(NON_CAPISCO);
      // il segnalibro della pagina dopo è l'ultima tabella con un nome che si può riscrivere così com'è: non uno con un
      // carattere di controllo (la guardia rifiuterebbe la lettura) né uno in cui la password è stata coperta con «…»
      // (non sarebbe più il nome vero). Le tabelle dopo di lui tornano nella pagina dopo, e lì si saltano.
      if (nomeDaSegnalibro(schema) && nomeDaSegnalibro(tabella)) segnalibro = [schema, tabella];
      // una tabella non si tiene due volte. Con l'impronta nella chiave, due tabelle diverse che arrivano con lo stesso
      // nome (la password coperta con «…» in tutte e due) restano due
      const chiave = `${schema}\u0000${tabella}\u0000${impronta}`;
      if (viste.has(chiave)) continue;
      viste.add(chiave);
      nuove += 1;
      tabelle.push({ schema, tabella, colonne: typeof colonne === 'string' && colonne ? colonne.split(SEPARATORE) : [] });
      impronte.push(impronta);
    }
    // una pagina più corta (e intera) è l'ultima
    if (r.righe.length < quante && !r.troncato) break;
    // una pagina senza tabelle nuove non fa andare avanti: ci si ferma (il conteggio dice il resto)
    if (nuove === 0) break;
    // la pagina dopo comincia dal segnalibro; se questa non ne ha nessuno (ogni nome con la password o con un carattere
    // di controllo), riparte dal segnalibro di prima saltando le righe già lette: OFFSET, solo per questo passo
    if (segnalibro) {
      dopo = segnalibro;
      salto = 0;
    } else {
      salto += r.righe.length;
    }
  }
  // alla fine il controllo, SEMPRE: quante sono in tutto e l'impronta delle prime, tante quante ne ho lette. Così oltre
  // il tetto si sa quante mancano, e qualunque salto (una tabella creata o tolta a metà lettura, anche due cambi che si
  // compensano nel numero) diventa detto, mai nascosto
  const controllo = await leggiUna(sqlControlloSchema(tabelle.length), 1);
  const [valoreConta, valoreImpronta] = controllo.righe[0] ?? [];
  const n = valoreConta === null || valoreConta === undefined || valoreConta === '' ? NaN : Number(valoreConta);
  const improntaDb = cifreIntere(valoreImpronta);
  // senza un numero e un'impronta veri non si può dire se manca qualcosa: meglio nessun elenco che uno incompleto senza dirlo
  if (!Number.isSafeInteger(n) || n < 0 || improntaDb === null) throw errore('Non sono riuscito a contare le tabelle del database: riprova più tardi.', 502);
  // le prime del database non sono quelle lette (o sono meno): l'elenco è cambiato mentre lo leggevo
  const cambiato = improntaDb !== improntaElenco(impronte) || n < tabelle.length;
  const mancano = Math.max(n - tabelle.length, 0);
  return { tabelle, troncato: cambiato || mancano > 0, cambiato, totale: n, mancano, pagine };
}

/**
 * Prova il collegamento: entra e legge lo schema (che dice anche cosa si vede).
 * @returns {Promise<{ chi: string, tabelle: { schema: string, tabella: string, colonne: string[] }[], troncato: boolean }>}
 */
export async function provaDb({ credenziali, connetti = connettiNet, avvolgiTls = avvolgiTlsBase, tempoMs = TEMPO_MS, scadenzaMs } = {}) {
  const c = controllaCredenziali(credenziali);
  const schema = await leggiSchema({ credenziali: c, connetti, avvolgiTls, tempoMs, scadenzaMs });
  return { chi: `${c.utente}@${c.database}`, ...schema };
}
