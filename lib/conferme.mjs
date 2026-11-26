// Le conferme: il sì della persona, dato dal pannello, a UN comando preciso del cervello.
//
// Come gira:
// 1. il cervello prova a lanciare un comando delicato; il gancio lo ferma e ne registra qui la richiesta, con il
//    comando esatto e la cartella così come li ha visti lui (non come li racconta il cervello);
// 2. il cervello chiede il sì con `jarvis.mjs conferma <id> "<perché>"`: nel pannello compare la domanda con il
//    comando esatto;
// 3. se la persona dice sì, il SERVER segna la richiesta come approvata;
// 4. il cervello rilancia lo stesso identico comando: il gancio trova l'approvazione, la consuma e lo lascia
//    passare. Una volta sola, ed entro mezz'ora dal sì.
//
// Sta tutto in `dati/conferme.json`. Il gancio vieta al cervello di toccare quella cartella.

import path from 'node:path';
import crypto from 'node:crypto';
import { ErroreJarvis } from './errori.mjs';
import { aggiornaJson, idCasuale, leggiJson } from './file.mjs';

export const VALIDITA_MS = 30 * 60 * 1000;
const TENUTA_MS = 24 * 3600 * 1000;
const MASSIMO_RICHIESTE = 50;
export const MASSIMO_COMANDO = 4000;

function file(dati) {
  return path.join(dati.cartella, 'conferme.json');
}

function elenco(dato) {
  return Array.isArray(dato?.conferme) ? dato.conferme.filter((c) => c && typeof c === 'object' && typeof c.id === 'string') : [];
}

/** L'impronta di un comando: cambia se cambia anche solo un carattere del comando o la cartella da cui parte. */
export function impronta(comando, cartella) {
  let dove = path.resolve(String(cartella ?? ''));
  if (process.platform === 'win32') dove = dove.toLowerCase();
  return crypto.createHash('sha256').update(`${String(comando).trim()}\n${dove}`).digest('hex');
}

/**
 * Registra che il cervello ha provato a lanciare un comando delicato. La chiama il gancio.
 * Se la stessa richiesta è già in attesa restituisce quella.
 * @returns {{ id: string, nuova: boolean }}
 */
export function registraRichiesta(dati, { comando, cartella, strumento, perche }, adesso = new Date()) {
  const testo = String(comando).trim();
  if (!testo || testo.length > MASSIMO_COMANDO) {
    throw new ErroreJarvis(`Il comando è troppo lungo per chiedere una conferma (al massimo ${MASSIMO_COMANDO} caratteri).`);
  }
  const segno = impronta(testo, cartella);
  let esito = null;
  aggiornaJson(file(dati), { conferme: [] }, (prima) => {
    const ora = adesso.getTime();
    const tenute = elenco(prima).filter((c) => ora - new Date(c.chiesta).getTime() < TENUTA_MS);
    const gia = tenute.find((c) => c.impronta === segno && !c.usata && !c.rifiutata);
    if (gia) {
      esito = { id: gia.id, nuova: false };
      return { conferme: tenute };
    }
    const richiesta = {
      id: `conf_${idCasuale(8)}`,
      impronta: segno,
      comando: testo,
      cartella: path.resolve(String(cartella ?? '')),
      strumento: String(strumento ?? ''),
      perche: String(perche ?? ''),
      chiesta: adesso.toISOString(),
      approvata: null,
      rifiutata: null,
      usata: null,
    };
    esito = { id: richiesta.id, nuova: true };
    // le più vecchie escono per prime: un cervello che chiede a raffica non riempie il disco
    return { conferme: [...tenute, richiesta].slice(-MASSIMO_RICHIESTE) };
  });
  return esito;
}

/** Una richiesta per id, oppure `null`. */
export function leggiRichiesta(dati, id) {
  return elenco(leggiJson(file(dati), null)).find((c) => c.id === id) ?? null;
}

/** Il sì o il no della persona. La chiama solo il server, quando la persona risponde dal pannello. */
export function rispondiRichiesta(dati, id, si, adesso = new Date()) {
  let trovata = false;
  aggiornaJson(file(dati), { conferme: [] }, (prima) => {
    const conferme = elenco(prima);
    const richiesta = conferme.find((c) => c.id === id);
    if (!richiesta || richiesta.usata) return undefined;
    trovata = true;
    richiesta.approvata = si ? adesso.toISOString() : null;
    richiesta.rifiutata = si ? null : adesso.toISOString();
    return { conferme };
  });
  return trovata;
}

/**
 * Consuma l'approvazione di un comando, se c'è: stesso comando, stessa cartella, sì dato da meno di mezz'ora e
 * non ancora usato. La chiama il gancio. Due chiamate insieme: passa una sola.
 * @returns {boolean} vero se il comando può passare (e da adesso l'approvazione è spesa)
 */
export function usaApprovazione(dati, { comando, cartella }, adesso = new Date()) {
  const segno = impronta(comando, cartella);
  let passa = false;
  aggiornaJson(file(dati), { conferme: [] }, (prima) => {
    const conferme = elenco(prima);
    const ora = adesso.getTime();
    const buona = conferme.find((c) => c.impronta === segno && c.approvata && !c.usata && ora - new Date(c.approvata).getTime() < VALIDITA_MS);
    if (!buona) return undefined;
    buona.usata = adesso.toISOString();
    passa = true;
    return { conferme };
  });
  return passa;
}
