// Lettura e scrittura dei file di dati: scritture atomiche, blocco fra processi, righe JSON.
// Niente dipendenze: solo moduli di Node.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { ErroreJarvis } from './errori.mjs';

const OCCUPATO = new Set(['EPERM', 'EBUSY', 'EACCES']);
const cella = new Int32Array(new SharedArrayBuffer(4));

/** Pausa sincrona: serve nei tentativi ravvicinati, dove un `await` complicherebbe chi chiama. */
export function pausa(ms) {
  Atomics.wait(cella, 0, 0, ms);
}

/** Riprova un'operazione sui file quando Windows risponde «occupato» (un altro processo ha il file aperto). */
function riprova(operazione, tentativi = 40, attesaMs = 25) {
  for (let i = 0; ; i += 1) {
    try {
      return operazione();
    } catch (errore) {
      if (!OCCUPATO.has(errore.code) || i >= tentativi) throw errore;
      pausa(attesaMs);
    }
  }
}

export function creaCartella(cartella) {
  fs.mkdirSync(cartella, { recursive: true });
}

/** Scrive un file intero senza che nessuno possa leggerlo a metà: file temporaneo accanto, poi `rename`. */
export function scriviAtomico(file, testo) {
  creaCartella(path.dirname(file));
  const temporaneo = `${file}.${process.pid}-${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(temporaneo, testo, 'utf8');
  try {
    riprova(() => fs.renameSync(temporaneo, file));
  } catch (errore) {
    fs.rmSync(temporaneo, { force: true });
    throw errore;
  }
}

export function scriviJson(file, dato) {
  scriviAtomico(file, `${JSON.stringify(dato, null, 2)}\n`);
}

/**
 * Legge un file JSON. Restituisce `vuoto` solo se il file non c'è o se il contenuto è rovinato.
 * Un file momentaneamente occupato NON è un file vuoto: si riprova e poi si dà errore, altrimenti un
 * leggi-modifica-scrivi riscriverebbe vuoto un file pieno.
 */
export function leggiJson(file, vuoto) {
  let testo;
  try {
    testo = riprova(() => fs.readFileSync(file, 'utf8'));
  } catch (errore) {
    if (errore.code === 'ENOENT') return vuoto;
    throw errore;
  }
  if (testo.charCodeAt(0) === 0xfeff) testo = testo.slice(1);
  try {
    return JSON.parse(testo);
  } catch {
    return vuoto;
  }
}

/**
 * Esegue `fn` tenendo un blocco su `file`, così due processi non fanno insieme leggi-modifica-scrivi.
 * Il blocco è un file `<file>.lock` creato in esclusiva; uno più vecchio di 10 secondi è di un processo caduto.
 */
export function conBlocco(file, fn) {
  creaCartella(path.dirname(file));
  const blocco = `${file}.lock`;
  const scadenza = Date.now() + 5000;
  for (;;) {
    try {
      fs.closeSync(fs.openSync(blocco, 'wx'));
      break;
    } catch (errore) {
      if (errore.code !== 'EEXIST' && !OCCUPATO.has(errore.code)) throw errore;
      try {
        if (Date.now() - fs.statSync(blocco).mtimeMs > 10000) fs.rmSync(blocco, { force: true });
      } catch {
        // il blocco è sparito nel frattempo: si riprova subito
      }
      if (Date.now() > scadenza) {
        throw new ErroreJarvis('I dati sono occupati da un altro processo. Riprova fra poco.', { http: 503 });
      }
      pausa(20);
    }
  }
  try {
    return fn();
  } finally {
    try {
      fs.rmSync(blocco, { force: true });
    } catch {
      // su Windows un file in cancellazione può dare errore: lo toglie chi arriva dopo, perché scade
    }
  }
}

/** Leggi-modifica-scrivi di un file JSON sotto blocco. `fn` riceve il dato e restituisce quello nuovo. */
export function aggiornaJson(file, vuoto, fn) {
  return conBlocco(file, () => {
    const prima = leggiJson(file, vuoto);
    const dopo = fn(prima);
    if (dopo !== undefined) scriviJson(file, dopo);
    return dopo;
  });
}

/** Aggiunge una riga JSON in fondo a un file con una sola scrittura, così due processi non si mescolano. */
export function aggiungiRiga(file, oggetto) {
  creaCartella(path.dirname(file));
  riprova(() => fs.appendFileSync(file, `${JSON.stringify(oggetto)}\n`, 'utf8'));
}

/** Legge un file di righe JSON. Le righe rotte si saltano: possono essere una scrittura a metà. */
export function leggiRighe(file) {
  let testo;
  try {
    testo = riprova(() => fs.readFileSync(file, 'utf8'));
  } catch (errore) {
    if (errore.code === 'ENOENT') return [];
    throw errore;
  }
  const righe = [];
  for (const riga of testo.split('\n')) {
    if (!riga.trim()) continue;
    try {
      const dato = JSON.parse(riga);
      if (dato && typeof dato === 'object') righe.push(dato);
    } catch {
      // riga rovinata: si salta
    }
  }
  return righe;
}

const ALFABETO = 'abcdefghijklmnopqrstuvwxyz0123456789';

/** Un identificativo casuale di lettere minuscole e cifre. */
export function idCasuale(lunghezza = 16) {
  let id = '';
  for (let i = 0; i < lunghezza; i += 1) id += ALFABETO[crypto.randomInt(ALFABETO.length)];
  return id;
}

/** Vero se `figlio` sta dentro `cartella` (o è la cartella stessa), dopo aver risolto i percorsi. */
export function staDentro(cartella, figlio) {
  const base = path.resolve(cartella);
  const bersaglio = path.resolve(figlio);
  if (bersaglio === base) return true;
  const relativo = path.relative(base, bersaglio);
  return relativo !== '' && !relativo.startsWith('..') && !path.isAbsolute(relativo);
}
