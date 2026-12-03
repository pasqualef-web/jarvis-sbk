// L'aggancio della porta alla barra del sync. L'avanzamento (il modulo e la barra) lo scrive un'altra parte del lavoro:
// quando c'è, esporta `segnaAvanzamento` e `fermatoDallaPersona` da lib/arrivi/avanzamento.mjs
// e la porta li usa da qui. Finché non c'è, l'aggancio non fa niente e lo strumento `a_che_punto` risponde «non ancora
// disponibile»: mai una barra finta.

import { modulo } from './legami.mjs';

export const PASSI = ['inizio', 'md', 'persone', 'fonti', 'connettori', 'fine'];

/**
 * Segna un passo del travaso. `true` se l'avanzamento l'ha preso, `false` se in questa versione non c'è.
 * @param {string} cartellaDati
 * @param {{ origine: { id: string, nome: string, via: 'porta', programma: string }, passo: string, fatti?: number, totale?: number, nota?: string, riassunto?: string }} cosa
 */
export async function segnaAvanzamento(cartellaDati, cosa, adesso = new Date()) {
  const m = await modulo('avanzamento');
  if (typeof m?.segnaAvanzamento !== 'function') return false;
  // false = la barra non c'è in questa versione; un errore (per esempio «C'è già un sync in corso») sale allo strumento
  return (await m.segnaAvanzamento(cartellaDati, cosa, adesso)) === true;
}

/** Vero se la persona ha fermato dalla pagina il travaso di questa origine (falso finché l'avanzamento non c'è). */
export async function fermatoDallaPersona(cartellaDati, origine, adesso = new Date()) {
  const m = await modulo('avanzamento');
  if (typeof m?.fermatoDallaPersona !== 'function') return false;
  try {
    return (await m.fermatoDallaPersona(cartellaDati, origine, adesso)) === true;
  } catch {
    return false;
  }
}
