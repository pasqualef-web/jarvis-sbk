// Prove del mattino secondo SBK (lib/sbk/mattino.mjs): riunioni di oggi e chi è nuovo, risposte da dare dalle persone
// vicine, impegni in scadenza, chi si raffredda. Persone inventate, nella forma dei dati di SBK vero.

import test from 'node:test';
import assert from 'node:assert/strict';
import { conoscenzaDaProfili } from '../lib/sbk/conoscenza.mjs';
import { memoriaDaRiassunto } from '../lib/sbk/memoria.mjs';
import { mattinoDaSbk, righeMattino } from '../lib/sbk/mattino.mjs';
import { giornoLocale, oraLocale } from '../lib/ore.mjs';

// le 9 del mattino nell'ora del PC: la prova vale in qualunque fuso
const ADESSO = new Date(2026, 10, 27, 9, 0);
const OGGI = giornoLocale(ADESSO);
const piu = (n) => new Date(Date.parse(`${OGGI}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const alle = (ore) => new Date(ADESSO.getTime() + ore * 3600000).toISOString();
const profilo = (id, nome, fatti) => ({ entity_id: id, entity_type: 'person', canonical_name: nome, updated_at: '2026-11-20', facts: fatti });
const impegno = (testo, record) => ({ attribute: 'relationship.commitment', value: testo, confidence: 0.9, source: { record_id: record } });

function sbk() {
  const memoria = memoriaDaRiassunto({
    generated: '2026-11-27T07:00:00Z',
    nodes: [
      { name: 'Giulia Conti', email: 'giulia.conti@globex.example', score: 72, email_msgs_sent: 5, last_contact: '2026-11-20T10:00:00Z' },
      { name: 'Tom Baker', email: 'tom.baker@acme.example', score: 9, email_msgs_sent: 1, last_contact: '2026-11-01T10:00:00Z' },
    ],
  });
  const conoscenza = conoscenzaDaProfili([
    profilo('k1', 'Giulia Conti', [{ attribute: 'contact.email', value: 'giulia.conti@globex.example', confidence: 0.9 }, impegno('Send the signed term sheet', 'c1'), impegno('Book the venue', 'c2')]),
    profilo('k2', 'Tom Baker', [{ attribute: 'contact.email', value: 'tom.baker@acme.example', confidence: 0.9 }, impegno('Share the pilot plan', 'c3'), impegno('Call back next month', 'c4'), impegno('Senza data', 'c5')]),
  ], new Map([
    ['c1', { stato: 'open', scadenza: piu(-2) }],
    ['c2', { stato: 'open', scadenza: piu(5) }],
    ['c3', { stato: 'open', scadenza: OGGI }],
    ['c4', { stato: 'open', scadenza: piu(1) }],
  ]), OGGI);
  return { memoria, conoscenza, rete: null, proprie: ['io@esempio.example'], nomiMiei: [] };
}

const riunioni = [
  { id: 'r1', titolo: 'Acme review', inizio: alle(3), minuti: 30, partecipanti: [{ nome: 'Tom Baker', email: 'tom.baker@acme.example' }, { nome: 'Ada Nuova', email: 'ada@altrove.example' }] },
  { id: 'r0', titolo: 'Globex call', inizio: alle(1), minuti: 30, partecipanti: [{ nome: 'Giulia Conti', email: 'giulia.conti@globex.example' }, { nome: 'Io', email: 'io@esempio.example' }] },
  { id: 'finita', titolo: 'Già finita', inizio: alle(-2), minuti: 30, partecipanti: [{ nome: 'Bea', email: 'bea@altrove.example' }] },
  { id: 'domani', titolo: 'Domani', inizio: alle(30), minuti: 30, partecipanti: [{ nome: 'Cleo', email: 'cleo@altrove.example' }] },
];
const bozze = [
  { id: 'b1', stato: 'pronta', persona: { nome: 'Giulia Conti', email: 'giulia.conti@globex.example' } },
  { id: 'b2', stato: 'pronta', persona: { nome: 'Tom Baker', email: 'tom.baker@acme.example' } },
  { id: 'b3', stato: 'pronta', persona: { nome: 'Giulia Conti', email: 'giulia.conti@globex.example' } },
  { id: 'b4', stato: 'inviata', persona: { nome: 'Ugo', email: 'ugo@altrove.example' } },
];
const raffreddamento = { righe: [
  { nome: 'Lucia Bianchi', cerchia: 'affinity', rapporto: 1.6, livello: 'tiepido' },
  { nome: 'Chiara Fontana', cerchia: 'inner', rapporto: 2.1, livello: 'freddo' },
  { nome: 'Paolo Riva', cerchia: 'sconosciuta', rapporto: 1.3, livello: 'tiepido' },
] };

test('il mattino secondo SBK: riunioni di oggi e chi è nuovo, risposte dalle persone vicine, impegni in scadenza, chi si raffredda', () => {
  const m = mattinoDaSbk({ riunioni, bozze, raffreddamento, sbk: sbk(), adesso: ADESSO });
  assert.deepEqual(m.voci.map((v) => [v.chiave, v.titolo]), [['riunioni', 'Riunioni'], ['rispondere', 'Da rispondere'], ['impegni', 'Impegni, 1 scaduto'], ['relazioni', 'Si raffreddano']]);
  // le riunioni di oggi non finite (non quella finita né quella di domani), dalla prima; tu non sei «nuovo»
  assert.equal(m.voci[0].testo, `2 riunioni oggi, la prima alle ${oraLocale(new Date(alle(1)))} («Globex call»). Nuova per te: Ada Nuova.`);
  // tre risposte da dare, due da Giulia (cerchia stretta): si contano le risposte, la persona si nomina una volta
  assert.equal(m.voci[1].testo, '3 risposte da dare, di cui 2 da persone vicine: Giulia Conti (cerchia stretta).');
  // prima gli impegni di oggi e dei prossimi due giorni, poi gli scaduti; non quello fra cinque giorni né quello senza data
  assert.equal(m.voci[2].testo, `Tom Baker, «Share the pilot plan» entro oggi; Tom Baker, «Call back next month» entro domani; Giulia Conti, «Send the signed term sheet» scaduto il ${piu(-2)}.`);
  // chi si raffredda, prima i freddi; una cerchia che non si conosce non si scrive
  assert.equal(m.voci[3].testo, 'Chiara Fontana (cerchia stretta), Lucia Bianchi (cerchia di affinità) e Paolo Riva.');
  assert.deepEqual(righeMattino(m, OGGI), [
    `Il mattino secondo SBK (${OGGI}):`,
    `- Riunioni: ${m.voci[0].testo}`,
    `- Da rispondere: ${m.voci[1].testo}`,
    `- Impegni, 1 scaduto: ${m.voci[2].testo}`,
    `- Si raffreddano: ${m.voci[3].testo}`,
  ]);
});

test('il mattino: solo quello che c\'è; con tutti noti lo dice; niente da dire è null', () => {
  // solo la riunione con Giulia, che conosci: lo dice; una risposta da una persona non vicina
  const soloGiulia = mattinoDaSbk({ riunioni: [riunioni[1]], bozze: [bozze[1]], sbk: sbk(), adesso: ADESSO });
  assert.deepEqual(soloGiulia.voci.map((v) => v.testo), [
    `1 riunione oggi, alle ${oraLocale(new Date(alle(1)))} («Globex call»). Chi c'è lo conosci già, secondo SBK.`,
    '1 risposta da dare.',
    `Tom Baker, «Share the pilot plan» entro oggi; Tom Baker, «Call back next month» entro domani; Giulia Conti, «Send the signed term sheet» scaduto il ${piu(-2)}.`,
  ]);
  // senza SBK: le riunioni senza giudizio su chi c'è, e il resto da quello che c'è
  const senza = mattinoDaSbk({ riunioni: [riunioni[1]], bozze: [], raffreddamento: { righe: [] }, sbk: {}, adesso: ADESSO });
  assert.deepEqual(senza.voci.map((v) => v.chiave), ['riunioni']);
  assert.match(senza.voci[0].testo, /^1 riunione oggi, alle \d\d:\d\d \(«Globex call»\)\.$/);
  // niente: null, e la riga per il cervello lo dice
  assert.equal(mattinoDaSbk({ adesso: ADESSO }), null);
  assert.equal(mattinoDaSbk({ riunioni: [riunioni[2], riunioni[3], null, { titolo: 'senza inizio' }], bozze: [bozze[3], { stato: 'pronta' }], raffreddamento: null, sbk: {}, adesso: ADESSO }), null);
  assert.deepEqual(righeMattino(null, OGGI), [`Il mattino secondo SBK (${OGGI}): niente da dire per oggi.`]);
  // tanti nomi: i primi cinque e quanti altri
  const tanti = mattinoDaSbk({ raffreddamento: { righe: ['A', 'B', 'C', 'D', 'E', 'F', 'G'].map((n) => ({ nome: n, livello: 'tiepido' })) }, adesso: ADESSO });
  assert.equal(tanti.voci[0].testo, 'A, B, C, D, E e altre 2.');
});

test('il mattino: le persone e gli impegni contati giusti (omonimi, doppioni, tu, scaduti vecchi), singolari, e i calcoli delle riunioni riusati', () => {
  const dati = sbk();
  // una sola risposta, da una persona vicina; due omonimi in memoria senza email non sono «vicini» a caso
  dati.memoria = memoriaDaRiassunto({ nodes: [
    { name: 'Giulia Conti', email: 'giulia.conti@globex.example', score: 72, email_msgs_sent: 5, last_contact: '2026-11-20T10:00:00Z' },
    { name: 'Anna Verdi', email: 'anna.verdi@uno.example', score: 90, email_msgs_sent: 5, last_contact: '2026-11-20T10:00:00Z' },
    { name: 'Anna Verdi', email: 'anna.verdi@due.example', score: 5, email_msgs_sent: 1, last_contact: '2026-11-01T10:00:00Z' },
  ] });
  assert.equal(mattinoDaSbk({ bozze: [bozze[0]], sbk: dati, adesso: ADESSO }).voci[0].testo, '1 risposta da dare, da una persona vicina: Giulia Conti (cerchia stretta).');
  assert.equal(mattinoDaSbk({ bozze: [bozze[0], bozze[2]], sbk: dati, adesso: ADESSO }).voci[0].testo, '2 risposte da dare, tutte da persone vicine: Giulia Conti (cerchia stretta).');
  assert.equal(mattinoDaSbk({ bozze: [{ stato: 'pronta', persona: { nome: 'Anna Verdi' } }], sbk: dati, adesso: ADESSO }).voci[0].testo, '1 risposta da dare.');
  // due persone nuove con lo stesso nome ed email diverse sono due; la stessa due volte è una; «SBK non ha ancora preparato»
  const r = { id: 'r', titolo: 'Pranzo', inizio: alle(2), minuti: 60, partecipanti: [
    { nome: 'Leo Neri', email: 'leo@uno.example' }, { nome: 'Leo Neri', email: 'leo@due.example' }, { nome: 'Leo Neri', email: 'LEO@uno.example' },
  ] };
  assert.equal(mattinoDaSbk({ riunioni: [r], sbk: dati, mancano: ['la rete'], adesso: ADESSO }).voci[0].testo,
    `1 riunione oggi, alle ${oraLocale(new Date(alle(2)))} («Pranzo»). Nuove per te: Leo Neri e Leo Neri. SBK non ha ancora preparato la rete: potrebbero non esserlo.`);
  // se la riunione porta già il suo «sbk» (riunioniConSbk), si usa quello
  const giaFatta = { ...r, sbk: { persone: [{ nome: 'Già Calcolata', email: 'x@y.example', come: 'nuova' }], conti: { nuova: 1 } } };
  assert.match(mattinoDaSbk({ riunioni: [giaFatta], sbk: dati, adesso: ADESSO }).voci[0].testo, /Nuova per te: Già Calcolata\.$/);
  // impegni: lo stesso in più profili una volta; il tuo profilo no; scaduti da più di 30 giorni no; «e un altro»
  dati.conoscenza = conoscenzaDaProfili([
    profilo('a', 'Giulia Conti', [{ attribute: 'contact.email', value: 'giulia.conti@globex.example', confidence: 0.9 }, impegno('Send the deck', 'd1'), impegno('Old one', 'd9')]),
    profilo('b', 'Marco Ferri', [{ attribute: 'contact.email', value: 'marco.ferri@globex.example', confidence: 0.9 }, impegno('Send the deck', 'd1'), impegno('Review', 'd2'), impegno('Sign', 'd3')]),
    profilo('c', 'Persona Di Prova', [{ attribute: 'contact.email', value: 'io@esempio.example', confidence: 0.9 }, impegno('Mio', 'd4')]),
  ], new Map([['d1', { scadenza: OGGI }], ['d9', { scadenza: piu(-31) }], ['d2', { scadenza: piu(1) }], ['d3', { scadenza: piu(2) }], ['d4', { scadenza: OGGI }]]), OGGI);
  const solo = mattinoDaSbk({ sbk: dati, adesso: ADESSO }).voci[0];
  assert.deepEqual(solo, { chiave: 'impegni', titolo: 'Impegni in scadenza', testo: `Giulia Conti, «Send the deck» entro oggi; Marco Ferri, «Review» entro domani; Marco Ferri, «Sign» entro il ${piu(2)}.` });
  dati.conoscenza.profili[0].impegni.push({ titolo: 'Call', scadenza: piu(2) });
  assert.match(mattinoDaSbk({ sbk: dati, adesso: ADESSO }).voci[0].testo, /\(e un altro\)\.$/);
  // una persona che si raffredda: al singolare; una cerchia che non è una chiave di SBK non si scrive
  assert.deepEqual(mattinoDaSbk({ raffreddamento: { righe: [{ nome: 'Chiara Fontana', cerchia: 'constructor', livello: 'freddo' }] }, adesso: ADESSO }).voci[0],
    { chiave: 'relazioni', titolo: 'Si raffredda', testo: 'Chiara Fontana.' });
});
