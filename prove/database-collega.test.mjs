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
import { FILE_REGISTRO, FILE_SCHEMA, conBloccoDb, credenzialiDatabase, interrogaDatabase, leggiDatabase, leggiSchemaSalvato, nomeSql, registroDb, testoSchema } from '../lib/collega/database.mjs';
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
  assert.deepEqual(d.riassunto, { tabelle: 3, colonne: 13, schemi: 2, troncato: false, cambiato: false, mancano: 0 });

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
  assert.match(leggibile, /Database \(sola lettura\) collegata .*Collegata: lettore@negozio\. letto adesso · 3 tabelle in 2 schemi e 13 colonne che posso leggere Lo leggo solo quando mi chiedi un dato in chat, con il cervello acceso: mai da solo\./);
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

test('un database grande (640 tabelle in 3 schemi): la pagina le legge tutte e dice il numero vero; db schema dà i nomi, db schema <parola> le colonne', async (t) => {
  const f = await finto(t, { tabelle: 640 });
  const { config, chiedi, tutto } = await accendi(t, f);
  const si = await chiedi('/api/diretta', { azione: 'prova', id: 'database', campi: CAMPI });
  assert.equal(si.codice, 200, si.testo);
  let d;
  for (let i = 0; i < 400; i += 1) {
    d = (await tutto()).dirette.database;
    if (d.letta && !d.lettura) break;
    await pausa(25);
  }
  // 6 + 4 tabelle da 3 e 2 colonne, 628 da 3, e le due in fondo all'alfabeto da 4
  assert.deepEqual(d.riassunto, { tabelle: 640, colonne: 6 * 3 + 4 * 2 + 628 * 3 + 4 + 4, schemi: 3, troncato: false, cambiato: false, mancano: 0 });
  // l'elenco salvato le ha tutte, anche quelle dopo la duecentesima
  const salvato = JSON.parse(fs.readFileSync(path.join(config.cartellaDati, FILE_SCHEMA), 'utf8'));
  assert.equal(salvato.tabelle.length, 640);
  assert.deepEqual([salvato.totale, salvato.mancano, salvato.troncato, salvato.cambiato], [640, 0, false, false]);
  assert.ok(salvato.tabelle.some((x) => x.tabella === 'sessioni_utente'));
  // la prova (1 lettura) e l'elenco (4 pagine e il conteggio): una connessione alla volta
  assert.equal(f.massimoInsieme(), 1);
  assert.deepEqual(registroDb(config.cartellaDati).map((r) => [r.cosa, r.righe, r.pagine, r.mancano]), [['elenco delle tabelle', 640, 4, 0]]);
  // la scheda dice il numero vero
  const scheda = V.vistaCollega(await tutto(), ADESSO, {}).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
  assert.match(scheda, /letto adesso · 640 tabelle in 3 schemi e 1918 colonne che posso leggere Lo leggo/);

  // `db schema`: i nomi di tutte, schema per schema, senza colonne
  const prove = { connetti: f.connetti };
  const nomi = await esegui(['db', 'schema'], { config, dirette: prove });
  assert.match(nomi, /\ncontabilita \(6, scrivi contabilita\.tabella\): conto_0, conto_1, conto_2, conto_3, conto_4, conto_5\n/);
  assert.match(nomi, /\nflussi \(4, scrivi flussi\.tabella\): passo_0, passo_1, passo_2, passo_3\n/);
  assert.match(nomi, /\npublic \(630\): a0000, a0001, .*, a0627, iscrizioni, sessioni_utente\n/);
  assert.match(nomi, /\n640 tabelle in 3 schemi, elenco letto il 2026-03-12\.$/);
  assert.ok(!nomi.includes('persona_id') && !nomi.includes('importo'), 'senza parole niente colonne');
  assert.ok(nomi.length < 10000, String(nomi.length));
  // `db schema <parole>`: le tabelle con la parola nel nome, con le colonne (i nomi strani fra virgolette)
  const utenti = await esegui(['db', 'schema', 'iscri', 'sessioni'], { config, dirette: prove });
  assert.equal(utenti, [
    'Tabelle con «iscri», «sessioni» nel nome (2):',
    'iscrizioni: id, persona_id, piano, creata_il',
    'sessioni_utente: id, utente_id, iniziata_il, "Durata Secondi"',
    '',
    '640 tabelle in 3 schemi, elenco letto il 2026-03-12.',
  ].join('\n'));
  // una parola che sta solo nelle colonne
  assert.match(await esegui(['db', 'schema', 'importo'], { config, dirette: prove }), /^Altre tabelle con «importo» nel nome di una colonna \(6\), con quelle colonne:\ncontabilita\.conto_0: importo\n/);
  // troppe tabelle con la parola: le prime 40 con le colonne, le altre solo con il nome
  const tante = await esegui(['db', 'schema', 'a0'], { config, dirette: prove });
  assert.match(tante, /^Tabelle con «a0» nel nome \(628\):\na0000: id, nome, valore\n/);
  assert.match(tante, /\nAltre 588 con la parola nel nome \(senza colonne: cerca una parola più precisa\): a0040, a0041, /);
  // niente
  assert.match(await esegui(['db', 'schema', 'zzz'], { config, dirette: prove }), /^Nessuna tabella e nessuna colonna con «zzz» nel nome\./);
  // nessuna di queste ha aperto una connessione: legge l'elenco salvato
  assert.equal(f.registro.length, 6, 'la prova, 4 pagine e il conteggio');
  // nei file solo nomi: nessuna password, nessun testo delle letture
  for (const [nome, contenuto] of tuttiIFile(config.cartellaDati)) {
    assert.ok(!contenuto.includes(PASSWORD), nome);
    assert.ok(!contenuto.includes('information_schema.columns'), nome);
  }
});

test('oltre il tetto delle tabelle: l\'elenco lo dice con quante mancano, la scheda e db schema pure; un elenco della 0.1.8 chiede di rileggere', async (t) => {
  const f = await finto(t, { tabelle: 640 });
  const { config, prove } = await collegato(t, f);
  const letto = await leggiDatabase({ credenziali: { ...CAMPI }, cartellaDati: config.cartellaDati, adesso: new Date(ADESSO), ...prove, tettoTabelle: 450 });
  assert.deepEqual([letto.riassunto.tabelle, letto.riassunto.troncato, letto.riassunto.cambiato, letto.riassunto.mancano], [450, true, false, 190]);
  // l'elenco non si scrive finché il lettore non lo salva
  assert.ok(!fs.existsSync(path.join(config.cartellaDati, FILE_SCHEMA)));
  letto.salva();
  // sotto le 5000 (qui un tetto di prova di 450) il motivo non è il tetto: si chiede di rileggere
  const nomi = await esegui(['db', 'schema'], { config, dirette: prove });
  assert.match(nomi, /^Ce ne sono altre 190 che non sono nell'elenco/);
  assert.match(nomi, /\nCe ne sono altre 190 che non sono nell'elenco \(non sono riuscito a leggerle tutte: chiedi alla persona di premere «Rileggi l'elenco delle tabelle» nella pagina «Collega»\): se non trovi quella che cerchi, cercala con db "SELECT table_schema, table_name FROM information_schema\.tables WHERE table_name ILIKE '%parola%'"\.$/);
  const scheda = (riassunto) => V.vistaCollega({ modo: 'vero', dirette: { database: { collegata: true, chi: 'lettore@negozio', dal: ADESSO, letta: ADESSO, riassunto } } }, ADESSO, {}).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
  assert.match(scheda(letto.riassunto), /450 tabelle in 3 schemi e \d+ colonne che posso leggere: altre 190 non sono nell&#39;elenco \(sono cambiate mentre le leggevo: premi «Rileggi l&#39;elenco delle tabelle»\)/);
  // al tetto vero delle 5000: lo si dice così
  fs.writeFileSync(path.join(config.cartellaDati, FILE_SCHEMA), JSON.stringify({ letto: ADESSO, troncato: true, totale: 7000, mancano: 2000, tabelle: Array.from({ length: 5000 }, (_, k) => ({ schema: 'public', tabella: `t${k}`, colonne: ['id', 'nome'] })) }));
  const alTetto = await esegui(['db', 'schema'], { config, dirette: prove });
  assert.match(alTetto, /\nCe ne sono altre 2000 che non sono nell'elenco \(si leggono al massimo 5000 tabelle\): se non trovi quella che cerchi, cercala con db "SELECT table_schema, table_name FROM information_schema\.tables WHERE table_name ILIKE '%parola%'"\.$/);
  assert.ok(alTetto.length <= 25000, String(alTetto.length));
  assert.match(scheda({ tabelle: 5000, colonne: 10000, schemi: 1, troncato: true, mancano: 2000 }), /5000 tabelle e 10000 colonne che posso leggere: altre 2000 non sono nell&#39;elenco \(ne leggo al massimo 5000\)/);

  // un elenco salvato dalla 0.1.8 (200 tabelle, «troncato», senza il totale): si chiede di rileggerlo
  fs.writeFileSync(path.join(config.cartellaDati, FILE_SCHEMA), JSON.stringify({ letto: ADESSO, tabelle: [{ schema: 'public', tabella: 'a0000', colonne: ['id'] }], troncato: true }));
  assert.match(await esegui(['db', 'schema'], { config, dirette: prove }), /\nQuesto elenco è di una versione di prima e non è completo: chiedi alla persona di premere «Rileggi l'elenco delle tabelle» nella pagina «Collega»\.$/);
  const vecchia = V.vistaCollega({ modo: 'vero', dirette: { database: { collegata: true, chi: 'lettore@negozio', dal: ADESSO, letta: ADESSO, riassunto: { tabelle: 200, colonne: 900, troncato: true } } } }, ADESSO, {}).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
  assert.match(vecchia, /200 tabelle e 900 colonne che posso leggere, ma l&#39;elenco non è completo: premi «Rileggi l&#39;elenco delle tabelle»/);
});

test('il database cambiato mentre leggevo l\'elenco (l\'impronta non torna): la scheda e db schema lo dicono e chiedono di rileggere, anche se il numero torna; riletto, tutto a posto', async (t) => {
  // il caso C del controllo del 2/12: dopo la prima pagina si toglie una tabella già letta e se ne aggiunge una prima del
  // segnalibro. 450 lette e 450 nel database, ma «t005b» non è nell'elenco
  const ordina = (l) => l.sort((a, b) => (a[0] === b[0] ? (a[1] < b[1] ? -1 : 1) : (a[0] < b[0] ? -1 : 1)));
  let elenco = Array.from({ length: 450 }, (_, k) => ['public', `t${String(k).padStart(3, '0')}`, 'id']);
  let letture = 0;
  const f = await finto(t, {
    tabelle: () => {
      letture += 1;
      if (letture === 2) elenco = ordina(elenco.filter(([, n]) => n !== 't010').concat([['public', 't005b', 'id']]));
      return elenco;
    },
  });
  const config = configVera(t);
  fs.mkdirSync(config.cartellaDati, { recursive: true });
  const prove = { connetti: f.connetti };
  const letto = await leggiDatabase({ credenziali: { ...CAMPI }, cartellaDati: config.cartellaDati, adesso: new Date(ADESSO), ...prove });
  assert.deepEqual(letto.riassunto, { tabelle: 450, colonne: 450, schemi: 1, troncato: true, cambiato: true, mancano: 0 });
  letto.salva();
  const salvato = JSON.parse(fs.readFileSync(path.join(config.cartellaDati, FILE_SCHEMA), 'utf8'));
  assert.deepEqual([salvato.tabelle.length, salvato.totale, salvato.mancano, salvato.troncato, salvato.cambiato], [450, 450, 0, true, true]);
  assert.deepEqual(registroDb(config.cartellaDati).map((r) => [r.cosa, r.esito, r.righe, r.mancano, r.cambiato]), [['elenco delle tabelle', 'ok', 450, 0, true]]);
  // la scheda: il numero, e che l'elenco può non essere completo
  const scheda = (riassunto) => V.vistaCollega({ modo: 'vero', dirette: { database: { collegata: true, chi: 'lettore@negozio', dal: ADESSO, letta: ADESSO, riassunto } } }, ADESSO, {}).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
  assert.match(scheda(letto.riassunto), /450 tabelle e 450 colonne che posso leggere, ma il database è cambiato mentre lo leggevo e l&#39;elenco può non essere completo: premi «Rileggi l&#39;elenco delle tabelle»/);
  // al tetto vero e cambiato: tutte e due le cose
  assert.match(scheda({ tabelle: 5000, colonne: 9000, schemi: 2, troncato: true, cambiato: true, mancano: 300 }), /5000 tabelle in 2 schemi e 9000 colonne che posso leggere \(ne leggo al massimo 5000: altre 300 non sono nell&#39;elenco\), ma il database è cambiato mentre lo leggevo/);
  // db schema per il cervello: in cima e in fondo, con il modo di cercare intanto una tabella che non trova
  const avviso = /Questo elenco può non essere completo: il database è cambiato mentre lo leggevo \(tabelle create o tolte in quel momento\)\. Chiedi alla persona di premere «Rileggi l'elenco delle tabelle» nella pagina «Collega»; intanto, se non trovi quella che cerchi, cercala con db "SELECT table_schema, table_name FROM information_schema\.tables WHERE table_name ILIKE '%parola%'"\./;
  const nomi = testoSchema({ ...salvato, letto: ADESSO });
  assert.match(nomi.split('\n')[0], avviso);
  assert.match(nomi.split('\n').at(-1), avviso);
  assert.match(nomi, /\n450 tabelle in 1 schema, elenco letto il 2026-03-12\.\n/);
  assert.match(testoSchema({ ...salvato, letto: ADESSO }, 't005'), /^Questo elenco può non essere completo/);
  // al tetto vero e cambiato
  const tante = { letto: ADESSO, troncato: true, cambiato: true, totale: 5300, mancano: 300, tabelle: Array.from({ length: 5000 }, (_, k) => ({ schema: 'public', tabella: `t${k}`, colonne: ['id'] })) };
  assert.match(testoSchema(tante), /\nQuesto elenco può non essere completo: il database è cambiato mentre lo leggevo \(tabelle create o tolte in quel momento\)\. Oltre alle 5000 lette ce ne sono almeno altre 300\. Chiedi alla persona/);
  assert.ok(testoSchema(tante).length <= 25000);
  // l'elenco salvato si rilegge com'è
  fs.writeFileSync(path.join(config.cartellaDati, FILE_SCHEMA), JSON.stringify(salvato));
  assert.equal(leggiSchemaSalvato(config.cartellaDati).cambiato, true);
  // «Rileggi»: a database fermo l'elenco è completo, e la scheda non dice più niente
  const riletto = await leggiDatabase({ credenziali: { ...CAMPI }, cartellaDati: config.cartellaDati, adesso: new Date(ADESSO), ...prove });
  assert.deepEqual(riletto.riassunto, { tabelle: 450, colonne: 450, schemi: 1, troncato: false, cambiato: false, mancano: 0 });
  riletto.salva();
  assert.equal(leggiSchemaSalvato(config.cartellaDati).cambiato, false);
  assert.ok(JSON.parse(fs.readFileSync(path.join(config.cartellaDati, FILE_SCHEMA), 'utf8')).tabelle.some((x) => x.tabella === 't005b'));
  assert.match(scheda(riletto.riassunto), /450 tabelle e 450 colonne che posso leggere Lo leggo/);
  // un elenco salvato dalla 0.1.9 (senza «cambiato»): vale come non cambiato
  fs.writeFileSync(path.join(config.cartellaDati, FILE_SCHEMA), JSON.stringify({ letto: ADESSO, troncato: false, totale: 1, mancano: 0, tabelle: [{ schema: 'public', tabella: 'a', colonne: ['id'] }] }));
  assert.deepEqual([leggiSchemaSalvato(config.cartellaDati).cambiato, leggiSchemaSalvato(config.cartellaDati).troncato], [false, false]);
});

test('i nomi come vanno scritti: le parole riservate di PostgreSQL fra virgolette (user non è la colonna), i nomi semplici no', () => {
  for (const nome of ['user', 'order', 'group', 'end', 'limit', 'current_date', 'current_user', 'session_user', 'table', 'position', 'time', 'values', 'comment']) {
    assert.equal(nomeSql(nome), `"${nome}"`, nome);
  }
  for (const nome of ['persone', 'utente_id', 'creato_il', 'nome', 'stato', 'valore', 'data', 'tipo', '_privata']) assert.equal(nomeSql(nome), nome, nome);
  assert.equal(nomeSql('Durata Secondi'), '"Durata Secondi"');
  assert.equal(nomeSql('Ordini'), '"Ordini"');
  assert.equal(nomeSql('a"b'), '"a""b"');
  assert.equal(nomeSql('2026_vendite'), '"2026_vendite"');
});

test('db schema non supera mai il tetto di testo: tanti schemi, tante colonne, una parola che prende tutto; quello che manca si conta', () => {
  const tetto = 25000;
  // 5000 schemi da una tabella (uno schema per cliente): senza parole, i primi schemi e quanti restano fuori
  const perCliente = { letto: ADESSO, troncato: false, totale: 5000, mancano: 0, tabelle: Array.from({ length: 5000 }, (_, k) => ({ schema: `cliente_${String(k).padStart(4, '0')}`, tabella: 'ordini', colonne: ['id', 'totale'] })) };
  const nomi = testoSchema(perCliente);
  assert.ok(nomi.length <= tetto, String(nomi.length));
  assert.match(nomi, /\ncliente_0000 \(1, scrivi cliente_0000\.tabella\): ordini\n/);
  const fuori = /\n… e altri (\d+) schemi con (\d+) tabelle, che qui non ci stanno: cercale con db schema <parola> \(va bene anche il nome dello schema\)\.\n/.exec(nomi);
  assert.ok(fuori, nomi.slice(-400));
  assert.equal(Number(fuori[1]), Number(fuori[2]));
  assert.equal(nomi.split('\n').filter((r) => r.startsWith('cliente_')).length + Number(fuori[1]), 5000, 'ogni schema o c\'è o è contato');
  assert.match(nomi, /\n5000 tabelle in 5000 schemi, elenco letto il 2026-03-12\.$/);
  // 40 tabelle da 300 colonne lunghe, e una parola che le prende tutte: le colonne finché ci stanno, poi i nomi
  const larghe = { letto: ADESSO, troncato: false, totale: 60, mancano: 0, tabelle: Array.from({ length: 60 }, (_, k) => ({ schema: 'public', tabella: `fattura_${k}`, colonne: Array.from({ length: 300 }, (_, c) => `colonna_molto_lunga_della_fattura_numero_${c}`) })) };
  const cercato = testoSchema(larghe, 'fattura');
  assert.ok(cercato.length <= tetto, String(cercato.length));
  assert.match(cercato, /^Tabelle con «fattura» nel nome \(60\):\nfattura_0: colonna_molto_lunga_della_fattura_numero_0, /);
  assert.match(cercato, /\nAltre \d+ con la parola nel nome \(senza colonne: cerca una parola più precisa\): fattura_\d+, /);
  // una tabella sola con più colonne di quante ne stanno: le prime, e quante restano
  const sola = testoSchema({ ...larghe, tabelle: [{ schema: 'public', tabella: 'enorme', colonne: Array.from({ length: 1600 }, (_, c) => `campo_dal_nome_lunghissimo_per_davvero_${c}`) }] }, 'enorme');
  assert.ok(sola.length <= tetto, String(sola.length));
  assert.match(sola, /^Tabelle con «enorme» nel nome \(1\):\nenorme: campo_dal_nome_lunghissimo_per_davvero_0, .*, … e altre \d+ colonne\n/);
  // oltre il tetto delle tabelle l'avviso è anche in cima: se l'uscita si taglia, non si perde
  const oltre = testoSchema({ ...perCliente, troncato: true, totale: 7000, mancano: 2000 });
  assert.match(oltre, /^Ce ne sono altre 2000 che non sono nell'elenco/);
  assert.match(oltre, /\nCe ne sono altre 2000 che non sono nell'elenco[^\n]*$/);
  assert.ok(oltre.length <= tetto, String(oltre.length));
});

test('db schema <parola>: anche con lo schema davanti (come lo scrive db schema) o fra virgolette; oltre 5 parole lo dice', () => {
  const schema = { letto: ADESSO, troncato: false, totale: 3, mancano: 0, tabelle: [
    { schema: 'public', tabella: 'persone', colonne: ['id', 'user', 'nome'] },
    { schema: 'vendite', tabella: 'ordini', colonne: ['id', 'order', 'totale'] },
    { schema: 'vendite', tabella: 'righe', colonne: ['id', 'ordine_id'] },
  ] };
  assert.match(testoSchema(schema, 'vendite.righe'), /^Tabelle con «vendite\.righe» nel nome \(1\):\nvendite\.righe: id, ordine_id\n/);
  assert.match(testoSchema(schema, '"ordini"'), /^Tabelle con «ordini» nel nome \(1\):\nvendite\.ordini: id, "order", totale\n/);
  // la colonna `user` esce fra virgolette: senza, PostgreSQL darebbe l'utente collegato
  assert.match(testoSchema(schema, 'persone'), /\npersone: id, "user", nome\n/);
  assert.match(testoSchema(schema, 'a b c d e f g'), /\nHo cercato solo le prime 5 parole: per le altre 2, un altro db schema\.\n/);
});

test('fra una pagina e l\'altra dell\'elenco passa una lettura del cervello che aspettava (la serratura non resta del pannello)', async (t) => {
  const f = await finto(t, { tabelle: 640 });
  const { config, prove } = await collegato(t, f);
  const fine = [];
  let lettura = null;
  // la lettura del cervello parte mentre il pannello legge la prima pagina
  const connetti = (...a) => {
    if (!lettura) {
      lettura = interrogaDatabase({ credenziali: { ...CAMPI }, cartellaDati: config.cartellaDati, sql: 'SELECT id, nome FROM persone', adesso: new Date(ADESSO), connetti: f.connetti })
        .then((r) => { fine.push('cervello'); return r; });
    }
    return prove.connetti(...a);
  };
  const elenco = await leggiDatabase({ credenziali: { ...CAMPI }, cartellaDati: config.cartellaDati, adesso: new Date(ADESSO), connetti });
  fine.push('elenco');
  const r = await lettura;
  assert.equal(r.righe.length, 3);
  assert.equal(elenco.riassunto.tabelle, 640);
  // il cervello ha letto fra due pagine, non dopo tutto l'elenco; e mai due connessioni insieme
  assert.deepEqual(fine, ['cervello', 'elenco']);
  assert.equal(f.massimoInsieme(), 1);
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
  assert.equal(dopoElenco, 3, 'la prova, l\'elenco delle tabelle e il conteggio');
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

  // senza parole: i soli nomi, schema per schema
  assert.equal(await esegui(['db', 'schema'], { config, dirette: prove }), [
    'Le tabelle che puoi leggere, schema per schema (solo i nomi). Per le colonne: db schema <parola>, per esempio db schema ordini.',
    '',
    'public (2): persone, tante',
    'vendite (1, scrivi vendite.tabella): ordini',
    '',
    '3 tabelle in 2 schemi, elenco letto il 2026-03-12.',
  ].join('\n'));
  // con una parola: le tabelle che la hanno nel nome, con le colonne scritte come vanno scritte nella lettura
  assert.equal(await esegui(['db', 'schema', 'ORDINI'], { config, dirette: prove }), [
    'Tabelle con «ordini» nel nome (1):',
    'vendite.ordini: id, totale, "nome, con virgola"',
    '',
    '3 tabelle in 2 schemi, elenco letto il 2026-03-12.',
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
  assert.match(await esegui(['stato'], { config }), /\nDatabase collegato \(sola lettura\): lo leggi solo quando la persona ti chiede un dato che sta lì, con `db schema`, `db schema <parola>` e `db "SELECT …"`\./);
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
