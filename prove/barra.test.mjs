// Prove della barra rapida (WV-197): le regole della scorciatoia, la scelta salvata nel pannello, la pagina /barra con
// il suo token, la voce «La barra rapida» in Personalizza (con un ponte del Mac finto) e i controlli sul sorgente
// dell'app per Mac. La prova nel WebKit vero, con il cervello finto, sta in prove/barra-mac.test.mjs.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { FILE_BARRA, azioneBarra, barraPerLaPagina, leggiBarra } from '../lib/barra.mjs';
import { RADICE } from '../lib/config.mjs';
import { apriDati } from '../lib/dati.mjs';
import { creaGiro } from '../lib/giro.mjs';
import { avviaServer } from '../pannello/server.mjs';
import { DI_SERIE, TASTI, aParole, controllaScorciatoia, daEvento, etichetta, stessa } from '../pannello/pubblico/barra-regole.js';
import { sezioneBarraRapida } from '../pannello/pubblico/barra-sezione.js';
import { REGISTRA_MS, azioneBarra as clicBarra, collegaBarraRapida } from '../pannello/pubblico/barra-impostazioni.js';
import { pensa, rigaCervello, rigaTasti, scambioDaMostrare, testoDelMessaggio } from '../pannello/pubblico/barra.js';
import { vistaPersonalizza } from '../pannello/pubblico/viste.js';
import { cartellaTemporanea, configDiProva, orologioFinto, sbkInMemoria } from './aiuti.mjs';
import { FinestraFinta, eventoFinto } from './finti/dom-finto.mjs';

const leggi = (...p) => fs.readFileSync(path.join(RADICE, ...p), 'utf8');
const SU_MAC = process.platform === 'darwin';
const s = (tasto, ...modificatori) => ({ tasto, modificatori });

// ───────────────────────────── le regole ─────────────────────────────

test('le regole della scorciatoia: di serie Cmd+Maiusc+2, sempre con Cmd o Ctrl, mai quelle del Mac o di tutti i programmi', () => {
  assert.deepEqual(DI_SERIE, s('Digit2', 'maiusc', 'cmd'));
  assert.equal(etichetta(DI_SERIE), '⇧⌘2');
  assert.equal(aParole(DI_SERIE), 'Maiusc+Cmd+2');
  assert.deepEqual(controllaScorciatoia(DI_SERIE), { ok: true, scorciatoia: s('Digit2', 'maiusc', 'cmd'), avviso: '' });

  // anche Cmd+2 si può: con l'avviso di cosa toglie agli altri programmi
  const cmd2 = controllaScorciatoia(s('Digit2', 'cmd'));
  assert.equal(cmd2.ok, true);
  assert.match(cmd2.avviso, /Cmd\+2 non fa più quello che fa negli altri programmi \(nei browser porta alla scheda 2/);
  // i modificatori si mettono in ordine, quelli ripetuti non contano due volte
  assert.deepEqual(controllaScorciatoia(s('Space', 'cmd', 'opt', 'ctrl')).scorciatoia, s('Space', 'ctrl', 'opt', 'cmd'));
  assert.equal(etichetta(s('Space', 'cmd', 'opt', 'ctrl')), '⌃⌥⌘Spazio');
  assert.equal(controllaScorciatoia(s('KeyK', 'ctrl', 'opt')).ok, true);
  assert.equal(controllaScorciatoia(s('F19', 'ctrl', 'opt', 'maiusc', 'cmd')).ok, true);

  // niente senza modificatori, niente con solo Maiusc o Opzione (scrivono un carattere)
  assert.match(controllaScorciatoia(s('Digit2')).perche, /Serve almeno un tasto modificatore/);
  assert.match(controllaScorciatoia(s('F5')).perche, /Serve almeno un tasto modificatore/);
  assert.match(controllaScorciatoia(s('KeyE', 'opt')).perche, /aggiungi Cmd o Ctrl/);
  assert.match(controllaScorciatoia(s('Digit2', 'maiusc', 'opt')).perche, /aggiungi Cmd o Ctrl/);
  // quelle del Mac e quelle che servono in tutti i programmi
  for (const r of [s('KeyQ', 'cmd'), s('KeyC', 'cmd'), s('KeyV', 'cmd'), s('KeyZ', 'cmd'), s('Space', 'cmd'), s('Digit3', 'maiusc', 'cmd'),
    s('Digit4', 'maiusc', 'cmd'), s('KeyQ', 'ctrl', 'cmd'), s('Backquote', 'cmd'), s('KeyH', 'opt', 'cmd'), s('Space', 'ctrl')]) {
    const c = controllaScorciatoia(r);
    assert.equal(c.ok, false, etichetta(r));
    assert.match(c.perche, /è del Mac o serve in tutti i programmi/);
  }
  // tasti sconosciuti, modificatori storti
  assert.match(controllaScorciatoia(s('Enter', 'cmd')).perche, /Questo tasto non si può usare/);
  assert.match(controllaScorciatoia(s('ArrowUp', 'cmd')).perche, /Questo tasto non si può usare/);
  assert.match(controllaScorciatoia(s('__proto__', 'cmd')).perche, /Questo tasto non si può usare/);
  assert.match(controllaScorciatoia({ tasto: 'KeyK', modificatori: ['cmd', 'super'] }).perche, /non sono validi/);
  assert.match(controllaScorciatoia({ tasto: 'KeyK', modificatori: 'cmd' }).perche, /non sono validi/);
  assert.equal(controllaScorciatoia(null).ok, false);

  assert.ok(stessa(s('Digit2', 'cmd', 'maiusc'), DI_SERIE));
  assert.ok(!stessa(s('Digit2', 'cmd'), DI_SERIE));
});

test('la combinazione premuta si legge dalla posizione del tasto e dai modificatori, mai dal carattere', () => {
  assert.deepEqual(daEvento({ code: 'Digit2', key: '"', metaKey: true, shiftKey: true }), s('Digit2', 'maiusc', 'cmd'));
  assert.deepEqual(daEvento({ code: 'KeyK', key: 'k', ctrlKey: true, altKey: true }), s('KeyK', 'ctrl', 'opt'));
  // solo un modificatore giù: si aspetta il tasto
  for (const code of ['ShiftLeft', 'MetaRight', 'ControlLeft', 'AltRight', 'CapsLock', '']) assert.equal(daEvento({ code, metaKey: true }), null);
});

// ───────────────────────────── la scelta salvata ─────────────────────────────

test('la scelta in barra.json: di serie accesa con ⇧⌘2, una scorciatoia storta non si salva, spenta e riaccesa tiene la combinazione', (t) => {
  const cartella = cartellaTemporanea(t);
  const config = { cartellaDati: cartella, installato: true };
  // senza file (un assistente aggiornato da una versione di prima): accesa, quella di serie
  assert.deepEqual(leggiBarra(cartella), { acceso: true, tasto: 'Digit2', modificatori: ['maiusc', 'cmd'] });
  const pagina = barraPerLaPagina(config, { piattaforma: 'darwin' });
  assert.deepEqual(pagina, {
    acceso: true, scorciatoia: s('Digit2', 'maiusc', 'cmd'), etichetta: '⇧⌘2', aParole: 'Maiusc+Cmd+2',
    diSerie: { tasto: 'Digit2', modificatori: ['maiusc', 'cmd'], etichetta: '⇧⌘2' }, installato: true,
  });
  // su Windows la barra non c'è: né nella pagina né nelle azioni
  assert.equal(barraPerLaPagina(config, { piattaforma: 'win32' }), null);
  assert.throws(() => azioneBarra(config, { azione: 'spegni' }, { piattaforma: 'win32' }), (e) => e.http === 409 && /solo nell'assistente per Mac/.test(e.message));
  assert.equal(fs.existsSync(path.join(cartella, FILE_BARRA)), false);

  const presa = azioneBarra(config, { azione: 'scorciatoia', tasto: 'Digit2', modificatori: ['cmd'] }, { piattaforma: 'darwin' });
  assert.equal(presa.ok, true);
  assert.equal(presa.messaggio, 'Barra rapida accesa: ⌘2 (Cmd+2) la apre da qualunque programma.');
  assert.match(presa.avviso, /nei browser porta alla scheda 2/);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(cartella, FILE_BARRA), 'utf8')), { acceso: true, tasto: 'Digit2', modificatori: ['cmd'] });

  // una che non va: errore, e resta quella di prima
  for (const corpo of [{ azione: 'scorciatoia', tasto: 'KeyQ', modificatori: ['cmd'] }, { azione: 'scorciatoia', tasto: 'Digit2', modificatori: [] },
    { azione: 'scorciatoia', tasto: 'Digit2', modificatori: ['maiusc'] }, { azione: 'scorciatoia' }]) {
    assert.throws(() => azioneBarra(config, corpo, { piattaforma: 'darwin' }), (e) => e.http === 400);
  }
  assert.throws(() => azioneBarra(config, { azione: 'cancella' }, { piattaforma: 'darwin' }), (e) => e.http === 400);
  assert.deepEqual(leggiBarra(cartella), { acceso: true, tasto: 'Digit2', modificatori: ['cmd'] });

  const spenta = azioneBarra(config, { azione: 'spegni' }, { piattaforma: 'darwin' });
  assert.equal(spenta.messaggio, 'Barra rapida spenta: la scorciatoia è libera per gli altri programmi.');
  assert.deepEqual(leggiBarra(cartella), { acceso: false, tasto: 'Digit2', modificatori: ['cmd'] });
  assert.equal(azioneBarra(config, { azione: 'accendi' }, { piattaforma: 'darwin' }).barra.etichetta, '⌘2');
  assert.deepEqual(leggiBarra(cartella), { acceso: true, tasto: 'Digit2', modificatori: ['cmd'] });

  // un file storto (scritto a mano, o rovinato) vale quella di serie, senza rompere niente
  fs.writeFileSync(path.join(cartella, FILE_BARRA), '{"acceso":"forse","tasto":"KeyQ","modificatori":["cmd"]}');
  assert.deepEqual(leggiBarra(cartella), { acceso: true, tasto: 'Digit2', modificatori: ['maiusc', 'cmd'] });
  fs.writeFileSync(path.join(cartella, FILE_BARRA), 'non è json');
  assert.deepEqual(leggiBarra(cartella), { acceso: true, tasto: 'Digit2', modificatori: ['maiusc', 'cmd'] });
});

// ───────────────────────────── il server ─────────────────────────────

async function accendi(t) {
  const cartella = cartellaTemporanea(t);
  const config = configDiProva(cartella);
  const orologio = orologioFinto();
  const sbk = sbkInMemoria(orologio);
  const dati = apriDati(config.cartellaDati, { orologio });
  const giro = creaGiro({ config, dati, sbk, orologio });
  const server = await avviaServer({ config, dati, sbk, giro, orologio, collegamento: {}, info: () => ({ prossimo: null, inCorso: false }), dopoAzione: () => {} });
  t.after(() => server.chiudi());
  function chiedi(percorso, { metodo = 'GET', corpo, intestazioni = {}, senza = [] } = {}) {
    const base = { Host: `127.0.0.1:${server.porta}`, 'X-Jarvis-Token': server.token };
    if (metodo === 'POST') Object.assign(base, { Origin: `http://127.0.0.1:${server.porta}`, 'Content-Type': 'application/json' });
    const tutte = { ...base, ...intestazioni };
    for (const nome of senza) delete tutte[nome];
    const dato = corpo === undefined ? null : JSON.stringify(corpo);
    return new Promise((resolve, reject) => {
      const r = http.request({ host: '127.0.0.1', port: server.porta, path: percorso, method: metodo, headers: tutte }, (risposta) => {
        const pezzi = [];
        risposta.on('data', (p) => pezzi.push(p));
        risposta.on('end', () => {
          const testo = Buffer.concat(pezzi).toString('utf8');
          let json = null;
          try {
            json = JSON.parse(testo);
          } catch {
            // la pagina
          }
          resolve({ codice: risposta.statusCode, intestazioni: risposta.headers, testo, json });
        });
      });
      r.on('error', reject);
      if (dato !== null) r.write(dato);
      r.end();
    });
  }
  return { config, server, chiedi };
}

test('la pagina /barra: lo stesso token e la stessa CSP della pagina grande, solo file del pannello', async (t) => {
  const { server, chiedi } = await accendi(t);
  const r = await chiedi('/barra', { senza: ['X-Jarvis-Token'] });
  assert.equal(r.codice, 200);
  assert.match(r.intestazioni['content-type'], /^text\/html/);
  assert.ok(r.testo.includes(`<meta name="jarvis-token" content="${server.token}">`));
  const csp = r.intestazioni['content-security-policy'];
  assert.match(csp, /default-src 'none'/);
  assert.match(csp, /style-src 'self'(;|$)/);
  assert.doesNotMatch(csp, /unsafe-inline|unsafe-eval/);
  const nonce = csp.match(/'nonce-([^']+)'/)[1];
  assert.ok(r.testo.includes(`<script nonce="${nonce}" type="module" src="/barra.js"></script>`));
  // niente in linea, niente da fuori: i fogli e gli script del pannello e basta
  const html = leggi('pannello', 'pubblico', 'barra.html');
  assert.doesNotMatch(html, /\sstyle=|<style|\son[a-z]+=|https?:\/\/|<script>(?!<\/script>)/);
  assert.deepEqual([...html.matchAll(/(?:href|src)="([^"]+)"/g)].map((m) => m[1]), ['/stile.css', '/voce.css', '/barra.css', '/barra.js', '/#chat']);
  for (const file of ['barra.js', 'barra.css', 'barra-regole.js', 'barra-sezione.js', 'barra-impostazioni.js']) {
    assert.equal((await chiedi(`/${file}`, { senza: ['X-Jarvis-Token'] })).codice, 200, file);
  }
  // da un altro sito la pagina non si apre (lo stesso controllo dell'Host della pagina grande)
  assert.equal((await chiedi('/barra', { intestazioni: { Host: 'esempio.example' } })).codice, 403);
});

test('POST /api/barra: con il token, dalla pagina, solo sul Mac; /api/tutto ha la voce «barra» solo sul Mac', async (t) => {
  const { config, chiedi } = await accendi(t);
  const tutto = (await chiedi('/api/tutto')).json;
  if (SU_MAC) assert.deepEqual(tutto.barra, barraPerLaPagina(config));
  else assert.equal('barra' in tutto, false);

  const corpo = { azione: 'scorciatoia', tasto: 'KeyK', modificatori: ['ctrl', 'opt'] };
  // senza token, da un'altra origine, senza JSON: no, e il file non si tocca
  assert.equal((await chiedi('/api/barra', { metodo: 'POST', corpo, senza: ['X-Jarvis-Token'] })).codice, 403);
  assert.equal((await chiedi('/api/barra', { metodo: 'POST', corpo, intestazioni: { Origin: 'https://esempio.example' } })).codice, 403);
  assert.equal((await chiedi('/api/barra', { metodo: 'POST', corpo, intestazioni: { 'Content-Type': 'text/plain' } })).codice, 415);
  assert.equal((await chiedi('/api/barra', { metodo: 'GET' })).codice, 404);
  assert.equal(fs.existsSync(path.join(config.cartellaDati, FILE_BARRA)), false);

  const r = await chiedi('/api/barra', { metodo: 'POST', corpo });
  if (!SU_MAC) {
    assert.equal(r.codice, 409);
    return;
  }
  assert.equal(r.codice, 200);
  assert.equal(r.json.messaggio, 'Barra rapida accesa: ⌃⌥K (Ctrl+Opzione+K) la apre da qualunque programma.');
  assert.equal((await chiedi('/api/tutto')).json.barra.etichetta, '⌃⌥K');
  const no = await chiedi('/api/barra', { metodo: 'POST', corpo: { azione: 'scorciatoia', tasto: 'KeyK', modificatori: [] } });
  assert.equal(no.codice, 400);
  assert.match(no.json.errore, /Serve almeno un tasto modificatore/);
  assert.equal((await chiedi('/api/tutto')).json.barra.etichetta, '⌃⌥K');
});

// ───────────────────────────── la pagina della barra, senza DOM ─────────────────────────────

test('la barra mostra lo scambio giusto della stessa chat, dice quando pensa e quando il cervello è spento', () => {
  const adesso = Date.parse('2026-12-03T10:00:00.000Z');
  const chat = [
    { id: 'm1', da: 'tu', testo: 'Vecchia domanda', quando: '2026-12-03T08:00:00.000Z', ordine: 'o1' },
    { id: 'm2', da: 'jarvis', testo: 'Vecchia risposta', quando: '2026-12-03T08:01:00.000Z', ordine: 'o1' },
    { id: 'm3', da: 'tu', testo: 'Che riunioni ho oggi?', quando: '2026-12-03T09:50:00.000Z', ordine: 'o2' },
    { id: 'm4', da: 'jarvis', testo: 'Ricevuto: ci penso io.', quando: '2026-12-03T09:50:05.000Z', ordine: 'o2' },
    { id: 'm5', da: 'tu', testo: '', immagini: [{ id: 'a' }, { id: 'b' }], quando: '2026-12-03T09:51:00.000Z', ordine: 'o3' },
  ];
  // con l'ordine mandato dalla barra: da quel messaggio in giù (anche quelli mandati dopo dalla finestra grande)
  assert.deepEqual(scambioDaMostrare(chat, { dal: 'o2', adesso }).map((m) => m.id), ['m3', 'm4', 'm5']);
  // senza: dall'ultimo messaggio tuo, se la chat si è mossa nell'ultima mezz'ora; se no la barra parte vuota
  assert.deepEqual(scambioDaMostrare(chat, { adesso }).map((m) => m.id), ['m5']);
  assert.deepEqual(scambioDaMostrare(chat, { adesso: adesso + 3 * 3600000 }), []);
  assert.deepEqual(scambioDaMostrare(null, { adesso }), []);
  // un messaggio di sole immagini (dalla chat grande) si dice a parole
  assert.equal(testoDelMessaggio(chat[4]), '(2 immagini)');
  assert.equal(testoDelMessaggio({ testo: 'Guarda', immagini: [{}] }), 'Guarda (un\'immagine)');

  assert.equal(pensa({ ordini: { aperti: 1 } }, chat.slice(2, 3)), true);
  assert.equal(pensa({ ordini: { aperti: 0 } }, chat.slice(2, 3)), false);
  assert.equal(pensa({ ordini: { aperti: 1 } }, []), false);

  assert.equal(rigaCervello({ cervello: { acceso: true } }), null);
  assert.match(rigaCervello({ cervello: { acceso: true, fermo: { breve: 'il limite del piano' } } }).testo, /acceso ma fermo: il limite del piano/);
  const spento = rigaCervello({ cervello: { acceso: false }, installato: { ore: 2 } });
  assert.equal(spento.accendi, true);
  assert.match(rigaTasti({}, true), /Invio manda · Maiusc\+Invio va a capo · Esc chiude/);
});

test('il codice della pagina della barra: nessun HTML composto, nessun indirizzo da fuori, solo il token e i suoi ponti', () => {
  const js = leggi('pannello', 'pubblico', 'barra.js').replace(/^\s*\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.doesNotMatch(js, /innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function|https?:\/\//);
  assert.equal((js.match(/fetch\(/g) ?? []).length, 1);
  assert.match(js, /'X-Jarvis-Token': token/);
  // i ponti: quello della barra (chiudi, apri, altezza, ricarica, pronta) e la voce, la stessa della chat
  assert.match(js, /messageHandlers\?\.barra/);
  assert.match(js, /collegaVoce\(/);
  assert.deepEqual([...new Set([...js.matchAll(/cosa: '([a-z]+)'/g)].map((m) => m[1]))].sort(), ['altezza', 'apri', 'chiudi', 'pronta', 'ricarica']);
  for (const percorso of ['/api/tutto', '/api/messaggio', '/api/cervello']) assert.ok(js.includes(`'${percorso}'`), percorso);
  const css = leggi('pannello', 'pubblico', 'barra.css');
  assert.doesNotMatch(css, /url\(|@import|https?:/);
});

// ───────────────────────────── «La barra rapida» in Personalizza ─────────────────────────────

const BARRA = { acceso: true, scorciatoia: s('Digit2', 'maiusc', 'cmd'), etichetta: '⇧⌘2', aParole: 'Maiusc+Cmd+2', diSerie: { tasto: 'Digit2', modificatori: ['maiusc', 'cmd'], etichetta: '⇧⌘2' }, installato: true };
const uiDi = (barra = null) => ({ errori: {}, inCorso: {}, esiti: {}, ...(barra ? { barra } : {}) });

test('la voce «La barra rapida»: non c\'è su Windows, nel browser dice solo la scelta, nell\'app si cambia, si spegne e si riaccende', () => {
  assert.equal(sezioneBarraRapida({}, uiDi()), '');
  assert.equal(sezioneBarraRapida({ barra: null }, uiDi()), '');
  // nel browser (nessun ponte): la scelta, e che si cambia dall'app
  const browser = sezioneBarraRapida({ barra: BARRA }, uiDi());
  assert.match(browser, /<h2 class="titolo-sezione">La barra rapida<\/h2>/);
  assert.match(browser, /Accesa: <strong>⇧⌘2<\/strong> <span class="discreto">\(Maiusc\+Cmd\+2\)<\/span> la apre\./);
  assert.match(browser, /si cambia dalla finestra dell'assistente installato sul Mac/);
  assert.doesNotMatch(browser, /data-azione=/);
  // nell'app
  const ponte = { ponte: true, accesa: true, registrata: true, sospesa: false, no: '' };
  const app = sezioneBarraRapida({ barra: BARRA }, uiDi({ ponte }));
  assert.match(app, /apre la barra da qualunque programma; la stessa combinazione la chiude/);
  assert.deepEqual([...app.matchAll(/data-azione="([^"]+)"/g)].map((m) => m[1]), ['barra-cambia', 'barra-spegni']);
  // con un'altra combinazione c'è anche «Torna a ⇧⌘2»; spenta, «Accendi la barra»
  const altra = { ...BARRA, acceso: false, scorciatoia: s('KeyK', 'ctrl', 'opt'), etichetta: '⌃⌥K', aParole: 'Ctrl+Opzione+K' };
  const spenta = sezioneBarraRapida({ barra: altra }, uiDi({ ponte: { ...ponte, accesa: false, registrata: false } }));
  assert.match(spenta, /Spenta: la combinazione <strong>⌃⌥K<\/strong>/);
  assert.deepEqual([...spenta.matchAll(/data-azione="([^"]+)"/g)].map((m) => m[1]), ['barra-cambia', 'barra-accendi', 'barra-di-serie']);
  assert.match(spenta, /Torna a ⇧⌘2/);
  // accesa nel file ma il Mac non l'ha data all'app: si dice, con il perché
  const nonPresa = sezioneBarraRapida({ barra: BARRA }, uiDi({ ponte: { ...ponte, registrata: false, no: 'sistema' } }));
  assert.match(nonPresa, /non funziona: il Mac non l'ha data all'assistente \(è già di un'abbreviazione del Mac\)/);
  // mentre si registra: cosa premere, e Annulla
  const registra = sezioneBarraRapida({ barra: BARRA }, uiDi({ ponte, registra: true }));
  assert.match(registra, /Premi adesso la combinazione nuova, con Cmd o Ctrl/);
  assert.deepEqual([...registra.matchAll(/data-azione="([^"]+)"/g)].map((m) => m[1]), ['barra-annulla']);
  // i nomi arrivano dal server: si proteggono
  assert.doesNotMatch(sezioneBarraRapida({ barra: { ...BARRA, etichetta: '<img src=x>' } }, uiDi()), /<img/);
  // la voce sta in Personalizza
  assert.match(vistaPersonalizza({ barra: BARRA }, new Date()), /data-k="barra-rapida"/);
  assert.doesNotMatch(vistaPersonalizza({}, new Date()), /barra-rapida/);
});

/** Il ponte del Mac finto: risponde come mac/Barra.swift (prendi, spegni, registra, stato) e tiene il conto. */
function macFinto({ rifiuta = new Set(), accesa = s('Digit2', 'maiusc', 'cmd') } = {}) {
  const chiamate = [];
  const stato = { scelta: accesa, sospesa: false };
  const perLaPagina = () => ({ ponte: true, accesa: Boolean(stato.scelta), registrata: Boolean(stato.scelta) && !stato.sospesa, sospesa: stato.sospesa, no: '', ...(stato.scelta ? { scorciatoia: { ...stato.scelta, etichetta: etichetta(stato.scelta) } } : {}) });
  const postMessage = async (corpo) => {
    chiamate.push(JSON.parse(JSON.stringify(corpo)));
    let esito = { ok: true };
    if (corpo.cosa === 'prendi') {
      const nuova = s(corpo.tasto, ...corpo.modificatori);
      if (rifiuta.has(etichetta(nuova))) esito = { ok: false, errore: 'sistema' };
      else Object.assign(stato, { scelta: nuova, sospesa: false });
    } else if (corpo.cosa === 'spegni') {
      Object.assign(stato, { scelta: null, sospesa: false });
    } else if (corpo.cosa === 'registra') {
      stato.sospesa = corpo.acceso && Boolean(stato.scelta);
    }
    return { ...esito, ...perLaPagina() };
  };
  return { chiamate, stato, finestra: new FinestraFinta({ webkit: { messageHandlers: { scorciatoia: { postMessage } } } }) };
}

/** La pagina intorno ai clic: lo stato, l'api del pannello finta, esegui come in app.js. */
function paginaFinta({ apiNo = false } = {}) {
  const pagina = {
    stato: { dati: { barra: { ...BARRA } }, ui: uiDi() },
    mandate: [],
    disegni: 0,
    lavori: [],
  };
  pagina.api = async (percorso, corpo) => {
    pagina.mandate.push([percorso, corpo]);
    if (apiNo) throw new Error('Il pannello non risponde.');
    const nuova = corpo.azione === 'scorciatoia' ? s(corpo.tasto, ...corpo.modificatori) : pagina.stato.dati.barra.scorciatoia;
    pagina.stato.dati.barra = { ...pagina.stato.dati.barra, acceso: corpo.azione !== 'spegni', scorciatoia: nuova, etichetta: etichetta(nuova), aParole: aParole(nuova) };
    return { ok: true, messaggio: corpo.azione === 'spegni' ? 'Barra rapida spenta.' : `Barra rapida accesa: ${etichetta(nuova)}.` };
  };
  pagina.disegna = () => {
    pagina.disegni += 1;
  };
  pagina.esegui = (nome, lavoro) => {
    const p = (async () => {
      pagina.stato.ui.inCorso[nome] = true;
      try {
        await lavoro();
      } catch (e) {
        pagina.stato.ui.errori[nome] = e.message;
      }
      delete pagina.stato.ui.inCorso[nome];
    })();
    pagina.lavori.push(p);
    return p;
  };
  pagina.clic = (azione, finestra) => clicBarra(azione, null, { stato: pagina.stato, api: pagina.api, esegui: pagina.esegui, disegna: pagina.disegna, finestra });
  pagina.finito = async () => {
    for (let i = 0; i < 20; i += 1) await new Promise((r) => setImmediate(r));
    await Promise.all(pagina.lavori);
  };
  return pagina;
}

const tasto = (code, mod = {}) => eventoFinto('keydown', { code, key: code, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...mod });

test('la registrazione smette da sola: in un\'altra vista e dopo un minuto, così i tasti tornano alla pagina', async () => {
  const mac = macFinto();
  const p = paginaFinta();
  p.clic('barra-cambia', mac.finestra);
  await p.finito();
  assert.equal(p.stato.ui.barra.registra, true);
  // la persona va in Chat: si smette, l'app rimette quella accesa, i tasti non si fermano più
  mac.finestra.dispatchEvent(eventoFinto('hashchange', {}));
  await p.finito();
  assert.equal(p.stato.ui.barra.registra, false);
  assert.deepEqual(mac.chiamate.slice(-1), [{ cosa: 'registra', acceso: false }]);
  assert.equal(mac.stato.sospesa, false);
  const dopo = tasto('KeyK', { metaKey: true });
  mac.finestra.dispatchEvent(dopo);
  assert.equal(dopo.defaultPrevented, false, 'Cmd+K in chat non diventa la scorciatoia');
  assert.deepEqual(p.mandate, []);
  // il minuto: lo stesso limite dell'app
  assert.equal(REGISTRA_MS, 60000);
  const sorgente = leggi('pannello/pubblico/barra-impostazioni.js');
  assert.match(sorgente, /setTimeout\(contesto\.lascia, REGISTRA_MS\)/);
  assert.match(sorgente, /clearTimeout\(contesto\.scade\)/);
});

test('se l\'app tiene una combinazione diversa da quella salvata, alla riapertura vale quella salvata (una volta)', async () => {
  const mac = macFinto({ accesa: s('KeyK', 'ctrl', 'opt') });
  const p = paginaFinta();
  collegaBarraRapida({ stato: p.stato, disegna: p.disegna, finestra: mac.finestra });
  await p.finito();
  assert.deepEqual(mac.chiamate, [{ cosa: 'stato' }, { cosa: 'prendi', tasto: 'Digit2', modificatori: ['maiusc', 'cmd'] }]);
  assert.equal(etichetta(mac.stato.scelta), '⇧⌘2');
  // salvata spenta, l'app ne tiene una: si spegne
  const mac2 = macFinto();
  const p2 = paginaFinta();
  p2.stato.dati.barra = { ...p2.stato.dati.barra, acceso: false };
  collegaBarraRapida({ stato: p2.stato, disegna: p2.disegna, finestra: mac2.finestra });
  await p2.finito();
  assert.deepEqual(mac2.chiamate, [{ cosa: 'stato' }, { cosa: 'spegni' }]);
  // allineate: solo lo stato
  const mac3 = macFinto();
  const p3 = paginaFinta();
  collegaBarraRapida({ stato: p3.stato, disegna: p3.disegna, finestra: mac3.finestra });
  await p3.finito();
  assert.deepEqual(mac3.chiamate, [{ cosa: 'stato' }]);
  // se l'app dice di no, non si riprova a ogni ritorno della finestra
  const mac4 = macFinto({ accesa: s('KeyK', 'ctrl', 'opt'), rifiuta: new Set(['⇧⌘2']) });
  const p4 = paginaFinta();
  collegaBarraRapida({ stato: p4.stato, disegna: p4.disegna, finestra: mac4.finestra });
  await p4.finito();
  mac4.finestra.dispatchEvent(eventoFinto('focus', {}));
  await p4.finito();
  assert.equal(mac4.chiamate.filter((c) => c.cosa === 'prendi').length, 1);
});


test('«Cambia la scorciatoia»: la combinazione premuta va prima all\'app del Mac e poi al pannello; quella accesa tace mentre si preme', async () => {
  const mac = macFinto();
  const p = paginaFinta();
  collegaBarraRapida({ stato: p.stato, disegna: p.disegna, finestra: mac.finestra });
  await p.finito();
  assert.equal(p.stato.ui.barra.ponte.registrata, true);

  p.clic('barra-cambia', mac.finestra);
  await p.finito();
  assert.equal(p.stato.ui.barra.registra, true);
  assert.deepEqual(mac.chiamate.slice(-1), [{ cosa: 'registra', acceso: true }]);
  assert.equal(mac.stato.sospesa, true, 'quella accesa tace mentre si registra');

  // un modificatore da solo: si aspetta; una combinazione che non va: si dice e si continua ad ascoltare
  const solo = tasto('MetaLeft', { metaKey: true });
  mac.finestra.dispatchEvent(solo);
  assert.equal(solo.defaultPrevented, true);
  mac.finestra.dispatchEvent(tasto('KeyQ', { metaKey: true }));
  assert.match(p.stato.ui.errori.barra, /^⌘Q: .*è del Mac o serve in tutti i programmi/);
  mac.finestra.dispatchEvent(tasto('Digit2'));
  assert.match(p.stato.ui.errori.barra, /^2: Serve almeno un tasto modificatore/);
  assert.equal(p.stato.ui.barra.registra, true);
  assert.deepEqual(p.mandate, []);

  // Cmd+2: presa dall'app, salvata nel pannello, con l'avviso
  const cmd2 = tasto('Digit2', { metaKey: true });
  mac.finestra.dispatchEvent(cmd2);
  assert.equal(cmd2.defaultPrevented, true);
  assert.equal(cmd2.fermato, true, 'il tasto non arriva al resto della pagina');
  await p.finito();
  assert.deepEqual(mac.chiamate.slice(-2), [{ cosa: 'registra', acceso: false }, { cosa: 'prendi', tasto: 'Digit2', modificatori: ['cmd'] }]);
  assert.deepEqual(p.mandate, [['/api/barra', { azione: 'scorciatoia', tasto: 'Digit2', modificatori: ['cmd'] }]]);
  assert.equal(p.stato.ui.barra.registra, false);
  assert.equal(p.stato.ui.errori.barra, undefined);
  assert.equal(p.stato.ui.esiti.barra, 'Barra rapida accesa: ⌘2.');
  assert.deepEqual(mac.stato, { scelta: s('Digit2', 'cmd'), sospesa: false });
  // finita la registrazione i tasti non si guardano più
  const dopo = tasto('KeyK', { metaKey: true });
  mac.finestra.dispatchEvent(dopo);
  assert.equal(dopo.defaultPrevented, false);
  assert.deepEqual(mac.finestra.ascoltatori.keydown, []);
});

test('se il Mac non la dà resta quella di prima; se il pannello non la salva, l\'app torna com\'era; Esc annulla', async () => {
  // il Mac dice di no (è un'abbreviazione del sistema): niente al pannello, resta ⇧⌘2
  const mac = macFinto({ rifiuta: new Set(['⌃⌥K']) });
  const p = paginaFinta();
  p.clic('barra-cambia', mac.finestra);
  await p.finito();
  mac.finestra.dispatchEvent(tasto('KeyK', { ctrlKey: true, altKey: true }));
  await p.finito();
  assert.match(p.stato.ui.errori.barra, /⌃⌥K è già usata dal Mac \(Impostazioni di Sistema › Tastiera › Abbreviazioni\): scegline un'altra\. Resta ⇧⌘2\./);
  assert.deepEqual(p.mandate, []);
  assert.deepEqual(mac.stato, { scelta: s('Digit2', 'maiusc', 'cmd'), sospesa: false });

  // Esc: si smette, quella accesa torna
  p.clic('barra-cambia', mac.finestra);
  await p.finito();
  assert.equal(mac.stato.sospesa, true);
  mac.finestra.dispatchEvent(tasto('Escape'));
  await p.finito();
  assert.equal(p.stato.ui.barra.registra, false);
  assert.deepEqual(mac.stato, { scelta: s('Digit2', 'maiusc', 'cmd'), sospesa: false });
  assert.deepEqual(p.mandate, []);

  // il pannello non risponde: l'app rimette quella di prima
  const mac2 = macFinto();
  const p2 = paginaFinta({ apiNo: true });
  p2.clic('barra-cambia', mac2.finestra);
  await p2.finito();
  mac2.finestra.dispatchEvent(tasto('KeyK', { ctrlKey: true, altKey: true }));
  await p2.finito();
  assert.equal(p2.stato.ui.errori.barra, 'Il pannello non risponde.');
  assert.deepEqual(mac2.chiamate.slice(-2), [{ cosa: 'prendi', tasto: 'KeyK', modificatori: ['ctrl', 'opt'] }, { cosa: 'prendi', tasto: 'Digit2', modificatori: ['maiusc', 'cmd'] }]);
  assert.deepEqual(mac2.stato.scelta, s('Digit2', 'maiusc', 'cmd'));
});

test('«Spegni la barra» e «Accendi la barra»: prima l\'app, poi il pannello; nel browser senza ponte non succede niente', async () => {
  const mac = macFinto();
  const p = paginaFinta();
  p.clic('barra-spegni', mac.finestra);
  await p.finito();
  assert.deepEqual(mac.chiamate, [{ cosa: 'spegni' }]);
  assert.deepEqual(p.mandate, [['/api/barra', { azione: 'spegni' }]]);
  assert.equal(mac.stato.scelta, null);
  assert.equal(p.stato.dati.barra.acceso, false);
  p.clic('barra-accendi', mac.finestra);
  await p.finito();
  assert.deepEqual(mac.chiamate.slice(-1), [{ cosa: 'prendi', tasto: 'Digit2', modificatori: ['maiusc', 'cmd'] }]);
  assert.deepEqual(p.mandate.slice(-1), [['/api/barra', { azione: 'scorciatoia', tasto: 'Digit2', modificatori: ['maiusc', 'cmd'] }]]);
  assert.equal(p.stato.dati.barra.acceso, true);

  // spegnere quando il pannello non salva: l'app la riprende
  const mac2 = macFinto();
  const p2 = paginaFinta({ apiNo: true });
  p2.clic('barra-spegni', mac2.finestra);
  await p2.finito();
  assert.equal(p2.stato.ui.errori.barra, 'Il pannello non risponde.');
  assert.deepEqual(mac2.stato.scelta, s('Digit2', 'maiusc', 'cmd'));

  // nel browser: nessun ponte, nessun ascolto, un errore che lo dice
  const browser = new FinestraFinta({});
  const p3 = paginaFinta();
  collegaBarraRapida({ stato: p3.stato, disegna: p3.disegna, finestra: browser });
  p3.clic('barra-di-serie', browser);
  await p3.finito();
  assert.match(p3.stato.ui.errori.barra, /serve la finestra dell'assistente installato sul Mac/);
  assert.deepEqual(p3.mandate, []);
});

// ───────────────────────────── l'app per Mac, dal sorgente ─────────────────────────────

test('l\'app per Mac: la scorciatoia con RegisterEventHotKey, nessun permesso di Accessibilità, nessun tasto letto, una finestrella che non attiva l\'app', () => {
  const barra = leggi('mac', 'Barra.swift');
  const senzaCommenti = barra.replace(/^\s*\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.match(senzaCommenti, /RegisterEventHotKey\(/);
  assert.match(senzaCommenti, /UnregisterEventHotKey\(/);
  assert.match(senzaCommenti, /kEventHotKeyPressed/);
  // niente che legga la tastiera o chieda i permessi di Accessibilità e Monitoraggio dell'input
  assert.doesNotMatch(senzaCommenti, /addGlobalMonitorForEvents|addLocalMonitorForEvents|CGEvent(Tap|Post|CreateKeyboardEvent)|AXIsProcessTrusted|IOHIDRequestAccess|IOHIDCheckAccess|CGRequestListenEventAccess|kEventRawKey/);
  // niente impostazioni del Mac cambiate, niente codice composto mandato alla pagina
  assert.doesNotMatch(senzaCommenti, /x-apple\.systempreferences|tccutil|defaults write|evaluateJavaScript|UserDefaults/);
  // la finestrella: non attiva l'app, sopra le altre e sulle app a tutto schermo, si nasconde con un clic fuori
  assert.match(senzaCommenti, /styleMask: \[\.borderless, \.nonactivatingPanel\]/);
  assert.match(senzaCommenti, /collectionBehavior = \[\.canJoinAllSpaces, \.fullScreenAuxiliary, \.transient, \.ignoresCycle\]/);
  assert.match(senzaCommenti, /func windowDidResignKey\(_ notifica: Notification\) \{\n    if voce\.chiedePermessi \{ return \}\n    nascondi\(\)\n  \}/);
  assert.doesNotMatch(senzaCommenti.slice(senzaCommenti.indexOf('func mostra()'), senzaCommenti.indexOf('func nascondi()')), /activate|orderFrontRegardless/);
  // carica solo la sua pagina; i ponti rispondono solo alla pagina della barra, sulla porta dell'assistente
  assert.match(senzaCommenti, /URL\(string: "http:\/\/127\.0\.0\.1:\\\(porta\)\/barra"\)/);
  assert.match(senzaCommenti, /m\.webView === vista && indirizzoDellaBarra\(vista\.url\?\.absoluteString \?\? "", porta: porta\) &&\s+richiestaDallAssistente\(protocollo: o\.protocol, host: o\.host, porta: o\.port, principale: m\.frameInfo\.isMainFrame, portaAssistente: porta\)/);
  assert.equal((senzaCommenti.match(/addScriptMessageHandler\(/g) ?? []).length, 3, 'voce e barra nella finestrella, scorciatoia nella pagina grande');
  assert.match(senzaCommenti, /addScriptMessageHandler\(voce, contentWorld: \.page, name: "voce"\)/);
  assert.match(senzaCommenti, /addScriptMessageHandler\(ponte, contentWorld: \.page, name: "barra"\)/);
  assert.match(senzaCommenti, /addScriptMessageHandler\(ponte, contentWorld: \.page, name: "scorciatoia"\)/);
  assert.match(senzaCommenti, /conf\.websiteDataStore = \.nonPersistent\(\)/);

  // le stesse regole della pagina: i tasti con i loro codici e le combinazioni riservate
  const inizioTasti = barra.indexOf('= [', barra.indexOf('let TASTI_DELLA_BARRA'));
  const tasti = Object.fromEntries([...barra.slice(inizioTasti, barra.indexOf(']', inizioTasti))
    .matchAll(/"([A-Za-z0-9]+)": 0x([0-9a-f]+)/g)].map((m) => [m[1], parseInt(m[2], 16)]));
  assert.deepEqual(tasti, { ...TASTI });
  const regole = leggi('pannello', 'pubblico', 'barra-regole.js');
  const riservate = (testo, inizio) => testo.slice(testo.indexOf(inizio), testo.indexOf('\n\n', testo.indexOf(inizio)));
  assert.equal(riservate(barra, 'let RISERVATE_DELLA_BARRA').match(/"QWHMCVXZASFPNOTR"/)?.[0], '"QWHMCVXZASFPNOTR"');
  assert.match(riservate(regole, 'const RISERVATE'), /'QWHMCVXZASFPNOTR'/);
  const elenco = (t) => [...t.matchAll(/["']((?:ctrl|opt|maiusc|cmd)(?:,(?:ctrl|opt|maiusc|cmd))*:[A-Za-z0-9]+)["']/g)].map((m) => m[1]).sort();
  assert.deepEqual(elenco(riservate(barra, 'let RISERVATE_DELLA_BARRA')), elenco(riservate(regole, 'const RISERVATE')));
});

test('l\'avviatore: la barra si prepara con la porta, il ponte della scorciatoia ha il controllo della voce, a finestra chiusa l\'app resta solo con la barra accesa', () => {
  const avviatore = leggi('mac', 'Avviatore.swift');
  const barraSwift = leggi('mac', 'Barra.swift');
  assert.match(avviatore, /barra = BarraRapida\(casa: casa, apri: \{ \[weak self\] dove in self\?\.apriNellaPagina\(dove\) \}\)/);
  assert.match(avviatore, /pagina\.load\(URLRequest\(url: URL\(string: indirizzo\)!\)\)\n\s+barra\.prepara\(porta: porta\)/);
  assert.match(avviatore, /barra\.collegaImpostazioni\(conf\.userContentController, permessa: \{ \[weak self\] m in self\?\.richiestaVocePermessa\(m\) \?\? false \}\)/);
  assert.match(avviatore, /func applicationShouldTerminateAfterLastWindowClosed\(_ app: NSApplication\) -> Bool \{ !\(barra\?\.accesa \?\? false\) \}/);
  // «Spegni», l'installabile (--ferma) e la pagina che si chiude chiudono anche l'app, con la barra accesa
  assert.match(avviatore, /nomeSegnale\(casa, "chiudi"\), object: nil, queue: \.main\) \{ \[weak self\] _ in self\?\.chiudiTutto\(\) \}/);
  assert.match(avviatore, /hasSuffix\("#chiudi-finestra"\) \{ DispatchQueue\.main\.async \{ self\.chiudiTutto\(\) \} \}/);
  // riaperta dal Dock o da Launchpad con il pannello spento: si riaccende come all'avvio e si ricaricano pagina e barra
  assert.match(avviatore, /NSApp\.activate\(ignoringOtherApps: true\)\n    riaccendiSeSpento\(\)\n  \}/);
  assert.match(avviatore, /let spento = chiRisponde\(porta\(casa\), casa\) == \.nessuno/);
  assert.match(avviatore, /guard spento, chi == \.assistente, aperta == self\.portaPagina else \{ return \}\n        self\.ricarica\(\)\n        self\.barra\.carica\(\)/);
  // la domanda dei permessi della voce non chiude la barra
  assert.match(barraSwift, /func windowDidResignKey\(_ notifica: Notification\) \{\n    if voce\.chiedePermessi \{ return \}\n    nascondi\(\)/);
  assert.match(avviatore, /private\(set\) var chiedePermessi = false/);
  assert.match(barraSwift, /let VISTE_DALLA_BARRA: Set<String> = \["#chat"\]/);
  assert.match(avviatore, /func chiudiTutto\(\) \{\n\s+finestra\.close\(\)\n\s+NSApp\.terminate\(nil\)\n\s+\}/);
  // la prima volta che la finestra si chiude e l'app resta per la barra, una riga lo dice (poi la finestra si chiude)
  assert.match(avviatore, /func windowShouldClose\(_ w: NSWindow\) -> Bool \{\n\s+guard let avviso = barra\?\.avvisoDaDare else \{ return true \}/);
  assert.match(avviatore, /a\.beginSheetModal\(for: w\) \{ \[weak self\] _ in\n\s+self\?\.barra\.avvisoDato\(\)\n\s+w\.close\(\)/);
  // «Apri nell'assistente»: la vista passa come argomento, mai dentro il codice
  assert.match(avviatore, /pagina\.callAsyncJavaScript\("if \(location\.hash !== dove\) location\.hash = dove;", arguments: \["dove": dove\]/);

  const costruisci = leggi('mac', 'costruisci.sh');
  // la barra arriva con la 0.5.2: la versione è almeno quella (anche dopo l'unione con altri rami che la alzano)
  const versione = costruisci.match(/^VERSIONE='(\d+)\.(\d+)\.(\d+)'$/m)?.slice(1).map(Number);
  assert.ok(versione, 'VERSIONE in mac/costruisci.sh');
  const [a, b, c] = versione;
  assert.ok(a > 0 || b > 5 || (b === 5 && c >= 2), `versione ${versione.join('.')} prima della 0.5.2`);
  assert.match(costruisci, /cp "\$QUI\/Avviatore\.swift" "\$SORGENTI\/main\.swift"/);
  assert.match(costruisci, /-o "\$APP\/Contents\/MacOS\/AssistenteAI" "\$SORGENTI"\/\*\.swift/);
  assert.doesNotMatch(costruisci, /swiftc[^\n]*"\$QUI\/Avviatore\.swift"/);
});
