// Il cervello dell'assistente installato: la sessione del Claude Code di chi lo usa, accesa e spenta dalla pagina.
//
// - «Accendi il cervello» apre una finestra di terminale con `node cervello/sessione.mjs` (lo stesso lanciatore del
//   kit da terminale, con tutti i freni: le regole di cervello/, il gancio, i permessi), con il Node
//   dell'installazione davanti nel PATH, perché il gancio e i comandi del cervello (`node ../jarvis.mjs …`) lo
//   trovino. La sessione usa l'account con cui la persona è entrata in Claude Code su questo PC: il suo piano.
// - «Spegni il cervello» scrive una richiesta nella cartella dati; la sessione la guarda ogni secondo e mezzo,
//   chiude Claude Code e la sua finestra si chiude. Si spegne anche chiudendo la finestra.
//
// Si accende solo se Claude Code c'è ed è collegato (la persona è entrata con il suo account). Se è collegato lo chiede
// a Claude Code stesso (`claude auth status`, con l'ambiente con cui partirà il cervello: non usa il piano), perché sul
// Mac il login sta nel Portachiavi e nessun file lo dice; solo se Claude Code non risponde si guardano i file
// (`claudeCodeQui`, come su Windows).

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { RADICE } from './config.mjs';
import { ErroreJarvis } from './errori.mjs';
import { leggiJson, scriviJson } from './file.mjs';
import { trovaProgramma } from './programmi.mjs';

/** La richiesta di spegnimento del cervello, nella cartella dati. */
export const FILE_SPEGNI_CERVELLO = 'cervello-spegni.json';

/** Perché il cervello non è partito (oggi: Claude Code non collegato), scritto dalla sessione nella cartella dati. */
export const FILE_PROBLEMA_CERVELLO = 'cervello-problema.json';

/**
 * Claude Code su questo PC: c'è (nel PATH, oppure dove lo mette l'installazione ufficiale, `~/.local/bin`) ed è
 * collegato secondo i file (le credenziali dell'account ci sono, nella cartella di `CLAUDE_CONFIG_DIR` se l'ambiente la
 * dice). Non lancia niente. Sul Mac i file non bastano (il login sta nel Portachiavi, e l'account resta scritto anche a
 * login scaduto): la risposta vera la dà `claudeCodePronto`, che lo chiede a Claude Code.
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
  return { trovato: Boolean(programma), programma, collegato: Boolean(programma) && collegatoDaiFile(casa, ambiente) };
}

function eFile(file) {
  try {
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
}

/**
 * Entrato con un account, secondo i file: le credenziali di Claude Code, oppure l'account scritto nella sua
 * configurazione. Con `CLAUDE_CONFIG_DIR` stanno tutte e due in quella cartella (come in lib/collega/taskmanager.mjs).
 */
function collegatoDaiFile(casa, ambiente = {}) {
  const cartella = typeof ambiente.CLAUDE_CONFIG_DIR === 'string' && ambiente.CLAUDE_CONFIG_DIR ? ambiente.CLAUDE_CONFIG_DIR : null;
  if (eFile(path.join(cartella ?? path.join(casa, '.claude'), '.credentials.json'))) return true;
  try {
    const dato = JSON.parse(fs.readFileSync(path.join(cartella ?? casa, '.claude.json'), 'utf8').replace(/^\uFEFF/, ''));
    return Boolean(dato?.oauthAccount && typeof dato.oauthAccount === 'object');
  } catch {
    return false;
  }
}

/** Chiude un processo e quelli che ha fatto partire (su Windows chiudere solo il primo lascia vivi i figli). */
function chiudiAlbero(figlio) {
  if (!figlio?.pid) return;
  try {
    if (process.platform === 'win32') execFile('taskkill', ['/PID', String(figlio.pid), '/T', '/F'], { windowsHide: true }, () => {});
    else figlio.kill('SIGKILL');
  } catch {
    // già chiuso
  }
}

/**
 * Il login di Claude Code, chiesto a Claude Code: `claude auth status` (risponde in JSON, non chiama il modello e non
 * usa il piano). Va lanciato con l'ambiente con cui partirà il cervello: `CLAUDE_CONFIG_DIR` dice quale account.
 * Della risposta si guardano solo `loggedIn`, `loginExpiresAt` e `email` (per dire alla persona con quale account è
 * entrata): niente di quello che stampa finisce altrove.
 * @param {object} cosa
 * @param {string} cosa.programma l'eseguibile di Claude Code (quello di «cervello.comando»)
 * @param {string[]} [cosa.primi] gli argomenti che vengono prima, sempre da «cervello.comando»
 * @param {object} [cosa.ambiente]
 * @param {string} [cosa.cartella] da dove lanciarlo
 * @param {Function} [cosa.esegui] come `execFile` (nelle prove, uno finto)
 * @param {number} [cosa.tempoMs]
 * @param {Date} [cosa.adesso]
 * @returns {Promise<{ collegato: boolean|null, motivo: 'ok'|'mai'|'scaduto'|'sconosciuto', email?: string }>} `null`: Claude Code non
 *   ha dato una risposta che si capisce (una versione vecchia, un errore, troppo tempo)
 */
export function loginClaudeCode({ programma, primi = [], ambiente = process.env, cartella, esegui = execFile, tempoMs = 10000, adesso = new Date() }) {
  return new Promise((risolvi) => {
    const sconosciuto = { collegato: null, motivo: 'sconosciuto' };
    if (!programma) {
      risolvi(sconosciuto);
      return;
    }
    let finito = false;
    let figlio = null;
    const resolve = (esito) => {
      if (finito) return;
      finito = true;
      clearTimeout(scadenza);
      risolvi(esito);
    };
    // non si stacca (niente unref): chi aspetta la risposta deve averla, anche se Claude Code non risponde mai
    const scadenza = setTimeout(() => {
      chiudiAlbero(figlio);
      resolve(sconosciuto);
    }, tempoMs);
    try {
      // senza login esce con 1, ma la risposta in JSON c'è lo stesso: conta quella
      figlio = esegui(programma, [...primi, 'auth', 'status', '--json'], { cwd: cartella ?? undefined, env: ambiente, windowsHide: true, maxBuffer: 1024 * 1024, encoding: 'utf8' }, (_errore, uscita) => {
        resolve(capisciLogin(uscita, adesso));
      });
      figlio?.stdin?.end?.();
    } catch {
      resolve(sconosciuto);
    }
  });
}

/** Un indirizzo email da mostrare: solo se ha la forma di un indirizzo, corto e su una riga. */
function emailDa(valore) {
  return typeof valore === 'string' && valore.length <= 200 && /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(valore) ? valore : null;
}

/** La risposta di `claude auth status --json`, capita. Funzione pura. */
export function capisciLogin(uscita, adesso = new Date()) {
  const testo = String(uscita ?? '');
  const inizio = testo.indexOf('{');
  const fine = testo.lastIndexOf('}');
  let dato = null;
  try {
    dato = inizio >= 0 && fine > inizio ? JSON.parse(testo.slice(inizio, fine + 1)) : null;
  } catch {
    dato = null;
  }
  if (!dato || typeof dato.loggedIn !== 'boolean') return { collegato: null, motivo: 'sconosciuto' };
  if (!dato.loggedIn) return { collegato: false, motivo: 'mai' };
  const scade = Date.parse(dato.loginExpiresAt ?? '');
  const email = emailDa(dato.email);
  if (Number.isFinite(scade) && scade <= adesso.getTime()) return { collegato: false, motivo: 'scaduto', ...(email ? { email } : {}) };
  return { collegato: true, motivo: 'ok', ...(email ? { email } : {}) };
}

/**
 * Claude Code per il cervello: c'è, e la persona è entrata con il suo account? Trova il programma come lo trova la
 * sessione del cervello (`cervello.comando`, poi `~/.local/bin`) e chiede il login a Claude Code con l'ambiente del
 * cervello. Se Claude Code non dà una risposta che si capisce, vale quello che dicono i file (com'era prima).
 * @param {object} cosa
 * @param {string[]} [cosa.comando] «cervello.comando» della configurazione
 * @param {object} [cosa.ambiente] l'ambiente con cui parte il cervello (cervello/sessione.mjs, `ambientePulito`)
 * @returns {Promise<{ trovato: boolean, programma: string|null, collegato: boolean, motivo: string, daClaude: boolean, email?: string }>}
 */
export async function claudeCodePronto({ comando = ['claude'], ambiente = process.env, casa, sistema = process.platform, cartella, esegui, adesso = new Date() } = {}) {
  const [nome, ...primi] = comando;
  const casaVera = casa ?? ((sistema === 'win32' ? ambiente.USERPROFILE : ambiente.HOME) || os.homedir());
  let programma = null;
  try {
    programma = trovaProgramma(nome, { ambiente, piattaforma: sistema });
  } catch {
    programma = null;
  }
  const qui = claudeCodeQui({ ambiente, casa: casaVera, sistema });
  if (!programma && nome === 'claude') programma = qui.programma;
  if (!programma) return { trovato: false, programma: null, collegato: false, motivo: 'mai', daClaude: false };
  const login = await loginClaudeCode({ programma, primi, ambiente, cartella, esegui, adesso });
  if (login.collegato === null) {
    const daiFile = collegatoDaiFile(casaVera, ambiente);
    return { trovato: true, programma, collegato: daiFile, motivo: daiFile ? 'ok' : 'mai', daClaude: false };
  }
  return { trovato: true, programma, collegato: login.collegato, motivo: login.motivo, daClaude: true, ...(login.email ? { email: login.email } : {}) };
}

/**
 * Il comando per entrare con l'account che userà il cervello: `claude`, con davanti la cartella dell'account se la
 * configurazione la dà (`cervello.ambiente.CLAUDE_CONFIG_DIR`).
 */
export function comandoPerEntrare(suoAmbiente = {}, sistema = process.platform) {
  const cartella = typeof suoAmbiente?.CLAUDE_CONFIG_DIR === 'string' && suoAmbiente.CLAUDE_CONFIG_DIR ? suoAmbiente.CLAUDE_CONFIG_DIR : null;
  if (!cartella) return 'claude';
  if (sistema === 'win32') return `$env:CLAUDE_CONFIG_DIR = '${cartella.replace(/'/g, "''")}'; claude`;
  return `CLAUDE_CONFIG_DIR='${cartella.replace(/'/g, "'\\''")}' claude`;
}

/**
 * Cosa dire quando Claude Code non è collegato: il motivo e il gesto, in parole semplici.
 * @param {{ motivo?: string }} claude
 * @param {{ terminale: string, comando?: string, dopo?: string }} come `terminale`: «il Terminale» o «PowerShell»
 */
export function fraseNonCollegato(claude, { terminale, comando = 'claude', dopo = 'poi riprova' }) {
  const scrivi = comando === 'claude' ? 'scrivi claude' : `scrivi ${comando}`;
  if (claude?.motivo === 'scaduto') {
    return `Il login di Claude Code è scaduto: apri ${terminale}, ${scrivi}, entra di nuovo con il tuo account (comando /login), ${dopo}.`;
  }
  return `Claude Code c'è ma non sei ancora entrato con il tuo account: apri ${terminale}, ${scrivi}, entra, ${dopo}.`;
}

/**
 * Il cervello si è chiuso senza aver mai lavorato (nessun segno di vita dall'accensione) e senza che nessuno l'abbia
 * spento: quasi sempre alla prima domanda di Claude Code nella sua finestra, «Is this a project you created or one you
 * trust?», dove il cursore parte su «No, exit» e basta Invio per chiuderlo. Le parole inglesi sono quelle dello schermo.
 * @param {{ installato?: boolean }} come nell'assistente installato si riaccende dalla pagina
 */
export function fraseNonPartito({ installato = false } = {}) {
  const dopo = installato ? 'Premi di nuovo «Accendi il cervello»' : 'Riaccendilo';
  return 'Il cervello si è chiuso prima di cominciare. Il motivo più probabile: alla domanda di Claude Code «Is this a ' +
    'project you created or one you trust?» è stato scelto «No, exit» (il cursore parte lì: basta Invio), oppure la sua ' +
    `finestra è stata chiusa. ${dopo} e, se te lo chiede, scegli «Yes, I trust this folder»: freccia giù, poi Invio.`;
}

/** Il cervello non è partito: lo scrive la sessione, la pagina lo mostra subito. */
export function segnaProblemaCervello(cartellaDati, { motivo, testo }, adesso = new Date()) {
  scriviJson(path.join(cartellaDati, FILE_PROBLEMA_CERVELLO), { quando: adesso.toISOString(), motivo, testo });
}

/** Perché il cervello non è partito l'ultima volta, se l'ha scritto la sessione: `null` altrimenti. */
export function problemaCervello(cartellaDati) {
  const dato = leggiJson(path.join(cartellaDati, FILE_PROBLEMA_CERVELLO), null);
  if (!dato || typeof dato.testo !== 'string' || !dato.testo) return null;
  return { quando: typeof dato.quando === 'string' ? dato.quando : null, motivo: typeof dato.motivo === 'string' ? dato.motivo : 'errore', testo: dato.testo.slice(0, 600) };
}

export function togliProblemaCervello(cartellaDati) {
  fs.rmSync(path.join(cartellaDati, FILE_PROBLEMA_CERVELLO), { force: true });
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
  // una richiesta di spegnimento rimasta da prima spegnerebbe subito la sessione nuova; il problema dell'ultima volta
  // lo riscrive la sessione, se c'è ancora
  togliRichiestaSpegnimento(config.cartellaDati);
  togliProblemaCervello(config.cartellaDati);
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
