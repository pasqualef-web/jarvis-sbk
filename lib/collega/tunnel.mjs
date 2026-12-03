// Il tunnel del database, a richiesta. Il database spesso si raggiunge solo con un tunnel acceso su questo computer
// (per esempio `aws ssm start-session … AWS-StartPortForwardingSessionToRemoteHost`, porta locale 15432). Tenerlo
// acceso a mano vuol dire che quando lo si chiude la scheda del database dà errore.
//
// Qui la persona scrive, dalla pagina «Collega» (scheda del Database), il comando che apre il suo tunnel. Sta nella
// cartella dei dati come le altre scelte (`db-tunnel.json`): il cervello non lo legge e non lo scrive (il freno gli nega
// la cartella dei dati), i comandi di Jarvis non hanno un verbo per cambiarlo, un adattamento «su misura» nemmeno.
//
// Chi lo lancia è SOLO il pannello (`creaGestoreTunnel`, dentro il processo del server), mai il cervello:
// - quando serve una lettura (la prova e «Rileggi» del pannello; `db "SELECT…"` del cervello, che prima chiede al
//   pannello di aprirlo con POST /api/tunnel) e la porta del database non risponde;
// - senza shell: il comando si spezza in parole con un lettore stretto (`paroleDelTunnel`), e i caratteri della shell
//   (`;`, `|`, `&`, `>`, `<`, `$`, `` ` ``, a capo) lo fanno rifiutare già nella pagina;
// - aspetta che la porta risponda (al massimo 30 secondi), poi la lettura parte;
// - lo chiude dopo 5 minuti senza letture, e sempre quando il pannello si spegne (con tutti i programmi che ha
//   lanciato: il tunnel di AWS ne lancia un secondo);
// - se si ferma o non apre la porta, la scheda dice perché con l'ultima riga del programma, senza segreti;
// - uno solo alla volta: due letture che arrivano insieme aspettano lo stesso tunnel.
// Niente password dentro il comando: la pagina lo dice e rifiuta le parole che le somigliano. Le chiavi il programma
// le prende dai suoi file (per esempio il profilo di AWS).

import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { ErroreJarvis } from '../errori.mjs';
import { leggiJson, scriviJson } from '../file.mjs';
import { trovaProgramma } from '../programmi.mjs';

export const FILE_TUNNEL = 'db-tunnel.json';
/** Quanto si aspetta che il tunnel apra la porta. */
export const ATTESA_MS = 30000;
/** Dopo quanto tempo senza letture il tunnel si chiude. */
export const INATTIVITA_MS = 5 * 60000;
const PASSO_MS = 250;
const MASSIMO_TESTO = 1000;
const MASSIMO_PAROLE = 40;
const MASSIMO_USCITA = 4000;

// ----- il comando: un programma e i suoi argomenti, senza shell ---------------------------------------------------

/** I caratteri della shell: senza shell non servono, e chi li scrive si aspetta una shell che qui non c'è. */
const DELLA_SHELL = /[;|&<>$`\r\n\0]/;
/** Parole che somigliano a una password o a una chiave: nel comando non vanno. */
const SEGRETI_NEL_COMANDO = /pass(?:word|wd)|\bpass\b|pgpass|\bpwd\b|token|secret|credential|api[-_]?key|access[-_]?key|private[-_]?key|authorization|bearer|\b(?:AKIA|ASIA)[0-9A-Z]{12,}/i;
/** Programmi che lanciano altri comandi (shell, involucri) o fanno altro: il tunnel è un programma solo. */
const PROGRAMMI_NO = new Set([
  'sh', 'bash', 'zsh', 'fish', 'dash', 'ksh', 'csh', 'tcsh', 'env', 'sudo', 'su', 'doas', 'osascript', 'open', 'xargs',
  'nohup', 'nice', 'timeout', 'caffeinate', 'script', 'exec', 'eval', 'command', 'builtin', 'time', 'arch', 'stdbuf',
  'unbuffer', 'watch', 'launchctl', 'crontab', 'at', 'batch', 'cmd', 'powershell', 'pwsh', 'wscript', 'cscript', 'start',
  'rm', 'mv', 'cp', 'dd', 'chmod', 'chown', 'kill', 'pkill', 'killall', 'shutdown', 'reboot', 'defaults',
]);
/** Gli interpreti vanno bene con un file, non con del codice scritto lì (`python -c`, `node -e`…). */
const INTERPRETI = [
  [/^python[\d.]*$/, /^-c$|^-[A-Za-z]*c$/],
  [/^(node|nodejs|deno|bun)$/, /^(-e|--eval|-p|--print)(=|$)/],
  [/^(perl|ruby)$/, /^-[A-Za-z]*[eE]$/],
  [/^php$/, /^-r$/],
];

/**
 * Spezza il comando in parole come farebbe una shell semplice: spazi fra le parole, virgolette semplici e doppie per
 * tenere insieme una parola con spazi (dentro valgono alla lettera). Niente caratteri della shell. `~/` all'inizio di
 * una parola è la cartella utente. Restituisce le parole, oppure un ErroreJarvis (400) che dice cosa non va.
 */
export function paroleDelTunnel(testo, { casa = os.homedir() } = {}) {
  const t = typeof testo === 'string' ? testo.trim() : '';
  if (!t) throw new ErroreJarvis('Scrivi il comando che apre il tunnel, oppure lascia vuoto.', { http: 400 });
  if (t.length > MASSIMO_TESTO) throw new ErroreJarvis(`Il comando del tunnel è troppo lungo (al massimo ${MASSIMO_TESTO} caratteri).`, { http: 400 });
  const carattere = t.match(DELLA_SHELL);
  if (carattere) {
    const quale = /[\r\n]/.test(carattere[0]) ? 'un a capo' : carattere[0] === '\0' ? 'un carattere nascosto' : `«${carattere[0]}»`;
    throw new ErroreJarvis(`Nel comando del tunnel c'è ${quale}: lo lancio senza shell, quindi un comando solo, senza ; | & > < $ \` e senza andare a capo.`, { http: 400 });
  }
  if (SEGRETI_NEL_COMANDO.test(t)) {
    throw new ErroreJarvis('Niente password, token o chiavi dentro il comando del tunnel: il programma le deve prendere dai suoi file (per esempio il profilo di AWS con --profile).', { http: 400 });
  }
  const parole = [];
  let parola = '';
  let dentro = '';
  let iniziata = false;
  for (const c of t) {
    if (dentro) {
      if (c === dentro) dentro = '';
      else parola += c;
    } else if (c === '"' || c === "'") {
      dentro = c;
      iniziata = true;
    } else if (/\s/.test(c)) {
      if (iniziata) parole.push(parola);
      parola = '';
      iniziata = false;
    } else {
      parola += c;
      iniziata = true;
    }
  }
  if (dentro) throw new ErroreJarvis('Nel comando del tunnel una virgoletta si apre e non si chiude.', { http: 400 });
  if (iniziata) parole.push(parola);
  if (parole.length > MASSIMO_PAROLE) throw new ErroreJarvis(`Il comando del tunnel ha troppe parole (al massimo ${MASSIMO_PAROLE}).`, { http: 400 });
  const espanse = parole.map((p) => (p === '~' ? casa : p.startsWith('~/') ? path.join(casa, p.slice(2)) : p));
  const [programma, ...argomenti] = espanse;
  const nomeSemplice = /^[A-Za-z0-9._+-]+$/.test(programma);
  if (!nomeSemplice && !path.isAbsolute(programma) && !/^[A-Za-z]:[\\/]/.test(programma)) {
    throw new ErroreJarvis('Il comando del tunnel comincia con il programma, scritto per nome (aws, ssh, cloudflared…) o con il percorso intero (/usr/local/bin/aws).', { http: 400 });
  }
  const base = path.basename(programma.replace(/\\/g, '/')).toLowerCase().replace(/\.(exe|cmd|bat|com|ps1)$/, '');
  if (PROGRAMMI_NO.has(base)) {
    throw new ErroreJarvis(`Il tunnel non si apre con «${base}»: scrivi direttamente il programma del tunnel (aws, ssh, cloudflared…), senza shell e senza programmi che ne lanciano altri.`, { http: 400 });
  }
  for (const [interprete, codice] of INTERPRETI) {
    if (interprete.test(base) && argomenti.some((a) => codice.test(a))) {
      throw new ErroreJarvis(`Con «${base}» il tunnel parte da un file, non da codice scritto nel comando.`, { http: 400 });
    }
  }
  return espanse;
}

// ----- la scelta della persona, nella cartella dei dati ------------------------------------------------------------

/** Il comando salvato: `{ comando, cambiato }` oppure `null`. Un file rovinato vale come nessun comando. */
export function leggiTunnel(cartellaDati) {
  const dato = leggiJson(path.join(cartellaDati, FILE_TUNNEL), null);
  if (!dato || typeof dato !== 'object' || typeof dato.comando !== 'string' || !dato.comando.trim()) return null;
  return { comando: dato.comando.trim(), cambiato: typeof dato.cambiato === 'string' ? dato.cambiato : null };
}

/** Salva il comando (controllato), oppure lo toglie se è vuoto. Torna il comando salvato o `null`. */
export function salvaTunnel(cartellaDati, testo, adesso = new Date()) {
  const t = typeof testo === 'string' ? testo.trim() : '';
  const file = path.join(cartellaDati, FILE_TUNNEL);
  if (!t) {
    fs.rmSync(file, { force: true });
    return null;
  }
  paroleDelTunnel(t);
  scriviJson(file, { comando: t, cambiato: adesso.toISOString() });
  return { comando: t, cambiato: adesso.toISOString() };
}

// ----- i segreti fuori dai messaggi -------------------------------------------------------------------------------

/**
 * Una riga d'errore del programma del tunnel, pulita per la pagina: niente chiavi di AWS, niente `chiave=valore` con
 * nomi da segreto, niente stringhe lunghe che sembrano token, niente utente:password negli indirizzi. Al massimo 300
 * caratteri.
 */
export function senzaSegretiTunnel(testo) {
  // eslint-disable-next-line no-control-regex
  let t = String(testo ?? '').replace(/\x1b\[[0-9;]*[A-Za-z]/g, '').replace(/[\x00-\x1f\x7f]+/g, ' ');
  t = t.replace(/\b(?:AKIA|ASIA)[0-9A-Z]{12,}\b/g, '[nascosto]');
  t = t.replace(/\b(bearer|basic)\s+[^\s"']+/gi, '$1 [nascosto]');
  t = t.replace(/([\w.-]*(?:pass(?:word|wd)?|pwd|token|secret|session|credential|signature|api[-_]?key|access[-_]?key|private[-_]?key|authorization)[\w.-]*["']?\s*[:=]\s*)("[^"]*"|'[^']*'|[^\s,;&]+)/gi, '$1[nascosto]');
  t = t.replace(/(\/\/)[^\s/@]+:[^\s/@]+@/g, '$1[nascosto]@');
  t = t.replace(/[A-Za-z0-9+/_=-]{32,}/g, '[nascosto]');
  t = t.replace(/\s+/g, ' ').trim();
  return t.length > 300 ? `${t.slice(0, 300)}…` : t;
}

/** L'ultima riga che dice qualcosa nell'uscita del programma (prima gli errori). */
function ultimaRiga(uscita) {
  const righe = String(uscita ?? '').split(/\r?\n/).map((r) => r.trim()).filter(Boolean);
  return senzaSegretiTunnel(righe.at(-1) ?? '');
}

// ----- la porta -----------------------------------------------------------------------------------------------------

/** L'indirizzo del database è questo computer? Solo lì un tunnel locale serve a qualcosa. */
export function indirizzoLocale(indirizzo) {
  const a = String(indirizzo ?? '').toLowerCase();
  return a === 'localhost' || a === '::1' || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(a);
}

/** Risponde qualcuno su questa porta? Un tentativo di collegamento, chiuso subito. */
export function portaRisponde(indirizzo, porta, { connetti = net.connect, tempoMs = 1000 } = {}) {
  return new Promise((risolvi) => {
    let finito = false;
    const presa = connetti({ host: indirizzo, port: porta });
    const fine = (valore) => {
      if (finito) return;
      finito = true;
      clearTimeout(tempo);
      presa.destroy();
      risolvi(valore);
    };
    const tempo = setTimeout(() => fine(false), tempoMs);
    presa.once('connect', () => fine(true));
    presa.once('error', () => fine(false));
  });
}

// ----- chi lancia e chiude: solo il pannello ------------------------------------------------------------------------

/** I tunnel aperti da questo processo: se il processo esce, si chiudono (anche se nessuno ha chiamato `chiudi`). */
const VIVI = new Set();
let guardiaUscita = false;
function uccidiSubito(figlio, piattaforma = process.platform) {
  try {
    if (piattaforma === 'win32') execFile('taskkill', ['/pid', String(figlio.pid), '/T', '/F'], { windowsHide: true }, () => {});
    else process.kill(-figlio.pid, 'SIGTERM');
  } catch {
    try {
      figlio.kill('SIGTERM');
    } catch {
      // già finito
    }
  }
}
function guardaLUscita() {
  if (guardiaUscita) return;
  guardiaUscita = true;
  process.on('exit', () => {
    for (const figlio of VIVI) uccidiSubito(figlio);
  });
}

/**
 * Il gestore del tunnel, uno per pannello.
 * @param {object} cosa
 * @param {string} cosa.cartellaDati dove sta `db-tunnel.json`
 * @param {Function} [cosa.lancia] `spawn` (nelle prove si usa quello vero, con un programma finto)
 * @param {Function} [cosa.connetti] `net.connect`
 * @param {{ imposta: Function, togli: Function }} [cosa.timer] il timer dell'inattività (nelle prove, uno a mano)
 * @param {number} [cosa.attesaMs] quanto aspettare la porta
 * @param {number} [cosa.inattivitaMs] dopo quanto senza letture si chiude
 * @param {() => Date} [cosa.orologio]
 * @param {object} [cosa.ambiente] l'ambiente del programma (di base quello del pannello)
 */
export function creaGestoreTunnel({
  cartellaDati,
  lancia = spawn,
  connetti = net.connect,
  timer = { imposta: (f, ms) => setTimeout(f, ms), togli: (t) => clearTimeout(t) },
  attesaMs = ATTESA_MS,
  inattivitaMs = INATTIVITA_MS,
  passoMs = PASSO_MS,
  orologio = () => new Date(),
  ambiente = process.env,
  piattaforma = process.platform,
} = {}) {
  let figlio = null; // il processo del tunnel, finché è vivo
  let pronto = false; // la porta ha risposto
  let dal = null;
  let apertura = null; // la promessa dell'apertura in corso: chi arriva intanto aspetta questa
  let attesaInattivita = null;
  let ultimoErrore = null;
  let fermo = false;

  function rimettiInattivita() {
    if (attesaInattivita) timer.togli(attesaInattivita);
    attesaInattivita = timer.imposta(() => {
      attesaInattivita = null;
      chiudi().catch(() => {});
    }, inattivitaMs);
    attesaInattivita?.unref?.();
  }

  function segnaErrore(testo) {
    ultimoErrore = { quando: orologio().toISOString(), testo };
    return new ErroreJarvis(testo, { http: 502 });
  }

  async function aspettaFine(processo, ms) {
    if (processo.exitCode !== null || processo.signalCode !== null) return true;
    return new Promise((risolvi) => {
      const t = setTimeout(() => risolvi(false), ms);
      processo.once('exit', () => {
        clearTimeout(t);
        risolvi(true);
      });
    });
  }

  /** Chiude il tunnel aperto da qui (e i programmi che ha lanciato). Quello di un altro non lo tocca. */
  async function chiudi() {
    if (attesaInattivita) {
      timer.togli(attesaInattivita);
      attesaInattivita = null;
    }
    const processo = figlio;
    figlio = null;
    pronto = false;
    dal = null;
    if (!processo) return;
    VIVI.delete(processo);
    uccidiSubito(processo, piattaforma);
    if (await aspettaFine(processo, 3000)) return;
    try {
      if (piattaforma !== 'win32') process.kill(-processo.pid, 'SIGKILL');
      else processo.kill('SIGKILL');
    } catch {
      // già finito
    }
    await aspettaFine(processo, 2000);
  }

  async function apri(parole, indirizzo, porta) {
    const programma = trovaProgramma(parole[0], { ambiente, piattaforma });
    if (!programma) {
      throw segnaErrore(`Non trovo il programma «${path.basename(parole[0])}» del comando del tunnel: scrivi il percorso intero (per esempio /usr/local/bin/aws).`);
    }
    let uscita = '';
    let errorePartenza = null;
    let processo;
    try {
      processo = lancia(programma, parole.slice(1), {
        shell: false,
        detached: piattaforma !== 'win32', // un gruppo suo: si chiude intero, con i programmi che lancia
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
        env: ambiente,
      });
    } catch (e) {
      throw segnaErrore(`Il comando del tunnel non parte (${e?.code ?? 'errore'}).`);
    }
    const tieni = (pezzo) => {
      uscita = (uscita + pezzo.toString('utf8')).slice(-MASSIMO_USCITA);
    };
    processo.stdout?.on('data', tieni);
    processo.stderr?.on('data', tieni);
    processo.once('error', (e) => {
      errorePartenza = e;
    });
    processo.once('exit', () => {
      VIVI.delete(processo);
      if (figlio === processo) {
        figlio = null;
        pronto = false;
        dal = null;
      }
    });
    figlio = processo;
    VIVI.add(processo);
    guardaLUscita();
    const scadenza = Date.now() + attesaMs;
    for (;;) {
      if (errorePartenza) {
        await chiudi();
        throw segnaErrore(`Il comando del tunnel non parte (${errorePartenza.code ?? 'errore'}).`);
      }
      if (processo.exitCode !== null || processo.signalCode !== null) {
        const riga = ultimaRiga(uscita);
        if (figlio === processo) figlio = null;
        throw segnaErrore(`Il tunnel si è fermato prima di aprire la porta ${porta}${riga ? `: «${riga}»` : ` (uscita ${processo.exitCode ?? processo.signalCode})`}.`);
      }
      if (await portaRisponde(indirizzo, porta, { connetti, tempoMs: Math.min(1000, Math.max(100, passoMs * 2)) })) break;
      if (Date.now() > scadenza) {
        const riga = ultimaRiga(uscita);
        await chiudi();
        const secondi = Math.max(1, Math.round(attesaMs / 1000));
        throw segnaErrore(`Il tunnel non ha aperto la porta ${porta} entro ${secondi} ${secondi === 1 ? 'secondo' : 'secondi'} e l'ho chiuso${riga ? `. L'ultima riga: «${riga}»` : ''}.`);
      }
      await new Promise((risolvi) => setTimeout(risolvi, passoMs));
    }
    if (fermo || figlio !== processo) {
      // il pannello si è spento mentre aspettava
      if (figlio === processo) await chiudi();
      else uccidiSubito(processo, piattaforma);
      throw new ErroreJarvis('Il pannello si sta spegnendo: il tunnel non resta aperto.', { http: 503 });
    }
    pronto = true;
    dal = orologio().toISOString();
    ultimoErrore = null;
  }

  /**
   * Prima di una lettura del database. Se non c'è un comando salvato, o il database non è su questo computer, non fa
   * niente. Se la porta risponde (il tunnel è già aperto, da qui o da un altro) rimette solo il conto dell'inattività.
   * Se non risponde, lancia il comando salvato e aspetta la porta. Lancia un ErroreJarvis con il perché se non riesce.
   * @param {{ indirizzo: string, porta: number }} credenziali quelle del database (servono solo indirizzo e porta)
   * @returns {Promise<{ aperto: boolean, lanciato: boolean }>}
   */
  async function assicura(credenziali) {
    if (fermo) return { aperto: false, lanciato: false };
    const scelta = leggiTunnel(cartellaDati);
    const indirizzo = String(credenziali?.indirizzo ?? '');
    const porta = Number(credenziali?.porta);
    if (!scelta || !indirizzoLocale(indirizzo) || !Number.isInteger(porta) || porta < 1 || porta > 65535) return { aperto: false, lanciato: false };
    let parole;
    try {
      parole = paroleDelTunnel(scelta.comando);
    } catch (e) {
      throw segnaErrore(`Il comando del tunnel salvato non va: ${e.message} Riscrivilo nella scheda del Database.`);
    }
    // una corsa sola alla volta, presa prima di qualunque attesa: chi arriva intanto aspetta la stessa e non lancia
    // (né chiude) niente per conto suo
    if (apertura) {
      const esito = await apertura;
      if (figlio) rimettiInattivita();
      return { aperto: esito.aperto, lanciato: false };
    }
    const corsa = (async () => {
      if (await portaRisponde(indirizzo, porta, { connetti })) return { aperto: Boolean(figlio), lanciato: false };
      // la porta non risponde: un tunnel nostro rimasto a metà si chiude prima di lanciarne un altro
      if (figlio) await chiudi();
      await apri(parole, indirizzo, porta);
      return { aperto: true, lanciato: true };
    })();
    apertura = corsa;
    try {
      const esito = await corsa;
      if (figlio) rimettiInattivita();
      return esito;
    } finally {
      if (apertura === corsa) apertura = null;
    }
  }

  return {
    assicura,
    chiudi,
    /** Quando il pannello si spegne: chiude e non apre più. */
    async ferma() {
      fermo = true;
      await chiudi();
    },
    /** Per la pagina: il tunnel aperto da qui (e da quando) e l'ultimo errore. */
    stato() {
      return { acceso: Boolean(figlio && pronto), dal, errore: ultimoErrore, pid: figlio?.pid ?? null };
    },
  };
}

/** Lo stato per la pagina: il comando salvato, se il tunnel è aperto da qui, l'ultimo errore. */
export function tunnelPerLaPagina(cartellaDati, gestore) {
  let scelta = null;
  try {
    scelta = leggiTunnel(cartellaDati);
  } catch {
    scelta = null;
  }
  const s = gestore?.stato?.() ?? { acceso: false, dal: null, errore: null };
  return {
    comando: scelta?.comando ?? '',
    cambiato: scelta?.cambiato ?? null,
    acceso: s.acceso === true,
    dal: s.dal ?? null,
    errore: s.errore ? { quando: s.errore.quando, testo: senzaSegretiTunnel(s.errore.testo) } : null,
    attesaSecondi: Math.round(ATTESA_MS / 1000),
    inattivitaMinuti: Math.round(INATTIVITA_MS / 60000),
  };
}

/**
 * Le azioni della pagina (POST /api/tunnel, con il token): `salva` (il comando; vuoto lo toglie), `togli`, `chiudi`.
 * `apri` la usa `node jarvis.mjs db` prima di una lettura: apre il tunnel (solo il comando salvato) e basta.
 */
export async function azioneTunnel({ cartellaDati, corpo, gestore, credenziali, adesso = new Date() }) {
  const azione = corpo?.azione;
  if (azione === 'salva') {
    if (typeof corpo.comando !== 'string') throw new ErroreJarvis('Manca il comando del tunnel.', { http: 400 });
    const prima = leggiTunnel(cartellaDati)?.comando ?? '';
    const salvato = salvaTunnel(cartellaDati, corpo.comando, adesso);
    // un comando cambiato: il tunnel aperto con quello di prima si chiude
    if ((salvato?.comando ?? '') !== prima) await gestore.chiudi();
    return { ok: true, messaggio: salvato ? 'Comando del tunnel salvato: lo lancio io quando serve una lettura e la porta non risponde.' : 'Comando del tunnel tolto: il tunnel lo apri tu.' };
  }
  if (azione === 'togli') {
    salvaTunnel(cartellaDati, '', adesso);
    await gestore.chiudi();
    return { ok: true, messaggio: 'Comando del tunnel tolto: il tunnel lo apri tu.' };
  }
  if (azione === 'chiudi') {
    await gestore.chiudi();
    return { ok: true, messaggio: 'Tunnel chiuso: lo riapro alla prossima lettura.' };
  }
  if (azione === 'apri') {
    const esito = await gestore.assicura(credenziali);
    return { ok: true, ...esito };
  }
  throw new ErroreJarvis('Azione del tunnel sconosciuta.', { http: 400 });
}

// ----- dal comando del cervello: chiedere al pannello ---------------------------------------------------------------

/**
 * Prima di `db "SELECT…"`: chiede al pannello acceso di aprire il tunnel (POST /api/tunnel `{ azione: 'apri' }`, con il
 * segreto del pannello che sta nella cartella dei dati). Se il pannello non c'è, non fa niente: la lettura prova lo
 * stesso e, se la porta non risponde, dice di aprire il tunnel. Se il pannello risponde con un errore, lo rilancia.
 */
export function chiediTunnelAlPannello({ porta, cartellaDati, tempoMs = ATTESA_MS + 15000 }) {
  let token = '';
  try {
    token = fs.readFileSync(path.join(cartellaDati, '.token'), 'utf8').trim();
  } catch {
    return Promise.resolve({ aperto: false, pannello: false });
  }
  if (!/^[0-9a-f]{64}$/.test(token) || !Number.isInteger(porta) || porta < 1) return Promise.resolve({ aperto: false, pannello: false });
  const corpo = JSON.stringify({ azione: 'apri' });
  return new Promise((risolvi, rifiuta) => {
    const richiesta = http.request({
      host: '127.0.0.1',
      port: porta,
      path: '/api/tunnel',
      method: 'POST',
      headers: { Host: `127.0.0.1:${porta}`, Origin: `http://127.0.0.1:${porta}`, 'Content-Type': 'application/json', 'X-Jarvis-Token': token, 'Content-Length': Buffer.byteLength(corpo) },
      timeout: tempoMs,
    }, (risposta) => {
      const pezzi = [];
      risposta.on('data', (p) => pezzi.push(p));
      risposta.on('end', () => {
        let json = null;
        try {
          json = JSON.parse(Buffer.concat(pezzi).toString('utf8'));
        } catch {
          json = null;
        }
        if (risposta.statusCode === 200) return risolvi({ aperto: json?.aperto === true, pannello: true });
        // un pannello vecchio senza la rotta: come se non ci fosse
        if (risposta.statusCode === 404) return risolvi({ aperto: false, pannello: true });
        return rifiuta(new ErroreJarvis(typeof json?.errore === 'string' ? json.errore : 'Il pannello non è riuscito ad aprire il tunnel del database.', { codice: 1 }));
      });
    });
    richiesta.on('timeout', () => richiesta.destroy(new Error('tempo')));
    richiesta.on('error', () => risolvi({ aperto: false, pannello: false }));
    richiesta.end(corpo);
  });
}
