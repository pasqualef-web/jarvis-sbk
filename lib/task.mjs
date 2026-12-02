// L'elenco unico dei task: quelli che vengono da SBK e quelli del task manager, ognuno con scopo, metodo e
// a che punto è. È una funzione pura: prende quello che c'è nei dati e restituisce l'elenco, senza scrivere niente.

import { giorniFra, giornoLocale, oraLocale } from './ore.mjs';

const ETICHETTE = {
  meeting_prep: 'Preparare una riunione',
  email_reply: 'Risposta a un\'email',
  slack_thread: 'Thread Slack aperto',
  action_item: 'Cosa promessa in riunione',
  reconnect: 'Relazione da riallacciare',
  entity_review: 'Persona da confermare',
  milestone: 'Scadenza',
  manager: 'Task manager',
  altro: 'Altro',
};

// l'ordine dei gruppi nel pannello: prima quello che chiede una mossa alla persona, in fondo quello chiuso
const ORDINE_STATI = { 'aspetta te': 0, 'in corso': 1, 'in attesa': 2, 'da fare': 3, fatto: 4 };

/** «Scade oggi», «Scade domani», «Scaduto da 3 giorni»: la mossa di un task che sta per scadere, oppure `null`. */
function mossaDaScadenza(scadenza, adesso) {
  if (typeof scadenza !== 'string') return null;
  const giorni = giorniFra(giornoLocale(adesso), scadenza);
  if (!Number.isFinite(giorni) || giorni > 1) return null;
  if (giorni === 1) return 'Scade domani.';
  if (giorni === 0) return 'Scade oggi.';
  return giorni === -1 ? 'Scaduto da ieri.' : `Scaduto da ${-giorni} giorni.`;
}

function uguali(a, b) {
  return typeof a === 'string' && typeof b === 'string' && a.trim().toLowerCase() === b.trim().toLowerCase();
}

/** La bozza che risponde all'email di un task, se Jarvis l'ha già preparata. */
function bozzaPerEmail(task, bozze) {
  const candidate = bozze.filter(
    (b) => b.motivo === 'risposta' && (uguali(b.persona?.email, task.email?.da) || uguali(b.persona?.nome, task.persona)),
  );
  return candidate.find((b) => uguali(b.oggettoRicevuto, task.email?.oggetto)) ?? candidate[0] ?? null;
}

/** Calcola stato, scopo, metodo e punto di un task di SBK guardando cosa Jarvis ha già fatto. */
function daSbk(t, { bozze, riunioni, decisioni, config, adesso }) {
  const task = {
    id: t.id,
    fonte: 'sbk',
    titolo: t.titolo,
    tipo: t.tipo,
    tipoEtichetta: ETICHETTE[t.tipo] ?? ETICHETTE.altro,
    quadrante: t.quadrante,
    punteggio: t.punteggio,
    scadenza: t.scadenza,
    persona: t.persona,
    perche: t.perche,
    stato: 'da fare',
    scopo: t.perche ?? t.titolo,
    metodo: 'Segnalato da SBK: lo fai tu, qui tieni il punto.',
    punto: null,
  };
  const punto = (testo, quando) => ({ testo, quando });
  const chi = t.persona ?? 'questa persona';

  if (t.tipo === 'email_reply') {
    task.scopo = t.email?.oggetto ? `Rispondere a ${chi} su «${t.email.oggetto}».` : `Rispondere a ${chi}.`;
    task.metodo = `SBK prepara la bozza sui messaggi scambiati con ${chi}; tu la rivedi e la invii.`;
    const bozza = bozzaPerEmail(t, bozze);
    if (bozza) {
      task.collegato = { tipo: 'bozza', id: bozza.id };
      if (bozza.stato === 'pronta') {
        task.stato = 'aspetta te';
        task.punto = punto(bozza.modificata ? 'Bozza pronta e ritoccata da te: manca solo l\'invio.' : 'Bozza pronta: aspetta che tu la riveda e la invii.', bozza.aggiornata);
      } else if (bozza.stato === 'inviata') {
        task.stato = 'fatto';
        task.punto = punto('Hai segnato la risposta come inviata.', bozza.aggiornata);
      } else {
        task.punto = punto('Hai scartato la bozza: la risposta resta da scrivere.', bozza.aggiornata);
      }
    }
  } else if (t.tipo === 'meeting_prep') {
    const riunione = riunioni.find((r) => r.taskId === t.id || (t.riunione && r.id === t.riunione.id));
    const titolo = riunione?.titolo ?? t.riunione?.titolo ?? t.titolo;
    task.scopo = `Arrivare preparato a «${titolo}».`;
    task.metodo = `Scheda di ogni partecipante e punti aperti presi da SBK, pronti ${config.giro.minutiPrimaRiunione} minuti prima.`;
    if (riunione) {
      task.collegato = { tipo: 'riunione', id: riunione.id };
      const inizio = new Date(riunione.inizio).getTime();
      if (riunione.brief && adesso.getTime() >= inizio) {
        task.stato = 'fatto';
        task.punto = punto('Riunione iniziata: il brief era pronto.', riunione.brief.preparato);
      } else if (riunione.brief) {
        task.stato = 'aspetta te';
        task.punto = punto('Brief pronto in Oggi: da leggere prima di entrare.', riunione.brief.preparato);
      } else {
        const quando = new Date(inizio - config.giro.minutiPrimaRiunione * 60000);
        task.punto = punto(`Il brief arriva alle ${oraLocale(quando)}.`, riunione.vista ?? riunione.inizio);
      }
    }
  } else if (t.tipo === 'reconnect') {
    task.scopo = `Riallacciare con ${chi}.`;
    task.metodo = 'Ti chiedo se vuoi una bozza; se dici sì la prepara SBK e la invii tu.';
    const chiave = `riallaccio:${(t.persona ?? '').toLowerCase()}`;
    const decisione = decisioni.filter((d) => d.chiave === chiave).sort((a, b) => (a.creato < b.creato ? 1 : -1))[0];
    const bozza = bozze.find((b) => b.motivo === 'riallaccio' && uguali(b.persona?.nome, t.persona));
    if (bozza) {
      task.collegato = { tipo: 'bozza', id: bozza.id };
      if (bozza.stato === 'pronta') {
        task.stato = 'aspetta te';
        task.punto = punto('Bozza per riallacciare pronta: aspetta che tu la invii.', bozza.aggiornata);
      } else if (bozza.stato === 'inviata') {
        task.stato = 'fatto';
        task.punto = punto('Hai segnato il messaggio come inviato.', bozza.aggiornata);
      } else {
        task.punto = punto('Hai scartato la bozza.', bozza.aggiornata);
      }
    } else if (decisione?.stato === 'aperta') {
      task.stato = 'aspetta te';
      task.punto = punto('Ti ho chiesto in Da decidere se preparo una bozza.', decisione.creato);
    } else if (decisione?.stato === 'no') {
      task.punto = punto(`Hai detto di no: non te lo richiedo per ${config.giro.giorniSilenzio} giorni.`, decisione.risposto);
    } else if (decisione?.stato === 'si') {
      task.stato = 'in corso';
      task.punto = punto('Hai detto di sì: sto preparando la bozza.', decisione.risposto);
    }
  } else if (t.tipo === 'slack_thread') {
    task.metodo = 'Su Slack non scrivo: il thread lo chiudi tu, qui tieni il punto.';
  } else if (t.tipo === 'action_item') {
    task.metodo = 'Cosa promessa in riunione: la fai tu, qui tieni il punto.';
  } else if (t.tipo === 'entity_review') {
    task.metodo = 'Si conferma nella dashboard di SBK: è SBK che unisce le persone.';
  } else if (t.tipo === 'milestone') {
    task.metodo = 'Scadenza segnalata da SBK: da tenere d\'occhio.';
  }

  if (t.fatto) task.stato = 'fatto';
  return task;
}

function daManager(t, { pr, sessioni, adesso, daFonti }) {
  // Un task tuo (da fare o in corso) che scade entro domani, o è già scaduto, chiede una mossa a te: sale fra
  // quelli che ti aspettano, e dice perché. Quelli fermi su altri restano dove sono. Vale solo per i task letti
  // dal task manager vero: in modalità esempio «aspetta te» lo mette chi lavora al task, e basta.
  const inScadenza = daFonti && ['da fare', 'in corso'].includes(t.stato) ? mossaDaScadenza(t.scadenza, adesso) : null;
  const task = {
    id: `man_${t.codice}`,
    fonte: 'manager',
    codice: t.codice,
    titolo: t.titolo,
    tipo: 'manager',
    tipoEtichetta: ETICHETTE.manager,
    quadrante: null,
    punteggio: null,
    scadenza: t.scadenza,
    persona: t.persona,
    perche: null,
    stato: inScadenza ? 'aspetta te' : t.stato,
    scopo: t.scopo || t.titolo,
    metodo: t.metodo || 'Da definire: scrivi qui come lo porti avanti.',
    punto: null,
  };
  // la mossa che tocca alla persona, in una riga: la dice chi ha letto la fonte, oppure la scadenza
  const mossa = t.stato === 'aspetta te' && t.mossa ? t.mossa : inScadenza;
  if (mossa) task.mossa = mossa;
  // quello che arriva solo dalle fonti vere: collegamento, stato e fase del task manager, PR, chi ci lavora
  if (t.link) task.link = t.link;
  if (t.statoFonte) task.statoFonte = t.statoFonte;
  if (t.fase) task.fase = t.fase;
  if (t.blocco) task.blocco = t.blocco;
  const sue = pr.filter((p) => p.task === t.codice || (t.pr ?? []).includes(p.numero));
  if (sue.length) task.pr = sue.map((p) => ({ numero: p.numero, link: p.link, controlli: p.controlli }));
  const alLavoro = sessioni.filter((s) => s.task === t.codice).map((s) => s.nome);
  if (alLavoro.length) task.sessioni = alLavoro;
  return task;
}

/**
 * Unisce i task di SBK e quelli del task manager in un elenco solo.
 * @param {object} cosa
 * @param {object[]} cosa.sbk task di SBK (forma dell'adattatore)
 * @param {object[]} cosa.manager task del task manager (forma di lib/manager.mjs)
 * @param {object[]} cosa.bozze
 * @param {object[]} cosa.riunioni
 * @param {object[]} cosa.decisioni
 * @param {object[]} [cosa.pr] le PR aperte della persona (modalità vero)
 * @param {object[]} [cosa.sessioni] le cartelle di lavoro e a quale task lavorano (modalità vero)
 * @param {{ fatti: object, punti: object, attese?: object }} cosa.statoPersona quello che è stato segnato a mano
 * @param {object} cosa.config
 * @param {Date} cosa.adesso
 */
export function unisciTask({ sbk = [], manager = [], bozze = [], riunioni = [], decisioni = [], pr = [], sessioni = [], statoPersona = { fatti: {}, punti: {} }, config, adesso }) {
  const visti = new Set();
  const task = [];
  for (const t of [...sbk.map((x) => daSbk(x, { bozze, riunioni, decisioni, config, adesso })), ...manager.map((x) => daManager(x, { pr, sessioni, adesso, daFonti: config.taskManager?.tipo === 'fonti' }))]) {
    if (visti.has(t.id)) continue;
    visti.add(t.id);
    // quello che la persona ha segnato a mano vince su quello calcolato
    const punto = statoPersona.punti?.[t.id];
    if (punto && typeof punto.testo === 'string') {
      t.punto = { testo: punto.testo, quando: punto.quando };
      if (t.stato === 'da fare') t.stato = 'in corso';
    }
    // «aspetta te» lo mette chi lavora al task quando si ferma su una cosa che può fare solo la persona
    if (statoPersona.attese?.[t.id]) t.stato = 'aspetta te';
    if (statoPersona.fatti?.[t.id]) t.stato = 'fatto';
    task.push(t);
  }
  const quadrante = (t) => (t.quadrante ? Number(t.quadrante.slice(1)) : 5);
  return task.sort(
    (a, b) =>
      ORDINE_STATI[a.stato] - ORDINE_STATI[b.stato] ||
      quadrante(a) - quadrante(b) ||
      (b.punteggio ?? -1) - (a.punteggio ?? -1) ||
      a.titolo.localeCompare(b.titolo),
  );
}

/** Il resoconto dei task pronto da incollare: per ognuno scopo, metodo e a che punto è. */
export function resoconto(task) {
  const righe = [];
  for (const t of task) {
    const chi = t.fonte === 'manager' ? t.codice : 'SBK';
    righe.push(`${chi} · ${t.titolo} [${t.stato}]`);
    righe.push(`  Scopo: ${t.scopo}`);
    righe.push(`  Metodo: ${t.metodo}`);
    righe.push(`  A che punto è: ${t.punto ? t.punto.testo : 'non ancora iniziato'}`);
    righe.push('');
  }
  return righe.join('\n').trimEnd();
}
