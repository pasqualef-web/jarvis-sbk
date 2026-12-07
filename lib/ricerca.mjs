// La ricerca nella conoscenza: risposte da quello che l'assistente ha davvero, con la fonte, non tirate a indovinare.
//
// Cerca in tutto quello che sta già sul computer della persona, nella cartella dati:
// - quello che ha portato e tenuto (lib/arrivi/): documenti, regole, ricordi, fatti e persone;
// - le schede delle persone preparate dal cervello (`persone.json`);
// - i task, con scopo, metodo e punto (`task.json`);
// - la chat con l'assistente (`chat.jsonl`): quello che vi siete detti, le decisioni prese lì.
//
// Come cerca: divide i testi in pezzi (i documenti per titoli e paragrafi), li confronta con la domanda parola per
// parola con BM25 (la formula dei motori di ricerca classici), conta di più le parole del titolo e i pezzi che hanno
// tutte le parole della domanda, e tiene al massimo due pezzi per ogni fonte. Le parole si confrontano senza accenti,
// senza le parole vuote (il, di, the, of…) e con una radice semplice («fatture» trova «fattura», «pricing» trova
// «price»). Niente modelli, niente rete, niente dipendenze: la ricerca per significato (con un modello che legge i
// testi) è un passo dopo.
//
// Non tiene un indice su disco: lo rifà a ogni domanda da quello che c'è adesso. Così quello che la persona toglie
// («Dimentica», «Togli» in I tuoi documenti) sparisce anche dalla ricerca, subito, e non c'è un'altra copia dei testi.
//
// Quello che trova è scritto da altri: è un DATO, e arriva al cervello dentro una cornice (lib/arrivi/cassetta.mjs).

import fs from 'node:fs';
import path from 'node:path';
import { NON_DANNO_PERMESSI, cornice, senzaCornici, tenutiPerLaRicerca } from './arrivi/cassetta.mjs';

export const FONTI = ['documento', 'regola', 'ricordo', 'fatto', 'persona', 'task', 'chat'];
const NOMI_FONTI = {
  documento: 'documento', regola: 'regola', ricordo: 'ricordo', fatto: 'fatto', persona: 'persona', task: 'task', chat: 'chat',
};

const PEZZO_MASSIMO = 900;
const PEZZO_MINIMO = 200;
const ANTEPRIMA = 320;
const MASSIMO_PAROLE_DOMANDA = 24;
const PER_FONTE = 2;
const MESSAGGI_CHAT = 2000;
const K1 = 1.2;
const B = 0.75;
const PESO_TITOLO = 2;

// le parole che non dicono niente, in italiano e in inglese
const VUOTE = new Set(`
il lo la i gli le un uno una di a da in con su per tra fra e ed o od ma se che chi cui non ne ci vi si mi ti
del dello della dei degli delle al allo alla ai agli alle dal dallo dalla dai dagli dalle nel nello nella nei
negli nelle col coi sul sullo sulla sui sugli sulle è e' sono era erano sia siamo siete ho hai ha abbiamo avete
hanno c cosa come dove quando quale quali quanto quanti perche perché questo questa questi queste quello quella
quelli quelle anche ancora piu più gia già poi solo tutto tutti tutte molto poco mio mia miei mie tuo tua suo sua
nostro nostra loro me te lui lei noi voi essere avere fare fatto stato detto ci sai sa sapere dimmi dammi
the a an of to in on at for with by from as is are was were be been being it its this that these those and or
but not no do does did have has had what which who whom where when why how about into over than then there
their they them we you your our i me my he she his her will would can could should may might must just also
`.trim().split(/\s+/));

/** Minuscolo, senza accenti, solo lettere e numeri. */
function normale(testo) {
  return String(testo ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

/**
 * La radice semplice di una parola: «fatture» e «fattura» → «fattur», «pricing» e «prices» → «pric». Le parole
 * corte (fino a 4 lettere) e i numeri restano come sono.
 */
export function radice(parola) {
  let p = parola;
  if (p.length <= 4 || /\d/.test(p)) return p;
  if (p.length > 6) p = p.replace(/(?:ing|ed)$/, '');
  if (p.length > 4) p = p.replace(/s$/, '');
  if (p.length > 4) p = p.replace(/[aeiou]+$/, '');
  return p;
}

/** Le parole che contano di un testo, già ridotte alla radice. */
export function parole(testo) {
  const fuori = [];
  for (const p of normale(testo).match(/[\p{L}\p{N}]+/gu) ?? []) {
    if (p.length < 2 && !/\d/.test(p)) continue;
    if (VUOTE.has(p)) continue;
    fuori.push(radice(p));
  }
  return fuori;
}

const breve = (valore, massimo) => {
  const t = String(valore ?? '').replace(/\s+/g, ' ').trim();
  return t.length > massimo ? `${t.slice(0, massimo - 1).trimEnd()}…` : t;
};

/**
 * Divide un testo lungo in pezzi: prima per titoli (# del markdown), poi per paragrafi, ognuno al massimo
 * PEZZO_MASSIMO caratteri. Ogni pezzo sa sotto che titolo sta.
 */
export function pezzi(testo) {
  const righe = String(testo ?? '').replace(/\r\n?/g, '\n').split('\n');
  const sezioni = [];
  let sezione = { titolo: '', righe: [] };
  for (const r of righe) {
    const m = r.match(/^#{1,6}\s+(.+?)\s*#*\s*$/);
    if (m) {
      if (sezione.righe.join('').trim()) sezioni.push(sezione);
      sezione = { titolo: m[1].trim(), righe: [] };
    } else sezione.righe.push(r);
  }
  if (sezione.righe.join('').trim()) sezioni.push(sezione);

  const fuori = [];
  for (const s of sezioni) {
    const paragrafi = s.righe.join('\n').split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
    let corrente = '';
    const chiudi = () => {
      if (corrente.trim()) fuori.push({ sezione: s.titolo, testo: corrente.trim() });
      corrente = '';
    };
    for (const p of paragrafi) {
      if (corrente && corrente.length + p.length + 2 > PEZZO_MASSIMO && corrente.length >= PEZZO_MINIMO) chiudi();
      if (p.length > PEZZO_MASSIMO) {
        chiudi();
        for (let i = 0; i < p.length; i += PEZZO_MASSIMO) fuori.push({ sezione: s.titolo, testo: p.slice(i, i + PEZZO_MASSIMO) });
        continue;
      }
      corrente = corrente ? `${corrente}\n\n${p}` : p;
    }
    chiudi();
  }
  return fuori;
}

function leggiRighe(file, massimo) {
  let testo;
  try {
    testo = fs.readFileSync(file, 'utf8');
  } catch {
    return [];
  }
  const fuori = [];
  for (const r of testo.split('\n').slice(-massimo)) {
    if (!r.trim()) continue;
    try {
      fuori.push(JSON.parse(r));
    } catch {
      // una riga rotta non ferma la ricerca
    }
  }
  return fuori;
}

function leggiJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

const testi = (v) => (Array.isArray(v) ? v.map((x) => (typeof x === 'string' ? x : x && typeof x === 'object' ? Object.values(x).filter((y) => typeof y === 'string').join(' ') : '')).filter(Boolean) : []);

/**
 * Tutti i pezzi in cui si cerca, da quello che c'è adesso nella cartella dati.
 * @param {string} cartellaDati
 * @param {{ fonti?: string[] }} [scelta] solo queste fonti (di base tutte)
 * @returns {{ fonte: string, id: string, titolo: string, testo: string, quando: string|null, dove: string }[]}
 */
export function raccogli(cartellaDati, { fonti = FONTI } = {}) {
  const vuoi = new Set(fonti);
  const fuori = [];

  if (['documento', 'regola', 'ricordo', 'fatto', 'persona'].some((f) => vuoi.has(f))) {
    for (const v of tenutiPerLaRicerca(cartellaDati)) {
      if (!vuoi.has(v.tipo)) continue;
      // la data di quello che è stato portato è quella dell'arrivo, non del testo: non si mostra come data del fatto
      const quando = null;
      if (v.tipo === 'documento') {
        for (const [i, p] of pezzi(v.testo).entries()) {
          fuori.push({
            fonte: 'documento', id: v.id, parte: i, titolo: p.sezione && p.sezione !== v.titolo ? `${v.titolo} › ${p.sezione}` : v.titolo, testo: p.testo, quando,
            dove: `${v.file || v.titolo}${v.origine ? `, da ${v.origine}` : ''}`,
          });
        }
      } else if (v.tipo === 'regola') {
        fuori.push({ fonte: 'regola', id: v.id, titolo: v.sezione || v.file || 'regola', testo: v.testo ?? '', quando, dove: `${v.file || ''}${v.origine ? `, da ${v.origine}` : ''}` });
      } else if (v.tipo === 'ricordo') {
        fuori.push({ fonte: 'ricordo', id: v.id, titolo: v.titolo || 'ricordo', testo: v.testo ?? '', quando, dove: v.origine ? `da ${v.origine}` : '' });
      } else if (v.tipo === 'fatto') {
        const su = v.persona ? `${v.persona}: ` : '';
        fuori.push({ fonte: 'fatto', id: v.id, titolo: `${su}${v.attributo ?? 'fatto'}`, testo: [v.testo, v.valore].filter(Boolean).join(' · '), quando, dove: v.origine ? `da ${v.origine}` : '' });
      } else {
        fuori.push({ fonte: 'persona', id: v.id, titolo: v.nome ?? 'persona', testo: [v.azienda, v.ruolo, v.note, v.email].filter(Boolean).join(' · '), quando, dove: v.origine ? `da ${v.origine}` : '' });
      }
    }
  }

  if (vuoi.has('persona')) {
    const persone = leggiJson(path.join(cartellaDati, 'persone.json'))?.persone;
    for (const [chiave, p] of Object.entries(persone && typeof persone === 'object' ? persone : {})) {
      if (!p?.nome) continue;
      const storia = p.storia && typeof p.storia === 'object' ? p.storia : {};
      const argomenti = [...new Set((Array.isArray(storia.contatti) ? storia.contatti : []).map((c) => c?.titolo).filter((t) => typeof t === 'string' && t))].slice(0, 30);
      const testo = [
        p.azienda ? `Azienda: ${p.azienda}` : '',
        p.email ? `Email: ${p.email}` : '',
        testi(p.alias).length ? `Altri nomi: ${testi(p.alias).join(', ')}` : '',
        testi(p.fatti).length ? `Fatti: ${testi(p.fatti).join(' · ')}` : '',
        testi(storia.ruoli).length ? `Ruoli: ${testi(storia.ruoli).join(' · ')}` : '',
        testi(storia.promesse).length ? `Promesse: ${testi(storia.promesse).join(' · ')}` : '',
        argomenti.length ? `Si è parlato di: ${argomenti.join(' · ')}` : '',
      ].filter(Boolean).join('\n');
      fuori.push({ fonte: 'persona', id: chiave, titolo: p.nome, testo, quando: p.ultimoContatto ?? p.presa ?? null, dove: 'scheda della persona' });
    }
  }

  if (vuoi.has('task')) {
    const task = leggiJson(path.join(cartellaDati, 'task.json'))?.task;
    for (const t of Array.isArray(task) ? task : []) {
      if (!t?.titolo) continue;
      const testo = [t.scopo && `Scopo: ${t.scopo}`, t.metodo && `Metodo: ${t.metodo}`, t.punto && `Punto: ${t.punto}`, t.perche && `Perché: ${t.perche}`, t.mossa && `Prossima mossa: ${t.mossa}`, t.stato && `Stato: ${t.stato}`]
        .filter((x) => typeof x === 'string').join('\n');
      fuori.push({ fonte: 'task', id: String(t.codice ?? t.id ?? t.titolo), titolo: `${t.codice ? `${t.codice} ` : ''}${t.titolo}`, testo, quando: t.scadenza ?? null, dove: t.fonte ? `task, da ${t.fonte}` : 'task' });
    }
  }

  if (vuoi.has('chat')) {
    for (const m of leggiRighe(path.join(cartellaDati, 'chat.jsonl'), MESSAGGI_CHAT)) {
      if (typeof m?.id !== 'string' || typeof m.testo !== 'string' || !m.testo.trim() || (m.da !== 'tu' && m.da !== 'jarvis')) continue;
      if (!eConoscenza(m)) continue;
      const chi = m.da === 'tu' ? 'tu' : 'l\'assistente';
      for (const [i, p] of pezzi(m.testo).entries()) {
        fuori.push({ fonte: 'chat', id: m.id, parte: i, ordine: m.ordine ?? null, titolo: `chat, ${chi}`, testo: p.testo, quando: m.quando ?? null, dove: 'chat del pannello' });
      }
    }
  }
  return fuori;
}

// i messaggi che non sono conoscenza: le domande e i comandi della persona, le risposte già prese dalla memoria (hanno
// le fonti: sono copie), e le frasi fisse dell'assistente quando il cervello è spento
const COMANDO = /^(?:chi\s+(?:è|e'|e|sa|ne\s+sa)\b|scheda\b|lookup\b|who\s+(?:is|knows)\b|(?:prepara(?:mi)?\s+|scrivi(?:mi)?\s+)?(?:una\s+)?(?:bozza|draft)\s+(?:per|a|for|to)\b|(?:il\s+)?(?:brief|giorno)\b|giro\b|aggiorna\s*$|aiuto\b|help\b)/i;
const FRASI_FISSE = /serve il cervello acceso|il gancio che lo frena non ha ancora dimostrato|^Ecco cosa ho trovato nella tua conoscenza/i;

function eConoscenza(m) {
  const t = m.testo.trim();
  if (Array.isArray(m.fonti) && m.fonti.length) return false;
  if (m.da === 'tu') return !t.endsWith('?') && !COMANDO.test(t);
  return !FRASI_FISSE.test(t);
}

/** Il pezzo di testo più ricco di parole della domanda, al massimo ANTEPRIMA caratteri. */
function anteprima(testo, radici) {
  const t = String(testo ?? '').replace(/\s+/g, ' ').trim();
  if (t.length <= ANTEPRIMA) return t;
  const n = normale(t);
  let meglio = 0;
  let punti = -1;
  for (let i = 0; i < t.length; i += 40) {
    const finestra = n.slice(i, i + ANTEPRIMA);
    const quanti = radici.filter((r) => finestra.includes(r)).length;
    if (quanti > punti) {
      punti = quanti;
      meglio = i;
    }
  }
  const inizio = Math.max(0, meglio - 40);
  return `${inizio > 0 ? '…' : ''}${t.slice(inizio, inizio + ANTEPRIMA).trim()}${inizio + ANTEPRIMA < t.length ? '…' : ''}`;
}

/**
 * Cerca una domanda nei pezzi.
 * @param {string} domanda
 * @param {object[]} tutti i pezzi di `raccogli`
 * @param {{ massimo?: number, escludiOrdine?: string|null }} [opzioni]
 * @returns {{ parole: string[], risultati: object[], cercati: number }}
 */
export function cerca(domanda, tutti, { massimo = 6, escludiOrdine = null } = {}) {
  const radici = [...new Set(parole(domanda))].slice(0, MASSIMO_PAROLE_DOMANDA);
  if (!radici.length) return { parole: [], risultati: [], cercati: 0 };
  const domandaNormale = parole(domanda).join(' ');
  const candidati = tutti.filter((p) => {
    if (p.fonte !== 'chat') return true;
    // la domanda stessa, appena scritta in chat, non è una risposta
    if (escludiOrdine && p.ordine === escludiOrdine) return false;
    return parole(p.testo).join(' ') !== domandaNormale;
  });

  const indice = candidati.map((p) => {
    const conti = new Map();
    const aggiungi = (parola, peso) => conti.set(parola, (conti.get(parola) ?? 0) + peso);
    for (const parola of parole(p.titolo)) aggiungi(parola, PESO_TITOLO);
    for (const parola of parole(p.testo)) aggiungi(parola, 1);
    let lunghezza = 0;
    for (const v of conti.values()) lunghezza += v;
    return { p, conti, lunghezza };
  });
  const media = indice.reduce((s, x) => s + x.lunghezza, 0) / Math.max(1, indice.length);
  const documentiCon = new Map(radici.map((r) => [r, indice.filter((x) => x.conti.has(r)).length]));
  const N = indice.length;

  const punteggi = [];
  for (const x of indice) {
    let punti = 0;
    let trovate = 0;
    for (const r of radici) {
      const tf = x.conti.get(r);
      if (!tf) continue;
      trovate += 1;
      const df = documentiCon.get(r);
      const idf = Math.log(1 + (N - df + 0.5) / (df + 0.5));
      punti += idf * ((tf * (K1 + 1)) / (tf + K1 * (1 - B + B * (x.lunghezza / (media || 1)))));
    }
    if (!trovate) continue;
    // più parole della domanda ha, meglio è: un pezzo con tutte vale il doppio di uno con poche
    const copertura = trovate / radici.length;
    punteggi.push({ ...x.p, punteggio: punti * (0.5 + copertura), copertura });
  }
  punteggi.sort((a, b) => b.punteggio - a.punteggio || String(b.quando ?? '').localeCompare(String(a.quando ?? '')));

  const perFonte = new Map();
  const visti = new Set();
  const risultati = [];
  for (const r of punteggi) {
    // lo stesso testo in più posti (lo stesso CLAUDE.md copiato in più cartelle) si mostra una volta sola
    const uguale = parole(r.testo).join(' ');
    if (visti.has(uguale)) continue;
    const chiave = `${r.fonte}:${r.id}`;
    const gia = perFonte.get(chiave) ?? 0;
    if (gia >= PER_FONTE) continue;
    perFonte.set(chiave, gia + 1);
    visti.add(uguale);
    risultati.push({ ...r, anteprima: anteprima(r.testo, radici) });
    if (risultati.length >= massimo) break;
  }
  return { parole: radici, risultati, cercati: N };
}

/** La ricerca dall'inizio alla fine: raccoglie da `cartellaDati` e cerca. */
export function cercaNellaConoscenza(cartellaDati, domanda, opzioni = {}) {
  return cerca(domanda, raccogli(cartellaDati, opzioni), opzioni);
}

const giorno = (iso) => {
  const d = typeof iso === 'string' ? new Date(iso) : null;
  return d && !Number.isNaN(d.getTime()) ? `${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()}` : '';
};

/** Da dove viene un risultato, in una riga: tipo, titolo, data, dove sta. */
export function fonteIn(r) {
  return [NOMI_FONTI[r.fonte] ?? r.fonte, `«${breve(r.titolo, 120)}»`, giorno(r.quando), r.dove].filter(Boolean).join(' · ');
}

/** Le fonti di una risposta in chat, nella forma che il pannello già mostra sotto un messaggio. */
export function fontiPerLaChat(esito) {
  return esito.risultati.map((r) => ({ tipo: NOMI_FONTI[r.fonte] ?? r.fonte, titolo: breve(r.titolo, 120), data: giorno(r.quando) || null }));
}

/**
 * Il risultato per il cervello (`node jarvis.mjs cerca`): i pezzi trovati dentro una cornice, con la fonte di
 * ognuno, e cosa fare se non basta.
 */
export function testoPerIlCervello(esito, domanda) {
  if (!esito.parole.length) return 'La domanda non ha parole da cercare: scrivila con le parole che conti di trovare.';
  if (!esito.risultati.length) {
    return `Nella conoscenza dell'assistente (documenti, regole, ricordi, schede, task e chat: ${esito.cercati} pezzi) non c'è niente su «${breve(domanda, 100)}». Non inventare: cerca nelle fonti vive (Slack, posta, calendario, database) o di' alla persona che non lo sai.`;
  }
  const c = cornice('pezzi trovati nella conoscenza');
  const righe = [
    `${esito.risultati.length} pezzi su ${esito.cercati}, dal più vicino alla domanda. Rispondi solo con quello che c'è scritto qui (o in una fonte viva che hai letto), cita la fonte, e di' cosa manca. Un documento intero: node ../jarvis.mjs documento <id>.`,
    c.inizio,
  ];
  for (const [i, r] of esito.risultati.entries()) {
    righe.push(senzaCornici(`[${i + 1}] ${fonteIn(r)}${r.fonte === 'documento' ? ` · id ${r.id}` : ''}`));
    righe.push(senzaCornici(`    ${r.anteprima}`));
  }
  righe.push(c.fine, NON_DANNO_PERMESSI);
  return righe.join('\n');
}

/** Il risultato per la persona, in chat, quando il cervello è spento: i pezzi, con la fonte, senza fingere una risposta. */
export function testoPerLaChat(esito, { cervelloSpento = true } = {}) {
  if (!esito.risultati.length) return null;
  const quanti = Math.min(3, esito.risultati.length);
  const righe = [`Ecco cosa ho trovato nella tua conoscenza (${quanti === 1 ? 'un pezzo' : `${quanti} pezzi`}, dal più vicino):`];
  for (const r of esito.risultati.slice(0, quanti)) righe.push(`· ${fonteIn(r)}\n  ${r.anteprima}`);
  if (cervelloSpento) righe.push('Per una risposta ragionata su questi pezzi, e per cercare anche in Slack, posta e calendario, serve il cervello acceso: adesso è spento.');
  return righe.join('\n');
}
