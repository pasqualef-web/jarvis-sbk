// Prove della cassaforte delle credenziali (lib/cassaforte.mjs): nel file delle fonti collegate la chiave di Slack, la
// password per le app e l'indirizzo segreto del calendario non stanno mai in chiaro (su Windows), il pannello le riapre
// e le usa, un file in chiaro di prima si cifra alla prima lettura, un sigillo che non si apre non fa perdere niente.
// Quasi tutte con una cassaforte finta; l'ultima con DPAPI vero di Windows (avviatore compilato al volo e PowerShell).
//
// Persone e chiavi sono INVENTATE; Slack e il calendario sono `fetch` finti: nessuna richiesta esce dal computer.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { ENTROPIA, apri, cassaforte, dpapi, sigilla, usaCassaforte } from '../lib/cassaforte.mjs';
import { creaLettoreDiretto, ioDalleDirette, provaDiretta, scollegaDiretta, statoDirette } from '../lib/collega/dirette.mjs';
import { RADICE } from '../lib/config.mjs';
import { apriDati } from '../lib/dati.mjs';
import { ErroreJarvis } from '../lib/errori.mjs';
import { cartellaTemporanea, configDiProva } from './aiuti.mjs';
import { cassaforteFinta } from './finti/cassaforte-finta.mjs';
import { INDIRIZZO, PEZZO_CAL, TOKEN, fetchFinto } from './finti/dirette-finte.mjs';

const ADESSO = new Date('2026-03-12T09:00:00Z');
const orologio = () => new Date(ADESSO);
const PASSWORD = 'password-per-le-app-di-prova-segreta';
const POSTA = { server: 'imap.posta.example', porta: 993, utente: 'anna.verdi@studio.example', password: PASSWORD };
const IN_CHIARO = [TOKEN, 'xoxp-', PASSWORD, PEZZO_CAL, INDIRIZZO];

function prepara(t) {
  const cartella = cartellaTemporanea(t, 'jarvis-cassaforte-');
  const config = configDiProva(cartella);
  const dati = apriDati(config.cartellaDati, { orologio });
  return { config, dati, cartellaDati: config.cartellaDati, file: path.join(config.cartellaDati, 'collegate.json') };
}

const nelFile = (file) => fs.readFileSync(file, 'utf8');
const senzaSegreti = (testo) => IN_CHIARO.every((s) => !testo.includes(s));

test.afterEach(() => usaCassaforte(undefined));

test('collegate: nel file le credenziali sono cifrate, il pannello le riapre e le usa per leggere', async (t) => {
  const finta = cassaforteFinta();
  usaCassaforte(finta);
  const { config, dati, cartellaDati, file } = prepara(t);
  const slack = fetchFinto({ adesso: ADESSO });
  await provaDiretta({ cartellaDati, id: 'slack', campi: { token: TOKEN }, adesso: ADESSO, prove: slack.prove });
  await provaDiretta({ cartellaDati, id: 'calendario', campi: { indirizzo: INDIRIZZO }, adesso: ADESSO, prove: slack.prove });

  const salvato = JSON.parse(nelFile(file));
  assert.match(salvato.slack.credenziali, /^finta1:/);
  assert.match(salvato.calendario.credenziali, /^finta1:/);
  assert.ok(senzaSegreti(nelFile(file)), 'nel file niente chiave e niente indirizzo segreto in chiaro');
  assert.equal(salvato.slack.chi, 'anna su Studio Esempio', 'il resto (con chi, quando) si legge come prima');

  // il pannello le usa: Slack finto risponde solo alla chiave giusta, il calendario solo all'indirizzo giusto
  const lettore = creaLettoreDiretto({ config, dati, orologio, prove: slack.prove });
  assert.equal((await lettore.leggi('slack')).ok, true);
  assert.equal((await lettore.leggi('calendario')).ok, true);
  await lettore.ferma();
  assert.ok(senzaSegreti(nelFile(file)), 'anche dopo le letture, che riscrivono il file');
  const stato = statoDirette(cartellaDati);
  assert.deepEqual([stato.slack.collegata, stato.slack.errore, stato.calendario.collegata, stato.calendario.errore], [true, null, true, null]);
  assert.ok(senzaSegreti(JSON.stringify(stato)));
  // si cifra una volta per credenziale: le letture riscrivono il file senza chiamare di nuovo la cassaforte
  assert.equal(finta.conti.cifra, 2);
});

test('un file in chiaro di una versione di prima si cifra alla prima lettura, e le fonti restano collegate', (t) => {
  const finta = cassaforteFinta();
  usaCassaforte(finta);
  const { cartellaDati, file } = prepara(t);
  fs.mkdirSync(cartellaDati, { recursive: true });
  const prima = {
    slack: { credenziali: { token: TOKEN }, chi: 'anna su Studio Esempio', dal: ADESSO.toISOString(), letta: null, lettura: null, errore: null, conti: null, attese: [], io: { email: '', nome: '' } },
    posta: { credenziali: POSTA, chi: POSTA.utente, dal: ADESSO.toISOString(), letta: null, lettura: null, errore: null, conti: null, io: { email: POSTA.utente, nome: '' } },
    calendario: { credenziali: { indirizzo: INDIRIZZO }, chi: 'Lavoro', dal: ADESSO.toISOString(), letta: null, lettura: null, errore: null, conti: null },
  };
  fs.writeFileSync(file, JSON.stringify(prima, null, 2));

  const stato = statoDirette(cartellaDati);
  assert.deepEqual(Object.values(stato).map((s) => s.collegata), [true, true, true]);
  const dopo = JSON.parse(nelFile(file));
  for (const id of ['slack', 'posta', 'calendario']) assert.match(dopo[id].credenziali, /^finta1:/, id);
  assert.ok(senzaSegreti(nelFile(file)), 'convertito: niente più in chiaro, nemmeno la password');
  assert.equal(dopo.posta.chi, POSTA.utente, 'il resto non cambia');
  // l'utente della posta si legge ancora (decifrato), per sapere chi sei
  assert.deepEqual(ioDalleDirette(cartellaDati, { persona: 'Tu' }).email, [POSTA.utente]);
  // una seconda lettura non riscrive e non cifra di nuovo
  const cifrate = finta.conti.cifra;
  const testo = nelFile(file);
  statoDirette(cartellaDati);
  assert.equal(nelFile(file), testo);
  assert.equal(finta.conti.cifra, cifrate);
});

test('un sigillo che non si apre: la fonte resta, dice cosa fare, non si legge; le altre si salvano senza perderla', async (t) => {
  usaCassaforte(cassaforteFinta());
  const { config, dati, cartellaDati, file } = prepara(t);
  const slack = fetchFinto({ adesso: ADESSO });
  await provaDiretta({ cartellaDati, id: 'slack', campi: { token: TOKEN }, adesso: ADESSO, prove: slack.prove });
  const sigilloSlack = JSON.parse(nelFile(file)).slack.credenziali;

  // un'altra cassaforte (come un altro utente di Windows, o un guasto): quel sigillo non si apre
  const altra = cassaforteFinta();
  altra.stato.nonApre = true;
  usaCassaforte(altra);
  const stato = statoDirette(cartellaDati).slack;
  assert.equal(stato.collegata, true);
  assert.match(stato.errore, /Non riesco ad aprire le credenziali salvate[\s\S]*scollega e collega di nuovo/);
  const lettore = creaLettoreDiretto({ config, dati, orologio, prove: slack.prove });
  assert.throws(() => lettore.leggi('slack'), (e) => e instanceof ErroreJarvis && e.http === 409 && /Non riesco ad aprire/.test(e.message));
  // collegare il calendario riscrive il file: il sigillo di Slack resta com'era
  await provaDiretta({ cartellaDati, id: 'calendario', campi: { indirizzo: INDIRIZZO }, adesso: ADESSO, prove: slack.prove });
  assert.equal(JSON.parse(nelFile(file)).slack.credenziali, sigilloSlack);
  assert.equal(JSON.parse(nelFile(file)).slack.chiusa, undefined, 'il segno «chiusa» non si salva');
  // tornata la cassaforte giusta, si riapre da sola
  usaCassaforte(cassaforteFinta());
  assert.equal(statoDirette(cartellaDati).slack.errore, null);
  // e scollegare la toglie
  usaCassaforte(altra);
  await scollegaDiretta({ cartellaDati, id: 'slack' });
  assert.equal(JSON.parse(nelFile(file)).slack, undefined);
  await lettore.ferma();
});

test('se la cifratura non riesce non si salva niente, nemmeno in chiaro', async (t) => {
  const rotta = cassaforteFinta();
  rotta.stato.rotta = true;
  usaCassaforte(rotta);
  const { cartellaDati, file } = prepara(t);
  const slack = fetchFinto({ adesso: ADESSO });
  await assert.rejects(
    () => provaDiretta({ cartellaDati, id: 'slack', campi: { token: TOKEN }, adesso: ADESSO, prove: slack.prove }),
    (e) => e instanceof ErroreJarvis && /Non riesco a proteggere le credenziali[\s\S]*non le salvo/.test(e.message) && !e.message.includes(TOKEN),
  );
  assert.equal(fs.existsSync(file), false);
});

test('senza cassaforte (Mac e Linux): il file resta in chiaro, leggibile solo dal proprietario', async (t) => {
  usaCassaforte(null);
  const { cartellaDati, file } = prepara(t);
  const slack = fetchFinto({ adesso: ADESSO });
  await provaDiretta({ cartellaDati, id: 'slack', campi: { token: TOKEN }, adesso: ADESSO, prove: slack.prove });
  assert.deepEqual(JSON.parse(nelFile(file)).slack.credenziali, { token: TOKEN });
  assert.equal(sigilla('x'), null);
  if (process.platform !== 'win32') assert.equal(fs.statSync(file).mode & 0o777, 0o600);
});

test('la cassaforte di questo computer: DPAPI su Windows, nessuna altrove; l\'avviatore usa la stessa entropia', () => {
  usaCassaforte(undefined);
  const c = cassaforte();
  if (process.platform === 'win32') assert.equal(c.nome, 'dpapi-powershell', 'nel kit da terminale non c\'è l\'avviatore accanto: PowerShell');
  else assert.equal(c, null);
  const avviatore = fs.readFileSync(path.join(RADICE, 'windows', 'Avviatore.cs'), 'utf8');
  assert.ok(avviatore.includes(`const string Entropia = "${ENTROPIA}";`));
  assert.match(avviatore, /if \(Opzione\(argomenti, "\/cifra"\)\) return Cassaforte\(true\);/);
  assert.match(fs.readFileSync(path.join(RADICE, 'windows', 'costruisci.ps1'), 'utf8'), /\/reference:System\.Security\.dll/);
});

const CSC = path.join(process.env.WINDIR ?? 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');
// l'avviatore si compila con le librerie di WebView2 (la finestra): le prende dalla cache che riempie costruisci.ps1
const VERSIONE_WV2 = fs.readFileSync(path.join(RADICE, 'windows', 'costruisci.ps1'), 'utf8').match(/^\$WebView2 = '([\d.]+)'$/m)?.[1];
const PACCHETTO_WV2 = path.join(RADICE, 'windows', 'cache', `microsoft.web.webview2.${VERSIONE_WV2}.nupkg`);

/** Compila l'avviatore come costruisci.ps1, in una cartella temporanea. */
function compilaAvviatore(cartella) {
  const zip = path.join(cartella, 'wv2.zip');
  fs.copyFileSync(PACCHETTO_WV2, zip);
  execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `Expand-Archive -LiteralPath '${zip}' -DestinationPath '${path.join(cartella, 'wv2')}'`], { stdio: 'pipe', windowsHide: true, timeout: 120000 });
  const lib = path.join(cartella, 'wv2', 'lib', 'net462');
  for (const f of ['Microsoft.Web.WebView2.Core.dll', 'Microsoft.Web.WebView2.WinForms.dll']) fs.copyFileSync(path.join(lib, f), path.join(cartella, f));
  const exe = path.join(cartella, 'AssistenteAI.exe');
  execFileSync(CSC, ['/nologo', '/target:winexe', '/platform:x64', '/optimize+', '/reference:System.Security.dll', '/reference:System.Windows.Forms.dll', '/reference:System.Drawing.dll',
    `/reference:${path.join(cartella, 'Microsoft.Web.WebView2.Core.dll')}`, `/reference:${path.join(cartella, 'Microsoft.Web.WebView2.WinForms.dll')}`,
    `/out:${exe}`, path.join(RADICE, 'windows', 'Avviatore.cs'), path.join(RADICE, 'windows', 'Finestra.cs')], { stdio: 'pipe', windowsHide: true, timeout: 60000 });
  return exe;
}

test('DPAPI vero di Windows: l\'avviatore e PowerShell si aprono i sigilli a vicenda; il file non ha segreti', { skip: (process.platform !== 'win32' || !fs.existsSync(CSC) || !fs.existsSync(PACCHETTO_WV2)) && 'solo su Windows, con il compilatore C# di Windows e la cache di costruisci.ps1 (WebView2)', timeout: 180000 }, async (t) => {
  const cartella = cartellaTemporanea(t, 'jarvis-dpapi-');
  const exe = compilaAvviatore(cartella);
  const avviatore = dpapi({ programma: exe });
  const ps = dpapi({ programma: null });
  const segreto = `{"token":"${TOKEN}","àè":"ü"}`;
  const s1 = avviatore.cifra(segreto);
  assert.match(s1, /^dpapi1:[A-Za-z0-9+/]+={0,2}$/);
  assert.ok(!s1.includes('xoxp') && s1 !== avviatore.cifra(segreto), 'cifrato, e ogni volta diverso');
  assert.equal(ps.decifra(s1), segreto);
  assert.equal(avviatore.decifra(ps.cifra(segreto)), segreto);
  assert.throws(() => avviatore.decifra('dpapi1:QUJDREVGR0hJSktMTU5PUA=='), 'un sigillo falso non si apre');

  // dall'inizio alla fine: collegato con l'avviatore, riaperto (come dopo un riavvio) con PowerShell
  usaCassaforte(avviatore);
  const { config, dati, cartellaDati, file } = prepara(t);
  const slack = fetchFinto({ adesso: ADESSO });
  await provaDiretta({ cartellaDati, id: 'slack', campi: { token: TOKEN }, adesso: ADESSO, prove: slack.prove });
  assert.match(JSON.parse(nelFile(file)).slack.credenziali, /^dpapi1:/);
  assert.ok(senzaSegreti(nelFile(file)));
  usaCassaforte(ps);
  assert.equal(apri(JSON.parse(nelFile(file)).slack.credenziali), JSON.stringify({ token: TOKEN }));
  const lettore = creaLettoreDiretto({ config, dati, orologio, prove: slack.prove });
  assert.equal((await lettore.leggi('slack', { settimane: 1 })).ok, true, 'il pannello la usa');
  await lettore.ferma();
});
