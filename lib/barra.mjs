// La barra rapida (solo nell'assistente installato sul Mac): una scorciatoia da qualunque programma apre una barra tipo
// Spotlight per scrivere o dettare all'assistente. Qui c'è la sua scelta: accesa o spenta, e quale scorciatoia.
//
// Sta in `barra.json`, nella cartella dati di chi usa l'assistente (come le scelte di aspetto: mai nel kit, mai nella
// configurazione). Senza il file vale quella di serie, accesa con Cmd+Maiusc+2: così un assistente aggiornato da una
// versione di prima la trova già accesa. La legge anche l'app del Mac all'accensione (mac/Barra.swift), per registrarla
// nel sistema; la cambia solo la pagina, con il token, dopo che l'app ha detto che quella combinazione l'ha presa.
// Le regole (quali tasti, quali combinazioni no) sono in pannello/pubblico/barra-regole.js, le stesse della pagina.

import path from 'node:path';
import { ErroreJarvis } from './errori.mjs';
import { aggiornaJson, leggiJson } from './file.mjs';
import { DI_SERIE, aParole, controllaScorciatoia, etichetta } from '../pannello/pubblico/barra-regole.js';

export const FILE_BARRA = 'barra.json';

/** La scelta salvata, completa: `{ acceso, tasto, modificatori }`. Un file che manca o non va bene vale quella di serie. */
export function leggiBarra(cartellaDati) {
  return completa(leggiJson(path.join(cartellaDati, FILE_BARRA), null));
}

/** Una scelta letta dal file, completata: quello che manca o non va bene vale come la scelta di serie. */
function completa(dato) {
  const d = dato && typeof dato === 'object' && !Array.isArray(dato) ? dato : {};
  const acceso = typeof d.acceso === 'boolean' ? d.acceso : true;
  const c = controllaScorciatoia(d);
  const s = c.ok ? c.scorciatoia : { tasto: DI_SERIE.tasto, modificatori: [...DI_SERIE.modificatori] };
  return { acceso, tasto: s.tasto, modificatori: s.modificatori };
}

/**
 * Lo stato per la pagina (GET /api/tutto, voce `barra`): solo sul Mac, dove c'è l'app che la registra. Su Windows la
 * barra non c'è, e nella pagina la sua voce non compare.
 */
export function barraPerLaPagina(config, { piattaforma = process.platform } = {}) {
  if (piattaforma !== 'darwin') return null;
  const b = leggiBarra(config.cartellaDati);
  const scorciatoia = { tasto: b.tasto, modificatori: b.modificatori };
  return {
    acceso: b.acceso,
    scorciatoia,
    etichetta: etichetta(scorciatoia),
    aParole: aParole(scorciatoia),
    diSerie: { tasto: DI_SERIE.tasto, modificatori: [...DI_SERIE.modificatori], etichetta: etichetta(DI_SERIE) },
    installato: config.installato === true,
  };
}

/**
 * POST /api/barra: `{ azione: 'scorciatoia', tasto, modificatori }` salva una scorciatoia nuova (la pagina la manda
 * dopo che l'app l'ha presa), `{ azione: 'accendi' }` e `{ azione: 'spegni' }` accendono e spengono la barra. Una
 * scorciatoia che non va bene non si salva e resta quella di prima.
 */
export function azioneBarra(config, corpo, { piattaforma = process.platform } = {}) {
  if (piattaforma !== 'darwin') throw new ErroreJarvis('La barra rapida c\'è solo nell\'assistente per Mac.', { http: 409 });
  const azione = corpo?.azione;
  if (!['scorciatoia', 'accendi', 'spegni'].includes(azione)) {
    throw new ErroreJarvis('Sulla barra rapida puoi fare «scorciatoia», «accendi» oppure «spegni».', { http: 400 });
  }
  let controllo = null;
  if (azione === 'scorciatoia') {
    controllo = controllaScorciatoia(corpo);
    if (!controllo.ok) throw new ErroreJarvis(controllo.perche, { http: 400 });
  }
  aggiornaJson(path.join(config.cartellaDati, FILE_BARRA), null, (prima) => {
    if (azione === 'scorciatoia') return { acceso: true, tasto: controllo.scorciatoia.tasto, modificatori: controllo.scorciatoia.modificatori };
    return { ...completa(prima), acceso: azione === 'accendi' };
  });
  const stato = barraPerLaPagina(config, { piattaforma });
  const messaggio = azione === 'spegni'
    ? 'Barra rapida spenta: la scorciatoia è libera per gli altri programmi.'
    : `Barra rapida accesa: ${stato.etichetta} (${stato.aParole}) la apre da qualunque programma.`;
  return { ok: true, messaggio, ...(controllo?.avviso ? { avviso: controllo.avviso } : {}), barra: stato };
}
