// SBK incluso nell'assistente installato sul Mac (lib/sbk/incluso.mjs, lib/sbk/mac.mjs, lib/sbk/chisei.mjs,
// lib/sbk/collega-sbk.mjs, pannello/pubblico/sbk.js): acceso di serie, l'aggiornamento da una versione senza SBK, il
// recinto in cui girano letture e preparazione, chi sei per SBK, la scheda «Memoria SBK» e le pagine quando SBK non ha
// ancora dati. Qui nessun Python e nessun recinto vero: l'app finta è una cartella con due file vuoti. La preparazione
// vera nel recinto sta in prove/sbk-mac-vero.test.mjs.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { preparaInstallato } from '../avvia.mjs';
import { normalizzaConfig } from '../lib/config.mjs';
import { apriDati } from '../lib/dati.mjs';
import { deveAggiornare, leggiPreparazione, messaggioPreparazione, preparaRicordando } from '../lib/sbk/automatica.mjs';
import { chiSeiPerSbk, scriviConfigSbk } from '../lib/sbk/chisei.mjs';
import { azioneMemoriaSbk, statoMemoriaSbk } from '../lib/sbk/collega-sbk.mjs';
import { preparaSbk } from '../lib/sbk/contenitore.mjs';
import { giudica, zone } from '../lib/freno.mjs';
import { regolaDelRecinto } from '../lib/recinto.mjs';
import { spawnSync } from 'node:child_process';
import { applicaSbkIncluso, eLaSceltaDiPrima, leggiSceltaSbk, sbkNellApp, scriviSceltaSbk } from '../lib/sbk/incluso.mjs';
import { RECINTO, SANDBOX, ambienteMac, ambienteRecinto, argomentiMac, cartelleDiLavoro } from '../lib/sbk/mac.mjs';
import { fraseSbkSenzaDati, schedaMemoriaSbk } from '../pannello/pubblico/sbk.js';
import * as V from '../pannello/pubblico/viste.js';
import { cartellaTemporanea } from './aiuti.mjs';

const sulMac = process.platform === 'darwin';

/** L'ultima riga della chat. */
function ultimoMessaggio(dati) {
  const chat = dati.chat();
  return (Array.isArray(chat) ? chat : chat.messaggi).at(-1).testo;
}

/** Un'app finta: la cartella `sbk-incluso` con il Python e il codice di SBK al loro posto (file vuoti). */
function appFinta(cartella) {
  const base = path.join(cartella, 'Assistente AI.app', 'Contents', 'Resources', 'sbk-incluso');
  fs.mkdirSync(path.join(base, 'python', 'bin'), { recursive: true });
  fs.mkdirSync(path.join(base, 'sbk', 'tools'), { recursive: true });
  fs.writeFileSync(path.join(base, 'python', 'bin', 'python3'), '');
  fs.writeFileSync(path.join(base, 'sbk', 'tools', 'sbk_cli.py'), '');
  return { base, python: path.join(base, 'python', 'bin', 'python3'), codice: path.join(base, 'sbk') };
}

/** La configurazione dell'assistente installato sul Mac, come la scrive `preparaInstallato`, con l'app finta. */
function installato(cartella, { nellApp = appFinta(cartella), persona = 'Lucia Bianchi' } = {}) {
  const casa = path.join(cartella, 'Assistente AI');
  const config = normalizzaConfig({
    modo: 'vero',
    installato: true,
    pannello: { porta: 0 },
    cartellaDati: path.join(casa, 'dati'),
    persona,
    sbk: { incluso: true, cartellaDati: path.join(casa, 'sbk') },
    taskManager: { tipo: 'nessuno' },
  }, cartella);
  // la configurazione l'ha già accesa con l'app vera, se c'è (qui no): si riapplica con quella finta
  applicaSbkIncluso(config, { nellApp });
  return { casa, config };
}

test('l\'app porta SBK: il Python e il codice dentro Contents/Resources/sbk-incluso, accanto al Node dell\'app; solo sul Mac', (t) => {
  const cartella = cartellaTemporanea(t);
  const app = appFinta(cartella);
  const execPath = path.join(cartella, 'Assistente AI.app', 'Contents', 'Helpers', 'node');
  const trovato = sbkNellApp({ execPath, ambiente: {}, piattaforma: 'darwin' });
  if (fs.existsSync(SANDBOX)) assert.deepEqual(trovato, app);
  assert.equal(sbkNellApp({ execPath, ambiente: {}, piattaforma: 'win32' }), null, 'su Windows no');
  assert.equal(sbkNellApp({ execPath: path.join(cartella, 'altro', 'bin', 'node'), ambiente: {}, piattaforma: 'darwin' }), null, 'senza l\'app no (un Node qualunque)');
  // una cartella scelta a mano (prove, sviluppo) solo se è un percorso assoluto
  if (fs.existsSync(SANDBOX)) assert.deepEqual(sbkNellApp({ execPath: '/x/node', ambiente: { JARVIS_SBK_INCLUSO: app.base }, piattaforma: 'darwin' }), app);
  assert.equal(sbkNellApp({ execPath: '/x/node', ambiente: { JARVIS_SBK_INCLUSO: 'relativo' }, piattaforma: 'darwin' }), null);
});

test('acceso di serie: l\'installato con l\'app che lo porta usa SBK vero, nel recinto, con il Python dell\'app', (t) => {
  const cartella = cartellaTemporanea(t);
  const app = appFinta(cartella);
  const { casa, config } = installato(cartella, { nellApp: app });
  const sbk = config.sbk;
  assert.deepEqual([sbk.incluso, sbk.disponibile, sbk.spento, sbk.tipo, sbk.finto, sbk.contratto, sbk.recinto], [true, true, false, 'comando', false, 'cli', 'mac']);
  assert.equal(sbk.cartellaDati, path.join(casa, 'sbk'));
  assert.equal(sbk.config, path.join(casa, 'sbk', 'sbk.config.json'));
  // le letture: sandbox-exec, il recinto, la cartella dati e quella del Python, poi il Python e sbk_cli.py
  assert.equal(sbk.comando[0], SANDBOX);
  assert.deepEqual(sbk.comando.slice(1, 3), ['-f', RECINTO]);
  assert.equal(sbk.comando[3], '-D');
  assert.match(sbk.comando[4], /^DATI=.*\/sbk$/);
  assert.equal(sbk.comando[5], '-D');
  assert.match(sbk.comando[6], /^PYTHON=.*\/sbk-incluso\/python$/);
  // in più si legge solo il codice di SBK (le altre due voci valgono la cartella dati: nessuna cartella in più)
  const dati = sbk.comando[4].slice('DATI='.length);
  assert.deepEqual(sbk.comando.slice(7, 13), ['-D', `LEGGI1=${fs.realpathSync.native(app.codice)}`, '-D', `LEGGI2=${dati}`, '-D', `LEGGI3=${dati}`]);
  assert.deepEqual(sbk.comando.slice(13), [app.python, path.join(app.codice, 'tools', 'sbk_cli.py')]);
  // la preparazione: motore «mac», una volta al giorno dall'inizio dell'orario di lavoro, niente Docker
  assert.deepEqual([sbk.contenitore.motore, sbk.contenitore.python, sbk.contenitore.repo, sbk.contenitore.docker, sbk.contenitore.immagine], ['mac', app.python, app.codice, null, null]);
  assert.equal(sbk.contenitore.ogniGiorno, config.fonti.orario.dalle);
  // la casa e la cartella temporanea dei processi di SBK sono già pronte, dentro la sua cartella dati
  const { casa: casaSbk, temporanea } = cartelleDiLavoro(sbk.cartellaDati);
  assert.ok(fs.statSync(casaSbk).isDirectory() && fs.statSync(temporanea).isDirectory());
  // mai il sostituto di prova
  assert.equal(JSON.stringify(sbk).includes('sbk-finto'), false);
});

test('senza l\'app che lo porta (Intel, Windows, una prova) o spento dalla persona: «nessuno», mai i dati di esempio', (t) => {
  const cartella = cartellaTemporanea(t);
  const senza = installato(cartella, { nellApp: null }).config;
  assert.deepEqual([senza.sbk.tipo, senza.sbk.incluso, senza.sbk.disponibile, senza.sbk.spento], ['nessuno', true, false, false]);
  assert.equal(senza.sbk.finto, false);

  const { config } = installato(cartella);
  assert.equal(config.sbk.tipo, 'comando');
  scriviSceltaSbk(config.cartellaDati, { acceso: false }, new Date('2026-12-03T10:00:00Z'));
  applicaSbkIncluso(config, { nellApp: appFinta(cartella) });
  assert.deepEqual([config.sbk.tipo, config.sbk.disponibile, config.sbk.spento], ['nessuno', true, true]);
  // si riaccende ripartendo dalla configurazione scritta, senza perdere niente
  scriviSceltaSbk(config.cartellaDati, { acceso: true }, new Date('2026-12-03T10:05:00Z'));
  applicaSbkIncluso(config, { nellApp: appFinta(cartella) });
  assert.deepEqual([config.sbk.tipo, config.sbk.spento, config.sbk.cartellaDati], ['comando', false, path.join(cartella, 'Assistente AI', 'sbk')]);
  assert.deepEqual(leggiSceltaSbk(config.cartellaDati), { acceso: true, email: null, dal: '2026-12-03T10:05:00.000Z' });

  // SBK incluso c'è solo nell'assistente installato
  assert.throws(() => normalizzaConfig({ modo: 'vero', sbk: { incluso: true } }, cartella), /incluso/);
});

test('il primo avvio sul Mac scrive SBK incluso; su Windows resta «nessuno»', (t) => {
  const cartella = cartellaTemporanea(t);
  const mac = path.join(cartella, 'mac');
  const win = path.join(cartella, 'win');
  const grezzoMac = JSON.parse(fs.readFileSync(preparaInstallato(mac, { piattaforma: 'darwin' }), 'utf8'));
  const grezzoWin = JSON.parse(fs.readFileSync(preparaInstallato(win, { piattaforma: 'win32' }), 'utf8'));
  assert.deepEqual(grezzoMac.sbk, { incluso: true, cartellaDati: path.join(mac, 'sbk') });
  assert.deepEqual(grezzoWin.sbk, { tipo: 'nessuno' });
  assert.deepEqual({ ...grezzoMac, sbk: null, cartellaDati: null, icona: null }, { ...grezzoWin, sbk: null, cartellaDati: null, icona: null });
});

test('l\'aggiornamento sul Mac: «sbk: nessuno» scritto da una versione di prima diventa SBK incluso, solo quello, con la copia di prima', (t) => {
  const cartella = cartellaTemporanea(t);
  const casa = path.join(cartella, 'Assistente AI');
  fs.mkdirSync(casa);
  const file = path.join(casa, 'config.json');
  const prima = { modo: 'vero', installato: true, pannello: { porta: 4986 }, cartellaDati: path.join(casa, 'dati'), icona: path.join(casa, 'assistente.ico'), sbk: { tipo: 'nessuno' }, taskManager: { tipo: 'fonti' }, persona: 'Lucia Bianchi' };
  const testo = `${JSON.stringify(prima, null, 2)}\n`;
  fs.writeFileSync(file, testo);
  assert.equal(preparaInstallato(casa, { piattaforma: 'darwin' }), file);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { ...prima, sbk: { incluso: true, cartellaDati: path.join(casa, 'sbk') } });
  assert.equal(fs.readFileSync(`${file}.prima-di-sbk`, 'utf8'), testo);
  assert.deepEqual(fs.readdirSync(casa).sort(), ['config.json', 'config.json.prima-di-sbk']);
  // una seconda volta non cambia niente, nemmeno la copia
  const dopo = fs.readFileSync(file, 'utf8');
  preparaInstallato(casa, { piattaforma: 'darwin' });
  assert.equal(fs.readFileSync(file, 'utf8'), dopo);
  assert.equal(fs.readFileSync(`${file}.prima-di-sbk`, 'utf8'), testo);

  // spento dalla persona dopo l'aggiornamento: resta spento (la scelta sta nei dati, non nella configurazione)
  fs.mkdirSync(path.join(casa, 'dati'));
  scriviSceltaSbk(path.join(casa, 'dati'), { acceso: false });
  preparaInstallato(casa, { piattaforma: 'darwin' });
  assert.equal(fs.readFileSync(file, 'utf8'), dopo);
  assert.equal(leggiSceltaSbk(path.join(casa, 'dati')).acceso, false);
});

test('l\'aggiornamento non tocca un SBK scelto in un altro modo, un file che non si legge, un non installato, né Windows', (t) => {
  const cartella = cartellaTemporanea(t);
  const prova = (nome, contenuto, piattaforma = 'darwin') => {
    const casa = path.join(cartella, nome);
    fs.mkdirSync(casa);
    const file = path.join(casa, 'config.json');
    fs.writeFileSync(file, contenuto);
    preparaInstallato(casa, { piattaforma });
    assert.equal(fs.readFileSync(file, 'utf8'), contenuto, nome);
    assert.equal(fs.existsSync(`${file}.prima-di-sbk`), false, nome);
  };
  prova('comando', JSON.stringify({ modo: 'vero', installato: true, sbk: { tipo: 'comando', comando: ['sbk'] } }));
  prova('nessuno-con-altro', JSON.stringify({ modo: 'vero', installato: true, sbk: { tipo: 'nessuno', cartellaDati: '/x' } }));
  prova('non-installato', JSON.stringify({ modo: 'vero', sbk: { tipo: 'nessuno' } }));
  prova('rotto', '{ non è json');
  prova('windows', JSON.stringify({ modo: 'vero', installato: true, sbk: { tipo: 'nessuno' } }), 'win32');
  assert.equal(eLaSceltaDiPrima({ tipo: 'nessuno' }), true);
  assert.equal(eLaSceltaDiPrima({ tipo: 'nessuno', finto: false }), false);
  assert.equal(eLaSceltaDiPrima(null), false);
});

test('il recinto: niente chiavi, niente variabili ereditate, casa e cartella temporanea dentro la cartella dati di SBK', (t) => {
  const cartella = cartellaTemporanea(t);
  const { config } = installato(cartella);
  const dati = config.sbk.cartellaDati;
  const amb = ambienteMac(config);
  assert.deepEqual(Object.keys(amb).sort(), ['HOME', 'JARVIS_SBK_CODICE', 'JARVIS_SBK_INGRESSO', 'JARVIS_SBK_RECINTO', 'LANG', 'NO_COLOR', 'PATH', 'PYTHONDONTWRITEBYTECODE', 'PYTHONIOENCODING', 'PYTHONNOUSERSITE', 'PYTHONUTF8', 'PYTHON_DOTENV_DISABLED', 'SBK_CHIAVI_ANTHROPIC', 'SBK_CONFIG', 'SBK_DATA_ROOT', 'TMPDIR'].sort());
  assert.equal(amb.HOME, path.join(dati, 'jarvis', 'casa'));
  assert.equal(amb.TMPDIR, `${path.join(dati, 'jarvis', 'tmp')}/`);
  assert.deepEqual([amb.SBK_DATA_ROOT, amb.SBK_CONFIG, amb.SBK_CHIAVI_ANTHROPIC, amb.JARVIS_SBK_RECINTO, amb.PATH], [dati, path.join(dati, 'sbk.config.json'), 'spente', 'mac', '/usr/bin:/bin']);
  // le letture hanno lo stesso ambiente, senza le voci della preparazione
  const letture = ambienteRecinto({ cartellaDati: dati, config: config.sbk.config });
  for (const v of ['JARVIS_SBK_CODICE', 'JARVIS_SBK_INGRESSO', 'JARVIS_SBK_RECINTO']) assert.equal(letture[v], undefined);
  // la preparazione: lo stesso prepara.py del container, con il Python dell'app, nel recinto
  const arg = argomentiMac(config);
  assert.deepEqual([arg[0], arg[1]], ['-f', RECINTO]);
  assert.match(arg.at(-1), /sbk-contenitore\/prepara\.py$/);
  assert.equal(arg.at(-2), config.sbk.contenitore.python);
  // il recinto: niente rete, scritture solo in DATI, si lancia solo il Python
  const recinto = fs.readFileSync(RECINTO, 'utf8');
  for (const regola of ['(deny network*)', '(deny file-write*)', '(allow file-write* (subpath (param "DATI")))', '(deny process-exec)', '(allow process-exec (subpath (param "PYTHON")))', '(deny mach-lookup)', '(deny appleevent-send)', '(deny lsopen)']) {
    assert.ok(recinto.includes(regola), regola);
  }
});

test('chi sei per SBK: dal nome scelto e dalle fonti; l\'email scritta dalla persona se le fonti non la dicono', (t) => {
  const cartella = cartellaTemporanea(t);
  const { config } = installato(cartella);
  fs.mkdirSync(config.cartellaDati, { recursive: true });
  assert.deepEqual(chiSeiPerSbk(config), { owner: 'Lucia Bianchi', email: [], nomi: ['Lucia Bianchi'], mancano: ['email'] });
  assert.deepEqual(scriviConfigSbk(config), { ok: false, mancano: ['email'] });
  assert.equal(fs.existsSync(config.sbk.config), false, 'senza email non scrive niente');
  scriviSceltaSbk(config.cartellaDati, { email: 'lucia@example.com' });
  assert.deepEqual(scriviConfigSbk(config), { ok: true, scritto: true, mancano: [] });
  const scritto = JSON.parse(fs.readFileSync(config.sbk.config, 'utf8'));
  assert.deepEqual(scritto, { owner: 'Lucia Bianchi', own_emails: ['lucia@example.com'], own_names: ['lucia bianchi'], enabled_sources: [] });
  assert.deepEqual(scriviConfigSbk(config), { ok: true, scritto: false, mancano: [] }, 'uguale: non riscrive');
  // le altre voci di SBK restano
  fs.writeFileSync(config.sbk.config, JSON.stringify({ ...scritto, decay_days: 30 }));
  scriviConfigSbk(config);
  assert.equal(JSON.parse(fs.readFileSync(config.sbk.config, 'utf8')).decay_days, 30);
  // senza nome scelto: manca anche il nome
  fs.mkdirSync(path.join(cartella, 'x'));
  const senzaNome = installato(path.join(cartella, 'x'), { persona: 'Tu' }).config;
  fs.mkdirSync(senzaNome.cartellaDati, { recursive: true });
  assert.deepEqual(chiSeiPerSbk(senzaNome).mancano, ['nome', 'email']);
});

test('la preparazione dell\'installato: senza chi sei o senza niente da dare aspetta, e non conta come non riuscita', async (t) => {
  const cartella = cartellaTemporanea(t);
  const { config } = installato(cartella);
  const dati = apriDati(config.cartellaDati);
  let lanciata = 0;
  const lancia = async () => {
    lanciata += 1;
    return { codice: 0, stdout: '', stderr: '' };
  };
  const adesso = new Date('2026-12-03T08:00:00Z');
  // non sa chi sei
  const { esito, fatta } = await preparaRicordando({ dati, adesso, fai: () => preparaSbk({ config, dati, adesso, lancia }) });
  assert.deepEqual([esito.ok, esito.rimanda, esito.chiSei, fatta], [false, true, ['email'], null]);
  assert.equal(leggiPreparazione(dati), null, 'nessun ricordo: la prossima riparte');
  // sa chi sei, ma non c'è ancora niente da dare a SBK
  scriviSceltaSbk(config.cartellaDati, { email: 'lucia@example.com' });
  const due = await preparaRicordando({ dati, adesso, fai: () => preparaSbk({ config, dati, adesso, lancia }) });
  assert.deepEqual([due.esito.rimanda, due.fatta, lanciata], [true, null, 0]);
  assert.match(due.esito.errore, /niente da dare a SBK/);
  // la prima parte a qualunque ora, finché non ce n'è stata una; poi una volta al giorno, nell'orario
  const va = (ultima, ora, inOrario = false) => deveAggiornare({ config, ultima, adesso: new Date(2026, 11, 3, ora), inOrarioDiLavoro: inOrario });
  assert.equal(va(null, 22), true);
  assert.equal(va({ giorno: '2026-12-02', ok: true }, 22), false);
  assert.equal(va({ giorno: '2026-12-02', ok: true }, 10, true), true);
  assert.equal(va({ giorno: '2026-12-03', ok: false }, 10, true), false);
  // il messaggio rimanda a Collega, non al terminale
  assert.match(messaggioPreparazione({ ok: false, errore: 'x' }, { incluso: true }), /«Prepara adesso» in Collega/);
  assert.doesNotMatch(messaggioPreparazione({ ok: false, errore: 'x' }, { incluso: true }), /node jarvis\.mjs/);
});

test('la scheda «Memoria SBK»: stato vero, spegni e riaccendi, l\'email, «Prepara adesso» in sottofondo', async (t) => {
  const cartella = cartellaTemporanea(t);
  const { config } = installato(cartella);
  const dati = apriDati(config.cartellaDati);
  const adesso = new Date('2026-12-03T10:00:00Z');
  let s = statoMemoriaSbk({ config, dati, adesso });
  assert.deepEqual([s.disponibile, s.acceso, s.spento, s.haDati, s.persone, s.inCorso, s.ultima], [true, true, false, false, null, null, null]);
  assert.deepEqual(s.chiSei, { nome: 'Lucia Bianchi', email: null, mancano: ['email'] });
  assert.equal(statoMemoriaSbk({ config: { ...config, installato: false }, dati, adesso }), null);

  // «Prepara adesso» senza chi sei: lo dice subito
  assert.throws(() => azioneMemoriaSbk({ config, dati, corpo: { azione: 'prepara' }, adesso }), /SBK non sa ancora chi sei/);
  assert.throws(() => azioneMemoriaSbk({ config, dati, corpo: { azione: 'chi-sei', email: 'non è un\'email' }, adesso }), /non sembra un'email/);
  assert.match(azioneMemoriaSbk({ config, dati, corpo: { azione: 'chi-sei', email: 'Lucia@Example.com' }, adesso }).messaggio, /Per SBK sei Lucia Bianchi \(lucia@example\.com\)/);

  // «Prepara adesso»: parte in sottofondo, com'è andata lo dice in chat e la scheda mostra i passi
  const prepara = async () => ({
    ok: true,
    persone: 12,
    conoscenza: { persone: 3, fatti: 7, impegni: 1 },
    grafo: { persone: 9, legami: 14, gruppi: 2 },
    passi: [{ nome: 'merge', codice: 0, secondi: 1.2 }],
    gratuiti: [{ nome: 'graph', codice: 0, secondi: 3.4 }, { nome: 'llm-enrich', saltato: 'a pagamento' }],
  });
  const r = azioneMemoriaSbk({ config, dati, corpo: { azione: 'prepara' }, adesso, prepara });
  assert.match(r.messaggio, /Preparazione di SBK partita/);
  await r.promessa;
  assert.match(ultimoMessaggio(dati), /SBK preparato: conosce 12 persone, 3 profili con 7 fatti, una rete di 9 persone con 14 legami\./);
  s = statoMemoriaSbk({ config, dati, adesso });
  assert.deepEqual([s.ultima.ok, s.ultima.persone, s.ultima.grafo], [true, 12, { persone: 9, legami: 14, gruppi: 2 }]);
  assert.deepEqual(s.ultima.passi.map((p) => [p.nome, p.esito]), [['merge', 'fatto'], ['graph', 'fatto'], ['llm-enrich', 'saltato']]);

  // spegni: SBK non lavora più, il pannello non lo usa; riaccendi: torna
  const nellApp = appFinta(cartella);
  assert.match(azioneMemoriaSbk({ config, dati, corpo: { azione: 'spegni' }, adesso, nellApp }).messaggio, /Memoria SBK spenta/);
  assert.equal(config.sbk.tipo, 'nessuno');
  s = statoMemoriaSbk({ config, dati, adesso });
  assert.deepEqual([s.acceso, s.spento], [false, true]);
  assert.throws(() => azioneMemoriaSbk({ config, dati, corpo: { azione: 'prepara' }, adesso }), /spenta/);
  assert.match(azioneMemoriaSbk({ config, dati, corpo: { azione: 'accendi' }, adesso, nellApp }).messaggio, /Memoria SBK accesa/);
  assert.equal(config.sbk.tipo, 'comando');
  // un'app che non porta SBK: non si accende
  azioneMemoriaSbk({ config, dati, corpo: { azione: 'spegni' }, adesso, nellApp: null });
  assert.throws(() => azioneMemoriaSbk({ config, dati, corpo: { azione: 'accendi' }, adesso, nellApp: null }), /non porta SBK/);
  assert.throws(() => azioneMemoriaSbk({ config, dati, corpo: { azione: 'cancella' }, adesso }), /puoi fare/);
  // fuori dall'installato non c'è
  assert.throws(() => azioneMemoriaSbk({ config: { ...config, installato: false }, dati, corpo: { azione: 'spegni' }, adesso }), /solo nell'assistente installato/);
});

test('le pagine con SBK acceso ma senza dati: lo dicono, mai dati di esempio; spento: lo dicono; con i dati: niente frase', () => {
  const adesso = '2026-12-03T10:00:00.000Z';
  const base = { modo: 'vero', sbk: { tipo: 'comando', finto: false, ok: true }, rete: null, raffreddamento: { righe: [] } };
  const acceso = { ...base, memoriaSbk: { disponibile: true, acceso: true, spento: false, haDati: false, persone: null, chiSei: { nome: 'Lucia Bianchi', email: 'lucia@example.com', mancano: [] }, inCorso: null, ultima: null, prossima: 'appena le fonti hanno dato qualcosa da leggere' } };
  const frase = 'SBK è acceso, non ha ancora dati: si riempie alla prima preparazione.';
  assert.equal(fraseSbkSenzaDati(acceso).titolo, frase);
  assert.ok(V.vistaRete(acceso, adesso).includes(frase));
  assert.ok(!V.vistaRete(acceso, adesso).includes('In questa modalità'));
  assert.ok(V.vistaPersone(acceso, adesso, null).includes(frase));
  const collega = V.vistaCollega(acceso, adesso, null);
  assert.ok(collega.includes('Memoria SBK') && collega.includes(frase));
  assert.ok(collega.includes('data-azione="sbk-prepara"') && collega.includes('data-azione="sbk-spegni"'));
  assert.ok(!/esempio/i.test(schedaMemoriaSbk(acceso, adesso, V.uiVuota())), 'niente «esempio» nella scheda');

  // in corso, la prima volta
  assert.match(fraseSbkSenzaDati({ ...acceso, memoriaSbk: { ...acceso.memoriaSbk, inCorso: adesso } }).titolo, /prima preparazione/);
  // spento dalla persona
  const spento = { ...base, sbk: { tipo: 'nessuno' }, memoriaSbk: { ...acceso.memoriaSbk, acceso: false, spento: true } };
  assert.match(V.vistaRete(spento, adesso), /La memoria SBK è spenta\./);
  assert.ok(V.vistaCollega(spento, adesso, null).includes('data-azione="sbk-accendi"'));
  // con i dati: le pagine come sempre
  const pieno = { ...acceso, memoriaSbk: { ...acceso.memoriaSbk, haDati: true, persone: 12, aggiornata: adesso } };
  assert.equal(fraseSbkSenzaDati(pieno), null);
  assert.ok(!V.vistaRete(pieno, adesso).includes(frase));
  assert.match(V.vistaCollega(pieno, adesso, null), /Conosce 12 persone/);
  // fuori dall'installato con SBK incluso: nessuna scheda e nessuna frase nuova
  assert.equal(fraseSbkSenzaDati(base), null);
  assert.ok(!V.vistaCollega(base, adesso, null).includes('Memoria SBK'));
  // il benvenuto chiede l'email se le fonti non la dicono
  const senzaEmail = { ...acceso, memoriaSbk: { ...acceso.memoriaSbk, chiSei: { nome: 'Lucia Bianchi', email: null, mancano: ['email'] } } };
  assert.ok(schedaMemoriaSbk(senzaEmail, adesso, V.uiVuota(), { dove: 'benv' }).includes('data-sbk-campo="email"'));
});

test('sbk.js disegna e basta: prende gli attrezzi da viste.js, niente rete né pagina', () => {
  const testo = fs.readFileSync(new URL('../pannello/pubblico/sbk.js', import.meta.url), 'utf8').replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.doesNotMatch(testo, /\b(document|window|fetch|localStorage|innerHTML|navigator)\b/);
  assert.deepEqual([...testo.matchAll(/^\s*import\s[\s\S]*?from\s+'([^']+)'/gm)].map((m) => m[1]), ['./viste.js']);
});

test('sul Mac il programma è al suo posto', { skip: !sulMac && 'solo sul Mac' }, () => {
  assert.ok(fs.existsSync(SANDBOX), 'sandbox-exec c\'è in ogni Mac');
  assert.ok(fs.existsSync(RECINTO));
});

test('la costruzione: almeno la 0.3.2, SBK a un commit fissato, ogni pacchetto con la sua impronta, niente modelli né stadi a pagamento', () => {
  const leggi = (nome) => fs.readFileSync(new URL(`../mac/${nome}`, import.meta.url), 'utf8');
  const costruisci = leggi('costruisci.sh');
  const versione = costruisci.match(/^VERSIONE='(\d+)\.(\d+)\.(\d+)'$/m)?.slice(1).map(Number);
  assert.ok(versione, 'VERSIONE in mac/costruisci.sh');
  const [a, b, c] = versione;
  // almeno: un ramo unito dopo può alzarla
  assert.ok(a > 0 || b > 3 || (b === 3 && c >= 2), `versione ${versione.join('.')} prima della 0.3.2`);
  assert.match(costruisci, /sh "\$QUI\/sbk-incluso\.sh" "\$SBK_INCLUSO"/);
  assert.match(costruisci, /USCITA="\$PREFISSO-\$VERSIONE-\$COMMIT\$SUFFISSO"/, 'il nome del dmg dice il commit');
  const incluso = leggi('sbk-incluso.sh');
  assert.match(incluso, /^SBK_COMMIT='[0-9a-f]{40}'$/m, 'SBK a un commit intero');
  assert.match(incluso, /^PYTHON_IMPRONTA='[0-9a-f]{64}'$/m, 'Python con la sua impronta');
  // i pacchetti: uno per riga, ognuno con versione esatta e impronta; nessuno che parli con un modello o ne scarichi
  const righe = leggi('sbk-requisiti.txt').split('\n').filter((r) => r.trim() && !r.trim().startsWith('#'));
  const nomi = righe.filter((r) => !r.trim().startsWith('--hash')).map((r) => r.match(/^([A-Za-z0-9_.-]+)==[^\s]+ \\$/)?.[1]);
  assert.ok(nomi.length >= 10 && nomi.every(Boolean), righe.join('\n'));
  assert.equal(righe.filter((r) => /^\s+--hash=sha256:[0-9a-f]{64}$/.test(r)).length, nomi.length, 'ogni pacchetto ha la sua impronta');
  for (const vietato of ['anthropic', 'openai', 'torch', 'sentence-transformers', 'transformers', 'chromadb', 'lancedb', 'google-api-python-client', 'requests', 'httpx']) {
    assert.ok(!nomi.map((n) => n.toLowerCase()).includes(vietato), vietato);
  }
  for (const serve of ['pandas', 'pyarrow', 'numpy', 'rapidfuzz', 'jellyfish', 'python-dotenv', 'networkx', 'scipy']) assert.ok(nomi.includes(serve), serve);
});

test('il freno del cervello con SBK incluso: la cartella dati di SBK resta chiusa, acceso o spento; le parti che escono restano negate anche dal Python dell\'app', (t) => {
  const cartella = cartellaTemporanea(t);
  const app = appFinta(cartella);
  const { config } = installato(cartella, { nellApp: app });
  const datiSbk = config.sbk.cartellaDati;
  const cervello = path.join(cartella, 'Assistente AI', 'programma', 'kit', 'cervello');
  const prova = (z, strumento, ingresso) => giudica({ strumento, ingresso, cartella: cervello }, z).esito;
  const sbkCli = path.join(app.codice, 'tools', 'sbk_cli.py');
  for (const acceso of [true, false]) {
    scriviSceltaSbk(config.cartellaDati, { acceso });
    applicaSbkIncluso(config, { nellApp: app });
    assert.equal(config.sbk.cartellaDati, datiSbk, 'la cartella dati di SBK resta la stessa');
    const z = zone(config, { casa: path.join(cartella, 'casa-finta') });
    assert.equal(prova(z, 'Read', { file_path: path.join(datiSbk, 'sbk.config.json') }), 'nega', `leggere nella cartella di SBK (acceso: ${acceso})`);
    assert.equal(prova(z, 'Write', { file_path: path.join(datiSbk, 'enriched', 'x.parquet'), content: 'x' }), 'nega', `scrivere nella cartella di SBK (acceso: ${acceso})`);
    assert.equal(prova(z, 'Bash', { command: `"${app.python}" "${sbkCli}" pipeline` }), 'nega', 'la pipeline di SBK, dal Python dell\'app');
    assert.equal(prova(z, 'Bash', { command: `"${app.python}" "${sbkCli}" monitor` }), 'nega', 'il monitor di SBK, dal Python dell\'app');
    assert.equal(prova(z, 'Bash', { command: `"${app.python}" "${sbkCli}" decay` }), 'nega', 'il raffreddamento vero, dal Python dell\'app');
  }
});

test('il cervello non legge e non lancia il Python e il codice di SBK dentro l\'app: né con gli strumenti dei file né nel recinto dei comandi', (t) => {
  const cartella = cartellaTemporanea(t);
  const app = appFinta(cartella);
  const { config } = installato(cartella, { nellApp: app });
  const cervello = path.join(cartella, 'Assistente AI', 'programma', 'kit', 'cervello');
  const sbkCli = path.join(app.codice, 'tools', 'sbk_cli.py');
  for (const acceso of [true, false]) {
    scriviSceltaSbk(config.cartellaDati, { acceso });
    applicaSbkIncluso(config, { nellApp: app });
    // il Node dell'app accanto a sbk-incluso: così lo trova anche con SBK spento (nel comando non c'è)
    const z = zone(config, { casa: path.join(cartella, 'casa-finta'), node: path.join(path.dirname(path.dirname(app.base)), 'Helpers', 'node') });
    assert.ok(z.sbkIncluso.includes(path.resolve(app.base)), `sbk-incluso fra le zone chiuse (acceso: ${acceso})`);
    const prova = (strumento, ingresso) => giudica({ strumento, ingresso, cartella: cervello }, z).esito;
    assert.equal(prova('Read', { file_path: sbkCli }), 'nega', `leggere il codice di SBK (acceso: ${acceso})`);
    assert.equal(prova('Grep', { pattern: 'x', path: app.base }), 'nega');
    assert.equal(prova('Write', { file_path: path.join(app.codice, 'x.py'), content: 'x' }), 'nega');
    assert.equal(prova('Bash', { command: `"${app.python}" -c "print(1)"` }), 'nega', 'il Python dell\'app, da solo');
    const regola = regolaDelRecinto(z);
    assert.ok(regola.includes(`(subpath ${JSON.stringify(fs.realpathSync(app.base))})`), 'nel recinto');
    if (sulMac && fs.existsSync(SANDBOX)) {
      const profilo = path.join(cartella, `recinto-${acceso}.sb`);
      fs.writeFileSync(profilo, regola);
      const r = spawnSync(SANDBOX, ['-f', profilo, '/bin/sh', '-c', `: < "${sbkCli}"`], { encoding: 'utf8' });
      assert.notEqual(r.status, 0, 'nel recinto il codice di SBK non si legge');
      const fuori = spawnSync('/bin/sh', ['-c', `: < "${sbkCli}"`], { encoding: 'utf8' });
      assert.equal(fuori.status, 0, 'fuori dal recinto il file c\'è');
    }
  }
});
