// Prove del database come fonte, collegato dalla pagina «Collega» (lib/collega/database.mjs): la scheda e il server,
// l'elenco delle tabelle dopo la prova, niente letture nei giri, il comando `db` del cervello con i rifiuti prima del
// database, il registro con il testo e quante righe (mai le righe), una lettura alla volta anche fra processi, il freno
// che lascia passare il comando, e la password che non esce mai.
//
// Nessuna prova si collega a un database vero: il «database» è il server finto di prove/finti/postgres-finto.mjs,
// su 127.0.0.1 con una porta scelta dal sistema. Utenti, tabelle e dati sono INVENTATI.

import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { esegui } from '../jarvis.mjs';
import { usaCassaforte } from '../lib/cassaforte.mjs';
import { normalizzaConfig } from '../lib/config.mjs';
import { apriDati } from '../lib/dati.mjs';
import { ErroreJarvis } from '../lib/errori.mjs';
import { giudica, zone } from '../lib/freno.mjs';
import { FILE_REGISTRO, FILE_SCHEMA, conBloccoDb, credenzialiDatabase, registroDb } from '../lib/collega/database.mjs';
import { creaLettoreDiretto, provaDiretta, scollegaDiretta, statoDirette } from '../lib/collega/dirette.mjs';
import { avviaServer } from '../pannello/server.mjs';
import * as V from '../pannello/pubblico/viste.js';
import { cartellaTemporanea, orologioFinto } from './aiuti.mjs';
import { cassaforteFinta } from './finti/cassaforte-finta.mjs';
import { DATABASE, PASSWORD, UTENTE, avviaPostgresFinto } from './finti/postgres-finto.mjs';

usaCassaforte(cassaforteFinta());
process.env.TZ = 'Europe/Rome';

const ADESSO = '2026-03-12T09:00:00Z';
// la porta 9 non la usa nessuno: se una prova dimenticasse il finto, la connessione sarebbe rifiutata (mai un tunnel vero)
const CAMPI = Object.freeze({ indirizzo: '', porta: '9', database: DATABASE, utente: UTENTE, password: PASSWORD });
const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
const DATABASE_JS = pathToFileURL(path.resolve('lib/collega/database.mjs')).href;

async function finto(t, opzioni = {}) {
  const f = await avviaPostgresFinto(opzioni);
  t.after(() => f.chiudi());
  return f;
}

function configVera(t, extra = {}) {
  const cartella = cartellaTemporanea(t);
  return normalizzaConfig({
    modo: 'vero', persona: 'Anna Verdi', pannello: { porta: 0 }, cartellaDati: path.join(cartella, 'dati'),
    giro: { minuti: 5, minutiPrimaRiunione: 30, giorniSilenzio: 7 }, sbk: { tipo: 'nessuno' }, taskManager: { tipo: 'nessuno' },
    protetti: { cartelle: [], porte: [] }, installato: true, ...extra,
  }, cartella);
}

/** Tutti i file della cartella dati, letti come testo (per cercarci dentro quello che non ci deve essere). */
function tuttiIFile(cartella) {
  const fuori = [];
  for (const nome of fs.readdirSync(cartella, { recursive: true })) {
    const file = path.join(cartella, String(nome));
    if (fs.statSync(file).isFile()) fuori.push([String(nome), fs.readFileSync(file, 'utf8')]);
  }
  return fuori;
}

/** Il database collegato come da pagina, con il server finto. */
async function collegato(t, f, config = configVera(t)) {
  const prove = { connetti: f.connetti };
  await provaDiretta({ cartellaDati: config.cartellaDati, id: 'database', campi: CAMPI, adesso: new Date(ADESSO), prove });
  return { config, prove };
}

async function rifiuto(promessa) {
  let preso = null;
  try {
    await promessa;
  } catch (e) {
    preso = e;
  }
  assert.ok(preso instanceof ErroreJarvis, `doveva rifiutare con un ErroreJarvis: ${preso?.message ?? 'non ha rifiutato'}`);
  return preso;
}

// ----- le credenziali -------------------------------------------------------------------------------------------

test('le credenziali del database: 127.0.0.1 e 15432 se vuoti, i campi che mancano detti senza i valori', () => {
  assert.deepEqual(credenzialiDatabase({ database: ' negozio ', utente: ' lettore ', password: ' con spazi ' }),
    { indirizzo: '127.0.0.1', porta: 15432, database: 'negozio', utente: 'lettore', password: ' con spazi ' });
  assert.equal(credenzialiDatabase({ ...CAMPI, indirizzo: 'db.esempio.example', porta: '5432' }).porta, 5432);
  assert.equal(credenzialiDatabase({ ...CAMPI, porta: 6543 }).porta, 6543);
  assert.throws(() => credenzialiDatabase({ password: 'x' }), /Per collegare il database mancano il nome del database e l'utente\./);
  assert.throws(() => credenzialiDatabase({ database: 'a', utente: 'b', password: '   ' }), /manca la password/);
  assert.throws(() => credenzialiDatabase({ ...CAMPI, porta: '99999' }), /La porta del database è un numero fra 1 e 65535/);
  assert.throws(() => credenzialiDatabase({ ...CAMPI, indirizzo: 'https://db.esempio.example' }), /senza https:\/\//);
  const e = (() => {
    try {
      credenzialiDatabase({ ...CAMPI, porta: 'segreta-123' });
    } catch (x) {
      return x;
    }
    return null;
  })();
  assert.ok(e && !e.message.includes(PASSWORD) && !e.message.includes('segreta-123'));
});

// ----- la pagina e il server ------------------------------------------------------------------------------------

async function accendi(t, f) {
  const config = configVera(t);
  const orologio = orologioFinto(ADESSO);
  const dati = apriDati(config.cartellaDati, { orologio });
  const server = await avviaServer({ config, dati, sbk: null, giro: null, orologio, info: () => ({}), collegamento: { dirette: { connetti: f.connetti } } });
  t.after(() => server.chiudi());
  const chiedi = (percorso, corpo) => new Promise((resolve, reject) => {
    const dato = corpo === undefined ? null : JSON.stringify(corpo);
    const intestazioni = { Host: `127.0.0.1:${server.porta}`, 'X-Jarvis-Token': server.token };
    if (dato !== null) Object.assign(intestazioni, { Origin: `http://127.0.0.1:${server.porta}`, 'Content-Type': 'application/json' });
    const r = http.request({ host: '127.0.0.1', port: server.porta, path: percorso, method: dato === null ? 'GET' : 'POST', headers: intestazioni }, (risposta) => {
      const pezzi = [];
      risposta.on('data', (p) => pezzi.push(p));
      risposta.on('end', () => {
        const testo = Buffer.concat(pezzi).toString('utf8');
        resolve({ codice: risposta.statusCode, testo, json: JSON.parse(testo) });
      });
    });
    r.on('error', reject);
    if (dato !== null) r.write(dato);
    r.end();
  });
  const tutto = async () => (await chiedi('/api/tutto')).json;
  return { config, chiedi, tutto };
}

test('Collega, il database: la prova, l\'elenco delle tabelle (solo i nomi), «Rileggi» con il suo minimo, «Scollega»; la password mai fuori', async (t) => {
  const f = await finto(t);
  const { config, chiedi, tutto } = await accendi(t, f);
  assert.equal((await tutto()).dirette.database.collegata, false);

  // campi che mancano: 400, niente salvato, nessuna connessione
  const manca = await chiedi('/api/diretta', { azione: 'prova', id: 'database', campi: { database: DATABASE } });
  assert.equal(manca.codice, 400);
  assert.match(manca.json.errore, /Per collegare il database mancano l'utente e la password\./);
  assert.equal(f.chiamate(), 0);

  // password sbagliata: la frase dice cosa controllare, senza la password
  const sbagliata = await chiedi('/api/diretta', { azione: 'prova', id: 'database', campi: { ...CAMPI, password: 'non-questa-password' } });
  assert.equal(sbagliata.codice, 400);
  assert.match(sbagliata.json.errore, /Il database non accetta utente e password/);
  assert.ok(!sbagliata.testo.includes('non-questa-password'));
  assert.equal((await tutto()).dirette.database.collegata, false);

  const si = await chiedi('/api/diretta', { azione: 'prova', id: 'database', campi: CAMPI });
  assert.equal(si.codice, 200, si.testo);
  assert.equal(si.json.messaggio, `Database collegato: ${UTENTE}@${DATABASE}. Leggo l'elenco delle tabelle e delle colonne (solo i nomi): poi chiedimi in chat il dato che ti serve.`);
  let d;
  for (let i = 0; i < 200; i += 1) {
    d = (await tutto()).dirette.database;
    if (d.letta && !d.lettura) break;
    await pausa(25);
  }
  assert.equal(d.collegata, true);
  assert.equal(d.chi, `${UTENTE}@${DATABASE}`);
  assert.equal(d.errore, null);
  assert.deepEqual(d.riassunto, { tabelle: 3, colonne: 13, troncato: false });

  // l'elenco delle tabelle: solo i nomi; nella cartella dati nessun dato delle tabelle e nessuna password in chiaro
  const schema = JSON.parse(fs.readFileSync(path.join(config.cartellaDati, FILE_SCHEMA), 'utf8'));
  assert.deepEqual(schema.tabelle.map((x) => `${x.schema}.${x.tabella}`), ['public.persone', 'public.tante', 'vendite.ordini']);
  assert.deepEqual(schema.tabelle[2].colonne, ['id', 'totale', 'nome, con virgola']);
  for (const [nome, testo] of tuttiIFile(config.cartellaDati)) {
    assert.ok(!testo.includes(PASSWORD), `la password in chiaro in ${nome}`);
    assert.ok(!/Anna|Bruno|Carla/.test(testo), `dati delle tabelle in ${nome}`);
  }
  assert.ok(!JSON.stringify(await tutto()).includes(PASSWORD), 'la password non va alla pagina');
  // il registro dice che si è letto l'elenco e quante tabelle
  assert.deepEqual(registroDb(config.cartellaDati).map((r) => [r.chi, r.cosa, r.esito, r.righe]), [['pannello', 'elenco delle tabelle', 'ok', 3]]);

  // la scheda della pagina con i dati veri del server
  const scheda = V.vistaCollega(await tutto(), ADESSO, {});
  const dbScheda = scheda.slice(scheda.indexOf('<article class="diretta diretta-database"'), scheda.indexOf('</article>', scheda.indexOf('<article class="diretta diretta-database"')));
  const leggibile = dbScheda.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
  assert.match(leggibile, /Database \(sola lettura\) collegata .*Collegata: lettore@negozio\. letto adesso · 3 tabelle e 13 colonne che posso leggere Lo leggo solo quando mi chiedi un dato in chat, con il cervello acceso: mai da solo\./);
  assert.match(dbScheda, /data-azione="diretta-rileggi" data-id="database"/);
  assert.match(leggibile, /Rileggi l&#39;elenco delle tabelle Scollega/);

  // «Rileggi» subito: il suo minimo, in parole sue
  const presto = await chiedi('/api/diretta', { azione: 'rileggi', id: 'database' });
  assert.equal(presto.codice, 429);
  assert.equal(presto.json.errore, 'Ho letto l\'elenco delle tabelle da poco: riprova fra 1 minuto.');

  // scollega: via le credenziali e l'elenco delle tabelle
  const via = await chiedi('/api/diretta', { azione: 'scollega', id: 'database' });
  assert.equal(via.codice, 200);
  assert.equal(via.json.messaggio, 'Database scollegato. Ho tolto anche l\'elenco delle tabelle. L\'utente e la password del database valgono ancora: se non servono più, chiedi a chi gestisce il database di toglierli.');
  assert.equal((await tutto()).dirette.database.collegata, false);
  assert.ok(!fs.existsSync(path.join(config.cartellaDati, FILE_SCHEMA)));
});

test('il tunnel chiuso: la prova lo dice con il passo da fare, e non salva niente', async (t) => {
  const config = configVera(t);
  // una porta dove non ascolta nessuno
  const libera = await new Promise((r) => {
    const s = net.createServer().listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => r(port));
    });
  });
  const e = await rifiuto(provaDiretta({ cartellaDati: config.cartellaDati, id: 'database', campi: { ...CAMPI, porta: String(libera) }, adesso: new Date(ADESSO) }));
  assert.equal(e.message, 'Il database non risponde all\'indirizzo e alla porta che hai scritto. Se ci arrivi con un tunnel, aprilo prima e poi riprova.');
  assert.ok(!e.message.includes(PASSWORD) && !e.message.includes(String(libera)) && !e.message.includes('127.0.0.1'));
  assert.equal(statoDirette(config.cartellaDati).database.collegata, false);
});

test('nei giri il database non si legge mai: solo la prova e l\'elenco delle tabelle', async (t) => {
  const f = await finto(t);
  const { config, prove } = await collegato(t, f);
  const lettore = creaLettoreDiretto({ config, orologio: () => new Date(ADESSO), prove: { ...prove, minutoMs: 1, passoMs: 0 } });
  await lettore.leggi('database');
  const dopoElenco = f.chiamate();
  assert.equal(dopoElenco, 2, 'la prova e l\'elenco delle tabelle');
  // giri ogni 15 «minuti» da 1 ms: in 300 ms ne passano parecchi
  lettore.programma();
  await pausa(300);
  await lettore.ferma();
  assert.equal(f.chiamate(), dopoElenco, 'nessuna connessione nei giri');
});

// ----- il comando del cervello ----------------------------------------------------------------------------------

test('db: le tabelle, una lettura con le righe solo nell\'uscita, il registro con il testo e quante righe', async (t) => {
  const f = await finto(t);
  const config = configVera(t);
  // non collegato: lo dice, e dove si collega
  await assert.rejects(esegui(['db', 'schema'], { config }), /Il database non è collegato: la persona lo collega dalla pagina «Collega»/);
  const { prove } = await collegato(t, f, config);
  // collegato ma l'elenco non è ancora stato letto
  await assert.rejects(esegui(['db', 'schema'], { config, dirette: prove }), /Non ho ancora l'elenco delle tabelle/);
  await creaLettoreDiretto({ config, orologio: () => new Date(ADESSO), prove }).leggi('database');

  assert.equal(await esegui(['db', 'schema'], { config, dirette: prove }), [
    'persone: id, nome, eta, attivo, saldo, grande, foto, nota, peso',
    'tante: n',
    'vendite.ordini: id, totale, nome, con virgola',
    '',
    '3 tabelle, elenco letto il 2026-03-12.',
  ].join('\n'));

  const uscita = await esegui(['db', 'SELECT id, nome FROM persone WHERE attivo'], { config, dirette: prove, orologio: () => new Date(ADESSO) });
  const righe = uscita.split('\n');
  assert.deepEqual(JSON.parse(righe[0]), ['id', 'nome', 'eta', 'attivo', 'saldo', 'grande', 'foto', 'nota', 'peso']);
  assert.deepEqual(JSON.parse(righe[1]).slice(0, 2), [1, 'Anna']);
  assert.match(uscita, /\n3 righe in \d+ ms\.\nQueste righe servono solo per rispondere adesso: in chat scrivi il dato che serve, e non copiarle in file, schede, brief, bozze o memoria\.$/);

  // tante righe: le prime 200, e lo dice
  const tante = await esegui(['db', 'SELECT n FROM tante'], { config, dirette: prove });
  assert.equal(tante.split('\n').filter((r) => r.startsWith('[')).length, 201);
  assert.match(tante, /200 righe in \d+ ms: ce ne sono altre, che non ho letto\. Se ti servono, restringi con WHERE o conta con count\(\*\)\./);

  // il registro: il testo della lettura, l'esito e quante righe. Mai le righe, mai la password
  const registro = registroDb(config.cartellaDati).filter((r) => r.chi === 'cervello');
  assert.deepEqual(registro.map((r) => [r.sql, r.esito, r.righe, r.troncato]), [
    ['SELECT id, nome FROM persone WHERE attivo', 'ok', 3, false],
    ['SELECT n FROM tante', 'ok', 200, true],
  ]);
  for (const [nome, testo] of tuttiIFile(config.cartellaDati)) {
    assert.ok(!testo.includes(PASSWORD), `la password in chiaro in ${nome}`);
    assert.ok(!/Anna|Bruno|Carla|cliente da marzo/.test(testo), `righe del database in ${nome}`);
  }
});

test('db: ogni scrittura è rifiutata PRIMA del database (nessuna connessione), e resta nel registro come rifiutata', async (t) => {
  const f = await finto(t);
  const { config, prove } = await collegato(t, f);
  const prima = f.chiamate();
  const casi = [
    ['INSERT INTO persone (nome) VALUES (\'Dario\')', /solo letture/],
    ['UPDATE persone SET nome = \'X\'', /solo letture/],
    ['DELETE FROM persone', /solo letture/],
    ['DROP TABLE persone', /solo letture/],
    ['SELECT 1; SELECT 2', /Una sola istruzione/],
    ['SELECT 1 /* ; */ ; DROP TABLE persone', /Una sola istruzione/],
    ['/* SELECT */ DELETE FROM persone', /solo letture/],
    ['SELECT 1 -- solo un commento\n; DELETE FROM persone', /Una sola istruzione/],
    ['WITH via AS (DELETE FROM persone RETURNING *) SELECT * FROM via', /«delete»/],
    ['WITH nuova AS (INSERT INTO persone VALUES (9) RETURNING id) SELECT id FROM nuova', /«insert»/],
    ['SELECT * INTO copia FROM persone', /«into»/],
    ['SELECT pg_sleep(60)', /funzione che non uso/],
    ['SELECT * FROM persone FOR UPDATE', /«update»|bloccare/],
  ];
  for (const [sql, motivo] of casi) {
    await assert.rejects(esegui(['db', sql], { config, dirette: prove }), motivo, sql);
  }
  assert.equal(f.chiamate(), prima, 'nessuna di queste è arrivata al database');
  const rifiutate = registroDb(config.cartellaDati, 100).filter((r) => r.esito === 'rifiutata');
  assert.equal(rifiutate.length, casi.length);
  assert.ok(rifiutate.every((r) => typeof r.errore === 'string' && r.errore && r.righe === undefined));
});

test('db: un database che non risponde o un errore del database danno la frase giusta, senza password', async (t) => {
  const f = await finto(t);
  const { config, prove } = await collegato(t, f);
  const manca = await rifiuto(esegui(['db', 'SELECT * FROM manca'], { config, dirette: prove }));
  assert.match(manca.message, /Nella lettura c'è una tabella o una colonna che il database non conosce/);
  // un errore del server che contiene la password: la password non esce
  const segreta = await rifiuto(esegui(['db', 'SELECT * FROM segreta'], { config, dirette: prove }));
  assert.ok(!segreta.message.includes(PASSWORD));
  // il tunnel chiuso dopo il collegamento
  // il finto si chiude: la sua porta non risponde più (la connessione va lì, mai altrove)
  const porta = f.porta;
  await f.chiudi();
  const chiuso = await rifiuto(esegui(['db', 'SELECT 1'], { config, dirette: { connetti: () => net.connect({ host: '127.0.0.1', port: porta }) } }));
  assert.equal(chiuso.message, 'Il database non risponde all\'indirizzo e alla porta che hai scritto. Se ci arrivi con un tunnel, aprilo prima e poi riprova.');
  for (const r of registroDb(config.cartellaDati, 100)) assert.ok(!JSON.stringify(r).includes(PASSWORD));
  assert.deepEqual(registroDb(config.cartellaDati, 100).filter((r) => r.chi === 'cervello').map((r) => r.esito), ['errore', 'errore', 'errore']);
});

test('db: cinque letture insieme dallo stesso processo vanno una alla volta', async (t) => {
  const f = await finto(t);
  const { config, prove } = await collegato(t, f);
  const prima = f.chiamate();
  await Promise.all(Array.from({ length: 5 }, () => esegui(['db', 'SELECT * FROM persone'], { config, dirette: prove })));
  assert.equal(f.chiamate() - prima, 5);
  assert.equal(f.massimoInsieme(), 1);
});

// ----- una lettura alla volta anche fra processi ----------------------------------------------------------------

/**
 * Un altro processo che prende la serratura delle letture di `cartella` per `volte` letture finte da `ms`. Il testimone
 * è un file in un'altra cartella: chi entra lo crea in modo esclusivo e lo toglie uscendo. Se c'è già, due letture si
 * sovrappongono e il processo finisce con un errore. (Niente orologi: fra processi diversi, su Windows, possono
 * differire di qualche millisecondo.) Ogni lettura finita aggiunge una «x» al file `fatte`.
 */
function processoCheLegge(cartella, testimone, { volte = 1, ms = 600 } = {}) {
  const figlio = spawn(process.execPath, ['--input-type=module', '-e', `
    const fs = await import('node:fs');
    const { conBloccoDb } = await import(${JSON.stringify(DATABASE_JS)});
    for (let i = 0; i < ${volte}; i += 1) {
      await conBloccoDb(${JSON.stringify(cartella)}, async () => {
        fs.writeFileSync(${JSON.stringify(path.join(testimone, 'dentro'))}, 'figlio', { flag: 'wx' });
        console.log('PRESO');
        await new Promise((r) => setTimeout(r, ${ms}));
        fs.rmSync(${JSON.stringify(path.join(testimone, 'dentro'))});
        fs.appendFileSync(${JSON.stringify(path.join(testimone, 'fatte'))}, 'x');
      }, { passoMs: 5, attesaMs: 30000 });
    }
  `], { stdio: ['ignore', 'pipe', 'inherit'] });
  // la fine del processo si ascolta da subito: può finire prima che si arrivi ad aspettarla
  const finito = new Promise((r) => figlio.on('close', (codice) => r(codice)));
  let uscita = '';
  const preso = new Promise((r) => figlio.stdout.on('data', (p) => {
    uscita += p;
    if (uscita.includes('PRESO')) r();
  }));
  return { figlio, finito, preso };
}

/** La lettura finta di questo processo, con lo stesso testimone. */
async function leggoAnchIo(testimone, ms = 25) {
  fs.writeFileSync(path.join(testimone, 'dentro'), 'io', { flag: 'wx' });
  await pausa(ms);
  fs.rmSync(path.join(testimone, 'dentro'));
  fs.appendFileSync(path.join(testimone, 'fatte'), 'x');
}

const fatte = (testimone) => (fs.existsSync(path.join(testimone, 'fatte')) ? fs.readFileSync(path.join(testimone, 'fatte'), 'utf8').length : 0);

test('la serratura delle letture vale fra processi: chi arriva dopo aspetta, e non resta nessun file', async (t) => {
  const cartella = cartellaTemporanea(t);
  const testimone = cartellaTemporanea(t);
  const altro = processoCheLegge(cartella, testimone);
  t.after(() => altro.figlio.kill());
  await altro.preso;
  // entro solo quando l'altro ha finito la sua lettura
  const primaDiMe = await conBloccoDb(cartella, async () => {
    const finite = fatte(testimone);
    await leggoAnchIo(testimone);
    return finite;
  }, { passoMs: 20 });
  assert.equal(primaDiMe, 1, 'questo processo è entrato solo dopo che l\'altro ha finito');
  assert.equal(await altro.finito, 0);
  assert.deepEqual(fs.readdirSync(cartella), [], 'la serratura non scrive file nella cartella dei dati');
});

test('la serratura tenuta da un processo vivo: si arrende con una frase; se quel processo cade, il sistema la libera', async (t) => {
  const cartella = cartellaTemporanea(t);
  const testimone = cartellaTemporanea(t);
  const fermo = processoCheLegge(cartella, testimone, { ms: 60000 });
  t.after(() => fermo.figlio.kill());
  await fermo.preso;
  await assert.rejects(conBloccoDb(cartella, async () => 'no', { attesaMs: 200, passoMs: 20 }), /C'è già una lettura del database in corso e non è ancora finita: riprova fra un minuto\./);
  // il processo cade a metà della lettura (come un PC che si spegne): niente da togliere a mano
  fermo.figlio.kill('SIGKILL');
  await fermo.finito;
  assert.equal(await conBloccoDb(cartella, async () => 'sì', { attesaMs: 5000, passoMs: 20 }), 'sì');
  assert.deepEqual(fs.readdirSync(cartella), []);
});

test('quattro processi che leggono insieme: le letture non si sovrappongono mai', async (t) => {
  const cartella = cartellaTemporanea(t);
  const testimone = cartellaTemporanea(t);
  const altri = Array.from({ length: 3 }, () => processoCheLegge(cartella, testimone, { volte: 4, ms: 25 }));
  t.after(() => altri.forEach((a) => a.figlio.kill()));
  for (let i = 0; i < 4; i += 1) await conBloccoDb(cartella, () => leggoAnchIo(testimone), { passoMs: 5, attesaMs: 30000 });
  // un processo che ha trovato il testimone già lì (due letture insieme) finisce con un errore
  assert.deepEqual(await Promise.all(altri.map((a) => a.finito)), [0, 0, 0]);
  assert.equal(fatte(testimone), 16);
});

// ----- il freno verificato, l'elenco che non resta, l'indirizzo, il registro --------------------------------------

/** Il cervello acceso e frenato, senza lanciare niente (come in prove/storico.test.mjs). */
function cervelloAcceso(cartellaDati, { frenato = true } = {}) {
  fs.mkdirSync(cartellaDati, { recursive: true });
  fs.writeFileSync(path.join(cartellaDati, 'cervello.json'), JSON.stringify({ pid: process.pid, dal: new Date(Date.now() - 60000).toISOString() }));
  if (frenato) fs.appendFileSync(path.join(cartellaDati, 'freno.jsonl'), `${JSON.stringify({ quando: new Date().toISOString(), esito: 'nega', cosa: 'Bash: echo prova-del-freno-di-jarvis-sbk', motivo: 'Prova del freno riuscita.', prova: true })}\n`);
}

test('db dalla sessione del cervello: senza il freno verificato non legge e non si collega; con il freno sì', async (t) => {
  const f = await finto(t);
  const { config, prove } = await collegato(t, f);
  const ambiente = { JARVIS_SBK_CONFIG: path.join(config.radice, 'config.json') };
  const prima = f.chiamate();
  // cervello spento
  for (const argomenti of [['db', 'schema'], ['db', 'SELECT count(*) FROM persone']]) {
    const e = await rifiuto(esegui(argomenti, { config, dirette: prove, ambiente }));
    assert.equal(e.message, 'Il gancio che frena il cervello non ha ancora dimostrato di essere attivo: finché non lo fa, il database non si legge.');
  }
  // acceso ma senza la prova del freno
  cervelloAcceso(config.cartellaDati, { frenato: false });
  await rifiuto(esegui(['db', 'SELECT count(*) FROM persone'], { config, dirette: prove, ambiente }));
  assert.equal(f.chiamate(), prima, 'nessuna connessione senza il freno');
  // con la prova del freno: legge
  cervelloAcceso(config.cartellaDati);
  // (il finto non calcola: a ogni lettura delle persone dà le sue tre righe)
  assert.match(await esegui(['db', 'SELECT count(*) FROM persone'], { config, dirette: prove, ambiente }), /\n3 righe in \d+ ms\./);
  assert.equal(f.chiamate(), prima + 1);
});

test('uno «Scollega» durante la lettura dell\'elenco delle tabelle non lascia l\'elenco; un altro conto toglie quello di prima', async (t) => {
  // il finto risponde piano: lo «Scollega» arriva mentre legge l'elenco
  const f = await finto(t);
  const config = configVera(t);
  const lento = { connetti: () => {
    const presa = f.connetti();
    const scrivi = presa.write.bind(presa);
    presa.write = (...a) => {
      setTimeout(() => scrivi(...a), 40);
      return true;
    };
    return presa;
  } };
  await provaDiretta({ cartellaDati: config.cartellaDati, id: 'database', campi: CAMPI, adesso: new Date(ADESSO), prove: { connetti: f.connetti } });
  const lettore = creaLettoreDiretto({ config, orologio: () => new Date(ADESSO), prove: { ...lento, minutoMs: 1, passoMs: 0 } });
  t.after(() => lettore.ferma());
  const lettura = lettore.leggi('database');
  await pausa(60);
  await scollegaDiretta({ cartellaDati: config.cartellaDati, id: 'database' });
  const esito = await lettura;
  assert.equal(esito.ok, false);
  assert.ok(!fs.existsSync(path.join(config.cartellaDati, FILE_SCHEMA)), 'l\'elenco non resta dopo lo «Scollega»');

  // collegato, letto, poi collegato con un altro utente: l'elenco di prima si toglie
  await provaDiretta({ cartellaDati: config.cartellaDati, id: 'database', campi: CAMPI, adesso: new Date(ADESSO), prove: { connetti: f.connetti } });
  const veloce = creaLettoreDiretto({ config, orologio: () => new Date(ADESSO), prove: { connetti: f.connetti, minutoMs: 1, passoMs: 0 } });
  t.after(() => veloce.ferma());
  assert.equal((await veloce.leggi('database')).ok, true);
  assert.ok(fs.existsSync(path.join(config.cartellaDati, FILE_SCHEMA)));
  const altroUtente = await finto(t, { utente: 'altro' });
  await provaDiretta({ cartellaDati: config.cartellaDati, id: 'database', campi: { ...CAMPI, utente: 'altro' }, adesso: new Date(ADESSO), prove: { connetti: altroUtente.connetti } });
  assert.ok(!fs.existsSync(path.join(config.cartellaDati, FILE_SCHEMA)), 'l\'elenco del conto di prima non vale per quello nuovo');
});

test('l\'indirizzo: niente porta dentro l\'indirizzo; un indirizzo IPv6 va bene', () => {
  for (const indirizzo of ['127.0.0.1:15432', 'localhost:5432', 'db.example:1']) {
    assert.throws(() => credenzialiDatabase({ ...CAMPI, indirizzo }), /senza https:\/\/ e senza la porta \(la porta va nel suo campo\)/);
  }
  assert.equal(credenzialiDatabase({ ...CAMPI, indirizzo: '::1' }).indirizzo, '::1');
  assert.equal(credenzialiDatabase({ ...CAMPI, indirizzo: '[::1]' }).indirizzo, '::1');
  assert.equal(credenzialiDatabase({ ...CAMPI, indirizzo: 'db.studio.example' }).indirizzo, 'db.studio.example');
});

test('il registro delle letture non cresce senza fine: oltre mezzo mega tiene le ultime 1000, e al massimo un quarto di mega', async (t) => {
  const f = await finto(t);
  const { config, prove } = await collegato(t, f);
  const file = path.join(config.cartellaDati, FILE_REGISTRO);
  const riga = (lettere) => JSON.stringify({ quando: ADESSO, chi: 'cervello', sql: `SELECT ${'x'.repeat(lettere)}`, esito: 'ok', righe: 1 });
  // tante letture corte: restano le ultime 1000
  fs.writeFileSync(file, `${Array.from({ length: 6000 }, () => riga(30)).join('\n')}\n`);
  await rifiuto(esegui(['db', 'DELETE FROM persone'], { config, dirette: prove }));
  const corte = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean);
  assert.equal(corte.length, 1000);
  assert.equal(JSON.parse(corte.at(-1)).esito, 'rifiutata');
  assert.equal(registroDb(config.cartellaDati, 5).length, 5);
  // letture lunghe: il file scende sotto il quarto di mega (non si riscrive a ogni lettura)
  fs.writeFileSync(file, `${Array.from({ length: 1000 }, () => riga(3900)).join('\n')}\n`);
  await rifiuto(esegui(['db', 'UPDATE persone SET nome = 1'], { config, dirette: prove }));
  assert.ok(fs.statSync(file).size <= 256 * 1024, String(fs.statSync(file).size));
  assert.equal(registroDb(config.cartellaDati, 1)[0].esito, 'rifiutata');
  assert.ok(!fs.existsSync(`${file}.lock`), 'il blocco del registro non resta');
});

test('lo stesso utente su un altro server è un altro conto: l\'elenco delle tabelle di prima si toglie', async (t) => {
  const f = await finto(t);
  const g = await finto(t);
  const config = configVera(t);
  await provaDiretta({ cartellaDati: config.cartellaDati, id: 'database', campi: { ...CAMPI, porta: '9' }, adesso: new Date(ADESSO), prove: { connetti: f.connetti } });
  const lettore = creaLettoreDiretto({ config, orologio: () => new Date(ADESSO), prove: { connetti: f.connetti, minutoMs: 1, passoMs: 0 } });
  t.after(() => lettore.ferma());
  assert.equal((await lettore.leggi('database')).ok, true);
  assert.ok(fs.existsSync(path.join(config.cartellaDati, FILE_SCHEMA)));
  // stesso utente e stesso database, porta diversa (un altro tunnel): l'elenco di prima non vale
  await provaDiretta({ cartellaDati: config.cartellaDati, id: 'database', campi: { ...CAMPI, porta: '7' }, adesso: new Date(ADESSO), prove: { connetti: g.connetti } });
  assert.ok(!fs.existsSync(path.join(config.cartellaDati, FILE_SCHEMA)));
  assert.equal(statoDirette(config.cartellaDati).database.riassunto, null);
});

// ----- il freno, lo stato e la pagina ---------------------------------------------------------------------------

test('il freno lascia passare `db` dalla cartella del cervello in modalità vero; lo stato dice che il database è collegato', async (t) => {
  const f = await finto(t);
  const { config } = await collegato(t, f);
  const comando = 'node ../jarvis.mjs db "SELECT count(*) FROM persone WHERE nome = \'Anna\'"';
  assert.equal(giudica({ strumento: 'Bash', ingresso: { command: comando }, cartella: path.join(config.radice, 'cervello') }, zone(config)).esito, 'permetti');
  assert.match(await esegui(['stato'], { config }), /\nDatabase collegato \(sola lettura\): lo leggi solo quando la persona ti chiede un dato che sta lì, con `db schema` e `db "SELECT …"`\./);
  await scollegaDiretta({ cartellaDati: config.cartellaDati, id: 'database' });
  assert.doesNotMatch(await esegui(['stato'], { config }), /Database collegato/);
});

test('la scheda del database: i campi con 127.0.0.1 e 15432, la password nascosta, la prova spenta finché mancano nome, utente e password', () => {
  const d = { modo: 'vero', dirette: { database: { collegata: false } } };
  const html = V.vistaCollega(d, ADESSO, {});
  const inizio = html.indexOf('<article class="diretta diretta-database"');
  const sc = html.slice(inizio, html.indexOf('</article>', inizio));
  assert.ok(inizio >= 0);
  assert.deepEqual([...sc.matchAll(/data-diretta-campo="([a-z]+)"/g)].map((m) => m[1]), ['indirizzo', 'porta', 'database', 'utente', 'password']);
  assert.match(sc, /data-diretta-campo="indirizzo" autocomplete="off" spellcheck="false" value="127\.0\.0\.1"/);
  assert.match(sc, /data-diretta-campo="porta" autocomplete="off" spellcheck="false" value="15432"/);
  assert.match(sc, /type="password" data-diretta-campo="password" data-serve="1"/);
  assert.match(sc, /data-azione="diretta-prova" data-id="database" disabled/);
  assert.match(sc.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' '), /se va, leggo l'elenco delle tabelle e delle colonne \(solo i nomi\)\./);
  // nei testi dell'app nessun indirizzo, utente o nome di macchina di qualcuno: solo 127.0.0.1 e la porta di base
  assert.doesNotMatch(sc, /wevion|adrow|amazonaws|rds\.|bastion|cluster-ro/i);
  // niente riquadro nella home: il database non si legge da solo
  assert.ok(!V.riquadriDisponibili({ modo: 'vero', dirette: { database: { collegata: true } } }).some((r) => r.id === 'database'));
  // in «Le tue fonti» c'è, e dice che si legge su richiesta
  const installato = { modo: 'vero', installato: { spegniDopoOre: 0 }, collegamenti: null, fonti: null, dirette: { database: { collegata: true, letta: '2026-03-12T08:50:00Z', riassunto: { tabelle: 3, colonne: 13 } } } };
  const grande = V.contenutoRiquadro('fonti', 'grande', installato, ADESSO).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
  assert.match(grande, /Database \(sola lettura\) collegata · lo leggo quando mi chiedi un dato/);
});
