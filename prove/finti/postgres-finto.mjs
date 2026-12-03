// Un server PostgreSQL finto su 127.0.0.1 (porta scelta dal sistema), quanto basta per le prove di
// lib/collega/postgres.mjs. Parla il protocollo v3 vero: richiesta di TLS, partenza, accesso con SCRAM-SHA-256 o MD5
// controllati davvero (o in chiaro, o senza password), Simple Query, Parse/Bind/Describe/Execute/Sync, annullamento.
//
// Tiene il registro di ogni messaggio ricevuto, connessione per connessione (`registro`), e quante connessioni
// sono state aperte insieme al massimo (`massimoInsieme`). La password nel registro non c'è mai.
//
// Database, utenti, tabelle e dati sono INVENTATI: nessuna prova esce da questo computer.

import crypto from 'node:crypto';
import net from 'node:net';
import tls from 'node:tls';

export const UTENTE = 'lettore';
export const DATABASE = 'negozio';
export const PASSWORD = 'parola-segreta-di-prova';

/** La chiave condivisa (PSK) del TLS di prova: niente certificati da generare o da tenere nel repo. */
export const CHIAVE_PSK = Buffer.from('chiave-psk-solo-per-le-prove-0001');
const CIFRARIO_PSK = 'PSK-AES128-GCM-SHA256';

/** Il passaggio a TLS dalla parte del client, per le prove: con la chiave condivisa, senza certificato. */
export function avvolgiTlsDiProva({ socket }) {
  return tls.connect({
    socket,
    rejectUnauthorized: false,
    ciphers: CIFRARIO_PSK,
    maxVersion: 'TLSv1.2',
    checkServerIdentity: () => undefined,
    pskCallback: () => ({ psk: CHIAVE_PSK, identity: 'prova' }),
  });
}

const TIPO = { bool: 16, bytea: 17, int8: 20, int2: 21, int4: 23, text: 25, float8: 701, numeric: 1700 };

// ----- i dati -------------------------------------------------------------------------------------------------

const PERSONE = {
  colonne: [['id', TIPO.int4], ['nome', TIPO.text], ['eta', TIPO.int2], ['attivo', TIPO.bool], ['saldo', TIPO.numeric],
    ['grande', TIPO.int8], ['foto', TIPO.bytea], ['nota', TIPO.text], ['peso', TIPO.float8]],
  righe: [
    ['1', 'Anna', '34', 't', '12.50', '9007199254740993', '\\x0102', null, '61.5'],
    ['2', 'Bruno', '41', 'f', '7.5', '42', '\\x', 'cliente da marzo', 'NaN'],
    ['3', 'Carla', '29', 't', '0', '-7', null, '', '70'],
  ],
};

const SEP = '\x1f';
const SCHEMA = {
  colonne: [['table_schema', TIPO.text], ['table_name', TIPO.text], ['colonne', TIPO.text], ['impronta', TIPO.int8]],
  righe: [
    ['public', 'persone', ['id', 'nome', 'eta', 'attivo', 'saldo', 'grande', 'foto', 'nota', 'peso'].join(SEP)],
    ['public', 'tante', 'n'],
    ['vendite', 'ordini', ['id', 'totale', 'nome, con virgola'].join(SEP)],
  ],
};

/**
 * Un database grande, INVENTATO: `quante` tabelle in tre schemi, in ordine di schema e di nome come le dà PostgreSQL.
 * «contabilita» ne ha 6, «flussi» 4, «public» il resto: tante tabelle «a0000…» con 3 colonne, e in fondo
 * all'alfabeto (dopo la duecentesima) due tabelle con un nome che dice qualcosa, «iscrizioni» e «sessioni_utente».
 */
export function tabelleGrandi(quante) {
  const righe = [];
  for (let k = 0; k < 6; k += 1) righe.push(['contabilita', `conto_${k}`, ['id', 'importo', 'creato_il'].join(SEP)]);
  for (let k = 0; k < 4; k += 1) righe.push(['flussi', `passo_${k}`, ['id', 'stato'].join(SEP)]);
  const pubbliche = quante - righe.length - 2;
  for (let k = 0; k < pubbliche; k += 1) righe.push(['public', `a${String(k).padStart(4, '0')}`, ['id', 'nome', 'valore'].join(SEP)]);
  righe.push(['public', 'iscrizioni', ['id', 'persona_id', 'piano', 'creata_il'].join(SEP)]);
  righe.push(['public', 'sessioni_utente', ['id', 'utente_id', 'iniziata_il', 'Durata Secondi'].join(SEP)]);
  return righe;
}

/** I primi 64 bit dell'md5 di un testo, come intero con il segno in cifre: `('x' || left(md5(testo), 16))::bit(64)::bigint`. */
function bigintDaMd5(testo) {
  return BigInt.asIntN(64, BigInt(`0x${md5(Buffer.from(testo, 'utf8')).slice(0, 16)}`)).toString();
}

/**
 * L'impronta di una tabella come la calcola PostgreSQL nella lettura dell'elenco: l'md5 di lunghezza dello schema (in
 * lettere, come length()), «:», schema e nome. Il client non la ricalcola: la usa così come arriva.
 */
export const improntaTabella = (schema, tabella) => bigintDaMd5(`${[...schema].length}:${schema}${tabella}`);

/** Cosa fa il server finto con una lettura: righe, un errore, oppure niente finché non la si annulla. */
function piano(query, { password, molteTabelle, tabelle, conta, impronta }) {
  const q = query.toLowerCase();
  if (/\bfrom\s+lenta\b/.test(q)) return { lenta: true };
  if (/\bfrom\s+scade\b/.test(q)) return { errore: ['57014', 'canceling statement due to statement timeout'] };
  if (/information_schema\.columns/.test(q)) {
    // l'elenco, a pagine (dopo una tabella e LIMIT, oppure OFFSET), oppure quante sono in tutto (count)
    let elenco = SCHEMA.righe;
    if (molteTabelle) elenco = Array.from({ length: 250 }, (_, k) => ['public', `t${String(k).padStart(3, '0')}`, 'id']);
    if (Number.isInteger(tabelle)) elenco = tabelleGrandi(tabelle);
    // un elenco che una prova cambia fra una pagina e l'altra (una tabella tolta o aggiunta a metà lettura)
    if (typeof tabelle === 'function') elenco = tabelle();
    // il controllo finale: quante sono in tutto e l'impronta delle prime N (`posto <= N`), le impronte in fila con le virgole
    if (/\bcount\s*\(/.test(q)) {
      const prime = Number(/\bposto\s*<=\s*(\d+)/.exec(q)?.[1] ?? 0);
      const vera = bigintDaMd5(elenco.slice(0, prime).map(([s, t]) => improntaTabella(s, t)).join(','));
      return { colonne: [['tabelle', TIPO.int8], ['impronta', TIPO.int8]], righe: [[conta === undefined ? String(elenco.length) : conta, impronta === undefined ? vera : impronta]] };
    }
    // dopo una tabella: `(table_schema, table_name) > ('schema', 'tabella')`, confrontati come il tipo name (byte per
    // byte: per i nomi delle prove, l'ordine delle stringhe di JavaScript)
    const dopo = /\(table_schema,\s*table_name\)\s*>\s*\('((?:[^']|'')*)',\s*'((?:[^']|'')*)'\)/i.exec(query);
    if (dopo) {
      const [s, t] = [dopo[1].replace(/''/g, '\''), dopo[2].replace(/''/g, '\'')];
      elenco = elenco.filter(([schema, tabella]) => schema > s || (schema === s && tabella > t));
    }
    const limite = /\blimit\s+(\d+)/.exec(q);
    const salto = /\boffset\s+(\d+)/.exec(q);
    const da = salto ? Number(salto[1]) : 0;
    return { colonne: SCHEMA.colonne, righe: elenco.slice(da, limite ? da + Number(limite[1]) : undefined).map(([s, t, c]) => [s, t, c, improntaTabella(s, t)]) };
  }
  if (/\bfrom\s+persone\b/.test(q)) return PERSONE;
  if (/\bfrom\s+tante\b/.test(q)) return { colonne: [['n', TIPO.int4]], righe: Array.from({ length: 1000 }, (_, k) => [String(k + 1)]) };
  if (/\bfrom\s+larga\b/.test(q)) return { colonne: [['testo', TIPO.text], ['numero', TIPO.numeric]], righe: [['x'.repeat(5000), '1'.repeat(3000)]] };
  if (/\bfrom\s+pesante\b/.test(q)) {
    const cella = 'y'.repeat(1999);
    return { colonne: [['a', TIPO.text], ['b', TIPO.text], ['c', TIPO.text]], righe: Array.from({ length: 200 }, () => [cella, cella, cella]) };
  }
  if (/\bfrom\s+enorme\b/.test(q)) return { enorme: true };
  if (/\bfrom\s+eco_password\b/.test(q)) return { colonne: [['valore', TIPO.text]], righe: [[`prima ${password} dopo`]] };
  if (/\bfrom\s+segreta\b/.test(q)) return { errore: ['42P01', `relation "segreta" does not exist (la password era ${password})`] };
  if (/\bfrom\s+vietata\b/.test(q)) return { errore: ['42501', 'permission denied for table vietata'] };
  if (/\bfrom\s+manca\b/.test(q)) return { errore: ['42P01', 'relation "manca" does not exist'] };
  if (/\bscrivi\s*\(/.test(q) || /^\s*(insert|update|delete)\b/.test(q)) return { errore: ['25006', 'cannot execute INSERT in a read-only transaction'] };
  if (/\bdividi_per_zero\b/.test(q)) return { errore: ['22012', 'division by zero'] };
  return { colonne: [['?column?', TIPO.int4]], righe: [['1']] };
}

/** Errori che il vero PostgreSQL dà già a Parse: due istruzioni insieme, sintassi. */
function erroreDiParse(query) {
  // fuori dai testi fra apici e fra $$: un ; seguito da altro è una seconda istruzione
  const senzaTesti = query.replace(/\$([A-Za-z_]*)\$[\s\S]*?\$\1\$/g, ' ').replace(/'(?:[^']|'')*'/g, ' ');
  if (/;\s*\S/.test(senzaTesti)) return ['42601', 'cannot insert multiple commands into a prepared statement'];
  if (/\bform\b/i.test(senzaTesti)) return ['42601', 'syntax error at or near "persone"'];
  return null;
}

// ----- i messaggi ----------------------------------------------------------------------------------------------

const cstr = (t) => Buffer.from(`${t}\0`, 'utf8');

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

function msg(tipo, ...pezzi) {
  const corpo = Buffer.concat(pezzi);
  return Buffer.concat([Buffer.from(tipo, 'latin1'), int32(corpo.length + 4), corpo]);
}

const auth = (codice, ...pezzi) => msg('R', int32(codice), ...pezzi);
const pronto = (stato) => msg('Z', Buffer.from(stato, 'latin1'));
const sbaglio = (codice, testo) => msg('E', Buffer.from('S'), cstr('ERROR'), Buffer.from('V'), cstr('ERROR'), Buffer.from('C'), cstr(codice), Buffer.from('M'), cstr(testo), Buffer.from([0]));

function descrizione(colonne) {
  return msg('T', int16(colonne.length), ...colonne.flatMap(([nome, tipo]) => [cstr(nome), int32(0), int16(0), int32(tipo), int16(-1), int32(-1), int16(0)]));
}

function riga(valori) {
  return msg('D', int16(valori.length), ...valori.flatMap((v) => {
    if (v === null) return [int32(-1)];
    const b = Buffer.from(v, 'utf8');
    return [int32(b.length), b];
  }));
}

function stringheDi(corpo) {
  const fuori = [];
  let pos = 0;
  while (pos < corpo.length) {
    const fine = corpo.indexOf(0, pos);
    if (fine <= pos) break;
    fuori.push(corpo.toString('utf8', pos, fine));
    pos = fine + 1;
  }
  return fuori;
}

const hmac = (chiave, testo) => crypto.createHmac('sha256', chiave).update(testo).digest();
const md5 = (dati) => crypto.createHash('md5').update(dati).digest('hex');

// ----- il server -------------------------------------------------------------------------------------------------

/**
 * Avvia il server finto. `auth`: 'scram' | 'md5' | 'chiaro' | 'nessuna'. `ssl`: se vero risponde «S» alla richiesta
 * di TLS e passa a TLS con la chiave condivisa (`avvolgiTlsDiProva` dalla parte del client). `firmaSbagliata`: con
 * SCRAM manda una firma del server sbagliata; `saltaFirma`: non la manda proprio e dice subito AuthenticationOk.
 * `testiVecchi`: dichiara standard_conforming_strings spenta.
 * `molteTabelle`: lo schema ha 250 tabelle; `tabelle: n`: n tabelle in tre schemi (`tabelleGrandi`); `tabelle: () =>
 * righe`: l'elenco lo dà la prova a ogni lettura (per cambiarlo a metà). L'elenco risponde a pagine (dopo una tabella
 * con LIMIT, oppure OFFSET), ogni tabella con la sua impronta, e al controllo finale (count(*) e l'impronta delle prime
 * N); `conta` e `impronta`: quello che il controllo risponde al posto del numero e dell'impronta veri.
 * Utenti speciali: «escluso» (28000, come una riga di pg_hba che manca) e
 * «pieno» (53300, troppe connessioni).
 * @returns {Promise<{ porta: number, registro: object[], connetti: Function, chiamate: () => number, massimoInsieme: () => number, aperte: () => number, chiudi: () => Promise<void> }>}
 */
export async function avviaPostgresFinto({ password = PASSWORD, utente = UTENTE, database = DATABASE, auth: modo = 'scram', ssl = false, firmaSbagliata = false, saltaFirma = false, testiVecchi = false, molteTabelle = false, tabelle = null, conta = undefined, impronta = undefined, iterazioni = 4096 } = {}) {
  const registro = [];
  const socket = new Set();
  const lente = new Map();
  let aperte = 0;
  let massimo = 0;
  let prossimoPid = 4100;

  const server = net.createServer((s) => {
    socket.add(s);
    const voce = { numero: registro.length + 1, messaggi: [] };
    registro.push(voce);
    const segna = (tipo, dati = {}) => voce.messaggi.push({ tipo, ...dati });
    aperte += 1;
    massimo = Math.max(massimo, aperte);
    let contata = true;
    const finisci = () => {
      if (contata) {
        contata = false;
        aperte -= 1;
      }
    };
    s.on('close', () => {
      finisci();
      socket.delete(s);
    });
    s.on('error', () => {});

    let flusso = s;
    let buffer = Buffer.alloc(0);
    let fase = 'avvio';
    let fermo = false;
    const pid = (prossimoPid += 1);
    const segreto = crypto.randomInt(1, 2 ** 31 - 1);
    let chi = '';
    let sale = null;
    let scram = null;
    let inTransazione = false;
    let fallita = false;
    let inErrore = false;
    let query = '';
    let portale = null;

    const scrivi = (...pezzi) => {
      if (!flusso.destroyed) flusso.write(Buffer.concat(pezzi));
    };
    const statoTransazione = () => (inTransazione ? (fallita ? 'E' : 'T') : 'I');
    const rifiuta = (codice, testo) => {
      scrivi(sbaglio(codice, testo));
      flusso.end();
    };

    function entrato() {
      if (chi !== utente) return rifiuta('28P01', `password authentication failed for user "${chi}"`);
      scrivi(auth(0));
      if (voce.database !== database) return rifiuta('3D000', `database "${voce.database}" does not exist`);
      fase = 'pronto';
      const parametri = { server_version: '16.4', server_encoding: 'UTF8', client_encoding: 'UTF8', DateStyle: 'ISO, MDY', integer_datetimes: 'on', standard_conforming_strings: testiVecchi ? 'off' : 'on', application_name: voce.applicazione ?? '' };
      for (const [nome, valore] of Object.entries(parametri)) scrivi(msg('S', cstr(nome), cstr(valore)));
      scrivi(msg('K', int32(pid), int32(segreto)), pronto('I'));
      return undefined;
    }

    function partenza(corpo) {
      const coppie = stringheDi(corpo.subarray(4));
      const p = {};
      for (let k = 0; k + 1 < coppie.length; k += 2) p[coppie[k]] = coppie[k + 1];
      chi = p.user ?? '';
      voce.utente = chi;
      voce.database = p.database ?? '';
      voce.applicazione = p.application_name;
      segna('partenza', { parametri: p });
      fase = 'accesso';
      if (chi === 'escluso') return rifiuta('28000', `no pg_hba.conf entry for host "127.0.0.1", user "${chi}", database "${voce.database}", no encryption`);
      if (chi === 'pieno') return rifiuta('53300', 'sorry, too many clients already');
      if (modo === 'nessuna') return entrato();
      if (modo === 'chiaro') return scrivi(auth(3));
      if (modo === 'md5') {
        sale = crypto.randomBytes(4);
        return scrivi(auth(5, sale));
      }
      return scrivi(auth(10, cstr('SCRAM-SHA-256'), Buffer.from([0])));
    }

    function accesso(tipo, corpo) {
      // la password (o la sua prova) non si scrive nel registro
      segna(tipo, { testo: '[accesso]' });
      if (tipo !== 'p') return rifiuta('08P01', 'expected password response');
      if (modo === 'chiaro') {
        return stringheDi(corpo)[0] === password ? entrato() : rifiuta('28P01', `password authentication failed for user "${chi}"`);
      }
      if (modo === 'md5') {
        const attesa = `md5${md5(Buffer.concat([Buffer.from(md5(`${password}${chi}`), 'latin1'), sale]))}`;
        return stringheDi(corpo)[0] === attesa ? entrato() : rifiuta('28P01', `password authentication failed for user "${chi}"`);
      }
      if (!scram) {
        const meccanismo = stringheDi(corpo)[0];
        const inizio = corpo.indexOf(0) + 1;
        const primo = corpo.subarray(inizio + 4, inizio + 4 + corpo.readInt32BE(inizio)).toString('utf8');
        if (meccanismo !== 'SCRAM-SHA-256' || !primo.startsWith('n,,')) return rifiuta('08P01', 'malformed SCRAM message');
        const primoNudo = primo.slice(3);
        const nonceClient = /(?:^|,)r=([^,]+)/.exec(primoNudo)?.[1] ?? '';
        const nonce = `${nonceClient}${crypto.randomBytes(18).toString('base64')}`;
        const saleScram = crypto.randomBytes(16);
        const primoServer = `r=${nonce},s=${saleScram.toString('base64')},i=${iterazioni}`;
        const salata = crypto.pbkdf2Sync(password, saleScram, iterazioni, 32, 'sha256');
        scram = { primoNudo, primoServer, nonce, salata };
        return scrivi(auth(11, Buffer.from(primoServer, 'utf8')));
      }
      const finale = corpo.toString('utf8');
      const m = /^c=biws,r=([^,]+),p=([A-Za-z0-9+/=]+)$/.exec(finale);
      if (!m || m[1] !== scram.nonce) return rifiuta('08P01', 'malformed SCRAM message');
      const daFirmare = `${scram.primoNudo},${scram.primoServer},c=biws,r=${m[1]}`;
      const chiaveClient = hmac(scram.salata, 'Client Key');
      const memorizzata = crypto.createHash('sha256').update(chiaveClient).digest();
      const firma = hmac(memorizzata, daFirmare);
      const prova = Buffer.from(m[2], 'base64');
      const ricavata = Buffer.alloc(32);
      for (let k = 0; k < 32; k += 1) ricavata[k] = (prova[k] ?? 0) ^ firma[k];
      const giusta = prova.length === 32 && crypto.createHash('sha256').update(ricavata).digest().equals(memorizzata);
      if (!giusta) return rifiuta('28P01', `password authentication failed for user "${chi}"`);
      // chi si finge il database non sa firmare: salta la firma e dice subito «entrato»
      if (saltaFirma) return entrato();
      const firmaServer = firmaSbagliata ? crypto.randomBytes(32) : hmac(hmac(scram.salata, 'Server Key'), daFirmare);
      scrivi(auth(12, Buffer.from(`v=${firmaServer.toString('base64')}`, 'utf8')));
      return entrato();
    }

    function semplice(testo) {
      for (const istruzione of testo.split(';').map((x) => x.trim()).filter(Boolean)) {
        if (/^rollback\b/i.test(istruzione)) {
          inTransazione = false;
          fallita = false;
          scrivi(msg('C', cstr('ROLLBACK')));
        } else if (fallita) {
          scrivi(sbaglio('25P02', 'current transaction is aborted, commands ignored until end of transaction block'));
          break;
        } else if (/^begin\b/i.test(istruzione)) {
          inTransazione = true;
          scrivi(msg('C', cstr('BEGIN')));
        } else if (/^set local\b/i.test(istruzione)) {
          scrivi(msg('C', cstr('SET')));
        } else {
          scrivi(msg('C', cstr('SELECT 0')));
        }
      }
      scrivi(pronto(statoTransazione()));
    }

    function sbaglia(codice, testo) {
      scrivi(sbaglio(codice, testo));
      inErrore = true;
      if (inTransazione) fallita = true;
    }

    function esegui(massimoRighe) {
      if (portale.lenta) {
        // non risponde finché non arriva l'annullamento giusto; intanto non legge altro
        fermo = true;
        lente.set(pid, {
          segreto,
          riprendi: () => {
            lente.delete(pid);
            fermo = false;
            sbaglia('57014', 'canceling statement due to user request');
            leggi();
          },
        });
        return;
      }
      if (portale.errore) return sbaglia(...portale.errore);
      if (portale.enorme) {
        // una riga che dice di essere lunga 100 MB, e poi niente: il client deve rifiutarla subito
        scrivi(Buffer.from('D'), int32(100 * 1024 * 1024), int16(1), int32(10));
        return undefined;
      }
      const restano = portale.righe.length - portale.pos;
      const quante = massimoRighe > 0 ? Math.min(massimoRighe, restano) : restano;
      for (let k = 0; k < quante; k += 1) scrivi(riga(portale.righe[portale.pos + k]));
      portale.pos += quante;
      if (portale.pos < portale.righe.length) scrivi(msg('s'));
      else scrivi(msg('C', cstr(`SELECT ${portale.pos}`)));
      return undefined;
    }

    function comando(tipo, corpo) {
      if (tipo === 'Q') {
        const testo = stringheDi(corpo)[0] ?? '';
        segna('Q', { testo });
        return semplice(testo);
      }
      if (tipo === 'P') {
        // nome dell'istruzione (vuoto), poi il testo
        const testo = stringheDi(corpo.subarray(corpo.indexOf(0) + 1))[0] ?? '';
        segna('P', { testo });
        if (inErrore) return undefined;
        const e = erroreDiParse(testo);
        if (e) return sbaglia(...e);
        if (fallita) return sbaglia('25P02', 'current transaction is aborted, commands ignored until end of transaction block');
        query = testo;
        return scrivi(msg('1'));
      }
      if (tipo === 'B') {
        segna('B');
        if (inErrore) return undefined;
        portale = { ...piano(query, { password, molteTabelle, tabelle, conta, impronta }), pos: 0 };
        return scrivi(msg('2'));
      }
      if (tipo === 'D') {
        segna('D', { testo: String.fromCharCode(corpo[0]) });
        if (inErrore) return undefined;
        return scrivi(portale.colonne ? descrizione(portale.colonne) : msg('n'));
      }
      if (tipo === 'E') {
        const massimoRighe = corpo.readInt32BE(corpo.indexOf(0) + 1);
        segna('E', { righe: massimoRighe });
        if (inErrore) return undefined;
        return esegui(massimoRighe);
      }
      if (tipo === 'S') {
        segna('S');
        inErrore = false;
        return scrivi(pronto(statoTransazione()));
      }
      if (tipo === 'X') {
        segna('X');
        finisci();
        return flusso.end();
      }
      segna(tipo);
      return sbaglia('08P01', 'unexpected message type');
    }

    function senzaTipo(corpo) {
      const codice = corpo.readInt32BE(0);
      if (codice === 80877103) {
        segna('tls');
        if (!ssl) return scrivi(Buffer.from('N'));
        s.write('S');
        // da qui si parla cifrato: chi legge è la connessione TLS (il client non manda altro prima della risposta)
        s.removeListener('data', ricevi);
        buffer = Buffer.alloc(0);
        flusso = new tls.TLSSocket(s, {
          isServer: true,
          secureContext: tls.createSecureContext({ ciphers: CIFRARIO_PSK, maxVersion: 'TLSv1.2' }),
          ciphers: CIFRARIO_PSK,
          pskCallback: () => CHIAVE_PSK,
        });
        flusso.on('error', () => {});
        flusso.on('data', ricevi);
        return undefined;
      }
      if (codice === 80877102) {
        const pidChiesto = corpo.readInt32BE(4);
        const segretoChiesto = corpo.readInt32BE(8);
        const lenta = lente.get(pidChiesto);
        const giusto = Boolean(lenta && lenta.segreto === segretoChiesto);
        segna('annulla', { pid: pidChiesto, giusto });
        finisci();
        s.end();
        if (giusto) lenta.riprendi();
        return undefined;
      }
      if (codice === 196608) return partenza(corpo);
      return rifiuta('08P01', 'unsupported frontend protocol');
    }

    function leggi() {
      while (!fermo) {
        if (fase === 'avvio') {
          if (buffer.length < 8) return;
          const lunghezza = buffer.readInt32BE(0);
          if (buffer.length < lunghezza) return;
          const corpo = buffer.subarray(4, lunghezza);
          buffer = buffer.subarray(lunghezza);
          senzaTipo(corpo);
        } else {
          if (buffer.length < 5) return;
          const lunghezza = buffer.readInt32BE(1);
          if (buffer.length < 1 + lunghezza) return;
          const tipo = String.fromCharCode(buffer[0]);
          const corpo = buffer.subarray(5, 1 + lunghezza);
          buffer = buffer.subarray(1 + lunghezza);
          if (fase === 'accesso') accesso(tipo, corpo);
          else comando(tipo, corpo);
        }
      }
    }

    function ricevi(dati) {
      buffer = Buffer.concat([buffer, dati]);
      leggi();
    }

    s.on('data', ricevi);
  });

  await new Promise((risolvi) => server.listen(0, '127.0.0.1', risolvi));
  const porta = server.address().port;
  let chiamate = 0;
  return {
    porta,
    registro,
    /** La connessione per il client: va sempre qui, qualunque indirizzo sia scritto nelle credenziali. */
    connetti: () => {
      chiamate += 1;
      return net.connect({ host: '127.0.0.1', port: porta });
    },
    chiamate: () => chiamate,
    massimoInsieme: () => massimo,
    aperte: () => aperte,
    chiudi: () => new Promise((risolvi) => {
      for (const s of socket) s.destroy();
      server.close(() => risolvi());
    }),
  };
}
