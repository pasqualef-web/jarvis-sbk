// Un server IMAP finto su 127.0.0.1, senza TLS (la connessione si passa con `connetti`), con una casella inventata:
// la posta in arrivo con un testo che non deve mai uscire, e la posta inviata con messaggi di ogni forma (quoted-printable,
// multipart, solo HTML, allegati, inoltri). Lo usano le prove dei messaggi inviati (`mieiMessaggiPosta`) e di
// `stile campioni`. Persone, aziende e caselle sono INVENTATE: nessuna prova esce da questo computer.

import net from 'node:net';
export const ADESSO = new Date('2026-03-12T10:00:00Z');
export const UTENTE = 'anna.verdi@studio.example';
export const PASSWORD = 'password-per-le-app-di-prova';
const MESI = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const fa = (giorni) => new Date(ADESSO.getTime() - giorni * 86400000).toISOString();
export const IO = ['Anna Verdi', UTENTE];
export const GIULIA = ['Giulia Conti', 'giulia.conti@globex.example'];
export const MARCO = ['Marco Ferri', 'marco.ferri@globex.example'];
const PAOLO = ['Paolo Riva', 'paolo.riva@initech.example'];
const TOM = ['Tom Baker', 'tom.baker@acme.example'];
// testi che non devono mai arrivare nel risultato: la posta in arrivo, le citazioni, gli allegati, le firme
export const VIETATI = ['SEGRETO-IN-ARRIVO', 'TESTO-CITATO', 'SEGRETO-CITATO-HTML', 'SEGRETO-ALLEGATO', 'SEGRETO-FIRMA', 'SEGRETO-INOLTRATO', 'SEGRETO-A-ME-STESSA', 'color:red'];

// ----- i messaggi della casella ---------------------------------------------------------------------------------

const latin1 = (testo) => Buffer.from(testo, 'latin1');
const b64aCapo = (testo) => Buffer.from(testo, 'utf8').toString('base64').replace(/.{1,76}/g, '$&\r\n');

/** Il testo in quoted-printable ISO-8859-1, con una parte citata dopo «Il giorno … ha scritto:». */
const QP = latin1([
  'Ciao Giulia,',
  'per me va benissimo: ci sentiamo luned=EC alle=',
  ' 10. Il documento =E8 qui https://docs.example/d/123?x=3D1 e se serve scrivi a marco.ferri@globex.example.',
  'Un abbraccio,',
  'Anna',
  '',
  'Il giorno mar 10 mar 2026 alle ore 09:12 Giulia Conti <giulia.conti@globex.example>',
  'ha scritto:',
  '> Ciao Anna, ti va bene luned=EC?',
  '> TESTO-CITATO',
  '',
].join('\r\n'));

const HTML = Buffer.from('<html><head><style>p{color:red}</style><title>x</title></head><body>\r\n<p>Buongiorno Paolo,</p>\r\n' +
  '<p>la proposta &egrave; pronta &amp; firmata: la trovi <a href="https://drive.example/p">qui</a>.<br>A presto</p>' +
  '<div class="gmail_quote"><div>Il giorno lun 9 mar 2026 Paolo Riva ha scritto:</div><blockquote>SEGRETO-CITATO-HTML<blockquote>altro</blockquote></blockquote></div></body></html>', 'utf8');

const STRUTTURA_QP = '("TEXT" "PLAIN" ("CHARSET" "ISO-8859-1") NIL NIL "QUOTED-PRINTABLE" 400 10 NIL NIL NIL NIL)';
const STRUTTURA_ALTERNATIVA = '(("TEXT" "PLAIN" ("CHARSET" "UTF-8" "FORMAT" "flowed") NIL NIL "BASE64" 120 2 NIL NIL NIL NIL)' +
  '("TEXT" "HTML" ("CHARSET" "UTF-8") NIL NIL "BASE64" 300 4 NIL NIL NIL NIL) "ALTERNATIVE" ("BOUNDARY" "b1") NIL NIL NIL)';
const STRUTTURA_HTML = '("TEXT" "HTML" ("CHARSET" "utf-8") NIL NIL "8BIT" 400 5 NIL NIL NIL NIL)';
// prima un allegato di testo (da saltare), poi il testo vero, poi un PDF allegato; il tutto dentro un mixed
const STRUTTURA_MISTA = '(("TEXT" "PLAIN" ("CHARSET" "UTF-8" "NAME" "appunti.txt") NIL NIL "7BIT" 30 1 NIL ("ATTACHMENT" ("FILENAME" "appunti.txt")) NIL NIL)' +
  '(("TEXT" "PLAIN" ("CHARSET" "UTF-8") NIL NIL "7BIT" 40 1 NIL NIL NIL NIL)("TEXT" "HTML" ("CHARSET" "UTF-8") NIL NIL "7BIT" 80 1 NIL NIL NIL NIL) "ALTERNATIVE" ("BOUNDARY" "b3") NIL NIL NIL)' +
  '("APPLICATION" "PDF" ("NAME" "proposta.pdf") NIL NIL "BASE64" 1000 NIL ("ATTACHMENT" ("FILENAME" "proposta.pdf")) NIL NIL) "MIXED" ("BOUNDARY" "b2") NIL NIL NIL)';
// un messaggio inoltrato dentro un altro (message/rfc822): il suo testo non è della persona
const STRUTTURA_INOLTRO = '(("TEXT" "PLAIN" ("CHARSET" "UTF-8") NIL NIL "7BIT" 40 1 NIL NIL NIL NIL)' +
  '("MESSAGE" "RFC822" NIL NIL NIL "7BIT" 500 ("Mon, 9 Mar 2026 10:00:00 +0000" "Vecchio" NIL NIL NIL NIL NIL NIL NIL NIL) ("TEXT" "PLAIN" ("CHARSET" "UTF-8") NIL NIL "7BIT" 30 1 NIL NIL NIL NIL) 12 NIL NIL NIL NIL) "MIXED" ("BOUNDARY" "b4") NIL NIL NIL)';

export function caselle() {
  return {
    INBOX: [
      { uid: 5, interna: fa(1), oggetto: 'Domanda', da: [GIULIA], a: [IO], struttura: '("TEXT" "PLAIN" ("CHARSET" "UTF-8") NIL NIL "7BIT" 20 1 NIL NIL NIL NIL)', parti: { 1: Buffer.from('SEGRETO-IN-ARRIVO') } },
    ],
    Sent: [
      { uid: 30, interna: fa(40), oggetto: 'Troppo vecchio', da: [IO], a: [GIULIA], struttura: STRUTTURA_QP, parti: { 1: QP } },
      { uid: 31, interna: fa(4), oggetto: 'La proposta', da: [IO], a: [GIULIA], cc: [TOM, IO], struttura: STRUTTURA_MISTA,
        parti: { 1: Buffer.from('SEGRETO-ALLEGATO'), '2.1': Buffer.from('Ecco il file, dimmi se va.\r\n'), '2.2': Buffer.from('<p>SEGRETO-ALLEGATO</p>'), 3: Buffer.from('SEGRETO-ALLEGATO') } },
      { uid: 32, interna: fa(3), oggetto: 'Re: Proposta Initech', da: [IO], a: [PAOLO], struttura: STRUTTURA_HTML, parti: { 1: HTML } },
      { uid: 33, interna: fa(2.5), oggetto: 'Promemoria', da: [IO], a: [IO], struttura: '("TEXT" "PLAIN" ("CHARSET" "UTF-8") NIL NIL "7BIT" 20 1 NIL NIL NIL NIL)', parti: { 1: Buffer.from('SEGRETO-A-ME-STESSA') } },
      { uid: 34, interna: fa(2), oggetto: '=?UTF-8?Q?Re:_Perch=C3=A9_no?=', da: [IO], a: [MARCO], struttura: STRUTTURA_ALTERNATIVA,
        parti: { 1: Buffer.from(b64aCapo('Grazie Marco!\r\nPerfetto così, procedo io.\r\n\r\n-- \r\nAnna Verdi SEGRETO-FIRMA\r\nStudio Esempio\r\n')), 2: Buffer.from(b64aCapo('<p>Grazie Marco!</p>')) } },
      { uid: 35, interna: fa(1.5), oggetto: 'I: Vecchio', da: [IO], a: [GIULIA], struttura: STRUTTURA_INOLTRO,
        parti: { 1: Buffer.from('---------- Forwarded message ---------\r\nDa: Paolo Riva\r\nSEGRETO-INOLTRATO\r\n'), 2: Buffer.from('SEGRETO-INOLTRATO') } },
      { uid: 36, interna: fa(1), oggetto: 'Re: Lunedì', da: [IO], a: [GIULIA], struttura: STRUTTURA_QP, parti: { 1: QP } },
    ],
  };
}

export const CARTELLE = [{ nome: 'INBOX' }, { nome: 'Sent', segni: '\\HasNoChildren \\Sent' }, { nome: 'Archivio' }];

// ----- il server IMAP finto ---------------------------------------------------------------------------------------

function stringaImap(v) {
  if (v === null || v === undefined) return 'NIL';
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
  return `(NIL ${stringaImap(m.oggetto ?? null)} ${da} ${da} ${da} ${indirizziImap(m.a)} ${indirizziImap(m.cc)} NIL NIL ${stringaImap(`<m-${m.uid}@studio.example>`)})`;
}

/** Il primo argomento fra virgolette o atomo, per EXAMINE e LOGIN. */
function argomentiDi(testo) {
  const pezzi = [];
  for (const m of testo.matchAll(/"((?:[^"\\]|\\.)*)"|(\S+)/g)) pezzi.push(m[1] !== undefined ? m[1].replace(/\\(.)/g, '$1') : m[2]);
  return pezzi;
}

/**
 * Un server IMAP finto: saluto, CAPABILITY, LOGIN, LIST, EXAMINE, UID SEARCH, UID FETCH (busta, data e struttura,
 * oppure il pezzo di testo di una parte) e LOGOUT. Tiene le righe di comando ricevute (`righe`) e, per ognuna, il
 * verbo (`comandi`) e la cartella aperta.
 */
export async function serverImap(t, { cartelle = CARTELLE, casella = caselle() } = {}) {
  const comandi = [];
  const righe = [];
  const aperte = [];
  const server = net.createServer((s) => {
    s.on('error', () => {});
    s.write('* OK [CAPABILITY IMAP4rev1] Server finto pronto\r\n');
    let buffer = '';
    let aperta = null;
    s.on('data', (d) => {
      buffer += d.toString('latin1');
      for (;;) {
        const i = buffer.indexOf('\r\n');
        if (i < 0) return;
        const linea = buffer.slice(0, i);
        buffer = buffer.slice(i + 2);
        righe.push(linea);
        const [etichetta, verbo0 = '', ...resto] = linea.split(' ');
        let verbo = verbo0.toUpperCase();
        let dopo = resto.join(' ');
        if (verbo === 'UID') {
          verbo = `UID ${String(resto[0]).toUpperCase()}`;
          dopo = resto.slice(1).join(' ');
        }
        comandi.push(verbo);
        const ok = (codice = '') => s.write(`${etichetta} OK ${codice}fatto\r\n`);
        if (verbo === 'CAPABILITY') {
          s.write('* CAPABILITY IMAP4rev1 AUTH=PLAIN\r\n');
          ok();
        } else if (verbo === 'LOGIN') {
          const [chi, parola] = argomentiDi(dopo);
          if (chi === UTENTE && parola === PASSWORD) ok();
          else s.write(`${etichetta} NO [AUTHENTICATIONFAILED] Invalid credentials\r\n`);
        } else if (verbo === 'LIST') {
          for (const c of cartelle) s.write(`* LIST (${c.segni ?? '\\HasNoChildren'}) "/" ${stringaImap(c.nome)}\r\n`);
          ok();
        } else if (verbo === 'EXAMINE' || verbo === 'SELECT') {
          aperta = argomentiDi(dopo)[0];
          aperte.push(`${verbo} ${aperta}`);
          s.write(`* ${(casella[aperta] ?? []).length} EXISTS\r\n* OK [UIDVALIDITY 7] UID validi\r\n`);
          ok(verbo === 'EXAMINE' ? '[READ-ONLY] ' : '[READ-WRITE] ');
        } else if (verbo === 'UID SEARCH') {
          const [g, mese, a] = argomentiDi(dopo)[1].split('-');
          const dal = Date.UTC(Number(a), MESI.indexOf(mese), Number(g)) - 86400000;
          const uid = (casella[aperta] ?? []).filter((m) => Date.parse(m.interna) >= dal).map((m) => m.uid);
          s.write(`* SEARCH${uid.map((u) => ` ${u}`).join('')}\r\n`);
          ok();
        } else if (verbo === 'UID FETCH') {
          const [insieme] = dopo.split(' ');
          const voluti = new Set();
          for (const pezzo of insieme.split(',')) {
            const [da, a] = pezzo.split(':').map(Number);
            for (let u = da; u <= (a ?? da); u += 1) voluti.add(u);
          }
          const sezione = /BODY\.PEEK\[([\d.]+)\]<0\.(\d+)>/.exec(dopo);
          (casella[aperta] ?? []).forEach((m, n) => {
            if (!voluti.has(m.uid)) return;
            if (sezione) {
              const corpo = (m.parti[sezione[1]] ?? Buffer.alloc(0)).subarray(0, Number(sezione[2]));
              s.write(Buffer.concat([Buffer.from(`* ${n + 1} FETCH (UID ${m.uid} BODY[${sezione[1]}]<0> {${corpo.length}}\r\n`, 'latin1'), corpo, Buffer.from(' FLAGS (\\Seen))\r\n')]));
            } else {
              s.write(Buffer.from(`* ${n + 1} FETCH (UID ${m.uid} ENVELOPE ${bustaImap(m)} INTERNALDATE "${dataInterna(m.interna)}" BODYSTRUCTURE ${m.struttura})\r\n`, 'utf8'));
            }
          });
          ok();
        } else if (verbo === 'LOGOUT') {
          s.write(`* BYE a presto\r\n${etichetta} OK fatto\r\n`);
          s.end();
        } else {
          s.write(`${etichetta} BAD comando che non conosco\r\n`);
        }
      }
    });
  });
  await new Promise((risolvi) => server.listen(0, '127.0.0.1', risolvi));
  const porta = server.address().port;
  t.after(() => new Promise((risolvi) => server.close(risolvi)));
  let connessioni = 0;
  const connetti = () => {
    connessioni += 1;
    return net.connect({ host: '127.0.0.1', port: porta });
  };
  return { comandi, righe, aperte, connetti, connessioni: () => connessioni };
}
