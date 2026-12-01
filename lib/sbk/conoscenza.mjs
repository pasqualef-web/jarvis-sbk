// La conoscenza di SBK, per la scheda di una persona nel pannello e per il cervello (`node jarvis.mjs persona`): i fatti
// che lo stadio «conoscenza» di SBK (tools/cross-source/xs-l2-knowledge-extract.py) ha estratto per ogni persona.
//
// Non si lancia niente: si leggono i profili JSON che SBK scrive nella sua cartella dati,
// `knowledge/entities/person/<id>.json` (forma: tools/cross-source/knowledge_schema.py, `profile_to_dict` e
// `fact_to_dict`), e gli impegni in `knowledge/entities/commitment/`. Si rilegge solo il file che SBK ha riscritto, e
// in memoria resta solo la vista di ogni profilo, non il profilo intero.
//
// Un fatto vale oggi con la regola di SBK (tools/knowledge_view.py, `fatto_valido_oggi`): non ritirato, non sostituito,
// non scaduto, non chiuso, già cominciato. Il suo ultimo controllo, sul testo che annuncia un'uscita, qui non si rifà.
//
// Si mostrano solo questi attributi, ognuno con il suo posto: nome, email, azienda, ruolo, le date di primo e ultimo
// contatto per canale e delle riunioni, gli impegni. Tutto il resto no (telefono, indirizzi dei profili, la classe
// interna di SBK, e quello che altre sorgenti di SBK possono scrivere: dati di contratto, bancari, personali).
//
// I conti per canale non si prendono dalla conoscenza: un valore nuovo diventa un fatto nuovo e quello vecchio resta
// valido (xs-l2-knowledge-extract.py, righe 3255-3332), quindi un conto non scende mai. I conti giusti sono quelli del
// riassunto di SBK, che la scheda mostra già (lib/sbk/memoria.mjs).
//
// Il legame con la persona è per email: i profili hanno un id loro, diverso da quello di `lookup`, e più profili con la
// stessa email (lo stesso indirizzo visto con due nomi) sono la stessa persona e si uniscono. Per nome solo se una delle
// due email manca e quel nome è di una persona sola.

import fs from 'node:fs';
import path from 'node:path';
import { giornoLocale } from '../ore.mjs';
import { pulisci } from './analisi.mjs';
import { leggiJsonDiSbk } from './vero.mjs';

export const CARTELLA_PROFILI = path.join('knowledge', 'entities', 'person');
const CARTELLA_IMPEGNI = path.join('knowledge', 'entities', 'commitment');
const FILE_ULTIMA = path.join('knowledge', 'meta', 'last-extraction.json');
const MASSIMO_PROFILI = 20000;
const MASSIMO_IMPEGNI = 20000;
const MASSIMO_FILE = 16 * 1024 * 1024;
const MASSIMO_EMAIL = 50;
const EMAIL = /^[^\s<>@,;]+@[^\s<>@,;]+\.[^\s<>@,;]+$/;

// I canali dei fatti `communication.<canale>_…`, con il nome che si legge nel pannello.
const CANALI = { email: 'Email', jarvis: 'Dall\'assistente', slack: 'Slack', whatsapp: 'WhatsApp', linkedin: 'LinkedIn' };
const DATA_CANALE = /^communication\.([a-z0-9_]+?)_(first_contact|last_contact)$/;
const DATA_RIUNIONI = /^meeting\.(first_meeting|last_meeting)$/;

function riga(valore, massimo) {
  if (typeof valore !== 'string') return null;
  const t = pulisci(valore).replace(/\s+/g, ' ').trim();
  if (!t || /^(nat|nan|none|null|<na>)$/i.test(t)) return null;
  return t.length > massimo ? `${t.slice(0, massimo - 1)}…` : t;
}

/** Il giorno `AAAA-MM-GG` all'inizio di un valore, come `_data` di SBK; `null` se non c'è. */
function giornoDi(valore) {
  if (typeof valore !== 'string') return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(valore);
  if (!m) return null;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.getUTCDate() === Number(m[3]) && d.getUTCMonth() === Number(m[2]) - 1 ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

/**
 * Vale oggi? Come `fatto_valido_oggi` di SBK per il presente (tools/knowledge_view.py). Funzione pura.
 * @param {object} fatto un fatto come lo scrive SBK
 * @param {string} oggi il giorno di oggi, `AAAA-MM-GG`
 */
export function fattoValido(fatto, oggi) {
  if (!fatto || typeof fatto !== 'object' || typeof fatto.attribute !== 'string') return false;
  const r = fatto.ritiro;
  if (r && typeof r === 'object' && r.motivo) {
    if (r.effetto === 'drop') return false;
    const quando = giornoDi(r.quando);
    if (!quando || quando <= oggi) return false;
  }
  if (fatto.superseded_by) {
    const quando = giornoDi(fatto.superseded_at);
    if (!quando || quando <= oggi) return false;
  }
  const scaduto = giornoDi(fatto.expired_at);
  if (scaduto && scaduto <= oggi) return false;
  const chiuso = giornoDi(fatto.valid_to);
  if (chiuso && chiuso <= oggi) return false;
  const dal = giornoDi(fatto.valid_from);
  if (dal && dal > oggi) return false;
  return true;
}

function quando(fatto) {
  return typeof fatto.created_at === 'string' ? fatto.created_at : '';
}

/**
 * I valori distinti di un attributo: prima i più sicuri, poi i più recenti. Per ognuno: quanto è sicuro e se viene
 * solo da Jarvis (la porta per le sorgenti nuove: cose che Jarvis stesso ha dato a SBK, non scoperte da lui).
 */
function distinti(fatti, massimo) {
  const ordinati = [...fatti].sort((a, b) => (Number(b.confidence) || 0) - (Number(a.confidence) || 0) || quando(b).localeCompare(quando(a)));
  const visti = new Map();
  for (const f of ordinati) {
    const v = riga(f.value, massimo);
    if (!v) continue;
    const daJarvis = f.source?.source_type === 'jarvis';
    const gia = visti.get(v.toLowerCase());
    if (gia) gia.daJarvis = gia.daJarvis && daJarvis;
    else visti.set(v.toLowerCase(), { valore: v, affidabilita: Number.isFinite(f.confidence) ? f.confidence : null, daJarvis });
  }
  return [...visti.values()];
}

/**
 * La vista di un profilo di SBK: chi è, primo e ultimo contatto per canale, riunioni, impegni. Funzione pura. `null` se
 * non è una persona.
 * @param {object} json il profilo come lo scrive SBK
 * @param {string} oggi `AAAA-MM-GG`
 * @param {Map<string, { stato: string|null, scadenza: string|null }>} [impegni] gli impegni di SBK per `record_id`
 */
export function vistaProfilo(json, oggi, impegni = new Map()) {
  if (!json || typeof json !== 'object' || json.entity_type !== 'person' || !Array.isArray(json.facts)) return null;
  const per = new Map();
  for (const f of json.facts) {
    if (!fattoValido(f, oggi)) continue;
    if (!per.has(f.attribute)) per.set(f.attribute, []);
    per.get(f.attribute).push(f);
  }
  const prendi = (attributo) => per.get(attributo) ?? [];

  const nomi = distinti(prendi('identity.name'), 120).map((x) => x.valore);
  const nome = riga(json.canonical_name, 120) ?? nomi[0] ?? null;
  if (!nome) return null;
  const email = distinti(prendi('contact.email'), 200).map((x) => x.valore.toLowerCase()).filter((e) => EMAIL.test(e));

  // primo e ultimo contatto per canale (`communication.<canale>_first_contact|_last_contact`) e delle riunioni
  const canali = new Map();
  for (const [attributo, fatti] of per) {
    const m = DATA_CANALE.exec(attributo);
    const r = DATA_RIUNIONI.exec(attributo);
    if (!m && !r) continue;
    const chiave = m ? m[1] : 'riunioni';
    if (!canali.has(chiave)) canali.set(chiave, { chiave, etichetta: chiave === 'riunioni' ? 'Riunioni' : CANALI[chiave] ?? chiave.charAt(0).toUpperCase() + chiave.slice(1).replace(/_/g, ' '), primo: null, ultimo: null });
    const c = canali.get(chiave);
    const giorni = fatti.map((f) => giornoDi(f.value)).filter(Boolean).sort();
    if (!giorni.length) continue;
    if ((m ? m[2] : r[1]).startsWith('first')) c.primo = c.primo && c.primo < giorni[0] ? c.primo : giorni[0];
    else c.ultimo = c.ultimo && c.ultimo > giorni.at(-1) ? c.ultimo : giorni.at(-1);
  }

  // gli impegni: il titolo sta nel fatto della persona, stato e scadenza nell'impegno di SBK con lo stesso record
  const elencoImpegni = [];
  for (const f of prendi('relationship.commitment')) {
    const titolo = riga(f.value, 200);
    const di = impegni.get(f.source?.record_id) ?? null;
    if (!titolo || elencoImpegni.some((x) => x.titolo === titolo)) continue;
    // SBK oggi scrive solo impegni aperti e non li chiude (xs-l2-knowledge-extract.py, riga 4108): se un giorno ne
    // scrive uno chiuso, non si mostra
    if (di?.stato && /^(done|closed|completed|chiuso|fatto)$/i.test(di.stato)) continue;
    elencoImpegni.push({ titolo, scadenza: di?.scadenza ?? null });
  }

  return {
    id: riga(json.entity_id, 120),
    aggiornato: typeof json.updated_at === 'string' ? json.updated_at : '',
    nome,
    altriNomi: nomi.filter((n) => n.toLowerCase() !== nome.toLowerCase()),
    email: email.slice(0, MASSIMO_EMAIL),
    aziende: distinti(prendi('employment.company'), 120),
    ruoli: distinti([...prendi('identity.headline'), ...prendi('employment.title'), ...prendi('employment.role')], 120),
    canali: ordinaCanali([...canali.values()].filter((c) => c.primo || c.ultimo)),
    impegni: elencoImpegni,
  };
}

/** I canali dal contatto più recente; le riunioni in fondo. */
function ordinaCanali(canali) {
  return canali.sort((a, b) => (a.chiave === 'riunioni') - (b.chiave === 'riunioni') || String(b.ultimo ?? '').localeCompare(String(a.ultimo ?? '')));
}

/** Più viste della stessa persona (la stessa email con due nomi) diventano una: il nome della più recente, il resto unito. */
export function unisciViste(viste) {
  if (viste.length === 1) return viste[0];
  const ordinate = [...viste].sort((a, b) => b.aggiornato.localeCompare(a.aggiornato));
  const [prima] = ordinate;
  const unisciValori = (chi) => {
    const tutti = new Map();
    for (const v of ordinate) {
      for (const x of v[chi]) {
        const gia = tutti.get(x.valore.toLowerCase());
        if (!gia) tutti.set(x.valore.toLowerCase(), { ...x });
        else {
          gia.affidabilita = Math.max(gia.affidabilita ?? 0, x.affidabilita ?? 0);
          gia.daJarvis = gia.daJarvis && x.daJarvis;
        }
      }
    }
    return [...tutti.values()].sort((a, b) => (b.affidabilita ?? 0) - (a.affidabilita ?? 0));
  };
  const canali = new Map();
  for (const v of ordinate) {
    for (const c of v.canali) {
      const gia = canali.get(c.chiave);
      if (!gia) canali.set(c.chiave, { ...c });
      else {
        if (c.primo && (!gia.primo || c.primo < gia.primo)) gia.primo = c.primo;
        if (c.ultimo && (!gia.ultimo || c.ultimo > gia.ultimo)) gia.ultimo = c.ultimo;
      }
    }
  }
  const nomi = [...new Set(ordinate.flatMap((v) => [v.nome, ...v.altriNomi]))];
  const impegni = [];
  for (const v of ordinate) for (const i of v.impegni) if (!impegni.some((x) => x.titolo === i.titolo)) impegni.push(i);
  return {
    id: prima.id,
    aggiornato: prima.aggiornato,
    nome: prima.nome,
    altriNomi: nomi.filter((n) => n.toLowerCase() !== prima.nome.toLowerCase()),
    email: [...new Set(ordinate.flatMap((v) => v.email))].slice(0, MASSIMO_EMAIL),
    aziende: unisciValori('aziende'),
    ruoli: unisciValori('ruoli'),
    canali: ordinaCanali([...canali.values()]),
    impegni,
  };
}

/** Le viste che condividono un'email (anche a catena) diventano una persona sola. Funzione pura. */
export function personeDaViste(viste) {
  const padre = viste.map((_, i) => i);
  const radice = (i) => (padre[i] === i ? i : (padre[i] = radice(padre[i])));
  const diEmail = new Map();
  viste.forEach((v, i) => {
    for (const e of v.email) {
      if (diEmail.has(e)) padre[radice(i)] = radice(diEmail.get(e));
      else diEmail.set(e, i);
    }
  });
  const gruppi = new Map();
  viste.forEach((v, i) => {
    const r = radice(i);
    if (!gruppi.has(r)) gruppi.set(r, []);
    gruppi.get(r).push(v);
  });
  return [...gruppi.values()].map(unisciViste);
}

/** Gli impegni di SBK per `record_id`: lo stato e la scadenza più recenti, dai fatti validi oggi. */
export function impegniDaProfili(profili, oggi) {
  const impegni = new Map();
  const piuRecente = (fatti) => [...fatti].sort((a, b) => quando(b).localeCompare(quando(a)))[0];
  for (const json of profili) {
    if (!json || typeof json !== 'object' || !Array.isArray(json.facts)) continue;
    const validi = json.facts.filter((f) => fattoValido(f, oggi));
    const record = validi.map((f) => f.source?.record_id).find((r) => typeof r === 'string' && r);
    if (!record) continue;
    const stato = piuRecente(validi.filter((f) => f.attribute === 'commitment.status'));
    const scadenza = piuRecente(validi.filter((f) => f.attribute === 'commitment.due_date' && giornoDi(f.value)));
    impegni.set(record, { stato: riga(stato?.value, 40), scadenza: giornoDi(scadenza?.value) });
  }
  return impegni;
}

/** Tutta la conoscenza delle persone, dalla vista dei profili. Funzione pura. */
export function conoscenzaDaProfili(profili, impegni, oggi, aggiornata = null) {
  const viste = [];
  let scartati = 0;
  for (const json of profili) {
    const vista = vistaProfilo(json, oggi, impegni);
    if (vista) viste.push(vista);
    else scartati += 1;
  }
  return { aggiornata, profili: personeDaViste(viste), scartati };
}

function impronta(file) {
  try {
    const s = fs.statSync(file);
    return `${s.mtimeMs}:${s.size}`;
  } catch {
    return '-';
  }
}

function nomiJson(cartella, massimo) {
  try {
    return fs.readdirSync(cartella).filter((n) => n.endsWith('.json')).sort().slice(0, massimo);
  } catch {
    return [];
  }
}

/**
 * Legge una cartella di profili, uno per uno, riusando quello che c'è in `prima` per i file non cambiati.
 * `ricava(json)` dice cosa tenere di un profilo (solo quello resta in memoria). Un file che in quel momento non si
 * legge (occupato) non si ricorda: si riprova la volta dopo (`passeggero`).
 */
function leggiUnoPerUno(cartella, massimo, prima, sale, ricava) {
  const file = new Map();
  let scartati = 0;
  let passeggero = false;
  for (const nome of nomiJson(cartella, massimo)) {
    const percorso = path.join(cartella, nome);
    let stato;
    try {
      stato = fs.statSync(percorso);
    } catch {
      passeggero = true;
      continue;
    }
    const chiave = `${sale}|${stato.mtimeMs}|${stato.size}`;
    const vecchio = prima?.get(nome);
    if (vecchio?.chiave === chiave) {
      file.set(nome, vecchio);
      if (vecchio.valore === null) scartati += 1;
      continue;
    }
    let valore = null;
    if (stato.isFile() && stato.size <= MASSIMO_FILE) {
      let testo;
      try {
        testo = fs.readFileSync(percorso, 'utf8');
      } catch {
        passeggero = true;
        continue;
      }
      try {
        valore = ricava(leggiJsonDiSbk(testo, nome));
      } catch {
        valore = null;
      }
    }
    if (valore === null) scartati += 1;
    file.set(nome, { chiave, valore });
  }
  return { file, scartati, passeggero };
}

/** Di un impegno si tiene solo quello che serve (stato, scadenza e il loro record), non il profilo intero. */
function soloStatoEScadenza(json) {
  if (!json || typeof json !== 'object' || !Array.isArray(json.facts)) return null;
  return {
    facts: json.facts
      .filter((f) => f && (f.attribute === 'commitment.status' || f.attribute === 'commitment.due_date'))
      .map((f) => ({ ...f, source: { record_id: f.source?.record_id } })),
  };
}

const tenute = new Map(); // cartella dati di SBK → { chiave, valore, persone, impegni }

/**
 * La conoscenza di SBK per il pannello, dalla sua cartella dati. Si rilegge quando SBK la riscrive (o cambia il giorno:
 * un fatto può scadere), e solo i file cambiati. `null` se il pannello non ha SBK; senza la cartella della conoscenza,
 * `assente: true`.
 * @returns {null | { aggiornata: string|null, profili: object[], scartati: number, assente?: true }}
 */
export function leggiConoscenza(config, adesso = new Date()) {
  if (config.sbk.tipo !== 'comando' || !config.sbk.cartellaDati) return null;
  const base = config.sbk.cartellaDati;
  const cartella = path.join(base, CARTELLA_PROFILI);
  if (!fs.existsSync(cartella)) return { aggiornata: null, profili: [], scartati: 0, assente: true };
  const oggi = giornoLocale(adesso);
  const cartellaImpegni = path.join(base, CARTELLA_IMPEGNI);
  const chiave = [oggi, impronta(path.join(base, FILE_ULTIMA)), impronta(cartella), impronta(cartellaImpegni)].join('|');
  const tenuta = tenute.get(base);
  if (tenuta?.chiave === chiave) return tenuta.valore;

  // gli impegni prima: le viste delle persone ne prendono stato e scadenza
  const lettiImpegni = leggiUnoPerUno(cartellaImpegni, MASSIMO_IMPEGNI, tenuta?.impegni, '', soloStatoEScadenza);
  const impegni = impegniDaProfili([...lettiImpegni.file.values()].map((x) => x.valore).filter(Boolean), oggi);
  // le viste delle persone dipendono dal giorno e dagli impegni: se cambiano, si rifanno tutte
  const sale = `${oggi}|${[...impegni].map(([r, i]) => `${r}=${i.stato}/${i.scadenza}`).join(',')}`;
  const lettePersone = leggiUnoPerUno(cartella, MASSIMO_PROFILI, tenuta?.persone, sale, (json) => vistaProfilo(json, oggi, impegni));

  let aggiornata = null;
  for (const f of [path.join(base, FILE_ULTIMA), cartella]) {
    try {
      aggiornata = fs.statSync(f).mtime.toISOString();
      break;
    } catch {
      // si prova con il prossimo
    }
  }
  const viste = [...lettePersone.file.values()].map((x) => x.valore).filter(Boolean);
  const valore = { aggiornata, profili: personeDaViste(viste), scartati: lettePersone.scartati };
  // con un file che non si è letto la conoscenza resta da rileggere: la volta dopo si riprova (gli altri si riusano)
  const completa = !lettePersone.passeggero && !lettiImpegni.passeggero;
  tenute.set(base, { chiave: completa ? chiave : null, valore, persone: lettePersone.file, impegni: lettiImpegni.file });
  return valore;
}

/**
 * Quello che SBK sa di una persona: per email; per nome solo se una delle due email manca e il nome è di una persona
 * sola. `null` se non la conosce. Funzione pura.
 * @param {{ aggiornata: string|null, profili: object[] }|null} conoscenza
 * @param {{ nome?: string, email?: string|null }} persona
 */
export function conoscenzaDi(conoscenza, { nome, email }) {
  if (!conoscenza?.profili?.length) return null;
  const e = typeof email === 'string' ? email.toLowerCase().trim() : '';
  const n = typeof nome === 'string' ? nome.toLowerCase().trim() : '';
  let trovato = e ? conoscenza.profili.find((p) => p.email.includes(e)) : null;
  if (!trovato && n) {
    const stessoNome = conoscenza.profili.filter((p) => [p.nome, ...p.altriNomi].some((x) => x.toLowerCase() === n) && (!e || p.email.length === 0));
    if (stessoNome.length === 1) [trovato] = stessoNome;
  }
  if (!trovato) return null;
  const { aggiornato: _interno, ...vista } = trovato;
  return {
    ...vista,
    altriNomi: vista.altriNomi.slice(0, 5),
    email: vista.email.slice(0, 5),
    aziende: vista.aziende.slice(0, 3),
    ruoli: vista.ruoli.slice(0, 3),
    impegni: vista.impegni.slice(0, 10),
    aggiornata: conoscenza.aggiornata,
  };
}

/** Una nota per un valore: viene solo da Jarvis, oppure SBK lo tiene poco sicuro. */
export function notaValore(v) {
  if (v?.daJarvis) return 'da Jarvis';
  if (Number.isFinite(v?.affidabilita) && v.affidabilita < 0.5) return 'poco sicuro';
  return '';
}

/** Le righe di testo per il cervello (`node jarvis.mjs persona`): quello che SBK sa, senza commenti. */
export function righeConoscenza(k) {
  if (!k) return [];
  const conNota = (v) => v.valore + (notaValore(v) ? ` (${notaValore(v)})` : '');
  const righe = [`Conoscenza di SBK${k.aggiornata ? ` (aggiornata il ${k.aggiornata.slice(0, 10)})` : ''}:`];
  if (k.aziende.length) righe.push(`Azienda: ${k.aziende.map(conNota).join(', ')}`);
  if (k.ruoli.length) righe.push(`Ruolo: ${k.ruoli.map(conNota).join(', ')}`);
  if (k.email.length) righe.push(`Email: ${k.email.join(', ')}`);
  if (k.altriNomi.length) righe.push(`Anche come: ${k.altriNomi.join(', ')}`);
  if (k.canali.length) righe.push('Primo e ultimo contatto per canale:');
  for (const c of k.canali) {
    const periodo = c.primo && c.ultimo && c.primo !== c.ultimo ? `dal ${c.primo} al ${c.ultimo}` : c.ultimo ? `l'ultima volta il ${c.ultimo}` : `la prima volta il ${c.primo}`;
    righe.push(`- ${c.etichetta}: ${periodo}`);
  }
  for (const i of k.impegni) righe.push(`Impegno: ${i.titolo}${i.scadenza ? ` (entro il ${i.scadenza})` : ''}`);
  return righe;
}
