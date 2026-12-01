// Prove del riconoscimento del pannello (difetto 8 del controllo): chi risponde sulla porta dimostra di essere il
// pannello rispondendo a una sfida casuale con il segreto della sua cartella (dati/.token), che non viaggia mai.
// - il server: /api/ping senza pid; con una sfida, la prova giusta;
// - ferma.mjs: spegne solo il pannello che sa rispondere; un altro programma sulla porta non lo tocca;
// - l'avviatore compilato (solo su Windows): con il pannello vero sulla porta dice «è lui», con un programma che si
//   finge il pannello no, e non apre niente.
// Tutto su 127.0.0.1 con porte scelte dal sistema e cartelle temporanee: nessun pannello vero, nessuna rete.

import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { RADICE, normalizzaConfig } from '../lib/config.mjs';
import { apriDati } from '../lib/dati.mjs';
import { avviaServer } from '../pannello/server.mjs';
import { cartellaTemporanea } from './aiuti.mjs';
import { compilaAvviatore, siCompila } from './finti/avviatore.mjs';

const prova = (segreto, sfida) => crypto.createHmac('sha256', segreto).update(`assistente-ping:${sfida}`).digest('hex');

async function pannello(t) {
  const cartella = cartellaTemporanea(t, 'jarvis-ping-');
  const config = normalizzaConfig({
    modo: 'vero', installato: true, pannello: { porta: 0 }, cartellaDati: path.join(cartella, 'dati'),
    sbk: { tipo: 'nessuno' }, taskManager: { tipo: 'nessuno' },
  }, cartella);
  const dati = apriDati(config.cartellaDati);
  const server = await avviaServer({ config, dati, sbk: null, giro: null, info: () => ({}) });
  let chiuso = false;
  const chiudi = async () => {
    if (chiuso) return;
    chiuso = true;
    await server.chiudi();
  };
  t.after(chiudi);
  return { cartella, config, server, chiudi };
}

async function leggi(porta, percorso) {
  const r = await fetch(`http://127.0.0.1:${porta}${percorso}`, { headers: { Host: `127.0.0.1:${porta}` } });
  return { codice: r.status, json: await r.json() };
}

/** Un programma qualunque che si finge il pannello: risponde come lui, ma non conosce il segreto. */
async function finto(t, corpo) {
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(typeof corpo === 'function' ? corpo(new URL(req.url, 'http://127.0.0.1')) : corpo));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => new Promise((r) => {
    server.closeAllConnections();
    server.close(r);
  }));
  return server.address().port;
}

test('il ping: senza pid; con una sfida, la prova fatta con il segreto della cartella; una sfida storta non ha prova', async (t) => {
  const { server } = await pannello(t);
  const senza = await leggi(server.porta, '/api/ping');
  assert.deepEqual(senza, { codice: 200, json: { jarvis: 'sbk' } }, 'il pid non si dice a chi chiede');
  const sfida = crypto.randomBytes(24).toString('hex');
  const con = await leggi(server.porta, `/api/ping?sfida=${sfida}`);
  assert.deepEqual(con.json, { jarvis: 'sbk', prova: prova(server.token, sfida) });
  assert.ok(!JSON.stringify(con.json).includes(server.token), 'il segreto non esce');
  for (const storta of ['corta', 'x'.repeat(48), 'a'.repeat(300), `${sfida}&sfida=altro`]) {
    assert.deepEqual((await leggi(server.porta, `/api/ping?sfida=${encodeURIComponent(storta)}`)).json, { jarvis: 'sbk' }, storta);
  }
});

function ferma(config) {
  const file = path.join(path.dirname(config.cartellaDati), 'config-ferma.json');
  fs.writeFileSync(file, JSON.stringify({ modo: 'vero', installato: true, pannello: { porta: config.porta }, cartellaDati: config.cartellaDati, sbk: { tipo: 'nessuno' }, taskManager: { tipo: 'nessuno' } }));
  return new Promise((risolvi) => {
    execFile(process.execPath, [path.join(RADICE, 'ferma.mjs')], { env: { ...process.env, JARVIS_SBK_CONFIG: file, TELEGRAM_MCP_AUTOSTART: 'false' }, timeout: 40000, windowsHide: true }, (errore, stdout) => {
      risolvi({ codice: errore ? errore.code : 0, testo: String(stdout) });
    });
  });
}

test('ferma.mjs spegne il pannello che risponde alla sfida, e un programma che si finge il pannello non lo tocca', { timeout: 90000 }, async (t) => {
  const { config, server, chiudi } = await pannello(t);
  const richiesta = path.join(config.cartellaDati, 'ferma.richiesta');
  // il pannello vero: ferma.mjs lascia la richiesta (qui la prova fa la parte di avvia.mjs e lo spegne)
  const guarda = setInterval(() => {
    if (fs.existsSync(richiesta)) chiudi().catch(() => {});
  }, 50);
  t.after(() => clearInterval(guarda));
  const esito = await ferma({ ...config, porta: server.porta });
  assert.equal(esito.codice, 0, esito.testo);
  assert.match(esito.testo, /Jarvis SBK spento\./);

  // un altro programma sulla stessa porta che dice «sono sbk», con una prova sbagliata o senza: non lo tocca
  for (const corpo of [{ jarvis: 'sbk', prova: 'f'.repeat(64) }, (u) => ({ jarvis: 'sbk', prova: prova('0'.repeat(64), u.searchParams.get('sfida')) }), { jarvis: 'sbk' }]) {
    fs.rmSync(richiesta, { force: true });
    const porta = await finto(t, corpo);
    const altro = await ferma({ ...config, porta });
    assert.equal(altro.codice, 1, altro.testo);
    assert.match(altro.testo, /risponde un altro programma: non lo tocco/);
    assert.equal(fs.existsSync(richiesta), false, 'nessuna richiesta di spegnimento');
  }
});

test('l\'avviatore: apre solo se sulla porta risponde il pannello della sua cartella; a un altro programma non apre niente', { skip: !siCompila && 'solo su Windows, con il compilatore C# e la cache di costruisci.ps1 (WebView2)', timeout: 180000 }, async (t) => {
  const cartella = cartellaTemporanea(t, 'jarvis-avviatore-');
  const exe = compilaAvviatore(cartella);
  const { config, server } = await pannello(t);
  // la cartella dell'assistente per l'avviatore: la configurazione con la porta, e i dati con il segreto del pannello
  const casa = path.dirname(config.cartellaDati);
  const scrivi = (porta) => fs.writeFileSync(path.join(casa, 'config.json'), JSON.stringify({ pannello: { porta } }));
  const lancia = () => new Promise((risolvi) => {
    const p = spawn(exe, ['/senza-browser'], { env: { ...process.env, JARVIS_SBK_CASA: casa }, windowsHide: true, stdio: 'ignore' });
    const tempo = setTimeout(() => p.kill(), 60000);
    p.once('exit', (codice) => {
      clearTimeout(tempo);
      risolvi(codice);
    });
  });
  scrivi(server.porta);
  assert.equal(await lancia(), 0, 'il pannello vero: è lui');
  for (const corpo of [{ jarvis: 'sbk' }, { jarvis: 'sbk', pid: 1 }, (u) => ({ jarvis: 'sbk', prova: prova('0'.repeat(64), u.searchParams.get('sfida')) })]) {
    scrivi(await finto(t, corpo));
    assert.equal(await lancia(), 1, 'un programma che si finge il pannello: non apre niente');
  }
  // il segreto non viaggia mai: nell'avviatore non c'è l'intestazione del token
  assert.doesNotMatch(fs.readFileSync(path.join(RADICE, 'windows', 'Avviatore.cs'), 'utf8'), /X-Jarvis-Token/i);
});

test('l\'avviatore con un programma muto sulla porta: non resta appeso, non apre niente, esce con 1 in pochi secondi', { skip: !siCompila && 'solo su Windows, con il compilatore C# e la cache di costruisci.ps1 (WebView2)', timeout: 180000 }, async (t) => {
  const cartella = cartellaTemporanea(t, 'jarvis-muto-');
  const exe = compilaAvviatore(cartella);
  // accanto all'avviatore, come nell'installato: node\node.exe (questo, collegato e non copiato quando si può) e un kit
  // il cui avvia.mjs si chiude subito, come il pannello vero quando la porta è già occupata
  fs.mkdirSync(path.join(cartella, 'node'));
  try {
    fs.linkSync(process.execPath, path.join(cartella, 'node', 'node.exe'));
  } catch {
    fs.copyFileSync(process.execPath, path.join(cartella, 'node', 'node.exe'));
  }
  fs.mkdirSync(path.join(cartella, 'kit'));
  const segno = path.join(cartella, 'avvia-partito.txt');
  fs.writeFileSync(path.join(cartella, 'kit', 'avvia.mjs'), `import fs from 'node:fs';\nfs.writeFileSync(${JSON.stringify(segno)}, 'si');\nprocess.exit(1);\n`);
  // il programma muto: accetta la connessione e non risponde mai
  const prese = new Set();
  const muto = net.createServer((presa) => {
    prese.add(presa);
    presa.on('error', () => {});
  });
  await new Promise((r) => muto.listen(0, '127.0.0.1', r));
  t.after(() => new Promise((r) => {
    for (const p of prese) p.destroy();
    muto.close(r);
  }));
  const casa = path.join(cartella, 'casa');
  fs.mkdirSync(path.join(casa, 'dati'), { recursive: true });
  fs.writeFileSync(path.join(casa, 'config.json'), JSON.stringify({ pannello: { porta: muto.address().port } }));
  const inizio = Date.now();
  const codice = await new Promise((risolvi) => {
    const p = spawn(exe, ['/senza-browser'], { env: { ...process.env, JARVIS_SBK_CASA: casa }, windowsHide: true, stdio: 'ignore' });
    const tempo = setTimeout(() => p.kill(), 90000);
    p.once('exit', (c) => {
      clearTimeout(tempo);
      risolvi(c);
    });
  });
  const secondi = (Date.now() - inizio) / 1000;
  assert.equal(codice, 1, 'non è il pannello: non apre niente');
  assert.ok(fs.existsSync(segno), 'ha provato ad accendere il pannello');
  assert.ok(secondi < 30, `è uscito in ${secondi} secondi`);
});
