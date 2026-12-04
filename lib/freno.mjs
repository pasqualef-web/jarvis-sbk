// Il freno: decide cosa può fare il cervello PRIMA che uno strumento parta. Qui c'è solo il giudizio, senza
// leggere né scrivere niente: il gancio (`cervello/ganci/freno.mjs`) gli passa lo strumento e lo applica.
//
// Quattro esiti:
// - `nega`     non si fa, mai;
// - `conferma` è un comando delicato: serve il sì della persona;
// - `permetti` si fa senza chiedere: i comandi di Jarvis, e in modalità vero tutto quello che è nell'elenco;
// - `passa`    il freno non ha niente da dire: decide il normale modo dei permessi di Claude Code.
//
// Due modalità, due logiche diverse:
// - ESEMPIO: il cervello lavora ai task di esempio. Il freno è un elenco di divieti: connettori, invii, file e
//   indirizzi di Jarvis, più i comandi delicati che vogliono una conferma. Guarda nomi, percorsi e testo dei
//   comandi: un comando delicato scritto in chiaro lo ferma, del codice nascosto in uno script no. Non è una gabbia.
// - VERO: il cervello lavora con le fonti vere della persona. Il freno è un elenco di cose PERMESSE, e tutto il resto
//   è negato. Di base passano solo gli strumenti di lettura dei connettori scelti, i comandi di Jarvis, la lettura
//   dei file del progetto e la scrittura nella cartella `lavori/`: verso fuori si legge soltanto. Ogni interruttore
//   della pagina «Cosa può fare» (lib/permessi.mjs), acceso dalla persona, aggiunge all'elenco solo il suo pezzo:
//   - `file`:  nelle cartelle di lavoro scelte si legge, si scrive e si lanciano comandi; i comandi delicati
//              (cancellare, `git push`, una scrittura in rete, un comando sul sistema, una scrittura fuori dalle
//              cartelle) passano dalla conferma della persona, come in modalità esempio. Con «Accesso completo al
//              disco» le cartelle di lavoro sono anche la cartella utente e i dischi collegati, tranne quello che
//              resta chiuso sempre (vedi `cartellaAperta`); i programmi lanciati lì partono nel recinto del sistema
//              (lib/recinto.mjs, il gancio);
//   - `bozze`: gli strumenti dei connettori che creano o aggiornano una BOZZA; inviare resta negato;
//   - `task`:  `create_task` e `update_task` (sui task della persona) del task manager; cancellare e commentare no.
//   Uno strumento che il freno non conosce resta negato da solo. Negati sempre, a interruttori accesi: inviare,
//   soldi, la cartella dati, le configurazioni di Claude Code, chiavi e credenziali, le cose di un altro assistente.
//   Per le cartelle di lavoro il freno guarda dove portano davvero i percorsi (collegamenti compresi): è l'unico
//   punto in cui legge il disco.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { TASK_MANAGER, TASK_SCRIVIBILI } from './collega/taskmanager.mjs';
import { DOVE_SI_ACCENDE, chiusoNelDisco, permessiSpenti, radiciDelDisco } from './permessi.mjs';
import { CollegamentoIgnoto, comeLoScrive, dovePorta, dovePortaComunque } from './percorsi.mjs';
import { appDelNode } from './recinto.mjs';
import { canaleDi } from './invii.mjs';
import { giudicaImmagineDellaChat } from './immagini.mjs';

const SCRITTURA = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit']);
const LETTURA = new Set(['Read', 'Grep', 'Glob', 'LS']);
const A_TAPPETO = new Set(['Grep', 'Glob', 'LS']);
const TERMINALE = new Set(['Bash', 'PowerShell']);
/**
 * Gli strumenti interni di Claude Code che in modalità vero possono passare: non escono dalla sessione.
 * Restano fuori apposta quelli che parlano con l'esterno o con altre sessioni (web, pubblicazioni, notifiche,
 * messaggi ad altre sessioni, attività programmate, controllo del computer o del browser).
 */
const INTERNI = new Set([
  'Skill', 'Agent', 'Task', 'TodoWrite', 'ToolSearch', 'SlashCommand',
  'BashOutput', 'KillShell', 'KillBash', 'TaskOutput', 'TaskStop', 'TaskGet', 'TaskList', 'TaskCreate', 'TaskUpdate',
  'EnterPlanMode', 'ExitPlanMode', 'Yield', 'ListAgents',
]);

const USA_I_COMANDI = 'Passa dai comandi: `node ../jarvis.mjs …` (vedi CLAUDE.md).';

/** Un percorso in una forma confrontabile: assoluto, con le barre dritte, minuscolo su Windows. */
function forma(percorso, piattaforma) {
  const assoluto = path.resolve(percorso).replace(/\\/g, '/').replace(/\/+$/, '');
  return piattaforma === 'win32' ? assoluto.toLowerCase() : assoluto;
}

function dentro(cartella, percorso, piattaforma) {
  const base = forma(cartella, piattaforma);
  const dove = forma(percorso, piattaforma);
  return dove === base || dove.startsWith(`${base}/`);
}

/**
 * Le zone del freno, ricavate dalla configurazione.
 * @param {object} config configurazione normalizzata
 * @param {{ casa?: string, mieiTask?: string[]|null, node?: string, volumi?: string }} [dove] la cartella dell'utente
 *   (si cambia solo nelle prove); `mieiTask`: i codici dei task della persona letti dal task manager (li passa il
 *   gancio, dalla cartella dati): con «Aggiornare i miei task» acceso, `update_task` passa solo su quelli; `node`: il
 *   Node che fa girare il gancio (di base questo: nell'assistente installato sul Mac sta dentro l'app); `volumi`: dove
 *   stanno i dischi collegati (si cambia solo nelle prove)
 */
/**
 * Dove sta SBK incluso nell'app (il suo Python e il suo codice, `Contents/Resources/sbk-incluso`): accanto al Node
 * dell'app, nel comando di SBK scritto in configurazione (lib/sbk/incluso.mjs), o in JARVIS_SBK_INCLUSO (prove e chi
 * sviluppa). Il cervello non lo legge e non lo lancia: SBK si usa attraverso i comandi di Jarvis.
 */
function sbkInclusoDi(config, node) {
  const posti = [];
  if (config.sbk?.incluso) {
    if (appDelNode(node)) posti.push(path.join(path.dirname(path.dirname(node)), 'Resources', 'sbk-incluso'));
    for (const pezzo of Array.isArray(config.sbk.comando) ? config.sbk.comando : []) {
      const m = /^(?:[A-Z_]+=)?(\/.*?\/sbk-incluso)(?:\/|$)/.exec(String(pezzo));
      if (m) posti.push(m[1]);
    }
  }
  const dalloSviluppo = process.env.JARVIS_SBK_INCLUSO;
  if (typeof dalloSviluppo === 'string' && path.isAbsolute(dalloSviluppo)) posti.push(dalloSviluppo);
  return [...new Set(posti.map((p) => path.resolve(p)))];
}

export function zone(config, { casa = os.homedir(), mieiTask = null, node = process.execPath, volumi, fileConfig = null } = {}) {
  // la cartella di configurazione con cui parte il cervello (l'account): dentro ci sono le sue credenziali
  const suoAmbiente = config.cervello?.ambiente ?? {};
  const chiave = Object.keys(suoAmbiente).find((nome) => nome.toLowerCase() === 'claude_config_dir');
  const account = chiave && suoAmbiente[chiave] ? [path.resolve(suoAmbiente[chiave])] : [];
  const z = {
    modo: config.modo,
    radice: config.radice,
    dati: config.cartellaDati,
    sbk: config.sbk.cartellaDati,
    // il Python e il codice di SBK dentro l'app (sul Mac, con SBK incluso): chiusi come la sua cartella dati
    sbkIncluso: sbkInclusoDi(config, node),
    // l'unico posto dentro il progetto dove il cervello può scrivere: i suoi appunti e i file per `fonte …`
    lavori: path.join(config.radice, 'cervello', 'lavori'),
    porta: config.porta,
    // nella cartella dell'utente, tutto quello che comincia per `.claude` (configurazioni e credenziali di ogni
    // account) non si legge e non si tocca, in nessuna modalità
    casa,
    // cose di un altro assistente sulla stessa macchina, e la cartella dell'account: mai toccate
    protette: [...config.protetti.cartelle, ...account],
    porteProtette: config.protetti.porte,
    connettori: config.fonti.connettori,
    strumentiLettura: config.fonti.strumentiLettura,
    // con «Preparare bozze nei miei strumenti» acceso: le bozze che dal nome non si riconoscono (accanto a strumentiLettura)
    strumentiBozza: config.fonti.strumentiBozza ?? [],
    strumentiNegati: config.fonti.strumentiNegati,
    // «Come mando i messaggi» (lib/invii.mjs): in Automatico, gli strumenti che inviano dei canali accesi. Solo in
    // modalità vero e solo da `caricaConfig` (applicaInvii): altrimenti nessuno
    invii: config.modo === 'vero' && config.invii?.strumenti ? { strumenti: { ...config.invii.strumenti } } : { strumenti: {} },
    // i connettori «a richiesta» accesi in Collega (lib/collega/altri.mjs): solo lettura, solo quando un ordine li chiede
    aRichiesta: Array.isArray(config.fonti.aRichiesta) ? config.fonti.aRichiesta : [],
    // «Cosa può fare»: gli interruttori della persona (lib/permessi.mjs). Solo in modalità vero, e solo se letti
    // da `caricaConfig`: una configurazione normalizzata a mano li ha tutti spenti
    permessi: config.modo === 'vero' && config.permessi ? config.permessi : permessiSpenti(),
    // il connettore del task manager su cui «Aggiornare i miei task» lascia scrivere: quello collegato dalla pagina
    // (assistente installato) oppure quello di serie (TASK_MANAGER.server), se è fra i connettori scelti in configurazione
    serverTask: config.taskManager?.server ?? (config.fonti.connettori.includes(TASK_MANAGER.server) ? TASK_MANAGER.server : null),
    mieiTask: Array.isArray(mieiTask) ? mieiTask : null,
    // l'assistente fuori dalla sua cartella: l'app che contiene il Node del gancio (sul Mac, l'app installata) e la
    // cartella di quel Node. Si leggono, non si scrivono: chi ci scrive cambia il programma che fa girare il freno
    programma: [...new Set([appDelNode(node), path.dirname(node), path.dirname(dovePortaComunque(node))].filter(Boolean))],
    // le cartelle sopra quella del cervello: Claude Code legge all'avvio i loro CLAUDE.md, che non si scrivono
    antenati: antenatiDi(dovePortaComunque(path.join(config.radice, 'cervello'))),
    // il file della configurazione con cui gira il gancio (lo passa il gancio), e nell'assistente installato la sua
    // cartella intera (configurazione, dati, copia del programma): il recinto non ci lascia scrivere
    configurazione: fileConfig ? path.resolve(fileConfig) : null,
    cartellaAssistente: fileConfig && config.installato === true ? path.dirname(path.resolve(fileConfig)) : null,
  };
  // «Accesso completo al disco» (solo con «Lavorare a file e programmi» acceso): la cartella utente e i dischi collegati
  z.disco = z.permessi.file?.acceso === true && z.permessi.file?.discoCompleto === true;
  z.radici = z.disco ? radiciDelDisco({ casa, ...(volumi ? { volumi } : {}) }) : [];
  // «Cartelle da tenere chiuse» (sotto l'accesso completo al disco): chiuse in lettura e scrittura, vincono su tutto
  z.chiuse = (Array.isArray(z.permessi.file?.chiuse) ? z.permessi.file.chiuse : []).filter((c) => typeof c === 'string' && path.isAbsolute(c));
  z.chiuseVere = z.chiuse.map(dovePortaComunque);
  // con le cartelle di lavoro il freno guarda dove porta davvero un percorso (collegamenti risolti): le zone si
  // confrontano anche risolte, altrimenti un collegamento verso una zona scritta con un altro nome (su Mac /var e
  // /private/var) sfuggirebbe
  if (cartelleDiLavoro(z).length) {
    const vera = (p) => (typeof p === 'string' && p ? dovePortaComunque(p) : p);
    z.veri = { radice: vera(z.radice), lavori: vera(z.lavori), dati: vera(z.dati), sbk: vera(z.sbk), casa: vera(z.casa), protette: z.protette.map(vera) };
  }
  return z;
}

/** Le cartelle che contengono `cartella`, dalla più vicina alla radice del disco (lei esclusa). */
function antenatiDi(cartella) {
  const su = [];
  for (let c = path.dirname(cartella); ; c = path.dirname(c)) {
    su.push(c);
    if (path.dirname(c) === c) break;
  }
  return su;
}

/** Vero se il percorso già risolto sta nella zona `nome`, scritta com'è nella configurazione oppure risolta. */
function inZona(z, nome, vero, piattaforma) {
  return dentro(z[nome], vero, piattaforma) || Boolean(z.veri?.[nome] && dentro(z.veri[nome], vero, piattaforma));
}

/**
 * Le cartelle di lavoro in cui si può lavorare adesso: nessuna se l'interruttore è spento. Con l'accesso completo al
 * disco anche la cartella utente e i dischi collegati (con le eccezioni di `cartellaAperta`).
 */
function cartelleDiLavoro(z) {
  const f = z.permessi?.file;
  return f?.acceso === true ? [...(Array.isArray(f.cartelle) ? f.cartelle : []), ...(z.radici ?? [])] : [];
}

/**
 * La cartella di lavoro aperta in cui sta un percorso già risolto, oppure null. Le cartelle scelte una per una valgono
 * intere (le ha controllate `controllaCartella`); con l'accesso completo al disco, nella cartella utente restano
 * chiuse le cartelle e i file nascosti e Library (lib/permessi.mjs, `chiusoNelDisco`). Le zone chiuse (dati, Claude,
 * SBK, un altro assistente) e il programma si guardano a parte, prima.
 */
function cartellaAperta(vero, z, piattaforma) {
  const cartelle = z.permessi?.file?.acceso === true && Array.isArray(z.permessi.file.cartelle) ? z.permessi.file.cartelle : [];
  const scelta = cartelle.find((c) => dentro(c, vero, piattaforma));
  if (scelta) return scelta;
  const radice = (z.radici ?? []).find((r) => dentro(r, vero, piattaforma));
  if (!radice || chiusoNelDisco(vero, z.veri?.casa ?? veroPercorso(z.casa))) return null;
  return radice;
}

/** Il percorso, già risolto, è dell'assistente fuori dalla sua cartella (la sua app, il suo Node)? */
function delProgramma(vero, z, piattaforma) {
  return (z.programma ?? []).some((p) => dentro(p, vero, piattaforma) || dentro(veroPercorso(p), vero, piattaforma));
}

/** C'è qualcosa con questo nome (anche un collegamento rotto) nella cartella `qui`? */
function esisteQui(qui, nome) {
  try {
    fs.lstatSync(path.resolve(qui, nome));
    return true;
  } catch {
    return false;
  }
}

/** Il percorso, già risolto, è la cartella utente o una che la contiene? (Con l'accesso completo, troppo larga.) */
function largaComeLaCasa(vero, z, piattaforma) {
  const casa = z.veri?.casa ?? veroPercorso(z.casa);
  return dentro(vero, casa, piattaforma);
}

/** Un file che Claude Code legge all'avvio, in una cartella sopra quella del cervello (CLAUDE.md, .mcp.json)? */
const FILE_DI_AVVIO_DI_CLAUDE = /^(CLAUDE(\.local)?\.md|\.mcp\.json)$/i;
function diAvvioDelCervello(vero, z, piattaforma) {
  return FILE_DI_AVVIO_DI_CLAUDE.test(path.basename(vero)) && (z.antenati ?? []).some((a) => forma(a, piattaforma) === forma(path.dirname(vero), piattaforma));
}
const NEGA_AVVIO_CLAUDE = 'I file CLAUDE.md e .mcp.json nelle cartelle sopra quella del cervello li legge Claude Code quando il cervello si accende: non si scrivono.';

/**
 * Dove porta davvero un percorso: i collegamenti risolti un pezzo alla volta, anche quelli che portano a un file che non
 * c'è ancora (lib/percorsi.mjs). Se non si sa dove porta lancia `CollegamentoIgnoto`, e `giudica` nega.
 */
function veroPercorso(percorso) {
  return dovePorta(percorso);
}

/** I file con le istruzioni di un assistente: chi li scrive fa eseguire comandi alla prossima sessione che li legge. */
const FILE_DI_ISTRUZIONI = /^(CLAUDE(\.local)?\.md|AGENTS\.md|\.mcp\.json)$/i;
const CARTELLE_DI_ISTRUZIONI = /^\.(claude|cursor|codex)$/i;
/** Il percorso è un file di istruzioni di un assistente, o sta sotto una cartella `.claude`, `.cursor` o `.codex`? */
export function diIstruzioni(percorso) {
  const pezzi = path.resolve(String(percorso)).split(/[\\/]/).filter(Boolean);
  return FILE_DI_ISTRUZIONI.test(pezzi.at(-1) ?? '') || pezzi.some((p) => CARTELLE_DI_ISTRUZIONI.test(p));
}
const NEGA_ISTRUZIONI = 'I file con le istruzioni degli assistenti (CLAUDE.md, CLAUDE.local.md, AGENTS.md, .mcp.json e quello che sta nelle cartelle .claude, .cursor e .codex) non si scrivono, da nessuna parte, nemmeno nelle cartelle di lavoro: un altro assistente li leggerebbe come ordini. Leggerli va bene; se serve cambiarli, dillo alla persona.';
const NEGA_CHIUSA = 'Questa cartella la persona l\'ha messa fra quelle da tenere chiuse: non si legge e non si scrive, con nessuno strumento e nessun comando.';
const NEGA_COLLEGAMENTO = (e) => `${e.message} Un collegamento di cui non si sa dove porta non si usa.`;

/** Il percorso, già risolto, sta in una delle cartelle che la persona tiene chiuse? */
function inChiusa(vero, z, piattaforma) {
  return [...(z.chiuse ?? []), ...(z.chiuseVere ?? [])].some((c) => dentro(c, vero, piattaforma));
}

/** Vero se il percorso sta, nella cartella dell'utente, dentro qualcosa che comincia per `.claude`. */
function diClaude(percorso, z) {
  const relativo = path.relative(path.resolve(z.casa), path.resolve(percorso));
  if (!relativo || relativo.startsWith('..') || path.isAbsolute(relativo)) return false;
  return /^\.claude/i.test(relativo.split(/[\\/]/)[0]);
}

const NEGA_DATI = `La cartella dei dati di Jarvis non si tocca a mano, nemmeno in lettura. ${USA_I_COMANDI}`;
const NEGA_SBK = `La cartella dati di SBK si legge solo attraverso i comandi (persona, cerca, giorno…) e non si scrive mai. ${USA_I_COMANDI}`;
const NEGA_SBK_INCLUSO = `Il Python e il codice di SBK dentro l'app non si leggono e non si lanciano: SBK si usa attraverso i comandi (persona, cerca, giorno…). ${USA_I_COMANDI}`;
const NEGA_FILE = 'Questi sono i file di Jarvis (codice, regole, ganci, configurazione): il cervello non li modifica. Per i tuoi file usa la cartella `lavori/` oppure una cartella fuori dal progetto.';
const NEGA_PROTETTA = 'Questa cartella è di un altro assistente che lavora sulla stessa macchina: non si legge e non si tocca.';
const NEGA_PORTA = 'Questo indirizzo è di un altro assistente che lavora sulla stessa macchina: non si chiama.';
const NEGA_VERO = 'Modalità vero: verso fuori si legge soltanto.';
const NEGA_LARGO = `${NEGA_VERO} Un comando sulla cartella utente intera (o con uno schema come * lì dentro) passerebbe anche dalle cartelle che restano chiuse (le nascoste e Library): fallo partire da una cartella più stretta.`;
const NEGA_CREDENZIALI = 'Le cartelle di configurazione di Claude Code (dentro ci sono le credenziali degli account) non si leggono e non si toccano.';
/**
 * Il file d'uscita di un comando lanciato in sottofondo (`…/tasks/<id>.output`): all'avvio il cervello provava a
 * leggere quello dell'attesa, due volte, e il freno glielo negava. Non serve: quando l'attesa finisce Claude Code lo
 * sveglia da solo. La frase dice di non riprovare, così la seconda chiamata non parte.
 */
const USCITA_IN_SOTTOFONDO = /[\\/]tasks[\\/][^\\/\s"'`]+\.output(?![\w.])/i;
const NEGA_USCITA = 'Non serve leggere l\'uscita di un comando in sottofondo: quando l\'attesa finisce, Claude Code ti sveglia da solo con la sua ultima riga. Non riprovare e non cercare altri modi: vai avanti.';

// ----- le cartelle di lavoro (solo modalità vero, con «Lavorare a file e programmi» acceso) ---------------------------

/** Cartelle che tengono chiavi e configurazioni con le credenziali: dentro una cartella di lavoro non si toccano. */
const CARTELLE_DI_CHIAVI = /^(\.ssh|\.aws|\.gnupg|\.gpg|\.kube|\.docker|\.azure|\.gcloud|gcloud|\.password-store|\.op|keychains?)$/i;
/** File di chiavi e credenziali, per nome: `.env`, chiavi private, file di accesso dei programmi. */
const FILE_DI_CHIAVI = /^(\.env(\..+)?|.+\.(pem|key|p12|pfx|jks|keystore|kdbx|ppk)|id_(rsa|dsa|ecdsa|ed25519)(\.pub)?|\.netrc|_netrc|\.npmrc|\.pypirc|\.git-credentials|\.htpasswd|\.vault-token|credentials(\.json|\.ya?ml|\.xml|\.toml)?|secrets?(\.json|\.ya?ml|\.toml|\.env)?|\.?token(\.json|\.txt)?|service[-_]?account.*\.json|.+\.keychain(-db)?)$/i;
/** Gli esempi di `.env` non hanno chiavi: si leggono. */
const ESEMPI_DI_CHIAVI = /^\.env\.(example|sample|template|dist|defaults)$/i;
const NEGA_CHIAVI = 'Chiavi e credenziali (file .env, chiavi private, cartelle come .ssh o .aws, file di accesso dei programmi) non si leggono e non si scrivono, nemmeno in una cartella di lavoro: se servono, le usa la persona.';
/** Dentro una cartella di lavoro non si scrivono le impostazioni di Claude Code e gli interni di git (ganci compresi). */
const NEGA_IMPOSTAZIONI = 'Le impostazioni di Claude Code di un progetto (.claude/) e gli interni di git (.git/) non si scrivono a mano: potrebbero far partire comandi la prossima volta che la persona ci lavora. Per git usa i comandi di git.';

/** Vero se il percorso, dentro la cartella `base`, è una chiave o una credenziale. */
function diChiavi(percorso, base) {
  const pezzi = path.relative(base, percorso).split(/[\\/]/).filter(Boolean);
  if (pezzi.some((p) => CARTELLE_DI_CHIAVI.test(p))) return true;
  const nome = pezzi.at(-1) ?? '';
  return !ESEMPI_DI_CHIAVI.test(nome) && FILE_DI_CHIAVI.test(nome);
}

/** Le zone chiuse in tutte e due le modalità, guardate su un percorso già risolto. Il motivo, oppure null. */
function zonaChiusa(vero, z, piattaforma) {
  if (inChiusa(vero, z, piattaforma)) return NEGA_CHIUSA;
  if (diClaude(vero, z) || (z.veri && diClaude(vero, { casa: z.veri.casa }))) return NEGA_CREDENZIALI;
  if ([...z.protette, ...(z.veri?.protette ?? [])].some((p) => dentro(p, vero, piattaforma))) return NEGA_PROTETTA;
  if (inZona(z, 'dati', vero, piattaforma)) return NEGA_DATI;
  if (inZona(z, 'sbk', vero, piattaforma)) return NEGA_SBK;
  return null;
}

/**
 * Un percorso in una cartella di lavoro: `permetti`, `nega`, oppure null se non sta in nessuna (decide il resto del
 * freno). Si guarda dove porta davvero: un collegamento che esce dalla cartella, o che porta nei dati, non passa.
 * `contenuto`: una ricerca che restituisce il testo dei file (Grep), da stringere a un tipo di file.
 */
function giudicaNelLavoro(percorso, { scrive, tappeto, contenuto }, z, piattaforma) {
  const cartelle = cartelleDiLavoro(z);
  if (!cartelle.length) return null;
  const vero = veroPercorso(percorso);
  const cartella = cartellaAperta(vero, z, piattaforma);
  // passa da una cartella di lavoro (anche se un collegamento lo porta altrove)?
  if (!cartella && !cartelle.some((c) => dentro(c, path.resolve(percorso), piattaforma) || dentro(c, vero, piattaforma))) return null;
  const chiusa = zonaChiusa(vero, z, piattaforma);
  if (chiusa) return { esito: 'nega', motivo: chiusa };
  // il programma stesso (anche la sua app e il suo Node), anche se un collegamento ci porta: si legge come sempre, non
  // si scrive. Con l'accesso completo al disco sta dentro la cartella utente: questa è la regola che lo tiene chiuso
  if (scrive && (inZona(z, 'radice', vero, piattaforma) || delProgramma(vero, z, piattaforma)) && !inZona(z, 'lavori', vero, piattaforma)) return { esito: 'nega', motivo: NEGA_FILE };
  // con l'accesso completo al disco: le cartelle e i file nascosti della cartella utente, e Library, restano chiusi
  if (!cartella && z.disco) {
    const nelDisco = chiusoNelDisco(vero, z.veri?.casa ?? veroPercorso(z.casa));
    if (nelDisco) return { esito: 'nega', motivo: `${NEGA_VERO} ${nelDisco.charAt(0).toUpperCase()}${nelDisco.slice(1)}.` };
  }
  // un collegamento che porta fuori: decide il resto del freno, come per un percorso fuori
  if (!cartella) return null;
  if (scrive && diAvvioDelCervello(vero, z, piattaforma)) return { esito: 'nega', motivo: NEGA_AVVIO_CLAUDE };
  if (diChiavi(vero, cartella)) return { esito: 'nega', motivo: NEGA_CHIAVI };
  if (scrive && path.relative(cartella, vero).split(/[\\/]/).some((p) => /^\.(claude|git)$/i.test(p))) return { esito: 'nega', motivo: NEGA_IMPOSTAZIONI };
  if (tappeto && contenuto) {
    let cartellaIntera = true;
    try {
      cartellaIntera = fs.statSync(vero).isDirectory();
    } catch {
      cartellaIntera = true;
    }
    if (cartellaIntera && !contenuto.filtroSenzaChiavi) {
      return { esito: 'nega', motivo: 'Una ricerca che mostra il testo dei file, in una cartella intera, va stretta a un tipo di file (`type`, oppure `glob` come `*.js`): così non si leggono chiavi e credenziali. Senza testo (solo i nomi dei file) passa com\'è.' };
    }
  }
  return { esito: 'permetti' };
}

/** Estensioni che non si cercano nel testo: chiavi e `.env`. */
const ESTENSIONI_DI_CHIAVI = new Set(['env', 'pem', 'key', 'p12', 'pfx', 'jks', 'keystore', 'kdbx', 'ppk', 'netrc', 'npmrc']);

/** Una ricerca di Grep è stretta a un tipo di file che non è di chiavi? (`type: "js"`, `glob: "*.{ts,tsx}"`) */
function filtroSenzaChiavi(dati) {
  if (typeof dati.type === 'string' && /^[a-z0-9+-]{1,20}$/i.test(dati.type) && !ESTENSIONI_DI_CHIAVI.has(dati.type.toLowerCase()) && !/^(ssh|gpg|aws)/i.test(dati.type)) return true;
  if (typeof dati.glob === 'string') {
    const ultimo = dati.glob.split(/[\\/]/).pop();
    const m = ultimo.match(/^\*\.(\{[A-Za-z0-9,]+\}|[A-Za-z0-9]+)$/);
    if (m) return m[1].replace(/[{}]/g, '').split(',').every((e) => e && !ESTENSIONI_DI_CHIAVI.has(e.toLowerCase()));
  }
  return false;
}

/** Giudica un percorso toccato da uno strumento che legge o scrive file. `tappeto`: lo strumento scende nelle sottocartelle. */
function giudicaPercorso(percorso, { scrive, tappeto, contenuto = null }, z, piattaforma) {
  // le configurazioni di Claude Code hanno il loro motivo, più preciso (qui sotto); poi le istruzioni degli assistenti,
  // che non si scrivono da nessuna parte (anche attraverso un collegamento)
  if (scrive && !diClaude(percorso, z) && (diIstruzioni(percorso) || diIstruzioni(veroPercorso(percorso)))) return { esito: 'nega', motivo: NEGA_ISTRUZIONI };
  // le cartelle che la persona tiene chiuse: né dentro, né con una ricerca che ci scenderebbe
  if ((z.chiuse ?? []).length) {
    const vero = veroPercorso(percorso);
    if (inChiusa(percorso, z, piattaforma) || inChiusa(vero, z, piattaforma)) return { esito: 'nega', motivo: NEGA_CHIUSA };
    if (tappeto && [...z.chiuse, ...(z.chiuseVere ?? [])].some((c) => dentro(percorso, c, piattaforma) || dentro(vero, c, piattaforma))) {
      return { esito: 'nega', motivo: 'Questa ricerca scenderebbe anche in una cartella che la persona tiene chiusa: falla partire da una cartella più stretta.' };
    }
  }
  // le immagini della chat (lib/immagini.mjs): dentro la cartella dei dati, una strada stretta solo per aprirle con Read
  // (dopo le cartelle che la persona tiene chiuse, che vincono su tutto)
  const immagine = giudicaImmagineDellaChat(percorso, { scrive, tappeto }, z.dati, piattaforma);
  if (immagine) return immagine;
  // il percorso vero (collegamenti risolti): le zone chiuse valgono per dove porta, e le scorciatoie qui sotto
  // (il progetto si legge, gli appunti si scrivono) solo se ci porta davvero. Un programma può lasciare un
  // collegamento negli appunti: `lavori/k → ~/.ssh/…` porta fuori, non è un appunto
  const vero = veroPercorso(percorso);
  const anche = (zona) => dovePortaComunque(zona);
  // le configurazioni di Claude Code, e una ricerca che partendo dalla cartella dell'utente (o più su) ci finirebbe dentro
  if (diClaude(percorso, z) || diClaude(vero, z) || (tappeto && dentro(percorso, z.casa, piattaforma))) return { esito: 'nega', motivo: NEGA_CREDENZIALI };
  for (const protetta of z.protette) {
    if (dentro(protetta, percorso, piattaforma) || dentro(anche(protetta), vero, piattaforma) || (tappeto && dentro(percorso, protetta, piattaforma))) return { esito: 'nega', motivo: NEGA_PROTETTA };
  }
  if (dentro(z.dati, percorso, piattaforma) || dentro(anche(z.dati), vero, piattaforma)) return { esito: 'nega', motivo: NEGA_DATI };
  if (dentro(z.sbk, percorso, piattaforma) || dentro(anche(z.sbk), vero, piattaforma)) return { esito: 'nega', motivo: NEGA_SBK };
  for (const incluso of z.sbkIncluso ?? []) {
    if (dentro(incluso, percorso, piattaforma) || dentro(anche(incluso), vero, piattaforma) || (tappeto && dentro(percorso, incluso, piattaforma))) return { esito: 'nega', motivo: NEGA_SBK_INCLUSO };
  }
  // una ricerca che parte da una cartella più in alto finirebbe dentro i dati: va stretta
  if (tappeto && (dentro(percorso, z.dati, piattaforma) || dentro(percorso, z.sbk, piattaforma))) {
    return { esito: 'nega', motivo: 'Questa ricerca scenderebbe anche nelle cartelle dei dati di Jarvis e di SBK: falla partire da una cartella più stretta.' };
  }
  if (z.modo === 'vero') {
    // in modalità vero si scrive solo nella cartella dei propri appunti, e si legge solo dentro il progetto; è
    // nell'elenco delle cose permesse: passa senza chiedere, così il giro non si ferma su una conferma
    if (scrive
      ? dentro(z.lavori, percorso, piattaforma) && dentro(anche(z.lavori), vero, piattaforma)
      : dentro(z.radice, percorso, piattaforma) && dentro(anche(z.radice), vero, piattaforma)) return { esito: 'permetti' };
    // «Lavorare a file e programmi»: le cartelle di lavoro scelte dalla persona
    const lavoro = giudicaNelLavoro(percorso, { scrive, tappeto, contenuto }, z, piattaforma);
    if (lavoro) return lavoro;
    const accendi = cartelleDiLavoro(z).length
      ? ` Non è dentro le cartelle di lavoro che la persona ha scelto (${cartelleDiLavoro(z).join(', ')}).`
      : ` Lavorare ai suoi file è spento: ${DOVE_SI_ACCENDE}. Se serve, diglielo in una riga.`;
    if (scrive) {
      return { esito: 'nega', motivo: `${NEGA_VERO} Puoi scrivere solo nella tua cartella \`lavori/\`: i file che prepari lì li passi a \`node ../jarvis.mjs fonte …\`.${accendi}` };
    }
    return { esito: 'nega', motivo: `${NEGA_VERO} I file fuori da questo progetto non si leggono: le fonti sono i connettori.${accendi}` };
  }
  if (scrive && dentro(z.radice, percorso, piattaforma) && !dentro(z.lavori, percorso, piattaforma)) return { esito: 'nega', motivo: NEGA_FILE };
  return null;
}

// ----- strumenti dei connettori (solo modalità vero) ----------------------------------------------------------

/** Verbi che nel nome di uno strumento vogliono dire «legge». Devono stare all'inizio (dopo il nome del servizio). */
const VERBI_DI_LETTURA = new Set(['search', 'read', 'list', 'get', 'find', 'fetch', 'view', 'lookup', 'show', 'describe']);

/**
 * Parole che nel nome di uno strumento vogliono dire «scrive»: ne basta una, in qualunque punto, per negare. Pensate
 * anche per i nomi mai visti dei connettori che il codice non conosce (`list_and_notify`, `search_and_replace`,
 * `get_or_upsert`): uno strumento che scrive non passa perché nel nome ha anche un verbo di lettura. Restano fuori
 * apposta alcune parole che nei nomi di lettura sono quasi sempre nomi di cose (`get_link`, `list_tags`,
 * `get_block_children`, `list_feature_flags`, `list_commits`, `list_releases`, `get_build_status`, `get_new_messages`):
 * uno strumento che le usa come verbo non ha un verbo di lettura in testa, quindi è negato lo stesso.
 */
const PAROLE_DI_SCRITTURA = new Set([
  'send', 'post', 'reply', 'forward', 'create', 'update', 'delete', 'remove', 'add', 'set', 'write', 'edit', 'schedule',
  'draft', 'drafts', 'react', 'reaction', 'invite', 'archive', 'unarchive', 'move', 'upload', 'comment', 'assign',
  'close', 'open', 'merge', 'approve', 'cancel', 'rsvp', 'respond', 'accept', 'decline', 'mark', 'label', 'trash',
  'star', 'pin', 'unpin', 'join', 'leave', 'kick', 'rename', 'canvas', 'modify', 'insert', 'patch', 'put', 'publish',
  'share', 'import', 'trigger', 'run', 'execute', 'start', 'stop', 'complete', 'resolve', 'reopen', 'subscribe',
  'unsubscribe', 'copy', 'duplicate', 'batch', 'store', 'save', 'grant', 'revoke', 'toggle', 'clear', 'reset', 'sync',
  // inviare e avvisare
  'sent', 'notify', 'submit', 'deliver', 'dispatch', 'broadcast', 'announce', 'remind', 'nudge', 'ping', 'ack', 'acknowledge',
  // cambiare
  'replace', 'upsert', 'append', 'prepend', 'attach', 'detach', 'overwrite', 'restore', 'revert', 'rollback', 'undo',
  'hide', 'unhide', 'snooze', 'mute', 'unmute', 'ban', 'unban', 'vote', 'favorite', 'bookmark', 'lock', 'unlock',
  'apply', 'confirm', 'register', 'unregister', 'enroll', 'unenroll', 'claim', 'reject', 'dismiss', 'transition',
  'generate', 'compose', 'prepare', 'make', 'manage', 'perform', 'invoke', 'book', 'export', 'transfer', 'push', 'fork',
  // accendere, spegnere, cancellare
  'enable', 'disable', 'activate', 'deactivate', 'install', 'uninstall', 'deploy', 'migrate', 'upgrade', 'downgrade',
  'kill', 'terminate', 'destroy', 'drop', 'truncate', 'purge', 'wipe', 'erase', 'restart', 'reboot', 'scale', 'provision',
  // soldi (oltre alla regola dei soldi, che nega anche la lettura)
  'pay', 'refund', 'charge', 'purchase', 'buy', 'sell',
  // in italiano
  'invia', 'crea', 'elimina', 'cancella', 'modifica', 'aggiorna', 'rispondi', 'inoltra', 'pubblica', 'sposta', 'archivia',
]);

/**
 * I nomi con cui comincia spesso uno strumento prima del verbo (`slack_read_channel`, `gcal_list_events`). Il verbo di
 * lettura in seconda posizione vale solo dopo uno di questi, o dopo una parola del nome del connettore
 * (`claude_ai_Fireflies` → `fireflies_get_transcript`): dopo una parola qualunque potrebbe esserci un verbo che
 * scrive e che non conosciamo (`notify_list_members`).
 */
const SERVIZI_NOTI = new Set([
  'slack', 'gmail', 'gcal', 'gcalendar', 'gdrive', 'gdocs', 'gsheets', 'gslides', 'google', 'drive', 'calendar', 'docs',
  'sheets', 'slides', 'mail', 'outlook', 'teams', 'zoom', 'notion', 'github', 'gh', 'gitlab', 'jira', 'confluence',
  'atlassian', 'linear', 'asana', 'hubspot', 'sentry', 'posthog', 'figma', 'clickup', 'monday', 'intercom', 'box',
  'attio', 'sbk',
]);
const NON_SERVIZI = new Set(['claude', 'ai', 'mcp', 'server']);
/**
 * Le parole dell'accesso a un connettore: un connettore di claude.ai che risponde ma a cui la persona non ha ancora
 * dato l'accesso mostra solo `authenticate` e `complete_authentication`. L'accesso lo dà la persona (nella finestra
 * del cervello con /mcp, oppure dalle impostazioni dei connettori di Claude): al cervello sono negati sempre.
 */
const PAROLE_DI_ACCESSO = new Set(['authenticate', 'authentication', 'auth', 'oauth', 'authorize', 'authorization',
  'reauthenticate', 'reauthorize', 'login', 'logout', 'signin', 'signout']);

/** Le parole del nome di uno strumento, in minuscolo: `getMessageAndSend` e `get_message_and_send` danno le stesse. */
/** Lo strumento serve a dare o a chiedere l'accesso al connettore (`authenticate`, `complete_authentication`…)? */
export function eAccesso(strumento) {
  return paroleDelNome(strumento).some((p) => PAROLE_DI_ACCESSO.has(p));
}

function paroleDelNome(nome) {
  return String(nome ?? '')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
}

/**
 * La regola generale del freno, dal solo nome dello strumento (senza `mcp__server__`): `scrive` è la prima parola che
 * scrive, in qualunque punto del nome; `legge` è vero solo senza parole che scrivono e con un verbo di lettura in testa,
 * o subito dopo il nome del servizio. Nel dubbio non legge.
 * @param {string} strumento il nome dello strumento
 * @param {string} [server] il nome del connettore (`claude_ai_Slack`): le sue parole valgono come nome del servizio
 * @returns {{ legge: boolean, scrive: string|null }}
 */
export function letturaDalNome(strumento, server = '') {
  const parole = paroleDelNome(strumento);
  const scrive = parole.find((p) => PAROLE_DI_SCRITTURA.has(p) || PAROLE_DI_ACCESSO.has(p)) ?? null;
  if (!parole.length || scrive) return { legge: false, scrive };
  if (VERBI_DI_LETTURA.has(parole[0])) return { legge: true, scrive: null };
  const delServer = paroleDelNome(server).filter((p) => !NON_SERVIZI.has(p));
  const servizio = SERVIZI_NOTI.has(parole[0]) || delServer.includes(parole[0]);
  return { legge: servizio && VERBI_DI_LETTURA.has(parole[1]), scrive: null };
}

/**
 * Dal solo nome, lo strumento legge soltanto? È `letturaDalNome(…).legge`: la regola di `giudicaConnettore`, usata
 * anche per gli strumenti che il cervello dice di vedere in un connettore «con Claude» (lib/collega/connettori.mjs):
 * quelli che non leggono si negano anche per nome.
 */
export function soloLetturaDalNome(strumento, server = '') {
  return letturaDalNome(strumento, server).legge;
}

/**
 * Vero se lo strumento è negato per nome: uguale a una voce di «fonti.strumentiNegati», di un connettore negato per
 * intero (`mcp__server`), o con l'asterisco (`mcp__server__*`), come nei permessi di Claude Code.
 */
export function negatoPerNome(nome, regole = []) {
  return (regole ?? []).some((r) => {
    if (r === nome || nome.startsWith(`${r}__`)) return true;
    if (!r.includes('*')) return false;
    const schema = r.split('*').map((pezzo) => pezzo.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*');
    return new RegExp(`^${schema}$`).test(nome);
  });
}

/**
 * Soldi: pagamenti, banche, account pubblicitari (anche le campagne e i connettori per la pubblicità, come «TikTok for
 * Business»). Negati sempre, in lettura e in scrittura, qualunque interruttore.
 */
const SOLDI = /stripe|paypal|adspower|\bads?\b|adwords|advertis|pubblicitar|\bbanc[ao]\b|\bbank|pagament|payment|billing|invoice|fattur|\bcampaigns?\b|\bad ?sets?\b|\bad ?groups?\b|for business\b/i;
const NEGA_ACCESSO = (server, strumento) => `${NEGA_VERO} «${strumento}» serve a dare l'accesso al connettore «${server}»: ` +
  'lo dà la persona, non tu (nella finestra del cervello con /mcp, oppure dalle impostazioni dei connettori di Claude). ' +
  'Se il connettore ha solo strumenti come questo, non è ancora autorizzato: scrivilo nel file della lettura («autorizzare»: true) o, per un connettore a richiesta, con `a-richiesta`, e diglielo in chat.';
const NEGA_SOLDI = 'Soldi (pagamenti, banche, account pubblicitari) restano fuori, in lettura e in scrittura: lo fa la persona.';

/** Il nome (di uno strumento o di un connettore) parla di soldi? Anche scritto `getAdAccounts` o `claude_ai_Stripe`. */
export function eSoldi(nome) {
  const t = String(nome ?? '');
  return SOLDI.test(t.replace(/[_-]+/g, ' ')) || SOLDI.test(paroleDelNome(t).join(' '));
}

/** Le parole che una BOZZA può avere nel nome: crearla, aggiornarla, e di cosa è. Nient'altro. */
const PAROLE_DI_BOZZA = new Set([
  'create', 'new', 'make', 'save', 'update', 'edit', 'compose', 'write', 'add', 'prepare', 'draft', 'drafts', 'reply',
  'message', 'messages', 'msg', 'email', 'emails', 'mail', 'text', 'thread', 'dm', 'to', 'for', 'a', 'an', 'the',
]);
/** I verbi con cui comincia una bozza dopo il nome del servizio (`gmail_create_draft`). */
const VERBI_DI_BOZZA = new Set(['create', 'new', 'make', 'save', 'update', 'edit', 'compose', 'write', 'add', 'prepare', 'draft']);

/**
 * Le bozze riconosciute per nome, anche se il nome dice altro: `slack_send_message_draft` del connettore di Slack crea
 * una bozza nel campo del messaggio e non la manda (la manda la persona da Slack).
 */
const BOZZE_PER_NOME = new Set(['slack_send_message_draft']);

/**
 * È uno strumento che crea o aggiorna una BOZZA, e nient'altro? C'è «draft» nel nome e tutte le altre parole sono di
 * quelle di una bozza: `create_draft`, `gmail_create_draft`, `update_draft`, `create_reply_draft`; oppure è fra le
 * bozze riconosciute per nome (`slack_send_message_draft`). Uno che invia, programma, pubblica, cancella o legge
 * (`send_draft`, `draft_and_send`, `schedule_draft`, `delete_draft`, `list_drafts`) non lo è.
 */
export function eBozza(strumento) {
  if (BOZZE_PER_NOME.has(String(strumento).toLowerCase())) return true;
  const parole = String(strumento).toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  if (!parole.some((p) => p === 'draft' || p === 'drafts')) return false;
  // la prima parola può essere il nome del servizio, se dopo viene un verbo di bozza; un verbo che scrive, invia o
  // legge non è un servizio (`post_draft`, `get_draft`)
  const servizio = !PAROLE_DI_BOZZA.has(parole[0]) && !PAROLE_DI_SCRITTURA.has(parole[0]) && !VERBI_DI_LETTURA.has(parole[0]) && !INVIO.test(parole[0]);
  const resto = servizio && VERBI_DI_BOZZA.has(parole[1]) ? parole.slice(1) : parole;
  return resto.every((p) => PAROLE_DI_BOZZA.has(p));
}

/** Le parole che negli argomenti di uno strumento vogliono dire «invia» (`send: true`, `sendNow`, `schedule_at`). */
const INVIO = /^(send|sends|sending|sent|now|schedule|scheduled|publish|post|deliver|dispatch|submit|auto)$/;

/**
 * Gli argomenti di una bozza chiedono di inviarla? Una chiave che dice invio con un valore acceso (`send: true`,
 * `sendNow: 1`, `schedule_at: "…"`), oppure un valore che dice invio (`action: "send"`). Si guarda anche dentro.
 */
function invioNegliArgomenti(valore, profondita = 0) {
  if (profondita > 3 || !valore || typeof valore !== 'object') return false;
  for (const [chiave, v] of Object.entries(valore)) {
    const parole = chiave.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
    const acceso = v !== false && v !== null && v !== undefined && v !== '' && v !== 0 && v !== 'false';
    if (acceso && parole.some((p) => INVIO.test(p) && p !== 'now' && p !== 'auto')) return true;
    if (acceso && parole.includes('auto') && parole.some((p) => INVIO.test(p))) return true;
    if (typeof v === 'string' && /^(send|send_now|sendnow|schedule|publish|post|deliver)$/i.test(v.trim())) return true;
    if (typeof v === 'object' && invioNegliArgomenti(v, profondita + 1)) return true;
  }
  return false;
}


/**
 * Giudica uno strumento di un connettore in modalità vero: di base passa solo se è di un connettore scelto ed è di
 * lettura. Nel dubbio è negato: uno strumento di scrittura che non conosciamo non deve passare per sbaglio.
 * Con gli interruttori della persona passano anche le bozze (nei connettori scelti come fonti, oppure elencate in
 * `fonti.strumentiBozza`; mai un invio) e la scrittura dei suoi task. Il nome negato in configurazione vince su tutto,
 * e i soldi restano fuori sempre.
 * @param {string} nome il nome dello strumento (`mcp__server__strumento`)
 * @param {object} z le zone (vedi `zone`)
 * @param {object} [ingresso] gli argomenti dello strumento: una bozza che chiede di essere inviata non passa
 */
export function giudicaConnettore(nome, z, ingresso = {}) {
  const m = nome.match(/^mcp__(.+?)__(.+)$/);
  // l'accesso a un connettore lo dà la persona: mai il cervello, con qualunque interruttore e in qualunque elenco (la
  // frase dice al cervello cosa fare al posto di provarci)
  if (m && eAccesso(m[2])) return { esito: 'nega', motivo: NEGA_ACCESSO(m[1], m[2]) };
  // negato per nome in configurazione (anche dal profilo dell'organizzazione): vince su tutto il resto
  if (negatoPerNome(nome, z.strumentiNegati)) {
    return { esito: 'nega', motivo: `${NEGA_VERO} «${nome}» è negato per nome nella configurazione («fonti.strumentiNegati»).` };
  }
  // «Come mando i messaggi» in Automatico: lo strumento che invia di un canale acceso non passa da qui, ma dal gancio,
  // che cerca l'invio pronto (stesso testo, stesso destinatario, attesa finita, non annullato, una volta sola)
  const canale = canaleDi(nome, z.invii);
  if (canale) return { esito: 'invio', canale, motivo: 'un invio automatico: passa solo se è pronto, dopo l\'attesa, e non è stato annullato' };
  if (eSoldi(nome)) return { esito: 'nega', motivo: `${NEGA_VERO} ${NEGA_SOLDI}` };
  if (z.strumentiLettura.includes(nome)) return { esito: 'permetti' };
  if (!m) return { esito: 'nega', motivo: `${NEGA_VERO} Strumento non riconosciuto.` };
  const [, server, strumento] = m;
  const p = z.permessi ?? permessiSpenti();
  // una bozza: elencata in configurazione, oppure riconosciuta dal nome in un connettore scelto come fonte
  const elencata = (z.strumentiBozza ?? []).includes(nome);
  const bozza = elencata || eBozza(strumento);
  // «Preparare bozze nei miei strumenti»
  if (p.bozze?.acceso === true && (elencata || (bozza && z.connettori.includes(server)))) {
    if (invioNegliArgomenti(ingresso)) {
      return { esito: 'nega', motivo: `${NEGA_VERO} Questa bozza chiede di essere inviata: inviare resta della persona, sempre. Crea la bozza senza inviarla e dille dove trovarla.` };
    }
    return { esito: 'permetti' };
  }
  // «Aggiornare i miei task»: crea un task, o aggiorna uno dei suoi, nel task manager
  const delTask = z.serverTask && server === z.serverTask && TASK_SCRIVIBILI.includes(strumento);
  if (delTask && p.task?.acceso === true) {
    if (strumento === 'create_task') return { esito: 'permetti' };
    const codice = typeof ingresso?.id === 'string' ? ingresso.id.trim() : '';
    if (codice && Array.isArray(z.mieiTask) && z.mieiTask.some((c) => c.toLowerCase() === codice.toLowerCase())) return { esito: 'permetti' };
    return { esito: 'nega', motivo: `${NEGA_VERO} Aggiorni solo i task della persona, quelli che hai letto con /fonti${codice ? `: «${codice}» non è fra quelli` : ''}. Rileggi i task, oppure dille cosa cambiare e lo fa lei.` };
  }
  // un connettore «a richiesta» (lib/collega/altri.mjs): solo lettura, mai bozze, con qualunque interruttore
  const aRichiesta = !z.connettori.includes(server) && (z.aRichiesta ?? []).includes(server);
  if (aRichiesta && bozza) {
    return { esito: 'nega', motivo: `${NEGA_VERO} «${server}» è un connettore a richiesta: si consulta solo in lettura, niente bozze né invii.` };
  }
  if (!z.connettori.includes(server) && !aRichiesta) {
    const comeBozza = !bozza ? '' : p.bozze?.acceso === true
      ? ' Le bozze passano solo nei connettori scelti come fonti.'
      : ` Preparare bozze nei suoi strumenti ${DOVE_SI_ACCENDE}.`;
    return { esito: 'nega', motivo: `${NEGA_VERO} Il connettore «${server}» non è fra le fonti scelte nella configurazione.${comeBozza}` };
  }
  const { legge, scrive } = letturaDalNome(strumento, server);
  if (scrive) {
    const accendi = bozza
      ? ` Preparare bozze nei suoi strumenti ${DOVE_SI_ACCENDE}.`
      : delTask ? ` Aggiornare i suoi task ${DOVE_SI_ACCENDE}.` : '';
    return { esito: 'nega', motivo: `${NEGA_VERO} «${strumento}» scrive (${scrive}): le bozze restano nel pannello di Jarvis SBK e niente viene inviato o creato nelle fonti.${accendi}` };
  }
  // il verbo sta in testa, oppure subito dopo il nome del servizio (slack_search_…, gcal_list_…)
  if (legge) return { esito: 'permetti' };
  return { esito: 'nega', motivo: `${NEGA_VERO} Dal nome non si capisce se «${strumento}» legge soltanto. Se è di sola lettura va aggiunto a «fonti.strumentiLettura» nella configurazione.` };
}

/** La parte fissa di uno schema di ricerca file: `../dati/**` → `../dati`. */
function radiceDelloSchema(schema) {
  const fisso = String(schema).split(/[*?[{]/)[0];
  const taglio = Math.max(fisso.lastIndexOf('/'), fisso.lastIndexOf('\\'));
  return taglio >= 0 ? fisso.slice(0, taglio) || '/' : '';
}

// ----- comandi del terminale ---------------------------------------------------------------------------------

/**
 * Vero se il testo è UN comando semplice: niente concatenazioni, redirezioni o sostituzioni fuori dalle
 * virgolette, e niente sostituzioni nemmeno dentro le virgolette doppie. Così il testo fra virgolette è solo testo.
 */
export function comandoSemplice(testo) {
  let virgolette = null;
  for (let i = 0; i < testo.length; i += 1) {
    const c = testo[i];
    if (virgolette === "'") {
      if (c === "'") virgolette = null;
      continue;
    }
    if (c === '`' || (c === '$' && (testo[i + 1] === '(' || testo[i + 1] === '{'))) return false;
    if (virgolette === '"') {
      if (c === '\\') i += 1;
      else if (c === '"') virgolette = null;
      continue;
    }
    if (c === '"' || c === "'") virgolette = c;
    else if (c === '\\') i += 1;
    else if ('|&;<>\n\r'.includes(c)) return false;
  }
  return virgolette === null;
}

/** I comandi di Jarvis nella forma delle procedure. */
const DI_JARVIS = /^node\s+\.\.[\\/]jarvis\.mjs(\s|$)/;

/** Un comando di Jarvis, da solo (`node ../jarvis.mjs …`): passa com'è, senza recinto (è il programma stesso). */
export function comandoDiJarvis(comando) {
  const testo = String(comando ?? '').trim();
  return DI_JARVIS.test(testo) && comandoSemplice(testo);
}

const INIZIO = '(^|[\\s;&|(])';

/**
 * Gli assistenti da riga di comando: lanciati da un comando partirebbero senza il gancio del freno. Si guarda ogni
 * comando semplice (fra `;`, `&`, `|`, `(`, `{`, `` ` ``, a capo) dove comincia: all'inizio, o dopo i lanciatori
 * (`sudo`, `npx`, `env`, `nice`, `timeout 5`, `pnpm dlx`, `bash -c`…) con le loro opzioni e un valore per opzione, o
 * dopo `-exec` di `find`. Vale anche con il percorso davanti (`~/.local/bin/claude`), e per i loro pacchetti
 * (`npx @anthropic-ai/claude-code`). Il testo si guarda anche senza virgolette e barre (`"claude"`, `cl''aude`,
 * `c\laude` per la shell sono `claude`). Si cammina parola per parola, senza un'espressione che torna indietro: un
 * comando lungo costruito apposta non tiene fermo il freno. Sul Mac, in modalità vero, c'è anche il recinto, che li
 * ferma dal file vero che parte.
 */
const NOMI_DI_ASSISTENTI = /^[\w./~@+-]*?\b(claude|claude-code|codex|cursor-agent|aider|gemini|opencode|goose|qwen|crush|copilot|amp|droid|kiro-cli)$/i;
const PACCHETTI_DI_ASSISTENTI = /\bgh\s+copilot\b|@anthropic-ai[\\/]claude-code|@openai[\\/]codex|@google[\\/]gemini-cli|@sourcegraph[\\/]amp|\bopencode-ai\b|\baider-chat\b|@qwen-code[\\/]/i;
const LANCIATORI = new Set(['sudo', 'doas', 'exec', 'npx', 'bunx', 'pnpx', 'uvx', 'xargs', 'nohup', 'time', 'env', 'command', 'builtin', 'nice', 'ionice',
  'caffeinate', 'stdbuf', 'xcrun', 'watch', 'chronic', 'unbuffer', 'timeout', 'gtimeout', 'arch', 'script', 'eval', 'taskpolicy', 'sandbox-exec',
  'sh', 'bash', 'zsh', 'dash', 'ksh', 'fish']);
const LANCIATORI_A_PIU_PAROLE = [['pnpm', 'dlx'], ['pnpm', 'exec'], ['yarn', 'dlx'], ['yarn', 'exec'], ['npm', 'exec'], ['npm', 'x'], ['bun', 'x'], ['pipx', 'run'],
  ['uv', 'run'], ['uv', 'tool', 'run']];
const DA_DOVE_PARTE_UN_COMANDO = new Set(['-exec', '-execdir', '-ok', '-okdir']);
/**
 * I programmi che fanno eseguire un comando a un processo che gira FUORI dal recinto: i terminali di Orca, tmux e
 * screen (mandano i tasti a una shell già aperta), `at` e `batch` (li esegue il sistema più tardi), e le macchine
 * virtuali che vedono la cartella utente (colima, lima, multipass, OrbStack). Si riconoscono come gli assistenti, per
 * nome e dove comincia un comando: `echo tmux` o `cat orca.txt` passano.
 */
const PROGRAMMI_FUORI = /^[\w./~@+-]*?\b(orca|tmux|screen|byobu|zellij|abduco|dtach|at|batch|colima|lima|limactl|multipass|orb|orbctl)$/i;

/**
 * Come la shell legge una parola scritta a pezzi: `"claude"`, `cl''aude`, `c\\laude` sono `claude`. Si tolgono solo le
 * virgolette intorno a una parola senza spazi e le barre davanti a una lettera: `echo "nice claude"` resta una frase.
 */
function senzaVirgoletteNelleParole(testo) {
  return String(testo).replace(/(["'])([^\s"']*)\1/g, '$2').replace(/\\(?=\w)/g, '');
}

/** Da `parole[i]` in poi: comincia un altro assistente (dopo i lanciatori, le opzioni e i loro valori)? */
function partiDaQui(parole, i, nomi = NOMI_DI_ASSISTENTI) {
  let valore = false;
  while (i < parole.length) {
    const parola = parole[i].replace(/^["'`(]+|["'`)]+$/g, '');
    const nome = parola.split('/').pop().toLowerCase();
    if (nomi.test(parola) || (nomi === NOMI_DI_ASSISTENTI && nome === 'q' && parole[i + 1] === 'chat')) return true;
    const lungo = LANCIATORI_A_PIU_PAROLE.find((l) => l.every((p, k) => (k === 0 ? nome : String(parole[i + k]).toLowerCase()) === p));
    if (lungo) {
      i += lungo.length;
      valore = true;
    } else if (LANCIATORI.has(nome) || /^\w+=/.test(parola) || parola.startsWith('-') || /^[\d.]+[smhd]?$/.test(parola)) {
      i += 1;
      valore = true;
    } else if (valore) {
      // il valore di un'opzione (`sudo -u anna`, `script -q /dev/null`): uno solo
      i += 1;
      valore = false;
    } else {
      return false;
    }
  }
  return false;
}

/**
 * I comandi semplici di un testo, come li legge la shell: si separano a `;`, `&`, `|`, `(`, `)`, `{`, `}`, a capo e
 * dentro `$(…)` e `` `…` `` (anche fra virgolette doppie, dove la shell li esegue), mai dentro le virgolette. Le parole
 * si compongono come fa la shell: `"tmux"`, `cl''aude`, `c\laude` sono `tmux`, `claude`, `claude`; una frase fra
 * virgolette (`"fix (batch export)"`) resta una parola sola. Un passo per carattere: niente che torni indietro.
 * @returns {string[][]} per ogni comando semplice, le sue parole
 */
export function comandiSemplici(testo) {
  const t = String(testo ?? '');
  const comandi = [];
  // una pila di contesti: il comando di fuori e le sostituzioni `$(…)` / `` `…` `` aperte dentro
  const nuovo = (chiude, virgolette = null) => ({ parole: [], parola: null, chiude, virgolette });
  const pila = [nuovo(null)];
  const qui = () => pila[pila.length - 1];
  const fineParola = (c) => {
    if (c.parola !== null) c.parole.push(c.parola);
    c.parola = null;
  };
  const fineComando = (c) => {
    fineParola(c);
    if (c.parole.length) comandi.push(c.parole);
    c.parole = [];
  };
  const aggiungi = (c, x) => {
    c.parola = (c.parola ?? '') + x;
  };
  for (let i = 0; i < t.length; i += 1) {
    const c = qui();
    const x = t[i];
    if (c.virgolette === "'") {
      if (x === "'") c.virgolette = null;
      else aggiungi(c, x);
      continue;
    }
    if (c.virgolette === '"') {
      if (x === '\\' && i + 1 < t.length) {
        aggiungi(c, t[i + 1]);
        i += 1;
      } else if (x === '"') {
        c.virgolette = null;
      } else if (x === '$' && t[i + 1] === '(') {
        pila.push(nuovo(')'));
        i += 1;
      } else if (x === '`') {
        pila.push(nuovo('`'));
      } else {
        aggiungi(c, x);
      }
      continue;
    }
    if (x === '\\' && i + 1 < t.length) {
      if (t[i + 1] === '\n') fineParola(c);
      else aggiungi(c, t[i + 1]);
      i += 1;
    } else if (x === "'" || x === '"') {
      c.virgolette = x;
      if (c.parola === null) c.parola = '';
    } else if (x === '$' && t[i + 1] === '(') {
      fineComando(c);
      pila.push(nuovo(')'));
      i += 1;
    } else if ((x === ')' && c.chiude === ')') || (x === '`' && c.chiude === '`')) {
      fineComando(c);
      pila.pop();
    } else if (x === '`') {
      fineComando(c);
      pila.push(nuovo('`'));
    } else if (';&|(){}\n\r'.includes(x)) {
      fineComando(c);
    } else if (/\s/.test(x)) {
      fineParola(c);
    } else {
      aggiungi(c, x);
    }
  }
  while (pila.length) fineComando(pila.pop());
  return comandi;
}

const SHELL = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh', 'fish']);
const nomeDi = (parola) => String(parola).split('/').pop().toLowerCase();

/** Il comando lancia uno dei programmi di `nomi` (o, per gli assistenti, uno dei loro pacchetti)? */
function lancia(testo, nomi, pacchetti = null, profondita = 0) {
  const t = String(testo);
  if (pacchetti && (pacchetti.test(t) || pacchetti.test(senzaVirgoletteNelleParole(t)))) return true;
  for (const parole of comandiSemplici(t)) {
    if (partiDaQui(parole, 0, nomi)) return true;
    for (let i = 0; i < parole.length; i += 1) {
      if (DA_DOVE_PARTE_UN_COMANDO.has(parole[i]) && partiDaQui(parole, i + 1, nomi)) return true;
      if (profondita >= 3) continue;
      // un comando scritto dentro un altro: `sh -c "…"`, `eval "…"`, `watch "…"`
      const nome = nomeDi(parole[i]);
      if (SHELL.has(nome) && /^-[a-zA-Z]*c[a-zA-Z]*$/.test(parole[i + 1] ?? '') && parole[i + 2] !== undefined && lancia(parole[i + 2], nomi, pacchetti, profondita + 1)) return true;
      if ((nome === 'eval' || nome === 'watch') && i + 1 < parole.length && lancia(parole.slice(i + 1).join(' '), nomi, pacchetti, profondita + 1)) return true;
    }
  }
  return false;
}

/** Il comando lancia un altro assistente? */
function lanciaUnAssistente(testo) {
  return lancia(testo, NOMI_DI_ASSISTENTI, PACCHETTI_DI_ASSISTENTI);
}

/** Il comando fa eseguire qualcosa a un programma che gira fuori dal recinto? */
function lanciaFuori(testo) {
  return lancia(testo, PROGRAMMI_FUORI);
}

/** Cose che non si fanno mai da un comando. Ogni voce: [schema, motivo]. */
const MAI = [
  [new RegExp(`${INIZIO}(sendmail|msmtp|mutt|mailx|swaks|Send-MailMessage)\\b|${INIZIO}mail\\s+-s\\b`, 'i'), 'Verso gli altri solo bozze: non si invia posta da un comando. Prepara il testo e fallo trovare alla persona.'],
  [/--dangerously-skip-permissions|bypassPermissions/i, 'Non si lancia un\'altra sessione senza freni.'],
  [{ test: lanciaUnAssistente },
    'Non si lancia un altro assistente (Claude, Codex, Gemini…) da un comando: partirebbe senza il freno. Il lavoro lo fai tu, qui.'],
  [{ test: lanciaFuori },
    'Non si fa eseguire un comando a un programma che gira fuori dal recinto (i terminali di Orca, tmux, screen, at, batch, le macchine virtuali come colima, lima, multipass, OrbStack): partirebbe senza i limiti. Il comando lancialo tu, qui.'],
  [/\.token\b/i, `Il segreto del pannello non si legge. ${USA_I_COMANDI}`],
  [/\b(chat\.jsonl|conferme\.json|cervello\.json|task-stato\.json|decisioni\.json|bozze\.json|riunioni\.json|raffreddamento\.json|persone\.json|pannello\.pid|su-misura\.json)\b/i, `I file dei dati di Jarvis non si toccano da un comando. ${USA_I_COMANDI}`],
];

/** Parole che vogliono dire «questo comando scrive o cancella». */
const SCRIVE = new RegExp(
  `(^|[^<0-9&])>{1,2}(?!&)|${INIZIO}(rm|rmdir|del|erase|rd|unlink|mv|move|cp|copy|tee|truncate|touch|mkdir|ln|chmod|chown|Set-Content|Add-Content|Out-File|Remove-Item|Move-Item|Copy-Item|New-Item|Rename-Item|Clear-Content)\\b|\\bsed\\s+-[a-zA-Z]*i|\\bperl\\s+-[a-zA-Z]*i`,
  'i',
);

/** I punti del progetto che un comando non deve toccare in scrittura, scritti come li scriverebbe il cervello. */
const FILE_DI_JARVIS = /(^|[\s"'=(])(\.\.[\\/](lib|pannello|sbk-finto|prove|docs|esempio|cervello|jarvis\.mjs|avvia\.mjs|ferma\.mjs|config(\.esempio)?\.json|package\.json|README\.md|\.git\b|\.gitignore)|(\.[\\/])?(\.claude|ganci|CLAUDE\.md|sessione\.mjs)\b)/i;

const GIT = '\\bgit(\\s+(-[cC]\\s+("[^"]*"|\'[^\']*\'|\\S+)|--[a-z-]+(=\\S+)?))*\\s+';

const CONTENITORI = new Set(['docker', 'podman', 'nerdctl']);
const NEI_CONTENITORI = new Set(['exec', 'run', 'attach', 'start', 'create', 'debug', 'cp']);
const NEI_CONTENITORI_COMPOSE = new Set(['exec', 'run', 'up', 'start', 'create', 'attach', 'cp']);
const CON_VALORE_CONTENITORI = new Set(['-c', '--context', '-H', '--host', '-l', '--log-level', '--config', '--tlscacert', '--tlscert', '--tlskey',
  '-f', '--file', '-p', '--project-name', '--profile', '--env-file', '--project-directory']);
const NEI_POD = new Set(['exec', 'run', 'attach', 'debug', 'cp', 'port-forward']);

/** La prima parola dopo `i` che non è un'opzione (né il valore di un'opzione che ne vuole uno). */
function sottocomando(parole, i) {
  while (i < parole.length) {
    const p = parole[i];
    if (!p.startsWith('-')) return { nome: p.toLowerCase(), i };
    i += CON_VALORE_CONTENITORI.has(p) ? 2 : 1;
  }
  return { nome: null, i };
}

/** Il comando fa girare qualcosa in un contenitore (docker/podman/nerdctl exec, run, compose up…, kubectl exec…)? */
function dentroUnContenitore(testo) {
  for (const parole of comandiSemplici(testo)) {
    for (let i = 0; i < parole.length; i += 1) {
      const nome = nomeDi(parole[i]);
      if (nome === 'kubectl' && parole.slice(i + 1).some((p) => NEI_POD.has(p.toLowerCase()))) return true;
      if (!CONTENITORI.has(nome)) continue;
      const primo = sottocomando(parole, i + 1);
      if (NEI_CONTENITORI.has(primo.nome)) return true;
      if (primo.nome === 'compose' && NEI_CONTENITORI_COMPOSE.has(sottocomando(parole, primo.i + 1).nome)) return true;
      if (primo.nome === 'container' && NEI_CONTENITORI.has(sottocomando(parole, primo.i + 1).nome)) return true;
    }
  }
  return false;
}

/** Comandi delicati: partono solo con il sì della persona. Ogni voce: [schema, cosa è]. */
const DELICATI = [
  [new RegExp(`${GIT}(push\\b|reset\\s+--hard|clean\\b|rebase\\b|filter-branch|branch\\s+(-D|--delete\\s+--force)|stash\\s+(drop|clear)|worktree\\s+remove|tag\\s+(-d|--delete)|checkout\\s+(--\\s|\\.(\\s|$))|restore\\b|update-ref|reflog\\s+expire)`, 'i'), 'un comando git che pubblica o che non si annulla'],
  [/\bgh\s+(pr\s+(create|merge|close|comment|review|edit|ready)|issue\s+(create|close|comment|edit|delete)|release\b|repo\s+(create|delete|edit|rename|archive)|workflow\s+run|secret\b|variable\s+set|gist\s+create)/i, 'una scrittura su GitHub'],
  [/\bgh\s+api\b.*((-X|--method)[\s=]*(POST|PUT|PATCH|DELETE)|\s(-f|-F|--field|--raw-field|--input)\b)/i, 'una scrittura su GitHub'],
  [new RegExp(`${INIZIO}(rm|rmdir|rd|del|erase|unlink|shred|Remove-Item|Clear-Content|mkfs\\S*|diskpart|format)\\b|\\bfind\\b.*\\s-delete\\b|\\bdd\\b.*\\bof=`, 'i'), 'una cancellazione'],
  [new RegExp(`${INIZIO}(curl|wget|httpie|http|https|xh)(?=\\s)[^|;&]*(\\s-X\\s*(POST|PUT|PATCH|DELETE)|\\s--request[=\\s]+(POST|PUT|PATCH|DELETE)|\\s(-d|--data\\S*|-F|--form\\S*|-T|--upload-file|--post-data|--post-file|--body-data|--body-file|--method)\\b)`, 'i'), 'una richiesta in rete che scrive'],
  [/\b(Invoke-WebRequest|Invoke-RestMethod|iwr|irm)\b[^|;&]*-(Method\s+(Post|Put|Patch|Delete)|Body|InFile|Form)\b/i, 'una richiesta in rete che scrive'],
  [/\b(npm|pnpm|yarn|bun|cargo|gem|twine|poetry)\s+(publish|unpublish|deprecate|upload|yank)\b|\bdocker\s+(push|rm|rmi|volume\s+rm|(system|volume|image|container)\s+prune)\b|\bkubectl\s+(delete|apply|replace|patch|scale|rollout)\b|\b(terraform|tofu|pulumi)\s+(apply|destroy|up|import)\b/i, 'una pubblicazione o un comando su un servizio'],
  [new RegExp(`${INIZIO}(aws|gcloud|az|doctl|flyctl|fly|heroku|vercel|netlify|wrangler|firebase|supabase)\\s[^|;&]*\\b(delete|destroy|terminate|remove|rm|deploy|publish|put|create|update|run-instances|start|stop|reboot|send|invoke|apply|push|secrets?|set)\\b`, 'i'), 'un comando su un servizio in rete'],
  [new RegExp(`${INIZIO}(ssh|scp|sftp|rsync|ftp|telnet|nc|ncat|netcat)\\s`, 'i'), 'un collegamento a un\'altra macchina'],
  [{ test: dentroUnContenitore }, 'un comando dentro un contenitore: gira fuori dal recinto'],
  [/\b(DROP\s+(TABLE|DATABASE|SCHEMA|INDEX|VIEW)|TRUNCATE\s+(TABLE\s+)?\w|DELETE\s+FROM|UPDATE\s+\S+\s+SET|ALTER\s+TABLE)\b/i, 'una scrittura su un database'],
  [new RegExp(`${INIZIO}(shutdown|reboot|halt|poweroff|Restart-Computer|Stop-Computer|taskkill|Stop-Process|pkill|killall|schtasks|Register-ScheduledTask|Unregister-ScheduledTask|crontab|launchctl|systemctl|icacls|takeown)\\b|\\breg\\s+(add|delete)\\b|\\bkill\\s+-(9|KILL)\\b|\\b(chmod|chown)\\s+-R\\b|\\bSet-ItemProperty\\b.*\\bHK(LM|CU)\\b`, 'i'), 'un comando sul sistema o sui processi'],
  [new RegExp(`${INIZIO}(bash|sh|zsh|dash)\\s+-[a-zA-Z]*c\\b|${INIZIO}cmd(\\.exe)?\\s+\\/[ck]\\b|${INIZIO}(pwsh|powershell)(\\.exe)?\\s[^|;&]*-(c|Command|e|ec|enc|EncodedCommand)\\b`, 'i'), 'un comando dentro un altro comando: il freno non può leggerlo'],
  [new RegExp(`${INIZIO}(python[0-9.]*|py|node|deno|bun|perl|ruby|osascript)\\s+(-[a-zA-Z]*[ce]\\b|--eval\\b|-p\\b|--print\\b)|${INIZIO}php\\s+-r\\b`, 'i'), 'codice scritto dentro il comando: il freno non può leggerlo'],
  [new RegExp(`${INIZIO}(eval|Invoke-Expression|iex)\\b|\\bbase64\\b[^|;&]*\\s(-d|--decode|-D)\\b|\\bFromBase64String\\b|\\|\\s*(bash|sh|zsh|pwsh|powershell|cmd)\\b|\\bxargs\\b[^|;&]*\\b(rm|del|kill|mv|git|curl|sh|bash)\\b`, 'i'), 'un comando costruito al volo: il freno non può leggerlo'],
];

/**
 * SBK: verso fuori si legge soltanto. Queste sono, per nome, le parti di SBK che inviano, pubblicano o modificano
 * qualcosa fuori da questo computer, che mandano i dati della persona a un modello, o che partono da sole
 * (elenco ricavato dal codice di SBK 0.1.0). Sono negate sempre, in tutte e due le modalità, e non si confermano.
 */
const SBK = '\\bsbk(?:_cli\\.py|\\.exe)?["\']?\\s+';
const SBK_VERSO_FUORI = [
  // script che scrivono su Slack, Gmail, calendario, Drive, ClickUp, Plaud, o che fanno partire i giri da soli
  /\b(em-draft-create|em-followup-watch|em-util-inbox-zero|em-l0-auth|em-realtime|slack_notify|slack_alerter|sl-realtime|br-daily-briefing|sbk-monitor|signal-detector|commitment-tracker|xs-l3-birthday-calendar|xs-pipeline-run|xs-l0-refresh|sb-archivio-drive|sb_cose|sb_inspiration_azioni|pl-l0-download|pl_write|pl_apply|pl_lunghe|li-util-adapter|mt-capture)\b/i,
  /\bxs-util-pipeline-status\b[^|;&\n]*--push\b/i,
  // il comando `sbk`: la pipeline in coda scrive sul calendario, il monitor manda messaggi
  new RegExp(`${SBK}(pipeline|monitor)\\b`, 'i'),
  // senza `--dry-run` questi scrivono il loro stato oppure chiamano un modello a pagamento
  new RegExp(`${SBK}(decay|tasks|brief|draft)\\b(?![^|;&\\n]*--dry-run)`, 'i'),
  // senza `--no-synthesis` la ricerca manda i brani trovati a un modello
  new RegExp(`${SBK}search\\b(?![^|;&\\n]*--no-synthesis)`, 'i'),
  // la dashboard di SBK (invia su Slack, lancia la pipeline, chiama modelli) e i consensi a spendere
  /dashboard[\\/]run\.py|\/api\/(slack\/send|briefing\/send|pipeline\/|settings\/(schedule|apply-recommended)|emails\/smart-reply|search\/synthesize|meetings\/capture)/i,
  /--allow-spend\b|\bSBK_ALLOW_SPEND\b|\bSBK_MONITOR_MODEL\b|--with-model\b/i,
];
const NEGA_SBK_FUORI = 'Questa è una parte di SBK che scrive verso fuori (invia, pubblica, modifica), che manda i dati della persona a un modello, oppure che parte da sola: resta spenta. Di SBK si usano solo le letture.';

/**
 * La prova del freno. All'avvio il cervello lancia un comando innocuo che contiene questa parola: il gancio lo
 * nega sempre, in tutte e due le modalità, e lo annota. È così che il resto del sistema sa che in QUESTA sessione
 * il gancio è davvero attivo. Finché la prova non c'è, in modalità vero le fonti non si leggono.
 * Se il gancio non fosse attivo il comando stamperebbe solo la parola: non fa niente.
 */
export const PROVA_DEL_FRENO = 'prova-del-freno-di-jarvis-sbk';
/** La porta MCP dell'assistente, nominata in un comando: `mcp/porta.mjs`, comunque la si chiami. */
const PORTA_MCP = /(^|[^\w.-])porta\.mjs(?![\w.-])/i;
/**
 * I segni del cervello che la porta guarda per non partire (lib/porta: JARVIS_SBK_SESSIONE, JARVIS_SBK_CONFIG):
 * un comando che li nomina (per toglierli o svuotarli) o che parte con un ambiente vuoto (`env -i`) li toglierebbe.
 */
const SEGNI_DEL_CERVELLO = /\bJARVIS_SBK_|(^|[\s;&|(])env\s+(?:-\S+\s+|\S+=\S*\s+)*?(-i\b|--ignore-environment\b|-\s)|-UseNewEnvironment\b/i;
const NEGA_PORTA_MCP = 'La porta MCP dell\'assistente non la lanci tu: è per il Claude Code della persona, sul suo computer. Quello che arriva da lì lo legge la persona e, se lo tiene, te lo dà `node ../jarvis.mjs portati`.';
/** «Configurati da solo» (lib/configura/*.mjs), nominato in un comando: la ricerca e i collegamenti li fa il pannello. */
const CONFIGURA = /(^|[^\w.-])configura[\\/][\w.-]*\.mjs(?![\w.-])/i;
/**
 * I moduli che parlano con la cassetta degli arrivi e con le chiavi (`lib/arrivi/`, `lib/configura/`): il cervello non li
 * importa né li lancia (né `node <kit>/lib/arrivi/travaso.mjs`, né `node --import`, né un nome scritto con un asterisco).
 * Quello che la persona ha tenuto glielo dà `node ../jarvis.mjs portati`, che passa prima come comando di Jarvis.
 */
const MODULI_CHIUSI = [
  /(^|[^\w.-])lib[\\/]+(arrivi|configura)(?![\w.-])/i,
  // per nome, anche senza `lib/` davanti (da dentro `lib`): solo i nomi dei moduli, non ogni cartella «arrivi» di un progetto
  /(^|[^\w.-])(arrivi|configura)[\\/]+(avanzamento|cassetta|comandi|comando|md|pagina|per-sbk|segreti|travaso|cerca|da-dove|pannello)\.m?js(?![\w.-])/i,
  // dalla cartella del cervello, un nome scritto con un asterisco dentro `../lib` (`node ../lib/arr*/trav*.mjs`)
  /(^|[^\w.-])\.\.[\\/]+lib[\\/]+[^\s"'\\/]*[*?[{]/i,
];
/**
 * L'account di Claude Code dell'assistente (lib/account-claude.mjs, `--usa-questo-claude`) e la finestra per entrare
 * (cervello/entra-in-claude.mjs): li sceglie e li apre la persona, dalla pagina o da una sua sessione. Il cervello no.
 */
const ACCOUNT_CLAUDE = /usa[-_\s]*questo[-_\s]*claude|account-claude|entra-in-claude/i;
const NEGA_ACCOUNT_CLAUDE = 'L\'account di Claude Code dell\'assistente lo sceglie la persona, dalla pagina o da una sua sessione di Claude Code: non tu.';
const NEGA_CONFIGURA = '«Configurati da solo» (cercare quello che la persona ha già e collegarlo) lo lancia la persona dalla pagina, e lo fa il pannello: non tu. Quello che porta dentro e la persona tiene te lo dà `node ../jarvis.mjs portati`.';

function giudicaComando(comando, cartella, z, piattaforma) {
  const testo = String(comando ?? '').trim();
  if (!testo) return { esito: 'passa' };
  if (testo.includes(PROVA_DEL_FRENO)) {
    return { esito: 'nega', prova: true, motivo: 'Prova del freno riuscita: il gancio è attivo e ha fermato questo comando. Puoi andare avanti.' };
  }
  // un comando di Jarvis, da solo: quello che c'è fra virgolette è testo per la persona, non si giudica.
  // Passa senza chiedere: è il solo modo che il cervello ha per parlare con il resto del sistema.
  if (DI_JARVIS.test(testo) && comandoSemplice(testo)) return { esito: 'permetti' };
  // le parti di SBK che scrivono verso fuori: negate per nome, prima di ogni altra regola e in ogni modalità
  if (SBK_VERSO_FUORI.some((schema) => schema.test(testo))) return { esito: 'nega', motivo: NEGA_SBK_FUORI };
  // la porta MCP dell'assistente (mcp/porta.mjs) è per il Claude Code della persona, non per il cervello: negata per
  // nome, in ogni modalità e anche nelle cartelle di lavoro (quello che arriva da lì aspetta il «Tieni» della persona)
  // senza virgolette e barre: `JARVIS''_SBK_SESSIONE` o `por"ta".mjs` scritti spezzati sono la stessa cosa
  const compatto = testo.replace(/["'`\\]/g, '');
  if (PORTA_MCP.test(testo) || SEGNI_DEL_CERVELLO.test(testo) || PORTA_MCP.test(compatto) || SEGNI_DEL_CERVELLO.test(compatto)) return { esito: 'nega', motivo: NEGA_PORTA_MCP };
  if (MODULI_CHIUSI.some((r) => r.test(testo) || r.test(compatto))) return { esito: 'nega', motivo: NEGA_CONFIGURA };
  if (ACCOUNT_CLAUDE.test(testo) || ACCOUNT_CLAUDE.test(compatto)) return { esito: 'nega', motivo: NEGA_ACCOUNT_CLAUDE };
  // e la sua cartella nel programma, comunque la si scriva per intero o da qui (`../mcp`): sul Mac il recinto non la
  // lascia nemmeno leggere, così un nome scritto con un asterisco non la fa partire
  if (z.radice) {
    const piatto = (piattaforma === 'win32' ? testo.toLowerCase() : testo).replace(/\\/g, '/');
    const mcp = forma(path.join(z.radice, 'mcp'), piattaforma);
    // `../mcp` vale solo dalla cartella del cervello: un comando che parte da una cartella di lavoro
    // (`cd "<cartella>" && …`) può avere un suo `../mcp`, che non è la porta
    const daQui = !/^\s*(cd|pushd|set-location)\s+["']?([a-z]:)?\//i.test(piatto);
    const moduli = ['arrivi', 'configura'].map((m) => forma(path.join(z.radice, 'lib', m), piattaforma));
    if (moduli.some((m) => piatto.includes(m))) return { esito: 'nega', motivo: NEGA_CONFIGURA };
    if (piatto.includes(mcp) || (daQui && /(^|[\s"'=(])\.\.\/+(mcp(?![\w.-])|m[^/\s"']*[*?[{])/.test(piatto))) return { esito: 'nega', motivo: NEGA_PORTA_MCP };
  }
  // «Configurati da solo» (lib/configura/): la ricerca e i collegamenti con le chiavi li fa il pannello, quando la
  // persona dice sì; negati per nome in ogni modalità, anche nelle cartelle di lavoro e con l'accesso completo al disco
  if (CONFIGURA.test(testo)) return { esito: 'nega', motivo: NEGA_CONFIGURA };
  if (z.modo === 'vero') {
    // «Lavorare a file e programmi»: i comandi nelle cartelle di lavoro scelte dalla persona
    if (cartelleDiLavoro(z).length) return giudicaComandoDiLavoro(testo, cartella, z, piattaforma);
    return { esito: 'nega', motivo: `${NEGA_VERO} Dal terminale passano solo i comandi di Jarvis, uno per volta: \`node ../jarvis.mjs …\`. GitHub e le cartelle di lavoro le legge già Jarvis da solo. Lavorare ai suoi file e lanciare programmi ${DOVE_SI_ACCENDE}.` };
  }
  const divieto = divietiDelComando(testo, cartella, z, piattaforma);
  if (divieto) return divieto;
  for (const [schema, cosa] of DELICATI) {
    if (schema.test(testo)) return { esito: 'conferma', motivo: cosa };
  }
  return { esito: 'passa' };
}

/**
 * I divieti che valgono per ogni comando che non è di Jarvis, in tutte e due le modalità: invii, sessioni senza freni,
 * il segreto e i file dei dati, il pannello, le porte e le cartelle di un altro assistente, le configurazioni di Claude
 * Code, i dati di Jarvis e di SBK, la scrittura sui file di Jarvis. Il motivo, oppure null.
 */
function divietiDelComando(testo, cartella, z, piattaforma) {
  for (const [schema, motivo] of MAI) {
    if (schema.test(testo)) return { esito: 'nega', motivo };
  }
  // il pannello si usa dal browser, dalla persona: il cervello non gli parla in rete
  if (new RegExp(`(127\\.0\\.0\\.1|localhost|\\[::1\\]|0\\.0\\.0\\.0):${z.porta}\\b`, 'i').test(testo)) {
    return { esito: 'nega', motivo: `Il pannello non si chiama da un comando: è della persona. ${USA_I_COMANDI}` };
  }
  if (z.porteProtette.some((porta) => new RegExp(`(127\\.0\\.0\\.1|localhost|\\[::1\\]|0\\.0\\.0\\.0):${porta}\\b`, 'i').test(testo))) {
    return { esito: 'nega', motivo: NEGA_PORTA };
  }
  // le cartelle di dati e quelle protette non si nominano proprio, né per intero né come percorso relativo da qui
  const basso = (s) => (piattaforma === 'win32' ? s.toLowerCase() : s);
  const piatto = basso(testo.replace(/\\/g, '/'));
  // le configurazioni di Claude Code nella cartella dell'utente, comunque le si chiami
  if (
    /(~|\$HOME|\$\{HOME\}|\$env:(USERPROFILE|HOME)|%USERPROFILE%|%HOMEPATH%)[\\/]+\.claude/i.test(testo) ||
    /(\$|\$env:|%)\{?CLAUDE_CONFIG_DIR/i.test(testo) ||
    piatto.includes(`${forma(z.casa, piattaforma)}/.claude`)
  ) {
    return { esito: 'nega', motivo: NEGA_CREDENZIALI };
  }
  for (const [zona, motivo] of [...z.protette.map((p) => [p, NEGA_PROTETTA]), [z.dati, NEGA_DATI], [z.sbk, NEGA_SBK], ...(z.sbkIncluso ?? []).map((p) => [p, NEGA_SBK_INCLUSO])]) {
    const relativo = path.relative(path.resolve(cartella), path.resolve(zona));
    const cercati = [forma(zona, piattaforma)];
    if (relativo && !path.isAbsolute(relativo)) cercati.push(basso(relativo.replace(/\\/g, '/')));
    if (cercati.some((c) => c.length > 2 && piatto.includes(c))) return { esito: 'nega', motivo };
  }
  if (SCRIVE.test(testo)) {
    const nelProgetto = piatto.includes(forma(z.radice, piattaforma)) && !piatto.includes(forma(z.lavori, piattaforma));
    if (FILE_DI_JARVIS.test(testo) || nelProgetto) return { esito: 'nega', motivo: NEGA_FILE };
  }
  return null;
}

// ----- i comandi nelle cartelle di lavoro (solo modalità vero, con «Lavorare a file e programmi» acceso) ------------

/** Dove un comando comincia: in testa, dopo un separatore, o dopo chi ne lancia un altro (`sudo`, `xargs`, `env A=1`). */
const COMANDO = '(?:^|[;&|(\\n]\\s*|\\b(?:sudo|doas|xargs|exec|nohup|time|nice)\\s+(?:-\\S+\\s+)*|\\benv\\s+(?:\\S+=\\S*\\s+)*)';

/** Chiavi e credenziali chieste a un comando: i file, le cartelle e i programmi che le stampano. */
const CHIAVI_NEL_COMANDO = new RegExp(
  [
    '(^|[\\s"\'=/\\\\:])\\.env(\\.(?!example\\b|sample\\b|template\\b|dist\\b|defaults\\b)[\\w-]+)?(?=$|[\\s"\'|;&)<>])',
    '(^|[\\s"\'=/\\\\:~])\\.(ssh|aws|gnupg|kube|docker|azure|netrc|npmrc|pypirc|git-credentials|password-store|vault-token)\\b',
    '\\bid_(rsa|dsa|ecdsa|ed25519)\\b',
    '\\.(pem|p12|pfx|jks|keystore|kdbx|ppk)\\b',
    `${COMANDO}(printenv|set)\\s*($|[|;&>])`,
    `${COMANDO}env\\s*($|[|;&>])`,
    `${COMANDO}export\\s+-p\\b`,
    `${COMANDO}(Get-ChildItem|gci|ls|dir)\\s+env:`,
    '\\bsecurity\\s+(find|dump|export|unlock)-?\\w*',
    '\\bgh\\s+auth\\s+(token|status\\s+.*(-t|--show-token))',
    '\\bgit\\s+credential\\b|\\bgit\\s+config\\s+.*\\bcredential',
    '\\b(aws\\s+configure\\s+(get|export)|aws\\s+sts\\s+get-session-token|gcloud\\s+auth\\s+(print|application-default\\s+print)|az\\s+account\\s+get-access-token)',
    `${COMANDO}op\\s+(read|item|signin|inject|run|document)\\b`,
    '\\b(keychain|Keychains|cmdkey|vaultcmd|Get-StoredCredential)\\b',
    '\\bdocker\\s+login\\b|\\bnpm\\s+(token|login|adduser)\\b',
  ].join('|'),
  'i',
);

/** Soldi da un comando: i programmi e gli indirizzi dei servizi di pagamento e pubblicitari. */
const SOLDI_NEL_COMANDO = new RegExp(`${COMANDO}(stripe|paypal)\\b|api\\.stripe\\.com|\\.paypal\\.com|googleads\\.googleapis|adwords|ads-api|business-api\\.tiktok|graph\\.facebook\\.com\\S*act_|adspower`, 'i');

/**
 * Programmi che inviano a nome della persona: posta, chat, SMS, e i commenti su GitHub (`gh pr comment`, una revisione,
 * un commento scritto con `gh api`). Mai, nemmeno con il sì: pubblicare il proprio lavoro (`git push`, `gh pr create`)
 * passa dal sì, parlare al posto della persona no.
 */
const INVII_NEL_COMANDO = new RegExp(
  `${COMANDO}(telegram-send|slack-cli|slackcat|twilio|neomutt|signal-cli|wacli|imessage)\\b|\\bgh\\s+(pr\\s+(comment|review)|issue\\s+comment)\\b|` +
    '\\bgh\\s+api\\b(?=[^|;&]*\\/(comments|reviews|replies)\\b)(?=[^|;&]*((-X|--method)[\\s=]*(POST|PUT|PATCH)|\\s(-f|-F|--field|--raw-field|--input)\\b))',
  'i',
);

/** I file di Jarvis per nome, in qualunque cartella: un comando non li tocca (dati, segreto, scelte della persona). */
const DATI_DI_JARVIS_NEL_COMANDO = /\b(permessi\.json|aspetto\.json|stile\.json|task-manager\.json|collegate\.json|freno\.jsonl|cervello-impostazioni\.json)\b/i;

/** Comandi sul sistema o che installano fuori dalla cartella di lavoro: partono solo con il sì della persona. */
const SISTEMA_VERO = [
  [new RegExp(`${COMANDO}(sudo|su|doas|runas|brew|port|apt|apt-get|dnf|yum|pacman|snap|winget|choco|scoop|softwareupdate|mas|defaults|osascript|open|xdg-open|explorer(\\.exe)?|start|kill|pmset|networksetup|scutil|diskutil|tmutil|csrutil|spctl|tccutil|dscl|sysadminctl|nvram|systemsetup|lsregister|mdutil|chflags|setx|regedit|sc)\\b`, 'i'), 'un comando sul sistema o sui programmi del computer'],
  [/\b(npm|pnpm|yarn|bun)\s+(?:\S+\s+)*?(-g|--global)\b|\b(yarn|pnpm)\s+global\b|\b(pipx|cargo|gem)\s+install\b|\bgo\s+install\b|\bpip[0-9.]*\s+install\b[^|;&]*(--user|--break-system-packages)|\bgit\s+config\s+(--global|--system)\b/i, 'un programma installato o una configurazione cambiata fuori dalla cartella di lavoro'],
];

/**
 * I comandi che di solito usano le chiavi della persona (un repo privato su GitHub, ssh). Nel recinto i programmi non
 * arrivano al portachiavi e alle chiavi: fallirebbero e basta. Così chiedono il sì, e con il sì partono nel recinto con
 * le chiavi (`conChiavi`, lib/recinto.mjs). Solo in modalità vero, con le cartelle di lavoro.
 */
const CON_LE_CHIAVI = [
  [new RegExp(`${COMANDO}${GIT}(fetch|pull|clone|ls-remote|remote\\s+update|submodule\\s+(update|sync|foreach)|lfs\\s+(fetch|pull|push))\\b`, 'i'), 'un comando che usa le tue chiavi (GitHub, ssh): con il tuo sì parte con le chiavi che gli servono'],
  [new RegExp(`${COMANDO}(ssh|scp|sftp|gh|ssh-add|ssh-keyscan)(?=\\s|$)`, 'i'), 'un comando che usa le tue chiavi (GitHub, ssh): con il tuo sì parte con le chiavi che gli servono'],
  [new RegExp(`${COMANDO}rsync\\b[^|;&]*\\s([\\w.-]+@)?[\\w.-]+:`, 'i'), 'un comando che usa le tue chiavi (GitHub, ssh): con il tuo sì parte con le chiavi che gli servono'],
];

/** I percorsi di sistema che un comando può nominare senza uscire dalla cartella: i programmi e i dispositivi muti. */
const DI_SISTEMA_INNOCUO = /^(\/dev\/(null|stdout|stderr|stdin|tty|fd\/\d+)|\/(usr\/(local\/)?)?s?bin\/[\w.+-]+|\/opt\/homebrew\/bin\/[\w.+-]+|NUL|nul)$/;

/** I pezzi di un comando, come li vede la shell: senza virgolette, con i separatori e le redirezioni a parte. */
function pezziDelComando(testo) {
  const pezzi = [];
  let pezzo = '';
  let virgolette = null;
  let citato = false;
  const chiudi = () => {
    if (pezzo || citato) pezzi.push({ testo: pezzo, citato });
    pezzo = '';
    citato = false;
  };
  for (let i = 0; i < testo.length; i += 1) {
    const c = testo[i];
    if (virgolette) {
      if (c === virgolette) virgolette = null;
      else if (c === '\\' && virgolette === '"' && i + 1 < testo.length) pezzo += testo[++i];
      else pezzo += c;
      continue;
    }
    if (c === '"' || c === "'") {
      virgolette = c;
      citato = true;
    } else if (/\s/.test(c)) chiudi();
    else if ('|&;<>()'.includes(c)) {
      // un numero attaccato a una redirezione (`2>`) non è un percorso
      if (c === '>' && /^\d$/.test(pezzo)) pezzo = '';
      chiudi();
      pezzi.push({ testo: c, separatore: true });
    } else pezzo += c;
  }
  chiudi();
  return pezzi;
}

/** Un pezzo del comando che è un percorso, espanso (`~`, `$HOME`); `null` se non lo sembra. `ignoto`: una variabile. */
function percorsoDelPezzo(grezzo, z) {
  let t = grezzo.includes('=') && grezzo.startsWith('-') ? grezzo.slice(grezzo.indexOf('=') + 1) : grezzo;
  if (!t || /^[a-z][a-z0-9+.-]*:\/\//i.test(t) || /^[\w.-]+@[\w.-]+:/.test(t) || /^&\d$/.test(t)) return null;
  t = t.replace(/^(~|\$HOME|\$\{HOME\}|\$env:(USERPROFILE|HOME)|%USERPROFILE%)(?=$|[\\/])/i, z.casa);
  if (t.startsWith('-')) return null;
  const pare = /[\\/]/.test(t) || t.startsWith('.') || t.startsWith('~') || /^[A-Za-z]:/.test(t);
  if (!pare) return { nome: t };
  if (/[$%`]/.test(t)) return { ignoto: true, testo: t };
  return { percorso: t };
}

/**
 * Un comando in modalità vero con «Lavorare a file e programmi» acceso. Passa (senza chiedere) se parte da una cartella
 * di lavoro, non nomina niente fuori, e non è delicato. I comandi delicati, e quelli che scrivono fuori dalle cartelle,
 * vogliono il sì della persona; chiavi, soldi, invii, dati e cose di un altro assistente sono negati sempre.
 * Il comando può cominciare con `cd "<cartella>" && …`: vale da lì.
 */
function giudicaComandoDiLavoro(testo, cartella, z, piattaforma) {
  const divieto = divietiDelComando(testo, cartella, z, piattaforma);
  if (divieto) return divieto;
  if (CHIAVI_NEL_COMANDO.test(testo)) return { esito: 'nega', motivo: NEGA_CHIAVI };
  if (SOLDI_NEL_COMANDO.test(testo)) return { esito: 'nega', motivo: NEGA_SOLDI };
  if (INVII_NEL_COMANDO.test(testo)) return { esito: 'nega', motivo: 'Verso gli altri solo bozze: non si invia e non si commenta a nome della persona da un comando. Prepara il testo e fallo trovare alla persona.' };
  if (DATI_DI_JARVIS_NEL_COMANDO.test(testo)) return { esito: 'nega', motivo: `${NEGA_DATI}` };

  const cartelle = cartelleDiLavoro(z);
  const elenco = z.disco
    ? `con l'accesso completo al disco: ${cartelle.join(', ')}, tranne le cartelle nascoste, Library e le cartelle dell'assistente`
    : cartelle.join(', ');
  // da dove parte: la cartella della sessione, oppure quella del `cd` in testa
  let qui = path.resolve(cartella);
  let resto = testo;
  // `qui` resta come la shell la scrive: `..` lo sistema dovePorta, dalla cartella dove si arriva davvero
  const cd = testo.match(/^\s*(?:cd|Set-Location|pushd)\s+(?:"([^"]+)"|'([^']+)'|([^\s;&|"']+))\s*(?:&&|;|$)\s*/i);
  if (cd) {
    const scritta = percorsoDelPezzo(cd[1] ?? cd[2] ?? cd[3], z);
    if (!scritta?.percorso && !scritta?.nome) return { esito: 'nega', motivo: `${NEGA_VERO} Scrivi la cartella per intero: \`cd "<cartella>" && <comando>\`.` };
    qui = comeLoScrive(path.resolve(cartella), scritta.percorso ?? scritta.nome);
    resto = testo.slice(cd[0].length);
  }
  const quiVero = veroPercorso(qui);
  // non dal programma stesso (con l'accesso completo al disco sta dentro la cartella utente): lì un nome semplice come
  // `freno.mjs` sarebbe proprio un suo file
  if (!cartellaAperta(quiVero, z, piattaforma) || inZona(z, 'radice', quiVero, piattaforma) || delProgramma(quiVero, z, piattaforma)) {
    return { esito: 'nega', motivo: `${NEGA_VERO} I comandi che non sono di Jarvis partono solo dalle cartelle di lavoro che la persona ha scelto (${elenco}): \`cd "<cartella>" && <comando>\`.` };
  }
  const chiusaQui = zonaChiusa(quiVero, z, piattaforma);
  if (chiusaQui) return { esito: 'nega', motivo: chiusaQui };
  if (!resto.trim()) return { esito: 'permetti' };

  // codice costruito al volo: il freno non lo può leggere. Il testo di un commit scritto con `$(cat <<'EOF' … EOF)` è
  // solo testo, e si toglie prima di guardare
  const senzaTesti = resto
    .replace(/\$\(\s*cat\s+<<-?\s*(['"]?)(\w+)\1[^\n]*\n[\s\S]*?\n\s*\2\s*\)/g, "''")
    .replace(/<<-?\s*(['"])(\w+)\1[^\n]*\n[\s\S]*?\n\s*\2(?=\s|$)/g, '<<testo');
  if (/\$\(|`|<\(|>\(/.test(senzaTesti) || /<<-?\s*\w/.test(senzaTesti)) {
    return { esito: 'conferma', motivo: 'un comando costruito al volo: il freno non può leggerlo' };
  }

  // i percorsi nominati: dove portano davvero (collegamenti compresi)
  const scrive = SCRIVE.test(senzaTesti);
  const fuori = [];
  const pezzi = pezziDelComando(senzaTesti);
  for (let i = 0; i < pezzi.length; i += 1) {
    const pezzo = pezzi[i];
    if (pezzo.separatore) continue;
    // il testo di un messaggio (`-m "…"`, `--body "…"`) non è un percorso
    if (i > 0 && /^(-m|--message|-b|--body|--title|-t|--subject|--description)$/.test(pezzi[i - 1].testo)) continue;
    // (con l'accesso completo al disco, però, un nome fra virgolette che c'è davvero qui è quel file: `"Assistente AI.app"`)
    if (pezzo.citato && /\s/.test(pezzo.testo) && !/^([\\/~.]|[A-Za-z]:)/.test(pezzo.testo) && !(z.disco && esisteQui(quiVero, pezzo.testo))) continue;
    const p = percorsoDelPezzo(pezzo.testo, z);
    if (!p) continue;
    if (p.ignoto) {
      fuori.push(p.testo);
      continue;
    }
    // le istruzioni degli assistenti: un comando che scrive non le nomina, nemmeno con il solo nome
    if (scrive && p.nome !== undefined && (FILE_DI_ISTRUZIONI.test(p.nome) || CARTELLE_DI_ISTRUZIONI.test(p.nome))) return { esito: 'nega', motivo: NEGA_ISTRUZIONI };
    if (p.nome !== undefined) {
      // un nome semplice conta solo se è un collegamento che sta qui (potrebbe portare fuori), oppure, con l'accesso
      // completo al disco, se c'è davvero qui (dalla cartella utente `Library` è proprio Library, e dalla cartella
      // sopra il programma il nome del programma è il programma)
      let conta = false;
      try {
        const qua = fs.lstatSync(path.join(quiVero, p.nome));
        // (e anche se porta in una cartella che la persona tiene chiusa: lì niente, nemmeno con il solo nome)
        conta = p.nome.length < 256 && !/[*?[]/.test(p.nome) &&
          (qua.isSymbolicLink() || z.disco === true || ((z.chiuse ?? []).length > 0 && inChiusa(veroPercorso(path.join(quiVero, p.nome)), z, piattaforma)));
      } catch {
        conta = false;
      }
      if (!conta) {
        // con l'accesso completo al disco, uno schema (`*`) nella cartella utente passerebbe anche dalle cartelle chiuse
        if (z.disco && /[*?[]/.test(p.nome) && largaComeLaCasa(quiVero, z, piattaforma)) return { esito: 'nega', motivo: NEGA_LARGO };
        continue;
      }
    }
    const scritto = p.percorso ?? p.nome;
    if (DI_SISTEMA_INNOCUO.test(scritto)) continue;
    const vero = veroPercorso(comeLoScrive(quiVero, scritto));
    if (scrive && (diIstruzioni(path.resolve(quiVero, scritto)) || diIstruzioni(vero))) return { esito: 'nega', motivo: NEGA_ISTRUZIONI };
    const chiusa = zonaChiusa(vero, z, piattaforma);
    if (chiusa) return { esito: 'nega', motivo: chiusa };
    // il programma stesso (anche la sua app e il suo Node): si legge come con Read, non si scrive (i suoi appunti sì).
    // Si guarda prima delle cartelle di lavoro: con l'accesso completo al disco sta dentro la cartella utente
    if (inZona(z, 'lavori', vero, piattaforma)) continue;
    if (inZona(z, 'radice', vero, piattaforma) || delProgramma(vero, z, piattaforma)) {
      if (scrive) return { esito: 'nega', motivo: NEGA_FILE };
      continue;
    }
    if (scrive && diAvvioDelCervello(vero, z, piattaforma)) return { esito: 'nega', motivo: NEGA_AVVIO_CLAUDE };
    // con l'accesso completo al disco: la cartella utente intera (o più su) è troppo larga per un comando
    if (z.disco && (largaComeLaCasa(vero, z, piattaforma) || (/[*?[]/.test(scritto) && largaComeLaCasa(path.dirname(vero), z, piattaforma)))) {
      return { esito: 'nega', motivo: NEGA_LARGO };
    }
    const cartellaSua = cartellaAperta(vero, z, piattaforma);
    if (cartellaSua) {
      if (diChiavi(vero, cartellaSua)) return { esito: 'nega', motivo: NEGA_CHIAVI };
      continue;
    }
    // con l'accesso completo al disco, le cartelle nascoste e Library della cartella utente restano chiuse: non sono
    // «fuori» (dove scrivere chiede il sì), sono chiuse
    if (z.disco) {
      const nelDisco = chiusoNelDisco(vero, z.veri?.casa ?? veroPercorso(z.casa));
      if (nelDisco) return { esito: 'nega', motivo: `${NEGA_VERO} ${nelDisco.charAt(0).toUpperCase()}${nelDisco.slice(1)}.` };
    }
    // le chiavi fuori dalle cartelle aperte (anche dove porta un collegamento): negate come scritte nel comando, non
    // «fuori» con il sì
    if (diChiavi(vero, path.parse(vero).root)) return { esito: 'nega', motivo: NEGA_CHIAVI };
    fuori.push(scritto);
  }
  const cancella = DELICATI.find(([, cosa]) => cosa === 'una cancellazione')[0].test(senzaTesti);
  if (fuori.length) {
    if (scrive || cancella) return { esito: 'conferma', motivo: 'un comando che scrive fuori dalle cartelle di lavoro' };
    return { esito: 'nega', motivo: `${NEGA_VERO} Fuori dalle cartelle di lavoro (${elenco}) non si legge con un comando: ${fuori.slice(0, 3).join(', ')}.` };
  }
  for (const [schema, cosa] of [...DELICATI, ...SISTEMA_VERO, ...CON_LE_CHIAVI]) {
    if (schema.test(senzaTesti)) return { esito: 'conferma', motivo: cosa };
  }
  return { esito: 'permetti' };
}

/**
 * Giudica l'uso di uno strumento.
 * @param {object} cosa
 * @param {string} cosa.strumento il nome dello strumento (`Bash`, `Write`, `mcp__…`)
 * @param {object} cosa.ingresso gli argomenti dello strumento
 * @param {string} cosa.cartella la cartella corrente della sessione
 * @param {object} z le zone (vedi `zone`)
 * @param {string} [piattaforma]
 * @returns {{ esito: 'nega'|'conferma'|'passa', motivo?: string }}
 */
export function giudica(chiamata, z, piattaforma = process.platform) {
  try {
    return giudicaDentro(chiamata, z, piattaforma);
  } catch (errore) {
    if (errore instanceof CollegamentoIgnoto) return { esito: 'nega', motivo: NEGA_COLLEGAMENTO(errore) };
    throw errore;
  }
}

function giudicaDentro({ strumento, ingresso, cartella }, z, piattaforma) {
  const nome = String(strumento ?? '');
  const dati = ingresso && typeof ingresso === 'object' ? ingresso : {};
  const qui = typeof cartella === 'string' && cartella ? cartella : process.cwd();

  if (/^mcp__/i.test(nome)) {
    if (z.modo === 'vero') return giudicaConnettore(nome, z, dati);
    return { esito: 'nega', motivo: 'In questa cartella i connettori (posta, chat, calendario e gli altri servizi esterni) sono spenti. Lavora con SBK e con i file; verso gli altri prepari solo bozze.' };
  }
  if (nome === 'AskUserQuestion') {
    return { esito: 'nega', motivo: 'La persona non guarda il terminale. Per una domanda a cui si risponde sì o no usa `node ../jarvis.mjs decidi "…"`, per il resto `node ../jarvis.mjs chat "…"`.' };
  }
  // in modalità vero passa solo quello che è nell'elenco: uno strumento sconosciuto potrebbe scrivere fuori
  if (z.modo === 'vero' && !SCRITTURA.has(nome) && !LETTURA.has(nome) && !TERMINALE.has(nome) && !INTERNI.has(nome)) {
    return { esito: 'nega', motivo: `${NEGA_VERO} Lo strumento «${nome}» non è fra quelli che servono per leggere le fonti. Se è innocuo va aggiunto all'elenco in lib/freno.mjs.` };
  }
  // l'uscita di un comando in sottofondo (l'attesa) non si legge: né da un file né dal terminale
  if ((LETTURA.has(nome) && USCITA_IN_SOTTOFONDO.test(String(dati.file_path ?? dati.path ?? ''))) ||
      (TERMINALE.has(nome) && USCITA_IN_SOTTOFONDO.test(String(dati.command ?? '')))) {
    return { esito: 'nega', motivo: NEGA_USCITA };
  }
  if (SCRITTURA.has(nome) || LETTURA.has(nome)) {
    // `contenuto`: una ricerca che restituisce il testo dei file (in una cartella di lavoro va stretta a un tipo di file)
    const contenuto = nome === 'Grep' && dati.output_mode === 'content' ? { filtroSenzaChiavi: filtroSenzaChiavi(dati) } : null;
    const modo = { scrive: SCRITTURA.has(nome), tappeto: A_TAPPETO.has(nome), contenuto };
    // Claude Code apre `~/…` nella cartella dell'utente: si giudica lì, non come una cartella «~» qui dentro.
    // `~altro/…` (la cartella di un altro utente) non si sa dove porta: negato
    const tilde = [dati.file_path, dati.notebook_path, dati.path, nome === 'Glob' ? dati.pattern : null, dati.glob].find((p) => typeof p === 'string' && /^~[^\\/]/.test(p));
    if (tilde) return { esito: 'nega', motivo: `Scrivi il percorso intero, non «${tilde.slice(0, 60)}».` };
    const espandi = (p) => (typeof p === 'string' && (p === '~' || /^~[\\/]/.test(p)) ? path.join(z.casa, p.slice(1)) : p);
    const scritto = espandi(dati.file_path ?? dati.notebook_path ?? dati.path);
    const base = typeof scritto === 'string' && scritto ? path.resolve(qui, scritto) : qui;
    const percorsi = [base];
    // uno schema di ricerca può puntare altrove da solo: `../dati/**`
    if (typeof dati.pattern === 'string' && nome === 'Glob') percorsi.push(path.resolve(base, radiceDelloSchema(espandi(dati.pattern))));
    if (typeof dati.glob === 'string') percorsi.push(path.resolve(base, radiceDelloSchema(espandi(dati.glob))));
    let permessi = 0;
    for (const percorso of percorsi) {
      const giudizio = giudicaPercorso(percorso, modo, z, piattaforma);
      if (giudizio?.esito === 'nega') return giudizio;
      if (giudizio?.esito === 'permetti') permessi += 1;
    }
    return { esito: permessi === percorsi.length ? 'permetti' : 'passa' };
  }
  // «Come scrivo»: i messaggi della persona letti per imparare come scrive non si salvano; in sottofondo l'uscita
  // finirebbe in un file
  if (TERMINALE.has(nome) && dati.run_in_background === true && campioniNelComando(dati.command)) {
    return { esito: 'nega', motivo: 'I messaggi della persona letti per imparare come scrive non vanno in un file: lancia `node ../jarvis.mjs stile campioni` in primo piano.' };
  }
  if (TERMINALE.has(nome)) return giudicaComando(dati.command, qui, z, piattaforma);
  if (nome === 'WebFetch') {
    const indirizzo = String(dati.url ?? '');
    const locale = (porta) => new RegExp(`^https?://(127\\.0\\.0\\.1|localhost|\\[::1\\]|0\\.0\\.0\\.0):${porta}(/|$)`, 'i').test(indirizzo);
    if (locale(z.porta)) return { esito: 'nega', motivo: `Il pannello non si chiama da uno strumento: è della persona. ${USA_I_COMANDI}` };
    if (z.porteProtette.some(locale)) return { esito: 'nega', motivo: NEGA_PORTA };
  }
  return { esito: 'passa' };
}

/**
 * Il comando chiede i campioni di «Come scrivo» (`jarvis.mjs stile campioni`)? Si guarda dopo aver tolto virgolette e
 * caratteri di escape (la shell li toglie: `stile "campioni"` lancia proprio `stile campioni`). Un `stile` con una
 * variabile dentro conta come campioni: non si sa in cosa si espande.
 */
export function campioniNelComando(comando) {
  const t = String(comando ?? '').replace(/["'`^\\]/g, '');
  if (!/jarvis\.mjs/i.test(t) || !/\bstile\b/i.test(t)) return false;
  return /campioni/i.test(t) || /[$%]/.test(t);
}

/** Una riga corta che dice cosa stava per fare lo strumento, per il registro del freno. Mai più di 200 caratteri. */
export function riassunto(strumento, ingresso) {
  const dati = ingresso && typeof ingresso === 'object' ? ingresso : {};
  const cosa = dati.command ?? dati.file_path ?? dati.notebook_path ?? dati.path ?? dati.url ?? dati.pattern ?? '';
  return `${String(strumento).slice(0, 80)}${cosa ? `: ${String(cosa).replace(/\s+/g, ' ').slice(0, 110)}` : ''}`;
}
