// Le immagini nella chat: la graffetta accanto al microfono, l'immagine incollata (Cmd+V) o trascinata nella chat, le
// miniature sopra il campo con la X per toglierle, e nei messaggi la miniatura che si apre grande con un clic.
//
// Fino a 4 immagini per messaggio, solo PNG, JPEG, GIF e WebP, riconosciute dai primi byte e non dal nome. Le regole
// stanno in immagini-regole.js, senza DOM: le usa anche il server (lib/immagini.mjs), che rifà tutti i controlli da sé
// e dà lui il nome al file. Le immagini partono con il messaggio, in POST /api/messaggio, e si rileggono solo da questa pagina con
// GET /api/immagine (stesso token delle altre richieste): niente indirizzi che un'altra pagina possa aprire.
//
// collegaImmagini mette nella chat il tasto, le miniature e gli ascoltatori; app.js le chiede le immagini da mandare
// quando parte il messaggio.

import {
  ACCETTA, GIORNI_IMMAGINI, ID_IMMAGINE, MASSIMO_IMMAGINI, fraseTroppe, motivoDelNo, nomeCorto, tipoDaiByte,
} from './immagini-regole.js';

const ICONA_GRAFFETTA = '<svg class="icona" viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" focusable="false" aria-hidden="true"><path d="M15.5 9.2l-5.8 5.9a3.6 3.6 0 01-5.1-5.1l6.3-6.3a2.4 2.4 0 013.4 3.4l-6.2 6.3a1.2 1.2 0 01-1.7-1.7l5.6-5.7"/></svg>';

/** I byte di un file (o di un pezzo): con arrayBuffer dove c'è, se no con FileReader. */
function leggiByte(blob) {
  if (typeof blob.arrayBuffer === 'function') return blob.arrayBuffer().then((b) => new Uint8Array(b));
  return new Promise((resolve, reject) => {
    const lettore = new FileReader();
    lettore.onerror = () => reject(new Error('non si legge'));
    lettore.onload = () => resolve(new Uint8Array(lettore.result));
    lettore.readAsArrayBuffer(blob);
  });
}

/** Il file in base64, senza la parte «data:…;base64,». */
function inBase64(blob) {
  return new Promise((resolve, reject) => {
    const lettore = new FileReader();
    lettore.onerror = () => reject(new Error('non si legge'));
    lettore.onload = () => {
      const testo = String(lettore.result);
      resolve(testo.slice(testo.indexOf(',') + 1));
    };
    lettore.readAsDataURL(blob);
  });
}

/** Ci sono file in quello che si trascina? (durante il trascinamento i file non si vedono, solo il tipo «Files») */
function conFile(trasferimento) {
  const tipi = trasferimento?.types;
  if (!tipi) return false;
  return typeof tipi.includes === 'function' ? tipi.includes('Files') : Array.from(tipi).includes('Files');
}

/**
 * Mette le immagini nella chat. Restituisce quello che serve ad app.js per mandarle:
 * `quante()`, `occupato()`, `daMandare()` ([{ nome, dati }]), `svuota(mandate)`.
 * @param {object} cosa
 * @param {HTMLTextAreaElement} cosa.campo il campo della chat
 * @param {HTMLElement} cosa.invia il tasto «Invia»
 * @param {HTMLElement} cosa.messaggi la scatola dei messaggi (dove viste.js mette le miniature)
 * @param {string} cosa.token il token del pannello
 * @param {(frase: string) => void} cosa.segnala la riga d'errore sotto il campo
 */
export function collegaImmagini({ finestra = globalThis.window, documento = globalThis.document, campo, invia, messaggi, token, segnala = () => {} }) {
  if (!finestra || !documento || !campo || !invia?.parentNode) return null;
  const casella = invia.parentNode;
  const scrivi = casella.parentNode;
  const sezione = campo.closest?.('.chat') ?? scrivi;
  const URLs = finestra.URL;

  // la graffetta, accanto al microfono (prima di lui, se c'è; se no prima di «Invia»)
  const tasto = documento.createElement('button');
  tasto.type = 'button';
  tasto.id = 'chat-allega';
  tasto.className = 'bottone-tondo bottone-allega';
  tasto.setAttribute('aria-label', 'Aggiungi un\'immagine');
  tasto.title = 'Aggiungi un\'immagine (o incollala con Cmd+V, o trascinala qui)';
  tasto.innerHTML = ICONA_GRAFFETTA;
  const voce = documento.getElementById('chat-voce');
  casella.insertBefore(tasto, voce && voce.parentNode === casella ? voce : invia);

  const scelta = documento.createElement('input');
  scelta.type = 'file';
  scelta.id = 'chat-file';
  scelta.accept = ACCETTA;
  scelta.multiple = true;
  scelta.hidden = true;
  scelta.tabIndex = -1;
  scelta.setAttribute('aria-hidden', 'true');
  casella.appendChild(scelta);

  // le miniature sopra il campo
  const striscia = documento.createElement('ul');
  striscia.id = 'chat-allegati';
  striscia.className = 'chat-allegati';
  striscia.setAttribute('aria-label', 'Immagini da mandare');
  striscia.hidden = true;
  scrivi.insertBefore(striscia, casella);

  /** @type {{ n: number, nome: string, byte: number, tipo: string, dati: string, url: string }[]} */
  let scelte = [];
  let inLettura = 0;
  let prossimo = 1;

  function disegna() {
    striscia.textContent = '';
    for (const s of scelte) {
      const voce = documento.createElement('li');
      voce.className = 'allegato';
      const img = documento.createElement('img');
      img.alt = '';
      img.src = s.url;
      img.decoding = 'async';
      const togli = documento.createElement('button');
      togli.type = 'button';
      togli.className = 'allegato-togli';
      togli.dataset.allegato = String(s.n);
      togli.setAttribute('aria-label', `Togli l'immagine${s.nome ? ` «${nomeCorto(s.nome)}»` : ''}`);
      togli.title = 'Togli';
      togli.textContent = '×';
      voce.append(img, togli);
      striscia.appendChild(voce);
    }
    striscia.hidden = scelte.length === 0;
    sezione.classList?.toggle('con-allegati', scelte.length > 0);
    tasto.disabled = scelte.length >= MASSIMO_IMMAGINI;
    tasto.title = tasto.disabled ? fraseTroppe() : 'Aggiungi un\'immagine (o incollala con Cmd+V, o trascinala qui)';
  }

  /** Aggiunge dei file, uno alla volta, nell'ordine: il primo che non va dice perché, gli altri buoni restano. */
  async function aggiungi(files) {
    const lista = Array.from(files ?? []).filter(Boolean);
    if (!lista.length) return;
    inLettura += 1;
    let errore = '';
    try {
      for (const file of lista) {
        let tipo = null;
        try {
          tipo = tipoDaiByte(await leggiByte(file.slice(0, 16)));
        } catch {
          tipo = null;
        }
        const no = motivoDelNo({ gia: scelte, nome: file.name, byte: file.size, tipo, tipoDichiarato: file.type });
        if (no) {
          errore ||= no;
          continue;
        }
        let dati;
        try {
          dati = await inBase64(file);
        } catch {
          errore ||= `Non riesco a leggere ${nomeCorto(file.name) ? `«${nomeCorto(file.name)}»` : 'questo file'}.`;
          continue;
        }
        if (scelte.length >= MASSIMO_IMMAGINI) {
          errore ||= fraseTroppe();
          continue;
        }
        scelte.push({ n: prossimo++, nome: String(file.name ?? ''), byte: file.size, tipo, dati, url: URLs.createObjectURL(file) });
        disegna();
      }
    } finally {
      inLettura -= 1;
    }
    segnala(errore);
  }

  function togli(n) {
    const via = scelte.find((s) => s.n === n);
    if (!via) return;
    URLs.revokeObjectURL(via.url);
    scelte = scelte.filter((s) => s !== via);
    disegna();
    segnala('');
    campo.focus?.({ preventScroll: true });
  }

  tasto.addEventListener('click', () => {
    if (scelte.length >= MASSIMO_IMMAGINI) {
      segnala(fraseTroppe());
      return;
    }
    scelta.value = '';
    scelta.click();
  });
  scelta.addEventListener('change', () => {
    const files = Array.from(scelta.files ?? []);
    scelta.value = '';
    aggiungi(files);
    campo.focus?.({ preventScroll: true });
  });
  striscia.addEventListener('click', (e) => {
    const bersaglio = e.target?.closest?.('[data-allegato]');
    if (bersaglio) togli(Number(bersaglio.dataset.allegato));
  });

  // Cmd+V nel campo: le immagini vanno fra quelle da mandare; il testo, se c'è, si incolla come sempre
  campo.addEventListener('paste', (e) => {
    const dati = e.clipboardData;
    if (!dati) return;
    const files = Array.from(dati.files ?? []);
    if (!files.length) {
      for (const voce of Array.from(dati.items ?? [])) {
        if (voce.kind === 'file') {
          const f = voce.getAsFile();
          if (f) files.push(f);
        }
      }
    }
    if (!files.length) return;
    // il testo che arriva insieme si incolla come sempre (per esempio da un documento con testo e figure); se è solo il
    // nome dei file (un file copiato nel Finder porta anche il suo nome) nel campo non va
    const testo = dati.getData?.('text/plain') ?? '';
    const righe = testo.split(/\r?\n/).map((r) => r.trim()).filter(Boolean);
    if (righe.every((r) => files.some((f) => f.name && (r === f.name || r.endsWith(`/${f.name}`))))) e.preventDefault();
    aggiungi(files);
  });

  // trascinare dentro la chat (anche sul campo); fuori dalla chat un file lasciato cadere non apre niente
  let sopra = 0;
  const segna = (acceso) => sezione.classList?.toggle('trascina-qui', acceso);
  sezione.addEventListener('dragenter', (e) => {
    if (!conFile(e.dataTransfer)) return;
    e.preventDefault();
    sopra += 1;
    segna(true);
  });
  sezione.addEventListener('dragover', (e) => {
    if (!conFile(e.dataTransfer)) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
  });
  sezione.addEventListener('dragleave', () => {
    sopra = Math.max(0, sopra - 1);
    if (!sopra) segna(false);
  });
  sezione.addEventListener('drop', (e) => {
    sopra = 0;
    segna(false);
    if (!conFile(e.dataTransfer) && !(e.dataTransfer?.files?.length)) return;
    e.preventDefault();
    e.stopPropagation();
    aggiungi(e.dataTransfer.files);
    campo.focus?.({ preventScroll: true });
  });
  documento.addEventListener('dragover', (e) => {
    if (conFile(e.dataTransfer)) e.preventDefault();
  });
  documento.addEventListener('drop', (e) => {
    if (conFile(e.dataTransfer) || e.dataTransfer?.files?.length) e.preventDefault();
  });

  // ── le immagini nei messaggi: chieste al server con il token, una volta sola per pagina ──
  const giaLette = new Map(); // id → Promise<string|null> (l'indirizzo blob:, oppure null se non c'è più)

  function chiedi(id) {
    if (!giaLette.has(id)) {
      giaLette.set(id, (async () => {
        const risposta = await finestra.fetch(`/api/immagine?id=${encodeURIComponent(id)}`, {
          headers: { 'X-Jarvis-Token': token },
          cache: 'no-store',
          credentials: 'same-origin',
        });
        if (risposta.status === 404) return null;
        if (!risposta.ok) throw new Error(String(risposta.status));
        return URLs.createObjectURL(await risposta.blob());
      })().catch((e) => {
        giaLette.delete(id); // un errore di rete: si riprova al prossimo disegno
        throw e;
      }));
    }
    return giaLette.get(id);
  }

  function riempi() {
    if (!messaggi) return;
    for (const posto of Array.from(messaggi.querySelectorAll('[data-immagine]'))) {
      if (posto.firstElementChild || posto.dataset.inArrivo === 'si') continue;
      const id = posto.dataset.immagine;
      if (!ID_IMMAGINE.test(String(id))) continue;
      posto.dataset.inArrivo = 'si';
      chiedi(id).then((url) => {
        delete posto.dataset.inArrivo;
        if (posto.firstElementChild) return;
        if (!url) {
          const via = documento.createElement('span');
          via.className = 'chat-immagine-tolta';
          via.textContent = `Immagine tolta (si tengono ${GIORNI_IMMAGINI} giorni)`;
          posto.appendChild(via);
          return;
        }
        const img = documento.createElement('img');
        img.alt = '';
        img.src = url;
        img.decoding = 'async';
        posto.appendChild(img);
      }, () => {
        delete posto.dataset.inArrivo;
      });
    }
  }

  // la grande: sopra la pagina, si chiude con Esc, con un clic o con «Chiudi»
  let grande = null;
  let primaDelFuoco = null;
  function chiudiGrande() {
    if (!grande) return;
    grande.remove();
    grande = null;
    primaDelFuoco?.focus?.({ preventScroll: true });
    primaDelFuoco = null;
  }
  function apriGrande(url) {
    chiudiGrande();
    primaDelFuoco = documento.activeElement;
    grande = documento.createElement('div');
    grande.className = 'immagine-grande';
    grande.setAttribute('role', 'dialog');
    grande.setAttribute('aria-modal', 'true');
    grande.setAttribute('aria-label', 'Immagine');
    const img = documento.createElement('img');
    img.alt = 'Immagine mandata in chat';
    img.src = url;
    const chiudi = documento.createElement('button');
    chiudi.type = 'button';
    chiudi.className = 'immagine-grande-chiudi';
    chiudi.textContent = 'Chiudi';
    grande.append(img, chiudi);
    grande.addEventListener('click', chiudiGrande);
    documento.body.appendChild(grande);
    chiudi.focus({ preventScroll: true });
  }
  messaggi?.addEventListener('click', (e) => {
    const posto = e.target?.closest?.('[data-immagine]');
    if (!posto) return;
    const url = posto.querySelector('img')?.getAttribute('src');
    if (url) apriGrande(url);
  });
  documento.addEventListener('keydown', (e) => {
    if (grande && e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      chiudiGrande();
    }
  }, true);

  if (messaggi && typeof finestra.MutationObserver === 'function') {
    new finestra.MutationObserver(() => riempi()).observe(messaggi, { childList: true, subtree: true });
  }
  riempi();
  disegna();

  return {
    quante: () => scelte.length,
    occupato: () => inLettura > 0,
    daMandare: () => scelte.map((s) => ({ nome: s.nome, dati: s.dati })),
    /** Toglie quelle mandate (quelle aggiunte mentre il messaggio partiva restano). */
    svuota(mandate = null) {
      const via = mandate ? scelte.slice(0, mandate) : scelte;
      for (const s of via) URLs.revokeObjectURL(s.url);
      scelte = scelte.filter((s) => !via.includes(s));
      disegna();
    },
    riempi,
    aggiungi,
  };
}
