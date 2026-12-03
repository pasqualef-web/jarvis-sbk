// Prove di Slack collegato con la chiave utente di un'app creata dal manifest: solo i metodi di lettura di un elenco
// chiuso, dei messaggi solo chi, quando e dove (mai il testo), le attese quando Slack chiede di rallentare.
//
// Persone, aziende e canali sono INVENTATI. «Slack» è un piccolo server su 127.0.0.1: nessuna prova esce da questo
// computer, e le attese sono finte (nessuna prova aspetta davvero).

import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { chiamaSlack, leggiSlack, MANIFEST_SLACK, manifestSlack, METODI_PERMESSI, METODO_REVOCA, PERMESSI_SLACK, provaSlack, revocaSlack } from '../lib/collega/slack.mjs';
import { ErroreJarvis } from '../lib/errori.mjs';
import { normalizzaStorico } from '../lib/sbk/ingresso.mjs';

const ADESSO = new Date('2026-03-12T10:00:00Z');
const TOKEN = 'xoxp-1111111111-2222222222-3333333333-chiavefintadiprova0123456789';
const SEGRETO = 'TESTO-DEL-MESSAGGIO-CHE-NON-DEVE-USCIRE';
const ts = (giorni, secondi = 0) => ((ADESSO.getTime() - giorni * 86400000) / 1000 + secondi).toFixed(6);
const iso = (t) => new Date(Math.round(Number(t) * 1000)).toISOString();

const UTENTI = [
  { id: 'U0ME', name: 'anna', real_name: 'Anna Verdi', profile: { real_name: 'Anna Verdi', email: 'Anna.Verdi@studio.example' } },
  { id: 'U1', name: 'giulia', profile: { real_name: 'Giulia Conti', email: 'giulia.conti@globex.example' } },
  { id: 'U2', name: 'marco', profile: { real_name: 'Marco Ferri', email: 'marco.ferri@globex.example' } },
  { id: 'U3', name: 'paolo', profile: { real_name: 'Paolo Riva' } },
  { id: 'B1', name: 'rilasci', is_bot: true, profile: { real_name: 'Bot dei rilasci' } },
  { id: 'USLACKBOT', name: 'slackbot', profile: { real_name: 'Slackbot' } },
];

const CONVERSAZIONI = [
  { id: 'C1', name: 'acme', is_channel: true, updated: ADESSO.getTime() - 86400000 },
  { id: 'G2', name: 'progetto-x', is_channel: true, is_private: true, updated: ADESSO.getTime() - 2 * 86400000 },
  { id: 'D3', is_im: true, user: 'U1' },
  { id: 'D4', is_im: true, user: 'B1' },
  { id: 'M5', name: 'mpdm-anna--marco--paolo-1', is_mpim: true },
  { id: 'C7', name: 'vecchio', is_channel: true },
];

const STORIE = {
  C1: [
    {
      messages: [
        { ts: ts(10), user: 'U1', text: SEGRETO },
        { ts: ts(9), user: 'U0ME', text: SEGRETO },
        { ts: ts(8), user: 'U3', subtype: 'channel_join', text: SEGRETO },
        { ts: ts(7), bot_id: 'B1', subtype: 'bot_message', text: SEGRETO, attachments: [{ text: SEGRETO }] },
        { ts: ts(6), user: 'U9', text: SEGRETO, files: [{ name: SEGRETO }] },
      ],
      has_more: true,
      response_metadata: { next_cursor: 'storia2' },
    },
    { messages: [{ ts: ts(5), user: 'U0ME', thread_ts: ts(5), reply_count: 2, reply_users: ['U2', 'U0ME'], text: SEGRETO }], has_more: false },
  ],
  G2: [{ messages: [{ ts: ts(4), user: 'U2', thread_ts: ts(4), reply_count: 1, reply_users: ['U0ME'], text: SEGRETO }] }],
  D3: [{ messages: [{ ts: ts(3), user: 'U1', text: SEGRETO }, { ts: ts(2), user: 'U0ME', text: SEGRETO }] }],
  D4: [{ messages: [{ ts: ts(2), user: 'B1', text: SEGRETO }] }],
  M5: [{ messages: [{ ts: ts(1.5), user: 'U3', text: SEGRETO }, { ts: ts(1), user: 'U0ME', text: SEGRETO }] }],
};

const RISPOSTE = {
  [`C1:${ts(5)}`]: [{ ts: ts(5), user: 'U0ME', thread_ts: ts(5), reply_count: 2, text: SEGRETO }, { ts: ts(5, 60), user: 'U2', thread_ts: ts(5), text: SEGRETO }, { ts: ts(5, 120), user: 'U0ME', thread_ts: ts(5), text: SEGRETO }],
  [`G2:${ts(4)}`]: [{ ts: ts(4), user: 'U2', thread_ts: ts(4), text: SEGRETO }, { ts: ts(4, 30), user: 'U0ME', thread_ts: ts(4), text: SEGRETO }],
};

/** Uno Slack finto su 127.0.0.1. `limiti[metodo]`: quante volte rispondere 429 prima di rispondere davvero. */
async function slackFinto(t, { scope = PERMESSI_SLACK.join(','), limiti = {}, risposte = {} } = {}) {
  const chiamate = [];
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    const metodo = url.pathname.replace(/^\/api\//, '');
    const p = Object.fromEntries(url.searchParams);
    chiamate.push({ metodo, p, verbo: req.method });
    const json = (stato, corpo, intestazioni = {}) => {
      res.writeHead(stato, { 'content-type': 'application/json', ...intestazioni });
      res.end(JSON.stringify(corpo));
    };
    if (req.headers.authorization !== `Bearer ${TOKEN}`) return json(200, { ok: false, error: 'invalid_auth' });
    if (limiti[metodo] > 0) {
      limiti[metodo] -= 1;
      return json(429, { ok: false, error: 'ratelimited' }, { 'retry-after': '2' });
    }
    if (risposte[metodo]) return json(200, risposte[metodo]);
    if (metodo === 'auth.test') return json(200, { ok: true, team: 'Studio Esempio', user: 'anna', user_id: 'U0ME', team_id: 'T1' }, scope === null ? {} : { 'x-oauth-scopes': scope });
    if (metodo === 'users.list') {
      return p.cursor === 'pagina2'
        ? json(200, { ok: true, members: UTENTI.slice(3), response_metadata: { next_cursor: '' } })
        : json(200, { ok: true, members: UTENTI.slice(0, 3), response_metadata: { next_cursor: 'pagina2' } });
    }
    if (metodo === 'users.info') {
      return p.user === 'U9'
        ? json(200, { ok: true, user: { id: 'U9', real_name: 'Ospite Esterno', profile: { real_name: 'Ospite Esterno', email: 'ospite@partner.example' } } })
        : json(200, { ok: false, error: 'user_not_found' });
    }
    if (metodo === 'users.conversations') return json(200, { ok: true, channels: CONVERSAZIONI, response_metadata: { next_cursor: '' } });
    if (metodo === 'conversations.history') {
      if (p.channel === 'C7') return json(200, { ok: false, error: 'not_in_channel' });
      const pagine = STORIE[p.channel] ?? [{ messages: [] }];
      return json(200, { ok: true, ...(p.cursor === 'storia2' ? pagine[1] : pagine[0]) });
    }
    if (metodo === 'conversations.replies') return json(200, { ok: true, messages: RISPOSTE[`${p.channel}:${p.ts}`] ?? [], has_more: false });
    return json(200, { ok: false, error: 'unknown_method' });
  });
  await new Promise((risolvi) => server.listen(0, '127.0.0.1', risolvi));
  t.after(() => new Promise((risolvi) => {
    server.closeAllConnections();
    server.close(risolvi);
  }));
  return { base: `http://127.0.0.1:${server.address().port}/api`, chiamate };
}

const senzaChiave = (re) => (e) => e instanceof ErroreJarvis && re.test(e.message) && !e.message.includes(TOKEN) && !e.message.includes('chiavefinta');

test('il manifest dell\'app: solo permessi utente di lettura, niente bot, niente scrittura', () => {
  assert.deepEqual(MANIFEST_SLACK.oauth_config.scopes.user, ['channels:read', 'channels:history', 'groups:read', 'groups:history', 'im:read', 'im:history', 'mpim:read', 'mpim:history', 'users:read', 'users:read.email']);
  assert.equal(MANIFEST_SLACK.oauth_config.scopes.bot, undefined);
  assert.equal(MANIFEST_SLACK.features, undefined, 'nessun bot, nessun comando');
  assert.ok(PERMESSI_SLACK.every((s) => /:(read|history)$|^users:read\.email$/.test(s)));
  assert.deepEqual(JSON.parse(manifestSlack()), MANIFEST_SLACK);
  assert.ok(MANIFEST_SLACK.display_information.name.length <= 35);
  assert.ok(Object.isFrozen(MANIFEST_SLACK.oauth_config.scopes.user));
  assert.deepEqual([...METODI_PERMESSI], ['auth.test', 'users.list', 'users.info', 'users.conversations', 'conversations.history', 'conversations.replies', 'conversations.info', 'conversations.members', 'team.info']);
});

test('prova di Slack: la chiave giusta, la squadra e chi sei; i permessi che mancano si dicono per nome', async (t) => {
  const slack = await slackFinto(t);
  assert.deepEqual(await provaSlack({ token: ` ${TOKEN} `, base: slack.base }), { ok: true, squadra: 'Studio Esempio', utente: 'anna', idUtente: 'U0ME' });
  assert.deepEqual(slack.chiamate.map((c) => [c.verbo, c.metodo]), [['GET', 'auth.test']]);

  const senzaGruppi = await slackFinto(t, { scope: PERMESSI_SLACK.filter((s) => s !== 'groups:history').join(',') });
  await assert.rejects(() => provaSlack({ token: TOKEN, base: senzaGruppi.base }), senzaChiave(/manca il permesso «groups:history»/));
  // senza l'intestazione dei permessi, basta che la chiave funzioni
  const senzaIntestazione = await slackFinto(t, { scope: null });
  assert.equal((await provaSlack({ token: TOKEN, base: senzaIntestazione.base })).ok, true);
});

test('gli errori di Slack dicono cosa fare, senza mai la chiave dentro', async (t) => {
  const slack = await slackFinto(t);
  // forma sbagliata: non parte nemmeno una chiamata
  await assert.rejects(() => provaSlack({ token: 'xoxb-1111-2222-chiavefintadelbot', base: slack.base }), senzaChiave(/chiave del bot \(xoxb-\)/));
  await assert.rejects(() => provaSlack({ token: 'xapp-1-chiavefinta', base: slack.base }), senzaChiave(/xapp-/));
  await assert.rejects(() => provaSlack({ token: 'chiavefinta a caso', base: slack.base }), senzaChiave(/non ha la forma giusta/));
  await assert.rejects(() => provaSlack({ token: '', base: slack.base }), senzaChiave(/xoxp-/));
  assert.equal(slack.chiamate.length, 0);

  // Slack non la accetta, l'ha revocata, manca un permesso
  await assert.rejects(() => provaSlack({ token: `${TOKEN}x`, base: slack.base }), senzaChiave(/non accetta questa chiave[\s\S]*OAuth & Permissions/));
  const revocata = await slackFinto(t, { risposte: { 'auth.test': { ok: false, error: 'token_revoked' } } });
  await assert.rejects(() => provaSlack({ token: TOKEN, base: revocata.base }), senzaChiave(/non vale più/));
  const scope = await slackFinto(t, { risposte: { 'auth.test': { ok: false, error: 'missing_scope', needed: 'users:read.email', provided: 'users:read' } } });
  await assert.rejects(() => provaSlack({ token: TOKEN, base: scope.base }), senzaChiave(/manca il permesso «users:read\.email»/));

  // la chiave va solo a slack.com (o a 127.0.0.1 per le prove)
  for (const base of ['https://slack.example/api', 'http://slack.com/api', 'https://slack.com.altro.example/api', 'https://slack.com:8443/api', 'non un indirizzo']) {
    await assert.rejects(() => provaSlack({ token: TOKEN, base }), senzaChiave(/solo a slack\.com/), base);
  }

  // Slack non risponde
  const spento = http.createServer();
  await new Promise((risolvi) => spento.listen(0, '127.0.0.1', risolvi));
  const porta = spento.address().port;
  await new Promise((risolvi) => spento.close(risolvi));
  await assert.rejects(() => provaSlack({ token: TOKEN, base: `http://127.0.0.1:${porta}/api` }), senzaChiave(/Slack non risponde/));
});

test('da Slack si legge soltanto: un metodo fuori elenco non parte', async (t) => {
  const slack = await slackFinto(t);
  for (const metodo of ['chat.postMessage', 'chat.update', 'chat.delete', 'chat.scheduleMessage', 'conversations.join', 'conversations.create', 'conversations.invite', 'reactions.add', 'files.upload', 'users.profile.set', 'pins.add', 'auth.revoke', '../chat.postMessage', 'auth.test/../chat.postMessage', '']) {
    await assert.rejects(() => chiamaSlack(metodo, { channel: 'C1', text: 'ciao' }, { token: TOKEN, base: slack.base }), senzaChiave(/non è permesso: da Slack si legge soltanto/), metodo);
  }
  assert.equal(slack.chiamate.length, 0, 'non è partita nessuna richiesta');
  assert.equal((await chiamaSlack('auth.test', {}, { token: TOKEN, base: slack.base })).ok, true, 'un metodo permesso parte');
  assert.deepEqual(slack.chiamate.map((c) => c.metodo), ['auth.test']);
});

test('«Scollega»: la chiave si revoca presso Slack con auth.revoke, che parte solo da revocaSlack', async (t) => {
  const slack = await slackFinto(t, { risposte: { 'auth.revoke': { ok: true, revoked: true } } });
  assert.deepEqual(await revocaSlack({ token: TOKEN, base: slack.base }), { revocata: true });
  assert.deepEqual(slack.chiamate.map((c) => c.metodo), ['auth.revoke']);
  assert.equal(METODO_REVOCA, 'auth.revoke');
  assert.ok(!METODI_PERMESSI.includes('auth.revoke'), 'non è fra i metodi di lettura');
  // da fuori non si chiama: il permesso è un simbolo che non esce dal modulo
  for (const opzioni of [{}, { revoca: true }, { permessoRevoca: true }]) {
    await assert.rejects(() => chiamaSlack('auth.revoke', {}, { token: TOKEN, base: slack.base, ...opzioni }), senzaChiave(/non è permesso/));
  }
  assert.equal(slack.chiamate.length, 1);
  // una chiave che non vale già più vale come revocata; Slack che non risponde no, e revocaSlack non lancia mai
  for (const error of ['token_revoked', 'invalid_auth', 'account_inactive']) {
    const giaFuori = await slackFinto(t, { risposte: { 'auth.revoke': { ok: false, error } } });
    assert.deepEqual(await revocaSlack({ token: TOKEN, base: giaFuori.base }), { revocata: true }, error);
  }
  const rotto = await slackFinto(t, { risposte: { 'auth.revoke': { ok: false, error: 'fatal_error' } } });
  assert.deepEqual(await revocaSlack({ token: TOKEN, base: rotto.base }), { revocata: false });
  const spento = http.createServer();
  await new Promise((risolvi) => spento.listen(0, '127.0.0.1', risolvi));
  const porta = spento.address().port;
  await new Promise((risolvi) => spento.close(risolvi));
  assert.deepEqual(await revocaSlack({ token: TOKEN, base: `http://127.0.0.1:${porta}/api`, tempoMs: 2000 }), { revocata: false });
  // la chiave va solo a slack.com, anche per revocarla
  let fuori = 0;
  assert.deepEqual(await revocaSlack({ token: TOKEN, base: 'https://slack.esempio.example/api', fetch: async () => { fuori += 1; throw new Error('no'); } }), { revocata: false });
  assert.equal(fuori, 0);
});

test('quando Slack chiede di rallentare si aspetta quanto dice, poi si riprova; se insiste ci si ferma', async (t) => {
  const attese = [];
  const aspetta = async (ms) => {
    attese.push(ms);
  };
  const slack = await slackFinto(t, { limiti: { 'auth.test': 2 } });
  assert.equal((await provaSlack({ token: TOKEN, base: slack.base, aspetta })).ok, true);
  assert.deepEqual(attese, [2000, 2000]);
  assert.equal(slack.chiamate.length, 3);

  attese.length = 0;
  const testardo = await slackFinto(t, { limiti: { 'auth.test': 99 } });
  await assert.rejects(() => provaSlack({ token: TOKEN, base: testardo.base, aspetta }), senzaChiave(/rallentare/));
  assert.equal(attese.length, 5);
});

test('lettura di Slack: chi scrive e a chi si risponde, mai il testo; lo storico per SBK la prende tutta', async (t) => {
  const attese = [];
  const slack = await slackFinto(t, { limiti: { 'conversations.history': 1 } });
  const passi = [];
  const letto = await leggiSlack({ token: TOKEN, settimane: 4, adesso: ADESSO, base: slack.base, aspetta: async (ms) => attese.push(ms), avanzamento: (p) => passi.push(p) });
  assert.deepEqual(letto.io, { email: 'anna.verdi@studio.example', nome: 'Anna Verdi' });
  const nomi = (m) => m.persone.map((p) => p.nome);
  assert.deepEqual(letto.messaggi.map((m) => [m.quando, m.verso, m.titolo, nomi(m)]), [
    [iso(ts(10)), 'ricevuto', '#acme', ['Giulia Conti']],
    [iso(ts(6)), 'ricevuto', '#acme', ['Ospite Esterno']],
    [iso(ts(5)), 'inviato', '#acme', ['Marco Ferri']],
    [iso(ts(5, 60)), 'ricevuto', '#acme', ['Marco Ferri']],
    [iso(ts(5, 120)), 'inviato', '#acme', ['Marco Ferri']],
    [iso(ts(4)), 'ricevuto', '#progetto-x', ['Marco Ferri']],
    [iso(ts(4, 30)), 'inviato', '#progetto-x', ['Marco Ferri']],
    [iso(ts(3)), 'ricevuto', 'Messaggio diretto', ['Giulia Conti']],
    [iso(ts(2)), 'inviato', 'Messaggio diretto', ['Giulia Conti']],
    [iso(ts(1.5)), 'ricevuto', 'Gruppo', ['Paolo Riva']],
    [iso(ts(1)), 'inviato', 'Gruppo', ['Paolo Riva']],
  ]);
  assert.deepEqual(letto.messaggi[0], { id: `C1:${ts(10)}`, fonte: 'slack', quando: iso(ts(10)), verso: 'ricevuto', persone: [{ nome: 'Giulia Conti', email: 'giulia.conti@globex.example' }], titolo: '#acme' });
  assert.deepEqual(letto.persone.find((p) => p.nome === 'Paolo Riva'), { nome: 'Paolo Riva', email: '' });

  // solo metodi di lettura; la conversazione da cui si è usciti si salta; il 429 si aspetta e si riprova
  assert.ok(slack.chiamate.every((c) => c.verbo === 'GET' && METODI_PERMESSI.includes(c.metodo)), slack.chiamate.map((c) => c.metodo).join(' '));
  assert.ok(slack.chiamate.some((c) => c.metodo === 'conversations.history' && c.p.channel === 'C7'));
  const conversazioni = slack.chiamate.find((c) => c.metodo === 'users.conversations').p;
  assert.deepEqual([conversazioni.types, conversazioni.exclude_archived], ['public_channel,private_channel,mpim,im', 'true']);
  assert.ok(slack.chiamate.filter((c) => /^conversations\.(history|replies)$/.test(c.metodo)).every((c) => c.p.oldest === ts(28) && c.p.limit === '200'));
  assert.equal(slack.chiamate.some((c) => c.p.channel === 'D4'), false, 'i messaggi diretti con un bot non si leggono');
  assert.deepEqual(attese, [2000]);
  assert.deepEqual(passi.at(-1), { fatti: 5, totale: 5, fase: 'fatto' });

  const tutto = JSON.stringify(letto);
  for (const vietato of [SEGRETO, TOKEN, 'Bot dei rilasci', 'Slackbot']) assert.equal(tutto.includes(vietato), false, vietato);
  const esito = normalizzaStorico({ messaggi: letto.messaggi, persone: letto.persone }, ADESSO);
  assert.deepEqual([esito.tenute.messaggi, esito.scartate], [11, 0]);

  // al massimo N conversazioni, con almeno un terzo ai canali
  const poche = await slackFinto(t);
  const due = await leggiSlack({ token: TOKEN, adesso: ADESSO, base: poche.base, massimoConversazioni: 3, aspetta: async () => {} });
  assert.deepEqual([...new Set(poche.chiamate.filter((c) => c.metodo === 'conversations.history').map((c) => c.p.channel))], ['D3', 'M5', 'C1']);
  assert.ok(due.messaggi.length > 0);
  await assert.rejects(() => leggiSlack({ token: TOKEN, base: poche.base, settimane: 200 }), /da 1 a 104/);
});
