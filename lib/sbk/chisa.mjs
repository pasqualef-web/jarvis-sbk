// «Chi sa cosa su X?»: le persone che erano nelle riunioni e nei messaggi su quell'argomento, quante volte e quando.
//
// È la parte gratuita del «chi sa cosa» di SBK (tools/cross-source/xs-l3-knows-query.py, `who_knows_subject`): SBK lo
// fa dagli episodi, e quelli che non chiedono un modello sono le riunioni del calendario con il loro titolo e chi
// c'era (xs-l2-calendar-episodes.py). Qui si usa la stessa cosa, da quello che Jarvis dà a SBK: il registro di
// lib/sbk/ingresso.mjs (titolo, quando, partecipanti di riunioni e messaggi, MAI il testo), più quello che Jarvis ha
// adesso e il registro non ha ancora (la funzione `ricava`, la stessa che lo riempie). Niente modello, niente
// container: si legge un file della cartella dati di Jarvis.
//
// Il registro si scrive a ogni preparazione di SBK e a ogni storico: prima della prima, «quello che Jarvis ha visto»
// sono le riunioni di oggi e domani e i messaggi che aspettano una risposta.

import { giorniFra, giornoLocale } from '../ore.mjs';
import { leggiRegistro, ricava } from './ingresso.mjs';
import { chiSonoIo, leggiRete } from './rete.mjs';

const PAROLE_VUOTE = new Set([
  'chi', 'sa', 'sanno', 'cosa', 'qualcosa', 'su', 'di', 'da', 'del', 'della', 'dello', 'dei', 'degli', 'delle', 'sul', 'sulla',
  'sullo', 'sui', 'sugli', 'sulle', 'sull', 'dell', 'il', 'lo', 'la', 'gli', 'le', 'un', 'una', 'uno', 'ed', 'al', 'alla', 'allo',
  'agli', 'alle', 'per', 'con', 'nel', 'nella', 'nello', 'nei', 'negli', 'nelle', 'che', 'the', 'an', 'of', 'on', 'about',
  'and', 'for', 'with', 'to', 'in', 'who', 'knows', 'what',
]);
const MASSIMO_PAROLE = 6;
const CANALI = { calendario: 'riunioni', email: 'email', slack: 'chat' };
// i titoli che `ricava` mette quando la fonte non ne ha uno: non dicono di cosa si parlava
const TITOLI_DI_RIPIEGO = new Set(['email', 'slack']);

/** Minuscolo, senza accenti, a parole. */
function parole(testo) {
  return String(testo ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
}

/**
 * Le parole di una domanda che contano: niente parole vuote né lettere sole. Se così non resta niente («M&A», «AI»),
 * tutte le parole com'erano.
 */
export function paroleDellaDomanda(domanda) {
  const tutte = parole(domanda);
  const utili = tutte.filter((p) => p.length >= 2 && !PAROLE_VUOTE.has(p));
  return [...new Set(utili.length ? utili : tutte)].slice(0, MASSIMO_PAROLE);
}

/**
 * Una parola cercata c'è nel titolo se è uguale a una sua parola. Se è di almeno 4 lettere, anche:
 * - se comincia una parola del titolo («pilot» → «pilota»);
 * - se una parola del titolo di almeno 4 lettere la comincia e le manca una lettera sola («pilota» → «pilot», ma non
 *   «report» → «repo» né «marketing» → «mark»);
 * - se cambia solo l'ultima lettera, da 5 lettere in su («fatture» → «fattura»).
 */
function nelTitolo(cercata, titolo) {
  return titolo.some((t) => t === cercata || (cercata.length >= 4 && (
    t.startsWith(cercata) ||
    (t.length >= 4 && cercata.startsWith(t) && cercata.length - t.length === 1) ||
    (cercata.length >= 5 && t.length === cercata.length && t.slice(0, -1) === cercata.slice(0, -1)))));
}

/** Le persone del registro e quelle di adesso, unite campo per campo (un nome non si perde se adesso c'è solo l'email). */
function unisciPersone(prima = {}, dopo = {}) {
  const tutte = { ...prima };
  for (const [k, p] of Object.entries(dopo)) {
    const v = tutte[k] ?? {};
    tutte[k] = { ...v, ...p, nome: p?.nome || v.nome || '', email: p?.email || v.email || '' };
  }
  return tutte;
}

/**
 * Il registro di quello che Jarvis dà a SBK, più quello che ha adesso e il registro non ha ancora. Funzione pura.
 * @param {{ interazioni: object, persone: object }} registro lib/sbk/ingresso.mjs, leggiRegistro
 * @param {{ riunioni?: object[], bozze?: object[], persone?: object }} ora i dati di Jarvis adesso
 * @param {Date} adesso
 */
export function fonteChiSa(registro, { riunioni = [], bozze = [], persone = {} } = {}, adesso = new Date()) {
  const ora = ricava({ riunioni, bozze, persone, adesso });
  return {
    interazioni: { ...(registro?.interazioni ?? {}), ...ora.interazioni },
    persone: unisciPersone(registro?.persone ?? {}, ora.persone),
  };
}

/**
 * Chi sa cosa su un argomento. Funzione pura. `null` se nella domanda non c'è un argomento.
 * La stessa persona scritta per email e solo per nome (due chiavi del registro) conta una volta, come in
 * `righePerSbk`; la stessa riunione vista due volte (dal calendario e da una scheda: stesso giorno, stesso titolo) anche.
 * @param {{ interazioni: object, persone: object }} fonte fonteChiSa
 * @param {string} domanda
 * @param {{ proprie?: string[], nomiMiei?: string[], massimo?: number, adesso?: Date }} [opzioni] chi sei: non sei fra le risposte
 * @returns {null | { parole: string[], trovate: number, persone: { nome, email, volte, ultima, prossima, titoli: string[], canali: string[] }[], altre: number }}
 */
export function chiSaCosa(fonte, domanda, { proprie = [], nomiMiei = [], massimo = 5, adesso = new Date() } = {}) {
  const cercate = paroleDellaDomanda(domanda);
  if (!cercate.length) return null;
  const mie = new Set(proprie.map((e) => String(e).trim().toLowerCase()));
  const mieiNomi = new Set(nomiMiei.map((n) => String(n).trim().toLowerCase()));
  const persone = fonte?.persone ?? {};
  // chi è scritto solo per nome prende l'email, se la stessa persona è nota anche con l'email (come righePerSbk)
  const perNome = {};
  for (const p of Object.values(persone)) if (p?.email && p.nome) perNome[String(p.nome).toLowerCase()] = String(p.email).toLowerCase();
  const risolvi = (k) => (k.startsWith('nome:') && perNome[k.slice(5)] ? perNome[k.slice(5)] : k);
  const ora = adesso.toISOString();
  const chi = new Map(); // chiave della persona → conti
  const episodi = new Set();
  for (const i of Object.values(fonte?.interazioni ?? {})) {
    if (!i || typeof i.title !== 'string' || typeof i.ts !== 'string' || !Array.isArray(i.participants)) continue;
    if (!Number.isFinite(Date.parse(i.ts)) || TITOLI_DI_RIPIEGO.has(i.title.trim().toLowerCase())) continue;
    if (!cercate.every((p) => nelTitolo(p, parole(i.title)))) continue;
    const episodio = `${i.ts.slice(0, 10)}|${i.title.trim().toLowerCase()}`;
    for (const k of new Set(i.participants.filter((x) => typeof x === 'string').map(risolvi))) {
      const p = persone[k];
      const nome = typeof p?.nome === 'string' && p.nome.trim() ? p.nome.trim() : null;
      const email = typeof p?.email === 'string' && p.email.includes('@') ? p.email.trim().toLowerCase() : (k.includes('@') && !k.startsWith('nome:') ? k : null);
      if (!nome && !email) continue;
      if ((email && mie.has(email)) || (nome && mieiNomi.has(nome.toLowerCase()))) continue;
      const c = chi.get(k) ?? { nome: nome ?? email, email, episodi: new Set(), ultima: '', prossima: '', titoli: [], canali: new Set() };
      if (c.episodi.has(episodio)) continue;
      c.episodi.add(episodio);
      episodi.add(episodio);
      c.titoli.push({ ts: i.ts, titolo: i.title.trim() });
      if (i.ts <= ora) c.ultima = i.ts > c.ultima ? i.ts : c.ultima;
      else c.prossima = !c.prossima || i.ts < c.prossima ? i.ts : c.prossima;
      if (CANALI[i.canale]) c.canali.add(CANALI[i.canale]);
      chi.set(k, c);
    }
  }
  const quando = (c) => c.ultima || c.prossima;
  const tutte = [...chi.values()]
    .sort((a, b) => b.episodi.size - a.episodi.size || (quando(a) < quando(b) ? 1 : quando(a) > quando(b) ? -1 : 0) || a.nome.localeCompare(b.nome))
    .map((c) => ({
      nome: c.nome,
      email: c.email,
      volte: c.episodi.size,
      ultima: c.ultima || null,
      prossima: c.prossima || null,
      titoli: [...new Set(c.titoli.sort((a, b) => (a.ts < b.ts ? 1 : -1)).map((t) => t.titolo))].slice(0, 3),
      canali: [...c.canali].sort(),
    }));
  return { parole: cercate, trovate: episodi.size, persone: tutte.slice(0, massimo), altre: Math.max(0, tutte.length - massimo) };
}

function quando(ts, adesso) {
  const n = giorniFra(giornoLocale(new Date(ts)), giornoLocale(adesso));
  if (n < 0) return n === -1 ? 'domani' : `fra ${-n} giorni`;
  if (n === 0) return 'oggi';
  return n === 1 ? 'ieri' : `${n} giorni fa`;
}

/** L'argomento come la persona l'ha scritto, senza il punto di domanda e gli spazi in fondo. */
function argomentoPulito(domanda) {
  return String(domanda ?? '').trim().replace(/[\s?!.]+$/u, '');
}

/** La risposta in una riga, per la chat e per il cervello. */
export function testoChiSa(esito, domanda, adesso) {
  const argomento = argomentoPulito(domanda);
  if (!esito) return 'Dimmi su cosa: «chi sa cosa su» e l\'argomento.';
  if (!esito.persone.length) return `Nelle riunioni e nei messaggi che Jarvis ha visto non c'è niente su «${argomento}».`;
  const chi = esito.persone.map((p) => {
    const quanteVolte = p.volte === 1 ? '1 volta' : `${p.volte} volte`;
    const quandoTesto = p.ultima ? `l'ultima ${quando(p.ultima, adesso)}` : `la prossima ${quando(p.prossima, adesso)}`;
    return `${p.nome}, ${quanteVolte}, ${quandoTesto} («${p.titoli[0]}»)`;
  });
  const altre = esito.altre ? `; e ${esito.altre === 1 ? 'un\'altra persona' : `altre ${esito.altre} persone`}` : '';
  return `Su «${argomento}», da ${esito.trovate === 1 ? '1 riunione o messaggio' : `${esito.trovate} fra riunioni e messaggi`} che Jarvis ha visto: ${chi.join('; ')}${altre}. ` +
    'Sono titoli e partecipanti, non i testi.';
}

/**
 * Chi sei, per non metterti fra le risposte: le email e i nomi di sbk.config.json, le email dei tuoi nodi nella rete di
 * SBK, e il nome in configurazione. Senza SBK solo il nome in configurazione, scritto uguale.
 */
export function tuPerChiSa(config) {
  const nome = config.persona && config.persona !== 'Tu' ? [config.persona] : [];
  if (config.sbk.tipo !== 'comando') return { proprie: [], nomiMiei: nome };
  const io = chiSonoIo(config);
  let dallaRete = [];
  try {
    const rete = leggiRete(config);
    dallaRete = Array.isArray(rete?.emailProprie) ? rete.emailProprie : [];
  } catch {
    // la rete non si legge: bastano le email di sbk.config.json
  }
  return { proprie: [...io.email, ...dallaRete], nomiMiei: [...io.nomi, ...nome] };
}

/** Chi sa cosa, dai dati di Jarvis: il registro per SBK più quello che c'è adesso. */
export function chiSaCosaDaJarvis({ config, dati, domanda, adesso = new Date() }) {
  const fonte = fonteChiSa(leggiRegistro(config), { riunioni: dati.leggiRiunioni(), bozze: dati.leggiBozze(), persone: dati.leggiPersone() }, adesso);
  return chiSaCosa(fonte, domanda, { ...tuPerChiSa(config), adesso });
}
