// La prima lettura di una fonte «con Claude» parte da sola, subito (visto dal vero il 3/12: posta e calendario
// collegati, cervello riacceso, e nessun ordine «fonti» per 13 minuti perché il giro aspettava il ritmo di 30 minuti
// dall'ultimo ordine della sessione di prima). La regola: una fonte collegata e mai letta fa nascere subito un ordine
// «fonti», sia quando la verifica riesce a cervello acceso, sia quando il cervello si accende; anche fuori orario, come
// «Rileggi adesso». Una volta per collegamento e per accensione del cervello, così una lettura che non riesce non
// diventa un ordine ogni due minuti. Nessun Claude vero, nessun connettore vero.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { caricaConfig } from '../lib/config.mjs';
import { apriDati } from '../lib/dati.mjs';
import { aggiungiRiga } from '../lib/file.mjs';
import { creaGiro } from '../lib/giro.mjs';
import { applicaConnettori, righeCosaLeggere, salvaConnettore, segnaVerifica } from '../lib/collega/connettori.mjs';
import { cartellaTemporanea, orologioFinto } from './aiuti.mjs';

const SERVER = { slack: ['claude.ai Slack', 'claude_ai_Slack'], posta: ['claude.ai Gmail', 'claude_ai_Gmail'], calendario: ['claude.ai Google Calendar', 'claude_ai_Google_Calendar'] };

function installato(t, inizio) {
  const casa = cartellaTemporanea(t);
  const cartellaDati = path.join(casa, 'dati');
  fs.mkdirSync(cartellaDati, { recursive: true });
  const file = path.join(casa, 'config.json');
  fs.writeFileSync(file, JSON.stringify({
    modo: 'vero', installato: true, persona: 'Anna Verdi', pannello: { porta: 0 }, cartellaDati,
    sbk: { tipo: 'nessuno' }, taskManager: { tipo: 'nessuno' }, cervello: { comando: ['claude'] },
    fonti: { minuti: 15, orario: { giorni: [1, 2, 3, 4, 5], dalle: '09:00', alle: '18:30' } },
  }));
  const config = caricaConfig({ file }).config;
  const orologio = orologioFinto(inizio);
  const dati = apriDati(cartellaDati, { orologio });
  const sbk = new Proxy({}, { get: (_o, nome) => async () => { throw new Error(`in modalità vero SBK non si chiama (${String(nome)})`); } });
  const giro = creaGiro({ config, dati, sbk, orologio });
  const collega = (id) => {
    segnaVerifica(cartellaDati, id, { esito: 'ok', messaggio: 'ok', nome: SERVER[id][0], server: SERVER[id][1] }, orologio());
    applicaConnettori(config);
  };
  // il cervello si accende: il segno con l'ora, e la prova del freno che fa la sua procedura di avvio
  const accendi = () => {
    dati.togliCervello(process.pid);
    dati.scriviCervello(process.pid);
    aggiungiRiga(path.join(cartellaDati, 'freno.jsonl'), { quando: orologio().toISOString(), esito: 'nega', cosa: 'Bash: echo prova-del-freno-di-jarvis-sbk', motivo: 'Prova del freno riuscita.', prova: true });
  };
  const aperti = () => dati.ordiniPerCervello({ tutti: true }).filter((o) => o.tipo === 'fonti');
  const chiudi = () => {
    for (const o of aperti()) {
      if (o.stato === 'nuovo') dati.prendiOrdine(o.id);
      dati.chiudiOrdine(o.id, { stato: 'fatto', esito: 'lette' });
    }
  };
  const letta = (id) => salvaConnettore(cartellaDati, id, (s) => { s.letta = orologio().toISOString(); s.richiesta = null; s.chiesto = null; });
  t.after(() => dati.togliCervello(process.pid));
  return { config, dati, orologio, giro, collega, accendi, aperti, chiudi, letta, cartellaDati };
}

test('posta e calendario collegati a cervello spento: appena il cervello si accende la prima lettura parte, senza aspettare il ritmo', async (t) => {
  // giovedì 12 marzo, 13:30 ora di Roma: in orario
  const p = installato(t, '2026-03-12T12:30:00Z');
  p.collega('slack');
  p.accendi();
  await p.giro.gira();
  assert.equal(p.aperti().length, 1, 'Slack mai letto: il primo ordine');
  p.chiudi();
  p.letta('slack');

  // 13:32: un ordine del ritmo (Slack già letto), poi il cervello si spegne e si collegano posta e calendario
  p.orologio.avanti(2);
  await p.giro.gira();
  assert.equal(p.aperti().length, 0, 'Slack letto da poco: niente');
  p.dati.togliCervello(process.pid);
  p.orologio.avanti(3);
  p.collega('posta');
  p.collega('calendario');
  await p.giro.gira();
  assert.equal(p.aperti().length, 0, 'cervello spento: nessun ordine (resterebbe lì)');

  // 13:37: il cervello si riaccende. Il ritmo direbbe «fra mezz'ora»: la prima lettura invece parte subito
  p.orologio.avanti(2);
  p.accendi();
  await p.giro.gira();
  assert.equal(p.aperti().length, 1, 'un ordine «fonti» subito');
  await p.giro.gira();
  assert.equal(p.aperti().length, 1, 'uno solo, anche al giro dopo');
  const righe = righeCosaLeggere({ config: p.config, adesso: p.orologio() }).join('\n');
  assert.match(righe, /Gmail «con Claude» \(connettore «claude\.ai Gmail»\): leggilo tu/);
  assert.match(righe, /Google Calendar «con Claude» \(connettore «claude\.ai Google Calendar»\): leggilo tu/);

  // la lettura non riesce (nessuna «letta»): non si insiste a ogni giro, si torna al ritmo
  p.chiudi();
  for (let i = 0; i < 5; i += 1) {
    p.orologio.avanti(2);
    await p.giro.gira();
  }
  assert.equal(p.aperti().length, 0, 'niente ordini ogni due minuti');
  // una nuova accensione del cervello è una nuova occasione, una volta
  p.accendi();
  await p.giro.gira();
  assert.equal(p.aperti().length, 1);
  p.chiudi();
  p.orologio.avanti(2);
  await p.giro.gira();
  assert.equal(p.aperti().length, 0);

  // lette tutte e due: riaccendere il cervello non fa più partire niente prima del ritmo
  p.letta('posta');
  p.letta('calendario');
  p.orologio.avanti(2);
  p.accendi();
  await p.giro.gira();
  assert.equal(p.aperti().length, 0);
  // e una fonte ricollegata da capo (scollegata e mai letta con il nuovo collegamento) riparte subito
  salvaConnettore(p.cartellaDati, 'posta', (s) => { s.acceso = false; s.letta = null; });
  p.orologio.avanti(1);
  p.collega('posta');
  await p.giro.gira();
  assert.equal(p.aperti().length, 1);
});

test('verifica riuscita a cervello acceso, anche fuori orario: la prima lettura parte e il cervello la legge davvero', async (t) => {
  // giovedì 12 marzo, 21:00 ora di Roma: fuori orario
  const p = installato(t, '2026-03-12T20:00:00Z');
  p.accendi();
  await p.giro.gira();
  assert.equal(p.aperti().length, 0, 'senza fonti nessun ordine');
  p.orologio.avanti(40); // la richiesta della verifica non c'entra: è il giro che la chiede
  p.collega('calendario');
  salvaConnettore(p.cartellaDati, 'calendario', (s) => { s.richiesta = null; });
  await p.giro.gira();
  assert.equal(p.aperti().length, 1, 'subito, anche fuori orario');
  const righe = righeCosaLeggere({ config: p.config, adesso: p.orologio() }).join('\n');
  assert.match(righe, /Google Calendar «con Claude» \(connettore «claude\.ai Google Calendar»\): leggilo tu/);
  assert.ok(!/adesso no/.test(righe), righe);
  // una fonte già letta resta fuori orario come sempre
  p.chiudi();
  p.letta('calendario');
  p.collega('posta');
  salvaConnettore(p.cartellaDati, 'posta', (s) => { s.richiesta = null; });
  p.letta('posta');
  p.orologio.avanti(31);
  await p.giro.gira();
  assert.equal(p.aperti().length, 0, 'fuori orario il ritmo non scrive ordini');
  assert.match(righeCosaLeggere({ config: p.config, adesso: p.orologio() }).join('\n'), /Gmail «con Claude»: adesso no \(fuori dall'orario di lavoro\)/);
});

test('fuori dall\'assistente installato la regola non scrive ordini', async (t) => {
  const p = installato(t, '2026-03-12T12:30:00Z');
  p.collega('posta');
  p.config.installato = false;
  p.accendi();
  await p.giro.gira();
  // il ritmo vale come sempre (nessun ordine prima: parte il primo), la prima lettura «con Claude» no
  const stato = p.dati.leggiStato().fonti;
  assert.deepEqual(stato.prime, {});
});
