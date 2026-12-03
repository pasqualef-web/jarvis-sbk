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
import { accendiCervello, ambienteDelCervello, chiediSpegnimentoCervello, claudeCodeQui, FILE_SPEGNI_CERVELLO } from '../lib/accensione.mjs';
import { statoCervello } from '../lib/cervello.mjs';
import { normalizzaConfig, RADICE } from '../lib/config.mjs';
import { apriDati } from '../lib/dati.mjs';
import { ErroreJarvis } from '../lib/errori.mjs';
import { importaScheda } from '../lib/fonti.mjs';
import { chiavePersona, dimenticaArgomento, dimenticaPersona, dimenticaTutto, leggiDimenticati, memoriaPerLaPagina, senzaDimenticati } from '../lib/memoria.mjs';
import { aggiungiStorico, leggiRegistro } from '../lib/sbk/ingresso.mjs';
import { rigaTerminale, apriTerminale } from '../lib/terminale.mjs';
import { avviaServer } from '../pannello/server.mjs';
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
  assert.deepEqual((await p.chiedi('/api/tutto')).json.claudeCode, { trovato: false, collegato: false });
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

test('le viste del cervello: nel benvenuto e in Personalizza, per ogni caso; dice cosa fa, cosa consuma e come si spegne', () => {
  const base = { modo: 'vero', sbk: { tipo: 'nessuno' }, installato: { spegniDopoOre: 3 }, aspetto: { benvenuto: { fatto: true } } };
  const passo = (d, ui = {}) => leggibile(V.benvenuto(d, ADESSO, { ...ui, benvenuto: { passo: 'cervello' } }));
  // non c'è: come averlo
  assert.match(passo({ ...base, claudeCode: { trovato: false, collegato: false } }), /Claude Code non c'è su questo computer\. .*irm https:\/\/claude\.ai\/install\.ps1 \| iex/);
  // c'è ma non è collegato: come entrare
  assert.match(passo({ ...base, claudeCode: { trovato: true, collegato: false } }), /Non sei ancora entrato con il tuo account: apri PowerShell, .* claude /);
  // pronto: cosa fa, cosa consuma, come si spegne, e il pulsante
  const pronto = V.benvenuto({ ...base, claudeCode: { trovato: true, collegato: true } }, ADESSO, { benvenuto: { passo: 'cervello' } });
  assert.match(leggibile(pronto), /Cosa fa: prende gli ordini .* Cosa consuma: il tuo piano Claude.* Come si spegne: «Spegni il cervello» qui o in Personalizza, oppure chiudendo la sua finestra\./);
  assert.match(pronto, /data-azione="cervello-accendi"/);
  assert.doesNotMatch(pronto, /in arrivo/);
  // acceso: lo dice, con «Spegni il cervello»
  const acceso = V.vistaPersonalizza({ ...base, claudeCode: { trovato: true, collegato: true }, cervello: { acceso: true, dal: '2026-03-12T08:30:00Z' } }, ADESSO, {});
  assert.match(leggibile(acceso), /Il cervello Con Claude Code.* Il cervello è acceso dalle \d\d:30: prende gli ordini della chat\. .*Spegni il cervello/);
  assert.match(acceso, /data-azione="cervello-spegni"/);
  // fuori dall'installato: dal terminale
  const kit = { modo: 'vero', sbk: { tipo: 'nessuno' }, claudeCode: { trovato: true, collegato: true }, aspetto: { benvenuto: { fatto: true } } };
  assert.match(passo(kit), /Qui il cervello si accende dal terminale, con «node avvia\.mjs --cervello»\./);
  assert.doesNotMatch(V.benvenuto(kit, ADESSO, { benvenuto: { passo: 'cervello' } }), /cervello-accendi/);
  // l'esito e l'errore della pagina
  assert.match(passo({ ...base, claudeCode: { trovato: true, collegato: true } }, { esiti: { cervello: 'Accendo il cervello: si apre la sua finestra.' } }), /Accendo il cervello: si apre la sua finestra\./);
  // Personalizza porta alla memoria (solo con i dati veri)
  assert.match(acceso, /href="#memoria"/);
  assert.doesNotMatch(V.vistaPersonalizza({ modo: 'esempio', claudeCode: { trovato: false } }, ADESSO, {}), /href="#memoria"/);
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
