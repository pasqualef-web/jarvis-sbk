// Il recinto: la barriera del sistema per i programmi che il cervello lancia nelle cartelle aperte (solo sul Mac).
//
// Il freno (lib/freno.mjs) guarda il comando, non quello che fa il programma: uno script, un `npm test`, un programma
// scritto dal cervello girano con i permessi della persona e potrebbero scrivere ovunque, anche nel freno stesso o
// nelle scelte della persona. Per questo, in modalità vero, il gancio fa partire ogni comando che non è di Jarvis dentro
// un recinto di macOS (`sandbox-exec`, il meccanismo con cui macOS chiude anche i suoi programmi). Il recinto vale per
// il comando e per tutto quello che lancia, e non si toglie da dentro. Dentro:
// - non si scrive nell'assistente stesso (il programma, il Node e l'app che fanno girare il gancio, la cartella dei
//   dati), in quella di SBK, negli altri assistenti dichiarati, nelle cartelle di Claude, e nei posti da cui al prossimo
//   avvio partirebbe del codice fuori dal recinto (i file di avvio della shell, ~/Library/LaunchAgents, le preferenze,
//   i file CLAUDE.md nelle cartelle sopra quella del cervello);
// - non si leggono la cartella dei dati (dentro c'è il segreto del pannello) e le cartelle di Claude;
// - non si rinominano le cartelle che contengono queste: le porterebbe fuori;
// - non si fa partire codice fuori dal recinto: niente messaggi ad altre app (Apple Events, per esempio al Terminale),
//   niente app aperte con LaunchServices (`open`), niente lavori nuovi di launchd, cron o at, niente Docker, niente ssh
//   verso questo computer, niente pannello e niente porte di un altro assistente.
// Tutto il resto resta com'è: leggere e scrivere nelle cartelle di lavoro, la rete, git, npm, le prove.
//
// Qui c'è solo la regola (testo puro, da `zone` del freno): la applica il gancio, cervello/ganci/freno.mjs.

import fs from 'node:fs';
import path from 'node:path';

export const SANDBOX_EXEC = '/usr/bin/sandbox-exec';

/** I file nella cartella dell'utente che fanno partire codice quando si apre una shell o ci si collega. */
const AVVIO_DELLA_SHELL = ['.zshrc', '.zshenv', '.zprofile', '.zlogin', '.zlogout', '.bashrc', '.bash_profile', '.bash_login',
  '.bash_logout', '.profile', '.inputrc', '.gitconfig', '.mcp.json'];
/** Le cartelle nella cartella dell'utente da cui parte codice da solo, o che altri programmi eseguono. */
const CARTELLE_DI_AVVIO = ['.ssh', '.config/fish', '.config/git', '.oh-my-zsh', 'Library/LaunchAgents', 'Library/Preferences',
  'Library/Application Support/com.apple.backgroundtaskmanagementagent'];
/** I file che Claude Code legge all'avvio dalle cartelle sopra quella del cervello. */
const FILE_DI_CLAUDE = ['CLAUDE.md', 'CLAUDE.local.md', '.mcp.json'];

/** Il recinto c'è su questo computer? Solo sul Mac, e solo se `sandbox-exec` c'è. */
export function recintoDisponibile({ piattaforma = process.platform, esiste = fs.existsSync } = {}) {
  return piattaforma === 'darwin' && esiste(SANDBOX_EXEC);
}

/** Dove porta davvero un percorso, anche se l'ultima parte non c'è ancora: il recinto confronta i percorsi veri. */
function vero(percorso) {
  const assoluto = path.resolve(percorso);
  try {
    return fs.realpathSync.native(assoluto);
  } catch {
    const su = path.dirname(assoluto);
    return su === assoluto ? assoluto : path.join(vero(su), path.basename(assoluto));
  }
}

/** Un testo fra virgolette per la regola: barre e virgolette con la barra davanti. */
function stringa(testo) {
  return `"${String(testo).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

/** Un nome qualunque, maiuscole e minuscole comprese (sul Mac `.ZSHRC` e `.zshrc` sono lo stesso file). */
function senzaMaiuscole(nome) {
  return [...nome].map((c) => (/[a-z]/i.test(c) ? `[${c.toLowerCase()}${c.toUpperCase()}]` : regolaDiPercorso(c))).join('');
}

/** Un percorso dentro una regola `#"…"`: i caratteri speciali con la barra davanti. */
function regolaDiPercorso(testo) {
  return String(testo).replace(/[.*+?^${}()|[\]\\"]/g, '\\$&');
}

/** La cartella `.app` che contiene il Node dell'assistente, se c'è (sul Mac l'app installata). */
export function appDelNode(node) {
  const m = String(node ?? '').match(/^(.*?\.app)[\\/]Contents[\\/]/i);
  return m ? m[1] : null;
}

/**
 * I posti chiusi del recinto, dalle zone del freno: `scrittura` (sottocartelle intere), `file` (nomi esatti nella loro
 * cartella, maiuscole comprese), `lettura` e `antenati` (le cartelle che li contengono: non si rinominano).
 */
export function postiChiusi(z) {
  const casa = vero(z.casa);
  const programma = [z.radice, ...(z.programma ?? [])].filter(Boolean).map(vero);
  const dati = [z.dati, z.sbk, ...(z.protette ?? [])].filter(Boolean).map(vero);
  // la configurazione con cui gira il gancio e, nell'installato, la cartella intera dell'assistente
  const assistente = [z.configurazione, z.cartellaAssistente].filter(Boolean).map(vero);
  const scrittura = [...programma, ...dati, ...assistente, ...CARTELLE_DI_AVVIO.map((c) => vero(path.join(casa, c)))];
  const file = AVVIO_DELLA_SHELL.map((n) => ({ cartella: casa, nome: n }));
  // i file di Claude nelle cartelle sopra quella del cervello (Claude Code li legge all'avvio della sessione)
  for (const su of z.antenati ?? []) {
    for (const n of FILE_DI_CLAUDE) file.push({ cartella: su, nome: n });
    scrittura.push(path.join(su, '.claude'));
  }
  const lettura = [z.dati, z.sbk, z.configurazione, ...(z.protette ?? [])].filter(Boolean).map(vero);
  // le cartelle che contengono un posto chiuso non si rinominano e non si cancellano (il contenuto sì, il resto)
  const antenati = new Set();
  for (const p of scrittura) {
    for (let su = path.dirname(p); su !== path.dirname(su); su = path.dirname(su)) antenati.add(su);
  }
  // l'unica eccezione: i suoi appunti (`cervello/lavori/`), dove il freno lascia scrivere anche un comando di lavoro
  const appunti = z.lavori ? vero(z.lavori) : null;
  return { casa, scrittura: [...new Set(scrittura)], file, lettura: [...new Set(lettura)], antenati: [...antenati], appunti };
}

/**
 * La regola del recinto, nella lingua di `sandbox-exec`.
 * @param {object} z le zone del freno (lib/freno.mjs, `zone`)
 */
export function regolaDelRecinto(z) {
  const p = postiChiusi(z);
  // le cartelle di Claude nella cartella dell'utente: .claude, .claude-qualcosa, .claude.json
  const claude = `#"^${regolaDiPercorso(p.casa)}/\\.${senzaMaiuscole('claude')}"`;
  const fileChiusi = p.file.map((f) => `(regex #"^${regolaDiPercorso(f.cartella)}/${senzaMaiuscole(f.nome)}$")`);
  const porte = [z.porta, ...(z.porteProtette ?? [])].filter((n) => Number.isInteger(n) && n > 0 && n < 65536);
  const socket = ['/var/run/docker.sock', path.join(p.casa, '.docker', 'run', 'docker.sock'), path.join(p.casa, '.colima', 'default', 'docker.sock')];
  return [
    '(version 1)',
    '(allow default)',
    `(deny file-write* ${[...p.scrittura.map((s) => `(subpath ${stringa(s)})`), `(regex ${claude})`, ...fileChiusi, ...p.antenati.map((a) => `(literal ${stringa(a)})`)].join(' ')})`,
    // in sandbox-exec vince l'ultima regola che combacia: l'eccezione degli appunti sta dopo il divieto
    ...(p.appunti ? [`(allow file-write* (subpath ${stringa(p.appunti)}))`] : []),
    `(deny file-read* ${[...p.lettura.map((s) => `(subpath ${stringa(s)})`), `(regex ${claude})`].join(' ')})`,
    '(deny appleevent-send)',
    '(deny job-creation)',
    '(deny mach-lookup (global-name-regex #"^com\\.apple\\.(coreservices\\.launchservicesd|lsd\\.|cfprefsd\\.)"))',
    '(deny process-exec (literal "/usr/bin/crontab") (literal "/usr/bin/at") (literal "/usr/bin/batch"))',
    `(deny network-outbound ${[...porte.map((n) => `(remote ip "localhost:${n}")`), '(remote ip "localhost:22")', ...socket.map((s) => `(remote unix-socket (path-literal ${stringa(s)}))`)].join(' ')})`,
  ].join('\n');
}

/** Un testo fra apici per la shell: l'apice dentro diventa '\''. */
function fraApici(testo) {
  return `'${String(testo).replace(/'/g, "'\\''")}'`;
}

/** La shell con cui gira il comando nel recinto: quella della persona se è zsh o bash, altrimenti zsh. */
export function shellDelRecinto(ambiente = process.env) {
  const s = String(ambiente.SHELL ?? '');
  return /^\/(usr\/local\/bin|opt\/homebrew\/bin|bin|usr\/bin)\/(zsh|bash)$/.test(s) && fs.existsSync(s) ? s : '/bin/zsh';
}

/**
 * Il comando chiuso nel recinto: `sandbox-exec -p '<regola>' <shell> -c '<comando>'`. Il comando resta identico, parola
 * per parola: cambia solo che parte dentro il recinto.
 */
export function nelRecinto(comando, z, { shell = shellDelRecinto() } = {}) {
  return `${SANDBOX_EXEC} -p ${fraApici(regolaDelRecinto(z))} ${shell} -c ${fraApici(comando)}`;
}
