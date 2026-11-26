// La prova d'insieme: tutto acceso davvero, dall'inizio alla fine, con il SOSTITUTO DI PROVA di SBK lanciato
// come programma esterno. Dati di esempio generati in una cartella temporanea, porta scelta dal sistema,
// nessun browser, nessuna sessione di Claude Code, niente fuori dalla cartella temporanea.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { avvia, preparaEsempio } from '../avvia.mjs';
import { RADICE } from '../lib/config.mjs';
import { cartellaTemporanea, configDiProva } from './aiuti.mjs';

function elencoFile(cartella) {
  const trovati = [];
  (function scendi(dove) {
    for (const voce of fs.readdirSync(dove, { withFileTypes: true })) {
      const intero = path.join(dove, voce.name);
      if (voce.isDirectory()) scendi(intero);
      else trovati.push(path.relative(cartella, intero));
    }
  })(cartella);
  return trovati.sort();
}

test('dall\'inizio alla fine: il giro prepara, la persona decide, niente parte da solo', async (t) => {
  const cartella = cartellaTemporanea(t);
  const config = configDiProva(cartella, {
    sbk: { finto: true, comando: ['node', path.join(RADICE, 'sbk-finto', 'sbk.mjs')], cartellaDati: 'sbk-data', tempoMassimoSecondi: 60 },
  });

  // i dati di esempio: generati adesso, così le riunioni sono a 12 e a 50 minuti da ora
  assert.equal(await preparaEsempio(config), true);
  assert.equal(await preparaEsempio(config), false, 'se sono di oggi non si rigenerano');
  const fileDiSbk = elencoFile(config.sbk.cartellaDati);
  assert.ok(fileDiSbk.includes('SOSTITUTO-DI-PROVA.txt'));

  const righe = [];
  const acceso = await avvia({ config, scrivi: (riga) => righe.push(riga) });
  t.after(() => acceso.ferma());

  function chiedi(percorso, corpo) {
    const dato = corpo === undefined ? null : JSON.stringify(corpo);
    const intestazioni = { Host: `127.0.0.1:${acceso.porta}`, 'X-Jarvis-Token': acceso.token };
    if (dato !== null) Object.assign(intestazioni, { Origin: acceso.indirizzo, 'Content-Type': 'application/json' });
    return new Promise((resolve, reject) => {
      const richiesta = http.request({ host: '127.0.0.1', port: acceso.porta, path: percorso, method: dato === null ? 'GET' : 'POST', headers: intestazioni }, (risposta) => {
        const pezzi = [];
        risposta.on('data', (p) => pezzi.push(p));
        risposta.on('end', () => resolve({ codice: risposta.statusCode, json: JSON.parse(Buffer.concat(pezzi).toString('utf8')) }));
      });
      richiesta.on('error', reject);
      if (dato !== null) richiesta.write(dato);
      richiesta.end();
    });
  }
  const tutto = async () => (await chiedi('/api/tutto')).json;

  // 1. il primo giro, da solo
  const esito = await acceso.giraOra();
  assert.equal(esito.esito, 'ok', esito.errori.join('; '));
  assert.match(righe.at(-1), /^\[giro \d\d:\d\d\] ok$/);

  let s = await tutto();
  assert.deepEqual(s.sbk, { tipo: 'comando', finto: true, ok: true });
  assert.equal(s.modo, 'esempio');
  assert.equal(s.giro.esito, 'ok');
  assert.ok(s.giro.prossimo, 'il prossimo giro è programmato');
  assert.deepEqual(s.giorno.sezioni.map((x) => x.chiave), ['urgente', 'storie', 'relazioni', 'conoscenza']);

  // le tre email hanno già la bozza, con chi è la persona
  const risposte = s.bozze.filter((b) => b.motivo === 'risposta');
  assert.deepEqual(risposte.map((b) => b.persona.nome), ['Giulia Conti', 'Mario Rossi', 'Paolo Riva']);
  assert.ok(risposte.every((b) => b.stato === 'pronta' && b.testo.length > 40 && b.fondataSu > 0 && b.a && b.oggetto));
  assert.equal(risposte[1].persona.punteggio, 72.4);

  // la riunione vicina ha il brief con le schede e i punti aperti; quella lontana no
  const globex = s.riunioni.find((r) => /Globex/.test(r.titolo));
  const acme = s.riunioni.find((r) => /Acme/.test(r.titolo));
  assert.ok(globex.traMinuti >= 10 && globex.traMinuti <= 12);
  assert.deepEqual(globex.brief.partecipanti.map((p) => p.nome), ['Giulia Conti', 'Marco Ferri']);
  assert.ok(globex.brief.partecipanti[0].ruolo, 'il ruolo attuale arriva dal profilo');
  assert.ok(globex.brief.punti?.risposta.length > 20);
  assert.equal(acme.brief, null);

  // chi si raffredda davvero diventa una domanda
  assert.equal(s.decisioni.length, 1);
  assert.equal(s.decisioni[0].persona, 'Chiara Fontana');

  // un elenco solo, con scopo, metodo e punto
  assert.ok(s.task.some((x) => x.fonte === 'manager') && s.task.some((x) => x.fonte === 'sbk'));
  assert.ok(s.task.every((x) => x.scopo && x.metodo));
  assert.ok(s.task.filter((x) => x.tipo === 'email_reply').every((x) => x.stato === 'aspetta te' && x.collegato?.tipo === 'bozza'));
  assert.equal(s.task.find((x) => x.collegato?.id === globex.id).stato, 'aspetta te');

  // 2. la chat interroga la memoria
  assert.equal((await chiedi('/api/messaggio', { testo: 'chi è Mario Rossi?' })).codice, 200);
  await acceso.quieto();
  s = await tutto();
  assert.match(s.chat.at(-1).testo, /^Mario Rossi, Acme\. Punteggio 72,4\./);
  assert.deepEqual(s.chat.at(-1).rif, { tipo: 'persona', id: 'Mario Rossi' });
  assert.equal(s.ordini.aperti, 0);

  await chiedi('/api/messaggio', { testo: 'What did we agree with Acme on the pilot?' });
  await acceso.quieto();
  s = await tutto();
  assert.match(s.chat.at(-1).testo, /six-week pilot/i);
  assert.ok(s.chat.at(-1).fonti.length >= 1);

  // 3. la scheda di una persona, con la storia
  const giulia = (await chiedi('/api/persona?nome=Giulia%20Conti')).json;
  assert.equal(giulia.persona.azienda, 'Globex');
  assert.ok(giulia.persona.storia.ruoli.some((r) => r.valore === 'Partnerships Manager' && r.sostituitoDa));
  assert.ok(giulia.collegati.bozze.length >= 1 && giulia.collegati.riunioni.length >= 1);

  // 4. la persona dice sì: la bozza per riallacciare arriva, e resta una bozza
  assert.equal((await chiedi('/api/decisione', { id: s.decisioni[0].id, risposta: 'si' })).codice, 200);
  await acceso.quieto();
  s = await tutto();
  const riallaccio = s.bozze.find((b) => b.motivo === 'riallaccio');
  assert.equal(riallaccio.persona.nome, 'Chiara Fontana');
  assert.equal(riallaccio.stato, 'pronta');
  assert.equal(s.decisioni.length, 0);
  assert.match(s.chat.at(-1).testo, /^Bozza per riallacciare con Chiara Fontana pronta/);

  // 5. la persona ritocca una bozza e dice di averla inviata: il task si chiude
  assert.equal((await chiedi('/api/bozza', { id: risposte[0].id, azione: 'salva', testo: 'Hi Giulia, my own version.' })).codice, 200);
  assert.equal((await chiedi('/api/bozza', { id: risposte[0].id, azione: 'inviata' })).codice, 200);
  s = await tutto();
  assert.equal(s.task.find((x) => x.collegato?.id === risposte[0].id).stato, 'fatto');

  // 6. un altro giro non rifà niente
  const chatPrima = s.chat.length;
  const bozzePrima = s.bozze.length;
  assert.equal((await acceso.giraOra()).esito, 'ok');
  s = await tutto();
  assert.equal(s.chat.length, chatPrima);
  assert.equal(s.bozze.length, bozzePrima);

  // Jarvis non ha scritto niente nella cartella dati di SBK
  assert.deepEqual(elencoFile(config.sbk.cartellaDati), fileDiSbk);

  // 7. spento: non risponde più e il pid è tolto
  await acceso.ferma();
  assert.equal(fs.existsSync(path.join(config.cartellaDati, 'pannello.pid')), false);
  await assert.rejects(() => chiedi('/api/ping'));
});
