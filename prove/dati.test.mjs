// Prove dello strato dati e dei file: scritture atomiche, blocco, ordini, bozze, decisioni, task.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { normalizzaConfig } from '../lib/config.mjs';
import { apriDati } from '../lib/dati.mjs';
import { ErroreJarvis } from '../lib/errori.mjs';
import { aggiornaJson, conBlocco, leggiJson, leggiRighe, scriviJson, staDentro } from '../lib/file.mjs';
import { leggiTaskManager } from '../lib/manager.mjs';
import { cartellaTemporanea, configDiProva, orologioFinto } from './aiuti.mjs';

function apri(t) {
  const cartella = cartellaTemporanea(t);
  const orologio = orologioFinto();
  return { cartella, orologio, dati: apriDati(path.join(cartella, 'dati'), { orologio }) };
}

test('file: un JSON mancante o rovinato è «vuoto», il BOM si toglie, le righe rotte si saltano', (t) => {
  const cartella = cartellaTemporanea(t);
  const file = path.join(cartella, 'a', 'b.json');
  assert.equal(leggiJson(file, 'vuoto'), 'vuoto');
  scriviJson(file, { ok: true });
  assert.deepEqual(leggiJson(file, null), { ok: true });
  fs.writeFileSync(file, '﻿{"bom":1}');
  assert.deepEqual(leggiJson(file, null), { bom: 1 });
  fs.writeFileSync(file, '{ rotto');
  assert.equal(leggiJson(file, 'vuoto'), 'vuoto');
  assert.deepEqual(fs.readdirSync(path.dirname(file)), ['b.json'], 'nessun file temporaneo lasciato in giro');

  const righe = path.join(cartella, 'r.jsonl');
  fs.writeFileSync(righe, '{"a":1}\nmezza riga{\n\n{"b":2}\n"solo testo"\n');
  assert.deepEqual(leggiRighe(righe), [{ a: 1 }, { b: 2 }]);
  assert.deepEqual(leggiRighe(path.join(cartella, 'non-esiste.jsonl')), []);
});

test('file: il blocco si libera anche se il lavoro fallisce, e uno vecchio di un processo caduto si toglie', (t) => {
  const cartella = cartellaTemporanea(t);
  const file = path.join(cartella, 'dato.json');
  assert.throws(() => conBlocco(file, () => { throw new Error('boom'); }), /boom/);
  assert.equal(fs.existsSync(`${file}.lock`), false);

  fs.writeFileSync(`${file}.lock`, '');
  const vecchio = new Date(Date.now() - 60000);
  fs.utimesSync(`${file}.lock`, vecchio, vecchio);
  assert.equal(conBlocco(file, () => 'fatto'), 'fatto');

  aggiornaJson(file, { n: 0 }, (d) => ({ n: d.n + 1 }));
  aggiornaJson(file, { n: 0 }, (d) => ({ n: d.n + 1 }));
  assert.deepEqual(leggiJson(file, null), { n: 2 });
  // se la funzione non restituisce niente il file non si tocca
  aggiornaJson(file, { n: 0 }, () => undefined);
  assert.deepEqual(leggiJson(file, null), { n: 2 });
});

test('file: «sta dentro» non si fa ingannare da cartelle con lo stesso inizio', () => {
  const base = path.resolve('dati', 'l3', 'tasks');
  assert.equal(staDentro(base, path.join(base, 'daily-tasks-2026-03-12.json')), true);
  assert.equal(staDentro(base, base), true);
  assert.equal(staDentro(base, path.join(base, '..', 'tasks-altro', 'x.json')), false);
  assert.equal(staDentro(base, path.join(base, '..', '..', 'x.json')), false);
});

test('configurazione: valori di base, percorsi assoluti, errori in italiano', (t) => {
  const cartella = cartellaTemporanea(t);
  const c = normalizzaConfig({}, cartella);
  assert.equal(c.porta, 4990);
  assert.equal(c.cartellaDati, path.join(cartella, 'dati'));
  assert.equal(c.sbk.comando[0], process.execPath);
  assert.equal(c.sbk.comando[1], path.join(cartella, 'sbk-finto', 'sbk.mjs'));
  assert.equal(c.sbk.cartellaDati, path.join(cartella, 'dati', 'sbk-data'));
  assert.equal(c.sbk.tempoMassimoMs, 60000);

  const vero = normalizzaConfig({ sbk: { finto: false, comando: ['uv', 'run', 'sbk'], cartellaDati: 'altrove' } }, cartella);
  assert.deepEqual(vero.sbk.comando, ['uv', 'run', 'sbk']);
  assert.equal(vero.sbk.finto, false);

  const sbagliata = (grezzo, schema) => assert.throws(() => normalizzaConfig(grezzo, cartella), (e) => e instanceof ErroreJarvis && e.codice === 2 && schema.test(e.message));
  sbagliata({ pannello: { porta: 5999 }, protetti: { porte: [5999] } }, /porta 5999 è riservata/);
  sbagliata({ pannello: { porta: 70000 } }, /pannello\.porta/);
  sbagliata({ accento: 'verde' }, /#rrggbb/);
  sbagliata({ sbk: { comando: 'sbk lookup' } }, /sbk\.comando/);
  sbagliata({ giro: { minuti: 0 } }, /giro\.minuti/);
  sbagliata({ taskManager: { tipo: 'altro' } }, /taskManager\.tipo/);
  sbagliata({ nome: '' }, /«nome»/);
});

test('task manager: legge il file, scarta le voci malfatte, dice chiaro se il file non c\'è', (t) => {
  const cartella = cartellaTemporanea(t);
  const config = configDiProva(cartella);
  fs.writeFileSync(config.taskManager.file, JSON.stringify({ task: [{ codice: 'ES-1', titolo: 'Uno', stato: 'boh', scadenza: '2026-13-40' }, { codice: '../x', titolo: 'cattivo' }, { codice: 'ES-2' }, null] }));
  assert.deepEqual(leggiTaskManager(config), [{ codice: 'ES-1', titolo: 'Uno', stato: 'da fare', scopo: '', metodo: '', scadenza: null, persona: null }]);
  fs.rmSync(config.taskManager.file);
  assert.throws(() => leggiTaskManager(config), /task manager/);
  assert.deepEqual(leggiTaskManager({ taskManager: { tipo: 'nessuno' } }), []);
});

test('chat: i messaggi restano in ordine anche nello stesso millisecondo', (t) => {
  const { dati } = apri(t);
  const a = dati.aggiungiMessaggio({ da: 'tu', testo: ' ciao ' });
  const b = dati.aggiungiMessaggio({ da: 'jarvis', testo: 'eccomi', fonti: [{ tipo: 'email', data: '2026-03-11', titolo: 'x' }], rif: { tipo: 'persona', id: 'Mario Rossi' } });
  const c = dati.aggiungiMessaggio({ da: 'sistema', testo: 'nota' });
  assert.equal(a.testo, 'ciao');
  assert.notEqual(a.id.slice(2), b.id.slice(2));
  assert.deepEqual(dati.chat().map((m) => m.id), [a.id, b.id, c.id]);
  assert.deepEqual(dati.chat()[1].rif, { tipo: 'persona', id: 'Mario Rossi' });
  assert.throws(() => dati.aggiungiMessaggio({ da: 'altro', testo: 'x' }), ErroreJarvis);
  assert.throws(() => dati.aggiungiMessaggio({ da: 'tu', testo: '   ' }), ErroreJarvis);
  assert.equal(dati.aggiungiMessaggio({ da: 'tu', testo: 'x'.repeat(9000) }).testo.length, 4000);
});

test('ordini: nuovo → preso → fatto; chi arriva secondo non lo prende; i passaggi sbagliati si rifiutano', (t) => {
  const { dati } = apri(t);
  const ordine = dati.creaOrdine({ tipo: 'testo', testo: 'chi è Mario Rossi' });
  assert.match(ordine.id, /^[a-z0-9]{16}$/);
  assert.equal(dati.ordiniNuovi().length, 1);

  assert.throws(() => dati.chiudiOrdine(ordine.id, { stato: 'fatto', esito: 'x' }), (e) => e.http === 409, 'non si chiude un ordine mai preso');
  assert.equal(dati.prendiOrdine(ordine.id).stato, 'preso');
  assert.equal(dati.prendiOrdine(ordine.id), null);
  assert.equal(dati.ordiniNuovi().length, 0);
  assert.equal(dati.ordiniAperti().length, 1);

  const chiuso = dati.chiudiOrdine(ordine.id, { stato: 'fatto', esito: 'Scheda di Mario Rossi.' });
  assert.equal(chiuso.stato, 'fatto');
  assert.throws(() => dati.chiudiOrdine(ordine.id, { stato: 'bloccato', esito: 'x' }), (e) => e.http === 409, 'un ordine fatto non torna bloccato');
  assert.equal(dati.ordiniAperti().length, 0);

  assert.throws(() => dati.creaOrdine({ tipo: 'testo', testo: '' }), ErroreJarvis);
  assert.throws(() => dati.creaOrdine({ tipo: 'testo', testo: 'x'.repeat(2001) }), ErroreJarvis);
  assert.throws(() => dati.creaOrdine({ tipo: 'comando', testo: 'x' }), ErroreJarvis);
  assert.throws(() => dati.creaOrdine({ tipo: 'decisione', decisione: { id: 'x', risposta: 'forse' } }), ErroreJarvis);
  assert.throws(() => dati.prendiOrdine('../../fuori'), ErroreJarvis);
});

test('ordini: un file messo a mano con un altro id dentro non passa; un solo giro in attesa; tetto agli ordini aperti', (t) => {
  const { dati } = apri(t);
  fs.writeFileSync(path.join(dati.cartellaOrdini, 'aaaaaaaaaaaaaaaa.json'), JSON.stringify({ id: 'bbbbbbbbbbbbbbbb', tipo: 'testo', stato: 'nuovo', creato: '2026-03-12T09:00:00.000Z', testo: 'finto' }));
  fs.writeFileSync(path.join(dati.cartellaOrdini, 'nota.txt'), 'non è un ordine');
  assert.equal(dati.ordiniNuovi().length, 0);

  const uno = dati.creaOrdine({ tipo: 'giro' });
  const due = dati.creaOrdine({ tipo: 'giro' });
  assert.equal(uno.id, due.id);

  for (let i = 0; i < 49; i += 1) dati.creaOrdine({ tipo: 'testo', testo: `domanda ${i}` });
  assert.throws(() => dati.creaOrdine({ tipo: 'testo', testo: 'una di troppo' }), (e) => e.http === 429);
});

test('ordini: la pulizia toglie solo quelli chiusi da tempo', (t) => {
  const { dati, orologio } = apri(t);
  const vecchio = dati.creaOrdine({ tipo: 'testo', testo: 'vecchio' });
  dati.prendiOrdine(vecchio.id);
  dati.chiudiOrdine(vecchio.id, { stato: 'fatto', esito: 'ok' });
  const aperto = dati.creaOrdine({ tipo: 'testo', testo: 'ancora aperto' });
  orologio.avanti(8 * 24 * 60);
  assert.equal(dati.pulisciOrdini(7), 1);
  assert.deepEqual(dati.ordiniNuovi().map((o) => o.id), [aperto.id]);
});

test('bozze: una sola per la stessa email; salva, ripristina, inviata, scarta', (t) => {
  const { dati } = apri(t);
  const base = { motivo: 'risposta', persona: { nome: 'Giulia Conti', email: 'giulia.conti@globex.example' }, oggettoRicevuto: 'Term sheet markup', a: 'giulia.conti@globex.example', oggetto: 'Re: Term sheet markup', testo: 'Hi Giulia.', fondataSu: 14 };
  const prima = dati.aggiungiBozza(base);
  assert.equal(prima.nuova, true);
  assert.equal(dati.aggiungiBozza({ ...base, testo: 'altro testo' }).nuova, false);
  assert.equal(dati.aggiungiBozza({ ...base, oggettoRicevuto: 'Another thread' }).nuova, true, 'un\'altra email della stessa persona è un\'altra bozza');
  const id = prima.bozza.id;

  const salvata = dati.azioneBozza(id, 'salva', 'Hi Giulia,\r\nmy version.');
  assert.equal(salvata.testo, 'Hi Giulia,\nmy version.');
  assert.equal(salvata.modificata, true);
  assert.equal(salvata.testoSbk, 'Hi Giulia.');
  assert.equal(dati.azioneBozza(id, 'salva', 'Hi Giulia.').modificata, false, 'tornare al testo di SBK non è una modifica');

  assert.equal(dati.azioneBozza(id, 'inviata').stato, 'inviata');
  assert.throws(() => dati.azioneBozza(id, 'salva', 'dopo'), (e) => e.http === 409);
  const riaperta = dati.azioneBozza(id, 'ripristina');
  assert.equal(riaperta.stato, 'pronta');
  assert.equal(riaperta.testo, 'Hi Giulia.');
  assert.equal(dati.azioneBozza(id, 'scarta').stato, 'scartata');

  assert.throws(() => dati.azioneBozza(id, 'invia-davvero'), ErroreJarvis);
  assert.throws(() => dati.azioneBozza('bozza_nonesiste', 'scarta'), (e) => e.http === 404);
  assert.throws(() => dati.azioneBozza(id, 'salva', ''), ErroreJarvis);
  assert.throws(() => dati.azioneBozza(id, 'salva', 'x'.repeat(8001)), ErroreJarvis);
});

test('decisioni: una sola aperta per chiave; una risposta sola', (t) => {
  const { dati } = apri(t);
  const cosa = { chiave: 'riallaccio:chiara fontana', tipo: 'riallaccio', domanda: 'Preparo una bozza?', persona: 'Chiara Fontana' };
  const prima = dati.apriDecisione(cosa);
  assert.equal(prima.nuova, true);
  assert.equal(dati.apriDecisione(cosa).nuova, false);
  assert.equal(dati.rispondiDecisione(prima.decisione.id, 'si').stato, 'si');
  assert.throws(() => dati.rispondiDecisione(prima.decisione.id, 'no'), (e) => e.http === 409);
  assert.throws(() => dati.rispondiDecisione('dec_nonesiste', 'si'), (e) => e.http === 404);
  assert.throws(() => dati.rispondiDecisione(prima.decisione.id, 'forse'), ErroreJarvis);
  assert.equal(dati.apriDecisione(cosa).nuova, true, 'chiusa quella di prima se ne può aprire un\'altra');
});

test('task: il punto e il «fatto» valgono solo per task che esistono', (t) => {
  const { dati } = apri(t);
  dati.salvaTask([{ id: 'task_1', titolo: 'Uno' }]);
  dati.mettiPunto('task_1', '  a metà   strada ');
  dati.segnaTask('task_1', true);
  assert.equal(dati.leggiTaskStato().punti.task_1.testo, 'a metà strada');
  assert.ok(dati.leggiTaskStato().fatti.task_1);
  dati.mettiPunto('task_1', '');
  dati.segnaTask('task_1', false);
  assert.deepEqual(dati.leggiTaskStato(), { fatti: {}, punti: {}, attese: {} });
  assert.throws(() => dati.mettiPunto('task_nonesiste', 'x'), (e) => e.http === 404);
  assert.throws(() => dati.mettiPunto('task_1', 'x'.repeat(241)), ErroreJarvis);
  assert.throws(() => dati.segnaTask('../x', true), ErroreJarvis);
});

test('giorno: dice se è cambiato e se è di un giorno nuovo; il token si riusa', (t) => {
  const { dati } = apri(t);
  const g = { data: '2026-03-12', sintesi: 'x', sezioni: [] };
  assert.deepEqual(dati.salvaGiorno(g), { cambiato: true, nuovoGiorno: true });
  assert.deepEqual(dati.salvaGiorno(g), { cambiato: false, nuovoGiorno: false });
  assert.deepEqual(dati.salvaGiorno({ ...g, sintesi: 'y' }), { cambiato: true, nuovoGiorno: false });
  assert.deepEqual(dati.salvaGiorno({ ...g, data: '2026-03-13' }), { cambiato: true, nuovoGiorno: true });

  const token = dati.leggiOCreaToken();
  assert.match(token, /^[0-9a-f]{64}$/);
  assert.equal(dati.leggiOCreaToken(), token);
  fs.writeFileSync(path.join(dati.cartella, '.token'), 'corto');
  assert.notEqual(dati.leggiOCreaToken(), 'corto');
});
