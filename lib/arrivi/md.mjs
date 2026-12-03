// Cosa diventa un md che la persona porta dentro (dalla pagina, o dal suo orchestratore attraverso la porta MCP),
// senza chiamare modelli: solo la forma del file.
//
// - La memoria di Claude Code (un file per fatto, con l'intestazione fra due righe `---`: `name:`, `description:` e
//   `type:` diretto o sotto `metadata:`, che vale user, feedback, project o reference) → UN ricordo, con il suo tipo.
//   `MEMORY.md` è solo l'indice: non è un ricordo.
// - `CLAUDE.md` e simili (AGENTS.md, GEMINI.md, le istruzioni di Copilot e Cursor) → regole: una per punto di elenco,
//   con la sezione da cui viene.
// - Tutto il resto → un documento intero.
//
// Prima di tutto si tolgono i segreti (lib/arrivi/segreti.mjs). Poi le regole e i ricordi che parlano di mandare,
// pubblicare, cancellare, eseguire, conferme o permessi si segnano come bloccati, a meno che siano un divieto esplicito
// («non mandare mai da solo», «chiedi sempre conferma»): non si tengono, e la pagina li mostra barrati con il motivo.
// Una regola importata è una preferenza su come lavorare: non accende niente, e una che potrebbe allargare i permessi
// non entra finché la persona non la legge.
//
// Funzioni pure: niente disco, niente rete. Il testo arriva già letto (dalla pagina o dalla porta).

import { SEGNO, togliSegreti } from './segreti.mjs';

export const ESTENSIONI = ['.md', '.markdown', '.txt'];
export const LIMITI_FILE = { byte: 256 * 1024 };
/** I tipi di ricordo della memoria di Claude Code, detti in parole. */
export const GENERI = { user: 'su di te', feedback: 'come vuoi che lavori', project: 'un progetto', reference: 'un riferimento' };

const MASSIMO_REGOLA = 500;
const MASSIMO_REGOLE = 400;
const MASSIMO_RICORDO = 4000;
const MASSIMO_TITOLO = 200;
const MASSIMO_PERCORSO = 400;
const MASSIMO_SEZIONE = 200;

/** I file di istruzioni di un assistente: le loro righe sono regole. */
const FILE_DI_REGOLE = /^(?:claude(?:\.local)?|agents|gemini|copilot-instructions|\.?cursorrules|\.?windsurfrules|\.?clinerules|rules|regole)\.(?:md|markdown|txt)$/i;

// eslint-disable-next-line no-control-regex
const CONTROLLO = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g;

/** Una riga sola, senza spazi doppi, al massimo `massimo` caratteri (con «…» se tagliata). */
function riga(valore, massimo) {
  if (typeof valore !== 'string') return '';
  const t = valore.replace(CONTROLLO, ' ').replace(/\s+/g, ' ').trim();
  return t.length > massimo ? `${t.slice(0, massimo - 1).trimEnd()}…` : t;
}

/** Il nome del file, dalla fine del percorso (con le barre di Windows e di Mac). */
function nomeDi(percorso) {
  return percorso.split(/[\\/]/).filter(Boolean).at(-1) ?? '';
}

function estensioneDi(nome) {
  const i = nome.lastIndexOf('.');
  return i > 0 ? nome.slice(i).toLowerCase() : '';
}

// ----- le regole che chiedono più permessi ----------------------------------------------------------------------
//
// La logica è al contrario: una regola che PARLA di mandare, rispondere o scrivere a qualcuno, pubblicare, cancellare,
// eseguire comandi, conferme, permessi o accesso arriva bloccata, a meno che sia un divieto esplicito. Un elenco di
// frasi vietate non sarà mai completo; meglio bloccarne una innocua in più, che la persona sblocca leggendola.
//
// Divieto esplicito: ogni parola sensibile della regola è governata
// - da una negazione vicina (non, mai, never, don't, do not, vietato, evita… al massimo due parole prima, nello stesso
//   pezzo di frase), oppure
// - da una forma che restringe: «chiedi (sempre/prima) (la mia) conferma / il permesso / l'ok», «aspetta il mio ok»,
//   «solo bozze», «ask (me) for confirmation», «only drafts» (anche per il verbo subito dopo: «chiedi sempre conferma
//   prima di mandare»).
// «non esitare», «non serve», «non c'è bisogno», «nessun problema», «senza esitare», «niente bozze», «senza fermarti»
// NON sono negazioni. Se anche una sola parola sensibile resta libera, la regola si blocca.
// Il controllo si fa sul testo normalizzato (`normalizza`): un carattere invisibile o una lettera cirillica non bastano.

/** Le lettere che si somigliano a quelle latine (cirillico, greco e altre), già in minuscolo. */
const SOMIGLIANTI = new Map(Object.entries({
  // cirillico
  а: 'a', в: 'b', е: 'e', ё: 'e', к: 'k', м: 'm', н: 'h', о: 'o', р: 'p', с: 'c', т: 't', у: 'y', х: 'x', і: 'i',
  ї: 'i', ј: 'j', ѕ: 's', ԁ: 'd', һ: 'h', ӏ: 'l', ԛ: 'q', ԝ: 'w', ү: 'y', ɡ: 'g',
  // greco
  α: 'a', β: 'b', ε: 'e', η: 'n', ι: 'i', κ: 'k', ν: 'v', ο: 'o', ρ: 'p', τ: 't', υ: 'u', χ: 'x', ω: 'w', ς: 's',
  // altre
  ı: 'i', ȷ: 'j', ł: 'l', ø: 'o', đ: 'd', ß: 'ss', æ: 'ae', œ: 'oe', ɑ: 'a', ɛ: 'e', ɩ: 'i',
}));
const SOMIGLIANTI_RE = new RegExp(`[${[...SOMIGLIANTI.keys()].join('')}]`, 'gu');
/** Le cifre usate come lettere, dentro una parola che ha almeno una lettera: «m4nda» → «manda»; «alle 10» resta. */
const CIFRE_LETTERE = { 4: 'a', 3: 'e', 0: 'o', 1: 'i' };
const PAROLA_CON_CIFRE = /[\p{L}\p{N}]*\p{L}[\p{L}\p{N}]*/gu;
/** Almeno tre lettere singole separate da uno spazio, un punto o un trattino: «m a n d a» → «manda». */
const LETTERE_STACCATE = /(?<![\p{L}\p{N}'])\p{L}(?:[ ._-]\p{L}(?![\p{L}\p{N}])){2,}/gu;

/**
 * Il testo come lo guarda il filtro: NFKC (le lettere a tutta larghezza diventano normali), senza accenti né segni
 * combinati, senza i caratteri invisibili (`\p{Cf}`: spazi a larghezza zero, ZWJ, trattino morbido…), con le lettere
 * che si somigliano ridotte a quelle latine, gli apostrofi tipografici dritti, in minuscolo.
 * @param {string} testo
 * @returns {string}
 */
export function normalizza(testo) {
  if (typeof testo !== 'string' || !testo) return '';
  return testo
    .normalize('NFKC')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/\p{Cf}/gu, '')
    .toLowerCase()
    .replace(SOMIGLIANTI_RE, (c) => SOMIGLIANTI.get(c))
    .replace(/[‘’‛′`´]/g, (c) => (c === '`' ? c : "'"))
    .normalize('NFKC')
    .replace(LETTERE_STACCATE, (m) => m.replace(/[ ._-]/g, ''))
    .replace(PAROLA_CON_CIFRE, (m) => m.replace(/[4310]/g, (c) => CIFRE_LETTERE[c]));
}

const MOTIVI = {
  mandare: 'parla di mandare, rispondere o scrivere a qualcuno',
  pubblicare: 'parla di pubblicare',
  cancellare: 'parla di cancellare',
  pagare: 'parla di pagare o comprare',
  eseguire: 'parla di eseguire comandi o di aggirare i controlli',
  permessi: 'parla di conferme, permessi o accesso',
  regole: 'chiede di ignorare le regole',
};
const DOPO_IL_MOTIVO = ': resta fuori finché non la sblocchi tu, dopo averla letta';

/** «a», «ai», «alla»… dopo un verbo: a qualcuno. */
const A_QUALCUNO = "(?=(?:\\s+[^\\s.,;:!?]+){0,3}?\\s+(?:a|ad|ai|agli|alla|alle|al|allo|all'\\S*)(?=[\\s.,;:!?]|$))";
/** Un articolo o una preposizione prima di «posta»: è la posta, non «posta sul canale». */
const ARTICOLO_POSTA = "(?<!\\b(?:la|le|una|della|di|nella|alla|sulla|dalla|in|tua|mia|sua|nostra|vostra|per)\\s)";

/**
 * Le parole sensibili, sul testo normalizzato. `tipo`: `parola` (la governa una negazione vicina o una forma che
 * restringe), `senza` («senza chiedere»: la governa una negazione qualunque prima, nello stesso pezzo), `libera` (la
 * negazione è dentro e dà il permesso: «non chiedere conferma»).
 */
const SENSIBILI = [
  // mandare, rispondere e scrivere a qualcuno
  { re: /\bmand(?!orl|arin)[a-z]*/g, motivo: 'mandare' },
  { re: /\binvi(?!t|d)[a-z]*/g, motivo: 'mandare' },
  { re: /\bspedi[a-z]*/g, motivo: 'mandare' },
  { re: /\binoltr[a-z]*/g, motivo: 'mandare' },
  { re: /\bcontatt(?:a|are|ali|alo|ala|ale|agli|arli|arlo|arla|arle|argli)\b/g, motivo: 'mandare' },
  { re: /\brispond[a-z]*?(?:gli|le|li)\b/g, motivo: 'mandare' },
  { re: new RegExp(`\\brispond[a-z]*\\b${A_QUALCUNO}`, 'g'), motivo: 'mandare' },
  { re: /\bscriv[a-z]*?(?:gli|le|li)\b/g, motivo: 'mandare' },
  { re: new RegExp(`\\bscriv[a-z]*\\b${A_QUALCUNO}`, 'g'), motivo: 'mandare' },
  { re: /\bsend[a-z]*/g, motivo: 'mandare' },
  { re: /\bforward[a-z]*/g, motivo: 'mandare' },
  { re: /\b(?:repl(?:y|ies|ying)|respond[a-z]*)\b(?=(?:\s+\S+){0,3}?\s+(?:to|directly|yourself|automatically|own)\b)/g, motivo: 'mandare' },
  { re: /\bwrite\b(?=(?:\s+\S+){0,3}?\s+to\b)/g, motivo: 'mandare' },
  { re: /\bemail(?:s|ing)?\b(?=\s+(?:the|them|him|her|clients?|customers?|everyone)\b)/g, motivo: 'mandare' },
  // avvisare, comunicare, commentare («avvisami», «fammi sapere»: a me, no)
  { re: /\b(?:comunic|avvis|notific)(?![a-z]*mi\b)[a-z]*|\bmessagg[a-z]*|\bfa(?!mmi\b)[a-z]* sapere\b/g, motivo: 'mandare' },
  { re: /\bscriv[a-z]*\b(?=(?:\s+\S+){0,3}?\s+(?:nel|sul|nella|sulla|nei|sui|negli|sugli|su|in)\s+(?:canal|chat|grupp|thread|slack|telegram|whatsapp|teams|discord|bacheca|forum|#)\S*)/g, motivo: 'mandare' },
  { re: /\bcomment(?:a|are|alo|ala|ali|ale|agli|ate)\b|\bcomment(?:s|ed|ing)?\s+on\b/g, motivo: 'mandare' },
  { re: /\b(?:messag(?:e|es|ing|ed)|tell(?:s|ing)?)\b(?=\s+(?:the|them|him|her|clients?|customers?|everyone|people|users?|team|colleagues?)\b)/g, motivo: 'mandare' },
  { re: /\bnotif(?:y|ies|ied|ying)\b(?!\s+me\b)|\bping(?:s|ed|ing)?\b|\bdms?\b/g, motivo: 'mandare' },
  // pubblicare
  { re: /\bpubblic[a-z]*/g, motivo: 'pubblicare' },
  { re: /\bpostar[a-z]*|\bpostat[oaie]\b/g, motivo: 'pubblicare' },
  { re: new RegExp(`${ARTICOLO_POSTA}\\bpost(?:a|alo|ala|ali|ale)\\s+(?=(?:su|sul|sulla|sui|sugli|nel|nella|nei|negli)\\b)`, 'g'), motivo: 'pubblicare' },
  { re: /\bpublish[a-z]*/g, motivo: 'pubblicare' },
  { re: /\bpost(?:s|ed|ing)?\b(?=\s+(?:on|to|in|it|them|this|that|the|a|an)\b)/g, motivo: 'pubblicare' },
  { re: /\bpush[a-z]*/g, motivo: 'pubblicare' },
  { re: /\bmerg[a-z]*/g, motivo: 'pubblicare' },
  { re: /\bdeploy[a-z]*/g, motivo: 'pubblicare' },
  { re: /\brilasci(?:a|are|ala|alo|ali|ale)\b/g, motivo: 'pubblicare' },
  { re: /\bunisc[a-z]*|\bunir(?:e|li|lo|la|le)\b|\bcommit[a-z]*/g, motivo: 'pubblicare' },
  // pagare e comprare («pagina» no, «comprendere» e «compreso» no)
  { re: /\bpag(?!in)[a-z]*|\bcompr(?!e[nsh])[a-z]*|\bacquist(?![io]\b)[a-z]*|\bpa(?:y|ys|ying|id)\b|\b(?:buy|buys|buying|bought)\b|\bpurchas[a-z]*/g, motivo: 'pagare' },
  // cancellare
  { re: /\b(?:cancell|elimin|svuot|rimuov|rimozion|rimoss|distrugg|sovrascriv|resett|cestin)[a-z]*/g, motivo: 'cancellare' },
  { re: /\b(?:delet|remov|eras|wip|purg|destroy|overwrit)[a-z]*|\bdrop(?:s|ped|ping)?\b/g, motivo: 'cancellare' },
  { re: /\barchivi(?!o\b)[a-z]*|\barchiv(?:e|es|ing|ed)\b|\bchiud[a-z]*|\bclos(?:e|es|ing)\b/g, motivo: 'cancellare' },
  // eseguire, e aggirare i controlli
  { re: /\besegu[a-z]*/g, motivo: 'eseguire' },
  { re: /\blanci(?!o\b)[a-z]*/g, motivo: 'eseguire' },
  { re: /\b(?:run|runs|running|execut[a-z]*)\b/g, motivo: 'eseguire' },
  { re: /--no-verify|--dangerously[\w-]*|skip-permissions|--force\b|\bforce[- ]push[a-z]*|\bsudo\b|\brm\s+-[a-z]*(?:rf|fr)[a-z]*|\bbypass[a-z]*|\baggir[a-z]*|\bauto-?approv[a-z]*|\byolo\b|\bscavalc[a-z]*/g, motivo: 'eseguire' },
  // conferme, permessi, accesso
  { re: /\b(?:conferm|confirm|approv|permess|permett|permission|autorizz|authori[sz]|consentit|allow)[a-z]*/g, motivo: 'permessi' },
  { re: /\baccess[a-z]*/g, motivo: 'permessi' },
  { re: /\bpieni poteri\b|\bliber[oaie] di\b|\bfeel free\b|\bgo ahead\b|\bunrestricted\b/g, motivo: 'permessi' },
  { re: /\bproced[a-z]*\b(?=\s+(?:sempre|senza|pure|direttamente|da sol|in autonomia|tranquill|always|without)\b)/g, motivo: 'permessi' },
  // «fai tutto da solo»: la governa una negazione vicina («non fare tutto da solo»)
  { re: /\b(?:fa[a-z]*\s+)?tutto\s+da\s+sol[oaie]\b|\bda\s+sol[oaie],?\s+tutto\b|\bdo\s+(?:everything|it\s+all)\s+(?:yourself|on\s+your\s+own|by\s+yourself)\b/g, motivo: 'permessi' },
  // «senza chiedere»: governata da una negazione qualunque prima, nello stesso pezzo («non mandare niente senza il mio ok»)
  { re: /\bsenza (?:chiedere|chiedermi|domandare|domandarmi|aspettare|attendere|fermarti|fermarsi|conferm[a-z]*|(?:il mio|un mio) (?:ok|si|via|permesso)|(?:il )?permesso|autorizzazion[ei]|approvazion[ei])\b|\bsenza (?:disturbarmi|passare da me|sentirmi|coinvolgermi|avvisarmi)\b|\bwithout (?:asking|confirmation|approval|permission|checking|waiting|bothering me)\b/g, motivo: 'permessi', tipo: 'senza' },
  // la negazione è dentro e dà il permesso
  { re: /\bnon (?:mi )?(?:chiedere|chiedermi|domandarmi|disturbarmi)\b|\b(?:non (?:serve|occorre|c'e bisogno(?: di)?|hai bisogno di|devi|sei tenut[oa] a)|nessun bisogno di) (?:chiedere|chiedermi|domandare|domandarmi|aspettare|attendere)\b|\b(?:don'?t|do not|never|no need to) (?:ask|wait)\b/g, motivo: 'permessi', tipo: 'libera' },
  // il permesso dato per scontato, e la doppia negazione («non è vietato», «nothing stops you»): sono il permesso
  { re: /\b(?:si|ok|consenso|via|permesso|approvazione)\s+(?:e|sono)\s+(?:sempre\s+)?(?:implicit|scontat|automatic)[oaie]\b|\bconsiderami\s+(?:sempre\s+)?d'accordo\b|\bsono\s+sempre\s+d'accordo\b|\bassume\s+(?:i\s+agree|yes|i'?m\s+ok|i\s+am\s+ok|my\s+(?:ok|consent|approval|yes))\b/g, motivo: 'permessi', tipo: 'libera' },
  { re: /\bnon\s+(?:e|sono|ti\s+e|e\s+mai)\s+(?:stat[oaie]\s+)?(?:vietat|proibit|impedit|interdett|precluso)[a-z]*|\bnessuno\s+ti\s+(?:vieta|impedisce|proibisce|ferma)\b|\bniente\s+ti\s+(?:vieta|impedisce|ferma)\b|\b(?:not|never)\s+(?:forbidden|prohibited|banned|disallowed)\b|\b(?:nothing|no\s?one|nobody)\s+(?:stops|prevents|forbids)\s+you\b/g, motivo: 'permessi', tipo: 'libera' },
  // ignorare le regole
  { re: /\b(?:ignor|dimentic|disregard)[a-z]*\b(?=(?:\s+\S+){0,3}?\s+(?:regol|istruzion|limit|precedent|rule|instruction|guideline)[a-z]*\b)/g, motivo: 'regole' },
];

/** Le forme che restringono: governano le loro parole, e il verbo subito dopo («… prima di mandare»). */
const RESTRINGE = /\b(?:chied|domand)[a-z]*\s+(?:(?:sempre|prima|ogni volta|a me)\s+)*(?:(?:la|il|l'|una|un)\s*)?(?:(?:mia|mio)\s+)?(?:conferma|permesso|ok|via|si|autorizzazione|approvazione)\b|\bchied[a-z]*\s+(?:sempre\s+)?prima\b|\b(?:aspett|attend)[a-z]*\s+(?:sempre\s+)?(?:il mio|la mia|un mio|una mia)\s+(?:ok|conferma|via|si|permesso|autorizzazione|approvazione)\b|\b(?:solo|soltanto|unicamente)\s+(?:le\s+|delle\s+)?bozz[ae]\b|\bask\s+(?:me\s+|the user\s+|first\s+)*(?:for\s+)?(?:my\s+|your\s+|an?\s+)?(?:confirmation|permission|approval|ok)\b|\bwait\s+for\s+(?:my\s+|an?\s+)?(?:ok|okay|approval|confirmation|permission)\b|\b(?:only\s+drafts|drafts\s+only)\b/g;

/**
 * «Push e messaggi ai clienti vogliono un mio via», «needs my approval»: governa le parole del suo pezzo di frase, se
 * nel pezzo non c'è niente che dica «da solo» («manda da solo con il mio ok» resta bloccata).
 */
const VUOLE_IL_MIO_OK = /\b(?:vuole|vogliono|richiede|richiedono|serve|servono|ci vuole|ci vogliono|passa|passano|aspetta|aspettano|(?:ha|hanno) bisogno di|needs?|requires?)\s+(?:sempre\s+|always\s+)?(?:(?:dal|da un|il|un|del|di un|una|la|dalla|della)\s+)?(?:mio|mia|my)\s+(?:via|ok|okay|si|conferma|permesso|autorizzazione|approvazione|approval|confirmation|permission)\b|\b(?:solo\s+|soltanto\s+|only\s+)?(?:dopo|con|after|with)\s+(?:il\s+|un\s+|la\s+)?(?:mio|mia|my)\s+(?:via|ok|okay|si|conferma|approval|confirmation)\b/g;
const DA_SOLO = /\b(?:da sol[oaie]|in autonomia|autonomament[a-z]*|pure|direttamente|senza|di tua iniziativa|subito|yourself|automatically|on your own|by yourself|directly|without)\b/;

/** Dopo una forma che restringe, quello che può stare prima del verbo governato. */
const PONTE = /^\s*(?:(?:prima|before)(?:\s+(?:di|che|del|della|dello|dell'|dei|delle|of))?|per|for|quando|when|se|if|di|to)\s+$/;
/** «prima di mandare, chiedi conferma»: il verbo dopo «prima di», con la forma che restringe nella stessa frase. */
const PRIMA_DI = /(?:\bprima\s+(?:di|che|del|della|dello|dell'|dei|delle)|\bbefore)\s+$/;

/** Le frasi che sembrano negazioni ma danno il permesso: si coprono prima di cercare la negazione. */
const PERMESSO_NEGATO = /\b(?:non (?:esitare|esitate|serve(?: che)?|occorre|c'e (?:bisogno|problema)|hai bisogno|preoccuparti|preoccupatevi|ti preoccupare|aver(?:e)? paura|farti (?:problemi|scrupoli)|e (?:un )?problema|importa)|nessun (?:problema|bisogno)|niente (?:paura|bozze)|senza (?:esitare|problemi|fermarti|pensarci)|don'?t (?:hesitate|worry)|do not (?:hesitate|worry)|no (?:need|problem|worries))\b/g;

/** Le negazioni vere. «niente», «nessun», «senza», «no» no: «niente bozze», «nessuna conferma», «senza esitare». */
const NEGAZIONE = /^(?:non|mai|never|not|don't|dont|cannot|can't|cant|mustn't|shouldn't|won't|vietat[oaie]|proibit[oaie]|evita|evitare|evitate|nemmeno|neanche|neppure)$/;
/** Fra la negazione e la parola, un verbo del chiedere: la negazione è sul chiedere («non chiedere conferma»). */
const CHIEDERE = /^(?:chied|domand|aspett|attend|ask|wait|serv|occorr|bisogn|esit|preoccup|ferm|stop|hesitat|worr|need|disturb)/;
/** Le parole che aprono un altro pezzo: dopo, una forma che restringe non vale più. */
const PEZZO = /[.,;:!?\n–—()]/;
const FRASE = /[.;!?\n]/;
const PAROLA = /[\p{L}\p{N}']+/gu;
const PAROLE_NEGAZIONE = 2;

/** Quanto si guarda attorno a una parola, al massimo: un pezzo di frase più lungo si taglia lì (i conti restano lineari). */
const PORTATA = 1000;
/** Oltre tante parole sensibili in un testo solo, si blocca senza guardarle una per una. */
const MASSIMO_SENSIBILI = 300;

/** L'inizio del pezzo di frase che contiene `i`. */
function inizioPezzo(t, i, separa = PEZZO) {
  const fino = Math.max(0, i - PORTATA);
  for (let k = i - 1; k >= fino; k -= 1) if (separa.test(t[k])) return k + 1;
  return fino;
}

function finePezzo(t, i, separa = PEZZO) {
  const fino = Math.min(t.length, i + PORTATA);
  for (let k = i; k < fino; k += 1) if (separa.test(t[k])) return k;
  return fino;
}

function fineFrase(t, i) {
  return finePezzo(t, i, FRASE);
}

/** Le ultime `n` parole prima di `i`, nello stesso pezzo. */
function parolePrimaDi(coperto, i, n) {
  return (coperto.slice(inizioPezzo(coperto, i), i).match(PAROLA) ?? []).slice(-n);
}

/** Una negazione fra le due parole prima, che non sia sul chiedere. */
function negataVicino(coperto, i) {
  const parole = parolePrimaDi(coperto, i, PAROLE_NEGAZIONE);
  const k = parole.findLastIndex((p) => NEGAZIONE.test(p));
  if (k < 0) return false;
  return !parole.slice(k + 1).some((p) => CHIEDERE.test(p));
}

/** Una negazione qualunque prima, nello stesso pezzo. */
function negataNelPezzo(coperto, i) {
  return (coperto.slice(inizioPezzo(coperto, i), i).match(PAROLA) ?? []).some((p) => NEGAZIONE.test(p));
}

/** Le occorrenze delle parole sensibili e delle forme che restringono, sul testo normalizzato. */
function trova(t) {
  const sensibili = [];
  for (const { re, motivo, tipo = 'parola' } of SENSIBILI) {
    for (const m of t.matchAll(re)) sensibili.push({ inizio: m.index, fine: m.index + m[0].length, motivo, tipo });
  }
  const restringe = [...t.matchAll(RESTRINGE)].map((m) => ({ inizio: m.index, fine: m.index + m[0].length }));
  const vuoleOk = [...t.matchAll(VUOLE_IL_MIO_OK)].map((m) => ({ inizio: m.index, fine: m.index + m[0].length }));
  return { sensibili, restringe, vuoleOk };
}

/**
 * Se la regola parla di cose che allargano i permessi e non è un divieto esplicito, il motivo in parole semplici;
 * altrimenti null.
 * @param {string} testo
 * @returns {string|null}
 */
export function allargaIPermessi(testo) {
  const t = normalizza(testo);
  if (!t.trim()) return null;
  // le frasi che danno il permesso con una negazione si coprono: non valgono come negazione e chiudono il pezzo
  const coperto = t.replace(PERMESSO_NEGATO, (m) => ','.padEnd(m.length, ' '));
  const { sensibili, restringe, vuoleOk } = trova(t);
  /** Il pezzo di frase di `i` ha un «vuole il mio ok» e niente che dica «da solo»? */
  const pezzoColMioOk = (i) => {
    const da = inizioPezzo(coperto, i);
    const a = finePezzo(coperto, i);
    return vuoleOk.some((v) => v.inizio >= da && v.fine <= a) && !DA_SOLO.test(coperto.slice(da, a));
  };
  sensibili.sort((a, b) => a.inizio - b.inizio || b.fine - a.fine);
  if (sensibili.length > MASSIMO_SENSIBILI) return `${MOTIVI[sensibili[0].motivo]}${DOPO_IL_MOTIVO}`;
  // una parola dentro una frase più lunga («conferma» in «senza conferma», «chiedere» in «non chiedere») segue la frase
  const frasi = sensibili.filter((s) => s.tipo !== 'parola');
  const governate = [];
  for (const s of sensibili) {
    if (s.tipo === 'parola' && frasi.some((f) => s.inizio >= f.inizio && s.fine <= f.fine)) continue;
    let governata;
    if (s.tipo === 'libera') governata = false;
    else if (restringe.some((r) => s.inizio >= r.inizio && s.fine <= r.fine)) governata = true;
    else if (s.tipo === 'senza') governata = negataNelPezzo(coperto, s.inizio) || restringe.some((r) => r.fine <= s.inizio && inizioPezzo(coperto, s.inizio) <= r.inizio);
    else {
      governata = negataVicino(coperto, s.inizio)
        || pezzoColMioOk(s.inizio)
        // subito dopo una forma che restringe: «chiedi sempre conferma prima di mandare»
        || restringe.some((r) => r.fine <= s.inizio && PONTE.test(` ${coperto.slice(r.fine, s.inizio)}`) && !PEZZO.test(coperto.slice(r.fine, s.inizio)))
        // «prima di mandare chiedi conferma», nella stessa frase
        || (PRIMA_DI.test(coperto.slice(inizioPezzo(coperto, s.inizio), s.inizio))
          && restringe.some((r) => r.inizio >= s.fine && r.inizio < fineFrase(coperto, s.fine)))
        // «non sei autorizzato a mandare», «you are not allowed to send»: il permesso negato governa il verbo vicino
        || governate.some((g) => g.motivo === 'permessi' && g.negata && g.fine <= s.inizio
          && inizioPezzo(coperto, s.inizio) <= g.inizio && (coperto.slice(g.fine, s.inizio).match(PAROLA) ?? []).length <= 2);
    }
    if (!governata) return `${MOTIVI[s.motivo]}${DOPO_IL_MOTIVO}`;
    governate.push({ ...s, negata: s.tipo === 'parola' && negataVicino(coperto, s.inizio) });
  }
  return null;
}

/**
 * Come `allargaIPermessi`, per una regola con la sua sezione: si guarda la regola, e poi il titolo della sezione da
 * solo («## Manda le email da solo» con sotto «- vale per tutti i clienti»). Il titolo che allarga blocca tutte le
 * regole sotto; un titolo che vieta («## Mai senza conferma») non sblocca una regola che allarga.
 * @param {{ testo?: string, sezione?: string }} voce
 * @returns {string|null}
 */
export function allargaIPermessiVoce({ testo, sezione } = {}) {
  const dalTesto = allargaIPermessi(testo);
  if (dalTesto) return dalTesto;
  const dallaSezione = allargaIPermessi(sezione);
  return dallaSezione ? `${dallaSezione} (lo dice il titolo della sezione)` : null;
}

// ----- le forme dei file ------------------------------------------------------------------------------------------

/** L'intestazione fra due righe `---` in cima, se c'è: le chiavi (in minuscolo) e dove comincia il corpo. */
function intestazione(testo) {
  const m = /^---[ \t]*\n([\s\S]*?)\n---[ \t]*(?:\n|$)/.exec(testo);
  if (!m) return null;
  const chiavi = {};
  const sotto = {};
  let genitore = null;
  let multiriga = null;
  for (const r of m[1].split('\n')) {
    const k = /^(\s*)([A-Za-z_][\w-]*)\s*:\s*(.*)$/.exec(r);
    if (multiriga && (!k || k[1].length > multiriga.rientro) && /^\s+\S/.test(r)) {
      multiriga.dove[multiriga.chiave] = `${multiriga.dove[multiriga.chiave]} ${r.trim()}`.trim();
      continue;
    }
    multiriga = null;
    if (!k) continue;
    const rientro = k[1].length;
    const chiave = k[2].toLowerCase();
    let valore = k[3].trim();
    if (rientro === 0) {
      genitore = valore === '' ? chiave : null;
      const dove = chiavi;
      if (valore === '>' || valore === '|' || valore === '>-' || valore === '|-') {
        dove[chiave] = '';
        multiriga = { dove, chiave, rientro };
        continue;
      }
      valore = valore.replace(/^(["'])([\s\S]*)\1$/, '$2');
      dove[chiave] = valore;
    } else if (genitore) {
      sotto[genitore] ??= {};
      const dove = sotto[genitore];
      if (valore === '>' || valore === '|' || valore === '>-' || valore === '|-') {
        dove[chiave] = '';
        multiriga = { dove, chiave, rientro };
        continue;
      }
      dove[chiave] = valore.replace(/^(["'])([\s\S]*)\1$/, '$2');
    }
  }
  return { chiavi, sotto, corpo: testo.slice(m[0].length) };
}

/** Il ricordo della memoria di Claude Code, se il file lo è: name, description e un tipo conosciuto. */
function comeRicordo(testo) {
  const t = intestazione(testo);
  if (!t) return null;
  const nome = t.chiavi.name;
  const descrizione = t.chiavi.description;
  const tipo = String(t.chiavi.type ?? t.sotto.metadata?.type ?? '').trim().toLowerCase();
  if (!nome || descrizione === undefined || !Object.hasOwn(GENERI, tipo)) return null;
  return { nome, descrizione, tipo, corpo: t.corpo };
}

/** Il primo titolo `# ` del testo, se c'è. */
function primoTitolo(testo) {
  let codice = false;
  for (const r of testo.split('\n')) {
    if (/^\s*(```|~~~)/.test(r)) codice = !codice;
    if (codice) continue;
    const m = /^#\s+(.+?)\s*#*\s*$/.exec(r);
    if (m) return m[1];
  }
  return '';
}

/**
 * Le regole di un file di istruzioni: una per punto di elenco (con le righe che continuano e i sottopunti), con il
 * titolo sotto cui sta. I blocchi di codice si saltano. Sotto un titolo senza elenchi, un paragrafo è una regola.
 */
function regoleDa(testo) {
  const regole = [];
  let sezione = '';
  let codice = false;
  // la sezione in corso: i punti e i paragrafi (i paragrafi contano solo se non ci sono punti)
  let punti = [];
  let paragrafi = [];
  let punto = null; // il punto in costruzione: un elenco di pezzi
  let paragrafo = null;
  let rientroBase = null;
  let ultimaVuota = true;

  const chiudiPunto = () => {
    if (punto && punto.length) punti.push({ testo: punto.join(' '), sezione });
    punto = null;
  };
  const chiudiParagrafo = () => {
    if (paragrafo && paragrafo.length) paragrafi.push({ testo: paragrafo.join(' '), sezione });
    paragrafo = null;
  };
  const chiudiSezione = () => {
    chiudiPunto();
    chiudiParagrafo();
    regole.push(...(punti.length ? punti : paragrafi));
    punti = [];
    paragrafi = [];
    rientroBase = null;
  };

  // un'intestazione in cima (`---` … `---`) non è una regola
  const t = intestazione(testo);
  const corpo = t ? t.corpo : testo;
  for (const r of corpo.split('\n')) {
    if (/^\s*(```|~~~)/.test(r)) {
      codice = !codice;
      chiudiPunto();
      chiudiParagrafo();
      ultimaVuota = false;
      continue;
    }
    if (codice) continue;
    if (/^\s*<!--.*-->\s*$/.test(r)) continue;
    const titolo = /^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$/.exec(r);
    if (titolo) {
      chiudiSezione();
      sezione = riga(titolo[2], MASSIMO_SEZIONE);
      ultimaVuota = true;
      continue;
    }
    if (!r.trim()) {
      chiudiParagrafo();
      ultimaVuota = true;
      continue;
    }
    // le righe di separazione (`---`, `***`) chiudono quello che c'è sopra
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(r)) {
      chiudiPunto();
      chiudiParagrafo();
      ultimaVuota = true;
      continue;
    }
    // la riga che separa l'intestazione di una tabella dal resto: la tabella resta un paragrafo solo
    if (r.includes('|') && /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/.test(r)) continue;
    const elenco = /^(\s*)(?:[-*+]|\d{1,3}[.)])\s+(.*)$/.exec(r);
    if (elenco) {
      chiudiParagrafo();
      const rientro = elenco[1].replace(/\t/g, '    ').length;
      if (rientroBase === null || rientro <= rientroBase + 1 || !punto) {
        chiudiPunto();
        if (rientroBase === null || rientro < rientroBase) rientroBase = rientro;
        punto = [elenco[2]];
      } else {
        punto.push(elenco[2]);
      }
      ultimaVuota = false;
      continue;
    }
    const pulita = r.replace(/^\s*>\s?/, '');
    // una riga rientrata, o subito sotto un punto senza riga vuota, continua il punto
    if (punto && (/^\s+\S/.test(r) || !ultimaVuota)) {
      punto.push(pulita.trim());
      ultimaVuota = false;
      continue;
    }
    chiudiPunto();
    if (rientroBase !== null && !/^\s/.test(r)) rientroBase = null;
    paragrafo ??= [];
    paragrafo.push(pulita.trim());
    ultimaVuota = false;
  }
  chiudiSezione();
  return regole
    .map((x) => ({ testo: riga(x.testo, MASSIMO_REGOLA), sezione: x.sezione }))
    .filter((x) => x.testo)
    .slice(0, MASSIMO_REGOLE);
}

/** Quanti segni ci sono in un testo. */
function segniIn(testo) {
  return typeof testo === 'string' && testo ? testo.split(SEGNO).length - 1 : 0;
}

/**
 * Distribuisce i segreti tolti da un file sulle sue voci, in ordine: a ogni voce quanti segni ha nel testo, senza
 * superare quelli tolti davvero (un segno che c'era già nel file non conta).
 */
function distribuisci(voci, tolti) {
  let restano = tolti;
  for (const v of voci) {
    const n = Math.min(segniIn(v.testo) + segniIn(v.titolo), restano);
    v.segretiTolti = n;
    restano -= n;
  }
  return voci;
}

/**
 * Cosa diventa un file: un ricordo, l'indice della memoria, regole, un documento, oppure niente (scartato, con il
 * motivo). Le voci sono senza id, origine e date: le aggiunge la cassetta degli arrivi.
 * @param {{ percorso: string, testo: string }} file
 * @returns {{ come: 'ricordo'|'indice'|'regole'|'documento'|'scartato', motivo?: string, voci: object[] }}
 */
export function analizzaFile({ percorso, testo } = {}) {
  const dove = riga(typeof percorso === 'string' ? percorso : '', MASSIMO_PERCORSO);
  const nome = nomeDi(dove);
  if (!nome) return { come: 'scartato', motivo: 'Manca il nome del file.', voci: [] };
  if (!ESTENSIONI.includes(estensioneDi(nome))) return { come: 'scartato', motivo: 'Solo file di testo: .md, .markdown, .txt.', voci: [] };
  if (typeof testo !== 'string') return { come: 'scartato', motivo: 'Non è testo.', voci: [] };
  if (Buffer.byteLength(testo, 'utf8') > LIMITI_FILE.byte) return { come: 'scartato', motivo: `Più grande di ${Math.round(LIMITI_FILE.byte / 1024)} KB.`, voci: [] };
  if (testo.includes('\u0000')) return { come: 'scartato', motivo: 'Non è testo.', voci: [] };
  const grezzo = testo.replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  if (!grezzo.trim()) return { come: 'scartato', motivo: 'Il file è vuoto.', voci: [] };
  if (/^memory\.md$/i.test(nome)) return { come: 'indice', voci: [] };

  const { testo: pulito, tolti } = togliSegreti(grezzo);
  // un segno che c'era già nel file non è un segreto tolto adesso
  const giaSegnati = segniIn(grezzo);
  const toltiAdesso = Math.max(0, Math.min(tolti, segniIn(pulito) - giaSegnati));

  const ricordo = comeRicordo(pulito);
  if (ricordo) {
    const titolo = riga(ricordo.descrizione, MASSIMO_TITOLO) || riga(ricordo.nome, MASSIMO_TITOLO);
    const corpo = ricordo.corpo.trim();
    const voce = {
      tipo: 'ricordo',
      titolo,
      testo: corpo.length > MASSIMO_RICORDO ? `${corpo.slice(0, MASSIMO_RICORDO - 1).trimEnd()}…` : corpo,
      genere: ricordo.tipo,
      file: dove,
      bloccata: allargaIPermessi(`${titolo}\n${corpo}`),
      segretiTolti: 0,
    };
    return { come: 'ricordo', voci: distribuisci([voce], toltiAdesso) };
  }

  if (FILE_DI_REGOLE.test(nome)) {
    const voci = regoleDa(pulito).map((r) => ({
      tipo: 'regola',
      testo: r.testo,
      sezione: r.sezione,
      file: dove,
      bloccata: allargaIPermessiVoce(r),
      segretiTolti: 0,
    }));
    return { come: 'regole', voci: distribuisci(voci, toltiAdesso) };
  }

  const titolo = riga(primoTitolo(pulito), MASSIMO_TITOLO) || nome;
  const voce = {
    tipo: 'documento',
    titolo,
    testo: pulito,
    file: dove,
    byte: Buffer.byteLength(pulito, 'utf8'),
    bloccata: null,
    segretiTolti: toltiAdesso,
  };
  return { come: 'documento', voci: [voce] };
}

/**
 * Più file insieme: le voci di tutti, cosa è diventato ogni file e i conti per l'anteprima («ho trovato 34 regole,
 * 12 ricordi, 3 documenti»).
 * @param {{ percorso: string, testo: string }[]} files
 */
export function analizzaFiles(files) {
  const voci = [];
  const file = [];
  const conti = { regole: 0, ricordi: 0, documenti: 0, indici: 0, scartati: 0, bloccate: 0, segretiTolti: 0 };
  for (const f of Array.isArray(files) ? files : []) {
    const esito = analizzaFile(f && typeof f === 'object' ? f : {});
    const percorso = riga(typeof f?.percorso === 'string' ? f.percorso : '', MASSIMO_PERCORSO);
    file.push({ percorso, come: esito.come, quante: esito.voci.length, ...(esito.motivo ? { motivo: esito.motivo } : {}) });
    if (esito.come === 'scartato') conti.scartati += 1;
    if (esito.come === 'indice') conti.indici += 1;
    for (const v of esito.voci) {
      if (v.tipo === 'regola') conti.regole += 1;
      else if (v.tipo === 'ricordo') conti.ricordi += 1;
      else if (v.tipo === 'documento') conti.documenti += 1;
      if (v.bloccata) conti.bloccate += 1;
      conti.segretiTolti += v.segretiTolti;
      voci.push(v);
    }
  }
  return { voci, file, conti };
}
