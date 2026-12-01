// La cassaforte delle credenziali delle fonti dirette (la chiave di Slack, la password per le app della posta,
// l'indirizzo segreto del calendario) prima che finiscano sul disco.
//
// Su Windows si cifrano con DPAPI per l'utente corrente: le riapre solo lo stesso utente di Windows, sullo stesso
// computer. Una copia del file su un altro computer, in un'altra utenza o in una copia di sicurezza non si apre.
// Niente dipendenze e niente da installare: DPAPI la chiama l'avviatore dell'assistente installato
// (`AssistenteAI.exe /cifra` e `/decifra`, accanto alla cartella del kit) oppure, dove l'avviatore non c'è (il kit
// acceso da terminale), PowerShell, che c'è in ogni Windows. I valori passano dal canale d'ingresso del programma,
// mai dalla riga di comando.
//
// Su Mac e Linux non c'è un equivalente senza programmi in più: lì il file resta in chiaro, leggibile solo dal suo
// proprietario (permesso 600), e questo modulo non cifra niente (`cassaforte()` dà `null`).
//
// Il sigillo è un testo `dpapi1:<base64>`. Ogni sigillo si apre una volta sola per processo e poi resta in memoria
// (e così per la cifratura): il programma esterno parte solo quando arriva una credenziale nuova o all'accensione.

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ErroreJarvis } from './errori.mjs';

/** Il pezzo in più che DPAPI mescola alla chiave: lo stesso nell'avviatore (Avviatore.cs) e in PowerShell. */
export const ENTROPIA = 'Assistente AI - credenziali - 1';
const PREFISSO = 'dpapi1:';
const TEMPO_MS = 30000;
const MASSIMO_TENUTI = 50;

/** L'avviatore dell'assistente installato: `<cartella dell'installazione>/AssistenteAI.exe`, accanto a `kit/`. */
function avviatoreAccanto() {
  const kit = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const file = path.join(path.dirname(kit), 'AssistenteAI.exe');
  return fs.existsSync(file) && fs.existsSync(path.join(path.dirname(kit), 'node', 'node.exe')) ? file : null;
}

function powershell() {
  const sistema = process.env.SystemRoot || process.env.windir || 'C:\\Windows';
  return path.join(sistema, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
}

function scriptPowershell(verso) {
  const fai = verso === 'cifra' ? 'Protect' : 'Unprotect';
  const righe = [
    "$ErrorActionPreference = 'Stop'",
    "$ProgressPreference = 'SilentlyContinue'",
    'Add-Type -AssemblyName System.Security',
    `$e = [Text.Encoding]::UTF8.GetBytes('${ENTROPIA}')`,
    '$b = [Convert]::FromBase64String([Console]::In.ReadToEnd().Trim())',
    `$o = [Security.Cryptography.ProtectedData]::${fai}($b, $e, [Security.Cryptography.DataProtectionScope]::CurrentUser)`,
    '[Console]::Out.Write([Convert]::ToBase64String($o))',
  ];
  return Buffer.from(righe.join('\n'), 'utf16le').toString('base64');
}

/**
 * DPAPI di Windows, per l'utente corrente. `programma` è l'avviatore da usare; senza, quello accanto al kit oppure
 * PowerShell. Entra e esce base64.
 */
export function dpapi({ programma = avviatoreAccanto() } = {}) {
  const esegui = (verso, base64) => {
    const [file, argomenti] = programma
      ? [programma, [verso === 'cifra' ? '/cifra' : '/decifra']]
      : [powershell(), ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', scriptPowershell(verso)]];
    const uscita = execFileSync(file, argomenti, { input: base64, windowsHide: true, timeout: TEMPO_MS, stdio: ['pipe', 'pipe', 'ignore'], maxBuffer: 4 * 1024 * 1024 });
    const testo = String(uscita).trim();
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(testo)) throw new Error('risposta di DPAPI non valida');
    return testo;
  };
  return {
    nome: programma ? 'dpapi-avviatore' : 'dpapi-powershell',
    cifra: (testo) => `${PREFISSO}${esegui('cifra', Buffer.from(testo, 'utf8').toString('base64'))}`,
    decifra: (sigillo) => {
      if (typeof sigillo !== 'string' || !sigillo.startsWith(PREFISSO)) throw new Error('non è un sigillo DPAPI');
      return Buffer.from(esegui('decifra', sigillo.slice(PREFISSO.length)), 'base64').toString('utf8');
    },
  };
}

let attiva;
const aperti = new Map(); // sigillo → testo
const chiusi = new Map(); // testo → sigillo

/** La cassaforte di questo computer: DPAPI su Windows, `null` (niente cifratura) altrove. */
export function cassaforte() {
  if (attiva === undefined) attiva = process.platform === 'win32' ? dpapi() : null;
  return attiva;
}

/**
 * Cambia la cassaforte: solo per le prove (una finta che non chiama programmi esterni, oppure `null`). Svuota quello
 * che era tenuto in memoria. `undefined` torna a quella di questo computer.
 */
export function usaCassaforte(nuova) {
  attiva = nuova;
  aperti.clear();
  chiusi.clear();
}

function tieni(mappa, chiave, valore) {
  if (mappa.size >= MASSIMO_TENUTI) mappa.delete(mappa.keys().next().value);
  mappa.set(chiave, valore);
}

/** Vero se il valore è un sigillo (una credenziale cifrata), di qualunque cassaforte. */
export function eSigillo(valore) {
  return typeof valore === 'string' && /^[a-z][a-z0-9-]{0,19}:[A-Za-z0-9+/=_-]{8,}$/.test(valore);
}

/**
 * Cifra un testo con la cassaforte attiva. Senza cassaforte (Mac, Linux) restituisce `null`: chi chiama salva in
 * chiaro. Se la cifratura non riesce lancia un ErroreJarvis: meglio non salvare che salvare in chiaro su Windows.
 */
export function sigilla(testo) {
  const c = cassaforte();
  if (!c) return null;
  const tenuto = chiusi.get(testo);
  if (tenuto) return tenuto;
  let sigillo;
  try {
    sigillo = c.cifra(testo);
  } catch {
    throw new ErroreJarvis('Non riesco a proteggere le credenziali con Windows, quindi non le salvo. Riprova fra poco; se succede ancora, chiudi e riapri l\'assistente.', { http: 500 });
  }
  if (!eSigillo(sigillo)) throw new ErroreJarvis('Non riesco a proteggere le credenziali con Windows, quindi non le salvo.', { http: 500 });
  tieni(chiusi, testo, sigillo);
  tieni(aperti, sigillo, testo);
  return sigillo;
}

/** Apre un sigillo. `null` se non si apre (un altro computer, un'altra utenza, un file rovinato, nessuna cassaforte). */
export function apri(sigillo) {
  if (!eSigillo(sigillo)) return null;
  const tenuto = aperti.get(sigillo);
  if (tenuto !== undefined) return tenuto;
  const c = cassaforte();
  if (!c) return null;
  let testo;
  try {
    testo = c.decifra(sigillo);
  } catch {
    return null; // non si tiene in memoria: alla prossima lettura si riprova
  }
  if (typeof testo !== 'string') return null;
  tieni(aperti, sigillo, testo);
  tieni(chiusi, testo, sigillo);
  return testo;
}
