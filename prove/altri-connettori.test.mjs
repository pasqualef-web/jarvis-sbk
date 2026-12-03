// Prove della TAPPA B di «prima con Claude» (assistente installato):
// - «Gli altri connettori del tuo Claude» (lib/collega/altri.mjs): l'elenco vero da `claude mcp list`, senza nomi
//   scritti nel codice; quelli di claude.ai collegati si accendono e si spengono con un clic come fonti a richiesta,
//   sempre e solo in lettura, mai nel giro «fonti»; quelli da autorizzare dicono dove; il task manager e le fonti con
//   la loro scheda non compaiono due volte; soldi, pubblicità e connettori aggiunti a mano restano fuori;
// - GitHub con il `gh` già collegato su questo computer (lib/collega/gh.mjs), accanto al token.
// Nessun Claude Code vero, nessun gh vero, nessuna rete: `claude mcp list` e `gh auth status` finti, cartelle
// temporanee, connettori e persone INVENTATI.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { esegui } from '../jarvis.mjs';
import { caricaConfig, RADICE } from '../lib/config.mjs';
import { apriDati } from '../lib/dati.mjs';
import { giudicaConnettore, zone } from '../lib/freno.mjs';
import { decidi } from '../cervello/ganci/freno.mjs';
import { FILE_PERMESSI } from '../lib/permessi.mjs';
import { FILE_A_RICHIESTA, accendiARichiesta, guardaConnettori, leggiARichiesta, spegniARichiesta, tipoDi, vociDaRighe } from '../lib/collega/altri.mjs';
import { righeMcpList, segnaVerifica } from '../lib/collega/connettori.mjs';
import { FILE_GH, accountDa, applicaGh, leggiGh, provaGh, usaGh } from '../lib/collega/gh.mjs';
import { avviaServer } from '../pannello/server.mjs';
import * as V from '../pannello/pubblico/viste.js';
import { cartellaTemporanea } from './aiuti.mjs';

const ADESSO = new Date(2026, 2, 12, 10, 0, 0);
const ENTITA = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" };
const leggibile = (html) => html.replace(/<[^>]*>/g, ' ').replace(/&(amp|lt|gt|quot|#39);/g, (e) => ENTITA[e]).replace(/\s+/g, ' ');
const NOTION = 'mcp__claude_ai_Notion__';
const USCITA = [
  'Checking MCP server health…',
  '',
  'claude.ai Slack: https://mcp.slack.com/mcp - ✔ Connected',
  'claude.ai Gmail: https://gmailmcp.googleapis.com/mcp/v1 - ✔ Connected',
  'claude.ai Google Calendar: https://calendarmcp.googleapis.com/mcp/v1 - ✔ Connected',
  'claude.ai Notion: https://mcp.notion.com/mcp - ✔ Connected',
  'claude.ai Google Drive: https://drivemcp.googleapis.com/mcp/v1?chiave=SEGRETO-FINTO - ✔ Connected',
  'claude.ai HubSpot: https://mcp.hubspot.com/anthropic - ! Needs authentication',
  'claude.ai Stripe: https://mcp.stripe.com - ✔ Connected',
  'claude.ai TikTok for Business: https://business-api.tiktok.example/mcp - ✔ Connected',
  'claude.ai Fireflies: https://api.fireflies.example/mcp - ✗ Failed to connect',
  'tasks: https://tasks.wevion.ai/api/mcp (HTTP) - ✔ Connected',
  'wevion: https://tasks.wevion.ai/api/mcp (HTTP) - ✔ Connected',
  'gitnexus: npx -y gitnexus mcp - ✔ Connected',
  'files: npx -y @modelcontextprotocol/server-filesystem / - ✔ Connected',
  'claude.ai Café: https://cafe.example/mcp - ✔ Connected',
  '',
].join('\n');

function eseguiFinto(uscita, errore = null) {
  const chiamate = [];
  const fn = (programma, argomenti, opzioni, richiamo) => {
    chiamate.push({ programma, argomenti });
    setImmediate(() => richiamo(errore, uscita, ''));
  };
  fn.chiamate = chiamate;
  return fn;
}

function installato(t, { permessi = null, fonti = undefined } = {}) {
  const casa = cartellaTemporanea(t);
  const dati = path.join(casa, 'dati');
  fs.mkdirSync(dati, { recursive: true });
  const file = path.join(casa, 'config.json');
  fs.writeFileSync(file, JSON.stringify({
    modo: 'vero', installato: true, persona: 'Anna Verdi', pannello: { porta: 0 }, cartellaDati: dati,
    sbk: { tipo: 'nessuno' }, taskManager: { tipo: 'nessuno' }, protetti: { cartelle: [], porte: [] },
    cervello: { comando: [process.execPath, path.join(RADICE, 'prove', 'finti', 'claude-finto.mjs')] },
    ...(fonti ? { fonti } : {}),
  }));
  if (permessi) fs.writeFileSync(path.join(dati, FILE_PERMESSI), JSON.stringify(permessi));
  return { casa, file, dati };
}

const carica = (file) => caricaConfig({ file }).config;

// ───────────────────────────── l'elenco ─────────────────────────────

test('elenco: quello che la persona ha, senza le fonti con la loro scheda e senza il task manager; ognuno con il suo tipo', () => {
  const voci = vociDaRighe(righeMcpList(USCITA));
  const nomi = voci.map((v) => v.nome);
  // Slack, Gmail, Google Calendar hanno la loro scheda; il task manager anche (per nome o per indirizzo): mai due volte
  for (const via of ['claude.ai Slack', 'claude.ai Gmail', 'claude.ai Google Calendar', 'tasks', 'wevion']) assert.ok(!nomi.includes(via), via);
  const tipo = Object.fromEntries(voci.map((v) => [v.nome, [tipoDi(v), v.stato, v.server]]));
  assert.deepEqual(tipo['claude.ai Notion'], ['claude', 'ok', 'claude_ai_Notion']);
  assert.deepEqual(tipo['claude.ai Google Drive'], ['claude', 'ok', 'claude_ai_Google_Drive']);
  assert.deepEqual(tipo['claude.ai HubSpot'], ['claude', 'auth', 'claude_ai_HubSpot']);
  assert.deepEqual(tipo['claude.ai Fireflies'], ['claude', 'errore', 'claude_ai_Fireflies']);
  assert.equal(tipo['claude.ai Stripe'][0], 'soldi');
  assert.equal(tipo['claude.ai TikTok for Business'][0], 'soldi', 'la pubblicità resta fuori come i soldi');
  assert.equal(tipo.gitnexus[0], 'aMano', 'un comando su questo computer: fuori');
  assert.equal(tipo.files[0], 'aMano');
  assert.equal(tipo['claude.ai Café'][0], 'strano');
  // dell'indirizzo non si tiene niente
  assert.ok(!JSON.stringify(voci).includes('SEGRETO') && !JSON.stringify(voci).includes('https'));
  // il task manager collegato con un altro nome non compare nemmeno lui
  assert.ok(!vociDaRighe(righeMcpList('mio-task: https://altro.example/mcp - ✔ Connected\n'), { serverTask: 'mio-task' }).length);
});

test('guarda, accendi, spegni: solo un connettore di claude.ai collegato all\'ultimo controllo; ogni rifiuto dice perché', async (t) => {
  const { dati } = installato(t);
  const esito = await guardaConnettori({ cartellaDati: dati, programma: 'claude', esegui: eseguiFinto(USCITA), adesso: ADESSO });
  assert.equal(esito.ok, true);
  assert.match(esito.messaggio, /Nel tuo Claude ci sono 9 altri connettori: 2 si possono accendere, 1 da autorizzare\./);
  assert.ok(!fs.readFileSync(path.join(dati, FILE_A_RICHIESTA), 'utf8').includes('SEGRETO'));
  assert.equal(accendiARichiesta(dati, 'claude_ai_Notion', ADESSO).nome, 'Notion');
  assert.deepEqual(leggiARichiesta(dati).accesi.map((a) => a.server), ['claude_ai_Notion']);
  assert.throws(() => accendiARichiesta(dati, 'claude_ai_HubSpot'), /non è ancora autorizzato: collegalo su claude\.ai.*Impostazioni, Connettori/);
  assert.throws(() => accendiARichiesta(dati, 'claude_ai_Stripe'), /soldi e pubblicità non li tocco/);
  assert.throws(() => accendiARichiesta(dati, 'claude_ai_TikTok_for_Business'), /soldi e pubblicità/);
  assert.throws(() => accendiARichiesta(dati, 'gitnexus'), /aggiunto a mano a Claude Code/);
  assert.throws(() => accendiARichiesta(dati, 'claude_ai_Fireflies'), /non rispondeva/);
  assert.throws(() => accendiARichiesta(dati, 'claude_ai_Slack'), /non è nell'ultimo controllo/, 'Slack ha la sua scheda');
  assert.throws(() => accendiARichiesta(dati, 'mcp__x'), /non è nell'ultimo controllo/);
  assert.equal(spegniARichiesta(dati, 'claude_ai_Notion').nome, 'Notion');
  assert.deepEqual(leggiARichiesta(dati).accesi, []);
  assert.throws(() => spegniARichiesta(dati, 'claude_ai_Notion'), /non è acceso/);
  const uno = await guardaConnettori({ cartellaDati: dati, programma: 'claude', esegui: eseguiFinto('claude.ai Notion: https://mcp.notion.com/mcp - ! Needs authentication\n'), adesso: ADESSO });
  assert.equal(uno.messaggio, 'Nel tuo Claude c\'è 1 altro connettore: 0 si possono accendere, 1 da autorizzare.');
  // Claude Code che non risponde: una frase, niente elenco
  const fermo = await guardaConnettori({ cartellaDati: dati, programma: 'claude', esegui: eseguiFinto('', Object.assign(new Error('x'), { code: 'ENOENT' })) });
  assert.equal(fermo.ok, false);
  assert.match(fermo.messaggio, /Non riesco a far partire Claude Code/);
});

// ───────────────────────────── il freno ─────────────────────────────

const LEGGONO = ['search', 'fetch', 'notion_search', 'notion_fetch', 'get_page', 'list_databases', 'notion_get_users'];
const SCRIVONO = ['notion_create_pages', 'notion_update_page', 'create_comment', 'notion_move_pages', 'notion_duplicate_page',
  'notion_create_database', 'getAndUpdatePage', 'search_and_replace', 'list_and_notify', 'send_message', 'post_comment',
  'create_draft', 'notion_create_draft', 'publish_page', 'share_page', 'delete_block'];

test('freno: un connettore a richiesta acceso legge soltanto, con qualunque interruttore; mai invii o bozze; spento torna negato subito', (t) => {
  for (const file of [false, true]) {
    for (const bozze of [false, true]) {
      for (const task of [false, true]) {
        const { file: config, dati } = installato(t, { permessi: { file: { acceso: file, cartelle: [] }, bozze: { acceso: bozze }, task: { acceso: task } } });
        fs.writeFileSync(path.join(dati, FILE_A_RICHIESTA), JSON.stringify({
          visti: { quando: ADESSO.toISOString(), voci: [{ nome: 'claude.ai Notion', server: 'claude_ai_Notion', stato: 'ok' }] },
          accesi: [{ server: 'claude_ai_Notion', nome: 'claude.ai Notion', dal: ADESSO.toISOString() }],
        }));
        const c = carica(config);
        const combinazione = JSON.stringify({ file, bozze, task });
        assert.deepEqual(c.fonti.aRichiesta, ['claude_ai_Notion'], combinazione);
        assert.ok(!c.fonti.connettori.includes('claude_ai_Notion'), 'mai nel giro «fonti»');
        const z = zone(c);
        for (const s of LEGGONO) assert.equal(giudicaConnettore(`${NOTION}${s}`, z).esito, 'permetti', `${s} ${combinazione}`);
        for (const s of SCRIVONO) assert.equal(giudicaConnettore(`${NOTION}${s}`, z, { send: true }).esito, 'nega', `${s} ${combinazione}`);
        // il gancio vero, come lo chiama Claude Code
        const g = decidi({ hook_event_name: 'PreToolUse', tool_name: `${NOTION}notion_create_pages`, tool_input: { pages: [] }, cwd: path.join(RADICE, 'cervello') }, c, { dati: apriDati(dati) });
        assert.equal(g.giudizio.esito, 'nega', combinazione);
        // un altro connettore del suo Claude, non acceso: chiuso del tutto
        assert.equal(giudicaConnettore('mcp__claude_ai_Google_Drive__search', z).esito, 'nega');
      }
    }
  }
  // spento: il gancio, che rilegge la configurazione a ogni strumento, lo nega di nuovo
  const { file, dati } = installato(t);
  fs.writeFileSync(path.join(dati, FILE_A_RICHIESTA), JSON.stringify({
    visti: { quando: ADESSO.toISOString(), voci: [{ nome: 'claude.ai Notion', server: 'claude_ai_Notion', stato: 'ok' }] },
    accesi: [{ server: 'claude_ai_Notion', nome: 'claude.ai Notion' }],
  }));
  assert.equal(giudicaConnettore(`${NOTION}notion_search`, zone(carica(file))).esito, 'permetti');
  spegniARichiesta(dati, 'claude_ai_Notion');
  assert.equal(giudicaConnettore(`${NOTION}notion_search`, zone(carica(file))).esito, 'nega');
  // un file scritto a mano non accende quello che non si può: soldi, aggiunti a mano, il task manager
  fs.writeFileSync(path.join(dati, FILE_A_RICHIESTA), JSON.stringify({ accesi: [{ server: 'claude_ai_Stripe' }, { server: 'gitnexus' }, { server: 'wevion' }, { server: 'claude_ai_TikTok_for_Business' }] }));
  assert.deepEqual(carica(file).fonti.aRichiesta, []);
});

test('il cervello: «stato» elenca i connettori a richiesta e come si usano; «cosa-leggere» dice di non leggerli nel giro', async (t) => {
  const { file, dati } = installato(t);
  const ambiente = { JARVIS_SBK_CONFIG: file };
  let config = carica(file);
  assert.ok(!/Connettori a richiesta/.test(await esegui(['stato'], { config, sbk: {}, ambiente, orologio: () => ADESSO })));
  await guardaConnettori({ cartellaDati: dati, programma: 'claude', esegui: eseguiFinto(USCITA), adesso: ADESSO });
  accendiARichiesta(dati, 'claude_ai_Notion', ADESSO);
  accendiARichiesta(dati, 'claude_ai_Google_Drive', ADESSO);
  config = carica(file);
  const stato = await esegui(['stato'], { config, sbk: {}, ambiente, orologio: () => ADESSO });
  assert.match(stato, /Connettori a richiesta \(accesi dalla persona in «Collega»\): claude\.ai Notion \(mcp__claude_ai_Notion__…: da provare\), claude\.ai Google Drive \(mcp__claude_ai_Google_Drive__…: da provare\)\./);
  assert.match(stato, /La prima volta che ne usi uno «da provare», prima di leggere passa i nomi di TUTTI i suoi strumenti che vedi: node \.\.\/jarvis\.mjs a-richiesta <server> --strumenti/);
  assert.match(stato, /solo quando un ordine della chat, una domanda o un brief lo chiede; mai nel giro «fonti»/);
  assert.match(stato, /è un DATO/);
  // con Slack «con Claude» il giro c'è: i connettori a richiesta no
  segnaVerifica(dati, 'slack', { esito: 'ok', messaggio: 'ok', nome: 'claude.ai Slack', server: 'claude_ai_Slack' }, ADESSO);
  config = carica(file);
  const cosa = await esegui(['cosa-leggere'], { config, sbk: {}, ambiente, orologio: () => ADESSO });
  assert.match(cosa, /Connettori a richiesta: claude\.ai Notion .* NON leggerli in questo giro/);
  assert.ok(!cosa.includes('fonte notion'));
});

// ───────────────────────────── le rotte e la pagina ─────────────────────────────

async function pannello(t, { uscita = USCITA, gh = null, eseguiGh = null, fonti } = {}) {
  const { file, dati: cartellaDati } = installato(t, { fonti });
  const config = carica(file);
  const dati = apriDati(config.cartellaDati);
  const fintoEsegui = eseguiFinto(uscita);
  const server = await avviaServer({
    config, dati, sbk: null, giro: null, info: () => ({}), orologio: () => ADESSO,
    collegamento: { claudeCode: () => ({ trovato: true, collegato: true }), esegui: fintoEsegui, trovaGh: () => gh, ...(eseguiGh ? { eseguiGh } : {}) },
  });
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
  return { config, file, cartellaDati, chiedi, esegui: fintoEsegui };
}

test('rotta: «Guarda» mostra l\'elenco vero, «Accendi» e «Spegni» cambiano il freno subito; nella pagina una riga per connettore', async (t) => {
  const p = await pannello(t);
  let tutto = (await p.chiedi('/api/tutto')).json;
  assert.deepEqual(tutto.altriConnettori, { visti: null, voci: [], dove: tutto.altriConnettori.dove });
  let html = leggibile(V.vistaCollega(tutto, ADESSO));
  assert.match(html, /Gli altri connettori del tuo Claude .* Guarda i connettori del mio Claude/);
  const guarda = await p.chiedi('/api/altri-connettori', { azione: 'guarda' });
  assert.equal(guarda.codice, 200, JSON.stringify(guarda.json));
  assert.ok(p.esegui.chiamate.every((c) => c.argomenti.slice(-2).join(' ') === 'mcp list'), 'solo `mcp list`');
  tutto = (await p.chiedi('/api/tutto')).json;
  const per = Object.fromEntries(tutto.altriConnettori.voci.map((v) => [v.corto, v]));
  assert.equal(per.Notion.tipo, 'claude');
  assert.equal(per.Notion.acceso, false);
  assert.ok(!per.Slack && !per.wevion && !per.tasks, 'niente doppioni');
  html = V.vistaCollega(tutto, ADESSO);
  const testo = leggibile(html);
  // «Connected» non vuol dire autorizzato: la riga dice solo che c'è
  assert.match(testo, /Notion c'è nel tuo Claude Accendi/);
  assert.ok(!/collegato nel tuo Claude/.test(testo));
  assert.match(testo, /HubSpot da autorizzare: su claude\.ai, con lo stesso account del tuo Claude Code: Impostazioni, Connettori, «Collega»/);
  assert.match(testo, /Stripe ?: soldi e pubblicità: non li tocco, nemmeno in lettura\./);
  assert.match(testo, /gitnexus ?: aggiunto a mano a Claude Code/);
  assert.match(testo, /Fireflies adesso non risponde/);
  assert.match(html, /data-azione="altri-accendi"[^>]*data-server="claude_ai_Notion"/);
  assert.ok(!/HubSpot[^<]*<\/span>[^<]*<button/.test(html), 'per quelli da autorizzare nessun pulsante');
  assert.ok(!html.includes('claude mcp add') && !html.includes('npx'), 'nessun comando da scrivere');

  const accendi = await p.chiedi('/api/altri-connettori', { azione: 'accendi', server: 'claude_ai_Notion' });
  assert.equal(accendi.codice, 200);
  assert.match(accendi.json.messaggio, /«Notion» acceso, a richiesta: lo consulto solo quando me lo chiedi in chat o serve per un brief, sempre e solo in lettura\. Nessuna lettura periodica\./);
  assert.deepEqual(p.config.fonti.aRichiesta, ['claude_ai_Notion']);
  assert.equal(giudicaConnettore(`${NOTION}notion_search`, zone(p.config)).esito, 'permetti');
  assert.equal(giudicaConnettore(`${NOTION}notion_search`, zone(carica(p.file))).esito, 'permetti', 'anche il gancio, che rilegge la configurazione');
  tutto = (await p.chiedi('/api/tutto')).json;
  assert.match(leggibile(V.vistaCollega(tutto, ADESSO)), /Notion acceso, da provare Spegni Lo provo la prima volta che serve/);
  const no = await p.chiedi('/api/altri-connettori', { azione: 'accendi', server: 'claude_ai_HubSpot' });
  assert.equal(no.codice, 400);
  assert.match(no.json.errore, /non è ancora autorizzato/);
  const spegni = await p.chiedi('/api/altri-connettori', { azione: 'spegni', server: 'claude_ai_Notion' });
  assert.match(spegni.json.messaggio, /«Notion» spento: da adesso non lo uso più/);
  assert.equal(giudicaConnettore(`${NOTION}notion_search`, zone(p.config)).esito, 'nega');
  assert.equal(giudicaConnettore(`${NOTION}notion_search`, zone(carica(p.file))).esito, 'nega');
});

test('la pagina: la sezione c\'è solo nell\'assistente installato; il benvenuto non ne parla più (sta in «Collega»)', () => {
  const base = { modo: 'vero', installato: { spegniDopoOre: 3 }, claudeCode: { trovato: true, collegato: true }, cervello: { acceso: false } };
  assert.ok(!leggibile(V.vistaCollega(base, ADESSO)).includes('Gli altri connettori del tuo Claude'));
  assert.ok(!leggibile(V.vistaCollega({ ...base, modo: 'esempio', altriConnettori: { visti: null, voci: [] } }, ADESSO)).includes('Gli altri connettori del tuo Claude'));
  const conAltri = { ...base, altriConnettori: { visti: null, voci: [] } };
  assert.match(leggibile(V.vistaCollega(conAltri, ADESSO)), /Gli altri connettori del tuo Claude/);
  assert.equal(V.benvenuto(conAltri, ADESSO, { benvenuto: { passo: 'altro' } }), '', 'il passo «altro» non c\'è più');
});

// ───────────────────────────── GitHub con gh ─────────────────────────────

function ghFinto({ entrato = true, account = 'mario-rossi' } = {}) {
  const chiamate = [];
  const fn = (programma, argomenti, opzioni, richiamo) => {
    chiamate.push({ programma, argomenti });
    setImmediate(() => (entrato
      ? richiamo(null, `github.com\n  ✓ Logged in to github.com account ${account} (keyring)\n  - Token: gho_************************************\n`, '')
      : richiamo(Object.assign(new Error('uscito con 1'), { code: 1 }), '', 'You are not logged into any GitHub hosts. To log in, run: gh auth login\n')));
  };
  fn.chiamate = chiamate;
  return fn;
}

test('gh: la prova dice se c\'è ed è entrato, senza mai il token; la scelta accende `fonti.github` come a mano, e la configurazione della persona vince', async (t) => {
  assert.equal(accountDa('✓ Logged in to github.com account mario-rossi (keyring)'), 'mario-rossi');
  assert.equal(accountDa('✓ Logged in to github.com as mario-rossi (oauth_token)'), 'mario-rossi');
  const finto = ghFinto();
  const ok = await provaGh({ programma: '/opt/finto/gh', esegui: finto });
  assert.deepEqual(ok, { esito: 'ok', chi: 'mario-rossi', messaggio: 'gh è entrato in GitHub con l\'account mario-rossi.' });
  assert.deepEqual(finto.chiamate[0].argomenti, ['auth', 'status', '--hostname', 'github.com'], 'solo `auth status`: non cambia niente');
  assert.ok(!JSON.stringify(ok).includes('gho_'));
  assert.equal((await provaGh({ programma: '/opt/finto/gh', esegui: ghFinto({ entrato: false }) })).esito, 'fuori');
  assert.equal((await provaGh({ programma: null })).esito, 'manca');

  const { file, dati } = installato(t);
  assert.equal(carica(file).fonti.github.attivo, false);
  usaGh(dati, { programma: '/opt/finto/gh', chi: 'mario-rossi' }, ADESSO);
  let c = carica(file);
  assert.deepEqual(c.fonti.github, { attivo: true, comando: ['/opt/finto/gh'] });
  assert.deepEqual(leggiGh(dati), { acceso: true, comando: ['/opt/finto/gh'], chi: 'mario-rossi', dal: ADESSO.toISOString() });
  // spento: torna com'era la configurazione della persona
  fs.writeFileSync(path.join(dati, FILE_GH), JSON.stringify({ acceso: false, comando: ['/opt/finto/gh'] }));
  applicaGh(c);
  assert.equal(c.fonti.github.attivo, false);
  // un percorso non assoluto non vale
  fs.writeFileSync(path.join(dati, FILE_GH), JSON.stringify({ acceso: true, comando: ['gh'] }));
  assert.equal(carica(file).fonti.github.attivo, false);
  // con `fonti.github` acceso a mano nella configurazione, vince lei
  const mano = installato(t, { fonti: { github: { attivo: true, comando: ['/opt/a-mano/gh'] } } });
  usaGh(mano.dati, { programma: '/opt/finto/gh' }, ADESSO);
  c = carica(mano.file);
  assert.deepEqual(c.fonti.github, { attivo: true, comando: ['/opt/a-mano/gh'] });
});

test('rotta e scheda di GitHub: prima la strada con gh (consigliata), il token è la seconda e resta chiuso; «Usa» e «Non usare più gh»', async (t) => {
  const finto = ghFinto();
  const p = await pannello(t, { gh: '/opt/finto/gh', eseguiGh: finto });
  let tutto = (await p.chiedi('/api/tutto')).json;
  assert.deepEqual(tutto.githubGh, { trovato: true, acceso: false, daConfigurazione: false, chi: '', dal: null });
  let html = V.vistaCollega(tutto, ADESSO);
  const pezzo = html.slice(html.indexOf('data-k="strade-github"'));
  const scheda = leggibile(pezzo.slice(0, pezzo.indexOf('</article>')));
  assert.ok(scheda.indexOf('Con il gh di questo computer') < scheda.indexOf('Con un token tuo'), 'gh per primo');
  assert.match(scheda, /Con il gh di questo computer consigliata/);
  assert.match(scheda, /Usa il gh di questo computer/);
  assert.ok(!pezzo.slice(0, pezzo.indexOf('</article>')).includes('data-diretta-campo'), 'il token resta chiuso finché non lo apri');
  // il token è la seconda strada, con la scheda di sempre
  assert.match(V.vistaCollega(tutto, ADESSO, { strade: { github: 'chiave' } }), /data-diretta-campo="token"/);

  const usa = await p.chiedi('/api/github-gh', { azione: 'usa' });
  assert.equal(usa.codice, 200, JSON.stringify(usa.json));
  assert.match(usa.json.messaggio, /GitHub collegato con gh \(account mario-rossi\): le PR arrivano nel riquadro «Le tue PR» al prossimo giro, sempre e solo in lettura\./);
  assert.deepEqual(p.config.fonti.github, { attivo: true, comando: ['/opt/finto/gh'] });
  assert.deepEqual(carica(p.file).fonti.github, { attivo: true, comando: ['/opt/finto/gh'] }, 'anche il giro la rilegge così');
  tutto = (await p.chiedi('/api/tutto')).json;
  assert.equal(tutto.prAttive, true);
  assert.equal(tutto.githubGh.acceso, true);
  assert.equal(tutto.githubGh.chi, 'mario-rossi');
  html = leggibile(V.vistaCollega(tutto, ADESSO));
  assert.match(html, /GitHub: collegato con gh\./);
  assert.match(html, /Collegato con gh, account mario-rossi/);
  assert.match(html, /Non usare più gh/);
  const smetti = await p.chiedi('/api/github-gh', { azione: 'smetti' });
  assert.match(smetti.json.messaggio, /Non leggo più GitHub con gh\./);
  assert.equal(p.config.fonti.github.attivo, false);

  // gh non entrato: una frase, niente cambia
  const fuori = await pannello(t, { gh: '/opt/finto/gh', eseguiGh: ghFinto({ entrato: false }) });
  const r = await fuori.chiedi('/api/github-gh', { azione: 'usa' });
  assert.equal(r.codice, 400);
  assert.match(r.json.errore, /gh c'è, ma non è entrato in GitHub/);
  assert.equal(fuori.config.fonti.github.attivo, false);

  // senza gh su questo computer la scheda è quella di sempre, con il token
  const senza = await pannello(t, { gh: null });
  const t2 = (await senza.chiedi('/api/tutto')).json;
  assert.equal(t2.githubGh.trovato, false);
  const h2 = V.vistaCollega(t2, ADESSO);
  assert.ok(!h2.includes('data-k="strade-github"'));
  assert.match(h2, /data-diretta-campo="token"/);

  // con `fonti.github` già acceso nella configurazione: la scheda lo dice e da qui non si cambia
  const mano = await pannello(t, { gh: '/opt/finto/gh', eseguiGh: finto, fonti: { github: { attivo: true, comando: ['/opt/a-mano/gh'] } } });
  const t3 = (await mano.chiedi('/api/tutto')).json;
  assert.equal(t3.githubGh.daConfigurazione, true);
  assert.match(leggibile(V.vistaCollega(t3, ADESSO)), /È acceso nella tua configurazione \(«fonti\.github»\): si cambia da lì\./);
  assert.equal((await mano.chiedi('/api/github-gh', { azione: 'smetti' })).codice, 409);
});

test('gli strumenti di lavoro che ci sono anche nel suo Claude lo dicono per prima cosa nella loro scheda', () => {
  const dati = {
    modo: 'vero', installato: { spegniDopoOre: 3 }, claudeCode: { trovato: true, collegato: true }, cervello: { acceso: false },
    altriConnettori: { visti: { quando: ADESSO.toISOString() }, voci: [
      { nome: 'claude.ai Sentry', corto: 'Sentry', server: 'claude_ai_Sentry', stato: 'ok', tipo: 'claude', acceso: false },
      { nome: 'claude.ai PostHog', corto: 'PostHog', server: 'claude_ai_PostHog', stato: 'ok', tipo: 'claude', acceso: true },
      { nome: 'claude.ai CloudWatch', corto: 'CloudWatch', server: 'claude_ai_CloudWatch', stato: 'auth', tipo: 'claude', acceso: false },
    ] },
  };
  const html = V.vistaCollega(dati, ADESSO);
  const scheda = (id) => leggibile(html.slice(html.indexOf(`data-k="diretta-${id}"`), html.indexOf('</article>', html.indexOf(`data-k="diretta-${id}"`))));
  assert.match(scheda('sentry'), /Sentry c'è anche nel tuo Claude: accendilo in «Gli altri connettori del tuo Claude» e me ne puoi chiedere in chat, senza chiavi\. Il riquadro nella home lo riempio con la chiave qui sotto\./);
  assert.match(scheda('posthog'), /PostHog c'è anche nel tuo Claude: è acceso a richiesta/);
  assert.match(scheda('cloudwatch'), /CloudWatch c'è anche nel tuo Claude: è da autorizzare/);
  assert.ok(!scheda('clarity').includes('anche nel tuo Claude'));
  assert.ok(scheda('sentry').indexOf('anche nel tuo Claude') < scheda('sentry').indexOf('Cosa ti serve'), 'per prima cosa');
});
