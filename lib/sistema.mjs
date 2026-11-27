// Riconoscere un processo dal suo numero E da quando è nato, per non fidarsi di un pid rimasto in un file.
//
// Di notte il computer si spegne (su questo PC con l'avvio rapido di Windows: il tempo da cui è acceso non si azzera)
// e la mattina il numero di un processo di ieri può essere di un altro programma. Il numero da solo non basta: chi
// scrive un segno ci mette anche quando è nato, e chi lo rilegge chiede al sistema quando è nato il processo con quel
// numero oggi. Se non coincide, è un altro.

import { execFileSync } from 'node:child_process';
import { performance } from 'node:perf_hooks';

/** Quanto possono differire l'ora di nascita vista da Node e quella detta dal sistema (misurato: circa 50 ms). */
export const TOLLERANZA_NASCITA_MS = 5000;

/** Quando è nato questo processo, in millisecondi. */
export function nascitaDiQuestoProcesso() {
  return Math.round(performance.timeOrigin);
}

/**
 * Quando è nato il processo con quel numero, secondo il sistema.
 * @returns {number|'assente'|'negato'|null} i millisecondi; `assente` se non c'è; `negato` se il sistema non lo dice
 *   (un processo di sistema o di un altro utente: non è dei nostri); `null` se non si è riusciti a chiederlo
 */
export function nascitaProcesso(pid, { sistema = process.platform, esegui = execFileSync } = {}) {
  if (!Number.isInteger(pid) || pid <= 0) return 'assente';
  try {
    if (sistema === 'win32') {
      const comando = `try { $p = Get-Process -Id ${pid} -ErrorAction Stop } catch { 'ASSENTE'; exit }; ` +
        "try { $p.StartTime.ToUniversalTime().ToString('o') } catch { 'NEGATO' }";
      const uscita = String(esegui('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', comando], {
        encoding: 'utf8', timeout: 15000, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'],
      })).trim();
      if (uscita === 'ASSENTE') return 'assente';
      if (uscita === 'NEGATO') return 'negato';
      const quando = Date.parse(uscita);
      return Number.isFinite(quando) ? quando : null;
    }
    // Mac e Linux: `ps` dice l'ora di partenza (al secondo, nell'ora locale); senza processo esce con 1 e niente
    let uscita;
    try {
      uscita = String(esegui('ps', ['-o', 'lstart=', '-p', String(pid)], {
        encoding: 'utf8', timeout: 10000, stdio: ['ignore', 'pipe', 'ignore'], env: { ...process.env, LC_ALL: 'C' },
      })).trim();
    } catch (errore) {
      if (errore?.status === 1) return 'assente';
      throw errore;
    }
    if (!uscita) return 'assente';
    const quando = Date.parse(uscita);
    return Number.isFinite(quando) ? quando : null;
  } catch {
    return null;
  }
}

/**
 * Vero se il processo con quel numero è ancora quello nato a `nato`; falso se oggi è un altro (o non c'è più, o è di
 * sistema); `null` se non si sa (manca `nato`, o il sistema non ha risposto).
 */
export function stessoProcesso(pid, nato, { nascita = nascitaProcesso } = {}) {
  if (!Number.isFinite(nato)) return null;
  const quando = nascita(pid);
  if (quando === 'assente' || quando === 'negato') return false;
  if (!Number.isFinite(quando)) return null;
  // `ps` dà l'ora al secondo: un secondo in più di margine
  return Math.abs(quando - nato) <= TOLLERANZA_NASCITA_MS;
}
