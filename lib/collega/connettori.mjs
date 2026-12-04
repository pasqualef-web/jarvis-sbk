// Slack, la posta e il calendario «con Claude»: la strada che si offre per prima, accanto a quella «con una chiave
// tua» (lib/collega/dirette.mjs). Qui la persona non incolla niente: usa i connettori ufficiali che ha già nel suo
// Claude (claude.ai, Impostazioni, Connettori), che il suo Claude Code vede come «claude.ai Slack», «claude.ai Gmail» e
// «claude.ai Google Calendar». Li legge il cervello (la sessione del Claude Code della persona) agli ordini «fonti»,
// solo con gli strumenti di lettura, e passa quello che ha letto con `jarvis.mjs fonte slack|posta|calendario`.
//
// Come il task manager (lib/collega/taskmanager.mjs, il modello):
// - la scelta sta nella cartella dati (`connettori-claude.json`), che il cervello non può leggere: un aggiornamento non
//   la tocca, e chi la legge (pannello, cervello, gancio, comandi) la vede uguale con `applicaConnettori`;
// - «Verifica» lancia `claude mcp list` con lo stesso Claude Code e lo stesso ambiente del cervello: controlla i
//   connettori senza chiamare il modello (non usa il piano) e senza vedere nessuna chiave. Dell'uscita si guardano
//   solo il nome, l'indirizzo (per riconoscere il servizio) e lo stato della riga;
// - sola lettura garantita dal programma: gli strumenti che scrivono o inviano dei tre connettori ufficiali stanno
//   sempre in «fonti.strumentiNegati» (Claude Code li nega dai permessi della sessione, il gancio per nome prima di
//   ogni altra regola); passano quelli di lettura del connettore scelto; un nome sconosciuto lo giudica il freno come
//   sempre (lib/freno.mjs, `giudicaConnettore`): se dal nome non si capisce che legge, è negato.
// - i nomi degli strumenti di Slack sono stati visti sul connettore vero; quelli di Gmail e di Google Calendar vengono
//   dalla documentazione e NON sono stati visti. Per questo il codice non dipende da loro: alla prima lettura il
//   cervello scrive i nomi degli strumenti che vede (solo i nomi, «strumenti»), si salvano nella cartella dati per
//   poterli controllare, e quelli che dal nome non leggono soltanto si negano anche per nome (anche nei permessi della
//   sessione, dalla sua accensione dopo).
//
// Una fonte ha una strada sola alla volta: l'ultima collegata vince. Collegata «con Claude», la lettura diretta del
// pannello la salta (la chiave, se c'era, resta salvata finché la persona non la scollega); collegata di nuovo con la
// chiave, la strada «con Claude» si spegne. Quello già letto resta nel registro per SBK, da tutte e due le strade, e
// non entra due volte quando gli identificativi coincidono (Slack: canale e ora del messaggio; posta: l'intestazione
// Message-ID; calendario: l'iCalUID dell'evento).
//
// Cosa passa da Claude: con il connettore i messaggi, le email e gli eventi li legge il cervello, quindi il testo passa
// da Claude e resta nella cronologia della sessione su questo computer. Nei file del programma non si salva mai il
// testo: solo chi, quando, dove (il canale, «Messaggio diretto», l'oggetto dell'email, il titolo della riunione).

import { execFile, spawn } from 'node:child_process';
import path from 'node:path';
import { ErroreJarvis } from '../errori.mjs';
import { aggiornaJson, leggiJson } from '../file.mjs';
import { importaRiunioni } from '../fonti.mjs';
import { eAccesso, eBozza, soloLetturaDalNome } from '../freno.mjs';
import { freniAccesi } from '../permessi.mjs';
import { aggiungiStorico } from '../sbk/ingresso.mjs';

export const FILE_CONNETTORI = 'connettori-claude.json';

const GIORNO = 86400000;
const MINUTO = 60000;
const ORA = 3600000;

/**
 * I tre connettori ufficiali di Claude. I nomi degli strumenti vengono dalla documentazione ufficiale (3/12/2026):
 * claude.com/connectors/slack, docs.slack.dev/ai/slack-mcp-server e il plugin ufficiale slackapi/slack-skills-plugin;
 * claude.com/connectors/gmail e developers.google.com/workspace/gmail/api/reference/mcp;
 * claude.com/connectors/google-calendar e developers.google.com/workspace/calendar/api/guides/configure-mcp-server.
 * `lettura`: quelli che servono a leggere chi, quando e dove. `scrittura`: tutti quelli che scrivono, inviano,
 * reagiscono, creano bozze o cambiano etichette: negati sempre, anche quando la fonte non è collegata.
 * `visti`: vero se i nomi sono stati controllati sul connettore vero. Dove no (Gmail, Google Calendar), gli elenchi
 * restano come aiuto ma decide la regola generale del freno, e il cervello scrive alla prima lettura quelli che vede.
 */
export const CONNETTORI = Object.freeze({
  slack: Object.freeze({
    id: 'slack',
    nome: 'Slack',
    ufficiale: 'claude.ai Slack',
    server: 'claude_ai_Slack',
    host: Object.freeze(['mcp.slack.com']),
    visti: true,
    lettura: Object.freeze([
      'slack_search_public_and_private', 'slack_search_public', 'slack_search_channels', 'slack_search_users',
      'slack_read_channel', 'slack_read_thread', 'slack_read_user_profile', 'slack_list_channel_members',
      // visti sul connettore vero (3/12/2026); `slack_read_canvas` no: resta negato per la parola «canvas»
      'slack_list_user_channels', 'slack_search_emojis', 'slack_get_reactions', 'slack_read_file', 'slack_read_list',
      'slack_read_list_comments',
    ]),
    scrittura: Object.freeze([
      'slack_send_message', 'slack_send_message_draft', 'slack_schedule_message', 'slack_add_reaction',
      'slack_create_canvas', 'slack_update_canvas', 'slack_get_file_upload_url', 'slack_complete_file_upload',
      // visti sul connettore vero (3/12/2026): canali e liste
      'slack_create_conversation', 'slack_create_list', 'slack_add_list_record', 'slack_add_list_comment',
      'slack_update_list', 'slack_update_list_record', 'slack_update_list_comment',
      // l'accesso al connettore lo dà la persona (vedi ACCESSO)
      'authenticate', 'complete_authentication',
    ]),
  }),
  posta: Object.freeze({
    id: 'posta',
    nome: 'Gmail',
    ufficiale: 'claude.ai Gmail',
    server: 'claude_ai_Gmail',
    host: Object.freeze(['gmailmcp.googleapis.com', 'gmail.mcp.claude.com']),
    visti: false,
    lettura: Object.freeze(['search_threads', 'get_thread', 'get_message', 'list_labels']),
    scrittura: Object.freeze([
      'send_message', 'reply', 'forward', 'create_draft', 'update_draft', 'create_label', 'update_label', 'delete_label',
      'create_filter', 'label_message', 'label_thread', 'unlabel_message', 'unlabel_thread', 'update_message_labels',
      'apply_sensitive_message_label', 'apply_sensitive_thread_label', 'mark_message_spam', 'mark_thread_spam',
      'unmark_message_spam', 'unmark_thread_spam', 'trash_message', 'trash_thread', 'untrash_message', 'untrash_thread',
      'authenticate', 'complete_authentication',
    ]),
  }),
  calendario: Object.freeze({
    id: 'calendario',
    nome: 'Google Calendar',
    ufficiale: 'claude.ai Google Calendar',
    server: 'claude_ai_Google_Calendar',
    host: Object.freeze(['calendarmcp.googleapis.com', 'gcal.mcp.claude.com']),
    visti: false,
    lettura: Object.freeze(['list_events', 'get_event', 'list_calendars', 'search_events']),
    scrittura: Object.freeze(['create_event', 'update_event', 'delete_event', 'respond_to_event', 'authenticate', 'complete_authentication']),
  }),
});

/**
 * Un connettore di claude.ai a cui la persona non ha ancora dato l'accesso risponde lo stesso: `claude mcp list` dice
 * «✔ Connected», ma nella sessione mostra solo questi due strumenti (visto dal vero il 3/12/2026 con Gmail e Google
 * Calendar). Quindi «Verifica» dice solo che il connettore c'è: se è utilizzabile lo dice la prima lettura. Questi
 * strumenti al cervello sono negati sempre (lib/freno.mjs, `eAccesso`): l'accesso lo dà la persona.
 */
export const ACCESSO = Object.freeze(['authenticate', 'complete_authentication']);

/**
 * Perché un connettore «c'è» ma non si può usare, dai nomi degli strumenti che il cervello vede (e dal suo segno
 * `autorizzare`): «autorizzare» se ha solo strumenti per entrare (l'accesso non è stato dato), «senza-lettura» se fra i
 * suoi strumenti nessuno legge soltanto. `legge(strumento)`: la regola di lettura di quel connettore. Null se si usa.
 * @param {string[]|null} nomi i nomi corti (senza `mcp__<server>__`)
 */
export function bloccoDaStrumenti(nomi, legge, autorizzare = false) {
  if (autorizzare === true) return 'autorizzare';
  if (!Array.isArray(nomi) || !nomi.length) return null;
  if (nomi.some((n) => !eAccesso(n) && legge(n))) return null;
  return nomi.some((n) => eAccesso(n)) ? 'autorizzare' : 'senza-lettura';
}

/** Le fonti che si collegano anche «con Claude», dall'inizio alla fine. */
export const FONTI_CON_CLAUDE = Object.freeze(['slack', 'posta', 'calendario']);

/** Ogni quanto, al massimo, il cervello rilegge una fonte «con Claude»: ogni lettura usa il piano Claude. */
export const MINUTI_CONNETTORI = 30;
/** La storia che si legge all'inizio, a fette di una settimana: poi solo il nuovo. */
export const SETTIMANE_STORIA = 4;
/**
 * I tetti di un giro, per fonte: chiamate agli strumenti e cose passate (messaggi, email o riunioni). Oltre, il
 * cervello si ferma e lo dice.
 */
export const TETTI = Object.freeze({ chiamate: 25, messaggi: 300 });
/** Le riunioni per «Oggi», dal calendario: da 12 ore fa ai prossimi 3 giorni, come con la chiave (lib/collega/dirette.mjs). */
const PROSSIME_PRIMA = 12 * ORA;
const PROSSIME_DOPO = 3 * GIORNO;
/** Una richiesta della persona («Verifica», «Rileggi adesso») vale per questo tempo, anche fuori orario. */
const RICHIESTA_MS = 30 * MINUTO;
/** Le finestre date al cervello restano le stesse per questo tempo: due «cosa-leggere» nello stesso ordine danno le stesse. */
const CHIESTO_MS = 20 * MINUTO;
const MASSIMO_ATTESE = 20;
/** Quanti nomi di strumenti visti si tengono, per connettore. */
const MASSIMO_VISTI = 150;

function oggetto(valore) {
  return valore && typeof valore === 'object' && !Array.isArray(valore) ? valore : null;
}

function riga(valore, massimo) {
  if (typeof valore !== 'string') return '';
  // eslint-disable-next-line no-control-regex
  const t = valore.replace(/[\x00-\x1f\x7f]/g, ' ').replace(/\s+/g, ' ').trim();
  return t.length > massimo ? `${t.slice(0, massimo - 1)}…` : t;
}

const istante = (valore) => (typeof valore === 'string' && !Number.isNaN(Date.parse(valore)) ? new Date(valore).toISOString() : null);
const unici = (lista) => [...new Set(lista)];
const intero = (v) => (Number.isInteger(v) && v >= 0 ? v : 0);
const EMAIL = /^[^\s<>@,;:"]+@[^\s<>@,;:"]+\.[^\s<>@,;:"]+$/;
const emailDa = (v) => (typeof v === 'string' && EMAIL.test(v.trim()) ? v.trim().toLowerCase() : '');
const SERVER = /^[A-Za-z0-9_-]{1,80}$/;
const STRUMENTO = /^[A-Za-z0-9_-]{1,80}$/;
/** I secondi unix di un istante ISO: le ricerche di Slack (oldest, latest) li vogliono così. */
const unix = (iso) => Math.floor(Date.parse(iso) / 1000);

/** Il nome di un connettore negli strumenti di Claude Code: ogni carattere fuori da A-Z a-z 0-9 _ - diventa «_». */
export function nomeNegliStrumenti(nome) {
  return String(nome).replace(/[^A-Za-z0-9_-]/g, '_');
}

/** Un nome che negli strumenti non si legge con sicurezza: simboli, accenti, emoji, oppure troppo lungo. */
export function nomeStrano(nome) {
  return typeof nome !== 'string' || !nome.trim() || nome.length > 60 || /[^A-Za-z0-9 ._()-]/.test(nome);
}

// ----- la scelta della persona, nella cartella dati ------------------------------------------------------------

function finestraPulita(v) {
  const o = oggetto(v);
  const da = istante(o?.da);
  const a = istante(o?.a);
  return da && a && Date.parse(da) < Date.parse(a) ? { da, a } : null;
}

function personaPulita(v) {
  const o = oggetto(v);
  const nome = riga(o?.nome, 120);
  const email = emailDa(o?.email);
  return nome || email ? { nome, email } : null;
}

/** I nomi degli strumenti visti dal cervello in un connettore: solo nomi `mcp__<server>__<strumento>` di quel server. */
function vistiPuliti(v, server) {
  const o = oggetto(v);
  const quando = istante(o?.quando);
  if (!o || !quando || !server) return null;
  const prima = `mcp__${server}__`;
  const nomi = unici((Array.isArray(o.nomi) ? o.nomi : [])
    .filter((n) => typeof n === 'string' && n.startsWith(prima) && STRUMENTO.test(n.slice(prima.length))))
    .slice(0, MASSIMO_VISTI);
  return { quando, nomi };
}

function fontePulita(v) {
  const o = oggetto(v) ?? {};
  const server = typeof o.server === 'string' && SERVER.test(o.server) ? o.server : null;
  const p = oggetto(o.prova);
  const prova = p && istante(p.quando) && ['ok', 'manca', 'auth', 'errore'].includes(p.esito)
    ? { quando: istante(p.quando), esito: p.esito, messaggio: riga(p.messaggio, 500) }
    : null;
  const c = oggetto(o.chiesto);
  const chiesto = c && istante(c.quando)
    ? { quando: istante(c.quando), nuovo: finestraPulita(c.nuovo), storia: finestraPulita(c.storia), prossime: finestraPulita(c.prossime) }
    : null;
  const conti = oggetto(o.conti);
  const ultimi = (Array.isArray(o.ultimi) ? o.ultimi : []).map((u) => {
    const x = oggetto(u);
    const persona = personaPulita(x?.persona);
    const quando = istante(x?.quando);
    const id = typeof x?.id === 'string' && /^[A-Za-z0-9_.-]{1,40}$/.test(x.id) ? x.id : null;
    return id && quando && persona && ['ricevuto', 'inviato'].includes(x.verso) && ['Messaggio diretto', 'Gruppo'].includes(x.dove)
      ? { id, dove: x.dove, quando, verso: x.verso, persona }
      : null;
  }).filter(Boolean).slice(0, 500);
  const g = oggetto(o.giro);
  return {
    acceso: o.acceso === true && Boolean(server),
    server,
    nome: riga(o.nome, 80) || null,
    dal: istante(o.dal),
    prova,
    // la lettura: il nuovo parte da `nuovoDa`; la storia ancora da leggere, dalla più recente alla più vecchia
    nuovoDa: istante(o.nuovoDa),
    daLeggere: (Array.isArray(o.daLeggere) ? o.daLeggere : []).map(finestraPulita).filter(Boolean).slice(0, 20),
    chiesto,
    richiesta: istante(o.richiesta),
    letta: istante(o.letta),
    errore: riga(o.errore, 500) || null,
    // il connettore c'è ma non si può usare (vedi `bloccoDaStrumenti`): lo dice la lettura, si toglie con una riuscita
    blocco: ['autorizzare', 'senza-lettura'].includes(o.blocco) ? o.blocco : null,
    conti: conti ? { messaggi: intero(conti.messaggi), riunioni: intero(conti.riunioni), persone: intero(conti.persone), nuovi: intero(conti.nuovi) } : null,
    giro: g ? { quando: istante(g.quando), chiamate: intero(g.chiamate), messaggi: intero(g.messaggi), tetto: g.tetto === true } : null,
    ultimi,
    io: personaPulita(o.io),
    // gli strumenti che il cervello ha visto nel connettore, alla prima lettura (solo i nomi)
    visti: vistiPuliti(o.visti, server),
  };
}

function scelteDal(dato) {
  const v = oggetto(dato) ?? {};
  return Object.fromEntries(Object.keys(CONNETTORI).map((id) => [id, fontePulita(v[id])]));
}

/** Le scelte come stanno nel file, pulite: una voce per fonte (slack, posta, calendario). */
export function leggiConnettori(cartellaDati) {
  return scelteDal(cartellaDati ? leggiJson(path.join(cartellaDati, FILE_CONNETTORI), null) : null);
}

/** Cambia la voce di una fonte sotto blocco. `cambia` riceve la voce pulita e la modifica; torna la voce salvata. */
export function salvaConnettore(cartellaDati, id, cambia) {
  if (!cartellaDati) throw new ErroreJarvis('Manca la cartella dei dati.', { http: 500 });
  if (!CONNETTORI[id]) throw new ErroreJarvis('Fonte sconosciuta.', { http: 400 });
  const salvate = aggiornaJson(path.join(cartellaDati, FILE_CONNETTORI), {}, (prima) => {
    const tutte = scelteDal(prima);
    cambia(tutte[id]);
    tutte[id] = fontePulita(tutte[id]);
    return tutte;
  });
  return scelteDal(salvate)[id];
}

/** Vero se la fonte è collegata «con Claude» adesso: la lettura diretta del pannello la salta. */
export function conClaude(cartellaDati, id) {
  try {
    return FONTI_CON_CLAUDE.includes(id) && leggiConnettori(cartellaDati)[id].acceso === true;
  } catch {
    return false;
  }
}

/**
 * Gli strumenti visti dal cervello in un connettore che dal nome non leggono soltanto (regola generale del freno,
 * `soloLetturaDalNome`), tolti quelli di lettura dell'elenco: si negano per nome.
 */
function vistiCheScrivono(c, s) {
  if (!s?.server || !Array.isArray(s.visti?.nomi)) return [];
  const prima = `mcp__${s.server}__`;
  return s.visti.nomi.filter((n) => n.startsWith(prima))
    .filter((n) => {
      const strumento = n.slice(prima.length);
      return !leggeIn(c, strumento, s.server);
    });
}

/** La regola di lettura di una fonte «con Claude»: negli strumenti di lettura, oppure dal nome; mai l'accesso. */
function leggeIn(c, strumento, server) {
  if (eAccesso(strumento) || c.scrittura.includes(strumento)) return false;
  return c.lettura.includes(strumento) || soloLetturaDalNome(strumento, server);
}

/**
 * Mette la scelta nella configurazione già letta (la cambia sul posto, come `applicaTaskManager`). Solo
 * nell'assistente installato. Si può chiamare di nuovo dopo un cambio, anche dopo `applicaTaskManager` (che riparte
 * dai suoi valori di base e toglierebbe quelli messi qui): prima toglie quello che aveva aggiunto la volta prima.
 * - una fonte collegata «con Claude»: il connettore è fra quelli scelti (così il giro manda gli ordini «fonti» e il
 *   freno lo riconosce), i suoi strumenti di lettura passano, e il cervello rilegge al massimo ogni MINUTI_CONNETTORI
 *   minuti;
 * - e allora gli strumenti che scrivono dei tre connettori ufficiali (e del nome scelto, se è un altro) sono negati
 *   per nome, anche nelle impostazioni della sessione del cervello; e con loro quelli visti dal cervello che dal nome
 *   non leggono soltanto. Senza nessuna fonte «con Claude» non serve: il freno nega già ogni connettore che non è fra
 *   quelli scelti.
 */
export function applicaConnettori(config, scelte = leggiConnettori(config?.cartellaDati)) {
  if (!config?.installato || !config.fonti) return config;
  const prima = oggetto(config.aggiunteConnettori) ?? { connettori: [], lettura: [], negati: [] };
  const senza = (lista, via) => (Array.isArray(lista) ? lista : []).filter((x) => !via.includes(x));
  const connettori = senza(config.fonti.connettori, prima.connettori);
  const lettura = senza(config.fonti.strumentiLettura, prima.lettura);
  const negati = senza(config.fonti.strumentiNegati, prima.negati);

  const voglio = { connettori: [], lettura: [], negati: [] };
  const serverDi = (c) => {
    const s = scelte?.[c.id];
    return FONTI_CON_CLAUDE.includes(c.id) && s?.acceso === true && SERVER.test(String(s.server ?? '')) ? s.server : null;
  };
  const qualcuna = Object.values(CONNETTORI).some((c) => serverDi(c));
  // con i freni accesi e «Preparare bozze nei miei strumenti» acceso le bozze non si negano per nome: le giudica il
  // gancio, che lascia passare la bozza e nega quella che chiede di essere inviata
  const bozze = freniAccesi(config) && config.permessi?.bozze?.acceso === true;
  const daNegare = (strumento) => !bozze || !eBozza(strumento);
  for (const c of Object.values(CONNETTORI)) {
    const server = serverDi(c);
    if (qualcuna) for (const nome of unici([c.server, ...(server ? [server] : [])])) voglio.negati.push(...c.scrittura.filter(daNegare).map((t) => `mcp__${nome}__${t}`));
    if (server) {
      voglio.connettori.push(server);
      voglio.lettura.push(...c.lettura.map((t) => `mcp__${server}__${t}`));
      voglio.negati.push(...vistiCheScrivono(c, scelte[c.id]).filter((n) => daNegare(n.slice(`mcp__${server}__`.length))));
    }
  }
  const aggiunte = {
    connettori: unici(voglio.connettori).filter((x) => !connettori.includes(x)),
    lettura: unici(voglio.lettura).filter((x) => !lettura.includes(x)),
    negati: unici(voglio.negati).filter((x) => !negati.includes(x)),
  };
  config.fonti.connettori = [...connettori, ...aggiunte.connettori];
  config.fonti.strumentiLettura = [...lettura, ...aggiunte.lettura];
  config.fonti.strumentiNegati = [...negati, ...aggiunte.negati];
  config.aggiunteConnettori = aggiunte;
  // il ritmo degli ordini «fonti» al cervello (lib/giro.mjs): le letture del pannello restano a `fonti.minuti`
  config.minutiConnettori = qualcuna ? MINUTI_CONNETTORI : 0;
  return config;
}

// ----- la verifica: `claude mcp list` --------------------------------------------------------------------------

/**
 * Le righe di `claude mcp list`: nome, indirizzo (solo l'host: il resto non serve e non si tiene) e stato. Le righe
 * che non sono di un connettore («Checking MCP server health…») si saltano.
 * @returns {{ nome: string, host: string, stato: 'ok'|'auth'|'errore' }[]}
 */
export function righeMcpList(uscita) {
  const righe = [];
  for (const r of String(uscita ?? '').split(/\r?\n/)) {
    const m = r.trim().match(/^(.+?): (.+) - (.+)$/);
    if (!m) continue;
    const [, nome, dove, statoGrezzo] = m;
    let host = '';
    const indirizzo = dove.match(/https?:\/\/[^\s()]+/i);
    if (indirizzo) {
      try {
        host = new URL(indirizzo[0]).host.toLowerCase();
      } catch {
        host = '';
      }
    }
    const s = statoGrezzo.toLowerCase();
    const stato = /\bconnected\b/.test(s) && !/fail|not connected|error/.test(s) ? 'ok' : /auth|unauthori[sz]ed|401|403|token/.test(s) ? 'auth' : 'errore';
    righe.push({ nome: nome.trim(), host, stato });
  }
  return righe;
}

/**
 * Il connettore di una fonte fra le righe: prima quello ufficiale di claude.ai («claude.ai Slack», anche con il
 * « (2)» che Claude Code aggiunge ai doppioni), poi uno aggiunto a mano con l'indirizzo ufficiale del servizio.
 * @returns {{ trovato: boolean, nome?: string, server?: string, stato?: string, nomeStrano?: string }}
 */
export function connettoreFra(righe, id) {
  const c = CONNETTORI[id];
  const ufficiale = (r) => r.nome.toLowerCase() === c.ufficiale.toLowerCase() || r.nome.toLowerCase().startsWith(`${c.ufficiale.toLowerCase()} (`);
  const candidati = [...righe.filter(ufficiale), ...righe.filter((r) => !ufficiale(r) && c.host.includes(r.host))];
  if (!candidati.length) return { trovato: false };
  // fra più candidati, uno collegato prima degli altri
  const scelto = candidati.find((r) => r.stato === 'ok' && !nomeStrano(r.nome)) ?? candidati.find((r) => !nomeStrano(r.nome)) ?? candidati[0];
  if (nomeStrano(scelto.nome)) return { trovato: false, nomeStrano: riga(scelto.nome, 60) };
  return { trovato: true, nome: scelto.nome, server: nomeNegliStrumenti(scelto.nome), stato: scelto.stato };
}

const DOVE = 'su claude.ai, con lo stesso account del tuo Claude Code: Impostazioni, Connettori';

const FRASI = {
  ok: (c, nome) => `${c.nome} risponde: il connettore «${nome}» del tuo Claude è collegato.`,
  manca: (c) => `Nel tuo Claude non trovo il connettore di ${c.nome}. Aggiungilo ${DOVE}, ${c.nome}, «Collega» (Connect), ed entra con il tuo account di ${c.nome}. Poi torna qui e premi di nuovo «Verifica».`,
  auth: (c, nome) => `Il connettore «${nome}» c'è, ma non è collegato al tuo ${c.nome} (o il collegamento è scaduto). Collegalo ${DOVE}, ${c.nome}, «Collega»; poi premi di nuovo «Verifica».`,
  errore: (c, nome) => `Il connettore «${nome}» c'è, ma adesso ${c.nome} non risponde (forse manca la rete). Riprova fra qualche minuto.`,
  strano: (c, nome) => `Nel tuo Claude Code il connettore di ${c.nome} si chiama «${nome}»: con simboli o lettere accentate nel nome non so come si chiamano i suoi strumenti, e non lo uso. Usa quello ufficiale (${DOVE}, ${c.nome}) oppure toglilo e aggiungilo di nuovo con un nome semplice.`,
  tempo: () => 'Il controllo dei connettori non ha risposto entro un minuto: riprova fra poco.',
  claude: () => 'Non riesco a far partire Claude Code su questo computer per controllare i connettori.',
  fallito: () => 'Claude Code si è fermato con un errore mentre controllava i connettori. Apri il terminale, scrivi «claude mcp list» e guarda cosa dice, poi riprova.',
};

/**
 * Chiude un processo e quelli che ha fatto partire: `claude mcp list` controlla i connettori uno per uno, e quelli che
 * sono programmi sul computer li fa partire. Su Windows con `taskkill /T`; altrove il gruppo intero (il figlio parte
 * `detached`, quindi capo di un gruppo suo: `kill(-pid)`), e se il gruppo non c'è più almeno il figlio.
 */
function chiudiAlbero(figlio) {
  if (!figlio?.pid) return;
  try {
    if (process.platform === 'win32') {
      execFile('taskkill', ['/PID', String(figlio.pid), '/T', '/F'], { windowsHide: true }, () => {});
      return;
    }
  } catch {
    return;
  }
  try {
    process.kill(-figlio.pid, 'SIGKILL');
  } catch {
    try {
      figlio.kill('SIGKILL');
    } catch {
      // già chiuso
    }
  }
}

/**
 * Come `execFile` (stessa risposta: errore, uscita, errori), ma fuori da Windows il programma parte capo di un gruppo di
 * processi suo (`detached`): così `chiudiAlbero` chiude anche i programmi dei connettori che ha fatto partire.
 * `execFile` non lo può fare: l'opzione `detached` la ignora (il figlio resta nel gruppo del pannello).
 */
function eseguiInGruppo(programma, argomenti, opzioni, fatto) {
  if (process.platform === 'win32') return execFile(programma, argomenti, opzioni, fatto);
  const massimo = opzioni.maxBuffer ?? 1024 * 1024;
  const figlio = spawn(programma, argomenti, { cwd: opzioni.cwd, env: opzioni.env, windowsHide: true, detached: true, stdio: 'pipe' });
  const pezzi = { uscita: [], errori: [] };
  let quanti = 0;
  let troppo = false;
  let chiamato = false;
  const rispondi = (errore) => {
    if (chiamato) return;
    chiamato = true;
    fatto(errore, Buffer.concat(pezzi.uscita).toString('utf8'), Buffer.concat(pezzi.errori).toString('utf8'));
  };
  const raccogli = (dove) => (pezzo) => {
    if (troppo) return;
    quanti += pezzo.length;
    if (quanti > massimo) {
      troppo = true;
      chiudiAlbero(figlio);
      rispondi(Object.assign(new Error('maxBuffer superato'), { code: 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER', killed: true }));
      return;
    }
    pezzi[dove].push(pezzo);
  };
  figlio.stdout.on('data', raccogli('uscita'));
  figlio.stderr.on('data', raccogli('errori'));
  figlio.on('error', (e) => rispondi(e));
  figlio.on('close', (codice, segnale) => {
    rispondi(codice === 0 && !segnale ? null : Object.assign(new Error(`uscito con ${segnale ?? codice}`), { code: codice, signal: segnale, killed: Boolean(segnale) }));
  });
  return figlio;
}

/**
 * Lancia `claude mcp list` (controlla tutti i connettori registrati e quelli di claude.ai, senza chiamare il modello)
 * e torna quello che ha scritto. Non resta mai appeso: allo scadere chiude Claude Code e tutto quello che ha fatto
 * partire (i programmi dei connettori che stava controllando: fuori da Windows parte in un gruppo di processi suo), e
 * risponde comunque. Se il pannello si spegne a metà, il gruppo si chiude con lui. Serve alla verifica di una fonte,
 * all'elenco degli altri connettori (lib/collega/altri.mjs) e a «Configurati da solo» (lib/configura/cerca.mjs).
 * @param {object} cosa
 * @param {string} cosa.programma l'eseguibile di Claude Code: lo stesso del cervello («cervello.comando»)
 * @param {string[]} [cosa.primi] gli argomenti che vengono prima, sempre da «cervello.comando»
 * @param {string} [cosa.cartella] dove lanciarlo (la cartella del cervello)
 * @param {object} [cosa.ambiente] quello del cervello
 * @param {Function} [cosa.esegui] come `execFile` (di serie `eseguiInGruppo`; nelle prove, uno finto)
 * @returns {Promise<{ uscita: string, errore: null|'tempo'|'claude'|'fallito' }>}
 */
export function eseguiMcpList({ programma, primi = [], cartella, ambiente = process.env, esegui = eseguiInGruppo, tempoMs = 60000, margineMs = 5000 }) {
  return new Promise((risolvi) => {
    if (!programma) {
      risolvi({ uscita: '', errore: 'claude' });
      return;
    }
    let finito = false;
    let scaduto = false;
    let figlio = null;
    let ultima = null;
    // il pannello che esce a metà (`process.exit` dopo «Spegni»): il gruppo non resta vivo da solo
    const allUscita = () => chiudiAlbero(figlio);
    const resolve = (esito) => {
      if (finito) return;
      finito = true;
      clearTimeout(scadenza);
      clearTimeout(ultima);
      process.removeListener('exit', allUscita);
      risolvi(esito);
    };
    const scadenza = setTimeout(() => {
      scaduto = true;
      chiudiAlbero(figlio);
      ultima = setTimeout(() => resolve({ uscita: '', errore: 'tempo' }), margineMs);
      ultima.unref?.();
    }, tempoMs);
    scadenza.unref?.();
    const quandoRisponde = (errore, uscita) => {
      const tipo = !errore ? null : scaduto || errore.killed || errore.signal ? 'tempo' : errore.code === 'ENOENT' ? 'claude' : 'fallito';
      resolve({ uscita: typeof uscita === 'string' ? uscita : String(uscita ?? ''), errore: tipo });
    };
    try {
      figlio = esegui(programma, [...primi, 'mcp', 'list'], { cwd: cartella ?? undefined, env: ambiente, windowsHide: true, maxBuffer: 4 * 1024 * 1024, encoding: 'utf8' }, quandoRisponde);
      if (!finito) process.on('exit', allUscita);
    } catch {
      resolve({ uscita: '', errore: 'claude' });
    }
  });
}

/** La frase quando `claude mcp list` non ha dato un elenco (scaduto, Claude Code che non parte, uscito con errore). */
export function fraseMcpList(errore) {
  return errore === 'tempo' ? FRASI.tempo() : errore === 'claude' ? FRASI.claude() : FRASI.fallito();
}

/**
 * Verifica il connettore di una fonte con `claude mcp list` (`eseguiMcpList`), con una frase per ogni caso: collegato,
 * da autorizzare, mancante, Claude Code fermo.
 * @param {object} cosa
 * @param {string} cosa.id slack | posta | calendario
 * @returns {Promise<{ esito: 'ok'|'manca'|'auth'|'errore', messaggio: string, nome?: string, server?: string }>}
 */
export async function verificaConnettore({ id, ...comeLanciare }) {
  const c = CONNETTORI[id];
  if (!c) return { esito: 'errore', messaggio: 'Fonte sconosciuta.' };
  if (!comeLanciare.programma) return { esito: 'errore', messaggio: FRASI.claude() };
  const { uscita, errore } = await eseguiMcpList(comeLanciare);
  const trovato = connettoreFra(righeMcpList(uscita), id);
  if (!trovato.trovato && !trovato.nomeStrano) {
    if (errore) return { esito: 'errore', messaggio: fraseMcpList(errore) };
    return { esito: 'manca', messaggio: FRASI.manca(c) };
  }
  if (trovato.nomeStrano) return { esito: 'manca', messaggio: FRASI.strano(c, trovato.nomeStrano) };
  const base = { nome: trovato.nome, server: trovato.server };
  if (trovato.stato === 'ok') return { esito: 'ok', messaggio: FRASI.ok(c, trovato.nome), ...base };
  if (trovato.stato === 'auth') return { esito: 'auth', messaggio: FRASI.auth(c, trovato.nome), ...base };
  return { esito: 'errore', messaggio: FRASI.errore(c, trovato.nome), ...base };
}

/**
 * Dopo una verifica: salva com'è andata e, se il connettore risponde, collega la fonte «con Claude». La prima
 * lettura parte dall'ultima settimana (il nuovo), poi la storia fino a SETTIMANE_STORIA settimane, a fette.
 * Una fonte già collegata con lo stesso connettore tiene il punto a cui era arrivata (e gli strumenti visti).
 */
export function segnaVerifica(cartellaDati, id, risultato, adesso = new Date()) {
  const quando = adesso.toISOString();
  return salvaConnettore(cartellaDati, id, (s) => {
    s.prova = { quando, esito: risultato.esito, messaggio: risultato.messaggio };
    if (risultato.esito !== 'ok') return;
    const stesso = s.acceso && s.server === risultato.server;
    s.acceso = true;
    s.server = risultato.server;
    s.nome = risultato.nome;
    s.errore = null;
    s.richiesta = quando;
    if (stesso && s.nuovoDa) return;
    s.dal = quando;
    // un collegamento nuovo: se si può usare lo dirà la prima lettura
    s.blocco = null;
    s.nuovoDa = new Date(adesso.getTime() - 7 * GIORNO).toISOString();
    s.daLeggere = [{ da: new Date(adesso.getTime() - SETTIMANE_STORIA * 7 * GIORNO).toISOString(), a: s.nuovoDa }];
    s.chiesto = null;
    // un connettore diverso ha i suoi strumenti: li dirà il cervello alla prossima lettura
    if (!stesso) s.visti = null;
  });
}

/** Spegne la strada «con Claude» per una fonte. Quello già letto resta nel registro. */
export function scollegaConnettore(cartellaDati, id) {
  return salvaConnettore(cartellaDati, id, (s) => {
    s.acceso = false;
    s.chiesto = null;
    s.richiesta = null;
    s.ultimi = [];
  });
}

/** La persona chiede una lettura adesso («Rileggi adesso»): vale anche fuori orario, una volta. */
export function chiediLettura(cartellaDati, id, adesso = new Date()) {
  return salvaConnettore(cartellaDati, id, (s) => {
    if (s.acceso) s.richiesta = adesso.toISOString();
  });
}

// ----- cosa leggere, per il cervello ----------------------------------------------------------------------------

function inOrario(orario, adesso) {
  if (!orario) return true;
  const giorno = adesso.getDay() === 0 ? 7 : adesso.getDay();
  if (!orario.giorni.includes(giorno)) return false;
  const ora = `${String(adesso.getHours()).padStart(2, '0')}:${String(adesso.getMinutes()).padStart(2, '0')}`;
  return ora >= orario.dalle && ora < orario.alle;
}

/** La prossima fetta di storia: al massimo una settimana, dalla parte più recente di quello che resta. */
function fettaDi(daLeggere) {
  const p = daLeggere[0];
  if (!p) return null;
  const a = Date.parse(p.a);
  return { da: new Date(Math.max(Date.parse(p.da), a - 7 * GIORNO)).toISOString(), a: p.a };
}

/** Quanta storia è stata letta, in settimane (una cifra decimale). */
function storiaLetta(s) {
  // la prima settimana è la finestra del nuovo della prima lettura: finché non c'è una lettura riuscita, manca anche lei
  const resta = s.daLeggere.reduce((n, f) => n + (Date.parse(f.a) - Date.parse(f.da)), 0) + (s.letta ? 0 : 7 * GIORNO);
  const tutta = SETTIMANE_STORIA * 7 * GIORNO;
  const lette = Math.max(0, Math.min(SETTIMANE_STORIA, (tutta - resta) / (7 * GIORNO)));
  return Math.round(lette * 10) / 10;
}

/** Perché adesso una fonte «con Claude» non si legge, oppure null se si legge. */
function perchéNo(s, config, adesso) {
  const richiesta = s.richiesta && adesso.getTime() - Date.parse(s.richiesta) < RICHIESTA_MS;
  if (richiesta) return null;
  // non si usa finché la persona non dà l'accesso e preme «Riprova» (o riaccende il cervello)
  if (s.blocco === 'autorizzare') return 'da autorizzare: la persona deve dare l\'accesso al connettore e premere «Riprova»';
  if (s.blocco === 'senza-lettura') return 'il connettore non ha strumenti di lettura: la persona deve controllarlo e premere «Riprova»';
  if (!inOrario(config.fonti?.orario, adesso)) return 'fuori dall\'orario di lavoro';
  if (s.letta && adesso.getTime() - Date.parse(s.letta) < MINUTI_CONNETTORI * MINUTO) {
    const fra = Math.ceil((Date.parse(s.letta) + MINUTI_CONNETTORI * MINUTO - adesso.getTime()) / MINUTO);
    return `letto da poco: la prossima lettura fra ${fra} ${fra === 1 ? 'minuto' : 'minuti'}`;
  }
  return null;
}

/**
 * Le finestre di questo giro. Per il calendario c'è anche «prossime» (da 12 ore fa ai prossimi 3 giorni, sempre: sono
 * le riunioni di «Oggi»), e il «nuovo» è solo la parte prima di quella, se c'è.
 */
function finestreDi(id, s, adesso) {
  const nuovoDa = s.nuovoDa ?? new Date(adesso.getTime() - 7 * GIORNO).toISOString();
  const storia = fettaDi(s.daLeggere);
  if (id !== 'calendario') return { nuovo: { da: nuovoDa, a: adesso.toISOString() }, storia, prossime: null };
  const prossime = { da: new Date(adesso.getTime() - PROSSIME_PRIMA).toISOString(), a: new Date(adesso.getTime() + PROSSIME_DOPO).toISOString() };
  const nuovo = Date.parse(nuovoDa) < Date.parse(prossime.da) ? { da: nuovoDa, a: prossime.da } : null;
  return { nuovo, storia, prossime };
}

/** «dal … al … (in secondi unix: dal … al …)»: le date già pronte anche in secondi, così il cervello non le converte. */
function dalAl(f) {
  return `dal ${f.da} al ${f.a} (in secondi unix: dal ${unix(f.da)} al ${unix(f.a)})`;
}

/** Le righe di una fonte per `cosa-leggere`: strumenti, finestre, tetti, il file da scrivere. */
function righeFonte(id, s, { nuovo, storia, prossime }) {
  const c = CONNETTORI[id];
  const pre = `mcp__${s.server}__`;
  const chi = `${c.nome} «con Claude» (connettore «${s.nome ?? s.server}»)`;
  const righe = [];
  if (c.visti) {
    righe.push(`${chi}: leggilo tu, solo con questi strumenti di lettura: ${c.lettura.map((t) => `${pre}${t}`).join(', ')}.`);
  } else {
    // i nomi non sono stati visti sul connettore vero: decide la regola generale del freno
    const esempi = c.lettura.slice(0, 2).map((t) => `${pre}${t}`).join(' e ');
    const negati = id === 'posta'
      ? 'Quelli che inviano, rispondono, inoltrano, creano bozze, cambiano etichette o cestinano sono negati'
      : 'Quelli che creano, cambiano o cancellano eventi e quelli che rispondono agli inviti sono negati';
    righe.push(`${chi}: leggilo tu, solo con gli strumenti del connettore che leggono (cercano, leggono o elencano), per esempio ${esempi} se ci sono: i nomi veri li vedi tu. ${negati}: non provarli.`);
  }
  if (prossime) righe.push(`  Finestra «prossime»: ${dalAl(prossime)}. Sono le riunioni di «Oggi»: leggila per prima, ogni volta, tutta.`);
  if (nuovo) righe.push(`  Finestra «nuovo»: ${dalAl(nuovo)}.`);
  righe.push(storia
    ? `  Finestra «storia»: ${dalAl(storia)} (storia letta finora: ${storiaLetta(s)} settimane su ${SETTIMANE_STORIA}). Leggila dopo ${prossime ? 'le altre' : 'il nuovo'}.`
    : `  Storia: già letta tutta, solo ${prossime ? 'le prossime e il nuovo' : 'il nuovo'}.`);
  const cose = id === 'calendario' ? 'riunioni' : id === 'posta' ? 'email' : 'messaggi';
  righe.push(`  Tetti di questo giro: al massimo ${TETTI.chiamate} chiamate agli strumenti di ${c.nome} e ${TETTI.messaggi} ${cose} nel file. Se li raggiungi, fermati e scrivi fin dove sei arrivato («fermoA»).`);
  if (!s.visti || s.blocco) {
    righe.push(`  ${s.blocco ? 'Riprova dopo un connettore che non si poteva usare' : 'Prima lettura con questo connettore'}: in «strumenti» scrivi i nomi di TUTTI gli strumenti di «${s.server}» che vedi (solo i nomi, anche quelli che non usi), così la persona può controllarli.`);
  }
  righe.push(`  Se di «${s.server}» vedi solo ${ACCESSO.join(' e ')} (o nessuno strumento che legge), il connettore non è ancora autorizzato: non chiamarli (sono negati), scrivi nel file solo «autorizzare»: true, «strumenti» e «errore», passalo con fonte ${id} e vai avanti.`);
  righe.push(`  Scrivi lavori/${id}.json come dice /fonti («${c.nome} con Claude») e passalo con: fonte ${id} lavori/${id}.json`);
  return righe;
}

/**
 * Le righe per `cosa-leggere` nell'assistente installato: per ogni fonte collegata «con Claude», gli strumenti, le
 * finestre da leggere (il nuovo, una fetta di storia e, per il calendario, le prossime riunioni) con le date anche in
 * secondi unix, e i tetti; oppure perché adesso no. Le finestre si salvano (`chiesto`): `fonte …` le ritrova. Due
 * chiamate nello stesso ordine danno le stesse finestre.
 * @returns {string[]} vuoto se nessuna fonte è collegata «con Claude»
 */
export function righeCosaLeggere({ config, adesso = new Date() }) {
  const righe = [];
  const scelte = leggiConnettori(config.cartellaDati);
  for (const id of FONTI_CON_CLAUDE) {
    const c = CONNETTORI[id];
    const s = scelte[id];
    if (!s.acceso) continue;
    const no = perchéNo(s, config, adesso);
    if (no) {
      righe.push(`${c.nome} «con Claude»: adesso no (${no}). Non leggerlo in questo giro.`);
      continue;
    }
    const tenuto = s.chiesto && adesso.getTime() - Date.parse(s.chiesto.quando) < CHIESTO_MS ? s.chiesto : null;
    const finestre = tenuto ? { nuovo: tenuto.nuovo, storia: tenuto.storia, prossime: tenuto.prossime } : finestreDi(id, s, adesso);
    if (!tenuto) salvaConnettore(config.cartellaDati, id, (v) => { v.chiesto = { quando: adesso.toISOString(), ...finestre }; });
    righe.push(...righeFonte(id, s, finestre));
  }
  return righe;
}

/**
 * Le fonti «con Claude» collegate e mai lette (nessuna lettura riuscita): per il giro, che per loro chiede la prima
 * lettura subito, senza aspettare il ritmo degli ordini (lib/giro.mjs). Con `dal`, il collegamento: una fonte
 * ricollegata è una fonte nuova.
 * @returns {{ id: string, dal: string|null }[]}
 */
export function fontiMaiLette(config) {
  try {
    if (!config?.installato || !Array.isArray(config.fonti?.connettori)) return [];
    const scelte = leggiConnettori(config.cartellaDati);
    return FONTI_CON_CLAUDE
      .filter((id) => scelte[id].acceso && !scelte[id].letta && config.fonti.connettori.includes(scelte[id].server))
      .map((id) => ({ id, dal: scelte[id].dal }));
  } catch {
    return [];
  }
}

/**
 * I connettori delle fonti «con Claude» che non si possono usare (da autorizzare, o senza strumenti di lettura): il
 * giro non scrive ordini «fonti» a ritmo solo per loro, che il cervello non leggerebbe.
 */
export function serverBloccati(config) {
  try {
    if (!config?.installato) return [];
    const scelte = leggiConnettori(config.cartellaDati);
    return FONTI_CON_CLAUDE.filter((id) => scelte[id].acceso && scelte[id].blocco).map((id) => scelte[id].server);
  } catch {
    return [];
  }
}

/** Le fonti «con Claude» che adesso si leggono: per la riga «passali con: fonte …» di `cosa-leggere`. */
export function fontiDaLeggere(config) {
  try {
    const scelte = leggiConnettori(config.cartellaDati);
    return FONTI_CON_CLAUDE.filter((id) => scelte[id].acceso);
  } catch {
    return [];
  }
}

// ----- quello che il cervello ha letto ---------------------------------------------------------------------------

const ID_MESSAGGIO = /^[A-Za-z0-9_-]{1,40}:[0-9]{1,12}(\.[0-9]{1,9})?$/;
/** L'id di un'email (il Message-ID, anche fra < >, oppure l'id di Gmail) o di un evento: una parola, senza spazi. */
const ID_PAROLA = /^[^\s\x00-\x1f\x7f]{1,400}$/;
const TITOLI_SLACK = new Set(['Messaggio diretto', 'Gruppo']);

/** Le conversazioni dirette e di gruppo dove l'ultima parola è dell'altro, degli ultimi 7 giorni: «Messaggi di Slack». */
function atteseDa(ultimi, adesso) {
  const da = adesso.getTime() - 7 * GIORNO;
  return ultimi
    .filter((u) => u.verso === 'ricevuto' && Date.parse(u.quando) >= da)
    .sort((a, b) => (a.quando < b.quando ? 1 : a.quando > b.quando ? -1 : 0))
    .slice(0, MASSIMO_ATTESE)
    .map((u) => ({ nome: u.persona.nome, email: u.persona.email, dove: u.dove, quando: u.quando }));
}

function personeDa(valore) {
  return Array.isArray(valore) ? valore.slice(0, 50).map((p) => ({ nome: riga(oggetto(p)?.nome, 120), email: emailDa(oggetto(p)?.email) })) : [];
}

/** I messaggi di Slack: chi, quando, dove (il canale, «Messaggio diretto» o «Gruppo»). */
function messaggiSlack(grezzi) {
  return grezzi.map((m) => oggetto(m))
    .filter((m) => m && typeof m.id === 'string' && ID_MESSAGGIO.test(m.id.trim()))
    .map((m) => {
      const titolo = riga(m.titolo, 120);
      return {
        id: m.id.trim(), fonte: 'slack', quando: m.quando, verso: m.verso, persone: personeDa(m.persone),
        titolo: TITOLI_SLACK.has(titolo) || (titolo.startsWith('#') && titolo.length > 1) ? titolo : 'Slack',
      };
    });
}

/** Le email: chi, quando, l'oggetto e il thread. Il testo, se c'è, si ignora. */
function messaggiPosta(grezzi) {
  return grezzi.map((m) => oggetto(m))
    .filter((m) => m && typeof m.id === 'string' && ID_PAROLA.test(m.id.trim()))
    .map((m) => ({
      id: m.id.trim(), fonte: 'gmail', quando: m.quando, verso: m.verso, persone: personeDa(m.persone),
      titolo: riga(typeof m.oggetto === 'string' ? m.oggetto : m.titolo, 200),
      ...(typeof m.thread === 'string' ? { thread: m.thread.trim() } : {}),
    }));
}

/** Le riunioni: titolo, quando, quanto dura, chi c'è. Descrizioni, luoghi e collegamenti si ignorano. */
function riunioniCalendario(grezzi) {
  return grezzi.map((r) => oggetto(r))
    .filter((r) => r && typeof r.id === 'string' && ID_PAROLA.test(r.id.trim()) && istante(r.inizio))
    .map((r) => ({
      // come con la chiave (lib/collega/calendario.mjs): una riunione senza titolo resta, «Senza titolo»
      id: r.id.trim(), titolo: riga(r.titolo, 200) || 'Senza titolo', inizio: istante(r.inizio),
      minuti: Number.isInteger(r.minuti) && r.minuti > 0 && r.minuti <= 1440 ? r.minuti : 30,
      partecipanti: personeDa(r.partecipanti).filter((p) => p.nome || p.email),
      fonte: 'calendario',
    }));
}

/** I nomi degli strumenti visti dal cervello, solo quelli del connettore scelto: `mcp__<server>__<strumento>`. */
function strumentiDa(valore, server) {
  if (!Array.isArray(valore) || !server) return null;
  const prima = `mcp__${server}__`;
  const nomi = valore.slice(0, MASSIMO_VISTI * 2).map((n) => (typeof n === 'string' ? n.trim() : ''))
    // un nome intero di un altro connettore (`mcp__altro__…`) non è di questo: si scarta
    .map((n) => (n.startsWith(prima) ? n : STRUMENTO.test(n) && !n.startsWith('mcp__') ? `${prima}${n}` : ''))
    .filter((n) => n.startsWith(prima) && STRUMENTO.test(n.slice(prima.length)));
  return nomi.length ? unici(nomi).slice(0, MASSIMO_VISTI) : null;
}

/**
 * Fa entrare quello che il cervello ha letto «con Claude» (`jarvis.mjs fonte slack|posta|calendario <file>`):
 * - Slack, `messaggi` (al massimo TETTI.messaggi, gli altri si scartano): nel registro per SBK come lo storico, chi,
 *   quando, dove; `conversazioni`: per i messaggi diretti e i gruppi, l'ultimo messaggio (chi, quando, ricevuto o
 *   inviato), per il riquadro «Messaggi di Slack»;
 * - posta, `messaggi`: chi, quando, l'oggetto e il thread, nel registro per SBK come quelli letti con la chiave;
 * - calendario, `riunioni`: titolo, quando, quanto dura e chi c'è, nel registro per SBK; e quelle fra 12 ore fa e i
 *   prossimi 3 giorni vanno in «Oggi» con `importaRiunioni`, come quelle delle altre strade, ma solo se la finestra
 *   «prossime» è stata letta tutta (a metà, «Oggi» resta com'era);
 * - `finestre`: com'è andata ogni finestra data da `cosa-leggere` («completa», oppure «fermoA»: fin dove è arrivato,
 *   andando indietro dalla fine). Quello che manca resta da leggere al prossimo giro;
 * - `io`: chi è la persona in quella fonte (per non contarla fra le persone con cui lavora);
 * - `strumenti`: i nomi degli strumenti che il cervello vede nel connettore (solo i nomi), alla prima lettura;
 * - `errore`: se la lettura non è riuscita, la frase (il resto si ignora).
 * Ogni altro campo (un testo, un estratto, una descrizione) si ignora: non arriva da nessuna parte.
 * @returns {string} cosa è entrato, in una riga
 */
export function importaConnettore({ config, dati = null, id, json, adesso = new Date() }) {
  const c = CONNETTORI[id];
  if (!c || !FONTI_CON_CLAUDE.includes(id)) throw new ErroreJarvis(`Fonte sconosciuta: «${id}».`);
  const scelta = leggiConnettori(config.cartellaDati)[id];
  if (!scelta.acceso) throw new ErroreJarvis(`${c.nome} non è collegato «con Claude»: non c'è niente da far entrare.`);
  const v = oggetto(json);
  if (!v) throw new ErroreJarvis('Il file deve essere un oggetto.');
  const strumenti = strumentiDa(v.strumenti, scelta.server);
  // un connettore che c'è ma non si può usare: solo gli strumenti per entrare, oppure nessuno che legge
  const prima = `mcp__${scelta.server}__`;
  const blocco = bloccoDaStrumenti(strumenti?.map((n) => n.slice(prima.length)) ?? null, (t) => leggeIn(c, t, scelta.server), v.autorizzare === true);
  if (blocco) {
    salvaConnettore(config.cartellaDati, id, (s) => {
      s.blocco = blocco;
      s.errore = blocco === 'autorizzare'
        ? `il connettore «${s.nome ?? s.server}» c'è, ma l'accesso a ${c.nome} non è ancora stato dato: ha solo gli strumenti per entrare (${ACCESSO.join(', ')}), nessuno per leggere`
        : `il connettore «${s.nome ?? s.server}» c'è, ma fra i suoi strumenti nessuno legge soltanto: così non si può usare`;
      s.chiesto = null;
      s.richiesta = null;
      if (strumenti) s.visti = { quando: adesso.toISOString(), nomi: strumenti };
    });
    return blocco === 'autorizzare'
      ? `${c.nome}: da autorizzare (il connettore c'è ma l'accesso non è stato dato), segnato nella scheda.`
      : `${c.nome}: il connettore non ha strumenti di lettura, segnato nella scheda.`;
  }
  if (typeof v.errore === 'string' && v.errore.trim()) {
    salvaConnettore(config.cartellaDati, id, (s) => {
      s.errore = riga(v.errore, 300);
      s.chiesto = null;
      s.richiesta = null;
      if (strumenti) s.visti = { quando: adesso.toISOString(), nomi: strumenti };
    });
    return `${c.nome}: lettura non riuscita, segnata nella scheda.`;
  }

  const calendario = id === 'calendario';
  const campo = calendario ? 'riunioni' : 'messaggi';
  const grezzi = Array.isArray(v[campo]) ? v[campo] : [];
  const tetto = grezzi.length > TETTI.messaggi;
  const primi = grezzi.slice(0, TETTI.messaggi);
  const tenuti = id === 'slack' ? messaggiSlack(primi) : id === 'posta' ? messaggiPosta(primi) : riunioniCalendario(primi);
  const scartatiPrima = grezzi.length - tenuti.length;
  const esito = aggiungiStorico({ config, json: { [campo]: tenuti }, adesso });

  const finestre = (Array.isArray(v.finestre) ? v.finestre : []).map((f) => oggetto(f)).filter(Boolean);
  const chiesto = scelta.chiesto;
  // le riunioni di «Oggi»: solo con la finestra «prossime» letta tutta, quella data da `cosa-leggere`
  const prossimeLette = calendario && chiesto?.prossime && finestre.some((f) => f.finestra === 'prossime' && f.completa === true);
  let inOggi = null;
  if (prossimeLette && dati && config.modo === 'vero') {
    const da = adesso.getTime() - PROSSIME_PRIMA;
    const a = adesso.getTime() + PROSSIME_DOPO;
    const vicine = tenuti.filter((r) => Date.parse(r.inizio) >= da && Date.parse(r.inizio) <= a && r.titolo);
    inOggi = importaRiunioni(dati, { riunioni: vicine }, adesso).tenuti;
  }

  const conversazioni = id !== 'slack' ? [] : (Array.isArray(v.conversazioni) ? v.conversazioni : []).slice(0, 200).map((x) => {
    const o = oggetto(x);
    return o ? { id: o.id, dove: o.dove, quando: istante(o.quando), verso: o.verso, persona: o.persona } : null;
  }).filter(Boolean);
  const persone = new Set();
  for (const m of tenuti) for (const p of calendario ? m.partecipanti : m.persone) if (p.email || p.nome) persone.add(p.email || `nome:${p.nome.toLowerCase()}`);
  const chiamate = intero(v.chiamate);

  salvaConnettore(config.cartellaDati, id, (s) => {
    const ch = s.chiesto;
    // le finestre: si avanza solo su quelle date da `cosa-leggere`, e solo fin dove il cervello dice di essere arrivato
    const fatta = (nome) => {
      const f = finestre.find((x) => x.finestra === nome);
      const data = ch?.[nome];
      if (!f || !data) return null;
      if (f.completa === true) return { coperto: data.da, data };
      const fermo = istante(f.fermoA);
      if (fermo && Date.parse(fermo) >= Date.parse(data.da) && Date.parse(fermo) <= Date.parse(data.a)) return { coperto: fermo, data };
      return null;
    };
    const nuovo = fatta('nuovo');
    if (nuovo) {
      // il nuovo letto solo in parte: il pezzo più vecchio va fra quelli da leggere, in testa
      if (Date.parse(nuovo.coperto) > Date.parse(nuovo.data.da)) s.daLeggere = [{ da: nuovo.data.da, a: nuovo.coperto }, ...s.daLeggere];
      s.nuovoDa = nuovo.data.a;
    }
    // il calendario: le prossime lette tutte coprono anche il nuovo fino a adesso (se il nuovo prima c'era, è stato fatto)
    if (calendario && prossimeLette && ch?.quando && (!ch.nuovo || nuovo)) {
      if (!s.nuovoDa || Date.parse(s.nuovoDa) < Date.parse(ch.quando)) s.nuovoDa = ch.quando;
    }
    const storia = fatta('storia');
    if (storia && s.daLeggere.length) {
      const testa = s.daLeggere.find((f) => f.a === storia.data.a);
      if (testa) {
        testa.a = storia.coperto;
        s.daLeggere = s.daLeggere.filter((f) => Date.parse(f.a) > Date.parse(f.da));
      }
    }
    if (id === 'slack') {
      // l'ultimo messaggio di ogni conversazione diretta o di gruppo: il più recente vince
      const perId = new Map(s.ultimi.map((u) => [u.id, u]));
      for (const u of conversazioni) {
        const prima = perId.get(u.id);
        if (!prima || (u.quando && u.quando >= prima.quando)) perId.set(u.id, u);
      }
      s.ultimi = fontePulita({ ...s, ultimi: [...perId.values()], acceso: true, server: s.server }).ultimi
        .filter((u) => Date.parse(u.quando) >= adesso.getTime() - 7 * GIORNO);
    }
    const io = personaPulita(v.io);
    if (io) s.io = io;
    if (strumenti) s.visti = { quando: adesso.toISOString(), nomi: strumenti };
    s.letta = adesso.toISOString();
    s.errore = null;
    s.blocco = null;
    s.chiesto = null;
    s.richiesta = null;
    s.conti = {
      messaggi: calendario ? 0 : esito.tenute.messaggi,
      riunioni: calendario ? esito.tenute.riunioni : 0,
      persone: persone.size,
      nuovi: (s.conti?.nuovi ?? 0) + esito.nuove,
    };
    s.giro = { quando: adesso.toISOString(), chiamate, messaggi: tenuti.length, tetto: tetto || chiamate > TETTI.chiamate };
  });
  // i messaggi al maschile, le email e le riunioni al femminile
  const [cose, o] = calendario ? ['riunioni', 'e'] : id === 'posta' ? ['email', 'e'] : ['messaggi', 'i'];
  const quante = calendario ? esito.tenute.riunioni : esito.tenute.messaggi;
  const oltre = tetto ? ` Oltre il tetto di ${TETTI.messaggi} ${cose}: ${o === 'e' ? 'le altre non sono entrate' : 'gli altri non sono entrati'}.` : '';
  const oggi = inOggi === null ? (calendario ? ' «Oggi» resta com\'era: la finestra «prossime» non è stata letta tutta.' : '') : ` In «Oggi» ${inOggi} riunioni.`;
  const visti = strumenti ? ` Strumenti visti nel connettore: ${strumenti.length}.` : '';
  return `${c.nome}: ${quante} ${cose} tenut${o} (${esito.nuove} nuov${o} nel registro), ${scartatiPrima + esito.scartate} scartat${o}, ${persone.size} persone.${oltre}${oggi}${visti}`;
}

// ----- per la pagina e per «stato» ---------------------------------------------------------------------------------

/** Gli strumenti visti in un connettore, in numeri: quanti, quanti leggono soltanto (gli altri sono negati). */
function strumentiPerLaPagina(c, s) {
  if (!s.acceso || !s.visti) return null;
  const negati = new Set(vistiCheScrivono(c, s));
  return { quando: s.visti.quando, quanti: s.visti.nomi.length, lettura: s.visti.nomi.filter((n) => !negati.has(n)).length };
}

/**
 * Lo stato «con Claude» di ogni fonte, per la pagina. Niente di segreto (non ce n'è: il collegamento sta nel Claude
 * della persona). `attese`: i messaggi diretti e i gruppi di Slack che aspettano una risposta.
 */
export function connettoriPerLaPagina(config, adesso = new Date()) {
  const scelte = leggiConnettori(config.cartellaDati);
  const fuori = {};
  for (const id of FONTI_CON_CLAUDE) {
    const c = CONNETTORI[id];
    const s = scelte[id];
    fuori[id] = {
      acceso: s.acceso,
      connettore: c.ufficiale,
      servizio: c.nome,
      nome: s.nome,
      server: s.server,
      dal: s.dal,
      prova: s.prova,
      letta: s.acceso ? s.letta : null,
      errore: s.acceso ? s.errore : null,
      blocco: s.acceso ? s.blocco : null,
      conti: s.acceso ? s.conti : null,
      storia: s.acceso ? { settimane: SETTIMANE_STORIA, lette: storiaLetta(s), finita: s.daLeggere.length === 0 } : null,
      giro: s.acceso ? s.giro : null,
      attese: s.acceso && id === 'slack' ? atteseDa(s.ultimi, adesso) : [],
      strumenti: strumentiPerLaPagina(c, s),
      minuti: MINUTI_CONNETTORI,
      tetti: { ...TETTI },
    };
  }
  return fuori;
}

/**
 * Le fonti dirette per la pagina (lib/collega/dirette.mjs, `statoDirette`), con sopra quelle collegate «con Claude»:
 * così il riquadro «Messaggi di Slack», la barra e l'elenco delle fonti funzionano da tutte e due le strade. La voce
 * dice la sua strada (`strada`: «claude» o «chiave») e, se c'è anche una chiave salvata, lo dice in `chiave`.
 */
export function conStradeClaude(dirette, config, adesso = new Date()) {
  if (!dirette || !config?.installato) return dirette;
  const claude = connettoriPerLaPagina(config, adesso);
  const fuori = { ...dirette };
  for (const id of FONTI_CON_CLAUDE) {
    const d = dirette[id] ?? { collegata: false };
    const s = claude[id];
    if (!s.acceso) {
      fuori[id] = { ...d, strada: d.collegata ? 'chiave' : null };
      continue;
    }
    fuori[id] = {
      collegata: true,
      strada: 'claude',
      chi: `con Claude (${s.nome ?? s.connettore})`,
      dal: s.dal,
      letta: s.letta,
      lettura: null,
      errore: s.errore,
      blocco: s.blocco,
      conti: s.conti ? { messaggi: s.conti.messaggi, riunioni: s.conti.riunioni, persone: s.conti.persone } : null,
      attese: s.attese,
      chiave: d.collegata ? { collegata: true, chi: d.chi ?? null } : null,
    };
  }
  return fuori;
}

/**
 * A che punto è la storia delle fonti «con Claude» accese, tutte insieme: quella più indietro (le settimane lette sono
 * le meno fra le fonti), finita solo quando è finita per tutte. Null se nessuna fonte è accesa «con Claude». Serve a
 * «Di cosa si occupa ognuno» («Sto ancora leggendo la storia (N su 4)»).
 * @returns {{ settimane: number, lette: number, finita: boolean } | null}
 */
export function storiaDaiConnettori(cartellaDati) {
  const scelte = leggiConnettori(cartellaDati);
  const accese = FONTI_CON_CLAUDE.map((id) => scelte[id]).filter((s) => s?.acceso === true);
  if (!accese.length) return null;
  return {
    settimane: SETTIMANE_STORIA,
    lette: Math.min(...accese.map((s) => Math.floor(storiaLetta(s)))),
    finita: accese.every((s) => s.daLeggere.length === 0 && Boolean(s.letta)),
  };
}

/** Chi è la persona secondo i connettori «con Claude» (il profilo di Slack, l'indirizzo della posta): si somma a `ioDalleDirette`. */
export function ioDaiConnettori(cartellaDati, io = { nomi: [], email: [] }) {
  const nomi = [...(io?.nomi ?? [])];
  const email = [...(io?.email ?? [])];
  try {
    const scelte = leggiConnettori(cartellaDati);
    for (const id of FONTI_CON_CLAUDE) {
      const p = scelte[id].io;
      if (p?.nome && !nomi.some((n) => n.toLowerCase() === p.nome.toLowerCase())) nomi.push(p.nome);
      if (p?.email && !email.includes(p.email)) email.push(p.email);
    }
  } catch {
    // resta quello che c'era
  }
  return { nomi, email };
}

/** Una riga per `stato` del cervello, oppure null se nessuna fonte è collegata «con Claude». */
export function rigaStato(config) {
  try {
    const scelte = leggiConnettori(config.cartellaDati);
    const come = (s) => (s.blocco === 'autorizzare' ? ' (da autorizzare: l\'accesso lo dà la persona)'
      : s.blocco === 'senza-lettura' ? ' (nessuno strumento che legge)' : s.letta ? '' : ' (da provare alla prima lettura)');
    const nomi = FONTI_CON_CLAUDE.filter((id) => scelte[id].acceso).map((id) => `${CONNETTORI[id].nome}${come(scelte[id])}`);
    if (!nomi.length) return null;
    return `Collegati «con Claude»: ${nomi.join(', ')}. Li leggi tu agli ordini «fonti», solo con gli strumenti di lettura che ti dà cosa-leggere: il pannello non li rilegge.`;
  } catch {
    return null;
  }
}
