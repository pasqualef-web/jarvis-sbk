// Le letture della porta MCP: quello che l'assistente sa, per chi sta dall'altra parte (il suo SBK, il suo Jarvis).
//
// Quattro elenchi: lo stato, le persone, la conoscenza (i fatti di SBK sulle persone), gli impegni e i task. Si leggono
// a pagine, con un cursore opaco: chi tiene il cursore dell'ultima volta prende solo le novità (le voci cambiate dopo).
// Ogni voce ha un `id` stabile e un `quando` (ISO): l'ordine è (quando, id), il cursore dice dove si era arrivati.
//
// Mai: telefono, LinkedIn, configurazione, chiavi e token, la cassaforte, la chat, gli ordini, il registro del freno,
// i permessi. Si prendono solo i campi elencati qui sotto, uno per uno.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { apriDati } from '../lib/dati.mjs';
import { leggiJson } from '../lib/file.mjs';
import { memoriaPerLaPagina, chiavePersona } from '../lib/memoria.mjs';
import { leggiConoscenza } from '../lib/sbk/conoscenza.mjs';
import { leggiMemoria } from '../lib/sbk/memoria.mjs';

/** Quante voci al massimo in una pagina, e quante di base. */
export const LIMITE_MASSIMO = 200;
export const LIMITE_BASE = 50;
/** La grandezza massima di una pagina (il JSON delle voci). */
export const BYTE_PAGINA = 60 * 1024;

const EMAIL = /^[^\s<>@,;|]+@[^\s<>@,;|]+\.[^\s<>@,;|]+$/;

/** Un testo di una riga, senza caratteri di controllo, accorciato. `null` se vuoto. */
export function riga(valore, massimo = 200) {
  if (typeof valore !== 'string') return null;
  // eslint-disable-next-line no-control-regex
  const t = valore.replace(/[\x00-\x1f\x7f]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!t) return null;
  return t.length > massimo ? `${t.slice(0, massimo - 1)}…` : t;
}

const impronta = (testo) => crypto.createHash('sha256').update(testo).digest('hex').slice(0, 16);
const giornoIso = (giorno) => (typeof giorno === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(giorno) ? `${giorno}T12:00:00.000Z` : null);
const istante = (v) => (typeof v === 'string' && Number.isFinite(Date.parse(v)) ? new Date(Date.parse(v)).toISOString() : null);
const piuRecente = (...valori) => valori.filter(Boolean).sort().at(-1) ?? null;

function mtime(file) {
  try {
    return fs.statSync(file).mtime.toISOString();
  } catch {
    return null;
  }
}

// ----- il cursore ----------------------------------------------------------------------------------------------

/** Il cursore di una voce: base64url di `{ q: quando, i: id }`. */
export function cursoreDi(voce) {
  return Buffer.from(JSON.stringify({ q: voce.quando, i: voce.id }), 'utf8').toString('base64url');
}

/** Il cursore ricevuto, oppure null se manca. Lancia un Error con una frase se non è uno dei nostri. */
export function leggiCursore(valore) {
  if (valore === undefined || valore === null || valore === '') return null;
  if (typeof valore !== 'string' || valore.length > 400 || !/^[A-Za-z0-9_-]+$/.test(valore)) throw new Error('Il cursore non è valido: usa quello dato dall\'ultima risposta, oppure nessuno per ricominciare.');
  try {
    const c = JSON.parse(Buffer.from(valore, 'base64url').toString('utf8'));
    if (c && typeof c.q === 'string' && typeof c.i === 'string') return c;
  } catch {
    // sotto
  }
  throw new Error('Il cursore non è valido: usa quello dato dall\'ultima risposta, oppure nessuno per ricominciare.');
}

/** Il limite chiesto, fra 1 e LIMITE_MASSIMO. */
export function leggiLimite(valore) {
  if (valore === undefined || valore === null) return LIMITE_BASE;
  if (!Number.isInteger(valore) || valore < 1) throw new Error(`Il limite deve essere un numero intero da 1 a ${LIMITE_MASSIMO}.`);
  return Math.min(valore, LIMITE_MASSIMO);
}

const confronta = (a, b) => (a.quando < b.quando ? -1 : a.quando > b.quando ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/**
 * Una pagina di voci dopo il cursore, entro il limite e la grandezza massima (almeno una voce, se c'è). Funzione pura.
 * @returns {{ voci: object[], cursore: string|null, altre: number, finite: boolean }}
 */
export function pagina(voci, { cursore = null, limite = LIMITE_BASE, byte = BYTE_PAGINA } = {}) {
  const ordinate = voci.filter((v) => v && typeof v.id === 'string' && typeof v.quando === 'string').sort(confronta);
  const dopo = cursore ? ordinate.filter((v) => confronta(v, { quando: cursore.q, id: cursore.i }) > 0) : ordinate;
  const prese = [];
  let grandezza = 2;
  for (const v of dopo) {
    if (prese.length >= limite) break;
    const peso = Buffer.byteLength(JSON.stringify(v), 'utf8') + 1;
    if (prese.length && grandezza + peso > byte) break;
    prese.push(v);
    grandezza += peso;
  }
  const altre = dopo.length - prese.length;
  const ultima = prese.at(-1);
  return {
    voci: prese,
    // senza voci nuove il cursore resta quello di prima: la prossima volta si riparte da lì
    cursore: ultima ? cursoreDi(ultima) : cursore ? cursoreDi({ quando: cursore.q, id: cursore.i }) : null,
    altre,
    finite: altre === 0,
  };
}

// ----- le persone ---------------------------------------------------------------------------------------------

/** Chi è la persona stessa (non compare fra le persone): dalle fonti collegate, se il modulo c'è. */
async function io(config) {
  try {
    const { ioDalleDirette } = await import('../lib/collega/dirette.mjs');
    const { ioDaiConnettori } = await import('../lib/collega/connettori.mjs');
    return ioDaiConnettori(config.cartellaDati, ioDalleDirette(config.cartellaDati, config));
  } catch {
    return { nomi: [], email: [] };
  }
}

/** Dal registro per SBK: per ogni persona quante volte compare, il primo e l'ultimo contatto. */
function contattiDalRegistro(cartellaDati) {
  const registro = leggiJson(path.join(cartellaDati, 'sbk-ingresso', 'registro.json'), null);
  const per = new Map();
  const interazioni = registro?.interazioni && typeof registro.interazioni === 'object' ? Object.values(registro.interazioni) : [];
  for (const i of interazioni) {
    const quando = istante(i?.ts);
    if (!quando || !Array.isArray(i.participants)) continue;
    for (const p of i.participants) {
      const k = chiavePersona(p);
      if (!k) continue;
      const v = per.get(k) ?? { primo: quando, ultimo: quando };
      if (quando < v.primo) v.primo = quando;
      if (quando > v.ultimo) v.ultimo = quando;
      per.set(k, v);
    }
  }
  const schede = registro?.persone && typeof registro.persone === 'object' ? registro.persone : {};
  return { per, schede, aggiornato: istante(registro?.aggiornato) ?? mtime(path.join(cartellaDati, 'sbk-ingresso', 'registro.json')) };
}

/** Le persone che l'assistente conosce: dalla sua memoria (le fonti lette) e dalla memoria di SBK. */
export async function vociPersone(config) {
  const cartellaDati = config.cartellaDati;
  const mia = memoriaPerLaPagina(cartellaDati, { io: await io(config) });
  const registro = contattiDalRegistro(cartellaDati);
  const persone = new Map();
  const chiaveDi = (email, nome) => (email && EMAIL.test(email) ? email.toLowerCase() : nome ? `nome:${nome.toLowerCase()}` : '');
  const prendi = (k) => {
    if (!persone.has(k)) persone.set(k, { k, nome: null, email: null, azienda: null, ruolo: null, cerchia: null, punteggio: null, primoContatto: null, ultimoContatto: null, canali: [], volte: 0, da: new Set(), quando: null });
    return persone.get(k);
  };
  for (const p of mia.persone ?? []) {
    const k = chiaveDi(p.email, p.nome);
    if (!k) continue;
    const v = prendi(k);
    const scheda = registro.schede[p.chiave] ?? registro.schede[p.email] ?? {};
    v.nome ||= riga(p.nome, 120) ?? riga(scheda.nome, 120);
    v.email ||= p.email && EMAIL.test(p.email) ? p.email.toLowerCase() : null;
    v.azienda ||= riga(scheda.azienda, 120);
    v.ruolo ||= riga(scheda.ruolo, 120);
    v.volte += Number.isInteger(p.volte) ? p.volte : 0;
    const date = registro.per.get(p.chiave) ?? (p.email ? registro.per.get(p.email.toLowerCase()) : null);
    if (date) {
      v.primoContatto = date.primo.slice(0, 10);
      v.ultimoContatto = date.ultimo.slice(0, 10);
      v.quando = piuRecente(v.quando, date.ultimo);
    }
    v.quando ||= registro.aggiornato;
    v.da.add('assistente');
  }
  const sbk = config.sbk?.tipo === 'comando' ? leggiMemoria(config) : null;
  for (const p of sbk?.persone ?? []) {
    const k = chiaveDi(p.email, p.nome);
    if (!k) continue;
    const v = prendi(k);
    v.nome ||= riga(p.nome, 120);
    v.email ||= p.email ?? null;
    v.cerchia = p.cerchia ?? null;
    v.punteggio = Number.isFinite(p.punteggio) ? p.punteggio : null;
    if (p.primoContatto && (!v.primoContatto || p.primoContatto < v.primoContatto)) v.primoContatto = p.primoContatto;
    if (p.ultimoContatto && (!v.ultimoContatto || p.ultimoContatto > v.ultimoContatto)) v.ultimoContatto = p.ultimoContatto;
    v.canali = (p.canali ?? []).map((c) => ({ canale: riga(c.etichetta, 40), numero: Number.isInteger(c.numero) ? c.numero : 0, cosa: riga(c.unita, 40) })).filter((c) => c.canale);
    v.quando = piuRecente(v.quando, giornoIso(p.ultimoContatto), istante(sbk.aggiornata)) ?? v.quando;
    v.da.add('sbk');
  }
  const ripiego = registro.aggiornato ?? istante(sbk?.aggiornata) ?? new Date(0).toISOString();
  return [...persone.values()].filter((v) => v.nome || v.email).map((v) => ({
    id: `p-${impronta(v.k)}`,
    quando: v.quando ?? ripiego,
    nome: v.nome ?? v.email,
    email: v.email,
    ...(v.azienda ? { azienda: v.azienda } : {}),
    ...(v.ruolo ? { ruolo: v.ruolo } : {}),
    ...(v.cerchia ? { cerchia: v.cerchia } : {}),
    ...(v.punteggio !== null ? { punteggio: v.punteggio } : {}),
    ...(v.primoContatto ? { primoContatto: v.primoContatto } : {}),
    ...(v.ultimoContatto ? { ultimoContatto: v.ultimoContatto } : {}),
    ...(v.canali.length ? { canali: v.canali } : {}),
    ...(v.volte ? { volte: v.volte } : {}),
    da: [...v.da],
  }));
}

// ----- la conoscenza ------------------------------------------------------------------------------------------

/** I profili di SBK: chi è (aziende, ruoli, email, altri nomi), i contatti per canale e gli impegni aperti. */
export function vociConoscenza(config, { persona = null } = {}) {
  const k = config.sbk?.tipo === 'comando' ? leggiConoscenza(config) : null;
  const filtro = typeof persona === 'string' && persona.trim() ? persona.trim().toLowerCase() : null;
  const ripiego = istante(k?.aggiornata) ?? new Date(0).toISOString();
  const valori = (elenco) => (Array.isArray(elenco) ? elenco.map((x) => riga(x?.valore, 120)).filter(Boolean) : []);
  return (k?.profili ?? [])
    .filter((p) => !filtro || (p.nome ?? '').toLowerCase().includes(filtro) || (p.email ?? []).some((e) => e.includes(filtro)) || (p.altriNomi ?? []).some((n) => n.toLowerCase().includes(filtro)))
    .map((p) => ({
      id: `k-${impronta(p.id || p.nome)}`,
      quando: istante(p.aggiornato) ?? ripiego,
      nome: riga(p.nome, 120),
      ...(p.altriNomi?.length ? { altriNomi: p.altriNomi.map((n) => riga(n, 120)).filter(Boolean).slice(0, 10) } : {}),
      email: (p.email ?? []).filter((e) => EMAIL.test(e)).slice(0, 10),
      aziende: valori(p.aziende).slice(0, 10),
      ruoli: valori(p.ruoli).slice(0, 10),
      contatti: (p.canali ?? []).map((c) => ({ canale: riga(c.etichetta, 40), primo: c.primo ?? null, ultimo: c.ultimo ?? null })).filter((c) => c.canale),
      impegni: (p.impegni ?? []).map((i) => ({ titolo: riga(i.titolo, 200), scadenza: i.scadenza ?? null })).filter((i) => i.titolo),
    }))
    .filter((v) => v.nome);
}

// ----- impegni e task -----------------------------------------------------------------------------------------

/** Gli impegni aperti che SBK ha sulle persone, e i task dell'elenco unico (quelli di SBK e del task manager). */
export function vociImpegni(config) {
  const voci = [];
  for (const p of vociConoscenza(config)) {
    for (const i of p.impegni) {
      voci.push({ id: `i-${impronta(`${p.id}|${i.titolo}`)}`, quando: p.quando, tipo: 'impegno', titolo: i.titolo, scadenza: i.scadenza, persona: p.nome, ...(p.email[0] ? { email: p.email[0] } : {}) });
    }
  }
  const file = path.join(config.cartellaDati, 'task.json');
  const dato = leggiJson(file, null);
  const quando = istante(dato?.aggiornato) ?? mtime(file) ?? new Date(0).toISOString();
  let task = [];
  try {
    task = apriDati(config.cartellaDati).leggiTask();
  } catch {
    task = [];
  }
  for (const t of task.slice(0, 1000)) {
    const titolo = riga(t?.titolo, 200);
    if (!titolo || typeof t.id !== 'string') continue;
    voci.push({
      id: `t-${impronta(t.id)}`,
      quando,
      tipo: 'task',
      titolo,
      ...(riga(t.codice, 40) ? { codice: riga(t.codice, 40) } : {}),
      ...(riga(t.tipoEtichetta, 40) ? { genere: riga(t.tipoEtichetta, 40) } : {}),
      ...(riga(t.stato, 40) ? { stato: riga(t.stato, 40) } : {}),
      ...(typeof t.scadenza === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(t.scadenza) ? { scadenza: t.scadenza } : {}),
      ...(riga(t.persona, 120) ? { persona: riga(t.persona, 120) } : {}),
      ...(riga(t.statoFonte, 60) ? { statoNelTaskManager: riga(t.statoFonte, 60) } : {}),
    });
  }
  return voci;
}

// ----- lo stato -----------------------------------------------------------------------------------------------

/**
 * Lo stato dell'assistente, in numeri: niente configurazione, percorsi, chiavi o permessi.
 * @param {object} config
 * @param {{ porta: object, cassetta?: { inAttesa: number, tenute: number } | null }} cosa
 */
export function stato(config, { porta, cassetta = null }) {
  const mia = memoriaPerLaPagina(config.cartellaDati, {});
  const sbk = config.sbk?.tipo === 'comando' ? leggiMemoria(config) : null;
  return {
    assistente: riga(config.nome, 80) ?? 'Assistente',
    modalita: config.modo === 'vero' ? 'i dati veri della persona' : 'dati di esempio',
    porta: {
      accesa: porta.acceso === true,
      collegaFonti: porta.fonti === true,
    },
    sbk: config.sbk?.tipo === 'comando'
      ? { acceso: true, persone: sbk?.totale ?? 0, aggiornata: istante(sbk?.aggiornata), haDati: Boolean(sbk?.persone?.length) }
      : { acceso: false },
    memoria: {
      persone: mia.personeTotali ?? 0,
      riunioni: mia.quante?.riunioni ?? 0,
      messaggi: mia.quante?.messaggi ?? 0,
    },
    ...(cassetta ? { cassetta } : {}),
    soloStessoComputer: 'La porta parla solo con i programmi di questo computer: lo scambio fra due computer non c\'è.',
  };
}
