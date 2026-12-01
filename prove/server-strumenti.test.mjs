// Prove del server per gli strumenti di lavoro collegati dal pannello (GitHub, Sentry, PostHog, Clarity, CloudWatch):
// la prova vera, la prima lettura in sottofondo, il riassunto nella pagina senza segreti, le PR di GitHub nel riquadro
// «Le tue PR», «Rileggi adesso» che rispetta i limiti dello strumento, «Scollega», e niente rete interna.
// Tutti i servizi sono `fetch` finti, e il DNS è finto: nessuna richiesta esce da questo computer. Persone, aziende e
// chiavi sono INVENTATE.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { usaCassaforte } from '../lib/cassaforte.mjs';
import { apriDati } from '../lib/dati.mjs';
import { normalizzaConfig } from '../lib/config.mjs';
import { avviaServer } from '../pannello/server.mjs';
import { cartellaTemporanea, orologioFinto } from './aiuti.mjs';
import { cassaforteFinta } from './finti/cassaforte-finta.mjs';
import { GH, SEGRETO, SN, serviziFinti as finti } from './finti/strumenti-finti.mjs';

usaCassaforte(cassaforteFinta());

const ADESSO = '2026-03-12T09:00:00Z';
const SEMPRE = { giorni: [1, 2, 3, 4, 5, 6, 7], dalle: '00:00', alle: '23:59' };
const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
const serviziFinti = () => finti({ adesso: new Date(ADESSO) });
async function accendi(t, { prove } = {}) {
  const cartella = cartellaTemporanea(t);
  const config = normalizzaConfig({
    modo: 'vero',
    persona: 'Anna Verdi',
    pannello: { porta: 0 },
    cartellaDati: path.join(cartella, 'dati'),
    giro: { minuti: 5, minutiPrimaRiunione: 30, giorniSilenzio: 7 },
    sbk: { tipo: 'nessuno' },
    taskManager: { tipo: 'nessuno' },
    fonti: { minuti: 15, orario: SEMPRE, github: { attivo: false } },
    protetti: { cartelle: [], porte: [] },
  }, cartella);
  const orologio = orologioFinto(ADESSO);
  const dati = apriDati(config.cartellaDati, { orologio });
  const server = await avviaServer({ config, dati, sbk: null, giro: null, orologio, info: () => ({}), collegamento: { dirette: prove } });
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
  const finita = async (id) => {
    for (let i = 0; i < 200; i += 1) {
      const s = (await tutto()).dirette?.[id];
      if (s?.letta && !s.lettura) return s;
      await pausa(25);
    }
    throw new Error(`la lettura di ${id} non finisce`);
  };
  const file = () => {
    try {
      return fs.readFileSync(path.join(config.cartellaDati, 'collegate.json'), 'utf8');
    } catch {
      return '';
    }
  };
  return { chiedi, tutto, finita, file };
}

test('GitHub collegato dal pannello: la prova, la prima lettura, le PR nel riquadro; il token mai fuori dal file cifrato', async (t) => {
  const { chiamate, prove } = serviziFinti();
  const { chiedi, tutto, finita, file } = await accendi(t, { prove });
  const prima = await tutto();
  assert.equal(prima.dirette.github.collegata, false);
  assert.equal(prima.prAttive, false);

  // un token classico non si accetta nemmeno; uno sbagliato: 400, niente salvato
  const classico = await chiedi('/api/diretta', { azione: 'prova', id: 'github', campi: { token: 'ghp_chiavefintaclassica0123456789ABCDEFGHIJ' } });
  assert.equal(classico.codice, 400);
  const no = await chiedi('/api/diretta', { azione: 'prova', id: 'github', campi: { token: GH.replace('FINTO', 'ALTRO') } });
  assert.equal(no.codice, 400);
  assert.ok(!file().includes('github'), 'una prova non riuscita non salva niente');

  const si = await chiedi('/api/diretta', { azione: 'prova', id: 'github', campi: { token: ` ${GH} ` } });
  assert.equal(si.codice, 200, si.testo);
  assert.match(si.json.messaggio, /^GitHub collegato: octo-anna.* Ho cominciato la prima lettura\.$/);
  const gh = await finita('github');
  assert.equal(gh.collegata, true);
  assert.deepEqual(gh.riassunto.totali, { mie: 1, revisioni: 0 });
  // le PR arrivano nel riquadro «Le tue PR», con i controlli rossi; il testo della PR non c'è
  const dopo = await tutto();
  assert.equal(dopo.prAttive, true);
  assert.deepEqual(dopo.pr.map((p) => [p.numero, p.titolo, p.controlli]), [[7, 'Nuova pagina dei prezzi', 'rossi']]);
  for (const testo of [JSON.stringify(dopo), si.testo, no.testo, classico.testo]) {
    assert.ok(!testo.includes(GH) && !testo.includes(SEGRETO), 'né il token né il testo della PR escono');
  }
  assert.ok(!file().includes(GH), 'nel file il token è cifrato');
  // solo GET, solo verso api.github.com
  assert.ok(chiamate.length > 0 && chiamate.every((c) => c.host === 'api.github.com' && c.metodo === 'GET'));

  // «Rileggi adesso» subito dopo: non si rilegge prima del minimo dello strumento, e la pagina sa perché
  const presto = await chiedi('/api/diretta', { azione: 'rileggi', id: 'github' });
  assert.equal(presto.codice, 429);
  assert.match(presto.json.errore, /^Ho letto GitHub da poco: per stare nei limiti di GitHub la prossima lettura si può fare fra 15 minuti\.$/);
  await pausa(50);
  assert.equal((await tutto()).dirette.github.letta, gh.letta, 'non ha riletto');

  // scollega: le credenziali via dal computer, la frase dice che il token vale ancora presso GitHub
  const via = await chiedi('/api/diretta', { azione: 'scollega', id: 'github' });
  assert.equal(via.codice, 200);
  assert.match(via.json.messaggio, /GitHub scollegato\..*finché non la revochi/);
  const fine = await tutto();
  assert.equal(fine.dirette.github.collegata, false);
  assert.equal(fine.prAttive, false);
  assert.ok(!file().includes(GH));
});

test('Sentry collegato dal pannello: lo slug, la prima lettura con i problemi, il riassunto senza segreti', async (t) => {
  const { prove } = serviziFinti();
  const { chiedi, tutto, finita, file } = await accendi(t, { prove });
  // senza lo slug la prova non parte; un token dell'organizzazione (sntrys_) non va bene
  assert.equal((await chiedi('/api/diretta', { azione: 'prova', id: 'sentry', campi: { token: SN, organizzazione: '' } })).codice, 400);
  assert.equal((await chiedi('/api/diretta', { azione: 'prova', id: 'sentry', campi: { token: 'sntrys_eyJpYXQiOjE3MDAwMDAwMDB9_fintofinto', organizzazione: 'studio' } })).codice, 400);
  const si = await chiedi('/api/diretta', { azione: 'prova', id: 'sentry', campi: { token: SN, organizzazione: 'studio', host: '' } });
  assert.equal(si.codice, 200, si.testo);
  assert.match(si.json.messaggio, /^Sentry collegato: Studio Esempio/);
  const s = await finita('sentry');
  assert.deepEqual([s.riassunto.nonRisolti, s.riassunto.nuovi], [3, 1]);
  assert.deepEqual(s.riassunto.problemi.map((p) => [p.titolo, p.volte, p.persone, p.link]), [['TypeError: prezzo è undefined', 42, 7, 'https://studio.sentry.io/issues/1/']]);
  const pagina = JSON.stringify(await tutto());
  assert.ok(!pagina.includes(SN) && !pagina.includes(SEGRETO));
  assert.ok(!file().includes(SN));
});

test('niente rete interna: un server di Sentry scelto da te che porta alla rete di casa o dell\'ufficio non si chiama', async (t) => {
  // niente fetch finto: la strada vera, con un DNS finto che risponde con un indirizzo della rete interna. Nessuna
  // connessione parte: il controllo ferma prima.
  const risolti = [];
  const prove = { risolvi: async (nome) => { risolti.push(nome); return [{ address: '10.1.2.3', family: 4 }]; }, tempoMs: 3000 };
  const { chiedi, tutto, file } = await accendi(t, { prove });
  const r = await chiedi('/api/diretta', { azione: 'prova', id: 'sentry', campi: { token: SN, organizzazione: 'studio', host: 'sentry.azienda.example' } });
  assert.equal(r.codice, 400);
  assert.match(r.json.errore, /rete interna/);
  assert.deepEqual(risolti, ['sentry.azienda.example']);
  // un indirizzo scritto non arriva nemmeno al DNS
  const ip = await chiedi('/api/diretta', { azione: 'prova', id: 'sentry', campi: { token: SN, organizzazione: 'studio', host: '192.168.1.10' } });
  assert.equal(ip.codice, 400);
  assert.equal(risolti.length, 1);
  assert.equal((await tutto()).dirette.sentry.collegata, false);
  assert.ok(!r.testo.includes(SN) && !ip.testo.includes(SN) && !file().includes(SN));
});

test('anche una lettura non riuscita conta per il minimo: «Rileggi adesso» subito dopo non richiama il servizio', async (t) => {
  // GitHub risponde alla prova, poi la ricerca delle PR va in errore: la prima lettura non riesce
  const { prove } = serviziFinti();
  const ricerche = [];
  const fetch = async (url, opzioni = {}) => {
    const u = new URL(url);
    if (u.host === 'api.github.com' && u.pathname === '/search/issues') {
      ricerche.push(u.href);
      return new Response('{"message":"Server Error"}', { status: 503, headers: { 'content-type': 'application/json' } });
    }
    return prove.fetch(url, opzioni);
  };
  const { chiedi, tutto } = await accendi(t, { prove: { ...prove, fetch } });
  assert.equal((await chiedi('/api/diretta', { azione: 'prova', id: 'github', campi: { token: GH } })).codice, 200);
  let gh;
  for (let i = 0; i < 200 && !(gh = (await tutto()).dirette.github)?.errore; i += 1) await pausa(25);
  assert.ok(gh.errore, 'la prima lettura non è riuscita e lo dice');
  assert.equal(gh.letta, null);
  const prima = ricerche.length;
  assert.ok(prima >= 1);
  const presto = await chiedi('/api/diretta', { azione: 'rileggi', id: 'github' });
  assert.equal(presto.codice, 429);
  assert.match(presto.json.errore, /^Ho provato a leggere GitHub da poco: per stare nei limiti di GitHub la prossima lettura si può fare fra 15 minuti\.$/);
  await pausa(50);
  assert.equal(ricerche.length, prima, 'GitHub non è stato richiamato');
});
