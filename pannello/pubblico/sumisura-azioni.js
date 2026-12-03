// «Su misura»: i clic della pagina (sumisura.js disegna, qui si agisce). Approva, Correggi, Rifiuta una proposta,
// Annulla un adattamento, Copia e Togli una richiesta per chi fa il programma, Togli tutto dopo la domanda. Tutto
// passa da POST /api/su-misura con gli attrezzi di app.js (`api` manda il token): qui non c'è rete propria.

import { testoDaCopiare, valoriCorretti } from './sumisura.js';

/**
 * Esegue un'azione della pagina «Su misura».
 * @param {string} azione il `data-azione` del pulsante (comincia per «sumisura-»)
 * @param {Element} bersaglio il pulsante premuto
 * @param {{ stato: object, api: Function, esegui: Function, disegna: Function, perId: Function }} a gli attrezzi di app.js
 */
export function azioneSuMisura(azione, bersaglio, a) {
  const { stato, api, esegui, disegna } = a;
  const id = bersaglio.dataset.id || '';
  const u = stato.ui.sumisura;
  const s = stato.dati?.suMisura ?? {};
  const proposta = () => (Array.isArray(s.proposte) ? s.proposte : []).find((q) => q?.id === id);

  /** Manda un'azione; la frase del server va in cima alla pagina, l'errore accanto alla voce. */
  const manda = (chiave, corpo, dopo = null) => {
    delete stato.ui.esiti['sumisura:azione'];
    return esegui(chiave, async () => {
      const risposta = await api('/api/su-misura', corpo);
      if (risposta && typeof risposta.messaggio === 'string') stato.ui.esiti['sumisura:azione'] = risposta.messaggio;
    }, dopo);
  };
  /** Il testo di una casella della scheda del pulsante, o quello tenuto da parte. */
  const leggi = (chiave) => {
    const casella = (bersaglio.closest('[data-sumisura]') ?? document).querySelector(`[data-sumisura-campo="${chiave}"]`);
    if (casella) return casella.value;
    return typeof u.testi[chiave] === 'string' ? u.testi[chiave] : undefined;
  };
  const dimentica = () => {
    for (const k of Object.keys(u.testi)) if (k.startsWith(`correggi:${id}:`)) delete u.testi[k];
  };

  switch (azione) {
    case 'sumisura-approva':
      manda(`sumisura:proposta:${id}`, { azione: 'approva', id });
      return;
    case 'sumisura-rifiuta':
      manda(`sumisura:proposta:${id}`, { azione: 'rifiuta', id });
      return;
    case 'sumisura-correggi': {
      if (!proposta()) return;
      u.correggi = id;
      disegna();
      bersaglio.ownerDocument?.querySelector?.(`[data-sumisura="${id}"] textarea`)?.focus();
      return;
    }
    case 'sumisura-correggi-annulla':
      u.correggi = '';
      dimentica();
      disegna();
      return;
    case 'sumisura-approva-corretta': {
      const q = proposta();
      if (!q) return;
      manda(`sumisura:proposta:${id}`, { azione: 'approva', id, valori: valoriCorretti(q, leggi) }, () => {
        u.correggi = '';
        dimentica();
      });
      return;
    }
    case 'sumisura-annulla':
      manda(`sumisura:attivo:${id}`, { azione: 'annulla', id });
      return;
    case 'sumisura-richiesta-togli':
      manda(`sumisura:richiesta:${id}`, { azione: 'richiesta-togli', id });
      return;
    case 'sumisura-copia':
      copia(id, a);
      return;
    case 'sumisura-togli':
    case 'sumisura-togli-no':
      u.togliTutto = azione === 'sumisura-togli';
      delete stato.ui.errori['sumisura:togli-tutto'];
      disegna();
      return;
    case 'sumisura-togli-si':
      manda('sumisura:togli-tutto', { azione: 'togli-tutto' }, () => {
        u.togliTutto = false;
        u.correggi = '';
        u.testi = {};
      });
      return;
    default:
  }
}

/** «Copia» di una richiesta: negli appunti il titolo e il testo. Se il browser non lo permette, si seleziona il testo. */
async function copia(id, { stato, disegna, perId }) {
  const r = (Array.isArray(stato.dati?.suMisura?.richieste) ? stato.dati.suMisura.richieste : []).find((x) => x?.id === id);
  if (!r) return;
  const chiave = `sumisura:copia:${id}`;
  let copiata = false;
  try {
    await navigator.clipboard.writeText(testoDaCopiare(r));
    copiata = true;
  } catch {
    const pre = perId(`sm-richiesta-${id}`);
    const scelta = pre ? window.getSelection() : null;
    if (pre && scelta) {
      const pezzo = document.createRange();
      pezzo.selectNodeContents(pre);
      scelta.removeAllRanges();
      scelta.addRange(pezzo);
      try {
        copiata = document.execCommand('copy');
      } catch {
        copiata = false;
      }
    }
  }
  if (!copiata) {
    stato.ui.errori[chiave] = 'Non riesco a copiare da solo: ho selezionato il testo, copialo tu (Ctrl+C o Cmd+C).';
    disegna();
    return;
  }
  delete stato.ui.errori[chiave];
  stato.ui.copiate[`sumisura:${id}`] = true;
  disegna();
  setTimeout(() => {
    delete stato.ui.copiate[`sumisura:${id}`];
    disegna();
  }, 2000);
}
