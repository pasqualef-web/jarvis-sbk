// SBK incluso nell'assistente installato sul Mac: l'app si porta dentro il codice di SBK (a un commit fissato, con la
// sua licenza MIT) e un Python suo con i pacchetti che servono alle letture e agli stadi gratuiti (mac/sbk-incluso.sh).
// Chi installa ha SBK acceso dal primo avvio, senza Docker, Homebrew o Python.
//
// In configurazione c'è solo `"sbk": { "incluso": true, "cartellaDati": "<cartella dell'assistente>/sbk" }` (la scrive
// `avvia.mjs --installato`). Al caricamento (`applicaSbkIncluso`, da lib/config.mjs) diventa SBK vero:
// - le letture (`lookup`, `tasks`, `decay`) e la preparazione girano con il Python dell'app nel recinto del Mac
//   (lib/sbk/mac.mjs, sbk-mac/recinto.sb): niente rete, scritture solo nella cartella dati di SBK, nessun altro
//   programma, nessuna chiave;
// - la preparazione la fa il giro: la prima volta appena le fonti hanno dato qualcosa, poi una volta al giorno
//   (lib/sbk/automatica.mjs); a mano con «Prepara adesso» in Collega.
// Se l'app non porta SBK (il Mac Intel, Windows, una prova senza app) o la persona l'ha spento in Collega, resta
// `tipo: 'nessuno'`: come prima, mai il sostituto di prova con i dati di esempio.
//
// L'interruttore e l'email che la persona scrive nel benvenuto stanno in `sbk-incluso.json` nella cartella dati di
// Jarvis (non nella configurazione, come le altre scelte del pannello).

import fs from 'node:fs';
import path from 'node:path';
import { leggiJson, scriviJson } from '../file.mjs';
import { SANDBOX, argomentiRecinto, preparaCartelle } from './mac.mjs';

const FILE_SCELTA = 'sbk-incluso.json';
const EMAIL = /^[^\s<>@,;|]+@[^\s<>@,;|]+\.[^\s<>@,;|]+$/;

/**
 * Il Python e il codice di SBK dentro l'app, se ci sono: `<app>/Contents/Resources/sbk-incluso/{python,sbk}`, accanto
 * al Node dell'app (`<app>/Contents/Helpers/node`). Solo sul Mac. `JARVIS_SBK_INCLUSO` (un percorso assoluto con
 * dentro `python/` e `sbk/` come nell'app) serve alle prove e a chi sviluppa.
 * @returns {{ base: string, python: string, codice: string } | null}
 */
export function sbkNellApp({ execPath = process.execPath, ambiente = process.env, piattaforma = process.platform } = {}) {
  if (piattaforma !== 'darwin') return null;
  const scelta = ambiente.JARVIS_SBK_INCLUSO;
  const base = typeof scelta === 'string' && path.isAbsolute(scelta)
    ? scelta
    : path.join(path.dirname(path.dirname(execPath)), 'Resources', 'sbk-incluso');
  const python = path.join(base, 'python', 'bin', 'python3');
  const codice = path.join(base, 'sbk');
  if (!fs.existsSync(python) || !fs.existsSync(path.join(codice, 'tools', 'sbk_cli.py')) || !fs.existsSync(SANDBOX)) return null;
  return { base, python, codice };
}

/** La scelta della persona: SBK acceso (di base) o spento, e l'email scritta nel benvenuto. */
export function leggiSceltaSbk(cartellaDati) {
  const s = cartellaDati ? leggiJson(path.join(cartellaDati, FILE_SCELTA), null) : null;
  const email = typeof s?.email === 'string' && EMAIL.test(s.email.trim().toLowerCase()) ? s.email.trim().toLowerCase() : null;
  return { acceso: s?.acceso !== false, email, dal: typeof s?.dal === 'string' ? s.dal : null };
}

/** Scrive la scelta (solo i campi dati), tenendo gli altri. */
export function scriviSceltaSbk(cartellaDati, cambia, adesso = new Date()) {
  const prima = leggiSceltaSbk(cartellaDati);
  const dopo = { acceso: prima.acceso, email: prima.email, dal: prima.dal };
  if (typeof cambia.acceso === 'boolean' && cambia.acceso !== prima.acceso) {
    dopo.acceso = cambia.acceso;
    dopo.dal = adesso.toISOString();
  }
  if (cambia.email !== undefined) dopo.email = cambia.email;
  scriviJson(path.join(cartellaDati, FILE_SCELTA), dopo);
  return leggiSceltaSbk(cartellaDati);
}

/** Vero se SBK ha già fatto una preparazione (le persone riconosciute): prima non ha dati da dare. */
export function sbkHaDati(config) {
  return Boolean(config?.sbk?.cartellaDati) && fs.existsSync(path.join(config.sbk.cartellaDati, 'enriched', 'contacts-merged.parquet'));
}

/** Vero se è un'email che SBK accetta. */
export function emailValida(valore) {
  return typeof valore === 'string' && valore.length <= 200 && EMAIL.test(valore.trim().toLowerCase());
}

/**
 * Accende SBK incluso, se la configurazione lo chiede e l'app lo porta, oppure lo lascia spento (`tipo: 'nessuno'`).
 * Si può richiamare: riparte sempre dalla configurazione scritta (`config.baseSbk`). La usa lib/config.mjs al
 * caricamento e il pannello quando la persona accende o spegne la memoria.
 * @param {object} config configurazione normalizzata
 * @param {{ scelta?: object, nellApp?: object|null }} [opzioni] per le prove
 */
export function applicaSbkIncluso(config, { scelta, nellApp } = {}) {
  if (!config?.installato || !config.sbk?.incluso) return config;
  if (!config.baseSbk) config.baseSbk = { ...config.sbk };
  const base = config.baseSbk;
  const trovato = nellApp === undefined ? sbkNellApp() : nellApp;
  const acceso = (scelta ?? leggiSceltaSbk(config.cartellaDati)).acceso;
  if (!trovato || !acceso) {
    config.sbk = { ...base, incluso: true, disponibile: Boolean(trovato), spento: !acceso };
    return config;
  }
  const cartellaDati = base.cartellaDati;
  try {
    preparaCartelle(cartellaDati);
  } catch {
    // se la cartella non si crea, lo dirà la prima lettura
  }
  const sbkCli = path.join(trovato.codice, 'tools', 'sbk_cli.py');
  config.sbk = {
    ...base,
    incluso: true,
    disponibile: true,
    spento: false,
    tipo: 'comando',
    finto: false,
    contratto: 'cli',
    // le letture girano nel recinto del Mac, come la preparazione (lib/sbk/mac.mjs)
    comando: [SANDBOX, ...argomentiRecinto({ cartellaDati, python: trovato.python, leggi: [trovato.codice] }, [trovato.python, sbkCli])],
    recinto: 'mac',
    config: path.join(cartellaDati, 'sbk.config.json'),
    contenitore: {
      motore: 'mac',
      python: trovato.python,
      repo: trovato.codice,
      // una volta al giorno, dall'inizio dell'orario di lavoro (la prima appena le fonti hanno dato qualcosa)
      ogniGiorno: config.fonti?.orario?.dalle ?? '09:00',
      immagine: null,
      immagineScelta: false,
      nome: 'jarvis-sbk-prepara',
      docker: null,
    },
  };
  return config;
}

/** Vero se `sbk` è la scelta «senza SBK» che l'assistente installato scriveva al primo avvio fino alla 0.3.1. */
export function eLaSceltaDiPrima(sbk) {
  return Boolean(sbk) && typeof sbk === 'object' && !Array.isArray(sbk) && Object.keys(sbk).length === 1 && sbk.tipo === 'nessuno';
}

/** Quello che l'assistente installato sul Mac scrive per SBK nella sua configurazione. */
export function sbkPerInstallato(casa) {
  return { incluso: true, cartellaDati: path.join(casa, 'sbk') };
}
