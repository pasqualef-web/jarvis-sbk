// Prove delle fonti «dirette» (Slack, posta, calendario) collegate dal pannello: la prova del collegamento salva le
// credenziali in un file solo, lo stato per la pagina non ha mai un segreto, il lettore porta quello che legge nel
// registro per SBK e, per il calendario in modalità vero, le riunioni vicine nel pannello.
//
// Persone, aziende, caselle e calendari sono INVENTATI. Slack e il calendario sono `fetch` finti (nessuna richiesta
// esce), la posta è un piccolo server IMAP finto su 127.0.0.1 come nelle prove della posta.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { usaCassaforte } from '../lib/cassaforte.mjs';
import { apriDati } from '../lib/dati.mjs';
import { ErroreJarvis } from '../lib/errori.mjs';
import { capito, creaLettoreDiretto, DIRETTE, ioDalleDirette, provaDiretta, scollegaDiretta, statoDirette } from '../lib/collega/dirette.mjs';
import { COMANDI_PERMESSI } from '../lib/collega/posta.mjs';
import { SERVIZI } from '../lib/collega/servizi.mjs';
import { PERMESSI_SLACK } from '../lib/collega/slack.mjs';
import { leggiRegistro } from '../lib/sbk/ingresso.mjs';
import { cartellaTemporanea, configDiProva } from './aiuti.mjs';

// qui si prova la logica delle fonti, con il file in chiaro come su Mac e Linux: la cifratura delle credenziali (DPAPI
// su Windows) ha le sue prove in prove/cassaforte.test.mjs
usaCassaforte(null);

const ADESSO = new Date('2026-03-12T10:00:00Z');
const GIORNO = 86400000;
const orologio = () => new Date(ADESSO);
const fa = (giorni) => new Date(ADESSO.getTime() - giorni * GIORNO).toISOString();
const ts = (giorni) => ((ADESSO.getTime() - giorni * GIORNO) / 1000).toFixed(6);

const TOKEN = 'xoxp-1111111111-2222222222-3333333333-chiavefintadiprova0123456789';
const UTENTE = 'anna.verdi@studio.example';
const PASSWORD = 'password-per-le-app-di-prova';
const PEZZO_CAL = 'segreto-calendario-a1b2c3d4';
const INDIRIZZO = `https://calendario.example/privato/${PEZZO_CAL}/basic.ics`;
const SEGRETO = 'TESTO-CHE-NON-DEVE-USCIRE';
const SEGRETI = [TOKEN, PASSWORD, PEZZO_CAL, INDIRIZZO];

const IO = ['Anna Verdi', UTENTE];
const GIULIA = ['Giulia Conti', 'giulia.conti@globex.example'];
const MARCO = ['Marco Ferri', 'marco.ferri@globex.example'];
const PAOLO = ['Paolo Riva', 'paolo.riva@initech.example'];

function prepara(t, extra = {}) {
  const cartella = cartellaTemporanea(t, 'jarvis-dirette-');
  const config = { ...configDiProva(cartella), ...extra };
  const dati = apriDati(config.cartellaDati, { orologio });
  return { config, dati, cartellaDati: config.cartellaDati, file: path.join(config.cartellaDati, 'collegate.json') };
}

const senza = (testo, segreti = SEGRETI) => segreti.every((s) => !String(testo).includes(s));

// ----- Slack finto: un `fetch` che risponde come l'API di Slack ----------------------------------------------------

const json = (corpo, stato = 200, intestazioni = {}) => new Response(JSON.stringify(corpo), { status: stato, headers: { 'content-type': 'application/json', ...intestazioni } });

const UTENTI = [
  { id: 'U0ME', name: 'anna', profile: { real_name: 'Anna Verdi', email: 'Anna.Verdi@studio.example' } },
  { id: 'U1', name: 'giulia', profile: { real_name: 'Giulia Conti', email: 'giulia.conti@globex.example' } },
  { id: 'U2', name: 'marco', profile: { real_name: 'Marco Ferri', email: 'marco.ferri@globex.example' } },
  { id: 'U3', name: 'paolo', profile: { real_name: 'Paolo Riva', email: 'paolo.riva@initech.example' } },
  { id: 'U4', name: 'chiara', profile: { real_name: 'Chiara Fontana', email: 'chiara.fontana@mail.example' } },
];

const CONVERSAZIONI = [
  { id: 'C1', name: 'acme', is_channel: true },
  { id: 'D1', is_im: true, user: 'U1' },
  { id: 'D2', is_im: true, user: 'U2' },
  { id: 'D3', is_im: true, user: 'U3' },
  { id: 'M1', name: 'mpdm-anna--chiara-1', is_mpim: true },
];

const STORIE = {
  // un canale: chi scrive lì non aspetta una risposta diretta
  C1: [{ ts: ts(1), user: 'U1', text: SEGRETO }],
  // Giulia ha scritto, Anna ha risposto: non aspetta
  D1: [{ ts: ts(2), user: 'U0ME', text: SEGRETO }, { ts: ts(3), user: 'U1', text: SEGRETO }],
  // Marco ha scritto ieri, nessuna risposta: aspetta
  D2: [{ ts: ts(1), user: 'U2', text: SEGRETO }],
  // Paolo ha scritto 10 giorni fa: troppo vecchio per aspettare
  D3: [{ ts: ts(10), user: 'U3', text: SEGRETO }],
  // nel gruppo l'ultima parola è di Chiara: aspetta
  M1: [{ ts: ts(2), user: 'U4', text: SEGRETO }, { ts: ts(3), user: 'U0ME', text: SEGRETO }],
};

function slackFinto() {
  const chiamate = [];
  const fermi = new Map();
  const sostituti = new Map();
  const ascolti = [];
  const fetch = async (url, opzioni = {}) => {
    const u = new URL(url);
    const metodo = u.pathname.split('/').pop();
    const p = Object.fromEntries(u.searchParams);
    chiamate.push({ metodo, p });
    for (const ascolta of ascolti) ascolta(metodo, p);
    if (fermi.has(metodo)) await fermi.get(metodo);
    if (opzioni.headers?.authorization !== `Bearer ${TOKEN}`) return json({ ok: false, error: 'invalid_auth' });
    if (sostituti.has(metodo)) return sostituti.get(metodo)();
    if (metodo === 'auth.test') return json({ ok: true, team: 'Studio Esempio', user: 'anna', user_id: 'U0ME' }, 200, { 'x-oauth-scopes': PERMESSI_SLACK.join(',') });
    if (metodo === 'users.list') return json({ ok: true, members: UTENTI, response_metadata: { next_cursor: '' } });
    if (metodo === 'users.info') return json({ ok: false, error: 'user_not_found' });
    if (metodo === 'users.conversations') return json({ ok: true, channels: CONVERSAZIONI, response_metadata: { next_cursor: '' } });
    if (metodo === 'conversations.history') return json({ ok: true, messages: STORIE[p.channel] ?? [], has_more: false });
    if (metodo === 'conversations.replies') return json({ ok: true, messages: [], has_more: false });
    if (metodo === 'auth.revoke') return json({ ok: true, revoked: true });
    return json({ ok: false, error: 'unknown_method' });
  };
  return {
    chiamate,
    fetch,
    // la base è su 127.0.0.1 (dove non ascolta niente): anche per sbaglio, nessuna richiesta esce da qui
    prove: { fetch, base: 'http://127.0.0.1:9/api', aspetta: async () => {} },
    /** Tiene ferma la risposta a un metodo finché non si chiama la funzione restituita. */
    blocca(metodo) {
      let via;
      fermi.set(metodo, new Promise((risolvi) => {
        via = risolvi;
      }));
      return () => {
        fermi.delete(metodo);
        via();
      };
    },
    sostituisci(metodo, risposta) {
      sostituti.set(metodo, risposta);
    },
    ascolta(fn) {
      ascolti.push(fn);
    },
  };
}

// ----- calendario finto: un `fetch` che restituisce un file iCal ------------------------------------------------

function evento(uid, inizio, titolo, invitati = []) {
  return ['BEGIN:VEVENT', `UID:${uid}@calendario.example`, `DTSTART:${inizio}`, 'DURATION:PT30M', `SUMMARY:${titolo}`, `DESCRIPTION:${SEGRETO}`, ...invitati.map(([nome, email]) => `ATTENDEE;CN=${nome}:mailto:${email}`), 'END:VEVENT'];
}

const ICS = [
  'BEGIN:VCALENDAR',
  'VERSION:2.0',
  'X-WR-CALNAME:Lavoro',
  ...evento('passata', '20260310T090000Z', 'Passata', [GIULIA]),
  ...evento('passata-vicina', '20260312T040000Z', 'Passata vicina', [PAOLO]),
  ...evento('vicina-uno', '20260312T120000Z', 'Vicina uno', [GIULIA]),
  ...evento('da-solo', '20260312T150000Z', 'Da solo'),
  ...evento('vicina-due', '20260313T090000Z', 'Vicina due', [MARCO]),
  ...evento('lontana', '20260317T090000Z', 'Lontana', [MARCO]),
  'END:VCALENDAR',
  '',
].join('\r\n');

function calendarioFinto({ stato = 200, risposta = null } = {}) {
  const chiamate = [];
  const fetch = async (url, opzioni = {}) => {
    chiamate.push({ url: String(url), metodo: opzioni.method });
    if (risposta) return risposta();
    return new Response(stato === 200 ? ICS : '', { status: stato, headers: { 'content-type': 'text/calendar; charset=utf-8' } });
  };
  return { chiamate, fetch };
}

// ----- posta finta: un piccolo server IMAP su 127.0.0.1, come nelle prove della posta --------------------------

const MESI = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function stringaImap(v) {
  if (v === null || v === undefined) return 'NIL';
  return `"${String(v).replace(/[\\"]/g, (c) => `\\${c}`)}"`;
}

function indirizziImap(lista) {
  if (!lista?.length) return 'NIL';
  return `(${lista.map(([nome, email]) => `(${stringaImap(nome || null)} NIL ${stringaImap(email.split('@')[0])} ${stringaImap(email.split('@')[1])})`).join('')})`;
}

function bustaImap(m) {
  const da = indirizziImap(m.da);
  return `(NIL ${stringaImap(m.oggetto)} ${da} ${da} ${da} ${indirizziImap(m.a)} ${indirizziImap(m.cc)} NIL NIL ${stringaImap(m.id)})`;
}

function dataInterna(iso) {
  const d = new Date(iso);
  const due = (n) => String(n).padStart(2, '0');
  return `${due(d.getUTCDate())}-${MESI[d.getUTCMonth()]}-${d.getUTCFullYear()} ${due(d.getUTCHours())}:${due(d.getUTCMinutes())}:${due(d.getUTCSeconds())} +0000`;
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

async function postaFinta(t) {
  const caselle = {
    INBOX: [
      { uid: 1, quando: fa(3), oggetto: 'Proposta Q2', da: [GIULIA], a: [IO], id: '<a@globex.example>' },
      { uid: 2, quando: fa(2), oggetto: 'Re: Proposta Q2', da: [MARCO], a: [IO], cc: [GIULIA], id: '<b@globex.example>' },
    ],
    'Posta inviata': [{ uid: 7, quando: fa(1), oggetto: 'R: Proposta Q2', da: [IO], a: [GIULIA], id: '<c@studio.example>' }],
  };
  const comandi = [];
  const server = net.createServer((s) => {
    s.on('error', () => {});
    s.write('* OK Server finto pronto\r\n');
    let buffer = '';
    let aperta = null;
    s.on('data', (arrivato) => {
      buffer += arrivato.toString('utf8');
      for (let fine = buffer.indexOf('\r\n'); fine >= 0; fine = buffer.indexOf('\r\n')) {
        const linea = buffer.slice(0, fine);
        buffer = buffer.slice(fine + 2);
        const [etichetta, primo = '', ...resto] = pezziDi(linea);
        let verbo = primo.toUpperCase();
        let argomenti = resto;
        if (verbo === 'UID') {
          verbo = `UID ${String(resto[0]).toUpperCase()}`;
          argomenti = resto.slice(1);
        }
        comandi.push(verbo);
        const ok = (codice = '') => s.write(`${etichetta} OK ${codice}fatto\r\n`);
        if (verbo === 'CAPABILITY') {
          s.write('* CAPABILITY IMAP4rev1 AUTH=PLAIN\r\n');
          ok();
        } else if (verbo === 'LOGIN') {
          if (argomenti[0] === UTENTE && argomenti[1] === PASSWORD) ok();
          else s.write(`${etichetta} NO [AUTHENTICATIONFAILED] credenziali sbagliate\r\n`);
        } else if (verbo === 'LIST') {
          s.write('* LIST (\\HasNoChildren) "/" "INBOX"\r\n* LIST (\\HasNoChildren \\Sent) "/" "Posta inviata"\r\n');
          ok();
        } else if (verbo === 'EXAMINE') {
          aperta = caselle[argomenti[0]] ? argomenti[0] : null;
          if (!aperta) s.write(`${etichetta} NO cartella che non c'è\r\n`);
          else {
            s.write(`* ${caselle[aperta].length} EXISTS\r\n* OK [UIDVALIDITY 7] UID validi\r\n`);
            ok('[READ-ONLY] ');
          }
        } else if (verbo === 'UID SEARCH') {
          s.write(`* SEARCH${caselle[aperta].map((m) => ` ${m.uid}`).join('')}\r\n`);
          ok();
        } else if (verbo === 'UID FETCH') {
          const voluti = new Set();
          for (const gruppo of String(argomenti[0]).split(',')) {
            const [da, a] = gruppo.split(':').map(Number);
            for (let u = da; u <= (a ?? da); u += 1) voluti.add(u);
          }
          caselle[aperta].forEach((m, i) => {
            if (voluti.has(m.uid)) s.write(`* ${i + 1} FETCH (UID ${m.uid} ENVELOPE ${bustaImap(m)} INTERNALDATE "${dataInterna(m.quando)}")\r\n`);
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
  let collegamenti = 0;
  return {
    comandi,
    get collegamenti() {
      return collegamenti;
    },
    connetti: () => {
      collegamenti += 1;
      return net.connect({ host: '127.0.0.1', port: porta });
    },
  };
}

const CAMPI_POSTA = { server: 'imap.posta.example', utente: UTENTE, password: PASSWORD };
const vuota = { collegata: false, chi: null, dal: null, letta: null, lettura: null, errore: null, conti: null };

// ----- le prove ---------------------------------------------------------------------------------------------------

test('le fonti dirette, in ordine, con i campi da chiedere; un file rovinato vale come niente collegato', async (t) => {
  // le tre fonti, poi gli strumenti di lavoro (lib/collega/servizi.mjs, con le loro prove)
  assert.deepEqual(DIRETTE.slice(0, 3).map((d) => [d.id, d.nome]), [['slack', 'Slack'], ['posta', 'Posta'], ['calendario', 'Calendario']]);
  assert.deepEqual(DIRETTE.slice(3).map((d) => d.id), SERVIZI.map((s) => s.id));
  assert.deepEqual(Object.fromEntries(DIRETTE.slice(0, 3).map((d) => [d.id, d.campi.map((c) => [c.id, c.segreto])])), {
    slack: [['token', true]],
    posta: [['server', false], ['porta', false], ['utente', false], ['password', true]],
    calendario: [['indirizzo', true]],
  });
  const porta = DIRETTE[1].campi.find((c) => c.id === 'porta');
  assert.deepEqual([porta.tipo, porta.predefinito], ['numero', 993]);
  assert.ok(DIRETTE.every((d) => d.campi.every((c) => typeof c.etichetta === 'string' && c.etichetta.length > 0)));
  assert.ok(Object.isFrozen(DIRETTE) && Object.isFrozen(DIRETTE[0].campi) && Object.isFrozen(DIRETTE[0].campi[0]));

  const { cartellaDati, file } = prepara(t);
  const niente = { slack: { ...vuota, attese: [] }, posta: vuota, calendario: vuota, ...Object.fromEntries(SERVIZI.map((s) => [s.id, { ...vuota, riassunto: null }])) };
  assert.deepEqual(statoDirette(cartellaDati), niente);
  const rovinati = [
    '{ non è json',
    '[1, 2]',
    'null',
    JSON.stringify({ slack: { credenziali: { token: 5 }, chi: 'x' }, posta: { credenziali: { ...CAMPI_POSTA, porta: 'tante' } }, calendario: 'indirizzo' }),
  ];
  for (const rovinato of rovinati) {
    fs.writeFileSync(file, rovinato);
    assert.deepEqual(statoDirette(cartellaDati), niente, rovinato);
    assert.deepEqual(ioDalleDirette(cartellaDati, { persona: 'Tu' }), { nomi: [], email: [] });
  }
  // sopra un file rovinato si collega lo stesso
  const slack = slackFinto();
  await provaDiretta({ cartellaDati, id: 'slack', campi: { token: TOKEN }, adesso: ADESSO, prove: slack.prove });
  assert.equal(statoDirette(cartellaDati).slack.collegata, true);
});

test('la prova riuscita salva le credenziali solo nel file; lo stato per la pagina non ha segreti', async (t) => {
  const { cartellaDati, file } = prepara(t);
  const slack = slackFinto();
  const posta = await postaFinta(t);
  const calendario = calendarioFinto();

  assert.deepEqual(await provaDiretta({ cartellaDati, id: 'slack', campi: { token: ` ${TOKEN} `, altro: 'ignorato' }, adesso: ADESSO, prove: slack.prove }), { ok: true, chi: 'anna su Studio Esempio', messaggio: 'Slack collegato: anna su Studio Esempio.' });
  assert.deepEqual(slack.chiamate.map((c) => c.metodo), ['auth.test']);
  assert.deepEqual(await provaDiretta({ cartellaDati, id: 'posta', campi: CAMPI_POSTA, adesso: ADESSO, prove: { connetti: posta.connetti } }), { ok: true, chi: UTENTE, messaggio: `Posta collegata: ${UTENTE}.` });
  assert.ok(posta.comandi.every((c) => COMANDI_PERMESSI.includes(c)), posta.comandi.join(' '));
  assert.deepEqual(await provaDiretta({ cartellaDati, id: 'calendario', campi: { indirizzo: INDIRIZZO }, adesso: ADESSO, prove: { fetch: calendario.fetch } }), { ok: true, chi: 'Lavoro', messaggio: 'Calendario collegato: Lavoro.' });
  assert.deepEqual(calendario.chiamate, [{ url: INDIRIZZO, metodo: 'GET' }]);

  const dal = ADESSO.toISOString();
  const stato = statoDirette(cartellaDati);
  assert.deepEqual(stato, {
    slack: { collegata: true, chi: 'anna su Studio Esempio', dal, letta: null, lettura: null, errore: null, conti: null, attese: [] },
    posta: { collegata: true, chi: UTENTE, dal, letta: null, lettura: null, errore: null, conti: null },
    calendario: { collegata: true, chi: 'Lavoro', dal, letta: null, lettura: null, errore: null, conti: null },
    ...Object.fromEntries(SERVIZI.map((s) => [s.id, { ...vuota, riassunto: null }])),
  });
  assert.ok(senza(JSON.stringify(stato)), 'nello stato niente chiave, password o indirizzo del calendario');

  // le credenziali stanno nel file (pulite: la chiave senza spazi, la porta di base 993), e solo lì
  const salvato = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.deepEqual(salvato.slack.credenziali, { token: TOKEN });
  assert.deepEqual(salvato.posta.credenziali, { ...CAMPI_POSTA, porta: 993 });
  assert.deepEqual(salvato.calendario.credenziali, { indirizzo: INDIRIZZO });
  assert.deepEqual(Object.keys(salvato), ['slack', 'posta', 'calendario']);
  assert.deepEqual(ioDalleDirette(cartellaDati, { persona: 'Tu' }), { nomi: [], email: [UTENTE] });

  // un calendario senza nome: «Calendario»; la porta scritta come testo va bene
  const senzaNome = calendarioFinto({ risposta: () => new Response(ICS.replace('X-WR-CALNAME:Lavoro\r\n', ''), { status: 200 }) });
  assert.deepEqual(await provaDiretta({ cartellaDati, id: 'calendario', campi: { indirizzo: INDIRIZZO }, adesso: ADESSO, prove: { fetch: senzaNome.fetch } }), { ok: true, chi: 'Calendario', messaggio: 'Calendario collegato.' });
  assert.equal((await provaDiretta({ cartellaDati, id: 'posta', campi: { ...CAMPI_POSTA, porta: '993' }, adesso: ADESSO, prove: { connetti: posta.connetti } })).ok, true);
});

test('una prova che non riesce non salva niente, e il suo messaggio non ha il segreto', async (t) => {
  const { cartellaDati, file } = prepara(t);
  const slack = slackFinto();
  const sbagliata = 'xoxp-9999999999-8888888888-7777777777-chiavesbagliata0123456789';
  const pulito = (re, segreti) => (e) => e instanceof ErroreJarvis && e.http === 400 && re.test(e.message) && senza(e.message, segreti);

  await assert.rejects(() => provaDiretta({ cartellaDati, id: 'slack', campi: { token: sbagliata }, adesso: ADESSO, prove: slack.prove }), pulito(/non accetta questa chiave/, [sbagliata, 'chiavesbagliata']));
  const posta = await postaFinta(t);
  await assert.rejects(() => provaDiretta({ cartellaDati, id: 'posta', campi: { ...CAMPI_POSTA, password: 'sbagliata-segretissima' }, adesso: ADESSO, prove: { connetti: posta.connetti } }), pulito(/password per le app/, ['segretissima', UTENTE]));
  const sparito = calendarioFinto({ stato: 404 });
  await assert.rejects(() => provaDiretta({ cartellaDati, id: 'calendario', campi: { indirizzo: INDIRIZZO }, adesso: ADESSO, prove: { fetch: sparito.fetch } }), pulito(/non vale più/, [PEZZO_CAL]));
  // un problema inatteso (qui un errore qualunque, con la chiave dentro): una frase generica, senza dettagli tecnici
  const rotto = slackFinto();
  rotto.sostituisci('auth.test', () => json({ ok: false, error: 'ratelimited' }, 429, { 'retry-after': '1' }));
  await assert.rejects(
    () => provaDiretta({ cartellaDati, id: 'slack', campi: { token: TOKEN }, adesso: ADESSO, prove: { ...rotto.prove, aspetta: async () => { throw new Error(`guasto interno con ${TOKEN}`); } } }),
    pulito(/^Il collegamento di Slack non è riuscito per un problema inatteso/, [TOKEN, 'guasto interno']),
  );
  assert.equal(fs.existsSync(file), false, 'niente salvato');
  assert.deepEqual(statoDirette(cartellaDati).slack, { ...vuota, attese: [] });

  // una prova sbagliata non tocca un collegamento che funziona
  await provaDiretta({ cartellaDati, id: 'slack', campi: { token: TOKEN }, adesso: ADESSO, prove: slack.prove });
  await assert.rejects(() => provaDiretta({ cartellaDati, id: 'slack', campi: { token: sbagliata }, adesso: new Date(ADESSO.getTime() + 60000), prove: slack.prove }), ErroreJarvis);
  assert.deepEqual([statoDirette(cartellaDati).slack.chi, statoDirette(cartellaDati).slack.dal], ['anna su Studio Esempio', ADESSO.toISOString()]);
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).slack.credenziali.token, TOKEN);
});

test('i campi vuoti o del tipo sbagliato si fermano prima della prova, con una frase che dice cosa manca', async (t) => {
  const { cartellaDati, file } = prepara(t);
  const slack = slackFinto();
  const calendario = calendarioFinto();
  let collegamenti = 0;
  const connetti = () => {
    collegamenti += 1;
    throw new Error('non doveva collegarsi');
  };
  const prova = (id, campi) => provaDiretta({ cartellaDati, id, campi, adesso: ADESSO, prove: { ...slack.prove, connetti, fetch: id === 'calendario' ? calendario.fetch : slack.fetch } });
  const dice = (re) => (e) => e instanceof ErroreJarvis && e.http === 400 && re.test(e.message);

  await assert.rejects(() => prova('slack', {}), dice(/^Per collegare Slack manca la chiave di Slack \(lo «User OAuth Token», che comincia con xoxp-\)\.$/));
  for (const token of ['   ', 12345, null, ['xoxp-a']]) await assert.rejects(() => prova('slack', { token }), dice(/manca la chiave di Slack/), String(token));
  await assert.rejects(() => prova('slack', null), dice(/manca la chiave di Slack/));
  await assert.rejects(() => prova('posta', { utente: UTENTE }), dice(/^Per collegare la posta mancano il server della posta e la password per le app della casella\.$/));
  await assert.rejects(() => prova('posta', { server: 'imap.posta.example', password: PASSWORD, utente: ['x'] }), dice(/^Per collegare la posta manca l'utente della casella/));
  await assert.rejects(() => prova('posta', { ...CAMPI_POSTA, password: '    ' }), dice(/manca la password per le app/));
  for (const porta of ['novecento', 993.5, {}, true]) await assert.rejects(() => prova('posta', { ...CAMPI_POSTA, porta }), dice(/porta del server della posta è un numero intero/), String(porta));
  await assert.rejects(() => prova('calendario', { indirizzo: '' }), dice(/^Per collegare il calendario manca l'indirizzo del calendario in formato iCal\.$/));
  await assert.rejects(() => prova('calendario', { indirizzo: { href: INDIRIZZO } }), dice(/manca l'indirizzo del calendario/));

  assert.deepEqual([slack.chiamate.length, calendario.chiamate.length, collegamenti], [0, 0, 0], 'nessuna prova è partita');
  assert.equal(fs.existsSync(file), false);
});

test('una fonte che non esiste: errore 400 e niente scritto; una fonte non collegata non si legge', async (t) => {
  const { config, dati, cartellaDati, file } = prepara(t);
  for (const id of ['telegram', 'SLACK', '__proto__', 'constructor', '', undefined, 3]) {
    await assert.rejects(() => provaDiretta({ cartellaDati, id, campi: { token: TOKEN } }), (e) => e instanceof ErroreJarvis && e.http === 400 && /Fonte sconosciuta/.test(e.message), String(id));
    await assert.rejects(() => scollegaDiretta({ cartellaDati, id }), (e) => e instanceof ErroreJarvis && e.http === 400, String(id));
  }
  const lettore = creaLettoreDiretto({ config, dati, orologio });
  assert.throws(() => lettore.leggi('telegram'), (e) => e instanceof ErroreJarvis && e.http === 400);
  assert.throws(() => lettore.leggi('slack', { settimane: 0 }), (e) => e instanceof ErroreJarvis && e.http === 400 && /da 1 a 104/.test(e.message));
  assert.throws(() => lettore.leggi('posta'), (e) => e instanceof ErroreJarvis && e.http === 409 && e.message === 'La posta non è collegata: collegala prima di leggerla.');
  assert.throws(() => lettore.leggi('calendario'), (e) => e.http === 409 && /Il calendario non è collegato/.test(e.message));
  assert.equal(lettore.inCorso('posta'), false);
  assert.deepEqual(await scollegaDiretta({ cartellaDati, id: 'posta' }), { ok: true, messaggio: 'La posta non è collegata.', revocata: null });
  assert.equal(fs.existsSync(file), false);
  await lettore.ferma();
});

test('lettura di Slack: l\'avanzamento si vede, il registro si riempie, le attese sono quelle giuste', async (t) => {
  const { config, dati, cartellaDati } = prepara(t);
  const slack = slackFinto();
  await provaDiretta({ cartellaDati, id: 'slack', campi: { token: TOKEN }, adesso: ADESSO, prove: slack.prove });
  const viste = [];
  slack.ascolta((metodo) => {
    if (metodo === 'conversations.history') viste.push(statoDirette(cartellaDati).slack.lettura);
  });
  const registro = [];
  const lettore = creaLettoreDiretto({ config, dati, orologio, prove: { ...slack.prove, passoMs: 0 }, scrivi: (r) => registro.push(r) });

  const esito = await lettore.leggi('slack');
  assert.deepEqual(esito, { ok: true, conti: { messaggi: 7, riunioni: 0, persone: 4 } });
  assert.deepEqual(viste[0], { fatti: 0, totale: 5, fase: 'messaggi' }, 'la pagina vede a che punto è');
  assert.equal(viste.length, 5);
  // si legge quello che si è chiesto: 4 settimane, di base
  assert.ok(slack.chiamate.filter((c) => c.metodo === 'conversations.history').every((c) => c.p.oldest === ts(28)));

  const stato = statoDirette(cartellaDati).slack;
  assert.deepEqual(stato.attese, [
    { nome: 'Marco Ferri', email: 'marco.ferri@globex.example', dove: 'Messaggio diretto', quando: fa(1) },
    { nome: 'Chiara Fontana', email: 'chiara.fontana@mail.example', dove: 'Gruppo', quando: fa(2) },
  ], 'il diretto con risposta no, quello senza risposta sì, quello di 10 giorni fa no; il gruppo sì');
  assert.deepEqual({ ...stato, attese: undefined }, { collegata: true, chi: 'anna su Studio Esempio', dal: ADESSO.toISOString(), letta: ADESSO.toISOString(), lettura: null, errore: null, conti: { messaggi: 7, riunioni: 0, persone: 4 }, attese: undefined });
  assert.ok(senza(JSON.stringify(statoDirette(cartellaDati))));

  // il registro per SBK: chi e quando, mai il testo
  const letto = leggiRegistro(config);
  assert.equal(Object.values(letto.interazioni).filter((i) => i.canale === 'slack').length, 7);
  assert.ok(letto.persone['giulia.conti@globex.example']);
  const suDisco = fs.readFileSync(path.join(config.cartellaDati, 'sbk-ingresso', 'registro.json'), 'utf8');
  assert.ok(senza(suDisco, [SEGRETO, TOKEN]));

  // chi è la persona stessa, dalle fonti: il nome scelto (se non è «Tu»), nome ed email di Slack
  assert.deepEqual(ioDalleDirette(cartellaDati, config), { nomi: ['Anna Verdi'], email: ['anna.verdi@studio.example'] });
  assert.deepEqual(ioDalleDirette(cartellaDati, { ...config, persona: 'anna verdi' }), { nomi: ['anna verdi'], email: ['anna.verdi@studio.example'] });
  assert.deepEqual(ioDalleDirette(cartellaDati, { ...config, persona: 'Anna' }).nomi, ['Anna', 'Anna Verdi']);

  // e cosa ha capito, lei esclusa
  const io = ioDalleDirette(cartellaDati, config);
  assert.deepEqual(capito({ registro: letto, io }), {
    provvisorio: true,
    persone: [
      { nome: 'Giulia Conti', email: 'giulia.conti@globex.example', volte: 3 },
      { nome: 'Chiara Fontana', email: 'chiara.fontana@mail.example', volte: 2 },
      { nome: 'Marco Ferri', email: 'marco.ferri@globex.example', volte: 1 },
      { nome: 'Paolo Riva', email: 'paolo.riva@initech.example', volte: 1 },
    ],
    argomenti: [{ testo: '#acme', volte: 1 }],
    quante: { riunioni: 0, messaggi: 7 },
    dal: '2026-03-02',
    al: '2026-03-11',
  });

  assert.match(registro.join('\n'), /Lettura di Slack finita: 7 messaggi e 4 persone\./);
  assert.ok(senza(registro.join('\n')));
});

test('lettura della posta: le buste nel registro, l\'utente riconosciuto come la persona stessa', async (t) => {
  const { config, dati, cartellaDati } = prepara(t);
  const posta = await postaFinta(t);
  await provaDiretta({ cartellaDati, id: 'posta', campi: { ...CAMPI_POSTA, porta: 993 }, adesso: ADESSO, prove: { connetti: posta.connetti } });
  const fasi = [];
  const registro = [];
  const lettore = creaLettoreDiretto({ config, dati, orologio, prove: { connetti: posta.connetti, passoMs: 0 }, scrivi: (r) => registro.push(r) });
  const lettura = lettore.leggi('posta', { settimane: 2 });
  assert.equal(lettore.inCorso('posta'), true);
  fasi.push(statoDirette(cartellaDati).posta.lettura);
  assert.deepEqual(await lettura, { ok: true, conti: { messaggi: 3, riunioni: 0, persone: 2 } });
  assert.deepEqual(fasi, [{ fatti: 0, totale: 0, fase: 'inizio' }]);
  assert.equal(lettore.inCorso('posta'), false);
  assert.ok(posta.comandi.every((c) => COMANDI_PERMESSI.includes(c)), posta.comandi.join(' '));
  assert.ok(posta.comandi.includes('EXAMINE') && !posta.comandi.includes('SELECT'));

  const stato = statoDirette(cartellaDati).posta;
  assert.deepEqual([stato.letta, stato.lettura, stato.errore, stato.conti], [ADESSO.toISOString(), null, null, { messaggi: 3, riunioni: 0, persone: 2 }]);
  assert.ok(senza(JSON.stringify(statoDirette(cartellaDati))));
  const letto = leggiRegistro(config);
  assert.deepEqual(Object.values(letto.interazioni).map((i) => [i.canale, i.owner_role]).sort(), [['email', 'author'], ['email', 'other'], ['email', 'other']]);

  const io = ioDalleDirette(cartellaDati, config);
  assert.deepEqual(io, { nomi: [], email: [UTENTE] });
  const quello = capito({ registro: letto, io });
  assert.deepEqual(quello.persone, [{ nome: 'Giulia Conti', email: 'giulia.conti@globex.example', volte: 3 }, { nome: 'Marco Ferri', email: 'marco.ferri@globex.example', volte: 1 }]);
  assert.deepEqual(quello.argomenti, [{ testo: 'Proposta Q2', volte: 3 }], 'senza «Re:» e «R:» è lo stesso oggetto');
  assert.deepEqual(quello.quante, { riunioni: 0, messaggi: 3 });
  assert.ok(senza(registro.join('\n')));
  assert.match(registro.join('\n'), /Leggo della posta: le ultime 2 settimane\./);
});

test('lettura del calendario: in modalità vero le riunioni vicine vanno nel pannello, in modalità esempio no', async (t) => {
  for (const modo of ['vero', 'esempio']) {
    const { config, dati, cartellaDati } = prepara(t, { modo });
    const calendario = calendarioFinto();
    await provaDiretta({ cartellaDati, id: 'calendario', campi: { indirizzo: INDIRIZZO }, adesso: ADESSO, prove: { fetch: calendario.fetch } });
    const lettore = creaLettoreDiretto({ config, dati, orologio, prove: { fetch: calendario.fetch } });
    assert.deepEqual(await lettore.leggi('calendario'), { ok: true, conti: { messaggi: 0, riunioni: 5, persone: 3 } }, modo);

    // nel registro: le riunioni con almeno un invitato (quella da solo no)
    const letto = leggiRegistro(config);
    assert.deepEqual(Object.values(letto.interazioni).map((i) => i.title).sort(), ['Lontana', 'Passata', 'Passata vicina', 'Vicina due', 'Vicina uno'], modo);
    assert.ok(senza(fs.readFileSync(path.join(config.cartellaDati, 'sbk-ingresso', 'registro.json'), 'utf8'), [SEGRETO, PEZZO_CAL]));

    // nel pannello: solo in modalità vero, solo quelle fra 12 ore fa e 3 giorni da adesso (anche quella da solo)
    const pannello = dati.leggiRiunioni();
    if (modo === 'vero') {
      assert.deepEqual(pannello.map((r) => [r.titolo, r.inizio]), [
        ['Passata vicina', '2026-03-12T04:00:00.000Z'],
        ['Vicina uno', '2026-03-12T12:00:00.000Z'],
        ['Da solo', '2026-03-12T15:00:00.000Z'],
        ['Vicina due', '2026-03-13T09:00:00.000Z'],
      ]);
      assert.ok(senza(JSON.stringify(pannello), [SEGRETO, PEZZO_CAL]));
    } else {
      assert.deepEqual(pannello, []);
    }
    const stato = statoDirette(cartellaDati).calendario;
    assert.deepEqual([stato.chi, stato.letta, stato.conti.riunioni], ['Lavoro', ADESSO.toISOString(), 5]);
    assert.ok(senza(JSON.stringify(statoDirette(cartellaDati))));
  }
});

test('un errore di lettura si salva in italiano, senza segreti, e la lettura non lancia', async (t) => {
  const { config, dati, cartellaDati } = prepara(t);
  const slack = slackFinto();
  const calendario = calendarioFinto();
  await provaDiretta({ cartellaDati, id: 'slack', campi: { token: TOKEN }, adesso: ADESSO, prove: slack.prove });
  await provaDiretta({ cartellaDati, id: 'calendario', campi: { indirizzo: INDIRIZZO }, adesso: ADESSO, prove: { fetch: calendario.fetch } });
  const registro = [];
  const scrivi = (r) => registro.push(r);

  // la chiave non vale più: il messaggio del connettore
  slack.sostituisci('auth.test', () => json({ ok: false, error: 'token_revoked' }));
  const lettore = creaLettoreDiretto({ config, dati, orologio, prove: slack.prove, scrivi });
  const esito = await lettore.leggi('slack');
  assert.equal(esito.ok, false);
  assert.match(esito.errore, /La chiave di Slack non vale più/);
  let stato = statoDirette(cartellaDati).slack;
  assert.deepEqual([stato.collegata, stato.errore, stato.lettura, stato.letta], [true, esito.errore, null, null]);

  // un problema inatteso, con la chiave nel messaggio tecnico: una frase generica
  slack.sostituisci('auth.test', () => json({ ok: false, error: 'ratelimited' }, 429, { 'retry-after': '1' }));
  const guasto = creaLettoreDiretto({ config, dati, orologio, prove: { ...slack.prove, aspetta: async () => { throw new Error(`guasto interno con ${TOKEN}`); } }, scrivi });
  const inatteso = await guasto.leggi('slack');
  assert.deepEqual(inatteso, { ok: false, errore: 'La lettura di Slack non è riuscita per un problema inatteso: riprova più tardi.' });
  assert.equal(statoDirette(cartellaDati).slack.errore, inatteso.errore);

  // il calendario rotto a metà: anche qui niente indirizzo, né nell'errore né nel registro delle cose fatte
  const rotto = calendarioFinto({ risposta: () => ({ status: 200, ok: true, headers: new Headers(), body: { getReader() { throw new TypeError(`rotto leggendo ${INDIRIZZO}`); } } }) });
  const cal = creaLettoreDiretto({ config, dati, orologio, prove: { fetch: rotto.fetch }, scrivi });
  assert.deepEqual(await cal.leggi('calendario'), { ok: false, errore: 'La lettura del calendario non è riuscita per un problema inatteso: riprova più tardi.' });

  stato = statoDirette(cartellaDati);
  assert.ok(senza(JSON.stringify(stato)));
  assert.ok(senza(registro.join('\n')) && !registro.join('\n').includes('guasto interno'), registro.join('\n'));
  assert.match(registro.join('\n'), /Lettura del calendario non riuscita per un problema inatteso \(TypeError\)\./);
  assert.match(registro.join('\n'), /Lettura di Slack non riuscita: La chiave di Slack non vale più/);
  assert.deepEqual(leggiRegistro(config).interazioni, {}, 'niente nel registro');

  // una lettura che poi riesce toglie l'errore
  slack.sostituisci('auth.test', () => json({ ok: true, team: 'Studio Esempio', user: 'anna', user_id: 'U0ME' }));
  assert.equal((await lettore.leggi('slack')).ok, true);
  assert.equal(statoDirette(cartellaDati).slack.errore, null);
});

test('due letture insieme della stessa fonte sono una lettura sola', async (t) => {
  const { config, dati, cartellaDati } = prepara(t);
  const slack = slackFinto();
  await provaDiretta({ cartellaDati, id: 'slack', campi: { token: TOKEN }, adesso: ADESSO, prove: slack.prove });
  const lettore = creaLettoreDiretto({ config, dati, orologio, prove: slack.prove });
  const arrivata = new Promise((risolvi) => slack.ascolta((m) => m === 'auth.test' && risolvi()));
  const via = slack.blocca('auth.test');
  const una = lettore.leggi('slack');
  const due = lettore.leggi('slack', { settimane: 1 });
  assert.equal(una, due, 'la stessa promessa');
  assert.equal(lettore.inCorso('slack'), true);
  await arrivata;
  assert.deepEqual(statoDirette(cartellaDati).slack.lettura, { fatti: 0, totale: 0, fase: 'inizio' });
  via();
  assert.equal((await una).ok, true);
  assert.equal(slack.chiamate.filter((c) => c.metodo === 'auth.test').length, 2, 'una per la prova, una per la lettura');
  assert.equal(slack.chiamate.filter((c) => c.metodo === 'users.list').length, 1);
  assert.equal(lettore.inCorso('slack'), false);
  assert.notEqual(lettore.leggi('slack'), una, 'finita quella, se ne può fare un\'altra');
  await lettore.ferma();
});

test('scollegare toglie credenziali e stato, quello già letto resta; una lettura in corso non scrive più', async (t) => {
  const { config, dati, cartellaDati, file } = prepara(t);
  const slack = slackFinto();
  const calendario = calendarioFinto();
  await provaDiretta({ cartellaDati, id: 'slack', campi: { token: TOKEN }, adesso: ADESSO, prove: slack.prove });
  await provaDiretta({ cartellaDati, id: 'calendario', campi: { indirizzo: INDIRIZZO }, adesso: ADESSO, prove: { fetch: calendario.fetch } });
  const lettore = creaLettoreDiretto({ config, dati, orologio, prove: slack.prove });
  await lettore.leggi('slack');
  const lette = Object.keys(leggiRegistro(config).interazioni).length;
  assert.equal(lette, 7);

  assert.deepEqual(await scollegaDiretta({ cartellaDati, id: 'slack', prove: slack.prove }), { ok: true, messaggio: 'Slack scollegato, e la sua chiave è stata revocata: non vale più. Quello che avevo già letto resta.', revocata: true });
  assert.equal(slack.chiamate.filter((c) => c.metodo === 'auth.revoke').length, 1, 'la chiave si revoca presso Slack');
  const stato = statoDirette(cartellaDati);
  assert.deepEqual(stato.slack, { ...vuota, attese: [] });
  assert.equal(stato.calendario.collegata, true, 'le altre fonti restano');
  const testo = fs.readFileSync(file, 'utf8');
  assert.ok(!testo.includes(TOKEN) && testo.includes(PEZZO_CAL));
  assert.equal(Object.keys(leggiRegistro(config).interazioni).length, lette);
  assert.deepEqual(ioDalleDirette(cartellaDati, config), { nomi: [], email: [] });
  assert.deepEqual(await scollegaDiretta({ cartellaDati, id: 'slack', prove: slack.prove }), { ok: true, messaggio: 'Slack non è collegato.', revocata: null });
  assert.throws(() => lettore.leggi('slack'), (e) => e.http === 409);

  // scollegata mentre la si legge: il risultato non si scrive, né nel file né nel registro
  const altra = prepara(t);
  await provaDiretta({ cartellaDati: altra.cartellaDati, id: 'slack', campi: { token: TOKEN }, adesso: ADESSO, prove: slack.prove });
  const registro = [];
  const lettoreAltro = creaLettoreDiretto({ config: altra.config, dati: altra.dati, orologio, prove: slack.prove, scrivi: (r) => registro.push(r) });
  const arrivata = new Promise((risolvi) => slack.ascolta((m) => m === 'users.list' && risolvi()));
  const via = slack.blocca('users.list');
  const lettura = lettoreAltro.leggi('slack');
  await arrivata;
  await scollegaDiretta({ cartellaDati: altra.cartellaDati, id: 'slack', prove: slack.prove });
  via();
  assert.deepEqual(await lettura, { ok: false, errore: 'Slack è stato scollegato durante la lettura: non ho salvato niente.' });
  assert.deepEqual(statoDirette(altra.cartellaDati).slack, { ...vuota, attese: [] });
  assert.ok(!fs.readFileSync(altra.file, 'utf8').includes(TOKEN));
  assert.deepEqual(leggiRegistro(altra.config).interazioni, {});
});

test('cosa ha capito: le persone con più interazioni (lei esclusa), gli argomenti, i numeri; null se non c\'è niente', () => {
  assert.equal(capito({ registro: { interazioni: {}, persone: {} } }), null);
  assert.equal(capito({ registro: null }), null);
  assert.equal(capito({}), null);
  // i contatti delle schede del cervello da soli non bastano
  assert.equal(capito({ registro: { interazioni: { 'scheda:1': { ts: '2026-03-01T12:00:00Z', kind: 'meeting', title: 'X', participants: ['a@b.example'] } } } }), null);

  const persone = {
    'giulia.conti@globex.example': { nome: 'Giulia Conti', email: 'giulia.conti@globex.example' },
    'marco.ferri@globex.example': { nome: 'Marco Ferri', email: 'marco.ferri@globex.example' },
    'paolo.riva@initech.example': { nome: 'Paolo Riva', email: 'paolo.riva@initech.example' },
    'nome:paolo riva': { nome: 'Paolo Riva', email: '' },
    'chiara.fontana@mail.example': { nome: 'Chiara Fontana', email: 'chiara.fontana@mail.example' },
    'lucia.bianchi@mail.example': { nome: 'Lucia Bianchi', email: 'lucia.bianchi@mail.example' },
    'tom.baker@acme.example': { nome: 'Tom Baker', email: 'tom.baker@acme.example' },
    'zeno.neri@mail.example': { nome: 'Zeno Neri', email: 'zeno.neri@mail.example' },
    // lei: con l'email di lavoro (nome diverso), con un altro indirizzo (stesso nome), e solo con il nome
    'anna.verdi@studio.example': { nome: 'A. Verdi', email: 'anna.verdi@studio.example' },
    'anna@personale.example': { nome: 'Anna Verdi', email: 'anna@personale.example' },
    'nome:anna verdi': { nome: 'Anna Verdi', email: '' },
  };
  let n = 0;
  const voci = {};
  const aggiungi = (giorno, kind, title, participants, canale) => {
    n += 1;
    voci[`${kind === 'meeting' ? 'riunione' : 'messaggio'}:${n}`] = { ts: `2026-03-${String(giorno).padStart(2, '0')}T12:00:00.000Z`, kind, title, participants, canale };
  };
  const io = 'anna.verdi@studio.example';
  aggiungi(2, 'meeting', 'Punto settimanale', ['giulia.conti@globex.example', 'marco.ferri@globex.example', io], 'calendario');
  aggiungi(5, 'meeting', 'Punto settimanale', ['giulia.conti@globex.example', 'marco.ferri@globex.example', 'nome:anna verdi'], 'calendario');
  aggiungi(9, 'meeting', 'Punto settimanale', ['giulia.conti@globex.example', 'marco.ferri@globex.example'], 'calendario');
  aggiungi(3, 'meeting', 'Budget', ['nome:paolo riva', 'anna@personale.example'], 'calendario');
  aggiungi(4, 'meeting', 'budget', ['paolo.riva@initech.example', 'nome:paolo riva'], 'calendario');
  aggiungi(6, 'meeting', 'Una volta sola', ['chiara.fontana@mail.example'], 'calendario');
  aggiungi(6, 'meeting', 'Senza titolo', ['lucia.bianchi@mail.example'], 'calendario');
  aggiungi(7, 'meeting', 'Senza titolo', ['tom.baker@acme.example'], 'calendario');
  aggiungi(8, 'message', 'Proposta Q2', ['zeno.neri@mail.example'], 'email');
  aggiungi(8, 'message', 'Re: Proposta Q2', ['nome:anna verdi'], 'email');
  aggiungi(10, 'message', 'R: I: proposta q2', [io], 'email');
  aggiungi(10, 'message', 'Fattura', [io], 'email');
  aggiungi(11, 'message', 'Email', [io], 'email');
  aggiungi(11, 'message', 'Email', [io], 'email');
  aggiungi(1, 'message', '#acme', [io], 'slack');
  aggiungi(1, 'message', '#acme', [io], 'slack');
  aggiungi(1, 'message', '#vendite', [io], 'slack');
  aggiungi(1, 'message', '#zeta', [io], 'slack');
  aggiungi(1, 'message', 'Messaggio diretto', [io], 'slack');
  aggiungi(1, 'message', 'Messaggio diretto', [io], 'slack');
  aggiungi(1, 'message', 'Slack', [io], 'slack');
  aggiungi(1, 'message', 'Slack', [io], 'slack');
  voci['scheda:x'] = { ts: '2026-02-01T12:00:00.000Z', kind: 'meeting', title: 'Dalla scheda', participants: ['giulia.conti@globex.example', 'giulia.conti@globex.example'] };
  voci['messaggio:rotto'] = { ts: 'non è una data', kind: 'message', title: 'Rotto', participants: ['zeno.neri@mail.example'] };

  const quello = capito({ registro: { interazioni: voci, persone }, io: { nomi: ['ANNA VERDI'], email: ['Anna.Verdi@studio.example'] } });
  assert.deepEqual(quello, {
    provvisorio: true,
    persone: [
      { nome: 'Giulia Conti', email: 'giulia.conti@globex.example', volte: 3 },
      { nome: 'Marco Ferri', email: 'marco.ferri@globex.example', volte: 3 },
      { nome: 'Paolo Riva', email: 'paolo.riva@initech.example', volte: 2 },
      { nome: 'Chiara Fontana', email: 'chiara.fontana@mail.example', volte: 1 },
      { nome: 'Lucia Bianchi', email: 'lucia.bianchi@mail.example', volte: 1 },
      { nome: 'Tom Baker', email: 'tom.baker@acme.example', volte: 1 },
    ],
    argomenti: [
      { testo: 'Proposta Q2', volte: 3 },
      { testo: 'Punto settimanale', volte: 3 },
      { testo: '#acme', volte: 2 },
      { testo: 'Budget', volte: 2 },
      { testo: '#vendite', volte: 1 },
    ],
    quante: { riunioni: 8, messaggi: 14 },
    dal: '2026-03-01',
    al: '2026-03-11',
  });
  // senza «io»: la persona stessa conta come le altre
  assert.ok(capito({ registro: { interazioni: voci, persone } }).persone.some((p) => p.email === 'anna.verdi@studio.example'));
  // pura: lo stesso registro dà sempre lo stesso risultato, anche in un altro ordine
  const rovesciate = Object.fromEntries(Object.entries(voci).reverse());
  assert.deepEqual(capito({ registro: { interazioni: rovesciate, persone }, io: { nomi: ['anna verdi'], email: ['anna.verdi@studio.example'] } }).persone, quello.persone);
});

test('programma rilegge le fonti collegate da solo, l\'ultima settimana; ferma spegne tutto', async (t) => {
  const { config, dati, cartellaDati } = prepara(t);
  const slack = slackFinto();
  await provaDiretta({ cartellaDati, id: 'slack', campi: { token: TOKEN }, adesso: ADESSO, prove: slack.prove });
  // un «minuto» di 4 ms: con fonti.minuti a 1 si rilegge ogni 5 minuti (il minimo), cioè ogni 20 ms
  const lettore = creaLettoreDiretto({ config: { ...config, fonti: { ...config.fonti, minuti: 1 } }, dati, orologio, prove: { ...slack.prove, minutoMs: 4 } });
  const timer = () => process.getActiveResourcesInfo().filter((r) => r === 'Timeout').length;
  const letta = new Promise((risolvi) => slack.ascolta((m, p) => m === 'conversations.history' && risolvi(p)));
  const prima = timer();
  lettore.programma();
  lettore.programma();
  assert.equal(timer(), prima, 'il timer non tiene acceso il processo');
  // allora lo tiene acceso la prova, mentre aspetta: se no (sul Mac) il processo delle prove finisce prima della lettura
  const tieni = setInterval(() => {}, 1000);
  t.after(() => clearInterval(tieni));
  const parametri = await letta;
  assert.equal(parametri.oldest, ts(7), 'si rilegge l\'ultima settimana');
  await lettore.ferma();
  assert.equal(lettore.inCorso('slack'), false);
  assert.equal(statoDirette(cartellaDati).slack.letta, ADESSO.toISOString());
  const chiamate = slack.chiamate.length;
  await new Promise((risolvi) => setTimeout(risolvi, 100));
  assert.equal(slack.chiamate.length, chiamate, 'dopo ferma non parte più niente');

  // senza fonti collegate il giro non fa niente; e si può riaccendere e rispegnere (scollegare chiama solo auth.revoke)
  await scollegaDiretta({ cartellaDati, id: 'slack', prove: slack.prove });
  assert.deepEqual(slack.chiamate.slice(chiamate).map((c) => c.metodo), ['auth.revoke']);
  lettore.programma();
  await new Promise((risolvi) => setTimeout(risolvi, 60));
  await lettore.ferma();
  assert.equal(slack.chiamate.length, chiamate + 1);
});

test('scollegare e revocare: Slack revoca la chiave (o dice che non ci è riuscito); posta e calendario dicono cosa vale ancora', async (t) => {
  const { cartellaDati, file } = prepara(t);
  const slack = slackFinto();
  const posta = await postaFinta(t);
  const calendario = calendarioFinto();
  await provaDiretta({ cartellaDati, id: 'slack', campi: { token: TOKEN }, adesso: ADESSO, prove: slack.prove });
  await provaDiretta({ cartellaDati, id: 'posta', campi: CAMPI_POSTA, adesso: ADESSO, prove: { connetti: posta.connetti } });
  await provaDiretta({ cartellaDati, id: 'calendario', campi: { indirizzo: INDIRIZZO }, adesso: ADESSO, prove: { fetch: calendario.fetch } });

  // Slack non risponde alla revoca: si scollega lo stesso, e la frase dice di toglierla a mano
  slack.sostituisci('auth.revoke', () => json({ ok: false, error: 'fatal_error' }, 500));
  const s = await scollegaDiretta({ cartellaDati, id: 'slack', prove: slack.prove });
  assert.deepEqual(s, { ok: true, revocata: false, messaggio: 'Slack scollegato, ma non sono riuscito a revocare la chiave presso Slack: toglila tu, nella scheda ci sono i passi. Quello che avevo già letto resta.' });
  assert.equal(slack.chiamate.filter((c) => c.metodo === 'auth.revoke').length, 1, 'una volta sola, senza ritentare');
  assert.ok(!fs.readFileSync(file, 'utf8').includes(TOKEN));

  // posta e calendario: tolte dal file; la frase dice cosa vale ancora presso il servizio
  assert.deepEqual(await scollegaDiretta({ cartellaDati, id: 'posta' }), { ok: true, revocata: null, messaggio: 'Posta scollegata. Quello che avevo già letto resta. La password per le app vale ancora finché non la togli: nella scheda ci sono i passi.' });
  assert.deepEqual(await scollegaDiretta({ cartellaDati, id: 'calendario' }), { ok: true, revocata: null, messaggio: 'Calendario scollegato. Quello che avevo già letto resta. L\'indirizzo segreto vale ancora finché non lo reimposti: nella scheda ci sono i passi.' });
  assert.ok(senza(fs.readFileSync(file, 'utf8')), 'nel file non resta niente');
  assert.deepEqual(Object.values(statoDirette(cartellaDati)).map((x) => x.collegata), DIRETTE.map(() => false));
});
