// «Come mando i messaggi»: Manuale o Automatico (pagina «Cosa può fare», WV-197 TAPPA B).
//
// In Manuale (di serie) l'assistente prepara le bozze e invia la persona: tutto com'era, il freno dà le stesse risposte
// della 0.3.0. In Automatico manda da solo, ma solo dove la persona lo ha acceso canale per canale (Slack, posta,
// commenti ai task), solo ai colleghi, dopo un'attesa che si può annullare e sotto un tetto al giorno. Le garanzie le dà
// il codice, non la buona volontà del modello:
//
// 1. le scelte stanno in `permessi.json` (lib/permessi.mjs), che il cervello non legge e non scrive: le cambia solo la
//    persona dalla pagina, con un passo esplicito per Automatico e per ogni canale;
// 2. il cervello non chiama mai lo strumento che invia di sua iniziativa: chiede l'invio al programma
//    (`jarvis.mjs invia`), che controlla da dove nasce (un ordine della persona in chat, un adattamento «su misura»
//    approvato, la risposta a un messaggio ricevuto), i destinatari (solo colleghi: un esterno e tutto resta bozza), che
//    non ci siano allegati o chiavi, e il tetto del giorno. Poi lo mette in coda in `dati/invii.json`;
// 3. il pannello lo mostra con il testo intero, il destinatario e «Annulla». Solo il PANNELLO, acceso, quando l'attesa è
//    finita e nessuno ha annullato, lo segna «pronto» e dà al cervello l'ordine di mandarlo;
// 4. il gancio (cervello/ganci/freno.mjs) lascia passare lo strumento che invia solo se trova un invio «pronto» con lo
//    stesso strumento e gli stessi argomenti, parola per parola, non annullato, non già usato, con il pannello acceso, e
//    ricontrolla tetto e destinatari. Una volta sola: poi è «inviato» e resta in «Inviati da me».
//
// Gli strumenti che inviano sono negati per nome sempre (anche nei permessi della sessione, scritti all'accensione).
// Con Automatico e il canale acceso esce da quell'elenco SOLO lo strumento che invia di quel canale (`applicaInvii`):
// vale dalla prossima accensione del cervello, mentre spegnere vale subito (il gancio rilegge le scelte a ogni chiamata).

import path from 'node:path';
import { ErroreJarvis } from './errori.mjs';
import { aggiornaJson, idCasuale, leggiJson } from './file.mjs';
import { giornoLocale } from './ore.mjs';
import { chiamaSlack } from './collega/slack.mjs';
import { recintoDisponibile } from './recinto.mjs';

export const FILE_INVII = 'invii.json';
export const CANALI = Object.freeze(['slack', 'posta', 'commenti']);
export const NOMI_CANALI = Object.freeze({ slack: 'Slack', posta: 'Posta', commenti: 'Commenti ai task' });
export const ATTESA = Object.freeze({ base: 2, minimo: 1, massimo: 60 });
export const TETTO = Object.freeze({ base: 20, minimo: 1, massimo: 200 });
export const MASSIMO_DOMINI = 20;
/** Le conversazioni di Slack dove l'assistente può mandare da solo, scelte dalla persona («Dove posso mandare da solo»). */
export const MASSIMO_CONVERSAZIONI = 20;
/** Un identificativo di conversazione di Slack: canale (C), messaggio diretto (D), gruppo (G). */
export const ID_CONVERSAZIONE = /^[CDG][A-Z0-9]{6,20}$/;
/** La frase onesta accanto all'elenco quando la chiave di Slack non c'è (TAPPA D). */
export const SENZA_CHIAVE_SLACK = 'Senza la chiave di Slack non posso controllare chi c\'è in queste conversazioni: mettici solo conversazioni con i tuoi colleghi. Se in un canale c\'è o entra un ospite o un cliente, il messaggio lo legge anche lui.';
export const MASSIMO_TESTO = 4000;
/** Un invio «pronto» va usato entro questo tempo: dopo, torna bozza. */
export const VALIDITA_PRONTO_MS = 15 * 60000;
/** Quanto si tiene la storia di «Inviati da me», e quante voci al massimo. */
const TENUTA_MS = 30 * 86400000;
const MASSIMO_VOCI = 300;
/** Le bozze tenute: le più recenti. Gli invii veri di oggi non si tolgono mai (contano per il tetto e per la pagina). */
const MASSIMO_BOZZE = 50;
/** Quanti invii (non bozze) possono nascere dalla stessa origine: un ordine, un adattamento, un messaggio di un collega. */
export const MASSIMO_PER_ORIGINE = 3;
/** Un invio Slack diventa «pronto» solo se chi è nella conversazione è stato ricontrollato da poco (ricontrollaSlack). */
export const RICONTROLLO_SLACK_MS = 2 * 60000;
/** Il pannello si considera acceso se ha fatto il suo passo da meno di così (lo fa ogni 5 secondi). */
export const PANNELLO_VIVO_MS = 30000;
/** Un ordine della persona vale come origine di un invio per un giorno. */
const VALIDITA_ORDINE_MS = 24 * 3600000;
/** Quante persone, al massimo, si controllano in una conversazione di Slack prima di dire «troppe». */
const MASSIMO_MEMBRI = 1000;
/** Quanti invii possono aspettare insieme. */
const MASSIMO_IN_ATTESA = 20;

/**
 * Le caselle di posta di tutti (Gmail, Outlook, iCloud…): non sono «i miei colleghi». Scritte lì aprirebbero la posta
 * automatica verso chiunque.
 */
const DOMINI_DI_TUTTI = new Set([
  'gmail.com', 'googlemail.com', 'outlook.com', 'outlook.it', 'hotmail.com', 'hotmail.it', 'live.com', 'live.it', 'msn.com',
  'yahoo.com', 'yahoo.it', 'ymail.com', 'icloud.com', 'me.com', 'mac.com', 'aol.com', 'proton.me', 'protonmail.com', 'pm.me',
  'gmx.com', 'gmx.net', 'gmx.de', 'gmx.it', 'libero.it', 'virgilio.it', 'alice.it', 'tim.it', 'tin.it', 'tiscali.it', 'email.it',
  'inwind.it', 'fastwebnet.it', 'yandex.com', 'yandex.ru', 'mail.ru', 'zoho.com', 'tutanota.com', 'tuta.io', 'hey.com',
  'mail.com', 'qq.com', '163.com', 'pec.it', 'legalmail.it', 'postecert.it', 'arubapec.it',
]);

/** Le chiavi che un testo inviato non può contenere (lo stesso tipo di cose che il freno chiama «chiavi e credenziali»). */
const CHIAVI_NEL_TESTO = /-----BEGIN [A-Z ]*PRIVATE KEY-----|\bAKIA[0-9A-Z]{16}\b|\bxox[abpors]-[A-Za-z0-9-]{10,}|\bgh[pousr]_[A-Za-z0-9]{20,}|\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{20,}|\bAIza[0-9A-Za-z_-]{30,}|\b(?:password|passwd|pwd|secret|token|api[_-]?key)\s*[=:]\s*\S{6,}/i;

/**
 * Gli argomenti che uno strumento che invia può avere, per canale: tutto il resto (allegati, file, programmazione,
 * «rispondi anche nel canale») non passa. `a`: quelli con i destinatari, `testo`: quelli con il testo.
 */
export const FORME = Object.freeze({
  slack: Object.freeze({ campi: Object.freeze(['channel_id', 'message', 'thread_ts']), obbligatori: Object.freeze(['channel_id', 'message']), a: Object.freeze(['channel_id']), testo: Object.freeze(['message']) }),
  posta: Object.freeze({
    // niente risposte in un filo (threadId, inReplyTo, references): aggiungerebbero destinatari che qui non si vedono
    campi: Object.freeze(['to', 'cc', 'bcc', 'subject', 'body']),
    obbligatori: Object.freeze(['to', 'body']), a: Object.freeze(['to', 'cc', 'bcc']), testo: Object.freeze(['subject', 'body']),
  }),
  commenti: Object.freeze({ campi: Object.freeze(['id', 'body']), obbligatori: Object.freeze(['id', 'body']), a: Object.freeze(['id']), testo: Object.freeze(['body']) }),
});

/** Le scelte di serie: Manuale, tutti i canali spenti, nessun dominio, 2 minuti di attesa, 20 invii al giorno. */
export function inviiSpenti() {
  return { automatico: false, slack: false, posta: false, commenti: false, domini: [], conversazioni: [], attesaMinuti: ATTESA.base, tetto: TETTO.base };
}

/**
 * L'identificativo di una conversazione di Slack da quello che scrive la persona: un link a una conversazione o a un
 * messaggio (`https://<spazio>.slack.com/archives/<ID>[/p…]`, `https://app.slack.com/client/<T…>/<ID>[/…]`) oppure
 * l'identificativo nudo. Vale solo un indirizzo https il cui host è `slack.com` o finisce con `.slack.com`. Null se no.
 */
export function idDaSlack(testo) {
  const t = String(testo ?? '').trim();
  if (!t || t.length > 500) return null;
  if (ID_CONVERSAZIONE.test(t)) return t;
  // `..` (anche scritto %2e%2e) farebbe salvare un ID diverso da quello che si legge nel link
  if (/\.\.|%2e|\\/i.test(t)) return null;
  let u;
  try {
    u = new URL(t);
  } catch {
    return null;
  }
  const host = u.hostname.toLowerCase();
  if (u.protocol !== 'https:' || u.username || u.password || u.port || !(host === 'slack.com' || host.endsWith('.slack.com'))) return null;
  const pezzi = u.pathname.split('/').filter(Boolean);
  let id = null;
  if (pezzi[0] === 'archives') id = pezzi[1];
  else if (pezzi[0] === 'client' && /^[TE][A-Z0-9]{6,20}$/.test(pezzi[1] ?? '')) id = pezzi[2];
  return ID_CONVERSAZIONE.test(id ?? '') ? id : null;
}

/** Il nome che la persona dà a una conversazione: serve solo a lei per riconoscerla, non si controlla. */
export function nomeConversazione(nome) {
  // eslint-disable-next-line no-control-regex
  const n = String(nome ?? '').replace(/[\x00-\x1f\x7f]/g, ' ').replace(/\s+/g, ' ').trim();
  return n.slice(0, 60);
}

function intero(valore, { base, minimo, massimo }) {
  return Number.isInteger(valore) && valore >= minimo && valore <= massimo ? valore : base;
}

/**
 * Le scelte lette dal file, pulite: quello che non va torna come di serie. Un canale acceso senza Automatico non vale,
 * e Automatico senza canali non manda niente.
 */
export function inviiPuliti(grezzo) {
  const g = grezzo && typeof grezzo === 'object' && !Array.isArray(grezzo) ? grezzo : {};
  const automatico = g.automatico === true;
  const domini = [];
  for (const d of Array.isArray(g.domini) ? g.domini : []) {
    try {
      const pulito = controllaDominio(d);
      if (!domini.includes(pulito)) domini.push(pulito);
    } catch {
      // un dominio storto non vale
    }
  }
  const conversazioni = [];
  for (const c of Array.isArray(g.conversazioni) ? g.conversazioni : []) {
    const id = typeof c?.id === 'string' && ID_CONVERSAZIONE.test(c.id) ? c.id : null;
    if (id && !conversazioni.some((x) => x.id === id)) conversazioni.push({ id, nome: (typeof c.nome === 'string' && nomeConversazione(c.nome)) || null });
  }
  return {
    automatico,
    slack: automatico && g.slack === true,
    posta: automatico && g.posta === true,
    commenti: automatico && g.commenti === true,
    domini: domini.slice(0, MASSIMO_DOMINI),
    conversazioni: conversazioni.slice(0, MASSIMO_CONVERSAZIONI),
    attesaMinuti: intero(g.attesaMinuti, ATTESA),
    tetto: intero(g.tetto, TETTO),
  };
}

/**
 * Un dominio di «i miei colleghi», come lo scrive la persona: `acme.it`, `@acme.it`, oppure un indirizzo
 * (`mario@acme.it` → `acme.it`). Niente caselle di tutti (Gmail, Outlook…).
 */
export function controllaDominio(scritto) {
  let d = String(scritto ?? '').trim().toLowerCase();
  if (d.includes('@')) d = d.slice(d.lastIndexOf('@') + 1);
  d = d.replace(/\.$/, '');
  if (!d) throw new ErroreJarvis('Scrivi il dominio della posta dei tuoi colleghi, per esempio acme.it.', { http: 400 });
  if (d.length > 120 || !/^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/.test(d)) {
    throw new ErroreJarvis(`«${String(scritto).slice(0, 60)}» non è un dominio di posta: scrivi la parte dopo la @, per esempio acme.it.`, { http: 400 });
  }
  if (DOMINI_DI_TUTTI.has(d)) {
    throw new ErroreJarvis(`${d} è una casella di posta che usano tutti: non vuol dire «i miei colleghi». Scrivi il dominio della tua azienda.`, { http: 400 });
  }
  return d;
}

// ----- quali strumenti inviano, canale per canale ------------------------------------------------------------

/** Lo strumento che invia della posta, fra quelli visti dal cervello nel connettore: uno con «send» e senza «draft». */
function invioDellaPosta(visti) {
  const parole = (n) => String(n).toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  const buoni = (visti ?? []).filter((n) => {
    const p = parole(n);
    return p.includes('send') && !p.some((x) => ['draft', 'drafts', 'schedule', 'scheduled', 'later', 'all', 'bulk', 'batch', 'forward'].includes(x));
  });
  return buoni.find((n) => /^send_(message|email|mail)$/i.test(n)) ?? (buoni.length === 1 ? buoni[0] : null);
}

/**
 * Gli strumenti che il cervello ha visto davvero nel connettore (lib/collega/connettori.mjs, `visti`), senza
 * `mcp__server__`. Per un connettore che non li annota restano zero: l'invio non si dà per scontato.
 */
function visti(scelta) {
  const prima = `mcp__${scelta?.server}__`;
  const nomi = Array.isArray(scelta?.visti?.nomi) ? scelta.visti.nomi : Array.isArray(scelta?.strumenti) ? scelta.strumenti.map((n) => (String(n).startsWith('mcp__') ? n : `${prima}${n}`)) : [];
  return nomi.filter((n) => typeof n === 'string' && n.startsWith(prima)).map((n) => n.slice(prima.length));
}

/**
 * Per ogni canale: lo strumento che invia (`mcp__server__strumento`), oppure `null` con il perché in parole semplici.
 * Non guarda le scelte della persona: dice solo se il canale, qui, può esistere.
 * @param {object} config la configurazione (dopo applicaConnettori e applicaTaskManager)
 * @param {{ connettori?: object, slackConChiave?: boolean }} [cosa] le scelte «con Claude» (connettori-claude.json) e
 *   se Slack ha una chiave salvata (serve per controllare i destinatari)
 */
export function strumentiDiInvio(config, { connettori = {}, slackConChiave = false, recinto = recintoDisponibile(), conversazioni = inviiPuliti(config?.permessi?.invii).conversazioni } = {}) {
  const fuori = 'C\'è solo nell\'assistente installato.';
  // senza il recinto del sistema (Windows) un programma lanciato dal cervello potrebbe scrivere la coda degli invii
  if (!recinto) {
    const perche = 'Su Windows non c\'è ancora: manca il recinto del sistema che tiene il cervello lontano dalla coda degli invii.';
    return Object.fromEntries(CANALI.map((c) => [c, { strumento: null, perche }]));
  }
  const esito = {};
  // Slack: il connettore «con Claude», e o la chiave di sola lettura per controllare che chi riceve sia un collega, o
  // le conversazioni scelte dalla persona («Dove posso mandare da solo», TAPPA D), o tutte e due
  const slack = connettori?.slack;
  if (!config.installato) esito.slack = { strumento: null, perche: fuori };
  else if (slack?.acceso !== true || typeof slack.server !== 'string') esito.slack = { strumento: null, perche: 'Slack non è collegato «con Claude» in «Collega»: è il connettore con cui mando.' };
  else if (!slackConChiave && !conversazioni.length) esito.slack = { strumento: null, perche: 'Per mandare da solo su Slack ho due strade: scegli qui sotto le conversazioni dove posso farlo («Dove posso mandare da solo»), oppure collega in «Collega» la chiave di Slack di sola lettura, che mi fa controllare che chi riceve sia un tuo collega. Finché non c\'è nessuna delle due, preparo solo bozze.' };
  else esito.slack = { strumento: `mcp__${slack.server}__slack_send_message`, perche: '' };
  // posta: il connettore «con Claude», con uno strumento che invia davvero fra quelli visti alla prima lettura
  const posta = connettori?.posta;
  if (!config.installato) esito.posta = { strumento: null, perche: fuori };
  else if (posta?.acceso !== true || typeof posta.server !== 'string') esito.posta = { strumento: null, perche: 'La posta non è collegata «con Claude» in «Collega»: è il connettore con cui mando.' };
  else if (!visti(posta).length) esito.posta = { strumento: null, perche: 'Non ho verificato che il connettore della posta del tuo Claude sappia inviare (può darsi che sappia solo preparare bozze): per ora la posta resta bozza.' };
  else {
    const invio = invioDellaPosta(visti(posta));
    esito.posta = invio
      ? { strumento: `mcp__${posta.server}__${invio}`, perche: '' }
      : { strumento: null, perche: 'Il connettore della posta del tuo Claude sa solo preparare bozze: l\'invio automatico della posta qui non c\'è.' };
  }
  // commenti ai task: il connettore del task manager collegato
  const server = config.taskManager?.server ?? null;
  esito.commenti = server
    ? { strumento: `mcp__${server}__add_comment`, perche: '' }
    : { strumento: null, perche: 'Il task manager non è collegato in «Collega».' };
  return esito;
}

/**
 * Mette nella configurazione già letta gli strumenti che inviano accesi dalla persona (`config.invii`) e li toglie da
 * «fonti.strumentiNegati», così Claude Code non li nega dai permessi della sessione. Solo in modalità vero, solo con
 * Automatico e il canale acceso, e solo se il nome non è negato già dalla configurazione stessa (file o profilo: quello
 * vince sempre). Si chiama dopo applicaConnettori e applicaTaskManager, che li rimettono negati a ogni giro.
 */
export function applicaInvii(config, { connettori = {}, slackConChiave = false, recinto } = {}) {
  const scelte = config.modo === 'vero' ? inviiPuliti(config.permessi?.invii) : inviiSpenti();
  const possibili = strumentiDiInvio(config, { connettori, slackConChiave, conversazioni: scelte.conversazioni, ...(recinto === undefined ? {} : { recinto }) });
  const base = new Set(config.baseTask?.strumentiNegati ?? config.fonti?.strumentiNegatiBase ?? []);
  const strumenti = {};
  for (const c of CANALI) {
    const s = possibili[c].strumento;
    if (scelte.automatico && scelte[c] && s && !base.has(s)) strumenti[c] = s;
  }
  config.invii = { automatico: scelte.automatico, strumenti, possibili, scelte, slackConChiave: Boolean(slackConChiave) };
  const via = new Set(Object.values(strumenti));
  if (via.size && Array.isArray(config.fonti?.strumentiNegati)) config.fonti.strumentiNegati = config.fonti.strumentiNegati.filter((n) => !via.has(n));
  return config;
}

/** Il canale di uno strumento che invia, se è uno di quelli accesi; altrimenti null. */
export function canaleDi(strumento, invii) {
  for (const c of CANALI) if (invii?.strumenti?.[c] && invii.strumenti[c] === strumento) return c;
  return null;
}

// ----- gli argomenti: forma, destinatari, testo -----------------------------------------------------------------

/** Lo stesso oggetto scritto sempre allo stesso modo: chiavi in ordine. Serve per dire «gli stessi argomenti». */
export function canonico(valore) {
  if (Array.isArray(valore)) return `[${valore.map(canonico).join(',')}]`;
  if (valore && typeof valore === 'object') return `{${Object.keys(valore).sort().map((k) => `${JSON.stringify(k)}:${canonico(valore[k])}`).join(',')}}`;
  return JSON.stringify(valore ?? null);
}

/** Un indirizzo di posta nudo: niente nome davanti, niente `<…>`, così quello che la pagina mostra è quello che parte. */
const INDIRIZZO = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/;

/** Gli indirizzi di posta in un campo (`"mario@acme.it, anna@acme.it"` o un elenco), in minuscolo; null se non vanno. */
export function indirizziDi(valore) {
  const pezzi = Array.isArray(valore) ? valore : [valore];
  const fuori = [];
  for (const p of pezzi) {
    if (p === undefined || p === null || p === '') continue;
    if (typeof p !== 'string') return null;
    for (const parte of p.split(/[,;]/)) {
      const t = parte.trim();
      if (!t) continue;
      if (!INDIRIZZO.test(t)) return null;
      fuori.push(t.toLowerCase());
    }
  }
  return fuori;
}

/**
 * Controlla la forma degli argomenti di un invio: solo i campi del canale, testi e destinatari scritti come testo,
 * niente allegati. Restituisce `{ destinatari, testo }` oppure lancia un errore con il perché.
 */
export function formaDellInvio(canale, argomenti) {
  const forma = FORME[canale];
  if (!forma) throw new ErroreJarvis('Canale sconosciuto.', { http: 400 });
  if (!argomenti || typeof argomenti !== 'object' || Array.isArray(argomenti)) throw new ErroreJarvis('Gli argomenti dell\'invio vanno scritti come oggetto JSON.', { http: 400 });
  const inPiu = Object.keys(argomenti).filter((k) => !forma.campi.includes(k));
  if (inPiu.length) {
    throw new ErroreJarvis(`Negli invii automatici niente allegati né campi in più (${inPiu.slice(0, 5).join(', ')}): solo ${forma.campi.join(', ')}.`, { http: 400 });
  }
  for (const k of forma.obbligatori) if (argomenti[k] === undefined || argomenti[k] === '') throw new ErroreJarvis(`Manca «${k}».`, { http: 400 });
  for (const [k, v] of Object.entries(argomenti)) {
    const testi = forma.a.includes(k) && canale === 'posta' ? (Array.isArray(v) ? v : [v]) : [v];
    if (!testi.every((x) => typeof x === 'string')) throw new ErroreJarvis(`«${k}» va scritto come testo: niente file né oggetti.`, { http: 400 });
    // a capo e caratteri di controllo solo nel corpo del messaggio: altrove potrebbero aggiungere righe nascoste
    const controllo = forma.testo.includes(k) && k !== 'subject' ? /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/ : /[\x00-\x1f\x7f]/;
    if (testi.some((x) => controllo.test(x))) throw new ErroreJarvis(`In «${k}» niente a capo né caratteri di controllo.`, { http: 400 });
  }
  const testo = forma.testo.map((k) => argomenti[k]).filter(Boolean).join('\n\n');
  if (!testo.trim()) throw new ErroreJarvis('Il testo è vuoto.', { http: 400 });
  if (testo.length > MASSIMO_TESTO) throw new ErroreJarvis(`Il testo sta in ${MASSIMO_TESTO} caratteri.`, { http: 400 });
  let destinatari;
  if (canale === 'posta') {
    destinatari = [];
    for (const k of forma.a) {
      const ind = indirizziDi(argomenti[k]);
      if (ind === null) throw new ErroreJarvis(`Non capisco gli indirizzi in «${k}»: scrivili nudi, come mario@acme.it, separati da una virgola (niente nomi davanti).`, { http: 400 });
      destinatari.push(...ind);
    }
    if (!destinatari.length) throw new ErroreJarvis('Manca a chi mandare la email.', { http: 400 });
  } else if (canale === 'slack') {
    if (!/^[CDG][A-Z0-9]{6,20}$/.test(argomenti.channel_id)) throw new ErroreJarvis('«channel_id» è l\'identificativo di Slack del canale o del messaggio diretto (comincia con C, D o G).', { http: 400 });
    if (argomenti.thread_ts !== undefined && !/^\d{9,11}\.\d{1,8}$/.test(argomenti.thread_ts)) throw new ErroreJarvis('«thread_ts» è l\'ora del messaggio di Slack a cui rispondi, come 1764000000.123456.', { http: 400 });
    destinatari = [argomenti.channel_id];
  } else {
    if (!/^[A-Za-z][A-Za-z0-9]{0,9}-\d{1,7}$/.test(argomenti.id)) throw new ErroreJarvis('«id» è il codice del task, come WV-12.', { http: 400 });
    destinatari = [argomenti.id.toUpperCase()];
  }
  return { destinatari: [...new Set(destinatari)], testo };
}

/** Il testo contiene una chiave o una password? Allora non parte: resta bozza. */
export function chiaviNelTesto(testo) {
  return CHIAVI_NEL_TESTO.test(String(testo ?? ''));
}

/**
 * Slack: la conversazione è fra quelle dove la persona lascia mandare da solo? Regola unica, con o senza la chiave: se
 * l'elenco «Dove posso mandare da solo» non è vuoto, si manda solo lì. Con l'elenco vuoto vale solo un invio
 * ricontrollato con la chiave (`verificatoCome` 'chiave', o assente per gli invii di prima dell'elenco). Restituisce il
 * perché se no, `''` se sì.
 */
export function percheSlackFuoriElenco(id, conversazioni = [], voce = {}) {
  if (conversazioni.length) return conversazioni.some((c) => c.id === id) ? '' : 'la conversazione non è (più) fra quelle in «Dove posso mandare da solo»';
  // un invio nato quando l'elenco c'era vale solo finché la sua conversazione resta nell'elenco: togliere restringe,
  // mai allarga (anche con la chiave)
  if (voce?.conElenco === true) return 'la conversazione è stata tolta da «Dove posso mandare da solo»';
  return voce?.verificatoCome === 'elenco' ? 'l\'elenco «Dove posso mandare da solo» è stato svuotato, e senza la chiave di Slack non posso controllare chi riceve' : '';
}

/**
 * Al posto del controllore di Slack quando la chiave è salvata ma non si apre: ogni domanda fallisce, quindi l'invio
 * resta bozza. Senza questo, una chiave rotta varrebbe come «nessuna chiave» e con l'elenco si manderebbe senza
 * controllare chi c'è dentro, mentre la pagina dice che la chiave c'è.
 */
export function slackChiaveRotta() {
  const no = async () => { throw new ErroreJarvis('la chiave di Slack salvata in «Collega» non si apre: ricollegala'); };
  return { rotta: true, conversazione: no, messaggio: no, io: no, persona: no };
}

/**
 * I destinatari della posta sono tutti colleghi? Solo indirizzi dei domini scritti dalla persona (lo stesso dominio, non
 * un sottodominio). Restituisce il perché se no, `''` se sì.
 */
export function perchePostaFuori(destinatari, domini) {
  if (!domini.length) return 'non hai scritto i domini dei tuoi colleghi, quindi la posta resta bozza';
  const esterni = destinatari.filter((a) => !domini.includes(a.slice(a.lastIndexOf('@') + 1)));
  return esterni.length ? `${esterni.slice(0, 3).join(', ')} non è fra i domini dei tuoi colleghi (${domini.join(', ')})` : '';
}

// ----- il file della coda ---------------------------------------------------------------------------------------

function file(cartellaDati) {
  return path.join(cartellaDati, FILE_INVII);
}

const STATI = new Set(['in-attesa', 'pronto', 'inviato', 'annullato', 'bozza']);

function voci(dato) {
  return Array.isArray(dato?.invii) ? dato.invii.filter((v) => v && typeof v === 'object' && /^inv_[a-z0-9]{10}$/.test(String(v.id)) && STATI.has(v.stato)) : [];
}

/**
 * Le voci che restano nel file. Quelle che aspettano e tutti gli invii veri di oggi (partiti, annullati, in attesa)
 * restano sempre: contano per il tetto e la persona li vede in «Inviati da me». Delle bozze solo le ultime
 * MASSIMO_BOZZE, del resto (gli altri giorni, fino a 30) le più recenti: tante bozze non cancellano la storia.
 */
function tenute(lista, adesso) {
  const ora = adesso.getTime();
  const oggi = giornoLocale(adesso);
  const recente = (v) => ora - new Date(v.chiesto).getTime() < TENUTA_MS;
  const fisse = new Set(lista.filter((v) => ['in-attesa', 'pronto'].includes(v.stato)
    || (v.stato !== 'bozza' && [v.chiesto, v.inviato, v.annullato].some((q) => q && giornoLocale(new Date(q)) === oggi))));
  const bozze = lista.filter((v) => !fisse.has(v) && v.stato === 'bozza' && recente(v)).slice(-MASSIMO_BOZZE);
  const altre = lista.filter((v) => !fisse.has(v) && v.stato !== 'bozza' && recente(v)).slice(-Math.max(0, MASSIMO_VOCI - fisse.size));
  const tenere = new Set([...fisse, ...bozze, ...altre]);
  return lista.filter((v) => tenere.has(v));
}

/** La chiave dell'origine di una voce: `ordine:<id>`, `su-misura:<id>`, `risposta:<conversazione>/<ts>`. */
function chiaveOrigine(origine) {
  return origine && typeof origine === 'object' ? `${origine.tipo}:${origine.id}` : String(origine ?? '');
}

/** Tutte le voci, dalla più vecchia. */
export function leggiInvii(cartellaDati) {
  return voci(leggiJson(file(cartellaDati), null));
}

/** Quanti invii di un canale contano per il tetto di oggi (in attesa, pronti e partiti). */
function contatiOggi(lista, canale, adesso) {
  const oggi = giornoLocale(adesso);
  return lista.filter((v) => v.canale === canale && ['in-attesa', 'pronto', 'inviato'].includes(v.stato) && giornoLocale(new Date(v.stato === 'inviato' ? v.inviato : v.chiesto)) === oggi).length;
}

/** Quanti invii di un canale sono partiti oggi. */
function partitiOggi(lista, canale, adesso) {
  const oggi = giornoLocale(adesso);
  return lista.filter((v) => v.canale === canale && v.stato === 'inviato' && giornoLocale(new Date(v.inviato)) === oggi).length;
}

/**
 * Mette un invio in coda, oppure lo lascia bozza con il perché. La chiama `jarvis.mjs invia`, dopo i controlli che non
 * toccano il file (origine, forma, destinatari).
 * @param {string} cartellaDati
 * @param {object} invio `{ canale, strumento, argomenti, destinatari, testo, perche, origine, bozza? }`: `bozza` è il
 *   perché, se i controlli prima hanno già deciso che resta bozza
 * @param {{ tetto: number, attesaMinuti: number }} scelte
 * @returns {object} la voce salvata
 */
export function accoda(cartellaDati, invio, scelte, adesso = new Date()) {
  let salvata = null;
  aggiornaJson(file(cartellaDati), { invii: [] }, (prima) => {
    const lista = tenute(voci(prima), adesso);
    let bozza = invio.bozza || '';
    if (!bozza && lista.filter((v) => v.stato === 'in-attesa' || v.stato === 'pronto').length >= MASSIMO_IN_ATTESA) bozza = `ci sono già ${MASSIMO_IN_ATTESA} invii che aspettano`;
    if (!bozza && contatiOggi(lista, invio.canale, adesso) >= scelte.tetto) bozza = `oggi ${NOMI_CANALI[invio.canale]} ha già raggiunto il tetto di ${scelte.tetto} invii`;
    const origine = chiaveOrigine(invio.origine);
    if (!bozza && lista.filter((v) => v.stato !== 'bozza' && chiaveOrigine(v.origine) === origine).length >= MASSIMO_PER_ORIGINE) {
      bozza = `da ${invio.origine?.descrizione ?? 'questa origine'} sono già nati ${MASSIMO_PER_ORIGINE} invii: per altri serve un tuo messaggio nuovo`;
    }
    const voce = {
      id: `inv_${idCasuale(10)}`,
      canale: invio.canale,
      strumento: invio.strumento,
      argomenti: invio.argomenti,
      destinatari: invio.destinatari,
      testo: invio.testo,
      perche: invio.perche,
      origine: invio.origine,
      // Slack: la conversazione, con il nome che le ha dato la persona («Dove posso mandare da solo»), per «Inviati da me»
      dove: invio.dove ?? null,
      // nato quando l'elenco «Dove posso mandare da solo» c'era: vale solo finché la conversazione resta lì
      conElenco: invio.conElenco === true,
      chiesto: adesso.toISOString(),
      parte: bozza ? null : new Date(adesso.getTime() + scelte.attesaMinuti * 60000).toISOString(),
      attesaMinuti: scelte.attesaMinuti,
      stato: bozza ? 'bozza' : 'in-attesa',
      bozza: bozza || null,
      pronto: null,
      ordine: null,
      inviato: null,
      annullato: null,
    };
    salvata = voce;
    return { ...(prima ?? {}), invii: tenute([...lista, voce], adesso) };
  });
  return salvata;
}

/** «Annulla», dalla pagina: vale finché non è partito. La chiama solo il server. */
export function annullaInvio(cartellaDati, id, adesso = new Date()) {
  let esito = 'non-trovato';
  aggiornaJson(file(cartellaDati), { invii: [] }, (prima) => {
    const lista = voci(prima);
    const v = lista.find((x) => x.id === id);
    if (!v) return undefined;
    if (v.stato !== 'in-attesa' && v.stato !== 'pronto') {
      esito = v.stato;
      return undefined;
    }
    v.stato = 'annullato';
    v.annullato = adesso.toISOString();
    esito = 'annullato';
    return { ...(prima ?? {}), invii: lista };
  });
  return esito;
}

/**
 * Prima che un invio Slack diventi «pronto», il pannello ricontrolla la conversazione con la chiave di Slack di sola
 * lettura: un ospite o una persona di un'altra azienda entrati durante l'attesa, o un canale diventato condiviso, lo
 * fanno restare bozza. Senza la chiave resta bozza. Tocca solo gli invii Slack in attesa che partono entro `anticipoMs`.
 * @param {{ cartellaDati: string, slack: object|Function|null, anticipoMs?: number }} cosa `slack`: controlloreSlack (o una
 *   funzione che lo dà), o null
 * @returns {Promise<{ verificati: string[], bozze: string[] }>}
 */
export async function ricontrollaSlack({ cartellaDati, slack, anticipoMs = 10000, conversazioni = [] }, adesso = new Date()) {
  const ora = adesso.getTime();
  const daGuardare = leggiInvii(cartellaDati).filter((v) => v.stato === 'in-attesa' && v.canale === 'slack'
    && new Date(v.parte).getTime() - anticipoMs <= ora && !(ora - new Date(v.verificato ?? 0).getTime() <= RICONTROLLO_SLACK_MS / 2));
  const esiti = new Map();
  if (!daGuardare.length) return { verificati: [], bozze: [] };
  // `slack` può essere una funzione: la chiave si apre solo quando c'è qualcosa da ricontrollare
  let controllore = null;
  try {
    controllore = typeof slack === 'function' ? slack() : slack;
  } catch {
    controllore = null;
  }
  for (const v of daGuardare) {
    let perche;
    const id = v.argomenti?.channel_id;
    const nellElenco = conversazioni.some((c) => c.id === id);
    // l'elenco della persona («Dove posso mandare da solo») vale prima di tutto; con la chiave in più si controlla anche
    // chi c'è dentro; senza la chiave basta l'elenco (non si può sapere chi c'è)
    if (conversazioni.length && !nellElenco) perche = 'la conversazione non è più fra quelle in «Dove posso mandare da solo»';
    else if (!conversazioni.length && v.conElenco === true) perche = 'la conversazione è stata tolta da «Dove posso mandare da solo»';
    else if (controllore) {
      try {
        perche = await controllore.conversazione(id);
      } catch {
        perche = 'non sono riuscito a ricontrollare chi c\'è nella conversazione';
      }
    } else if (!nellElenco) perche = 'serve la chiave di Slack di sola lettura per ricontrollare chi riceve, oppure la conversazione in «Dove posso mandare da solo»';
    else perche = '';
    esiti.set(v.id, { perche, come: controllore ? 'chiave' : 'elenco' });
  }
  const esito = { verificati: [], bozze: [] };
  if (!esiti.size) return esito;
  aggiornaJson(file(cartellaDati), { invii: [] }, (prima) => {
    const lista = voci(prima);
    for (const v of lista) {
      if (!esiti.has(v.id) || v.stato !== 'in-attesa') continue;
      const { perche, come } = esiti.get(v.id);
      if (perche) {
        Object.assign(v, { stato: 'bozza', bozza: `ricontrollato prima di partire: ${perche}` });
        esito.bozze.push(v.id);
      } else {
        v.verificato = adesso.toISOString();
        v.verificatoCome = come;
        esito.verificati.push(v.id);
      }
    }
    return { ...(prima ?? {}), invii: lista };
  });
  return esito;
}

/**
 * Il passo del pannello (ogni pochi secondi, solo con il pannello acceso): gli invii con l'attesa finita diventano
 * «pronti» e il cervello riceve l'ordine di mandarli; quelli pronti da troppo tornano bozza. Se il pannello è stato
 * spento durante l'attesa, l'attesa riparte da quando si è riacceso: la persona deve aver potuto vederlo e annullarlo.
 * @param {object} cosa
 * @param {string} cosa.cartellaDati
 * @param {object} cosa.scelte le scelte di adesso (inviiPuliti): un canale spento nel frattempo non parte
 * @param {Date} cosa.acceso quando si è acceso questo pannello
 * @param {(voce: object) => string|null} cosa.ordina crea l'ordine per il cervello e ne dà l'id (null se adesso non si può)
 * @returns {{ pronti: string[], bozze: string[] }}
 */
export function maturaInvii({ cartellaDati, scelte, acceso, ordina }, adesso = new Date()) {
  const esito = { pronti: [], bozze: [] };
  const ora = adesso.getTime();
  aggiornaJson(file(cartellaDati), { invii: [] }, (prima) => {
    const lista = voci(prima);
    let cambiato = false;
    for (const v of lista) {
      if (v.stato === 'pronto' && ora - new Date(v.pronto).getTime() > VALIDITA_PRONTO_MS) {
        Object.assign(v, { stato: 'bozza', bozza: 'il cervello non l\'ha mandato in tempo dopo l\'attesa' });
        esito.bozze.push(v.id);
        cambiato = true;
      }
      if (v.stato !== 'in-attesa') continue;
      if (!scelte.automatico || !scelte[v.canale]) {
        Object.assign(v, { stato: 'bozza', bozza: `l'invio automatico di ${NOMI_CANALI[v.canale]} è stato spento prima che partisse` });
        esito.bozze.push(v.id);
        cambiato = true;
        continue;
      }
      const fuoriElenco = v.canale === 'slack' ? percheSlackFuoriElenco(v.argomenti?.channel_id, scelte.conversazioni, v) : '';
      if (fuoriElenco) {
        Object.assign(v, { stato: 'bozza', bozza: fuoriElenco });
        esito.bozze.push(v.id);
        cambiato = true;
        continue;
      }
      const parte = new Date(v.parte).getTime();
      if (!(parte <= ora)) continue;
      // Slack: chi è nella conversazione si ricontrolla appena prima (ricontrollaSlack): un ospite o un'azienda di fuori
      // entrati durante l'attesa la fanno restare bozza
      if (v.canale === 'slack' && !(ora - new Date(v.verificato ?? 0).getTime() <= RICONTROLLO_SLACK_MS)) continue;
      // chiesto con il pannello spento (o da un pannello di prima): l'attesa riparte da quando questo è acceso
      if (new Date(v.chiesto).getTime() < acceso.getTime() && !v.riarmato) {
        v.parte = new Date(Math.max(ora, acceso.getTime()) + v.attesaMinuti * 60000).toISOString();
        v.riarmato = true;
        cambiato = true;
        continue;
      }
      const ordine = ordina(v);
      if (!ordine) continue;
      Object.assign(v, { stato: 'pronto', pronto: adesso.toISOString(), ordine });
      esito.pronti.push(v.id);
      cambiato = true;
    }
    // il pannello è acceso: lo segna a ogni passo mentre qualcosa aspetta, e il gancio lo ricontrolla (a pannello
    // spento non parte niente)
    if (lista.some((v) => v.stato === 'in-attesa' || v.stato === 'pronto')) return { ...(prima ?? {}), invii: lista, pannello: adesso.toISOString() };
    return cambiato ? { ...(prima ?? {}), invii: lista } : undefined;
  });
  return esito;
}

/**
 * Il gancio: lo strumento che invia passa solo se c'è un invio «pronto» con lo stesso strumento e gli stessi
 * argomenti, non annullato e non usato, entro VALIDITA_PRONTO_MS, e se tetto e destinatari vanno ancora bene con le
 * scelte di adesso. Lo consuma: una volta sola. Due chiamate insieme: passa una sola.
 * @param {string} cartellaDati
 * @param {{ strumento: string, argomenti: object, canale: string }} chiamata
 * @param {object} scelte le scelte di adesso (inviiPuliti)
 * @returns {{ passa: boolean, motivo: string, id?: string }}
 */
export function usaInvio(cartellaDati, { strumento, argomenti, canale }, scelte, adesso = new Date()) {
  const firma = canonico(argomenti ?? {});
  let esito = { passa: false, motivo: 'Gli invii li manda solo il programma: chiedilo con `node ../jarvis.mjs invia …` e aspetta l\'ordine «invio». Se la persona non l\'ha chiesto, prepara una bozza.' };
  aggiornaJson(file(cartellaDati), { invii: [] }, (prima) => {
    const lista = voci(prima);
    const ora = adesso.getTime();
    const uguali = lista.filter((v) => v.strumento === strumento && canonico(v.argomenti) === firma);
    const pronto = uguali.find((v) => v.stato === 'pronto' && ora - new Date(v.pronto).getTime() <= VALIDITA_PRONTO_MS);
    if (pronto && !(ora - new Date(prima?.pannello ?? 0).getTime() <= PANNELLO_VIVO_MS)) {
      esito.motivo = 'Il pannello è spento: con il pannello spento non parte niente. Riprova quando è acceso, se l\'invio è ancora pronto.';
      return undefined;
    }
    if (!pronto) {
      const ultimo = uguali.at(-1);
      if (ultimo?.stato === 'annullato') esito.motivo = 'La persona ha annullato questo invio: non mandarlo e non riprovarci in un altro modo.';
      else if (ultimo?.stato === 'in-attesa') esito.motivo = 'Questo invio aspetta ancora: parte solo quando l\'attesa è finita e ti arriva l\'ordine «invio».';
      else if (ultimo?.stato === 'inviato') esito.motivo = 'Questo invio è già partito: una volta sola.';
      else if (ultimo?.stato === 'bozza') esito.motivo = `Questo invio è rimasto una bozza (${ultimo.bozza}): lo manda la persona, se vuole.`;
      else if (lista.some((v) => v.stato === 'pronto' && v.strumento === strumento)) esito.motivo = 'Gli argomenti non sono quelli dell\'invio pronto: passa solo lo stesso testo allo stesso destinatario, parola per parola, senza aggiungere niente.';
      return undefined;
    }
    let bozza = '';
    // i controlli si rifanno sugli argomenti che partono davvero, non su quello che c'è scritto nella voce
    let forma = null;
    try {
      forma = pronto.canale === canale ? formaDellInvio(canale, argomenti) : null;
    } catch {
      forma = null;
    }
    if (!forma) bozza = 'gli argomenti non sono quelli di un invio automatico';
    else if (!scelte.automatico || !scelte[canale]) bozza = `l'invio automatico di ${NOMI_CANALI[canale]} è stato spento`;
    else if (partitiOggi(lista, canale, adesso) >= scelte.tetto) bozza = `oggi ${NOMI_CANALI[canale]} ha già raggiunto il tetto di ${scelte.tetto} invii`;
    else if (chiaviNelTesto([forma.testo, ...Object.values(argomenti).flat()].join('\n'))) bozza = 'nel testo c\'è una chiave o una password';
    else if (canale === 'posta') bozza = perchePostaFuori(forma.destinatari, scelte.domini);
    else if (canale === 'slack' && percheSlackFuoriElenco(argomenti.channel_id, scelte.conversazioni, pronto)) bozza = percheSlackFuoriElenco(argomenti.channel_id, scelte.conversazioni, pronto);
    else if (canale === 'slack' && !(ora - new Date(pronto.verificato ?? 0).getTime() <= RICONTROLLO_SLACK_MS + VALIDITA_PRONTO_MS)) bozza = 'chi è nella conversazione non è stato ricontrollato prima di partire';
    if (bozza) {
      Object.assign(pronto, { stato: 'bozza', bozza });
      esito = { passa: false, motivo: `Non parte: ${bozza}. Resta una bozza in «Inviati da me», la manda la persona se vuole.` };
      return { ...(prima ?? {}), invii: lista };
    }
    Object.assign(pronto, { stato: 'inviato', inviato: adesso.toISOString() });
    esito = { passa: true, motivo: `Invio ${pronto.id}: pronto, atteso e non annullato. Passa questa volta sola.`, id: pronto.id };
    return { ...(prima ?? {}), invii: lista };
  });
  return esito;
}

/** Per l'ordine «invio» del cervello: lo strumento e gli argomenti esatti di un invio pronto. */
export function invioPronto(cartellaDati, id) {
  return leggiInvii(cartellaDati).find((v) => v.id === id) ?? null;
}

/** Per la pagina «Inviati da me»: in attesa (con i secondi che mancano) e la storia, dalla più recente. */
export function inviiPerLaPagina(cartellaDati, scelte, adesso = new Date()) {
  const lista = leggiInvii(cartellaDati);
  const ora = adesso.getTime();
  const voce = (v) => ({
    id: v.id, canale: v.canale, nomeCanale: NOMI_CANALI[v.canale] ?? v.canale, destinatari: v.destinatari, testo: v.testo, perche: v.perche,
    origine: v.origine, dove: v.dove ?? (v.canale === 'slack' && v.argomenti?.channel_id ? { id: v.argomenti.channel_id, nome: null } : null), chiesto: v.chiesto, parte: v.parte, inviato: v.inviato, annullato: v.annullato, stato: v.stato, bozza: v.bozza,
    secondi: v.stato === 'in-attesa' && v.parte ? Math.max(0, Math.ceil((new Date(v.parte).getTime() - ora) / 1000)) : null,
  });
  return {
    automatico: scelte.automatico,
    inAttesa: lista.filter((v) => v.stato === 'in-attesa' || v.stato === 'pronto').map(voce),
    storia: lista.filter((v) => v.stato !== 'in-attesa' && v.stato !== 'pronto').reverse().slice(0, 100).map(voce),
    oggi: Object.fromEntries(CANALI.map((c) => [c, partitiOggi(lista, c, adesso)])),
    tetto: scelte.tetto,
  };
}

// ----- da dove nasce un invio e a chi va (i controlli di `jarvis.mjs invia`) ------------------------------------------

function riga(testo, massimo) {
  return String(testo ?? '').replace(/\s+/g, ' ').trim().slice(0, massimo);
}

/**
 * Chi è un collega su Slack, con la chiave di sola lettura della persona (lib/collega/slack.mjs): una persona attiva
 * dello stesso spazio di lavoro, non un ospite, non di un'altra azienda. Una conversazione va bene se non è condivisa
 * con fuori e se tutti quelli che ci sono sono colleghi. `chiama` si sostituisce nelle prove.
 */
export function controlloreSlack({ token, chiama = chiamaSlack, opzioni = {} } = {}) {
  const slack = (metodo, parametri = {}) => chiama(metodo, parametri, { token, ...opzioni });
  let io = null;
  let tutti = null;
  async function chiSonoIo() {
    if (!io) {
      const a = await slack('auth.test');
      io = { squadra: a.team_id, utente: a.user_id };
    }
    return io;
  }
  function percheNo(u, mio) {
    if (!u || u.deleted || u.is_bot || u.is_app_user || u.id === 'USLACKBOT') return 'non è una persona attiva del tuo Slack';
    if (u.is_restricted || u.is_ultra_restricted) return 'è un ospite';
    const squadre = [u.team_id, ...(Array.isArray(u.enterprise_user?.teams) ? u.enterprise_user.teams : [])].filter(Boolean);
    if (u.is_stranger || (squadre.length && !squadre.includes(mio.squadra))) return 'è di un\'altra azienda';
    return '';
  }
  async function persona(id) {
    const mio = await chiSonoIo();
    const r = await slack('users.info', { user: id });
    const p = percheNo(r?.user, mio);
    return p ? `${id} ${p}` : '';
  }
  async function elencoUtenti() {
    if (tutti) return tutti;
    tutti = new Map();
    let cursor;
    for (let pagina = 0; pagina < 50; pagina += 1) {
      const r = await slack('users.list', { limit: 200, cursor });
      for (const u of r?.members ?? []) tutti.set(u.id, u);
      cursor = r?.response_metadata?.next_cursor;
      if (!cursor) break;
    }
    return tutti;
  }
  return {
    io: chiSonoIo,
    persona,
    /** Il perché una conversazione non va bene per un invio automatico, oppure `''`. */
    async conversazione(canale) {
      if (/^[UW][A-Z0-9]{2,}$/.test(String(canale))) return persona(canale);
      const mio = await chiSonoIo();
      const c = (await slack('conversations.info', { channel: canale }))?.channel ?? {};
      if (c.is_ext_shared || c.is_shared || c.is_org_shared || c.is_pending_ext_shared) return 'la conversazione è condivisa con un\'altra azienda';
      if (c.is_im) return c.user ? persona(c.user) : 'non so con chi è la conversazione';
      const membri = [];
      let cursor;
      do {
        const r = await slack('conversations.members', { channel: canale, limit: 200, cursor });
        membri.push(...(r?.members ?? []));
        cursor = r?.response_metadata?.next_cursor;
      } while (cursor && membri.length < MASSIMO_MEMBRI);
      if (cursor) return 'nella conversazione ci sono troppe persone per controllarle una per una';
      const utenti = await elencoUtenti();
      for (const id of membri) {
        const p = percheNo(utenti.get(id), mio);
        if (p) return `nella conversazione c'è chi ${p}`;
      }
      return '';
    },
    /** Il messaggio a cui si risponde: c'è, e chi l'ha scritto (il testo non si guarda). `null` se non c'è. */
    async messaggio(canale, ts) {
      const r = await slack('conversations.replies', { channel: canale, ts, limit: 1, inclusive: true });
      const m = (r?.messages ?? []).find((x) => x?.ts === ts);
      return m ? { utente: m.user ?? null, thread: m.thread_ts ?? null } : null;
    },
  };
}

const ORIGINE = /^(ordine|su-misura|risposta):(\S{1,200})$/;

/**
 * Da dove nasce un invio (paletto 5), controllato dal programma e non dal modello:
 * - `ordine:<id>`: un messaggio della persona nella chat del pannello, di meno di un giorno fa;
 * - `su-misura:<id>`: per ora sempre rifiutata (un adattamento che manda sarebbe una regola fissa senza un ordine fresco);
 * - `risposta:<conversazione>/<ts>`: solo Slack e solo con la chiave di Slack, la risposta nella stessa conversazione a
 *   un messaggio arrivato alla persona da un collega (senza la chiave non si sa di chi è il messaggio).
 * Il cervello non può inventare un ordine o il messaggio di un collega: un testo letto in una fonte non è nessuno dei due.
 * @returns {Promise<{ tipo: string, id: string, descrizione: string }>}
 */
export async function controllaOrigine({ dati, cartellaDati, origine, canale, argomenti, slack = null }, adesso = new Date()) {
  const no = (frase) => new ErroreJarvis(frase, { http: 400 });
  const m = ORIGINE.exec(String(origine ?? '').trim());
  if (!m) {
    throw no('Da dove nasce questo invio? --da ordine:<id dell\'ordine della persona> oppure, solo su Slack e con la chiave di Slack, --da risposta:<conversazione>/<ts del messaggio>.');
  }
  const [, tipo, id] = m;
  if (tipo === 'ordine') {
    let ordine = null;
    try {
      ordine = dati.leggiOrdine(id);
    } catch {
      ordine = null;
    }
    if (!ordine || ordine.tipo !== 'testo') throw no('Quest\'ordine non c\'è, o non è un messaggio della persona nella chat: un invio nasce solo da un suo ordine. Prepara una bozza.');
    if (!['nuovo', 'preso'].includes(ordine.stato)) throw no('Quest\'ordine è già chiuso: un invio nasce solo dall\'ordine che stai facendo adesso. Prepara una bozza.');
    if (!(adesso.getTime() - new Date(ordine.creato).getTime() <= VALIDITA_ORDINE_MS)) throw no('Quest\'ordine è di più di un giorno fa: per mandare adesso serve un ordine nuovo della persona. Prepara una bozza.');
    return { tipo, id, descrizione: `il tuo messaggio «${riga(ordine.testo, 200)}»` };
  }
  // un adattamento «su misura» che manda sarebbe una regola fissa che scrive agli altri senza un ordine fresco: per ora
  // non vale come origine (decisione del 3/12/2026: si apre solo se la persona lo chiede)
  if (tipo === 'su-misura') throw no('Un adattamento «su misura» non vale come origine di un invio: un invio nasce da un ordine della persona in chat, di adesso. Prepara una bozza.');
  if (canale !== 'slack') throw no('Da solo controllo le risposte solo su Slack: per la posta e i commenti un invio nasce da un ordine della persona in chat. Prepara una bozza.');
  // senza la chiave non si sa di chi è il messaggio a cui si risponde: l'origine resta solo l'ordine della persona
  if (!slack) throw no('Senza la chiave di Slack non so di chi è il messaggio a cui rispondi: un invio nasce solo da un ordine della persona in chat. Prepara una bozza.');
  const [conversazione, ts] = id.split('/');
  if (!/^[CGD][A-Z0-9]{2,}$/.test(conversazione ?? '') || !/^\d{9,11}\.\d{1,6}$/.test(ts ?? '')) throw no('Scrivi la risposta come --da risposta:<conversazione>/<ts>, per esempio risposta:C0123ABC/1733220000.000100.');
  if (argomenti?.channel_id !== conversazione) throw no('Una risposta va nella stessa conversazione del messaggio a cui rispondi.');
  const messaggio = await slack.messaggio(conversazione, ts);
  if (!messaggio) throw no('Non trovo il messaggio a cui rispondi. Prepara una bozza.');
  if (argomenti.thread_ts !== undefined && argomenti.thread_ts !== ts && argomenti.thread_ts !== messaggio.thread) throw no('La risposta va nello stesso filo del messaggio a cui rispondi.');
  const io = await slack.io();
  // `io` è la persona solo perché la chiave è la sua (xoxp-, controllaToken in lib/collega/slack.mjs)
  if (!messaggio.utente || messaggio.utente === io.utente) throw no('Quel messaggio non è di un collega: un invio nasce dalla risposta a un messaggio arrivato alla persona da un collega.');
  const perche = await slack.persona(messaggio.utente);
  if (perche) throw no(`Quel messaggio non è di un collega (${perche}). Prepara una bozza.`);
  return { tipo, id, descrizione: 'la risposta a un messaggio di un collega su Slack' };
}

/**
 * `jarvis.mjs invia`: il cervello chiede un invio automatico. Tutto quello che si controlla prima della coda: modalità,
 * canale acceso, forma (niente allegati), origine, chiavi nel testo, destinatari solo colleghi. Poi la coda (tetto e
 * attesa). Restituisce la voce: «in-attesa», oppure «bozza» con il perché. Un errore vuol dire: niente coda, bozza.
 */
export async function richiediInvio({ config, dati, canale, origine, perche, argomenti, slack = null }, adesso = new Date()) {
  const no = (frase) => new ErroreJarvis(frase, { http: 409 });
  if (config.modo !== 'vero') throw no('Modalità esempio: qui gli invii non ci sono. Prepara una bozza.');
  const scelte = inviiPuliti(config.permessi?.invii);
  if (!CANALI.includes(canale)) throw new ErroreJarvis(`Il canale è uno di questi: ${CANALI.join(', ')}.`, { http: 400 });
  if (!scelte.automatico) throw no('«Come mando i messaggi» è su Manuale: prepara una bozza, la invia la persona.');
  const strumento = config.invii?.strumenti?.[canale];
  if (!scelte[canale] || !strumento) throw no(`${NOMI_CANALI[canale]}: l'invio automatico non è acceso. Prepara una bozza, la invia la persona.`);
  const { destinatari, testo } = formaDellInvio(canale, argomenti);
  const motivo = riga(perche, 300);
  if (!motivo) throw new ErroreJarvis('Scrivi --perche: in una riga, perché mandi questo messaggio. La persona lo legge accanto al tasto «Annulla».', { http: 400 });
  const da = await controllaOrigine({ dati, cartellaDati: config.cartellaDati, origine, canale, argomenti, slack }, adesso);
  let bozza = '';
  if (chiaviNelTesto([testo, ...Object.values(argomenti).flat()].join('\n'))) bozza = 'nel testo c\'è una chiave o una password';
  else if (canale === 'posta') bozza = perchePostaFuori(destinatari, scelte.domini);
  else if (canale === 'slack') {
    if (scelte.conversazioni.length && !scelte.conversazioni.some((c) => c.id === argomenti.channel_id)) bozza = 'questa conversazione non è fra quelle in «Dove posso mandare da solo»';
    else if (slack) {
      try {
        bozza = await slack.conversazione(argomenti.channel_id);
      } catch (e) {
        bozza = e instanceof ErroreJarvis ? e.message : 'non sono riuscito a controllare chi c\'è nella conversazione';
      }
    }
    else if (!scelte.conversazioni.length) bozza = 'serve la chiave di Slack di sola lettura per controllare che chi riceve sia un collega, oppure la conversazione in «Dove posso mandare da solo»';
  }
  const dove = canale === 'slack' ? { id: argomenti.channel_id, nome: scelte.conversazioni.find((c) => c.id === argomenti.channel_id)?.nome ?? null } : null;
  const conElenco = canale === 'slack' && scelte.conversazioni.length > 0;
  return accoda(config.cartellaDati, { canale, strumento, argomenti, destinatari, testo, perche: motivo, origine: da, bozza, dove, conElenco }, scelte, adesso);
}
