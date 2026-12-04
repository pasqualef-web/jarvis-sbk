// Slack, la posta e il calendario con due strade, nella pagina «Collega» e nel benvenuto dell'assistente installato:
// - «Con Claude», la prima e consigliata: il connettore ufficiale che la persona ha già nel suo Claude, un clic su
//   claude.ai. «Verifica» controlla che ci sia e sia collegato (senza usare il piano e senza vedere chiavi); poi lo
//   legge il cervello, solo ad assistente acceso;
// - «Con una chiave tua», quella di sempre (la scheda di viste.js): il pannello legge anche ad assistente spento.
//
// Funzioni pure come quelle di viste.js, da cui prendono gli attrezzi: dallo stato (`dati.connettori` e
// `dati.dirette`, da GET /api/tutto) danno HTML già protetto. Quale strada si sta guardando sta in `ui.strade` (la
// tiene app.js); la strada scelta davvero la decide il server (l'ultima collegata vince).

import { bottone, errore, esc, freniSpenti, icona, plurale, tempoFa } from './viste.js';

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

/**
 * Com'è una fonte «con Claude» accesa: «collegata» solo dopo una lettura riuscita. Prima è «da provare» (la verifica
 * dice solo che il connettore c'è); se la lettura trova solo gli strumenti per entrare è «da autorizzare», se nessuno
 * strumento legge è «non utilizzabile».
 */
export function statoConClaude(c) {
  if (c?.acceso !== true) return { chiave: 'spenta', parola: 'da collegare', verde: false };
  if (c.blocco === 'autorizzare') return { chiave: 'autorizzare', parola: 'da autorizzare', verde: false };
  if (c.blocco === 'senza-lettura') return { chiave: 'senza-lettura', parola: 'non utilizzabile', verde: false };
  if (!testo(c.letta)) return { chiave: 'da-provare', parola: 'da provare', verde: false };
  return { chiave: 'collegata', parola: 'collegata', verde: true };
}

/** Il gesto per dare l'accesso a un connettore di Claude, in parole semplici: dalla finestra del cervello o da claude.ai. */
function comeAutorizzare(c, t) {
  const nome = testo(c.nome) || testo(c.connettore);
  return `<ol class="fonte-passi" data-k="come-autorizzare">` +
    `<li>${esc(`Nella finestra del cervello (nel Terminale, quella che finisce con «- cervello») scrivi /mcp e premi Invio. Scegli «${nome}», poi «Authenticate», e nel browser che si apre entra con il tuo account ${t.servizio} e dai l'ok.`)}</li>` +
    `<li>${esc(`Oppure apri i connettori di Claude (su claude.ai, Impostazioni, Connettori): accanto a ${t.servizio} premi «Collega» e dai l'ok.`)}</li>` +
    `<li>${esc('Poi torna qui e premi «Riprova».')}</li></ol>` +
    `<div class="azioni" data-k="aiuti"><a class="bottone esterno" data-k="link-connettori" href="${esc(LINK_CONNETTORI_CLAUDE)}" target="_blank" rel="noopener noreferrer">${icona('apri')}<span>Apri i connettori di Claude</span></a></div>`;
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
    const st = statoConClaude(c);
    const nome = testo(c.nome) || testo(c.connettore);
    if (st.chiave === 'autorizzare' || st.chiave === 'senza-lettura') {
      // il connettore c'è ma non si usa: si dice perché e cosa fare, con «Riprova»
      corpo += st.chiave === 'autorizzare'
        ? `<p class="errore" role="alert" data-k="da-autorizzare">${icona('avviso')}<span>${esc(`Il connettore «${nome}» c'è nel tuo Claude, ma l'accesso a ${t.servizio} non è ancora stato dato: vedo solo gli strumenti per entrare, nessuno per leggere. Dallo tu, così:`)}</span></p>` + comeAutorizzare(c, t)
        : `<p class="errore" role="alert" data-k="senza-lettura">${icona('avviso')}<span>${esc(`Il connettore «${nome}» c'è nel tuo Claude, ma fra i suoi strumenti nessuno legge soltanto: così non lo posso usare. Controlla nei connettori di Claude che sia quello ufficiale di ${t.servizio} e che sia collegato, poi premi «Riprova».`)}</span></p>` +
          `<div class="azioni" data-k="aiuti"><a class="bottone esterno" data-k="link-connettori" href="${esc(LINK_CONNETTORI_CLAUDE)}" target="_blank" rel="noopener noreferrer">${icona('apri')}<span>Apri i connettori di Claude</span></a></div>`;
      corpo += '<p class="discreto" data-k="mai-accesso">Il cervello non entra al posto tuo: gli strumenti per dare l\'accesso gli sono negati, sempre.</p>';
      if (!cervelloAcceso) corpo += `<p class="nota-riga" data-k="cervello-spento">Per riprovare serve il cervello acceso: accendilo in <a href="#personalizza">Personalizza</a>, la prova parte da sola.</p>`;
      if (d.chiave?.collegata === true) {
        corpo += '<p class="discreto" data-k="chiave-ferma">La chiave che avevi incollato è ancora salvata ma non la uso: se non ti serve più, scollegala nella strada «Con una chiave tua».</p>';
      }
      corpo += '<div class="azioni">' +
        bottone({ azione: 'connettore-rileggi', id: fonte.id, etichetta: fermo ? 'Riprovo…' : 'Riprova', icona: 'giro', classe: 'bottone-pieno', fermo: fermo || !cervelloAcceso }) +
        bottone({ azione: 'connettore-scollega', id: fonte.id, etichetta: 'Scollega', classe: 'bottone-quieto', fermo }) + '</div>';
      return corpo;
    }
    corpo += st.chiave === 'collegata'
      ? `<p class="diretta-chi" data-k="chi">${icona('spunta')}<span>Collegato con il connettore «${esc(nome)}» del tuo Claude.</span></p>`
      : `<p class="diretta-chi" data-k="chi">${icona('scudo')}<span>${esc(`Il connettore «${nome}» c'è nel tuo Claude: lo provo alla prima lettura. Se l'accesso non è ancora stato dato, qui ti dico come darlo.`)}</span></p>`;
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
  // con i freni spenti gli strumenti che scrivono non sono negati: la frase dice cosa vale davvero
  const lettura = freniSpenti(dati)
    ? `Il giro delle fonti legge soltanto. Con i freni spenti, se me lo chiedi in chat, uso ${t.servizio} anche per scrivere: le bozze senza inviarle, e invio solo se me lo scrivi.`
    : t.solaLettura;
  corpo += `<p class="discreto" data-k="sola-lettura">${esc(lettura)}</p>` +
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
  const st = statoConClaude(dati.connettori[fonte.id]);
  const conChiave = d.collegata === true && d.strada !== 'claude';
  const scheda = (id, nome, consigliata) => `<button type="button" class="bottone${mostrata === id ? ' bottone-pieno' : ' bottone-quieto'}" role="tab" ` +
    `aria-selected="${mostrata === id ? 'true' : 'false'}" data-k="strada-${id}" data-azione="strada-mostra" data-id="${esc(fonte.id)}" data-strada="${id}">` +
    `<span>${esc(nome)}</span>${consigliata ? ' <span class="etichetta">consigliata</span>' : ''}</button>`;
  const stato = conClaude ? (st.verde ? 'collegata con Claude' : `con Claude, ${st.parola}`) : conChiave ? 'collegata con la chiave' : 'da collegare';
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
    `<span class="etichetta${st.verde ? ' etichetta-verde' : ''}" data-k="stato">${esc(st.parola)}</span></header>` +
    `<p class="diretta-serve">${esc(fonte.serve)}</p>` + corpoClaude(fonte, dati, adesso, u) +
    (esito ? `<p class="fonte-esito" role="status" data-k="esito">${esc(esito)}</p>` : '') + errore(u, chiave) + '</article>';
}

/** La nota del riquadro «Messaggi di Slack» quando Slack è collegato «con Claude»: si aggiorna solo ad assistente acceso. */
export function notaSlackConClaude(dati, adesso) {
  const c = dati?.connettori?.slack;
  const minuti = finito(c?.minuti) ? c.minuti : 30;
  if (c?.blocco === 'autorizzare' || c?.blocco === 'senza-lettura') {
    return `<p class="discreto q-nota-fissa" data-k="nota-con-claude">Slack con Claude non si può ancora usare (${esc(statoConClaude(c).parola)}): in <a href="#collega/slack">Collega</a> trovi cosa fare.</p>`;
  }
  const quando = testo(c?.letta) ? ` Ultima lettura ${tempoFa(c.letta, adesso)}.` : ' Non l\'ho ancora letto.';
  const spento = dati?.cervello?.acceso === true ? '' : ' Adesso il cervello è spento: non si aggiorna.';
  return `<p class="discreto q-nota-fissa" data-k="nota-con-claude">Letto con Claude: si aggiorna solo con l'assistente acceso, al massimo ogni ${esc(String(minuti))} minuti.${esc(quando)}${esc(spento)}</p>`;
}

// ───────────────────────────── gli altri connettori del tuo Claude ─────────────────────────────

/**
 * «Gli altri connettori del tuo Claude» (lib/collega/altri.mjs): l'elenco vero dall'ultimo `claude mcp list`, senza
 * nomi scritti qui. Quelli di claude.ai collegati si accendono e si spengono con un clic, come fonti a richiesta;
 * quelli da autorizzare dicono in una riga dove si fa; gli altri dicono perché restano fuori.
 */
export function sezioneAltriConnettori(dati, adesso, u) {
  const a = dati?.altriConnettori;
  if (!a || typeof a !== 'object') return '';
  const guardando = Boolean(u.inCorso?.['altri:guarda']);
  const esito = testo(u.esiti?.['altri:guarda']);
  const voci = lista(a.voci);
  let corpo = '<p class="discreto" data-k="altri-cosa">I connettori che hai già nel tuo Claude, oltre a Slack, Gmail, Google Calendar e al task manager. ' +
    'Quelli che accendi li consulto solo quando me lo chiedi in chat o serve per un brief, sempre e solo in lettura: nessuna lettura periodica, e nei miei file non copio niente oltre alla risposta.</p>';
  corpo += '<div class="azioni" data-k="altri-azioni">' +
    bottone({ azione: 'altri-guarda', etichetta: guardando ? 'Guardo…' : a.visti ? 'Guarda di nuovo' : 'Guarda i connettori del mio Claude', icona: 'scudo', classe: a.visti ? 'bottone-quieto' : 'bottone-pieno', fermo: guardando }) +
    `<a class="bottone esterno" data-k="link-connettori" href="${esc(LINK_CONNETTORI_CLAUDE)}" target="_blank" rel="noopener noreferrer">${icona('apri')}<span>Apri i connettori di Claude</span></a></div>`;
  if (a.visti && testo(a.visti.quando)) corpo += `<p class="discreto" data-k="altri-quando">Ultimo controllo ${esc(tempoFa(a.visti.quando, adesso))}, con «claude mcp list»: non usa il tuo piano e non vede chiavi.</p>`;
  if (esito) corpo += `<p class="fonte-esito" role="status" data-k="altri-esito">${esc(esito)}</p>`;
  corpo += errore(u, 'altri:guarda');
  if (a.visti && !voci.length) corpo += '<p class="nota-riga" data-k="altri-vuoto">Nel tuo Claude non ci sono altri connettori.</p>';
  const nostri = voci.filter((v) => v.tipo === 'claude');
  const fuori = voci.filter((v) => v.tipo !== 'claude');
  if (nostri.length) {
    corpo += '<ul class="altri-connettori" data-k="altri-elenco">' + nostri.map((v) => rigaAltro(v, u, a)).join('') + '</ul>';
  }
  if (fuori.length) {
    const perche = { soldi: 'soldi e pubblicità: non li tocco, nemmeno in lettura', aMano: 'aggiunto a mano a Claude Code: da qui accendo solo quelli di claude.ai', strano: 'un nome con simboli: non lo uso' };
    corpo += '<ul class="altri-fuori discreto" data-k="altri-fuori">' + fuori.map((v) =>
      `<li data-k="altro-fuori-${esc(v.server || v.corto)}"><span>${esc(testo(v.corto) || testo(v.nome))}</span>: ${esc(perche[v.tipo] ?? 'resta fuori')}.</li>`).join('') + '</ul>';
  }
  return corpo;
}

function rigaAltro(v, u, a) {
  const chiave = `altri:${v.server}`;
  const fermo = Boolean(u.inCorso?.[chiave]);
  const nome = testo(v.corto) || testo(v.nome);
  let stato;
  let azione = '';
  let sotto = '';
  let verde = false;
  if (v.acceso === true) {
    const spegni = bottone({ azione: 'altri-spegni', etichetta: 'Spegni', classe: 'bottone-quieto', dati: { server: v.server }, fermo });
    if (v.blocco === 'autorizzare' || v.blocco === 'senza-lettura') {
      // «Connected» ma senza accesso (solo gli strumenti per entrare) o senza strumenti che leggono: non si usa
      stato = v.blocco === 'autorizzare' ? 'da autorizzare' : 'non utilizzabile';
      sotto = v.blocco === 'autorizzare'
        ? `<p class="discreto" data-k="altro-come">${esc(`L'ho provato: c'è, ma l'accesso a ${nome} non è ancora stato dato (vedo solo gli strumenti per entrare). Dallo tu: nella finestra del cervello (nel Terminale, quella che finisce con «- cervello») scrivi /mcp, scegli «${testo(v.nome) || nome}», poi «Authenticate» e dai l'ok nel browser; oppure ${testo(a.dove) || 'su claude.ai, Impostazioni, Connettori'}. Poi premi «Riprova».`)}</p>`
        : `<p class="discreto" data-k="altro-come">${esc(`L'ho provato: c'è, ma fra i suoi strumenti nessuno legge soltanto, quindi non lo uso. Controllalo ${testo(a.dove) || 'su claude.ai, Impostazioni, Connettori'}, poi premi «Riprova».`)}</p>`;
      azione = bottone({ azione: 'altri-riprova', etichetta: 'Riprova', classe: 'bottone-pieno', dati: { server: v.server }, fermo }) + ' ' + spegni;
    } else {
      stato = v.stato === 'sparito' ? 'acceso, ma all\'ultimo controllo non c\'era più' : testo(v.provato) ? 'acceso, a richiesta' : 'acceso, da provare';
      verde = v.stato !== 'sparito' && Boolean(testo(v.provato));
      if (!testo(v.provato) && v.stato !== 'sparito') sotto = '<p class="discreto" data-k="altro-come">Lo provo la prima volta che serve: se l\'accesso non è ancora stato dato, te lo dico qui.</p>';
      azione = spegni;
    }
  } else if (v.stato === 'ok') {
    // «Connected» in `claude mcp list` non vuol dire che l'accesso sia stato dato: lo si vede alla prima prova
    stato = 'c\'è nel tuo Claude';
    azione = bottone({ azione: 'altri-accendi', etichetta: 'Accendi', classe: 'bottone-pieno', dati: { server: v.server }, fermo });
  } else if (v.stato === 'auth') {
    stato = `da autorizzare: ${testo(a.dove) || 'su claude.ai, Impostazioni, Connettori'}`;
  } else {
    stato = 'adesso non risponde: riprova più tardi con «Guarda di nuovo»';
  }
  const esito = testo(u.esiti?.[chiave]);
  return `<li class="altro-connettore" data-k="altro-${esc(v.server)}">` +
    `<span class="altro-nome">${esc(nome)}</span> <span class="etichetta${verde ? ' etichetta-verde' : ''}" data-k="altro-stato">${esc(stato)}</span>` +
    (azione ? ` ${azione}` : '') + sotto +
    (esito ? `<p class="fonte-esito" role="status" data-k="altro-esito">${esc(esito)}</p>` : '') + errore(u, chiave) + '</li>';
}

// ───────────────────────────── GitHub: il gh di questo computer, poi il token ─────────────────────────────

/** GitHub ha le due strade? Solo nell'assistente installato, se c'è `gh` su questo computer o la strada è accesa. */
export function githubConGh(dati) {
  const g = dati?.githubGh;
  return Boolean(g && typeof g === 'object' && (g.trovato === true || g.acceso === true));
}

/**
 * La scheda di GitHub con due strade: «Con il gh di questo computer» (la prima, consigliata: nessun token da creare) e
 * «Con un token tuo» (la scheda di sempre, chiusa finché non la apri). `schedaChiave(dati)` è quella di viste.js.
 */
export function schedaGithub(fonte, dati, adesso, u, dove, schedaChiave) {
  const g = dati.githubGh;
  const d = dati?.dirette?.github ?? {};
  const conGh = g.acceso === true;
  const conToken = d.collegata === true && !conGh;
  const scelta = u?.strade?.github;
  const mostrata = scelta === 'gh' || scelta === 'chiave' ? scelta : conToken ? 'chiave' : 'gh';
  const tab = (id, nome, consigliata) => `<button type="button" class="bottone${mostrata === id ? ' bottone-pieno' : ' bottone-quieto'}" role="tab" ` +
    `aria-selected="${mostrata === id ? 'true' : 'false'}" data-k="strada-${id}" data-azione="strada-mostra" data-id="github" data-strada="${id}">` +
    `<span>${esc(nome)}</span>${consigliata ? ' <span class="etichetta">consigliata</span>' : ''}</button>`;
  const stato = conGh ? 'collegato con gh' : conToken ? 'collegato con il token' : 'da collegare';
  const testa = `<div class="strade" data-k="strade-github"><p class="discreto" data-k="strada-stato">GitHub: ${esc(stato)}.</p>` +
    `<div class="azioni" role="tablist" aria-label="Come collegare GitHub">${tab('gh', 'Con il gh di questo computer', true)}${tab('chiave', 'Con un token tuo', false)}</div></div>`;
  if (mostrata === 'chiave') {
    if (conGh) {
      const sopra = d.collegata === true
        ? `<p class="nota-riga" data-k="chiave-sopra">Adesso GitHub lo leggo con gh. Il token che avevi incollato è ancora salvato ma non lo uso.</p>` +
          `<div class="azioni">${bottone({ azione: 'diretta-scollega', id: 'github', etichetta: 'Scollega il token', classe: 'bottone-quieto', fermo: Boolean(u.inCorso?.['diretta:github']) })}</div>${errore(u, 'diretta:github')}`
        : '<p class="discreto" data-k="chiave-sopra">Adesso GitHub lo leggo con gh. Se colleghi qui un token, diventa lui la strada.</p>';
      if (d.collegata === true) return testa + `<article class="diretta diretta-github" data-k="diretta-github-chiave" data-diretta="github">${sopra}</article>`;
      return testa + sopra + schedaChiave({ ...dati, dirette: { ...(dati.dirette ?? {}), github: { collegata: false } } });
    }
    return testa + schedaChiave(dati);
  }
  const chiave = 'github-gh';
  const fermo = Boolean(u.inCorso?.[chiave]);
  const esito = testo(u.esiti?.[chiave]);
  let corpo = `<p class="diretta-serve">${esc(fonte.serve)}</p>`;
  if (conGh) {
    corpo += `<p class="diretta-chi" data-k="chi">${icona('spunta')}<span>Collegato con gh${testo(g.chi) ? `, account ${esc(g.chi)}` : ''}: le PR arrivano nel riquadro «Le tue PR» a ogni giro, sempre e solo in lettura.</span></p>`;
    corpo += g.daConfigurazione === true
      ? '<p class="discreto" data-k="da-configurazione">È acceso nella tua configurazione («fonti.github»): si cambia da lì.</p>'
      : `<div class="azioni">${bottone({ azione: 'github-gh-smetti', etichetta: 'Non usare più gh', classe: 'bottone-quieto', fermo })}</div>`;
  } else if (g.trovato === true) {
    corpo += '<p class="nota-riga" data-k="gh-cosa">Su questo computer c\'è gh, il programma di GitHub. Se è già entrato con il tuo account, lo uso per leggere le tue PR: nessun token da creare. Legge soltanto, e solo i repository che il tuo account vede.</p>' +
      `<div class="azioni">${bottone({ azione: 'github-gh-usa', etichetta: fermo ? 'Controllo…' : 'Usa il gh di questo computer', icona: 'scudo', classe: 'bottone-pieno', fermo })}</div>` +
      '<p class="campo-aiuto">Controllo che gh sia entrato in GitHub, senza vedere il suo token. Se non lo è, usa la strada «Con un token tuo».</p>';
  }
  return testa + `<article class="diretta diretta-github diretta-con-gh" data-k="diretta-github" data-diretta="github" id="${dove === 'pagina' ? 'diretta-github' : `${esc(dove)}-diretta-github`}">` +
    `<header class="diretta-testa"><h3 class="diretta-nome">GitHub, con gh</h3><span class="etichetta${conGh ? ' etichetta-verde' : ''}" data-k="stato">${conGh ? 'collegato' : 'da collegare'}</span></header>` +
    corpo + (esito ? `<p class="fonte-esito" role="status" data-k="esito">${esc(esito)}</p>` : '') + errore(u, chiave) + '</article>';
}

/**
 * Uno strumento di lavoro (GitHub, Sentry, PostHog…) che c'è anche fra i connettori del Claude della persona (con lo
 * stesso nome): la scheda lo dice per prima cosa. Il riquadro nella home resta della chiave (lo legge il pannello); con
 * Claude lo strumento si consulta a richiesta, in chat e nei brief.
 */
export function notaStrumentoConClaude(fonte, dati) {
  const voci = lista(dati?.altriConnettori?.voci);
  const nome = testo(fonte?.nome).toLowerCase();
  const v = nome ? voci.find((x) => x?.tipo === 'claude' && testo(x.corto).toLowerCase() === nome) : null;
  if (!v) return '';
  const come = v.acceso === true
    ? 'è acceso a richiesta: me ne puoi chiedere in chat, e lo uso nei brief.'
    : v.stato === 'ok'
      ? 'accendilo in «Gli altri connettori del tuo Claude» e me ne puoi chiedere in chat, senza chiavi.'
      : 'è da autorizzare: poi lo accendi in «Gli altri connettori del tuo Claude».';
  return `<p class="nota-riga" data-k="anche-con-claude">${icona('scudo')}<span>${esc(fonte.nome)} c'è anche nel tuo Claude: ${esc(come)} Il riquadro nella home lo riempio con la chiave qui sotto.</span></p>`;
}
