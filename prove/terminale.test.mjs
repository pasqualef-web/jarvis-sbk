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
import { DA_PORTARE, apriTerminale, programmaPerTerminale, rigaTerminale, testoComando } from '../lib/terminale.mjs';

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

test('su Mac: Terminal apre uno script .command che si cancella da solo, ogni pezzo fra apici, il titolo nel nome del file', () => {
  const riga = rigaTerminale({ programma: '/opt/homebrew/bin/gh', argomenti: ['auth', 'login', '--web'], titolo: 'GitHub "prova" & altro', sistema: 'darwin' });
  assert.deepEqual([riga.programma, riga.argomenti, riga.verbatim], ['open', ['-a', 'Terminal'], false]);
  assert.equal(riga.script.nome, 'GitHub prova altro.command');
  assert.equal(riga.script.testo, [
    '#!/bin/sh',
    '# GitHub prova altro: aperto dall\'assistente. Si cancella da solo appena parte.',
    'rm -f -- "$0"; rmdir -- "${0%/*}" 2>/dev/null',
    'clear',
    "'/opt/homebrew/bin/gh' 'auth' 'login' '--web'",
    'echo',
    "echo 'Fatto? Torna nel pannello e premi Verifica adesso.'",
    '',
  ].join('\n'));
  // altrove non si sa aprire una finestra
  assert.equal(rigaTerminale({ programma: '/usr/bin/gh', argomenti: ['auth'], sistema: 'linux' }), null);
});

test('su Mac la shell di Terminal non eredita niente: lo script porta la cartella e le sole variabili che servono; il cervello senza frase finale', () => {
  const riga = rigaTerminale({
    programma: '/Users/ada/Applications/Assistente AI.app/Contents/Helpers/node',
    argomenti: ['cervello/sessione.mjs'],
    titolo: 'Jarvis - cervello',
    sistema: 'darwin',
    finale: null,
    cartella: '/Users/ada/Library/Application Support/Assistente AI/programma/kit',
    ambiente: { PATH: '/app/Helpers:/usr/bin', JARVIS_SBK_CONFIG: "/Users/d'angelo/config.json", SEGRETO: 'non-va', CLAUDE_CONFIG_DIR: '/x' },
  });
  assert.equal(riga.script.nome, 'Jarvis - cervello.command');
  assert.deepEqual(riga.script.testo.split('\n').slice(3), [
    "cd '/Users/ada/Library/Application Support/Assistente AI/programma/kit' || exit 1",
    "export PATH='/app/Helpers:/usr/bin' JARVIS_SBK_CONFIG='/Users/d'\\''angelo/config.json'",
    'clear',
    "'/Users/ada/Applications/Assistente AI.app/Contents/Helpers/node' 'cervello/sessione.mjs'",
    '',
  ]);
  assert.doesNotMatch(riga.script.testo, /SEGRETO|CLAUDE_CONFIG_DIR/, 'solo le variabili di DA_PORTARE');
  assert.deepEqual(DA_PORTARE, ['PATH', 'JARVIS_SBK_CONFIG', 'JARVIS_SBK_CASA']);
  // un a capo in una variabile o nella cartella non passa: sarebbe un secondo comando
  assert.throws(() => rigaTerminale({ programma: '/bin/x', argomenti: [], sistema: 'darwin', cartella: '/tmp\nrm -rf ~' }), ErroreJarvis);
  assert.throws(() => rigaTerminale({ programma: '/bin/x', argomenti: [], sistema: 'darwin', ambiente: { PATH: '/bin\n; open -a Calculator' } }), ErroreJarvis);
  // su Windows la console eredita cartella e ambiente: la riga resta quella di sempre
  const win = rigaTerminale({ programma: 'C:\\node.exe', argomenti: ['cervello/sessione.mjs'], sistema: 'win32', finale: null, cartella: 'C:\\kit', ambiente: { PATH: 'C:\\x' } });
  assert.deepEqual(win.argomenti, ['/d /s /c "start "Assistente" cmd.exe /d /s /c ""C:\\node.exe" cervello/sessione.mjs""']);
});

test('aprire la finestra sul Mac: lo script sta in una cartella temporanea solo sua, eseguibile solo da chi lo lancia; se non parte si toglie', async (t) => {
  // uno script di più di un'ora fa che la shell non ha mai lanciato si toglie; uno appena scritto resta
  const vecchio = fs.mkdtempSync(path.join(os.tmpdir(), 'assistente-terminale-'));
  const fresco = fs.mkdtempSync(path.join(os.tmpdir(), 'assistente-terminale-'));
  t.after(() => fs.rmSync(fresco, { recursive: true, force: true }));
  fs.writeFileSync(path.join(vecchio, 'x.command'), '#!/bin/sh\n');
  const dueOreFa = new Date(Date.now() - 2 * 60 * 60 * 1000);
  fs.utimesSync(vecchio, dueOreFa, dueOreFa);
  const { lancia, lanciati } = lanciatoreFinto();
  await apriTerminale({ comando: [process.execPath, 'cervello/sessione.mjs'], titolo: 'Prova - cervello', sistema: 'darwin', finale: null, cartella: '/kit', ambiente: { PATH: '/app/Helpers', JARVIS_SBK_CONFIG: '/c.json' }, lancia });
  assert.equal(lanciati.length, 1);
  assert.equal(fs.existsSync(vecchio), false, 'lo script vecchio rimasto si toglie');
  assert.equal(fs.existsSync(fresco), true, 'quello di un altro avvio appena fatto resta');
  const { programma, argomenti } = lanciati[0];
  assert.deepEqual([programma, argomenti.slice(0, 2)], ['open', ['-a', 'Terminal']]);
  const file = argomenti[2];
  assert.equal(path.basename(file), 'Prova - cervello.command');
  assert.ok(path.basename(path.dirname(file)).startsWith('assistente-terminale-'));
  {
    const testo = fs.readFileSync(file, 'utf8');
    assert.match(testo, /^cd '\/kit' \|\| exit 1$/m);
    assert.match(testo, /^export PATH='\/app\/Helpers' JARVIS_SBK_CONFIG='\/c\.json'$/m);
    if (process.platform !== 'win32') assert.equal(fs.statSync(file).mode & 0o777, 0o700);
    fs.rmSync(path.dirname(file), { recursive: true, force: true });
  }
  // la finestra non parte: lo script non resta
  const rotto = lanciatoreFinto({ fallisce: true });
  await assert.rejects(() => apriTerminale({ comando: [process.execPath, 'x'], sistema: 'darwin', lancia: rotto.lancia }), /non si è aperta/);
  assert.equal(fs.existsSync(path.dirname(rotto.lanciati[0].argomenti[2])), false);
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
