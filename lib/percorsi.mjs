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
 * di una) non c'è ancora.
 * @throws {CollegamentoIgnoto}
 */
export function dovePorta(percorso, salti = { n: 0 }) {
  const assoluto = path.resolve(String(percorso));
  try {
    return fs.realpathSync.native(assoluto);
  } catch (errore) {
    if (errore?.code === 'ELOOP') throw new CollegamentoIgnoto(assoluto);
  }
  const su = path.dirname(assoluto);
  if (su === assoluto) return assoluto;
  const qui = path.join(dovePorta(su, salti), path.basename(assoluto));
  let info;
  try {
    info = fs.lstatSync(qui);
  } catch (errore) {
    // non c'è (o sopra c'è un file): è un percorso nuovo, porta proprio lì
    if (errore?.code === 'ENOENT' || errore?.code === 'ENOTDIR') return qui;
    throw new CollegamentoIgnoto(qui);
  }
  if (!info.isSymbolicLink()) return qui;
  salti.n += 1;
  if (salti.n > MASSIMO_SALTI) throw new CollegamentoIgnoto(qui);
  let arrivo;
  try {
    arrivo = fs.readlinkSync(qui);
  } catch {
    throw new CollegamentoIgnoto(qui);
  }
  return dovePorta(path.resolve(path.dirname(qui), arrivo), salti);
}

/** Come `dovePorta`, ma senza errori: se non si sa, il percorso com'è scritto (per le zone della configurazione). */
export function dovePortaComunque(percorso) {
  try {
    return dovePorta(percorso);
  } catch {
    return path.resolve(String(percorso));
  }
}
