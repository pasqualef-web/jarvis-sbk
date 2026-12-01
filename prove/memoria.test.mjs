// Prove della memoria di SBK nel pannello: il riassunto che SBK scrive a ogni unione, letto da Jarvis; la cerchia
// con le soglie di SBK; la storia di una persona da quello che Jarvis ha dato a SBK; la scheda completata.
// Solo persone inventate: nessun dato vero entra qui.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { preparaEsempio } from '../avvia.mjs';
import { normalizzaConfig } from '../lib/config.mjs';
import { aggiungiStorico, leggiRegistro, storiaDaRegistro } from '../lib/sbk/ingresso.mjs';
import { arricchisciScheda, cerchiaDi, FILE_RIASSUNTO, leggiMemoria, memoriaDaRiassunto, voceDellaMemoria } from '../lib/sbk/memoria.mjs';
import { schedaDaSbk } from '../lib/sbk/vero.mjs';
import { cartellaTemporanea } from './aiuti.mjs';

const ADESSO = new Date('2026-03-12T09:00:00Z');

/** Un riassunto come lo scrive SBK (xs-l2-merge.py), con persone inventate e qualche campo che il pannello non usa. */
function riassuntoDiProva() {
  return {
    generated: '2026-03-12T08:40:00+00:00',
    scoring_version: 'cross-source-v5',
    total_contacts: 240,
    sources: { plugin_contacts: 4 },
    nodes: [
      { email: 'chiara.fontana@initech.example', name: 'Chiara Fontana', domain: 'initech.example', score: 17.4, plugin_interactions: 6, source_count: 1, phone_primary: '+39 000 0000000', linkedin_url: 'https://linkedin.example/in/chiara', first_contact: '2025-11-20T10:00:00+00:00', last_contact: '2026-01-02T10:00:00+00:00' },
      { email: 'giulia.conti@globex.example', name: 'Giulia Conti', domain: 'globex.example', score: 72.04, email_msgs_sent: 10, email_msgs_recv: 14, cal_events: 5, plaud_meetings: 1, tactiq_meetings: 2, plugin_interactions: 12, source_count: 3, first_contact: '2025-06-01T08:00:00+00:00', last_contact: '2026-03-10T08:00:00+00:00' },
      { email: 'marco.ferri@globex.example', name: 'Marco Ferri', domain: 'globex.example', score: 50, slack_messages: 3, source_count: 2, first_contact: null, last_contact: 'NaT' },
      { email: 'mario.rossi@acme.example', name: 'Mario Rossi', domain: 'acme.example', score: 30, attio_notes_count: 2, attio_meetings_count: 1, source_count: 1, first_contact: '2026-02-01T00:00:00+00:00', last_contact: '2026-03-01T00:00:00+00:00' },
      { email: 'luca.moretti@contoso.example', name: 'Luca Moretti', score: 14.9, source_count: 1 },
      // da scartare: senza nome, doppione, non un oggetto
      { email: 'senza.nome@contoso.example', name: '', score: 40 },
      { email: 'GIULIA.CONTI@globex.example', name: 'Giulia Conti', score: 1 },
      'non una persona',
      // un punteggio che non è un punteggio resta vuoto, e senza punteggio non c'è cerchia
      { email: 'emma.clarke@globex.example', name: 'Emma Clarke', score: 'alto', source_count: 1 },
    ],
    summary: { top_10: [], dormant_30d: 180, active_7d: 12, calendar_only_contacts: 0 },
  };
}

test('la cerchia con le soglie di SBK: stretta da 70, simpatia da 50, affinità da 30, attiva da 15', () => {
  assert.deepEqual([90, 70, 69.9, 50, 30, 29.9, 15, 14.9, 0, null, NaN].map(cerchiaDi),
    ['inner', 'inner', 'sympathy', 'sympathy', 'affinity', 'active', 'active', null, null, null, null]);
});

test('il riassunto di SBK diventa la memoria del pannello: punteggio, cerchia, canali, primo e ultimo contatto', () => {
  const m = memoriaDaRiassunto(riassuntoDiProva());
  assert.deepEqual([m.aggiornata, m.totale, m.attive7, m.ferme30, m.scartate], ['2026-03-12T08:40:00.000Z', 240, 12, 180, 3]);
  // dal punteggio più alto; chi non ha un punteggio in fondo
  assert.deepEqual(m.persone.map((p) => [p.nome, p.punteggio, p.cerchia]), [
    ['Giulia Conti', 72, 'inner'], ['Marco Ferri', 50, 'sympathy'], ['Mario Rossi', 30, 'affinity'],
    ['Chiara Fontana', 17.4, 'active'], ['Luca Moretti', 14.9, null], ['Emma Clarke', null, null]]);
  const giulia = m.persone[0];
  assert.deepEqual(giulia, {
    nome: 'Giulia Conti', email: 'giulia.conti@globex.example', dominio: 'globex.example', punteggio: 72, cerchia: 'inner', fonti: 3,
    canali: [
      { etichetta: 'Email', unita: 'messaggi', numero: 24 },
      { etichetta: 'Calendario', unita: 'riunioni', numero: 5 },
      { etichetta: 'Registrazioni', unita: 'riunioni', numero: 3 },
      { etichetta: 'Dall\'assistente', unita: 'interazioni', numero: 12 },
    ],
    primoContatto: '2025-06-01', ultimoContatto: '2026-03-10',
  });
  assert.deepEqual(m.persone[2].canali, [{ etichetta: 'CRM', unita: 'note e incontri', numero: 3 }]);
  // le date vuote di pandas restano vuote
  assert.deepEqual([m.persone[1].primoContatto, m.persone[1].ultimoContatto], [null, null]);
  // telefono e LinkedIn non entrano nel pannello
  const testo = JSON.stringify(m);
  assert.equal(testo.includes('+39'), false);
  assert.equal(testo.includes('linkedin'), false);
  // un riassunto vuoto o strano non rompe niente
  assert.deepEqual(memoriaDaRiassunto({}), { aggiornata: null, totale: 0, attive7: null, ferme30: null, persone: [], scartate: 0 });
  assert.equal(memoriaDaRiassunto(null).persone.length, 0);
});

test('la memoria si legge dalla cartella dati di SBK, si rilegge solo quando il file cambia, e dice quando non c\'è', (t) => {
  const cartella = cartellaTemporanea(t);
  const datiSbk = path.join(cartella, 'sbk-dati');
  const config = normalizzaConfig({ modo: 'vero', cartellaDati: 'dati', taskManager: { tipo: 'fonti' }, sbk: { tipo: 'comando', contratto: 'cli', comando: ['sbk'], cartellaDati: datiSbk } }, cartella);
  // senza SBK nel pannello: niente memoria
  assert.equal(leggiMemoria(normalizzaConfig({ modo: 'vero', cartellaDati: 'dati', taskManager: { tipo: 'fonti' }, sbk: { tipo: 'nessuno' } }, cartella)), null);
  // SBK c'è ma non ha ancora preparato niente: lo dice, con la mossa da fare
  assert.match(leggiMemoria(config).errore, /sbk-prepara/);

  const file = path.join(datiSbk, FILE_RIASSUNTO);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  // Python scrive NaN, che in JSON non esiste: si legge lo stesso
  fs.writeFileSync(file, JSON.stringify(riassuntoDiProva(), null, 2).replace('"score": 50', '"score": NaN'));
  const prima = leggiMemoria(config);
  assert.equal(prima.errore, undefined);
  assert.equal(prima.persone.find((p) => p.nome === 'Marco Ferri').punteggio, null);
  assert.equal(leggiMemoria(config), prima, 'stesso file: non si rilegge');
  const nuovo = riassuntoDiProva();
  nuovo.nodes = nuovo.nodes.slice(0, 2);
  fs.writeFileSync(file, JSON.stringify(nuovo));
  const dopo = leggiMemoria(config);
  assert.notEqual(dopo, prima);
  assert.deepEqual(dopo.persone.map((p) => p.nome), ['Giulia Conti', 'Chiara Fontana']);
  // un file che non è il riassunto atteso
  fs.writeFileSync(file, 'non è JSON');
  assert.match(leggiMemoria(config).errore, /non è nella forma attesa/);
  assert.deepEqual(leggiMemoria(config).persone, []);
});

test('la storia di una persona da quello che Jarvis ha dato a SBK: ultimi contatti e settimane, per email o per nome', (t) => {
  const cartella = cartellaTemporanea(t);
  const config = normalizzaConfig({ cartellaDati: 'dati' }, cartella);
  const giorni = (n) => new Date(ADESSO.getTime() - n * 86400000).toISOString();
  aggiungiStorico({
    config,
    adesso: ADESSO,
    json: {
      riunioni: [
        { id: 'a@cal.example', titolo: 'Globex term sheet', inizio: giorni(2), minuti: 30, partecipanti: [{ nome: 'Giulia Conti', email: 'giulia.conti@globex.example' }, { nome: 'Marco Ferri', email: 'marco.ferri@globex.example' }] },
        { id: 'b@cal.example', titolo: 'Globex kickoff', inizio: giorni(40), minuti: 30, partecipanti: [{ nome: 'Giulia Conti', email: 'giulia.conti@globex.example' }] },
        { id: 'c@cal.example', titolo: 'Vecchia riunione', inizio: giorni(200), minuti: 30, partecipanti: [{ nome: 'Giulia Conti', email: 'giulia.conti@globex.example' }] },
      ],
      messaggi: [
        { id: 'm-1', fonte: 'slack', verso: 'ricevuto', quando: giorni(9), titolo: 'Messaggio diretto', persone: [{ nome: 'Giulia Conti' }] },
        { id: 'm-2', fonte: 'gmail', verso: 'ricevuto', quando: giorni(1), titolo: 'Markup', persone: [{ nome: 'Mario Rossi', email: 'mario.rossi@acme.example' }] },
      ],
      persone: [],
    },
  });
  const registro = leggiRegistro(config);
  const storia = storiaDaRegistro(registro, { nome: 'Giulia Conti', email: 'giulia.conti@globex.example' }, ADESSO);
  // dal più recente; il messaggio scritto solo con il nome è suo lo stesso
  assert.deepEqual(storia.contatti.map((c) => [c.quando, c.fonte, c.titolo]), [
    [giorni(2).slice(0, 10), 'riunione', 'Globex term sheet'],
    [giorni(9).slice(0, 10), 'messaggio', 'Messaggio diretto'],
    [giorni(40).slice(0, 10), 'riunione', 'Globex kickoff'],
    [giorni(200).slice(0, 10), 'riunione', 'Vecchia riunione'],
  ]);
  // 18 settimane, dalla più vecchia a questa: quella di 200 giorni fa non ci sta
  assert.equal(storia.settimane.length, 18);
  assert.deepEqual([storia.settimane[17], storia.settimane[16], storia.settimane[12], storia.settimane.reduce((s, n) => s + n, 0)], [1, 1, 1, 3]);
  // per nome soltanto funziona; chi non c'è non ha storia
  assert.equal(storiaDaRegistro(registro, { nome: 'Marco Ferri' }, ADESSO).contatti.length, 1);
  assert.equal(storiaDaRegistro(registro, { nome: 'Nessuno Mai', email: 'nessuno@esempio.example' }, ADESSO), null);
  assert.equal(storiaDaRegistro(registro, {}, ADESSO), null);
  // quello che deve ancora succedere non è storia
  assert.equal(storiaDaRegistro(registro, { email: 'mario.rossi@acme.example' }, new Date(ADESSO.getTime() - 3 * 86400000)), null);
});

test('i casi al limite: la cerchia sul punteggio vero, la cerchia del sostituto, il giorno nell\'ora di qui, gli omonimi', (t) => {
  const m = memoriaDaRiassunto({
    nodes: [
      // 69,96 si mostra 70 ma per SBK è «simpatia»
      { email: 'a@esempio.example', name: 'Marco Rossi', score: 69.96, last_contact: '2026-03-11T23:30:00+00:00' },
      // il sostituto scrive la sua cerchia: vale quella
      { email: 'b@esempio.example', name: 'Marco Rossi', score: 72.4, circle: 'active' },
      { email: 'c@esempio.example', name: 'Anna Greco', score: 72.4, circle: 'inventata' },
    ],
  });
  const [a, b] = m.persone.filter((p) => p.nome === 'Marco Rossi').sort((x, y) => x.email.localeCompare(y.email));
  assert.deepEqual([a.punteggio, a.cerchia, b.cerchia], [70, 'sympathy', 'active']);
  assert.equal(m.persone.find((p) => p.nome === 'Anna Greco').cerchia, 'inner', 'una cerchia che non esiste non vale');
  // 23:30 UTC dell'11 è già il 12 in Italia (ora solare: +1)
  const atteso = new Date('2026-03-11T23:30:00Z').getDate() === 12 ? '2026-03-12' : '2026-03-11';
  assert.equal(a.ultimoContatto, atteso);

  // omonimi con email diverse: due persone, la scheda dell'uno non prende la voce dell'altro
  assert.equal(voceDellaMemoria(m, { nome: 'Marco Rossi', email: 'a@esempio.example' }).email, 'a@esempio.example');
  assert.equal(voceDellaMemoria(m, { nome: 'Marco Rossi', email: 'z@esempio.example' }), null);
  assert.ok(voceDellaMemoria(m, { nome: 'Marco Rossi' }), 'senza email si trova per nome');

  // e nella storia: l'omonimo con un'altra email non si mescola; lo stesso contatto due volte conta una volta sola
  const cartella = cartellaTemporanea(t);
  const config = normalizzaConfig({ cartellaDati: 'dati' }, cartella);
  const giorni = (n) => new Date(ADESSO.getTime() - n * 86400000).toISOString();
  aggiungiStorico({
    config,
    adesso: ADESSO,
    json: {
      riunioni: [
        { id: 'x1@cal.example', titolo: 'Con il primo Marco', inizio: giorni(3), minuti: 30, partecipanti: [{ nome: 'Marco Rossi', email: 'a@esempio.example' }] },
        { id: 'x2@cal.example', titolo: 'Con il secondo Marco', inizio: giorni(4), minuti: 30, partecipanti: [{ nome: 'Marco Rossi', email: 'b@esempio.example' }] },
        // la stessa riunione arrivata due volte con id diversi (dal calendario e da una scheda): una sola
        { id: 'x3@cal.example', titolo: 'Revisione', inizio: giorni(5), minuti: 30, partecipanti: [{ nome: 'Marco Rossi', email: 'a@esempio.example' }] },
        { id: 'x4@cal.example', titolo: 'Revisione', inizio: new Date(new Date(giorni(5)).getTime() + 3600000).toISOString(), minuti: 30, partecipanti: [{ nome: 'Marco Rossi', email: 'a@esempio.example' }] },
      ],
      messaggi: [],
      persone: [],
    },
  });
  const registro = leggiRegistro(config);
  const primo = storiaDaRegistro(registro, { nome: 'Marco Rossi', email: 'a@esempio.example' }, ADESSO);
  assert.deepEqual(primo.contatti.map((c) => c.titolo), ['Con il primo Marco', 'Revisione']);
  assert.equal(primo.settimane.reduce((s, n) => s + n, 0), 2);
  assert.deepEqual(storiaDaRegistro(registro, { nome: 'Marco Rossi', email: 'b@esempio.example' }, ADESSO).contatti.map((c) => c.titolo), ['Con il secondo Marco']);
});

test('i dati di esempio generati oggi da una versione di prima, senza il riassunto, si rifanno', async (t) => {
  const cartella = cartellaTemporanea(t);
  const config = normalizzaConfig({ cartellaDati: 'dati', sbk: { finto: true, comando: ['node', 'sbk-finto/sbk.mjs'], cartellaDati: 'sbk-data' } }, cartella);
  assert.equal(await preparaEsempio(config, { adesso: ADESSO }), true);
  const file = path.join(config.sbk.cartellaDati, FILE_RIASSUNTO);
  assert.equal(memoriaDaRiassunto(JSON.parse(fs.readFileSync(file, 'utf8'))).persone.length, 16);
  assert.equal(await preparaEsempio(config, { adesso: ADESSO }), false, 'già fatti oggi');
  fs.rmSync(file);
  assert.equal(await preparaEsempio(config, { adesso: ADESSO }), true, 'senza il riassunto si rifanno');
  assert.ok(fs.existsSync(file));
  // nell'elenco la cerchia è quella del sostituto, la stessa della sua scheda
  assert.equal(leggiMemoria(config).persone.find((p) => p.nome === 'Mario Rossi').cerchia, 'active');
});

test('la scheda di SBK vero si completa con la memoria e la storia, senza inventare niente', () => {
  const scheda = schedaDaSbk({
    found: true, name: 'Giulia Conti', person_id: 'person_g1', email: 'giulia.conti@globex.example', organization: 'Globex', job_title: '', score: 72.04,
    last_contact: '2026-03-10 08:00:00+00:00', source_count: 3, last_thread_subject: 'Term sheet markup', last_thread_date: '2026-03-09 10:00:00+00:00',
  });
  const memoria = memoriaDaRiassunto(riassuntoDiProva());
  const voce = voceDellaMemoria(memoria, scheda);
  assert.equal(voce.nome, 'Giulia Conti');
  const storia = { contatti: [{ quando: '2026-03-09', fonte: 'riunione', titolo: 'Term sheet markup' }, { quando: '2026-03-02', fonte: 'messaggio', titolo: 'Messaggio diretto' }], settimane: [0, 1, 2] };
  const piena = arricchisciScheda(scheda, { voce, storia });
  assert.equal(piena.storia.cerchia, 'inner');
  assert.equal(piena.primoContatto, '2025-06-01');
  assert.deepEqual(piena.conteggi.map((c) => `${c.etichetta} ${c.numero}`), ['Email 24', 'Calendario 5', 'Registrazioni 3', 'Dall\'assistente 12', 'Sorgenti 3']);
  // l'ultimo thread di posta (da lookup) resta in cima; lo stesso contatto nel registro non si ripete
  assert.deepEqual(piena.storia.contatti.map((c) => [c.quando, c.fonte, c.titolo]), [
    ['2026-03-09', 'email', 'Term sheet markup'],
    ['2026-03-02', 'messaggio', 'Messaggio diretto'],
  ]);
  assert.deepEqual(piena.storia.settimane, [0, 1, 2]);
  assert.equal(scheda.storia.cerchia, null, 'la scheda di partenza non si tocca');

  // fuori dalle prime 200 del riassunto: la cerchia si ricava lo stesso dal punteggio di lookup; il resto resta com'era
  const sola = arricchisciScheda(scheda, {});
  assert.deepEqual([sola.storia.cerchia, sola.conteggi, sola.primoContatto], ['inner', scheda.conteggi, undefined]);
  // una persona senza punteggio e senza niente da aggiungere: nessuna cerchia
  const senza = arricchisciScheda({ ...scheda, punteggio: null, storia: null }, {});
  assert.equal(senza.storia.cerchia, null);
  assert.equal(arricchisciScheda(null, { voce }), null);
});
