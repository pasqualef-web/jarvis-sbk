// La pagina del pannello di Jarvis SBK: legge il token, chiede i dati, disegna, manda le azioni.
//
// L'HTML lo fanno le funzioni pure di viste.js (già protetto con esc). Qui lo si mette nel DOM
// «allineando» i nodi vecchi a quelli nuovi invece di buttarli: così lo scorrimento non salta, il
// fuoco resta dov'è e una casella in cui la persona sta scrivendo non viene mai toccata.

import * as V from './viste.js';

const OGNI_VISIBILE = 3000;
const OGNI_NASCOSTA = 15000;
const OGNI_OROLOGIO = 30000;
const NOMI_VISTE = V.NOMI_VISTE;

const perId = (id) => document.getElementById(id);
const token = document.querySelector('meta[name="jarvis-token"]')?.getAttribute('content') || '';
const largo = window.matchMedia('(min-width: 1100px)');

const nodi = {
  barra: perId('barra'),
  contenuto: perId('contenuto'),
  chat: perId('chat-messaggi'),
  chatTesto: perId('chat-testo'),
  chatInvia: perId('chat-invia'),
  chatErrore: perId('chat-errore'),
  chatAiuto: perId('chat-aiuto'),
  striscia: perId('striscia'),
};

const stato = {
  dati: null,          // l'ultima risposta di /api/tutto
  impronta: '',        // per capire se è cambiato qualcosa
  scarto: 0,           // orologio del server meno orologio della pagina
  vista: 'oggi',
  parametro: '',       // quello che segue la vista nell'indirizzo: #persone/<nome>, #task/<id>…
  ui: { ...V.uiVuota(), aperti: new Set() },
  html: { barra: null, contenuto: null, chat: null },
  bersaglio: null,     // id dell'elemento da portare in vista al prossimo disegno
  bersaglioFino: 0,    // fino a quando cercarlo, se non c'è ancora
  chatInFondo: true,   // al prossimo disegno la chat va in fondo comunque
  richiestaScheda: 0,
  frase: null,         // { vista, chiave } della frase in cima a Oggi all'ultimo disegno
  fraseDaMostrare: false, // la frase è cambiata mentre la pagina era nascosta: si fa vedere al ritorno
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
let inVolo = null;
let inCoda = null;

function programma() {
  clearTimeout(orologio);
  orologio = setTimeout(aggiorna, document.hidden ? OGNI_NASCOSTA : OGNI_VISIBILE);
}

async function unGiro() {
  try {
    accogli(await api('/api/tutto', undefined, 10000));
    segnala(null);
  } catch (e) {
    segnala(e);
  }
}

// Chiede i dati. Chi aspetta la promessa riceve sempre dati chiesti DOPO la sua chiamata: se una
// richiesta è già in viaggio se ne mette in coda un'altra (una sola, per tutti).
function aggiorna() {
  clearTimeout(orologio);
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
  if (!errore) {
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
  riordinaUi();
  document.documentElement.style.setProperty('--accento', V.coloreSicuro(dati.accento));
  document.documentElement.style.setProperty('--su-accento', V.testoSu(dati.accento));
  if (typeof dati.nome === 'string' && dati.nome) document.title = dati.nome;
  // La modalità sul <body> (per la riga colorata in cima) e la riga d'aiuto della chat, che cambia senza SBK.
  document.body.dataset.modo = V.modoDi(dati);
  const aiuto = V.aiutoChat(dati);
  if (nodi.chatAiuto && nodi.chatAiuto.textContent !== aiuto) nodi.chatAiuto.textContent = aiuto;
  disegna();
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

function disegna() {
  if (!stato.dati) return;
  const ora = adesso();
  const vistaCentro = stato.vista === 'chat' ? 'oggi' : stato.vista;
  const vistaBarra = stato.vista === 'chat' && largo.matches ? 'oggi' : stato.vista;
  applica('barra', nodi.barra, V.barra(stato.dati, ora, vistaBarra, stato.ui));
  if (applica('contenuto', nodi.contenuto, V.vista(vistaCentro, stato.dati, ora, stato.ui))) guardaFrase(vistaCentro);

  const htmlChat = V.vistaChat(stato.dati, ora);
  if (htmlChat !== stato.html.chat) {
    const scatola = nodi.chat;
    const eraInFondo = stato.chatInFondo || scatola.scrollHeight - scatola.scrollTop - scatola.clientHeight < 48;
    applica('chat', scatola, htmlChat);
    if (eraInFondo) scatola.scrollTop = scatola.scrollHeight;
    stato.chatInFondo = false;
  }
  cercaBersaglio();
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
  // la fonte cliccata nel riquadro in basso a sinistra: la sua scheda guidata
  stato.ui.fonte = vista === 'fonti' ? parametro : '';
  if (vista === 'fonti' && parametro) stato.bersaglio = V.idDom('fonte', parametro);

  stato.bersaglioFino = Date.now() + 8000;
  if (cambiata && !stato.bersaglio) nodi.contenuto.scrollTop = 0;
  disegna();
  if (vista === 'chat') {
    nodi.chat.scrollTop = nodi.chat.scrollHeight;
    if (!primaVolta && !largo.matches) nodi.chatTesto.focus({ preventScroll: true });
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
  if (!testo || stato.ui.inCorso.chat) return;
  stato.ui.inCorso.chat = true;
  nodi.chatInvia.disabled = true;
  mostraErroreChat('');
  try {
    await api('/api/messaggio', { testo });
    if (nodi.chatTesto.value === scritto) nodi.chatTesto.value = '';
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

function alClic(evento) {
  const bersaglio = evento.target instanceof Element ? evento.target.closest('[data-azione]') : null;
  if (!bersaglio || bersaglio.disabled) return;
  const azione = bersaglio.dataset.azione;
  const id = bersaglio.dataset.id || '';
  switch (azione) {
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
    default:
      break;
  }
}

function allaScrittura(evento) {
  const casella = evento.target;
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
  if (evento.key !== 'Enter' || evento.isComposing) return;
  const casella = evento.target;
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
nodi.chatInvia.addEventListener('click', inviaMessaggio);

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
largo.addEventListener('change', () => {
  disegna();
  nodi.chat.scrollTop = nodi.chat.scrollHeight;
});
setInterval(() => {
  if (!document.hidden) disegna();
}, OGNI_OROLOGIO);

cambiaVista(true);
aggiorna();
