// «Configurati da solo» dalla parte del server del pannello: lo stato per la pagina e le azioni della persona
// (POST /api/configura). Solo con i dati veri. Le azioni arrivano solo dalla pagina, con il token del pannello: il
// cervello non ha una strada per lanciarle (lib/freno.mjs nega i suoi comandi verso il pannello e la cartella dati).
//
// «cerca» e «applica» partono in sottofondo e la risposta torna subito: la pagina segue la barra (/api/tutto, voce
// «configura»). Un sync alla volta: se ne gira già uno (anche quello della porta MCP), si dice e non si parte.

import { ErroreJarvis } from '../errori.mjs';
import { chiediFermo, creaAvanzamento, leggiAvanzamento } from './avanzamento.mjs';
import { PASSI_CERCA, applica, cerca, propostaPerLaPagina, sceltePer } from './cerca.mjs';

const CHI = 'Configurati da solo';
const ID = /^[a-z0-9-]{1,60}$/;

/** L'ultimo lavoro partito in sottofondo (le prove lo aspettano). */
let lavoro = null;
export function ultimoLavoro() {
  return lavoro;
}

/**
 * Lo stato per la pagina: l'avanzamento dell'ultimo sync (in corso o finito) e la proposta dell'ultima ricerca, con gli
 * esiti. `null` con i dati di esempio: lì non si configura niente.
 */
export function configuraPerLaPagina(config, adesso = new Date()) {
  if (config?.modo !== 'vero') return null;
  let avanzamento = null;
  let proposta = null;
  try {
    avanzamento = leggiAvanzamento(config.cartellaDati, adesso);
  } catch {
    avanzamento = null;
  }
  try {
    proposta = propostaPerLaPagina(config.cartellaDati);
  } catch {
    proposta = null;
  }
  return { avanzamento, proposta };
}

function idsDi(corpo) {
  if (corpo?.tutte === true) return null;
  const ids = corpo?.ids;
  if (!Array.isArray(ids) || !ids.length || ids.length > 200 || ids.some((x) => typeof x !== 'string' || !ID.test(x))) {
    throw new ErroreJarvis('Scegli almeno una voce, oppure «Sì a tutte».', { http: 400 });
  }
  return ids;
}

function inSottofondo(promessa, dopo) {
  lavoro = promessa.catch(() => {}).finally(() => {
    try {
      dopo();
    } catch {
      // la pagina si aggiorna comunque al prossimo giro
    }
  });
}

/**
 * Un'azione della pagina:
 * - «cerca»: guarda cosa ha la persona (lib/configura/cerca.mjs) e prepara la proposta; non collega niente. I
 *   connettori del suo Claude solo con `connettori: true` (la spunta nella pagina): `claude mcp list` fa partire per un
 *   momento quelli che sono programmi sul computer. Senza, o con un valore che non è sì/no, non si guardano;
 * - «applica» con `ids` (le voci scelte) o `tutte: true`: collega le fonti scelte e porta i md nella cassetta;
 * - «ferma»: chiede di fermare il sync in corso (del pannello o della porta).
 * @param {object} cosa
 * @param {object} cosa.config
 * @param {object} cosa.corpo il corpo della richiesta
 * @param {Date} [cosa.adesso]
 * @param {object} [cosa.strumenti] per la ricerca e i collegamenti: trovaGh, eseguiGh, comeClaude (e nelle prove casa,
 *   ambiente, limiti, prove, cartelleProgrammi)
 * @param {Function} [cosa.dopo] da chiamare quando un lavoro finisce (il pannello riapplica la configurazione)
 * @returns {Promise<{ ok: true, messaggio: string }>}
 */
export async function azioneConfigura({ config, corpo, adesso = new Date(), strumenti = {}, dopo = () => {} }) {
  if (config?.modo !== 'vero') throw new ErroreJarvis('Con i dati di esempio non si configura niente: lo fai nell\'assistente con i tuoi dati.', { http: 400 });
  const azione = typeof corpo?.azione === 'string' ? corpo.azione : '';
  if (azione === 'ferma') {
    const chiesto = chiediFermo(config.cartellaDati, adesso);
    return { ok: true, messaggio: chiesto ? 'Mi fermo appena finisco il pezzo che sto facendo: quello che è già entrato resta.' : 'Non c\'è niente in corso da fermare.' };
  }
  if (azione === 'cerca') {
    if (corpo.connettori !== undefined && typeof corpo.connettori !== 'boolean') {
      throw new ErroreJarvis('«connettori» è sì o no (true o false).', { http: 400 });
    }
    // creata qui, prima di rispondere: se un altro sync gira, l'errore va alla pagina
    const avanzamento = creaAvanzamento({ cartellaDati: config.cartellaDati, origine: 'pannello', chi: CHI, passi: PASSI_CERCA });
    inSottofondo(cerca({ config, ...strumenti, avanzamento, connettori: corpo.connettori === true }), dopo);
    return { ok: true, messaggio: 'Comincio a guardare cosa hai: la barra ti dice a che punto sono. Non collego niente finché non me lo dici tu.' };
  }
  if (azione === 'applica') {
    const ids = idsDi(corpo);
    const { passi, md, fonti, connettori } = sceltePer(config, ids);
    const avanzamento = creaAvanzamento({ cartellaDati: config.cartellaDati, origine: 'pannello', chi: CHI, passi });
    inSottofondo(applica({ config, ids, ...strumenti, avanzamento }), dopo);
    const pezzi = [
      fonti.length ? `${fonti.length === 1 ? 'collego 1 fonte' : `collego ${fonti.length} fonti`}` : '',
      connettori.length ? `provo ${connettori.length === 1 ? '1 connettore' : `${connettori.length} connettori`} del tuo Claude` : '',
      md.length ? 'porto i tuoi md nella cassetta degli arrivi' : '',
    ].filter(Boolean).join(' e ');
    return { ok: true, messaggio: `Va bene: ${pezzi}. La barra ti dice a che punto sono, e alla fine qui vedi com'è andata ogni voce.` };
  }
  throw new ErroreJarvis('Su «Configurati da solo» puoi fare «cerca», «applica» oppure «ferma».', { http: 400 });
}
