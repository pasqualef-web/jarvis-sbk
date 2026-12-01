// L'icona di base dell'assistente installato, come file .ico: la forma «punto» nel verde di base (la stessa che la pagina
// disegna prima di ogni scelta). Disegnata qui, senza programmi in più: tre misure (256, 48 e 32 pixel), ognuna un PNG.
// Quando la persona sceglie un'altra icona, il pannello riscrive il file (lib/aspetto.mjs).
// uso: node windows/icona.mjs <file.ico>

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const VERDE = [0x22, 0xc5, 0x5e];

// Quanto di un punto (in unità 0..32) sta dentro la forma: il quadrato arrotondato (velato), il suo bordo e il punto pieno.
function dentroQuadrato(x, y, margine = 0) {
  const a = 2 + margine;
  const b = 30 - margine;
  const r = Math.max(0, 9 - margine);
  if (x < a || x > b || y < a || y > b) return false;
  const cx = Math.min(Math.max(x, a + r), b - r);
  const cy = Math.min(Math.max(y, a + r), b - r);
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
}

function colore(x, y) {
  // il punto pieno al centro
  if ((x - 16) ** 2 + (y - 16) ** 2 <= 5.5 ** 2) return [...VERDE, 1];
  const fuori = dentroQuadrato(x, y, -0.5);
  if (!fuori) return null;
  // il bordo (spesso un'unità) più marcato del velo dentro
  return dentroQuadrato(x, y, 0.5) ? [...VERDE, 0.16] : [...VERDE, 0.45];
}

function disegna(lato) {
  const passi = 4; // 4×4 campioni per pixel: bordi morbidi
  const pixel = Buffer.alloc(lato * lato * 4);
  for (let py = 0; py < lato; py += 1) {
    for (let px = 0; px < lato; px += 1) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let sy = 0; sy < passi; sy += 1) {
        for (let sx = 0; sx < passi; sx += 1) {
          const c = colore(((px + (sx + 0.5) / passi) / lato) * 32, ((py + (sy + 0.5) / passi) / lato) * 32);
          if (!c) continue;
          r += c[0] * c[3];
          g += c[1] * c[3];
          b += c[2] * c[3];
          a += c[3];
        }
      }
      const i = (py * lato + px) * 4;
      const copertura = a / (passi * passi);
      pixel[i] = a ? Math.round(r / a) : 0;
      pixel[i + 1] = a ? Math.round(g / a) : 0;
      pixel[i + 2] = a ? Math.round(b / a) : 0;
      pixel[i + 3] = Math.round(copertura * 255);
    }
  }
  return pixel;
}

function pezzo(tipo, dati) {
  const lunghezza = Buffer.alloc(4);
  lunghezza.writeUInt32BE(dati.length);
  const corpo = Buffer.concat([Buffer.from(tipo, 'latin1'), dati]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(zlib.crc32(corpo) >>> 0);
  return Buffer.concat([lunghezza, corpo, crc]);
}

function png(lato) {
  const pixel = disegna(lato);
  const righe = Buffer.alloc(lato * (lato * 4 + 1));
  for (let y = 0; y < lato; y += 1) pixel.copy(righe, y * (lato * 4 + 1) + 1, y * lato * 4, (y + 1) * lato * 4);
  const testa = Buffer.alloc(13);
  testa.writeUInt32BE(lato, 0);
  testa.writeUInt32BE(lato, 4);
  testa.writeUInt8(8, 8); // bit per canale
  testa.writeUInt8(6, 9); // RGBA
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), pezzo('IHDR', testa), pezzo('IDAT', zlib.deflateSync(righe, { level: 9 })), pezzo('IEND', Buffer.alloc(0))]);
}

/** Un .ico con più misure, ognuna un PNG (da Windows Vista in poi). */
export function ico(lati = [256, 48, 32]) {
  const immagini = lati.map((l) => ({ lato: l, dati: png(l) }));
  const testa = Buffer.alloc(6 + 16 * immagini.length);
  testa.writeUInt16LE(0, 0);
  testa.writeUInt16LE(1, 2);
  testa.writeUInt16LE(immagini.length, 4);
  let dove = testa.length;
  immagini.forEach((im, n) => {
    const o = 6 + n * 16;
    testa.writeUInt8(im.lato >= 256 ? 0 : im.lato, o);
    testa.writeUInt8(im.lato >= 256 ? 0 : im.lato, o + 1);
    testa.writeUInt16LE(1, o + 4);
    testa.writeUInt16LE(32, o + 6);
    testa.writeUInt32LE(im.dati.length, o + 8);
    testa.writeUInt32LE(dove, o + 12);
    dove += im.dati.length;
  });
  return Buffer.concat([testa, ...immagini.map((im) => im.dati)]);
}

if (process.argv[2]) {
  const file = path.resolve(process.argv[2]);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, ico());
  console.log(`icona scritta: ${file}`);
}
