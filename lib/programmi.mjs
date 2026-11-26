// Trova sul computer l'eseguibile di un programma da lanciare senza shell.
//
// Serve per Claude Code: su Windows, installato con npm, nel PATH c'è solo un file `.cmd`, che senza shell non
// si può lanciare. L'eseguibile vero sta dentro la cartella di npm, e qui lo si va a prendere.

import fs from 'node:fs';
import path from 'node:path';

function eFile(percorso) {
  try {
    return fs.statSync(percorso).isFile();
  } catch {
    return false;
  }
}

/**
 * @param {string} nome il nome del programma (`claude`) oppure un percorso
 * @param {{ ambiente?: object, piattaforma?: string }} [dove] per le prove
 * @returns {string|null} il percorso dell'eseguibile, oppure `null` se non si trova
 */
export function trovaProgramma(nome, { ambiente = process.env, piattaforma = process.platform } = {}) {
  if (/[\\/]/.test(nome)) return eFile(nome) ? path.resolve(nome) : null;

  const windows = piattaforma === 'win32';
  const cartelle = String(ambiente.PATH ?? ambiente.Path ?? '')
    .split(windows ? ';' : ':')
    .map((c) => c.trim().replace(/^"|"$/g, ''))
    .filter(Boolean);

  if (!windows) {
    for (const cartella of cartelle) {
      const candidato = path.join(cartella, nome);
      if (eFile(candidato)) return candidato;
    }
    return null;
  }

  for (const cartella of cartelle) {
    const candidato = path.join(cartella, `${nome}.exe`);
    if (eFile(candidato)) return candidato;
  }
  // installato con npm: accanto al `.cmd` c'è node_modules, e dentro l'eseguibile vero
  for (const cartella of cartelle) {
    if (!eFile(path.join(cartella, `${nome}.cmd`))) continue;
    let pacchetti = [];
    try {
      pacchetti = fs.readdirSync(path.join(cartella, 'node_modules'), { withFileTypes: true }).filter((v) => v.isDirectory());
    } catch {
      continue;
    }
    for (const pacchetto of pacchetti) {
      // pacchetti semplici (`nome/bin/nome.exe`) e con ambito (`@chi/qualcosa/bin/nome.exe`)
      const basi = pacchetto.name.startsWith('@')
        ? fs.readdirSync(path.join(cartella, 'node_modules', pacchetto.name)).map((sotto) => path.join(cartella, 'node_modules', pacchetto.name, sotto))
        : [path.join(cartella, 'node_modules', pacchetto.name)];
      for (const base of basi) {
        const candidato = path.join(base, 'bin', `${nome}.exe`);
        if (eFile(candidato)) return candidato;
      }
    }
  }
  return null;
}
