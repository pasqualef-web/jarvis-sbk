// Il travaso dalla porta MCP sulla barra del sync. La barra e il suo file sono di lib/configura/avanzamento.mjs (la
// stessa di «Configurati da solo»): qui c'è solo il legame con gli strumenti della porta, che arrivano uno per
// volta (`a_che_punto` con il passo, `manda_*`), mentre la barra vuole un sync aperto, i suoi passi e la sua fine.
//
// Un travaso per processo della porta e per cartella dati: lo apre `inizio` (o il primo passo, se l'altra parte non
// l'ha detto), ogni passo nuovo chiude quello di prima come fatto, `fine` chiude il sync con il riassunto. Il
// riassunto mette quello che è entrato e quello che aspetta il «Tieni» contandolo nella cassetta, non dalle parole
// dell'altra parte: le sue parole vanno solo nelle note. Mai una barra finta: senza il modulo della barra, `false`.

import { ErroreJarvis } from '../errori.mjs';
import { contiArrivi } from './cassetta.mjs';

async function facoltativo(percorso) {
  try {
    return await import(percorso);
  } catch (e) {
    if (e?.code === 'ERR_MODULE_NOT_FOUND') return null;
    throw e;
  }
}

const barra = await facoltativo('../configura/avanzamento.mjs');

/** I passi del travaso, nell'ordine in cui l'altra parte li fa (gli id sono quelli dello strumento `a_che_punto`). */
export const PASSI_TRAVASO = Object.freeze([
  { id: 'md', titolo: 'I tuoi md' },
  { id: 'persone', titolo: 'Persone e fatti' },
  { id: 'fonti', titolo: 'Le fonti' },
  { id: 'connettori', titolo: 'I connettori' },
]);
const ID_PASSI = new Set(PASSI_TRAVASO.map((p) => p.id));

/** cartellaDati → { comandi, origine, attuale, ora, fermato } */
const aperti = new Map();

/** Vero se questa versione ha la barra del sync. */
export function avanzamentoDisponibile() {
  return typeof barra?.creaAvanzamento === 'function';
}

/** Dopo «Ferma» dalla pagina, per mezz'ora la porta non ricomincia il travaso (nemmeno con `inizio`). */
const PAUSA_DOPO_FERMA_MS = 30 * 60 * 1000;

function apri(cartellaDati, origine, adesso) {
  const vecchio = aperti.get(cartellaDati);
  if (vecchio?.fermato && adesso.getTime() - (vecchio.fermatoAlle?.getTime() ?? 0) < PAUSA_DOPO_FERMA_MS) {
    throw new ErroreJarvis('La persona ha fermato il travaso dalla pagina dell\'assistente: non ricominciare da solo. Se vuole riprenderlo, te lo chiede lei.', { http: 409 });
  }
  if (vecchio && !vecchio.chiuso) {
    vecchio.ora = adesso;
    vecchio.comandi.fine({ stato: 'fermato', riassunto: { note: ['Ricominciato da capo.'] } });
  }
  const stato = { origine: origine?.id ?? '', attuale: null, ora: adesso, fermato: false, chiuso: false, comandi: null };
  // un sync alla volta: se ne sta andando un altro («Configurati da solo»), l'errore 409 dice chi
  stato.comandi = barra.creaAvanzamento({
    cartellaDati,
    origine: 'porta',
    chi: origine?.nome ? `${origine.nome}`.slice(0, 80) : 'la porta',
    passi: PASSI_TRAVASO,
    orologio: () => stato.ora,
  });
  aperti.set(cartellaDati, stato);
  return stato;
}

function riassunto(cartellaDati, origine, parole) {
  const conti = contiArrivi(cartellaDati, origine || null);
  const voci = (perTipo) => Object.entries(perTipo).filter(([, n]) => n > 0).map(([cosa, quanti]) => ({ cosa, quanti }));
  const note = String(parole ?? '').split('\n').map((r) => r.trim()).filter(Boolean).slice(0, 10);
  return { entrati: voci(conti.perTipo), aspettano: voci(conti.inAttesaPerTipo), nonRiusciti: [], note };
}

/**
 * Segna un passo del travaso sulla barra. `true` se la barra l'ha preso, `false` se questa versione non ce l'ha.
 * @param {string} cartellaDati
 * @param {{ origine: { id: string, nome: string }, passo: 'inizio'|'md'|'persone'|'fonti'|'connettori'|'fine', fatti?: number, totale?: number, nota?: string, riassunto?: string }} cosa
 */
export function segnaAvanzamento(cartellaDati, { origine, passo, fatti, totale, nota, riassunto: parole } = {}, adesso = new Date()) {
  if (!avanzamentoDisponibile()) return false;
  const conta = (n) => (Number.isInteger(n) && n >= 0 ? n : null);
  if (passo === 'inizio') {
    apri(cartellaDati, origine, adesso);
    return true;
  }
  let s = aperti.get(cartellaDati);
  if (passo === 'fine') {
    if (!s || s.chiuso) return true;
    s.ora = adesso;
    if (s.attuale) s.comandi.fatto(s.attuale);
    s.comandi.fine({ riassunto: riassunto(cartellaDati, s.origine, parole) });
    s.chiuso = true;
    return true;
  }
  if (!ID_PASSI.has(passo)) throw new ErroreJarvis(`Passo sconosciuto: ${PASSI_TRAVASO.map((p) => p.id).join(', ')}, oppure inizio e fine.`, { http: 400 });
  if (!s || s.chiuso) s = apri(cartellaDati, origine, adesso);
  s.ora = adesso;
  const frase = typeof nota === 'string' && nota.trim() ? nota.trim().slice(0, 200) : null;
  if (s.attuale !== passo) {
    if (s.attuale) s.comandi.fatto(s.attuale);
    s.comandi.passo(passo, { totale: conta(totale), frase });
    s.attuale = passo;
  } else if (frase) {
    s.comandi.frase(passo, frase);
  }
  if (conta(fatti) !== null) s.comandi.conta(passo, conta(fatti), conta(totale) ?? undefined);
  return true;
}

/**
 * Vero se la persona ha fermato dalla pagina il travaso aperto da questa porta. Il sync si chiude come «fermato» e
 * resta fermo finché l'altra parte non ricomincia con `inizio`.
 */
export function fermatoDallaPersona(cartellaDati, _origine, adesso = new Date()) {
  const s = aperti.get(cartellaDati);
  if (!s) return false;
  if (s.fermato) return true;
  if (s.chiuso) return false;
  s.ora = adesso;
  if (s.comandi.fermato()) {
    s.fermato = true;
    s.fermatoAlle = adesso;
    s.comandi.fine({ riassunto: riassunto(cartellaDati, s.origine, 'Fermato dalla persona.') });
    s.chiuso = true;
    return true;
  }
  return false;
}

/** Per le prove: dimentica i travasi aperti in questo processo. */
export function _chiudiTuttoPerProve() {
  aperti.clear();
}
