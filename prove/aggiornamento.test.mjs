// Prova dell'aggiornamento: l'assistente installato sopra la 0.1.5 non fa ricollegare nessuna fonte e non perde niente.
// Restano le credenziali (su Windows sigillate con DPAPI), il nome dell'assistente e il tuo, «Come scrivo», la memoria,
// la home e l'icona. Il benvenuto non si rifà.
//
// Come si prova:
// - il codice della 0.1.5 si prende da git (il commit della 0.1.5) e si mette in una cartella temporanea;
// - con quel codice, in un processo a parte (prove/finti/dati-015.mjs), si prepara una cartella dell'assistente come la
//   lascia la 0.1.5: le fonti collegate, il benvenuto fatto, le regole, la memoria;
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
import { credenzialiDiretta, DIRETTE, statoDirette } from '../lib/collega/dirette.mjs';
import { RADICE, caricaConfig, normalizzaConfig } from '../lib/config.mjs';
import { apriDati } from '../lib/dati.mjs';
import { creaGiro } from '../lib/giro.mjs';
import { memoriaPerLaPagina } from '../lib/memoria.mjs';
import { creaAdattatore } from '../lib/sbk/adattatore.mjs';
import { leggiStile } from '../lib/stile.mjs';
import { aspettoPieno } from '../pannello/pubblico/aspetto.js';
import { avviaServer } from '../pannello/server.mjs';

const eseguiFile = promisify(execFile);

/** Il commit della versione 0.1.5 («Versione 0.1.5: le correzioni del controllo finale escono con un numero nuovo»). */
const COMMIT_015 = 'b8e7fce';
/** Il pezzo in più di DPAPI della 0.1.5: se cambiasse, i sigilli scritti dalla 0.1.5 non si aprirebbero più. */
const ENTROPIA_015 = 'Assistente AI - credenziali - 1';
/** Quello che serve della 0.1.5: il codice che prepara i dati, i suoi finti, e i file dell'installabile. */
const PEZZI_015 = ['lib', 'pannello', 'avvia.mjs', 'jarvis.mjs', 'package.json', 'prove/finti', 'windows/Avviatore.cs', 'windows/installabile.iss'];
const AIUTO = path.join(RADICE, 'prove', 'finti', 'dati-015.mjs');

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

/** Il codice della 0.1.5, tirato fuori da git una volta sola. `{ salta }` se git o quel commit qui non ci sono. */
let versione015 = null;
function codice015() {
  if (versione015) return versione015;
  try {
    execFileSync('git', ['cat-file', '-e', `${COMMIT_015}^{commit}`], { cwd: RADICE, stdio: 'ignore', windowsHide: true, timeout: 30000 });
  } catch {
    versione015 = { salta: `serve git con il commit ${COMMIT_015} della 0.1.5: qui non c'è (un kit senza git, o una copia parziale del repo)` };
    return versione015;
  }
  const tar = execFileSync('git', ['archive', '--format=tar', COMMIT_015, '--', ...PEZZI_015], { cwd: RADICE, maxBuffer: 256 * 1024 * 1024, windowsHide: true, timeout: 60000 });
  const radice = cartellaNuova('jarvis-015-');
  estraiTar(tar, radice);
  versione015 = { radice };
  return versione015;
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

// ───────────────────────────── la cartella della 0.1.5, aperta dalla versione di adesso ─────────────────────────────

test('installata sopra la 0.1.5: le fonti restano collegate, niente si perde, il benvenuto non si rifà', async (t) => {
  const v = codice015();
  if (v.salta) {
    t.skip(v.salta);
    return;
  }
  const cartella = cartellaNuova('jarvis-aggiornamento-');
  const casa = path.join(cartella, 'Assistente AI');
  const cartellaDati = path.join(casa, 'dati');
  const fileConfig = path.join(casa, 'config.json');

  // la 0.1.5 prepara la cartella, in un processo suo: il suo codice, i suoi finti, DPAPI vero su Windows
  const ambiente = { ...process.env, TELEGRAM_MCP_AUTOSTART: 'false' };
  delete ambiente.JARVIS_SBK_CONFIG;
  delete ambiente.JARVIS_SBK_CASA;
  let uscita;
  try {
    ({ stdout: uscita } = await eseguiFile(process.execPath, [AIUTO, v.radice, casa], { cwd: cartella, env: ambiente, timeout: 240000, maxBuffer: 16 * 1024 * 1024, windowsHide: true }));
  } catch (e) {
    assert.fail(`la 0.1.5 non è riuscita a preparare la cartella: ${e.stderr || e.message}`);
  }
  const riga = uscita.split(/\r?\n/).find((r) => r.startsWith('DATI-015 '));
  assert.ok(riga, `la 0.1.5 non ha detto cosa ha preparato:\n${uscita}`);
  const prima = JSON.parse(riga.slice('DATI-015 '.length));
  assert.equal(prima.fileConfig, fileConfig);
  assert.equal(prima.cartellaDati, cartellaDati);
  const fonti015 = Object.keys(prima.campi);
  assert.equal(fonti015.length, 8, 'la 0.1.5 collega 8 fonti: Slack, posta, calendario e i 5 strumenti di lavoro');
  const segreti = segretiDi(prima.campi);
  assert.ok(segreti.length >= 9, 'ogni fonte ha almeno un valore segreto');
  // su Windows la 0.1.5 sigilla con DPAPI (lo schema vero); altrove il file resta in chiaro, con il permesso 600
  if (process.platform === 'win32') assert.match(String(prima.cassaforte), /^dpapi-/);
  const foto = impronteDi(casa);
  assert.ok(foto['config.json'] && foto['dati/collegate.json'] && foto['dati/aspetto.json'] && foto['dati/stile.json'] && foto['assistente.ico'], 'la 0.1.5 ha scritto i suoi file');

  await t.test('la configurazione della 0.1.5 si apre così com\'è, con i nomi scelti e i campi nuovi ai valori di base; non si riscrive', () => {
    const byte = fs.readFileSync(fileConfig);
    // il primo passo della versione nuova all'avvio (avvia.mjs --installato): la configurazione c'è già, non si tocca
    assert.equal(preparaInstallato(casa), fileConfig);
    const { config, file } = caricaConfig({ file: fileConfig });
    assert.ok(fs.readFileSync(fileConfig).equals(byte), 'config.json ha gli stessi byte di prima');
    assert.equal(file, fileConfig);
    assert.deepEqual([config.modo, config.installato, config.porta, config.sbk.tipo, config.taskManager.tipo], ['vero', true, prima.config.porta, 'nessuno', 'nessuno']);
    assert.equal(config.cartellaDati, cartellaDati);
    assert.equal(config.icona, path.join(casa, 'assistente.ico'));
    // il nome dell'assistente e il tuo, scelti nel benvenuto della 0.1.5 (aspetto.json), arrivano nella configurazione
    assert.equal(config.nome, 'Nora');
    assert.equal(config.persona, 'Lucia Bianchi');
    assert.deepEqual([config.nome, config.persona], [prima.config.nome, prima.config.persona]);
    // quello che il file della 0.1.5 non dice prende il valore di base della versione di adesso
    const grezzo = JSON.parse(byte.toString('utf8').replace(/^﻿/, ''));
    for (const campo of ['giro', 'fonti', 'cervello', 'protetti']) assert.equal(grezzo[campo], undefined, `la 0.1.5 non scrive «${campo}»`);
    const diBase = normalizzaConfig({}, RADICE);
    assert.deepEqual(config.giro, diBase.giro);
    assert.deepEqual([config.fonti.minuti, config.fonti.orario], [diBase.fonti.minuti, diBase.fonti.orario]);
    assert.deepEqual(config.cervello.comando, diBase.cervello.comando);
    assert.deepEqual(config.protetti, diBase.protetti);
    assert.equal(config.spegniDopoOre, diBase.spegniDopoOre);
  });

  await t.test('le 8 fonti restano collegate, senza errori e con le stesse credenziali: niente da ricollegare', () => {
    const stato = statoDirette(cartellaDati);
    const adesso = DIRETTE.map((d) => d.id);
    for (const id of fonti015) {
      assert.ok(adesso.includes(id), `la versione di adesso conosce ancora «${id}»`);
      const s = stato[id];
      assert.equal(s.collegata, true, `${id}: collegata`);
      // un sigillo che non si apre si vedrebbe qui: collegata, ma con l'errore «scollega e collega di nuovo»
      assert.equal(s.errore, null, `${id}: senza errore`);
      assert.deepEqual([s.chi, s.dal, s.letta, s.conti], [prima.stato[id].chi, prima.stato[id].dal, prima.stato[id].letta, prima.stato[id].conti], `${id}: lo stesso conto, collegato dalla stessa volta`);
      const credenziali = credenzialiDiretta(cartellaDati, id);
      assert.deepEqual(credenziali, prima.credenziali[id], `${id}: le credenziali come le rileggeva la 0.1.5`);
      for (const campo of DIRETTE.find((d) => d.id === id).campi.filter((c) => c.segreto)) {
        if (campo.id in prima.campi[id]) assert.equal(credenziali[campo.id], prima.campi[id][campo.id], `${id}: «${campo.id}» è proprio quello incollato`);
      }
    }
    // la prima lettura fatta con la 0.1.5 non si rifà: Slack e calendario restano letti, con chi aspetta una risposta
    assert.ok(prima.stato.slack.letta && prima.stato.calendario.letta);
    assert.deepEqual(stato.slack.attese, prima.stato.slack.attese);
    // sul disco le credenziali restano sigillate dalla 0.1.5: nessun segreto in chiaro
    const testo = fs.readFileSync(path.join(cartellaDati, 'collegate.json'), 'utf8');
    if (prima.cassaforte) {
      const grezzo = JSON.parse(testo);
      for (const id of fonti015) assert.match(grezzo[id].credenziali, /^dpapi1:[A-Za-z0-9+/=]+$/, `${id}: sigillo DPAPI della 0.1.5`);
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
    assert.ok(!nomi.includes('Tom Baker'), 'dimenticato con la 0.1.5: resta dimenticato');
    assert.deepEqual(memoria.argomenti, prima.memoria.argomenti);
    assert.deepEqual(memoria.quante, prima.memoria.quante);
    assert.equal(memoria.dimenticati, prima.memoria.dimenticati);
    assert.ok(memoria.dimenticati > 0);
  });

  await t.test('aprire la cartella con la versione di adesso non riscrive nessun file', () => {
    assert.deepEqual(impronteDi(casa), foto);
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
        claudeCode: () => ({ trovato: false, programma: null, collegato: false }),
        connettoreTask: () => ({ trovato: false, server: null, tipo: null }),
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
    for (const id of fonti015) {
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
    // acceso e spento, il pannello non ha riscritto la configurazione, le credenziali, le scelte, il segreto, l'icona
    const dopo = impronteDi(casa);
    for (const nome of ['config.json', 'assistente.ico', 'dati/.token', 'dati/collegate.json', 'dati/aspetto.json', 'dati/stile.json', 'dati/persone.json', 'dati/memoria-dimenticati.json', 'dati/sbk-ingresso/registro.json']) {
      assert.equal(dopo[nome], foto[nome], `${nome}: uguale a come l'ha lasciato la 0.1.5`);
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

  // stesso nome e stesso AppId della 0.1.5: la stessa cartella dell'assistente, ed è un aggiornamento (non una copia accanto)
  const v = codice015();
  if (v.salta) {
    t.skip(`il confronto con la 0.1.5 non si fa: ${v.salta}`);
    return;
  }
  const iss015 = leggiFile(v.radice, 'windows/installabile.iss');
  assert.equal(definizione(iss, 'AppName'), definizione(iss015, 'AppName'));
  assert.equal(definizione(iss, 'AppGuid'), definizione(iss015, 'AppGuid'));
  const avviatore = leggiFile(RADICE, 'windows/Avviatore.cs');
  assert.equal(cartellaAvviatore(avviatore), definizione(iss, 'AppName'), 'l\'avviatore usa la cartella che l\'installabile lascia stare');
  assert.equal(cartellaAvviatore(avviatore), cartellaAvviatore(leggiFile(v.radice, 'windows/Avviatore.cs')));
  assert.match(avviatore, /Environment\.GetFolderPath\(Environment\.SpecialFolder\.LocalApplicationData\), NomeCartella\)/);
});

test('la chiave che apre le credenziali sta nel profilo di Windows, non nel programma, e non cambia con la versione', (t) => {
  // la cassaforte di adesso: lo stesso pezzo in più di DPAPI della 0.1.5, per l'utente corrente, lo stesso prefisso
  assert.equal(ENTROPIA, ENTROPIA_015);
  const cassaforte = leggiFile(RADICE, 'lib/cassaforte.mjs');
  assert.match(cassaforte, /DataProtectionScope\]::CurrentUser/);
  assert.doesNotMatch(cassaforte, /LocalMachine/);
  // l'avviatore (AssistenteAI.exe /cifra e /decifra) usa lo stesso pezzo in più e lo stesso ambito: un sigillo si apre
  // sia con l'avviatore sia con PowerShell, in qualunque versione
  const avviatore = leggiFile(RADICE, 'windows/Avviatore.cs');
  assert.equal(/const string Entropia = "([^"]+)";/.exec(avviatore)?.[1], ENTROPIA_015);
  assert.equal((avviatore.match(/DataProtectionScope\.CurrentUser/g) || []).length, 2, 'Protect e Unprotect, per l\'utente corrente');
  assert.doesNotMatch(avviatore, /DataProtectionScope\.LocalMachine/);

  const v = codice015();
  if (v.salta) {
    t.skip(v.salta);
    return;
  }
  // gli stessi valori nei file della 0.1.5, letti dal suo codice e non solo scritti qui
  const cassaforte015 = leggiFile(v.radice, 'lib/cassaforte.mjs');
  assert.equal(/export const ENTROPIA = '([^']+)';/.exec(cassaforte015)?.[1], ENTROPIA_015);
  assert.equal(/const PREFISSO = '([^']+)';/.exec(cassaforte)?.[1], /const PREFISSO = '([^']+)';/.exec(cassaforte015)?.[1], 'lo stesso prefisso dei sigilli');
  assert.equal(/const string Entropia = "([^"]+)";/.exec(leggiFile(v.radice, 'windows/Avviatore.cs'))?.[1], ENTROPIA_015);
});
