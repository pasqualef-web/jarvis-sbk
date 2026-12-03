// I legami della porta con il resto dell'assistente: l'interruttore e la cassetta degli arrivi (lib/arrivi/cassetta.mjs),
// il travaso delle fonti (lib/arrivi/travaso.mjs) e la pulizia dei segreti (lib/arrivi/segreti.mjs). Si caricano al
// bisogno: se un modulo non c'è (una versione che non lo porta), lo strumento lo dice invece di fermare la porta.

import path from 'node:path';
import { leggiJson } from '../lib/file.mjs';

const moduli = new Map();

/** Un modulo di lib/arrivi, oppure null se non c'è. */
export async function modulo(nome) {
  if (moduli.has(nome)) return moduli.get(nome);
  let m = null;
  try {
    m = await import(`../lib/arrivi/${nome}.mjs`);
  } catch (e) {
    // un modulo che c'è ma non si carica è un errore vero: si ritenta la volta dopo
    if (e?.code !== 'ERR_MODULE_NOT_FOUND') return null;
  }
  moduli.set(nome, m);
  return m;
}

/** L'interruttore della porta: `{ acceso, fonti }`. Spenta se il file non c'è o non si legge. */
export async function leggiInterruttore(cartellaDati) {
  const cassetta = await modulo('cassetta');
  try {
    if (typeof cassetta?.leggiPorta === 'function') {
      const p = cassetta.leggiPorta(cartellaDati);
      return { acceso: p?.acceso === true, fonti: p?.acceso === true && p?.fonti === true, segno: typeof p?.segno === 'string' ? p.segno : null };
    }
  } catch {
    return { acceso: false, fonti: false };
  }
  const p = leggiJson(path.join(cartellaDati, 'arrivi', 'porta.json'), null);
  return { acceso: p?.acceso === true, fonti: p?.acceso === true && p?.fonti === true, segno: null };
}

/** Toglie da un testo quello che ha la forma di una chiave (per i messaggi d'errore che tornano dall'altra parte). */
export async function senzaSegreti(testo) {
  const s = await modulo('segreti');
  if (typeof s?.togliSegreti === 'function') {
    try {
      return s.togliSegreti(String(testo)).testo;
    } catch {
      return 'Errore.';
    }
  }
  return String(testo);
}
