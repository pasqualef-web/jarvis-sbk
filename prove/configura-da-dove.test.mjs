// Prove di «collega una fonte da dove sta la chiave» (lib/configura/da-dove.mjs): legge il valore da un file di
// variabili (anche con le barre rovesciate davanti ai trattini bassi) o accende GitHub con il gh già entrato, lo passa
// alla strada di oggi e risponde solo «collegata» o l'errore. Il valore non esce mai: non nella risposta, non negli
// errori, non nei file dell'assistente tranne la cassaforte. Niente valori scritti nella chiamata, un file solo per
// fonte, mai le cartelle di Claude o della Libreria.
//
// Tutto INVENTATO: la casa è una cartella temporanea, PostHog e AWS sono `fetch` finti, gh è una funzione finta che
// risponde solo a `auth status` (mai a `auth token`).

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { usaCassaforte } from '../lib/cassaforte.mjs';
import { ErroreJarvis } from '../lib/errori.mjs';
import { collegaDaDove, eFileDiVariabili, FILE_DA_DOVE, leggiDaDove, nomiDelTesto, senzaValori, variabiliDelTesto } from '../lib/configura/da-dove.mjs';
import { statoDirette } from '../lib/collega/dirette.mjs';
import { leggiGh } from '../lib/collega/gh.mjs';
import { cartellaTemporanea } from './aiuti.mjs';

usaCassaforte(null);

const ADESSO = new Date('2026-12-03T17:00:00Z');
const CHIAVE = 'phx_Kq7ZwXfinta0123456789abcdefghijklmnop';
const ID_AWS = 'AKIAQZ7XWFINTAPRV123';
const SEGRETA_AWS = 'Zq8Wxfinta0123456789/abcdefghijk+LMNOPQR';
const PASSWORD_DB = 'Pw9Zqfinta-Xdb-42x';
const VALORI = [CHIAVE, ID_AWS, SEGRETA_AWS, PASSWORD_DB];

function casaInventata(t) {
  const casa = cartellaTemporanea(t, 'configura-casa-');
  const dati = path.join(casa, 'Library', 'Application Support', 'Assistente AI Prova', 'dati');
  fs.mkdirSync(dati, { recursive: true });
  const progetto = path.join(casa, 'Progetti', 'sito');
  fs.mkdirSync(progetto, { recursive: true });
  // come lo scrive certo editor: le barre rovesciate davanti ai trattini bassi, nel nome e nel valore
  fs.writeFileSync(path.join(progetto, '.env'), [
    '# le chiavi del sito (inventate)',
    `export POSTHOG\\_PERSONAL\\_API\\_KEY=${CHIAVE.replace(/_/g, '\\_')}`,
    'POSTHOG_HOST="eu.posthog.com"   ',
    "POSTHOG_PROJECT_ID='12345' # il progetto",
    'VUOTA=',
    `PGPASSWORD=${PASSWORD_DB}`,
    'PGUSER=lettore',
    'PGDATABASE=sito',
    'PGPORT=1',
    '',
  ].join('\n'));
  fs.writeFileSync(path.join(progetto, 'appunti.txt'), `POSTHOG_PERSONAL_API_KEY=${CHIAVE}\n`);
  fs.mkdirSync(path.join(casa, 'Altro'), { recursive: true });
  fs.writeFileSync(path.join(casa, 'Altro', '.env'), 'POSTHOG_HOST=posthog.altrove.example\n');
  fs.mkdirSync(path.join(casa, '.aws'), { recursive: true });
  fs.writeFileSync(path.join(casa, '.aws', 'credentials'), `[default]\naws_access_key_id = ${ID_AWS}\naws_secret_access_key = ${SEGRETA_AWS}\n`);
  fs.writeFileSync(path.join(casa, '.aws', 'config'), '[default]\nregion = eu-west-1\n\n[profile altro]\nregion = us-east-1\n');
  fs.mkdirSync(path.join(casa, '.claude'), { recursive: true });
  fs.writeFileSync(path.join(casa, '.claude', '.env'), `POSTHOG_PERSONAL_API_KEY=${CHIAVE}\n`);
  fs.writeFileSync(path.join(dati, '.env'), `POSTHOG_PERSONAL_API_KEY=${CHIAVE}\n`);
  const config = { modo: 'vero', installato: true, cartellaDati: dati, fonti: { github: { attivo: false } }, cervello: { comando: ['claude'], ambiente: {} } };
  return { casa, progetto, dati, config, env: path.join(progetto, '.env') };
}

function posthogFinto() {
  const chiamate = [];
  const fetch = async (url, o) => {
    const u = new URL(url);
    chiamate.push({ host: u.hostname, percorso: u.pathname, auth: new Headers(o.headers).get('authorization') });
    const json = (stato, corpo) => new Response(JSON.stringify(corpo), { status: stato, headers: { 'content-type': 'application/json' } });
    if (new Headers(o.headers).get('authorization') !== `Bearer ${CHIAVE}`) return json(401, { detail: 'Invalid Personal API key.' });
    if (u.pathname === '/api/projects/12345/') return json(200, { id: 12345, name: 'Sito inventato' });
    return json(200, { results: [[1]], columns: ['1'] });
  };
  return { fetch, chiamate };
}

/** Il valore non è in nessun testo dato, nemmeno a pezzi di 8 caratteri. */
function senzaIValori(testo, cosa = 'testo') {
  const t = typeof testo === 'string' ? testo : JSON.stringify(testo);
  for (const v of VALORI) {
    for (let i = 0; i + 8 <= v.length; i += 1) assert.ok(!t.includes(v.slice(i, i + 8)), `${cosa}: nessun pezzo di un valore`);
  }
}

/** I file dell'assistente fuori dalla cassaforte (collegate.json) non hanno valori. */
function datiSenzaValori(dati) {
  for (const nome of fs.readdirSync(dati)) {
    if (nome === 'collegate.json' || nome === '.env') continue;
    const file = path.join(dati, nome);
    if (fs.statSync(file).isFile()) senzaIValori(fs.readFileSync(file, 'utf8'), nome);
  }
}

function rifiuta(promessa, atteso) {
  return assert.rejects(promessa, (e) => {
    assert.ok(e instanceof ErroreJarvis, `un ErroreJarvis, non ${e?.name}: ${e?.message}`);
    assert.match(e.message, atteso);
    senzaIValori(e.message, 'errore');
    return true;
  });
}

test('i file di variabili: nomi con le barre rovesciate, virgolette, export, commenti; dei nomi solo i nomi', () => {
  const v = variabiliDelTesto('export A\\_B\\_C=val\\_ore\nB="x # y"\nC=\'z\' # no\nD=w # commento\n[sez]\nE = f\n#G=h\n');
  assert.deepEqual(v.map((x) => [x.sezione, x.nome, x.valore]), [[null, 'A_B_C', 'val_ore'], [null, 'B', 'x # y'], [null, 'C', 'z'], [null, 'D', 'w'], ['sez', 'E', 'f']]);
  assert.deepEqual(nomiDelTesto(`TOKEN=${CHIAVE}\nVUOTA=\n`), [{ sezione: null, nome: 'TOKEN', pieno: true }, { sezione: null, nome: 'VUOTA', pieno: false }]);
  assert.ok(!JSON.stringify(nomiDelTesto(`TOKEN=${CHIAVE}`)).includes(CHIAVE.slice(0, 10)));
  for (const nome of ['.env', '.env.local', '.env.production', 'prod.env', '.envrc']) assert.ok(eFileDiVariabili(nome), nome);
  for (const nome of ['appunti.txt', 'env', '.environment', 'config.json', 'id_rsa']) assert.ok(!eFileDiVariabili(nome), nome);
  assert.equal(senzaValori(`la chiave ${CHIAVE.slice(5, 20)} non va`, [CHIAVE], 'generica'), 'generica');
  assert.equal(senzaValori('tutto bene', [CHIAVE], 'generica'), 'tutto bene');
});

test('PostHog dal .env con le barre rovesciate: collegata, la risposta dice solo «collegata», il valore resta in cassaforte', async (t) => {
  const { casa, dati, config, env } = casaInventata(t);
  const ph = posthogFinto();
  const esito = await collegaDaDove({
    config, id: 'posthog', da: 'Configurati da solo', adesso: ADESSO, casa, ambiente: {}, prove: { fetch: ph.fetch },
    campi: { chiave: { file: env, variabile: 'POSTHOG\\_PERSONAL\\_API\\_KEY' }, host: { file: env, variabile: 'POSTHOG_HOST' }, progetto: { file: env, variabile: 'POSTHOG_PROJECT_ID' } },
  });
  assert.deepEqual(esito, { ok: true, id: 'posthog', esito: 'collegata', messaggio: 'Fonte collegata: PostHog.' });
  assert.ok(ph.chiamate.length >= 1);
  assert.ok(ph.chiamate.every((c) => c.host === 'eu.posthog.com' && c.auth === `Bearer ${CHIAVE}`), 'il valore vero, letto dal file, è andato a PostHog e solo lì');
  assert.equal(statoDirette(dati).posthog.collegata, true);
  senzaIValori(statoDirette(dati), 'stato per la pagina');
  assert.deepEqual(leggiDaDove(dati), { posthog: { da: 'Configurati da solo', quando: ADESSO.toISOString() } });
  datiSenzaValori(dati);
  assert.ok(fs.existsSync(path.join(dati, FILE_DA_DOVE)));
});

test('niente valori scritti nella chiamata: solo «da dove»', async (t) => {
  const { casa, config, env } = casaInventata(t);
  const ph = posthogFinto();
  const base = { config, id: 'posthog', adesso: ADESSO, casa, ambiente: {}, prove: { fetch: ph.fetch } };
  await rifiuta(collegaDaDove({ ...base, campi: { chiave: CHIAVE, host: { file: env, variabile: 'POSTHOG_HOST' }, progetto: { file: env, variabile: 'POSTHOG_PROJECT_ID' } } }), /dove sta il valore/);
  await rifiuta(collegaDaDove({ ...base, campi: { chiave: { valore: CHIAVE }, host: { file: env, variabile: 'POSTHOG_HOST' }, progetto: { file: env, variabile: 'POSTHOG_PROJECT_ID' } } }), /dove sta il valore/);
  await rifiuta(collegaDaDove({ ...base, campi: { chiave: { file: env, variabile: 'X', valore: CHIAVE } } }), /dove sta il valore/);
  await rifiuta(collegaDaDove({ ...base, campi: { chiave: { file: env, variabile: 'POSTHOG_PERSONAL_API_KEY' }, host: { file: env, variabile: 'POSTHOG_HOST' } } }), /manca dove sta «ID del progetto»/);
  await rifiuta(collegaDaDove({ ...base, campi: { chiave: { file: env, variabile: 'POSTHOG_PERSONAL_API_KEY' }, progetto: { file: env, variabile: 'POSTHOG_PROJECT_ID' }, segreto: { file: env, variabile: 'A' } } }), /non ha il campo «segreto»/);
  assert.equal(ph.chiamate.length, 0, 'nessuna chiamata a PostHog');
});

test('i file: che non c\'è, la variabile che non c\'è o è vuota, un file che non è di variabili, le cartelle chiuse, fuori casa, due file mescolati', async (t) => {
  const { casa, progetto, dati, config, env } = casaInventata(t);
  const ph = posthogFinto();
  const prova = (campi) => collegaDaDove({ config, id: 'posthog', adesso: ADESSO, casa, ambiente: {}, prove: { fetch: ph.fetch }, campi });
  const tre = (file, chiave = 'POSTHOG_PERSONAL_API_KEY') => ({ chiave: { file, variabile: chiave }, host: { file, variabile: 'POSTHOG_HOST' }, progetto: { file, variabile: 'POSTHOG_PROJECT_ID' } });
  await rifiuta(prova(tre(path.join(progetto, '.env.manca'))), /non c'è/);
  await rifiuta(prova(tre(env, 'NON_C_E')), /non c'è la variabile NON_C_E/);
  await rifiuta(prova(tre(env, 'VUOTA')), /VUOTA è vuota/);
  await rifiuta(prova(tre(path.join(progetto, 'appunti.txt'))), /solo da file di variabili/);
  await rifiuta(prova(tre(path.join(casa, '.claude', '.env'))), /cartella che non apro/);
  await rifiuta(prova(tre(path.join(dati, '.env'))), /cartella che non apro/);
  await rifiuta(prova(tre('Progetti/sito/.env')), /percorso intero/);
  const fuori = cartellaTemporanea(t, 'configura-fuori-');
  fs.writeFileSync(path.join(fuori, '.env'), `POSTHOG_PERSONAL_API_KEY=${CHIAVE}\nPOSTHOG_HOST=eu.posthog.com\nPOSTHOG_PROJECT_ID=12345\n`);
  await rifiuta(prova(tre(path.join(fuori, '.env'))), /sta fuori/);
  // un collegamento dentro casa che porta fuori vale per dove porta
  fs.symlinkSync(path.join(fuori, '.env'), path.join(progetto, '.env.collegamento'));
  await rifiuta(prova(tre(path.join(progetto, '.env.collegamento'))), /sta fuori/);
  // la chiave da un file, il server da un altro: no
  await rifiuta(prova({ chiave: { file: env, variabile: 'POSTHOG_PERSONAL_API_KEY' }, host: { file: path.join(casa, 'Altro', '.env'), variabile: 'POSTHOG_HOST' }, progetto: { file: env, variabile: 'POSTHOG_PROJECT_ID' } }), /tutti nello stesso file/);
  assert.equal(ph.chiamate.length, 0, 'nessuna chiamata a PostHog');
  assert.equal(statoDirette(dati).posthog.collegata, false);
});

test('l\'errore del servizio non porta mai il valore, nemmeno quando il servizio lo ripete', async (t) => {
  const { casa, dati, config, env } = casaInventata(t);
  // un PostHog che rifiuta e ripete nella risposta quello che ha ricevuto
  const fetch = async (url, o) => new Response(JSON.stringify({ detail: `Invalid key ${new Headers(o.headers).get('authorization')}`, code: 'invalid' }), { status: 401, headers: { 'content-type': 'application/json' } });
  await rifiuta(collegaDaDove({ config, id: 'posthog', adesso: ADESSO, casa, ambiente: {}, prove: { fetch }, campi: { chiave: { file: env, variabile: 'POSTHOG_PERSONAL_API_KEY' }, host: { file: env, variabile: 'POSTHOG_HOST' }, progetto: { file: env, variabile: 'POSTHOG_PROJECT_ID' } } }), /PostHog/);
  assert.equal(statoDirette(dati).posthog.collegata, false);
  datiSenzaValori(dati);
});

test('CloudWatch dai due file di AWS (credenziali e regione), come la coppia che sono', async (t) => {
  const { casa, dati, config } = casaInventata(t);
  const chiamate = [];
  const fetch = async (url, o) => {
    chiamate.push({ url: String(url), auth: new Headers(o.headers).get('authorization') ?? '' });
    return new Response(JSON.stringify({ __type: 'AccessDeniedException' }), { status: 403, headers: { 'content-type': 'application/x-amz-json-1.0' } });
  };
  const cred = path.join(casa, '.aws', 'credentials');
  const conf = path.join(casa, '.aws', 'config');
  await rifiuta(collegaDaDove({
    config, id: 'cloudwatch', adesso: ADESSO, casa, ambiente: {}, prove: { fetch },
    campi: { idChiave: { file: cred, sezione: 'default', variabile: 'aws_access_key_id' }, chiaveSegreta: { file: cred, sezione: 'default', variabile: 'aws_secret_access_key' }, regione: { file: conf, sezione: 'altro', variabile: 'region' } },
  }), /./);
  assert.ok(chiamate.length >= 1, 'i valori letti dai due file sono arrivati ad AWS');
  assert.ok(chiamate[0].url.includes('us-east-1'), 'la regione del profilo «altro», da [profile altro]');
  assert.ok(chiamate[0].auth.includes(ID_AWS), 'l\'ID della chiave, dalla sezione [default] di credentials');
  assert.equal(statoDirette(dati).cloudwatch.collegata, false);
  datiSenzaValori(dati);
});

test('il database passa dalla stessa prova della pagina: la password non esce nemmeno quando non risponde', async (t) => {
  const { casa, dati, config, env } = casaInventata(t);
  await rifiuta(collegaDaDove({
    config, id: 'database', adesso: ADESSO, casa, ambiente: {},
    campi: { porta: { file: env, variabile: 'PGPORT' }, database: { file: env, variabile: 'PGDATABASE' }, utente: { file: env, variabile: 'PGUSER' }, password: { file: env, variabile: 'PGPASSWORD' } },
  }), /non risponde|tunnel/);
  assert.equal(statoDirette(dati).database.collegata, false);
  datiSenzaValori(dati);
});

test('GitHub con il gh già entrato: si accende la strada con gh, senza leggere nessun token', async (t) => {
  const { casa, dati, config } = casaInventata(t);
  const chiesti = [];
  const eseguiGh = (programma, argomenti, opzioni, fatto) => {
    chiesti.push(argomenti);
    setImmediate(() => (argomenti.includes('token') ? fatto(new Error('vietato')) : fatto(null, 'github.com\n  ✓ Logged in to github.com account prova-inventata (keyring)\n', '')));
    return { kill() {} };
  };
  const esito = await collegaDaDove({ config, id: 'github', da: 'il Jarvis di prova', adesso: ADESSO, casa, ambiente: {}, trovaGh: () => '/opt/finto/bin/gh', eseguiGh, campi: { token: { comando: 'gh' } } });
  assert.equal(esito.esito, 'collegata');
  assert.match(esito.messaggio, /GitHub, con gh \(account prova-inventata\)/);
  assert.deepEqual(chiesti, [['auth', 'status', '--hostname', 'github.com']], 'mai «gh auth token»');
  assert.deepEqual(leggiGh(dati), { acceso: true, comando: ['/opt/finto/bin/gh'], chi: 'prova-inventata', dal: ADESSO.toISOString() });
  assert.equal(config.fonti.github.attivo, true, 'la configurazione già letta lo vede subito');
  assert.equal(leggiDaDove(dati).github.da, 'il Jarvis di prova');
  // un comando per un'altra fonte, o con altri campi: no
  await rifiuta(collegaDaDove({ config, id: 'posthog', adesso: ADESSO, casa, ambiente: {}, campi: { chiave: { comando: 'gh' } } }), /solo GitHub/);
  await rifiuta(collegaDaDove({ config, id: 'github', adesso: ADESSO, casa, ambiente: {}, campi: { token: { comando: 'sh' } } }), /solo GitHub/);
  // gh non entrato: lo dice
  const fuori = (p, a, o, fatto) => {
    setImmediate(() => fatto(Object.assign(new Error('x'), { code: 1 }), '', 'You are not logged into any GitHub hosts.'));
    return { kill() {} };
  };
  await rifiuta(collegaDaDove({ config: { ...config, fonti: { github: { attivo: false } }, githubDellaPersona: null }, id: 'github', adesso: ADESSO, casa, ambiente: {}, trovaGh: () => '/opt/finto/bin/gh', eseguiGh: fuori, campi: { token: { comando: 'gh' } } }), /non è entrato/);
});

test('con i dati di esempio, o una fonte sconosciuta: niente', async (t) => {
  const { casa, config, env } = casaInventata(t);
  await rifiuta(collegaDaDove({ config: { ...config, modo: 'esempio' }, id: 'posthog', casa, campi: { chiave: { file: env, variabile: 'A' } } }), /dati di esempio/);
  await rifiuta(collegaDaDove({ config, id: 'stripe', casa, campi: { chiave: { file: env, variabile: 'A' } } }), /Fonte sconosciuta/);
});
