// Chi è la persona, per SBK: `sbk.config.json` nella cartella dati di SBK (`owner`, `own_emails`, `own_names`), senza
// il quale SBK non distingue il proprietario dagli altri (sbk-contenitore/prepara.py, `controlla_configurazione`).
//
// Nell'assistente installato non lo scrive nessuno a mano: si ricava da quello che l'assistente sa già. Il nome che la
// persona ha scelto nel benvenuto, il profilo delle fonti collegate (Slack dice nome ed email, la posta il suo
// indirizzo: lib/collega/dirette.mjs e lib/collega/connettori.mjs) e, se le fonti non dicono un'email, quella che la
// persona scrive nel benvenuto o in Collega (sbk-incluso.json). Niente di nostro scritto nel programma.

import fs from 'node:fs';
import path from 'node:path';
import { ioDalleDirette } from '../collega/dirette.mjs';
import { ioDaiConnettori } from '../collega/connettori.mjs';
import { leggiJson, scriviJson } from '../file.mjs';
import { emailValida, leggiSceltaSbk } from './incluso.mjs';

function unici(valori) {
  const visti = new Set();
  return valori.filter((v) => {
    const chiave = v.toLowerCase();
    if (visti.has(chiave)) return false;
    visti.add(chiave);
    return true;
  });
}

/**
 * Chi sei, da quello che l'assistente sa: `{ owner, email, nomi, mancano }`. `mancano` dice cosa serve ancora a SBK
 * («nome», «email»). L'email scritta dalla persona viene prima (è quella della sua casella); il nome per intero (con
 * il cognome, di solito dal profilo di Slack) prima di quello scelto nel benvenuto.
 * @param {object} config configurazione normalizzata
 */
export function chiSeiPerSbk(config) {
  let io = { nomi: [], email: [] };
  try {
    io = ioDaiConnettori(config.cartellaDati, ioDalleDirette(config.cartellaDati, config));
  } catch {
    // le fonti non si leggono: resta quello che la persona ha scritto
  }
  const scelta = leggiSceltaSbk(config.cartellaDati);
  const email = unici([scelta.email, ...io.email].filter(emailValida).map((e) => e.trim().toLowerCase()));
  const nomi = unici(io.nomi.map((n) => String(n).replace(/\s+/g, ' ').trim()).filter((n) => n && n.length <= 120 && !n.includes('@') && n.toLowerCase() !== 'tu'));
  const owner = nomi.find((n) => n.includes(' ')) ?? nomi[0] ?? null;
  const mancano = [...(owner ? [] : ['nome']), ...(email.length ? [] : ['email'])];
  return { owner, email, nomi, mancano };
}

/**
 * Scrive `sbk.config.json` da `chiSeiPerSbk`, se è cambiato. Tiene quello che c'è già (le altre voci di SBK), salvo
 * `owner`, `own_emails`, `own_names` ed `enabled_sources` (vuoto: SBK prende tutte le sorgenti, compresa quella di
 * Jarvis). Senza nome o senza email non scrive niente e lo dice.
 * @returns {{ ok: boolean, scritto?: boolean, mancano: string[] }}
 */
export function scriviConfigSbk(config) {
  const chi = chiSeiPerSbk(config);
  if (chi.mancano.length) return { ok: false, mancano: chi.mancano };
  const file = path.join(config.sbk.cartellaDati, 'sbk.config.json');
  const prima = leggiJson(file, null);
  const base = prima && typeof prima === 'object' && !Array.isArray(prima) ? prima : {};
  const abilitate = Array.isArray(base.enabled_sources) && (base.enabled_sources.length === 0 || base.enabled_sources.includes('jarvis')) ? base.enabled_sources : [];
  const dopo = {
    ...base,
    owner: chi.owner,
    own_emails: chi.email,
    own_names: unici(chi.nomi.map((n) => n.toLowerCase())),
    enabled_sources: abilitate,
  };
  if (JSON.stringify(prima) === JSON.stringify(dopo)) return { ok: true, scritto: false, mancano: [] };
  fs.mkdirSync(config.sbk.cartellaDati, { recursive: true });
  // in UTF-8 senza BOM: SBK salterebbe un file con il BOM (sbk_config.py)
  scriviJson(file, dopo);
  return { ok: true, scritto: true, mancano: [] };
}

/** La frase per quando SBK non sa ancora chi sei. */
export function fraseChiSei(mancano) {
  const cosa = mancano.includes('nome') && mancano.includes('email') ? 'il tuo nome e la tua email'
    : mancano.includes('nome') ? 'il tuo nome' : 'la tua email';
  return `SBK non sa ancora chi sei: gli servono ${cosa}, per distinguerti dalle persone con cui lavori. Scrivili in Collega, «Memoria SBK» (oppure collega Slack o la posta, che li dicono da sé).`;
}
