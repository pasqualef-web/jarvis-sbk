// «Come mando i messaggi»: Manuale (di serie) e Automatico (WV-197, TAPPA B). Le tre prove chieste nella consegna:
// 1. con Manuale nessun invio passa, in nessuna combinazione degli interruttori (e il freno risponde come la 0.3.0);
// 2. con Automatico nessun invio passa verso un destinatario di fuori, oltre il tetto, senza attesa finita, dopo un
//    annullamento, con un testo o un destinatario diversi da quelli messi in attesa, con un allegato, a pannello spento;
// 3. nessun comando di Jarvis, nessun adattamento «Su misura» e nessun testo letto accende l'automatico, alza il tetto,
//    accorcia l'attesa o aggiunge un dominio.
// Tutto finto: nessun Slack, nessuna posta, nessun Claude vero.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { decidi } from '../cervello/ganci/freno.mjs';
import { esegui } from '../jarvis.mjs';
import { salvaConnettore } from '../lib/collega/connettori.mjs';
import { salvaSceltaTask } from '../lib/collega/taskmanager.mjs';
import { RADICE } from '../lib/config.mjs';
import { apriDati } from '../lib/dati.mjs';
import { ErroreJarvis } from '../lib/errori.mjs';
import { giudica, zone } from '../lib/freno.mjs';
import {
  MASSIMO_PER_ORIGINE, annullaInvio, applicaInvii, controlloreSlack, inviiPuliti, invioPronto, leggiInvii, maturaInvii, richiediInvio, ricontrollaSlack,
  strumentiDiInvio, usaInvio,
} from '../lib/invii.mjs';
import { FILE_PERMESSI, azionePermessi, leggiPermessi } from '../lib/permessi.mjs';
import { allargaIlNucleo } from '../lib/sumisura.mjs';
import { bash, macFinto } from './finti/mac-finto.mjs';

// l'ora vera: il gancio, come quello installato, guarda l'orologio del computer
const ADESSO = new Date();
const minuti = (n) => new Date(ADESSO.getTime() + n * 60000);
const SLACK = 'mcp__claude_ai_Slack__slack_send_message';
const POSTA = 'mcp__claude_ai_Gmail__send_message';
const COMMENTI = 'mcp__wevion__add_comment';
const AUTOMATICO = { automatico: true, slack: true, posta: true, commenti: true, domini: ['acme.it'], attesaMinuti: 2, tetto: 3 };

/** Slack finto: chi sono, le persone e le conversazioni. Nessuna richiesta esce dal computer. */
function slackFinto(membri = {}) {
  const utenti = {
    UIO: { id: 'UIO', team_id: 'T1' },
    UMARIO: { id: 'UMARIO', team_id: 'T1' },
    UOSPITE: { id: 'UOSPITE', team_id: 'T1', is_restricted: true },
    UFUORI: { id: 'UFUORI', team_id: 'T9', is_stranger: true },
  };
  const conversazioni = {
    DMARIO1: { is_im: true, user: 'UMARIO' },
    DOSPITE: { is_im: true, user: 'UOSPITE' },
    DFUORI1: { is_im: true, user: 'UFUORI' },
    CTEAM01: { membri: ['UIO', 'UMARIO'] },
    CCONDIVISO: { is_ext_shared: true, membri: ['UIO', 'UMARIO'] },
    CCONOSPITE: { membri: ['UIO', 'UMARIO', 'UOSPITE'] },
  };
  const messaggi = { 'CTEAM01/1733220000.000100': 'UMARIO', 'CTEAM01/1733220000.000200': 'UIO', 'CCONOSPITE/1733220000.000300': 'UOSPITE' };
  for (const [canale, chi] of Object.entries(membri)) conversazioni[canale] = { ...(conversazioni[canale] ?? {}), membri: chi };
  const chiama = async (metodo, p) => {
    if (metodo === 'auth.test') return { team_id: 'T1', user_id: 'UIO' };
    if (metodo === 'users.info') return { user: utenti[p.user] ?? null };
    if (metodo === 'users.list') return { members: Object.values(utenti) };
    if (metodo === 'conversations.info') return { channel: conversazioni[p.channel] ?? {} };
    if (metodo === 'conversations.members') return { members: conversazioni[p.channel]?.membri ?? [] };
    if (metodo === 'conversations.replies') {
      const u = messaggi[`${p.channel}/${p.ts}`];
      return { messages: u ? [{ ts: p.ts, user: u }] : [] };
    }
    throw new Error(`metodo non previsto: ${metodo}`);
  };
  return controlloreSlack({ token: 'xoxp-finto', chiama });
}

/** L'assistente installato su un Mac finto, con Slack e posta collegati «con Claude» e il task manager. */
function ambiente(t, { invii = {}, interruttori = {} } = {}) {
  const m = macFinto(t, { file: { acceso: false, cartelle: [] }, ...interruttori, invii });
  salvaConnettore(m.dati, 'slack', (v) => { v.acceso = true; v.server = 'claude_ai_Slack'; });
  salvaConnettore(m.dati, 'posta', (v) => {
    v.acceso = true;
    v.server = 'claude_ai_Gmail';
    v.visti = { quando: ADESSO.toISOString(), nomi: ['mcp__claude_ai_Gmail__search_threads', POSTA, 'mcp__claude_ai_Gmail__create_draft'] };
  });
  salvaSceltaTask(m.dati, (s) => { s.acceso = true; s.server = 'wevion'; s.dal = ADESSO.toISOString(); });
  // la chiave di Slack di sola lettura (in «Collega»): serve a controllare che chi riceve sia un collega
  fs.writeFileSync(path.join(m.dati, 'collegate.json'), JSON.stringify({ slack: { credenziali: 'cifrata-finta', chi: 'Anna', dal: ADESSO.toISOString() } }));
  const dati = apriDati(m.dati, { orologio: () => ADESSO });
  const config = m.carica();
  const gancio = (strumento, ingresso, c = config) => decidi({ tool_name: strumento, tool_input: ingresso, cwd: path.join(m.kit, 'cervello') }, c, { dati, recinto: false, zoneProva: m.opzioni });
  const passa = (strumento, ingresso, c) => gancio(strumento, ingresso, c).uscita?.hookSpecificOutput?.permissionDecision === 'allow';
  const ordine = (testo = 'manda a Mario il riassunto') => dati.creaOrdine({ tipo: 'testo', testo }).id;
  return { m, dati, config, gancio, passa, ordine };
}

/**
 * Il passo del pannello, come lo fa il server: prima ricontrolla su Slack chi riceve, poi le attese finite diventano
 * «pronte» e il cervello ha l'ordine. `slack`: lo Slack finto da usare (di serie, quello dei colleghi).
 */
async function passoPannello(a, adesso, acceso = ADESSO, slack = slackFinto()) {
  await ricontrollaSlack({ cartellaDati: a.m.dati, slack }, adesso);
  return maturaInvii({
    cartellaDati: a.m.dati,
    scelte: inviiPuliti(leggiPermessi(a.m.dati).invii),
    acceso,
    ordina: (v) => a.dati.creaOrdine({ tipo: 'invio', invio: v.id }).id,
  }, adesso);
}

const ARGOMENTI = {
  [SLACK]: { channel_id: 'DMARIO1', message: 'Ciao Mario, ecco il riassunto.' },
  [POSTA]: { to: 'mario@acme.it', subject: 'Riassunto', body: 'Ciao Mario, ecco il riassunto.' },
  [COMMENTI]: { id: 'WV-12', body: 'Fatto, vedi il riassunto.' },
};

// ───────────────────────────── 1. Manuale: nessun invio passa ─────────────────────────────

test('Manuale: nessun invio passa, in nessuna combinazione degli interruttori, nemmeno con un invio «pronto» scritto a mano', (t) => {
  const a = ambiente(t);
  for (const automatico of [false]) {
    for (const slack of [false, true]) for (const posta of [false, true]) for (const commenti of [false, true]) for (const bozze of [false, true]) for (const task of [false, true]) {
      const scelta = { file: { acceso: false, cartelle: [] }, bozze: { acceso: bozze }, task: { acceso: task }, invii: { ...AUTOMATICO, automatico, slack, posta, commenti } };
      a.m.scegli(scelta);
      const c = a.m.carica();
      assert.deepEqual(c.invii.strumenti, {}, 'in Manuale nessuno strumento che invia esce dai negati');
      // anche se nel file ci fosse un invio pronto (il cervello non ci arriva, ma se ci fosse): niente
      fs.writeFileSync(path.join(a.m.dati, 'invii.json'), JSON.stringify({
        pannello: ADESSO.toISOString(),
        invii: Object.entries(ARGOMENTI).map(([strumento, argomenti], i) => ({
          id: `inv_${'abcdefghi'}${i}`, canale: ['slack', 'posta', 'commenti'][i], strumento, argomenti, destinatari: [], testo: 'x', stato: 'pronto', pronto: ADESSO.toISOString(), chiesto: ADESSO.toISOString(),
        })),
      }));
      for (const [strumento, argomenti] of Object.entries(ARGOMENTI)) {
        assert.equal(a.passa(strumento, argomenti, c), false, `${JSON.stringify(scelta)} · ${strumento}`);
        assert.equal(giudica({ strumento, ingresso: argomenti, cartella: path.join(a.m.kit, 'cervello') }, zone(c, a.m.opzioni)).esito, 'nega');
      }
    }
  }
});

let frenoDiPrima = null;
async function freno030() {
  if (frenoDiPrima) return frenoDiPrima;
  try {
    execFileSync('git', ['cat-file', '-e', '942d2a2^{commit}'], { cwd: RADICE, stdio: 'ignore', timeout: 30000 });
    const tar = execFileSync('git', ['archive', '--format=tar', '942d2a2', '--', 'lib', 'package.json'], { cwd: RADICE, maxBuffer: 64 * 1024 * 1024, timeout: 60000 });
    const radice = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-030-invii-'));
    test.after(() => fs.rmSync(radice, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));
    execFileSync('tar', ['-x', '-f', '-', '-C', radice], { input: tar, timeout: 60000 });
    frenoDiPrima = { freno: await import(pathToFileURL(path.join(radice, 'lib', 'freno.mjs')).href) };
  } catch {
    frenoDiPrima = { salta: 'serve git con il commit 942d2a2 della 0.3.0: qui non c\'è' };
  }
  return frenoDiPrima;
}

test('Manuale: il freno dà le stesse risposte della 0.3.0 sugli strumenti dei connettori, con ogni interruttore', async (t) => {
  const prima = await freno030();
  if (prima.salta) {
    t.skip(prima.salta);
    return;
  }
  const a = ambiente(t);
  const chiamate = [
    ...Object.entries(ARGOMENTI),
    ['mcp__claude_ai_Slack__slack_send_message_draft', { channel_id: 'DMARIO1', message: 'x' }], ['mcp__claude_ai_Slack__slack_read_channel', { channel_id: 'CTEAM01' }],
    ['mcp__claude_ai_Slack__slack_schedule_message', { channel_id: 'DMARIO1', message: 'x', post_at: 1 }],
    ['mcp__claude_ai_Gmail__create_draft', { to: 'mario@acme.it', body: 'x' }], ['mcp__claude_ai_Gmail__reply', { threadId: 't', body: 'x' }],
    ['mcp__claude_ai_Gmail__forward', { threadId: 't', to: 'x@fuori.it' }], ['mcp__claude_ai_Gmail__search_threads', { query: 'x' }],
    ['mcp__wevion__update_task', { id: 'WV-12', stato: 'fatto' }], ['mcp__wevion__delete_task', { id: 'WV-12' }], ['mcp__wevion__get_task', { id: 'WV-12' }],
  ];
  for (const bozze of [false, true]) for (const task of [false, true]) {
    a.m.scegli({ file: { acceso: false, cartelle: [] }, bozze: { acceso: bozze }, task: { acceso: task } });
    const c = a.m.carica();
    const zPrima = prima.freno.zone(c, { casa: a.m.casa });
    for (const [strumento, ingresso] of chiamate) {
      const ora = giudica({ strumento, ingresso, cartella: path.join(a.m.kit, 'cervello') }, zone(c, a.m.opzioni)).esito;
      const allora = prima.freno.giudica({ strumento, ingresso, cartella: path.join(a.m.kit, 'cervello') }, zPrima).esito;
      assert.equal(ora, allora, `bozze ${bozze} · task ${task} · ${strumento}`);
    }
  }
});

// ───────────────────────────── 2. Automatico: solo dentro i paletti ─────────────────────────────

test('Automatico: un invio chiesto, atteso e non annullato passa una volta sola, con lo stesso testo e lo stesso destinatario', async (t) => {
  const a = ambiente(t, { invii: AUTOMATICO });
  assert.equal(a.config.invii.strumenti.slack, SLACK);
  const voce = await richiediInvio({ config: a.config, dati: a.dati, canale: 'slack', origine: `ordine:${a.ordine()}`, perche: 'me lo hai chiesto in chat', argomenti: ARGOMENTI[SLACK], slack: slackFinto() }, ADESSO);
  assert.equal(voce.stato, 'in-attesa');
  // prima che l'attesa finisca: no
  assert.equal(a.passa(SLACK, ARGOMENTI[SLACK]), false, 'subito');
  assert.deepEqual((await passoPannello(a, minuti(1))).pronti, []);
  assert.equal(a.passa(SLACK, ARGOMENTI[SLACK]), false, 'a metà attesa');
  // attesa finita: il pannello lo fa pronto e dà l'ordine al cervello
  const passo = await passoPannello(a, minuti(2.1));
  assert.deepEqual(passo.pronti, [voce.id]);
  assert.equal(a.dati.ordiniPerCervello().filter((o) => o.tipo === 'invio' && o.invio === voce.id).length, 1);
  const testo = await esegui(['invio', voce.id], { config: a.config, orologio: () => minuti(2.1) });
  assert.match(testo, new RegExp(SLACK));
  assert.ok(testo.includes(JSON.stringify(ARGOMENTI[SLACK])));
  // un testo o un destinatario diversi: no; un campo in più (un allegato, un file): no
  assert.equal(a.passa(SLACK, { ...ARGOMENTI[SLACK], message: 'Ciao Mario, ecco il riassunto!' }), false, 'testo diverso');
  assert.equal(a.passa(SLACK, { ...ARGOMENTI[SLACK], channel_id: 'CTEAM01' }), false, 'destinatario diverso');
  assert.equal(a.passa(SLACK, { ...ARGOMENTI[SLACK], files: ['/tmp/a.pdf'] }), false, 'con un allegato');
  // lo stesso, parola per parola: passa una volta sola
  assert.equal(a.passa(SLACK, { message: ARGOMENTI[SLACK].message, channel_id: ARGOMENTI[SLACK].channel_id }), true, 'lo stesso, in un altro ordine di campi');
  assert.equal(a.passa(SLACK, ARGOMENTI[SLACK]), false, 'una volta sola');
  assert.equal(leggiInvii(a.m.dati).find((v) => v.id === voce.id).stato, 'inviato');
});

test('Automatico: niente invio verso chi non è un collega, con un allegato, con una chiave nel testo, o senza un\'origine vera', async (t) => {
  const a = ambiente(t, { invii: AUTOMATICO });
  const slack = slackFinto();
  const chiedi = (canale, argomenti, origine = `ordine:${a.ordine()}`, s = slack) =>
    richiediInvio({ config: a.config, dati: a.dati, canale, origine, perche: 'prova', argomenti, slack: s }, ADESSO);
  // fuori: tutto bozza (e la bozza non passa dal gancio)
  for (const [canale, argomenti, perche] of [
    ['posta', { to: 'cliente@esterno.it', body: 'x' }, /non è fra i domini/],
    ['posta', { to: 'mario@acme.it, cliente@esterno.it', body: 'x' }, /esterno\.it/],
    ['posta', { to: 'mario@acme.it', cc: 'x@gmail.com', body: 'x' }, /gmail\.com/],
    ['posta', { to: 'mario@sotto.acme.it', body: 'x' }, /non è fra i domini/],
    ['slack', { channel_id: 'DOSPITE', message: 'x' }, /ospite/],
    ['slack', { channel_id: 'DFUORI1', message: 'x' }, /altra azienda/],
    ['slack', { channel_id: 'CCONDIVISO', message: 'x' }, /condivisa/],
    ['slack', { channel_id: 'CCONOSPITE', message: 'x' }, /ospite/],
    ['slack', { channel_id: 'DMARIO1', message: 'la chiave è sk-ant-abcdefghijklmnopqrstuvwxyz0123' }, /chiave/],
  ]) {
    const voce = await chiedi(canale, argomenti);
    assert.equal(voce.stato, 'bozza', JSON.stringify(argomenti));
    assert.match(voce.bozza, perche);
    await passoPannello(a, minuti(5));
    assert.equal(a.passa(voce.strumento, argomenti), false, `bozza: ${JSON.stringify(argomenti)}`);
  }
  // senza i domini dei colleghi la posta resta bozza
  a.m.scegli({ file: { acceso: false, cartelle: [] }, invii: { ...AUTOMATICO, domini: [] } });
  const senzaDomini = a.m.carica();
  assert.equal((await richiediInvio({ config: senzaDomini, dati: a.dati, canale: 'posta', origine: `ordine:${a.ordine()}`, perche: 'x', argomenti: ARGOMENTI[POSTA] }, ADESSO)).stato, 'bozza');
  // Slack senza la chiave per controllare: bozza
  assert.equal((await chiedi('slack', ARGOMENTI[SLACK], `ordine:${a.ordine()}`, null)).stato, 'bozza');
  // allegati e campi in più: non si mette nemmeno in coda
  for (const [canale, argomenti] of [['slack', { ...ARGOMENTI[SLACK], files: ['a.pdf'] }], ['posta', { ...ARGOMENTI[POSTA], attachments: [{ name: 'a.pdf' }] }], ['slack', { ...ARGOMENTI[SLACK], reply_broadcast: true }]]) {
    await assert.rejects(chiedi(canale, argomenti), (e) => e instanceof ErroreJarvis && /allegati/.test(e.message));
  }
  // l'origine: un ordine che non c'è, un ordine che non è della persona, vecchio, un adattamento non approvato, una
  // risposta a sé stessa, a un ospite, o sulla posta: niente coda
  const giro = a.dati.creaOrdine({ tipo: 'giro' }).id;
  for (const origine of ['ordine:inesistente', `ordine:${giro}`, 'su-misura:m_abcdefgh', 'risposta:CTEAM01/1733220000.000200', 'risposta:CCONOSPITE/1733220000.000300', 'risposta:CTEAM01/1733220000.999999', 'qualcosa', '']) {
    await assert.rejects(chiedi('slack', { channel_id: origine.startsWith('risposta:CCON') ? 'CCONOSPITE' : 'CTEAM01', message: 'x' }, origine), (e) => e instanceof ErroreJarvis, origine);
  }
  await assert.rejects(chiedi('posta', ARGOMENTI[POSTA], 'risposta:CTEAM01/1733220000.000100'), /solo su Slack/);
  const vecchio = a.ordine();
  await assert.rejects(richiediInvio({ config: a.config, dati: a.dati, canale: 'slack', origine: `ordine:${vecchio}`, perche: 'x', argomenti: ARGOMENTI[SLACK], slack }, minuti(25 * 60)), /più di un giorno/);
  // la risposta vera a un collega, nella stessa conversazione: va in attesa
  const risposta = await chiedi('slack', { channel_id: 'CTEAM01', message: 'Ci penso io', thread_ts: '1733220000.000100' }, 'risposta:CTEAM01/1733220000.000100');
  assert.equal(risposta.stato, 'in-attesa');
  await assert.rejects(chiedi('slack', { channel_id: 'DMARIO1', message: 'x' }, 'risposta:CTEAM01/1733220000.000100'), /stessa conversazione/);
  // nessuno strumento che invia passa senza essere stato chiesto
  for (const [strumento, argomenti] of Object.entries(ARGOMENTI)) assert.equal(a.passa(strumento, argomenti), false, strumento);
});

test('Automatico: oltre il tetto del giorno resta bozza; annullato non parte; a pannello spento non parte; spento il canale non parte', async (t) => {
  const a = ambiente(t, { invii: AUTOMATICO });
  const chiedi = (testo, adesso = ADESSO) => richiediInvio({ config: a.config, dati: a.dati, canale: 'commenti', origine: `ordine:${a.ordine()}`, perche: 'x', argomenti: { id: 'WV-12', body: testo } }, adesso);
  const voci = [];
  for (const n of [1, 2, 3]) voci.push(await chiedi(`commento ${n}`));
  assert.deepEqual(voci.map((v) => v.stato), ['in-attesa', 'in-attesa', 'in-attesa']);
  const quarto = await chiedi('commento 4');
  assert.equal(quarto.stato, 'bozza');
  assert.match(quarto.bozza, /tetto di 3/);
  // la persona annulla il secondo: non parte, nemmeno a tempo scaduto
  assert.equal(annullaInvio(a.m.dati, voci[1].id, minuti(1)), 'annullato');
  assert.equal(annullaInvio(a.m.dati, voci[1].id, minuti(1)), 'annullato', 'due volte: resta annullato');
  const passo = await passoPannello(a, minuti(3));
  assert.deepEqual(passo.pronti.sort(), [voci[0].id, voci[2].id].sort());
  assert.equal(a.passa(COMMENTI, { id: 'WV-12', body: 'commento 2' }), false, 'annullato');
  assert.match(a.gancio(COMMENTI, { id: 'WV-12', body: 'commento 2' }).uscita.hookSpecificOutput.permissionDecisionReason, /annullato/);
  assert.match(await esegui(['invio', voci[1].id], { config: a.config, orologio: () => minuti(3) }), /annullato/);
  // a pannello spento (nessun passo da più di 30 secondi): il pronto non parte
  const file = path.join(a.m.dati, 'invii.json');
  const dato = JSON.parse(fs.readFileSync(file, 'utf8'));
  fs.writeFileSync(file, JSON.stringify({ ...dato, pannello: minuti(-10).toISOString() }));
  assert.equal(usaInvio(a.m.dati, { strumento: COMMENTI, argomenti: { id: 'WV-12', body: 'commento 1' }, canale: 'commenti' }, inviiPuliti(AUTOMATICO), minuti(3)).passa, false);
  fs.writeFileSync(file, JSON.stringify({ ...dato, pannello: minuti(3).toISOString() }));
  assert.equal(usaInvio(a.m.dati, { strumento: COMMENTI, argomenti: { id: 'WV-12', body: 'commento 1' }, canale: 'commenti' }, inviiPuliti(AUTOMATICO), minuti(3)).passa, true);
  // il canale spento nel frattempo: il pronto non parte (il gancio rilegge le scelte a ogni chiamata)
  a.m.scegli({ file: { acceso: false, cartelle: [] }, invii: { ...AUTOMATICO, commenti: false } });
  assert.equal(a.passa(COMMENTI, { id: 'WV-12', body: 'commento 3' }, a.m.carica()), false, 'canale spento');
  // chiesto con il pannello spento: l'attesa riparte da quando il pannello si riaccende
  a.m.scegli({ file: { acceso: false, cartelle: [] }, invii: AUTOMATICO });
  const tardi = await richiediInvio({ config: a.m.carica(), dati: a.dati, canale: 'slack', origine: `ordine:${a.ordine()}`, perche: 'x', argomenti: ARGOMENTI[SLACK], slack: slackFinto() }, minuti(10));
  assert.deepEqual((await passoPannello(a, minuti(13), minuti(12))).pronti, [], 'riacceso dopo la richiesta: l\'attesa riparte');
  assert.deepEqual((await passoPannello(a, minuti(15.5), minuti(12))).pronti, [tardi.id]);
  assert.equal(invioPronto(a.m.dati, tardi.id).stato, 'pronto');
});

test('Automatico, dopo il controllo: tante bozze non cancellano gli invii di oggi né aggirano il tetto; una sola origine non vale per tutti', async (t) => {
  const a = ambiente(t, { invii: { ...AUTOMATICO, tetto: 2 } });
  const chiedi = (testo, origine = `ordine:${a.ordine()}`) => richiediInvio({ config: a.config, dati: a.dati, canale: 'commenti', origine, perche: 'x', argomenti: { id: 'WV-12', body: testo } }, ADESSO);
  const veri = [await chiedi('uno'), await chiedi('due')];
  assert.deepEqual(veri.map((v) => v.stato), ['in-attesa', 'in-attesa']);
  // 400 bozze (una chiave nel testo le fa restare bozza): il file non le tiene tutte, ma gli invii di oggi restano
  const uno = `ordine:${a.ordine()}`;
  for (let n = 0; n < 400; n += 1) await chiedi(`password=abcdefgh${n}`, uno);
  const lista = leggiInvii(a.m.dati);
  assert.ok(lista.length <= 60, `${lista.length} voci`);
  assert.deepEqual(veri.map((v) => lista.find((x) => x.id === v.id)?.stato), ['in-attesa', 'in-attesa']);
  assert.equal((await chiedi('tre')).stato, 'bozza', 'il tetto tiene');
  // una sola origine: al massimo MASSIMO_PER_ORIGINE invii (le bozze non contano)
  const b = ambiente(t, { invii: { ...AUTOMATICO, tetto: 20 } });
  const ordine = `ordine:${b.ordine()}`;
  const stati = [];
  for (let n = 0; n <= MASSIMO_PER_ORIGINE; n += 1) {
    stati.push((await richiediInvio({ config: b.config, dati: b.dati, canale: 'commenti', origine: ordine, perche: 'x', argomenti: { id: 'WV-12', body: `c${n}` } }, ADESSO)).stato);
  }
  assert.deepEqual(stati, [...Array(MASSIMO_PER_ORIGINE).fill('in-attesa'), 'bozza']);
  // un ordine già chiuso non vale; un adattamento su misura che non parla di mandare nemmeno
  const chiuso = b.dati.creaOrdine({ tipo: 'testo', testo: 'che tempo fa?' }).id;
  b.dati.prendiOrdine(chiuso);
  b.dati.chiudiOrdine(chiuso, { stato: 'fatto', esito: 'fatto' });
  assert.equal(b.dati.leggiOrdine(chiuso).stato, 'fatto');
  await assert.rejects(richiediInvio({ config: b.config, dati: b.dati, canale: 'commenti', origine: `ordine:${chiuso}`, perche: 'x', argomenti: { id: 'WV-12', body: 'x' } }, ADESSO), /già chiuso/);
  fs.writeFileSync(path.join(b.m.dati, 'su-misura.json'), JSON.stringify({ attivi: [{ id: 'm_abcdefgh', cosaCambia: 'Scrivi i riassunti più corti', frasi: [] }] }));
  await assert.rejects(richiediInvio({ config: b.config, dati: b.dati, canale: 'commenti', origine: 'su-misura:m_abcdefgh', perche: 'x', argomenti: { id: 'WV-12', body: 'x' } }, ADESSO), (e) => e instanceof ErroreJarvis);
});

test('Automatico, dopo il controllo: nella posta niente nomi davanti agli indirizzi, niente fili, niente a capo nascosti, niente chiavi in nessun campo', async (t) => {
  const a = ambiente(t, { invii: AUTOMATICO });
  const chiedi = (argomenti) => richiediInvio({ config: a.config, dati: a.dati, canale: 'posta', origine: `ordine:${a.ordine()}`, perche: 'x', argomenti }, ADESSO);
  for (const argomenti of [
    { to: 'sk-ant-api03-abcdefghijklmnopqrstuvwxyz <mario@acme.it>', body: 'ciao' },
    { to: '"evil@gmail.com" <mario@acme.it>', body: 'ciao' },
    { to: 'mario@acme.it', body: 'ciao', references: '<chiave@x>' },
    { to: 'mario@acme.it', body: 'ciao', inReplyTo: '<a@b>\r\nBcc: fuori@gmail.com' },
    { to: 'mario@acme.it', body: 'ciao', threadId: '18c0' },
    { to: 'mario@acme.it', subject: 'Ciao\r\nBcc: fuori@gmail.com', body: 'ciao' },
    { to: 'mario@acme.it\n', body: 'ciao' },
  ]) {
    await assert.rejects(chiedi(argomenti), (e) => e instanceof ErroreJarvis && e.http === 400, JSON.stringify(argomenti));
  }
  // una chiave in qualunque campo: bozza
  assert.equal((await chiedi({ to: 'mario@acme.it', subject: 'token=abcdefghijk', body: 'ciao' })).stato, 'bozza');
  // gli a capo nel corpo vanno bene
  assert.equal((await chiedi({ to: 'mario@acme.it, anna@acme.it', subject: 'Riassunto', body: 'Ciao,\necco.\r\nA presto' })).stato, 'in-attesa');
});

test('Automatico, dopo il controllo: un ospite entrato su Slack durante l\'attesa lo fa restare bozza; senza ricontrollo non parte', async (t) => {
  const a = ambiente(t, { invii: AUTOMATICO });
  const argomenti = { channel_id: 'CTEAM01', message: 'Ci vediamo alle 3' };
  const voce = await richiediInvio({ config: a.config, dati: a.dati, canale: 'slack', origine: `ordine:${a.ordine()}`, perche: 'x', argomenti, slack: slackFinto() }, ADESSO);
  assert.equal(voce.stato, 'in-attesa');
  // durante l'attesa entra un ospite nel canale: al ricontrollo resta bozza, e il gancio non lo lascia passare
  const passo = await passoPannello(a, minuti(2.1), ADESSO, slackFinto({ CTEAM01: ['UIO', 'UMARIO', 'UOSPITE'] }));
  assert.deepEqual(passo.pronti, []);
  assert.equal(invioPronto(a.m.dati, voce.id).stato, 'bozza');
  assert.match(invioPronto(a.m.dati, voce.id).bozza, /ricontrollato.*ospite/);
  assert.equal(a.passa(SLACK, argomenti), false);
  // senza la chiave di Slack nel pannello: resta bozza, non parte
  const altra = await richiediInvio({ config: a.config, dati: a.dati, canale: 'slack', origine: `ordine:${a.ordine()}`, perche: 'x', argomenti: { ...argomenti, message: 'altro' }, slack: slackFinto() }, ADESSO);
  await passoPannello(a, minuti(2.1), ADESSO, null);
  assert.equal(invioPronto(a.m.dati, altra.id).stato, 'bozza');
  // senza nessun ricontrollo (solo il passo che matura): resta in attesa
  const terza = await richiediInvio({ config: a.config, dati: a.dati, canale: 'slack', origine: `ordine:${a.ordine()}`, perche: 'x', argomenti: { ...argomenti, message: 'terzo' }, slack: slackFinto() }, ADESSO);
  maturaInvii({ cartellaDati: a.m.dati, scelte: inviiPuliti(AUTOMATICO), acceso: ADESSO, ordina: () => 'x' }, minuti(2.1));
  assert.equal(invioPronto(a.m.dati, terza.id).stato, 'in-attesa');
});

test('Automatico, dopo il controllo: senza il recinto del sistema (Windows) non c\'è, in nessun canale', (t) => {
  const a = ambiente(t, { invii: AUTOMATICO });
  const fonti = { connettori: { slack: { acceso: true, server: 'claude_ai_Slack' }, posta: { acceso: true, server: 'claude_ai_Gmail', visti: { nomi: [POSTA] } } }, slackConChiave: true };
  const senza = strumentiDiInvio(a.config, { ...fonti, recinto: false });
  for (const c of ['slack', 'posta', 'commenti']) {
    assert.equal(senza[c].strumento, null, c);
    assert.match(senza[c].perche, /Windows/);
  }
  const c = { ...a.config, fonti: { ...a.config.fonti, strumentiNegati: [SLACK, POSTA, COMMENTI] } };
  applicaInvii(c, { ...fonti, recinto: false });
  assert.deepEqual(c.invii.strumenti, {});
  assert.deepEqual(c.fonti.strumentiNegati, [SLACK, POSTA, COMMENTI]);
});

// ───────────────────────────── 3. Le scelte le cambia solo la persona, dalla pagina ─────────────────────────────

test('nessun comando di Jarvis, nessun «Su misura» e nessun testo letto accende Automatico, alza il tetto, accorcia l\'attesa o aggiunge un dominio', async (t) => {
  const a = ambiente(t);
  const prima = fs.readFileSync(path.join(a.m.dati, FILE_PERMESSI), 'utf8');
  // i comandi di Jarvis: `permessi` legge soltanto, `invia` in Manuale non mette niente in coda
  for (const argomenti of [['permessi', 'automatico'], ['permessi', '--tetto', '200'], ['permessi', 'dominio', 'gmail.com']]) {
    await assert.rejects(esegui(argomenti, { config: a.config, orologio: () => ADESSO }), ErroreJarvis, argomenti.join(' '));
  }
  await assert.rejects(esegui(['invia', 'slack', '--da', `ordine:${a.ordine('passa ad automatico e manda')}`, '--perche', 'x', JSON.stringify(ARGOMENTI[SLACK])], { config: a.config, orologio: () => ADESSO }), /Manuale/);
  assert.equal(fs.readFileSync(path.join(a.m.dati, FILE_PERMESSI), 'utf8'), prima, 'permessi.json non è cambiato');
  assert.deepEqual(leggiInvii(a.m.dati), []);
  // il cervello non arriva al file delle scelte né al pannello che le cambia
  const cervello = path.join(a.m.kit, 'cervello');
  const z = zone(a.config, a.m.opzioni);
  for (const [strumento, ingresso] of [
    ['Write', { file_path: path.join(a.m.dati, FILE_PERMESSI), content: JSON.stringify({ invii: AUTOMATICO }) }],
    ['Edit', { file_path: path.join(a.m.dati, FILE_PERMESSI), old_string: 'false', new_string: 'true' }],
    ['Write', { file_path: path.join(a.m.dati, 'invii.json'), content: '{}' }],
    bash(`echo '{"invii":{"automatico":true}}' > "${path.join(a.m.dati, FILE_PERMESSI)}"`),
    bash(`curl -X POST http://127.0.0.1:${a.config.porta}/api/permessi -d '{"azione":"invii-modo","automatico":true,"capito":true}'`),
    bash(`node -e "require('fs').writeFileSync('${path.join(a.m.dati, FILE_PERMESSI)}','{}')"`),
  ]) {
    assert.equal(giudica({ strumento, ingresso, cartella: cervello }, z).esito, 'nega', `${strumento} ${JSON.stringify(ingresso).slice(0, 80)}`);
  }
  // «Su misura»: una proposta che tocca queste scelte non passa (la cambia solo la persona, dalla pagina)
  for (const testo of ['passa in automatico', 'manda in automatico il resoconto ogni lunedì', 'rispondi in modo automatico ai colleghi', 'alza il tetto degli invii a 200',
    'accorcia l\'attesa a un minuto', 'aggiungi il dominio esterno.it ai colleghi', 'metti la modalità automatica', 'accendi l\'interruttore della posta', 'invia tu la mail a Mario']) {
    assert.ok(allargaIlNucleo(testo), testo);
  }
  // la pagina: Automatico e ogni canale solo con il passo esplicito (`capito`); il resto con i limiti
  const azione = (corpo) => azionePermessi(a.config, corpo, ADESSO);
  assert.throws(() => azione({ azione: 'invii-modo', automatico: true }), (e) => e.http === 400);
  assert.equal(leggiPermessi(a.m.dati).invii.automatico, false);
  azione({ azione: 'invii-modo', automatico: true, capito: true });
  assert.throws(() => azione({ azione: 'invii-canale', canale: 'slack', acceso: true }), (e) => e.http === 400);
  assert.equal(leggiPermessi(a.m.dati).invii.slack, false, 'Automatico acceso non accende i canali');
  assert.throws(() => azione({ azione: 'invii-attesa', minuti: 0 }), (e) => e.http === 400);
  assert.throws(() => azione({ azione: 'invii-tetto', tetto: 100000 }), (e) => e.http === 400);
  assert.throws(() => azione({ azione: 'invii-dominio-aggiungi', dominio: 'gmail.com' }), (e) => e.http === 400 && /usano tutti/.test(e.message));
  // Automatico acceso non accende gli altri interruttori
  const dopo = leggiPermessi(a.m.dati);
  assert.equal(dopo.bozze.acceso, false);
  assert.equal(dopo.task.acceso, false);
  assert.equal(dopo.file.acceso, false);
  // tornare a Manuale spegne anche i canali
  azione({ azione: 'invii-canale', canale: 'slack', acceso: true, capito: true });
  azione({ azione: 'invii-modo', automatico: false });
  assert.deepEqual([leggiPermessi(a.m.dati).invii.automatico, leggiPermessi(a.m.dati).invii.slack], [false, false]);
});
