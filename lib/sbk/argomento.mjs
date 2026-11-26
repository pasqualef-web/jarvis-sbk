// Un testo da passare a SBK come argomento di un comando.

import { ErroreSbk } from '../errori.mjs';

/**
 * Prepara un testo da passare a SBK come argomento: una riga sola, senza caratteri di controllo, con una
 * lunghezza massima, e che non comincia con un trattino (così non può mai essere letto come un'opzione).
 */
export function argomento(testo, massimo = 500) {
  // eslint-disable-next-line no-control-regex
  const pulito = String(testo ?? '').replace(/[\x00-\x1f\x7f]/g, ' ').replace(/\s+/g, ' ').trim().replace(/^[-\s]+/, '');
  if (!pulito) throw new ErroreSbk('Manca il testo da chiedere a SBK.', 'errore');
  return pulito.slice(0, massimo);
}
