// «Come scrivo»: la pagina dove la persona scrive come l'assistente deve rispondere alle persone e trattarle (tono,
// lunghezza, saluti, cosa non fare), per tutti e per singole persone; l'interruttore «Impara dal mio modo di scrivere»
// con le proposte del cervello da approvare, correggere o rifiutare; dove sta il file e come si cancella. E il passo
// breve del benvenuto.
//
// Funzioni pure come quelle di viste.js, da cui prendono gli attrezzi: dallo stato (`dati.stile`, da GET /api/tutto)
// danno HTML già protetto. I testi che la persona sta scrivendo e non ha ancora salvato stanno in `ui.scrivo.testi`
// (li tiene app.js): così un ridisegno della pagina non li perde.

import { bottone, dataBreve, errore, esc, giornoDi, piega, plurale, sezione, tempoFa, testata, uiPiena } from './viste.js';

/** Le idee di cosa scrivere, con un esempio ciascuna. */
export const IDEE_SCRIVO = [
  { titolo: 'Tono', esempio: 'do del tu ai colleghi e del lei ai clienti; diretto e cordiale, mai formale.' },
  { titolo: 'Lunghezza', esempio: 'corto, tre o quattro righe; prima la risposta, poi il resto.' },
  { titolo: 'Saluti', esempio: 'comincio con «Ciao» e il nome, chiudo con «A presto» e il mio nome.' },
  { titolo: 'Cosa non fare', esempio: 'niente emoji con i clienti, niente «Gentilissimo», mai promettere date che non ho deciso io.' },
];

const SEGNAPOSTO_GENERALI = 'Per esempio: do del tu ai colleghi e del lei ai clienti. Corto, tre o quattro righe. Comincio con «Ciao» e il nome. Niente emoji con i clienti.';
const SEGNAPOSTO_PERSONA = 'Per esempio: con lei del lei, niente battute, firma con nome e cognome.';

const testo = (v) => (typeof v === 'string' ? v : '');
const lista = (v) => (Array.isArray(v) ? v : []);
const ID = /^[pqr]_[a-z0-9]{8}$/;

/**
 * «Come scrivo» come arriva dal server, in una forma sola. `letto` è falso se il server non lo manda (un server di
 * prima) o se adesso non si legge.
 */
export function scrivoDi(dati) {
  const s = dati?.stile && typeof dati.stile === 'object' ? dati.stile : null;
  const buone = (v) => lista(v).filter((x) => x && ID.test(testo(x.id)) && testo(x.testo));
  return {
    letto: Boolean(s),
    generali: testo(s?.generali),
    persone: lista(s?.persone).filter((p) => p && ID.test(testo(p.id)) && testo(p.chi)),
    imparate: buone(s?.imparate),
    proposte: buone(s?.proposte),
    acceso: s?.impara?.acceso === true,
    dal: testo(s?.impara?.dal),
    ultima: testo(s?.campioni?.ultima),
    file: testo(s?.file),
    esiste: s?.esiste === true,
    grezzo: s,
  };
}

/** Quante proposte del cervello aspettano la persona (per il numero accanto a «Come scrivo» nella barra). */
export function proposteDaGuardare(dati) {
  return scrivoDi(dati).proposte.length;
}

/** Il testo di una casella: quello che la persona sta scrivendo, se c'è, altrimenti quello salvato. */
function scritto(u, chiave, salvato) {
  const t = u.scrivo?.testi?.[chiave];
  return typeof t === 'string' ? t : salvato;
}

/** Una casella di testo su più righe. La riga vuota dopo il tag protegge un testo che comincia andando a capo. */
function areaTesto({ id, chiave, valore, righe = 5, massimo, segnaposto = '' }) {
  return `<textarea class="casella casella-testo" id="${esc(id)}" rows="${righe}" maxlength="${massimo}" data-scrivo-campo="${esc(chiave)}" ` +
    `spellcheck="true"${segnaposto ? ` placeholder="${esc(segnaposto)}"` : ''}>\n${esc(valore)}</textarea>`;
}

function esito(u, chiave) {
  const frase = u.esiti?.[chiave];
  return frase ? `<p class="fonte-esito" role="status" data-k="esito">${esc(frase)}</p>` : '';
}

/** La casella delle regole per tutti: nella pagina e nel benvenuto (con id diversi). */
function campoGenerali(s, u, dove) {
  const id = `${dove}-scrivo-generali`;
  return `<div class="campo campo-largo" data-k="campo-generali"><label class="campo-etichetta" for="${id}">Come devo scrivere, a tutti</label>` +
    areaTesto({ id, chiave: 'generali', valore: scritto(u, 'generali', s.generali), righe: dove === 'benv' ? 5 : 7, massimo: 4000, segnaposto: SEGNAPOSTO_GENERALI }) +
    '<p class="campo-aiuto">Scrivilo come lo spiegheresti a un collega nuovo che risponde al posto tuo.</p></div>';
}

function ideeScrivo() {
  return '<ul class="scrivo-idee" data-k="idee">' +
    IDEE_SCRIVO.map((i) => `<li><strong>${esc(i.titolo)}</strong>: ${esc(i.esempio)}</li>`).join('') + '</ul>';
}

function sezioneGenerali(s, u) {
  const chiave = 'scrivo:generali';
  const inCorso = Boolean(u.inCorso[chiave]);
  return '<div data-scrivo="generali" data-k="generali">' +
    '<p class="discreto">Con parole tue. Qualche idea di cosa scrivere:</p>' + ideeScrivo() + campoGenerali(s, u, 'pagina') +
    `<div class="azioni">${bottone({ azione: 'scrivo-generali', etichetta: inCorso ? 'Salvo…' : 'Salva', icona: 'salva', classe: 'bottone-pieno', fermo: inCorso })}</div>` +
    esito(u, chiave) + errore(u, chiave) + '</div>';
}

/** Una persona con le sue regole: chi è, come scriverle, «Salva» e «Togli». */
function vocePersona(p, u) {
  const chiave = `scrivo:persona:${p.id}`;
  const inCorso = Boolean(u.inCorso[chiave]);
  const idChi = `pagina-scrivo-chi-${p.id}`;
  const idTesto = `pagina-scrivo-testo-${p.id}`;
  return `<li class="scrivo-voce" data-k="persona-${esc(p.id)}" data-scrivo="${esc(p.id)}" id="scrivo-${esc(p.id)}">` +
    `<div class="campo"><label class="campo-etichetta" for="${esc(idChi)}">Persona</label>` +
    `<input class="casella" id="${esc(idChi)}" type="text" maxlength="160" autocomplete="off" spellcheck="false" data-scrivo-campo="${esc(`persona:${p.id}:chi`)}" ` +
    `value="${esc(scritto(u, `persona:${p.id}:chi`, p.chi))}"></div>` +
    `<div class="campo campo-largo"><label class="campo-etichetta" for="${esc(idTesto)}">Come scriverle</label>` +
    areaTesto({ id: idTesto, chiave: `persona:${p.id}:testo`, valore: scritto(u, `persona:${p.id}:testo`, testo(p.testo)), righe: 3, massimo: 2000 }) + '</div>' +
    '<div class="azioni">' +
    bottone({ azione: 'scrivo-persona-salva', id: p.id, etichetta: inCorso ? 'Salvo…' : 'Salva', icona: 'salva', fermo: inCorso }) +
    bottone({ azione: 'scrivo-persona-togli', id: p.id, etichetta: 'Togli', icona: 'chiudi', classe: 'bottone-quieto', fermo: inCorso }) +
    '</div>' + esito(u, chiave) + errore(u, chiave) + '</li>';
}

function sezionePersone(s, u) {
  const chiave = 'scrivo:nuova';
  const inCorso = Boolean(u.inCorso[chiave]);
  return '<p class="discreto">Se con qualcuno scrivi in modo diverso (un cliente, il tuo capo, un amico), scrivilo qui: per quella persona vince su quello per tutti.</p>' +
    (s.persone.length ? `<ul class="scrivo-voci" data-k="voci">${s.persone.map((p) => vocePersona(p, u)).join('')}</ul>` : '') +
    '<div class="scrivo-nuova" data-scrivo="nuova" data-k="nuova">' +
    `<p class="mini-titolo">${s.persone.length ? 'Aggiungi un\'altra persona' : 'Aggiungi una persona'}</p>` +
    '<div class="campo"><label class="campo-etichetta" for="pagina-scrivo-nuova-chi">Persona</label>' +
    '<input class="casella" id="pagina-scrivo-nuova-chi" type="text" maxlength="160" autocomplete="off" spellcheck="false" data-scrivo-campo="nuova:chi" ' +
    `placeholder="${esc('Nome e cognome, oppure l\'email')}" value="${esc(scritto(u, 'nuova:chi', ''))}"></div>` +
    '<div class="campo campo-largo"><label class="campo-etichetta" for="pagina-scrivo-nuova-testo">Come scriverle</label>' +
    areaTesto({ id: 'pagina-scrivo-nuova-testo', chiave: 'nuova:testo', valore: scritto(u, 'nuova:testo', ''), righe: 3, massimo: 2000, segnaposto: SEGNAPOSTO_PERSONA }) + '</div>' +
    `<div class="azioni">${bottone({ azione: 'scrivo-persona-aggiungi', etichetta: inCorso ? 'Aggiungo…' : 'Aggiungi', icona: 'piu', fermo: inCorso })}</div>` +
    esito(u, chiave) + errore(u, chiave) + '</div>';
}

/** Per chi vale una regola imparata o proposta, e da dove viene. */
function rigaDa(voce, extra = '') {
  const pezzi = [testo(voce.persona) ? `Per ${testo(voce.persona)}` : 'Per tutti', `da dove viene: ${testo(voce.da)}`];
  if (extra) pezzi.push(extra);
  return `<p class="scrivo-da">${esc(pezzi.join(' · '))}</p>`;
}

/** Una proposta del cervello: la regola, per chi, da dove viene; Approva, Correggi (si cambia e si approva), Rifiuta. */
function voceProposta(q, u) {
  const chiave = `scrivo:proposta:${q.id}`;
  const inCorso = Boolean(u.inCorso[chiave]);
  const correggo = u.scrivo?.correggi === q.id;
  const idCasella = `pagina-scrivo-correggi-${q.id}`;
  const corpo = correggo
    ? `<div class="campo campo-largo"><label class="campo-etichetta" for="${esc(idCasella)}">La regola, come la vuoi tu</label>` +
      areaTesto({ id: idCasella, chiave: `correggi:${q.id}`, valore: scritto(u, `correggi:${q.id}`, q.testo), righe: 2, massimo: 300 }) + '</div>' +
      rigaDa(q) +
      '<div class="azioni">' +
      bottone({ azione: 'scrivo-approva-corretta', id: q.id, etichetta: 'Approva così', icona: 'spunta', classe: 'bottone-pieno', fermo: inCorso }) +
      bottone({ azione: 'scrivo-correggi-annulla', id: q.id, etichetta: 'Annulla', classe: 'bottone-quieto', fermo: inCorso }) + '</div>'
    : `<p class="scrivo-regola">${esc(q.testo)}</p>` + rigaDa(q) +
      '<div class="azioni">' +
      bottone({ azione: 'scrivo-approva', id: q.id, etichetta: 'Approva', icona: 'spunta', classe: 'bottone-pieno', fermo: inCorso }) +
      bottone({ azione: 'scrivo-correggi', id: q.id, etichetta: 'Correggi', icona: 'personalizza', fermo: inCorso }) +
      bottone({ azione: 'scrivo-rifiuta', id: q.id, etichetta: 'Rifiuta', icona: 'chiudi', classe: 'bottone-quieto', fermo: inCorso }) + '</div>';
  return `<li class="scrivo-voce scrivo-proposta" data-k="proposta-${esc(q.id)}" data-scrivo="${esc(q.id)}" id="scrivo-${esc(q.id)}">${corpo}` +
    errore(u, chiave) + '</li>';
}

/** Una regola imparata e approvata: la regola, per chi, da dove viene, quando l'hai approvata; «Togli». */
function voceImparata(r, u) {
  const chiave = `scrivo:imparata:${r.id}`;
  const quando = testo(r.approvata) ? `approvata da te il ${dataBreve(giornoDi(r.approvata))}${r.corretta === true ? ', dopo averla corretta' : ''}` : 'approvata da te';
  return `<li class="scrivo-voce" data-k="imparata-${esc(r.id)}" id="scrivo-${esc(r.id)}"><p class="scrivo-regola">${esc(r.testo)}</p>` + rigaDa(r, quando) +
    `<div class="azioni">${bottone({ azione: 'scrivo-imparata-togli', id: r.id, etichetta: 'Togli', icona: 'chiudi', classe: 'bottone-quieto', fermo: Boolean(u.inCorso[chiave]) })}</div>` +
    errore(u, chiave) + '</li>';
}

/** La frase che spiega cosa fa l'interruttore: spento di base, cosa legge, cosa salva, cosa non legge mai. */
export const SPIEGAZIONE_IMPARA = [
  'È spento di base. Se lo accendi, una volta al giorno il cervello legge al momento il testo dei soli messaggi che hai inviato tu: gli ultimi 40, su Slack e nella posta inviata, accorciati. Non li salva da nessuna parte.',
  'Ne ricava le tue abitudini e le frasi che usi spesso e te le propone qui sotto: approvi, correggi o rifiuti. Si salva solo la regola che approvi, con scritto da dove viene. Senza il tuo sì non cambia niente.',
  'I messaggi degli altri non li legge mai. Il testo lo legge il cervello, cioè Claude Code con il tuo account: come tutto quello che legge, passa da Claude e resta nella cronologia della sua sessione su questo computer.',
];

function sezioneImpara(s, u, adesso) {
  const chiave = 'scrivo:impara';
  const inCorso = Boolean(u.inCorso[chiave]);
  const interruttore = `<button type="button" class="interruttore" role="switch" aria-checked="${s.acceso ? 'true' : 'false'}" data-k="interruttore" ` +
    `data-azione="scrivo-impara"${inCorso ? ' disabled' : ''}><span class="interruttore-segno" aria-hidden="true"></span>` +
    `<span class="interruttore-nome">Impara dal mio modo di scrivere</span><span class="interruttore-stato">${s.acceso ? 'acceso' : 'spento'}</span></button>`;
  const stato = s.acceso
    ? `<p class="discreto" data-k="stato-impara">Acceso${s.dal ? ` dal ${esc(dataBreve(giornoDi(s.dal)))}` : ''}. ${s.ultima ? `Ultima lettura: ${esc(tempoFa(s.ultima, adesso))}.` : 'Non ho ancora letto niente: serve il cervello acceso, e Slack o la posta collegati da «Collega».'}</p>`
    : '';
  const proposte = s.proposte.length
    ? `<p class="mini-titolo" data-k="titolo-proposte">Da guardare <span class="conta num">${s.proposte.length}</span></p>` +
      `<ul class="scrivo-voci scrivo-proposte" data-k="proposte">${s.proposte.map((q) => voceProposta(q, u)).join('')}</ul>`
    : (s.acceso ? '<p class="discreto" data-k="nessuna">Nessuna proposta da guardare adesso.</p>' : '');
  const imparate = s.imparate.length
    ? '<p class="mini-titolo" data-k="titolo-imparate">Imparate e approvate da te</p>' +
      `<ul class="scrivo-voci scrivo-imparate" data-k="imparate">${s.imparate.map((r) => voceImparata(r, u)).join('')}</ul>`
    : '';
  return `<div class="scrivo-impara" data-k="impara">${interruttore}` +
    `<div class="scrivo-spiegazione" data-k="spiegazione">${SPIEGAZIONE_IMPARA.map((f) => `<p>${esc(f)}</p>`).join('')}</div>` +
    stato + esito(u, chiave) + errore(u, chiave) + '</div>' + proposte + imparate;
}

function sezioneFile(s, u) {
  const chiave = 'scrivo:cancella';
  const inCorso = Boolean(u.inCorso[chiave]);
  const { file, esiste, ...dentro } = s.grezzo ?? {};
  const dove = s.file
    ? `<p class="discreto" data-k="dove">Tutto quello che c'è in questa pagina sta in un file solo, su questo computer: <span class="scrivo-file">${esc(s.file)}</span>. Non va da nessun'altra parte.</p>`
    : '<p class="discreto" data-k="dove">Tutto quello che c\'è in questa pagina sta in un file solo, su questo computer, nella cartella dei dati.</p>';
  const contenuto = s.esiste
    ? piega('Com\'è il file adesso', `<pre class="manifest scrivo-contenuto" data-k="contenuto">${esc(JSON.stringify(dentro, null, 2))}</pre>`, 'file-scrivo')
    : '<p class="discreto" data-k="contenuto">Il file non c\'è ancora: nasce la prima volta che salvi qualcosa.</p>';
  const cancella = !s.esiste ? '' : u.scrivo?.cancella
    ? '<div class="scrivo-conferma" role="group" aria-label="Cancellare tutto?" data-k="conferma">' +
      '<p>Tolgo le regole per tutti e per le singole persone, le proposte e quello che ho imparato; l\'interruttore torna spento. Non si torna indietro.</p>' +
      '<div class="azioni">' +
      bottone({ azione: 'scrivo-cancella-si', etichetta: inCorso ? 'Cancello…' : 'Sì, cancella tutto', icona: 'chiudi', classe: 'bottone-pericolo', fermo: inCorso }) +
      bottone({ azione: 'scrivo-cancella-no', etichetta: 'No, lascia tutto', classe: 'bottone-quieto', fermo: inCorso }) + '</div></div>'
    : `<div class="azioni">${bottone({ azione: 'scrivo-cancella', etichetta: 'Cancella tutto', icona: 'chiudi', classe: 'bottone-quieto' })}</div>`;
  return dove + contenuto + cancella + esito(u, chiave) + errore(u, chiave);
}

/** La pagina «Come scrivo». */
export function vistaScrivo(dati, adesso, ui = null) {
  const u = uiPiena(ui);
  const s = scrivoDi(dati);
  const testa = testata('Come scrivo', 'Come rispondo alle persone e come le tratto quando ti preparo una risposta o una bozza: tono, lunghezza, saluti, cosa non fare. ' +
    'Lo uso ogni volta che scrivo per te, e resta su questo computer.');
  if (!s.letto) {
    return testa + '<div class="vuoto" data-k="non-letto"><p class="vuoto-titolo">Adesso non riesco a leggere le tue regole.</p>' +
      '<p class="vuoto-sotto">Riprova fra un momento: se succede ancora, chiudi e riapri l\'assistente.</p></div>';
  }
  return testa +
    sezione('Per tutti', sezioneGenerali(s, u), 'scrivo-generali') +
    sezione('Per singole persone', sezionePersone(s, u), 'scrivo-persone', { conta: s.persone.length || null }) +
    sezione('Imparo dal tuo modo di scrivere', sezioneImpara(s, u, adesso), 'scrivo-impara', { id: 'scrivo-impara' }) +
    sezione('Dove stanno', sezioneFile(s, u), 'scrivo-file');
}

/** Il passo breve del benvenuto (dopo la home): le regole per tutti, in una casella. Si salta. */
export function passoScrivo(dati, ui = null) {
  const u = uiPiena(ui);
  const s = scrivoDi(dati);
  return '<h2 id="benvenuto-titolo" tabindex="-1">Come vuoi che scriva per te?</h2>' +
    '<p class="benvenuto-sotto">Quando ti preparo una risposta o una bozza, la scrivo come piace a te. In poche righe: tono, lunghezza, saluti, cosa non fare. ' +
    'Puoi saltare e farlo dopo da «Come scrivo», dove dai anche regole diverse per singole persone.</p>' +
    campoGenerali(s, u, 'benv') + errore(u, 'scrivo:generali');
}

/** Cosa dice il numero accanto a «Come scrivo» nella barra. */
export function cosaContaScrivo(n) {
  return `${n} ${plurale(n, 'proposta da guardare', 'proposte da guardare')}`;
}
