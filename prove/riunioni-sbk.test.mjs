// Prove di SBK nelle riunioni di «Oggi» (lib/sbk/riunioni.mjs): per ogni partecipante come lo conosci, cerchia, ultimo
// contatto, azienda; chi fra loro si conosce già. Memoria, conoscenza e rete inventate, nella forma di SBK vero.

import test from 'node:test';
import assert from 'node:assert/strict';
import { conoscenzaDaProfili } from '../lib/sbk/conoscenza.mjs';
import { memoriaDaRiassunto } from '../lib/sbk/memoria.mjs';
import { reteDaGrafo } from '../lib/sbk/rete.mjs';
import { importaBrief } from '../lib/fonti.mjs';
import { apriDati } from '../lib/dati.mjs';
import { briefDaSbk, riunioniConSbk, sbkDellaRiunione } from '../lib/sbk/riunioni.mjs';
import { cartellaTemporanea, orologioFinto } from './aiuti.mjs';

const OGGI = '2026-11-27';
const IO = 'io@esempio.example';
const legame = (source, target, altro = {}) => ({ source, target, weight: 1, email_msgs: 0, email_co_msgs: 0, cal_events: 0, tactiq_meetings: 0, slack_msgs: 0, ...altro });
const profilo = (id, nome, fatti) => ({ entity_id: id, entity_type: 'person', canonical_name: nome, updated_at: '2026-11-20', facts: fatti });

/**
 * La memoria (il riassunto di SBK: i contatti con te): Giulia, Emma (vista in riunione), tu, due Marco Rossi omonimi.
 * La conoscenza: Giulia (Globex, e un secondo indirizzo), Lucia (solo l'azienda), Pietro (un'email con te).
 * La rete: tu scrivi a Giulia; Giulia vede Emma e Marco Ferri; Sara e Ugo si vedono fra loro, da te non arriva niente;
 * un tuo secondo nodo con un'altra email.
 */
function sbk() {
  const memoria = memoriaDaRiassunto({
    generated: '2026-11-27T08:00:00Z',
    nodes: [
      { name: 'Giulia Conti', email: 'giulia.conti@globex.example', score: 72, email_msgs_sent: 5, last_contact: '2026-11-20T10:00:00Z' },
      { name: 'Emma Clarke', email: 'emma.clarke@globex.example', score: 31, cal_events: 2, last_contact: '2026-10-01T10:00:00Z' },
      { name: 'Persona Di Prova', email: IO, score: 99, email_msgs_sent: 3, last_contact: '2026-11-26T10:00:00Z' },
      { name: 'Marco Rossi', email: 'marco.rossi@uno.example', score: 20, email_msgs_sent: 1, last_contact: '2026-11-01T10:00:00Z' },
      { name: 'Marco Rossi', email: 'marco.rossi@due.example', score: 18, email_msgs_sent: 1, last_contact: '2026-11-02T10:00:00Z' },
    ],
  });
  const conoscenza = conoscenzaDaProfili([
    profilo('k1', 'Giulia Conti', [
      { attribute: 'contact.email', value: 'giulia.conti@globex.example', confidence: 0.9 },
      { attribute: 'contact.email', value: 'g.conti@altro.example', confidence: 0.8 },
      { attribute: 'employment.company', value: 'Globex', confidence: 0.9 },
      { attribute: 'employment.title', value: 'CFO', confidence: 0.3 },
      { attribute: 'relationship.commitment', value: 'Send the signed term sheet', confidence: 0.9, source: { record_id: 'c1' } },
    ]),
    profilo('k2', 'Lucia Bianchi', [
      { attribute: 'contact.email', value: 'lucia.bianchi@mail.example', confidence: 0.9 },
      { attribute: 'employment.company', value: 'Contoso', confidence: 0.9 },
    ]),
    profilo('k3', 'Pietro Sala', [
      { attribute: 'contact.email', value: 'pietro.sala@mail.example', confidence: 0.9 },
      { attribute: 'communication.email_last_contact', value: '2026-09-15' },
    ]),
  ], new Map([['c1', { stato: 'open', scadenza: '2026-12-01' }]]), OGGI, '2026-11-27T08:00:00Z');
  const rete = reteDaGrafo({
    nodes: [
      { person_id: 'p_owner', name: 'Persona Di Prova', email: IO, score: 100 },
      { person_id: 'p_io2', name: 'Persona Di Prova', email: 'alias.mio@esempio.example', score: 100 },
      { person_id: 'p1', name: 'Giulia Conti', email: 'giulia.conti@globex.example', score: 72, community: 0 },
      { person_id: 'p2', name: 'Emma Clarke', email: 'emma.clarke@globex.example', score: 31, community: 0 },
      { person_id: 'p3', name: 'Marco Ferri', email: 'marco.ferri@globex.example', score: 20, community: 0 },
      { person_id: 'p10', name: 'Sara Gallo', email: 'sara.gallo@contoso.example', score: 25, community: 2 },
      { person_id: 'p11', name: 'Ugo Neri', email: 'ugo.neri@contoso.example', score: 12, community: 2 },
    ],
    edges: [
      legame('p_owner', 'p1', { weight: 9, email_msgs: 9 }),
      legame('p1', 'p2', { weight: 6, cal_events: 3 }),
      legame('p1', 'p3', { weight: 2, cal_events: 1 }),
      legame('p2', 'p3', { weight: 1, email_co_msgs: 2 }),
      legame('p10', 'p11', { weight: 4, cal_events: 2 }),
    ],
  }, { email: [IO, 'alias.mio@esempio.example'] });
  return { memoria, conoscenza, rete, proprie: [IO], nomiMiei: ['persona di prova'] };
}

const riunione = (partecipanti, id = 'r1') => ({ id, titolo: 'Globex call', partecipanti });
const come = (s) => s.persone.map((p) => [p.nome, p.come, p.tramite?.nome ?? null]);

test('come conosci chi c\'è: un legame o contatti con te, attraverso qualcuno, SBK ne sa qualcosa, nuova per te', () => {
  const s = sbkDellaRiunione(riunione([
    { nome: 'Giulia Conti', email: 'giulia.conti@globex.example' },
    { nome: 'Emma Clarke', email: 'EMMA.CLARKE@globex.example ' },
    { nome: 'Marco Ferri', email: 'marco.ferri@globex.example' },
    { nome: 'Lucia Bianchi', email: 'lucia.bianchi@mail.example' },
    { nome: 'Sara Gallo', email: 'sara.gallo@contoso.example' },
    { nome: 'Pietro Sala', email: 'pietro.sala@mail.example' },
    { nome: 'Ada Nuova', email: 'ada@altrove.example' },
  ]), sbk());
  assert.deepEqual(come(s), [
    ['Giulia Conti', 'diretta', null], // un legame nella rete
    ['Emma Clarke', 'diretta', null], // nella rete solo attraverso Giulia, ma la memoria ha le vostre riunioni
    ['Marco Ferri', 'tramite', 'Giulia Conti'], // nessun contatto con te: il primo della strada più forte
    ['Lucia Bianchi', 'nota', null], // solo la conoscenza, senza contatti
    ['Sara Gallo', 'nota', null], // nella rete, ma da te non arriva nessuna strada
    ['Pietro Sala', 'diretta', null], // la conoscenza ha un'email con te
    ['Ada Nuova', 'nuova', null],
  ]);
  assert.deepEqual(s.persone[0], { nome: 'Giulia Conti', email: 'giulia.conti@globex.example', come: 'diretta', tramite: null, cerchia: 'inner', ultimoContatto: '2026-11-20', azienda: 'Globex' });
  assert.deepEqual(s.persone[2].tramite, { nome: 'Giulia Conti', email: 'giulia.conti@globex.example', azienda: null });
  assert.equal(s.persone[1].email, 'emma.clarke@globex.example');
  // l'ultimo contatto dalla conoscenza, quando la memoria non la tiene
  assert.equal(s.persone[5].ultimoContatto, '2026-09-15');
  assert.deepEqual(s.conti, { diretta: 3, tramite: 1, nota: 2, nuova: 1 });
  // fra loro, dal più forte: Giulia ed Emma, Giulia e Marco, Emma e Marco (Sara e Ugo: Ugo non c'è)
  assert.deepEqual(s.fraLoro.map((l) => [l.a.nome, l.b.nome, l.legame.riunioni, l.legame.inCopia]),
    [['Giulia Conti', 'Emma Clarke', 3, 0], ['Giulia Conti', 'Marco Ferri', 1, 0], ['Emma Clarke', 'Marco Ferri', 0, 2]]);
});

test('tu non ci sei: per email (anche maiuscola o di un tuo nodo nella rete), per nome, o ritrovato per nome con la tua email', () => {
  const tu = [
    { nome: 'Persona Di Prova', email: 'IO@esempio.example' },
    { nome: 'Io', email: 'alias.mio@esempio.example' },
    { nome: 'persona di prova' },
  ];
  assert.equal(sbkDellaRiunione(riunione(tu), sbk()), null);
  // senza i tuoi nomi: per nome ti ritrova la memoria, con la tua email
  assert.equal(sbkDellaRiunione(riunione([{ nome: 'Persona Di Prova' }]), { ...sbk(), nomiMiei: [] }), null);
  // senza le tue email nella configurazione di SBK: le email dei tuoi nodi nella rete
  assert.equal(sbkDellaRiunione(riunione([{ nome: 'X', email: IO }]), { ...sbk(), proprie: [], nomiMiei: [] }), null);
  assert.equal(sbkDellaRiunione(riunione([]), sbk()), null);
  assert.equal(sbkDellaRiunione({}, sbk()), null);
  assert.equal(sbkDellaRiunione(riunione([{ nome: '', email: null }, null, 'x']), sbk()), null);
});

test('per nome solo se il nome è di una persona sola; un secondo indirizzo; la stessa persona due volte è una riga', () => {
  // due Marco Rossi in memoria: senza email non si sceglie a caso
  const omonimi = sbkDellaRiunione(riunione([{ nome: 'Marco Rossi' }]), sbk());
  assert.deepEqual(omonimi.persone, [{ nome: 'Marco Rossi', email: null, come: 'nuova', tramite: null, cerchia: null, ultimoContatto: null, azienda: null }]);
  // con l'email, quello giusto
  assert.equal(sbkDellaRiunione(riunione([{ nome: 'Marco Rossi', email: 'marco.rossi@due.example' }]), sbk()).persone[0].ultimoContatto, '2026-11-02');
  // solo per nome, una persona sola nella rete: si ritrova, con la sua email
  assert.deepEqual(come(sbkDellaRiunione(riunione([{ nome: 'Marco Ferri' }]), sbk())), [['Marco Ferri', 'tramite', 'Giulia Conti']]);
  // Giulia invitata con il secondo indirizzo, che sa solo la conoscenza: memoria e rete la ritrovano con il primo
  const seconda = sbkDellaRiunione(riunione([{ nome: 'G. Conti', email: 'g.conti@altro.example' }]), sbk()).persone[0];
  assert.deepEqual([seconda.nome, seconda.email, seconda.come, seconda.cerchia], ['Giulia Conti', 'g.conti@altro.example', 'diretta', 'inner']);
  // la stessa persona con e senza email, o due volte con la stessa: una riga sola
  const doppia = sbkDellaRiunione(riunione([
    { nome: 'Giulia Conti', email: 'giulia.conti@globex.example' },
    { nome: 'Giulia Conti' },
    { nome: 'Giulia', email: 'Giulia.Conti@globex.example' },
  ]), sbk());
  assert.deepEqual([doppia.persone.length, doppia.conti.diretta], [1, 1]);
  // senza niente da SBK: tutti nuovi; con una rete senza di te, chi c'è nel grafo è «nota»
  assert.deepEqual(sbkDellaRiunione(riunione([{ nome: 'Ada', email: 'ada@altrove.example' }]), {}).conti, { diretta: 0, tramite: 0, nota: 0, nuova: 1 });
  const senzaTe = reteDaGrafo({ nodes: [{ person_id: 'p1', name: 'Giulia Conti', email: 'giulia.conti@globex.example', score: 5 }], edges: [] }, {});
  assert.deepEqual(come(sbkDellaRiunione(riunione([{ nome: 'Giulia Conti', email: 'giulia.conti@globex.example' }]), { rete: senzaTe })), [['Giulia Conti', 'nota', null]]);
});

test('le riunioni per /api/tutto: «sbk» si tiene finché niente cambia, anche con letture vuote; una riunione rotta non tocca le altre', () => {
  const dati = sbk();
  const riunioni = [riunione([{ nome: 'Marco Ferri', email: 'marco.ferri@globex.example' }]), riunione([{ nome: 'Persona Di Prova', email: IO }], 'r2')];
  const prima = riunioniConSbk(riunioni, dati);
  assert.equal(prima[0].sbk.persone[0].come, 'tramite');
  assert.equal('sbk' in prima[1], false, 'solo tu: niente');
  assert.equal(riunioniConSbk(riunioni, dati)[0].sbk, prima[0].sbk, 'la stessa, senza ricalcolare');
  // memoria e conoscenza assenti: oggetti nuovi a ogni lettura, ma contano come «niente», e la tenuta tiene
  const soloRete = () => ({ memoria: { persone: [], errore: 'x' }, conoscenza: { profili: [], assente: true }, rete: dati.rete, proprie: [IO], nomiMiei: [] });
  const a = riunioniConSbk(riunioni, soloRete());
  assert.equal(riunioniConSbk(riunioni, soloRete())[0].sbk, a[0].sbk);
  // cambia la rete, chi sei o chi c'è: si ricalcola
  const altra = reteDaGrafo({ nodes: [{ person_id: 'p_owner', name: 'Io', email: IO, score: 100 }, { person_id: 'p3', name: 'Marco Ferri', email: 'marco.ferri@globex.example', score: 50 }], edges: [] }, { email: [IO] });
  assert.equal(riunioniConSbk(riunioni, { ...dati, rete: altra })[0].sbk.persone[0].come, 'nota');
  assert.notEqual(riunioniConSbk(riunioni, { ...dati, nomiMiei: ['altro'] })[0].sbk, prima[0].sbk);
  const conEmma = [{ ...riunioni[0], partecipanti: [...riunioni[0].partecipanti, { nome: 'Emma Clarke', email: 'emma.clarke@globex.example' }] }];
  assert.equal(riunioniConSbk(conEmma, dati)[0].sbk.persone.length, 2);
  // una riunione che non si legge resta senza, le altre no
  const rotta = { id: 'r3', get partecipanti() { throw new Error('rotta'); } };
  const conRotta = riunioniConSbk([null, rotta, riunioni[0]], dati);
  assert.deepEqual([conRotta[0], conRotta[1], Boolean(conRotta[2].sbk)], [null, rotta, true]);
  // senza SBK: le riunioni come sono, lo stesso elenco
  assert.equal(riunioniConSbk(riunioni, { memoria: null, conoscenza: null, rete: null, proprie: [] }), riunioni);
  assert.equal(riunioniConSbk(riunioni, { memoria: { persone: [] }, conoscenza: { profili: [] }, rete: { assente: true }, proprie: [] }), riunioni);
});

test('per il cervello, prima del brief: chi c\'è in righe di testo e la bozza del brief, già compilata e accettata da «brief»', (t) => {
  const r = riunione([
    { nome: 'Persona Di Prova', email: IO },
    { nome: 'Giulia Conti', email: 'giulia.conti@globex.example' },
    { nome: 'Marco Ferri', email: 'marco.ferri@globex.example' },
    { nome: 'Ada Nuova', email: 'ada@altrove.example' },
  ]);
  const { righe, bozza } = briefDaSbk(r, sbk());
  assert.deepEqual(righe, [
    'Chi c\'è, secondo SBK: 3 persone (1 la conosci, 1 attraverso altri, 1 nuova per te).',
    '- Giulia Conti <giulia.conti@globex.example>: la conosci · cerchia stretta · ultimo contatto 2026-11-20 · Globex',
    '  Ruolo: CFO (poco sicuro)',
    '  Impegno aperto: Send the signed term sheet (entro il 2026-12-01)',
    '- Marco Ferri <marco.ferri@globex.example>: attraverso Giulia Conti',
    '- Ada Nuova <ada@altrove.example>: nuova per te, SBK non ne sa niente',
    'Fra loro: Giulia Conti e Marco Ferri si sono visti 1 volta.',
  ]);
  const vuota = { azienda: null, ruolo: null, ultimoContatto: null, promesse: [], note: null };
  assert.deepEqual(bozza, {
    conSbk: true,
    partecipanti: [
      { nome: 'Giulia Conti', email: 'giulia.conti@globex.example', azienda: 'Globex', ruolo: 'CFO', ultimoContatto: '2026-11-20', promesse: ['Send the signed term sheet (entro il 2026-12-01)'], note: null },
      { nome: 'Marco Ferri', email: 'marco.ferri@globex.example', ...vuota },
      { nome: 'Ada Nuova', email: 'ada@altrove.example', ...vuota },
    ],
    punti: null,
  });
  // la bozza passa il controllo di «brief» così com'è, e il brief ricorda che è partito da SBK
  const orologio = orologioFinto('2026-11-27T09:00:00Z');
  const dati = apriDati(cartellaTemporanea(t), { orologio });
  dati.salvaRiunioni([{ ...r, inizio: '2026-11-27T10:00:00.000Z', minuti: 30 }]);
  assert.deepEqual(importaBrief(dati, 'r1', JSON.parse(JSON.stringify(bozza)), orologio(), { conSbk: true }), { partecipanti: 3 });
  const brief = dati.leggiRiunioni()[0].brief;
  assert.deepEqual([brief.provvisorio, brief.conSbk, brief.partecipanti[0].promesse, brief.partecipanti[2].ruolo], [true, true, ['Send the signed term sheet (entro il 2026-12-01)'], null]);
  // «con SBK» vale solo se lo dicono il file E chi chiama (che ha controllato SBK): il file da solo non basta
  importaBrief(dati, 'r1', bozza, orologio());
  assert.equal('conSbk' in dati.leggiRiunioni()[0].brief, false, 'il file da solo non basta');
  importaBrief(dati, 'r1', { ...bozza, conSbk: 'sì' }, orologio(), { conSbk: true });
  assert.equal('conSbk' in dati.leggiRiunioni()[0].brief, false, 'solo true vale');
  importaBrief(dati, 'r1', { ...bozza, conSbk: false }, orologio(), { conSbk: true });
  assert.equal('conSbk' in dati.leggiRiunioni()[0].brief, false);
  // al massimo 3 impegni da SBK: nel brief ne stanno 5, gli altri posti sono per quelli che il cervello trova nelle fonti
  const tanti = sbk();
  tanti.conoscenza = conoscenzaDaProfili([profilo('k9', 'Ada Nuova', [
    { attribute: 'contact.email', value: 'ada@altrove.example', confidence: 0.9 },
    { attribute: 'employment.company', value: 'Initech', confidence: 0.9, source: { source_type: 'jarvis' } },
    ...[1, 2, 3, 4].map((n) => ({ attribute: 'relationship.commitment', value: `Impegno ${n}`, confidence: 0.9, source: { record_id: `i${n}` } })),
  ])], new Map(), OGGI);
  const conTanti = briefDaSbk(riunione([{ nome: 'Ada Nuova', email: 'ada@altrove.example' }]), tanti);
  assert.deepEqual(conTanti.bozza.partecipanti[0].promesse, ['Impegno 1', 'Impegno 2', 'Impegno 3']);
  assert.match(conTanti.righe[1], /: SBK la conosce, ma niente contatti con te · Initech \(da Jarvis\)$/);
  assert.equal(conTanti.bozza.partecipanti[0].azienda, 'Initech', 'nella bozza il valore, senza la nota');
  // solo tu; SBK che non sa niente di nessuno
  assert.deepEqual(briefDaSbk(riunione([{ nome: 'Io', email: IO }]), sbk()), { righe: ['Chi c\'è, secondo SBK: nella riunione non c\'è nessuno oltre a te.'], bozza: { conSbk: false, partecipanti: [], punti: null } });
  const ignoti = briefDaSbk(riunione([{ nome: 'Ada', email: 'ada@altrove.example' }, { nome: 'Bea' }]));
  assert.deepEqual([ignoti.righe[0], ignoti.bozza.conSbk], ['Chi c\'è, secondo SBK: 2 persone (2 nuove per te).', false]);
});
