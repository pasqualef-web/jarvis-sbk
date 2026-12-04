// La barra rapida: la finestrella che la scorciatoia apre sopra ogni programma (mac/Barra.swift) per scrivere o dettare
// all'assistente. È un'altra vista dello stesso pannello: stessa chat della pagina grande (quello che scrivi qui lo
// ritrovi lì, e viceversa), stesso token, stesse rotte (/api/tutto, /api/messaggio, /api/cervello). Nessuna rotta sua.
//
// Con l'app del Mac parla con il ponte `window.webkit.messageHandlers.barra`, che accetta solo poche richieste:
// «chiudi» (Esc), «apri» (porta la pagina grande a una sua vista: «Apri nell'assistente»), «altezza» (quanto è alta la
// barra, per adattare la finestrella), «ricarica» (il token non vale più). L'app le risponde solo da questa pagina,
// sulla porta dell'assistente. Lei dice alla pagina quando la barra si apre e si chiude (evento `assistente-barra`).
// Aperta in un browser normale (senza ponte), è una pagina come le altre: Esc non chiude niente.
//
// Il microfono è quello della chat grande (voce.js), con le stesse regole. Le funzioni pure in cima (lo scambio da
// mostrare, la riga del cervello) le provano le prove senza DOM; il resto lo provano in un WebKit vero
// (prove/barra-mac.test.mjs).

import { collegaVoce } from './voce.js';
import { etichetta } from './barra-regole.js';
import { appenaAcceso, coloreSicuro, modoDi, nomeAssistente, oraMessaggio, senzaSbk } from './viste.js';

/** Ogni quanto si richiedono i dati mentre si aspetta una risposta. */
export const OGNI_IN_ATTESA = 1200;
/** Ogni quanto con la barra aperta e niente in corso. */
export const OGNI_APERTA = 5000;
/** All'apertura si mostra l'ultimo scambio solo se è di questa mezz'ora: se no la barra parte pulita. */
export const RECENTE_MS = 30 * 60000;
/** Al massimo tanti messaggi nella barra: il resto sta nella chat grande. */
export const MASSIMO_MESSAGGI = 12;
/** La finestrella non va oltre: il resto scorre dentro la zona della risposta. */
export const ALTEZZA_MASSIMA = 640;

const testo = (v) => (typeof v === 'string' ? v : '');
/** Quante immagini ha un messaggio (mandate dalla chat grande: le miniature restano lì, qui se ne dice il numero). */
const quanteImmagini = (m) => (Array.isArray(m?.immagini) ? m.immagini.length : 0);

/** Il testo di un messaggio nella barra: le parole, e le immagini dette a parole. */
export function testoDelMessaggio(m) {
  const n = quanteImmagini(m);
  const immagini = n === 1 ? '(un\'immagine)' : n > 1 ? `(${n} immagini)` : '';
  return [testo(m?.testo), immagini].filter(Boolean).join(' ');
}

// ───────────────────────────── le regole, senza DOM ─────────────────────────────

/**
 * I messaggi da mostrare nella barra. Con `dal` (l'ordine del messaggio mandato da qui) si parte da quel messaggio;
 * senza, dall'ultimo messaggio tuo, purché la chat si sia mossa nell'ultima mezz'ora. Al massimo MASSIMO_MESSAGGI.
 */
export function scambioDaMostrare(chat, { dal = '', adesso = Date.now() } = {}) {
  const tutti = Array.isArray(chat) ? chat.filter((m) => m && typeof m === 'object' && testoDelMessaggio(m) !== '') : [];
  if (!tutti.length) return [];
  let inizio = dal ? tutti.findIndex((m) => m.da === 'tu' && m.ordine === dal) : -1;
  if (inizio < 0) {
    const ultimo = Date.parse(testo(tutti.at(-1).quando));
    if (Number.isFinite(ultimo) && adesso - ultimo > RECENTE_MS) return [];
    inizio = tutti.findLastIndex((m) => m.da === 'tu');
    if (inizio < 0) inizio = tutti.length - 1;
  }
  return tutti.slice(inizio).slice(-MASSIMO_MESSAGGI);
}

/** Sta pensando: c'è un ordine aperto e nella barra c'è una tua domanda. */
export function pensa(dati, scambio) {
  return (Number(dati?.ordini?.aperti) || 0) > 0 && scambio.some((m) => m.da === 'tu');
}

/**
 * La riga sul cervello, quando conta: spento (con il tasto per accenderlo, nell'assistente installato) o acceso ma
 * fermo. Null quando è acceso e prende gli ordini, o quando il server non lo dice.
 */
export function rigaCervello(dati, adesso = Date.now()) {
  const c = dati?.cervello;
  if (!c || typeof c !== 'object') return null;
  if (c.acceso === true) {
    const breve = testo(c.fermo?.breve);
    if (breve) return { testo: `Il cervello è acceso ma fermo: ${breve}.`, accendi: false };
    // acceso ma non ancora partito: Claude Code aspetta, nella sua finestra, le risposte alle domande della prima volta
    // (nei primi secondi dopo il clic il segno manca sempre, anche senza domande: si dice solo che si sta accendendo)
    if (c.vivo === false && appenaAcceso(c, adesso)) return { testo: 'Il cervello si sta accendendo.', accendi: false };
    if (c.vivo === false) return { testo: 'Il cervello si sta accendendo: rispondi alle sue domande nella sua finestra («Yes, I trust this folder»: freccia giù, poi Invio).', accendi: false };
    return null;
  }
  const installato = Boolean(dati?.installato && typeof dati.installato === 'object');
  const cosa = senzaSbk(dati)
    ? 'Il cervello è spento: è lui che risponde, accendilo e ti rispondo qui.'
    : 'Il cervello è spento: rispondo solo dalla memoria (chi è…, chi sa cosa su…). Per il resto accendilo.';
  const come = installato ? '' : ' Si accende dal terminale: «node avvia.mjs --cervello».';
  const problema = testo(c.problema?.testo);
  return { testo: cosa + come + (problema ? ` L'ultima volta: ${problema}` : ''), accendi: installato };
}

/** La riga dei tasti in fondo: Invio, Esc e la scorciatoia che apre e chiude la barra (se si sa). */
export function rigaTasti(dati, conPonte) {
  const b = dati?.barra;
  const scorciatoia = b && typeof b === 'object' && b.acceso === true && b.scorciatoia ? etichetta(b.scorciatoia) : '';
  return ['Invio manda', 'Maiusc+Invio va a capo', conPonte ? 'Esc chiude' : '', scorciatoia ? `${scorciatoia} apre e chiude` : '']
    .filter(Boolean).join(' · ');
}

// ───────────────────────────── nella pagina ─────────────────────────────

class ErroreBarra extends Error {
  constructor(frase, codice = 0) {
    super(frase);
    this.codice = codice;
  }
}

/**
 * Accende la barra nella pagina. `finestra` e `documento` sono quelli veri; le prove nel WebKit vero li usano così come
 * sono. Torna qualche comando per le prove (`stato`, `aggiorna`).
 */
export function avviaBarra({ finestra = globalThis.window, documento = globalThis.document } = {}) {
  const perId = (id) => documento.getElementById(id);
  const nodi = {
    br: perId('br'),
    campo: perId('br-testo'),
    etichetta: perId('br-etichetta'),
    invia: perId('br-invia'),
    errore: perId('br-errore'),
    risposte: perId('br-risposte'),
    cervello: perId('br-cervello'),
    cervelloTesto: perId('br-cervello-testo'),
    accendi: perId('br-accendi'),
    tasti: perId('br-tasti'),
    apri: perId('br-apri'),
  };
  const token = documento.querySelector('meta[name="jarvis-token"]')?.getAttribute('content') || '';
  const ponte = finestra.webkit?.messageHandlers?.barra;
  const conPonte = Boolean(ponte && typeof ponte.postMessage === 'function');

  const stato = {
    dati: null,
    aperta: conPonte ? false : !documento.hidden,
    dal: '',          // l'ordine del messaggio mandato da qui, finché la barra resta aperta
    inVolo: false,
    impronta: '',
    altezza: 0,
    esito: '',        // la frase del server dopo «Accendi il cervello»
  };
  let orologio = null;
  let giro = null;

  function chiedi(corpo) {
    if (!conPonte) return Promise.resolve(null);
    try {
      return Promise.resolve(ponte.postMessage(corpo)).catch(() => null);
    } catch {
      return Promise.resolve(null);
    }
  }

  async function api(percorso, corpo) {
    const opzioni = {
      method: corpo === undefined ? 'GET' : 'POST',
      headers: { 'X-Jarvis-Token': token, Accept: 'application/json' },
      cache: 'no-store',
      credentials: 'same-origin',
      signal: AbortSignal.timeout(15000),
    };
    if (corpo !== undefined) {
      opzioni.headers['Content-Type'] = 'application/json';
      opzioni.body = JSON.stringify(corpo);
    }
    let risposta;
    try {
      risposta = await finestra.fetch(percorso, opzioni);
    } catch {
      throw new ErroreBarra('L\'assistente non risponde: riprova fra un momento.');
    }
    let json = null;
    try {
      json = await risposta.json();
    } catch {
      json = null;
    }
    if (!risposta.ok) {
      // il pannello si è riacceso: il token è nuovo, la barra si ricarica da sola
      if (risposta.status === 403 && /permesso/i.test(testo(json?.errore))) chiedi({ cosa: 'ricarica' });
      throw new ErroreBarra(testo(json?.errore) || `Non ha funzionato (errore ${risposta.status}).`, risposta.status);
    }
    return json;
  }

  function mostraErrore(frase) {
    nodi.errore.textContent = frase;
    nodi.errore.hidden = !frase;
    misura();
  }

  // ── l'aspetto della persona: tema, colore, nome ──
  function applicaAspetto(dati) {
    const colori = dati?.aspetto?.colori ?? { accento: dati?.accento, tema: 'scuro' };
    const radice = documento.documentElement;
    radice.dataset.tema = colori.tema === 'chiaro' ? 'chiaro' : 'scuro';
    radice.style.setProperty('--accento', coloreSicuro(colori.accento));
    if (colori.suAccento) radice.style.setProperty('--su-accento', coloreSicuro(colori.suAccento, '#06130b'));
    // la riga colorata dei dati veri, come nella pagina grande
    documento.body.dataset.modo = modoDi(dati);
    const nome = nomeAssistente(dati);
    if (documento.title !== nome) documento.title = nome;
    nodi.etichetta.textContent = `Scrivi a ${nome}`;
    nodi.campo.placeholder = `Scrivi a ${nome}…`;
    return nome;
  }

  // ── disegno ──
  function messaggioNodo(m, nome, adesso) {
    const li = documento.createElement('li');
    const chi = m.da === 'tu' ? 'tu' : m.da === 'sistema' ? 'sistema' : 'jarvis';
    li.className = `messaggio da-${chi}`;
    const lettori = documento.createElement('span');
    lettori.className = 'solo-lettori';
    lettori.textContent = chi === 'tu' ? 'Tu:' : chi === 'sistema' ? '' : `${nome}:`;
    const fumetto = documento.createElement('div');
    fumetto.className = chi === 'sistema' ? 'br-sistema' : 'fumetto';
    const p = documento.createElement('p');
    p.className = 'messaggio-testo';
    p.textContent = testoDelMessaggio(m);
    fumetto.appendChild(p);
    li.append(lettori, fumetto);
    if (m.quando) {
      const ora = documento.createElement('time');
      ora.className = 'messaggio-ora num';
      ora.dateTime = m.quando;
      ora.textContent = oraMessaggio(m.quando, adesso);
      li.appendChild(ora);
    }
    return li;
  }

  function disegna() {
    const dati = stato.dati;
    if (!dati) return;
    const nome = applicaAspetto(dati);
    const adesso = Date.parse(testo(dati.adesso)) || Date.now();
    const scambio = scambioDaMostrare(dati.chat, { dal: stato.dal, adesso });
    const lavora = pensa(dati, scambio);
    const riga = rigaCervello(dati);
    const impronta = JSON.stringify([scambio.map((m) => [m.id, testoDelMessaggio(m)]), lavora, riga, stato.esito, nome]);
    if (impronta !== stato.impronta) {
      stato.impronta = impronta;
      const elenco = documento.createElement('ol');
      elenco.className = 'messaggi br-messaggi';
      for (const m of scambio) elenco.appendChild(messaggioNodo(m, nome, adesso));
      if (lavora) {
        const li = documento.createElement('li');
        li.className = 'messaggio da-jarvis lavora';
        li.id = 'br-pensa';
        const f = documento.createElement('div');
        f.className = 'fumetto';
        const puntini = documento.createElement('span');
        puntini.className = 'puntini';
        puntini.setAttribute('aria-hidden', 'true');
        puntini.append(documento.createElement('i'), documento.createElement('i'), documento.createElement('i'));
        const frase = documento.createElement('span');
        frase.textContent = 'Sto pensando…';
        f.append(puntini, frase);
        li.appendChild(f);
        elenco.appendChild(li);
      }
      nodi.risposte.replaceChildren(...(scambio.length || lavora ? [elenco] : []));
      nodi.risposte.hidden = !(scambio.length || lavora);
      nodi.risposte.scrollTop = nodi.risposte.scrollHeight;
      nodi.cervello.hidden = !riga && !stato.esito;
      nodi.cervelloTesto.textContent = stato.esito || riga?.testo || '';
      nodi.accendi.hidden = !riga?.accendi || Boolean(stato.esito);
    }
    const tasti = rigaTasti(dati, conPonte);
    if (nodi.tasti.textContent !== tasti) nodi.tasti.textContent = tasti;
    misura();
  }

  // ── l'altezza: la finestrella del Mac segue quella della barra ──
  function misura() {
    if (!conPonte || !nodi.br) return;
    const alta = Math.min(ALTEZZA_MASSIMA, Math.ceil(nodi.br.getBoundingClientRect().height));
    if (alta > 0 && alta !== stato.altezza) {
      stato.altezza = alta;
      chiedi({ cosa: 'altezza', valore: alta });
    }
  }

  // ── dati ──
  function inAttesa() {
    return stato.inVolo || pensa(stato.dati, scambioDaMostrare(stato.dati?.chat, { dal: stato.dal }));
  }

  function programma() {
    clearTimeout(orologio);
    if (!stato.aperta) return;
    orologio = setTimeout(aggiorna, inAttesa() ? OGNI_IN_ATTESA : OGNI_APERTA);
  }

  async function unGiro() {
    try {
      stato.dati = await api('/api/tutto');
      if (!stato.inVolo && nodi.errore.textContent && !/non è partito/.test(nodi.errore.textContent)) mostraErrore('');
      disegna();
    } catch (e) {
      mostraErrore(e.message);
    }
  }

  function aggiorna() {
    clearTimeout(orologio);
    if (!giro) {
      giro = unGiro().finally(() => {
        giro = null;
        programma();
      });
    }
    return giro;
  }

  // ── mandare ──
  async function invia() {
    const scritto = nodi.campo.value;
    const messaggio = scritto.trim();
    if (!messaggio || stato.inVolo) return;
    stato.inVolo = true;
    nodi.invia.disabled = true;
    mostraErrore('');
    try {
      const r = await api('/api/messaggio', { testo: messaggio });
      if (nodi.campo.value === scritto) nodi.campo.value = '';
      adatta();
      if (typeof r?.ordine === 'string') stato.dal = r.ordine;
    } catch (e) {
      mostraErrore(`Il messaggio non è partito: ${e.message}`);
    }
    stato.inVolo = false;
    nodi.invia.disabled = false;
    await aggiorna();
  }

  async function accendiCervello() {
    nodi.accendi.disabled = true;
    try {
      const r = await api('/api/cervello', { azione: 'accendi' });
      stato.esito = testo(r?.messaggio);
      setTimeout(() => {
        stato.esito = '';
        disegna();
      }, 10000);
    } catch (e) {
      mostraErrore(e.message);
    }
    nodi.accendi.disabled = false;
    await aggiorna();
  }

  // il campo cresce con il testo, fino a quattro righe
  function adatta() {
    const c = nodi.campo;
    c.style.height = 'auto';
    c.style.height = `${Math.min(Math.max(c.scrollHeight, 24), 120)}px`;
    misura();
  }

  // ── aperta e chiusa ──
  function apri() {
    stato.aperta = true;
    stato.dal = '';
    stato.impronta = '';
    nodi.campo.focus({ preventScroll: true });
    nodi.campo.select?.();
    aggiorna();
  }

  function chiusa() {
    stato.aperta = false;
    stato.dal = '';
    clearTimeout(orologio);
    voce?.chiudi?.();
  }

  // ── eventi ──
  nodi.invia.addEventListener('click', invia);
  nodi.accendi.addEventListener('click', accendiCervello);
  nodi.campo.addEventListener('input', () => {
    adatta();
    if (nodi.errore.textContent) mostraErrore('');
  });
  // Invio manda (Maiusc+Invio va a capo); il microfono, se ascolta, prende Invio ed Esc prima (voce.js)
  nodi.campo.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
    e.preventDefault();
    invia();
  });
  // Esc chiude la barra, se il microfono non l'ha già preso per annullare il dettato
  documento.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || e.defaultPrevented || !conPonte) return;
    e.preventDefault();
    chiedi({ cosa: 'chiudi' });
  });
  nodi.apri.addEventListener('click', (e) => {
    if (!conPonte) return; // in un browser è un collegamento normale alla chat
    e.preventDefault();
    chiedi({ cosa: 'apri', dove: '#chat' });
  });
  finestra.addEventListener('assistente-barra', (e) => {
    const d = e?.detail;
    if (!d || typeof d !== 'object') return;
    if (d.cosa === 'mostrata') apri();
    else if (d.cosa === 'nascosta') chiusa();
  });
  if (!conPonte) {
    documento.addEventListener('visibilitychange', () => {
      if (documento.hidden) chiusa();
      else apri();
    });
  }
  if (typeof finestra.ResizeObserver === 'function' && nodi.br) new finestra.ResizeObserver(() => misura()).observe(nodi.br);

  const voce = collegaVoce({ finestra, documento, campo: nodi.campo, invia: nodi.invia, manda: invia });

  adatta();
  aggiorna();
  // l'app sa che la pagina è pronta: da qui in poi la barra si può aprire
  chiedi({ cosa: 'pronta' });
  return { stato, aggiorna, invia };
}

if (typeof window !== 'undefined' && typeof document !== 'undefined' && document.getElementById('br')) avviaBarra();
