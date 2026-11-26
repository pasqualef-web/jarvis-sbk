// Viste del pannello di Jarvis SBK.
//
// Funzioni pure: dallo stato (la risposta di GET /api/tutto) danno stringhe HTML già protette.
// Qui non c'è DOM e non c'è rete: il file si importa dal browser (app.js) e da Node (le prove).
//
// Regole che valgono per ogni riga di HTML prodotta qui:
//   - ogni testo che arriva dai dati passa da esc();
//   - nessun attributo style, nessun gestore on…, nessun indirizzo che non cominci con # o mailto:;
//   - le dimensioni variabili sono classi (w-0 … w-100 a passi di 5, l0 … l3).
//
// Il parametro `ui` è lo stato locale della pagina (vedi uiVuota): filtri, righe aperte, testi in
// scrittura, errori delle azioni. `adesso` è un istante (millisecondi, ISO o Date).

export const ACCENTO_BASE = '#22c55e';

export const VISTE = [
  { id: 'oggi', nome: 'Oggi', icona: 'oggi' },
  { id: 'rispondere', nome: 'Da rispondere', icona: 'posta' },
  { id: 'task', nome: 'Task', icona: 'task' },
  { id: 'persone', nome: 'Persone', icona: 'persone' },
  { id: 'chat', nome: 'Chat', icona: 'chat' },
];

export const FILTRI_TASK = [
  { id: 'tutti', nome: 'Tutti' },
  { id: 'aspettano', nome: 'Aspettano te' },
  { id: 'sbk', nome: 'Da SBK' },
  { id: 'manager', nome: 'Dal task manager' },
  { id: 'fatti', nome: 'Fatti' },
];

const GIORNI = ['domenica', 'lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato'];
const MESI = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre',
  'ottobre', 'novembre', 'dicembre'];
const MESI_BREVI = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];

const TITOLI_GIORNO = {
  urgente: 'Urgente',
  storie: 'Le storie di oggi',
  relazioni: 'Relazioni',
  conoscenza: 'Cosa è cambiato in memoria',
};

const CERCHIE = {
  inner: 'cerchia stretta',
  affinity: 'cerchia di affinità',
  sympathy: 'cerchia di simpatia',
  active: 'cerchia attiva',
};
const LIVELLI = { freddo: 'freddo', tiepido: 'tiepido', stabile: 'stabile' };
const STATI_TASK = { 'da fare': 'dafare', 'in corso': 'incorso', 'aspetta te': 'aspetta', fatto: 'fatto' };

// ───────────────────────────── protezione e piccoli attrezzi ─────────────────────────────

const SOSTITUZIONI = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/** Protegge un dato per metterlo nell'HTML, sia come testo sia dentro un attributo fra virgolette. */
export function esc(valore) {
  if (valore === null || valore === undefined) return '';
  return String(valore).replace(/[&<>"']/g, (c) => SOSTITUZIONI[c]);
}

/** Solo colori #rrggbb; ogni altra cosa diventa il verde di base. */
export function coloreSicuro(valore, base = ACCENTO_BASE) {
  return typeof valore === 'string' && /^#[0-9a-fA-F]{6}$/.test(valore) ? valore.toLowerCase() : base;
}

/** Il colore del testo che si legge sopra un colore pieno: scuro sui colori chiari, bianco sugli scuri. */
export function testoSu(colore) {
  const c = coloreSicuro(colore);
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(c.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.3 ? '#06130b' : '#ffffff';
}

function testo(valore) {
  return typeof valore === 'string' ? valore : valore === null || valore === undefined ? '' : String(valore);
}

function elenco(valore) {
  return Array.isArray(valore) ? valore : [];
}

function finito(valore) {
  return typeof valore === 'number' && Number.isFinite(valore);
}

/** Le iniziali per il tondino: «Mario Rossi» → «MR». */
export function iniziali(nome) {
  const parole = testo(nome).trim().split(/\s+/).filter(Boolean);
  if (!parole.length) return '?';
  const prima = Array.from(parole[0])[0] || '';
  const ultima = parole.length > 1 ? Array.from(parole[parole.length - 1])[0] || '' : '';
  return (prima + ultima).toUpperCase();
}

/** Numero all'italiana: 72.4 → «72,4», 81 → «81». */
export function numero(valore, decimali = 1) {
  if (!finito(valore)) return '';
  const arrotondato = Number(valore.toFixed(decimali));
  return String(arrotondato).replace('.', ',');
}

/** Classe di larghezza a passi di 5: 72 → «w-70». Fuori da 0-100 si ferma al bordo. */
export function classeLarghezza(percento) {
  const p = finito(percento) ? Math.min(100, Math.max(0, percento)) : 0;
  return 'w-' + Math.round(p / 5) * 5;
}

/** Intensità di una settimana di contatti, in 4 livelli: 0, 1, 2-3, 4 o più. */
export function livelloSettimana(contatti) {
  const n = finito(contatti) ? contatti : 0;
  if (n <= 0) return 0;
  if (n < 2) return 1;
  if (n < 4) return 2;
  return 3;
}

/** Un id adatto a un attributo id: «bozza» + «bz 1» → «bozza-bz_1». */
export function idDom(prefisso, id) {
  return prefisso + '-' + testo(id).replace(/[^A-Za-z0-9_-]/g, '_');
}

/** Gli a capo tutti nella stessa forma (\n), come li dà una textarea: serve a confrontare due testi. */
export function aCapo(valore) {
  return testo(valore).replace(/\r\n?/g, '\n');
}

function plurale(n, uno, molti) {
  return n === 1 ? uno : molti;
}

// ───────────────────────────── date e ore, in italiano ─────────────────────────────

function millisecondi(istante) {
  if (istante instanceof Date) return istante.getTime();
  if (typeof istante === 'number') return istante;
  if (typeof istante === 'string' && istante) return Date.parse(istante);
  return NaN;
}

// «AAAA-MM-GG» (anche in testa a un ISO completo) → [anno, mese, giorno]; altrimenti null.
function parti(giorno) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(testo(giorno));
  if (!m) return null;
  const [anno, mese, g] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (mese < 1 || mese > 12 || g < 1 || g > 31) return null;
  return [anno, mese, g];
}

function due(n) {
  return String(n).padStart(2, '0');
}

/** Il giorno di calendario (locale) di un istante, come «AAAA-MM-GG». */
export function giornoDi(istante) {
  const ms = millisecondi(istante);
  if (!Number.isFinite(ms)) return '';
  const d = new Date(ms);
  return `${d.getFullYear()}-${due(d.getMonth() + 1)}-${due(d.getDate())}`;
}

// Giorni di calendario da `adesso` al giorno dato: 0 oggi, -1 ieri, 1 domani.
function distanzaGiorni(giorno, adesso) {
  const a = parti(giorno);
  const b = parti(giornoDi(adesso));
  if (!a || !b) return NaN;
  return Math.round((Date.UTC(a[0], a[1] - 1, a[2]) - Date.UTC(b[0], b[1] - 1, b[2])) / 86400000);
}

/** «2026-03-12» → «giovedì 12 marzo». Con `conAnno` aggiunge l'anno. */
export function dataLunga(giorno, conAnno = false) {
  const p = parti(giorno);
  if (!p) return testo(giorno);
  const settimana = GIORNI[new Date(Date.UTC(p[0], p[1] - 1, p[2])).getUTCDay()];
  return `${settimana} ${p[2]} ${MESI[p[1] - 1]}` + (conAnno ? ` ${p[0]}` : '');
}

/** «2026-02-27» → «27 feb 2026». Un testo che non è una data resta com'è. */
export function dataBreve(giorno) {
  const p = parti(giorno);
  if (!p) return testo(giorno);
  return `${p[2]} ${MESI_BREVI[p[1] - 1]} ${p[0]}`;
}

/** Un giorno rispetto a oggi: «oggi», «ieri», «2 giorni fa», «3 settimane fa», «domani», «tra 4 giorni». */
export function giorniFa(giorno, adesso) {
  const d = distanzaGiorni(giorno, adesso);
  if (!Number.isFinite(d)) return testo(giorno);
  if (d === 0) return 'oggi';
  if (d === -1) return 'ieri';
  if (d === 1) return 'domani';
  if (d > 1) return `tra ${d} giorni`;
  const fa = -d;
  if (fa < 14) return `${fa} giorni fa`;
  if (fa < 60) return `${Math.floor(fa / 7)} settimane fa`;
  if (fa < 365) return `${Math.floor(fa / 30)} mesi fa`;
  const anni = Math.floor(fa / 365);
  return `${anni} ${plurale(anni, 'anno', 'anni')} fa`;
}

/** Quanto tempo è passato da un istante: «adesso», «2 min fa», «3 ore fa», «ieri», «4 giorni fa». */
export function tempoFa(istante, adesso) {
  const ms = millisecondi(istante);
  const ora = millisecondi(adesso);
  if (!Number.isFinite(ms) || !Number.isFinite(ora)) return '';
  const minuti = Math.floor((ora - ms) / 60000);
  if (minuti < 1) return 'adesso';
  if (minuti < 60) return `${minuti} min fa`;
  const ore = Math.floor(minuti / 60);
  if (ore < 24 && giornoDi(ms) === giornoDi(ora)) return `${ore} ${plurale(ore, 'ora', 'ore')} fa`;
  return giorniFa(giornoDi(ms), ora);
}

/** Minuti da `adesso` a un istante (negativi se è passato), arrotondati per eccesso. */
export function minutiA(istante, adesso) {
  const ms = millisecondi(istante);
  const ora = millisecondi(adesso);
  if (!Number.isFinite(ms) || !Number.isFinite(ora)) return NaN;
  return Math.ceil((ms - ora) / 60000);
}

function durata(minuti) {
  if (minuti < 60) return `${minuti} ${plurale(minuti, 'minuto', 'minuti')}`;
  const ore = Math.floor(minuti / 60);
  const resto = minuti % 60;
  const inOre = `${ore} ${plurale(ore, 'ora', 'ore')}`;
  return resto ? `${inOre} e ${resto} min` : inOre;
}

/** Per una riunione: «tra 12 minuti», «tra 1 ora e 5 min», «comincia adesso», «cominciata da 5 minuti». */
export function traQuanto(istante, adesso) {
  const m = minutiA(istante, adesso);
  if (!Number.isFinite(m)) return '';
  if (m > 0) return `tra ${durata(m)}`;
  if (m === 0) return 'comincia adesso';
  return `cominciata da ${durata(-m)}`;
}

/** Per lo stato del giro: «tra 3 min», «a momenti». */
export function traBreve(istante, adesso) {
  const m = minutiA(istante, adesso);
  if (!Number.isFinite(m)) return '';
  if (m <= 0) return 'a momenti';
  if (m < 60) return `tra ${m} min`;
  return `tra ${durata(m)}`;
}

/** L'ora locale di un istante: «10:30». */
export function ora(istante) {
  const ms = millisecondi(istante);
  if (!Number.isFinite(ms)) return '';
  const d = new Date(ms);
  return `${due(d.getHours())}:${due(d.getMinutes())}`;
}

/** L'intervallo di una riunione: «10:30-11:00». */
export function fascia(inizio, minuti) {
  const ms = millisecondi(inizio);
  if (!Number.isFinite(ms)) return '';
  if (!finito(minuti) || minuti <= 0) return ora(ms);
  return `${ora(ms)}-${ora(ms + minuti * 60000)}`;
}

/** L'ora di un messaggio: «10:14» se è di oggi, «ieri 18:02», «10 mar 18:02». */
export function oraMessaggio(istante, adesso) {
  const ms = millisecondi(istante);
  if (!Number.isFinite(ms)) return '';
  const d = distanzaGiorni(giornoDi(ms), adesso);
  if (d === 0 || !Number.isFinite(d)) return ora(ms);
  if (d === -1) return `ieri ${ora(ms)}`;
  const p = parti(giornoDi(ms));
  return `${p[2]} ${MESI_BREVI[p[1] - 1]} ${ora(ms)}`;
}

/** La scadenza di un task: «scade oggi», «scade domani», «scaduto da 2 giorni», «entro martedì 17 marzo». */
export function scadenzaTesto(giorno, adesso) {
  const d = distanzaGiorni(giorno, adesso);
  if (!Number.isFinite(d)) return testo(giorno);
  if (d === 0) return 'scade oggi';
  if (d === 1) return 'scade domani';
  if (d === -1) return 'scaduto ieri';
  if (d < 0) return `scaduto da ${-d} giorni`;
  return `entro ${dataLunga(giorno)}`;
}

// ───────────────────────────── collegamenti ─────────────────────────────

/** L'indirizzo della scheda di una persona: «#persone/Mario%20Rossi». */
export function hrefPersona(nome) {
  return '#persone/' + encodeURIComponent(testo(nome));
}

/** L'indirizzo dentro il pannello di un riferimento (Rif del contratto). */
export function hrefRif(rif) {
  const id = encodeURIComponent(testo(rif?.id));
  switch (rif?.tipo) {
    case 'persona': return '#persone/' + id;
    case 'bozza': return '#rispondere/' + id;
    case 'task': return '#task/' + id;
    case 'riunione': return '#oggi/' + id;
    default: return '#oggi';
  }
}

/** Il testo del collegamento di un riferimento. */
export function etichettaRif(rif) {
  switch (rif?.tipo) {
    case 'persona': return 'Apri la scheda';
    case 'bozza': return 'Vai alla bozza';
    case 'task': return 'Vai al task';
    case 'riunione': return 'Vai al brief';
    default: return 'Vai al giorno';
  }
}

/** Il link per aprire la bozza nel programma di posta. Ogni pezzo passa da encodeURIComponent. */
export function mailto(a, oggetto, corpo) {
  const destinatario = encodeURIComponent(testo(a).trim()).replace(/%40/g, '@');
  const righe = testo(corpo).replace(/\r\n?/g, '\n').replace(/\n/g, '\r\n');
  const campi = [];
  if (testo(oggetto)) campi.push('subject=' + encodeURIComponent(testo(oggetto)));
  if (righe) campi.push('body=' + encodeURIComponent(righe));
  return `mailto:${destinatario}` + (campi.length ? '?' + campi.join('&') : '');
}

// ───────────────────────────── icone (disegnate qui, tratto unico) ─────────────────────────────

const TRATTI = {
  oggi: '<rect x="3" y="4.5" width="14" height="12.5" rx="2.5"/><path d="M3 8.5h14M7 2.5v3.5M13 2.5v3.5"/>',
  posta: '<rect x="2.5" y="4.5" width="15" height="11" rx="2.5"/><path d="M3.5 6.5l6.5 5 6.5-5"/>',
  task: '<path d="M3 5.5l1.5 1.5L7 4.5M3 10.5l1.5 1.5L7 9.5M3 15.5l1.5 1.5L7 14.5M10 6h7M10 11h7M10 16h7"/>',
  persone: '<circle cx="10" cy="7" r="3.2"/><path d="M3.5 17c.5-3.2 3.1-5 6.5-5s6 1.8 6.5 5"/>',
  chat: '<path d="M3 6a2.5 2.5 0 0 1 2.5-2.5h9A2.5 2.5 0 0 1 17 6v5.5a2.5 2.5 0 0 1-2.5 2.5H9l-4 3v-3.2A2.5 2.5 0 0 1 3 11.5z"/>',
  giro: '<path d="M16 10a6 6 0 1 1-1.9-4.4"/><path d="M16.5 2.8v3.4h-3.4"/>',
  copia: '<rect x="7" y="7" width="10" height="10" rx="2"/><path d="M13 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h2"/>',
  apri: '<path d="M8.5 4.5H5.5a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2v-3"/><path d="M11.5 3.5h5v5M16.5 3.5l-7 7"/>',
  spunta: '<path d="M4 10.5l4 4 8-9"/>',
  chiudi: '<path d="M5 5l10 10M15 5L5 15"/>',
  freccia: '<path d="M7.5 4.5l5.5 5.5-5.5 5.5"/>',
  avviso: '<path d="M10 3.2l7.5 13.3h-15z"/><path d="M10 8.5v3.5M10 14.4v.2"/>',
  cerca: '<circle cx="9" cy="9" r="5.2"/><path d="M13 13l4 4"/>',
  invia: '<path d="M3.5 10l13-6-4.5 13.5-2.8-5.2z"/><path d="M9.2 12.3l3-3.4"/>',
  orologio: '<circle cx="10" cy="10" r="7"/><path d="M10 6v4.2l2.8 1.8"/>',
  salva: '<path d="M4 4.5h9.5l2.5 2.5v8.5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1z"/><path d="M7 4.5v4h5v-4M7 16.5v-4.5h6v4.5"/>',
  indietro: '<path d="M4 9h8a4 4 0 0 1 0 8H9"/><path d="M7.5 5.5L4 9l3.5 3.5"/>',
  scudo: '<path d="M10 2.8l6 2.2v4.5c0 3.6-2.4 6.3-6 7.7-3.6-1.4-6-4.1-6-7.7V5z"/><path d="M7.3 9.8l2 2 3.5-3.8"/>',
};

/** Un'icona SVG in linea. Senza `etichetta` è decorativa (nascosta ai lettori di schermo). */
export function icona(nome, etichetta = '') {
  const tratti = TRATTI[nome] || TRATTI.spunta;
  const accesso = etichetta ? `role="img" aria-label="${esc(etichetta)}"` : 'aria-hidden="true"';
  return `<svg class="icona" viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" ` +
    `stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" focusable="false" ${accesso}>${tratti}</svg>`;
}

// ───────────────────────────── pezzi comuni ─────────────────────────────

/** Lo stato locale della pagina, vuoto. app.js parte da qui; le prove possono passarne solo un pezzo. */
export function uiVuota() {
  return {
    filtro: 'tutti',   // filtro della vista Task
    aperti: [],        // id dei task aperti (anche un Set)
    testi: {},         // id bozza → testo che la persona sta scrivendo e non ha ancora salvato
    errori: {},        // chiave dell'azione → frase d'errore del server
    inCorso: {},       // chiave dell'azione → true mentre la richiesta è in viaggio
    copiate: {},       // id bozza → true per un paio di secondi dopo «Copia»
    scheda: null,      // { stato: 'carica'|'ok'|'non-trovata'|'sbk'|'errore', nome, persona?, collegati?, errore? }
    cerca: '',         // quello che c'è nella casella «Cerca una persona…»
  };
}

function uiPiena(ui) {
  return { ...uiVuota(), ...(ui || {}) };
}

function contiene(insieme, id) {
  if (!insieme) return false;
  if (typeof insieme.has === 'function') return insieme.has(id);
  return Array.isArray(insieme) && insieme.includes(id);
}

function nomeDi(persona) {
  if (typeof persona === 'string') return persona;
  return testo(persona?.nome);
}

function tondino(nome, classe = '') {
  return `<span class="iniziali${classe ? ' ' + classe : ''}" aria-hidden="true">${esc(iniziali(nome))}</span>`;
}

function linkPersona(nome, classe = 'nome') {
  if (!testo(nome).trim()) return '';
  return `<a class="${classe}" href="${esc(hrefPersona(nome))}">${esc(nome)}</a>`;
}

function errore(ui, chiave) {
  const frase = ui.errori?.[chiave];
  return frase ? `<p class="errore" role="alert" data-k="errore">${icona('avviso')}<span>${esc(frase)}</span></p>` : '';
}

// Un pulsante di azione. `dati` diventano attributi data-…; la chiave data-k lo tiene fermo nei ridisegni.
function bottone({ azione, id = '', etichetta, icona: nomeIcona = '', classe = '', dati = {}, fermo = false }) {
  const extra = Object.entries(dati).map(([k, v]) => ` data-${k}="${esc(v)}"`).join('');
  return `<button type="button" class="bottone${classe ? ' ' + classe : ''}" data-k="${esc(azione)}" ` +
    `data-azione="${esc(azione)}"${id !== '' ? ` data-id="${esc(id)}"` : ''}${extra}${fermo ? ' disabled' : ''}>` +
    `${nomeIcona ? icona(nomeIcona) : ''}<span>${esc(etichetta)}</span></button>`;
}

function fonti(lista) {
  const righe = elenco(lista).map((f) => {
    const pezzi = [testo(f?.tipo), dataBreve(f?.data), testo(f?.titolo)].filter(Boolean);
    return pezzi.length ? `<li>${esc(pezzi.join(' · '))}</li>` : '';
  }).join('');
  return righe ? `<ul class="fonti" aria-label="Fonti">${righe}</ul>` : '';
}

function vuoto(titolo, sotto = '', attesa = false) {
  return `<div class="vuoto${attesa ? ' vuoto-attesa' : ''}">` +
    (attesa ? '<span class="puntini" aria-hidden="true"><i></i><i></i><i></i></span>' : '') +
    `<p class="vuoto-titolo">${esc(titolo)}</p>${sotto ? `<p class="vuoto-sotto">${esc(sotto)}</p>` : ''}</div>`;
}

function testata(titolo, sotto = '') {
  return `<header class="testata"><h1>${esc(titolo)}</h1>${sotto ? `<p class="testata-sotto">${esc(sotto)}</p>` : ''}</header>`;
}

// Una sezione con il suo titolo piccolo. `nome` diventa la classe «sez-<nome>» e la chiave del ridisegno.
function sezione(titolo, corpo, nome) {
  return `<section class="sezione sez-${nome}" data-k="${nome}">` +
    `<h2 class="titolo-sezione">${esc(titolo)}</h2>${corpo}</section>`;
}

// Punteggio, azienda, ultimo contatto: la riga piccola sotto il nome.
function rigaPersona(p, adesso, conAzienda = true) {
  const pezzi = [];
  if (conAzienda && testo(p?.azienda)) pezzi.push(esc(p.azienda));
  if (testo(p?.ruolo)) pezzi.push(esc(p.ruolo));
  if (finito(p?.punteggio)) pezzi.push(`punteggio <span class="num">${esc(numero(p.punteggio))}</span>`);
  if (testo(p?.ultimoContatto)) pezzi.push(`ultimo contatto ${esc(giorniFa(p.ultimoContatto, adesso))}`);
  return pezzi.join(' · ');
}

// ───────────────────────────── cosa guarda la pagina nei dati ─────────────────────────────

/**
 * L'impronta dei dati: uguale finché non cambia niente che si vede. Non conta `adesso` né i
 * `traMinuti` delle riunioni, che cambiano da soli (i «tra N minuti» si calcolano da `inizio`).
 */
export function impronta(dati) {
  if (!dati || typeof dati !== 'object') return '';
  const { adesso, riunioni, ...resto } = dati;
  const senzaMinuti = elenco(riunioni).map((r) => {
    const { traMinuti, ...altro } = r || {};
    return altro;
  });
  return JSON.stringify({ ...resto, riunioni: senzaMinuti });
}

/** Le riunioni divise in «tra poco» (entro la soglia del giro, o già cominciate) e «più tardi». */
export function riunioniVicine(dati, adesso) {
  const soglia = finito(dati?.giro?.minutiPrimaRiunione) ? dati.giro.minutiPrimaRiunione : 15;
  const traPoco = [];
  const piuTardi = [];
  for (const riunione of elenco(dati?.riunioni)) {
    if (!riunione) continue;
    let minuti = minutiA(riunione.inizio, adesso);
    if (!Number.isFinite(minuti)) minuti = finito(riunione.traMinuti) ? riunione.traMinuti : Infinity;
    (minuti <= soglia ? traPoco : piuTardi).push({ riunione, minuti });
  }
  return { traPoco, piuTardi, soglia };
}

/** I task di un filtro. In «Tutti» quelli fatti scendono in fondo, senza cambiare l'ordine degli altri. */
export function filtraTask(task, filtro) {
  const tutti = elenco(task).filter(Boolean);
  switch (filtro) {
    case 'aspettano': return tutti.filter((t) => t.stato === 'aspetta te');
    case 'sbk': return tutti.filter((t) => t.fonte === 'sbk');
    case 'manager': return tutti.filter((t) => t.fonte === 'manager');
    case 'fatti': return tutti.filter((t) => t.stato === 'fatto');
    default: return [...tutti.filter((t) => t.stato !== 'fatto'), ...tutti.filter((t) => t.stato === 'fatto')];
  }
}

/** I numeri accanto alle viste nella barra. */
export function contatori(dati, adesso) {
  const { traPoco } = riunioniVicine(dati, adesso);
  return {
    oggi: elenco(dati?.decisioni).filter((d) => d && d.stato !== 'si' && d.stato !== 'no').length + traPoco.length,
    rispondere: elenco(dati?.bozze).filter((b) => b?.stato === 'pronta').length,
    task: elenco(dati?.task).filter((t) => t && t.stato !== 'fatto').length,
    persone: elenco(dati?.persone).length,
    chat: 0,
  };
}

// ───────────────────────────── la barra a sinistra ─────────────────────────────

function statoGiro(dati, adesso) {
  const giro = dati?.giro || {};
  if (giro.inCorso) return 'giro in corso…';
  if (!giro.ultimo) return giro.prossimo ? `primo giro ${traBreve(giro.prossimo, adesso)}` : 'nessun giro ancora';
  const pezzi = [`ultimo giro ${tempoFa(giro.ultimo, adesso)}`];
  if (giro.prossimo) pezzi.push(`prossimo ${traBreve(giro.prossimo, adesso)}`);
  return pezzi.join(' · ');
}

/** Una riga sullo stato del cervello (la sessione che esegue gli ordini liberi). Vuota se il server non lo dice. */
function statoCervello(dati) {
  const c = dati?.cervello;
  if (!c || typeof c !== 'object') return '';
  if (!c.acceso) return 'cervello spento · la chat interroga la memoria';
  const n = finito(c.inCoda) ? c.inCoda : 0;
  return n > 0 ? `cervello acceso · ${n} ${plurale(n, 'ordine', 'ordini')} in coda` : 'cervello acceso · prende gli ordini dalla chat';
}

function avvisiGiro(dati) {
  const righe = [];
  if (dati?.sbk && dati.sbk.ok === false) {
    righe.push('SBK non risponde' + (testo(dati.sbk.errore) ? ': ' + dati.sbk.errore : '.'));
  }
  for (const e of elenco(dati?.giro?.errori)) if (testo(e)) righe.push(testo(e));
  if (!righe.length) return '';
  return `<div class="avviso" role="alert" data-k="avviso">${icona('avviso')}<ul>` +
    righe.map((r) => `<li>${esc(r)}</li>`).join('') + '</ul></div>';
}

/** La barra: nome, viste con contatore, stato del giro. `vista` è l'id della vista attiva. */
export function barra(dati, adesso, vista = 'oggi', ui = null) {
  const u = uiPiena(ui);
  const numeri = contatori(dati, adesso);
  const nome = testo(dati?.nome) || 'Jarvis';
  const voci = VISTE.map((v) => {
    const n = numeri[v.id] || 0;
    const attiva = v.id === vista;
    return `<li class="voce-${v.id}"><a class="voce" href="#${v.id}"${attiva ? ' aria-current="page"' : ''}>` +
      `${icona(v.icona)}<span class="voce-nome">${esc(v.nome)}</span>` +
      (n ? `<span class="conta num" aria-label="${n} ${plurale(n, 'elemento', 'elementi')}">${n}</span>` : '') +
      '</a></li>';
  }).join('');
  const inCorso = Boolean(dati?.giro?.inCorso) || Boolean(u.inCorso.giro);
  return '<div class="marca"><span class="marca-segno" aria-hidden="true"></span><div class="marca-testo">' +
    `<strong class="marca-nome">${esc(nome)}</strong>` +
    (dati?.sbk?.finto ? '<span class="etichetta etichetta-esempio" data-k="esempio">dati di esempio</span>' : '') +
    '</div></div>' +
    `<ul class="voci" role="list">${voci}</ul>` +
    '<div class="giro">' +
    `<p class="giro-stato${inCorso ? ' giro-attivo' : ''}" data-k="stato">${esc(statoGiro(dati, adesso))}</p>` +
    (statoCervello(dati)
      ? `<p class="giro-stato${dati.cervello.acceso ? ' giro-attivo' : ''}" data-k="cervello">${esc(statoCervello(dati))}</p>`
      : '') +
    avvisiGiro(dati) +
    bottone({ azione: 'giro', etichetta: inCorso ? 'Sto facendo il giro…' : 'Fai un giro adesso', icona: 'giro',
      classe: 'bottone-largo', fermo: inCorso }) +
    errore(u, 'giro') +
    '</div>';
}

// ───────────────────────────── vista Oggi ─────────────────────────────

function schedaPartecipante(p, adesso) {
  const nome = nomeDi(p);
  const sotto = [testo(p?.azienda), testo(p?.ruolo)].filter(Boolean).map(esc).join(' · ');
  const numeri = [];
  if (finito(p?.punteggio)) numeri.push(`punteggio <span class="num">${esc(numero(p.punteggio))}</span>`);
  if (testo(p?.ultimoContatto)) numeri.push(`ultimo contatto ${esc(giorniFa(p.ultimoContatto, adesso))}`);
  const promesse = elenco(p?.promesse).filter((x) => testo(x));
  return `<a class="partecipante" href="${esc(hrefPersona(nome))}" data-k="${esc(nome)}">${tondino(nome)}` +
    '<div class="partecipante-corpo">' +
    `<div class="partecipante-nome">${esc(nome)}</div>` +
    (sotto ? `<div class="partecipante-sotto">${sotto}</div>` : '') +
    (numeri.length ? `<div class="partecipante-dati">${numeri.join(' · ')}</div>` : '') +
    (promesse.length
      ? `<div class="partecipante-promesse"><span class="mini-titolo">Promesse aperte</span><ul>` +
        promesse.map((x) => `<li>${esc(x)}</li>`).join('') + '</ul></div>'
      : '') +
    '</div></a>';
}

function schedaRiunione({ riunione, minuti }, adesso) {
  const quando = [`<span class="riunione-tra${minuti <= 0 ? ' in-corso' : ''}">${esc(traQuanto(riunione.inizio, adesso))}</span>`,
    `<span class="num">${esc(fascia(riunione.inizio, riunione.minuti))}</span>`];
  if (testo(riunione.argomento)) quando.push(esc(riunione.argomento));
  const brief = riunione.brief;
  let corpo;
  if (!brief) {
    const nomi = elenco(riunione.partecipanti).map((p) => linkPersona(nomeDi(p), 'nome')).filter(Boolean).join(', ');
    corpo = '<p class="attesa" data-k="attesa"><span class="puntini" aria-hidden="true"><i></i><i></i><i></i></span>' +
      'Sto preparando il brief…</p>' + (nomi ? `<p class="discreto" data-k="con">Con ${nomi}</p>` : '');
  } else {
    const partecipanti = elenco(brief.partecipanti).map((p) => schedaPartecipante(p, adesso)).join('');
    const punti = brief.punti && testo(brief.punti.risposta)
      ? `<p class="testo-sbk" lang="en">${esc(brief.punti.risposta)}</p>${fonti(brief.punti.fonti)}`
      : '<p class="discreto">In memoria non ci sono punti aperti per questa riunione.</p>';
    corpo = (partecipanti ? `<div class="partecipanti" data-k="partecipanti">${partecipanti}</div>` : '') +
      `<div class="punti" data-k="punti"><h4 class="mini-titolo">Punti aperti</h4>${punti}</div>` +
      (brief.preparato ? `<p class="discreto piede" data-k="piede">brief preparato ${esc(tempoFa(brief.preparato, adesso))}</p>` : '');
  }
  return `<article class="scheda riunione" id="${esc(idDom('riunione', riunione.id))}" data-k="${esc(riunione.id)}">` +
    `<header class="riunione-testa">${icona('orologio')}<div><h3>${esc(riunione.titolo)}</h3>` +
    `<p class="riunione-quando">${quando.join(' · ')}</p></div></header>${corpo}</article>`;
}

function rigaPiuTardi({ riunione }, adesso, soglia) {
  const giorno = giornoDi(riunione.inizio);
  const oggi = giorno === giornoDi(adesso);
  const quando = (oggi ? '' : giorniFa(giorno, adesso) + ' ') + ora(riunione.inizio);
  const nomi = elenco(riunione.partecipanti).map(nomeDi).filter(Boolean).join(', ');
  const nota = riunione.brief ? 'brief pronto' : `il brief arriva ${soglia} minuti prima`;
  return `<li class="tardi" id="${esc(idDom('riunione', riunione.id))}" data-k="${esc(riunione.id)}">` +
    `<span class="tardi-ora num">${esc(quando)}</span>` +
    `<span class="tardi-corpo"><span class="tardi-titolo">${esc(riunione.titolo)}</span>` +
    (nomi ? `<span class="discreto">${esc(nomi)}</span>` : '') + '</span>' +
    `<span class="tardi-nota discreto">${esc(nota)}</span></li>`;
}

function schedaDecisione(d, ui) {
  const chiave = 'decisione:' + d.id;
  const fermo = Boolean(ui.inCorso[chiave]);
  const persona = nomeDi(d.persona);
  return `<article class="scheda decisione" data-k="${esc(d.id)}">` +
    `<p class="decisione-domanda">${esc(d.domanda)}</p>` +
    (testo(d.dettaglio) ? `<p class="decisione-dettaglio">${esc(d.dettaglio)}</p>` : '') +
    '<div class="azioni">' +
    bottone({ azione: 'decisione-si', id: d.id, etichetta: 'Sì', icona: 'spunta', classe: 'bottone-pieno', fermo,
      dati: { risposta: 'si' } }) +
    bottone({ azione: 'decisione-no', id: d.id, etichetta: 'No', icona: 'chiudi', fermo, dati: { risposta: 'no' } }) +
    (persona ? `<a class="collegamento" data-k="scheda" href="${esc(hrefPersona(persona))}">Apri la scheda di ${esc(persona)}</a>` : '') +
    '</div>' + errore(ui, chiave) + '</article>';
}

function sezioneGiorno(giorno, dati, adesso) {
  if (!giorno) {
    const primoGiro = !dati?.giro?.ultimo;
    return sezione('Il giorno', primoGiro
      ? vuoto('Sto facendo il primo giro…', 'Chiedo a SBK il brief di oggi, le email da rispondere, i task e chi si sta raffreddando.', true)
      : vuoto('Il brief di oggi non è ancora arrivato.', 'Lo richiedo al prossimo giro.'), 'giorno');
  }
  const blocchi = elenco(giorno.sezioni).filter((s) => s && elenco(s.voci).length).map((s) => {
    const urgente = s.chiave === 'urgente';
    const titolo = TITOLI_GIORNO[s.chiave] || testo(s.titolo) || 'Altro';
    const voci = elenco(s.voci).map((v) =>
      `<li class="voce-giorno${urgente ? ' urgente' : ''}">` +
      (urgente ? `<span class="segno-urgente">${icona('avviso', 'Urgente')}</span>` : '') +
      '<div class="voce-giorno-corpo">' +
      (testo(v?.titolo) ? `<h4>${esc(v.titolo)}</h4>` : '') +
      (testo(v?.testo) ? `<p class="testo-sbk" lang="en">${esc(v.testo)}</p>` : '') +
      (testo(v?.azione) ? `<p class="da-fare"><span class="da-fare-etichetta">Da fare:</span> <span lang="en">${esc(v.azione)}</span></p>` : '') +
      '</div></li>').join('');
    return `<div class="giorno-blocco${urgente ? ' giorno-urgente' : ''}" data-k="${esc(s.chiave)}:${esc(titolo)}">` +
      `<h3 class="mini-titolo">${esc(titolo)}</h3><ul class="voci-giorno">${voci}</ul></div>`;
  }).join('');
  const aggiornato = giorno.aggiornato ? ` · aggiornato ${tempoFa(giorno.aggiornato, adesso)}` : '';
  return sezione('Il giorno',
    `<p class="giorno-data"><span class="giorno-data-nome">${esc(dataLunga(giorno.data))}</span>` +
    `<span class="discreto">${esc(aggiornato)}</span></p>` +
    (testo(giorno.sintesi) ? `<p class="sintesi" lang="en">${esc(giorno.sintesi)}</p>` : '') + blocchi, 'giorno');
}

function sezioneRaffreddano(raffreddamento) {
  if (!raffreddamento) return '';
  const righe = elenco(raffreddamento.righe).filter(Boolean);
  if (!righe.length) return sezione('Si raffreddano', '<p class="discreto">Nessuna relazione si sta raffreddando.</p>', 'raffreddano');
  const voci = righe.map((r) => {
    const livello = LIVELLI[r.livello] ? r.livello : 'tiepido';
    const parola = LIVELLI[r.livello] || testo(r.stato) || 'da seguire';
    const cerchia = CERCHIE[testo(r.cerchia).toLowerCase()] || testo(r.cerchia);
    const rapporto = finito(r.rapporto) ? r.rapporto : 0;
    return `<li class="raffredda livello-${livello}" data-k="${esc(r.nome)}">` +
      `<div class="raffredda-chi">${linkPersona(r.nome)}` +
      (cerchia ? `<span class="discreto">${esc(cerchia)}</span>` : '') + '</div>' +
      `<div class="raffredda-misura"><span class="misura misura-ritmo" aria-hidden="true">` +
      `<span class="misura-piena ${classeLarghezza((rapporto / 3) * 100)}"></span></span>` +
      `<span class="raffredda-testo"><span class="num">${esc(numero(rapporto))}</span> volte il suo ritmo</span></div>` +
      `<span class="pillola pillola-${livello}">${esc(parola)}</span></li>`;
  }).join('');
  const avvisi = raffreddamento.avvisi;
  const piede = avvisi && finito(avvisi.fatti) && finito(avvisi.massimo)
    ? `<p class="discreto piede">${avvisi.fatti} ${plurale(avvisi.fatti, 'avviso', 'avvisi')} oggi su ${avvisi.massimo} al massimo</p>`
    : '';
  return sezione('Si raffreddano', `<ul class="raffreddano">${voci}</ul>${piede}`, 'raffreddano');
}

/** La vista «Oggi»: tra poco, da decidere, il giorno, si raffreddano. */
export function vistaOggi(dati, adesso, ui = null) {
  const u = uiPiena(ui);
  const { traPoco, piuTardi, soglia } = riunioniVicine(dati, adesso);
  const decisioni = elenco(dati?.decisioni).filter((d) => d && d.stato !== 'si' && d.stato !== 'no');
  return testata('Oggi', dataLunga(giornoDi(adesso))) +
    (traPoco.length ? sezione('Tra poco', traPoco.map((r) => schedaRiunione(r, adesso)).join(''), 'trapoco') : '') +
    (piuTardi.length
      ? sezione('Più tardi', `<ul class="tardi-elenco">${piuTardi.map((r) => rigaPiuTardi(r, adesso, soglia)).join('')}</ul>`, 'piutardi')
      : '') +
    (decisioni.length ? sezione('Da decidere', decisioni.map((d) => schedaDecisione(d, u)).join(''), 'decidere') : '') +
    sezioneGiorno(dati?.giorno, dati, adesso) +
    sezioneRaffreddano(dati?.raffreddamento);
}

// ───────────────────────────── vista Da rispondere ─────────────────────────────

/** Il testo che si vede nella casella di una bozza: quello che la persona sta scrivendo, o quello del server. */
export function testoBozza(bozza, ui = null) {
  const locale = ui?.testi?.[bozza?.id];
  return typeof locale === 'string' ? locale : testo(bozza?.testo);
}

function schedaBozza(b, adesso, ui) {
  const chiave = 'bozza:' + b.id;
  const fermo = Boolean(ui.inCorso[chiave]);
  const nome = nomeDi(b.persona);
  const corrente = testoBozza(b, ui);
  const daSalvare = aCapo(corrente) !== aCapo(b.testo);
  const diversaDaSbk = Boolean(b.modificata) || aCapo(corrente) !== aCapo(b.testoSbk);
  const motivo = b.motivo === 'riallaccio'
    ? '<span class="pillola pillola-accento">Per riallacciare</span>'
    : `<span class="bozza-ricevuta">Risponde a <strong lang="en">${esc(b.oggettoRicevuto || b.oggetto)}</strong>` +
      (testo(b.ricevuta) ? ` · ricevuta ${esc(giorniFa(b.ricevuta, adesso))}` : '') + '</span>';
  const sotto = rigaPersona(b.persona, adesso);
  const idCasella = idDom('testo', b.id);
  const fondata = finito(b.fondataSu)
    ? `fondata su ${b.fondataSu} ${plurale(b.fondataSu, 'messaggio', 'messaggi')}`
    : 'bozza di SBK';
  const nota = daSalvare ? 'modifiche non salvate' : b.modificata ? 'modificata da te' : '';
  return `<article class="scheda bozza" id="${esc(idDom('bozza', b.id))}" data-k="${esc(b.id)}">` +
    `<header class="bozza-testa">${tondino(nome)}<div class="bozza-chi">${linkPersona(nome)}` +
    (sotto ? `<p class="sotto">${sotto}</p>` : '') + `</div><div class="bozza-motivo">${motivo}</div></header>` +
    '<dl class="campi">' +
    `<div><dt>A</dt><dd>${esc(b.a)}</dd></div>` +
    `<div><dt>Oggetto</dt><dd lang="en">${esc(b.oggetto)}</dd></div></dl>` +
    `<label class="solo-lettori" for="${esc(idCasella)}">Testo della bozza per ${esc(nome)}</label>` +
    `<textarea class="bozza-testo" id="${esc(idCasella)}" data-bozza="${esc(b.id)}" rows="9" maxlength="8000" ` +
    `spellcheck="true" lang="en">\n${esc(corrente)}</textarea>` +
    `<p class="discreto bozza-nota"><span>${esc(fondata)}</span>` +
    (nota ? `<span class="bozza-cambiata" data-k="nota">${esc(nota)}</span>` : '') + '</p>' +
    '<div class="azioni">' +
    (daSalvare ? bottone({ azione: 'bozza-salva', id: b.id, etichetta: 'Salva', icona: 'salva', classe: 'bottone-pieno', fermo }) : '') +
    bottone({ azione: 'bozza-copia', id: b.id, etichetta: ui.copiate[b.id] ? 'Copiata' : 'Copia',
      icona: ui.copiate[b.id] ? 'spunta' : 'copia', classe: ui.copiate[b.id] ? 'bottone-ok' : '' }) +
    `<a class="bottone" data-k="posta" href="${esc(mailto(b.a, b.oggetto, corrente))}">${icona('apri')}<span>Apri nella posta</span></a>` +
    bottone({ azione: 'bozza-inviata', id: b.id, etichetta: "L'ho inviata", icona: 'spunta', fermo }) +
    bottone({ azione: 'bozza-scarta', id: b.id, etichetta: 'Scarta', icona: 'chiudi', classe: 'bottone-quieto', fermo }) +
    (diversaDaSbk
      ? bottone({ azione: 'bozza-ripristina', id: b.id, etichetta: 'Torna alla bozza di SBK', icona: 'indietro',
        classe: 'bottone-quieto', fermo })
      : '') +
    '</div>' + errore(ui, chiave) + '</article>';
}

function rigaBozzaChiusa(b, adesso) {
  const inviata = b.stato === 'inviata';
  return `<li class="chiusa" data-k="${esc(b.id)}">` +
    `<span class="pillola ${inviata ? 'pillola-stabile' : 'pillola-spenta'}">${inviata ? 'inviata da te' : 'scartata'}</span>` +
    `<span class="chiusa-corpo">${linkPersona(nomeDi(b.persona))}<span class="discreto" lang="en">${esc(b.oggetto)}</span></span>` +
    (b.aggiornata ? `<span class="discreto num">${esc(oraMessaggio(b.aggiornata, adesso))}</span>` : '') + '</li>';
}

/** La vista «Da rispondere»: le bozze pronte da leggere e mandare; in fondo quelle chiuse oggi. */
export function vistaRispondere(dati, adesso, ui = null) {
  const u = uiPiena(ui);
  const bozze = elenco(dati?.bozze).filter(Boolean);
  const pronte = bozze.filter((b) => b.stato === 'pronta');
  const chiuse = bozze.filter((b) => b.stato === 'inviata' || b.stato === 'scartata');
  return testata('Da rispondere', pronte.length ? `${pronte.length} ${plurale(pronte.length, 'bozza pronta', 'bozze pronte')}` : '') +
    `<p class="nota-fissa" data-k="nota">${icona('scudo')}<span>Jarvis non invia mai niente: le bozze le mandi tu.</span></p>` +
    (pronte.length
      ? `<div class="bozze" data-k="bozze">${pronte.map((b) => schedaBozza(b, adesso, u)).join('')}</div>`
      : vuoto('Nessuna risposta in sospeso.', 'Quando arriva un\'email che aspetta una tua risposta, la bozza compare qui.')) +
    (chiuse.length
      ? `<details class="ripiegate" data-k="chiuse"><summary>Inviate e scartate oggi <span class="conta num">${chiuse.length}</span></summary>` +
        `<ul class="chiuse">${chiuse.map((b) => rigaBozzaChiusa(b, adesso)).join('')}</ul></details>`
      : '');
}

// ───────────────────────────── vista Task ─────────────────────────────

function rigaTask(t, adesso, ui) {
  const aperto = contiene(ui.aperti, t.id);
  const chiave = 'task:' + t.id;
  const fermo = Boolean(ui.inCorso[chiave]);
  const classeStato = STATI_TASK[t.stato] || 'dafare';
  const fatto = t.stato === 'fatto';
  const persona = nomeDi(t.persona);
  const idCorpo = idDom('task-corpo', t.id);
  const etichette = [
    `<span class="etichetta etichetta-fonte fonte-${t.fonte === 'manager' ? 'manager' : 'sbk'}">` +
      `${esc(t.fonte === 'manager' ? testo(t.codice) || 'Task manager' : 'SBK')}</span>`,
  ];
  if (testo(t.tipoEtichetta)) etichette.push(`<span class="etichetta">${esc(t.tipoEtichetta)}</span>`);
  if (testo(t.quadrante) || finito(t.punteggio)) {
    const q = /^Q[1-4]$/.test(testo(t.quadrante)) ? t.quadrante.toLowerCase() : 'qx';
    const pezzi = [testo(t.quadrante), finito(t.punteggio) ? numero(t.punteggio) : ''].filter(Boolean);
    etichette.push(`<span class="etichetta quadrante quadrante-${q} num">${esc(pezzi.join(' · '))}</span>`);
  }
  const coda = [];
  if (testo(t.scadenza)) {
    const scaduto = !fatto && /^scadut/.test(scadenzaTesto(t.scadenza, adesso));
    coda.push(`<span class="task-scadenza${scaduto ? ' scaduta' : ''}">${esc(scadenzaTesto(t.scadenza, adesso))}</span>`);
  }
  if (persona) coda.push(`<span class="task-persona">${esc(persona)}</span>`);

  let corpo = '';
  if (aperto) {
    const punto = t.punto && testo(t.punto.testo)
      ? `${esc(t.punto.testo)}` +
        (t.punto.quando ? ` <span class="discreto">· aggiornato ${esc(tempoFa(t.punto.quando, adesso))}</span>` : '')
      : '<span class="discreto">Non ancora iniziato</span>';
    const azioni = [];
    if (t.collegato && testo(t.collegato.tipo)) {
      azioni.push(`<a class="bottone" data-k="collegato" href="${esc(hrefRif(t.collegato))}">${icona('freccia')}` +
        `<span>${esc(etichettaRif(t.collegato))}</span></a>`);
    }
    if (persona && t.collegato?.tipo !== 'persona') {
      azioni.push(`<a class="collegamento" data-k="scheda" href="${esc(hrefPersona(persona))}">Apri la scheda di ${esc(persona)}</a>`);
    }
    corpo = `<div class="task-corpo" id="${esc(idCorpo)}" data-k="corpo">` +
      '<dl class="task-dettagli">' +
      `<div><dt>Scopo</dt><dd>${esc(t.scopo) || '<span class="discreto">Non indicato</span>'}</dd></div>` +
      `<div><dt>Metodo</dt><dd>${esc(t.metodo) || '<span class="discreto">Non indicato</span>'}</dd></div>` +
      `<div><dt>A che punto è</dt><dd>${punto}</dd></div>` +
      (testo(t.perche) ? `<div><dt>Perché, secondo SBK</dt><dd lang="en">${esc(t.perche)}</dd></div>` : '') +
      '</dl><div class="azioni">' +
      (fatto
        ? bottone({ azione: 'task-riapri', id: t.id, etichetta: 'Riapri', icona: 'indietro', fermo })
        : bottone({ azione: 'task-fatto', id: t.id, etichetta: 'Fatto', icona: 'spunta', classe: 'bottone-pieno', fermo })) +
      azioni.join('') + '</div>' + errore(ui, chiave) + '</div>';
  }
  return `<li class="task stato-${classeStato}${aperto ? ' aperto' : ''}" id="${esc(idDom('task', t.id))}" data-k="${esc(t.id)}">` +
    `<button type="button" class="task-riga" data-k="riga" data-azione="task-apri" data-id="${esc(t.id)}" ` +
    `aria-expanded="${aperto ? 'true' : 'false'}"${aperto ? ` aria-controls="${esc(idCorpo)}"` : ''}>` +
    `<span class="task-stato"><span class="pallino pallino-${classeStato}" aria-hidden="true"></span>${esc(t.stato)}</span>` +
    `<span class="task-centro"><span class="task-titolo">${esc(t.titolo)}</span>` +
    `<span class="task-meta">${etichette.join('')}${coda.join('')}</span></span>` +
    `<span class="task-freccia">${icona('freccia')}</span></button>${corpo}</li>`;
}

/** La vista «Task»: l'elenco unico con i filtri; le righe in `ui.aperti` mostrano scopo, metodo e punto. */
export function vistaTask(dati, adesso, ui = null) {
  const u = uiPiena(ui);
  const filtro = FILTRI_TASK.some((f) => f.id === u.filtro) ? u.filtro : 'tutti';
  const tutti = elenco(dati?.task).filter(Boolean);
  const filtri = FILTRI_TASK.map((f) => {
    const n = filtraTask(tutti, f.id).length;
    return `<button type="button" class="filtro" data-k="${f.id}" data-azione="task-filtro" data-filtro="${f.id}" ` +
      `aria-pressed="${f.id === filtro ? 'true' : 'false'}">${esc(f.nome)}<span class="conta num">${n}</span></button>`;
  }).join('');
  const visibili = filtraTask(tutti, filtro);
  const aperti = tutti.filter((t) => t.stato !== 'fatto').length;
  let corpo;
  if (!tutti.length) {
    corpo = vuoto('Nessun task per ora.', 'I task arrivano da SBK e dal task manager a ogni giro.');
  } else if (!visibili.length) {
    corpo = vuoto('Nessun task con questo filtro.');
  } else {
    corpo = `<ul class="task-elenco" data-k="elenco">${visibili.map((t) => rigaTask(t, adesso, u)).join('')}</ul>`;
  }
  return testata('Task', tutti.length ? `${aperti} ${plurale(aperti, 'aperto', 'aperti')} su ${tutti.length}` : '') +
    `<div class="filtri" role="group" aria-label="Filtra i task" data-k="filtri">${filtri}</div>${corpo}`;
}

// ───────────────────────────── vista Persone ─────────────────────────────

function ordinaPersone(persone) {
  return elenco(persone).filter((p) => p && testo(p.nome)).slice().sort((a, b) =>
    (finito(b.punteggio) ? b.punteggio : -1) - (finito(a.punteggio) ? a.punteggio : -1) ||
    testo(a.nome).localeCompare(testo(b.nome), 'it'));
}

function elencoPersone(dati, ui, scelto) {
  const cerca = testo(ui.cerca).trim().toLowerCase();
  const tutte = ordinaPersone(dati?.persone);
  const visibili = cerca
    ? tutte.filter((p) => (testo(p.nome) + ' ' + testo(p.azienda) + ' ' + testo(p.email)).toLowerCase().includes(cerca))
    : tutte;
  const righe = visibili.map((p) => {
    const attuale = scelto && testo(p.nome).toLowerCase() === scelto.toLowerCase();
    return `<li data-k="${esc(p.nome)}"><a class="persona-riga" href="${esc(hrefPersona(p.nome))}"${attuale ? ' aria-current="true"' : ''}>` +
      `${tondino(p.nome)}<span class="persona-riga-corpo"><span class="persona-riga-nome">${esc(p.nome)}</span>` +
      (testo(p.azienda) ? `<span class="discreto">${esc(p.azienda)}</span>` : '') + '</span>' +
      (finito(p.punteggio) ? `<span class="punteggio num">${esc(numero(p.punteggio, 0))}</span>` : '') + '</a></li>';
  }).join('');
  let sotto;
  if (righe) sotto = `<ul class="persone-lista" data-k="lista">${righe}</ul>`;
  else if (cerca) sotto = '<p class="discreto persone-nota" data-k="nota">Nessuna fra le persone già note. Premi Invio per chiederla a SBK.</p>';
  else sotto = '<p class="discreto persone-nota" data-k="nota">Ancora nessuna scheda. Cerca una persona per nome.</p>';
  return '<div class="persone-elenco">' +
    '<div class="cerca" data-k="cerca"><label class="solo-lettori" for="cerca-persona">Cerca una persona</label>' +
    `${icona('cerca')}<input type="search" id="cerca-persona" class="cerca-casella" placeholder="Cerca una persona…" ` +
    `autocomplete="off" spellcheck="false" maxlength="120" data-libero="" value="${esc(ui.cerca)}"></div>` +
    '<p class="discreto cerca-aiuto" data-k="aiuto">Invio chiede la scheda a SBK</p>' + sotto + '</div>';
}

function bloccoStoria(titolo, corpo, chiave) {
  return `<section class="blocco" data-k="${chiave}"><h3 class="titolo-sezione">${esc(titolo)}</h3>${corpo}</section>`;
}

function storiaPersona(storia) {
  if (!storia) return '<p class="discreto" data-k="senza-storia">SBK non ha ancora una storia per questa persona.</p>';
  const pezzi = [];
  const ruoli = elenco(storia.ruoli).filter((r) => r && testo(r.valore));
  if (ruoli.length) {
    const righe = ruoli.map((r) => {
      const sostituito = Boolean(testo(r.a) || testo(r.sostituitoDa));
      const dettagli = [];
      if (sostituito && testo(r.a)) dettagli.push(`fino al ${dataBreve(r.a)}`);
      if (!sostituito && testo(r.da)) dettagli.push(`dal ${dataBreve(r.da)}`);
      if (sostituito && testo(r.sostituitoDa)) dettagli.push(`sostituito da ${r.sostituitoDa}`);
      if (testo(r.fonte)) dettagli.push(`fonte: ${r.fonte}`);
      if (finito(r.affidabilita)) dettagli.push(`affidabilità ${Math.round(r.affidabilita * 100)}%`);
      const valore = sostituito ? `<s class="ruolo-valore">${esc(r.valore)}</s>` : `<strong class="ruolo-valore">${esc(r.valore)}</strong>`;
      return `<li class="ruolo ${sostituito ? 'ruolo-passato' : 'ruolo-attuale'}">` +
        `<span class="ruolo-riga">${valore}${testo(r.azienda) ? `<span class="ruolo-azienda">${esc(r.azienda)}</span>` : ''}` +
        (sostituito ? '' : '<span class="pillola pillola-accento">attuale</span>') + '</span>' +
        (dettagli.length ? `<span class="discreto">${esc(dettagli.join(' · '))}</span>` : '') + '</li>';
    }).join('');
    pezzi.push(bloccoStoria('Ruoli nel tempo', `<ul class="ruoli">${righe}</ul>`, 'ruoli'));
  }
  const promesse = elenco(storia.promesse).filter((p) => p && p.aperta !== false && testo(p.testo));
  if (promesse.length) {
    const righe = promesse.map((p) => {
      const dettagli = [];
      if (testo(p.di)) dettagli.push(`di ${p.di}`);
      if (testo(p.scadenza)) dettagli.push(`entro ${dataBreve(p.scadenza)}`);
      if (testo(p.fonte)) dettagli.push(`fonte: ${p.fonte}`);
      return `<li class="promessa"><span lang="en">${esc(p.testo)}</span>` +
        (dettagli.length ? `<span class="discreto">${esc(dettagli.join(' · '))}</span>` : '') +
        (testo(p.citazione) ? `<q class="citazione" lang="en">${esc(p.citazione)}</q>` : '') + '</li>';
    }).join('');
    pezzi.push(bloccoStoria('Promesse aperte', `<ul class="promesse">${righe}</ul>`, 'promesse'));
  }
  const contatti = elenco(storia.contatti).filter(Boolean);
  if (contatti.length) {
    const righe = contatti.map((c) =>
      `<li class="contatto"><span class="num contatto-data">${esc(dataBreve(c.quando))}</span>` +
      `<span class="etichetta">${esc(c.fonte)}</span><span class="contatto-titolo" lang="en">${esc(c.titolo)}</span></li>`).join('');
    pezzi.push(bloccoStoria('Ultimi contatti', `<ul class="contatti">${righe}</ul>`, 'contatti'));
  }
  const grezze = elenco(storia.settimane).map((n) => (finito(n) ? n : 0)).slice(-18);
  if (grezze.length) {
    const settimane = [...Array(18 - grezze.length).fill(0), ...grezze];
    const totale = settimane.reduce((s, n) => s + n, 0);
    const celle = settimane.map((n) => `<span class="cella l${livelloSettimana(n)}"></span>`).join('');
    pezzi.push(bloccoStoria('Ultime 18 settimane',
      `<div class="settimane" role="img" aria-label="${totale} ${plurale(totale, 'contatto', 'contatti')} nelle ultime 18 settimane">${celle}</div>` +
      '<p class="discreto legenda"><span>18 settimane fa</span><span class="legenda-scala" aria-hidden="true">meno' +
      '<span class="cella l0"></span><span class="cella l1"></span><span class="cella l2"></span><span class="cella l3"></span>più</span>' +
      '<span>questa settimana</span></p>', 'settimane'));
  }
  return pezzi.join('') || '<p class="discreto" data-k="senza-storia">SBK non ha ancora una storia per questa persona.</p>';
}

function collegatiPersona(collegati, dati, adesso) {
  const righe = [];
  for (const id of elenco(collegati?.bozze)) {
    const b = elenco(dati?.bozze).find((x) => x?.id === id);
    righe.push(`<li><a class="collegato" href="${esc(hrefRif({ tipo: 'bozza', id }))}"><span class="etichetta">Bozza</span>` +
      `<span lang="en">${esc(b ? b.oggetto : 'Bozza di risposta')}</span></a></li>`);
  }
  for (const id of elenco(collegati?.task)) {
    const t = elenco(dati?.task).find((x) => x?.id === id);
    righe.push(`<li><a class="collegato" href="${esc(hrefRif({ tipo: 'task', id }))}"><span class="etichetta">Task</span>` +
      `<span>${esc(t ? t.titolo : 'Task')}</span>${t ? `<span class="discreto">${esc(t.stato)}</span>` : ''}</a></li>`);
  }
  for (const id of elenco(collegati?.riunioni)) {
    const r = elenco(dati?.riunioni).find((x) => x?.id === id);
    righe.push(`<li><a class="collegato" href="${esc(hrefRif({ tipo: 'riunione', id }))}"><span class="etichetta">Riunione</span>` +
      `<span>${esc(r ? r.titolo : 'Riunione')}</span>` +
      (r ? `<span class="discreto num">${esc(traQuanto(r.inizio, adesso))} · ${esc(fascia(r.inizio, r.minuti))}</span>` : '') + '</a></li>');
  }
  return righe.length ? bloccoStoria('Collegati', `<ul class="collegati">${righe.join('')}</ul>`, 'collegati') : '';
}

/** La scheda completa di una persona (Persona del contratto) con i suoi collegati. */
export function schedaPersona(persona, collegati, dati, adesso) {
  const p = persona || {};
  const punteggio = finito(p.punteggio) ? p.punteggio : null;
  const conteggi = elenco(p.conteggi).filter((c) => c && finito(c.numero)).map((c) =>
    `<li class="conteggio"><span class="conteggio-numero num">${esc(numero(c.numero, 0))}</span>` +
    `<span class="conteggio-etichetta" lang="en">${esc([testo(c.etichetta), testo(c.unita)].filter(Boolean).join(' · '))}</span></li>`).join('');
  const alias = elenco(p.alias).filter((a) => testo(a)).map((a) => `<li class="etichetta">${esc(a)}</li>`).join('');
  const cerchia = testo(p.storia?.cerchia);
  const sotto = [testo(p.azienda), cerchia ? CERCHIE[cerchia.toLowerCase()] || cerchia : ''].filter(Boolean).map(esc).join(' · ');
  return `<article class="scheda scheda-persona" data-k="${esc(p.nome)}">` +
    `<header class="persona-testa">${tondino(p.nome, 'iniziali-grandi')}` +
    `<div class="persona-chi"><h2>${esc(p.nome)}</h2>` +
    (sotto ? `<p class="sotto">${sotto}</p>` : '') +
    (testo(p.email) ? `<p class="sotto"><a class="collegamento" href="${esc(mailto(p.email, '', ''))}">${esc(p.email)}</a></p>` : '') +
    '</div>' +
    (punteggio === null ? '' :
      `<div class="punteggio-grande"><span class="punteggio-numero num">${esc(numero(punteggio))}</span>` +
      '<span class="discreto">punteggio su 100</span>' +
      `<span class="misura" role="img" aria-label="Punteggio ${esc(numero(punteggio))} su 100"><span class="misura-piena ${classeLarghezza(punteggio)}"></span></span></div>`) +
    '</header>' +
    (testo(p.ultimoContatto)
      ? `<p class="persona-ultimo" data-k="ultimo">Ultimo contatto: <strong>${esc(giorniFa(p.ultimoContatto, adesso))}</strong>` +
        ` <span class="discreto">(${esc(dataLunga(p.ultimoContatto, true))})</span></p>`
      : '') +
    (conteggi ? `<ul class="conteggi" data-k="conteggi">${conteggi}</ul>` : '') +
    (alias ? `<div class="alias" data-k="alias"><span class="mini-titolo">Alias</span><ul>${alias}</ul></div>` : '') +
    storiaPersona(p.storia) + collegatiPersona(collegati, dati, adesso) + '</article>';
}

/** La vista «Persone»: a sinistra ricerca ed elenco, a destra la scheda scelta (`ui.scheda`). */
export function vistaPersone(dati, adesso, ui = null) {
  const u = uiPiena(ui);
  const s = u.scheda;
  const nome = testo(s?.nome);
  let destra;
  if (!s) {
    destra = vuoto('Scegli una persona dall\'elenco, oppure cercala per nome.',
      'La scheda arriva da SBK: punteggio, ruoli nel tempo, promesse aperte e ultimi contatti.');
  } else if (s.stato === 'ok' && s.persona) {
    destra = schedaPersona(s.persona, s.collegati, dati, adesso);
  } else if (s.stato === 'non-trovata') {
    destra = `<div class="vuoto" data-k="non-trovata"><p class="vuoto-titolo">SBK non conosce «${esc(nome)}».</p>` +
      '<p class="vuoto-sotto">Controlla come è scritto il nome, oppure prova con il suo indirizzo email.</p></div>';
  } else if (s.stato === 'sbk') {
    destra = `<div class="vuoto vuoto-guasto" data-k="sbk">${icona('avviso')}<p class="vuoto-titolo">SBK non risponde in questo momento.</p>` +
      `<p class="vuoto-sotto">La scheda di «${esc(nome)}» non si può leggere adesso. ${esc(s.errore)}</p>` +
      bottone({ azione: 'persona-riprova', id: nome, etichetta: 'Riprova', icona: 'giro' }) + '</div>';
  } else if (s.stato === 'errore') {
    destra = `<div class="vuoto vuoto-guasto" data-k="errore">${icona('avviso')}<p class="vuoto-titolo">Non riesco a leggere la scheda di «${esc(nome)}».</p>` +
      `<p class="vuoto-sotto">${esc(s.errore)}</p>` +
      bottone({ azione: 'persona-riprova', id: nome, etichetta: 'Riprova', icona: 'giro' }) + '</div>';
  } else {
    destra = `<div class="vuoto vuoto-attesa" data-k="carica"><span class="puntini" aria-hidden="true"><i></i><i></i><i></i></span>` +
      `<p class="vuoto-titolo">Chiedo a SBK la scheda di ${esc(nome)}…</p></div>`;
  }
  // Nell'elenco si segna la persona della scheda: col nome vero se SBK l'ha trovata (si può cercare anche per email).
  const scelta = s?.stato === 'ok' && testo(s.persona?.nome) ? s.persona.nome : nome;
  return testata('Persone') + `<div class="persone" data-k="persone">${elencoPersone(dati, u, scelta)}` +
    `<div class="persona-scheda" data-k="scheda">${destra}</div></div>`;
}

// ───────────────────────────── chat ─────────────────────────────

function messaggio(m, adesso) {
  const chi = m.da === 'tu' ? 'tu' : m.da === 'sistema' ? 'sistema' : 'jarvis';
  const quando = m.quando ? `<time class="messaggio-ora num" datetime="${esc(m.quando)}">${esc(oraMessaggio(m.quando, adesso))}</time>` : '';
  if (chi === 'sistema') {
    return `<li class="messaggio da-sistema" data-k="${esc(m.id)}"><p class="messaggio-testo">${esc(m.testo)}</p>${quando}</li>`;
  }
  const rif = m.rif && testo(m.rif.tipo)
    ? `<a class="rif" href="${esc(hrefRif(m.rif))}">${esc(etichettaRif(m.rif))}${icona('freccia')}</a>`
    : '';
  return `<li class="messaggio da-${chi}" data-k="${esc(m.id)}">` +
    `<span class="solo-lettori">${chi === 'tu' ? 'Tu' : 'Jarvis'}:</span>` +
    `<div class="fumetto"><p class="messaggio-testo">${esc(m.testo)}</p>${fonti(m.fonti)}${rif}</div>${quando}</li>`;
}

/** I messaggi della chat (la casella per scrivere sta in index.html e non si ridisegna mai). */
export function vistaChat(dati, adesso) {
  const messaggi = elenco(dati?.chat).filter(Boolean);
  const lavora = (dati?.ordini?.aperti || 0) > 0;
  if (!messaggi.length && !lavora) {
    return '<div class="chat-vuota" data-k="vuota"><p>Scrivi qui sotto.</p>' +
      '<p class="discreto">Jarvis risponde dalla memoria di SBK e ti dice da dove viene ogni risposta.</p></div>';
  }
  return `<ol class="messaggi" data-k="messaggi">${messaggi.map((m) => messaggio(m, adesso)).join('')}` +
    (lavora
      ? '<li class="messaggio da-jarvis lavora" data-k="lavora"><div class="fumetto">' +
        '<span class="puntini" aria-hidden="true"><i></i><i></i><i></i></span><span>Jarvis sta lavorando…</span></div></li>'
      : '') + '</ol>';
}

// ───────────────────────────── la vista per nome ─────────────────────────────

/** L'HTML del contenuto centrale per una vista. «chat» non sta qui: ha la sua colonna (vistaChat). */
export function vista(nome, dati, adesso, ui = null) {
  switch (nome) {
    case 'rispondere': return vistaRispondere(dati, adesso, ui);
    case 'task': return vistaTask(dati, adesso, ui);
    case 'persone': return vistaPersone(dati, adesso, ui);
    default: return vistaOggi(dati, adesso, ui);
  }
}
