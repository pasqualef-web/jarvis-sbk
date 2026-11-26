// Il codice di un task (per esempio «ES-12») ricavato da un testo: il titolo di una PR, il nome di un ramo o di
// una cartella di lavoro. La regola sta nella configurazione (`fonti.orca.codice`), così qui dentro non c'è il
// nome di nessun task manager.

const MASSIMO_SCHEMA = 200;
const MASSIMO_TESTO = 500;

/** La forma di un codice: la stessa che accetta il task manager (vedi lib/manager.mjs). */
const CODICE = /^[A-Za-z0-9_.-]{1,40}$/;

/**
 * Cerca il codice di un task dentro un testo.
 *
 * @param {string} testo dove cercare; si guardano solo i primi 500 caratteri
 * @param {{ schema: string, forma: string } | null} [regola] `schema` è il testo di un'espressione regolare, che
 *   si applica senza distinguere maiuscole e minuscole; `forma` è il modello del codice, con `$1`…`$9` al posto
 *   dei gruppi trovati. Esempio: con schema `es-?(\d+)` e forma `ES-$1`, da `es12-proposta-acme` esce `ES-12`
 * @returns {string|null} il codice, oppure `null`: se la regola manca o non è valida (schema sbagliato o più
 *   lungo di 200 caratteri), se nel testo non si trova niente, o se quello che esce non ha la forma di un codice
 *   (lettere, cifre, `_`, `.` e `-`, al massimo 40 caratteri). Non dà mai errore.
 */
export function codiceTask(testo, regola) {
  if (typeof testo !== 'string' || !regola || typeof regola !== 'object') return null;
  const { schema, forma } = regola;
  if (typeof schema !== 'string' || !schema || schema.length > MASSIMO_SCHEMA) return null;
  if (typeof forma !== 'string' || !forma) return null;

  let espressione;
  try {
    espressione = new RegExp(schema, 'i');
  } catch {
    return null;
  }
  const trovato = espressione.exec(testo.slice(0, MASSIMO_TESTO));
  if (!trovato) return null;

  // un gruppo che non c'è, o che non ha trovato niente, vale come testo vuoto
  const codice = forma.replace(/\$(\d)/g, (_, numero) => trovato[Number(numero)] ?? '');
  return CODICE.test(codice) ? codice : null;
}
