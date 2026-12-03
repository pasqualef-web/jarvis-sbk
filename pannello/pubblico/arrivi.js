// «Il tuo SBK, il tuo Jarvis, i tuoi md» nella pagina Collega dell'assistente con i dati veri: portare dentro quello
// che la persona ha già (un SBK, un Jarvis o un altro orchestratore che usa con Claude Code, i suoi file .md) e tenerlo
// allineato, senza rifare tutto a mano.
//
// - La PORTA per il suo Claude (un server MCP sullo stesso computer): spenta di serie, si accende da qui. La scheda
//   mostra il comando pronto da copiare per Claude Code e come si toglie, e l'interruttore a parte «Può collegarmi le
//   fonti» (spento di serie anche a porta accesa).
// - IMPORTA I TUOI MD: si trascinano file o cartelle nella zona, oppure «Scegli». La pagina legge solo il TESTO dei
//   file (File.text()) e lo manda al pannello: non serve nessun permesso sul disco e il cervello non apre cartelle.
// - LA CASSETTA DEGLI ARRIVI: quello che è arrivato (dalla porta o dalla pagina) aspetta qui, diviso per origine, con
//   l'anteprima voce per voce. La persona sceglie «Tieni» (tutto o voce per voce) o «Scarta».
// - Quello che ha tenuto, per origine, con «Dimentica tutto quello che è arrivato da …»; il registro degli arrivi; i
//   connettori che l'altra parte ha mandato.
//
// Funzioni pure come quelle di viste.js, da cui prendono gli attrezzi: dallo stato (`dati.arrivi`, da GET /api/tutto,
// lib/arrivi/cassetta.mjs `arriviPerLaPagina`) danno HTML già protetto. Qui niente DOM e niente rete: i clic e la
// lettura dei file stanno in arrivi-azioni.js, che usa la rete di app.js.

import { bottone, errore, esc, icona, plurale, tempoFa } from './viste.js';

const testo = (v) => (typeof v === 'string' ? v : '');
const finito = (v) => typeof v === 'number' && Number.isFinite(v);
const lista = (v) => (Array.isArray(v) ? v : []);
const oggetto = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : null);

/** I limiti di base, se il server non li dice: gli stessi di lib/arrivi/cassetta.mjs. */
export const LIMITI_BASE = Object.freeze({ filePerVolta: 100, byteFile: 256 * 1024, bytePerVolta: 2 * 1024 * 1024, estensioni: ['.md', '.markdown', '.txt'] });

const TIPI = {
  persona: ['persona', 'persone'],
  fatto: ['fatto', 'fatti'],
  regola: ['regola', 'regole'],
  ricordo: ['ricordo', 'ricordi'],
  documento: ['documento', 'documenti'],
};
const ORDINE_CONTI = ['regole', 'ricordi', 'documenti', 'persone', 'fatti'];
const PAROLE_CONTI = { regole: TIPI.regola, ricordi: TIPI.ricordo, documenti: TIPI.documento, persone: TIPI.persona, fatti: TIPI.fatto };
const VIA = { porta: 'dalla porta', pagina: 'dalla pagina', configura: 'da «Configurati da solo»' };
const AZIONI_REGISTRO = { arrivo: 'arrivato', tieni: 'tenuto', scarta: 'scartato', dimentica: 'dimenticato', 'collega-fonte': 'fonte collegata', connettori: 'elenco dei connettori' };
const GESTITI = { slack: 'Slack', posta: 'la posta', calendario: 'il calendario', task: 'il task manager' };

/** Lo stato degli arrivi mandato dal server, oppure null (con i dati di esempio, o un server di prima). */
export function arriviDi(dati) {
  return oggetto(dati?.arrivi);
}

/** I limiti dell'importazione: quelli del server, completati con quelli di base. */
export function limitiDi(dati) {
  const l = oggetto(arriviDi(dati)?.limiti) ?? {};
  const intero = (v, base) => (Number.isInteger(v) && v > 0 ? v : base);
  const estensioni = lista(l.estensioni).filter((e) => typeof e === 'string' && /^\.[a-z0-9]{1,12}$/i.test(e)).map((e) => e.toLowerCase());
  return {
    filePerVolta: intero(l.filePerVolta, LIMITI_BASE.filePerVolta),
    byteFile: intero(l.byteFile, LIMITI_BASE.byteFile),
    bytePerVolta: intero(l.bytePerVolta, LIMITI_BASE.bytePerVolta),
    estensioni: estensioni.length ? estensioni : [...LIMITI_BASE.estensioni],
  };
}

/** Una grandezza in parole: «256 KB», «2 MB». */
export function grandezza(byte) {
  if (!finito(byte) || byte < 0) return '';
  if (byte >= 1024 * 1024) {
    const mb = byte / (1024 * 1024);
    return `${Number.isInteger(mb) ? mb : mb.toFixed(1).replace('.', ',')} MB`;
  }
  return `${Math.max(1, Math.round(byte / 1024))} KB`;
}

/** Un giorno corto, come lo scriverebbe una persona: «3/12». */
function giornoCorto(istante) {
  const d = new Date(istante);
  return Number.isNaN(d.getTime()) ? '' : `${d.getDate()}/${d.getMonth() + 1}`;
}

/** «34 regole, 12 ricordi e 3 documenti»: solo i numeri che ci sono, nell'ordine di sempre. Vuoto se non c'è niente. */
export function frasiConti(conti) {
  const c = oggetto(conti) ?? {};
  const pezzi = ORDINE_CONTI.filter((k) => finito(c[k]) && c[k] > 0).map((k) => `${c[k]} ${plurale(c[k], ...PAROLE_CONTI[k])}`);
  if (!pezzi.length) return '';
  return pezzi.length === 1 ? pezzi[0] : `${pezzi.slice(0, -1).join(', ')} e ${pezzi.at(-1)}`;
}

/** I comandi dei prompt della porta in Claude Code: quelli del server, altrimenti `/mcp__<nome>__<prompt>`. */
function promptDellaPorta(comando) {
  const dati = lista(comando?.prompt).filter((p) => oggetto(p) && testo(p.comando));
  if (dati.length) return dati.map((p) => ({ comando: testo(p.comando), cosa: testo(p.cosa) }));
  const nome = testo(comando?.nome) || 'assistente-ai';
  return [
    { comando: `/mcp__${nome}__sincronizza-sbk`, cosa: 'porta qui le persone e i fatti del tuo SBK' },
    { comando: `/mcp__${nome}__sincronizza-jarvis`, cosa: 'porta qui le regole, i ricordi e i passaggi del tuo Jarvis o del tuo orchestratore' },
    { comando: `/mcp__${nome}__manda-md`, cosa: 'mi manda i file .md di una cartella' },
  ];
}

// ───────────────────────────── la porta ─────────────────────────────

function bloccoPorta(a, adesso, u) {
  const p = oggetto(a.porta) ?? {};
  const acceso = p.acceso === true;
  const fermo = u?.inCorso?.arrivi === true;
  const testa = '<header class="diretta-testa"><h3 class="diretta-nome">La porta per il tuo Claude</h3>' +
    `<span class="etichetta${acceso ? ' etichetta-verde' : ''}" data-k="stato-porta">${acceso ? 'accesa' : 'spenta'}</span></header>`;
  let corpo = '<p class="diretta-serve">Se hai già un SBK, un Jarvis o un altro orchestratore che usi con Claude Code, il tuo Claude si collega qui: ' +
    'legge quello che so (persone, fatti, impegni e task) e mi manda persone, fatti e i tuoi md. Quello che manda aspetta nella cassetta qui sotto: decidi tu cosa tenere.</p>';
  if (!acceso) {
    corpo += '<p class="nota-riga" data-k="porta-spenta">È spenta: se il tuo Claude la chiama, sente solo che è spenta e dove si accende.</p>' +
      `<div class="azioni">${bottone({ azione: 'arrivi-porta-accendi', etichetta: fermo ? 'Accendo…' : 'Accendi la porta', icona: 'scintilla', classe: 'bottone-pieno', fermo })}</div>`;
  } else {
    corpo += `<p class="diretta-chi" data-k="porta-accesa">${icona('spunta')}<span>${esc(`Accesa${testo(p.dal) ? ` ${tempoFa(p.dal, adesso)}` : ''}.`)}</span></p>`;
    const c = oggetto(p.comando);
    if (c && testo(c.aggiungi)) {
      corpo += '<p class="benvenuto-sotto" data-k="porta-come">Per collegare il tuo Claude Code: apri il Terminale, incolla questo comando e premi Invio. Poi, in Claude Code, «/mcp» la mostra collegata.</p>' +
        `<pre class="manifest comando-claude" data-k="porta-comando">${esc(c.aggiungi)}</pre>` +
        `<div class="azioni">${bottone({ azione: 'arrivi-copia', etichetta: u?.copiate?.arriviAggiungi ? 'Copiato' : 'Copia il comando', icona: 'copia', dati: { cosa: 'aggiungi' } })}</div>` +
        '<p class="campo-aiuto" data-k="porta-prompt-titolo">Nel tuo Claude Code diventano tre comandi pronti:</p>' +
        `<ul class="arrivi-prompt" data-k="porta-prompt">${promptDellaPorta(c).map((x) => `<li><code>${esc(x.comando)}</code>${x.cosa ? ` <span class="discreto">${esc(x.cosa)}</span>` : ''}</li>`).join('')}</ul>` +
        '<p class="campo-aiuto">Dalla sua parte il tuo Claude fa solo letture: non invia e non cambia niente fuori.</p>';
      if (testo(c.togli)) {
        corpo += '<p class="campo-aiuto" data-k="porta-togli-come">Per toglierla dal tuo Claude Code:</p>' +
          `<pre class="manifest comando-claude" data-k="porta-togli">${esc(c.togli)}</pre>` +
          `<div class="azioni">${bottone({ azione: 'arrivi-copia', etichetta: u?.copiate?.arriviTogli ? 'Copiato' : 'Copia', icona: 'copia', classe: 'bottone-quieto', dati: { cosa: 'togli' } })}</div>`;
      }
    } else {
      corpo += '<p class="nota-riga" data-k="porta-senza-comando">Il comando per Claude Code lo preparo nell\'assistente installato, con i percorsi veri dell\'app.</p>';
    }
    // l'interruttore a parte: collegare le fonti dicendo DOVE sta la chiave, mai il valore
    const fonti = p.fonti === true;
    corpo += '<div class="arrivi-fonti" data-k="porta-fonti">' +
      `<p class="diretta-chi">${fonti ? icona('spunta') : ''}<span><strong>Può collegarmi le fonti:</strong> ${fonti ? `acceso${testo(p.fontiDal) ? ` ${esc(tempoFa(p.fontiDal, adesso))}` : ''}` : 'spento'}.</span></p>` +
      '<p class="campo-aiuto">Acceso, il tuo Claude può dirmi DOVE sta la chiave di una fonte (un file .env e il nome della variabile, oppure gh già collegato): ' +
      'la leggo io, la provo in sola lettura e gli rispondo solo «collegata» o l\'errore. Il valore non passa mai da Claude. La fonte compare in Collega con le altre, e si scollega da lì.</p>' +
      `<div class="azioni">${fonti
        ? bottone({ azione: 'arrivi-fonti-spegni', etichetta: 'Spegni', classe: 'bottone-quieto', fermo })
        : bottone({ azione: 'arrivi-fonti-accendi', etichetta: 'Accendi', fermo })}</div></div>` +
      tieniSempreDellaPorta(p, adesso, u, fermo) +
      `<div class="azioni">${bottone({ azione: 'arrivi-porta-spegni', etichetta: fermo ? 'Spengo…' : 'Spegni la porta', icona: 'spegni', classe: 'bottone-quieto', fermo })}</div>`;
  }
  corpo += '<p class="campo-aiuto" data-k="porta-onesto">Solo sullo stesso computer: il tuo Claude deve stare su questo Mac. Lo scambio fra due computer non c\'è. ' +
    'La porta non dà mai configurazione, chiavi, chat, ordini o permessi, non cambia gli interruttori e non dà ordini al cervello.</p>';
  return `<article class="diretta diretta-arrivi" data-k="arrivi-porta" id="arrivi-porta">${testa}${corpo}</article>`;
}

// ───────────────────────────── importa i tuoi md ─────────────────────────────

function bloccoImporta(dati, u) {
  const l = limitiDi(dati);
  const fermo = u?.inCorso?.arrivi === true;
  const accetta = [...l.estensioni, 'text/markdown', 'text/plain'].join(',');
  const testa = '<header class="diretta-testa"><h3 class="diretta-nome">Importa i tuoi md</h3></header>';
  const estensioni = l.estensioni.join(', ');
  const corpo = '<p class="diretta-serve">Le tue regole e la tua memoria in file .md (quelle di Claude Code, di un Jarvis, di un orchestratore): trascinale qui, file o cartelle intere, oppure sceglile. ' +
    'Leggo solo il testo dei file: non serve nessun permesso sul disco e il cervello non apre le tue cartelle.</p>' +
    `<div class="arrivi-zona${fermo ? ' arrivi-zona-ferma' : ''}" data-arrivi-zona data-k="arrivi-zona">` +
    `<p class="arrivi-zona-titolo">${fermo ? 'Leggo i file…' : 'Trascina qui file o cartelle'}</p>` +
    `<p class="discreto">${esc(`Solo testo (${estensioni}): fino a ${l.filePerVolta} file per volta, ${grandezza(l.byteFile)} l'uno, ${grandezza(l.bytePerVolta)} in tutto.`)}</p></div>` +
    '<div class="azioni" data-k="arrivi-scegli">' +
    `<input type="file" class="solo-lettori casella-file" id="arrivi-file" multiple accept="${esc(accetta)}" data-azione-file="arrivi-file" data-arrivi-input="file"${fermo ? ' disabled' : ''}>` +
    `<input type="file" class="solo-lettori casella-file" id="arrivi-cartella" webkitdirectory multiple data-azione-file="arrivi-file" data-arrivi-input="cartella"${fermo ? ' disabled' : ''}>` +
    bottone({ azione: 'arrivi-scegli-file', etichetta: 'Scegli i file', icona: 'apri', fermo }) +
    bottone({ azione: 'arrivi-scegli-cartella', etichetta: 'Scegli una cartella', classe: 'bottone-quieto', fermo }) + '</div>' +
    '<ul class="campo-aiuto arrivi-come" data-k="arrivi-come">' +
    '<li>La memoria di Claude Code (un file per ricordo) diventa un ricordo per file; MEMORY.md è solo l\'indice e lo salto.</li>' +
    '<li>CLAUDE.md e simili diventano regole, una per punto, con la sezione da cui vengono.</li>' +
    '<li>Tutto il resto diventa un documento in «I tuoi documenti», che il cervello può cercare e leggere.</li>' +
    '<li>Prima di salvare tolgo quello che ha la forma di una chiave o di una password, e ti dico quante.</li>' +
    '<li>Le regole non allargano mai quello che posso fare: invii, file, task e disco restano quelli di «Cosa può fare».</li></ul>' +
    '<p class="campo-aiuto">Prima di tenere niente vedi l\'anteprima qui sotto e togli quello che non vuoi.</p>';
  const esito = testo(u?.esiti?.arrivi);
  return `<article class="diretta diretta-arrivi-md" data-k="arrivi-importa" id="arrivi-importa" data-arrivi>${testa}${corpo}` +
    (esito ? `<p class="fonte-esito" role="status" data-k="esito-arrivi">${esc(esito)}</p>` : '') + errore(u ?? { errori: {} }, 'arrivi') + '</article>';
}

// ───────────────────────────── la cassetta ─────────────────────────────

/** Le voci tolte dalla persona nell'anteprima (stato della pagina): un Set di id. */
function toltiDi(u) {
  const t = u?.arriviTolti;
  if (t && typeof t.has === 'function') return t;
  return new Set(Array.isArray(t) ? t : []);
}

function rigaVoce(v, origine, tolti, fermo) {
  const tipo = TIPI[v?.tipo]?.[0] ?? 'voce';
  const titolo = testo(v?.titolo) || '(senza titolo)';
  const sotto = [testo(v?.sotto), v?.aggiornata === true ? 'cambiata da quella che hai già' : ''].filter(Boolean).join(' · ');
  if (testo(v?.bloccata)) {
    return `<li class="arrivi-voce arrivi-bloccata" data-k="v-${esc(testo(v.id))}"><span class="arrivi-tipo">${esc(tipo)}</span>` +
      `<span class="arrivi-testo"><s>${esc(titolo)}</s><span class="discreto">${esc(`Barrata finché non la leggi: ${v.bloccata}`)}</span></span>` +
      // la persona la può sbloccare dopo averla letta: poi la tiene o la scarta come le altre
      bottone({ azione: 'arrivi-sblocca', etichetta: 'L\'ho letta, sblocca', classe: 'bottone-quieto', dati: { origine, voce: testo(v.id) }, fermo }) + '</li>';
  }
  const id = testo(v?.id);
  const tenuta = !tolti.has(id);
  return `<li class="arrivi-voce" data-k="v-${esc(id)}"><label class="arrivi-scelta">` +
    `<input type="checkbox" data-azione="arrivi-togli" data-origine="${esc(origine)}" data-voce="${esc(id)}"${tenuta ? ' checked' : ''}${fermo ? ' disabled' : ''}>` +
    `<span class="arrivi-tipo">${esc(tipo)}</span><span class="arrivi-testo"><span class="memoria-titolo">${esc(titolo)}</span>` +
    (sotto ? `<span class="discreto">${esc(sotto)}</span>` : '') + '</span></label></li>';
}

/** La frase onesta sulle regole portate: accanto a «Tieni» e a «tieni sempre». */
export const AIUTO_REGOLE = 'Le regole che porti non mi danno mai permessi: cosa posso fare lo decidi solo in «Cosa può fare». Quelle che parlano di mandare, pubblicare, pagare, cancellare o eseguire te le mostro barrate finché non le leggi: è un aiuto a non perderle, non un controllo completo.';

/** «Tieni sempre»: uno solo per tutta la porta, spento di serie, acceso con un passo in più. */
function tieniSempreDellaPorta(p, adesso, u, fermo) {
  const acceso = p?.tieniSempre === true;
  const chiede = u?.arriviSempreChiedi === true && !acceso;
  let azioni;
  if (acceso) azioni = bottone({ azione: 'arrivi-sempre-spegni', etichetta: 'Spegni', classe: 'bottone-quieto', fermo });
  else if (chiede) {
    azioni = bottone({ azione: 'arrivi-sempre-accendi', etichetta: 'Sì, accendi', classe: 'bottone-pieno', fermo }) +
      bottone({ azione: 'arrivi-sempre-annulla', etichetta: 'Annulla', classe: 'bottone-quieto' });
  } else azioni = bottone({ azione: 'arrivi-sempre-chiedi', etichetta: 'Accendi', classe: 'bottone-quieto', fermo });
  return '<div class="arrivi-sempre" data-k="porta-sempre">' +
    `<p class="diretta-chi">${acceso ? icona('spunta') : ''}<span><strong>Tieni sempre quello che arriva dal tuo Claude Code:</strong> ${acceso ? `acceso${testo(p.tieniSempreDal) ? ` ${esc(tempoFa(p.tieniSempreDal, adesso))}` : ''}` : 'spento'}.</span></p>` +
    '<p class="campo-aiuto">Acceso, tutto quello che arriva dal tuo Claude Code (con il comando copiato da qui) entra nella mia memoria senza passare da te: persone, fatti e documenti. Le regole e i ricordi restano sempre da leggere, e aspettano il tuo «Tieni». Chi chiama la porta senza quel comando aspetta comunque.</p>' +
    `<p class="campo-aiuto" data-k="aiuto-regole-sempre">${esc(AIUTO_REGOLE)}</p>` +
    (chiede ? '<p class="nota-riga" data-k="porta-sempre-chiedi">Sei sicuro? Da adesso non vedi più prima persone, fatti e documenti che arrivano dal tuo Claude Code: li trovi in «La tua memoria» e nel registro.</p>' : '') +
    `<div class="azioni">${azioni}</div></div>`;
}

function origineInArrivo(o, adesso, u) {
  const id = testo(o?.id);
  const fermo = u?.inCorso?.arrivi === true;
  const tolti = toltiDi(u);
  const voci = lista(o?.voci);
  const conti = oggetto(o?.conti) ?? {};
  const bloccate = finito(conti.bloccate) ? conti.bloccate : voci.filter((v) => testo(v?.bloccata)).length;
  const trovato = frasiConti(conti);
  const da = [testo(o?.nome) ? `«${o.nome.trim()}»` : 'un programma', VIA[o?.via] ?? '', testo(o?.programma) ? `(${o.programma})` : ''].filter(Boolean).join(' ');
  const scelte = voci.filter((v) => !testo(v?.bloccata) && testo(v?.id));
  const toltiQui = scelte.filter((v) => tolti.has(v.id)).length;
  const daTenere = scelte.length - toltiQui;
  const altre = finito(o?.altre) && o.altre > 0 ? o.altre : 0;
  let corpo = `<header class="arrivi-testa"><h4>${esc(`Da ${da}`)}</h4>` +
    (testo(o?.ultima) ? `<span class="discreto">${esc(`arrivato ${tempoFa(o.ultima, adesso)}`)}</span>` : '') + '</header>' +
    `<p class="diretta-chi" data-k="trovato">${esc(trovato ? `Ho trovato ${trovato}.` : 'Non c\'è niente da tenere.')}</p>`;
  if (bloccate) {
    corpo += `<p class="nota-riga" data-k="bloccate">${esc(`${plurale(bloccate, '1 voce parla', `${bloccate} voci parlano`)} di mandare, pubblicare, pagare, cancellare o eseguire: te ${plurale(bloccate, 'la', 'le')} mostro barrat${plurale(bloccate, 'a', 'e')} finché non ${plurale(bloccate, 'la', 'le')} leggi. Gli interruttori li accendi solo tu, in «Cosa può fare».`)}</p>`;
  }
  if (voci.length) {
    corpo += `<ul class="arrivi-voci" data-k="voci">${voci.map((v) => rigaVoce(v, id, tolti, fermo)).join('')}</ul>`;
    if (altre) corpo += `<p class="discreto" data-k="altre">${esc(`E ${plurale(altre, 'un\'altra voce', `altre ${altre} voci`)} che qui non mostro: con «Tieni tutto» o «Scarta» vale anche per ${plurale(altre, 'lei', 'loro')}${toltiQui ? '; se togli qualcosa, quelle restano qui' : ''}.`)}</p>`;
  }
  const tieni = toltiQui ? `Tieni le ${daTenere} scelte` : 'Tieni tutto';
  corpo += '<div class="azioni" data-k="azioni-origine">' +
    bottone({ azione: 'arrivi-tieni', etichetta: tieni, icona: 'spunta', classe: 'bottone-pieno', dati: { origine: id }, fermo: fermo || (scelte.length > 0 && daTenere === 0) || (!scelte.length && !altre) }) +
    bottone({ azione: 'arrivi-scarta', etichetta: 'Scarta tutto', classe: 'bottone-quieto', dati: { origine: id }, fermo }) + '</div>' +
    `<p class="campo-aiuto" data-k="aiuto-regole">${esc(AIUTO_REGOLE)}</p>`;
  return `<article class="arrivi-origine" data-k="arrivi-o-${esc(id)}">${corpo}</article>`;
}

function origineTenuta(o, adesso, u) {
  const id = testo(o?.id);
  const fermo = u?.inCorso?.arrivi === true;
  const nome = testo(o?.nome) ? `«${o.nome.trim()}»` : 'un programma';
  const conti = frasiConti(o?.conti);
  const chiedi = testo(u?.arriviDimentica) === id;
  const azioni = chiedi
    ? `<p class="nota-riga" data-k="conferma-dimentica">${esc(`Sicuro? Tolgo tutto quello che è arrivato da ${nome}: dalla memoria, dai documenti e, alla prossima preparazione, dai dati di SBK. Non si torna indietro.`)}</p>` +
      `<div class="azioni">${bottone({ azione: 'arrivi-dimentica', etichetta: 'Sì, dimentica', classe: 'bottone-pieno', dati: { origine: id }, fermo })}${bottone({ azione: 'arrivi-annulla', etichetta: 'Annulla', classe: 'bottone-quieto' })}</div>`
    : `<div class="azioni">${bottone({ azione: 'arrivi-chiedi-dimentica', etichetta: `Dimentica tutto quello che è arrivato da ${nome}`, icona: 'chiudi', classe: 'bottone-quieto', dati: { origine: id }, fermo })}</div>`;
  return `<li class="arrivi-tenuta" data-k="t-${esc(id)}"><p><span class="memoria-titolo">${esc(`Da ${nome} ${VIA[o?.via] ?? ''}`.trim())}</span>` +
    `<span class="discreto">${esc([conti, testo(o?.ultima) ? `l'ultima volta ${tempoFa(o.ultima, adesso)}` : ''].filter(Boolean).join(' · '))}</span></p>${azioni}</li>`;
}

function bloccoRegistro(a, adesso) {
  const righe = lista(a.registro).slice(0, 20).map((r) => {
    const quante = frasiConti(r?.quante);
    const extra = [
      finito(r?.segretiTolti) && r.segretiTolti > 0 ? `${plurale(r.segretiTolti, 'tolto 1 segreto', `tolti ${r.segretiTolti} segreti`)}` : '',
      finito(r?.scartate) && r.scartate > 0 ? `${r.scartate} ${plurale(r.scartate, 'voce scartata', 'voci scartate')}` : '',
      testo(r?.esito),
    ].filter(Boolean).join(', ');
    const cosa = AZIONI_REGISTRO[r?.azione] ?? testo(r?.azione);
    const riga = [`${testo(r?.nome) || 'un programma'}${VIA[r?.via] ? ` ${VIA[r.via]}` : ''}`, [cosa, quante].filter(Boolean).join(': '), extra].filter(Boolean).join(' · ');
    return `<li><span class="discreto">${esc(testo(r?.quando) ? tempoFa(r.quando, adesso) : '')}</span> ${esc(riga)}</li>`;
  }).join('');
  if (!righe) return '';
  return '<details class="piega piega-arrivi-registro" data-k="arrivi-registro"><summary>Il registro degli arrivi</summary>' +
    `<p class="campo-aiuto">Quando, da chi e quanti: mai i testi, mai le chiavi.</p><ul class="arrivi-registro">${righe}</ul></details>`;
}

function bloccoConnettori(a) {
  const tutti = lista(a.connettori).filter((c) => oggetto(c) && testo(c.nome));
  if (!tutti.length) return '';
  const gestiti = tutti.filter((c) => GESTITI[c.gestito]);
  const altri = tutti.filter((c) => !GESTITI[c.gestito]);
  const riga = (c) => `<li data-k="c-${esc(testo(c.nome))}"><span class="memoria-titolo">${esc(testo(c.nome))}</span>` +
    `<span class="discreto">${esc([testo(c.origine) ? `da ${c.origine}` : '', testo(c.tipo), testo(c.indirizzo)].filter(Boolean).join(' · '))}</span>` +
    (GESTITI[c.gestito] ? ` <a href="#collega" data-k="collega-${esc(c.gestito)}">${esc(`Collega ${GESTITI[c.gestito]} «con Claude»`)}</a>` : '') + '</li>';
  return '<div class="arrivi-connettori" data-k="arrivi-connettori"><h4>I connettori del tuo Claude</h4>' +
    '<p class="campo-aiuto">Il tuo Claude mi ha mandato l\'elenco dei suoi connettori: solo nomi e indirizzi, mai chiavi. Quelli che so usare li colleghi tu, uno per uno, dalla loro scheda qui in Collega (passano dal browser); nessun connettore nuovo lo do al cervello da solo.</p>' +
    (gestiti.length ? `<ul class="memoria-elenco" data-k="connettori-gestiti">${gestiti.map(riga).join('')}</ul>` : '') +
    (altri.length ? `<p class="discreto">Non ancora gestiti:</p><ul class="memoria-elenco" data-k="connettori-altri">${altri.map(riga).join('')}</ul>` : '') + '</div>';
}

function bloccoCassetta(a, adesso, u) {
  const inArrivo = lista(a.inArrivo).filter((o) => oggetto(o) && testo(o.id));
  const tenuti = lista(a.tenuti).filter((o) => oggetto(o) && testo(o.id));
  const testa = '<header class="diretta-testa"><h3 class="diretta-nome">La cassetta degli arrivi</h3>' +
    (inArrivo.length ? `<span class="etichetta etichetta-verde" data-k="stato-cassetta">${esc(plurale(inArrivo.length, '1 da guardare', `${inArrivo.length} da guardare`))}</span>` : '') + '</header>';
  let corpo = '<p class="diretta-serve">Quello che arriva dalla porta o dalla pagina aspetta qui: niente entra nella memoria finché non premi «Tieni». ' +
    'Quello che tieni porta scritto da dove è arrivato e si può cancellare.</p>';
  if (!inArrivo.length && !tenuti.length) {
    corpo += '<p class="nota-riga" data-k="cassetta-vuota">La cassetta è vuota. Si riempie quando importi i tuoi md qui sopra, oppure quando il tuo Claude manda qualcosa dalla porta.</p>';
  }
  corpo += inArrivo.map((o) => origineInArrivo(o, adesso, u)).join('');
  if (tenuti.length) {
    corpo += '<div class="arrivi-tenuti" data-k="arrivi-tenuti"><h4>Quello che hai tenuto</h4>' +
      '<p class="campo-aiuto">Regole e ricordi li vedi, uno per uno, in <a href="#memoria">La tua memoria</a>; persone e fatti entrano in SBK alla prossima preparazione, accanto a quello che ho imparato dalle tue fonti, senza cambiarlo.</p>' +
      `<ul class="memoria-elenco">${tenuti.map((o) => origineTenuta(o, adesso, u)).join('')}</ul></div>`;
  }
  corpo += bloccoConnettori(a) + bloccoRegistro(a, adesso);
  return `<article class="diretta diretta-cassetta" data-k="arrivi-cassetta" id="arrivi-cassetta">${testa}${corpo}</article>`;
}

/**
 * La scheda «Il tuo SBK, il tuo Jarvis, i tuoi md» in Collega: la porta, l'importazione dei md e la cassetta degli
 * arrivi. Vuota se il server non manda gli arrivi (dati di esempio).
 */
export function schedaArrivi(dati, adesso, u) {
  const a = arriviDi(dati);
  if (!a) return '';
  return '<p class="discreto" data-k="arrivi-intro">Chi installa l\'assistente spesso non parte da zero: qui porti dentro quello che hai già e lo tieni allineato.</p>' +
    bloccoPorta(a, adesso, u) + bloccoImporta(dati, u) + bloccoCassetta(a, adesso, u);
}

// ───────────────────────────── in «La tua memoria» ─────────────────────────────

/** «arrivato dal tuo SBK il 3/12», «importato da CLAUDE.md il 3/12». */
function daDove(v) {
  const giorno = giornoCorto(v?.tenuta);
  const quando = giorno ? ` il ${giorno}` : '';
  const file = testo(v?.file);
  if (v?.via === 'pagina' && file) return `importato da ${file.split('/').pop()}${quando}`;
  return `arrivato da ${testo(v?.nomeOrigine) ? `«${v.nomeOrigine.trim()}»` : 'un programma'}${quando}`;
}

/**
 * Le regole, i ricordi e i documenti che la persona ha portato e tenuto, per «La tua memoria»: ognuno con la sua
 * origine e «Dimentica». Vuoto se non ce ne sono (o con i dati di esempio).
 */
export function bloccoTenuti(dati, adesso, u) {
  const a = arriviDi(dati);
  if (!a) return '';
  const voci = lista(a.tenutiVoci).filter((v) => oggetto(v) && testo(v.id) && ['regola', 'ricordo', 'documento'].includes(v.tipo));
  if (!voci.length) return '';
  const fermo = u?.inCorso?.arrivi === true;
  const voce = (v) => `<li class="memoria-voce" data-k="p-${esc(v.id)}"><span class="memoria-testo"><span class="memoria-titolo">${esc(testo(v.titolo) || '(senza titolo)')}</span>` +
    `<span class="discreto">${esc([testo(v.sotto), daDove(v)].filter(Boolean).join(' · '))}</span></span>` +
    `<button type="button" class="bottone bottone-quieto" data-azione="arrivi-dimentica-voce" data-id="${esc(v.id)}"${fermo ? ' disabled' : ''}>Dimentica</button></li>`;
  const gruppo = (tipo, titolo, spiega) => {
    const qui = voci.filter((v) => v.tipo === tipo);
    if (!qui.length) return '';
    return `<section class="sezione sez-portati-${tipo}" data-k="portati-${tipo}"><h2 class="titolo-sezione">${esc(titolo)} <span class="conta num">${qui.length}</span></h2>` +
      `<p class="discreto">${esc(spiega)}</p><ul class="memoria-elenco">${qui.map(voce).join('')}</ul></section>`;
  };
  return '<div class="portati" data-k="portati">' +
    gruppo('regola', 'Le regole che hai portato', 'Come vuoi che lavori, dai tuoi md. Sono preferenze: non accendono niente, gli interruttori restano quelli di «Cosa può fare».') +
    gruppo('ricordo', 'I ricordi che hai portato', 'Quello che il tuo Claude sapeva di te, dei tuoi progetti e di come lavori.') +
    gruppo('documento', 'I tuoi documenti', 'Il cervello li può cercare e leggere, solo in lettura.') +
    `<p class="discreto" data-k="portati-origini">Per togliere tutto quello che è arrivato da un posto: <a href="#collega">Collega</a>, «La cassetta degli arrivi».</p>` +
    errore(u ?? { errori: {} }, 'arrivi') + '</div>';
}

/** Nella scheda di una fonte in Collega: chi l'ha collegata e quando («Collegata da Jarvis di Anna 5 minuti fa»). */
export function rigaCollegataDa(id, dati, adesso) {
  const f = oggetto(oggetto(arriviDi(dati)?.fontiDa)?.[id]);
  if (!f) return '';
  return `<p class="discreto" data-k="collegata-da">${esc(`Collegata da ${testo(f.nome) || 'un programma'}${testo(f.quando) ? ` ${tempoFa(f.quando, adesso)}` : ''}: si scollega da qui, come le altre.`)}</p>`;
}

// ───────────────────────────── leggere i file ─────────────────────────────

/** L'estensione di un nome di file, in minuscolo, con il punto («.md»), oppure ''. */
function estensioneDi(nome) {
  const m = /(\.[a-z0-9]{1,12})$/i.exec(String(nome ?? ''));
  return m ? m[1].toLowerCase() : '';
}

/**
 * Quali file si leggono e quali si saltano, prima di leggerli: estensione, grandezza, quanti e quanto in tutto.
 * Funzione pura: `elenco` sono `{ percorso, byte }`.
 * @returns {{ presi: number[], saltati: { percorso: string, motivo: string }[] }} `presi`: le posizioni in `elenco`
 */
export function scegliFile(elenco, limiti) {
  const l = { ...LIMITI_BASE, ...(limiti ?? {}) };
  const presi = [];
  const saltati = [];
  let totale = 0;
  lista(elenco).forEach((f, i) => {
    const percorso = testo(f?.percorso);
    const nome = percorso.split('/').pop();
    // i file nascosti (.DS_Store) e le cartelle nascoste (.git) non si guardano nemmeno
    if (!nome || percorso.split('/').some((p) => p.startsWith('.') && p.length > 1)) return;
    if (!l.estensioni.includes(estensioneDi(nome))) {
      saltati.push({ percorso, motivo: 'non è testo' });
      return;
    }
    const byte = finito(f?.byte) ? f.byte : 0;
    if (byte > l.byteFile) {
      saltati.push({ percorso, motivo: `oltre ${grandezza(l.byteFile)}` });
      return;
    }
    if (presi.length >= l.filePerVolta) {
      saltati.push({ percorso, motivo: `oltre i ${l.filePerVolta} file per volta` });
      return;
    }
    if (totale + byte > l.bytePerVolta) {
      saltati.push({ percorso, motivo: `oltre i ${grandezza(l.bytePerVolta)} per volta` });
      return;
    }
    totale += byte;
    presi.push(i);
  });
  return { presi, saltati };
}

/** La frase per i file saltati: «Ho saltato 3 file: 2 non sono testo, 1 oltre 256 KB.» Vuota se non ce ne sono. */
export function fraseSaltati(saltati) {
  const s = lista(saltati);
  if (!s.length) return '';
  const perMotivo = new Map();
  for (const x of s) perMotivo.set(x.motivo, (perMotivo.get(x.motivo) ?? 0) + 1);
  const pezzi = [...perMotivo].map(([motivo, n]) => (motivo === 'non è testo' ? `${n} ${plurale(n, 'non è testo', 'non sono testo')}` : `${n} ${motivo}`));
  return `Ho saltato ${plurale(s.length, '1 file', `${s.length} file`)}: ${pezzi.join(', ')}.`;
}

/** Il nome da dare all'origine: la cartella scelta o trascinata, oppure «file scelti». */
export function nomeDaPercorsi(percorsi) {
  const prime = new Set(lista(percorsi).map((p) => testo(p).split('/')).filter((p) => p.length > 1).map((p) => p[0]));
  return prime.size === 1 ? [...prime][0] : 'file scelti';
}
