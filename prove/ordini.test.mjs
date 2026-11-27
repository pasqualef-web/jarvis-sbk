// Prove dell'esecutore degli ordini: cosa capisce di un messaggio e cosa fa.

import test from 'node:test';
import assert from 'node:assert/strict';
import { apriDati } from '../lib/dati.mjs';
import { creaGiro } from '../lib/giro.mjs';
import { creaEsecutore, interpreta } from '../lib/ordini.mjs';
import { cartellaTemporanea, configDiProva, orologioFinto, sbkInMemoria } from './aiuti.mjs';

function prepara(t) {
  const cartella = cartellaTemporanea(t);
  const config = configDiProva(cartella);
  const orologio = orologioFinto();
  const sbk = sbkInMemoria(orologio);
  const dati = apriDati(config.cartellaDati, { orologio });
  const giro = creaGiro({ config, dati, sbk, orologio });
  const esecutore = creaEsecutore({ config, dati, sbk, giro, orologio });
  /** Scrive un messaggio come farebbe il pannello, lo fa eseguire e restituisce la risposta di Jarvis. */
  async function chiedi(testo) {
    const ordine = dati.creaOrdine({ tipo: 'testo', testo });
    await esecutore.esegui();
    return { risposta: dati.chat().filter((m) => m.ordine === ordine.id && m.da === 'jarvis').at(-1), ordine: dati.ordiniAperti().find((o) => o.id === ordine.id) };
  }
  return { config, orologio, sbk, dati, giro, esecutore, chiedi };
}

test('interpreta: poche forme note, tutto il resto è una domanda alla memoria', () => {
  assert.deepEqual(interpreta('chi è Mario Rossi?'), { cosa: 'persona', argomento: 'Mario Rossi' });
  assert.deepEqual(interpreta('  Chi è   mario rossi '), { cosa: 'persona', argomento: 'mario rossi' });
  assert.deepEqual(interpreta('scheda di Giulia Conti'), { cosa: 'persona', argomento: 'Giulia Conti' });
  assert.deepEqual(interpreta('who is Paolo Riva'), { cosa: 'persona', argomento: 'Paolo Riva' });
  assert.deepEqual(interpreta('bozza per Lucia Bianchi'), { cosa: 'bozza', argomento: 'Lucia Bianchi' });
  assert.deepEqual(interpreta('preparami una bozza per Lucia Bianchi'), { cosa: 'bozza', argomento: 'Lucia Bianchi' });
  assert.deepEqual(interpreta('brief'), { cosa: 'giorno' });
  assert.deepEqual(interpreta('cosa c\'è oggi?'), { cosa: 'giorno' });
  assert.deepEqual(interpreta('chi si sta raffreddando?'), { cosa: 'raffreddamento' });
  assert.deepEqual(interpreta('chi sto perdendo'), { cosa: 'raffreddamento' });
  assert.deepEqual(interpreta('giro'), { cosa: 'giro' });
  assert.deepEqual(interpreta('chi sa cosa su Acme pilot?'), { cosa: 'chisa', argomento: 'Acme pilot' });
  assert.deepEqual(interpreta('Chi ne sa qualcosa del contratto Globex'), { cosa: 'chisa', argomento: 'contratto Globex' });
  assert.deepEqual(interpreta('who knows about pricing'), { cosa: 'chisa', argomento: 'pricing' });
  assert.equal(interpreta('chi sa cosa fare domani').cosa, 'domanda', 'senza «su» o «di» resta una domanda');
  // le preposizioni intere, anche con l'apostrofo; «cosa» o «qualcosa» obbligatorio; «about» in inglese
  assert.deepEqual(interpreta('chi sa cosa sulla fatturazione?'), { cosa: 'chisa', argomento: 'fatturazione' });
  assert.deepEqual(interpreta('chi sa qualcosa sull\'onboarding'), { cosa: 'chisa', argomento: 'onboarding' });
  assert.deepEqual(interpreta('chi sa cosa dell’offerta Acme ?'), { cosa: 'chisa', argomento: 'offerta Acme' });
  assert.deepEqual(interpreta('chi sa cosa sul Q3'), { cosa: 'chisa', argomento: 'Q3' });
  for (const domanda of ['chi sa dirmi quando parte il treno?', 'chi sa di cosa parliamo domani', 'chi sa suonare il piano', 'who knows why the build is red?']) {
    assert.equal(interpreta(domanda).cosa, 'domanda', domanda);
  }
  assert.deepEqual(interpreta('aiuto'), { cosa: 'aiuto' });
  assert.deepEqual(interpreta('What did we agree with Acme on the pilot?'), { cosa: 'domanda', argomento: 'What did we agree with Acme on the pilot?' });
  // un testo che prova a sembrare un comando resta una domanda: non c'è niente da eseguire
  assert.equal(interpreta('giro; rm -rf /').cosa, 'domanda');
  assert.equal(interpreta('--help').cosa, 'domanda');
});

test('«chi è …» risponde con la scheda e il collegamento alla persona', async (t) => {
  const { chiedi, dati } = prepara(t);
  const { risposta } = await chiedi('chi è Mario Rossi?');
  assert.match(risposta.testo, /^Mario Rossi, Acme\. Punteggio 72,4\. Ultimo contatto 2 giorni fa\. Email: 41 threads\.$/);
  assert.deepEqual(risposta.rif, { tipo: 'persona', id: 'Mario Rossi' });
  assert.ok(dati.leggiPersone()['mario rossi']);
  assert.equal(dati.ordiniAperti().length, 0);
});

test('una persona che SBK non conosce è una risposta, non un guasto', async (t) => {
  const { chiedi, dati } = prepara(t);
  const { risposta } = await chiedi('chi è Nessuno Qualunque');
  assert.equal(risposta.testo, 'SBK non conosce nessuno che si chiami «Nessuno Qualunque».');
  assert.equal(dati.ordiniAperti().length, 0);
});

test('una domanda libera va alla memoria di SBK e torna con le fonti', async (t) => {
  const { chiedi, sbk } = prepara(t);
  const { risposta } = await chiedi('Cosa resta aperto sul term sheet di Globex?');
  assert.equal(risposta.testo, 'Two points are still open: the price cap and the notice period.');
  assert.deepEqual(risposta.fonti, [{ tipo: 'email', data: '2026-03-11', titolo: 'Term sheet markup' }]);
  assert.ok(sbk.chiamate.includes('cerca:Cosa resta aperto sul term sheet di Globex?'));

  const vuota = await chiedi('zzz');
  assert.equal(vuota.risposta.testo, 'SBK non ha trovato niente su questo nelle sue fonti. Per gli ordini di lavoro serve il cervello acceso.');
});

test('«bozza per …» prepara la bozza una volta sola e non invia niente', async (t) => {
  const { chiedi, dati } = prepara(t);
  const prima = await chiedi('bozza per Chiara Fontana');
  assert.match(prima.risposta.testo, /^Bozza per Chiara Fontana pronta in Da rispondere\. La invii tu\.$/);
  const bozze = dati.leggiBozze();
  assert.equal(bozze.length, 1);
  assert.equal(bozze[0].motivo, 'riallaccio');
  assert.equal(bozze[0].stato, 'pronta');
  assert.equal(bozze[0].a, 'chiara.fontana@mail.example');
  assert.deepEqual(prima.risposta.rif, { tipo: 'bozza', id: bozze[0].id });

  const seconda = await chiedi('bozza per chiara fontana');
  assert.match(seconda.risposta.testo, /^C'è già una bozza per Chiara Fontana/);
  assert.equal(dati.leggiBozze().length, 1);

  const senza = await chiedi('bozza per Tom Baker');
  assert.equal(senza.risposta.testo, 'SBK non ha una bozza per «tom.baker@acme.example».');
});

test('il Sì a «si sta raffreddando» fa preparare la bozza; il No la lascia stare', async (t) => {
  const { dati, giro, esecutore } = prepara(t);
  await giro.gira();
  const decisione = dati.leggiDecisioni()[0];

  // come fa il pannello: prima registra la risposta, poi scrive l'ordine
  dati.rispondiDecisione(decisione.id, 'si');
  dati.creaOrdine({ tipo: 'decisione', decisione: { id: decisione.id, risposta: 'si' } });
  await esecutore.esegui();

  const bozza = dati.leggiBozze().find((b) => b.motivo === 'riallaccio');
  assert.ok(bozza);
  assert.equal(bozza.persona.nome, 'Chiara Fontana');
  assert.equal(bozza.oggetto, 'Catching up');
  assert.match(dati.chat().at(-1).testo, /^Bozza per riallacciare con Chiara Fontana pronta/);
  const task = dati.leggiTask().find((x) => x.id === 'task_recon');
  assert.equal(task.stato, 'aspetta te');
  assert.match(task.punto.testo, /Bozza per riallacciare pronta/);
  assert.deepEqual(task.collegato, { tipo: 'bozza', id: bozza.id });
});

test('il No non prepara niente e lo dice', async (t) => {
  const { dati, giro, esecutore } = prepara(t);
  await giro.gira();
  const decisione = dati.leggiDecisioni()[0];
  dati.rispondiDecisione(decisione.id, 'no');
  dati.creaOrdine({ tipo: 'decisione', decisione: { id: decisione.id, risposta: 'no' } });
  await esecutore.esegui();
  assert.equal(dati.leggiBozze().filter((b) => b.motivo === 'riallaccio').length, 0);
  assert.equal(dati.chat().at(-1).testo, 'Va bene: per 7 giorni non ti richiedo di Chiara Fontana.');
});

test('brief, raffreddamento, giro e aiuto', async (t) => {
  const { chiedi, dati } = prepara(t);
  const brief = await chiedi('brief');
  assert.match(brief.risposta.testo, /^Globex sent a markup/);
  assert.equal(brief.risposta.rif.tipo, 'giorno');
  assert.ok(dati.leggiGiorno(), 'se il brief non c\'era ancora fa un giro per prenderlo');

  const freddi = await chiedi('chi si sta raffreddando?');
  assert.equal(freddi.risposta.testo, 'Si stanno raffreddando: Chiara Fontana (2,1 volte il suo ritmo), Lucia Bianchi (1,6 volte il suo ritmo) e Paolo Riva (1,3 volte il suo ritmo).');

  const giro = await chiedi('giro');
  assert.equal(giro.risposta.testo, 'Giro fatto: è tutto aggiornato.');

  const aiuto = await chiedi('aiuto');
  assert.match(aiuto.risposta.testo, /chi è <nome>/);
  assert.match(aiuto.risposta.testo, /chi sa cosa su <argomento>/);
});

test('se SBK non risponde l\'ordine resta bloccato con il motivo, senza far cadere niente', async (t) => {
  const { dati, sbk, esecutore } = prepara(t);
  sbk.rotto = 'non-raggiungibile';
  const ordine = dati.creaOrdine({ tipo: 'testo', testo: 'chi è Mario Rossi' });
  await esecutore.esegui();
  assert.match(dati.chat().at(-1).testo, /^Non ci sono riuscito: Il comando di SBK non si trova/);
  assert.equal(dati.ordiniNuovi().length, 0);
  assert.equal(dati.ordiniAperti().length, 0, 'un ordine bloccato è chiuso: non si riprova da solo');
  // l'ordine dopo va avanti normalmente
  sbk.rotto = null;
  dati.creaOrdine({ tipo: 'testo', testo: 'chi è Mario Rossi' });
  await esecutore.esegui();
  assert.match(dati.chat().at(-1).testo, /^Mario Rossi, Acme/);
  assert.ok(ordine.id);
});

test('gli ordini si eseguono uno alla volta, in ordine di arrivo, e uno solo per volta li prende', async (t) => {
  const { dati, esecutore, orologio } = prepara(t);
  dati.creaOrdine({ tipo: 'testo', testo: 'chi è Mario Rossi' });
  orologio.avanti(1);
  dati.creaOrdine({ tipo: 'testo', testo: 'chi è Giulia Conti' });
  const [uno, due] = await Promise.all([esecutore.esegui(), esecutore.esegui()]);
  assert.equal(uno + due, 2);
  const risposte = dati.chat().filter((m) => m.da === 'jarvis').map((m) => m.testo.split(',')[0]);
  assert.deepEqual(risposte, ['Mario Rossi', 'Giulia Conti']);
});

test('«chi sa cosa su …» risponde Jarvis da solo, dalle riunioni e dai messaggi che ha visto (titoli e partecipanti)', async (t) => {
  const { chiedi, dati } = prepara(t);
  dati.salvaRiunioni([{ id: 'cal_1', titolo: 'Acme pilot review', inizio: '2026-03-11T10:00:00.000Z', minuti: 30, partecipanti: [
    { nome: 'Mario Rossi', email: 'mario.rossi@acme.example' }, { nome: 'Tom Baker', email: 'tom.baker@acme.example' },
  ] }]);
  const { risposta, ordine } = await chiedi('chi sa cosa su Acme pilot?');
  assert.equal(risposta.testo, 'Su «Acme pilot», da 1 riunione o messaggio che Jarvis ha visto: Mario Rossi, 1 volta, l\'ultima ieri («Acme pilot review»); ' +
    'Tom Baker, 1 volta, l\'ultima ieri («Acme pilot review»). Sono titoli e partecipanti, non i testi.');
  assert.equal(ordine, undefined, 'l\'ordine è chiuso');
  // non trova nessuno: la frase torna una domanda alla memoria di SBK, e se nemmeno lei sa, lo dice
  assert.match((await chiedi('chi sa qualcosa di Initech zzz')).risposta.testo, /^Nelle riunioni e nei messaggi che Jarvis ha visto non c'è niente su «Initech zzz»\.$/);
  const memoria = (await chiedi('chi sa cosa su Initech')).risposta;
  assert.deepEqual([memoria.testo, memoria.fonti.length], ['Two points are still open: the price cap and the notice period.', 1], 'la memoria di SBK risponde con le sue fonti');
});

test('«chi sa cosa su …» con il cervello acceso: se Jarvis trova qualcuno risponde lui, se no la frase va al cervello', async (t) => {
  const { chiedi, dati } = prepara(t);
  dati.salvaRiunioni([{ id: 'cal_1', titolo: 'Acme pilot review', inizio: '2026-03-11T10:00:00.000Z', minuti: 30, partecipanti: [{ nome: 'Mario Rossi', email: 'mario.rossi@acme.example' }] }]);
  dati.scriviCervello(process.pid);
  const trovato = await chiedi('chi sa cosa su Acme pilot?');
  assert.match(trovato.risposta.testo, /^Su «Acme pilot», da 1 riunione o messaggio/);
  const perIlCervello = await chiedi('chi sa cosa su Initech?');
  assert.equal(perIlCervello.risposta, undefined, 'Jarvis non risponde');
  assert.deepEqual([perIlCervello.ordine.stato, perIlCervello.ordine.per], ['nuovo', 'cervello']);
});

test('«chi sa cosa su …» senza SBK e a cervello spento: risponde dai dati di Jarvis, e se non trova dice che serve il cervello', async (t) => {
  const cartella = cartellaTemporanea(t);
  const config = configDiProva(cartella, { sbk: { tipo: 'nessuno' } });
  const orologio = orologioFinto();
  const dati = apriDati(config.cartellaDati, { orologio });
  const esecutore = creaEsecutore({ config, dati, sbk: sbkInMemoria(orologio), giro: creaGiro({ config, dati, sbk: sbkInMemoria(orologio), orologio }), orologio });
  const chiedi = async (testo) => {
    const ordine = dati.creaOrdine({ tipo: 'testo', testo });
    await esecutore.esegui();
    return dati.chat().filter((m) => m.ordine === ordine.id && m.da === 'jarvis').at(-1)?.testo;
  };
  dati.salvaRiunioni([{ id: 'cal_1', titolo: 'Globex term sheet', inizio: '2026-03-11T10:00:00.000Z', minuti: 30, partecipanti: [{ nome: 'Giulia Conti', email: 'giulia.conti@globex.example' }] }]);
  assert.match(await chiedi('chi sa cosa su Globex'), /^Su «Globex», da 1 riunione o messaggio che Jarvis ha visto: Giulia Conti, 1 volta/);
  assert.equal(await chiedi('chi sa cosa su Initech'), 'Nelle riunioni e nei messaggi che Jarvis ha visto non c\'è niente su «Initech». Per cercarlo nelle fonti serve il cervello acceso.');
});
