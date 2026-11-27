// SBK nelle riunioni di «Oggi»: per ogni partecipante quello che SBK sa già (se lo conosci, attraverso chi ci arrivi,
// se è nuovo per te; cerchia, ultimo contatto, azienda) e chi fra loro si conosce già. Senza il cervello e senza
// spendere niente: si mettono insieme la memoria (lib/sbk/memoria.mjs), la conoscenza (lib/sbk/conoscenza.mjs) e la rete
// (lib/sbk/rete.mjs), che il pannello legge già dai file di SBK.
//
// Il proprietario non è un partecipante: lo si riconosce dalle email e dai nomi di sbk.config.json e dalle email dei
// suoi nodi nella rete. Il risultato si tiene finché memoria, conoscenza, rete e partecipanti non cambiano:
// /api/tutto si chiede ogni pochi secondi.

import { conoscenzaDi, leggiConoscenza, notaValore } from './conoscenza.mjs';
import { leggiMemoria, voceDellaMemoria } from './memoria.mjs';
import { chiSonoIo, comeNellaRete, comeSiSentono, leggiRete, legamiFra } from './rete.mjs';

const MASSIMO_PARTECIPANTI = 30;
const MASSIMO_TENUTE = 500;

const minuscolo = (x) => (typeof x === 'string' ? x.trim().toLowerCase() : '');

/** L'ultimo contatto fra i canali della conoscenza (email, riunioni, …). */
function ultimoFra(canali) {
  const giorni = (Array.isArray(canali) ? canali : []).map((c) => c?.ultimo).filter((g) => typeof g === 'string').sort();
  return giorni.at(-1) ?? null;
}

/** La voce della memoria: per email; per nome solo se il nome è di una persona sola (due omonimi: nessuna). */
export function voceSicura(memoria, { nome, email }) {
  if (!memoria?.persone?.length) return null;
  if (email) {
    const perEmail = voceDellaMemoria(memoria, { nome: null, email });
    if (perEmail) return perEmail;
  }
  const n = minuscolo(nome);
  if (!n) return null;
  const stessoNome = memoria.persone.filter((p) => minuscolo(p.nome) === n && (!email || !p.email));
  return stessoNome.length === 1 ? stessoNome[0] : null;
}

/**
 * Hai avuto contatti diretti con lei, secondo SBK: la memoria ha canali o un ultimo contatto (il riassunto di SBK conta
 * le interazioni con te), oppure la conoscenza ha un canale con un ultimo contatto (dalla tua posta e dal tuo calendario).
 */
function contattoDiretto(voce, sua) {
  const daMemoria = Boolean(voce) && (Boolean(voce.ultimoContatto) || (Array.isArray(voce.canali) && voce.canali.some((c) => c?.numero > 0)));
  const daConoscenza = Array.isArray(sua?.canali) && sua.canali.some((c) => typeof c?.ultimo === 'string');
  return daMemoria || daConoscenza;
}

/**
 * Quello che SBK sa di chi c'è in una riunione. Funzione pura. `null` se non ci sono partecipanti oltre al proprietario.
 * `come`: «diretta» (un legame nella rete o contatti diretti), «tramite» (una strada nella rete, `tramite` è il primo),
 * «nota» (SBK ne sa qualcosa, ma niente contatti diretti né strade), «nuova» (SBK non ne sa niente).
 * @param {{ partecipanti?: { nome?: string, email?: string|null }[] }} riunione
 * @param {{ memoria?: object|null, conoscenza?: object|null, rete?: object|null, proprie?: string[], nomiMiei?: string[] }} sbk
 * @returns {null | { persone: object[], fraLoro: object[], conti: { diretta, tramite, nota, nuova } }}
 */
export function sbkDellaRiunione(riunione, sbk = {}) {
  const { persone, rete } = analizza(riunione, sbk);
  if (!persone.length) return null;
  const conti = { diretta: 0, tramite: 0, nota: 0, nuova: 0 };
  for (const p of persone) conti[p.come] += 1;
  return { persone, fraLoro: legamiFra(rete, persone).slice(0, 5), conti };
}

/** Le righe di `sbkDellaRiunione`, e per ognuna il profilo della conoscenza da cui vengono (`profili`, nello stesso ordine). */
function analizza(riunione, { memoria = null, conoscenza = null, rete = null, proprie = [], nomiMiei = [] } = {}) {
  const mie = new Set([...(Array.isArray(proprie) ? proprie : []), ...(Array.isArray(rete?.emailProprie) ? rete.emailProprie : [])].map(minuscolo).filter(Boolean));
  const mieiNomi = new Set((Array.isArray(nomiMiei) ? nomiMiei : []).map(minuscolo).filter(Boolean));
  const viste = new Set();
  const persone = [];
  const profili = [];
  for (const p of Array.isArray(riunione?.partecipanti) ? riunione.partecipanti.slice(0, MASSIMO_PARTECIPANTI) : []) {
    const email = minuscolo(p?.email).includes('@') ? minuscolo(p.email) : null;
    const nome = typeof p?.nome === 'string' && p.nome.trim() ? p.nome.trim() : null;
    if (!email && !nome) continue;
    if ((email && mie.has(email)) || (nome && mieiNomi.has(nome.toLowerCase()))) continue;
    const sua = conoscenzaDi(conoscenza, { nome, email });
    // le altre email che SBK sa di lei (un secondo indirizzo) servono a ritrovarla in memoria e nella rete
    const tutte = [email, ...(Array.isArray(sua?.email) ? sua.email : [])].map(minuscolo).filter((e, i, a) => e && a.indexOf(e) === i);
    let voce = null;
    let posto = null;
    for (const e of tutte.length ? tutte : [null]) {
      voce ??= voceSicura(memoria, { nome, email: e });
      posto ??= comeNellaRete(rete, { nome, email: e });
    }
    const daRete = posto ? rete.persone.get(posto.id)?.email ?? null : null;
    const emailFinale = email ?? voce?.email ?? sua?.email?.[0] ?? daRete ?? null;
    // ritrovata per nome, era una tua email: sei tu
    if ([emailFinale, ...tutte].some((e) => e && mie.has(minuscolo(e)))) continue;
    // la stessa persona scritta due volte (con e senza email): una riga sola
    const chiave = emailFinale ? minuscolo(emailFinale) : `nome:${nome.toLowerCase()}`;
    if (viste.has(chiave)) continue;
    viste.add(chiave);
    const come = posto?.diretta || contattoDiretto(voce, sua) ? 'diretta' : posto?.tramite ? 'tramite' : voce || sua || posto ? 'nota' : 'nuova';
    persone.push({
      nome: voce?.nome ?? sua?.nome ?? nome ?? email,
      email: emailFinale,
      come,
      tramite: come === 'tramite' ? posto.tramite : null,
      cerchia: voce?.cerchia ?? null,
      ultimoContatto: voce?.ultimoContatto ?? ultimoFra(sua?.canali),
      azienda: sua?.aziende?.[0]?.valore ?? null,
    });
    profili.push(sua);
  }
  return { persone, profili, rete };
}

const PAROLE = {
  diretta: 'la conosci',
  tramite: 'attraverso',
  nota: 'SBK la conosce, ma niente contatti con te',
  nuova: 'nuova per te, SBK non ne sa niente',
};
const CERCHIE = { inner: 'cerchia stretta', affinity: 'cerchia di affinità', sympathy: 'cerchia di simpatia', active: 'cerchia attiva' };
// il brief tiene al massimo 5 promesse per persona (lib/fonti.mjs): 3 da SBK, il resto lo lascia a quelle delle fonti
const MASSIMO_IMPEGNI = 3;
const conNota = (v) => (v ? v.valore + (notaValore(v) ? ` (${notaValore(v)})` : '') : null);

/**
 * Per il cervello, prima di un brief (`node jarvis.mjs riunione <id>`): chi c'è secondo SBK in righe di testo e la
 * bozza del brief, nella forma che `node jarvis.mjs brief` accetta, già compilata con quello che SBK sa (azienda, ruolo,
 * ultimo contatto, impegni aperti). Il cervello aggiunge note e punti aperti dalle fonti. Funzione pura.
 * `conSbk` è vero se SBK sa qualcosa di almeno una persona.
 * @returns {{ righe: string[], bozza: { conSbk: boolean, partecipanti: object[], punti: null } }}
 */
export function briefDaSbk(riunione, sbk = {}) {
  const s = sbkDellaRiunione(riunione, sbk);
  const { profili } = analizza(riunione, sbk);
  if (!s) return { righe: ['Chi c\'è, secondo SBK: nella riunione non c\'è nessuno oltre a te.'], bozza: { conSbk: false, partecipanti: [], punti: null } };
  const { diretta, tramite, nota, nuova } = s.conti;
  const conti = [
    diretta && `${diretta} la conosci`,
    tramite && `${tramite} attraverso altri`,
    nota && `${nota} solo SBK`,
    nuova && `${nuova} ${nuova === 1 ? 'nuova' : 'nuove'} per te`,
  ].filter(Boolean).join(', ');
  const righe = [`Chi c'è, secondo SBK: ${s.persone.length} ${s.persone.length === 1 ? 'persona' : 'persone'} (${conti}).`];
  const partecipanti = [];
  for (const [i, p] of s.persone.entries()) {
    const sua = profili[i];
    const ruolo = sua?.ruoli?.[0]?.valore ?? null;
    const impegni = (sua?.impegni ?? []).slice(0, MASSIMO_IMPEGNI).map((i) => `${i.titolo}${i.scadenza ? ` (entro il ${i.scadenza})` : ''}`);
    const come = p.come === 'tramite' ? `${PAROLE.tramite} ${p.tramite.nome}` : PAROLE[p.come];
    // azienda e ruolo con la loro nota («da Jarvis», «poco sicuro»), come in `persona`
    const dettagli = [come, CERCHIE[p.cerchia] ?? null, p.ultimoContatto ? `ultimo contatto ${p.ultimoContatto}` : null, conNota(sua?.aziende?.[0]) ?? p.azienda].filter(Boolean);
    righe.push(`- ${p.nome}${p.email ? ` <${p.email}>` : ''}: ${dettagli.join(' · ')}`);
    if (ruolo) righe.push(`  Ruolo: ${conNota(sua.ruoli[0])}`);
    for (const i of impegni) righe.push(`  Impegno aperto: ${i}`);
    partecipanti.push({ nome: p.nome, email: p.email, azienda: p.azienda, ruolo, ultimoContatto: p.ultimoContatto, promesse: impegni, note: null });
  }
  const fra = s.fraLoro.slice(0, 3).map((l) => `${l.a.nome} e ${l.b.nome} ${comeSiSentono(l.legame)}`);
  if (fra.length) righe.push(`Fra loro: ${fra.join('; ')}.`);
  return { righe, bozza: { conSbk: s.persone.some((p) => p.come !== 'nuova'), partecipanti, punti: null } };
}

let tenuta = { memoria: undefined, conoscenza: undefined, rete: undefined, io: undefined, perRiunione: new Map() };

/**
 * Le riunioni con il loro `sbk` (vedi sopra), per /api/tutto. Senza niente da SBK (memoria, conoscenza e rete vuote o
 * assenti) restano come sono. Una riunione che non si riesce a leggere resta senza `sbk`, le altre no.
 * @param {object[]} riunioni
 * @param {{ memoria: object|null, conoscenza: object|null, rete: object|null, proprie: string[], nomiMiei?: string[] }} sbk
 */
export function riunioniConSbk(riunioni, sbk) {
  // le letture vuote o assenti contano come «niente»: sono oggetti nuovi a ogni lettura, e la tenuta non terrebbe
  const memoria = sbk.memoria?.persone?.length ? sbk.memoria : null;
  const conoscenza = sbk.conoscenza?.profili?.length ? sbk.conoscenza : null;
  const rete = sbk.rete && !sbk.rete.assente && sbk.rete.persone ? sbk.rete : null;
  if (!memoria && !conoscenza && !rete) return riunioni;
  const proprie = Array.isArray(sbk.proprie) ? sbk.proprie : [];
  const nomiMiei = Array.isArray(sbk.nomiMiei) ? sbk.nomiMiei : [];
  const io = JSON.stringify([proprie, nomiMiei]);
  if (tenuta.memoria !== memoria || tenuta.conoscenza !== conoscenza || tenuta.rete !== rete || tenuta.io !== io || tenuta.perRiunione.size > MASSIMO_TENUTE) {
    tenuta = { memoria, conoscenza, rete, io, perRiunione: new Map() };
  }
  const dati = { memoria, conoscenza, rete, proprie, nomiMiei };
  return riunioni.map((r) => {
    if (!r || typeof r !== 'object') return r;
    let valore = null;
    try {
      const chi = Array.isArray(r.partecipanti) ? r.partecipanti.map((p) => [p?.nome ?? null, p?.email ?? null]) : [];
      const chiave = JSON.stringify([r.id ?? null, chi]);
      if (!tenuta.perRiunione.has(chiave)) tenuta.perRiunione.set(chiave, sbkDellaRiunione(r, dati));
      valore = tenuta.perRiunione.get(chiave);
    } catch {
      valore = null;
    }
    return valore ? { ...r, sbk: valore } : r;
  });
}

/**
 * Quello che serve a `briefDaSbk` e a `mattinoDaSbk`, dai file di SBK. `mancano`: cosa SBK non ha ancora preparato; `null` se le letture
 * non riescono. Senza SBK, solo chi sei (il nome della persona in configurazione).
 */
export function sbkPerRiunioni(config, adesso) {
  const tuo = config.persona && config.persona !== 'Tu' ? [config.persona] : [];
  if (config.sbk.tipo !== 'comando') return { sbkDati: { nomiMiei: tuo }, mancano: [] };
  try {
    const io = chiSonoIo(config);
    const sbkDati = { memoria: leggiMemoria(config), conoscenza: leggiConoscenza(config, adesso), rete: leggiRete(config), proprie: io.email, nomiMiei: [...io.nomi, ...tuo] };
    const mancano = [];
    if (!sbkDati.memoria?.persone?.length) mancano.push('la memoria');
    if (!sbkDati.conoscenza?.profili?.length) mancano.push('la conoscenza');
    if (!sbkDati.rete || sbkDati.rete.assente) mancano.push('la rete');
    return { sbkDati, mancano };
  } catch {
    return { sbkDati: { nomiMiei: tuo }, mancano: null };
  }
}
