// Prove del cervello: sapere se è acceso, l'attesa che lo sveglia, a chi vanno gli ordini, i comandi che usa,
// e il lanciatore della sessione. Al posto di Claude Code c'è sempre `prove/finti/claude-finto.mjs`:
// nessuna prova avvia una sessione vera.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { avvia } from '../avvia.mjs';
import { ambientePulito, argomentiSessione, impostazioniDiModo, sessione } from '../cervello/sessione.mjs';
import { attendi, attesaRimasta, attesaViva, chiudiAttesaSenzaCervello, nomeSerratura, processoVivo, ripulisciSegnoRimasto, statoCervello } from '../lib/cervello.mjs';
import { normalizzaConfig, RADICE } from '../lib/config.mjs';
import { apriDati } from '../lib/dati.mjs';
import { ErroreJarvis } from '../lib/errori.mjs';
import { creaGiro } from '../lib/giro.mjs';
import { creaEsecutore } from '../lib/ordini.mjs';
import { trovaProgramma } from '../lib/programmi.mjs';
import { nascitaDiQuestoProcesso, nascitaProcesso, stessoProcesso } from '../lib/sistema.mjs';
import { esegui } from '../jarvis.mjs';
import { barra } from '../pannello/pubblico/viste.js';
import { cartellaTemporanea, configDiProva, freniAccesiIn, orologioFinto, sbkInMemoria } from './aiuti.mjs';

const CLAUDE_FINTO = path.join(RADICE, 'prove', 'finti', 'claude-finto.mjs');
const pausa = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Un pid che di sicuro non è vivo: quello di un processo appena finito. */
async function pidMorto() {
  const figlio = spawn(process.execPath, ['-e', '0'], { stdio: 'ignore' });
  await new Promise((resolve) => figlio.once('exit', resolve));
  return figlio.pid;
}

function prepara(t) {
  const cartella = cartellaTemporanea(t);
  const config = configDiProva(cartella);
  const orologio = orologioFinto();
  const sbk = sbkInMemoria(orologio);
  const dati = apriDati(config.cartellaDati, { orologio });
  const giro = creaGiro({ config, dati, sbk, orologio });
  const esecutore = creaEsecutore({ config, dati, sbk, giro, orologio });
  const comando = (...argomenti) => esegui(argomenti, { config, orologio, sbk });
  return { cartella, config, orologio, sbk, dati, giro, esecutore, comando };
}

test('acceso o spento: conta il processo vivo, non il file rimasto', async (t) => {
  const { dati } = prepara(t);
  assert.deepEqual(statoCervello(dati), { acceso: false, dal: null });

  dati.scriviCervello(process.pid);
  assert.equal(statoCervello(dati).acceso, true);
  assert.ok(statoCervello(dati).dal);

  // un'altra copia non cancella il segno di chi è acceso
  dati.togliCervello(process.pid + 1);
  assert.equal(statoCervello(dati).acceso, true);
  dati.togliCervello(process.pid);
  assert.equal(statoCervello(dati).acceso, false);

  // il processo è morto senza pulire: il file c'è ancora, ma il cervello è spento
  dati.scriviCervello(await pidMorto());
  assert.ok(dati.leggiCervello());
  assert.equal(statoCervello(dati).acceso, false);
  assert.equal(processoVivo(0), false);
  assert.equal(processoVivo(-5), false);
});

/** Un altro programma vivo, che fa la parte di quello che stamattina ha preso il pid del cervello di ieri. */
async function unAltroProgramma(t) {
  const figlio = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { stdio: 'ignore' });
  t.after(() => figlio.kill());
  await new Promise((resolve) => figlio.once('spawn', resolve));
  return figlio.pid;
}

test('quando è nato un processo: lo dice il sistema; un processo di sistema o che non c\'è non è dei nostri', () => {
  // le risposte del sistema, una per una (senza lanciarlo)
  const windows = (uscita) => nascitaProcesso(1234, { sistema: 'win32', esegui: () => uscita });
  assert.equal(windows('2026-11-27T11:03:02.0734861Z\r\n'), Date.parse('2026-11-27T11:03:02.073Z'));
  assert.deepEqual([windows('ASSENTE'), windows('NEGATO'), windows('boh')], ['assente', 'negato', null]);
  assert.equal(nascitaProcesso(1234, { sistema: 'win32', esegui: () => { throw new Error('tempo scaduto'); } }), null, 'il sistema non ha risposto: non si sa');
  const mac = (fai) => nascitaProcesso(1234, { sistema: 'darwin', esegui: fai });
  assert.equal(mac(() => 'Fri Nov 27 11:03:02 2026\n'), Date.parse('Fri Nov 27 11:03:02 2026'));
  assert.equal(mac(() => { const e = new Error('nessuno'); e.status = 1; throw e; }), 'assente');
  assert.equal(mac(() => ''), 'assente');
  assert.equal(nascitaProcesso(0), 'assente');

  const nato = Date.parse('2026-11-27T11:00:00Z');
  const stesso = (risposta) => stessoProcesso(1234, nato, { nascita: () => risposta });
  assert.deepEqual([stesso(nato + 60), stesso(nato + 4000), stesso(nato + 86400000), stesso('negato'), stesso('assente'), stesso(null)],
    [true, true, false, false, false, null]);
  assert.equal(stessoProcesso(1234, undefined, { nascita: () => nato }), null, 'un segno senza l\'ora di nascita: non si sa');

  // e dal vero, su questo computer: questo processo è nato quando dice Node
  assert.equal(stessoProcesso(process.pid, nascitaDiQuestoProcesso()), true);
  assert.equal(stessoProcesso(process.pid, nascitaDiQuestoProcesso() - 86400000), false);
});

test('dopo lo spegnimento della notte il segno rimasto si toglie, anche se il suo pid oggi è di un altro programma', async (t) => {
  const { dati } = prepara(t);
  const altro = await unAltroProgramma(t);
  // il segno di ieri sera: il processo è nato ieri; oggi quel pid è di un altro programma, vivo
  dati.scriviCervello(altro, { nato: Date.now() - 20 * 3600000 });
  assert.equal(statoCervello(dati).acceso, true, 'dal solo pid sembrerebbe acceso');
  assert.equal(ripulisciSegnoRimasto(dati), true);
  assert.equal(dati.leggiCervello(), null);
  assert.deepEqual(statoCervello(dati), { acceso: false, dal: null });

  // il segno del processo giusto resta (qui: quando il sistema dice che è nato proprio allora)
  dati.scriviCervello(altro, { nato: 1000 });
  assert.equal(ripulisciSegnoRimasto(dati, { stesso: () => true }), false);
  assert.equal(dati.leggiCervello().pid, altro);
  // se il sistema non risponde non si tocca niente; un segno di una versione di prima, senza l'ora di nascita, nemmeno
  assert.equal(ripulisciSegnoRimasto(dati, { stesso: () => null }), false);
  fs.writeFileSync(path.join(dati.cartella, 'cervello.json'), JSON.stringify({ pid: altro, dal: '2026-03-12T08:00:00.000Z' }));
  assert.equal(ripulisciSegnoRimasto(dati), false);
  assert.equal(statoCervello(dati).acceso, true);
  // il segno scritto da questo stesso processo non si guarda nemmeno
  dati.scriviCervello(process.pid, { nato: 1 });
  assert.equal(ripulisciSegnoRimasto(dati, { stesso: () => { throw new Error('non doveva chiedere'); } }), false);
  dati.togliCervello(process.pid);
});

test('il lanciatore parte anche se è rimasto il segno di ieri con un pid ripreso da un altro programma', async (t) => {
  const { config, file, registro } = configSuFile(t);
  const dati = apriDati(config.cartellaDati);
  dati.scriviCervello(await unAltroProgramma(t), { nato: Date.now() - 20 * 3600000 });
  const ambiente = { ...process.env, FINTO_CLAUDE_REGISTRO: registro, FINTO_CLAUDE_MS: '200', FINTO_CLAUDE_CODICE: '0' };
  assert.equal(await sessione({ config, fileConfig: file, ambiente, stdio: 'ignore' }), 0, 'non dice «già acceso»');
  assert.equal(fs.readFileSync(registro, 'utf8').trim().split('\n').length, 1, 'la sessione è partita');
  assert.equal(dati.leggiCervello(), null, 'e alla fine il segno è tolto');
});

test('il pannello che si accende toglie il segno rimasto, così gli ordini non vanno a un cervello che non c\'è', async (t) => {
  const { config } = configSuFile(t);
  const dati = apriDati(config.cartellaDati);
  dati.scriviCervello(await unAltroProgramma(t), { nato: Date.now() - 20 * 3600000 });
  const righe = [];
  const acceso = await avvia({ config, scrivi: (r) => righe.push(r), sbk: sbkInMemoria(() => new Date()) });
  t.after(() => acceso.ferma());
  assert.equal(dati.leggiCervello(), null);
  assert.ok(righe.some((r) => /Tolto il segno di un cervello che non c'è più/.test(r)), righe.join('\n'));
});

test('l\'attesa finisce appena arriva un ordine per il cervello, e ne basta una', async (t) => {
  const { dati } = prepara(t);
  assert.equal(await attesaViva(dati.cartella), null);

  const prima = attendi({ dati, controlloMs: 100 });
  await pausa(300);
  assert.equal((await attesaViva(dati.cartella)).pid, process.pid);
  assert.equal((await attendi({ dati })).esito, 'occupata', 'una seconda attesa sugli stessi dati non parte');

  // un ordine dell'esecutore non la sveglia; uno affidato al cervello sì
  const suo = dati.creaOrdine({ tipo: 'testo', testo: 'chi è Mario Rossi' });
  await pausa(400);
  const mio = dati.creaOrdine({ tipo: 'testo', testo: 'prepara la nota per la call' });
  dati.affidaOrdine(mio.id, 'cervello');
  assert.deepEqual(await prima, { esito: 'ordini', ordini: [mio.id] });
  assert.equal(await attesaViva(dati.cartella), null, 'finita l\'attesa la serratura è libera');
  assert.deepEqual(dati.ordiniNuovi().map((o) => o.id), [suo.id]);

  // se l'ordine c'è già non aspetta nemmeno; se non arriva niente finisce allo scadere
  assert.deepEqual(await attendi({ dati }), { esito: 'ordini', ordini: [mio.id] });
  dati.prendiOrdine(mio.id);
  assert.deepEqual(await attendi({ dati, massimoMs: 300, controlloMs: 100 }), { esito: 'nessuno' });
});

/**
 * Un'attesa «orfana»: un altro processo che tiene la serratura e risponde come un'attesa, con `dal` e (se c'è)
 * `sessione`. Senza `sessione` è com'era un'attesa prima di questa correzione. Resta accesa finché qualcuno non la
 * ferma (al massimo un minuto).
 */
async function attesaOrfana(t, cartellaDati, { dal, sessione = '', dicePid = 0 }) {
  const codice = [
    "const net = require('node:net');",
    'const [nome, dal, sessione, dicePid] = process.argv.slice(1);',
    // `dicePid`: il pid che dichiara, se non è il suo (per fare un'attesa che non si riesce a chiudere)
    'const io = { pid: Number(dicePid) || process.pid, dal };',
    'if (sessione) io.sessione = sessione;',
    "const serratura = net.createServer((p) => { p.on('error', () => {}); p.end(JSON.stringify(io) + '\\n'); });",
    "serratura.listen(nome, () => process.stdout.write('pronta\\n'));",
    'setTimeout(() => process.exit(0), 60000);',
  ].join('\n');
  const figlio = spawn(process.execPath, ['-e', codice, nomeSerratura(cartellaDati), dal, sessione, String(dicePid)], { stdio: ['ignore', 'pipe', 'ignore'] });
  const uscito = new Promise((resolve) => figlio.once('exit', resolve));
  t.after(() => figlio.kill());
  await new Promise((resolve, reject) => {
    figlio.stdout.on('data', (pezzo) => (String(pezzo).includes('pronta') ? resolve() : null));
    figlio.once('exit', () => reject(new Error('l\'attesa orfana non è partita')));
  });
  return { pid: figlio.pid, uscito };
}

async function aspettaChe(condizione, ms = 5000) {
  const fine = Date.now() + ms;
  while (Date.now() < fine) {
    if (await condizione()) return true;
    await pausa(50);
  }
  return false;
}

test('un\'attesa rimasta da una sessione di prima (anche di una versione di prima) non blocca: si chiude e si prende la serratura', async (t) => {
  const { dati } = prepara(t);
  // com'era stamattina: l'attesa della sessione di ieri, che non diceva per quale sessione aspettava
  const orfana = await attesaOrfana(t, dati.cartella, { dal: '2020-01-01T08:00:00.000Z' });
  assert.equal((await attesaViva(dati.cartella)).pid, orfana.pid);

  dati.scriviCervello(process.pid); // la sessione nuova
  t.after(() => dati.togliCervello(process.pid));
  const mia = attendi({ dati, controlloMs: 100 });
  assert.ok(await aspettaChe(async () => (await attesaViva(dati.cartella))?.pid === process.pid), 'la sessione nuova ha la sua attesa');
  await orfana.uscito;
  assert.equal((await attesaViva(dati.cartella)).sessione, statoCervello(dati).dal, 'l\'attesa nuova dice per quale sessione aspetta');

  // e la sveglia funziona: l'ordine per il cervello la chiude
  const ordine = dati.creaOrdine({ tipo: 'testo', testo: 'prepara la nota per la call' });
  dati.affidaOrdine(ordine.id, 'cervello');
  assert.deepEqual(await mia, { esito: 'ordini', ordini: [ordine.id] });
});

test('un\'attesa legata a un\'altra sessione si sostituisce; nella stessa sessione ne basta una', async (t) => {
  const { dati } = prepara(t);
  dati.scriviCervello(process.pid);
  t.after(() => dati.togliCervello(process.pid));
  const sessione = statoCervello(dati).dal;
  const orfana = await attesaOrfana(t, dati.cartella, { dal: sessione, sessione: '2020-01-01T08:00:00.000Z' });

  const mia = attendi({ dati, controlloMs: 100 });
  assert.ok(await aspettaChe(async () => (await attesaViva(dati.cartella))?.pid === process.pid));
  await orfana.uscito;
  // una seconda attesa della stessa sessione non chiude la prima
  assert.equal((await attendi({ dati })).esito, 'occupata');
  assert.equal((await attesaViva(dati.cartella)).pid, process.pid);

  const ordine = dati.creaOrdine({ tipo: 'testo', testo: 'ciao' });
  dati.affidaOrdine(ordine.id, 'cervello');
  assert.deepEqual(await mia, { esito: 'ordini', ordini: [ordine.id] });

  // quando decidere: senza sessione non si tocca niente; con la sessione conta per quale aspetta, o quando è partita
  assert.equal(attesaRimasta({ pid: 1, dal: '2020-01-01T00:00:00.000Z', sessione: null }, null), false);
  assert.equal(attesaRimasta({ pid: 1, dal: '2020-01-01T00:00:00.000Z', sessione: 'a' }, 'a'), false);
  assert.equal(attesaRimasta({ pid: 1, dal: '2020-01-01T00:00:00.000Z', sessione: 'a' }, 'b'), true);
  assert.equal(attesaRimasta({ pid: 1, dal: '2026-03-12T10:00:00.000Z', sessione: null }, '2026-03-12T09:00:00.000Z'), false);
  assert.equal(attesaRimasta({ pid: 1, dal: '2026-03-12T08:00:00.000Z', sessione: null }, '2026-03-12T09:00:00.000Z'), true);
});

test('una finestra del cervello rimasta aperta da prima non si prende la sveglia della sessione nuova', async (t) => {
  const { dati, comando } = prepara(t);
  dati.scriviCervello(process.pid);
  t.after(() => dati.togliCervello(process.pid));
  const accesa = statoCervello(dati).dal;
  // la sessione accesa aspetta…
  const mia = attendi({ dati, sessione: accesa, controlloMs: 100 });
  assert.ok(await aspettaChe(async () => (await attesaViva(dati.cartella))?.pid === process.pid));
  // …e la sessione vecchia, con la sua ora di accensione, non aspetta e non le toglie niente
  assert.deepEqual(await attendi({ dati, sessione: '2020-01-01T08:00:00.000Z' }), { esito: 'superata' });
  const ordine = dati.creaOrdine({ tipo: 'testo', testo: 'ciao' });
  dati.affidaOrdine(ordine.id, 'cervello');
  assert.deepEqual(await attendi({ dati, sessione: '2020-01-01T08:00:00.000Z' }), { esito: 'superata' }, 'nemmeno con un ordine pronto: non lo prende');
  assert.deepEqual(await mia, { esito: 'ordini', ordini: [ordine.id] });

  // dal terminale della sessione vecchia il comando lo dice, e dice di non riaccenderla
  const prima = process.env.JARVIS_SBK_SESSIONE;
  process.env.JARVIS_SBK_SESSIONE = '2020-01-01T08:00:00.000Z';
  try {
    assert.match(await comando('attendi'), /^attesa chiusa: questa sessione del cervello non è più quella accesa\. Non riaccendere l'attesa\.$/);
  } finally {
    if (prima === undefined) delete process.env.JARVIS_SBK_SESSIONE;
    else process.env.JARVIS_SBK_SESSIONE = prima;
  }
});

test('un\'attesa rimasta che non si riesce a chiudere non passa per «già in attesa»: lo dice', async (t) => {
  const { dati, comando } = prepara(t);
  // un'attesa di un'altra sessione che dichiara un pid che non si può fermare (qui: quello della prova stessa)
  await attesaOrfana(t, dati.cartella, { dal: '2020-01-01T08:00:00.000Z', sessione: '2020-01-01T08:00:00.000Z', dicePid: process.pid });
  dati.scriviCervello(process.pid);
  t.after(() => dati.togliCervello(process.pid));
  const esito = await attendi({ dati });
  assert.equal(esito.esito, 'rimasta');
  await assert.rejects(() => comando('attendi'), (e) => e instanceof ErroreJarvis && e.codice === 4 && /^attesa rimasta: .*\(processo \d+\).*va chiusa a mano\.$/.test(e.message));
});

test('l\'attesa si chiude da sola quando la sessione per cui aspettava finisce, e libera la serratura', async (t) => {
  const { dati } = prepara(t);
  dati.scriviCervello(process.pid);
  const mia = attendi({ dati, controlloMs: 50 });
  assert.ok(await aspettaChe(async () => (await attesaViva(dati.cartella))?.pid === process.pid));
  dati.togliCervello(process.pid);
  assert.deepEqual(await mia, { esito: 'superata' });
  assert.equal(await attesaViva(dati.cartella), null);
});

test('con il cervello spento l\'attesa rimasta si chiude; con il cervello acceso non si tocca', async (t) => {
  const { dati } = prepara(t);
  const orfana = await attesaOrfana(t, dati.cartella, { dal: '2020-01-01T08:00:00.000Z' });
  dati.scriviCervello(process.pid);
  assert.equal(await chiudiAttesaSenzaCervello(dati), null, 'cervello acceso: l\'attesa potrebbe essere sua');
  assert.equal((await attesaViva(dati.cartella)).pid, orfana.pid);
  dati.togliCervello(process.pid);
  assert.equal(await chiudiAttesaSenzaCervello(dati), orfana.pid);
  await orfana.uscito;
  assert.equal(await attesaViva(dati.cartella), null);
  assert.equal(await chiudiAttesaSenzaCervello(dati), null, 'non c\'è più niente da chiudere');
});

test('a chi vanno gli ordini: cervello acceso, cervello spento', async (t) => {
  const { dati, esecutore, sbk } = prepara(t);

  // spento: una frase libera è una domanda alla memoria di SBK
  dati.creaOrdine({ tipo: 'testo', testo: 'Cosa resta aperto con Globex?' });
  await esecutore.esegui();
  assert.match(dati.chat().at(-1).testo, /^Two points are still open/);
  assert.equal(dati.ordiniPerCervello().length, 0);

  // acceso: la frase libera aspetta il cervello, senza passare da SBK
  dati.scriviCervello(process.pid);
  sbk.chiamate.length = 0;
  const libero = dati.creaOrdine({ tipo: 'testo', testo: 'Prepara una nota per la call con Globex' });
  const rapido = dati.creaOrdine({ tipo: 'testo', testo: 'chi è Mario Rossi' });
  await esecutore.esegui();
  assert.deepEqual(dati.ordiniPerCervello().map((o) => o.id), [libero.id]);
  assert.equal(sbk.chiamate.some((c) => c.startsWith('cerca')), false);
  // i comandi rapidi restano dell'esecutore: rispondono subito e non costano token
  assert.match(dati.chat().at(-1).testo, /^Mario Rossi, Acme/);
  assert.equal(dati.leggiOrdine(rapido.id).stato, 'fatto');
  assert.equal(esecutore.daFare(), false, 'l\'ordine del cervello non è lavoro dell\'esecutore');
});

test('se il cervello si spegne gli ordini non restano appesi', async (t) => {
  const { dati, esecutore } = prepara(t);
  dati.scriviCervello(process.pid);
  const inCoda = dati.creaOrdine({ tipo: 'testo', testo: 'Cosa resta aperto con Globex?' });
  const preso = dati.creaOrdine({ tipo: 'testo', testo: 'Scrivi la proposta per Acme' });
  await esecutore.esegui();
  dati.prendiOrdine(preso.id);
  assert.equal(dati.ordiniPerCervello({ tutti: true }).length, 2);

  dati.scriviCervello(await pidMorto());
  assert.equal(esecutore.daFare(), true);
  await esecutore.esegui();

  // quello in coda torna all'esecutore e va alla memoria; quello che il cervello aveva preso si chiude, dicendolo
  assert.equal(dati.leggiOrdine(inCoda.id).stato, 'fatto');
  assert.ok(dati.chat().some((m) => m.ordine === inCoda.id && /^Two points are still open/.test(m.testo)));
  assert.equal(dati.leggiOrdine(preso.id).stato, 'bloccato');
  assert.ok(dati.chat().some((m) => m.da === 'sistema' && m.ordine === preso.id && /si è spento/.test(m.testo)));
  assert.equal(dati.ordiniAperti().length, 0);
  assert.equal(esecutore.daFare(), false);
});

test('i comandi del cervello: prende un ordine, risponde, lo chiude', async (t) => {
  const { dati, esecutore, comando } = prepara(t);
  dati.scriviCervello(process.pid);
  assert.equal(await comando('ordini'), 'Nessun ordine per il cervello.');

  const ordine = dati.creaOrdine({ tipo: 'testo', testo: 'Prepara una nota per la call con Globex' });
  const altro = dati.creaOrdine({ tipo: 'testo', testo: 'chi è Mario Rossi' });
  await esecutore.esegui();

  const elenco = await comando('ordini');
  assert.match(elenco, new RegExp(`^${ordine.id} · testo · nuovo · \\d\\d:\\d\\d\\n  «Prepara una nota per la call con Globex»$`));

  assert.equal(await comando('ordine', ordine.id, 'preso', '--risposta', 'Ricevuto: preparo la nota.'), 'Ordine preso.');
  await assert.rejects(() => comando('ordine', ordine.id, 'preso'), (e) => e.codice === 3 && /già preso/.test(e.message));
  assert.equal(await comando('ordine', ordine.id, 'risposta', 'Ho', 'letto', 'la scheda di Giulia.'), 'Risposta scritta in chat.');
  assert.equal(await comando('ordini'), 'Nessun ordine per il cervello.', 'quelli presi escono dall\'elenco di base');
  assert.match(await comando('ordini', '--tutti'), /· testo · preso ·/);
  assert.equal(await comando('ordine', ordine.id, 'fatto', '--esito=Nota pronta: è in Da rispondere.'), 'Ordine chiuso: fatto.');

  const righe = dati.chat().filter((m) => m.ordine === ordine.id).map((m) => `${m.da}: ${m.testo}`);
  assert.deepEqual(righe, ['jarvis: Ricevuto: preparo la nota.', 'jarvis: Ho letto la scheda di Giulia.', 'jarvis: Nota pronta: è in Da rispondere.']);
  assert.equal(dati.leggiOrdine(ordine.id).stato, 'fatto');
  assert.equal(dati.leggiOrdine(ordine.id).risposte.length, 1);

  // il cervello non tocca gli ordini dell'esecutore, e gli usi sbagliati si fermano prima di fare danni
  await assert.rejects(() => comando('ordine', altro.id, 'fatto', '--esito', 'x'), (e) => e.codice === 3 && /non è affidato al cervello/.test(e.message));
  await assert.rejects(() => comando('ordine', 'idchenonesiste00', 'preso'), (e) => e.http === 404);
  await assert.rejects(() => comando('ordine', '../../x', 'preso'), ErroreJarvis);
  await assert.rejects(() => comando('ordine', ordine.id, 'risposta', 'dopo la chiusura'), (e) => e.http === 409);
  await assert.rejects(() => comando('ordine', ordine.id), (e) => e.codice === 2);
  await assert.rejects(() => comando('ordini', '--inventata'), (e) => e.codice === 2 && /Opzione sconosciuta: --inventata/.test(e.message));

  const secondo = dati.creaOrdine({ tipo: 'testo', testo: 'Un altro lavoro' });
  await esecutore.esegui();
  await comando('ordine', secondo.id, 'preso');
  await assert.rejects(() => comando('ordine', secondo.id, 'fatto'), (e) => e.codice === 2 && /--esito/.test(e.message));
  await assert.rejects(() => comando('ordine', secondo.id, 'fatto', '--esito'), (e) => e.codice === 2 && /manca il testo/.test(e.message));
  assert.equal(await comando('ordine', secondo.id, 'bloccato', '--esito', 'Mi manca l\'accesso al documento.'), 'Ordine chiuso: bloccato.');
  assert.equal(dati.chat().at(-1).testo, 'Mi sono fermato: Mi manca l\'accesso al documento.');
});

test('il cervello chiede con «decidi», e la risposta della persona gli torna come ordine', async (t) => {
  const { dati, esecutore, comando } = prepara(t);
  dati.scriviCervello(process.pid);

  const aperta = await comando('decidi', 'Mando', 'la proposta ad Acme con lo sconto del 10%?', '--dettaglio', 'Con il sì preparo la bozza con lo sconto; con il no resto sul listino.');
  const id = aperta.match(/\((dec_[a-z0-9]+)\)/)[1];
  assert.match(aperta, /^Domanda aperta in «Da decidere»/);
  assert.match(await comando('decidi', 'mando la proposta ad acme con lo sconto del 10%?'), /già aperta/);
  const decisione = dati.leggiDecisioni()[0];
  assert.deepEqual([decisione.tipo, decisione.stato, decisione.domanda], ['cervello', 'aperta', 'Mando la proposta ad Acme con lo sconto del 10%?']);

  // la persona risponde dal pannello: il server chiude la decisione e scrive l'ordine
  dati.rispondiDecisione(id, 'no');
  const ordine = dati.creaOrdine({ tipo: 'decisione', decisione: { id, risposta: 'no' } });
  await esecutore.esegui();
  assert.deepEqual(dati.ordiniPerCervello().map((o) => o.id), [ordine.id]);
  assert.match(await comando('ordini'), /· decisione · nuovo ·.*\n {2}Avevi chiesto: «Mando la proposta ad Acme con lo sconto del 10%\?»\n {2}Risposta della persona: no$/);

  await assert.rejects(() => comando('decidi'), (e) => e.codice === 2);
  await assert.rejects(() => comando('decidi', 'x'.repeat(301)), /300 caratteri/);
});

test('la risposta a una domanda del cervello resta in coda anche se in quel momento è spento', async (t) => {
  const { dati, esecutore, comando } = prepara(t);
  const aperta = await comando('decidi', 'Procedo?');
  const id = aperta.match(/\((dec_[a-z0-9]+)\)/)[1];
  dati.rispondiDecisione(id, 'si');
  const ordine = dati.creaOrdine({ tipo: 'decisione', decisione: { id, risposta: 'si' } });
  await esecutore.esegui();
  assert.equal(dati.leggiOrdine(ordine.id).per, 'cervello');
  assert.equal(dati.chat().at(-1).testo, 'Risposta registrata: il cervello la legge appena si riaccende.');
  await esecutore.esegui();
  assert.equal(dati.leggiOrdine(ordine.id).stato, 'nuovo', 'non viene ripresa né chiusa: la aspetta lui');
});

test('«prossimo» dà il task da portare avanti con quello che SBK sa; «task aspetta» lo ferma sulla persona', async (t) => {
  const { dati, giro, comando, sbk } = prepara(t);
  assert.equal(await comando('prossimo'), 'Nessun task del task manager da portare avanti adesso.');
  await giro.gira();

  const prossimo = await comando('prossimo');
  assert.match(prossimo, /^ES-12 · Preparare la proposta per il pilota Acme \[in corso\] {2}\(man_ES-12\)\nScopo: Dare ad Acme una proposta chiara\.\nMetodo: Scrivo la proposta e te la faccio rivedere\.\nA che punto è: non ancora iniziato\n/);
  assert.match(prossimo, /\nCosa sa SBK di Mario Rossi: Acme, punteggio 72,4, ultimo contatto 2 giorni fa\.\n/);
  assert.match(prossimo, /Dopo questo ce ne sono altri 1\.$/);

  assert.equal(await comando('punto', 'ES-12', 'Preso in carico: rileggo gli accordi sul pilota.'), 'Punto scritto.');
  assert.equal(await comando('task', 'aspetta', 'ES-12', 'Finito:', 'la proposta è in bozza, guardala.'), 'Task in attesa della persona.');
  const task = dati.leggiTask().find((x) => x.id === 'man_ES-12');
  assert.equal(task.stato, 'aspetta te');
  assert.equal(task.punto.testo, 'Finito: la proposta è in bozza, guardala.');
  // quello fermo sulla persona non è più «il prossimo»: si passa al task dopo
  assert.match(await comando('prossimo'), /^ES-18 · Scrivere la guida di avvio per Initech \[da fare\]/);

  // un nuovo punto lo rimette in corso; il «fatto» lo decide la persona
  await comando('punto', 'ES-12', 'Riaperto: correggo i prezzi.');
  assert.equal(dati.leggiTask().find((x) => x.id === 'man_ES-12').stato, 'in corso');
  await assert.rejects(() => comando('task', 'aspetta', 'ES-12'), (e) => e.codice === 2);

  sbk.rotto = 'non-raggiungibile';
  assert.match(await comando('prossimo'), /\nSBK non risponde: Il comando di SBK non si trova/);
});

test('nel pannello: la riga del cervello nella barra', () => {
  const adesso = '2026-03-12T09:00:00Z';
  const base = { nome: 'Jarvis SBK', giro: {}, sbk: { finto: true, ok: true } };
  assert.match(barra({ ...base, cervello: { acceso: false, dal: null, inCoda: 0 } }, adesso), /cervello spento · la chat interroga la memoria/);
  assert.match(barra({ ...base, cervello: { acceso: true, dal: adesso, inCoda: 0 } }, adesso), /cervello acceso · prende gli ordini dalla chat/);
  assert.match(barra({ ...base, cervello: { acceso: true, dal: adesso, inCoda: 2 } }, adesso), /cervello acceso · 2 ordini in coda/);
  assert.match(barra({ ...base, cervello: { acceso: true, dal: adesso, inCoda: 1 } }, adesso), /1 ordine in coda/);
  // finché il gancio non ha dimostrato di essere attivo in questa sessione, il pannello lo dice
  assert.match(barra({ ...base, cervello: { acceso: true, dal: adesso, inCoda: 0, freno: false } }, adesso), /cervello acceso · freno non ancora verificato/);
  assert.match(barra({ ...base, modo: 'vero', cervello: { acceso: true, dal: adesso, inCoda: 0, freno: false } }, adesso), /freno non ancora verificato: le fonti non si leggono/);
  assert.match(barra({ ...base, modo: 'vero', cervello: { acceso: true, dal: adesso, inCoda: 0, freno: true } }, adesso), /cervello acceso · prende gli ordini dalla chat/);
  assert.doesNotMatch(barra(base, adesso), /cervello/, 'se il server non lo dice la riga non c\'è');
});

test('trovare l\'eseguibile: nel PATH, e su Windows anche dietro il file .cmd di npm', (t) => {
  const cartella = cartellaTemporanea(t);
  const crea = (...pezzi) => {
    const file = path.join(cartella, ...pezzi);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, '');
    return file;
  };
  // fuori da Windows il PATH si divide con i due punti: su Windows, per provarlo, si toglie la lettera del disco
  const senzaDisco = (p) => p.replace(/^[A-Za-z]:/, '');
  const posix = senzaDisco(crea('posix', 'bin', 'claude'));
  assert.equal(trovaProgramma('claude', { ambiente: { PATH: `${senzaDisco(path.join(cartella, 'vuota'))}:${path.dirname(posix)}` }, piattaforma: 'linux' }), posix);
  assert.equal(trovaProgramma('claude', { ambiente: { PATH: senzaDisco(path.join(cartella, 'vuota')) }, piattaforma: 'linux' }), null);

  const exe = crea('win', 'diretto', 'claude.exe');
  assert.equal(trovaProgramma('claude', { ambiente: { Path: `"${path.dirname(exe)}"` }, piattaforma: 'win32' }), exe);

  // come lo installa npm: nel PATH solo il .cmd, l'eseguibile vero dentro node_modules
  crea('win', 'npm', 'claude.cmd');
  const vero = crea('win', 'npm', 'node_modules', '@fornitore', 'claude-code', 'bin', 'claude.exe');
  crea('win', 'npm', 'node_modules', 'altro', 'bin', 'altro.exe');
  assert.equal(trovaProgramma('claude', { ambiente: { PATH: path.join(cartella, 'win', 'npm') }, piattaforma: 'win32' }), vero);
  // un .cmd senza eseguibile dietro non si può lanciare senza shell: meglio dirlo che provarci
  crea('win', 'solocmd', 'claude.cmd');
  assert.equal(trovaProgramma('claude', { ambiente: { PATH: path.join(cartella, 'win', 'solocmd') }, piattaforma: 'win32' }), null);

  assert.equal(trovaProgramma(exe), exe, 'un percorso completo si usa così com\'è');
  assert.equal(trovaProgramma(path.join(cartella, 'non', 'esiste.exe')), null);
});

test('i permessi del cervello: senza conferma passano solo i comandi di Jarvis; connettori e domande nel terminale sono spenti', () => {
  const permessi = JSON.parse(fs.readFileSync(path.join(RADICE, 'cervello', '.claude', 'settings.json'), 'utf8')).permissions;
  // se qualcuno allarga questo elenco deve farlo apposta, cambiando anche questa prova
  assert.deepEqual(permessi.allow, ['Bash(node ../jarvis.mjs *)', 'PowerShell(node ../jarvis.mjs *)']);
  assert.deepEqual(permessi.deny, ['AskUserQuestion']);
  // i connettori dipendono dalla modalità, e li mette chi lancia la sessione: tutti negati in esempio,
  // negati per nome quelli che scrivono (più il web) in modalità vero
  // (con i freni accesi; spenti, di serie dalla 0.6.1, non c'è niente di negato: prove/freni.test.mjs)
  const esempio = freniAccesiIn(normalizzaConfig({}, RADICE));
  assert.deepEqual(impostazioniDiModo(esempio), { permissions: { deny: ['mcp__*'] } });
  const vero = freniAccesiIn(normalizzaConfig({ modo: 'vero', sbk: { tipo: 'nessuno' }, fonti: { strumentiNegati: ['mcp__srv__send_message', 'mcp__altro', 'mcp__srv__send_message'] } }, RADICE));
  assert.deepEqual(impostazioniDiModo(vero), { permissions: { deny: ['mcp__srv__send_message', 'mcp__altro', 'WebFetch', 'WebSearch'] } });
  assert.deepEqual(argomentiSessione(esempio, 'f.json'), ['/avvio', '--name', 'SBK Jarvis', '--settings', 'f.json', '--strict-mcp-config']);
  assert.deepEqual(argomentiSessione(vero, 'f.json'), ['/avvio', '--name', 'SBK Jarvis', '--settings', 'f.json'], 'in modalità vero i connettori servono, in sola lettura');
  // le procedure usano i comandi esattamente nella forma che i permessi lasciano passare
  for (const skill of ['avvio', 'comandi', 'lavoro', 'fonti', 'brief']) {
    const testo = fs.readFileSync(path.join(RADICE, 'cervello', '.claude', 'skills', skill, 'SKILL.md'), 'utf8');
    assert.match(testo, new RegExp(`^---\\nname: ${skill}\\ndescription: .+\\n---\\n`));
    const comandi = testo.match(/`node [^`]+`/g) ?? [];
    assert.ok(comandi.length >= 2, `${skill} usa i comandi di Jarvis`);
    for (const comando of comandi) assert.match(comando, /^`node \.\.\/jarvis\.mjs /, `${skill}: ${comando}`);
  }
});

test('l\'ambiente della sessione: l\'account non si eredita mai dal terminale, si prende solo dalla configurazione', () => {
  const delTerminale = {
    PATH: '/bin', HOME: '/casa', TERM: 'xterm',
    // tutto quello che dice a Claude Code chi è e sotto chi gira: via
    CLAUDECODE: '1', CLAUDE_CODE_ENTRYPOINT: 'cli', claude_code_sse_port: '1', CLAUDE_PID: '9', CLAUDE_CONFIG_DIR: '/account-del-terminale',
    CLAUDE_QUALUNQUE_ALTRA: 'x', ANTHROPIC_API_KEY: 'chiave-del-terminale', ANTHROPIC_BASE_URL: 'u', anthropic_model: 'm', ORCA_SESSION: 'x',
    // nomi che somigliano ma non lo sono: restano
    CLAUDIO: 'resta', MIA_CLAUDE_COSA: 'resta',
  };
  assert.deepEqual(ambientePulito(delTerminale, '/dove/config.json'), { PATH: '/bin', HOME: '/casa', TERM: 'xterm', CLAUDIO: 'resta', MIA_CLAUDE_COSA: 'resta', JARVIS_SBK_CONFIG: '/dove/config.json' });

  // quelle della configurazione si aggiungono dopo la pulizia: sono le sole da cui può venire l'account
  const conLeSue = ambientePulito(delTerminale, '/dove/config.json', { CLAUDE_CONFIG_DIR: '/account-scelto', TELEGRAM_MCP_AUTOSTART: 'false' });
  assert.equal(conLeSue.CLAUDE_CONFIG_DIR, '/account-scelto');
  assert.equal(conLeSue.TELEGRAM_MCP_AUTOSTART, 'false');
  assert.equal(conLeSue.ANTHROPIC_API_KEY, undefined);
  // su Windows «Path» e «PATH» sono la stessa variabile: quella della configurazione sostituisce, non si affianca
  assert.deepEqual(ambientePulito({ Path: 'del-terminale', Altro: '1' }, 'f', { PATH: 'scelto' }), { Altro: '1', PATH: 'scelto', JARVIS_SBK_CONFIG: 'f' });
  // la configurazione di Jarvis SBK è sempre quella di chi accende, qualunque cosa ci sia scritta
  assert.equal(ambientePulito({}, '/vera.json', { JARVIS_SBK_CONFIG: '/un-altra.json' }).JARVIS_SBK_CONFIG, '/vera.json');
});

test('configurazione: «cervello.ambiente» vuole coppie di testi', () => {
  const con = (ambiente) => normalizzaConfig({ cervello: { ambiente } }, RADICE).cervello.ambiente;
  assert.deepEqual(con(undefined), {});
  assert.deepEqual(con({ CLAUDE_CONFIG_DIR: 'C:/account', UNA_COSA: '' }), { CLAUDE_CONFIG_DIR: 'C:/account', UNA_COSA: '' });
  for (const sbagliato of [{ 'NOME CON SPAZI': 'x' }, { '1INIZIA_CON_UN_NUMERO': 'x' }, { NUMERO: 5 }, { SU_DUE_RIGHE: 'a\nb' }, ['elenco'], 'testo', Object.fromEntries(Array.from({ length: 21 }, (_, i) => [`V${i}`, 'x']))]) {
    assert.throws(() => con(sbagliato), (e) => e instanceof ErroreJarvis && e.codice === 2 && /cervello\.ambiente/.test(e.message), JSON.stringify(sbagliato));
  }
});

/** Una configurazione su file (serve ai comandi lanciati dal claude finto) con il claude finto come cervello. */
function configSuFile(t, extra = {}) {
  const cartella = cartellaTemporanea(t);
  const grezzo = {
    pannello: { porta: 0 },
    cartellaDati: path.join(cartella, 'dati'),
    giro: { minuti: 5, minutiPrimaRiunione: 30, giorniSilenzio: 7 },
    sbk: { finto: true, comando: ['node', path.join(cartella, 'sbk-che-non-esiste.mjs')], cartellaDati: path.join(cartella, 'sbk-data'), tempoMassimoSecondi: 20 },
    taskManager: { tipo: 'nessuno' },
    cervello: { comando: ['node', CLAUDE_FINTO], argomenti: ['--permission-mode', 'acceptEdits'] },
    ...extra,
  };
  const file = path.join(cartella, 'config.json');
  fs.writeFileSync(file, JSON.stringify(grezzo));
  return { cartella, file, config: freniAccesiIn(normalizzaConfig(grezzo, cartella)), registro: path.join(cartella, 'registro.jsonl') };
}

test('il lanciatore: avvia Claude Code nella cartella del cervello, da /avvio, e tiene il segno finché è acceso', async (t) => {
  const { config, file, registro } = configSuFile(t, {
    cervello: { comando: ['node', CLAUDE_FINTO], argomenti: ['--permission-mode', 'acceptEdits'], ambiente: { CLAUDE_CONFIG_DIR: 'C:/account-di-prova', TELEGRAM_MCP_AUTOSTART: 'false' } },
  });
  const dati = apriDati(config.cartellaDati);
  // il terminale da cui parte ha un altro account e gira sotto un'altra sessione: non deve passare niente
  const ambiente = {
    ...process.env, CLAUDECODE: '1', CLAUDE_CODE_ENTRYPOINT: 'cli', ORCA_SESSION: 'x', CLAUDE_CONFIG_DIR: 'C:/account-del-terminale', ANTHROPIC_API_KEY: 'chiave-del-terminale',
    FINTO_CLAUDE_REGISTRO: registro, FINTO_CLAUDE_MS: '1500', FINTO_CLAUDE_CODICE: '7',
  };

  const inCorso = sessione({ config, fileConfig: file, ambiente, stdio: 'ignore' });
  await pausa(700);
  assert.deepEqual(dati.leggiCervello().pid, process.pid);
  assert.equal(statoCervello(dati).acceso, true);
  const accesaDal = statoCervello(dati).dal;
  await assert.rejects(() => sessione({ config, fileConfig: file, ambiente, stdio: 'ignore' }), (e) => e instanceof ErroreJarvis && e.codice === 3 && /già acceso/.test(e.message));

  assert.equal(await inCorso, 7, 'esce con il codice della sessione');
  assert.equal(dati.leggiCervello(), null, 'finita la sessione il segno sparisce');
  assert.equal(statoCervello(dati).acceso, false);

  const righe = fs.readFileSync(registro, 'utf8').trim().split('\n').map((r) => JSON.parse(r));
  assert.equal(righe.length, 1, 'la seconda copia non ha lanciato niente');
  const impostazioni = path.join(config.cartellaDati, 'cervello-impostazioni.json');
  assert.deepEqual(righe[0].argomenti, ['/avvio', '--name', 'SBK Jarvis', '--settings', impostazioni, '--strict-mcp-config', '--permission-mode', 'acceptEdits']);
  assert.deepEqual(JSON.parse(fs.readFileSync(impostazioni, 'utf8')), { permissions: { deny: ['mcp__*'] } });
  assert.equal(path.resolve(righe[0].cartella), path.join(RADICE, 'cervello'));
  assert.equal(righe[0].ambiente.JARVIS_SBK_CONFIG, file);
  // al processo arrivano solo l'account della configurazione, la configurazione di Jarvis SBK, i freni come erano
  // all'accensione (per il gancio, se non riesce a leggere la configurazione) e l'ora di accensione della sessione (per
  // la sveglia): di quello che comincia per CLAUDE_, ANTHROPIC_ o ORCA_ nel terminale non passa niente
  assert.deepEqual(righe[0].ambiente, { CLAUDE_CONFIG_DIR: 'C:/account-di-prova', TELEGRAM_MCP_AUTOSTART: 'false', JARVIS_SBK_CONFIG: file, JARVIS_SBK_FRENI: 'accesi', JARVIS_SBK_SESSIONE: accesaDal });
});

test('il nome della sessione è una voce a parte dal nome nel pannello e non comincia mai per «Jarvis»', () => {
  // Su una macchina può girare anche un altro assistente che si chiama Jarvis e che riconosce la SUA sessione dalla
  // riga di comando. Questi sono i due modi in cui lo fa: nessuno dei due deve mai scattare sulla nostra.
  const SCHEMI = [/--name Jarvis/i, /--name(?:\s+|=)"?Jarvis"?(?:\s|$)/i];
  // la riga di comando come la compone il sistema (gli argomenti con uno spazio finiscono fra virgolette) e nuda
  const pezzi = (config) => ['claude.exe', ...argomentiSessione(config, 'f.json')];
  const righe = (config) => [pezzi(config).map((a) => (/\s/.test(a) ? `"${a}"` : a)).join(' '), pezzi(config).join(' ')];

  const diBase = normalizzaConfig({}, RADICE);
  // il nome di base è neutro: quello vero lo sceglie chi installa, nel benvenuto
  assert.equal(diBase.nome, 'Assistente', 'nel pannello il nome di base è questo');
  assert.equal(diBase.cervello.nomeSessione, 'SBK Jarvis');
  // il nome nel pannello si può cambiare come si vuole: quello della sessione non lo segue
  for (const grezzo of [{}, { nome: 'Jarvis' }, { nome: 'Jarvis SBK' }, { modo: 'vero', sbk: { tipo: 'nessuno' }, nome: 'Jarvis di prova' }, { cervello: { nomeSessione: 'Cervello di SBK' } }]) {
    const config = normalizzaConfig(grezzo, RADICE);
    const argomenti = argomentiSessione(config, 'f.json');
    const nome = argomenti[argomenti.indexOf('--name') + 1];
    assert.equal(nome, config.cervello.nomeSessione);
    assert.equal(/^jarvis/i.test(nome), false, JSON.stringify(grezzo));
    for (const riga of righe(config)) {
      for (const schema of SCHEMI) assert.equal(schema.test(riga), false, `${schema} · ${riga}`);
    }
  }
  // gli schemi sono quelli giusti: con il nome di prima scattavano
  const prima = ['claude.exe /avvio --name "Jarvis SBK" --settings f.json', 'claude.exe /avvio --name Jarvis SBK --settings f.json'];
  assert.ok(SCHEMI.every((schema) => prima.some((riga) => schema.test(riga))));

  // chi lo scrive nella configurazione viene fermato, con il motivo
  for (const nome of ['Jarvis', 'Jarvis SBK', 'jarvis due', 'JARVIS-x']) {
    assert.throws(() => normalizzaConfig({ cervello: { nomeSessione: nome } }, RADICE), (e) => e instanceof ErroreJarvis && e.codice === 2 && /non può cominciare per «Jarvis»/.test(e.message), nome);
  }
  // e niente che possa rompere la riga di comando o far passare il nome vietato con un giro
  for (const nome of ['', ' Jarvis', '"Jarvis"', '\'Jarvis', '-x', '--name Jarvis', 'due\nrighe', 'SBK ', 'x'.repeat(41), 42, null]) {
    assert.throws(() => normalizzaConfig({ cervello: { nomeSessione: nome } }, RADICE), (e) => e instanceof ErroreJarvis && /«cervello\.nomeSessione» deve cominciare con una lettera/.test(e.message), JSON.stringify(nome));
  }
});

test('il lanciatore: se Claude Code non si trova lo dice e non lascia il segno', async (t) => {
  const { config, file } = configSuFile(t, { cervello: { comando: ['programma-che-non-esiste-xyz'], argomenti: [] } });
  await assert.rejects(
    () => sessione({ config, fileConfig: file, stdio: 'ignore' }),
    (e) => e instanceof ErroreJarvis && e.codice === 2 && /Non trovo «programma-che-non-esiste-xyz»/.test(e.message),
  );
  assert.equal(apriDati(config.cartellaDati).leggiCervello(), null);
});

test('dall\'inizio alla fine con un cervello finto: il messaggio della chat arriva alla sessione e la risposta torna nel pannello', async (t) => {
  const { config, file, registro } = configSuFile(t);
  const orologio = () => new Date();
  const acceso = await avvia({ config, scrivi: () => {}, sbk: sbkInMemoria(orologio) });
  t.after(() => acceso.ferma());

  function chiedi(percorso, corpo) {
    const dato = corpo === undefined ? null : JSON.stringify(corpo);
    const intestazioni = { Host: `127.0.0.1:${acceso.porta}`, 'X-Jarvis-Token': acceso.token };
    if (dato !== null) Object.assign(intestazioni, { Origin: acceso.indirizzo, 'Content-Type': 'application/json' });
    return new Promise((resolve, reject) => {
      const richiesta = http.request({ host: '127.0.0.1', port: acceso.porta, path: percorso, method: dato === null ? 'GET' : 'POST', headers: intestazioni }, (risposta) => {
        const pezzi = [];
        risposta.on('data', (p) => pezzi.push(p));
        risposta.on('end', () => resolve(JSON.parse(Buffer.concat(pezzi).toString('utf8'))));
      });
      richiesta.on('error', reject);
      if (dato !== null) richiesta.write(dato);
      richiesta.end();
    });
  }

  assert.deepEqual((await chiedi('/api/tutto')).cervello, { acceso: false, dal: null, inCoda: 0, freno: false, fermo: null });

  // la sessione finta: aspetta un ordine con `node ../jarvis.mjs attendi`, lo prende, risponde, lo chiude, esce
  const ambiente = { ...process.env, FINTO_CLAUDE_REGISTRO: registro, FINTO_CLAUDE_COPIONE: 'ordini' };
  const fine = sessione({ config, fileConfig: file, ambiente, stdio: 'ignore' });
  await pausa(1200);
  const durante = await chiedi('/api/tutto');
  assert.equal(durante.cervello.acceso, true);

  const mandato = await chiedi('/api/messaggio', { testo: 'Prepara una nota per la call con Globex' });
  assert.equal(mandato.ok, true);
  assert.equal(await fine, 0);

  const dopo = await chiedi('/api/tutto');
  const sue = dopo.chat.filter((m) => m.ordine === mandato.ordine).map((m) => `${m.da}: ${m.testo}`);
  assert.deepEqual(sue, [
    'tu: Prepara una nota per la call con Globex',
    'jarvis: Ricevuto: ci penso io.',
    'jarvis: Sto leggendo cosa mi hai chiesto.',
    'jarvis: Fatto (cervello finto): ho letto «Prepara una nota per la call con Globex».',
  ]);
  assert.deepEqual(dopo.cervello, { acceso: false, dal: null, inCoda: 0, freno: false, fermo: null });
  assert.equal(dopo.ordini.aperti, 0);
});

test('la sveglia del 27/11: con un\'attesa rimasta dalla sessione di prima, il cervello nuovo si sveglia lo stesso', async (t) => {
  // Stamattina alle 09:54 un'attesa della sessione di prima teneva la serratura: il cervello nuovo ha avuto «già in
  // attesa», è rimasto senza sveglia e gli ordini sono rimasti «nuovo». Qui si rifà la stessa sequenza con il
  // cervello finto, che usa i comandi veri (`node ../jarvis.mjs attendi`) e si ferma se l'attesa dice «già in attesa».
  const { config, file, registro } = configSuFile(t);
  const dati = apriDati(config.cartellaDati);
  const orfana = await attesaOrfana(t, config.cartellaDati, { dal: new Date(Date.now() - 3600000).toISOString() });

  const ambiente = { ...process.env, FINTO_CLAUDE_REGISTRO: registro, FINTO_CLAUDE_COPIONE: 'ordini' };
  const fine = sessione({ config, fileConfig: file, ambiente, stdio: 'ignore' });
  await orfana.uscito; // la sessione nuova chiude l'attesa rimasta prima di partire
  assert.ok(await aspettaChe(async () => {
    const chi = await attesaViva(config.cartellaDati);
    return Boolean(chi) && chi.pid !== orfana.pid;
  }, 15000), 'il cervello nuovo ha acceso la sua attesa');

  const ordine = dati.creaOrdine({ tipo: 'testo', testo: 'Chi devo richiamare oggi?' });
  dati.affidaOrdine(ordine.id, 'cervello');
  assert.equal(await fine, 0, 'il cervello finto si è svegliato e ha chiuso l\'ordine');
  assert.equal(dati.leggiOrdine(ordine.id).stato, 'fatto');
  assert.equal(await attesaViva(config.cartellaDati), null);
});

test('il cervello usa il Chrome della persona: di serie solo nell\'installato in modalità vero e a freni spenti', () => {
  const args = (grezzo, freni = false) => {
    const config = normalizzaConfig(grezzo, RADICE);
    return argomentiSessione(freni ? freniAccesiIn(config) : config, 'f.json');
  };
  const vero = { modo: 'vero', sbk: { tipo: 'nessuno' } };
  // l'assistente installato lavora al posto della persona: il suo Chrome c'è di serie
  assert.equal(normalizzaConfig({ ...vero, installato: true }, RADICE).cervello.chrome, true);
  assert.deepEqual(args({ ...vero, installato: true }), ['/avvio', '--name', 'SBK Jarvis', '--settings', 'f.json', '--chrome']);
  // fuori dall'installato, o in modalità esempio, no
  assert.equal(normalizzaConfig(vero, RADICE).cervello.chrome, false);
  assert.equal(args(vero).includes('--chrome'), false);
  assert.equal(args({ installato: true }).includes('--chrome'), false, 'in modalità esempio niente browser');
  assert.equal(args({ cervello: { chrome: true } }).includes('--chrome'), false, 'nemmeno se scritto, in modalità esempio');
  // si sceglie a mano
  assert.equal(args({ ...vero, cervello: { chrome: true } }).includes('--chrome'), true);
  assert.equal(args({ ...vero, installato: true, cervello: { chrome: false } }).includes('--chrome'), false);
  // con i freni accesi passano solo letture e bozze: il browser, dove si scrive, resta spento
  assert.equal(args({ ...vero, installato: true }, true).includes('--chrome'), false);
  // scritto anche fra gli argomenti: una volta sola, e «--no-chrome» vince
  assert.deepEqual(args({ ...vero, installato: true, cervello: { argomenti: ['--chrome'] } }).filter((a) => a === '--chrome'), ['--chrome']);
  assert.equal(args({ ...vero, installato: true, cervello: { argomenti: ['--no-chrome'] } }).includes('--chrome'), false);
  assert.throws(() => normalizzaConfig({ ...vero, cervello: { chrome: 'si' } }, RADICE), /cervello\.chrome/);
});

test('«accesso»: il cervello mette da parte un sito con la sessione scaduta, la persona rientra con un clic e lui riprende', async (t) => {
  const { dati, esecutore, comando } = prepara(t);
  dati.scriviCervello(process.pid);
  const lavoro = dati.creaOrdine({ tipo: 'testo', testo: 'Fai il giro di prove su stage' });

  const aperta = await comando('accesso', 'Backoffice di stage', '--link', 'https://backoffice-stage.example.com/login?token=segreto#x', '--perche', 'la prova del pannello clienti', '--ordine', lavoro.id);
  assert.match(aperta, /^Messo da parte \(dec_[a-z0-9]+\): .*vai avanti con il resto\.$/);
  const id = aperta.match(/\((dec_[a-z0-9]+)\)/)[1];
  const d = dati.leggiDecisioni().find((x) => x.id === id);
  assert.deepEqual([d.tipo, d.domanda, d.dettaglio, d.link, d.ordini], ['accesso', 'Rientra su Backoffice di stage: serve il tuo accesso.', 'la prova del pannello clienti', 'https://backoffice-stage.example.com/login', [lavoro.id]],
    'nel pannello niente di quello che sta dopo «?» o «#»');
  // lo stesso sito una volta sola: un altro passo bloccato lì si aggiunge alla stessa richiesta, una volta
  const altro = dati.creaOrdine({ tipo: 'testo', testo: 'Controlla gli utenti' });
  assert.match(await comando('accesso', 'Backoffice', '--link', 'https://backoffice-stage.example.com/utenti', '--perche', 'la lista utenti', '--ordine', altro.id), /c'era già una richiesta aperta .*ci ho aggiunto questo passo/);
  assert.match(await comando('accesso', 'Backoffice', '--link', 'https://backoffice-stage.example.com/utenti', '--perche', 'la lista utenti', '--ordine', altro.id), /questo passo c'era già/);
  const unita = dati.leggiDecisioni().find((x) => x.id === id);
  assert.deepEqual([unita.dettaglio, unita.ordini], ['la prova del pannello clienti · la lista utenti', [lavoro.id, altro.id]]);
  assert.equal(dati.leggiDecisioni().length, 1);
  // la porta conta: due programmi diversi sullo stesso computer sono due siti
  assert.match(await comando('accesso', 'Locale', '--link', 'https://backoffice-stage.example.com:8443/', '--perche', 'p'), /^Messo da parte/);

  dati.rispondiDecisione(id, 'si');
  const ordine = dati.creaOrdine({ tipo: 'decisione', decisione: { id, risposta: 'si' } });
  await esecutore.esegui();
  assert.ok(dati.ordiniPerCervello().some((o) => o.id === ordine.id), 'la risposta va al cervello');
  const testo = await comando('ordini');
  assert.match(testo, /Avevi messo da parte: la prova del pannello clienti · la lista utenti \(ordini [A-Za-z0-9_-]+, [A-Za-z0-9_-]+\)\n {2}La persona è rientrata \(https:\/\/backoffice-stage\.example\.com\/login\)\. Riprendi/);

  await assert.rejects(() => comando('accesso', 'X'), (e) => e.codice === 2);
  await assert.rejects(() => comando('accesso', 'X', '--link', 'javascript:alert(1)', '--perche', 'p'), /http o https/);
  await assert.rejects(() => comando('accesso', 'X', '--link', 'non è un link', '--perche', 'p'), /non è un indirizzo/);
  await assert.rejects(() => comando('accesso', 'X', '--link', 'https://a.it', '--perche', 'p', '--ordine', '../x'), /non è valido/);
});
