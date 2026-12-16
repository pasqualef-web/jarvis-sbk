// Viste del pannello di Jarvis SBK.
//
// Funzioni pure: dallo stato (la risposta di GET /api/tutto) danno stringhe HTML già protette.
// Qui non c'è DOM e non c'è rete: il file si importa dal browser (app.js) e da Node (le prove).
//
// Regole che valgono per ogni riga di HTML prodotta qui:
//   - ogni testo che arriva dai dati passa da esc();
//   - nessun attributo style, nessun gestore on…, nessun indirizzo che non cominci con # o mailto:;
//   - unica eccezione, i collegamenti verso fuori che arrivano dalle fonti: passano tutti da linkSicuro
//     (solo https) e da linkEsterno (sempre in un'altra scheda, con rel="noopener noreferrer");
//   - le dimensioni variabili sono classi (w-0 … w-100 a passi di 5, l0 … l3).
//
// Il parametro `ui` è lo stato locale della pagina (vedi uiVuota): filtri, righe aperte, testi in
// scrittura, errori delle azioni. `adesso` è un istante (millisecondi, ISO o Date).
//
// Come è fatta la pagina: una cosa importante per schermata. In cima sta solo quello che chiede una mossa
// alla persona; il resto è chiuso in un <details> e si apre con un clic (funziona senza codice, e lo stato
// aperto o chiuso lo tiene il browser). I testi lunghi si tagliano a poche righe con «mostra tutto».
//
// Due modalità (vedi modoDi e senzaSbk): «esempio», quella di sempre, e «vero», con i dati delle fonti
// della persona e senza SBK. Se il server non dice niente la pagina si comporta come in «esempio».

import {
  COLONNE, FORME, PALETTE, PROPOSTA, RIQUADRI, TEMI, caselleVuote, homePulita, nomeRiquadro, posiziona, svgForma,
} from './aspetto.js';
// «Come scrivo» sta in un file suo (scrivo.js), che prende da qui gli attrezzi comuni
import { cosaContaScrivo, proposteDaGuardare, vistaScrivo } from './scrivo.js';
// Slack con due strade («con Claude» e «con una chiave tua») sta in un file suo (connettori.js)
import { conDueStrade, githubConGh, notaSlackConClaude, notaStrumentoConClaude, schedaDueStrade, schedaGithub, sezioneAltriConnettori } from './connettori.js';
// «Cosa può fare» (permessi.js): gli interruttori della persona, solo con i dati veri
import { vistaPermessi } from './permessi.js';
// «Memoria SBK» (SBK incluso nell'assistente installato): la scheda in Collega e le frasi vere quando non ha ancora dati
import { fraseSbkSenzaDati, memoriaSbkDi, schedaMemoriaSbk } from './sbk.js';
// «Il tuo SBK, il tuo Jarvis, i tuoi md» (arrivi.js): la porta MCP, l'importazione dei md e la cassetta degli arrivi
import { arriviDi, bloccoTenuti, rigaCollegataDa, schedaArrivi } from './arrivi.js';
// «Su misura», lo strato personale, sta in un file suo (sumisura.js), come «Come scrivo»
import { contenutoRiquadroSuMisura, cosaContaSuMisura, proposteSuMisura, riquadriSuMisura, titoloRiquadroSuMisura, vistaSuMisura } from './sumisura.js';
// «Configurati da solo» e la barra del sync (configura.js): in alto nella barra mentre gira
import { barraSync, configuraDi, passoConfigura, schedaConfigura, vistaConfigura } from './configura.js';
// le immagini mandate in chat: le miniature nei messaggi
import { immaginiNelMessaggio } from './immagini-regole.js';
// «La barra rapida» in Personalizza, solo sul Mac (barra-sezione.js; i clic in barra-impostazioni.js)
import { sezioneBarraRapida } from './barra-sezione.js';

export const ACCENTO_BASE = '#22c55e';

export const VISTE = [
  { id: 'oggi', nome: 'Oggi', icona: 'oggi' },
  { id: 'rispondere', nome: 'Da rispondere', icona: 'posta' },
  { id: 'task', nome: 'Task', icona: 'task' },
  { id: 'persone', nome: 'Persone', icona: 'persone' },
  { id: 'rete', nome: 'Rete', icona: 'rete' },
  { id: 'chat', nome: 'Chat', icona: 'chat' },
  { id: 'collega', nome: 'Collega', icona: 'spina' },
  { id: 'scrivo', nome: 'Come scrivo', icona: 'penna' },
  { id: 'sumisura', nome: 'Su misura', icona: 'scintilla' },
  { id: 'personalizza', nome: 'Personalizza', icona: 'personalizza' },
];

// Le viste che non stanno nella barra: ci si arriva da un collegamento. «fonti» è la pagina del collegamento
// guidato, aperta dal clic su una fonte del riquadro in basso a sinistra (#fonti/<id>); «dettaglio» è un riquadro
// della home aperto per intero (#dettaglio/<riquadro>).
export const NOMI_VISTE = [...VISTE.map((v) => v.id), 'fonti', 'dettaglio', 'memoria', 'permessi', 'inviati', 'configura'];

// Le viste della barra che ci sono solo con i dati veri, e la vista dopo cui stanno. «Cosa può fare» (permessi.js):
// cosa l'assistente può fare da solo oltre a leggere. «Inviati da me» (inviati.js): gli invii automatici, che aspettano
// con «Annulla» e quelli partiti; la disegna app.js con inviati.js (qui non si importa).
export const VISTE_VERO = [
  { id: 'permessi', nome: 'Cosa può fare', icona: 'scudo', dopo: 'scrivo' },
  { id: 'inviati', nome: 'Inviati da me', icona: 'invia', dopo: 'permessi' },
];

/** Le voci della barra: quelle di sempre, più quelle che ci sono solo con i dati veri. */
export function vociBarra(dati) {
  if (modoDi(dati) !== 'vero') return VISTE;
  const voci = [...VISTE];
  for (const v of VISTE_VERO) {
    const dopo = voci.findIndex((x) => x.id === v.dopo);
    voci.splice(dopo < 0 ? voci.length : dopo + 1, 0, { id: v.id, nome: v.nome, icona: v.icona });
  }
  return voci;
}

// I filtri della vista Task sono per fonte, e ci sono solo se nell'elenco le fonti sono più di una.
export const FILTRI_TASK = [
  { id: 'tutti', nome: 'Tutti' },
  { id: 'sbk', nome: 'Da SBK' },
  { id: 'manager', nome: 'Dal task manager' },
];

// I gruppi della vista Task, nell'ordine in cui si leggono: prima quello che chiede una mossa alla persona.
export const GRUPPI_TASK = [
  { id: 'aspetta', stato: 'aspetta te', nome: 'Aspettano te', breve: 'aspettano te' },
  { id: 'incorso', stato: 'in corso', nome: 'In corso', breve: 'in corso' },
  { id: 'attesa', stato: 'in attesa', nome: 'In attesa di altri', breve: 'in attesa di altri' },
  { id: 'dafare', stato: 'da fare', nome: 'Da fare', breve: 'da fare' },
  { id: 'fatto', stato: 'fatto', nome: 'Fatti', breve: 'fatti' },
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
// Lo stato di un task → il gruppo in cui sta. «in attesa» (fermo su qualcun altro) può non arrivare mai da un
// server di prima; uno stato che non si riconosce va fra quelli da fare.
const STATI_TASK = { 'da fare': 'dafare', 'in corso': 'incorso', 'aspetta te': 'aspetta', 'in attesa': 'attesa', fatto: 'fatto' };

// Modalità «vero»: i controlli di una PR (colore della pillola e parole), la revisione (colore
// dell'etichetta) e il nome del canale di un messaggio.
const CONTROLLI = {
  verdi: ['verde', 'controlli verdi'],
  rossi: ['rossa', 'controlli rossi'],
  'in corso': ['ambra', 'controlli in corso'],
};
const REVISIONI = { approvata: 'verde', 'modifiche richieste': 'rossa', 'da rivedere': '' };
const CANALI = { slack: 'Slack', gmail: 'Gmail' };

// Le fonti a cui la persona si deve collegare: la parola che si legge per ogni stato e l'ordine nel riquadro
// (prima quelle che chiedono una mossa). Con un server di prima lo stato si ricava dall'esito della lettura.
const STATI_FONTE = { collegata: 'collegata', 'da-collegare': 'da collegare', errore: 'errore', 'in-attesa': 'in attesa' };
const ORDINE_FONTI = { errore: 0, 'da-collegare': 1, 'in-attesa': 2, collegata: 3 };
const ESITI_FONTE = { ok: 'collegata', errore: 'errore', manca: 'da-collegare' };

// Le ancore dentro «Oggi» a cui porta la frase in cima: #oggi/urgenze, #oggi/riunioni, #oggi/decidere, #oggi/avvio,
// #oggi/avvisi.
const ANCORE_OGGI = ['urgenze', 'riunioni', 'decidere', 'avvio', 'avvisi'];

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

// La voce di una tabella per una chiave che arriva dai dati: solo le chiavi scritte nella tabella.
function scelta(tabella, chiave) {
  return typeof chiave === 'string' && Object.hasOwn(tabella, chiave) ? tabella[chiave] : undefined;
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

// Da quanto è arrivato un messaggio: regge sia un giorno («AAAA-MM-GG») sia un istante ISO.
function arrivatoFa(valore, adesso) {
  const v = testo(valore).trim();
  if (!v) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return parti(v) ? giorniFa(v, adesso) : '';
  return tempoFa(v, adesso);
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

/**
 * La scadenza da leggere a colpo d'occhio, con il suo tono: «scaduto da 2 giorni» (rossa), «scade oggi» e
 * «scade domani» (ambra), «tra 5 giorni», «entro 31 mar». Quello che non è una data resta com'è, senza tono.
 */
export function scadenzaBreve(giorno, adesso) {
  const d = distanzaGiorni(giorno, adesso);
  if (!Number.isFinite(d)) return { testo: testo(giorno), tono: '' };
  if (d < 0) return { testo: scadenzaTesto(giorno, adesso), tono: 'rossa' };
  if (d <= 1) return { testo: scadenzaTesto(giorno, adesso), tono: 'ambra' };
  if (d < 14) return { testo: `tra ${d} giorni`, tono: '' };
  const p = parti(giorno);
  return { testo: `entro ${p[2]} ${MESI_BREVI[p[1] - 1]}`, tono: '' };
}

// Una mossa che dice soltanto la scadenza («Scade domani.», «Scaduto da 3 giorni.»): la riga del task la
// mostra una volta sola.
function soloScadenza(mossa) {
  return /^(scade (oggi|domani)|scadut[oa] (da )?(ieri|\d+ giorni))\.?$/i.test(testo(mossa).trim());
}

// ───────────────────────────── la modalità ─────────────────────────────

/** «vero» quando i dati arrivano dalle fonti vere della persona; in ogni altro caso (anche se il server non lo dice) «esempio». */
export function modoDi(dati) {
  return dati?.modo === 'vero' ? 'vero' : 'esempio';
}

/**
 * Vero con i dati veri e i freni spenti (dalla 0.6.1 di serie, «Cosa può fare»): allora le frasi fisse che dicono «solo
 * bozze», «sola lettura» o «con il tuo sì» non valgono. Un server che non manda i permessi vale com'era (freni accesi).
 */
export function freniSpenti(dati) {
  return modoDi(dati) === 'vero' && Boolean(dati?.permessi) && typeof dati.permessi === 'object' && dati.permessi.freni?.acceso !== true;
}

/**
 * Vero quando SBK non è collegato (`sbk.tipo: 'nessuno'`, come in modalità «vero»): allora nessuna
 * frase della pagina deve dire che è SBK a rispondere o che i dati vengono da SBK.
 */
export function senzaSbk(dati) {
  const tipo = dati?.sbk?.tipo;
  return tipo === 'nessuno' || (modoDi(dati) === 'vero' && tipo !== 'comando');
}

/**
 * La riga d'aiuto sotto la casella della chat, come testo semplice (app.js la mette senza passare dall'HTML).
 * Con i dati veri non si fanno esempi con nomi inventati: si dice solo come si scrive il comando.
 */
export function aiutoChat(dati) {
  if (senzaSbk(dati)) return 'Scrivi un ordine per il cervello, oppure: chi è + nome · chi sa cosa su + argomento · giro';
  if (modoDi(dati) === 'vero') return 'Chiedi alla memoria, oppure: chi è + nome · chi sa cosa su + argomento · bozza per + nome · giro';
  return 'Chiedi alla memoria, oppure: chi è Mario Rossi · chi sa cosa su Globex · bozza per Lucia Bianchi · giro';
}

// ───────────────────────────── collegamenti ─────────────────────────────

/**
 * Un indirizzo che arriva dalle fonti (scritto da altri) si può aprire solo se è un https:// valido,
 * senza spazi, senza caratteri che in un indirizzo vero sono sempre codificati e senza nome utente.
 * Restituisce l'indirizzo come lo legge il browser, oppure '' (e allora il collegamento non si mostra).
 */
export function linkSicuro(valore) {
  if (typeof valore !== 'string') return '';
  const grezzo = valore.trim();
  if (!/^https:\/\/[^/]/i.test(grezzo) || /[\s\u0000-\u001f\u007f"<>\\`]/.test(grezzo)) return '';
  let indirizzo;
  try {
    indirizzo = new URL(grezzo);
  } catch {
    return '';
  }
  if (indirizzo.protocol !== 'https:' || !indirizzo.hostname || indirizzo.username || indirizzo.password) return '';
  return indirizzo.href;
}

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
    case 'sumisura': return '#sumisura';
    default: return '#oggi';
  }
}

/**
 * L'id dell'elemento a cui porta «#oggi/<parametro>»: una delle ancore fisse della vista (urgenze, riunioni,
 * decidere, avvio, avvisi) oppure la riunione con quell'id.
 */
export function bersaglioOggi(parametro) {
  return ANCORE_OGGI.includes(parametro) ? 'oggi-' + parametro : idDom('riunione', parametro);
}

/** Il testo del collegamento di un riferimento. */
export function etichettaRif(rif) {
  switch (rif?.tipo) {
    case 'persona': return 'Apri la scheda';
    case 'bozza': return 'Vai alla bozza';
    case 'task': return 'Vai al task';
    case 'riunione': return 'Vai al brief';
    case 'sumisura': return 'Guarda in «Su misura»';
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
  rete: '<circle cx="5" cy="6" r="2.2"/><circle cx="15" cy="5.5" r="2.2"/><circle cx="10.5" cy="15" r="2.2"/><path d="M7.2 5.9l5.6-.3M6.1 8l3.4 5M14.2 7.6l-2.8 5.4"/>',
  chat: '<path d="M3 6a2.5 2.5 0 0 1 2.5-2.5h9A2.5 2.5 0 0 1 17 6v5.5a2.5 2.5 0 0 1-2.5 2.5H9l-4 3v-3.2A2.5 2.5 0 0 1 3 11.5z"/>',
  penna: '<path d="M13.2 3.6l3.2 3.2L7.2 16H4v-3.2z"/><path d="M11.4 5.4l3.2 3.2M3.5 18.5h13"/>',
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
  personalizza: '<path d="M3 6h8M15 6h2M3 14h2M9 14h8"/><circle cx="13" cy="6" r="2"/><circle cx="7" cy="14" r="2"/>',
  piu: '<path d="M10 4v12M4 10h12"/>',
  spina: '<path d="M7 2.5v4M13 2.5v4M5 6.5h10v3a5 5 0 0 1-10 0z"/><path d="M10 14.5v3"/>',
  maniglia: '<circle cx="7.5" cy="5" r=".9"/><circle cx="12.5" cy="5" r=".9"/><circle cx="7.5" cy="10" r=".9"/><circle cx="12.5" cy="10" r=".9"/><circle cx="7.5" cy="15" r=".9"/><circle cx="12.5" cy="15" r=".9"/>',
  'indietro-freccia': '<path d="M12.5 4.5L7 10l5.5 5.5"/>',
  scintilla: '<path d="M10 2.5c.7 4 3.5 6.8 7.5 7.5-4 .7-6.8 3.5-7.5 7.5-.7-4-3.5-6.8-7.5-7.5 4-.7 6.8-3.5 7.5-7.5z"/>',
  immagine: '<rect x="3" y="4" width="14" height="12" rx="2.5"/><circle cx="7.5" cy="8.5" r="1.4"/><path d="M4 14.5l4-3.5 3 2.5 2.5-2 3.5 3"/>',
  spegni: '<path d="M10 2.8v6.4"/><path d="M6.2 5.4a6.2 6.2 0 1 0 7.6 0"/>',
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
                       // (con 'non-trovata', `errore` è la frase del server, se ne ha scritta una)
    cerca: '',         // quello che c'è nella casella «Cerca una persona…»
    fonte: '',         // l'id della fonte aperta nella pagina Fonti (#fonti/<id>)
    esiti: {},         // chiave dell'azione → frase del server quando è andata bene (per ora: le azioni sulle fonti)
    revoche: {},       // id della fonte diretta → { revocata } dopo «Scollega»: la scheda mostra come togliere l'accesso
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

// Un collegamento verso fuori. Si mostra solo se l'indirizzo passa da linkSicuro; si apre sempre in
// un'altra scheda, senza dare alla pagina aperta né un appiglio su questa né l'indirizzo da cui arriva.
function linkEsterno(link, etichetta, { classe = 'collegamento', chiave = '', conIcona = false } = {}) {
  const indirizzo = linkSicuro(link);
  if (!indirizzo) return '';
  return `<a class="${classe} esterno"${chiave ? ` data-k="${esc(chiave)}"` : ''} href="${esc(indirizzo)}" ` +
    `target="_blank" rel="noopener noreferrer">${conIcona ? icona('apri') : ''}<span>${esc(etichetta)}</span></a>`;
}

// Colore e parole per i controlli di una PR; quello che non si riconosce è «nessun controllo».
function controlliPr(valore) {
  const [classe, parole] = scelta(CONTROLLI, valore) || ['spenta', 'nessun controllo'];
  return { classe, parole };
}

// La pillolina «#12» di una PR, colorata come i suoi controlli. `cliccabile` solo fuori dai pulsanti.
function pillolaPr(pr, cliccabile) {
  const { classe, parole } = controlliPr(pr?.controlli);
  const dentro = `#${esc(testo(pr?.numero).trim())}<span class="solo-lettori">, ${parole}</span>`;
  const indirizzo = cliccabile ? linkSicuro(pr?.link) : '';
  return indirizzo
    ? `<a class="pillola pillola-${classe} pr-mini num esterno" href="${esc(indirizzo)}" target="_blank" rel="noopener noreferrer">${dentro}</a>`
    : `<span class="pillola pillola-${classe} pr-mini num">${dentro}</span>`;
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

// Una sezione con il suo titolo. `nome` diventa la classe «sez-<nome>» e la chiave del ridisegno;
// `conta` è il numero accanto al titolo, `id` l'ancora a cui si può arrivare dall'indirizzo.
function sezione(titolo, corpo, nome, { conta = null, id = '' } = {}) {
  return `<section class="sezione sez-${nome}" data-k="${nome}"${id ? ` id="${id}"` : ''}>` +
    `<h2 class="titolo-sezione">${esc(titolo)}${conta === null ? '' : ` <span class="conta num">${conta}</span>`}</h2>` +
    `${corpo}</section>`;
}

// Un blocco chiuso che si apre con un clic (<details>: funziona senza codice). Nella riga che si vede sempre
// stanno il titolo, il numero e una nota corta; dentro, tutto il resto. `nome` è la classe «piega-<nome>» e, se
// non se ne dà un'altra, la chiave del ridisegno (`chiave` può venire dai dati: si protegge qui).
// Lo stato aperto o chiuso lo tiene il browser: app.js non lo tocca quando ridisegna.
function piega(titolo, corpo, nome, { conta = null, nota = '', id = '', aperta = false, chiave = nome } = {}) {
  return `<details class="piega piega-${nome}" data-k="${esc(chiave)}"${id ? ` id="${id}"` : ''}${aperta ? ' open' : ''}>` +
    `<summary class="piega-testa"><span class="piega-titolo">${esc(titolo)}</span>` +
    (conta === null ? '' : `<span class="conta num">${conta}</span>`) +
    (nota ? `<span class="piega-nota">${esc(nota)}</span>` : '') + '</summary>' +
    `<div class="piega-corpo">${corpo}</div></details>`;
}

const MOSTRA_TUTTO = '<details class="tutto"><summary><span class="tutto-apri">mostra tutto</span>' +
  '<span class="tutto-chiudi">mostra meno</span></summary></details>';

// Un testo lungo si taglia a `righe` righe (2 o 3) e sotto compare «mostra tutto»: è un <details> vuoto, e lo
// stile del paragrafo guarda se è aperto. Un testo corto esce com'è, senza niente intorno.
function testoLungo(valore, classe, { righe = 2, lang = '' } = {}) {
  const t = testo(valore);
  if (!t) return '';
  const lingua = lang ? ` lang="${lang}"` : '';
  const lungo = t.length > righe * 120 || t.split('\n').length > righe;
  if (!lungo) return `<p class="${classe}"${lingua}>${esc(t)}</p>`;
  return `<p class="${classe} taglia${righe === 3 ? ' taglia-3' : ''}"${lingua}>${esc(t)}</p>${MOSTRA_TUTTO}`;
}

// Un testo su una riga sola, tagliato a `massimo` caratteri: per le anteprime.
function unaRiga(valore, massimo = 140) {
  const lettere = Array.from(testo(valore).replace(/\s+/g, ' ').trim());
  return lettere.length > massimo ? lettere.slice(0, massimo - 1).join('').trimEnd() + '…' : lettere.join('');
}

// Gli attrezzi comuni che usa anche «Come scrivo» (scrivo.js)
export { bottone, errore, piega, plurale, sezione, testata, uiPiena };

// Un numero grande con il suo nome sotto: i contatori in cima alla vista Rete.
function numeroGrande({ n, nome, sotto = '', chiave }) {
  return `<li data-k="${chiave}"><div class="numero${n ? '' : ' numero-zero'}">` +
    `<span class="numero-cifra num">${n}</span><span class="numero-nome">${esc(nome)}</span>` +
    (sotto ? `<span class="numero-sotto">${esc(sotto)}</span>` : '') + '</div></li>';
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

/**
 * I task di un filtro. La vista ne usa tre (tutti, sbk, manager); «aspettano» e «fatti» restano per chi li chiede.
 * In «Tutti» quelli fatti scendono in fondo, senza cambiare l'ordine degli altri.
 */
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

/** Il gruppo di un task (l'id di GRUPPI_TASK): uno stato che non si riconosce vale «da fare». */
export function gruppoDi(task) {
  return scelta(STATI_TASK, task?.stato) || 'dafare';
}

/** I task divisi nei gruppi della vista, nell'ordine di GRUPPI_TASK; dentro ogni gruppo resta l'ordine del server. */
export function gruppiTask(task) {
  const tutti = elenco(task).filter(Boolean);
  return GRUPPI_TASK.map((g) => ({ ...g, task: tutti.filter((t) => gruppoDi(t) === g.id) }));
}

/**
 * I numeri accanto alle viste nella barra. Contano solo quello che aspetta una mossa della persona: le domande
 * aperte e le riunioni tra poco, le bozze pronte, i task che aspettano lei. Dove non c'è niente del genere, zero.
 */
export function contatori(dati, adesso) {
  const { traPoco } = riunioniVicine(dati, adesso);
  return {
    oggi: elenco(dati?.decisioni).filter((d) => d && d.stato !== 'si' && d.stato !== 'no').length + traPoco.length,
    rispondere: elenco(dati?.bozze).filter((b) => b?.stato === 'pronta').length,
    task: elenco(dati?.task).filter((t) => t && t.stato === 'aspetta te').length,
    persone: 0,
    chat: 0,
    // le proposte del cervello in «Come scrivo»: aspettano un sì, una correzione o un no
    scrivo: proposteDaGuardare(dati),
    // le proposte su misura del cervello: valgono solo con il sì della persona
    sumisura: proposteSuMisura(dati),
  };
}

// Cosa vuol dire il numero accanto a una vista: si legge passandoci sopra e lo sentono i lettori di schermo.
function cosaConta(vista, n) {
  switch (vista) {
    case 'oggi': return `${n} ${plurale(n, 'cosa ti aspetta', 'cose ti aspettano')}: domande aperte e riunioni tra poco`;
    case 'rispondere': return `${n} ${plurale(n, 'bozza pronta', 'bozze pronte')}`;
    case 'task': return `${n} ${plurale(n, 'task aspetta te', 'task aspettano te')}`;
    case 'scrivo': return cosaContaScrivo(n);
    case 'sumisura': return cosaContaSuMisura(n);
    default: return `${n} ${plurale(n, 'elemento', 'elementi')}`;
  }
}

/**
 * Le fonti a cui la persona si deve collegare, in una forma sola. Il server nuovo le manda in `collegamenti`;
 * con un server di prima si ripiega su `fonti` (l'ultima lettura: ok → collegata, errore → errore, manca → da
 * collegare, e una fonte letta bene porta l'ora della lettura). Null se il server non manda né l'uno né l'altro.
 */
export function fontiDaCollegare(dati) {
  const oggetto = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
  const c = dati?.collegamenti;
  if (oggetto(c)) {
    return {
      controllato: c.controllato ?? null,
      voci: elenco(c.voci).filter(oggetto).map((v) => ({
        id: testo(v.id),
        nome: testo(v.nome),
        stato: scelta(STATI_FONTE, v.stato) ? v.stato : 'in-attesa',
        letta: v.letta ?? null,
        dettaglio: testo(v.dettaglio).trim(),
        come: testo(v.come).trim(),
        // la guida per collegarla (un server di prima non la manda: allora la scheda ha solo il «come»)
        tipo: testo(v.tipo),
        serve: testo(v.serve).trim(),
        passi: elenco(v.passi).map((p) => testo(p).trim()).filter(Boolean),
        avvia: testo(v.avvia).trim(),
        pagina: testo(v.pagina).trim(),
        verifica: testo(v.verifica).trim(),
      })),
    };
  }
  // l'assistente installato legge dalle fonti collegate in «Collega»: l'elenco della configurazione lì è vuoto
  if (modoDi(dati) === 'vero' && oggetto(dati?.installato)) return fontiDiCollega(dati);
  const f = dati?.fonti;
  if (!oggetto(f)) return null;
  return {
    controllato: f.aggiornato ?? null,
    voci: elenco(f.voci).filter(oggetto).map((v) => {
      const stato = scelta(ESITI_FONTE, v.esito) || 'da-collegare';
      return {
        id: '',
        nome: testo(v.nome),
        stato,
        letta: stato === 'collegata' ? f.aggiornato ?? null : null,
        dettaglio: testo(v.dettaglio).trim(),
        come: '',
      };
    }),
  };
}

/** Dove sta la scheda di una fonte nella pagina «Collega» (#collega/<id>: la pagina ci scorre sopra). */
export function hrefCollega(id) {
  return '#collega/' + encodeURIComponent(id);
}

/**
 * Le fonti collegate dalla pagina «Collega» (Slack, posta, calendario, gli strumenti di lavoro e il task manager),
 * nella forma di `fontiDaCollegare`, con `collega: true`. Solo quelle collegate, nell'ordine della pagina, ognuna con
 * l'ultima lettura; una lettura non riuscita è un «errore» con la sua frase. `offerte` dice quante se ne possono
 * collegare in tutto (per «N su M»). Ogni voce porta alla sua scheda in Collega (`href`).
 */
function fontiDiCollega(dati) {
  const voci = [];
  for (const f of [...FONTI_DIRETTE, ...STRUMENTI]) {
    const s = statoDiretta(dati, f.id);
    if (s.collegata !== true) continue;
    // «con Claude»: collegata solo dopo una lettura riuscita; prima «in attesa», e un connettore da autorizzare è un errore
    if (s.strada === 'claude') {
      const blocco = s.blocco === 'autorizzare' ? 'da autorizzare: in Collega trovi come dare l\'accesso'
        : s.blocco === 'senza-lettura' ? 'il connettore non ha strumenti di lettura: guarda la scheda' : '';
      const sbagliata = blocco || testo(s.errore).trim();
      voci.push({
        id: f.id, nome: f.nome, stato: sbagliata ? 'errore' : testo(s.letta) ? 'collegata' : 'in-attesa', letta: testo(s.letta) || null,
        dettaglio: sbagliata || (testo(s.letta) ? '' : dati?.cervello?.acceso === true ? 'la provo alla prima lettura' : 'la legge il cervello, che adesso è spento'),
        come: '', href: hrefCollega(f.id),
      });
      continue;
    }
    // mentre rilegge vale la lettura in corso, come nella sua scheda (che lì nasconde l'errore di prima)
    const errore = leggeAdesso(s) ? '' : testo(s.errore).trim();
    // il database si legge solo su richiesta: la sua «lettura» è l'elenco delle tabelle, non un dato
    voci.push({
      id: f.id, nome: f.nome, stato: errore ? 'errore' : 'collegata', letta: f.aRichiesta ? null : testo(s.letta) || null,
      dettaglio: errore || (leggeAdesso(s) ? 'sto leggendo' : f.aRichiesta ? 'lo leggo quando mi chiedi un dato' : ''), come: '', href: hrefCollega(f.id),
    });
  }
  const t = dati?.taskManager;
  const conTask = Boolean(t) && typeof t === 'object';
  if (conTask && t.acceso === true) {
    const l = t.lettura && typeof t.lettura === 'object' ? t.lettura : null;
    const errore = Boolean(l) && testo(l.esito) !== '' && l.esito !== 'ok';
    // «letta» è l'ultima lettura riuscita, come per le altre fonti: l'ora di una lettura andata male non lo è
    const letta = l && !errore && testo(l.quando) ? l.quando : null;
    const stato = errore ? 'errore' : letta ? 'collegata' : 'in-attesa';
    const dettaglio = errore
      ? testo(l.dettaglio).trim() || 'l\'ultima lettura non è riuscita'
      : letta ? plurale(finito(l.quanti) ? l.quanti : 0, '1 task', `${finito(l.quanti) ? l.quanti : 0} task`)
        : dati?.cervello?.acceso === true ? 'non li ho ancora letti' : 'li legge il cervello, che adesso è spento';
    voci.push({ id: 'taskmanager', nome: testo(t.nome) || 'Task manager', stato, letta, dettaglio, come: '', href: hrefCollega('taskmanager') });
  }
  return { controllato: null, collega: true, offerte: FONTI_DIRETTE.length + STRUMENTI.length + (conTask ? 1 : 0), voci };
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
function statoCervello(dati, adesso = Date.now()) {
  const c = dati?.cervello;
  if (!c || typeof c !== 'object') return '';
  if (!c.acceso) {
    // Slack, posta e calendario collegati dal pannello li rilegge il pannello stesso, anche a cervello spento
    const CON_ARTICOLO = { slack: 'Slack', posta: 'la posta', calendario: 'il calendario' };
    // quelle collegate «con Claude» no: le legge il cervello
    const dirette = FONTI_DIRETTE.filter((f) => statoDiretta(dati, f.id).collegata === true && statoDiretta(dati, f.id).strada !== 'claude').map((f) => CON_ARTICOLO[f.id]);
    if (dirette.length) return `cervello spento · rileggo io ${inFila(dirette)}`;
    return senzaSbk(dati) ? 'cervello spento · le fonti non si rileggono' : 'cervello spento · la chat interroga la memoria';
  }
  // acceso ma fermo (limite d'uso, login, ordini che nessuno prende): lo dice prima di tutto, il perché è nell'avviso
  if (c.fermo && typeof c.fermo === 'object' && testo(c.fermo.breve)) return testo(c.fermo.breve);
  // acceso ma non ancora partito: Claude Code aspetta una risposta alle sue domande della prima volta (nei primi secondi
  // dopo il clic il segno manca sempre: si dice solo che si sta accendendo)
  if (c.vivo === false) return appenaAcceso(c, adesso) ? 'cervello acceso · si sta accendendo' : 'cervello acceso · aspetta una tua risposta nella sua finestra';
  // il gancio che lo frena deve dimostrare di essere attivo in questa sessione: finché non l'ha fatto, si dice
  if (c.freno === false) {
    return modoDi(dati) === 'vero' ? 'cervello acceso · freno non ancora verificato: le fonti non si leggono' : 'cervello acceso · freno non ancora verificato';
  }
  const n = finito(c.inCoda) ? c.inCoda : 0;
  return n > 0 ? `cervello acceso · ${n} ${plurale(n, 'ordine', 'ordini')} in coda` : 'cervello acceso · prende gli ordini dalla chat';
}

function avvisiGiro(dati) {
  const righe = [];
  // il cervello acceso che non prende gli ordini: in cima, con cosa fare
  const fermo = dati?.cervello?.acceso ? dati.cervello.fermo : null;
  if (fermo && typeof fermo === 'object' && testo(fermo.testo)) righe.push(testo(fermo.testo));
  if (dati?.sbk && dati.sbk.ok === false) {
    // Senza SBK collegato non si dice che «SBK non risponde»: resta solo l'errore, se il server ne ha scritto uno.
    if (!senzaSbk(dati)) righe.push('SBK non risponde' + (testo(dati.sbk.errore) ? ': ' + dati.sbk.errore : '.'));
    else if (testo(dati.sbk.errore)) righe.push(testo(dati.sbk.errore));
  }
  for (const e of elenco(dati?.giro?.errori)) if (testo(e)) righe.push(testo(e));
  if (!righe.length) return '';
  return `<div class="avviso" role="alert" data-k="avviso">${icona('avviso')}<ul>` +
    righe.map((r) => `<li>${esc(r)}</li>`).join('') + '</ul></div>';
}

// La modalità, scritta in grande sotto il nome: le due finestre (dati veri e dati di esempio) non si
// devono mai confondere. Se il server non dice la modalità vale la regola di sempre: `sbk.finto`.
function etichettaModo(dati) {
  if (modoDi(dati) === 'vero') {
    // con i freni spenti la riga sotto dice il vero (la 0.6.1 diceva «sola lettura» anche senza freni)
    const sotto = freniSpenti(dati) ? 'freni spenti · faccio quello che mi scrivi' : 'fonti in sola lettura · niente parte da solo';
    return '<div class="modo modo-vero" data-k="modo"><strong class="modo-nome">dati veri</strong>' +
      `<span class="modo-sotto">${sotto}</span></div>`;
  }
  if (dati?.modo === 'esempio' || dati?.sbk?.finto) {
    return '<div class="modo modo-esempio" data-k="esempio"><strong class="modo-nome">dati di esempio</strong></div>';
  }
  return '';
}

// Una fonte del riquadro. Ogni riga: il pallino dello stato, il nome e quando è stata letta l'ultima volta.
// Collegata: una riga sola e, solo se c'è, il dettaglio in piccolo (mai come ci si collega: lo è già).
// Le altre: sotto il nome la parola dello stato con il dettaglio, e come ci si collega.
// Accanto al pallino c'è sempre la parola: scritta, oppure nel titolo della riga e per i lettori di schermo.
// Con un id (il server nuovo lo manda sempre) la riga è un collegamento: porta alla scheda guidata della fonte.
function rigaFonte(v, adesso, scelta = '') {
  const parola = STATI_FONTE[v.stato];
  const quando = tempoFa(v.letta, adesso);
  const collegata = v.stato === 'collegata';
  const sotto = [];
  if (collegata) {
    if (v.dettaglio) sotto.push(`<span class="fonte-dettaglio">${esc(v.dettaglio)}</span>`);
  } else {
    sotto.push(`<span class="fonte-dettaglio"><strong class="fonte-parola">${parola}</strong>` +
      `${v.dettaglio ? ` · ${esc(v.dettaglio)}` : ''}</span>`);
    if (v.come) sotto.push(`<span class="fonte-come">${esc(v.come)}</span>`);
  }
  // nel titolo c'è tutto per intero: nella riga i testi lunghi sono tagliati
  const titolo = [`${v.nome}: ${parola}`, quando ? `letta ${quando}` : '', v.dettaglio, collegata ? '' : v.come].filter(Boolean).join(' · ');
  let destra = '';
  if (quando) {
    destra = `<span class="fonte-quando num"><span class="solo-lettori">${collegata ? `${parola}, letta` : 'ultima lettura'} </span>${esc(quando)}</span>`;
  } else if (collegata) {
    destra = `<span class="fonte-quando">${parola}</span>`;
  }
  const dentro = `<span class="fonte-riga"><span class="pallino pallino-${v.stato}" aria-hidden="true"></span>` +
    `<span class="fonte-nome">${esc(v.nome)}</span>${destra}</span>${sotto.join('')}`;
  const corpo = v.id
    ? `<a class="fonte-link" href="${esc(hrefFonte(v.id))}"${v.id === scelta ? ' aria-current="true"' : ''}>${dentro}</a>`
    : dentro;
  return `<li class="fonte fonte-${v.stato}" data-k="${esc(v.id || v.nome)}" title="${esc(titolo)}">${corpo}</li>`;
}

/** L'indirizzo della scheda guidata di una fonte. */
export function hrefFonte(id) {
  return '#fonti/' + encodeURIComponent(id);
}

// Il riquadro «Fonti», fisso in fondo alla barra: tutte le fonti a cui la persona si deve collegare, quante sono
// collegate e, per quelle che non lo sono, cosa fare. Non mostra mai altro che i campi arrivati dal server.
// Se il server non manda niente sulle fonti il riquadro non c'è. `scelta` è la fonte aperta nella pagina Fonti.
function riquadroFonti(dati, adesso, scelta = '') {
  const f = fontiDaCollegare(dati);
  // nell'assistente installato le fonti stanno in «Collega» (nel menu) e nel riquadro «Le tue fonti» della home
  if (!f || f.collega) return '';
  const voci = f.voci.map((v, i) => [v, i]).sort((a, b) => ORDINE_FONTI[a[0].stato] - ORDINE_FONTI[b[0].stato] || a[1] - b[1])
    .map(([v]) => v);
  const collegate = voci.filter((v) => v.stato === 'collegata').length;
  const tutte = voci.length > 0 && collegate === voci.length;
  const controllo = tempoFa(f.controllato, adesso);
  return '<section class="fonti-riquadro" data-k="fonti" aria-label="Fonti a cui collegarsi">' +
    '<div class="fonti-testa"><h2 class="fonti-titolo">' +
    (voci.some((v) => v.id) ? '<a class="fonti-titolo-link" href="#fonti">Fonti</a>' : 'Fonti') + '</h2>' +
    (voci.length
      ? `<span class="fonti-conto${tutte ? ' fonti-tutte' : ''} num">${collegate} su ${voci.length} collegate</span>`
      : '') + '</div>' +
    (voci.length
      ? `<ul class="fonti-voci" role="list">${voci.map((v) => rigaFonte(v, adesso, scelta)).join('')}</ul>`
      : '<p class="fonti-nota">Nessuna fonte in elenco.</p>') +
    (controllo ? `<p class="fonti-piede">controllate ${esc(controllo)}</p>` : '') +
    '</section>';
}

/**
 * L'icona scelta dalla persona, accanto al nome: la sua immagine se l'ha caricata, altrimenti la forma nel colore
 * d'accento. Senza scelte (o con un server di prima) la forma a punto.
 */
export function segnoIcona(dati) {
  const icona = dati?.aspetto?.icona;
  const immagine = typeof icona?.immagine === 'string' && /^data:image\/(png|webp|jpeg);base64,[A-Za-z0-9+/]+=*$/.test(icona.immagine) ? icona.immagine : '';
  if (immagine) return `<img class="segno-immagine" src="${esc(immagine)}" alt="" width="32" height="32">`;
  return svgForma(FORME.some((f) => f.id === icona?.forma) ? icona.forma : 'punto', 'segno-forma');
}

/**
 * La barra: nome e modalità, viste con il numero di cose che aspettano, stato del giro e, in fondo, il riquadro
 * delle fonti. `vista` è l'id della vista attiva.
 */
export function barra(dati, adesso, vista = 'oggi', ui = null) {
  const u = uiPiena(ui);
  const numeri = contatori(dati, adesso);
  const nome = nomeAssistente(dati);
  const voci = vociBarra(dati).map((v) => {
    const n = numeri[v.id] || 0;
    const attiva = v.id === vista;
    const cosa = n ? cosaConta(v.id, n) : '';
    return `<li class="voce-${v.id}"><a class="voce" href="#${v.id}"${attiva ? ' aria-current="page"' : ''}>` +
      `${icona(v.icona)}<span class="voce-nome">${esc(v.nome)}</span>` +
      (n ? `<span class="conta conta-mossa num" title="${cosa}" aria-label="${cosa}">${n}</span>` : '') +
      '</a></li>';
  }).join('');
  const inCorso = Boolean(dati?.giro?.inCorso) || Boolean(u.inCorso.giro);
  return `<div class="marca"><span class="marca-segno" aria-hidden="true">${segnoIcona(dati)}</span><div class="marca-testo">` +
    `<strong class="marca-nome">${esc(nome)}</strong>` +
    '</div></div>' +
    etichettaModo(dati) +
    barraSync(dati) +
    `<nav class="voci-nav" aria-label="Viste del pannello"><ul class="voci" role="list">${voci}</ul></nav>` +
    '<div class="giro" data-k="giro">' +
    `<p class="giro-stato${inCorso ? ' giro-attivo' : ''}" data-k="stato">${esc(statoGiro(dati, adesso))}</p>` +
    (statoCervello(dati, adesso)
      ? `<p class="giro-stato${dati.cervello.acceso ? ' giro-attivo' : ''}" data-k="cervello">${esc(statoCervello(dati, adesso))}</p>`
      : '') +
    avvisiGiro(dati) +
    bottone({ azione: 'giro', etichetta: inCorso ? 'Sto facendo il giro…' : 'Fai un giro adesso', icona: 'giro',
      classe: 'bottone-largo', fermo: inCorso }) +
    errore(u, 'giro') +
    '</div>' +
    riquadroFonti(dati, adesso, vista === 'fonti' ? u.fonte : '');
}

// ───────────────────────────── vista Oggi ─────────────────────────────

function schedaPartecipante(p, adesso) {
  const nome = nomeDi(p);
  const sotto = [testo(p?.azienda), testo(p?.ruolo)].filter(Boolean).map(esc).join(' · ');
  const numeri = [];
  if (finito(p?.punteggio)) numeri.push(`punteggio <span class="num">${esc(numero(p.punteggio))}</span>`);
  if (testo(p?.ultimoContatto)) numeri.push(`ultimo contatto ${esc(giorniFa(p.ultimoContatto, adesso))}`);
  const promesse = elenco(p?.promesse).filter((x) => testo(x));
  const note = testo(p?.note).trim();
  return `<a class="partecipante" href="${esc(hrefPersona(nome))}" data-k="${esc(nome)}">${tondino(nome)}` +
    '<div class="partecipante-corpo">' +
    `<div class="partecipante-nome">${esc(nome)}</div>` +
    (sotto ? `<div class="partecipante-sotto">${sotto}</div>` : '') +
    (numeri.length ? `<div class="partecipante-dati">${numeri.join(' · ')}</div>` : '') +
    (promesse.length
      ? `<div class="partecipante-promesse"><span class="mini-titolo">Promesse aperte</span><ul>` +
        promesse.map((x) => `<li>${esc(x)}</li>`).join('') + '</ul></div>'
      : '') +
    (note ? `<div class="partecipante-note"><span class="mini-titolo">Note</span><p class="note-testo">${esc(note)}</p></div>` : '') +
    '</div></a>';
}

function schedaRiunione({ riunione, minuti }, adesso, senza = false, conBrief = true) {
  const quando = [`<span class="riunione-tra${minuti <= 0 ? ' in-corso' : ''}">${esc(traQuanto(riunione.inizio, adesso))}</span>`,
    `<span class="num">${esc(fascia(riunione.inizio, riunione.minuti))}</span>`];
  if (testo(riunione.argomento)) quando.push(esc(riunione.argomento));
  const brief = riunione.brief;
  // Chi c'è si legge sempre, in una riga; il brief intero (schede, punti aperti) sta chiuso e si apre con un clic.
  const chi = elenco(riunione.partecipanti).length ? riunione.partecipanti : elenco(brief?.partecipanti);
  const nomi = elenco(chi).map((p) => linkPersona(nomeDi(p), 'nome')).filter(Boolean).join(', ');
  // con SBK, al posto della riga «Con …» c'è chi c'è con quello che SBK ne sa
  const con = sbkDellaRiunione(riunione.sbk, adesso) || (nomi ? `<p class="discreto riunione-con" data-k="con">Con ${nomi}</p>` : '');
  let corpo;
  if (!brief) {
    // senza chi lo prepara (dati veri, cervello spento) non si promette un brief
    corpo = (conBrief ? '<p class="attesa" data-k="attesa"><span class="puntini" aria-hidden="true"><i></i><i></i><i></i></span>' +
      'Sto preparando il brief…</p>' : '') + con;
  } else {
    const persone = elenco(brief.partecipanti);
    const partecipanti = persone.map((p) => schedaPartecipante(p, adesso)).join('');
    const conPunti = Boolean(brief.punti) && Boolean(testo(brief.punti.risposta));
    const punti = conPunti
      ? `<p class="testo-sbk" lang="en">${esc(brief.punti.risposta)}</p>${fonti(brief.punti.fonti)}`
      : `<p class="discreto">${senza ? 'Non ci sono punti aperti per questa riunione.' : 'In memoria non ci sono punti aperti per questa riunione.'}</p>`;
    const piede = [];
    if (brief.preparato) piede.push(`brief preparato ${esc(tempoFa(brief.preparato, adesso))}`);
    if (brief.provvisorio === true) {
      piede.push(brief.conSbk === true
        ? '<span class="etichetta etichetta-verde">dal cervello, con SBK</span>'
        : '<span class="etichetta etichetta-provvisoria">provvisorio, senza SBK</span>');
    }
    const promesse = persone.reduce((n, p) => n + elenco(p?.promesse).filter((x) => testo(x)).length, 0);
    const nota = [
      persone.length ? `${persone.length} ${plurale(persone.length, 'persona', 'persone')}` : '',
      promesse ? `${promesse} ${plurale(promesse, 'promessa aperta', 'promesse aperte')}` : '',
      conPunti ? 'punti aperti' : '',
    ].filter(Boolean).join(' · ');
    corpo = con + piega('Brief', (partecipanti ? `<div class="partecipanti" data-k="partecipanti">${partecipanti}</div>` : '') +
      `<div class="punti" data-k="punti"><h4 class="mini-titolo">Punti aperti</h4>${punti}</div>` +
      (piede.length ? `<p class="discreto piede" data-k="piede">${piede.join(' ')}</p>` : ''), 'brief', { nota });
  }
  return `<article class="scheda riunione" id="${esc(idDom('riunione', riunione.id))}" data-k="${esc(riunione.id)}">` +
    `<header class="riunione-testa">${icona('orologio')}<div><h3>${esc(riunione.titolo)}</h3>` +
    `<p class="riunione-quando">${quando.join(' · ')}</p></div>` +
    linkEsterno(riunione.link, 'Apri la riunione', { classe: 'bottone riunione-apri', conIcona: true }) +
    `</header>${corpo}</article>`;
}

// Quello che SBK sa di chi c'è in una riunione (`riunione.sbk`, lib/sbk/riunioni.mjs): per ognuno come lo conosci
// (direttamente, attraverso qualcuno, SBK ne sa qualcosa, nuovo per te), cerchia, ultimo contatto, azienda; poi chi fra
// loro si conosce già. Senza SBK il blocco non c'è.
const COME_LA_CONOSCI = {
  diretta: ['la conosci', 'pillola-verde'],
  tramite: ['attraverso', 'pillola-accento'],
  nota: ['SBK la conosce', 'pillola-spenta'],
  nuova: ['nuova per te', 'pillola-ambra'],
};

function sbkDellaRiunione(s, adesso) {
  if (!s || typeof s !== 'object') return '';
  const persone = elenco(s.persone).filter((p) => p && testo(p.nome) && scelta(COME_LA_CONOSCI, p.come));
  if (!persone.length) return '';
  const righe = persone.map((p) => {
    const [parola, tono] = scelta(COME_LA_CONOSCI, p.come);
    const come = p.come === 'tramite' && testo(p.tramite?.nome) ? `${parola} ${p.tramite.nome}` : parola;
    const dettagli = [
      scelta(CERCHIE, p.cerchia) || '',
      testo(p.ultimoContatto) ? `ultimo contatto ${giorniFa(p.ultimoContatto, adesso)}` : '',
      testo(p.azienda),
    ].filter(Boolean);
    // chi è nuovo per te SBK non lo conosce: la sua scheda si apre per nome, come nella riga «Con …»
    const chi = p.come === 'nuova' ? { nome: p.nome, email: null } : p;
    return `<li class="sbk-partecipante">${personaRete(chi)}<span class="pillola ${tono}">${esc(come)}</span>` +
      (dettagli.length ? `<span class="discreto">${esc(dettagli.join(' · '))}</span>` : '') + '</li>';
  }).join('');
  const fra = elenco(s.fraLoro).filter((l) => l && testo(l.a?.nome) && testo(l.b?.nome)).slice(0, 3)
    .map((l) => `${l.a.nome} e ${l.b.nome} ${legameInParole(l.legame)}`);
  return '<div class="sbk-riunione" data-k="sbk">' +
    '<span class="mini-titolo">Chi c\'è, secondo SBK</span>' +
    `<ul class="sbk-partecipanti">${righe}</ul>` +
    (fra.length ? `<p class="discreto sbk-fra">Fra loro: ${esc(fra.join('; '))}.</p>` : '') + '</div>';
}

/**
 * Chi prepara il brief prima delle riunioni: il cervello (o SBK, con i dati di esempio). Con i dati veri e il cervello
 * spento nessuno lo prepara: allora la pagina non promette un brief che non arriva.
 */
export function briefInArrivo(dati) {
  return !(modoDi(dati) === 'vero' && dati?.cervello && typeof dati.cervello === 'object' && dati.cervello.acceso !== true);
}

function rigaPiuTardi({ riunione }, adesso, soglia, conBrief = true) {
  const giorno = giornoDi(riunione.inizio);
  const oggi = giorno === giornoDi(adesso);
  const quando = (oggi ? '' : giorniFa(giorno, adesso) + ' ') + ora(riunione.inizio);
  const nomi = elenco(riunione.partecipanti).map(nomeDi).filter(Boolean).join(', ');
  const nuove = finito(riunione.sbk?.conti?.nuova) ? riunione.sbk.conti.nuova : 0;
  const nota = [riunione.brief ? 'brief pronto' : conBrief ? `il brief arriva ${soglia} minuti prima` : '',
    nuove ? `${nuove} ${plurale(nuove, 'persona nuova', 'persone nuove')} per te` : ''].filter(Boolean).join(' · ');
  return `<li class="tardi" id="${esc(idDom('riunione', riunione.id))}" data-k="${esc(riunione.id)}">` +
    `<span class="tardi-ora num">${esc(quando)}</span>` +
    `<span class="tardi-corpo"><span class="tardi-titolo">${esc(riunione.titolo)}</span>` +
    (nomi ? `<span class="discreto">${esc(nomi)}</span>` : '') +
    linkEsterno(riunione.link, 'Apri la riunione', { classe: 'collegamento tardi-apri' }) + '</span>' +
    (nota ? `<span class="tardi-nota discreto">${esc(nota)}</span>` : '') + '</li>';
}

// Il task che ha quel codice (ES-12), se è nell'elenco: serve a collegare una PR al suo task.
function taskDiCodice(dati, codice) {
  const cercato = testo(codice).trim().toLowerCase();
  if (!cercato) return null;
  return elenco(dati?.task).find((t) => t && testo(t.codice).trim().toLowerCase() === cercato) || null;
}

function rigaPr(pr, dati, adesso) {
  const { classe, parole } = controlliPr(pr.controlli);
  const numero = testo(pr.numero).trim();
  const meta = [];
  if (testo(pr.repo)) meta.push(`<span class="pr-repo">${esc(pr.repo)}</span>`);
  if (pr.bozza === true) meta.push('<span class="etichetta">bozza</span>');
  const revisione = testo(pr.revisione).trim();
  if (revisione) {
    const colore = scelta(REVISIONI, revisione);
    meta.push(`<span class="etichetta${colore ? ' etichetta-' + colore : ''}">${esc(revisione)}</span>`);
  }
  const quando = tempoFa(pr.aggiornata, adesso);
  if (quando) meta.push(`<span class="pr-quando">aggiornata ${esc(quando)}</span>`);
  const codice = testo(pr.task).trim();
  if (codice) {
    const task = taskDiCodice(dati, codice);
    meta.push(task
      ? `<a class="etichetta fonte-manager pr-task" href="${esc(hrefRif({ tipo: 'task', id: task.id }))}">${esc(codice)}</a>`
      : `<span class="etichetta fonte-manager">${esc(codice)}</span>`);
  }
  return `<li class="pr" data-k="${esc(testo(pr.repo) + '#' + numero)}">` +
    `<span class="pr-numero num">${numero ? '#' + esc(numero) : ''}</span>` +
    `<div class="pr-corpo"><span class="pr-titolo">${esc(pr.titolo)}</span>` +
    (meta.length ? `<span class="pr-meta">${meta.join('')}</span>` : '') + '</div>' +
    `<div class="pr-lato"><span class="pillola pillola-${classe}">${parole}</span>` +
    linkEsterno(pr.link, 'Apri su GitHub') + '</div></li>';
}

function schedaDecisione(d, ui) {
  const chiave = 'decisione:' + d.id;
  const fermo = Boolean(ui.inCorso[chiave]);
  const persona = nomeDi(d.persona);
  // la conferma di un comando: quello che conta è il comando esatto, così com'è stato fermato. La spiegazione è
  // del cervello, e si dice: la persona decide guardando il comando, non il racconto.
  const conferma = d.tipo === 'conferma' && testo(d.comando);
  const corpo = conferma
    ? `<pre class="decisione-comando" data-k="comando">${esc(d.comando)}</pre>` +
      (testo(d.cartella) ? `<p class="decisione-dove" data-k="dove">nella cartella ${esc(d.cartella)}</p>` : '') +
      (testo(d.dettaglio) ? `<p class="decisione-dettaglio" data-k="dettaglio">Il cervello dice: ${esc(d.dettaglio)}</p>` : '')
    : (testo(d.dettaglio) ? `<p class="decisione-dettaglio">${esc(d.dettaglio)}</p>` : '');
  return `<article class="scheda decisione" data-k="${esc(d.id)}">` +
    `<p class="decisione-domanda">${esc(d.domanda)}</p>` +
    corpo +
    '<div class="azioni">' +
    bottone({ azione: 'decisione-si', id: d.id, etichetta: conferma ? 'Sì, una volta' : 'Sì', icona: 'spunta', classe: 'bottone-pieno', fermo,
      dati: { risposta: 'si' } }) +
    bottone({ azione: 'decisione-no', id: d.id, etichetta: 'No', icona: 'chiudi', fermo, dati: { risposta: 'no' } }) +
    (persona ? `<a class="collegamento" data-k="scheda" href="${esc(hrefPersona(persona))}">Apri la scheda di ${esc(persona)}</a>` : '') +
    '</div>' + errore(ui, chiave) + '</article>';
}

// Le sezioni del giorno che hanno almeno una voce, con il titolo in italiano.
function sezioniGiorno(giorno) {
  return elenco(giorno?.sezioni).filter((s) => s && elenco(s.voci).length)
    .map((s) => ({ chiave: testo(s.chiave), titolo: scelta(TITOLI_GIORNO, s.chiave) || testo(s.titolo) || 'Altro', voci: elenco(s.voci) }));
}

// Una voce del giorno: titolo, testo (tagliato a due righe se è lungo) e la cosa da fare.
function voceGiorno(v, urgente) {
  return `<li class="voce-giorno${urgente ? ' urgente' : ''}">` +
    (urgente ? `<span class="segno-urgente">${icona('avviso', 'Urgente')}</span>` : '') +
    '<div class="voce-giorno-corpo">' +
    (testo(v?.titolo) ? `<h4>${esc(v.titolo)}</h4>` : '') +
    testoLungo(v?.testo, 'testo-sbk', { lang: 'en' }) +
    (testo(v?.azione) ? `<p class="da-fare"><span class="da-fare-etichetta">Da fare:</span> <span lang="en">${esc(v.azione)}</span></p>` : '') +
    '</div></li>';
}

// Il primo avvio guidato (`dati.primoAvvio`, lib/primoavvio.mjs): in modalità vero, finché manca qualcosa, i passi
// che mancano e cosa fare per ognuno. Quando sono fatti tutti la sezione non c'è.
function sezionePrimoAvvio(p) {
  const passi = elenco(p?.passi).filter((x) => x && testo(x.titolo));
  const mancano = passi.filter((x) => x.fatto !== true);
  if (!passi.length || !mancano.length) return '';
  const fatti = passi.length - mancano.length;
  const righe = mancano.map((x) => `<li class="passo-avvio" data-k="${esc(testo(x.chiave))}">` +
    `<span class="passo-avvio-segno" aria-hidden="true"></span><div class="passo-avvio-corpo"><h4>${esc(x.titolo)}</h4>` +
    (testo(x.come) ? `<p class="passo-avvio-come">${esc(x.come)}</p>` : '') + '</div></li>').join('');
  return sezione('Per cominciare', `<p class="discreto" data-k="avvio-conto">${fatti} ${plurale(fatti, 'passo fatto', 'passi fatti')} su ${passi.length}. ` +
    'Quando sono fatti tutti, questa parte sparisce.</p>' + `<ul class="passi-avvio">${righe}</ul>`, 'avvio', { conta: mancano.length, id: 'oggi-avvio' });
}

// Gli avvisi di SBK (`dati.avvisi`, lib/sbk/avvisi.mjs), al posto dei messaggi che il suo monitor manda in Slack: la
// preparazione non riuscita, i dati vecchi, gli impegni scaduti o entro domani, il disco. I gravi in rosso come le
// urgenze, gli altri in ambra. Testi di Jarvis, in italiano.
function avvisiDaMostrare(avvisi) {
  return elenco(avvisi).filter((a) => a && testo(a.titolo) && testo(a.testo)).slice(0, 6);
}

function vociAvvisi(voci) {
  return voci.map((a) => `<li class="voce-giorno${a.grave === true ? ' urgente' : ' avviso-lieve'}" data-k="${esc(testo(a.chiave))}">` +
    `<span class="segno-urgente">${icona('avviso', a.grave === true ? 'Grave' : 'Avviso')}</span>` +
    `<div class="voce-giorno-corpo"><h4>${esc(a.titolo)}</h4><p class="avviso-testo">${esc(a.testo)}</p>` +
    (testo(a.azione) ? `<p class="da-fare"><span class="da-fare-etichetta">Da fare:</span> ${esc(a.azione)}</p>` : '') + '</div></li>').join('');
}

// Il mattino secondo SBK (`dati.mattino`, lib/sbk/mattino.mjs): riunioni, risposte da dare, impegni, relazioni, in una
// riga ciascuno. Sta in «Il giorno» solo finché il riassunto di oggi non c'è.
function mattinoSbk(m, avvisi) {
  // gli impegni che sono già negli avvisi di SBK, nel mattino non si ripetono
  const giaAvvisati = elenco(avvisi).some((a) => a && a.chiave === 'impegni');
  const voci = elenco(m?.voci).filter((v) => v && testo(v.titolo) && testo(v.testo) && !(giaAvvisati && v.chiave === 'impegni')).slice(0, 6);
  if (!voci.length) return '';
  return '<div class="mattino" data-k="mattino"><span class="mini-titolo">Il mattino secondo SBK</span><ul class="mattino-voci">' +
    voci.map((v) => `<li class="mattino-voce"><strong>${esc(v.titolo)}</strong> <span>${esc(v.testo)}</span></li>`).join('') +
    '</ul></div>';
}

// Il riassunto del giorno in poche righe (il resto si apre con «mostra tutto»), oppure la frase che dice
// perché non c'è ancora.
function riassuntoGiorno(giorno, dati, adesso) {
  if (!giorno) {
    const mattino = mattinoSbk(dati?.mattino, dati?.avvisi);
    // in modalità vero il riassunto lo scrive il cervello, con SBK o senza: il giro non lo chiede a nessuno
    if (senzaSbk(dati) || modoDi(dati) === 'vero') {
      return mattino + '<p class="nota-riga" data-k="riassunto">Il riassunto del giorno lo prepara il cervello alla prima lettura delle fonti.</p>';
    }
    if (mattino) return mattino;
    return !dati?.giro?.ultimo
      ? '<p class="nota-riga" data-k="riassunto"><span class="puntini" aria-hidden="true"><i></i><i></i><i></i></span>' +
        '<span><strong>Sto facendo il primo giro…</strong> Chiedo a SBK il brief di oggi, le email da rispondere, i task e chi si sta raffreddando.</span></p>'
      : '<p class="nota-riga" data-k="riassunto"><span><strong>Il brief di oggi non è ancora arrivato.</strong> Lo richiedo al prossimo giro.</span></p>';
  }
  const aggiornato = giorno.aggiornato ? tempoFa(giorno.aggiornato, adesso) : '';
  // il server manda il mattino solo quando il riassunto non è di oggi: allora sta sopra quello vecchio
  return mattinoSbk(dati?.mattino, dati?.avvisi) + '<div class="riassunto" data-k="riassunto">' +
    testoLungo(giorno.sintesi, 'sintesi', { lang: 'en' }) +
    (aggiornato ? `<p class="discreto giorno-agg">aggiornato ${esc(aggiornato)}</p>` : '') + '</div>';
}

// Chi si sta raffreddando: una riga per persona, con quante volte il suo ritmo e il livello in parola.
function listaRaffreddano(raffreddamento) {
  const righe = elenco(raffreddamento?.righe).filter(Boolean);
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
  const avvisi = raffreddamento?.avvisi;
  const piede = avvisi && finito(avvisi.fatti) && finito(avvisi.massimo)
    ? `<p class="discreto piede">${avvisi.fatti} ${plurale(avvisi.fatti, 'avviso', 'avvisi')} oggi su ${avvisi.massimo} al massimo</p>`
    : '';
  return `<ul class="raffreddano">${voci}</ul>${piede}`;
}

// Quando comincia una riunione che non è «tra poco»: «alle 11:08», «domani alle 09:00».
function quandoRiunione(inizio, adesso) {
  const giorno = giornoDi(inizio);
  return (giorno === giornoDi(adesso) ? '' : giorniFa(giorno, adesso) + ' ') + 'alle ' + ora(inizio);
}

/**
 * I conti di «Oggi» che la frase in cima dice in parole: urgenze del giorno, risposte da dare, task che aspettano
 * la persona.
 */
export function numeriOggi(dati) {
  return {
    urgenze: sezioniGiorno(dati?.giorno).filter((s) => s.chiave === 'urgente').reduce((n, s) => n + s.voci.length, 0),
    risposte: elenco(dati?.bozze).filter((b) => b?.stato === 'pronta').length,
    aspettano: elenco(dati?.task).filter((t) => t && t.stato === 'aspetta te').length,
  };
}

// ───────────────────────────── la frase in cima a Oggi ─────────────────────────────

// «a», «a e b», «a, b e c».
function inFila(pezzi) {
  return pezzi.length < 2 ? pezzi.join('') : `${pezzi.slice(0, -1).join(', ')} e ${pezzi[pezzi.length - 1]}`;
}

// Un pezzo della frase che porta dove sta il resto. Il numero, se c'è, prende il colore della cosa: ambra per
// quello che aspetta te (come i numeri accanto alle viste), rosso per le urgenze; la riunione ha l'accento.
function linkFrase(href, dentro, tono = '') {
  return `<a class="adesso-link${tono ? ' adesso-' + tono : ''}" href="${esc(href)}">${dentro}</a>`;
}

function contoFrase(n, uno, molti) {
  return `<span class="num">${n}</span> ${plurale(n, uno, molti)}`;
}

/**
 * La frase in cima a Oggi: in parole, cosa tocca alla persona adesso e cosa viene dopo. In ordine: la riunione tra
 * poco, i passi per cominciare, le domande aperte, le urgenze, gli avvisi di SBK, le risposte da dare, i task che
 * aspettano lei; in fondo la prossima riunione. Ogni pezzo porta dove sta il resto. Usa solo i dati che la pagina ha
 * già, contati come nelle sezioni qui sotto e nei numeri accanto alle viste.
 * `chiave` cambia quando cambia la situazione, non quando passano i minuti: app.js la usa per far vedere il cambio.
 * `tipi`: i riquadri che la persona ha nella home. La frase conta solo quello che ha il suo riquadro (le riunioni, le
 * domande, le urgenze…); i passi per cominciare sempre. `null` vuol dire tutto.
 * @returns {{ chiave: string, frase: string, poi: string }} frase e poi sono HTML già protetto
 */
export function fraseOggi(dati, adesso, tipi = null) {
  const conta = (tipo) => !tipi || tipi.has(tipo);
  const n = numeriOggi(dati);
  const { traPoco, piuTardi } = riunioniVicine(dati, adesso);
  const domande = elenco(dati?.decisioni).filter((d) => d && d.stato !== 'si' && d.stato !== 'no').length;
  const passi = elenco(dati?.primoAvvio?.passi).filter((x) => x && testo(x.titolo));
  const avvio = passi.filter((x) => x.fatto !== true).length;

  // In ordine: quello che sta qui sotto nella pagina, poi quello che sta nelle altre viste.
  const coda = [];
  if (avvio) {
    coda.push({ chiave: 'avvio', n: avvio,
      sola: `Per cominciare ${plurale(avvio, 'manca', 'mancano')} ${linkFrase('#oggi/avvio', contoFrase(avvio, 'passo', 'passi'), 'ambra')}.`,
      inFila: linkFrase('#oggi/avvio', contoFrase(avvio, 'passo per cominciare', 'passi per cominciare'), 'ambra') });
  }
  if (domande && conta('decidere')) {
    coda.push({ chiave: 'decidere', n: domande,
      sola: domande === 1 ? `C'è ${linkFrase('#oggi/decidere', 'una domanda per te')}.` : `Ci sono ${linkFrase('#oggi/decidere', contoFrase(domande, 'domanda', 'domande') + ' per te', 'ambra')}.`,
      prima: `Prima rispondi a ${linkFrase('#oggi/decidere', domande === 1 ? 'una domanda' : contoFrase(domande, 'domanda', 'domande'), domande === 1 ? '' : 'ambra')}.`,
      inFila: linkFrase('#oggi/decidere', contoFrase(domande, 'domanda per te', 'domande per te'), 'ambra') });
  }
  if (n.urgenze && conta('urgenze')) {
    const pezzo = linkFrase('#oggi/urgenze', contoFrase(n.urgenze, 'urgenza', 'urgenze'), 'rosso');
    coda.push({ chiave: 'urgenze', n: n.urgenze, sola: `Ti ${plurale(n.urgenze, 'aspetta', 'aspettano')} ${pezzo}.`, inFila: pezzo });
  }
  const avvisi = avvisiDaMostrare(dati?.avvisi);
  if (avvisi.length && conta('avvisi')) {
    // in rosso se ce n'è uno grave, come nella loro sezione
    const pezzo = linkFrase('#oggi/avvisi', contoFrase(avvisi.length, 'avviso di SBK', 'avvisi di SBK'), avvisi.some((a) => a.grave === true) ? 'rosso' : 'ambra');
    coda.push({ chiave: 'avvisi', n: avvisi.length, sola: `${avvisi.length === 1 ? 'C\'è' : 'Ci sono'} ${pezzo}.`, inFila: pezzo });
  }
  if (n.risposte && conta('risposte')) {
    const pezzo = linkFrase('#rispondere', contoFrase(n.risposte, 'risposta da dare', 'risposte da dare'), 'ambra');
    coda.push({ chiave: 'risposte', n: n.risposte, sola: `Ti ${plurale(n.risposte, 'aspetta', 'aspettano')} ${pezzo}.`, inFila: pezzo });
  }
  if (n.aspettano && conta('task')) {
    coda.push({ chiave: 'task', n: n.aspettano,
      sola: `Ti ${plurale(n.aspettano, 'aspetta', 'aspettano')} ${linkFrase('#task', contoFrase(n.aspettano, 'task', 'task'), 'ambra')}.`,
      inFila: linkFrase('#task', `${contoFrase(n.aspettano, 'task', 'task')} che ${plurale(n.aspettano, 'aspetta', 'aspettano')} te`, 'ambra') });
  }

  const chiave = coda.map((c) => `${c.chiave}:${c.n}`);
  const frasi = [];
  let frase;
  const vicina = conta('riunioni') ? traPoco[0] : undefined;
  // c'è qualcosa che aspetta, ma non ha un riquadro nella home: la frase non dice «niente» come se non ci fosse
  const fuori = Boolean(tipi) && ((domande && !conta('decidere')) || (n.urgenze && !conta('urgenze')) || (avvisi.length && !conta('avvisi')) ||
    (n.risposte && !conta('risposte')) || (n.aspettano && !conta('task')) || (traPoco.length && !conta('riunioni')));
  if (vicina) {
    // La riunione tra poco viene prima di tutto: ha un'ora. Le domande (un Sì o un No) si fanno prima di lei.
    const r = vicina.riunione;
    const m = vicina.minuti;
    const nome = unaRiga(r.titolo, 90).trim();
    const riunione = (senzaNome) => nome
      ? `«${linkFrase(hrefRif({ tipo: 'riunione', id: r.id }), esc(nome), 'accento')}»`
      : linkFrase(hrefRif({ tipo: 'riunione', id: r.id }), senzaNome, 'accento');
    const brief = r.brief ? ': il brief è pronto' : briefInArrivo(dati) ? ': sto preparando il brief' : '';
    // i minuti sono quelli di riunioniVicine: gli stessi della scheda «Tra poco»
    if (m > 0) frase = `Tra ${esc(durata(m))} c'è ${riunione('una riunione')}${brief}.`;
    else if (m === 0) frase = `${riunione('La riunione')} comincia adesso${brief}.`;
    else frase = `${riunione('La riunione')} è cominciata da ${esc(durata(-m))}.`;
    chiave.unshift(`riunione:${testo(r.id)}:${Math.sign(vicina.minuti)}:${r.brief ? 'brief' : ''}`);
    // «prima» solo se la riunione deve ancora cominciare: a riunione cominciata la domanda sta con il resto
    const domandePrima = vicina.minuti > 0 ? coda.find((c) => c.chiave === 'decidere') : undefined;
    const resto = coda.filter((c) => c !== domandePrima);
    if (domandePrima) frasi.push(domandePrima.prima);
    if (resto.length) frasi.push(`Poi ${inFila(resto.map((c) => c.inFila))}.`);
  } else if (coda.length) {
    frase = coda[0].sola;
    if (coda.length > 1) frasi.push(`Poi ${inFila(coda.slice(1).map((c) => c.inFila))}.`);
  } else if (!dati?.giro?.ultimo) {
    frase = 'Sto facendo il primo giro.';
    frasi.push('Fra poco qui trovi quello che tocca a te.');
    chiave.push('primo-giro');
  } else if (fuori) {
    frase = 'Nei riquadri della tua home niente chiede una mossa.';
    chiave.push('fuori');
  } else {
    frase = 'Adesso niente chiede una tua mossa.';
  }

  // In fondo la prossima riunione che deve ancora cominciare, se non è già quella della frase.
  const altre = conta('riunioni') ? [...traPoco.slice(1), ...piuTardi].filter((x) => Number.isFinite(x.minuti) && x.minuti > 0) : [];
  if (altre.length) {
    const r = altre[0].riunione;
    // una riunione «tra poco» si dice in minuti, quelle più tarde con l'ora (se l'ora non si legge, in minuti)
    const ore = traPoco.includes(altre[0]) || !ora(r.inizio) ? `tra ${durata(altre[0].minuti)}` : quandoRiunione(r.inizio, adesso);
    const dove = hrefRif({ tipo: 'riunione', id: r.id });
    if (!vicina) frasi.push(`La ${linkFrase(dove, 'prossima riunione')} è ${esc(ore)}.`);
    else if (altre.length === 1) frasi.push(`Più tardi ${linkFrase(dove, 'un\'altra riunione')}, ${esc(ore)}.`);
    else frasi.push(`Più tardi ${linkFrase(dove, `altre <span class="num">${altre.length}</span> riunioni`)}, la prima ${esc(ore)}.`);
    chiave.push(`dopo:${testo(r.id)}:${altre.length}`);
  }
  return { chiave: chiave.join('|') || 'niente', frase, poi: frasi.join(' ') };
}

// ───────────────────────────── la home a riquadri ─────────────────────────────
//
// La vista «Oggi» è la home della persona: una griglia regolare di riquadri che ognuno compone da sé, partendo dal
// vuoto. Ogni riquadro è una cosa che il pannello sa far vedere (la frase, la chat, le riunioni, le domande…) e ha una
// misura sua, in caselle (almeno il minimo del suo tipo). Alla misura piccola un riquadro mostra il numero e la cosa più
// importante; più grande, l'elenco; grande, tutto. Quello che non è nella home resta nelle sue viste. La posizione la
// sceglie la persona, casella per casella, anche con caselle vuote in mezzo (`posiziona` in aspetto.js); l'ordine di
// lettura (riga per riga) è quello della tastiera.

// I riquadri che hanno una vista tutta loro: «Apri» porta lì. Gli altri si aprono nella pagina «dettaglio».
const VISTA_DEL_RIQUADRO = { chat: '#chat', risposte: '#rispondere', task: '#task', persone: '#persone', rete: '#rete', fonti: '#fonti' };

/** Dove porta «Apri» di un riquadro. */
export function hrefRiquadro(tipo) {
  return VISTA_DEL_RIQUADRO[tipo] ?? `#dettaglio/${encodeURIComponent(tipo)}`;
}

/** I riquadri che si possono mettere nella home con questi dati: le PR solo se c'è da dove leggerle. */
export function riquadriDisponibili(dati) {
  // le PR: se ce ne sono, oppure se il server dice che le legge da GitHub (un server di prima non lo dice: vale la modalità vero)
  const prAttive = typeof dati?.prAttive === 'boolean' ? dati.prAttive : modoDi(dati) === 'vero';
  // gli strumenti di lavoro: il loro riquadro solo quando sono collegati
  return [
    ...RIQUADRI.filter((r) => (r.id !== 'pr' || elenco(dati?.pr).length > 0 || prAttive) && (!RIQUADRI_STRUMENTI.includes(r.id) || statoDiretta(dati, r.id).collegata === true)),
    // i riquadri che la persona si è fatta fare su misura (approvati in «Su misura»)
    ...riquadriSuMisura(dati),
  ];
}

/** Il nome di un riquadro: quello del catalogo, o il titolo di un riquadro su misura. */
export function nomeDelRiquadro(tipo, dati) {
  return titoloRiquadroSuMisura(tipo, dati) || nomeRiquadro(tipo, nomeAssistente(dati));
}

/**
 * I riquadri della home. Senza `aspetto` (un server di prima) la proposta, così la pagina non è mai vuota per sbaglio.
 * Un riquadro scelto che adesso non ha da dove leggere (le PR senza GitHub) non si mostra: niente riquadri a metà.
 */
export function homeDi(dati) {
  const a = dati?.aspetto;
  if (!a || typeof a !== 'object') return PROPOSTA.map((q) => ({ ...q }));
  const disponibili = new Set(riquadriDisponibili(dati).map((r) => r.id));
  return homePulita(a.home?.riquadri).filter((q) => disponibili.has(q.tipo));
}

/** Il nome dell'assistente, come lo ha scelto la persona (o quello della configurazione). */
export function nomeAssistente(dati) {
  return testo(dati?.aspetto?.assistente).trim() || testo(dati?.nome).trim() || 'Assistente';
}

// La forma di un contenuto per la misura del riquadro: piccola (numero e cosa più importante), elenco, piena.
function formaDi(misura) {
  if (misura === 'piccolo') return 'piccola';
  if (misura === 'grande' || misura === 'pieno') return 'piena';
  return 'elenco';
}

// Il contenuto piccolo, uguale per tutti: un numero, cosa conta, e la cosa più importante in una riga corta.
function piccolo({ cifra, cosa, dettaglio = '', tono = '', href = '', azione = '' }) {
  return `<div class="q-piccolo${tono ? ' q-' + tono : ''}">` +
    `<p class="q-cifra num">${esc(String(cifra))}</p><p class="q-cosa">${esc(cosa)}</p>` +
    (dettaglio ? `<p class="q-dettaglio">${href ? `<a href="${esc(href)}">${esc(dettaglio)}</a>` : esc(dettaglio)}</p>` : '') +
    azione + '</div>';
}

function vuotoQ(frase, sotto = '') {
  return `<div class="q-vuoto"><p>${esc(frase)}</p>${sotto ? `<p class="discreto">${sotto}</p>` : ''}</div>`;
}

// Un titolo corto, intero se ci sta: quello che va oltre si chiude con i puntini.
function corto(valore, massimo = 48) {
  return unaRiga(valore, massimo);
}

/** Quando comincia una riunione, detto corto per un elenco: «tra 12 min», «in corso», «10:34», «domani 09:00». */
function quandoCorto({ riunione, minuti }, adesso) {
  if (minuti > 0 && minuti <= 60) return `tra ${minuti} min`;
  if (minuti <= 0) return 'in corso';
  const giorno = giornoDi(riunione.inizio);
  return (giorno === giornoDi(adesso) ? '' : `${giorniFa(giorno, adesso)} `) + ora(riunione.inizio);
}

function contenutoFrase(dati, adesso, forma, tipi) {
  const f = fraseOggi(dati, adesso, tipi);
  return `<section class="adesso adesso-${forma}" data-k="adesso" data-chiave="${esc(f.chiave)}" aria-label="Cosa tocca a te">` +
    `<span class="adesso-segno" aria-hidden="true">${segnoIcona(dati)}</span><div class="adesso-testo">` +
    `<p class="adesso-frase">${f.frase}</p>` + (f.poi && forma !== 'piccola' ? `<p class="adesso-poi">${f.poi}</p>` : '') + '</div></section>';
}

function contenutoRiunioni(dati, adesso, forma, senza) {
  const { traPoco, piuTardi, soglia } = riunioniVicine(dati, adesso);
  const tutte = [...traPoco, ...piuTardi];
  if (!tutte.length) return vuotoQ('Nessuna riunione oggi né domani.');
  if (forma === 'piccola') {
    const prima = tutte[0];
    return piccolo({
      cifra: quandoCorto(prima, adesso), cosa: corto(prima.riunione.titolo, 40) || 'Riunione',
      dettaglio: tutte.length > 1 ? `poi ${tutte.length - 1 === 1 ? 'un\'altra' : `altre ${tutte.length - 1}`}` : (prima.riunione.brief ? 'brief pronto' : ''),
      tono: traPoco.length ? 'accento' : '', href: tutte.length > 1 ? hrefRiquadro('riunioni') : '',
    });
  }
  if (forma === 'elenco') {
    return `<ul class="q-elenco q-riunioni">${tutte.slice(0, 6).map((x) => {
      const r = x.riunione;
      const nota = r.brief ? 'brief pronto' : !briefInArrivo(dati) ? '' : x.minuti > soglia ? `il brief arriva ${soglia} min prima` : 'sto preparando il brief';
      return `<li class="q-riga${x.minuti <= soglia ? ' q-presto' : ''}" id="${esc(idDom('riunione', r.id))}" data-k="${esc(r.id)}">` +
        `<span class="q-ora num">${esc(quandoCorto(x, adesso))}</span>` +
        `<span class="q-riga-corpo"><a class="q-titolo" href="${esc(hrefRiquadro('riunioni'))}">${esc(corto(r.titolo, 60))}</a>` +
        (nota ? `<span class="discreto">${esc(nota)}</span>` : '') + '</span></li>';
    }).join('')}</ul>` + (tutte.length > 6 ? `<p class="discreto q-altre">e altre ${tutte.length - 6}</p>` : '');
  }
  return (traPoco.length ? `<span class="mini-titolo">Tra poco</span>${traPoco.map((r) => schedaRiunione(r, adesso, senza, briefInArrivo(dati))).join('')}` : '') +
    (piuTardi.length
      ? `<span class="mini-titolo q-dopo">Più tardi</span><ul class="tardi-elenco">${piuTardi.map((r) => rigaPiuTardi(r, adesso, soglia, briefInArrivo(dati))).join('')}</ul>`
      : '');
}

function contenutoDecidere(dati, forma, u) {
  const decisioni = elenco(dati?.decisioni).filter((d) => d && d.stato !== 'si' && d.stato !== 'no');
  if (!decisioni.length) return vuotoQ('Nessuna domanda aperta.', 'Quando mi serve un tuo Sì o un tuo No, la domanda arriva qui.');
  if (forma === 'piccola') {
    const chi = nomeDi(decisioni[0].persona);
    return piccolo({
      cifra: decisioni.length, cosa: plurale(decisioni.length, 'domanda per te', 'domande per te'), tono: 'ambra',
      dettaglio: chi ? `su ${chi}` : (decisioni[0].tipo === 'conferma' ? 'un comando da confermare' : ''),
      azione: `<a class="q-azione" href="${esc(hrefRiquadro('decidere'))}">Rispondi</a>`,
    });
  }
  return decisioni.map((d) => schedaDecisione(d, u)).join('');
}

function contenutoUrgenze(dati, forma) {
  const voci = sezioniGiorno(dati?.giorno).filter((s) => s.chiave === 'urgente').flatMap((s) => s.voci);
  if (!voci.length) return vuotoQ('Nessuna urgenza.');
  if (forma === 'piccola') {
    return piccolo({ cifra: voci.length, cosa: plurale(voci.length, 'urgenza', 'urgenze'), tono: 'rosso', dettaglio: corto(voci[0]?.titolo, 40), href: hrefRiquadro('urgenze') });
  }
  return `<ul class="voci-giorno urgenti">${voci.map((v) => voceGiorno(v, true)).join('')}</ul>`;
}

function contenutoAvvisi(dati, forma) {
  const voci = avvisiDaMostrare(dati?.avvisi);
  if (!voci.length) return vuotoQ('Nessun avviso.');
  if (forma === 'piccola') {
    return piccolo({ cifra: voci.length, cosa: plurale(voci.length, 'avviso', 'avvisi'), tono: voci.some((a) => a.grave === true) ? 'rosso' : 'ambra', dettaglio: corto(voci[0].titolo, 40), href: hrefRiquadro('avvisi') });
  }
  return `<ul class="voci-giorno urgenti avvisi-sbk">${vociAvvisi(voci)}</ul>`;
}

// Le bozze pronte, nell'elenco di un riquadro: chi aspetta, su cosa, quando è arrivato.
function righeBozze(bozze, adesso, massimo) {
  return `<ul class="q-elenco">${bozze.slice(0, massimo).map((b) => {
    const chi = nomeDi(b.persona) || 'Qualcuno';
    // da Slack conta dove è arrivato (il canale); dalla posta l'oggetto
    const cosa = b.fonte === 'slack' ? testo(b.dove).trim() || testo(b.oggetto).trim() : testo(b.oggettoRicevuto).trim() || testo(b.oggetto).trim() || testo(b.dove).trim();
    const quando = arrivatoFa(b.ricevuto, adesso);
    return `<li class="q-riga" data-k="${esc(b.id)}">${tondino(chi)}<span class="q-riga-corpo">` +
      `<a class="q-titolo" href="${esc(hrefRif({ tipo: 'bozza', id: b.id }))}">${esc(chi)}</a>` +
      `<span class="discreto">${esc([corto(cosa, 50), quando].filter(Boolean).join(' · '))}</span></span></li>`;
  }).join('')}</ul>` + (bozze.length > massimo ? `<p class="discreto q-altre">e altre ${bozze.length - massimo}</p>` : '');
}

function contenutoRisposte(dati, adesso, forma) {
  const pronte = elenco(dati?.bozze).filter((b) => b?.stato === 'pronta');
  if (!pronte.length) return vuotoQ('Nessuna risposta in sospeso.');
  if (forma === 'piccola') {
    const chi = nomeDi(pronte[0].persona);
    return piccolo({ cifra: pronte.length, cosa: plurale(pronte.length, 'risposta da dare', 'risposte da dare'), tono: 'ambra',
      dettaglio: chi ? (pronte.length > 1 ? `${chi} e altri ${pronte.length - 1}` : chi) : '', href: hrefRiquadro('risposte') });
  }
  return righeBozze(pronte, adesso, forma === 'piena' ? 10 : 5);
}

// I messaggi diretti di Slack a cui non hai ancora risposto, dalla lettura diretta: chi, dove, quando (il testo non
// si legge). Ognuno porta alla scheda della persona.
function righeAttese(attese, adesso, quante) {
  return '<ul class="q-elenco">' + attese.slice(0, quante).map((a) => {
    const nome = testo(a.nome) || testo(a.email);
    return `<li class="q-riga" data-k="${esc(`attesa|${testo(a.email) || nome}|${testo(a.quando)}`)}">${tondino(nome)}` +
      `<span class="q-riga-corpo"><a class="q-titolo" href="${esc(hrefPersona(testo(a.email) || nome))}">${esc(nome)}</a>` +
      `<span class="discreto">${esc([testo(a.dove), testo(a.quando) ? tempoFa(a.quando, adesso) : ''].filter(Boolean).join(' · '))}</span></span></li>`;
  }).join('') + '</ul>' + (attese.length > quante ? `<p class="discreto q-altre">e altri ${attese.length - quante}</p>` : '');
}

function contenutoSlack(dati, adesso, forma) {
  const messaggi = elenco(dati?.bozze).filter((b) => b?.stato === 'pronta' && b.fonte === 'slack');
  const diretta = statoDiretta(dati, 'slack');
  const bozzeDi = new Set(messaggi.map((b) => (testo(b.persona?.email) || nomeDi(b.persona)).toLowerCase()));
  // chi ha già una bozza pronta non si ripete
  const attese = diretta.collegata === true
    ? elenco(diretta.attese).filter((a) => (testo(a?.nome) || testo(a?.email)) && !bozzeDi.has((testo(a.email) || testo(a.nome)).toLowerCase()))
    : [];
  const minuti = modoDi(dati) === 'vero' ? dati?.aggiornamento?.fontiMinuti : dati?.giro?.ogniMinuti;
  const nota = diretta.strada === 'claude'
    ? notaSlackConClaude(dati, adesso)
    : `<p class="discreto q-nota-fissa">${finito(minuti) ? `Si aggiorna ogni ${minuti} ${plurale(minuti, 'minuto', 'minuti')}, a ogni lettura delle fonti.` : 'Si aggiorna a ogni lettura delle fonti.'} In tempo reale: in arrivo.</p>`;
  const collegato = messaggi.length > 0 || diretta.collegata === true ||
    elenco(fontiDaCollegare(dati)?.voci).some((v) => /slack/i.test(`${v.id} ${v.nome}`) && v.stato === 'collegata');
  const quanti = messaggi.length + attese.length;
  if (!quanti) {
    return vuotoQ(collegato ? 'Nessun messaggio di Slack aspetta una tua risposta.' : 'Slack non è ancora collegato.',
      collegato ? '' : `<a href="#collega">Collegalo</a>`) + nota;
  }
  if (forma === 'piccola') {
    return piccolo({ cifra: quanti, cosa: plurale(quanti, 'messaggio aspetta', 'messaggi aspettano'), tono: 'ambra',
      dettaglio: messaggi.length ? nomeDi(messaggi[0].persona) : testo(attese[0].nome) || testo(attese[0].email), href: hrefRiquadro(messaggi.length ? 'risposte' : 'slack') });
  }
  const quante = forma === 'piena' ? 10 : 5;
  return (messaggi.length ? righeBozze(messaggi, adesso, quante) : '') +
    (attese.length && messaggi.length < quante ? righeAttese(attese, adesso, quante - messaggi.length) : '') + nota;
}

function contenutoTask(dati, adesso, forma) {
  const aspettano = elenco(dati?.task).filter((t) => t && t.stato === 'aspetta te');
  if (!aspettano.length) return vuotoQ('Nessun task aspetta te.');
  if (forma === 'piccola') {
    const s = testo(aspettano[0].scadenza) ? scadenzaBreve(aspettano[0].scadenza, adesso) : null;
    return piccolo({ cifra: aspettano.length, cosa: plurale(aspettano.length, 'task aspetta te', 'task aspettano te'), tono: 'ambra',
      dettaglio: s?.testo ? `il primo: ${s.testo}` : '', href: hrefRiquadro('task') });
  }
  const massimo = forma === 'piena' ? 10 : 5;
  return `<ul class="q-elenco">${aspettano.slice(0, massimo).map((t) => {
    const s = testo(t.scadenza) ? scadenzaBreve(t.scadenza, adesso) : null;
    return `<li class="q-riga" data-k="${esc(t.id)}"><span class="q-riga-corpo">` +
      `<a class="q-titolo" href="${esc(hrefRif({ tipo: 'task', id: t.id }))}">${esc(corto(t.titolo, 70))}</a>` +
      (nomeDi(t.persona) ? `<span class="discreto">${esc(nomeDi(t.persona))}</span>` : '') + '</span>' +
      (s?.testo ? `<span class="pillola${s.tono ? ` pillola-${s.tono === 'rossa' ? 'rossa' : 'ambra'}` : ''}">${esc(s.testo)}</span>` : '') + '</li>';
  }).join('')}</ul>` + (aspettano.length > massimo ? `<p class="discreto q-altre">e altri ${aspettano.length - massimo}</p>` : '');
}

function contenutoPersone(dati, adesso, forma) {
  const tutte = personeInElenco(dati);
  const totale = finito(dati?.memoria?.totale) ? dati.memoria.totale : tutte.length;
  // senza SBK e senza schede: le persone con cui lavori di più, da quello che ho letto (provvisorio)
  const capite = elenco(dati?.capito?.persone).filter((p) => testo(p?.nome) || testo(p?.email));
  if (!tutte.length && capite.length) {
    if (forma === 'piccola') {
      const prima = testo(capite[0].nome) || testo(capite[0].email);
      return piccolo({ cifra: capite.length, cosa: plurale(capite.length, 'persona con cui lavori di più', 'persone con cui lavori di più'), dettaglio: prima, href: hrefPersona(testo(capite[0].email) || prima) });
    }
    return `<ul class="q-elenco">${capite.slice(0, forma === 'piena' ? 10 : 5).map((p) => {
      const nome = testo(p.nome) || testo(p.email);
      return `<li class="q-riga" data-k="${esc(testo(p.email) || nome)}">${tondino(nome)}<span class="q-riga-corpo">` +
        `<a class="q-titolo" href="${esc(hrefPersona(testo(p.email) || nome))}">${esc(nome)}</a>` +
        (finito(p.volte) ? `<span class="discreto">${esc(plurale(p.volte, '1 contatto', `${p.volte} contatti`))} nelle ultime settimane</span>` : '') + '</span></li>';
    }).join('')}</ul><p class="discreto q-nota-fissa">Provvisorio: da quello che ho letto nelle tue fonti.</p>`;
  }
  if (!tutte.length) return vuotoQ('Ancora nessuna persona.', 'Si riempie leggendo le tue fonti.');
  if (forma === 'piccola') {
    return piccolo({ cifra: totale, cosa: plurale(totale, 'persona che conosco', 'persone che conosco'), dettaglio: `la più vicina: ${tutte[0].nome}`, href: hrefPersona(tutte[0].email || tutte[0].nome) });
  }
  const massimo = forma === 'piena' ? 10 : 5;
  return `<ul class="q-elenco">${tutte.slice(0, massimo).map((p) => {
    const chiave = p.inMemoria && testo(p.email) ? p.email : p.nome;
    const come = [testo(p.cerchia) ? CERCHIE[p.cerchia] || '' : '', testo(p.ultimoContatto) ? giorniFa(p.ultimoContatto, adesso) : ''].filter(Boolean).join(' · ');
    return `<li class="q-riga" data-k="${esc(chiave)}">${tondino(p.nome)}<span class="q-riga-corpo">` +
      `<a class="q-titolo" href="${esc(hrefPersona(chiave))}">${esc(p.nome)}</a>` +
      (come || testo(p.azienda) ? `<span class="discreto">${esc(come || p.azienda)}</span>` : '') + '</span></li>';
  }).join('')}</ul>`;
}

function contenutoRete(dati, forma) {
  const r = dati?.rete;
  if (!r || typeof r !== 'object' || r.assente) return vuotoQ('La rete non c\'è ancora.');
  const n = (x) => (finito(x) ? x : 0);
  if (forma === 'piccola') return piccolo({ cifra: n(r.persone), cosa: plurale(n(r.persone), 'persona nella rete', 'persone nella rete'), dettaglio: `${n(r.gruppi)} ${plurale(n(r.gruppi), 'gruppo', 'gruppi')}`, href: hrefRiquadro('rete') });
  const ponti = elenco(r.ponti).filter((p) => p && testo(p.nome)).slice(0, forma === 'piena' ? 6 : 3);
  return `<p class="q-numeri"><span><strong class="num">${n(r.persone)}</strong> persone</span><span><strong class="num">${n(r.diretti)}</strong> conosciute direttamente</span>` +
    `<span><strong class="num">${n(r.gruppi)}</strong> gruppi</span></p>` +
    (ponti.length ? `<span class="mini-titolo">Chi fa da ponte</span><ul class="righe-rete">${ponti.map((p) => `<li class="riga-rete">${personaRete(p)}<span class="discreto">collega ${esc(String(n(p.gruppi)))} gruppi</span></li>`).join('')}</ul>` : '');
}

function contenutoFonti(dati, adesso, forma) {
  const f = fontiDaCollegare(dati);
  if (!f || !f.voci.length) {
    return f?.collega
      ? vuotoQ('Nessuna fonte collegata.', '<a href="#collega">Collegale in «Collega»</a>')
      : vuotoQ('Nessuna fonte in elenco.', '<a href="#fonti">Vai alle fonti</a>');
  }
  const voci = f.voci.map((v, i) => [v, i]).sort((a, b) => ORDINE_FONTI[a[0].stato] - ORDINE_FONTI[b[0].stato] || a[1] - b[1]).map(([v]) => v);
  const dove = (v) => v.href || (v.id ? hrefFonte(v.id) : '');
  if (forma === 'piccola') {
    const problema = voci.find((v) => v.stato !== 'collegata');
    // dall'elenco della configurazione: collegate su quelle in elenco. Da «Collega»: collegate su quelle che si possono
    // collegare (una con la lettura andata male resta collegata, ed è lei la cosa da dire)
    const cifra = f.collega
      ? `${voci.length}/${Math.max(voci.length, finito(f.offerte) ? f.offerte : 0)}`
      : `${voci.filter((v) => v.stato === 'collegata').length}/${voci.length}`;
    const tutto = f.collega ? 'nessun errore' : 'tutte a posto';
    return piccolo({ cifra, cosa: 'fonti collegate', tono: problema ? 'ambra' : '', dettaglio: problema ? `${problema.nome}: ${STATI_FONTE[problema.stato]}` : tutto, href: (problema && dove(problema)) || hrefRiquadro('fonti') });
  }
  return `<ul class="q-elenco">${voci.map((v) => {
    // da «Collega» anche il dettaglio: la frase dell'errore, quanti task, «sto leggendo» (intera nel titolo)
    const conDettaglio = f.collega && v.dettaglio;
    const sotto = [STATI_FONTE[v.stato], v.letta ? `letta ${tempoFa(v.letta, adesso)}` : '', conDettaglio ? corto(v.dettaglio, 160) : ''].filter(Boolean).join(' · ');
    return `<li class="q-riga" data-k="${esc(v.id || v.nome)}"${conDettaglio ? ` title="${esc(v.dettaglio)}"` : ''}>` +
      `<span class="pallino pallino-${v.stato}" aria-hidden="true"></span><span class="q-riga-corpo">` +
      (dove(v) ? `<a class="q-titolo" href="${esc(dove(v))}">${esc(v.nome)}</a>` : `<span class="q-titolo">${esc(v.nome)}</span>`) +
      `<span class="discreto">${esc(sotto)}</span></span></li>`;
  }).join('')}</ul>`;
}

function contenutoGiorno(dati, adesso, forma) {
  const g = dati?.giorno;
  const altre = sezioniGiorno(g).filter((s) => s.chiave !== 'urgente');
  if (forma === 'piccola') {
    if (!g) return vuotoQ('Il riassunto del giorno non c\'è ancora.');
    const voci = altre.reduce((n, s) => n + s.voci.length, 0);
    return piccolo({ cifra: voci, cosa: plurale(voci, 'cosa da sapere oggi', 'cose da sapere oggi'), dettaglio: g.aggiornato ? `aggiornato ${tempoFa(g.aggiornato, adesso)}` : '', href: hrefRiquadro('giorno') });
  }
  const pieghe = forma === 'piena'
    ? altre.map((s) => piega(s.titolo, `<ul class="voci-giorno">${s.voci.map((v) => voceGiorno(v, false)).join('')}</ul>`, 'voci',
      { conta: s.voci.length, chiave: `giorno:${s.chiave}:${s.titolo}` })).join('')
    : '';
  return riassuntoGiorno(g, dati, adesso) + (pieghe ? `<div class="pieghe" data-k="pieghe">${pieghe}</div>` : '');
}

function contenutoRaffreddano(dati, forma) {
  const r = dati?.raffreddamento;
  const righe = elenco(r?.righe).filter(Boolean);
  if (!righe.length) {
    const f = fraseSbkSenzaDati(dati);
    return f ? vuotoQ(f.titolo, esc(f.sotto)) : vuotoQ('Nessuna relazione si sta raffreddando.');
  }
  if (forma === 'piccola') {
    const freddi = righe.filter((x) => x.livello === 'freddo').length;
    return piccolo({ cifra: righe.length, cosa: plurale(righe.length, 'si raffredda', 'si raffreddano'), tono: freddi ? 'ambra' : '', dettaglio: freddi ? `${freddi} ${plurale(freddi, 'freddo', 'freddi')}: ${righe.find((x) => x.livello === 'freddo')?.nome ?? ''}` : righe[0].nome, href: hrefRiquadro('raffreddano') });
  }
  return listaRaffreddano(r);
}

function contenutoPr(dati, adesso, forma) {
  const pr = elenco(dati?.pr).filter((p) => p && typeof p === 'object');
  if (!pr.length) return vuotoQ('Nessuna PR aperta.');
  if (forma === 'piccola') {
    const rosse = pr.filter((p) => p.controlli === 'rossi').length;
    return piccolo({ cifra: pr.length, cosa: plurale(pr.length, 'PR aperta', 'PR aperte'), tono: rosse ? 'rosso' : '', dettaglio: rosse ? `${rosse} con i controlli rossi` : 'controlli a posto', href: hrefRiquadro('pr') });
  }
  return `<ul class="pr-elenco">${pr.map((p) => rigaPr(p, dati, adesso)).join('')}</ul>`;
}

// ───────────── i riquadri degli strumenti di lavoro (Sentry, PostHog, Clarity, CloudWatch) ─────────────
// Leggono il riassunto dell'ultima lettura (dati.dirette.<id>.riassunto, senza segreti: lo garantisce il server). Si
// offrono nel catalogo solo quando lo strumento è collegato. GitHub ha il riquadro «Le tue PR».

const RIQUADRI_STRUMENTI = ['sentry', 'posthog', 'clarity', 'cloudwatch'];

function rigaStrumento(titolo, dettaglio, link = '') {
  const collegato = linkEsterno(link, titolo);
  return `<li class="strumento-voce"><span class="strumento-titolo">${collegato || esc(titolo)}</span>` +
    (dettaglio ? `<span class="discreto">${esc(dettaglio)}</span>` : '') + '</li>';
}

function strumentoDaCollegare(dati, id, nome) {
  const s = statoDiretta(dati, id);
  if (s.collegata !== true) return vuotoQ(`${nome} non è collegato.`, '<a href="#collega">Collegalo</a>');
  if (!s.riassunto) return vuotoQ(leggeAdesso(s) ? `Sto leggendo ${nome}…` : testo(s.errore) ? `L'ultima lettura di ${nome} non è riuscita.` : `Non ho ancora letto ${nome}.`);
  return '';
}

function contenutoSentry(dati, adesso, forma) {
  const prima = strumentoDaCollegare(dati, 'sentry', 'Sentry');
  if (prima) return prima;
  const r = statoDiretta(dati, 'sentry').riassunto;
  const aperti = finito(r.nonRisolti) ? r.nonRisolti : 0;
  const nuovi = finito(r.nuovi) ? r.nuovi : 0;
  const problemi = elenco(r.problemi).filter((p) => testo(p?.titolo));
  if (!aperti && !problemi.length) return vuotoQ('Nessun problema aperto su Sentry.');
  if (forma === 'piccola') {
    return piccolo({ cifra: `${aperti}${r.piuDi ? '+' : ''}`, cosa: plurale(aperti, 'problema aperto', 'problemi aperti'), tono: nuovi ? 'rosso' : '',
      dettaglio: nuovi ? `${nuovi} ${plurale(nuovi, 'nuovo', 'nuovi')} nelle ultime 24 ore` : corto(problemi[0]?.titolo ?? '', 40), href: hrefRiquadro('sentry') });
  }
  const quanti = forma === 'piena' ? 10 : 4;
  return `<p class="discreto">${esc(`${aperti}${r.piuDi ? '+' : ''} ${plurale(aperti, 'problema aperto', 'problemi aperti')}, ${nuovi} ${plurale(nuovi, 'nuovo', 'nuovi')} nelle ultime 24 ore`)}</p>` +
    `<ul class="strumento-elenco">${problemi.slice(0, quanti).map((p) => rigaStrumento(corto(p.titolo, 70),
      [testo(p.progetto), finito(Number(p.volte)) ? `${p.volte} volte` : '', finito(p.persone) && p.persone ? `${p.persone} persone` : '', testo(p.ultimaVolta) ? tempoFa(p.ultimaVolta, adesso) : ''].filter(Boolean).join(' · '),
      p.link)).join('')}</ul>`;
}

const cifra = (v) => (finito(v) ? v.toLocaleString('it-IT') : '–');

function contenutoPosthog(dati, adesso, forma) {
  const prima = strumentoDaCollegare(dati, 'posthog', 'PostHog');
  if (prima) return prima;
  const r = statoDiretta(dati, 'posthog').riassunto;
  const sett = r.settimana && typeof r.settimana === 'object' ? r.settimana : {};
  const giorni = elenco(r.giorni).filter((g) => testo(g?.giorno));
  const oggi = giorni[giorni.length - 1];
  if (forma === 'piccola') {
    return piccolo({ cifra: cifra(sett.utenti), cosa: 'persone in 7 giorni', dettaglio: oggi && finito(oggi.utenti) ? `${cifra(oggi.utenti)} oggi` : testo(r.progetto), href: hrefRiquadro('posthog') });
  }
  const righe = [
    ['Persone', sett.utenti], ['Pagine viste', sett.pagine], ['Eventi', sett.eventi],
  ].map(([cosa, v]) => `<li class="strumento-voce"><span class="strumento-titolo">${esc(cosa)}: <strong class="num">${esc(cifra(v))}</strong></span></li>`).join('');
  const perGiorno = forma === 'piena' && giorni.length
    ? `<ul class="strumento-elenco">${giorni.slice().reverse().map((g) => rigaStrumento(dataBreve(g.giorno), `${cifra(g.utenti)} persone · ${cifra(g.pagine)} pagine viste`)).join('')}</ul>`
    : '';
  return `<p class="discreto">${esc([testo(r.progetto), 'ultimi 7 giorni'].filter(Boolean).join(' · '))}</p><ul class="strumento-elenco">${righe}</ul>${perGiorno}`;
}

function contenutoClarity(dati, adesso, forma) {
  const prima = strumentoDaCollegare(dati, 'clarity', 'Clarity');
  if (prima) return prima;
  const r = statoDiretta(dati, 'clarity').riassunto;
  const s = r.segnali && typeof r.segnali === 'object' ? r.segnali : {};
  const rabbia = finito(s.clicRabbia?.sessioni) ? s.clicRabbia.sessioni : null;
  if (forma === 'piccola') {
    return piccolo({ cifra: cifra(r.sessioni), cosa: 'visite nelle ultime 24 ore', tono: rabbia ? 'ambra' : '', dettaglio: rabbia ? `${cifra(rabbia)} con clic di rabbia` : (finito(r.utenti) ? `${cifra(r.utenti)} persone` : ''), href: hrefRiquadro('clarity') });
  }
  const segnali = [
    ['Clic di rabbia', s.clicRabbia], ['Clic a vuoto', s.clicMorti], ['Ritorni rapidi', s.ritornoRapido], ['Errori nella pagina', s.erroriScript],
  ].filter(([, v]) => finito(v?.sessioni)).map(([cosa, v]) => rigaStrumento(`${cosa}: ${cifra(v.sessioni)}`, finito(v.percentuale) ? `${v.percentuale}% delle visite` : ''));
  const pagine = elenco(r.pagine).filter((p) => testo(p?.indirizzo)).slice(0, forma === 'piena' ? 10 : 3)
    .map((p) => rigaStrumento(corto(p.indirizzo, 60), finito(p.visite) ? `${cifra(p.visite)} visite` : ''));
  return `<p class="discreto">${esc(`${cifra(r.sessioni)} visite${finito(r.utenti) ? `, ${cifra(r.utenti)} persone` : ''} nelle ultime 24 ore`)}</p>` +
    (segnali.length ? `<ul class="strumento-elenco">${segnali.join('')}</ul>` : '') +
    (pagine.length ? `<p class="discreto">Le pagine più viste</p><ul class="strumento-elenco">${pagine.join('')}</ul>` : '');
}

function contenutoCloudwatch(dati, adesso, forma) {
  const prima = strumentoDaCollegare(dati, 'cloudwatch', 'CloudWatch');
  if (prima) return prima;
  const r = statoDiretta(dati, 'cloudwatch').riassunto;
  const inAllarme = finito(r.inAllarme) ? r.inAllarme : 0;
  const allarmi = elenco(r.allarmi).filter((a) => testo(a?.nome));
  const c = r.conteggi && typeof r.conteggi === 'object' ? r.conteggi : {};
  const piu = r.completo === false ? '+' : '';
  if (forma === 'piccola') {
    return piccolo({ cifra: `${inAllarme}${inAllarme ? piu : ''}`, cosa: plurale(inAllarme, 'allarme suona', 'allarmi suonano'), tono: inAllarme ? 'rosso' : '',
      dettaglio: inAllarme ? corto(allarmi[0]?.nome ?? '', 40) : `tutto a posto in ${testo(r.regione) || 'AWS'}`, href: hrefRiquadro('cloudwatch') });
  }
  if (!inAllarme) {
    return vuotoQ(`Nessun allarme suona in ${testo(r.regione) || 'AWS'}.`, finito(c.tutti) ? esc(`${c.tutti} ${plurale(c.tutti, 'allarme controllato', 'allarmi controllati')}${finito(c.datiInsufficienti) && c.datiInsufficienti ? `, ${c.datiInsufficienti} senza dati sufficienti` : ''}.`) : '');
  }
  return `<p class="discreto">${esc(`${inAllarme}${piu} ${plurale(inAllarme, 'allarme suona', 'allarmi suonano')} in ${testo(r.regione) || 'AWS'}`)}</p>` +
    `<ul class="strumento-elenco">${allarmi.slice(0, forma === 'piena' ? 10 : 4).map((a) => rigaStrumento(corto(a.nome, 70),
      [testo(a.metrica), testo(a.dal) ? `scattato ${tempoFa(a.dal, adesso)}` : '', forma === 'piena' ? corto(a.motivo ?? '', 120) : ''].filter(Boolean).join(' · '))).join('')}</ul>`;
}

// La chat non si disegna qui: il riquadro ha il posto, e app.js ci sposta la chat vera (casella e messaggi), che è una
// sola in tutta la pagina. Nell'anteprima del catalogo c'è un disegno finto.
function contenutoChat(dati, forma, anteprima) {
  if (anteprima) return `<div class="chat-finta"><p class="discreto">${esc(nomeAssistente(dati))}: ciao, cosa ti serve?</p><span class="chat-finta-casella">Scrivi a ${esc(nomeAssistente(dati))}…</span></div>`;
  return `<div class="posto-chat posto-${forma}" data-posto="chat" data-esterno="1"></div>`;
}

/** Il contenuto di un riquadro alla sua misura. `anteprima`: per il catalogo (niente chat vera). */
export function contenutoRiquadro(tipo, misura, dati, adesso, ui = null, { tipi = null, anteprima = false } = {}) {
  const u = uiPiena(ui);
  const forma = formaDi(misura);
  switch (tipo) {
    case 'frase': return contenutoFrase(dati, adesso, forma, tipi);
    case 'chat': return contenutoChat(dati, forma, anteprima);
    case 'riunioni': return contenutoRiunioni(dati, adesso, forma, senzaSbk(dati));
    case 'decidere': return contenutoDecidere(dati, forma, u);
    case 'urgenze': return contenutoUrgenze(dati, forma);
    case 'avvisi': return contenutoAvvisi(dati, forma);
    case 'risposte': return contenutoRisposte(dati, adesso, forma);
    case 'task': return contenutoTask(dati, adesso, forma);
    case 'slack': return contenutoSlack(dati, adesso, forma);
    case 'sentry': return contenutoSentry(dati, adesso, forma);
    case 'posthog': return contenutoPosthog(dati, adesso, forma);
    case 'clarity': return contenutoClarity(dati, adesso, forma);
    case 'cloudwatch': return contenutoCloudwatch(dati, adesso, forma);
    case 'persone': return contenutoPersone(dati, adesso, forma);
    case 'rete': return contenutoRete(dati, forma);
    case 'fonti': return contenutoFonti(dati, adesso, forma);
    case 'giorno': return contenutoGiorno(dati, adesso, forma);
    case 'raffreddano': return contenutoRaffreddano(dati, forma);
    case 'pr': return contenutoPr(dati, adesso, forma);
    default: return contenutoRiquadroSuMisura(tipo, forma, dati, adesso, anteprima);
  }
}

// Le ancore a cui portano la frase e gli indirizzi #oggi/<…>: l'id del riquadro.
const ANCORA_DEL_RIQUADRO = { decidere: 'oggi-decidere', urgenze: 'oggi-urgenze', avvisi: 'oggi-avvisi', riunioni: 'oggi-riunioni' };

// In modifica, sotto ogni riquadro: la maniglia, quante caselle occupa e «togli». Con quattro colonne il riquadro si
// prende con il puntatore (o con la tastiera) e ha le maniglie per la misura sul bordo destro, in basso e nell'angolo.
function comandiRiquadro(q, nome, libero) {
  return `<div class="riquadro-comandi" role="group" aria-label="${esc(`Riquadro ${nome}: posto, misura, togli`)}" data-k="comandi">` +
    (libero ? `<span class="maniglia" aria-hidden="true" title="Trascina per spostare">${icona('maniglia')}</span>` : '') +
    `<span class="misura-caselle" data-k="caselle">${q.larghezza} × ${q.altezza}</span>` +
    `<button type="button" class="comando comando-togli" data-k="togli" data-azione="home-togli" data-id="${q.tipo}" title="Togli dalla home">${icona('chiudi')}<span class="solo-lettori">Togli ${esc(nome)} dalla home</span></button></div>` +
    (libero
      ? '<span class="maniglia-misura maniglia-destra" data-misura-verso="destra" aria-hidden="true" title="Tira per allargare o stringere"></span>' +
        '<span class="maniglia-misura maniglia-basso" data-misura-verso="basso" aria-hidden="true" title="Tira per allungare o accorciare"></span>' +
        '<span class="maniglia-misura maniglia-angolo" data-misura-verso="angolo" aria-hidden="true" title="Tira per cambiare la misura"></span>'
      : '');
}

function riquadro(q, dati, adesso, u, { modifica, tipi, libero }) {
  const nome = nomeDelRiquadro(q.tipo, dati);
  const id = ANCORA_DEL_RIQUADRO[q.tipo] ?? `riquadro-${q.tipo}`;
  const classi = `riquadro q-${q.tipo} m-${q.misura} r-${q.riga} c-${q.colonna} l-${q.larghezza} a-${q.altezza}`;
  const apri = q.tipo === 'frase' ? '' : `<a class="riquadro-apri" href="${esc(hrefRiquadro(q.tipo))}">Apri<span class="solo-lettori"> ${esc(nome)}</span></a>`;
  const posto = `colonna ${q.colonna}, riga ${q.riga}, ${q.larghezza} × ${q.altezza} caselle`;
  const mano = modifica && libero
    ? ` data-sposta="${q.tipo}" tabindex="0" aria-roledescription="riquadro spostabile" aria-describedby="home-istruzioni" aria-label="${esc(`${nome}: ${posto}`)}"`
    : '';
  return `<section class="${classi}" id="${id}" data-k="q-${q.tipo}" aria-labelledby="titolo-${q.tipo}" data-colonna="${q.colonna}" data-riga="${q.riga}" ` +
    `data-larghezza="${q.larghezza}" data-altezza="${q.altezza}"${mano}>` +
    `<header class="riquadro-testa"><h2 class="riquadro-titolo" id="titolo-${q.tipo}">${esc(nome)}</h2>${modifica ? '' : apri}</header>` +
    `<div class="riquadro-corpo"${modifica ? ' inert' : ''}>${contenutoRiquadro(q.tipo, q.misura, dati, adesso, u, { tipi })}</div>` +
    (modifica ? comandiRiquadro(q, nome, libero) : '') + '</section>';
}

// Il catalogo dei riquadri da aggiungere: nome, a cosa serve, un'anteprima con i dati veri, e «Aggiungi».
function catalogo(dati, adesso, u, presenti) {
  const voci = riquadriDisponibili(dati).filter((r) => !presenti.has(r.id));
  return '<div class="catalogo-velo" data-k="catalogo" data-azione="home-catalogo-chiudi"></div>' +
    '<div class="catalogo" role="dialog" aria-modal="true" aria-labelledby="catalogo-titolo" data-k="catalogo-finestra">' +
    '<header class="catalogo-testa"><h2 id="catalogo-titolo" tabindex="-1">Cosa vuoi aggiungere?</h2>' +
    `<button type="button" class="bottone bottone-quieto" data-k="chiudi" data-azione="home-catalogo-chiudi">${icona('chiudi')}<span>Chiudi</span></button></header>` +
    (voci.length
      ? `<ul class="catalogo-voci">${voci.map((r) => {
        const misura = r.misura;
        return `<li class="catalogo-voce" data-k="${r.id}">` +
          `<div class="anteprima m-${misura}" aria-hidden="true" inert><div class="anteprima-dentro">${contenutoRiquadro(r.id, misura === 'grande' ? 'largo' : misura, dati, adesso, u, { anteprima: true })}</div></div>` +
          `<div class="catalogo-parole"><h3 class="catalogo-nome">${esc(nomeDelRiquadro(r.id, dati))}</h3><p class="catalogo-serve">${esc(r.serve)}</p></div>` +
          `<button type="button" class="bottone" data-k="aggiungi" data-azione="home-scegli" data-id="${r.id}">${icona('piu')}<span>Aggiungi<span class="solo-lettori"> ${esc(nomeDelRiquadro(r.id, dati))}</span></span></button></li>`;
      }).join('')}</ul>`
      : '<p class="discreto">Nella home ci sono già tutti i riquadri.</p>') +
    '</div>';
}

/**
 * La vista «Oggi»: la home a riquadri. Vuota, chiede «Cosa vuoi avere sotto controllo nella home?» e mostra le zone
 * con il «+». In modifica ogni riquadro ha i suoi comandi (misura, prima, dopo, togli) e si trascina.
 * `ui.colonne` lo dice app.js dalla larghezza (4 o 2); `ui.modifica` e `ui.catalogo` sono della pagina.
 */
export function vistaOggi(dati, adesso, ui = null) {
  const u = uiPiena(ui);
  const colonne = u.colonne === 2 ? 2 : 4;
  const scelti = homeDi(dati);
  const tipi = new Set(scelti.map((q) => q.tipo));
  const posti = posiziona(scelti, colonne);
  const vuota = posti.length === 0;
  const modifica = Boolean(u.modifica) || vuota;

  const testa = '<header class="testata testata-home"><h1>Oggi</h1>' +
    `<p class="testata-sotto">${esc(dataLunga(giornoDi(adesso)))}</p>` +
    (!vuota
      ? (u.modifica
        ? `<span class="testata-azioni"><button type="button" class="bottone bottone-pieno" data-k="fatto" data-azione="home-fatto">${icona('spunta')}<span>Fatto</span></button></span>`
        : `<span class="testata-azioni"><button type="button" class="bottone" data-k="modifica" data-azione="home-modifica">${icona('personalizza')}<span>Modifica la home</span></button></span>`)
      : '') + '</header>';

  // con quattro colonne ogni riquadro si mette dove vuoi e della misura che vuoi; con due (finestra stretta) si
  // aggiungono e si tolgono, ma per spostarli e cambiarne la misura serve la finestra più larga
  const libero = colonne === COLONNE;
  const istruzioni = libero
    ? 'Prendi un riquadro e portalo in qualunque casella: un\'ombra mostra dove cadrà. Per la misura tira il bordo destro, quello in basso o l\'angolo. Da tastiera: Tab fino al riquadro, le frecce lo spostano, Maiuscolo e le frecce cambiano la misura. Il «+» nelle caselle vuote aggiunge un riquadro proprio lì.'
    : 'Per spostare i riquadri e cambiarne la misura allarga la finestra: servono quattro colonne. Da qui puoi aggiungerli con il «+» e toglierli.';
  const domanda = vuota
    ? '<div class="componi" data-k="componi"><h2 class="componi-domanda">Cosa vuoi avere sotto controllo nella home?</h2>' +
      '<p class="componi-sotto">Premi un «+» e scegli un riquadro: va proprio in quella casella. Poi lo puoi spostare dove vuoi, ingrandire o togliere.</p>' +
      `<button type="button" class="bottone" data-k="proposta" data-azione="home-proposta">${icona('scintilla')}<span>Parti da una proposta: 4 riquadri</span></button></div>`
    : u.modifica
      ? `<div class="modifica-barra" data-k="modifica-barra" role="note"><p id="home-istruzioni">${esc(istruzioni)}</p>` +
        `<button type="button" class="bottone bottone-quieto" data-k="proposta" data-azione="home-proposta">Rimetti la proposta</button></div>`
      : '';

  // un «+» in ogni casella vuota, fino a una riga sotto l'ultimo riquadro (due righe se la home è vuota)
  const vuote = modifica ? caselleVuote(posti, colonne, vuota ? 2 : 1) : [];
  const zone = vuote.map((v) => `<button type="button" class="zona r-${v.riga} c-${v.colonna}" data-k="zona-${v.riga}-${v.colonna}" data-azione="home-aggiungi" ` +
    `data-riga="${v.riga}" data-colonna="${v.colonna}">${icona('piu')}<span class="solo-lettori">Aggiungi un riquadro nella colonna ${v.colonna}, riga ${v.riga}</span></button>`).join('');

  const griglia = `<div class="home${modifica ? ' home-modifica' : ''}${vuota ? ' home-vuota' : ''} colonne-${colonne}" data-k="home" data-colonne="${colonne}">` +
    posti.map((q) => riquadro(q, dati, adesso, u, { modifica, tipi, libero })).join('') + zone + '</div>';

  return testa + rigaRiprendiBenvenuto(dati, u) + sezionePrimoAvvio(dati?.primoAvvio) + domanda + griglia + (u.catalogo ? catalogo(dati, adesso, u, tipi) : '');
}

/** La pagina di un riquadro aperto per intero («Apri» di un riquadro che non ha una vista sua). */
export function vistaDettaglio(tipo, dati, adesso, ui = null) {
  const voce = RIQUADRI.find((r) => r.id === tipo) ?? riquadriSuMisura(dati).find((r) => r.id === tipo);
  if (!voce) return testata('Oggi') + vuoto('Questo riquadro non c\'è.', 'Torna alla home.');
  const nome = nomeDelRiquadro(tipo, dati);
  return `<header class="testata"><h1>${esc(nome)}</h1><p class="testata-sotto"><a href="#oggi">Torna alla home</a></p></header>` +
    `<div class="dettaglio q-${tipo}" data-k="dettaglio-${tipo}" id="${ANCORA_DEL_RIQUADRO[tipo] ?? `riquadro-${tipo}`}">${contenutoRiquadro(tipo, 'pieno', dati, adesso, ui)}</div>`;
}

// ───────────────────────────── vista Da rispondere ─────────────────────────────

/** Il testo che si vede nella casella di una bozza: quello che la persona sta scrivendo, o quello del server. */
export function testoBozza(bozza, ui = null) {
  const locale = ui?.testi?.[bozza?.id];
  return typeof locale === 'string' ? locale : testo(bozza?.testo);
}

// Una bozza che il server ha segnato «superata» (chi scriveva non aspetta più) mentre la persona ci stava
// scrivendo: resta aperta, con il suo testo, finché non è lei a lasciarla. Quello che scrive non si perde mai.
function bozzaSospesa(b, ui) {
  return b?.stato === 'superata' && typeof ui?.testi?.[b.id] === 'string';
}

// La scheda di una bozza. Nella riga che si vede sempre: chi scrive, da dove, quando, e una riga del messaggio.
// Il resto (il messaggio ricevuto, la casella con la bozza, i pulsanti) si apre con un clic: `aperta` dice se
// nasce già aperta.
function schedaBozza(b, adesso, ui, senza = false, aperta = false) {
  const chiave = 'bozza:' + b.id;
  const fermo = Boolean(ui.inCorso[chiave]);
  const nome = nomeDi(b.persona);
  const corrente = testoBozza(b, ui);
  const daSalvare = aCapo(corrente) !== aCapo(b.testo);
  // La bozza proposta (da SBK, o dal cervello in modalità «vero») a cui si può tornare.
  const proposta = typeof b.testoSbk === 'string' ? b.testoSbk : null;
  const diversaDaProposta = Boolean(b.modificata) || (proposta === null ? daSalvare : aCapo(corrente) !== aCapo(proposta));
  const superata = b.stato === 'superata';
  // In modalità «vero» la bozza risponde a un messaggio letto da una fonte: Slack o Gmail.
  const fonte = testo(b.fonte).trim().toLowerCase();
  const canale = fonte ? scelta(CANALI, fonte) || testo(b.fonte).trim() : '';
  let motivo;
  if (b.motivo === 'riallaccio') {
    motivo = '<span class="pillola pillola-accento">Per riallacciare</span>';
  } else if (fonte) {
    const pezzi = [];
    const dove = testo(b.dove).trim() || testo(b.oggettoRicevuto).trim();
    const quando = arrivatoFa(testo(b.ricevuta) || testo(b.ricevuto), adesso);
    if (dove) pezzi.push(`<strong>${esc(dove)}</strong>`);
    if (quando) pezzi.push(`ricevuto ${esc(quando)}`);
    motivo = pezzi.length ? `<span class="bozza-ricevuta">${pezzi.join(' · ')}</span>` : '';
  } else {
    motivo = `<span class="bozza-ricevuta">Risponde a <strong lang="en">${esc(b.oggettoRicevuto || b.oggetto)}</strong>` +
      (testo(b.ricevuta) ? ` · ricevuta ${esc(giorniFa(b.ricevuta, adesso))}` : '') + '</span>';
  }
  const sotto = rigaPersona(b.persona, adesso);
  const idCasella = idDom('testo', b.id);
  const fondata = finito(b.fondataSu)
    ? `fondata su ${b.fondataSu} ${plurale(b.fondataSu, 'messaggio', 'messaggi')}`
    : senza ? 'bozza proposta dal cervello' : 'bozza di SBK';
  const nota = daSalvare ? 'modifiche non salvate' : b.modificata ? 'modificata da te' : '';
  // Un messaggio di Slack non ha destinatario né oggetto: con una fonte i due campi ci sono solo se pieni.
  const campi = fonte
    ? (testo(b.a).trim() ? `<div><dt>A</dt><dd>${esc(b.a)}</dd></div>` : '') +
      (testo(b.oggetto).trim() ? `<div><dt>Oggetto</dt><dd>${esc(b.oggetto)}</dd></div>` : '')
    : `<div><dt>A</dt><dd>${esc(b.a)}</dd></div><div><dt>Oggetto</dt><dd lang="en">${esc(b.oggetto)}</dd></div>`;
  const estratto = testo(b.estratto).trim()
    ? '<div class="estratto" data-k="estratto"><span class="mini-titolo">Ti ha scritto:</span>' +
      `${testoLungo(testo(b.estratto).trim(), 'estratto-testo', { righe: 3 })}</div>`
    : '';
  // Quando la scheda è chiusa si legge una riga: del messaggio ricevuto, se c'è, altrimenti della bozza.
  const ricevuto = testo(b.estratto).trim();
  const anteprima = unaRiga(ricevuto || corrente);
  const copia = bottone({ azione: 'bozza-copia', id: b.id, etichetta: ui.copiate[b.id] ? 'Copiata' : 'Copia',
    icona: ui.copiate[b.id] ? 'spunta' : 'copia', classe: ui.copiate[b.id] ? 'bottone-ok' : '' });
  const messaggio = linkEsterno(b.link, 'Apri il messaggio', { classe: 'bottone', chiave: 'messaggio', conIcona: true });
  // Il mailto non ha senso per un messaggio di Slack.
  const posta = fonte === 'slack'
    ? ''
    : `<a class="bottone" data-k="posta" href="${esc(mailto(b.a, b.oggetto, corrente))}">${icona('apri')}<span>Apri nella posta</span></a>`;
  const azioni = superata
    ? copia + messaggio + posta +
      bottone({ azione: 'bozza-lascia', id: b.id, etichetta: 'Lascia perdere', icona: 'chiudi', classe: 'bottone-quieto' })
    : (daSalvare ? bottone({ azione: 'bozza-salva', id: b.id, etichetta: 'Salva', icona: 'salva', classe: 'bottone-pieno', fermo }) : '') +
      copia + messaggio + posta +
      bottone({ azione: 'bozza-inviata', id: b.id, etichetta: "L'ho inviata", icona: 'spunta', fermo }) +
      bottone({ azione: 'bozza-scarta', id: b.id, etichetta: 'Scarta', icona: 'chiudi', classe: 'bottone-quieto', fermo }) +
      (diversaDaProposta
        ? bottone({ azione: 'bozza-ripristina', id: b.id, etichetta: senza ? 'Torna alla bozza proposta' : 'Torna alla bozza di SBK',
          icona: 'indietro', classe: 'bottone-quieto', fermo })
        : '');
  return `<article class="scheda bozza" id="${esc(idDom('bozza', b.id))}" data-k="${esc(b.id)}">` +
    `<details class="bozza-apri" data-k="apri"${aperta ? ' open' : ''}>` +
    `<summary class="bozza-testa">${tondino(nome)}<span class="bozza-chi">${linkPersona(nome)}` +
    (canale ? `<span class="etichetta etichetta-canale">${esc(canale)}</span>` : '') +
    (sotto ? `<span class="sotto">${sotto}</span>` : '') + `</span><span class="bozza-motivo">${motivo}</span>` +
    (anteprima
      ? `<span class="bozza-anteprima"><span class="anteprima-cosa">${ricevuto ? 'Ti ha scritto:' : 'Bozza:'}</span> ${esc(anteprima)}</span>`
      : '') +
    '</summary><div class="bozza-corpo">' +
    (superata
      ? '<p class="bozza-superata" data-k="superata"><span class="pillola pillola-spenta">non aspetta più</span>' +
        '<span>Qui resta quello che stavi scrivendo: copialo se ti serve, poi lascialo andare.</span></p>'
      : '') +
    (campi ? `<dl class="campi" data-k="campi">${campi}</dl>` : '') +
    estratto +
    `<label class="solo-lettori" for="${esc(idCasella)}">Testo della bozza per ${esc(nome)}</label>` +
    `<textarea class="bozza-testo" id="${esc(idCasella)}" data-bozza="${esc(b.id)}" rows="9" maxlength="8000" ` +
    `spellcheck="true"${fonte ? '' : ' lang="en"'}>\n${esc(corrente)}</textarea>` +
    `<p class="discreto bozza-nota"><span>${esc(fondata)}</span>` +
    (nota ? `<span class="bozza-cambiata" data-k="nota">${esc(nota)}</span>` : '') + '</p>' +
    `<div class="azioni">${azioni}</div>` + errore(ui, chiave) + '</div></details></article>';
}

function rigaBozzaChiusa(b, adesso) {
  const [classe, parole] = b.stato === 'inviata'
    ? ['pillola-stabile', 'inviata da te']
    : b.stato === 'superata' ? ['pillola-spenta', 'non aspetta più'] : ['pillola-spenta', 'scartata'];
  // Una bozza nata da una fonte può non avere un oggetto (Slack): allora si dice dove è arrivato il messaggio.
  const cosa = testo(b.fonte).trim()
    ? `<span class="discreto">${esc(testo(b.oggetto).trim() || testo(b.dove).trim())}</span>`
    : `<span class="discreto" lang="en">${esc(b.oggetto)}</span>`;
  return `<li class="chiusa" data-k="${esc(b.id)}">` +
    `<span class="pillola ${classe}">${parole}</span>` +
    `<span class="chiusa-corpo">${linkPersona(nomeDi(b.persona))}${cosa}</span>` +
    (b.aggiornata ? `<span class="discreto num">${esc(oraMessaggio(b.aggiornata, adesso))}</span>` : '') + '</li>';
}

/** La vista «Da rispondere»: le bozze pronte da leggere e mandare; in fondo quelle chiuse oggi. */
export function vistaRispondere(dati, adesso, ui = null) {
  const u = uiPiena(ui);
  const vero = modoDi(dati) === 'vero';
  const senza = senzaSbk(dati);
  const bozze = elenco(dati?.bozze).filter(Boolean);
  const pronte = bozze.filter((b) => b.stato === 'pronta');
  const aperte = bozze.filter((b) => b.stato === 'pronta' || bozzaSospesa(b, u));
  const chiuse = bozze.filter((b) => b.stato === 'inviata' || b.stato === 'scartata' || (b.stato === 'superata' && !bozzaSospesa(b, u)));
  const superate = chiuse.some((b) => b.stato === 'superata');
  // Una cosa alla volta: nasce aperta solo la prima bozza pronta. Restano aperte anche quelle in cui la persona
  // sta scrivendo o in cui un'azione è andata male, così non si perde di vista niente.
  const prima = pronte[0]?.id;
  const nasceAperta = (b) => b.id === prima || typeof u.testi?.[b.id] === 'string' || Boolean(u.errori?.['bozza:' + b.id]);
  return testata('Da rispondere', pronte.length ? `${pronte.length} ${plurale(pronte.length, 'bozza pronta', 'bozze pronte')}` : '') +
    `<p class="nota-fissa" data-k="nota">${icona('scudo')}<span>` +
    (vero && freniSpenti(dati)
      ? `${esc(nomeAssistente(dati))} prepara qui le bozze: copi il testo e lo mandi tu. Se in chat gli chiedi di metterla in Slack o in Gmail lo fa, e invia solo se glielo scrivi.`
      : vero
      ? `${esc(nomeAssistente(dati))} non invia niente e non crea bozze in Slack o in Gmail: copi il testo e lo mandi tu.`
      : `${esc(nomeAssistente(dati))} non invia mai niente: le bozze le mandi tu.`) + '</span></p>' +
    (aperte.length
      ? `<div class="bozze" data-k="bozze">${aperte.map((b) => schedaBozza(b, adesso, u, senza, nasceAperta(b))).join('')}</div>`
      : vuoto('Nessuna risposta in sospeso.', vero
        ? 'Quando qualcuno aspetta una tua risposta su Slack o in Gmail, la bozza compare qui.'
        : 'Quando arriva un\'email che aspetta una tua risposta, la bozza compare qui.')) +
    (chiuse.length
      ? `<details class="ripiegate" data-k="chiuse"><summary>${superate ? 'Chiuse oggi' : 'Inviate e scartate oggi'} ` +
        `<span class="conta num">${chiuse.length}</span></summary>` +
        `<ul class="chiuse">${chiuse.map((b) => rigaBozzaChiusa(b, adesso)).join('')}</ul></details>`
      : '');
}

// ───────────────────────────── vista Task ─────────────────────────────

// La fonte di un task: quelli che non vengono dal task manager sono di SBK (o di Jarvis, se SBK non è collegato).
function fonteTask(t) {
  return t?.fonte === 'manager' ? 'manager' : 'sbk';
}

// Una riga della vista Task. Lo stato non si ripete su ogni riga: lo dice il gruppo in cui sta. Nella riga:
// il titolo, la mossa che tocca alla persona (se il task la aspetta), poi codice, stato scritto dal task manager,
// fase, tipo, PR e persona; a destra la scadenza, in colore. `conFonte`: nell'elenco ci sono più fonti, e allora
// ogni riga dice la sua (se la fonte è una sola, ripeterla su ogni riga è rumore).
function rigaTask(t, adesso, ui, { senza = false, conFonte = false, nome = 'Assistente' } = {}) {
  const aperto = contiene(ui.aperti, t.id);
  const chiave = 'task:' + t.id;
  const fermo = Boolean(ui.inCorso[chiave]);
  const gruppo = gruppoDi(t);
  const fatto = gruppo === 'fatto';
  const persona = nomeDi(t.persona);
  const idCorpo = idDom('task-corpo', t.id);
  const manager = fonteTask(t) === 'manager';
  const meta = [];
  if (manager && testo(t.codice).trim()) meta.push(`<span class="task-codice num">${esc(testo(t.codice).trim())}</span>`);
  // Dal task manager (modalità «vero»): lo stato com'è scritto là, bene in vista, e la fase del lavoro.
  if (testo(t.statoFonte).trim()) meta.push(`<span class="etichetta etichetta-stato">${esc(testo(t.statoFonte).trim())}</span>`);
  if (testo(t.fase).trim()) meta.push(`<span class="etichetta etichetta-contorno">${esc(testo(t.fase).trim())}</span>`);
  // il blocco scritto nel task manager (chi o cosa si aspetta): l'etichetta, e la frase intera nel dettaglio
  const blocco = fatto ? '' : testo(t.blocco).trim();
  if (blocco) meta.push(`<span class="etichetta etichetta-bloccato" title="${esc(blocco)}">bloccato</span>`);
  // Il tipo dice qualcosa solo per i task di SBK (email, riunione…): per quelli del task manager ripete la fonte.
  if (!manager && testo(t.tipoEtichetta)) meta.push(`<span class="etichetta">${esc(t.tipoEtichetta)}</span>`);
  if (conFonte) {
    meta.push(`<span class="etichetta etichetta-fonte fonte-${manager ? 'manager' : 'sbk'}">` +
      `${manager ? 'Task manager' : senza ? esc(nome) : 'SBK'}</span>`);
  }
  if (testo(t.quadrante) || finito(t.punteggio)) {
    const q = /^Q[1-4]$/.test(testo(t.quadrante)) ? t.quadrante.toLowerCase() : 'qx';
    const pezzi = [testo(t.quadrante), finito(t.punteggio) ? numero(t.punteggio) : ''].filter(Boolean);
    meta.push(`<span class="etichetta quadrante quadrante-${q} num">${esc(pezzi.join(' · '))}</span>`);
  }
  // Le PR del task: nella riga (che è un pulsante) solo il colore dei controlli, nella parte aperta si aprono.
  const prTask = elenco(t.pr).map((p) => (p && typeof p === 'object' ? p : { numero: p })).filter((p) => testo(p.numero).trim());
  for (const p of prTask) meta.push(pillolaPr(p, false));
  if (persona) meta.push(`<span class="task-persona">${esc(persona)}</span>`);
  const sessioni = elenco(t.sessioni).map((s) => testo(s && typeof s === 'object' ? s.nome : s).trim()).filter(Boolean);

  // La scadenza sta sempre a destra, in colore, così si scorre con l'occhio. Nel titolo c'è la data intera.
  // La mossa che tocca alla persona (solo per i task che la aspettano) sta sotto il titolo; se dice soltanto
  // la scadenza («Scade domani.») non si scrive due volte: la dice l'etichetta a destra, che la porta nel titolo.
  const mossa = gruppo === 'aspetta' ? testo(t.mossa).trim() : '';
  const conScadenza = Boolean(testo(t.scadenza)) && !fatto;
  const mossaInRiga = mossa && !(conScadenza && soloScadenza(mossa)) ? mossa : '';
  let scadenza = '';
  if (conScadenza) {
    const s = scadenzaBreve(t.scadenza, adesso);
    const classe = s.tono === 'rossa' ? ' scaduta' : s.tono === 'ambra' ? ' vicina' : '';
    const titolo = [mossa && !mossaInRiga ? mossa : '', parti(t.scadenza) ? dataLunga(t.scadenza, true) : ''].filter(Boolean).join(' ');
    scadenza = `<span class="task-scadenza${classe}"${titolo ? ` title="${esc(titolo)}"` : ''}>${esc(s.testo)}</span>`;
  }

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
    const nelManager = linkEsterno(t.link, 'Apri nel task manager', { classe: 'bottone', chiave: 'manager', conIcona: true });
    if (nelManager) azioni.push(nelManager);
    if (persona && t.collegato?.tipo !== 'persona') {
      azioni.push(`<a class="collegamento" data-k="scheda" href="${esc(hrefPersona(persona))}">Apri la scheda di ${esc(persona)}</a>`);
    }
    corpo = `<div class="task-corpo" id="${esc(idCorpo)}" data-k="corpo">` +
      '<dl class="task-dettagli">' +
      `<div><dt>Scopo</dt><dd>${esc(t.scopo) || '<span class="discreto">Non indicato</span>'}</dd></div>` +
      `<div><dt>Metodo</dt><dd>${esc(t.metodo) || '<span class="discreto">Non indicato</span>'}</dd></div>` +
      `<div><dt>A che punto è</dt><dd>${punto}</dd></div>` +
      (blocco ? `<div data-k="blocco"><dt>Bloccato</dt><dd>${esc(blocco)}</dd></div>` : '') +
      (testo(t.perche) ? `<div><dt>${senza ? 'Perché' : 'Perché, secondo SBK'}</dt><dd lang="en">${esc(t.perche)}</dd></div>` : '') +
      (prTask.length ? `<div><dt>PR</dt><dd class="task-pr">${prTask.map((p) => pillolaPr(p, true)).join('')}</dd></div>` : '') +
      (sessioni.length ? `<div><dt>Al lavoro</dt><dd>${esc(sessioni.join(', '))}</dd></div>` : '') +
      (parti(t.scadenza) ? `<div><dt>Scadenza</dt><dd>${esc(dataLunga(t.scadenza, true))}</dd></div>` : '') +
      '</dl><div class="azioni">' +
      (fatto
        ? bottone({ azione: 'task-riapri', id: t.id, etichetta: 'Riapri', icona: 'indietro', fermo })
        : bottone({ azione: 'task-fatto', id: t.id, etichetta: 'Fatto', icona: 'spunta', classe: 'bottone-pieno', fermo })) +
      azioni.join('') + '</div>' + errore(ui, chiave) + '</div>';
  }
  return `<li class="task stato-${gruppo}${aperto ? ' aperto' : ''}" id="${esc(idDom('task', t.id))}" data-k="${esc(t.id)}">` +
    `<button type="button" class="task-riga" data-k="riga" data-azione="task-apri" data-id="${esc(t.id)}" ` +
    `aria-expanded="${aperto ? 'true' : 'false'}"${aperto ? ` aria-controls="${esc(idCorpo)}"` : ''}>` +
    `<span class="task-centro"><span class="task-titolo">${esc(t.titolo)}</span>` +
    (mossaInRiga ? `<span class="task-mossa">${icona('freccia')}<span>${esc(mossaInRiga)}</span></span>` : '') +
    (meta.length ? `<span class="task-meta">${meta.join('')}</span>` : '') + '</span>' +
    scadenza +
    `<span class="task-freccia">${icona('freccia')}</span></button>${corpo}</li>`;
}

/**
 * La vista «Task»: i task con il loro stato vero, raggruppati (aspettano te, in corso, in attesa di altri, da
 * fare, fatti). Ogni gruppo ha il suo numero e si chiude con un clic; «Fatti» nasce chiuso. Un gruppo vuoto non
 * si mostra, tranne «Aspettano te», che lo dice in una riga. Le righe in `ui.aperti` mostrano scopo, metodo e punto.
 */
export function vistaTask(dati, adesso, ui = null) {
  const u = uiPiena(ui);
  const senza = senzaSbk(dati);
  const tutti = elenco(dati?.task).filter(Boolean);
  const aperti = tutti.filter((t) => gruppoDi(t) !== 'fatto');
  const scaduti = aperti.filter((t) => scadenzaBreve(t.scadenza, adesso).tono === 'rossa').length;
  const sotto = tutti.length
    ? `${aperti.length} ${plurale(aperti.length, 'aperto', 'aperti')} su ${tutti.length}` +
      (scaduti ? ` · ${scaduti} ${plurale(scaduti, 'scaduto', 'scaduti')}` : '')
    : '';
  if (!tutti.length) {
    return testata('Task', sotto) + vuoto('Nessun task per ora.', senza
      ? 'I task arrivano dal task manager: li legge il cervello insieme alle altre fonti.'
      : 'I task arrivano da SBK e dal task manager a ogni giro.');
  }

  // Il filtro per fonte c'è solo se le fonti sono più di una. Senza SBK i task non del task manager sono dell'assistente.
  const piuFonti = new Set(tutti.map(fonteTask)).size > 1;
  const elencoFiltri = piuFonti ? FILTRI_TASK.map((f) => (f.id === 'sbk' && senza ? { ...f, nome: `Da ${nomeAssistente(dati)}` } : f)) : [];
  const filtro = elencoFiltri.some((f) => f.id === u.filtro) ? u.filtro : 'tutti';
  const filtri = elencoFiltri.length
    ? '<div class="filtri" role="group" aria-label="Filtra i task per fonte" data-k="filtri">' +
      elencoFiltri.map((f) =>
        `<button type="button" class="filtro" data-k="${f.id}" data-azione="task-filtro" data-filtro="${f.id}" ` +
        `aria-pressed="${f.id === filtro ? 'true' : 'false'}">${esc(f.nome)}<span class="conta num">${filtraTask(tutti, f.id).length}</span></button>`).join('') +
      '</div>'
    : '';
  const visibili = filtraTask(tutti, filtro);
  const conFonte = new Set(visibili.map(fonteTask)).size > 1;
  const gruppi = gruppiTask(visibili);

  // La riga di sintesi: quanti task in ogni stato, anche per i gruppi che sotto non si vedono subito.
  const conti = '<ul class="conti" data-k="conti" aria-label="Quanti task in ogni stato">' +
    gruppi.map((g) =>
      `<li class="conto conto-${g.id}${g.task.length ? '' : ' conto-zero'}" data-k="${g.id}">` +
      `<span class="pallino pallino-${g.id}" aria-hidden="true"></span>` +
      `<span class="conto-cifra num">${g.task.length}</span><span class="conto-nome">${g.breve}</span></li>`).join('') +
    '</ul>';

  const blocchi = gruppi.map((g) => {
    if (!g.task.length) {
      return g.id === 'aspetta'
        ? `<p class="gruppo-vuoto" data-k="aspetta">${icona('spunta')}<span>Nessun task aspetta te.</span></p>`
        : '';
    }
    // «Fatti» nasce chiuso, a meno che dentro ci sia un task che la persona ha aperto.
    const aperto = g.id !== 'fatto' || g.task.some((t) => contiene(u.aperti, t.id));
    return `<details class="gruppo gruppo-${g.id}" data-k="${g.id}"${aperto ? ' open' : ''}>` +
      `<summary class="gruppo-testa"><span class="pallino pallino-${g.id}" aria-hidden="true"></span>` +
      `<span class="gruppo-nome">${g.nome}</span><span class="conta num">${g.task.length}</span></summary>` +
      `<ul class="task-elenco">${g.task.map((t) => rigaTask(t, adesso, u, { senza, conFonte, nome: nomeAssistente(dati) })).join('')}</ul></details>`;
  }).join('');

  return testata('Task', sotto) + conti + filtri + `<div class="gruppi" data-k="gruppi">${blocchi}</div>`;
}

// ───────────────────────────── vista Persone ─────────────────────────────

function ordinaPersone(persone) {
  return elenco(persone).filter((p) => p && testo(p.nome)).slice().sort((a, b) =>
    (finito(b.punteggio) ? b.punteggio : -1) - (finito(a.punteggio) ? a.punteggio : -1) ||
    testo(a.nome).localeCompare(testo(b.nome), 'it'));
}

/**
 * Le persone dell'elenco a sinistra nella vista Persone: prima quelle nella memoria di SBK (dal suo riassunto, con
 * cerchia e ultimo contatto), poi le schede già note che lì non ci sono (per esempio quelle provvisorie preparate dal
 * cervello). Tutte dal punteggio più alto. Senza memoria restano le sole schede note, come prima.
 */
export function personeInElenco(dati) {
  const chiave = (p) => (testo(p.email) || testo(p.nome)).toLowerCase();
  const memoria = ordinaPersone(dati?.memoria?.persone).map((p) => ({ ...p, inMemoria: true }));
  const chiavi = new Set(memoria.map(chiave));
  const nomi = new Set(memoria.map((p) => testo(p.nome).toLowerCase()));
  const altre = ordinaPersone(dati?.persone).filter((p) => !chiavi.has(chiave(p)) && !nomi.has(testo(p.nome).toLowerCase()));
  return ordinaPersone([...memoria, ...altre]);
}

// In cima all'elenco, quanto conosce SBK: quante persone, da quando è aggiornata la memoria, quante attive e quante
// ferme. Se la memoria non si legge, perché.
function contoMemoria(dati, adesso) {
  const m = dati?.memoria;
  if (!m || typeof m !== 'object') return '';
  if (testo(m.errore)) return `<p class="discreto persone-nota memoria-nota" data-k="memoria">${esc(m.errore)}</p>`;
  const totale = finito(m.totale) ? m.totale : elenco(m.persone).length;
  const quando = tempoFa(m.aggiornata, adesso);
  const altri = [];
  if (finito(m.attive7)) altri.push(`${m.attive7} ${plurale(m.attive7, 'sentita', 'sentite')} negli ultimi 7 giorni`);
  if (finito(m.ferme30)) altri.push(`${m.ferme30} ferm${m.ferme30 === 1 ? 'a' : 'e'} da più di 30`);
  const mostrate = elenco(m.persone).length;
  return '<div class="memoria-conto" data-k="memoria">' +
    `<p><span class="discreto">SBK conosce</span> <strong class="num">${esc(String(totale))}</strong> ` +
    `<span class="discreto">${plurale(totale, 'persona', 'persone')}${quando ? ` · aggiornata ${esc(quando)}` : ''}</span></p>` +
    (altri.length ? `<p class="discreto">${esc(altri.join(' · '))}</p>` : '') +
    (totale > mostrate ? `<p class="discreto">Qui le prime ${mostrate} per punteggio: le altre cercale per nome.</p>` : '') +
    '</div>';
}

function elencoPersone(dati, ui, scelto, adesso) {
  const cerca = testo(ui.cerca).trim().toLowerCase();
  const tutte = personeInElenco(dati);
  const visibili = cerca
    ? tutte.filter((p) => (testo(p.nome) + ' ' + testo(p.azienda) + ' ' + testo(p.dominio) + ' ' + testo(p.email)).toLowerCase().includes(cerca))
    : tutte;
  const righe = visibili.map((p) => {
    // una persona della memoria si riconosce dall'email: due omonimi sono due righe, e la scheda si chiede per email
    const perEmail = p.inMemoria === true && testo(p.email);
    const chiave = perEmail ? p.email : p.nome;
    const s = testo(scelto).toLowerCase();
    const attuale = Boolean(s) && (testo(p.email) ? s === p.email.toLowerCase() || (!perEmail && s === testo(p.nome).toLowerCase()) : s === testo(p.nome).toLowerCase());
    const cerchia = testo(p.cerchia) ? CERCHIE[p.cerchia] || '' : '';
    const ultimo = testo(p.ultimoContatto) ? giorniFa(p.ultimoContatto, adesso) : '';
    // due righe sotto il nome: dove lavora (o il dominio della sua email), poi cerchia e ultimo contatto
    const chi = testo(p.azienda) || testo(p.dominio);
    const come = [cerchia, ultimo].filter(Boolean).join(' · ');
    return `<li data-k="${esc(chiave)}"><a class="persona-riga" href="${esc(hrefPersona(chiave))}"${attuale ? ' aria-current="true"' : ''}>` +
      `${tondino(p.nome)}<span class="persona-riga-corpo"><span class="persona-riga-nome">${esc(p.nome)}</span>` +
      (chi ? `<span class="discreto persona-riga-sotto">${esc(chi)}</span>` : '') +
      (come ? `<span class="discreto persona-riga-sotto persona-riga-come">${esc(come)}</span>` : '') + '</span>' +
      (finito(p.punteggio) ? `<span class="punteggio num">${esc(numero(p.punteggio, 0))}</span>` : '') + '</a></li>';
  }).join('');
  const senza = senzaSbk(dati);
  let sotto;
  if (righe) sotto = `<ul class="persone-lista" data-k="lista">${righe}</ul>`;
  else if (cerca) {
    sotto = '<p class="discreto persone-nota" data-k="nota">Nessuna fra le persone già note. ' +
      (senza ? 'Premi Invio per cercare la sua scheda.' : 'Premi Invio per chiederla a SBK.') + '</p>';
  } else sotto = '<p class="discreto persone-nota" data-k="nota">Ancora nessuna scheda. Cerca una persona per nome.</p>';
  return '<div class="persone-elenco">' + contoMemoria(dati, adesso) +
    '<div class="cerca" data-k="cerca"><label class="solo-lettori" for="cerca-persona">Cerca una persona</label>' +
    `${icona('cerca')}<input type="search" id="cerca-persona" class="cerca-casella" placeholder="Cerca una persona…" ` +
    `autocomplete="off" spellcheck="false" maxlength="120" data-libero="" value="${esc(ui.cerca)}"></div>` +
    `<p class="discreto cerca-aiuto" data-k="aiuto">${senza ? 'Invio apre la scheda già preparata dal cervello' : 'Invio chiede la scheda a SBK'}</p>` +
    sotto + '</div>';
}

function bloccoStoria(titolo, corpo, chiave) {
  return `<section class="blocco" data-k="${chiave}"><h3 class="titolo-sezione">${esc(titolo)}</h3>${corpo}</section>`;
}

// `senza`: SBK non è collegato, oppure la scheda è provvisoria. Allora non si dice che «SBK non ha una storia».
function storiaPersona(storia, senza = false) {
  const nessuna = senza ? '' : '<p class="discreto" data-k="senza-storia">SBK non ha ancora una storia per questa persona.</p>';
  if (!storia) return nessuna;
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
  return pezzi.join('') || nessuna;
}

function collegatiPersona(collegati, dati, adesso) {
  const righe = [];
  for (const id of elenco(collegati?.bozze)) {
    const b = elenco(dati?.bozze).find((x) => x?.id === id);
    // Una bozza nata da una fonte può non avere un oggetto (Slack): allora si dice dove è arrivato il messaggio.
    const daFonte = Boolean(b) && Boolean(testo(b.fonte).trim());
    const cosa = !b ? 'Bozza di risposta' : daFonte ? testo(b.oggetto).trim() || testo(b.dove).trim() || 'Bozza di risposta' : b.oggetto;
    righe.push(`<li><a class="collegato" href="${esc(hrefRif({ tipo: 'bozza', id }))}"><span class="etichetta">Bozza</span>` +
      `<span${daFonte ? '' : ' lang="en"'}>${esc(cosa)}</span></a></li>`);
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

// Quello che SBK ha estratto su una persona (il suo stadio «conoscenza»): chi è, primo e ultimo contatto per canale, le
// riunioni, gli impegni. Arriva con la scheda (`persona.conoscenza`, lib/sbk/conoscenza.mjs); senza, il blocco non c'è.
// I conti per canale non stanno qui: sono quelli della memoria, in cima alla scheda.
function conoscenzaPersona(k, adesso, nome = 'Assistente') {
  if (!k || typeof k !== 'object') return '';
  const quando = tempoFa(k.aggiornata, adesso);
  // «da <nome>»: SBK l'ha preso da quello che gli ha dato l'assistente; «poco sicuro»: SBK lo tiene con poca sicurezza
  const nota = (v) => (v?.daJarvis === true ? `da ${nome}` : finito(v?.affidabilita) && v.affidabilita < 0.5 ? 'poco sicuro' : '');
  const conNote = (x) => elenco(x).filter((v) => v && testo(v.valore))
    .map((v) => esc(v.valore) + (nota(v) ? ` <span class="discreto">${esc(nota(v))}</span>` : '')).join(', ');
  const semplici = (x) => elenco(x).filter((v) => typeof v === 'string' && v).map(esc).join(', ');
  const chi = [
    ['Azienda', conNote(k.aziende)],
    ['Ruolo', conNote(k.ruoli)],
    ['Email', semplici(k.email)],
    ['Anche come', semplici(k.altriNomi)],
  ].filter(([, valore]) => valore);
  const righeChi = chi.map(([etichetta, valore]) => `<div class="fatto-sbk"><dt>${esc(etichetta)}</dt><dd>${valore}</dd></div>`).join('');
  const canali = elenco(k.canali).filter((c) => c && testo(c.etichetta) && (testo(c.primo) || testo(c.ultimo))).map((c) => {
    const periodo = testo(c.primo) && testo(c.ultimo) && c.primo !== c.ultimo
      ? `dal ${dataBreve(c.primo)} al ${dataBreve(c.ultimo)}`
      : testo(c.ultimo) ? `l'ultima volta il ${dataBreve(c.ultimo)}` : `la prima volta il ${dataBreve(c.primo)}`;
    return `<li class="canale-sbk"><span class="etichetta">${esc(c.etichetta)}</span><span>${esc(periodo)}</span></li>`;
  }).join('');
  const impegni = elenco(k.impegni).filter((i) => i && testo(i.titolo)).map((i) =>
    `<li class="promessa"><span>${esc(i.titolo)}</span>` +
    (testo(i.scadenza) ? `<span class="discreto">entro ${esc(dataBreve(i.scadenza))}</span>` : '') + '</li>').join('');
  if (!righeChi && !canali && !impegni) return '';
  const corpo = `<p class="discreto conoscenza-testa">Dai fatti che SBK ha estratto${quando ? ` · aggiornata ${esc(quando)}` : ''}</p>` +
    (righeChi ? `<dl class="fatti-sbk">${righeChi}</dl>` : '') +
    (canali ? `<span class="mini-titolo canali-titolo">Primo e ultimo contatto</span><ul class="canali-sbk">${canali}</ul>` : '') +
    (impegni ? `<span class="mini-titolo impegni-sbk">Impegni</span><ul class="promesse">${impegni}</ul>` : '');
  return bloccoStoria('Cosa sa SBK', corpo, 'conoscenza');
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
  const sotto = [testo(p.azienda), testo(p.ruolo), cerchia ? CERCHIE[cerchia.toLowerCase()] || cerchia : '']
    .filter(Boolean).map(esc).join(' · ');
  // Una scheda provvisoria la prepara il cervello dalle fonti, senza SBK: lo dice accanto al nome.
  const provvisoria = p.provvisoria === true;
  const note = testo(p.note).trim();
  const elencoFonti = fonti(p.fonti);
  return `<article class="scheda scheda-persona" data-k="${esc(p.nome)}">` +
    `<header class="persona-testa">${tondino(p.nome, 'iniziali-grandi')}` +
    `<div class="persona-chi"><h2>${esc(p.nome)}` +
    (provvisoria ? ' <span class="etichetta etichetta-provvisoria">provvisoria, senza SBK</span>' : '') + '</h2>' +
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
        ` <span class="discreto">(${esc(dataLunga(p.ultimoContatto, true))})</span>` +
        // da quando SBK la conosce: c'è solo con SBK vero, dal suo riassunto
        (testo(p.primoContatto) && p.primoContatto !== p.ultimoContatto
          ? ` <span class="discreto">· primo contatto: ${esc(dataBreve(p.primoContatto))}</span>`
          : '') + '</p>'
      : '') +
    (conteggi ? `<ul class="conteggi" data-k="conteggi">${conteggi}</ul>` : '') +
    (alias ? `<div class="alias" data-k="alias"><span class="mini-titolo">Alias</span><ul>${alias}</ul></div>` : '') +
    (note ? bloccoStoria('Note', `<p class="note-testo">${esc(note)}</p>`, 'note') : '') +
    storiaPersona(p.storia, provvisoria || senzaSbk(dati)) +
    conoscenzaPersona(p.conoscenza, adesso, nomeAssistente(dati)) +
    presentazioniPersona(p.presentazioni, p.nome) +
    (elencoFonti ? bloccoStoria('Fonti', elencoFonti, 'fonti') : '') +
    collegatiPersona(collegati, dati, adesso) + '</article>';
}

/** La vista «Persone»: a sinistra ricerca ed elenco, a destra la scheda scelta (`ui.scheda`). */
export function vistaPersone(dati, adesso, ui = null) {
  const u = uiPiena(ui);
  const senza = senzaSbk(dati);
  const s = u.scheda;
  const nome = testo(s?.nome);
  let destra;
  const sbkVuoto = fraseSbkSenzaDati(dati);
  if (!s && sbkVuoto) {
    destra = vuoto(sbkVuoto.titolo, sbkVuoto.sotto);
  } else if (!s) {
    destra = vuoto('Scegli una persona dall\'elenco, oppure cercala per nome.', senza
      ? 'Le schede le prepara il cervello dalle tue fonti. Per averne una nuova scrivi in chat: chi è, seguito dal nome.'
      : 'La scheda arriva da SBK: punteggio, ruoli nel tempo, promesse aperte e ultimi contatti.');
  } else if (s.stato === 'ok' && s.persona) {
    destra = schedaPersona(s.persona, s.collegati, dati, adesso);
  } else if (s.stato === 'non-trovata') {
    // Senza SBK la frase giusta la scrive il server (dice come chiedere la scheda): si mostra quella.
    const frase = senza ? testo(s.errore).trim() : '';
    if (frase) {
      destra = `<div class="vuoto" data-k="non-trovata"><p class="vuoto-titolo">${esc(frase)}</p></div>`;
    } else if (senza) {
      destra = `<div class="vuoto" data-k="non-trovata"><p class="vuoto-titolo">Non c'è ancora una scheda per «${esc(nome)}».</p>` +
        `<p class="vuoto-sotto">Per farla preparare scrivi in chat: chi è ${esc(nome)}</p></div>`;
    } else {
      destra = `<div class="vuoto" data-k="non-trovata"><p class="vuoto-titolo">SBK non conosce «${esc(nome)}».</p>` +
        '<p class="vuoto-sotto">Controlla come è scritto il nome, oppure prova con il suo indirizzo email.</p></div>';
    }
  } else if (s.stato === 'sbk') {
    destra = `<div class="vuoto vuoto-guasto" data-k="sbk">${icona('avviso')}` +
      `<p class="vuoto-titolo">${senza ? 'La scheda non si può leggere in questo momento.' : 'SBK non risponde in questo momento.'}</p>` +
      `<p class="vuoto-sotto">La scheda di «${esc(nome)}» non si può leggere adesso. ${esc(s.errore)}</p>` +
      bottone({ azione: 'persona-riprova', id: nome, etichetta: 'Riprova', icona: 'giro' }) + '</div>';
  } else if (s.stato === 'errore') {
    destra = `<div class="vuoto vuoto-guasto" data-k="errore">${icona('avviso')}<p class="vuoto-titolo">Non riesco a leggere la scheda di «${esc(nome)}».</p>` +
      `<p class="vuoto-sotto">${esc(s.errore)}</p>` +
      bottone({ azione: 'persona-riprova', id: nome, etichetta: 'Riprova', icona: 'giro' }) + '</div>';
  } else {
    destra = `<div class="vuoto vuoto-attesa" data-k="carica"><span class="puntini" aria-hidden="true"><i></i><i></i><i></i></span>` +
      `<p class="vuoto-titolo">${senza ? 'Cerco' : 'Chiedo a SBK'} la scheda di ${esc(nome)}…</p></div>`;
  }
  // Nell'elenco si segna la persona della scheda: col nome vero se SBK l'ha trovata (si può cercare anche per email).
  // con l'email, se SBK la dà: fra due omonimi si segna solo quella giusta
  const scelta = s?.stato === 'ok' && testo(s.persona?.nome) ? testo(s.persona.email) || s.persona.nome : nome;
  return testata('Persone') + `<div class="persone" data-k="persone">${elencoPersone(dati, u, scelta, adesso)}` +
    `<div class="persona-scheda" data-k="scheda">${destra}</div></div>`;
}

// ───────────────────────────── vista Fonti: il collegamento guidato ─────────────────────────────

// La scheda di una fonte: com'è adesso, a cosa serve, i passi per collegarla e i pulsanti. «Avvia il collegamento»
// c'è solo se la configurazione dà il comando di login; «Verifica adesso» per tutte tranne quelle d'esempio. Le
// pagine dei servizi si aprono solo se l'indirizzo passa da linkSicuro.
function schedaFonte(v, adesso, u, aperta) {
  const chiave = 'fonte:' + v.id;
  const parola = STATI_FONTE[v.stato];
  const quando = tempoFa(v.letta, adesso);
  const collegata = v.stato === 'collegata';
  const fermo = Boolean(u.inCorso[chiave]);
  // con un server di prima la guida non c'è: restano lo stato e il «come»
  const passi = elenco(v.passi).length ? v.passi : v.come ? [v.come] : [];
  const azioni = [];
  if (v.id && testo(v.avvia)) {
    azioni.push(bottone({ azione: 'fonte-avvia', id: v.id, etichetta: 'Avvia il collegamento', icona: 'apri',
      classe: collegata ? '' : 'bottone-pieno', fermo }));
  }
  if (v.id && testo(v.tipo) && v.tipo !== 'fisso') {
    azioni.push(bottone({ azione: 'fonte-verifica', id: v.id, etichetta: fermo ? 'Un momento…' : 'Verifica adesso', icona: 'giro',
      classe: !testo(v.avvia) && !collegata ? 'bottone-pieno' : '', fermo }));
  }
  if (testo(v.pagina)) azioni.push(linkEsterno(v.pagina, 'Apri la pagina', { chiave: 'pagina' }));
  const esito = testo(u.esiti?.[chiave]);
  return `<article class="scheda fonte-scheda fonte-${v.stato}${aperta ? ' fonte-aperta' : ''}" id="${esc(idDom('fonte', v.id || v.nome))}" ` +
    `data-k="${esc(v.id || v.nome)}">` +
    '<header class="fonte-scheda-testa">' +
    `<span class="pallino pallino-${v.stato}" aria-hidden="true"></span>` +
    `<h2 class="fonte-scheda-nome">${esc(v.nome)}</h2>` +
    `<span class="fonte-scheda-stato">${esc(parola)}${quando ? ` · letta ${esc(quando)}` : ''}</span></header>` +
    (v.serve ? `<p class="fonte-serve">${esc(v.serve)}</p>` : '') +
    (v.dettaglio ? `<p class="fonte-scheda-dettaglio">${esc(v.dettaglio)}</p>` : '') +
    (passi.length
      ? `<ol class="fonte-passi">${passi.map((p) => `<li>${esc(p)}</li>`).join('')}</ol>`
      : '') +
    (azioni.length ? `<div class="azioni">${azioni.join('')}</div>` : '') +
    (esito ? `<p class="fonte-esito" role="status" data-k="esito">${esc(esito)}</p>` : '') +
    errore(u, chiave) +
    (v.verifica ? `<p class="fonte-verifica">${icona('scudo')}<span>${esc(v.verifica)}</span></p>` : '') +
    '</article>';
}

/**
 * La pagina delle fonti: tutte, nell'ordine del riquadro (prima quelle da sistemare), ognuna con la sua scheda.
 * Quella scelta con il clic nel riquadro (`ui.fonte`) è segnata, e la pagina ci scorre sopra.
 */
export function vistaFonti(dati, adesso, ui = null) {
  const u = uiPiena(ui);
  const f = fontiDaCollegare(dati);
  const nome = nomeAssistente(dati);
  const sotto = `Collega le fonti da cui ${nome} legge, in sola lettura. Il login lo fai sempre tu, con il tuo account: ${nome} non vede password né codici.`;
  // l'assistente installato: le fonti si collegano, si rileggono e si scollegano in «Collega»; qui si vedono tutte
  if (f?.collega) {
    return testata('Fonti', `Le fonti da cui ${nome} legge, sempre in sola lettura. Le colleghi, le rileggi e le scolleghi in «Collega».`) +
      `<div class="fonti-di-collega" data-k="fonti-collega">${contenutoFonti(dati, adesso, 'piena')}</div>` +
      '<div class="azioni"><a class="bottone" href="#collega" data-k="apri-collega">Apri «Collega»</a></div>';
  }
  if (!f || !f.voci.length) {
    return testata('Fonti', sotto) + vuoto('Nessuna fonte in elenco.', 'Le fonti si scrivono in «fonti.elenco» della configurazione (vedi README).');
  }
  const voci = f.voci.map((v, i) => [v, i]).sort((a, b) => ORDINE_FONTI[a[0].stato] - ORDINE_FONTI[b[0].stato] || a[1] - b[1])
    .map(([v]) => v);
  return testata('Fonti', sotto) +
    `<div class="fonti-schede" data-k="fonti-schede">${voci.map((v) => schedaFonte(v, adesso, u, Boolean(u.fonte) && v.id === u.fonte)).join('')}</div>`;
}

// ───────────────────────────── chat ─────────────────────────────

function messaggio(m, adesso, nome = 'Assistente') {
  const chi = m.da === 'tu' ? 'tu' : m.da === 'sistema' ? 'sistema' : 'jarvis';
  const quando = m.quando ? `<time class="messaggio-ora num" datetime="${esc(m.quando)}">${esc(oraMessaggio(m.quando, adesso))}</time>` : '';
  if (chi === 'sistema') {
    return `<li class="messaggio da-sistema" data-k="${esc(m.id)}"><p class="messaggio-testo">${esc(m.testo)}</p>${quando}</li>`;
  }
  const rif = m.rif && testo(m.rif.tipo)
    ? `<a class="rif" href="${esc(hrefRif(m.rif))}">${esc(etichettaRif(m.rif))}${icona('freccia')}</a>`
    : '';
  // le immagini mandate dalla persona (immagini.js): un messaggio può essere anche solo immagini
  const immagini = chi === 'tu' ? immaginiNelMessaggio(m) : '';
  const scritto = m.testo || !immagini ? `<p class="messaggio-testo">${esc(m.testo)}</p>` : '';
  return `<li class="messaggio da-${chi}" data-k="${esc(m.id)}">` +
    `<span class="solo-lettori">${chi === 'tu' ? 'Tu' : esc(nome)}:</span>` +
    `<div class="fumetto">${immagini}${scritto}${fonti(m.fonti)}${rif}</div>${quando}</li>`;
}

/** I messaggi della chat (la casella per scrivere sta in index.html e non si ridisegna mai). */
export function vistaChat(dati, adesso) {
  const messaggi = elenco(dati?.chat).filter(Boolean);
  const lavora = (dati?.ordini?.aperti || 0) > 0;
  if (!messaggi.length && !lavora) {
    return '<div class="chat-vuota" data-k="vuota"><p>Scrivi qui sotto.</p>' +
      `<p class="discreto">${senzaSbk(dati)
        ? 'Gli ordini li prende il cervello, che ti dice da dove viene ogni risposta.'
        : `${esc(nomeAssistente(dati))} risponde dalla memoria di SBK e ti dice da dove viene ogni risposta.`}</p></div>`;
  }
  const nome = nomeAssistente(dati);
  return `<ol class="messaggi" data-k="messaggi">${messaggi.map((m) => messaggio(m, adesso, nome)).join('')}` +
    (lavora
      ? '<li class="messaggio da-jarvis lavora" data-k="lavora"><div class="fumetto">' +
        `<span class="puntini" aria-hidden="true"><i></i><i></i><i></i></span><span>${esc(nome)} sta lavorando…</span></div></li>`
      : '') + '</ol>';
}

// ───────────────────────────── vista Rete ─────────────────────────────

// La rete di SBK (il suo grafo): chi si scrive e chi si vede con chi, i gruppi, chi fa da ponte fra gruppi diversi, chi
// si raggiunge solo attraverso altri. Arriva dal server già riassunta (`dati.rete`, lib/sbk/rete.mjs). Ogni nome apre
// la scheda della persona, dove c'è chi può presentartela.

/** Come si sono sentite due persone, in parole: «si sono visti 3 volte e scritti 5 volte». */
function legameInParole(l) {
  const pezzi = [];
  if (finito(l?.riunioni) && l.riunioni > 0) pezzi.push(`visti ${l.riunioni} ${plurale(l.riunioni, 'volta', 'volte')}`);
  if (finito(l?.email) && l.email > 0) pezzi.push(`scritti ${l.email} ${plurale(l.email, 'volta', 'volte')}`);
  if (finito(l?.messaggi) && l.messaggi > 0) pezzi.push(`scritti ${l.messaggi} ${plurale(l.messaggi, 'messaggio', 'messaggi')} in chat`);
  // destinatari della stessa email, senza scriversi fra loro
  if (finito(l?.inCopia) && l.inCopia > 0) pezzi.push(`trovati nella stessa email ${l.inCopia} ${plurale(l.inCopia, 'volta', 'volte')}`);
  return pezzi.length ? `si sono ${pezzi.join(' e ')}` : 'sono collegati';
}

function personaRete(p) {
  const nome = testo(p?.nome);
  if (!nome) return '';
  return `<a class="persona-rete" href="${esc(hrefPersona(testo(p.email) || nome))}">${tondino(nome, 'iniziali-piccole')}` +
    `<span class="persona-rete-nome">${esc(nome)}</span></a>`;
}

export function vistaRete(dati, adesso) {
  const sotto = 'Chi si scrive e chi si vede con chi, dalla rete di SBK. Apri una persona per sapere chi può presentartela.';
  const r = dati?.rete;
  // SBK incluso, acceso ma ancora senza dati (o spento): lo dice com'è, mai dati di esempio
  const sbkVuoto = fraseSbkSenzaDati(dati);
  if (sbkVuoto) return testata('Rete', sotto) + vuoto(sbkVuoto.titolo, sbkVuoto.sotto);
  if (!r || typeof r !== 'object') {
    return testata('Rete', sotto) + vuoto('La rete arriva con SBK.', senzaSbk(dati) ? 'In questa modalità SBK non è collegato.' : 'SBK non ha ancora risposto.');
  }
  if (r.assente) {
    return testata('Rete', sotto) +
      vuoto('SBK non ha ancora la sua rete.', testo(r.errore) || (memoriaSbkDi(dati)
        ? 'La costruisce con la sua preparazione: com\'è andata l\'ultima lo vedi in Collega, «Memoria SBK».'
        : 'La costruisce con la sua preparazione (sbk-prepara), con l\'immagine jarvis-sbk:0.2.'));
  }
  const quando = tempoFa(r.aggiornata, adesso);
  const n = (x) => (finito(x) ? x : 0);
  const numeri = '<ul class="numeri" data-k="numeri" aria-label="La rete in numeri">' +
    numeroGrande({ chiave: 'persone', n: n(r.persone), nome: plurale(n(r.persone), 'persona', 'persone'), sotto: quando ? `aggiornata ${quando}` : '' }) +
    numeroGrande({ chiave: 'diretti', n: n(r.diretti), nome: plurale(n(r.diretti), 'la conosci direttamente', 'le conosci direttamente') }) +
    numeroGrande({ chiave: 'gruppi', n: n(r.gruppi), nome: plurale(n(r.gruppi), 'gruppo', 'gruppi') }) +
    numeroGrande({ chiave: 'legami', n: n(r.legami), nome: plurale(n(r.legami), 'legame', 'legami') }) +
    '</ul>';

  const gruppi = elenco(r.elencoGruppi).filter((g) => g && elenco(g.persone).length).map((g) => {
    const altre = n(g.totale) - elenco(g.persone).length;
    const aziende = elenco(g.aziende).filter((a) => testo(a)).map(esc).join(', ');
    return `<li class="rete-gruppo" data-k="gruppo-${esc(String(g.id))}">` +
      `<p class="rete-gruppo-testa"><span class="num">${esc(String(n(g.totale)))}</span> ${plurale(n(g.totale), 'persona', 'persone')}` +
      (aziende ? ` <span class="discreto">· ${aziende}</span>` : '') + '</p>' +
      `<div class="rete-gruppo-persone">${elenco(g.persone).map(personaRete).join('')}</div>` +
      (altre > 0 ? `<p class="discreto">e ${plurale(altre, 'un\'altra', `altre ${altre}`)}</p>` : '') + '</li>';
  }).join('');

  const ponti = elenco(r.ponti).filter((p) => p && testo(p.nome)).map((p) =>
    `<li class="riga-rete">${personaRete(p)}<span class="discreto">collega ${esc(String(n(p.gruppi)))} gruppi` +
    `${testo(p.azienda) ? ` · ${esc(p.azienda)}` : ''}</span></li>`).join('');

  const lontane = elenco(r.soloTramite?.persone).filter((p) => p && testo(p.nome)).map((p) =>
    `<li class="riga-rete">${personaRete(p)}<span class="discreto">${testo(p.azienda) ? `${esc(p.azienda)} · ` : ''}apri per vedere chi può presentartela</span></li>`).join('');

  const forti = elenco(r.legamiForti).filter((l) => l && testo(l.a?.nome) && testo(l.b?.nome)).map((l) =>
    `<li class="riga-rete legame-rete">${personaRete(l.a)}<span class="legame-segno" aria-hidden="true">—</span>${personaRete(l.b)}` +
    `<span class="discreto">${esc(legameInParole(l))}</span></li>`).join('');

  return testata('Rete', sotto) + numeri +
    (r.conProprietario === false ? '<p class="discreto nota-rete" data-k="senza-te">Nella rete di SBK non ci sei tu (controlla «own_emails» in sbk.config.json): le presentazioni non si possono calcolare.</p>' : '') +
    (gruppi ? sezione('Gruppi', `<ul class="rete-gruppi">${gruppi}</ul>`, 'gruppi', { conta: elenco(r.elencoGruppi).length }) : '') +
    (lontane ? sezione('Solo attraverso altri', `<ul class="righe-rete">${lontane}</ul>`, 'lontane', { conta: n(r.soloTramite?.totale) }) : '') +
    // chi si conosce con altri ma a cui da te non arriva nessuna strada: si conta e basta (non c'è chi presenti)
    (n(r.staccate) > 0
      ? `<p class="discreto nota-rete" data-k="staccate">${esc(String(n(r.staccate)))} ${plurale(n(r.staccate), 'persona è fuori', 'persone sono fuori')} dalla tua rete: ` +
        'si conoscono fra loro, ma da te non arriva nessuna strada. Si avvicinano con la posta (lo storico) o con una riunione insieme.</p>'
      : '') +
    (ponti ? sezione('Chi fa da ponte', `<ul class="righe-rete">${ponti}</ul>`, 'ponti') : '') +
    (forti ? sezione('I legami più forti', `<ul class="righe-rete">${forti}</ul>`, 'forti') : '') +
    (!gruppi && !lontane && !ponti && !forti ? vuoto('La rete è ancora vuota.', 'Si riempie con le email e le riunioni che SBK riceve.') : '');
}

// Nella scheda di una persona: chi può presentartela, dalla rete di SBK (`persona.presentazioni`). Se vi conoscete già
// direttamente non c'è niente da dire; se nella rete non c'è una strada, lo si dice.
function presentazioniPersona(pr, nome) {
  if (!pr || typeof pr !== 'object' || pr.diretta) return '';
  const strade = elenco(pr.strade).filter((s) => s && elenco(s.tramite).some((t) => testo(t?.nome)));
  if (!strade.length) {
    return bloccoStoria('Chi può presentartela', '<p class="discreto">Nella rete di SBK non c\'è una strada fino a questa persona.</p>', 'presentazioni');
  }
  const righe = strade.map((s, i) => {
    const tramite = elenco(s.tramite).filter((t) => testo(t?.nome));
    const catena = ['<span class="strada-tu">Tu</span>',
      ...tramite.map((t) => `<a class="nome" href="${esc(hrefPersona(testo(t.email) || t.nome))}">${esc(t.nome)}</a>` +
        (testo(t.azienda) ? ` <span class="discreto">(${esc(t.azienda)})</span>` : '')),
      `<span>${esc(testo(nome))}</span>`].join('<span class="strada-freccia" aria-hidden="true"> → </span>');
    const ultimo = elenco(s.legami).at(-1);
    return `<li class="strada${i === 0 ? ' strada-prima' : ''}"><span class="strada-catena">${catena}</span>` +
      `<span class="discreto">${esc(`${tramite.at(-1).nome} e ${testo(nome)} ${legameInParole(ultimo)}`)}${i === 0 ? ' · la strada più forte' : ''}</span></li>`;
  }).join('');
  return bloccoStoria('Chi può presentartela', `<ol class="strade">${righe}</ol>`, 'presentazioni');
}

// ───────────────────────────── Personalizza e benvenuto ─────────────────────────────
//
// Le stesse scelte in due posti: la pagina «Personalizza», sempre nella barra, e il benvenuto al primo avvio, un passo
// per schermata. Ogni scelta si salva subito (POST /api/aspetto) e si vede subito. I colori sono solo quelli proposti,
// e ognuno passa il contrasto nei due temi (aspetto.js, `leggibile`).

// Un pulsante che sceglie una fra più cose: premuto vuol dire scelto.
function sceltaBottone({ azione, valore, etichetta, dentro = '', premuto, classe = '', chiave }) {
  return `<button type="button" class="scelta${classe ? ' ' + classe : ''}" data-k="${esc(chiave ?? `${azione}-${valore}`)}" data-azione="${azione}" ` +
    `data-valore="${esc(valore)}" aria-pressed="${premuto ? 'true' : 'false'}">${dentro}<span class="scelta-nome">${esc(etichetta)}</span></button>`;
}

function aspettoDi(dati) {
  const a = dati?.aspetto && typeof dati.aspetto === 'object' ? dati.aspetto : {};
  return {
    assistente: nomeAssistente(dati),
    sceltoNome: a.sceltoNome === true,
    persona: testo(a.persona),
    tema: TEMI[a.tema] ? a.tema : 'scuro',
    accento: testo(a.accento),
    icona: a.icona && typeof a.icona === 'object' ? a.icona : { forma: 'punto', immagine: null },
    home: homeDi(dati),
    desktop: a.desktop === true,
    mac: suMac(dati),
  };
}

// I campi dei due nomi. `dove` distingue la pagina dal benvenuto (id diversi nella stessa pagina).
function campoNome(campo, a, dove, { conPulsante = true } = {}) {
  const id = `${dove}-${campo}`;
  const assistente = campo === 'assistente';
  const valore = assistente ? (a.sceltoNome ? a.assistente : '') : a.persona;
  return `<div class="campo" data-k="campo-${campo}"><label class="campo-etichetta" for="${id}">${assistente ? 'Come si chiama il tuo assistente' : 'Come ti chiami'}</label>` +
    `<div class="campo-riga"><input type="text" class="casella" id="${id}" data-campo="${campo}" maxlength="30" autocomplete="${assistente ? 'off' : 'name'}" ` +
    `placeholder="${assistente ? 'Per esempio Jarvis' : 'Nome e cognome'}" value="${esc(valore)}">` +
    (conPulsante ? `<button type="button" class="bottone" data-k="salva" data-azione="aspetto-nome" data-id="${campo}" data-casella="${id}">Salva</button>` : '') + '</div>' +
    `<p class="campo-aiuto">${assistente
      ? 'Lo vedrai nella barra, nella chat e nel titolo della finestra.'
      : 'Mi serve per riconoscerti nelle riunioni e nei messaggi, e per non contarti fra le persone con cui lavori.'}</p></div>`;
}

function sceltaColori(a) {
  const temi = Object.values(TEMI).map((t) => sceltaBottone({ azione: 'aspetto-tema', valore: t.id, etichetta: t.nome, premuto: a.tema === t.id,
    classe: `scelta-tema tema-${t.id}`, dentro: `<span class="campione-tema" aria-hidden="true"></span>` })).join('');
  const colori = PALETTE.map((p) => sceltaBottone({ azione: 'aspetto-accento', valore: p.id, etichetta: p.nome, premuto: a.accento === p.id,
    classe: 'scelta-colore', dentro: `<span class="campione campione-${p.id}" aria-hidden="true"></span>` })).join('');
  return `<div class="gruppo-scelte" role="group" aria-label="Tema" data-k="temi">${temi}</div>` +
    `<div class="gruppo-scelte gruppo-colori" role="group" aria-label="Colore" data-k="colori">${colori}</div>`;
}

function sceltaIcona(a, dove) {
  const forme = FORME.map((f) => sceltaBottone({ azione: 'aspetto-forma', valore: f.id, etichetta: f.nome, premuto: !a.icona.immagine && a.icona.forma === f.id,
    classe: 'scelta-forma', dentro: svgForma(f.id, 'segno-forma') })).join('');
  const id = `${dove}-immagine`;
  return `<div class="gruppo-scelte gruppo-forme" role="group" aria-label="Forma" data-k="forme">${forme}</div>` +
    '<div class="campo-riga campo-immagine" data-k="immagine">' +
    `<input type="file" class="solo-lettori casella-file" id="${id}" accept="image/png,image/jpeg,image/webp" data-azione-file="aspetto-immagine">` +
    `<label class="bottone" for="${id}">${icona('immagine')}<span>${a.icona.immagine ? 'Cambia l\'immagine' : 'Usa una tua immagine'}</span></label>` +
    (a.icona.immagine ? `<button type="button" class="bottone bottone-quieto" data-k="togli-immagine" data-azione="aspetto-togli-immagine">${icona('chiudi')}<span>Togli l'immagine</span></button>` : '') +
    '</div><p class="campo-aiuto">Un\'immagine tua resta su questo computer: la rimpicciolisco a 128 pixel.' +
    (a.desktop ? (a.mac ? ' La stessa icona va anche nel Dock, mentre l\'assistente è aperto.' : ' La stessa icona va anche sul collegamento del Desktop (Windows può metterci un momento ad aggiornarla).') : '') + '</p>';
}

// ───────────────────────────── acceso e spento (solo l'assistente installato) ─────────────────────────────
//
// L'assistente installato con l'installabile per Windows resta acceso anche a finestra chiusa, per rileggere le fonti.
// Si spegne con «Spegni» in Personalizza, oppure da solo dopo un po' di ore senza la finestra aperta; si riaccende dal
// collegamento sul Desktop o dal menu Start. Sul Mac lo stesso, e si riaccende da Launchpad, dal Dock o con Spotlight.
// Fuori dall'installato niente di tutto questo: si spegne dal terminale.

/** Il pannello gira su un Mac: il server lo dice con la voce `mac` (altrove non c'è). */
function suMac(dati) {
  return dati?.mac === true;
}

const RIACCENDI_MAC = 'da Launchpad, dal Dock o con Spotlight (Cmd+Spazio, poi il nome dell\'assistente)';

/**
 * L'assistente installato: `{ ore }`, dopo quante ore senza la finestra aperta si spegne da solo (0 = mai). `null` fuori
 * dall'installato (il server non manda la voce `installato`).
 */
export function installatoDi(dati) {
  const i = dati?.installato;
  if (!i || typeof i !== 'object') return null;
  return { ore: Number.isInteger(i.spegniDopoOre) && i.spegniDopoOre > 0 ? i.spegniDopoOre : 0 };
}

function dopoOre(ore) {
  return plurale(ore, 'dopo un\'ora', `dopo ${ore} ore`);
}

/** Nel benvenuto: cosa succede quando chiudi la finestra, e come mi spegni. */
export function fraseSpegnimento(ore) {
  return (ore > 0
    ? `Quando chiudi la finestra resto acceso per rileggere le fonti; ${dopoOre(ore)} senza la finestra aperta mi spengo da solo.`
    : 'Quando chiudi la finestra resto acceso per rileggere le fonti.') +
    ' Puoi spegnermi quando vuoi da «Personalizza», «Spegni».';
}

/** Accanto al pulsante «Spegni»: lo stesso, più corto, e come mi riaccendi (`mac`: l'installato sul Mac). */
export function fraseSpegnimentoCorta(ore, mac = false) {
  return (ore > 0
    ? `Chiusa la finestra resto acceso per rileggere le fonti; ${dopoOre(ore)} senza la finestra mi spengo da solo.`
    : 'Chiusa la finestra resto acceso per rileggere le fonti, finché non mi spegni da qui.') +
    (mac ? ` Mi riaccendi ${RIACCENDI_MAC}.` : ' Mi riaccendi dal collegamento sul Desktop o dal menu Start.');
}

/**
 * Dopo «Spegni»: la pagina dice che è spento e come riaccenderlo, sopra tutto il resto (come il benvenuto). app.js
 * prova anche a chiudere la finestra; se non si chiude, la frase dice di farlo.
 */
export function spento(dati) {
  return '<div class="benvenuto-velo" data-k="velo"></div>' +
    '<div class="benvenuto spento" role="dialog" aria-modal="true" aria-labelledby="spento-titolo" data-k="spento">' +
    `<div class="benvenuto-dentro" data-k="spento-dentro"><div class="benvenuto-segno" aria-hidden="true">${segnoIcona(dati)}</div>` +
    `<h2 id="spento-titolo" tabindex="-1">${esc(nomeAssistente(dati))} è spento.</h2>` +
    `<p class="benvenuto-sotto">Non rileggo più le fonti. Per riaccendermi apri l'assistente ${suMac(dati) ? RIACCENDI_MAC : 'dal collegamento sul Desktop o dal menu Start'}.</p>` +
    '<p class="benvenuto-sotto">Puoi chiudere questa finestra.</p></div></div>';
}

/** La pagina «Personalizza»: i nomi, i colori, l'icona, la home, il benvenuto; nell'installato, «Spegni». */
export function vistaPersonalizza(dati, adesso, ui = null) {
  const u = uiPiena(ui);
  const a = aspettoDi(dati);
  const quanti = a.home.length;
  const installato = installatoDi(dati);
  return testata('Personalizza', 'Come si chiama, come si vede e cosa c\'è nella home. Le scelte restano su questo computer.') +
    errore(u, 'aspetto') +
    // «Configurati da solo» (configura.js): si lancia e si rilancia da qui; il server lo manda solo con i dati veri
    (configuraDi(dati) ? sezione('Configurati da solo', schedaConfigura(dati, adesso, u), 'configura') : '') +
    sezione('I nomi', campoNome('assistente', a, 'pers') + campoNome('persona', a, 'pers'), 'nomi') +
    sezione('I colori', sceltaColori(a), 'colori') +
    sezione('L\'icona', `<div class="icona-anteprima" data-k="anteprima"><span class="marca-segno segno-grande" aria-hidden="true">${segnoIcona(dati)}</span>` +
      `<strong class="marca-nome">${esc(a.assistente)}</strong></div>` + sceltaIcona(a, 'pers'), 'icona') +
    sezione('La home', `<p class="discreto">${quanti ? `Nella home ${quanti === 1 ? 'c\'è un riquadro' : `ci sono ${quanti} riquadri`}: li sposti, li ingrandisci o li togli da lì.` : 'La home è vuota: la componi tu, riquadro per riquadro.'}</p>` +
      `<div class="azioni"><button type="button" class="bottone" data-k="modifica" data-azione="home-modifica">${icona('personalizza')}<span>Modifica la home</span></button></div>`, 'home') +
    sezione('Il cervello', '<p class="discreto">Con Claude Code, il programma di Anthropic, preparo brief e bozze e imparo da come lavori. Usa il tuo piano Claude.</p>' +
      bloccoCervello(dati, u, 'pers', adesso), 'cervello') +
    sezione('Come scrivo', '<p class="discreto">Come vuoi che risponda alle persone: tono, lunghezza, saluti, cosa non fare.</p>' +
      `<div class="azioni"><a class="bottone" data-k="vai-scrivo" href="#scrivo">${icona('penna')}<span>Apri «Come scrivo»</span></a></div>`, 'scrivo') +
    (modoDi(dati) === 'vero'
      ? sezione('La tua memoria', '<p class="discreto">Quello che ho imparato su persone e argomenti. Resta su questo computer: lo vedi e lo cancelli.</p>' +
        `<div class="azioni"><a class="bottone" data-k="vai-memoria" href="#memoria">${icona('persone')}<span>Apri la tua memoria</span></a></div>`, 'memoria')
      : '') +
    sezioneBarraRapida(dati, u) +
    sezione('Il benvenuto', '<p class="discreto">Collega Claude e accendi il cervello, poi mi configuro da solo.</p>' +
      `<div class="azioni"><button type="button" class="bottone" data-k="riapri" data-azione="benvenuto-apri">${icona('scintilla')}<span>Rivedi il benvenuto</span></button></div>`, 'benvenuto') +
    (installato
      ? sezione('Lo spegnimento', `<p class="discreto">${esc(fraseSpegnimentoCorta(installato.ore, suMac(dati)))}</p>` +
        `<div class="azioni">${bottone({ azione: 'spegni', etichetta: 'Spegni', icona: 'spegni', fermo: u.inCorso.spegni === true })}</div>` +
        errore(u, 'spegni'), 'spegni')
      : '');
}

// ───────────────────────────── Collega: Slack, posta e calendario ─────────────────────────────
//
// Le tre fonti che fanno capire con chi lavori e di cosa ti occupi. Si collegano dal pannello, senza il cervello:
// per ognuna cosa serve, come si fa, la prova vera del collegamento e poi la prima lettura, con l'avanzamento. Si
// legge soltanto. Le credenziali le tiene il server nella cartella dati: nella pagina tornano solo lo stato e chi.
// Si collegano solo con i dati veri: con i dati di esempio la pagina lo dice, e non mostra caselle da riempire.

const LINK_SLACK = 'https://api.slack.com/apps?new_app=1';
const LINK_APP_SLACK = 'https://api.slack.com/apps';
const LINK_PASSWORD_GOOGLE = 'https://myaccount.google.com/apppasswords';

/**
 * Come togliere l'accesso presso il servizio, dopo «Scollega» (gli stessi passi stanno nel messaggio della
 * disinstallazione, windows/installabile.iss, e nel README). Slack lo revoca il pannello da solo; se non ci riesce, o
 * per togliere anche l'app, ci sono questi passi.
 */
export const REVOCHE = {
  slack: {
    passi: [
      'Apri la pagina delle tue app di Slack e scegli l\'app dell\'assistente.',
      'In «Basic Information», in fondo, premi «Delete App»: la chiave smette di valere e l\'app sparisce dallo spazio di lavoro.',
    ],
    link: LINK_APP_SLACK, linkTesto: 'Apri le tue app di Slack',
  },
  posta: {
    passi: [
      'Con Gmail: apri le password per le app del tuo account Google ed elimina quella creata per l\'assistente.',
      'Con iCloud: su account.apple.com, in «Password specifiche per le app», revoca quella dell\'assistente.',
      'Con un\'altra posta: togli la password per le app nelle impostazioni di sicurezza della casella.',
    ],
    link: LINK_PASSWORD_GOOGLE, linkTesto: 'Apri le password per le app (Google)',
  },
  github: {
    passi: [
      'Su github.com clicca la tua foto, «Settings», poi «Developer settings» e, sotto «Personal access tokens», «Fine-grained tokens».',
      'A destra del token dell\'assistente clicca «Delete» e conferma: da quel momento non vale più.',
    ],
    link: 'https://github.com/settings/personal-access-tokens', linkTesto: 'Apri i token di GitHub',
  },
  sentry: {
    passi: [
      'In Sentry apri il menu del tuo account, «User settings», poi «Personal Tokens».',
      'Trova il token creato per l\'assistente e revocalo: da quel momento non vale più, per nessuno.',
    ],
    link: 'https://sentry.io/settings/account/api/auth-tokens/', linkTesto: 'Apri i token personali di Sentry',
  },
  clarity: {
    passi: [
      'Nel tuo progetto Clarity vai in «Settings», poi «Data Export».',
      'Nell\'elenco dei token, accanto a quello dell\'assistente, premi l\'icona del cestino: da quel momento non vale più.',
    ],
    link: 'https://clarity.microsoft.com', linkTesto: 'Apri Clarity',
  },
  posthog: {
    passi: [
      'In PostHog vai in «Settings», poi «Personal API keys».',
      'Nel menu «⋯» della riga della chiave dell\'assistente scegli «Delete» e conferma con «Permanently delete».',
    ],
    link: 'https://us.posthog.com/settings/user-api-keys', linkTesto: 'Apri le chiavi di PostHog (US)',
  },
  cloudwatch: {
    passi: [
      'Nella console di IAM apri «Users», l\'utente dell\'assistente e la scheda «Security credentials», sezione «Access keys».',
      'Nel menu «Actions» della chiave scegli «Deactivate» e conferma; poi, sempre da «Actions», «Delete»: scrivi l\'ID della chiave e premi «Delete».',
      'Se l\'utente serviva solo all\'assistente, puoi cancellare anche lui.',
    ],
    link: 'https://console.aws.amazon.com/iam/', linkTesto: 'Apri la console di IAM',
  },
  calendario: {
    passi: [
      'Con Google Calendar: nelle impostazioni scegli il calendario a sinistra e, accanto a «Indirizzo segreto in formato iCal», premi «Reimposta». L\'indirizzo vecchio smette di funzionare.',
      'Con Outlook: Impostazioni, Calendario, Calendari condivisi, «Pubblica un calendario»: «Reimposta i collegamenti» oppure «Annulla pubblicazione».',
    ],
  },
  database: {
    passi: [
      'Se l\'utente del database serviva solo all\'assistente, chiedi a chi gestisce il database di toglierlo, o almeno di cambiargli la password.',
      'Se ci arrivavi con un tunnel aperto solo per l\'assistente, chiudilo.',
    ],
  },
};

/** Dopo «Scollega»: cosa vale ancora presso il servizio e come toglierlo. Per Slack, se la chiave è già revocata, lo dice. */
function bloccoRevoca(fonte, revoca) {
  const r = REVOCHE[fonte.id];
  if (!r) return '';
  const fatta = fonte.id === 'slack' && revoca?.revocata === true;
  const testa = fatta
    ? '<strong>La chiave è stata revocata presso Slack: non vale più.</strong> Se non usi più l\'app, puoi toglierla del tutto:'
    : fonte.id === 'slack'
      ? '<strong>Non sono riuscito a revocare la chiave presso Slack.</strong> Vale ancora finché non la togli tu:'
      : `<strong>Ho tolto le credenziali da questo computer.</strong> ${fonte.id === 'posta' ? 'La password per le app vale ancora finché non la togli' : fonte.id === 'calendario' ? 'L\'indirizzo segreto vale ancora finché non lo reimposti' : fonte.id === 'database' ? 'L\'utente e la password del database valgono ancora' : `Presso ${fonte.nome} la credenziale vale ancora finché non la revochi`}:`;
  return `<div class="diretta-revoca" role="note" data-k="revoca"><p class="diretta-cosa">${testa}</p>` +
    `<ol class="fonte-passi">${r.passi.map((p) => `<li>${esc(p)}</li>`).join('')}</ol>` +
    (r.link ? `<div class="azioni">${linkEsterno(r.link, r.linkTesto, { classe: 'bottone', conIcona: true, chiave: 'link-revoca' })}</div>` : '') + '</div>';
}

/** Le tre fonti, con le parole per chi non è tecnico. I campi sono quelli che il server si aspetta. */
export const FONTI_DIRETTE = [
  {
    id: 'slack', nome: 'Slack',
    serve: 'Con chi parli e in quali canali: è il modo più veloce per capire con chi lavori.',
    cosaServe: 'Il tuo account Slack. Crei una piccola app tua, che può solo leggere, e copi il suo codice: tre minuti.',
    passi: [
      'Premi «Copia le impostazioni dell\'app» qui sotto.',
      'Apri la pagina delle app di Slack, scegli «From a manifest», il tuo spazio di lavoro, e incolla le impostazioni al posto di quelle che ci sono. Poi «Create».',
      'Premi «Install to Workspace» e poi «Allow»: l\'app chiede solo permessi di lettura.',
      'In «OAuth & Permissions» copia lo «User OAuth Token» (comincia con xoxp-) e incollalo qui sotto.',
    ],
    link: LINK_SLACK, linkTesto: 'Apri la pagina delle app di Slack',
    campi: [{ id: 'token', etichetta: 'Il codice dell\'app (User OAuth Token)', tipo: 'password', aiuto: 'Comincia con xoxp-.' }],
  },
  {
    id: 'posta', nome: 'Posta',
    serve: 'A chi scrivi e chi ti scrive: le persone con cui lavori anche fuori da Slack.',
    cosaServe: 'Il server della posta e una «password per le app»: non la tua password di sempre. Leggo solo mittenti, destinatari, oggetto e data, mai il testo.',
    passi: [
      'Con Gmail: nel tuo account Google attiva la verifica in due passaggi, poi crea una «password per le app» e copiala (sono 16 lettere).',
      'Server imap.gmail.com, porta 993, utente il tuo indirizzo, password quella per le app.',
      'Con un\'altra posta: il server IMAP lo trovi nelle istruzioni del tuo fornitore, di solito con la porta 993.',
      'Outlook.com e Hotmail per ora no: Microsoft non fa più entrare con una password per le app.',
    ],
    link: LINK_PASSWORD_GOOGLE, linkTesto: 'Crea la password per le app (Google)',
    campi: [
      { id: 'server', etichetta: 'Server della posta (IMAP)', tipo: 'text', segnaposto: 'imap.gmail.com' },
      { id: 'porta', etichetta: 'Porta', tipo: 'number', valore: '993' },
      { id: 'utente', etichetta: 'Il tuo indirizzo', tipo: 'email', segnaposto: 'nome@azienda.it' },
      { id: 'password', etichetta: 'Password per le app', tipo: 'password' },
    ],
  },
  {
    id: 'calendario', nome: 'Calendario',
    serve: 'Le riunioni: con chi ti vedi, quanto spesso e su cosa. Le prossime le metto anche in Oggi.',
    cosaServe: 'L\'indirizzo segreto del tuo calendario in formato iCal. Da lì leggo chi, quando e il titolo; mai le descrizioni.',
    passi: [
      'Con Google Calendar: apri le impostazioni, scegli il tuo calendario a sinistra e copia l\'«Indirizzo segreto in formato iCal».',
      'Con Outlook: Impostazioni, Calendario, Calendari condivisi, «Pubblica un calendario», e copia il link ICS.',
      'Incollalo qui sotto. È segreto come una password: resta su questo computer.',
    ],
    campi: [{ id: 'indirizzo', etichetta: 'Indirizzo del calendario (iCal)', tipo: 'password', aiuto: 'Comincia con https:// o webcal://.' }],
  },
];

/** Gli altri servizi: si elencano con quello che daranno, ma finché non funzionano dall'inizio alla fine sono «in arrivo». */
/**
 * Gli strumenti di lavoro, accanto a Slack, posta e calendario: ognuno con la credenziale più semplice e in sola
 * lettura. I passi e i nomi delle voci vengono dalla documentazione ufficiale di ciascun servizio (le fonti sono nella
 * consegna e nei file dei connettori, lib/collega/<id>.mjs). `facoltativo`: il campo si può lasciare vuoto.
 */
export const STRUMENTI = [
  {
    id: 'github', nome: 'GitHub',
    serve: 'Le tue modifiche al codice ancora aperte (le «pull request»), quelle che ti chiedono di rivedere, e se i controlli automatici sono passati. Vanno nel riquadro «Le tue PR».',
    cosaServe: 'Un token «Fine-grained» in sola lettura: una chiave che crei tu su GitHub in due minuti, vale solo per i repository che scegli e la cancelli quando vuoi. Non scrive, non approva e non unisce niente.',
    passi: [
      'Su github.com, in alto a destra, clicca la tua foto e poi «Settings».',
      'Nella colonna a sinistra clicca «Developer settings» (è in fondo), poi, sotto «Personal access tokens», «Fine-grained tokens».',
      'Clicca «Generate new token». In «Token name» scrivi per esempio «Assistente (sola lettura)»; in «Expiration» scegli quando scade (quando scade ne crei uno nuovo).',
      'In «Resource owner» scegli di chi sono i repository: il tuo account o l\'organizzazione. Se l\'organizzazione chiede un\'approvazione, finché non arriva il token vede solo i repository pubblici.',
      'In «Repository access» scegli «Only select repositories» e, in «Selected repositories», i repository dove lavori.',
      'In «Permissions», fra i permessi dei repository, metti in sola lettura («Read-only») solo questi: «Pull requests», «Commit statuses», «Actions» e «Metadata» (di solito c\'è già). Niente altro.',
      'Clicca «Generate token», copia il token (comincia con github_pat_) e incollalo qui sotto: GitHub lo mostra una volta sola. Un token classico (ghp_) non va bene.',
    ],
    link: 'https://github.com/settings/personal-access-tokens', linkTesto: 'Apri i token di GitHub',
    campi: [{ id: 'token', etichetta: 'Token di GitHub (fine-grained)', tipo: 'password', aiuto: 'Comincia con github_pat_. Resta su questo computer e va solo a GitHub.' }],
  },
  {
    id: 'clarity', nome: 'Clarity',
    serve: 'Come le persone usano il tuo sito: quante visite, dove cliccano più volte per la rabbia o a vuoto, e le pagine più viste. Non cambia niente nel progetto.',
    cosaServe: 'Il token dell\'esportazione dei dati («Data Export») del tuo progetto Clarity: lo può creare solo chi amministra il progetto. Clarity concede 10 letture al giorno, quindi rileggo al massimo ogni 3 ore.',
    passi: [
      'Apri il tuo progetto su clarity.microsoft.com (il pulsante qui sotto).',
      'Vai in «Settings», poi «Data Export», e premi «Generate new API token».',
      'Dai un nome al token, per esempio assistente-lettura (da 4 a 32 caratteri, senza spazi), e premi «Add».',
      'Premi «Copy token» e incollalo qui sotto: Clarity lo mostra una volta sola.',
      'Se non vedi «Data Export», non sei amministratore del progetto: chiedi a chi lo è di creare il token.',
    ],
    link: 'https://clarity.microsoft.com', linkTesto: 'Apri Clarity',
    campi: [{ id: 'token', etichetta: 'Token di Clarity («Data Export»)', tipo: 'password', aiuto: 'Un testo lungo, con due punti in mezzo. Resta su questo computer e va solo a Clarity.' }],
  },
  {
    id: 'sentry', nome: 'Sentry',
    serve: 'Gli errori del tuo prodotto: quanti problemi sono aperti, quanti nuovi nelle ultime 24 ore, e i più frequenti. Non chiude e non assegna niente.',
    cosaServe: 'Un token personale di Sentry con i soli permessi di lettura, lo slug della tua organizzazione e, solo se non usi sentry.io, il server.',
    passi: [
      'Entra in Sentry con il tuo account. In alto a sinistra apri il menu del tuo account, «User settings», poi «Personal Tokens» (su sentry.io si arriva anche dal pulsante qui sotto).',
      'Crea un token nuovo e scegli solo i permessi di lettura: «org:read», «project:read» ed «event:read». Niente altro: i permessi si scelgono adesso e dopo non si cambiano.',
      'Copia il token (comincia con sntryu_) e incollalo qui sotto. Un token dell\'organizzazione (sntrys_) non va bene: non legge i problemi.',
      'Lo slug dell\'organizzazione è il suo nome breve nell\'indirizzo di Sentry: in acme.sentry.io è «acme».',
      'Il server lascialo vuoto se usi sentry.io; scrivi de.sentry.io per la regione europea, o il nome del tuo Sentry (solo il nome, senza https://).',
    ],
    link: 'https://sentry.io/settings/account/api/auth-tokens/', linkTesto: 'Apri i token personali di Sentry',
    campi: [
      { id: 'token', etichetta: 'Token personale di Sentry', tipo: 'password', aiuto: 'Comincia con sntryu_.' },
      { id: 'organizzazione', etichetta: 'Slug dell\'organizzazione', tipo: 'text', segnaposto: 'acme' },
      { id: 'host', etichetta: 'Server di Sentry (facoltativo)', tipo: 'text', segnaposto: 'sentry.io', facoltativo: true },
    ],
  },
  {
    id: 'posthog', nome: 'PostHog',
    serve: 'I numeri del tuo prodotto o del tuo sito: quante persone lo usano, le pagine viste e gli eventi, giorno per giorno negli ultimi 7 giorni.',
    cosaServe: 'Una chiave API personale di PostHog con i soli permessi di lettura su «Project» e «Query», l\'ID del progetto e dove sta il tuo PostHog (US cloud, EU cloud o un vostro server). Rileggo al massimo una volta all\'ora.',
    passi: [
      'Apri PostHog e vai in «Settings», poi «Personal API keys» (il pulsante qui sotto è per US cloud; per EU cloud l\'indirizzo è eu.posthog.com/settings/user-api-keys).',
      'Premi «Create personal API key». In «Label» scrivi un nome che ti ricordi a cosa serve, per esempio «Assistente sola lettura».',
      'In «Organization & project access» scegli «Projects» e spunta il progetto da leggere.',
      'In «Scopes» metti «Read» su «Project» e su «Query», e lascia «No access» su tutto il resto.',
      'Premi «Create key» e copia subito la chiave (comincia con phx_): dopo non la vedi più. La chiave del progetto (phc_) non va bene.',
      'L\'ID del progetto è il numero dopo /project/ nell\'indirizzo di PostHog: in us.posthog.com/project/2/insights è 2.',
      'Dove sta: scrivi us per US cloud, eu per EU cloud, oppure il nome del vostro server (per esempio posthog.miazienda.it).',
    ],
    link: 'https://us.posthog.com/settings/user-api-keys', linkTesto: 'Apri le chiavi di PostHog (US)',
    campi: [
      { id: 'chiave', etichetta: 'Chiave API personale', tipo: 'password', aiuto: 'Comincia con phx_.' },
      { id: 'host', etichetta: 'Dove sta il tuo PostHog', tipo: 'text', segnaposto: 'eu', aiuto: 'us, eu, oppure il nome del vostro server.' },
      { id: 'progetto', etichetta: 'ID del progetto', tipo: 'text', segnaposto: '12345' },
    ],
  },
  {
    id: 'cloudwatch', nome: 'CloudWatch',
    serve: 'Gli allarmi dei tuoi server su AWS: quali stanno suonando adesso, da quando e perché. Non spegne e non cambia niente.',
    cosaServe: 'Una chiave di accesso (l\'ID e la chiave segreta) di un utente IAM che ha solo la policy di sola lettura «CloudWatchReadOnlyAccess», e la regione dei tuoi allarmi (per esempio eu-west-1). Io uso solo la lettura degli allarmi.',
    passi: [
      'Entra nella console di IAM (il pulsante qui sotto), scegli «Users» e poi «Create user». Come «User name» scrivi per esempio assistente-lettura e premi «Next».',
      'In «Set permissions» scegli «Attach policies directly», cerca e spunta «CloudWatchReadOnlyAccess», premi «Next» e poi «Create user».',
      'Apri l\'utente, vai nella scheda «Security credentials» e, nella sezione «Access keys», premi «Create access key».',
      'Scegli «Other», premi «Next» e poi «Create access key».',
      'Nella pagina «Retrieve access key» premi «Show» e copia l\'«Access key ID» (comincia con AKIA) e la «Secret access key»: AWS le mostra una volta sola. Poi «Done».',
      'La regione è quella dove hai creato gli allarmi, scritta come eu-west-1 o us-east-1.',
    ],
    link: 'https://console.aws.amazon.com/iam/', linkTesto: 'Apri la console di IAM',
    campi: [
      { id: 'idChiave', etichetta: 'Access key ID', tipo: 'password', aiuto: 'Comincia con AKIA. Una chiave temporanea (ASIA) non va bene.' },
      { id: 'chiaveSegreta', etichetta: 'Secret access key', tipo: 'password', aiuto: 'Lunga 40 caratteri. Resta su questo computer e va solo ad AWS.' },
      { id: 'regione', etichetta: 'Regione', tipo: 'text', segnaposto: 'eu-west-1' },
    ],
  },
  {
    // si legge solo su richiesta (lib/collega/database.mjs): niente riquadro nella home, e «Rileggi» rilegge solo
    // l'elenco delle tabelle
    id: 'database', nome: 'Database (sola lettura)', aRichiesta: true,
    serve: 'Quando mi chiedi in chat un numero o un fatto che sta nel tuo database («quanti iscritti ieri?», «che piano ha questo cliente?»), lo leggo da lì. Solo quando me lo chiedi, mai da solo, e solo in lettura.',
    cosaServe: 'Un database PostgreSQL che raggiungi da questo computer (di solito con un tunnel), il suo nome, un utente e la sua password: meglio un utente che può solo leggere. Ogni lettura è una domanda sola (SELECT o WITH), in una transazione di sola lettura, al massimo 10 secondi e 200 righe: tutto il resto lo rifiuto prima che arrivi al database. Le righe lette non le scrivo in nessun file.',
    passi: [
      'Se il database lo raggiungi con un tunnel, aprilo prima, oppure scrivi qui sotto il comando che lo apre e lo apro io quando serve. L\'indirizzo è quello del tunnel su questo computer (di solito 127.0.0.1) e la porta è quella locale del tunnel.',
      'Scrivi il nome del database e l\'utente. Se non li sai, chiedili a chi gestisce il database: meglio un utente di sola lettura, e l\'indirizzo di sola lettura del database se ce n\'è uno.',
      'Scrivi la password: resta su questo computer, cifrata, e va solo al database.',
      'Premi «Prova il collegamento»: entro e leggo l\'elenco delle tabelle e delle colonne che quell\'utente vede (solo i nomi, nessun dato).',
    ],
    campi: [
      { id: 'indirizzo', etichetta: 'Indirizzo', tipo: 'text', valore: '127.0.0.1', facoltativo: true, aiuto: 'Senza https:// e senza la porta. Vuoto vale 127.0.0.1, cioè questo computer.' },
      { id: 'porta', etichetta: 'Porta', tipo: 'text', valore: '15432', facoltativo: true, aiuto: 'Vuota vale 15432.' },
      { id: 'database', etichetta: 'Nome del database', tipo: 'text' },
      { id: 'utente', etichetta: 'Utente', tipo: 'text' },
      { id: 'password', etichetta: 'Password', tipo: 'password', aiuto: 'Resta su questo computer, cifrata, e va solo al database.' },
    ],
  },
];

/** Una riga che dice cosa ha letto uno strumento di lavoro, per la sua scheda in Collega. */
export function sintesiStrumento(id, riassunto) {
  const r = riassunto && typeof riassunto === 'object' ? riassunto : null;
  if (!r) return '';
  const n = (v) => (finito(v) ? v : 0);
  if (id === 'github') {
    return `${plurale(n(r.totali?.mie), '1 PR aperta', `${n(r.totali?.mie)} PR aperte`)} · ${plurale(n(r.totali?.revisioni), '1 revisione chiesta a te', `${n(r.totali?.revisioni)} revisioni chieste a te`)}`;
  }
  if (id === 'sentry') {
    return `${plurale(n(r.nonRisolti), '1 problema aperto', `${n(r.nonRisolti)}${r.piuDi ? '+' : ''} problemi aperti`)} · ${plurale(n(r.nuovi), '1 nuovo', `${n(r.nuovi)} nuovi`)} nelle ultime 24 ore`;
  }
  if (id === 'posthog') {
    return `${n(r.settimana?.utenti)} ${plurale(n(r.settimana?.utenti), 'persona', 'persone')} e ${n(r.settimana?.pagine)} pagine viste in 7 giorni`;
  }
  if (id === 'clarity') return `${n(r.sessioni)} ${plurale(n(r.sessioni), 'visita', 'visite')} nelle ultime 24 ore`;
  if (id === 'cloudwatch') {
    const a = n(r.inAllarme);
    return a ? `${a} ${plurale(a, 'allarme suona', 'allarmi suonano')} in ${testo(r.regione)}` : `nessun allarme suona in ${testo(r.regione)}`;
  }
  if (id === 'database') {
    // il numero vero di tabelle (lette tutte, a pagine); dagli schemi in su, se sono più di uno
    const schemi = n(r.schemi) > 1 ? ` in ${n(r.schemi)} schemi` : '';
    const base = `${plurale(n(r.tabelle), '1 tabella', `${n(r.tabelle)} tabelle`)}${schemi} e ${plurale(n(r.colonne), '1 colonna', `${n(r.colonne)} colonne`)} che posso leggere`;
    // al tetto delle 5000, oppure il database è cambiato mentre lo leggevo (rileggere lo sistema)
    if (n(r.mancano) > 0) return `${base}: altre ${n(r.mancano)} non sono nell'elenco ${n(r.tabelle) >= 5000 ? '(ne leggo al massimo 5000)' : '(sono cambiate mentre le leggevo: premi «Rileggi l\'elenco delle tabelle»)'}`;
    // un elenco di una versione di prima, che si fermava a 200 tabelle
    if (r.troncato) return `${base}, ma l'elenco non è completo: premi «Rileggi l'elenco delle tabelle»`;
    return base;
  }
  return '';
}

function statoDiretta(dati, id) {
  const s = dati?.dirette?.[id];
  return s && typeof s === 'object' ? s : {};
}

function leggeAdesso(s) {
  return Boolean(s.lettura && typeof s.lettura === 'object');
}

// L'avanzamento della lettura: una barra con i numeri, e la fase in parole.
const FASI_LETTURA = { persone: 'le persone', conversazioni: 'le conversazioni', messaggi: 'i messaggi', inviata: 'la posta inviata', arrivo: 'la posta in arrivo', calendario: 'il calendario' };

function avanzamentoLettura(s) {
  const l = s.lettura;
  const fatti = finito(l.fatti) ? l.fatti : 0;
  const totale = finito(l.totale) && l.totale > 0 ? l.totale : 0;
  const fase = FASI_LETTURA[l.fase] ?? 'le prime cose';
  const quanto = totale ? Math.min(100, Math.round((fatti / totale) * 100)) : 0;
  return `<div class="lettura" role="status" data-k="lettura"><p class="lettura-testo"><span class="puntini" aria-hidden="true"><i></i><i></i><i></i></span>` +
    `<span>Sto leggendo ${esc(fase)}${totale ? `: <span class="num">${esc(String(fatti))}</span> su <span class="num">${esc(String(totale))}</span>` : '…'}</span></p>` +
    `<div class="lettura-barra" aria-hidden="true"><span class="lettura-pieno w-${Math.round(quanto / 5) * 5}"></span></div></div>`;
}

function contiLettura(s, adesso) {
  const c = s.conti && typeof s.conti === 'object' ? s.conti : {};
  const pezzi = [];
  if (finito(c.riunioni) && c.riunioni > 0) pezzi.push(plurale(c.riunioni, '1 riunione', `${c.riunioni} riunioni`));
  if (finito(c.messaggi) && c.messaggi > 0) pezzi.push(plurale(c.messaggi, '1 messaggio', `${c.messaggi} messaggi`));
  if (finito(c.persone) && c.persone > 0) pezzi.push(plurale(c.persone, '1 persona', `${c.persone} persone`));
  const quando = testo(s.letta) ? `letta ${tempoFa(s.letta, adesso)}` : '';
  return [quando, pezzi.length ? pezzi.join(', ') : ''].filter(Boolean).join(' · ');
}

/** La scheda di una fonte diretta: a cosa serve, cosa serve, come si fa, le caselle, la prova e la lettura. */
function schedaDiretta(fonte, dati, adesso, u, { dove = 'pagina', soloChiave = false } = {}) {
  // nell'assistente installato Slack ha due strade: «con Claude» (connettori.js) e questa, con la chiave
  if (!soloChiave && conDueStrade(fonte, dati)) {
    return schedaDueStrade(fonte, dati, adesso, u, dove, (d) => schedaDiretta(fonte, d, adesso, u, { dove, soloChiave: true }));
  }
  // GitHub nell'assistente installato, con gh su questo computer: prima la strada con gh, poi quella con il token
  if (!soloChiave && fonte.id === 'github' && githubConGh(dati)) {
    return schedaGithub(fonte, dati, adesso, u, dove, (d) => schedaDiretta(fonte, d, adesso, u, { dove, soloChiave: true }));
  }
  const s = statoDiretta(dati, fonte.id);
  const chiave = `diretta:${fonte.id}`;
  const vero = modoDi(dati) === 'vero';
  const collegata = s.collegata === true;
  const statoTesto = collegata ? (leggeAdesso(s) ? 'sto leggendo' : 'collegata') : 'da collegare';
  const testa = `<header class="diretta-testa"><h3 class="diretta-nome">${esc(fonte.nome)}</h3>` +
    `<span class="etichetta${collegata ? ' etichetta-verde' : ''}" data-k="stato">${esc(statoTesto)}</span></header>`;
  let corpo = `<p class="diretta-serve">${esc(fonte.serve)}</p>`;
  // uno strumento di lavoro che c'è anche fra i connettori del suo Claude: lo si dice per primo
  if (vero && STRUMENTI.some((x) => x.id === fonte.id)) corpo += notaStrumentoConClaude(fonte, dati);
  if (!vero) {
    return `<article class="diretta diretta-${fonte.id}" data-k="diretta-${fonte.id}" data-diretta="${fonte.id}">${testa}${corpo}` +
      '<p class="discreto">Con i dati di esempio non si collega niente di vero: lo fai nell\'assistente con i tuoi dati.</p></article>';
  }
  if (collegata) {
    corpo += `<p class="diretta-chi" data-k="chi">${icona('spunta')}<span>Collegata${testo(s.chi) ? `: ${esc(s.chi)}` : ''}.</span></p>`;
    // collegata dalla porta (il travaso dal proprio Jarvis): da chi e quando (arrivi.js)
    corpo += rigaCollegataDa(fonte.id, dati, adesso);
    if (leggeAdesso(s)) corpo += avanzamentoLettura(s);
    else if (testo(s.errore)) corpo += `<p class="errore" role="alert" data-k="errore-lettura">${icona('avviso')}<span>L'ultima lettura non è riuscita: ${esc(s.errore)}</span></p>`;
    // uno strumento di lavoro dice cosa ha letto (il riassunto); le fonti quanti messaggi, riunioni e persone
    const strumento = STRUMENTI.some((x) => x.id === fonte.id);
    const sintesi = strumento ? [testo(s.letta) ? `letto ${tempoFa(s.letta, adesso)}` : '', sintesiStrumento(fonte.id, s.riassunto)].filter(Boolean).join(' · ') : '';
    const conti = strumento ? sintesi : contiLettura(s, adesso);
    if (conti && !leggeAdesso(s)) corpo += `<p class="discreto" data-k="conti">${esc(conti)}</p>`;
    if (fonte.aRichiesta) {
      corpo += '<p class="nota-riga" data-k="a-richiesta">Lo leggo solo quando mi chiedi un dato in chat, con il cervello acceso: mai da solo. Le righe lette non le scrivo in nessun file.</p>';
    }
    corpo += '<div class="azioni">' +
      bottone({ azione: 'diretta-rileggi', id: fonte.id, etichetta: fonte.aRichiesta ? 'Rileggi l\'elenco delle tabelle' : 'Rileggi adesso', icona: 'giro', fermo: leggeAdesso(s) || Boolean(u.inCorso[chiave]) }) +
      bottone({ azione: 'diretta-scollega', id: fonte.id, etichetta: 'Scollega', classe: 'bottone-quieto', fermo: Boolean(u.inCorso[chiave]) }) + '</div>';
  } else {
    if (u.revoche?.[fonte.id]) corpo += bloccoRevoca(fonte, u.revoche[fonte.id]);
    corpo += `<p class="diretta-cosa"><strong>Cosa ti serve.</strong> ${esc(fonte.cosaServe)}</p>` +
      `<ol class="fonte-passi">${fonte.passi.map((p) => `<li>${esc(p)}</li>`).join('')}</ol>`;
    const aiuti = [];
    if (fonte.id === 'slack') {
      aiuti.push(`<button type="button" class="bottone" data-k="manifest" data-azione="diretta-manifest">${icona('copia')}<span>${u.copiate?.manifest ? 'Copiate' : 'Copia le impostazioni dell\'app'}</span></button>`);
    }
    if (fonte.link) aiuti.push(linkEsterno(fonte.link, fonte.linkTesto, { classe: 'bottone', conIcona: true, chiave: 'link' }));
    if (aiuti.length) corpo += `<div class="azioni" data-k="aiuti">${aiuti.join('')}</div>`;
    if (fonte.id === 'slack' && testo(dati?.manifestSlack)) {
      corpo += piega('Le impostazioni dell\'app, da copiare a mano', `<pre class="manifest" data-k="manifest-testo">${esc(dati.manifestSlack)}</pre>`, 'manifest');
    }
    const campi = fonte.campi.map((c) => {
      const idCampo = `${dove}-${fonte.id}-${c.id}`;
      return `<div class="campo" data-k="campo-${c.id}"><label class="campo-etichetta" for="${idCampo}">${esc(c.etichetta)}</label>` +
        `<input class="casella" id="${idCampo}" type="${c.tipo}" data-diretta-campo="${c.id}"${c.facoltativo ? '' : ' data-serve="1"'} autocomplete="off" spellcheck="false"` +
        `${c.segnaposto ? ` placeholder="${esc(c.segnaposto)}"` : ''}${c.valore ? ` value="${esc(c.valore)}"` : ''}>` +
        (c.aiuto ? `<p class="campo-aiuto">${esc(c.aiuto)}</p>` : '') + '</div>';
    }).join('');
    // «Prova il collegamento» resta spento finché un campo che serve è vuoto (lo riaccende app.js mentre scrivi): così
    // non si legge un errore che sembra un guasto
    const vuoti = fonte.campi.some((c) => !c.facoltativo && !c.valore);
    corpo += `<div class="diretta-campi" data-k="campi">${campi}</div>` +
      '<div class="azioni">' + bottone({ azione: 'diretta-prova', id: fonte.id, etichetta: u.inCorso[chiave] ? 'Provo il collegamento…' : 'Prova il collegamento', icona: 'scudo', classe: 'bottone-pieno', fermo: Boolean(u.inCorso[chiave]) || vuoti }) + '</div>' +
      `<p class="campo-aiuto">Il pulsante si accende quando hai riempito i campi. Provo davvero a entrare, solo in lettura; se va, ${fonte.aRichiesta ? 'leggo l\'elenco delle tabelle e delle colonne (solo i nomi)' : `comincio subito ${STRUMENTI.some((x) => x.id === fonte.id) ? 'la prima lettura' : 'a leggere le ultime 4 settimane'}`}.</p>`;
  }
  // il database: il tunnel a richiesta, con o senza il database collegato (serve anche alla prima prova)
  if (fonte.id === 'database') corpo += bloccoTunnel(dati, adesso, u, dove);
  const esito = u.esiti?.[chiave];
  return `<article class="diretta diretta-${fonte.id}" data-k="diretta-${fonte.id}" data-diretta="${fonte.id}" id="diretta-${fonte.id}">${testa}${corpo}` +
    (esito ? `<p class="fonte-esito" role="status" data-k="esito">${esc(esito)}</p>` : '') + errore(u, chiave) + '</article>';
}

/**
 * Il tunnel del database a richiesta (lib/collega/tunnel.mjs): il comando che lo apre, scritto dalla persona. Lo lancia
 * il pannello quando serve una lettura e la porta non risponde, e lo chiude dopo qualche minuto senza letture e quando
 * si spegne. Quello che la persona sta scrivendo resta in `ui.tunnel.testo` (lo tiene app.js) finché non salva.
 */
function bloccoTunnel(dati, adesso, u, dove) {
  const t = dati?.tunnel && typeof dati.tunnel === 'object' ? dati.tunnel : null;
  if (!t) return '';
  const chiave = 'tunnel';
  const inCorso = Boolean(u.inCorso?.[chiave]);
  const scritto = typeof u.tunnel?.testo === 'string' ? u.tunnel.testo : testo(t.comando);
  const minuti = finito(t.inattivitaMinuti) ? t.inattivitaMinuti : 5;
  const secondi = finito(t.attesaSecondi) ? t.attesaSecondi : 30;
  const idCampo = `${dove}-tunnel-comando`;
  let stato = '';
  if (t.acceso) {
    stato = `<p class="diretta-chi" data-k="tunnel-aperto">${icona('spunta')}<span>Tunnel aperto da me${testo(t.dal) ? ` ${esc(tempoFa(t.dal, adesso))}` : ''}: lo chiudo dopo ${esc(String(minuti))} minuti senza letture.</span></p>`;
  } else if (t.errore && testo(t.errore.testo)) {
    stato = `<p class="errore" role="alert" data-k="tunnel-errore">${icona('avviso')}<span>L'ultima volta il tunnel non si è aperto: ${esc(t.errore.testo)}</span></p>`;
  } else if (testo(t.comando)) {
    stato = '<p class="discreto" data-k="tunnel-chiuso">Il tunnel adesso è chiuso: lo apro alla prossima lettura, se la porta non risponde.</p>';
  }
  const azioni = [
    bottone({ azione: 'tunnel-salva', etichetta: inCorso ? 'Salvo…' : 'Salva il comando', icona: 'spunta', fermo: inCorso }),
    ...(testo(t.comando) ? [bottone({ azione: 'tunnel-togli', etichetta: 'Togli il comando', classe: 'bottone-quieto', fermo: inCorso })] : []),
    ...(t.acceso ? [bottone({ azione: 'tunnel-chiudi', etichetta: 'Chiudi il tunnel adesso', icona: 'chiudi', classe: 'bottone-quieto', fermo: inCorso })] : []),
  ];
  return `<div class="diretta-tunnel" data-k="tunnel"><p class="mini-titolo">Tunnel a richiesta (facoltativo)</p>` +
    `<p class="discreto">Se il database lo raggiungi con un tunnel, scrivi qui il comando che lo apre, come lo scriveresti nel Terminale (per esempio aws ssm start-session …). Quando mi serve una lettura e la porta non risponde lo lancio io, aspetto al massimo ${esc(String(secondi))} secondi che la porta risponda, e lo chiudo dopo ${esc(String(minuti))} minuti senza letture e sempre quando mi spengo.</p>` +
    '<p class="nota-riga" data-k="tunnel-niente-password"><strong>Niente password dentro il comando.</strong> Le chiavi il programma le prende dai suoi file (per esempio il profilo di AWS con --profile). Un comando solo, lanciato senza shell: niente ; | & > < $ e niente a capo.</p>' +
    `<div class="campo campo-largo"><label class="campo-etichetta" for="${idCampo}">Comando del tunnel</label>` +
    `<input class="casella" id="${idCampo}" type="text" maxlength="1000" autocomplete="off" spellcheck="false" data-tunnel-campo="comando" ` +
    `placeholder="aws ssm start-session --target … --parameters … --profile …" value="${esc(scritto)}"></div>` +
    stato + `<div class="azioni">${azioni.join('')}</div>` +
    (u.esiti?.[chiave] ? `<p class="fonte-esito" role="status" data-k="tunnel-esito">${esc(u.esiti[chiave])}</p>` : '') + errore(u, chiave) + '</div>';
}

/** Cosa ha capito dalle letture: le persone con cui lavori di più e di cosa ti occupi. Sempre provvisorio. */
/**
 * «Di cosa si occupa ognuno» (lib/sbk/occupazioni.mjs, dal server in `capito.occupazioni`): per ogni persona con cui
 * lavori, i canali, le riunioni e gli oggetti delle email che tornano di più. Provvisorio finché la storia delle fonti
 * «con Claude» non è letta tutta (`capito.storia`).
 */
function bloccoOccupazioni(c) {
  const persone = elenco(c?.occupazioni).filter((p) => (testo(p?.nome) || testo(p?.email)) && elenco(p?.temi).some((t) => testo(t?.testo)));
  if (!persone.length) return '';
  const tema = (t) => (t.tipo === 'canale' ? t.testo : `«${t.testo}»`);
  const righe = persone.slice(0, 6).map((p) => {
    const temi = elenco(p.temi).filter((t) => testo(t?.testo)).slice(0, 3);
    return `<li class="capito-occupa" data-k="occupa-${esc(testo(p.email) || testo(p.nome))}"><span class="capito-nome">${esc(testo(p.nome) || testo(p.email))}</span>: ` +
      `${esc(temi.map(tema).join(' · '))}</li>`;
  }).join('');
  const s = c?.storia && typeof c.storia === 'object' ? c.storia : null;
  const settimane = finito(s?.settimane) ? s.settimane : 4;
  const lette = finito(s?.lette) ? Math.max(0, Math.min(settimane, Math.floor(s.lette))) : 0;
  const nota = s && s.finita !== true
    ? `<p class="discreto" data-k="occupa-storia"><span class="etichetta etichetta-provvisoria">provvisorio</span> Sto ancora leggendo la storia (${esc(String(lette))} su ${esc(String(settimane))}): a ogni lettura diventa più preciso.</p>`
    : '';
  return `<p class="mini-titolo">Di cosa si occupa ognuno</p><ul class="capito-occupazioni" data-k="occupazioni">${righe}</ul>${nota}`;
}

function bloccoCapito(dati, adesso) {
  const c = dati?.capito;
  const persone = elenco(c?.persone).filter((p) => testo(p?.nome) || testo(p?.email));
  const argomenti = elenco(c?.argomenti).filter((a) => testo(a?.testo));
  const leggendo = FONTI_DIRETTE.some((f) => leggeAdesso(statoDiretta(dati, f.id)));
  if (!persone.length && !argomenti.length) {
    return leggendo
      ? vuoto('Sto ancora leggendo.', 'Appena finisce la prima lettura ti dico con chi lavori di più e di cosa ti occupi.', true)
      : vuoto('Non ho ancora letto niente.', 'Collega almeno una fonte: dopo la prima lettura ti dico cosa ho capito.');
  }
  const chi = persone.slice(0, 6).map((p) => `<li class="capito-persona" data-k="${esc(testo(p.email) || testo(p.nome))}">${tondino(testo(p.nome) || testo(p.email))}` +
    `<span class="capito-nome">${esc(testo(p.nome) || testo(p.email))}</span>` +
    (finito(p.volte) ? `<span class="discreto num">${esc(plurale(p.volte, '1 contatto', `${p.volte} contatti`))}</span>` : '') + '</li>').join('');
  const cosa = argomenti.slice(0, 5).map((a) => `<li class="capito-argomento">${esc(a.testo)}</li>`).join('');
  const periodo = testo(c?.dal) && testo(c?.al) ? `dal ${dataBreve(c.dal)} al ${dataBreve(c.al)}` : '';
  return (chi ? `<p class="mini-titolo">Le persone con cui lavori di più</p><ul class="capito-persone">${chi}</ul>` : '') +
    (cosa ? `<p class="mini-titolo">Di cosa ti occupi, a quanto vedo</p><ul class="capito-argomenti">${cosa}</ul>` : '') +
    bloccoOccupazioni(c) +
    `<p class="discreto" data-k="provvisorio"><span class="etichetta etichetta-provvisoria">provvisorio</span> ` +
    `${esc(['L\'ho capito da titoli, partecipanti e date', periodo].filter(Boolean).join(', '))}: si affina a ogni lettura.${leggendo ? ' Sto ancora leggendo.' : ''}</p>`;
}

/**
 * Il task manager, nell'assistente installato (il nome del prodotto lo manda il server). Niente da incollare: si usa il connettore già registrato
 * nel Claude Code della persona, con il suo token (che non leggiamo e non copiamo). I task li legge il cervello, solo
 * in lettura: la scheda dice se il connettore c'è, l'ultima prova, l'ultima lettura e se il cervello è spento.
 */
function schedaTaskManager(dati, adesso, u) {
  const t = dati?.taskManager;
  const nome = testo(t?.nome) || 'Task manager';
  const prodotto = testo(t?.prodotto) || 'task manager';
  const fermo = u.inCorso.taskmanager === true;
  const acceso = t?.acceso === true;
  const testa = `<header class="diretta-testa"><h3 class="diretta-nome">${esc(nome)}</h3>` +
    `<span class="etichetta${acceso ? ' etichetta-verde' : ''}" data-k="stato">${acceso ? 'collegato' : 'da collegare'}</span></header>`;
  let corpo = '<p class="diretta-serve">I task assegnati a te: codice, titolo, stato, fase, scadenza e blocco. Finiscono nel riquadro dei task e nel riassunto del giorno.</p>';
  const claude = dati?.claudeCode ?? {};
  const cervelloAcceso = dati?.cervello?.acceso === true;
  if (acceso) {
    corpo += `<p class="diretta-chi" data-k="chi">${icona('spunta')}<span>Collegato con il connettore «${esc(testo(t.server))}» del tuo Claude Code.</span></p>`;
    const l = t.lettura;
    if (l && l.esito && l.esito !== 'ok') {
      corpo += `<p class="errore" role="alert" data-k="errore-lettura">${icona('avviso')}<span>L'ultima lettura non è riuscita${testo(l.dettaglio) ? `: ${esc(l.dettaglio)}` : '.'}</span></p>`;
    } else if (l && testo(l.quando)) {
      corpo += `<p class="discreto" data-k="conti">${esc(`letto ${tempoFa(l.quando, adesso)} · ${plurale(finito(l.quanti) ? l.quanti : 0, '1 task', `${finito(l.quanti) ? l.quanti : 0} task`)}`)}</p>`;
    } else {
      corpo += '<p class="discreto" data-k="conti">Non li ho ancora letti.</p>';
    }
    if (!cervelloAcceso) {
      corpo += '<p class="nota-riga" data-k="cervello-spento">I task li legge il cervello, che adesso è spento: accendilo in <a href="#personalizza">Personalizza</a> e li leggo subito, poi ogni mezz\'ora negli orari di lavoro.</p>';
    }
    corpo += '<div class="azioni">' +
      bottone({ azione: 'task-manager-rileggi', etichetta: 'Rileggi adesso', icona: 'giro', fermo: fermo || !cervelloAcceso }) +
      bottone({ azione: 'task-manager-scollega', etichetta: 'Scollega', classe: 'bottone-quieto', fermo }) + '</div>';
  } else if (claude.trovato !== true || claude.collegato !== true) {
    corpo += `<p class="nota-riga" data-k="serve-claude">Il task manager lo leggo con il tuo Claude Code, attraverso il connettore di ${esc(prodotto)}. ` +
      (claude.trovato !== true ? 'Su questo computer Claude Code non c\'è ancora: in <a href="#personalizza">Personalizza</a>, «Il cervello», trovi come averlo.' : 'Claude Code c\'è, ma non sei ancora entrato con il tuo account: in <a href="#personalizza">Personalizza</a>, «Il cervello», trovi come fare.') + '</p>';
  } else {
    const c = t?.connettore ?? {};
    corpo += c.trovato === true
      ? `<p class="diretta-chi" data-k="connettore">${icona('spunta')}<span>Nel tuo Claude Code c'è il connettore «${esc(testo(c.server))}».</span></p>` +
        '<p class="diretta-cosa"><strong>Cosa ti serve.</strong> Niente da incollare: uso quel connettore, con il tuo token, che non leggo e non copio.</p>'
      : `<p class="diretta-cosa"><strong>Cosa ti serve.</strong> Il connettore di ${esc(prodotto)} nel tuo Claude Code. Se non c'è, aggiungilo una volta: apri ${suMac(dati) ? 'il Terminale' : 'PowerShell'}, incolla il comando qui sotto mettendo il tuo token di ${esc(prodotto)} al posto di &lt;IL-TUO-TOKEN&gt;, premi Invio.</p>` +
        (testo(t?.comando) ? `<pre class="manifest comando-claude" data-k="comando-task">${esc(t.comando)}</pre>` : '');
    corpo += (freniSpenti(dati)
      ? '<p class="discreto">Il giro legge i task soltanto. Con i freni spenti, se me lo chiedi in chat, li creo e li aggiorno anche.</p>'
      : '<p class="discreto">Solo in lettura: non creo, non cambio, non commento e non cancello i task. Gli strumenti che scrivono sono negati dal programma.</p>') +
      '<div class="azioni">' + bottone({ azione: 'task-manager-prova', etichetta: fermo ? 'Provo il collegamento…' : 'Prova il collegamento', icona: 'scudo', classe: 'bottone-pieno', fermo }) + '</div>' +
      '<p class="campo-aiuto">Controllo che il connettore risponda (senza usare il tuo piano Claude). Se va, i task li legge il cervello.</p>';
  }
  const esito = testo(u.esiti?.taskmanager);
  return `<article class="diretta diretta-taskmanager" data-k="diretta-taskmanager" id="diretta-taskmanager">${testa}${corpo}` +
    (esito ? `<p class="fonte-esito" role="status" data-k="esito">${esc(esito)}</p>` : '') + errore(u, 'taskmanager') + '</article>';
}

/** La pagina «Collega»: le tre fonti, cosa ho capito, e gli altri servizi (in arrivo). */
export function vistaCollega(dati, adesso, ui = null) {
  const u = uiPiena(ui);
  const vero = modoDi(dati) === 'vero';
  return testata('Collega', 'Le fonti da cui leggo per capire con chi lavori e di cosa ti occupi. Sempre e solo in lettura.') +
    (vero ? '' : '<p class="nota-riga" data-k="esempio">Qui i dati sono di esempio: Slack, posta, calendario e gli strumenti di lavoro si collegano nell\'assistente con i tuoi dati.</p>') +
    (vero && configuraDi(dati) ? '<p class="discreto" data-k="vai-configura">Vuoi che guardi io cosa hai già e ti proponga cosa collegare? <a href="#configura">Configurati da solo</a></p>' : '') +
    sezione('Slack, posta e calendario', FONTI_DIRETTE.map((f) => schedaDiretta(f, dati, adesso, u)).join(''), 'dirette') +
    // SBK incluso nell'assistente installato (sbk.js): il server la manda solo lì
    (vero && memoriaSbkDi(dati) ? sezione('La memoria delle persone', schedaMemoriaSbk(dati, adesso, u), 'memoria-sbk') : '') +
    // quello che la persona ha già (il suo SBK, il suo Jarvis, i suoi md): il server lo manda solo con i dati veri
    (vero && arriviDi(dati) ? sezione('Il tuo SBK, il tuo Jarvis, i tuoi md', schedaArrivi(dati, adesso, u), 'arrivi') : '') +
    // gli altri connettori del suo Claude, a richiesta: solo nell'assistente installato (il server lo manda solo lì)
    (vero && dati?.altriConnettori && typeof dati.altriConnettori === 'object' ? sezione('Gli altri connettori del tuo Claude', sezioneAltriConnettori(dati, adesso, u), 'altri-connettori') : '') +
    (vero ? sezione('Cosa ho capito di te', bloccoCapito(dati, adesso) + '<p class="discreto" data-k="link-memoria"><a href="#memoria">Vedi e cancella la tua memoria</a></p>', 'capito') : '') +
    sezione('Gli strumenti di lavoro', '<p class="discreto">Il codice, gli errori, i numeri del prodotto, il sito e i server: ognuno con una chiave in sola lettura, con un suo riquadro nella home. Il database invece lo leggo solo quando mi chiedi un dato.</p>' +
      STRUMENTI.map((f) => schedaDiretta(f, dati, adesso, u)).join('') +
      // il task manager: solo nell'assistente installato (il server lo manda solo lì)
      (vero && dati?.taskManager && typeof dati.taskManager === 'object' ? schedaTaskManager(dati, adesso, u) : '') +
      (fonteDellaConfigurazione(dati) ? '<p class="discreto">Le fonti già scritte nella tua configurazione stanno nel riquadro «Fonti», in basso a sinistra.</p>' : ''), 'strumenti');
}

/** Ci sono fonti scritte nella configurazione (o lette dal cervello), cioè il riquadro «Fonti» in basso a sinistra? */
function fonteDellaConfigurazione(dati) {
  const f = fontiDaCollegare(dati);
  return Boolean(f) && !f.collega && f.voci.length > 0;
}

/**
 * I passi del benvenuto, in ordine: tre schermate. «claude» (collega Claude e accendi il cervello: l'unico che conta),
 * «configura» («Mi configuro da solo»: parte da sola appena il cervello è acceso, poi UNA schermata con le scelte) e
 * «fine» (la guida, corta). Nome, colori, icona, home, come scrivo e fonti stanno in Personalizza e in Collega.
 */
export const PASSI_BENVENUTO = ['claude', 'configura', 'fine'];

function passiDi(dati) {
  // «claude» c'è se il server dice se Claude Code è su questo computer (un server di prima non lo dice)
  const conClaude = typeof dati?.claudeCode?.trovato === 'boolean';
  // «configura» («Mi configuro da solo») c'è se il server lo manda: solo con i dati veri
  return PASSI_BENVENUTO.filter((p) => (p !== 'claude' || conClaude) && (p !== 'configura' || Boolean(configuraDi(dati))));
}

/** L'account di Claude Code in parole: la mail se Claude Code la dà, altrimenti la cartella dell'account. */
function accountInParole(claude) {
  return testo(claude?.email) || testo(claude?.account?.cartella) || 'quello di serie';
}

/** La frase da dire a un'altra sessione di Claude Code (Orca, un terminale), con «Copia». Solo nell'installato. */
function bloccoAltraSessione(claude, dove, titolo, u = null) {
  const t = testo(claude?.altraSessione);
  if (!t) return '';
  const copiata = u?.copiate?.[`${dove}-altra-sessione`] === true;
  return `<div class="altra-sessione" data-k="altra-sessione-${dove}"><p class="altra-sessione-titolo">${esc(titolo)}</p>` +
    `<div class="altra-sessione-riga"><pre class="manifest comando-claude" id="${dove}-altra-sessione" data-k="testo-altra-sessione">${esc(t)}</pre>` +
    `<button type="button" class="bottone" data-k="copia-altra-sessione" data-azione="claude-copia" data-casella="${dove}-altra-sessione">${icona(copiata ? 'spunta' : 'copia')}<span>${copiata ? 'Copiato' : 'Copia'}</span></button></div></div>`;
}

/** «alle 14:20», oppure «il 17/12 alle 14:00» se non è oggi. */
function finoAlle(istante, adesso = Date.now()) {
  const ms = millisecondi(istante);
  if (!Number.isFinite(ms)) return '';
  const d = new Date(ms);
  const oggi = new Date(millisecondi(adesso));
  return d.toDateString() === oggi.toDateString() ? `alle ${ora(ms)}` : `il ${d.getDate()}/${d.getMonth() + 1} alle ${ora(ms)}`;
}

/** Lo stato di un account dell'elenco, in parole. */
function statoAccount(a, adesso) {
  const fermo = testo(a.fermoFino) ? finoAlle(a.fermoFino, adesso) : '';
  if (a.inUso === true) return fermo ? `in uso · fermo fino ${fermo}` : 'in uso';
  if (a.collegato !== true) return a.motivo === 'scaduto' ? 'login scaduto' : 'non sei entrato';
  if (fermo) return `fermo fino ${fermo}${testo(a.perche) ? ` (${a.perche})` : ''}`;
  return 'collegato';
}

/**
 * Gli account di Claude Code di questo computer (solo nell'installato, lo manda il server): ognuno con il suo stato e
 * «Usa questo», che fa ripartire il cervello con quell'account; sotto, il cambio da solo quando uno finisce il limite.
 */
function bloccoScegliAccount(claude, u, adesso = Date.now()) {
  const elenco = Array.isArray(claude?.account?.elenco) ? claude.account.elenco.filter((a) => a && testo(a.chiave)) : null;
  if (!elenco) return '';
  if (!elenco.length) return '<p class="campo-aiuto" data-k="account-cerco">Cerco gli account di Claude Code di questo computer…</p>';
  const fermo = u.inCorso.cervello === true;
  const righe = elenco.map((a, i) => `<li class="account-riga${a.inUso === true ? ' account-in-uso' : ''}" data-k="account-${i}">` +
    `<span class="account-nome">${a.inUso === true ? icona('spunta') : ''}<strong>${esc(testo(a.email) || testo(a.nome) || 'account')}</strong>` +
    `${testo(a.email) && testo(a.nome) ? ` <span class="campo-aiuto">${esc(a.nome)}</span>` : ''}</span>` +
    `<span class="account-stato" data-k="account-stato">${esc(statoAccount(a, adesso))}</span>` +
    // anche senza login: il clic dice il comando per rientrare con quell'account
    (a.inUso === true ? '' : bottone({ azione: 'account-usa', etichetta: 'Usa questo', classe: 'bottone-quieto', dati: { chiave: a.chiave }, fermo })) +
    '</li>').join('');
  const automatico = claude.account.automatico === true;
  return `<div class="account-scegli" data-k="account-elenco"><p class="altra-sessione-titolo">Gli account di Claude Code di questo computer:</p>` +
    `<ul class="account-righe">${righe}</ul>` +
    `<p class="campo-aiuto" data-k="account-automatico">${automatico ? 'Quando un account finisce il limite passo da solo al primo che funziona.' : 'Quando un account finisce il limite il cervello si ferma finché non ne scegli un altro.'} ` +
    `<button type="button" class="collegamento-bottone" data-k="account-automatico-bottone" data-azione="account-automatico" data-acceso="${automatico ? 'false' : 'true'}"${fermo ? ' disabled' : ''}>${automatico ? 'Spegni il cambio da solo' : 'Cambia da solo'}</button></p></div>`;
}

/**
 * Il cervello è partito davvero: acceso e con un segno di vita da questa accensione (`vivo`, lo manda il server). Un
 * server di prima non manda `vivo`: allora vale «acceso».
 */
export function cervelloPartito(dati) {
  return dati?.cervello?.acceso === true && dati.cervello.vivo !== false;
}

/** Acceso ma non ancora partito: Claude Code aspetta una risposta alle sue domande della prima volta. */
function cervelloAccendendo(dati) {
  return dati?.cervello?.acceso === true && dati.cervello.vivo === false;
}

/** Dopo quanto, con il cervello acceso ma ancora zitto, il passo 1 del benvenuto offre «Avanti lo stesso». */
export const MS_AVANTI_LO_STESSO = 60000;

/**
 * Nei primi secondi dopo l'accensione il segno di vita manca sempre (Claude Code parte, poi /avvio usa il primo
 * strumento), anche senza nessuna domanda: fino a qui si dice solo «si sta accendendo», non «aspetta una tua risposta».
 */
export const MS_SOLO_SI_ACCENDE = 20000;

/** Acceso da meno di `MS_SOLO_SI_ACCENDE`: nessuna domanda da cercare nella sua finestra, per ora. */
export function appenaAcceso(cervello, adesso = Date.now()) {
  const partenza = millisecondi(cervello?.dal);
  return Number.isFinite(partenza) && millisecondi(adesso) - partenza < MS_SOLO_SI_ACCENDE;
}

/**
 * Il cervello acceso ma fermo, con il perché che sa il pannello (il limite d'uso, il login, un errore dell'API: il
 * gancio degli errori; lib/sveglia.mjs). Prima del primo segno di vita è il solo perché che non sono le domande.
 */
function fermoDi(dati) {
  const f = dati?.cervello?.acceso === true ? dati.cervello.fermo : null;
  return f && typeof f === 'object' && testo(f.testo) ? f : null;
}

/**
 * Le domande in inglese che Claude Code fa la prima volta nella finestra del cervello, con le parole dello schermo e i
 * tasti. Alla prima il cursore parte su «No, exit»: con Invio il cervello si chiude. Non si risponde mai al posto della
 * persona: qui si spiega soltanto.
 */
function istruzioniPrimaVolta(dati) {
  const finestra = suMac(dati) ? 'nella sua finestra del Terminale' : 'nella sua finestra';
  return `<div class="prima-volta" data-k="prima-volta"><p class="prima-volta-titolo">La prima volta Claude Code ti fa una o due domande in inglese, ${finestra}:</p>` +
    '<ol class="prima-volta-passi">' +
    '<li data-k="domanda-fiducia">«Is this a project you created or one you trust?»: scegli <strong>«Yes, I trust this folder»</strong> con <kbd>↓</kbd> (freccia giù), poi <kbd>Invio</kbd>. ' +
    'È la cartella del cervello, dentro l\'assistente. Con Invio su «No, exit» il cervello si chiude.</li>' +
    '<li data-k="domanda-chrome">Se chiede del browser («Claude in Chrome extension detected»): basta <kbd>Invio</kbd>.</li>' +
    '</ol></div>';
}

/**
 * Claude Code e il cervello, in uno solo dei suoi casi, con il suo pulsante: non c'è (come si installa, «Ho fatto,
 * ricontrolla»); c'è ma non sei entrato, o il login è scaduto («Entra adesso», oppure la frase per un'altra sessione);
 * c'è e sei entrato (con quale account, «Accendi il cervello»); il cervello è acceso. Nel benvenuto (`dove` 'benv')
 * con «Più tardi»; in Personalizza ('pers') con «Spegni il cervello» e l'account che si cambia.
 */
function bloccoCervello(dati, ui, dove, adesso = Date.now()) {
  const u = uiPiena(ui);
  const claude = dati?.claudeCode ?? {};
  const installato = installatoDi(dati);
  const acceso = dati?.cervello?.acceso === true;
  const benv = dove === 'benv';
  const terminale = suMac(dati) ? 'il Terminale' : 'PowerShell';
  const esito = testo(u.esiti?.cervello);
  // perché non è partito l'ultima volta (lo scrive la sessione del cervello, per esempio Claude Code non collegato):
  // sopra il «si apre la sua finestra» rimasto dal clic, che non vale più
  const problema = !acceso ? testo(dati?.cervello?.problema?.testo) : '';
  const coda = (problema ? `<p class="errore" role="alert" data-k="problema-cervello">${icona('avviso')}<span>${esc(problema)}</span></p>` : '') +
    (esito && !problema ? `<p class="fonte-esito" role="status" data-k="esito-cervello">${esc(esito)}</p>` : '') + errore(u, 'cervello');
  const fermo = u.inCorso.cervello === true;
  // le azioni: nel benvenuto «Più tardi» a sinistra del pulsante principale, in Personalizza solo il pulsante
  const azioni = (principale) => (benv
    ? '<div class="benvenuto-azioni" data-k="azioni-cervello"><span></span><span class="benvenuto-destra">' +
      '<button type="button" class="bottone bottone-quieto" data-k="dopo" data-azione="benvenuto-chiudi">Più tardi</button>' + `${principale}</span></div>`
    : (principale ? `<div class="azioni" data-k="azioni-cervello">${principale}</div>` : ''));
  const avanti = '<button type="button" class="bottone bottone-pieno" data-k="avanti" data-azione="benvenuto-avanti">Avanti</button>';

  // con quale account (in Personalizza con «Cambia», che mostra la frase per l'altra sessione): una riga sola
  const conElenco = Array.isArray(claude.account?.elenco);
  const cambia = !benv && (testo(claude.altraSessione) || conElenco)
    ? ` · <button type="button" class="collegamento-bottone" data-k="claude-cambia" data-azione="claude-cambia" aria-expanded="${u.claudeCambia ? 'true' : 'false'}">Cambia</button>`
    : '';
  // il cervello acceso con un account diverso da quello scritto adesso (cambiato mentre era acceso): quello vero
  const partitoCon = acceso ? testo(dati.cervello.altroAccount?.cartella) : '';
  const rigaAccount = (segno) => `<p class="diretta-chi" data-k="claude">${segno ? icona('spunta') : ''}<span>Claude Code: account <strong data-k="account">${esc(accountInParole(claude))}</strong>${cambia}</span></p>` +
    (partitoCon
      ? `<p class="nota-riga" data-k="account-dopo">Il cervello acceso usa ancora l'account con cui è partito (${esc(partitoCon)}): ${esc(accountInParole(claude))} vale dalla prossima accensione. Per passare subito, spegnilo e riaccendilo.</p>`
      : '') +
    // l'ultimo cambio di account (scelto qui o fatto da solo), di oggi
    (!benv && testo(claude.account?.ultimoCambio?.testo) ? `<p class="nota-riga" role="status" data-k="account-cambio">${esc(claude.account.ultimoCambio.testo)}</p>` : '') +
    (u.claudeCambia && !benv
      ? bloccoScegliAccount(claude, u, adesso) +
        bloccoAltraSessione(claude, dove, conElenco ? 'Per un account che non è in elenco, di\' questo alla sessione di Claude Code che lo usa:' : 'Per usare un altro account, di\' questo alla sessione di Claude Code che lo usa:', u) +
        (acceso && !partitoCon && !conElenco ? '<p class="campo-aiuto" data-k="cambia-dopo">Il cervello acceso resta con l\'account con cui è partito: quello nuovo vale dalla prossima accensione.</p>' : '')
      : '');
  const dal = acceso && testo(dati.cervello.dal) ? ` dalle ${esc(ora(dati.cervello.dal))}` : '';

  // acceso ma non ancora partito: Claude Code aspetta, nella sua finestra, le risposte alle domande della prima volta.
  // Si dice qui, con le istruzioni, finché il gancio non dà un segno di vita; dopo un po' il benvenuto va avanti lo
  // stesso, se lo vuoi (il cervello può lavorare anche senza che il segno arrivi, per esempio con un gancio rotto).
  // Fermo per un errore dell'API (il limite d'uso) il perché è quello, non le domande: si dice quello, e il benvenuto
  // può andare avanti subito. In Personalizza, nei primi secondi, solo «si sta accendendo» (le domande forse non ci sono)
  if (cervelloAccendendo(dati)) {
    const fermoOra = fermoDi(dati);
    const presto = !benv && !fermoOra && appenaAcceso(dati.cervello, adesso);
    const testa = fermoOra
      ? `<p class="nota-riga" role="alert" data-k="cervello-fermo">${esc(testo(fermoOra.testo))}</p>`
      : `<p class="nota-riga" role="status" data-k="cervello-accendendo">Il cervello si sta accendendo${dal}${presto ? '' : ': comincia appena rispondi alle domande nella sua finestra'}.</p>`;
    const istruzioni = fermoOra || presto ? '' : istruzioniPrimaVolta(dati);
    if (benv) {
      const partenza = millisecondi(dati.cervello.dal);
      const daTanto = Boolean(fermoOra) || (Number.isFinite(partenza) && millisecondi(adesso) - partenza >= MS_AVANTI_LO_STESSO);
      return testa + istruzioni +
        (daTanto && !fermoOra ? '<p class="campo-aiuto" data-k="non-parte">Non vedo ancora il cervello al lavoro. Se nella sua finestra ha già risposto e lavora, vai avanti lo stesso.</p>' : '') +
        coda + azioni(daTanto ? '<button type="button" class="bottone bottone-pieno" data-k="avanti-lo-stesso" data-azione="benvenuto-avanti">Avanti lo stesso</button>' : '');
    }
    return testa + istruzioni + rigaAccount(false) +
      (installato ? coda + azioni(bottone({ azione: 'cervello-spegni', etichetta: 'Spegni il cervello', icona: 'spegni', fermo })) : coda);
  }

  if (acceso) {
    if (benv) {
      return `<p class="diretta-chi" data-k="claude">${icona('spunta')}<span>Il cervello è acceso${dal}, con ${partitoCon ? `l'account con cui è partito (${esc(partitoCon)})` : esc(accountInParole(claude))}.</span></p>` +
        (partitoCon ? `<p class="campo-aiuto" data-k="account-dopo">${esc(accountInParole(claude))} vale dalla prossima accensione.</p>` : '') +
        coda + '<div class="benvenuto-azioni"><span></span><span class="benvenuto-destra">' + avanti + '</span></div>';
    }
    return `<p class="diretta-chi" data-k="cervello-acceso">${icona('spunta')}<span>Il cervello è acceso${dal}.</span></p>` + rigaAccount(false) +
      (installato
        ? '<p class="discreto cervello-come">Lavora nella sua finestra, con il tuo piano Claude. Per spegnerlo: il pulsante qui sotto, oppure chiudi quella finestra.</p>' +
          coda + azioni(bottone({ azione: 'cervello-spegni', etichetta: 'Spegni il cervello', icona: 'spegni', fermo }))
        : '<p class="discreto cervello-come">Si spegne chiudendo la sua sessione nel terminale.</p>' + coda);
  }
  if (claude.trovato !== true) {
    return `<p class="nota-riga" data-k="claude">Claude Code non c'è ancora su questo computer. Installalo: apri ${terminale}, incolla questo comando e premi Invio.</p>` +
      `<pre class="manifest comando-claude" data-k="comando-${dove}">${suMac(dati) ? 'curl -fsSL https://claude.ai/install.sh | bash' : 'irm https://claude.ai/install.ps1 | iex'}</pre>` +
      coda + azioni(bottone({ azione: 'claude-ricontrolla', etichetta: fermo ? 'Controllo…' : 'Ho fatto, ricontrolla', icona: 'spunta', classe: 'bottone-pieno', fermo }));
  }
  if (!installato) {
    return `<p class="diretta-chi" data-k="claude">${icona('spunta')}<span>Claude Code c'è su questo computer.</span></p>` +
      '<p class="discreto">Qui il cervello si accende dal terminale, con «node avvia.mjs --cervello».</p>' + coda + (benv ? azioni(avanti) : '');
  }
  if (claude.collegato !== true) {
    const scaduto = claude.motivo === 'scaduto';
    return `<p class="nota-riga" data-k="claude-entra">${scaduto ? 'Claude Code c\'è, ma il login del tuo account è scaduto.' : 'Claude Code c\'è, ma non sei ancora entrato con il tuo account.'}</p>` +
      '<div class="strade-claude" data-k="strade-claude">' +
      `<div class="strada-claude strada-prima" data-k="strada-entra"><p class="campo-aiuto">Si apre ${terminale} con Claude Code: entra${scaduto ? ' di nuovo' : ''} con il tuo account, e qui me ne accorgo da solo.</p>` +
      `<div class="azioni">${bottone({ azione: 'claude-entra', etichetta: fermo ? 'Apro…' : 'Entra adesso', icona: 'spina', classe: 'bottone-pieno', fermo })}</div></div>` +
      bloccoAltraSessione(claude, dove, 'Usi già Claude Code in un\'altra sessione (Orca, un terminale)? Dille questo:', u) + '</div>' +
      coda + (benv ? azioni('') : '');
  }
  // c'è e sei entrato: con quale account; nel benvenuto il pulsante grande, in Personalizza anche cosa fa
  const account = rigaAccount(true);
  const accendi = bottone({ azione: 'cervello-accendi', etichetta: fermo ? 'Accendo…' : 'Accendi il cervello', icona: 'scintilla', classe: `bottone-pieno${benv ? ' bottone-grande' : ''}`, fermo });
  if (benv) {
    return account + '<p class="benvenuto-sotto">Si apre una finestra sua e usa il tuo piano Claude: lasciala aperta. La spegni quando vuoi.</p>' +
      coda + istruzioniPrimaVolta(dati) + azioni(accendi);
  }
  return account +
    '<ul class="cervello-cosa" data-k="cervello-cosa">' +
    '<li><strong>Cosa fa:</strong> prende gli ordini che mi scrivi in chat, prepara brief e bozze, e costruisce la memoria delle persone imparando da come lavori. ' +
    (freniSpenti(dati) ? 'Con i freni spenti fa quello che gli scrivi: le bozze le mette dentro Slack o la posta senza inviarle, e invia solo se glielo scrivi.' : 'Verso gli altri solo bozze: non invia niente.') + '</li>' +
    '<li><strong>Cosa consuma:</strong> il tuo piano Claude, come quando usi Claude Code tu.</li>' +
    '<li><strong>Come si spegne:</strong> «Spegni il cervello» qui, oppure chiudendo la sua finestra. Si spegne anche quando spegni l\'assistente.</li>' +
    '</ul>' + azioni(accendi) + '<p class="campo-aiuto">Si apre una finestra sua: lasciala aperta mentre lavori.</p>' + coda;
}

/** Il passo 1 del benvenuto: collega Claude e accendi il cervello. */
function passoClaude(dati, u, adesso) {
  const acceso = dati?.cervello?.acceso === true;
  const titolo = cervelloAccendendo(dati) ? (fermoDi(dati) ? 'Il cervello è acceso ma fermo' : 'Il cervello si sta accendendo')
    : acceso ? 'Il cervello è acceso' : 'Collega Claude e accendi il cervello';
  return `<h2 id="benvenuto-titolo" tabindex="-1">${titolo}</h2>` +
    (acceso ? '' : '<p class="benvenuto-sotto">Il cervello è Claude Code, il programma di Anthropic, con il tuo piano Claude. Appena è partito mi configuro da solo.</p>') +
    bloccoCervello(dati, u, 'benv', adesso);
}

/**
 * Nei passi dopo il primo, il cervello che non è (più) partito: si è spento (con il perché più probabile e il pulsante
 * per riaccenderlo) oppure si sta ancora accendendo (con le istruzioni). Solo nell'assistente installato, dove il
 * cervello si accende da qui; vuoto con il cervello partito.
 */
function cervelloNelBenvenuto(dati, u) {
  if (!installatoDi(dati) || !passiDi(dati).includes('claude') || cervelloPartito(dati)) return '';
  if (cervelloAccendendo(dati)) {
    const fermoOra = fermoDi(dati);
    if (fermoOra) return `<div class="cervello-avviso" role="alert" data-k="cervello-fermo"><p>${esc(testo(fermoOra.testo))}</p></div>`;
    return '<div class="cervello-avviso" role="status" data-k="cervello-accendendo"><p><strong>Il cervello si sta ancora accendendo</strong>: comincia appena rispondi alle domande nella sua finestra.</p>' +
      `${istruzioniPrimaVolta(dati)}</div>`;
  }
  const problema = dati?.cervello?.problema;
  const perche = testo(problema?.testo) || 'Forse si è chiusa la sua finestra, o l\'hai spento tu.';
  const fermo = u.inCorso.cervello === true;
  return `<div class="cervello-avviso cervello-avviso-spento" role="alert" data-k="cervello-spento"><p><strong>Il cervello si è spento.</strong> ${esc(perche)}</p>` +
    (problema?.motivo === 'non-partito' ? istruzioniPrimaVolta(dati) : '') +
    `<div class="azioni">${bottone({ azione: 'cervello-accendi', etichetta: fermo ? 'Accendo…' : 'Riaccendi il cervello', icona: 'scintilla', classe: 'bottone-pieno', fermo })}</div>` +
    errore(u, 'cervello') + '</div>';
}

/** La guida, una schermata: una riga per gesto, con i nomi e le scorciatoie veri dell'installazione. */
function passoFine(dati) {
  const a = aspettoDi(dati);
  const b = dati?.barra;
  const barra = b && typeof b === 'object' && b.acceso === true && testo(b.etichetta)
    ? ` Da qualunque programma: ${testo(b.etichetta)} (${testo(b.aParole)}) apre la barra rapida.`
    : '';
  const righe = [
    `<li data-k="guida-parla"><strong>Parlami</strong>: scrivimi nella chat${suMac(dati) ? ', o detta con il microfono accanto a «Invia»' : ''}.${esc(barra)}</li>`,
    modoDi(dati) === 'vero' ? '<li data-k="guida-permessi"><strong>Cosa posso fare e cosa no</strong> lo decidi tu, in «Cosa può fare».</li>' : '',
    '<li data-k="guida-collega"><strong>Le altre fonti</strong> le colleghi in «Collega».</li>',
    // nell'installato anche che, chiusa la finestra, resto acceso, quando mi spengo da solo e come mi spegni
    installatoDi(dati)
      ? `<li data-k="spegnimento"><strong>Nome, colori e home</strong> li cambi in «Personalizza». ${esc(fraseSpegnimento(installatoDi(dati).ore))}</li>`
      : '<li data-k="guida-personalizza"><strong>Nome, colori e home</strong> li cambi in «Personalizza».</li>',
  ].filter(Boolean).join('');
  return `<div class="benvenuto-segno" aria-hidden="true">${segnoIcona(dati)}</div>` +
    // «pronto» solo con il cervello partito: spento o ancora fermo alle sue domande lo dice (e l'avviso sotto il perché)
    `<h2 id="benvenuto-titolo" tabindex="-1">${!installatoDi(dati) || !passiDi(dati).includes('claude') || cervelloPartito(dati)
      ? `Fatto: ${esc(a.assistente)} è pronto.`
      : cervelloAccendendo(dati) ? (fermoDi(dati) ? 'Quasi fatto: il cervello è fermo.' : 'Quasi fatto: il cervello si sta ancora accendendo.') : 'Quasi fatto: il cervello è spento.'}</h2>` +
    `<ul class="guida" data-k="guida">${righe}</ul>` +
    '<div class="benvenuto-azioni"><span></span><span class="benvenuto-destra">' +
    '<button type="button" class="bottone bottone-pieno bottone-grande" data-k="avanti" data-azione="benvenuto-fine">Comincia</button></span></div>';
}

// ───────────────────────────── La tua memoria ─────────────────────────────

/**
 * «La tua memoria»: le persone e gli argomenti che ho imparato da quello che colleghi e fai. Si vede e si cancella:
 * una voce alla volta, oppure tutto (con una conferma). Solo con i dati veri.
 */
export function vistaMemoria(dati, adesso, ui = null) {
  const u = uiPiena(ui);
  const intro = testata('La tua memoria', 'Quello che ho imparato su persone e argomenti da quello che colleghi e fai. Resta solo su questo computer: qui lo vedi e lo cancelli.');
  if (modoDi(dati) !== 'vero') {
    return intro + '<p class="nota-riga" data-k="esempio">Con i dati di esempio la memoria è quella di prova: qui non si cancella niente.</p>';
  }
  const m = dati?.tuaMemoria;
  // le regole, i ricordi e i documenti che la persona ha portato dai suoi md o dal suo Jarvis (arrivi.js)
  const portati = bloccoTenuti(dati, adesso, u);
  if (!m || m.vuota) {
    return intro + vuoto('Non ho ancora imparato niente.', 'Collega una fonte da «Collega»: dopo la prima lettura qui vedi chi ho conosciuto e di cosa ti occupi.') + errore(u, 'memoria') + portati;
  }
  const conti = [finito(m.quante?.riunioni) && m.quante.riunioni ? `${m.quante.riunioni} ${plurale(m.quante.riunioni, 'riunione', 'riunioni')}` : '',
    finito(m.quante?.messaggi) && m.quante.messaggi ? `${m.quante.messaggi} ${plurale(m.quante.messaggi, 'messaggio', 'messaggi')}` : ''].filter(Boolean).join(' e ');
  const fermo = u.inCorso.memoria === true;
  const voce = (tipo, chiave, titolo, dettaglio) => `<li class="memoria-voce" data-k="m-${tipo}-${esc(chiave)}"><span class="memoria-testo"><span class="memoria-titolo">${esc(titolo)}</span>` +
    (dettaglio ? `<span class="discreto">${esc(dettaglio)}</span>` : '') + '</span>' +
    `<button type="button" class="bottone bottone-quieto" data-azione="memoria-dimentica" data-tipo="${tipo}" data-chiave="${esc(chiave)}"${fermo ? ' disabled' : ''}>Dimentica</button></li>`;
  const persone = elenco(m.persone).map((p) => voce('persona', p.chiave, testo(p.nome) || testo(p.email) || p.chiave,
    [testo(p.nome) && testo(p.email) ? p.email : '', finito(p.volte) && p.volte ? `${p.volte} ${plurale(p.volte, 'volta', 'volte')}` : '', p.scheda ? 'con una scheda' : ''].filter(Boolean).join(' · '))).join('');
  const argomenti = elenco(m.argomenti).map((a) => voce('argomento', a.chiave, a.testo, finito(a.volte) ? `${a.volte} ${plurale(a.volte, 'volta', 'volte')}` : '')).join('');
  const tutto = u.memoriaConferma === true
    ? '<p class="nota-riga" data-k="conferma-tutto">Sicuro? Cancello tutto quello che ho imparato su persone e argomenti. Non si torna indietro.</p>' +
      `<div class="azioni" data-k="azioni-tutto">${bottone({ azione: 'memoria-tutto', etichetta: 'Sì, dimentica tutto', classe: 'bottone-pieno', fermo })}${bottone({ azione: 'memoria-annulla', etichetta: 'Annulla', classe: 'bottone-quieto' })}</div>`
    : `<div class="azioni" data-k="azioni-tutto">${bottone({ azione: 'memoria-chiedi', etichetta: 'Dimentica tutto', icona: 'chiudi', fermo })}</div>`;
  return intro +
    (conti ? `<p class="discreto" data-k="conti-memoria">L'ho imparato da ${esc(conti)}: solo chi, quando e su cosa, mai il testo dei messaggi.</p>` : '') +
    errore(u, 'memoria') +
    sezione(`Le persone (${m.personeTotali ?? elenco(m.persone).length})`, persone ? `<ul class="memoria-elenco">${persone}</ul>` : '<p class="discreto">Nessuna persona.</p>', 'm-persone') +
    sezione(`Di cosa ti occupi (${m.argomentiTotali ?? elenco(m.argomenti).length})`, argomenti ? `<ul class="memoria-elenco">${argomenti}</ul>` : '<p class="discreto">Nessun argomento che torni abbastanza.</p>', 'm-argomenti') +
    sezione('Dimentica tutto', '<p class="discreto">Cancella tutto quello che ho imparato. Le fonti restano collegate: alla prossima lettura ricomincio a imparare. Per non imparare più niente da una fonte, scollegala in «Collega».</p>' + tutto, 'm-tutto') +
    (finito(m.dimenticati) && m.dimenticati ? `<p class="discreto" data-k="dimenticati">Hai tolto ${m.dimenticati} ${plurale(m.dimenticati, 'voce', 'voci')}: non le reimparo, nemmeno con le letture di dopo.</p>` : '') +
    portati;
}

/** Il passo che viene dopo (o prima, con `verso` -1); `null` se non ce n'è. */
export function passoDopo(passo, dati, verso = 1) {
  const passi = passiDi(dati);
  const i = passi.indexOf(passo);
  if (i < 0) return passi[0];
  return passi[i + verso] ?? null;
}

/** Il primo passo del benvenuto (per «Rivedi il benvenuto» e per la riga in home). */
export function primoPasso(dati) {
  return passiDi(dati)[0] ?? 'fine';
}

/**
 * Da dove riapre il benvenuto che si apre da solo (la pagina ricaricata, la finestra riaperta): da «Fatto», se c'era
 * arrivato (con il cervello spento lo dice lui, con «Riaccendi»); con il cervello già partito il passo 1 non ha più
 * niente da chiedere, si riprende da «Mi configuro da solo» (con quello che c'era).
 */
export function passoDiRipresa(dati) {
  const passi = passiDi(dati);
  if (dati?.aspetto?.benvenuto?.passo === 'fine' && passi.includes('fine')) return 'fine';
  return cervelloPartito(dati) && passi.includes('claude') && passi.includes('configura') ? 'configura' : primoPasso(dati);
}

/**
 * La proposta di «Mi configuro da solo» è di questo benvenuto? Sì se la sua ricerca è partita dopo quella lanciata da
 * questo benvenuto (`aspetto.benvenuto.ricerca`): allora una ricarica la riprende (la lista o i tre numeri). Una
 * proposta di prima («Rivedi il benvenuto» giorni dopo, «Configurati da solo» della 0.5) no: si cerca di nuovo.
 */
export function ricercaDelBenvenuto(dati) {
  const cercato = millisecondi(configuraDi(dati)?.proposta?.cercato);
  const lanciata = millisecondi(dati?.aspetto?.benvenuto?.ricerca);
  return Number.isFinite(cercato) && Number.isFinite(lanciata) && cercato >= lanciata;
}

/**
 * Cosa salvare del benvenuto quando si apre su `passo` o ci arriva: il passo (una ricarica riprende da lì). `nuovo`:
 * riaperto da «Rivedi il benvenuto» o dalla riga in home, cioè un benvenuto nuovo: non è più rimandato («Più tardi»),
 * e la ricerca di prima non vale più. Null se non c'è niente da cambiare.
 */
export function cambiBenvenuto(dati, passo, { nuovo = false } = {}) {
  const b = dati?.aspetto?.benvenuto ?? {};
  const cambi = {};
  if (b.passo !== passo) cambi.passo = passo;
  if (nuovo && b.chiuso === true && b.fatto !== true) cambi.chiuso = false;
  if (nuovo && b.ricerca) cambi.ricerca = null;
  return Object.keys(cambi).length ? cambi : null;
}

function passiPuntini(passo, dati) {
  const passi = passiDi(dati);
  const i = passi.indexOf(passo);
  return `<p class="benvenuto-passi"><span class="solo-lettori">Passo ${i + 1} di ${passi.length}</span>` +
    passi.map((p, j) => `<span class="passo-punto${j < i ? ' passo-fatto' : j === i ? ' passo-ora' : ''}" aria-hidden="true"></span>`).join('') + '</p>';
}

/**
 * Il benvenuto, se è aperto (`ui.benvenuto.passo`): tre schermate. Si chiude con «Più tardi» (in home resta una riga
 * che riporta qui) e si riprende da Personalizza. Vuoto se è chiuso.
 */
export function benvenuto(dati, adesso, ui = null) {
  const u = uiPiena(ui);
  const passo = u.benvenuto?.passo;
  if (!passiDi(dati).includes(passo)) return '';
  let corpo;
  if (passo === 'claude') corpo = passoClaude(dati, u, adesso);
  else if (passo === 'configura') corpo = passoConfigura(dati, u, adesso);
  else corpo = passoFine(dati) + errore(u, 'aspetto');
  // nei passi 2 e 3, subito sotto il titolo: il cervello spento (o ancora fermo alle sue domande), in qualunque momento
  const avviso = passo === 'claude' ? '' : cervelloNelBenvenuto(dati, u);
  const fineTitolo = corpo.indexOf('</h2>');
  if (avviso && fineTitolo >= 0) corpo = corpo.slice(0, fineTitolo + 5) + avviso + corpo.slice(fineTitolo + 5);
  return '<div class="benvenuto-velo" data-k="velo"></div>' +
    `<div class="benvenuto" role="dialog" aria-modal="true" aria-labelledby="benvenuto-titolo" data-k="benvenuto">` +
    `<div class="benvenuto-dentro" data-k="passo-${passo}">${passiPuntini(passo, dati)}${corpo}</div></div>`;
}

/**
 * La riga in home dopo «Più tardi»: una sola, visibile, che riporta al passo 1. Finché il benvenuto non è fatto e il
 * cervello non è acceso.
 */
export function rigaRiprendiBenvenuto(dati, ui = null) {
  const b = dati?.aspetto?.benvenuto;
  if (!b || b.chiuso !== true || b.fatto === true || ui?.benvenuto) return '';
  if (!passiDi(dati).includes('claude') || dati?.cervello?.acceso === true) return '';
  return '<p class="riga-riprendi" data-k="riprendi-benvenuto">' +
    `<button type="button" class="bottone bottone-pieno" data-k="riprendi" data-azione="benvenuto-apri">${icona('scintilla')}<span>Collega Claude e accendi il cervello</span></button>` +
    '<span class="discreto">Poi mi configuro da solo.</span></p>';
}

/** La pagina della chat: la chat vera (una sola nella pagina) ci arriva da app.js, nel posto. */
export function vistaPaginaChat(dati) {
  return `<header class="testata"><h1>Chat con ${esc(nomeAssistente(dati))}</h1></header>` +
    '<div class="posto-chat posto-pagina" data-posto="chat" data-esterno="1" data-k="posto-chat"></div>';
}

// ───────────────────────────── la vista per nome ─────────────────────────────

/** L'HTML del contenuto centrale per una vista. «dettaglio» vuole il riquadro in `ui.dettaglio`. */
export function vista(nome, dati, adesso, ui = null) {
  switch (nome) {
    case 'scrivo': return vistaScrivo(dati, adesso, ui);
    case 'permessi': return vistaPermessi(dati, adesso, ui);
    case 'sumisura': return vistaSuMisura(dati, adesso, ui);
    case 'rispondere': return vistaRispondere(dati, adesso, ui);
    case 'task': return vistaTask(dati, adesso, ui);
    case 'persone': return vistaPersone(dati, adesso, ui);
    case 'rete': return vistaRete(dati, adesso);
    case 'fonti': return vistaFonti(dati, adesso, ui);
    case 'chat': return vistaPaginaChat(dati);
    case 'personalizza': return vistaPersonalizza(dati, adesso, ui);
    case 'collega': return vistaCollega(dati, adesso, ui);
    case 'memoria': return vistaMemoria(dati, adesso, ui);
    case 'configura': return vistaConfigura(dati, adesso, uiPiena(ui));
    case 'dettaglio': return vistaDettaglio(testo(ui?.dettaglio), dati, adesso, ui);
    default: return vistaOggi(dati, adesso, ui);
  }
}
