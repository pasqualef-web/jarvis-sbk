// La prova nel browser vero: accende tutto come la prova d'insieme (sostituto di SBK, cartelle temporanee,
// porta scelta dal sistema) e guida un browser senza finestra sulla pagina: clic, testo, tasti.
//
// È a richiesta, perché serve un browser installato: si lancia indicando l'eseguibile di Chrome o Edge in
// JARVIS_SBK_BROWSER. Senza quella variabile si salta. Il browser parte con un profilo temporaneo e vuoto:
// non tocca quello della persona e apre solo la pagina locale del pannello.
//
// Nessuna dipendenza: parla col browser con il protocollo DevTools sul WebSocket di Node.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { avvia, preparaEsempio } from '../avvia.mjs';
import { RADICE, normalizzaConfig } from '../lib/config.mjs';
import { apriDati } from '../lib/dati.mjs';
import { proponiRegola } from '../lib/stile.mjs';
import { avviaServer } from '../pannello/server.mjs';
import { cartellaTemporanea, configDiProva } from './aiuti.mjs';
import { INDIRIZZO, TOKEN } from './finti/dirette-finte.mjs';
import { GH, SEGRETO, serviziFinti } from './finti/strumenti-finti.mjs';

const BROWSER = process.env.JARVIS_SBK_BROWSER;
const FOTO = process.env.JARVIS_SBK_FOTO; // facoltativa: una cartella dove salvare gli screenshot dei passi

/**
 * Lancia il browser senza finestra e restituisce una sessione sulla pagina, con gli attrezzi per guidarla.
 * `chiudi()` va chiamata sempre alla fine: aspetta che il browser sia uscito davvero, altrimenti su Windows il
 * suo profilo resta occupato e la cartella temporanea non si riesce a togliere.
 */
async function apriBrowser(profilo) {
  const processo = spawn(BROWSER, ['--headless=new', '--disable-gpu', '--no-first-run', '--disable-extensions', '--remote-debugging-port=0', `--user-data-dir=${profilo}`, 'about:blank'], {
    stdio: ['ignore', 'ignore', 'pipe'],
    windowsHide: true,
  });
  const uscito = new Promise((resolve) => processo.once('exit', resolve));
  let ws = null;
  async function chiudi() {
    try {
      ws?.close();
    } catch {
      // già chiuso
    }
    processo.kill();
    await Promise.race([uscito, new Promise((resolve) => setTimeout(resolve, 5000))]);
    // i processi figli del browser lasciano andare i file un attimo dopo
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  try {
    return await collega(processo, chiudi, (aperto) => {
      ws = aperto;
    });
  } catch (errore) {
    await chiudi();
    throw errore;
  }
}

async function collega(processo, chiudi, tieni) {
  const indirizzo = await new Promise((resolve, reject) => {
    let testo = '';
    const scadenza = setTimeout(() => reject(new Error('il browser non è partito entro 30 secondi')), 30000);
    processo.stderr.on('data', (pezzo) => {
      testo += pezzo;
      const m = testo.match(/DevTools listening on (ws:\/\/\S+)/);
      if (m) {
        clearTimeout(scadenza);
        resolve(m[1]);
      }
    });
    processo.on('error', reject);
  });

  const ws = new WebSocket(indirizzo);
  tieni(ws);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });

  let prossimo = 0;
  const attese = new Map();
  const problemi = []; // errori di script e violazioni della CSP visti dal browser
  ws.addEventListener('message', (evento) => {
    const m = JSON.parse(evento.data);
    if (m.id && attese.has(m.id)) {
      const { resolve, reject } = attese.get(m.id);
      attese.delete(m.id);
      if (m.error) reject(new Error(`${m.error.message}`));
      else resolve(m.result);
    } else if (m.method === 'Runtime.exceptionThrown') {
      problemi.push(`eccezione: ${m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text}`);
    } else if (m.method === 'Log.entryAdded' && ['error', 'warning'].includes(m.params.entry.level)) {
      problemi.push(`${m.params.entry.source}: ${m.params.entry.text}${m.params.entry.url ? ` (${new URL(m.params.entry.url).pathname})` : ''}`);
    }
  });
  /** Manda un comando al browser. Se non risponde entro 30 secondi è un errore, non un'attesa infinita. */
  function manda(metodo, parametri = {}, sessione) {
    const id = (prossimo += 1);
    return new Promise((resolve, reject) => {
      const scadenza = setTimeout(() => {
        attese.delete(id);
        reject(new Error(`il browser non ha risposto a ${metodo} entro 30 secondi`));
      }, 30000);
      attese.set(id, {
        resolve: (valore) => {
          clearTimeout(scadenza);
          resolve(valore);
        },
        reject: (errore) => {
          clearTimeout(scadenza);
          reject(errore);
        },
      });
      ws.send(JSON.stringify({ id, method: metodo, params: parametri, ...(sessione ? { sessionId: sessione } : {}) }));
    });
  }

  const { targetId } = await manda('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await manda('Target.attachToTarget', { targetId, flatten: true });
  const pagina = (metodo, parametri) => manda(metodo, parametri, sessionId);
  await pagina('Page.enable');
  await pagina('Runtime.enable');
  await pagina('Log.enable');
  await pagina('Emulation.setDeviceMetricsOverride', { width: 1500, height: 1100, deviceScaleFactor: 1, mobile: false });

  /** Valuta un'espressione nella pagina e ne restituisce il valore. */
  async function valuta(espressione) {
    const esito = await pagina('Runtime.evaluate', { expression: espressione, awaitPromise: true, returnByValue: true });
    if (esito.exceptionDetails) throw new Error(`nella pagina: ${esito.exceptionDetails.exception?.description ?? esito.exceptionDetails.text}`);
    return esito.result.value;
  }
  /** Aspetta che un'espressione diventi vera nella pagina. */
  async function aspetta(espressione, cosa, ms = 20000) {
    const fine = Date.now() + ms;
    for (;;) {
      if (await valuta(`Boolean(${espressione})`)) return;
      if (Date.now() > fine) throw new Error(`non è successo entro ${ms / 1000} secondi: ${cosa}`);
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
  }
  const q = (selettore) => `document.querySelector(${JSON.stringify(selettore)})`;
  /** Un clic vero: il puntatore del browser va al centro dell'elemento, preme e rilascia. */
  async function clic(selettore) {
    await aspetta(q(selettore), `compare ${selettore}`);
    const punto = await valuta(`(() => { const e = ${q(selettore)}; e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
    for (const type of ['mousePressed', 'mouseReleased']) {
      await pagina('Input.dispatchMouseEvent', { type, x: punto.x, y: punto.y, button: 'left', clickCount: 1 });
    }
  }
  /**
   * Un trascinamento vero con il puntatore del browser: si porta sopra il punto `da`, preme il tasto sinistro, si
   * muove a piccoli passi fino ad `a` tenendolo premuto, e lo rilascia. Sono gli eventi del mouse che arrivano alla
   * pagina come quelli di una persona (pointerdown, pointermove, pointerup), non chiamate alle sue funzioni.
   * `aMeta` si chiama arrivati sopra `a`, con il tasto ancora premuto (per vedere e fotografare l'ombra).
   */
  async function trascina(da, a, { passi = 14, aMeta = null } = {}) {
    await pagina('Input.dispatchMouseEvent', { type: 'mouseMoved', x: da.x, y: da.y, button: 'none', buttons: 0 });
    await pagina('Input.dispatchMouseEvent', { type: 'mousePressed', x: da.x, y: da.y, button: 'left', buttons: 1, clickCount: 1 });
    for (let i = 1; i <= passi; i += 1) {
      const x = da.x + ((a.x - da.x) * i) / passi;
      const y = da.y + ((a.y - da.y) * i) / passi;
      await pagina('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'left', buttons: 1 });
      if (aMeta && i === passi) await aMeta();
    }
    await pagina('Input.dispatchMouseEvent', { type: 'mouseReleased', x: a.x, y: a.y, button: 'left', buttons: 0, clickCount: 1 });
  }
  /** Un tasto, con Maiuscolo se serve (le frecce per spostare e ridimensionare i riquadri). */
  async function tasto(nome, { maiuscolo = false } = {}) {
    const codici = { ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40 };
    const t = { key: nome, code: nome, windowsVirtualKeyCode: codici[nome] ?? 0, nativeVirtualKeyCode: codici[nome] ?? 0, modifiers: maiuscolo ? 8 : 0 };
    await pagina('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...t });
    await pagina('Input.dispatchKeyEvent', { type: 'keyUp', ...t });
  }
  /** Scrive in una casella come dalla tastiera, dopo averci cliccato dentro. */
  async function scrivi(selettore, testo, { svuota = false } = {}) {
    await clic(selettore);
    if (svuota) await valuta(`${q(selettore)}.select()`);
    await pagina('Input.insertText', { text: testo });
  }
  async function invio() {
    const tasto = { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13, text: '\r' };
    await pagina('Input.dispatchKeyEvent', { type: 'keyDown', ...tasto });
    await pagina('Input.dispatchKeyEvent', { type: 'keyUp', ...tasto });
  }
  async function foto(nome) {
    if (!FOTO) return;
    fs.mkdirSync(FOTO, { recursive: true });
    const { data } = await pagina('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(FOTO, `${nome}.png`), Buffer.from(data, 'base64'));
  }
  /** Cambia la misura della finestra (per provare la pagina stretta o bassa). */
  const misura = (larghezza, altezza) => pagina('Emulation.setDeviceMetricsOverride', { width: larghezza, height: altezza, deviceScaleFactor: 1, mobile: false });
  return { vai: (url) => pagina('Page.navigate', { url }), valuta, aspetta, clic, scrivi, invio, foto, misura, trascina, tasto, problemi, q, chiudi };
}

test('nel browser vero: la pagina si carica senza errori e ogni azione arriva fino ai dati', { skip: !BROWSER && 'serve JARVIS_SBK_BROWSER con il percorso di Chrome o Edge', timeout: 180000 }, async (t) => {
  const cartella = cartellaTemporanea(t);
  const config = configDiProva(cartella, {
    sbk: { finto: true, comando: ['node', path.join(RADICE, 'sbk-finto', 'sbk.mjs')], cartellaDati: 'sbk-data', tempoMassimoSecondi: 60 },
    // le fonti a cui collegarsi, per il riquadro in fondo alla barra: una per stato (quelle «fisse» non controllano niente)
    fonti: {
      elenco: [
        { id: 'sbk', nome: 'SBK', tipo: 'sbk', come: 'Parte da solo insieme al pannello.' },
        { id: 'task', nome: 'Task manager', tipo: 'fisso', stato: 'collegata' },
        { id: 'posta', nome: 'Posta', tipo: 'fisso', stato: 'da-collegare', come: 'Collega la posta dalle impostazioni.' },
        { id: 'codice', nome: 'Codice', tipo: 'fisso', stato: 'errore', come: 'Rifai l\'accesso dal terminale.' },
        // una fonte che si controlla davvero, senza lanciare niente: una cartella che all'inizio non c'è
        // (niente «avvia»: la prova nel browser non apre mai una finestra di login)
        { id: 'appunti', nome: 'Appunti', tipo: 'cartella', cartella: 'appunti', serve: 'Gli appunti delle riunioni.' },
      ],
    },
  });
  await preparaEsempio(config);
  const acceso = await avvia({ config, scrivi: () => {} });
  let b = null;
  try {
    assert.equal((await acceso.giraOra()).esito, 'ok');
    b = await apriBrowser(path.join(cartella, 'profilo-browser'));
    await passi({ b, acceso, dati: apriDati(config.cartellaDati), config });
  } finally {
    // prima si chiude il browser e si spegne il pannello, e solo dopo la cartella temporanea si può togliere
    await b?.chiudi();
    await acceso.ferma();
  }
});

test('nel browser vero, con i dati veri: il benvenuto collega Slack, calendario e GitHub (finti), legge e dice cosa ha capito', { skip: !BROWSER && 'serve JARVIS_SBK_BROWSER con il percorso di Chrome o Edge', timeout: 180000 }, async (t) => {
  const cartella = cartellaTemporanea(t);
  const config = normalizzaConfig({
    modo: 'vero',
    pannello: { porta: 0 },
    cartellaDati: path.join(cartella, 'dati'),
    giro: { minuti: 5, minutiPrimaRiunione: 30, giorniSilenzio: 7 },
    sbk: { tipo: 'nessuno' },
    taskManager: { tipo: 'nessuno' },
    fonti: { minuti: 15, orario: { giorni: [1, 2, 3, 4, 5, 6, 7], dalle: '00:00', alle: '23:59' }, github: { attivo: false } },
    protetti: { cartelle: [], porte: [] },
  }, cartella);
  const dati = apriDati(config.cartellaDati);
  // Slack, calendario, GitHub e Sentry finti: il server li chiama al posto di quelli veri, e nessuna richiesta esce
  // dal computer
  const server = await avviaServer({ config, dati, sbk: null, giro: null, info: () => ({}), collegamento: { dirette: serviziFinti().prove } });
  let b = null;
  try {
    b = await apriBrowser(path.join(cartella, 'profilo-browser'));
    await passiVeri({ b, indirizzo: server.indirizzo, cartellaDati: config.cartellaDati });
  } finally {
    await b?.chiudi();
    await server.chiudi();
  }
});

async function passiVeri({ b, indirizzo, cartellaDati }) {
  const testo = (selettore) => b.valuta(`${b.q(selettore)}?.innerText ?? ''`);
  const avanti = () => b.clic('[data-azione="benvenuto-avanti"]');
  const passo = (p) => b.aspetta(`Boolean(${b.q(`[data-k="passo-${p}"]`)})`, `il passo «${p}»`);

  await b.vai(`${indirizzo}/#oggi`);
  await passo('ciao');
  await avanti();
  // il cervello è il primo passo, poi «Configurati da solo» («Più tardi»: qui non si cerca niente)
  await passo('cervello');
  await avanti();
  await passo('configura');
  assert.match(await testo('.benvenuto'), /Vuoi che mi configuri da solo\?[\s\S]*Sì, fallo/);
  await avanti();
  await passo('nome');
  await b.scrivi('#benv-assistente', 'Orsa');
  await avanti();
  await passo('persona');
  await b.scrivi('#benv-persona', 'Anna Verdi');
  await avanti();
  await passo('colori');
  await avanti();
  await passo('icona');
  await avanti();
  await b.aspetta(`Boolean(${b.q('.benvenuto-striscia')})`, 'il passo della home');
  await b.clic('[data-azione="home-proposta"]');
  await b.aspetta(`document.querySelectorAll('#contenuto .home .riquadro').length === 4`, 'la proposta di quattro riquadri');
  await avanti();

  // come rispondere alle persone: una casella; quello che scrivo si salva con «Avanti»
  await passo('scrivo');
  assert.match(await testo('.benvenuto'), /Come vuoi che scriva per te\?[\s\S]*Puoi saltare e farlo dopo da «Come scrivo»/);
  await b.scrivi('#benv-scrivo-generali', 'Do del tu ai colleghi. Corto, tre righe.');
  await b.foto('v0-scrivo');
  await avanti();

  // le fonti: perché, e una alla volta
  await passo('fonti');
  assert.equal(JSON.parse(fs.readFileSync(path.join(cartellaDati, 'stile.json'), 'utf8')).generali, 'Do del tu ai colleghi. Corto, tre righe.', '«Avanti» ha salvato le regole');
  assert.match(await testo('.benvenuto'), /Adesso fammi conoscere il tuo lavoro\.[\s\S]*Solo in lettura/);
  await b.foto('v1-fonti');
  await avanti();
  await passo('slack');
  assert.match(await testo('.benvenuto'), /Colleghiamo Slack[\s\S]*Copia le impostazioni dell'app/);
  // a casella vuota «Prova il collegamento» è spento: si accende scrivendo, e si rispegne svuotando
  const spento = (id) => b.valuta(`${b.q(`[data-azione="diretta-prova"][data-id="${id}"]`)}.disabled`);
  assert.equal(await spento('slack'), true);
  await b.scrivi('#benv-slack-token', 'x');
  assert.equal(await spento('slack'), false);
  await b.valuta(`(() => { const c = ${b.q('#benv-slack-token')}; c.value = ''; c.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  assert.equal(await spento('slack'), true);
  // un codice sbagliato: Slack dice di no, niente si collega e la casella segreta si svuota
  await b.scrivi('#benv-slack-token', 'xoxp-sbagliato-1111111111-2222');
  await b.clic('[data-azione="diretta-prova"][data-id="slack"]');
  await b.aspetta(`Boolean(${b.q('.benvenuto [data-k="errore"]')})`, 'Slack dice che il codice non va');
  assert.equal(await b.valuta(`${b.q('#benv-slack-token')}.value`), '');
  await b.foto('v2-slack-sbagliato');
  await b.scrivi('#benv-slack-token', TOKEN);
  await b.clic('[data-azione="diretta-prova"][data-id="slack"]');
  await b.aspetta(`/Collegata: anna su Studio Esempio/.test(${b.q('.benvenuto')}.innerText)`, 'Slack collegato');
  await b.aspetta(`/letta/.test(${b.q('.benvenuto [data-k="conti"]')}?.innerText ?? '')`, 'la prima lettura di Slack finita');
  assert.ok(!(await b.valuta('document.documentElement.outerHTML')).includes(TOKEN), 'il codice non resta nella pagina');
  await b.foto('v3-slack-collegato');
  await avanti();
  await passo('posta');
  assert.match(await testo('.benvenuto'), /Avanti senza collegarla/);
  await avanti();
  await passo('calendario');
  await b.scrivi('#benv-calendario-indirizzo', INDIRIZZO);
  await b.clic('[data-azione="diretta-prova"][data-id="calendario"]');
  await b.aspetta(`/Collegata: Lavoro/.test(${b.q('.benvenuto')}.innerText)`, 'il calendario collegato');
  await b.aspetta(`/letta/.test(${b.q('.benvenuto [data-k="conti"]')}?.innerText ?? '')`, 'la prima lettura del calendario finita');
  await avanti();

  // gli strumenti di lavoro: facoltativi, ognuno in una piega. GitHub: il token, la prova, la prima lettura
  await passo('altro');
  assert.match(await testo('.benvenuto'), /Vuoi collegare anche altro\?[\s\S]*GitHub: da collegare[\s\S]*Avanti senza collegare altro/);
  await b.clic('[data-k="strumento-github"] summary');
  assert.equal(await spento('github'), true);
  await b.scrivi('#benv-github-token', GH);
  assert.equal(await spento('github'), false);
  await b.clic('[data-azione="diretta-prova"][data-id="github"]');
  await b.aspetta(`/Collegata: octo-anna/.test(${b.q('.benvenuto [data-diretta="github"]')}?.innerText ?? '')`, 'GitHub collegato');
  await b.aspetta(`/1 PR aperta/.test(${b.q('.benvenuto [data-diretta="github"] [data-k="conti"]')}?.innerText ?? '')`, 'la prima lettura di GitHub finita');
  const html = await b.valuta('document.documentElement.outerHTML');
  assert.ok(!html.includes(GH) && !html.includes(SEGRETO), 'né il token né il testo della PR nella pagina');
  await b.foto('v4-altro-github');
  await avanti();

  // cosa ho capito: le persone con cui lavoro (io no) e di cosa mi occupo, provvisorio
  await passo('capito');
  await b.aspetta(`/Giulia Conti/.test(${b.q('.benvenuto')}.innerText)`, 'cosa ho capito');
  const capito = await testo('.benvenuto');
  assert.match(capito, /Ecco cosa ho capito di te, per ora\.[\s\S]*Giulia Conti[\s\S]*Marco Ferri[\s\S]*#progetto-alfa[\s\S]*provvisorio/i);
  assert.doesNotMatch(capito, /Anna Verdi/, 'io non sono fra le persone con cui lavoro');
  await b.foto('v5-capito');
  await avanti();
  await passo('fine');
  await b.clic('[data-azione="benvenuto-fine"]');
  await b.aspetta(`!${b.q('.benvenuto')}`, 'il benvenuto si chiude');

  // in Oggi la riunione letta dal calendario; senza cervello nessuno promette il brief
  await b.aspetta(`/Revisione progetto alfa/.test(${b.q('#contenuto')}.innerText)`, 'la riunione del calendario in Oggi');
  assert.doesNotMatch(await testo('#contenuto'), /preparando il brief|il brief arriva/);
  await b.foto('v6-oggi');
  // GitHub collegato: le sue PR arrivano nel dettaglio «Le tue PR»
  await b.vai(`${indirizzo}/#dettaglio/pr`);
  await b.aspetta(`/Nuova pagina dei prezzi/.test(${b.q('#contenuto')}.innerText)`, 'la PR di GitHub in «Le tue PR»');
  // la pagina Collega: Slack, calendario e GitHub collegati; la posta e gli altri strumenti da collegare
  await b.clic('#barra a[href="#collega"]');
  await b.aspetta(`location.hash === '#collega' && Boolean(${b.q('#contenuto .sez-strumenti')})`, 'la pagina Collega');
  assert.match(await testo('#contenuto'), /Slack\s+collegata[\s\S]*Posta\s+da collegare[\s\S]*Calendario\s+collegata/i);
  assert.match(await testo('#contenuto [data-diretta="github"]'), /Collegata: octo-anna[\s\S]*1 PR aperta[\s\S]*Rileggi adesso[\s\S]*Scollega/);
  assert.equal(await b.valuta(`document.querySelectorAll('#contenuto .sez-strumenti article.diretta').length`), 5);
  for (const id of ['clarity', 'sentry', 'posthog', 'cloudwatch']) assert.equal(await spento(id), true, `${id}: a caselle vuote la prova è spenta`);
  // le caselle della posta sono alte una riga
  const alte = await b.valuta(`[...document.querySelectorAll('#contenuto .diretta-posta .casella')].map((c) => Math.round(c.getBoundingClientRect().height))`);
  assert.ok(alte.length === 4 && alte.every((h) => h >= 36 && h <= 48), JSON.stringify(alte));
  await b.foto('v7-collega');

  // «Come scrivo»: le regole scritte nel benvenuto ci sono; aggiungo una persona; accendo «Impara dal mio modo di
  // scrivere»; due proposte del cervello (scritte come le scrive `stile proponi`): una la correggo e la approvo,
  // l'altra la rifiuto. Il numero accanto alla voce della barra dice quante aspettano
  await b.clic('#barra a[href="#scrivo"]');
  await b.aspetta(`location.hash === '#scrivo' && Boolean(${b.q('#pagina-scrivo-generali')})`, 'la pagina Come scrivo');
  assert.equal(await b.valuta(`${b.q('#pagina-scrivo-generali')}.value`), 'Do del tu ai colleghi. Corto, tre righe.');
  assert.match(await testo('#contenuto .sez-scrivo-impara'), /Impara dal mio modo di scrivere\s*spento[\s\S]*testo dei soli messaggi che hai inviato tu[\s\S]*Non li salva da nessuna parte/);
  // la casella del nome è alta una riga
  const altezza = await b.valuta(`Math.round(${b.q('#pagina-scrivo-nuova-chi')}.getBoundingClientRect().height)`);
  assert.ok(altezza >= 36 && altezza <= 48, `la casella del nome è alta ${altezza} px`);
  await b.foto('v7b-scrivo');
  await b.scrivi('#pagina-scrivo-nuova-chi', 'Giulia Conti <giulia.conti@globex.example>');
  await b.scrivi('#pagina-scrivo-nuova-testo', 'Con lei del lei.');
  // l'interruttore cambia i dati e la pagina si ridisegna: quello che stavo scrivendo resta dov'è
  await b.clic('[data-azione="scrivo-impara"]');
  await b.aspetta(`${b.q('[data-azione="scrivo-impara"]')}.getAttribute('aria-checked') === 'true' && /Acceso dal/.test(${b.q('#contenuto .sez-scrivo-impara')}.innerText)`, 'l\'interruttore acceso');
  assert.equal(await b.valuta(`${b.q('#pagina-scrivo-nuova-chi')}.value`), 'Giulia Conti <giulia.conti@globex.example>', 'il testo non ancora salvato resta dopo il ridisegno');
  await b.clic('[data-azione="scrivo-persona-aggiungi"]');
  await b.aspetta(`Boolean(${b.q('#contenuto .scrivo-voci .scrivo-voce')}) && ${b.q('#pagina-scrivo-nuova-chi')}.value === ''`, 'la persona aggiunta, e la casella di nuovo vuota');
  proponiRegola(cartellaDati, { regola: 'Saluta con «ciao» e il nome.', da: '9 tuoi messaggi su Slack fra il 1/12 e il 2/12' });
  proponiRegola(cartellaDati, { regola: 'Chiude con «a presto».', da: '4 tue email fra il 28/11 e il 2/12' });
  await b.aspetta(`document.querySelectorAll('#contenuto .scrivo-proposta').length === 2`, 'le due proposte nella pagina');
  assert.match(await testo('#barra .voce-scrivo'), /Come scrivo\s*2/);
  assert.match(await testo('#contenuto .scrivo-proposta'), /Saluta con «ciao» e il nome\.\s*Per tutti · da dove viene: 9 tuoi messaggi su Slack fra il 1\/12 e il 2\/12/);
  await b.valuta(`${b.q('#scrivo-impara')}.scrollIntoView({ block: 'start' })`);
  await b.foto('v8-scrivo-proposte');
  const prima = (await b.valuta(`${b.q('#contenuto .scrivo-proposta')}.id`)).replace('scrivo-', '');
  await b.clic(`[data-azione="scrivo-correggi"][data-id="${prima}"]`);
  await b.aspetta(`document.activeElement?.id === 'pagina-scrivo-correggi-${prima}'`, 'la casella per correggere, con il fuoco');
  await b.scrivi(`#pagina-scrivo-correggi-${prima}`, 'Saluta con «ciao» e il nome, mai «Gentile».', { svuota: true });
  await b.clic(`[data-azione="scrivo-approva-corretta"][data-id="${prima}"]`);
  await b.aspetta(`document.querySelectorAll('#contenuto .scrivo-proposta').length === 1 && /mai «Gentile»/.test(${b.q('#contenuto .scrivo-imparate')}?.innerText ?? '')`, 'la proposta corretta diventa una regola');
  assert.match(await testo('#contenuto .scrivo-imparate'), /da dove viene: 9 tuoi messaggi su Slack fra il 1\/12 e il 2\/12 · approvata da te il .*, dopo averla corretta/);
  await b.clic('#contenuto .scrivo-proposta [data-azione="scrivo-rifiuta"]');
  await b.aspetta(`!${b.q('#contenuto .scrivo-proposta')} && !/\\d/.test(${b.q('#barra .voce-scrivo')}.innerText)`, 'la proposta rifiutata sparisce, e il numero nella barra');
  const stile = JSON.parse(fs.readFileSync(path.join(cartellaDati, 'stile.json'), 'utf8'));
  assert.deepEqual([stile.generali, stile.persone.map((p) => [p.chi, p.testo]), stile.imparate.map((r) => [r.testo, r.da, r.corretta]), stile.proposte, stile.impara.acceso, stile.rifiutate.length],
    ['Do del tu ai colleghi. Corto, tre righe.', [['Giulia Conti <giulia.conti@globex.example>', 'Con lei del lei.']],
      [['Saluta con «ciao» e il nome, mai «Gentile».', '9 tuoi messaggi su Slack fra il 1/12 e il 2/12', true]], [], true, 2]);
  // (due impronte: la rifiutata, e la proposta corretta com'era scritta prima)
  assert.equal(JSON.stringify(stile).includes('a presto'), false, 'della rifiutata non resta il testo');
  // «Cancella tutto» chiede prima; con «No» non cambia niente
  await b.clic('[data-azione="scrivo-cancella"]');
  await b.aspetta(`Boolean(${b.q('[data-azione="scrivo-cancella-si"]')})`, 'la domanda prima di cancellare');
  await b.foto('v9-scrivo-cancella');
  await b.clic('[data-azione="scrivo-cancella-no"]');
  await b.aspetta(`!${b.q('[data-azione="scrivo-cancella-si"]')}`, 'la domanda si chiude');
  assert.ok(fs.existsSync(path.join(cartellaDati, 'stile.json')));
  // nel registro del browser solo il no di Slack al codice sbagliato
  assert.deepEqual(b.problemi, ['network: Failed to load resource: the server responded with a status of 400 (Bad Request) (/api/diretta)']);
}

async function passi({ b, acceso, dati, config }) {
  const testo = (selettore) => b.valuta(`${b.q(selettore)}?.innerText ?? ''`);
  const aperto = (selettore) => b.valuta(`${b.q(selettore)}?.open === true`);
  const pausa = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  // 0. al primo avvio si apre il benvenuto, un passo per schermata, sopra la pagina (che intanto non si tocca)
  await b.vai(`${acceso.indirizzo}/#oggi`);
  await b.aspetta(`Boolean(${b.q('.benvenuto')})`, 'il benvenuto al primo avvio');
  assert.match(await testo('.benvenuto'), /Benvenuto, sono il tuo assistente AI/);
  assert.equal(await b.valuta(`${b.q('#guscio')}.inert`), true, 'sotto il benvenuto la pagina non si tocca');
  assert.equal(await b.valuta('document.title'), 'Assistente', 'prima della scelta, il nome neutro');
  await b.foto('0a-benvenuto');
  await b.clic('[data-azione="benvenuto-avanti"]');
  await b.aspetta(`document.activeElement?.id === 'benv-assistente'`, 'il passo del nome, con il fuoco nella casella');
  assert.equal(await b.valuta(`${b.q('#benv-assistente')}.value`), '', 'il nome non è già scritto: «Jarvis» è solo un esempio');
  await b.scrivi('#benv-assistente', 'Orsa');
  await b.invio();
  await b.aspetta(`Boolean(${b.q('#benv-persona')})`, 'con Invio, il passo del tuo nome');
  assert.equal(await b.valuta('document.title'), 'Orsa', 'il nome scelto arriva subito nel titolo');
  await b.scrivi('#benv-persona', 'Marta');
  await b.clic('[data-azione="benvenuto-avanti"]');
  await b.aspetta(`Boolean(${b.q('[data-azione="aspetto-tema"]')})`, 'il passo dei colori');
  await b.clic('[data-azione="benvenuto-avanti"]');
  await b.aspetta(`Boolean(${b.q('[data-azione="aspetto-forma"]')})`, 'il passo dell\'icona');
  await b.clic('[data-azione="aspetto-forma"][data-valore="rombo"]');
  await b.aspetta(`Boolean(${b.q('[data-azione="aspetto-forma"][data-valore="rombo"][aria-pressed="true"]')})`, 'il rombo scelto');
  await b.clic('[data-azione="benvenuto-avanti"]');
  // la home si compone sulla pagina vera, partendo dal vuoto: la domanda e le zone con il «+»
  await b.aspetta(`Boolean(${b.q('.benvenuto-striscia')}) && Boolean(${b.q('.home-vuota .zona')})`, 'il passo della home: la griglia vuota con i «+»');
  assert.match(await testo('#contenuto'), /Cosa vuoi avere sotto controllo nella home\?/);
  await b.foto('0b-home-vuota');
  await b.clic('.zona');
  await b.aspetta(`Boolean(${b.q('.catalogo')})`, 'il catalogo dei riquadri');
  await b.clic('[data-azione="home-scegli"][data-id="frase"]');
  await b.aspetta(`Boolean(${b.q('.home [data-k="q-frase"]')}) && !${b.q('.catalogo')}`, 'la frase nella home');
  await b.clic('[data-azione="benvenuto-avanti"]');
  // come rispondere alle persone: c'è anche con i dati di esempio, e si salta (niente si salva)
  await b.aspetta(`Boolean(${b.q('[data-k="passo-scrivo"]')}) && Boolean(${b.q('#benv-scrivo-generali')})`, 'il passo «Come scrivo»');
  await b.scrivi('#benv-scrivo-generali', 'Una cosa che poi salto');
  await b.clic('[data-azione="benvenuto-salta"]');
  // le fonti: con i dati di esempio si legge a cosa servono e dove si collegano, poi si va alla fine
  await b.aspetta(`Boolean(${b.q('[data-k="passo-fonti"]')})`, 'il passo delle fonti');
  assert.match(await testo('.benvenuto'), /Qui i dati sono di esempio: le tue fonti si collegano nell'assistente con i tuoi dati/);
  assert.equal(await b.valuta(`document.querySelectorAll('.benvenuto [data-diretta-campo]').length`), 0);
  assert.equal(fs.existsSync(path.join(config.cartellaDati, 'stile.json')), false, '«Salta» non salva');
  await b.clic('[data-azione="benvenuto-avanti"]');
  // il cervello: cosa aggiunge Claude Code, e se c'è su questo computer
  await b.aspetta(`Boolean(${b.q('[data-k="passo-cervello"]')})`, 'il passo del cervello');
  assert.match(await testo('.benvenuto'), /Un'ultima cosa: il cervello\.[\s\S]*Claude Code (c'è|non c'è) su questo computer/);
  await b.clic('[data-azione="benvenuto-avanti"]');
  await b.aspetta(`/Orsa/.test(${b.q('#benvenuto-titolo')}?.innerText ?? '')`, 'l\'ultimo passo');
  await b.clic('[data-azione="benvenuto-fine"]');
  await b.aspetta(`!${b.q('.benvenuto')} && !${b.q('.benvenuto-striscia')} && !${b.q('#guscio')}.inert`, 'il benvenuto si chiude');
  // le scelte stanno nella cartella dati; il nome è dappertutto al posto di quello di base
  const scelte = JSON.parse(fs.readFileSync(path.join(config.cartellaDati, 'aspetto.json'), 'utf8'));
  assert.deepEqual([scelte.assistente, scelte.persona, scelte.icona.forma, scelte.benvenuto.fatto, scelte.home.riquadri.map((x) => x.tipo)],
    ['Orsa', 'Marta', 'rombo', true, ['frase']]);
  assert.match(await testo('#barra'), /^Orsa/);

  // 1. «Modifica la home»: aggiungo dal catalogo, cambio una misura con il mouse e ne sposto uno con la tastiera
  await b.clic('[data-azione="home-modifica"]');
  await b.aspetta(`Boolean(${b.q('.home-modifica')})`, 'la home in modifica');
  for (const tipo of ['riunioni', 'decidere', 'urgenze', 'avvisi', 'giorno', 'raffreddano', 'risposte', 'task', 'chat']) {
    await b.clic('.zona');
    await b.aspetta(`Boolean(${b.q('.catalogo')})`, 'il catalogo');
    await b.clic(`[data-azione="home-scegli"][data-id="${tipo}"]`);
    await b.aspetta(`Boolean(${b.q(`.home [data-k="q-${tipo}"]`)}) && !${b.q('.catalogo')}`, `«${tipo}» nella home`);
    // la pagina porta il fuoco (e la vista) sul riquadro nuovo: il prossimo «+» si cerca dopo, quando è fermo
    await b.aspetta(`document.activeElement?.closest('[data-k="q-${tipo}"]') !== null`, `il fuoco su «${tipo}»`);
  }
  await spostaERidimensiona(b, config, acceso.indirizzo);
  await b.clic('[data-azione="home-fatto"]');
  await b.aspetta(`!${b.q('.home-modifica')} && ${b.q('#contenuto')}?.innerText.includes('Globex call')`, 'la home composta, con la riunione');

  const oggi = await testo('#contenuto');
  // nel primo riquadro la frase di quello che tocca a te; poi i riquadri, nell'ordine scelto
  assert.match(oggi, /^Oggi\s[\s\S]*?Tra \d+ minuti c'è «Globex call»: il brief è pronto\.\s+Prima rispondi a una domanda\. Poi 1 urgenza, 1 avviso di SBK, 3 risposte da dare e \d+ task che aspetta(no)? te\. Più tardi un'altra riunione, (alle \d\d:\d\d|tra \d+ minuti)\./);
  assert.match(oggi, /DA DECIDERE/i);
  assert.match(oggi, /Chiara Fontana si sta raffreddando/);
  assert.match(oggi, /TRA POCO/i);
  // chi c'è nella riunione, con quello che ne sa SBK (al posto della riga «Con …»)
  assert.match(oggi, /CHI C'È, SECONDO SBK\s+GC\s+Giulia Conti\s+la conosci\s+cerchia [^\n]+ · Globex\s+MF\s+Marco Ferri\s+la conosci\s+cerchia [^\n]+\s+Fra loro: Giulia Conti e Marco Ferri si sono visti \d+ volte/i);
  assert.doesNotMatch(oggi, /Con Giulia Conti, Marco Ferri/, 'la riga «Con …» lascia il posto al blocco di SBK');
  assert.match(oggi, /Globex terms/);
  // gli avvisi di SBK: qui gli impegni del sostituto che scadono oggi o domani
  // (il riquadro è entrato in una casella sola, quella del «+» premuto: a quella misura dice quanti sono)
  assert.match(await testo('#oggi-avvisi'), /\d+ impegn[oi] entro domani/i);
  // del brief si vede la riga che dice cosa c'è dentro («punti aperti», in minuscolo); il titolo «Punti aperti» sta dentro.
  // La riunione più tardi, nel riquadro grande, si vede subito.
  assert.match(oggi, /Brief\s+2 persone · \d promess[ae] apert[ae] · punti aperti/);
  assert.doesNotMatch(oggi, /Punti aperti/);
  assert.match(await testo('#contenuto [data-k="q-riunioni"]'), /Più tardi[\s\S]*Acme pilot review/i);
  assert.equal(await b.valuta(`document.querySelectorAll('#contenuto details[open]').length`), 0, 'in Oggi niente nasce aperto');
  assert.match(await testo('#barra'), /dati di esempio/i);
  // la chat è un riquadro della home
  assert.equal(await b.valuta(`${b.q('#chat')}.closest('[data-k="q-chat"]') !== null`), true, 'la chat sta nel suo riquadro');
  assert.match(await testo('#chat-messaggi'), /Il brief di oggi è pronto/);
  assert.match(await testo('#chat-aiuto'), /chi è Mario Rossi/, 'con i dati di esempio la riga d\'aiuto fa i suoi esempi');
  // il colore d'accento arriva dalla configurazione senza stili in linea nell'HTML
  assert.equal(await b.valuta("getComputedStyle(document.documentElement).getPropertyValue('--accento').trim()"), '#22c55e');
  await b.foto('1-oggi');

  // 1b. i blocchi chiusi si aprono con un clic e restano aperti quando la pagina si ridisegna
  await b.clic('#contenuto .piega-brief > summary');
  await b.aspetta(`${b.q('#contenuto .piega-brief')}.open && /Punti aperti/.test(${b.q('#contenuto')}.innerText)`, 'il brief si apre');
  assert.match(await testo('#contenuto .piega-brief'), /Giulia Conti[\s\S]*Punti aperti/);
  await pausa(3500); // un giro della pagina (3 secondi)
  assert.equal(await aperto('#contenuto .piega-brief'), true, 'il brief resta aperto dopo un ridisegno');
  await b.foto('1b-oggi-aperto');
  // un pezzo della frase in cima porta alla sua ancora
  await b.clic('#contenuto a.adesso-link[href="#oggi/urgenze"]');
  await b.aspetta(`${b.q('#oggi-urgenze')}.classList.contains('evidenza')`, 'l\'urgenza viene messa in evidenza');
  await b.clic('#contenuto a.adesso-link[href="#oggi/decidere"]');
  await b.aspetta(`${b.q('#oggi-decidere')}.classList.contains('evidenza')`, 'la domanda viene messa in evidenza');

  // 1c. il riquadro «Fonti»: in fondo alla barra, a sinistra, con tutte le fonti e il loro stato
  const fonti = await testo('#barra .fonti-riquadro');
  assert.match(fonti, /^Fonti\s+2 su 5 collegate/);
  assert.match(fonti, /Codice\s+errore\s+Rifai l'accesso dal terminale\.\s+Posta\s+da collegare\s+Collega la posta dalle impostazioni\.\s+Appunti\s+da collegare · La cartella non c'è su questo computer\.\s+SBK\s/);
  assert.match(fonti, /Task manager\s+collegata/);
  assert.doesNotMatch(fonti, /Parte da solo insieme al pannello/, 'di una fonte collegata non si dice come collegarsi');
  const posto = await b.valuta(`(() => { const f = ${b.q('#barra .fonti-riquadro')}.getBoundingClientRect(); const a = ${b.q('#barra')}.getBoundingClientRect();
    const g = ${b.q('#barra [data-azione="giro"]')}.getBoundingClientRect(); const v = ${b.q('#barra .fonti-voci')};
    return { sinistra: f.left, sottoIlGiro: f.top >= g.bottom, daFondo: a.bottom - f.bottom, finestra: innerHeight - a.bottom, scorre: v.scrollHeight > v.clientHeight + 1 }; })()`);
  assert.ok(posto.sinistra < 24 && posto.sottoIlGiro && posto.daFondo >= 0 && posto.daFondo < 24 && Math.abs(posto.finestra) < 2, JSON.stringify(posto));
  assert.equal(posto.scorre, false, 'con la finestra alta le fonti ci stanno tutte');
  // con la finestra bassa il riquadro si stringe e scorre da solo: il resto della barra non esce dalla finestra.
  // (lo spazio libero della barra è il margine sopra lo stato del giro: tolgo quello e altri 50 px)
  const libero = await b.valuta(`parseFloat(getComputedStyle(${b.q('#barra .giro')}).marginTop)`);
  assert.ok(libero > 100, `spazio libero nella barra: ${libero}`);
  await b.misura(1500, Math.round(1100 - libero - 50));
  await pausa(300);
  const basso = await b.valuta(`(() => { const f = ${b.q('#barra .fonti-riquadro')}.getBoundingClientRect(); const g = ${b.q('#barra [data-azione="giro"]')}.getBoundingClientRect();
    const n = ${b.q('#barra .voci')}.getBoundingClientRect(); const v = ${b.q('#barra .fonti-voci')}; const a = ${b.q('#barra')};
    return { scorre: v.scrollHeight > v.clientHeight + 1, fondo: f.bottom, giro: g.bottom, viste: n.top, alta: innerHeight, barraScorre: a.scrollHeight > a.clientHeight + 1, alto: f.height }; })()`);
  assert.ok(basso.scorre, `con la finestra bassa l'elenco delle fonti scorre: ${JSON.stringify(basso)}`);
  assert.ok(basso.fondo <= basso.alta + 1 && basso.giro < basso.fondo && basso.viste > 0 && !basso.barraScorre && basso.alto >= 100, JSON.stringify(basso));
  await b.foto('1c-finestra-bassa');
  // tornata alta la finestra, l'elenco torna a starci tutto, senza barra di scorrimento
  await b.misura(1500, 1100);
  await pausa(300);
  assert.equal(await b.valuta(`(() => { const v = ${b.q('#barra .fonti-voci')}; return v.scrollHeight > v.clientHeight + 1; })()`), false,
    'tornata alta la finestra, le fonti ci stanno di nuovo tutte');

  // 1d. il clic su una fonte apre la sua scheda guidata; «Verifica adesso» rifà il controllo e il riquadro cambia
  await b.clic('#barra a.fonte-link[href="#fonti/appunti"]');
  await b.aspetta(`location.hash === '#fonti/appunti' && Boolean(${b.q('#contenuto #fonte-appunti.fonte-aperta')})`, 'si apre la scheda guidata della fonte');
  assert.equal(await b.valuta(`${b.q('#barra a.fonte-link[href="#fonti/appunti"]')}.getAttribute('aria-current')`), 'true');
  assert.equal(await b.valuta(`document.querySelectorAll('#barra .voce[aria-current]').length`), 0, 'sulla pagina Fonti nessuna vista della barra è segnata');
  const guida = await testo('#contenuto #fonte-appunti');
  assert.match(guida, /^Appunti\s+da collegare/);
  assert.match(guida, /Gli appunti delle riunioni\.[\s\S]*Controlla che su questo computer ci sia la cartella [\s\S]*Torna qui e premi «Verifica adesso»\./);
  assert.match(guida, /Si guarda solo se la cartella c'è: quello che contiene non si legge\./);
  assert.equal(await b.valuta(`Boolean(${b.q('#fonte-appunti [data-azione="fonte-avvia"]')})`), false, 'senza comando di login non c\'è «Avvia il collegamento»');
  assert.equal(await b.valuta(`Boolean(${b.q('#fonte-codice [data-azione="fonte-verifica"]')})`), false, 'una fonte d\'esempio non si verifica');
  await b.foto('1d-fonte-da-collegare');
  // la persona fa il suo passo (qui: la cartella adesso c'è), poi preme «Verifica adesso»
  fs.mkdirSync(config.fonti.elenco.find((f) => f.id === 'appunti').cartella);
  await b.clic('#fonte-appunti [data-azione="fonte-verifica"]');
  await b.aspetta(`/Appunti: collegata\\./.test(${b.q('#fonte-appunti .fonte-esito')}?.innerText ?? '')`, 'la verifica dice che adesso è collegata');
  await b.aspetta(`Boolean(${b.q('#barra li.fonte-collegata[data-k="appunti"]')})`, 'nel riquadro diventa collegata');
  assert.match(await testo('#barra .fonti-riquadro'), /^Fonti\s+3 su 5 collegate/);
  assert.match(await testo('#contenuto #fonte-appunti'), /^Appunti\s+collegata · letta/);
  await b.foto('1d-fonte-collegata');
  // il titolo del riquadro porta alla pagina con tutte le fonti; poi si torna a Oggi
  await b.clic('#barra a.fonti-titolo-link');
  await b.aspetta(`location.hash === '#fonti' && document.querySelectorAll('#contenuto .fonte-scheda').length === 5 && !${b.q('#contenuto .fonte-aperta')}`, 'la pagina con tutte le fonti');
  await b.valuta("location.hash = '#oggi'");
  await b.aspetta(`${b.q('#contenuto')}?.innerText.includes('Globex call')`, 'si torna a Oggi');

  // 2. la chat: scrivo, Invio manda, la risposta di Jarvis arriva da sola
  await b.scrivi('#chat-testo', 'chi è Mario Rossi?');
  await b.invio();
  await b.aspetta(`${b.q('#chat-messaggi')}.innerText.includes('Mario Rossi, Acme. Punteggio 72,4')`, 'arriva la scheda in chat');
  assert.equal(await b.valuta(`${b.q('#chat-testo')}.value`), '', 'la casella si svuota dopo l\'invio');
  await b.scrivi('#chat-testo', 'What did we agree with Acme on the pilot?');
  await b.clic('#chat-invia');
  await b.aspetta(`${b.q('#chat-messaggi')}.innerText.includes('six-week pilot')`, 'arriva la risposta dalla memoria');
  assert.match(await testo('#chat-messaggi'), /Re: pilot scope/);
  // chi sa cosa: risponde Jarvis da solo, dalle riunioni che ha visto (titoli e partecipanti)
  await b.scrivi('#chat-testo', 'chi sa cosa su Globex?');
  await b.invio();
  await b.aspetta(`${b.q('#chat-messaggi')}.innerText.includes('Su «Globex», da ')`, 'arriva chi sa cosa');
  assert.match(await testo('#chat-messaggi'), /Su «Globex», da [^\n]*Giulia Conti, \d+ volt[ae], [^\n]*Sono titoli e partecipanti, non i testi\./);
  // anche con la chat in fondo alla home la pagina intera resta ferma: scorre solo il contenuto, la barra resta in vista
  assert.deepEqual(await b.valuta(`(() => { const d = document.scrollingElement; return [d.scrollTop, d.scrollHeight - d.clientHeight, Math.round(${b.q('#barra')}.getBoundingClientRect().top)]; })()`), [0, 0, 0]);
  await b.foto('2-chat');

  // 3. Da decidere: il Sì chiude la domanda e fa arrivare la bozza per riallacciare
  // e la frase in cima cambia: la domanda non c'è più, e il cambio si vede (il testo nuovo entra con un movimento)
  await b.valuta(`(() => { window.mossaFrase = 0; const anima = Element.prototype.animate;
    Element.prototype.animate = function (...a) { if (this.classList.contains('adesso-testo')) window.mossaFrase += 1; return anima.apply(this, a); }; })()`);
  const decisione = dati.leggiDecisioni()[0];
  await b.clic(`[data-azione="decisione-si"][data-id="${decisione.id}"]`);
  // (nel riquadro «Da decidere»: la chat, che sta anche lei nella home, scrive a cosa hai risposto)
  await b.aspetta(`!${b.q('#oggi-decidere')}.innerText.includes('Chiara Fontana si sta raffreddando. Preparo')`, 'la domanda sparisce');
  await b.aspetta(`${b.q('#chat-messaggi')}.innerText.includes('Bozza per riallacciare con Chiara Fontana pronta')`, 'Jarvis dice che la bozza è pronta');
  assert.equal(dati.leggiDecisioni()[0].stato, 'si');
  assert.ok(dati.leggiBozze().some((x) => x.motivo === 'riallaccio' && x.persona.nome === 'Chiara Fontana'));
  await b.aspetta(`!${b.q('#contenuto .adesso')}.innerText.includes('Prima rispondi') && window.mossaFrase > 0`, 'la frase cambia e si vede');

  // 4. Da rispondere: la prima bozza è aperta, le altre chiuse; ritocco una bozza, salvo, e dico che l'ho inviata
  await b.clic('#barra a[href="#rispondere"]');
  await b.aspetta(`${b.q('#contenuto')}.innerText.includes('Orsa non invia mai niente')`, 'compare Da rispondere, con il nome scelto');
  const [giulia, mario] = dati.leggiBozze();
  const scheda = (id) => `article.bozza[data-k="${id}"]`;
  assert.equal(await aperto(`${scheda(giulia.id)} > details`), true, 'la prima bozza nasce aperta');
  assert.equal(await aperto(`${scheda(mario.id)} > details`), false, 'le altre nascono chiuse');
  assert.match(await testo(`${scheda(mario.id)} summary`), /Mario Rossi[\s\S]*Bozza: Hi Mario/, 'chiusa, mostra chi è e una riga della bozza');
  assert.match(await b.valuta(`${b.q(`textarea[data-bozza="${giulia.id}"]`)}.value`), /^Hi Giulia, thanks for the markup/);
  assert.equal(await b.valuta(`Boolean(${b.q(`[data-azione="bozza-salva"][data-id="${giulia.id}"]`)})`), false, '«Salva» non c\'è finché non cambio il testo');
  await b.scrivi(`textarea[data-bozza="${giulia.id}"]`, 'Hi Giulia, my own words.', { svuota: true });
  await b.foto('3-bozza-ritoccata');
  await b.clic(`[data-azione="bozza-salva"][data-id="${giulia.id}"]`);
  await b.aspetta(`${b.q(`[data-azione="bozza-ripristina"][data-id="${giulia.id}"]`)}`, 'compare «Torna alla bozza di SBK»');
  assert.equal(dati.leggiBozze()[0].testo, 'Hi Giulia, my own words.');
  assert.equal(dati.leggiBozze()[0].modificata, true);
  // un giro del pannello (3 secondi) non deve cancellare quello che è scritto nella casella
  await pausa(3500);
  assert.equal(await b.valuta(`${b.q(`textarea[data-bozza="${giulia.id}"]`)}.value`), 'Hi Giulia, my own words.');
  const mailto = await b.valuta(`document.querySelector('a[href^="mailto:"]').getAttribute('href')`);
  assert.match(mailto, /^mailto:giulia\.conti@globex\.example\?subject=Re%3A%20Term%20sheet%20markup&body=Hi%20Giulia/);

  // la bozza di Mario è chiusa: la apro con un clic sulla sua riga, poi dico che l'ho inviata
  await b.clic(`${scheda(mario.id)} summary .bozza-anteprima`);
  await b.aspetta(`${b.q(`${scheda(mario.id)} > details`)}.open`, 'la bozza di Mario si apre');
  await b.clic(`[data-azione="bozza-inviata"][data-id="${mario.id}"]`);
  await b.aspetta(`!${b.q(`textarea[data-bozza="${mario.id}"]`)}`, 'la bozza inviata esce da quelle pronte');
  assert.equal(dati.leggiBozze()[1].stato, 'inviata');
  assert.equal(dati.leggiTask().find((x) => x.collegato?.id === mario.id).stato, 'fatto');
  await b.foto('4-rispondere');

  // 5. Task: i gruppi, il filtro per fonte, apro una riga, segno fatto
  await b.clic('#barra a[href="#task"]');
  await b.aspetta(`${b.q('#contenuto .gruppi')}`, 'compare la vista Task');
  const gruppi = await b.valuta(`[...document.querySelectorAll('#contenuto .gruppo')].map((g) => [g.querySelector('.gruppo-nome').textContent, g.open, g.querySelectorAll('.task').length === Number(g.querySelector('.conta').textContent)])`);
  const ordine = ['Aspettano te', 'In corso', 'In attesa di altri', 'Da fare', 'Fatti'];
  assert.deepEqual(gruppi.map((g) => g[0]), ordine.filter((n) => gruppi.some((g) => g[0] === n)), 'i gruppi sono nell\'ordine giusto');
  assert.ok(gruppi.length >= 3 && gruppi.every((g) => g[2]), 'ogni gruppo dice quanti task ha');
  assert.deepEqual(gruppi.filter((g) => !g[1]).map((g) => g[0]), ['Fatti'], 'solo «Fatti» nasce chiuso');
  await b.foto('5a-task');
  // un gruppo chiuso a mano resta chiuso quando la pagina si ridisegna
  await b.clic('#contenuto .gruppo-dafare > summary');
  await b.aspetta(`!${b.q('#contenuto .gruppo-dafare')}.open`, 'il gruppo «Da fare» si chiude');
  await b.clic('[data-azione="task-filtro"][data-filtro="manager"]');
  await b.aspetta(`document.querySelectorAll('[data-azione="task-apri"]').length === 2`, 'restano i due task del task manager');
  assert.equal(await aperto('#contenuto .gruppo-dafare'), false, 'dopo il ridisegno il gruppo è ancora chiuso');
  assert.equal(await b.valuta(`document.querySelectorAll('#contenuto .etichetta-fonte').length`), 0, 'con una fonte sola la fonte non si ripete sulle righe');
  await b.clic('#contenuto .gruppo-dafare > summary');
  await b.clic('[data-azione="task-apri"][data-id="man_ES-18"]');
  await b.aspetta(`${b.q('#contenuto')}.innerText.includes('Far partire Initech da sola')`, 'si vedono scopo e metodo');
  const riga = await testo('#contenuto');
  assert.match(riga, /SCOPO/i);
  assert.match(riga, /METODO/i);
  assert.match(riga, /A CHE PUNTO/i);
  assert.match(riga, /Non ancora iniziato/i);
  await b.foto('5-task-aperto');
  await b.clic('[data-azione="task-fatto"][data-id="man_ES-18"]');
  await b.aspetta(`${b.q('[data-azione="task-riapri"][data-id="man_ES-18"]')}`, 'il task diventa fatto');
  assert.equal(dati.leggiTask().find((x) => x.id === 'man_ES-18').stato, 'fatto');
  // è finito nel gruppo «Fatti», che per lui è aperto
  assert.equal(await b.valuta(`${b.q('#task-man_ES-18')}.closest('.gruppo').querySelector('.gruppo-nome').textContent`), 'Fatti');
  assert.equal(await aperto('#contenuto .gruppo-fatto'), true);
  // i pulsanti hanno i loro colori (nessuno resta con quello predefinito del browser) e il fuoco da tastiera si vede
  const colori = await b.valuta(`(() => { const s = (e) => getComputedStyle(e); const r = ${b.q('#contenuto .task-riga')}; r.focus();
    return { riga: s(r).backgroundColor, contorno: s(r).outlineStyle + ' ' + s(r).outlineWidth, pieno: s(${b.q('#barra [data-azione="giro"]')}).borderTopWidth }; })()`);
  assert.equal(colori.pieno, '0px');
  assert.match(colori.riga, /^rgba\(255, 255, 255, 0\.0\d+\)$|^rgba\(0, 0, 0, 0\)$/, `fondo della riga: ${colori.riga}`);
  // un indirizzo che porta a un task dentro un gruppo chiuso lo apre e lo mostra
  await b.clic('#contenuto .gruppo-fatto > summary');
  await b.aspetta(`!${b.q('#contenuto .gruppo-fatto')}.open`, 'chiudo «Fatti»');
  await b.valuta(`(location.hash = '#task/man_ES-18', true)`);
  await b.aspetta(`${b.q('#contenuto .gruppo-fatto')}?.open === true && Boolean(${b.q('[data-azione="task-riapri"][data-id="man_ES-18"]')})`, 'l\'indirizzo del task apre il gruppo «Fatti»');
  // lo stesso per una riunione più tardi, in Oggi: il suo indirizzo la porta in vista, nel suo riquadro
  await b.valuta(`(location.hash = '#oggi', true)`);
  await b.aspetta(`Boolean(${b.q('#contenuto [data-k="q-riunioni"] .tardi')})`, 'torno a Oggi, con la riunione più tardi nel suo riquadro');
  const tardi = await b.valuta(`${b.q('#contenuto [data-k="q-riunioni"] .tardi')}.id.replace(/^riunione-/, '')`);
  assert.match(tardi, /^[A-Za-z0-9_-]+$/);
  await b.valuta(`(location.hash = ${JSON.stringify('#oggi/' + tardi)}, true)`);
  await b.aspetta(`${b.q('#riunione-' + tardi)}?.classList.contains('evidenza') === true`, 'l\'indirizzo della riunione la mette in evidenza');

  // 5b. Personalizza: sempre raggiungibile dalla barra, con le scelte del benvenuto; un colore cambia subito la pagina
  await b.clic('#barra a[href="#personalizza"]');
  await b.aspetta(`${b.q('#pers-assistente')}?.value === 'Orsa'`, 'Personalizza con il nome scelto');
  await b.clic('[data-azione="aspetto-accento"][data-valore="azzurro"]');
  await b.aspetta(`getComputedStyle(document.documentElement).getPropertyValue('--accento').trim() === '#38bdf8'`, 'l\'azzurro sul tema scuro');
  await b.clic('[data-azione="aspetto-tema"][data-valore="chiaro"]');
  await b.aspetta(`document.documentElement.dataset.tema === 'chiaro' && getComputedStyle(document.documentElement).getPropertyValue('--accento').trim() === '#0369a1'`,
    'sul tema chiaro l\'azzurro più scuro, che si legge');
  await b.foto('5b-personalizza-chiaro');
  await b.clic('[data-azione="aspetto-tema"][data-valore="scuro"]');
  await b.clic('[data-azione="aspetto-accento"][data-valore="verde"]');
  await b.aspetta(`document.documentElement.dataset.tema === 'scuro' && getComputedStyle(document.documentElement).getPropertyValue('--accento').trim() === '#22c55e'`, 'si torna come prima');

  // 6. Persone: l'elenco è la memoria di SBK (qui quella del sostituto), con quanto conosce in cima;
  // poi cerco una persona per nome e apro la sua scheda
  await b.clic('#barra a[href="#persone"]');
  await b.aspetta(`/SBK conosce/.test(${b.q('#contenuto .memoria-conto')}?.innerText ?? '')`, 'in cima all\'elenco quanto conosce SBK');
  assert.match(await testo('#contenuto .memoria-conto'), /SBK conosce\s+16\s+persone · aggiornata/);
  assert.equal(await b.valuta(`document.querySelectorAll('#contenuto .persone-lista li').length`), 16);
  assert.match(await testo('#contenuto .persone-lista li:first-child'), /^GC\s+Giulia Conti\s+globex\.example\s+cerchia attiva · .+\s+82$/);
  await b.foto('6a-persone-memoria');
  await b.scrivi('#cerca-persona', 'Lucia Bianchi');
  await b.invio();
  await b.aspetta(`${b.q('#contenuto')}.innerText.includes('lucia.bianchi@mail.example')`, 'compare la scheda di Lucia Bianchi');
  const schedaPersona = await testo('#contenuto');
  assert.match(schedaPersona, /RUOLI NEL TEMPO/i);
  assert.match(schedaPersona, /ULTIME 18 SETTIMANE/i);
  // quello che SBK ha estratto su di lei (la conoscenza del sostituto, nella forma di SBK vero)
  assert.match(schedaPersona, /COSA SA SBK\s+Dai fatti che SBK ha estratto · aggiornata/i);
  assert.match(schedaPersona, /PRIMO E ULTIMO CONTATTO\s+Email\s+dal \d+ \w+ \d{4} al \d+ \w+ \d{4}/i);
  await b.valuta(`${b.q('#contenuto [data-k=conoscenza]')}.scrollIntoView({ block: 'center' })`);
  await b.foto('6b-persona-conoscenza');
  await b.scrivi('#cerca-persona', 'Persona Che Non Esiste', { svuota: true });
  await b.invio();
  await b.aspetta(`${b.q('#contenuto')}.innerText.includes('SBK non conosce «Persona Che Non Esiste»')`, 'dice chiaro che SBK non la conosce');
  await b.foto('6-persone');

  // 6c. Rete: la rete di SBK (qui quella del sostituto): numeri, gruppi, chi si raggiunge solo attraverso altri, ponti;
  // un clic su una persona lontana apre la sua scheda con chi può presentartela
  await b.clic('#barra a[href="#rete"]');
  await b.aspetta(`location.hash === '#rete' && Boolean(${b.q('#contenuto .sez-gruppi')})`, 'la pagina della rete');
  const paginaRete = await testo('#contenuto');
  assert.match(paginaRete, /16\s+persone/);
  assert.match(paginaRete, /GRUPPI/i);
  assert.match(paginaRete, /SOLO ATTRAVERSO ALTRI\s+3/i);
  assert.match(paginaRete, /CHI FA DA PONTE/i);
  await b.foto('6c-rete');
  await b.clic('#contenuto .sez-lontane .persona-rete');
  await b.aspetta(`location.hash.startsWith('#persone/') && Boolean(${b.q('#contenuto [data-k=presentazioni]')})`, 'la scheda con chi può presentartela');
  assert.match(await testo('#contenuto [data-k=presentazioni]'), /CHI PUÒ PRESENTARTELA\s+Tu\s*→\s*.+→.+la strada più forte/is);
  await b.valuta(`${b.q('#contenuto [data-k=presentazioni]')}.scrollIntoView({ block: 'center' })`);
  await b.foto('6d-presentazione');

  // 7. «Fai un giro adesso» dalla barra
  const giri = dati.leggiStato().giro.numero;
  await b.clic('#barra [data-azione="giro"]');
  const fine = Date.now() + 20000;
  while (dati.leggiStato().giro?.numero === giri && Date.now() < fine) await pausa(200);
  assert.equal(dati.leggiStato().giro.numero, giri + 1);

  // 8. a finestra stretta la home passa a due colonne e niente scorre di lato; la chat ha anche una pagina sua,
  // e la barra con le fonti resta al suo posto
  await b.valuta(`(location.hash = '#oggi', true)`);
  await b.misura(900, 1000);
  await b.aspetta(`Boolean(${b.q('#contenuto .home.colonne-2')})`, 'la home a due colonne');
  assert.equal(await b.valuta(`document.documentElement.scrollWidth <= innerWidth`), true, 'a 900 px la pagina non scorre di lato');
  await b.foto('8-stretta');
  await b.clic('#barra a[href="#chat"]');
  await b.aspetta(`location.hash === '#chat' && ${b.q('#chat')}?.closest('.posto-pagina') !== null`, 'la chat nella sua pagina');
  assert.ok(await b.valuta(`${b.q('#barra .fonti-riquadro')}.getBoundingClientRect().height > 80`));
  await b.foto('8b-chat');

  // per tutta la prova: nessun errore di script e nessuna violazione della CSP. L'unica riga attesa nel registro
  // del browser è il 404 della persona che non esiste, cercata apposta al passo 6.
  assert.deepEqual(b.problemi, ['network: Failed to load resource: the server responded with a status of 404 (Not Found) (/api/persona)']);
}

/** Dove sta un riquadro sulla griglia, letto dalla pagina. */
function postoDi(b, tipo) {
  return b.valuta(`(() => { const e = ${b.q(`#contenuto [data-k="q-${tipo}"]`)}; return e ? ['colonna', 'riga', 'larghezza', 'altezza'].map((k) => Number(e.dataset[k])) : null; })()`);
}

/**
 * La home a posizione e misura libere, con il puntatore vero del browser: un riquadro portato in una casella lontana
 * (con l'ombra che mostra dove cadrà), poi allungato e allargato tirando l'angolo, poi spostato da tastiera; dopo aver
 * ricaricato la pagina tutto è dove l'ho lasciato, anche nel file delle scelte.
 */
async function spostaERidimensiona(b, config, indirizzo) {
  const salvato = (tipo) => JSON.parse(fs.readFileSync(path.join(config.cartellaDati, 'aspetto.json'), 'utf8')).home.riquadri.find((x) => x.tipo === tipo);
  const tieni = async (tipo, atteso, cosa) => {
    await b.aspetta(`JSON.stringify(['colonna', 'riga', 'larghezza', 'altezza'].map((k) => Number(${b.q(`#contenuto [data-k="q-${tipo}"]`)}?.dataset[k]))) === ${JSON.stringify(JSON.stringify(atteso))}`, cosa);
    // e il server l'ha salvato
    const fine = Date.now() + 10000;
    for (;;) {
      const s = salvato(tipo);
      if (s && JSON.stringify([s.colonna, s.riga, s.larghezza, s.altezza]) === JSON.stringify(atteso)) return;
      if (Date.now() > fine) throw new Error(`non salvato: ${cosa} (${JSON.stringify(s)})`);
      await new Promise((r) => setTimeout(r, 100));
    }
  };
  // una finestra alta, così il riquadro da prendere e la casella dove portarlo si vedono insieme
  await b.misura(1500, 2300);
  await b.valuta('document.querySelector("#contenuto").scrollTop = 0');
  await b.foto('2a-griglia-prima');
  // 1. «Riunioni» in una casella lontana e vuota: la prima colonna, nella riga sotto tutti gli altri
  const prima = await postoDi(b, 'riunioni');
  const meta = await b.valuta(`(() => { const z = [...document.querySelectorAll('#contenuto .zona')].filter((x) => x.dataset.colonna === '1').pop(); return { riga: Number(z.dataset.riga), colonna: 1 }; })()`);
  const da = await b.valuta(`(() => { const r = ${b.q('#contenuto [data-k="q-riunioni"] .riquadro-titolo')}.getBoundingClientRect(); return { x: r.left + 8, y: r.top + r.height / 2 }; })()`);
  const a = await b.valuta(`(() => { const r = ${b.q(`#contenuto [data-k="zona-${meta.riga}-1"]`)}.getBoundingClientRect(); return { x: r.left + 8 + (${JSON.stringify(da)}.x - ${b.q('#contenuto [data-k="q-riunioni"]')}.getBoundingClientRect().left) - 8, y: r.top + (${JSON.stringify(da)}.y - ${b.q('#contenuto [data-k="q-riunioni"]')}.getBoundingClientRect().top) }; })()`);
  let ombra = null;
  await b.trascina(da, a, {
    aMeta: async () => {
      ombra = await b.valuta(`(() => { const o = ${b.q('#contenuto .ombra')}; return o ? { colonna: Number(o.dataset.colonna), riga: Number(o.dataset.riga), no: o.classList.contains('ombra-no') } : null; })()`);
      await b.foto('2b-griglia-ombra');
    },
  });
  assert.ok(ombra, 'mentre trascino c\'è l\'ombra che mostra dove cadrà');
  const larghezza = prima[2];
  const colonna = 1;
  await tieni('riunioni', [colonna, meta.riga, larghezza, prima[3]], 'Le riunioni nella casella lontana');
  assert.notDeepEqual(await postoDi(b, 'riunioni'), prima);
  // 2. allungato e allargato tirando l'angolo in basso a destra: una riga in più e due colonne in più (3 × 3)
  const angolo = await b.valuta(`(() => { const r = ${b.q('#contenuto [data-k="q-riunioni"] .maniglia-angolo')}.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  const passo = await b.valuta(`(() => { const g = ${b.q('#contenuto .home')}; const s = getComputedStyle(g); return { x: (g.getBoundingClientRect().width - 3 * parseFloat(s.columnGap)) / 4 + parseFloat(s.columnGap), y: parseFloat(s.gridAutoRows) + parseFloat(s.rowGap) }; })()`);
  const nuovaLarghezza = 3;
  await b.trascina(angolo, { x: angolo.x + (nuovaLarghezza - larghezza) * passo.x, y: angolo.y + passo.y });
  await tieni('riunioni', [colonna, meta.riga, nuovaLarghezza, prima[3] + 1], 'Le riunioni più grande, dall\'angolo');
  await b.foto('2c-griglia-dopo');
  // 3. da tastiera: il fuoco sul riquadro, la freccia in giù lo sposta di una casella, Maiuscolo e freccia in su lo
  //    riaccorcia
  await b.valuta(`${b.q('#contenuto [data-k="q-riunioni"]')}.focus()`);
  await b.tasto('ArrowDown');
  await tieni('riunioni', [colonna, meta.riga + 1, nuovaLarghezza, prima[3] + 1], 'Le riunioni giù di una riga, con la freccia');
  await b.tasto('ArrowUp', { maiuscolo: true });
  await tieni('riunioni', [colonna, meta.riga + 1, nuovaLarghezza, prima[3]], 'Le riunioni accorciato, con Maiuscolo e freccia');
  // 3b. «Da decidere» era entrato in una casella sola: le riunioni hanno lasciato libero il posto accanto, lo porto lì
  //     con la freccia a sinistra e lo allargo con Maiuscolo e freccia a destra (così mostra le domande con Sì e No)
  const decidere = await postoDi(b, 'decidere');
  await b.valuta(`${b.q('#contenuto [data-k="q-decidere"]')}.focus()`);
  await b.tasto('ArrowLeft');
  await tieni('decidere', [decidere[0] - 1, decidere[1], decidere[2], decidere[3]], 'Da decidere a sinistra di una casella');
  await b.tasto('ArrowRight', { maiuscolo: true });
  await tieni('decidere', [decidere[0] - 1, decidere[1], decidere[2] + 1, decidere[3]], 'Da decidere più largo');
  // 4. ricaricata la pagina, tutto è dove l'ho lasciato
  const tutti = await b.valuta(`[...document.querySelectorAll('#contenuto .home .riquadro')].map((x) => [x.dataset.k, x.dataset.colonna, x.dataset.riga, x.dataset.larghezza, x.dataset.altezza].join(' '))`);
  // (un cambio del solo «#» non ricarica: si ricarica la pagina davvero)
  await b.valuta('location.reload()');
  await b.aspetta(`Boolean(${b.q('#contenuto .home .riquadro')}) && !${b.q('.home-modifica')}`, 'la home dopo aver ricaricato');
  assert.deepEqual(await b.valuta(`[...document.querySelectorAll('#contenuto .home .riquadro')].map((x) => [x.dataset.k, x.dataset.colonna, x.dataset.riga, x.dataset.larghezza, x.dataset.altezza].join(' '))`), tutti);
  await b.misura(1500, 1100);
  await b.clic('[data-azione="home-modifica"]');
  await b.aspetta(`Boolean(${b.q('.home-modifica')})`, 'di nuovo in modifica');
}
