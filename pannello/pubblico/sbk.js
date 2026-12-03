// «Memoria SBK» nella pagina Collega (e nel benvenuto) dell'assistente installato con SBK incluso: lo stato vero (accesa
// o spenta, quante persone conosce, quando è stata preparata l'ultima volta e com'è andato ogni passo, chi sei per
// SBK), «Prepara adesso», «Spegni»/«Accendi» e l'email quando le fonti non la dicono. Più le frasi vere per le pagine
// che usano SBK (Rete, Persone) quando è acceso ma non ha ancora dati, o è spento.
//
// Funzioni pure come quelle di viste.js, da cui prendono gli attrezzi: dallo stato (`dati.memoriaSbk`, da GET
// /api/tutto, lib/sbk/collega-sbk.mjs) danno HTML già protetto. I clic (`azioneSbk`) vanno a POST /api/memoria-sbk.

import { bottone, errore, esc, icona, plurale, tempoFa } from './viste.js';

const testo = (v) => (typeof v === 'string' ? v : '');
const finito = (v) => typeof v === 'number' && Number.isFinite(v);
const lista = (v) => (Array.isArray(v) ? v : []);

/** Lo stato della memoria SBK mandato dal server, oppure null (fuori dall'installato con SBK incluso). */
export function memoriaSbkDi(dati) {
  const m = dati?.memoriaSbk;
  return m && typeof m === 'object' ? m : null;
}

/**
 * La frase vera per una pagina che usa SBK quando SBK non ha da dare: acceso ma ancora senza dati, oppure spento dalla
 * persona. `null` quando SBK ha i suoi dati, o fuori dall'installato con SBK incluso.
 * @returns {{ titolo: string, sotto: string } | null}
 */
export function fraseSbkSenzaDati(dati) {
  const m = memoriaSbkDi(dati);
  if (!m) return null;
  if (m.disponibile === false) return { titolo: 'Questa versione dell\'assistente non porta SBK.', sotto: 'SBK è incluso nell\'app per Mac con chip Apple.' };
  if (!m.acceso) return { titolo: 'La memoria SBK è spenta.', sotto: 'L\'hai spenta tu: si riaccende in Collega, «Memoria SBK».' };
  if (m.haDati) return null;
  if (testo(m.inCorso)) return { titolo: 'SBK è acceso e sta facendo la sua prima preparazione.', sotto: 'Ci mette qualche minuto: la pagina si riempie appena ha finito.' };
  return { titolo: 'SBK è acceso, non ha ancora dati: si riempie alla prima preparazione.', sotto: Array.isArray(m.chiSei?.mancano) && m.chiSei.mancano.length ? 'Prima gli serve sapere chi sei: in Collega, «Memoria SBK».' : 'Parte da sola appena le fonti collegate hanno dato qualcosa da leggere, oppure con «Prepara adesso» in Collega.' };
}

const PAROLE_ESITO = { fatto: 'fatto', errore: 'non riuscito', saltato: 'saltato' };

/** Com'è andato ogni passo dell'ultima preparazione: una riga per passo. */
function passiDellUltima(u) {
  const righe = lista(u?.passi).map((p) => {
    const esito = PAROLE_ESITO[p?.esito] ?? 'non riuscito';
    const secondi = finito(p?.secondi) && p.esito !== 'saltato' ? ` in ${p.secondi < 10 ? p.secondi.toFixed(1).replace('.', ',') : Math.round(p.secondi)} s` : '';
    const perche = testo(p?.perche) ? ` (${testo(p.perche)})` : '';
    return `<li class="passo-sbk passo-${p?.esito === 'fatto' ? 'ok' : p?.esito === 'saltato' ? 'saltato' : 'errore'}">${esc(`${testo(p?.nome)}: ${esito}${secondi}${perche}`)}</li>`;
  }).join('');
  return righe ? `<ul class="passi-sbk" data-k="passi-sbk">${righe}</ul>` : '';
}

/** I numeri dell'ultima preparazione riuscita: persone, profili, rete. */
function contiDellUltima(u) {
  const pezzi = [];
  if (finito(u?.persone)) pezzi.push(plurale(u.persone, '1 persona riconosciuta', `${u.persone} persone riconosciute`));
  if (u?.conoscenza && finito(u.conoscenza.persone)) pezzi.push(`${u.conoscenza.persone} profili con ${finito(u.conoscenza.fatti) ? u.conoscenza.fatti : 0} fatti`);
  if (u?.grafo && finito(u.grafo.persone)) pezzi.push(`una rete di ${u.grafo.persone} persone, ${finito(u.grafo.legami) ? u.grafo.legami : 0} legami e ${finito(u.grafo.gruppi) ? u.grafo.gruppi : 0} gruppi`);
  return pezzi.join(' · ');
}

/**
 * La scheda «Memoria SBK». `dove`: «pagina» (Collega) o «benv» (il benvenuto: senza i passi dell'ultima preparazione).
 */
export function schedaMemoriaSbk(dati, adesso, u, { dove = 'pagina' } = {}) {
  const m = memoriaSbkDi(dati);
  if (!m) return '';
  const fermo = u?.inCorso?.sbk === true;
  const inCorso = testo(m.inCorso);
  const etichetta = m.disponibile === false ? ['non disponibile', ''] : !m.acceso ? ['spenta', ''] : inCorso ? ['sto preparando', ' etichetta-verde'] : ['accesa', ' etichetta-verde'];
  const testa = `<header class="diretta-testa"><h3 class="diretta-nome">Memoria SBK</h3>` +
    `<span class="etichetta${etichetta[1]}" data-k="stato-sbk">${etichetta[0]}</span></header>`;
  let corpo = '<p class="diretta-serve">La memoria delle persone con cui lavori: chi sono, quanto vi sentite, chi si conosce con chi e chi si sta raffreddando. ' +
    'La costruisce SBK, qui su questo computer, da quello che le fonti collegate mi hanno già dato: chi, quando e su cosa, mai il testo dei messaggi.</p>';

  if (m.disponibile === false) {
    corpo += '<p class="nota-riga" data-k="sbk-non-disponibile">Questa versione dell\'assistente non porta SBK: c\'è nell\'app per Mac con chip Apple.</p>';
    return `<article class="diretta diretta-sbk" data-k="memoria-sbk-${dove}" data-memoria-sbk id="memoria-sbk">${testa}${corpo}</article>`;
  }
  if (!m.acceso) {
    corpo += '<p class="nota-riga" data-k="sbk-spenta">L\'hai spenta tu: SBK non lavora e le pagine non la usano. I suoi dati restano dove sono: riaccendendola tornano.</p>' +
      `<div class="azioni">${bottone({ azione: 'sbk-accendi', etichetta: fermo ? 'Accendo…' : 'Accendi la memoria SBK', icona: 'scintilla', classe: 'bottone-pieno', fermo })}</div>`;
    return fine(testa, corpo, u, dove);
  }

  // chi sei per SBK: senza nome ed email non distingue te dalle persone con cui lavori
  const chi = m.chiSei ?? {};
  const mancano = lista(chi.mancano);
  if (mancano.length) {
    const nome = mancano.includes('nome');
    const email = mancano.includes('email');
    corpo += `<p class="nota-riga" data-k="sbk-chi-sei">Per cominciare, SBK deve sapere chi sei, per distinguerti dalle persone con cui lavori: ${nome && email ? 'il tuo nome e la tua email' : nome ? 'il tuo nome' : 'la tua email'}. ` +
      'Li dicono da sé Slack e la posta, se li colleghi; altrimenti scrivili qui.' +
      (nome ? ' Il nome lo scegli in <a href="#personalizza">Personalizza</a>.' : '') + '</p>';
    if (email) {
      const id = `sbk-email-${dove}`;
      corpo += `<div class="diretta-campi" data-k="sbk-campi"><div class="campo" data-k="campo-sbk-email"><label class="campo-etichetta" for="${id}">La tua email di lavoro</label>` +
        `<input class="casella" id="${id}" type="email" data-sbk-campo="email" autocomplete="email" spellcheck="false" maxlength="200" placeholder="nome@azienda.it">` +
        '<p class="campo-aiuto">Resta su questo computer: serve solo a SBK per riconoscerti.</p></div></div>' +
        `<div class="azioni">${bottone({ azione: 'sbk-chi-sei', etichetta: fermo ? 'Salvo…' : 'Salva', icona: 'spunta', classe: 'bottone-pieno', fermo })}</div>`;
    }
  } else if (testo(chi.nome)) {
    corpo += `<p class="diretta-chi" data-k="sbk-chi">${icona('spunta')}<span>${esc(`Per SBK sei ${chi.nome}${testo(chi.email) ? ` (${chi.email})` : ''}.`)}</span></p>`;
  }

  // a che punto è
  if (inCorso) {
    corpo += `<p class="diretta-chi" data-k="sbk-in-corso"><span class="puntini" aria-hidden="true"><i></i><i></i><i></i></span><span>Sto preparando la memoria${m.haDati ? '' : ' per la prima volta'}: ci mette qualche minuto. Com'è andata lo dico in chat.</span></p>`;
  } else if (m.haDati) {
    const persone = finito(m.persone) ? plurale(m.persone, 'Conosce 1 persona', `Conosce ${m.persone} persone`) : 'Ha i suoi dati';
    corpo += `<p class="diretta-chi" data-k="sbk-conosce">${icona('spunta')}<span>${esc(`${persone}${testo(m.aggiornata) ? `, aggiornata ${tempoFa(m.aggiornata, adesso)}` : ''}.`)}</span></p>`;
  } else {
    corpo += '<p class="nota-riga" data-k="sbk-senza-dati">SBK è acceso, non ha ancora dati: si riempie alla prima preparazione.</p>';
  }

  // l'ultima preparazione, passo per passo
  const ultima = m.ultima;
  if (ultima && testo(ultima.quando) && dove === 'pagina') {
    const conti = ultima.ok ? contiDellUltima(ultima) : '';
    corpo += `<p class="discreto" data-k="sbk-ultima">${esc(`Ultima preparazione ${tempoFa(ultima.quando, adesso)}: ${ultima.ok ? 'riuscita' : 'non riuscita'}${conti ? `, ${conti}` : ''}.`)}</p>` +
      (!ultima.ok && testo(ultima.errore) ? `<p class="errore" role="alert" data-k="sbk-errore">${icona('avviso')}<span>${esc(ultima.errore)}</span></p>` : '') +
      passiDellUltima(ultima);
  }
  if (testo(m.prossima) && !inCorso) corpo += `<p class="discreto" data-k="sbk-prossima">${esc(`La prossima parte da sola ${m.prossima}.`)}</p>`;

  corpo += '<div class="azioni">' +
    bottone({ azione: 'sbk-prepara', etichetta: inCorso ? 'Sto preparando…' : fermo ? 'Avvio…' : 'Prepara adesso', icona: 'giro', classe: 'bottone-pieno', fermo: fermo || Boolean(inCorso) || mancano.length > 0 }) +
    bottone({ azione: 'sbk-spegni', etichetta: 'Spegni', classe: 'bottone-quieto', fermo: fermo || Boolean(inCorso) }) + '</div>' +
    '<p class="campo-aiuto">SBK gira chiuso in un recinto del Mac: niente rete, scrive solo nella sua cartella, nessuna chiave. Di SBK uso solo le letture e i passi gratuiti: niente che chiami un modello, invii o scriva fuori dal computer.</p>';
  return fine(testa, corpo, u, dove);
}

function fine(testa, corpo, u, dove) {
  const esito = testo(u?.esiti?.sbk);
  return `<article class="diretta diretta-sbk" data-k="memoria-sbk-${dove}" data-memoria-sbk id="${dove === 'pagina' ? 'memoria-sbk' : 'memoria-sbk-benv'}">${testa}${corpo}` +
    (esito ? `<p class="fonte-esito" role="status" data-k="esito-sbk">${esc(esito)}</p>` : '') + errore(u ?? { errori: {} }, 'sbk') + '</article>';
}

/** La frase della risposta resta per 15 secondi. */
function tieniEsito(stato, risposta, disegna) {
  if (!risposta || typeof risposta.messaggio !== 'string') return;
  stato.ui.esiti.sbk = risposta.messaggio;
  setTimeout(() => {
    delete stato.ui.esiti.sbk;
    disegna();
  }, 15000);
}

/** I clic della scheda: «Prepara adesso», «Accendi», «Spegni», «Salva» (l'email). */
export function azioneSbk(azione, bersaglio, { stato, api, esegui, disegna }) {
  const cosa = azione.slice('sbk-'.length);
  if (!['prepara', 'accendi', 'spegni', 'chi-sei'].includes(cosa)) return;
  if (stato.ui.inCorso.sbk) return;
  const corpo = { azione: cosa };
  if (cosa === 'chi-sei') {
    const campo = bersaglio?.closest('[data-memoria-sbk]')?.querySelector('[data-sbk-campo="email"]');
    corpo.email = campo ? campo.value.trim() : '';
    if (!corpo.email) return;
  }
  delete stato.ui.esiti.sbk;
  esegui('sbk', async () => tieniEsito(stato, await api('/api/memoria-sbk', corpo, 20000), disegna));
}
