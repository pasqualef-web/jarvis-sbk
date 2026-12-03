// Prove dei segreti tolti da quello che arriva da fuori (lib/arrivi/segreti.mjs): i formati noti dei token, i blocchi
// di chiavi private, le assegnazioni a un nome che dice «segreto», le credenziali negli indirizzi, le tabelle, la prosa
// e le sequenze che sembrano a caso. Il valore tolto non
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
  telegram: `7123456789:${finto(35)}`,
  googleOauth: `GOCSPX-${finto(28)}`,
  sendgrid: `SG.${finto(22)}.${finto(43)}`,
  notion: `ntn_${finto(46)}`,
  notionVecchio: `secret_${finto(43)}`,
};

/**
 * Una sequenza finta che sembra a caso, sempre la stessa per lo stesso seme: serve per le chiavi senza un formato
 * noto (riconosciute perché sembrano a caso). Nessuna chiave vera: la costruisce la prova.
 */
function aCaso(n, seme = 7, alfabeto = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789') {
  let x = seme;
  let s = '';
  for (let i = 0; i < n; i += 1) {
    x = (x * 1103515245 + 12345) % 2147483648;
    s += alfabeto[Math.floor(x / 65536) % alfabeto.length];
  }
  return s;
}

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

test('senza un formato noto: le sequenze che sembrano a caso e la chiave segreta di AWS si tolgono', () => {
  const casuale = aCaso(40, 11);
  const aws = `${aCaso(13, 3)}/${aCaso(12, 5)}/${aCaso(13, 9)}`;
  for (const t of [`random ${casuale} e poi`, `aws secret ${aws}`, `chiave (${aCaso(64, 21)})`, `${aCaso(32, 13)}`]) {
    const r = togliSegreti(t);
    assert.equal(r.tolti, 1, t);
    assert.ok(r.testo.includes(SEGNO), t);
    assert.equal(togliSegreti(r.testo).tolti, 0, t);
  }
  assert.equal(togliSegreti(`aws secret ${aws}`).testo, `aws secret ${SEGNO}`);
});

test('le tabelle markdown: la colonna con un nome segreto e la riga che comincia con un nome segreto', () => {
  const pw = `Pw-${finto(10)}!`;
  const colonna = togliSegreti(`| Servizio | Password |\n|---|---|\n| Radar | ${pw} |\n| Sito | nel portachiavi |\n| Posta | <da chiedere> |`);
  assert.equal(colonna.tolti, 1);
  assert.equal(colonna.testo, `| Servizio | Password |\n|---|---|\n| Radar | ${SEGNO} |\n| Sito | nel portachiavi |\n| Posta | <da chiedere> |`);
  const righe = togliSegreti(`| nome | valore |\n|---|---|\n| DB_PASSWORD | \`${pw}\` |\n| utente | anna |\n| host | db.example |`);
  assert.equal(righe.tolti, 1);
  assert.ok(!righe.testo.includes(pw));
  assert.ok(righe.testo.includes('| utente | anna |') && righe.testo.includes('| host | db.example |'));
  // una tabella senza nomi segreti resta com'è
  const normale = '| Nome | Valore |\n|---|---|\n| host | db.example |\n| porta | 5432 |';
  assert.deepEqual(togliSegreti(normale), { testo: normale, tolti: 0 });
});

test('la prosa con un valore che ha la forma di una credenziale, e il nome fra backtick a metà riga', () => {
  const pw = `Pw-${finto(10)}!`;
  for (const [prima, dopo] of [
    [`La password del server è ${pw}`, `La password del server è ${SEGNO}`],
    [`password del db: ${pw} (cambiata)`, `password del db: ${SEGNO} (cambiata)`],
    [`Il token è ${pw}.`, `Il token è ${SEGNO}.`],
    [`- \`DB_PASSWORD\`: \`${pw}\` (in produzione)`, `- \`DB_PASSWORD\`: \`${SEGNO}\` (in produzione)`],
    [`**Password**: ${pw} (per il sito)`, `**Password**: ${SEGNO} (per il sito)`],
  ]) {
    const r = togliSegreti(prima);
    assert.equal(r.tolti, 1, prima);
    assert.equal(r.testo, dopo, prima);
    assert.equal(togliSegreti(r.testo).tolti, 0, prima);
  }
});

test('restano: sha, uuid, percorsi, date, «la password è quella di sempre», le sequenze che non sembrano a caso', () => {
  for (const t of [
    `commit ${aCaso(40, 5, '0123456789abcdef')}`,
    `SHA-256 ${aCaso(64, 6, '0123456789ABCDEF')}`,
    'uuid 550e8400-e29b-41d4-a716-446655440000',
    'src/components/AssistantPanel/IndexView.tsx',
    'Il ramo wv197-sbk-design-versione-2026-12-03-DefinitivoABC va unito.',
    `ripetuta ${finto(40)}`,
    'La password è quella di sempre.',
    'la password è nel portachiavi',
    'il pin è 1234',
    'il token è scaduto il 2026-12-03',
    'la chiave: ~/.ssh/id_ed25519',
    'la chiave è config.json',
    'la password: 1Password',
    '**Password**: chiedila alla persona',
    'ID evento 01HQZ8V9K3XJ7M2P4R6T8W0YAB',
  ]) {
    const r = togliSegreti(t);
    assert.equal(r.tolti, 0, t);
    assert.equal(r.testo, t, t);
  }
});

test('M5: gli indirizzi con una / o una @ nella password, Azure, psw e pw, il webhook di Slack, Mailgun, Bearer senza cifre', () => {
  const pw = `Pw-${finto(10)}`;
  const casi = [
    [`postgres://admin:pa/${pw}@db.example/x`, `postgres://${SEGNO}@db.example/x`],
    [`postgres://admin:p@${pw}:w0@db.example/x`, `postgres://${SEGNO}@db.example/x`],
    [`DefaultEndpointsProtocol=https;AccountName=finto;AccountKey=${aCaso(86, 3)}==;EndpointSuffix=core.windows.net`, null],
    [`chiave ${aCaso(88, 5)}`, `chiave ${SEGNO}`],
    [`psw: ${pw}`, `psw: ${SEGNO}`],
    [`DB_PW=${pw}`, `DB_PW=${SEGNO}`],
    [`il webhook è https://hooks.slack.com/services/T${finto(8)}/B${finto(8)}/${finto(24)} per gli avvisi`, `il webhook è ${SEGNO} per gli avvisi`],
    [`MAILGUN key-${aCaso(32, 9, '0123456789abcdef')}`, `MAILGUN ${SEGNO}`],
    [`Authorization: Bearer ${aCaso(24, 4, 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz')}`, `Authorization: Bearer ${SEGNO}`],
  ];
  for (const [prima, dopo] of casi) {
    const r = togliSegreti(prima);
    assert.ok(r.tolti >= 1, prima);
    if (dopo) assert.equal(r.testo, dopo, prima);
    assert.ok(!r.testo.includes(pw), prima);
    assert.equal(togliSegreti(r.testo).tolti, 0, prima);
  }
  // Azure: la chiave non resta, il resto della stringa sì
  const azure = togliSegreti(`AccountName=finto;AccountKey=${aCaso(86, 3)}==;EndpointSuffix=core.windows.net`).testo;
  assert.ok(!azure.includes(aCaso(86, 3)) && azure.includes('AccountName=finto') && azure.includes('EndpointSuffix=core.windows.net'), azure);
  // restano
  for (const t of [
    'https://host.example:8080/path?x=a@b',
    'https://medium.example/@autore/articolo',
    'ssh://git@github.com/org/repo.git',
    'mailto:anna@esempio.it',
    'https://u:${PASSWORD}@host.example/x',
    'PW_TIMEOUT=30',
    'PW_TEST_HTML_REPORT_OPEN=never',
    'lancia pwd per vedere la cartella',
    'monkey-business',
  ]) assert.deepEqual(togliSegreti(t), { testo: t, tolti: 0 }, t);
});

test('quello che non è testo dà un testo vuoto, senza errori', () => {
  assert.deepEqual(togliSegreti(undefined), { testo: '', tolti: 0 });
  assert.deepEqual(togliSegreti(42), { testo: '', tolti: 0 });
  assert.deepEqual(togliSegreti(''), { testo: '', tolti: 0 });
  assert.equal(haSegreti(null), false);
});

test('M5, seconda passata: il valore senza virgolette con & o ; va via tutto, Bearer senza cifre, Mailgun con lettere', () => {
  for (const [prima, dopo] of [
    ['PASSWORD=pa&ssw0rd-lunga-segreta', `PASSWORD=${SEGNO}`],
    ['token=abc;def-ghi-segreto-lungo', `token=${SEGNO}`],
    ['export DB_PASSWORD=pa)ss,w0rd;x&y fine', `export DB_PASSWORD=${SEGNO} fine`],
    ['password: pa&ss;w0rd-lunga', `password: ${SEGNO}`],
    // un nome che non è da segreto non nasconde quello dopo
    ['host=db.esempio.example;password=pa&ss-segreta', `host=db.esempio.example;password=${SEGNO}`],
    ['Authorization: Bearer abcdefabcdefabcdefabcdef', `Authorization: Bearer ${SEGNO}`],
    [`mailgun ${'key-'}${'3ax6xnjp29jd6fds4gc373sgvjxteol0'}`, `mailgun ${SEGNO}`],
  ]) {
    const r = togliSegreti(prima);
    assert.equal(r.testo, dopo, prima);
    assert.ok(r.tolti >= 1, prima);
  }
  // restano: i nomi che non sono da segreto, un indirizzo con la query, i segnaposto
  for (const t of ['https://esempio.example/?page=2&sort=nome', 'MAX_TOKENS=4096;TOKEN_TTL=3600', 'PASSWORD=${DB_PASSWORD}']) {
    assert.deepEqual(togliSegreti(t), { testo: t, tolti: 0 }, t);
  }
});
