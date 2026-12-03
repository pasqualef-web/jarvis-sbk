// Prove della posta collegata via IMAP con una password per le app: si legge solo la «busta» dei messaggi (chi, a chi,
// quando, oggetto), le cartelle si aprono in sola lettura e i comandi che cambiano la casella non partono mai.
//
// Persone, aziende e caselle sono INVENTATE. Il «server della posta» è un piccolo server IMAP finto su 127.0.0.1,
// senza TLS (la connessione si passa con `connetti`): nessuna prova esce da questo computer. Il DNS è finto
// (`risolvi`): un nome «su internet» non si raggiunge mai davvero.

import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import tls from 'node:tls';
import { ClienteImap, COMANDI_PERMESSI, decodificaParole, fineRisposta, leggiPosta, LettoreImap, provaPosta } from '../lib/collega/posta.mjs';
import { ErroreJarvis } from '../lib/errori.mjs';
import { normalizzaStorico } from '../lib/sbk/ingresso.mjs';

const ADESSO = new Date('2026-03-12T10:00:00Z');
const UTENTE = 'anna.verdi@studio.example';
const PASSWORD = 'ab"cd\\ef-segreta-di-prova';
const MESI = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const fa = (giorni, ore = 0) => new Date(ADESSO.getTime() - giorni * 86400000 - ore * 3600000).toISOString();
const b64 = (testo) => Buffer.from(testo).toString('base64');
const IO = ['Anna Verdi', UTENTE];
const GIULIA = ['Giulia Conti', 'Giulia.Conti@globex.example'];
const MARCO = ['Marco Ferri', 'marco.ferri@globex.example'];

// ----- il server IMAP finto ----------------------------------------------------------------------------------

function stringaImap(v) {
  if (v === null || v === undefined) return 'NIL';
  if (typeof v === 'object' && 'letterale' in v) return `{${Buffer.byteLength(v.letterale)}}\r\n${v.letterale}`;
  return `"${String(v).replace(/[\\"]/g, (c) => `\\${c}`)}"`;
}

function indirizziImap(lista) {
  if (!lista?.length) return 'NIL';
  return `(${lista.map(([nome, email]) => `(${stringaImap(nome || null)} NIL ${stringaImap(email.split('@')[0])} ${stringaImap(email.split('@')[1])})`).join('')})`;
}

function dataInterna(iso) {
  const d = new Date(iso);
  const due = (n) => String(n).padStart(2, '0');
  return `${due(d.getUTCDate())}-${MESI[d.getUTCMonth()]}-${d.getUTCFullYear()} ${due(d.getUTCHours())}:${due(d.getUTCMinutes())}:${due(d.getUTCSeconds())} +0000`;
}

function bustaImap(m) {
  const da = indirizziImap(m.da);
  return `(${stringaImap(m.data ?? null)} ${stringaImap(m.oggetto ?? null)} ${da} ${da} ${da} ${indirizziImap(m.a)} ${indirizziImap(m.cc)} NIL ${stringaImap(m.inRisposta ?? null)} ${stringaImap(m.id ?? null)})`;
}

/** Divide una riga di comando in pezzi: stringhe fra virgolette (senza le barre) e atomi. */
function pezziDi(testo) {
  const pezzi = [];
  let i = 0;
  while (i < testo.length) {
    if (testo[i] === ' ') {
      i += 1;
    } else if (testo[i] === '"') {
      let s = '';
      i += 1;
      while (i < testo.length && testo[i] !== '"') {
        if (testo[i] === '\\') i += 1;
        s += testo[i];
        i += 1;
      }
      i += 1;
      pezzi.push(s);
    } else {
      let j = i;
      while (j < testo.length && testo[j] !== ' ') j += 1;
      pezzi.push(testo.slice(i, j));
      i = j;
    }
  }
  return pezzi;
}

/**
 * Un server IMAP finto, quanto basta: saluto, CAPABILITY, LOGIN (anche con i letterali), LIST, EXAMINE, UID SEARCH,
 * UID FETCH con ENVELOPE e LOGOUT. Tiene l'elenco dei comandi ricevuti (`comandi`) e le righe di FETCH (`fetch`).
 */
async function serverImap(t, { gmail = true, cartelle, caselle, utente = UTENTE, password = PASSWORD, separatore = '/', muto = false } = {}) {
  const comandi = [];
  const fetch = [];
  const server = net.createServer((s) => {
    s.on('error', () => {});
    if (muto) return;
    s.write('* OK [CAPABILITY IMAP4rev1 LITERAL+ AUTH=PLAIN] Server finto pronto\r\n');
    let buffer = Buffer.alloc(0);
    // il letterale che si sta aspettando (quanti byte) e la riga del comando fin qui
    let mancano = null;
    let rigaFinQui = '';
    let pezzi = [];
    let aperta = null;
    const esegui = ([etichetta, verbo0 = '', ...resto], riga) => {
      let verbo = verbo0.toUpperCase();
      let argomenti = resto;
      if (verbo === 'UID') {
        verbo = `UID ${String(resto[0]).toUpperCase()}`;
        argomenti = resto.slice(1);
      }
      comandi.push(verbo);
      const ok = (codice = '') => s.write(`${etichetta} OK ${codice}fatto\r\n`);
      if (verbo === 'CAPABILITY') {
        s.write(`* CAPABILITY IMAP4rev1 ${gmail ? 'X-GM-EXT-1 ' : ''}AUTH=PLAIN\r\n`);
        ok();
      } else if (verbo === 'LOGIN') {
        if (argomenti[0] === utente && argomenti[1] === password) ok('[CAPABILITY IMAP4rev1] ');
        else s.write(`${etichetta} NO [AUTHENTICATIONFAILED] Invalid credentials (Failure)\r\n`);
      } else if (verbo === 'LIST') {
        for (const c of cartelle) s.write(`* LIST (${c.segni ?? '\\HasNoChildren'}) "${separatore}" ${stringaImap(c.nome)}\r\n`);
        ok();
      } else if (verbo === 'EXAMINE') {
        aperta = caselle[argomenti[0]] ? argomenti[0] : null;
        if (!aperta) s.write(`${etichetta} NO cartella che non c'è\r\n`);
        else {
          s.write(`* FLAGS (\\Answered \\Flagged \\Deleted \\Seen \\Draft)\r\n* ${caselle[aperta].length} EXISTS\r\n* 0 RECENT\r\n* OK [UIDVALIDITY 7] UID validi\r\n`);
          ok('[READ-ONLY] ');
        }
      } else if (verbo === 'UID SEARCH') {
        const [g, mese, a] = String(argomenti[1]).split('-');
        const dal = Date.UTC(Number(a), MESI.indexOf(mese), Number(g)) - 86400000;
        const uid = caselle[aperta].filter((m) => Date.parse(m.interna) >= dal).map((m) => m.uid);
        s.write(`* SEARCH${uid.map((u) => ` ${u}`).join('')}\r\n`);
        ok();
      } else if (verbo === 'UID FETCH') {
        fetch.push(riga);
        const voluti = new Set();
        for (const pezzo of String(argomenti[0]).split(',')) {
          const [da, a] = pezzo.split(':').map(Number);
          for (let u = da; u <= (a ?? da); u += 1) voluti.add(u);
        }
        caselle[aperta].forEach((m, i) => {
          if (!voluti.has(m.uid)) return;
          const thread = gmail && riga.includes('X-GM-THRID') ? ` X-GM-THRID ${m.thrid ?? '1'}` : '';
          s.write(`* ${i + 1} FETCH (UID ${m.uid} ENVELOPE ${bustaImap(m)} INTERNALDATE "${dataInterna(m.interna)}"${thread} FLAGS (\\Seen))\r\n`);
        });
        ok();
      } else if (verbo === 'LOGOUT') {
        s.write(`* BYE a presto\r\n${etichetta} OK fatto\r\n`);
        s.end();
      } else {
        s.write(`${etichetta} BAD comando che non conosco\r\n`);
      }
    };
    s.on('data', (d) => {
      buffer = Buffer.concat([buffer, d]);
      for (;;) {
        if (mancano !== null) {
          if (buffer.length < mancano) return;
          pezzi.push(buffer.subarray(0, mancano).toString('utf8'));
          rigaFinQui += ' <letterale>';
          buffer = buffer.subarray(mancano);
          mancano = null;
          continue;
        }
        const i = buffer.indexOf('\r\n');
        if (i < 0) return;
        const linea = buffer.subarray(0, i).toString('utf8');
        buffer = buffer.subarray(i + 2);
        const m = /\{(\d+)\}$/.exec(linea);
        if (m) {
          pezzi.push(...pezziDi(linea.slice(0, m.index)));
          rigaFinQui += linea.slice(0, m.index);
          mancano = Number(m[1]);
          s.write('+ avanti\r\n');
          continue;
        }
        pezzi.push(...pezziDi(linea));
        const riga = rigaFinQui + linea;
        const tutti = pezzi;
        pezzi = [];
        rigaFinQui = '';
        esegui(tutti, riga);
      }
    });
  });
  await new Promise((risolvi) => server.listen(0, '127.0.0.1', risolvi));
  const porta = server.address().port;
  t.after(() => new Promise((risolvi) => server.close(risolvi)));
  const connetti = () => net.connect({ host: '127.0.0.1', port: porta });
  return { porta, comandi, fetch, connetti };
}

const CARTELLE_GMAIL = [
  { nome: 'INBOX' },
  { nome: '[Gmail]', segni: '\\HasChildren \\Noselect' },
  { nome: '[Gmail]/Posta inviata', segni: '\\HasNoChildren \\Sent' },
  { nome: '[Gmail]/Tutti i messaggi', segni: '\\HasNoChildren \\All' },
];

function caselleGmail() {
  return {
    INBOX: [
      { uid: 11, interna: fa(3), oggetto: `=?UTF-8?B?${b64('La proposta è pronta')}?=`, da: [GIULIA], a: [IO], cc: [MARCO], id: '<proposta-1@globex.example>', thrid: '1278455344230334865' },
      { uid: 12, interna: fa(5), oggetto: { letterale: 'Preventivo "Q2" (rev. 2) {3}' }, da: [['=?iso-8859-1?Q?Jos=E9_Garc=EDa?=', 'jose.garcia@initech.example']], a: [IO], id: '<prev-2@initech.example>', thrid: '1278455344230334866' },
      { uid: 13, interna: fa(2, 5), oggetto: 'Scritto da me', da: [IO], a: [GIULIA], id: '<mio-13@studio.example>' },
      { uid: 14, interna: fa(60), oggetto: 'Troppo vecchio', da: [GIULIA], a: [IO], id: '<vecchio@globex.example>' },
      {
        uid: 15, interna: fa(1),
        oggetto: `=?UTF-8?B?${Buffer.from([0x43, 0x69, 0x74, 0x74, 0xc3]).toString('base64')}?= =?UTF-8?B?${Buffer.concat([Buffer.from([0xa0]), Buffer.from(' nuova')]).toString('base64')}?=`,
        da: [['=?utf-8?Q?Chiara_Fontana?=', 'chiara.fontana@mail.example']], a: [IO],
      },
      { uid: 16, interna: fa(2, 1), oggetto: null, da: [['', 'notifiche@servizio.example']], a: [IO], cc: [IO], id: '<n-16@servizio.example>' },
      { uid: 17, interna: fa(4, 2), oggetto: 'Dal mio altro indirizzo', da: [['Anna', 'anna@personale.example']], a: [IO], id: '<alias-17@personale.example>' },
    ],
    '[Gmail]/Posta inviata': [
      { uid: 21, interna: fa(2), oggetto: 'Re: La proposta è pronta', da: [IO], a: [GIULIA], cc: [['Tom Baker', 'tom.baker@acme.example']], id: '<risposta-21@studio.example>', inRisposta: '<proposta-1@globex.example>', thrid: '1278455344230334865' },
      { uid: 22, interna: fa(2, 3), oggetto: 'Promemoria per me', da: [IO], a: [IO], id: '<me-22@studio.example>' },
      { uid: 23, interna: fa(4), oggetto: 'Proposta per Initech', da: [['Anna', 'anna@personale.example']], a: [['Paolo Riva', 'paolo.riva@initech.example']], id: '<p-23@personale.example>' },
    ],
    '[Gmail]/Tutti i messaggi': [],
  };
}

// ----- le prove ------------------------------------------------------------------------------------------------

test('il lettore IMAP: NIL, stringhe con le barre, letterali, liste annidate, atomi con le quadre', () => {
  const v = new LettoreImap(Buffer.from('(NIL "a \\"b\\" \\\\ c" {5}\r\nhe)lo (x (y "z")) ATOM BODY[HEADER.FIELDS (DATE)] \\Sent)')).valore();
  assert.equal(v[0], null);
  assert.equal(v[1].toString(), 'a "b" \\ c');
  assert.equal(v[2].toString(), 'he)lo');
  assert.deepEqual([v[3][0], v[3][1][0], v[3][1][1].toString()], ['x', 'y', 'z']);
  assert.deepEqual(v.slice(4), ['ATOM', 'BODY[HEADER.FIELDS (DATE)]', '\\Sent']);
  assert.throws(() => new LettoreImap(Buffer.from('("non chiusa')).valore(), ErroreJarvis);
  assert.throws(() => new LettoreImap(Buffer.from('{9}\r\ncorto')).valore(), ErroreJarvis);
  // una risposta è finita solo quando è arrivato anche il letterale
  assert.equal(fineRisposta(Buffer.from('* 1 FETCH (X {3}\r\nab')), -1);
  assert.equal(fineRisposta(Buffer.from('* 1 FETCH (X {3}\r\nabc)\r\n* altra')), 24);
  assert.equal(fineRisposta(Buffer.from('* OK pronto')), -1);
});

test('le parole codificate degli oggetti e dei nomi tornano testo', (t) => {
  assert.equal(decodificaParole('=?UTF-8?B?Q2l0dMOg?='), 'Città');
  assert.equal(decodificaParole('Re: =?utf-8?Q?caff=C3=A8_lungo?= e altro'), 'Re: caffè lungo e altro');
  assert.equal(decodificaParole('=?iso-8859-1?Q?Jos=E9?= =?iso-8859-1?Q?_Garc=EDa?='), 'José García');
  // alcuni Node 22, 24 e 25 leggono windows-1252 come latin1 (0x80 resta un carattere di controllo, non «€»): è un
  // difetto di quel Node, corretto nella 26 (quella dell'installato). Con quei Node questa riga non si prova
  if (new TextDecoder('windows-1252').decode(Uint8Array.of(0x80)) === '€') assert.equal(decodificaParole('=?windows-1252?Q?=80uro?='), '€uro');
  else t.diagnostic(`questo Node (${process.version}) legge windows-1252 come latin1: la riga del «€» non si prova`);
  // una lettera a metà fra due parole codificate
  assert.equal(decodificaParole('=?UTF-8?B?Q2l0dMM=?= =?UTF-8?B?oA==?='), 'Città');
  assert.equal(decodificaParole('=?x-sconosciuto?Q?ciao?='), 'ciao');
  assert.equal(decodificaParole('niente da fare'), 'niente da fare');
  assert.equal(decodificaParole(null), '');
});

test('il client IMAP manda solo i comandi di lettura: STORE, SELECT, COPY, MOVE, EXPUNGE e simili non partono', async (t) => {
  assert.deepEqual([...COMANDI_PERMESSI], ['CAPABILITY', 'LOGIN', 'LIST', 'EXAMINE', 'UID SEARCH', 'UID FETCH', 'LOGOUT']);
  const finto = await serverImap(t, { cartelle: CARTELLE_GMAIL, caselle: caselleGmail() });
  const cliente = new ClienteImap(finto.connetti(), { tempoMs: 5000 });
  await cliente.attendiSaluto();
  const vietati = ['STORE', 'UID STORE', 'SELECT', 'APPEND', 'COPY', 'UID COPY', 'MOVE', 'UID MOVE', 'EXPUNGE', 'UID EXPUNGE', 'DELETE', 'RENAME', 'CREATE', 'SUBSCRIBE', 'AUTHENTICATE', 'STARTTLS', 'IDLE', 'ENABLE', 'NOOP', 'uid  store', ' select ', ''];
  for (const verbo of vietati) await assert.rejects(() => cliente.comando(verbo, ['1', '+FLAGS (\\Deleted)']), /non è permesso: qui la posta si legge soltanto/, verbo);
  // un argomento non può portare un secondo comando né un letterale nascosto
  await assert.rejects(() => cliente.comando('LIST', ['"" "*"\r\nJ9 DELETE INBOX']), /non è valido/);
  await assert.rejects(() => cliente.comando('EXAMINE', ['INBOX {5}']), /non è valido/);
  await assert.rejects(() => cliente.comando('LIST', [{ stringa: 'a\u0000b' }]), /non è valido/);
  assert.equal((await cliente.comando('CAPABILITY')).stato, 'OK');
  await cliente.esci();
  assert.deepEqual(finto.comandi, ['CAPABILITY', 'LOGOUT'], 'al server sono arrivati solo questi');
});

test('prova della posta: entra, conta le cartelle e i messaggi in arrivo, trova la posta inviata', async (t) => {
  const finto = await serverImap(t, { cartelle: CARTELLE_GMAIL, caselle: caselleGmail() });
  const esito = await provaPosta({ server: 'imap.gmail.com', utente: UTENTE, password: PASSWORD, connetti: finto.connetti });
  assert.deepEqual(esito, { ok: true, cartelle: 4, messaggi: 7, inviata: '[Gmail]/Posta inviata' });
  assert.deepEqual(finto.comandi, ['CAPABILITY', 'LOGIN', 'CAPABILITY', 'LIST', 'EXAMINE', 'LOGOUT']);
  assert.equal(JSON.stringify(esito).includes(PASSWORD), false);
});

test('lettura della posta: solo le buste, verso e persone giusti, il thread di Gmail; lo storico per SBK la prende tutta', async (t) => {
  const finto = await serverImap(t, { cartelle: CARTELLE_GMAIL, caselle: caselleGmail() });
  const passi = [];
  const { messaggi, persone } = await leggiPosta({ server: 'imap.gmail.com', utente: UTENTE, password: PASSWORD, settimane: 4, adesso: ADESSO, connetti: finto.connetti, avanzamento: (p) => passi.push(p) });
  const thread = (n) => BigInt(n).toString(16);
  assert.deepEqual(messaggi.map((m) => [m.verso, m.titolo, m.persone.map((p) => p.email), m.thread ?? null]), [
    ['ricevuto', 'Preventivo "Q2" (rev. 2) {3}', ['jose.garcia@initech.example'], thread('1278455344230334866')],
    ['inviato', 'Proposta per Initech', ['paolo.riva@initech.example'], thread('1')],
    ['ricevuto', 'La proposta è pronta', ['giulia.conti@globex.example', 'marco.ferri@globex.example'], thread('1278455344230334865')],
    ['ricevuto', '', ['notifiche@servizio.example'], thread('1')],
    ['inviato', 'Re: La proposta è pronta', ['giulia.conti@globex.example', 'tom.baker@acme.example'], thread('1278455344230334865')],
    ['ricevuto', 'Città nuova', ['chiara.fontana@mail.example'], thread('1')],
  ]);
  assert.deepEqual(messaggi[0], { id: '<prev-2@initech.example>', fonte: 'gmail', quando: fa(5), verso: 'ricevuto', persone: [{ nome: 'José García', email: 'jose.garcia@initech.example' }], titolo: 'Preventivo "Q2" (rev. 2) {3}', thread: thread('1278455344230334866') });
  assert.equal(messaggi[5].id, 'arrivo:7:15', 'senza Message-ID: cartella, validità e UID');
  assert.equal(messaggi[5].persone[0].nome, 'Chiara Fontana');
  assert.ok(persone.some((p) => p.email === 'giulia.conti@globex.example' && p.nome === 'Giulia Conti'));
  assert.equal(persone.some((p) => /anna/.test(p.email)), false, 'i propri indirizzi non sono fra le persone');

  // al server: solo letture, le cartelle aperte con EXAMINE, delle buste niente testo
  assert.ok(finto.comandi.every((c) => COMANDI_PERMESSI.includes(c)), finto.comandi.join(' '));
  assert.ok(finto.comandi.includes('EXAMINE') && !finto.comandi.includes('SELECT'));
  assert.ok(finto.fetch.every((r) => /UID FETCH [\d:,]+ \(UID ENVELOPE INTERNALDATE X-GM-THRID\)$/.test(r)), finto.fetch.join(' | '));
  assert.equal(passi.at(-1).fatti, passi.at(-1).totale);
  assert.deepEqual([...new Set(passi.map((p) => p.fase))], ['inviata', 'arrivo']);

  const tutto = JSON.stringify({ messaggi, persone });
  for (const vietato of [PASSWORD, 'Troppo vecchio', 'Scritto da me', 'Promemoria per me', 'Dal mio altro indirizzo']) assert.equal(tutto.includes(vietato), false, vietato);
  const esito = normalizzaStorico({ messaggi, persone }, ADESSO);
  assert.deepEqual([esito.tenute.messaggi, esito.tenute.persone, esito.scartate], [6, persone.length, 0]);
});

test('posta fuori da Gmail: la cartella inviata dal nome, il thread dalla catena delle risposte, la password come letterale', async (t) => {
  const password = 'pässwörd-segreta';
  const casella = {
    INBOX: [
      { uid: 1, interna: fa(6), oggetto: 'Inizio', da: [GIULIA], a: [IO], id: '<a@globex.example>' },
      { uid: 2, interna: fa(4), oggetto: 'Re: Inizio', da: [GIULIA], a: [IO], id: '<c@globex.example>', inRisposta: '<b@studio.example>' },
      { uid: 3, interna: fa(3), oggetto: 'Altro', da: [MARCO], a: [IO], id: '<d@globex.example>' },
    ],
    'INBOX.Posta inviata': [{ uid: 9, interna: fa(5), oggetto: 'Re: Inizio', da: [IO], a: [GIULIA], id: '<b@studio.example>', inRisposta: '<a@globex.example>' }],
    'INBOX.Cestino': [],
  };
  const finto = await serverImap(t, { gmail: false, separatore: '.', password, cartelle: [{ nome: 'INBOX' }, { nome: 'INBOX.Posta inviata' }, { nome: 'INBOX.Cestino' }], caselle: casella });
  assert.equal((await provaPosta({ server: 'mail.studio.example', utente: UTENTE, password, connetti: finto.connetti })).inviata, 'INBOX.Posta inviata');
  const { messaggi } = await leggiPosta({ server: 'mail.studio.example', utente: UTENTE, password, adesso: ADESSO, connetti: finto.connetti });
  assert.deepEqual(messaggi.map((m) => [m.titolo, m.verso]), [['Inizio', 'ricevuto'], ['Re: Inizio', 'inviato'], ['Re: Inizio', 'ricevuto'], ['Altro', 'ricevuto']]);
  const [a, b, c, d] = messaggi.map((m) => m.thread);
  assert.ok(a === b && b === c && a !== d, 'la stessa conversazione ha lo stesso thread');
  for (const filo of [a, d]) assert.match(filo, /^[A-Za-z0-9_.:@<>=+-]{1,200}$/);
  assert.ok(finto.fetch.every((r) => !r.includes('X-GM-THRID')), 'fuori da Gmail non si chiede il thread di Gmail');
  assert.equal(normalizzaStorico({ messaggi }, ADESSO).scartate, 0);
});

test('la password per le app di Google si scrive anche con gli spazi', async (t) => {
  const finto = await serverImap(t, { password: 'abcdefghijklmnop', cartelle: CARTELLE_GMAIL, caselle: caselleGmail() });
  assert.equal((await provaPosta({ server: 'imap.gmail.com', utente: UTENTE, password: 'abcd efgh ijkl mnop', connetti: finto.connetti })).ok, true);
});

test('gli errori della posta dicono cosa fare, senza mai utente e password dentro', async (t) => {
  const pulito = (re) => (e) => e instanceof ErroreJarvis && re.test(e.message) && !e.message.includes(PASSWORD) && !e.message.includes('segreta') && !e.message.includes(UTENTE);
  const finto = await serverImap(t, { cartelle: CARTELLE_GMAIL, caselle: caselleGmail() });

  // password sbagliata: serve quella per le app, e dove si crea
  await assert.rejects(() => provaPosta({ server: 'imap.gmail.com', utente: UTENTE, password: 'sbagliata-segreta', connetti: finto.connetti }), pulito(/password per le app[\s\S]*myaccount\.google\.com\/apppasswords/));

  // Microsoft: si dice subito, senza nemmeno collegarsi
  let collegamenti = 0;
  const spia = () => {
    collegamenti += 1;
    return finto.connetti();
  };
  for (const server of ['outlook.office365.com', 'imap-mail.outlook.com', 'IMAP.Hotmail.com']) {
    await assert.rejects(() => provaPosta({ server, utente: UTENTE, password: PASSWORD, connetti: spia }), pulito(/Microsoft[\s\S]*non è supportata/), server);
  }
  assert.equal(collegamenti, 0);

  // il server scritto male, la porta senza TLS, le credenziali mancanti
  await assert.rejects(() => provaPosta({ server: 'https://imap.gmail.com', utente: UTENTE, password: PASSWORD, connetti: spia }), pulito(/solo il nome del server/));
  await assert.rejects(() => provaPosta({ server: 'imap.gmail.com', porta: 143, utente: UTENTE, password: PASSWORD, connetti: spia }), pulito(/993/));
  await assert.rejects(() => provaPosta({ server: 'imap.gmail.com', utente: UTENTE, password: '', connetti: spia }), pulito(/password per le app/));
  await assert.rejects(() => leggiPosta({ server: 'imap.gmail.com', utente: UTENTE, password: PASSWORD, settimane: 0, connetti: spia }), pulito(/da 1 a 104/));
  assert.equal(collegamenti, 0);

  // un server che non risponde mai
  const muto = await serverImap(t, { muto: true, cartelle: [], caselle: {} });
  await assert.rejects(() => provaPosta({ server: 'imap.gmail.com', utente: UTENTE, password: PASSWORD, connetti: muto.connetti, tempoMs: 300 }), pulito(/non ha risposto in tempo/));

  // un server che non c'è
  const spento = net.createServer();
  await new Promise((risolvi) => spento.listen(0, '127.0.0.1', risolvi));
  const porta = spento.address().port;
  await new Promise((risolvi) => spento.close(risolvi));
  await assert.rejects(() => provaPosta({ server: 'imap.gmail.com', utente: UTENTE, password: PASSWORD, connetti: () => net.connect({ host: '127.0.0.1', port: porta }) }), pulito(/non risponde/));

  // un server su questo computer, con la connessione di base: si rifiuta prima ancora di collegarsi, e non riceve niente
  // (che la connessione di base sia TLS con la verifica del certificato lo prova «un nome che porta a internet»)
  const comandiPrima = finto.comandi.length;
  await assert.rejects(() => provaPosta({ server: '127.0.0.1', porta: finto.porta, utente: UTENTE, password: PASSWORD, tempoMs: 5000 }), pulito(/deve essere su internet/));
  assert.equal(finto.comandi.length, comandiPrima, 'al server su questo computer non è arrivato niente');
});

// ----- solo server su internet, solo la porta 993 --------------------------------------------------------------

const RETE_INTERNA = /deve essere su internet[\s\S]*rete interna/;
const SOLO_993 = /solo con IMAP con TLS, sulla porta 993/;
const pulita = (re) => (e) => e instanceof ErroreJarvis && re.test(e.message) && !e.message.includes(PASSWORD) && !e.message.includes('segreta') && !e.message.includes(UTENTE);

/** Una connessione che non deve partire: conta le volte che la si chiama. */
function connessioneVietata() {
  const spia = { volte: 0 };
  spia.connetti = () => {
    spia.volte += 1;
    throw new Error('non doveva collegarsi');
  };
  return spia;
}

/** Il DNS finto: dà sempre questi indirizzi e tiene le domande. */
function dnsFinto(...indirizzi) {
  const domande = [];
  return {
    domande,
    risolvi: async (nome) => {
      domande.push(nome);
      return indirizzi.map((address) => ({ address, family: net.isIP(address) }));
    },
  };
}

/** Sorveglia `tls.connect` (quello vero): le connessioni aperte e i tentativi di collegarsi a un indirizzo. */
function sorvegliaTls(t) {
  const vera = tls.connect;
  const sorveglianza = { aperte: 0, tentativi: [] };
  t.mock.method(tls, 'connect', (...argomenti) => {
    sorveglianza.aperte += 1;
    const socket = vera.apply(tls, argomenti);
    socket.on('connectionAttempt', (ip, porta) => sorveglianza.tentativi.push(`${ip}:${porta}`));
    return socket;
  });
  return sorveglianza;
}

test('la posta non si collega a questo computer né alla rete interna: gli IP si rifiutano prima di collegarsi', async (t) => {
  const vietata = connessioneVietata();
  const casi = [
    ['127.0.0.1', 22], ['10.0.0.5', 445], ['192.168.1.1', 993], ['169.254.169.254', 993], ['172.16.0.1', 993], ['100.64.0.1', 993],
    ['0.0.0.0', 993], ['127.1', 993], ['0x7f.0.0.1', 993], ['192.0.2.10', 993], ['224.0.0.1', 993],
  ];
  for (const [server, porta] of casi) {
    await assert.rejects(() => provaPosta({ server, porta, utente: UTENTE, password: PASSWORD, connetti: vietata.connetti }), pulita(RETE_INTERNA), `${server}:${porta}`);
    await assert.rejects(() => leggiPosta({ server, porta, utente: UTENTE, password: PASSWORD, adesso: ADESSO, connetti: vietata.connetti }), pulita(RETE_INTERNA), `${server}:${porta}`);
  }
  assert.equal(vietata.volte, 0, 'connetti non è mai stato chiamato');

  // anche con la connessione di base: nessuna connessione aperta, nessuna domanda al DNS
  const sorveglianza = sorvegliaTls(t);
  const dns = dnsFinto('203.0.114.10');
  await assert.rejects(() => provaPosta({ server: '192.168.1.1', utente: UTENTE, password: PASSWORD, risolvi: dns.risolvi }), pulita(RETE_INTERNA));
  assert.deepEqual([sorveglianza.aperte, dns.domande.length], [0, 0]);
});

test('la posta si legge solo sulla porta 993; un IP di internet sulla 993 passa', async (t) => {
  const vietata = connessioneVietata();
  for (const porta of [143, 995, 465, 587, 1993, 22, 0, 65536, '993', 993.5, null]) {
    await assert.rejects(() => provaPosta({ server: 'imap.gmail.com', porta, utente: UTENTE, password: PASSWORD, connetti: vietata.connetti }), pulita(SOLO_993), String(porta));
  }
  assert.equal(vietata.volte, 0);

  const finto = await serverImap(t, { cartelle: CARTELLE_GMAIL, caselle: caselleGmail() });
  const chiamate = [];
  const connetti = (opzioni) => {
    chiamate.push({ host: opzioni.host, port: opzioni.port, servername: opzioni.servername });
    return finto.connetti();
  };
  assert.equal((await provaPosta({ server: '8.8.8.8', utente: UTENTE, password: PASSWORD, connetti })).ok, true);
  assert.deepEqual(chiamate, [{ host: '8.8.8.8', port: 993, servername: undefined }]);
});

test('un nome che porta alla rete interna si rifiuta senza collegarsi; il nome si risolve una volta sola', async (t) => {
  const sorveglianza = sorvegliaTls(t);
  for (const indirizzi of [['10.0.0.5'], ['127.0.0.1'], ['::1'], ['203.0.114.10', '192.168.1.1'], ['::ffff:169.254.169.254'], ['fd00::5']]) {
    const dns = dnsFinto(...indirizzi);
    await assert.rejects(() => provaPosta({ server: 'imap.finto.example', utente: UTENTE, password: PASSWORD, risolvi: dns.risolvi, tempoMs: 5000 }), pulita(RETE_INTERNA), indirizzi.join(' '));
    assert.deepEqual(dns.domande, ['imap.finto.example'], 'una domanda sola al DNS');
  }
  assert.deepEqual(sorveglianza.tentativi, [], 'nessun tentativo di collegarsi a un indirizzo');

  // un nome che non c'è: l'errore di oggi
  const sparito = async () => {
    throw Object.assign(new Error('getaddrinfo ENOTFOUND'), { code: 'ENOTFOUND' });
  };
  await assert.rejects(() => leggiPosta({ server: 'imap.finto.example', utente: UTENTE, password: PASSWORD, adesso: ADESSO, risolvi: sparito, tempoMs: 5000 }), pulita(/Non trovo il server della posta/));
  assert.deepEqual(sorveglianza.tentativi, []);
});

test('un nome che porta a internet: la connessione è TLS con il certificato verificato, e va proprio all\'indirizzo controllato', async (t) => {
  // il server IMAP finto è su 127.0.0.1 e senza TLS. La connessione di base è quella vera (tls.connect); qui la si
  // porta sul server finto senza toccare la lookup di posta.mjs: la si chiama, si tiene cosa dà, e poi si va su 127.0.0.1
  const finto = await serverImap(t, { cartelle: CARTELLE_GMAIL, caselle: caselleGmail() });
  const vera = tls.connect;
  const visto = { opzioni: [], date: [], tentativi: [] };
  t.mock.method(tls, 'connect', (opzioni) => {
    visto.opzioni.push(opzioni);
    const lookup = (host, o, richiama) => opzioni.lookup(host, o, (errore, indirizzi, famiglia) => {
      visto.date.push(errore ? errore.code : o.all ? indirizzi : [{ address: indirizzi, family: famiglia }]);
      if (errore) richiama(errore);
      else if (o.all) richiama(null, [{ address: '127.0.0.1', family: 4 }]);
      else richiama(null, '127.0.0.1', 4);
    });
    const socket = vera.call(tls, { ...opzioni, port: finto.porta, lookup });
    socket.on('connectionAttempt', (ip, porta) => visto.tentativi.push(`${ip}:${porta === finto.porta ? 'server finto' : porta}`));
    return socket;
  });
  const dns = dnsFinto('203.0.114.10', '2001:db9::10');
  const comandiPrima = finto.comandi.length;
  await assert.rejects(() => provaPosta({ server: 'imap.finto.example', utente: UTENTE, password: PASSWORD, risolvi: dns.risolvi, tempoMs: 5000 }), pulita(/collegamento sicuro \(TLS\)/));

  assert.equal(visto.opzioni.length, 1);
  const [o] = visto.opzioni;
  assert.deepEqual([o.host, o.port, o.servername, o.rejectUnauthorized, o.minVersion, typeof o.lookup], ['imap.finto.example', 993, 'imap.finto.example', true, 'TLSv1.2', 'function']);
  assert.deepEqual(dns.domande, ['imap.finto.example'], 'il nome si è risolto una volta sola');
  assert.deepEqual(visto.date, [[{ address: '203.0.114.10', family: 4 }, { address: '2001:db9::10', family: 6 }]], 'la connessione ha avuto proprio gli indirizzi controllati');
  assert.deepEqual(visto.tentativi, ['127.0.0.1:server finto']);
  assert.equal(finto.comandi.slice(comandiPrima).includes('LOGIN'), false, 'le credenziali non sono partite verso il server senza TLS');
});
