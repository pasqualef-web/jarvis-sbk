// Prove dell'ambiente con cui l'installabile per Mac apre l'app (WV-197, 3/12): aperta dal postinstall, l'app ereditava
// l'ambiente dello script di Installer, con un TMPDIR dentro PKInstallSandbox che il Mac cancella a fine installazione
// (il tunnel del database e le cartelle di lavoro del pannello non partivano più) e le variabili dell'installatore.
// - mac/pacchetto/postinstall e preinstall: eseguiti come li esegue Installer, con quell'ambiente, ma con un `open`
//   finto e un'app finta che scrivono l'ambiente che ricevono;
// - mac/Avviatore.swift, il blocco «l'ambiente di Installer»: compilato da solo.

import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { RADICE } from '../lib/config.mjs';
import { cartellaTemporanea } from './aiuti.mjs';

const eseguiFile = promisify(execFile);
const leggi = (...p) => fs.readFileSync(path.join(RADICE, ...p), 'utf8');
const soloMac = process.platform !== 'darwin' && 'solo sul Mac (getconf DARWIN_USER_TEMP_DIR, dscl, open)';

const NOME = 'Assistente AI';
const ROTTA = '/private/tmp/PKInstallSandbox.provaWV197-inesistente/tmp';
const DELL_INSTALLATORE = /^(SCRIPT_NAME|PACKAGE_PATH|INSTALL_PKG_SESSION_ID|SHARED_INSTALLER_TEMP|COMMAND_LINE_INSTALL|INSTALLER_[A-Z_]*)$/;

/** L'ambiente che Installer dà agli script del pacchetto (come visto dal vero il 3/12), con una casa inventata. */
function ambienteDiInstaller(casa, inPiu = {}) {
  return {
    HOME: casa,
    USER: 'anna-inventata',
    PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
    TMPDIR: ROTTA,
    SCRIPT_NAME: 'postinstall',
    PACKAGE_PATH: `/Volumes/${NOME}/Installa ${NOME}.pkg`,
    INSTALL_PKG_SESSION_ID: 'local.assistente-ai',
    SHARED_INSTALLER_TEMP: '/private/var/folders/xx/C/PKInstallSandboxManager-shared-tmp',
    INSTALLER_TEMP: '/private/tmp/PKInstallSandbox.provaWV197-inesistente',
    ...inPiu,
  };
}

/** Lo script del pacchetto come lo riempie mac/costruisci.sh, con `open` sostituito da quello finto. */
function scriptRiempito(cartella, nome, openFinto) {
  const testo = leggi('mac', 'pacchetto', nome).replaceAll('@NOME@', NOME).replaceAll('/usr/bin/open', openFinto);
  const file = path.join(cartella, nome);
  fs.writeFileSync(file, testo, { mode: 0o755 });
  return file;
}

/** Un programma finto che scrive in `registro` i suoi argomenti e il suo ambiente, in JSON. */
function registratore(file, registro) {
  fs.writeFileSync(file, `#!/bin/sh\n/usr/bin/env > "${registro}.env"\nprintf '%s\\n' "$@" > "${registro}.argomenti"\n`, { mode: 0o755 });
}
function letto(registro) {
  if (!fs.existsSync(`${registro}.env`)) return null;
  const ambiente = Object.fromEntries(fs.readFileSync(`${registro}.env`, 'utf8').split('\n').filter(Boolean).map((r) => [r.slice(0, r.indexOf('=')), r.slice(r.indexOf('=') + 1)]));
  return { ambiente, argomenti: fs.readFileSync(`${registro}.argomenti`, 'utf8').split('\n').filter(Boolean) };
}

function ambienteDiUnDoppioClic(ambiente, casa) {
  const nomi = Object.keys(ambiente).filter((n) => DELL_INSTALLATORE.test(n));
  assert.deepEqual(nomi, [], 'nessuna variabile dell\'installatore');
  assert.notEqual(ambiente.TMPDIR, ROTTA);
  assert.ok(ambiente.TMPDIR && fs.statSync(ambiente.TMPDIR).isDirectory(), `TMPDIR esiste: ${ambiente.TMPDIR}`);
  assert.equal(ambiente.HOME, casa);
  const chi = execFileSync('/usr/bin/id', ['-un'], { encoding: 'utf8' }).trim();
  assert.equal(ambiente.USER, chi);
  assert.equal(ambiente.LOGNAME, chi);
  assert.equal(ambiente.PATH, '/usr/bin:/bin:/usr/sbin:/sbin');
}

test('postinstall: l\'app si apre con l\'ambiente di un doppio clic, non con quello di Installer', { skip: soloMac }, async (t) => {
  const cartella = cartellaTemporanea(t, 'jarvis-sbk-postinstall-');
  const casa = path.join(cartella, 'casa');
  const applicazioni = path.join(casa, 'Applications');
  fs.mkdirSync(applicazioni, { recursive: true });
  const registro = path.join(cartella, 'open');
  registratore(path.join(cartella, 'open-finto'), registro);
  const script = scriptRiempito(cartella, 'postinstall', path.join(cartella, 'open-finto'));

  await eseguiFile('/bin/sh', [script, `/Volumes/${NOME}/Installa ${NOME}.pkg`, applicazioni, '/', '/'], { env: ambienteDiInstaller(casa) });
  const visto = letto(registro);
  assert.ok(visto, 'open è partito');
  assert.deepEqual(visto.argomenti, [path.join(applicazioni, `${NOME}.app`)]);
  ambienteDiUnDoppioClic(visto.ambiente, casa);

  // da terminale (`installer -pkg`, con COMMAND_LINE_INSTALL) non si apre niente, come prima
  fs.rmSync(`${registro}.env`);
  await eseguiFile('/bin/sh', [script, 'x.pkg', applicazioni, '/', '/'], { env: ambienteDiInstaller(casa, { COMMAND_LINE_INSTALL: '1' }) });
  assert.equal(letto(registro), null);
});

test('preinstall: l\'app di prima si ferma con l\'ambiente di un doppio clic', { skip: soloMac }, async (t) => {
  const cartella = cartellaTemporanea(t, 'jarvis-sbk-preinstall-');
  const casa = path.join(cartella, 'casa');
  const applicazioni = path.join(casa, 'Applications');
  const programma = path.join(applicazioni, `${NOME}.app`, 'Contents', 'MacOS');
  fs.mkdirSync(programma, { recursive: true });
  const registro = path.join(cartella, 'app');
  registratore(path.join(programma, 'AssistenteAI'), registro);
  const script = scriptRiempito(cartella, 'preinstall', '/usr/bin/false');

  await eseguiFile('/bin/sh', [script, 'x.pkg', applicazioni, '/', '/'], { env: ambienteDiInstaller(casa, { SCRIPT_NAME: 'preinstall' }) });
  const visto = letto(registro);
  assert.ok(visto, 'l\'app di prima è stata chiamata');
  assert.deepEqual(visto.argomenti, ['--ferma']);
  ambienteDiUnDoppioClic(visto.ambiente, casa);
});

let swiftc = '';
if (process.platform === 'darwin') {
  try {
    swiftc = execFileSync('xcrun', ['--sdk', 'macosx', '--find', 'swiftc'], { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  } catch {
    swiftc = '';
  }
}
const senzaSwift = !swiftc && 'solo su un Mac con il compilatore Swift (xcode-select --install)';

const AVVIATORE = leggi('mac', 'Avviatore.swift');
const INIZIO = AVVIATORE.indexOf('// ───────────────────────────── l\'ambiente di Installer: inizio');
const FINE = AVVIATORE.indexOf('// ───────────────────────────── l\'ambiente di Installer: fine');
const BLOCCO = AVVIATORE.slice(INIZIO, FINE);

test('l\'avviatore: l\'ambiente di Installer non passa né all\'app né al pannello', () => {
  assert.ok(INIZIO > 0 && FINE > INIZIO, 'il blocco c\'è');
  // il pannello (Node) parte dall'ambiente ripulito, e l'app si ripulisce prima di fare qualunque cosa
  assert.match(AVVIATORE, /func lanciaNode\([^)]*\) -> pid_t\? \{\n {2}var ambiente = ambienteSenzaInstallatore\(ProcessInfo\.processInfo\.environment\)/);
  const inizio = AVVIATORE.indexOf('// ───────────────────────────── l\'inizio');
  assert.ok(inizio > 0);
  const primaRiga = AVVIATORE.slice(inizio).split('\n').find((r) => r.trim() && !r.trim().startsWith('//'));
  assert.equal(primaRiga, 'ripulisciAmbienteDellApp()');
});

test('l\'avviatore: il blocco dell\'ambiente si compila da solo e fa quello che dice', { skip: senzaSwift, timeout: 300000 }, async (t) => {
  const cartella = cartellaTemporanea(t, 'jarvis-sbk-ambiente-');
  const esiste = path.join(cartella, 'esiste');
  fs.mkdirSync(esiste);
  const prova = `import Foundation

${BLOCCO}

let rotta = "${ROTTA}"
let installatore = ["HOME": "/Users/anna", "PATH": "/usr/bin:/bin", "LANG": "it_IT.UTF-8", "SCRIPT_NAME": "postinstall",
  "PACKAGE_PATH": "/Volumes/x/y.pkg", "INSTALL_PKG_SESSION_ID": "local.assistente-ai",
  "SHARED_INSTALLER_TEMP": "/private/var/folders/x/C/PKInstallSandboxManager-shared-tmp",
  "INSTALLER_TEMP": "/private/tmp/PKInstallSandbox.x", "COMMAND_LINE_INSTALL": "1"]
func con(_ tmp: String?) -> [String: String] { var a = installatore; if let tmp { a["TMPDIR"] = tmp }; return a }
let casi: [[String: String]] = [
  ambienteSenzaInstallatore(con(rotta)),
  ambienteSenzaInstallatore(con(CommandLine.arguments[1])),
  ambienteSenzaInstallatore(con(nil)),
  ambienteSenzaInstallatore(con(""), temporanea: { CommandLine.arguments[1] }),
  ambienteSenzaInstallatore(con(rotta), temporanea: { nil }),
  ambienteSenzaInstallatore(con(rotta), temporanea: { rotta }),
  ambienteSenzaInstallatore(["PATH": "/usr/bin", "TMPDIR": CommandLine.arguments[1], "INSTALLERX": "resta"]),
]
let dati = try! JSONSerialization.data(withJSONObject: ["casi": casi, "sua": cartellaTemporaneaDellUtente() ?? ""], options: [.sortedKeys])
print(String(data: dati, encoding: .utf8)!)
`;
  const sorgente = path.join(cartella, 'main.swift');
  fs.writeFileSync(sorgente, prova);
  const eseguibile = path.join(cartella, 'prova-ambiente');
  await eseguiFile('xcrun', ['--sdk', 'macosx', 'swiftc', '-o', eseguibile, sorgente], { timeout: 240000 });
  const { stdout } = await eseguiFile(eseguibile, [esiste], { timeout: 30000 });
  const { casi, sua } = JSON.parse(stdout);
  const suaVera = execFileSync('/usr/bin/getconf', ['DARWIN_USER_TEMP_DIR'], { encoding: 'utf8' }).trim();
  assert.equal(sua, suaVera, 'la cartella temporanea della persona è quella che dice il Mac');
  assert.ok(fs.statSync(sua).isDirectory());
  const resto = { HOME: '/Users/anna', PATH: '/usr/bin:/bin', LANG: 'it_IT.UTF-8' };
  // il TMPDIR di Installer che non c'è più: quello della persona, e via le variabili dell'installatore
  assert.deepEqual(casi[0], { ...resto, TMPDIR: suaVera });
  // un TMPDIR che esiste resta com'è
  assert.deepEqual(casi[1], { ...resto, TMPDIR: esiste });
  // senza TMPDIR, o vuoto: quello della persona
  assert.deepEqual(casi[2], { ...resto, TMPDIR: suaVera });
  assert.deepEqual(casi[3], { ...resto, TMPDIR: esiste });
  // se il Mac non la dice, o ne dice una che non c'è: nessun TMPDIR (Node usa /tmp), mai quello rotto
  assert.deepEqual(casi[4], resto);
  assert.deepEqual(casi[5], resto);
  // un ambiente normale non cambia (un nome che solo comincia come INSTALLER, senza il trattino basso, resta)
  assert.deepEqual(casi[6], { PATH: '/usr/bin', TMPDIR: esiste, INSTALLERX: 'resta' });
});
