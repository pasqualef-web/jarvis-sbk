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
import fs from 'node:fs';
import path from 'node:path';
import { ErroreJarvis } from '../errori.mjs';
import { aggiornaJson, leggiJson, scriviJson } from '../file.mjs';
import { idDa } from '../fonti.mjs';
import { leggiDimenticati, senzaDimenticati } from '../memoria.mjs';
import { personePerSbk, registroConArrivi } from '../arrivi/per-sbk.mjs';
import { eGiorno, giornoLocale, istanteValido } from '../ore.mjs';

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
    interazioni[`riunione:${impronta(r.id)}`] = { ts: inizio, kind: 'meeting', title: titolo, participants: [...new Set(chi)], owner_role: 'attendee', status: finita ? 'done' : 'open', canale: 'calendario', minuti };
  }

  for (const b of Array.isArray(bozze) ? bozze : []) {
    // solo i messaggi letti dalle fonti vere; le bozze di SBK stesso (riallacci, risposte) no
    if (!['slack', 'gmail'].includes(b?.fonte)) continue;
    const quando = istanteValido(b.ricevuto);
    const k = ricorda(persona(b.persona));
    const titolo = b.fonte === 'gmail' ? riga(b.oggettoRicevuto, 200) || 'Email' : riga(b.dove, 200) || 'Slack';
    if (!quando || !k || typeof b.chiave !== 'string') continue;
    interazioni[`messaggio:${impronta(b.chiave)}`] = { ts: quando, kind: 'message', title: titolo, participants: [k], owner_role: 'other', status: b.stato === 'pronta' ? 'open' : 'done', canale: b.fonte === 'gmail' ? 'email' : 'slack' };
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
 * I file per SBK, dal registro. I partecipanti scritti solo con il nome prendono l'email se la stessa persona è nota
 * anche con l'email. Funzione pura.
 *
 * Le email e le riunioni con almeno una persona nota per email vanno nei file delle sorgenti posta e calendario di
 * SBK (`posta`, `calendario`: li trasforma `prepara.py` nei file che scriverebbero i suoi passi), perché è da lì che
 * SBK calcola frequenza, reciprocità e conversazioni. Tutto il resto (Slack, i contatti delle schede, le persone senza
 * email) passa dalla porta per le sorgenti nuove (`contatti`, `interazioni`): niente passa da tutte e due, così niente
 * conta due volte. Un'interazione di una versione di prima, senza il canale: le riunioni vanno al calendario, i
 * messaggi restano alla porta (non si sa se erano email o Slack) finché lo storico non li rilegge.
 * @returns {{ contatti: object[], interazioni: object[], posta: object[], calendario: object[] }}
 */
export function righePerSbk(registro) {
  const persone = registro.persone ?? {};
  const perNome = {};
  for (const p of Object.values(persone)) if (p.email && p.nome) perNome[p.nome.toLowerCase()] = p.email;
  const risolvi = (k) => (k.startsWith('nome:') && perNome[k.slice(5)] ? perNome[k.slice(5)] : k);
  const comeSbk = (k) => (k.startsWith('nome:') ? persone[k]?.nome || k.slice(5) : k);
  const conEmail = (k) => !k.startsWith('nome:') && k.includes('@');

  const visti = {};
  const conta = (chi, ts) => {
    for (const k of chi) {
      const v = visti[k] ?? { prima: ts, ultima: ts, quante: 0 };
      visti[k] = { prima: ts < v.prima ? ts : v.prima, ultima: ts > v.ultima ? ts : v.ultima, quante: v.quante + 1 };
    }
  };
  const interazioni = [];
  const posta = [];
  const calendario = [];
  const allaPorta = (i, chi) => {
    conta(chi, i.ts);
    interazioni.push({ ts: i.ts, kind: i.kind, title: i.title, participants: chi.map(comeSbk), owner_role: i.owner_role, status: i.status });
  };
  const ordinate = Object.entries(registro.interazioni ?? {}).sort((a, b) => (a[1].ts < b[1].ts ? -1 : a[1].ts > b[1].ts ? 1 : 0));
  // i contatti scritti nelle schede del cervello ripetono spesso una riunione o un'email già passata: stesso giorno e
  // stesso titolo, e non vanno anche alla porta (conterebbero due volte)
  const giaNelleSorgenti = new Set();
  const doppione = (i) => `${String(i.ts).slice(0, 10)}|${String(i.title ?? '').toLowerCase()}`;
  const daSchede = [];
  for (const [k, i] of ordinate) {
    if (k.startsWith('scheda:')) {
      daSchede.push(i);
      continue;
    }
    const chi = [...new Set(i.participants.map(risolvi))];
    const canale = i.canale ?? (k.startsWith('riunione:') ? 'calendario' : null);
    if (canale === 'email' && i.kind === 'message') {
      // inviata: i destinatari con l'email; ricevuta: SOLO chi l'ha mandata (il primo), e solo se ha l'email
      const inviata = i.owner_role === 'author';
      const per = inviata ? chi.filter(conEmail) : conEmail(chi[0]) ? [chi[0]] : [];
      if (per.length) {
        posta.push({ ts: i.ts, verso: inviata ? 'inviato' : 'ricevuto', persone: per, oggetto: i.title, thread: i.thread ?? '' });
        giaNelleSorgenti.add(doppione(i));
        // chi c'era ma non va nella posta (noto solo per nome, o in copia a una ricevuta) resta alla porta, lui solo
        const altri = chi.filter((x) => !per.includes(x));
        if (altri.length) allaPorta(i, altri);
        continue;
      }
    } else if (canale === 'calendario' && i.kind === 'meeting' && chi.some(conEmail)) {
      calendario.push({ ts: i.ts, minuti: Number.isInteger(i.minuti) && i.minuti > 0 ? i.minuti : 30, titolo: i.title, persone: chi.filter(conEmail) });
      giaNelleSorgenti.add(doppione(i));
      const soloNome = chi.filter((x) => !conEmail(x));
      if (soloNome.length) allaPorta(i, soloNome);
      continue;
    }
    allaPorta(i, chi);
  }
  for (const i of daSchede) {
    if (!giaNelleSorgenti.has(doppione(i))) allaPorta(i, [...new Set(i.participants.map(risolvi))]);
  }
  interazioni.sort((a, b) => (a.ts < b.ts ? -1 : a.ts > b.ts ? 1 : 0));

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
  return { contatti, interazioni, posta, calendario };
}

// ----- lo storico: le settimane passate, lette dal cervello apposta per SBK --------------------------------------

const MASSIMI_STORICO = { riunioni: 1000, messaggi: 3000, persone: 2000, partecipanti: 50 };

/**
 * Controlla campo per campo lo storico che il cervello ha letto per SBK (`jarvis.mjs fonte storico`) e lo porta
 * nella forma del registro. Si tengono SOLO questi campi: delle riunioni id, titolo, inizio, durata, partecipanti;
 * dei messaggi id, fonte, quando, verso (ricevuto o inviato), le persone, il titolo (oggetto dell'email o nome del
 * canale) e, per la posta, l'id del thread; delle persone nome, email, azienda, ruolo. Qualunque altro campo (un testo, un estratto, un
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
    interazioni[`riunione:${impronta(id)}`] = { ts: inizio, kind: 'meeting', title: titolo, participants: chi, owner_role: 'attendee', status: finita ? 'done' : 'open', canale: 'calendario', minuti };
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
    // il thread della posta, se il cervello l'ha letto: serve a SBK per contare le conversazioni distinte
    const thread = fonte === 'gmail' && typeof m.thread === 'string' && /^[A-Za-z0-9_.:@<>=+-]{1,200}$/.test(m.thread.trim()) ? m.thread.trim() : '';
    // stessa chiave dei messaggi letti per il pannello (fonte|id)
    interazioni[`messaggio:${impronta(`${fonte}|${id}`)}`] = {
      ts, kind: 'message', title: titolo, participants: chi, owner_role: m.verso === 'inviato' ? 'author' : 'other', status: 'done',
      canale: fonte === 'gmail' ? 'email' : 'slack', ...(thread ? { thread } : {}),
    };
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

/**
 * Il registro in numeri: quante riunioni, quanti messaggi, quanti altri contatti (dalle schede), di quante persone, e
 * il primo e l'ultimo giorno. Funzione pura: solo numeri e date, nessun nome.
 */
export function riassuntoRegistro(registro) {
  const conti = { riunioni: { n: 0, dal: null, al: null }, messaggi: { n: 0, dal: null, al: null }, altre: 0, persone: 0 };
  for (const [k, i] of Object.entries(registro?.interazioni ?? {})) {
    const ts = istanteValido(i?.ts);
    if (!ts) continue;
    // per chiave, come le scrive `ricava` e `normalizzaStorico`: i contatti delle schede sono «altri», anche se
    // erano riunioni (spesso ripetono una riunione del calendario)
    const dove = k.startsWith('riunione:') ? conti.riunioni : k.startsWith('messaggio:') ? conti.messaggi : null;
    if (!dove) {
      conti.altre += 1;
      continue;
    }
    dove.n += 1;
    const giorno = giornoLocale(new Date(ts));
    if (!dove.dal || giorno < dove.dal) dove.dal = giorno;
    if (!dove.al || giorno > dove.al) dove.al = giorno;
  }
  // le persone come le conta SBK: chi è scritto solo per nome e anche con l'email è una
  conti.persone = righePerSbk({ interazioni: {}, persone: registro?.persone ?? {} }).contatti.length;
  return conti;
}

const riassuntiTenuti = new Map();

/**
 * Il riassunto del registro (`riassuntoRegistro`), riletto dal disco solo quando il file cambia: il pannello lo chiede
 * a ogni aggiornamento della pagina, e lo storico a 12 settimane fa un registro di migliaia di voci.
 */
export function riassuntoDalDisco(config) {
  const file = path.join(cartellaIngresso(config), 'registro.json');
  let stato;
  try {
    stato = fs.statSync(file);
  } catch {
    return riassuntoRegistro(null);
  }
  const impronta = `${stato.mtimeMs}:${stato.size}`;
  const tenuto = riassuntiTenuti.get(file);
  if (tenuto?.impronta === impronta) return tenuto.valore;
  const valore = riassuntoRegistro(leggiRegistro(config));
  riassuntiTenuti.set(file, { impronta, valore });
  return valore;
}

/**
 * Riscrive dal registro i file che SBK legge (contatti, interazioni, posta, calendario). La usa anche «La tua memoria»
 * dopo un «Dimentica» (lib/memoria.mjs): quello che è stato tolto dal registro esce subito anche da qui.
 * @returns {{ contatti: object[], interazioni: object[], posta: object[], calendario: object[] }}
 */
export function scriviFilePerSbk(cartella, registro, adesso = new Date()) {
  // le persone tenute dalla cassetta degli arrivi (il tuo SBK, il tuo Jarvis, i tuoi md): una fonte in più, che non
  // sovrascrive mai quello che l'assistente ha imparato dalle sue (lib/arrivi/per-sbk.mjs)
  const cartellaDati = path.dirname(cartella);
  const righe = righePerSbk(registroConArrivi(registro, personePerSbk(cartellaDati), leggiDimenticati(cartellaDati).persone));
  const quando = adesso.toISOString();
  scriviJson(path.join(cartella, 'contatti.json'), { aggiornato: quando, righe: righe.contatti });
  scriviJson(path.join(cartella, 'interazioni.json'), { aggiornato: quando, righe: righe.interazioni });
  scriviJson(path.join(cartella, 'posta.json'), { aggiornato: quando, righe: righe.posta });
  scriviJson(path.join(cartella, 'calendario.json'), { aggiornato: quando, righe: righe.calendario });
  return righe;
}

/**
 * Mette nel registro quello che c'è in `ora` e riscrive i due file per SBK. Le persone e gli argomenti che la persona
 * ha tolto dalla sua memoria (lib/memoria.mjs) non entrano più.
 */
function scriviNelRegistro(cartella, primaDiFiltrare, adesso) {
  const ora = senzaDimenticati(primaDiFiltrare, leggiDimenticati(path.dirname(cartella)));
  let nuove = 0;
  const registro = aggiornaJson(path.join(cartella, 'registro.json'), { interazioni: {}, persone: {} }, (prima) => {
    const interazioni = prima?.interazioni && typeof prima.interazioni === 'object' ? { ...prima.interazioni } : {};
    const persone = prima?.persone && typeof prima.persone === 'object' ? { ...prima.persone } : {};
    for (const [k, i] of Object.entries(ora.interazioni)) {
      if (!interazioni[k]) nuove += 1;
      // lo stesso messaggio letto per il pannello non porta il thread: quello dello storico resta
      interazioni[k] = !i.thread && interazioni[k]?.thread ? { ...i, thread: interazioni[k].thread } : i;
    }
    for (const [k, p] of Object.entries(ora.persone)) {
      const vecchia = persone[k] ?? {};
      persone[k] = { nome: p.nome || vecchia.nome || '', email: p.email || vecchia.email || '', azienda: p.azienda || vecchia.azienda || '', ruolo: p.ruolo || vecchia.ruolo || '' };
    }
    // tenute le più recenti; le persone che restano senza interazioni e senza scheda restano comunque note
    const tenute = Object.entries(interazioni).sort((a, b) => (a[1].ts < b[1].ts ? 1 : -1)).slice(0, MASSIMO_REGISTRO);
    return { aggiornato: adesso.toISOString(), interazioni: Object.fromEntries(tenute), persone };
  });
  const { contatti, interazioni, posta, calendario } = scriviFilePerSbk(cartella, registro, adesso);
  // `interazioni`: quante ce ne sono nel registro; poi dove vanno: posta e calendario di SBK, e le altre alla porta
  return {
    nuove, interazioni: Object.keys(registro.interazioni).length, contatti: contatti.length,
    posta: posta.length, calendario: calendario.length, altre: interazioni.length, cartella,
  };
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

// ----- la storia di una persona, dal registro (per la sua scheda nel pannello) ---------------------------------------

const SETTIMANE = 18;
const ETICHETTE_TIPO = { meeting: 'riunione', message: 'messaggio' };

/** Il registro com'è adesso, in sola lettura. Vuoto se non c'è ancora. */
export function leggiRegistro(config) {
  const dato = leggiJson(path.join(cartellaIngresso(config), 'registro.json'), null);
  return {
    interazioni: dato?.interazioni && typeof dato.interazioni === 'object' ? dato.interazioni : {},
    persone: dato?.persone && typeof dato.persone === 'object' ? dato.persone : {},
  };
}

/**
 * La storia di una persona da quello che Jarvis ha dato a SBK: gli ultimi contatti (quando, riunione o messaggio, su
 * cosa) e quanti contatti in ognuna delle ultime 18 settimane. È quello che SBK sa di lei dai dati di Jarvis, letto
 * senza lanciarlo. Funzione pura. `null` se nel registro non c'è niente di suo.
 * @returns {{ contatti: object[], settimane: number[] } | null}
 */
export function storiaDaRegistro(registro, { nome, email }, adesso = new Date(), { massimoContatti = 8 } = {}) {
  const posta = typeof email === 'string' ? email.toLowerCase() : '';
  const chiamata = typeof nome === 'string' ? nome.trim().toLowerCase() : '';
  // Le chiavi con cui la persona compare nel registro: la sua email, e il suo nome dove nel registro c'è solo il nome
  // (come fa `righePerSbk` quando dà i due file a SBK). Un omonimo con un'altra email è un'altra persona.
  const sue = new Set();
  if (posta) sue.add(posta);
  if (chiamata) sue.add(`nome:${chiamata}`);
  for (const [k, p] of Object.entries(registro?.persone ?? {})) {
    const stessoNome = chiamata && typeof p?.nome === 'string' && p.nome.toLowerCase() === chiamata;
    if ((posta && p?.email === posta) || (stessoNome && (!posta || !p?.email))) sue.add(k);
  }
  if (sue.size === 0) return null;

  const ora = adesso.getTime();
  const settimane = Array(SETTIMANE).fill(0);
  // la stessa riunione può stare nel registro due volte (dal calendario e da una scheda preparata dal cervello):
  // stesso giorno e stesso titolo contano una volta sola
  const viste = new Set();
  const sueInterazioni = Object.values(registro?.interazioni ?? {})
    .filter((i) => i && Array.isArray(i.participants) && i.participants.some((k) => sue.has(k)) && istanteValido(i.ts) && new Date(i.ts).getTime() <= ora)
    .sort((a, b) => (a.ts < b.ts ? 1 : a.ts > b.ts ? -1 : 0))
    .filter((i) => {
      const chiaveDoppione = `${giornoLocale(new Date(i.ts))}|${riga(i.title, 200).toLowerCase()}`;
      if (viste.has(chiaveDoppione)) return false;
      viste.add(chiaveDoppione);
      return true;
    });
  if (sueInterazioni.length === 0) return null;
  for (const i of sueInterazioni) {
    const fa = Math.floor((ora - new Date(i.ts).getTime()) / (7 * 86400000));
    if (fa < SETTIMANE) settimane[SETTIMANE - 1 - fa] += 1;
  }
  const contatti = sueInterazioni.slice(0, massimoContatti).map((i) => ({
    // il giorno nell'ora di questo computer, come il resto del pannello
    quando: giornoLocale(new Date(i.ts)),
    fonte: ETICHETTE_TIPO[i.kind] ?? 'altro',
    titolo: riga(i.title, 200) || '(senza titolo)',
  }));
  return { contatti, settimane };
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
