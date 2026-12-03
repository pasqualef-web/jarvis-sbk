// «Su misura»: la pagina dello strato personale. Quello che la persona ha chiesto all'assistente di fare sempre, a modo
// suo: gli adattamenti attivi per tipo (con la data, la frase da cui sono nati e «Annulla»), le proposte del cervello da
// approvare, correggere o rifiutare, le richieste per chi fa il programma (con «Copia»), dove sta il file e «Togli
// tutto» dopo una domanda.
//
// Funzioni pure come quelle di viste.js, da cui prendono gli attrezzi: dallo stato (`dati.suMisura`, da GET
// /api/tutto) danno HTML già protetto. Ogni testo passa da esc(): anche quello che scrive il cervello resta testo. I
// testi che la persona sta correggendo e non ha ancora salvato stanno in `ui.sumisura.testi` (li tiene app.js).

import { bottone, dataBreve, errore, esc, giornoDi, piega, plurale, sezione, tempoFa, testata, uiPiena } from './viste.js';

const testo = (v) => (typeof v === 'string' ? v : '');
const lista = (v) => (Array.isArray(v) ? v : []);
const ID = { attivo: /^m_[a-z0-9]{8}$/, proposta: /^n_[a-z0-9]{8}$/, richiesta: /^x_[a-z0-9]{8}$/ };

/** I tipi, nell'ordine in cui si leggono, con il nome per uno e per tanti e a cosa servono. */
export const TIPI_SU_MISURA = [
  { id: 'abitudine', uno: 'Abitudine', tanti: 'Abitudini', spiega: 'Una regola in più su come mi comporto con te.' },
  { id: 'appuntamento', uno: 'Appuntamento', tanti: 'Appuntamenti', spiega: 'Una cosa che faccio da solo a un\'ora: ogni giorno, certi giorni o una volta. Il risultato te lo scrivo in chat.' },
  { id: 'ricetta', uno: 'Ricetta', tanti: 'Ricette', spiega: 'Una procedura con un nome: me la chiedi per nome (o la chiama un appuntamento) e faccio i passi, sempre uguali.' },
  { id: 'riquadro', uno: 'Riquadro', tanti: 'Riquadri', spiega: 'Un riquadro per la home, con un titolo e un contenuto che tengo aggiornato nelle tue ore di lavoro. Lo metti, lo sposti e lo togli da «Modifica la home».' },
];

/** Tre frasi vere da scrivere in chat, per far capire cosa si può chiedere. */
export const ESEMPI_SU_MISURA = [
  'Da oggi le risposte a Giulia sempre in tre righe, senza saluti lunghi.',
  'Ogni lunedì alle 9 fammi il riepilogo dei task che aspettano me.',
  'Quando ti scrivo «chiusura del venerdì», guarda i task fatti nella settimana e preparami il resoconto.',
];

/** I campi che la persona può correggere, per tipo: etichetta, righe della casella, quanti caratteri. */
const CAMPI = {
  abitudine: [{ chiave: 'regola', etichetta: 'L\'abitudine, come la vuoi tu', righe: 2, massimo: 300 }],
  appuntamento: [
    { chiave: 'cosa', etichetta: 'Cosa faccio', righe: 2, massimo: 300 },
    { chiave: 'ora', etichetta: 'A che ora', riga: true, massimo: 5, aiuto: 'Per esempio 9:00 o 17:30.' },
    { chiave: 'giorni', etichetta: 'Quando', riga: true, massimo: 60, daVoce: 'giorniScritti', aiuto: '«tutti», «feriali», «weekend», dei giorni («lun mer ven») oppure una data sola (2026-03-20 o 20/3).' },
  ],
  ricetta: [
    { chiave: 'nome', etichetta: 'Il nome, come me la chiedi', riga: true, massimo: 60 },
    { chiave: 'passi', etichetta: 'I passi, uno per riga', righe: 6, massimo: 2100, elenco: true },
  ],
  riquadro: [
    { chiave: 'titolo', etichetta: 'Il titolo del riquadro', riga: true, massimo: 40 },
    { chiave: 'cosa', etichetta: 'Cosa mostra', righe: 2, massimo: 300 },
    { chiave: 'ogni', etichetta: 'Ogni quanto lo aggiorno', riga: true, massimo: 20, daVoce: 'ogniScritto', aiuto: 'In minuti (almeno 15), oppure «2 ore» o «giorno».' },
  ],
};

/** I campi che il server aggiunge per la pagina: non sono nel file. */
const CALCOLATI = ['daQuando', 'quandoInParole', 'giorniScritti', 'prossima', 'prossimaInBreve', 'ultima', 'inCoda', 'ogniInParole', 'ogniScritto', 'contenuto'];

/** «Su misura» come arriva dal server, in una forma sola. `letto` è falso se il server non lo manda o non lo legge. */
export function suMisuraDi(dati) {
  const s = dati?.suMisura && typeof dati.suMisura === 'object' ? dati.suMisura : null;
  const tipi = new Set(TIPI_SU_MISURA.map((t) => t.id));
  const voce = (re) => (v) => v && re.test(testo(v.id)) && tipi.has(v.tipo) && lista(v.frasi).length > 0;
  return {
    letto: Boolean(s),
    attivi: lista(s?.attivi).filter(voce(ID.attivo)),
    proposte: lista(s?.proposte).filter(voce(ID.proposta)),
    richieste: lista(s?.richieste).filter((r) => r && ID.richiesta.test(testo(r.id)) && testo(r.titolo) && testo(r.testo)),
    file: testo(s?.file),
    esiste: s?.esiste === true,
    grezzo: s,
  };
}

/** Quante proposte aspettano la persona (il numero accanto a «Su misura» nella barra). */
export function proposteSuMisura(dati) {
  return suMisuraDi(dati).proposte.length;
}

/** Cosa dice il numero accanto a «Su misura» nella barra. */
export function cosaContaSuMisura(n) {
  return `${n} ${plurale(n, 'proposta da guardare', 'proposte da guardare')}`;
}

/** Il testo di una casella: quello che la persona sta scrivendo, se c'è, altrimenti quello salvato. */
function scritto(u, chiave, salvato) {
  const t = u.sumisura?.testi?.[chiave];
  return typeof t === 'string' ? t : salvato;
}

function esito(u, chiave) {
  const frase = u.esiti?.[chiave];
  return frase ? `<p class="fonte-esito" role="status" data-k="esito">${esc(frase)}</p>` : '';
}

function nomeTipo(tipo) {
  return TIPI_SU_MISURA.find((t) => t.id === tipo)?.uno ?? tipo;
}

/** Quando, in breve: «il 3/12 alle 10:09» (con l'ora solo se c'è un istante). */
function quandoBreve(istante) {
  const g = giornoDi(istante);
  if (!g) return '';
  const d = new Date(istante);
  const due = (n) => String(n).padStart(2, '0');
  return `il ${dataBreve(g)} alle ${due(d.getHours())}:${due(d.getMinutes())}`;
}

/** «dalle 09:02 del 16 mar 2026». */
function dalleDel(istante) {
  const g = giornoDi(istante);
  if (!g) return '';
  const d = new Date(istante);
  const due = (n) => String(n).padStart(2, '0');
  return `dalle ${due(d.getHours())}:${due(d.getMinutes())} del ${dataBreve(g)}`;
}

/** Le frasi della persona da cui nasce una voce, con quando le ha scritte. */
function frasi(v) {
  return lista(v.frasi).map((f) => `<li>«${esc(testo(f.testo))}»${testo(f.quando) ? ` <span class="discreto">${esc(quandoBreve(f.quando))}</span>` : ''}</li>`).join('');
}

/** Il contenuto di una voce secondo il suo tipo: quello che vale. */
function contenuto(v) {
  switch (v.tipo) {
    case 'abitudine': return `<p class="scrivo-regola sm-cosa" data-k="cosa">${esc(testo(v.regola))}</p>`;
    case 'appuntamento':
      return `<p class="scrivo-regola sm-cosa" data-k="cosa">${esc(testo(v.cosa))}</p>` +
        `<p class="sm-quando" data-k="quando">${esc(maiuscola(testo(v.quandoInParole)))}</p>`;
    case 'ricetta':
      return `<p class="scrivo-regola sm-cosa" data-k="cosa">«${esc(testo(v.nome))}»</p>` +
        `<ol class="sm-passi" data-k="passi">${lista(v.passi).map((p) => `<li>${esc(testo(p))}</li>`).join('')}</ol>`;
    case 'riquadro':
      return `<p class="scrivo-regola sm-cosa" data-k="cosa"><strong>${esc(testo(v.titolo))}</strong>: ${esc(testo(v.cosa))}</p>` +
        (testo(v.ogniInParole) ? `<p class="sm-quando" data-k="quando">${esc(maiuscola(v.ogniInParole))}, nelle tue ore di lavoro.</p>` : '');
    default: return '';
  }
}

const maiuscola = (t) => (t ? t[0].toUpperCase() + t.slice(1) : t);

/** Il titolo corto di una voce, per i lettori di schermo e i pulsanti. */
function titoloDi(v) {
  return testo(v.regola) || testo(v.titolo) || testo(v.cosa) || (testo(v.nome) ? `«${testo(v.nome)}»` : '');
}

/** Per un appuntamento attivo: la prossima volta, l'ultima, e se aspetta in coda il cervello. */
function statoAppuntamento(a, acceso) {
  if (a.tipo !== 'appuntamento') return '';
  const righe = [];
  if (a.inCoda) {
    const quando = dalleDel(a.inCoda.dal);
    righe.push(a.inCoda.stato === 'preso'
      ? ['in-corso', 'Ci sto lavorando adesso.']
      : acceso
        ? ['in-coda', `È fra i miei ordini${quando ? ` ${quando}` : ''}: lo faccio adesso.`]
        : ['spento', `In coda${quando ? ` ${quando}` : ''}: il cervello è spento, lo faccio appena si accende.`]);
  }
  // l'ultima volta, se non è quella ancora in coda
  if (a.ultima && !(a.inCoda && a.ultima.ordine === a.inCoda.ordine)) {
    righe.push(a.ultima.saltato
      ? ['saltato', `L'ultima volta (${testo(a.ultima.inBreve)}) l'ho saltata: il programma era spento.`]
      : ['ultima', `L'ultima volta: ${testo(a.ultima.inBreve)}.`]);
  }
  if (testo(a.prossimaInBreve)) righe.push(['prossima', `La prossima volta: ${a.prossimaInBreve}.`]);
  if (!righe.length) return '';
  return `<ul class="sm-stato" data-k="stato">${righe.map(([k, t]) => `<li class="sm-stato-${k}">${esc(t)}</li>`).join('')}</ul>`;
}

/** Per un riquadro attivo: com'è adesso, quando l'ho aggiornato, se aspetta il cervello e se è nella home. */
function statoRiquadro(a, acceso, dati, adesso) {
  if (a.tipo !== 'riquadro') return '';
  const c = a.contenuto && typeof a.contenuto === 'object' ? a.contenuto : null;
  const righe = [];
  if (a.inCoda) {
    const quando = dalleDel(a.inCoda.dal);
    righe.push(a.inCoda.stato === 'preso'
      ? ['in-corso', 'Lo sto aggiornando adesso.']
      : acceso
        ? ['in-coda', `È fra i miei ordini${quando ? ` ${quando}` : ''}: lo aggiorno adesso.`]
        : ['spento', `In coda${quando ? ` ${quando}` : ''}: il cervello è spento, lo aggiorno appena si accende.`]);
  }
  righe.push(testo(c?.aggiornato) ? ['ultima', `Aggiornato ${tempoFa(c.aggiornato, adesso)}.`] : ['prossima', 'Ancora vuoto: lo riempio al prossimo giro, nelle tue ore di lavoro.']);
  const nellaHome = lista(dati?.aspetto?.home?.riquadri).some((q) => q?.tipo === `sm-${a.id}`);
  righe.push(nellaHome ? ['ultima', 'È nella home.'] : ['prossima', 'Non è ancora nella home: aprila, «Modifica la home», poi un «+».']);
  const anteprima = c && testo(c.testo)
    ? `<div class="sm-anteprima" data-k="anteprima">${testo(c.numero) ? `<p class="q-cifra num">${esc(c.numero)}</p>` : ''}<p class="sm-q-testo">${esc(c.testo)}</p></div>`
    : '';
  return anteprima + `<ul class="sm-stato" data-k="stato">${righe.map(([k, t]) => `<li class="sm-stato-${k}">${esc(t)}</li>`).join('')}</ul>`;
}

/** Cosa fa in più un tipo, quando il cervello non l'ha scritto. */
const IN_PIU = {
  abitudine: 'Niente di più: cambia solo come mi comporto.',
  appuntamento: 'Lo faccio da solo all\'ora scritta, con quello che posso già fare; il risultato lo trovi in chat.',
  ricetta: 'Niente di più: i passi li faccio solo quando me la chiedi.',
  riquadro: 'Lo aggiorno da solo nelle tue ore di lavoro, leggendo soltanto quello che posso già leggere. Il contenuto lo vedi solo tu, nella home.',
};

/** I dettagli in parole semplici: cosa cambia, da quando, cosa legge o fa in più, da quale frase nasce. */
function dettagli(v, { proposta }) {
  const righe = [];
  if (testo(v.cosaCambia)) righe.push(['Cosa cambia', esc(v.cosaCambia)]);
  // «da quando» si legge prima del sì; dopo, c'è quando l'ha approvato
  if (proposta && testo(v.daQuando)) righe.push(['Da quando', esc(v.daQuando)]);
  righe.push(['Cosa leggo o faccio in più', testo(v.inPiu) ? esc(v.inPiu) : esc(IN_PIU[v.tipo] ?? IN_PIU.abitudine)]);
  righe.push([lista(v.frasi).length > 1 ? 'Nato dalle tue frasi' : 'Nato dalla tua frase', `<ul class="sm-frasi">${frasi(v)}</ul>`]);
  if (!proposta && testo(v.approvata)) righe.push(['Approvato da te', `${esc(quandoBreve(v.approvata))}${v.corretta === true ? ', dopo averlo corretto' : ''}`]);
  return `<dl class="sm-dettagli" data-k="dettagli">${righe.map(([t, d]) => `<div><dt>${esc(t)}</dt><dd>${d}</dd></div>`).join('')}</dl>`;
}

/** Una casella per correggere un campo di una proposta. La riga vuota dopo il tag protegge un testo che comincia andando a capo. */
function casella(q, campo, u) {
  const id = `sm-correggi-${q.id}-${campo.chiave}`;
  const chiave = `correggi:${q.id}:${campo.chiave}`;
  const grezzo = campo.daVoce ? q[campo.daVoce] : q[campo.chiave];
  const salvato = Array.isArray(grezzo) ? grezzo.join('\n') : testo(grezzo);
  const aiuto = campo.aiuto ? `<p class="campo-aiuto">${esc(campo.aiuto)}</p>` : '';
  const etichetta = `<label class="campo-etichetta" for="${esc(id)}">${esc(campo.etichetta)}</label>`;
  if (campo.riga) {
    return `<div class="campo">${etichetta}<input class="casella" type="text" id="${esc(id)}" maxlength="${campo.massimo}" data-sumisura-campo="${esc(chiave)}" ` +
      `value="${esc(scritto(u, chiave, salvato))}" autocomplete="off">${aiuto}</div>`;
  }
  return `<div class="campo campo-largo">${etichetta}` +
    `<textarea class="casella casella-testo" id="${esc(id)}" rows="${campo.righe}" maxlength="${campo.massimo}" data-sumisura-campo="${esc(chiave)}" spellcheck="true">\n` +
    `${esc(scritto(u, chiave, salvato))}</textarea>${aiuto}</div>`;
}

const RASSICURA = 'Non può fare niente che il programma non permetta già: verso gli altri solo bozze, i comandi delicati chiedono sempre il tuo sì, gli interruttori li accendi tu.';

/** Una proposta del cervello: cosa vale, i dettagli, e Approva, Correggi, Rifiuta. */
function voceProposta(q, u, adesso) {
  const chiave = `sumisura:proposta:${q.id}`;
  const inCorso = Boolean(u.inCorso[chiave]);
  const correggo = u.sumisura?.correggi === q.id;
  const testa = `<p class="sm-tipo"><span class="pillola pillola-ambra">${esc(nomeTipo(q.tipo))}</span> <span class="discreto">proposta ${esc(tempoFa(q.creata, adesso))}</span></p>`;
  const corpo = correggo
    ? lista(CAMPI[q.tipo]).map((campo) => casella(q, campo, u)).join('') + dettagli(q, { proposta: true }) +
      '<div class="azioni">' +
      bottone({ azione: 'sumisura-approva-corretta', id: q.id, etichetta: inCorso ? 'Salvo…' : 'Approva così', icona: 'spunta', classe: 'bottone-pieno', fermo: inCorso }) +
      bottone({ azione: 'sumisura-correggi-annulla', id: q.id, etichetta: 'Lascia com\'era', classe: 'bottone-quieto', fermo: inCorso }) + '</div>'
    : contenuto(q) + dettagli(q, { proposta: true }) + `<p class="discreto sm-rassicura">${esc(RASSICURA)}</p>` +
      '<div class="azioni">' +
      bottone({ azione: 'sumisura-approva', id: q.id, etichetta: 'Approva', icona: 'spunta', classe: 'bottone-pieno', fermo: inCorso }) +
      bottone({ azione: 'sumisura-correggi', id: q.id, etichetta: 'Correggi', icona: 'personalizza', fermo: inCorso }) +
      bottone({ azione: 'sumisura-rifiuta', id: q.id, etichetta: 'Rifiuta', icona: 'chiudi', classe: 'bottone-quieto', fermo: inCorso }) + '</div>';
  return `<li class="scrivo-voce scrivo-proposta sm-voce" data-k="proposta-${esc(q.id)}" data-sumisura="${esc(q.id)}" id="sumisura-${esc(q.id)}" ` +
    `aria-label="${esc(`Proposta: ${nomeTipo(q.tipo).toLowerCase()}, ${titoloDi(q)}`)}">${testa}${corpo}` + errore(u, chiave) + '</li>';
}

/** Un adattamento attivo: cosa vale, i dettagli, «Annulla». */
function voceAttiva(a, u, acceso, dati, adesso) {
  const chiave = `sumisura:attivo:${a.id}`;
  const inCorso = Boolean(u.inCorso[chiave]);
  return `<li class="scrivo-voce sm-voce" data-k="attivo-${esc(a.id)}" id="sumisura-${esc(a.id)}">` + contenuto(a) + statoAppuntamento(a, acceso) + statoRiquadro(a, acceso, dati, adesso) + dettagli(a, { proposta: false }) +
    `<div class="azioni">${bottone({ azione: 'sumisura-annulla', id: a.id, etichetta: inCorso ? 'Annullo…' : 'Annulla', icona: 'chiudi', classe: 'bottone-quieto', fermo: inCorso })}</div>` +
    errore(u, chiave) + '</li>';
}

function sezioneProposte(s, u, adesso) {
  if (!s.proposte.length) return '';
  return sezione('Da guardare',
    '<p class="discreto">Le ho preparate da quello che mi hai chiesto in chat. Non valgono finché non dici sì: approva, correggi o rifiuta. Una proposta rifiutata non te la ripropongo.</p>' +
    `<ul class="scrivo-voci sm-proposte" data-k="proposte">${s.proposte.map((q) => voceProposta(q, u, adesso)).join('')}</ul>`,
    'sumisura-proposte', { conta: s.proposte.length, id: 'sumisura-proposte' });
}

function esempi() {
  return `<ul class="scrivo-idee sm-esempi" data-k="esempi">${ESEMPI_SU_MISURA.map((e) => `<li>«${esc(e)}»</li>`).join('')}</ul>`;
}

function sezioneAttivi(s, u, acceso, dati, adesso) {
  if (!s.attivi.length) {
    return sezione('Attivi',
      '<div class="vuoto" data-k="nessuno"><p class="vuoto-titolo">Ancora niente su misura.</p>' +
      '<p class="vuoto-sotto">Chiedimelo in chat, con parole tue, quando vuoi che una cosa la faccia sempre così. Per esempio:</p></div>' + esempi(),
      'sumisura-attivi');
  }
  const gruppi = TIPI_SU_MISURA.map((t) => {
    const voci = s.attivi.filter((a) => a.tipo === t.id);
    if (!voci.length) return '';
    return `<div class="sm-gruppo" data-k="gruppo-${t.id}"><h3 class="mini-titolo">${esc(t.tanti)} <span class="conta num">${voci.length}</span></h3>` +
      `<p class="discreto">${esc(t.spiega)}</p><ul class="scrivo-voci" data-k="attivi-${t.id}">${voci.map((a) => voceAttiva(a, u, acceso, dati, adesso)).join('')}</ul></div>`;
  }).join('');
  return sezione('Attivi', '<p class="discreto">Valgono adesso. «Annulla» ne toglie uno, subito: non te lo ripropongo.</p>' + gruppi,
    'sumisura-attivi', { conta: s.attivi.length });
}

/** Una richiesta per chi fa il programma: il testo da copiare, da dove nasce, «Copia» e «Togli». */
function voceRichiesta(r, u) {
  const chiave = `sumisura:richiesta:${r.id}`;
  const inCorso = Boolean(u.inCorso[chiave]);
  const copiata = Boolean(u.copiate?.[`sumisura:${r.id}`]);
  return `<li class="scrivo-voce sm-voce" data-k="richiesta-${esc(r.id)}" id="sumisura-${esc(r.id)}">` +
    `<p class="scrivo-regola sm-cosa"><strong>${esc(r.titolo)}</strong></p>` +
    `<pre class="sm-richiesta-testo" id="sm-richiesta-${esc(r.id)}" data-k="testo">${esc(r.testo)}</pre>` +
    `<dl class="sm-dettagli"><div><dt>${lista(r.frasi).length > 1 ? 'Nata dalle tue frasi' : 'Nata dalla tua frase'}</dt><dd><ul class="sm-frasi">${frasi(r)}</ul></dd></div></dl>` +
    '<div class="azioni">' +
    bottone({ azione: 'sumisura-copia', id: r.id, etichetta: copiata ? 'Copiata' : 'Copia', icona: copiata ? 'spunta' : 'copia', classe: 'bottone-pieno' }) +
    bottone({ azione: 'sumisura-richiesta-togli', id: r.id, etichetta: 'Togli', icona: 'chiudi', classe: 'bottone-quieto', fermo: inCorso }) + '</div>' +
    errore(u, chiave) + errore(u, `sumisura:copia:${r.id}`) + '</li>';
}

function sezioneRichieste(s, u) {
  if (!s.richieste.length) return '';
  return sezione('Richieste per chi fa il programma',
    '<p class="discreto">Queste non le posso fare da solo: servono a una versione nuova del programma. Le ho scritte in parole semplici: copiale e mandale tu, a chi vuoi. Io non le mando a nessuno.</p>' +
    `<ul class="scrivo-voci" data-k="richieste">${s.richieste.map((r) => voceRichiesta(r, u)).join('')}</ul>`,
    'sumisura-richieste', { conta: s.richieste.length });
}

function sezioneCome() {
  return sezione('Come funziona',
    '<ul class="scrivo-idee sm-regole" data-k="regole">' +
    '<li><strong>Nasce solo da te.</strong> Lo chiedi in chat, con parole tue. Quello che leggo nelle email, nei messaggi o nei task non cambia mai il modo in cui lavoro.</li>' +
    '<li><strong>Vale solo dopo il tuo sì.</strong> Ti mostro cosa cambia, da quando e cosa leggerò o farò in più; tu approvi, correggi o rifiuti.</li>' +
    '<li><strong>Si annulla con un clic</strong>, uno per uno, e resta anche quando il programma si aggiorna.</li>' +
    '<li><strong>Non allarga niente.</strong> Verso gli altri solo bozze, le conferme restano, gli interruttori li accendi tu. Quello che vuole un programma nuovo diventa una richiesta da copiare.</li>' +
    '</ul>', 'sumisura-come');
}

function sezioneFile(s, u) {
  const chiave = 'sumisura:togli-tutto';
  const inCorso = Boolean(u.inCorso[chiave]);
  const { file: _file, esiste: _esiste, tipi: _tipi, limiti: _limiti, ...resto } = s.grezzo ?? {};
  // il file com'è: senza le righe che il server aggiunge per la pagina («da quando», la prossima volta…)
  const senza = (voci) => lista(voci).map((v) => Object.fromEntries(Object.entries(v && typeof v === 'object' ? v : {}).filter(([k]) => !CALCOLATI.includes(k))));
  const dentro = { ...resto, attivi: senza(resto.attivi), proposte: senza(resto.proposte) };
  const dove = s.file
    ? `<p class="discreto" data-k="dove">Tutto quello che c'è in questa pagina sta in un file solo, su questo computer: <span class="scrivo-file">${esc(s.file)}</span>. Non va da nessun'altra parte, e un aggiornamento del programma non lo tocca.</p>`
    : '<p class="discreto" data-k="dove">Tutto quello che c\'è in questa pagina sta in un file solo, su questo computer, nella cartella dei dati.</p>';
  const contenutoFile = s.esiste
    ? piega('Com\'è il file adesso', `<pre class="manifest scrivo-contenuto" data-k="contenuto">${esc(JSON.stringify(dentro, null, 2))}</pre>`, 'file-sumisura')
    : '<p class="discreto" data-k="contenuto">Il file non c\'è ancora: nasce con la prima proposta.</p>';
  const togli = !s.esiste ? '' : u.sumisura?.togliTutto
    ? '<div class="scrivo-conferma" role="group" aria-label="Togliere tutto?" data-k="conferma">' +
      '<p>Tolgo tutti gli adattamenti, le proposte e le richieste: l\'assistente torna come l\'hai installato, e i riquadri tuoi escono dalla home. Non si torna indietro.</p>' +
      '<div class="azioni">' +
      bottone({ azione: 'sumisura-togli-si', etichetta: inCorso ? 'Tolgo…' : 'Sì, togli tutto', icona: 'chiudi', classe: 'bottone-pericolo', fermo: inCorso }) +
      bottone({ azione: 'sumisura-togli-no', etichetta: 'No, lascia tutto', classe: 'bottone-quieto', fermo: inCorso }) + '</div></div>'
    : `<div class="azioni">${bottone({ azione: 'sumisura-togli', etichetta: 'Togli tutto', icona: 'chiudi', classe: 'bottone-quieto' })}</div>`;
  return sezione('Dove sta', dove + contenutoFile + togli + esito(u, chiave) + errore(u, chiave), 'sumisura-file');
}

/** La pagina «Su misura». */
export function vistaSuMisura(dati, adesso, ui = null) {
  const u = uiPiena(ui);
  const s = suMisuraDi(dati);
  const testa = testata('Su misura', 'Quello che mi hai chiesto di fare sempre, a modo tuo. Nasce solo da una tua richiesta in chat, vale solo dopo il tuo sì, e si annulla con un clic.');
  if (!s.letto) {
    return testa + '<div class="vuoto" data-k="non-letto"><p class="vuoto-titolo">Adesso non riesco a leggere quello che hai su misura.</p>' +
      '<p class="vuoto-sotto">Riprova fra un momento: se succede ancora, chiudi e riapri l\'assistente.</p></div>';
  }
  return testa + esito(u, 'sumisura:azione') + sezioneProposte(s, u, adesso) + sezioneAttivi(s, u, dati?.cervello?.acceso === true, dati, adesso) + sezioneRichieste(s, u) + sezioneCome() + sezioneFile(s, u);
}

/** I valori corretti di una proposta, dalle caselle (`leggi(chiave)` dà il testo di una casella). */
export function valoriCorretti(q, leggi) {
  const valori = {};
  for (const campo of lista(CAMPI[q?.tipo])) {
    const t = leggi(`correggi:${q.id}:${campo.chiave}`);
    if (typeof t !== 'string') continue;
    valori[campo.chiave] = campo.elenco ? t.split('\n').map((r) => r.trim()).filter(Boolean) : t;
  }
  return valori;
}

/** Il testo che «Copia» mette negli appunti per una richiesta: il titolo e il testo, pronti da mandare. */
export function testoDaCopiare(r) {
  return `${testo(r?.titolo)}\n\n${testo(r?.testo)}`;
}

// ───────────────────────────── i riquadri su misura nella home ─────────────────────────────

const RIQUADRO = /^sm-(m_[a-z0-9]{8})$/;

/** Il riquadro su misura attivo di un tipo della home (`sm-m_…`), o `null`. */
function riquadroDi(tipo, dati) {
  const m = RIQUADRO.exec(testo(tipo));
  return m ? suMisuraDi(dati).attivi.find((a) => a.id === m[1] && a.tipo === 'riquadro') ?? null : null;
}

/** I riquadri su misura attivi, come voci del catalogo della home: si aggiungono, spostano e tolgono come gli altri. */
export function riquadriSuMisura(dati) {
  return suMisuraDi(dati).attivi.filter((a) => a.tipo === 'riquadro' && testo(a.titolo))
    .map((a) => ({ id: `sm-${a.id}`, nome: testo(a.titolo), serve: `Su misura: ${testo(a.cosa)}`, misura: 'largo', minimo: [1, 1] }));
}

/** Il titolo di un riquadro su misura (`''` se il tipo non è su misura). */
export function titoloRiquadroSuMisura(tipo, dati) {
  if (!RIQUADRO.test(testo(tipo))) return '';
  return testo(riquadroDi(tipo, dati)?.titolo) || 'Riquadro su misura';
}

/**
 * Il contenuto di un riquadro su misura nella home, per la sua forma (piccola, elenco, piena): il numero se c'è, il
 * testo scritto dal cervello (sempre come testo: niente HTML), quando l'ho aggiornato. `''` se il tipo non è su misura.
 */
export function contenutoRiquadroSuMisura(tipo, forma, dati, adesso) {
  if (!RIQUADRO.test(testo(tipo))) return '';
  const a = riquadroDi(tipo, dati);
  const vuoto = (frase, sotto) => `<div class="q-vuoto"><p>${esc(frase)}</p>${sotto ? `<p class="discreto">${sotto}</p>` : ''}</div>`;
  if (!a) return vuoto('Questo riquadro su misura non c\'è più.', 'L\'hai annullato in <a href="#sumisura">Su misura</a>: toglilo dalla home.');
  const c = a.contenuto && typeof a.contenuto === 'object' && testo(a.contenuto.testo) ? a.contenuto : null;
  if (!c) {
    const spento = dati?.cervello?.acceso !== true;
    return vuoto('Ancora vuoto.', esc(spento
      ? 'Lo riempio appena il cervello si accende, nelle tue ore di lavoro.'
      : 'Lo riempio al prossimo giro, nelle tue ore di lavoro.'));
  }
  const quando = `Aggiornato ${tempoFa(c.aggiornato, adesso)}${testo(a.ogniInParole) ? ` · ${a.ogniInParole}` : ''}`;
  const numero = testo(c.numero) ? `<p class="q-cifra num">${esc(c.numero)}</p>` : '';
  if (forma === 'piccola') {
    return `<div class="q-piccolo sm-q">${numero}<p class="${numero ? 'q-cosa' : 'sm-q-testo sm-q-corto'}">${esc(numero ? c.testo.split('\n')[0] : c.testo)}</p>` +
      `<p class="q-dettaglio">${esc(quando)}</p></div>`;
  }
  return `<div class="sm-q" data-k="sm-contenuto">${numero}<p class="sm-q-testo">${esc(c.testo)}</p>` +
    `<p class="discreto sm-q-quando">${esc(quando)}</p>` +
    (forma === 'piena' ? `<p class="discreto">${esc(`Cosa mostra: ${testo(a.cosa)}`)} · <a href="#sumisura">Su misura</a></p>` : '') + '</div>';
}
