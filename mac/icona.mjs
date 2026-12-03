// L'icona dell'app per Mac (AppIcon.icns): la stessa dell'installabile per Windows, la forma «punto» nel verde di base,
// disegnata da windows/icona.mjs. Qui la si mette nel formato del Mac: un file .icns con le misure che chiede il Finder
// (da 16 a 1024 pixel), ognuna un PNG così com'è. Niente programmi in più.
// Quando la persona sceglie un'altra icona, il pannello riscrive il file .ico nella cartella dell'assistente e
// l'avviatore la mette nel Dock (mac/Avviatore.swift): l'icona dell'app nel Finder resta questa.
// uso (da mac/costruisci.sh): import { icns } from './icona.mjs'

import { ico } from '../windows/icona.mjs';

/** I tipi del formato .icns con il lato in pixel del PNG che contengono (i «@2x» hanno il doppio dei pixel). */
export const TIPI = [
  ['icp4', 16], ['icp5', 32], ['ic07', 128], ['ic08', 256], ['ic09', 512], ['ic10', 1024],
  ['ic11', 32], ['ic12', 64], ['ic13', 256], ['ic14', 512],
];

/** I PNG dentro un .ico, per lato. */
function pngDentro(b) {
  const trovati = new Map();
  for (let n = 0; n < b.readUInt16LE(4); n += 1) {
    const o = 6 + n * 16;
    const png = b.subarray(b.readUInt32LE(o + 12), b.readUInt32LE(o + 12) + b.readUInt32LE(o + 8));
    trovati.set(png.readUInt32BE(16), png);
  }
  return trovati;
}

/** Il file .icns, intero. */
export function icns() {
  const png = pngDentro(ico([...new Set(TIPI.map(([, lato]) => lato))]));
  const pezzi = TIPI.map(([tipo, lato]) => {
    const dati = png.get(lato);
    const testa = Buffer.alloc(8);
    testa.write(tipo, 0, 'latin1');
    testa.writeUInt32BE(dati.length + 8, 4);
    return Buffer.concat([testa, dati]);
  });
  const corpo = Buffer.concat(pezzi);
  const testa = Buffer.alloc(8);
  testa.write('icns', 0, 'latin1');
  testa.writeUInt32BE(corpo.length + 8, 4);
  return Buffer.concat([testa, corpo]);
}
