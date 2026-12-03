// La preparazione di SBK una volta al giorno, fatta dal giro, se la persona la accende.
//
// Di base resta a mano (`node jarvis.mjs sbk-prepara --vero`). Con `sbk.contenitore.ogniGiorno: "HH:MM"` nella
// configurazione il giro la lancia da solo una volta al giorno, dopo quell'ora e solo nell'orario di lavoro
// (`fonti.orario`). Parte in sottofondo: il giro e gli ordini non la aspettano. Com'è andata si scrive in
// `sbk-preparazione.json` (anche quando la lancia la persona: quel giorno il giro non la rifà) e, una riga, in chat.
//
// Con SBK incluso nell'assistente installato (lib/sbk/incluso.mjs) è accesa di serie, e la prima parte appena le fonti
// hanno dato qualcosa, a qualunque ora: chi ha appena installato vede la memoria riempirsi subito. Finché non c'è
// niente da dare a SBK, o SBK non sa ancora chi sei, aspetta senza contarla come non riuscita (`rimanda`).

import fs from 'node:fs';
import path from 'node:path';
import { ErroreJarvis } from '../errori.mjs';
import { leggiJson, scriviJson } from '../file.mjs';
import { giornoLocale, istanteValido, oraLocale } from '../ore.mjs';
import { preparaSbk } from './contenitore.mjs';

/** Una preparazione «in corso» da più di tanto è rimasta da un processo caduto: non blocca più. */
const MINUTI_IN_CORSO = 90;

function file(dati) {
  return path.join(dati.cartella, 'sbk-preparazione.json');
}

export function leggiPreparazione(dati) {
  return leggiJson(file(dati), null);
}

/** Da quando gira una preparazione (un `Date`), oppure `null`. Una «in corso» da più di 90 minuti non conta più. */
export function preparazioneInCorso(ultima, adesso) {
  if (!ultima?.inCorso || !istanteValido(ultima.dal)) return null;
  const dal = new Date(ultima.dal);
  return adesso.getTime() - dal.getTime() < MINUTI_IN_CORSO * 60000 ? dal : null;
}

/** L'errore in una riga che si può scrivere in chat e nel file: i nostri messaggi sì, quelli inattesi no. */
function motivo(errore) {
  return errore instanceof ErroreJarvis ? errore.message : 'errore inatteso.';
}

/** Com'è andato ogni passo, per la scheda «Memoria SBK» in Collega: nome, esito e secondi. Soli numeri ed esiti. */
function passiDi(esito) {
  const passi = [];
  for (const p of Array.isArray(esito?.passi) ? esito.passi : []) {
    if (p && typeof p === 'object') passi.push({ nome: String(p.nome).slice(0, 60), esito: p.codice === 0 ? 'fatto' : 'errore', secondi: Number(p.secondi) || 0 });
  }
  for (const p of Array.isArray(esito?.gratuiti) ? esito.gratuiti : []) {
    if (!p || typeof p !== 'object') continue;
    const comeE = p.saltato ? 'saltato' : p.codice === 0 || p.avviso === 'nome composto' ? 'fatto' : 'errore';
    passi.push({ nome: String(p.nome).slice(0, 60), esito: comeE, secondi: Number(p.secondi) || 0, ...(p.saltato ? { perche: String(p.saltato).slice(0, 120) } : {}) });
  }
  return passi.slice(0, 12);
}

/** Quello che si ricorda di una preparazione: soli numeri ed esiti. */
function ricordo(adesso, esito) {
  const nonRiusciti = (Array.isArray(esito?.gratuiti) ? esito.gratuiti : [])
    .filter((p) => p && p.codice !== 0 && p.avviso !== 'nome composto')
    .map((p) => String(p.nome).slice(0, 60));
  const c = esito?.conoscenza;
  const g = esito?.grafo;
  return {
    giorno: giornoLocale(adesso),
    quando: new Date().toISOString(),
    inCorso: false,
    ok: esito?.ok === true,
    persone: Number.isInteger(esito?.persone) ? esito.persone : null,
    conoscenza: c && typeof c === 'object' ? { persone: c.persone ?? 0, fatti: c.fatti ?? 0, impegni: c.impegni ?? 0 } : null,
    grafo: g && typeof g === 'object' ? { persone: g.persone ?? 0, legami: g.legami ?? 0, gruppi: g.gruppi ?? 0 } : null,
    passi: passiDi(esito),
    nonRiusciti,
    errore: esito?.ok === true ? null : String(esito?.errore ?? 'motivo sconosciuto').slice(0, 300),
  };
}

/**
 * Fa una preparazione ricordandola: «in corso» mentre gira, poi com'è andata. La usano il giro e il comando
 * `sbk-prepara`. Se `fai` dà errore lo ricorda come non riuscita e rilancia l'errore.
 * @param {{ dati: object, adesso: Date, fai: () => Promise<object> }} cosa
 * @returns {Promise<{ esito: object, fatta: object }>}
 */
export async function preparaRicordando({ dati, adesso, fai }) {
  const ultima = leggiPreparazione(dati);
  scriviJson(file(dati), { ...(ultima ?? {}), inCorso: true, dal: adesso.toISOString() });
  let esito;
  try {
    esito = await fai();
  } catch (errore) {
    scriviJson(file(dati), ricordo(adesso, { ok: false, errore: motivo(errore) }));
    throw errore;
  }
  // non c'era ancora niente da fare (niente da dare a SBK, o SBK non sa chi sei): resta il ricordo di prima
  if (esito?.rimanda === true) {
    if (ultima) scriviJson(file(dati), { ...ultima, inCorso: false });
    else fs.rmSync(file(dati), { force: true });
    return { esito, fatta: null };
  }
  const fatta = ricordo(adesso, esito);
  scriviJson(file(dati), fatta);
  return { esito, fatta };
}

/**
 * Va lanciata adesso? Funzione pura.
 * `storicoAperto`: il cervello sta leggendo lo storico (un ordine «storico» nuovo o preso). Si aspetta che finisca: lo
 * aggiunge ai file per SBK, e una preparazione partita prima lo perderebbe fino al giorno dopo.
 * @param {{ config: object, ultima: object|null, adesso: Date, inOrarioDiLavoro: boolean, storicoAperto?: boolean }} cosa
 */
export function deveAggiornare({ config, ultima, adesso, inOrarioDiLavoro, storicoAperto = false }) {
  const ogniGiorno = config.sbk.contenitore?.ogniGiorno;
  if (config.modo !== 'vero' || config.sbk.tipo !== 'comando' || config.sbk.contratto !== 'cli' || !ogniGiorno) return false;
  if (storicoAperto || preparazioneInCorso(ultima, adesso)) return false;
  // SBK incluso, mai preparato: la prima parte subito, a qualunque ora (se non c'è niente da dare, aspetta: `rimanda`)
  if (config.sbk.incluso && !ultima?.giorno) return true;
  if (!inOrarioDiLavoro || oraLocale(adesso) < ogniGiorno) return false;
  return ultima?.giorno !== giornoLocale(adesso);
}

/**
 * La riga in chat dopo una preparazione fatta dal giro. `incluso`: SBK incluso nell'assistente installato, che si
 * riprepara a mano da Collega e non dal terminale.
 */
export function messaggioPreparazione(fatta, { incluso = false } = {}) {
  if (!fatta.ok) {
    const perche = /[.!?]$/.test(fatta.errore) ? fatta.errore : `${fatta.errore}.`;
    return `L'aggiornamento di SBK di oggi non è riuscito: ${perche} Si riprova domani, oppure a mano con ${incluso ? '«Prepara adesso» in Collega, «Memoria SBK»' : '«node jarvis.mjs sbk-prepara --vero»'}.`;
  }
  const c = fatta.conoscenza;
  const conoscenza = c ? `, ${c.persone} profili con ${c.fatti} fatti e ${c.impegni} impegni` : '';
  const g = fatta.grafo;
  const rete = g ? `, una rete di ${g.persone} persone con ${g.legami} legami` : '';
  const storti = fatta.nonRiusciti.length > 0 ? ` Non riuscito: ${fatta.nonRiusciti.join(', ')} (${incluso ? 'passo per passo in Collega, «Memoria SBK»' : 'il dettaglio è nel registro di SBK, l3/logs/jarvis-prepara.log'}).` : '';
  return `SBK aggiornato da solo: conosce ${fatta.persone ?? '?'} persone${conoscenza}${rete}.${storti}`;
}

/**
 * La lancia, se va lanciata. Non dà mai errore: com'è andata la scrive.
 * @param {object} cosa
 * @param {(cosa: object) => Promise<object>} [cosa.prepara] al posto di `preparaSbk`, per le prove
 * @returns {Promise<object|null>} com'è andata, oppure `null` se non era il momento
 */
export async function aggiornaSbkSeServe({ config, dati, adesso = new Date(), inOrarioDiLavoro, prepara = preparaSbk }) {
  const storicoAperto = dati.ordiniAperti().some((o) => o.tipo === 'storico');
  if (!deveAggiornare({ config, ultima: leggiPreparazione(dati), adesso, inOrarioDiLavoro, storicoAperto })) return null;
  let fatta;
  try {
    ({ fatta } = await preparaRicordando({ dati, adesso, fai: () => prepara({ config, dati, adesso }) }));
    if (!fatta) return null;
  } catch (errore) {
    // di solito l'ha già scritta preparaRicordando; se invece era la scrittura del file a non riuscire, lì c'è ancora
    // quella di prima: allora si dice da qui
    const scritta = leggiPreparazione(dati);
    fatta = scritta && !scritta.inCorso && scritta.ok === false && scritta.giorno === giornoLocale(adesso) ? scritta : ricordo(adesso, { ok: false, errore: motivo(errore) });
  }
  dati.aggiungiMessaggio({ da: 'sistema', testo: messaggioPreparazione(fatta, { incluso: config.sbk.incluso === true }) });
  return fatta;
}
