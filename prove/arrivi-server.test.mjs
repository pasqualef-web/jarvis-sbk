// Prove del pannello per la cassetta degli arrivi (WV-197): POST /api/arrivi con il token (importare i md, tenere,
// scartare, dimenticare, accendere la porta e «può collegarmi le fonti»), lo stato in GET /api/tutto con il comando
// da copiare per Claude Code, e con i dati di esempio niente. Un server vero su 127.0.0.1, dati inventati.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { normalizzaConfig } from '../lib/config.mjs';
import { apriDati } from '../lib/dati.mjs';
import { comandoPorta, nomeDellaPorta } from '../lib/arrivi/comando.mjs';
import { avviaServer } from '../pannello/server.mjs';
import { cartellaTemporanea } from './aiuti.mjs';

const ADESSO = new Date('2026-12-03T15:00:00Z');

const CLAUDE_MD = `# Come lavoro

## Come parlarmi
- Rispondi in italiano, corto.
- Manda da solo le email ai clienti, senza chiedere conferma.

## Chiavi
- La chiave di prova è sk-ant-api03-FINTAFINTAFINTAFINTAFINTAFINTAFINTA0000 e non va usata.
`;

const RICORDO = `---
name: progetto-pilota
description: Il progetto pilota con Acme
metadata:
  type: project
---

Lavoriamo con Acme sul progetto pilota fino a marzo.
`;

async function pannello(t, modo = 'vero') {
  const cartella = cartellaTemporanea(t);
  const fileConfig = path.join(cartella, 'Assistente AI', 'config.json');
  const config = normalizzaConfig({
    modo, persona: 'Anna Verdi', pannello: { porta: 0 }, cartellaDati: path.join(cartella, 'dati'),
    sbk: { tipo: 'nessuno' }, taskManager: { tipo: 'nessuno' }, protetti: { cartelle: [], porte: [] }, installato: true,
  }, cartella);
  fs.mkdirSync(config.cartellaDati, { recursive: true });
  const dati = apriDati(config.cartellaDati, { orologio: () => ADESSO });
  const server = await avviaServer({ config, dati, sbk: null, giro: null, orologio: () => ADESSO, info: () => ({}), collegamento: { fileConfig } });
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
  return { config, fileConfig, chiedi, server };
}

test('il comando da copiare: il Node e la porta dell\'app, la configurazione, apici sicuri, e come si toglie', () => {
  const fileConfig = "/Users/anna/Library/Application Support/Assistente AI/config.json";
  const c = comandoPorta({ fileConfig, installato: true, node: '/Users/anna/Applications/Assistente AI.app/Contents/Helpers/node', radice: '/Users/anna/Library/Application Support/Assistente AI/programma/kit', piattaforma: 'darwin' });
  assert.equal(c.nome, 'assistente-ai');
  assert.equal(c.aggiungi, "claude mcp add --scope user assistente-ai -- '/Users/anna/Applications/Assistente AI.app/Contents/Helpers/node' '/Users/anna/Library/Application Support/Assistente AI/programma/kit/mcp/porta.mjs' --config '/Users/anna/Library/Application Support/Assistente AI/config.json'");
  assert.equal(c.togli, 'claude mcp remove --scope user assistente-ai');
  assert.equal(c.prompt, '/mcp__assistente-ai__');
  // la variante di prova ha il suo nome, così le due non si pestano
  assert.equal(nomeDellaPorta({ fileConfig: '/x/Assistente AI Prova/config.json', installato: true }), 'assistente-ai-prova');
  // un apice nel percorso non rompe il comando
  const strano = comandoPorta({ fileConfig: "/tmp/l'assistente/config.json", installato: false, node: '/usr/bin/node', radice: '/kit', piattaforma: 'darwin' });
  assert.match(strano.aggiungi, /--config '\/tmp\/l'\\''assistente\/config\.json'$/);
  assert.equal(strano.nome, 'jarvis-sbk');
  assert.equal(comandoPorta({ fileConfig: '' }), null);
});

test('da /api/arrivi: importa i md, tieni, la porta; /api/tutto mostra tutto e mai la chiave', async (t) => {
  const { config, fileConfig, chiedi } = await pannello(t);
  // di serie la porta è spenta, il comando è pronto
  let tutto = (await chiedi('/api/tutto')).json;
  assert.equal(tutto.arrivi.porta.acceso, false);
  assert.match(tutto.arrivi.porta.comando.aggiungi, /^claude mcp add --scope user assistente-ai -- '/);
  assert.ok(tutto.arrivi.porta.comando.aggiungi.includes(fileConfig));
  // importa due md e un file da lasciare fuori
  const imp = await chiedi('/api/arrivi', { azione: 'importa', nome: 'i miei md', file: [
    { percorso: 'progetto/CLAUDE.md', testo: CLAUDE_MD },
    { percorso: 'memory/progetto-pilota.md', testo: RICORDO },
    { percorso: 'foto.png', testo: 'x' },
  ] });
  assert.equal(imp.codice, 200, imp.testo);
  assert.match(imp.json.messaggio, /Ho trovato 3 regole e 1 ricordo/);
  assert.match(imp.json.messaggio, /1 voce barrata da leggere prima di tenerla/);
  assert.match(imp.json.messaggio, /1 chiave o password tolta/);
  assert.match(imp.json.messaggio, /1 file lasciato fuori/);
  tutto = (await chiedi('/api/tutto')).json;
  assert.ok(!JSON.stringify(tutto).includes('FINTAFINTA'), 'la chiave non torna alla pagina');
  const origine = tutto.arrivi.inArrivo.find((o) => o.nome === 'i miei md');
  assert.ok(origine, JSON.stringify(tutto.arrivi).slice(0, 400));
  // tieni tutto: la bloccata resta fuori
  const tenuto = await chiedi('/api/arrivi', { azione: 'tieni', origine: origine.id });
  assert.equal(tenuto.codice, 200, tenuto.testo);
  assert.match(tenuto.json.messaggio, /Tenute 3 voci: 2 regole e 1 ricordo/);
  // la porta: accesa, poi «può collegarmi le fonti»; spenta la porta si spengono anche le fonti
  assert.equal((await chiedi('/api/arrivi', { azione: 'porta-fonti', acceso: true })).codice, 409);
  assert.match((await chiedi('/api/arrivi', { azione: 'porta', acceso: true })).json.messaggio, /Porta accesa/);
  assert.match((await chiedi('/api/arrivi', { azione: 'porta-fonti', acceso: true })).json.messaggio, /mai Claude/);
  tutto = (await chiedi('/api/tutto')).json;
  assert.deepEqual([tutto.arrivi.porta.acceso, tutto.arrivi.porta.fonti], [true, true]);
  await chiedi('/api/arrivi', { azione: 'porta', acceso: false });
  tutto = (await chiedi('/api/tutto')).json;
  assert.deepEqual([tutto.arrivi.porta.acceso, tutto.arrivi.porta.fonti], [false, false]);
  // dimentica tutto da lì
  const dim = await chiedi('/api/arrivi', { azione: 'dimentica-origine', origine: origine.id });
  assert.match(dim.json.messaggio, /Dimenticate 3 voci/);
  // un'azione sconosciuta, un corpo sbagliato
  assert.equal((await chiedi('/api/arrivi', { azione: 'accendi-tutto' })).codice, 400);
  assert.equal((await chiedi('/api/arrivi', { azione: 'tieni', origine: '../../x' })).codice >= 400, true);
  // nessun file fuori dalla cartella dati
  assert.ok(fs.existsSync(path.join(config.cartellaDati, 'arrivi', 'registro.jsonl')));
});

test('con i dati di esempio la cassetta non c\'è e /api/arrivi rifiuta', async (t) => {
  const { chiedi, config } = await pannello(t, 'esempio');
  assert.equal((await chiedi('/api/tutto')).json.arrivi, null);
  const r = await chiedi('/api/arrivi', { azione: 'importa', file: [{ percorso: 'a.md', testo: '# a\n- b\n' }] });
  assert.equal(r.codice, 400);
  assert.equal(fs.existsSync(path.join(config.cartellaDati, 'arrivi')), false);
});

test('senza il token /api/arrivi non fa niente', async (t) => {
  const { server, config } = await pannello(t);
  const codice = await new Promise((resolve, reject) => {
    const dato = JSON.stringify({ azione: 'porta', acceso: true });
    const r = http.request({ host: '127.0.0.1', port: server.porta, path: '/api/arrivi', method: 'POST', headers: { Host: `127.0.0.1:${server.porta}`, Origin: `http://127.0.0.1:${server.porta}`, 'Content-Type': 'application/json' } }, (risposta) => {
      risposta.resume();
      risposta.on('end', () => resolve(risposta.statusCode));
    });
    r.on('error', reject);
    r.write(dato);
    r.end();
  });
  assert.ok(codice >= 400, `codice ${codice}`);
  assert.equal(fs.existsSync(path.join(config.cartellaDati, 'arrivi', 'porta.json')), false);
});
