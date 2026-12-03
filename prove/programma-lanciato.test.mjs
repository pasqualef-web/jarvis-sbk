// I programmi del kit partono anche quando il percorso con cui li si lancia passa per un collegamento (symlink): sul
// Mac `/tmp` porta a `/private/tmp`, e una cartella spostata su un altro disco lascia un collegamento al suo posto.
// Node dà a `import.meta.url` il percorso vero, `process.argv[1]` resta com'è scritto: con il confronto diretto il
// programma usciva zitto con 0 senza fare niente (visto il 3/12/2026 sull'app di prova accesa con una casa in /tmp:
// il pannello non partiva, e «--usa-questo-claude» non avrebbe risposto niente all'altra sessione).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { RADICE } from '../lib/config.mjs';
import { eIlProgrammaLanciato } from '../lib/percorsi.mjs';
import { cartellaTemporanea } from './aiuti.mjs';

const PUNTI_DI_INGRESSO = ['avvia.mjs', 'jarvis.mjs', 'usa-questo-claude.mjs', 'cervello/sessione.mjs', 'cervello/entra-in-claude.mjs', 'cervello/ganci/freno.mjs'];

test('eIlProgrammaLanciato: lo stesso file anche attraverso un collegamento; un altro file, o nessuno, no', (t) => {
  const cartella = cartellaTemporanea(t);
  const vera = path.join(cartella, 'cartella vera');
  fs.mkdirSync(vera);
  fs.writeFileSync(path.join(vera, 'programma.mjs'), '');
  fs.writeFileSync(path.join(vera, 'altro.mjs'), '');
  const collegamento = path.join(cartella, 'collegamento con spazi');
  fs.symlinkSync(vera, collegamento);
  const url = pathToFileURL(fs.realpathSync.native(path.join(vera, 'programma.mjs'))).href;
  assert.equal(eIlProgrammaLanciato(url, path.join(vera, 'programma.mjs')), true);
  assert.equal(eIlProgrammaLanciato(url, path.join(collegamento, 'programma.mjs')), true, 'attraverso il collegamento');
  assert.equal(eIlProgrammaLanciato(url, path.join(collegamento, 'altro.mjs')), false);
  assert.equal(eIlProgrammaLanciato(url, undefined), false);
  assert.equal(eIlProgrammaLanciato(url, ''), false);
  // il confronto di prima sbagliava proprio qui
  assert.notEqual(url, pathToFileURL(path.resolve(path.join(collegamento, 'programma.mjs'))).href);
});

test('dal vero: avvia.mjs e «--usa-questo-claude» lanciati attraverso un collegamento rispondono, non escono zitti', (t) => {
  const cartella = cartellaTemporanea(t);
  const kit = path.join(cartella, 'kit attraverso un collegamento');
  fs.symlinkSync(RADICE, kit);
  const ambiente = { HOME: cartella, PATH: '/usr/bin:/bin', TMPDIR: process.env.TMPDIR ?? '/tmp' };
  // un'opzione sbagliata: il programma parte e lo dice (prima: niente, uscita 0)
  let r = spawnSync(process.execPath, [path.join(kit, 'avvia.mjs'), '--opzione-inventata'], { env: ambiente, encoding: 'utf8', timeout: 30000 });
  assert.equal(r.status, 2, r.stdout + r.stderr);
  assert.match(r.stderr, /Opzione sconosciuta: --opzione-inventata/);
  // il comando per l'altra sessione, senza un assistente: lo dice in una riga
  r = spawnSync(process.execPath, [path.join(kit, 'usa-questo-claude.mjs'), '--casa', path.join(cartella, 'nessun assistente')], { env: ambiente, encoding: 'utf8', timeout: 30000 });
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /^Non fatto: non trovo l'Assistente AI installato in /);
});

test('tutti i punti di ingresso del kit usano eIlProgrammaLanciato, nessuno il confronto diretto con process.argv[1]', () => {
  for (const file of PUNTI_DI_INGRESSO) {
    const testo = fs.readFileSync(path.join(RADICE, file), 'utf8');
    assert.match(testo, /^if \(eIlProgrammaLanciato\(import\.meta\.url\)\) \{$/m, file);
    assert.doesNotMatch(testo, /import\.meta\.url === pathToFileURL/, file);
  }
  // e nessun altro programma del kit con il confronto di prima
  const kit = JSON.parse(fs.readFileSync(path.join(RADICE, 'windows', 'kit.json'), 'utf8')).dentro;
  const tutti = [];
  const giro = (dove) => {
    const pieno = path.join(RADICE, dove);
    if (fs.statSync(pieno).isDirectory()) for (const n of fs.readdirSync(pieno)) giro(path.join(dove, n));
    else if (/\.m?js$/.test(dove)) tutti.push(dove);
  };
  for (const voce of kit) if (fs.existsSync(path.join(RADICE, voce))) giro(voce);
  assert.ok(tutti.length > 50, String(tutti.length));
  for (const file of tutti) assert.doesNotMatch(fs.readFileSync(path.join(RADICE, file), 'utf8'), /import\.meta\.url === pathToFileURL\(path\.resolve\(process\.argv\[1\]\)\)/, file);
});
