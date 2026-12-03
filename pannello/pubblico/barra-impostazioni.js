// «La barra rapida» in Personalizza (solo nell'assistente per Mac), i clic e i tasti: cambiare la scorciatoia premendo
// la combinazione nuova, spegnerla e riaccenderla. Il disegno della voce sta in barra-sezione.js.
//
// Chi registra davvero la scorciatoia nel sistema è l'app del Mac (mac/Barra.swift), con il ponte «scorciatoia» che
// risponde solo a questa pagina: prima si chiede all'app di prendere la combinazione, e solo se l'ha presa la si salva
// nel pannello (POST /api/barra, lib/barra.mjs). Se l'app dice di no resta quella di prima; se il salvataggio non
// riesce, l'app torna a quella di prima. Mentre si preme la combinazione nuova, quella accesa si sospende (se no la
// prenderebbe l'app e non la pagina) e i tasti premuti si leggono solo qui, in questa pagina.
//
// Su Windows la barra non c'è e la voce non compare (il server non manda `barra`). Nel browser, o in una versione
// dell'app senza il ponte, la voce dice qual è la scelta e che si cambia dall'app.

import { DI_SERIE, controllaScorciatoia, daEvento, etichetta, stessa } from './barra-regole.js';
import { statoBarra } from './barra-sezione.js';

const testo = (v) => (typeof v === 'string' ? v : '');

/** Quanto si aspetta la combinazione nuova: come l'app del Mac, che dopo un minuto rimette quella accesa. */
export const REGISTRA_MS = 60000;

/** Il ponte dell'app per Mac, se c'è (solo nella sua finestra). */
function ponteDi(finestra) {
  const p = finestra?.webkit?.messageHandlers?.scorciatoia;
  return p && typeof p.postMessage === 'function' ? p : null;
}

// ───────────────────────────── i clic e i tasti ─────────────────────────────

/** Chiede all'app del Mac (ponte «scorciatoia»); un no del ponte diventa un errore con la sua frase. */
async function chiediAlMac(finestra, corpo) {
  const p = ponteDi(finestra);
  if (!p) throw new Error('Da qui la scorciatoia non si cambia: serve la finestra dell\'assistente installato sul Mac.');
  let r;
  try {
    r = await p.postMessage(corpo);
  } catch (e) {
    throw new Error(`L'app del Mac non ha risposto (${testo(e?.message) || 'errore'}).`);
  }
  return r && typeof r === 'object' ? r : {};
}

function ricorda(stato, ponte) {
  stato.ui.barra = { ...statoBarra(stato.ui), ponte: ponte && ponte.ponte ? ponte : statoBarra(stato.ui).ponte };
}

function tieniEsito(stato, frase, disegna) {
  if (!frase) return;
  stato.ui.esiti.barra = frase;
  setTimeout(() => {
    if (stato.ui.esiti.barra === frase) {
      delete stato.ui.esiti.barra;
      disegna();
    }
  }, 15000);
}

/** La frase quando l'app non prende la combinazione: resta quella di prima. */
function fraseNo(r, nuova, prima) {
  const resta = prima ? ` Resta ${etichetta(prima)}.` : '';
  if (r.errore === 'sistema') {
    return `${etichetta(nuova)} è già usata dal Mac (Impostazioni di Sistema › Tastiera › Abbreviazioni): scegline un'altra.${resta}`;
  }
  return `Il Mac non ha dato ${etichetta(nuova)} all'assistente (forse la usa già lui): scegline un'altra.${resta}`;
}

/**
 * Prende la combinazione nuova: prima l'app del Mac, poi il pannello. Se il pannello non la salva, l'app torna com'era
 * (quella di prima accesa, oppure spenta).
 */
async function prendi(contesto, nuova) {
  const { stato, api, finestra, disegna } = contesto;
  const b = stato.dati?.barra;
  const prima = b?.scorciatoia ?? null;
  const eraAccesa = b?.acceso === true;
  const r = await chiediAlMac(finestra, { cosa: 'prendi', tasto: nuova.tasto, modificatori: nuova.modificatori });
  ricorda(stato, r);
  if (r.ok !== true) throw new Error(fraseNo(r, nuova, eraAccesa ? prima : null));
  let risposta;
  try {
    risposta = await api('/api/barra', { azione: 'scorciatoia', tasto: nuova.tasto, modificatori: nuova.modificatori });
  } catch (e) {
    const indietro = eraAccesa && prima
      ? await chiediAlMac(finestra, { cosa: 'prendi', tasto: prima.tasto, modificatori: prima.modificatori }).catch(() => null)
      : await chiediAlMac(finestra, { cosa: 'spegni' }).catch(() => null);
    ricorda(stato, indietro);
    throw e;
  }
  tieniEsito(stato, [testo(risposta?.messaggio), testo(risposta?.avviso)].filter(Boolean).join(' '), disegna);
}

/** Smette di ascoltare i tasti e rimette la scorciatoia accesa (se non ne è stata presa una nuova). */
function fineRegistra(contesto) {
  const { stato, finestra } = contesto;
  if (contesto.ascolta) {
    finestra.removeEventListener('keydown', contesto.ascolta, true);
    finestra.removeEventListener('blur', contesto.lascia);
    finestra.removeEventListener('hashchange', contesto.lascia);
  }
  clearTimeout(contesto.scade);
  contesto.ascolta = null;
  stato.ui.barra = { ...statoBarra(stato.ui), registra: false };
  return chiediAlMac(finestra, { cosa: 'registra', acceso: false }).then((r) => ricorda(stato, r)).catch(() => {});
}

/** I tasti mentre si registra: si guardano solo qui, e solo finché si registra. */
function ascoltaTasti(contesto) {
  const { stato, finestra, disegna, esegui } = contesto;
  contesto.ascolta = (e) => {
    if (e.isComposing) return;
    e.preventDefault();
    e.stopPropagation();
    const nessuno = !e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey;
    if (e.key === 'Escape' && nessuno) {
      fineRegistra(contesto).then(disegna);
      disegna();
      return;
    }
    const nuova = daEvento(e);
    if (!nuova) return; // solo un modificatore: si aspetta il tasto
    const c = controllaScorciatoia(nuova);
    if (!c.ok) {
      stato.ui.errori.barra = `${etichetta(nuova)}: ${c.perche}`;
      disegna();
      return;
    }
    delete stato.ui.errori.barra;
    const s = c.scorciatoia;
    fineRegistra(contesto).then(() => esegui('barra', () => prendi(contesto, s)));
    disegna();
  };
  // la finestra perde il fuoco (un altro programma davanti), la persona va in un'altra vista o passa il minuto in cui
  // l'app tiene sospesa quella accesa: si smette, così i tasti tornano alla pagina e nessuna combinazione premuta
  // altrove diventa la scorciatoia
  contesto.lascia = () => {
    if (!contesto.ascolta) return;
    fineRegistra(contesto).then(disegna);
    disegna();
  };
  finestra.addEventListener('keydown', contesto.ascolta, true);
  finestra.addEventListener('blur', contesto.lascia);
  finestra.addEventListener('hashchange', contesto.lascia);
  contesto.scade = setTimeout(contesto.lascia, REGISTRA_MS);
}

let contestoAttivo = null;

/**
 * I clic della voce: «Cambia la scorciatoia», «Annulla», «Spegni la barra», «Accendi la barra», «Torna a ⇧⌘2».
 * `finestra` è quella della pagina (window): le prove ne passano una finta.
 */
export function azioneBarra(azione, bersaglio, { stato, api, esegui, disegna, finestra = globalThis.window }) {
  const b = stato.dati?.barra;
  if (!b || stato.ui.inCorso.barra) return;
  const contesto = contestoAttivo && contestoAttivo.finestra === finestra ? contestoAttivo : { stato, api, esegui, disegna, finestra, ascolta: null };
  Object.assign(contesto, { stato, api, esegui, disegna });
  contestoAttivo = contesto;
  delete stato.ui.esiti.barra;
  delete stato.ui.errori.barra;
  switch (azione) {
    case 'barra-cambia':
      if (contesto.ascolta) return;
      stato.ui.barra = { ...statoBarra(stato.ui), registra: true };
      ascoltaTasti(contesto);
      disegna();
      chiediAlMac(finestra, { cosa: 'registra', acceso: true }).then((r) => ricorda(stato, r)).catch((e) => {
        fineRegistra(contesto);
        stato.ui.errori.barra = e.message;
        disegna();
      });
      return;
    case 'barra-annulla':
      fineRegistra(contesto).then(disegna);
      disegna();
      return;
    case 'barra-di-serie':
      esegui('barra', () => prendi(contesto, { tasto: DI_SERIE.tasto, modificatori: [...DI_SERIE.modificatori] }));
      return;
    case 'barra-accendi':
      esegui('barra', () => prendi(contesto, { tasto: b.scorciatoia.tasto, modificatori: b.scorciatoia.modificatori }));
      return;
    case 'barra-spegni':
      esegui('barra', async () => {
        ricorda(stato, await chiediAlMac(finestra, { cosa: 'spegni' }));
        let risposta;
        try {
          risposta = await api('/api/barra', { azione: 'spegni' });
        } catch (e) {
          ricorda(stato, await chiediAlMac(finestra, { cosa: 'prendi', tasto: b.scorciatoia.tasto, modificatori: b.scorciatoia.modificatori }).catch(() => null));
          throw e;
        }
        tieniEsito(stato, testo(risposta?.messaggio), disegna);
      });
      return;
    default:
  }
}

/**
 * All'apertura della pagina, e quando la finestra torna davanti: chiede all'app del Mac com'è la scorciatoia (se c'è
 * il ponte). Nel browser e su Windows non fa niente.
 */
export function collegaBarraRapida({ stato, disegna, finestra = globalThis.window }) {
  if (!ponteDi(finestra)) return;
  let tentato = '';
  const chiedi = () => {
    if (contestoAttivo?.ascolta) return;
    chiediAlMac(finestra, { cosa: 'stato' }).then(async (r) => {
      const prima = JSON.stringify(statoBarra(stato.ui).ponte);
      ricorda(stato, r);
      // l'app tiene una combinazione diversa da quella salvata (un cambio a metà: il pannello non ha salvato e il
      // ritorno indietro non è riuscito): vale quella salvata, una volta sola per ogni differenza
      const b = stato.dati?.barra;
      const diversa = b && r.ponte === true && !r.sospesa && r.registrata === true && !stato.ui.inCorso?.barra &&
        (b.acceso !== true || !stessa(r.scorciatoia, b.scorciatoia));
      const chiave = diversa ? JSON.stringify([b.acceso, b.scorciatoia, r.scorciatoia]) : '';
      if (diversa && chiave !== tentato) {
        tentato = chiave;
        const giusta = b.acceso === true && b.scorciatoia
          ? { cosa: 'prendi', tasto: b.scorciatoia.tasto, modificatori: b.scorciatoia.modificatori }
          : { cosa: 'spegni' };
        ricorda(stato, await chiediAlMac(finestra, giusta).catch(() => null));
      }
      if (JSON.stringify(statoBarra(stato.ui).ponte) !== prima) disegna();
    }).catch(() => {});
  };
  chiedi();
  finestra.addEventListener('focus', chiedi);
}

