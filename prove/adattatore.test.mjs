// Prove dell'adattatore: come lancia i comandi di SBK e come traduce gli errori.
//
// Due modi:
// - di base, contro il SOSTITUTO DI PROVA (`sbk-finto/`), lanciato davvero come programma esterno su dati di
//   esempio generati in una cartella temporanea;
// - con `JARVIS_SBK_VERO=1`, contro il comando della configurazione vera (`config.json`): le prove «di forma»
//   girano uguali, quelle che conoscono i dati di esempio si saltano. Serve il giorno in cui arriva SBK vero.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { caricaConfig, RADICE } from '../lib/config.mjs';
import { ErroreSbk } from '../lib/errori.mjs';
import { argomento, creaAdattatore } from '../lib/sbk/adattatore.mjs';
import { eGiorno } from '../lib/ore.mjs';
import { cartellaTemporanea, configDiProva } from './aiuti.mjs';

const VERO = process.env.JARVIS_SBK_VERO === '1';
const ANCORA = '2026-03-12T09:00:00Z';

/** Una configurazione che punta al sostituto di prova, con i dati di esempio generati in una cartella temporanea. */
async function conSostituto(t) {
  if (VERO) return { config: caricaConfig().config, orologio: () => new Date() };
  const cartella = cartellaTemporanea(t);
  const config = configDiProva(cartella, {
    sbk: { finto: true, comando: ['node', path.join(RADICE, 'sbk-finto', 'sbk.mjs')], cartellaDati: 'sbk-data', tempoMassimoSecondi: 30 },
  });
  const { prepara } = await import('../sbk-finto/prepara.mjs');
  await prepara({ dati: config.sbk.cartellaDati, adesso: new Date(ANCORA) });
  return { config, orologio: () => new Date(ANCORA) };
}

test('argomento: una riga sola, mai un\'opzione, mai vuoto', () => {
  assert.equal(argomento('  Mario   Rossi '), 'Mario Rossi');
  assert.equal(argomento('--help'), 'help');
  assert.equal(argomento('- -x Mario'), 'x Mario');
  assert.equal(argomento('riga uno\nriga due\x00\x1b[31m'), 'riga uno riga due [31m');
  assert.equal(argomento('x'.repeat(900)).length, 500);
  assert.throws(() => argomento('   '), ErroreSbk);
  assert.throws(() => argomento('---'), ErroreSbk);
});

test('il comando si lancia senza shell: i caratteri speciali restano testo', async (t) => {
  const cartella = cartellaTemporanea(t);
  const eco = path.join(cartella, 'eco.mjs');
  // un finto SBK che stampa gli argomenti ricevuti dentro una scheda valida
  fs.writeFileSync(
    eco,
    'const a = process.argv.slice(2);\nconsole.log("==========\\n  " + JSON.stringify(a) + "\\n==========\\n  Data dir: " + (process.env.SBK_DATA_DIR ? 1 : 0) + " set\\n  No color: " + (process.env.NO_COLOR === "1" ? 1 : 0) + " set");\n',
  );
  const config = configDiProva(cartella, { sbk: { finto: true, comando: ['node', eco], cartellaDati: 'sbk-data', tempoMassimoSecondi: 20 } });
  const sbk = creaAdattatore(config);
  const cattivo = 'Mario" & echo PWNED > pwned.txt; $(whoami) `id` | more';
  const scheda = await sbk.persona(cattivo);
  assert.deepEqual(JSON.parse(scheda.nome), ['lookup', cattivo]);
  assert.equal(fs.existsSync(path.join(cartella, 'pwned.txt')), false);
  assert.equal(fs.existsSync('pwned.txt'), false);
  assert.deepEqual(scheda.conteggi.map((c) => [c.etichetta, c.numero]), [['Data dir', 1], ['No color', 1]]);
});

test('un comando che non esiste, che non risponde in tempo o che dà errore diventa un errore chiaro', async (t) => {
  const cartella = cartellaTemporanea(t);
  const manca = creaAdattatore(configDiProva(cartella, { sbk: { finto: true, comando: ['programma-che-non-esiste-xyz'], cartellaDati: 'sbk-data', tempoMassimoSecondi: 5 } }));
  await assert.rejects(() => manca.giorno(), (e) => e instanceof ErroreSbk && e.tipo === 'non-raggiungibile' && /non si trova/.test(e.message));
  assert.deepEqual(await manca.verifica(), { ok: false, errore: 'Il comando di SBK non si trova: controlla «sbk.comando» nella configurazione.' });

  const lento = path.join(cartella, 'lento.mjs');
  fs.writeFileSync(lento, 'setTimeout(() => {}, 60000);\n');
  const fermo = creaAdattatore(configDiProva(cartella, { sbk: { finto: true, comando: ['node', lento], cartellaDati: 'sbk-data', tempoMassimoSecondi: 1 } }));
  await assert.rejects(() => fermo.raffreddamento(), (e) => e.tipo === 'non-raggiungibile' && /entro 1 secondi/.test(e.message));

  const rotto = path.join(cartella, 'rotto.mjs');
  fs.writeFileSync(rotto, 'console.error(process.argv[2] === "lookup" ? `No match for "x"` : "database is locked\\nTraceback…"); process.exit(process.argv[2] === "lookup" ? 1 : 3);\n');
  const sbk = creaAdattatore(configDiProva(cartella, { sbk: { finto: true, comando: ['node', rotto], cartellaDati: 'sbk-data', tempoMassimoSecondi: 20 } }));
  await assert.rejects(() => sbk.persona('Nessuno'), (e) => e.tipo === 'non-trovato' && e.http === 404 && /non conosce nessuno/.test(e.message));
  await assert.rejects(() => sbk.giorno(), (e) => e.tipo === 'errore' && /«brief»: database is locked$/.test(e.message));
});

test('i task: si legge solo un file dentro la cartella dei task di SBK, mai quello indicato altrove', async (t) => {
  const cartella = cartellaTemporanea(t);
  const fuori = path.join(cartella, 'daily-tasks-2026-03-12.json');
  fs.writeFileSync(fuori, JSON.stringify({ date: '2026-03-12', tasks: [{ id: 'task_fuori', title: 'Da un file fuori posto' }] }));
  const config = configDiProva(cartella);
  const dentro = path.join(config.sbk.cartellaDati, 'l3', 'tasks');
  fs.mkdirSync(dentro, { recursive: true });
  fs.writeFileSync(path.join(dentro, 'daily-tasks-2026-03-11.json'), JSON.stringify({ date: '2026-03-11', tasks: [{ id: 'task_ieri', title: 'Di ieri' }] }));

  const sbk = creaAdattatore(config, { esegui: async () => ({ codice: 0, stdout: `1 task\n\nWritten to ${fuori}\n`, stderr: '' }), orologio: () => new Date(ANCORA) });
  // quello indicato sta fuori: non si usa; quello di oggi non c'è: si prende il più recente
  assert.deepEqual((await sbk.task()).task.map((x) => x.id), ['task_ieri']);

  fs.writeFileSync(path.join(dentro, 'daily-tasks-2026-03-12.json'), JSON.stringify({ date: '2026-03-12', tasks: [{ id: 'task_oggi', title: 'Di oggi' }] }));
  assert.deepEqual((await sbk.task()).task.map((x) => x.id), ['task_oggi']);

  fs.rmSync(dentro, { recursive: true });
  await assert.rejects(() => sbk.task(), (e) => e.tipo === 'formato');
});

test('la storia di una persona si legge solo con un id pulito', async (t) => {
  const cartella = cartellaTemporanea(t);
  const config = configDiProva(cartella);
  fs.writeFileSync(path.join(cartella, 'segreto.json'), JSON.stringify({ circle: 'inner', facts: [{ kind: 'role', value: 'NON DEVE USCIRE' }] }));
  const scheda = (id) => `==========\n  Mario Rossi\n  Score: 1  |  ID: ${id}\n==========\n`;
  const con = (id) => creaAdattatore(config, { esegui: async () => ({ codice: 0, stdout: scheda(id), stderr: '' }) });
  assert.equal((await con('../../segreto').persona('Mario Rossi')).storia, null);
  assert.equal((await con('person_senza_file').persona('Mario Rossi')).storia, null);
});

// -----------------------------------------------------------------------------------------------------------
// Contro il programma vero: il sostituto di prova, oppure SBK con JARVIS_SBK_VERO=1
// -----------------------------------------------------------------------------------------------------------

test('contro il programma: ogni comando risponde in una forma che l\'adattatore capisce', async (t) => {
  const { config, orologio } = await conSostituto(t);
  const sbk = creaAdattatore(config, { orologio });

  const verifica = await sbk.verifica();
  assert.equal(verifica.ok, true);

  const giorno = await sbk.giorno();
  assert.ok(eGiorno(giorno.data));
  assert.ok(giorno.sintesi.length > 20);
  assert.ok(giorno.sezioni.length >= 1);
  assert.ok(giorno.sezioni.every((s) => s.voci.length >= 1 && s.voci.every((v) => v.titolo)));

  const freddi = await sbk.raffreddamento();
  assert.ok(Array.isArray(freddi.righe));
  assert.ok(freddi.righe.every((r) => r.nome && r.cerchia && r.rapporto > 0 && ['freddo', 'tiepido', 'stabile'].includes(r.livello)));

  const task = await sbk.task();
  assert.ok(task.task.length >= 1 && task.task.length <= 15, 'SBK dà al massimo 15 task al giorno');
  assert.equal(task.scartati, 0);

  const email = await sbk.daRispondere();
  assert.ok(Array.isArray(email.email));
  if (email.email.length) {
    const bozza = await sbk.bozza(email.email[0].email ?? email.email[0].nome);
    assert.ok(bozza.testo.length > 20);
    const persona = await sbk.persona(email.email[0].nome);
    assert.ok(persona.nome);
  }

  const risposta = await sbk.cerca('what did we agree on the pilot?');
  assert.equal(typeof risposta.vuota, 'boolean');
  if (!risposta.vuota) assert.ok(risposta.risposta.length > 10);
});

test('contro il sostituto: i dati di esempio escono come nella pagina di SBK', { skip: VERO && 'vale solo per i dati di esempio' }, async (t) => {
  const { config, orologio } = await conSostituto(t);
  const sbk = creaAdattatore(config, { orologio });

  const mario = await sbk.persona('Mario Rossi');
  assert.equal(mario.nome, 'Mario Rossi');
  assert.equal(mario.azienda, 'Acme');
  assert.equal(mario.email, 'mario.rossi@acme.example');
  assert.equal(mario.punteggio, 72.4);
  assert.equal(mario.id, 'person_3f9a1c');
  assert.equal(mario.ultimoContatto, '2026-03-10');
  assert.equal(mario.conteggi.find((c) => c.etichetta === 'Email').numero, 41);
  assert.equal(mario.conteggi.find((c) => c.etichetta === 'Meetings').numero, 6);
  assert.equal(mario.conteggi.find((c) => c.etichetta === 'Attio notes').numero, 3);
  assert.deepEqual(mario.alias, ['mario.rossi@acme.example', 'm.rossi@acme.example']);
  assert.ok(mario.storia, 'la storia arriva dal profilo su disco');
  assert.ok(mario.storia.ruoli.length >= 2);
  assert.ok(mario.storia.ruoli.some((r) => r.sostituitoDa), 'un ruolo vecchio resta come storia');
  assert.ok(mario.storia.promesse.some((p) => /pilot proposal/i.test(p.testo)));
  assert.equal(mario.storia.settimane.length, 18);

  // anche per email e senza distinguere maiuscole
  assert.equal((await sbk.persona('MARIO.ROSSI@acme.example')).nome, 'Mario Rossi');
  await assert.rejects(() => sbk.persona('Persona Che Non Esiste'), (e) => e.tipo === 'non-trovato');

  const giorno = await sbk.giorno();
  assert.equal(giorno.data, '2026-03-12');
  assert.deepEqual(giorno.sezioni.map((s) => s.chiave), ['urgente', 'storie', 'relazioni', 'conoscenza']);
  assert.ok(giorno.sezioni[0].voci[0].azione);

  const freddi = await sbk.raffreddamento();
  assert.deepEqual(freddi.righe.map((r) => [r.nome, r.cerchia, r.rapporto, r.livello]), [
    ['Chiara Fontana', 'inner', 2.1, 'freddo'],
    ['Lucia Bianchi', 'affinity', 1.6, 'tiepido'],
    ['Paolo Riva', 'sympathy', 1.3, 'tiepido'],
  ]);
  assert.deepEqual(freddi.avvisi, { fatti: 3, massimo: 5 });

  const email = await sbk.daRispondere();
  assert.equal(email.totale, 3);
  assert.deepEqual(email.email.map((e) => [e.nome, e.email, e.oggetto, e.ricevuta]), [
    ['Giulia Conti', 'giulia.conti@globex.example', 'Term sheet markup', '2026-03-11'],
    ['Mario Rossi', 'mario.rossi@acme.example', 'Pilot, next steps', '2026-03-09'],
    ['Paolo Riva', 'paolo.riva@initech.example', 'Intro to our CTO', '2026-03-10'],
  ]);

  const bozza = await sbk.bozza('giulia.conti@globex.example');
  assert.equal(bozza.a, 'giulia.conti@globex.example');
  assert.match(bozza.oggetto, /^Re: Term sheet markup$/);
  assert.match(bozza.testo, /^Hi Giulia, thanks for the markup\. On the two open points, here's where we land\./);
  assert.equal(bozza.fondataSu, 14);
  assert.doesNotMatch(bozza.testo, /grounded in|Draft ·/);
  assert.equal((await sbk.bozza('Chiara Fontana')).oggetto, 'Catching up');
  await assert.rejects(() => sbk.bozza('Tom Baker'), (e) => e.tipo === 'non-trovato');

  const task = await sbk.task();
  assert.equal(task.data, '2026-03-12');
  const tipi = new Set(task.task.map((x) => x.tipo));
  for (const tipo of ['meeting_prep', 'email_reply', 'slack_thread', 'action_item', 'reconnect', 'entity_review', 'milestone']) {
    assert.ok(tipi.has(tipo), `manca un task di tipo ${tipo}`);
  }
  assert.equal(tipi.has('altro'), false);
  const riunioni = task.task.filter((x) => x.riunione).map((x) => x.riunione);
  const globex = riunioni.find((r) => /Globex/.test(r.titolo));
  assert.equal(globex.inizio, '2026-03-12T09:12:00.000Z', 'la riunione di esempio comincia 12 minuti dopo l\'ancora');
  assert.deepEqual(globex.partecipanti.map((p) => p.nome), ['Giulia Conti', 'Marco Ferri']);
  assert.equal(globex.argomento, 'Globex term sheet');
  assert.ok(task.task.filter((x) => x.tipo === 'email_reply').every((x) => x.email?.da && x.email?.oggetto));
  for (const x of task.task.filter((y) => y.quadrante === 'Q1')) assert.ok(x.punteggio >= 70, 'Q1 solo da 70 in su');

  const pilota = await sbk.cerca('what did we agree with Acme on the pilot?');
  assert.match(pilota.risposta, /six-week pilot on two sites/i);
  assert.ok(pilota.fonti.some((f) => f.tipo === 'email' && /pilot scope/i.test(f.titolo)));
  assert.doesNotMatch(pilota.risposta, /\[email, \d{4}/, 'le citazioni in coda si tolgono');
  const termini = await sbk.cerca('What is still open on Globex term sheet?');
  assert.equal(termini.vuota, false);
  const niente = await sbk.cerca('qwertyuiop zxcvbnm');
  assert.equal(niente.vuota, true);
});
