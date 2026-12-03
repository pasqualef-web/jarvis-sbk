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
// nel benvenuto i connettori non hanno la spunta (vedi FRASE_CONNETTORI_BENVENUTO): il resto è lo stesso
const COSA_GUARDO_BENVENUTO = 'Guardo sul tuo computer cosa hai già: i tuoi md di Claude Code (regole, memoria, passaggi), i .env dei tuoi progetti (solo i nomi delle variabili), gh e aws, un SBK o un Jarvis. Poi ti propongo cosa collegare.';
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

// ───────────────────────────── la lista delle scelte ─────────────────────────────
//
// Una riga per ogni cosa trovata: il nome in chiaro, una frase su cosa succede se dici sì, e un interruttore grande
// sì/no a destra. Nasce acceso quello che il programma giudica sicuro (le fonti con la chiave che hai già, gh: si
// leggono soltanto); nasce spento quello che vuole una tua scelta esplicita (le regole e i ricordi dei tuoi md, i
// connettori del tuo Claude, che possono anche scrivere). I dettagli (file, variabili, percorsi) stanno dietro
// «Dettagli», chiuso. In fondo un solo pulsante: «Collega quello che ho scelto (N)».

const NOMI_CONNETTORI = { slack: 'Slack', posta: 'La posta (Gmail)', calendario: 'Il calendario (Google Calendar)', task: 'Il task manager' };

/** Acceso di serie: le fonti con la chiave che c'è e gh (solo lettura). Spento: md e connettori, scelta esplicita. */
export function accesoDiSerie(v) {
  return v?.tipo === 'fonte' || v?.tipo === 'gh';
}

/** La scelta di adesso per una voce: quella della persona se ha toccato l'interruttore, altrimenti quella di serie. */
export function sceltaDi(v, u) {
  const s = u?.configura?.scelte?.[v?.id];
  return typeof s === 'boolean' ? s : accesoDiSerie(v);
}

/** Il nome in chiaro di una voce. */
function nomeVoce(v) {
  if (v.tipo === 'md') return `${v.id === 'md-progetti' ? 'Dai CLAUDE.md dei tuoi progetti' : 'Dai tuoi md di Claude Code'}: ${contiMd(v.conti) || 'niente'}`;
  if (v.tipo === 'gh') return 'GitHub';
  if (v.tipo === 'connettore') return `${NOMI_CONNETTORI[v.gestito] ?? testo(v.nome)}, con il tuo Claude`;
  return testo(v.nome);
}

/** Cosa succede se dici sì, in una frase; per quello che nasce spento, anche perché. */
function fraseVoce(v) {
  if (v.tipo === 'md') return 'Le porto qui: entrano solo quando dici «Tieni», e non mi danno permessi. Parte su no: le scegli tu.';
  if (v.tipo === 'gh') return 'Leggo le tue PR con il gh di questo computer, solo in lettura.';
  if (v.tipo === 'connettore') return `Lo leggo con il tuo Claude, solo in lettura. Parte su no: è un connettore che può anche scrivere.`;
  return 'Lo leggo in sola lettura, con la chiave che hai già, e ti dico se funziona.';
}

/** I dettagli di una voce (file, variabili, percorsi): dietro «Dettagli», chiuso. */
function dettaglioVoce(v) {
  if (v.tipo === 'md') {
    const dove = lista(v.dove).map(testo).filter(Boolean).join(', ');
    return `${finito(v.file) ? `${v.file} ${plurale(v.file, 'file', 'file')}` : ''}${dove ? ` · da ${dove}` : ''}`;
  }
  if (v.tipo === 'fonte') {
    const nomi = lista(v.nomi).map(testo).filter(Boolean).join(', ');
    const altri = lista(v.altri).length ? ` · anche in ${lista(v.altri).map(testo).join(', ')}` : '';
    return `da ${testo(v.dove)}${nomi ? ` (${nomi})` : ''}${altri}`;
  }
  if (v.tipo === 'gh') return `con il gh di questo computer${testo(v.chi) ? `, account ${testo(v.chi)}` : ''}: non leggo nessun token`;
  if (v.tipo === 'connettore') return [testo(v.indirizzo) || testo(v.programma), v.stato === 'auth' ? 'da autorizzare nel tuo Claude' : ''].filter(Boolean).join(' · ');
  return '';
}

function dettagli(v) {
  const d = dettaglioVoce(v);
  return d ? `<details class="scelta-dettagli" data-k="dettagli-${esc(v.id)}"><summary>Dettagli</summary><p>${esc(d)}</p></details>` : '';
}

/** L'interruttore grande sì/no di una riga: lo stato si capisce senza leggere (colore e posizione), e c'è la parola. */
function interruttoreScelta(v, acceso, fermo) {
  return `<button type="button" class="interruttore interruttore-grande" role="switch" aria-checked="${acceso ? 'true' : 'false'}" ` +
    `aria-label="${esc(nomeVoce(v))}" data-k="si-no-${esc(v.id)}" data-azione="configura-scegli" data-id="${esc(v.id)}"${fermo ? ' disabled' : ''}>` +
    `<span class="interruttore-segno" aria-hidden="true"></span><span class="interruttore-stato">${acceso ? 'Sì' : 'No'}</span></button>`;
}

function rigaScelta(v, u, fermo) {
  const acceso = sceltaDi(v, u);
  return `<li class="scelta-riga${acceso ? ' scelta-si' : ''}" data-k="voce-${esc(v.id)}"><div class="scelta-testo">` +
    `<strong class="scelta-nome">${esc(nomeVoce(v))}</strong><span class="scelta-frase">${esc(fraseVoce(v))}</span>${dettagli(v)}</div>` +
    `${interruttoreScelta(v, acceso, fermo)}${esitoVoce(v)}</li>`;
}

/** Una riga senza interruttore: quello che si collega da «Collega» (la chiave di Slack, una fonte a cui manca un campo). */
function rigaATe(v, frase) {
  return `<li class="scelta-riga" data-k="a-mano-${esc(v.id)}"><div class="scelta-testo"><strong class="scelta-nome">${esc(testo(v.nome))}</strong>` +
    `<span class="scelta-frase">${esc(frase)}</span></div></li>`;
}

/** Le voci che si possono scegliere, nell'ordine della lista: prima quelle che nascono accese. */
function vociDaScegliere(p) {
  const si = lista(p?.voci).filter((v) => v.si === true && !v.gia);
  return [...si.filter(accesoDiSerie), ...si.filter((v) => !accesoDiSerie(v))];
}

/** Quante voci sono scelte adesso (il numero sul pulsante). */
export function quanteScelte(dati, u) {
  return vociDaScegliere(propostaDi(dati)).filter((v) => sceltaDi(v, u)).length;
}

/** Il resto, chiuso dietro «Altro che ho visto»: già collegate, SBK, Jarvis, progetti, connettori non gestiti, saltato. */
function altroVisto(p) {
  const voci = lista(p.voci);
  const pezzi = [];
  const gia = voci.filter((v) => v.gia && v.tipo !== 'connettore');
  if (gia.length) pezzi.push(`<li data-k="gia">${esc(`Già collegate: ${gia.map(nomeVoce).join(', ')}.`)}</li>`);
  const connGia = voci.filter((v) => v.tipo === 'connettore' && v.gia);
  if (connGia.length) pezzi.push(`<li>${esc(`Già collegati con il tuo Claude: ${connGia.map(nomeVoce).join(', ')}.`)}</li>`);
  const altri = voci.filter((v) => v.tipo === 'connettore' && !v.gestito);
  if (altri.length) pezzi.push(`<li data-k="non-gestiti">${esc(`Connettori che non so ancora usare: ${altri.map((c) => testo(c.nome)).join(', ')}. Non li do al cervello.`)}</li>`);
  const sbk = voci.find((v) => v.tipo === 'sbk');
  if (sbk) {
    pezzi.push(`<li data-k="sbk">${esc(`Hai già SBK su questo computer${testo(sbk.comando) ? ` (${testo(sbk.comando)})` : ''}, con i dati in ${testo(sbk.dati)}.`)} Per usarlo come memoria al posto di quello incluso, metti questo nella configurazione dell'assistente (README, «Collegare SBK vero») e riaccendilo:` +
      `<pre class="manifest configura-comando" data-k="sbk-blocco">${esc(testo(sbk.blocco))}</pre></li>`);
  }
  const jarvis = voci.find((v) => v.tipo === 'jarvis');
  if (jarvis) {
    const dove = lista(jarvis.trovati).map((t) => `${testo(t.cosa)} (${testo(t.dove)})`).join(', ');
    pezzi.push(`<li data-k="jarvis">${esc(`Ho visto ${dove}.`)} Per portare qui quello che ha già collegato: in «Collega», «Il tuo SBK, il tuo Jarvis, i tuoi md», accendi la porta e incolla nel suo Claude il comando che trovi lì.</li>`);
  }
  const progetti = voci.find((v) => v.tipo === 'progetti');
  if (progetti) {
    const prime = lista(progetti.cartelle).slice(0, 8).map(testo);
    pezzi.push(`<li data-k="progetti">${esc(`${progetti.quanti} ${plurale(progetti.quanti, 'progetto', 'progetti')}: ${prime.join(', ')}${progetti.quanti > prime.length ? '…' : ''}.`)} Se vuoi che ci lavori, sceglili in «Cosa può fare»: da qui non accendo niente.</li>`);
  }
  for (const x of lista(p.saltati).filter((y) => testo(y?.cosa))) pezzi.push(`<li data-k="saltati">${esc(`${testo(x.cosa)}: ${testo(x.perche)}`)}</li>`);
  if (!pezzi.length) return '';
  return `<details class="scelte-altro" data-k="altro-visto"><summary>Altro che ho visto (${pezzi.length})</summary><ul>${pezzi.join('')}</ul></details>`;
}

/** Il giro dopo il clic: chi era stato scelto in quel giro, con gli esiti, e quante voci sono rimaste da parte. */
export function esitoApplica(p) {
  const quando = testo(p?.applicata?.quando);
  if (!quando || (testo(p?.finito) && quando < testo(p.finito))) return null;
  const voci = lista(p.voci);
  const diQuesto = voci.filter((v) => v.esito && testo(v.esito.quando) === quando);
  const collegati = diQuesto.filter((v) => v.esito.ok === true);
  const no = diQuesto.filter((v) => v.esito.ok !== true);
  const saltati = voci.filter((v) => v.si === true && !v.gia && !diQuesto.includes(v));
  return { collegati, no, saltati, md: collegati.some((v) => v.tipo === 'md') };
}

/** Dopo il clic, a lavoro finito: tre numeri chiari e, per quello che non è riuscito, il perché in una riga. */
function contiFine(e) {
  const numero = (n, uno, molti, k) => `<p class="conto-fine" data-k="${k}"><strong class="num">${n}</strong><span>${n === 1 ? uno : molti}</span></p>`;
  return `<div class="conti-fine" data-k="conti-fine">${numero(e.collegati.length, 'collegato', 'collegati', 'n-collegati')}` +
    `${numero(e.saltati.length, 'saltato', 'saltati', 'n-saltati')}${numero(e.no.length, 'non riuscito', 'non riusciti', 'n-no')}</div>` +
    (e.no.length ? `<ul class="perche-no" data-k="perche-no">${e.no.map((v) => `<li><strong>${esc(nomeVoce(v))}</strong>: ${esc(testo(v.esito?.messaggio))}</li>`).join('')}</ul>` : '') +
    (e.md ? '<p class="discreto" data-k="fine-tieni">Le regole e i ricordi aspettano il tuo «Tieni» in «Collega», «Il tuo SBK, il tuo Jarvis, i tuoi md».</p>' : '');
}

/**
 * La lista delle scelte dell'ultima ricerca, con il pulsante in fondo. `benvenuto`: nel passo del benvenuto, con «Non
 * adesso» accanto (va avanti senza collegare niente).
 */
function bloccoProposta(dati, adesso, u, { benvenuto = false } = {}) {
  const p = propostaDi(dati);
  if (!p) return '';
  const voci = lista(p.voci);
  const quando = testo(p.finito) ? ` · ${tempoFa(p.finito, adesso)}` : '';
  const fermo = u?.inCorso?.configura === true || inCorsoOra(dati);
  const daScegliere = vociDaScegliere(p);
  const incomplete = voci.filter((v) => v.tipo === 'fonte' && !v.gia && v.aMano !== true && lista(v.manca).length);
  // Slack con la chiave: solo in elenco, senza interruttore (la chiave di un .env può essere di un altro)
  const aMano = voci.filter((v) => v.tipo === 'fonte' && !v.gia && v.aMano === true);
  const fatte = voci.filter((v) => !v.si && v.esito && !daScegliere.includes(v));
  const n = daScegliere.filter((v) => sceltaDi(v, u)).length;
  let html = '';
  if (!daScegliere.length && !incomplete.length && !aMano.length) {
    html += `<p class="nota-riga" data-k="niente">${voci.length ? 'Non c\'è niente di nuovo da collegare' : 'Non ho trovato niente da portare dentro'}${esc(quando)}. Le fonti le colleghi una per una da «Collega».</p>`;
  } else {
    html += `<p class="discreto" data-k="trovato">Ho trovato${esc(quando)}: ${esc(fraseTrovato(p))}.</p>`;
  }
  if (daScegliere.length) html += `<ul class="scelte" data-k="da-fare">${daScegliere.map((v) => rigaScelta(v, u, fermo)).join('')}</ul>`;
  if (fatte.length) html += `<ul class="scelte scelte-fatte" data-k="fatte">${fatte.map((v) => `<li class="scelta-riga" data-k="fatta-${esc(v.id)}"><div class="scelta-testo"><strong class="scelta-nome">${esc(nomeVoce(v))}</strong></div>${esitoVoce(v)}</li>`).join('')}</ul>`;
  if (incomplete.length || aMano.length) {
    html += `<h4 class="scelte-titolo">Da collegare tu, da «Collega»</h4><ul class="scelte scelte-a-te" data-k="a-mano">${[
      ...incomplete.map((v) => rigaATe(v, `Ho trovato la chiave in ${testo(v.dove)}, ma non ${elencoParole(lista(v.manca).map((m) => `«${testo(m)}»`))}: aggiungilo in quel file e rifallo, oppure collegala da «Collega».`)),
      ...aMano.map((v) => rigaATe(v, `Ho trovato una chiave di ${testo(v.nome)} in ${testo(v.dove)}: se è tua collegala tu da «Collega», dove vedi di chi è.`)),
    ].join('')}</ul>`;
  }
  html += altroVisto(p);
  if (daScegliere.length || benvenuto) {
    html += '<div class="scelte-piede" data-k="azioni-proposta">' +
      (daScegliere.length ? bottone({ azione: 'configura-applica', etichetta: `Collega quello che ho scelto (${n})`, icona: 'spunta', classe: 'bottone-pieno bottone-grande', fermo: fermo || !n }) : '') +
      (benvenuto ? `<button type="button" class="bottone bottone-quieto" data-k="non-adesso" data-azione="benvenuto-avanti">${daScegliere.length ? 'Non adesso' : 'Avanti'}</button>` : '') + '</div>';
  }
  return `<div class="configura-proposta" data-k="proposta">${html}</div>`;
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

/** Nel benvenuto, al posto della spunta: con il cervello acceso i connettori del suo Claude li ha già aperti lui. */
const FRASE_CONNETTORI_BENVENUTO = 'Guardo anche i connettori del tuo Claude: chiedo l\'elenco a Claude, e quelli che sono programmi sul tuo computer partono per un momento, come quando si è acceso il cervello.';

/**
 * A che punto è il passo «Mi configuro da solo» del benvenuto: 'lavoro' (la ricerca o i collegamenti girano),
 * 'scelte' (la lista da scegliere), 'fatto' (dopo il clic: i tre numeri), 'parto' (non c'è ancora niente: la pagina
 * lancia la ricerca da sola), 'errore' (la ricerca si è fermata).
 */
export function faseConfigura(dati, u) {
  const a = avanzamentoDi(dati);
  if (a?.stato === 'in-corso' || u?.inCorso?.configura === true) return 'lavoro';
  const p = propostaDi(dati);
  // una ricerca partita da questo benvenuto e non ancora vista finire: si aspetta lei, non la proposta di prima. Se
  // quel giro è finito senza una proposta nuova (non riuscito, fermato, interrotto) si dice, con «Avanti» e «Riprova»
  const partita = testo(u?.benvenuto?.partita);
  if (partita && (!p || !testo(p.cercato) || testo(p.cercato) < partita)) return a && testo(a.iniziato) >= partita ? 'errore' : 'parto';
  // senza proposta: un giro (anche di un altro, trovato in corso entrando) che è finito senza lasciarne una
  if (!p) return a ? 'errore' : 'parto';
  return esitoApplica(p) ? 'fatto' : 'scelte';
}

/**
 * Il passo del benvenuto, appena Claude è collegato e il cervello acceso: la ricerca parte da sola (app.js), qui la
 * barra; poi UNA schermata con quello che ha trovato e le scelte; dopo il clic la barra e i tre numeri, e «Avanti».
 */
export function passoConfigura(dati, u, adesso = new Date()) {
  const fase = faseConfigura(dati, u);
  const titolo = '<h2 id="benvenuto-titolo" tabindex="-1">Mi configuro da solo</h2>';
  const avanti = (etichetta = 'Avanti') => '<div class="benvenuto-azioni"><span></span><span class="benvenuto-destra">' +
    `<button type="button" class="bottone bottone-pieno" data-k="avanti" data-azione="benvenuto-avanti">${esc(etichetta)}</button></span></div>`;
  const sbaglio = errore(u ?? { errori: {} }, 'configura');
  if (fase === 'lavoro' || fase === 'parto') {
    const a = avanzamentoDi(dati);
    // i collegamenti dopo il clic non hanno il passo delle chiavi, la ricerca sì; appena premuto «Collega quello che ho
    // scelto», prima che il giro nuovo cominci, l'avanzamento è ancora quello della ricerca: vale il clic (`collego`)
    const collego = a?.stato === 'in-corso' ? !lista(a.passi).some((x) => x?.id === 'chiavi') : u?.benvenuto?.collego === true;
    return titolo +
      (collego
        ? '<p class="benvenuto-sotto" data-k="collego">Collego quello che hai scelto.</p>'
        : `<p class="benvenuto-sotto" data-k="cosa-guardo">${esc(COSA_GUARDO_BENVENUTO)}</p><p class="discreto" data-k="cosa-no">${esc(COSA_NO)}</p>` +
          (dati?.mac ? `<p class="nota-riga" data-k="permesso-mac">${esc(PERMESSO_MAC)}</p>` : '') +
          (u?.benvenuto?.connettori === true ? `<p class="discreto" data-k="frase-connettori-benvenuto">${esc(FRASE_CONNETTORI_BENVENUTO)}</p>` : '')) +
      (a?.stato === 'in-corso' ? bloccoAvanzamento(dati, adesso, u) : '<p class="discreto" data-k="parto">Comincio…</p>') + sbaglio +
      // se non è partita (per esempio gira già un altro sync): si riprova o si va avanti
      (u?.errori?.configura && a?.stato !== 'in-corso'
        ? '<div class="benvenuto-azioni"><span></span><span class="benvenuto-destra">' +
          '<button type="button" class="bottone bottone-quieto" data-k="avanti" data-azione="benvenuto-avanti">Avanti</button>' +
          '<button type="button" class="bottone bottone-pieno" data-k="riprova" data-azione="configura-cerca">Riprova</button></span></div>'
        : '');
  }
  if (fase === 'errore') {
    return titolo + '<p class="benvenuto-sotto">La ricerca si è fermata.</p>' + bloccoAvanzamento(dati, adesso, u) + sbaglio +
      '<div class="benvenuto-azioni"><span></span><span class="benvenuto-destra">' +
      '<button type="button" class="bottone bottone-quieto" data-k="avanti" data-azione="benvenuto-avanti">Avanti</button>' +
      `<button type="button" class="bottone bottone-pieno" data-k="riprova" data-azione="configura-cerca">Riprova</button></span></div>`;
  }
  if (fase === 'fatto') {
    return titolo + '<p class="benvenuto-sotto">Fatto. Ecco com\'è andata.</p>' + contiFine(esitoApplica(propostaDi(dati))) + sbaglio + avanti();
  }
  return titolo + '<p class="benvenuto-sotto">Ecco cosa ho trovato. Scegli tu cosa collegare: il sì è l\'interruttore a destra.</p>' +
    bloccoProposta(dati, adesso, u, { benvenuto: true }) + sbaglio;
}

/**
 * I clic di «Configurati da solo»: la spunta dei connettori (in Personalizza), «cerca», gli interruttori delle voci,
 * «Collega quello che ho scelto» (`applica` con gli id scelti), «Ferma». La rete gliela dà app.js (`api`, `esegui`).
 * `cerca` dal benvenuto: `connettori` lo decide app.js (sì quando il cervello è acceso, vedi FRASE_CONNETTORI_BENVENUTO).
 */
export function azioneConfigura(azione, bersaglio, { stato, api, esegui, disegna, connettori = null }) {
  const cosa = azione.slice('configura-'.length);
  if (!stato.ui.configura) stato.ui.configura = { scelte: {}, connettori: false };
  const ui = stato.ui.configura;
  if (!ui.scelte) ui.scelte = {};
  const tieniEsito = (r) => {
    if (r && typeof r.messaggio === 'string') stato.ui.esiti.configura = r.messaggio;
  };
  if (cosa === 'ferma') {
    esegui('configura', async () => tieniEsito(await api('/api/configura', { azione: 'ferma' })));
    return;
  }
  if (cosa === 'cerca') {
    delete stato.ui.esiti.configura;
    ui.scelte = {};
    // in Personalizza i connettori solo con la spunta (spenta di serie); dal benvenuto lo dice app.js
    const corpo = { azione: 'cerca', connettori: typeof connettori === 'boolean' ? connettori : ui.connettori === true };
    if (stato.ui.benvenuto) {
      stato.ui.benvenuto.partita = new Date(Date.now() + (stato.scarto ?? 0) - 1000).toISOString();
      stato.ui.benvenuto.connettori = corpo.connettori;
      delete stato.ui.benvenuto.collego;
    }
    esegui('configura', async () => tieniEsito(await api('/api/configura', corpo)));
    return;
  }
  if (cosa === 'connettori') {
    ui.connettori = ui.connettori !== true;
    if (typeof disegna === 'function') disegna();
    return;
  }
  if (cosa === 'scegli') {
    const id = bersaglio?.dataset?.id || '';
    const v = lista(propostaDi(stato.dati)?.voci).find((x) => x.id === id);
    if (v) ui.scelte[id] = !sceltaDi(v, { configura: ui });
    if (typeof disegna === 'function') disegna();
    return;
  }
  if (cosa === 'applica' || cosa === 'tutte') {
    const voci = vociDaScegliere(propostaDi(stato.dati));
    const corpo = cosa === 'tutte' ? { azione: 'applica', tutte: true } : { azione: 'applica', ids: voci.filter((v) => sceltaDi(v, { configura: ui })).map((v) => v.id) };
    if (corpo.ids && !corpo.ids.length) return;
    delete stato.ui.esiti.configura;
    // nel benvenuto, fino a quando il giro dei collegamenti non comincia, la pagina dice già «Collego…»
    if (stato.ui.benvenuto) stato.ui.benvenuto.collego = true;
    // nel benvenuto la frase non serve: la barra e poi i tre numeri dicono tutto
    esegui('configura', async () => {
      const r = await api('/api/configura', corpo);
      if (!stato.ui.benvenuto) tieniEsito(r);
    });
  }
}
