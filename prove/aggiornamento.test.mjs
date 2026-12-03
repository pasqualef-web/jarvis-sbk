// Prova dell'aggiornamento: l'assistente installato sopra la 0.1.5 o la 0.1.6 non fa ricollegare nessuna fonte e non
// perde niente. Restano le credenziali (su Windows sigillate con DPAPI), il nome dell'assistente e il tuo, «Come scrivo»,
// la memoria, la home, l'icona e il task manager collegato. Il benvenuto non si rifà, e la home mostra le fonti.
//
// Come si prova, per ogni versione di prima:
// - il suo codice si prende da git (il suo commit) e si mette in una cartella temporanea;
// - con quel codice, in un processo a parte (prove/finti/dati-di-prima.mjs), si prepara una cartella dell'assistente
//   come la lascia quella versione: le fonti collegate, il benvenuto fatto, le regole, la memoria; dalla 0.1.6 anche il
//   task manager collegato e i suoi task, senza il «com'è andata» del cervello (come la cartella vera di chi la usa);
//   dalla 0.1.8 anche il database collegato, con l'elenco delle tabelle che quella versione tagliava a 200;
// - quella cartella si apre con il codice di adesso, come fa la versione nuova appena installata. L'installabile cambia
//   solo la cartella del programma (%LOCALAPPDATA%\Programs\Assistente AI): la cartella dell'assistente
//   (%LOCALAPPDATA%\Assistente AI) resta com'è;
// - in più si controllano i file dell'installabile e la cassaforte, che lo garantiscono.
//
// Tutto in cartelle temporanee, tolte alla fine. Persone, aziende e chiavi sono INVENTATE. Nessuna richiesta esce da
// questo computer, e la cartella vera dell'assistente non si tocca.

import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import { preparaInstallato } from '../avvia.mjs';
import { baseDi, leggiScelte } from '../lib/aspetto.mjs';
import { ENTROPIA } from '../lib/cassaforte.mjs';
import { FILE_SCHEMA, leggiSchemaSalvato, testoSchema } from '../lib/collega/database.mjs';
import { credenzialiDiretta, DIRETTE, statoDirette } from '../lib/collega/dirette.mjs';
import { leggiSceltaTask } from '../lib/collega/taskmanager.mjs';
import { RADICE, caricaConfig, normalizzaConfig } from '../lib/config.mjs';
import { apriDati } from '../lib/dati.mjs';
import { leggiTaskFonti, ultimiTaskFonti } from '../lib/fonti.mjs';
import { creaGiro } from '../lib/giro.mjs';
import { memoriaPerLaPagina } from '../lib/memoria.mjs';
import { creaAdattatore } from '../lib/sbk/adattatore.mjs';
import { leggiStile } from '../lib/stile.mjs';
import { aspettoPieno } from '../pannello/pubblico/aspetto.js';
import * as V from '../pannello/pubblico/viste.js';
import { avviaServer } from '../pannello/server.mjs';

const eseguiFile = promisify(execFile);

/**
 * Le versioni di prima, dai loro commit: quella di adesso si installa sopra ognuna senza perdere niente.
 * - 0.1.5: «Versione 0.1.5: le correzioni del controllo finale escono con un numero nuovo»;
 * - 0.1.6: «Task manager, dopo il controllo finale…», con il task manager che si collega dalla pagina.
 */
const VERSIONI = [
  { nome: '0.1.5', commit: 'b8e7fce', conTask: false },
  { nome: '0.1.6', commit: 'fe3a5ec', conTask: true },
  { nome: '0.1.7', commit: '1afd7b5', conTask: true },
  // la 0.1.8 ha anche il database: collegato con il suo PostgreSQL finto da 250 tabelle, ne salva solo 200
  { nome: '0.1.8', commit: 'f9ed1b6', conTask: true, conDb: true },
];
/** Il pezzo in più di DPAPI delle versioni di prima: se cambiasse, i loro sigilli non si aprirebbero più. */
const ENTROPIA_DI_PRIMA = 'Assistente AI - credenziali - 1';
/** Quello che serve di una versione di prima: il codice che prepara i dati, i suoi finti, e i file dell'installabile. */
const PEZZI = ['lib', 'pannello', 'cervello', 'avvia.mjs', 'jarvis.mjs', 'package.json', 'prove/finti', 'windows/Avviatore.cs', 'windows/installabile.iss'];
const AIUTO = path.join(RADICE, 'prove', 'finti', 'dati-di-prima.mjs');

const temporanee = [];
after(() => {
  for (const cartella of temporanee) fs.rmSync(cartella, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

function cartellaNuova(prefisso) {
  const cartella = fs.mkdtempSync(path.join(os.tmpdir(), prefisso));
  temporanee.push(cartella);
  return cartella;
}

/**
 * Tira fuori un archivio tar (quello di `git archive`) nella cartella `dove`. Solo file e cartelle: le intestazioni pax
 * danno il nome lungo, quella globale (il commit) si salta. Un nome che porterebbe fuori da `dove` ferma tutto.
 */
function estraiTar(tar, dove) {
  const base = path.resolve(dove);
  let nomeLungo = null;
  for (let i = 0; i + 512 <= tar.length;) {
    const testa = tar.subarray(i, i + 512);
    if (testa.every((b) => b === 0)) break;
    const campo = (da, lunghezza) => {
      const pezzo = testa.subarray(da, da + lunghezza);
      const fine = pezzo.indexOf(0);
      return pezzo.subarray(0, fine < 0 ? pezzo.length : fine).toString('utf8');
    };
    const dimensione = parseInt(campo(124, 12).trim() || '0', 8);
    const tipo = campo(156, 1) || '0';
    const prefisso = campo(345, 155);
    const nome = nomeLungo ?? (prefisso ? `${prefisso}/${campo(0, 100)}` : campo(0, 100));
    nomeLungo = null;
    const corpo = tar.subarray(i + 512, i + 512 + dimensione);
    i += 512 + Math.ceil(dimensione / 512) * 512;
    if (tipo === 'x') {
      nomeLungo = /(?:^|\n)\d+ path=([^\n]*)\n/.exec(corpo.toString('utf8'))?.[1] ?? null;
      continue;
    }
    if (tipo !== '0' && tipo !== '5') continue;
    const destinazione = path.resolve(base, nome);
    if (!destinazione.startsWith(`${base}${path.sep}`)) throw new Error(`nell'archivio c'è un percorso che esce dalla cartella: ${nome}`);
    if (tipo === '5') fs.mkdirSync(destinazione, { recursive: true });
    else {
      fs.mkdirSync(path.dirname(destinazione), { recursive: true });
      fs.writeFileSync(destinazione, corpo);
    }
  }
}

/** Il codice di una versione di prima, tirato fuori da git una volta sola. `{ salta }` se git o il commit non ci sono. */
const codici = new Map();
function codiceDi(versione) {
  if (codici.has(versione.commit)) return codici.get(versione.commit);
  let esito;
  try {
    execFileSync('git', ['cat-file', '-e', `${versione.commit}^{commit}`], { cwd: RADICE, stdio: 'ignore', windowsHide: true, timeout: 30000 });
    const tar = execFileSync('git', ['archive', '--format=tar', versione.commit, '--', ...PEZZI], { cwd: RADICE, maxBuffer: 256 * 1024 * 1024, windowsHide: true, timeout: 60000 });
    const radice = cartellaNuova(`jarvis-${versione.nome.replace(/\./g, '')}-`);
    estraiTar(tar, radice);
    esito = { radice };
  } catch {
    esito = { salta: `serve git con il commit ${versione.commit} della ${versione.nome}: qui non c'è (un kit senza git, o una copia parziale del repo)` };
  }
  codici.set(versione.commit, esito);
  return esito;
}

/** L'impronta di ogni file di una cartella, per vedere se qualcosa è stato riscritto. */
function impronteDi(cartella) {
  const fuori = {};
  const giro = (dove) => {
    for (const voce of fs.readdirSync(dove, { withFileTypes: true })) {
      const percorso = path.join(dove, voce.name);
      if (voce.isDirectory()) giro(percorso);
      else fuori[path.relative(cartella, percorso).split(path.sep).join('/')] = crypto.createHash('sha256').update(fs.readFileSync(percorso)).digest('hex');
    }
  };
  giro(cartella);
  return fuori;
}

/** I valori segreti fra i campi incollati (chiavi, password, indirizzo del calendario): mai in chiaro sul disco o nella pagina. */
function segretiDi(campi) {
  return DIRETTE.flatMap((d) => d.campi.filter((c) => c.segreto && typeof campi[d.id]?.[c.id] === 'string').map((c) => campi[d.id][c.id]));
}

const ENTITA = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" };
/** Il testo che si legge in un pezzo di pagina, senza i tag. */
const leggibile = (html) => html.replace(/<[^>]*>/g, ' ').replace(/&(amp|lt|gt|quot|#39);/g, (e) => ENTITA[e]).replace(/\s+/g, ' ');

/** Una GET al pannello, con il token e l'host giusti. */
function chiedi(server, percorso) {
  return new Promise((risolvi, rifiuta) => {
    const richiesta = http.request(
      { host: '127.0.0.1', port: server.porta, path: percorso, method: 'GET', headers: { Host: `127.0.0.1:${server.porta}`, 'X-Jarvis-Token': server.token } },
      (risposta) => {
        const pezzi = [];
        risposta.on('data', (p) => pezzi.push(p));
        risposta.on('end', () => {
          const testo = Buffer.concat(pezzi).toString('utf8');
          let json = null;
          try {
            json = JSON.parse(testo);
          } catch {
            // non è JSON: resta il testo
          }
          risolvi({ codice: risposta.statusCode, testo, json });
        });
      },
    );
    richiesta.on('error', rifiuta);
    richiesta.end();
  });
}

// ───────────────────────────── la cartella di una versione di prima, aperta da quella di adesso ─────────────────────────────

for (const versione of VERSIONI) test(`installata sopra la ${versione.nome}: le fonti restano collegate, niente si perde, il benvenuto non si rifà, la home mostra le fonti`, async (t) => {
  const v = codiceDi(versione);
  if (v.salta) {
    t.skip(v.salta);
    return;
  }
  const cartella = cartellaNuova('jarvis-aggiornamento-');
  const casa = path.join(cartella, 'Assistente AI');
  const cartellaDati = path.join(casa, 'dati');
  const fileConfig = path.join(casa, 'config.json');

  // la versione di prima prepara la cartella, in un processo suo: il suo codice, i suoi finti, DPAPI vero su Windows
  const ambiente = { ...process.env, TELEGRAM_MCP_AUTOSTART: 'false' };
  delete ambiente.JARVIS_SBK_CONFIG;
  delete ambiente.JARVIS_SBK_CASA;
  let uscita;
  try {
    ({ stdout: uscita } = await eseguiFile(process.execPath, [AIUTO, v.radice, casa], { cwd: cartella, env: ambiente, timeout: 240000, maxBuffer: 16 * 1024 * 1024, windowsHide: true }));
  } catch (e) {
    assert.fail(`la versione di prima non è riuscita a preparare la cartella: ${e.stderr || e.message}`);
  }
  const riga = uscita.split(/\r?\n/).find((r) => r.startsWith('DATI-PRIMA '));
  assert.ok(riga, `la versione di prima non ha detto cosa ha preparato:\n${uscita}`);
  const prima = JSON.parse(riga.slice('DATI-PRIMA '.length));
  assert.equal(prima.fileConfig, fileConfig);
  assert.equal(prima.cartellaDati, cartellaDati);
  const fontiDiPrima = Object.keys(prima.campi);
  assert.equal(fontiDiPrima.length, versione.conDb ? 9 : 8, 'la versione di prima collega 8 fonti (Slack, posta, calendario e i 5 strumenti di lavoro), dalla 0.1.8 anche il database');
  const segreti = segretiDi(prima.campi);
  assert.ok(segreti.length >= 9, 'ogni fonte ha almeno un valore segreto');
  // su Windows la versione di prima sigilla con DPAPI (lo schema vero); altrove il file resta in chiaro, con il permesso 600
  if (process.platform === 'win32') assert.match(String(prima.cassaforte), /^dpapi-/);
  const foto = impronteDi(casa);
  assert.ok(foto['config.json'] && foto['dati/collegate.json'] && foto['dati/aspetto.json'] && foto['dati/stile.json'] && foto['assistente.ico'], 'la versione di prima ha scritto i suoi file');
  // sul Mac, dalla 0.3.2, il primo avvio della versione nuova accende SBK incluso: config.json cambia solo nella voce «sbk»
  let configDopo = foto['config.json'];
  const sulMac = process.platform === 'darwin';

  await t.test('la configurazione della versione di prima si apre così com\'è, con i nomi scelti e i campi nuovi ai valori di base; non si riscrive', () => {
    const byte = fs.readFileSync(fileConfig);
    const grezzoPrima = JSON.parse(byte.toString('utf8').replace(/^\uFEFF/, ''));
    // il primo passo della versione nuova all'avvio (avvia.mjs --installato): la configurazione c'è già, non si tocca.
    // Sul Mac l'unica eccezione: la scelta «senza SBK» che le versioni di prima scrivevano diventa SBK incluso (solo la
    // voce «sbk»), e il file di prima resta accanto, in config.json.prima-di-sbk
    assert.equal(preparaInstallato(casa), fileConfig);
    if (sulMac) {
      assert.deepEqual(grezzoPrima.sbk, { tipo: 'nessuno' }, 'la versione di prima scriveva «senza SBK»');
      const grezzoDopo = JSON.parse(fs.readFileSync(fileConfig, 'utf8'));
      assert.deepEqual(grezzoDopo, { ...grezzoPrima, sbk: { incluso: true, cartellaDati: path.join(casa, 'sbk') } }, 'cambia solo la voce «sbk»');
      assert.ok(fs.readFileSync(`${fileConfig}.prima-di-sbk`).equals(byte), 'il file di prima resta accanto, con gli stessi byte');
      const migrato = fs.readFileSync(fileConfig);
      assert.equal(preparaInstallato(casa), fileConfig);
      assert.ok(fs.readFileSync(fileConfig).equals(migrato), 'la seconda volta non riscrive');
      configDopo = impronteDi(casa)['config.json'];
    } else {
      assert.ok(fs.readFileSync(fileConfig).equals(byte), 'config.json ha gli stessi byte di prima');
    }
    const { config, file } = caricaConfig({ file: fileConfig });
    assert.equal(file, fileConfig);
    // il task manager collegato dalla pagina con la 0.1.6 resta collegato: i task vengono dalle fonti (il cervello).
    // SBK resta spento: qui non c'è l'app che lo porta dentro (nell'app vera si accende, prove/sbk-incluso.test.mjs)
    assert.deepEqual([config.modo, config.installato, config.porta, config.sbk.tipo, config.taskManager.tipo], ['vero', true, prima.config.porta, 'nessuno', versione.conTask ? 'fonti' : 'nessuno']);
    assert.equal(config.sbk.incluso === true, sulMac);
    // l'elenco delle fonti della configurazione resta vuoto: le fonti stanno in «Collega»
    assert.deepEqual(config.fonti.elenco, []);
    assert.equal(config.cartellaDati, cartellaDati);
    assert.equal(config.icona, path.join(casa, 'assistente.ico'));
    // il nome dell'assistente e il tuo, scelti nel benvenuto della versione di prima (aspetto.json), arrivano nella configurazione
    assert.equal(config.nome, 'Nora');
    assert.equal(config.persona, 'Lucia Bianchi');
    assert.deepEqual([config.nome, config.persona], [prima.config.nome, prima.config.persona]);
    // quello che il file della versione di prima non dice prende il valore di base della versione di adesso
    const grezzo = JSON.parse(byte.toString('utf8').replace(/^﻿/, ''));
    for (const campo of ['giro', 'fonti', 'cervello', 'protetti']) assert.equal(grezzo[campo], undefined, `la versione di prima non scrive «${campo}»`);
    const diBase = normalizzaConfig({}, RADICE);
    assert.deepEqual(config.giro, diBase.giro);
    assert.deepEqual([config.fonti.minuti, config.fonti.orario], [diBase.fonti.minuti, diBase.fonti.orario]);
    assert.deepEqual(config.cervello.comando, diBase.cervello.comando);
    assert.deepEqual(config.protetti, diBase.protetti);
    assert.equal(config.spegniDopoOre, diBase.spegniDopoOre);
  });

  await t.test('le fonti restano collegate, senza errori e con le stesse credenziali: niente da ricollegare', () => {
    const stato = statoDirette(cartellaDati);
    const adesso = DIRETTE.map((d) => d.id);
    for (const id of fontiDiPrima) {
      assert.ok(adesso.includes(id), `la versione di adesso conosce ancora «${id}»`);
      const s = stato[id];
      assert.equal(s.collegata, true, `${id}: collegata`);
      // un sigillo che non si apre si vedrebbe qui: collegata, ma con l'errore «scollega e collega di nuovo»
      assert.equal(s.errore, null, `${id}: senza errore`);
      assert.deepEqual([s.chi, s.dal, s.letta, s.conti], [prima.stato[id].chi, prima.stato[id].dal, prima.stato[id].letta, prima.stato[id].conti], `${id}: lo stesso conto, collegato dalla stessa volta`);
      const credenziali = credenzialiDiretta(cartellaDati, id);
      assert.deepEqual(credenziali, prima.credenziali[id], `${id}: le credenziali come le rileggeva la versione di prima`);
      for (const campo of DIRETTE.find((d) => d.id === id).campi.filter((c) => c.segreto)) {
        if (campo.id in prima.campi[id]) assert.equal(credenziali[campo.id], prima.campi[id][campo.id], `${id}: «${campo.id}» è proprio quello incollato`);
      }
    }
    // la prima lettura fatta con la versione di prima non si rifà: Slack e calendario restano letti, con chi aspetta una risposta
    assert.ok(prima.stato.slack.letta && prima.stato.calendario.letta);
    assert.deepEqual(stato.slack.attese, prima.stato.slack.attese);
    // sul disco le credenziali restano sigillate dalla versione di prima: nessun segreto in chiaro
    const testo = fs.readFileSync(path.join(cartellaDati, 'collegate.json'), 'utf8');
    if (prima.cassaforte) {
      const grezzo = JSON.parse(testo);
      for (const id of fontiDiPrima) assert.match(grezzo[id].credenziali, /^dpapi1:[A-Za-z0-9+/=]+$/, `${id}: sigillo DPAPI della versione di prima`);
      for (const s of segreti) assert.ok(!testo.includes(s), 'nessun segreto in chiaro nel file');
    }
  });

  await t.test('il nome, i colori, l\'icona, la home composta e il benvenuto fatto restano', () => {
    const scelte = leggiScelte(cartellaDati);
    assert.deepEqual(scelte, prima.scelte);
    const { config } = caricaConfig({ file: fileConfig });
    const aspetto = aspettoPieno(scelte, baseDi(config));
    assert.deepEqual(
      [aspetto.assistente, aspetto.persona, aspetto.tema, aspetto.accento, aspetto.icona.forma],
      ['Nora', 'Lucia Bianchi', 'chiaro', 'rosa', 'esagono'],
    );
    assert.equal(aspetto.home.composta, true);
    assert.deepEqual(aspetto.home.riquadri, prima.scelte.home.riquadri);
    // il benvenuto si apre da solo solo se non è né fatto né chiuso (pannello/pubblico/app.js)
    assert.equal(aspetto.benvenuto.fatto, true);
  });

  await t.test('«Come scrivo» resta: le regole per tutti e per Giulia, la regola imparata, la proposta che aspetta, l\'interruttore', () => {
    const stile = leggiStile(cartellaDati);
    assert.equal(stile.generali, 'Frasi corte, tono informale, niente emoji.');
    assert.equal(stile.generali, prima.stile.generali);
    const persone = (s) => s.persone.map((p) => [p.id, p.chi, p.testo]);
    const imparate = (s) => s.imparate.map((r) => [r.id, r.testo, r.persona, r.da, r.approvata, r.corretta]);
    const proposte = (s) => s.proposte.map((q) => [q.id, q.testo, q.persona, q.da, q.creata]);
    assert.deepEqual(persone(stile), persone(prima.stile));
    assert.deepEqual(imparate(stile), imparate(prima.stile));
    assert.deepEqual(proposte(stile), proposte(prima.stile));
    assert.deepEqual([persone(stile).length, imparate(stile).length, proposte(stile).length], [1, 1, 1]);
    assert.deepEqual(stile.impara, prima.stile.impara);
    assert.equal(stile.impara.acceso, true);
    assert.deepEqual(stile.rifiutate, prima.stile.rifiutate);
  });

  await t.test('la memoria mostra le stesse persone e gli stessi argomenti; chi era stato dimenticato resta fuori', () => {
    const memoria = memoriaPerLaPagina(cartellaDati);
    const chi = (m) => m.persone.map((p) => `${p.chiave}|${p.nome}|${p.volte}|${p.scheda}`);
    assert.deepEqual(chi(memoria), chi(prima.memoria));
    const nomi = memoria.persone.map((p) => p.nome);
    for (const nome of ['Giulia Conti', 'Marco Ferri', 'Paolo Riva', 'Chiara Fontana']) assert.ok(nomi.includes(nome), nome);
    assert.ok(!nomi.includes('Tom Baker'), 'dimenticato con la versione di prima: resta dimenticato');
    assert.deepEqual(memoria.argomenti, prima.memoria.argomenti);
    assert.deepEqual(memoria.quante, prima.memoria.quante);
    assert.equal(memoria.dimenticati, prima.memoria.dimenticati);
    assert.ok(memoria.dimenticati > 0);
  });

  await t.test('il task manager collegato resta collegato, con i suoi task e l\'ora della loro lettura', (t2) => {
    if (!versione.conTask) {
      assert.equal(prima.task, null);
      assert.equal(leggiSceltaTask(cartellaDati).acceso, false, 'la 0.1.5 non aveva il task manager: resta scollegato');
      t2.diagnostic('la 0.1.5 non collegava il task manager');
      return;
    }
    assert.deepEqual(leggiSceltaTask(cartellaDati), prima.task.scelta);
    assert.equal(prima.task.scelta.acceso, true);
    assert.equal(prima.task.tipo, 'fonti');
    const dati = apriDati(cartellaDati);
    assert.equal(leggiTaskFonti(dati).length, prima.task.quanti);
    assert.equal(prima.task.quanti, 2);
    assert.deepEqual(ultimiTaskFonti(dati), { aggiornato: prima.task.aggiornato, quanti: 2 });
    // come nella cartella vera: il cervello non ha scritto com'è andata la lettura
    assert.ok(!fs.existsSync(path.join(cartellaDati, 'fonti-stato.json')));
  });

  await t.test('il database della 0.1.8 resta collegato; il suo elenco tagliato a 200 si riconosce: la scheda e `db schema` chiedono di rileggerlo', (t2) => {
    if (!versione.conDb) {
      assert.ok(!fontiDiPrima.includes('database'));
      t2.diagnostic(`la ${versione.nome} non aveva il database`);
      return;
    }
    // l'elenco salvato dalla 0.1.8: le prime 200 delle 250 tabelle, «troncato», senza il totale
    const salvato = JSON.parse(fs.readFileSync(path.join(cartellaDati, FILE_SCHEMA), 'utf8'));
    assert.deepEqual([salvato.tabelle.length, salvato.troncato, 'totale' in salvato], [200, true, false]);
    assert.deepEqual(prima.stato.database.riassunto, { tabelle: 200, colonne: 200, troncato: true });
    const schema = leggiSchemaSalvato(cartellaDati);
    assert.deepEqual([schema.tabelle.length, schema.troncato, schema.totale, schema.mancano], [200, true, null, 0]);
    assert.match(testoSchema(schema), /\nQuesto elenco è di una versione di prima e non è completo: chiedi alla persona di premere «Rileggi l'elenco delle tabelle» nella pagina «Collega»\.$/);
    const scheda = leggibile(V.vistaCollega({ modo: 'vero', dirette: statoDirette(cartellaDati) }, new Date().toISOString(), {}));
    assert.match(scheda, /200 tabelle e 200 colonne che posso leggere, ma l'elenco non è completo: premi «Rileggi l'elenco delle tabelle»/);
  });

  await t.test('aprire la cartella con la versione di adesso non riscrive nessun file', () => {
    // sul Mac solo config.json, nella voce «sbk» (sopra), con accanto quello di prima
    const atteso = sulMac ? { ...foto, 'config.json': configDopo, 'config.json.prima-di-sbk': foto['config.json'] } : foto;
    assert.deepEqual(impronteDi(casa), atteso);
  });

  await t.test('il pannello di adesso, acceso su quella cartella: 8 fonti collegate, niente benvenuto, i passi per cominciare già fatti', async () => {
    const { config } = caricaConfig({ file: fileConfig });
    // solo in memoria: la porta la sceglie il sistema, mai quella dell'assistente vero
    config.porta = 0;
    const orologio = () => new Date();
    const dati = apriDati(config.cartellaDati, { orologio });
    const sbk = creaAdattatore(config, { orologio });
    const giro = creaGiro({ config, dati, sbk, orologio });
    // se per sbaglio partisse una lettura delle fonti, non esce niente da questo computer
    const nienteRete = async () => {
      throw new Error('nessuna rete nelle prove');
    };
    const server = await avviaServer({
      config, dati, sbk, giro, orologio,
      info: () => ({ prossimo: null, inCorso: false }),
      // Claude Code e il suo connettore finti: la prova non guarda i file di Claude Code di questo computer
      collegamento: {
        dirette: { fetch: nienteRete, risolvi: nienteRete, connetti: () => { throw new Error('nessuna rete nelle prove'); } },
        claudeCode: () => (versione.conTask ? { trovato: true, programma: 'claude', collegato: true } : { trovato: false, programma: null, collegato: false }),
        connettoreTask: () => (versione.conTask ? { trovato: true, server: 'wevion', tipo: 'http' } : { trovato: false, server: null, tipo: null }),
      },
    });
    let risposta;
    try {
      risposta = await chiedi(server, '/api/tutto');
    } finally {
      await server.chiudi();
    }
    assert.equal(risposta.codice, 200);
    const tutto = risposta.json;
    for (const id of fontiDiPrima) {
      assert.equal(tutto.dirette[id].collegata, true, `${id}: collegata nella pagina`);
      assert.equal(tutto.dirette[id].errore, null, `${id}: senza errore nella pagina`);
    }
    assert.deepEqual([tutto.nome, tutto.persona], ['Nora', 'Lucia Bianchi']);
    assert.equal(tutto.aspetto.benvenuto.fatto, true, 'il benvenuto non si riapre');
    assert.deepEqual(tutto.aspetto.home.riquadri, prima.scelte.home.riquadri);
    assert.ok(tutto.primoAvvio && tutto.primoAvvio.totale > 0);
    assert.equal(tutto.primoAvvio.fatti, tutto.primoAvvio.totale, 'chi sei, una fonte collegata, la prima lettura: già fatti');
    assert.equal(tutto.stile.generali, prima.stile.generali);
    const nomi = tutto.tuaMemoria.persone.map((p) => p.nome);
    for (const p of prima.memoria.persone) assert.ok(nomi.includes(p.nome), `${p.nome} nella memoria della pagina`);
    assert.ok(tutto.installato, 'la pagina sa di essere l\'assistente installato');
    for (const s of segreti) assert.ok(!risposta.testo.includes(s), 'nessun segreto nella pagina');

    // il task manager della 0.1.6: collegato, letto (l'ora in cui i task sono entrati), con i suoi 2 task
    if (versione.conTask) {
      assert.equal(tutto.taskManager.acceso, true);
      assert.deepEqual(tutto.taskManager.lettura, { quando: prima.task.aggiornato, esito: 'ok', dettaglio: null, quanti: 2 });
    } else {
      assert.equal(tutto.taskManager.acceso, false);
    }

    // «Le tue fonti» nella home (la home composta nel benvenuto ce l'ha, piccolo): né l'elenco della configurazione né
    // lo stato del cervello, ma le fonti di «Collega», tutte collegate, nessuna sparita dopo l'aggiornamento
    assert.equal(tutto.collegamenti, null);
    assert.equal(tutto.fonti, null);
    const adesso = tutto.adesso;
    const collegate = fontiDiPrima.length + (versione.conTask ? 1 : 0);
    const home = leggibile(V.vistaOggi(tutto, adesso));
    assert.ok(home.includes(`Le tue fonti ${collegate}/10 fonti collegate nessun errore`), home);
    assert.doesNotMatch(home, /Nessuna fonte in elenco|Vai alle fonti/);
    const grande = V.contenutoRiquadro('fonti', 'grande', tutto, adesso);
    const nomiFonti = [...grande.matchAll(/<a class="q-titolo" href="#collega\/([a-z]+)">/g)].map((m) => m[1]);
    assert.deepEqual(nomiFonti, [...fontiDiPrima, ...(versione.conTask ? ['taskmanager'] : [])]);
    assert.doesNotMatch(grande, /pallino-(errore|da-collegare|in-attesa)/);
    if (versione.conTask) assert.match(leggibile(grande), /Task manager \(Wevion Task\) collegata · letta [^·]+ · 2 task/);
    // «Apri» del riquadro porta alla pagina «Fonti»: le stesse fonti, e la strada per «Collega»
    const pagina = leggibile(V.vistaFonti(tutto, adesso));
    assert.doesNotMatch(pagina, /fonti\.elenco|Nessuna fonte/);
    for (const nome of ['Slack', 'Posta', 'Calendario', 'GitHub', 'Clarity', 'Sentry', 'PostHog', 'CloudWatch']) assert.ok(pagina.includes(nome), nome);
    assert.match(pagina, /Apri «Collega»/);
    for (const s of segreti) assert.ok(!grande.includes(s) && !pagina.includes(s), 'nessun segreto nel riquadro e nella pagina');

    // acceso e spento, il pannello non ha riscritto la configurazione, le credenziali, le scelte, il segreto, l'icona,
    // la scelta del task manager e i suoi task
    const dopo = impronteDi(casa);
    const intatti = ['config.json', 'assistente.ico', 'dati/.token', 'dati/collegate.json', 'dati/aspetto.json', 'dati/stile.json', 'dati/persone.json', 'dati/memoria-dimenticati.json', 'dati/sbk-ingresso/registro.json'];
    if (versione.conTask) intatti.push('dati/task-manager.json', 'dati/fonti-task.json');
    if (versione.conDb) intatti.push(`dati/${FILE_SCHEMA}`);
    for (const nome of intatti) {
      assert.ok(foto[nome], `${nome}: l'ha scritto la versione di prima`);
      assert.equal(dopo[nome], nome === 'config.json' ? configDopo : foto[nome], `${nome}: uguale a come l'ha lasciato la versione di prima`);
    }
  });
});

// ───────────────────────────── i file che lo garantiscono ─────────────────────────────

/** Le sezioni di un file di Inno Setup: per ognuna le righe utili (senza commenti e righe vuote; [Code] intera). */
function sezioniIss(testo) {
  const sezioni = {};
  let nome = '';
  for (const riga of testo.replace(/^﻿/, '').split(/\r?\n/)) {
    const intestazione = /^\[(\w+)\]\s*$/.exec(riga.trim());
    if (intestazione) {
      nome = intestazione[1];
      sezioni[nome] ??= [];
      continue;
    }
    if (!nome) continue;
    const pulita = riga.trim();
    if (nome !== 'Code' && (!pulita || pulita.startsWith(';'))) continue;
    sezioni[nome].push(nome === 'Code' ? riga : pulita);
  }
  return sezioni;
}

/** Una voce di una sezione di Inno Setup (`Chiave: "valore"; Altra: valore`) come oggetto. */
function voceIss(riga) {
  return Object.fromEntries(riga.split(/;\s*(?=[A-Za-z]+:)/).map((pezzo) => {
    const i = pezzo.indexOf(':');
    return [pezzo.slice(0, i).trim(), pezzo.slice(i + 1).trim().replace(/^"(.*)"$/, '$1')];
  }));
}

const leggiFile = (radice, relativo) => fs.readFileSync(path.join(radice, relativo), 'utf8');
const definizione = (iss, nome) => new RegExp(`#define ${nome} "([^"]+)"`).exec(iss)?.[1];
const cartellaAvviatore = (cs) => /#else\s*\r?\n\s*const string NomeCartella = "([^"]+)";/.exec(cs)?.[1];

test('l\'installabile, aggiornando, cambia solo la cartella del programma: la cartella dell\'assistente non si tocca', (t) => {
  const iss = leggiFile(RADICE, 'windows/installabile.iss');
  const s = sezioniIss(iss);
  // aggiornando si cancella solo il kit, dentro la cartella del programma
  const daCancellare = s.InstallDelete.map(voceIss);
  assert.deepEqual(daCancellare.map((v) => v.Name), ['{app}\\kit']);
  for (const v of daCancellare) assert.doesNotMatch(v.Name, /localappdata/i);
  // la cartella del programma non è quella dell'assistente
  const setup = Object.fromEntries(s.Setup.filter((r) => r.includes('=')).map((r) => [r.slice(0, r.indexOf('=')).trim(), r.slice(r.indexOf('=') + 1).trim()]));
  assert.match(setup.DefaultDirName, /^\{autopf\}\\/);
  assert.doesNotMatch(setup.DefaultDirName, /localappdata/i);
  // nella cartella dell'assistente va un solo file, l'icona di base, e solo se non c'è (quella scelta nel pannello resta)
  const file = s.Files.map(voceIss);
  const inCasa = file.filter((v) => /\{localappdata\}/i.test(v.DestDir));
  assert.equal(inCasa.length, 1);
  assert.equal(inCasa[0].DestDir, '{localappdata}\\{#AppName}');
  assert.ok(inCasa[0].Flags.split(/\s+/).includes('onlyifdoesntexist'), 'l\'icona della cartella dell\'assistente non si sovrascrive');
  for (const v of file.filter((x) => x !== inCasa[0])) assert.match(v.DestDir, /^\{app\}/);
  // la cartella dell'assistente si cancella solo disinstallando. Inno Setup, installato sopra lo stesso AppId, aggiorna
  // i file del programma e non fa partire il disinstallatore: [UninstallDelete] e [UninstallRun] valgono solo quando
  // la persona disinstalla
  assert.deepEqual(s.UninstallDelete.map(voceIss).map((v) => v.Name), ['{localappdata}\\{#AppName}']);
  for (const sezione of ['InstallDelete', 'Run', 'Code']) {
    for (const riga of s[sezione] ?? []) assert.doesNotMatch(riga, /localappdata/i, `[${sezione}] non tocca la cartella dell'assistente`);
  }
  assert.doesNotMatch(s.Code.join('\n'), /\b(DelTree|DeleteFile|RemoveDir|DelayDeleteFile)\b/, 'il codice dell\'installabile non cancella niente');

  const avviatore = leggiFile(RADICE, 'windows/Avviatore.cs');
  assert.equal(cartellaAvviatore(avviatore), definizione(iss, 'AppName'), 'l\'avviatore usa la cartella che l\'installabile lascia stare');
  assert.match(avviatore, /Environment\.GetFolderPath\(Environment\.SpecialFolder\.LocalApplicationData\), NomeCartella\)/);
  // stesso nome e stesso AppId delle versioni di prima: la stessa cartella dell'assistente, ed è un aggiornamento (non
  // una copia accanto)
  for (const versione of VERSIONI) {
    const v = codiceDi(versione);
    if (v.salta) {
      t.diagnostic(`il confronto con la ${versione.nome} non si fa: ${v.salta}`);
      continue;
    }
    const issPrima = leggiFile(v.radice, 'windows/installabile.iss');
    assert.equal(definizione(iss, 'AppName'), definizione(issPrima, 'AppName'), versione.nome);
    assert.equal(definizione(iss, 'AppGuid'), definizione(issPrima, 'AppGuid'), versione.nome);
    assert.equal(cartellaAvviatore(avviatore), cartellaAvviatore(leggiFile(v.radice, 'windows/Avviatore.cs')), versione.nome);
  }
});

test('la chiave che apre le credenziali sta nel profilo di Windows, non nel programma, e non cambia con la versione', (t) => {
  // la cassaforte di adesso: lo stesso pezzo in più di DPAPI delle versioni di prima, per l'utente corrente, lo stesso
  // prefisso
  assert.equal(ENTROPIA, ENTROPIA_DI_PRIMA);
  const cassaforte = leggiFile(RADICE, 'lib/cassaforte.mjs');
  assert.match(cassaforte, /DataProtectionScope\]::CurrentUser/);
  assert.doesNotMatch(cassaforte, /LocalMachine/);
  // l'avviatore (AssistenteAI.exe /cifra e /decifra) usa lo stesso pezzo in più e lo stesso ambito: un sigillo si apre
  // sia con l'avviatore sia con PowerShell, in qualunque versione
  const avviatore = leggiFile(RADICE, 'windows/Avviatore.cs');
  assert.equal(/const string Entropia = "([^"]+)";/.exec(avviatore)?.[1], ENTROPIA_DI_PRIMA);
  assert.equal((avviatore.match(/DataProtectionScope\.CurrentUser/g) || []).length, 2, 'Protect e Unprotect, per l\'utente corrente');
  assert.doesNotMatch(avviatore, /DataProtectionScope\.LocalMachine/);

  // gli stessi valori nei file delle versioni di prima, letti dal loro codice e non solo scritti qui
  for (const versione of VERSIONI) {
    const v = codiceDi(versione);
    if (v.salta) {
      t.diagnostic(v.salta);
      continue;
    }
    const cassafortePrima = leggiFile(v.radice, 'lib/cassaforte.mjs');
    assert.equal(/export const ENTROPIA = '([^']+)';/.exec(cassafortePrima)?.[1], ENTROPIA_DI_PRIMA, versione.nome);
    assert.equal(/const PREFISSO = '([^']+)';/.exec(cassaforte)?.[1], /const PREFISSO = '([^']+)';/.exec(cassafortePrima)?.[1], `lo stesso prefisso dei sigilli della ${versione.nome}`);
    assert.equal(/const string Entropia = "([^"]+)";/.exec(leggiFile(v.radice, 'windows/Avviatore.cs'))?.[1], ENTROPIA_DI_PRIMA, versione.nome);
  }
});
