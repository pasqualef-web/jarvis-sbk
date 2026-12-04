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

/**
 * Le misure con un nome, quelle dei riquadri della 0.1.1 e del catalogo. Ogni riquadro ora può avere qualunque
 * larghezza e altezza, a caselle intere; il nome della misura serve solo a scegliere come mostrare il contenuto
 * (`misuraDi`) e a leggere le home salvate prima.
 */
export const MISURE = [
  { id: 'piccolo', nome: 'Quadrato piccolo', larghezza: 1, altezza: 1 },
  { id: 'largo', nome: 'Rettangolo largo', larghezza: 2, altezza: 1 },
  { id: 'alto', nome: 'Rettangolo alto', larghezza: 1, altezza: 2 },
  { id: 'grande', nome: 'Grande', larghezza: 2, altezza: 2 },
];

/** La griglia della home: 4 colonne; le righe crescono verso il basso fino a `RIGHE_MASSIME`. */
export const COLONNE = 4;
export const RIGHE_MASSIME = 30;
/** Il riquadro più alto che si può fare, in righe (il più largo è tutta la griglia). */
export const ALTEZZA_MASSIMA = 6;

/**
 * I riquadri che si possono mettere nella home: tutto quello che il pannello sa far vedere. `misura` è quella con
 * cui entra; `minimo` la misura più piccola in cui il suo contenuto si legge ancora ([larghezza, altezza], in
 * caselle). `nome` può contenere {nome}, il nome dell'assistente.
 */
export const RIQUADRI = [
  { id: 'frase', nome: 'Cosa tocca a te', serve: 'In una frase: la cosa di adesso e cosa viene dopo.', misura: 'largo', minimo: [2, 1] },
  { id: 'chat', nome: 'Chat con {nome}', serve: 'Scrivi un ordine o una domanda, leggi le risposte.', misura: 'alto', minimo: [1, 2] },
  { id: 'riunioni', nome: 'Riunioni', serve: 'Le riunioni di oggi e domani, con il brief prima che comincino.', misura: 'alto', minimo: [1, 1] },
  { id: 'decidere', nome: 'Da decidere', serve: 'Le domande a cui rispondere Sì o No.', misura: 'largo', minimo: [1, 1] },
  { id: 'urgenze', nome: 'Urgenze', serve: 'Quello che non può aspettare, con cosa fare.', misura: 'largo', minimo: [1, 1] },
  { id: 'avvisi', nome: 'Avvisi', serve: 'Impegni in scadenza e cose da sistemare.', misura: 'largo', minimo: [1, 1] },
  { id: 'risposte', nome: 'Risposte da dare', serve: 'Chi aspetta una tua risposta, con la bozza già pronta.', misura: 'alto', minimo: [1, 1] },
  { id: 'task', nome: 'Task', serve: 'I task che aspettano te, con la scadenza.', misura: 'alto', minimo: [1, 1] },
  { id: 'slack', nome: 'Messaggi di Slack', serve: 'I messaggi di Slack che aspettano una tua risposta.', misura: 'alto', minimo: [1, 1] },
  { id: 'persone', nome: 'Persone', serve: 'Con chi lavori di più, dalle tue fonti.', misura: 'alto', minimo: [1, 1] },
  { id: 'rete', nome: 'Rete', serve: 'Chi si conosce con chi: gruppi e chi fa da ponte.', misura: 'piccolo', minimo: [1, 1] },
  { id: 'fonti', nome: 'Le tue fonti', serve: 'Quali fonti sono collegate e cosa manca.', misura: 'piccolo', minimo: [1, 1] },
  { id: 'giorno', nome: 'Il giorno', serve: 'Il riassunto del giorno e le storie, in poche righe.', misura: 'largo', minimo: [2, 1] },
  { id: 'raffreddano', nome: 'Si raffreddano', serve: 'Le persone che stai perdendo di vista.', misura: 'piccolo', minimo: [1, 1] },
  { id: 'pr', nome: 'Le tue PR', serve: 'Le pull request aperte, con i controlli.', misura: 'largo', minimo: [1, 1] },
  { id: 'sentry', nome: 'Errori di Sentry', serve: 'I problemi aperti del tuo prodotto e quelli nuovi delle ultime 24 ore.', misura: 'largo', minimo: [1, 1] },
  { id: 'posthog', nome: 'Numeri di PostHog', serve: 'Quante persone usano il prodotto, le pagine viste e gli eventi degli ultimi 7 giorni.', misura: 'alto', minimo: [1, 1] },
  { id: 'clarity', nome: 'Il sito su Clarity', serve: 'Le visite delle ultime 24 ore, dove le persone si bloccano e le pagine più viste.', misura: 'alto', minimo: [1, 1] },
  { id: 'cloudwatch', nome: 'Allarmi di CloudWatch', serve: 'Gli allarmi dei tuoi server che suonano adesso.', misura: 'largo', minimo: [1, 1] },
];

/** Il punto di partenza per chi non vuole comporre da zero: una proposta, che si cambia come tutto il resto. */
export const PROPOSTA = [
  { tipo: 'frase', colonna: 1, riga: 1, larghezza: 2, altezza: 1 },
  { tipo: 'decidere', colonna: 3, riga: 1, larghezza: 2, altezza: 1 },
  { tipo: 'riunioni', colonna: 1, riga: 2, larghezza: 2, altezza: 2 },
  { tipo: 'chat', colonna: 3, riga: 2, larghezza: 2, altezza: 2 },
];

export const MASSIMO_RIQUADRI = 16;

/**
 * I riquadri «su misura» (pannello/pubblico/sumisura.js): `sm-` e l'id dell'adattamento approvato dalla persona. Qui si
 * riconoscono dalla forma; se esistono ancora lo dice la pagina con i dati (un riquadro annullato non si mostra).
 */
export const RIQUADRO_SU_MISURA = /^sm-m_[a-z0-9]{8}$/;

/** Vero se il riquadro si può mettere nella home: uno del catalogo, o uno su misura. */
export function riquadroConosciuto(tipo) {
  return RIQUADRI.some((r) => r.id === tipo) || RIQUADRO_SU_MISURA.test(String(tipo ?? ''));
}

/** Il nome di un riquadro, con il nome dell'assistente dove serve. */
export function nomeRiquadro(tipo, nomeAssistente = 'l\'assistente') {
  const voce = RIQUADRI.find((r) => r.id === tipo);
  if (!voce && RIQUADRO_SU_MISURA.test(String(tipo ?? ''))) return 'Riquadro su misura';
  return voce ? voce.nome.replace('{nome}', nomeAssistente) : tipo;
}

/** La misura più piccola di un riquadro, in caselle. */
export function minimoDi(tipo) {
  const voce = RIQUADRI.find((r) => r.id === tipo);
  const [larghezza, altezza] = voce?.minimo ?? [1, 1];
  return { larghezza, altezza };
}

/** La misura con cui un riquadro entra nella home, in caselle. */
export function misuraIniziale(tipo) {
  const misura = RIQUADRO_SU_MISURA.test(String(tipo ?? '')) ? 'largo' : RIQUADRI.find((r) => r.id === tipo)?.misura;
  const m = MISURE.find((x) => x.id === misura) ?? MISURE[0];
  return { larghezza: m.larghezza, altezza: m.altezza };
}

/**
 * Come mostrare il contenuto di un riquadro di queste caselle: piccolo (il numero e la cosa più importante), largo o
 * alto (l'elenco), grande (tutto).
 */
export function misuraDi(larghezza, altezza) {
  if (larghezza >= 2 && altezza >= 2) return 'grande';
  if (larghezza >= 2) return 'largo';
  if (altezza >= 2) return 'alto';
  return 'piccolo';
}

const intero = (v) => Number.isInteger(v);

/** Vero se il riquadro `q` sta dentro la griglia e non tocca nessuno degli `altri` (quelli di un altro tipo). */
export function staBene(q, altri, colonne = COLONNE) {
  if (![q.colonna, q.riga, q.larghezza, q.altezza].every(intero)) return false;
  if (q.colonna < 1 || q.riga < 1 || q.larghezza < 1 || q.altezza < 1) return false;
  if (q.colonna + q.larghezza - 1 > colonne || q.riga + q.altezza - 1 > RIGHE_MASSIME || q.altezza > ALTEZZA_MASSIMA) return false;
  return !altri.some((o) => o.tipo !== q.tipo
    && q.colonna < o.colonna + o.larghezza && o.colonna < q.colonna + q.larghezza
    && q.riga < o.riga + o.altezza && o.riga < q.riga + q.altezza);
}

/**
 * Il primo posto libero per un riquadro di queste caselle, in ordine di lettura (da sinistra a destra, dall'alto in
 * basso) a partire da `da` (riga e colonna). `null` se non c'è posto nella griglia.
 */
export function primoPosto(altri, { tipo = '', larghezza, altezza }, { da = { riga: 1, colonna: 1 }, colonne = COLONNE } = {}) {
  const l = Math.min(larghezza, colonne);
  for (let casella = (da.riga - 1) * colonne + (da.colonna - 1); casella < RIGHE_MASSIME * colonne; casella += 1) {
    const prova = { tipo, colonna: (casella % colonne) + 1, riga: Math.floor(casella / colonne) + 1, larghezza: l, altezza };
    if (staBene(prova, altri, colonne)) return prova;
  }
  return null;
}

/**
 * Dove sta ogni riquadro sulla griglia. Con 4 colonne ognuno sta dove la persona lo ha messo, con la sua misura (anche
 * con caselle vuote in mezzo). Con 2 colonne (finestra stretta) i riquadri si mettono uno dopo l'altro nell'ordine in
 * cui si leggono con 4 colonne, stretti a 2 colonne: lì non si spostano. Per ogni riquadro anche `misura`, il nome di
 * come mostrare il contenuto (`misuraDi`), e `posto`, l'ordine di lettura (quello della tastiera).
 * @returns {{ tipo: string, misura: string, riga: number, colonna: number, larghezza: number, altezza: number, posto: number }[]}
 */
export function posiziona(riquadri, colonne = COLONNE) {
  const elenco = (Array.isArray(riquadri) ? riquadri : []).slice().sort((a, b) => a.riga - b.riga || a.colonna - b.colonna);
  if (colonne >= COLONNE) return elenco.map((q, posto) => ({ ...q, misura: misuraDi(q.larghezza, q.altezza), posto }));
  const messi = [];
  let da = { riga: 1, colonna: 1 };
  for (const q of elenco) {
    const posto = primoPosto(messi, { tipo: q.tipo, larghezza: Math.min(q.larghezza, colonne), altezza: q.altezza }, { da, colonne });
    if (!posto) break;
    messi.push({ ...q, ...posto });
    const dopo = (posto.riga - 1) * colonne + posto.colonna; // la casella dopo quella in alto a sinistra
    da = { riga: Math.floor(dopo / colonne) + 1, colonna: (dopo % colonne) + 1 };
  }
  return messi.map((q, posto) => ({ ...q, misura: misuraDi(q.larghezza, q.altezza), posto }));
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

const limita = (v, min, max) => Math.min(Math.max(v, min), max);
const haPosto = (q) => [q?.colonna, q?.riga, q?.larghezza, q?.altezza].every(intero);

/**
 * La home controllata: solo riquadri conosciuti, una volta sola ciascuno, ognuno con colonna, riga, larghezza e altezza
 * (in caselle, almeno il suo minimo), dentro la griglia e senza toccarsi. Funzione pura, non lancia mai: quello che
 * non va si sistema. Un riquadro che si sovrappone o esce dalla griglia va nel primo posto libero. Una home salvata
 * dalla 0.1.1 (solo `tipo` e `misura`, in ordine) si mette sulla griglia come la mostrava la 0.1.1: ognuno nel primo
 * posto libero dopo quello di prima.
 * @returns {{ tipo: string, colonna: number, riga: number, larghezza: number, altezza: number }[]}
 */
export function homePulita(valore) {
  const visti = new Set();
  const messi = [];
  const daMettere = [];
  for (const q of Array.isArray(valore) ? valore : []) {
    const tipo = typeof q?.tipo === 'string' ? q.tipo : '';
    if (!riquadroConosciuto(tipo) || visti.has(tipo)) continue;
    visti.add(tipo);
    const min = minimoDi(tipo);
    if (haPosto(q)) {
      const prova = { tipo, colonna: q.colonna, riga: q.riga, larghezza: limita(q.larghezza, min.larghezza, COLONNE), altezza: limita(q.altezza, min.altezza, ALTEZZA_MASSIMA) };
      if (staBene(prova, messi)) messi.push(prova);
      else daMettere.push({ tipo, larghezza: prova.larghezza, altezza: prova.altezza, inOrdine: false });
    } else {
      const m = MISURE.find((x) => x.id === q?.misura) ?? misuraIniziale(tipo);
      daMettere.push({ tipo, larghezza: Math.max(m.larghezza, min.larghezza), altezza: Math.max(m.altezza, min.altezza), inOrdine: true });
    }
    if (messi.length + daMettere.length >= MASSIMO_RIQUADRI) break;
  }
  let da = { riga: 1, colonna: 1 };
  for (const q of daMettere) {
    const posto = primoPosto(messi, q, { da: q.inOrdine ? da : { riga: 1, colonna: 1 } });
    if (!posto) continue;
    messi.push(posto);
    if (q.inOrdine) {
      const dopo = (posto.riga - 1) * COLONNE + posto.colonna;
      da = { riga: Math.floor(dopo / COLONNE) + 1, colonna: (dopo % COLONNE) + 1 };
    }
  }
  return messi;
}

/**
 * Il controllo severo della home mandata dalla pagina (il server lo usa prima di salvare): `null` se va bene,
 * altrimenti la frase che dice cosa non va. Va bene anche una home nel modo della 0.1.1 (`tipo` e `misura`), che
 * `homePulita` mette sulla griglia.
 */
export function erroreHome(riquadri) {
  if (!Array.isArray(riquadri)) return 'La home deve avere l\'elenco dei riquadri.';
  if (riquadri.length > MASSIMO_RIQUADRI) return `Nella home ci stanno al massimo ${MASSIMO_RIQUADRI} riquadri.`;
  const visti = new Set();
  const messi = [];
  for (const q of riquadri) {
    if (!q || typeof q !== 'object' || !riquadroConosciuto(q.tipo)) return 'Uno dei riquadri non lo conosco.';
    if (visti.has(q.tipo)) return 'Ogni riquadro sta nella home una volta sola.';
    visti.add(q.tipo);
    if (!haPosto(q)) {
      if (q.colonna === undefined && MISURE.some((m) => m.id === q.misura)) continue;
      return 'Ogni riquadro ha colonna, riga, larghezza e altezza, in caselle intere.';
    }
    const min = minimoDi(q.tipo);
    if (q.larghezza < min.larghezza || q.altezza < min.altezza) {
      return `«${nomeRiquadro(q.tipo)}» non può essere più piccolo di ${min.larghezza} ${min.larghezza === 1 ? 'casella' : 'caselle'} di larghezza e ${min.altezza} di altezza.`;
    }
    const p = { tipo: q.tipo, colonna: q.colonna, riga: q.riga, larghezza: q.larghezza, altezza: q.altezza };
    if (!staBene(p, [])) return `Un riquadro esce dalla griglia: ${COLONNE} colonne, ${RIGHE_MASSIME} righe, alto al massimo ${ALTEZZA_MASSIMA}.`;
    if (!staBene(p, messi)) return 'Due riquadri non possono stare nella stessa casella.';
    messi.push(p);
  }
  return null;
}

/** I passi del benvenuto che si ricordano (gli stessi di viste.js, `PASSI_BENVENUTO`). */
export const PASSI_DEL_BENVENUTO = ['claude', 'configura', 'fine'];

/** Un istante scritto come lo scrive `toISOString()`. */
export function istanteBuono(valore) {
  return typeof valore === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/.test(valore) && Number.isFinite(Date.parse(valore));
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
    benvenuto: {
      fatto: benvenuto.fatto === true, chiuso: benvenuto.chiuso === true,
      // il passo raggiunto (una ricarica riprende da lì) e quando questo benvenuto ha lanciato la sua ricerca (si
      // riprende solo una proposta di questo benvenuto, non una di giorni prima)
      ...(PASSI_DEL_BENVENUTO.includes(benvenuto.passo) ? { passo: benvenuto.passo } : {}),
      ...(istanteBuono(benvenuto.ricerca) ? { ricerca: benvenuto.ricerca } : {}),
    },
  };
}
