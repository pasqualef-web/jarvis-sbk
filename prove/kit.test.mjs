// Niente di nostro nel codice (fetta 6 del piano, «il kit per chiunque»): i nomi e le porte di questa macchina stanno
// nella configurazione della persona, mai nei file del progetto. Si guardano tutti i file che vanno in git, tranne le
// prove e i documenti; restano fuori i file della persona che git ignora (configurazioni, dati, chiavi).

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { RADICE } from '../lib/config.mjs';

// le cartelle che non sono codice del kit: le prove, i documenti, i dati e gli appunti della persona
const CARTELLE_FUORI = new Set(['.git', 'node_modules', 'prove', 'docs', 'dati', 'dati-vero', 'conferme', 'segreti', '.venv', '__pycache__', '.sbk-data', 'dist']);
// e quello che la costruzione dell'app per Mac scarica e prepara (git li ignora): Node, il Python di SBK con i suoi
// pacchetti, l'app costruita
const PERCORSI_FUORI = new Set([path.join('cervello', 'lavori'), path.join('mac', 'cache'), path.join('mac', 'build'), path.join('mac', 'build-prova')]);
// i file della persona, che git ignora
const FILE_FUORI = /^(config\.json|config\.vero\.json(\..*)?|organizzazione\.json|.*\.env|\.env(\..*)?|.*\.log|.*\.md)$/;
const CODICE = /\.(mjs|js|cjs|json|py|ps1|sh|cmd|css|html|toml|yml|yaml|txt)$|^Dockerfile/;

/** I file di codice del progetto, con il percorso relativo alla radice. */
function fileDelKit(cartella = RADICE, relativa = '') {
  const trovati = [];
  for (const voce of fs.readdirSync(cartella, { withFileTypes: true })) {
    const qui = path.join(relativa, voce.name);
    if (voce.isDirectory()) {
      if (CARTELLE_FUORI.has(voce.name) || PERCORSI_FUORI.has(qui)) continue;
      trovati.push(...fileDelKit(path.join(cartella, voce.name), qui));
    } else if (voce.isFile() && !FILE_FUORI.test(voce.name) && CODICE.test(voce.name)) {
      trovati.push(qui);
    }
  }
  return trovati;
}

test('niente di nostro nel codice: la porta dell\'altro assistente di questa macchina sta solo nella configurazione', () => {
  const file = fileDelKit();
  assert.ok(file.includes('jarvis.mjs') && file.includes(path.join('lib', 'config.mjs')) && file.includes('config.vero.esempio.json'), 'la ricerca guarda il codice');
  // la porta si scrive per pezzi, così questa prova non trova sé stessa
  const porta = new RegExp(`(?<![0-9])${49}${77}(?![0-9])`);
  const dove = file.filter((f) => porta.test(fs.readFileSync(path.join(RADICE, f), 'utf8')));
  assert.deepEqual(dove, [], 'va in «protetti.porte» della configurazione di quella macchina');
});

test('niente di nostro nel codice: container e immagini si chiamano «jarvis-sbk», non con il codice del nostro task', () => {
  // il prefisso di prima si scrive per pezzi, così questa prova non trova sé stessa
  const prefisso = new RegExp(`${'wv'}${197}`, 'i');
  const dove = fileDelKit().filter((f) => prefisso.test(fs.readFileSync(path.join(RADICE, f), 'utf8')));
  assert.deepEqual(dove, []);
});
