// Prove dei comandi da terminale (`jarvis.mjs`), con un SBK in memoria.

import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { RADICE } from '../lib/config.mjs';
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
  assert.match(await comando('persona', 'Giulia Conti'), /\n\nConoscenza di SBK: non ancora preparata\.\n\nRete di SBK: non ancora pronta \(la fa la preparazione con l'immagine wv197-sbk:0\.2\)\.$/);
  // con la conoscenza (quella del sostituto: persone inventate nella forma di SBK vero)
  preparaSostituto({ dati: config.sbk.cartellaDati, adesso: '2026-03-12T10:00:00Z' });
  const giulia = await comando('persona', 'Giulia Conti');
  assert.match(giulia, /\n\nConoscenza di SBK \(aggiornata il \d{4}-\d{2}-\d{2}\):\nAzienda: Globex \(da Jarvis\)\nRuolo: .+ \(da Jarvis\)\nEmail: giulia\.conti@globex\.example\nPrimo e ultimo contatto per canale:\n- Email: dal \d{4}-\d{2}-\d{2} al \d{4}-\d{2}-\d{2}\n- Riunioni: /);
  // la classe interna di SBK non arriva al cervello
  assert.doesNotMatch(giulia, /classe|persona\n/);
  // chi può presentartela, dalla rete di SBK: Giulia la conosci già (le strade sono provate in rete.test.mjs)
  assert.match(giulia, /\n\nChi può presentartela: nessuno serve, vi conoscete già \(/);
});
