// Le regole della barra rapida: quale scorciatoia si può scegliere, come si scrive, quella di serie. Funzioni pure, le
// stesse per la pagina (Personalizza, «Barra rapida»), per il server (lib/barra.mjs, che la salva) e, con la stessa
// tabella dei tasti, per l'app del Mac (mac/Barra.swift, che la registra nel sistema).
//
// Una scorciatoia è un tasto fisico (il `code` della tastiera, per esempio «Digit2») con i suoi tasti modificatori. Il
// tasto si nomina per posizione, non per lettera: così vale con qualunque disposizione della tastiera, e il Mac la
// registra con il codice virtuale di quella posizione (kVK_ANSI_…). Serve sempre Cmd o Ctrl: con solo Maiusc o Opzione
// la combinazione scrive un carattere (Opzione+E è l'accento), e senza modificatori sarebbe un tasto normale.

/** I tasti che si possono usare, con il codice virtuale del Mac (Carbon, kVK_…). Lo stesso elenco sta in mac/Barra.swift. */
export const TASTI = Object.freeze({
  KeyA: 0x00, KeyS: 0x01, KeyD: 0x02, KeyF: 0x03, KeyH: 0x04, KeyG: 0x05, KeyZ: 0x06, KeyX: 0x07, KeyC: 0x08, KeyV: 0x09,
  IntlBackslash: 0x0a, KeyB: 0x0b, KeyQ: 0x0c, KeyW: 0x0d, KeyE: 0x0e, KeyR: 0x0f, KeyY: 0x10, KeyT: 0x11,
  Digit1: 0x12, Digit2: 0x13, Digit3: 0x14, Digit4: 0x15, Digit6: 0x16, Digit5: 0x17, Equal: 0x18, Digit9: 0x19,
  Digit7: 0x1a, Minus: 0x1b, Digit8: 0x1c, Digit0: 0x1d, BracketRight: 0x1e, KeyO: 0x1f, KeyU: 0x20, BracketLeft: 0x21,
  KeyI: 0x22, KeyP: 0x23, KeyL: 0x25, KeyJ: 0x26, Quote: 0x27, KeyK: 0x28, Semicolon: 0x29, Backslash: 0x2a,
  Comma: 0x2b, Slash: 0x2c, KeyN: 0x2d, KeyM: 0x2e, Period: 0x2f, Space: 0x31, Backquote: 0x32,
  F1: 0x7a, F2: 0x78, F3: 0x63, F4: 0x76, F5: 0x60, F6: 0x61, F7: 0x62, F8: 0x64, F9: 0x65, F10: 0x6d, F11: 0x67,
  F12: 0x6f, F13: 0x69, F14: 0x6b, F15: 0x71, F16: 0x6a, F17: 0x40, F18: 0x4f, F19: 0x50, F20: 0x5a,
});

/** I modificatori, nell'ordine in cui il Mac li scrive (⌃⌥⇧⌘), con il simbolo e il nome sulla tastiera italiana. */
export const MODIFICATORI = Object.freeze([
  { id: 'ctrl', simbolo: '⌃', nome: 'Ctrl' },
  { id: 'opt', simbolo: '⌥', nome: 'Opzione' },
  { id: 'maiusc', simbolo: '⇧', nome: 'Maiusc' },
  { id: 'cmd', simbolo: '⌘', nome: 'Cmd' },
]);
const ID_MODIFICATORI = MODIFICATORI.map((m) => m.id);

/** Quella di serie: Cmd+Maiusc+2 (Cmd+2 da solo è già dei browser, seconda scheda, e del Finder, vista elenco). */
export const DI_SERIE = Object.freeze({ tasto: 'Digit2', modificatori: Object.freeze(['maiusc', 'cmd']) });

const NOMI_TASTI = {
  Space: 'Spazio', Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Backslash: '\\', Semicolon: ';',
  Quote: '\'', Comma: ',', Period: '.', Slash: '/', Backquote: '`', IntlBackslash: '<',
};

/** Il nome del tasto come sta sul tasto: «2», «K», «F5», «Spazio». */
export function nomeTasto(tasto) {
  if (NOMI_TASTI[tasto]) return NOMI_TASTI[tasto];
  const m = /^(?:Key|Digit)(.)$/.exec(String(tasto));
  if (m) return m[1];
  return String(tasto);
}

/** I modificatori in ordine, senza doppioni né sconosciuti; null se l'elenco non è un elenco di nomi. */
export function modificatoriInOrdine(valore) {
  if (!Array.isArray(valore) || valore.length > 4 || valore.some((m) => typeof m !== 'string')) return null;
  if (valore.some((m) => !ID_MODIFICATORI.includes(m))) return null;
  return ID_MODIFICATORI.filter((id) => valore.includes(id));
}

/** La scorciatoia scritta con i simboli del Mac: «⇧⌘2». */
export function etichetta(s) {
  const mod = modificatoriInOrdine(s?.modificatori) ?? [];
  return MODIFICATORI.filter((m) => mod.includes(m.id)).map((m) => m.simbolo).join('') + nomeTasto(s?.tasto);
}

/** La scorciatoia a parole: «Maiusc+Cmd+2». */
export function aParole(s) {
  const mod = modificatoriInOrdine(s?.modificatori) ?? [];
  return [...MODIFICATORI.filter((m) => mod.includes(m.id)).map((m) => m.nome), nomeTasto(s?.tasto)].join('+');
}

/** Due scorciatoie uguali (stesso tasto, stessi modificatori)? */
export function stessa(a, b) {
  return Boolean(a && b) && a.tasto === b.tasto && etichetta(a) === etichetta(b);
}

// Le combinazioni che non si prendono mai: sono del sistema (Spotlight, cambio app, istantanee dello schermo, uscire,
// bloccare lo schermo) o servono in ogni programma per scrivere (copia, incolla, annulla, salva…). Prenderle romperebbe
// il Mac per tutti i programmi. Le altre del sistema le controlla l'app del Mac, che le legge dalle impostazioni della
// tastiera (Impostazioni di sistema › Tastiera › Abbreviazioni).
const RISERVATE = [
  ...'QWHMCVXZASFPNOTR'.split('').map((l) => `cmd:Key${l}`),
  'cmd:Space', 'cmd:Comma', 'cmd:Backquote', 'cmd:Period', 'ctrl:Space', 'ctrl,cmd:Space', 'opt,cmd:Space',
  'maiusc,cmd:KeyZ', 'maiusc,cmd:Digit3', 'maiusc,cmd:Digit4', 'maiusc,cmd:Digit5', 'maiusc,cmd:KeyQ',
  'ctrl,cmd:KeyQ', 'ctrl,cmd:KeyF', 'opt,cmd:KeyH', 'opt,cmd:KeyD', 'opt,cmd:KeyM', 'opt,cmd:KeyW',
  'ctrl,maiusc,cmd:Digit3', 'ctrl,maiusc,cmd:Digit4',
];

function chiaveDi(tasto, modificatori) {
  return `${modificatori.join(',')}:${tasto}`;
}

/**
 * Controlla una scorciatoia (quella registrata nella pagina, o quella che arriva al server). Torna `{ ok: true,
 * scorciatoia, avviso }` con i modificatori in ordine (e un avviso se la combinazione toglie qualcosa a molti programmi,
 * come Cmd+2), oppure `{ ok: false, perche }` con la frase da mostrare.
 */
export function controllaScorciatoia(valore) {
  const tasto = valore?.tasto;
  if (typeof tasto !== 'string' || !Object.hasOwn(TASTI, tasto)) {
    return { ok: false, perche: 'Questo tasto non si può usare: scegli una lettera, un numero, un tasto F o un segno (, . - …).' };
  }
  const modificatori = modificatoriInOrdine(valore?.modificatori);
  if (!modificatori) return { ok: false, perche: 'I tasti modificatori non sono validi.' };
  if (!modificatori.length) return { ok: false, perche: 'Serve almeno un tasto modificatore: Cmd o Ctrl, insieme al tasto.' };
  if (!modificatori.includes('cmd') && !modificatori.includes('ctrl')) {
    return { ok: false, perche: 'Con solo Maiusc o Opzione la combinazione scrive un carattere (Opzione+E è l\'accento): aggiungi Cmd o Ctrl.' };
  }
  const scorciatoia = { tasto, modificatori };
  if (RISERVATE.includes(chiaveDi(tasto, modificatori))) {
    return { ok: false, perche: `${etichetta(scorciatoia)} (${aParole(scorciatoia)}) è del Mac o serve in tutti i programmi: scegline un'altra.` };
  }
  let avviso = '';
  if (modificatori.length === 1 && modificatori[0] === 'cmd') {
    avviso = /^Digit/.test(tasto)
      ? `Finché è della barra, ${aParole(scorciatoia)} non fa più quello che fa negli altri programmi (nei browser porta alla scheda ${nomeTasto(tasto)}, nel Finder cambia la vista).`
      : `Finché è della barra, ${aParole(scorciatoia)} non fa più quello che fa negli altri programmi.`;
  }
  return { ok: true, scorciatoia, avviso };
}

/**
 * La scorciatoia premuta, da un evento della tastiera della pagina (keydown). Null finché è giù solo un modificatore.
 * Non si guarda `key` (il carattere, che cambia con la disposizione della tastiera): solo la posizione e i modificatori.
 */
export function daEvento(e) {
  const tasto = String(e?.code ?? '');
  if (!tasto || /^(Shift|Control|Alt|Meta|OS|CapsLock|Fn)/.test(tasto)) return null;
  const modificatori = [];
  if (e.ctrlKey) modificatori.push('ctrl');
  if (e.altKey) modificatori.push('opt');
  if (e.shiftKey) modificatori.push('maiusc');
  if (e.metaKey) modificatori.push('cmd');
  return { tasto, modificatori };
}
