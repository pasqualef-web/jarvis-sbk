// La TAPPA C di «prima con Claude», dall'inizio alla fine: Slack, posta e calendario letti «con Claude» (importati con
// `fonte slack|posta|calendario`, come fa il cervello) entrano nel registro; il pannello ne ricava «Di cosa si occupa
// ognuno» (lib/sbk/occupazioni.mjs, agganciata in `capitoSicuro`) e lo mostra in «Cosa ho capito di te», provvisorio
// finché la storia non è letta tutta. `capito()` non cambia. Nessun Claude vero, persone INVENTATE.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { esegui } from '../jarvis.mjs';
import { caricaConfig, RADICE } from '../lib/config.mjs';
import { apriDati } from '../lib/dati.mjs';
import { capito } from '../lib/collega/dirette.mjs';
import { ioDaiConnettori, salvaConnettore, segnaVerifica } from '../lib/collega/connettori.mjs';
import { leggiRegistro } from '../lib/sbk/ingresso.mjs';
import { avviaServer } from '../pannello/server.mjs';
import * as V from '../pannello/pubblico/viste.js';
import { cartellaTemporanea } from './aiuti.mjs';

const ADESSO = new Date(2026, 2, 12, 10, 0, 0);
const GIORNO = 86400000;
const ENTITA = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" };
const leggibile = (html) => html.replace(/<[^>]*>/g, ' ').replace(/&(amp|lt|gt|quot|#39);/g, (e) => ENTITA[e]).replace(/\s+/g, ' ');
const MARIO = { nome: 'Mario Rossi', email: 'mario@acme.example' };
const GIULIA = { nome: 'Giulia Conti', email: 'giulia@globex.example' };
const IO = { nome: 'Anna Verdi', email: 'anna@acme.example' };

function installato(t) {
  const casa = cartellaTemporanea(t);
  const dati = path.join(casa, 'dati');
  fs.mkdirSync(dati, { recursive: true });
  const file = path.join(casa, 'config.json');
  fs.writeFileSync(file, JSON.stringify({
    modo: 'vero', installato: true, persona: 'Anna Verdi', pannello: { porta: 0 }, cartellaDati: dati,
    sbk: { tipo: 'nessuno' }, taskManager: { tipo: 'nessuno' },
    cervello: { comando: [process.execPath, path.join(RADICE, 'prove', 'finti', 'claude-finto.mjs')] },
  }));
  return { file, dati };
}

function fileLavori(t, nome, contenuto) {
  const cartella = path.join(RADICE, 'cervello', 'lavori');
  fs.mkdirSync(cartella, { recursive: true });
  const file = path.join(cartella, `${nome}-${process.pid}.json`);
  fs.writeFileSync(file, JSON.stringify(contenuto));
  t.after(() => fs.rmSync(file, { force: true }));
  return file;
}

const SERVER = { slack: ['claude.ai Slack', 'claude_ai_Slack'], posta: ['claude.ai Gmail', 'claude_ai_Gmail'], calendario: ['claude.ai Google Calendar', 'claude_ai_Google_Calendar'] };

/** Le tre fonti «con Claude», collegate e lette una volta come le leggerebbe il cervello. */
async function treFontiLette(t) {
  const { file, dati } = installato(t);
  for (const [id, [nome, server]] of Object.entries(SERVER)) segnaVerifica(dati, id, { esito: 'ok', messaggio: 'ok', nome, server }, ADESSO);
  const config = caricaConfig({ file }).config;
  const ambiente = { JARVIS_SBK_CONFIG: file };
  const orologio = () => ADESSO;
  await esegui(['cosa-leggere'], { config, sbk: {}, ambiente, orologio });
  const giorni = (n) => new Date(ADESSO.getTime() - n * GIORNO).toISOString();
  const nuovo = [{ finestra: 'nuovo', completa: true }];
  await esegui(['fonte', 'slack', fileLavori(t, 'slack-occupa', {
    io: IO,
    messaggi: [
      { id: 'C0ORI0001:1773200000.000100', verso: 'ricevuto', quando: giorni(1), persone: [MARIO], titolo: '#progetto-orione' },
      { id: 'C0ORI0001:1773200100.000100', verso: 'inviato', quando: giorni(2), persone: [MARIO], titolo: '#progetto-orione' },
      { id: 'C0ORI0001:1773200200.000100', verso: 'ricevuto', quando: giorni(3), persone: [MARIO, GIULIA], titolo: '#progetto-orione' },
      { id: 'D0AAA0001:1773200300.000100', verso: 'ricevuto', quando: giorni(1), persone: [GIULIA], titolo: 'Messaggio diretto' },
      { id: 'C0VEN0002:1773200400.000100', verso: 'ricevuto', quando: giorni(2), persone: [GIULIA], titolo: '#vendite-globex' },
      { id: 'C0VEN0002:1773200500.000100', verso: 'ricevuto', quando: giorni(4), persone: [GIULIA], titolo: '#vendite-globex' },
    ],
    finestre: nuovo, chiamate: 3,
  })], { config, sbk: {}, ambiente, orologio });
  await esegui(['fonte', 'posta', fileLavori(t, 'posta-occupa', {
    io: IO,
    messaggi: [
      { id: '<a1@acme.example>', thread: 't1', verso: 'ricevuto', quando: giorni(2), oggetto: 'Preventivo Orione', persone: [MARIO] },
      { id: '<a2@acme.example>', thread: 't1', verso: 'inviato', quando: giorni(1), oggetto: 'Re: Preventivo Orione', persone: [MARIO] },
      { id: '<b1@globex.example>', thread: 't2', verso: 'ricevuto', quando: giorni(3), oggetto: 'Contratto Globex 2026', persone: [GIULIA] },
      { id: '<b2@globex.example>', thread: 't2', verso: 'inviato', quando: giorni(2), oggetto: 'R: Contratto Globex 2026', persone: [GIULIA] },
    ],
    finestre: nuovo, chiamate: 2,
  })], { config, sbk: {}, ambiente, orologio });
  await esegui(['fonte', 'calendario', fileLavori(t, 'calendario-occupa', {
    io: IO,
    riunioni: [
      { id: 'ori-1@google.com', titolo: 'Revisione progetto Orione', inizio: giorni(6), minuti: 30, partecipanti: [IO, MARIO] },
      { id: 'ori-2@google.com', titolo: 'Revisione progetto Orione', inizio: giorni(5), minuti: 30, partecipanti: [IO, MARIO] },
    ],
    finestre: [{ finestra: 'prossime', completa: true }, ...nuovo], chiamate: 1,
  })], { config, sbk: {}, ambiente, orologio });
  return { file, dati };
}

async function tuttoDal(t, file) {
  const config = caricaConfig({ file }).config;
  const server = await avviaServer({ config, dati: apriDati(config.cartellaDati), sbk: null, giro: null, info: () => ({}), orologio: () => ADESSO, collegamento: { claudeCode: () => ({ trovato: true, collegato: true }), trovaGh: () => null } });
  t.after(() => server.chiudi());
  return new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port: server.porta, path: '/api/tutto', headers: { Host: `127.0.0.1:${server.porta}`, 'X-Jarvis-Token': server.token } }, (r) => {
      const pezzi = [];
      r.on('data', (p) => pezzi.push(p));
      r.on('end', () => resolve(JSON.parse(Buffer.concat(pezzi).toString('utf8'))));
    }).on('error', reject);
  });
}

test('Slack, posta e calendario «con Claude» entrano in «Di cosa si occupa ognuno»; provvisorio con «Sto ancora leggendo la storia (N su 4)»', async (t) => {
  const { file } = await treFontiLette(t);
  const tutto = await tuttoDal(t, file);
  const per = Object.fromEntries(tutto.capito.occupazioni.map((p) => [p.nome, p]));
  // Mario: il canale, la riunione e l'oggetto dell'email (le risposte insieme all'originale); mai la persona stessa
  assert.deepEqual(per['Mario Rossi'].temi.map((x) => [x.tipo, x.testo, x.volte]), [
    ['canale', '#progetto-orione', 3], ['oggetto', 'Preventivo Orione', 2], ['riunione', 'Revisione progetto Orione', 2],
  ]);
  assert.deepEqual(per['Giulia Conti'].temi.map((x) => x.testo).sort(), ['#vendite-globex', 'Contratto Globex 2026']);
  assert.ok(!per['Anna Verdi'], 'la persona stessa no');
  assert.ok(!JSON.stringify(tutto.capito.occupazioni).includes('Messaggio diretto'));
  assert.deepEqual(tutto.capito.storia, { settimane: 4, lette: 1, finita: false });

  const html = leggibile(V.vistaCollega(tutto, ADESSO));
  assert.match(html, /Di cosa si occupa ognuno Mario Rossi : #progetto-orione · «Preventivo Orione» · «Revisione progetto Orione»/);
  assert.match(html, /Giulia Conti : /);
  assert.match(html, /provvisorio Sto ancora leggendo la storia \(1 su 4\): a ogni lettura diventa più preciso\./);
  // anche nel benvenuto, al passo «capito»
  assert.match(leggibile(V.benvenuto(tutto, ADESSO, { benvenuto: { passo: 'capito' } })), /Di cosa si occupa ognuno .* Sto ancora leggendo la storia \(1 su 4\)/);

  // `capito()` non cambia: la voce della pagina è la sua uscita, più le due voci nuove
  const config = caricaConfig({ file }).config;
  const { occupazioni, storia, ...resto } = tutto.capito;
  assert.ok(Array.isArray(occupazioni) && storia);
  assert.deepEqual(resto, JSON.parse(JSON.stringify(capito({ registro: leggiRegistro(config), io: ioDaiConnettori(config.cartellaDati, { nomi: [], email: [] }) }))));
});

test('storia letta tutta: niente più «Sto ancora leggendo»; senza fonti «con Claude» nessun conteggio della storia', async (t) => {
  const { file, dati } = await treFontiLette(t);
  for (const id of Object.keys(SERVER)) salvaConnettore(dati, id, (s) => { s.daLeggere = []; });
  const tutto = await tuttoDal(t, file);
  assert.equal(tutto.capito.storia.finita, true);
  const html = leggibile(V.vistaCollega(tutto, ADESSO));
  assert.match(html, /Di cosa si occupa ognuno Mario Rossi/);
  assert.ok(!html.includes('Sto ancora leggendo la storia'));
  // una pagina senza la voce (un server di prima) non si rompe
  const { occupazioni, storia, ...vecchio } = tutto.capito;
  assert.ok(occupazioni.length && storia);
  assert.ok(!leggibile(V.vistaCollega({ ...tutto, capito: vecchio }, ADESSO)).includes('Di cosa si occupa ognuno'));
  // fuori dall'assistente installato la storia «con Claude» non c'è
  const vuoto = installato(t);
  const t2 = await tuttoDal(t, vuoto.file);
  assert.ok(t2.capito === null || t2.capito.storia === null || t2.capito.storia === undefined);
});
