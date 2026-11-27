// Prove di «chi sa cosa» (lib/sbk/chisa.mjs): chi era nelle riunioni e nei messaggi su un argomento, dal registro di
// quello che Jarvis dà a SBK (titoli e partecipanti, mai i testi) più i dati di adesso. Persone inventate.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { normalizzaConfig } from '../lib/config.mjs';
import { apriDati } from '../lib/dati.mjs';
import { chiSaCosa, chiSaCosaDaJarvis, fonteChiSa, paroleDellaDomanda, testoChiSa, tuPerChiSa } from '../lib/sbk/chisa.mjs';
import { cartellaIngresso } from '../lib/sbk/ingresso.mjs';
import { cartellaTemporanea, orologioFinto } from './aiuti.mjs';

const ADESSO = new Date('2026-11-27T09:00:00Z');
const giorno = (n) => new Date(ADESSO.getTime() - n * 86400000).toISOString();

/** Un registro come lo scrive lib/sbk/ingresso.mjs: le persone per email (la chiave è l'email) o `nome:…`. */
function registro() {
  return {
    persone: {
      'giulia.conti@globex.example': { nome: 'Giulia Conti', email: 'giulia.conti@globex.example' },
      'mario.rossi@acme.example': { nome: 'Mario Rossi', email: 'mario.rossi@acme.example' },
      'nome:mario rossi': { nome: 'Mario Rossi', email: '' },
      'tom.baker@acme.example': { nome: 'Tom Baker', email: 'tom.baker@acme.example' },
      'io@esempio.example': { nome: 'Persona Di Prova', email: 'io@esempio.example' },
      'nome:persona di prova': { nome: 'Persona Di Prova', email: '' },
      'nome:léa': { nome: 'Léa', email: '' },
      'nome:': { nome: '', email: '' },
    },
    interazioni: {
      a: { ts: giorno(1), kind: 'meeting', title: 'Acme pilot review', participants: ['mario.rossi@acme.example', 'tom.baker@acme.example', 'io@esempio.example'], canale: 'calendario' },
      // la stessa riunione ripetuta da una scheda (stesso giorno, stesso titolo), con Mario scritto solo per nome
      aScheda: { ts: giorno(1).slice(0, 10) + 'T12:00:00.000Z', kind: 'meeting', title: 'Acme pilot review', participants: ['nome:mario rossi'], status: 'done' },
      b: { ts: giorno(5), kind: 'meeting', title: 'Pilota Acme: kick-off', participants: ['nome:mario rossi', 'nome:persona di prova', 'nome:léa'], canale: 'calendario' },
      c: { ts: giorno(3), kind: 'message', title: 'Re: Acme pilot dates', participants: ['mario.rossi@acme.example'], canale: 'email' },
      d: { ts: giorno(2), kind: 'meeting', title: 'Globex term sheet', participants: ['giulia.conti@globex.example', 'nome:'], canale: 'calendario' },
      e: { ts: giorno(9), kind: 'message', title: '#acme-pilot', participants: ['tom.baker@acme.example'], canale: 'slack' },
      soloIo: { ts: giorno(4), kind: 'meeting', title: 'Acme pilot prep', participants: ['io@esempio.example'], canale: 'calendario' },
      ripiego: { ts: giorno(1), kind: 'message', title: 'Email', participants: ['giulia.conti@globex.example'], canale: 'email' },
      dataRotta: { ts: 'ieri', title: 'Acme pilot', participants: ['giulia.conti@globex.example'] },
      rotta: { ts: 5, title: 'Acme pilot', participants: 'x' },
      senzaTitolo: { ts: giorno(1), participants: ['mario.rossi@acme.example'] },
    },
  };
}
const TU = { proprie: ['IO@esempio.example'], nomiMiei: ['persona di prova'], adesso: ADESSO };

test('le parole che contano di una domanda; se non resta niente, tutte', () => {
  assert.deepEqual(paroleDellaDomanda('chi sa cosa sul pilota di Acme?'), ['pilota', 'acme']);
  assert.deepEqual(paroleDellaDomanda('Fatturazione Q3'), ['fatturazione', 'q3']);
  assert.deepEqual(paroleDellaDomanda('Perché è così?'), ['perche', 'cosi']);
  assert.deepEqual(paroleDellaDomanda('AI'), ['ai']);
  assert.deepEqual(paroleDellaDomanda('M&A'), ['m', 'a']);
  assert.deepEqual(paroleDellaDomanda('chi sa cosa su'), ['chi', 'sa', 'cosa', 'su']);
  assert.deepEqual(paroleDellaDomanda('  ?? '), []);
  assert.equal(paroleDellaDomanda('uno due tre quattro cinque sei sette otto').length, 6);
});

test('chi sa cosa: la persona più presente prima; la stessa persona e la stessa riunione contano una volta; tu non ci sei', () => {
  const e = chiSaCosa(registro(), 'Acme pilot', TU);
  // quattro riunioni o messaggi (la riunione ripetuta dalla scheda è una), senza quella dove c'eri solo tu
  assert.equal(e.trovate, 4);
  assert.deepEqual(e.persone.map((p) => [p.nome, p.volte, p.ultima.slice(0, 10), p.canali]), [
    ['Mario Rossi', 3, giorno(1).slice(0, 10), ['email', 'riunioni']],
    ['Tom Baker', 2, giorno(1).slice(0, 10), ['chat', 'riunioni']],
    ['Léa', 1, giorno(5).slice(0, 10), ['riunioni']],
  ]);
  // i titoli dal più recente, al massimo tre, senza doppioni
  assert.deepEqual(e.persone[0].titoli, ['Acme pilot review', 'Re: Acme pilot dates', 'Pilota Acme: kick-off']);
  assert.equal(e.altre, 0);
  // senza sapere chi sei: tu compari
  assert.ok(chiSaCosa(registro(), 'Acme pilot', { adesso: ADESSO }).persone.some((p) => p.nome === 'Persona Di Prova'));
});

test('come cerca: tutte le parole; le corte solo uguali; i prefissi con giudizio; niente titoli di ripiego', () => {
  const titoli = (q) => [...new Set(chiSaCosa(registro(), q, TU)?.persone.flatMap((p) => p.titoli) ?? [])].sort();
  // «pilota» trova «pilot» e viceversa (manca al massimo 2 lettere)
  assert.equal(chiSaCosa(registro(), 'pilota', TU).trovate, 4);
  assert.equal(chiSaCosa(registro(), 'pilot', TU).trovate, 4);
  // tutte le parole devono esserci
  assert.deepEqual(titoli('Globex term'), ['Globex term sheet']);
  assert.equal(chiSaCosa(registro(), 'Globex pilot', TU).trovate, 0);
  // i nomi delle persone non si cercano, si cercano i titoli
  assert.equal(chiSaCosa(registro(), 'lea', TU).trovate, 0);
  // «Email» e «Slack» sono titoli di ripiego, non argomenti
  assert.equal(chiSaCosa(registro(), 'email', TU).trovate, 0);
  // una data che non è una data non conta
  assert.ok(!titoli('Acme pilot').includes('Acme pilot'));
  // le parole corte valgono solo uguali; un prefisso all'indietro troppo lungo no
  const altro = { persone: { 'ada@x.example': { nome: 'Ada', email: 'ada@x.example' } }, interazioni: Object.fromEntries([
    'Progetto Italia: pricing', 'Deploy prod', 'Action items', '1:1 Mark / Ada', 'Repo cleanup', 'AI roadmap', 'M&A pipeline', 'PR review',
  ].map((title, n) => [`i${n}`, { ts: giorno(n + 1), title, participants: ['ada@x.example'], canale: 'calendario' }])) };
  const trovati = (q) => [...new Set(chiSaCosa(altro, q, TU)?.persone.flatMap((p) => p.titoli) ?? [])].sort();
  assert.deepEqual(trovati('PR'), ['PR review']);
  assert.deepEqual(trovati('IT'), []);
  assert.deepEqual(trovati('AI'), ['AI roadmap']);
  assert.deepEqual(trovati('M&A'), ['M&A pipeline']);
  assert.deepEqual(trovati('marketing'), []);
  assert.deepEqual(trovati('report'), []);
  assert.deepEqual(trovati('product'), []);
  assert.deepEqual(trovati('roadmaps'), ['AI roadmap']);
  // l'ultima vocale diversa (fatture, fattura), da 5 lettere in su
  const fatture = { persone: altro.persone, interazioni: { f: { ts: giorno(1), title: 'Fattura di novembre', participants: ['ada@x.example'] } } };
  assert.equal(chiSaCosa(fatture, 'fatture', TU).trovate, 1);
  assert.equal(chiSaCosa(fatture, 'fatti', TU).trovate, 0);
  // senza un argomento: null; un massimo di persone e quante altre
  assert.equal(chiSaCosa(registro(), '  ', TU), null);
  const una = chiSaCosa(registro(), 'Acme', { ...TU, massimo: 1 });
  assert.deepEqual([una.persone.length, una.altre], [1, 2]);
});

test('la fonte: il registro più quello che Jarvis ha adesso; un nome del registro non si perde', () => {
  const ora = { riunioni: [{ id: 'cal_1', titolo: 'Acme pilot go-live', inizio: '2026-11-28T10:00:00Z', minuti: 30, partecipanti: [
    { nome: 'Ada Nuova', email: 'ada@acme.example' }, { email: 'io@esempio.example' },
  ] }], bozze: [], persone: {} };
  const f = fonteChiSa(registro(), ora, ADESSO);
  assert.equal(f.persone['io@esempio.example'].nome, 'Persona Di Prova', 'adesso c\'è solo l\'email: il nome del registro resta');
  const e = chiSaCosa(f, 'Acme pilot', TU);
  assert.equal(e.trovate, 5);
  assert.ok(e.persone.some((p) => p.nome === 'Ada Nuova'));
  assert.ok(!e.persone.some((p) => p.email === 'io@esempio.example'));
  assert.equal(chiSaCosa(fonteChiSa(null, {}, ADESSO), 'Acme', TU).trovate, 0);
});

test('la risposta in una riga: singolari, plurali, «la prossima» (la più vicina), niente trovato, nessun argomento', () => {
  const e = chiSaCosa(registro(), 'Acme pilot', TU);
  assert.equal(testoChiSa(e, 'Acme pilot ?', ADESSO),
    'Su «Acme pilot», da 4 fra riunioni e messaggi che Jarvis ha visto: Mario Rossi, 3 volte, l\'ultima ieri («Acme pilot review»); ' +
    'Tom Baker, 2 volte, l\'ultima ieri («Acme pilot review»); Léa, 1 volta, l\'ultima 5 giorni fa («Pilota Acme: kick-off»). Sono titoli e partecipanti, non i testi.');
  const future = fonteChiSa({}, { riunioni: [
    { id: 'x', titolo: 'Budget 2027', inizio: '2026-12-07T10:00:00Z', partecipanti: [{ nome: 'Ada', email: 'ada@x.example' }] },
    { id: 'y', titolo: 'Budget 2027 review', inizio: '2026-11-28T10:00:00Z', partecipanti: [{ nome: 'Ada', email: 'ada@x.example' }] },
  ] }, ADESSO);
  assert.equal(testoChiSa(chiSaCosa(future, 'budget', TU), 'budget', ADESSO),
    'Su «budget», da 2 fra riunioni e messaggi che Jarvis ha visto: Ada, 2 volte, la prossima domani («Budget 2027»). Sono titoli e partecipanti, non i testi.');
  assert.match(testoChiSa(chiSaCosa(registro(), 'Acme', { ...TU, massimo: 1 }), 'Acme', ADESSO), /; e altre 2 persone\. Sono titoli/);
  assert.match(testoChiSa(chiSaCosa(registro(), 'Acme', { ...TU, massimo: 2 }), 'Acme', ADESSO), /; e un'altra persona\. Sono titoli/);
  assert.equal(testoChiSa(chiSaCosa(registro(), 'Initech', TU), 'Initech?', ADESSO), 'Nelle riunioni e nei messaggi che Jarvis ha visto non c\'è niente su «Initech».');
  assert.equal(testoChiSa(null, '', ADESSO), 'Dimmi su cosa: «chi sa cosa su» e l\'argomento.');
});

test('chi sei e i dati di Jarvis: email e nomi di sbk.config.json, email dei tuoi nodi nella rete, il nome in configurazione', (t) => {
  const cartella = cartellaTemporanea(t);
  const datiSbk = path.join(cartella, 'sbk-dati');
  fs.mkdirSync(path.join(datiSbk, 'exports'), { recursive: true });
  const config = normalizzaConfig({ persona: 'Persona Di Prova', cartellaDati: 'dati', sbk: { tipo: 'comando', contratto: 'cli', finto: false, comando: ['sbk'], cartellaDati: datiSbk } }, cartella);
  // senza sbk.config.json e senza rete: solo il nome in configurazione
  assert.deepEqual(tuPerChiSa(config), { proprie: [], nomiMiei: ['Persona Di Prova'] });
  fs.writeFileSync(path.join(datiSbk, 'sbk.config.json'), JSON.stringify({ owner: 'Pdp', own_emails: ['io@esempio.example'] }));
  fs.writeFileSync(path.join(datiSbk, 'exports', 'network-graph.json'), JSON.stringify({ nodes: [
    { person_id: 'p_owner', name: 'Io', email: 'io@esempio.example', score: 100 },
    { person_id: 'p_io2', name: 'Io', email: 'alias.mio@esempio.example', score: 100 },
  ], edges: [] }));
  // il secondo nodo è tuo solo se SBK lo sa: qui la sua email non è in own_emails, quindi resta un'altra persona
  assert.deepEqual(tuPerChiSa(config), { proprie: ['io@esempio.example', 'io@esempio.example'], nomiMiei: ['pdp', 'Persona Di Prova'] });
  // senza SBK: solo il nome
  assert.deepEqual(tuPerChiSa(normalizzaConfig({ persona: 'Persona Di Prova', sbk: { tipo: 'nessuno' } }, cartella)), { proprie: [], nomiMiei: ['Persona Di Prova'] });
  assert.deepEqual(tuPerChiSa(normalizzaConfig({ sbk: { tipo: 'nessuno' } }, cartella)), { proprie: [], nomiMiei: [] }, '«Tu», il nome di base, non conta');
  // dai dati di Jarvis: il registro su disco più le riunioni di adesso
  const orologio = orologioFinto('2026-11-27T09:00:00Z');
  const dati = apriDati(config.cartellaDati, { orologio });
  fs.mkdirSync(cartellaIngresso(config), { recursive: true });
  fs.writeFileSync(path.join(cartellaIngresso(config), 'registro.json'), JSON.stringify(registro()));
  dati.salvaRiunioni([{ id: 'cal_9', titolo: 'Acme pilot go-live', inizio: '2026-11-28T10:00:00.000Z', minuti: 30, partecipanti: [{ nome: 'Ada Nuova', email: 'ada@acme.example' }] }]);
  const e = chiSaCosaDaJarvis({ config, dati, domanda: 'Acme pilot', adesso: orologio() });
  assert.deepEqual(e.persone.map((p) => p.nome), ['Mario Rossi', 'Tom Baker', 'Ada Nuova', 'Léa']);
  // un registro rotto non fa cadere niente
  fs.writeFileSync(path.join(cartellaIngresso(config), 'registro.json'), '{ rotto');
  assert.deepEqual(chiSaCosaDaJarvis({ config, dati, domanda: 'Acme pilot', adesso: orologio() }).persone.map((p) => p.nome), ['Ada Nuova']);
});
