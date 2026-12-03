// Slack, la posta e il calendario con due strade, nella pagina «Collega» e nel benvenuto dell'assistente installato:
// - «Con Claude», la prima e consigliata: il connettore ufficiale che la persona ha già nel suo Claude, un clic su
//   claude.ai. «Verifica» controlla che ci sia e sia collegato (senza usare il piano e senza vedere chiavi); poi lo
//   legge il cervello, solo ad assistente acceso;
// - «Con una chiave tua», quella di sempre (la scheda di viste.js): il pannello legge anche ad assistente spento.
//
// Funzioni pure come quelle di viste.js, da cui prendono gli attrezzi: dallo stato (`dati.connettori` e
// `dati.dirette`, da GET /api/tutto) danno HTML già protetto. Quale strada si sta guardando sta in `ui.strade` (la
// tiene app.js); la strada scelta davvero la decide il server (l'ultima collegata vince).

import { bottone, errore, esc, icona, plurale, tempoFa } from './viste.js';

const testo = (v) => (typeof v === 'string' ? v : '');
const finito = (v) => typeof v === 'number' && Number.isFinite(v);
const lista = (v) => (Array.isArray(v) ? v : []);

/** La pagina dei connettori del proprio account Claude. */
export const LINK_CONNETTORI_CLAUDE = 'https://claude.ai/settings/connectors';

/** La fonte ha le due strade? Solo se il server manda il suo stato «con Claude» (assistente installato, dati veri). */
export function conDueStrade(fonte, dati) {
  const c = dati?.connettori;
  return Boolean(c && typeof c === 'object' && c[fonte?.id] && typeof c[fonte.id] === 'object');
}

/** La strada da mostrare: quella scelta a mano nella pagina, altrimenti quella collegata, altrimenti «con Claude». */
export function stradaMostrata(fonte, dati, ui) {
  const scelta = ui?.strade?.[fonte.id];
  if (scelta === 'claude' || scelta === 'chiave') return scelta;
  const d = dati?.dirette?.[fonte.id];
  return d?.collegata === true && d.strada !== 'claude' ? 'chiave' : 'claude';
}

/**
 * Le parole di ogni fonte per la strada «con Claude»: il servizio del connettore, per chi vale, i passi, cosa non fa e
 * cosa passa da Claude. `genere` e `oggetto` per le frasi («Slack lo leggo», «la posta la leggo»).
 */
const TESTI_CLAUDE = {
  slack: {
    servizio: 'Slack', genere: 'm', oggetto: 'Slack',
    vale: '',
    passi: [
      'Apri claude.ai nel browser ed entra con lo stesso account che usi nel tuo Claude Code (quello del cervello).',
      'Vai in Impostazioni, poi Connettori. Se Slack non è nell\'elenco, cercalo fra i connettori da aggiungere.',
      'Premi «Collega» (Connect), entra nel tuo Slack e premi «Consenti». Se in azienda usate Claude Team o Enterprise e Slack non si può aggiungere, deve attivarlo prima chi amministra Claude.',
      'Torna qui e premi «Verifica».',
    ],
    solaLettura: 'Solo in lettura: non scrivo, non reagisco e non creo bozze in Slack. Gli strumenti che scrivono sono negati dal programma.',
    cosaPassa: 'Con questa strada i messaggi li legge il tuo Claude: il testo passa da Claude e resta nella cronologia della sessione su questo computer. Nei file dell\'assistente salvo solo chi, quando e dove.',
    prima: 'prima l\'ultima settimana, poi le tre prima',
  },
  posta: {
    servizio: 'Gmail', genere: 'f', oggetto: 'la posta',
    vale: 'Vale per Gmail, anche quello dell\'azienda (Google Workspace). Con un\'altra posta usa «Con una chiave tua».',
    passi: [
      'Apri claude.ai nel browser ed entra con lo stesso account che usi nel tuo Claude Code (quello del cervello).',
      'Vai in Impostazioni, poi Connettori. Se Gmail non è nell\'elenco, cercalo fra i connettori da aggiungere.',
      'Premi «Collega» (Connect), scegli il tuo account Google e premi «Consenti». Se in azienda usate Claude Team o Enterprise e Gmail non si può aggiungere, deve attivarlo prima chi amministra Claude.',
      'Torna qui e premi «Verifica».',
    ],
    solaLettura: 'Solo in lettura: non invio, non rispondo, non inoltro, non creo bozze e non cambio etichette. Gli strumenti che scrivono sono negati dal programma.',
    cosaPassa: 'Con questa strada le email le legge il tuo Claude: il testo passa da Claude e resta nella cronologia della sessione su questo computer. Nei file dell\'assistente salvo solo chi, quando e l\'oggetto, mai il testo.',
    prima: 'prima l\'ultima settimana, poi le tre prima',
  },
  calendario: {
    servizio: 'Google Calendar', genere: 'm', oggetto: 'il calendario',
    vale: 'Vale per Google Calendar. Con Outlook usa «Con una chiave tua».',
    passi: [
      'Apri claude.ai nel browser ed entra con lo stesso account che usi nel tuo Claude Code (quello del cervello).',
      'Vai in Impostazioni, poi Connettori. Se Google Calendar non è nell\'elenco, cercalo fra i connettori da aggiungere.',
      'Premi «Collega» (Connect), scegli il tuo account Google e premi «Consenti». Se in azienda usate Claude Team o Enterprise e Google Calendar non si può aggiungere, deve attivarlo prima chi amministra Claude.',
      'Torna qui e premi «Verifica».',
    ],
    solaLettura: 'Solo in lettura: non creo, non sposto e non cancello eventi, e non rispondo agli inviti. Gli strumenti che scrivono sono negati dal programma.',
    cosaPassa: 'Con questa strada il calendario lo legge il tuo Claude: titoli e descrizioni passano da Claude e restano nella cronologia della sessione su questo computer. Nei file dell\'assistente salvo solo chi, quando e il titolo; le riunioni dei prossimi giorni vanno anche in «Oggi».',
    prima: 'prima le riunioni di oggi e dei prossimi giorni e l\'ultima settimana, poi le tre settimane prima',
  },
};

function testiDi(fonte) {
  return TESTI_CLAUDE[fonte?.id] ?? { servizio: fonte?.nome ?? '', genere: 'm', oggetto: fonte?.nome ?? '', vale: '', passi: [], solaLettura: '', cosaPassa: '', prima: '' };
}

/** «Slack lo leggo», «la posta la leggo»: il pronome giusto. */
const lo = (t) => (t.genere === 'f' ? 'la' : 'lo');
const maiuscola = (x) => (x ? x[0].toUpperCase() + x.slice(1) : x);

/** La barra della storia letta: quante settimane su quante. */
function barraStoria(st) {
  const lette = finito(st?.lette) ? st.lette : 0;
  const tutte = finito(st?.settimane) && st.settimane > 0 ? st.settimane : 4;
  const quanto = Math.min(100, Math.round((lette / tutte) * 100));
  const dice = st?.finita === true
    ? `Le ultime ${tutte} settimane: lette tutte. Adesso leggo solo il nuovo.`
    : `Storia: ${String(lette).replace('.', ',')} ${lette === 1 ? 'settimana' : 'settimane'} su ${tutte}, a fette di una settimana per lettura.`;
  return `<div class="lettura" data-k="storia"><p class="lettura-testo"><span>${esc(dice)}</span></p>` +
    `<div class="lettura-barra" aria-hidden="true"><span class="lettura-pieno w-${Math.round(quanto / 5) * 5}"></span></div></div>`;
}

/** La strada «con Claude»: i passi e «Verifica», oppure com'è (ultima lettura, storia, tetti) con «Rileggi» e «Scollega». */
function corpoClaude(fonte, dati, adesso, u) {
  const c = dati.connettori[fonte.id];
  const d = dati?.dirette?.[fonte.id] ?? {};
  const chiave = `connettore:${fonte.id}`;
  const fermo = Boolean(u.inCorso?.[chiave]);
  const cervelloAcceso = dati?.cervello?.acceso === true;
  const minuti = finito(c.minuti) ? c.minuti : 30;
  const t = testiDi(fonte);
  let corpo = '';
  if (c.acceso === true) {
    corpo += `<p class="diretta-chi" data-k="chi">${icona('spunta')}<span>Collegato con il connettore «${esc(testo(c.nome) || testo(c.connettore))}» del tuo Claude.</span></p>`;
    // la verità: si aggiorna solo con l'assistente acceso
    corpo += `<p class="nota-riga" data-k="solo-acceso">Si aggiorna solo con l'assistente acceso (a leggere è il cervello): al massimo ogni ${esc(String(minuti))} minuti, negli orari di lavoro.</p>`;
    if (!cervelloAcceso) {
      corpo += `<p class="nota-riga" data-k="cervello-spento">Adesso il cervello è spento: ${esc(t.oggetto)} non si aggiorna. Accendilo in <a href="#personalizza">Personalizza</a> e ${lo(t)} leggo subito.</p>`;
    }
    if (testo(c.errore)) corpo += `<p class="errore" role="alert" data-k="errore-lettura">${icona('avviso')}<span>L'ultima lettura non è riuscita: ${esc(c.errore)}</span></p>`;
    const conti = c.conti && typeof c.conti === 'object' ? c.conti : {};
    const pezzi = [];
    if (finito(conti.riunioni) && conti.riunioni > 0) pezzi.push(plurale(conti.riunioni, '1 riunione', `${conti.riunioni} riunioni`));
    if (finito(conti.messaggi) && conti.messaggi > 0) pezzi.push(fonte.id === 'posta' ? plurale(conti.messaggi, '1 email', `${conti.messaggi} email`) : plurale(conti.messaggi, '1 messaggio', `${conti.messaggi} messaggi`));
    if (finito(conti.persone) && conti.persone > 0) pezzi.push(plurale(conti.persone, '1 persona', `${conti.persone} persone`));
    corpo += testo(c.letta)
      ? `<p class="discreto" data-k="conti">${esc([`${t.genere === 'f' ? 'letta' : 'letto'} ${tempoFa(c.letta, adesso)}`, pezzi.length ? `nell'ultima lettura ${pezzi.join(', ')}` : ''].filter(Boolean).join(' · '))}</p>`
      : `<p class="discreto" data-k="conti">${cervelloAcceso ? 'Non ho ancora letto niente: la prima lettura parte al prossimo giro.' : 'Non ho ancora letto niente.'}</p>`;
    if (c.storia && typeof c.storia === 'object') corpo += barraStoria(c.storia);
    if (c.giro?.tetto === true) {
      const cose = fonte.id === 'calendario' ? 'riunioni' : fonte.id === 'posta' ? 'email' : 'messaggi';
      corpo += `<p class="discreto" data-k="tetto">Nell'ultima lettura ho raggiunto il tetto (${esc(String(c.tetti?.chiamate ?? 25))} chiamate, ${esc(String(c.tetti?.messaggi ?? 300))} ${cose}): il resto lo leggo alla prossima.</p>`;
    }
    // gli strumenti che il cervello vede nel connettore: quelli che non leggono soltanto sono negati anche per nome
    if (c.strumenti && finito(c.strumenti.quanti) && c.strumenti.quanti > 0) {
      const leggono = finito(c.strumenti.lettura) ? c.strumenti.lettura : 0;
      corpo += `<p class="discreto" data-k="strumenti">Nel connettore il cervello vede ${esc(String(c.strumenti.quanti))} strumenti: usa solo ${leggono === 1 ? 'quello che legge' : `i ${esc(String(leggono))} che leggono`}, gli altri sono negati.</p>`;
    }
    if (d.chiave?.collegata === true) {
      corpo += '<p class="discreto" data-k="chiave-ferma">La chiave che avevi incollato è ancora salvata ma non la uso: se non ti serve più, scollegala nella strada «Con una chiave tua».</p>';
    }
    corpo += '<div class="azioni">' +
      bottone({ azione: 'connettore-rileggi', id: fonte.id, etichetta: 'Rileggi adesso', icona: 'giro', fermo: fermo || !cervelloAcceso }) +
      bottone({ azione: 'connettore-scollega', id: fonte.id, etichetta: 'Scollega', classe: 'bottone-quieto', fermo }) + '</div>';
    return corpo;
  }
  const claude = dati?.claudeCode ?? {};
  if (d.collegata === true && d.strada !== 'claude') {
    corpo += `<p class="nota-riga" data-k="ora-chiave">Adesso ${esc(t.oggetto)} ${lo(t)} leggo con la tua chiave. Se ${lo(t)} colleghi con Claude, la chiave resta salvata ma non la uso più.</p>`;
  }
  corpo += `<p class="diretta-cosa"><strong>Cosa ti serve.</strong> Niente da incollare: il connettore ufficiale di ${esc(t.servizio)} nel tuo account Claude, che si collega con un clic.${t.vale ? ` ${esc(t.vale)}` : ''}</p>` +
    `<ol class="fonte-passi">${lista(t.passi).map((p) => `<li>${esc(p)}</li>`).join('')}</ol>` +
    `<div class="azioni" data-k="aiuti"><a class="bottone esterno" data-k="link-connettori" href="${esc(LINK_CONNETTORI_CLAUDE)}" target="_blank" rel="noopener noreferrer">${icona('apri')}<span>Apri i connettori di Claude</span></a></div>`;
  if (claude.trovato !== true || claude.collegato !== true) {
    corpo += `<p class="nota-riga" data-k="serve-claude">Con questa strada ${esc(t.oggetto)} ${lo(t)} legge il tuo Claude Code. ` +
      (claude.trovato !== true ? 'Su questo computer non c\'è ancora: in <a href="#personalizza">Personalizza</a>, «Il cervello», trovi come averlo.' : 'C\'è, ma non sei ancora entrato con il tuo account: in <a href="#personalizza">Personalizza</a>, «Il cervello», trovi come fare.') + '</p>';
  }
  if (c.prova && c.prova.esito !== 'ok' && testo(c.prova.messaggio) && !u.errori?.[chiave]) {
    corpo += `<p class="discreto" data-k="ultima-verifica">Ultima verifica, ${esc(tempoFa(c.prova.quando, adesso))}: ${esc(c.prova.messaggio)}</p>`;
  }
  corpo += `<p class="discreto" data-k="sola-lettura">${esc(t.solaLettura)}</p>` +
    `<p class="discreto" data-k="cosa-passa">${esc(t.cosaPassa)}</p>` +
    '<div class="azioni">' + bottone({ azione: 'connettore-verifica', id: fonte.id, etichetta: fermo ? 'Verifico…' : 'Verifica', icona: 'scudo', classe: 'bottone-pieno', fermo }) + '</div>' +
    `<p class="campo-aiuto">Controllo che il connettore ci sia e sia collegato, senza usare il tuo piano Claude e senza vedere nessuna chiave. Se va, a leggere è il cervello: ${esc(t.prima)}.</p>`;
  return corpo;
}

/**
 * La scheda di una fonte con le due strade. `schedaChiave(dati)` è la scheda di sempre (viste.js), che qui si chiama
 * con i dati della strada con la chiave.
 */
export function schedaDueStrade(fonte, dati, adesso, u, dove, schedaChiave) {
  const d = dati?.dirette?.[fonte.id] ?? {};
  const t = testiDi(fonte);
  const mostrata = stradaMostrata(fonte, dati, u);
  const conClaude = dati.connettori[fonte.id]?.acceso === true;
  const conChiave = d.collegata === true && d.strada !== 'claude';
  const scheda = (id, nome, consigliata) => `<button type="button" class="bottone${mostrata === id ? ' bottone-pieno' : ' bottone-quieto'}" role="tab" ` +
    `aria-selected="${mostrata === id ? 'true' : 'false'}" data-k="strada-${id}" data-azione="strada-mostra" data-id="${esc(fonte.id)}" data-strada="${id}">` +
    `<span>${esc(nome)}</span>${consigliata ? ' <span class="etichetta">consigliata</span>' : ''}</button>`;
  const stato = conClaude ? 'collegata con Claude' : conChiave ? 'collegata con la chiave' : 'da collegare';
  const testa = `<div class="strade" data-k="strade-${esc(fonte.id)}"><p class="discreto" data-k="strada-stato">${esc(fonte.nome)}: ${esc(stato)}.</p>` +
    `<div class="azioni" role="tablist" aria-label="${esc(`Come collegare ${fonte.nome}`)}">${scheda('claude', 'Con Claude', true)}${scheda('chiave', 'Con una chiave tua', false)}</div></div>`;
  if (mostrata === 'chiave') {
    let sotto = '';
    let datiChiave = dati;
    if (conClaude) {
      // la strada con Claude è quella attiva: qui si vede solo se una chiave è ancora salvata, e si può toglierla
      if (d.chiave?.collegata === true) {
        sotto = `<article class="diretta diretta-${esc(fonte.id)}" data-k="diretta-${esc(fonte.id)}-chiave" data-diretta="${esc(fonte.id)}">` +
          `<p class="nota-riga">Adesso ${esc(t.oggetto)} ${lo(t)} leggo con Claude. La chiave che avevi incollato${testo(d.chiave.chi) ? ` (${esc(d.chiave.chi)})` : ''} è ancora salvata ma non la uso.</p>` +
          `<div class="azioni">${bottone({ azione: 'diretta-scollega', id: fonte.id, etichetta: 'Scollega la chiave', classe: 'bottone-quieto', fermo: Boolean(u.inCorso?.[`diretta:${fonte.id}`]) })}</div>` +
          `${errore(u, `diretta:${fonte.id}`)}</article>`;
        return testa + sotto;
      }
      // nessuna chiave: il modulo per incollarne una (se va, diventa lei la strada attiva)
      datiChiave = { ...dati, dirette: { ...(dati.dirette ?? {}), [fonte.id]: { collegata: false } } };
      sotto = `<p class="discreto" data-k="chiave-sopra">${esc(maiuscola(t.oggetto))}: adesso ${lo(t)} leggo con Claude. Se colleghi qui una chiave tua, diventa lei la strada: il pannello legge anche ad assistente spento.</p>`;
    }
    return testa + sotto + schedaChiave(datiChiave);
  }
  const chiave = `connettore:${fonte.id}`;
  const esito = testo(u.esiti?.[chiave]);
  return testa + `<article class="diretta diretta-${esc(fonte.id)} diretta-con-claude" data-k="diretta-${esc(fonte.id)}" data-diretta="${esc(fonte.id)}" id="${dove === 'pagina' ? `diretta-${esc(fonte.id)}` : `${esc(dove)}-diretta-${esc(fonte.id)}`}">` +
    `<header class="diretta-testa"><h3 class="diretta-nome">${esc(fonte.nome)}, con Claude</h3>` +
    `<span class="etichetta${conClaude ? ' etichetta-verde' : ''}" data-k="stato">${conClaude ? 'collegata' : 'da collegare'}</span></header>` +
    `<p class="diretta-serve">${esc(fonte.serve)}</p>` + corpoClaude(fonte, dati, adesso, u) +
    (esito ? `<p class="fonte-esito" role="status" data-k="esito">${esc(esito)}</p>` : '') + errore(u, chiave) + '</article>';
}

/** La nota del riquadro «Messaggi di Slack» quando Slack è collegato «con Claude»: si aggiorna solo ad assistente acceso. */
export function notaSlackConClaude(dati, adesso) {
  const c = dati?.connettori?.slack;
  const minuti = finito(c?.minuti) ? c.minuti : 30;
  const quando = testo(c?.letta) ? ` Ultima lettura ${tempoFa(c.letta, adesso)}.` : ' Non l\'ho ancora letto.';
  const spento = dati?.cervello?.acceso === true ? '' : ' Adesso il cervello è spento: non si aggiorna.';
  return `<p class="discreto q-nota-fissa" data-k="nota-con-claude">Letto con Claude: si aggiorna solo con l'assistente acceso, al massimo ogni ${esc(String(minuti))} minuti.${esc(quando)}${esc(spento)}</p>`;
}
