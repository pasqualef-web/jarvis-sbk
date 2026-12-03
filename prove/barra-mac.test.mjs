// La barra rapida provata davvero sul Mac (WV-197), senza mai mostrare niente sullo schermo: mac/Barra.swift si
// compila con il blocco della voce di mac/Avviatore.swift e con l'imbracatura prove/finti/barra-mac.swift, che
//   - prova le regole, la scelta su file e la scorciatoia nel sistema con RegisterEventHotKey, solo con ⌃⌥⇧⌘F19 e
//     ⌃⌥⇧⌘F18, tolte subito (la «pressione» è un evento di Carbon mandato alla stessa app, nessun tasto al sistema);
//   - apre la pagina /barra di un pannello di prova in un WebKit vero (la finestrella non si presenta mai), scrive un
//     messaggio, lo manda con Invio al cervello finto e aspetta la sua risposta nella barra, poi fotografa la vista in
//     un file; prova i ponti (solo la barra, solo le richieste previste) e Personalizza nella pagina grande.
// Solo su un Mac con il compilatore Swift. Con BARRA_FOTO=<file.png> la foto della barra si copia lì, per guardarla.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import { avvia } from '../avvia.mjs';
import { sessione } from '../cervello/sessione.mjs';
import { normalizzaConfig, RADICE } from '../lib/config.mjs';
import { cartellaTemporanea, sbkInMemoria } from './aiuti.mjs';

const eseguiFile = promisify(execFile);
const CLAUDE_FINTO = path.join(RADICE, 'prove', 'finti', 'claude-finto.mjs');

let swiftc = '';
if (process.platform === 'darwin') {
  try {
    swiftc = execFileSync('xcrun', ['--sdk', 'macosx', '--find', 'swiftc'], { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  } catch {
    swiftc = '';
  }
}
const senzaSwift = !swiftc && 'solo su un Mac con il compilatore Swift (xcode-select --install)';

/** L'imbracatura compilata una volta sola per le due prove. */
let compilata = null;
function imbracatura() {
  if (compilata) return compilata;
  const cartella = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-sbk-barra-mac-'));
  // serve a tutte e due le prove: si toglie quando il processo delle prove finisce
  process.on('exit', () => fs.rmSync(cartella, { recursive: true, force: true }));
  const avviatore = fs.readFileSync(path.join(RADICE, 'mac', 'Avviatore.swift'), 'utf8');
  const inizio = avviatore.indexOf('// ───────────────────────────── la voce: inizio');
  const fine = avviatore.indexOf('// ───────────────────────────── la voce: fine');
  assert.ok(inizio > 0 && fine > inizio, 'il blocco della voce c\'è');
  fs.writeFileSync(path.join(cartella, 'Voce.swift'), `import AppKit\nimport AVFoundation\nimport Speech\nimport WebKit\n\n${avviatore.slice(inizio, fine)}`);
  fs.copyFileSync(path.join(RADICE, 'mac', 'Barra.swift'), path.join(cartella, 'Barra.swift'));
  fs.copyFileSync(path.join(RADICE, 'prove', 'finti', 'barra-mac.swift'), path.join(cartella, 'main.swift'));
  const eseguibile = path.join(cartella, 'prova-barra');
  const arch = process.arch === 'arm64' ? 'arm64' : 'x86_64';
  compilata = eseguiFile('xcrun', ['--sdk', 'macosx', 'swiftc', '-target', `${arch}-apple-macos13.5`, '-o', eseguibile,
    ...['main.swift', 'Voce.swift', 'Barra.swift'].map((f) => path.join(cartella, f))], { timeout: 400000, maxBuffer: 8 * 1024 * 1024 })
    .then(() => eseguibile);
  return compilata;
}

/** Lancia l'imbracatura e legge la riga «RISULTATO {json}». */
async function lancia(eseguibile, argomenti, attesa) {
  let stdout = '';
  try {
    ({ stdout } = await eseguiFile(eseguibile, argomenti, { timeout: attesa, maxBuffer: 8 * 1024 * 1024, env: { PATH: '/usr/bin:/bin', HOME: process.env.HOME, TMPDIR: process.env.TMPDIR ?? '/tmp' } }));
  } catch (e) {
    stdout = e.stdout ?? '';
    if (!/^RISULTATO /m.test(stdout)) throw e;
  }
  const riga = stdout.split('\n').filter((r) => r.startsWith('RISULTATO ')).at(-1);
  assert.ok(riga, `l'imbracatura ha detto com'è andata:\n${stdout.slice(-2000)}`);
  return JSON.parse(riga.slice('RISULTATO '.length));
}

test('la scorciatoia nel sistema, provata: presa con RegisterEventHotKey, arriva solo alla barra, se il sistema dice di no resta quella di prima, spenta torna libera', { skip: senzaSwift, timeout: 600000 }, async (t) => {
  const eseguibile = await imbracatura();
  const casa = cartellaTemporanea(t, 'jarvis-sbk-barra-casa-');
  const r = await lancia(eseguibile, ['--modo', 'regole', '--casa', casa], 60000);
  assert.deepEqual(r.falliti, []);
  assert.equal(r.premute, 1);
  assert.equal(r.rifiutata, `rifiutata(${-9878})`);
  // le abbreviazioni del Mac si leggono (e basta): ⇧⌘2 non è fra quelle
  assert.equal(r.delSistema['⇧⌘2'], false);
  assert.equal(typeof r.delSistema['⌘Spazio'], 'boolean');
});

function configSuFile(cartella) {
  const grezzo = {
    pannello: { porta: 0 },
    cartellaDati: path.join(cartella, 'dati'),
    giro: { minuti: 5, minutiPrimaRiunione: 30, giorniSilenzio: 7 },
    sbk: { finto: true, comando: ['node', path.join(cartella, 'sbk-che-non-esiste.mjs')], cartellaDati: path.join(cartella, 'sbk-data'), tempoMassimoSecondi: 20 },
    taskManager: { tipo: 'nessuno' },
    cervello: { comando: ['node', CLAUDE_FINTO], argomenti: ['--permission-mode', 'acceptEdits'] },
  };
  const file = path.join(cartella, 'config.json');
  fs.writeFileSync(file, JSON.stringify(grezzo));
  return { file, config: normalizzaConfig(grezzo, cartella) };
}

test('la barra vera in un WebKit vero, mai mostrata: il messaggio va al cervello finto e la risposta torna nella barra; i ponti solo per lei; Personalizza cambia e spegne la scorciatoia', { skip: senzaSwift, timeout: 900000 }, async (t) => {
  const eseguibile = await imbracatura();
  const cartella = cartellaTemporanea(t, 'jarvis-sbk-barra-pagina-');
  const { config, file } = configSuFile(cartella);
  // la barra di questo assistente di prova è spenta: niente registrato all'accensione
  fs.mkdirSync(config.cartellaDati, { recursive: true });
  fs.writeFileSync(path.join(config.cartellaDati, 'barra.json'), JSON.stringify({ acceso: false, tasto: 'Digit2', modificatori: ['maiusc', 'cmd'] }));
  const acceso = await avvia({ config, scrivi: () => {}, sbk: sbkInMemoria(() => new Date()) });
  t.after(() => acceso.ferma());

  function chiedi(percorso, corpo) {
    const dato = corpo === undefined ? null : JSON.stringify(corpo);
    const intestazioni = { Host: `127.0.0.1:${acceso.porta}`, 'X-Jarvis-Token': acceso.token };
    if (dato !== null) Object.assign(intestazioni, { Origin: acceso.indirizzo, 'Content-Type': 'application/json' });
    return new Promise((resolve, reject) => {
      const r = http.request({ host: '127.0.0.1', port: acceso.porta, path: percorso, method: dato === null ? 'GET' : 'POST', headers: intestazioni }, (risposta) => {
        const pezzi = [];
        risposta.on('data', (p) => pezzi.push(p));
        risposta.on('end', () => resolve(JSON.parse(Buffer.concat(pezzi).toString('utf8'))));
      });
      r.on('error', reject);
      if (dato !== null) r.write(dato);
      r.end();
    });
  }
  // il benvenuto già chiuso, come per chi usa l'assistente da un po'
  assert.equal((await chiedi('/api/aspetto', { benvenuto: { chiuso: true } })).ok, true);

  // il cervello finto aspetta un ordine, lo prende, risponde, lo chiude ed esce
  const registro = path.join(cartella, 'registro.jsonl');
  const fine = sessione({ config, fileConfig: file, ambiente: { ...process.env, FINTO_CLAUDE_REGISTRO: registro, FINTO_CLAUDE_COPIONE: 'ordini' }, stdio: 'ignore' });

  const foto = path.join(cartella, 'barra.png');
  const r = await lancia(eseguibile, ['--modo', 'pagina', '--casa', cartella, '--porta', String(acceso.porta), '--foto', foto], 400000);
  if (process.env.BARRA_FOTO && fs.existsSync(foto)) fs.copyFileSync(foto, process.env.BARRA_FOTO);
  assert.deepEqual(r.falliti, [], JSON.stringify(r, null, 1).slice(0, 4000));
  assert.equal(await fine, 0, 'il cervello finto ha chiuso l\'ordine della barra');

  // la stessa chat della finestra grande: il messaggio della barra, la risposta del cervello
  const dopo = await chiedi('/api/tutto');
  const mio = dopo.chat.find((m) => m.da === 'tu' && m.testo === 'Che riunioni ho oggi? (prova della barra)');
  assert.ok(mio, 'il messaggio scritto nella barra è nella chat');
  assert.deepEqual(dopo.chat.filter((m) => m.ordine === mio.ordine).map((m) => `${m.da}: ${m.testo}`), [
    'tu: Che riunioni ho oggi? (prova della barra)',
    'jarvis: Ricevuto: ci penso io.',
    'jarvis: Sto leggendo cosa mi hai chiesto.',
    'jarvis: Fatto (cervello finto): ho letto «Che riunioni ho oggi? (prova della barra)».',
  ]);
  assert.match(r.risposta.testo, /Fatto \(cervello finto\): ho letto «Che riunioni ho oggi\? \(prova della barra\)»/);
  // la foto della barra, presa dalla vista
  assert.equal(r.foto, true);
  const png = fs.readFileSync(foto);
  assert.deepEqual([...png.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  assert.ok(png.length > 5000, `una foto vera (${png.length} byte)`);
  // Personalizza ha salvato la scelta della persona: ⌃⌥⇧⌘F19, poi spenta
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(config.cartellaDati, 'barra.json'), 'utf8')), { acceso: false, tasto: 'F19', modificatori: ['ctrl', 'opt', 'maiusc', 'cmd'] });
  assert.match(r.sezioneSpenta, /Spenta: la combinazione ⌃⌥⇧⌘F19 \(Ctrl\+Opzione\+Maiusc\+Cmd\+F19\) è libera per gli altri programmi/);
});
