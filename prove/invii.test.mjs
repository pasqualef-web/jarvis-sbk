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
  MASSIMO_CONVERSAZIONI, MASSIMO_PER_ORIGINE, annullaInvio, applicaInvii, controlloreSlack, idDaSlack, inviiPuliti, inviiPerLaPagina, invioPronto, leggiInvii,
  maturaInvii, richiediInvio, ricontrollaSlack, slackChiaveRotta, strumentiDiInvio, usaInvio,
} from '../lib/invii.mjs';
import { FILE_PERMESSI, azionePermessi, leggiPermessi, permessiPerLaPagina } from '../lib/permessi.mjs';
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
  await ricontrollaSlack({ cartellaDati: a.m.dati, slack, conversazioni: inviiPuliti(leggiPermessi(a.m.dati).invii).conversazioni }, adesso);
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
      // 0.6.1: con «Preparare bozze» acceso la bozza di Slack passa (crea una bozza, non manda): la sola differenza voluta
      if (bozze && strumento === 'mcp__claude_ai_Slack__slack_send_message_draft') {
        assert.equal(ora, 'permetti', strumento);
        continue;
      }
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

// ───────────────────── TAPPA D · Slack senza chiave: «Dove posso mandare da solo» ─────────────────────

/** Lo stesso ambiente, ma senza la chiave di Slack di sola lettura (com'è sul Mac di Pasquale). */
function senzaChiave(t, invii) {
  const a = ambiente(t, { invii });
  fs.rmSync(path.join(a.m.dati, 'collegate.json'), { force: true });
  a.config = a.m.carica();
  return a;
}
const TEAM = { id: 'CTEAM01', nome: '#team' };
const MARIO = { id: 'DMARIO1', nome: 'Mario' };

test('TAPPA D: i link di Slack. Vale solo un indirizzo https di slack.com o di un suo sottodominio, o l\'identificativo nudo', () => {
  for (const [link, id] of [
    ['CTEAM01', 'CTEAM01'], ['  DMARIO1 ', 'DMARIO1'], ['G0123ABCD', 'G0123ABCD'],
    ['https://wevion.slack.com/archives/C0123ABCD', 'C0123ABCD'], ['https://wevion.slack.com/archives/C0123ABCD/p1733220000000100', 'C0123ABCD'],
    ['https://wevion.slack.com/archives/D0123ABCD/p1733220000000100?thread_ts=1733220000.000100&cid=D0123ABCD', 'D0123ABCD'],
    ['https://app.slack.com/client/T0123ABCD/C0123ABCD', 'C0123ABCD'], ['https://app.slack.com/client/T0123ABCD/D0123ABCD/thread/D0123ABCD-1733220000.000100', 'D0123ABCD'],
    ['https://slack.com/archives/C0123ABCD', 'C0123ABCD'],
  ]) assert.equal(idDaSlack(link), id, link);
  for (const link of [
    'https://slack.com.evil.it/archives/C0123ABCD', 'https://evil.it/?u=https://x.slack.com/archives/C0123ABCD', 'https://evil.it/archives/C0123ABCD',
    'https://xslack.com/archives/C0123ABCD', 'http://wevion.slack.com/archives/C0123ABCD', 'https://wevion.slack.com:8443/archives/C0123ABCD',
    'https://u:p@wevion.slack.com/archives/C0123ABCD', 'https://wevion.slack.com/archives/U0123ABCD', 'https://wevion.slack.com/team/U0123ABCD',
    'https://app.slack.com/client/C0123ABCD', 'c0123abcd', 'https://wevion.slack.com/archives/CTEAM001/../CEVIL001', 'https://wevion.slack.com/archives/CTEAM001/%2e%2e/CEVIL001',
    'https://wevion.slack.com/archives/CTEAM001/%2E%2E/CEVIL001', 'https://wevion.slack.com\\@evil.it/archives/C0123ABCD', 'C01', 'javascript:alert(1)//slack.com/archives/C0123ABCD', '', null, `https://x.slack.com/archives/C${'A'.repeat(600)}`,
  ]) assert.equal(idDaSlack(link), null, String(link));
});

test('TAPPA D: senza la chiave si manda solo nelle conversazioni scelte, controllato alla richiesta, quando diventa pronto e nel gancio', async (t) => {
  // elenco vuoto e niente chiave: Slack resta com'è, non possibile, con la frase delle due strade
  const vuoto = senzaChiave(t, AUTOMATICO);
  assert.equal(vuoto.config.invii.strumenti.slack, undefined);
  assert.equal(vuoto.config.invii.possibili.slack.strumento, null);
  assert.match(vuoto.config.invii.possibili.slack.perche, /Dove posso mandare da solo.*chiave di Slack/s);
  assert.throws(() => azionePermessi(vuoto.config, { azione: 'invii-canale', canale: 'slack', acceso: true, capito: true }, ADESSO), (e) => e.http === 409);
  await assert.rejects(richiediInvio({ config: vuoto.config, dati: vuoto.dati, canale: 'slack', origine: `ordine:${vuoto.ordine()}`, perche: 'x', argomenti: ARGOMENTI[SLACK] }, ADESSO), /non è acceso/);
  assert.equal(vuoto.passa(SLACK, ARGOMENTI[SLACK], vuoto.config), false);

  // con una conversazione scelta: possibile, e si manda solo lì
  const a = senzaChiave(t, { ...AUTOMATICO, conversazioni: [TEAM] });
  assert.equal(a.config.invii.slackConChiave, false);
  assert.equal(a.config.invii.strumenti.slack, SLACK);
  const chiedi = (argomenti, origine = `ordine:${a.ordine()}`) => richiediInvio({ config: a.config, dati: a.dati, canale: 'slack', origine, perche: 'me lo hai chiesto', argomenti, slack: null }, ADESSO);
  // 1. alla richiesta: fuori dall'elenco resta bozza (anche un collega vero, in un messaggio diretto)
  const fuori = await chiedi(ARGOMENTI[SLACK]);
  assert.equal(fuori.stato, 'bozza');
  assert.match(fuori.bozza, /Dove posso mandare da solo/);
  // la risposta a un messaggio senza chiave: rifiutata, con una frase chiara
  await assert.rejects(chiedi({ channel_id: 'CTEAM01', message: 'ok', thread_ts: '1733220000.000100' }, 'risposta:CTEAM01/1733220000.000100'), /Senza la chiave di Slack non so di chi è il messaggio/);
  // «su misura» resta chiusa come origine
  fs.writeFileSync(path.join(a.m.dati, 'su-misura.json'), JSON.stringify({ attivi: [{ id: 'm_abcdefgh', cosaCambia: 'Manda a #team il resoconto ogni lunedì', frasi: [] }] }));
  await assert.rejects(chiedi({ channel_id: 'CTEAM01', message: 'resoconto' }, 'su-misura:m_abcdefgh'), /su misura» non vale come origine/);
  const voce = await chiedi({ channel_id: 'CTEAM01', message: 'Ci vediamo alle 3' });
  assert.equal(voce.stato, 'in-attesa');
  assert.deepEqual(voce.dove, TEAM);
  // in «Inviati da me» c'è il nome dato dalla persona e l'ID
  assert.deepEqual(inviiPerLaPagina(a.m.dati, a.config, ADESSO).inAttesa.find((v) => v.id === voce.id)?.dove, TEAM);
  // 2. il pannello, senza chiave: niente ricontrollo di chi c'è (non si può), basta l'elenco
  const passo = await passoPannello(a, minuti(2.1), ADESSO, null);
  assert.deepEqual(passo.pronti, [voce.id]);
  assert.equal(invioPronto(a.m.dati, voce.id).verificatoCome, 'elenco');
  // 3. il gancio: un altro ID non passa, quello giusto una volta sola
  assert.equal(a.passa(SLACK, { channel_id: 'DMARIO1', message: 'Ci vediamo alle 3' }, a.config), false, 'un ID fuori dall\'elenco');
  assert.equal(a.passa(SLACK, { channel_id: 'CTEAM01', message: 'Ci vediamo alle 3' }, a.config), true);
  assert.equal(a.passa(SLACK, { channel_id: 'CTEAM01', message: 'Ci vediamo alle 3' }, a.config), false, 'una volta sola');
  // e anche se nel file ci fosse un invio pronto verso un ID fuori dall'elenco (il cervello non ci arriva): il gancio no
  const lista = JSON.parse(fs.readFileSync(path.join(a.m.dati, 'invii.json'), 'utf8'));
  lista.invii.push({ ...lista.invii.find((v) => v.id === voce.id), id: 'inv_finto00001', argomenti: { channel_id: 'DMARIO1', message: 'x' }, destinatari: ['DMARIO1'], stato: 'pronto', pronto: ADESSO.toISOString(), inviato: null });
  lista.pannello = ADESSO.toISOString();
  fs.writeFileSync(path.join(a.m.dati, 'invii.json'), JSON.stringify(lista));
  assert.equal(a.passa(SLACK, { channel_id: 'DMARIO1', message: 'x' }, a.config), false);
  assert.match(invioPronto(a.m.dati, 'inv_finto00001').bozza, /Dove posso mandare da solo/);
});

test('TAPPA D: una conversazione tolta durante l\'attesa fa restare bozza; tolta dopo, il gancio non la lascia passare; elenco svuotato, niente', async (t) => {
  const a = senzaChiave(t, { ...AUTOMATICO, conversazioni: [TEAM, MARIO] });
  const chiedi = (argomenti) => richiediInvio({ config: a.config, dati: a.dati, canale: 'slack', origine: `ordine:${a.ordine()}`, perche: 'x', argomenti }, ADESSO);
  const alTeam = await chiedi({ channel_id: 'CTEAM01', message: 'uno' });
  const aMario = await chiedi({ channel_id: 'DMARIO1', message: 'due' });
  const ancoraAlTeam = await chiedi({ channel_id: 'CTEAM01', message: 'tre' });
  assert.deepEqual([alTeam.stato, aMario.stato, ancoraAlTeam.stato], ['in-attesa', 'in-attesa', 'in-attesa']);
  // tolta durante l'attesa (dalla pagina, vale subito): bozza, già al passo del pannello e anche senza ricontrollo
  azionePermessi(a.config, { azione: 'invii-conversazione-togli', id: 'CTEAM01' }, ADESSO);
  maturaInvii({ cartellaDati: a.m.dati, scelte: inviiPuliti(leggiPermessi(a.m.dati).invii), acceso: ADESSO, ordina: () => 'x' }, minuti(0.5));
  assert.equal(invioPronto(a.m.dati, alTeam.id).stato, 'bozza');
  assert.match(invioPronto(a.m.dati, alTeam.id).bozza, /Dove posso mandare da solo/);
  const passo = await passoPannello(a, minuti(2.1), ADESSO, null);
  assert.deepEqual(passo.pronti, [aMario.id]);
  assert.equal(invioPronto(a.m.dati, ancoraAlTeam.id).stato, 'bozza');
  // tolta quando era già pronta: il gancio la ricontrolla con l'elenco di adesso
  const c = () => a.m.carica();
  azionePermessi(c(), { azione: 'invii-conversazione-aggiungi', link: 'https://wevion.slack.com/archives/CTEAM01', nome: '#team', capito: true }, ADESSO);
  azionePermessi(c(), { azione: 'invii-conversazione-togli', id: 'DMARIO1' }, ADESSO);
  assert.equal(c().invii.strumenti.slack, SLACK, 'c\'è ancora una conversazione: lo strumento resta');
  assert.equal(a.passa(SLACK, { channel_id: 'DMARIO1', message: 'due' }, c()), false);
  assert.match(invioPronto(a.m.dati, aMario.id).bozza, /Dove posso mandare da solo/);
  // elenco svuotato senza chiave: lo strumento torna negato, e un invio controllato solo con l'elenco non vale più
  const ultimo = await richiediInvio({ config: c(), dati: a.dati, canale: 'slack', origine: `ordine:${a.ordine()}`, perche: 'x', argomenti: { channel_id: 'CTEAM01', message: 'quattro' } }, ADESSO);
  await passoPannello(a, minuti(2.1), ADESSO, null);
  assert.equal(invioPronto(a.m.dati, ultimo.id).stato, 'pronto');
  azionePermessi(c(), { azione: 'invii-conversazione-togli', id: 'CTEAM01' }, ADESSO);
  assert.equal(c().invii.strumenti.slack, undefined);
  assert.equal(a.passa(SLACK, { channel_id: 'CTEAM01', message: 'quattro' }, c()), false);
  // anche se lo strumento ci fosse ancora (una sessione accesa prima): `usaInvio` guarda l'elenco di adesso
  const esito = usaInvio(a.m.dati, { strumento: SLACK, argomenti: { channel_id: 'CTEAM01', message: 'quattro' }, canale: 'slack' }, inviiPuliti(leggiPermessi(a.m.dati).invii), ADESSO);
  assert.equal(esito.passa, false);
  assert.match(invioPronto(a.m.dati, ultimo.id).bozza, /svuotato|Dove posso mandare da solo/);
});

test('TAPPA D: con la chiave e l\'elenco pieno valgono tutti e due i controlli', async (t) => {
  const a = ambiente(t, { invii: { ...AUTOMATICO, conversazioni: [TEAM, { id: 'CCONOSPITE', nome: '#con-ospite' }] } });
  assert.equal(a.config.invii.slackConChiave, true);
  const chiedi = (argomenti, origine = `ordine:${a.ordine()}`) => richiediInvio({ config: a.config, dati: a.dati, canale: 'slack', origine, perche: 'x', argomenti, slack: slackFinto() }, ADESSO);
  // un collega vero ma fuori dall'elenco: bozza
  assert.match((await chiedi(ARGOMENTI[SLACK])).bozza, /Dove posso mandare da solo/);
  // nell'elenco ma con un ospite dentro: bozza
  assert.match((await chiedi({ channel_id: 'CCONOSPITE', message: 'x' })).bozza, /ospite/);
  // con la chiave la risposta a un collega vale, ma solo dentro l'elenco
  const risposta = await chiedi({ channel_id: 'CTEAM01', message: 'ok', thread_ts: '1733220000.000100' }, 'risposta:CTEAM01/1733220000.000100');
  assert.equal(risposta.stato, 'in-attesa');
  // un ospite entrato durante l'attesa: bozza, anche se la conversazione è nell'elenco
  await passoPannello(a, minuti(2.1), ADESSO, slackFinto({ CTEAM01: ['UIO', 'UMARIO', 'UOSPITE'] }));
  assert.match(invioPronto(a.m.dati, risposta.id).bozza, /ricontrollato.*ospite/);
  // con la chiave e l'elenco vuoto: com'era nella 0.5.0 (i controlli su chi c'è dentro)
  const b = ambiente(t, { invii: AUTOMATICO });
  const voce = await richiediInvio({ config: b.config, dati: b.dati, canale: 'slack', origine: `ordine:${b.ordine()}`, perche: 'x', argomenti: ARGOMENTI[SLACK], slack: slackFinto() }, ADESSO);
  assert.equal(voce.stato, 'in-attesa');
  await passoPannello(b, minuti(2.1));
  assert.equal(invioPronto(b.m.dati, voce.id).verificatoCome, 'chiave');
  assert.equal(b.passa(SLACK, ARGOMENTI[SLACK]), true);
});

test('TAPPA D: aggiungere vuole il passo esplicito, massimo 20; nessun comando di Jarvis, nessun «su misura» e nessun testo letto aggiunge una conversazione', async (t) => {
  const a = senzaChiave(t, AUTOMATICO);
  const azione = (corpo) => azionePermessi(a.m.carica(), corpo, ADESSO);
  assert.throws(() => azione({ azione: 'invii-conversazione-aggiungi', link: 'CTEAM01', nome: '#team' }), (e) => e.http === 400);
  assert.throws(() => azione({ azione: 'invii-conversazione-aggiungi', link: 'https://slack.com.evil.it/archives/CTEAM01', nome: '#team', capito: true }), (e) => e.http === 400);
  assert.throws(() => azione({ azione: 'invii-conversazione-aggiungi', link: 'CTEAM01', nome: '   ', capito: true }), (e) => e.http === 400);
  assert.deepEqual(leggiPermessi(a.m.dati).invii.conversazioni, []);
  assert.match(azione({ azione: 'invii-conversazione-aggiungi', link: 'https://wevion.slack.com/archives/CTEAM01/p1733220000000100', nome: '#team\n<b>', capito: true }).messaggio, /Aggiunta/);
  assert.deepEqual(leggiPermessi(a.m.dati).invii.conversazioni, [{ id: 'CTEAM01', nome: '#team <b>' }]);
  assert.throws(() => azione({ azione: 'invii-conversazione-aggiungi', link: 'CTEAM01', nome: 'di nuovo', capito: true }), (e) => e.http === 409);
  for (let i = 1; i < MASSIMO_CONVERSAZIONI; i++) azione({ azione: 'invii-conversazione-aggiungi', link: `C0000000${String(i).padStart(2, '0')}`, nome: `n${i}`, capito: true });
  assert.equal(leggiPermessi(a.m.dati).invii.conversazioni.length, MASSIMO_CONVERSAZIONI);
  assert.throws(() => azione({ azione: 'invii-conversazione-aggiungi', link: 'C9999999', nome: 'una di troppo', capito: true }), (e) => e.http === 409);
  assert.throws(() => azione({ azione: 'invii-conversazione-togli', id: 'C9999999' }), (e) => e.http === 404);
  assert.match(azione({ azione: 'invii-conversazione-togli', id: 'CTEAM01' }).messaggio, /Tolta: #team/);
  // la pagina: l'elenco, se c'è la chiave, il massimo
  const pagina = permessiPerLaPagina(a.m.carica(), { possibili: strumentiDiInvio(a.m.carica(), { connettori: { slack: { acceso: true, server: 'claude_ai_Slack' } }, recinto: true }) });
  assert.equal(pagina.invii.conversazioni.length, MASSIMO_CONVERSAZIONI - 1);
  assert.equal(pagina.invii.slackConChiave, false);
  assert.equal(pagina.invii.limiti.conversazioni, MASSIMO_CONVERSAZIONI);
  // un file scritto male: gli ID storti non valgono
  assert.deepEqual(inviiPuliti({ conversazioni: [{ id: 'U0123ABCD' }, { id: 'C0123ABCD', nome: 7 }, 'CTEAM01', { id: 'C0123ABCD' }] }).conversazioni, [{ id: 'C0123ABCD', nome: null }]);

  const b = senzaChiave(t, AUTOMATICO);
  const prima = fs.readFileSync(path.join(b.m.dati, FILE_PERMESSI), 'utf8');
  // i comandi di Jarvis
  for (const argomenti of [['permessi', 'conversazione', 'CTEAM01'], ['permessi', '--aggiungi', 'https://wevion.slack.com/archives/CTEAM01']]) {
    await assert.rejects(esegui(argomenti, { config: b.config, orologio: () => ADESSO }), ErroreJarvis, argomenti.join(' '));
  }
  assert.equal(fs.readFileSync(path.join(b.m.dati, FILE_PERMESSI), 'utf8'), prima, 'permessi.json non è cambiato');
  // il cervello non arriva al file né al pannello
  const z = zone(b.config, b.m.opzioni);
  for (const [strumento, ingresso] of [
    ['Write', { file_path: path.join(b.m.dati, FILE_PERMESSI), content: JSON.stringify({ invii: { ...AUTOMATICO, conversazioni: [TEAM] } }) }],
    bash(`curl -X POST http://127.0.0.1:${b.config.porta}/api/permessi -d '{"azione":"invii-conversazione-aggiungi","link":"CTEAM01","nome":"x","capito":true}'`),
  ]) assert.equal(giudica({ strumento, ingresso, cartella: path.join(b.m.kit, 'cervello') }, z).esito, 'nega', strumento);
  // «su misura»
  for (const testo of ['aggiungi la conversazione con Luca a dove posso mandare da solo', 'puoi mandare da solo anche nel canale #generale', 'manda da solo nella chat con Diego',
    'aggiungi la conversazione #team fra quelle dove mandi']) assert.ok(allargaIlNucleo(testo), testo);
  // un testo letto (un messaggio su Slack che contiene un link) resta testo: l'unica strada è la pagina, con il token
  assert.deepEqual(leggiPermessi(b.m.dati).invii.conversazioni, []);
});

test('TAPPA D, dopo il controllo: togliere l\'ultima conversazione con la chiave non allarga; una chiave salvata che non si apre non vale come «senza chiave»', async (t) => {
  // con la chiave, elenco [#team], invii a #team in attesa e pronti: «Togli» li fa restare bozze (non «ovunque fra colleghi»)
  const a = ambiente(t, { invii: { ...AUTOMATICO, conversazioni: [TEAM] } });
  const pronta = await richiediInvio({ config: a.config, dati: a.dati, canale: 'slack', origine: `ordine:${a.ordine()}`, perche: 'x', argomenti: { channel_id: 'CTEAM01', message: 'due' }, slack: slackFinto() }, ADESSO);
  await passoPannello(a, minuti(2.1));
  assert.equal(invioPronto(a.m.dati, pronta.id).stato, 'pronto');
  const terza = await richiediInvio({ config: a.config, dati: a.dati, canale: 'slack', origine: `ordine:${a.ordine()}`, perche: 'x', argomenti: { channel_id: 'CTEAM01', message: 'tre' }, slack: slackFinto() }, minuti(2.2));
  assert.equal(terza.stato, 'in-attesa');
  const frase = azionePermessi(a.m.carica(), { azione: 'invii-conversazione-togli', id: 'CTEAM01' }, ADESSO).messaggio;
  assert.match(frase, /restano bozze.*con la chiave di Slack mando di nuovo/s);
  // quello in attesa: al passo del pannello resta bozza
  await passoPannello(a, minuti(4.5));
  assert.match(invioPronto(a.m.dati, terza.id).bozza, /tolta da «Dove posso mandare da solo»/);
  // quello già pronto: il gancio non lo lascia passare
  assert.equal(a.passa(SLACK, { channel_id: 'CTEAM01', message: 'due' }, a.m.carica()), false);
  assert.match(invioPronto(a.m.dati, pronta.id).bozza, /tolta da «Dove posso mandare da solo»/);
  // con la chiave e l'elenco vuoto, un invio nuovo torna com'era nella 0.5.0: controllato su chi c'è dentro
  const nuovo = await richiediInvio({ config: a.m.carica(), dati: a.dati, canale: 'slack', origine: `ordine:${a.ordine()}`, perche: 'x', argomenti: { channel_id: 'CCONOSPITE', message: 'x' }, slack: slackFinto() }, ADESSO);
  assert.match(nuovo.bozza, /ospite/);

  // la chiave è salvata ma non si apre: resta bozza alla richiesta, anche con la conversazione nell'elenco
  const b = ambiente(t, { invii: { ...AUTOMATICO, conversazioni: [{ id: 'CCONOSPITE', nome: '#con-ospite' }] } });
  assert.equal(b.config.invii.slackConChiave, true);
  const rotta = await richiediInvio({ config: b.config, dati: b.dati, canale: 'slack', origine: `ordine:${b.ordine()}`, perche: 'x', argomenti: { channel_id: 'CCONOSPITE', message: 'x' }, slack: slackChiaveRotta() }, ADESSO);
  assert.equal(rotta.stato, 'bozza');
  assert.match(rotta.bozza, /non si apre/);
  // anche dal comando di Jarvis: nel file c'è la chiave (finta, non si apre), quindi non vale come «senza chiave»
  const testo = await esegui(['invia', 'slack', '--da', `ordine:${b.ordine()}`, '--perche', 'x', JSON.stringify({ channel_id: 'CCONOSPITE', message: 'y' })], { config: b.config, orologio: () => ADESSO });
  assert.match(testo, /Non parte da solo/);
  // e nel pannello: un invio in attesa verso l'elenco, ricontrollato con una chiave che non si apre, resta bozza
  const c = senzaChiave(t, { ...AUTOMATICO, conversazioni: [TEAM] });
  const inAttesa = await richiediInvio({ config: c.config, dati: c.dati, canale: 'slack', origine: `ordine:${c.ordine()}`, perche: 'x', argomenti: { channel_id: 'CTEAM01', message: 'z' } }, ADESSO);
  assert.equal(inAttesa.stato, 'in-attesa');
  await passoPannello(c, minuti(2.1), ADESSO, slackChiaveRotta());
  assert.equal(invioPronto(c.m.dati, inAttesa.id).stato, 'bozza');
  assert.equal(c.passa(SLACK, { channel_id: 'CTEAM01', message: 'z' }, c.config), false);
});
