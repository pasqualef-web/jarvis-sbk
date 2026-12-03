// L'account di Claude Code dell'assistente installato: quale usa il cervello e come lo si cambia da un'altra sessione.
//
// Il cervello parte con l'account scritto in «cervello.ambiente.CLAUDE_CONFIG_DIR» della configurazione; senza, con
// quello di serie di Claude Code (~/.claude). Chi usa Claude Code con un'altra cartella (le sessioni di Orca, un
// terminale con CLAUDE_CONFIG_DIR) dice a quella sessione la frase che mostra la pagina, con dentro il comando
// `--usa-questo-claude`: il comando prende l'account di QUELLA sessione dal suo ambiente, chiede a Claude Code se è
// collegato (`claude auth status --json`: non chiama il modello e non usa il piano) e lo scrive nella configurazione.
// L'assistente acceso se ne accorge da solo (pannello/server.mjs rilegge solo quella voce quando il file cambia).
//
// Cosa NON fa, mai: scrivere dentro le cartelle degli account di Claude (le guarda solo `claude auth status`), stampare
// token o il contenuto delle credenziali, toccare altre voci della configurazione. Il cervello dell'assistente non lo
// può lanciare: se nell'ambiente c'è il segno della sua sessione si ferma (come la porta MCP), e il freno lo nega per
// nome (lib/freno.mjs).

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { RADICE, normalizzaConfig } from './config.mjs';
import { loginClaudeCode } from './accensione.mjs';
import { scriviJson } from './file.mjs';
import { trovaProgramma } from './programmi.mjs';
import { ambientePulito } from '../cervello/sessione.mjs';

/** Il nome dell'opzione, uguale nell'app per Mac e nello script del kit. */
export const OPZIONE = '--usa-questo-claude';

/** La frase da dire a un'altra sessione di Claude Code, prima del comando. */
export const FRASE_ALTRA_SESSIONE = 'Fai in modo che l\'Assistente AI usi il Claude che stiamo usando: lancia';

/** La cartella dell'account di una sessione: `CLAUDE_CONFIG_DIR` del suo ambiente, oppure `null` (quello di serie). */
export function cartellaDellaSessione(ambiente = process.env) {
  const valore = typeof ambiente?.CLAUDE_CONFIG_DIR === 'string' ? ambiente.CLAUDE_CONFIG_DIR.trim() : '';
  return valore ? path.resolve(valore) : null;
}

/** Come si mostra una cartella dell'account: con ~ al posto della casa; `null` = quello di serie. */
export function nomeCartella(cartella, casa = os.homedir()) {
  if (!cartella) return '~/.claude, quello di serie';
  const rel = path.relative(casa, cartella);
  return rel && !rel.startsWith('..') && !path.isAbsolute(rel) ? `~/${rel.split(path.sep).join('/')}` : cartella;
}

/** Il segno del cervello di questo assistente: con questo nell'ambiente il comando non parte (come mcp/porta.mjs). */
function dalCervello(ambiente) {
  return Object.keys(ambiente ?? {}).some((k) => /^JARVIS_SBK_(SESSIONE|CONFIG)$/i.test(k) && ambiente[k] !== undefined);
}

function eCartella(p) {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
}

/**
 * Il testo da copiare in un'altra sessione di Claude Code: la frase e il comando, con il percorso vero
 * dell'installazione. Sul Mac l'app stessa (`…/Assistente AI.app/Contents/MacOS/AssistenteAI --usa-questo-claude`),
 * se il Node del pannello è quello dentro l'app; altrove il Node e lo script del kit, con la cartella dell'assistente.
 * @param {{ node?: string, radice?: string, casa?: string, sistema?: string }} [cosa]
 */
export function testoPerAltraSessione({ node = process.execPath, radice = RADICE, casa = process.env.JARVIS_SBK_CASA, sistema = process.platform } = {}) {
  const app = sistema === 'darwin' ? /^(.*?\.app)\/Contents\/Helpers\/node$/.exec(node ?? '')?.[1] : null;
  if (app) return `${FRASE_ALTRA_SESSIONE} "${app}/Contents/MacOS/AssistenteAI" ${OPZIONE}`;
  const script = path.join(radice, 'usa-questo-claude.mjs');
  const conCasa = casa ? ` --casa "${casa}"` : '';
  if (sistema === 'win32') return `${FRASE_ALTRA_SESSIONE} & "${node}" "${script}"${conCasa}`;
  return `${FRASE_ALTRA_SESSIONE} "${node}" "${script}"${conCasa}`;
}

/**
 * Il comando: l'account di questa sessione diventa quello del cervello dell'assistente in `casa`.
 * @param {object} cosa
 * @param {string} cosa.casa la cartella dell'assistente (config.json e dati)
 * @param {object} [cosa.ambiente] l'ambiente della sessione che lo lancia
 * @param {Function} [cosa.esegui] come `execFile` (nelle prove, uno finto)
 * @param {Date} [cosa.adesso]
 * @param {string} [cosa.casaUtente] per mostrare i percorsi con ~
 * @returns {Promise<{ ok: boolean, frase: string, cartella?: string|null, email?: string }>}
 */
export async function usaQuestoClaude({ casa, ambiente = process.env, esegui = execFile, adesso = new Date(), casaUtente = os.homedir() }) {
  const no = (frase) => ({ ok: false, frase: `Non fatto: ${frase}` });
  if (dalCervello(ambiente)) {
    return no('l\'account di Claude Code dell\'assistente non lo cambia il suo cervello. Lancialo da un\'altra sessione di Claude Code, quella con l\'account che vuoi usare.');
  }
  if (!casa || !path.isAbsolute(casa)) return no('non so dov\'è l\'Assistente AI (manca la sua cartella).');
  const file = path.join(casa, 'config.json');
  let grezzo;
  try {
    grezzo = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''));
  } catch (e) {
    return no(e?.code === 'ENOENT' ? `non trovo l'Assistente AI installato in ${nomeCartella(casa, casaUtente)}.` : 'la configurazione dell\'Assistente AI non si legge.');
  }
  if (!grezzo || typeof grezzo !== 'object' || grezzo.installato !== true) return no(`in ${nomeCartella(casa, casaUtente)} non c'è un Assistente AI installato.`);

  const cartella = cartellaDellaSessione(ambiente);
  const nome = nomeCartella(cartella, casaUtente);
  if (cartella && !eCartella(cartella)) return no(`la cartella dell'account di questa sessione (${nome}) non c'è.`);

  // lo stesso ambiente con cui partirà il cervello, con questo account al posto di quello scritto
  const suo = { ...(grezzo.cervello?.ambiente && typeof grezzo.cervello.ambiente === 'object' ? grezzo.cervello.ambiente : {}) };
  delete suo.CLAUDE_CONFIG_DIR;
  if (cartella) suo.CLAUDE_CONFIG_DIR = cartella;
  const pulito = ambientePulito(ambiente, file, suo);
  const comando = Array.isArray(grezzo.cervello?.comando) && typeof grezzo.cervello.comando[0] === 'string' ? grezzo.cervello.comando : ['claude'];
  const [nomeProgramma, ...primi] = comando;
  let programma = null;
  try {
    programma = trovaProgramma(nomeProgramma, { ambiente: pulito });
  } catch {
    programma = null;
  }
  if (!programma && nomeProgramma === 'claude') {
    const locale = path.join(casaUtente, '.local', 'bin', process.platform === 'win32' ? 'claude.exe' : 'claude');
    try {
      if (fs.statSync(locale).isFile()) programma = locale;
    } catch {
      // non c'è
    }
  }
  if (!programma) return no('non trovo Claude Code su questo computer.');

  const login = await loginClaudeCode({ programma, primi, ambiente: pulito, cartella: eCartella(path.join(RADICE, 'cervello')) ? path.join(RADICE, 'cervello') : undefined, esegui, adesso });
  if (login.collegato === null) return no('Claude Code non ha risposto alla domanda sul login: riprova fra un momento.');
  if (!login.collegato) {
    return no(login.motivo === 'scaduto'
      ? `il login di questo account di Claude Code (${nome}) è scaduto: entra di nuovo con /login, poi rilancia.`
      : `con questo account di Claude Code (${nome}) non sei ancora entrato: entra con /login, poi rilancia.`);
  }

  const prima = typeof grezzo.cervello?.ambiente?.CLAUDE_CONFIG_DIR === 'string' ? grezzo.cervello.ambiente.CLAUDE_CONFIG_DIR : null;
  const chi = login.email ? `${login.email} (${nome})` : nome;
  if ((prima ? path.resolve(prima) : null) === cartella) {
    return { ok: true, frase: `Fatto: l'Assistente AI usava già questo Claude Code, ${chi}.`, cartella, ...(login.email ? { email: login.email } : {}) };
  }
  const nuovo = { ...grezzo, cervello: { ...(grezzo.cervello ?? {}), ambiente: suo } };
  try {
    normalizzaConfig(nuovo, RADICE);
  } catch {
    return no('con questo account la configurazione dell\'Assistente AI non sarebbe più valida: non l\'ho toccata.');
  }
  scriviJson(file, nuovo);
  return { ok: true, frase: `Fatto: l'Assistente AI ora usa il Claude Code di ${chi}. Se è acceso se ne accorge da solo in pochi secondi.`, cartella, ...(login.email ? { email: login.email } : {}) };
}

/** Solo la voce dell'account, riletta dal file della configurazione: `undefined` se il file non si legge o non va. */
export function accountNellaConfigurazione(file) {
  let grezzo;
  try {
    grezzo = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''));
  } catch {
    return undefined;
  }
  const ambiente = grezzo?.cervello?.ambiente;
  if (ambiente !== undefined && (!ambiente || typeof ambiente !== 'object' || Array.isArray(ambiente))) return undefined;
  const valore = ambiente?.CLAUDE_CONFIG_DIR;
  if (valore === undefined) return null;
  if (typeof valore !== 'string' || !valore || valore.length > 1000 || /[\r\n\0]/.test(valore)) return undefined;
  return valore;
}
