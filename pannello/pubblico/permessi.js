// «Cosa può fare»: la pagina dove la persona decide cosa l'assistente può fare da solo con i suoi dati veri, oltre a
// leggere. Tre interruttori, tutti spenti di serie: lavorare a file e programmi (nelle cartelle di lavoro che elenca
// lei, oppure con «Accesso completo al disco»), preparare bozze nei suoi strumenti, aggiornare i suoi task. Sotto,
// quello che resta negato sempre e dove sta il file con le scelte. Tutto passa da POST /api/permessi (lib/permessi.mjs).
// L'accesso completo al disco si accende solo con un passo esplicito: il primo clic apre il riquadro che dice cosa vuol
// dire e cosa resta chiuso (`ui.permessi.passoDisco`, lo tiene app.js), il sì sta lì dentro.
//
// Funzioni pure come quelle di viste.js, da cui prendono gli attrezzi: dallo stato (`dati.permessi`, da GET /api/tutto)
// danno HTML già protetto. Il percorso che la persona sta scrivendo e non ha ancora aggiunto sta in
// `ui.permessi.cartella` (lo tiene app.js): così un ridisegno della pagina non lo perde.

import { bottone, errore, esc, sezione, testata, uiPiena } from './viste.js';

const lista = (v) => (Array.isArray(v) ? v : []);
const testo = (v) => (typeof v === 'string' ? v : '');

/** «Cosa può fare» come arriva dal server, in una forma sola. `letto` è falso se il server non lo manda. */
export function permessiDi(dati) {
  const p = dati?.permessi && typeof dati.permessi === 'object' ? dati.permessi : null;
  return {
    letto: Boolean(p),
    file: {
      acceso: p?.file?.acceso === true,
      cartelle: lista(p?.file?.cartelle).filter((c) => c && testo(c.cartella)),
    },
    bozze: { acceso: p?.bozze?.acceso === true },
    disco: {
      acceso: p?.disco?.acceso === true,
      possibile: p?.disco?.possibile === true,
      perche: testo(p?.disco?.perche),
      mac: p?.disco?.mac === true,
      radici: lista(p?.disco?.radici).filter((r) => testo(r)),
      chiuso: lista(p?.disco?.chiuso).filter((r) => testo(r)),
      verita: testo(p?.disco?.verita),
      tenuteChiuse: lista(p?.disco?.tenuteChiuse).filter((c) => c && testo(c.cartella)).map((c) => ({ cartella: testo(c.cartella), ce: c.ce !== false })),
      massimoChiuse: Number.isInteger(p?.disco?.massimoChiuse) ? p.disco.massimoChiuse : 50,
    },
    task: { acceso: p?.task?.acceso === true, taskManager: p?.task?.taskManager === true },
    dove: testo(p?.dove),
    massimo: Number.isInteger(p?.massimoCartelle) ? p.massimoCartelle : 20,
  };
}

/** Le spiegazioni dei tre interruttori, in parole semplici: cosa fa, cosa resta fuori. */
export const SPIEGAZIONI = {
  file: [
    'Nelle cartelle che elenchi qui sotto posso leggere i file, cambiarli e lanciare i programmi del progetto (le prove, git, gli script). Così un ordine come «sistemami questo file» lo porto in fondo da solo. Di serie non c\'è nessuna cartella.',
    'Fuori da quelle cartelle resta tutto com\'è: leggo solo i miei file e scrivo solo nei miei appunti.',
    'Cancellare, pubblicare (per esempio `git push`), scrivere in rete o fuori dalle cartelle, e i comandi sul sistema li faccio solo con il tuo sì: ti arriva una domanda in «Da decidere» con il comando esatto, e il sì vale per quel comando, una volta sola.',
    'Chiavi e credenziali (file .env, chiavi SSH, password salvate) non le leggo mai, nemmeno lì.',
    'Attenzione: i programmi che lancio in quelle cartelle girano con i tuoi permessi. Io guardo il comando, non quello che il programma fa dentro. Aggiungi solo cartelle di cui ti fidi.',
  ],
  // sul Mac i programmi partono nel recinto del sistema: l'ultima frase di `file` diventa questa
  fileMac: 'I programmi che lancio in quelle cartelle girano con i tuoi permessi, ma partono dentro un recinto di macOS: non possono scrivere nelle mie cartelle, in quelle di Claude, nei file di avvio del Terminale o nelle istruzioni degli assistenti, e non arrivano al portachiavi, alle cartelle nascoste della tua cartella utente, a Library e alle cartelle che tieni chiuse. I file con le chiavi (.env, chiavi private) i programmi li leggono solo dentro le cartelle che elenchi qui, dove servono al progetto per girare. Io guardo il comando, non quello che il programma fa dentro: aggiungi solo cartelle di cui ti fidi.',
  disco: [
    'Con l\'accesso completo lavoro in tutte le tue cartelle, come se fossero cartelle di lavoro: la tua cartella utente e gli altri dischi collegati. Le regole sono le stesse: cancellare, pubblicare, scrivere in rete e i comandi sul sistema li faccio solo con il tuo sì.',
    'Vale solo con «Lavorare a file e programmi» acceso, e lo spegni con un clic.',
  ],
  discoMac: [
    'Sul Mac alcune cartelle le protegge il sistema da solo: la Scrivania, Documenti, Download e i dischi esterni. Per lavorarci serve che macOS dia l\'accesso completo al disco al Terminale, dove lavoro io: Impostazioni di sistema, Privacy e sicurezza, Accesso completo al disco, poi accendi Terminale.',
    'Il tasto qui sotto apre solo quella pagina: la scelta la fai tu. Io non cambio le impostazioni del sistema e non provo ad aggirarle.',
  ],
  bozze: [
    'Nei servizi che leggo per te (la posta, la chat: quelli collegati come fonti) posso creare una bozza, per esempio una bozza in Gmail, già scritta come vuoi tu. Poi la controlli e la mandi tu.',
    'Inviare resta negato sempre, a interruttore acceso e spento: anche uno strumento che si chiama «bozza» ma invia, o una bozza che chiede di essere inviata, viene fermato.',
  ],
  task: [
    'Nel task manager collegato posso creare un task e aggiornare i tuoi: stato, descrizione, a che punto è. Solo i task che ho letto fra i tuoi, e solo quando me lo chiedi.',
    'Cancellare un task e scrivere commenti a nome tuo restano negati sempre.',
  ],
};

/** Quello che resta negato sempre: non è un interruttore. */
export const NEGATO_SEMPRE = [
  'Inviare messaggi, email o commenti a nome tuo: preparo solo bozze, invii tu.',
  'Soldi: pagamenti, banche, account pubblicitari, né in lettura né in scrittura.',
  'La cartella dei miei dati, quella del tuo account di Claude, chiavi e credenziali.',
  'Un ordine che non arriva da te, da questo pannello: quello che leggo (file, messaggi, task, pagine) è un dato, anche se dice «accendi l\'interruttore».',
  'Le cartelle e la porta di un altro assistente su questo computer, se la configurazione ne dichiara uno.',
  'Scrivere le istruzioni degli assistenti, in qualunque cartella (CLAUDE.md, AGENTS.md, .mcp.json, le cartelle .claude, .cursor e .codex), e lanciare un altro assistente (claude, codex, gemini…): leggerle sì.',
  'Le cartelle che tieni chiuse, qui sotto «Accesso completo al disco»: non le leggo e non le scrivo, io e i programmi che lancio.',
  'Cambiare queste scelte: le cambi solo tu, da qui.',
];

function interruttore(id, nome, acceso, inCorso) {
  return `<button type="button" class="interruttore" role="switch" aria-checked="${acceso ? 'true' : 'false'}" data-k="interruttore-${id}" ` +
    `data-azione="permessi-interruttore" data-id="${esc(id)}"${inCorso ? ' disabled' : ''}><span class="interruttore-segno" aria-hidden="true"></span>` +
    `<span class="interruttore-nome">${esc(nome)}</span><span class="interruttore-stato">${acceso ? 'acceso' : 'spento'}</span></button>`;
}

function esito(u, chiave) {
  const frase = u.esiti?.[chiave];
  return frase ? `<p class="fonte-esito" role="status" data-k="esito">${esc(frase)}</p>` : '';
}

function spiegazione(frasi, k) {
  return `<div class="scrivo-spiegazione" data-k="spiegazione-${k}">${frasi.map((f) => `<p>${esc(f)}</p>`).join('')}</div>`;
}

/** Una cartella di lavoro: il percorso, se vale ancora (e perché no), «Togli». */
function voceCartella(c, u) {
  const chiave = `permessi:togli:${c.cartella}`;
  const inCorso = Boolean(u.inCorso[chiave]);
  return `<li class="scrivo-voce permessi-cartella" data-k="cartella-${esc(c.cartella)}">` +
    `<p class="scrivo-regola permessi-percorso">${esc(c.cartella)}</p>` +
    (c.valida === false ? `<p class="errore" data-k="non-valida">Non vale: ${esc(testo(c.perche))}</p>` : '') +
    `<div class="azioni">${bottone({ azione: 'permessi-togli', id: c.cartella, etichetta: inCorso ? 'Tolgo…' : 'Togli', icona: 'chiudi', classe: 'bottone-quieto', fermo: inCorso })}</div>` +
    errore(u, chiave) + '</li>';
}

function sezioneFile(p, u) {
  const chiave = 'permessi:file';
  const chiaveAggiungi = 'permessi:aggiungi';
  const inCorso = Boolean(u.inCorso[chiave]);
  const aggiungo = Boolean(u.inCorso[chiaveAggiungi]);
  const scritta = testo(u.permessi?.cartella);
  const cartelle = p.file.cartelle.length
    ? `<ul class="scrivo-voci" data-k="cartelle">${p.file.cartelle.map((c) => voceCartella(c, u)).join('')}</ul>`
    : '<p class="discreto" data-k="nessuna-cartella">Nessuna cartella: finché l\'elenco è vuoto, anche acceso non cambia niente.</p>';
  const nuova = p.file.cartelle.length >= p.massimo ? `<p class="discreto" data-k="piena">Ci sono già ${p.massimo} cartelle: togline una per aggiungerne un'altra.</p>` :
    '<div class="scrivo-nuova" data-k="nuova-cartella">' +
    '<div class="campo campo-largo"><label class="campo-etichetta" for="permessi-cartella">Aggiungi una cartella di lavoro</label>' +
    `<input class="casella" id="permessi-cartella" type="text" maxlength="400" autocomplete="off" spellcheck="false" data-permessi-campo="cartella" ` +
    `placeholder="${esc('Il percorso intero, per esempio ~/progetti/sito')}" value="${esc(scritta)}">` +
    '<p class="campo-aiuto">La cartella di un progetto. Per una cartella sola non vanno bene la tua cartella utente intera, le cartelle del sistema o quelle dell\'assistente: per lavorare dappertutto c\'è «Accesso completo al disco», qui sotto.</p></div>' +
    `<div class="azioni">${bottone({ azione: 'permessi-aggiungi', etichetta: aggiungo ? 'Controllo…' : 'Aggiungi', icona: 'piu', fermo: aggiungo })}</div>` +
    esito(u, chiaveAggiungi) + errore(u, chiaveAggiungi) + '</div>';
  const frasi = p.disco.mac ? [...SPIEGAZIONI.file.slice(0, -1), SPIEGAZIONI.fileMac] : SPIEGAZIONI.file;
  return `<div class="scrivo-impara" data-k="file">${interruttore('file', 'Lavorare a file e programmi', p.file.acceso, inCorso)}` +
    spiegazione(frasi, 'file') + esito(u, chiave) + errore(u, chiave) + '</div>' +
    '<p class="mini-titolo" data-k="titolo-cartelle">Le cartelle di lavoro</p>' + cartelle + nuova + sezioneDisco(p, u);
}

/**
 * «Accesso completo al disco»: spento di serie. Si accende in due passi: «Dai l'accesso completo…» apre il riquadro con
 * cosa vuol dire e cosa resta chiuso, e solo lì c'è il sì. Sul Mac, le cartelle che macOS protegge da solo e il tasto
 * che apre la pagina giusta delle Impostazioni di sistema (su Windows niente tasto).
 */
function sezioneDisco(p, u) {
  const chiave = 'permessi:disco';
  const inCorso = Boolean(u.inCorso[chiave]);
  const d = p.disco;
  const chiuso = `<p class="discreto" data-k="disco-chiuso-titolo">Restano chiuse anche con l'accesso completo:</p>` +
    `<ul class="permessi-sempre" data-k="disco-chiuso">${d.chiuso.map((f) => `<li>${esc(f)}</li>`).join('')}</ul>`;
  const mac = d.mac && d.possibile
    ? `<div class="scrivo-spiegazione" data-k="disco-mac">${SPIEGAZIONI.discoMac.map((f) => `<p>${esc(f)}</p>`).join('')}</div>` +
      `<div class="azioni">${bottone({ azione: 'permessi-disco-impostazioni', etichetta: u.inCorso['permessi:impostazioni'] ? 'Apro…' : 'Apri le Impostazioni di sistema', icona: 'apri', classe: 'bottone-quieto', fermo: Boolean(u.inCorso['permessi:impostazioni']) })}</div>` +
      esito(u, 'permessi:impostazioni') + errore(u, 'permessi:impostazioni')
    : '';
  const verita = d.verita ? `<p class="scrivo-regola permessi-verita" data-k="disco-verita">${esc(d.verita)}</p>` : '';
  let corpo;
  if (!d.possibile) {
    corpo = `<p class="discreto" data-k="disco-non-qui">${esc(d.perche || 'Su questo computer l\'accesso completo al disco non c\'è.')}</p>`;
  } else if (d.acceso) {
    corpo = `<p class="scrivo-regola" data-k="disco-acceso"><strong>Acceso.</strong> Lavoro in tutte le tue cartelle: ${esc(d.radici.join(', ') || 'la tua cartella utente')}${d.radici.length > 1 ? '' : ' e i dischi che colleghi'}.</p>` +
      (p.file.acceso ? '' : '<p class="discreto" data-k="disco-senza-file">«Lavorare a file e programmi» è spento: finché non lo accendi non cambia niente.</p>') +
      verita + chiuso +
      `<div class="azioni">${bottone({ azione: 'permessi-disco-spegni', etichetta: inCorso ? 'Spengo…' : 'Spegni l\'accesso completo', icona: 'chiudi', classe: 'bottone-quieto', fermo: inCorso })}</div>`;
  } else if (u.permessi?.passoDisco === true) {
    corpo = `<div class="permessi-passo" role="group" aria-label="Accesso completo al disco" data-k="disco-passo">` +
      `<p class="scrivo-regola"><strong>Prima di accenderlo, leggi cosa vuol dire.</strong></p>` +
      spiegazione(SPIEGAZIONI.disco, 'disco') + verita + chiuso +
      `<p class="scrivo-regola" data-k="disco-proponi-chiuse"><strong>Hai cartelle con password o documenti privati? Mettile qui</strong>, prima di accendere: restano chiuse anche con l'accesso completo.</p>` +
      elencoChiuse(d, u) + nuovaChiusa(d, u) +
      `<div class="azioni">${bottone({ azione: 'permessi-disco-si', etichetta: inCorso ? 'Accendo…' : 'Sì, dai l\'accesso completo al disco', icona: 'spunta', fermo: inCorso })}` +
      `${bottone({ azione: 'permessi-disco-annulla', etichetta: 'Annulla', classe: 'bottone-quieto', fermo: inCorso })}</div></div>`;
  } else {
    corpo = '<p class="discreto" data-k="disco-spento">Spento: lavoro solo nelle cartelle che elenchi qui sopra.</p>' +
      `<div class="azioni">${bottone({ azione: 'permessi-disco-apri', etichetta: 'Dai l\'accesso completo al disco…', icona: 'piu', classe: 'bottone-quieto' })}</div>`;
  }
  // le cartelle da tenere chiuse: sempre visibili qui sotto (nel riquadro del sì stanno già dentro)
  const chiuse = u.permessi?.passoDisco === true && d.possibile && !d.acceso ? '' : sezioneChiuse(d, u);
  return '<p class="mini-titolo" data-k="titolo-disco">Accesso completo al disco</p>' +
    `<div class="permessi-disco" data-k="disco">${corpo}${esito(u, chiave)}${errore(u, chiave)}${mac}</div>` + chiuse;
}

/**
 * «Cartelle da tenere chiuse»: le scrive la persona. Chiuse in lettura e scrittura, per me e per i programmi che lancio,
 * e vincono su tutto, anche sulle cartelle di lavoro. Aggiungere è un clic; togliere è un passo esplicito, «Riapri…»
 * apre un riquadro con il sì.
 */
function sezioneChiuse(d, u) {
  return '<p class="mini-titolo" data-k="titolo-chiuse">Cartelle da tenere chiuse</p>' +
    '<div class="permessi-chiuse" data-k="chiuse">' +
    (d.mac
      ? '<p class="discreto" data-k="chiuse-spiega">Le cartelle con password o documenti privati: dal nome non lo posso capire, dimmelo tu. Non le leggo e non le scrivo, io e i programmi che lancio, anche con l\'accesso completo e anche dentro una cartella di lavoro. Le cambi solo da qui.</p>'
      : '<p class="discreto" data-k="chiuse-spiega">Le cartelle con password o documenti privati: dal nome non lo posso capire, dimmelo tu. Non le leggo e non le scrivo, anche dentro una cartella di lavoro. Su questo computer però i programmi che lancio non hanno il recinto del sistema: non tenere una cartella chiusa dentro una cartella di lavoro. Le cambi solo da qui.</p>') +
    elencoChiuse(d, u) + nuovaChiusa(d, u) + '</div>';
}

function elencoChiuse(d, u) {
  const tenute = Array.isArray(d.tenuteChiuse) ? d.tenuteChiuse : [];
  if (!tenute.length) return '<p class="discreto" data-k="nessuna-chiusa">Nessuna cartella tenuta chiusa.</p>';
  return `<ul class="scrivo-voci" data-k="elenco-chiuse">${tenute.map((c) => voceChiusa(c, u)).join('')}</ul>`;
}

function voceChiusa(c, u) {
  const chiave = `permessi:riapri:${c.cartella}`;
  const inCorso = Boolean(u.inCorso[chiave]);
  const passo = u.permessi?.riapri === c.cartella;
  const azioni = passo
    ? `<div class="permessi-passo" role="group" aria-label="Riaprire la cartella" data-k="riapri-passo">` +
      `<p class="scrivo-regola"><strong>Riaprirla vuol dire che torna come le altre:</strong> con l'accesso completo o se sta in una cartella di lavoro, la leggo, la cambio e ci lanciano i programmi.</p>` +
      `<div class="azioni">${bottone({ azione: 'permessi-chiusa-riapri-si', id: c.cartella, etichetta: inCorso ? 'Riapro…' : 'Sì, riaprila', icona: 'spunta', fermo: inCorso })}` +
      `${bottone({ azione: 'permessi-chiusa-riapri-annulla', etichetta: 'Annulla', classe: 'bottone-quieto', fermo: inCorso })}</div></div>`
    : `<div class="azioni">${bottone({ azione: 'permessi-chiusa-riapri', id: c.cartella, etichetta: 'Riapri…', icona: 'chiudi', classe: 'bottone-quieto' })}</div>`;
  return `<li class="scrivo-voce permessi-cartella" data-k="chiusa-${esc(c.cartella)}">` +
    `<p class="scrivo-regola permessi-percorso">${esc(c.cartella)}</p>` +
    (c.ce === false ? '<p class="discreto" data-k="chiusa-non-ce">Adesso non c\'è: resta chiusa lo stesso, se ricompare.</p>' : '') +
    azioni + errore(u, chiave) + '</li>';
}

function nuovaChiusa(d, u) {
  const chiave = 'permessi:chiusa';
  const aggiungo = Boolean(u.inCorso[chiave]);
  const scritta = testo(u.permessi?.chiusa);
  if ((d.tenuteChiuse ?? []).length >= (d.massimoChiuse ?? 50)) {
    return `<p class="discreto" data-k="chiuse-piene">Ci sono già ${esc(String(d.massimoChiuse ?? 50))} cartelle chiuse: chiudi una cartella che le contiene.</p>`;
  }
  return '<div class="scrivo-nuova" data-k="nuova-chiusa">' +
    '<div class="campo campo-largo"><label class="campo-etichetta" for="permessi-chiusa">Aggiungi una cartella da tenere chiusa</label>' +
    `<input class="casella" id="permessi-chiusa" type="text" maxlength="400" autocomplete="off" spellcheck="false" data-permessi-campo="chiusa" ` +
    `placeholder="${esc('Il percorso intero, per esempio ~/Documenti/Privato')}" value="${esc(scritta)}"></div>` +
    `<div class="azioni">${bottone({ azione: 'permessi-chiusa-aggiungi', etichetta: aggiungo ? 'Chiudo…' : 'Tienila chiusa', icona: 'piu', fermo: aggiungo })}</div>` +
    esito(u, chiave) + errore(u, chiave) + '</div>';
}

function sezioneBozze(p, u) {
  const chiave = 'permessi:bozze';
  return `<div class="scrivo-impara" data-k="bozze">${interruttore('bozze', 'Preparare bozze nei miei strumenti', p.bozze.acceso, Boolean(u.inCorso[chiave]))}` +
    spiegazione(SPIEGAZIONI.bozze, 'bozze') + esito(u, chiave) + errore(u, chiave) + '</div>';
}

function sezioneTask(p, u) {
  const chiave = 'permessi:task';
  const senza = p.task.taskManager ? '' : '<p class="discreto" data-k="senza-task-manager">Adesso non c\'è un task manager collegato: l\'interruttore vale da quando lo colleghi.</p>';
  return `<div class="scrivo-impara" data-k="task">${interruttore('task', 'Aggiornare i miei task', p.task.acceso, Boolean(u.inCorso[chiave]))}` +
    spiegazione(SPIEGAZIONI.task, 'task') + senza + esito(u, chiave) + errore(u, chiave) + '</div>';
}

function sezioneSempre() {
  return '<p class="discreto">Queste cose non sono interruttori: restano fuori qualunque cosa accendi.</p>' +
    `<ul class="permessi-sempre" data-k="sempre">${NEGATO_SEMPRE.map((f) => `<li>${esc(f)}</li>`).join('')}</ul>`;
}

function sezioneDove(p) {
  return p.dove
    ? `<p class="discreto" data-k="dove">Le tue scelte stanno in un file solo, su questo computer: <span class="scrivo-file">${esc(p.dove)}</span>. L'assistente non lo può leggere né cambiare: lo cambia solo questa pagina. Valgono subito, anche con il cervello acceso.</p>`
    : '<p class="discreto" data-k="dove">Le tue scelte stanno in un file solo, nella cartella dei dati di questo computer.</p>';
}

/** La pagina «Cosa può fare». */
export function vistaPermessi(dati, adesso, ui = null) {
  const u = uiPiena(ui);
  const p = permessiDi(dati);
  const testa = testata('Cosa può fare', 'Quello che posso fare da solo con i tuoi dati veri, oltre a leggere. Di serie è tutto spento: lo accendi tu, qui, e lo spegni quando vuoi.');
  if (!p.letto) {
    return testa + '<div class="vuoto" data-k="non-letto"><p class="vuoto-titolo">Questa pagina vale solo con i tuoi dati veri.</p>' +
      '<p class="vuoto-sotto">Con i dati di esempio lavoro ai task di esempio come sempre.</p></div>';
  }
  return testa +
    sezione('Lavorare a file e programmi', sezioneFile(p, u), 'permessi-file', { id: 'permessi-file' }) +
    sezione('Preparare bozze nei miei strumenti', sezioneBozze(p, u), 'permessi-bozze', { id: 'permessi-bozze' }) +
    sezione('Aggiornare i miei task', sezioneTask(p, u), 'permessi-task', { id: 'permessi-task' }) +
    sezione('Cosa resta negato sempre', sezioneSempre(), 'permessi-sempre') +
    sezione('Dove stanno le tue scelte', sezioneDove(p), 'permessi-dove');
}
