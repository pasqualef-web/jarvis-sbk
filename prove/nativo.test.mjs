// Prove della preparazione di SBK su Windows senza Docker (lib/sbk/nativo.mjs): l'ambiente chiuso del processo, la
// scelta del motore, gli errori detti in chiaro. Nessuna prova qui lancia SBK (quella dal vivo è in ingresso-sbk).

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { normalizzaConfig, RADICE } from '../lib/config.mjs';
import { apriDati } from '../lib/dati.mjs';
import { importaScheda } from '../lib/fonti.mjs';
import { preparaSbk } from '../lib/sbk/contenitore.mjs';
import { cartellaIngresso } from '../lib/sbk/ingresso.mjs';
import { ambienteNativo, cartelleDiLavoro, STRATO } from '../lib/sbk/nativo.mjs';
import { cartellaTemporanea } from './aiuti.mjs';

const salta = process.platform === 'win32' ? false : 'il motore «windows» c\'è solo su Windows';

function configSulPc(cartella, python = 'C:\\nessuno\\python.exe') {
  const repo = path.join(cartella, 'sbk-repo');
  fs.mkdirSync(path.join(repo, 'tools'), { recursive: true });
  fs.writeFileSync(path.join(repo, 'tools', 'sbk_cli.py'), '# finto\n');
  const datiSbk = path.join(cartella, 'sbk-dati');
  fs.mkdirSync(datiSbk, { recursive: true });
  fs.writeFileSync(path.join(datiSbk, 'sbk.config.json'), JSON.stringify({ owner: 'Persona Di Prova', own_emails: ['io@esempio.example'] }));
  return normalizzaConfig({
    modo: 'vero',
    cartellaDati: 'dati',
    taskManager: { tipo: 'fonti' },
    sbk: { tipo: 'comando', contratto: 'cli', finto: false, comando: ['sbk'], cartellaDati: datiSbk, contenitore: { repo, motore: 'windows', python } },
  }, cartella);
}

test('l\'ambiente di prepara.py sul PC: chiuso come il container, con lo strato acceso e casa e temporanea nella cartella dati di SBK', { skip: salta }, (t) => {
  const cartella = cartellaTemporanea(t);
  const config = configSulPc(cartella);
  const delPc = {
    SystemRoot: 'C:\\Windows', PATH: 'C:\\Windows\\system32', PATHEXT: '.EXE', COMSPEC: 'C:\\Windows\\system32\\cmd.exe',
    // niente di questo deve arrivare a SBK
    ANTHROPIC_API_KEY: 'chiave', OPENAI_API_KEY: 'chiave', SBK_ALLOW_SPEND: '1', SBK_DATA_ROOT: 'C:\\altrove', CLAUDE_CODE_OAUTH_TOKEN: 'x',
    GITHUB_TOKEN: 'x', USERPROFILE: 'C:\\Users\\persona', HOME: 'C:\\Users\\persona', TEMP: 'C:\\Users\\persona\\AppData\\Local\\Temp',
    APPDATA: 'C:\\Users\\persona\\AppData\\Roaming', PYTHONPATH: 'C:\\altro', JARVIS_SBK_CONFIG: 'x',
  };
  const a = ambienteNativo(config, delPc);
  const { casa, temporanea } = cartelleDiLavoro(config);
  assert.deepEqual(a, {
    SystemRoot: 'C:\\Windows', PATH: 'C:\\Windows\\system32', PATHEXT: '.EXE', COMSPEC: 'C:\\Windows\\system32\\cmd.exe',
    SBK_DATA_ROOT: config.sbk.cartellaDati,
    SBK_CONFIG: path.join(config.sbk.cartellaDati, 'sbk.config.json'),
    JARVIS_SBK_CODICE: config.sbk.contenitore.repo,
    JARVIS_SBK_INGRESSO: cartellaIngresso(config),
    PYTHONPATH: path.join(RADICE, 'sbk-windows'),
    JARVIS_SBK_STRATO: '1',
    HOME: casa, USERPROFILE: casa, TEMP: temporanea, TMP: temporanea,
    PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8', PYTHONDONTWRITEBYTECODE: '1', PYTHONNOUSERSITE: '1', NO_COLOR: '1',
  });
  assert.equal(STRATO, path.join(RADICE, 'sbk-windows'));
  assert.ok(fs.existsSync(path.join(STRATO, 'sitecustomize.py')));
  for (const dentro of [casa, temporanea]) assert.ok(dentro.startsWith(config.sbk.cartellaDati + path.sep), dentro);
});

test('con «motore: windows» la preparazione non chiama Docker, e un Python che non c\'è si dice in chiaro', { skip: salta }, async (t) => {
  const cartella = cartellaTemporanea(t);
  const config = configSulPc(cartella, path.join(cartella, 'non-c-e', 'python.exe'));
  const dati = apriDati(path.join(cartella, 'dati'));
  importaScheda(dati, { nome: 'Paolo Riva', email: 'paolo.riva@umbrella.example', azienda: 'Umbrella', contatti: [{ quando: '2026-03-01', fonte: 'email', titolo: 'Ordine' }] });
  // il Python vero non parte: nessun Docker chiamato, nessun SBK lanciato
  const esito = await preparaSbk({ config, dati, adesso: new Date('2026-03-12T10:00:00Z') });
  assert.deepEqual([esito.ok, esito.errore], [false, 'Il Python di SBK non si trova: controlla «sbk.contenitore.python».']);
  // gli altri casi, con un lancio finto
  const con = (risposta) => preparaSbk({ config, dati, adesso: new Date('2026-03-12T10:00:00Z'), lancia: async () => ({ codice: 1, stdout: '', stderr: '', avvio: null, scaduto: false, ...risposta }) });
  assert.match((await con({ scaduto: true })).errore, /^La preparazione di SBK ha superato i 45 minuti: l'ho fermata, con i passi che aveva acceso\.$/);
  assert.match((await con({ stderr: 'ModuleNotFoundError: No module named pandas' })).errore, /manca un pacchetto: «sbk\.contenitore\.python» deve essere quello dell'ambiente di SBK/);
  assert.match((await con({})).errore, /^La preparazione di SBK sul PC è uscita con codice 1 senza dire com'è andata\.$/);
  const riuscita = await con({ codice: 0, stdout: `${JSON.stringify({ ok: true, passi: [], persone: 1 })}\n` });
  assert.equal(riuscita.ok, true);
});
