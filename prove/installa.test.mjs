// Prove dell'installazione per chiunque (lib/installa.mjs, installa.ps1, installa.sh): controlla i programmi senza
// eseguirli e senza installare niente, prepara config.vero.json solo se non c'è, non mette niente all'avvio.

import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { normalizzaConfig, RADICE } from '../lib/config.mjs';
import { configurazioneIniziale, controlli, installa, nomePulito } from '../lib/installa.mjs';
import { trovaProgramma } from '../lib/programmi.mjs';
import { esegui } from '../jarvis.mjs';
import { cartellaTemporanea } from './aiuti.mjs';

const ESEMPIO = JSON.parse(fs.readFileSync(path.join(RADICE, 'config.vero.esempio.json'), 'utf8'));
const tutti = () => '/finto/programma';
const nessuno = () => null;

test('il modulo non può eseguire niente: non importa child_process; cerca i programmi come il cervello', () => {
  const testo = fs.readFileSync(path.join(RADICE, 'lib', 'installa.mjs'), 'utf8');
  assert.doesNotMatch(testo, /child_process|spawn|exec\(|execFile/);
  assert.match(testo, /import \{ trovaProgramma \} from '\.\/programmi\.mjs';/);
});

test('cercare con la ricerca del cervello: su Windows solo gli .exe veri, e Claude Code installato con npm dentro node_modules', (t) => {
  const cartella = cartellaTemporanea(t);
  const npm = path.join(cartella, 'npm');
  const finti = path.join(cartella, 'finti');
  fs.mkdirSync(path.join(npm, 'node_modules', '@anthropic-ai', 'claude-code', 'bin'), { recursive: true });
  fs.mkdirSync(path.join(finti, 'docker'), { recursive: true });
  fs.writeFileSync(path.join(npm, 'claude.cmd'), '@echo non deve partire');
  fs.writeFileSync(path.join(npm, 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe'), '');
  fs.writeFileSync(path.join(finti, 'gh.cmd'), '@echo un cmd da solo non basta');
  const cerca = (nome) => trovaProgramma(nome, { ambiente: { PATH: `${finti};${npm}` }, piattaforma: 'win32' });
  const c = controlli({ versioneNode: 'v22.0.0', cerca, sistema: 'win32' });
  assert.deepEqual(c.map((x) => [x.chiave, x.ok]), [['node', true], ['claude', true], ['gh', false], ['docker', false], ['uv', false]],
    'un .cmd senza l\'eseguibile e una cartella che si chiama «docker» non contano');
});

test('i controlli: Node 22 o più; Claude Code obbligatorio; gh, Docker e uv facoltativi; come installarli, per sistema', () => {
  const ok = controlli({ versioneNode: 'v22.1.0', cerca: tutti, sistema: 'win32' });
  assert.deepEqual(ok.map((c) => [c.chiave, c.ok, c.obbligatorio, c.comeFare]), [
    ['node', true, true, null], ['claude', true, true, null], ['gh', true, false, null], ['docker', true, false, null], ['uv', true, false, null],
  ]);
  const comeFare = (sistema) => Object.fromEntries(controlli({ versioneNode: 'v20.0.0', cerca: nessuno, sistema }).map((c) => [c.chiave, c.comeFare]));
  assert.deepEqual(comeFare('win32'), {
    node: 'winget install OpenJS.NodeJS.LTS', claude: 'installa Claude Code dalla sua guida per il tuo sistema, poi fai il login con il tuo account',
    gh: 'winget install GitHub.cli', docker: 'installa Docker Desktop dalla sua guida per il tuo sistema', uv: 'winget install astral-sh.uv',
  });
  assert.deepEqual([comeFare('darwin').node, comeFare('darwin').gh, comeFare('darwin').uv], ['brew install node', 'brew install gh', 'brew install uv']);
  // su Linux niente comandi di Windows o di Mac: la guida
  assert.ok(Object.values(comeFare('linux')).every((x) => /dalla sua guida/.test(x) && !/winget|brew/.test(x)), JSON.stringify(comeFare('linux')));
  assert.equal(controlli({ versioneNode: 'boh', cerca: tutti })[0].ok, false);
});

test('il nome e la configurazione di partenza: l\'esempio della modalità vero con il nome della persona', () => {
  assert.equal(nomePulito('  Ada   Nuova '), 'Ada Nuova');
  for (const nome of ['', '   ', 'x'.repeat(41), 'Ada <b>', 'Ada "x"', null, '--crea', '-x', 'Ada\u001b[31m', 'Ada\u202eavoN', 'Ada\u200bNuova', 'Ada\u0000']) {
    assert.throws(() => nomePulito(nome), /--nome "Nome Cognome"/, JSON.stringify(nome));
  }
  const c = configurazioneIniziale(ESEMPIO, { nome: 'Ada Nuova' });
  assert.deepEqual([c.modo, c.persona, c.sbk.tipo], ['vero', 'Ada Nuova', 'nessuno']);
  assert.equal(normalizzaConfig(c, RADICE).persona, 'Ada Nuova', 'si carica com\'è');
  assert.throws(() => configurazioneIniziale({ modo: 'esempio' }, { nome: 'Ada' }), /non è nella forma attesa/);
});

test('installa: dice cosa c\'è e cosa manca; con --crea prepara config.vero.json, ma mai sopra qualcosa che c\'è già', (t) => {
  const radice = cartellaTemporanea(t);
  // l'esempio anche con il BOM
  fs.writeFileSync(path.join(radice, 'config.vero.esempio.json'), `\uFEFF${JSON.stringify(ESEMPIO)}`);
  const fileVero = path.join(radice, 'config.vero.json');
  // a secco: niente si scrive
  const secco = installa({ radice, versioneNode: 'v22.0.0', cerca: (n) => (n === 'claude' ? null : '/x'), sistema: 'win32' });
  assert.deepEqual(fs.readdirSync(radice), ['config.vero.esempio.json']);
  assert.deepEqual([secco.creata, secco.manca], [false, ['Claude Code']]);
  const testo = secco.righe.join('\n');
  assert.match(testo, /^Controlli per Jarvis SBK su questo computer \(non installo niente: i comandi li lanci tu, se vuoi\):\n- ok · Node: 22\.0\.0 \(serve almeno la 22\)\n- MANCA · Claude Code: non trovato \(serve per il cervello: legge le fonti e prepara brief e bozze\)\. Per installarlo: installa Claude Code dalla sua guida/);
  assert.match(testo, /config\.vero\.json non c'è\. Con «node jarvis\.mjs installa --nome "Nome Cognome" --crea» la preparo/);
  assert.match(testo, /- prima installa Claude Code;\n/);
  assert.match(testo, /Niente parte all'avvio del computer, se non lo chiedi tu\.$/);
  // con --crea: si prepara, con il nome
  assert.equal(installa({ radice, crea: true, nome: 'Ada Nuova', versioneNode: 'v22.0.0', cerca: tutti }).creata, true);
  assert.equal(JSON.parse(fs.readFileSync(fileVero, 'utf8')).persona, 'Ada Nuova');
  // di nuovo, anche con --crea e un altro nome: non si tocca; nemmeno se al suo posto c'è una cartella
  fs.writeFileSync(fileVero, '{ "mia": true }');
  const ancora = installa({ radice, crea: true, nome: 'Altro Nome', versioneNode: 'v22.0.0', cerca: tutti });
  assert.equal(ancora.creata, false);
  assert.match(ancora.righe.join('\n'), /config\.vero\.json c'è già\. Non la tocco\./);
  assert.equal(fs.readFileSync(fileVero, 'utf8'), '{ "mia": true }');
  fs.rmSync(fileVero);
  fs.mkdirSync(fileVero);
  assert.equal(installa({ radice, crea: true, nome: 'Ada', versioneNode: 'v22.0.0', cerca: tutti }).creata, false);
  fs.rmdirSync(fileVero);
  // senza l'esempio non si inventa niente
  fs.rmSync(path.join(radice, 'config.vero.esempio.json'));
  assert.throws(() => installa({ radice, crea: true, nome: 'Ada', versioneNode: 'v22.0.0', cerca: tutti }), /Non riesco a leggere config\.vero\.esempio\.json/);
  assert.equal(fs.existsSync(fileVero), false);
});

test('il comando «installa»: dalla persona, non dal cervello; il nome si controlla; il solo controllo non crea niente', async (t) => {
  const radice = cartellaTemporanea(t);
  fs.copyFileSync(path.join(RADICE, 'config.vero.esempio.json'), path.join(radice, 'config.vero.esempio.json'));
  const config = normalizzaConfig({ cartellaDati: 'dati' }, radice);
  const comando = (argomenti, ambiente = {}) => esegui(argomenti, { config, ambiente });
  await assert.rejects(() => comando(['installa'], { JARVIS_SBK_CONFIG: 'x' }), (e) => e.codice === 3 && /non il cervello/.test(e.message));
  await assert.rejects(() => comando(['installa', '--crea']), (e) => e.codice === 2 && /serve il nome/.test(e.message));
  await assert.rejects(() => comando(['installa', '--nome', '--crea']), (e) => e.codice === 2 && /--nome "Nome Cognome"/.test(e.message), '«--crea» non è un nome');
  await assert.rejects(() => comando(['installa', 'subito']), (e) => e.codice === 2 && /Non so cosa vuol dire «subito»/.test(e.message));
  assert.match(await comando(['installa']), /^Controlli per Jarvis SBK su questo computer/);
  assert.deepEqual(fs.readdirSync(radice), ['config.vero.esempio.json'], 'nemmeno la cartella dei dati');
  assert.match(await comando(['installa', '--nome', 'Ada Nuova', '--crea']), /config\.vero\.json preparata da config\.vero\.esempio\.json, a nome di «Ada Nuova»/);
  assert.equal(JSON.parse(fs.readFileSync(path.join(radice, 'config.vero.json'), 'utf8')).persona, 'Ada Nuova');
});

/**
 * Una cartella con lo script vero e un jarvis.mjs finto, che scrive solo gli argomenti ricevuti; e una cartella con un
 * «node» finto che dice di essere la 18.
 */
function cartellaScript(t, nome) {
  const cartella = cartellaTemporanea(t);
  fs.copyFileSync(path.join(RADICE, nome), path.join(cartella, nome));
  fs.writeFileSync(path.join(cartella, 'jarvis.mjs'), 'console.log("argomenti: " + JSON.stringify(process.argv.slice(2)));\n');
  const vecchio = path.join(cartella, 'node-vecchio');
  fs.mkdirSync(vecchio);
  fs.writeFileSync(path.join(vecchio, 'node.cmd'), '@echo 18\r\n');
  fs.writeFileSync(path.join(vecchio, 'node'), '#!/bin/sh\necho 18\n', { mode: 0o755 });
  return { cartella, vecchio };
}
const conNode = (PATH) => `${path.dirname(process.execPath)}${path.delimiter}${PATH}`;
// la console scrive le lettere accentate nella sua codifica: dove c'è un accento si accetta qualunque carattere
const senzaAccenti = (testo) => new RegExp(testo.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/[èù]/g, '.{1,2}'));

test('installa.ps1: con Node 22 passa la parola a Jarvis con gli argomenti; senza Node, o con uno vecchio, dice come fare', { skip: process.platform !== 'win32' && 'solo su Windows' }, (t) => {
  const testo = fs.readFileSync(path.join(RADICE, 'installa.ps1'), 'utf8');
  assert.ok(testo.startsWith('\uFEFF'), 'i .ps1 si salvano con il BOM');
  assert.doesNotMatch(testo, /Register-ScheduledTask|schtasks|Startup|CurrentVersion\\Run|Start-Process|Invoke-WebRequest|winget install(?! OpenJS)/i, 'niente all\'avvio, niente scaricato, niente installato da solo');
  const { cartella, vecchio } = cartellaScript(t, 'installa.ps1');
  const sistema32 = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32');
  const powershell = path.join(sistema32, 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const lancia = (PATH) => spawnSync(powershell, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(cartella, 'installa.ps1'), '--nome', 'Ada Nuova', '--crea'],
    { encoding: 'utf8', windowsHide: true, env: { ...process.env, PATH } });
  const buono = lancia(conNode(sistema32));
  assert.equal(buono.status, 0, buono.stderr);
  assert.equal(buono.stdout.trim(), 'argomenti: ["installa","--nome","Ada Nuova","--crea"]');
  const senza = lancia(sistema32);
  assert.equal(senza.status, 1);
  assert.match(senza.stdout, senzaAccenti('Node non c\'è. Installalo (serve la 22 o più): winget install OpenJS.NodeJS.LTS'));
  const vecchia = lancia(`${vecchio};${sistema32}`);
  assert.equal(vecchia.status, 1);
  assert.match(vecchia.stdout, senzaAccenti('Node è troppo vecchio: serve la 22 o più.'));
});

/** La shell sh: nel PATH, oppure quella di Git, accanto a git. */
function trovaSh() {
  const nelPath = trovaProgramma('sh');
  if (nelPath) return nelPath;
  const git = trovaProgramma('git');
  if (!git) return null;
  for (const candidato of [path.join(path.dirname(git), '..', 'bin', 'sh.exe'), path.join(path.dirname(git), '..', 'usr', 'bin', 'sh.exe'), path.join(path.dirname(git), 'sh.exe')]) {
    if (fs.existsSync(candidato)) return candidato;
  }
  return null;
}

test('installa.sh: lo stesso con sh (qui la shell di Git; su Mac non è provato)', (t) => {
  const sh = trovaSh();
  if (!sh) return t.skip('sh non c\'è su questo computer, nemmeno quella di Git');
  const testo = fs.readFileSync(path.join(RADICE, 'installa.sh'), 'utf8').replace(/\r\n/g, '\n');
  assert.ok(testo.startsWith('#!/bin/sh\n'));
  assert.doesNotMatch(testo, /launchctl|LaunchAgents|crontab|curl|wget|brew install(?! node)/, 'niente all\'avvio, niente scaricato, niente installato da solo');
  const { cartella, vecchio } = cartellaScript(t, 'installa.sh');
  const script = path.join(cartella, 'installa.sh').replace(/\\/g, '/');
  // la shell di Git vuole i suoi programmi (dirname, …) nel PATH: si tiene il suo, si cambia solo dove sta node. Sul Mac
  // sh sta in /bin e dirname in /usr/bin: ci vanno tutte e due
  const suo = process.platform === 'win32' ? path.dirname(sh) : [...new Set([path.dirname(sh), path.dirname(trovaProgramma('dirname') ?? sh)])].join(path.delimiter);
  const lancia = (PATH, argomenti = []) => spawnSync(sh, [script, ...argomenti], { encoding: 'utf8', windowsHide: true, env: { ...process.env, PATH } });
  const buono = lancia(conNode(suo), ['--nome', 'Ada Nuova']);
  assert.equal(buono.status, 0, buono.stderr);
  assert.equal(buono.stdout.trim(), 'argomenti: ["installa","--nome","Ada Nuova"]');
  const senza = lancia(suo);
  assert.equal(senza.status, 1);
  assert.match(senza.stdout, /Node non c'è\. Installalo \(serve la 22 o più\): brew install node/);
  const vecchia = lancia(`${vecchio}${path.delimiter}${suo}`);
  assert.equal(vecchia.status, 1, vecchia.stderr);
  assert.match(vecchia.stdout, /Node è troppo vecchio: serve la 22 o più\./);
});
