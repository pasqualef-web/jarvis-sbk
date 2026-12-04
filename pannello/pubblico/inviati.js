// «Inviati da me»: i messaggi che l'assistente manda da solo in Automatico (lib/invii.mjs). Prima quelli che aspettano
// di partire, con il canale, a chi vanno, il testo intero, il perché, da dove nasce, i secondi che mancano e «Annulla»;
// poi quanti ne sono partiti oggi per canale rispetto al tetto; poi la storia (partiti, annullati, rimasti bozza con il
// perché), dalla più recente. Con i dati di esempio non c'è niente: lo dice, senza mostrare dati finti.
//
// Funzioni pure come quelle di viste.js, da cui prendono gli attrezzi: dallo stato (`dati.invii`, da GET /api/tutto)
// danno HTML già protetto. Il conto alla rovescia si calcola dai `secondi` del server e dall'ora della sua risposta
// (`dati.adesso`): app.js ridisegna la pagina ogni secondo mentre qualcosa aspetta. I clic (`azioneInviati`) vanno a
// POST /api/invii con gli attrezzi di app.js (`api` manda il token): qui non c'è rete propria. Un invio Slack porta
// `dove: { id, nome }` (TAPPA D): si legge «nome (ID)», o solo l'ID se il nome manca.

import { bottone, errore, esc, freniSpenti, oraMessaggio, plurale, sezione, testata, uiPiena } from './viste.js';

const testo = (v) => (typeof v === 'string' ? v : '');
const lista = (v) => (Array.isArray(v) ? v : []);
const finito = (v) => typeof v === 'number' && Number.isFinite(v);

const CANALI = [
  { id: 'slack', nome: 'Slack', a: 'Conversazione di Slack' },
  { id: 'posta', nome: 'Posta', a: 'A' },
  { id: 'commenti', nome: 'Commenti ai task', a: 'Sul task' },
];
const ID_INVIO = /^inv_[a-z0-9]{10}$/;
const STATI = new Set(['in-attesa', 'pronto', 'inviato', 'annullato', 'bozza']);

/** La conversazione di Slack di un invio, come la legge la persona: «nome (ID)», o solo l'ID se il nome manca. */
function doveDi(v) {
  const d = v.canale === 'slack' && v.dove && typeof v.dove === 'object' ? v.dove : null;
  if (!testo(d?.id)) return '';
  return testo(d.nome) ? `${d.nome} (${d.id})` : d.id;
}

function voceDi(v) {
  if (!v || typeof v !== 'object' || !ID_INVIO.test(testo(v.id)) || !STATI.has(v.stato)) return null;
  const canale = CANALI.find((c) => c.id === v.canale);
  const dove = doveDi(v);
  return {
    id: v.id,
    canale: canale?.id ?? testo(v.canale),
    nomeCanale: testo(v.nomeCanale) || canale?.nome || testo(v.canale),
    a: canale?.a ?? 'A',
    // su Slack la conversazione con il nome che le ha dato la persona («Dove posso mandare da solo»), se il server la dà
    destinatari: dove ? [dove] : lista(v.destinatari).filter((d) => testo(d)),
    testo: testo(v.testo),
    perche: testo(v.perche),
    origine: testo(v.origine?.descrizione),
    chiesto: testo(v.chiesto),
    inviato: testo(v.inviato),
    annullato: testo(v.annullato),
    stato: v.stato,
    bozza: testo(v.bozza),
    secondi: finito(v.secondi) ? Math.max(0, v.secondi) : null,
  };
}

/**
 * «Inviati da me» come arriva dal server, in una forma sola. `letto` è falso con i dati di esempio (lì gli invii non ci
 * sono, anche se il server mandasse qualcosa) o se il server adesso non li legge.
 */
export function inviatiDi(dati) {
  const vero = dati?.modo === 'vero';
  const i = vero && dati?.invii && typeof dati.invii === 'object' && !Array.isArray(dati.invii) ? dati.invii : null;
  const canali = lista(dati?.permessi?.invii?.canali);
  return {
    vero,
    letto: Boolean(i),
    automatico: i?.automatico === true,
    inAttesa: lista(i?.inAttesa).map(voceDi).filter(Boolean),
    storia: lista(i?.storia).map(voceDi).filter(Boolean),
    oggi: Object.fromEntries(CANALI.map((c) => [c.id, finito(i?.oggi?.[c.id]) ? i.oggi[c.id] : 0])),
    tetto: finito(i?.tetto) ? i.tetto : null,
    // i canali accesi, da «Cosa può fare»: `null` se il server non li manda
    accesi: canali.length ? new Set(canali.filter((c) => c?.acceso === true && c?.possibile === true).map((c) => c.id)) : null,
    // l'ora della risposta del server: i `secondi` contano da lì
    da: Date.parse(testo(dati?.adesso)),
  };
}

/** Quanti invii aspettano di partire adesso: app.js ridisegna ogni secondo solo se ce n'è almeno uno. */
export function inviiInAttesa(dati) {
  return inviatiDi(dati).inAttesa.length;
}

function millisecondi(istante) {
  if (istante instanceof Date) return istante.getTime();
  if (typeof istante === 'number') return istante;
  return Date.parse(testo(istante));
}

/** I secondi che mancano alla partenza, contati da adesso: quelli del server, meno il tempo passato dalla sua risposta. */
export function secondiCheMancano(voce, da, adesso) {
  if (!finito(voce?.secondi)) return null;
  const ora = millisecondi(adesso);
  if (!Number.isFinite(da) || !Number.isFinite(ora)) return voce.secondi;
  return Math.max(0, Math.ceil((da + voce.secondi * 1000 - ora) / 1000));
}

/** «1:05», «0:09», «60:00». */
export function contoAllaRovescia(secondi) {
  const s = Math.max(0, Math.floor(secondi));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function riga(etichetta, valore, chiave) {
  return valore ? `<p class="inviati-riga" data-k="${chiave}"><span class="inviati-cosa">${esc(etichetta)}:</span> ${esc(valore)}</p>` : '';
}

/** Il canale, a chi va, il testo intero, il perché e da dove nasce: le stesse righe in attesa e nella storia. */
function dettagli(v) {
  return riga(v.a, v.destinatari.join(', '), 'a') +
    `<p class="inviati-testo" data-k="testo">${esc(v.testo)}</p>` +
    riga('Perché', v.perche, 'perche') +
    riga('Nasce da', v.origine, 'origine');
}

/** Un invio che aspetta: quanto manca, e «Annulla» (vale anche a attesa finita, finché non è partito). */
function voceInAttesa(v, i, adesso, u) {
  const chiave = `inviati:annulla:${v.id}`;
  const inCorso = Boolean(u.inCorso[chiave]);
  const mancano = v.stato === 'in-attesa' ? secondiCheMancano(v, i.da, adesso) : null;
  const quando = v.stato === 'pronto'
    ? 'L\'attesa è finita: sta partendo.'
    : mancano === null ? 'Aspetta di partire.' : mancano > 0 ? `Parte tra ${contoAllaRovescia(mancano)}` : 'L\'attesa è finita: parte a momenti.';
  return `<li class="scrivo-voce inviati-voce inviati-in-attesa" data-k="invio-${esc(v.id)}">` +
    `<div class="inviati-testa"><span class="etichetta etichetta-canale">${esc(v.nomeCanale)}</span>` +
    `<span class="inviati-conto num" data-k="conto">${esc(quando)}</span></div>` +
    dettagli(v) +
    `<div class="azioni">${bottone({ azione: 'inviati-annulla', id: v.id, etichetta: inCorso ? 'Annullo…' : 'Annulla', icona: 'chiudi', fermo: inCorso })}</div>` +
    errore(u, chiave) + '</li>';
}

const STATO_STORIA = {
  inviato: ['inviato', 'etichetta-verde'],
  annullato: ['annullato da te', 'etichetta-contorno'],
  bozza: ['rimasto bozza', 'etichetta-provvisoria'],
};

/** Una voce della storia: com'è finita, quando, e per una bozza il perché. */
function voceStoria(v, adesso) {
  const [parole, classe] = STATO_STORIA[v.stato] ?? STATO_STORIA.bozza;
  const istante = v.stato === 'inviato' ? v.inviato : v.stato === 'annullato' ? v.annullato : v.chiesto;
  const quando = istante ? oraMessaggio(istante, adesso) : '';
  return `<li class="scrivo-voce inviati-voce inviati-${esc(v.stato)}" data-k="storia-${esc(v.id)}">` +
    `<div class="inviati-testa"><span class="etichetta etichetta-canale">${esc(v.nomeCanale)}</span>` +
    `<span class="etichetta ${classe}">${esc(parole)}</span>` +
    (quando ? `<span class="inviati-quando num">${esc(quando)}</span>` : '') + '</div>' +
    (v.stato === 'bozza' ? `<p class="inviati-perche-bozza" data-k="bozza">${esc(`Non è partito: ${v.bozza || 'è rimasto una bozza'}. Se vuoi, lo mandi tu.`)}</p>` : '') +
    dettagli(v) + '</li>';
}

function sezioneAttesa(i, adesso, u) {
  const corpo = i.inAttesa.length
    ? `<ul class="scrivo-voci" data-k="in-attesa">${i.inAttesa.map((v) => voceInAttesa(v, i, adesso, u)).join('')}</ul>`
    : '<p class="discreto" data-k="niente-in-attesa">Niente che aspetta. Quando chiedo di mandare un messaggio, lo vedi qui prima che parta.</p>';
  return sezione('Aspettano di partire', corpo +
    '<p class="discreto" data-k="pannello-spento">Con il pannello spento non parte niente: se lo spegni mentre un messaggio aspetta, l\'attesa riparte quando lo riapri.</p>',
  'inviati-attesa', { conta: i.inAttesa.length });
}

/** Quanti invii sono partiti oggi per canale, rispetto al tetto; quelli che aspettano contano già. */
function sezioneOggi(i, senzaFreni = false) {
  const righe = CANALI.map((c) => {
    const partiti = i.oggi[c.id];
    const aspettano = i.inAttesa.filter((v) => v.canale === c.id).length;
    const spento = i.accesi && !i.accesi.has(c.id);
    const numeri = i.tetto === null
      ? `${partiti} ${plurale(partiti, 'partito', 'partiti')}`
      : `${partiti} ${plurale(partiti, 'partito', 'partiti')} su ${i.tetto}`;
    return `<li class="inviati-oggi-voce" data-k="oggi-${c.id}"><span class="inviati-cosa">${esc(c.nome)}:</span> ` +
      `<span class="num">${esc(numeri)}</span>` +
      (aspettano ? `<span class="discreto">${esc(`, ${aspettano} ${plurale(aspettano, 'aspetta', 'aspettano')}`)}</span>` : '') +
      (spento ? `<span class="discreto"> · spento: ${senzaFreni ? 'niente invii automatici' : 'qui preparo solo bozze'}</span>` : '') + '</li>';
  }).join('');
  const tetto = i.tetto === null ? '' : `<p class="discreto" data-k="tetto">${esc(`Il tetto è di ${i.tetto} invii al giorno per canale, e conta anche quelli che aspettano. Oltre, il messaggio resta una bozza.`)}</p>`;
  return sezione('Oggi', `<ul class="inviati-oggi" data-k="oggi">${righe}</ul>${tetto}`, 'inviati-oggi');
}

function sezioneStoria(i, adesso) {
  const corpo = i.storia.length
    ? `<ul class="scrivo-voci" data-k="storia">${i.storia.map((v) => voceStoria(v, adesso)).join('')}</ul>`
    : '<p class="discreto" data-k="storia-vuota">Ancora niente: qui restano i messaggi partiti, quelli che hai annullato e quelli rimasti bozza, con il perché.</p>';
  return sezione('Partiti, annullati e bozze', corpo, 'inviati-storia', { conta: i.storia.length });
}

/** La pagina «Inviati da me». */
export function vistaInviati(dati, adesso, ui = null) {
  const u = uiPiena(ui);
  const i = inviatiDi(dati);
  const testa = testata('Inviati da me', 'I messaggi che mando da solo, in Automatico. Prima di partire aspettano qui, con il testo intero e «Annulla».');
  if (!i.vero) {
    return testa + '<div class="vuoto" data-k="non-vero"><p class="vuoto-titolo">L\'invio automatico c\'è solo con i tuoi dati veri.</p>' +
      '<p class="vuoto-sotto">Con i dati di esempio non mando niente a nessuno: preparo solo bozze.</p></div>';
  }
  if (!i.letto) {
    return testa + '<div class="vuoto" data-k="non-letto"><p class="vuoto-titolo">Adesso non riesco a leggere gli invii.</p>' +
      '<p class="vuoto-sotto">Riprova fra un momento: se succede ancora, chiudi e riapri l\'assistente.</p></div>';
  }
  const esitoPagina = testo(u.esiti?.inviati) ? `<p class="fonte-esito" role="status" data-k="esito">${esc(u.esiti.inviati)}</p>` : '';
  if (!i.automatico && !i.inAttesa.length && !i.storia.length) {
    const titolo = freniSpenti(dati) ? 'Sei su Manuale: niente invii automatici. In chat mando solo se me lo scrivi.' : 'Sei su Manuale: preparo le bozze e invii tu.';
    return testa + esitoPagina + `<div class="vuoto" data-k="manuale"><p class="vuoto-titolo">${titolo}</p>` +
      '<p class="vuoto-sotto">Per farmi mandare da solo ai tuoi colleghi, passa ad Automatico in <a href="#permessi">Cosa può fare</a>, «Come mando i messaggi».</p></div>';
  }
  let nota = '';
  if (!i.automatico) {
    nota = '<p class="nota-riga" data-k="nota-manuale">Sei su Manuale: da adesso non mando niente da solo. Qui sotto resta quello di prima. Si cambia in <a href="#permessi">Cosa può fare</a>.</p>';
  } else if (i.accesi && !i.accesi.size) {
    nota = '<p class="nota-riga" data-k="nota-nessun-canale">Sei su Automatico, ma nessun canale è acceso: finché non ne accendi uno in <a href="#permessi">Cosa può fare</a>, ' +
      (freniSpenti(dati) ? 'non mando niente in automatico.</p>' : 'preparo solo bozze.</p>');
  }
  return testa + esitoPagina + nota + sezioneAttesa(i, adesso, u) + sezioneOggi(i, freniSpenti(dati)) + sezioneStoria(i, adesso);
}

/**
 * I clic della pagina: «Annulla» su un invio che aspetta. Passa da POST /api/invii con gli attrezzi di app.js; la frase
 * del server va in cima alla pagina, l'errore accanto all'invio.
 * @param {string} azione il `data-azione` del pulsante (comincia per «inviati-»)
 * @param {Element} bersaglio il pulsante premuto
 * @param {{ stato: object, api: Function, esegui: Function }} a gli attrezzi di app.js
 */
export function azioneInviati(azione, bersaglio, { stato, api, esegui }) {
  const id = bersaglio?.dataset?.id || '';
  if (azione !== 'inviati-annulla' || !ID_INVIO.test(id)) return;
  delete stato.ui.esiti.inviati;
  esegui(`inviati:annulla:${id}`, async () => {
    const risposta = await api('/api/invii', { azione: 'annulla', id });
    if (risposta && typeof risposta.messaggio === 'string') stato.ui.esiti.inviati = risposta.messaggio;
  });
}
