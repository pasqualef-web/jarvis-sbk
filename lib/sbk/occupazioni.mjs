// «Di cosa si occupa ognuno»: per ogni persona con cui la persona lavora, i temi che tornano di più nei suoi contatti,
// presi dal registro per SBK (lib/sbk/ingresso.mjs). Nel registro non ci sono testi di messaggi: solo il canale di
// Slack, il titolo della riunione e l'oggetto dell'email, con chi c'era e quando. Quindi anche qui solo quelli.
//
// È una stima, e resta provvisoria finché la storia non è letta tutta: lo dice chi la mostra («Cosa ho capito di te»).
// Non cambia `capito()` (lib/collega/dirette.mjs): sta accanto.

import { istanteValido } from '../ore.mjs';

const MASSIMO_TESTO = 80;
// titoli che non dicono niente: i messaggi diretti e i gruppi di Slack, i titoli di riserva
const GENERICI = new Set(['messaggio diretto', 'gruppo', 'email', 'slack', 'senza titolo', '(senza titolo)']);
const PREFISSO = /^\s*(re|r|fwd|fw|i)\s*:\s*/i;
const EMAIL = /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[^\s@<>()",;:]+$/;
const confronta = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

function riga(valore, massimo) {
  if (typeof valore !== 'string') return '';
  // eslint-disable-next-line no-control-regex
  const t = valore.replace(/[\x00-\x1f\x7f]/g, ' ').replace(/\s+/g, ' ').trim();
  return t.length > massimo ? t.slice(0, massimo).trim() : t;
}

function oggetto(valore) {
  return valore && typeof valore === 'object' && !Array.isArray(valore) ? valore : null;
}

function emailDa(valore) {
  const t = typeof valore === 'string' ? valore.trim().toLowerCase() : '';
  return EMAIL.test(t) ? t : '';
}

function senzaPrefissi(titolo) {
  let t = titolo;
  for (let i = 0; i < 10 && PREFISSO.test(t); i += 1) t = t.replace(PREFISSO, '');
  return t.trim();
}

/** Chi è la persona stessa: `{ nomi, email }` (come `ioDaiConnettori`) oppure `{ nome, email }`, anche misti. */
function chiSonoIo(io) {
  const o = oggetto(io) ?? {};
  const elenco = (v) => (Array.isArray(v) ? v : [v]).filter((x) => typeof x === 'string');
  return {
    nomi: new Set([...elenco(o.nomi), ...elenco(o.nome)].map((x) => riga(x, 120).toLowerCase()).filter(Boolean)),
    email: new Set(elenco(o.email).map(emailDa).filter(Boolean)),
  };
}

/**
 * Il tema di un contatto, dal suo titolo: il canale di Slack (mai i messaggi diretti né i gruppi), il titolo della
 * riunione, l'oggetto dell'email senza «Re:», «R:», «Fwd:», «Fw:», «I:». `null` se il titolo non dice niente.
 */
function temaDi(i) {
  const titolo = riga(i.title, 300);
  if (!titolo) return null;
  let tipo = null;
  let testo = '';
  if (i.kind === 'meeting') {
    tipo = 'riunione';
    testo = titolo;
  } else if (i.kind === 'message' && i.canale === 'email') {
    tipo = 'oggetto';
    testo = senzaPrefissi(titolo);
  } else if (i.kind === 'message' && titolo.length > 1 && titolo.startsWith('#')) {
    // Slack: solo i canali; un'interazione di una versione di prima, senza il canale, vale se il titolo è un canale
    tipo = 'canale';
    testo = titolo;
  }
  testo = riga(testo, MASSIMO_TESTO);
  if (!tipo || !testo || GENERICI.has(testo.toLowerCase())) return null;
  return { tipo, testo, chiave: `${tipo}|${testo.toLowerCase()}` };
}

/**
 * Di cosa si occupa di più ogni persona con cui la persona lavora, dal registro per SBK. Funzione pura: nessun file,
 * nessuna rete, nessuna data letta dal sistema.
 * - Le persone sono quelle dei contatti (riunioni e messaggi), esclusa la persona stessa (`io`: per email senza badare
 *   alle maiuscole, e per nome); chi è scritto solo con il nome conta con la sua email, se la stessa persona è nota
 *   anche con quella (come `capito()`). I contatti scritti nelle schede del cervello non contano: ripetono riunioni ed
 *   email già nel registro.
 * - I temi: i canali di Slack, i titoli delle riunioni, gli oggetti delle email (le risposte e gli inoltri insieme
 *   all'originale; si mostra il testo più recente). Un tema visto una volta sola resta solo se la persona non ne ha
 *   nessuno visto almeno due volte. Testi su una riga, al massimo 80 caratteri.
 * - Ordine: le persone con più contatti prima; i temi per volte, poi il più recente.
 * Un registro vuoto o rotto dà un elenco vuoto, mai un errore.
 * @param {{ interazioni?: object, persone?: object }} registro com'è in `leggiRegistro`
 * @param {{ io?: { nomi?: string[], nome?: string, email?: string[]|string }, massimoPersone?: number, massimoTemi?: number }} [opzioni]
 * @returns {{ nome: string, email: string|null, contatti: number, temi: { tipo: 'canale'|'riunione'|'oggetto', testo: string, volte: number, ultima: string }[] }[]}
 */
export function diCosaSiOccupa(registro, { io = null, massimoPersone = 12, massimoTemi = 3 } = {}) {
  const interazioni = oggetto(oggetto(registro)?.interazioni) ?? {};
  const schede = oggetto(oggetto(registro)?.persone) ?? {};
  const tettoPersone = Number.isInteger(massimoPersone) && massimoPersone > 0 ? massimoPersone : 12;
  const tettoTemi = Number.isInteger(massimoTemi) && massimoTemi > 0 ? massimoTemi : 3;
  const me = chiSonoIo(io);

  // chi è scritto solo con il nome prende l'email, se la stessa persona è nota anche con l'email
  const perNome = new Map();
  for (const s of Object.values(schede)) {
    const nome = riga(oggetto(s)?.nome, 120).toLowerCase();
    const email = emailDa(oggetto(s)?.email);
    if (nome && email && !perNome.has(nome)) perNome.set(nome, email);
  }
  const risolvi = (k) => (k.startsWith('nome:') && perNome.has(k.slice(5)) ? perNome.get(k.slice(5)) : k);
  const scheda = (k) => (Object.hasOwn(schede, k) ? oggetto(schede[k]) : null);

  const persone = new Map();
  const persona = (k, originale) => {
    if (!persone.has(k)) persone.set(k, { nome: '', email: k.startsWith('nome:') ? '' : emailDa(k), contatti: 0, temi: new Map() });
    const p = persone.get(k);
    // senza scheda, chi è noto solo per nome resta con il nome della sua chiave
    if (!p.nome) p.nome = riga(scheda(k)?.nome, 120) || riga(scheda(originale)?.nome, 120) || (k.startsWith('nome:') ? riga(k.slice(5), 120) : '');
    return p;
  };
  const sonoIo = (originale, p) => (p.email && me.email.has(p.email))
    || (p.nome && me.nomi.has(p.nome.toLowerCase()))
    || (originale.startsWith('nome:') && me.nomi.has(originale.slice(5)));

  for (const [k, valore] of Object.entries(interazioni)) {
    const i = oggetto(valore);
    if (k.startsWith('scheda:') || !i || !['meeting', 'message'].includes(i.kind)) continue;
    const ts = istanteValido(i.ts);
    if (!ts || !Array.isArray(i.participants)) continue;
    const tema = temaDi(i);
    const viste = new Set();
    for (const originale of i.participants) {
      if (typeof originale !== 'string' || !originale) continue;
      const chiave = risolvi(originale);
      if (viste.has(chiave)) continue;
      const p = persona(chiave, originale);
      if (sonoIo(originale, p)) continue;
      viste.add(chiave);
      p.contatti += 1;
      if (!tema) continue;
      const t = p.temi.get(tema.chiave);
      if (!t) p.temi.set(tema.chiave, { tipo: tema.tipo, testo: tema.testo, volte: 1, ultima: ts });
      else {
        t.volte += 1;
        // si mostra il testo più recente (un oggetto può cambiare maiuscole o spazi da una risposta all'altra)
        if (ts > t.ultima) Object.assign(t, { testo: tema.testo, ultima: ts });
      }
    }
  }

  return [...persone.values()]
    .filter((p) => p.contatti > 0 && (p.nome || p.email))
    .sort((a, b) => b.contatti - a.contatti || confronta((a.nome || a.email).toLowerCase(), (b.nome || b.email).toLowerCase()) || confronta(a.email, b.email))
    .slice(0, tettoPersone)
    .map((p) => {
      const tutti = [...p.temi.values()];
      const forti = tutti.some((t) => t.volte >= 2);
      const temi = tutti
        .filter((t) => !forti || t.volte >= 2)
        .sort((a, b) => b.volte - a.volte || confronta(b.ultima, a.ultima) || confronta(a.testo.toLowerCase(), b.testo.toLowerCase()))
        .slice(0, tettoTemi)
        .map(({ tipo, testo, volte, ultima }) => ({ tipo, testo, volte, ultima }));
      return { nome: p.nome, email: p.email || null, contatti: p.contatti, temi };
    });
}
