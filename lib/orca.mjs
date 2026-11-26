// Le sessioni di lavoro: le cartelle (worktree) sotto la cartella di Orca, ognuna sul suo ramo.
// La struttura è <cartella>/<repo>/<worktree>/, e conta come worktree una cartella che contiene `.git`.
//
// SOLA LETTURA, e senza lanciare niente: il ramo si legge dal file HEAD, non si chiede a git. Questo modulo non
// scrive, non cancella, non lancia programmi e non esce in rete. Guarda solo i nomi delle cartelle e due file
// piccoli per worktree (`.git` e `HEAD`).

import fs from 'node:fs';
import path from 'node:path';
import { codiceTask } from './codice.mjs';

const MASSIMO_REPO = 20;
const MASSIMO_SESSIONI = 60;
const MASSIMO_NOME = 120;
const MASSIMO_FILE = 4096;

/**
 * @typedef {object} Sessione
 * @property {string} nome il nome della cartella di lavoro
 * @property {string} repo il nome della cartella del repo che la contiene
 * @property {string|null} ramo il ramo su cui sta; `null` se la HEAD è staccata
 * @property {string|null} task il codice del task, cercato prima nel ramo e poi nel nome; `null` se non c'è
 */

/** L'ordine dei nomi: senza distinguere maiuscole e minuscole e, a parità, come sono scritti. */
function confronta(a, b) {
  const x = a.toLowerCase();
  const y = b.toLowerCase();
  if (x !== y) return x < y ? -1 : 1;
  if (a !== b) return a < b ? -1 : 1;
  return 0;
}

/** Un nome su una riga sola, senza caratteri di controllo, tagliato a 120 caratteri. */
function nomePulito(nome) {
  // eslint-disable-next-line no-control-regex
  return String(nome).replace(/[\x00-\x1f\x7f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, MASSIMO_NOME);
}

/**
 * Le sottocartelle di una cartella, in ordine. Solo cartelle vere: un collegamento può portare ovunque e non si
 * segue. Si ignorano i nomi che cominciano con un punto.
 */
function sottocartelle(cartella) {
  return fs
    .readdirSync(cartella, { withFileTypes: true })
    .filter((voce) => voce.isDirectory() && !voce.name.startsWith('.') && nomePulito(voce.name))
    .map((voce) => voce.name)
    .sort(confronta);
}

/** Legge un file di testo piccolo. Se è più grande di 4 KB, o non è un file, non lo legge e dà errore. */
function leggiPiccolo(file) {
  const descrittore = fs.openSync(file, 'r');
  try {
    const stato = fs.fstatSync(descrittore);
    if (!stato.isFile() || stato.size > MASSIMO_FILE) throw new Error('file troppo grande, oppure non è un file');
    const spazio = Buffer.alloc(MASSIMO_FILE);
    const letti = fs.readSync(descrittore, spazio, 0, MASSIMO_FILE, 0);
    return spazio.toString('utf8', 0, letti);
  } finally {
    fs.closeSync(descrittore);
  }
}

const prima = (testo) => testo.split(/\r?\n/)[0].trim();

/**
 * Il ramo di un worktree, letto da HEAD senza lanciare git: il nome del ramo, oppure `null` se la HEAD è staccata.
 * Dà errore se la cartella non è un worktree (niente `.git`) o se qualcosa non si legge: chi chiama la salta.
 */
function leggiRamo(worktree) {
  const git = path.join(worktree, '.git');
  const stato = fs.lstatSync(git);
  let cartellaGit = git;
  if (!stato.isDirectory()) {
    if (!stato.isFile()) throw new Error('.git non è né un file né una cartella');
    // un worktree aggiunto con `git worktree add`: `.git` è un file che dice dove sta la cartella vera
    const dove = prima(leggiPiccolo(git)).match(/^gitdir:\s*(.+)$/);
    if (!dove) throw new Error('.git non dice dove sta la cartella di git');
    cartellaGit = path.resolve(worktree, dove[1]);
    // un percorso di rete (\\server\…) farebbe uscire la lettura dal computer: non si segue
    if (cartellaGit.startsWith('\\\\')) throw new Error('la cartella di git sta su un altro computer');
  }
  const head = prima(leggiPiccolo(path.join(cartellaGit, 'HEAD')));
  // eslint-disable-next-line no-control-regex
  const ramo = head.match(/^ref:\s*refs\/heads\/([^\s\x00-\x1f\x7f]+)$/);
  if (ramo) return ramo[1].slice(0, MASSIMO_NOME);
  // uno SHA nudo, oppure un riferimento che non è un ramo: la HEAD è staccata
  if (/^[0-9a-f]{40}([0-9a-f]{24})?$/i.test(head) || /^ref:\s*refs\/\S+$/.test(head)) return null;
  throw new Error('HEAD in una forma che non riconosco');
}

/**
 * Le cartelle di lavoro sotto `config.fonti.orca.cartella`, ordinate per repo e per nome.
 * Al massimo 20 repo e 60 cartelle in tutto. Una cartella che non si riesce a leggere si salta, senza errori.
 *
 * @param {object} config la configurazione; si leggono solo `fonti.orca.cartella` e `fonti.orca.codice`
 * @returns {Sessione[]} vuoto se la fonte non è configurata o se la cartella non esiste
 */
export function leggiSessioni(config) {
  const orca = config?.fonti?.orca;
  if (!orca || typeof orca.cartella !== 'string' || !orca.cartella.trim()) return [];
  const radice = path.resolve(orca.cartella);
  const regola = orca.codice ?? null;

  let repo;
  try {
    repo = sottocartelle(radice).slice(0, MASSIMO_REPO);
  } catch {
    return [];
  }

  const sessioni = [];
  for (const nomeRepo of repo) {
    let cartelle;
    try {
      cartelle = sottocartelle(path.join(radice, nomeRepo));
    } catch {
      continue;
    }
    for (const nome of cartelle) {
      if (sessioni.length >= MASSIMO_SESSIONI) return sessioni;
      let ramo;
      try {
        ramo = leggiRamo(path.join(radice, nomeRepo, nome));
      } catch {
        // non è un worktree, oppure non si legge: si salta
        continue;
      }
      sessioni.push({
        nome: nomePulito(nome),
        repo: nomePulito(nomeRepo),
        ramo,
        task: codiceTask(ramo, regola) ?? codiceTask(nome, regola),
      });
    }
  }
  return sessioni;
}
