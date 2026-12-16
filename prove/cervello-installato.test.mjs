// Prove del cervello nell'assistente installato e della memoria che si vede e si cancella:
// - Claude Code c'è? È collegato? (case finte, niente programma vero);
// - «Accendi il cervello»: la finestra con `node cervello/sessione.mjs`, il Node dell'installazione nel PATH, la
//   configurazione giusta (un terminale finto: nessuna finestra vera, nessun Claude Code vero);
// - «Spegni il cervello»: la sessione (con il Claude finto) si chiude da sola;
// - le rotte del pannello, le viste (benvenuto, Personalizza, «La tua memoria»);
// - la memoria: dimentica una persona, un argomento, tutto; chi è dimenticato non torna con le letture dopo.
// Persone, aziende e dati sono INVENTATI.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { sessione } from '../cervello/sessione.mjs';
import {
  accendiCervello, ambienteDelCervello, capisciLogin, chiediSpegnimentoCervello, claudeCodePronto, claudeCodeQui, comandoPerEntrare,
  FILE_PROBLEMA_CERVELLO, FILE_SPEGNI_CERVELLO, loginClaudeCode, segnaProblemaCervello,
} from '../lib/accensione.mjs';
import { statoCervello } from '../lib/cervello.mjs';
import { cervelloPartito, controllaSveglia, leggiErroreCervello, segnaVita } from '../lib/sveglia.mjs';
import { normalizzaConfig, RADICE } from '../lib/config.mjs';
import { apriDati } from '../lib/dati.mjs';
import { ErroreJarvis } from '../lib/errori.mjs';
import { importaScheda } from '../lib/fonti.mjs';
import { chiavePersona, dimenticaArgomento, dimenticaPersona, dimenticaTutto, leggiDimenticati, memoriaPerLaPagina, senzaDimenticati } from '../lib/memoria.mjs';
import { aggiungiStorico, leggiRegistro } from '../lib/sbk/ingresso.mjs';
import { rigaTerminale, apriTerminale } from '../lib/terminale.mjs';
import { avviaServer, componiTutto } from '../pannello/server.mjs';
import * as V from '../pannello/pubblico/viste.js';
import { cartellaTemporanea } from './aiuti.mjs';

const CLAUDE_FINTO = path.join(RADICE, 'prove', 'finti', 'claude-finto.mjs');
const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
const ADESSO = new Date('2026-03-12T09:00:00Z');
const ENTITA = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" };
const leggibile = (html) => html.replace(/<[^>]*>/g, ' ').replace(/&(amp|lt|gt|quot|#39);/g, (e) => ENTITA[e]).replace(/\s+/g, ' ');

/** Uno storico come lo passa il cervello (o le letture del pannello): chi, quando, su cosa. */
function storico() {
  const giulia = { nome: 'Giulia Conti', email: 'giulia.conti@globex.example' };
  const marco = { nome: 'Marco Ferri', email: 'marco.ferri@globex.example' };
  const io = { nome: 'Anna Verdi', email: 'anna.verdi@studio.example' };
  return {
    riunioni: [
      { id: 'r1', titolo: 'Revisione progetto alfa', inizio: '2026-03-10T10:00:00Z', minuti: 30, partecipanti: [giulia, marco, io] },
      { id: 'r2', titolo: 'Revisione progetto alfa', inizio: '2026-03-11T10:00:00Z', minuti: 30, partecipanti: [giulia, io] },
    ],
    messaggi: [
      { fonte: 'slack', id: 'm1', quando: '2026-03-11T15:00:00Z', verso: 'ricevuto', persone: [giulia], titolo: '#progetto-alfa' },
      { fonte: 'slack', id: 'm2', quando: '2026-03-11T16:00:00Z', verso: 'ricevuto', persone: [marco], titolo: '#progetto-alfa' },
    ],
  };
}

function configVera(t, extra = {}) {
  const cartella = cartellaTemporanea(t);
  return normalizzaConfig({
    modo: 'vero', persona: 'Anna Verdi', pannello: { porta: 0 }, cartellaDati: path.join(cartella, 'dati'),
    giro: { minuti: 5, minutiPrimaRiunione: 30, giorniSilenzio: 7 }, sbk: { tipo: 'nessuno' }, taskManager: { tipo: 'nessuno' },
    protetti: { cartelle: [], porte: [] }, ...extra,
  }, cartella);
}

test('Claude Code qui: c\'è (anche solo in ~/.local/bin) ed è collegato quando ci sono le credenziali del suo account', (t) => {
  const casa = cartellaTemporanea(t);
  const senza = { PATH: '' };
  assert.deepEqual(claudeCodeQui({ ambiente: senza, casa, sistema: 'win32' }), { trovato: false, programma: null, collegato: false });
  fs.mkdirSync(path.join(casa, '.local', 'bin'), { recursive: true });
  fs.writeFileSync(path.join(casa, '.local', 'bin', 'claude.exe'), '');
  const c = claudeCodeQui({ ambiente: senza, casa, sistema: 'win32' });
  assert.deepEqual([c.trovato, c.programma, c.collegato], [true, path.join(casa, '.local', 'bin', 'claude.exe'), false]);
  // entrato con l'account: la configurazione con l'account…
  fs.writeFileSync(path.join(casa, '.claude.json'), JSON.stringify({ oauthAccount: { emailAddress: 'anna@studio.example' } }));
  assert.equal(claudeCodeQui({ ambiente: senza, casa, sistema: 'win32' }).collegato, true);
  // …oppure il file delle credenziali
  fs.rmSync(path.join(casa, '.claude.json'));
  assert.equal(claudeCodeQui({ ambiente: senza, casa, sistema: 'win32' }).collegato, false);
  fs.mkdirSync(path.join(casa, '.claude'));
  fs.writeFileSync(path.join(casa, '.claude', '.credentials.json'), '{}');
  assert.equal(claudeCodeQui({ ambiente: senza, casa, sistema: 'win32' }).collegato, true);
});

test('«Accendi il cervello»: la finestra lancia la sessione con il Node dell\'installazione nel PATH e la stessa configurazione', async (t) => {
  const config = configVera(t, { installato: true });
  fs.mkdirSync(config.cartellaDati, { recursive: true });
  // una richiesta di spegnimento rimasta da prima: si toglie, se no spegnerebbe subito la sessione nuova
  chiediSpegnimentoCervello(config.cartellaDati, ADESSO);
  const aperte = [];
  await accendiCervello({
    config, fileConfig: 'C:\\Casa di prova\\config.json', node: 'C:\\App di prova\\node\\node.exe', ambiente: { Path: 'C:\\Windows', ALTRO: 'x' },
    apriTerminale: async (cosa) => { aperte.push(cosa); return { comando: 'x' }; },
  });
  assert.equal(fs.existsSync(path.join(config.cartellaDati, FILE_SPEGNI_CERVELLO)), false);
  assert.equal(aperte.length, 1);
  const a = aperte[0];
  assert.deepEqual(a.comando, ['C:\\App di prova\\node\\node.exe', path.join('cervello', 'sessione.mjs')]);
  assert.equal(a.cartella, RADICE);
  assert.equal(a.finale, null, 'niente «premi un tasto»: spenta la sessione, la finestra si chiude');
  assert.match(a.titolo, /cervello$/);
  assert.equal(a.ambiente.JARVIS_SBK_CONFIG, 'C:\\Casa di prova\\config.json');
  assert.equal(a.ambiente.ALTRO, 'x');
  const percorso = Object.entries(a.ambiente).filter(([k]) => k.toLowerCase() === 'path');
  assert.equal(percorso.length, 1, 'una voce sola per il PATH');
  assert.match(percorso[0][1], new RegExp(`^${path.dirname('C:\\App di prova\\node\\node.exe').replace(/[\\.]/g, (c) => `\\${c}`)}[;:]C:\\\\Windows$`));
  // gli argomenti passano il controllo del terminale (niente spazi): il percorso con spazi è la cartella di partenza
  assert.doesNotThrow(() => rigaTerminale({ programma: a.comando[0], argomenti: a.comando.slice(1), sistema: 'win32', finale: null }));
  assert.deepEqual(ambienteDelCervello({ PATH: '/usr/bin' }, { node: '/opt/app/node/bin/node', sistema: 'linux' }), { PATH: '/opt/app/node/bin:/usr/bin' });
});

test('il terminale: senza frase finale niente «premi un tasto», e la cartella di partenza arriva al processo', async () => {
  const con = rigaTerminale({ programma: 'C:\\Programmi\\gh.exe', argomenti: ['auth', 'login'], titolo: 'GitHub', sistema: 'win32' });
  assert.match(con.argomenti[0], /& pause/);
  const senza = rigaTerminale({ programma: 'C:\\App di prova\\node.exe', argomenti: ['cervello\\sessione.mjs'], titolo: 'Orsa - cervello', sistema: 'win32', finale: null });
  assert.doesNotMatch(senza.argomenti[0], /pause|echo/);
  assert.match(senza.argomenti[0], /"C:\\App di prova\\node\.exe" cervello\\sessione\.mjs/);
  const lanciati = [];
  const lancia = (programma, argomenti, opzioni) => {
    lanciati.push(opzioni);
    return { once: (evento, fn) => { if (evento === 'spawn') setImmediate(fn); }, unref: () => {} };
  };
  await apriTerminale({ comando: [process.execPath, 'cervello/sessione.mjs'], cartella: RADICE, finale: null, sistema: 'win32', lancia });
  assert.equal(lanciati[0].cwd, RADICE);
});

test('«Spegni il cervello»: la sessione vede la richiesta, chiude Claude Code e toglie il segno', async (t) => {
  const cartella = cartellaTemporanea(t);
  const grezzo = {
    pannello: { porta: 0 }, cartellaDati: path.join(cartella, 'dati'), giro: { minuti: 5, minutiPrimaRiunione: 30, giorniSilenzio: 7 },
    sbk: { finto: true, comando: ['node', path.join(cartella, 'sbk-che-non-esiste.mjs')], cartellaDati: path.join(cartella, 'sbk-data'), tempoMassimoSecondi: 20 },
    taskManager: { tipo: 'nessuno' }, cervello: { comando: ['node', CLAUDE_FINTO], argomenti: [] },
  };
  const file = path.join(cartella, 'config.json');
  fs.writeFileSync(file, JSON.stringify(grezzo));
  const config = normalizzaConfig(grezzo, cartella);
  const dati = apriDati(config.cartellaDati);
  const inizio = Date.now();
  // il Claude finto resterebbe acceso 30 secondi
  const inCorso = sessione({ config, fileConfig: file, ambiente: { ...process.env, FINTO_CLAUDE_MS: '30000' }, stdio: 'ignore' });
  await pausa(800);
  assert.equal(statoCervello(dati).acceso, true);
  chiediSpegnimentoCervello(config.cartellaDati);
  await inCorso;
  assert.ok(Date.now() - inizio < 10000, `spento in ${Date.now() - inizio} ms`);
  assert.equal(statoCervello(dati).acceso, false);
  assert.equal(fs.existsSync(path.join(config.cartellaDati, FILE_SPEGNI_CERVELLO)), false, 'la richiesta è stata tolta');
});

test('la memoria: si vede (io no), si dimentica una persona o un argomento, e chi è dimenticato non torna con le letture dopo', (t) => {
  const config = configVera(t);
  fs.mkdirSync(config.cartellaDati, { recursive: true });
  aggiungiStorico({ config, json: storico(), adesso: ADESSO });
  const io = { nomi: ['Anna Verdi'], email: ['anna.verdi@studio.example'] };
  const m = memoriaPerLaPagina(config.cartellaDati, { io });
  assert.deepEqual(m.persone.map((p) => [p.nome, p.email, p.volte]), [['Giulia Conti', 'giulia.conti@globex.example', 3], ['Marco Ferri', 'marco.ferri@globex.example', 2]]);
  assert.deepEqual(m.argomenti.map((a) => [a.testo, a.volte]), [['#progetto-alfa', 2], ['Revisione progetto alfa', 2]]);
  assert.deepEqual(m.quante, { riunioni: 2, messaggi: 2 });

  dimenticaPersona(config.cartellaDati, 'giulia.conti@globex.example');
  const dopo = memoriaPerLaPagina(config.cartellaDati, { io });
  assert.deepEqual(dopo.persone.map((p) => p.nome), ['Marco Ferri']);
  // nel registro Giulia non c'è più: né fra i partecipanti, né fra le persone; il messaggio solo suo è andato
  const reg = JSON.stringify(leggiRegistro(config));
  assert.ok(!reg.includes('giulia'), 'Giulia è uscita dal registro');
  // e subito anche dai file che SBK legge, senza aspettare la lettura dopo
  for (const nome of ['contatti.json', 'interazioni.json', 'posta.json', 'calendario.json']) {
    assert.ok(!fs.readFileSync(path.join(config.cartellaDati, 'sbk-ingresso', nome), 'utf8').includes('giulia'), nome);
  }
  assert.equal(dopo.quante.messaggi, 1);
  // la lettura dopo la riporta: non entra
  aggiungiStorico({ config, json: storico(), adesso: ADESSO });
  assert.ok(!JSON.stringify(leggiRegistro(config)).includes('giulia'));
  assert.deepEqual(memoriaPerLaPagina(config.cartellaDati, { io }).persone.map((p) => p.nome), ['Marco Ferri']);
  // e il cervello non può rimetterla con una scheda
  const dati = apriDati(config.cartellaDati);
  assert.throws(() => importaScheda(dati, { nome: 'Giulia Conti', email: 'giulia.conti@globex.example' }), (e) => e instanceof ErroreJarvis && /dalla sua memoria/.test(e.message));
  // nemmeno da un'altra strada (le schede chieste a SBK passano da ricordaPersona), e una scheda rimasta non si mostra
  dati.ricordaPersona({ nome: 'Giulia Conti', email: 'giulia.conti@globex.example' });
  const schede = path.join(config.cartellaDati, 'persone.json');
  assert.ok(!fs.existsSync(schede) || !fs.readFileSync(schede, 'utf8').includes('giulia'));
  fs.writeFileSync(path.join(config.cartellaDati, 'persone.json'), JSON.stringify({ persone: { 'giulia conti': { nome: 'Giulia Conti', email: 'giulia.conti@globex.example' } } }));
  assert.ok(!memoriaPerLaPagina(config.cartellaDati, { io }).persone.some((p) => p.nome === 'Giulia Conti'));
  importaScheda(dati, { nome: 'Paolo Riva', email: 'paolo.riva@initech.example' });
  assert.ok(memoriaPerLaPagina(config.cartellaDati, { io }).persone.some((p) => p.nome === 'Paolo Riva' && p.scheda));

  dimenticaArgomento(config.cartellaDati, '#progetto-alfa');
  const senzaArgomento = memoriaPerLaPagina(config.cartellaDati, { io });
  assert.deepEqual(senzaArgomento.argomenti.map((a) => a.testo), ['Revisione progetto alfa']);
  aggiungiStorico({ config, json: storico(), adesso: ADESSO });
  assert.deepEqual(memoriaPerLaPagina(config.cartellaDati, { io }).argomenti.map((a) => a.testo), ['Revisione progetto alfa']);
  assert.deepEqual(leggiDimenticati(config.cartellaDati), { persone: ['giulia.conti@globex.example', 'nome:giulia conti'], argomenti: ['#progetto-alfa'] });

  // dimentica tutto: registro e schede vuoti; i dimenticati restano dimenticati
  dimenticaTutto(config.cartellaDati, ADESSO);
  const vuota = memoriaPerLaPagina(config.cartellaDati, { io });
  assert.equal(vuota.vuota, true);
  assert.equal(leggiDimenticati(config.cartellaDati).persone.length, 2);
  aggiungiStorico({ config, json: storico(), adesso: ADESSO });
  assert.deepEqual(memoriaPerLaPagina(config.cartellaDati, { io }).persone.map((p) => p.nome), ['Marco Ferri']);

  // le chiavi: email in minuscolo oppure «nome:»; un argomento senza «Re:» davanti
  assert.deepEqual([chiavePersona('Giulia.Conti@Globex.example'), chiavePersona('Giulia Conti'), chiavePersona('nome:giulia conti'), chiavePersona('  ')], ['giulia.conti@globex.example', 'nome:giulia conti', 'nome:giulia conti', '']);
  const filtrato = senzaDimenticati({ interazioni: { a: { title: 'Re: Offerta', participants: ['x@y.example'] }, b: { title: 'Altro', participants: ['x@y.example', 'z@y.example'] } }, persone: {} }, { persone: ['x@y.example'], argomenti: ['offerta'] });
  assert.deepEqual(filtrato.interazioni, { b: { title: 'Altro', participants: ['z@y.example'] } });
});

/** Il pannello installato, con un terminale finto e un Claude Code finto. */
async function pannello(t, { installato = true, modo = 'vero', claude = { trovato: true, collegato: true } } = {}) {
  const config = configVera(t, { modo, installato, ...(modo === 'vero' ? {} : { sbk: { finto: true, comando: ['node', 'non-esiste.mjs'], cartellaDati: 'sbk-data' } }) });
  const dati = apriDati(config.cartellaDati);
  const aperte = [];
  const stato = { claude };
  const server = await avviaServer({
    config, dati, sbk: null, giro: null, info: () => ({}),
    collegamento: { apriTerminale: async (cosa) => { aperte.push(cosa); return { comando: 'x' }; }, claudeCode: () => stato.claude, fileConfig: path.join(path.dirname(config.cartellaDati), 'config.json') },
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
  return { config, dati, aperte, stato, chiedi };
}

test('le rotte del cervello: si accende solo nell\'installato, con Claude Code presente e collegato; si spegne con una richiesta', async (t) => {
  const p = await pannello(t, { claude: { trovato: false, collegato: false } });
  const cc = (await p.chiedi('/api/tutto')).json.claudeCode;
  // nell'installato anche l'elenco degli account da scegliere (qui vuoto: Claude Code è finto) e il cambio da solo, spento
  assert.deepEqual([cc.trovato, cc.collegato, cc.account], [false, false, { cartella: '~/.claude, quello di serie', diSerie: true, elenco: [], automatico: false }]);
  // la frase per un'altra sessione di Claude Code, con il comando che la fa usare all'assistente
  assert.match(cc.altraSessione, /^Fai in modo che l'Assistente AI usi il Claude che stiamo usando: lancia ".*" ".*usa-questo-claude\.mjs"/);
  let r = await p.chiedi('/api/cervello', { azione: 'accendi' });
  assert.deepEqual([r.codice, /non c'è su questo computer/.test(r.json.errore)], [409, true]);
  p.stato.claude = { trovato: true, collegato: false };
  r = await p.chiedi('/api/cervello', { azione: 'accendi' });
  assert.deepEqual([r.codice, /non sei ancora entrato con il tuo account/.test(r.json.errore)], [409, true]);
  p.stato.claude = { trovato: true, collegato: true };
  r = await p.chiedi('/api/cervello', { azione: 'accendi' });
  assert.equal(r.codice, 200, JSON.stringify(r.json));
  assert.match(r.json.messaggio, /Accendo il cervello/);
  assert.equal(p.aperte.length, 1);
  assert.deepEqual(p.aperte[0].comando.slice(1), [path.join('cervello', 'sessione.mjs')]);
  assert.equal(p.aperte[0].ambiente.JARVIS_SBK_CONFIG, path.join(path.dirname(p.config.cartellaDati), 'config.json'));
  // acceso (il segno della sessione): non se ne accende un altro; «spegni» scrive la richiesta
  p.dati.scriviCervello(process.pid);
  r = await p.chiedi('/api/cervello', { azione: 'accendi' });
  assert.deepEqual([r.codice, r.json.errore], [409, 'Il cervello è già acceso.']);
  r = await p.chiedi('/api/cervello', { azione: 'spegni' });
  assert.equal(r.codice, 200);
  // su Windows la console si chiude da sola; sul Mac la finestra del Terminale di solito resta, ferma
  assert.equal(r.json.messaggio, process.platform === 'darwin'
    ? 'Spengo il cervello: fra un momento si ferma, poi chiudi pure la sua finestra del Terminale.'
    : 'Spengo il cervello: la sua finestra si chiude fra un momento.');
  assert.ok(fs.existsSync(path.join(p.config.cartellaDati, FILE_SPEGNI_CERVELLO)));
  p.dati.togliCervello(process.pid);
  r = await p.chiedi('/api/cervello', { azione: 'spegni' });
  assert.equal(r.json.messaggio, 'Il cervello era già spento.');
  assert.equal((await p.chiedi('/api/cervello', { azione: 'boh' })).codice, 400);
  // fuori dall'installato il cervello si accende dal terminale
  const kit = await pannello(t, { installato: false });
  r = await kit.chiedi('/api/cervello', { azione: 'accendi' });
  assert.deepEqual([r.codice, /dal terminale/.test(r.json.errore)], [409, true]);
  assert.equal(kit.aperte.length, 0);
});

test('le rotte della memoria: la pagina la riceve, e «dimentica» toglie davvero; con i dati di esempio non si tocca', async (t) => {
  const p = await pannello(t);
  fs.mkdirSync(p.config.cartellaDati, { recursive: true });
  aggiungiStorico({ config: p.config, json: storico(), adesso: ADESSO });
  let m = (await p.chiedi('/api/tutto')).json.tuaMemoria;
  assert.deepEqual(m.persone.map((x) => x.nome), ['Giulia Conti', 'Marco Ferri']);
  assert.equal((await p.chiedi('/api/memoria', { azione: 'dimentica-persona', chiave: 'marco.ferri@globex.example' })).codice, 200);
  m = (await p.chiedi('/api/tutto')).json.tuaMemoria;
  assert.deepEqual(m.persone.map((x) => x.nome), ['Giulia Conti']);
  assert.equal((await p.chiedi('/api/memoria', { azione: 'dimentica-argomento', chiave: 'Revisione progetto alfa' })).codice, 200);
  assert.deepEqual((await p.chiedi('/api/tutto')).json.tuaMemoria.argomenti.map((a) => a.testo), ['#progetto-alfa']);
  const tutto = await p.chiedi('/api/memoria', { azione: 'dimentica-tutto' });
  assert.deepEqual([tutto.codice, tutto.json.messaggio], [200, 'Ho dimenticato tutto.']);
  assert.equal((await p.chiedi('/api/tutto')).json.tuaMemoria.vuota, true);
  assert.equal((await p.chiedi('/api/memoria', { azione: 'dimentica-persona', chiave: '' })).codice, 400);
  assert.equal((await p.chiedi('/api/memoria', { azione: 'butta' })).codice, 400);
  const esempio = await pannello(t, { modo: 'esempio', installato: false });
  assert.equal((await esempio.chiedi('/api/memoria', { azione: 'dimentica-tutto' })).codice, 400);
  assert.equal((await esempio.chiedi('/api/tutto')).json.tuaMemoria, null);
});

test('le viste del cervello: nel benvenuto e in Personalizza, un caso alla volta; dice cosa fa, cosa consuma e come si spegne', () => {
  const base = { modo: 'vero', sbk: { tipo: 'nessuno' }, installato: { spegniDopoOre: 3 }, aspetto: { benvenuto: { fatto: true } } };
  const altra = 'Fai in modo che l\'Assistente AI usi il Claude che stiamo usando: lancia "/Applications/Assistente AI.app/Contents/MacOS/AssistenteAI" --usa-questo-claude';
  const passo = (d, ui = {}) => leggibile(V.benvenuto(d, ADESSO, { ...ui, benvenuto: { passo: 'claude' } }));
  // non c'è: come averlo, e «Ho fatto, ricontrolla»
  const manca = V.benvenuto({ ...base, claudeCode: { trovato: false, collegato: false } }, ADESSO, { benvenuto: { passo: 'claude' } });
  assert.match(leggibile(manca), /Claude Code non c'è ancora su questo computer\. .*irm https:\/\/claude\.ai\/install\.ps1 \| iex/);
  assert.match(manca, /data-azione="claude-ricontrolla"[^>]*>.*Ho fatto, ricontrolla/);
  assert.doesNotMatch(manca, /cervello-accendi|claude-entra/);
  // c'è ma non sei entrato: «Entra adesso» e la frase per un'altra sessione, con «Copia»; mai «non c'è, o non sei entrato»
  const fuori = V.benvenuto({ ...base, claudeCode: { trovato: true, collegato: false, motivo: 'mai', altraSessione: altra } }, ADESSO, { benvenuto: { passo: 'claude' } });
  assert.match(leggibile(fuori), /Claude Code c'è, ma non sei ancora entrato con il tuo account\. .*Entra adesso .*Usi già Claude Code in un'altra sessione \(Orca, un terminale\)\? Dille questo: Fai in modo che l'Assistente AI usi il Claude che stiamo usando: lancia "\/Applications\/Assistente AI\.app\/Contents\/MacOS\/AssistenteAI" --usa-questo-claude Copia/);
  assert.match(fuori, /data-azione="claude-entra"/);
  assert.match(fuori, /data-azione="claude-copia" data-casella="benv-altra-sessione"/);
  assert.match(fuori, /id="benv-altra-sessione"/);
  assert.doesNotMatch(fuori, /cervello-accendi/);
  assert.doesNotMatch(leggibile(fuori), /non c'è, o non sei entrato/);
  // senza la frase (fuori dall'installato non c'è) il riquadro non compare
  assert.doesNotMatch(V.benvenuto({ ...base, claudeCode: { trovato: true, collegato: false } }, ADESSO, { benvenuto: { passo: 'claude' } }), /altra-sessione/);
  // pronto: l'account (la mail se Claude Code la dà) e il pulsante grande
  const pronto = V.benvenuto({ ...base, claudeCode: { trovato: true, collegato: true, email: 'anna@acme.example', account: { cartella: '~/.claude-lavoro' } } }, ADESSO, { benvenuto: { passo: 'claude' } });
  assert.match(leggibile(pronto), /Claude Code: account anna@acme\.example .*Più tardi .*Accendi il cervello/);
  assert.match(pronto, /class="bottone bottone-pieno bottone-grande" data-k="cervello-accendi" data-azione="cervello-accendi"/);
  // senza la mail: la cartella dell'account
  assert.match(passo({ ...base, claudeCode: { trovato: true, collegato: true, account: { cartella: '~/.claude-lavoro' } } }), /Claude Code: account ~\/\.claude-lavoro/);
  // in Personalizza: cosa fa, cosa consuma, come si spegne
  const pers = V.vistaPersonalizza({ ...base, claudeCode: { trovato: true, collegato: true, email: 'anna@acme.example', altraSessione: altra } }, ADESSO, {});
  assert.match(leggibile(pers), /Cosa fa: prende gli ordini .* Cosa consuma: il tuo piano Claude.* Come si spegne: «Spegni il cervello» qui, oppure chiudendo la sua finestra\./);
  assert.doesNotMatch(pers, /in arrivo/);
  // acceso: lo dice, con l'account e «Spegni il cervello»; nel benvenuto «Avanti»
  const acceso = V.vistaPersonalizza({ ...base, claudeCode: { trovato: true, collegato: true, email: 'anna@acme.example' }, cervello: { acceso: true, dal: '2026-03-12T08:30:00Z' } }, ADESSO, {});
  assert.match(leggibile(acceso), /Il cervello Con Claude Code.* Il cervello è acceso dalle \d\d:30\. Claude Code: account anna@acme\.example .*Spegni il cervello/);
  assert.match(acceso, /data-azione="cervello-spegni"/);
  assert.match(passo({ ...base, claudeCode: { trovato: true, collegato: true }, cervello: { acceso: true } }), /Il cervello è acceso .*Avanti/);
  // fuori dall'installato: dal terminale
  const kit = { modo: 'vero', sbk: { tipo: 'nessuno' }, claudeCode: { trovato: true, collegato: true }, aspetto: { benvenuto: { fatto: true } } };
  assert.match(passo(kit), /Qui il cervello si accende dal terminale, con «node avvia\.mjs --cervello»\./);
  assert.doesNotMatch(V.benvenuto(kit, ADESSO, { benvenuto: { passo: 'claude' } }), /cervello-accendi/);
  // l'esito e l'errore della pagina
  assert.match(passo({ ...base, claudeCode: { trovato: true, collegato: true } }, { esiti: { cervello: 'Accendo il cervello: si apre la sua finestra.' } }), /Accendo il cervello: si apre la sua finestra\./);
  // Personalizza porta alla memoria (solo con i dati veri)
  assert.match(acceso, /href="#memoria"/);
  assert.doesNotMatch(V.vistaPersonalizza({ modo: 'esempio', claudeCode: { trovato: false } }, ADESSO, {}), /href="#memoria"/);
});

test('Personalizza: in un posto solo «Claude Code: account X · Cambia»; «Cambia» apre la frase per l\'altra sessione', () => {
  const base = { modo: 'vero', sbk: { tipo: 'nessuno' }, installato: { spegniDopoOre: 3 }, aspetto: { benvenuto: { fatto: true } } };
  const altra = 'Fai in modo che l\'Assistente AI usi il Claude che stiamo usando: lancia "/x/AssistenteAI" --usa-questo-claude';
  const d = { ...base, claudeCode: { trovato: true, collegato: true, email: 'anna@acme.example', altraSessione: altra } };
  const chiusa = V.vistaPersonalizza(d, ADESSO, {});
  assert.equal(leggibile(chiusa).match(/Claude Code: account/g).length, 1);
  assert.match(leggibile(chiusa), /Claude Code: account anna@acme\.example · Cambia/);
  assert.match(chiusa, /data-azione="claude-cambia" aria-expanded="false"/);
  assert.doesNotMatch(chiusa, /altra-sessione/);
  const aperta = V.vistaPersonalizza(d, ADESSO, { claudeCambia: true });
  assert.match(leggibile(aperta), /Per usare un altro account, di' questo alla sessione di Claude Code che lo usa: Fai in modo che l'Assistente AI usi il Claude/);
  assert.match(aperta, /data-azione="claude-copia" data-casella="pers-altra-sessione"/);
  // dopo «Copia» il pulsante lo dice
  assert.match(leggibile(V.vistaPersonalizza(d, ADESSO, { claudeCambia: true, copiate: { 'pers-altra-sessione': true } })), /Copiato/);
  // anche a cervello acceso, in una riga sola; il cambio vale dalla prossima accensione
  const acceso = { ...d, cervello: { acceso: true, dal: '2026-03-12T08:30:00Z' } };
  assert.equal(leggibile(V.vistaPersonalizza(acceso, ADESSO, {})).match(/Claude Code: account/g).length, 1);
  assert.match(leggibile(V.vistaPersonalizza(acceso, ADESSO, {})), /Il cervello è acceso dalle \d\d:30\. Claude Code: account anna@acme\.example · Cambia/);
  assert.match(leggibile(V.vistaPersonalizza(acceso, ADESSO, { claudeCambia: true })), /Dille|di' questo .* quello nuovo vale dalla prossima accensione\./);
  // senza la frase (fuori dall'installato) niente «Cambia»
  assert.doesNotMatch(V.vistaPersonalizza({ ...d, claudeCode: { trovato: true, collegato: true } }, ADESSO, {}), /claude-cambia/);
});

test('la vista «La tua memoria»: le persone e gli argomenti con «Dimentica», «Dimentica tutto» con la conferma; vuota e di esempio lo dicono', () => {
  assert.ok(V.NOMI_VISTE.includes('memoria'));
  const d = { modo: 'vero', sbk: { tipo: 'nessuno' }, tuaMemoria: {
    persone: [{ chiave: 'giulia.conti@globex.example', nome: 'Giulia <b>Conti</b>', email: 'giulia.conti@globex.example', volte: 3, scheda: true }],
    personeTotali: 1, argomenti: [{ chiave: '#progetto-alfa', testo: '#progetto-alfa', volte: 2 }], argomentiTotali: 1,
    quante: { riunioni: 2, messaggi: 2 }, dimenticati: 1, vuota: false } };
  const html = V.vista('memoria', d, ADESSO, {});
  const t = leggibile(html);
  assert.match(t, /La tua memoria .* L'ho imparato da 2 riunioni e 2 messaggi: solo chi, quando e su cosa, mai il testo dei messaggi\./);
  assert.match(t, /Le persone \(1\) Giulia <b>Conti<\/b> giulia\.conti@globex\.example · 3 volte · con una scheda Dimentica/);
  assert.doesNotMatch(html, /<b>Conti/);
  assert.match(html, /data-azione="memoria-dimentica" data-tipo="persona" data-chiave="giulia\.conti@globex\.example"/);
  assert.match(html, /data-azione="memoria-dimentica" data-tipo="argomento" data-chiave="#progetto-alfa"/);
  assert.match(t, /Hai tolto 1 voce: non le reimparo/);
  assert.match(html, /data-azione="memoria-chiedi"/);
  const conferma = V.vista('memoria', d, ADESSO, { memoriaConferma: true });
  assert.match(leggibile(conferma), /Sicuro\? Cancello tutto quello che ho imparato .* Sì, dimentica tutto Annulla/);
  assert.match(conferma, /data-azione="memoria-tutto"/);
  assert.match(leggibile(V.vista('memoria', { modo: 'vero', sbk: { tipo: 'nessuno' }, tuaMemoria: { vuota: true } }, ADESSO, {})), /Non ho ancora imparato niente\./);
  assert.match(leggibile(V.vista('memoria', { modo: 'esempio' }, ADESSO, {})), /Con i dati di esempio la memoria è quella di prova/);
  // ogni classe nuova ha la sua regola nel foglio di stile
  const css = fs.readFileSync(path.join(RADICE, 'pannello', 'pubblico', 'stile.css'), 'utf8');
  for (const c of ['memoria-elenco', 'memoria-voce', 'memoria-testo', 'memoria-titolo', 'cervello-cosa', 'cervello-come']) assert.match(css, new RegExp(`\\.${c}[\\s,{]`), c);
});

test('«stato» dice al cervello che è nell\'assistente installato (le fonti le legge il pannello)', async (t) => {
  const { esegui } = await import('../jarvis.mjs');
  const installato = configVera(t, { installato: true });
  assert.match(await esegui(['stato'], { config: installato }), /^Modalità: vero\nAssistente installato: le fonti le legge il pannello, tu prendi gli ordini della chat e prepari brief e bozze\./);
  assert.doesNotMatch(await esegui(['stato'], { config: configVera(t) }), /Assistente installato/);
});

// ───────── Claude Code collegato: lo dice Claude Code (sul Mac il login sta nel Portachiavi, non nei file) ─────────

test('il login di Claude Code: la risposta di «claude auth status», capita (entrato, mai entrato, scaduto, risposta strana)', () => {
  const adesso = new Date('2026-12-03T12:00:00Z');
  assert.deepEqual(capisciLogin('{"loggedIn": true, "loginExpiresAt": "2026-12-30T11:42:59.166Z"}', adesso), { collegato: true, motivo: 'ok' });
  assert.deepEqual(capisciLogin('{"loggedIn": true, "loginExpiresAt": null}', adesso), { collegato: true, motivo: 'ok' });
  assert.deepEqual(capisciLogin('{"loggedIn": false, "authMethod": "none"}', adesso), { collegato: false, motivo: 'mai' });
  // l'account resta scritto anche a login scaduto: conta la scadenza
  assert.deepEqual(capisciLogin('{"loggedIn": true, "loginExpiresAt": "2026-11-16T00:00:00Z"}', adesso), { collegato: false, motivo: 'scaduto' });
  // una riga prima del JSON non conta; una versione vecchia che non lo conosce non dice niente
  assert.deepEqual(capisciLogin('Avviso qualsiasi\n{"loggedIn": true}\n', adesso), { collegato: true, motivo: 'ok' });
  for (const strana of ['', 'error: unknown command \'auth\'', '{"altro": 1}', '{rotto', null]) {
    assert.deepEqual(capisciLogin(strana, adesso), { collegato: null, motivo: 'sconosciuto' }, String(strana));
  }
});

test('il login di Claude Code si chiede con il programma e l\'ambiente del cervello (la cartella dell\'account compresa)', async () => {
  const visti = [];
  const esegui = (programma, argomenti, opzioni, fatto) => {
    visti.push({ programma, argomenti, env: opzioni.env, cwd: opzioni.cwd });
    setImmediate(() => fatto(Object.assign(new Error('uscito con 1'), { code: 1 }), '{"loggedIn": false}'));
    return { pid: 0 };
  };
  const login = await loginClaudeCode({ programma: '/bin/claude', primi: ['--uno'], ambiente: { CLAUDE_CONFIG_DIR: '/account/due' }, cartella: '/kit/cervello', esegui });
  assert.deepEqual(login, { collegato: false, motivo: 'mai' }, 'senza login esce con 1, ma la risposta conta');
  assert.deepEqual(visti, [{ programma: '/bin/claude', argomenti: ['--uno', 'auth', 'status', '--json'], env: { CLAUDE_CONFIG_DIR: '/account/due' }, cwd: '/kit/cervello' }]);
  // un programma che non risponde: dopo il tempo massimo «non so», senza restare appesi
  const muto = await loginClaudeCode({ programma: '/bin/claude', esegui: () => ({ pid: 0 }), tempoMs: 50 });
  assert.deepEqual(muto, { collegato: null, motivo: 'sconosciuto' });
  // il comando per entrare con l'account del cervello
  assert.equal(comandoPerEntrare({}), 'claude');
  assert.equal(comandoPerEntrare({ CLAUDE_CONFIG_DIR: '/Users/anna/.claude-lavoro' }, 'darwin'), "CLAUDE_CONFIG_DIR='/Users/anna/.claude-lavoro' claude");
  assert.equal(comandoPerEntrare({ CLAUDE_CONFIG_DIR: "C:\\Users\\Anna D'Amico\\.claude" }, 'win32'), "$env:CLAUDE_CONFIG_DIR = 'C:\\Users\\Anna D''Amico\\.claude'; claude");
});

test('Claude Code pronto per il cervello: vale quello che dice Claude Code, anche contro i file; i file solo se non risponde', async (t) => {
  const casa = cartellaTemporanea(t);
  const comando = ['node', CLAUDE_FINTO];
  // sul Mac: l'account resta in ~/.claude.json anche a login scaduto, e le credenziali stanno nel Portachiavi
  fs.writeFileSync(path.join(casa, '.claude.json'), JSON.stringify({ oauthAccount: { emailAddress: 'anna@studio.example' } }));
  const con = (login) => ({ ...process.env, FINTO_CLAUDE_LOGIN: login });
  assert.deepEqual(await claudeCodePronto({ comando, ambiente: con('no'), casa }), { trovato: true, programma: claudeCodeProgramma('node'), collegato: false, motivo: 'mai', daClaude: true });
  assert.deepEqual(pick(await claudeCodePronto({ comando, ambiente: con('scaduto'), casa })), [false, 'scaduto', true]);
  assert.deepEqual(pick(await claudeCodePronto({ comando, ambiente: con('si'), casa })), [true, 'ok', true]);
  // Claude Code che non sa rispondere (una versione vecchia): valgono i file, nella cartella dell'account se c'è
  const strano = path.join(casa, 'claude-strano.mjs');
  fs.writeFileSync(strano, 'process.stdout.write("error: unknown command auth\\n"); process.exit(1);\n');
  assert.deepEqual(pick(await claudeCodePronto({ comando: ['node', strano], ambiente: { ...process.env }, casa })), [true, 'ok', false]);
  const account = path.join(casa, 'account-due');
  fs.mkdirSync(account);
  assert.deepEqual(pick(await claudeCodePronto({ comando: ['node', strano], ambiente: { ...process.env, CLAUDE_CONFIG_DIR: account }, casa })), [false, 'mai', false]);
  fs.writeFileSync(path.join(account, '.credentials.json'), '{}');
  assert.deepEqual(pick(await claudeCodePronto({ comando: ['node', strano], ambiente: { ...process.env, CLAUDE_CONFIG_DIR: account }, casa })), [true, 'ok', false]);
  // il programma non c'è: non si lancia niente
  assert.deepEqual(await claudeCodePronto({ comando: ['programma-che-non-esiste-xyz'], ambiente: { PATH: '' }, casa }), { trovato: false, programma: null, collegato: false, motivo: 'mai', daClaude: false });
  // anche i file, da soli, guardano la cartella dell'account
  assert.equal(claudeCodeQui({ ambiente: { PATH: '', CLAUDE_CONFIG_DIR: account }, casa, sistema: 'darwin' }).collegato, false, 'claude non è nel PATH: non trovato');
});

function pick(c) {
  return [c.collegato, c.motivo, c.daClaude];
}
function claudeCodeProgramma(nome) {
  return (process.env.PATH ?? '').split(path.delimiter).map((d) => path.join(d, process.platform === 'win32' ? `${nome}.exe` : nome)).find((f) => fs.existsSync(f));
}

test('la sessione del cervello con Claude Code non collegato non parte: il motivo e il gesto vanno nella pagina e nel terminale', async (t) => {
  const cartella = cartellaTemporanea(t);
  const grezzo = {
    modo: 'vero', installato: true, persona: 'Anna Verdi', pannello: { porta: 0 }, cartellaDati: path.join(cartella, 'dati'),
    giro: { minuti: 5, minutiPrimaRiunione: 30, giorniSilenzio: 7 }, sbk: { tipo: 'nessuno' }, taskManager: { tipo: 'nessuno' },
    protetti: { cartelle: [], porte: [] },
    cervello: { comando: ['node', CLAUDE_FINTO], argomenti: [], ambiente: { CLAUDE_CONFIG_DIR: '/Users/anna/.claude-lavoro' } },
  };
  const file = path.join(cartella, 'config.json');
  fs.writeFileSync(file, JSON.stringify(grezzo));
  const config = normalizzaConfig(grezzo, cartella);
  const dati = apriDati(config.cartellaDati);
  const registro = path.join(cartella, 'registro.jsonl');
  const problema = path.join(config.cartellaDati, FILE_PROBLEMA_CERVELLO);

  // mai entrato: nessuna sessione, nessun segno «acceso», il motivo con il comando per l'account del cervello
  const ambiente = { ...process.env, FINTO_CLAUDE_REGISTRO: registro, FINTO_CLAUDE_MS: '200', FINTO_CLAUDE_LOGIN: 'no' };
  await assert.rejects(() => sessione({ config, fileConfig: file, ambiente, stdio: 'ignore' }), (e) => e instanceof ErroreJarvis && e.codice === 4 &&
    /^Il cervello non è partito\. Claude Code c'è ma non sei ancora entrato con il tuo account: apri .*, scrivi .*claude-lavoro.* claude, entra, poi premi di nuovo «Accendi il cervello»\.$/.test(e.message));
  assert.equal(statoCervello(dati).acceso, false);
  assert.equal(fs.existsSync(registro), false, 'Claude Code non è partito');
  assert.equal(JSON.parse(fs.readFileSync(problema, 'utf8')).motivo, 'login');
  // login scaduto: lo dice
  await assert.rejects(() => sessione({ config, fileConfig: file, ambiente: { ...ambiente, FINTO_CLAUDE_LOGIN: 'scaduto' }, stdio: 'ignore' }),
    (e) => e.codice === 4 && /Il login di Claude Code è scaduto/.test(e.message));
  assert.equal(JSON.parse(fs.readFileSync(problema, 'utf8')).motivo, 'login-scaduto');
  // entrato: parte come sempre (e lavora: il gancio lascia il segno di vita), e il problema di prima sparisce
  assert.equal(await sessione({ config, fileConfig: file, ambiente: { ...ambiente, FINTO_CLAUDE_LOGIN: 'si', FINTO_CLAUDE_FRENO: '1' }, stdio: 'ignore' }), 0);
  assert.equal(fs.existsSync(problema), false);
  assert.equal(fs.readFileSync(registro, 'utf8').trim().split('\n').length, 1, 'una sessione sola');
});

test('Claude Code che si chiude senza un segno di vita («No, exit» alla prima domanda): il perché va nella pagina e nel terminale; spento da qui no', async (t) => {
  const cartella = cartellaTemporanea(t);
  const grezzo = {
    modo: 'vero', installato: true, persona: 'Anna Verdi', pannello: { porta: 0 }, cartellaDati: path.join(cartella, 'dati'),
    giro: { minuti: 5, minutiPrimaRiunione: 30, giorniSilenzio: 7 }, sbk: { tipo: 'nessuno' }, taskManager: { tipo: 'nessuno' },
    protetti: { cartelle: [], porte: [] },
    cervello: { comando: ['node', CLAUDE_FINTO], argomenti: [], ambiente: { CLAUDE_CONFIG_DIR: path.join(cartella, 'conti', 'lavoro') } },
  };
  const file = path.join(cartella, 'config.json');
  fs.writeFileSync(file, JSON.stringify(grezzo));
  const config = normalizzaConfig(grezzo, cartella);
  const dati = apriDati(config.cartellaDati);
  const problema = path.join(config.cartellaDati, FILE_PROBLEMA_CERVELLO);
  const base = { ...process.env, FINTO_CLAUDE_LOGIN: 'si' };
  const finoA = async (condizione) => {
    for (let i = 0; i < 300 && !condizione(); i++) await pausa(50);
    assert.ok(condizione(), 'non è successo in 15 secondi');
  };

  // si chiude subito, senza mai passare dal gancio: il perché più probabile, con il gesto giusto per la volta dopo
  assert.equal(await sessione({ config, fileConfig: file, ambiente: { ...base, FINTO_CLAUDE_MS: '0' }, stdio: 'ignore' }), 0);
  const scritto = JSON.parse(fs.readFileSync(problema, 'utf8'));
  assert.equal(scritto.motivo, 'non-partito');
  assert.match(scritto.testo, /^Il cervello si è chiuso prima di cominciare\. Il motivo più probabile: alla domanda di Claude Code «Is this a project you created or one you trust\?» è stato scelto «No, exit» \(il cursore parte lì: basta Invio\), oppure la sua finestra è stata chiusa\. Premi di nuovo «Accendi il cervello» e, se te lo chiede, scegli «Yes, I trust this folder»: freccia giù, poi Invio\.$/);
  assert.equal(statoCervello(dati).acceso, false);
  // la pagina lo mostra accanto ad «Accendi il cervello», anche fuori dal benvenuto (Personalizza)
  const pagina = { modo: 'vero', installato: { spegniDopoOre: 3 }, claudeCode: { trovato: true, collegato: true }, cervello: { acceso: false, dal: null, problema: scritto } };
  assert.match(leggibile(V.vista('personalizza', pagina, ADESSO)), /Il cervello si è chiuso prima di cominciare\./);

  // fermo alle domande della prima volta: acceso ma non partito; il segno dice con quale account è partito
  const ferma = new AbortController();
  const fermo = sessione({ config, fileConfig: file, ambiente: { ...base, FINTO_CLAUDE_PRIMA_MS: '30000' }, stdio: 'ignore', interrompi: ferma.signal });
  await finoA(() => statoCervello(dati).acceso);
  assert.equal(fs.existsSync(problema), false, 'il problema di prima sparisce all\'accensione');
  assert.equal(cervelloPartito(dati), false);
  assert.equal(dati.leggiCervello().account, path.join(cartella, 'conti', 'lavoro'));
  // spento da qui («Spegni il cervello», o il pannello che si spegne) prima che parta: non è un problema
  ferma.abort();
  await fermo;
  assert.equal(statoCervello(dati).acceso, false);
  assert.equal(fs.existsSync(problema), false);

  // risponde alle domande e lavora: il gancio lascia il segno di vita, e quando si chiude non c'è nessun problema
  const lavora = sessione({ config, fileConfig: file, ambiente: { ...base, FINTO_CLAUDE_PRIMA_MS: '300', FINTO_CLAUDE_FRENO: '1', FINTO_CLAUDE_MS: '1500' }, stdio: 'ignore' });
  await finoA(() => statoCervello(dati).acceso);
  await finoA(() => cervelloPartito(dati) === true);
  assert.equal(await lavora, 0);
  assert.equal(fs.existsSync(problema), false);
  // un account di serie (nessun CLAUDE_CONFIG_DIR) si segna come null
  const diSerie = normalizzaConfig({ ...grezzo, cervello: { ...grezzo.cervello, ambiente: {} } }, cartella);
  const breve = sessione({ config: diSerie, fileConfig: file, ambiente: { ...base, FINTO_CLAUDE_FRENO: '1', FINTO_CLAUDE_MS: '1500' }, stdio: 'ignore' });
  await finoA(() => statoCervello(dati).acceso);
  assert.equal(dati.leggiCervello().account, null);
  await breve;
});

test('il limite d\'uso al primo turno, prima di ogni segno di vita: la pagina dice il limite e non le domande; chiuso, nessun «No, exit»', async (t) => {
  const cartella = cartellaTemporanea(t);
  const grezzo = {
    modo: 'vero', installato: true, persona: 'Anna Verdi', pannello: { porta: 0 }, cartellaDati: path.join(cartella, 'dati'),
    giro: { minuti: 5, minutiPrimaRiunione: 30, giorniSilenzio: 7 }, sbk: { tipo: 'nessuno' }, taskManager: { tipo: 'nessuno' },
    protetti: { cartelle: [], porte: [] },
    cervello: { comando: ['node', CLAUDE_FINTO], argomenti: [], ambiente: { CLAUDE_CONFIG_DIR: path.join(cartella, 'conti', 'lavoro') } },
  };
  const file = path.join(cartella, 'config.json');
  fs.writeFileSync(file, JSON.stringify(grezzo));
  const config = normalizzaConfig(grezzo, cartella);
  const dati = apriDati(config.cartellaDati);
  const problema = path.join(config.cartellaDati, FILE_PROBLEMA_CERVELLO);
  const base = { ...process.env, FINTO_CLAUDE_LOGIN: 'si', JARVIS_SBK_CONFIG: file };
  const finoA = async (condizione) => {
    for (let i = 0; i < 300 && !condizione(); i++) await pausa(50);
    assert.ok(condizione(), 'non è successo in 15 secondi');
  };

  // acceso: il primo turno finisce per il limite d'uso (il gancio degli errori, come Claude Code vero), nessuno strumento
  const ferma = new AbortController();
  const acceso = sessione({ config, fileConfig: file, ambiente: { ...base, FINTO_CLAUDE_ERRORE: 'rate_limit', FINTO_CLAUDE_MS: '30000' }, stdio: 'ignore', interrompi: ferma.signal });
  await finoA(() => statoCervello(dati).acceso && leggiErroreCervello(dati)?.quando >= dati.leggiCervello().dal);
  assert.equal(cervelloPartito(dati), false);
  const fermo = await controllaSveglia({ dati, adesso: new Date() });
  assert.equal(fermo.motivo, 'limite');
  const tutto = componiTutto({ config, dati });
  assert.equal(tutto.cervello.vivo, false);
  // la pagina: il limite, e niente istruzioni sulle domande, nel benvenuto e in Personalizza
  const adesso = new Date(Date.now() + 60000);
  const passo1 = leggibile(V.benvenuto(tutto, adesso, { benvenuto: { passo: 'claude' } }));
  assert.match(passo1, /Il cervello è acceso ma fermo/);
  assert.match(passo1, /Il cervello è fermo: il suo account ha finito il limite d'uso/);
  assert.doesNotMatch(passo1, /Is this a project|rispondi alle domande/);
  const pers = leggibile(V.vista('personalizza', tutto, adesso));
  assert.match(pers, /Il cervello è fermo: il suo account ha finito il limite d'uso/);
  assert.doesNotMatch(pers, /Is this a project|rispondi alle domande/);
  ferma.abort();
  await acceso;

  // si chiude da solo dopo il limite: il perché non è «No, exit»
  assert.equal(await sessione({ config, fileConfig: file, ambiente: { ...base, FINTO_CLAUDE_ERRORE: 'rate_limit', FINTO_CLAUDE_MS: '0' }, stdio: 'ignore' }), 0);
  assert.equal(fs.existsSync(problema), false, 'nessun «No, exit»');
  assert.equal(leggiErroreCervello(dati).errore, 'rate_limit');

  // riacceso subito (il controllo di prima è di meno di due minuti fa), fermo alle domande: non è «fermo» per il limite
  // della sessione di prima, la pagina dice le domande
  const ferma2 = new AbortController();
  const riacceso = sessione({ config, fileConfig: file, ambiente: { ...base, FINTO_CLAUDE_PRIMA_MS: '30000' }, stdio: 'ignore', interrompi: ferma2.signal });
  await finoA(() => statoCervello(dati).acceso);
  const dopoIlLimite = componiTutto({ config, dati });
  assert.equal(dopoIlLimite.cervello.fermo, null);
  const passoDopo = leggibile(V.benvenuto(dopoIlLimite, new Date(Date.now() + 60000), { benvenuto: { passo: 'claude' } }));
  assert.match(passoDopo, /Il cervello si sta accendendo/);
  assert.match(passoDopo, /Is this a project you created or one you trust\?/);
  assert.doesNotMatch(passoDopo, /limite d'uso/);
  ferma2.abort();
  await riacceso;
  // la volta dopo, senza errore e senza segno di vita: l'errore della sessione di prima non conta, il perché è «No, exit»
  await pausa(20);
  assert.equal(await sessione({ config, fileConfig: file, ambiente: { ...base, FINTO_CLAUDE_MS: '0' }, stdio: 'ignore' }), 0);
  assert.equal(JSON.parse(fs.readFileSync(problema, 'utf8')).motivo, 'non-partito');
});

test('la pagina sa se il cervello acceso è partito davvero, e con quale account è partito se nel frattempo è cambiato', async (t) => {
  const p = await pannello(t);
  p.config.cervello.ambiente.CLAUDE_CONFIG_DIR = '/conti/uno';
  const cervello = async () => (await p.chiedi('/api/tutto')).json.cervello;
  // spento: niente `vivo`
  assert.equal(Object.hasOwn(await cervello(), 'vivo'), false);
  // un segno di vita di prima dell'accensione non conta
  segnaVita(p.dati, new Date(Date.now() - 60000));
  p.dati.scriviCervello(process.pid, { account: '/conti/uno' });
  t.after(() => p.dati.togliCervello(process.pid));
  let c = await cervello();
  assert.deepEqual([c.acceso, c.vivo, Object.hasOwn(c, 'altroAccount')], [true, false, false]);
  // il gancio lascia il segno: partito
  segnaVita(p.dati);
  c = await cervello();
  assert.deepEqual([c.acceso, c.vivo], [true, true]);
  // l'account cambia a cervello acceso («--usa-questo-claude»): la pagina sa con quale gira davvero
  p.config.cervello.ambiente.CLAUDE_CONFIG_DIR = '/conti/due';
  assert.deepEqual((await cervello()).altroAccount, { cartella: '/conti/uno' });
  delete p.config.cervello.ambiente.CLAUDE_CONFIG_DIR;
  assert.deepEqual((await cervello()).altroAccount, { cartella: '/conti/uno' });
  p.config.cervello.ambiente.CLAUDE_CONFIG_DIR = '/conti/uno';
  assert.equal(Object.hasOwn(await cervello(), 'altroAccount'), false);
  // un segno scritto da una versione di prima (senza l'account): non si dice niente
  p.dati.scriviCervello(process.pid);
  p.config.cervello.ambiente.CLAUDE_CONFIG_DIR = '/conti/due';
  assert.equal(Object.hasOwn(await cervello(), 'altroAccount'), false);
});

test('la pagina: il cancello chiede il login adesso, il motivo se è scaduto, e il problema della sessione si vede subito', async (t) => {
  const p = await pannello(t, { claude: { trovato: true, collegato: false, motivo: 'scaduto' } });
  let r = await p.chiedi('/api/cervello', { azione: 'accendi' });
  assert.deepEqual([r.codice, /Il login di Claude Code è scaduto: apri .*, scrivi claude, entra di nuovo con il tuo account/.test(r.json.errore)], [409, true], r.json.errore);
  assert.equal(p.aperte.length, 0);
  // la sessione ha scritto perché non è partita: la pagina lo riceve (a cervello spento)
  fs.mkdirSync(p.config.cartellaDati, { recursive: true });
  segnaProblemaCervello(p.config.cartellaDati, { motivo: 'login', testo: 'Il cervello non è partito. Claude Code c\'è ma non sei ancora entrato con il tuo account.' }, ADESSO);
  let tutto = (await p.chiedi('/api/tutto')).json;
  assert.equal(tutto.cervello.problema.testo, 'Il cervello non è partito. Claude Code c\'è ma non sei ancora entrato con il tuo account.');
  const html = leggibile(V.vistaPersonalizza({ ...tutto, installato: { spegniDopoOre: 3 } }, ADESSO, {}));
  assert.match(html, /Il cervello non è partito\. Claude Code c'è ma non sei ancora entrato/);
  // entrato nel frattempo: un problema di login non si mostra più; un nuovo «Accendi» lo toglie
  p.stato.claude = { trovato: true, collegato: true };
  tutto = (await p.chiedi('/api/tutto')).json;
  assert.equal(tutto.cervello.problema, undefined);
  r = await p.chiedi('/api/cervello', { azione: 'accendi' });
  assert.equal(r.codice, 200);
  assert.equal(fs.existsSync(path.join(p.config.cartellaDati, FILE_PROBLEMA_CERVELLO)), false);
});

test('le viste: login scaduto con le stesse due strade, e il problema sopra il «si apre la sua finestra»', () => {
  const base = { modo: 'vero', sbk: { tipo: 'nessuno' }, installato: { spegniDopoOre: 3 }, aspetto: { benvenuto: { fatto: true } } };
  const passo = (d, ui = {}) => V.benvenuto(d, ADESSO, { ...ui, benvenuto: { passo: 'claude' } });
  const scaduto = passo({ ...base, claudeCode: { trovato: true, collegato: false, motivo: 'scaduto', altraSessione: 'Fai in modo che… --usa-questo-claude' } });
  assert.match(leggibile(scaduto), /Claude Code c'è, ma il login del tuo account è scaduto\. .*entra di nuovo con il tuo account.*Entra adesso .*Usi già Claude Code in un'altra sessione/);
  assert.match(scaduto, /data-azione="claude-entra"/);
  assert.doesNotMatch(leggibile(scaduto), /non sei ancora entrato/);
  const conProblema = passo({ ...base, claudeCode: { trovato: true, collegato: true }, cervello: { acceso: false, problema: { motivo: 'login', testo: 'Il cervello non è partito. <b>x</b>' } } },
    { esiti: { cervello: 'Accendo il cervello: si apre la sua finestra.' } });
  assert.match(conProblema, /data-k="problema-cervello"/);
  assert.match(conProblema, /Il cervello non è partito\. &lt;b&gt;x&lt;\/b&gt;/);
  assert.doesNotMatch(conProblema, /Accendo il cervello: si apre la sua finestra\./, 'la frase del clic non vale più');
  // acceso: il problema di prima non c'è
  assert.doesNotMatch(passo({ ...base, claudeCode: { trovato: true, collegato: true }, cervello: { acceso: true, problema: { testo: 'vecchio' } } }), /problema-cervello/);
});
