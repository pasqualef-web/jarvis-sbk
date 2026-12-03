// Il recinto: la barriera del sistema per i programmi che il cervello lancia nelle cartelle aperte (solo sul Mac).
//
// Il freno (lib/freno.mjs) guarda il comando, non quello che fa il programma: uno script, un `npm test`, un programma
// scritto dal cervello girano con i permessi della persona e potrebbero scrivere ovunque, anche nel freno stesso o
// nelle scelte della persona, e leggere le sue chiavi. Per questo, in modalità vero, il gancio fa partire ogni comando
// che non è di Jarvis dentro un recinto di macOS (`sandbox-exec`, il meccanismo con cui macOS chiude anche i suoi
// programmi). Il recinto vale per il comando e per tutto quello che lancia, e non si toglie da dentro. Dentro:
// - la cartella utente è chiusa di serie nelle parti nascoste (`~/.qualcosa`) e in `~/Library`, in lettura e in
//   scrittura, con un elenco corto di aperture per gli strumenti (cache di npm, pip, Swift; `~/.gitconfig` in sola
//   lettura). L'elenco è stato ricavato provando dal vero git, node, npm, python3, pip e swift nel recinto (TAPPA A-BIS);
// - il portachiavi del Mac non si raggiunge (niente `security`, niente `gh auth token`);
// - i file di chiavi per nome (`.env`, chiavi private, file di accesso: le stesse regole del freno) non si leggono e non
//   si scrivono, dappertutto tranne nelle cartelle di lavoro che la persona ha elencato una per una;
// - non si scrive nell'assistente stesso (il programma, il Node e l'app che fanno girare il gancio, la cartella dei
//   dati e la configurazione), in quella di SBK, negli altri assistenti dichiarati, nelle cartelle di Claude, nei posti
//   da cui al prossimo avvio partirebbe del codice (file di avvio della shell, LaunchAgents, preferenze) e nelle
//   istruzioni degli assistenti, ovunque (CLAUDE.md, AGENTS.md, .mcp.json, cartelle .claude, .cursor e .codex);
// - non si leggono la cartella dei dati (dentro c'è il segreto del pannello), la configurazione e le cartelle di Claude;
// - le cartelle che la persona tiene chiuse non si leggono e non si scrivono, e vincono su tutto;
// - non si rinominano le cartelle che contengono questi posti: li porterebbero fuori;
// - non si fa partire codice fuori dal recinto: niente messaggi ad altre app (Apple Events, `osascript`), niente app
//   aperte con LaunchServices (`open`), niente lavori nuovi di launchd, cron o at, niente altri assistenti (claude,
//   codex…), niente Docker, niente ssh verso questo computer, niente pannello e niente porte di un altro assistente.
// Tutto il resto resta com'è: leggere e scrivere nelle cartelle aperte, la rete, git, npm, le prove.
//
// Un comando che la persona ha confermato dal pannello (`conChiavi`, per esempio `git push`) parte in un recinto uguale,
// ma con le chiavi in lettura e il portachiavi aperti: gli servono per pubblicare. Le scritture restano chiuse uguali.
//
// Qui c'è solo la regola (testo puro, da `zone` del freno): la applica il gancio, cervello/ganci/freno.mjs.

import fs from 'node:fs';
import path from 'node:path';
import { dovePortaComunque } from './percorsi.mjs';

export const SANDBOX_EXEC = '/usr/bin/sandbox-exec';

/** I file nella cartella dell'utente che fanno partire codice quando si apre una shell o ci si collega. */
const AVVIO_DELLA_SHELL = ['.zshrc', '.zshenv', '.zprofile', '.zlogin', '.zlogout', '.bashrc', '.bash_profile', '.bash_login',
  '.bash_logout', '.profile', '.inputrc', '.gitconfig', '.mcp.json'];
/** Le cartelle nella cartella dell'utente da cui parte codice da solo, o che altri programmi eseguono. */
const CARTELLE_DI_AVVIO = ['.ssh', '.config/fish', '.config/git', '.oh-my-zsh', 'Library/LaunchAgents', 'Library/Preferences',
  'Library/Application Support/com.apple.backgroundtaskmanagementagent'];
/** I file che Claude Code legge all'avvio dalle cartelle sopra quella del cervello. */
const FILE_DI_CLAUDE = ['CLAUDE.md', 'CLAUDE.local.md', '.mcp.json'];

/**
 * Le aperture nella cartella utente chiusa: cache e strumenti di sviluppo. Provate dal vero (3/12/2026) con git, node,
 * npm (anche la cache e `npm install`), python3, pip (anche un ambiente nuovo) e swift (anche `swift build`).
 * `scrittura`: si leggono e si scrivono; `lettura`: si leggono soltanto.
 */
export const APERTURE = Object.freeze({
  scrittura: Object.freeze(['.npm', '.cache', '.node-gyp', '.swiftpm', '.nvm', '.pyenv', '.cargo', '.rustup', '.bun', '.deno', '.yarn',
    '.pnpm-store', 'Library/Caches/pip', 'Library/Caches/node-gyp', 'Library/Caches/org.swift.swiftpm', 'Library/org.swift.swiftpm',
    'Library/Developer', 'Library/Python', 'Library/Caches/ms-playwright', 'Library/Caches/Yarn', 'Library/pnpm', 'Library/Caches/pnpm',
    'Library/Caches/typescript', 'Library/Caches/deno', 'Library/Caches/go-build', 'Library/Caches/Cypress']),
  lettura: Object.freeze(['.gitconfig', '.gitignore_global', '.gitignore', '.config/git', '.CFUserTextEncoding', '.local/bin', '.local/lib']),
});

/** I file di chiavi per nome (le stesse regole del freno, `FILE_DI_CHIAVI`), come pezzi di regola senza maiuscole. */
const NOMI_DI_CHIAVI = [
  '\\.env(\\.[^/]*)?', '[^/]+\\.(pem|key|p12|pfx|jks|keystore|kdbx|ppk)', 'id_(rsa|dsa|ecdsa|ed25519)(\\.pub)?', '\\.netrc', '_netrc',
  '\\.npmrc', '\\.pypirc', '\\.git-credentials', '\\.htpasswd', '\\.vault-token', 'credentials(\\.json|\\.ya?ml|\\.xml|\\.toml)?',
  'secrets?(\\.json|\\.ya?ml|\\.toml|\\.env)?', '\\.?token(\\.json|\\.txt)?', 'service[-_]?account[^/]*\\.json', '[^/]+\\.keychain(-db)?',
];
/** Le cartelle di chiavi per nome (`CARTELLE_DI_CHIAVI` del freno). */
const CARTELLE_DI_CHIAVI = ['\\.ssh', '\\.aws', '\\.gnupg', '\\.gpg', '\\.kube', '\\.docker', '\\.azure', '\\.gcloud', 'gcloud', '\\.password-store', '\\.op', 'keychains?'];
/** Gli esempi di `.env` non hanno chiavi: si leggono. */
const ESEMPI_DI_CHIAVI = '\\.env\\.(example|sample|template|dist|defaults)';
/**
 * I certificati pubblici delle autorità (servono a curl, git, python e pip per controllare le connessioni https): hanno
 * nomi in `.pem` come le chiavi, ma dentro non c'è niente di segreto (una chiave privata si chiama `…key.pem` o `.key`).
 * Visto dal vero: senza, curl e git si fermano su `/etc/ssl/cert.pem` e pip su un suo `tmp…cacert.pem` temporaneo.
 */
const CERTIFICATI_PUBBLICI = '[^/]*(cacert|cert|ca-bundle|ca-certificates|tls-ca-bundle|ca-root-nss|cabundle)\\.(pem|crt)';
const CARTELLE_DI_CERTIFICATI = ['/private/etc/ssl', '/etc/ssl', '/System/Library/Keychains', '/System/Library/Security'];
/** Le istruzioni degli assistenti: non si scrivono da nessuna parte. */
const FILE_DI_ISTRUZIONI = ['claude\\.md', 'claude\\.local\\.md', 'agents\\.md', '\\.mcp\\.json'];
const CARTELLE_DI_ISTRUZIONI = ['\\.claude', '\\.cursor', '\\.codex'];
/** Gli altri assistenti da riga di comando: non partono dal recinto (con il loro nome, o come pacchetto di Node). */
const ALTRI_ASSISTENTI = ['claude', 'claude-code', 'codex', 'cursor-agent', 'aider', 'gemini', 'opencode', 'goose', 'qwen', 'crush', 'copilot', 'amp', 'droid', 'kiro-cli'];
const PACCHETTI_DI_ASSISTENTI = ['@anthropic-ai/claude-code', '@openai/codex', '@google/gemini-cli', '@sourcegraph/amp', 'opencode-ai', '@qwen-code/qwen-code'];

/** Il recinto c'è su questo computer? Solo sul Mac, e solo se `sandbox-exec` c'è. */
export function recintoDisponibile({ piattaforma = process.platform, esiste = fs.existsSync } = {}) {
  return piattaforma === 'darwin' && esiste(SANDBOX_EXEC);
}

/** Dove porta davvero un percorso, anche se l'ultima parte non c'è ancora: il recinto confronta i percorsi veri. */
function vero(percorso) {
  return dovePortaComunque(percorso);
}

/** Un testo fra virgolette per la regola: barre e virgolette con la barra davanti. */
function stringa(testo) {
  return `"${String(testo).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

/** Un nome qualunque, maiuscole e minuscole comprese (sul Mac `.ZSHRC` e `.zshrc` sono lo stesso file). */
function senzaMaiuscole(nome) {
  return [...nome].map((c) => (/[a-z]/i.test(c) ? `[${c.toLowerCase()}${c.toUpperCase()}]` : regolaDiPercorso(c))).join('');
}

/**
 * Un pezzo di regola già scritto (con `\\.`, `(…|…)`, `[^/]`) che vale con maiuscole e minuscole: ogni lettera fuori
 * dalle parentesi quadre e senza la barra davanti diventa `[aA]`.
 */
function regolaSenzaMaiuscole(pezzo) {
  let fuori = '';
  let quadre = false;
  for (let i = 0; i < pezzo.length; i += 1) {
    const c = pezzo[i];
    if (c === '\\') {
      fuori += c + (pezzo[i + 1] ?? '');
      i += 1;
    } else if (c === '[') {
      quadre = true;
      fuori += c;
    } else if (c === ']') {
      quadre = false;
      fuori += c;
    } else if (!quadre && /[a-z]/i.test(c)) {
      fuori += `[${c.toLowerCase()}${c.toUpperCase()}]`;
    } else {
      fuori += c;
    }
  }
  return fuori;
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

/** Le cartelle che contengono un percorso, fino alla radice del disco (lui escluso). */
function sopra(p) {
  const su = [];
  for (let c = path.dirname(p); c !== path.dirname(c); c = path.dirname(c)) su.push(c);
  return su;
}

/**
 * I posti del recinto, dalle zone del freno: `scrittura` (sottocartelle intere chiuse in scrittura), `file` (nomi esatti
 * nella loro cartella, maiuscole comprese), `lettura`, `chiuse` (le cartelle che la persona tiene chiuse), `antenati`
 * (le cartelle che li contengono: non si rinominano), `lavoro` (le cartelle di lavoro elencate una per una).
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
  const chiuse = [...new Set([...(z.chiuse ?? []), ...(z.chiuseVere ?? [])].filter((c) => typeof c === 'string' && path.isAbsolute(c)).map(vero))];
  // le cartelle che contengono un posto chiuso non si rinominano e non si cancellano (il contenuto sì, il resto)
  const antenati = new Set();
  for (const p of [...scrittura, ...chiuse]) for (const su of sopra(p)) antenati.add(su);
  // l'unica eccezione: i suoi appunti (`cervello/lavori/`), dove il freno lascia scrivere anche un comando di lavoro
  const appunti = z.lavori ? vero(z.lavori) : null;
  const lavoro = (z.permessi?.file?.acceso === true && Array.isArray(z.permessi.file.cartelle) ? z.permessi.file.cartelle : []).map(vero);
  return { casa, scrittura: [...new Set(scrittura)], file, lettura: [...new Set(lettura)], chiuse, antenati: [...antenati], appunti, lavoro };
}

/**
 * La regola del recinto, nella lingua di `sandbox-exec`. In `sandbox-exec` vince l'ultima regola che combacia: si va dal
 * più largo al più stretto, e quello che deve restare chiuso sempre sta in fondo.
 * @param {object} z le zone del freno (lib/freno.mjs, `zone`)
 * @param {{ conChiavi?: boolean }} [come] `conChiavi`: un comando confermato dalla persona, che può leggere le chiavi
 */
export function regolaDelRecinto(z, { conChiavi = false } = {}) {
  const p = postiChiusi(z);
  const casa = regolaDiPercorso(p.casa);
  const sotto = (pezzo) => `(subpath ${stringa(path.join(p.casa, pezzo))})`;
  const esatto = (pezzo) => `(literal ${stringa(path.join(p.casa, pezzo))})`;
  // le cartelle di Claude nella cartella dell'utente: .claude, .claude-qualcosa, .claude.json
  const claude = `(regex #"^${casa}/\\.${senzaMaiuscole('claude')}")`;
  const fileChiusi = p.file.map((f) => `(regex #"^${regolaDiPercorso(f.cartella)}/${senzaMaiuscole(f.nome)}$")`);
  const nomiDiChiavi = regolaSenzaMaiuscole(`(${NOMI_DI_CHIAVI.join('|')})`);
  const cartelleDiChiavi = regolaSenzaMaiuscole(`(${CARTELLE_DI_CHIAVI.join('|')})`);
  const chiavi = [`(regex #"/${nomiDiChiavi}$")`, `(regex #"/${cartelleDiChiavi}(/|$)")`];
  const chiaviNelLavoro = p.lavoro.flatMap((l) => [
    `(regex #"^${regolaDiPercorso(l)}/(.*/)?${nomiDiChiavi}$")`,
    `(regex #"^${regolaDiPercorso(l)}/(.*/)?${cartelleDiChiavi}(/|$)")`,
  ]);
  const istruzioni = [
    `(regex #"/${regolaSenzaMaiuscole(`(${FILE_DI_ISTRUZIONI.join('|')})`)}$")`,
    `(regex #"/${regolaSenzaMaiuscole(`(${CARTELLE_DI_ISTRUZIONI.join('|')})`)}(/|$)")`,
  ];
  const nascosti = `(regex #"^${casa}/\\.")`;
  // per arrivare a un'apertura (`mkdir -p`, `realpath`) servono i dati di base delle cartelle sopra: non il contenuto
  const sopraAperture = [...new Set([...APERTURE.scrittura, ...APERTURE.lettura].flatMap((a) => {
    const pezzi = a.split('/');
    return pezzi.slice(0, -1).map((_, i) => pezzi.slice(0, i + 1).join('/'));
  }))];
  const porte = [z.porta, ...(z.porteProtette ?? [])].filter((n) => Number.isInteger(n) && n > 0 && n < 65536);
  const socket = ['/var/run/docker.sock', path.join(p.casa, '.docker', 'run', 'docker.sock'), path.join(p.casa, '.colima', 'default', 'docker.sock')];
  const portachiavi = conChiavi ? '' : '|SecurityServer|securityd|secd|security\\.';
  return [
    '(version 1)',
    '(allow default)',
    // 1. la cartella utente: Library chiusa e le parti nascoste chiuse (per un comando confermato, solo in scrittura:
    //    ~/.ssh, ~/.aws, ~/.config/gh gli servono), con le aperture per gli strumenti
    `(deny file-read* file-write* ${sotto('Library')})`,
    `(deny ${conChiavi ? 'file-write*' : 'file-read* file-write*'} ${nascosti})`,
    // il portachiavi, per un comando confermato: `security` (e con lui gh e git) legge i file in ~/Library/Keychains
    ...(conChiavi ? [`(allow file-read* ${sotto('Library/Keychains')})`] : []),
    `(allow file-read* file-write* ${APERTURE.scrittura.map(sotto).join(' ')})`,
    `(allow file-read* ${APERTURE.lettura.map((a) => (/^\.(local|config)\//.test(a) ? sotto(a) : esatto(a))).join(' ')})`,
    `(allow file-read-metadata ${sopraAperture.map(esatto).join(' ')})`,
    // 2. i file di chiavi per nome, dappertutto; dentro le cartelle di lavoro elencate i programmi del progetto li usano
    `(deny ${conChiavi ? 'file-write*' : 'file-read-data file-write*'} ${chiavi.join(' ')})`,
    `(allow file-read-data (regex #"/${regolaSenzaMaiuscole(ESEMPI_DI_CHIAVI)}$") ${CARTELLE_DI_CERTIFICATI.map((c) => `(subpath ${stringa(c)})`).join(' ')})`,
    // pip, per esempio, li copia in un file temporaneo (`tmp…cacert.pem`): si leggono e si scrivono
    `(allow file-read-data file-write* (regex #"/${regolaSenzaMaiuscole(CERTIFICATI_PUBBLICI)}$"))`,
    ...(chiaviNelLavoro.length ? [`(allow file-read-data file-write* ${chiaviNelLavoro.join(' ')})`] : []),
    // 3. l'assistente, Claude, i file e le cartelle di avvio: mai in scrittura (e le cartelle che li contengono non si
    //    rinominano); i suoi appunti sono l'unica eccezione
    `(deny file-write* ${[...p.scrittura.map((s) => `(subpath ${stringa(s)})`), claude, ...fileChiusi, ...p.antenati.map((a) => `(literal ${stringa(a)})`)].join(' ')})`,
    ...(p.appunti ? [`(allow file-write* (subpath ${stringa(p.appunti)}))`] : []),
    // 4. le istruzioni degli assistenti: da nessuna parte, nemmeno negli appunti
    `(deny file-write* ${istruzioni.join(' ')})`,
    // 5. in lettura: i dati, la configurazione, SBK, gli altri assistenti, Claude
    `(deny file-read* ${[...p.lettura.map((s) => `(subpath ${stringa(s)})`), claude].join(' ')})`,
    // 6. le cartelle che la persona tiene chiuse: vincono su tutto
    ...(p.chiuse.length ? [`(deny file-read* file-write* ${p.chiuse.map((c) => `(subpath ${stringa(c)})`).join(' ')})`] : []),
    // 7. niente codice fuori dal recinto: altre app, launchd, LaunchServices, preferenze, portachiavi, altri assistenti
    '(deny appleevent-send)',
    '(deny job-creation)',
    `(deny mach-lookup (global-name-regex #"^com\\.apple\\.(coreservices\\.launchservicesd|lsd\\.|cfprefsd\\.${portachiavi})"))`,
    `(deny process-exec (literal "/usr/bin/crontab") (literal "/usr/bin/at") (literal "/usr/bin/batch") (literal "/usr/bin/osascript") ${sotto('.local/share/claude')} (regex #"/${regolaSenzaMaiuscole(`(${ALTRI_ASSISTENTI.join('|')})`)}$"))`,
    `(deny file-read* ${PACCHETTI_DI_ASSISTENTI.map((n) => `(regex #"/node_modules/${regolaDiPercorso(n)}/")`).join(' ')})`,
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
export function nelRecinto(comando, z, { shell = shellDelRecinto(), conChiavi = false } = {}) {
  return `${SANDBOX_EXEC} -p ${fraApici(regolaDelRecinto(z, { conChiavi }))} ${shell} -c ${fraApici(comando)}`;
}
