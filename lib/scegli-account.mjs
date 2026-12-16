// Gli account di Claude Code del cervello, da scegliere nella pagina, e il cambio da solo quando uno finisce il limite.
//
// Un account è una cartella di configurazione di Claude Code: quella di serie (`~/.claude`, senza CLAUDE_CONFIG_DIR) e
// le `~/.claude-qualcosa` con dentro un login (`.claude.json`). Il cervello parte con quella scritta in
// «cervello.ambiente.CLAUDE_CONFIG_DIR» della configurazione: sceglierne una vuol dire scrivere lì, come fa
// `--usa-questo-claude` (lib/account-claude.mjs), e riaccendere il cervello se è acceso.
//
// Il cambio da solo («cervello.cambioAutomatico»): quando il cervello acceso si ferma perché il suo account ha finito il
// limite d'uso (o il login), si prova il prossimo account con una domanda minima (Haiku, «Rispondi solo: ok») e il
// cervello riparte con il primo che risponde. Fino a quando un account è fermo sta in `account-limiti.json` della
// cartella dati, e la pagina lo mostra accanto all'account.
//
// Un limite può tornare prima dell'ora segnata (successo due volte il 16/12): il segno si toglie da solo appena c'è una
// prova che l'account funziona. O il cervello su quell'account usa ancora uno strumento dopo il segno (`liberaSeLavora`),
// o una domanda di prova risponde: con tutti gli account fermi e il cervello che aspetta, quelli segnati si riprovano
// ogni `RIPROVA_MS` senza aspettare l'ora segnata (`daRiprovare`).
//
// Nelle cartelle degli account scrive una cosa sola: «di questa cartella ti fidi» per la cartella del cervello
// (`assicuraFiducia`), la risposta che la persona darebbe alla domanda «Is this a project you trust?». Senza, un cambio
// da solo verso un account mai usato dal cervello si fermerebbe su quella domanda. Non stampa mai quello che risponde
// Claude Code oltre la riga del limite.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { normalizzaConfig, RADICE } from './config.mjs';
import { leggiJson, scriviJson } from './file.mjs';

export const FILE_LIMITI = 'account-limiti.json';
export const FILE_CAMBIO = 'account-cambio.json';
// le cartelle degli account usati dal cervello che non sono `~/.claude-qualcosa` (per esempio quella di una sessione di
// Orca, scelta con «--usa-questo-claude»): restano nell'elenco anche dopo un cambio, finché esistono
export const FILE_ALTRI = 'account-altri.json';
const MASSIMO_ALTRI = 6;
export const ERRORI_LIMITE = ['rate_limit', 'billing_error'];
export const ERRORI_LOGIN = ['authentication_failed', 'oauth_org_not_allowed', 'account_on_hold'];
const ORA_MS = 3_600_000;
// 15 minuti: un limite tornato prima si vede al più un quarto d'ora dopo, e la domanda di prova a un account ancora
// fermo viene rifiutata senza usare il piano (con 4 account sono al più 16 domande all'ora, solo mentre sono tutti fermi)
export const RIPROVA_MS = 15 * 60_000;
// un segno di vita entro 5 secondi dall'errore può essere di uno strumento partito prima (come in pannello/server.mjs)
const MARGINE_VITA_MS = 5000;
const NOME_CARTELLA = /^\.claude-[A-Za-z0-9._-]{1,60}$/;

/** La chiave di un account: «di-serie» per `~/.claude`, altrimenti il percorso intero della sua cartella. */
export function chiaveDi(cartella) {
  return typeof cartella === 'string' && cartella.trim() ? path.resolve(cartella) : 'di-serie';
}

function eCartella(p) {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
}

function eFile(p) {
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
}

/**
 * Gli account di Claude Code su questo computer: quello di serie, le cartelle `~/.claude-qualcosa` con un login dentro,
 * e quella scritta adesso nella configurazione se sta altrove.
 * @returns {{ chiave: string, cartella: string|null }[]}
 */
export function cartelleAccount({ casaUtente = os.homedir(), configurata = null, ricordate = [] } = {}) {
  const fuori = [];
  if (eCartella(path.join(casaUtente, '.claude'))) fuori.push({ chiave: 'di-serie', cartella: null });
  let nomi = [];
  try {
    nomi = fs.readdirSync(casaUtente);
  } catch {
    nomi = [];
  }
  for (const nome of nomi.filter((n) => NOME_CARTELLA.test(n)).sort()) {
    const cartella = path.join(casaUtente, nome);
    if (eCartella(cartella) && eFile(path.join(cartella, '.claude.json'))) fuori.push({ chiave: chiaveDi(cartella), cartella });
  }
  if (typeof configurata === 'string' && configurata.trim() && eCartella(configurata) && !fuori.some((a) => a.chiave === chiaveDi(configurata))) {
    fuori.push({ chiave: chiaveDi(configurata), cartella: path.resolve(configurata) });
  }
  // quelle usate prima, fuori da `~/.claude-qualcosa`: solo se ci sono ancora, con un login dentro
  for (const cartella of Array.isArray(ricordate) ? ricordate : []) {
    if (typeof cartella !== 'string' || !cartella.trim() || fuori.some((a) => a.chiave === chiaveDi(cartella))) continue;
    if (eCartella(cartella) && eFile(path.join(cartella, '.claude.json'))) fuori.push({ chiave: chiaveDi(cartella), cartella: path.resolve(cartella) });
  }
  return fuori;
}

/** Le cartelle degli account ricordate (le più recenti prima). */
export function leggiRicordate(cartellaDati) {
  const dato = leggiJson(path.join(cartellaDati, FILE_ALTRI), []);
  return Array.isArray(dato) ? dato.filter((c) => typeof c === 'string' && c.trim()) : [];
}

/**
 * Ricorda la cartella dell'account scritta nella configurazione, se non è quella di serie né una `~/.claude-qualcosa`
 * (quelle si trovano da sole). Al massimo le ultime sei.
 * @returns {boolean} vero se l'ha aggiunta adesso
 */
export function ricordaCartella(cartellaDati, cartella, casaUtente = os.homedir()) {
  if (typeof cartella !== 'string' || !cartella.trim()) return false;
  const piena = path.resolve(cartella);
  if (path.dirname(piena) === path.resolve(casaUtente) && (path.basename(piena) === '.claude' || NOME_CARTELLA.test(path.basename(piena)))) return false;
  const prima = leggiRicordate(cartellaDati);
  if (prima[0] === piena) return false;
  scriviJson(path.join(cartellaDati, FILE_ALTRI), [piena, ...prima.filter((c) => c !== piena)].slice(0, MASSIMO_ALTRI));
  return true;
}

/**
 * Il perché di un account fermo, in italiano e corto, da quello che risponde Claude Code: «limite di 5 ore finito»,
 * «limite settimanale finito»… Le altre righe (avvisi, errori lunghi) si accorciano.
 */
export function percheBreve(testo) {
  const t = String(testo ?? '').trim();
  if (!t) return '';
  if (/weekly/i.test(t) && /limit/i.test(t)) return 'limite settimanale finito';
  if (/(5|five)[- ]hour/i.test(t) && /limit/i.test(t)) return 'limite di 5 ore finito';
  if (/limit/i.test(t) && /(hit|reached|resets)/i.test(t)) return 'limite d\'uso finito';
  const riga = t.split('\n').map((r) => r.trim()).filter(Boolean)[0] ?? '';
  return riga.length > 60 ? `${riga.slice(0, 57)}…` : riga;
}

/**
 * Quando torna il limite, dal messaggio di Claude Code: «resets 2:20pm», «resets 2pm», «resets Dec 17 at 2pm» (nell'ora
 * di questo computer). null se non si capisce. Funzione pura.
 */
export function quandoTorna(testo, da = new Date()) {
  const m = /resets\s+(?:([A-Za-z]{3})[a-z]*\s+(\d{1,2})(?:,?\s+(\d{4}))?\s+at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)/i.exec(String(testo ?? ''));
  if (!m) return null;
  let ore = Number(m[4]) % 12;
  if (m[6].toLowerCase() === 'pm') ore += 12;
  const minuti = Number(m[5] ?? 0);
  if (m[1]) {
    const mese = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].indexOf(m[1].toLowerCase());
    if (mese < 0) return null;
    const anno = m[3] ? Number(m[3]) : da.getFullYear();
    let d = new Date(anno, mese, Number(m[2]), ore, minuti);
    if (!m[3] && d.getTime() < da.getTime() - 48 * ORA_MS) d = new Date(anno + 1, mese, Number(m[2]), ore, minuti);
    return d;
  }
  const d = new Date(da.getFullYear(), da.getMonth(), da.getDate(), ore, minuti);
  return d <= da ? new Date(d.getTime() + 24 * ORA_MS) : d;
}

/**
 * Fino a quando ogni account è fermo (limite d'uso, login, non partito): `{ chiave: { fino, perche, dal, provato? } }`.
 * `dal` è quando è stato segnato, `provato` l'ultima volta che si è riprovato prima dell'ora segnata (un segno della
 * 0.6.3 di prima non ha né l'uno né l'altro).
 */
export function leggiLimiti(cartellaDati) {
  const dato = leggiJson(path.join(cartellaDati, FILE_LIMITI), {});
  return dato && typeof dato === 'object' && !Array.isArray(dato) ? dato : {};
}

export function segnaLimite(cartellaDati, chiave, fino, perche, adesso = new Date()) {
  const limiti = leggiLimiti(cartellaDati);
  limiti[chiave] = { fino: new Date(fino).toISOString(), perche: String(perche ?? '').slice(0, 200), dal: new Date(adesso).toISOString() };
  // quelli già tornati da un giorno non servono più
  for (const [k, v] of Object.entries(limiti)) if (!(Date.parse(v?.fino) > Date.now() - 24 * ORA_MS)) delete limiti[k];
  scriviJson(path.join(cartellaDati, FILE_LIMITI), limiti);
}

/** Toglie il segno di un account: funziona di nuovo. @returns {boolean} vero se c'era */
export function togliLimite(cartellaDati, chiave) {
  const limiti = leggiLimiti(cartellaDati);
  if (!Object.hasOwn(limiti, chiave)) return false;
  delete limiti[chiave];
  scriviJson(path.join(cartellaDati, FILE_LIMITI), limiti);
  return true;
}

/** Segna che l'account fermo è stato riprovato adesso e non risponde ancora: l'ora segnata e il perché restano. */
export function segnaRiprovato(cartellaDati, chiave, adesso = new Date()) {
  const limiti = leggiLimiti(cartellaDati);
  if (!limiti[chiave] || typeof limiti[chiave] !== 'object') return;
  limiti[chiave] = { ...limiti[chiave], provato: new Date(adesso).toISOString() };
  scriviJson(path.join(cartellaDati, FILE_LIMITI), limiti);
}

/** Fino a quando l'account è fermo, se lo è ancora adesso; altrimenti null. */
export function fermoFino(limiti, chiave, adesso = new Date()) {
  const fino = Date.parse(limiti?.[chiave]?.fino);
  return Number.isFinite(fino) && fino > adesso.getTime() ? new Date(fino) : null;
}

/** L'ultima volta che si è saputo che l'account era fermo: quando è stato riprovato, o segnato (0 se non si sa). */
function ultimaVoltaFermo(segno) {
  return Math.max(Date.parse(segno?.provato) || 0, Date.parse(segno?.dal) || 0);
}

/**
 * Un account fermo da riprovare prima dell'ora segnata: segnato o riprovato almeno `ogniMs` fa (un segno senza `dal`,
 * di prima, si riprova subito). Funzione pura.
 */
export function daRiprovare(limiti, chiave, adesso = new Date(), ogniMs = RIPROVA_MS) {
  if (!fermoFino(limiti, chiave, adesso)) return false;
  return adesso.getTime() - ultimaVoltaFermo(limiti[chiave]) >= ogniMs;
}

/**
 * Quando si riproverà da solo, con gli account dell'elenco tutti fermi: la prima riprova o il primo ritorno, il più
 * vicino. null se nessuno è fermo. Funzione pura.
 */
export function prossimaRiprova(limiti, elenco, adesso = new Date(), ogniMs = RIPROVA_MS) {
  const tempi = elenco.map((a) => {
    const fino = fermoFino(limiti, a.chiave, adesso);
    return fino ? Math.min(fino.getTime(), Math.max(adesso.getTime(), ultimaVoltaFermo(limiti[a.chiave]) + ogniMs)) : null;
  }).filter((t) => t !== null);
  return tempi.length ? new Date(Math.min(...tempi)) : null;
}

/**
 * L'account con cui lavora il cervello torna buono da solo: se è segnato fermo ma il cervello ha usato ancora uno
 * strumento (`vita`, il segno di vita del gancio) dopo il segno, dopo l'accensione `dal` e dopo l'ultimo errore, il
 * limite è tornato prima dell'ora segnata e il segno si toglie. Scrive solo `account-limiti.json`.
 * @param {object} cosa
 * @param {string} cosa.chiave l'account della sessione accesa
 * @param {string} cosa.dal quando si è accesa la sessione
 * @param {string|null} cosa.vita l'ultimo segno di vita
 * @param {string|null} [cosa.errore] quando c'è stato l'ultimo errore dell'API
 * @returns {boolean} vero se l'ha tolto adesso
 */
export function liberaSeLavora(cartellaDati, { chiave, dal, vita, errore = null, adesso = new Date() }) {
  const limiti = leggiLimiti(cartellaDati);
  if (!fermoFino(limiti, chiave, adesso)) return false;
  const v = Date.parse(vita ?? '');
  const acceso = Date.parse(dal ?? '');
  if (!Number.isFinite(v) || !Number.isFinite(acceso)) return false;
  const dopo = Math.max(acceso, Date.parse(limiti[chiave]?.dal) || 0, Date.parse(errore ?? '') || 0);
  if (v <= dopo + MARGINE_VITA_MS) return false;
  return togliLimite(cartellaDati, chiave);
}

/**
 * La prova vera di un account: una domanda minima a Haiku, senza connettori. Dice se ha ancora crediti adesso.
 * @returns {Promise<{ ok: true } | { ok: false, fino: Date, perche: string }>}
 */
export function provaAccount({ programma, primi = [], ambiente, cartella, esegui = execFile, tempoMs = 120_000, adesso = () => new Date() }) {
  return new Promise((risolvi) => {
    const no = (perche, fino) => risolvi({ ok: false, perche: String(perche).slice(0, 200), fino: fino ?? new Date(adesso().getTime() + 15 * 60_000) });
    if (!programma) return no('Claude Code non c\'è');
    try {
      esegui(programma, [...primi, '-p', '--model', 'haiku', '--max-turns', '1', '--strict-mcp-config', 'Rispondi solo: ok'], {
        cwd: cartella ?? undefined, env: ambiente, windowsHide: true, timeout: tempoMs, maxBuffer: 1024 * 1024, encoding: 'utf8',
      }, (errore, uscita = '', errori = '') => {
        const testo = `${uscita}\n${errori}`.trim();
        if (!errore && /\bok\b/i.test(testo)) return risolvi({ ok: true });
        const righe = testo.split('\n').filter(Boolean);
        // la riga del limite, non l'ultima (può essere un avviso, per esempio sulla fiducia nella cartella)
        const delLimite = righe.find((r) => /limit/i.test(r) && /(hit|reached|resets)/i.test(r));
        if (delLimite) return no(percheBreve(delLimite), quandoTorna(testo, adesso()) ?? new Date(adesso().getTime() + ORA_MS));
        return no(percheBreve(righe.pop() ?? (errore?.killed ? 'nessuna risposta' : 'errore')));
      })?.stdin?.end?.();
    } catch (e) {
      no(e?.message ?? 'errore');
    }
  });
}

/**
 * Il prossimo account che funziona adesso: si parte da quello dopo l'attuale e l'attuale viene per ultimo. Si saltano
 * quelli ancora fermi, poi per ognuno il login (`login`) e la domanda di prova (`prova`). Se nessuno risponde, un
 * secondo giro, nello stesso ordine, riprova i fermi per cui `riprova(account)` è vero (uno alla volta): quelli che
 * ancora non rispondono tornano fra gli scartati con `riprovato: true`, e il loro segno resta com'era.
 * @returns {Promise<{ scelto: object|null, scartati: { chiave: string, fino: Date, perche: string, riprovato?: true }[] }>}
 */
export async function scegliProssimo({ elenco, attuale, limiti, adesso = new Date(), login, prova, riprova = () => false }) {
  const i = elenco.findIndex((a) => a.chiave === attuale);
  const giro = i < 0 ? elenco : [...elenco.slice(i + 1), ...elenco.slice(0, i + 1)];
  const scartati = [];
  const fermi = giro.filter((a) => fermoFino(limiti, a.chiave, adesso));
  const liberi = giro.filter((a) => !fermi.includes(a));
  for (const [account, riprovato] of [...liberi.map((a) => [a, false]), ...fermi.filter((a) => riprova(a)).map((a) => [a, true])]) {
    const segno = riprovato ? { riprovato: true } : {};
    const l = await login(account);
    if (l?.collegato !== true) {
      scartati.push({ chiave: account.chiave, fino: new Date(adesso.getTime() + 6 * ORA_MS), perche: l?.motivo === 'scaduto' ? 'login scaduto' : 'non sei entrato', ...segno });
      continue;
    }
    const p = await prova(account);
    if (!p.ok) {
      scartati.push({ chiave: account.chiave, fino: p.fino, perche: p.perche, ...segno });
      continue;
    }
    return { scelto: account, scartati };
  }
  return { scelto: null, scartati };
}

/** Il primo account che torna, fra quelli fermi. */
export function primoCheTorna(limiti, elenco, adesso = new Date()) {
  const tempi = elenco.map((a) => fermoFino(limiti, a.chiave, adesso)).filter(Boolean).map((d) => d.getTime());
  return tempi.length ? new Date(Math.min(...tempi)) : null;
}

function grezzoDi(fileConfig) {
  const grezzo = JSON.parse(fs.readFileSync(fileConfig, 'utf8').replace(/^﻿/, ''));
  if (!grezzo || typeof grezzo !== 'object') throw new Error('configurazione illeggibile');
  return grezzo;
}

function scriviSeValida(fileConfig, nuovo, radice) {
  normalizzaConfig(nuovo, radice); // lancia se non va: allora non si scrive niente
  scriviJson(fileConfig, nuovo);
}

/** Scrive nella configurazione con quale account parte il cervello (null = quello di serie). Le altre variabili restano. */
export function scriviAccount(fileConfig, cartella, radice = RADICE) {
  const grezzo = grezzoDi(fileConfig);
  const ambiente = { ...(grezzo.cervello?.ambiente && typeof grezzo.cervello.ambiente === 'object' ? grezzo.cervello.ambiente : {}) };
  for (const nome of Object.keys(ambiente)) if (nome.toLowerCase() === 'claude_config_dir') delete ambiente[nome];
  if (cartella) ambiente.CLAUDE_CONFIG_DIR = cartella;
  scriviSeValida(fileConfig, { ...grezzo, cervello: { ...(grezzo.cervello ?? {}), ambiente } }, radice);
  return ambiente;
}

/** Acceso o spento il cambio da solo («cervello.cambioAutomatico»). */
export function scriviCambioAutomatico(fileConfig, acceso, radice = RADICE) {
  const grezzo = grezzoDi(fileConfig);
  scriviSeValida(fileConfig, { ...grezzo, cervello: { ...(grezzo.cervello ?? {}), cambioAutomatico: acceso === true } }, radice);
}

/** Il file di Claude Code con le cartelle di cui si fida: `<cartella>/.claude.json`, per quello di serie `~/.claude.json`. */
export function fileFiducia(cartella, casaUtente = os.homedir()) {
  return cartella ? path.join(cartella, '.claude.json') : path.join(casaUtente, '.claude.json');
}

/**
 * Segna che l'account si fida della cartella del cervello, se ancora non lo fa (come rispondere «Yes, I trust this
 * folder»). Tocca solo quella voce; un file che non c'è o non si legge non si tocca.
 * @returns {boolean} vero se l'ha scritto adesso
 */
export function assicuraFiducia({ cartella, cartellaCervello, casaUtente = os.homedir() }) {
  const file = fileFiducia(cartella, casaUtente);
  let dato;
  let modo;
  try {
    modo = fs.statSync(file).mode & 0o777;
    dato = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return false;
  }
  if (!dato || typeof dato !== 'object' || Array.isArray(dato)) return false;
  const progetti = dato.projects && typeof dato.projects === 'object' ? dato.projects : {};
  if (progetti[cartellaCervello]?.hasTrustDialogAccepted === true) return false;
  dato.projects = { ...progetti, [cartellaCervello]: { ...(progetti[cartellaCervello] ?? {}), hasTrustDialogAccepted: true } };
  scriviJson(file, dato);
  try {
    fs.chmodSync(file, modo); // i permessi di prima (`~/.claude.json` è solo della persona)
  } catch {
    // resta com'è
  }
  return true;
}
