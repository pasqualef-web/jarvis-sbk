// Il cervello dell'assistente installato: la sessione del Claude Code di chi lo usa, accesa e spenta dalla pagina.
//
// - «Accendi il cervello» apre una finestra di terminale con `node cervello/sessione.mjs` (lo stesso lanciatore del
//   kit da terminale, con tutti i freni: le regole di cervello/, il gancio, i permessi), con il Node
//   dell'installazione davanti nel PATH, perché il gancio e i comandi del cervello (`node ../jarvis.mjs …`) lo
//   trovino. La sessione usa l'account con cui la persona è entrata in Claude Code su questo PC: il suo piano.
// - «Spegni il cervello» scrive una richiesta nella cartella dati; la sessione la guarda ogni secondo e mezzo,
//   chiude Claude Code e la sua finestra si chiude. Si spegne anche chiudendo la finestra.
//
// Si accende solo se Claude Code c'è ed è collegato (la persona è entrata con il suo account): lo dice `claudeCodeQui`.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { RADICE } from './config.mjs';
import { ErroreJarvis } from './errori.mjs';
import { scriviJson } from './file.mjs';
import { trovaProgramma } from './programmi.mjs';

/** La richiesta di spegnimento del cervello, nella cartella dati. */
export const FILE_SPEGNI_CERVELLO = 'cervello-spegni.json';

/**
 * Claude Code su questo PC: c'è (nel PATH, oppure dove lo mette l'installazione ufficiale per Windows,
 * `~/.local/bin`) ed è collegato (le credenziali dell'account ci sono). Non lancia niente: guarda i file.
 * @param {{ ambiente?: object, casa?: string, sistema?: string }} [cosa]
 * @returns {{ trovato: boolean, programma: string|null, collegato: boolean }}
 */
export function claudeCodeQui({ ambiente = process.env, casa = os.homedir(), sistema = process.platform } = {}) {
  let programma = null;
  try {
    programma = trovaProgramma('claude', { ambiente, piattaforma: sistema });
  } catch {
    programma = null;
  }
  if (!programma) {
    const locale = path.join(casa, '.local', 'bin', sistema === 'win32' ? 'claude.exe' : 'claude');
    if (eFile(locale)) programma = locale;
  }
  return { trovato: Boolean(programma), programma, collegato: Boolean(programma) && collegato(casa) };
}

function eFile(file) {
  try {
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
}

/** Entrato con un account: il file delle credenziali di Claude Code, oppure l'account scritto nella sua configurazione. */
function collegato(casa) {
  if (eFile(path.join(casa, '.claude', '.credentials.json'))) return true;
  try {
    const dato = JSON.parse(fs.readFileSync(path.join(casa, '.claude.json'), 'utf8'));
    return Boolean(dato?.oauthAccount && typeof dato.oauthAccount === 'object');
  } catch {
    return false;
  }
}

/** L'ambiente della finestra del cervello: il Node dell'installazione davanti nel PATH, e la configurazione. */
export function ambienteDelCervello(ambiente, { node = process.execPath, fileConfig, sistema = process.platform } = {}) {
  const sep = sistema === 'win32' ? ';' : ':';
  const nome = Object.keys(ambiente).find((k) => k.toLowerCase() === 'path') ?? 'PATH';
  const pulito = { ...ambiente };
  const prima = String(ambiente[nome] ?? '');
  for (const k of Object.keys(pulito)) if (k.toLowerCase() === 'path') delete pulito[k];
  pulito[nome] = [path.dirname(node), prima].filter(Boolean).join(sep);
  if (fileConfig) pulito.JARVIS_SBK_CONFIG = fileConfig;
  return pulito;
}

/**
 * Apre la finestra con la sessione del cervello. Torna appena la finestra è partita.
 * @param {object} cosa
 * @param {object} cosa.config la configurazione (serve il nome, per il titolo della finestra)
 * @param {string} cosa.fileConfig il file della configurazione: la sessione legge la stessa
 * @param {Function} cosa.apriTerminale lib/terminale.mjs (nelle prove, uno finto)
 * @param {object} [cosa.ambiente]
 * @param {string} [cosa.node] il Node con cui lanciare la sessione (di base questo, quello dell'installazione)
 */
export async function accendiCervello({ config, fileConfig, apriTerminale, ambiente = process.env, node = process.execPath }) {
  if (!fileConfig) throw new ErroreJarvis('Non so quale configurazione dare al cervello.', { http: 500 });
  // una richiesta di spegnimento rimasta da prima spegnerebbe subito la sessione nuova
  togliRichiestaSpegnimento(config.cartellaDati);
  return apriTerminale({
    comando: [node, path.join('cervello', 'sessione.mjs')],
    cartella: RADICE,
    titolo: `${config.nome} - cervello`,
    finale: null,
    ambiente: ambienteDelCervello(ambiente, { node, fileConfig }),
  });
}

/** Chiede alla sessione del cervello di spegnersi (la guarda lei, vedi cervello/sessione.mjs). */
export function chiediSpegnimentoCervello(cartellaDati, adesso = new Date()) {
  scriviJson(path.join(cartellaDati, FILE_SPEGNI_CERVELLO), { quando: adesso.toISOString() });
}

/** Vero se qualcuno ha chiesto di spegnere il cervello. */
export function spegnimentoCervelloChiesto(cartellaDati) {
  return fs.existsSync(path.join(cartellaDati, FILE_SPEGNI_CERVELLO));
}

export function togliRichiestaSpegnimento(cartellaDati) {
  fs.rmSync(path.join(cartellaDati, FILE_SPEGNI_CERVELLO), { force: true });
}
