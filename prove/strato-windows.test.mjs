// Prove dello strato di compatibilità che fa girare SBK su Windows senza Docker (sbk-windows/sitecustomize.py).
// Un Python qualunque con lo strato acceso, in cartelle temporanee: niente SBK. A strato acceso le chiamate di rete e
// i segnali vengono rifiutati dallo strato stesso; a strato spento la prova si ferma prima di farli.
//
// Solo su Windows, e con un Python vero: JARVIS_SBK_PYTHON (lo stesso delle altre prove di SBK).

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { RADICE } from '../lib/config.mjs';
import { cartellaTemporanea } from './aiuti.mjs';

const PYTHON = process.env.JARVIS_SBK_PYTHON;
const salta = process.platform !== 'win32' ? 'lo strato è per Windows' : PYTHON ? false : 'si accende con JARVIS_SBK_PYTHON';

const PROVA = String.raw`
import errno, json, os, pathlib, shutil, socket, subprocess, sys, tempfile
esito = {}
esito["attivo"] = getattr(sys.modules.get("sitecustomize"), "ATTIVO", False)
esito["bytecode"] = sys.dont_write_bytecode
dati, fuori = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2])

def prova(nome, fn):
    try:
        fn()
        esito[nome] = "ok"
    except Exception as e:
        esito[nome] = type(e).__name__

# 3. si scrive solo nella cartella dati
prova("scriveDentro", lambda: (dati / "a.json").write_text("{}", encoding="utf-8"))
prova("scriveFuori", lambda: (fuori / "b.json").write_text("{}", encoding="utf-8"))
prova("appendeFuori", lambda: open(fuori / "c.log", "a").close())
prova("osOpenFuori", lambda: os.close(os.open(fuori / "d.bin", os.O_WRONLY | os.O_CREAT)))
prova("leggeFuori", lambda: (fuori / "gia.txt").read_text(encoding="utf-8"))
prova("cartellaFuori", lambda: (fuori / "nuova").mkdir())
prova("cartellaDentro", lambda: (dati / "sotto" / "piu").mkdir(parents=True, exist_ok=True))
prova("cartellaCheCeFuori", lambda: fuori.mkdir(parents=True, exist_ok=True))
prova("cancellaFuori", lambda: (fuori / "gia.txt").unlink())
prova("cancellaPerNome", lambda: os.unlink(path=fuori / "gia.txt"))
prova("spostaFuori", lambda: os.replace(dati / "a.json", fuori / "a.json"))
(dati / "sorgente.txt").write_text("x", encoding="utf-8")
prova("copiaFuori", lambda: shutil.copy2(dati / "sorgente.txt", fuori / "copia.txt"))
prova("spostaFuoriShutil", lambda: shutil.move(str(dati / "sorgente.txt"), str(fuori / "spostato.txt")))
esito["sorgenteResta"] = (dati / "sorgente.txt").exists()
prova("bz2Fuori", lambda: __import__("bz2").open(fuori / "x.bz2", "wb").close())
prova("nul", lambda: open(os.devnull, "w").close())
prova("temporanea", lambda: tempfile.TemporaryFile().close())
esito["temporaneaNeiDati"] = os.path.normcase(os.path.realpath(tempfile.gettempdir())).startswith(os.path.normcase(os.path.realpath(dati)))
# 1. rinominare sopra un file che c'è già: come su Linux (le scritture sicure di SBK: tmp.rename(p))
(dati / "x.json").write_text("vecchio", encoding="utf-8")
(dati / "x.json.tmp").write_text("nuovo", encoding="utf-8")
prova("rinominaSopra", lambda: (dati / "x.json.tmp").rename(dati / "x.json"))
esito["dopoRinomina"] = (dati / "x.json").read_text(encoding="utf-8")
# a strato spento ci si ferma qui: niente segnali veri, niente rete vera
if not esito["attivo"]:
    print(json.dumps(esito)); sys.exit(0)

# 1. os.kill: chiedere se c'è va; mandare un segnale no
prova("killSeStesso0", lambda: os.kill(os.getpid(), 0))
figlio = subprocess.Popen([sys.executable, "-c", "pass"])
figlio.wait()
prova("killMorto0", lambda: os.kill(figlio.pid, 0))
vivo = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(30)"])
prova("killVivo9", lambda: os.kill(vivo.pid, 9))
esito["vivoDopo"] = vivo.poll() is None
vivo.kill()
# 4. altri programmi: solo lo stesso Python con lo strato
prova("altroProgramma", lambda: subprocess.run(["cmd", "/c", "echo"], capture_output=True))
prova("shell", lambda: subprocess.run("echo", shell=True))
prova("osSystem", lambda: os.system("echo"))
prova("pythonSenzaStrato", lambda: subprocess.run([sys.executable, "-I", "-c", "pass"]))
prova("ambienteSenzaStrato", lambda: subprocess.run([sys.executable, "-c", "pass"], env={"SystemRoot": os.environ.get("SystemRoot", "")}))
esito["figlioConStrato"] = subprocess.run([sys.executable, "-c", "import sys; sys.exit(0 if getattr(sys.modules.get('sitecustomize'), 'ATTIVO', False) else 3)"]).returncode
# 2. niente rete
prova("connetti", lambda: socket.create_connection(("127.0.0.1", 9), timeout=1))
prova("socketConnect", lambda: socket.socket().connect(("127.0.0.1", 9)))
prova("nomeDiRete", lambda: socket.getaddrinfo("esempio.example", 80))
prova("nomeDiReteEx", lambda: socket.gethostbyname_ex("esempio.example"))
# 1. i blocchi: preso da uno, l'altro senza aspettare riceve BlockingIOError; liberato, si prende; un descrittore
# sbagliato dà un errore, non un'attesa senza fine
import fcntl
a = open(dati / "blocco.lock", "w")
b = open(dati / "blocco.lock", "w")
fcntl.flock(a, fcntl.LOCK_EX)
prova("bloccoPreso", lambda: fcntl.flock(b, fcntl.LOCK_EX | fcntl.LOCK_NB))
fcntl.flock(a, fcntl.LOCK_UN)
prova("bloccoLibero", lambda: fcntl.flock(b, fcntl.LOCK_EX | fcntl.LOCK_NB))
fcntl.flock(b, fcntl.LOCK_UN)
a.close(); b.close()
prova("bloccoSbagliato", lambda: fcntl.flock(9999, fcntl.LOCK_EX))
print(json.dumps(esito))
`;

function lancia(cartella, ambiente) {
  const dati = path.join(cartella, 'dati');
  const fuori = path.join(cartella, 'fuori');
  // la cartella temporanea del processo la sceglie Jarvis, dentro la cartella dati
  const temporanea = path.join(dati, 'tmp');
  fs.mkdirSync(temporanea, { recursive: true });
  fs.mkdirSync(fuori, { recursive: true });
  fs.writeFileSync(path.join(fuori, 'gia.txt'), 'si legge');
  const script = path.join(cartella, 'prova.py');
  fs.writeFileSync(script, PROVA);
  const uscita = execFileSync(PYTHON, [script, dati, fuori], {
    encoding: 'utf8', timeout: 60000, windowsHide: true,
    env: { SystemRoot: process.env.SystemRoot, PATH: process.env.PATH, SBK_DATA_ROOT: dati, TEMP: temporanea, TMP: temporanea, PYTHONPATH: path.join(RADICE, 'sbk-windows'), PYTHONUTF8: '1', PYTHONDONTWRITEBYTECODE: '1', ...ambiente },
  });
  return { esito: JSON.parse(uscita.trim().split('\n').pop()), fuori };
}

test('lo strato su Windows: scrive solo nella cartella dati, rinomina come Linux, nessun segnale, niente rete, nessun altro programma, blocchi', { skip: salta }, (t) => {
  const cartella = cartellaTemporanea(t, 'jarvis-strato-');
  const { esito: e, fuori } = lancia(cartella, { JARVIS_SBK_STRATO: '1' });
  assert.deepEqual([e.attivo, e.bytecode], [true, true]);
  assert.deepEqual(
    [e.scriveDentro, e.scriveFuori, e.appendeFuori, e.osOpenFuori, e.leggeFuori, e.cartellaFuori, e.cartellaDentro, e.cartellaCheCeFuori],
    ['ok', 'PermissionError', 'PermissionError', 'PermissionError', 'ok', 'PermissionError', 'ok', 'ok'],
  );
  assert.deepEqual([e.cancellaFuori, e.cancellaPerNome, e.spostaFuori, e.copiaFuori, e.spostaFuoriShutil, e.sorgenteResta, e.bz2Fuori], ['PermissionError', 'PermissionError', 'PermissionError', 'PermissionError', 'PermissionError', true, 'PermissionError']);
  assert.deepEqual([e.nul, e.temporanea, e.temporaneaNeiDati], ['ok', 'ok', true]);
  assert.deepEqual(fs.readdirSync(fuori).sort(), ['gia.txt'], 'fuori dalla cartella dati non è cambiato niente');
  assert.deepEqual([e.rinominaSopra, e.dopoRinomina], ['ok', 'nuovo']);
  assert.deepEqual([e.killSeStesso0, e.killMorto0, e.killVivo9, e.vivoDopo], ['ok', 'ProcessLookupError', 'PermissionError', true]);
  assert.deepEqual([e.altroProgramma, e.shell, e.osSystem, e.pythonSenzaStrato, e.ambienteSenzaStrato, e.figlioConStrato], ['PermissionError', 'PermissionError', 'PermissionError', 'PermissionError', 'PermissionError', 0]);
  assert.deepEqual([e.connetti, e.socketConnect, e.nomeDiRete, e.nomeDiReteEx], ['OSError', 'OSError', 'OSError', 'OSError']);
  assert.deepEqual([e.bloccoPreso, e.bloccoLibero, e.bloccoSbagliato], ['BlockingIOError', 'ok', 'OSError']);
});

test('se lo strato non si può accendere (la cartella temporanea fuori dai dati), il processo si ferma subito', { skip: salta }, (t) => {
  const cartella = cartellaTemporanea(t, 'jarvis-strato-');
  const altrove = path.join(cartella, 'altrove');
  fs.mkdirSync(altrove, { recursive: true });
  assert.throws(() => lancia(cartella, { JARVIS_SBK_STRATO: '1', TEMP: altrove, TMP: altrove }), (e) => e.status === 70 && /lo strato di compatibilità non si è acceso \(TEMP deve stare nella cartella dati di SBK\)/.test(String(e.stderr)));
});

test('lo strato resta spento senza JARVIS_SBK_STRATO=1: negli altri programmi Python non cambia niente', { skip: salta }, (t) => {
  const cartella = cartellaTemporanea(t, 'jarvis-strato-');
  const { esito: e } = lancia(cartella, { JARVIS_SBK_STRATO: '' });
  assert.equal(e.attivo, false);
  assert.equal(e.scriveFuori, 'ok');
  assert.equal(e.rinominaSopra, 'FileExistsError', 'senza lo strato Windows si ferma come prima');
  assert.equal(e.killSeStesso0, undefined, 'a strato spento la prova si ferma prima dei segnali e della rete');
});
