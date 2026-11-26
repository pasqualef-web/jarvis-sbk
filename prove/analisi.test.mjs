// Prove dell'analisi del testo di SBK. I testi «della pagina» sono quelli che la pagina di presentazione di SBK
// mostra nel terminale, riga per riga: sono l'unica cosa certa che abbiamo del formato.

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analizzaBozza,
  analizzaElencoRisposte,
  analizzaGiorno,
  analizzaRaffreddamento,
  analizzaRiassuntoTask,
  analizzaRisposta,
  analizzaScheda,
  normalizzaProfilo,
  normalizzaTask,
  pulisci,
} from '../lib/sbk/analisi.mjs';
import { ErroreSbk } from '../lib/errori.mjs';

const SCHEDA = [
  '============================================',
  '  Mario Rossi',
  '  Acme',
  '  mario.rossi@acme.example',
  '  Score: 72.4  |  ID: person_3f9a1c',
  '============================================',
  '',
  '  Last contact: 2026-03-10',
  '  Email: 41 threads',
  '  Meetings: 6 events',
  '  Attio notes: 3',
  '',
  '  Email aliases: mario.rossi@acme.example,',
  '                 m.rossi@acme.example',
].join('\n');

const RISPOSTA = [
  '',
  '## Answer',
  '',
  'A six-week pilot on two sites, starting after Acme',
  'signs the order form. Mario asked for weekly check-ins;',
  'you agreed to send the first report on day 10',
  '[email, 2026-02-27] [recording, 2026-03-02]',
  '',
  '---',
  'Sources: email · 2026-02-27 · "Re: pilot scope"',
  '         recording · 2026-03-02 · "Acme pilot review"',
].join('\n');

const GIORNO = [
  '# Digest 12/03/2026',
  '',
  '## TL;DR',
  'Globex sent a markup of the term sheet and wants an',
  'answer before Thursday\'s call. Mario Rossi has asked',
  'about the Acme pilot twice and is still waiting.',
  '',
  '## Urgent',
  '- Globex terms. Giulia Conti sent a markup last night',
  '  (email) and raised the same two points on Monday\'s',
  '  call (recording). Action: reply before Thursday.',
  '',
  '## Today\'s Stories',
  '- Acme pilot. Three messages across email and Slack,',
  '  no reply yet. Action: confirm the start date.',
  '- Initech intro. Paolo Riva offered to introduce you',
  '  to their CTO. Action: say yes, suggest two slots.',
  '',
  '## Relationships',
  '- Chiara Fontana (inner circle). Twice her usual gap.',
  '',
  '## Knowledge Updates',
  '- "M. Rossi" (calendar) and "Mario Rossi" (email) merged,',
  '  same email address.',
].join('\n');

const RAFFREDDAMENTO = [
  '3 relationships need attention',
  '',
  'Chiara Fontana  inner     2.1× her usual gap  going cold',
  'Lucia Bianchi   affinity  1.6× her usual gap  cooling',
  'Paolo Riva      sympathy  1.3× his usual gap  cooling',
  '',
  'alerts today: 3 of 5 · closer circles fade slower',
].join('\n');

test('lookup: la scheda della pagina', () => {
  const s = analizzaScheda(SCHEDA);
  assert.equal(s.nome, 'Mario Rossi');
  assert.equal(s.azienda, 'Acme');
  assert.equal(s.email, 'mario.rossi@acme.example');
  assert.equal(s.punteggio, 72.4);
  assert.equal(s.id, 'person_3f9a1c');
  assert.equal(s.ultimoContatto, '2026-03-10');
  assert.deepEqual(s.conteggi, [
    { etichetta: 'Email', numero: 41, unita: 'threads' },
    { etichetta: 'Meetings', numero: 6, unita: 'events' },
    { etichetta: 'Attio notes', numero: 3, unita: '' },
  ]);
  assert.deepEqual(s.alias, ['mario.rossi@acme.example', 'm.rossi@acme.example']);
});

test('lookup: regge fine riga di Windows, colori del terminale, righe in più e persona senza azienda', () => {
  const colorata = `\x1b[2m${SCHEDA.replace('  Mario Rossi', '  \x1b[1mMario Rossi\x1b[0m')}\x1b[0m\n  Recordings: 2 calls\n  Something new: hello\n`;
  const s = analizzaScheda(colorata.replace(/\n/g, '\r\n'));
  assert.equal(s.nome, 'Mario Rossi');
  assert.equal(s.conteggi.find((c) => c.etichetta === 'Recordings').numero, 2);
  assert.equal(s.conteggi.some((c) => c.etichetta === 'Something new'), false);

  const sola = analizzaScheda(['==========', '  Lucia Bianchi', '  lucia.bianchi@mail.example', '  Score: 55  |  ID: person_aa11bb', '==========', '', '  Last contact: 2026-01-20'].join('\n'));
  assert.equal(sola.nome, 'Lucia Bianchi');
  assert.equal(sola.azienda, null);
  assert.equal(sola.email, 'lucia.bianchi@mail.example');
  assert.equal(sola.punteggio, 55);
  assert.deepEqual(sola.alias, []);
});

test('lookup: un testo che non è una scheda dà un errore di formato che dice cosa manca', () => {
  assert.throws(
    () => analizzaScheda('Something went wrong\nTraceback…'),
    (e) => e instanceof ErroreSbk && e.tipo === 'formato' && /lookup/.test(e.message) && /Something went wrong/.test(e.dettaglio),
  );
  assert.throws(() => analizzaScheda('==========\n\n=========='), (e) => e.tipo === 'formato');
});

test('search: la risposta della pagina, con le fonti e senza le citazioni in coda', () => {
  const r = analizzaRisposta(RISPOSTA);
  assert.equal(
    r.risposta,
    'A six-week pilot on two sites, starting after Acme signs the order form. Mario asked for weekly check-ins; you agreed to send the first report on day 10',
  );
  assert.equal(r.vuota, false);
  assert.deepEqual(r.fonti, [
    { tipo: 'email', data: '2026-02-27', titolo: 'Re: pilot scope' },
    { tipo: 'recording', data: '2026-03-02', titolo: 'Acme pilot review' },
  ]);
});

test('search: nessun risultato, più paragrafi, risultati grezzi senza sintesi', () => {
  const vuota = analizzaRisposta('\n## Answer\n\nNo results.\n');
  assert.equal(vuota.vuota, true);
  assert.equal(vuota.risposta, '');
  assert.deepEqual(vuota.fonti, []);

  const due = analizzaRisposta('## Answer\n\nFirst line\ncontinues here.\n\nSecond paragraph.\n\n---\nSources: slack · 2026-03-01 · "#acme"\n');
  assert.equal(due.risposta, 'First line continues here.\n\nSecond paragraph.');
  assert.equal(due.fonti.length, 1);

  const grezzi = analizzaRisposta('email · 2026-02-27 · "Re: pilot scope" · six-week pilot on two sites\nrecording · 2026-03-02 · "Acme pilot review" · weekly check-ins\n');
  assert.equal(grezzi.risposta, '');
  assert.equal(grezzi.fonti.length, 2);
  assert.deepEqual(grezzi.fonti[0], { tipo: 'email', data: '2026-02-27', titolo: 'Re: pilot scope' }, 'l\'estratto non finisce nel titolo');
  assert.deepEqual(analizzaRisposta('No results.\n'), { risposta: '', fonti: [], vuota: true });

  assert.throws(() => analizzaRisposta('boh'), (e) => e.tipo === 'formato');
});

test('brief: il digest della pagina', () => {
  const g = analizzaGiorno(GIORNO);
  assert.equal(g.data, '2026-03-12');
  assert.match(g.sintesi, /^Globex sent a markup of the term sheet and wants an answer before Thursday's call\. Mario Rossi/);
  assert.deepEqual(g.sezioni.map((s) => s.chiave), ['urgente', 'storie', 'relazioni', 'conoscenza']);

  const [urgente, storie, relazioni, conoscenza] = g.sezioni;
  assert.equal(urgente.voci.length, 1);
  assert.equal(urgente.voci[0].titolo, 'Globex terms');
  assert.equal(urgente.voci[0].azione, 'reply before Thursday.');
  assert.match(urgente.voci[0].testo, /^Giulia Conti sent a markup last night \(email\) and raised the same two points on Monday's call \(recording\)\.$/);

  assert.deepEqual(storie.voci.map((v) => v.titolo), ['Acme pilot', 'Initech intro']);
  assert.equal(storie.voci[1].azione, 'say yes, suggest two slots.');

  assert.equal(relazioni.voci[0].titolo, 'Chiara Fontana (inner circle)');
  assert.equal(relazioni.voci[0].testo, 'Twice her usual gap.');
  assert.equal(relazioni.voci[0].azione, undefined);

  // una voce che comincia con virgolette e ha «M. Rossi» non va spezzata al primo punto
  assert.equal(conoscenza.voci[0].titolo, '"M. Rossi" (calendar) and "Mario Rossi" (email) merged, same email address.');
  assert.equal(conoscenza.voci[0].testo, '');
});

test('brief: sezioni sconosciute passano come «altro», senza data resta vuota, un testo qualunque è un errore', () => {
  const g = analizzaGiorno('## TL;DR\nQuiet day.\n\n## Money\n- Invoice. Due soon.\n');
  assert.equal(g.data, null);
  assert.equal(g.sintesi, 'Quiet day.');
  assert.deepEqual(g.sezioni, [{ chiave: 'altro', titolo: 'Money', voci: [{ titolo: 'Invoice', testo: 'Due soon.' }] }]);
  assert.throws(() => analizzaGiorno('nothing here'), (e) => e.tipo === 'formato');
  // una data che non esiste non diventa una data
  assert.equal(analizzaGiorno('# Digest 31/02/2026\n\n## TL;DR\nx\n').data, null);
});

test('decay: le tre righe della pagina', () => {
  const r = analizzaRaffreddamento(RAFFREDDAMENTO);
  assert.equal(r.totale, 3);
  assert.deepEqual(r.righe, [
    { nome: 'Chiara Fontana', cerchia: 'inner', rapporto: 2.1, stato: 'going cold', livello: 'freddo' },
    { nome: 'Lucia Bianchi', cerchia: 'affinity', rapporto: 1.6, stato: 'cooling', livello: 'tiepido' },
    { nome: 'Paolo Riva', cerchia: 'sympathy', rapporto: 1.3, stato: 'cooling', livello: 'tiepido' },
  ]);
  assert.deepEqual(r.avvisi, { fatti: 3, massimo: 5 });
});

test('decay: nome lungo senza spazi doppi, nessuna relazione, testo sbagliato', () => {
  const r = analizzaRaffreddamento('1 relationship needs attention\n\nMaria Antonietta De Sanctis inner 3× their usual gap going cold\n');
  assert.equal(r.righe[0].nome, 'Maria Antonietta De Sanctis');
  assert.equal(r.righe[0].cerchia, 'inner');
  assert.equal(r.righe[0].rapporto, 3);
  assert.deepEqual(analizzaRaffreddamento('No relationships need attention\n'), { totale: 0, righe: [], avvisi: null });
  assert.throws(() => analizzaRaffreddamento('error: database locked'), (e) => e.tipo === 'formato');
});

test('draft senza argomenti: la riga certa della pagina e il dettaglio dedotto', () => {
  const soloTestata = analizzaElencoRisposte('3 emails need a reply · Giulia Conti · Mario Rossi · Paolo Riva\n');
  assert.equal(soloTestata.totale, 3);
  assert.deepEqual(soloTestata.email.map((e) => e.nome), ['Giulia Conti', 'Mario Rossi', 'Paolo Riva']);
  assert.equal(soloTestata.email[0].email, null);

  const completo = analizzaElencoRisposte(
    [
      '3 emails need a reply · Giulia Conti · Mario Rossi · Paolo Riva',
      '',
      '1. Giulia Conti <giulia.conti@globex.example> · "Term sheet markup" · 2026-03-11',
      '2. Mario Rossi <mario.rossi@acme.example> · "Pilot, next steps" · 2026-03-09',
      '3. Paolo Riva <paolo.riva@initech.example> · "Intro to our CTO" · 2026-03-10',
    ].join('\n'),
  );
  assert.deepEqual(completo.email[1], { nome: 'Mario Rossi', email: 'mario.rossi@acme.example', oggetto: 'Pilot, next steps', ricevuta: '2026-03-09' });
  assert.equal(completo.email.length, 3);

  assert.deepEqual(analizzaElencoRisposte('No emails need a reply\n'), { totale: 0, email: [] });
  assert.deepEqual(analizzaElencoRisposte('1 email needs a reply · Anna Greco\n').email.map((e) => e.nome), ['Anna Greco']);
  assert.throws(() => analizzaElencoRisposte('???'), (e) => e.tipo === 'formato');
});

test('draft per una persona: intestazioni, testo, su quanti messaggi è fondata', () => {
  const b = analizzaBozza(
    [
      'To: giulia.conti@globex.example',
      'Subject: Re: Term sheet markup',
      '',
      'Hi Giulia, thanks for the markup. On the two open points, here\'s where we land.',
      '',
      'Second paragraph.',
      '',
      'grounded in 14 messages',
      'Draft · Review and adapt before sending',
    ].join('\n'),
  );
  assert.equal(b.a, 'giulia.conti@globex.example');
  assert.equal(b.oggetto, 'Re: Term sheet markup');
  assert.equal(b.testo, 'Hi Giulia, thanks for the markup. On the two open points, here\'s where we land.\n\nSecond paragraph.');
  assert.equal(b.fondataSu, 14);
  assert.match(b.nota, /^Draft · Review/);

  const senzaTesta = analizzaBozza('Hello there.\n');
  assert.equal(senzaTesta.a, null);
  assert.equal(senzaTesta.testo, 'Hello there.');
  assert.equal(analizzaBozza('To: Giulia Conti <giulia.conti@globex.example>\n\nHi.\n').a, 'giulia.conti@globex.example');
  assert.equal(analizzaBozza('To: not an address\n\nHi.\n').a, null);
  assert.throws(() => analizzaBozza('To: a@b.example\nSubject: x\n\n\ngrounded in 2 messages\n'), (e) => e.tipo === 'formato');
});

test('tasks: la riga «Written to» e il file del giorno', () => {
  assert.equal(analizzaRiassuntoTask('6 tasks for 2026-03-12\n\nWritten to C:\\dati\\l3\\tasks\\daily-tasks-2026-03-12.json\n'), 'C:\\dati\\l3\\tasks\\daily-tasks-2026-03-12.json');
  assert.equal(analizzaRiassuntoTask('niente'), null);

  const esito = normalizzaTask({
    date: '2026-03-12',
    tasks: [
      {
        id: 'task_9c41aa',
        title: 'Prep · Globex call, Thursday',
        kind: 'meeting_prep',
        quadrant: 'Q1',
        score: 92.4,
        due: '2026-03-12',
        person: 'Giulia Conti',
        why: 'Call with Globex in 20 minutes',
        done: false,
        meeting: { id: 'evt_5521', title: 'Globex call', start: '2026-03-12T10:30:00Z', minutes: 30, topic: 'Globex term sheet', attendees: [{ name: 'Giulia Conti', email: 'giulia.conti@globex.example' }, { name: '' }, 'x'] },
        unknown_field: { whatever: true },
      },
      { id: 'task_2', title: 'Reply · Giulia Conti, term sheet', kind: 'email_reply', quadrant: 'Q9', score: 300, due: 'presto', email: { from: 'giulia.conti@globex.example', subject: 'Term sheet markup', received: '2026-03-11T08:00:00Z', thread_id: 'thr_1' } },
      { id: 'task_3', title: 'Something new', kind: 'brand_new_kind' },
      { id: '../../etc/passwd', title: 'cattivo' },
      { title: 'senza id' },
      { id: 'task_4' },
      null,
    ],
  });
  assert.equal(esito.data, '2026-03-12');
  assert.equal(esito.task.length, 3);
  assert.equal(esito.scartati, 4);

  const [prep, risposta, nuovo] = esito.task;
  assert.equal(prep.tipo, 'meeting_prep');
  assert.equal(prep.punteggio, 92);
  assert.equal(prep.riunione.inizio, '2026-03-12T10:30:00.000Z');
  assert.deepEqual(prep.riunione.partecipanti, [{ nome: 'Giulia Conti', email: 'giulia.conti@globex.example' }]);
  assert.equal(risposta.quadrante, null);
  assert.equal(risposta.punteggio, null);
  assert.equal(risposta.scadenza, null);
  assert.deepEqual(risposta.email, { da: 'giulia.conti@globex.example', oggetto: 'Term sheet markup', ricevuta: '2026-03-11', thread: 'thr_1' });
  assert.equal(nuovo.tipo, 'altro');

  assert.throws(() => normalizzaTask({ nope: true }), (e) => e.tipo === 'formato');
  assert.throws(() => normalizzaTask(null), (e) => e.tipo === 'formato');
});

test('profilo: ruoli con quello vecchio sostituito, promesse, contatti, settimane', () => {
  const s = normalizzaProfilo({
    circle: 'active',
    facts: [
      { kind: 'role', value: 'Head of Partnerships', company: 'Acme', source: 'email signature', confidence: 0.88, valid_from: '2026-01-01', valid_to: null, superseded_by: null },
      { kind: 'role', value: 'Sales lead', company: 'Acme', source: 'crm', confidence: 0.85, valid_from: '2024-03-01', valid_to: '2025-12-31', superseded_by: 'Head of Partnerships' },
      { kind: 'works_at', value: 'Acme' },
    ],
    commitments: [{ text: 'Send the pilot proposal by Friday', by: 'Mario Rossi', due: '2026-03-13', source: 'recording', quote: 'we can send you the pilot proposal by Friday', open: true }],
    timeline: [{ when: '2026-03-10', source: 'email', title: 'Pilot, next steps' }, { when: 'boh', title: 'x' }],
    weekly_contacts: [0, 1, 3, 2, 'x', -1],
  });
  assert.equal(s.cerchia, 'active');
  assert.equal(s.ruoli.length, 2);
  assert.deepEqual(s.ruoli[1], { valore: 'Sales lead', azienda: 'Acme', fonte: 'crm', affidabilita: 0.85, da: '2024-03-01', a: '2025-12-31', sostituitoDa: 'Head of Partnerships' });
  assert.equal(s.promesse[0].aperta, true);
  assert.deepEqual(s.contatti, [{ quando: '2026-03-10', fonte: 'email', titolo: 'Pilot, next steps' }]);
  assert.deepEqual(s.settimane, [0, 1, 3, 2]);
  assert.equal(normalizzaProfilo({}), null);
  assert.equal(normalizzaProfilo('testo'), null);
});

test('i testi di SBK hanno sempre una lunghezza massima e niente caratteri di controllo', () => {
  const lungo = 'x'.repeat(5000);
  const s = analizzaScheda(`==========\n  ${lungo}\n==========\n`);
  assert.ok(s.nome.length <= 120);
  assert.equal(pulisci('a\x00b\x07c\r\nd'), 'abc\nd');
  const g = analizzaGiorno(`## TL;DR\n${lungo}\n`);
  assert.ok(g.sintesi.length <= 1200);
});
