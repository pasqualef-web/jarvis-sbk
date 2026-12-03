// Apre una finestra di terminale nuova con il comando ufficiale di collegamento di una fonte, per esempio
// `gh auth login --web`. Il login lo fa la persona in quella finestra (di solito finisce nel browser): Jarvis non
// vede niente di quello che succede lì e non ne legge l'uscita.
//
// Il comando arriva dalla configurazione (`fonti.elenco[].avvia`), mai dalla pagina: la pagina manda solo l'id della
// fonte. Gli argomenti hanno già passato il controllo della configurazione (solo caratteri innocui), e qui si
// ricontrollano: nella riga del terminale non si può infilare un secondo comando.
//
// - Windows: `cmd /c start` apre una console nuova; alla fine resta ferma su «premi un tasto», così si legge l'esito.
// - Mac: Terminal, in una finestra nuova (provato su un Mac con programmi finti). Il comando va in un piccolo script
//   `.command` in una cartella temporanea, che Terminal apre con `open -a Terminal` e che si cancella da solo appena
//   parte. Lo script porta la cartella e le poche variabili che servono (`DA_PORTARE`): la shell di Terminal non eredita
//   niente dal pannello. Niente `osascript`: la riga che scriveva nella shell si tagliava oltre i 1024 caratteri (provato),
//   e macOS avrebbe chiesto alla persona il permesso di «controllare Terminale».
// - Altrove: niente finestra; si dice alla persona quale comando lanciare.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { ErroreJarvis } from './errori.mjs';
import { trovaProgramma } from './programmi.mjs';

/** Un argomento del comando di collegamento: niente spazi, virgolette o simboli che una shell interpreta. */
export const ARGOMENTO_SICURO = /^[A-Za-z0-9_.:/\\=@+,-]{1,200}$/;
/** Il percorso del programma può avere spazi (per esempio «Program Files»), ma nessun simbolo della shell. */
const PROGRAMMA_SICURO = /^[^"'`$%!^&|<>\r\n;*?]{1,400}$/;
// Solo caratteri semplici: la console di Windows non sempre mostra bene gli accenti.
const FINALE = 'Fatto? Torna nel pannello e premi Verifica adesso.';

/** Il comando come si mostra nella pagina (e come lo lancerebbe la persona a mano). */
export function testoComando(comando) {
  return comando.map((a) => (/\s/.test(a) ? `"${a}"` : a)).join(' ');
}

// La frase finale va in una riga di cmd: solo lettere, numeri e punteggiatura semplice.
function finaleSicuro(frase) {
  return String(frase).replace(/[^A-Za-z0-9 .,?!-]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) || FINALE;
}

function titoloSicuro(titolo) {
  return String(titolo ?? '').replace(/[^\p{L}\p{N} ._-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) || 'Assistente';
}

/**
 * Sul Mac la shell della finestra nuova parte dalla cartella Inizio, con l'ambiente della persona: queste variabili
 * (se ci sono) le porta lo script. PATH perché il gancio e i comandi del cervello trovino il Node dell'assistente;
 * la configurazione perché la sessione legga la stessa del pannello. Nessuna chiave: solo percorsi.
 */
export const DA_PORTARE = ['PATH', 'JARVIS_SBK_CONFIG', 'JARVIS_SBK_CASA'];

/** Un valore qualunque fra apici, per la shell (un apice dentro diventa '\''); niente caratteri di controllo. */
function fraApiciShell(valore) {
  const testo = String(valore);
  if (/[\u0000-\u001f\u007f]/.test(testo)) throw new ErroreJarvis('Nella riga del terminale c\'è un carattere che non si può usare.');
  return `'${testo.replace(/'/g, "'\\''")}'`;
}

/**
 * Come si apre la finestra su un sistema: il programma da lanciare, i suoi argomenti e se vanno passati così come
 * sono (su Windows la riga la compone questa funzione, con le virgolette che vuole cmd).
 * @param {object} cosa
 * @param {string} cosa.programma il percorso dell'eseguibile, già trovato
 * @param {string[]} cosa.argomenti
 * @param {string} [cosa.titolo] il titolo della finestra
 * @param {string} [cosa.sistema]
 * @param {string|null} [cosa.finale] la frase alla fine, poi «premi un tasto»; `null`: niente, e la finestra si chiude da
 *   sola quando il programma finisce (il cervello, che si spegne anche dalla pagina)
 * @param {string} [cosa.cartella] solo Mac: la cartella da cui parte il comando (su Windows la eredita la console)
 * @param {object} [cosa.ambiente] solo Mac: da qui lo script prende le variabili di `DA_PORTARE`
 * @returns {{ programma: string, argomenti: string[], verbatim: boolean, script?: { nome: string, testo: string } } | null}
 *   `null` se lì non si sa aprire. Sul Mac `script` è il file `.command` da scrivere: il suo percorso va in fondo agli
 *   argomenti (lo fa `apriTerminale`)
 */
export function rigaTerminale({ programma, argomenti, titolo, sistema = process.platform, finale = FINALE, cartella, ambiente = {} }) {
  if (!PROGRAMMA_SICURO.test(programma)) throw new ErroreJarvis('Il percorso del programma di collegamento ha simboli che non si possono usare.');
  for (const a of argomenti) {
    if (!ARGOMENTO_SICURO.test(a)) throw new ErroreJarvis(`L'argomento «${a.slice(0, 40)}» del comando di collegamento non si può usare.`);
  }
  if (sistema === 'win32') {
    // Dentro: il programma fra virgolette (il percorso può avere spazi), poi una riga vuota, la frase finale e
    // «premi un tasto». Fuori: `start` apre la console nuova. Con /s, cmd toglie solo le virgolette più esterne.
    const coda = finale === null ? '' : ` & echo. & echo ${finaleSicuro(finale)} & pause`;
    const dentro = `"${programma}"${argomenti.map((a) => ` ${a}`).join('')}${coda}`;
    return { programma: 'cmd.exe', argomenti: [`/d /s /c "start "${titoloSicuro(titolo)}" cmd.exe /d /s /c "${dentro}""`], verbatim: true };
  }
  if (sistema === 'darwin') {
    const fra = (s) => `'${s}'`; // nessun apice negli argomenti né nel programma: lo garantiscono i controlli sopra
    const righe = [
      '#!/bin/sh',
      `# ${titoloSicuro(titolo)}: aperto dall'assistente. Si cancella da solo appena parte.`,
      'rm -f -- "$0"; rmdir -- "${0%/*}" 2>/dev/null',
    ];
    // la shell di Terminal parte dalla cartella Inizio e con l'ambiente della persona: cartella e variabili le porta lo
    // script. Se `cd` non riesce il comando non parte
    if (cartella) righe.push(`cd ${fraApiciShell(cartella)} || exit 1`);
    const portate = DA_PORTARE.filter((nome) => typeof ambiente[nome] === 'string' && ambiente[nome] !== '');
    if (portate.length) righe.push(`export ${portate.map((nome) => `${nome}=${fraApiciShell(ambiente[nome])}`).join(' ')}`);
    righe.push('clear', [programma, ...argomenti].map(fra).join(' '));
    if (finale !== null) righe.push('echo', `echo ${fra(finaleSicuro(finale))}`);
    // il nome del file è il titolo della finestra
    return { programma: 'open', argomenti: ['-a', 'Terminal'], verbatim: false, script: { nome: `${titoloSicuro(titolo)}.command`, testo: `${righe.join('\n')}\n` } };
  }
  return null;
}

const PREFISSO_SCRIPT = 'assistente-terminale-';
const SCRIPT_VECCHIO_MS = 60 * 60 * 1000;

/**
 * Lo script di solito si cancella da solo appena parte. Se la shell non l'ha lanciato (per esempio perché in quel
 * momento si stava scrivendo e una lettera è finita davanti al comando: visto in prova), resta nella cartella
 * temporanea: lo si toglie qui, la volta dopo, quando ha più di un'ora.
 */
function togliScriptVecchi(adesso = Date.now()) {
  let nomi = [];
  try {
    nomi = fs.readdirSync(os.tmpdir()).filter((nome) => nome.startsWith(PREFISSO_SCRIPT));
  } catch {
    return;
  }
  for (const nome of nomi) {
    const cartella = path.join(os.tmpdir(), nome);
    try {
      const info = fs.lstatSync(cartella);
      if (info.isDirectory() && adesso - info.mtimeMs > SCRIPT_VECCHIO_MS) fs.rmSync(cartella, { recursive: true, force: true });
    } catch {
      // già sparita, o non è nostra: si lascia
    }
  }
}

/**
 * Trova il programma da aprire nella finestra. Su Windows, dentro cmd, partono anche i `.cmd` e i `.bat` del PATH:
 * molti programmi di login sono fatti così (per esempio `az` e `gcloud`).
 */
export function programmaPerTerminale(nome, { ambiente = process.env, sistema = process.platform } = {}) {
  const trovato = trovaProgramma(nome, { ambiente, piattaforma: sistema });
  if (trovato || sistema !== 'win32' || /[\\/]/.test(nome)) return trovato;
  const cartelle = String(ambiente.PATH ?? ambiente.Path ?? '').split(';').map((c) => c.trim().replace(/^"|"$/g, '')).filter(Boolean);
  for (const cartella of cartelle) {
    for (const estensione of ['.cmd', '.bat']) {
      const candidato = path.win32.join(cartella, `${nome}${estensione}`);
      try {
        if (fs.statSync(candidato).isFile()) return candidato;
      } catch {
        // non c'è: si guarda la prossima
      }
    }
  }
  return null;
}

/**
 * Apre la finestra. Non aspetta che il login finisca: torna appena la finestra è partita.
 * @param {object} cosa
 * @param {string[]} cosa.comando programma e argomenti, dalla configurazione
 * @param {string} [cosa.titolo]
 * @param {string} [cosa.sistema]
 * @param {object} [cosa.ambiente]
 * @param {string} [cosa.cartella] la cartella da cui parte il comando (di base quella del pannello)
 * @param {string|null} [cosa.finale] vedi `rigaTerminale`
 * @param {typeof spawn} [cosa.lancia] al posto di `spawn`, per le prove
 * @returns {Promise<{ comando: string }>} il comando lanciato, come si mostra
 */
export async function apriTerminale({ comando, titolo, sistema = process.platform, ambiente = process.env, cartella, finale = FINALE, lancia = spawn }) {
  const programma = programmaPerTerminale(comando[0], { ambiente, sistema });
  if (!programma) {
    throw new ErroreJarvis(`Su questo computer non trovo il programma «${path.basename(comando[0])}»: installalo, poi riprova.`, { http: 409 });
  }
  const riga = rigaTerminale({ programma, argomenti: comando.slice(1), titolo, sistema, finale, cartella, ambiente });
  if (!riga) {
    throw new ErroreJarvis(`Su questo sistema non so aprire una finestra di terminale: aprila tu e lancia «${testoComando(comando)}».`, { http: 501 });
  }
  // sul Mac: lo script in una cartella temporanea solo sua, leggibile ed eseguibile solo da chi lo lancia
  let temporanea = null;
  if (riga.script) {
    togliScriptVecchi();
    temporanea = fs.mkdtempSync(path.join(os.tmpdir(), PREFISSO_SCRIPT));
    const file = path.join(temporanea, riga.script.nome);
    fs.writeFileSync(file, riga.script.testo, { encoding: 'utf8', mode: 0o700, flag: 'wx' });
    riga.argomenti = [...riga.argomenti, file];
  }
  const togli = () => {
    if (temporanea) fs.rmSync(temporanea, { recursive: true, force: true });
  };
  await new Promise((resolve, reject) => {
    let figlio;
    try {
      figlio = lancia(riga.programma, riga.argomenti, {
        detached: true,
        stdio: 'ignore',
        windowsHide: true, // si nasconde solo il cmd che lancia `start`; la console nuova si vede
        windowsVerbatimArguments: riga.verbatim,
        env: ambiente,
        ...(cartella ? { cwd: cartella } : {}),
      });
    } catch {
      togli();
      reject(new ErroreJarvis('La finestra del collegamento non si è aperta.'));
      return;
    }
    figlio.once('error', () => {
      togli();
      reject(new ErroreJarvis('La finestra del collegamento non si è aperta.'));
    });
    figlio.once('spawn', () => {
      figlio.unref();
      resolve();
    });
  });
  return { comando: testoComando(comando) };
}
