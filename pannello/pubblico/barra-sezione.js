// «La barra rapida» in Personalizza, solo il disegno (come le altre viste: niente DOM, niente rete). I clic e i tasti
// stanno in barra-impostazioni.js, che parla con l'app del Mac e con il pannello.
//
// La voce compare solo dove la barra c'è (il server manda `barra` solo sul Mac). Nella finestra dell'app, con il suo
// ponte «scorciatoia», si cambia la combinazione premendo quella nuova, si spegne e si riaccende; nel browser la voce
// dice soltanto qual è la scelta.

import { stessa } from './barra-regole.js';
import { bottone, errore, esc } from './viste.js';

const testo = (v) => (typeof v === 'string' ? v : '');

/** Lo stato della barra nella pagina (`stato.ui.barra`): cosa dice l'app del Mac e se si sta premendo una combinazione. */
export function statoBarra(ui) {
  const b = ui?.barra && typeof ui.barra === 'object' ? ui.barra : {};
  return { ponte: b.ponte && typeof b.ponte === 'object' ? b.ponte : null, registra: b.registra === true };
}

/** La voce di Personalizza. Vuota dove la barra non c'è (Windows). */
export function sezioneBarraRapida(dati, ui) {
  const b = dati?.barra;
  if (!b || typeof b !== 'object' || !b.scorciatoia) return '';
  const s = statoBarra(ui);
  const u = ui ?? { errori: {}, inCorso: {}, esiti: {} };
  const fermo = u.inCorso?.barra === true;
  const nome = `<strong>${esc(testo(b.etichetta))}</strong> <span class="discreto">(${esc(testo(b.aParole))})</span>`;
  let corpo = '<p class="discreto">Una combinazione di tasti, da qualunque programma, apre una barra piccola al centro dello schermo: ' +
    'scrivi o detti all\'assistente e leggi la risposta, senza aprire questa finestra. La conversazione è la stessa della chat.</p>';

  if (!s.ponte) {
    corpo += `<p class="nota-riga" data-k="barra-scelta">${b.acceso ? `Accesa: ${nome} la apre.` : 'Spenta.'}</p>` +
      '<p class="discreto" data-k="barra-senza-ponte">La scorciatoia si cambia dalla finestra dell\'assistente installato sul Mac, non da un browser.</p>';
    return sezione(corpo);
  }

  if (s.registra) {
    corpo += '<p class="nota-riga" data-k="barra-registra" role="status" aria-live="polite">Premi adesso la combinazione nuova, ' +
      'con Cmd o Ctrl (per esempio Cmd+2 o Ctrl+Opzione+Spazio). Esc annulla.</p>' +
      `<div class="azioni">${bottone({ azione: 'barra-annulla', etichetta: 'Annulla', fermo })}</div>`;
  } else {
    const presa = s.ponte.registrata === true || s.ponte.sospesa === true;
    if (!b.acceso) {
      corpo += `<p class="nota-riga" data-k="barra-scelta">Spenta: la combinazione ${nome} è libera per gli altri programmi.</p>`;
    } else if (presa) {
      corpo += `<p class="nota-riga" data-k="barra-scelta">Accesa: ${nome} apre la barra da qualunque programma; la stessa combinazione la chiude.</p>`;
    } else {
      // il file dice accesa, ma l'app all'accensione non l'ha presa (è del Mac, o di un altro programma)
      corpo += `<p class="nota-riga" data-k="barra-scelta">${nome} non funziona: il Mac non l'ha data all'assistente` +
        `${s.ponte.no === 'sistema' ? ' (è già di un\'abbreviazione del Mac)' : ''}. Scegline un'altra con «Cambia la scorciatoia».</p>`;
    }
    const diSerie = b.diSerie && !stessa(b.scorciatoia, b.diSerie)
      ? bottone({ azione: 'barra-di-serie', etichetta: `Torna a ${testo(b.diSerie.etichetta)}`, fermo })
      : '';
    corpo += '<div class="azioni">' +
      bottone({ azione: 'barra-cambia', etichetta: 'Cambia la scorciatoia', icona: 'personalizza', fermo }) +
      (b.acceso
        ? bottone({ azione: 'barra-spegni', etichetta: 'Spegni la barra', fermo })
        : bottone({ azione: 'barra-accendi', etichetta: 'Accendi la barra', fermo })) +
      diSerie + '</div>';
  }
  const esito = testo(u.esiti?.barra);
  corpo += (esito ? `<p class="fonte-esito" role="status" data-k="esito-barra">${esc(esito)}</p>` : '') + errore(u, 'barra');
  return sezione(corpo);
}

function sezione(corpo) {
  return `<section class="sezione sez-barra" data-k="barra-rapida"><h2 class="titolo-sezione">La barra rapida</h2>${corpo}</section>`;
}
