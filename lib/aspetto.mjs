// Le scelte di aspetto della persona: il nome dell'assistente e il suo, i colori, l'icona, la home a riquadri, a che
// punto è il benvenuto. Stanno in `aspetto.json`, nella cartella dati di chi usa il pannello: mai nel kit, mai nella
// configurazione (che il cervello può leggere). Le regole e gli elenchi sono in pannello/pubblico/aspetto.js, gli
// stessi per la pagina e per il server.
//
// Qui: leggere e salvare le scelte (controllate una per una, con errori in italiano), portarle nella configurazione
// che usa il resto del programma (il nome dell'assistente e il tuo), e scrivere l'icona del collegamento sul Desktop
// quando l'installabile ne ha messo uno.

import fs from 'node:fs';
import path from 'node:path';
import { ErroreJarvis } from './errori.mjs';
import { aggiornaJson, leggiJson } from './file.mjs';
import { FORME, PALETTE, PASSI_DEL_BENVENUTO, TEMI, aspettoPieno, erroreHome, homePulita, immagineBuona, istanteBuono, nomePulito } from '../pannello/pubblico/aspetto.js';

const FILE = 'aspetto.json';

function sbagliato(frase) {
  return new ErroreJarvis(frase, { http: 400 });
}

/** Le scelte salvate, così come sono nel file (`{}` se non ce ne sono). */
export function leggiScelte(cartellaDati) {
  const dato = leggiJson(path.join(cartellaDati, FILE), {});
  return dato && typeof dato === 'object' && !Array.isArray(dato) ? dato : {};
}

/** I valori di base della configurazione, prima che le scelte della persona li cambino. */
export function baseDi(config) {
  return config.base ?? { nome: config.nome, persona: config.persona, accento: config.accento };
}

/**
 * Porta nella configurazione il nome dell'assistente e quello della persona scelti nel pannello, tenendo da parte
 * i valori di prima (`config.base`). Così chi usa `config.nome` e `config.persona` (la chat, «chi sa cosa», chi c'è in
 * una riunione) vede le scelte, in ogni processo.
 */
export function applicaAspetto(config, scelte = leggiScelte(config.cartellaDati)) {
  const base = baseDi(config);
  config.base = base;
  const pieno = aspettoPieno(scelte, base);
  config.nome = pieno.assistente;
  config.persona = pieno.persona || base.persona;
  return pieno;
}

/**
 * Controlla i cambi mandati dalla pagina e li somma alle scelte di prima. Un campo che non va bene ferma tutto, con
 * una frase che dice cosa correggere: meglio che salvare a metà. Funzione pura.
 * @returns {object} le scelte nuove, intere
 */
export function controllaCambi(prima, cambi) {
  if (!cambi || typeof cambi !== 'object' || Array.isArray(cambi)) throw sbagliato('Le scelte devono essere un gruppo di valori.');
  const ammessi = ['assistente', 'persona', 'tema', 'accento', 'icona', 'home', 'benvenuto', 'ico'];
  const fuori = Object.keys(cambi).find((k) => !ammessi.includes(k));
  if (fuori) throw sbagliato(`Non conosco la scelta «${fuori}».`);
  const dopo = { ...prima };
  for (const campo of ['assistente', 'persona']) {
    if (!(campo in cambi)) continue;
    const valore = cambi[campo];
    if (valore === '' || valore === null) {
      delete dopo[campo];
      continue;
    }
    const pulito = nomePulito(valore);
    if (!pulito) throw sbagliato('Un nome può avere lettere, numeri, spazi, punti, apostrofi e trattini, e comincia con una lettera o un numero (al massimo 30 caratteri).');
    dopo[campo] = pulito;
  }
  if ('tema' in cambi) {
    if (!TEMI[cambi.tema]) throw sbagliato('Il tema può essere «scuro» oppure «chiaro».');
    dopo.tema = cambi.tema;
  }
  if ('accento' in cambi) {
    if (!PALETTE.some((p) => p.id === cambi.accento)) throw sbagliato(`Il colore può essere uno di questi: ${PALETTE.map((p) => p.nome.toLowerCase()).join(', ')}.`);
    dopo.accento = cambi.accento;
  }
  if ('icona' in cambi) {
    const i = cambi.icona;
    if (!i || typeof i !== 'object' || Array.isArray(i)) throw sbagliato('L\'icona deve dire la forma oppure l\'immagine.');
    const nuova = { ...(prima.icona && typeof prima.icona === 'object' ? prima.icona : {}) };
    if ('forma' in i) {
      if (!FORME.some((f) => f.id === i.forma)) throw sbagliato(`La forma può essere una di queste: ${FORME.map((f) => f.nome.toLowerCase()).join(', ')}.`);
      nuova.forma = i.forma;
    }
    if ('immagine' in i) {
      if (i.immagine === null) delete nuova.immagine;
      else if (!immagineBuona(i.immagine)) throw sbagliato('L\'immagine deve essere un PNG, un WebP o un JPEG piccolo: la pagina la rimpicciolisce da sola, riprova.');
      else nuova.immagine = i.immagine;
    }
    dopo.icona = nuova;
  }
  if ('home' in cambi) {
    const h = cambi.home;
    if (!h || typeof h !== 'object') throw sbagliato('La home deve avere l\'elenco dei riquadri.');
    // ogni riquadro con la sua casella e la sua misura, dentro la griglia, senza toccarsi (una home nel modo della
    // 0.1.1, solo tipo e misura, va bene: si mette sulla griglia come la mostrava la 0.1.1)
    const errore = erroreHome(h.riquadri);
    if (errore) throw sbagliato(errore);
    dopo.home = { composta: true, riquadri: homePulita(h.riquadri) };
  }
  if ('benvenuto' in cambi) {
    const b = cambi.benvenuto;
    if (!b || typeof b !== 'object') throw sbagliato('Il benvenuto deve dire se è fatto o chiuso.');
    dopo.benvenuto = { ...(prima.benvenuto ?? {}), ...(typeof b.fatto === 'boolean' ? { fatto: b.fatto } : {}), ...(typeof b.chiuso === 'boolean' ? { chiuso: b.chiuso } : {}) };
    // il passo raggiunto e l'ora della ricerca di questo benvenuto: `null` li toglie
    if ('passo' in b) {
      if (b.passo === null) delete dopo.benvenuto.passo;
      else if (PASSI_DEL_BENVENUTO.includes(b.passo)) dopo.benvenuto.passo = b.passo;
      else throw sbagliato('Non conosco questo passo del benvenuto.');
    }
    if ('ricerca' in b) {
      if (b.ricerca === null) delete dopo.benvenuto.ricerca;
      else if (istanteBuono(b.ricerca)) dopo.benvenuto.ricerca = b.ricerca;
      else throw sbagliato('L\'ora della ricerca del benvenuto non è un\'ora.');
    }
  }
  delete dopo.ico;
  return dopo;
}

/** Salva i cambi nelle scelte (con il blocco fra processi) e restituisce le scelte nuove. */
export function salvaScelte(cartellaDati, cambi) {
  let nuove = null;
  aggiornaJson(path.join(cartellaDati, FILE), {}, (prima) => {
    nuove = controllaCambi(prima && typeof prima === 'object' && !Array.isArray(prima) ? prima : {}, cambi);
    return nuove;
  });
  return nuove;
}

// ───────────────────────────── l'icona del collegamento sul Desktop ─────────────────────────────

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const MASSIMO_PNG = 256 * 1024;

/** Un PNG in un file .ico (da Windows Vista in poi un'icona può contenere un PNG così com'è). */
export function pngInIco(png) {
  if (!Buffer.isBuffer(png) || png.length < 24 || !png.subarray(0, 8).equals(PNG) || png.length > MASSIMO_PNG) throw sbagliato('L\'icona per il Desktop deve essere un PNG.');
  const larghezza = png.readUInt32BE(16);
  const altezza = png.readUInt32BE(20);
  if (larghezza < 16 || larghezza > 256 || altezza !== larghezza) throw sbagliato('L\'icona per il Desktop deve essere quadrata, da 16 a 256 pixel.');
  const testa = Buffer.alloc(6 + 16);
  testa.writeUInt16LE(0, 0); // riservato
  testa.writeUInt16LE(1, 2); // icona
  testa.writeUInt16LE(1, 4); // un'immagine sola
  testa.writeUInt8(larghezza === 256 ? 0 : larghezza, 6);
  testa.writeUInt8(altezza === 256 ? 0 : altezza, 7);
  testa.writeUInt8(0, 8); // niente tavolozza
  testa.writeUInt8(0, 9);
  testa.writeUInt16LE(1, 10); // piani
  testa.writeUInt16LE(32, 12); // bit per pixel
  testa.writeUInt32LE(png.length, 14);
  testa.writeUInt32LE(22, 18); // dove comincia il PNG
  return Buffer.concat([testa, png]);
}

/** Il file .ico dal PNG che la pagina ha disegnato (un `data:image/png;base64,…`). Se non va bene, ferma tutto. */
export function icoDaPagina(dataUrl) {
  const m = typeof dataUrl === 'string' ? /^data:image\/png;base64,([A-Za-z0-9+/]+=*)$/.exec(dataUrl) : null;
  if (!m) throw sbagliato('L\'icona per il Desktop deve essere un PNG.');
  return pngInIco(Buffer.from(m[1], 'base64'));
}

/**
 * Riscrive il file dell'icona usato dal collegamento sul Desktop (`config.icona`, lo mette l'installabile) con l'icona
 * già pronta (`icoDaPagina`). Senza `config.icona` non scrive niente.
 * @returns {boolean} vero se l'ha scritto
 */
export function scriviIconaDesktop(config, ico) {
  if (!config.icona || !Buffer.isBuffer(ico)) return false;
  const temporaneo = `${config.icona}.nuova`;
  fs.mkdirSync(path.dirname(config.icona), { recursive: true });
  fs.writeFileSync(temporaneo, ico);
  fs.renameSync(temporaneo, config.icona);
  return true;
}
