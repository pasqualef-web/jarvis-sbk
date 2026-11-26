// La configurazione: un file solo (`config.json`, oppure l'esempio se la persona non l'ha ancora creato),
// controllato all'avvio con errori in italiano. Tutti i percorsi escono già assoluti.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ErroreJarvis } from './errori.mjs';

/** La cartella del progetto: quella sopra `lib/`. */
export const RADICE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Porte che il pannello non usa mai, perché su questa macchina possono essere di un altro assistente. */
export const PORTE_RISERVATE = [4977];

const DI_BASE = {
  nome: 'Jarvis SBK',
  persona: 'Tu',
  accento: '#22c55e',
  pannello: { porta: 4990 },
  cartellaDati: 'dati',
  giro: { minuti: 2, minutiPrimaRiunione: 30, giorniSilenzio: 7 },
  sbk: {
    finto: true,
    comando: ['node', 'sbk-finto/sbk.mjs'],
    cartellaDati: 'dati/sbk-data',
    tempoMassimoSecondi: 60,
  },
  taskManager: { tipo: 'file', file: 'esempio/task-manager.json' },
  cervello: { comando: ['claude'], argomenti: [] },
};

function sbagliato(cosa) {
  return new ErroreJarvis(`Configurazione: ${cosa}`, { codice: 2 });
}

function testo(valore, nome, massimo = 80) {
  if (typeof valore !== 'string' || !valore.trim()) throw sbagliato(`«${nome}» deve essere un testo non vuoto.`);
  if (valore.length > massimo) throw sbagliato(`«${nome}» è troppo lungo (al massimo ${massimo} caratteri).`);
  return valore.trim();
}

function intero(valore, nome, minimo, massimo) {
  if (!Number.isInteger(valore) || valore < minimo || valore > massimo) {
    throw sbagliato(`«${nome}» deve essere un numero intero fra ${minimo} e ${massimo}.`);
  }
  return valore;
}

function oggetto(valore, nome) {
  if (valore === undefined) return {};
  if (!valore || typeof valore !== 'object' || Array.isArray(valore)) throw sbagliato(`«${nome}» deve essere un gruppo di valori.`);
  return valore;
}

/**
 * Controlla una configurazione e la completa con i valori di base.
 * @param {object} grezzo quello che c'è nel file
 * @param {string} radice la cartella rispetto a cui si leggono i percorsi relativi
 */
export function normalizzaConfig(grezzo = {}, radice = RADICE) {
  const c = oggetto(grezzo, 'configurazione');
  const pannello = { ...DI_BASE.pannello, ...oggetto(c.pannello, 'pannello') };
  const giro = { ...DI_BASE.giro, ...oggetto(c.giro, 'giro') };
  const sbk = { ...DI_BASE.sbk, ...oggetto(c.sbk, 'sbk') };
  const taskManager = { ...DI_BASE.taskManager, ...oggetto(c.taskManager, 'taskManager') };
  const cervello = { ...DI_BASE.cervello, ...oggetto(c.cervello, 'cervello') };
  const assoluto = (p) => path.resolve(radice, p);
  const elencoDiTesti = (valore, nome, vuotoVaBene) => {
    if (!Array.isArray(valore) || (!vuotoVaBene && valore.length === 0) || valore.some((p) => typeof p !== 'string' || !p)) {
      throw sbagliato(`«${nome}» deve essere un elenco di testi${vuotoVaBene ? '' : ': il programma e i suoi primi argomenti'}.`);
    }
    return valore;
  };
  // «node» vuol dire lo stesso Node che sta girando; gli script con percorso relativo partono dalla radice.
  const comandoAssoluto = (pezzi) =>
    pezzi.map((pezzo, i) => {
      if (i === 0) return pezzo === 'node' ? process.execPath : pezzo;
      return /\.(mjs|js|cjs|py)$/.test(pezzo) && !path.isAbsolute(pezzo) ? assoluto(pezzo) : pezzo;
    });

  const accento = c.accento ?? DI_BASE.accento;
  if (typeof accento !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(accento)) {
    throw sbagliato('«accento» deve essere un colore scritto come #rrggbb.');
  }

  const porta = intero(pannello.porta, 'pannello.porta', 0, 65535);
  if (PORTE_RISERVATE.includes(porta)) {
    throw sbagliato(`la porta ${porta} è riservata a un altro assistente: scegline un'altra.`);
  }

  const comando = comandoAssoluto(elencoDiTesti(sbk.comando, 'sbk.comando', false));
  const comandoCervello = comandoAssoluto(elencoDiTesti(cervello.comando, 'cervello.comando', false));
  const argomentiCervello = elencoDiTesti(cervello.argomenti, 'cervello.argomenti', true);

  if (!['file', 'nessuno'].includes(taskManager.tipo)) {
    throw sbagliato('«taskManager.tipo» può essere «file» oppure «nessuno».');
  }

  return {
    radice,
    nome: testo(c.nome ?? DI_BASE.nome, 'nome', 40),
    persona: testo(c.persona ?? DI_BASE.persona, 'persona', 40),
    accento: accento.toLowerCase(),
    porta,
    cartellaDati: assoluto(testo(c.cartellaDati ?? DI_BASE.cartellaDati, 'cartellaDati', 400)),
    giro: {
      minuti: intero(giro.minuti, 'giro.minuti', 1, 1440),
      minutiPrimaRiunione: intero(giro.minutiPrimaRiunione, 'giro.minutiPrimaRiunione', 1, 240),
      giorniSilenzio: intero(giro.giorniSilenzio, 'giro.giorniSilenzio', 0, 365),
    },
    sbk: {
      finto: sbk.finto === true,
      comando,
      cartellaDati: assoluto(testo(sbk.cartellaDati, 'sbk.cartellaDati', 400)),
      tempoMassimoMs: intero(sbk.tempoMassimoSecondi, 'sbk.tempoMassimoSecondi', 1, 600) * 1000,
    },
    taskManager: {
      tipo: taskManager.tipo,
      file: taskManager.tipo === 'file' ? assoluto(testo(taskManager.file, 'taskManager.file', 400)) : null,
    },
    cervello: { comando: comandoCervello, argomenti: argomentiCervello },
  };
}

/**
 * Legge la configurazione dal disco: il file indicato, oppure `config.json`, oppure `config.esempio.json`.
 * @returns {{ config: object, file: string }}
 */
export function caricaConfig({ file, radice = RADICE } = {}) {
  const candidati = file
    ? [path.resolve(file)]
    : [path.join(radice, 'config.json'), path.join(radice, 'config.esempio.json')];
  for (const candidato of candidati) {
    let contenuto;
    try {
      contenuto = fs.readFileSync(candidato, 'utf8');
    } catch (errore) {
      if (errore.code === 'ENOENT') continue;
      throw sbagliato(`non riesco a leggere ${candidato}.`);
    }
    if (contenuto.charCodeAt(0) === 0xfeff) contenuto = contenuto.slice(1);
    let grezzo;
    try {
      grezzo = JSON.parse(contenuto);
    } catch {
      throw sbagliato(`${path.basename(candidato)} non è un JSON valido.`);
    }
    return { config: normalizzaConfig(grezzo, radice), file: candidato };
  }
  throw sbagliato(`non trovo ${candidati.map((c) => path.basename(c)).join(' né ')}.`);
}
