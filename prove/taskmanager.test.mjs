// Prove del task manager come fonte dell'assistente installato (Wevion Task, con il connettore del Claude Code della
// persona). Nessuna chiamata vera a Wevion Task e nessun Claude Code vero: case finte, un `execFile` finto e il Claude
// finto delle prove. Persone, task e token sono INVENTATI.
// - la scelta nella cartella dati e come entra nella configurazione (anche per il gancio e la sessione);
// - sola lettura garantita dal programma: gli strumenti che scrivono negati per nome, sempre, e dai permessi della
//   sessione; passano solo quelli di lettura del connettore collegato;
// - il connettore nel Claude Code della persona: si trova, e il token non esce mai;
// - la prova del collegamento con `claude mcp list` e le frasi per ogni esito;
// - le rotte del pannello, la scheda in «Collega», il blocco dei task, `cosa-leggere` e `stato` per il cervello.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { esegui } from '../jarvis.mjs';
import { caricaConfig, normalizzaConfig, RADICE } from '../lib/config.mjs';
import { apriDati } from '../lib/dati.mjs';
import { importaTask, leggiTaskFonti } from '../lib/fonti.mjs';
import { giudicaConnettore, zone } from '../lib/freno.mjs';
import { leggiTaskManager } from '../lib/manager.mjs';
import { unisciTask } from '../lib/task.mjs';
import {
  COMANDO_AGGIUNGI, FILE_TASK_MANAGER, MINUTI_TASK, STATI_TASK_MANAGER, TASK_MANAGER, applicaTaskManager, connettoreTask, leggiSceltaTask,
  provaConnettoreTask, salvaSceltaTask,
} from '../lib/collega/taskmanager.mjs';
import { impostazioniDiModo } from '../cervello/sessione.mjs';
import { avviaServer } from '../pannello/server.mjs';
import * as V from '../pannello/pubblico/viste.js';
import { aggiungiRiga } from '../lib/file.mjs';
import { creaGiro } from '../lib/giro.mjs';
import { cartellaTemporanea, conFreniAccesi, orologioFinto } from './aiuti.mjs';

const TOKEN = 'wvt_TOKEN-FINTO-CHE-NON-DEVE-USCIRE-0123456789';
const ADESSO = new Date('2026-03-12T09:00:00Z');
const ENTITA = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" };
const leggibile = (html) => html.replace(/<[^>]*>/g, ' ').replace(/&(amp|lt|gt|quot|#39);/g, (e) => ENTITA[e]).replace(/\s+/g, ' ');
const LETTURA = TASK_MANAGER.lettura.map((t) => `mcp__wevion__${t}`);
const SCRITTURA = TASK_MANAGER.scrittura.map((t) => `mcp__wevion__${t}`);

/** La configurazione dell'assistente installato, in una cartella temporanea, scritta su disco come fa avvia.mjs. */
function installato(t, extra = {}) {
  const casa = cartellaTemporanea(t);
  const grezzo = {
    modo: 'vero', installato: true, persona: 'Anna Verdi', pannello: { porta: 0 }, cartellaDati: path.join(casa, 'dati'),
    sbk: { tipo: 'nessuno' }, taskManager: { tipo: 'nessuno' }, ...extra,
  };
  fs.mkdirSync(path.join(casa, 'dati'), { recursive: true });
  // queste prove sono di prima della 0.6.1: valgono con i freni accesi
  conFreniAccesi(path.join(casa, 'dati'));
  const file = path.join(casa, 'config.json');
  fs.writeFileSync(file, JSON.stringify(grezzo));
  return { casa, file, dati: path.join(casa, 'dati') };
}

function collega(cartellaDati, server = 'wevion') {
  salvaSceltaTask(cartellaDati, (s) => {
    s.acceso = true;
    s.server = server;
    s.dal = ADESSO.toISOString();
  });
}

// ───────────────────────────── la scelta e la configurazione ─────────────────────────────

test('collegato dalla pagina: i task vengono dalle fonti, il connettore è scelto, passano solo i suoi strumenti di lettura', (t) => {
  const { file, dati } = installato(t);
  const prima = caricaConfig({ file }).config;
  assert.equal(prima.taskManager.tipo, 'nessuno');
  assert.deepEqual(prima.fonti.connettori, []);
  // anche spento, gli strumenti che scrivono di Wevion Task sono negati per nome
  assert.deepEqual(prima.fonti.strumentiNegati, SCRITTURA);

  collega(dati);
  const c = caricaConfig({ file }).config;
  assert.equal(c.taskManager.tipo, 'fonti');
  assert.deepEqual(c.fonti.connettori, ['wevion']);
  assert.deepEqual(c.fonti.strumentiLettura, LETTURA);
  assert.deepEqual(c.fonti.strumentiNegati, SCRITTURA);
  assert.deepEqual(c.fonti.statiTask, { ...STATI_TASK_MANAGER });
  // il ritmo del cervello sui task è suo: `fonti.minuti` regola anche Slack, posta e calendario, e non rallenta
  assert.equal(c.taskManager.minuti, MINUTI_TASK);
  assert.equal(c.fonti.minuti, 15);
  // la configurazione sul disco non si tocca: la scelta sta nella cartella dati
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).taskManager.tipo, 'nessuno');
  assert.ok(fs.existsSync(path.join(dati, FILE_TASK_MANAGER)));

  // scollegato: si torna ai valori della configurazione, sul posto (come fa il pannello)
  salvaSceltaTask(dati, (s) => { s.acceso = false; });
  applicaTaskManager(c);
  assert.equal(c.taskManager.tipo, 'nessuno');
  assert.deepEqual(c.fonti.connettori, []);
  assert.deepEqual(c.fonti.strumentiLettura, []);
  assert.deepEqual(c.fonti.statiTask, {});
  assert.equal(c.fonti.minuti, 15);
  assert.deepEqual(c.fonti.strumentiNegati, SCRITTURA);
});

test('fuori dall\'assistente installato la scelta della pagina non vale: il task manager si sceglie nella configurazione', (t) => {
  const { file, dati } = installato(t, { installato: false });
  collega(dati);
  const c = caricaConfig({ file }).config;
  assert.equal(c.taskManager.tipo, 'nessuno');
  assert.deepEqual(c.fonti.connettori, []);
  assert.deepEqual(c.fonti.strumentiNegati, []);
});

test('una scelta rovinata o con un nome di connettore strano vale come «non collegato»', (t) => {
  const { file, dati } = installato(t);
  fs.writeFileSync(path.join(dati, FILE_TASK_MANAGER), JSON.stringify({ acceso: true, server: 'wevion; rm -rf' }));
  assert.equal(leggiSceltaTask(dati).acceso, false);
  assert.equal(caricaConfig({ file }).config.taskManager.tipo, 'nessuno');
  fs.writeFileSync(path.join(dati, FILE_TASK_MANAGER), '{ non è json');
  assert.equal(leggiSceltaTask(dati).acceso, false);
});

// ───────────────────────────── sola lettura: il freno e i permessi ─────────────────────────────

test('sola lettura dal programma: passano i 5 strumenti di lettura, i 4 che scrivono sono negati, gli altri connettori pure', (t) => {
  const { file, dati } = installato(t);
  collega(dati);
  const z = zone(caricaConfig({ file }).config);
  for (const nome of LETTURA) assert.equal(giudicaConnettore(nome, z).esito, 'permetti', nome);
  for (const nome of SCRITTURA) {
    const g = giudicaConnettore(nome, z);
    assert.equal(g.esito, 'nega', nome);
    assert.match(g.motivo, /negato per nome/);
  }
  assert.equal(giudicaConnettore('mcp__wevion__strumento_nuovo', z).esito, 'nega');
  assert.equal(giudicaConnettore('mcp__telegram__list_chats', z).esito, 'nega');
  // scollegato: niente passa, nemmeno la lettura
  salvaSceltaTask(dati, (s) => { s.acceso = false; });
  const spento = zone(caricaConfig({ file }).config);
  for (const nome of [...LETTURA, ...SCRITTURA]) assert.equal(giudicaConnettore(nome, spento).esito, 'nega', nome);
});

test('una configurazione che prova a far passare la scrittura (strumentiLettura) non ci riesce: il nome negato vince', (t) => {
  const { file, dati } = installato(t, { fonti: { strumentiLettura: ['mcp__wevion__create_task', 'mcp__wevion__delete_task'] } });
  collega(dati);
  const z = zone(caricaConfig({ file }).config);
  assert.equal(giudicaConnettore('mcp__wevion__create_task', z).esito, 'nega');
  assert.equal(giudicaConnettore('mcp__wevion__delete_task', z).esito, 'nega');
});

test('i permessi della sessione del cervello negano gli strumenti che scrivono: Claude Code li ferma prima del gancio', (t) => {
  const { file, dati } = installato(t);
  for (const acceso of [false, true]) {
    salvaSceltaTask(dati, (s) => { s.acceso = acceso; s.server = 'wevion'; });
    const nega = impostazioniDiModo(caricaConfig({ file }).config).permissions.deny;
    for (const nome of SCRITTURA) assert.ok(nega.includes(nome), `${nome} (acceso: ${acceso})`);
  }
});

test('il gancio vero (cervello/ganci/freno.mjs) con la configurazione dell\'installato: legge sì, scrive no', (t) => {
  const { file, dati } = installato(t);
  collega(dati);
  const decisione = (strumento) => {
    const r = spawnSync(process.execPath, [path.join(RADICE, 'cervello', 'ganci', 'freno.mjs')], {
      input: JSON.stringify({ hook_event_name: 'PreToolUse', cwd: path.join(RADICE, 'cervello'), tool_name: strumento, tool_input: {} }),
      encoding: 'utf8',
      env: { ...process.env, JARVIS_SBK_CONFIG: file },
    });
    return JSON.parse(r.stdout).hookSpecificOutput.permissionDecision;
  };
  assert.equal(decisione('mcp__wevion__list_tasks'), 'allow');
  assert.equal(decisione('mcp__wevion__get_task'), 'allow');
  assert.equal(decisione('mcp__wevion__create_task'), 'deny');
  assert.equal(decisione('mcp__wevion__update_task'), 'deny');
  assert.equal(decisione('mcp__wevion__add_comment'), 'deny');
  assert.equal(decisione('mcp__wevion__delete_task'), 'deny');
});

// ───────────────────────────── il connettore nel Claude Code della persona ─────────────────────────────

function casaConClaude(t, dato) {
  const casa = cartellaTemporanea(t);
  fs.writeFileSync(path.join(casa, '.claude.json'), JSON.stringify(dato));
  return casa;
}

test('il connettore si trova per nome o per indirizzo; dal controllo escono solo nome e tipo, mai indirizzo e token', (t) => {
  const definizione = { type: 'http', url: 'https://tasks.wevion.ai/api/mcp?chiave=PEZZO-SEGRETO', headers: { Authorization: `Bearer ${TOKEN}` } };
  const casa = casaConClaude(t, { mcpServers: { altro: { type: 'http', url: 'https://altro.example/mcp' }, wevion: definizione } });
  const c = connettoreTask({ casa, ambiente: {} });
  assert.deepEqual(c, { trovato: true, server: 'wevion', tipo: 'http' });
  assert.ok(!JSON.stringify(c).includes(TOKEN) && !JSON.stringify(c).includes('PEZZO-SEGRETO') && !JSON.stringify(c).includes('tasks.wevion.ai'));
  // con un altro nome, riconosciuto dall'indirizzo
  const casa2 = casaConClaude(t, { mcpServers: { 'wevion-task': definizione } });
  assert.deepEqual(connettoreTask({ casa: casa2, ambiente: {} }), { trovato: true, server: 'wevion-task', tipo: 'http' });
  // nella cartella del cervello (connettori «local» di Claude Code), con le barre come le scrive lui
  const cartella = path.join(RADICE, 'cervello');
  const casa3 = casaConClaude(t, { projects: { [cartella.replace(/\\/g, '/')]: { mcpServers: { wevion: definizione } } } });
  assert.equal(connettoreTask({ casa: casa3, ambiente: {}, cartella }).trovato, true);
  // CLAUDE_CONFIG_DIR: il file sta lì
  const dir = casaConClaude(t, { mcpServers: { wevion: definizione } });
  assert.equal(connettoreTask({ casa: cartellaTemporanea(t), ambiente: { CLAUDE_CONFIG_DIR: dir } }).trovato, true);
});

test('il connettore che non c\'è, un file che manca o rotto, un nome che negli strumenti non si può usare', (t) => {
  assert.deepEqual(connettoreTask({ casa: cartellaTemporanea(t), ambiente: {} }), { trovato: false, server: null, tipo: null });
  const rotta = cartellaTemporanea(t);
  fs.writeFileSync(path.join(rotta, '.claude.json'), '{ rotto');
  assert.equal(connettoreTask({ casa: rotta, ambiente: {} }).trovato, false);
  const strano = casaConClaude(t, { mcpServers: { 'Wevion Task': { type: 'http', url: 'https://tasks.wevion.ai/api/mcp' } } });
  assert.deepEqual(connettoreTask({ casa: strano, ambiente: {} }), { trovato: false, server: null, tipo: null, nomeStrano: 'Wevion Task' });
});

// ───────────────────────────── la prova con `claude mcp list` ─────────────────────────────

/** Un execFile finto: risponde con `uscita` (o con l'errore) e ricorda cosa ha ricevuto. */
function eseguiFinto(uscita, errore = null) {
  const chiamate = [];
  const fn = (programma, argomenti, opzioni, richiamo) => {
    chiamate.push({ programma, argomenti, opzioni });
    setImmediate(() => richiamo(errore, uscita, ''));
  };
  fn.chiamate = chiamate;
  return fn;
}

test('la prova: «Connected» è collegato; gli altri esiti hanno la loro frase; niente dell\'uscita finisce nel messaggio', async () => {
  const riga = (stato) => `Checking MCP server health...\n\naltro: https://altro.example/mcp (HTTP) - ✓ Connected\nwevion: https://tasks.wevion.ai/api/mcp?k=PEZZO-SEGRETO (HTTP) - ${stato}\n`;
  const casi = [
    ['✓ Connected', 'ok', /risponde/],
    ['✗ Failed to connect', 'errore', /non risponde/],
    ['⚠ Needs authentication', 'auth', /non accetta il suo token/],
  ];
  for (const [stato, esito, frase] of casi) {
    const f = eseguiFinto(riga(stato));
    const r = await provaConnettoreTask({ programma: 'claude.exe', primi: ['--prima'], server: 'wevion', cartella: 'C:/cervello', esegui: f });
    assert.equal(r.esito, esito, stato);
    assert.match(r.messaggio, frase);
    assert.ok(!r.messaggio.includes('PEZZO-SEGRETO') && !r.messaggio.includes('tasks.wevion.ai'), r.messaggio);
    assert.deepEqual(f.chiamate[0].argomenti, ['--prima', 'mcp', 'list']);
    assert.equal(f.chiamate[0].opzioni.cwd, 'C:/cervello');
  }
  // un connettore con un nome che comincia allo stesso modo non conta
  const simile = await provaConnettoreTask({ programma: 'c', server: 'wevion', esegui: eseguiFinto('wevion-vecchio: x (HTTP) - ✓ Connected\n') });
  assert.equal(simile.esito, 'manca');
  // nessuna riga: manca, con il passo da fare
  const manca = await provaConnettoreTask({ programma: 'c', server: 'wevion', esegui: eseguiFinto('No MCP servers configured.\n') });
  assert.equal(manca.esito, 'manca');
  assert.match(manca.messaggio, /non c'è il connettore di Wevion Task.*<IL-TUO-TOKEN>/);
  // il controllo che non risponde in tempo, e Claude Code che non parte
  const lento = await provaConnettoreTask({ programma: 'c', server: 'wevion', esegui: eseguiFinto('', Object.assign(new Error('x'), { killed: true, signal: 'SIGTERM' })) });
  assert.match(lento.messaggio, /entro un minuto/);
  const senza = await provaConnettoreTask({ programma: null, server: 'wevion' });
  assert.equal(senza.esito, 'errore');
  // Claude Code che esce con un errore senza dire niente del connettore: non «manca» (il file l'ha appena trovato)
  const rotto = await provaConnettoreTask({ programma: 'c', server: 'wevion', esegui: eseguiFinto('', Object.assign(new Error('uscito con 1'), { code: 1 })) });
  assert.equal(rotto.esito, 'errore');
  assert.match(rotto.messaggio, /si è fermato con un errore.*claude mcp list/);
});

test('la prova non resta mai appesa: se Claude Code non risponde (un connettore rimasto vivo), finisce comunque', async (t) => {
  // un execFile finto che non richiama mai e non ha un processo (niente da chiudere: nessun taskkill su pid veri)
  const muto = () => undefined;
  // i timer della prova non tengono acceso il processo, e qui non c'è un processo di Claude Code che lo faccia: lo tiene
  // acceso la prova, se no (sul Mac) il processo delle prove finisce prima che scadano
  const tieni = setInterval(() => {}, 1000);
  t.after(() => clearInterval(tieni));
  const inizio = Date.now();
  const r = await provaConnettoreTask({ programma: 'c', server: 'wevion', esegui: muto, tempoMs: 50, margineMs: 50 });
  assert.equal(r.esito, 'errore');
  assert.match(r.messaggio, /entro un minuto/);
  assert.ok(Date.now() - inizio < 5000);
  // una risposta che arriva dopo la fine non cambia niente (e non fa errori)
  let richiamo = null;
  const tardivo = (p, a, o, fn) => { richiamo = fn; };
  const r2 = await provaConnettoreTask({ programma: 'c', server: 'wevion', esegui: tardivo, tempoMs: 30, margineMs: 30 });
  assert.equal(r2.esito, 'errore');
  richiamo(null, 'wevion: x (HTTP) - ✓ Connected\n', '');
});

test('il comando per aggiungere il connettore non porta nessun token: c\'è il posto per quello della persona', () => {
  assert.match(COMANDO_AGGIUNGI, /^claude mcp add --scope user --transport http wevion https:\/\/tasks\.wevion\.ai\/api\/mcp --header "Authorization: Bearer <IL-TUO-TOKEN>"$/);
});

// ───────────────────────────── le rotte del pannello ─────────────────────────────

async function pannello(t, { connettore = { trovato: true, server: 'wevion', tipo: 'http' }, uscita = 'wevion: x (HTTP) - ✓ Connected\n', claude = { trovato: true, collegato: true }, extra = {} } = {}) {
  const { file, dati: cartellaDati } = installato(t, { cervello: { comando: [process.execPath, path.join(RADICE, 'prove', 'finti', 'claude-finto.mjs')] }, ...extra });
  const { config } = caricaConfig({ file });
  const dati = apriDati(config.cartellaDati);
  const esegui = eseguiFinto(uscita);
  const server = await avviaServer({
    config, dati, sbk: null, giro: null, info: () => ({}),
    collegamento: { claudeCode: () => claude, connettoreTask: () => connettore, esegui },
  });
  t.after(() => server.chiudi());
  const chiedi = (percorso, corpo) => new Promise((resolve, reject) => {
    const dato = corpo === undefined ? null : JSON.stringify(corpo);
    const intestazioni = { Host: `127.0.0.1:${server.porta}`, 'X-Jarvis-Token': server.token };
    if (dato !== null) Object.assign(intestazioni, { Origin: `http://127.0.0.1:${server.porta}`, 'Content-Type': 'application/json' });
    const r = http.request({ host: '127.0.0.1', port: server.porta, path: percorso, method: dato === null ? 'GET' : 'POST', headers: intestazioni }, (risposta) => {
      const pezzi = [];
      risposta.on('data', (p) => pezzi.push(p));
      risposta.on('end', () => resolve({ codice: risposta.statusCode, json: JSON.parse(Buffer.concat(pezzi).toString('utf8')) }));
    });
    r.on('error', reject);
    if (dato !== null) r.write(dato);
    r.end();
  });
  return { config, dati, cartellaDati, chiedi, esegui };
}

test('rotta: «Prova il collegamento» con il connettore che risponde lo collega; il cervello spento lo dice; «Scollega» lo stacca', async (t) => {
  const p = await pannello(t);
  // una variabile di Claude Code nell'ambiente del pannello: la prova non la deve passare (il cervello non la vede)
  process.env.CLAUDE_PROVA_DEL_PANNELLO = 'non-passa';
  t.after(() => { delete process.env.CLAUDE_PROVA_DEL_PANNELLO; });
  let tutto = (await p.chiedi('/api/tutto')).json;
  assert.equal(tutto.taskManager.acceso, false);
  assert.equal(tutto.taskManager.connettore.trovato, true);
  assert.ok(!JSON.stringify(tutto).includes(TOKEN));

  const r = await p.chiedi('/api/taskmanager', { azione: 'prova' });
  assert.equal(r.codice, 200);
  assert.match(r.json.messaggio, /Task manager collegato\. I task li legge il cervello: accendilo/);
  // la prova ha usato il Claude Code del cervello, con `mcp list`
  assert.equal(p.esegui.chiamate[0].programma, process.execPath);
  assert.deepEqual(p.esegui.chiamate[0].argomenti.slice(-2), ['mcp', 'list']);
  // e con l'ambiente del cervello (cervello/sessione.mjs): senza le variabili CLAUDE_* del pannello
  assert.deepEqual(Object.keys(p.esegui.chiamate[0].opzioni.env).filter((n) => /^(CLAUDECODE$|CLAUDE_|ANTHROPIC_)/i.test(n)), []);
  // il pannello vede subito la scelta: per lui i task vengono dalle fonti, il cervello avrà gli ordini «fonti»
  assert.equal(p.config.taskManager.tipo, 'fonti');
  assert.deepEqual(p.config.fonti.connettori, ['wevion']);
  tutto = (await p.chiedi('/api/tutto')).json;
  assert.equal(tutto.taskManager.acceso, true);
  assert.equal(tutto.taskManager.server, 'wevion');
  assert.equal(tutto.taskManager.prova.esito, 'ok');

  // «Rileggi adesso» con il cervello spento: dice cosa fare, non crea ordini
  const rileggi = await p.chiedi('/api/taskmanager', { azione: 'rileggi' });
  assert.equal(rileggi.codice, 409);
  assert.match(rileggi.json.errore, /cervello, che adesso è spento/);
  assert.equal(p.dati.ordiniPerCervello({ tutti: true }).length, 0);

  const via = await p.chiedi('/api/taskmanager', { azione: 'scollega' });
  assert.equal(via.codice, 200);
  assert.match(via.json.messaggio, /scollegato/);
  assert.equal(p.config.taskManager.tipo, 'nessuno');
  assert.equal((await p.chiedi('/api/tutto')).json.taskManager.acceso, false);
});

test('rotta: con il cervello acceso il collegamento chiede subito la prima lettura (un ordine «fonti», uno solo)', async (t) => {
  const p = await pannello(t);
  p.dati.scriviCervello(process.pid);
  const r = await p.chiedi('/api/taskmanager', { azione: 'prova' });
  assert.match(r.json.messaggio, /Il cervello legge i tuoi task adesso/);
  await p.chiedi('/api/taskmanager', { azione: 'rileggi' });
  assert.deepEqual(p.dati.ordiniPerCervello({ tutti: true }).map((o) => o.tipo), ['fonti']);
});

test('rotta: senza connettore, con Claude Code che non c\'è o fuori dall\'installato non si collega niente', async (t) => {
  const senza = await pannello(t, { connettore: { trovato: false, server: null, tipo: null } });
  const r = await senza.chiedi('/api/taskmanager', { azione: 'prova' });
  assert.equal(r.codice, 400);
  assert.match(r.json.errore, /non c'è il connettore di Wevion Task/);
  assert.equal(senza.esegui.chiamate.length, 0);
  const tutto = (await senza.chiedi('/api/tutto')).json.taskManager;
  assert.equal(tutto.acceso, false);
  assert.equal(tutto.prova.esito, 'manca');
  assert.match(tutto.comando, /claude mcp add/);

  const rifiutato = await pannello(t, { uscita: 'wevion: x (HTTP) - ⚠ Needs authentication\n' });
  const a = await rifiutato.chiedi('/api/taskmanager', { azione: 'prova' });
  assert.equal(a.codice, 400);
  assert.match(a.json.errore, /non accetta il suo token/);
  assert.equal(rifiutato.config.taskManager.tipo, 'nessuno');

  const noClaude = await pannello(t, { claude: { trovato: false, collegato: false } });
  assert.equal((await noClaude.chiedi('/api/taskmanager', { azione: 'prova' })).codice, 409);

  const fuori = await pannello(t, { extra: { installato: false } });
  assert.equal((await fuori.chiedi('/api/taskmanager', { azione: 'prova' })).codice, 409);
  assert.equal((await fuori.chiedi('/api/tutto')).json.taskManager, null);
});

// ───────────────────────────── i task, la pagina e il cervello ─────────────────────────────

test('i task di Wevion Task: il blocco resta, gli stati si traducono, e la pagina mostra «bloccato» con la frase', (t) => {
  const { file, dati: cartellaDati } = installato(t);
  collega(cartellaDati);
  const { config } = caricaConfig({ file });
  const dati = apriDati(config.cartellaDati);
  importaTask(dati, {
    task: [
      { codice: 'ES-21', titolo: 'Preparare la demo', statoFonte: 'Doing', fase: 'Sviluppo', stato: 'da fare' },
      { codice: 'ES-22', titolo: 'Collegare il pagamento', statoFonte: 'Waiting', fase: 'Integrazione', blocco: 'aspetta le chiavi dal fornitore' },
      { codice: 'ES-23', titolo: 'Rilascio fatto', statoFonte: 'Rilasciato' },
    ],
  }, { stati: config.fonti.statiTask });
  assert.equal(leggiTaskFonti(dati)[1].blocco, 'aspetta le chiavi dal fornitore');
  const manager = leggiTaskManager(config, dati);
  assert.deepEqual(manager.map((x) => x.stato), ['in corso', 'in attesa', 'fatto']);
  const elenco = unisciTask({ sbk: [], manager, bozze: [], riunioni: [], decisioni: [], pr: [], sessioni: [], config, adesso: ADESSO });
  const bloccato = elenco.find((x) => x.codice === 'ES-22');
  assert.equal(bloccato.blocco, 'aspetta le chiavi dal fornitore');
  const html = V.vistaTask({ modo: 'vero', task: elenco }, ADESSO, { aperti: [bloccato.id] });
  assert.match(html, /etichetta-bloccato[^>]*title="aspetta le chiavi dal fornitore"[^>]*>bloccato/);
  assert.match(leggibile(html), /Bloccato aspetta le chiavi dal fornitore/);
});

test('la scheda in «Collega»: cosa serve, il comando se manca il connettore, collegato con l\'ultima lettura, il cervello spento', () => {
  const base = { modo: 'vero', installato: { spegniDopoOre: 3 }, dirette: {}, claudeCode: { trovato: true, collegato: true }, cervello: { acceso: false } };
  const tm = (x) => ({ nome: TASK_MANAGER.nome, prodotto: TASK_MANAGER.prodotto, acceso: false, server: null, dal: null, prova: null, connettore: { trovato: false, server: null, nomeStrano: null }, comando: COMANDO_AGGIUNGI, lettura: null, ...x });
  const scheda = (dati) => {
    const html = V.vistaCollega(dati, ADESSO);
    const pezzo = html.slice(html.indexOf('data-k="diretta-taskmanager"'));
    return pezzo.slice(0, pezzo.indexOf('</article>'));
  };
  // senza la voce (fuori dall'installato) la scheda non c'è
  assert.ok(!V.vistaCollega({ ...base, taskManager: null }, ADESSO).includes('diretta-taskmanager'));

  const manca = scheda({ ...base, taskManager: tm() });
  assert.match(leggibile(manca), /Task manager \(Wevion Task\) da collegare/);
  assert.match(manca, /data-k="comando-task">claude mcp add/);
  assert.match(manca, /data-azione="task-manager-prova"/);
  assert.match(leggibile(manca), /non creo, non cambio, non commento e non cancello/);

  const c = scheda({ ...base, taskManager: tm({ connettore: { trovato: true, server: 'wevion', nomeStrano: null } }) });
  assert.match(leggibile(c), /c'è il connettore «wevion».*Niente da incollare/);
  assert.ok(!c.includes('comando-task'));

  const noClaude = scheda({ ...base, claudeCode: { trovato: false, collegato: false }, taskManager: tm() });
  assert.match(leggibile(noClaude), /Claude Code non c'è ancora/);
  assert.ok(!noClaude.includes('task-manager-prova'));

  const acceso = tm({ acceso: true, server: 'wevion', lettura: { quando: '2026-03-12T08:30:00Z', esito: 'ok', dettaglio: null, quanti: 2 } });
  const collegato = scheda({ ...base, taskManager: acceso });
  assert.match(leggibile(collegato), /collegato .*connettore «wevion».*letto .*· 2 task/);
  assert.match(collegato, /data-k="cervello-spento"/);
  assert.match(collegato, /data-azione="task-manager-rileggi"[^>]*disabled/);
  const conCervello = scheda({ ...base, cervello: { acceso: true }, taskManager: acceso });
  assert.ok(!conCervello.includes('cervello-spento'));
  assert.ok(!/data-azione="task-manager-rileggi"[^>]*disabled/.test(conCervello));
  const male = scheda({ ...base, taskManager: tm({ acceso: true, server: 'wevion', lettura: { quando: '2026-03-12T08:30:00Z', esito: 'errore', dettaglio: 'connettore non disponibile', quanti: 0 } }) });
  assert.match(leggibile(male), /L'ultima lettura non è riuscita: connettore non disponibile/);
});

test('per il cervello: `cosa-leggere` dice di leggere solo il task manager, `stato` che lo legge lui; scollegato, niente da leggere', async (t) => {
  const { file, dati: cartellaDati } = installato(t);
  const ambiente = { JARVIS_SBK_CONFIG: file };
  let { config } = caricaConfig({ file });
  assert.match(await esegui(['cosa-leggere'], { config, sbk: {}, ambiente }), /non è collegato: non c'è niente da leggere/);
  collega(cartellaDati);
  config = caricaConfig({ file }).config;
  const cosa = await esegui(['cosa-leggere'], { config, sbk: {}, ambiente });
  assert.match(cosa, /assistente installato/);
  assert.match(cosa, /Leggi solo il task manager \(Wevion Task\), con il connettore «wevion».*list_tasks, get_task, config, team_workload, list_releases.*assignee «me»/);
  assert.match(cosa, /create_task, update_task, add_comment, delete_task sono negati/);
  assert.match(cosa, /li legge il pannello/);
  assert.match(await esegui(['stato'], { config, sbk: {}, ambiente }), /Il task manager \(Wevion Task\) lo leggi tu, solo in lettura.*«wevion»/);
});

test('il giro: con il task manager collegato e il cervello acceso chiede le fonti (al massimo ogni 30 minuti); scollegato, mai', async (t) => {
  const { file, dati: cartellaDati } = installato(t);
  const orologio = orologioFinto('2026-03-12T09:00:00Z'); // giovedì, le 10 a Roma: in orario
  const tipi = (dati) => dati.ordiniPerCervello({ tutti: true }).map((o) => o.tipo);
  const sbk = { giorno: async () => { throw new Error('SBK non c\'è'); } };

  // scollegato: il cervello acceso non riceve ordini «fonti» (le fonti dirette le legge il pannello)
  const spento = caricaConfig({ file }).config;
  const dati = apriDati(spento.cartellaDati, { orologio });
  dati.scriviCervello(process.pid);
  aggiungiRiga(path.join(spento.cartellaDati, 'freno.jsonl'), { quando: orologio().toISOString(), esito: 'nega', cosa: 'Bash: echo prova-del-freno-di-jarvis-sbk', motivo: 'Prova del freno riuscita.', prova: true });
  await creaGiro({ config: spento, dati, sbk, orologio }).gira();
  assert.deepEqual(tipi(dati), []);

  // collegato: il primo ordine subito, il secondo non prima di 30 minuti
  collega(cartellaDati);
  const config = caricaConfig({ file }).config;
  const giro = creaGiro({ config, dati, sbk, orologio });
  await giro.gira();
  assert.deepEqual(tipi(dati), ['fonti']);
  const primo = dati.ordiniPerCervello()[0];
  dati.prendiOrdine(primo.id);
  dati.chiudiOrdine(primo.id, { stato: 'fatto', esito: 'lette' });
  orologio.avanti(20);
  await giro.gira();
  assert.deepEqual(tipi(dati), []);
  orologio.avanti(11);
  await giro.gira();
  assert.deepEqual(tipi(dati), ['fonti']);
  // le letture del pannello (Slack, posta, calendario, strumenti) restano al loro ritmo
  assert.equal(config.fonti.minuti, 15);

  // i task letti dal cervello entrano; scollegato dalla pagina, spariscono subito (non al giro dopo)
  importaTask(dati, { task: [{ codice: 'ES-30', titolo: 'Un task del task manager', stato: 'in corso', scopo: 'Provare.', metodo: 'A mano.' }] });
  await giro.gira();
  assert.ok(giro.ricalcolaTask().some((x) => x.codice === 'ES-30'));
  salvaSceltaTask(cartellaDati, (s) => { s.acceso = false; });
  applicaTaskManager(config);
  assert.ok(!giro.ricalcolaTask().some((x) => x.codice === 'ES-30'));
});

test('rotta: i task letti senza «com\'è andata» del cervello (niente fonti-stato.json) contano come ultima lettura, nella scheda e in «Le tue fonti»', async (t) => {
  const p = await pannello(t);
  const r = await p.chiedi('/api/taskmanager', { azione: 'prova' });
  assert.equal(r.codice, 200);
  const dal = leggiSceltaTask(p.cartellaDati).dal;
  assert.ok(dal);
  // il cervello fa entrare i task (fonte task) ma non scrive lo stato della lettura
  importaTask(p.dati, { task: [
    { codice: 'ES-41', titolo: 'Preparare la demo', stato: 'in corso' },
    { codice: 'ES-42', titolo: 'Collegare il pagamento', stato: 'in attesa', blocco: 'aspetta le chiavi' },
  ] });
  assert.ok(!fs.existsSync(path.join(p.cartellaDati, 'fonti-stato.json')));
  const quando = JSON.parse(fs.readFileSync(path.join(p.cartellaDati, 'fonti-task.json'), 'utf8')).aggiornato;
  let tutto = (await p.chiedi('/api/tutto')).json;
  assert.deepEqual(tutto.taskManager.lettura, { quando, esito: 'ok', dettaglio: null, quanti: 2 });
  // «Le tue fonti» con i dati veri della pagina: il task manager c'è, letto, con i suoi 2 task
  const grande = V.contenutoRiquadro('fonti', 'grande', tutto, quando);
  assert.match(leggibile(grande), /Task manager \(Wevion Task\) collegata · letta adesso · 2 task/);
  assert.match(grande, /href="#collega\/taskmanager"/);
  assert.match(leggibile(V.contenutoRiquadro('fonti', 'piccolo', tutto, quando)), /1\/10 fonti collegate nessun errore/);
  // e la scheda in Collega non dice più «Non li ho ancora letti»
  assert.match(leggibile(V.vistaCollega(tutto, quando)), /letto adesso · 2 task/);

  // i task di un collegamento di prima (entrati prima di «dal») non contano
  const file = path.join(p.cartellaDati, 'fonti-task.json');
  const vecchio = JSON.parse(fs.readFileSync(file, 'utf8'));
  vecchio.aggiornato = new Date(Date.parse(dal) - 60000).toISOString();
  fs.writeFileSync(file, JSON.stringify(vecchio));
  tutto = (await p.chiedi('/api/tutto')).json;
  assert.equal(tutto.taskManager.lettura, null);
  assert.match(leggibile(V.contenutoRiquadro('fonti', 'grande', tutto, quando)), /Task manager \(Wevion Task\) in attesa/);

  // quando il cervello scrive com'è andata, vale quella (anche un errore)
  const fileStato = path.join(p.cartellaDati, 'fonti-stato.json');
  fs.writeFileSync(fileStato, JSON.stringify({ aggiornato: quando, fonti: [{ nome: 'task', esito: 'errore', dettaglio: 'Il connettore non risponde.' }] }));
  tutto = (await p.chiedi('/api/tutto')).json;
  assert.equal(tutto.taskManager.lettura.esito, 'errore');
  assert.match(leggibile(V.contenutoRiquadro('fonti', 'piccolo', tutto, quando)), /Task manager \(Wevion Task\): errore/);

  // un errore di prima non resta sopra i task entrati dopo, senza il loro «com'è andata»
  fs.writeFileSync(fileStato, JSON.stringify({ aggiornato: new Date(Date.parse(quando) - 1000).toISOString(), fonti: [{ nome: 'task', esito: 'errore', dettaglio: 'Il connettore non risponde.' }] }));
  vecchio.aggiornato = quando;
  fs.writeFileSync(file, JSON.stringify(vecchio));
  tutto = (await p.chiedi('/api/tutto')).json;
  assert.deepEqual(tutto.taskManager.lettura, { quando, esito: 'ok', dettaglio: null, quanti: 2 });
  assert.match(leggibile(V.contenutoRiquadro('fonti', 'piccolo', tutto, quando)), /1\/10 fonti collegate nessun errore/);

  // il «com'è andata» di un collegamento di prima (prima di «dal») non vale, nemmeno se è un «ok»
  const primaDelCollegamento = new Date(Date.parse(dal) - 3 * 86400000).toISOString();
  fs.writeFileSync(fileStato, JSON.stringify({ aggiornato: primaDelCollegamento, fonti: [{ nome: 'task', esito: 'ok' }] }));
  vecchio.aggiornato = primaDelCollegamento;
  fs.writeFileSync(file, JSON.stringify(vecchio));
  tutto = (await p.chiedi('/api/tutto')).json;
  assert.equal(tutto.taskManager.lettura, null);
  assert.match(leggibile(V.vistaCollega(tutto, quando)), /Non li ho ancora letti\./);
});
