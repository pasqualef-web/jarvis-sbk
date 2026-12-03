// «Connected» non vuol dire autorizzato (visto dal vero il 3/12: `claude mcp list` diceva «✔ Connected» per Gmail e
// Google Calendar, ma nella sessione c'erano solo `authenticate` e `complete_authentication`, nessuno strumento di
// lettura). Quindi:
// - dopo «Verifica» la scheda non dice «collegata»: «da provare», finché la prima lettura non riesce;
// - se la lettura trova solo gli strumenti per entrare la scheda passa a «da autorizzare», con il gesto in parole
//   semplici e «Riprova»; se nessuno strumento legge, «non utilizzabile». Vale per Slack, posta, calendario e per gli
//   altri connettori a richiesta;
// - `authenticate` e `complete_authentication` restano negati al cervello, con qualunque interruttore.
// E la prima lettura del task manager: collegato e mai letto, l'ordine «fonti» parte subito quando il cervello si
// accende. Nessun Claude vero, nessun connettore vero, persone inventate.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { esegui } from '../jarvis.mjs';
import { caricaConfig, RADICE } from '../lib/config.mjs';
import { apriDati } from '../lib/dati.mjs';
import { aggiungiRiga } from '../lib/file.mjs';
import { importaTask } from '../lib/fonti.mjs';
import { eAccesso, giudicaConnettore, zone } from '../lib/freno.mjs';
import { creaGiro } from '../lib/giro.mjs';
import { decidi } from '../cervello/ganci/freno.mjs';
import { FILE_PERMESSI } from '../lib/permessi.mjs';
import { FILE_A_RICHIESTA, leggiARichiesta } from '../lib/collega/altri.mjs';
import { leggiConnettori, righeCosaLeggere, segnaVerifica } from '../lib/collega/connettori.mjs';
import { salvaSceltaTask } from '../lib/collega/taskmanager.mjs';
import { avviaServer } from '../pannello/server.mjs';
import * as V from '../pannello/pubblico/viste.js';
import { notaSlackConClaude } from '../pannello/pubblico/connettori.js';
import { cartellaTemporanea, orologioFinto } from './aiuti.mjs';

const ADESSO = new Date(2026, 2, 12, 10, 0, 0);
const ENTITA = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" };
const leggibile = (html) => html.replace(/<[^>]*>/g, ' ').replace(/&(amp|lt|gt|quot|#39);/g, (e) => ENTITA[e]).replace(/\s+/g, ' ');
const GMAIL = 'mcp__claude_ai_Gmail__';
const SOLO_ACCESSO = [`${GMAIL}authenticate`, `${GMAIL}complete_authentication`];
const SERVER = { slack: ['claude.ai Slack', 'claude_ai_Slack'], posta: ['claude.ai Gmail', 'claude_ai_Gmail'], calendario: ['claude.ai Google Calendar', 'claude_ai_Google_Calendar'] };

function installato(t, { permessi = null } = {}) {
  const casa = cartellaTemporanea(t);
  const dati = path.join(casa, 'dati');
  fs.mkdirSync(dati, { recursive: true });
  const file = path.join(casa, 'config.json');
  fs.writeFileSync(file, JSON.stringify({
    modo: 'vero', installato: true, persona: 'Anna Verdi', pannello: { porta: 0 }, cartellaDati: dati,
    sbk: { tipo: 'nessuno' }, taskManager: { tipo: 'nessuno' }, protetti: { cartelle: [], porte: [] },
    cervello: { comando: [process.execPath, path.join(RADICE, 'prove', 'finti', 'claude-finto.mjs')] },
    fonti: { minuti: 15, orario: { giorni: [1, 2, 3, 4, 5, 6, 7], dalle: '00:00', alle: '23:59' } },
  }));
  if (permessi) fs.writeFileSync(path.join(dati, FILE_PERMESSI), JSON.stringify(permessi));
  return { file, dati };
}

const carica = (file) => caricaConfig({ file }).config;

function fileLavori(t, nome, contenuto) {
  const cartella = path.join(RADICE, 'cervello', 'lavori');
  fs.mkdirSync(cartella, { recursive: true });
  const file = path.join(cartella, `${nome}-${process.pid}.json`);
  fs.writeFileSync(file, JSON.stringify(contenuto));
  t.after(() => fs.rmSync(file, { force: true }));
  return file;
}

async function pannello(t, file) {
  const config = carica(file);
  const dati = apriDati(config.cartellaDati);
  const server = await avviaServer({ config, dati, sbk: null, giro: null, info: () => ({}), orologio: () => ADESSO, collegamento: { claudeCode: () => ({ trovato: true, collegato: true }), trovaGh: () => null } });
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
  return { config, dati, chiedi };
}

const scheda = (html, id) => {
  const i = html.indexOf(`data-k="diretta-${id}"`);
  return leggibile(html.slice(i, html.indexOf('</article>', i)));
};

test('Gmail «Connected» ma senza accesso: «da provare» dopo la verifica, «da autorizzare» dopo la lettura, con il gesto e «Riprova»; poi «collegata»', async (t) => {
  const { file, dati } = installato(t);
  for (const id of ['posta', 'calendario']) segnaVerifica(dati, id, { esito: 'ok', messaggio: 'ok', nome: SERVER[id][0], server: SERVER[id][1] }, ADESSO);
  let p = await pannello(t, file);
  p.dati.scriviCervello(process.pid);
  t.after(() => p.dati.togliCervello(process.pid));

  // 1. dopo la verifica: il connettore c'è, «collegata» no
  let tutto = (await p.chiedi('/api/tutto')).json;
  let html = V.vistaCollega(tutto, ADESSO);
  assert.match(scheda(html, 'posta'), /Posta, con Claude da provare/);
  assert.match(scheda(html, 'posta'), /Il connettore «claude\.ai Gmail» c'è nel tuo Claude: lo provo alla prima lettura/);
  assert.ok(!/Collegato con il connettore/.test(scheda(html, 'posta')));
  assert.match(leggibile(html), /Posta: con Claude, da provare\./);
  assert.equal(V.fontiDaCollegare(tutto).voci.find((v) => v.id === 'posta').stato, 'in-attesa', 'nella barra: in attesa, non collegata');

  // 2. la lettura del cervello trova solo gli strumenti per entrare (com'è successo dal vero)
  const ambiente = { JARVIS_SBK_CONFIG: file };
  let config = carica(file);
  await esegui(['cosa-leggere'], { config, sbk: {}, ambiente, orologio: () => ADESSO });
  const esito = await esegui(['fonte', 'posta', fileLavori(t, 'posta-accesso', {
    autorizzare: true, strumenti: SOLO_ACCESSO,
    errore: 'connettore Gmail non autenticato in questo account: ci sono solo gli strumenti authenticate e complete_authentication',
  })], { config, sbk: {}, ambiente, orologio: () => ADESSO });
  assert.match(esito, /Gmail: da autorizzare/);
  // senza il segno «autorizzare» lo capisce lo stesso, dai nomi degli strumenti
  await esegui(['fonte', 'calendario', fileLavori(t, 'calendario-accesso', {
    strumenti: ['authenticate', 'complete_authentication'], finestre: [{ finestra: 'nuovo', completa: true }],
  })], { config, sbk: {}, ambiente, orologio: () => ADESSO });
  const scelte = leggiConnettori(dati);
  assert.equal(scelte.posta.blocco, 'autorizzare');
  assert.equal(scelte.calendario.blocco, 'autorizzare');
  assert.equal(scelte.posta.letta, null);
  assert.equal(scelte.calendario.letta, null, 'una lettura senza strumenti di lettura non è una lettura');

  tutto = (await p.chiedi('/api/tutto')).json;
  html = V.vistaCollega(tutto, ADESSO);
  const s = scheda(html, 'posta');
  assert.match(s, /Posta, con Claude da autorizzare/);
  assert.match(s, /Il connettore «claude\.ai Gmail» c'è nel tuo Claude, ma l'accesso a Gmail non è ancora stato dato: vedo solo gli strumenti per entrare, nessuno per leggere\. Dallo tu, così:/);
  assert.match(s, /Nella finestra del cervello \(nel Terminale, quella che finisce con «- cervello»\) scrivi \/mcp e premi Invio\. Scegli «claude\.ai Gmail», poi «Authenticate»/);
  assert.match(s, /Oppure apri i connettori di Claude \(su claude\.ai, Impostazioni, Connettori\): accanto a Gmail premi «Collega»/);
  assert.match(s, /Il cervello non entra al posto tuo/);
  assert.match(html.slice(html.indexOf('data-k="diretta-posta"')), /data-azione="connettore-rileggi"[^>]*>[\s\S]*?Riprova/);
  assert.ok(!/Collegato con il connettore|Rileggi adesso/.test(s));
  assert.match(scheda(html, 'calendario'), /Calendario, con Claude da autorizzare/);
  assert.match(leggibile(html), /Posta: con Claude, da autorizzare\./);
  // nella barra delle fonti: un errore che dice cosa fare, non «collegata»
  const voci = Object.fromEntries(V.fontiDaCollegare(tutto).voci.map((v) => [v.id, v]));
  assert.equal(voci.posta.stato, 'errore');
  assert.equal(voci.posta.dettaglio, 'da autorizzare: in Collega trovi come dare l\'accesso');

  // 3. finché non è autorizzato il giro non lo legge; «Riprova» lo fa riprovare adesso
  config = carica(file);
  assert.match(righeCosaLeggere({ config, adesso: new Date(ADESSO.getTime() + 3600000) }).join('\n'), /Gmail «con Claude»: adesso no \(da autorizzare/);
  const riprova = await p.chiedi('/api/connettore', { azione: 'rileggi', id: 'posta' });
  assert.equal(riprova.codice, 200);
  assert.match(riprova.json.messaggio, /Riprovo Gmail: il cervello guarda di nuovo il connettore/);
  assert.ok(p.dati.ordiniAperti().some((o) => o.tipo === 'fonti'));
  const righe = righeCosaLeggere({ config, adesso: ADESSO }).join('\n');
  assert.match(righe, /Gmail «con Claude» \(connettore «claude\.ai Gmail»\): leggilo tu/);
  assert.match(righe, /Riprova dopo un connettore che non si poteva usare: in «strumenti» scrivi i nomi di TUTTI gli strumenti/);
  assert.match(righe, /vedi solo authenticate e complete_authentication .* non chiamarli \(sono negati\), scrivi nel file solo «autorizzare»: true/);

  // 4. la persona ha dato l'accesso: la lettura vede gli strumenti di lettura e la scheda diventa «collegata»
  await esegui(['fonte', 'posta', fileLavori(t, 'posta-ok', {
    io: { nome: 'Anna Verdi', email: 'anna@acme.example' },
    strumenti: [`${GMAIL}search_threads`, `${GMAIL}get_thread`, ...SOLO_ACCESSO],
    messaggi: [{ id: '<a1@acme.example>', thread: 't1', verso: 'ricevuto', quando: new Date(ADESSO.getTime() - 86400000).toISOString(), oggetto: 'Preventivo', persone: [{ nome: 'Mario Rossi', email: 'mario@acme.example' }] }],
    finestre: [{ finestra: 'nuovo', completa: true }], chiamate: 2,
  })], { config, sbk: {}, ambiente, orologio: () => ADESSO });
  assert.equal(leggiConnettori(dati).posta.blocco, null);
  p = await pannello(t, file);
  tutto = (await p.chiedi('/api/tutto')).json;
  html = V.vistaCollega(tutto, ADESSO);
  assert.match(scheda(html, 'posta'), /Posta, con Claude collegata/);
  assert.match(scheda(html, 'posta'), /Collegato con il connettore «claude\.ai Gmail» del tuo Claude/);
  assert.equal(V.fontiDaCollegare(tutto).voci.find((v) => v.id === 'posta').stato, 'collegata');
  assert.match(scheda(html, 'posta'), /Nel connettore il cervello vede 4 strumenti: usa solo i 2 che leggono, gli altri sono negati/);
});

test('Slack «Connected» senza nessuno strumento che legge: «non utilizzabile», e il giro non lo rilegge a ritmo', async (t) => {
  const { file, dati } = installato(t);
  segnaVerifica(dati, 'slack', { esito: 'ok', messaggio: 'ok', nome: SERVER.slack[0], server: SERVER.slack[1] }, ADESSO);
  let config = carica(file);
  const ambiente = { JARVIS_SBK_CONFIG: file };
  await esegui(['cosa-leggere'], { config, sbk: {}, ambiente, orologio: () => ADESSO });
  const esito = await esegui(['fonte', 'slack', fileLavori(t, 'slack-senza', { strumenti: ['mcp__claude_ai_Slack__slack_send_message', 'mcp__claude_ai_Slack__slack_add_reaction'], messaggi: [] })], { config, sbk: {}, ambiente, orologio: () => ADESSO });
  assert.match(esito, /Slack: il connettore non ha strumenti di lettura/);
  assert.equal(leggiConnettori(dati).slack.blocco, 'senza-lettura');
  const p = await pannello(t, file);
  const tutto = (await p.chiedi('/api/tutto')).json;
  const html = V.vistaCollega(tutto, ADESSO);
  assert.match(scheda(html, 'slack'), /Slack, con Claude non utilizzabile/);
  assert.match(scheda(html, 'slack'), /fra i suoi strumenti nessuno legge soltanto: così non lo posso usare/);
  // il riquadro dei messaggi di Slack non dice «nessun messaggio» come se lo leggesse
  assert.match(leggibile(notaSlackConClaude(tutto, ADESSO)), /Slack con Claude non si può ancora usare \(non utilizzabile\): in Collega trovi cosa fare\./);

  // il giro: con l'unico connettore bloccato nessun ordine «fonti» a ritmo (ce n'è uno solo all'accensione, e basta)
  const orologio = orologioFinto(ADESSO.toISOString());
  const d = apriDati(config.cartellaDati, { orologio });
  config = carica(file);
  const sbk = new Proxy({}, { get: (_o, nome) => async () => { throw new Error(`SBK non si chiama (${String(nome)})`); } });
  const giro = creaGiro({ config, dati: d, sbk, orologio });
  d.scriviCervello(process.pid);
  t.after(() => d.togliCervello(process.pid));
  aggiungiRiga(path.join(config.cartellaDati, 'freno.jsonl'), { quando: orologio().toISOString(), esito: 'nega', cosa: 'Bash: echo prova-del-freno-di-jarvis-sbk', motivo: 'Prova del freno riuscita.', prova: true });
  await giro.gira();
  const aperti = () => d.ordiniPerCervello({ tutti: true }).filter((o) => o.tipo === 'fonti');
  assert.equal(aperti().length, 1, 'la prima lettura all\'accensione (Slack non è mai stato letto)');
  for (const o of aperti()) {
    d.prendiOrdine(o.id);
    d.chiudiOrdine(o.id, { stato: 'fatto', esito: 'non utilizzabile' });
  }
  for (let i = 0; i < 4; i += 1) {
    orologio.avanti(31);
    await giro.gira();
  }
  assert.equal(aperti().length, 0, 'un connettore che non si può usare non fa ordini ogni mezz\'ora');
});

test('il freno: authenticate e complete_authentication negati sempre, con ogni interruttore, in ogni connettore e anche se elencati fra quelli di lettura', (t) => {
  assert.ok(eAccesso('authenticate') && eAccesso('complete_authentication') && eAccesso('getAuthToken') && eAccesso('oauth_start'));
  assert.ok(!eAccesso('list_authors') && !eAccesso('search_threads'));
  for (const file of [false, true]) {
    for (const bozze of [false, true]) {
      for (const task of [false, true]) {
        const casa = installato(t, { permessi: { file: { acceso: file, cartelle: [] }, bozze: { acceso: bozze }, task: { acceso: task } } });
        for (const id of ['slack', 'posta', 'calendario']) segnaVerifica(casa.dati, id, { esito: 'ok', messaggio: 'ok', nome: SERVER[id][0], server: SERVER[id][1] }, ADESSO);
        fs.writeFileSync(path.join(casa.dati, FILE_A_RICHIESTA), JSON.stringify({
          visti: { quando: ADESSO.toISOString(), voci: [{ nome: 'claude.ai Notion', server: 'claude_ai_Notion', stato: 'ok' }] },
          accesi: [{ server: 'claude_ai_Notion', nome: 'claude.ai Notion', dal: ADESSO.toISOString() }],
        }));
        const c = carica(casa.file);
        // anche se qualcuno li scrivesse fra gli strumenti di lettura
        c.fonti.strumentiLettura.push(`${GMAIL}authenticate`, 'mcp__claude_ai_Notion__authenticate');
        const z = zone(c);
        const combinazione = JSON.stringify({ file, bozze, task });
        for (const server of ['claude_ai_Slack', 'claude_ai_Gmail', 'claude_ai_Google_Calendar', 'claude_ai_Notion']) {
          for (const strumento of ['authenticate', 'complete_authentication']) {
            const g = giudicaConnettore(`mcp__${server}__${strumento}`, z);
            assert.equal(g.esito, 'nega', `${server} ${strumento} ${combinazione}`);
            assert.match(g.motivo, /lo dà la persona, non tu/);
          }
        }
        // il gancio vero, come lo chiama Claude Code
        const g = decidi({ hook_event_name: 'PreToolUse', tool_name: `${GMAIL}authenticate`, tool_input: {}, cwd: path.join(RADICE, 'cervello') }, c, { dati: apriDati(casa.dati) });
        assert.equal(g.giudizio.esito, 'nega', combinazione);
        // e nei permessi della sessione, per nome
        assert.ok(c.fonti.strumentiNegati.includes(`${GMAIL}authenticate`) && c.fonti.strumentiNegati.includes(`${GMAIL}complete_authentication`));
        // la lettura resta aperta
        assert.equal(giudicaConnettore(`${GMAIL}search_threads`, z).esito, 'permetti');
      }
    }
  }
});

test('gli altri connettori: «da provare» finché il cervello non li usa; con solo gli strumenti per entrare «da autorizzare», con il gesto e «Riprova»', async (t) => {
  const { file, dati } = installato(t);
  fs.writeFileSync(path.join(dati, FILE_A_RICHIESTA), JSON.stringify({
    visti: { quando: ADESSO.toISOString(), voci: [{ nome: 'claude.ai Notion', server: 'claude_ai_Notion', stato: 'ok' }, { nome: 'claude.ai Google Drive', server: 'claude_ai_Google_Drive', stato: 'ok' }] },
    accesi: [{ server: 'claude_ai_Notion', nome: 'claude.ai Notion', dal: ADESSO.toISOString() }, { server: 'claude_ai_Google_Drive', nome: 'claude.ai Google Drive', dal: ADESSO.toISOString() }],
  }));
  const ambiente = { JARVIS_SBK_CONFIG: file };
  const config = carica(file);
  let stato = await esegui(['stato'], { config, sbk: {}, ambiente, orologio: () => ADESSO });
  assert.match(stato, /claude\.ai Notion \(mcp__claude_ai_Notion__…: da provare\)/);

  // il cervello lo usa la prima volta: vede solo gli strumenti per entrare
  const fuori = await esegui(['a-richiesta', 'claude_ai_Notion', '--strumenti', 'mcp__claude_ai_Notion__authenticate,mcp__claude_ai_Notion__complete_authentication'], { config, sbk: {}, ambiente, orologio: () => ADESSO });
  assert.match(fuori, /«Notion»: segnato da autorizzare\. Non usarlo/);
  // l'altro ha strumenti che leggono: si usa
  const ok = await esegui(['a-richiesta', 'claude_ai_Google_Drive', '--strumenti', 'search,fetch,create_file'], { config, sbk: {}, ambiente, orologio: () => ADESSO });
  assert.match(ok, /«Google Drive»: 3 strumenti visti, 2 leggono/);
  assert.equal(leggiARichiesta(dati).accesi.find((a) => a.server === 'claude_ai_Notion').blocco, 'autorizzare');
  stato = await esegui(['stato'], { config, sbk: {}, ambiente, orologio: () => ADESSO });
  assert.match(stato, /claude\.ai Notion \(mcp__claude_ai_Notion__…: DA AUTORIZZARE, non usarlo\), claude\.ai Google Drive \(mcp__claude_ai_Google_Drive__…\)/);
  // uno spento o mai acceso no
  await assert.rejects(esegui(['a-richiesta', 'claude_ai_HubSpot', '--strumenti', 'search'], { config, sbk: {}, ambiente, orologio: () => ADESSO }), /non è fra i connettori a richiesta accesi/);

  const p = await pannello(t, file);
  let tutto = (await p.chiedi('/api/tutto')).json;
  let html = V.vistaCollega(tutto, ADESSO);
  let testo = leggibile(html);
  assert.match(testo, /Notion da autorizzare Riprova Spegni L'ho provato: c'è, ma l'accesso a Notion non è ancora stato dato \(vedo solo gli strumenti per entrare\)\. Dallo tu: nella finestra del cervello .* scrivi \/mcp, scegli «claude\.ai Notion», poi «Authenticate»/);
  assert.match(testo, /Google Drive acceso, a richiesta Spegni/);
  assert.match(html, /data-azione="altri-riprova"[^>]*data-server="claude_ai_Notion"/);

  // «Riprova»: torna «da provare», la prossima volta che serve si riprova
  const r = await p.chiedi('/api/altri-connettori', { azione: 'riprova', server: 'claude_ai_Notion' });
  assert.equal(r.codice, 200);
  assert.match(r.json.messaggio, /«Notion» lo riprovo la prossima volta che serve/);
  tutto = (await p.chiedi('/api/tutto')).json;
  testo = leggibile(V.vistaCollega(tutto, ADESSO));
  assert.match(testo, /Notion acceso, da provare Spegni/);
  // e il freno, intanto, nega sempre gli strumenti per entrare
  assert.equal(giudicaConnettore('mcp__claude_ai_Notion__authenticate', zone(carica(file))).esito, 'nega');
});

test('il task manager collegato e mai letto: la prima lettura parte subito quando il cervello si accende, una volta per accensione', async (t) => {
  const { file, dati } = installato(t);
  salvaSceltaTask(dati, (s) => { s.acceso = true; s.server = 'tasks'; s.dal = ADESSO.toISOString(); });
  const config = carica(file);
  assert.equal(config.taskManager.tipo, 'fonti');
  const orologio = orologioFinto(new Date(ADESSO.getTime() + 60000).toISOString());
  const d = apriDati(config.cartellaDati, { orologio });
  const sbk = new Proxy({}, { get: (_o, nome) => async () => { throw new Error(`SBK non si chiama (${String(nome)})`); } });
  const giro = creaGiro({ config, dati: d, sbk, orologio });
  const accendi = () => {
    d.togliCervello(process.pid);
    d.scriviCervello(process.pid);
    aggiungiRiga(path.join(config.cartellaDati, 'freno.jsonl'), { quando: orologio().toISOString(), esito: 'nega', cosa: 'Bash: echo prova-del-freno-di-jarvis-sbk', motivo: 'Prova del freno riuscita.', prova: true });
  };
  t.after(() => d.togliCervello(process.pid));
  const aperti = () => d.ordiniPerCervello({ tutti: true }).filter((o) => o.tipo === 'fonti');
  const chiudi = () => {
    for (const o of aperti()) {
      if (o.stato === 'nuovo') d.prendiOrdine(o.id);
      d.chiudiOrdine(o.id, { stato: 'fatto', esito: 'lette' });
    }
  };
  // un ordine del ritmo poco fa, poi il cervello si spegne e si riaccende: il ritmo direbbe «fra un'ora»
  accendi();
  await giro.gira();
  assert.equal(aperti().length, 1);
  chiudi();
  orologio.avanti(5);
  accendi();
  await giro.gira();
  assert.equal(aperti().length, 1, 'mai letto: subito, senza aspettare il ritmo');
  chiudi();
  orologio.avanti(2);
  await giro.gira();
  assert.equal(aperti().length, 0, 'una volta per accensione: se la lettura non riesce non si insiste');
  // letto: riaccendere il cervello non fa più partire niente prima del ritmo
  importaTask(d, { task: [{ codice: 'T-1', titolo: 'Preparare il preventivo', stato: 'da fare' }] }, { stati: config.fonti.statiTask });
  orologio.avanti(2);
  accendi();
  await giro.gira();
  assert.equal(aperti().length, 0);
});
