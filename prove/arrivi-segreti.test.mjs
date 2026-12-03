// Prove dei segreti tolti da quello che arriva da fuori (lib/arrivi/segreti.mjs): i formati noti dei token, i blocchi
// di chiavi private, le assegnazioni a un nome che dice «segreto», le credenziali negli indirizzi. Il valore tolto non
// resta da nessuna parte; i segnaposto restano; rifatta su un testo pulito non toglie niente.
// Solo chiavi FINTE, costruite qui: nessuna chiave vera entra in questo file.

import test from 'node:test';
import assert from 'node:assert/strict';
import { SEGNO, haSegreti, togliSegreti } from '../lib/arrivi/segreti.mjs';

/** Una sequenza finta di `n` caratteri, sempre la stessa: lettere e cifre. */
const finto = (n, base = 'Fint0') => base.repeat(Math.ceil(n / base.length)).slice(0, n);

const TOKEN = {
  anthropic: `sk-ant-api03-${finto(40)}`,
  openaiProgetto: `sk-proj-${finto(40)}`,
  openai: `sk-${finto(48)}`,
  github: `ghp_${finto(36)}`,
  githubOauth: `gho_${finto(36)}`,
  githubPat: `github_pat_${finto(22)}_${finto(59)}`,
  gitlab: `glpat-${finto(20)}`,
  slackBot: `xoxb-1234567890-${finto(24)}`,
  slackUtente: `xoxp-1234567890-${finto(30)}`,
  slackApp: `xapp-1-${finto(30)}`,
  awsId: `AKIA${'FINTO0123456789X'.slice(0, 16)}`,
  awsTemporanea: `ASIA${'FINTOABCDEFGHIJK'.slice(0, 16)}`,
  google: `AIza${finto(35)}`,
  posthog: `phx_${finto(40)}`,
  posthogProgetto: `phc_${finto(40)}`,
  sentry: `sntrys_${finto(60)}`,
  shopify: `shpat_${finto(32)}`,
  npm: `npm_${finto(36)}`,
  pypi: `pypi-${finto(60)}`,
  huggingface: `hf_${finto(34)}`,
  stripe: `sk_live_${finto(24)}`,
  stripeRistretta: `rk_test_${finto(24)}`,
  webhook: `whsec_${finto(32)}`,
  jwt: `eyJ${finto(20)}.eyJ${finto(30)}.${finto(40)}`,
};

test('i formati noti dei token si tolgono, uno per uno, e il valore non resta', () => {
  for (const [nome, valore] of Object.entries(TOKEN)) {
    const { testo, tolti } = togliSegreti(`La chiave di prova (${nome}) è ${valore} e basta.`);
    assert.equal(tolti, 1, nome);
    assert.ok(!testo.includes(valore), nome);
    assert.equal(testo, `La chiave di prova (${nome}) è ${SEGNO} e basta.`, nome);
  }
});

test('i blocchi di chiavi private: con la fine, e senza (fino in fondo)', () => {
  const blocco = `-----BEGIN OPENSSH PRIVATE KEY-----\n${finto(64)}\n${finto(64)}\n-----END OPENSSH PRIVATE KEY-----`;
  const r = togliSegreti(`prima\n${blocco}\ndopo`);
  assert.equal(r.tolti, 1);
  assert.equal(r.testo, `prima\n${SEGNO}\ndopo`);
  const rsa = togliSegreti(`-----BEGIN RSA PRIVATE KEY-----\n${finto(64)}\n-----END RSA PRIVATE KEY-----`);
  assert.equal(rsa.testo, SEGNO);
  const pgp = togliSegreti(`-----BEGIN PGP PRIVATE KEY BLOCK-----\n${finto(64)}\n-----END PGP PRIVATE KEY BLOCK-----\nfine`);
  assert.equal(pgp.testo, `${SEGNO}\nfine`);
  const tronco = togliSegreti(`chiave:\n-----BEGIN PRIVATE KEY-----\n${finto(64)}\n${finto(30)}`);
  assert.equal(tronco.tolti, 1);
  assert.equal(tronco.testo, `chiave:\n${SEGNO}`);
});

test('le righe NOME=valore con un nome che dice «segreto»: env, export, virgolette, barre rovesciate', () => {
  const env = [
    `PASSWORD=finta-${finto(8)}`,
    `DB_PASSWORD=${finto(12)}`,
    `export GITHUB_TOKEN=${finto(20)}`,
    `API_KEY="${finto(24)}"`,
    `CLIENT_SECRET='${finto(24)}'`,
    `AWS_SECRET_ACCESS_KEY=${finto(40)}`,
    `PRIVATE_KEY=${finto(30)}`,
    `SLACK_AUTH=${finto(16)}`,
    `DB\\_PASSWORD=${finto(10)}`,
    `GITHUB\\_TOKEN=${finto(20)}`,
    `apiKey=${finto(20)}`,
    `dbPasswd = ${finto(10)}`,
    `MY_CREDENTIALS=${finto(18)}`,
  ];
  for (const r of env) {
    const valore = r.split('=').slice(1).join('=').trim().replace(/^["']|["']$/g, '');
    const { testo, tolti } = togliSegreti(r);
    assert.equal(tolti, 1, r);
    assert.ok(!testo.includes(valore), r);
    assert.ok(testo.includes(SEGNO), r);
  }
  // le virgolette restano attorno al segno, il nome resta com'è
  assert.equal(togliSegreti(`API_KEY="${finto(24)}"`).testo, `API_KEY="${SEGNO}"`);
  assert.equal(togliSegreti(`export GITHUB_TOKEN=${finto(20)}`).testo, `export GITHUB_TOKEN=${SEGNO}`);
  assert.equal(togliSegreti(`DB\\_PASSWORD=${finto(10)}`).testo, `DB\\_PASSWORD=${SEGNO}`);
});

test('YAML e JSON: «nome: valore» a fine riga, e «"nome": "valore"»', () => {
  const yaml = togliSegreti(`database:\n  user: mario\n  password: ${finto(12)}\n  token: "${finto(20)}"\n`);
  assert.equal(yaml.tolti, 2);
  assert.equal(yaml.testo, `database:\n  user: mario\n  password: ${SEGNO}\n  token: "${SEGNO}"\n`);
  const json = togliSegreti(`{"client_secret": "${finto(20)}", "name": "Prova", "apiKey": "${finto(20)}"}`);
  assert.equal(json.tolti, 2);
  assert.equal(json.testo, `{"client_secret": "${SEGNO}", "name": "Prova", "apiKey": "${SEGNO}"}`);
  // un punto di elenco con la password
  assert.equal(togliSegreti(`- Password: ${finto(12)}`).testo, `- Password: ${SEGNO}`);
});

test('la prosa resta: «Password: usa quella di …» non è un valore, e le parole simili non sono segreti', () => {
  for (const t of [
    'Password: usa quella del portachiavi, non scriverla mai qui.',
    'Il token di GitHub lo prende gh da solo: non serve copiarlo.',
    'AUTHOR=Mario Rossi',
    'BYPASS_CACHE=true',
    'MAX_TOKENS=4096',
    'TOKEN_TTL=3600',
    'ENABLE_AUTH=false',
    'task-' + finto(30),
    'risk-' + finto(30),
    'Una chiave: si chiede alla persona.',
    'Basic authenticationmechanism',
    'Bearer authenticationmechanism',
  ]) {
    const r = togliSegreti(t);
    assert.equal(r.tolti, 0, t);
    assert.equal(r.testo, t, t);
  }
});

test('i segnaposto restano: <…>, xxx, …, ${VAR}, $VAR, {{…}}, ***, vuoto', () => {
  for (const t of [
    'TOKEN=<il tuo token>',
    'API_KEY=xxx',
    'API_KEY=XXXXXXXX',
    'PASSWORD=…',
    'PASSWORD=...',
    'API_KEY=${API_KEY}',
    'GITHUB_TOKEN=$GH_TOKEN',
    'CLIENT_SECRET={{ secret }}',
    'PASSWORD=***',
    'PASSWORD=',
    'password: <la tua password>',
    'url https://<utente>:<password>@host.example',
  ]) {
    const r = togliSegreti(t);
    assert.equal(r.tolti, 0, t);
    assert.equal(r.testo, t, t);
  }
  // un numero corto vale come password solo se il nome dice «password»
  assert.equal(togliSegreti('DB_PASSWORD=1234').tolti, 1);
});

test('utente e password negli indirizzi: si toglie solo «utente:password»', () => {
  const r = togliSegreti(`postgres://mario:${finto(12)}@db.example:5432/prova e https://anna:${finto(10)}@git.example/repo.git`);
  assert.equal(r.tolti, 2);
  assert.equal(r.testo, `postgres://${SEGNO}@db.example:5432/prova e https://${SEGNO}@git.example/repo.git`);
  // un indirizzo con l'utente e basta non ha segreti
  assert.equal(togliSegreti('ssh://git@github.example/prova.git').tolti, 0);
});

test('Bearer e Basic nelle intestazioni: il token va via, la parola resta', () => {
  const r = togliSegreti(`curl -H "Authorization: Bearer ${finto(40)}" -H "Authorization: Basic ${Buffer.from('mario:finta123').toString('base64')}"`);
  assert.equal(r.tolti, 2);
  assert.equal(r.testo, `curl -H "Authorization: Bearer ${SEGNO}" -H "Authorization: Basic ${SEGNO}"`);
});

test('nei parametri di un indirizzo: ?token=… e &api_key=…', () => {
  const r = togliSegreti(`https://cal.example/feed.ics?token=${finto(20)}&api_key=${finto(20)}&vista=mese`);
  assert.equal(r.tolti, 2);
  assert.equal(r.testo, `https://cal.example/feed.ics?token=${SEGNO}&api_key=${SEGNO}&vista=mese`);
});

test('rifatta su un testo già pulito non toglie niente (idempotente), e il conto torna', () => {
  const tutto = [
    ...Object.values(TOKEN).map((v) => `- chiave ${v}`),
    `-----BEGIN EC PRIVATE KEY-----\n${finto(40)}\n-----END EC PRIVATE KEY-----`,
    `PASSWORD=${finto(10)}`,
    `export SECRET_KEY="${finto(20)}"`,
    `password: ${finto(10)}`,
    `{"token": "${finto(20)}"}`,
    `https://mario:${finto(10)}@host.example`,
    `Authorization: Bearer ${finto(30)}`,
  ].join('\n');
  const prima = togliSegreti(tutto);
  assert.equal(prima.tolti, Object.keys(TOKEN).length + 7);
  const dopo = togliSegreti(prima.testo);
  assert.equal(dopo.tolti, 0);
  assert.equal(dopo.testo, prima.testo);
  // nessun pezzo di valore finto resta
  assert.ok(!/Fint0Fint0/.test(prima.testo), prima.testo);
  assert.equal(haSegreti(prima.testo), false);
  assert.equal(haSegreti(tutto), true);
});

test('quello che non è testo dà un testo vuoto, senza errori', () => {
  assert.deepEqual(togliSegreti(undefined), { testo: '', tolti: 0 });
  assert.deepEqual(togliSegreti(42), { testo: '', tolti: 0 });
  assert.deepEqual(togliSegreti(''), { testo: '', tolti: 0 });
  assert.equal(haSegreti(null), false);
});
