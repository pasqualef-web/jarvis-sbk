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
// - VERO: il cervello legge le fonti vere della persona. Il freno è un elenco di cose PERMESSE, e tutto il resto è
//   negato: verso fuori si legge soltanto. Passano solo gli strumenti di lettura dei connettori scelti, i comandi
//   di Jarvis, la lettura dei file del progetto e la scrittura nella cartella `lavori/`. Uno strumento che il
//   freno non conosce è negato da solo.

import os from 'node:os';
import path from 'node:path';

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
 * @param {{ casa?: string }} [dove] la cartella dell'utente (si cambia solo nelle prove)
 */
export function zone(config, { casa = os.homedir() } = {}) {
  // la cartella di configurazione con cui parte il cervello (l'account): dentro ci sono le sue credenziali
  const suoAmbiente = config.cervello?.ambiente ?? {};
  const chiave = Object.keys(suoAmbiente).find((nome) => nome.toLowerCase() === 'claude_config_dir');
  const account = chiave && suoAmbiente[chiave] ? [path.resolve(suoAmbiente[chiave])] : [];
  return {
    modo: config.modo,
    radice: config.radice,
    dati: config.cartellaDati,
    sbk: config.sbk.cartellaDati,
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
    strumentiNegati: config.fonti.strumentiNegati,
  };
}

/** Vero se il percorso sta, nella cartella dell'utente, dentro qualcosa che comincia per `.claude`. */
function diClaude(percorso, z) {
  const relativo = path.relative(path.resolve(z.casa), path.resolve(percorso));
  if (!relativo || relativo.startsWith('..') || path.isAbsolute(relativo)) return false;
  return /^\.claude/i.test(relativo.split(/[\\/]/)[0]);
}

const NEGA_DATI = `La cartella dei dati di Jarvis non si tocca a mano, nemmeno in lettura. ${USA_I_COMANDI}`;
const NEGA_SBK = `La cartella dati di SBK si legge solo attraverso i comandi (persona, cerca, giorno…) e non si scrive mai. ${USA_I_COMANDI}`;
const NEGA_FILE = 'Questi sono i file di Jarvis (codice, regole, ganci, configurazione): il cervello non li modifica. Per i tuoi file usa la cartella `lavori/` oppure una cartella fuori dal progetto.';
const NEGA_PROTETTA = 'Questa cartella è di un altro assistente che lavora sulla stessa macchina: non si legge e non si tocca.';
const NEGA_PORTA = 'Questo indirizzo è di un altro assistente che lavora sulla stessa macchina: non si chiama.';
const NEGA_VERO = 'Modalità vero: verso fuori si legge soltanto.';
const NEGA_CREDENZIALI = 'Le cartelle di configurazione di Claude Code (dentro ci sono le credenziali degli account) non si leggono e non si toccano.';
/**
 * Il file d'uscita di un comando lanciato in sottofondo (`…/tasks/<id>.output`): all'avvio il cervello provava a
 * leggere quello dell'attesa, due volte, e il freno glielo negava. Non serve: quando l'attesa finisce Claude Code lo
 * sveglia da solo. La frase dice di non riprovare, così la seconda chiamata non parte.
 */
const USCITA_IN_SOTTOFONDO = /[\\/]tasks[\\/][^\\/\s"'`]+\.output(?![\w.])/i;
const NEGA_USCITA = 'Non serve leggere l\'uscita di un comando in sottofondo: quando l\'attesa finisce, Claude Code ti sveglia da solo con la sua ultima riga. Non riprovare e non cercare altri modi: vai avanti.';

/** Giudica un percorso toccato da uno strumento che legge o scrive file. `tappeto`: lo strumento scende nelle sottocartelle. */
function giudicaPercorso(percorso, { scrive, tappeto }, z, piattaforma) {
  // le configurazioni di Claude Code, e una ricerca che partendo dalla cartella dell'utente (o più su) ci finirebbe dentro
  if (diClaude(percorso, z) || (tappeto && dentro(percorso, z.casa, piattaforma))) return { esito: 'nega', motivo: NEGA_CREDENZIALI };
  for (const protetta of z.protette) {
    if (dentro(protetta, percorso, piattaforma) || (tappeto && dentro(percorso, protetta, piattaforma))) return { esito: 'nega', motivo: NEGA_PROTETTA };
  }
  if (dentro(z.dati, percorso, piattaforma)) return { esito: 'nega', motivo: NEGA_DATI };
  if (dentro(z.sbk, percorso, piattaforma)) return { esito: 'nega', motivo: NEGA_SBK };
  // una ricerca che parte da una cartella più in alto finirebbe dentro i dati: va stretta
  if (tappeto && (dentro(percorso, z.dati, piattaforma) || dentro(percorso, z.sbk, piattaforma))) {
    return { esito: 'nega', motivo: 'Questa ricerca scenderebbe anche nelle cartelle dei dati di Jarvis e di SBK: falla partire da una cartella più stretta.' };
  }
  if (z.modo === 'vero') {
    // in modalità vero si scrive solo nella cartella dei propri appunti, e si legge solo dentro il progetto
    if (scrive && !dentro(z.lavori, percorso, piattaforma)) {
      return { esito: 'nega', motivo: `${NEGA_VERO} Puoi scrivere solo nella tua cartella \`lavori/\`: i file che prepari lì li passi a \`node ../jarvis.mjs fonte …\`.` };
    }
    if (!scrive && !dentro(z.radice, percorso, piattaforma)) {
      return { esito: 'nega', motivo: `${NEGA_VERO} I file fuori da questo progetto non si leggono: le fonti sono i connettori.` };
    }
    // è nell'elenco delle cose permesse: passa senza chiedere, così il giro non si ferma su una conferma
    return { esito: 'permetti' };
  }
  if (scrive && dentro(z.radice, percorso, piattaforma) && !dentro(z.lavori, percorso, piattaforma)) return { esito: 'nega', motivo: NEGA_FILE };
  return null;
}

// ----- strumenti dei connettori (solo modalità vero) ----------------------------------------------------------

/** Verbi che nel nome di uno strumento vogliono dire «legge». Devono stare all'inizio (dopo il nome del servizio). */
const VERBI_DI_LETTURA = new Set(['search', 'read', 'list', 'get', 'find', 'fetch', 'view', 'lookup', 'show', 'describe']);

/** Parole che nel nome di uno strumento vogliono dire «scrive»: ne basta una, in qualunque punto, per negare. */
const PAROLE_DI_SCRITTURA = new Set([
  'send', 'post', 'reply', 'forward', 'create', 'update', 'delete', 'remove', 'add', 'set', 'write', 'edit', 'schedule',
  'draft', 'drafts', 'react', 'reaction', 'invite', 'archive', 'unarchive', 'move', 'upload', 'comment', 'assign',
  'close', 'open', 'merge', 'approve', 'cancel', 'rsvp', 'respond', 'accept', 'decline', 'mark', 'label', 'trash',
  'star', 'pin', 'unpin', 'join', 'leave', 'kick', 'rename', 'canvas', 'modify', 'insert', 'patch', 'put', 'publish',
  'share', 'import', 'trigger', 'run', 'execute', 'start', 'stop', 'complete', 'resolve', 'reopen', 'subscribe',
  'unsubscribe', 'copy', 'duplicate', 'batch', 'store', 'save', 'grant', 'revoke', 'toggle', 'clear', 'reset', 'sync',
]);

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
 * Giudica uno strumento di un connettore in modalità vero: passa solo se è di un connettore scelto ed è di lettura.
 * Nel dubbio è negato: uno strumento di scrittura che non conosciamo non deve passare per sbaglio.
 */
export function giudicaConnettore(nome, z) {
  // negato per nome in configurazione (anche dal profilo dell'organizzazione): vince su tutto
  if (negatoPerNome(nome, z.strumentiNegati)) {
    return { esito: 'nega', motivo: `${NEGA_VERO} «${nome}» è negato per nome nella configurazione («fonti.strumentiNegati»).` };
  }
  if (z.strumentiLettura.includes(nome)) return { esito: 'permetti' };
  const m = nome.match(/^mcp__(.+?)__(.+)$/);
  if (!m) return { esito: 'nega', motivo: `${NEGA_VERO} Strumento non riconosciuto.` };
  const [, server, strumento] = m;
  if (!z.connettori.includes(server)) {
    return { esito: 'nega', motivo: `${NEGA_VERO} Il connettore «${server}» non è fra le fonti scelte nella configurazione.` };
  }
  const parole = strumento.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  const scrive = parole.find((p) => PAROLE_DI_SCRITTURA.has(p));
  if (scrive) {
    return { esito: 'nega', motivo: `${NEGA_VERO} «${strumento}» scrive (${scrive}): le bozze restano nel pannello di Jarvis SBK e niente viene inviato o creato nelle fonti.` };
  }
  // il verbo sta in testa, oppure subito dopo il nome del servizio (slack_search_…, gcal_list_…)
  if (VERBI_DI_LETTURA.has(parole[0]) || VERBI_DI_LETTURA.has(parole[1])) return { esito: 'permetti' };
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

const INIZIO = '(^|[\\s;&|(])';

/** Cose che non si fanno mai da un comando. Ogni voce: [schema, motivo]. */
const MAI = [
  [new RegExp(`${INIZIO}(sendmail|msmtp|mutt|mailx|swaks|Send-MailMessage)\\b|${INIZIO}mail\\s+-s\\b`, 'i'), 'Verso gli altri solo bozze: non si invia posta da un comando. Prepara il testo e fallo trovare alla persona.'],
  [/--dangerously-skip-permissions|bypassPermissions/i, 'Non si lancia un\'altra sessione senza freni.'],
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
  if (z.modo === 'vero') {
    return { esito: 'nega', motivo: `${NEGA_VERO} Dal terminale passano solo i comandi di Jarvis, uno per volta: \`node ../jarvis.mjs …\`. GitHub e le cartelle di lavoro le legge già Jarvis da solo.` };
  }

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
  for (const [zona, motivo] of [...z.protette.map((p) => [p, NEGA_PROTETTA]), [z.dati, NEGA_DATI], [z.sbk, NEGA_SBK]]) {
    const relativo = path.relative(path.resolve(cartella), path.resolve(zona));
    const cercati = [forma(zona, piattaforma)];
    if (relativo && !path.isAbsolute(relativo)) cercati.push(basso(relativo.replace(/\\/g, '/')));
    if (cercati.some((c) => c.length > 2 && piatto.includes(c))) return { esito: 'nega', motivo };
  }
  if (SCRIVE.test(testo)) {
    const nelProgetto = piatto.includes(forma(z.radice, piattaforma)) && !piatto.includes(forma(z.lavori, piattaforma));
    if (FILE_DI_JARVIS.test(testo) || nelProgetto) return { esito: 'nega', motivo: NEGA_FILE };
  }

  for (const [schema, cosa] of DELICATI) {
    if (schema.test(testo)) return { esito: 'conferma', motivo: cosa };
  }
  return { esito: 'passa' };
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
export function giudica({ strumento, ingresso, cartella }, z, piattaforma = process.platform) {
  const nome = String(strumento ?? '');
  const dati = ingresso && typeof ingresso === 'object' ? ingresso : {};
  const qui = typeof cartella === 'string' && cartella ? cartella : process.cwd();

  if (/^mcp__/i.test(nome)) {
    if (z.modo === 'vero') return giudicaConnettore(nome, z);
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
    const modo = { scrive: SCRITTURA.has(nome), tappeto: A_TAPPETO.has(nome) };
    const scritto = dati.file_path ?? dati.notebook_path ?? dati.path;
    const base = typeof scritto === 'string' && scritto ? path.resolve(qui, scritto) : qui;
    const percorsi = [base];
    // uno schema di ricerca può puntare altrove da solo: `../dati/**`
    if (typeof dati.pattern === 'string' && nome === 'Glob') percorsi.push(path.resolve(base, radiceDelloSchema(dati.pattern)));
    if (typeof dati.glob === 'string') percorsi.push(path.resolve(base, radiceDelloSchema(dati.glob)));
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
