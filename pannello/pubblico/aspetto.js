// L'aspetto che ognuno si sceglie: il nome dell'assistente e il proprio, i colori (tema chiaro o scuro e colore
// d'accento), l'icona, e la home fatta di riquadri. Qui stanno le regole e gli elenchi, senza DOM e senza rete: il file
// si importa dalla pagina (viste.js, app.js) e da Node (lib/aspetto.mjs, che controlla e salva le scelte, e le prove).
//
// Le scelte stanno nei dati di chi usa il pannello (`aspetto.json` nella sua cartella dati), mai nel kit. Chi non
// sceglie niente vede un aspetto di base pulito: il nome e il colore della configurazione, il tema scuro, la forma a
// punto, e una home vuota da comporre.

// ───────────────────────────── colori ─────────────────────────────

/** Gli sfondi dei due temi, quelli su cui deve leggersi il testo (la pagina e i riquadri). */
// Senza prototipo: un tema che si chiama «toString» o «constructor» non deve sembrare uno dei due.
export const TEMI = Object.freeze(Object.assign(Object.create(null), {
  scuro: { id: 'scuro', nome: 'Scuro', sfondi: ['#0b0c0d', '#131516', '#1b1e20'], testo: '#eceef0' },
  chiaro: { id: 'chiaro', nome: 'Chiaro', sfondi: ['#f4f5f7', '#ffffff', '#eef0f3'], testo: '#14181c' },
}));

/**
 * I colori d'accento proposti, ognuno nelle due versioni: quella che si legge sullo scuro e quella che si legge sul
 * chiaro. Ambra e rosso restano fuori apposta: nel pannello vogliono dire «aspetta te» e «errore».
 */
export const PALETTE = [
  { id: 'verde', nome: 'Verde', scuro: '#22c55e', chiaro: '#137333' },
  { id: 'turchese', nome: 'Turchese', scuro: '#2dd4bf', chiaro: '#0f766e' },
  { id: 'azzurro', nome: 'Azzurro', scuro: '#38bdf8', chiaro: '#0369a1' },
  { id: 'blu', nome: 'Blu', scuro: '#7ca7fa', chiaro: '#1d4ed8' },
  { id: 'rosa', nome: 'Rosa', scuro: '#f472b6', chiaro: '#be185d' },
  { id: 'grafite', nome: 'Grafite', scuro: '#c3c8cd', chiaro: '#3d4650' },
];

const ESA = /^#[0-9a-f]{6}$/i;

function canali(hex) {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
}

function esa([r, g, b]) {
  return '#' + [r, g, b].map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('');
}

/** La luminanza relativa di un colore #rrggbb (WCAG). */
export function luminanza(hex) {
  const [r, g, b] = canali(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Il contrasto fra due colori, da 1 a 21 (WCAG). Il testo normale vuole almeno 4,5. */
export function contrasto(a, b) {
  const [x, y] = [luminanza(a), luminanza(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

/**
 * Un colore d'accento che si legge davvero sul tema: se non arriva a 4,5 su ognuno dei suoi sfondi, lo si schiarisce
 * (tema scuro) o scurisce (tema chiaro) a piccoli passi finché ci arriva. Così nessuna scelta rende illeggibile un
 * testo nel colore d'accento (collegamenti, la vista aperta, la riunione nella frase).
 */
export function leggibile(hex, tema = 'scuro') {
  const t = TEMI[tema] ?? TEMI.scuro;
  let colore = ESA.test(hex ?? '') ? hex.toLowerCase() : PALETTE[0][t.id];
  const verso = t.id === 'scuro' ? 255 : 0;
  for (let passo = 0; passo < 40 && t.sfondi.some((s) => contrasto(colore, s) < 4.5); passo += 1) {
    colore = esa(canali(colore).map((v) => v + (verso - v) * 0.06));
  }
  return colore;
}

/** Il testo che si legge sopra un pieno di quel colore (un pulsante): scuro sui colori chiari, bianco sugli scuri. */
export function testoSopra(hex) {
  return contrasto(hex, '#ffffff') >= contrasto(hex, '#06130b') ? '#ffffff' : '#06130b';
}

/** I colori da usare con un accento e un tema: l'accento leggibile e il testo che ci va sopra. */
export function coloriDi(accento, tema) {
  const voce = PALETTE.find((p) => p.id === accento);
  const t = TEMI[tema] ? tema : 'scuro';
  const base = voce ? voce[t] : accento;
  const colore = leggibile(base, t);
  return { accento: colore, suAccento: testoSopra(colore), tema: t };
}

// ───────────────────────────── icona ─────────────────────────────

/**
 * Le forme dell'icona, disegnate su 32×32 nel colore d'accento: la stessa sta accanto al nome, nella frase in cima,
 * nella scheda del browser e (con l'installabile) sul collegamento del Desktop.
 */
export const FORME = [
  { id: 'punto', nome: 'Punto', disegno: '<rect x="2" y="2" width="28" height="28" rx="9" fill="currentColor" fill-opacity=".16" stroke="currentColor" stroke-opacity=".45"/><circle cx="16" cy="16" r="5.5" fill="currentColor"/>' },
  { id: 'anello', nome: 'Anello', disegno: '<circle cx="16" cy="16" r="11" fill="none" stroke="currentColor" stroke-width="4"/><circle cx="16" cy="16" r="3" fill="currentColor"/>' },
  { id: 'rombo', nome: 'Rombo', disegno: '<path d="M16 2.5 29.5 16 16 29.5 2.5 16Z" fill="currentColor" fill-opacity=".18" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M16 10 22 16 16 22 10 16Z" fill="currentColor"/>' },
  { id: 'scintilla', nome: 'Scintilla', disegno: '<path d="M16 2c1.2 7.6 6.4 12.8 14 14-7.6 1.2-12.8 6.4-14 14-1.2-7.6-6.4-12.8-14-14 7.6-1.2 12.8-6.4 14-14Z" fill="currentColor"/>' },
  { id: 'esagono', nome: 'Esagono', disegno: '<path d="M16 2.5 28 9.5v13L16 29.5 4 22.5v-13Z" fill="currentColor" fill-opacity=".18" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><circle cx="16" cy="16" r="4.5" fill="currentColor"/>' },
  { id: 'onda', nome: 'Onda', disegno: '<rect x="2" y="2" width="28" height="28" rx="14" fill="currentColor" fill-opacity=".16"/><path d="M7 17.5c2.2-4 4.4-4 6.6 0s4.4 4 6.6 0 4.4-4 4.8-1" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/>' },
];

/** L'icona come SVG in linea, nel colore del testo intorno (`currentColor`). Decorativa: il nome sta accanto. */
export function svgForma(id, classe = 'forma') {
  const forma = FORME.find((f) => f.id === id) ?? FORME[0];
  return `<svg class="${classe}" viewBox="0 0 32 32" width="32" height="32" focusable="false" aria-hidden="true">${forma.disegno}</svg>`;
}

/** Il peso massimo dell'immagine propria, già rimpicciolita dalla pagina a 128×128. */
export const MASSIMO_IMMAGINE = 48 * 1024;
const IMMAGINE = /^data:image\/(png|webp|jpeg);base64,[A-Za-z0-9+/]+=*$/;

/** Vero se è un'immagine che si può tenere: PNG, WebP o JPEG in base64, entro il peso massimo. */
export function immagineBuona(valore) {
  return typeof valore === 'string' && valore.length <= Math.ceil(MASSIMO_IMMAGINE * 4 / 3) + 40 && IMMAGINE.test(valore);
}

// ───────────────────────────── la home a riquadri ─────────────────────────────

/** Le misure di un riquadro sulla griglia: poche, così il risultato è sempre ordinato. */
export const MISURE = [
  { id: 'piccolo', nome: 'Quadrato piccolo', larghezza: 1, altezza: 1 },
  { id: 'largo', nome: 'Rettangolo largo', larghezza: 2, altezza: 1 },
  { id: 'alto', nome: 'Rettangolo alto', larghezza: 1, altezza: 2 },
  { id: 'grande', nome: 'Grande', larghezza: 2, altezza: 2 },
];

/**
 * I riquadri che si possono mettere nella home: tutto quello che il pannello sa far vedere. `misura` è quella con
 * cui entra; dopo si cambia. `nome` può contenere {nome}, il nome dell'assistente.
 */
export const RIQUADRI = [
  { id: 'frase', nome: 'Cosa tocca a te', serve: 'In una frase: la cosa di adesso e cosa viene dopo.', misura: 'largo' },
  { id: 'chat', nome: 'Chat con {nome}', serve: 'Scrivi un ordine o una domanda, leggi le risposte.', misura: 'alto' },
  { id: 'riunioni', nome: 'Riunioni', serve: 'Le riunioni di oggi e domani, con il brief prima che comincino.', misura: 'alto' },
  { id: 'decidere', nome: 'Da decidere', serve: 'Le domande a cui rispondere Sì o No.', misura: 'largo' },
  { id: 'urgenze', nome: 'Urgenze', serve: 'Quello che non può aspettare, con cosa fare.', misura: 'largo' },
  { id: 'avvisi', nome: 'Avvisi', serve: 'Impegni in scadenza e cose da sistemare.', misura: 'largo' },
  { id: 'risposte', nome: 'Risposte da dare', serve: 'Chi aspetta una tua risposta, con la bozza già pronta.', misura: 'alto' },
  { id: 'task', nome: 'Task', serve: 'I task che aspettano te, con la scadenza.', misura: 'alto' },
  { id: 'slack', nome: 'Messaggi di Slack', serve: 'I messaggi di Slack che aspettano una tua risposta.', misura: 'alto' },
  { id: 'persone', nome: 'Persone', serve: 'Con chi lavori di più, dalle tue fonti.', misura: 'alto' },
  { id: 'rete', nome: 'Rete', serve: 'Chi si conosce con chi: gruppi e chi fa da ponte.', misura: 'piccolo' },
  { id: 'fonti', nome: 'Le tue fonti', serve: 'Quali fonti sono collegate e cosa manca.', misura: 'piccolo' },
  { id: 'giorno', nome: 'Il giorno', serve: 'Il riassunto del giorno e le storie, in poche righe.', misura: 'largo' },
  { id: 'raffreddano', nome: 'Si raffreddano', serve: 'Le persone che stai perdendo di vista.', misura: 'piccolo' },
  { id: 'pr', nome: 'Le tue PR', serve: 'Le pull request aperte, con i controlli.', misura: 'largo' },
];

/** Il punto di partenza per chi non vuole comporre da zero: una proposta, che si cambia come tutto il resto. */
export const PROPOSTA = [
  { tipo: 'frase', misura: 'largo' },
  { tipo: 'riunioni', misura: 'alto' },
  { tipo: 'chat', misura: 'alto' },
  { tipo: 'decidere', misura: 'largo' },
];

export const MASSIMO_RIQUADRI = 16;

/** Il nome di un riquadro, con il nome dell'assistente dove serve. */
export function nomeRiquadro(tipo, nomeAssistente = 'l\'assistente') {
  const voce = RIQUADRI.find((r) => r.id === tipo);
  return voce ? voce.nome.replace('{nome}', nomeAssistente) : tipo;
}

/**
 * Dove sta ogni riquadro sulla griglia di `colonne` colonne. Ognuno va nel primo posto libero DOPO quello di chi lo
 * precede, da sinistra a destra e dall'alto in basso: così l'ordine dell'elenco è l'ordine in cui si leggono (e quello
 * della tastiera), e spostare un riquadro prima o dopo si vede sempre. Un posto rimasto vuoto resta vuoto (in modifica
 * diventa una zona con il «+»). Un riquadro più largo della griglia si stringe alla griglia.
 * @returns {{ tipo: string, misura: string, riga: number, colonna: number, larghezza: number, altezza: number, posto: number }[]}
 */
export function posiziona(riquadri, colonne = 4) {
  const occupato = [];
  const libero = (r, c, l, a) => {
    for (let y = r; y < r + a; y += 1) for (let x = c; x < c + l; x += 1) if (occupato[y]?.[x]) return false;
    return c + l <= colonne;
  };
  let da = 0; // la casella (in ordine di lettura) da cui comincia a cercare il prossimo riquadro
  return (Array.isArray(riquadri) ? riquadri : []).map((q, posto) => {
    const m = MISURE.find((x) => x.id === q.misura) ?? MISURE[0];
    const larghezza = Math.min(m.larghezza, colonne);
    const altezza = m.altezza;
    for (let casella = da; ; casella += 1) {
      const riga = Math.floor(casella / colonne);
      const colonna = casella % colonne;
      if (!libero(riga, colonna, larghezza, altezza)) continue;
      for (let y = riga; y < riga + altezza; y += 1) {
        occupato[y] = occupato[y] ?? [];
        for (let x = colonna; x < colonna + larghezza; x += 1) occupato[y][x] = true;
      }
      da = casella + 1;
      return { ...q, riga: riga + 1, colonna: colonna + 1, larghezza, altezza, posto };
    }
  });
}

/** Le caselle vuote della griglia fino a `righe` righe (per i «+» quando si compone la home). */
export function caselleVuote(posizionati, colonne = 4, righe = 2) {
  const piene = new Set();
  let fondo = 0;
  for (const q of posizionati) {
    for (let y = q.riga; y < q.riga + q.altezza; y += 1) for (let x = q.colonna; x < q.colonna + q.larghezza; x += 1) piene.add(`${y}:${x}`);
    fondo = Math.max(fondo, q.riga + q.altezza - 1);
  }
  const fino = Math.max(righe, fondo + 1);
  const vuote = [];
  for (let y = 1; y <= fino; y += 1) for (let x = 1; x <= colonne; x += 1) if (!piene.has(`${y}:${x}`)) vuote.push({ riga: y, colonna: x });
  return vuote;
}

// ───────────────────────────── il controllo delle scelte ─────────────────────────────

const NOME = /^[\p{L}\p{N}][\p{L}\p{N} .'’-]{0,29}$/u;

/** Un nome scritto da una persona: una riga, lettere e numeri, al massimo 30 caratteri. '' se non va bene. */
export function nomePulito(valore) {
  if (typeof valore !== 'string') return '';
  const t = valore.replace(/\s+/g, ' ').trim();
  return NOME.test(t) ? t : '';
}

/** La home controllata: solo riquadri conosciuti, una volta sola ciascuno, con una misura che c'è. */
export function homePulita(valore) {
  const visti = new Set();
  const riquadri = [];
  for (const q of Array.isArray(valore) ? valore : []) {
    const tipo = typeof q?.tipo === 'string' ? q.tipo : '';
    if (!RIQUADRI.some((r) => r.id === tipo) || visti.has(tipo)) continue;
    visti.add(tipo);
    const misura = MISURE.some((m) => m.id === q.misura) ? q.misura : RIQUADRI.find((r) => r.id === tipo).misura;
    riquadri.push({ tipo, misura });
    if (riquadri.length >= MASSIMO_RIQUADRI) break;
  }
  return riquadri;
}

/**
 * L'aspetto completo, con i valori di base dove la persona non ha scelto. `base` sono quelli della configurazione.
 * Funzione pura: quello che non va bene si ignora (resta il valore di base).
 */
export function aspettoPieno(scelte, base = {}) {
  const s = scelte && typeof scelte === 'object' ? scelte : {};
  const tema = TEMI[s.tema] ? s.tema : 'scuro';
  // senza una scelta vale l'accento della configurazione: se è uno dei colori proposti, si segna quello
  const daBase = ESA.test(base.accento ?? '') ? base.accento.toLowerCase() : null;
  const diPalette = daBase ? PALETTE.find((p) => p.scuro === daBase || p.chiaro === daBase) : null;
  const accento = PALETTE.some((p) => p.id === s.accento) ? s.accento : diPalette ? diPalette.id : daBase ?? PALETTE[0].id;
  const icona = s.icona && typeof s.icona === 'object' ? s.icona : {};
  const forma = FORME.some((f) => f.id === icona.forma) ? icona.forma : FORME[0].id;
  const benvenuto = s.benvenuto && typeof s.benvenuto === 'object' ? s.benvenuto : {};
  return {
    assistente: nomePulito(s.assistente) || nomePulito(base.nome) || 'Assistente',
    sceltoNome: Boolean(nomePulito(s.assistente)),
    persona: nomePulito(s.persona) || (nomePulito(base.persona) && base.persona !== 'Tu' ? nomePulito(base.persona) : ''),
    tema,
    accento,
    colori: coloriDi(accento, tema),
    icona: { forma, immagine: immagineBuona(icona.immagine) ? icona.immagine : null },
    home: { composta: s.home?.composta === true, riquadri: homePulita(s.home?.riquadri) },
    benvenuto: { fatto: benvenuto.fatto === true, chiuso: benvenuto.chiuso === true },
  };
}
