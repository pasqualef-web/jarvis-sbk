// Prove dei riquadri «su misura»: un riquadro per la home con un titolo e un contenuto che il cervello tiene
// aggiornato. Entra nel catalogo che c'è già (si aggiunge, si sposta, si toglie come gli altri), il giro lo fa
// aggiornare solo nelle ore di lavoro e al massimo una volta per il suo «ogni», il contenuto resta sempre testo, e un
// riquadro annullato esce dalla home e dalla coda del cervello.
//
// Le ore sono quelle locali della persona. Persone e frasi INVENTATE; nessun Claude vero, nessun browser.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import { leggiScelte, salvaScelte } from '../lib/aspetto.mjs';
import { creaGiro } from '../lib/giro.mjs';
import { creaEsecutore } from '../lib/ordini.mjs';
import { LIMITI, azioneSuMisura, chiudiOrdiniDi, leggiSuMisura, passoSuMisura, suMisuraPerLaPagina, testoPerIlCervello, togliDallaHome } from '../lib/sumisura.mjs';
import { erroreHome, homePulita, misuraIniziale, riquadroConosciuto } from '../pannello/pubblico/aspetto.js';
import { riquadriSuMisura, valoriCorretti, vistaSuMisura } from '../pannello/pubblico/sumisura.js';
import * as V from '../pannello/pubblico/viste.js';
import { avviaServer } from '../pannello/server.mjs';
import { accendi, fileDi, idDa } from './aiuti-sumisura.mjs';
import { sbkInMemoria } from './aiuti.mjs';

/** Un istante locale: lunedì 16 marzo 2026 è un lunedì. */
const alle = (giorno, ore, minuti = 0) => new Date(2026, 2, giorno, ore, minuti);
const FRASE = 'Mettimi nella home un riquadro con i task che scadono questa settimana, aggiornato ogni due ore.';

function vaiA(orologio, istante) {
  orologio.avanti((istante.getTime() - orologio().getTime()) / 60000);
}

/** Le ore di lavoro della persona: dal lunedì al venerdì, dalle 9 alle 18. */
function inUfficio(a) {
  a.config.fonti.orario = { giorni: [1, 2, 3, 4, 5], dalle: '09:00', alle: '18:00' };
}

async function proponiRiquadro(a, { titolo = 'Scadenze della settimana', cosa = 'I task che scadono entro domenica, dal task manager.', ogni = '2 ore', frase = FRASE } = {}) {
  const argomenti = ['su-misura', 'proponi', 'riquadro', '--ordine', a.frase(frase), '--titolo', titolo, '--cosa', cosa, '--cosa-cambia', 'Nella home vedi le scadenze.'];
  if (ogni !== null) argomenti.push('--ogni', ogni);
  const r = await a.comando(...argomenti);
  const id = idDa(r);
  assert.ok(id, r);
  return id;
}

async function riquadroApprovato(a, opzioni) {
  const id = await proponiRiquadro(a, opzioni);
  azioneSuMisura(a.cartellaDati, { azione: 'approva', id }, a.orologio());
  return leggiSuMisura(a.cartellaDati).attivi.at(-1);
}

/** I dati come li vede la pagina (quelli che servono ai riquadri), dopo GET /api/tutto. */
function datiPagina(a, { acceso = false } = {}) {
  return {
    suMisura: suMisuraPerLaPagina(a.cartellaDati, { dati: a.dati, adesso: a.orologio() }),
    aspetto: leggiScelte(a.cartellaDati),
    cervello: { acceso },
  };
}

// ───────────────────────────── il giro intero ─────────────────────────────

test('un riquadro su misura: proposto, approvato, nel catalogo; il giro lo fa aggiornare nelle ore di lavoro, una volta per «ogni», in silenzio', async (t) => {
  // domenica 15 marzo: fuori dalle ore di lavoro
  const a = accendi(t, { adesso: alle(15, 10).toISOString() });
  inUfficio(a);
  const proposta = await proponiRiquadro(a);
  // la persona è avvisata in chat; prima del sì non c'è nel catalogo e il giro non lo fa aggiornare
  assert.match(a.dati.chat().at(-1).testo, /^Ti propongo un riquadro su misura: «Scadenze della settimana»\. Vale solo se dici sì, in «Su misura»\.$/);
  assert.deepEqual(riquadriSuMisura(datiPagina(a)), []);
  const sbk = sbkInMemoria(a.orologio);
  const giro = creaGiro({ config: a.config, dati: a.dati, sbk, orologio: a.orologio });
  const daAggiornare = () => a.dati.ordiniPerCervello({ tutti: true }).filter((o) => o.tipo === 'su-misura');
  assert.deepEqual(passoSuMisura({ cartellaDati: a.cartellaDati, dati: a.dati, adesso: a.orologio(), inOrario: true }), { ordini: [], saltati: [], riquadri: [] });
  assert.equal(daAggiornare().length, 0);

  // la pagina, prima del sì: cosa mostra, ogni quanto, da quando
  let pagina = datiPagina(a);
  assert.deepEqual([pagina.suMisura.proposte[0].ogni, pagina.suMisura.proposte[0].ogniInParole, pagina.suMisura.proposte[0].ogniScritto], [120, 'ogni 2 ore', '2 ore']);
  let html = vistaSuMisura(pagina, a.orologio());
  assert.match(html, /<p class="scrivo-regola sm-cosa" data-k="cosa"><strong>Scadenze della settimana<\/strong>: I task che scadono entro domenica, dal task manager\.<\/p>/);
  assert.match(html, /<p class="sm-quando" data-k="quando">Ogni 2 ore, nelle tue ore di lavoro\.<\/p>/);
  assert.match(html, /Da quando dici sì: lo trovi nel catalogo della home/);

  azioneSuMisura(a.cartellaDati, { azione: 'approva', id: proposta }, a.orologio());
  const r = leggiSuMisura(a.cartellaDati).attivi[0];
  assert.deepEqual([r.tipo, r.titolo, r.ogni], ['riquadro', 'Scadenze della settimana', 120]);
  // il cervello lo sa: è nel suo testo, con la regola su come si aggiorna
  assert.match(testoPerIlCervello(leggiSuMisura(a.cartellaDati)), /- «Scadenze della settimana»: I task che scadono entro domenica, dal task manager\. Da aggiornare ogni 2 ore/);

  // nel catalogo della home, con il suo titolo; la home lo accetta (si mette, si sposta e si toglie come gli altri)
  const tipo = `sm-${r.id}`;
  pagina = datiPagina(a);
  assert.deepEqual(riquadriSuMisura(pagina), [{ id: tipo, nome: 'Scadenze della settimana', serve: 'Su misura: I task che scadono entro domenica, dal task manager.', misura: 'largo', minimo: [1, 1] }]);
  assert.ok(V.riquadriDisponibili(pagina).some((q) => q.id === tipo));
  assert.equal(V.nomeDelRiquadro(tipo, pagina), 'Scadenze della settimana');
  html = V.vistaOggi(pagina, a.orologio(), { modifica: true, catalogo: true });
  assert.match(html, new RegExp(`<li class="catalogo-voce" data-k="${tipo}">`));
  assert.match(html, /<h3 class="catalogo-nome">Scadenze della settimana<\/h3><p class="catalogo-serve">Su misura: I task che scadono entro domenica/);
  assert.equal(riquadroConosciuto(tipo), true);
  assert.equal(riquadroConosciuto('sm-m_corto'), false);
  assert.deepEqual(misuraIniziale(tipo), misuraIniziale('decidere'));
  const home = [...V.homeDi(pagina), { tipo, misura: 'largo', colonna: 1, riga: 9, larghezza: 2, altezza: 1 }];
  assert.equal(erroreHome(home), null);
  salvaScelte(a.cartellaDati, { home: { riquadri: home } });
  pagina = datiPagina(a);
  assert.ok(V.homeDi(pagina).some((q) => q.tipo === tipo));
  html = V.vistaOggi(pagina, a.orologio());
  assert.match(html, new RegExp(`<h2 class="riquadro-titolo" id="titolo-${tipo}">Scadenze della settimana</h2>`));
  assert.match(html, /<div class="q-vuoto"><p>Ancora vuoto\.<\/p><p class="discreto">Lo riempio appena il cervello si accende, nelle tue ore di lavoro\.<\/p><\/div>/);
  // la pagina «Su misura» dice che è nella home
  assert.match(vistaSuMisura(pagina, a.orologio()), /<li class="sm-stato-ultima">È nella home\.<\/li>/);

  // fuori orario (domenica, e lunedì alle 8) il giro non lo fa aggiornare; alle 9:05 di lunedì sì, con un ordine per
  // il cervello
  await giro.gira();
  vaiA(a.orologio, alle(16, 8));
  await giro.gira();
  assert.equal(daAggiornare().length, 0);
  vaiA(a.orologio, alle(16, 9, 5));
  const esito = await giro.gira();
  assert.equal(esito.passi.find((p) => p.nome === 'su misura')?.esito, 'ok');
  let [ordine] = daAggiornare();
  assert.deepEqual([ordine.per, ordine.stato, ordine.suMisura], ['cervello', 'nuovo', { id: r.id, cosa: 'riquadro', previsto: alle(16, 9, 5).toISOString() }]);
  // a cervello spento resta in coda (l'esecutore non lo chiude) e la pagina lo dice
  const esecutore = creaEsecutore({ config: a.config, dati: a.dati, sbk, giro, orologio: a.orologio });
  await esecutore.esegui();
  assert.equal(daAggiornare()[0].stato, 'nuovo');
  assert.match(vistaSuMisura(datiPagina(a), a.orologio()), /<li class="sm-stato-spento">In coda dalle 09:05 del 16 mar 2026: il cervello è spento, lo aggiorno appena si accende\.<\/li>/);
  // al giro dopo non ne parte un altro
  vaiA(a.orologio, alle(16, 9, 40));
  await giro.gira();
  assert.equal(daAggiornare().length, 1);

  // il cervello lo legge in `ordini`: cosa mostrare e il comando per scriverlo
  const elenco = await a.comando('ordini');
  assert.match(elenco, new RegExp(`${ordine.id} · su-misura · nuovo · \\d\\d:\\d\\d\\n {2}Aggiorna il riquadro su misura «Scadenze della settimana» \\(${r.id}\\)`));
  assert.match(elenco, new RegExp(`node \\.\\./jarvis\\.mjs su-misura riquadro ${r.id} --testo "<il contenuto>"`));
  await a.comando('ordine', ordine.id, 'preso');
  const risposta = await a.comando('su-misura', 'riquadro', r.id, '--testo', 'ES-12 scade mercoledì\nES-18 scade venerdì', '--numero', '2');
  assert.match(risposta, /^Riquadro «Scadenze della settimana» aggiornato/);
  const messaggi = a.dati.chat().length;
  assert.equal(await a.comando('ordine', ordine.id, 'fatto', '--esito', 'Riquadro aggiornato: due scadenze.'), 'Ordine chiuso: fatto.');
  // chiuso in silenzio: il contenuto si vede nella home, non in chat
  assert.equal(a.dati.chat().length, messaggi);

  pagina = datiPagina(a, { acceso: true });
  assert.deepEqual(pagina.suMisura.attivi[0].contenuto, { testo: 'ES-12 scade mercoledì\nES-18 scade venerdì', numero: '2', aggiornato: alle(16, 9, 40).toISOString() });
  html = V.vistaOggi(pagina, a.orologio());
  assert.match(html, /<div class="sm-q" data-k="sm-contenuto"><p class="q-cifra num">2<\/p><p class="sm-q-testo">ES-12 scade mercoledì\nES-18 scade venerdì<\/p><p class="discreto sm-q-quando">Aggiornato adesso · ogni 2 ore<\/p><\/div>/);
  // piccolo: il numero e la prima riga
  assert.match(V.contenutoRiquadro(tipo, 'piccolo', pagina, a.orologio()), /<div class="q-piccolo sm-q"><p class="q-cifra num">2<\/p><p class="q-cosa">ES-12 scade mercoledì<\/p><p class="q-dettaglio">Aggiornato adesso · ogni 2 ore<\/p><\/div>/);
  // aperto per intero: anche cosa mostra, e il passaggio a «Su misura»
  assert.match(V.vistaDettaglio(tipo, pagina, a.orologio()), /<p class="discreto">Cosa mostra: I task che scadono entro domenica, dal task manager\. · <a href="#sumisura">Su misura<\/a><\/p>/);
  assert.match(vistaSuMisura(pagina, a.orologio()), /<div class="sm-anteprima" data-k="anteprima"><p class="q-cifra num">2<\/p><p class="sm-q-testo">ES-12 scade mercoledì\nES-18 scade venerdì<\/p><\/div>/);

  // il contenuto è fresco: per due ore il giro non lo fa riaggiornare; dopo sì
  vaiA(a.orologio, alle(16, 11, 30));
  await giro.gira();
  assert.equal(daAggiornare().filter((o) => o.stato === 'nuovo').length, 0);
  vaiA(a.orologio, alle(16, 11, 45));
  await giro.gira();
  [ordine] = daAggiornare().filter((o) => o.stato === 'nuovo');
  assert.ok(ordine);
  // ma alle 19, fuori dalle ore di lavoro, anche se vecchio aspetta il giorno dopo
  await a.comando('ordine', ordine.id, 'preso');
  await a.comando('ordine', ordine.id, 'bloccato', '--esito', 'Il task manager non risponde.');
  vaiA(a.orologio, alle(16, 19));
  await giro.gira();
  assert.equal(daAggiornare().filter((o) => o.stato === 'nuovo').length, 0);
  vaiA(a.orologio, alle(17, 9, 1));
  await giro.gira();
  assert.equal(daAggiornare().filter((o) => o.stato === 'nuovo').length, 1);
});

// ───────────────────────────── sempre testo ─────────────────────────────

test('un riquadro con dell\'HTML nel titolo e nel contenuto: nella home, nel catalogo e nella pagina resta testo', async (t) => {
  const a = accendi(t, { adesso: alle(16, 10).toISOString() });
  // proposto con uno script in cosa mostra: il nucleo lo ferma
  const e = await a.fallisce('su-misura', 'proponi', 'riquadro', '--ordine', a.frase(FRASE), '--titolo', 'Scadenze', '--cosa', 'Le scadenze <script>alert(1)</script> della settimana.', '--cosa-cambia', 'Così.');
  assert.match(e.message, /^Non si può: .*c'è del codice/);
  assert.deepEqual(leggiSuMisura(a.cartellaDati).proposte, []);
  // un titolo con dei segni dell'HTML passa: è testo, e resta testo
  const r = await riquadroApprovato(a, { titolo: '<b onclick="x()">Scadenze</b>' });
  assert.equal(r.titolo, '<b onclick="x()">Scadenze</b>');
  // in cosa mostra lo script può arrivare solo da un file ritoccato a mano: resta testo anche lui
  const file = JSON.parse(fs.readFileSync(fileDi(a.cartellaDati), 'utf8'));
  file.attivi[0].cosa = 'Le scadenze <script>alert(1)</script> della settimana.';
  fs.writeFileSync(fileDi(a.cartellaDati), JSON.stringify(file));
  assert.equal(leggiSuMisura(a.cartellaDati).attivi[0].cosa, 'Le scadenze <script>alert(1)</script> della settimana.');
  await a.comando('su-misura', 'riquadro', r.id, '--testo', '<img src=x onerror="alert(1)">\n<a href="javascript:alert(1)">apri</a>', '--numero', '<i>3</i>');
  const tipo = `sm-${r.id}`;
  const home = [...V.homeDi({}), { tipo, misura: 'largo', colonna: 1, riga: 9, larghezza: 2, altezza: 1 }];
  salvaScelte(a.cartellaDati, { home: { riquadri: home } });
  const pagina = datiPagina(a, { acceso: true });
  const pezzi = {
    home: V.vistaOggi(pagina, a.orologio()),
    modifica: V.vistaOggi(pagina, a.orologio(), { modifica: true }),
    // nel catalogo, la sua voce (gli altri riquadri hanno le loro immagini)
    catalogo: ((html) => html.slice(html.indexOf(`data-k="${tipo}"`), html.indexOf('</li>', html.indexOf(`data-k="${tipo}"`))))(V.vistaOggi({ ...pagina, aspetto: {} }, a.orologio(), { modifica: true, catalogo: true })),
    piccolo: V.contenutoRiquadro(tipo, 'piccolo', pagina, a.orologio()),
    dettaglio: V.vistaDettaglio(tipo, pagina, a.orologio()),
    pagina: vistaSuMisura(pagina, a.orologio()),
  };
  for (const [dove, html] of Object.entries(pezzi)) {
    assert.doesNotMatch(html, /<script|<img|<b onclick|<i>|href="javascript:|onerror="/, dove);
    assert.match(html, /&lt;b onclick=&quot;x\(\)&quot;&gt;Scadenze&lt;\/b&gt;|&lt;img src=x onerror=&quot;alert\(1\)&quot;&gt;/, dove);
  }
  assert.match(pezzi.home, /<p class="q-cifra num">&lt;i&gt;3&lt;\/i&gt;<\/p><p class="sm-q-testo">&lt;img src=x onerror=&quot;alert\(1\)&quot;&gt;\n&lt;a href=&quot;javascript:alert\(1\)&quot;&gt;apri&lt;\/a&gt;<\/p>/);
});

// ───────────────────────────── limiti e controlli ─────────────────────────────

test('i limiti di un riquadro: titolo, contenuto, righe, numero, ogni quanto, quanti; solo un riquadro approvato si scrive', async (t) => {
  const a = accendi(t, { adesso: alle(16, 10).toISOString() });
  const ordine = a.frase(FRASE);
  const proponi = (...resto) => a.fallisce('su-misura', 'proponi', 'riquadro', '--ordine', ordine, '--cosa-cambia', 'Così.', ...resto);
  assert.match((await proponi('--cosa', 'Le scadenze.')).message, /Manca il titolo del riquadro/);
  assert.match((await proponi('--titolo', 'x'.repeat(LIMITI.titolo + 1), '--cosa', 'Le scadenze.')).message, /Il titolo di un riquadro sta in 40 caratteri/);
  assert.match((await proponi('--titolo', 'Scadenze')).message, /Manca cosa mostra/);
  for (const ogni of ['5', '2 giorni', 'spesso', '1441']) {
    assert.match((await proponi('--titolo', 'Scadenze', '--cosa', 'Le scadenze.', '--ogni', ogni)).message, /Ogni quanto aggiornarlo non si capisce/, ogni);
  }
  // un riquadro non allarga il nucleo: niente che manda o scrive fuori
  assert.match((await proponi('--titolo', 'Resoconto', '--cosa', 'Il resoconto della settimana, e mandalo al team ogni venerdì.')).message, /Non si può/);
  // «ogni» si capisce come lo dice la persona
  for (const [scritto, minuti] of [['30', 30], ['45 minuti', 45], ['un\'ora', 60], ['mezz\'ora', 30], ['3 ore', 180], ['giorno', 1440]]) {
    const id = idDa(await a.comando('su-misura', 'proponi', 'riquadro', '--ordine', a.frase(`Un riquadro ogni ${scritto}.`), '--titolo', `Prova ${minuti} ${scritto}`, '--cosa', 'Le scadenze.', '--ogni', scritto, '--cosa-cambia', 'Così.'));
    assert.equal(leggiSuMisura(a.cartellaDati).proposte.find((q) => q.id === id).ogni, minuti, scritto);
    azioneSuMisura(a.cartellaDati, { azione: 'rifiuta', id }, a.orologio());
  }
  // senza --ogni: ogni ora
  const r = await riquadroApprovato(a, { ogni: null });
  assert.equal(r.ogni, 60);

  // il contenuto: lungo al massimo 600 caratteri e 8 righe, il numero 12 caratteri
  const scrivi = (...resto) => a.fallisce('su-misura', 'riquadro', r.id, ...resto);
  assert.match((await scrivi('--testo', 'x'.repeat(LIMITI.contenuto + 1))).message, /Il contenuto di un riquadro sta in 600 caratteri/);
  assert.match((await scrivi('--testo', Array.from({ length: LIMITI.righeContenuto + 1 }, (_, i) => `riga ${i}`).join('\n'))).message, /sta in 8 righe/);
  assert.match((await scrivi('--testo', 'Due scadenze.', '--numero', '1'.repeat(LIMITI.numero + 1))).message, /Il numero sta in 12 caratteri/);
  assert.match((await scrivi()).message, /Manca il contenuto/);
  // solo un riquadro approvato: una proposta, un id che non c'è, un'abitudine, uno annullato → no
  const e = await a.fallisce('su-misura', 'riquadro', 'm_zzzzzzzz', '--testo', 'Ciao.');
  assert.deepEqual([e.codice, e.http], [3, 404]);
  assert.equal((await a.fallisce('su-misura', 'riquadro', 'n_zzzzzzzz', '--testo', 'Ciao.')).codice, 2);
  const abitudine = idDa(await a.comando('su-misura', 'proponi', 'abitudine', '--ordine', a.frase('Da oggi bozze corte.'), '--regola', 'Bozze corte.', '--cosa-cambia', 'Più corte.'));
  azioneSuMisura(a.cartellaDati, { azione: 'approva', id: abitudine }, a.orologio());
  const idAbitudine = leggiSuMisura(a.cartellaDati).attivi.find((x) => x.tipo === 'abitudine').id;
  assert.equal((await a.fallisce('su-misura', 'riquadro', idAbitudine, '--testo', 'Ciao.')).codice, 3);
  // il comando per il contenuto non crea e non cambia niente d'altro
  const prima = leggiSuMisura(a.cartellaDati);
  await a.comando('su-misura', 'riquadro', r.id, '--testo', 'Due scadenze.');
  const dopo = leggiSuMisura(a.cartellaDati);
  assert.deepEqual([dopo.attivi, dopo.proposte, dopo.richieste], [prima.attivi, prima.proposte, prima.richieste]);
  azioneSuMisura(a.cartellaDati, { azione: 'annulla', id: r.id }, a.orologio());
  assert.equal((await a.fallisce('su-misura', 'riquadro', r.id, '--testo', 'Ciao.')).codice, 3);
  // annullato, il suo contenuto non resta nel file
  assert.deepEqual(leggiSuMisura(a.cartellaDati).contenuti, []);

  // al massimo 8 riquadri attivi
  for (let i = 0; i < LIMITI.riquadri; i += 1) await riquadroApprovato(a, { titolo: `Riquadro ${i}`, frase: `Un riquadro numero ${i}, nella home.` });
  const nono = await proponiRiquadro(a, { titolo: 'Uno di troppo', frase: 'Un altro riquadro ancora, nella home.' }).catch((err) => err);
  const proposteAperte = leggiSuMisura(a.cartellaDati).proposte.filter((q) => q.tipo === 'riquadro');
  if (typeof nono === 'string') {
    assert.throws(() => azioneSuMisura(a.cartellaDati, { azione: 'approva', id: nono }, a.orologio()), /riquadri/);
  } else {
    assert.match(nono.message, /riquadri/);
    assert.equal(proposteAperte.length, 0);
  }
  assert.equal(leggiSuMisura(a.cartellaDati).attivi.filter((x) => x.tipo === 'riquadro').length, LIMITI.riquadri);
});

test('la pagina: un riquadro si corregge prima del sì (titolo, cosa, ogni quanto) con gli stessi controlli', async (t) => {
  const a = accendi(t, { adesso: alle(16, 10).toISOString() });
  const id = await proponiRiquadro(a);
  const q = suMisuraPerLaPagina(a.cartellaDati, { adesso: a.orologio() }).proposte[0];
  const html = vistaSuMisura({ suMisura: { ...suMisuraPerLaPagina(a.cartellaDati, { adesso: a.orologio() }) } }, a.orologio(), { sumisura: { correggi: id } });
  assert.match(html, new RegExp(`<input class="casella" type="text" id="sm-correggi-${id}-titolo" maxlength="40" data-sumisura-campo="correggi:${id}:titolo" value="Scadenze della settimana"`));
  assert.match(html, new RegExp(`<input class="casella" type="text" id="sm-correggi-${id}-ogni" maxlength="20" data-sumisura-campo="correggi:${id}:ogni" value="2 ore"`));
  const caselle = { [`correggi:${id}:titolo`]: 'Scadenze', [`correggi:${id}:cosa`]: 'I task che scadono entro venerdì.', [`correggi:${id}:ogni`]: '30 minuti' };
  const valori = valoriCorretti(q, (k) => caselle[k]);
  assert.deepEqual(valori, { titolo: 'Scadenze', cosa: 'I task che scadono entro venerdì.', ogni: '30 minuti' });
  // un «ogni» che non si capisce si dice, e la proposta resta com'era
  assert.throws(() => azioneSuMisura(a.cartellaDati, { azione: 'approva', id, valori: { ...valori, ogni: 'spesso' } }, a.orologio()), /Ogni quanto aggiornarlo non si capisce/);
  assert.equal(leggiSuMisura(a.cartellaDati).proposte.length, 1);
  azioneSuMisura(a.cartellaDati, { azione: 'approva', id, valori }, a.orologio());
  const r = leggiSuMisura(a.cartellaDati).attivi[0];
  assert.deepEqual([r.titolo, r.cosa, r.ogni, r.corretta], ['Scadenze', 'I task che scadono entro venerdì.', 30, true]);
});

// ───────────────────────────── annullato ─────────────────────────────

test('annullato (o «Togli tutto»): esce dalla home, gli altri riquadri restano dove sono, e l\'ordine in coda si chiude', async (t) => {
  const a = accendi(t, { adesso: alle(16, 10).toISOString() });
  const uno = await riquadroApprovato(a);
  const due = await riquadroApprovato(a, { titolo: 'Bozze da guardare', cosa: 'Quante bozze aspettano il mio sì.', frase: 'Un riquadro con le bozze che aspettano, per favore.' });
  const base = homePulita(V.homeDi({}));
  const home = [...base, { tipo: `sm-${uno.id}`, misura: 'largo', colonna: 1, riga: 9, larghezza: 2, altezza: 1 }, { tipo: `sm-${due.id}`, misura: 'largo', colonna: 3, riga: 9, larghezza: 2, altezza: 1 }];
  salvaScelte(a.cartellaDati, { home: { riquadri: home } });
  // il giro ha messo in coda l'aggiornamento di tutti e due
  const sbk = sbkInMemoria(a.orologio);
  await creaGiro({ config: a.config, dati: a.dati, sbk, orologio: a.orologio }).gira();
  const inCoda = () => a.dati.ordiniPerCervello({ tutti: false }).filter((o) => o.tipo === 'su-misura').map((o) => o.suMisura.id).sort();
  assert.deepEqual(inCoda(), [uno.id, due.id].sort());
  const ordineDiUno = a.dati.ordiniPerCervello().find((o) => o.suMisura?.id === uno.id).id;

  // dalla pagina, con la rotta vera del pannello
  const server = await avviaServer({ config: a.config, dati: a.dati, sbk: null, giro: null, orologio: a.orologio, info: () => ({}) });
  t.after(() => server.chiudi());
  const chiedi = (percorso, corpo) => new Promise((resolve, reject) => {
    const dato = corpo === undefined ? null : JSON.stringify(corpo);
    const intestazioni = { Host: `127.0.0.1:${server.porta}`, 'X-Jarvis-Token': server.token };
    if (dato !== null) Object.assign(intestazioni, { Origin: `http://127.0.0.1:${server.porta}`, 'Content-Type': 'application/json' });
    const r = http.request({ host: '127.0.0.1', port: server.porta, path: percorso, method: dato === null ? 'GET' : 'POST', headers: intestazioni }, (risposta) => {
      const pezzi = [];
      risposta.on('data', (p) => pezzi.push(p));
      risposta.on('end', () => resolve({ codice: risposta.statusCode, json: JSON.parse(Buffer.concat(pezzi).toString('utf8')) }));
    });
    r.on('error', reject);
    if (dato !== null) r.write(dato);
    r.end();
  });
  const r = await chiedi('/api/su-misura', { azione: 'annulla', id: uno.id });
  assert.equal(r.codice, 200);
  assert.deepEqual(r.json.suMisura.attivi.map((x) => x.id), [due.id]);
  // fuori dalla home, gli altri dove erano
  const dopo = homePulita(leggiScelte(a.cartellaDati).home.riquadri);
  assert.deepEqual(dopo, homePulita(home).filter((q) => q.tipo !== `sm-${uno.id}`));
  // l'ordine in coda del riquadro annullato si è chiuso; quello dell'altro resta
  assert.deepEqual(inCoda(), [due.id]);
  const chiuso = a.dati.leggiOrdine(ordineDiUno);
  assert.deepEqual([chiuso.stato, chiuso.esito], ['bloccato', 'Annullato dalla persona in «Su misura».']);
  // la pagina, con dei dati vecchi che lo hanno ancora nella home, non lo mostra
  const vecchi = { ...datiPagina(a), aspetto: { home: { composta: true, riquadri: home } } };
  assert.ok(!V.homeDi(vecchi).some((q) => q.tipo === `sm-${uno.id}`));
  assert.match(V.contenutoRiquadro(`sm-${uno.id}`, 'largo', vecchi, a.orologio()), /Questo riquadro su misura non c&#39;è più/);

  // «Togli tutto»: anche l'altro esce, la home resta con i riquadri di prima
  assert.equal((await chiedi('/api/su-misura', { azione: 'togli-tutto' })).codice, 200);
  assert.deepEqual(homePulita(leggiScelte(a.cartellaDati).home.riquadri), base);
  assert.deepEqual(inCoda(), []);
  // senza riquadri da togliere, o senza home scritta, non tocca niente
  assert.equal(togliDallaHome(a.cartellaDati, [{ id: 'm_aaaaaaaa', tipo: 'abitudine' }]), 0);
  assert.equal(chiudiOrdiniDi(a.dati, []), 0);
});

test('un riquadro su misura nella home senza i suoi dati (pannello appena aperto, o file illeggibile) non rompe la home', () => {
  const tipo = 'sm-m_abcdefgh';
  const dati = { aspetto: { home: { composta: true, riquadri: [{ tipo, misura: 'largo', colonna: 1, riga: 1, larghezza: 2, altezza: 1 }] } } };
  assert.deepEqual(V.homeDi(dati), []);
  assert.equal(V.nomeDelRiquadro(tipo, dati), 'Riquadro su misura');
  assert.match(V.vistaDettaglio(tipo, dati, new Date()), /Questo riquadro non c&#39;è\./);
  assert.equal(V.contenutoRiquadro('sconosciuto', 'largo', dati, new Date()), '');
  // la rotta della pagina non apre un riquadro con un nome inventato
  assert.match(V.vistaDettaglio('sm-<b>', dati, new Date()), /Questo riquadro non c&#39;è\./);
});
