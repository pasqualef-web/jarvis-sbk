// La voce nella chat: il tasto del microfono accanto a «Invia», la riga «Ti ascolto…» e la trascrizione nel campo.
//
// Due strade per trascrivere, con la stessa pagina:
// - nell'assistente installato sul Mac, il ponte della finestra (mac/Avviatore.swift): la pagina chiede «stato»,
//   «ascolta», «ferma» e «annulla» a `window.webkit.messageHandlers.voce`, il programma rimanda il testo parziale e
//   quello finale con l'evento `assistente-voce`. Riconosce con il framework Speech di Apple: sul computer quando il Mac
//   lo permette per la lingua, se no con il servizio di dettatura di Apple (e la pagina lo dice prima del primo uso);
// - altrove (la pagina aperta in un browser normale) il riconoscimento del browser, se c'è (SpeechRecognition): la
//   voce passa dal servizio del browser, e la pagina lo dice. Se non c'è niente il tasto non compare. Nella finestra
//   dell'assistente per Windows (WebView2) il riconoscimento del browser non c'è: niente tasto.
//
// Quello che esce dalla trascrizione è testo nel campo, come se la persona l'avesse scritto, e parte con la stessa
// funzione di Invio (stesso token, stesse regole). Un clic sul microfono: detti, il testo resta nel campo da rileggere
// e si manda con Invio; un altro clic, o qualche secondo di silenzio, smette di ascoltare. Tenuto premuto (o ⌥M sul
// Mac, Alt+M altrove): ascolta finché è premuto e al rilascio manda. Esc annulla senza scrivere né mandare niente.
// L'audio non passa mai dalla pagina e non si salva da nessuna parte.
//
// Le regole (creaVoce) non toccano il DOM: le prove le guidano con un ponte finto e un campo finto. collegaVoce mette il
// tasto e le righe nella chat e passa gli eventi alle regole.

/** Oltre questo tempo il tasto è «tenuto premuto»: al rilascio si manda. */
export const TENUTO_MS = 400;
/** Con un clic: dopo le ultime parole, tanto silenzio e si smette di ascoltare. */
export const SILENZIO_MS = 4000;
/** Con un clic: se all'inizio non si dice niente, si smette dopo questo tempo. */
export const SILENZIO_INIZIO_MS = 8000;
/** Dopo «ferma», quanto si aspetta il testo finale prima di chiudere con quello che c'è. */
export const ATTESA_FINALE_MS = 2500;
/** Al massimo un minuto di ascolto per volta (il servizio di Apple non va oltre). */
export const MASSIMO_MS = 60000;
/** Quanto resta la riga «Annullato…». */
const RIGA_BREVE_MS = 3000;
const MASSIMO_TESTO = 2000;

const TEMPI_VERI = {
  dopo: (fn, ms) => setTimeout(fn, ms),
  togli: (id) => clearTimeout(id),
};

// ───────────────────────────── lingua e testo ─────────────────────────────

const REGIONI = { it: 'it-IT', en: 'en-US', fr: 'fr-FR', de: 'de-DE', es: 'es-ES', pt: 'pt-PT', nl: 'nl-NL' };
const NOMI_LINGUE = { it: 'l\'italiano', en: 'l\'inglese', fr: 'il francese', de: 'il tedesco', es: 'lo spagnolo', pt: 'il portoghese', nl: 'l\'olandese' };

/** La lingua del riconoscimento: quella della pagina (`<html lang>`), nella forma «it-IT». Di serie l'italiano. */
export function linguaDellaVoce(lang) {
  const m = /^([a-z]{2,3})(?:[-_]([a-z]{2}))?$/i.exec(String(lang ?? '').trim());
  if (!m) return 'it-IT';
  const base = m[1].toLowerCase();
  return m[2] ? `${base}-${m[2].toUpperCase()}` : REGIONI[base] ?? base;
}

function nomeLingua(lingua) {
  return NOMI_LINGUE[String(lingua).slice(0, 2)] ?? 'questa lingua';
}

const pulito = (t) => String(t ?? '').replace(/\s+/g, ' ').trim().slice(0, MASSIMO_TESTO);
// per confrontare due trascrizioni senza badare a maiuscole e punteggiatura
const semplice = (t) => pulito(t).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** Quello che si è detto finora: i pezzi chiusi e quello in corso. */
export function nuovoDetto() {
  return { pezzi: [], corrente: '' };
}

/**
 * Aggiunge un risultato del riconoscimento. Il testo di un risultato è tutto il pezzo in corso; un pezzo `chiuso` (dopo
 * una pausa il riconoscimento del Mac ricomincia da capo) resta e il prossimo gli va dietro. Se invece il
 * riconoscimento ridà tutto da capo (il testo comincia con i pezzi già chiusi), i pezzi non si ripetono; e se ridà
 * l'ultimo pezzo tale e quale (alla fine, dopo una pausa), quello prende il suo posto.
 */
export function aggiungiDetto(detto, { testo, chiuso = false } = {}) {
  const t = pulito(testo);
  let pezzi = detto.pezzi;
  const tutti = semplice(pezzi.join(' '));
  const ultimo = semplice(pezzi.at(-1) ?? '');
  const ora = semplice(t);
  if (tutti && (ora === tutti || ora.startsWith(`${tutti} `))) pezzi = [];
  else if (ultimo && ora === ultimo) pezzi = pezzi.slice(0, -1);
  if (chiuso) return { pezzi: t ? [...pezzi, t] : pezzi, corrente: '' };
  return { pezzi, corrente: t };
}

export function testoDetto(detto) {
  return pulito([...detto.pezzi, detto.corrente].filter(Boolean).join(' '));
}

/** Il campo con il dettato: dopo quello che c'era già, con uno spazio in mezzo. */
export function nelCampo(prima, detto) {
  const p = String(prima ?? '');
  if (!detto) return p;
  const spazio = p && !/\s$/.test(p) ? ' ' : '';
  return (p + spazio + detto).slice(0, MASSIMO_TESTO);
}

// ───────────────────────────── le frasi ─────────────────────────────

/** Cosa dire quando qualcosa non va, con dove si rimette a posto. */
export function fraseErrore(errore, { tipo = 'nativo', app = 'Assistente AI', lingua = 'it-IT', codice = '' } = {}) {
  const nativo = tipo === 'nativo';
  switch (errore) {
    case 'permesso-microfono':
      return nativo
        ? `Il Mac non dà il microfono a «${app}». Se vuoi parlare all'assistente, lo riaccendi in Impostazioni di sistema › Privacy e sicurezza › Microfono.`
        : 'Il browser non dà il microfono a questa pagina. Se vuoi parlare all\'assistente, lo riaccendi nelle impostazioni del sito, nel browser.';
    case 'permesso-riconoscimento':
      return nativo
        ? `Il Mac non dà il riconoscimento vocale a «${app}». Se vuoi parlare all'assistente, lo riaccendi in Impostazioni di sistema › Privacy e sicurezza › Riconoscimento vocale.`
        : 'Il browser non permette il riconoscimento vocale a questa pagina: si riaccende nelle impostazioni del browser.';
    case 'spento':
      return 'Il riconoscimento vocale del Mac è spento: si accende in Impostazioni di sistema › Tastiera › Dettatura.';
    case 'lingua':
      return `Il riconoscimento vocale non c'è per ${nomeLingua(lingua)}.`;
    case 'non-disponibile':
      return nativo
        ? 'Il riconoscimento vocale adesso non risponde (quando passa da Apple serve la rete): riprova fra poco.'
        : 'Il servizio di riconoscimento del browser non risponde: riprova fra poco.';
    case 'microfono':
      return nativo
        ? 'Non trovo un microfono acceso: controlla in Impostazioni di sistema › Suono › Ingresso.'
        : 'Non trovo un microfono: controlla che ce ne sia uno collegato.';
    case 'niente':
      return 'Non ho sentito niente: riprova, parlando vicino al microfono.';
    default:
      return `Non sono riuscito a trascrivere${codice ? ` (${codice})` : ''}: riprova.`;
  }
}

/** La riga che dice da dove passa la voce, prima del primo uso: vuota se resta sul computer. */
export function notaServizio(info, tipo, lingua) {
  if (!info) return '';
  if (tipo === 'browser') return 'In questo browser la voce passa dal servizio di riconoscimento del browser.';
  if (info.sulComputer) return '';
  return `Per ${nomeLingua(lingua)} questo Mac non riconosce la voce sul computer: passa dal servizio di dettatura di Apple. Non la salvo da nessuna parte.`;
}

/** Il tasto della scorciatoia, scritto come lo legge chi usa quel computer. */
export const scorciatoia = (mac) => (mac ? '⌥M' : 'Alt+M');

/** La riga d'aiuto sotto il campo, quando il microfono c'è. */
export function rigaAiuto(mac) {
  return `Microfono: un clic e detti, poi rileggi e premi Invio · tenuto premuto (o ${scorciatoia(mac)}) detti e al rilascio mando · Esc annulla`;
}

// ───────────────────────────── le regole ─────────────────────────────

/**
 * Le regole del microfono, senza DOM. `motore` è il ponte (nativo o del browser, stessa forma: stato, ascolta, ferma,
 * annulla; gli eventi arrivano a `evento`), `campo` la casella della chat (value, readOnly, focus), `manda` la funzione
 * di Invio. `suCambio` riceve la vista (vedi `vista()`) a ogni cambio.
 */
export function creaVoce({ motore, campo, manda, lingua = 'it-IT', mac = false, tempi = TEMPI_VERI, suCambio = () => {} }) {
  const s = {
    info: null,        // da «stato»: disponibile, sulComputer, microfono, riconoscimento, app
    fase: 'spento',    // spento → avvio → ascolto → chiusura → spento
    modo: null,        // premuto (appena premuto), clic, tenuto
    sessione: 0,
    prima: '',         // il testo che c'era nel campo prima di parlare: Esc lo rimette
    detto: nuovoDetto(),
    daMandare: false,
    fermaDopoAvvio: false,
    scaduto: false,    // smesso perché è passato il minuto: lo si dice, e il rilascio del tasto non manda
    premuto: null,     // { azione: 'avvia' | 'ferma' } mentre il tasto è giù
    negato: '',        // permesso-microfono | permesso-riconoscimento, se il sistema ha detto di no
    riga: '',
    rigaErrore: false,
    timer: {},
  };
  const tipo = motore.tipo;

  function togli(nome) {
    if (s.timer[nome] != null) tempi.togli(s.timer[nome]);
    delete s.timer[nome];
  }
  function metti(nome, ms, fn) {
    togli(nome);
    s.timer[nome] = tempi.dopo(() => {
      delete s.timer[nome];
      fn();
    }, ms);
  }
  function togliTutti() {
    for (const nome of Object.keys(s.timer)) togli(nome);
  }

  function rigaDellaFase() {
    if (s.fase === 'avvio') {
      const daChiedere = s.info && (s.info.microfono === 'da-chiedere' || s.info.riconoscimento === 'da-chiedere');
      return daChiedere && tipo === 'nativo'
        ? 'Accendo il microfono… Se il Mac te lo chiede, permetti il microfono e il riconoscimento vocale. Esc annulla.'
        : 'Accendo il microfono… Esc annulla.';
    }
    if (s.fase === 'chiusura') return 'Un attimo, finisco di scrivere…';
    if (s.modo === 'clic') return 'Ti ascolto… Quando hai finito, clic sul microfono (o qualche secondo di silenzio). Esc annulla.';
    if (s.modo === 'tenuto') return 'Ti ascolto… Lascia il tasto e lo mando. Esc annulla.';
    return 'Ti ascolto…';
  }

  /** Quello che la pagina deve mostrare adesso. */
  function vista() {
    const pronto = Boolean(s.info);
    const ascolta = s.fase !== 'spento';
    const opzioni = { tipo, app: s.info?.app, lingua };
    let titolo = `Detta a voce: un clic e parli, poi rileggi e premi Invio. Tenuto premuto (o ${scorciatoia(mac)}), al rilascio lo mando.`;
    if (pronto && tipo === 'nativo' && s.info.sulComputer) titolo += ' La voce resta su questo Mac.';
    if (s.negato) titolo = fraseErrore(s.negato, opzioni);
    if (ascolta) titolo = 'Smetti di ascoltare (Esc annulla)';
    return {
      visibile: pronto,
      ascolta,
      fase: s.fase,
      modo: s.modo,
      negato: Boolean(s.negato) && !ascolta,
      etichetta: ascolta ? 'Smetti di ascoltare' : s.negato ? 'Detta a voce: il microfono non è permesso' : 'Detta a voce',
      titolo,
      riga: ascolta ? rigaDellaFase() : s.riga,
      rigaErrore: !ascolta && s.rigaErrore,
      nota: pronto ? notaServizio(s.info, tipo, lingua) : '',
      aiuto: pronto ? rigaAiuto(mac) : '',
    };
  }

  const cambia = () => suCambio(vista());

  function mettiRiga(testo, { errore = false, breve = false } = {}) {
    togli('riga');
    s.riga = testo;
    s.rigaErrore = errore;
    if (breve) {
      metti('riga', RIGA_BREVE_MS, () => {
        s.riga = '';
        cambia();
      });
    }
  }

  function cursoreInFondo() {
    try {
      campo.focus?.({ preventScroll: true });
      const n = String(campo.value ?? '').length;
      campo.setSelectionRange?.(n, n);
    } catch {
      // un campo che non si lascia mettere il cursore: pazienza
    }
  }

  function silenzio(ms) {
    if (s.modo !== 'clic' || s.fase !== 'ascolto') return;
    metti('silenzio', ms, () => ferma());
  }

  async function prepara() {
    let info = null;
    try {
      info = await motore.stato(lingua);
    } catch {
      info = null;
    }
    s.info = info && info.disponibile === true ? { ...info, app: typeof info.app === 'string' && info.app ? info.app : 'Assistente AI' } : null;
    if (s.info?.microfono === 'no') s.negato = 'permesso-microfono';
    else if (s.info?.riconoscimento === 'no') s.negato = 'permesso-riconoscimento';
    cambia();
    return vista();
  }

  async function avvia(modo) {
    if (!s.info || s.fase !== 'spento') return;
    s.sessione += 1;
    const mia = s.sessione;
    s.fase = 'avvio';
    s.modo = modo;
    s.prima = String(campo.value ?? '');
    s.detto = nuovoDetto();
    s.daMandare = false;
    s.fermaDopoAvvio = false;
    s.scaduto = false;
    mettiRiga('');
    campo.readOnly = true;
    metti('massimo', MASSIMO_MS, () => {
      if (s.fase === 'avvio') {
        annulla({ riga: 'Il microfono non si è acceso in tempo: riprova.', errore: true });
        return;
      }
      s.scaduto = true;
      s.premuto = null;
      s.daMandare = false;
      ferma();
    });
    cambia();
    let r;
    try {
      r = await motore.ascolta({ lingua, sessione: mia });
    } catch {
      r = { ok: false, errore: 'riconoscimento' };
    }
    // annullato (o già un'altra sessione) mentre il microfono si accendeva
    if (mia !== s.sessione || s.fase !== 'avvio') {
      if (r?.ok) motore.annulla(mia);
      return;
    }
    if (!r || r.ok !== true) {
      finisci({ errore: typeof r?.errore === 'string' ? r.errore : 'riconoscimento' });
      return;
    }
    if (typeof r.sulComputer === 'boolean') s.info = { ...s.info, sulComputer: r.sulComputer };
    s.negato = '';
    s.fase = 'ascolto';
    silenzio(SILENZIO_INIZIO_MS);
    cambia();
    if (s.fermaDopoAvvio) ferma();
  }

  function ferma() {
    if (s.fase === 'avvio') {
      s.fermaDopoAvvio = true;
      return;
    }
    if (s.fase !== 'ascolto') return;
    s.fase = 'chiusura';
    togli('silenzio');
    togli('massimo');
    motore.ferma(s.sessione);
    metti('finale', ATTESA_FINALE_MS, () => finisci());
    cambia();
  }

  function finisci({ errore = '', codice = '' } = {}) {
    if (s.fase === 'spento') return;
    togliTutti();
    const mandare = s.daMandare && !errore;
    const scaduto = s.scaduto;
    s.scaduto = false;
    s.fase = 'spento';
    s.modo = null;
    s.daMandare = false;
    s.premuto = null;
    campo.readOnly = false;
    const testo = testoDetto(s.detto);
    if (errore && !(errore === 'niente' && testo)) {
      if (errore.startsWith('permesso-')) s.negato = errore;
      mettiRiga(fraseErrore(errore, { tipo, app: s.info?.app, lingua, codice }), { errore: true });
    } else if (!testo) {
      mettiRiga(fraseErrore('niente'), { errore: true });
    } else if (scaduto) {
      mettiRiga('Un minuto al massimo: ho smesso di ascoltare. Rileggi e premi Invio.');
    } else {
      mettiRiga('');
    }
    cambia();
    cursoreInFondo();
    if (mandare && testo) manda();
  }

  function evento(e) {
    if (!e || typeof e !== 'object' || e.sessione !== s.sessione || s.fase === 'spento') return;
    if (e.tipo === 'testo') {
      s.detto = aggiungiDetto(s.detto, e);
      campo.value = nelCampo(s.prima, testoDetto(s.detto));
      if (s.fase === 'chiusura' && e.finale === true) {
        finisci();
        return;
      }
      silenzio(SILENZIO_MS);
      return;
    }
    if (e.tipo === 'errore') {
      finisci({ errore: typeof e.errore === 'string' ? e.errore : 'riconoscimento', codice: typeof e.codice === 'string' ? e.codice : '' });
      return;
    }
    if (e.tipo === 'fine') finisci();
  }

  /**
   * Il tasto va giù (o la scorciatoia): da spento comincia ad ascoltare. Mentre ascolta smette: dopo un clic, e anche se
   * il rilascio di un tasto tenuto premuto si è perso (allora senza mandare).
   */
  function premi() {
    if (!s.info) return;
    if (s.fase === 'spento') {
      s.premuto = { azione: 'avvia' };
      metti('tenuto', TENUTO_MS, () => {
        if (s.premuto?.azione === 'avvia' && s.fase !== 'spento' && s.modo === 'premuto') {
          s.modo = 'tenuto';
          cambia();
        }
      });
      avvia('premuto');
    } else {
      s.premuto = { azione: 'ferma' };
      s.daMandare = false;
      togli('tenuto');
      ferma();
    }
  }

  /**
   * Il tasto torna su. Tenuto premuto oltre TENUTO_MS: smette e manda. Un clic breve: continua ad ascoltare finché non
   * si clicca di nuovo o si sta in silenzio. `perde` (il tasto lasciato fuori dalla pagina): smette, ma non manda.
   */
  function lascia({ perde = false } = {}) {
    const p = s.premuto;
    s.premuto = null;
    togli('tenuto');
    if (!p || p.azione !== 'avvia' || s.fase === 'spento') return;
    if (s.fase === 'avvio') {
      // il microfono non è ancora acceso (per esempio il Mac sta chiedendo il permesso): diventa un clic
      s.modo = 'clic';
      cambia();
      return;
    }
    if (s.modo === 'tenuto') {
      // manda solo se stava ancora ascoltando: se aveva già smesso (il minuto, un clic), il testo resta da rileggere
      if (!perde && s.fase === 'ascolto') s.daMandare = true;
      ferma();
      return;
    }
    s.modo = 'clic';
    if (perde) {
      ferma();
      return;
    }
    silenzio(testoDetto(s.detto) ? SILENZIO_MS : SILENZIO_INIZIO_MS);
    cambia();
  }

  /** Il tasto attivato da tastiera (Spazio o Invio sul tasto): accende o spegne. */
  function clic() {
    if (!s.info) return;
    if (s.fase === 'spento') avvia('clic');
    else if (!(s.modo === 'tenuto' && s.premuto)) ferma();
  }

  /** Esc: smette senza scrivere né mandare niente, il campo torna com'era. Vero se c'era qualcosa da annullare. */
  function annulla({ riga = 'Annullato: non ho scritto né mandato niente.', errore = false } = {}) {
    if (s.fase === 'spento') return false;
    const vecchia = s.sessione;
    s.sessione += 1; // gli eventi che arrivano ancora non contano
    togliTutti();
    motore.annulla(vecchia);
    campo.value = s.prima;
    campo.readOnly = false;
    s.fase = 'spento';
    s.modo = null;
    s.daMandare = false;
    s.scaduto = false;
    s.premuto = null;
    mettiRiga(riga, { breve: !errore, errore });
    cambia();
    cursoreInFondo();
    return true;
  }

  /** Invio (o «Invia») mentre ascolta: smette e lascia il testo da rileggere. Vero se l'ha preso lui. */
  function invio() {
    if (s.fase === 'spento') return false;
    if (!(s.modo === 'tenuto' && s.premuto)) ferma();
    return true;
  }

  /** La persona scrive nel campo: la frase d'errore di prima non serve più. */
  function scrivendo() {
    if (s.fase !== 'spento' || !s.riga) return;
    mettiRiga('');
    cambia();
  }

  /** La pagina si nasconde o se ne va: il microfono si spegne; quello che hai già detto resta nel campo, non parte. */
  function chiudi() {
    if (s.fase === 'spento') return;
    if (s.fase === 'avvio') {
      annulla();
      return;
    }
    s.daMandare = false;
    s.premuto = null;
    togli('tenuto');
    ferma();
  }

  return {
    prepara, premi, lascia, clic, invio, scrivendo, evento, vista, chiudi,
    annulla: () => annulla(),
    get fase() {
      return s.fase;
    },
  };
}

// ───────────────────────────── i ponti ─────────────────────────────

/** Il ponte della finestra dell'assistente sul Mac, se c'è. */
export function ponteNativo(finestra) {
  const gestore = finestra?.webkit?.messageHandlers?.voce;
  if (!gestore || typeof gestore.postMessage !== 'function') return null;
  const ascoltatori = new Set();
  finestra.addEventListener?.('assistente-voce', (e) => {
    const d = e?.detail;
    if (d && typeof d === 'object') for (const f of ascoltatori) f(d);
  });
  const chiedi = async (corpo) => gestore.postMessage(corpo);
  const piano = (p) => p.catch(() => ({ ok: false }));
  return {
    tipo: 'nativo',
    stato: (lingua) => chiedi({ cosa: 'stato', lingua }),
    ascolta: ({ lingua, sessione }) => chiedi({ cosa: 'ascolta', lingua, sessione }),
    ferma: (sessione) => piano(chiedi({ cosa: 'ferma', sessione })),
    annulla: (sessione) => piano(chiedi({ cosa: 'annulla', sessione })),
    suEvento: (f) => ascoltatori.add(f),
  };
}

/** Vero nella finestra dell'assistente per Windows (WebView2): lì il riconoscimento del browser non c'è. */
export function dentroWebView2(finestra) {
  const marche = finestra?.navigator?.userAgentData?.brands;
  return Boolean(finestra?.chrome?.webview) || (Array.isArray(marche) && marche.some((m) => /WebView2/i.test(m?.brand ?? '')));
}

const ERRORI_BROWSER = {
  'not-allowed': 'permesso-microfono',
  'service-not-allowed': 'permesso-riconoscimento',
  'no-speech': 'niente',
  'audio-capture': 'microfono',
  network: 'non-disponibile',
  'language-not-supported': 'lingua',
  aborted: 'annullata',
};

/** Il riconoscimento del browser (SpeechRecognition), con la stessa forma del ponte nativo. Null se non c'è. */
export function ponteBrowser(finestra) {
  const Riconoscimento = finestra?.SpeechRecognition ?? finestra?.webkitSpeechRecognition;
  if (typeof Riconoscimento !== 'function' || dentroWebView2(finestra)) return null;
  const ascoltatori = new Set();
  const manda = (e) => {
    for (const f of ascoltatori) f(e);
  };
  let attivo = null;
  return {
    tipo: 'browser',
    async stato() {
      let microfono = 'da-chiedere';
      try {
        const p = await finestra.navigator.permissions.query({ name: 'microphone' });
        microfono = p.state === 'granted' ? 'si' : p.state === 'denied' ? 'no' : 'da-chiedere';
      } catch {
        // il browser non lo dice: lo si scopre al primo clic
      }
      return { disponibile: true, sulComputer: false, microfono, riconoscimento: 'si' };
    },
    ascolta({ lingua, sessione }) {
      return new Promise((risolvi) => {
        let partito = false;
        let r;
        try {
          r = new Riconoscimento();
        } catch {
          risolvi({ ok: false, errore: 'riconoscimento' });
          return;
        }
        r.lang = lingua;
        r.continuous = true;
        r.interimResults = true;
        r.maxAlternatives = 1;
        r.onstart = () => {
          partito = true;
          risolvi({ ok: true, sulComputer: false });
        };
        r.onresult = (ev) => {
          // nel browser ogni evento ha tutti i risultati della sessione: il testo è sempre tutto da capo
          let testo = '';
          for (let i = 0; i < ev.results.length; i += 1) testo += ` ${ev.results[i][0]?.transcript ?? ''}`;
          manda({ sessione, tipo: 'testo', testo, chiuso: false, finale: false });
        };
        r.onerror = (ev) => {
          const errore = ERRORI_BROWSER[ev?.error] ?? 'riconoscimento';
          if (!partito) risolvi({ ok: false, errore });
          else if (errore !== 'annullata') manda({ sessione, tipo: 'errore', errore });
        };
        r.onend = () => {
          if (attivo?.r === r) attivo = null;
          if (!partito) risolvi({ ok: false, errore: 'riconoscimento' });
          else manda({ sessione, tipo: 'fine' });
        };
        attivo = { r, sessione };
        try {
          r.start();
        } catch {
          attivo = null;
          risolvi({ ok: false, errore: 'riconoscimento' });
        }
      });
    },
    ferma(sessione) {
      if (attivo?.sessione === sessione) attivo.r.stop();
    },
    annulla(sessione) {
      if (attivo?.sessione === sessione) {
        const { r } = attivo;
        attivo = null;
        r.abort();
      }
    },
    suEvento: (f) => ascoltatori.add(f),
  };
}

/** Il ponte da usare: quello della finestra dell'assistente, se no quello del browser, se no nessuno. */
export function scegliMotore(finestra) {
  return ponteNativo(finestra) ?? ponteBrowser(finestra);
}

// ───────────────────────────── nella pagina ─────────────────────────────

const ICONA =
  '<svg class="icona" viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" ' +
  'stroke-linecap="round" stroke-linejoin="round" focusable="false" aria-hidden="true">' +
  '<rect x="7" y="2.5" width="6" height="10" rx="3"/><path d="M4.5 9.5a5.5 5.5 0 0 0 11 0"/><path d="M10 15v2.5"/>' +
  '<path class="voce-barra" d="M3.5 3.5l13 13"/></svg>';

const eScorciatoia = (e) => e.code === 'KeyM' && e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey;

function scrivibile(nodo) {
  if (!nodo) return false;
  if (nodo.isContentEditable) return true;
  return /^(INPUT|TEXTAREA|SELECT)$/.test(String(nodo.tagName ?? '').toUpperCase());
}

/**
 * Mette il microfono nella chat: il tasto accanto a «Invia», la riga «Ti ascolto…» sotto la casella, la riga che dice da
 * dove passa la voce e quella d'aiuto. Se non c'è un modo di trascrivere non mette niente e torna null.
 * `campo` è la casella della chat, `invia` il suo tasto, `manda` la funzione di Invio della pagina.
 */
export function collegaVoce({ finestra = globalThis.window, documento = globalThis.document, campo, invia, manda, tempi = TEMPI_VERI }) {
  if (!finestra || !documento || !campo || !invia?.parentNode) return null;
  const motore = scegliMotore(finestra);
  if (!motore) return null;
  const nav = finestra.navigator ?? {};
  const mac = /Mac|iPhone|iPad/.test(`${nav.platform ?? ''} ${nav.userAgent ?? ''}`);
  const lingua = linguaDellaVoce(documento.documentElement?.lang);

  const casella = invia.parentNode;
  const sotto = casella.parentNode;
  const tasto = documento.createElement('button');
  tasto.type = 'button';
  tasto.id = 'chat-voce';
  tasto.className = 'bottone-tondo bottone-voce';
  tasto.setAttribute('aria-pressed', 'false');
  tasto.hidden = true;
  tasto.innerHTML = ICONA;
  casella.insertBefore(tasto, invia);

  const riga = documento.createElement('p');
  riga.id = 'chat-voce-riga';
  riga.className = 'chat-voce-riga';
  riga.setAttribute('role', 'status');
  riga.setAttribute('aria-live', 'polite');
  riga.hidden = true;
  const nota = documento.createElement('p');
  nota.className = 'chat-voce-nota';
  nota.hidden = true;
  const aiuto = documento.createElement('p');
  aiuto.className = 'chat-aiuto chat-tasti chat-voce-aiuto';
  aiuto.hidden = true;
  if (sotto) {
    sotto.insertBefore(riga, casella.nextSibling);
    sotto.insertBefore(nota, riga.nextSibling);
    sotto.appendChild(aiuto);
  }

  function disegna(v) {
    tasto.hidden = !v.visibile;
    tasto.classList.toggle('in-ascolto', v.ascolta);
    tasto.classList.toggle('negata', v.negato);
    tasto.setAttribute('aria-pressed', v.ascolta ? 'true' : 'false');
    tasto.setAttribute('aria-label', v.etichetta);
    tasto.title = v.titolo;
    casella.classList?.toggle('in-ascolto', v.ascolta);
    riga.textContent = v.riga;
    riga.hidden = !v.riga;
    riga.classList.toggle('chat-voce-errore', v.rigaErrore);
    riga.classList.toggle('chat-voce-ascolto', v.ascolta);
    nota.textContent = v.nota;
    nota.hidden = !v.nota;
    aiuto.textContent = v.aiuto;
    aiuto.hidden = !v.aiuto;
  }

  const voce = creaVoce({ motore, campo, manda, lingua, mac, tempi, suCambio: disegna });
  motore.suEvento((e) => voce.evento(e));

  // il tasto: giù comincia (o smette, dopo un clic), su decide fra clic e tenuto premuto
  // quale tasto è giù adesso: il microfono (con il puntatore) o la scorciatoia; uno alla volta
  let tastoGiu = false;
  let scorciatoiaGiu = false;
  tasto.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || e.ctrlKey) return; // ctrl-clic sul Mac apre il menu: non è un clic sul microfono
    e.preventDefault(); // il fuoco resta nel campo
    if (scorciatoiaGiu) return; // già giù con la scorciatoia: conta quella
    try {
      tasto.setPointerCapture?.(e.pointerId);
    } catch {
      // senza la cattura il rilascio arriva lo stesso quasi sempre
    }
    tastoGiu = true;
    voce.premi();
  });
  const su = (perde) => {
    if (!tastoGiu) return;
    tastoGiu = false;
    voce.lascia({ perde });
  };
  tasto.addEventListener('pointerup', () => su(false));
  // il rilascio che non arriva (la cattura persa, il menu contestuale): smette, ma non manda
  tasto.addEventListener('pointercancel', () => su(true));
  tasto.addEventListener('lostpointercapture', () => su(true));
  tasto.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    su(true);
  });
  // da tastiera (Spazio o Invio sul tasto) il clic arriva senza puntatore: accende o spegne
  tasto.addEventListener('click', (e) => {
    if (e.detail === 0) voce.clic();
  });

  // la scorciatoia tenuta premuta, Esc e Invio: prima di tutti gli altri tasti della pagina
  const chatVisibile = () => !campo.closest?.('[hidden]');
  documento.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    if (eScorciatoia(e)) {
      const attivo = documento.activeElement;
      if (!voce.vista().visibile || !chatVisibile() || (attivo && attivo !== campo && scrivibile(attivo))) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.repeat || scorciatoiaGiu || tastoGiu) return;
      scorciatoiaGiu = true;
      campo.focus?.({ preventScroll: true });
      voce.premi();
      return;
    }
    if (e.key === 'Escape') {
      if (voce.annulla()) {
        e.preventDefault();
        e.stopPropagation();
      }
      return;
    }
    if (e.key === 'Enter' && e.target === campo && voce.invio()) {
      e.preventDefault();
      e.stopPropagation();
    }
  }, true);
  documento.addEventListener('keyup', (e) => {
    if (!scorciatoiaGiu || (e.code !== 'KeyM' && e.key !== 'Alt')) return;
    scorciatoiaGiu = false;
    e.preventDefault();
    voce.lascia();
  }, true);
  // «Invia» mentre ascolta: smette e lascia il testo da rileggere (non manda un testo a metà)
  documento.addEventListener('click', (e) => {
    if (voce.fase === 'spento' || !(e.target === invia || invia.contains?.(e.target))) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    voce.invio();
  }, true);
  campo.addEventListener('input', () => voce.scrivendo());
  // la pagina si nasconde o se ne va: il microfono si spegne; la finestra perde il fuoco con un tasto giù: smette, non manda
  documento.addEventListener('visibilitychange', () => {
    if (documento.hidden) voce.chiudi();
  });
  finestra.addEventListener?.('pagehide', () => voce.chiudi());
  finestra.addEventListener?.('blur', () => {
    if (scorciatoiaGiu || tastoGiu) {
      scorciatoiaGiu = false;
      tastoGiu = false;
      voce.lascia({ perde: true });
    }
  });

  voce.prepara();
  return voce;
}
