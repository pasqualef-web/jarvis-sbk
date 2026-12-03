// Un DOM finto, quanto basta per le prove della voce (pannello/pubblico/voce.js): elementi con figli, attributi,
// classi, fuoco, ascoltatori e la strada degli eventi (cattura dall'alto, bersaglio, risalita), con preventDefault e
// stopPropagation. Nessun browser: la pagina vera usa il DOM del browser con le stesse chiamate.

class Classi {
  constructor() {
    this.insieme = new Set();
  }

  add(...c) {
    for (const x of c) this.insieme.add(x);
  }

  remove(...c) {
    for (const x of c) this.insieme.delete(x);
  }

  contains(c) {
    return this.insieme.has(c);
  }

  toggle(c, forza) {
    const si = forza === undefined ? !this.insieme.has(c) : Boolean(forza);
    if (si) this.insieme.add(c);
    else this.insieme.delete(c);
    return si;
  }

  toString() {
    return [...this.insieme].join(' ');
  }
}

/** Un evento da mandare con `dispatchEvent`: i campi in più (key, code, altKey, button, detail…) si passano qui. */
export function eventoFinto(tipo, campi = {}) {
  return {
    type: tipo,
    detail: 0,
    ...campi,
    defaultPrevented: false,
    fermato: false,
    fermatoSubito: false,
    preventDefault() {
      this.defaultPrevented = true;
    },
    stopPropagation() {
      this.fermato = true;
    },
    stopImmediatePropagation() {
      this.fermato = true;
      this.fermatoSubito = true;
    },
  };
}

class Bersaglio {
  constructor() {
    this.ascoltatori = {};
  }

  addEventListener(tipo, f, opzioni) {
    const cattura = opzioni === true || opzioni?.capture === true;
    (this.ascoltatori[tipo] ??= []).push({ f, cattura });
  }

  removeEventListener(tipo, f, opzioni) {
    const cattura = opzioni === true || opzioni?.capture === true;
    this.ascoltatori[tipo] = (this.ascoltatori[tipo] ?? []).filter((a) => a.f !== f || a.cattura !== cattura);
  }

  /** Chiama gli ascoltatori di questo nodo per una fase: 'cattura', 'bersaglio' (prima quelli in cattura) o 'risalita'. */
  chiama(e, fase) {
    const lista = [...(this.ascoltatori[e.type] ?? [])];
    const ordine = fase === 'bersaglio' ? [...lista.filter((a) => a.cattura), ...lista.filter((a) => !a.cattura)]
      : lista.filter((a) => (fase === 'cattura' ? a.cattura : !a.cattura));
    for (const a of ordine) {
      e.currentTarget = this;
      a.f.call(this, e);
      if (e.fermatoSubito) return;
    }
  }

  dispatchEvent(e) {
    e.target = this;
    const percorso = [];
    for (let x = this.parentNode; x; x = x.parentNode) percorso.unshift(x);
    for (const nodo of percorso) {
      nodo.chiama(e, 'cattura');
      if (e.fermato) return !e.defaultPrevented;
    }
    this.chiama(e, 'bersaglio');
    if (e.fermato) return !e.defaultPrevented;
    for (const nodo of [...percorso].reverse()) {
      nodo.chiama(e, 'risalita');
      if (e.fermato) break;
    }
    return !e.defaultPrevented;
  }
}

export class ElementoFinto extends Bersaglio {
  constructor(documento, tag) {
    super();
    this.ownerDocument = documento;
    this.tagName = String(tag).toUpperCase();
    this.childNodes = [];
    this.parentNode = null;
    this.attributi = new Map();
    this.classList = new Classi();
    this.hidden = false;
    this.id = '';
    this.type = '';
    this.title = '';
    this.textContent = '';
    this.innerHTML = '';
    this.value = '';
    this.readOnly = false;
    this.isContentEditable = false;
  }

  get className() {
    return this.classList.toString();
  }

  set className(v) {
    this.classList.insieme = new Set(String(v).split(/\s+/).filter(Boolean));
  }

  get nextSibling() {
    const p = this.parentNode;
    if (!p) return null;
    return p.childNodes[p.childNodes.indexOf(this) + 1] ?? null;
  }

  setAttribute(k, v) {
    if (k === 'hidden') this.hidden = true;
    else if (k === 'id') this.id = String(v);
    else this.attributi.set(k, String(v));
  }

  getAttribute(k) {
    if (k === 'hidden') return this.hidden ? '' : null;
    if (k === 'id') return this.id;
    return this.attributi.has(k) ? this.attributi.get(k) : null;
  }

  insertBefore(nuovo, riferimento) {
    nuovo.parentNode?.removeChild(nuovo);
    const i = riferimento ? this.childNodes.indexOf(riferimento) : -1;
    if (i < 0) this.childNodes.push(nuovo);
    else this.childNodes.splice(i, 0, nuovo);
    nuovo.parentNode = this;
    return nuovo;
  }

  appendChild(nuovo) {
    return this.insertBefore(nuovo, null);
  }

  append(...nuovi) {
    for (const n of nuovi) this.appendChild(n);
  }

  removeChild(vecchio) {
    this.childNodes = this.childNodes.filter((n) => n !== vecchio);
    vecchio.parentNode = null;
    return vecchio;
  }

  contains(nodo) {
    for (let x = nodo; x; x = x.parentNode) if (x === this) return true;
    return false;
  }

  /** Solo il selettore che serve alla voce: il primo antenato (o lui stesso) nascosto. */
  closest(selettore) {
    if (selettore !== '[hidden]') throw new Error(`selettore non previsto nel DOM finto: ${selettore}`);
    for (let x = this; x instanceof ElementoFinto; x = x.parentNode) if (x.hidden) return x;
    return null;
  }

  focus() {
    this.ownerDocument.activeElement = this;
  }

  setSelectionRange(a, b) {
    this.selezione = [a, b];
  }

  setPointerCapture(id) {
    this.catturato = id;
  }
}

export class DocumentoFinto extends Bersaglio {
  constructor() {
    super();
    this.parentNode = null;
    this.hidden = false;
    this.documentElement = new ElementoFinto(this, 'html');
    this.documentElement.parentNode = this;
    this.documentElement.lang = '';
    this.body = new ElementoFinto(this, 'body');
    this.documentElement.appendChild(this.body);
    this.activeElement = this.body;
  }

  createElement(tag) {
    return new ElementoFinto(this, tag);
  }
}

/** La finestra: un bersaglio di eventi con i campi che servono (navigator, webkit, SpeechRecognition…). */
export class FinestraFinta extends Bersaglio {
  constructor(campi = {}) {
    super();
    this.parentNode = null;
    Object.assign(this, campi);
  }
}
