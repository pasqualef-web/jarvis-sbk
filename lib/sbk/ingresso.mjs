// Quello che Jarvis dà a SBK: chi ha incontrato la persona, chi le ha scritto, e quando.
//
// SBK impara le persone dalla sua porta per le sorgenti nuove: due file, uno di contatti e uno di interazioni
// (docs/PLUGINS.md nella repo di SBK). Qui si costruiscono quei due file, in JSON, da quello che il cervello ha già
// letto in sola lettura e che Jarvis tiene nella sua cartella dati:
// - le riunioni (`riunioni.json`): quando, titolo, partecipanti;
// - i messaggi che aspettavano una risposta (`bozze.json`, solo quelli venuti da Slack o Gmail): quando, da chi,
//   il canale o l'oggetto;
// - le schede preparate dal cervello (`persone.json`, solo quelle provvisorie): azienda, ruolo, ultimi contatti.
//
// NON passa: il testo dei messaggi, gli estratti, le bozze di risposta, le note, i collegamenti, i task. Le schede
// che vengono da SBK stesso non tornano dentro SBK.
//
// In più, lo STORICO: le riunioni e i messaggi delle settimane passate, che il cervello legge apposta per SBK quando
// la persona glielo chiede (`jarvis.mjs storico`, poi `fonte storico`). Stessi limiti: chi, quando, su cosa.
//
// Le riunioni passate escono presto dai dati di Jarvis: per non perderle, ogni interazione vista finisce in un
// registro (`<cartella dati>/sbk-ingresso/registro.json`) che si accumula nel tempo. Da lì si rifanno ogni volta i
// due file `contatti.json` e `interazioni.json`, che il container di SBK legge (vedi lib/sbk/contenitore.mjs).
// Tutto resta nella cartella dati di Jarvis: qui non si scrive nella cartella di SBK.

import crypto from 'node:crypto';
import path from 'node:path';
import { ErroreJarvis } from '../errori.mjs';
import { aggiornaJson, scriviJson } from '../file.mjs';
import { idDa } from '../fonti.mjs';
import { eGiorno, istanteValido } from '../ore.mjs';

const EMAIL = /^[^\s<>@,;|]+@[^\s<>@,;|]+\.[^\s<>@,;|]+$/;
/** Le interazioni tenute nel registro: le più recenti. */
const MASSIMO_REGISTRO = 20000;

/** La cartella dove Jarvis scrive quello che dà a SBK. */
export function cartellaIngresso(config) {
  return path.join(config.cartellaDati, 'sbk-ingresso');
}

function riga(valore, massimo) {
  if (typeof valore !== 'string') return '';
  // eslint-disable-next-line no-control-regex
  const t = valore.replace(/[\x00-\x1f\x7f]/g, ' ').replace(/\s+/g, ' ').trim();
  return t.length > massimo ? t.slice(0, massimo) : t;
}

function email(valore) {
  const t = riga(valore, 200).toLowerCase();
  return EMAIL.test(t) ? t : '';
}

function impronta(testo) {
  return crypto.createHash('sha1').update(testo).digest('hex').slice(0, 16);
}

/** Un partecipante come lo vuole SBK: l'email se c'è, altrimenti il nome. */
function chiave(persona) {
  return persona.email || (persona.nome ? `nome:${persona.nome.toLowerCase()}` : '');
}

/** Che tipo di interazione è un contatto scritto in una scheda, dalla sua fonte. */
function tipoDaFonte(fonte) {
  if (/riunion|meeting|calend|call/i.test(fonte)) return 'meeting';
  if (/mail|posta|gmail|slack|chat|messag/i.test(fonte)) return 'message';
  return 'record';
}

/**
 * Le interazioni e le persone che si ricavano ADESSO dai dati di Jarvis. Funzione pura.
 * @param {{ riunioni: object[], bozze: object[], persone: object, adesso: Date }} cosa
 * @returns {{ interazioni: Record<string, object>, persone: Record<string, object> }}
 */
export function ricava({ riunioni = [], bozze = [], persone = {}, adesso = new Date() }) {
  const interazioni = {};
  const conosciute = {};
  const ricorda = (p, extra = {}) => {
    const k = chiave(p);
    if (!k) return null;
    const prima = conosciute[k] ?? { nome: '', email: '', azienda: '', ruolo: '' };
    conosciute[k] = {
      nome: p.nome || prima.nome,
      email: p.email || prima.email,
      azienda: extra.azienda || prima.azienda,
      ruolo: extra.ruolo || prima.ruolo,
    };
    return k;
  };
  const persona = (p) => ({ nome: riga(p?.nome, 120), email: email(p?.email) });

  for (const r of Array.isArray(riunioni) ? riunioni : []) {
    const inizio = istanteValido(r?.inizio);
    const titolo = riga(r?.titolo, 200);
    if (!inizio || !titolo || typeof r.id !== 'string') continue;
    const chi = (Array.isArray(r.partecipanti) ? r.partecipanti : []).slice(0, 50).map(persona).map((p) => ricorda(p)).filter(Boolean);
    if (chi.length === 0) continue;
    const minuti = Number.isInteger(r.minuti) && r.minuti > 0 ? r.minuti : 30;
    const finita = new Date(inizio).getTime() + minuti * 60000 < adesso.getTime();
    interazioni[`riunione:${impronta(r.id)}`] = { ts: inizio, kind: 'meeting', title: titolo, participants: [...new Set(chi)], owner_role: 'attendee', status: finita ? 'done' : 'open' };
  }

  for (const b of Array.isArray(bozze) ? bozze : []) {
    // solo i messaggi letti dalle fonti vere; le bozze di SBK stesso (riallacci, risposte) no
    if (!['slack', 'gmail'].includes(b?.fonte)) continue;
    const quando = istanteValido(b.ricevuto);
    const k = ricorda(persona(b.persona));
    const titolo = b.fonte === 'gmail' ? riga(b.oggettoRicevuto, 200) || 'Email' : riga(b.dove, 200) || 'Slack';
    if (!quando || !k || typeof b.chiave !== 'string') continue;
    interazioni[`messaggio:${impronta(b.chiave)}`] = { ts: quando, kind: 'message', title: titolo, participants: [k], owner_role: 'other', status: b.stato === 'pronta' ? 'open' : 'done' };
  }

  for (const p of Object.values(persone && typeof persone === 'object' ? persone : {})) {
    // solo le schede preparate dal cervello cercando nelle fonti: quelle venute da SBK sono già sue
    if (p?.provvisoria !== true) continue;
    const ruolo = riga(p.ruolo, 120) || riga(p.storia?.ruoli?.[0]?.valore, 120);
    const k = ricorda(persona(p), { azienda: riga(p.azienda, 120), ruolo });
    if (!k) continue;
    for (const c of (Array.isArray(p.storia?.contatti) ? p.storia.contatti : []).slice(0, 20)) {
      const titolo = riga(c?.titolo, 200);
      if (!c || !eGiorno(c.quando) || !titolo) continue;
      interazioni[`scheda:${impronta(`${k}|${c.quando}|${titolo}`)}`] = { ts: `${c.quando}T12:00:00.000Z`, kind: tipoDaFonte(riga(c.fonte, 40)), title: titolo, participants: [k], owner_role: 'other', status: 'done' };
    }
  }
  return { interazioni, persone: conosciute };
}

/**
 * I due file per SBK, dal registro. I partecipanti scritti solo con il nome prendono l'email se la stessa persona
 * è nota anche con l'email. Funzione pura.
 * @returns {{ contatti: object[], interazioni: object[] }}
 */
export function righePerSbk(registro) {
  const persone = registro.persone ?? {};
  const perNome = {};
  for (const p of Object.values(persone)) if (p.email && p.nome) perNome[p.nome.toLowerCase()] = p.email;
  const risolvi = (k) => (k.startsWith('nome:') && perNome[k.slice(5)] ? perNome[k.slice(5)] : k);
  const comeSbk = (k) => (k.startsWith('nome:') ? persone[k]?.nome || k.slice(5) : k);

  const visti = {};
  const interazioni = Object.values(registro.interazioni ?? {})
    .sort((a, b) => (a.ts < b.ts ? -1 : a.ts > b.ts ? 1 : 0))
    .map((i) => {
      const chi = [...new Set(i.participants.map(risolvi))];
      for (const k of chi) {
        const v = visti[k] ?? { prima: i.ts, ultima: i.ts, quante: 0 };
        visti[k] = { prima: i.ts < v.prima ? i.ts : v.prima, ultima: i.ts > v.ultima ? i.ts : v.ultima, quante: v.quante + 1 };
      }
      return { ...i, participants: chi.map(comeSbk) };
    });

  // la stessa persona può essere nota con l'email e solo con il nome: si mettono insieme i campi pieni
  const unite = new Map();
  for (const [k, p] of Object.entries(persone)) {
    const vera = risolvi(k);
    const prima = unite.get(vera) ?? {};
    unite.set(vera, Object.fromEntries(['nome', 'email', 'azienda', 'ruolo'].map((campo) => [campo, prima[campo] || p[campo] || ''])));
  }
  const contatti = [];
  for (const [vera, info] of unite) {
    const v = visti[vera] ?? null;
    contatti.push({
      name: info.nome || '',
      email: info.email || (vera.includes('@') ? vera : ''),
      company: info.azienda || '',
      title: info.ruolo || '',
      first_seen: v?.prima ?? '',
      last_seen: v?.ultima ?? '',
      interactions: v?.quante ?? 0,
    });
  }
  return { contatti, interazioni };
}

// ----- lo storico: le settimane passate, lette dal cervello apposta per SBK --------------------------------------

const MASSIMI_STORICO = { riunioni: 1000, messaggi: 3000, persone: 2000, partecipanti: 50 };

/**
 * Controlla campo per campo lo storico che il cervello ha letto per SBK (`jarvis.mjs fonte storico`) e lo porta
 * nella forma del registro. Si tengono SOLO questi campi: delle riunioni id, titolo, inizio, durata, partecipanti;
 * dei messaggi id, fonte, quando, verso (ricevuto o inviato), le persone e il titolo (oggetto dell'email o nome del
 * canale); delle persone nome, email, azienda, ruolo. Qualunque altro campo (un testo, un estratto, un
 * collegamento) si ignora: non arriva da nessuna parte. Funzione pura.
 * @returns {{ interazioni: Record<string, object>, persone: Record<string, object>, tenute: object, scartate: number }}
 */
export function normalizzaStorico(json, adesso = new Date()) {
  if (!json || typeof json !== 'object' || Array.isArray(json)) throw new ErroreJarvis('Lo storico deve essere un oggetto con «riunioni», «messaggi» e «persone».');
  const elenco = (nome) => {
    const v = json[nome];
    if (v === undefined || v === null) return [];
    if (!Array.isArray(v)) throw new ErroreJarvis(`Nello storico «${nome}» deve essere un elenco.`);
    return v.slice(0, MASSIMI_STORICO[nome]);
  };
  const riunioni = elenco('riunioni');
  const messaggi = elenco('messaggi');
  const schede = elenco('persone');
  const interazioni = {};
  const conosciute = {};
  let scartate = 0;
  const tenute = { riunioni: 0, messaggi: 0, persone: 0 };
  // niente prima di due anni fa, niente oltre un mese da adesso: date così sono sbagliate
  const minimo = adesso.getTime() - 2 * 365 * 86400000;
  const massimo = adesso.getTime() + 31 * 86400000;
  const quando = (valore) => {
    const t = istanteValido(valore);
    return t && new Date(t).getTime() >= minimo && new Date(t).getTime() <= massimo ? t : null;
  };
  const ricorda = (p, extra = {}) => {
    const persona = { nome: riga(p?.nome, 120), email: email(p?.email) };
    const k = chiave(persona);
    if (!k) return null;
    const prima = conosciute[k] ?? { nome: '', email: '', azienda: '', ruolo: '' };
    conosciute[k] = { nome: persona.nome || prima.nome, email: persona.email || prima.email, azienda: extra.azienda || prima.azienda, ruolo: extra.ruolo || prima.ruolo };
    return k;
  };
  const persone = (valore) => [...new Set((Array.isArray(valore) ? valore : []).slice(0, MASSIMI_STORICO.partecipanti).map((p) => (p && typeof p === 'object' ? ricorda(p) : null)).filter(Boolean))];

  for (const r of riunioni) {
    const id = r && typeof r === 'object' ? idDa('riu', r.id) : null;
    const inizio = r ? quando(r.inizio) : null;
    const titolo = r ? riga(r.titolo, 200) : '';
    const chi = r ? persone(r.partecipanti) : [];
    if (!id || !inizio || !titolo || chi.length === 0) {
      scartate += 1;
      continue;
    }
    const minuti = Number.isInteger(r.minuti) && r.minuti > 0 && r.minuti <= 1440 ? r.minuti : 30;
    const finita = new Date(inizio).getTime() + minuti * 60000 < adesso.getTime();
    // stessa chiave delle riunioni lette per il pannello: la stessa riunione non entra due volte
    interazioni[`riunione:${impronta(id)}`] = { ts: inizio, kind: 'meeting', title: titolo, participants: chi, owner_role: 'attendee', status: finita ? 'done' : 'open' };
    tenute.riunioni += 1;
  }
  for (const m of messaggi) {
    const fonte = m && ['gmail', 'slack'].includes(m.fonte) ? m.fonte : null;
    const id = fonte ? idDa('msg', m.id) : null;
    const ts = fonte ? quando(m.quando) : null;
    const chi = fonte ? persone(m.persone) : [];
    if (!id || !ts || chi.length === 0 || !['ricevuto', 'inviato'].includes(m.verso)) {
      scartate += 1;
      continue;
    }
    const titolo = riga(m.titolo, 200) || (fonte === 'gmail' ? 'Email' : 'Slack');
    // stessa chiave dei messaggi letti per il pannello (fonte|id)
    interazioni[`messaggio:${impronta(`${fonte}|${id}`)}`] = { ts, kind: 'message', title: titolo, participants: chi, owner_role: m.verso === 'inviato' ? 'author' : 'other', status: 'done' };
    tenute.messaggi += 1;
  }
  for (const p of schede) {
    if (!p || typeof p !== 'object' || !ricorda(p, { azienda: riga(p.azienda, 120), ruolo: riga(p.ruolo, 120) })) {
      scartate += 1;
      continue;
    }
    tenute.persone += 1;
  }
  return { interazioni, persone: conosciute, tenute, scartate };
}

/** Mette nel registro quello che c'è in `ora` e riscrive i due file per SBK. */
function scriviNelRegistro(cartella, ora, adesso) {
  let nuove = 0;
  const registro = aggiornaJson(path.join(cartella, 'registro.json'), { interazioni: {}, persone: {} }, (prima) => {
    const interazioni = prima?.interazioni && typeof prima.interazioni === 'object' ? { ...prima.interazioni } : {};
    const persone = prima?.persone && typeof prima.persone === 'object' ? { ...prima.persone } : {};
    for (const [k, i] of Object.entries(ora.interazioni)) {
      if (!interazioni[k]) nuove += 1;
      interazioni[k] = i;
    }
    for (const [k, p] of Object.entries(ora.persone)) {
      const vecchia = persone[k] ?? {};
      persone[k] = { nome: p.nome || vecchia.nome || '', email: p.email || vecchia.email || '', azienda: p.azienda || vecchia.azienda || '', ruolo: p.ruolo || vecchia.ruolo || '' };
    }
    // tenute le più recenti; le persone che restano senza interazioni e senza scheda restano comunque note
    const tenute = Object.entries(interazioni).sort((a, b) => (a[1].ts < b[1].ts ? 1 : -1)).slice(0, MASSIMO_REGISTRO);
    return { aggiornato: adesso.toISOString(), interazioni: Object.fromEntries(tenute), persone };
  });
  const { contatti, interazioni } = righePerSbk(registro);
  const quando = adesso.toISOString();
  scriviJson(path.join(cartella, 'contatti.json'), { aggiornato: quando, righe: contatti });
  scriviJson(path.join(cartella, 'interazioni.json'), { aggiornato: quando, righe: interazioni });
  return { nuove, interazioni: interazioni.length, contatti: contatti.length, cartella };
}

/**
 * Aggiorna il registro con quello che c'è adesso nei dati di Jarvis e riscrive i due file per SBK.
 * Scrive solo in `<cartella dati>/sbk-ingresso/`.
 * @param {{ config: object, dati: object, adesso?: Date }} cosa
 * @returns {{ nuove: number, interazioni: number, contatti: number, cartella: string }}
 */
export function aggiornaIngresso({ config, dati, adesso = new Date() }) {
  const ora = ricava({ riunioni: dati.leggiRiunioni(), bozze: dati.leggiBozze(), persone: dati.leggiPersone(), adesso });
  return scriviNelRegistro(cartellaIngresso(config), ora, adesso);
}

/**
 * Aggiunge al registro lo storico letto dal cervello e riscrive i due file per SBK. Si può chiamare più volte (una
 * per fonte): si somma, e quello che c'era già non si raddoppia. Scrive solo in `<cartella dati>/sbk-ingresso/`.
 * @returns {{ nuove: number, interazioni: number, contatti: number, cartella: string, tenute: object, scartate: number }}
 */
export function aggiungiStorico({ config, json, adesso = new Date() }) {
  const ora = normalizzaStorico(json, adesso);
  return { ...scriviNelRegistro(cartellaIngresso(config), ora, adesso), tenute: ora.tenute, scartate: ora.scartate };
}
