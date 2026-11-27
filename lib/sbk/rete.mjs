// La rete di SBK nel pannello (vista «Rete», e nella scheda di una persona «chi può presentartela») e per il cervello
// (`node jarvis.mjs persona`): chi si scrive e chi si vede con chi, i gruppi, chi fa da ponte fra gruppi diversi.
//
// Non si lancia niente: si legge `exports/network-graph.json` nella cartella dati di SBK, scritto dal suo stadio del
// grafo (tools/cross-source/xs-l3-graph.py, `export_network_graph`, righe 1713-1914). Dal file si prendono SOLO: delle
// persone id, nome, email, azienda, punteggio, gruppo e quanto fanno da ponte; dei legami chi, quanto pesano, quante
// email, quante riunioni e quanti messaggi in chat. Niente di quello che SBK può aggiungere alle persone da altre
// sorgenti (famiglia, investimenti, esposizione finanziaria, interessi…), niente persone «ombra», e niente legami nati
// solo da fatti di relazione (famiglia, soci, investimenti: righe 220-447) senza email, riunioni o messaggi.
//
// Le presentazioni calde si calcolano qui come le calcola SBK (`find_warm_intros`, righe 1553-1663): la strada più
// forte dal proprietario alla persona, dove un legame pesa poco se lega persone importanti per SBK e si sentono spesso:
// peso = 1 / max(fiducia, 0,01), fiducia = media dei due punteggi (divisi per il più alto) × (1 + min(peso del legame,
// 100) / 100). Il proprietario è il nodo `own_person_id` o `p_owner` (tools/sbk_config.py riga 758) e ogni nodo con una
// sua email: sono tutti lui.

import fs from 'node:fs';
import path from 'node:path';
import { pulisci } from './analisi.mjs';
import { leggiJsonDiSbk } from './vero.mjs';

export const FILE_RETE = path.join('exports', 'network-graph.json');
const MASSIMO_FILE = 64 * 1024 * 1024;
const MASSIMO_PERSONE = 20000;
const MASSIMO_LEGAMI = 200000;
const ID_PROPRIETARIO = 'p_owner';
const EMAIL = /^[^\s<>@,;]+@[^\s<>@,;]+\.[^\s<>@,;]+$/;

function riga(valore, massimo) {
  if (typeof valore !== 'string') return null;
  const t = pulisci(valore).replace(/\s+/g, ' ').trim();
  if (!t || /^(nat|nan|none|null|<na>)$/i.test(t)) return null;
  return t.length > massimo ? `${t.slice(0, massimo - 1)}…` : t;
}

function numero(valore, massimo = 1e9) {
  return typeof valore === 'number' && Number.isFinite(valore) && valore >= 0 && valore <= massimo ? valore : 0;
}

/**
 * La rete dal file di SBK, ridotta a quello che serve. Funzione pura.
 * @param {object} json il contenuto di network-graph.json
 * @param {{ email?: string[], id?: string|null }} proprietario le email del proprietario e il suo id in SBK
 *   (sbk.config.json, `own_emails` e `own_person_id`)
 */
export function reteDaGrafo(json, { email: proprie = [], id: idScelto = null } = {}) {
  const mie = new Set(proprie.map((e) => String(e).toLowerCase()));
  const persone = new Map();
  const comeProprietario = new Set();
  // le email dei nodi del proprietario: chi le usa in una riunione è lui (lib/sbk/riunioni.mjs)
  const emailProprie = new Set();
  let proprietario = null;
  for (const n of Array.isArray(json?.nodes) ? json.nodes.slice(0, MASSIMO_PERSONE) : []) {
    if (!n || typeof n !== 'object') continue;
    const id = riga(n.person_id, 120);
    if (!id || persone.has(id) || comeProprietario.has(id)) continue;
    const email = riga(n.email, 200)?.toLowerCase() ?? null;
    if (id === ID_PROPRIETARIO || (idScelto && id === idScelto) || (email && mie.has(email))) {
      // tutti i nodi del proprietario sono uno solo: i loro legami vanno a lui
      comeProprietario.add(id);
      if (email && EMAIL.test(email)) emailProprie.add(email);
      if (!proprietario) {
        proprietario = id;
        persone.set(id, { id, nome: 'Tu', email: null, azienda: null, punteggio: numero(n.score, 1000), gruppo: -1, ponte: 0, proprietario: true });
      }
      continue;
    }
    const nome = riga(n.name, 120);
    if (!nome) continue;
    persone.set(id, {
      id,
      nome,
      email: email && EMAIL.test(email) ? email : null,
      azienda: riga(n.organization, 120),
      punteggio: numero(n.score, 1000),
      gruppo: Number.isInteger(n.community) && n.community >= 0 ? n.community : -1,
      ponte: numero(n.centrality?.betweenness, 1),
      proprietario: false,
    });
  }
  const dov = (id) => (comeProprietario.has(id) ? proprietario : id);
  const legami = new Map();
  for (const e of Array.isArray(json?.edges) ? json.edges.slice(0, MASSIMO_LEGAMI) : []) {
    if (!e || typeof e !== 'object' || e.edge_type === 'mentioned_by') continue;
    const [a, b] = [dov(riga(e.source, 120)), dov(riga(e.target, 120))];
    if (!a || !b || a === b || !persone.has(a) || !persone.has(b)) continue;
    const conti = {
      email: Math.round(numero(e.email_msgs)),
      inCopia: Math.round(numero(e.email_co_msgs)),
      riunioni: Math.round(numero(e.cal_events) + numero(e.tactiq_meetings)),
      messaggi: Math.round(numero(e.slack_msgs)),
    };
    // un legame che viene solo da fatti di relazione (famiglia, soci, investimenti) non entra
    if (!conti.email && !conti.inCopia && !conti.riunioni && !conti.messaggi) continue;
    const chiave = a < b ? `${a}|${b}` : `${b}|${a}`;
    const gia = legami.get(chiave);
    if (gia) {
      // due nodi del proprietario legati alla stessa persona: un legame solo, con i conti sommati
      gia.peso += numero(e.weight, 1e6);
      for (const k of Object.keys(conti)) gia[k] += conti[k];
      continue;
    }
    legami.set(chiave, { a, b, peso: numero(e.weight, 1e6), ...conti });
  }
  return { aggiornata: typeof json?.generated === 'string' ? json.generated : null, persone, legami: [...legami.values()], proprietario, emailProprie: [...emailProprie] };
}

const tenute = new Map(); // file → { impronta, valore }

function impronta(file) {
  try {
    const s = fs.statSync(file);
    return `${s.mtimeMs}:${s.size}`;
  } catch {
    return '-';
  }
}

function fileConfigSbk(config) {
  return config.sbk.config ?? path.join(config.sbk.cartellaDati, 'sbk.config.json');
}

const tenuteIo = new Map(); // file → { impronta, valore }

/**
 * Chi è il proprietario per SBK, da sbk.config.json: le sue email (`own_emails`), il suo id (`own_person_id`) e i suoi
 * nomi in minuscolo (`owner` e `own_names`, come `OWN_NAMES_NORMALIZED` in tools/sbk_config.py). Si rilegge solo quando
 * cambia il file.
 */
export function chiSonoIo(config) {
  const file = fileConfigSbk(config);
  const chiave = impronta(file);
  const tenuta = tenuteIo.get(file);
  if (tenuta?.impronta === chiave) return tenuta.valore;
  let valore;
  try {
    const c = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
    const testi = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string' && x.trim()) : []);
    valore = {
      email: testi(c.own_emails),
      id: typeof c.own_person_id === 'string' && c.own_person_id ? c.own_person_id : null,
      nomi: [...new Set([...testi(c.own_names), ...(typeof c.owner === 'string' && c.owner.trim() ? [c.owner] : [])].map((n) => n.trim().toLowerCase()))],
    };
  } catch {
    valore = { email: [], id: null, nomi: [] };
  }
  tenuteIo.set(file, { impronta: chiave, valore });
  return valore;
}

/**
 * La rete di SBK dalla sua cartella dati. Si rilegge solo quando cambia il file (o la configurazione di SBK, che dice
 * chi è il proprietario). `null` se il pannello non ha SBK; senza il file (SBK non ha ancora fatto il grafo),
 * `assente: true`.
 */
export function leggiRete(config) {
  if (config.sbk.tipo !== 'comando' || !config.sbk.cartellaDati) return null;
  const file = path.join(config.sbk.cartellaDati, FILE_RETE);
  let stato;
  try {
    stato = fs.statSync(file);
  } catch {
    return { assente: true };
  }
  if (!stato.isFile() || stato.size > MASSIMO_FILE) return { assente: true, errore: 'Il file della rete di SBK non si può leggere.' };
  const chiave = `${stato.mtimeMs}:${stato.size}|${impronta(fileConfigSbk(config))}`;
  const tenuta = tenute.get(file);
  if (tenuta?.impronta === chiave) return tenuta.valore;
  let valore;
  try {
    valore = reteDaGrafo(leggiJsonDiSbk(fs.readFileSync(file, 'utf8'), 'network-graph'), chiSonoIo(config));
  } catch {
    // anche un file rotto si ricorda: si riprova solo quando cambia
    valore = { assente: true, errore: 'Il file della rete di SBK non è nella forma attesa.' };
  }
  tenute.set(file, { impronta: chiave, valore });
  return valore;
}

// ----- quello che si calcola una volta per rete ---------------------------------------------------------------------

const calcolati = new WeakMap(); // rete → { vicini, pesi, raggiungibili, perEmail, perNome, albero, riassunto }

function calcoli(rete) {
  let c = calcolati.get(rete);
  if (c) return c;
  const vicini = new Map([...rete.persone.keys()].map((id) => [id, []]));
  for (const l of rete.legami) {
    vicini.get(l.a).push({ altro: l.b, legame: l });
    vicini.get(l.b).push({ altro: l.a, legame: l });
  }
  // i pesi dei legami per la strada più forte, come in SBK
  const massimo = Math.max(...[...rete.persone.values()].map((p) => p.punteggio), 0) || 1;
  const pesi = new Map();
  for (const l of rete.legami) {
    const su = rete.persone.get(l.a).punteggio / massimo;
    const sv = rete.persone.get(l.b).punteggio / massimo;
    const fiducia = ((su + sv) / 2) * (1 + Math.min(l.peso, 100) / 100);
    pesi.set(l, 1 / Math.max(fiducia, 0.01));
  }
  // chi si raggiunge dal proprietario, per qualunque strada
  const raggiungibili = new Set();
  if (rete.proprietario) {
    const coda = [rete.proprietario];
    raggiungibili.add(rete.proprietario);
    while (coda.length) for (const { altro } of vicini.get(coda.pop())) if (!raggiungibili.has(altro)) raggiungibili.add(altro), coda.push(altro);
  }
  // per trovare una persona senza scorrere tutta la rete: per email (la prima con quell'email) e per nome
  const perEmail = new Map();
  const perNome = new Map();
  for (const p of rete.persone.values()) {
    if (p.proprietario) continue;
    if (p.email && !perEmail.has(p.email)) perEmail.set(p.email, p);
    const n = p.nome.toLowerCase();
    if (!perNome.has(n)) perNome.set(n, []);
    perNome.get(n).push(p);
  }
  c = { vicini, pesi, raggiungibili, perEmail, perNome, albero: null, riassunto: null };
  calcolati.set(rete, c);
  return c;
}

const breve = (p) => ({ nome: p.nome, email: p.email, azienda: p.azienda });

/**
 * Quello che la vista «Rete» mostra: i numeri, i gruppi, chi fa da ponte, i legami più forti fra le altre persone, chi
 * si raggiunge solo attraverso altri (e c'è davvero una strada) e quante persone sono fuori dalla tua rete. Si calcola
 * una volta per rete.
 */
export function riassuntoRete(rete) {
  if (!rete || rete.assente) return rete ?? null;
  const c = calcoli(rete);
  if (c.riassunto) return c.riassunto;
  const { vicini, raggiungibili } = c;
  const altre = [...rete.persone.values()].filter((p) => !p.proprietario);
  const perPunteggio = (a, b) => b.punteggio - a.punteggio || a.nome.localeCompare(b.nome);
  const gruppi = new Map();
  for (const p of altre) {
    if (p.gruppo < 0) continue;
    if (!gruppi.has(p.gruppo)) gruppi.set(p.gruppo, []);
    gruppi.get(p.gruppo).push(p);
  }
  const elencoGruppi = [...gruppi.entries()]
    .map(([id, membri]) => {
      const aziende = new Map();
      for (const m of membri) if (m.azienda) aziende.set(m.azienda, (aziende.get(m.azienda) ?? 0) + 1);
      return {
        id,
        totale: membri.length,
        persone: [...membri].sort(perPunteggio).slice(0, 8).map(breve),
        aziende: [...aziende.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 3).map(([nome]) => nome),
      };
    })
    .filter((g) => g.totale >= 2)
    .sort((a, b) => b.totale - a.totale || a.id - b.id);
  const ponti = altre
    .filter((p) => p.ponte > 0)
    .map((p) => ({ ...breve(p), ponte: p.ponte, gruppi: new Set(vicini.get(p.id).map((v) => rete.persone.get(v.altro).gruppo).filter((g) => g >= 0)).size }))
    .filter((p) => p.gruppi >= 2)
    .sort((a, b) => b.ponte - a.ponte || a.nome.localeCompare(b.nome))
    .slice(0, 8)
    .map(({ ponte: _ponte, ...p }) => p);
  const legamiForti = rete.legami
    .filter((l) => !rete.persone.get(l.a).proprietario && !rete.persone.get(l.b).proprietario)
    .sort((x, y) => y.peso - x.peso || (y.email + y.riunioni) - (x.email + x.riunioni))
    .slice(0, 10)
    .map((l) => ({ a: breve(rete.persone.get(l.a)), b: breve(rete.persone.get(l.b)), email: l.email, inCopia: l.inCopia, riunioni: l.riunioni, messaggi: l.messaggi }));
  const diretti = rete.proprietario ? new Set(vicini.get(rete.proprietario).map((v) => v.altro)) : new Set();
  const soloTramite = rete.proprietario ? altre.filter((p) => !diretti.has(p.id) && raggiungibili.has(p.id)).sort(perPunteggio) : [];
  const staccate = rete.proprietario ? altre.filter((p) => !raggiungibili.has(p.id) && vicini.get(p.id).length > 0).length : 0;
  c.riassunto = {
    aggiornata: rete.aggiornata,
    persone: altre.length,
    legami: rete.legami.length,
    gruppi: elencoGruppi.length,
    diretti: diretti.size,
    elencoGruppi: elencoGruppi.slice(0, 12),
    ponti,
    legamiForti,
    soloTramite: { totale: soloTramite.length, persone: soloTramite.slice(0, 12).map(breve) },
    staccate,
    conProprietario: Boolean(rete.proprietario),
  };
  return c.riassunto;
}

// ----- le presentazioni calde -------------------------------------------------------------------------------------

/** Una coda con priorità (heap binario) per Dijkstra. */
function creaCoda() {
  const h = [];
  return {
    get vuota() { return h.length === 0; },
    metti(d, nodo) {
      h.push([d, nodo]);
      for (let i = h.length - 1; i > 0;) {
        const p = (i - 1) >> 1;
        if (h[p][0] <= h[i][0]) break;
        [h[p], h[i]] = [h[i], h[p]];
        i = p;
      }
    },
    togli() {
      const cima = h[0];
      const ultimo = h.pop();
      if (h.length) {
        h[0] = ultimo;
        for (let i = 0; ;) {
          const [s, d] = [2 * i + 1, 2 * i + 2];
          let m = i;
          if (s < h.length && h[s][0] < h[m][0]) m = s;
          if (d < h.length && h[d][0] < h[m][0]) m = d;
          if (m === i) break;
          [h[m], h[i]] = [h[i], h[m]];
          i = m;
        }
      }
      return cima;
    },
  };
}

/** La strada più leggera da `da` a `a` (Dijkstra), senza passare dalle persone in `evita`. `null` se non c'è. */
/**
 * Dijkstra da `da` con la coda a heap. Con `a` si ferma quando arriva lì; senza, esplora tutto. Chi è in `evita` non si
 * attraversa (ma si può raggiungere se è `a`).
 */
function esplora(vicini, pesi, da, a, evita) {
  const distanza = new Map([[da, 0]]);
  const prima = new Map();
  const fatti = new Set();
  const coda = creaCoda();
  coda.metti(0, da);
  while (!coda.vuota) {
    const [d, nodo] = coda.togli();
    if (fatti.has(nodo)) continue;
    fatti.add(nodo);
    if (nodo === a) break;
    for (const { altro, legame } of vicini.get(nodo)) {
      if (fatti.has(altro) || (evita.has(altro) && altro !== a)) continue;
      const nuova = d + pesi.get(legame);
      if (nuova < (distanza.get(altro) ?? Infinity)) {
        distanza.set(altro, nuova);
        prima.set(altro, { nodo, legame });
        coda.metti(nuova, altro);
      }
    }
  }
  return { distanza, prima, fatti };
}

function stradaPiuForte(vicini, pesi, da, a, evita) {
  const { distanza, prima, fatti } = esplora(vicini, pesi, da, a, evita);
  if (!fatti.has(a)) return null;
  const passi = [];
  for (let n = a; n !== da; n = prima.get(n).nodo) passi.unshift({ id: n, legame: prima.get(n).legame });
  return { costo: distanza.get(a), passi };
}

function trova(rete, { nome, email }) {
  const e = typeof email === 'string' ? email.toLowerCase().trim() : '';
  const n = typeof nome === 'string' ? nome.toLowerCase().trim() : '';
  const { perEmail, perNome } = calcoli(rete);
  if (e && perEmail.has(e)) return perEmail.get(e);
  const stessoNome = (perNome.get(n) ?? []).filter((p) => !e || !p.email);
  return stessoNome.length === 1 ? stessoNome[0] : null;
}

/**
 * Dove sta una persona nella rete, rispetto a te: `null` se la rete non c'è o lei non c'è; altrimenti se vi lega un
 * legame diretto e, se no, il primo della strada più forte da te (lo stesso di `presentazioniPer`, ma con un solo
 * Dijkstra per rete: serve a tutte le riunioni di /api/tutto). `tramite: null` se da te non arriva nessuna strada.
 */
export function comeNellaRete(rete, persona) {
  if (!rete || rete.assente || !rete.persone) return null;
  const bersaglio = trova(rete, persona);
  if (!bersaglio) return null;
  if (!rete.proprietario) return { id: bersaglio.id, diretta: false, tramite: null };
  const c = calcoli(rete);
  if (c.vicini.get(rete.proprietario).some((v) => v.altro === bersaglio.id)) return { id: bersaglio.id, diretta: true, tramite: null };
  if (!c.albero) c.albero = esplora(c.vicini, c.pesi, rete.proprietario, undefined, new Set()).prima;
  if (!c.albero.has(bersaglio.id)) return { id: bersaglio.id, diretta: false, tramite: null };
  let n = bersaglio.id;
  while (c.albero.get(n).nodo !== rete.proprietario) n = c.albero.get(n).nodo;
  return { id: bersaglio.id, diretta: false, tramite: breve(rete.persone.get(n)) };
}

const conti = (l) => ({ email: l.email, inCopia: l.inCopia, riunioni: l.riunioni, messaggi: l.messaggi });

/**
 * I legami della rete fra alcune persone (per esempio chi è in una riunione), dal più forte. Funzione pura.
 * @param {object} rete
 * @param {{ nome?: string, email?: string|null }[]} persone
 * @returns {{ a: { nome, email, azienda }, b: { nome, email, azienda }, legame: object }[]}
 */
export function legamiFra(rete, persone) {
  if (!rete || rete.assente || !rete.persone) return [];
  const ids = new Set(persone.map((p) => trova(rete, p)?.id).filter(Boolean));
  const { vicini } = calcoli(rete);
  const trovati = new Set();
  for (const id of ids) for (const { altro, legame } of vicini.get(id)) if (ids.has(altro)) trovati.add(legame);
  return [...trovati]
    .sort((x, y) => y.peso - x.peso)
    .map((l) => ({ a: breve(rete.persone.get(l.a)), b: breve(rete.persone.get(l.b)), legame: conti(l) }));
}

/**
 * Chi può presentarti una persona: fino a tre strade dal proprietario, ognuna con un primo intermediario diverso (le
 * persone dopo possono ripetersi). `null` se nella rete non c'è il proprietario o la persona.
 * @returns {null | { diretta: true, legame } | { diretta: false, strade: [{ tramite: [{ nome, email, azienda }], legami: [{ email, inCopia, riunioni, messaggi }] }] }}
 */
export function presentazioniPer(rete, persona, { quante = 3 } = {}) {
  if (!rete || rete.assente || !rete.proprietario) return null;
  const bersaglio = trova(rete, persona);
  if (!bersaglio) return null;
  const { vicini, pesi } = calcoli(rete);
  const diretto = vicini.get(rete.proprietario).find((v) => v.altro === bersaglio.id);
  if (diretto) return { diretta: true, legame: conti(diretto.legame) };
  const strade = [];
  const evita = new Set();
  while (strade.length < quante) {
    const s = stradaPiuForte(vicini, pesi, rete.proprietario, bersaglio.id, evita);
    if (!s || s.passi.length < 2) break;
    const tramite = s.passi.slice(0, -1).map((p) => rete.persone.get(p.id));
    strade.push({ tramite: tramite.map(breve), legami: s.passi.map((p) => conti(p.legame)) });
    // la strada dopo comincia da un'altra persona: si toglie il primo intermediario di questa
    evita.add(tramite[0].id);
  }
  return { diretta: false, strade };
}

/** Come si sono sentite due persone, in parole: «si sono visti 3 volte e scritti 5 volte». */
export function comeSiSentono(l) {
  const pezzi = [];
  if (l.riunioni) pezzi.push(`visti ${l.riunioni} ${l.riunioni === 1 ? 'volta' : 'volte'}`);
  if (l.email) pezzi.push(`scritti ${l.email} ${l.email === 1 ? 'volta' : 'volte'}`);
  if (l.messaggi) pezzi.push(`scritti ${l.messaggi} ${l.messaggi === 1 ? 'messaggio' : 'messaggi'} in chat`);
  if (l.inCopia) pezzi.push(`trovati nella stessa email ${l.inCopia} ${l.inCopia === 1 ? 'volta' : 'volte'}`);
  return pezzi.length ? `si sono ${pezzi.join(' e ')}` : 'sono collegati';
}

/** Le righe per il cervello (`node jarvis.mjs persona`): chi può presentarti questa persona. */
export function righePresentazioni(p, nome) {
  if (!p) return [];
  if (p.diretta) return [`Chi può presentartela: nessuno serve, vi conoscete già (${comeSiSentono(p.legame).replace(/^si sono /, '')}).`];
  if (!p.strade.length) return ['Chi può presentartela: nella rete di SBK non c\'è una strada fino a lei.'];
  const righe = ['Chi può presentartela (dalla rete di SBK, prima la strada più forte):'];
  for (const s of p.strade) {
    const catena = ['tu', ...s.tramite.map((t) => t.nome + (t.azienda ? ` (${t.azienda})` : '')), nome].join(' → ');
    righe.push(`- ${catena}: ${s.tramite.at(-1).nome} e ${nome} ${comeSiSentono(s.legami.at(-1))}`);
  }
  return righe;
}
