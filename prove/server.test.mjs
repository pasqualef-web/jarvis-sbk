// Prove del server del pannello: i controlli di sicurezza, uno per uno, e le API.
// Le richieste si fanno con `http.request` diretto, per decidere a mano Host, Origin e le altre intestazioni.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { aggiungiStorico } from '../lib/sbk/ingresso.mjs';
import { schedaDaSbk } from '../lib/sbk/vero.mjs';
import { SERVIZI } from '../lib/collega/servizi.mjs';
import { apriDati } from '../lib/dati.mjs';
import { ErroreJarvis } from '../lib/errori.mjs';
import { creaGiro } from '../lib/giro.mjs';
import { avviaServer } from '../pannello/server.mjs';
import { prepara as preparaSostituto } from '../sbk-finto/prepara.mjs';
import { cartellaTemporanea, configDiProva, orologioFinto, sbkInMemoria } from './aiuti.mjs';

async function accendi(t, { conGiro = true, extra = {}, collegamento = {}, ritocca = (c) => c } = {}) {
  const cartella = cartellaTemporanea(t);
  const config = ritocca(configDiProva(cartella, extra));
  const orologio = orologioFinto();
  const sbk = sbkInMemoria(orologio);
  const dati = apriDati(config.cartellaDati, { orologio });
  const giro = creaGiro({ config, dati, sbk, orologio });
  if (conGiro) await giro.gira();
  let svegliato = 0;
  const server = await avviaServer({ config, dati, sbk, giro, orologio, collegamento, info: () => ({ prossimo: '2026-03-12T09:05:00.000Z', inCorso: false }), dopoAzione: () => { svegliato += 1; } });
  t.after(() => server.chiudi());

  /** Una richiesta fatta a mano. Di base ha tutto quello che serve; ogni prova toglie o cambia un pezzo. */
  function chiedi(percorso, { metodo = 'GET', corpo, intestazioni = {}, senza = [] } = {}) {
    const base = { Host: `127.0.0.1:${server.porta}`, 'X-Jarvis-Token': server.token };
    if (metodo === 'POST') {
      base.Origin = `http://127.0.0.1:${server.porta}`;
      base['Content-Type'] = 'application/json';
    }
    const tutte = { ...base, ...intestazioni };
    for (const nome of senza) delete tutte[nome];
    const dato = corpo === undefined ? null : typeof corpo === 'string' ? corpo : JSON.stringify(corpo);
    return new Promise((resolve, reject) => {
      const richiesta = http.request({ host: '127.0.0.1', port: server.porta, path: percorso, method: metodo, headers: tutte }, (risposta) => {
        const pezzi = [];
        risposta.on('data', (p) => pezzi.push(p));
        risposta.on('end', () => {
          const testo = Buffer.concat(pezzi).toString('utf8');
          let json = null;
          try {
            json = JSON.parse(testo);
          } catch {
            // non è JSON: resta il testo
          }
          resolve({ codice: risposta.statusCode, intestazioni: risposta.headers, testo, json });
        });
      });
      richiesta.on('error', reject);
      if (dato !== null) richiesta.write(dato);
      richiesta.end();
    });
  }
  return { config, dati, sbk, giro, server, chiedi, orologio, svegliato: () => svegliato };
}

test('la pagina arriva con il token, un nonce nuovo ogni volta e una CSP senza stili né script in linea', async (t) => {
  const { chiedi, server } = await accendi(t, { conGiro: false });
  const uno = await chiedi('/', { senza: ['X-Jarvis-Token'] });
  assert.equal(uno.codice, 200);
  assert.match(uno.intestazioni['content-type'], /^text\/html/);
  assert.ok(uno.testo.includes(`<meta name="jarvis-token" content="${server.token}">`));

  const csp = uno.intestazioni['content-security-policy'];
  const nonce = csp.match(/'nonce-([^']+)'/)[1];
  assert.match(csp, /default-src 'none'/);
  assert.match(csp, /style-src 'self'(;|$)/);
  assert.doesNotMatch(csp, /unsafe-inline|unsafe-eval/);
  assert.match(csp, /frame-ancestors 'none'/);
  const script = uno.testo.match(/<script\b[^>]*>/g) ?? [];
  assert.ok(script.length >= 1);
  assert.ok(script.every((s) => s.includes(`nonce="${nonce}"`)), 'ogni script ha il nonce');
  assert.equal(uno.intestazioni['x-frame-options'], 'DENY');
  assert.equal(uno.intestazioni['x-content-type-options'], 'nosniff');
  assert.equal(uno.intestazioni['cache-control'], 'no-store');

  const due = await chiedi('/index.html');
  assert.notEqual(due.intestazioni['content-security-policy'], csp, 'il nonce cambia a ogni richiesta');
});

test('i file della pagina: solo nomi semplici con estensioni note, niente uscite dalla cartella', async (t) => {
  const { chiedi } = await accendi(t, { conGiro: false });
  const js = await chiedi('/app.js');
  assert.equal(js.codice, 200);
  assert.match(js.intestazioni['content-type'], /^text\/javascript/);
  assert.equal((await chiedi('/stile.css')).codice, 200);
  assert.equal((await chiedi('/viste.js')).codice, 200);

  for (const cattivo of ['/..%2f..%2fpackage.json', '/%2e%2e/server.mjs', '/../server.mjs', '/sotto/app.js', '/.token', '/index.html.bak', '/app.js.map', '/server.mjs', '/non-esiste.js']) {
    const r = await chiedi(cattivo);
    assert.equal(r.codice, 404, `${cattivo} non deve uscire`);
  }
});

test('Host sbagliato, sito esterno, metodo strano: tutto rifiutato prima di guardare altro', async (t) => {
  const { chiedi, server } = await accendi(t, { conGiro: false });
  assert.equal((await chiedi('/api/tutto', { intestazioni: { Host: 'sito-cattivo.example' } })).codice, 403);
  assert.equal((await chiedi('/api/tutto', { intestazioni: { Host: `127.0.0.1:${server.porta + 1}` } })).codice, 403);
  assert.equal((await chiedi('/', { intestazioni: { Host: 'sito-cattivo.example' } })).codice, 403);
  assert.equal((await chiedi('/api/tutto', { intestazioni: { Host: `localhost:${server.porta}` } })).codice, 200);

  assert.equal((await chiedi('/api/tutto', { intestazioni: { 'Sec-Fetch-Site': 'cross-site' } })).codice, 403);
  assert.equal((await chiedi('/api/tutto', { intestazioni: { 'Sec-Fetch-Site': 'same-site' } })).codice, 403);
  assert.equal((await chiedi('/api/tutto', { intestazioni: { 'Sec-Fetch-Site': 'same-origin' } })).codice, 200);

  for (const metodo of ['PUT', 'DELETE', 'PATCH', 'OPTIONS']) {
    assert.equal((await chiedi('/api/tutto', { metodo })).codice, 405, metodo);
  }
});

test('senza token non si legge e non si scrive niente; il ping risponde a tutti', async (t) => {
  const { chiedi, dati } = await accendi(t);
  for (const percorso of ['/api/tutto', '/api/persona?nome=Mario%20Rossi']) {
    assert.equal((await chiedi(percorso, { senza: ['X-Jarvis-Token'] })).codice, 403, percorso);
    assert.equal((await chiedi(percorso, { intestazioni: { 'X-Jarvis-Token': 'a'.repeat(64) } })).codice, 403, percorso);
    assert.equal((await chiedi(percorso, { intestazioni: { 'X-Jarvis-Token': 'corto' } })).codice, 403, percorso);
  }
  const chatPrima = dati.chat().length;
  assert.equal((await chiedi('/api/messaggio', { metodo: 'POST', corpo: { testo: 'ciao' }, senza: ['X-Jarvis-Token'] })).codice, 403);
  assert.equal(dati.chat().length, chatPrima);
  assert.equal(dati.ordiniNuovi().length, 0);

  const ping = await chiedi('/api/ping', { senza: ['X-Jarvis-Token'] });
  assert.equal(ping.codice, 200);
  assert.deepEqual(ping.json, { jarvis: 'sbk' }, 'senza il pid: la prova di chi è sta in prove/avviatore-ping.test.mjs');
});

test('i POST vogliono l\'origine giusta, JSON, un oggetto, e non più di 64 KB', async (t) => {
  const { chiedi, dati } = await accendi(t);
  const corpo = { testo: 'ciao' };
  assert.equal((await chiedi('/api/messaggio', { metodo: 'POST', corpo, senza: ['Origin'] })).codice, 403);
  assert.equal((await chiedi('/api/messaggio', { metodo: 'POST', corpo, intestazioni: { Origin: 'http://sito-cattivo.example' } })).codice, 403);
  assert.equal((await chiedi('/api/messaggio', { metodo: 'POST', corpo, intestazioni: { 'Content-Type': 'text/plain' } })).codice, 415);
  assert.equal((await chiedi('/api/messaggio', { metodo: 'POST', corpo, intestazioni: { 'Content-Type': 'application/x-www-form-urlencoded' } })).codice, 415);
  assert.equal((await chiedi('/api/messaggio', { metodo: 'POST', corpo: '{ rotto' })).codice, 400);
  assert.equal((await chiedi('/api/messaggio', { metodo: 'POST', corpo: '[1,2]' })).codice, 400);
  assert.equal((await chiedi('/api/messaggio', { metodo: 'POST', corpo: '"testo"' })).codice, 400);

  // (il messaggio della chat porta le immagini e ha un limite suo: prove/immagini.test.mjs)
  const grande = await chiedi('/api/bozza', { metodo: 'POST', corpo: { id: 'x', azione: 'salva', testo: 'x'.repeat(70 * 1024) } });
  assert.equal(grande.codice, 413);
  assert.equal(grande.json.errore, 'La richiesta è troppo grande.');

  assert.equal((await chiedi('/api/non-esiste', { metodo: 'POST', corpo: {} })).codice, 404);
  assert.equal((await chiedi('/', { metodo: 'POST', corpo: {} })).codice, 404);
  assert.equal(dati.ordiniNuovi().length, 0, 'nessuna delle richieste rifiutate ha lasciato un ordine');
});

test('/api/tutto ha la forma del contratto', async (t) => {
  const { chiedi } = await accendi(t);
  const r = await chiedi('/api/tutto');
  assert.equal(r.codice, 200);
  const s = r.json;
  assert.deepEqual(Object.keys(s).sort(), ['accento', 'adesso', 'aggiornamento', 'arrivi', 'aspetto', 'bozze', 'capito', 'cervello', 'chat', 'claudeCode', 'collegamenti', 'configura', 'stile', 'decisioni', 'dirette', 'fonti', 'giorno', 'avvisi', 'giro', 'invii', 'manifestSlack', 'mattino', 'memoria', 'memoriaSbk', 'modo', 'nome', 'ordini', 'permessi', 'persona', 'persone', 'pr', 'prAttive', 'primoAvvio', 'raffreddamento', 'rete', 'riunioni', 'sbk', 'sessioni', 'suMisura', 'task', 'taskManager', 'tuaMemoria', 'tunnel', ...(process.platform === 'darwin' ? ['mac', 'barra'] : [])].sort(), 'le voci «mac» e «barra» solo sul Mac');
  // Slack, posta e calendario: niente collegato, e con i dati di esempio niente «cosa ho capito» né PR da GitHub
  assert.deepEqual(Object.keys(s.dirette), ['slack', 'posta', 'calendario', ...SERVIZI.map((x) => x.id)]);
  assert.ok(Object.values(s.dirette).every((d) => d.collegata === false));
  assert.deepEqual([s.capito, s.prAttive], [null, false]);
  // se Claude Code c'è dipende dal computer: si dice sempre con un sì o un no
  assert.equal(typeof s.claudeCode.trovato, 'boolean');
  assert.equal(JSON.parse(s.manifestSlack).display_information.name, 'Assistente (sola lettura)');
  assert.equal(s.collegamenti, null, 'senza un elenco di fonti nella configurazione il riquadro non c\'è');
  // qui la cartella dati del sostituto non è stata preparata: la memoria lo dice, senza inventare persone
  assert.deepEqual([s.memoria.persone, /non sono ancora pronti/.test(s.memoria.errore)], [[], true]);
  // e la rete non c'è ancora: la pagina lo dice
  assert.deepEqual(s.rete, { assente: true });
  // e senza la conoscenza del sostituto nessun avviso (con il sostituto non si guardano preparazione, dati vecchi, disco)
  assert.deepEqual(s.avvisi, []);
  // il riassunto del giorno c'è (il giro l'ha chiesto al sostituto): il mattino secondo SBK non serve
  assert.ok(s.giorno);
  assert.equal(s.mattino, null);
  assert.deepEqual(s.cervello, { acceso: false, dal: null, inCoda: 0, freno: false, fermo: null });
  assert.equal(s.modo, 'esempio');
  assert.deepEqual([s.pr, s.sessioni, s.fonti], [[], [], null], 'in modalità esempio le fonti vere non ci sono');
  // senza scelte: il nome neutro di base, il tema scuro, la home ancora da comporre e il benvenuto da fare
  assert.equal(s.nome, 'Assistente');
  assert.equal(s.accento, '#22c55e');
  assert.deepEqual(s.aspetto, {
    assistente: 'Assistente', sceltoNome: false, persona: '', tema: 'scuro', accento: 'verde',
    colori: { accento: '#22c55e', suAccento: '#06130b', tema: 'scuro' },
    icona: { forma: 'punto', immagine: null }, home: { composta: false, riquadri: [] }, benvenuto: { fatto: false, chiuso: false }, desktop: false,
  });
  assert.deepEqual(s.aggiornamento, { fontiMinuti: s.aggiornamento.fontiMinuti });
  assert.deepEqual(s.sbk, { tipo: 'comando', finto: true, ok: true });
  assert.deepEqual(Object.keys(s.giro).sort(), ['errori', 'esito', 'inCorso', 'minutiPrimaRiunione', 'ogniMinuti', 'prossimo', 'ultimo'].sort());
  assert.equal(s.giro.esito, 'ok');
  assert.equal(s.giro.prossimo, '2026-03-12T09:05:00.000Z');
  assert.equal(s.giorno.data, '2026-03-12');
  assert.ok(s.giorno.aggiornato);
  assert.deepEqual(s.riunioni.map((x) => [x.titolo, x.traMinuti, Boolean(x.brief)]), [['Globex call', 12, true], ['Acme pilot review', 50, false]]);
  assert.equal(s.bozze.length, 3);
  assert.equal(s.task.length, 7);
  assert.equal(s.decisioni.length, 1);
  assert.equal(s.raffreddamento.righe.length, 3);
  assert.deepEqual(s.raffreddamento.avvisi, { fatti: 3, massimo: 5 });
  assert.ok(s.persone.length >= 4);
  assert.deepEqual(s.persone.map((p) => p.punteggio), [...s.persone.map((p) => p.punteggio)].sort((a, b) => b - a), 'persone ordinate per punteggio');
  assert.ok(s.chat.length >= 4);
  assert.deepEqual(s.ordini, { aperti: 0 });
  assert.equal(JSON.stringify(s).includes('.token'), false);
});

test('/api/tutto prima del primo giro: tutto vuoto, senza errori', async (t) => {
  const { chiedi } = await accendi(t, { conGiro: false });
  const s = (await chiedi('/api/tutto')).json;
  assert.equal(s.giorno, null);
  assert.equal(s.raffreddamento, null);
  assert.deepEqual([s.riunioni, s.bozze, s.task, s.decisioni, s.persone, s.chat], [[], [], [], [], [], []]);
  assert.equal(s.giro.ultimo, null);
  assert.equal(s.giro.esito, null);
  assert.equal(s.sbk.ok, true);
});

/** Un PNG quadrato quanto basta per l'icona: la firma e la testa con le misure (il resto non si guarda). */
function pngFinto(lato) {
  const testa = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(testa, 0);
  testa.writeUInt32BE(13, 8);
  testa.write('IHDR', 12, 'latin1');
  testa.writeUInt32BE(lato, 16);
  testa.writeUInt32BE(lato, 20);
  return testa;
}

test('le scelte della persona: nella cartella dati, il nome cambia dappertutto, un valore sbagliato non salva niente', async (t) => {
  const { chiedi, config } = await accendi(t);
  const manda = (corpo) => chiedi('/api/aspetto', { metodo: 'POST', corpo });
  const file = path.join(config.cartellaDati, 'aspetto.json');
  // ogni riquadro con la sua casella e la sua misura, anche lontano e con caselle vuote in mezzo
  const home = { riquadri: [{ tipo: 'frase', colonna: 2, riga: 1, larghezza: 3, altezza: 1 }, { tipo: 'chat', colonna: 4, riga: 4, larghezza: 1, altezza: 3 }] };
  const r = await manda({ assistente: 'Orsa', persona: 'Marta', tema: 'chiaro', accento: 'azzurro', icona: { forma: 'rombo' }, home, benvenuto: { fatto: true } });
  assert.equal(r.codice, 200);
  assert.equal(r.json.ok, true);
  assert.equal(r.json.desktop, false, 'senza installabile nessuna icona sul Desktop');
  assert.equal(r.json.aspetto.assistente, 'Orsa');
  assert.deepEqual(r.json.aspetto.colori, { accento: '#0369a1', suAccento: '#ffffff', tema: 'chiaro' });
  // le scelte stanno in un file loro nella cartella dati, non nella configurazione (che il cervello può leggere)
  const salvate = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.deepEqual(salvate, { assistente: 'Orsa', persona: 'Marta', tema: 'chiaro', accento: 'azzurro', icona: { forma: 'rombo' }, home: { composta: true, ...home }, benvenuto: { fatto: true } });
  const s = (await chiedi('/api/tutto')).json;
  assert.deepEqual([s.nome, s.persona, s.accento, s.aspetto.home.composta], ['Orsa', 'Marta', '#0369a1', true]);
  assert.deepEqual([config.nome, config.persona, config.base.nome], ['Orsa', 'Marta', 'Assistente'], 'chi usa la configurazione vede il nome scelto');

  // un valore sbagliato: 400 con la frase che dice cosa correggere, e le scelte restano quelle di prima
  const sbagliati = [
    [{ tema: 'toString' }, /Il tema può essere «scuro» oppure «chiaro»/],
    [{ tema: 'constructor', assistente: 'Altro' }, /Il tema può essere/],
    [{ accento: '#ff0000' }, /Il colore può essere uno di questi: verde, turchese/],
    [{ assistente: '<b>Orsa</b>' }, /Un nome può avere lettere/],
    [{ persona: 'x'.repeat(31) }, /al massimo 30 caratteri/],
    [{ home: { riquadri: [{ tipo: 'frase', misura: 'enorme' }] } }, /colonna, riga, larghezza e altezza/],
    [{ home: { riquadri: [{ tipo: 'chat', colonna: 1, riga: 1, larghezza: 1, altezza: 1 }] } }, /non può essere più piccolo/],
    [{ home: { riquadri: [{ tipo: 'rete', colonna: 4, riga: 1, larghezza: 2, altezza: 1 }] } }, /esce dalla griglia/],
    [{ home: { riquadri: [{ tipo: 'rete', colonna: 1, riga: 1, larghezza: 2, altezza: 2 }, { tipo: 'fonti', colonna: 2, riga: 2, larghezza: 1, altezza: 1 }] } }, /stessa casella/],
    [{ home: { riquadri: [{ tipo: 'frase', misura: 'largo' }, { tipo: 'frase', misura: 'alto' }] } }, /una volta sola/],
    [{ home: { riquadri: [{ tipo: '__proto__', misura: 'largo' }] } }, /Uno dei riquadri non lo conosco/],
    [{ home: { riquadri: Array.from({ length: 17 }, () => ({ tipo: 'frase', misura: 'piccolo' })) } }, /al massimo 16 riquadri/],
    [{ icona: { forma: 'stella-cadente' } }, /La forma può essere una di queste/],
    [{ icona: { immagine: 'data:image/svg+xml;base64,PHN2Zz4=' } }, /L'immagine deve essere un PNG, un WebP o un JPEG/],
    [{ segreto: 1 }, /Non conosco la scelta «segreto»/],
    [[1, 2], /non è un JSON valido/],
  ];
  for (const [corpo, frase] of sbagliati) {
    const no = await manda(corpo);
    assert.equal(no.codice, 400, JSON.stringify(corpo).slice(0, 80));
    assert.match(no.json.errore, frase, JSON.stringify(corpo).slice(0, 80));
  }
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), salvate);
  assert.equal(config.nome, 'Orsa');

  // un nome vuoto torna al nome di base; i cambi si sommano a quelli di prima
  await manda({ assistente: '' });
  const dopo = (await chiedi('/api/tutto')).json;
  assert.deepEqual([dopo.nome, dopo.aspetto.sceltoNome, dopo.aspetto.tema], ['Assistente', false, 'chiaro']);
});

test('l\'icona del Desktop: solo se l\'installabile l\'ha messa, solo un PNG quadrato, controllata prima di salvare', async (t) => {
  const { chiedi, config } = await accendi(t, { ritocca: (c) => ({ ...c, icona: path.join(path.dirname(c.cartellaDati), 'icona', 'assistente.ico') }) });
  const manda = (corpo) => chiedi('/api/aspetto', { metodo: 'POST', corpo });
  assert.equal((await chiedi('/api/tutto')).json.aspetto.desktop, true);
  const png = pngFinto(64);
  const r = await manda({ icona: { forma: 'anello' }, ico: `data:image/png;base64,${png.toString('base64')}` });
  assert.equal(r.codice, 200);
  assert.equal(r.json.desktop, true);
  const ico = fs.readFileSync(config.icona);
  assert.deepEqual([...ico.subarray(0, 8)], [0, 0, 1, 0, 1, 0, 64, 64], 'una testa .ico con un\'immagine 64×64');
  assert.ok(ico.subarray(22).equals(png), 'dentro c\'è il PNG così com\'è');
  assert.equal(fs.existsSync(`${config.icona}.nuova`), false);

  // un'icona che non va: 400, e né l'icona né le altre scelte cambiano
  for (const [cattiva, frase] of [['data:image/png;base64,AAAA', /deve essere un PNG/], ['data:image/jpeg;base64,AAAA', /deve essere un PNG/], [12, /deve essere un PNG/],
    [`data:image/png;base64,${Buffer.concat([pngFinto(64).subarray(0, 16), Buffer.from([0, 0, 0, 64, 0, 0, 0, 32])]).toString('base64')}`, /quadrata/],
    [`data:image/png;base64,${pngFinto(512).toString('base64')}`, /da 16 a 256 pixel/]]) {
    const no = await manda({ tema: 'chiaro', ico: cattiva });
    assert.equal(no.codice, 400, String(cattiva).slice(0, 40));
    assert.match(no.json.errore, frase);
  }
  assert.equal((await chiedi('/api/tutto')).json.aspetto.tema, 'scuro');
  assert.ok(fs.readFileSync(config.icona).equals(ico));
});

test('senza installabile l\'icona mandata dalla pagina non si scrive da nessuna parte', async (t) => {
  const { chiedi, config } = await accendi(t);
  const r = await chiedi('/api/aspetto', { metodo: 'POST', corpo: { icona: { forma: 'rombo' }, ico: 'data:image/png;base64,AAAA' } });
  assert.equal(r.codice, 200);
  assert.equal(r.json.desktop, false);
  assert.equal(config.icona, null);
  assert.deepEqual(fs.readdirSync(config.cartellaDati).filter((f) => f.endsWith('.ico')), []);
});

test('la scheda di una persona: trovata, non trovata, SBK che non risponde', async (t) => {
  const { chiedi, sbk } = await accendi(t);
  const r = await chiedi('/api/persona?nome=giulia%20conti');
  assert.equal(r.codice, 200);
  assert.equal(r.json.persona.nome, 'Giulia Conti');
  assert.equal(r.json.persona.storia.ruoli.length, 2);
  assert.equal(r.json.collegati.bozze.length, 1);
  assert.deepEqual(r.json.collegati.riunioni, ['evt_globex']);
  assert.ok(r.json.collegati.task.includes('task_mail1'));

  // la seconda richiesta non richiama SBK
  const chiamate = sbk.chiamate.length;
  await chiedi('/api/persona?nome=Giulia%20Conti');
  assert.equal(sbk.chiamate.length, chiamate);

  const manca = await chiedi('/api/persona?nome=Nessuno');
  assert.equal(manca.codice, 404);
  assert.match(manca.json.errore, /non conosce nessuno/);
  assert.equal((await chiedi('/api/persona')).codice, 400);
  assert.equal((await chiedi(`/api/persona?nome=${'x'.repeat(300)}`)).codice, 400);

  sbk.rotto = 'non-raggiungibile';
  assert.equal((await chiedi('/api/persona?nome=Paolo%20Riva%20Nuovo')).codice, 503);
});

test('un messaggio della chat diventa una riga «tu» e un ordine, e sveglia l\'esecutore', async (t) => {
  const { chiedi, dati, svegliato } = await accendi(t);
  const r = await chiedi('/api/messaggio', { metodo: 'POST', corpo: { testo: '  chi è Mario Rossi?  ' } });
  assert.equal(r.codice, 200);
  assert.equal(r.json.ok, true);
  const [ordine] = dati.ordiniNuovi();
  assert.equal(ordine.id, r.json.ordine);
  assert.equal(ordine.testo, 'chi è Mario Rossi?');
  const ultimo = dati.chat().at(-1);
  assert.deepEqual([ultimo.da, ultimo.testo, ultimo.ordine], ['tu', 'chi è Mario Rossi?', ordine.id]);
  assert.equal(svegliato(), 1);
  assert.equal((await chiedi('/api/tutto')).json.ordini.aperti, 1);

  assert.equal((await chiedi('/api/messaggio', { metodo: 'POST', corpo: { testo: '' } })).codice, 400);
  assert.equal((await chiedi('/api/messaggio', { metodo: 'POST', corpo: { testo: 'x'.repeat(2001) } })).codice, 400);
  assert.equal((await chiedi('/api/messaggio', { metodo: 'POST', corpo: { testo: 42 } })).codice, 400);
});

test('il Sì a una domanda la chiude subito, scrive l\'ordine, e non si può rispondere due volte', async (t) => {
  const { chiedi, dati } = await accendi(t);
  const id = dati.leggiDecisioni()[0].id;
  assert.equal((await chiedi('/api/decisione', { metodo: 'POST', corpo: { id, risposta: 'forse' } })).codice, 400);
  assert.equal((await chiedi('/api/decisione', { metodo: 'POST', corpo: { id: 'dec_nonesiste', risposta: 'si' } })).codice, 404);

  const r = await chiedi('/api/decisione', { metodo: 'POST', corpo: { id, risposta: 'si' } });
  assert.equal(r.codice, 200);
  assert.equal(dati.leggiDecisioni()[0].stato, 'si');
  assert.deepEqual(dati.ordiniNuovi().map((o) => o.decisione), [{ id, risposta: 'si' }]);
  assert.match(dati.chat().at(-1).testo, /^Sì · Chiara Fontana si sta raffreddando/);
  assert.equal((await chiedi('/api/tutto')).json.decisioni.length, 0);
  // il task collegato dice subito che la bozza è in preparazione
  assert.equal(dati.leggiTask().find((x) => x.id === 'task_recon').stato, 'in corso');

  assert.equal((await chiedi('/api/decisione', { metodo: 'POST', corpo: { id, risposta: 'no' } })).codice, 409);
  assert.equal(dati.ordiniNuovi().length, 1);
});

test('le azioni sulle bozze e sui task aggiornano subito l\'elenco dei task', async (t) => {
  const { chiedi, dati } = await accendi(t);
  const bozza = dati.leggiBozze()[0];
  const salva = await chiedi('/api/bozza', { metodo: 'POST', corpo: { id: bozza.id, azione: 'salva', testo: 'Hi Giulia, my own words.' } });
  assert.equal(salva.codice, 200);
  assert.equal(dati.leggiBozze()[0].modificata, true);
  assert.match(dati.leggiTask().find((x) => x.id === 'task_mail1').punto.testo, /ritoccata da te/);

  assert.equal((await chiedi('/api/bozza', { metodo: 'POST', corpo: { id: bozza.id, azione: 'inviata' } })).codice, 200);
  assert.equal(dati.leggiTask().find((x) => x.id === 'task_mail1').stato, 'fatto');
  const tutto = (await chiedi('/api/tutto')).json;
  assert.equal(tutto.bozze.at(-1).id, bozza.id, 'le bozze chiuse vanno dopo quelle pronte');
  assert.equal(tutto.bozze.at(-1).stato, 'inviata');

  assert.equal((await chiedi('/api/bozza', { metodo: 'POST', corpo: { id: bozza.id, azione: 'spedisci' } })).codice, 400);
  assert.equal((await chiedi('/api/bozza', { metodo: 'POST', corpo: { id: 'bozza_nonesiste', azione: 'scarta' } })).codice, 404);

  assert.equal((await chiedi('/api/task', { metodo: 'POST', corpo: { id: 'task_merge', azione: 'fatto' } })).codice, 200);
  assert.equal(dati.leggiTask().find((x) => x.id === 'task_merge').stato, 'fatto');
  assert.equal((await chiedi('/api/task', { metodo: 'POST', corpo: { id: 'task_merge', azione: 'riapri' } })).codice, 200);
  assert.equal(dati.leggiTask().find((x) => x.id === 'task_merge').stato, 'da fare');
  assert.equal((await chiedi('/api/task', { metodo: 'POST', corpo: { id: 'task_merge', azione: 'cancella' } })).codice, 400);
  assert.equal((await chiedi('/api/task', { metodo: 'POST', corpo: { id: 'task_nonesiste', azione: 'fatto' } })).codice, 404);
});

test('«fai un giro adesso» scrive un ordine solo, anche premendo più volte', async (t) => {
  const { chiedi, dati, svegliato } = await accendi(t, { conGiro: false });
  assert.equal((await chiedi('/api/giro', { metodo: 'POST', corpo: {} })).codice, 200);
  assert.equal((await chiedi('/api/giro', { metodo: 'POST', corpo: {} })).codice, 200);
  assert.deepEqual(dati.ordiniNuovi().map((o) => o.tipo), ['giro']);
  assert.equal(svegliato(), 2);
});

// Le fonti per le prove del collegamento guidato. I programmi non esistono apposta: anche se per sbaglio partisse
// il lanciatore vero, non si aprirebbe niente.
const FONTI_GUIDATE = [
  { id: 'codice', nome: 'GitHub', tipo: 'comando', comando: ['programma-di-prova-che-non-esiste', 'auth', 'status'], avvia: ['programma-di-prova-che-non-esiste', 'auth', 'login', '--web'] },
  { id: 'log', nome: 'Log', tipo: 'comando', comando: ['programma-di-prova-che-non-esiste', 'sts'] },
  { id: 'posta', nome: 'Posta', tipo: 'cervello', voce: 'posta' },
  { id: 'sbk', nome: 'SBK', tipo: 'sbk' },
  { id: 'esempio', nome: 'Esempio', tipo: 'fisso', stato: 'collegata' },
];

function terminaleFinto() {
  const aperti = [];
  const apriTerminale = async ({ comando, titolo }) => {
    aperti.push({ comando, titolo });
    return { comando: comando.join(' ') };
  };
  return { apriTerminale, aperti };
}

test('il clic su una fonte: «Avvia il collegamento» apre il login della configurazione, mai uno mandato dalla pagina', async (t) => {
  const finto = terminaleFinto();
  const { chiedi, orologio } = await accendi(t, { conGiro: false, extra: { fonti: { elenco: FONTI_GUIDATE } }, collegamento: { apriTerminale: finto.apriTerminale } });
  const fonte = (corpo) => chiedi('/api/fonte', { metodo: 'POST', corpo });

  // la pagina prova a mandare un comando suo: si ignora, parte quello della configurazione
  const aperta = await fonte({ id: 'codice', azione: 'avvia', comando: ['calc.exe'], avvia: ['calc.exe'] });
  assert.equal(aperta.codice, 200);
  assert.match(aperta.json.messaggio, /Si è aperta una finestra con «programma-di-prova-che-non-esiste auth login --web»: finisci lì il login/);
  assert.deepEqual(finto.aperti, [{ comando: ['programma-di-prova-che-non-esiste', 'auth', 'login', '--web'], titolo: 'Assistente - GitHub' }], 'il nome dell\'assistente nel titolo della finestra');

  // un secondo clic subito dopo non apre una seconda finestra; dopo 15 secondi sì
  assert.equal((await fonte({ id: 'codice', azione: 'avvia' })).codice, 429);
  orologio.avanti(0.5);
  assert.equal((await fonte({ id: 'codice', azione: 'avvia' })).codice, 200);
  assert.equal(finto.aperti.length, 2);

  // senza comando di collegamento, con un id che non c'è, con un'azione strana: niente
  assert.equal((await fonte({ id: 'log', azione: 'avvia' })).codice, 409);
  assert.equal((await fonte({ id: 'non-c-e', azione: 'avvia' })).codice, 404);
  assert.equal((await fonte({ id: ['codice'], azione: 'avvia' })).codice, 404);
  assert.equal((await fonte({ id: 'codice', azione: 'cancella' })).codice, 400);
  assert.equal(finto.aperti.length, 2);

  // senza token o da un altro sito non si apre niente
  assert.equal((await chiedi('/api/fonte', { metodo: 'POST', corpo: { id: 'codice', azione: 'avvia' }, senza: ['X-Jarvis-Token'] })).codice, 403);
  assert.equal((await chiedi('/api/fonte', { metodo: 'POST', corpo: { id: 'codice', azione: 'avvia' }, intestazioni: { Origin: 'https://sito-cattivo.example' } })).codice, 403);
  assert.equal(finto.aperti.length, 2);
});

test('il clic su una fonte: se la finestra non si apre lo dice, e si può riprovare subito', async (t) => {
  let volte = 0;
  const apriTerminale = async () => {
    volte += 1;
    throw new ErroreJarvis('Su questo computer non trovo il programma «gh»: installalo, poi riprova.', { http: 409 });
  };
  const { chiedi } = await accendi(t, { conGiro: false, extra: { fonti: { elenco: FONTI_GUIDATE } }, collegamento: { apriTerminale } });
  const prima = await chiedi('/api/fonte', { metodo: 'POST', corpo: { id: 'codice', azione: 'avvia' } });
  assert.deepEqual([prima.codice, prima.json.errore], [409, 'Su questo computer non trovo il programma «gh»: installalo, poi riprova.']);
  assert.equal((await chiedi('/api/fonte', { metodo: 'POST', corpo: { id: 'codice', azione: 'avvia' } })).codice, 409);
  assert.equal(volte, 2, 'dopo un errore non si aspettano 15 secondi');
});

test('«Verifica adesso»: rifà il controllo, chiede al cervello di rileggere, fa partire un giro', async (t) => {
  const lanciati = [];
  const prove = { comando: async (comando) => (lanciati.push(comando.join(' ')), { stato: 'collegata', dettaglio: null }) };
  const { chiedi, dati, svegliato } = await accendi(t, { conGiro: false, extra: { fonti: { elenco: FONTI_GUIDATE } }, collegamento: { apriTerminale: terminaleFinto().apriTerminale, prove } });
  const verifica = (id) => chiedi('/api/fonte', { metodo: 'POST', corpo: { id, azione: 'verifica' } });

  const comando = await verifica('codice');
  assert.deepEqual([comando.codice, comando.json.stato, comando.json.messaggio], [200, 'collegata', 'GitHub: collegata.']);
  assert.deepEqual(lanciati, ['programma-di-prova-che-non-esiste auth status'], 'il controllo della configurazione, non il login');
  const tutto = await chiedi('/api/tutto');
  const codice = tutto.json.collegamenti.voci.find((v) => v.id === 'codice');
  assert.deepEqual([codice.stato, codice.avvia], ['collegata', 'programma-di-prova-che-non-esiste auth login --web']);

  // SBK: parte un giro
  assert.equal((await verifica('sbk')).codice, 200);
  assert.deepEqual(dati.ordiniNuovi().map((o) => o.tipo), ['giro']);
  assert.equal(svegliato(), 1);
  // un esempio non si verifica; le fonti del cervello in modalità esempio nemmeno
  assert.equal((await verifica('esempio')).codice, 409);
  assert.match((await verifica('posta')).json.errore, /solo in modalità vero/);
});

test('«Verifica adesso» su una fonte del cervello, in modalità vero: con il cervello spento lo dice, acceso gli chiede di rileggere', async (t) => {
  const { chiedi, dati, svegliato } = await accendi(t, {
    conGiro: false,
    extra: { fonti: { elenco: FONTI_GUIDATE } },
    collegamento: { apriTerminale: terminaleFinto().apriTerminale },
    ritocca: (c) => ({ ...c, modo: 'vero' }),
  });
  const verifica = () => chiedi('/api/fonte', { metodo: 'POST', corpo: { id: 'posta', azione: 'verifica' } });
  const spento = await verifica();
  assert.deepEqual([spento.codice, /cervello è spento/.test(spento.json.errore)], [409, true]);
  assert.equal(dati.ordiniPerCervello({ tutti: true }).length, 0);

  dati.scriviCervello(process.pid);
  t.after(() => dati.togliCervello(process.pid));
  assert.equal((await verifica()).codice, 200);
  assert.equal((await verifica()).codice, 200, 'premere due volte non fa due letture');
  assert.deepEqual(dati.ordiniPerCervello({ tutti: true }).map((o) => o.tipo), ['fonti']);
  assert.equal(svegliato(), 2);
});

test('la memoria di SBK vero nel pannello: l\'elenco delle persone, e la scheda completata con cerchia, canali e storia', async (t) => {
  const { chiedi, config, sbk } = await accendi(t, { conGiro: false, ritocca: (c) => ({ ...c, sbk: { ...c.sbk, contratto: 'cli' } }) });
  // la scheda come la dà `lookup` di SBK vero: senza cerchia, senza storia oltre all'ultimo thread
  sbk.persona = async () => schedaDaSbk({ found: true, name: 'Giulia Conti', person_id: 'person_g1', email: 'giulia.conti@globex.example', organization: 'Globex', score: 81.2, last_contact: '2026-03-10 08:00:00+00:00', source_count: 2 });
  // il riassunto che SBK scrive a ogni unione (persone inventate)
  const file = path.join(config.sbk.cartellaDati, 'exports', 'contacts-summary.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({
    generated: '2026-03-12T08:30:00+00:00',
    total_contacts: 2,
    nodes: [
      { email: 'giulia.conti@globex.example', name: 'Giulia Conti', domain: 'globex.example', score: 72, cal_events: 5, plugin_interactions: 12, source_count: 2, first_contact: '2025-06-01T08:00:00+00:00', last_contact: '2026-03-10T08:00:00+00:00' },
      { email: 'marco.ferri@globex.example', name: 'Marco Ferri', domain: 'globex.example', score: 20, plugin_interactions: 2, source_count: 1, first_contact: '2026-02-01T08:00:00+00:00', last_contact: '2026-02-20T08:00:00+00:00' },
    ],
    summary: { dormant_30d: 0, active_7d: 1 },
  }));
  // e quello che Jarvis gli ha dato
  aggiungiStorico({ config, adesso: new Date('2026-03-12T09:00:00Z'), json: { riunioni: [{ id: 'r1@cal.example', titolo: 'Globex term sheet', inizio: '2026-03-10T08:00:00Z', minuti: 30, partecipanti: [{ nome: 'Giulia Conti', email: 'giulia.conti@globex.example' }] }], messaggi: [], persone: [] } });

  const tutto = (await chiedi('/api/tutto')).json;
  assert.deepEqual([tutto.memoria.totale, tutto.memoria.attive7, tutto.memoria.persone.map((p) => `${p.nome} ${p.cerchia}`)], [2, 1, ['Giulia Conti inner', 'Marco Ferri active']]);

  const scheda = (await chiedi('/api/persona?nome=Giulia%20Conti')).json.persona;
  assert.deepEqual([scheda.nome, scheda.punteggio, scheda.storia.cerchia, scheda.primoContatto], ['Giulia Conti', 81.2, 'inner', '2025-06-01']);
  assert.deepEqual(scheda.conteggi.map((c) => `${c.etichetta} ${c.numero}`), ['Calendario 5', 'Dall\'assistente 12', 'Sorgenti 2']);
  assert.deepEqual(scheda.storia.contatti.map((c) => [c.quando, c.fonte, c.titolo]), [['2026-03-10', 'riunione', 'Globex term sheet']]);
  assert.equal(scheda.storia.settimane.length, 18);
});

test('con il sostituto (modalità esempio) la scheda resta quella del sostituto: niente si mescola', async (t) => {
  const { chiedi, sbk } = await accendi(t, { conGiro: false });
  const scheda = (await chiedi('/api/persona?nome=Giulia%20Conti')).json.persona;
  assert.deepEqual(scheda, JSON.parse(JSON.stringify(await sbk.persona('Giulia Conti'))));
  assert.equal(scheda.primoContatto, undefined);
});

test('una seconda copia sulla stessa porta non parte e non tocca il token', async (t) => {
  const { config, dati, sbk, server } = await accendi(t, { conGiro: false });
  await assert.rejects(
    () => avviaServer({ config: { ...config, porta: server.porta }, dati, sbk }),
    (e) => /già occupata/.test(e.message),
  );
  assert.equal(dati.leggiOCreaToken(), server.token);
});

test('la scheda porta quello che SBK ha estratto su di lei (la sua conoscenza), letto dai suoi file e non copiato nei dati di Jarvis', async (t) => {
  const { chiedi, config, dati } = await accendi(t, { conGiro: false });
  // la cartella dati di SBK con la conoscenza del sostituto: persone inventate, nella forma di SBK vero
  preparaSostituto({ dati: config.sbk.cartellaDati, adesso: '2026-03-12T10:00:00Z' });
  const scheda = (await chiedi('/api/persona?nome=Giulia%20Conti')).json.persona;
  assert.deepEqual([scheda.conoscenza.nome, scheda.conoscenza.aziende.map((a) => a.valore), scheda.conoscenza.email], ['Giulia Conti', ['Globex'], ['giulia.conti@globex.example']]);
  assert.deepEqual(scheda.conoscenza.canali.map((c) => c.chiave), ['email', 'riunioni']);
  assert.ok(scheda.conoscenza.aggiornata);
  assert.equal(JSON.stringify(dati.leggiPersone()).includes('conoscenza'), false, 'nei dati di Jarvis la scheda resta senza');
});

test('la rete di SBK: il riassunto per la vista «Rete» in /api/tutto e, nella scheda, chi può presentartela', async (t) => {
  const { chiedi, config, dati } = await accendi(t, { conGiro: false });
  preparaSostituto({ dati: config.sbk.cartellaDati, adesso: '2026-03-12T10:00:00Z' });
  const tutto = (await chiedi('/api/tutto')).json;
  assert.deepEqual([tutto.rete.persone, tutto.rete.conProprietario, tutto.rete.soloTramite.totale], [16, true, 3]);
  assert.ok(tutto.rete.elencoGruppi.length >= 3 && tutto.rete.ponti.length >= 1);
  assert.equal(tutto.rete.soloTramite.persone.length, 3);
  // chi conosci già: nessuna presentazione da proporre (le strade sono provate in rete.test.mjs e nel browser)
  const giulia = (await chiedi('/api/persona?nome=Giulia%20Conti')).json.persona;
  assert.equal(giulia.presentazioni.diretta, true);
  assert.equal(JSON.stringify(dati.leggiPersone()).includes('presentazioni'), false, 'nei dati di Jarvis la scheda resta senza');
  // nelle riunioni di Oggi: chi c'è, con quello che SBK ne sa (i casi sono provati in riunioni-sbk.test.mjs)
  dati.salvaRiunioni([{ id: 'r_prova', titolo: 'Riunione di prova', inizio: '2026-03-12T10:00:00.000Z', minuti: 30, argomento: null, link: null, partecipanti: [
    { nome: 'Giulia Conti', email: 'giulia.conti@globex.example' },
    { nome: 'Emma Clarke', email: 'emma.clarke@globex.example' },
    { nome: 'Ada Nuova', email: 'ada.nuova@altrove.example' },
  ] }]);
  const conRiunione = (await chiedi('/api/tutto')).json;
  assert.deepEqual(conRiunione.riunioni[0].sbk.persone.map((p) => [p.nome, p.come, p.tramite?.nome ?? null]),
    [['Giulia Conti', 'diretta', null], ['Emma Clarke', 'diretta', null], ['Ada Nuova', 'nuova', null]]);
  // Emma nella rete si raggiunge solo attraverso altri, ma la memoria del sostituto ha i vostri contatti: la conosci
  assert.deepEqual(conRiunione.riunioni[0].sbk.conti, { diretta: 2, tramite: 0, nota: 0, nuova: 1 });
  // gli avvisi di SBK: l'impegno del sostituto che scade oggi; con il sostituto niente preparazione, dati vecchi, disco
  assert.deepEqual(conRiunione.avvisi.map((a) => [a.chiave, a.grave]), [['impegni', false]]);
  assert.match(conRiunione.avvisi[0].testo, /^Giulia Conti, «[^»]+» entro oggi; Mario Rossi, «[^»]+» entro oggi; Mario Rossi, «[^»]+» entro domani\.$/);
  // senza il riassunto del giorno (qui il giro non è partito): il mattino secondo SBK, con chi è nuovo per te
  assert.equal(conRiunione.giorno, null);
  assert.deepEqual(conRiunione.mattino.voci.map((v) => v.chiave).slice(0, 1), ['riunioni']);
  assert.match(conRiunione.mattino.voci[0].testo, /^1 riunione oggi, alle \d\d:\d\d \(«Riunione di prova»\)\. Nuova per te: Ada Nuova\.$/);
  // il riassunto di ieri resta in giorno.json finché il cervello non scrive quello nuovo: il mattino resta
  dati.salvaGiorno({ data: '2026-03-11', sintesi: 'Yesterday.', sezioni: [] });
  const conIeri = (await chiedi('/api/tutto')).json;
  assert.deepEqual([conIeri.giorno.data, conIeri.mattino?.voci[0].chiave], ['2026-03-11', 'riunioni']);
  dati.salvaGiorno({ data: '2026-03-12', sintesi: 'Today.', sezioni: [] });
  assert.equal((await chiedi('/api/tutto')).json.mattino, null, 'con il riassunto di oggi il mattino non serve');
  assert.equal(JSON.stringify(dati.leggiRiunioni()).includes('"sbk"'), false, 'nei dati di Jarvis le riunioni restano senza');
});
