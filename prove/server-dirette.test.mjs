// Prove del server per Slack, posta e calendario collegati dal pannello: la rotta /api/diretta (prova, rileggi,
// scollega), lo stato in /api/tutto senza segreti, la prima lettura in sottofondo e «cosa ho capito».
// Slack e il calendario sono `fetch` finti: nessuna richiesta esce da questo computer, nessun login vero.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { usaCassaforte } from '../lib/cassaforte.mjs';
import { SERVIZI } from '../lib/collega/servizi.mjs';
import { apriDati } from '../lib/dati.mjs';
import { normalizzaConfig } from '../lib/config.mjs';
import { avviaServer } from '../pannello/server.mjs';
import { cartellaTemporanea, orologioFinto } from './aiuti.mjs';
import { cassaforteFinta } from './finti/cassaforte-finta.mjs';
import { INDIRIZZO, PEZZO_CAL, TOKEN, fetchFinto } from './finti/dirette-finte.mjs';

// le credenziali nel file sono cifrate, come su Windows (qui con una cassaforte finta che non lancia programmi)
usaCassaforte(cassaforteFinta());

const ADESSO = '2026-03-12T09:00:00Z';
const SEMPRE = { giorni: [1, 2, 3, 4, 5, 6, 7], dalle: '00:00', alle: '23:59' };
const pausa = (ms) => new Promise((r) => setTimeout(r, ms));

async function accendi(t, { modo = 'vero' } = {}) {
  const cartella = cartellaTemporanea(t);
  const config = normalizzaConfig({
    modo,
    persona: 'Anna Verdi',
    pannello: { porta: 0 },
    cartellaDati: path.join(cartella, 'dati'),
    giro: { minuti: 5, minutiPrimaRiunione: 30, giorniSilenzio: 7 },
    sbk: modo === 'vero' ? { tipo: 'nessuno' } : { finto: true, comando: ['node', 'sbk-che-non-esiste.mjs'], cartellaDati: 'sbk-data' },
    taskManager: { tipo: 'nessuno' },
    fonti: { minuti: 15, orario: SEMPRE, github: { attivo: false } },
    protetti: { cartelle: [], porte: [] },
  }, cartella);
  const orologio = orologioFinto(ADESSO);
  const dati = apriDati(config.cartellaDati, { orologio });
  const server = await avviaServer({
    config, dati, sbk: null, giro: null, orologio, info: () => ({}),
    collegamento: { dirette: fetchFinto({ adesso: new Date(ADESSO) }).prove },
  });
  t.after(() => server.chiudi());
  const chiedi = (percorso, corpo) => new Promise((resolve, reject) => {
    const dato = corpo === undefined ? null : JSON.stringify(corpo);
    const intestazioni = { Host: `127.0.0.1:${server.porta}`, 'X-Jarvis-Token': server.token };
    if (dato !== null) Object.assign(intestazioni, { Origin: `http://127.0.0.1:${server.porta}`, 'Content-Type': 'application/json' });
    const r = http.request({ host: '127.0.0.1', port: server.porta, path: percorso, method: dato === null ? 'GET' : 'POST', headers: intestazioni }, (risposta) => {
      const pezzi = [];
      risposta.on('data', (p) => pezzi.push(p));
      risposta.on('end', () => {
        const testo = Buffer.concat(pezzi).toString('utf8');
        resolve({ codice: risposta.statusCode, testo, json: JSON.parse(testo) });
      });
    });
    r.on('error', reject);
    if (dato !== null) r.write(dato);
    r.end();
  });
  const tutto = async () => (await chiedi('/api/tutto')).json;
  /** Aspetta che la lettura di una fonte sia finita. */
  const finita = async (id) => {
    for (let i = 0; i < 200; i += 1) {
      const s = (await tutto()).dirette?.[id];
      if (s?.letta && !s.lettura) return s;
      await pausa(25);
    }
    throw new Error(`la lettura di ${id} non finisce`);
  };
  return { config, dati, chiedi, tutto, finita };
}

test('collegare Slack dal pannello: la prova vera, la lettura in sottofondo, i messaggi che aspettano, cosa ho capito; mai il codice', async (t) => {
  const { config, chiedi, tutto, finita } = await accendi(t);
  const prima = await tutto();
  assert.deepEqual(Object.keys(prima.dirette), ['slack', 'posta', 'calendario', ...SERVIZI.map((x) => x.id)]);
  assert.equal(prima.dirette.slack.collegata, false);
  assert.equal(prima.capito, null);
  assert.equal(prima.prAttive, false);
  assert.equal(JSON.parse(prima.manifestSlack).display_information.name, 'Assistente (sola lettura)');

  // un codice sbagliato: 400, la frase di Slack, niente salvato
  const no = await chiedi('/api/diretta', { azione: 'prova', id: 'slack', campi: { token: 'xoxp-sbagliato-1111111111-2222' } });
  assert.equal(no.codice, 400);
  const salvato = () => {
    try {
      return fs.readFileSync(path.join(config.cartellaDati, 'collegate.json'), 'utf8');
    } catch {
      return '';
    }
  };
  assert.ok(!salvato().includes('xoxp-'), 'una prova non riuscita non salva niente');

  const si = await chiedi('/api/diretta', { azione: 'prova', id: 'slack', campi: { token: TOKEN } });
  assert.equal(si.codice, 200, si.testo);
  assert.match(si.json.messaggio, /^Slack collegato: anna su Studio Esempio\. Ho cominciato a leggere le ultime 4 settimane\.$/);
  const slack = await finita('slack');
  assert.equal(slack.collegata, true);
  assert.equal(slack.chi, 'anna su Studio Esempio');
  // aspetta Giulia (un messaggio diretto senza risposta), non Marco (gli ho risposto); i canali non contano
  assert.deepEqual(slack.attese.map((a) => [a.nome, a.dove]), [['Giulia Conti', 'Messaggio diretto']]);
  const dopo = await tutto();
  // cosa ho capito: le persone con cui lavoro (io esclusa), il canale
  assert.deepEqual(dopo.capito.persone.map((p) => p.nome), ['Giulia Conti', 'Marco Ferri']);
  assert.ok(dopo.capito.argomenti.some((a) => a.testo === '#progetto-alfa'));
  assert.equal(dopo.capito.provvisorio, true);
  // il codice non esce mai: né nello stato, né nella pagina, né nelle risposte
  for (const testo of [JSON.stringify(dopo), si.testo, no.testo]) assert.ok(!testo.includes(TOKEN));
  // nel file il codice c'è, ma cifrato: in chiaro non c'è, e il pannello l'ha usato lo stesso per leggere (Slack finto
  // risponde solo al codice giusto)
  const file = JSON.parse(fs.readFileSync(path.join(config.cartellaDati, 'collegate.json'), 'utf8'));
  assert.match(file.slack.credenziali, /^finta1:/);
  assert.ok(!JSON.stringify(file).includes(TOKEN) && !JSON.stringify(file).includes('xoxp-'), 'il codice in chiaro non c\'è');

  // rileggi e scollega
  assert.match((await chiedi('/api/diretta', { azione: 'rileggi', id: 'slack' })).json.messaggio, /Rileggo l'ultima settimana/);
  await pausa(50);
  await finita('slack');
  // scollega: la chiave si revoca presso Slack, e la risposta lo dice alla pagina
  const via = await chiedi('/api/diretta', { azione: 'scollega', id: 'slack' });
  assert.equal(via.codice, 200);
  assert.deepEqual([via.json.revocata, via.json.messaggio], [true, 'Slack scollegato, e la sua chiave è stata revocata: non vale più. Quello che avevo già letto resta.']);
  assert.equal((await tutto()).dirette.slack.collegata, false);
  assert.ok(!fs.readFileSync(path.join(config.cartellaDati, 'collegate.json'), 'utf8').includes(TOKEN), 'scollegata, il codice non c\'è più');
  // quello che avevo letto resta: cosa ho capito c'è ancora
  assert.ok((await tutto()).capito.persone.length >= 2);
  // una fonte non collegata non si rilegge; un'azione sconosciuta no
  assert.equal((await chiedi('/api/diretta', { azione: 'rileggi', id: 'slack' })).codice, 400);
  assert.equal((await chiedi('/api/diretta', { azione: 'cancella', id: 'slack' })).codice, 400);
});

test('collegare il calendario: le riunioni vicine arrivano in Oggi; l\'indirizzo segreto non esce mai', async (t) => {
  const { config, chiedi, tutto, finita } = await accendi(t);
  // l'indirizzo segreto: il calendario finto risponde solo da qui (le prove non escono dal computer)
  const si = await chiedi('/api/diretta', { azione: 'prova', id: 'calendario', campi: { indirizzo: INDIRIZZO } });
  assert.equal(si.codice, 200, si.testo);
  const cal = await finita('calendario');
  assert.equal(cal.chi, 'Lavoro');
  const s = await tutto();
  assert.deepEqual(s.riunioni.map((r) => [r.titolo, r.traMinuti]), [['Revisione progetto alfa', 120]]);
  assert.ok(!JSON.stringify(s).includes(PEZZO_CAL));
  assert.ok(!si.testo.includes(PEZZO_CAL));
  assert.ok(!fs.readFileSync(path.join(config.cartellaDati, 'collegate.json'), 'utf8').includes(PEZZO_CAL), 'l\'indirizzo segreto nel file è cifrato');
});

test('con i dati di esempio non si collega niente di vero: la rotta lo dice e non prova nemmeno', async (t) => {
  const { chiedi, tutto } = await accendi(t, { modo: 'esempio' });
  const r = await chiedi('/api/diretta', { azione: 'prova', id: 'slack', campi: { token: TOKEN } });
  assert.equal(r.codice, 400);
  assert.match(r.json.errore, /Con i dati di esempio non si collega niente di vero/);
  const s = await tutto();
  assert.equal(s.dirette.slack.collegata, false);
  assert.equal(s.capito, null, 'con i dati di esempio il registro è del sostituto: niente «cosa ho capito»');
});
