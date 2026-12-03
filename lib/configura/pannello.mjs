// «Configurati da solo» dalla parte del server del pannello: lo stato per la pagina e le azioni della persona
// (POST /api/configura). Solo con i dati veri. Le azioni arrivano solo dalla pagina, con il token del pannello: il
// cervello non ha una strada per lanciarle (lib/freno.mjs nega i suoi comandi verso il pannello e la cartella dati).

import { ErroreJarvis } from '../errori.mjs';
import { chiediFermo, leggiAvanzamento } from './avanzamento.mjs';

/**
 * Lo stato per la pagina: l'avanzamento dell'ultimo sync (in corso o finito). `null` con i dati di esempio: lì non si
 * configura niente.
 */
export function configuraPerLaPagina(config, adesso = new Date()) {
  if (config?.modo !== 'vero') return null;
  let avanzamento = null;
  try {
    avanzamento = leggiAvanzamento(config.cartellaDati, adesso);
  } catch {
    avanzamento = null;
  }
  return { avanzamento };
}

/**
 * Un'azione della pagina. «ferma»: chiede di fermare il sync in corso (del pannello o della porta).
 * @returns {Promise<{ ok: true, messaggio: string }>}
 */
export async function azioneConfigura({ config, corpo, adesso = new Date() }) {
  if (config?.modo !== 'vero') throw new ErroreJarvis('Con i dati di esempio non si configura niente: lo fai nell\'assistente con i tuoi dati.', { http: 400 });
  const azione = typeof corpo?.azione === 'string' ? corpo.azione : '';
  if (azione === 'ferma') {
    const chiesto = chiediFermo(config.cartellaDati, adesso);
    return { ok: true, messaggio: chiesto ? 'Mi fermo appena finisco il pezzo che sto facendo: quello che è già entrato resta.' : 'Non c\'è niente in corso da fermare.' };
  }
  throw new ErroreJarvis('Su «Configurati da solo» puoi fare «ferma».', { http: 400 });
}
