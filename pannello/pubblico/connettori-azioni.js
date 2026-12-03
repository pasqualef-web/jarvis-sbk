// I clic delle due strade (connettori.js): quale strada guardare (solo nella pagina); per la strada «con Claude»
// «Verifica», «Rileggi adesso» e «Scollega» (POST /api/connettore); per GitHub «Usa il gh di questo computer» e «Non
// usare più gh» (POST /api/github-gh); per «Gli altri connettori del tuo Claude» «Guarda», «Accendi» e «Spegni»
// e, per uno da autorizzare, «Riprova» (POST /api/altri-connettori). La frase della risposta resta nella scheda per un po'; un errore lo mostra la scheda.

/** La frase della risposta resta per 15 secondi. */
function tieniEsito(stato, chiave, risposta, disegna) {
  if (!risposta || typeof risposta.messaggio !== 'string') return;
  stato.ui.esiti[chiave] = risposta.messaggio;
  setTimeout(() => {
    delete stato.ui.esiti[chiave];
    disegna();
  }, 15000);
}

export function azioneConnettore(azione, bersaglio, { stato, api, esegui, disegna }) {
  if (azione.startsWith('altri-')) {
    const cosa = azione.slice('altri-'.length);
    if (!['guarda', 'accendi', 'spegni', 'riprova'].includes(cosa)) return;
    const server = bersaglio?.dataset?.server || '';
    if (cosa !== 'guarda' && !server) return;
    const chiave = cosa === 'guarda' ? 'altri:guarda' : `altri:${server}`;
    if (stato.ui.inCorso[chiave]) return;
    delete stato.ui.esiti[chiave];
    // «guarda» aspetta «claude mcp list» fino a un minuto (più il margine per chiuderlo): la pagina aspetta di più
    esegui(chiave, async () => tieniEsito(stato, chiave, await api('/api/altri-connettori', cosa === 'guarda' ? { azione: cosa } : { azione: cosa, server }, cosa === 'guarda' ? 80000 : 15000), disegna));
    return;
  }
  if (azione.startsWith('github-gh-')) {
    const cosa = azione.slice('github-gh-'.length);
    if (!['usa', 'smetti'].includes(cosa)) return;
    const chiave = 'github-gh';
    if (stato.ui.inCorso[chiave]) return;
    delete stato.ui.esiti[chiave];
    esegui(chiave, async () => {
      const risposta = await api('/api/github-gh', { azione: cosa }, 30000);
      if (stato.ui.strade) delete stato.ui.strade.github;
      tieniEsito(stato, chiave, risposta, disegna);
    });
    return;
  }
  const id = bersaglio?.dataset?.id || '';
  if (!id) return;
  if (azione === 'strada-mostra') {
    const voluta = bersaglio.dataset.strada;
    const strada = voluta === 'chiave' ? 'chiave' : voluta === 'gh' && id === 'github' ? 'gh' : 'claude';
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
    // dopo «Scollega» si guarda la strada che resta; dopo «Verifica» quella con Claude
    if (risposta && typeof risposta.messaggio === 'string' && stato.ui.strade) delete stato.ui.strade[id];
    tieniEsito(stato, chiave, risposta, disegna);
  });
}
