// Dove porta davvero un percorso. Il freno, le scelte della persona e il recinto confrontano i percorsi veri: un
// collegamento (symlink) dentro una cartella aperta che porta in un posto chiuso deve valere per il posto chiuso.
//
// `realpath` del sistema risolve solo i percorsi che esistono fino in fondo. Per un file da creare si risale alla
// cartella e si riattacca il nome: ma se quel nome è già un collegamento verso un file che non esiste ancora
// («pendente»), riattaccarlo vorrebbe dire scambiarlo per un file normale della cartella aperta, mentre chi ci scrive
// finisce dove porta il collegamento (visto da Jarvis il 3/12/2026, TAPPA A-BIS). Qui i collegamenti si seguono un
// pezzo alla volta, anche quando l'arrivo non c'è, con un tetto ai passaggi. Se non si riesce a sapere dove porta,
// `dovePorta` lancia `CollegamentoIgnoto`: chi giudica lo nega.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** I separatori: su Mac e Linux solo `/` (una `\\` è una lettera del nome), su Windows anche `\\`. */
const SEPARATORI = process.platform === 'win32' ? /[\\/]+/ : /\/+/;

/**
 * Il nome com'è scritto sul disco: sul Mac (e su Windows) `SEGRETI` e `segreti` sono la stessa cartella, e il confronto
 * con le zone si fa sul nome vero. `qui` è già vero: `realpath` sistema solo l'ultimo pezzo.
 */
function nomeVero(percorso) {
  try {
    return fs.realpathSync.native(percorso);
  } catch {
    return percorso;
  }
}

/**
 * Vero se il file con questo `import.meta.url` è il programma lanciato (`node <file>`). Node dà a `import.meta.url` il
 * percorso vero, con i collegamenti risolti, mentre `process.argv[1]` resta com'è stato scritto: se la cartella passa
 * per un collegamento (sul Mac `/tmp` porta a `/private/tmp`, oppure una cartella spostata su un altro disco) il
 * confronto diretto sbaglia e il programma esce zitto con 0, senza fare niente. Qui si confrontano i due percorsi veri.
 */
export function eIlProgrammaLanciato(url, lanciato = process.argv[1]) {
  if (typeof lanciato !== 'string' || !lanciato) return false;
  return nomeVero(fileURLToPath(url)) === nomeVero(path.resolve(lanciato));
}

/** Quanti collegamenti, al massimo, si seguono per un percorso (macOS ne segue 32). */
export const MASSIMO_SALTI = 32;

/** Un collegamento di cui non si sa dove porta: troppi passaggi, un giro chiuso, o non si legge. */
export class CollegamentoIgnoto extends Error {
  constructor(percorso) {
    super(`Non riesco a sapere dove porta il collegamento ${percorso}.`);
    this.name = 'CollegamentoIgnoto';
    this.percorso = percorso;
  }
}

/**
 * Il percorso vero: assoluto, con tutti i collegamenti risolti, anche quelli pendenti e anche se l'ultima parte (o più
 * di una) non c'è ancora. Si cammina un pezzo alla volta come fa il sistema: `..` sale dalla cartella dove si è
 * arrivati davvero, non da quella scritta (`link/..` è la cartella sopra quella a cui porta `link`, non la cartella
 * di `link`). Un percorso relativo parte da `da` (di serie la cartella corrente).
 * @throws {CollegamentoIgnoto}
 */
export function dovePorta(percorso, salti = { n: 0 }, da = process.cwd()) {
  const scritto = String(percorso);
  const radice = path.parse(scritto).root;
  let qui = radice ? path.resolve(radice) : dovePorta(da, salti, '/');
  const pezzi = (radice ? scritto.slice(radice.length) : scritto).split(SEPARATORI).filter(Boolean);
  // da dove un pezzo non c'è più, sotto non ci sono collegamenti: il resto si attacca com'è (e `..` sale da lì)
  let sparito = false;
  for (const pezzo of pezzi) {
    if (pezzo === '.') continue;
    if (pezzo === '..') {
      qui = path.dirname(qui);
      continue;
    }
    const prossimo = path.join(qui, pezzo);
    if (sparito) {
      qui = prossimo;
      continue;
    }
    let info;
    try {
      info = fs.lstatSync(prossimo);
    } catch (errore) {
      // non c'è (o sopra c'è un file): è un percorso nuovo, porta proprio lì
      if (errore?.code !== 'ENOENT' && errore?.code !== 'ENOTDIR') throw new CollegamentoIgnoto(prossimo);
      sparito = true;
      qui = prossimo;
      continue;
    }
    if (!info.isSymbolicLink()) {
      qui = nomeVero(prossimo);
      continue;
    }
    salti.n += 1;
    if (salti.n > MASSIMO_SALTI) throw new CollegamentoIgnoto(prossimo);
    let arrivo;
    try {
      arrivo = fs.readlinkSync(prossimo);
    } catch {
      throw new CollegamentoIgnoto(prossimo);
    }
    // l'arrivo relativo vale dalla cartella del collegamento, quella vera
    qui = dovePorta(arrivo, salti, qui);
  }
  return qui;
}

/**
 * Un percorso scritto in un comando, attaccato alla cartella da cui parte senza sistemare `..`: lo sistema `dovePorta`
 * come la shell (`path.resolve` toglierebbe `link/..` prima di guardare dove porta `link`).
 */
export function comeLoScrive(qui, scritto) {
  return path.isAbsolute(scritto) ? scritto : `${qui}${path.sep}${scritto}`;
}

/** Come `dovePorta`, ma senza errori: se non si sa, il percorso com'è scritto (per le zone della configurazione). */
export function dovePortaComunque(percorso) {
  try {
    return dovePorta(percorso);
  } catch {
    return path.resolve(String(percorso));
  }
}
