// Prove di «di cosa si occupa ognuno» (lib/sbk/occupazioni.mjs): una funzione pura sul registro per SBK.
// Persone, aziende, canali e riunioni INVENTATI. Il registro si costruisce come lo scrive davvero Jarvis
// (`normalizzaStorico`, la stessa strada di `fonte slack|posta|calendario` e `fonte storico`), più qualche voce a mano
// per i casi limite.

import test from 'node:test';
import assert from 'node:assert/strict';
import { diCosaSiOccupa } from '../lib/sbk/occupazioni.mjs';
import { normalizzaStorico } from '../lib/sbk/ingresso.mjs';

const ADESSO = new Date(2026, 2, 12, 10, 0, 0);
const GIORNO = 86400000;
const fa = (giorni) => new Date(ADESSO.getTime() - giorni * GIORNO).toISOString();

const IO = { nome: 'Anna Verdi', email: 'anna@acme.example' };
const MARIO = { nome: 'Mario Rossi', email: 'mario@acme.example' };
const GIULIA = { nome: 'Giulia Conti', email: 'giulia@globex.example' };
const LUCA = { nome: 'Luca Bianchi', email: 'luca@acme.example' };

let numero = 0;
const slack = (titolo, persone, giorni = 1, verso = 'ricevuto') => ({ id: `C0${(numero += 1)}:17000000${numero}.000100`, fonte: 'slack', quando: fa(giorni), verso, persone, titolo });
const email = (oggetto, persone, giorni = 1, verso = 'ricevuto') => ({ id: `<m${(numero += 1)}@acme.example>`, fonte: 'gmail', quando: fa(giorni), verso, persone, titolo: oggetto });
const riunione = (titolo, partecipanti, giorni = 1) => ({ id: `r${(numero += 1)}@google.com`, titolo, inizio: fa(giorni), minuti: 30, partecipanti });
const registro = ({ messaggi = [], riunioni = [] }) => {
  const r = normalizzaStorico({ messaggi, riunioni }, ADESSO);
  return { interazioni: r.interazioni, persone: r.persone };
};

test('i canali di Slack che tornano vincono; i messaggi diretti e i gruppi non sono un tema', () => {
  const reg = registro({
    messaggi: [
      slack('#progetto-orione', [MARIO], 1), slack('#progetto-orione', [MARIO], 2), slack('#progetto-orione', [MARIO], 3),
      slack('#generale', [MARIO], 4), slack('#generale', [MARIO], 5),
      slack('Messaggio diretto', [MARIO], 1), slack('Messaggio diretto', [MARIO], 2), slack('Messaggio diretto', [MARIO], 3), slack('Messaggio diretto', [MARIO], 4),
      slack('Gruppo', [MARIO, GIULIA], 1), slack('Gruppo', [MARIO, GIULIA], 2),
    ],
  });
  const [mario, giulia] = diCosaSiOccupa(reg, { io: IO });
  assert.equal(mario.nome, 'Mario Rossi');
  assert.equal(mario.email, 'mario@acme.example');
  assert.equal(mario.contatti, 11);
  assert.deepEqual(mario.temi.map((t) => [t.tipo, t.testo, t.volte]), [['canale', '#progetto-orione', 3], ['canale', '#generale', 2]]);
  assert.equal(mario.temi[0].ultima, fa(1));
  // Giulia c'è (2 contatti), ma solo nei gruppi: nessun tema
  assert.equal(giulia.nome, 'Giulia Conti');
  assert.equal(giulia.contatti, 2);
  assert.deepEqual(giulia.temi, []);
});

test('le riunioni e gli oggetti delle email: le risposte e gli inoltri vanno con l\'originale, si mostra il testo più recente', () => {
  const reg = registro({
    messaggi: [
      email('Preventivo Orione', [GIULIA], 6),
      email('Re: Preventivo Orione', [GIULIA], 5, 'inviato'),
      email('R: RE: preventivo  orione', [GIULIA], 4),
      email('Fwd: Fw: I: Preventivo Orione v2', [GIULIA], 3),
      email('I: Preventivo ORIONE', [GIULIA], 2),
      email('Re:', [GIULIA], 2),
    ],
    riunioni: [
      riunione('Revisione progetto Orione', [IO, GIULIA], 7), riunione('Revisione progetto Orione', [IO, GIULIA], 14),
      riunione('Allineamento commerciale', [IO, GIULIA], 3),
    ],
  });
  const [giulia] = diCosaSiOccupa(reg, { io: IO });
  assert.equal(giulia.contatti, 9);
  assert.deepEqual(giulia.temi.map((t) => [t.tipo, t.testo, t.volte]), [
    ['oggetto', 'Preventivo ORIONE', 4],
    ['riunione', 'Revisione progetto Orione', 2],
  ], 'gli oggetti senza «Re:», «R:», «Fwd:», «I:», insieme; «Re:» da solo non è un tema; visti una volta scartati');
  assert.equal(giulia.temi[0].ultima, fa(2));
  assert.equal(giulia.temi[1].ultima, fa(7));
});

test('la persona stessa non c\'è: per email anche in maiuscolo, per nome, per la chiave con il solo nome', () => {
  const reg = registro({
    messaggi: [slack('#progetto-orione', [{ nome: 'Anna Verdi', email: 'ANNA@ACME.EXAMPLE' }, MARIO], 1), slack('#progetto-orione', [{ nome: 'anna verdi' }, MARIO], 2)],
    riunioni: [riunione('Revisione', [{ email: 'Anna@Acme.Example' }, MARIO], 3)],
  });
  const nomi = (io) => diCosaSiOccupa(reg, { io }).map((p) => p.nome);
  assert.deepEqual(nomi({ email: 'Anna@acme.example', nome: 'Anna Verdi' }), ['Mario Rossi']);
  assert.deepEqual(nomi({ nomi: ['Anna Verdi'], email: ['anna@acme.example'] }), ['Mario Rossi'], 'anche nella forma di ioDaiConnettori');
  // senza `io`, la persona stessa è una persona come le altre
  assert.ok(nomi(null).includes('Anna Verdi'));
});

test('chi è scritto solo con il nome conta con la sua email, se la stessa persona è nota anche con quella', () => {
  const reg = registro({
    messaggi: [slack('#progetto-orione', [{ nome: 'Mario Rossi' }], 1), slack('#progetto-orione', [MARIO], 2), slack('#vendite', [{ nome: 'Paolo Neri' }], 3)],
  });
  const tutte = diCosaSiOccupa(reg, { io: IO });
  assert.equal(tutte.length, 2);
  assert.deepEqual(tutte[0], { nome: 'Mario Rossi', email: 'mario@acme.example', contatti: 2, temi: [{ tipo: 'canale', testo: '#progetto-orione', volte: 2, ultima: fa(1) }] });
  assert.deepEqual(tutte[1], { nome: 'Paolo Neri', email: null, contatti: 1, temi: [{ tipo: 'canale', testo: '#vendite', volte: 1, ultima: fa(3) }] }, 'un tema visto una volta resta se non ce ne sono di più forti');
});

test('i tetti: al massimo N persone, le più presenti, e al massimo N temi ciascuna', () => {
  const messaggi = [];
  const persone = Array.from({ length: 15 }, (_, i) => ({ nome: `Persona ${String(i + 1).padStart(2, '0')}`, email: `p${i + 1}@globex.example` }));
  persone.forEach((p, i) => {
    for (let v = 0; v <= i; v += 1) messaggi.push(slack(`#canale-${(v % 5) + 1}`, [p], (v % 20) + 1));
  });
  const reg = registro({ messaggi });
  const base = diCosaSiOccupa(reg, { io: IO });
  assert.equal(base.length, 12, 'di base 12 persone');
  assert.equal(base[0].nome, 'Persona 15');
  assert.equal(base[0].contatti, 15);
  assert.ok(base.every((p) => p.temi.length <= 3), 'di base 3 temi');
  assert.deepEqual(base[0].temi.map((t) => t.volte), [3, 3, 3]);
  const pochi = diCosaSiOccupa(reg, { io: IO, massimoPersone: 2, massimoTemi: 1 });
  assert.deepEqual(pochi.map((p) => [p.nome, p.temi.length]), [['Persona 15', 1], ['Persona 14', 1]]);
  // tetti senza senso: si torna a quelli di base
  assert.equal(diCosaSiOccupa(reg, { io: IO, massimoPersone: -1, massimoTemi: 'tre' }).length, 12);
});

test('a parità di volte vince il tema più recente', () => {
  const reg = registro({
    messaggi: [slack('#vecchio', [LUCA], 20), slack('#vecchio', [LUCA], 19), slack('#recente', [LUCA], 2), slack('#recente', [LUCA], 1)],
  });
  assert.deepEqual(diCosaSiOccupa(reg, { io: IO })[0].temi.map((t) => t.testo), ['#recente', '#vecchio']);
});

test('i testi lunghi o con a capo si puliscono: una riga, al massimo 80 caratteri, niente caratteri di controllo', () => {
  const lungo = `Revisione ${'molto '.repeat(30)}lunga`;
  const reg = {
    interazioni: {
      'riunione:a': { ts: fa(1), kind: 'meeting', title: `${lungo}`, participants: ['mario@acme.example'], canale: 'calendario' },
      'riunione:b': { ts: fa(2), kind: 'meeting', title: `${lungo}`, participants: ['mario@acme.example'], canale: 'calendario' },
      'messaggio:c': { ts: fa(1), kind: 'message', title: 'Ordine\n\t urgente\u0007 Globex', participants: ['mario@acme.example'], canale: 'email' },
      'messaggio:d': { ts: fa(2), kind: 'message', title: 'RE: Ordine urgente Globex', participants: ['mario@acme.example'], canale: 'email' },
    },
    persone: { 'mario@acme.example': { nome: 'Mario\nRossi', email: 'mario@acme.example' } },
  };
  const [mario] = diCosaSiOccupa(reg, { io: IO });
  assert.equal(mario.nome, 'Mario Rossi');
  for (const t of mario.temi) {
    assert.ok(t.testo.length <= 80, t.testo);
    assert.ok(!/[\x00-\x1f\x7f]/.test(t.testo), JSON.stringify(t.testo));
  }
  assert.deepEqual(mario.temi.map((t) => [t.tipo, t.volte]), [['oggetto', 2], ['riunione', 2]]);
  assert.equal(mario.temi[0].testo, 'Ordine urgente Globex');
  assert.ok(mario.temi[1].testo.startsWith('Revisione molto molto'));
});

test('i contatti delle schede del cervello non contano, le interazioni di prima senza canale sì (i canali dal «#»)', () => {
  const reg = {
    interazioni: {
      'scheda:x': { ts: fa(1), kind: 'meeting', title: 'Revisione progetto Orione', participants: ['mario@acme.example'] },
      'scheda:y': { ts: fa(2), kind: 'meeting', title: 'Revisione progetto Orione', participants: ['mario@acme.example'] },
      'messaggio:a': { ts: fa(1), kind: 'message', title: '#progetto-orione', participants: ['mario@acme.example'], owner_role: 'other' },
      'messaggio:b': { ts: fa(2), kind: 'message', title: '#progetto-orione', participants: ['mario@acme.example'], owner_role: 'other' },
      'messaggio:c': { ts: fa(3), kind: 'message', title: 'Una cosa qualunque', participants: ['mario@acme.example'] },
      'altro:d': { ts: fa(3), kind: 'record', title: 'Nota', participants: ['mario@acme.example'] },
    },
    persone: { 'mario@acme.example': { nome: 'Mario Rossi', email: 'mario@acme.example' } },
  };
  assert.deepEqual(diCosaSiOccupa(reg, { io: IO }), [{ nome: 'Mario Rossi', email: 'mario@acme.example', contatti: 3, temi: [{ tipo: 'canale', testo: '#progetto-orione', volte: 2, ultima: fa(1) }] }]);
});

test('un registro vuoto o rotto dà un elenco vuoto, senza errori', () => {
  for (const rotto of [undefined, null, 0, 'registro', [], {}, { interazioni: [] }, { interazioni: 'x' }, { interazioni: null, persone: [] }]) {
    assert.deepEqual(diCosaSiOccupa(rotto), [], JSON.stringify(rotto));
  }
  const strano = {
    interazioni: {
      a: null, b: 'x', c: [], d: { ts: 'non è una data', kind: 'meeting', title: 'X', participants: ['mario@acme.example'] },
      e: { ts: fa(1), kind: 'meeting', title: 'X', participants: 'mario@acme.example' },
      f: { ts: fa(1), kind: 'meeting', title: 42, participants: [null, 7, '', { a: 1 }] },
      g: { ts: 12345, kind: 'message', title: '#canale', participants: ['mario@acme.example'] },
      __proto__: { ts: fa(1), kind: 'meeting', title: 'Inquinata', participants: ['mario@acme.example'] },
    },
    persone: { 'mario@acme.example': 'non una scheda', constructor: { nome: 'X' } },
  };
  assert.deepEqual(diCosaSiOccupa(strano, { io: 'io' }), []);
  // con una sola voce buona in mezzo a quelle rotte, quella resta (senza nome di scheda: l'email)
  strano.interazioni.h = { ts: fa(1), kind: 'meeting', title: 'Revisione', participants: ['mario@acme.example'] };
  assert.deepEqual(diCosaSiOccupa(strano), [{ nome: '', email: 'mario@acme.example', contatti: 1, temi: [{ tipo: 'riunione', testo: 'Revisione', volte: 1, ultima: fa(1) }] }]);
});

test('è pura: non cambia il registro e dà sempre lo stesso risultato', () => {
  const reg = registro({ messaggi: [slack('#progetto-orione', [MARIO], 1), email('Preventivo', [GIULIA], 2)], riunioni: [riunione('Revisione', [MARIO, GIULIA], 3)] });
  const copia = structuredClone(reg);
  const una = diCosaSiOccupa(reg, { io: IO });
  assert.deepEqual(reg, copia);
  assert.deepEqual(diCosaSiOccupa(reg, { io: IO }), una);
});
