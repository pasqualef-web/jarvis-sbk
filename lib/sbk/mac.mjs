// SBK sul Mac, senza Docker: la preparazione dei dati (lo stesso `sbk-contenitore/prepara.py`, con gli stessi stadi
// gratuiti) e le letture (`lookup`, `tasks`, `decay`) girano con il Python dell'app, dentro il recinto del Mac
// (`sbk-mac/recinto.sb`, con `sandbox-exec`, che c'è in ogni Mac).
//
// Si sceglie in configurazione con `sbk.contenitore.motore: "mac"` e `sbk.contenitore.python` (il Python che ha i
// pacchetti di SBK); nell'assistente installato lo sceglie da solo `lib/sbk/incluso.mjs`, con il Python e il codice di
// SBK che stanno dentro l'app.
//
// Le garanzie del container restano, e le fa rispettare il sistema (non Python, quindi valgono anche per le librerie
// scritte in C e per ogni processo figlio):
// - niente rete, nemmeno verso questo computer; niente servizi del sistema che potrebbero uscire in rete al suo posto;
// - si scrive solo nella cartella dati di SBK: la casa e la cartella temporanea dei processi stanno lì dentro;
// - si lancia solo il Python dell'app: niente shell, niente altri programmi;
// - l'ambiente è chiuso come quello del container: solo le variabili scelte qui, niente chiavi, niente consensi a
//   spendere, niente variabili di SBK ereditate.
// `prepara.py` controlla da sé, prima di lanciare qualunque cosa, che il recinto ci sia davvero (prova la rete e una
// scrittura fuori, e devono essere rifiutate): senza recinto non parte niente.

import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { cartellaIngresso } from './ingresso.mjs';

// la cartella del progetto, calcolata qui e non presa da lib/config.mjs: la configurazione usa questo file
// (lib/sbk/incluso.mjs) e i due non devono aspettarsi a vicenda
const RADICE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/** Il programma del Mac che chiude un processo nel recinto, e il recinto. */
export const SANDBOX = '/usr/bin/sandbox-exec';
export const RECINTO = path.join(RADICE, 'sbk-mac', 'recinto.sb');
const SCRIPT = path.join(RADICE, 'sbk-contenitore', 'prepara.py');
const TEMPO_MASSIMO_MS = 45 * 60 * 1000;

/** Le cartelle di Jarvis dentro la cartella dati di SBK: la casa e la cartella temporanea dei suoi processi. */
export function cartelleDiLavoro(cartellaDati) {
  const base = path.join(cartellaDati, 'jarvis');
  return { casa: path.join(base, 'casa'), temporanea: path.join(base, 'tmp') };
}

/**
 * La cartella del Python: quella che contiene `bin/` (il recinto lascia lanciare solo quello che sta lì sotto).
 * @param {string} python il percorso intero del programma Python
 */
export function cartellaDelPython(python) {
  const bin = path.dirname(python);
  return path.basename(bin) === 'bin' ? path.dirname(bin) : bin;
}

/** Il percorso vero (senza collegamenti, `/tmp` → `/private/tmp`): il recinto guarda quello. */
function vero(percorso) {
  try {
    return fs.realpathSync.native(percorso);
  } catch {
    return path.resolve(percorso);
  }
}

/** Quante cartelle in più si possono leggere nel recinto (LEGGI1..3 in sbk-mac/recinto.sb). */
export const MASSIMO_LEGGIBILI = 3;

/**
 * Gli argomenti di `sandbox-exec` per lanciare `programma` nel recinto. Funzione pura (tranne la lettura dei percorsi
 * veri): le prove la guardano riga per riga.
 * @param {{ cartellaDati: string, python: string, leggi?: string[] }} dove la cartella dati di SBK, il Python e le
 *   cartelle in più che il programma deve leggere (il codice di SBK, quello di Jarvis che lo lancia, al massimo 3):
 *   fuori da queste, nelle cartelle delle persone non legge niente
 * @param {string[]} programma il Python e i suoi argomenti
 */
export function argomentiRecinto({ cartellaDati, python, leggi = [] }, programma) {
  const dati = vero(cartellaDati);
  if (leggi.length > MASSIMO_LEGGIBILI) throw new Error(`Nel recinto di SBK si leggono al massimo ${MASSIMO_LEGGIBILI} cartelle in più.`);
  // le voci che mancano valgono la cartella dati: nessuna cartella in più
  const leggibili = Array.from({ length: MASSIMO_LEGGIBILI }, (_, i) => `LEGGI${i + 1}=${leggi[i] ? vero(leggi[i]) : dati}`);
  return ['-f', RECINTO, '-D', `DATI=${dati}`, '-D', `PYTHON=${vero(cartellaDelPython(python))}`, ...leggibili.flatMap((l) => ['-D', l]), ...programma];
}

/**
 * L'ambiente dei processi di SBK sul Mac: solo quello che serve, niente di quello di Jarvis. Funzione pura.
 * @param {{ cartellaDati: string, config?: string }} sbk la cartella dati di SBK e il file della sua configurazione
 * @param {object} [altro] variabili in più (quelle di `prepara.py`)
 */
export function ambienteRecinto(sbk, altro = {}) {
  const { casa, temporanea } = cartelleDiLavoro(sbk.cartellaDati);
  return {
    PATH: '/usr/bin:/bin',
    LANG: 'en_US.UTF-8',
    // la casa e la cartella temporanea: dentro la cartella dati di SBK, mai quelle della persona. SBK in qualche punto
    // usa `~/.sbk-data` fisso: così finisce anche quello nella sua cartella
    HOME: casa,
    TMPDIR: `${temporanea}/`,
    SBK_DATA_ROOT: sbk.cartellaDati,
    SBK_CONFIG: sbk.config ?? path.join(sbk.cartellaDati, 'sbk.config.json'),
    SBK_CHIAVI_ANTHROPIC: 'spente',
    PYTHONUTF8: '1',
    PYTHONIOENCODING: 'utf-8',
    PYTHONDONTWRITEBYTECODE: '1',
    PYTHONNOUSERSITE: '1',
    PYTHON_DOTENV_DISABLED: '1',
    NO_COLOR: '1',
    ...altro,
  };
}

/** Crea la casa e la cartella temporanea dei processi, nella cartella dati di SBK. */
export function preparaCartelle(cartellaDati) {
  const { casa, temporanea } = cartelleDiLavoro(cartellaDati);
  fs.mkdirSync(casa, { recursive: true });
  fs.mkdirSync(temporanea, { recursive: true });
}

/**
 * L'ambiente di `prepara.py` sul Mac. Funzione pura: le prove la guardano voce per voce.
 * @param {object} config configurazione normalizzata, con `sbk.contenitore.motore: 'mac'`
 */
export function ambienteMac(config) {
  return ambienteRecinto(
    { cartellaDati: config.sbk.cartellaDati, config: path.join(config.sbk.cartellaDati, 'sbk.config.json') },
    {
      JARVIS_SBK_CODICE: config.sbk.contenitore.repo,
      JARVIS_SBK_INGRESSO: cartellaIngresso(config),
      // `prepara.py` controlla che il recinto ci sia davvero prima di lanciare qualcosa (`controlla_recinto`)
      JARVIS_SBK_RECINTO: 'mac',
    },
  );
}

/** Gli argomenti di un giro di `prepara.py` nel recinto. */
export function argomentiMac(config) {
  return argomentiRecinto({
    cartellaDati: config.sbk.cartellaDati,
    python: config.sbk.contenitore.python,
    // prepara.py, il codice di SBK e quello che il cervello ha letto per lui
    leggi: [path.dirname(SCRIPT), config.sbk.contenitore.repo, cartellaIngresso(config)],
  }, [config.sbk.contenitore.python, SCRIPT]);
}

/** Ferma tutto quello che ha acceso un giro rimasto appeso: il gruppo dei processi partiti da qui. */
function fermaGruppo(figlio) {
  try {
    process.kill(-figlio.pid, 'SIGKILL');
  } catch {
    try {
      figlio.kill('SIGKILL');
    } catch {
      // già finito
    }
  }
}

/**
 * Un giro di `prepara.py` sul Mac, nel recinto. Risponde come quello di Docker: `{ codice, stdout, stderr, avvio, scaduto }`.
 * @param {object} config
 */
export function lanciaMac(config) {
  preparaCartelle(config.sbk.cartellaDati);
  return new Promise((resolve) => {
    let scaduto = false;
    const figlio = execFile(SANDBOX, argomentiMac(config), {
      cwd: config.sbk.cartellaDati,
      env: ambienteMac(config),
      maxBuffer: 1024 * 1024,
      encoding: 'utf8',
      // un gruppo di processi suo: allo scadere del tempo si fermano prepara.py e i passi che ha acceso
      detached: true,
    }, (errore, stdout, stderr) => {
      clearTimeout(orologio);
      resolve({
        codice: errore ? (typeof errore.code === 'number' ? errore.code : -1) : 0,
        stdout: String(stdout ?? ''),
        stderr: String(stderr ?? ''),
        avvio: errore && typeof errore.code !== 'number' && !scaduto ? String(errore.code ?? errore.signal ?? '') : null,
        scaduto,
      });
    });
    const orologio = setTimeout(() => {
      scaduto = true;
      fermaGruppo(figlio);
    }, TEMPO_MASSIMO_MS);
  });
}

/** Perché la preparazione sul Mac non è partita, in una riga (mai l'uscita intera: potrebbe contenere dati). */
export function percheMac(esito) {
  if (esito.scaduto) return `La preparazione di SBK ha superato i ${TEMPO_MASSIMO_MS / 60000} minuti: l'ho fermata, con i passi che aveva acceso.`;
  if (esito.avvio === 'ENOENT') return 'Il recinto del Mac (sandbox-exec) o il Python di SBK non si trovano.';
  if (esito.avvio) return 'Il Python di SBK non è partito.';
  if (/sandbox-exec:/.test(esito.stderr)) return 'Il recinto del Mac non si è acceso: la preparazione di SBK non parte senza.';
  if (/ModuleNotFoundError/.test(esito.stderr)) return 'Nel Python di SBK manca un pacchetto: «sbk.contenitore.python» deve essere quello con i pacchetti di SBK.';
  return null;
}
