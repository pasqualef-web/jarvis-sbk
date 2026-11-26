// Analisi del testo che scrivono i comandi di SBK. Ogni funzione prende il testo e restituisce una forma di
// Jarvis (vedi docs/CONTRATTO.md). I formati stanno in docs/CONTRATTO-SBK.md, con «certo» o «dedotto».
//
// Regole: quello che arriva è un DATO scritto da un altro programma. Si legge con tolleranza (righe in più si
// ignorano, un campo che manca resta vuoto), ogni testo ha una lunghezza massima, e se il formato non si
// riconosce l'errore dice quale comando e cosa mancava.

import { ErroreSbk } from '../errori.mjs';
import { eGiorno, istanteValido } from '../ore.mjs';

const ANSI = /\x1b\[[0-9;?]*[A-Za-z]/g;
// eslint-disable-next-line no-control-regex
const CONTROLLO = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g;

/** Toglie colori del terminale, caratteri di controllo e fine riga di Windows. */
export function pulisci(testo) {
  return String(testo ?? '').replace(/\r\n?/g, '\n').replace(ANSI, '').replace(CONTROLLO, '');
}

/** Un testo di una riga, senza spazi doppi, con una lunghezza massima. */
function riga(valore, massimo = 300) {
  const t = String(valore ?? '').replace(/\s+/g, ' ').trim();
  return t.length > massimo ? `${t.slice(0, massimo - 1)}…` : t;
}

/** Un testo di più righe con una lunghezza massima. */
function blocco(valore, massimo = 8000) {
  const t = String(valore ?? '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  return t.length > massimo ? `${t.slice(0, massimo - 1)}…` : t;
}

function numero(valore) {
  const n = Number(String(valore).replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

function formato(comando, cosa, testo) {
  const inizio = pulisci(testo).trim().split('\n').slice(0, 3).join(' / ').slice(0, 160);
  return new ErroreSbk(
    `SBK ha risposto a «${comando}» in un formato che non riconosco: ${cosa}.`,
    'formato',
    inizio,
  );
}

function senzaVirgolette(testo) {
  return testo.replace(/^["“”'«]\s*/, '').replace(/\s*["“”'»]$/, '');
}

const EMAIL = /^[^\s<>@,;]+@[^\s<>@,;]+\.[^\s<>@,;]+$/;

// ---------------------------------------------------------------------------------------------------------
// sbk lookup
// ---------------------------------------------------------------------------------------------------------

/**
 * La scheda di una persona.
 * @returns {{ id: string|null, nome: string, azienda: string|null, email: string|null, punteggio: number|null,
 *   ultimoContatto: string|null, conteggi: {etichetta: string, numero: number, unita: string}[], alias: string[] }}
 */
export function analizzaScheda(testo) {
  const righe = pulisci(testo).split('\n');
  const bordi = [];
  righe.forEach((r, i) => {
    if (/^\s*={8,}\s*$/.test(r)) bordi.push(i);
  });
  if (bordi.length < 2) throw formato('lookup', 'mancano le due righe di «=» attorno alla persona', testo);

  const scheda = { id: null, nome: '', azienda: null, email: null, punteggio: null, ultimoContatto: null, conteggi: [], alias: [] };

  for (const grezza of righe.slice(bordi[0] + 1, bordi[1])) {
    const r = grezza.trim();
    if (!r) continue;
    const punti = r.match(/^Score:\s*([\d.,]+)(?:\s*\|\s*ID:\s*(\S+))?/i);
    if (punti) {
      scheda.punteggio = numero(punti[1]);
      if (punti[2]) scheda.id = riga(punti[2], 80);
      continue;
    }
    const soloId = r.match(/^ID:\s*(\S+)/i);
    if (soloId) {
      scheda.id = riga(soloId[1], 80);
      continue;
    }
    if (EMAIL.test(r) && !scheda.email) scheda.email = riga(r, 200);
    else if (!scheda.nome) scheda.nome = riga(r, 120);
    else if (!scheda.azienda) scheda.azienda = riga(r, 120);
  }
  if (!scheda.nome) throw formato('lookup', 'manca il nome della persona', testo);

  const dopo = righe.slice(bordi[1] + 1);
  for (let i = 0; i < dopo.length; i += 1) {
    const m = dopo[i].match(/^\s*([A-Za-z][A-Za-z0-9 .'/-]{0,40}?):\s*(.*)$/);
    if (!m) continue;
    const etichetta = m[1].trim();
    let valore = m[2].trim();

    if (/alias/i.test(etichetta)) {
      // l'elenco continua sulle righe dopo, rientrate, finché c'è testo che non è una nuova etichetta
      while (i + 1 < dopo.length && dopo[i + 1].trim() && !/^\s*[A-Za-z][A-Za-z0-9 .'/-]{0,40}:\s/.test(dopo[i + 1])) {
        i += 1;
        valore += ` ${dopo[i].trim()}`;
      }
      for (const pezzo of valore.split(/[,\s]+/)) {
        if (EMAIL.test(pezzo) && !scheda.alias.includes(pezzo) && scheda.alias.length < 20) scheda.alias.push(riga(pezzo, 200));
      }
      continue;
    }
    if (/^last contact$/i.test(etichetta)) {
      const data = valore.match(/\d{4}-\d{2}-\d{2}/);
      if (data && eGiorno(data[0])) scheda.ultimoContatto = data[0];
      continue;
    }
    const conto = valore.match(/^(\d{1,9})\b\s*(.*)$/);
    if (conto && scheda.conteggi.length < 12) {
      scheda.conteggi.push({ etichetta: riga(etichetta, 40), numero: Number(conto[1]), unita: riga(conto[2], 30) });
    }
  }
  return scheda;
}

// ---------------------------------------------------------------------------------------------------------
// sbk search
// ---------------------------------------------------------------------------------------------------------

function analizzaFonte(testo) {
  const pezzi = testo.split(/\s+·\s+/).map((p) => p.trim()).filter(Boolean);
  if (pezzi.length === 0) return null;
  const data = pezzi[1] && /^\d{4}-\d{2}-\d{2}$/.test(pezzi[1]) && eGiorno(pezzi[1]) ? pezzi[1] : null;
  const resto = pezzi.slice(data ? 2 : 1).join(' · ');
  // il titolo è fra virgolette; quello che viene dopo (l'estratto dei risultati grezzi) non ne fa parte
  const traVirgolette = resto.match(/^["“]([^"”]*)["”]/);
  return {
    tipo: riga(pezzi[0], 40),
    data,
    titolo: riga(traVirgolette ? traVirgolette[1] : senzaVirgolette(resto), 200),
  };
}

/**
 * La risposta a una domanda.
 * @returns {{ risposta: string, fonti: {tipo: string, data: string|null, titolo: string}[], vuota: boolean }}
 */
export function analizzaRisposta(testo) {
  const righe = pulisci(testo).split('\n');
  const iRisposta = righe.findIndex((r) => /^##\s*Answer\s*$/i.test(r.trim()));
  const iFonti = righe.findIndex((r) => /^\s*Sources:/i.test(r));

  const fonti = [];
  if (iFonti >= 0) {
    const prima = righe[iFonti].replace(/^\s*Sources:\s*/i, '');
    const elenco = [prima];
    for (let i = iFonti + 1; i < righe.length && righe[i].trim(); i += 1) elenco.push(righe[i]);
    for (const voce of elenco) {
      const fonte = voce.trim() ? analizzaFonte(voce.trim()) : null;
      if (fonte && fonti.length < 20) fonti.push(fonte);
    }
  }

  if (iRisposta < 0) {
    // `--no-synthesis`: niente risposta, solo risultati grezzi «tipo · data · "titolo" · estratto»
    const grezzi = righe.map((r) => r.trim()).filter((r) => /\s·\s/.test(r) && !/^Sources:/i.test(r));
    if (grezzi.length === 0 && fonti.length === 0) {
      if (/^\s*no results\.?\s*$/i.test(righe.join('\n'))) return { risposta: '', fonti: [], vuota: true };
      throw formato('search', 'manca «## Answer»', testo);
    }
    for (const voce of grezzi) {
      const fonte = analizzaFonte(voce);
      if (fonte && fonti.length < 20) fonti.push(fonte);
    }
    return { risposta: '', fonti, vuota: fonti.length === 0 };
  }

  let fine = righe.length;
  for (let i = iRisposta + 1; i < righe.length; i += 1) {
    if (/^\s*-{3,}\s*$/.test(righe[i]) || /^\s*Sources:/i.test(righe[i]) || /^##\s/.test(righe[i])) {
      fine = i;
      break;
    }
  }
  // le righe a capo del terminale si riuniscono; una riga vuota resta un paragrafo
  const paragrafi = righe
    .slice(iRisposta + 1, fine)
    .join('\n')
    .split(/\n\s*\n/)
    .map((p) => p.replace(/\s*\n\s*/g, ' ').trim())
    .filter(Boolean);
  let risposta = paragrafi.join('\n\n');
  risposta = risposta.replace(/(\s*\[[^[\]]{1,60},\s*\d{4}-\d{2}-\d{2}\])+\s*$/, '').trim();
  const vuota = !risposta || /^no results\.?$/i.test(risposta);
  return { risposta: vuota ? '' : blocco(risposta, 4000), fonti, vuota };
}

// ---------------------------------------------------------------------------------------------------------
// sbk brief
// ---------------------------------------------------------------------------------------------------------

const SEZIONI = [
  [/^urgent/i, 'urgente'],
  [/stories/i, 'storie'],
  [/^relationships?/i, 'relazioni'],
  [/^knowledge/i, 'conoscenza'],
];

function analizzaVoce(testo) {
  let corpo = testo.replace(/\s+/g, ' ').trim();
  let azione = null;
  const a = corpo.match(/\bAction:\s*(.+)$/i);
  if (a) {
    azione = riga(a[1], 300);
    corpo = corpo.slice(0, a.index).trim();
  }
  // il titolo arriva al primo punto, se è una frase corta e senza virgolette (così «"M. Rossi" …» resta intero)
  const t = corpo.match(/^([^."“”]{2,60})\.\s+(.+)$/);
  const voce = t ? { titolo: riga(t[1], 80), testo: riga(t[2], 600) } : { titolo: riga(corpo, 600), testo: '' };
  if (azione) voce.azione = azione;
  return voce;
}

/**
 * Il brief del giorno.
 * @returns {{ data: string|null, sintesi: string, sezioni: {chiave: string, titolo: string, voci: object[]}[] }}
 */
export function analizzaGiorno(testo) {
  const righe = pulisci(testo).split('\n');
  let data = null;
  const testata = righe.find((r) => /^#\s+\S/.test(r));
  const d = testata && testata.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (d) {
    const candidata = `${d[3]}-${d[2].padStart(2, '0')}-${d[1].padStart(2, '0')}`;
    if (eGiorno(candidata)) data = candidata;
  }

  const blocchi = [];
  let corrente = null;
  for (const r of righe) {
    const titolo = r.match(/^##\s+(.+?)\s*$/);
    if (titolo) {
      corrente = { titolo: titolo[1], righe: [] };
      blocchi.push(corrente);
    } else if (corrente) {
      corrente.righe.push(r);
    }
  }
  if (blocchi.length === 0) throw formato('brief', 'non trovo nessuna sezione «## …»', testo);

  let sintesi = '';
  const sezioni = [];
  for (const b of blocchi) {
    if (/^tl;?dr/i.test(b.titolo)) {
      sintesi = riga(b.righe.join(' '), 1200);
      continue;
    }
    const voci = [];
    let voce = null;
    for (const r of b.righe) {
      const inizio = r.match(/^\s*[-*•]\s+(.*)$/);
      if (inizio) {
        voce = [inizio[1]];
        voci.push(voce);
      } else if (r.trim() && voce) {
        voce.push(r.trim());
      } else if (r.trim() && !voce) {
        voce = [r.trim()];
        voci.push(voce);
      }
    }
    if (voci.length === 0) continue;
    const trovata = SEZIONI.find(([schema]) => schema.test(b.titolo));
    sezioni.push({
      chiave: trovata ? trovata[1] : 'altro',
      titolo: riga(b.titolo, 80),
      voci: voci.slice(0, 30).map((v) => analizzaVoce(v.join(' '))),
    });
  }
  if (!sintesi && sezioni.length === 0) throw formato('brief', 'le sezioni sono vuote', testo);
  return { data, sintesi, sezioni };
}

// ---------------------------------------------------------------------------------------------------------
// sbk decay
// ---------------------------------------------------------------------------------------------------------

function livello(stato) {
  if (/cold/i.test(stato)) return 'freddo';
  if (/steady|stable|ok\b/i.test(stato)) return 'stabile';
  return 'tiepido';
}

/**
 * Le relazioni che si raffreddano.
 * @returns {{ totale: number, righe: {nome: string, cerchia: string, rapporto: number, stato: string, livello: string}[],
 *   avvisi: {fatti: number, massimo: number}|null }}
 */
export function analizzaRaffreddamento(testo) {
  const pulito = pulisci(testo);
  const righe = pulito.split('\n');
  const esito = { totale: 0, righe: [], avvisi: null };
  const schema = /^\s*(.*?\S)\s+([A-Za-z][A-Za-z-]*)\s+(\d+(?:[.,]\d+)?)\s*[×x]\s+(?:(?:her|his|their|its|the)\s+)?usual gap\s+(.+?)\s*$/i;
  for (const r of righe) {
    const m = r.match(schema);
    if (m && esito.righe.length < 50) {
      const rapporto = numero(m[3]);
      if (rapporto === null) continue;
      esito.righe.push({ nome: riga(m[1], 120), cerchia: riga(m[2], 30), rapporto, stato: riga(m[4], 40), livello: livello(m[4]) });
      continue;
    }
    const avvisi = r.match(/alerts today:\s*(\d+)\s+of\s+(\d+)/i);
    if (avvisi) esito.avvisi = { fatti: Number(avvisi[1]), massimo: Number(avvisi[2]) };
  }
  const testata = pulito.match(/^\s*(\d+)\s+relationships?\s+needs?\s+attention/im);
  if (!testata && esito.righe.length === 0 && !/no relationships? needs? attention/i.test(pulito)) {
    throw formato('decay', 'non trovo né relazioni né «No relationships need attention»', testo);
  }
  esito.totale = testata ? Number(testata[1]) : esito.righe.length;
  return esito;
}

// ---------------------------------------------------------------------------------------------------------
// sbk draft
// ---------------------------------------------------------------------------------------------------------

/**
 * L'elenco delle email che aspettano una risposta (`sbk draft` senza argomenti).
 * @returns {{ totale: number, email: {nome: string, email: string|null, oggetto: string|null, ricevuta: string|null}[] }}
 */
export function analizzaElencoRisposte(testo) {
  const pulito = pulisci(testo);
  if (/no emails? needs? a reply/i.test(pulito)) return { totale: 0, email: [] };
  const righe = pulito.split('\n');
  const testata = righe.find((r) => /^\s*\d+\s+emails?\s+needs?\s+a\s+reply/i.test(r));
  if (!testata) throw formato('draft', 'manca la riga «N emails need a reply»', testo);
  const m = testata.match(/^\s*(\d+)\s+emails?\s+needs?\s+a\s+reply\s*(?:·\s*(.*))?$/i);
  const nomi = m[2] ? m[2].split(/\s+·\s+/).map((n) => riga(n, 120)).filter(Boolean) : [];

  const email = [];
  for (const r of righe) {
    const d = r.match(/^\s*\d+[.)]\s+(.+?)\s*<([^<>\s]+)>\s*(.*)$/);
    if (!d || !EMAIL.test(d[2]) || email.length >= 50) continue;
    const resto = d[3].split(/\s+·\s+/).map((p) => p.replace(/^·\s*/, '').trim()).filter(Boolean);
    const data = resto.find((p) => /^\d{4}-\d{2}-\d{2}$/.test(p) && eGiorno(p)) ?? null;
    const oggetto = resto.find((p) => p !== data) ?? null;
    email.push({
      nome: riga(d[1], 120),
      email: riga(d[2], 200),
      oggetto: oggetto ? riga(senzaVirgolette(oggetto), 200) : null,
      ricevuta: data,
    });
  }
  // la prima riga è certa, il dettaglio no: chi è nominato in testa ma non ha la sua riga entra lo stesso
  for (const nome of nomi) {
    if (!email.some((e) => e.nome.toLowerCase() === nome.toLowerCase()) && email.length < 50) {
      email.push({ nome, email: null, oggetto: null, ricevuta: null });
    }
  }
  return { totale: Number(m[1]), email };
}

/**
 * Una bozza (`sbk draft "<nome>"`).
 * @returns {{ a: string|null, oggetto: string|null, testo: string, fondataSu: number|null, nota: string|null }}
 */
export function analizzaBozza(testo) {
  const righe = pulisci(testo).split('\n');
  const bozza = { a: null, oggetto: null, testo: '', fondataSu: null, nota: null };

  let i = 0;
  while (i < righe.length && !righe[i].trim()) i += 1;
  for (; i < righe.length; i += 1) {
    const m = righe[i].match(/^\s*(To|Subject|From|Cc):\s*(.*)$/i);
    if (!m) break;
    const chiave = m[1].toLowerCase();
    if (chiave === 'to') {
      const indirizzo = m[2].replace(/^.*<([^<>]+)>.*$/, '$1').trim();
      bozza.a = EMAIL.test(indirizzo) ? riga(indirizzo, 200) : null;
    } else if (chiave === 'subject') {
      bozza.oggetto = riga(m[2], 200);
    }
  }

  const corpo = [];
  for (; i < righe.length; i += 1) {
    const r = righe[i];
    const fondata = r.match(/^\s*grounded in\s+(\d+)\s+messages?/i);
    if (fondata) {
      bozza.fondataSu = Number(fondata[1]);
      continue;
    }
    if (/^\s*Draft\s*·/i.test(r)) {
      bozza.nota = riga(r, 120);
      continue;
    }
    corpo.push(r);
  }
  bozza.testo = blocco(corpo.join('\n'), 8000);
  if (!bozza.testo) throw formato('draft', 'la bozza è vuota', testo);
  return bozza;
}

// ---------------------------------------------------------------------------------------------------------
// sbk tasks: il riassunto a terminale e il file del giorno
// ---------------------------------------------------------------------------------------------------------

/** Il percorso scritto nella riga `Written to …`, se c'è. */
export function analizzaRiassuntoTask(testo) {
  const m = pulisci(testo).match(/^\s*Written to\s+(.+?)\s*$/im);
  return m ? m[1] : null;
}

const TIPI = new Set(['meeting_prep', 'email_reply', 'slack_thread', 'action_item', 'reconnect', 'entity_review', 'milestone']);

function giornoDa(valore) {
  if (typeof valore !== 'string') return null;
  const g = valore.slice(0, 10);
  return eGiorno(g) ? g : null;
}

/**
 * Il file `daily-tasks-<data>.json` in una forma sicura. I task senza `id` o senza `title` si scartano.
 * @returns {{ data: string|null, task: object[], scartati: number }}
 */
export function normalizzaTask(json) {
  const elenco = json && typeof json === 'object' && Array.isArray(json.tasks) ? json.tasks : null;
  if (!elenco) {
    throw new ErroreSbk('Il file dei task di SBK non ha l\'elenco «tasks».', 'formato');
  }
  const task = [];
  let scartati = 0;
  for (const t of elenco.slice(0, 100)) {
    if (!t || typeof t !== 'object' || typeof t.id !== 'string' || !/^[A-Za-z0-9_.:-]{1,80}$/.test(t.id) || typeof t.title !== 'string' || !t.title.trim()) {
      scartati += 1;
      continue;
    }
    const pronto = {
      id: t.id,
      titolo: riga(t.title, 200),
      tipo: TIPI.has(t.kind) ? t.kind : 'altro',
      quadrante: typeof t.quadrant === 'string' && /^Q[1-4]$/.test(t.quadrant) ? t.quadrant : null,
      punteggio: typeof t.score === 'number' && t.score >= 0 && t.score <= 100 ? Math.round(t.score) : null,
      scadenza: giornoDa(t.due),
      persona: typeof t.person === 'string' && t.person.trim() ? riga(t.person, 120) : null,
      perche: typeof t.why === 'string' && t.why.trim() ? riga(t.why, 400) : null,
      fatto: t.done === true,
      riunione: null,
      email: null,
    };
    const r = t.meeting;
    if (r && typeof r === 'object' && istanteValido(r.start)) {
      pronto.riunione = {
        id: typeof r.id === 'string' && /^[A-Za-z0-9_.:-]{1,80}$/.test(r.id) ? r.id : t.id,
        titolo: riga(r.title || t.title, 200),
        inizio: istanteValido(r.start),
        minuti: Number.isInteger(r.minutes) && r.minutes > 0 && r.minutes <= 1440 ? r.minutes : 30,
        argomento: typeof r.topic === 'string' && r.topic.trim() ? riga(r.topic, 200) : null,
        partecipanti: (Array.isArray(r.attendees) ? r.attendees : [])
          .filter((p) => p && typeof p === 'object' && typeof p.name === 'string' && p.name.trim())
          .slice(0, 20)
          .map((p) => ({ nome: riga(p.name, 120), email: typeof p.email === 'string' && EMAIL.test(p.email) ? riga(p.email, 200) : null })),
      };
    }
    const e = t.email;
    if (e && typeof e === 'object') {
      pronto.email = {
        da: typeof e.from === 'string' ? riga(e.from, 200) : null,
        oggetto: typeof e.subject === 'string' ? riga(e.subject, 200) : null,
        ricevuta: giornoDa(e.received),
        thread: typeof e.thread_id === 'string' ? riga(e.thread_id, 80) : null,
      };
    }
    task.push(pronto);
  }
  return { data: giornoDa(json.date), task, scartati };
}

// ---------------------------------------------------------------------------------------------------------
// Il profilo di una persona (l3/profiles/<id>.json)
// ---------------------------------------------------------------------------------------------------------

/** La storia di una persona in una forma sicura, oppure `null` se il file non ha niente di utile. */
export function normalizzaProfilo(json) {
  if (!json || typeof json !== 'object') return null;
  const lista = (v) => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : []);
  const ruoli = lista(json.facts)
    .filter((f) => f.kind === 'role' && typeof f.value === 'string' && f.value.trim())
    .slice(0, 20)
    .map((f) => ({
      valore: riga(f.value, 120),
      azienda: typeof f.company === 'string' && f.company.trim() ? riga(f.company, 120) : null,
      fonte: typeof f.source === 'string' ? riga(f.source, 60) : null,
      affidabilita: typeof f.confidence === 'number' && f.confidence >= 0 && f.confidence <= 1 ? f.confidence : null,
      da: giornoDa(f.valid_from),
      a: giornoDa(f.valid_to),
      sostituitoDa: typeof f.superseded_by === 'string' && f.superseded_by.trim() ? riga(f.superseded_by, 120) : null,
    }));
  const promesse = lista(json.commitments)
    .filter((c) => typeof c.text === 'string' && c.text.trim())
    .slice(0, 20)
    .map((c) => ({
      testo: riga(c.text, 300),
      di: typeof c.by === 'string' ? riga(c.by, 120) : null,
      scadenza: giornoDa(c.due),
      fonte: typeof c.source === 'string' ? riga(c.source, 60) : null,
      citazione: typeof c.quote === 'string' && c.quote.trim() ? riga(c.quote, 300) : null,
      aperta: c.open !== false,
    }));
  const contatti = lista(json.timeline)
    .filter((c) => giornoDa(c.when) && typeof c.title === 'string')
    .slice(0, 30)
    .map((c) => ({ quando: giornoDa(c.when), fonte: typeof c.source === 'string' ? riga(c.source, 60) : '', titolo: riga(c.title, 200) }));
  const settimane = (Array.isArray(json.weekly_contacts) ? json.weekly_contacts : [])
    .filter((n) => typeof n === 'number' && n >= 0 && n < 100000)
    .slice(-26)
    .map((n) => Math.round(n));
  const cerchia = typeof json.circle === 'string' && json.circle.trim() ? riga(json.circle, 30) : null;
  if (!cerchia && ruoli.length + promesse.length + contatti.length + settimane.length === 0) return null;
  return { cerchia, ruoli, promesse, contatti, settimane };
}
