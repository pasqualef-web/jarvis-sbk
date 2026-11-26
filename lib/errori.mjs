// Gli errori di Jarvis SBK: sempre con una frase in italiano che si può mostrare alla persona.

export class ErroreJarvis extends Error {
  /**
   * @param {string} messaggio frase in italiano, senza dati tecnici inutili
   * @param {{ codice?: number, http?: number }} [opzioni] codice d'uscita per i comandi, codice HTTP per il pannello
   */
  constructor(messaggio, { codice = 1, http = 400 } = {}) {
    super(messaggio);
    this.name = 'ErroreJarvis';
    this.codice = codice;
    this.http = http;
  }
}

/**
 * Un errore che viene da SBK. `tipo` dice a chi lo riceve cosa farne:
 * - `non-trovato`: SBK ha risposto, ma non conosce quella persona o non ha quella bozza;
 * - `non-raggiungibile`: il comando non parte, non si trova o non risponde in tempo;
 * - `formato`: SBK ha risposto con un testo che l'adattatore non riconosce;
 * - `non-disponibile`: SBK c'è, ma quella cosa oggi non la può dare (una funzione tenuta spenta, dati non
 *   ancora preparati): non è un guasto;
 * - `errore`: SBK ha risposto con un errore suo.
 */
export class ErroreSbk extends ErroreJarvis {
  constructor(messaggio, tipo = 'errore', dettaglio = '') {
    const http = tipo === 'non-trovato' ? 404 : tipo === 'non-raggiungibile' ? 503 : tipo === 'non-disponibile' ? 409 : 502;
    super(messaggio, { codice: 1, http });
    this.name = 'ErroreSbk';
    this.tipo = tipo;
    this.dettaglio = dettaglio;
  }
}
