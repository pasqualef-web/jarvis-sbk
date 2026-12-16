// L'account di Claude Code dell'assistente installato (WV-197, il benvenuto rifatto): `--usa-questo-claude` da un'altra
// sessione di Claude Code, l'assistente acceso che se ne accorge senza riavvio, «Entra adesso», «Ho fatto, ricontrolla»,
// il freno che non lo lascia fare al cervello. Tutto inventato: le case, le cartelle degli account (con uno spazio nel
// percorso, come quelle di Orca) e `claude` (prove/finti/claude-finto.mjs, che non parla con nessuno).

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { capisciLogin } from '../lib/accensione.mjs';
import { FRASE_ALTRA_SESSIONE, accountNellaConfigurazione, cartellaDellaSessione, nomeCartella, testoPerAltraSessione, usaQuestoClaude } from '../lib/account-claude.mjs';
import { normalizzaConfig, RADICE } from '../lib/config.mjs';
import { apriDati } from '../lib/dati.mjs';
import { giudica, zone } from '../lib/freno.mjs';
import { comeEntrare } from '../cervello/entra-in-claude.mjs';
import { avviaServer } from '../pannello/server.mjs';
import { casaDagliArgomenti } from '../usa-questo-claude.mjs';
import { cartellaTemporanea } from './aiuti.mjs';

const CLAUDE_FINTO = path.join(RADICE, 'prove', 'finti', 'claude-finto.mjs');
const SCRIPT = path.join(RADICE, 'usa-questo-claude.mjs');

/**
 * Una casa inventata: l'assistente installato in «Library/Application Support/Assistente AI Prova», due account di
 * Claude Code (uno nella cartella di Orca, con gli spazi), un `claude` finto nel PATH.
 */
function casaInventata(t, { account = { login: 'si', email: 'anna@studio.example' }, altro = { login: 'si', email: 'anna.lavoro@studio.example' } } = {}) {
  const casa = cartellaTemporanea(t);
  const assistente = path.join(casa, 'Library', 'Application Support', 'Assistente AI Prova');
  fs.mkdirSync(path.join(assistente, 'dati'), { recursive: true });
  const config = { modo: 'vero', installato: true, nome: 'Assistente AI', pannello: { porta: 4986 }, cartellaDati: path.join(assistente, 'dati'), sbk: { tipo: 'nessuno' } };
  fs.writeFileSync(path.join(assistente, 'config.json'), `${JSON.stringify(config, null, 2)}\n`);
  const orca = path.join(casa, 'Library', 'Application Support', 'orca', 'claude profiles', 'abc 123', 'home');
  const lavoro = path.join(casa, '.claude-lavoro');
  for (const [cartella, login] of [[orca, account], [lavoro, altro]]) {
    fs.mkdirSync(cartella, { recursive: true });
    if (login) fs.writeFileSync(path.join(cartella, 'finto-login.json'), JSON.stringify(login));
    // una credenziale inventata: non deve uscire da nessuna parte
    fs.writeFileSync(path.join(cartella, '.credentials.json'), JSON.stringify({ accessToken: 'sk-ant-oat01-FINTO-non-deve-uscire' }));
  }
  const bin = path.join(casa, 'bin finto');
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, 'claude'), `#!/bin/sh\nexec "${process.execPath}" "${CLAUDE_FINTO}" "$@"\n`, { mode: 0o755 });
  const ambiente = (extra = {}) => ({ HOME: casa, PATH: `${bin}:/usr/bin:/bin`, TMPDIR: process.env.TMPDIR ?? '/tmp', ...extra });
  return { casa, assistente, file: path.join(assistente, 'config.json'), orca, lavoro, bin, ambiente };
}

/** Le cartelle degli account com'erano: nomi, misure e date di ogni file (il comando non ci deve scrivere). */
function fotoDi(cartella) {
  const voci = [];
  const giro = (dove) => {
    for (const nome of fs.readdirSync(dove).sort()) {
      const pieno = path.join(dove, nome);
      const info = fs.statSync(pieno);
      voci.push([path.relative(cartella, pieno), info.size, info.mtimeMs]);
      if (info.isDirectory()) giro(pieno);
    }
  };
  giro(cartella);
  return voci;
}

function lancia(c, argomenti, extra = {}) {
  const r = spawnSync(process.execPath, [SCRIPT, ...argomenti], { env: c.ambiente(extra), encoding: 'utf8', timeout: 30000 });
  return { codice: r.status, uscita: r.stdout, errori: r.stderr };
}

test('il login di Claude Code dà anche la mail dell\'account, se Claude Code la dice (solo una forma da indirizzo, corta)', () => {
  const adesso = new Date('2026-12-03T12:00:00Z');
  assert.deepEqual(capisciLogin('{"loggedIn": true, "email": "anna@studio.example"}', adesso), { collegato: true, motivo: 'ok', email: 'anna@studio.example' });
  assert.deepEqual(capisciLogin('{"loggedIn": true, "loginExpiresAt": "2026-11-16T00:00:00Z", "email": "anna@studio.example"}', adesso), { collegato: false, motivo: 'scaduto', email: 'anna@studio.example' });
  for (const strana of ['non è una mail', 'a@b', `${'x'.repeat(300)}@studio.example`, 'anna@studio.example\nseconda riga', 42, null]) {
    assert.deepEqual(capisciLogin(JSON.stringify({ loggedIn: true, email: strana }), adesso), { collegato: true, motivo: 'ok' }, String(strana));
  }
});

test('la frase per l\'altra sessione: sul Mac l\'app con «--usa-questo-claude»; altrove Node e lo script, con la cartella', () => {
  const app = '/Users/anna/Applications/Assistente AI.app';
  assert.equal(testoPerAltraSessione({ node: `${app}/Contents/Helpers/node`, sistema: 'darwin' }),
    `${FRASE_ALTRA_SESSIONE} "${app}/Contents/MacOS/AssistenteAI" --usa-questo-claude`);
  assert.equal(FRASE_ALTRA_SESSIONE, 'Fai in modo che l\'Assistente AI usi il Claude che stiamo usando: lancia');
  assert.equal(testoPerAltraSessione({ node: '/usr/local/bin/node', radice: '/kit', casa: '/Users/anna/Library/Application Support/Assistente AI', sistema: 'darwin' }),
    `${FRASE_ALTRA_SESSIONE} "/usr/local/bin/node" "/kit/usa-questo-claude.mjs" --casa "/Users/anna/Library/Application Support/Assistente AI"`);
  // su Windows l'equivalente, da PowerShell
  assert.equal(testoPerAltraSessione({ node: 'C:\\Programmi\\Assistente AI\\node.exe', radice: 'C:\\Assistente AI\\kit', casa: 'C:\\Users\\anna\\AppData\\Assistente AI', sistema: 'win32' }),
    `${FRASE_ALTRA_SESSIONE} & "C:\\Programmi\\Assistente AI\\node.exe" "${path.join('C:\\Assistente AI\\kit', 'usa-questo-claude.mjs')}" --casa "C:\\Users\\anna\\AppData\\Assistente AI"`);
  // la cartella dell'account: dall'ambiente della sessione; senza, quello di serie
  assert.equal(cartellaDellaSessione({ CLAUDE_CONFIG_DIR: '/Users/anna/Library/Application Support/orca/p 1/home' }), '/Users/anna/Library/Application Support/orca/p 1/home');
  assert.equal(cartellaDellaSessione({ CLAUDE_CONFIG_DIR: '  ' }), null);
  assert.equal(cartellaDellaSessione({}), null);
  assert.equal(nomeCartella('/Users/anna/.claude-lavoro', '/Users/anna'), '~/.claude-lavoro');
  assert.equal(nomeCartella('/Volumes/altro/.claude', '/Users/anna'), '/Volumes/altro/.claude');
  assert.equal(nomeCartella(null), '~/.claude, quello di serie');
  // da riga di comando: --casa, oppure la cartella che mette l'app
  assert.equal(casaDagliArgomenti(['--casa', '/a b/c'], {}), '/a b/c');
  assert.equal(casaDagliArgomenti([], { JARVIS_SBK_CASA: '/x' }), '/x');
  assert.equal(casaDagliArgomenti([], {}), '');
});

test('«--usa-questo-claude»: prende l\'account della sessione (con gli spazi nel percorso), chiede a Claude Code, scrive solo quella voce, risponde in una riga', (t) => {
  const c = casaInventata(t);
  const prima = JSON.parse(fs.readFileSync(c.file, 'utf8'));
  const fotoOrca = fotoDi(c.orca);
  const fotoLavoro = fotoDi(c.lavoro);

  // dalla sessione di Orca (CLAUDE_CONFIG_DIR con gli spazi), con la cartella dell'assistente come la mette l'app
  let r = lancia(c, [], { JARVIS_SBK_CASA: c.assistente, CLAUDE_CONFIG_DIR: c.orca, CLAUDECODE: '1' });
  assert.equal(r.codice, 0, r.uscita + r.errori);
  assert.equal(r.uscita, 'Fatto: l\'Assistente AI ora usa il Claude Code di anna@studio.example (~/Library/Application Support/orca/claude profiles/abc 123/home). Se è acceso se ne accorge da solo in pochi secondi.\n');
  let dopo = JSON.parse(fs.readFileSync(c.file, 'utf8'));
  assert.deepEqual(dopo, { ...prima, cervello: { ambiente: { CLAUDE_CONFIG_DIR: c.orca } } }, 'solo quella voce');
  assert.equal(accountNellaConfigurazione(c.file), c.orca);
  // la configurazione scritta è valida per l'assistente
  assert.equal(normalizzaConfig(dopo, RADICE).cervello.ambiente.CLAUDE_CONFIG_DIR, c.orca);

  // di nuovo lo stesso: lo dice e non riscrive
  const mtime = fs.statSync(c.file).mtimeMs;
  r = lancia(c, ['--usa-questo-claude', '--casa', c.assistente], { CLAUDE_CONFIG_DIR: c.orca });
  assert.equal(r.uscita, 'Fatto: l\'Assistente AI usava già questo Claude Code, anna@studio.example (~/Library/Application Support/orca/claude profiles/abc 123/home).\n');
  assert.equal(fs.statSync(c.file).mtimeMs, mtime);

  // da un'altra sessione con un altro account
  r = lancia(c, ['--casa', c.assistente], { CLAUDE_CONFIG_DIR: c.lavoro });
  assert.match(r.uscita, /^Fatto: l'Assistente AI ora usa il Claude Code di anna\.lavoro@studio\.example \(~\/\.claude-lavoro\)\./);
  assert.equal(accountNellaConfigurazione(c.file), c.lavoro);

  // senza CLAUDE_CONFIG_DIR: l'account di serie, la voce si toglie (le altre voci di «cervello.ambiente» restano)
  dopo = JSON.parse(fs.readFileSync(c.file, 'utf8'));
  dopo.cervello.ambiente.MIA_VARIABILE = 'resta';
  fs.writeFileSync(c.file, JSON.stringify(dopo));
  r = lancia(c, ['--casa', c.assistente], { FINTO_CLAUDE_EMAIL: 'anna@casa.example' });
  assert.equal(r.uscita, 'Fatto: l\'Assistente AI ora usa il Claude Code di anna@casa.example (~/.claude, quello di serie). Se è acceso se ne accorge da solo in pochi secondi.\n');
  assert.deepEqual(JSON.parse(fs.readFileSync(c.file, 'utf8')).cervello.ambiente, { MIA_VARIABILE: 'resta' });
  assert.equal(accountNellaConfigurazione(c.file), null);

  // le cartelle degli account non si toccano, e nessuna credenziale esce
  assert.deepEqual(fotoDi(c.orca), fotoOrca);
  assert.deepEqual(fotoDi(c.lavoro), fotoLavoro);
  assert.ok(!fs.readFileSync(c.file, 'utf8').includes('sk-ant'));
});

test('«--usa-questo-claude» non fatto: non entrato, login scaduto, cartella che non c\'è, niente assistente, dal cervello, opzione sconosciuta', (t) => {
  const c = casaInventata(t, { account: { login: 'no' }, altro: { login: 'scaduto', email: 'anna@studio.example' } });
  const prima = fs.readFileSync(c.file, 'utf8');
  let r = lancia(c, ['--casa', c.assistente], { CLAUDE_CONFIG_DIR: c.orca });
  assert.equal(r.codice, 1);
  assert.equal(r.uscita, 'Non fatto: con questo account di Claude Code (~/Library/Application Support/orca/claude profiles/abc 123/home) non sei ancora entrato: entra con /login, poi rilancia.\n');
  r = lancia(c, ['--casa', c.assistente], { CLAUDE_CONFIG_DIR: c.lavoro });
  assert.equal(r.uscita, 'Non fatto: il login di questo account di Claude Code (~/.claude-lavoro) è scaduto: entra di nuovo con /login, poi rilancia.\n');
  r = lancia(c, ['--casa', c.assistente], { CLAUDE_CONFIG_DIR: path.join(c.casa, 'non-c-è') });
  assert.match(r.uscita, /^Non fatto: la cartella dell'account di questa sessione \(~\/non-c-è\) non c'è\.\n$/);
  // il cervello dell'assistente non lo può lanciare (ha il suo segno nell'ambiente)
  for (const segno of [{ JARVIS_SBK_SESSIONE: '1' }, { JARVIS_SBK_CONFIG: c.file }]) {
    r = lancia(c, ['--casa', c.assistente], { CLAUDE_CONFIG_DIR: c.orca, ...segno });
    assert.match(r.uscita, /^Non fatto: l'account di Claude Code dell'assistente non lo cambia il suo cervello\./);
  }
  // niente assistente installato in quella cartella, o nessuna cartella
  r = lancia(c, ['--casa', path.join(c.casa, 'vuota')], { CLAUDE_CONFIG_DIR: c.orca });
  assert.match(r.uscita, /^Non fatto: non trovo l'Assistente AI installato in ~\/vuota\.\n$/);
  r = lancia(c, [], { CLAUDE_CONFIG_DIR: c.orca });
  assert.match(r.uscita, /^Non fatto: non so dov'è l'Assistente AI/);
  r = lancia(c, ['--boh'], {});
  assert.equal(r.codice, 2);
  // Claude Code che non c'è
  r = spawnSync(process.execPath, [SCRIPT, '--casa', c.assistente], { env: { HOME: c.casa, PATH: '/usr/bin:/bin', CLAUDE_CONFIG_DIR: c.lavoro }, encoding: 'utf8' });
  assert.equal(r.stdout, 'Non fatto: non trovo Claude Code su questo computer.\n');
  assert.equal(fs.readFileSync(c.file, 'utf8'), prima, 'la configurazione non è cambiata');
  for (const u of [r.stdout]) assert.ok(!u.includes('sk-ant'));
});

test('«--usa-questo-claude» con una configurazione che non è dell\'installato, o rotta: non la tocca', async (t) => {
  const c = casaInventata(t);
  fs.writeFileSync(c.file, JSON.stringify({ modo: 'vero', cartellaDati: 'dati' }));
  assert.match((await usaQuestoClaude({ casa: c.assistente, ambiente: c.ambiente({ CLAUDE_CONFIG_DIR: c.orca }), casaUtente: c.casa })).frase, /^Non fatto: in ~\/Library\/Application Support\/Assistente AI Prova non c'è un Assistente AI installato\.$/);
  fs.writeFileSync(c.file, '{rotto');
  assert.equal((await usaQuestoClaude({ casa: c.assistente, ambiente: c.ambiente({ CLAUDE_CONFIG_DIR: c.orca }), casaUtente: c.casa })).frase, 'Non fatto: la configurazione dell\'Assistente AI non si legge.');
  assert.equal(fs.readFileSync(c.file, 'utf8'), '{rotto');
  // Claude Code che non risponde: non scrive
  fs.writeFileSync(c.file, JSON.stringify({ modo: 'vero', installato: true, pannello: { porta: 4986 }, cartellaDati: path.join(c.assistente, 'dati'), sbk: { tipo: 'nessuno' } }));
  const muto = (programma, argomenti, opzioni, fatto) => { setImmediate(() => fatto(null, 'boh', '')); return { pid: 0 }; };
  const r = await usaQuestoClaude({ casa: c.assistente, ambiente: c.ambiente({ CLAUDE_CONFIG_DIR: c.orca }), esegui: muto, casaUtente: c.casa });
  assert.equal(r.frase, 'Non fatto: Claude Code non ha risposto alla domanda sul login: riprova fra un momento.');
  assert.equal(accountNellaConfigurazione(c.file), null);
});

test('il cervello non può cambiare l\'account: il freno nega il comando, lo script e «Entra», in qualunque forma', (t) => {
  const cartella = cartellaTemporanea(t);
  const config = normalizzaConfig({ modo: 'vero', installato: true, pannello: { porta: 0 }, cartellaDati: path.join(cartella, 'dati'), sbk: { tipo: 'nessuno' }, protetti: { cartelle: [], porte: [] } }, cartella);
  const comandi = [
    '"/Users/anna/Applications/Assistente AI.app/Contents/MacOS/AssistenteAI" --usa-questo-claude',
    'cd .. && node usa-questo-claude.mjs --casa "/Users/anna/Library/Application Support/Assistente AI"',
    'node ../usa_questo_claude.mjs',
    'node -e "import(\'../lib/account-claude.mjs\')"',
    'node ../cervello/entra-in-claude.mjs',
    'X=--usa-questo-CLAUDE; "$APP" $X',
  ];
  for (const command of comandi) {
    const g = giudica({ strumento: 'Bash', ingresso: { command }, cartella: path.join(config.radice, 'cervello') }, zone(config));
    assert.equal(g.esito, 'nega', command);
    assert.match(g.motivo, /L'account di Claude Code dell'assistente lo sceglie la persona/, command);
  }
});

// ───────────────────────────── il pannello: senza riavvio, «Entra adesso», «Ho fatto, ricontrolla» ─────────────────────────────

async function pannello(t, c, { claudeCode = null } = {}) {
  const grezzo = JSON.parse(fs.readFileSync(c.file, 'utf8'));
  const config = normalizzaConfig({ ...grezzo, pannello: { porta: 0 }, protetti: { cartelle: [], porte: [] }, cervello: { ...(grezzo.cervello ?? {}), comando: [process.execPath, CLAUDE_FINTO] } }, c.assistente);
  const dati = apriDati(config.cartellaDati);
  const aperte = [];
  const server = await avviaServer({
    config, dati, sbk: null, giro: null, info: () => ({}),
    collegamento: {
      apriTerminale: async (cosa) => { aperte.push(cosa); return { comando: 'x' }; },
      ...(claudeCode ? { claudeCode } : {}), fileConfig: c.file, rileggiAccountMs: 0,
    },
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
  return { config, aperte, chiedi };
}

const aspetta = (ms) => new Promise((ok) => setTimeout(ok, ms));

test('senza riavvio: il pannello acceso rilegge solo l\'account quando il file cambia, e chiede di nuovo a Claude Code', async (t) => {
  const c = casaInventata(t);
  const visti = [];
  const p = await pannello(t, c, { claudeCode: (config) => { visti.push(config.cervello.ambiente.CLAUDE_CONFIG_DIR ?? null); return { trovato: true, collegato: true }; } });
  let tutto = (await p.chiedi('/api/tutto')).json;
  // nell'installato anche l'elenco degli account da scegliere (qui vuoto: Claude Code è finto) e il cambio da solo, spento
  assert.deepEqual(tutto.claudeCode.account, { cartella: '~/.claude, quello di serie', diSerie: true, elenco: [], automatico: false });
  // fuori dall'app per Mac: Node e lo script, con la cartella dell'assistente
  assert.ok(tutto.claudeCode.altraSessione.endsWith(`usa-questo-claude.mjs" --casa "${c.assistente}"`), tutto.claudeCode.altraSessione);
  // un'altra sessione lancia il comando: il file cambia (e con lui un'altra voce, che il pannello acceso NON prende)
  const r = await usaQuestoClaude({ casa: c.assistente, ambiente: c.ambiente({ CLAUDE_CONFIG_DIR: c.orca }), casaUtente: c.casa });
  assert.equal(r.ok, true, r.frase);
  const scritto = JSON.parse(fs.readFileSync(c.file, 'utf8'));
  fs.writeFileSync(c.file, JSON.stringify({ ...scritto, nome: 'Un altro nome' }));
  tutto = (await p.chiedi('/api/tutto')).json;
  assert.equal(p.config.cervello.ambiente.CLAUDE_CONFIG_DIR, c.orca);
  assert.equal(visti.at(-1), c.orca, 'Claude Code richiesto con l\'account nuovo');
  assert.equal(tutto.claudeCode.account.diSerie, false);
  assert.equal(tutto.claudeCode.account.cartella, c.orca, 'la casa del pannello non è quella inventata: il percorso intero');
  assert.notEqual(p.config.nome, 'Un altro nome', 'le altre voci restano quelle dell\'avvio');
  // tolta: torna quello di serie
  const senza = JSON.parse(fs.readFileSync(c.file, 'utf8'));
  delete senza.cervello.ambiente.CLAUDE_CONFIG_DIR;
  fs.writeFileSync(c.file, JSON.stringify(senza, null, 1));
  tutto = (await p.chiedi('/api/tutto')).json;
  assert.equal(p.config.cervello.ambiente.CLAUDE_CONFIG_DIR, undefined);
  assert.equal(tutto.claudeCode.account.diSerie, true);
  // un file rotto non cambia niente
  fs.writeFileSync(c.file, '{rotto');
  await p.chiedi('/api/tutto');
  assert.equal(p.config.cervello.ambiente.CLAUDE_CONFIG_DIR, undefined);
});

test('senza riavvio, dal vero: con il claude finto la mail nuova arriva alla pagina da sola, in pochi secondi', async (t) => {
  const c = casaInventata(t);
  const p = await pannello(t, c);
  const mail = async () => (await p.chiedi('/api/tutto')).json.claudeCode.email ?? null;
  // la prima risposta di Claude Code arriva in sottofondo
  let finoA = Date.now() + 8000;
  // senza account (quello di serie) il claude finto non ha una mail: aspetta che risponda «collegato»
  while (Date.now() < finoA && (await p.chiedi('/api/tutto')).json.claudeCode.collegato !== true) await aspetta(100);
  assert.equal(await mail(), null);
  const r = await usaQuestoClaude({ casa: c.assistente, ambiente: c.ambiente({ CLAUDE_CONFIG_DIR: c.orca }), casaUtente: c.casa });
  assert.equal(r.ok, true, r.frase);
  finoA = Date.now() + 8000;
  let vista = null;
  while (Date.now() < finoA && (vista = await mail()) !== 'anna@studio.example') await aspetta(100);
  assert.equal(vista, 'anna@studio.example');
});

test('«Entra adesso» apre Claude Code nel Terminale con l\'account del cervello; «Ho fatto, ricontrolla» dice il caso vero', async (t) => {
  const c = casaInventata(t);
  const stato = { claude: { trovato: false, collegato: false } };
  const p = await pannello(t, c, { claudeCode: () => stato.claude });
  let r = await p.chiedi('/api/cervello', { azione: 'ricontrolla' });
  assert.deepEqual([r.codice, r.json.messaggio, r.json.trovato], [200, 'Claude Code ancora non c\'è su questo computer.', false]);
  r = await p.chiedi('/api/cervello', { azione: 'entra' });
  assert.deepEqual([r.codice, /prima installalo/.test(r.json.errore)], [409, true]);
  stato.claude = { trovato: true, collegato: false, motivo: 'mai' };
  r = await p.chiedi('/api/cervello', { azione: 'ricontrolla' });
  assert.deepEqual([r.json.messaggio, r.json.trovato], ['Claude Code c\'è, ma non sei ancora entrato con il tuo account.', true], 'trovato: la pagina non ripete la frase');
  stato.claude = { trovato: true, collegato: false, motivo: 'scaduto' };
  assert.equal((await p.chiedi('/api/cervello', { azione: 'ricontrolla' })).json.messaggio, 'Claude Code c\'è, ma il login è scaduto.');
  r = await p.chiedi('/api/cervello', { azione: 'entra' });
  assert.equal(r.codice, 200);
  assert.match(r.json.messaggio, /con Claude Code: entra con il tuo account\. Questa pagina se ne accorge da sola\./);
  assert.equal(p.aperte.length, 1);
  assert.deepEqual(p.aperte[0].comando, [process.execPath, path.join('cervello', 'entra-in-claude.mjs')]);
  assert.equal(p.aperte[0].cartella, RADICE);
  assert.equal(p.aperte[0].ambiente.JARVIS_SBK_CONFIG, c.file);
  stato.claude = { trovato: true, collegato: true };
  assert.equal((await p.chiedi('/api/cervello', { azione: 'ricontrolla' })).json.messaggio, 'Claude Code c\'è, e sei entrato.');
  assert.equal((await p.chiedi('/api/cervello', { azione: 'entra' })).json.messaggio, 'Sei già entrato: puoi accendere il cervello.');
  assert.equal(p.aperte.length, 1, 'entrato: niente Terminale');
  assert.equal((await p.chiedi('/api/cervello', { azione: 'boh' })).codice, 400);
});

test('«Entra adesso»: Claude Code con lo stesso account e lo stesso ambiente del cervello (anche con gli spazi), senza le variabili di chi lo apre', (t) => {
  const c = casaInventata(t);
  const config = normalizzaConfig({ ...JSON.parse(fs.readFileSync(c.file, 'utf8')), cervello: { ambiente: { CLAUDE_CONFIG_DIR: c.orca } } }, c.assistente);
  const { programma, primi, ambiente } = comeEntrare(config, c.file, c.ambiente({ CLAUDECODE: '1', CLAUDE_CONFIG_DIR: c.lavoro, ORCA_SESSIONE: 'x' }));
  assert.equal(programma, path.join(c.bin, 'claude'));
  assert.deepEqual(primi, []);
  assert.equal(ambiente.CLAUDE_CONFIG_DIR, c.orca);
  assert.equal(ambiente.CLAUDECODE, undefined);
  assert.equal(ambiente.ORCA_SESSIONE, undefined);
  assert.equal(ambiente.JARVIS_SBK_CONFIG, c.file);
});
