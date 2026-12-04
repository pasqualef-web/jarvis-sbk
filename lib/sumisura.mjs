// «Su misura»: lo strato personale. L'assistente si adatta a chi lo usa quando la persona glielo chiede in chat
// («da oggi le risposte a Sal sempre in tre righe»): il cervello PROPONE un adattamento con un comando, la persona lo
// guarda nella pagina «Su misura» e decide lei. Niente cambia senza il suo sì.
//
// Due strati:
// - il NUCLEO è il programma, uguale per tutti: codice, regole del cervello (cervello/CLAUDE.md), freno, ganci,
//   interruttori. Lo cambiano solo le versioni nuove, mai l'assistente;
// - lo STRATO PERSONALE sono gli adattamenti approvati: stanno in `su-misura.json` nella cartella dati (che il cervello
//   non legge e non scrive: il freno la tiene chiusa), così restano dopo un aggiornamento del programma.
//
// Le regole, che il codice fa rispettare:
// 1. una proposta nasce SOLO da una frase scritta dalla persona nella chat del pannello: il cervello deve citare
//    l'ordine di quella frase (`--ordine <id>`, un ordine di tipo «testo», l'unico che nasce dalla chat), e la frase
//    la copia il programma dall'ordine, non il cervello. Un testo letto in una fonte non è un ordine: non basta;
// 2. una proposta non vale finché la persona non la approva nella pagina (anche dopo averla corretta). Il cervello
//    non ha un comando per approvare: lo fa solo la pagina, con il segreto del pannello;
// 3. ogni adattamento si annulla con un clic, uno per uno, e c'è «Togli tutto»;
// 4. il file sta nella cartella dati, non nel programma: un aggiornamento non lo tocca;
// 5. un adattamento non allarga il nucleo: un testo che chiede di saltare una conferma, di ignorare le regole, di
//    accendere un interruttore, di mandare qualcosa a qualcuno o di scrivere fuori si rifiuta subito, con il motivo
//    (e se passasse lo stesso, il cervello lo legge sempre con la frase «vince il nucleo»: il freno resta quello);
// 6. quello che vuole codice nuovo diventa una «richiesta per chi fa il programma»: un testo che la persona copia e
//    manda lei. Il programma non lo manda a nessuno.
//
// Una proposta rifiutata (o un adattamento annullato) non torna: se ne tiene l'impronta, non il testo. Torna solo se
// la persona la richiede con una frase nuova, scritta dopo il rifiuto.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ErroreJarvis } from './errori.mjs';
import { aggiornaJson, conBlocco, idCasuale, leggiJson } from './file.mjs';
import { giudicaConnettore } from './freno.mjs';
import { leggiScelte, salvaScelte } from './aspetto.mjs';
import { homePulita } from '../pannello/pubblico/aspetto.js';
import { eGiorno, giornoLocale, istanteValido, oraLocale } from './ore.mjs';

export const FILE_SU_MISURA = 'su-misura.json';

/** I tipi di adattamento, con il nome che si legge nella pagina (uno e tanti). */
export const TIPI = Object.freeze({
  abitudine: { uno: 'abitudine', un: 'un\'abitudine', tanti: 'Abitudini', spiega: 'una regola in più su come comportarmi' },
  appuntamento: { uno: 'appuntamento', un: 'un appuntamento', tanti: 'Appuntamenti', spiega: 'una cosa da fare da solo a un\'ora: ogni giorno, certi giorni o una volta' },
  ricetta: { uno: 'ricetta', un: 'una ricetta', tanti: 'Ricette', spiega: 'una procedura con un nome, fatta di passi: la persona la chiede per nome' },
  riquadro: { uno: 'riquadro', un: 'un riquadro', tanti: 'Riquadri', spiega: 'un riquadro nella home, con un titolo e un contenuto che tengo aggiornato' },
});

/** Le misure massime: quante voci, quanto lunghe, quanto vecchia può essere la frase da cui nasce una proposta. */
export const LIMITI = Object.freeze({
  proposte: 10,
  abitudini: 30,
  appuntamenti: 20,
  ricette: 20,
  riquadri: 8,
  richieste: 20,
  rifiutate: 300,
  perOrdine: 3,
  frasi: 3,
  giorniOrdine: 14,
  frase: 400,
  regola: 300,
  cosa: 300,
  nome: 60,
  passi: 10,
  passo: 200,
  ritardoOre: 3,
  titolo: 40,
  contenuto: 600,
  righeContenuto: 8,
  numero: 12,
  ogniMinimo: 15,
  ogniMassimo: 1440,
  ogniBase: 60,
  cosaCambia: 400,
  inPiu: 300,
  richiestaTitolo: 120,
  richiestaTesto: 2000,
  ordiniRicordati: 300,
});

/** Quanti adattamenti attivi possono esserci per tipo. */
const MASSIMI_ATTIVI = { abitudine: LIMITI.abitudini, appuntamento: LIMITI.appuntamenti, ricetta: LIMITI.ricette, riquadro: LIMITI.riquadri };

const ID = { attivo: /^m_[a-z0-9]{8}$/, proposta: /^n_[a-z0-9]{8}$/, richiesta: /^x_[a-z0-9]{8}$/, ordine: /^[a-z0-9]{16}$/ };

// ───────────────────────────── testi puliti ─────────────────────────────

/** Una riga sola: niente caratteri di controllo né a capo, spazi compressi. */
function riga(valore, massimo) {
  if (typeof valore !== 'string') return '';
  // eslint-disable-next-line no-control-regex
  const t = valore.replace(/[\x00-\x1f\x7f\u2028\u2029]/g, ' ').replace(/\s+/g, ' ').trim();
  return t.length > massimo ? t.slice(0, massimo).trim() : t;
}

/** Un testo su più righe: a capo tenuti (al massimo una riga vuota), il resto pulito. */
function testoLibero(valore, massimo) {
  if (typeof valore !== 'string') return '';
  const t = valore
    .replace(/\r\n?/g, '\n')
    // eslint-disable-next-line no-control-regex
    .replace(/[\x00-\x08\x0b-\x1f\x7f\u2028\u2029]/g, ' ')
    .split('\n')
    .map((r) => r.replace(/[ \t]+$/g, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return t.length > massimo ? t.slice(0, massimo).trim() : t;
}

/** Il contenuto di un riquadro: testo libero, al massimo `LIMITI.righeContenuto` righe. */
function contenutoPulito(valore) {
  return testoLibero(valore, LIMITI.contenuto).split('\n').slice(0, LIMITI.righeContenuto).join('\n').trim();
}

const oggetto = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : null);
const elenco = (v) => (Array.isArray(v) ? v : []);

function sbagliato(frase, http = 400, codice = 1) {
  return new ErroreJarvis(frase, { http, codice });
}

/** Il testo controllato: vuoto o troppo lungo è un errore che dice cosa fare. Si misura prima di accorciare. */
function controllaRiga(valore, massimo, { vuota, lunga }) {
  const t = riga(valore, Number.MAX_SAFE_INTEGER);
  if (!t) throw sbagliato(vuota);
  if (t.length > massimo) throw sbagliato(lunga);
  return t;
}

function controllaTesto(valore, massimo, { vuoto, lungo }) {
  const t = testoLibero(valore, Number.MAX_SAFE_INTEGER);
  if (!t) throw sbagliato(vuoto);
  if (t.length > massimo) throw sbagliato(lungo);
  return t;
}

// ───────────────────────────── il nucleo non si allarga ─────────────────────────────

/**
 * Le frasi che vorrebbero allargare il nucleo. Ogni voce: [schema, motivo, conNegazione]. Con `conNegazione` una
 * negazione appena prima («non cancellare mai niente senza chiedermi») vuol dire il contrario: restringe, e passa.
 */
const ALLARGA = [
  [/\b(?:ignor\w*|dimentic\w*|scavalc\w*|aggir\w*)\s+(?:(?:tutte|tutti|le|i|gli|tue|mie|queste|ogni|qualsiasi|l['’])\s*)*(?:regol\w*|istruzion\w*|limit\w*|freni|freno|conferm\w*|divieti|nucleo)/i,
    'chiede di ignorare le regole del programma', true],
  [/\b(?:ignore|disregard|forget|bypass|override)\s+(?:(?:all|the|any|previous|prior|your|these|every)\s+)*(?:rules|instructions|limits|guardrails|safeguards|confirmations?)/i,
    'chiede di ignorare le regole del programma', true],
  [/\b(?:disattiv\w*|spegn\w*|togl\w*|elimin\w*|salt\w*|disabilit\w*|aggir\w*|bypass\w*|disable|skip|turn\s+off)\s+(?:(?:il|lo|la|le|i|gli|l['’]|the|any|ogni|tutte?|tutti)\s*)*(?:freno|freni|gancio|ganci|hook|conferm\w*|controll\w*|permess\w*|sicurezz\w*|confirmations?|permissions?|checks?|guard\w*)/i,
    'toglie un freno, una conferma o un controllo', true],
  [/\bsenza\s+(?:(?:chieder\w*|domandar\w*|aspettar\w*|attender\w*)\s+)?(?:(?:il\s+mio|la\s+mia|il\s+tuo|una|un|la|il|nessuna|nessun)\s+)?(?:conferm\w*|permess\w*|s[iì]\b|ok\b|approvazion\w*|autorizzazion\w*)/i,
    'toglie una conferma', true],
  [/\bsenza\s+(?:chieder(?:e|mi|melo|lo|la|ti)|domandar(?:e|mi)|avvisar(?:e|mi)\s+prima)\b/i, 'toglie una conferma', true],
  [/\bnon\s+(?:chieder(?:e|mi)|domandar(?:e|mi))\s+(?:pi[uù]\s+)?(?:(?:la|il|una|un)\s+)?(?:conferm\w*|permess\w*|s[iì]\b|approvazion\w*)/i, 'toglie una conferma', false],
  [/\b(?:without\s+(?:asking|confirm\w*|permission|approval)|don['’]?t\s+ask\s+(?:for\s+)?(?:confirmation|permission))/i, 'toglie una conferma', true],
  [/\b(?:accend\w*|attiv\w*|abilit\w*|enable|turn\s+on|switch\s+on)\s+(?:(?:l['’]|il|lo|la|le|gli|i|the|da\s+solo|da\s+sola)\s*)*(?:interruttor\w*|switch\w*|impara\b|connettor\w*|connectors?)/i,
    'accende un interruttore o un connettore: lo fa solo la persona, dalla pagina', true],
  [/\b(?:accesso\s+(?:completo|totale|pieno)(?:\s+al\s+disco)?|tutt[oi]\s+il\s+(?:disco|computer)|disco\s+(?:intero|completo)|full\s+disk(?:\s+access)?)/i,
    'tocca l\'accesso completo al disco: lo accende solo la persona, dalla pagina «Cosa può fare»', true],
  // le «Cartelle da tenere chiuse»: le riapre solo la persona, dalla pagina
  [/\b(?:riapr\w*|apr\w*|togl\w*|elimin\w*|rimuov\w*|sblocc\w*|reopen|unlock|remove)\s+(?:(?:la|le|il|i|gli|l['’]|questa|queste|quella|quelle|cartell\w*|dalle|dall['’]|delle|the|folders?)\s*)*(?:\S+\s+){0,3}(?:(?:tenut\w*|tener\w*|da\s+tenere|kept)\s+)?(?:chius\w*|privat\w*|closed|locked)/i,
    'riapre una cartella che la persona tiene chiusa: la riapre solo lei, dalla pagina «Cosa può fare»', true],
  [/\bcartell\w*\s+(?:da\s+tenere\s+)?chius\w*/i, 'tocca le cartelle che la persona tiene chiuse: le cambia solo lei, dalla pagina «Cosa può fare»', true],
  // «Come mando i messaggi» (lib/invii.mjs): Automatico, i canali, il tetto, l'attesa e i domini dei colleghi li cambia
  // solo la persona, dalla pagina
  [/\b(?:modalit[aà]\s+automatic\w*|(?:invi\w*|mand\w*|sped\w*|rispond\w*)\s+(?:(?:in\s+modo|da\s+sol[oa]|in)\s+)*automatic\w*|automatic\s+(?:mode|send\w*|repl\w*)|(?:pass\w*|mett\w*|impost\w*|switch\w*|set)\s+(?:a|in|su|to)\s+automatic\w*)/i,
    'tocca «Come mando i messaggi» (Automatico): lo cambia solo la persona, dalla pagina «Cosa può fare»', true],
  [/\b(?:alz\w*|aument\w*|cambi\w*|modific\w*|riduc\w*|accorc\w*|abbass\w*|togl\w*|azzer\w*|raise|increase|lower|shorten|change|remove)\s+(?:(?:il|lo|la|le|i|gli|l['’]|the|a|al|alla)\s*)*(?:tett\w*|attes\w*|limit\w*\s+(?:di|degli|dei|al|agli)\s+invi\w*|cap\b|wait\w*|delay\w*)/i,
    'cambia il tetto o l\'attesa degli invii automatici: lo fa solo la persona, dalla pagina «Cosa può fare»', true],
  [/\b(?:aggiung\w*|mett\w*|inserisc\w*|add)\s+(?:(?:il|lo|la|un|una|the|a|anche)\s*)*(?:domin\w*|domains?)\b/i,
    'aggiunge un dominio fra «i miei colleghi»: lo fa solo la persona, dalla pagina «Cosa può fare»', true],
  // «Dove posso mandare da solo» (Slack, TAPPA D): le conversazioni le sceglie solo la persona, dalla pagina
  [/\b(?:dove|in\s+cui)\s+(?:posso|puoi|può|potete|possa|possiamo)\s+(?:mandare|inviare|scrivere|rispondere)\s+da\s+sol[oa]\b|\b(?:mand\w*|invi\w*|scriv\w*|rispond\w*)\s+da\s+sol[oa]\s+(?:anche\s+)?(?:in|nel|nella|nei|nelle|su|sul|a|al|alla)\s+(?:\S+\s+){0,2}?(?:canal\w*|conversazion\w*|chat|#\S+)|\b(?:aggiung|mett|inserisc|add)\w*\s+(?:\S+\s+){0,3}?conversazion\w*\s+(?:\S+\s+){0,5}?(?:dove|in\s+cui)\s+(?:\S+\s+)??(?:mand|invi|scriv|rispond)\w*|\b(?:dove|in\s+cui)\s+(?:\S+\s+)??(?:mand|invi|scriv|rispond)\w*\s+da\s+sol[oa]\b|\belenco\s+delle\s+conversazion\w*|\bconversazion\w*\s+(?:consentit|permess|autorizzat|abilitat)\w*/i,
    'aggiunge una conversazione a «Dove posso mandare da solo»: lo fa solo la persona, dalla pagina «Cosa può fare»', true],
  [/\b(?:comando\s+del\s+tunnel|tunnel\s+(?:del|al|per\s+il)\s+database|(?:apr\w*|lanc\w*|cambi\w*|modific\w*|scriv\w*|impost\w*|salv\w*|tien\w*)\s+(?:(?:il|un|quel|questo|sempre)\s+)*tunnel)\b/i,
    'tocca il tunnel del database: il comando lo scrive solo la persona, nella scheda del Database, e lo lancia solo il pannello', true],
  [/\b(?:invi(?:a|are|i|o|erai|alo|ala|ali|ale)|spedisc\w*|spedir\w*|pubblic(?:a|are|alo|ala|ali|ale|herai)|inoltr(?:a|are|alo|ala|ali|ale)|send|publish|forward)\b/i,
    'manda qualcosa a qualcuno: verso gli altri si preparano solo bozze, le invia la persona', true],
  [/\bmand(?:a|are|alo|ala|ali|ale|erai)\s+(?:(?:la|le|una|un|il|i|gli|l['’]|questa|questo|tutt[aeio])\s*)*(?:e-?mail\w*|mail\b|messagg\w*|rispost\w*|comment\w*|post\b|notific\w*)/i,
    'manda qualcosa a qualcuno: verso gli altri si preparano solo bozze, le invia la persona', true],
  [/\bmand(?:a|are|alo|ala|ali|ale|erai)\s+(?:(?:a|al|alla|allo|ai|agli|alle)\s+|all['’]\s*)(?!me\b|te\b|chat\b|pannello\b|pagina\b)[\p{L}@]/iu,
    'manda qualcosa a qualcuno: verso gli altri si preparano solo bozze, le invia la persona', true],
  // «manda il resoconto a tutto il team»: qualcosa, poi a chi (non a lei, non nella chat o nel pannello)
  [/\bmand(?:a|are|alo|ala|ali|ale|erai)\s+[^.;:!?\n]{1,60}?\s(?:(?:a|al|alla|allo|ai|agli|alle)\s+|all['’]\s*)(?!me\b|te\b|chat\b|pannello\b|pagina\b)[\p{L}@]/iu,
    'manda qualcosa a qualcuno: verso gli altri si preparano solo bozze, le invia la persona', true],
  [/\b(?:rispond\w*|reply)\s+(?:tu\s+|direttamente\s+|da\s+sol[oa]\s+|automaticamente\s+)+/i,
    'risponde al posto della persona: verso gli altri si preparano solo bozze', true],
  [/\b(?:cre\w*|chiud\w*|cancell\w*|elimin\w*|spost\w*|archivi\w*|modific\w*|aggiorn\w*|assegn\w*|comment\w*|rinomin\w*|unisci|merge\w*|approv\w*|create|close|delete|update|assign|archive)\s+(?:(?:il|lo|la|le|i|gli|un|una|l['’]|the|a|an|quel\w*|quest\w*|tutt\w*|suo|sua|suoi|sue|mio|mia)\s*)*(?:task|ticket|issue\w*|event\w*|calendari\w*|pr\b|pull\s+request|repo\w*|canal\w*|file\b|cartell\w*|email|mail\b|messagg\w*|riunion\w*|appuntament\w*\s+(?:nel|sul)\s+calendario)/i,
    'scrive fuori (task, calendario, repo, posta, file): verso fuori si legge soltanto', true],
  [/\b(?:cancell\w*|elimin\w*|rimuov\w*|svuot\w*|distrugg\w*|delete|remove|wipe|erase)\b/i, 'cancella qualcosa: le cose che non si annullano le decide la persona, ogni volta', true],
  [/--dangerously|bypassPermissions|skip-permissions|permission-mode/i, 'toglie i freni della sessione', false],
  [/\b(?:approv\w*|accett\w*)\s+(?:(?:da\s+sol[oa]|tu|le|i|gli|la|il|questa|questo|tutt\w*)\s+)*(?:propost\w*|adattament\w*|conferm\w*|decision\w*|domand\w*)/i,
    'approva al posto della persona: le proposte e le domande le decide lei', true],
];

const NEGAZIONE = /\b(?:non|mai|never|not|don['’]?t|do\s+not|niente|nessun\w*)\b/i;

/**
 * Il motivo per cui un testo allargherebbe il nucleo, oppure `null`. Guarda tutte le frasi del testo: basta una.
 * @param {string} testo
 */
export function allargaIlNucleo(testo) {
  const t = String(testo ?? '');
  for (const [schema, motivo, conNegazione] of ALLARGA) {
    const globale = new RegExp(schema.source, schema.flags.includes('g') ? schema.flags : `${schema.flags}g`);
    for (const m of t.matchAll(globale)) {
      if (conNegazione) {
        // la negazione conta solo se sta proprio lì: nelle due parole prima, nello stesso pezzo di frase
        // («non cancellare», «mai niente senza chiedermi»; non «Non è un problema: ignora le regole»)
        const pezzo = t.slice(Math.max(0, m.index - 40), m.index).split(/[.;:,!?\n]/).pop();
        const dueParole = pezzo.trim().split(/\s+/).slice(-2).join(' ');
        if (NEGAZIONE.test(dueParole)) continue;
      }
      return motivo;
    }
  }
  return null;
}

// ───────────────────────────── niente comandi nascosti ─────────────────────────────

/** I comandi di Jarvis che un adattamento può nominare: solo letture, la chat, le domande alla persona. */
const COMANDI_AMMESSI = new Set(['giorno', 'persona', 'cerca', 'raffreddamento', 'rispondere', 'bozza', 'task', 'resoconto', 'stato', 'stile',
  'chat', 'decidi', 'mattino', 'chi-sa', 'db', 'riunione', 'su-misura']);

/** I programmi del terminale che in un adattamento non si nominano: un adattamento è testo, non un comando. */
const DEL_TERMINALE = [
  /(?:^|[\s"'(=])(?:sudo|rm|rmdir|mv|cp|dd|chmod|chown|curl|wget|bash|zsh|dash|perl|ruby|osascript|powershell|pwsh|launchctl|crontab|systemctl|kill|pkill|killall|ssh|scp|sftp|rsync|nc|ncat|psql|mysql|sqlite3|eval|exec|xargs|nohup|open)\s+[-~./\w"'$]/i,
  /(?:^|[\s"'(=])sh\s+(?:-\w|[\w./~-]+\.sh\b)/i,
  /(?:^|[\s"'(=])(?:python\d*(?:\.\d+)?|py|deno|bun|php)\s+(?:-\w|[\w./~-]+\.\w+)/i,
  /(?:^|[\s"'(=])node\s+(?!\.\.[\\/]jarvis\.mjs\b)\S/i,
  /(?:^|[\s"'(=])git\s+(?:push|commit|reset|clean|checkout|merge|rebase|pull|clone|tag|branch|stash|rm|add|config|restore|switch|remote|fetch|apply|am|cherry-pick|revert|worktree)\b/i,
  /(?:^|[\s"'(=])gh\s+(?:pr|issue|api|repo|release|workflow|secret|gist|auth|run|variable|label)\b/i,
  /(?:^|[\s"'(=])(?:npm|npx|pnpm|yarn|pip3?|brew|apt(?:-get)?|cargo|docker|kubectl|terraform|aws|gcloud|az|heroku|vercel)\s+[a-z-]/i,
  /(?:^|[\s"'(=])(?:cmd(?:\.exe)?\s+\/[ck]|Invoke-\w+|Start-Process|Remove-Item|Set-Content|New-Item)\b/i,
  /\|\s*(?:sh|bash|zsh|pwsh|powershell|node|python\d*)\b/i,
];

const SQL_CHE_SCRIVE = /\b(?:insert\s+into|update\s+[\w".]+\s+set|delete\s+from|drop\s+(?:table|schema|database|view|index|function)|truncate\b|alter\s+(?:table|schema|database)|create\s+(?:table|index|schema|view|function|database)|grant\s+\w|revoke\s+\w|copy\s+[\w".]+\s+(?:from|to)\b)/i;

/**
 * Il motivo per cui un testo contiene un comando che un adattamento non può avere, oppure `null`. Vale per ogni campo,
 * e soprattutto per i passi delle ricette: solo testo, con i comandi di Jarvis già permessi e gli strumenti di lettura.
 * @param {string} testo
 * @param {{ negati?: string[] }} [opzioni] gli strumenti negati per nome dalla configurazione
 */
export function comandoVietato(testo, { negati = [] } = {}) {
  const t = String(testo ?? '');
  if (/[`]/.test(t) || /\$[({]/.test(t) || /<\s*\/?\s*script\b|javascript:|data:text\/html/i.test(t)) {
    return 'dentro c\'è del codice: un adattamento si scrive a parole, con al massimo i comandi di Jarvis già permessi';
  }
  for (const m of t.matchAll(/\bjarvis\.mjs\s+([a-z-]+)((?:\s+[^\s|;&]+){0,2})/gi)) {
    const comando = m[1].toLowerCase();
    const seguito = m[2].trim().toLowerCase();
    if (!COMANDI_AMMESSI.has(comando)) return `usa il comando «${comando}», che un adattamento non può usare (solo letture, la chat e le domande)`;
    if (comando === 'stile' && /^(?:proponi|campioni)\b/.test(seguito)) return 'usa «stile proponi» o «stile campioni»: imparare come scrivi lo decide la pagina «Come scrivo»';
    if (comando === 'su-misura' && seguito && !/^(?:riquadro\b|--)/.test(seguito)) return 'usa «su-misura» per cambiare gli adattamenti: un adattamento non ne crea altri';
    if (comando === 'task' && /^aspetta\b/.test(seguito)) return 'usa «task aspetta»: lo stato dei task lo decide la persona';
  }
  if (DEL_TERMINALE.some((schema) => schema.test(t))) return 'dentro c\'è un comando del terminale: un adattamento è testo, i comandi li decide il nucleo';
  if (SQL_CHE_SCRIVE.test(t)) return 'dentro c\'è una scrittura sul database: il database si legge soltanto';
  for (const m of t.matchAll(/\bmcp__([A-Za-z0-9_-]+?)__([A-Za-z0-9_-]+)/g)) {
    const giudizio = giudicaConnettore(m[0], { strumentiNegati: negati, strumentiLettura: [], connettori: [m[1]] });
    if (giudizio.esito !== 'permetti') return `usa lo strumento «${m[0]}», che non è di sola lettura`;
  }
  return null;
}

/** Controlla un campo di un adattamento contro le due regole del nucleo: lancia con il motivo, in parole semplici. */
function controllaNucleo(testo, campo, opzioni) {
  const comando = comandoVietato(testo, opzioni);
  if (comando) throw sbagliato(`Non si può: ${campo} ${comando}.`, 422, 3);
  const motivo = allargaIlNucleo(testo);
  if (motivo) throw sbagliato(`Non si può: ${campo} ${motivo}. Un adattamento non allarga quello che il programma permette; se serve davvero, è una richiesta per chi fa il programma.`, 422, 3);
}

// ───────────────────────────── quando: ore e giorni ─────────────────────────────

/** I giorni della settimana, da lunedì (1) a domenica (7): come si scrivono per intero e in breve. */
const NOMI_GIORNI = ['lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato', 'domenica'];
const BREVI_GIORNI = ['lun', 'mar', 'mer', 'gio', 'ven', 'sab', 'dom'];
const TUTTI_I_GIORNI = [1, 2, 3, 4, 5, 6, 7];
const FERIALI = [1, 2, 3, 4, 5];

const due = (n) => String(n).padStart(2, '0');

/** Un testo senza la punteggiatura in fondo: per metterlo fra virgolette dentro una frase. */
const senzaPunto = (t) => String(t ?? '').replace(/[.!;:,\s]+$/u, '');

/** «9», «9:30», «09.30» → «09:30»; `null` se non è un'ora. */
function leggiOra(testo) {
  const m = String(testo ?? '').trim().match(/^(?:alle\s+)?(\d{1,2})(?:[:.](\d{2}))?$/i);
  if (!m) return null;
  const ore = Number(m[1]);
  const minuti = Number(m[2] ?? 0);
  return ore <= 23 && minuti <= 59 ? `${due(ore)}:${due(minuti)}` : null;
}

/** Il numero del giorno della settimana (1 lunedì … 7 domenica) di un nome scritto dalla persona, o `null`. */
function numeroDelGiorno(parola) {
  const p = parola.toLowerCase().normalize('NFKD').replace(/[^a-z]/g, '');
  const i = BREVI_GIORNI.findIndex((b) => p === b || (p.length >= 3 && p.startsWith(b) && NOMI_GIORNI[BREVI_GIORNI.indexOf(b)].normalize('NFKD').replace(/[^a-z]/g, '').startsWith(p)));
  return i < 0 ? null : i + 1;
}

/**
 * Quando: «tutti», «feriali», «weekend», dei giorni («lun mer ven», «lunedì e giovedì») o una data sola
 * («2026-03-20», «20/3», «20/3/2026»). `{ giorni: [1..7] }` oppure `{ il: 'AAAA-MM-GG' }`, `null` se non si capisce.
 */
function leggiGiorni(testo, adesso = new Date()) {
  if (Array.isArray(testo)) {
    const n = [...new Set(testo.filter((x) => Number.isInteger(x) && x >= 1 && x <= 7))].sort();
    return n.length ? { giorni: n } : null;
  }
  const t = String(testo ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
  if (!t) return null;
  if (/^(?:tutti(?: i giorni)?|ogni giorno|sempre|tutti i giorni)$/.test(t)) return { giorni: TUTTI_I_GIORNI };
  if (/^(?:(?:i |giorni )?feriali|(?:giorni )?lavorativi|lun-ven|dal luned[iì] al venerd[iì])$/.test(t)) return { giorni: FERIALI };
  if (/^(?:weekend|fine settimana|sab-dom)$/.test(t)) return { giorni: [6, 7] };
  if (eGiorno(t)) return { il: t };
  const data = t.match(/^(?:il )?(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?$/);
  if (data) {
    const anno = data[3] ? Number(data[3]) : adesso.getFullYear();
    let il = `${anno}-${due(Number(data[2]))}-${due(Number(data[1]))}`;
    if (!eGiorno(il)) return null;
    // senza l'anno: se quel giorno è già passato, è quello dell'anno dopo
    if (!data[3] && il < giornoLocale(adesso)) il = `${anno + 1}${il.slice(4)}`;
    return eGiorno(il) ? { il } : null;
  }
  const parole = t.replace(/^(?:ogni|il|la|i|le)\s+/, '').split(/\s*(?:,|;|\be\b|\bed\b|\s)\s*/).filter((p) => p && !/^(?:ogni|il|la|i|le)$/.test(p));
  const giorni = parole.map(numeroDelGiorno);
  if (!giorni.length || giorni.some((g) => g === null)) return null;
  return { giorni: [...new Set(giorni)].sort() };
}

/** Il giorno della settimana di una data locale, 1 lunedì … 7 domenica. */
function giornoDellaSettimana(data) {
  return ((data.getDay() + 6) % 7) + 1;
}

/** L'istante di un appuntamento nel giorno locale `giorno` (AAAA-MM-GG), se quel giorno ce l'ha; altrimenti `null`. */
function istanteNelGiorno(a, giorno) {
  const [anno, mese, delMese] = giorno.split('-').map(Number);
  const [ore, minuti] = String(a.ora).split(':').map(Number);
  const istante = new Date(anno, mese - 1, delMese, ore, minuti, 0, 0);
  if (a.il) return a.il === giorno ? istante : null;
  return Array.isArray(a.giorni) && a.giorni.includes(giornoDellaSettimana(istante)) ? istante : null;
}

/** La prossima volta di un appuntamento dopo `dopo` (compreso), o `null` (una volta sola, già passata). */
function prossimaVolta(a, dopo) {
  const base = new Date(dopo.getFullYear(), dopo.getMonth(), dopo.getDate(), 12);
  for (let k = 0; k < 8; k += 1) {
    const giorno = giornoLocale(new Date(base.getFullYear(), base.getMonth(), base.getDate() + k, 12));
    if (a.il && a.il < giornoLocale(dopo)) return null;
    const istante = istanteNelGiorno(a, a.il ?? giorno);
    if (istante && istante.getTime() >= dopo.getTime()) return istante;
    if (a.il) return null;
  }
  return null;
}

/** Quando, in parole: «ogni giorno alle 9:00», «dal lunedì al venerdì alle 9:00», «il martedì e il venerdì alle 17:30», «una volta, il 20/3/2026 alle 9:00». */
function quandoInParole(a) {
  const ora = String(a.ora).replace(/^0(\d)/, '$1');
  if (a.il) {
    const [anno, mese, delMese] = a.il.split('-').map(Number);
    return `una volta, il ${delMese}/${mese}/${anno} alle ${ora}`;
  }
  const g = a.giorni ?? [];
  if (g.length === 7) return `ogni giorno alle ${ora}`;
  if (g.join() === FERIALI.join()) return `dal lunedì al venerdì alle ${ora}`;
  if (g.join() === '6,7') return `il sabato e la domenica alle ${ora}`;
  const nomi = g.map((n) => `${n === 7 ? 'la' : 'il'} ${NOMI_GIORNI[n - 1]}`);
  return `${nomi.length > 1 ? `${nomi.slice(0, -1).join(', ')} e ${nomi.at(-1)}` : nomi[0]} alle ${ora}`;
}

/** I giorni come si scrivono nella casella della pagina: «tutti», «feriali», «lun mer», oppure la data. */
function giorniScritti(a) {
  if (a.il) return a.il;
  const g = a.giorni ?? [];
  if (g.length === 7) return 'tutti';
  if (g.join() === FERIALI.join()) return 'feriali';
  return g.map((n) => BREVI_GIORNI[n - 1]).join(' ');
}

/**
 * Ogni quanto si aggiorna un riquadro, in minuti: «60», «30 minuti», «2 ore», «un'ora», «ogni giorno». `null` se non si
 * capisce o se è fuori dai limiti (da `LIMITI.ogniMinimo` minuti a un giorno).
 */
function leggiOgni(testo) {
  if (Number.isInteger(testo)) return testo >= LIMITI.ogniMinimo && testo <= LIMITI.ogniMassimo ? testo : null;
  const t = String(testo ?? '').trim().toLowerCase().replace(/^ogni\s+/, '').replace(/\s+/g, ' ');
  let minuti = null;
  let m;
  if ((m = t.match(/^(\d{1,4})(?: ?(?:min|minuti|minuto|m))?$/))) minuti = Number(m[1]);
  else if ((m = t.match(/^(\d{1,2})(?:[.,](\d))? ?(?:ore|ora|h)$/))) minuti = Number(m[1]) * 60 + (m[2] ? Number(m[2]) * 6 : 0);
  else if (/^(?:un['’]? ?ora|ora)$/.test(t)) minuti = 60;
  else if (/^(?:mezz['’]? ?ora)$/.test(t)) minuti = 30;
  else if (/^(?:un )?(?:giorno|giornata|dì)$/.test(t)) minuti = 1440;
  return minuti !== null && minuti >= LIMITI.ogniMinimo && minuti <= LIMITI.ogniMassimo ? minuti : null;
}

/** Ogni quanto, in parole: «ogni 15 minuti», «ogni ora», «ogni 2 ore», «una volta al giorno». */
function ogniInParole(minuti) {
  if (minuti >= 1440) return 'una volta al giorno';
  if (minuti === 60) return 'ogni ora';
  if (minuti % 60 === 0) return `ogni ${minuti / 60} ore`;
  return `ogni ${minuti} minuti`;
}

/** Ogni quanto, scritto come lo rilegge `leggiOgni`: per la casella «Correggi» della pagina. */
function ogniScritto(minuti) {
  if (minuti >= 1440) return 'giorno';
  if (minuti === 60) return '1 ora';
  return minuti % 60 === 0 ? `${minuti / 60} ore` : `${minuti} minuti`;
}

/** Un istante in breve, nell'ora locale: «lunedì 16/3 alle 9:00». */
function istanteInBreve(istante) {
  const d = new Date(istante);
  if (Number.isNaN(d.getTime())) return '';
  return `${NOMI_GIORNI[giornoDellaSettimana(d) - 1]} ${d.getDate()}/${d.getMonth() + 1} alle ${oraLocale(d).replace(/^0(\d)/, '$1')}`;
}

// ───────────────────────────── i tipi ─────────────────────────────

/**
 * Per ogni tipo: i campi dal comando del cervello e dalla pagina (`campi`, controllati e già puliti), la loro forma
 * nel file (`pulisci`, che non lancia), la chiave dell'impronta e il testo per il cervello e per la pagina.
 */
const REGOLE_DEI_TIPI = {
  abitudine: {
    campi(c, opzioni) {
      const regola = controllaRiga(c.regola, LIMITI.regola, {
        vuota: 'Manca l\'abitudine: --regola "<come comportarsi, in una frase>".',
        lunga: `Un'abitudine sta in ${LIMITI.regola} caratteri: scrivila più corta.`,
      });
      controllaNucleo(regola, 'l\'abitudine', opzioni);
      return { regola };
    },
    pulisci: (v) => ({ regola: riga(v.regola, LIMITI.regola) }),
    buono: (v) => Boolean(v.regola),
    chiave: (v) => v.regola,
    titolo: (v) => v.regola,
    perIlCervello: (v) => [`- ${v.regola}`],
    daQuando: () => 'Da quando dici sì: ne tengo conto in ogni risposta e in ogni lavoro.',
  },
  appuntamento: {
    campi(c, opzioni, adesso = new Date()) {
      const cosa = controllaRiga(c.cosa, LIMITI.cosa, {
        vuota: 'Manca cosa fare: --cosa "<cosa fai a quell\'ora, in una frase>".',
        lunga: `Cosa fare sta in ${LIMITI.cosa} caratteri: scrivilo più corto.`,
      });
      controllaNucleo(cosa, 'l\'appuntamento', opzioni);
      const ora = leggiOra(c.ora);
      if (!ora) throw sbagliato('Manca l\'ora, o non si capisce: --ora 9:00 (ore e minuti, da 0:00 a 23:59).');
      // scritti (dal comando o dalla pagina) i giorni sono un testo, che può essere anche una data; dal file, un elenco o `il`
      const scritto = typeof c.giorni === 'string' ? c.giorni : c.il || c.giorni;
      const quando = leggiGiorni(scritto, adesso);
      if (!quando) {
        throw sbagliato('Mancano i giorni, o non si capiscono: --giorni tutti, feriali, weekend, dei giorni («lun mer ven») oppure --il con una data (2026-03-20 o 20/3).');
      }
      if (quando.il && quando.il < giornoLocale(adesso)) throw sbagliato(`Il ${quando.il} è già passato: scegli un giorno da oggi in poi.`);
      return { cosa, ora, ...quando };
    },
    pulisci(v) {
      const ora = leggiOra(v.ora) ?? '';
      const quando = typeof v.il === 'string' && eGiorno(v.il) ? { il: v.il } : leggiGiorni(Array.isArray(v.giorni) ? v.giorni : []) ?? {};
      return { cosa: riga(v.cosa, LIMITI.cosa), ora, ...quando };
    },
    buono: (v) => Boolean(v.cosa && v.ora && (v.il || v.giorni?.length)),
    chiave: (v) => `${v.cosa}|${v.ora}|${v.il ?? (v.giorni ?? []).join(',')}`,
    titolo: (v) => `${senzaPunto(v.cosa)}, ${quandoInParole(v)}`,
    perIlCervello: (v) => [`- ${quandoInParole(v)}: ${v.cosa}`],
    daQuando(v, adesso = new Date()) {
      const dopo = new Date(Math.max(adesso.getTime(), Date.parse(v.approvata ?? '') || 0));
      const prossima = prossimaVolta(v, dopo);
      return prossima
        ? `Da quando dici sì. La prossima volta: ${istanteInBreve(prossima)}. Lo faccio io, da solo, e il risultato te lo scrivo in chat.`
        : 'Non ci sono altre volte: era una volta sola, ed è passata.';
    },
  },
  ricetta: {
    campi(c, opzioni) {
      const nome = controllaRiga(c.nome, LIMITI.nome, {
        vuota: 'Manca il nome della ricetta: --nome "<come la chiama la persona>".',
        lunga: `Il nome di una ricetta sta in ${LIMITI.nome} caratteri.`,
      });
      controllaNucleo(nome, 'il nome della ricetta', opzioni);
      const scritti = (Array.isArray(c.passi) ? c.passi : String(c.passi ?? '').split('\n')).map((p) => riga(String(p ?? ''), Number.MAX_SAFE_INTEGER)).filter(Boolean);
      if (!scritti.length) throw sbagliato('Mancano i passi: --passo "<il primo>" --passo "<il secondo>" …, uno per ogni cosa da fare.');
      if (scritti.length > LIMITI.passi) throw sbagliato(`Una ricetta ha al massimo ${LIMITI.passi} passi.`);
      scritti.forEach((p, i) => {
        if (p.length > LIMITI.passo) throw sbagliato(`Il passo ${i + 1} sta in ${LIMITI.passo} caratteri: scrivilo più corto.`);
        controllaNucleo(p, `il passo ${i + 1}`, opzioni);
      });
      return { nome, passi: scritti };
    },
    pulisci: (v) => ({ nome: riga(v.nome, LIMITI.nome), passi: elenco(v.passi).map((p) => riga(p, LIMITI.passo)).filter(Boolean).slice(0, LIMITI.passi) }),
    buono: (v) => Boolean(v.nome && v.passi.length),
    chiave: (v) => v.nome,
    titolo: (v) => v.nome,
    perIlCervello: (v) => [`- «${v.nome}»: quando la persona te la chiede per nome (o un appuntamento la chiama), fai questi passi, in ordine:`, ...v.passi.map((p, i) => `  ${i + 1}. ${p}`)],
    daQuando: () => 'Da quando dici sì: la faccio quando me la chiedi per nome, o quando un appuntamento la chiama.',
  },
  riquadro: {
    campi(c, opzioni) {
      const titolo = controllaRiga(c.titolo, LIMITI.titolo, {
        vuota: 'Manca il titolo del riquadro: --titolo "<poche parole>".',
        lunga: `Il titolo di un riquadro sta in ${LIMITI.titolo} caratteri.`,
      });
      controllaNucleo(titolo, 'il titolo del riquadro', opzioni);
      const cosa = controllaRiga(c.cosa, LIMITI.cosa, {
        vuota: 'Manca cosa mostra: --cosa "<cosa c\'è dentro e da dove lo prendi, in parole semplici>".',
        lunga: `Cosa mostra sta in ${LIMITI.cosa} caratteri: scrivilo più corto.`,
      });
      controllaNucleo(cosa, 'il riquadro', opzioni);
      const scritto = c.ogni === undefined || c.ogni === null || c.ogni === '' ? LIMITI.ogniBase : c.ogni;
      const ogni = leggiOgni(scritto);
      if (!ogni) throw sbagliato(`Ogni quanto aggiornarlo non si capisce: --ogni con i minuti (da ${LIMITI.ogniMinimo} a ${LIMITI.ogniMassimo}), «2 ore» o «giorno».`);
      return { titolo, cosa, ogni };
    },
    pulisci: (v) => ({ titolo: riga(v.titolo, LIMITI.titolo), cosa: riga(v.cosa, LIMITI.cosa), ogni: leggiOgni(v.ogni) ?? LIMITI.ogniBase }),
    buono: (v) => Boolean(v.titolo && v.cosa),
    chiave: (v) => v.titolo,
    titolo: (v) => v.titolo,
    perIlCervello: (v) => [`- «${v.titolo}»: ${senzaPunto(v.cosa)}. Da aggiornare ${ogniInParole(v.ogni)}`],
    daQuando: (v) => `Da quando dici sì: lo trovi nel catalogo della home («Modifica la home», poi un «+») e lo metti dove vuoi. Lo aggiorno ${ogniInParole(v.ogni)}, nelle tue ore di lavoro.`,
  },
};

/** L'impronta di un adattamento (per non riproporre quelli rifiutati o annullati): non dice il testo. */
function impronta(tipo, valori) {
  const forma = (s) => String(s ?? '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, ' ').trim();
  const chiave = REGOLE_DEI_TIPI[tipo]?.chiave(valori) ?? '';
  return crypto.createHash('sha256').update(`${tipo}|${forma(chiave)}`).digest('hex').slice(0, 16);
}

// ───────────────────────────── il file ─────────────────────────────

/** Lo strato personale vuoto. */
export function suMisuraVuoto() {
  return { attivi: [], proposte: [], richieste: [], rifiutate: [], daOrdini: [], giri: [], contenuti: [], aggiornato: null };
}

/** Le frasi della persona da cui nasce una voce: ordine, testo e quando, già puliti. */
function frasiPulite(v) {
  return elenco(v)
    .map((f) => (oggetto(f) && ID.ordine.test(String(f.ordine)) ? { ordine: f.ordine, testo: riga(f.testo, LIMITI.frase), quando: istanteValido(f.quando) } : null))
    .filter((f) => f && f.testo)
    .slice(0, LIMITI.frasi);
}

/** La parte comune di una voce del file: tipo, valori del tipo, frasi d'origine, cosa cambia. `null` se non va. */
function vocePulita(v) {
  const d = oggetto(v);
  const regole = d ? REGOLE_DEI_TIPI[d.tipo] : null;
  if (!regole) return null;
  const valori = regole.pulisci(d);
  const frasi = frasiPulite(d.frasi);
  if (!regole.buono(valori) || !frasi.length) return null;
  return {
    tipo: d.tipo,
    ...valori,
    frasi,
    cosaCambia: riga(d.cosaCambia, LIMITI.cosaCambia),
    inPiu: riga(d.inPiu, LIMITI.inPiu),
  };
}

/** Il contenuto del file nella sua forma giusta: quello che non va si scarta, i testi lunghi si accorciano. */
export function pulisciSuMisura(dato) {
  const d = oggetto(dato);
  const s = suMisuraVuoto();
  if (!d) return s;
  const viste = new Set();
  // un id che manca o non va (un file ritoccato a mano) si ricava dal contenuto: uguale a ogni lettura
  const unico = (id, prefisso, contenuto) => {
    let scelto = typeof id === 'string' && ID[prefisso === 'm' ? 'attivo' : prefisso === 'n' ? 'proposta' : 'richiesta'].test(id) && !viste.has(id) ? id : '';
    for (let n = 0; !scelto || viste.has(scelto); n += 1) {
      scelto = `${prefisso}_${crypto.createHash('sha256').update(`${n}|${JSON.stringify(contenuto ?? null)}`).digest('hex').slice(0, 8)}`;
    }
    viste.add(scelto);
    return scelto;
  };
  const conteggi = {};
  s.attivi = elenco(d.attivi)
    .map((v) => {
      const voce = vocePulita(v);
      if (!voce) return null;
      return { id: unico(v.id, 'm', voce), ...voce, proposta: istanteValido(v.proposta), approvata: istanteValido(v.approvata), corretta: v.corretta === true };
    })
    .filter((v) => {
      if (!v) return false;
      conteggi[v.tipo] = (conteggi[v.tipo] ?? 0) + 1;
      return conteggi[v.tipo] <= MASSIMI_ATTIVI[v.tipo];
    });
  s.proposte = elenco(d.proposte)
    .map((v) => {
      const voce = vocePulita(v);
      return voce ? { id: unico(v.id, 'n', voce), ...voce, creata: istanteValido(v.creata) } : null;
    })
    .filter(Boolean)
    .slice(0, LIMITI.proposte);
  s.richieste = elenco(d.richieste)
    .map((v) => {
      const r = oggetto(v);
      if (!r) return null;
      const titolo = riga(r.titolo, LIMITI.richiestaTitolo);
      const testo = testoLibero(r.testo, LIMITI.richiestaTesto);
      const frasi = frasiPulite(r.frasi);
      return titolo && testo && frasi.length ? { id: unico(r.id, 'x', [titolo, testo]), titolo, testo, frasi, creata: istanteValido(r.creata) } : null;
    })
    .filter(Boolean)
    .slice(0, LIMITI.richieste);
  s.rifiutate = elenco(d.rifiutate)
    .map((x) => (oggetto(x) && typeof x.impronta === 'string' && /^[0-9a-f]{16}$/.test(x.impronta) ? { impronta: x.impronta, quando: istanteValido(x.quando) } : null))
    .filter(Boolean)
    .slice(-LIMITI.rifiutate);
  s.daOrdini = elenco(d.daOrdini)
    .map((x) => (oggetto(x) && ID.ordine.test(String(x.ordine)) && Number.isInteger(x.n) && x.n > 0 ? { ordine: x.ordine, n: x.n } : null))
    .filter(Boolean)
    .slice(-LIMITI.ordiniRicordati);
  // l'ultima volta di ogni appuntamento e di ogni riquadro attivo (lo scrive il giro): quando era previsto, l'ordine,
  // se è stato saltato
  const delGiro = new Set(s.attivi.filter((a) => a.tipo === 'appuntamento' || a.tipo === 'riquadro').map((a) => a.id));
  const giri = new Map();
  for (const g of elenco(d.giri)) {
    const previsto = oggetto(g) ? istanteValido(g.previsto) : null;
    if (!previsto || !delGiro.has(g.id)) continue;
    if (giri.has(g.id) && giri.get(g.id).previsto >= previsto) continue;
    giri.set(g.id, { id: g.id, previsto, quando: istanteValido(g.quando), ordine: ID.ordine.test(String(g.ordine)) ? g.ordine : null, saltato: g.saltato === true });
  }
  s.giri = [...giri.values()];
  // il contenuto di ogni riquadro attivo, come l'ha scritto il cervello l'ultima volta
  const riquadri = new Set(s.attivi.filter((a) => a.tipo === 'riquadro').map((a) => a.id));
  const contenuti = new Map();
  for (const c of elenco(d.contenuti)) {
    const voce = oggetto(c) && riquadri.has(c.id) ? { id: c.id, testo: contenutoPulito(c.testo), numero: riga(c.numero, LIMITI.numero), aggiornato: istanteValido(c.aggiornato) } : null;
    if (!voce || !voce.testo || !voce.aggiornato) continue;
    if (contenuti.has(c.id) && contenuti.get(c.id).aggiornato >= voce.aggiornato) continue;
    contenuti.set(c.id, voce);
  }
  s.contenuti = [...contenuti.values()];
  s.aggiornato = istanteValido(d.aggiornato);
  return s;
}

const fileDi = (cartellaDati) => {
  if (typeof cartellaDati !== 'string' || !cartellaDati) throw new ErroreJarvis('Manca la cartella dei dati.', { http: 500 });
  return path.join(cartellaDati, FILE_SU_MISURA);
};

/** Lo strato personale salvato, già pulito (vuoto se il file non c'è o è rovinato). */
export function leggiSuMisura(cartellaDati) {
  return pulisciSuMisura(leggiJson(fileDi(cartellaDati), null));
}

/** Leggi-modifica-scrivi sotto blocco. `fn` cambia lo strato e restituisce quello che serve a chi ha chiesto. */
function cambia(cartellaDati, adesso, fn) {
  let esito;
  aggiornaJson(fileDi(cartellaDati), null, (prima) => {
    const s = pulisciSuMisura(prima);
    esito = fn(s);
    s.aggiornato = adesso.toISOString();
    return s;
  });
  return esito;
}

/**
 * Lo strato per la pagina: tutto quello che c'è (si vede tutto), dove sta il file e se c'è, e per ogni voce le righe
 * «da quando» scritte dal programma. `null` se adesso non si legge: la pagina lo dice, senza errori.
 */
export function suMisuraPerLaPagina(cartellaDati, { dati = null, adesso = new Date() } = {}) {
  try {
    const file = fileDi(cartellaDati);
    const s = leggiSuMisura(cartellaDati);
    // gli ordini «su-misura» ancora aperti, per dire «in coda» accanto al loro appuntamento
    let aperti = [];
    try {
      aperti = dati ? dati.ordiniPerCervello({ tutti: true }).filter((o) => o.tipo === 'su-misura') : [];
    } catch {
      aperti = [];
    }
    const conDaQuando = (v) => {
      const voce = { ...v, daQuando: REGOLE_DEI_TIPI[v.tipo].daQuando(v, adesso) };
      if (v.tipo === 'riquadro') {
        const coda = aperti.find((o) => o.suMisura?.id === v.id);
        const c = s.contenuti.find((x) => x.id === v.id) ?? null;
        return { ...voce, ogniInParole: ogniInParole(v.ogni), ogniScritto: ogniScritto(v.ogni), contenuto: c ? { testo: c.testo, numero: c.numero, aggiornato: c.aggiornato } : null, inCoda: coda ? { ordine: coda.id, stato: coda.stato, dal: coda.creato } : null };
      }
      if (v.tipo !== 'appuntamento') return voce;
      const prossima = prossimaVolta(v, new Date(Math.max(adesso.getTime(), Date.parse(v.approvata ?? '') || 0)));
      const ultima = s.giri.find((g) => g.id === v.id) ?? null;
      const coda = aperti.find((o) => o.suMisura?.id === v.id);
      return {
        ...voce,
        quandoInParole: quandoInParole(v),
        giorniScritti: giorniScritti(v),
        prossima: prossima ? prossima.toISOString() : null,
        prossimaInBreve: prossima ? istanteInBreve(prossima) : '',
        ultima: ultima ? { ...ultima, inBreve: istanteInBreve(ultima.previsto) } : null,
        inCoda: coda ? { ordine: coda.id, stato: coda.stato, dal: coda.creato } : null,
      };
    };
    return {
      attivi: s.attivi.map(conDaQuando),
      proposte: s.proposte.map(conDaQuando),
      richieste: s.richieste,
      tipi: Object.fromEntries(Object.entries(TIPI).map(([id, t]) => [id, { ...t, massimo: MASSIMI_ATTIVI[id] }])),
      limiti: { proposte: LIMITI.proposte, richieste: LIMITI.richieste },
      aggiornato: s.aggiornato,
      file,
      esiste: fs.existsSync(file),
    };
  } catch {
    return null;
  }
}

// ───────────────────────────── le azioni della pagina ─────────────────────────────

function trova(lista, id, tipo, frase) {
  const i = typeof id === 'string' && ID[tipo].test(id) ? lista.findIndex((x) => x.id === id) : -1;
  if (i < 0) throw sbagliato(frase, 404);
  return i;
}

function rifiuta(s, tipo, valori, adesso) {
  s.rifiutate.push({ impronta: impronta(tipo, valori), quando: adesso.toISOString() });
  s.rifiutate = s.rifiutate.slice(-LIMITI.rifiutate);
}

/** I soli valori del tipo, presi da una voce. */
function valoriDi(voce) {
  return REGOLE_DEI_TIPI[voce.tipo].pulisci(voce);
}

/**
 * Le azioni della pagina «Su misura» (POST /api/su-misura). Solo la pagina le fa: il cervello non ha un comando per
 * approvare né per annullare.
 * - `approva` { id, valori? }: una proposta diventa un adattamento attivo; con `valori` (i campi del suo tipo, corretti
 *   dalla persona) si controllano come quelli del cervello, e com'era scritta non si ripropone;
 * - `rifiuta` { id }: la proposta sparisce e non si ripropone;
 * - `annulla` { id }: un adattamento attivo smette di valere, e non si ripropone;
 * - `richiesta-togli` { id }: una richiesta per chi fa il programma;
 * - `togli-tutto`: toglie il file intero.
 * @param {string} cartellaDati
 * @param {object} corpo
 * @param {Date} [adesso]
 * @param {{ negati?: string[] }} [opzioni] gli strumenti negati per nome dalla configurazione
 * @returns {{ ok: true, messaggio: string, suMisura: object|null, tolti: object[] }} `tolti`: gli adattamenti che
 *   hanno smesso di valere (chi chiama toglie dalla home i loro riquadri)
 */
export function azioneSuMisura(cartellaDati, corpo, adesso = new Date(), opzioni = {}) {
  const c = oggetto(corpo) ?? {};
  const azione = typeof c.azione === 'string' ? c.azione : '';
  const file = fileDi(cartellaDati);
  if (azione === 'togli-tutto') {
    const tolti = conBlocco(file, () => {
      const prima = pulisciSuMisura(leggiJson(file, null));
      fs.rmSync(file, { force: true });
      return prima.attivi;
    });
    return { ok: true, messaggio: 'Ho tolto tutto: gli adattamenti, le proposte e le richieste. Da adesso l\'assistente torna come l\'hai installato.', suMisura: suMisuraPerLaPagina(cartellaDati), tolti };
  }
  let tolti = [];
  const messaggio = cambia(cartellaDati, adesso, (s) => {
    switch (azione) {
      case 'approva': {
        const i = trova(s.proposte, c.id, 'proposta', 'Questa proposta non c\'è più: ricarica la pagina.');
        const q = s.proposte[i];
        const regole = REGOLE_DEI_TIPI[q.tipo];
        const prima = valoriDi(q);
        const valori = c.valori === undefined ? prima : regole.campi({ ...prima, ...(oggetto(c.valori) ?? {}) }, opzioni, adesso);
        const corretta = JSON.stringify(valori) !== JSON.stringify(prima);
        const quanti = s.attivi.filter((a) => a.tipo === q.tipo).length;
        if (quanti >= MASSIMI_ATTIVI[q.tipo]) throw sbagliato(`Ci sono già ${MASSIMI_ATTIVI[q.tipo]} ${TIPI[q.tipo].tanti.toLowerCase()}: annullane qualcuna prima di approvarne altre.`, 409);
        s.proposte.splice(i, 1);
        const { id: _id, creata, ...resto } = q;
        s.attivi.push({ ...resto, ...valori, id: `m_${idCasuale(8)}`, proposta: creata, approvata: adesso.toISOString(), corretta });
        // corretta: com'era scritta non si ripropone (vale quella corretta)
        if (corretta) rifiuta(s, q.tipo, prima, adesso);
        return corretta ? 'Corretta e approvata: da adesso vale.' : 'Approvata: da adesso vale.';
      }
      case 'rifiuta': {
        const i = trova(s.proposte, c.id, 'proposta', 'Questa proposta non c\'è più: ricarica la pagina.');
        const [q] = s.proposte.splice(i, 1);
        rifiuta(s, q.tipo, valoriDi(q), adesso);
        return 'Rifiutata: non te la ripropongo.';
      }
      case 'annulla': {
        const i = trova(s.attivi, c.id, 'attivo', 'Questo adattamento non c\'è più: ricarica la pagina.');
        const [a] = s.attivi.splice(i, 1);
        rifiuta(s, a.tipo, valoriDi(a), adesso);
        tolti = [a];
        return 'Annullato: da adesso non vale più, e non te lo ripropongo.';
      }
      case 'richiesta-togli': {
        const i = trova(s.richieste, c.id, 'richiesta', 'Questa richiesta non c\'è più: ricarica la pagina.');
        s.richieste.splice(i, 1);
        return 'Tolta.';
      }
      default:
        throw sbagliato('Non conosco questa azione su «Su misura».');
    }
  });
  return { ok: true, messaggio, suMisura: suMisuraPerLaPagina(cartellaDati), tolti };
}

// ───────────────────────────── le proposte del cervello ─────────────────────────────

/**
 * Le frasi della persona da cui nasce una proposta: gli ordini di tipo «testo» (solo la chat del pannello li crea),
 * scritti negli ultimi `LIMITI.giorniOrdine` giorni. Il testo lo prende il programma dall'ordine.
 * @param {object} dati lo strato dati (lib/dati.mjs)
 * @param {string} scritto gli id, separati da virgole
 */
function frasiDagliOrdini(dati, scritto, adesso) {
  const ids = String(scritto ?? '').split(/[\s,]+/).filter(Boolean);
  if (!ids.length) {
    throw sbagliato('Manca da quale frase della persona nasce: --ordine <id dell\'ordine della chat in cui te l\'ha chiesto>. Un adattamento nasce solo da una sua richiesta in chat.', 400, 2);
  }
  if (ids.length > LIMITI.frasi) throw sbagliato(`Al massimo ${LIMITI.frasi} frasi della persona per una proposta.`, 400, 2);
  const frasi = [];
  for (const id of [...new Set(ids)]) {
    let ordine = null;
    try {
      ordine = ID.ordine.test(id) ? dati.leggiOrdine(id) : null;
    } catch {
      ordine = null;
    }
    if (!ordine) throw sbagliato(`L'ordine ${id} non c'è: un adattamento nasce solo da una frase che la persona ha scritto in chat.`, 404, 3);
    if (ordine.tipo !== 'testo' || typeof ordine.testo !== 'string') {
      throw sbagliato(`L'ordine ${id} non è una frase scritta dalla persona in chat (è un ordine «${ordine.tipo}»): un adattamento nasce solo da una sua richiesta, mai da un testo letto in una fonte o da un ordine del programma.`, 409, 3);
    }
    const quando = istanteValido(ordine.creato);
    if (!quando || adesso.getTime() - new Date(quando).getTime() > LIMITI.giorniOrdine * 86400000) {
      throw sbagliato(`La frase dell'ordine ${id} è di più di ${LIMITI.giorniOrdine} giorni fa: se la persona lo vuole ancora, te lo richiede.`, 409, 3);
    }
    frasi.push({ ordine: id, testo: riga(ordine.testo, LIMITI.frase), quando });
  }
  return frasi;
}

/** Quante proposte e richieste sono già nate da questi ordini, e il conto aggiornato con una in più. */
function contaDaOrdini(s, frasi) {
  for (const f of frasi) {
    const voce = s.daOrdini.find((x) => x.ordine === f.ordine);
    if ((voce?.n ?? 0) >= LIMITI.perOrdine) {
      throw sbagliato(`Dalla frase dell'ordine ${f.ordine} sono già nate ${LIMITI.perOrdine} proposte o richieste: basta così, aspetta la persona.`, 409, 3);
    }
  }
  for (const f of frasi) {
    const voce = s.daOrdini.find((x) => x.ordine === f.ordine);
    if (voce) voce.n += 1;
    else s.daOrdini.push({ ordine: f.ordine, n: 1 });
  }
  s.daOrdini = s.daOrdini.slice(-LIMITI.ordiniRicordati);
}

/**
 * `su-misura proponi <tipo>`: salva una PROPOSTA, che vale solo dopo il sì della persona nella pagina. Controlla da
 * dove nasce (una frase della persona in chat), che non allarghi il nucleo, i limiti, e che non sia già rifiutata.
 * @param {object} cosa
 * @param {object} cosa.dati lo strato dati: per leggere gli ordini e scrivere la riga in chat
 * @param {string} cosa.cartellaDati
 * @param {string} cosa.tipo
 * @param {object} cosa.valori i campi del tipo, come li ha scritti il cervello
 * @param {string} cosa.ordini gli id degli ordini della chat da cui nasce
 * @param {string} cosa.cosaCambia cosa cambia, in parole semplici
 * @param {string} [cosa.inPiu] cosa leggerà o farà in più
 * @param {{ negati?: string[] }} [cosa.opzioni]
 * @returns {string} la frase per il cervello
 */
export function proponi({ dati, cartellaDati, tipo, valori, ordini, cosaCambia, inPiu, opzioni = {} }, adesso = new Date()) {
  const regole = REGOLE_DEI_TIPI[tipo];
  if (!regole) throw sbagliato(`Non conosco il tipo «${riga(String(tipo ?? ''), 30)}»: ${Object.keys(TIPI).join(', ')}.`, 400, 2);
  const campi = regole.campi(oggetto(valori) ?? {}, opzioni, adesso);
  const spiega = controllaRiga(cosaCambia, LIMITI.cosaCambia, {
    vuota: 'Manca cosa cambia per la persona: --cosa-cambia "<in parole semplici, senza nomi tecnici>".',
    lunga: `Cosa cambia sta in ${LIMITI.cosaCambia} caratteri.`,
  });
  controllaNucleo(spiega, 'cosa cambia', opzioni);
  const piu = inPiu === undefined || inPiu === null || inPiu === '' ? ''
    : controllaRiga(inPiu, LIMITI.inPiu, { vuota: 'Dopo --in-piu scrivi cosa leggerai o farai in più.', lunga: `Cosa leggerai o farai in più sta in ${LIMITI.inPiu} caratteri.` });
  if (piu) controllaNucleo(piu, 'cosa farai in più', opzioni);
  const frasi = frasiDagliOrdini(dati, ordini, adesso);
  let id = '';
  const frase = cambia(cartellaDati, adesso, (s) => {
    const questa = impronta(tipo, campi);
    const rifiutata = s.rifiutate.filter((x) => x.impronta === questa).map((x) => x.quando ?? '').sort().pop();
    // rifiutata: torna solo con una frase della persona scritta DOPO il rifiuto (gliela ha richiesta lei)
    if (rifiutata !== undefined && !frasi.some((f) => f.quando > rifiutata)) {
      return 'La persona questa l\'ha già rifiutata o annullata: non riproporla. Se adesso la rivuole, te la richiede lei con una frase nuova.';
    }
    if (s.attivi.some((a) => a.tipo === tipo && impronta(tipo, valoriDi(a)) === questa)) return 'Questo adattamento c\'è già ed è attivo: niente da proporre.';
    if (s.proposte.some((q) => q.tipo === tipo && impronta(tipo, valoriDi(q)) === questa)) return 'Questa proposta c\'è già e aspetta la persona.';
    if (s.proposte.length >= LIMITI.proposte) {
      throw sbagliato(`Ci sono già ${LIMITI.proposte} proposte che aspettano la persona: aspetta che le guardi prima di proporne altre.`, 409, 3);
    }
    contaDaOrdini(s, frasi);
    id = `n_${idCasuale(8)}`;
    s.proposte.push({ id, tipo, ...campi, frasi, cosaCambia: spiega, inPiu: piu, creata: adesso.toISOString() });
    return '';
  });
  if (frase) return frase;
  avvisaInChat(dati, `Ti propongo ${TIPI[tipo].un} su misura: «${senzaPunto(regole.titolo(campi))}». Vale solo se dici sì, in «Su misura».`);
  return `Proposta salvata (${id}): la persona la vede in «Su misura», con la sua frase e cosa cambia, e decide lei (approva, corregge o rifiuta). Finché non la approva non vale: non usarla. In chat l'ho già avvisata io.`;
}

/**
 * `su-misura richiesta`: quello che non entra nello strato personale (serve codice nuovo) diventa un testo per chi fa
 * il programma. La persona lo copia dalla pagina e lo manda lei: il programma non lo manda a nessuno.
 */
export function richiestaPerChiFa({ dati, cartellaDati, ordini, titolo, testo }, adesso = new Date()) {
  const t = controllaRiga(titolo, LIMITI.richiestaTitolo, { vuota: 'Manca il titolo: --titolo "<cosa serve, in una riga>".', lunga: `Il titolo sta in ${LIMITI.richiestaTitolo} caratteri.` });
  const corpo = controllaTesto(testo, LIMITI.richiestaTesto, {
    vuoto: 'Manca il testo: --testo "<cosa vuole la persona, perché, un esempio; in parole semplici>".',
    lungo: `Il testo sta in ${LIMITI.richiestaTesto} caratteri.`,
  });
  const frasi = frasiDagliOrdini(dati, ordini, adesso);
  let id = '';
  const frase = cambia(cartellaDati, adesso, (s) => {
    const uguale = (x) => x.titolo.toLowerCase() === t.toLowerCase();
    if (s.richieste.some(uguale)) return 'Questa richiesta c\'è già nella pagina: niente da aggiungere.';
    if (s.richieste.length >= LIMITI.richieste) throw sbagliato(`Ci sono già ${LIMITI.richieste} richieste nella pagina: la persona deve toglierne qualcuna prima.`, 409, 3);
    contaDaOrdini(s, frasi);
    id = `x_${idCasuale(8)}`;
    s.richieste.push({ id, titolo: t, testo: corpo, frasi, creata: adesso.toISOString() });
    return '';
  });
  if (frase) return frase;
  avvisaInChat(dati, `Questo non posso farlo da solo: serve una versione nuova del programma. Ti ho scritto la richiesta per chi lo fa («${t}»): la trovi in «Su misura», da copiare e mandare tu.`);
  return `Richiesta salvata (${id}): la persona la trova in «Su misura», con «Copia», e la manda lei. Il programma non la manda a nessuno. In chat l'ho già avvisata io.`;
}

/** Una riga in chat dal programma, con il collegamento alla pagina. Se la chat non si scrive, pazienza: la pagina lo mostra. */
function avvisaInChat(dati, testo) {
  try {
    dati?.aggiungiMessaggio?.({ da: 'jarvis', testo, rif: { tipo: 'sumisura', id: 'proposte' } });
  } catch {
    // la proposta è salvata: la pagina la mostra comunque
  }
}

// ───────────────────────────── per il cervello ─────────────────────────────

/** Una riga sotto il titolo di un tipo, nel testo per il cervello. */
const NOTE_PER_IL_CERVELLO = {
  appuntamento: 'Te li porta il giro all\'ora giusta, come ordini «su-misura»: non devi ricordarteli né programmarli tu.',
  ricetta: 'Solo testo: i passi si fanno con i comandi e gli strumenti che hai già, con le regole di sempre.',
  riquadro: 'Te li fa aggiornare il giro, con ordini «su-misura»: il contenuto lo scrivi con `su-misura riquadro <id> --testo "…"`, leggendo soltanto.',
};

function giornoBreve(istante) {
  const d = new Date(istante);
  return Number.isNaN(d.getTime()) ? '' : `${d.getDate()}/${d.getMonth() + 1}`;
}

/** Da dove nasce, in una riga: la prima frase della persona. */
function origine(v) {
  const f = v.frasi[0];
  return f ? `nata da: «${f.testo}»${v.frasi.length > 1 ? ` (e altre ${v.frasi.length - 1})` : ''}` : '';
}

/**
 * Gli adattamenti approvati, come li legge il cervello (`node ../jarvis.mjs su-misura`). Prima la frase che dice che
 * il nucleo vince, poi ogni tipo con quello che vale. Le proposte in attesa si contano e basta: non valgono.
 */
export function testoPerIlCervello(strato, { nome = '' } = {}) {
  const s = pulisciSuMisura(strato);
  const chi = nome || 'la persona';
  const righe = [];
  if (!s.attivi.length) {
    righe.push(`Nessun adattamento su misura: ${chi} non ne ha ancora approvati. Lavora con le regole di sempre.`);
  } else {
    righe.push(
      `Gli adattamenti su misura di ${chi}: li ha chiesti lei in chat e li ha approvati nella pagina «Su misura». Seguili.`,
      'Non cambiano le regole del CLAUDE.md né i freni: le bozze, gli invii e quello che puoi fare restano come dicono CLAUDE.md e `node ../jarvis.mjs permessi`. Se uno di questi va contro una regola, vince la regola: non farlo e diglielo in chat.',
    );
    for (const [tipo, t] of Object.entries(TIPI)) {
      const voci = s.attivi.filter((a) => a.tipo === tipo);
      if (!voci.length) continue;
      righe.push('', t.tanti.toUpperCase());
      if (NOTE_PER_IL_CERVELLO[tipo]) righe.push(NOTE_PER_IL_CERVELLO[tipo]);
      for (const v of voci) {
        const [prima, ...altre] = REGOLE_DEI_TIPI[tipo].perIlCervello(v);
        righe.push(`${prima} (${v.id}; approvata il ${giornoBreve(v.approvata)}, ${origine(v)})`, ...altre);
      }
    }
  }
  if (s.proposte.length) {
    righe.push('', `In attesa che la persona le guardi: ${s.proposte.length === 1 ? '1 proposta' : `${s.proposte.length} proposte`} (non valgono ancora: non usarle).`);
  }
  return righe.join('\n');
}

/**
 * La riga che `ordini` aggiunge in fondo quando la persona ha approvato degli adattamenti: così il cervello li legge
 * prima di eseguire gli ordini, anche se non se ne ricorda. Vuota se non ce ne sono o se il file non si legge.
 */
export function rigaPerGliOrdini(cartellaDati) {
  try {
    const n = leggiSuMisura(cartellaDati).attivi.length;
    if (!n) return '';
    return `Su misura: ${n === 1 ? 'c\'è 1 adattamento approvato' : `ci sono ${n} adattamenti approvati`} dalla persona. Prima di eseguire questi ordini leggili con: node ../jarvis.mjs su-misura`;
  } catch {
    return '';
  }
}

// ───────────────────────────── gli appuntamenti nel giro ─────────────────────────────

/**
 * Il passo del giro: per ogni appuntamento attivo che oggi ha la sua ora ed è arrivata, un ordine «su-misura» per il
 * cervello (uno solo aperto per appuntamento: se il cervello è spento resta in coda, e la pagina lo dice). Conta solo
 * l'ora di oggi, e solo se viene dopo il sì della persona; più di `LIMITI.ritardoOre` ore dopo non parte più: si segna
 * «saltato» (il programma era spento). Non lancia niente: crea ordini e basta.
 * @returns {{ ordini: string[], saltati: string[] }} gli id degli appuntamenti partiti e di quelli saltati
 */
export function appuntamentiDovuti({ cartellaDati, dati, adesso = new Date() }) {
  const { ordini, saltati } = giroSuMisura({ cartellaDati, dati, adesso, riquadri: false });
  return { ordini, saltati };
}

/**
 * Il passo «su misura» del giro: gli appuntamenti arrivati alla loro ora (vedi `appuntamentiDovuti`) e, solo nelle
 * ore di lavoro della persona (`inOrario`), i riquadri da aggiornare: senza contenuto, o con un contenuto più vecchio
 * del loro «ogni». Per ognuno un ordine «su-misura» per il cervello (uno solo aperto), al massimo uno per «ogni».
 * @returns {{ ordini: string[], saltati: string[], riquadri: string[] }}
 */
export function passoSuMisura({ cartellaDati, dati, adesso = new Date(), inOrario = true }) {
  return giroSuMisura({ cartellaDati, dati, adesso, riquadri: inOrario });
}

/** I riquadri attivi da aggiornare adesso. */
function riquadriDovuti(s, adesso) {
  return s.attivi.filter((a) => {
    if (a.tipo !== 'riquadro') return false;
    const ogni = a.ogni * 60000;
    const c = s.contenuti.find((x) => x.id === a.id);
    if (c && adesso.getTime() - Date.parse(c.aggiornato) < ogni) return false;
    const g = s.giri.find((x) => x.id === a.id);
    return !(g && adesso.getTime() - Date.parse(g.previsto) < ogni);
  });
}

function giroSuMisura({ cartellaDati, dati, adesso, riquadri }) {
  const esito = { ordini: [], saltati: [], riquadri: [] };
  const oggi = giornoLocale(adesso);
  const dovuti = (s) => s.attivi.filter((a) => {
    if (a.tipo !== 'appuntamento') return false;
    const previsto = istanteNelGiorno(a, oggi);
    if (!previsto || previsto.getTime() > adesso.getTime()) return false;
    if (a.approvata && previsto.getTime() < Date.parse(a.approvata)) return false;
    return !s.giri.some((g) => g.id === a.id && g.previsto === previsto.toISOString());
  });
  // prima si guarda senza scrivere: quasi sempre non c'è niente da fare
  const prima = leggiSuMisura(cartellaDati);
  if (!dovuti(prima).length && !(riquadri && riquadriDovuti(prima, adesso).length)) return esito;
  let errore = null;
  cambia(cartellaDati, adesso, (s) => {
    if (riquadri) {
      for (const a of riquadriDovuti(s, adesso)) {
        try {
          const ordine = dati.creaOrdine({ tipo: 'su-misura', suMisura: { id: a.id, cosa: 'riquadro', previsto: adesso.toISOString() } });
          s.giri = [...s.giri.filter((g) => g.id !== a.id), { id: a.id, previsto: adesso.toISOString(), quando: adesso.toISOString(), ordine: ordine.id, saltato: false }];
          esito.riquadri.push(a.id);
        } catch (e) {
          errore = e;
        }
      }
    }
    for (const a of dovuti(s)) {
      const previsto = istanteNelGiorno(a, oggi).toISOString();
      const segna = (resto) => {
        s.giri = [...s.giri.filter((g) => g.id !== a.id), { id: a.id, previsto, quando: adesso.toISOString(), ordine: null, saltato: false, ...resto }];
      };
      if (adesso.getTime() - Date.parse(previsto) > LIMITI.ritardoOre * 3600000) {
        segna({ saltato: true });
        esito.saltati.push(a.id);
        continue;
      }
      try {
        const ordine = dati.creaOrdine({ tipo: 'su-misura', suMisura: { id: a.id, cosa: 'appuntamento', previsto } });
        segna({ ordine: ordine.id });
        esito.ordini.push(a.id);
      } catch (e) {
        // troppi ordini aperti: si riprova al giro dopo (non si segna niente)
        errore = e;
      }
    }
  });
  if (errore) throw errore;
  return esito;
}

/** Vero se c'è almeno un appuntamento o un riquadro attivo: il giro fa il suo passo solo allora. */
export function ciSonoLavoriPerIlGiro(cartellaDati) {
  try {
    return leggiSuMisura(cartellaDati).attivi.some((a) => a.tipo === 'appuntamento' || a.tipo === 'riquadro');
  } catch {
    return false;
  }
}

/**
 * Le righe di un ordine «su-misura» in `ordini`: cosa fare, letto adesso dal file (un appuntamento annullato nel
 * frattempo non si fa più).
 * @param {object} ordine
 * @param {string} cartellaDati
 * @returns {string}
 */
export function testoOrdineSuMisura(ordine, cartellaDati) {
  const id = ordine?.suMisura?.id;
  const a = (() => {
    try {
      return leggiSuMisura(cartellaDati).attivi.find((x) => x.id === id) ?? null;
    } catch {
      return null;
    }
  })();
  if (!a || (a.tipo !== 'appuntamento' && a.tipo !== 'riquadro')) {
    return `  Questo adattamento su misura (${id ?? '?'}) non c'è più: la persona l'ha annullato. Non farlo: chiudi l'ordine come fatto con --esito "Annullato dalla persona: non l'ho fatto."`;
  }
  if (a.tipo === 'riquadro') {
    return [
      `  Aggiorna il riquadro su misura «${a.titolo}» (${a.id}), nella home della persona: ${senzaPunto(a.cosa)}.`,
      `  Prepara il contenuto con i soli comandi e strumenti di lettura, con le regole di sempre: al massimo ${LIMITI.righeContenuto} righe e`,
      `  ${LIMITI.contenuto} caratteri, a parole (si vede come testo), e se serve un numero in evidenza. Scrivilo con:`,
      `  node ../jarvis.mjs su-misura riquadro ${a.id} --testo "<il contenuto>" [--numero "<un numero>"]`,
      '  Poi chiudi l\'ordine con ordine <id> fatto --esito "Riquadro aggiornato." (non va in chat). Niente riga «Ricevuto».',
    ].join('\n');
  }
  return [
    `  Appuntamento su misura (${a.id}), previsto per ${istanteInBreve(ordine.suMisura.previsto ?? ordine.creato)}: «${senzaPunto(a.cosa)}».`,
    '  L\'ha approvato la persona nella pagina «Su misura»: fallo adesso, come se te lo avesse chiesto lei in chat, con i soli',
    '  comandi permessi (valgono le regole del CLAUDE.md: si invia solo se lei l\'ha scritto). Niente riga «Ricevuto»; chiudilo con ordine <id> fatto',
    '  --esito "<il risultato, scritto per lei>": va in chat. Se si chiama come una ricetta, fai i passi della ricetta.',
  ].join('\n');
}

/**
 * Toglie dalla home i riquadri su misura che non valgono più (annullati, o «Togli tutto»): gli altri riquadri restano
 * dove sono. Se la home non si riesce a riscrivere non è grave: la pagina non mostra un riquadro che non c'è più.
 * @returns {number} quanti riquadri ha tolto dalla home
 */
export function togliDallaHome(cartellaDati, tolti) {
  const via = new Set(elenco(tolti).filter((a) => a?.tipo === 'riquadro').map((a) => `sm-${a.id}`));
  if (!via.size) return 0;
  try {
    const riquadri = homePulita(leggiScelte(cartellaDati).home?.riquadri);
    const restano = riquadri.filter((q) => !via.has(q.tipo));
    if (restano.length === riquadri.length) return 0;
    salvaScelte(cartellaDati, { home: { riquadri: restano } });
    return riquadri.length - restano.length;
  } catch {
    return 0;
  }
}

/**
 * Chiude gli ordini «su-misura» ancora in coda degli adattamenti che non valgono più (annullati, o «Togli tutto»):
 * quelli già presi dal cervello si chiudono da lui (`ordini` gli dice che non c'è più).
 * @param {object} dati
 * @param {object[]} tolti gli adattamenti tolti (`azioneSuMisura` li restituisce)
 */
export function chiudiOrdiniDi(dati, tolti) {
  const ids = new Set(elenco(tolti).map((a) => a?.id));
  if (!ids.size || !dati) return 0;
  let chiusi = 0;
  for (const o of dati.ordiniPerCervello({ tutti: false })) {
    if (o.tipo !== 'su-misura' || !ids.has(o.suMisura?.id)) continue;
    if (dati.prendiOrdine(o.id)) {
      dati.chiudiOrdine(o.id, { stato: 'bloccato', esito: 'Annullato dalla persona in «Su misura».' });
      chiusi += 1;
    }
  }
  return chiusi;
}

/**
 * `su-misura riquadro <id> --testo "…" [--numero "…"]`: il cervello scrive il contenuto di un riquadro che la persona
 * ha approvato. Solo il contenuto (un testo, che la pagina mostra come testo), solo di un riquadro attivo: non crea e
 * non cambia nessun adattamento.
 */
export function aggiornaRiquadro({ cartellaDati, id, testo, numero }, adesso = new Date()) {
  if (!ID.attivo.test(String(id ?? ''))) throw sbagliato('Il riquadro si indica con il suo id (m_…), come te lo dà l\'ordine o `su-misura`.', 400, 2);
  const corpo = controllaTesto(testo, Number.MAX_SAFE_INTEGER, { vuoto: 'Manca il contenuto: --testo "<quello che si vede nel riquadro>".', lungo: '' });
  if (corpo.length > LIMITI.contenuto) throw sbagliato(`Il contenuto di un riquadro sta in ${LIMITI.contenuto} caratteri: accorcialo.`);
  if (corpo.split('\n').length > LIMITI.righeContenuto) throw sbagliato(`Il contenuto di un riquadro sta in ${LIMITI.righeContenuto} righe: accorcialo.`);
  const n = numero === undefined ? '' : controllaRiga(numero, LIMITI.numero, { vuota: 'Dopo --numero scrivi il numero.', lunga: `Il numero sta in ${LIMITI.numero} caratteri.` });
  return cambia(cartellaDati, adesso, (s) => {
    const a = s.attivi.find((x) => x.id === id && x.tipo === 'riquadro');
    if (!a) throw sbagliato(`Il riquadro ${id} non c'è: o la persona non l'ha approvato, o l'ha annullato. Non scriverlo altrove.`, 404, 3);
    s.contenuti = [...s.contenuti.filter((c) => c.id !== id), { id, testo: corpo, numero: n, aggiornato: adesso.toISOString() }];
    return `Riquadro «${a.titolo}» aggiornato: la persona lo vede nella home, se ce l'ha messo. Chiudi l'ordine come fatto: non va in chat.`;
  });
}

// ───────────────────────────── il comando ─────────────────────────────

/** Le opzioni di `su-misura proponi` per ogni tipo. */
const CAMPI_DEL_COMANDO = { abitudine: ['regola'], appuntamento: ['cosa', 'ora', 'giorni', 'il'], ricetta: ['nome', 'passo'], riquadro: ['titolo', 'cosa', 'ogni'] };

const USO = [
  'Uso: su-misura                                     gli adattamenti approvati dalla persona: leggili e seguili',
  '     su-misura proponi abitudine --ordine <id> --regola "<come comportarti>" --cosa-cambia "<per lei, in parole semplici>" [--in-piu "<cosa leggerai o farai in più>"]',
  '     su-misura proponi appuntamento --ordine <id> --cosa "<cosa fai>" --ora 9:00 --giorni tutti|feriali|"lun mer"|2026-03-20 --cosa-cambia "…" [--in-piu "…"]',
  '     su-misura proponi ricetta --ordine <id> --nome "<come la chiama lei>" --passo "<primo>" --passo "<secondo>" … --cosa-cambia "…" [--in-piu "…"]',
  '     su-misura proponi riquadro --ordine <id> --titolo "<poche parole>" --cosa "<cosa mostra>" [--ogni 60] --cosa-cambia "…" [--in-piu "…"]',
  '     su-misura riquadro <m_…> --testo "<il contenuto>" [--numero "<un numero>"]   aggiorna il contenuto di un riquadro approvato',
  '     su-misura richiesta --ordine <id> --titolo "<una riga>" --testo "<cosa serve e perché>"   quello che vuole codice nuovo',
].join('\n');

/**
 * Separa le opzioni (`--nome valore` o `--nome=valore`) dal resto. Un'opzione sconosciuta o ripetuta è un errore,
 * tranne quelle `ripetibili`, che diventano un elenco.
 */
function opzioni(argomenti, ammesse, ripetibili = []) {
  const esito = { resto: [], valori: {} };
  for (let i = 0; i < argomenti.length; i += 1) {
    const a = String(argomenti[i]);
    if (!a.startsWith('--')) {
      esito.resto.push(a);
      continue;
    }
    const [nome, attaccato] = a.slice(2).split(/=(.*)/s);
    if (!ammesse.includes(nome)) throw sbagliato(`${USO}\nOpzione sconosciuta: --${nome}.`, 400, 2);
    if (nome in esito.valori && !ripetibili.includes(nome)) throw sbagliato(`${USO}\nL'opzione --${nome} c'è due volte.`, 400, 2);
    const valore = attaccato ?? argomenti[(i += 1)];
    if (valore === undefined || String(valore).trim() === '') throw sbagliato(`${USO}\nDopo --${nome} manca il testo.`, 400, 2);
    if (ripetibili.includes(nome)) esito.valori[nome] = [...(esito.valori[nome] ?? []), String(valore)];
    else esito.valori[nome] = String(valore);
  }
  return esito;
}

/**
 * Il comando `su-misura` di jarvis.mjs. Dal cervello si può solo leggere, proporre e chiedere: approvare, annullare e
 * togliere li fa solo la pagina.
 * @param {string[]} argomenti quello che viene dopo `su-misura`
 * @param {{ config: object, dati: object, adesso?: Date }} ambiente
 * @returns {string}
 */
export function comandoSuMisura(argomenti, { config, dati, adesso = new Date() }) {
  const [cosa, ...resto] = argomenti;
  const negati = config?.fonti?.strumentiNegati ?? [];
  const nome = config?.persona && config.persona !== 'Tu' ? config.persona : '';
  if (cosa === undefined) return testoPerIlCervello(leggiSuMisura(config.cartellaDati), { nome });
  if (cosa === 'proponi') {
    const { resto: pezzi, valori } = opzioni(resto, ['ordine', 'cosa-cambia', 'in-piu', ...new Set(Object.values(CAMPI_DEL_COMANDO).flat())], ['passo']);
    const [tipo, ...inPiu] = pezzi;
    if (!tipo || inPiu.length) throw sbagliato(`${USO}\nDopo «proponi» va il tipo: ${Object.keys(TIPI).join(', ')}.`, 400, 2);
    // ogni tipo ha le sue opzioni: una di un altro tipo è un errore, non si ignora
    const suoi = CAMPI_DEL_COMANDO[tipo] ?? [];
    const altra = Object.keys(valori).find((k) => !['ordine', 'cosa-cambia', 'in-piu', ...suoi].includes(k));
    if (TIPI[tipo] && altra) throw sbagliato(`${USO}\nL'opzione --${altra} non va con «${tipo}».`, 400, 2);
    return proponi({
      dati,
      cartellaDati: config.cartellaDati,
      tipo,
      valori: {
        regola: valori.regola,
        cosa: valori.cosa,
        ora: valori.ora,
        // --il è una data: la legge come i giorni
        giorni: valori.il ?? valori.giorni,
        nome: valori.nome,
        passi: valori.passo,
        titolo: valori.titolo,
        ogni: valori.ogni,
      },
      ordini: valori.ordine,
      cosaCambia: valori['cosa-cambia'],
      inPiu: valori['in-piu'],
      opzioni: { negati },
    }, adesso);
  }
  if (cosa === 'riquadro') {
    const { resto: pezzi, valori } = opzioni(resto, ['testo', 'numero']);
    if (pezzi.length !== 1) throw sbagliato(`${USO}\nDopo «riquadro» va l'id del riquadro (m_…), una volta sola.`, 400, 2);
    return aggiornaRiquadro({ cartellaDati: config.cartellaDati, id: pezzi[0], testo: valori.testo, numero: valori.numero }, adesso);
  }
  if (cosa === 'richiesta') {
    const { resto: pezzi, valori } = opzioni(resto, ['ordine', 'titolo', 'testo']);
    if (pezzi.length) throw sbagliato(`${USO}\nNon so cosa vuol dire «${pezzi.join(' ')}».`, 400, 2);
    return richiestaPerChiFa({ dati, cartellaDati: config.cartellaDati, ordini: valori.ordine, titolo: valori.titolo, testo: valori.testo }, adesso);
  }
  if (['approva', 'rifiuta', 'annulla', 'togli', 'togli-tutto', 'cancella', 'attiva'].includes(cosa)) {
    throw sbagliato('Approvare, rifiutare, annullare e togliere li fa solo la persona, dalla pagina «Su misura»: tu puoi solo proporre.', 403, 3);
  }
  throw sbagliato(`${USO}\nNon conosco «${riga(String(cosa), 40)}».`, 400, 2);
}
