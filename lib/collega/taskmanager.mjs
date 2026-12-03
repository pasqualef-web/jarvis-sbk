// Il task manager come fonte dell'assistente installato: Wevion Task, attraverso il connettore MCP che la persona ha
// già registrato nel suo Claude Code (di solito «wevion», con il suo token).
//
// Il token non lo chiediamo e non lo copiamo: resta nella configurazione di Claude Code. Qui si guarda solo SE il
// connettore c'è (il nome e il tipo, mai l'indirizzo completo né le intestazioni) e lo si prova con
// `claude mcp list`, che controlla i connettori senza usare il piano Claude. I task li legge il cervello (la sessione
// del Claude Code della persona) agli ordini «fonti», con i soli strumenti di lettura, e li passa con
// `jarvis.mjs fonte task`: da lì finiscono nel riquadro dei task e nel riassunto del giorno.
//
// La scelta («collegato» o no) sta nella cartella dati (`task-manager.json`), non nella configurazione: un
// aggiornamento non la tocca, e chi la legge (pannello, cervello, gancio, comandi) la vede uguale con
// `applicaTaskManager`, chiamata da `caricaConfig`.
//
// Sola lettura garantita dal programma, in due punti:
// - gli strumenti che scrivono (`create_task`, `update_task`, `add_comment`, `delete_task`) vanno sempre in
//   «fonti.strumentiNegati»: Claude Code li nega dai permessi della sessione, e il gancio li nega per nome prima di
//   tutto il resto (lib/freno.mjs, `giudicaConnettore`);
// - passano solo quelli di lettura del connettore scelto (`list_tasks`, `get_task`, `config`, `team_workload`,
//   `list_releases`).

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { ErroreJarvis } from '../errori.mjs';
import { aggiornaJson, leggiJson } from '../file.mjs';

export const FILE_TASK_MANAGER = 'task-manager.json';

/** Wevion Task: il connettore, gli strumenti che leggono e quelli che scrivono (questi negati sempre). */
export const TASK_MANAGER = Object.freeze({
  nome: 'Task manager (Wevion Task)',
  prodotto: 'Wevion Task',
  server: 'wevion',
  host: 'tasks.wevion.ai',
  indirizzo: 'https://tasks.wevion.ai/api/mcp',
  lettura: Object.freeze(['list_tasks', 'get_task', 'config', 'team_workload', 'list_releases']),
  scrittura: Object.freeze(['create_task', 'update_task', 'add_comment', 'delete_task']),
});

/**
 * Gli strumenti che scrivono e che passano quando la persona accende «Aggiornare i miei task» (pagina «Cosa può fare»):
 * creare un task e aggiornare i suoi. `delete_task` (non si annulla) e `add_comment` (un commento a nome suo, che il
 * team legge) restano negati sempre.
 */
export const TASK_SCRIVIBILI = Object.freeze(['create_task', 'update_task']);

/**
 * Gli stati di Wevion Task tradotti in quelli del pannello. «Waiting» e gli stati «in uscita» (PR done, Stage, Prod)
 * sono fermi su qualcun altro: «in attesa». Valgono solo se la configurazione non ne dà una sua.
 */
export const STATI_TASK_MANAGER = Object.freeze({
  backlog: 'da fare',
  'to do': 'da fare',
  doing: 'in corso',
  waiting: 'in attesa',
  'pr done': 'in attesa',
  stage: 'in attesa',
  prod: 'in attesa',
  rilasciato: 'fatto',
  done: 'fatto',
});

/** Ogni quanto, al massimo, il cervello rilegge i task: cambiano lentamente, e ogni lettura usa il piano Claude. */
export const MINUTI_TASK = 30;

/** Il nome di un connettore come lo usano gli strumenti (`mcp__<nome>__…`): lettere, numeri, trattini. */
const NOME_SERVER = /^[A-Za-z0-9_-]{1,60}$/;

function oggetto(valore) {
  return valore && typeof valore === 'object' && !Array.isArray(valore) ? valore : null;
}

function riga(valore, massimo) {
  if (typeof valore !== 'string') return '';
  // eslint-disable-next-line no-control-regex
  const t = valore.replace(/[\x00-\x1f\x7f]/g, ' ').replace(/\s+/g, ' ').trim();
  return t.length > massimo ? `${t.slice(0, massimo - 1)}…` : t;
}

const istante = (valore) => (typeof valore === 'string' && !Number.isNaN(Date.parse(valore)) ? new Date(valore).toISOString() : null);
const unici = (lista) => [...new Set(lista)];

// ----- la scelta della persona, nella cartella dati ------------------------------------------------------------

/**
 * La scelta come sta nel file, pulita.
 * @returns {{ acceso: boolean, server: string|null, dal: string|null, prova: { quando: string, esito: string, messaggio: string }|null }}
 */
export function leggiSceltaTask(cartellaDati) {
  return sceltaPulita(cartellaDati ? leggiJson(path.join(cartellaDati, FILE_TASK_MANAGER), null) : null);
}

function sceltaPulita(dato) {
  const v = oggetto(dato);
  const server = typeof v?.server === 'string' && NOME_SERVER.test(v.server) ? v.server : null;
  const p = oggetto(v?.prova);
  const prova = p && istante(p.quando) && ['ok', 'manca', 'auth', 'errore'].includes(p.esito)
    ? { quando: istante(p.quando), esito: p.esito, messaggio: riga(p.messaggio, 400) }
    : null;
  return { acceso: v?.acceso === true && Boolean(server), server, dal: istante(v?.dal), prova };
}

/** Cambia la scelta sotto blocco. `cambia` riceve la scelta pulita e la modifica; torna la scelta salvata. */
export function salvaSceltaTask(cartellaDati, cambia) {
  if (!cartellaDati) throw new ErroreJarvis('Manca la cartella dei dati.', { http: 500 });
  const salvata = aggiornaJson(path.join(cartellaDati, FILE_TASK_MANAGER), {}, (prima) => {
    const scelta = sceltaPulita(prima);
    cambia(scelta);
    return sceltaPulita(scelta);
  });
  return sceltaPulita(salvata);
}

/**
 * Mette la scelta nella configurazione già letta (la cambia sul posto, come lib/aspetto.mjs fa con i nomi). Solo
 * nell'assistente installato: fuori, il task manager si sceglie nella configurazione. Si può chiamare di nuovo
 * dopo un cambio: riparte sempre dai valori della configurazione (`config.baseTask`).
 * - collegato: i task vengono dalle fonti (`taskManager.tipo` «fonti»), il connettore è fra quelli scelti, i suoi
 *   strumenti di lettura passano, gli stati si traducono (se la configurazione non dice niente), e il cervello rilegge
 *   al massimo ogni MINUTI_TASK minuti (`taskManager.minuti`; le letture del pannello restano a `fonti.minuti`);
 * - sempre: gli strumenti che scrivono di Wevion Task sono negati per nome.
 */
export function applicaTaskManager(config, scelta = leggiSceltaTask(config?.cartellaDati)) {
  if (!config?.installato || !config.fonti) return config;
  if (!config.baseTask) {
    config.baseTask = {
      taskManager: { ...config.taskManager },
      connettori: [...config.fonti.connettori],
      strumentiLettura: [...config.fonti.strumentiLettura],
      strumentiNegati: [...config.fonti.strumentiNegati],
      statiTask: { ...config.fonti.statiTask },
    };
  }
  const b = config.baseTask;
  const server = scelta?.acceso === true && NOME_SERVER.test(String(scelta.server ?? '')) ? scelta.server : null;
  // con «Aggiornare i miei task» acceso (pagina «Cosa può fare», lib/permessi.mjs) creare e aggiornare passano dal
  // freno; cancellare e commentare restano negati per nome sempre
  const scritture = config.permessi?.task?.acceso === true ? TASK_MANAGER.scrittura.filter((t) => !TASK_SCRIVIBILI.includes(t)) : TASK_MANAGER.scrittura;
  const negati = unici([TASK_MANAGER.server, ...(server ? [server] : [])]).flatMap((s) => scritture.map((t) => `mcp__${s}__${t}`));
  config.fonti.strumentiNegati = unici([...b.strumentiNegati, ...negati]);
  if (server) {
    // `minuti`: ogni quanto il giro chiede al cervello di rileggere i task (lib/giro.mjs). È suo: `fonti.minuti`
    // resta com'è, perché regola anche le letture del pannello (Slack, posta, calendario, strumenti).
    // `server`: il connettore su cui «Aggiornare i miei task» lascia scrivere (lib/freno.mjs)
    config.taskManager = { tipo: 'fonti', file: null, minuti: MINUTI_TASK, server };
    config.fonti.connettori = unici([...b.connettori, server]);
    config.fonti.strumentiLettura = unici([...b.strumentiLettura, ...TASK_MANAGER.lettura.map((t) => `mcp__${server}__${t}`)]);
    config.fonti.statiTask = Object.keys(b.statiTask).length ? { ...b.statiTask } : { ...STATI_TASK_MANAGER };
  } else {
    config.taskManager = { ...b.taskManager };
    config.fonti.connettori = [...b.connettori];
    config.fonti.strumentiLettura = [...b.strumentiLettura];
    config.fonti.statiTask = { ...b.statiTask };
  }
  return config;
}

// ----- il connettore nel Claude Code della persona ---------------------------------------------------------------

function hostDi(indirizzo) {
  try {
    return new URL(String(indirizzo)).host.toLowerCase();
  } catch {
    return '';
  }
}

/** Il file della configurazione di Claude Code: `~/.claude.json`, oppure dentro CLAUDE_CONFIG_DIR se c'è. */
export function fileClaudeJson({ ambiente = process.env, casa = os.homedir() } = {}) {
  return ambiente.CLAUDE_CONFIG_DIR ? path.join(ambiente.CLAUDE_CONFIG_DIR, '.claude.json') : path.join(casa, '.claude.json');
}

/**
 * C'è il connettore di Wevion Task nel Claude Code della persona? Guarda i connettori dell'utente e quelli della
 * cartella del cervello. Restituisce solo il nome e il tipo: l'indirizzo e le intestazioni (dove sta il token) non
 * escono da qui.
 * @param {{ ambiente?: object, casa?: string, cartella?: string }} [cosa] `cartella`: la cartella del cervello
 * @returns {{ trovato: boolean, server: string|null, tipo: string|null, nomeStrano?: string }}
 */
export function connettoreTask({ ambiente = process.env, casa = os.homedir(), cartella = null } = {}) {
  let dato = null;
  try {
    const file = fileClaudeJson({ ambiente, casa });
    // un file enorme non è una configurazione: non lo si legge
    if (fs.statSync(file).size <= 20 * 1024 * 1024) dato = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''));
  } catch {
    dato = null;
  }
  const progetti = oggetto(dato?.projects) ?? {};
  const chiavi = cartella ? unici([cartella, cartella.replace(/\\/g, '/'), cartella.replace(/\//g, '\\')]) : [];
  const gruppi = [oggetto(dato?.mcpServers), ...chiavi.map((k) => oggetto(oggetto(progetti[k])?.mcpServers))].filter(Boolean);
  let strano = null;
  for (const gruppo of gruppi) {
    for (const [nome, def] of Object.entries(gruppo)) {
      const d = oggetto(def);
      if (!d) continue;
      if (nome !== TASK_MANAGER.server && hostDi(d.url) !== TASK_MANAGER.host) continue;
      const tipo = typeof d.type === 'string' ? riga(d.type, 20).toLowerCase() : d.command ? 'stdio' : 'http';
      if (NOME_SERVER.test(nome)) return { trovato: true, server: nome, tipo };
      strano = riga(nome, 60);
    }
  }
  return strano ? { trovato: false, server: null, tipo: null, nomeStrano: strano } : { trovato: false, server: null, tipo: null };
}

/** Il comando che aggiunge il connettore a Claude Code: il token lo mette la persona al posto di <IL-TUO-TOKEN>. */
export const COMANDO_AGGIUNGI = `claude mcp add --scope user --transport http ${TASK_MANAGER.server} ${TASK_MANAGER.indirizzo} --header "Authorization: Bearer <IL-TUO-TOKEN>"`;

// sul Mac il comando si incolla nel Terminale
const SU_MAC = process.platform === 'darwin';

const FRASI = {
  ok: (s) => `Wevion Task risponde: il connettore «${s}» del tuo Claude Code è collegato.`,
  manca: () => `Nel tuo Claude Code non c'è il connettore di Wevion Task. Aggiungilo con il comando che trovi qui sotto (${SU_MAC ? 'nel Terminale' : 'in PowerShell'}, con il tuo token di Wevion Task al posto di <IL-TUO-TOKEN>), poi premi di nuovo «Prova il collegamento».`,
  auth: (s) => `Il connettore «${s}» c'è, ma Wevion Task non accetta il suo token (forse è scaduto o è stato tolto). Toglilo con «claude mcp remove ${s} --scope user», aggiungilo di nuovo con un token valido e riprova.`,
  errore: (s) => `Il connettore «${s}» c'è, ma adesso Wevion Task non risponde (forse manca la rete). Riprova fra qualche minuto.`,
  tempo: (s) => `Il controllo del connettore «${s}» non ha risposto entro un minuto: riprova fra poco.`,
  claude: () => 'Non riesco a far partire Claude Code su questo computer per controllare il connettore.',
  fallito: () => `Claude Code si è fermato con un errore mentre controllava i connettori. Apri ${SU_MAC ? 'il Terminale' : 'PowerShell'}, scrivi «claude mcp list» e guarda cosa dice, poi riprova.`,
};

/** Chiude un processo e quelli che ha fatto partire (su Windows chiudere solo il primo lascia vivi i connettori). */
function chiudiAlbero(figlio) {
  if (!figlio?.pid) return;
  try {
    if (process.platform === 'win32') execFile('taskkill', ['/PID', String(figlio.pid), '/T', '/F'], { windowsHide: true }, () => {});
    else figlio.kill('SIGKILL');
  } catch {
    // già chiuso
  }
}

/** Il connettore non c'è (o ha un nome che negli strumenti non si può usare): cosa fare, in parole semplici. */
export function fraseConnettoreMancante(connettore = {}) {
  return connettore.nomeStrano
    ? `Nel tuo Claude Code il connettore di Wevion Task si chiama «${riga(connettore.nomeStrano, 60)}»: con spazi o simboli nel nome non lo posso usare. Toglilo con «claude mcp remove» e aggiungilo di nuovo con il nome ${TASK_MANAGER.server} (il comando è qui sotto).`
    : FRASI.manca();
}

/**
 * Prova il connettore con `claude mcp list` (controlla tutti i connettori registrati, senza chiamare il modello: non
 * usa il piano). Dell'uscita si guarda solo la riga del connettore, e di quella solo lo stato: niente di quello che
 * Claude Code stampa finisce in un messaggio.
 * @param {object} cosa
 * @param {string} cosa.programma l'eseguibile di Claude Code: lo stesso del cervello («cervello.comando»)
 * @param {string[]} [cosa.primi] gli argomenti che vengono prima, sempre da «cervello.comando»
 * @param {string} cosa.server il nome del connettore
 * @param {string} [cosa.cartella] dove lanciarlo (la cartella del cervello)
 * @param {object} [cosa.ambiente]
 * @param {Function} [cosa.esegui] come `execFile` (nelle prove, uno finto)
 * @param {number} [cosa.tempoMs] allo scadere chiude Claude Code e quello che ha fatto partire
 * @param {number} [cosa.margineMs] se la risposta non arriva lo stesso (un connettore rimasto vivo che tiene aperta
 *   l'uscita), dopo questo margine risponde comunque: la prova non resta mai appesa
 * @returns {Promise<{ esito: 'ok'|'manca'|'auth'|'errore', messaggio: string }>}
 */
export function provaConnettoreTask({ programma, primi = [], server, cartella, ambiente = process.env, esegui = execFile, tempoMs = 60000, margineMs = 5000 }) {
  return new Promise((risolvi) => {
    if (!programma) {
      risolvi({ esito: 'errore', messaggio: FRASI.claude() });
      return;
    }
    let finito = false;
    let scaduto = false;
    let figlio = null;
    let scadenza = null;
    let ultima = null;
    const resolve = (esito) => {
      if (finito) return;
      finito = true;
      clearTimeout(scadenza);
      clearTimeout(ultima);
      risolvi(esito);
    };
    scadenza = setTimeout(() => {
      scaduto = true;
      chiudiAlbero(figlio);
      ultima = setTimeout(() => resolve({ esito: 'errore', messaggio: FRASI.tempo(server) }), margineMs);
      ultima.unref?.();
    }, tempoMs);
    scadenza.unref?.();
    const quandoRisponde = (errore, uscita) => {
      const righe = String(uscita ?? '').split(/\r?\n/);
      const prefisso = `${server}:`;
      const sua = righe.find((r) => r.trim().startsWith(prefisso));
      if (!sua) {
        if (scaduto || errore?.killed || errore?.signal) resolve({ esito: 'errore', messaggio: FRASI.tempo(server) });
        else if (errore && errore.code === 'ENOENT') resolve({ esito: 'errore', messaggio: FRASI.claude() });
        // uscito con un errore senza dire niente del connettore: non vuol dire che manca (il file l'ha appena trovato)
        else if (errore) resolve({ esito: 'errore', messaggio: FRASI.fallito() });
        else resolve({ esito: 'manca', messaggio: FRASI.manca() });
        return;
      }
      // lo stato sta dopo l'ultimo « - »: «✓ Connected», «✗ Failed to connect», «⚠ Needs authentication»
      const stato = sua.slice(sua.lastIndexOf(' - ') + 3).toLowerCase();
      if (/\bconnected\b/.test(stato) && !/fail|not connected/.test(stato)) resolve({ esito: 'ok', messaggio: FRASI.ok(server) });
      else if (/auth|unauthori[sz]ed|401|403/.test(stato)) resolve({ esito: 'auth', messaggio: FRASI.auth(server) });
      else resolve({ esito: 'errore', messaggio: FRASI.errore(server) });
    };
    try {
      figlio = esegui(programma, [...primi, 'mcp', 'list'], { cwd: cartella ?? undefined, env: ambiente, windowsHide: true, maxBuffer: 4 * 1024 * 1024, encoding: 'utf8' }, quandoRisponde);
    } catch {
      resolve({ esito: 'errore', messaggio: FRASI.claude() });
    }
  });
}
