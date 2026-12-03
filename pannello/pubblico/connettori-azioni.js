// I clic delle due strade di Slack (connettori.js): quale strada guardare (solo nella pagina) e, per la strada
// «con Claude», «Verifica», «Rileggi adesso» e «Scollega» (POST /api/connettore). La frase della risposta resta nella
// scheda per un po'; un errore lo mostra la scheda stessa.

export function azioneConnettore(azione, bersaglio, { stato, api, esegui, disegna }) {
  const id = bersaglio?.dataset?.id || '';
  if (!id) return;
  if (azione === 'strada-mostra') {
    const strada = bersaglio.dataset.strada === 'chiave' ? 'chiave' : 'claude';
    stato.ui.strade = { ...(stato.ui.strade || {}), [id]: strada };
    disegna();
    return;
  }
  const cosa = azione.slice('connettore-'.length);
  if (!['verifica', 'rileggi', 'scollega'].includes(cosa)) return;
  const chiave = `connettore:${id}`;
  if (stato.ui.inCorso[chiave]) return;
  delete stato.ui.esiti[chiave];
  esegui(chiave, async () => {
    // la verifica aspetta «claude mcp list» fino a un minuto (più il margine per chiuderlo): la pagina aspetta di più
    const risposta = await api('/api/connettore', { azione: cosa, id }, cosa === 'verifica' ? 80000 : 15000);
    if (risposta && typeof risposta.messaggio === 'string') {
      stato.ui.esiti[chiave] = risposta.messaggio;
      // dopo «Scollega» si guarda la strada che resta; dopo «Verifica» quella con Claude
      if (stato.ui.strade) delete stato.ui.strade[id];
      setTimeout(() => {
        delete stato.ui.esiti[chiave];
        disegna();
      }, 15000);
    }
  });
}
