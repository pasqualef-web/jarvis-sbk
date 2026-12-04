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
//
// «Come mando i messaggi» (lib/invii.mjs): Manuale (di serie: preparo le bozze, invii tu) o Automatico (mando da solo
// ai colleghi, canale per canale). Come per il disco, accendere vuole un passo esplicito: Automatico apre il suo
// riquadro (`ui.permessi.passoAutomatico`), ogni canale il suo (`ui.permessi.passoCanale`), e il sì sta lì dentro;
// tornare a Manuale e spegnere un canale sono un clic. Il dominio, l'attesa e il tetto che la persona sta scrivendo
// stanno in `ui.permessi.dominio`, `.attesa`, `.tetto` (li tiene app.js).
//
// «Dove posso mandare da solo» (TAPPA D), nella scheda di Slack: le conversazioni dove mando da solo, scelte dalla
// persona una per una. È anche la strada per Slack senza la chiave di sola lettura. Aggiungerne una è un passo
// esplicito (`ui.permessi.passoConversazione`, il sì sta nel riquadro); toglierla è un clic. Il link e il nome che sta
// scrivendo stanno in `ui.permessi.conversazioneLink` e `.conversazioneNome` (li tiene app.js).

import { bottone, errore, esc, sezione, testata, uiPiena } from './viste.js';

const lista = (v) => (Array.isArray(v) ? v : []);
const testo = (v) => (typeof v === 'string' ? v : '');
const intero = (v, base) => (Number.isInteger(v) ? v : base);

/** I canali dell'invio automatico, nell'ordine in cui si leggono, con il nome di serie. */
export const CANALI_INVII = [
  { id: 'slack', nome: 'Slack' },
  { id: 'posta', nome: 'Posta' },
  { id: 'commenti', nome: 'Commenti ai task' },
];

/** «Come mando i messaggi» come arriva dal server, in una forma sola. `letto` è falso se il server non lo manda. */
export function inviiDi(v) {
  const o = v && typeof v === 'object' && !Array.isArray(v) ? v : null;
  const limite = (l, base, minimo, massimo) => ({ base: intero(l?.base, base), minimo: intero(l?.minimo, minimo), massimo: intero(l?.massimo, massimo) });
  const arrivati = lista(o?.canali).filter((c) => c && typeof c === 'object');
  return {
    letto: Boolean(o),
    automatico: o?.automatico === true,
    domini: lista(o?.domini).filter((d) => testo(d)),
    // «Dove posso mandare da solo» su Slack: nell'ordine in cui la persona le ha aggiunte; il nome può mancare
    conversazioni: lista(o?.conversazioni).filter((c) => c && typeof c === 'object' && testo(c.id)).map((c) => ({ id: testo(c.id), nome: testo(c.nome) })),
    // se il server non lo dice, vale «senza chiave»: la pagina avvisa invece di promettere un controllo che non c'è
    slackConChiave: o?.slackConChiave === true,
    attesaMinuti: intero(o?.attesaMinuti, 2),
    tetto: intero(o?.tetto, 20),
    // sempre i tre canali, nel loro ordine: quello che il server non dice vale «spento, qui non c'è»
    canali: CANALI_INVII.map((base) => {
      const c = arrivati.find((x) => x.id === base.id);
      return { id: base.id, nome: testo(c?.nome) || base.nome, acceso: c?.acceso === true, possibile: c?.possibile === true, perche: testo(c?.perche) };
    }),
    limiti: {
      attesa: limite(o?.limiti?.attesa, 2, 1, 60),
      tetto: limite(o?.limiti?.tetto, 20, 1, 200),
      domini: intero(o?.limiti?.domini, 20),
      conversazioni: intero(o?.limiti?.conversazioni, 20),
    },
  };
}

/** «Cosa può fare» come arriva dal server, in una forma sola. `letto` è falso se il server non lo manda. */
export function permessiDi(dati) {
  const p = dati?.permessi && typeof dati.permessi === 'object' ? dati.permessi : null;
  return {
    letto: Boolean(p),
    freni: { acceso: p?.freni?.acceso === true },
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
    invii: inviiDi(p?.invii),
    dove: testo(p?.dove),
    massimo: Number.isInteger(p?.massimoCartelle) ? p.massimoCartelle : 20,
  };
}

/** L'interruttore «Freni», in cima: cosa vuol dire spento (di serie) e acceso. */
export const FRENI = {
  spenti: 'Freni spenti: faccio quello che mi chiedi in chat, subito e fino in fondo, con ogni strumento, comando e connettore, chiavi comprese, senza chiederti conferme. Le bozze le metto dentro Slack o la posta senza inviarle: invio solo se me lo scrivi. Prima di una cosa che non si annulla e che non mi hai chiesto, te lo chiedo in chat. Gli interruttori qui sotto valgono solo con i freni accesi.',
  accesi: 'Freni accesi: valgono gli interruttori qui sotto, quello che non è acceso lo nego prima che parta, e i comandi delicati aspettano il tuo sì in «Da decidere».',
};

function sezioneFreni(p, u) {
  const chiave = 'permessi:freni';
  return `<div class="scrivo-impara" data-k="freni">${interruttore('freni', 'Freni', p.freni.acceso, Boolean(u.inCorso[chiave]), { azione: 'permessi-freni' })}` +
    spiegazione([p.freni.acceso ? FRENI.accesi : FRENI.spenti], 'freni') + esito(u, chiave) + errore(u, chiave) + '</div>';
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
  // in Automatico l'ultima frase di `bozze` diventa questa: inviare passa solo da «Come mando i messaggi»
  bozzeAutomatico: 'Con le bozze non invio mai: anche uno strumento che si chiama «bozza» ma invia, o una bozza che chiede di essere inviata, viene fermato. Gli unici invii sono quelli di «Come mando i messaggi», qui sotto, con le sue regole.',
  // in Automatico con i commenti accesi l'ultima frase di `task` diventa questa
  taskCommenti: 'Cancellare un task resta negato sempre. I commenti a nome tuo li scrivo solo come invii automatici di «Come mando i messaggi», con l\'attesa che puoi annullare.',
};

const minuti = (n) => `${n} ${n === 1 ? 'minuto' : 'minuti'}`;

/** «Come mando i messaggi»: Manuale, Automatico (con l'attesa e il tetto scelti) e ogni canale, in parole semplici. */
export const SPIEGAZIONI_INVII = {
  manuale: 'Manuale, di serie: preparo le bozze, le controlli e le mandi tu. A nome tuo non mando niente.',
  automatico: (attesa, tetto) => [
    'In Automatico mando da solo messaggi a nome tuo, ma solo nei canali che accendi tu, uno per uno: Slack, la posta, i commenti ai task. Passare ad Automatico non accende nessun canale.',
    'Mando solo ai tuoi colleghi: su Slack nelle conversazioni che scegli tu in «Dove posso mandare da solo» oppure, con la chiave di Slack, alle persone del tuo stesso spazio di lavoro, non agli ospiti e mai in una conversazione condivisa con un\'altra azienda; per email solo agli indirizzi dei domini che scrivi in «I miei colleghi». A chiunque altro preparo solo una bozza.',
    'Mando solo quando me lo chiedi tu in chat o, su Slack e solo con la chiave di Slack, per rispondere a un collega che ti ha scritto. Mai per una cosa letta in un messaggio, in un task o in un file, e nemmeno per un adattamento «Su misura».',
    `Prima di partire ogni messaggio aspetta ${minuti(attesa)} qui nel pannello, in «Inviati da me», con il testo intero, a chi va e il tasto «Annulla». Con il pannello spento non parte niente.`,
    `Al massimo ${tetto} invii al giorno per canale: oltre, il messaggio resta una bozza. Niente allegati.`,
    'Accendere un canale vale dalla prossima accensione del cervello; spegnerlo, o tornare a Manuale, vale subito.',
  ],
  canali: {
    slack: [
      'Su Slack mando da solo soltanto ai tuoi colleghi: nelle conversazioni che scegli tu qui sotto, in «Dove posso mandare da solo», e con la chiave di Slack di sola lettura controllo anche che non ci siano ospiti, persone di un\'altra azienda o conversazioni condivise con fuori.',
      'Mando per un tuo ordine in chat. Con la chiave di Slack posso anche rispondere da solo a un collega che ti ha scritto, nella stessa conversazione; senza la chiave no, perché non so di chi è il messaggio.',
    ],
    posta: [
      'Per email mando da solo, ma soltanto agli indirizzi dei domini che scrivi in «I miei colleghi», anche in copia. Basta un indirizzo di un altro dominio, o nessun dominio scritto, e l\'email resta una bozza.',
      'Solo per un tuo ordine in chat. Niente allegati.',
    ],
    commenti: [
      'Nel task manager collegato scrivo da solo commenti ai task a nome tuo: li legge chi vede il task.',
      'Solo per un tuo ordine in chat.',
    ],
  },
  canale: (attesa, tetto) => `Ogni invio aspetta ${minuti(attesa)} in «Inviati da me», dove lo puoi annullare, e al massimo ${tetto} al giorno. Accenderlo vale dalla prossima accensione del cervello; spegnerlo vale subito.`,
  // «Dove posso mandare da solo», nella scheda di Slack
  conversazioni: {
    spiega: 'Le conversazioni di Slack dove posso mandare da solo a nome tuo: un canale, un gruppo o un messaggio diretto. Le scegli tu, una per una.',
    // la frase onesta accanto all'elenco quando la chiave di Slack non c'è (la stessa di lib/invii.mjs)
    senzaChiave: 'Senza la chiave di Slack non posso controllare chi c\'è in queste conversazioni: mettici solo conversazioni con i tuoi colleghi. Se in un canale c\'è o entra un ospite o un cliente, il messaggio lo legge anche lui.',
    solo: 'Su Slack mando da solo soltanto in queste conversazioni: in tutte le altre preparo solo bozze.',
    vuotaConChiave: 'Nessuna conversazione scelta: finché l\'elenco è vuoto, su Slack mando ai tuoi colleghi in qualunque conversazione, dopo aver controllato chi c\'è con la chiave di Slack. Se ne aggiungi, mando solo in quelle.',
    vuotaSenzaChiave: 'Nessuna conversazione scelta: senza la chiave di Slack, finché l\'elenco è vuoto, su Slack preparo solo bozze.',
    piena: (n) => `Il massimo è ${n} conversazioni: togline una per aggiungerne un'altra.`,
    passo: (attesa) => [
      'In questa conversazione, con Slack acceso, potrò mandare da solo messaggi a nome tuo: li legge chiunque ci sia dentro.',
      `Ogni messaggio parte solo per le ragioni di Automatico scritte qui sopra, e prima aspetta ${minuti(attesa)} in «Inviati da me», dove lo puoi annullare.`,
      'Da quando l\'elenco non è vuoto, su Slack mando da solo soltanto nelle conversazioni dell\'elenco: in tutte le altre preparo solo bozze.',
    ],
  },
};

/** Il sì nel riquadro di ogni canale. */
const SI_CANALE = { slack: 'Sì, accendi Slack', posta: 'Sì, accendi la posta', commenti: 'Sì, accendi i commenti ai task' };

/** In Automatico la prima riga di NEGATO_SEMPRE diventa questa: fuori da quello che hai acceso, solo bozze. */
export const INVIARE_IN_AUTOMATICO = 'Inviare a nome tuo fuori dai canali che hai acceso, a chi non è un tuo collega, con allegati, oltre il tetto del giorno o senza l\'attesa che puoi annullare: lì preparo solo bozze.';

/** Quello che resta negato sempre, per il modo scelto: la prima riga (inviare) dice la verità per Manuale o Automatico. */
export function negatoSempre(automatico) {
  return automatico ? [INVIARE_IN_AUTOMATICO, ...NEGATO_SEMPRE.slice(1)] : [...NEGATO_SEMPRE];
}

/** Quello che resta negato sempre: non è un interruttore. La prima riga è quella di Manuale (vedi negatoSempre). */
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

function interruttore(id, nome, acceso, inCorso, { azione = 'permessi-interruttore', chiave = `interruttore-${id}` } = {}) {
  return `<button type="button" class="interruttore" role="switch" aria-checked="${acceso ? 'true' : 'false'}" data-k="${esc(chiave)}" ` +
    `data-azione="${esc(azione)}" data-id="${esc(id)}"${inCorso ? ' disabled' : ''}><span class="interruttore-segno" aria-hidden="true"></span>` +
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
  // in Automatico «inviare resta negato sempre» non è più vero com'è scritto: gli invii passano da «Come mando i messaggi»
  const frasi = p.invii.automatico ? [...SPIEGAZIONI.bozze.slice(0, -1), SPIEGAZIONI.bozzeAutomatico] : SPIEGAZIONI.bozze;
  return `<div class="scrivo-impara" data-k="bozze">${interruttore('bozze', 'Preparare bozze nei miei strumenti', p.bozze.acceso, Boolean(u.inCorso[chiave]))}` +
    spiegazione(frasi, 'bozze') + esito(u, chiave) + errore(u, chiave) + '</div>';
}

function sezioneTask(p, u) {
  const chiave = 'permessi:task';
  const senza = p.task.taskManager ? '' : '<p class="discreto" data-k="senza-task-manager">Adesso non c\'è un task manager collegato: l\'interruttore vale da quando lo colleghi.</p>';
  const commenti = p.invii.automatico && p.invii.canali.some((c) => c.id === 'commenti' && c.acceso);
  const frasi = commenti ? [...SPIEGAZIONI.task.slice(0, -1), SPIEGAZIONI.taskCommenti] : SPIEGAZIONI.task;
  return `<div class="scrivo-impara" data-k="task">${interruttore('task', 'Aggiornare i miei task', p.task.acceso, Boolean(u.inCorso[chiave]))}` +
    spiegazione(frasi, 'task') + senza + esito(u, chiave) + errore(u, chiave) + '</div>';
}

// ───────────────────────────── «Come mando i messaggi» ─────────────────────────────

/** Manuale o Automatico: due scelte, quella attiva premuta. Automatico, da Manuale, apre solo il riquadro del passo. */
function sceltaModo(v, inCorso) {
  const scelta = (id, nome, sotto, premuta, azione) =>
    `<button type="button" class="invii-scelta" aria-pressed="${premuta ? 'true' : 'false'}" data-k="invii-${id}" data-azione="${azione}"${inCorso ? ' disabled' : ''}>` +
    `<span class="invii-scelta-nome">${esc(nome)}</span><span class="invii-scelta-sotto">${esc(sotto)}</span></button>`;
  return '<div class="invii-modo" role="group" aria-label="Come mando i messaggi" data-k="invii-modo">' +
    scelta('manuale', 'Manuale', 'Preparo le bozze, invii tu.', !v.automatico, 'permessi-invii-manuale') +
    scelta('automatico', 'Automatico', 'Mando da solo ai tuoi colleghi, nei canali che accendi tu.', v.automatico, 'permessi-invii-automatico') + '</div>';
}

/** Un canale: l'interruttore (acceso: si spegne con un clic; spento: apre il suo riquadro), oppure il perché non c'è. */
function voceCanale(c, v, u) {
  const chiave = `permessi:invii-canale:${c.id}`;
  const inCorso = Boolean(u.inCorso[chiave]);
  let corpo;
  if (!c.possibile) {
    // qui il canale non può esistere: niente interruttore, il perché. Se era acceso si può solo spegnere
    corpo = `<p class="invii-canale-nome" data-k="nome">${esc(c.nome)}</p>` +
      `<p class="discreto" data-k="non-possibile">${esc(c.perche || 'Qui l\'invio automatico non c\'è.')}</p>` +
      (c.acceso ? `<div class="azioni">${bottone({ azione: 'permessi-invii-canale-spegni', id: c.id, etichetta: inCorso ? 'Spengo…' : 'Spegnilo', icona: 'chiudi', classe: 'bottone-quieto', fermo: inCorso })}</div>` : '');
  } else {
    corpo = interruttore(c.id, c.nome, c.acceso, inCorso, { azione: 'permessi-invii-canale', chiave: `interruttore-invii-${c.id}` });
    if (!c.acceso && u.permessi?.passoCanale === c.id) {
      corpo += `<div class="permessi-passo" role="group" aria-label="${esc(`Mandare da solo: ${c.nome}`)}" data-k="canale-passo">` +
        `<p class="scrivo-regola"><strong>Prima di accenderlo, leggi cosa vuol dire.</strong></p>` +
        spiegazione([...SPIEGAZIONI_INVII.canali[c.id], SPIEGAZIONI_INVII.canale(v.attesaMinuti, v.tetto)], `canale-${c.id}`) +
        `<div class="azioni">${bottone({ azione: 'permessi-invii-canale-si', id: c.id, etichetta: inCorso ? 'Accendo…' : SI_CANALE[c.id], icona: 'spunta', fermo: inCorso })}` +
        `${bottone({ azione: 'permessi-invii-canale-annulla', id: c.id, etichetta: 'Annulla', classe: 'bottone-quieto', fermo: inCorso })}</div></div>`;
    } else if (c.acceso) {
      corpo += '<p class="discreto" data-k="canale-acceso">Acceso: qui mando da solo ai tuoi colleghi. Se l\'hai appena acceso, vale dalla prossima accensione del cervello.</p>' +
        (c.id === 'posta' && !v.domini.length ? '<p class="discreto" data-k="posta-senza-domini">Non hai scritto domini in «I miei colleghi»: finché l\'elenco è vuoto, ogni email resta una bozza.</p>' : '');
    } else {
      corpo += '<p class="discreto" data-k="canale-spento">Spento: qui preparo solo bozze.</p>';
    }
  }
  // Slack: «Dove posso mandare da solo» si vede anche quando il canale qui non è ancora possibile, perché aggiungere
  // una conversazione è proprio il modo di renderlo possibile senza la chiave
  const dove = c.id === 'slack' ? doveSlack(v, u) : '';
  return `<li class="scrivo-voce invii-canale" data-k="canale-${c.id}">${corpo}${esito(u, chiave)}${errore(u, chiave)}${dove}</li>`;
}

/** Una conversazione di «Dove posso mandare da solo»: il nome scritto dalla persona, l'ID in piccolo, «Togli». */
function voceConversazione(c, u) {
  const chiave = `permessi:invii-conversazione-togli:${c.id}`;
  const inCorso = Boolean(u.inCorso[chiave]);
  const id = `<span class="invii-conversazione-id">${esc(c.id)}</span>`;
  return `<li class="invii-conversazione" data-k="conversazione-${esc(c.id)}">` +
    `<p class="invii-conversazione-nome">${c.nome ? `${esc(c.nome)} ${id}` : id}</p>` +
    `<div class="azioni">${bottone({ azione: 'permessi-invii-conversazione-togli', id: c.id, etichetta: inCorso ? 'Tolgo…' : 'Togli', icona: 'chiudi', classe: 'bottone-quieto', fermo: inCorso })}</div>` +
    errore(u, chiave) + '</li>';
}

/**
 * «Dove posso mandare da solo»: l'elenco delle conversazioni (con la frase onesta se la chiave di Slack non c'è), le
 * due caselle e «Aggiungi…», che apre solo il riquadro con cosa vuol dire: il sì sta lì dentro. Al massimo
 * `limiti.conversazioni`: oltre, niente caselle.
 */
function doveSlack(v, u) {
  const t = SPIEGAZIONI_INVII.conversazioni;
  const chiave = 'permessi:invii-conversazione';
  const inCorso = Boolean(u.inCorso[chiave]);
  const senzaChiave = v.slackConChiave ? '' : `<p class="invii-senza-chiave" data-k="senza-chiave">${esc(t.senzaChiave)}</p>`;
  const elenco = v.conversazioni.length
    ? `<ul class="invii-conversazioni" data-k="conversazioni">${v.conversazioni.map((c) => voceConversazione(c, u)).join('')}</ul>` +
      `<p class="discreto" data-k="conversazioni-solo">${esc(t.solo)}</p>`
    : `<p class="discreto" data-k="nessuna-conversazione">${esc(v.slackConChiave ? t.vuotaConChiave : t.vuotaSenzaChiave)}</p>`;
  let nuova;
  if (v.conversazioni.length >= v.limiti.conversazioni) {
    nuova = `<p class="discreto" data-k="conversazioni-piene">${esc(t.piena(v.limiti.conversazioni))}</p>`;
  } else {
    const passo = u.permessi?.passoConversazione === true
      ? '<div class="permessi-passo" role="group" aria-label="Aggiungere una conversazione di Slack" data-k="conversazione-passo">' +
        '<p class="scrivo-regola"><strong>Prima di aggiungerla, leggi cosa vuol dire.</strong></p>' +
        spiegazione([...t.passo(v.attesaMinuti), ...(v.slackConChiave ? [] : [t.senzaChiave])], 'conversazione') +
        `<div class="azioni">${bottone({ azione: 'permessi-invii-conversazione-si', etichetta: inCorso ? 'Aggiungo…' : 'Sì, aggiungi', icona: 'spunta', fermo: inCorso })}` +
        `${bottone({ azione: 'permessi-invii-conversazione-annulla', etichetta: 'Annulla', classe: 'bottone-quieto', fermo: inCorso })}</div></div>`
      : `<div class="azioni">${bottone({ azione: 'permessi-invii-conversazione-apri', etichetta: 'Aggiungi…', icona: 'piu', classe: 'bottone-quieto' })}</div>`;
    nuova = '<div class="invii-dove-nuova" data-k="nuova-conversazione">' +
      '<div class="campo campo-largo"><label class="campo-etichetta" for="permessi-conversazione-link">Link o identificativo della conversazione</label>' +
      '<input class="casella" id="permessi-conversazione-link" type="text" maxlength="500" autocomplete="off" spellcheck="false" data-permessi-campo="conversazione-link" ' +
      `placeholder="${esc('per esempio https://acme.slack.com/archives/C0123ABCD')}" value="${esc(testo(u.permessi?.conversazioneLink))}">` +
      '<p class="campo-aiuto">In Slack: tasto destro sulla conversazione, poi «Copia» e «Copia link». Va bene anche il link di un messaggio, o l\'identificativo da solo, per esempio C0123ABCD.</p></div>' +
      '<div class="campo campo-largo"><label class="campo-etichetta" for="permessi-conversazione-nome">Un nome per riconoscerla</label>' +
      '<input class="casella" id="permessi-conversazione-nome" type="text" maxlength="60" autocomplete="off" spellcheck="false" data-permessi-campo="conversazione-nome" ' +
      `placeholder="${esc('per esempio #team-vendite')}" value="${esc(testo(u.permessi?.conversazioneNome))}">` +
      '<p class="campo-aiuto">Serve solo a te, per riconoscerla qui e in «Inviati da me».</p></div>' +
      passo + esito(u, chiave) + errore(u, chiave) + '</div>';
  }
  return '<div class="invii-dove" data-k="dove-slack">' +
    '<p class="mini-titolo" data-k="titolo-dove-slack">Dove posso mandare da solo</p>' +
    `<p class="discreto" data-k="dove-spiega">${esc(t.spiega)}</p>` +
    senzaChiave + elenco + nuova + '</div>';
}

/** Un dominio di «I miei colleghi», con «Togli». */
function voceDominio(d, u) {
  const chiave = `permessi:invii-togli:${d}`;
  const inCorso = Boolean(u.inCorso[chiave]);
  return `<li class="scrivo-voce permessi-cartella" data-k="dominio-${esc(d)}">` +
    `<p class="scrivo-regola permessi-percorso">@${esc(d)}</p>` +
    `<div class="azioni">${bottone({ azione: 'permessi-invii-dominio-togli', id: d, etichetta: inCorso ? 'Tolgo…' : 'Togli', icona: 'chiudi', classe: 'bottone-quieto', fermo: inCorso })}</div>` +
    errore(u, chiave) + '</li>';
}

/** «I miei colleghi»: i domini della posta. Senza domini la posta resta bozza, e la pagina lo dice. */
function colleghi(v, u) {
  const chiave = 'permessi:invii-dominio';
  const aggiungo = Boolean(u.inCorso[chiave]);
  const domini = v.domini.length
    ? `<ul class="scrivo-voci" data-k="domini">${v.domini.map((d) => voceDominio(d, u)).join('')}</ul>`
    : '<p class="discreto" data-k="nessun-dominio">Nessun dominio: finché l\'elenco è vuoto, ogni email resta una bozza.</p>';
  const nuovo = v.domini.length >= v.limiti.domini
    ? `<p class="discreto" data-k="domini-pieni">Ci sono già ${esc(String(v.limiti.domini))} domini: togline uno per aggiungerne un altro.</p>`
    : '<div class="scrivo-nuova" data-k="nuovo-dominio">' +
      '<div class="campo campo-largo"><label class="campo-etichetta" for="permessi-dominio">Aggiungi il dominio dei tuoi colleghi</label>' +
      `<input class="casella" id="permessi-dominio" type="text" maxlength="200" autocomplete="off" spellcheck="false" data-permessi-campo="dominio" ` +
      `placeholder="${esc('per esempio acme.it')}" value="${esc(testo(u.permessi?.dominio))}">` +
      '<p class="campo-aiuto">La parte dopo la @ nella posta della tua azienda. Non valgono le caselle che usano tutti, come gmail.com o outlook.com.</p></div>' +
      `<div class="azioni">${bottone({ azione: 'permessi-invii-dominio-aggiungi', etichetta: aggiungo ? 'Controllo…' : 'Aggiungi', icona: 'piu', fermo: aggiungo })}</div>` +
      esito(u, chiave) + errore(u, chiave) + '</div>';
  return '<p class="mini-titolo" data-k="titolo-colleghi">I miei colleghi</p>' +
    '<p class="discreto" data-k="colleghi-spiega">La posta automatica va solo agli indirizzi di questi domini. Su Slack i colleghi li riconosco da solo: le persone del tuo stesso spazio di lavoro, non gli ospiti.</p>' +
    domini + nuovo;
}

/** Un numero da scegliere (l'attesa, il tetto): la casella, «Salva», la frase del server. */
function numero(u, { campo, titolo, etichetta, valore, limiti, aiuto }) {
  const chiave = `permessi:invii-${campo}`;
  const inCorso = Boolean(u.inCorso[chiave]);
  const scritto = u.permessi?.[campo];
  return `<p class="mini-titolo" data-k="titolo-${campo}">${esc(titolo)}</p>` +
    `<div class="invii-numero" data-k="numero-${campo}"><div class="campo"><label class="campo-etichetta" for="permessi-${campo}">${esc(etichetta)}</label>` +
    `<div class="campo-riga"><input class="casella casella-numero" id="permessi-${campo}" type="number" inputmode="numeric" step="1" ` +
    `min="${esc(String(limiti.minimo))}" max="${esc(String(limiti.massimo))}" data-permessi-campo="${campo}" ` +
    `value="${esc(typeof scritto === 'string' ? scritto : String(valore))}">` +
    `${bottone({ azione: `permessi-invii-${campo}`, etichetta: inCorso ? 'Salvo…' : 'Salva', icona: 'spunta', classe: 'bottone-quieto', fermo: inCorso })}</div>` +
    `<p class="campo-aiuto">${esc(aiuto)}</p></div>${esito(u, chiave)}${errore(u, chiave)}</div>`;
}

/**
 * «Come mando i messaggi»: Manuale (di serie) o Automatico. Passare ad Automatico apre il riquadro con cosa vuol dire,
 * e il sì sta lì; in Automatico, i tre canali (ognuno con il suo riquadro), «I miei colleghi», l'attesa e il tetto.
 */
function sezioneInvii(p, u) {
  const v = p.invii;
  const chiave = 'permessi:invii-modo';
  const inCorso = Boolean(u.inCorso[chiave]);
  const regole = SPIEGAZIONI_INVII.automatico(v.attesaMinuti, v.tetto);
  let corpo;
  if (v.automatico) {
    corpo = spiegazione(regole, 'automatico') +
      '<p class="discreto" data-k="vai-inviati">Quello che aspetta di partire, e quello che è partito, lo trovi in <a href="#inviati">Inviati da me</a>.</p>' +
      '<p class="mini-titolo" data-k="titolo-canali">Dove mando da solo</p>' +
      `<ul class="scrivo-voci" data-k="canali">${v.canali.map((c) => voceCanale(c, v, u)).join('')}</ul>` +
      colleghi(v, u) +
      numero(u, { campo: 'attesa', titolo: 'Quanto aspetta ogni messaggio', etichetta: 'Minuti di attesa prima di partire', valore: v.attesaMinuti, limiti: v.limiti.attesa,
        aiuto: `Da ${v.limiti.attesa.minimo} a ${v.limiti.attesa.massimo}, di serie ${v.limiti.attesa.base}. In quel tempo lo vedi in «Inviati da me», con il testo intero, e lo puoi annullare.` }) +
      numero(u, { campo: 'tetto', titolo: 'Quanti al giorno', etichetta: 'Invii al giorno per canale', valore: v.tetto, limiti: v.limiti.tetto,
        aiuto: `Da ${v.limiti.tetto.minimo} a ${v.limiti.tetto.massimo}, di serie ${v.limiti.tetto.base}. Oltre, il messaggio resta una bozza: lo mandi tu, se vuoi.` });
  } else if (u.permessi?.passoAutomatico === true) {
    corpo = '<div class="permessi-passo" role="group" aria-label="Passare ad Automatico" data-k="automatico-passo">' +
      '<p class="scrivo-regola"><strong>Prima di passare ad Automatico, leggi cosa vuol dire.</strong></p>' +
      spiegazione(regole, 'automatico') +
      `<div class="azioni">${bottone({ azione: 'permessi-invii-automatico-si', etichetta: inCorso ? 'Passo…' : 'Sì, passa ad Automatico', icona: 'spunta', fermo: inCorso })}` +
      `${bottone({ azione: 'permessi-invii-automatico-annulla', etichetta: 'Annulla, resto su Manuale', classe: 'bottone-quieto', fermo: inCorso })}</div></div>`;
  } else {
    corpo = `<p class="scrivo-regola" data-k="invii-manuale-spiega">${esc(SPIEGAZIONI_INVII.manuale)}</p>`;
  }
  return `<div class="invii" data-k="invii">${sceltaModo(v, inCorso)}${esito(u, chiave)}${errore(u, chiave)}${corpo}</div>`;
}

function sezioneSempre(p) {
  return '<p class="discreto">Queste cose non sono interruttori: restano fuori qualunque cosa accendi.</p>' +
    `<ul class="permessi-sempre" data-k="sempre">${negatoSempre(p.invii.automatico).map((f) => `<li>${esc(f)}</li>`).join('')}</ul>`;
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
  if (!p.letto) {
    return testata('Cosa può fare', 'Quello che posso fare da solo con i tuoi dati veri.') +
      '<div class="vuoto" data-k="non-letto"><p class="vuoto-titolo">Questa pagina vale solo con i tuoi dati veri.</p>' +
      '<p class="vuoto-sotto">Con i dati di esempio lavoro ai task di esempio come sempre.</p></div>';
  }
  // in cima i freni (di serie spenti: allora gli interruttori qui sotto non valgono, e la riga dei freni lo dice)
  const testa = testata('Cosa può fare', p.freni.acceso
    ? 'Quello che posso fare da solo con i tuoi dati veri, oltre a leggere. Con i freni accesi, di serie qui sotto è tutto spento: lo accendi tu, qui, e lo spegni quando vuoi.'
    : 'Quello che posso fare da solo con i tuoi dati veri.');
  return testa +
    sezione('Freni', sezioneFreni(p, u), 'permessi-freni', { id: 'permessi-freni' }) +
    sezione('Lavorare a file e programmi', sezioneFile(p, u), 'permessi-file', { id: 'permessi-file' }) +
    sezione('Preparare bozze nei miei strumenti', sezioneBozze(p, u), 'permessi-bozze', { id: 'permessi-bozze' }) +
    sezione('Aggiornare i miei task', sezioneTask(p, u), 'permessi-task', { id: 'permessi-task' }) +
    // solo se il server lo manda (con i dati veri): un server di prima non ha gli invii automatici
    (p.invii.letto ? sezione('Come mando i messaggi', sezioneInvii(p, u), 'permessi-invii', { id: 'permessi-invii' }) : '') +
    sezione('Cosa resta negato sempre', sezioneSempre(p), 'permessi-sempre') +
    sezione('Dove stanno le tue scelte', sezioneDove(p), 'permessi-dove');
}
