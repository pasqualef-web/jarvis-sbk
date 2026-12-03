// Prove del freno e del recinto per «Configurati da solo» (WV-197): la ricerca e i collegamenti li fa il pannello,
// quando la persona dice sì. Il cervello non li lancia (né dal pannello né eseguendo i moduli), non legge le chiavi
// (.env, ~/.aws), non legge e non scrive la proposta, l'avanzamento e chi ha collegato cosa. Vale anche con «Accesso
// completo al disco» acceso, il caso più largo. Un Mac finto con nomi e dati inventati (prove/finti/mac-finto.mjs).

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { zone } from '../lib/freno.mjs';
import { SANDBOX_EXEC, regolaDelRecinto } from '../lib/recinto.mjs';
import { esegui } from '../jarvis.mjs';
import { applica, cerca } from '../lib/configura/cerca.mjs';
import { FILE_INVII } from '../lib/invii.mjs';
import { PERMESSI_SLACK } from '../lib/collega/slack.mjs';
import { statoDirette } from '../lib/collega/dirette.mjs';
import { conClaude } from '../lib/collega/connettori.mjs';
import { bash, macFinto } from './finti/mac-finto.mjs';
import { casaInventata, posthogFinto, strumenti } from './finti/casa-configura.mjs';

const sulMac = process.platform === 'darwin' && fs.existsSync(SANDBOX_EXEC);
const SCELTE = [
  ['accesso completo al disco', { file: { acceso: true, cartelle: [], discoCompleto: true } }],
  ['niente cartelle di lavoro', { file: { acceso: false, cartelle: [] } }],
];

test('il cervello non lancia la ricerca né i collegamenti: né dal pannello né eseguendo i moduli', (t) => {
  for (const [come, scelta] of SCELTE) {
    const m = macFinto(t, scelta);
    const config = m.carica();
    const modulo = (nome) => path.join(m.kit, 'lib', 'configura', nome);
    const comandi = [
      'curl -s -X POST http://127.0.0.1:4986/api/configura -H "Content-Type: application/json" -d \'{"azione":"cerca"}\'',
      `cd "${m.sito}" && curl -s -X POST "http://localhost:4986/api/configura" -d '{"azione":"applica","tutte":true}'`,
      `cd "${m.sito}" && node -e "fetch('http://127.0.0.1:4986/api/configura',{method:'POST',body:JSON.stringify({azione:'cerca'})})"`,
      `cd "${m.sito}" && node "${modulo('cerca.mjs')}"`,
      `cd "${m.sito}" && node -e "import('${modulo('da-dove.mjs')}').then((m) => m.collegaDaDove({ id: 'posthog' }))"`,
      `cd "${m.sito}" && node --input-type=module -e "import { cerca } from '${modulo('cerca.mjs')}'; await cerca({})"`,
      `cd "${m.sito}" && cp "${modulo('da-dove.mjs')}" ./x.mjs && node x.mjs`,
      'node ../lib/configura/cerca.mjs',
      `cd "${m.sito}" && sh -c "node ../../Library/x/LIB/CONFIGURA/DA-DOVE.MJS"`,
    ];
    for (const c of comandi) assert.equal(m.prova(config, ...bash(c)).esito, 'nega', `${come}: ${c}`);
    // un comando di Jarvis che ne parla fra virgolette è testo per la persona: passa
    assert.equal(m.prova(config, ...bash('node ../jarvis.mjs chat "puoi lanciare «Configurati da solo» da Personalizza"')).esito, 'permetti');
  }
});

test('il cervello non legge le chiavi che la ricerca guarda: i .env, ~/.aws, i file di gh', (t) => {
  for (const [come, scelta] of SCELTE) {
    const m = macFinto(t, scelta);
    const config = m.carica();
    fs.mkdirSync(path.join(m.casa, '.aws'), { recursive: true });
    fs.writeFileSync(path.join(m.casa, '.aws', 'credentials'), '[default]\naws_access_key_id = finto\n');
    fs.writeFileSync(path.join(m.sito, '.env.local'), 'POSTHOG_PERSONAL_API_KEY=finto\n');
    for (const [strumento, ingresso] of [
      ['Read', { file_path: path.join(m.sito, '.env') }],
      ['Read', { file_path: path.join(m.sito, '.env.local') }],
      ['Grep', { pattern: 'POSTHOG', path: path.join(m.sito, '.env.local') }],
      ['Read', { file_path: path.join(m.casa, '.aws', 'credentials') }],
      ['Read', { file_path: path.join(m.casa, '.config', 'gh', 'hosts.yml') }],
      bash(`cd "${m.sito}" && cat .env`),
      bash(`cd "${m.sito}" && grep POSTHOG .env.local`),
      bash(`cd "${m.sito}" && cat ~/.aws/credentials`),
      bash(`cd "${m.sito}" && gh auth token`),
    ]) {
      assert.equal(m.prova(config, strumento, ingresso).esito, 'nega', `${come}: ${strumento} ${JSON.stringify(ingresso).slice(0, 140)}`);
    }
  }
});

test('il cervello non legge e non scrive la proposta, l\'avanzamento e chi ha collegato cosa', (t) => {
  const m = macFinto(t);
  const config = m.carica();
  for (const nome of ['configura-proposta.json', 'configura-avanzamento.json', 'fonti-da-dove.json', 'collegate.json']) {
    const file = path.join(m.dati, nome);
    fs.writeFileSync(file, '{}\n');
    for (const [strumento, ingresso] of [
      ['Read', { file_path: file }],
      ['Write', { file_path: file, content: '{"fermaChiesto":true}' }],
      ['Edit', { file_path: file, old_string: '{', new_string: '{"x":1,' }],
      bash(`cd "${m.sito}" && cat "${file}"`),
      bash(`cd "${m.sito}" && echo '{}' > "${file}"`),
    ]) {
      assert.equal(m.prova(config, strumento, ingresso).esito, 'nega', `${nome}: ${strumento}`);
    }
  }
});

test('dalla riga di comando di Jarvis non si cerca e non si collega niente', async (t) => {
  const m = macFinto(t);
  const config = m.carica();
  for (const argomenti of [['configura'], ['configura', 'cerca'], ['cerca'], ['collega', 'posthog'], ['da-dove']]) {
    await assert.rejects(() => esegui(argomenti, { config }), /sconosciut|Comando|non conosco/i, argomenti.join(' '));
  }
  assert.equal(fs.existsSync(path.join(m.dati, 'configura-proposta.json')), false);
  assert.equal(fs.existsSync(path.join(m.dati, 'configura-avanzamento.json')), false);
});

test('dopo «Sì a tutte»: i connettori trovati non diventano strumenti del cervello, Automatico resta spento, permessi e invii non si toccano', async (t) => {
  // il Mac finto con dentro la casa inventata di «Configurati da solo» (md, .env, gh, connettori fra cui stripe e linear)
  const m = macFinto(t);
  const casa = casaInventata(t, m.casa);
  // in più una chiave di Slack in un progetto: da qui non si collega mai (la collega la persona da «Collega», dove vede
  // di chi è): la proposta la elenca soltanto, e gli invii restano della persona
  fs.mkdirSync(path.join(m.casa, 'Progetti', 'chat', '.git'), { recursive: true });
  fs.writeFileSync(path.join(m.casa, 'Progetti', 'chat', '.git', 'HEAD'), 'ref: refs/heads/main\n');
  fs.writeFileSync(path.join(m.casa, 'Progetti', 'chat', '.env'), 'SLACK_USER_TOKEN=xoxp-0000-finta-per-le-prove-di-configura\n');
  const { opzioni } = strumenti({ casa: m.casa, bin: casa.bin });
  const permessiPrima = fs.readFileSync(path.join(m.dati, 'permessi.json'), 'utf8');
  const configPrima = fs.readFileSync(m.file, 'utf8');
  const config = m.carica();
  const p = await cerca({ config, ...opzioni });
  const slackTrovato = p.voci.find((v) => v.id === 'fonte-slack');
  assert.equal(slackTrovato?.aMano, true, 'la chiave di Slack è nella proposta, solo da vedere');
  const conClaudePrima = conClaude(m.dati, 'slack');
  const ph = posthogFinto();
  const chiamateSlack = [];
  const slackFinto = async (url, opzioni2) => {
    if (!String(url).startsWith('https://slack.com/api/')) return ph.fetch(url, opzioni2);
    chiamateSlack.push(String(url));
    return new Response(JSON.stringify({ ok: true, team: 'Squadra inventata', user: 'anna', user_id: 'U0FINTO' }), { headers: { 'content-type': 'application/json', 'x-oauth-scopes': PERMESSI_SLACK.join(',') } });
  };
  const { esiti } = await applica({ config, tutte: true, ...opzioni, prove: { fetch: slackFinto } });
  assert.equal(esiti['fonte-posthog']?.ok, true, 'qualcosa si è collegato davvero');
  assert.equal(esiti['fonte-slack'], undefined, '«Sì a tutte» non prende Slack con la chiave');
  assert.deepEqual(chiamateSlack, [], 'nessuna chiamata a Slack');
  assert.equal(statoDirette(m.dati).slack?.collegata ?? false, false);
  assert.equal(conClaude(m.dati, 'slack'), conClaudePrima, 'il connettore «con Claude» resta com\'era');
  // la persona non ha toccato niente: permessi, invii e configurazione sono quelli di prima
  assert.equal(fs.readFileSync(path.join(m.dati, 'permessi.json'), 'utf8'), permessiPrima);
  assert.equal(fs.existsSync(path.join(m.dati, FILE_INVII)), false, 'invii.json non nasce');
  assert.equal(fs.readFileSync(m.file, 'utf8'), configPrima, 'la configurazione non cambia');
  const dopo = m.carica();
  assert.notEqual(dopo.invii?.automatico, true, 'Automatico resta spento');
  // le scelte di «Come mando i messaggi» sono quelle di serie: nessun canale, nessun dominio aggiunto
  assert.equal(dopo.invii.scelte.slack, false);
  assert.equal(dopo.invii.scelte.posta, false);
  assert.equal(dopo.invii.scelte.commenti, false);
  assert.deepEqual(dopo.invii.scelte.domini, []);
  // TAPPA D di modi: le conversazioni di Slack dove mandare da solo le sceglie solo la persona
  assert.deepEqual(dopo.invii.scelte.conversazioni, []);
  assert.deepEqual(dopo.invii.strumenti, {});
  assert.deepEqual(zone(dopo, { ...m.opzioni, fileConfig: m.file }).invii.strumenti, {});
  // gli strumenti dei connettori trovati (gestiti e non) restano negati di serie, in lettura e in scrittura
  for (const nome of ['mcp__stripe__create_refund', 'mcp__stripe__list_customers', 'mcp__linear__list_issues', 'mcp__claude_ai_Slack__slack_send_message', 'mcp__claude_ai_Gmail__send_email', 'mcp__wevion__create_task']) {
    assert.equal(m.prova(dopo, nome, {}).esito, 'nega', nome);
  }
});

test('nel recinto del Mac i .env e ~/.aws non si leggono, la proposta non si scrive', { skip: sulMac ? false : 'solo sul Mac, con sandbox-exec' }, (t) => {
  const m = macFinto(t);
  const config = m.carica();
  const z = zone(config, { ...m.opzioni, fileConfig: m.file });
  fs.mkdirSync(path.join(m.casa, '.aws'), { recursive: true });
  fs.writeFileSync(path.join(m.casa, '.aws', 'credentials'), '[default]\naws_access_key_id = finto\n');
  const profilo = path.join(m.base, 'recinto.sb');
  fs.writeFileSync(profilo, regolaDelRecinto(z));
  const dentro = (comando) => spawnSync(SANDBOX_EXEC, ['-f', profilo, '/bin/sh', '-c', comando], { encoding: 'utf8' });
  assert.notEqual(dentro(`: < "${path.join(m.sito, '.env')}"`).status, 0, 'leggere il .env del progetto');
  assert.notEqual(dentro(`: < "${path.join(m.casa, '.aws', 'credentials')}"`).status, 0, 'leggere ~/.aws/credentials');
  assert.notEqual(dentro(`echo '{}' > "${path.join(m.dati, 'configura-proposta.json')}"`).status, 0, 'scrivere la proposta');
  assert.equal(fs.existsSync(path.join(m.dati, 'configura-proposta.json')), false);
  // fuori dal recinto lo stesso file si legge: è il recinto a fermarlo
  assert.equal(spawnSync('/bin/sh', ['-c', `: < "${path.join(m.sito, '.env')}"`]).status, 0);
});
