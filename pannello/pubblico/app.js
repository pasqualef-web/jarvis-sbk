// La pagina del pannello di Jarvis SBK: legge il token, chiede i dati, disegna, manda le azioni.
//
// L'HTML lo fanno le funzioni pure di viste.js (già protetto con esc). Qui lo si mette nel DOM
// «allineando» i nodi vecchi a quelli nuovi invece di buttarli: così lo scorrimento non salta, il
// fuoco resta dov'è e una casella in cui la persona sta scrivendo non viene mai toccata.

import * as V from './viste.js';
import * as A from './aspetto.js';
// Slack «con Claude»: i clic delle due strade stanno in un file suo
import { azioneConnettore } from './connettori-azioni.js';
import { azioneSbk } from './sbk.js';
import { azioneArrivi, collegaTrascinamento, sceltaArrivi } from './arrivi-azioni.js';
// «Configurati da solo» (configura.js): i clic stanno in un file suo
import { avanzamentoDi, azioneConfigura } from './configura.js';
// «Su misura»: i clic della sua pagina stanno in un file suo
import { azioneSuMisura } from './sumisura-azioni.js';
// «Inviati da me»: gli invii automatici che aspettano (con «Annulla») e quelli partiti; la pagina e i suoi clic
import { azioneInviati, inviiInAttesa, vistaInviati } from './inviati.js';
// la voce nella chat (il microfono accanto a «Invia»): tutto in un file suo
import { collegaVoce } from './voce.js';
// le immagini nella chat (graffetta, incolla, trascina, miniature): tutto in un file suo
import { collegaImmagini } from './immagini.js';
// la barra rapida del Mac: la sua voce in Personalizza, che parla con l'app (barra-impostazioni.js)
import { azioneBarra, collegaBarraRapida } from './barra-impostazioni.js';

const OGNI_VISIBILE = 3000;
const OGNI_NASCOSTA = 15000;
const OGNI_OROLOGIO = 30000;
// «Inviati da me»: il conto alla rovescia degli invii che aspettano si ridisegna ogni secondo
const OGNI_SECONDO = 1000;
const NOMI_VISTE = V.NOMI_VISTE;
// sotto questa larghezza del contenuto la home ha 2 colonne invece di 4
const LARGHEZZA_QUATTRO_COLONNE = 860;

const perId = (id) => document.getElementById(id);
const token = document.querySelector('meta[name="jarvis-token"]')?.getAttribute('content') || '';

const nodi = {
  guscio: perId('guscio'),
  barra: perId('barra'),
  contenuto: perId('contenuto'),
  riserva: perId('riserva'),
  chatSezione: perId('chat'),
  chat: perId('chat-messaggi'),
  chatTesto: perId('chat-testo'),
  chatEtichetta: perId('chat-etichetta'),
  chatInvia: perId('chat-invia'),
  chatErrore: perId('chat-errore'),
  chatAiuto: perId('chat-aiuto'),
  sopra: perId('sopra'),
  favicon: perId('favicon'),
  striscia: perId('striscia'),
};

const stato = {
  dati: null,          // l'ultima risposta di /api/tutto
  impronta: '',        // per capire se è cambiato qualcosa
  scarto: 0,           // orologio del server meno orologio della pagina
  vista: 'oggi',
  parametro: '',       // quello che segue la vista nell'indirizzo: #persone/<nome>, #task/<id>…
  // della pagina, oltre a quelli di viste.js: la home in modifica, il catalogo aperto, quante colonne ha la griglia,
  // il riquadro aperto per intero, il passo del benvenuto (null = chiuso)
  ui: { ...V.uiVuota(), aperti: new Set(), modifica: false, catalogo: false, colonne: 4, dettaglio: '', benvenuto: null,
    // «Come scrivo»: i testi scritti e non ancora salvati, la proposta che si sta correggendo, la conferma di «Cancella tutto»
    scrivo: { testi: {}, correggi: '', cancella: false },
    // «Cosa può fare»: il percorso della cartella che si sta scrivendo e non è ancora aggiunta; il riquadro del passo
    // esplicito dell'accesso completo al disco, aperto o chiuso. «Come mando i messaggi»: il riquadro del passo per
    // Automatico e quello del canale aperto (uno alla volta), il dominio, l'attesa e il tetto scritti e non ancora salvati;
    // «Dove posso mandare da solo» (Slack): il riquadro del passo per aggiungere una conversazione, il link e il nome scritti
    permessi: { cartella: '', passoDisco: false, chiusa: '', riapri: null, passoAutomatico: false, passoCanale: null, dominio: '', attesa: null, tetto: null,
      passoConversazione: false, conversazioneLink: '', conversazioneNome: '' },
    // il comando del tunnel del database che si sta scrivendo e non è ancora salvato (null = quello salvato)
    tunnel: { testo: null },
    // «Su misura»: i testi corretti e non ancora salvati, la proposta che si sta correggendo, la domanda di «Togli tutto»
    sumisura: { testi: {}, correggi: '', togliTutto: false } },
  html: { barra: null, contenuto: null, chat: null, sopra: null },
  benvenutoGuardato: false, // il benvenuto si apre da solo una volta sola per pagina
  ultimaScelta: 0,          // quando è finita l'ultima scelta di aspetto salvata dalla pagina
  aspetto: '',              // l'impronta dell'aspetto applicato alla pagina (colori, nome, icona)
  bersaglio: null,     // id dell'elemento da portare in vista al prossimo disegno
  bersaglioFino: 0,    // fino a quando cercarlo, se non c'è ancora
  chatInFondo: true,   // al prossimo disegno la chat va in fondo comunque
  richiestaScheda: 0,
  frase: null,         // { vista, chiave } della frase in cima a Oggi all'ultimo disegno
  fraseDaMostrare: false, // la frase è cambiata mentre la pagina era nascosta: si fa vedere al ritorno
  spento: false,       // dopo «Spegni» (solo l'assistente installato): niente più richieste, la pagina dice come riaccenderlo
};

const adesso = () => Date.now() + stato.scarto;

// ───────────────────────────── rete ─────────────────────────────

class ErrorePannello extends Error {
  // `delServer` è vero quando la frase l'ha scritta il server (il campo `errore` della sua risposta).
  constructor(frase, codice = 0, delServer = false) {
    super(frase);
    this.codice = codice;
    this.delServer = delServer;
  }
}

async function api(percorso, corpo, attesa = 15000) {
  const opzioni = {
    method: 'GET',
    headers: { 'X-Jarvis-Token': token, Accept: 'application/json' },
    cache: 'no-store',
    credentials: 'same-origin',
    signal: AbortSignal.timeout(attesa),
  };
  if (corpo !== undefined) {
    opzioni.method = 'POST';
    opzioni.headers['Content-Type'] = 'application/json';
    opzioni.body = JSON.stringify(corpo);
  }
  let risposta;
  try {
    risposta = await fetch(percorso, opzioni);
  } catch {
    throw new ErrorePannello('Il pannello non risponde.');
  }
  let json = null;
  try {
    json = await risposta.json();
  } catch {
    json = null;
  }
  if (!risposta.ok) {
    const delServer = Boolean(json) && typeof json.errore === 'string' && json.errore !== '';
    const frase = delServer ? json.errore : `Non ha funzionato (errore ${risposta.status}).`;
    throw new ErrorePannello(frase, risposta.status, delServer);
  }
  return json;
}

// ───────────────────────────── aggiornamento ─────────────────────────────

let orologio = null;
// il riquadro della home che si sta spostando o ridimensionando con il puntatore (vedi «spostare e ridimensionare»)
let gesto = null;
let inVolo = null;
let inCoda = null;

function programma() {
  clearTimeout(orologio);
  if (stato.spento) return;
  orologio = setTimeout(aggiorna, document.hidden ? OGNI_NASCOSTA : OGNI_VISIBILE);
}

async function unGiro() {
  try {
    const partito = Date.now();
    const dati = await api('/api/tutto', undefined, 10000);
    // un aggiornamento partito prima di una tua scelta di aspetto (la home, un colore) non la riporta indietro
    if (dati && (partito <= stato.ultimaScelta || scelteInCoda > 0) && stato.dati?.aspetto) dati.aspetto = stato.dati.aspetto;
    accogli(dati);
    segnala(null);
  } catch (e) {
    segnala(e);
  }
}

// Chiede i dati. Chi aspetta la promessa riceve sempre dati chiesti DOPO la sua chiamata: se una
// richiesta è già in viaggio se ne mette in coda un'altra (una sola, per tutti).
function aggiorna() {
  clearTimeout(orologio);
  // spento: il pannello non risponde più, e la pagina non lo deve dire come un guasto
  if (stato.spento) return Promise.resolve();
  if (!inVolo) {
    inVolo = unGiro().finally(() => {
      inVolo = null;
      if (!inCoda) programma();
    });
    return inVolo;
  }
  if (!inCoda) {
    inCoda = inVolo.then(() => {
      inCoda = null;
      return aggiorna();
    });
  }
  return inCoda;
}

function segnala(errore) {
  // spento con «Spegni», il pannello che non risponde non è un guasto: lo dice già la pagina
  if (!errore || stato.spento) {
    nodi.striscia.hidden = true;
    return;
  }
  nodi.striscia.textContent = errore.codice === 401 || errore.codice === 403
    ? 'Questa pagina non è più valida: ricaricala.'
    : 'Il pannello non risponde, riprovo…';
  nodi.striscia.hidden = false;
}

function accogli(dati) {
  if (!dati || typeof dati !== 'object') return;
  const ms = Date.parse(dati.adesso);
  stato.scarto = Number.isFinite(ms) ? ms - Date.now() : 0;
  const impronta = V.impronta(dati);
  if (stato.dati && impronta === stato.impronta) return;
  stato.dati = dati;
  stato.impronta = impronta;
  // dopo «Accendi il cervello»: i dati nuovi sono arrivati (vedi tieniAccendo)
  if (dati.cervello?.acceso === true || dati.cervello?.problema) lasciaAccendo();
  riordinaUi();
  applicaAspetto(dati);
  // La modalità sul <body> (per la riga colorata in cima) e la riga d'aiuto della chat, che cambia senza SBK.
  document.body.dataset.modo = V.modoDi(dati);
  const aiuto = V.aiutoChat(dati);
  if (nodi.chatAiuto && nodi.chatAiuto.textContent !== aiuto) nodi.chatAiuto.textContent = aiuto;
  // il benvenuto si apre da solo al primo avvio, finché non è fatto o non l'hai rimandato
  if (!stato.benvenutoGuardato && dati.aspetto && typeof dati.aspetto === 'object') {
    stato.benvenutoGuardato = true;
    // ricaricando a metà (o riaprendo la finestra) con il cervello già partito si riprende da «Mi configuro da solo»
    if (dati.aspetto.benvenuto?.fatto !== true && dati.aspetto.benvenuto?.chiuso !== true) apriBenvenuto(V.passoDiRipresa(dati));
  }
  seguiBenvenuto();
  disegna();
}

// ───────────────────────────── l'aspetto scelto ─────────────────────────────

// L'icona come immagine per la scheda del browser e per il collegamento sul Desktop: la forma nel colore d'accento,
// oppure l'immagine propria.
function svgIcona(forma, colore) {
  const disegno = (A.FORME.find((f) => f.id === forma) ?? A.FORME[0]).disegno;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" width="256" height="256" color="${colore}">${disegno}</svg>`;
}

function datiIcona(aspetto) {
  if (aspetto?.icona?.immagine) return aspetto.icona.immagine;
  return 'data:image/svg+xml,' + encodeURIComponent(svgIcona(aspetto?.icona?.forma, aspetto?.colori?.accento ?? V.ACCENTO_BASE));
}

/** Tema, colori, nome nel titolo e nella chat, icona della scheda: quello che sta fuori dalle viste. */
function applicaAspetto(dati) {
  const a = dati.aspetto && typeof dati.aspetto === 'object' ? dati.aspetto : null;
  const colori = a?.colori ?? { accento: V.coloreSicuro(dati.accento), suAccento: V.testoSu(dati.accento), tema: 'scuro' };
  const nome = V.nomeAssistente(dati);
  const impronta = JSON.stringify([colori, nome, a?.icona ?? null]);
  if (impronta === stato.aspetto) return;
  stato.aspetto = impronta;
  document.documentElement.dataset.tema = colori.tema === 'chiaro' ? 'chiaro' : 'scuro';
  document.documentElement.style.setProperty('--accento', V.coloreSicuro(colori.accento));
  document.documentElement.style.setProperty('--su-accento', V.coloreSicuro(colori.suAccento, '#06130b'));
  document.title = nome;
  nodi.chatSezione.setAttribute('aria-label', `Chat con ${nome}`);
  nodi.chatEtichetta.textContent = `Scrivi a ${nome}`;
  nodi.chatTesto.placeholder = `Scrivi a ${nome}…`;
  if (nodi.favicon) nodi.favicon.href = datiIcona(a);
}

/**
 * Disegna l'icona scelta in un PNG quadrato (per il collegamento sul Desktop): la forma o l'immagine su una tela.
 * @returns {Promise<string>} il PNG come indirizzo data:
 */
function iconaPng(aspetto, lato = 128) {
  return new Promise((resolve, reject) => {
    const immagine = new Image();
    immagine.onload = () => {
      const tela = document.createElement('canvas');
      tela.width = lato;
      tela.height = lato;
      tela.getContext('2d').drawImage(immagine, 0, 0, lato, lato);
      resolve(tela.toDataURL('image/png'));
    };
    immagine.onerror = () => reject(new Error('icona non disegnata'));
    immagine.src = datiIcona(aspetto);
  });
}

// Le scelte si salvano una alla volta, nell'ordine in cui le fai: due scelte fatte in fretta (aggiungi un riquadro,
// poi cambiagli misura) non possono arrivare al server al contrario e lasciare salvata quella vecchia.
let codaAspetto = Promise.resolve();
let scelteInCoda = 0;

/**
 * Salva delle scelte di aspetto e mette nella pagina quelle che il server ha tenuto. Se c'è un collegamento sul
 * Desktop e la scelta cambia l'icona, gli manda anche l'icona disegnata.
 */
function salvaAspetto(cambi, opzioni = {}) {
  delete stato.ui.errori.aspetto;
  stato.ultimaScelta = Date.now();
  scelteInCoda += 1;
  const fatto = codaAspetto.then(() => mandaAspetto(cambi, opzioni)).finally(() => { scelteInCoda -= 1; });
  codaAspetto = fatto.catch(() => false);
  return fatto;
}

async function mandaAspetto(cambi, { cambiaIcona = false } = {}) {
  try {
    const risposta = await api('/api/aspetto', cambi);
    // gli aggiornamenti partiti fino a qui possono avere ancora le scelte di prima
    stato.ultimaScelta = Date.now();
    // se dopo questa ci sono altre scelte in fila, la pagina tiene quella che vedi già (la più nuova)
    if (risposta?.aspetto && stato.dati && scelteInCoda === 1) {
      stato.dati = { ...stato.dati, aspetto: risposta.aspetto, nome: risposta.aspetto.assistente };
      applicaAspetto(stato.dati);
      if (cambiaIcona && risposta.aspetto.desktop) {
        try {
          await api('/api/aspetto', { ico: await iconaPng(risposta.aspetto) });
        } catch {
          // il collegamento sul Desktop resta con l'icona di prima: nella pagina la scelta c'è
        }
      }
    }
    disegna();
    aggiorna();
    return true;
  } catch (e) {
    stato.ui.errori.aspetto = e?.message || 'La scelta non si è salvata.';
    disegna();
    return false;
  }
}

/**
 * Un'immagine scelta dalla persona, rimpicciolita a 128×128 (ritagliata al centro) prima di mandarla: resta su questo
 * computer, ed è piccola apposta. Prova il WebP, poi il JPEG; se è ancora troppo grande, lo dice.
 */
function immaginePiccola(file) {
  return new Promise((resolve, reject) => {
    if (!file || !/^image\/(png|jpeg|webp)$/.test(file.type)) {
      reject(new Error('Scegli un\'immagine PNG, JPEG o WebP.'));
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      reject(new Error('L\'immagine è troppo grande: sceglila sotto i 15 MB.'));
      return;
    }
    const lettore = new FileReader();
    lettore.onerror = () => reject(new Error('Non riesco a leggere l\'immagine.'));
    lettore.onload = () => {
      const immagine = new Image();
      immagine.onerror = () => reject(new Error('Questa immagine non si apre.'));
      immagine.onload = () => {
        const lato = Math.min(immagine.naturalWidth, immagine.naturalHeight);
        const tela = document.createElement('canvas');
        tela.width = 128;
        tela.height = 128;
        tela.getContext('2d').drawImage(immagine, (immagine.naturalWidth - lato) / 2, (immagine.naturalHeight - lato) / 2, lato, lato, 0, 0, 128, 128);
        for (const [tipo, qualita] of [['image/webp', 0.86], ['image/webp', 0.7], ['image/jpeg', 0.8]]) {
          const fatto = tela.toDataURL(tipo, qualita);
          if (A.immagineBuona(fatto)) {
            resolve(fatto);
            return;
          }
        }
        reject(new Error('Anche rimpicciolita l\'immagine pesa troppo: provane un\'altra.'));
      };
      immagine.src = String(lettore.result);
    };
    lettore.readAsDataURL(file);
  });
}

function bozza(id) {
  return (stato.dati?.bozze || []).find((b) => b && b.id === id) || null;
}

// Toglie dallo stato locale quello che non serve più: testi di bozze chiuse o tornate uguali al server.
// Una bozza che il server segna «superata» mentre la persona ci scrive tiene il suo testo: la scheda
// resta aperta (vedi vistaRispondere) finché non è lei a lasciarla con «Lascia perdere».
function riordinaUi() {
  for (const id of Object.keys(stato.ui.testi)) {
    const b = bozza(id);
    const aperta = Boolean(b) && (b.stato === 'pronta' || b.stato === 'superata');
    if (!aperta || V.aCapo(b.testo) === stato.ui.testi[id]) delete stato.ui.testi[id];
  }
}

// ───────────────────────────── disegno ─────────────────────────────

// Attributi che il ridisegno non tocca: lo stato aperto di un <details>, il valore scritto in un
// <input>, e gli stili messi dal codice.
function daLasciare(nodo, nome) {
  return nome === 'style' || (nodo.nodeName === 'DETAILS' && nome === 'open') || (nodo.nodeName === 'INPUT' && nome === 'value');
}

function allineaAttributi(vecchio, nuovo) {
  for (const a of Array.from(vecchio.attributes)) {
    if (!nuovo.hasAttribute(a.name) && !daLasciare(vecchio, a.name)) vecchio.removeAttribute(a.name);
  }
  for (const a of Array.from(nuovo.attributes)) {
    if (daLasciare(vecchio, a.name)) continue;
    if (vecchio.getAttribute(a.name) !== a.value) vecchio.setAttribute(a.name, a.value);
  }
}

// Una casella si aggiorna solo se la persona non ci sta scrivendo e non è «libera» (data-libero).
function allineaValore(vecchio, nuovo) {
  if (vecchio.hasAttribute('data-libero') || vecchio === document.activeElement) return;
  const atteso = vecchio.nodeName === 'TEXTAREA' ? nuovo.textContent : nuovo.getAttribute('value') ?? '';
  if (vecchio.value !== atteso) vecchio.value = atteso;
}

function chiave(nodo) {
  return nodo.nodeType === 1 ? nodo.getAttribute('data-k') : null;
}

function allineaNodo(vecchio, nuovo) {
  if (vecchio.nodeType !== 1) {
    if (vecchio.nodeValue !== nuovo.nodeValue) vecchio.nodeValue = nuovo.nodeValue;
    return;
  }
  allineaAttributi(vecchio, nuovo);
  if (vecchio.nodeName === 'TEXTAREA') {
    allineaValore(vecchio, nuovo);
    return;
  }
  if (vecchio.nodeName === 'INPUT') allineaValore(vecchio, nuovo);
  // un posto che riempie app.js da sé (la chat): quello che c'è dentro non lo tocca il ridisegno
  if (vecchio.hasAttribute('data-esterno')) return;
  allineaFigli(vecchio, nuovo);
}

// Sposta un figlio prima di un altro. Dove c'è, moveBefore lo fa senza togliere fuoco e stato al nodo.
function sposta(genitore, nodo, prima) {
  if (typeof genitore.moveBefore === 'function') {
    try {
      genitore.moveBefore(nodo, prima);
      return;
    } catch {
      // si ripiega sul modo di sempre
    }
  }
  genitore.insertBefore(nodo, prima);
}

// Porta i figli di `vecchio` a essere come quelli di `nuovo`. I nodi con data-k si ritrovano per
// chiave (anche se cambiano posto), gli altri per posizione e tipo; il resto si crea o si toglie.
function allineaFigli(vecchio, nuovo) {
  const attesi = Array.from(nuovo.childNodes);
  const chiaviAttese = new Set();
  for (const atteso of attesi) {
    const k = chiave(atteso);
    if (k !== null) chiaviAttese.add(k);
  }
  const perChiave = new Map();
  for (const figlio of Array.from(vecchio.childNodes)) {
    const k = chiave(figlio);
    if (k === null) continue;
    // Un nodo con chiave che non serve più si toglie subito: così gli altri non devono spostarsi.
    if (!chiaviAttese.has(k) || perChiave.has(k)) vecchio.removeChild(figlio);
    else perChiave.set(k, figlio);
  }
  let cursore = vecchio.firstChild;
  for (const atteso of attesi) {
    const k = chiave(atteso);
    let trovato = null;
    if (k !== null) {
      const candidato = perChiave.get(k);
      if (candidato && candidato.nodeName === atteso.nodeName) {
        trovato = candidato;
        perChiave.delete(k);
      }
    } else if (cursore && cursore.nodeType === atteso.nodeType && cursore.nodeName === atteso.nodeName && chiave(cursore) === null) {
      trovato = cursore;
    }
    if (!trovato) {
      vecchio.insertBefore(atteso, cursore);
      continue;
    }
    if (trovato === cursore) cursore = cursore.nextSibling;
    else sposta(vecchio, trovato, cursore);
    allineaNodo(trovato, atteso);
  }
  while (cursore) {
    const prossimo = cursore.nextSibling;
    vecchio.removeChild(cursore);
    cursore = prossimo;
  }
}

// Mette nel contenitore l'HTML di viste.js (stringhe già protette), senza perdere fuoco e cursore.
function sostituisci(contenitore, html) {
  const modello = document.createElement('template');
  modello.innerHTML = html;
  const attivo = document.activeElement;
  let cursoreTesto = null;
  if (attivo && contenitore.contains(attivo)) {
    try {
      if (typeof attivo.selectionStart === 'number') cursoreTesto = [attivo.selectionStart, attivo.selectionEnd];
    } catch {
      cursoreTesto = null;
    }
  }
  allineaFigli(contenitore, modello.content);
  if (attivo && attivo !== document.activeElement && attivo.isConnected && contenitore.contains(attivo)) {
    attivo.focus({ preventScroll: true });
    if (cursoreTesto) {
      try {
        attivo.setSelectionRange(cursoreTesto[0], cursoreTesto[1]);
      } catch {
        // questa casella non ha un cursore da rimettere
      }
    }
  }
}

function applica(nome, contenitore, html) {
  if (stato.html[nome] === html) return false;
  sostituisci(contenitore, html);
  stato.html[nome] = html;
  return true;
}

// Il contenuto centrale: «Inviati da me» la disegna inviati.js, tutte le altre viste.js.
function vistaDi(nome, ora) {
  return nome === 'inviati' ? vistaInviati(stato.dati, ora, stato.ui) : V.vista(nome, stato.dati, ora, stato.ui);
}

function disegna() {
  if (!stato.dati) return;
  const ora = adesso();
  const vistaCentro = stato.vista;
  applica('barra', nodi.barra, V.barra(stato.dati, ora, vistaCentro, stato.ui));
  // mentre si sposta un riquadro il contenuto non si ridisegna: lo si ridisegna appena lo si lascia
  if (!gesto && applica('contenuto', nodi.contenuto, vistaDi(vistaCentro, ora))) guardaFrase(vistaCentro);
  mettiChat();
  applica('sopra', nodi.sopra, stato.spento ? V.spento(stato.dati) : V.benvenuto(stato.dati, ora, stato.ui));
  // con il benvenuto aperto (tranne il passo della home, che si fa nella home vera) il resto della pagina è fermo;
  // spento, anche: non c'è più niente da fare
  const modale = stato.spento || (Boolean(stato.ui.benvenuto) && stato.ui.benvenuto.passo !== 'home');
  if (nodi.guscio.inert !== modale) nodi.guscio.inert = modale;
  if (stato.ui.benvenuto?.fuoco) {
    stato.ui.benvenuto.fuoco = false;
    // nei passi dei nomi si scrive subito; negli altri il fuoco va sul titolo del passo
    (perId('benv-assistente') ?? perId('benv-persona') ?? perId('benvenuto-titolo'))?.focus({ preventScroll: true });
  }
  if (stato.ui.catalogo === 'fuoco') {
    stato.ui.catalogo = true;
    perId('catalogo-titolo')?.focus({ preventScroll: true });
  }

  const htmlChat = V.vistaChat(stato.dati, ora);
  if (htmlChat !== stato.html.chat) {
    const scatola = nodi.chat;
    const eraInFondo = stato.chatInFondo || scatola.scrollHeight - scatola.scrollTop - scatola.clientHeight < 48;
    applica('chat', scatola, htmlChat);
    if (eraInFondo) scatola.scrollTop = scatola.scrollHeight;
    stato.chatInFondo = false;
  }
  cercaBersaglio();
  aggiornaProve();
}

// ───────────────────────────── la frase che cambia ─────────────────────────────

// La frase in cima a Oggi dice cosa tocca alla persona. Quando cambia perché è cambiata la situazione (una
// risposta data, una bozza nuova dopo il giro, la riunione che si avvicina), non per i minuti che passano, il
// testo nuovo entra in un attimo e dal segno di Jarvis parte un'onda: si vede che qualcosa è successo. Al primo
// disegno, e tornando su Oggi da un'altra vista, non si muove niente; se è cambiata mentre la pagina era nascosta,
// si vede al ritorno. Con «riduci animazioni» resta solo una dissolvenza, senza onda.
const MENO_MOVIMENTO = window.matchMedia('(prefers-reduced-motion: reduce)');
const USCITA = 'cubic-bezier(0.23, 1, 0.32, 1)';

function guardaFrase(vista) {
  const sezione = nodi.contenuto.querySelector('.adesso');
  const chiave = sezione ? sezione.getAttribute('data-chiave') : null;
  const prima = stato.frase;
  stato.frase = { vista, chiave };
  if (vista !== prima?.vista) stato.fraseDaMostrare = false;
  if (!sezione || !prima || prima.vista !== vista || prima.chiave === null || prima.chiave === chiave) return;
  if (document.hidden) stato.fraseDaMostrare = true;
  else muoviFrase(sezione);
}

function muoviFrase(sezione) {
  stato.fraseDaMostrare = false;
  const testo = sezione.querySelector('.adesso-testo');
  if (!testo || typeof testo.animate !== 'function') return;
  if (MENO_MOVIMENTO.matches) {
    testo.animate([{ opacity: 0.35 }, { opacity: 1 }], { duration: 220, easing: 'ease' });
    return;
  }
  testo.animate([{ opacity: 0, filter: 'blur(3px)', transform: 'translateY(4px)' }, { opacity: 1, filter: 'blur(0)', transform: 'none' }],
    { duration: 280, easing: USCITA });
  try {
    sezione.querySelector('.adesso-segno')?.animate([{ opacity: 0.8, transform: 'scale(1)' }, { opacity: 0, transform: 'scale(1.8)' }],
      { duration: 650, easing: USCITA, pseudoElement: '::before' });
  } catch {
    // un browser che non anima i pseudo-elementi: resta il testo che entra
  }
}

// ───────────────────────────── la chat, una sola ─────────────────────────────

// La chat (messaggi e casella) è una sola in tutta la pagina: sta nel riquadro della home o nella sua pagina, dove le
// viste le lasciano un posto (`data-posto="chat"`). Spostarla non la ridisegna: quello che stai scrivendo resta.
function mettiChat() {
  const posto = nodi.contenuto.querySelector('[data-posto="chat"]');
  const dove = posto ?? nodi.riserva;
  if (nodi.chatSezione.parentElement === dove) return;
  const aveva = document.activeElement === nodi.chatTesto;
  if (typeof dove.moveBefore === 'function') {
    try {
      dove.moveBefore(nodi.chatSezione, null);
    } catch {
      dove.appendChild(nodi.chatSezione);
    }
  } else {
    dove.appendChild(nodi.chatSezione);
  }
  if (aveva && posto) nodi.chatTesto.focus({ preventScroll: true });
  nodi.chat.scrollTop = nodi.chat.scrollHeight;
}

// ───────────────────────────── la home a riquadri ─────────────────────────────

function homeAttuale() {
  return V.homeDi(stato.dati).map((q) => ({ ...q }));
}

// Ogni cambio della home si vede subito e si salva: se il salvataggio non va, la pagina torna a quello che dice il server.
function cambiaHome(nuova) {
  if (!stato.dati) return;
  stato.dati = { ...stato.dati, aspetto: { ...(stato.dati.aspetto ?? {}), home: { composta: true, riquadri: nuova } } };
  disegna();
  salvaAspetto({ home: { riquadri: nuova } });
}

function rimettiFuoco(selettore) {
  requestAnimationFrame(() => nodi.contenuto.querySelector(selettore)?.focus({ preventScroll: false }));
}

function azioneHome(azione, bersaglio) {
  const tipo = bersaglio.dataset.id || '';
  const home = homeAttuale();
  const i = home.findIndex((q) => q.tipo === tipo);
  switch (azione) {
    case 'home-modifica':
      stato.ui.modifica = true;
      if (stato.vista !== 'oggi') window.location.hash = '#oggi';
      disegna();
      rimettiFuoco('[data-azione="home-fatto"]');
      return;
    case 'home-fatto':
      stato.ui.modifica = false;
      stato.ui.catalogo = false;
      disegna();
      rimettiFuoco('[data-azione="home-modifica"]');
      return;
    case 'home-aggiungi':
      // il «+» di una casella: il riquadro scelto andrà proprio lì
      stato.ui.dove = { riga: Number(bersaglio.dataset.riga) || 1, colonna: Number(bersaglio.dataset.colonna) || 1 };
      stato.ui.catalogo = 'fuoco';
      disegna();
      return;
    case 'home-catalogo-chiudi':
      stato.ui.catalogo = false;
      disegna();
      rimettiFuoco('.zona');
      return;
    case 'home-scegli': {
      if (home.some((q) => q.tipo === tipo) || !A.riquadroConosciuto(tipo)) return;
      const nuovo = postoPerNuovo(home, tipo, stato.ui.dove);
      stato.ui.catalogo = false;
      stato.ui.dove = null;
      stato.ui.modifica = true;
      if (!nuovo) {
        stato.ui.errori.aspetto = 'Nella home non c\'è più posto: togli un riquadro o rimpiccioliscine uno.';
        disegna();
        return;
      }
      cambiaHome([...home, nuovo]);
      rimettiFuoco(`[data-k="q-${tipo}"]`);
      return;
    }
    case 'home-togli':
      if (i < 0) return;
      home.splice(i, 1);
      cambiaHome(home);
      rimettiFuoco(home.length ? '.riquadro-comandi .comando' : '.zona');
      return;
    case 'home-proposta':
      stato.ui.modifica = true;
      cambiaHome(A.PROPOSTA.map((q) => ({ ...q })));
      return;
    default:
  }
}

// Dove va un riquadro nuovo scelto dal catalogo: nella casella del «+» premuto, con la misura con cui entra; se lì non
// ci sta, con la sua misura più piccola; se nemmeno, nel primo posto libero da lì in avanti (poi dall'inizio).
function postoPerNuovo(home, tipo, dove) {
  const da = dove && dove.riga >= 1 && dove.colonna >= 1 ? dove : { riga: 1, colonna: 1 };
  const minimo = A.minimoDi(tipo);
  const iniziale = A.misuraIniziale(tipo);
  const misura = { larghezza: Math.max(iniziale.larghezza, minimo.larghezza), altezza: Math.max(iniziale.altezza, minimo.altezza) };
  for (const m of [misura, minimo]) {
    const qui = { tipo, colonna: da.colonna, riga: da.riga, ...m };
    if (A.staBene(qui, home)) return qui;
  }
  return A.primoPosto(home, { tipo, ...minimo }, { da }) ?? A.primoPosto(home, { tipo, ...minimo });
}

function annuncia(frase) {
  const zona = perId('annuncio');
  if (zona) zona.textContent = frase;
}

// ───────────── spostare e ridimensionare i riquadri, con il puntatore ─────────────
//
// In modifica (con quattro colonne) un riquadro si prende in qualunque punto e si porta in qualunque casella; le
// maniglie sul bordo destro, in basso e nell'angolo cambiano la misura, a caselle intere. Sono eventi del puntatore
// (mouse, penna, dito), non il trascinamento del browser: funzionano allo stesso modo nel browser e nella finestra
// dell'assistente installato. Un'ombra mostra dove cadrà; rossa se lì c'è già un altro riquadro (allora non si muove
// niente). Mentre si trascina la pagina non si ridisegna. Esc annulla.

const SOGLIA_PX = 4;

function misureGriglia(griglia) {
  const stile = getComputedStyle(griglia);
  const scatola = griglia.getBoundingClientRect();
  const spazioX = parseFloat(stile.columnGap) || 0;
  const spazioY = parseFloat(stile.rowGap) || 0;
  const colonne = Number(griglia.dataset.colonne) || A.COLONNE;
  const larga = (scatola.width - spazioX * (colonne - 1)) / colonne;
  const alta = parseFloat(stile.gridAutoRows) || 196;
  return { scatola, spazioX, spazioY, colonne, larga, alta };
}

/** La casella sotto un punto dello schermo (colonna e riga da 1), anche fuori dalla griglia (allora al bordo). */
function casellaSotto(m, x, y) {
  const colonna = Math.floor((x - m.scatola.left + m.spazioX / 2) / (m.larga + m.spazioX)) + 1;
  const riga = Math.floor((y - m.scatola.top + m.spazioY / 2) / (m.alta + m.spazioY)) + 1;
  return { colonna: Math.min(Math.max(colonna, 1), m.colonne), riga: Math.min(Math.max(riga, 1), A.RIGHE_MASSIME) };
}

function inizioGesto(evento) {
  if (evento.button !== 0 || gesto) return;
  const nodo = evento.target instanceof Element ? evento.target.closest('[data-sposta]') : null;
  if (!nodo || evento.target.closest('button, a, input, textarea, select')) return;
  const griglia = nodo.closest('.home');
  const q = homeAttuale().find((x) => x.tipo === nodo.dataset.sposta);
  if (!griglia || !q) return;
  const maniglia = evento.target.closest('[data-misura-verso]');
  const m = misureGriglia(griglia);
  const sotto = casellaSotto(m, evento.clientX, evento.clientY);
  gesto = {
    tipo: q.tipo,
    modo: maniglia ? 'misura' : 'sposta',
    verso: maniglia?.dataset.misuraVerso ?? '',
    nodo,
    griglia,
    m,
    id: evento.pointerId,
    x: evento.clientX,
    y: evento.clientY,
    origine: { colonna: q.colonna, riga: q.riga, larghezza: q.larghezza, altezza: q.altezza },
    presa: { colonna: sotto.colonna - q.colonna, riga: sotto.riga - q.riga },
    proposta: null,
    partito: false,
    ombra: null,
  };
  try {
    nodo.setPointerCapture(evento.pointerId);
  } catch {
    // il puntatore non si cattura (raro): il gesto va lo stesso finché resta sopra la pagina
  }
  evento.preventDefault();
}

function propostaDi(g, x, y) {
  const sotto = casellaSotto(g.m, x, y);
  const o = g.origine;
  const minimo = A.minimoDi(g.tipo);
  if (g.modo === 'sposta') {
    const larghezza = Math.min(o.larghezza, g.m.colonne);
    return {
      tipo: g.tipo,
      colonna: Math.min(Math.max(sotto.colonna - g.presa.colonna, 1), g.m.colonne - larghezza + 1),
      riga: Math.min(Math.max(sotto.riga - g.presa.riga, 1), A.RIGHE_MASSIME - o.altezza + 1),
      larghezza,
      altezza: o.altezza,
    };
  }
  const larghezza = g.verso === 'basso' ? o.larghezza : Math.min(Math.max(sotto.colonna - o.colonna + 1, minimo.larghezza), g.m.colonne - o.colonna + 1);
  const altezza = g.verso === 'destra' ? o.altezza : Math.min(Math.max(sotto.riga - o.riga + 1, minimo.altezza), A.ALTEZZA_MASSIMA);
  return { tipo: g.tipo, colonna: o.colonna, riga: o.riga, larghezza, altezza };
}

function muoviGesto(evento) {
  const g = gesto;
  if (!g || evento.pointerId !== g.id) return;
  if (!g.partito) {
    if (Math.abs(evento.clientX - g.x) < SOGLIA_PX && Math.abs(evento.clientY - g.y) < SOGLIA_PX) return;
    g.partito = true;
    g.nodo.classList.add('in-mano');
    g.ombra = document.createElement('div');
    g.ombra.setAttribute('aria-hidden', 'true');
    g.ombra.dataset.k = 'ombra';
    g.griglia.appendChild(g.ombra);
  }
  // scorre la pagina quando si arriva al bordo, per portare un riquadro più in basso
  const vista = nodi.contenuto.getBoundingClientRect();
  if (evento.clientY > vista.bottom - 40) nodi.contenuto.scrollTop += 16;
  else if (evento.clientY < vista.top + 40) nodi.contenuto.scrollTop -= 16;
  g.m = misureGriglia(g.griglia);
  // il riquadro segue il puntatore; l'ombra sta sulle caselle dove cadrà
  if (g.modo === 'sposta') {
    g.nodo.style.setProperty('--sposta-x', `${evento.clientX - g.x}px`);
    g.nodo.style.setProperty('--sposta-y', `${evento.clientY - g.y}px`);
  }
  const p = propostaDi(g, evento.clientX, evento.clientY);
  const altri = homeAttuale();
  const va = A.staBene(p, altri);
  g.proposta = va ? p : null;
  g.ombra.className = `ombra r-${p.riga} c-${p.colonna} l-${p.larghezza} a-${p.altezza}${va ? '' : ' ombra-no'}`;
  g.ombra.dataset.colonna = String(p.colonna);
  g.ombra.dataset.riga = String(p.riga);
  g.ombra.dataset.larghezza = String(p.larghezza);
  g.ombra.dataset.altezza = String(p.altezza);
}

function chiudiGesto(conferma) {
  const g = gesto;
  if (!g) return;
  gesto = null;
  g.nodo.classList.remove('in-mano');
  g.nodo.style.setProperty('--sposta-x', '0px');
  g.nodo.style.setProperty('--sposta-y', '0px');
  g.ombra?.remove();
  try {
    g.nodo.releasePointerCapture(g.id);
  } catch {
    // già lasciato
  }
  const p = g.proposta;
  const o = g.origine;
  const cambiato = p && (p.colonna !== o.colonna || p.riga !== o.riga || p.larghezza !== o.larghezza || p.altezza !== o.altezza);
  if (conferma && g.partito && cambiato) {
    cambiaHome(homeAttuale().map((q) => (q.tipo === g.tipo ? { ...q, colonna: p.colonna, riga: p.riga, larghezza: p.larghezza, altezza: p.altezza } : q)));
    annuncia(`${V.nomeDelRiquadro(g.tipo, stato.dati)}: colonna ${p.colonna}, riga ${p.riga}, ${p.larghezza} × ${p.altezza} caselle.`);
  } else {
    if (conferma && g.partito && !p) annuncia('Lì c\'è già un altro riquadro: non l\'ho spostato.');
    disegna();
  }
  if (g.partito) rimettiFuoco(`[data-k="q-${g.tipo}"]`);
}

function fineGesto(evento) {
  if (!gesto || evento.pointerId !== gesto.id) return;
  chiudiGesto(evento.type === 'pointerup');
}

// Da tastiera, sul riquadro che ha il fuoco: le frecce lo spostano di una casella, Maiuscolo e le frecce cambiano la
// misura (destra e giù la ingrandiscono). Se lì c'è un altro riquadro, o è già al minimo, non cambia e lo dice.
const FRECCE = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

function frecciaSulRiquadro(evento) {
  const nodo = evento.target instanceof Element ? evento.target.closest('[data-sposta]') : null;
  const passo = FRECCE[evento.key];
  if (!nodo || nodo !== evento.target || !passo || evento.altKey || evento.ctrlKey || evento.metaKey) return false;
  evento.preventDefault();
  const home = homeAttuale();
  const q = home.find((x) => x.tipo === nodo.dataset.sposta);
  if (!q) return true;
  const [dx, dy] = passo;
  const p = evento.shiftKey
    ? { ...q, larghezza: q.larghezza + dx, altezza: q.altezza + dy }
    : { ...q, colonna: q.colonna + dx, riga: q.riga + dy };
  const minimo = A.minimoDi(q.tipo);
  const nome = V.nomeDelRiquadro(q.tipo, stato.dati);
  if (p.larghezza < minimo.larghezza || p.altezza < minimo.altezza) {
    annuncia(`${nome} è già alla misura più piccola.`);
    return true;
  }
  if (!A.staBene(p, home)) {
    annuncia(p.colonna < 1 || p.riga < 1 || p.colonna + p.larghezza - 1 > A.COLONNE ? `${nome} è già al bordo.` : 'Lì c\'è già un altro riquadro.');
    return true;
  }
  cambiaHome(home.map((x) => (x.tipo === q.tipo ? p : x)));
  annuncia(`${nome}: colonna ${p.colonna}, riga ${p.riga}, ${p.larghezza} × ${p.altezza} caselle.`);
  rimettiFuoco(`[data-k="q-${q.tipo}"]`);
  return true;
}

// Quante colonne ha la griglia: 4 se il contenuto è largo, 2 se è stretto. Cambia solo passando la soglia.
function guardaLarghezza() {
  const colonne = nodi.contenuto.clientWidth >= LARGHEZZA_QUATTRO_COLONNE ? 4 : 2;
  if (colonne === stato.ui.colonne) return;
  stato.ui.colonne = colonne;
  disegna();
}

// ───────────────────────────── il benvenuto ─────────────────────────────

function apriBenvenuto(passo, { nuovo = false } = {}) {
  const prima = stato.ui.benvenuto;
  // `daSpento`: il passo di Claude aperto con il cervello non ancora partito; quando parte si va avanti da soli.
  // `avviata`: la ricerca di «Mi configuro da solo» è già partita (o già trovata in corso) in questo benvenuto.
  stato.ui.benvenuto = {
    passo, fuoco: true,
    daSpento: prima?.daSpento === true || !V.cervelloPartito(stato.dati),
    ...(prima?.avviata ? { avviata: true, partita: prima.partita, connettori: prima.connettori } : {}),
  };
  delete stato.ui.errori.aspetto;
  ricordaBenvenuto(passo, { nuovo });
  seguiBenvenuto();
}

// Il passo raggiunto resta scritto nel pannello (la finestra dell'app non tiene niente fra un'apertura e l'altra): una
// ricarica riprende da lì. `nuovo`: riaperto a mano, è un benvenuto nuovo (non più rimandato, e la ricerca di prima
// non è sua: vedi V.cambiBenvenuto)
function ricordaBenvenuto(passo, opzioni) {
  const cambi = V.cambiBenvenuto(stato.dati, passo, opzioni);
  if (cambi) salvaAspetto({ benvenuto: cambi });
}

// Il benvenuto va avanti da solo: dal passo di Claude a «Mi configuro da solo» appena il cervello è partito davvero (un
// segno di vita dopo le domande di Claude Code nella sua finestra: «acceso» nasce prima), e lì la ricerca parte senza
// un clic (con i connettori del suo Claude: il cervello acceso li ha già aperti, vedi configura.js).
function seguiBenvenuto() {
  const b = stato.ui.benvenuto;
  if (!b || !stato.dati) return;
  if (b.passo === 'claude' && b.daSpento && V.cervelloPartito(stato.dati)) {
    const prossimo = V.passoDopo('claude', stato.dati, 1);
    if (prossimo === 'configura') {
      stato.ui.benvenuto = { ...b, passo: prossimo, fuoco: true };
      ricordaBenvenuto(prossimo);
      return seguiBenvenuto();
    }
  }
  if (b.passo === 'configura' && !b.avviata) {
    b.avviata = true;
    // una ricerca o un collegamento già in corso (partito da Personalizza): si guarda quello
    if (avanzamentoDi(stato.dati)?.stato === 'in-corso') return;
    // una ricerca già fatta da questo benvenuto (la pagina ricaricata a metà, la finestra riaperta): si mostra quella,
    // con le scelte o con i tre numeri, senza rifarla da capo. Una proposta di prima («Rivedi il benvenuto» giorni dopo,
    // una rimasta dalla 0.5) non è di adesso: si cerca di nuovo
    if (V.ricercaDelBenvenuto(stato.dati)) return;
    azioneConfigura('configura-cerca', null, { stato, api, esegui, disegna, connettori: stato.dati.cervello?.acceso === true });
    // da quando vale la ricerca di questo benvenuto (`partita` la mette azioneConfigura, con l'ora del pannello)
    if (b.partita) salvaAspetto({ benvenuto: { ricerca: b.partita } });
  }
}

function vaiAlPasso(verso) {
  const passo = stato.ui.benvenuto?.passo;
  // con i dati di esempio i passi delle fonti vere non ci sono: lo sa viste.js
  const prossimo = V.passoDopo(passo, stato.dati, verso);
  if (!prossimo) return;
  apriBenvenuto(prossimo);
  disegna();
}

function avantiBenvenuto() {
  vaiAlPasso(1);
}

async function chiudiBenvenuto(fatto) {
  stato.ui.benvenuto = null;
  stato.ui.modifica = false;
  disegna();
  await salvaAspetto({ benvenuto: fatto ? { fatto: true } : { chiuso: true } });
  if (fatto) window.location.hash = '#oggi';
}

async function azioneAspetto(azione, bersaglio) {
  const valore = bersaglio.dataset.valore || '';
  switch (azione) {
    case 'aspetto-nome': {
      const casella = perId(bersaglio.dataset.casella || '');
      if (casella) await salvaAspetto({ [bersaglio.dataset.id]: casella.value.trim() });
      return;
    }
    case 'aspetto-tema':
      await salvaAspetto({ tema: valore }, { cambiaIcona: true });
      return;
    case 'aspetto-accento':
      await salvaAspetto({ accento: valore }, { cambiaIcona: true });
      return;
    case 'aspetto-forma':
      await salvaAspetto({ icona: { forma: valore, immagine: null } }, { cambiaIcona: true });
      return;
    case 'aspetto-togli-immagine':
      await salvaAspetto({ icona: { immagine: null } }, { cambiaIcona: true });
      return;
    default:
  }
}

async function sceltaImmagine(casella) {
  const file = casella.files?.[0];
  casella.value = '';
  if (!file) return;
  try {
    const immagine = await immaginePiccola(file);
    await salvaAspetto({ icona: { immagine } }, { cambiaIcona: true });
  } catch (e) {
    stato.ui.errori.aspetto = e?.message || 'L\'immagine non si è caricata.';
    disegna();
  }
}

function cercaBersaglio() {
  if (!stato.bersaglio) return;
  const nodo = document.getElementById(stato.bersaglio);
  if (!nodo) {
    // Non c'è ancora: si riprova ai prossimi disegni, ma solo per poco (potrebbe non esistere più).
    if (Date.now() > stato.bersaglioFino) stato.bersaglio = null;
    return;
  }
  stato.bersaglio = null;
  apriFinoA(nodo);
  nodo.scrollIntoView({ block: 'start' });
  nodo.classList.add('evidenza');
  setTimeout(() => nodo.classList.remove('evidenza'), 1800);
}

// Molte cose nella pagina stanno chiuse in un <details>. Per portare in vista un elemento si aprono i blocchi
// che lo contengono; se è lui stesso un blocco, o una scheda che ne ha uno dentro (una bozza), si apre anche quello.
function apriFinoA(nodo) {
  for (let su = nodo.parentElement; su; su = su.parentElement) {
    if (su.nodeName === 'DETAILS') su.open = true;
  }
  if (nodo.nodeName === 'DETAILS') nodo.open = true;
  const dentro = nodo.querySelector(':scope > details');
  if (dentro) dentro.open = true;
}

// ───────────────────────────── indirizzo e viste ─────────────────────────────

function leggiIndirizzo() {
  const grezzo = window.location.hash.replace(/^#/, '');
  const taglio = grezzo.indexOf('/');
  const nome = taglio < 0 ? grezzo : grezzo.slice(0, taglio);
  let parametro = taglio < 0 ? '' : grezzo.slice(taglio + 1);
  try {
    parametro = decodeURIComponent(parametro);
  } catch {
    // un indirizzo scritto male resta com'è
  }
  return NOMI_VISTE.includes(nome) ? { vista: nome, parametro } : { vista: 'oggi', parametro: '' };
}

function cambiaVista(primaVolta = false) {
  const { vista, parametro } = leggiIndirizzo();
  const cambiata = vista !== stato.vista;
  stato.vista = vista;
  stato.parametro = parametro;
  stato.bersaglio = null;
  document.body.dataset.vista = vista;

  if (vista === 'persone') {
    if (parametro) apriScheda(parametro, cambiata ? 'sfondo' : '');
    else {
      stato.richiestaScheda += 1;
      stato.ui.scheda = null;
    }
  } else if (vista === 'task' && parametro) {
    stato.ui.aperti.add(parametro);
    stato.ui.filtro = 'tutti';
    stato.bersaglio = V.idDom('task', parametro);
  } else if (vista === 'rispondere' && parametro) {
    stato.bersaglio = V.idDom('bozza', parametro);
  } else if (vista === 'oggi' && parametro) {
    // una riunione, oppure una delle ancore a cui porta la frase in cima (urgenze, domande, avvisi…)
    stato.bersaglio = V.bersaglioOggi(parametro);
  }
  // un riquadro della home aperto per intero (#dettaglio/<riquadro>); uscendo dalla home si esce dalla modifica
  stato.ui.dettaglio = vista === 'dettaglio' ? parametro : '';
  if (vista !== 'oggi') {
    stato.ui.catalogo = false;
    if (!stato.ui.benvenuto) stato.ui.modifica = false;
  }
  // la fonte cliccata nel riquadro in basso a sinistra: la sua scheda guidata
  stato.ui.fonte = vista === 'fonti' ? parametro : '';
  if (vista === 'fonti' && parametro) stato.bersaglio = V.idDom('fonte', parametro);
  // una fonte cliccata in «Le tue fonti» dell'assistente installato: la sua scheda in Collega (#collega/<id>)
  if (vista === 'collega' && parametro) stato.bersaglio = V.idDom('diretta', parametro);

  stato.bersaglioFino = Date.now() + 8000;
  if (cambiata && !stato.bersaglio) nodi.contenuto.scrollTop = 0;
  disegna();
  if (vista === 'chat') {
    nodi.chat.scrollTop = nodi.chat.scrollHeight;
    if (!primaVolta) nodi.chatTesto.focus({ preventScroll: true });
  }
}

// modo: '' = chiedi solo se non c'è già; 'capo' = richiedi da capo; 'sfondo' = se la scheda c'è
// già resta visibile mentre arriva quella fresca (e resta anche se la richiesta va male).
async function apriScheda(nome, modo = '') {
  const s = stato.ui.scheda;
  const stessa = Boolean(s) && s.nome.toLowerCase() === nome.toLowerCase();
  if (stessa && s.stato === 'carica') return;
  if (stessa && s.stato === 'ok' && !modo) return;
  const inSfondo = stessa && s.stato === 'ok' && modo === 'sfondo';
  const numero = ++stato.richiestaScheda;
  if (!inSfondo) {
    stato.ui.scheda = { stato: 'carica', nome };
    disegna();
  }
  let scheda;
  try {
    const risposta = await api('/api/persona?nome=' + encodeURIComponent(nome), undefined, 45000);
    scheda = risposta && risposta.persona
      ? { stato: 'ok', nome, persona: risposta.persona, collegati: risposta.collegati || null }
      : { stato: 'errore', nome, errore: 'La risposta del pannello non contiene la scheda.' };
  } catch (e) {
    const tipo = e.codice === 404 ? 'non-trovata' : e.codice === 503 ? 'sbk' : 'errore';
    // Per una scheda che non c'è arriva alla vista solo la frase scritta dal server (in modalità «vero»
    // dice come chiederla), mai quella generica del pannello.
    scheda = { stato: tipo, nome, errore: tipo === 'non-trovata' && !e.delServer ? '' : e.message };
  }
  if (numero !== stato.richiestaScheda) return; // nel frattempo ne è stata chiesta un'altra
  if (inSfondo && scheda.stato !== 'ok') return; // meglio la scheda di prima che un errore al suo posto
  stato.ui.scheda = scheda;
  disegna();
}

function vaiAPersona(nome) {
  if (stato.vista === 'persone' && stato.parametro === nome) apriScheda(nome, 'capo');
  else window.location.hash = V.hrefPersona(nome);
}

// ───────────────────────────── azioni ─────────────────────────────

// Una azione verso il server: blocca i suoi pulsanti finché non sono arrivati i dati nuovi, e se
// va male lascia la frase del server accanto al pulsante.
// `dopo` gira solo se è andata bene, quando i dati nuovi sono già arrivati e prima di ridisegnare.
async function esegui(nome, lavoro, dopo = null) {
  if (stato.ui.inCorso[nome]) return false;
  stato.ui.inCorso[nome] = true;
  delete stato.ui.errori[nome];
  disegna();
  let riuscita = true;
  try {
    await lavoro();
  } catch (e) {
    riuscita = false;
    stato.ui.errori[nome] = e && e.message ? e.message : 'Non ha funzionato.';
  }
  await aggiorna();
  if (riuscita && dopo) dopo();
  delete stato.ui.inCorso[nome];
  disegna();
  return riuscita;
}

// Slack, posta e calendario: «Prova il collegamento», «Rileggi adesso», «Scollega». I campi si leggono dalla scheda
// del pulsante premuto (nella pagina Collega o nel benvenuto). Dopo la prova le caselle segrete si svuotano: le
// credenziali le tiene il server, nella pagina non tornano più.
function azioneDiretta(azione, bersaglio) {
  const id = bersaglio.dataset.id || '';
  const chiave = 'diretta:' + id;
  if (!id || stato.ui.inCorso[chiave]) return;
  const scheda = bersaglio.closest('[data-diretta]');
  const cosa = azione.replace('diretta-', '');
  const campi = {};
  if (cosa === 'prova' && scheda) for (const c of scheda.querySelectorAll('[data-diretta-campo]')) campi[c.dataset.direttaCampo] = c.value;
  delete stato.ui.esiti[chiave];
  // una prova della posta può metterci una ventina di secondi
  esegui(chiave, async () => {
    try {
      const risposta = await api('/api/diretta', { azione: cosa, id, ...(cosa === 'prova' ? { campi } : {}) }, 60000);
      if (risposta && typeof risposta.messaggio === 'string') stato.ui.esiti[chiave] = risposta.messaggio;
      // dopo «Scollega» la scheda mostra come togliere l'accesso anche presso il servizio; ricollegata, non serve più
      if (cosa === 'scollega') stato.ui.revoche[id] = { revocata: risposta?.revocata === true };
      if (cosa === 'prova') delete stato.ui.revoche[id];
    } finally {
      if (cosa === 'prova' && scheda) for (const c of scheda.querySelectorAll('input[type="password"]')) c.value = '';
    }
  });
}

// Il tunnel del database a richiesta: «Salva il comando», «Togli il comando», «Chiudi il tunnel adesso». Il comando si
// legge dalla casella della scheda (o da quello scritto e non salvato); il server lo controlla prima di salvarlo.
function azioneTunnel(azione, bersaglio) {
  const chiave = 'tunnel';
  if (stato.ui.inCorso[chiave]) return;
  const cosa = azione.replace('tunnel-', '');
  const casella = bersaglio.closest('[data-k="tunnel"]')?.querySelector('[data-tunnel-campo]');
  const comando = casella ? casella.value : (stato.ui.tunnel.testo ?? '');
  delete stato.ui.esiti[chiave];
  esegui(chiave, async () => {
    const risposta = await api('/api/tunnel', cosa === 'salva' ? { azione: 'salva', comando } : { azione: cosa }, 20000);
    if (risposta && typeof risposta.messaggio === 'string') stato.ui.esiti[chiave] = risposta.messaggio;
    // salvato o tolto: la casella torna a mostrare quello salvato
    if (cosa !== 'chiudi') stato.ui.tunnel.testo = null;
  });
}

// Il cervello dell'assistente installato: «Accendi il cervello» apre la sua finestra, «Spegni il cervello» la chiude.
// La frase del server resta sotto il pulsante per qualche secondo; lo stato vero (acceso o no) arriva da /api/tutto.
// Il cervello e Claude Code: «Accendi il cervello», «Spegni il cervello», «Entra adesso» (apre Claude Code nel
// Terminale, con l'account del cervello) e «Ho fatto, ricontrolla» (chiede di nuovo a Claude Code se c'è).
function azioneCervello(cosa, altro = {}) {
  delete stato.ui.esiti.cervello;
  const fatto = esegui('cervello', async () => {
    // «Usa questo» chiede prima il login dell'account a Claude Code: qualche secondo in più
    const risposta = await api('/api/cervello', { azione: cosa, ...altro }, cosa === 'account' ? 30000 : 15000);
    // «Ho fatto, ricontrolla» con Claude Code trovato: il caso nuovo lo dice già la pagina, la frase sarebbe doppia
    if (cosa === 'ricontrolla' && risposta?.trovato === true) return;
    if (risposta && typeof risposta.messaggio === 'string') {
      stato.ui.esiti.cervello = risposta.messaggio;
      setTimeout(() => {
        delete stato.ui.esiti.cervello;
        disegna();
      }, 10000);
    }
  });
  if (cosa === 'accendi') fatto.then((riuscita) => { if (riuscita) tieniAccendo(); });
}

// «Accendi il cervello» riuscito: la sessione scrive di essere accesa qualche secondo dopo (si apre il Terminale, parte
// node). Fino ad allora il pulsante resta su «Accendo…», fermo: un secondo clic aprirebbe una seconda finestra. Si lascia
// appena arrivano i dati nuovi (acceso, o un problema scritto dalla sessione: vedi accogli) o dopo MS_ACCENDO.
const MS_ACCENDO = 12000;

function tieniAccendo() {
  if (stato.dati?.cervello?.acceso === true || stato.dati?.cervello?.problema) return;
  const fino = Date.now() + MS_ACCENDO;
  stato.ui.accendoFino = fino;
  stato.ui.inCorso.cervello = true;
  disegna();
  setTimeout(() => {
    if (stato.ui.accendoFino !== fino) return;
    lasciaAccendo();
    disegna();
  }, MS_ACCENDO);
}

function lasciaAccendo() {
  if (!stato.ui.accendoFino) return;
  delete stato.ui.accendoFino;
  delete stato.ui.inCorso.cervello;
}

// Il task manager: «Prova il collegamento», «Rileggi adesso», «Scollega». La frase della risposta resta
// nella scheda per un po'; un errore lo mostra la scheda stessa.
function azioneTaskManager(cosa) {
  delete stato.ui.esiti.taskmanager;
  esegui('taskmanager', async () => {
    // la prova aspetta «claude mcp list» fino a un minuto (più il margine per chiuderlo): la pagina aspetta di più
    const risposta = await api('/api/taskmanager', { azione: cosa }, cosa === 'prova' ? 80000 : 15000);
    if (risposta && typeof risposta.messaggio === 'string') {
      stato.ui.esiti.taskmanager = risposta.messaggio;
      setTimeout(() => {
        delete stato.ui.esiti.taskmanager;
        disegna();
      }, 15000);
    }
  });
}

// La tua memoria: «Dimentica» una persona o un argomento; «Dimentica tutto» chiede prima conferma nella pagina.
function azioneMemoria(azione, bersaglio) {
  if (azione === 'memoria-chiedi' || azione === 'memoria-annulla') {
    stato.ui.memoriaConferma = azione === 'memoria-chiedi';
    disegna();
    return;
  }
  const corpo = azione === 'memoria-tutto'
    ? { azione: 'dimentica-tutto' }
    : { azione: `dimentica-${bersaglio.dataset.tipo === 'argomento' ? 'argomento' : 'persona'}`, chiave: bersaglio.dataset.chiave || '' };
  esegui('memoria', async () => {
    await api('/api/memoria', corpo);
    stato.ui.memoriaConferma = false;
  });
}

async function copiaManifest() {
  const manifest = stato.dati?.manifestSlack;
  if (typeof manifest !== 'string' || !manifest) return;
  try {
    await navigator.clipboard.writeText(manifest);
    stato.ui.copiate.manifest = true;
    delete stato.ui.errori['diretta:slack'];
    setTimeout(() => {
      delete stato.ui.copiate.manifest;
      disegna();
    }, 2000);
  } catch {
    stato.ui.errori['diretta:slack'] = 'Da qui non riesco a copiare: apri «Le impostazioni dell\'app, da copiare a mano» e copiale tu.';
  }
  disegna();
}

function azioneBozza(id, azione) {
  const b = bozza(id);
  if (!b) return;
  let salvato = null; // il testo mandato al server con «salva», se c'è stato
  esegui('bozza:' + id, async () => {
    const scritto = stato.ui.testi[id];
    const daSalvare = typeof scritto === 'string' && scritto !== V.aCapo(b.testo);
    if (azione === 'salva' || (azione === 'inviata' && daSalvare)) {
      const testo = V.testoBozza(b, stato.ui);
      await api('/api/bozza', { id, azione: 'salva', testo });
      salvato = testo;
      if (azione === 'salva') return;
    }
    await api('/api/bozza', { id, azione });
  }, () => {
    // Il testo scritto resta nella casella finché non è al sicuro sul server; se intanto la
    // persona ha scritto ancora, quello che ha scritto dopo non si tocca.
    if (azione !== 'salva' || stato.ui.testi[id] === salvato) delete stato.ui.testi[id];
  });
}

// «Copia» di un testo che sta in un riquadro della pagina (la frase per un'altra sessione di Claude Code): negli
// appunti, oppure selezionato perché lo si copi a mano. Il «Copiato» resta un paio di secondi sul pulsante.
async function copiaCasella(idCasella, chiave) {
  const casella = perId(idCasella);
  if (!casella) return;
  let copiata = false;
  try {
    await navigator.clipboard.writeText(casella.textContent);
    copiata = true;
  } catch {
    const scelta = window.getSelection();
    const pezzo = document.createRange();
    pezzo.selectNodeContents(casella);
    scelta?.removeAllRanges();
    scelta?.addRange(pezzo);
    try {
      copiata = document.execCommand('copy');
    } catch {
      copiata = false;
    }
  }
  if (!copiata) {
    stato.ui.errori[chiave] = 'Non riesco a copiare da solo: il testo è selezionato, copialo a mano.';
    disegna();
    return;
  }
  delete stato.ui.errori[chiave];
  stato.ui.copiate[idCasella] = true;
  disegna();
  setTimeout(() => {
    delete stato.ui.copiate[idCasella];
    disegna();
  }, 2000);
}

async function copiaBozza(id) {
  const b = bozza(id);
  if (!b) return;
  const testo = V.testoBozza(b, stato.ui);
  const nome = 'bozza:' + id;
  let copiata = false;
  try {
    await navigator.clipboard.writeText(testo);
    copiata = true;
  } catch {
    const casella = document.getElementById(V.idDom('testo', id));
    if (casella) {
      casella.focus({ preventScroll: true });
      casella.select();
      try {
        copiata = document.execCommand('copy');
      } catch {
        copiata = false;
      }
    }
  }
  if (!copiata) {
    stato.ui.errori[nome] = 'Non riesco a copiare da solo: seleziona il testo e copialo a mano.';
    disegna();
    return;
  }
  delete stato.ui.errori[nome];
  stato.ui.copiate[id] = true;
  disegna();
  setTimeout(() => {
    delete stato.ui.copiate[id];
    disegna();
  }, 2000);
}

function mostraErroreChat(frase) {
  nodi.chatErrore.textContent = frase;
  nodi.chatErrore.hidden = !frase;
}

async function inviaMessaggio() {
  const scritto = nodi.chatTesto.value;
  const testo = scritto.trim();
  // un messaggio può essere anche solo immagini (immagini.js)
  const quante = immagini ? immagini.quante() : 0;
  if ((!testo && !quante) || stato.ui.inCorso.chat) return;
  if (immagini?.occupato()) {
    mostraErroreChat('Sto ancora preparando le immagini: un attimo e rimanda.');
    return;
  }
  stato.ui.inCorso.chat = true;
  nodi.chatInvia.disabled = true;
  mostraErroreChat('');
  try {
    await api('/api/messaggio', quante ? { testo, immagini: immagini.daMandare() } : { testo }, quante ? 60000 : 15000);
    if (nodi.chatTesto.value === scritto) nodi.chatTesto.value = '';
    if (quante) immagini.svuota(quante);
    stato.chatInFondo = true;
  } catch (e) {
    mostraErroreChat(e && e.message ? e.message : 'Il messaggio non è partito.');
  }
  await aggiorna();
  delete stato.ui.inCorso.chat;
  nodi.chatInvia.disabled = false;
  disegna();
}

// Il clic su «Verifica adesso» o «Avvia il collegamento» nella scheda di una fonte. La frase del server (che cosa
// è successo, o cosa fare adesso) resta sotto i pulsanti finché non si preme di nuovo.
function azioneFonte(id, cosa) {
  if (!id) return;
  const chiave = 'fonte:' + id;
  if (stato.ui.inCorso[chiave]) return;
  delete stato.ui.esiti[chiave];
  // un controllo con un comando può metterci fino a 15 secondi: si aspetta un po' di più
  esegui(chiave, async () => {
    const risposta = await api('/api/fonte', { id, azione: cosa }, 30000);
    if (risposta && typeof risposta.messaggio === 'string') stato.ui.esiti[chiave] = risposta.messaggio;
  });
}

// «Come scrivo» (scrivo.js): le regole per tutti e per singole persone, l'interruttore «Impara dal mio modo di
// scrivere», le proposte del cervello (Approva, Correggi, Rifiuta), «Cancella tutto». Tutto passa da POST /api/stile.
// I valori si leggono dalle caselle della scheda del pulsante premuto (`data-scrivo`); salvati, i testi scritti
// tornano a essere quelli del server, a meno che nel frattempo la persona non abbia scritto ancora.

function valoreScrivo(bersaglio, chiave) {
  const casella = (bersaglio.closest('[data-scrivo]') ?? document).querySelector(`[data-scrivo-campo="${chiave}"]`);
  if (casella) return casella.value;
  const scritto = stato.ui.scrivo.testi[chiave];
  return typeof scritto === 'string' ? scritto : '';
}

/** Manda un'azione di «Come scrivo». `usati`: i testi mandati, per casella. Vero se è andata bene. */
function salvaScrivo(chiave, corpo, usati = {}, dopo = null) {
  delete stato.ui.esiti[chiave];
  return esegui(chiave, async () => {
    const risposta = await api('/api/stile', corpo);
    if (risposta && typeof risposta.messaggio === 'string') stato.ui.esiti[chiave] = risposta.messaggio;
  }, () => {
    for (const [campo, valore] of Object.entries(usati)) {
      if (stato.ui.scrivo.testi[campo] === undefined || stato.ui.scrivo.testi[campo] === valore) delete stato.ui.scrivo.testi[campo];
    }
    dopo?.();
  });
}

// «Cosa può fare» (permessi.js): gli interruttori e le cartelle di lavoro. Tutto passa da POST /api/permessi; la frase
// del server resta sotto il pulsante premuto.
function salvaPermessi(chiave, corpo, dopo = null) {
  delete stato.ui.esiti[chiave];
  return esegui(chiave, async () => {
    const risposta = await api('/api/permessi', corpo);
    if (risposta && typeof risposta.messaggio === 'string') stato.ui.esiti[chiave] = risposta.messaggio;
  }, dopo);
}

function azionePermessi(azione, bersaglio) {
  const id = bersaglio.dataset?.id || '';
  if (azione === 'permessi-freni') {
    salvaPermessi('permessi:freni', { azione: 'freni', acceso: bersaglio.getAttribute('aria-checked') !== 'true' });
  } else if (azione === 'permessi-interruttore') {
    if (!['file', 'bozze', 'task'].includes(id)) return;
    salvaPermessi(`permessi:${id}`, { azione: 'interruttore', id, acceso: bersaglio.getAttribute('aria-checked') !== 'true' });
  } else if (azione === 'permessi-aggiungi') {
    const casella = perId('permessi-cartella');
    const cartella = (casella ? casella.value : stato.ui.permessi.cartella).trim();
    salvaPermessi('permessi:aggiungi', { azione: 'cartella-aggiungi', cartella }, () => {
      if (stato.ui.permessi.cartella.trim() === cartella) stato.ui.permessi.cartella = '';
    });
  } else if (azione === 'permessi-togli') {
    if (id) salvaPermessi(`permessi:togli:${id}`, { azione: 'cartella-togli', cartella: id });
  } else if (azione === 'permessi-disco-apri' || azione === 'permessi-disco-annulla') {
    // l'accesso completo al disco: il primo clic apre solo il riquadro con cosa vuol dire e cosa resta chiuso
    stato.ui.permessi.passoDisco = azione === 'permessi-disco-apri';
    delete stato.ui.esiti['permessi:disco'];
    delete stato.ui.errori['permessi:disco'];
    disegna();
  } else if (azione === 'permessi-disco-si') {
    // il sì, dal riquadro: solo qui la pagina manda `capito`
    salvaPermessi('permessi:disco', { azione: 'disco', acceso: true, capito: true }, () => { stato.ui.permessi.passoDisco = false; });
  } else if (azione === 'permessi-disco-spegni') {
    salvaPermessi('permessi:disco', { azione: 'disco', acceso: false });
  } else if (azione === 'permessi-chiusa-aggiungi') {
    // una cartella da tenere chiusa: aggiungere è sempre un clic solo
    const casella = perId('permessi-chiusa');
    const cartella = (casella ? casella.value : stato.ui.permessi.chiusa).trim();
    salvaPermessi('permessi:chiusa', { azione: 'chiusa-aggiungi', cartella }, () => {
      if (stato.ui.permessi.chiusa.trim() === cartella) stato.ui.permessi.chiusa = '';
    });
  } else if (azione === 'permessi-chiusa-riapri' || azione === 'permessi-chiusa-riapri-annulla') {
    // riaprirla è un passo esplicito: il primo clic apre solo il riquadro con il sì
    stato.ui.permessi.riapri = azione === 'permessi-chiusa-riapri' && id ? id : null;
    disegna();
  } else if (azione === 'permessi-chiusa-riapri-si') {
    if (id) salvaPermessi(`permessi:riapri:${id}`, { azione: 'chiusa-togli', cartella: id, capito: true }, () => { stato.ui.permessi.riapri = null; });
  } else if (azione === 'permessi-disco-impostazioni') {
    // apre la pagina «Accesso completo al disco» delle Impostazioni di sistema del Mac: non cambia niente da solo
    salvaPermessi('permessi:impostazioni', { azione: 'apri-impostazioni-disco' });
  } else if (azione.startsWith('permessi-invii-')) {
    azioneInvii(azione, bersaglio, id);
  }
}

// «Come mando i messaggi»: Automatico e ogni canale si accendono solo dal riquadro del passo esplicito (solo lì la
// pagina manda `capito`); tornare a Manuale e spegnere un canale sono un clic.
const CANALI_INVII = ['slack', 'posta', 'commenti'];

function azioneInvii(azione, bersaglio, id) {
  const p = stato.ui.permessi;
  const canale = CANALI_INVII.includes(id) ? id : '';
  switch (azione) {
    case 'permessi-invii-manuale':
      p.passoAutomatico = false;
      p.passoCanale = null;
      p.passoConversazione = false;
      // già su Manuale: niente da mandare
      if (bersaglio.getAttribute('aria-pressed') === 'true') {
        disegna();
        return;
      }
      salvaPermessi('permessi:invii-modo', { azione: 'invii-modo', automatico: false });
      return;
    case 'permessi-invii-automatico':
    case 'permessi-invii-automatico-annulla':
      // il primo clic su Automatico apre solo il riquadro con cosa vuol dire
      if (azione === 'permessi-invii-automatico' && bersaglio.getAttribute('aria-pressed') === 'true') return;
      p.passoAutomatico = azione === 'permessi-invii-automatico';
      delete stato.ui.esiti['permessi:invii-modo'];
      delete stato.ui.errori['permessi:invii-modo'];
      disegna();
      return;
    case 'permessi-invii-automatico-si':
      salvaPermessi('permessi:invii-modo', { azione: 'invii-modo', automatico: true, capito: true }, () => { p.passoAutomatico = false; });
      return;
    case 'permessi-invii-canale':
      if (!canale) return;
      // acceso: si spegne con un clic; spento: si apre il suo riquadro
      if (bersaglio.getAttribute('aria-checked') === 'true') {
        salvaPermessi(`permessi:invii-canale:${canale}`, { azione: 'invii-canale', canale, acceso: false });
        return;
      }
      p.passoCanale = canale;
      delete stato.ui.esiti[`permessi:invii-canale:${canale}`];
      delete stato.ui.errori[`permessi:invii-canale:${canale}`];
      disegna();
      return;
    case 'permessi-invii-canale-annulla':
      p.passoCanale = null;
      disegna();
      return;
    case 'permessi-invii-canale-si':
      if (canale) salvaPermessi(`permessi:invii-canale:${canale}`, { azione: 'invii-canale', canale, acceso: true, capito: true }, () => { p.passoCanale = null; });
      return;
    case 'permessi-invii-canale-spegni':
      if (canale) salvaPermessi(`permessi:invii-canale:${canale}`, { azione: 'invii-canale', canale, acceso: false });
      return;
    case 'permessi-invii-dominio-aggiungi': {
      const casella = perId('permessi-dominio');
      const dominio = (casella ? casella.value : p.dominio).trim();
      if (!dominio) return;
      salvaPermessi('permessi:invii-dominio', { azione: 'invii-dominio-aggiungi', dominio }, () => {
        if (p.dominio.trim() === dominio) p.dominio = '';
      });
      return;
    }
    case 'permessi-invii-dominio-togli':
      if (id) salvaPermessi(`permessi:invii-togli:${id}`, { azione: 'invii-dominio-togli', dominio: id });
      return;
    case 'permessi-invii-conversazione-apri': {
      // «Dove posso mandare da solo»: «Aggiungi…» (o Invio nel nome) apre solo il riquadro con cosa vuol dire. Il link e
      // il nome servono tutti e due (il server li ricontrolla): se ne manca uno, la frase e niente riquadro
      const casellaLink = perId('permessi-conversazione-link');
      const casellaNome = perId('permessi-conversazione-nome');
      const link = (casellaLink ? casellaLink.value : p.conversazioneLink).trim();
      const nome = (casellaNome ? casellaNome.value : p.conversazioneNome).trim();
      delete stato.ui.esiti['permessi:invii-conversazione'];
      delete stato.ui.errori['permessi:invii-conversazione'];
      if (!link) stato.ui.errori['permessi:invii-conversazione'] = 'Scrivi prima il link o l\'identificativo della conversazione.';
      else if (!nome) stato.ui.errori['permessi:invii-conversazione'] = 'Scrivi anche un nome per riconoscerla, per esempio «#team-vendite».';
      else p.passoConversazione = true;
      disegna();
      return;
    }
    case 'permessi-invii-conversazione-annulla':
      p.passoConversazione = false;
      disegna();
      return;
    case 'permessi-invii-conversazione-si': {
      // il sì, dal riquadro: solo qui la pagina manda `capito` per una conversazione
      const casellaLink = perId('permessi-conversazione-link');
      const casellaNome = perId('permessi-conversazione-nome');
      const link = (casellaLink ? casellaLink.value : p.conversazioneLink).trim();
      const nome = (casellaNome ? casellaNome.value : p.conversazioneNome).trim();
      salvaPermessi('permessi:invii-conversazione', { azione: 'invii-conversazione-aggiungi', link, nome, capito: true }, () => {
        p.passoConversazione = false;
        if (p.conversazioneLink.trim() === link) p.conversazioneLink = '';
        if (p.conversazioneNome.trim() === nome) p.conversazioneNome = '';
      });
      return;
    }
    case 'permessi-invii-conversazione-togli':
      if (id) salvaPermessi(`permessi:invii-conversazione-togli:${id}`, { azione: 'invii-conversazione-togli', id });
      return;
    case 'permessi-invii-attesa':
    case 'permessi-invii-tetto': {
      const campo = azione === 'permessi-invii-attesa' ? 'attesa' : 'tetto';
      const casella = perId(`permessi-${campo}`);
      const scritto = (casella ? casella.value : String(p[campo] ?? '')).trim();
      const valore = Number(scritto);
      const corpo = campo === 'attesa' ? { azione: 'invii-attesa', minuti: valore } : { azione: 'invii-tetto', tetto: valore };
      salvaPermessi(`permessi:invii-${campo}`, corpo, () => {
        if (p[campo] === null || p[campo].trim() === scritto) p[campo] = null;
      });
      return;
    }
    default:
  }
}

function azioneScrivo(azione, bersaglio) {
  const id = bersaglio.dataset.id || '';
  const u = stato.ui.scrivo;
  switch (azione) {
    case 'scrivo-generali': {
      const testo = valoreScrivo(bersaglio, 'generali');
      salvaScrivo('scrivo:generali', { azione: 'generali', testo }, { generali: testo });
      return;
    }
    case 'scrivo-persona-salva': {
      const chi = valoreScrivo(bersaglio, `persona:${id}:chi`);
      const testo = valoreScrivo(bersaglio, `persona:${id}:testo`);
      salvaScrivo(`scrivo:persona:${id}`, { azione: 'persona-cambia', id, chi, testo }, { [`persona:${id}:chi`]: chi, [`persona:${id}:testo`]: testo });
      return;
    }
    case 'scrivo-persona-togli':
      salvaScrivo(`scrivo:persona:${id}`, { azione: 'persona-togli', id }, {}, () => {
        delete u.testi[`persona:${id}:chi`];
        delete u.testi[`persona:${id}:testo`];
      });
      return;
    case 'scrivo-persona-aggiungi': {
      const chi = valoreScrivo(bersaglio, 'nuova:chi');
      const testo = valoreScrivo(bersaglio, 'nuova:testo');
      salvaScrivo('scrivo:nuova', { azione: 'persona-aggiungi', chi, testo }, { 'nuova:chi': chi, 'nuova:testo': testo });
      return;
    }
    case 'scrivo-impara':
      salvaScrivo('scrivo:impara', { azione: 'impara', acceso: bersaglio.getAttribute('aria-checked') !== 'true' });
      return;
    case 'scrivo-approva':
      salvaScrivo(`scrivo:proposta:${id}`, { azione: 'approva', id });
      return;
    case 'scrivo-correggi': {
      const proposta = (stato.dati?.stile?.proposte ?? []).find((q) => q?.id === id);
      if (!proposta) return;
      u.correggi = id;
      if (typeof u.testi[`correggi:${id}`] !== 'string') u.testi[`correggi:${id}`] = proposta.testo;
      disegna();
      perId(`pagina-scrivo-correggi-${id}`)?.focus();
      return;
    }
    case 'scrivo-correggi-annulla':
      u.correggi = '';
      delete u.testi[`correggi:${id}`];
      disegna();
      return;
    case 'scrivo-approva-corretta': {
      const testo = valoreScrivo(bersaglio, `correggi:${id}`);
      salvaScrivo(`scrivo:proposta:${id}`, { azione: 'approva', id, testo }, { [`correggi:${id}`]: testo }, () => {
        u.correggi = '';
        delete u.testi[`correggi:${id}`];
      });
      return;
    }
    case 'scrivo-rifiuta':
      salvaScrivo(`scrivo:proposta:${id}`, { azione: 'rifiuta', id });
      return;
    case 'scrivo-imparata-togli':
      salvaScrivo(`scrivo:imparata:${id}`, { azione: 'imparata-togli', id });
      return;
    case 'scrivo-cancella':
    case 'scrivo-cancella-no':
      u.cancella = azione === 'scrivo-cancella';
      delete stato.ui.errori['scrivo:cancella'];
      disegna();
      return;
    case 'scrivo-cancella-si':
      salvaScrivo('scrivo:cancella', { azione: 'cancella' }, {}, () => {
        u.cancella = false;
        u.correggi = '';
        u.testi = {};
      });
      return;
    default:
  }
}

// «Spegni», solo nell'assistente installato: il server chiede lo spegnimento e risponde prima di spegnersi. Da lì la
// pagina non chiede più niente, dice che è spento e come riaccenderlo, e prova a chiudere la finestra (la finestra
// dell'assistente lo permette; se non si chiude, la frase dice di farlo). Se non va, l'errore resta accanto al pulsante.
async function spegni() {
  if (stato.spento || stato.ui.inCorso.spegni) return;
  stato.ui.inCorso.spegni = true;
  delete stato.ui.errori.spegni;
  disegna();
  try {
    await api('/api/spegni', {});
  } catch (e) {
    stato.ui.errori.spegni = e && e.message ? e.message : 'Non mi sono spento.';
    delete stato.ui.inCorso.spegni;
    disegna();
    return;
  }
  delete stato.ui.inCorso.spegni;
  stato.spento = true;
  stato.ui.benvenuto = null;
  stato.ui.catalogo = false;
  clearTimeout(orologio);
  segnala(null);
  disegna();
  perId('spento-titolo')?.focus({ preventScroll: true });
  // la finestra dell'assistente si chiude quando la pagina va su «#chiudi-finestra» (window.close() il motore della
  // finestra lo ignora, perché i cambi di vista con «#» allungano la cronologia); in una scheda del browser non fa niente
  window.close();
  setTimeout(() => {
    window.location.hash = 'chiudi-finestra';
  }, 1200);
}

function alClic(evento) {
  const bersaglio = evento.target instanceof Element ? evento.target.closest('[data-azione]') : null;
  if (!bersaglio || bersaglio.disabled) return;
  const azione = bersaglio.dataset.azione;
  const id = bersaglio.dataset.id || '';
  if (azione.startsWith('home-')) {
    azioneHome(azione, bersaglio);
    return;
  }
  if (azione.startsWith('aspetto-')) {
    azioneAspetto(azione, bersaglio);
    return;
  }
  if (azione.startsWith('scrivo-')) {
    azioneScrivo(azione, bersaglio);
    return;
  }
  if (azione.startsWith('permessi-')) {
    azionePermessi(azione, bersaglio);
    return;
  }
  if (azione.startsWith('sumisura-')) {
    azioneSuMisura(azione, bersaglio, { stato, api, esegui, disegna, perId });
    return;
  }
  // «Inviati da me»: «Annulla» su un invio automatico che aspetta (inviati.js)
  if (azione.startsWith('inviati-')) {
    azioneInviati(azione, bersaglio, { stato, api, esegui });
    return;
  }
  if (azione === 'diretta-manifest') {
    copiaManifest();
    return;
  }
  if (azione.startsWith('diretta-')) {
    azioneDiretta(azione, bersaglio);
    return;
  }
  if (azione.startsWith('tunnel-')) {
    azioneTunnel(azione, bersaglio);
    return;
  }
  if (azione === 'cervello-accendi' || azione === 'cervello-spegni') {
    azioneCervello(azione === 'cervello-accendi' ? 'accendi' : 'spegni');
    return;
  }
  if (azione === 'claude-entra' || azione === 'claude-ricontrolla') {
    azioneCervello(azione === 'claude-entra' ? 'entra' : 'ricontrolla');
    return;
  }
  if (azione === 'claude-copia') {
    copiaCasella(bersaglio.dataset.casella || '', 'cervello');
    return;
  }
  if (azione === 'account-usa') {
    azioneCervello('account', { chiave: bersaglio.dataset.chiave || '' });
    return;
  }
  if (azione === 'account-automatico') {
    azioneCervello('automatico', { acceso: bersaglio.dataset.acceso === 'true' });
    return;
  }
  if (azione === 'claude-cambia') {
    stato.ui.claudeCambia = !stato.ui.claudeCambia;
    disegna();
    return;
  }
  if (azione.startsWith('memoria-')) {
    azioneMemoria(azione, bersaglio);
    return;
  }
  if (azione === 'strada-mostra' || azione.startsWith('connettore-') || azione.startsWith('altri-') || azione.startsWith('github-gh-')) {
    azioneConnettore(azione, bersaglio, { stato, api, esegui, disegna });
    return;
  }
  if (azione === 'task-manager-prova' || azione === 'task-manager-rileggi' || azione === 'task-manager-scollega') {
    azioneTaskManager(azione.slice('task-manager-'.length));
    return;
  }
  // «Il tuo SBK, il tuo Jarvis, i tuoi md» in Collega e i portati in «La tua memoria» (arrivi.js)
  if (azione.startsWith('arrivi-')) {
    azioneArrivi(azione, bersaglio, { stato, api, esegui, disegna });
    return;
  }
  // «Configurati da solo» (configura.js)
  if (azione.startsWith('configura-')) {
    azioneConfigura(azione, bersaglio, { stato, api, esegui, disegna, ...(stato.ui.benvenuto ? { connettori: stato.dati?.cervello?.acceso === true } : {}) });
    return;
  }
  // «La barra rapida» in Personalizza (barra-impostazioni.js)
  if (azione.startsWith('barra-')) {
    azioneBarra(azione, bersaglio, { stato, api, esegui, disegna });
    return;
  }
  // «Memoria SBK» in Collega e nel benvenuto (sbk.js)
  if (azione.startsWith('sbk-')) {
    azioneSbk(azione, bersaglio, { stato, api, esegui, disegna });
    return;
  }
  switch (azione) {
    case 'benvenuto-apri':
      // riaperto dopo «Più tardi» o da «Rivedi il benvenuto»: un benvenuto nuovo. Non è più rimandato, così ricaricando
      // a metà riprende da dov'era (la riga in home sparisce con il cervello acceso, e senza questo il benvenuto si
      // perderebbe); e la proposta di prima non si riprende come se fosse di adesso
      apriBenvenuto(V.primoPasso(stato.dati), { nuovo: true });
      disegna();
      break;
    case 'benvenuto-avanti':
      avantiBenvenuto();
      break;
    case 'benvenuto-salta':
      vaiAlPasso(1);
      break;
    case 'benvenuto-indietro':
      vaiAlPasso(-1);
      break;
    case 'benvenuto-chiudi':
      chiudiBenvenuto(false);
      break;
    case 'benvenuto-fine':
      chiudiBenvenuto(true);
      break;
    case 'giro':
      esegui('giro', () => api('/api/giro', {}));
      break;
    case 'decisione-si':
    case 'decisione-no':
      esegui('decisione:' + id, () => api('/api/decisione', { id, risposta: azione === 'decisione-si' ? 'si' : 'no' }));
      break;
    case 'bozza-copia':
      copiaBozza(id);
      break;
    case 'bozza-salva':
      azioneBozza(id, 'salva');
      break;
    case 'bozza-inviata':
      azioneBozza(id, 'inviata');
      break;
    case 'bozza-scarta':
      azioneBozza(id, 'scarta');
      break;
    case 'bozza-ripristina':
      azioneBozza(id, 'ripristina');
      break;
    case 'bozza-lascia':
      // Solo qui nella pagina: la persona lascia andare il testo scritto in una bozza che non aspetta più.
      delete stato.ui.testi[id];
      delete stato.ui.errori['bozza:' + id];
      disegna();
      break;
    case 'task-apri':
      if (stato.ui.aperti.has(id)) stato.ui.aperti.delete(id);
      else stato.ui.aperti.add(id);
      disegna();
      break;
    case 'task-filtro':
      stato.ui.filtro = bersaglio.dataset.filtro || 'tutti';
      disegna();
      break;
    case 'task-fatto':
      esegui('task:' + id, () => api('/api/task', { id, azione: 'fatto' }));
      break;
    case 'task-riapri':
      esegui('task:' + id, () => api('/api/task', { id, azione: 'riapri' }));
      break;
    case 'persona-riprova':
      if (id) apriScheda(id, 'capo');
      break;
    case 'fonte-verifica':
    case 'fonte-avvia':
      azioneFonte(id, azione === 'fonte-avvia' ? 'avvia' : 'verifica');
      break;
    case 'spegni':
      spegni();
      break;
    default:
      break;
  }
}

// «Prova il collegamento» si accende solo quando i campi che servono (`data-serve`) sono pieni: premuto a campi vuoti
// darebbe un errore che sembra un guasto. Si ricalcola dopo ogni disegno e a ogni lettera scritta.
function aggiornaProve() {
  for (const pulsante of document.querySelectorAll('[data-azione="diretta-prova"]')) {
    const scheda = pulsante.closest('[data-diretta]');
    if (!scheda) continue;
    const vuoti = [...scheda.querySelectorAll('[data-diretta-campo][data-serve]')].some((c) => !c.value.trim());
    const spento = vuoti || Boolean(stato.ui.inCorso['diretta:' + (pulsante.dataset.id || '')]);
    if (pulsante.disabled !== spento) pulsante.disabled = spento;
  }
}

function allaScrittura(evento) {
  const casella = evento.target;
  if (casella instanceof HTMLInputElement && casella.dataset.direttaCampo) {
    aggiornaProve();
    return;
  }
  // il comando del tunnel che stai scrivendo resta anche se la pagina si ridisegna prima di «Salva»
  if (casella instanceof HTMLInputElement && casella.dataset.tunnelCampo === 'comando') {
    stato.ui.tunnel.testo = casella.value;
    delete stato.ui.errori.tunnel;
    return;
  }
  // «Cosa può fare»: il percorso che stai scrivendo resta anche se la pagina si ridisegna prima di «Aggiungi»
  if (casella instanceof HTMLInputElement && casella.dataset.permessiCampo === 'cartella') {
    stato.ui.permessi.cartella = casella.value;
    delete stato.ui.errori['permessi:aggiungi'];
    return;
  }
  if (casella instanceof HTMLInputElement && casella.dataset.permessiCampo === 'chiusa') {
    stato.ui.permessi.chiusa = casella.value;
    delete stato.ui.errori['permessi:chiusa'];
    return;
  }
  // «Come mando i messaggi»: il dominio, l'attesa e il tetto scritti restano anche se la pagina si ridisegna prima di salvare
  if (casella instanceof HTMLInputElement && casella.dataset.permessiCampo === 'dominio') {
    stato.ui.permessi.dominio = casella.value;
    delete stato.ui.errori['permessi:invii-dominio'];
    return;
  }
  if (casella instanceof HTMLInputElement && (casella.dataset.permessiCampo === 'attesa' || casella.dataset.permessiCampo === 'tetto')) {
    stato.ui.permessi[casella.dataset.permessiCampo] = casella.value;
    delete stato.ui.errori[`permessi:invii-${casella.dataset.permessiCampo}`];
    return;
  }
  // «Dove posso mandare da solo»: il link e il nome scritti restano anche se la pagina si ridisegna prima del sì
  if (casella instanceof HTMLInputElement && (casella.dataset.permessiCampo === 'conversazione-link' || casella.dataset.permessiCampo === 'conversazione-nome')) {
    stato.ui.permessi[casella.dataset.permessiCampo === 'conversazione-link' ? 'conversazioneLink' : 'conversazioneNome'] = casella.value;
    delete stato.ui.errori['permessi:invii-conversazione'];
    return;
  }
  // «Come scrivo»: quello che scrivi resta tuo anche se la pagina si ridisegna prima di «Salva»
  if ((casella instanceof HTMLInputElement || casella instanceof HTMLTextAreaElement) && casella.dataset.scrivoCampo) {
    stato.ui.scrivo.testi[casella.dataset.scrivoCampo] = casella.value;
    return;
  }
  // «Su misura»: lo stesso per le correzioni di una proposta
  if ((casella instanceof HTMLInputElement || casella instanceof HTMLTextAreaElement) && casella.dataset.sumisuraCampo) {
    stato.ui.sumisura.testi[casella.dataset.sumisuraCampo] = casella.value;
    return;
  }
  if (casella instanceof HTMLTextAreaElement && casella.dataset.bozza !== undefined) {
    const id = casella.dataset.bozza;
    const b = bozza(id);
    if (b && casella.value === V.aCapo(b.testo)) delete stato.ui.testi[id];
    else stato.ui.testi[id] = casella.value;
    delete stato.ui.errori['bozza:' + id];
    disegna();
  } else if (casella instanceof HTMLInputElement && casella.id === 'cerca-persona') {
    stato.ui.cerca = casella.value;
    disegna();
  } else if (casella === nodi.chatTesto) {
    mostraErroreChat('');
  }
}

function alTasto(evento) {
  if (frecciaSulRiquadro(evento)) return;
  // Esc annulla lo spostamento in corso; poi chiude quello che sta sopra: il catalogo dei riquadri, poi il benvenuto
  // (che si riprende da Personalizza)
  if (evento.key === 'Escape') {
    if (gesto) {
      evento.preventDefault();
      chiudiGesto(false);
    } else if (stato.ui.catalogo) {
      evento.preventDefault();
      azioneHome('home-catalogo-chiudi', evento.target);
    } else if (stato.ui.benvenuto) {
      evento.preventDefault();
      chiudiBenvenuto(false);
    }
    return;
  }
  if (evento.key !== 'Enter' || evento.isComposing) return;
  const casella = evento.target;
  // nei campi del nome, Invio salva (nella pagina) o va avanti (nel benvenuto)
  if (casella instanceof HTMLInputElement && casella.dataset.campo) {
    evento.preventDefault();
    if (casella.id.startsWith('benv-')) avantiBenvenuto();
    else azioneAspetto('aspetto-nome', { dataset: { id: casella.dataset.campo, casella: casella.id } });
    return;
  }
  // «Cosa può fare»: Invio nel percorso aggiunge la cartella
  if (casella instanceof HTMLInputElement && casella.dataset.permessiCampo === 'cartella') {
    evento.preventDefault();
    azionePermessi('permessi-aggiungi', casella);
    return;
  }
  // «Come mando i messaggi»: Invio nel dominio lo aggiunge, nell'attesa e nel tetto salva
  if (casella instanceof HTMLInputElement && ['dominio', 'attesa', 'tetto'].includes(casella.dataset.permessiCampo)) {
    evento.preventDefault();
    const campo = casella.dataset.permessiCampo;
    azionePermessi(campo === 'dominio' ? 'permessi-invii-dominio-aggiungi' : `permessi-invii-${campo}`, casella);
    return;
  }
  // «Dove posso mandare da solo»: Invio nel nome apre solo il riquadro del passo; il sì resta un clic nel riquadro
  if (casella instanceof HTMLInputElement && casella.dataset.permessiCampo === 'conversazione-nome') {
    evento.preventDefault();
    azionePermessi('permessi-invii-conversazione-apri', casella);
    return;
  }
  if (casella === nodi.chatTesto) {
    if (evento.shiftKey) return; // Maiusc+Invio va a capo
    evento.preventDefault();
    inviaMessaggio();
  } else if (casella instanceof HTMLInputElement && casella.id === 'cerca-persona') {
    evento.preventDefault();
    const nome = casella.value.trim();
    if (nome) vaiAPersona(nome);
  }
}

// ───────────────────────────── avvio ─────────────────────────────

document.addEventListener('click', alClic);
document.addEventListener('input', allaScrittura);
document.addEventListener('keydown', alTasto);
document.addEventListener('change', (evento) => {
  if (evento.target instanceof HTMLInputElement && evento.target.dataset.azioneFile === 'aspetto-immagine') sceltaImmagine(evento.target);
  if (evento.target instanceof HTMLInputElement && evento.target.dataset.azioneFile === 'arrivi-file') sceltaArrivi(evento.target, { stato, api, esegui, disegna });
});
// i md trascinati sulla zona di «Importa i tuoi md»; fuori dalla zona un file lasciato cadere non apre niente
collegaTrascinamento(document, { stato, api, esegui, disegna });
nodi.contenuto.addEventListener('pointerdown', inizioGesto);
document.addEventListener('pointermove', muoviGesto);
document.addEventListener('pointerup', fineGesto);
document.addEventListener('pointercancel', fineGesto);
nodi.chatInvia.addEventListener('click', inviaMessaggio);
// il dettato finisce nel campo e parte con la stessa funzione di Invio (stesso token, stesse regole)
collegaVoce({ campo: nodi.chatTesto, invia: nodi.chatInvia, manda: inviaMessaggio });
// la graffetta accanto al microfono, Cmd+V e il trascinamento: le immagini partono con «Invia»
const immagini = collegaImmagini({ campo: nodi.chatTesto, invia: nodi.chatInvia, messaggi: nodi.chat, token, segnala: mostraErroreChat });
// la scorciatoia della barra rapida, chiesta all'app del Mac (solo nella sua finestra)
collegaBarraRapida({ stato, disegna });
if (typeof ResizeObserver === 'function') new ResizeObserver(guardaLarghezza).observe(nodi.contenuto);

window.addEventListener('hashchange', () => cambiaVista());
window.addEventListener('focus', () => aggiorna());
window.addEventListener('pageshow', (evento) => {
  if (evento.persisted) aggiorna();
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) programma();
  else {
    disegna();
    const frase = nodi.contenuto.querySelector('.adesso');
    if (stato.fraseDaMostrare && frase) muoviFrase(frase);
    aggiorna();
  }
});
setInterval(() => {
  if (!document.hidden) disegna();
}, OGNI_OROLOGIO);
// «Inviati da me»: mentre qualcosa aspetta di partire, il conto alla rovescia scende ogni secondo
setInterval(() => {
  if (!document.hidden && stato.vista === 'inviati' && stato.dati && inviiInAttesa(stato.dati) > 0) disegna();
}, OGNI_SECONDO);

guardaLarghezza();
cambiaVista(true);
aggiorna();
