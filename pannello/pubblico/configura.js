// «Configurati da solo» e la barra di avanzamento del sync, nella pagina dell'assistente installato.
//
// Funzioni pure come quelle di viste.js, da cui prendono gli attrezzi: dallo stato (`dati.configura`, da GET /api/tutto,
// lib/configura/pannello.mjs) danno HTML già protetto. I clic (`azioneConfigura`) vanno a POST /api/configura.
//
// La barra (lib/configura/avanzamento.mjs) è la stessa per i due sync: quello del pannello (Configurati da solo) e il
// travaso dal Jarvis dell'altra parte attraverso la porta MCP. Avanza solo sui passi veri: «3 passi su 5», e dentro un
// passo «12 su 41» solo se chi lavora sa il totale; se no la frase («sto guardando…»), senza percentuali.

import { bottone, errore, esc, icona, plurale, tempoFa } from './viste.js';

const testo = (v) => (typeof v === 'string' ? v : '');
const finito = (v) => typeof v === 'number' && Number.isFinite(v);
const lista = (v) => (Array.isArray(v) ? v : []);

/** Lo stato di «Configurati da solo» mandato dal server, oppure null (con i dati di esempio, o un server di prima). */
export function configuraDi(dati) {
  const c = dati?.configura;
  return c && typeof c === 'object' ? c : null;
}

/** L'avanzamento dell'ultimo sync (in corso o finito), oppure null. */
export function avanzamentoDi(dati) {
  const a = configuraDi(dati)?.avanzamento;
  return a && typeof a === 'object' && Array.isArray(a.passi) ? a : null;
}

const PAROLE_STATO = { 'in-corso': 'in corso', finito: 'finito', fermato: 'fermato', interrotto: 'interrotto', errore: 'non riuscito' };
const SEGNI_PASSO = { fatto: 'spunta', errore: 'avviso', saltato: 'chiudi' };

/** La larghezza della barra: i passi chiusi su quelli totali, a passi di 5 (classi w-0 … w-100). */
function larghezza(a) {
  const totali = finito(a.passiTotali) && a.passiTotali > 0 ? a.passiTotali : lista(a.passi).length;
  if (!totali) return 0;
  const chiusi = finito(a.passiFatti) ? a.passiFatti : 0;
  return Math.min(100, Math.round(((chiusi / totali) * 100) / 5) * 5);
}

/** Dove è adesso, in una frase: il passo in corso con i suoi conteggi veri, o la sua frase se non si misura. */
function fraseOra(a) {
  const p = a.ora;
  if (!p || typeof p !== 'object') return 'sto cominciando…';
  const titolo = testo(p.titolo) || 'un passo';
  if (finito(p.totale) && p.totale > 0) return `${titolo}: ${finito(p.fatti) ? p.fatti : 0} su ${p.totale}`;
  return `${titolo}: ${testo(p.frase) || 'sto guardando…'}`;
}

/**
 * La barra piccola, in alto nella barra laterale (da ogni pagina): solo mentre un sync gira. Porta alla pagina di
 * «Configurati da solo», dove c'è tutto.
 */
export function barraSync(dati) {
  const a = avanzamentoDi(dati);
  if (!a || a.stato !== 'in-corso') return '';
  const chi = testo(a.chi) || 'Configurati da solo';
  const totali = finito(a.passiTotali) ? a.passiTotali : lista(a.passi).length;
  const quanti = `${finito(a.passiFatti) ? a.passiFatti : 0} su ${totali} ${plurale(totali, 'passo', 'passi')}`;
  return `<a class="sync-in-alto" href="#configura" data-k="sync-in-alto" role="status" aria-label="${esc(`${chi}: ${quanti}. ${fraseOra(a)}`)}">` +
    `<span class="sync-testa"><span class="puntini" aria-hidden="true"><i></i><i></i><i></i></span><strong>${esc(chi)}</strong><span class="sync-conto num">${esc(quanti)}</span></span>` +
    `<span class="lettura-barra" aria-hidden="true"><span class="lettura-pieno w-${larghezza(a)}"></span></span>` +
    `<span class="sync-ora">${esc(fraseOra(a))}</span></a>`;
}

function vociRiassunto(voci, conPerche = false) {
  return lista(voci).map((v) => {
    const cosa = testo(v?.cosa);
    if (!cosa) return '';
    const quanti = finito(v?.quanti) ? ` (${v.quanti})` : '';
    const perche = conPerche && testo(v?.perche) ? `: ${testo(v.perche)}` : '';
    return `<li>${esc(`${cosa}${quanti}${perche}`)}</li>`;
  }).join('');
}

/** Il riassunto vero di un sync finito: cosa è entrato, cosa aspetta il «Tieni», cosa non è riuscito e perché. */
function riassunto(a) {
  const r = a.riassunto && typeof a.riassunto === 'object' ? a.riassunto : null;
  if (!r) return '';
  const entrati = vociRiassunto(r.entrati);
  const aspettano = vociRiassunto(r.aspettano);
  const no = vociRiassunto(r.nonRiusciti, true);
  const note = lista(r.note).map((n) => (testo(n) ? `<li>${esc(n)}</li>` : '')).join('');
  if (!entrati && !aspettano && !no && !note) return '<p class="discreto" data-k="sync-niente">Non è entrato niente.</p>';
  return '<div class="sync-riassunto" data-k="sync-riassunto">' +
    (entrati ? `<h4>È entrato</h4><ul data-k="sync-entrati">${entrati}</ul>` : '') +
    (aspettano ? `<h4>Aspetta il tuo «Tieni»</h4><ul data-k="sync-aspettano">${aspettano}</ul>` : '') +
    (no ? `<h4>Non è riuscito</h4><ul data-k="sync-non-riusciti">${no}</ul>` : '') +
    (note ? `<ul class="discreto" data-k="sync-note">${note}</ul>` : '') + '</div>';
}

/**
 * La barra grande, nella pagina di «Configurati da solo»: chi lavora, i passi uno per uno, la barra e «Ferma» mentre
 * gira; il riassunto vero quando ha finito.
 */
export function bloccoAvanzamento(dati, adesso, u) {
  const a = avanzamentoDi(dati);
  if (!a) return '';
  const inCorso = a.stato === 'in-corso';
  const chi = testo(a.chi) || 'Configurati da solo';
  const stato = PAROLE_STATO[a.stato] ?? a.stato;
  const quando = inCorso ? (testo(a.iniziato) ? `partito ${tempoFa(a.iniziato, adesso)}` : '') : testo(a.finito) ? `${tempoFa(a.finito, adesso)}` : testo(a.aggiornato) ? `${tempoFa(a.aggiornato, adesso)}` : '';
  const passi = lista(a.passi).map((p) => {
    const s = testo(p?.stato);
    const conti = finito(p?.totale) && p.totale > 0 ? ` · ${finito(p.fatti) ? p.fatti : 0} su ${p.totale}` : '';
    const frase = testo(p?.frase) ? ` · ${testo(p.frase)}` : s === 'in-corso' && !conti ? ' · sto guardando…' : '';
    const segno = s === 'in-corso' ? '<span class="puntini" aria-hidden="true"><i></i><i></i><i></i></span>' : SEGNI_PASSO[s] ? icona(SEGNI_PASSO[s]) : '<span class="sync-vuoto" aria-hidden="true"></span>';
    const parola = { attesa: 'da fare', 'in-corso': 'adesso', fatto: 'fatto', saltato: 'saltato', errore: 'non riuscito' }[s] ?? s;
    return `<li class="sync-passo sync-${esc(s || 'attesa')}" data-k="sync-passo-${esc(testo(p?.id))}">${segno}<span>${esc(`${testo(p?.titolo)}`)}<span class="solo-lettori">: ${esc(parola)}</span>${esc(`${conti}${frase}`)}</span></li>`;
  }).join('');
  const fermo = u?.inCorso?.configura === true;
  return `<div class="sync" data-k="sync" role="status">` +
    `<p class="sync-titolo"><strong>${esc(chi)}</strong> · <span data-k="sync-stato">${esc(stato)}</span>${quando ? ` · ${esc(quando)}` : ''}</p>` +
    `<div class="lettura-barra" aria-hidden="true"><span class="lettura-pieno w-${larghezza(a)}"></span></div>` +
    `<p class="discreto num" data-k="sync-conto">${esc(`${finito(a.passiFatti) ? a.passiFatti : 0} passi su ${finito(a.passiTotali) ? a.passiTotali : lista(a.passi).length}`)}${inCorso ? ` · ${esc(fraseOra(a))}` : ''}</p>` +
    `<ol class="sync-passi" data-k="sync-passi">${passi}</ol>` +
    (inCorso
      ? `<div class="azioni">${bottone({ azione: 'configura-ferma', etichetta: a.fermaChiesto ? 'Mi fermo appena finisco questo pezzo…' : 'Ferma', icona: 'chiudi', classe: 'bottone-quieto', fermo: fermo || a.fermaChiesto === true })}</div>`
      : riassunto(a)) +
    (a.stato === 'interrotto' ? '<p class="nota-riga" data-k="sync-interrotto">Si è interrotto senza finire (l\'assistente si è spento, o il computer ha dormito): quello che era entrato resta, il resto si rifà rilanciandolo.</p>' : '') +
    errore(u ?? { errori: {} }, 'configura') + '</div>';
}

/** I clic di «Configurati da solo». Per ora: «Ferma» il sync in corso. */
export function azioneConfigura(azione, bersaglio, { stato, api, esegui }) {
  const cosa = azione.slice('configura-'.length);
  if (cosa === 'ferma') {
    esegui('configura', () => api('/api/configura', { azione: 'ferma' }));
  }
}
