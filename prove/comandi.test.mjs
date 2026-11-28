// Prove dei comandi da terminale (`jarvis.mjs`), con un SBK in memoria.

import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { RADICE } from '../lib/config.mjs';
import { apriDati } from '../lib/dati.mjs';
import { ErroreJarvis } from '../lib/errori.mjs';
import { esegui } from '../jarvis.mjs';
import { prepara as preparaSostituto } from '../sbk-finto/prepara.mjs';
import { cartellaTemporanea, configDiProva, orologioFinto, sbkInMemoria } from './aiuti.mjs';

function prepara(t) {
  const cartella = cartellaTemporanea(t);
  const config = configDiProva(cartella);
  const orologio = orologioFinto();
  const sbk = sbkInMemoria(orologio);
  return { comando: (...argomenti) => esegui(argomenti, { config, orologio, sbk }), sbk };
}

test('giorno, persona, cerca, raffreddamento, rispondere, bozza: chiedono a SBK e stampano in chiaro', async (t) => {
  const { comando } = prepara(t);

  const giorno = await comando('giorno');
  assert.match(giorno, /^Il giorno · 2026-03-12\n\nGlobex sent a markup/);
  assert.match(giorno, /\nURGENTE\n- Globex terms\. Giulia Conti sent a markup last night\.\n {2}Da fare: reply before Thursday\./);
  assert.match(giorno, /\nLE STORIE DI OGGI\n/);

  const persona = await comando('persona', 'Giulia', 'Conti');
  assert.match(persona, /^Giulia Conti · Globex\ngiulia\.conti@globex\.example\nPunteggio: 81,2\nUltimo contatto: 2026-03-11 \(ieri\)/);
  assert.match(persona, /Ruoli nel tempo:\n- Head of Partnerships · Globex \(dal 2026-01-01\)\n- Partnerships Manager · Globex \(fino al 2025-12-31\) → poi Head of Partnerships/);
  assert.match(persona, /Promesse aperte:\n- Send the revised quote \(entro il 2026-03-13\)/);
  assert.match(await comando('persona', 'Mario Rossi'), /Storia: SBK non l'ha su disco/);

  const cerca = await comando('cerca', 'What is open on Globex?');
  assert.match(cerca, /^Two points are still open.*\n\nFonti:\n- email · 2026-03-11 · Term sheet markup$/s);
  assert.equal(await comando('cerca', 'zzz'), 'SBK non ha trovato niente su questo.');

  const freddi = await comando('raffreddamento');
  assert.match(freddi, /^Chiara Fontana · inner · 2,1 volte il suo ritmo · going cold\n/);
  assert.match(freddi, /Avvisi di oggi: 3 su 5$/);

  const rispondere = await comando('rispondere');
  assert.match(rispondere, /^Giulia Conti · «Term sheet markup» · ricevuta ieri · bozza non ancora preparata\n/);

  const bozza = await comando('bozza', 'Giulia Conti');
  assert.match(bozza, /^A: giulia\.conti@globex\.example\nOggetto: Re: Term sheet markup\n\nHi Giulia/);
  assert.match(bozza, /Fondata su 14 messaggi\.\nÈ una bozza: Jarvis non invia mai niente\.$/);
});

test('giro, task, punto, resoconto, stato', async (t) => {
  const { comando } = prepara(t);
  assert.equal(await comando('stato'), 'Modalità: esempio\nNessun giro fatto finora.');
  assert.match(await comando('task'), /fai prima un giro/);

  const giro = await comando('giro');
  assert.match(giro, /^ok {6}giorno\n/);
  assert.match(giro, /\n\nGiro: ok\.$/);

  const task = await comando('task');
  assert.match(task, /^\[aspetta te\] SBK Q1 · Prep · Globex call {2}\(task_prep1\)\n {4}Brief pronto/);
  assert.match(task, /\[in corso\] ES-12 · Preparare la proposta per il pilota Acme {2}\(man_ES-12\)\n {4}non ancora iniziato/);
  assert.match(await comando('rispondere'), /Giulia Conti .* bozza pronta\n/);

  // per i task del task manager basta il codice
  assert.equal(await comando('punto', 'ES-12', 'Prima', 'stesura', 'pronta.'), 'Punto scritto.');
  assert.match(await comando('task'), /ES-12 · Preparare la proposta.*\n {4}Prima stesura pronta\./);

  const resoconto = await comando('resoconto');
  assert.match(resoconto, /ES-12 · Preparare la proposta per il pilota Acme \[in corso\]\n {2}Scopo: Dare ad Acme una proposta chiara\.\n {2}Metodo: Scrivo la proposta e te la faccio rivedere\.\n {2}A che punto è: Prima stesura pronta\./);
  assert.match(resoconto, /SBK · Reply · Giulia Conti, term sheet \[aspetta te\]\n {2}Scopo: Rispondere a Giulia Conti su «Term sheet markup»\./);

  assert.equal(await comando('punto', 'ES-12', '--togli'), 'Punto tolto.');
  assert.match(await comando('task'), /ES-12 · .*\n {4}non ancora iniziato/);

  const stato = await comando('stato');
  assert.match(stato, /^Modalità: esempio\nUltimo giro: 2026-03-12 alle \d\d:\d\d · ok\nSBK: risponde\nCervello: spento\nTask aperti: 7 \(aspettano te: 3\)\nBozze pronte: 3\nDomande aperte: 1$/);
});

test('usi sbagliati: messaggio in italiano e codice 2', async (t) => {
  const { comando } = prepara(t);
  await assert.rejects(() => comando('persona'), (e) => e instanceof ErroreJarvis && e.codice === 2 && /Manca il nome della persona/.test(e.message));
  await assert.rejects(() => comando('boh'), (e) => e.codice === 2 && /Comando sconosciuto: boh/.test(e.message));
  await assert.rejects(() => comando('punto'), (e) => e.codice === 2);
  await assert.rejects(() => comando('punto', 'task_nonesiste', 'x'), (e) => e.http === 404);
  await assert.rejects(() => comando('persona', 'Nessuno'), (e) => /non conosce nessuno/.test(e.message));
  assert.match(await comando('aiuto'), /^Uso: node jarvis\.mjs/);
});

test('da riga di comando: un uso sbagliato esce con codice 2 e scrive su stderr', () => {
  let errore = null;
  try {
    execFileSync(process.execPath, [path.join(RADICE, 'jarvis.mjs'), 'comando-che-non-esiste'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (e) {
    errore = e;
  }
  assert.ok(errore);
  assert.equal(errore.status, 2);
  assert.match(errore.stderr, /Comando sconosciuto: comando-che-non-esiste/);
  assert.equal(errore.stdout, '');
});

test('persona: il cervello legge anche quello che SBK ha estratto (la sua conoscenza), per le risposte e le bozze', async (t) => {
  const cartella = cartellaTemporanea(t);
  const config = configDiProva(cartella);
  const orologio = orologioFinto();
  const comando = (...argomenti) => esegui(argomenti, { config, orologio, sbk: sbkInMemoria(orologio) });
  // prima della preparazione lo dice
  assert.match(await comando('persona', 'Giulia Conti'), /\n\nConoscenza di SBK: non ancora preparata\.\n\nRete di SBK: non ancora pronta \(la fa la preparazione con l'immagine jarvis-sbk:0\.2\)\.$/);
  // con la conoscenza (quella del sostituto: persone inventate nella forma di SBK vero)
  preparaSostituto({ dati: config.sbk.cartellaDati, adesso: '2026-03-12T10:00:00Z' });
  const giulia = await comando('persona', 'Giulia Conti');
  assert.match(giulia, /\n\nConoscenza di SBK \(aggiornata il \d{4}-\d{2}-\d{2}\):\nAzienda: Globex \(da Jarvis\)\nRuolo: .+ \(da Jarvis\)\nEmail: giulia\.conti@globex\.example\nPrimo e ultimo contatto per canale:\n- Email: dal \d{4}-\d{2}-\d{2} al \d{4}-\d{2}-\d{2}\n- Riunioni: /);
  // la classe interna di SBK non arriva al cervello
  assert.doesNotMatch(giulia, /classe|persona\n/);
  // chi può presentartela, dalla rete di SBK: Giulia la conosci già (le strade sono provate in rete.test.mjs)
  assert.match(giulia, /\n\nChi può presentartela: nessuno serve, vi conoscete già \(/);
});

test('riunione: per il brief del cervello, chi c\'è secondo SBK e la bozza già compilata, scritta solo in cervello/lavori', async (t) => {
  const cartella = cartellaTemporanea(t);
  const config = configDiProva(cartella);
  const orologio = orologioFinto();
  const comando = (...argomenti) => esegui(argomenti, { config, orologio, sbk: sbkInMemoria(orologio) });
  const dati = apriDati(config.cartellaDati, { orologio });
  dati.salvaRiunioni([{ id: 'r1', titolo: 'Globex call', inizio: '2026-03-12T10:00:00.000Z', minuti: 30, argomento: 'Globex term sheet', link: null, partecipanti: [
    { nome: 'Giulia Conti', email: 'giulia.conti@globex.example' },
    { nome: 'Ada Nuova', email: 'ada.nuova@altrove.example' },
  ] }]);
  // prima della preparazione di SBK: nessuno è noto, e il comando dice perché
  const prima = await comando('riunione', 'r1');
  assert.match(prima, /\n\nChi c'è, secondo SBK: 2 persone \(2 nuove per te\)\./);
  assert.match(prima, /\nDi SBK non c'è ancora la memoria, la conoscenza e la rete: «nuova per te» può voler dire solo che SBK non l'ha preparata\.$/);
  // un brief che si dice «con SBK» quando SBK non sa niente: il pannello non ci crede
  const lavori = path.join(config.radice, 'cervello', 'lavori');
  await comando('riunione', 'r1', '--bozza', 'lavori/brief.json');
  const finto = path.join(lavori, 'brief.json');
  fs.writeFileSync(finto, JSON.stringify({ ...JSON.parse(fs.readFileSync(finto, 'utf8')), conSbk: true }));
  assert.equal(await comando('brief', 'r1', finto), 'Brief salvato: 2 partecipanti.');
  assert.equal('conSbk' in dati.leggiRiunioni()[0].brief, false);
  assert.match(dati.chat().at(-1).testo, /\(provvisorio, senza SBK\)\.$/);
  // con i dati del sostituto (persone inventate nella forma di SBK vero)
  preparaSostituto({ dati: config.sbk.cartellaDati, adesso: '2026-03-12T10:00:00Z' });
  const testo = await comando('riunione', 'r1');
  assert.match(testo, /^Riunione «Globex call» · oggi alle \d\d:\d\d · 30 minuti · Globex term sheet\n\nChi c'è, secondo SBK: 2 persone \(1 la conosci, 1 nuova per te\)\.\n- Giulia Conti <giulia\.conti@globex\.example>: la conosci · cerchia [^\n]+ · Globex \(da Jarvis\)\n {2}Ruolo: [^\n]+ \(da Jarvis\)\n {2}Impegno aperto: [^\n]+ \(entro il 2026-03-12\)\n- Ada Nuova <ada\.nuova@altrove\.example>: nuova per te, SBK non ne sa niente$/);
  assert.doesNotMatch(testo, /Di SBK non c'è ancora/);
  // la bozza, in cervello/lavori (un percorso relativo vale da cervello/, come per il cervello); «brief» la accetta
  // così com'è, dice che è partita da SBK e la toglie da lavori/
  const file = path.join(lavori, 'brief.json');
  assert.match(await comando('riunione', 'r1', '--bozza', 'lavori/brief.json'), /\n\nBozza del brief scritta in lavori\/brief\.json: completa note e punti aperti dalle fonti/);
  const bozza = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.deepEqual([bozza.conSbk, bozza.partecipanti.map((p) => p.nome), bozza.partecipanti[0].azienda, bozza.punti], [true, ['Giulia Conti', 'Ada Nuova'], 'Globex', null]);
  assert.equal(await comando('brief', 'r1', file), 'Brief salvato: 2 partecipanti.');
  assert.equal(dati.leggiRiunioni()[0].brief.conSbk, true);
  assert.match(dati.chat().at(-1).testo, /^Il brief di «Globex call» è pronto in Oggi \(dal cervello, partendo da quello che sa SBK\)\.$/);
  assert.equal(fs.existsSync(file), false, 'importata, la bozza esce da lavori/');
  // fuori da cervello/lavori, la cartella stessa, un altro nome, una sottocartella, un collegamento: niente
  const altrove = path.join(cartella, 'altrove');
  fs.mkdirSync(altrove);
  fs.symlinkSync(altrove, path.join(lavori, 'ponte'), 'junction');
  fs.symlinkSync(altrove, path.join(lavori, 'brief-ponte.json'), 'junction');
  fs.writeFileSync(path.join(lavori, 'riunioni.json'), '{"tuo":true}');
  for (const fuori of [path.join(cartella, 'brief.json'), path.join(lavori, '..', 'brief.json'), lavori, 'lavori', path.join(lavori, 'brief.txt'),
    'lavori/riunioni.json', 'lavori/ponte/brief.json', 'lavori/brief-ponte.json', 'lavori/sotto/brief.json', 'lavori/brief.json:x.json']) {
    await assert.rejects(() => comando('riunione', 'r1', '--bozza', fuori), /si scrive solo in cervello\/lavori\/, con un nome come brief\.json/, fuori);
  }
  assert.deepEqual(fs.readdirSync(altrove), [], 'niente è passato dal collegamento');
  assert.equal(fs.readFileSync(path.join(lavori, 'riunioni.json'), 'utf8'), '{"tuo":true}', 'un altro file di lavori/ non si tocca');
  assert.equal(fs.existsSync(path.join(cartella, 'brief.json')), false);
  assert.equal(fs.existsSync(path.join(config.radice, 'cervello', 'brief.json')), false);
  await assert.rejects(() => comando('riunione', 'r9'), /Questa riunione non c'è/);
  await assert.rejects(() => comando('riunione'), (e) => e.codice === 2);
  await assert.rejects(() => comando('riunione', 'r1', 'r2'), (e) => e.codice === 2);
  await assert.rejects(() => comando('riunione', 'r1', '--altro', 'x'), (e) => e.codice === 2);
});

test('mattino: per il riassunto del giorno del cervello, quello che SBK sa per oggi', async (t) => {
  const cartella = cartellaTemporanea(t);
  const config = configDiProva(cartella);
  const orologio = orologioFinto();
  const comando = (...argomenti) => esegui(argomenti, { config, orologio, sbk: sbkInMemoria(orologio) });
  const dati = apriDati(config.cartellaDati, { orologio });
  dati.salvaRiunioni([{ id: 'r1', titolo: 'Globex call', inizio: '2026-03-12T10:00:00.000Z', minuti: 30, argomento: null, link: null, partecipanti: [
    { nome: 'Giulia Conti', email: 'giulia.conti@globex.example' },
    { nome: 'Ada Nuova', email: 'ada.nuova@altrove.example' },
  ] }]);
  // prima della preparazione di SBK: le riunioni ci sono, di chi c'è non si dice niente, e dice cosa manca
  assert.match(await comando('mattino'), /^Il mattino secondo SBK \(2026-03-12\):\n- Riunioni: 1 riunione oggi, alle \d\d:\d\d \(«Globex call»\)\.\nDi SBK non c'è ancora la memoria, la conoscenza e la rete\.$/);
  preparaSostituto({ dati: config.sbk.cartellaDati, adesso: '2026-03-12T10:00:00Z' });
  const mattino = await comando('mattino');
  assert.match(mattino, /^Il mattino secondo SBK \(2026-03-12\):\n- Riunioni: 1 riunione oggi, alle \d\d:\d\d \(«Globex call»\)\. Nuova per te: Ada Nuova\.(\n- [^\n]+)*$/);
  assert.doesNotMatch(mattino, /Di SBK non c'è ancora/);
});

test('chi-sa: per il cervello, chi era nelle riunioni e nei messaggi su un argomento, con dove', async (t) => {
  const cartella = cartellaTemporanea(t);
  const config = configDiProva(cartella);
  const orologio = orologioFinto();
  const comando = (...argomenti) => esegui(argomenti, { config, orologio, sbk: sbkInMemoria(orologio) });
  apriDati(config.cartellaDati, { orologio }).salvaRiunioni([{ id: 'cal_1', titolo: 'Globex term sheet', inizio: '2026-03-10T10:00:00.000Z', minuti: 30, partecipanti: [
    { nome: 'Giulia Conti', email: 'giulia.conti@globex.example' },
  ] }]);
  assert.equal(await comando('chi-sa', 'Globex'), 'Su «Globex», da 1 riunione o messaggio che Jarvis ha visto: Giulia Conti, 1 volta, l\'ultima 2 giorni fa («Globex term sheet»). ' +
    'Sono titoli e partecipanti, non i testi.\n- Giulia Conti <giulia.conti@globex.example>: «Globex term sheet» (riunioni)');
  assert.equal(await comando('chi-sa', 'Initech'), 'Nelle riunioni e nei messaggi che Jarvis ha visto non c\'è niente su «Initech».');
  await assert.rejects(() => comando('chi-sa'), (e) => e.codice === 2);
});

test('stato: anche gli avvisi di SBK, prima e dopo il primo giro', async (t) => {
  const cartella = cartellaTemporanea(t);
  const config = configDiProva(cartella);
  const orologio = orologioFinto();
  const comando = (...argomenti) => esegui(argomenti, { config, orologio, sbk: sbkInMemoria(orologio) });
  assert.equal(await comando('stato'), 'Modalità: esempio\nNessun giro fatto finora.');
  preparaSostituto({ dati: config.sbk.cartellaDati, adesso: '2026-03-12T10:00:00Z' });
  assert.match(await comando('stato'), /^Modalità: esempio\nNessun giro fatto finora\.\nAvvisi di SBK:\n- 3 impegni entro domani: Giulia Conti, «[^»]+» entro oggi; Mario Rossi, «[^»]+» entro oggi; Mario Rossi, «[^»]+» entro domani\.$/);
  await comando('giro');
  assert.match(await comando('stato'), /\nDomande aperte: \d+\nAvvisi di SBK:\n- 3 impegni entro domani: /);
});
