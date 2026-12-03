// Le regole delle immagini della chat, senza DOM e senza rete: quali file si prendono (dai primi byte), i limiti, le
// frasi che dicono perché no, e le miniature nei messaggi per viste.js. Le usano la pagina (immagini.js, viste.js) e il
// server (lib/immagini.mjs), che rifà tutti i controlli da sé.

export const MASSIMO_IMMAGINI = 4;
export const MASSIMO_BYTE_IMMAGINE = 10 * 1024 * 1024;
export const MASSIMO_BYTE_MESSAGGIO = 20 * 1024 * 1024;
/** Le immagini della chat si tengono 30 giorni, poi si tolgono (lib/immagini.mjs). */
export const GIORNI_IMMAGINI = 30;
/** I tipi che si prendono: estensione del file salvato → tipo. */
export const TIPI_IMMAGINE = Object.freeze({ png: 'image/png', jpg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' });
/** Il nome che il pannello dà a un'immagine: 24 lettere minuscole e cifre a caso. */
export const ID_IMMAGINE = /^[a-z0-9]{24}$/;
export const ACCETTA = 'image/png,image/jpeg,image/gif,image/webp';

/**
 * Il tipo di un'immagine dai suoi primi byte (almeno 12): `png`, `jpg`, `gif`, `webp`, oppure `null`. Il nome e il
 * tipo dichiarato non contano: un file rinominato in .png resta quello che è.
 * @param {Uint8Array} b
 */
export function tipoDaiByte(b) {
  if (!b || typeof b.length !== 'number') return null;
  const da = (i, ...valori) => valori.every((v, n) => b[i + n] === v);
  if (b.length >= 8 && da(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'png';
  if (b.length >= 3 && da(0, 0xff, 0xd8, 0xff)) return 'jpg';
  // GIF87a o GIF89a
  if (b.length >= 6 && da(0, 0x47, 0x49, 0x46, 0x38) && (b[4] === 0x37 || b[4] === 0x39) && b[5] === 0x61) return 'gif';
  // RIFF….WEBP
  if (b.length >= 12 && da(0, 0x52, 0x49, 0x46, 0x46) && da(8, 0x57, 0x45, 0x42, 0x50)) return 'webp';
  return null;
}

/** Una grandezza in MB, come la legge una persona: «12,3 MB». */
export function mb(byte) {
  const n = Math.max(0, Number(byte) || 0) / (1024 * 1024);
  return `${n.toLocaleString('it-IT', { maximumFractionDigits: 1 })} MB`;
}

/** Il nome di un file per una frase: corto e senza caratteri di controllo. */
export function nomeCorto(nome) {
  const pulito = String(nome ?? '').replace(/[\u0000-\u001f\u007f-\u009f]/g, '').trim();
  if (!pulito) return '';
  return pulito.length > 60 ? `${pulito.slice(0, 57)}…` : pulito;
}

const chi = (nome) => (nomeCorto(nome) ? `«${nomeCorto(nome)}»` : 'Questo file');

/** Perché un file non si prende: con le foto dell'iPhone (HEIC) e i disegni SVG si dice cosa fare. */
export function fraseNonImmagine(nome, tipoDichiarato = '') {
  const t = `${String(tipoDichiarato).toLowerCase()} ${String(nome ?? '').toLowerCase()}`;
  if (/hei[cf]/.test(t)) return `${chi(nome)} è una foto HEIC: non la prendo. Mandala come JPEG o PNG (sul Mac: aprila con Anteprima, poi Esporta), oppure fai uno screen.`;
  if (/svg/.test(t)) return `${chi(nome)} è un disegno SVG: non lo prendo. Mandalo come PNG, oppure fai uno screen.`;
  return `${chi(nome)} non è un'immagine che prendo: vanno bene PNG, JPEG, GIF e WebP.`;
}

export const fraseTroppe = () => `Al massimo ${MASSIMO_IMMAGINI} immagini per messaggio.`;
/** Quanto pesa, oltre un limite: «più di 10 MB» quando arrotondato sembrerebbe uguale al limite. */
const oltre = (byte, limite) => (mb(byte) === mb(limite) ? `più di ${mb(limite)}` : mb(byte));
export const fraseTroppoGrande = (nome, byte) => `${chi(nome)} pesa ${oltre(byte, MASSIMO_BYTE_IMMAGINE)}: il massimo è ${mb(MASSIMO_BYTE_IMMAGINE)} per immagine.`;
export const fraseMessaggioGrande = (byte) => `Insieme le immagini pesano ${oltre(byte, MASSIMO_BYTE_MESSAGGIO)}: il massimo è ${mb(MASSIMO_BYTE_MESSAGGIO)} per messaggio. Togline qualcuna.`;

/**
 * Decide se un'immagine si può aggiungere a quelle già scelte. `byte` è la grandezza, `tipo` quello letto dai primi
 * byte. Restituisce la frase che dice perché no, oppure null.
 */
export function motivoDelNo({ gia = [], nome, byte, tipo, tipoDichiarato = '' }) {
  if (gia.length >= MASSIMO_IMMAGINI) return fraseTroppe();
  if (!tipo) return fraseNonImmagine(nome, tipoDichiarato);
  if (!(byte > 0)) return `${chi(nome)} è vuoto.`;
  if (byte > MASSIMO_BYTE_IMMAGINE) return fraseTroppoGrande(nome, byte);
  const totale = gia.reduce((s, i) => s + (i.byte || 0), 0) + byte;
  if (totale > MASSIMO_BYTE_MESSAGGIO) return fraseMessaggioGrande(totale);
  return null;
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/**
 * Le miniature di un messaggio della chat, per viste.js: un pulsante per immagine, vuoto. L'immagine la mette dentro
 * collegaImmagini (la chiede al server con il token): `data-esterno` dice al ridisegno di non toccare quello che c'è dentro.
 */
export function immaginiNelMessaggio(m) {
  const lista = (Array.isArray(m?.immagini) ? m.immagini : []).filter((i) => i && ID_IMMAGINE.test(String(i.id)));
  if (!lista.length) return '';
  const tante = lista.length > 1;
  return `<div class="chat-immagini" data-k="immagini">${lista.map((i, n) =>
    `<button type="button" class="chat-immagine" data-immagine="${esc(i.id)}" data-k="${esc(i.id)}" data-esterno ` +
    `aria-label="${tante ? `Immagine ${n + 1} di ${lista.length}: aprila grande` : 'Immagine: aprila grande'}" title="Apri l'immagine"></button>`).join('')}</div>`;
}
