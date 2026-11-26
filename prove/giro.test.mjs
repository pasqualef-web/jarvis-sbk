// Prove del giro proattivo, con un SBK in memoria e un orologio che si sposta a mano.

import test from 'node:test';
import assert from 'node:assert/strict';
import { apriDati } from '../lib/dati.mjs';
import { creaGiro } from '../lib/giro.mjs';
import { cartellaTemporanea, configDiProva, orologioFinto, sbkInMemoria } from './aiuti.mjs';

function prepara(t) {
  const cartella = cartellaTemporanea(t);
  const config = configDiProva(cartella);
  const orologio = orologioFinto();
  const sbk = sbkInMemoria(orologio);
  const dati = apriDati(config.cartellaDati, { orologio });
  const giro = creaGiro({ config, dati, sbk, orologio });
  return { config, orologio, sbk, dati, giro };
}

const diJarvis = (dati) => dati.chat().filter((m) => m.da === 'jarvis').map((m) => m.testo);

test('il primo giro prepara tutto da solo: giorno, bozze, domanda, brief della riunione vicina, task uniti', async (t) => {
  const { dati, giro } = prepara(t);
  const esito = await giro.gira();
  assert.equal(esito.esito, 'ok');
  assert.deepEqual(esito.errori, []);

  // il giorno
  assert.equal(dati.leggiGiorno().giorno.data, '2026-03-12');

  // le tre email che aspettano hanno già la bozza, con chi è la persona
  const bozze = dati.leggiBozze();
  assert.deepEqual(bozze.map((b) => b.persona.nome), ['Giulia Conti', 'Mario Rossi', 'Paolo Riva']);
  assert.ok(bozze.every((b) => b.stato === 'pronta' && b.motivo === 'risposta' && b.modificata === false));
  assert.equal(bozze[0].a, 'giulia.conti@globex.example');
  assert.equal(bozze[0].oggetto, 'Re: Term sheet markup');
  assert.equal(bozze[0].oggettoRicevuto, 'Term sheet markup');
  assert.equal(bozze[0].fondataSu, 14);
  assert.equal(bozze[0].persona.punteggio, 81.2);
  assert.equal(bozze[0].testo, bozze[0].testoSbk);

  // solo chi è «freddo» diventa una domanda: Chiara sì, Lucia e Paolo (tiepidi) no
  const decisioni = dati.leggiDecisioni();
  assert.equal(decisioni.length, 1);
  assert.equal(decisioni[0].persona, 'Chiara Fontana');
  assert.equal(decisioni[0].stato, 'aperta');
  assert.match(decisioni[0].domanda, /Chiara Fontana si sta raffreddando/);
  assert.match(decisioni[0].dettaglio, /2,1 volte/);
  assert.equal(dati.leggiRaffreddamento().righe.length, 3);

  // la riunione fra 12 minuti ha il brief, quella fra 50 no (la finestra è di 30 minuti)
  const [globex, acme] = dati.leggiRiunioni();
  assert.equal(globex.titolo, 'Globex call');
  assert.ok(globex.brief);
  assert.deepEqual(globex.brief.partecipanti.map((p) => p.nome), ['Giulia Conti', 'Marco Ferri']);
  assert.equal(globex.brief.partecipanti[0].ruolo, 'Head of Partnerships');
  assert.deepEqual(globex.brief.partecipanti[0].promesse, ['Send the revised quote']);
  assert.match(globex.brief.punti.risposta, /Two points are still open/);
  assert.equal(globex.brief.punti.fonti.length, 1);
  assert.equal(acme.brief, null);

  // un elenco solo: 5 task di SBK e 2 del task manager, prima quelli che aspettano la persona
  const task = dati.leggiTask();
  assert.equal(task.length, 7);
  assert.equal(task.filter((x) => x.fonte === 'manager').length, 2);
  const per = (id) => task.find((x) => x.id === id);
  assert.equal(per('task_mail1').stato, 'aspetta te');
  assert.match(per('task_mail1').punto.testo, /Bozza pronta/);
  assert.deepEqual(per('task_mail1').collegato, { tipo: 'bozza', id: bozze[0].id });
  assert.match(per('task_mail1').scopo, /Rispondere a Giulia Conti su «Term sheet markup»/);
  assert.equal(per('task_prep1').stato, 'aspetta te');
  assert.match(per('task_prep1').punto.testo, /Brief pronto/);
  assert.equal(per('task_prep2').stato, 'da fare');
  assert.match(per('task_prep2').punto.testo, /Il brief arriva alle \d\d:\d\d/);
  assert.equal(per('task_recon').stato, 'aspetta te');
  assert.match(per('task_recon').punto.testo, /Da decidere/);
  assert.equal(per('task_merge').stato, 'da fare');
  assert.equal(per('task_merge').punto, null);
  assert.equal(per('man_ES-12').stato, 'in corso');
  assert.equal(per('man_ES-12').codice, 'ES-12');
  assert.ok(task.every((x) => x.scopo && x.metodo && x.tipoEtichetta));
  assert.deepEqual(task.slice(0, 3).map((x) => x.stato), ['aspetta te', 'aspetta te', 'aspetta te']);

  // in chat una riga per ogni cosa nuova, non di più
  const righe = diJarvis(dati);
  assert.equal(righe.length, 4);
  assert.match(righe[0], /^Il brief di oggi è pronto: 1 cosa urgente e 2 storie\.$/);
  assert.match(righe[1], /^Ho preparato 3 bozze di risposta: Giulia Conti, Mario Rossi e Paolo Riva\./);
  assert.match(righe[2], /^Chiara Fontana si sta raffreddando/);
  assert.match(righe[3], /^Tra 12 minuti c'è «Globex call»: il brief è pronto/);

  // le schede chieste a SBK restano a disposizione del pannello
  assert.ok(dati.leggiPersone()['giulia conti']);
  const stato = dati.leggiStato();
  assert.equal(stato.giro.numero, 1);
  assert.equal(stato.giro.esito, 'ok');
  assert.equal(stato.sbk.ok, true);
});

test('il secondo giro non rifà niente: stesse bozze, stessa domanda, nessuna riga nuova in chat', async (t) => {
  const { dati, giro, sbk } = prepara(t);
  await giro.gira();
  const chatPrima = dati.chat().length;
  sbk.chiamate.length = 0;

  await giro.gira();
  assert.equal(dati.leggiBozze().length, 3);
  assert.equal(dati.leggiDecisioni().length, 1);
  assert.equal(dati.chat().length, chatPrima);
  assert.equal(sbk.chiamate.filter((c) => c.startsWith('bozza')).length, 0, 'le bozze già pronte non si richiedono a SBK');
  assert.equal(sbk.chiamate.filter((c) => c.startsWith('cerca')).length, 0, 'il brief già pronto non si rifà');
  assert.equal(dati.leggiStato().giro.numero, 2);
});

test('il brief compare da solo quando la riunione entra nella finestra, e il task si chiude quando comincia', async (t) => {
  const { dati, giro, orologio } = prepara(t);
  await giro.gira();
  assert.equal(dati.leggiRiunioni()[1].brief, null);

  orologio.avanti(25); // «Acme pilot review» ora è fra 25 minuti; «Globex call» è cominciata da 13
  await giro.gira();
  const [globex, acme] = dati.leggiRiunioni();
  assert.ok(acme.brief, 'il brief di Acme è arrivato');
  assert.deepEqual(acme.brief.partecipanti.map((p) => p.nome), ['Mario Rossi', 'Tom Baker']);
  assert.match(diJarvis(dati).at(-1), /^Tra 25 minuti c'è «Acme pilot review»/);
  assert.ok(globex.brief);

  const task = dati.leggiTask();
  assert.equal(task.find((x) => x.id === 'task_prep1').stato, 'fatto');
  assert.equal(task.find((x) => x.id === 'task_prep2').stato, 'aspetta te');

  orologio.avanti(60); // Globex è finita da 43 minuti, Acme è in corso: restano tutte e due
  await giro.gira();
  assert.equal(dati.leggiRiunioni().length, 2);

  orologio.avanti(120); // tutte e due finite da più di un'ora
  await giro.gira();
  assert.deepEqual(dati.leggiRiunioni(), []);
});

test('una riunione spostata perde il brief vecchio', async (t) => {
  const { dati, giro, sbk, orologio } = prepara(t);
  await giro.gira();
  assert.ok(dati.leggiRiunioni()[0].brief);
  sbk.riunioni[0] = { ...sbk.riunioni[0], inizio: new Date(orologio().getTime() + 90 * 60000).toISOString() };
  await giro.gira();
  const globex = dati.leggiRiunioni().find((r) => r.id === 'evt_globex');
  assert.equal(globex.brief, null);
});

test('se dici di no non te lo richiede per i giorni di silenzio, poi sì', async (t) => {
  const { dati, giro, orologio } = prepara(t);
  await giro.gira();
  dati.rispondiDecisione(dati.leggiDecisioni()[0].id, 'no');

  await giro.gira();
  assert.equal(dati.leggiDecisioni().length, 1, 'niente domanda nuova subito dopo il no');
  assert.match(dati.leggiTask().find((x) => x.id === 'task_recon').punto.testo, /Hai detto di no/);

  orologio.avanti(6 * 24 * 60);
  await giro.gira();
  assert.equal(dati.leggiDecisioni().length, 1, 'dopo 6 giorni ancora silenzio');

  orologio.avanti(2 * 24 * 60);
  await giro.gira();
  const decisioni = dati.leggiDecisioni();
  assert.equal(decisioni.length, 2, 'dopo 8 giorni lo richiede');
  assert.equal(decisioni[1].stato, 'aperta');
});

test('una bozza inviata chiude il suo task e non viene ricreata, anche se SBK elenca ancora quell\'email', async (t) => {
  const { dati, giro } = prepara(t);
  await giro.gira();
  const bozza = dati.leggiBozze()[0];
  dati.azioneBozza(bozza.id, 'inviata');

  await giro.gira();
  assert.equal(dati.leggiBozze().length, 3);
  assert.equal(dati.leggiBozze()[0].stato, 'inviata');
  const task = dati.leggiTask().find((x) => x.id === 'task_mail1');
  assert.equal(task.stato, 'fatto');
  assert.match(task.punto.testo, /inviata/);
});

test('quello che la persona segna a mano vince: punto scritto e task fatto', async (t) => {
  const { dati, giro } = prepara(t);
  await giro.gira();
  dati.mettiPunto('man_ES-18', 'Scaletta scritta, manca la prima stesura.');
  dati.segnaTask('task_merge', true);
  giro.ricalcolaTask();

  const task = dati.leggiTask();
  const guida = task.find((x) => x.id === 'man_ES-18');
  assert.equal(guida.punto.testo, 'Scaletta scritta, manca la prima stesura.');
  assert.equal(guida.stato, 'in corso');
  assert.equal(task.find((x) => x.id === 'task_merge').stato, 'fatto');
  assert.equal(task.at(-1).stato, 'fatto', 'i task fatti vanno in fondo');

  dati.segnaTask('task_merge', false);
  giro.ricalcolaTask();
  assert.equal(dati.leggiTask().find((x) => x.id === 'task_merge').stato, 'da fare');
});

test('se SBK non risponde il giro lo dice una volta sola, tiene i task di prima e riparte quando torna', async (t) => {
  const { dati, giro, sbk } = prepara(t);
  await giro.gira();
  const taskPrima = dati.leggiTask().length;

  sbk.rotto = 'non-raggiungibile';
  const esito = await giro.gira();
  assert.equal(esito.esito, 'parziale', 'il task manager risponde ancora');
  assert.ok(esito.errori.some((e) => /giorno: Il comando di SBK non si trova/.test(e)));
  assert.equal(dati.leggiStato().sbk.ok, false);
  assert.equal(dati.leggiTask().length, taskPrima, 'i task di SBK non spariscono');
  assert.equal(dati.leggiBozze().length, 3);
  let diSistema = dati.chat().filter((m) => m.da === 'sistema');
  assert.equal(diSistema.length, 1);
  assert.match(diSistema[0].testo, /^SBK non risponde:/);

  await giro.gira();
  assert.equal(dati.chat().filter((m) => m.da === 'sistema').length, 1, 'non ripete l\'avviso a ogni giro');

  sbk.rotto = null;
  const dopo = await giro.gira();
  assert.equal(dopo.esito, 'ok');
  diSistema = dati.chat().filter((m) => m.da === 'sistema');
  assert.equal(diSistema.length, 2);
  assert.equal(diSistema[1].testo, 'SBK è tornato a rispondere.');
  assert.equal(dati.leggiStato().sbk.ok, true);
});

test('un passo che fallisce non ferma gli altri', async (t) => {
  const { dati, giro, sbk } = prepara(t);
  sbk.raffreddamento = async () => {
    throw new Error('guasto qualunque con dettagli interni');
  };
  const esito = await giro.gira();
  assert.equal(esito.esito, 'parziale');
  assert.deepEqual(esito.errori, ['raffreddamento: Errore inatteso.'], 'i dettagli di un errore inatteso non escono');
  assert.equal(dati.leggiBozze().length, 3);
  assert.ok(dati.leggiRiunioni()[0].brief);
  assert.equal(dati.leggiStato().sbk.ok, true);
});

test('una persona che SBK non conosce non blocca la bozza né il brief', async (t) => {
  const { dati, giro, sbk } = prepara(t);
  sbk.riunioni[0].partecipanti.push({ nome: 'Persona Sconosciuta', email: 'sconosciuta@altrove.example' });
  const esito = await giro.gira();
  assert.equal(esito.esito, 'ok');
  const sconosciuta = dati.leggiRiunioni()[0].brief.partecipanti.at(-1);
  assert.equal(sconosciuta.nome, 'Persona Sconosciuta');
  assert.equal(sconosciuta.email, 'sconosciuta@altrove.example');
  assert.equal(sconosciuta.punteggio, null);
});

test('due giri lanciati insieme non si accavallano', async (t) => {
  const { dati, giro } = prepara(t);
  const [uno, due] = await Promise.all([giro.gira(), giro.gira()]);
  assert.ok(uno.saltato || due.saltato);
  assert.equal(dati.leggiBozze().length, 3);
  assert.equal(dati.leggiStato().giro.numero, 1);
});
