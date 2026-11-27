// Prepara i dati di SBK vero su Windows senza Docker: lo stesso `sbk-contenitore/prepara.py`, lanciato sul PC con il
// Python di SBK e con lo strato di compatibilità di Jarvis SBK (sbk-windows/sitecustomize.py).
//
// Si sceglie in configurazione: `sbk.contenitore.motore: "windows"` e `sbk.contenitore.python` (il Python dell'ambiente
// di SBK). Al posto del recinto del container, le protezioni dello strato (vedi il suo commento): niente rete da Python,
// scritture da Python solo nella cartella dati di SBK, nessun segnale ad altri processi, nessun altro programma, niente
// file compilati. Protegge dagli errori noti del codice Python di SBK, non è un recinto: per i passi lanciati oggi basta.
//
// L'ambiente del processo è chiuso come quello del container: solo le poche variabili di Windows che servono a Python,
// più quelle scelte qui. Niente chiavi, niente consensi a spendere, niente variabili di SBK ereditate.

import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { RADICE } from '../config.mjs';
import { cartellaIngresso } from './ingresso.mjs';

export const STRATO = path.join(RADICE, 'sbk-windows');
const SCRIPT = path.join(RADICE, 'sbk-contenitore', 'prepara.py');
const TEMPO_MASSIMO_MS = 45 * 60 * 1000;
// le sole variabili del PC che passano: quelle che servono a Windows per far partire Python e le sue librerie
const DI_WINDOWS = ['SystemRoot', 'SYSTEMROOT', 'windir', 'PATH', 'Path', 'PATHEXT', 'COMSPEC', 'ComSpec', 'NUMBER_OF_PROCESSORS', 'PROCESSOR_ARCHITECTURE', 'OS'];

/** Le cartelle di Jarvis dentro la cartella dati di SBK: la casa e la cartella temporanea dei suoi processi. */
export function cartelleDiLavoro(config) {
  const base = path.join(config.sbk.cartellaDati, 'jarvis');
  return { casa: path.join(base, 'casa'), temporanea: path.join(base, 'tmp') };
}

/**
 * L'ambiente di `prepara.py` sul PC. Funzione pura: le prove la guardano voce per voce.
 * @param {object} config configurazione normalizzata, con `sbk.contenitore.motore: 'windows'`
 * @param {Record<string, string>} [ambiente] quello del processo di Jarvis (di base `process.env`)
 */
export function ambienteNativo(config, ambiente = process.env) {
  const pulito = {};
  for (const nome of DI_WINDOWS) if (typeof ambiente[nome] === 'string') pulito[nome] = ambiente[nome];
  const { casa, temporanea } = cartelleDiLavoro(config);
  return {
    ...pulito,
    SBK_DATA_ROOT: config.sbk.cartellaDati,
    SBK_CONFIG: path.join(config.sbk.cartellaDati, 'sbk.config.json'),
    JARVIS_SBK_CODICE: config.sbk.contenitore.repo,
    JARVIS_SBK_INGRESSO: cartellaIngresso(config),
    // lo strato di compatibilità: Python lo carica da solo (sitecustomize) e si accende con JARVIS_SBK_STRATO
    PYTHONPATH: STRATO,
    JARVIS_SBK_STRATO: '1',
    // la casa e la cartella temporanea: dentro la cartella dati di SBK, mai quelle della persona
    HOME: casa,
    USERPROFILE: casa,
    TEMP: temporanea,
    TMP: temporanea,
    PYTHONUTF8: '1',
    PYTHONIOENCODING: 'utf-8',
    PYTHONDONTWRITEBYTECODE: '1',
    PYTHONNOUSERSITE: '1',
    NO_COLOR: '1',
  };
}

/** Ferma tutto quello che ha acceso un giro rimasto appeso: solo i processi partiti da qui. */
function fermaAlbero(pid) {
  if (process.platform === 'win32' && pid) execFile('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true }, () => {});
}

/**
 * Un giro di `prepara.py` sul PC. Risponde come quello di Docker: `{ codice, stdout, stderr, avvio, scaduto }`.
 * @param {object} config
 */
export function lanciaNativo(config) {
  const { python } = config.sbk.contenitore;
  const { casa, temporanea } = cartelleDiLavoro(config);
  fs.mkdirSync(casa, { recursive: true });
  fs.mkdirSync(temporanea, { recursive: true });
  return new Promise((resolve) => {
    let scaduto = false;
    const figlio = execFile(python, [SCRIPT], {
      cwd: config.sbk.cartellaDati,
      env: ambienteNativo(config),
      maxBuffer: 1024 * 1024,
      windowsHide: true,
      encoding: 'utf8',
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
    // il tempo massimo: si ferma prepara.py con i passi che ha acceso, finché è vivo (dopo, i figli non si trovano più)
    const orologio = setTimeout(() => {
      scaduto = true;
      fermaAlbero(figlio.pid);
    }, TEMPO_MASSIMO_MS);
  });
}
