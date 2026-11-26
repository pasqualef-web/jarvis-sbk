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
import { RADICE } from '../lib/config.mjs';
import { apriDati } from '../lib/dati.mjs';
import { cartellaTemporanea, configDiProva } from './aiuti.mjs';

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
  return { vai: (url) => pagina('Page.navigate', { url }), valuta, aspetta, clic, scrivi, invio, foto, problemi, q, chiudi };
}

test('nel browser vero: la pagina si carica senza errori e ogni azione arriva fino ai dati', { skip: !BROWSER && 'serve JARVIS_SBK_BROWSER con il percorso di Chrome o Edge', timeout: 180000 }, async (t) => {
  const cartella = cartellaTemporanea(t);
  const config = configDiProva(cartella, {
    sbk: { finto: true, comando: ['node', path.join(RADICE, 'sbk-finto', 'sbk.mjs')], cartellaDati: 'sbk-data', tempoMassimoSecondi: 60 },
  });
  await preparaEsempio(config);
  const acceso = await avvia({ config, scrivi: () => {} });
  let b = null;
  try {
    assert.equal((await acceso.giraOra()).esito, 'ok');
    b = await apriBrowser(path.join(cartella, 'profilo-browser'));
    await passi({ b, acceso, dati: apriDati(config.cartellaDati) });
  } finally {
    // prima si chiude il browser e si spegne il pannello, e solo dopo la cartella temporanea si può togliere
    await b?.chiudi();
    await acceso.ferma();
  }
});

async function passi({ b, acceso, dati }) {
  const testo = (selettore) => b.valuta(`${b.q(selettore)}?.innerText ?? ''`);

  // 1. la pagina si carica, prende i dati con il suo token e disegna Oggi
  await b.vai(`${acceso.indirizzo}/#oggi`);
  await b.aspetta(`${b.q('#contenuto')}?.innerText.includes('Globex call')`, 'compare la riunione in Oggi');
  const oggi = await testo('#contenuto');
  assert.match(oggi, /TRA POCO/i);
  assert.match(oggi, /Giulia Conti/);
  assert.match(oggi, /PUNTI APERTI/i);
  assert.match(oggi, /Acme pilot review/);
  assert.match(oggi, /DA DECIDERE/i);
  assert.match(oggi, /Chiara Fontana si sta raffreddando/);
  assert.match(oggi, /Globex terms/);
  assert.match(await testo('#barra'), /dati di esempio/i);
  assert.match(await testo('#chat-messaggi'), /Il brief di oggi è pronto/);
  // il colore d'accento arriva dalla configurazione senza stili in linea nell'HTML
  assert.equal(await b.valuta("getComputedStyle(document.documentElement).getPropertyValue('--accento').trim()"), '#22c55e');
  await b.foto('1-oggi');

  // 2. la chat: scrivo, Invio manda, la risposta di Jarvis arriva da sola
  await b.scrivi('#chat-testo', 'chi è Mario Rossi?');
  await b.invio();
  await b.aspetta(`${b.q('#chat-messaggi')}.innerText.includes('Mario Rossi, Acme. Punteggio 72,4')`, 'arriva la scheda in chat');
  assert.equal(await b.valuta(`${b.q('#chat-testo')}.value`), '', 'la casella si svuota dopo l\'invio');
  await b.scrivi('#chat-testo', 'What did we agree with Acme on the pilot?');
  await b.clic('#chat-invia');
  await b.aspetta(`${b.q('#chat-messaggi')}.innerText.includes('six-week pilot')`, 'arriva la risposta dalla memoria');
  assert.match(await testo('#chat-messaggi'), /Re: pilot scope/);
  await b.foto('2-chat');

  // 3. Da decidere: il Sì chiude la domanda e fa arrivare la bozza per riallacciare
  const decisione = dati.leggiDecisioni()[0];
  await b.clic(`[data-azione="decisione-si"][data-id="${decisione.id}"]`);
  await b.aspetta(`!${b.q('#contenuto')}.innerText.includes('Chiara Fontana si sta raffreddando. Preparo')`, 'la domanda sparisce');
  await b.aspetta(`${b.q('#chat-messaggi')}.innerText.includes('Bozza per riallacciare con Chiara Fontana pronta')`, 'Jarvis dice che la bozza è pronta');
  assert.equal(dati.leggiDecisioni()[0].stato, 'si');
  assert.ok(dati.leggiBozze().some((x) => x.motivo === 'riallaccio' && x.persona.nome === 'Chiara Fontana'));

  // 4. Da rispondere: ritocco una bozza, salvo, e dico che l'ho inviata
  await b.clic('#barra a[href="#rispondere"]');
  await b.aspetta(`${b.q('#contenuto')}.innerText.includes('Jarvis non invia mai niente')`, 'compare Da rispondere');
  const [giulia, mario] = dati.leggiBozze();
  assert.match(await b.valuta(`${b.q(`textarea[data-bozza="${giulia.id}"]`)}.value`), /^Hi Giulia, thanks for the markup/);
  assert.equal(await b.valuta(`Boolean(${b.q(`[data-azione="bozza-salva"][data-id="${giulia.id}"]`)})`), false, '«Salva» non c\'è finché non cambio il testo');
  await b.scrivi(`textarea[data-bozza="${giulia.id}"]`, 'Hi Giulia, my own words.', { svuota: true });
  await b.foto('3-bozza-ritoccata');
  await b.clic(`[data-azione="bozza-salva"][data-id="${giulia.id}"]`);
  await b.aspetta(`${b.q(`[data-azione="bozza-ripristina"][data-id="${giulia.id}"]`)}`, 'compare «Torna alla bozza di SBK»');
  assert.equal(dati.leggiBozze()[0].testo, 'Hi Giulia, my own words.');
  assert.equal(dati.leggiBozze()[0].modificata, true);
  // un giro del pannello (3 secondi) non deve cancellare quello che è scritto nella casella
  await new Promise((resolve) => setTimeout(resolve, 3500));
  assert.equal(await b.valuta(`${b.q(`textarea[data-bozza="${giulia.id}"]`)}.value`), 'Hi Giulia, my own words.');
  const mailto = await b.valuta(`document.querySelector('a[href^="mailto:"]').getAttribute('href')`);
  assert.match(mailto, /^mailto:giulia\.conti@globex\.example\?subject=Re%3A%20Term%20sheet%20markup&body=Hi%20Giulia/);

  await b.clic(`[data-azione="bozza-inviata"][data-id="${mario.id}"]`);
  await b.aspetta(`!${b.q(`textarea[data-bozza="${mario.id}"]`)}`, 'la bozza inviata esce da quelle pronte');
  assert.equal(dati.leggiBozze()[1].stato, 'inviata');
  assert.equal(dati.leggiTask().find((x) => x.collegato?.id === mario.id).stato, 'fatto');
  await b.foto('4-rispondere');

  // 5. Task: filtro, apro una riga, segno fatto
  await b.clic('#barra a[href="#task"]');
  await b.aspetta(`${b.q('[data-azione="task-filtro"][data-filtro="manager"]')}`, 'compare la vista Task');
  await b.clic('[data-azione="task-filtro"][data-filtro="manager"]');
  await b.aspetta(`document.querySelectorAll('[data-azione="task-apri"]').length === 2`, 'restano i due task del task manager');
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

  // 6. Persone: cerco una persona che non era ancora in elenco
  await b.clic('#barra a[href="#persone"]');
  await b.scrivi('#cerca-persona', 'Lucia Bianchi');
  await b.invio();
  await b.aspetta(`${b.q('#contenuto')}.innerText.includes('lucia.bianchi@mail.example')`, 'compare la scheda di Lucia Bianchi');
  const scheda = await testo('#contenuto');
  assert.match(scheda, /RUOLI NEL TEMPO/i);
  assert.match(scheda, /ULTIME 18 SETTIMANE/i);
  await b.scrivi('#cerca-persona', 'Persona Che Non Esiste', { svuota: true });
  await b.invio();
  await b.aspetta(`${b.q('#contenuto')}.innerText.includes('SBK non conosce «Persona Che Non Esiste»')`, 'dice chiaro che SBK non la conosce');
  await b.foto('6-persone');

  // 7. «Fai un giro adesso» dalla barra
  const giri = dati.leggiStato().giro.numero;
  await b.clic('#barra [data-azione="giro"]');
  const fine = Date.now() + 20000;
  while (dati.leggiStato().giro?.numero === giri && Date.now() < fine) await new Promise((resolve) => setTimeout(resolve, 200));
  assert.equal(dati.leggiStato().giro.numero, giri + 1);

  // per tutta la prova: nessun errore di script e nessuna violazione della CSP. L'unica riga attesa nel registro
  // del browser è il 404 della persona che non esiste, cercata apposta al passo 6.
  assert.deepEqual(b.problemi, ['network: Failed to load resource: the server responded with a status of 404 (Not Found) (/api/persona)']);
}
