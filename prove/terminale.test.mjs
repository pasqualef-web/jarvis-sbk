// Prove della finestra di terminale che apre il login ufficiale di una fonte («Avvia il collegamento»).
// Nessuna prova apre una finestra vera né lancia un login: al posto di `spawn` c'è sempre un lanciatore finto, che
// registra cosa sarebbe partito.

import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ErroreJarvis } from '../lib/errori.mjs';
import { apriTerminale, programmaPerTerminale, rigaTerminale, testoComando } from '../lib/terminale.mjs';

/** Un `spawn` finto: registra programma, argomenti e opzioni, e dice «partito» (oppure «errore»). */
function lanciatoreFinto({ fallisce = false } = {}) {
  const lanciati = [];
  const lancia = (programma, argomenti, opzioni) => {
    const figlio = new EventEmitter();
    figlio.unref = () => {
      figlio.staccato = true;
    };
    lanciati.push({ programma, argomenti, opzioni, figlio });
    setImmediate(() => figlio.emit(fallisce ? 'error' : 'spawn', fallisce ? new Error('ENOENT') : undefined));
    return figlio;
  };
  return { lancia, lanciati };
}

test('su Windows: una console nuova con il comando, poi la frase finale e «premi un tasto»', () => {
  const riga = rigaTerminale({
    programma: 'C:\\Program Files\\GitHub CLI\\gh.exe',
    argomenti: ['auth', 'login', '--web'],
    titolo: 'Jarvis SBK - GitHub "prova" & altro',
    sistema: 'win32',
  });
  assert.equal(riga.programma, 'cmd.exe');
  assert.equal(riga.verbatim, true);
  assert.deepEqual(riga.argomenti, [
    '/d /s /c "start "Jarvis SBK - GitHub prova altro" cmd.exe /d /s /c ""C:\\Program Files\\GitHub CLI\\gh.exe" auth login --web & echo. & echo Fatto? Torna nel pannello e premi Verifica adesso. & pause""',
  ]);
});

test('su Mac: Terminal con osascript, ogni pezzo fra apici', () => {
  const riga = rigaTerminale({ programma: '/opt/homebrew/bin/gh', argomenti: ['auth', 'login', '--web'], titolo: 'GitHub', sistema: 'darwin' });
  assert.equal(riga.programma, 'osascript');
  assert.equal(riga.verbatim, false);
  assert.deepEqual(riga.argomenti, [
    '-e', 'tell application "Terminal"',
    '-e', 'activate',
    '-e', 'do script "\'/opt/homebrew/bin/gh\' \'auth\' \'login\' \'--web\'; echo; echo \'Fatto? Torna nel pannello e premi Verifica adesso.\'"',
    '-e', 'end tell',
  ]);
  // altrove non si sa aprire una finestra
  assert.equal(rigaTerminale({ programma: '/usr/bin/gh', argomenti: ['auth'], sistema: 'linux' }), null);
});

test('nella riga del terminale non si infila un secondo comando', () => {
  const sbagliati = [
    { programma: 'gh.exe', argomenti: ['auth', 'login & calc'] },
    { programma: 'gh.exe', argomenti: ['"'] },
    { programma: 'gh.exe', argomenti: ['a|b'] },
    { programma: 'gh.exe', argomenti: ['%COMSPEC%'] },
    { programma: 'gh.exe', argomenti: ["'; open -a Calculator; '"] },
    { programma: 'gh.exe', argomenti: ['$(whoami)'] },
    { programma: 'gh.exe', argomenti: [''] },
    { programma: 'C:\\gh" & calc & "', argomenti: ['auth'] },
    { programma: "/tmp/gh'; rm -rf ~; '", argomenti: ['auth'] },
  ];
  for (const sistema of ['win32', 'darwin']) {
    for (const s of sbagliati) {
      assert.throws(() => rigaTerminale({ ...s, sistema }), ErroreJarvis, `${sistema}: ${JSON.stringify(s)}`);
    }
  }
});

test('aprire la finestra: parte staccata, senza leggere niente, e torna subito con il comando mostrato', async () => {
  const { lancia, lanciati } = lanciatoreFinto();
  const programma = process.execPath; // un eseguibile che c'è di sicuro, dato con il percorso
  const esito = await apriTerminale({ comando: [programma, 'auth', 'login', '--web'], titolo: 'GitHub', sistema: 'win32', lancia });
  assert.equal(esito.comando, testoComando([programma, 'auth', 'login', '--web']));
  assert.equal(lanciati.length, 1);
  const { opzioni, figlio, argomenti } = lanciati[0];
  assert.deepEqual([opzioni.detached, opzioni.stdio, opzioni.windowsVerbatimArguments], [true, 'ignore', true]);
  assert.equal(figlio.staccato, true, 'il pannello non aspetta la finestra');
  assert.match(argomenti[0], /auth login --web & echo\. & echo Fatto\?/);

  // il programma non c'è: lo si dice, e non parte niente
  await assert.rejects(
    () => apriTerminale({ comando: [path.join(path.dirname(programma), 'programma-che-non-esiste.exe'), 'login'], sistema: 'win32', lancia }),
    (e) => e instanceof ErroreJarvis && e.http === 409 && /non trovo il programma «programma-che-non-esiste\.exe»/.test(e.message),
  );
  // un sistema dove non si sa aprire una finestra: si dice quale comando lanciare
  await assert.rejects(
    () => apriTerminale({ comando: [programma, 'auth', 'login'], sistema: 'linux', lancia }),
    (e) => e instanceof ErroreJarvis && e.http === 501 && /aprila tu e lancia/.test(e.message),
  );
  assert.equal(lanciati.length, 1);
  // la finestra non parte
  const rotto = lanciatoreFinto({ fallisce: true });
  await assert.rejects(() => apriTerminale({ comando: [programma, 'login'], sistema: 'win32', lancia: rotto.lancia }), /non si è aperta/);
});

test('su Windows, dentro la finestra partono anche i .cmd del PATH (az, gcloud); il percorso resta com\'è, spazi compresi', { skip: process.platform !== 'win32' && 'solo su Windows: il .cmd si cerca con i percorsi di Windows' }, (t) => {
  const cartella = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-sbk-terminale-'));
  t.after(() => fs.rmSync(cartella, { recursive: true, force: true }));
  const conSpazi = path.join(cartella, 'Cartella  con  spazi');
  fs.mkdirSync(conSpazi);
  fs.writeFileSync(path.join(conSpazi, 'login-di-prova.cmd'), '@echo off\r\n');
  const ambiente = { PATH: conSpazi };
  const trovato = programmaPerTerminale('login-di-prova', { ambiente, sistema: 'win32' });
  assert.equal(trovato, path.win32.join(conSpazi, 'login-di-prova.cmd'));
  assert.equal(programmaPerTerminale('login-di-prova', { ambiente, sistema: 'darwin' }), null, 'fuori da Windows i .cmd non contano');
  assert.equal(programmaPerTerminale('non-c-e', { ambiente, sistema: 'win32' }), null);
  const riga = rigaTerminale({ programma: trovato, argomenti: ['login'], sistema: 'win32' });
  assert.ok(riga.argomenti[0].includes(`""${trovato}" login & echo.`), 'i due spazi del percorso restano');
});

test('il comando come si mostra: i pezzi con spazi fra virgolette', () => {
  assert.equal(testoComando(['gh', 'auth', 'login', '--web']), 'gh auth login --web');
  assert.equal(testoComando(['C:/Program Files/aws.exe', 'sso', 'login']), '"C:/Program Files/aws.exe" sso login');
});
