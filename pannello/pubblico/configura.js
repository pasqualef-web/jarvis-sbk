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

// ───────────────────────────── la scheda, la proposta, il benvenuto ─────────────────────────────

const COSA_GUARDO = 'Guardo sul tuo computer cosa hai già: i tuoi md di Claude Code (regole, memoria, passaggi), i .env dei tuoi progetti (solo i nomi delle variabili), gh e aws, un SBK o un Jarvis, e i connettori del tuo Claude solo se lo spunti qui sotto. Poi ti propongo cosa collegare.';
const FRASE_CONNETTORI = 'Per vedere i tuoi connettori chiedo l\'elenco a Claude, che li controlla uno per uno: quelli che sono programmi sul tuo computer partono per un momento.';

/**
 * La spunta «Guarda anche i connettori del mio Claude», spenta di serie: `claude mcp list` fa partire per un momento i
 * connettori che sono programmi sul computer (con le loro chiavi, fuori dal recinto), quindi lo fa solo chi lo sceglie.
 */
function spuntaConnettori(u, fermo) {
  const si = u?.configura?.connettori === true;
  return `<label class="configura-spunta" data-k="spunta-connettori">` +
    `<input type="checkbox" data-azione="configura-connettori"${si ? ' checked' : ''}${fermo ? ' disabled' : ''}>` +
    `<span><strong>Guarda anche i connettori del mio Claude</strong><span class="discreto" data-k="frase-connettori">${esc(FRASE_CONNETTORI)}</span></span></label>`;
}
const COSA_NO = 'Non guardo login, impostazioni e conversazioni di Claude, né il portachiavi. Le chiavi le legge il programma, mai Claude, e non collego niente finché non mi dici di sì.';
const PERMESSO_MAC = 'La prima volta il Mac ti chiede il permesso per Scrivania, Documenti e Scaricati: è normale. Se dici no, salto quella cartella e te lo dico.';

/** La proposta dell'ultima ricerca, oppure null. */
export function propostaDi(dati) {
  const p = configuraDi(dati)?.proposta;
  return p && typeof p === 'object' && Array.isArray(p.voci) ? p : null;
}

function inCorsoOra(dati) {
  return avanzamentoDi(dati)?.stato === 'in-corso';
}

function elencoParole(parole) {
  const p = parole.filter(Boolean);
  if (p.length < 2) return p[0] ?? '';
  return `${p.slice(0, -1).join(', ')} e ${p.at(-1)}`;
}

function contiMd(c) {
  return elencoParole([
    finito(c?.regole) && c.regole ? `${c.regole} ${plurale(c.regole, 'regola', 'regole')}` : '',
    finito(c?.ricordi) && c.ricordi ? `${c.ricordi} ${plurale(c.ricordi, 'ricordo', 'ricordi')}` : '',
    finito(c?.documenti) && c.documenti ? `${c.documenti} ${plurale(c.documenti, 'documento', 'documenti')}` : '',
  ]);
}

/** «41 regole e 60 ricordi nei tuoi md; una chiave per PostHog; GitHub già pronto con gh; 5 connettori nel tuo Claude» */
export function fraseTrovato(p) {
  const voci = lista(p?.voci);
  const md = voci.filter((v) => v.tipo === 'md');
  const somma = (k) => md.reduce((s, v) => s + (finito(v.conti?.[k]) ? v.conti[k] : 0), 0);
  const fonti = voci.filter((v) => v.tipo === 'fonte').map((v) => testo(v.nome));
  const conn = voci.filter((v) => v.tipo === 'connettore').length;
  const gh = voci.find((v) => v.tipo === 'gh');
  const progetti = voci.find((v) => v.tipo === 'progetti');
  const pezzi = [
    md.length ? `${contiMd({ regole: somma('regole'), ricordi: somma('ricordi'), documenti: somma('documenti') })} nei tuoi md` : '',
    fonti.length ? `${fonti.length === 1 ? 'una chiave' : 'le chiavi'} per ${elencoParole(fonti)}` : '',
    gh ? 'GitHub già pronto con gh' : '',
    conn ? `${conn} ${plurale(conn, 'connettore', 'connettori')} nel tuo Claude` : '',
    voci.some((v) => v.tipo === 'sbk') ? 'il tuo SBK' : '',
    voci.find((v) => v.tipo === 'jarvis') ? testo(voci.find((v) => v.tipo === 'jarvis').nome) : '',
    progetti ? `${progetti.quanti} ${plurale(progetti.quanti, 'progetto', 'progetti')}` : '',
  ].filter(Boolean);
  return pezzi.join('; ');
}

function esitoVoce(v) {
  const e = v?.esito;
  if (!e || typeof e !== 'object' || !testo(e.messaggio)) return '';
  return `<p class="configura-esito ${e.ok ? 'configura-esito-ok' : 'configura-esito-no'}" data-k="esito-${esc(v.id)}">${icona(e.ok ? 'spunta' : 'avviso')}<span>${esc(e.messaggio)}</span></p>`;
}

function dettaglioVoce(v) {
  if (v.tipo === 'md') {
    const dove = lista(v.dove).map(testo).filter(Boolean).join(', ');
    return `${contiMd(v.conti)}${finito(v.file) ? ` · ${v.file} ${plurale(v.file, 'file', 'file')}` : ''}${dove ? ` · da ${dove}` : ''}`;
  }
  if (v.tipo === 'fonte') {
    const nomi = lista(v.nomi).map(testo).filter(Boolean).join(', ');
    const altri = lista(v.altri).length ? ` · anche in ${lista(v.altri).map(testo).join(', ')}` : '';
    return `da ${testo(v.dove)}${nomi ? ` (${nomi})` : ''}${altri}`;
  }
  if (v.tipo === 'gh') return `con il gh di questo computer${testo(v.chi) ? `, account ${testo(v.chi)}` : ''}: non leggo nessun token`;
  return '';
}

function vocePerScegliere(v, u, fermo) {
  const tolta = u?.configura?.tolte?.[v.id] === true;
  return `<li class="configura-voce" data-k="voce-${esc(v.id)}"><label class="configura-voce-testo">` +
    `<input type="checkbox" data-azione="configura-scegli" data-id="${esc(v.id)}"${tolta ? '' : ' checked'}${fermo ? ' disabled' : ''}>` +
    `<span><strong>${esc(testo(v.nome))}</strong><span class="discreto">${esc(dettaglioVoce(v))}</span></span></label>${esitoVoce(v)}</li>`;
}

function connettore(v, u) {
  const host = testo(v.indirizzo) || testo(v.programma);
  const chi = `<strong>${esc(testo(v.nome))}</strong>${host ? `<span class="discreto">${esc(host)}</span>` : ''}`;
  if (!v.gestito) return `<li class="configura-voce" data-k="conn-${esc(v.id)}"><span class="configura-voce-testo"><span>${chi}</span></span></li>`;
  if (v.gia) return `<li class="configura-voce" data-k="conn-${esc(v.id)}"><span class="configura-voce-testo">${icona('spunta')}<span>${chi}<span class="discreto">già collegato</span></span></span></li>`;
  const task = v.gestito === 'task';
  const chiave = task ? 'taskmanager' : `connettore:${v.gestito}`;
  const esito = testo(u?.esiti?.[chiave]);
  const sbaglio = testo(u?.errori?.[chiave]);
  const fermo = u?.inCorso?.[chiave] === true;
  const tasto = task
    ? bottone({ azione: 'task-manager-prova', etichetta: fermo ? 'Collego…' : 'Collega', icona: 'spina', fermo })
    : bottone({ azione: 'connettore-verifica', id: v.gestito, etichetta: fermo ? 'Collego…' : 'Collega', icona: 'spina', fermo });
  return `<li class="configura-voce" data-k="conn-${esc(v.id)}"><span class="configura-voce-testo"><span>${chi}` +
    (v.stato === 'auth' ? '<span class="discreto">da autorizzare nel tuo Claude: «Collega» ti dice come</span>' : '') + `</span></span>${tasto}` +
    (esito ? `<p class="configura-esito configura-esito-ok" role="status">${esc(esito)}</p>` : '') +
    (sbaglio ? `<p class="configura-esito configura-esito-no" role="alert">${icona('avviso')}<span>${esc(sbaglio)}</span></p>` : '') + '</li>';
}

/** La proposta: cosa ho trovato, cosa si collega da qui (con le caselle), il resto con i suoi pulsanti o rimandi. */
function bloccoProposta(dati, adesso, u) {
  const p = propostaDi(dati);
  if (!p) return '';
  const voci = lista(p.voci);
  const quando = testo(p.finito) ? ` · ${tempoFa(p.finito, adesso)}` : '';
  if (!voci.length) {
    return `<div class="configura-proposta" data-k="proposta"><p class="nota-riga" data-k="niente">Non ho trovato niente da portare dentro${esc(quando)}. Puoi collegare le fonti una per una da «Collega».</p>${saltati(p)}</div>`;
  }
  const fermo = u?.inCorso?.configura === true || inCorsoOra(dati);
  const daFare = voci.filter((v) => v.si);
  const gia = voci.filter((v) => (v.tipo === 'fonte' || v.tipo === 'gh' || v.tipo === 'md') && v.gia);
  const incomplete = voci.filter((v) => v.tipo === 'fonte' && !v.gia && v.aMano !== true && lista(v.manca).length);
  // Slack con la chiave: solo in elenco, senza spunta né tasto (la chiave di un .env può essere di un altro)
  const aMano = voci.filter((v) => v.tipo === 'fonte' && !v.gia && v.aMano === true);
  const conn = voci.filter((v) => v.tipo === 'connettore');
  const sbk = voci.find((v) => v.tipo === 'sbk');
  const jarvis = voci.find((v) => v.tipo === 'jarvis');
  const progetti = voci.find((v) => v.tipo === 'progetti');
  const scelte = daFare.filter((v) => u?.configura?.tolte?.[v.id] !== true).length;
  let html = `<p data-k="trovato"><strong>Ho trovato</strong>${esc(quando)}: ${esc(fraseTrovato(p))}.</p>`;
  if (daFare.length) {
    html += '<h4>Da collegare adesso</h4>' +
      `<ul class="configura-voci" data-k="da-fare">${daFare.map((v) => vocePerScegliere(v, u, fermo)).join('')}</ul>` +
      '<p class="discreto">I md non entrano subito nella memoria: aspettano il tuo «Tieni» in Collega, «Il tuo SBK, il tuo Jarvis, i tuoi md». Le fonti le provo in sola lettura e ti dico com\'è andata, una per una.</p>' +
      `<div class="azioni" data-k="azioni-proposta">${bottone({ azione: 'configura-applica', etichetta: `Sì, collega quelle scelte (${scelte})`, icona: 'spunta', classe: 'bottone-pieno', fermo: fermo || !scelte })}` +
      `${bottone({ azione: 'configura-tutte', etichetta: 'Sì a tutte', fermo })}</div>`;
  }
  const esitiFatti = voci.filter((v) => !v.si && v.esito);
  if (gia.length || esitiFatti.length) {
    html += '<h4>Già collegate</h4>' + `<ul class="configura-voci" data-k="gia">${[...new Set([...gia, ...esitiFatti])].map((v) => `<li class="configura-voce"><span class="configura-voce-testo">${icona('spunta')}<span><strong>${esc(testo(v.nome))}</strong><span class="discreto">${esc(dettaglioVoce(v))}</span></span></span>${esitoVoce(v)}</li>`).join('')}</ul>`;
  }
  if (incomplete.length) {
    html += '<h4>Da completare</h4>' + `<ul class="configura-voci" data-k="incomplete">${incomplete.map((v) => `<li class="configura-voce"><span class="configura-voce-testo"><span><strong>${esc(testo(v.nome))}</strong>` +
      `<span class="discreto">${esc(`Ho trovato la chiave in ${testo(v.dove)}, ma non ${elencoParole(lista(v.manca).map((m) => `«${testo(m)}»`))}: aggiungilo in quel file e rifallo, oppure collegala da «Collega».`)}</span></span></span></li>`).join('')}</ul>`;
  }
  if (aMano.length) {
    html += '<h4>Da collegare tu</h4>' + `<ul class="configura-voci" data-k="a-mano">${aMano.map((v) => `<li class="configura-voce" data-k="a-mano-${esc(v.id)}"><span class="configura-voce-testo"><span><strong>${esc(testo(v.nome))}</strong>` +
      `<span class="discreto">${esc(`Ho trovato una chiave di ${testo(v.nome)} in ${testo(v.dove)}: se è tua collegala tu da «Collega», dove vedi di chi è.`)}</span></span></span></li>`).join('')}</ul>`;
  }
  if (conn.length) {
    const gestiti = conn.filter((c) => c.gestito);
    const altri = conn.filter((c) => !c.gestito);
    html += '<h4>I connettori del tuo Claude</h4>' +
      (gestiti.length ? `<p class="discreto">Questi li so già usare: «Collega» li prova con il tuo Claude, uno per volta (se serve un accesso, passa dal browser).</p><ul class="configura-voci" data-k="conn-gestiti">${gestiti.map((c) => connettore(c, u)).join('')}</ul>` : '') +
      (altri.length ? `<p class="discreto" data-k="non-gestiti">Non ancora gestiti: ${esc(altri.map((c) => testo(c.nome)).join(', '))}. Non li do al cervello.</p>` : '');
  }
  if (sbk) {
    html += '<h4>Il tuo SBK</h4>' +
      `<p class="discreto" data-k="sbk">${esc(`Hai già SBK su questo computer${testo(sbk.comando) ? ` (${testo(sbk.comando)})` : ''}, con i dati in ${testo(sbk.dati)}.`)} Per usarlo come memoria al posto di quello incluso, metti questo nella configurazione dell'assistente (come dice il README, «Collegare SBK vero») e riaccendilo:</p>` +
      `<pre class="manifest configura-comando" data-k="sbk-blocco">${esc(testo(sbk.blocco))}</pre>`;
  }
  if (jarvis) {
    const dove = lista(jarvis.trovati).map((t) => `${testo(t.cosa)} (${testo(t.dove)})`).join(', ');
    html += '<h4>Il tuo Jarvis</h4>' +
      `<p class="discreto" data-k="jarvis">${esc(`Ho visto ${dove}.`)} Per portare qui quello che ha già collegato: accendi la porta in «Il tuo SBK, il tuo Jarvis, i tuoi md» e incolla nel suo Claude il comando che trovi lì. Il travaso si vede in questa stessa barra.</p>` +
      `<div class="azioni"><a class="bottone" data-k="vai-arrivi" href="#collega">${icona('spina')}<span>Apri «Il tuo SBK, il tuo Jarvis, i tuoi md»</span></a></div>`;
  }
  if (progetti) {
    const prime = lista(progetti.cartelle).slice(0, 8).map(testo);
    html += '<h4>I tuoi progetti</h4>' +
      `<p class="discreto" data-k="progetti">${esc(`${progetti.quanti} ${plurale(progetti.quanti, 'progetto', 'progetti')}: ${prime.join(', ')}${progetti.quanti > prime.length ? '…' : ''}.`)} Se vuoi che ci lavori, sceglili come cartelle di lavoro in «Cosa può fare»: da qui non accendo niente.</p>` +
      `<div class="azioni"><a class="bottone" data-k="vai-permessi" href="#permessi">${icona('scudo')}<span>Apri «Cosa può fare»</span></a></div>`;
  }
  return `<div class="configura-proposta" data-k="proposta">${html}${saltati(p)}</div>`;
}

function saltati(p) {
  const s = lista(p?.saltati).filter((x) => testo(x?.cosa));
  if (!s.length) return '';
  return `<h4>Saltato</h4><ul class="discreto" data-k="saltati">${s.map((x) => `<li>${esc(`${testo(x.cosa)}: ${testo(x.perche)}`)}</li>`).join('')}</ul>`;
}

/**
 * La parte fissa di «Configurati da solo» (Personalizza, la sua pagina): cosa guarda e cosa no, il tasto per lanciarlo
 * e rilanciarlo, la barra grande, la proposta con gli esiti. Vuota con i dati di esempio.
 */
export function schedaConfigura(dati, adesso, u) {
  if (!configuraDi(dati)) return '';
  const inCorso = inCorsoOra(dati);
  const fermo = u?.inCorso?.configura === true;
  const gia = propostaDi(dati);
  const esito = testo(u?.esiti?.configura);
  return `<div class="configura" data-k="configura">` +
    `<p class="discreto">${esc(COSA_GUARDO)}</p><p class="discreto">${esc(COSA_NO)}</p>` +
    (dati?.mac ? `<p class="nota-riga" data-k="permesso-mac">${esc(PERMESSO_MAC)}</p>` : '') +
    spuntaConnettori(u, fermo || inCorso) +
    `<div class="azioni" data-k="azioni-configura">${bottone({ azione: 'configura-cerca', etichetta: inCorso ? 'Sto lavorando…' : gia ? 'Rifallo' : 'Configurati da solo', icona: 'scintilla', classe: gia ? '' : 'bottone-pieno', fermo: fermo || inCorso })}</div>` +
    (esito ? `<p class="fonte-esito" role="status" data-k="esito-configura">${esc(esito)}</p>` : '') +
    (avanzamentoDi(dati) ? bloccoAvanzamento(dati, adesso, u) : errore(u ?? { errori: {} }, 'configura')) +
    bloccoProposta(dati, adesso, u) + '</div>';
}

/** La pagina di «Configurati da solo» (#configura), dove porta la barra in alto. */
export function vistaConfigura(dati, adesso, u) {
  const testa = '<header class="testata"><h1>Configurati da solo</h1><p>Porto dentro quello che hai già, solo quando me lo chiedi.</p></header>';
  if (!configuraDi(dati)) return `${testa}<p class="nota-riga" data-k="esempio">Con i dati di esempio non c'è niente da configurare: lo fai nell'assistente con i tuoi dati.</p>`;
  return testa + schedaConfigura(dati, adesso, u);
}

/** Il passo del benvenuto, subito dopo il cervello: due righe su cosa guarda e cosa no, «Sì, fallo» e «Più tardi». */
export function passoConfigura(dati, u) {
  const inCorso = inCorsoOra(dati);
  const fermo = u?.inCorso?.configura === true;
  return '<h2 id="benvenuto-titolo" tabindex="-1">Vuoi che mi configuri da solo?</h2>' +
    `<p class="benvenuto-sotto">${esc(COSA_GUARDO)}</p>` +
    `<p class="benvenuto-sotto">${esc(COSA_NO)}</p>` +
    (dati?.mac ? `<p class="nota-riga" data-k="permesso-mac">${esc(PERMESSO_MAC)}</p>` : '') +
    spuntaConnettori(u, fermo || inCorso) +
    (inCorso ? '<p class="fonte-esito" role="status" data-k="gia-in-corso">Sto già guardando: la barra in alto ti dice a che punto sono.</p>' : '') +
    errore(u ?? { errori: {} }, 'configura') +
    '<div class="benvenuto-azioni"><button type="button" class="bottone bottone-quieto" data-k="indietro" data-azione="benvenuto-indietro">Indietro</button>' +
    '<span class="benvenuto-destra"><button type="button" class="bottone bottone-quieto" data-k="dopo" data-azione="benvenuto-avanti">Più tardi</button>' +
    `<button type="button" class="bottone bottone-pieno" data-k="si-fallo" data-azione="configura-cerca" data-poi="avanti"${fermo || inCorso ? ' disabled' : ''}>Sì, fallo</button></span></div>`;
}

/** Nella fine del benvenuto: dove trovare quello che ha trovato (solo se si è cercato). */
export function rigaFineConfigura(dati) {
  if (!inCorsoOra(dati) && !propostaDi(dati)) return '';
  return '<p class="benvenuto-sotto" data-k="fine-configura">Quello che ho trovato sul tuo computer ti aspetta in <a href="#configura">«Configurati da solo»</a>: lì scegli cosa collegare.</p>';
}

/**
 * I clic di «Configurati da solo»: la spunta dei connettori, «cerca» (dal benvenuto anche il passo dopo), le caselle
 * delle voci, «applica» con le voci scelte o «tutte», «Ferma». La rete gliela dà app.js (`api`, `esegui`).
 */
export function azioneConfigura(azione, bersaglio, { stato, api, esegui, disegna, avanti }) {
  const cosa = azione.slice('configura-'.length);
  if (!stato.ui.configura) stato.ui.configura = { tolte: {}, connettori: false };
  const ui = stato.ui.configura;
  const tieniEsito = (r) => {
    if (r && typeof r.messaggio === 'string') stato.ui.esiti.configura = r.messaggio;
  };
  if (cosa === 'ferma') {
    esegui('configura', async () => tieniEsito(await api('/api/configura', { azione: 'ferma' })));
    return;
  }
  if (cosa === 'cerca') {
    delete stato.ui.esiti.configura;
    ui.tolte = {};
    // i connettori solo con la spunta (spenta di serie)
    const corpo = { azione: 'cerca', connettori: ui.connettori === true };
    esegui('configura', async () => tieniEsito(await api('/api/configura', corpo)));
    if (bersaglio?.dataset?.poi === 'avanti' && typeof avanti === 'function') avanti();
    return;
  }
  if (cosa === 'connettori') {
    ui.connettori = ui.connettori !== true;
    if (typeof disegna === 'function') disegna();
    return;
  }
  if (cosa === 'scegli') {
    const id = bersaglio?.dataset?.id || '';
    if (id) ui.tolte[id] = ui.tolte[id] !== true;
    if (typeof disegna === 'function') disegna();
    return;
  }
  if (cosa === 'applica' || cosa === 'tutte') {
    const voci = lista(propostaDi(stato.dati)?.voci).filter((v) => v.si);
    const corpo = cosa === 'tutte' ? { azione: 'applica', tutte: true } : { azione: 'applica', ids: voci.filter((v) => ui.tolte[v.id] !== true).map((v) => v.id) };
    delete stato.ui.esiti.configura;
    esegui('configura', async () => tieniEsito(await api('/api/configura', corpo)));
  }
}
