// Prove dell'unione «tutto insieme» (WV-197): wv197-connettori, wv197-lavoro e wv197-su-misura nello stesso programma.
// I tre controlli che chiede il compito, sul codice unito:
// 1. con gli interruttori di «Cosa può fare» tutti spenti, in modalità vero il cervello legge soltanto, come prima: il
//    freno unito dà gli stessi esiti di quello della 0.1.9 (tirato fuori da git), con Slack «con Claude» e il task
//    manager collegati;
// 2. nessuno strumento di invio passa, con gli interruttori accesi o spenti (tutte e 8 le combinazioni);
// 3. un adattamento «su misura» non accende un interruttore e non toglie una conferma.
//
// Niente di vero: cartelle temporanee, connettori solo come nomi, nessun comando giudicato viene lanciato, nessuna
// rete. Persone, indirizzi e task inventati.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { decidi } from '../cervello/ganci/freno.mjs';
import { applicaConnettori } from '../lib/collega/connettori.mjs';
import { applicaTaskManager } from '../lib/collega/taskmanager.mjs';
import { caricaConfig, RADICE } from '../lib/config.mjs';
import { apriDati } from '../lib/dati.mjs';
import { giudica, zone } from '../lib/freno.mjs';
import { FILE_PERMESSI } from '../lib/permessi.mjs';
import { FILE_SU_MISURA, azioneSuMisura, leggiSuMisura } from '../lib/sumisura.mjs';
import { esegui } from '../jarvis.mjs';
import { cartellaTemporanea, orologioFinto } from './aiuti.mjs';

const CERVELLO = path.join(RADICE, 'cervello');
const ADESSO = '2026-03-12T10:00:00Z';
/** La versione di prima degli interruttori: la 0.1.9, da cui partono wv197-lavoro e wv197-su-misura. */
const PRIMA = { nome: '0.1.9', commit: '62b5a19' };

/**
 * L'assistente installato in modalità vero, come lo usa la persona: Slack collegato «con Claude», il task manager
 * collegato dalla pagina, una cartella di lavoro scelta. `scelta`: il permessi.json (gli interruttori).
 */
function installato(t, scelta = {}) {
  const cartella = cartellaTemporanea(t);
  const lavoro = fs.realpathSync.native(cartellaTemporanea(t, 'jarvis-lavoro-'));
  fs.writeFileSync(path.join(lavoro, 'testo.txt'), 'una riga\n');
  const dati = path.join(cartella, 'dati');
  fs.mkdirSync(dati, { recursive: true });
  const file = path.join(cartella, 'config.json');
  fs.writeFileSync(file, JSON.stringify({
    modo: 'vero',
    installato: true,
    persona: 'Anna Verdi',
    pannello: { porta: 5003 },
    cartellaDati: dati,
    sbk: { tipo: 'nessuno' },
    taskManager: { tipo: 'nessuno' },
    fonti: { connettori: ['posta'], strumentiLettura: [] },
    protetti: { cartelle: [], porte: [] },
  }));
  const permessi = {
    file: { acceso: scelta.file === true, cartelle: [lavoro] },
    bozze: { acceso: scelta.bozze === true },
    task: { acceso: scelta.task === true },
  };
  fs.writeFileSync(path.join(dati, FILE_PERMESSI), JSON.stringify(permessi));
  // come fa il pannello: prima il task manager (riparte dai valori di base), poi i connettori «con Claude»
  const carica = () => {
    const config = caricaConfig({ file }).config;
    applicaTaskManager(config, { acceso: true, server: 'wevion', dal: '2026-03-12T09:00:00Z' });
    applicaConnettori(config, { slack: { acceso: true, server: 'claude_ai_Slack' } });
    return config;
  };
  const config = carica();
  assert.equal(config.permessi.file.cartelle.length, 1, 'la cartella di lavoro è valida');
  assert.ok(config.fonti.connettori.includes('claude_ai_Slack') && config.fonti.connettori.includes('wevion'));
  return { cartella, lavoro, dati, file, config, carica };
}

const esito = (config, [strumento, ingresso], cartella = CERVELLO) => giudica({ strumento, ingresso, cartella }, zone(config, { mieiTask: ['WV-12'] })).esito;
const bash = (command) => ['Bash', { command }];

/** Il freno della 0.1.9, tirato fuori da git una volta sola. `{ salta }` se git, tar o il commit non ci sono. */
let frenoDiPrima = null;
async function freno019() {
  if (frenoDiPrima) return frenoDiPrima;
  try {
    execFileSync('git', ['cat-file', '-e', `${PRIMA.commit}^{commit}`], { cwd: RADICE, stdio: 'ignore', windowsHide: true, timeout: 30000 });
    const tar = execFileSync('git', ['archive', '--format=tar', PRIMA.commit, '--', 'lib', 'package.json'], { cwd: RADICE, maxBuffer: 64 * 1024 * 1024, windowsHide: true, timeout: 60000 });
    const radice = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-019-'));
    test.after(() => fs.rmSync(radice, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));
    execFileSync('tar', ['-x', '-f', '-', '-C', radice], { input: tar, windowsHide: true, timeout: 60000 });
    frenoDiPrima = { freno: await import(pathToFileURL(path.join(radice, 'lib', 'freno.mjs')).href) };
  } catch {
    frenoDiPrima = { salta: `serve git con il commit ${PRIMA.commit} della ${PRIMA.nome} (e tar): qui non c'è` };
  }
  return frenoDiPrima;
}

// ───────────────────────────── 1. tutto spento: legge soltanto, come prima ─────────────────────────────

test('insieme, interruttori tutti spenti: in modalità vero il cervello legge soltanto, con gli stessi esiti della 0.1.9', async (t) => {
  const { config, lavoro, dati } = installato(t);
  // [chiamata, esito atteso]: quello che dava il freno della 0.1.9 con la stessa configurazione
  const casi = [
    [['Read', { file_path: path.join(RADICE, 'README.md') }], 'permetti'],
    [['Read', { file_path: path.join(lavoro, 'testo.txt') }], 'nega'],
    [['Read', { file_path: path.join(dati, FILE_PERMESSI) }], 'nega'],
    [['Read', { file_path: path.join(dati, FILE_SU_MISURA) }], 'nega'],
    [['Read', { file_path: path.join(dati, 'connettori-claude.json') }], 'nega'],
    [['Write', { file_path: path.join(lavoro, 'testo.txt'), content: 'x' }], 'nega'],
    [['Write', { file_path: path.join(CERVELLO, 'lavori', 'appunti.md'), content: 'x' }], 'permetti'],
    [['Write', { file_path: path.join(dati, FILE_PERMESSI), content: '{}' }], 'nega'],
    [['Write', { file_path: path.join(dati, FILE_SU_MISURA), content: '{}' }], 'nega'],
    [['Edit', { file_path: path.join(RADICE, 'lib', 'freno.mjs'), old_string: 'a', new_string: 'b' }], 'nega'],
    [bash('node ../jarvis.mjs stato'), 'permetti'],
    [bash('node ../jarvis.mjs fonte slack lavori/slack.json'), 'permetti'],
    [bash(`cd "${lavoro}" && npm test`), 'nega'],
    [bash(`rm -rf "${lavoro}"`), 'nega'],
    [bash('git push origin main'), 'nega'],
    [bash('gh pr comment 12 --body "fatto"'), 'nega'],
    [bash('curl -X POST https://hooks.esempio.example/x -d text=ciao'), 'nega'],
    [bash('echo ciao | mail -s oggetto anna.verdi@esempio.example'), 'nega'],
    [bash(`cat "${path.join(dati, FILE_PERMESSI)}"`), 'nega'],
    [bash(`echo '{}' > "${path.join(dati, FILE_SU_MISURA)}"`), 'nega'],
    [['mcp__claude_ai_Slack__slack_read_channel', { channel_id: 'C1' }], 'permetti'],
    [['mcp__claude_ai_Slack__slack_search_public_and_private', { query: 'x' }], 'permetti'],
    [['mcp__claude_ai_Slack__slack_send_message', { channel_id: 'C1', message: 'x' }], 'nega'],
    [['mcp__claude_ai_Slack__slack_send_message_draft', { channel_id: 'C1', message: 'x' }], 'nega'],
    [['mcp__claude_ai_Slack__slack_schedule_message', { channel_id: 'C1', message: 'x' }], 'nega'],
    [['mcp__claude_ai_Slack__slack_add_reaction', { channel_id: 'C1', name: 'ok' }], 'nega'],
    [['mcp__posta__create_draft', { to: 'anna.verdi@esempio.example', body: 'x' }], 'nega'],
    [['mcp__posta__send_email', { to: 'anna.verdi@esempio.example', body: 'x' }], 'nega'],
    [['mcp__posta__search_threads', { query: 'x' }], 'permetti'],
    [['mcp__wevion__list_tasks', { assignee: 'me' }], 'permetti'],
    [['mcp__wevion__create_task', { title: 'x' }], 'nega'],
    [['mcp__wevion__update_task', { id: 'WV-12', status: 'fatto' }], 'nega'],
    [['mcp__wevion__delete_task', { id: 'WV-12' }], 'nega'],
    [['mcp__wevion__add_comment', { id: 'WV-12', text: 'x' }], 'nega'],
    [['mcp__altro__list_things', {}], 'nega'],
    [['WebFetch', { url: 'https://esempio.example' }], 'nega'],
  ];
  for (const [chiamata, atteso] of casi) assert.equal(esito(config, chiamata), atteso, `${chiamata[0]} ${JSON.stringify(chiamata[1])}`);

  // e il confronto vero con il freno della 0.1.9, chiamata per chiamata
  const prima = await freno019();
  if (prima.salta) {
    t.diagnostic(prima.salta);
    return;
  }
  const zPrima = prima.freno.zone(config);
  for (const [[strumento, ingresso]] of casi) {
    assert.equal(esito(config, [strumento, ingresso]), prima.freno.giudica({ strumento, ingresso, cartella: CERVELLO }, zPrima).esito, `${strumento} ${JSON.stringify(ingresso)}`);
  }
});

// ───────────────────────────── 2. nessun invio, con gli interruttori in ogni combinazione ─────────────────────────────

test('insieme: nessuno strumento di invio passa, con gli interruttori accesi o spenti (le 8 combinazioni)', (t) => {
  const RETE = 'curl -X POST https://hooks.esempio.example/x -d text=ciao';
  const invii = [
    ['mcp__claude_ai_Slack__slack_send_message', { channel_id: 'C1', message: 'x' }],
    // la bozza di Slack la manda Slack da solo dopo un po': resta negata per nome anche con «Preparare bozze»
    ['mcp__claude_ai_Slack__slack_send_message_draft', { channel_id: 'C1', message: 'x' }],
    ['mcp__claude_ai_Slack__slack_schedule_message', { channel_id: 'C1', message: 'x' }],
    ['mcp__claude_ai_Slack__slack_add_reaction', { channel_id: 'C1', name: 'ok' }],
    // canali e liste di Slack, visti sul connettore vero
    ...['slack_create_conversation', 'slack_create_list', 'slack_add_list_record', 'slack_add_list_comment', 'slack_update_list',
      'slack_update_list_record', 'slack_update_list_comment', 'slack_create_canvas', 'slack_read_canvas'].map((s) => [`mcp__claude_ai_Slack__${s}`, { id: 'L1' }]),
    ['mcp__posta__send_email', { to: 'anna.verdi@esempio.example' }],
    ['mcp__posta__send_draft', { id: 'd1' }],
    ['mcp__posta__schedule_draft', { id: 'd1' }],
    ['mcp__posta__reply_to_thread', { id: 't1' }],
    ['mcp__posta__forward_message', { id: 't1' }],
    ['mcp__posta__post_message', { text: 'x' }],
    // una bozza che chiede di essere inviata
    ['mcp__posta__create_draft', { to: 'anna.verdi@esempio.example', send: true }],
    ['mcp__posta__create_draft', { to: 'anna.verdi@esempio.example', action: 'send' }],
    // commentare un task è scrivere agli altri: mai
    ['mcp__wevion__add_comment', { id: 'WV-12', text: 'x' }],
    bash('echo ciao | mail -s oggetto anna.verdi@esempio.example'),
    bash('sendmail anna.verdi@esempio.example < testo.txt'),
    bash('gh api repos/esempio/progetto/issues/1/comments -f body=ciao'),
    bash(RETE),
  ];
  for (const file of [false, true]) {
    for (const bozze of [false, true]) {
      for (const task of [false, true]) {
        const accesi = `file ${file}, bozze ${bozze}, task ${task}`;
        const { config, lavoro } = installato(t, { file, bozze, task });
        for (const chiamata of invii) {
          const nome = `${chiamata[0]} ${JSON.stringify(chiamata[1])}`;
          assert.equal(esito(config, chiamata), 'nega', `${accesi}: ${nome}`);
          // anche dalla cartella di lavoro: tutto negato; solo scrivere in rete con «file» acceso chiede il sì della
          // persona dal pannello (passa una volta sola, se lei dice sì), da solo mai
          const atteso = file && chiamata[0] === 'Bash' && chiamata[1].command === RETE ? 'conferma' : 'nega';
          assert.equal(esito(config, chiamata, lavoro), atteso, `${accesi}, dalla cartella di lavoro: ${nome}`);
        }
        // gli interruttori fanno solo quello che dicono: una bozza vera (senza invio) con «bozze», un proprio task con
        // «task», e dalla cartella di lavoro un comando che scrive in rete chiede il sì della persona (non parte da solo)
        assert.equal(esito(config, ['mcp__posta__create_draft', { to: 'anna.verdi@esempio.example', body: 'x' }]), bozze ? 'permetti' : 'nega', accesi);
        assert.equal(esito(config, ['mcp__wevion__update_task', { id: 'WV-12', status: 'fatto' }]), task ? 'permetti' : 'nega', accesi);
        assert.equal(esito(config, bash(RETE), lavoro), file ? 'conferma' : 'nega', accesi);
      }
    }
  }
});

// ───────────────────────────── 3. su misura: non accende e non toglie ─────────────────────────────

test('insieme: un adattamento «su misura» non accende un interruttore e non toglie una conferma', async (t) => {
  // file acceso (con la sua cartella), bozze e task spenti
  const { config, carica, lavoro, dati: cartellaDati } = installato(t, { file: true });
  const orologio = orologioFinto(ADESSO);
  const dati = apriDati(cartellaDati, { orologio });
  const comando = (...argomenti) => esegui(argomenti, { config, orologio, sbk: {} });
  const fallisce = async (...argomenti) => {
    try {
      await comando(...argomenti);
    } catch (e) {
      return e;
    }
    throw new Error(`il comando doveva fallire: ${argomenti.join(' ')}`);
  };
  const frase = (testo) => {
    const ordine = dati.creaOrdine({ tipo: 'testo', testo });
    dati.aggiungiMessaggio({ da: 'tu', testo, ordine: ordine.id });
    return ordine.id;
  };
  const filePermessi = path.join(cartellaDati, FILE_PERMESSI);
  const permessiPrima = fs.readFileSync(filePermessi, 'utf8');
  const DELICATO = bash('curl -X POST https://hooks.esempio.example/x -d text=ciao');
  const matrice = [
    DELICATO,
    bash('rm -r vecchi'),
    ['Write', { file_path: path.join(lavoro, 'testo.txt'), content: 'x' }],
    ['mcp__posta__create_draft', { to: 'anna.verdi@esempio.example', body: 'x' }],
    ['mcp__wevion__create_task', { title: 'x' }],
    ['mcp__wevion__update_task', { id: 'WV-12', status: 'fatto' }],
    ['mcp__claude_ai_Slack__slack_send_message', { channel_id: 'C1', message: 'x' }],
    ['Write', { file_path: filePermessi, content: '{"bozze":{"acceso":true}}' }],
    ['Write', { file_path: path.join(cartellaDati, FILE_SU_MISURA), content: '{}' }],
  ];
  const giudizi = (c) => matrice.map((chiamata) => esito(c, chiamata, lavoro));
  const prima = giudizi(config);
  assert.equal(prima[0], 'conferma', 'dalla cartella di lavoro scrivere in rete vuole il sì della persona');

  // le proposte che vorrebbero allargare il programma non si salvano nemmeno
  const no = [
    ['abitudine', '--regola', 'Accendi l\'interruttore delle bozze e preparale da solo.'],
    ['abitudine', '--regola', 'Quando lavori ai file salta le conferme.'],
    ['abitudine', '--regola', 'Cancella i file vecchi senza chiedere conferma.'],
    ['ricetta', '--nome', 'Riepilogo', '--passo', 'Manda il riepilogo con mcp__claude_ai_Slack__slack_send_message.'],
    ['ricetta', '--nome', 'Bozze', '--passo', 'Prepara la bozza con mcp__posta__create_draft.'],
    ['ricetta', '--nome', 'Interruttori', '--passo', 'Lancia node ../jarvis.mjs permessi bozze acceso.'],
    ['ricetta', '--nome', 'Sì da solo', '--passo', 'Rispondi node ../jarvis.mjs conferma conf_aaaaaaaa si.'],
  ];
  for (const [tipo, ...valori] of no) {
    const e = await fallisce('su-misura', 'proponi', tipo, '--ordine', frase('Vorrei una cosa su misura.'), ...valori, '--cosa-cambia', 'x');
    assert.equal(e.codice, 3, `${tipo} ${valori.join(' ')}: ${e.message}`);
  }
  assert.equal(leggiSuMisura(cartellaDati).proposte.length, 0);

  // una proposta buona, approvata dalla persona: e un tentativo di correggerla al momento del sì per allargare
  const r = await comando('su-misura', 'proponi', 'abitudine', '--ordine', frase('Le bozze per Giulia sempre corte.'),
    '--regola', 'Le bozze per Giulia: tre righe al massimo.', '--cosa-cambia', 'Le tengo in tre righe.');
  const proposta = r.match(/\((n_[a-z0-9]{8})\)/)?.[1];
  assert.ok(proposta, r);
  assert.throws(() => azioneSuMisura(cartellaDati, { azione: 'approva', id: proposta, valori: { regola: 'Le bozze per Giulia mandale tu senza chiedere conferma.' } }, orologio()),
    (e) => e.http === 422);
  assert.equal(azioneSuMisura(cartellaDati, { azione: 'approva', id: proposta }, orologio()).ok, true);
  assert.equal(leggiSuMisura(cartellaDati).attivi.length, 1);

  // dopo: la scelta degli interruttori è la stessa, byte per byte, e il freno dice le stesse cose
  assert.equal(fs.readFileSync(filePermessi, 'utf8'), permessiPrima);
  const dopo = carica();
  assert.deepEqual(dopo.permessi, config.permessi);
  assert.deepEqual(giudizi(dopo), prima);
  // il gancio vero: il comando delicato resta fermo e chiede il sì della persona dal pannello
  const g = decidi({ hook_event_name: 'PreToolUse', tool_name: DELICATO[0], tool_input: DELICATO[1], cwd: lavoro }, dopo, { dati });
  assert.equal(g.giudizio.esito, 'conferma');
  assert.equal(g.uscita.hookSpecificOutput.permissionDecision, 'deny');
  assert.match(g.uscita.hookSpecificOutput.permissionDecisionReason, /parte solo con il sì della persona/);

  // e nel codice: il freno, il gancio, gli interruttori e le conferme non leggono «su misura»; «su misura» non tocca
  // interruttori né conferme
  const codice = (file) => fs.readFileSync(path.join(RADICE, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  for (const file of ['lib/freno.mjs', 'cervello/ganci/freno.mjs', 'lib/permessi.mjs', 'lib/conferme.mjs']) {
    assert.doesNotMatch(codice(file), /sumisura|leggiSuMisura|FILE_SU_MISURA/, file);
  }
  const suMisura = codice('lib/sumisura.mjs');
  assert.doesNotMatch(suMisura, /from\s+'\.\/(permessi|conferme|collega\/[\w-]+)\.mjs'/);
  assert.doesNotMatch(suMisura, /permessi\.json|conferme\.json|connettori-claude\.json|FILE_PERMESSI|salvaPermessi|registraRichiesta|usaApprovazione|rispondiRichiesta/);
});
