// I clic, i file scelti e i file trascinati della scheda «Il tuo SBK, il tuo Jarvis, i tuoi md» (arrivi.js disegna e
// basta). La pagina legge solo il TESTO dei file (File.text()), nei limiti detti in pagina, e lo manda a POST
// /api/arrivi con la rete di app.js (`api`): nessun permesso sul disco, e il cervello non apre cartelle.
// Le cartelle arrivano dal selettore (`webkitdirectory`: i file con il loro percorso dentro la cartella) o dal
// trascinamento (`webkitGetAsEntry`: si scende nelle sottocartelle). Un file lasciato cadere fuori dalla zona non apre
// niente: la finestra non deve andare sul file.

import { limitiDi, nomeDaPercorsi, scegliFile, fraseSaltati } from './arrivi.js';

const testo = (v) => (typeof v === 'string' ? v : '');
const lista = (v) => (Array.isArray(v) ? v : []);

/** Le voci tolte dalla persona nell'anteprima (stato della pagina): un Set di id. */
function toltiDi(u) {
  const t = u?.arriviTolti;
  if (t && typeof t.has === 'function') return t;
  return new Set(Array.isArray(t) ? t : []);
}

/** Tutti i file di un elemento trascinato (anche una cartella, scendendo nelle sottocartelle), con il percorso. */
async function fileDellEntry(entry, prima, raccolti, massimo) {
  if (!entry || raccolti.length >= massimo) return;
  const percorso = prima ? `${prima}/${entry.name}` : entry.name;
  if (entry.isFile) {
    const file = await new Promise((risolvi) => entry.file(risolvi, () => risolvi(null)));
    if (file) raccolti.push({ percorso, file });
    return;
  }
  if (!entry.isDirectory || entry.name.startsWith('.')) return;
  const lettore = entry.createReader();
  // readEntries dà le voci a pezzi: si richiama finché non torna vuoto
  for (;;) {
    const pezzo = await new Promise((risolvi) => lettore.readEntries(risolvi, () => risolvi([])));
    if (!pezzo.length) break;
    for (const figlio of pezzo) await fileDellEntry(figlio, percorso, raccolti, massimo);
    if (raccolti.length >= massimo) break;
  }
}

/** I file di un trascinamento (`DataTransfer`): con le cartelle se il motore le dà (webkitGetAsEntry). */
export async function fileDelTrascinamento(dt, massimo = 2000) {
  const raccolti = [];
  const voci = [...(dt?.items ?? [])].filter((x) => x.kind === 'file');
  const entries = voci.map((x) => (typeof x.webkitGetAsEntry === 'function' ? x.webkitGetAsEntry() : null));
  if (entries.length && entries.every(Boolean)) {
    for (const e of entries) await fileDellEntry(e, '', raccolti, massimo);
    return raccolti;
  }
  for (const file of [...(dt?.files ?? [])].slice(0, massimo)) raccolti.push({ percorso: file.name, file });
  return raccolti;
}

/** I file di un `<input type="file">` (con `webkitdirectory` il percorso dentro la cartella). */
export function fileDellInput(input) {
  return [...(input?.files ?? [])].map((file) => ({ percorso: testo(file.webkitRelativePath) || file.name, file }));
}

/**
 * Legge il TESTO dei file scelti, nei limiti: quelli fuori limite o non di testo si saltano qui, prima di leggerli.
 * @param {{ percorso: string, file: File }[]} elenco
 * @returns {Promise<{ file: { percorso: string, testo: string }[], saltati: object[], nome: string }>}
 */
export async function leggiFile(elenco, limiti) {
  const { presi, saltati } = scegliFile(elenco.map((x) => ({ percorso: x.percorso, byte: x.file?.size ?? 0 })), limiti);
  const file = [];
  for (const i of presi) {
    const { percorso, file: f } = elenco[i];
    try {
      file.push({ percorso, testo: await f.text() });
    } catch {
      saltati.push({ percorso, motivo: 'non si legge' });
    }
  }
  return { file, saltati, nome: nomeDaPercorsi(elenco.map((x) => x.percorso)) };
}

// ───────────────────────────── le azioni ─────────────────────────────

/** La frase della risposta resta per 15 secondi. */
function tieniEsito(stato, frase, disegna) {
  if (!frase) return;
  stato.ui.esiti.arrivi = frase;
  setTimeout(() => {
    if (stato.ui.esiti.arrivi === frase) delete stato.ui.esiti.arrivi;
    disegna();
  }, 15000);
}

/** Manda al pannello i file letti (solo il testo) e dice com'è andata, anche i file saltati. */
export async function importaFile(elenco, { stato, api, esegui, disegna }) {
  if (!elenco.length || stato.ui.inCorso.arrivi) return;
  delete stato.ui.esiti.arrivi;
  const limiti = limitiDi(stato.dati);
  const letti = await leggiFile(elenco, limiti);
  const saltati = fraseSaltati(letti.saltati);
  if (!letti.file.length) {
    tieniEsito(stato, saltati || 'Non ho trovato file .md da leggere.', disegna);
    disegna();
    return;
  }
  esegui('arrivi', async () => {
    const risposta = await api('/api/arrivi', { azione: 'importa', nome: letti.nome, file: letti.file }, 60000);
    tieniEsito(stato, [testo(risposta?.messaggio), saltati].filter(Boolean).join(' '), disegna);
  });
}

async function copia(cosa, { stato, disegna }) {
  const c = stato.dati?.arrivi?.porta?.comando;
  const valore = cosa === 'togli' ? testo(c?.togli) : testo(c?.aggiungi);
  if (!valore) return;
  const chiave = cosa === 'togli' ? 'arriviTogli' : 'arriviAggiungi';
  try {
    await navigator.clipboard.writeText(valore);
    stato.ui.copiate[chiave] = true;
    setTimeout(() => {
      delete stato.ui.copiate[chiave];
      disegna();
    }, 2000);
  } catch {
    stato.ui.errori.arrivi = 'Da qui non riesco a copiare: seleziona il comando e copialo a mano.';
  }
  disegna();
}

/** I clic della scheda (tutte le azioni che cominciano con «arrivi-»). */
export function azioneArrivi(azione, bersaglio, ctx) {
  const { stato, api, esegui, disegna } = ctx;
  const cosa = azione.slice('arrivi-'.length);
  const origine = bersaglio?.dataset?.origine || '';
  const manda = (corpo, attesa = 20000) => {
    delete stato.ui.esiti.arrivi;
    return esegui('arrivi', async () => {
      const risposta = await api('/api/arrivi', corpo, attesa);
      tieniEsito(stato, testo(risposta?.messaggio), disegna);
    });
  };
  switch (cosa) {
    case 'porta-accendi':
    case 'porta-spegni':
      return manda({ azione: 'porta', acceso: cosa === 'porta-accendi' });
    case 'fonti-accendi':
    case 'fonti-spegni':
      return manda({ azione: 'porta-fonti', acceso: cosa === 'fonti-accendi' });
    case 'copia':
      return copia(bersaglio?.dataset?.cosa === 'togli' ? 'togli' : 'aggiungi', ctx);
    case 'scegli-file':
    case 'scegli-cartella': {
      const scheda = bersaglio?.closest('[data-arrivi]') ?? document;
      scheda.querySelector(`input[data-arrivi-input="${cosa === 'scegli-file' ? 'file' : 'cartella'}"]`)?.click();
      return undefined;
    }
    case 'togli': {
      const id = bersaglio?.dataset?.voce || '';
      if (!id) return undefined;
      const tolti = toltiDi(stato.ui);
      if (bersaglio.checked === false) tolti.add(id);
      else tolti.delete(id);
      stato.ui.arriviTolti = tolti;
      disegna();
      return undefined;
    }
    case 'tieni': {
      if (!origine) return undefined;
      const o = lista(stato.dati?.arrivi?.inArrivo).find((x) => x?.id === origine);
      const tolti = toltiDi(stato.ui);
      const scelte = lista(o?.voci).filter((v) => !testo(v?.bloccata) && testo(v?.id));
      const qualcunoTolto = scelte.some((v) => tolti.has(v.id));
      const ids = qualcunoTolto ? scelte.filter((v) => !tolti.has(v.id)).map((v) => v.id) : null;
      return manda({ azione: 'tieni', origine, ids }).then((ok) => {
        if (ok) for (const v of scelte) tolti.delete(v.id);
      });
    }
    case 'scarta':
      if (!origine) return undefined;
      return manda({ azione: 'scarta', origine });
    case 'sblocca':
      if (!origine || !bersaglio?.dataset?.voce) return undefined;
      return manda({ azione: 'sblocca', origine, id: bersaglio.dataset.voce });
    case 'sempre-chiedi':
    case 'sempre-annulla':
      stato.ui.arriviSempreChiedi = cosa === 'sempre-chiedi';
      disegna();
      return undefined;
    case 'sempre-accendi':
    case 'sempre-spegni':
      return manda({ azione: 'porta-tieni-sempre', acceso: cosa === 'sempre-accendi' }).then((ok) => {
        if (ok) stato.ui.arriviSempreChiedi = false;
      });
    case 'chiedi-dimentica':
    case 'annulla':
      stato.ui.arriviDimentica = cosa === 'chiedi-dimentica' ? origine : '';
      disegna();
      return undefined;
    case 'dimentica':
      if (!origine) return undefined;
      return manda({ azione: 'dimentica-origine', origine }).then((ok) => {
        if (ok) stato.ui.arriviDimentica = '';
      });
    case 'dimentica-voce': {
      const id = bersaglio?.dataset?.id || '';
      if (!id) return undefined;
      return manda({ azione: 'dimentica-voce', id });
    }
    default:
      return undefined;
  }
}

/** Un `<input type="file">` della scheda è cambiato: si leggono i file scelti e si svuota la casella. */
export function sceltaArrivi(input, ctx) {
  const elenco = fileDellInput(input);
  input.value = '';
  return importaFile(elenco, ctx);
}

/**
 * Il trascinamento sulla zona della scheda, e il resto della finestra: un file lasciato fuori dalla zona non apre
 * niente (la finestra non deve andare sul file). Da chiamare una volta, all'avvio della pagina.
 */
export function collegaTrascinamento(radice, ctx) {
  const zona = (evento) => (evento.target instanceof Element ? evento.target.closest('[data-arrivi-zona]') : null);
  const conFile = (evento) => [...(evento.dataTransfer?.types ?? [])].includes('Files');
  radice.addEventListener('dragover', (evento) => {
    if (!conFile(evento)) return;
    evento.preventDefault();
    const z = zona(evento);
    if (evento.dataTransfer) evento.dataTransfer.dropEffect = z ? 'copy' : 'none';
    for (const x of document.querySelectorAll('.arrivi-zona-sopra')) if (x !== z) x.classList.remove('arrivi-zona-sopra');
    z?.classList.add('arrivi-zona-sopra');
  });
  radice.addEventListener('dragleave', (evento) => {
    const z = zona(evento);
    if (z && !z.contains(evento.relatedTarget)) z.classList.remove('arrivi-zona-sopra');
  });
  radice.addEventListener('drop', (evento) => {
    if (!conFile(evento)) return;
    evento.preventDefault();
    const z = zona(evento);
    for (const x of document.querySelectorAll('.arrivi-zona-sopra')) x.classList.remove('arrivi-zona-sopra');
    if (!z) return;
    // gli elementi del trascinamento valgono solo durante l'evento: si prendono subito
    fileDelTrascinamento(evento.dataTransfer).then((elenco) => importaFile(elenco, ctx));
  });
}
