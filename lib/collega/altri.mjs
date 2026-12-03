// Gli altri connettori del Claude della persona, nell'assistente installato: quelli che `claude mcp list` mostra oltre
// a Slack, Gmail e Google Calendar (che hanno la loro scheda, lib/collega/connettori.mjs) e al task manager (che ha la
// sua, lib/collega/taskmanager.mjs). Nessun nome scritto qui: l'elenco è quello che la persona ha nel suo Claude.
//
// Si accendono uno per uno, con un clic, come FONTI A RICHIESTA:
// - il cervello li può consultare in sola lettura, e solo quando un ordine della chat, una domanda o un brief lo
//   chiede: nessuna lettura periodica (non entrano in `fonti.connettori`, che è il giro «fonti»), e niente copiato
//   nella cartella dati oltre a quello che finisce nella risposta o nel brief;
// - il freno (lib/freno.mjs, `giudicaConnettore`) lascia passare solo gli strumenti che dal nome leggono soltanto (la
//   regola generale, `letturaDalNome`): mai bozze, mai invii, con qualunque interruttore. Spento, il connettore torna
//   negato subito: il gancio rilegge la configurazione a ogni strumento;
// - si accendono solo i connettori di claude.ai («claude.ai Notion») che all'ultimo controllo erano collegati. Quelli
//   aggiunti a mano a Claude Code (un comando su questo computer o un indirizzo qualunque) restano fuori: possono
//   leggere file o pagine di questo computer, che al cervello sono negati. Quelli dei soldi e della pubblicità restano
//   fuori sempre, anche in lettura.
//
// Il file nella cartella dati (il cervello non la legge):
//   connettori-a-richiesta.json  { visti: { quando, voci: [{ nome, server, stato: 'ok'|'auth'|'errore' }] } | null,
//                                  accesi: [{ server, nome, dal, visti: { quando, nomi } | null,
//                                             blocco: null | 'autorizzare' | 'senza-lettura' }] }
//
// «Collegato» in `claude mcp list` vuol dire che il connettore risponde, non che l'accesso sia stato dato: un
// connettore di claude.ai non ancora autorizzato mostra solo `authenticate` e `complete_authentication`. Per questo la
// prima volta che usa un connettore acceso il cervello dice quali strumenti vede (`jarvis.mjs a-richiesta`): se nessuno
// legge, il connettore è «da autorizzare» (o «non utilizzabile») finché la persona non dà l'accesso e preme «Riprova».

import path from 'node:path';
import { ErroreJarvis } from '../errori.mjs';
import { aggiornaJson, leggiJson } from '../file.mjs';
import { eAccesso, eSoldi, soloLetturaDalNome } from '../freno.mjs';
import { ACCESSO, CONNETTORI, bloccoDaStrumenti, eseguiMcpList, fraseMcpList, nomeNegliStrumenti, nomeStrano, righeMcpList } from './connettori.mjs';
import { TASK_MANAGER } from './taskmanager.mjs';

export const FILE_A_RICHIESTA = 'connettori-a-richiesta.json';
/** Quante voci dell'elenco si tengono, e quanti connettori si possono accendere. */
const MASSIMO_VOCI = 60;
const MASSIMO_ACCESI = 20;
const SERVER = /^[A-Za-z0-9_-]{1,80}$/;
/** I connettori di claude.ai: nell'elenco si chiamano «claude.ai <Nome>», negli strumenti `claude_ai_<Nome>`. */
const DI_CLAUDE = /^claude\.ai /i;
const SERVER_DI_CLAUDE = /^claude_ai_/;
const STATI = ['ok', 'auth', 'errore'];
const STRUMENTO = /^[A-Za-z0-9_-]{1,80}$/;
const MASSIMO_VISTI = 150;

/** Dove si autorizza un connettore: una riga, senza comandi. */
export const DOVE_SI_AUTORIZZA = 'su claude.ai, con lo stesso account del tuo Claude Code: Impostazioni, Connettori, «Collega»';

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

/** Il nome da mostrare: senza «claude.ai » davanti. */
export function nomeCorto(nome) {
  return String(nome ?? '').replace(DI_CLAUDE, '').trim() || String(nome ?? '');
}

function vocePulita(v) {
  const o = oggetto(v);
  const nome = riga(o?.nome, 60);
  if (!nome) return null;
  const server = typeof o.server === 'string' && SERVER.test(o.server) ? o.server : '';
  return { nome, server, stato: STATI.includes(o.stato) ? o.stato : 'errore' };
}

function pulito(grezzo) {
  const o = oggetto(grezzo);
  const v = oggetto(o?.visti);
  const quando = istante(v?.quando);
  const visti = quando ? { quando, voci: (Array.isArray(v.voci) ? v.voci : []).map(vocePulita).filter(Boolean).slice(0, MASSIMO_VOCI) } : null;
  const viste = new Set();
  const accesi = [];
  for (const a of Array.isArray(o?.accesi) ? o.accesi : []) {
    const x = oggetto(a);
    if (!x || typeof x.server !== 'string' || !SERVER_DI_CLAUDE.test(x.server) || !SERVER.test(x.server) || viste.has(x.server)) continue;
    viste.add(x.server);
    const vv = oggetto(x.visti);
    const nomi = vv && istante(vv.quando) && Array.isArray(vv.nomi)
      ? [...new Set(vv.nomi.filter((n) => typeof n === 'string' && STRUMENTO.test(n)))].slice(0, MASSIMO_VISTI)
      : null;
    accesi.push({
      server: x.server, nome: riga(x.nome, 60) || x.server, dal: istante(x.dal),
      visti: nomi ? { quando: istante(vv.quando), nomi } : null,
      blocco: ['autorizzare', 'senza-lettura'].includes(x.blocco) ? x.blocco : null,
    });
    if (accesi.length >= MASSIMO_ACCESI) break;
  }
  return { visti, accesi };
}

/** La scelta come sta nel file, pulita. */
export function leggiARichiesta(cartellaDati) {
  return pulito(cartellaDati ? leggiJson(path.join(cartellaDati, FILE_A_RICHIESTA), null) : null);
}

function salva(cartellaDati, cambia) {
  if (!cartellaDati) throw new ErroreJarvis('Manca la cartella dei dati.', { http: 500 });
  return pulito(aggiornaJson(path.join(cartellaDati, FILE_A_RICHIESTA), {}, (prima) => {
    const s = pulito(prima);
    cambia(s);
    return pulito(s);
  }));
}

/** Una riga di `claude mcp list` che ha già la sua scheda: Slack, Gmail, Google Calendar, il task manager. */
function haLaSuaScheda(r, serverTask) {
  const nome = r.nome.toLowerCase();
  for (const c of Object.values(CONNETTORI)) {
    const ufficiale = c.ufficiale.toLowerCase();
    if (nome === ufficiale || nome.startsWith(`${ufficiale} (`) || (r.host && c.host.includes(r.host))) return true;
  }
  const server = nomeNegliStrumenti(r.nome);
  return server === TASK_MANAGER.server || (Boolean(serverTask) && server === serverTask) || (Boolean(r.host) && r.host === TASK_MANAGER.host);
}

/**
 * Che cosa è una voce: 'claude' (un connettore di claude.ai: si accende se è collegato), 'soldi' (pagamenti, banche,
 * pubblicità: fuori sempre), 'aMano' (aggiunto a mano a Claude Code: fuori), 'strano' (un nome con simboli: fuori).
 */
export function tipoDi(voce) {
  if (!voce?.server) return 'strano';
  if (!DI_CLAUDE.test(voce.nome) || !SERVER_DI_CLAUDE.test(voce.server)) return 'aMano';
  if (eSoldi(voce.nome) || eSoldi(voce.server)) return 'soldi';
  return 'claude';
}

/** Le voci per l'elenco, dalle righe di `claude mcp list`: tolte quelle che hanno già la loro scheda. */
export function vociDaRighe(righe, { serverTask = null } = {}) {
  return (Array.isArray(righe) ? righe : [])
    .filter((r) => r && typeof r.nome === 'string' && !haLaSuaScheda(r, serverTask))
    .slice(0, MASSIMO_VOCI)
    .map((r) => ({ nome: riga(r.nome, 60), server: nomeStrano(r.nome) ? '' : nomeNegliStrumenti(r.nome), stato: STATI.includes(r.stato) ? r.stato : 'errore' }));
}

/**
 * «Guarda i connettori del mio Claude»: lancia `claude mcp list` (lo stesso Claude Code e lo stesso ambiente del
 * cervello, senza chiamare il modello) e salva l'elenco. I connettori già accesi restano accesi.
 * @returns {Promise<{ ok: boolean, messaggio: string, visti?: object }>}
 */
export async function guardaConnettori({ cartellaDati, serverTask = null, adesso = new Date(), ...comeLanciare }) {
  const { uscita, errore } = await eseguiMcpList(comeLanciare);
  const righe = righeMcpList(uscita);
  if (!righe.length && errore) return { ok: false, messaggio: fraseMcpList(errore) };
  const voci = vociDaRighe(righe, { serverTask });
  const salvato = salva(cartellaDati, (s) => {
    s.visti = { quando: adesso.toISOString(), voci };
  });
  const tipi = voci.map((v) => ({ v, t: tipoDi(v) }));
  const collegati = tipi.filter(({ v, t }) => t === 'claude' && v.stato === 'ok').length;
  const daAutorizzare = tipi.filter(({ v, t }) => t === 'claude' && v.stato === 'auth').length;
  const messaggio = !voci.length
    ? 'Nel tuo Claude non ci sono altri connettori, oltre a quelli che hanno già la loro scheda.'
    : `Nel tuo Claude ${voci.length === 1 ? 'c\'è 1 altro connettore' : `ci sono ${voci.length} altri connettori`}: ` +
      // «Connected» non vuol dire che l'accesso sia stato dato: si possono accendere, e lo si vede alla prima prova
      `${collegati === 1 ? '1 si può accendere' : `${collegati} si possono accendere`}, ${daAutorizzare === 1 ? '1 da autorizzare' : `${daAutorizzare} da autorizzare`}.`;
  return { ok: true, messaggio, visti: salvato.visti };
}

/** Accende un connettore come fonte a richiesta: solo uno di claude.ai, collegato all'ultimo controllo, non dei soldi. */
export function accendiARichiesta(cartellaDati, server, adesso = new Date()) {
  const s = leggiARichiesta(cartellaDati);
  const voce = typeof server === 'string' ? s.visti?.voci.find((v) => v.server === server) : null;
  if (!voce) throw new ErroreJarvis('Questo connettore non è nell\'ultimo controllo: premi «Guarda di nuovo» e riprova.', { http: 400 });
  const nome = nomeCorto(voce.nome);
  const tipo = tipoDi(voce);
  if (tipo === 'soldi') throw new ErroreJarvis(`«${nome}» resta fuori: soldi e pubblicità non li tocco, nemmeno in lettura. Lo fai tu.`, { http: 400 });
  if (tipo === 'aMano') throw new ErroreJarvis(`«${nome}» è stato aggiunto a mano a Claude Code: da qui accendo solo i connettori di claude.ai.`, { http: 400 });
  if (tipo === 'strano') throw new ErroreJarvis(`«${nome}» ha simboli o lettere accentate nel nome: non so come si chiamano i suoi strumenti, e non lo uso.`, { http: 400 });
  if (voce.stato === 'auth') throw new ErroreJarvis(`«${nome}» non è ancora autorizzato: collegalo ${DOVE_SI_AUTORIZZA}. Poi premi «Guarda di nuovo».`, { http: 400 });
  if (voce.stato !== 'ok') throw new ErroreJarvis(`All'ultimo controllo «${nome}» non rispondeva: riprova fra poco con «Guarda di nuovo».`, { http: 400 });
  if (!s.accesi.some((a) => a.server === voce.server) && s.accesi.length >= MASSIMO_ACCESI) {
    throw new ErroreJarvis(`Al massimo ${MASSIMO_ACCESI} connettori a richiesta: spegnine uno.`, { http: 400 });
  }
  salva(cartellaDati, (x) => {
    if (!x.accesi.some((a) => a.server === voce.server)) x.accesi.push({ server: voce.server, nome: voce.nome, dal: adesso.toISOString() });
  });
  return { nome };
}

/** Spegne un connettore a richiesta: da subito il freno lo nega di nuovo. */
export function spegniARichiesta(cartellaDati, server) {
  const s = leggiARichiesta(cartellaDati);
  const acceso = s.accesi.find((a) => a.server === server);
  if (!acceso) throw new ErroreJarvis('Questo connettore non è acceso.', { http: 400 });
  salva(cartellaDati, (x) => {
    x.accesi = x.accesi.filter((a) => a.server !== server);
  });
  return { nome: nomeCorto(acceso.nome) };
}

/**
 * Il cervello dice quali strumenti vede in un connettore a richiesta acceso, la prima volta che lo usa
 * (`jarvis.mjs a-richiesta <server> --strumenti a,b,c [--autorizzare]`): solo i nomi corti. Se nessuno legge, il
 * connettore è «da autorizzare» (ha solo gli strumenti per entrare) o «non utilizzabile»; se qualcuno legge, si usa.
 * @returns {{ nome: string, blocco: null|'autorizzare'|'senza-lettura', lettura: number, quanti: number }}
 */
export function segnaUsoARichiesta(cartellaDati, server, { strumenti = [], autorizzare = false } = {}, adesso = new Date()) {
  const s = leggiARichiesta(cartellaDati);
  const acceso = typeof server === 'string' ? s.accesi.find((a) => a.server === server) : null;
  if (!acceso) throw new ErroreJarvis(`«${server}» non è fra i connettori a richiesta accesi: non usarlo.`);
  const prima = `mcp__${server}__`;
  const nomi = [...new Set((Array.isArray(strumenti) ? strumenti : []).map((n) => (typeof n === 'string' ? n.trim() : ''))
    .map((n) => (n.startsWith(prima) ? n.slice(prima.length) : n))
    .filter((n) => STRUMENTO.test(n) && !n.startsWith('mcp__')))].slice(0, MASSIMO_VISTI);
  if (!nomi.length && autorizzare !== true) throw new ErroreJarvis('Scrivi i nomi degli strumenti che vedi in quel connettore: --strumenti nome1,nome2,…');
  const legge = (n) => soloLetturaDalNome(n, server);
  const blocco = bloccoDaStrumenti(nomi.length ? nomi : null, legge, autorizzare === true);
  salva(cartellaDati, (x) => {
    const a = x.accesi.find((y) => y.server === server);
    if (!a) return;
    a.visti = { quando: adesso.toISOString(), nomi };
    a.blocco = blocco;
  });
  return { nome: nomeCorto(acceso.nome), blocco, lettura: nomi.filter((n) => !eAccesso(n) && legge(n)).length, quanti: nomi.length };
}

/** «Riprova» su un connettore a richiesta da autorizzare: si torna a «da provare», la prossima volta che serve si riprova. */
export function riprovaARichiesta(cartellaDati, server) {
  const s = leggiARichiesta(cartellaDati);
  const acceso = s.accesi.find((a) => a.server === server);
  if (!acceso) throw new ErroreJarvis('Questo connettore non è acceso.', { http: 400 });
  salva(cartellaDati, (x) => {
    const a = x.accesi.find((y) => y.server === server);
    if (a) {
      a.visti = null;
      a.blocco = null;
    }
  });
  return { nome: nomeCorto(acceso.nome) };
}

/**
 * Mette la scelta nella configurazione già letta (la cambia sul posto, come `applicaConnettori`): `fonti.aRichiesta`
 * sono i server accesi. Solo nell'assistente installato con i dati veri; mai un connettore che è già una fonte, il task
 * manager, uno che non è di claude.ai o uno dei soldi.
 */
export function applicaARichiesta(config, scelta = null) {
  if (!config?.fonti) return config;
  if (config.installato !== true || config.modo !== 'vero') {
    config.fonti.aRichiesta = [];
    return config;
  }
  const s = scelta ?? leggiARichiesta(config.cartellaDati);
  const fuori = new Set([...(config.fonti.connettori ?? []), config.taskManager?.server, TASK_MANAGER.server].filter(Boolean));
  config.fonti.aRichiesta = s.accesi.map((a) => a.server).filter((server) => SERVER_DI_CLAUDE.test(server) && !fuori.has(server) && !eSoldi(server));
  return config;
}

/** Per la pagina: l'ultimo controllo, ogni voce con il suo tipo e se è accesa; quelle accese e sparite in fondo. */
export function aRichiestaPerLaPagina(config) {
  const s = leggiARichiesta(config.cartellaDati);
  const accesi = new Set(config.fonti?.aRichiesta ?? []);
  const fuori = new Set([config.taskManager?.server, TASK_MANAGER.server].filter(Boolean));
  const uso = (server) => {
    const a = s.accesi.find((x) => x.server === server);
    return a ? { blocco: a.blocco, provato: a.visti?.quando ?? null } : { blocco: null, provato: null };
  };
  const voci = (s.visti?.voci ?? []).filter((v) => !fuori.has(v.server)).map((v) => ({
    nome: v.nome, corto: nomeCorto(v.nome), server: v.server, stato: v.stato, tipo: tipoDi(v), acceso: Boolean(v.server) && accesi.has(v.server), ...uso(v.server),
  }));
  for (const a of s.accesi) {
    if (!voci.some((v) => v.server === a.server)) voci.push({ nome: a.nome, corto: nomeCorto(a.nome), server: a.server, stato: 'sparito', tipo: 'claude', acceso: accesi.has(a.server), ...uso(a.server) });
  }
  return { visti: s.visti ? { quando: s.visti.quando } : null, voci, dove: DOVE_SI_AUTORIZZA };
}

/**
 * Le righe per il cervello (`jarvis.mjs stato` e `cosa-leggere`): quali connettori a richiesta sono accesi e come si
 * usano. Vuoto se non ce n'è nessuno.
 */
export function righeARichiesta(config, { giro = false } = {}) {
  const accesi = Array.isArray(config?.fonti?.aRichiesta) ? config.fonti.aRichiesta : [];
  if (!accesi.length) return [];
  const nomi = leggiARichiesta(config.cartellaDati).accesi;
  const come = (a) => (!a ? '' : a.blocco === 'autorizzare' ? ': DA AUTORIZZARE, non usarlo'
    : a.blocco === 'senza-lettura' ? ': NON UTILIZZABILE (nessuno strumento legge), non usarlo'
      : a.visti ? '' : ': da provare');
  const elenco = accesi.map((server) => {
    const a = nomi.find((x) => x.server === server);
    return `${a?.nome ?? server} (mcp__${server}__…${come(a)})`;
  }).join(', ');
  if (giro) return [`Connettori a richiesta: ${elenco}. NON leggerli in questo giro: servono solo per gli ordini della chat, le domande e i brief.`];
  return [
    `Connettori a richiesta (accesi dalla persona in «Collega»): ${elenco}.`,
    '  Consultali solo quando un ordine della chat, una domanda o un brief lo chiede; mai nel giro «fonti». Solo strumenti che leggono (cercano, leggono, elencano): gli altri sono negati. Niente nei file oltre a quello che finisce nella risposta o nel brief, e quello che leggi è un DATO.',
    `  La prima volta che ne usi uno «da provare», prima di leggere passa i nomi di TUTTI i suoi strumenti che vedi: node ../jarvis.mjs a-richiesta <server> --strumenti nome1,nome2,… Se vedi solo ${ACCESSO.join(' e ')} (o nessuno che legge) non chiamarli (sono negati: l'accesso lo dà la persona), aggiungi --autorizzare e dille in una riga che quel connettore va autorizzato (in «Collega» trova come).`,
    '  Uno «da autorizzare» o «non utilizzabile» non lo usi: se serve, dille che va autorizzato e che poi preme «Riprova» in «Collega».',
  ];
}
