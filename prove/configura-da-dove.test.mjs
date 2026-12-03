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
import { collegaDaDove, eFileDiVariabili, FILE_DA_DOVE, leggiDaDove, nomiDelTesto, senzaValori, SLACK_A_MANO, variabiliDelTesto } from '../lib/configura/da-dove.mjs';
import { FILE_PERMESSI, salvaPermessi } from '../lib/permessi.mjs';
import { avviaPostgresFinto } from './finti/postgres-finto.mjs';
import { credenzialiDi, provaDiretta, statoDirette } from '../lib/collega/dirette.mjs';
import { interrogaDatabase, leggiDatabase } from '../lib/collega/database.mjs';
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
  // una frase sola per tutti i file che non si usano (B1): chi chiama non scopre se un file c'è, dove porta o cosa contiene
  const UNA = /non prendo POSTHOG_PERSONAL_API_KEY: non c'è la variabile POSTHOG_PERSONAL_API_KEY, è vuota, oppure il file sta in una cartella che non apro o non è un file di variabili/;
  await rifiuta(prova(tre(path.join(progetto, '.env.manca'))), UNA);
  await rifiuta(prova(tre(env, 'NON_C_E')), /non prendo NON_C_E: non c'è la variabile NON_C_E, è vuota, oppure/);
  await rifiuta(prova(tre(env, 'VUOTA')), /non prendo VUOTA: non c'è la variabile VUOTA, è vuota, oppure/);
  await rifiuta(prova(tre(path.join(progetto, 'appunti.txt'))), UNA);
  await rifiuta(prova(tre(path.join(casa, '.claude', '.env'))), UNA);
  await rifiuta(prova(tre(path.join(dati, '.env'))), UNA);
  await rifiuta(prova(tre('Progetti/sito/.env')), /percorso intero/);
  const fuori = cartellaTemporanea(t, 'configura-fuori-');
  fs.writeFileSync(path.join(fuori, '.env'), `POSTHOG_PERSONAL_API_KEY=${CHIAVE}\nPOSTHOG_HOST=eu.posthog.com\nPOSTHOG_PROJECT_ID=12345\n`);
  await rifiuta(prova(tre(path.join(fuori, '.env'))), UNA);
  // un collegamento dentro casa che porta fuori vale per dove porta
  fs.symlinkSync(path.join(fuori, '.env'), path.join(progetto, '.env.collegamento'));
  await rifiuta(prova(tre(path.join(progetto, '.env.collegamento'))), UNA);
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

// ----- le correzioni dopo la revisione di sicurezza del 3/12 (referto revisione-wv197-configura-mcp-0312) ---------------

test('M1: il database dalla strada «da dove» manda la password solo con SCRAM, mai in chiaro né MD5, nemmeno a 127.0.0.1', async (t) => {
  for (const auth of ['chiaro', 'md5']) {
    const { casa, dati, config, env } = casaInventata(t);
    const f = await avviaPostgresFinto({ auth, password: PASSWORD_DB, database: 'sito' });
    t.after(() => f.chiudi());
    await rifiuta(collegaDaDove({
      config, id: 'database', adesso: ADESSO, casa, ambiente: {}, prove: { connetti: f.connetti },
      campi: { porta: { file: env, variabile: 'PGPORT' }, database: { file: env, variabile: 'PGDATABASE' }, utente: { file: env, variabile: 'PGUSER' }, password: { file: env, variabile: 'PGPASSWORD' } },
    }), /solo con SCRAM/);
    assert.ok(f.chiamate() >= 1, `${auth}: il client è arrivato al server`);
    const risposte = f.registro.flatMap((v) => v.messaggi).filter((m) => m.tipo === 'p');
    assert.equal(risposte.length, 0, `${auth}: il server non ha ricevuto né la password né la sua impronta MD5`);
    assert.equal(statoDirette(dati).database.collegata, false);
    datiSenzaValori(dati);
  }
  // con SCRAM sì: la stessa strada collega
  const { casa, dati, config, env } = casaInventata(t);
  const f = await avviaPostgresFinto({ auth: 'scram', password: PASSWORD_DB, database: 'sito', scrive: false });
  t.after(() => f.chiudi());
  const esito = await collegaDaDove({
    config, id: 'database', adesso: ADESSO, casa, ambiente: {}, prove: { connetti: f.connetti },
    campi: { porta: { file: env, variabile: 'PGPORT' }, database: { file: env, variabile: 'PGDATABASE' }, utente: { file: env, variabile: 'PGUSER' }, password: { file: env, variabile: 'PGPASSWORD' } },
  });
  assert.equal(esito.esito, 'collegata');
  assert.equal(statoDirette(dati).database.collegata, true);
});

test('M2: le cartelle chiuse dalla persona, le protette, l\'account del cervello e SBK: da lì non si prende niente', async (t) => {
  const { casa, dati, config } = casaInventata(t);
  const ph = posthogFinto();
  const tre = (file) => ({ chiave: { file, variabile: 'POSTHOG_PERSONAL_API_KEY' }, host: { file, variabile: 'POSTHOG_HOST' }, progetto: { file, variabile: 'POSTHOG_PROJECT_ID' } });
  const scrivi = (cartella) => {
    fs.mkdirSync(cartella, { recursive: true });
    fs.writeFileSync(path.join(cartella, '.env'), `POSTHOG_PERSONAL_API_KEY=${CHIAVE}\nPOSTHOG_HOST=eu.posthog.com\nPOSTHOG_PROJECT_ID=12345\n`);
    return path.join(cartella, '.env');
  };
  const chiusa = scrivi(path.join(casa, 'Clienti', 'riservato'));
  const protetta = scrivi(path.join(casa, 'Desktop', 'Jarvis'));
  const account = scrivi(path.join(casa, 'account-cervello'));
  const sbk = scrivi(path.join(casa, 'sbk-dati'));
  const aperta = scrivi(path.join(casa, 'Clienti', 'aperto'));
  // la persona chiude «Clienti/riservato» da «Cosa può fare»: vale subito, anche con la configurazione già letta
  salvaPermessi(dati, (s) => { s.file.chiuse.push(path.dirname(chiusa)); });
  const conf = { ...config, protetti: { cartelle: [path.dirname(protetta)] }, cervello: { ...config.cervello, ambiente: { CLAUDE_CONFIG_DIR: path.dirname(account) } }, sbk: { tipo: 'incluso', cartellaDati: path.dirname(sbk) } };
  const UNA = /non prendo POSTHOG_PERSONAL_API_KEY: non c'è la variabile POSTHOG_PERSONAL_API_KEY, è vuota, oppure il file sta in una cartella che non apro/;
  for (const file of [chiusa, protetta, account, sbk]) {
    await rifiuta(collegaDaDove({ config: conf, id: 'posthog', adesso: ADESSO, casa, ambiente: {}, prove: { fetch: ph.fetch }, campi: tre(file) }), UNA);
  }
  // anche con un collegamento che dall'esterno porta dentro la cartella chiusa
  fs.symlinkSync(path.dirname(chiusa), path.join(casa, 'scorciatoia'));
  await rifiuta(collegaDaDove({ config: conf, id: 'posthog', adesso: ADESSO, casa, ambiente: {}, prove: { fetch: ph.fetch }, campi: tre(path.join(casa, 'scorciatoia', '.env')) }), UNA);
  assert.equal(ph.chiamate.length, 0, 'nessuna chiamata a PostHog dalle cartelle chiuse');
  // la cartella accanto, non chiusa: sì
  const esito = await collegaDaDove({ config: conf, id: 'posthog', adesso: ADESSO, casa, ambiente: {}, prove: { fetch: ph.fetch }, campi: tre(aperta) });
  assert.equal(esito.esito, 'collegata');
  assert.ok(fs.existsSync(path.join(dati, FILE_PERMESSI)));
});

test('B1: una frase sola, che non dice se un file c\'è, dove sta o cosa contiene', async (t) => {
  const { casa, config, env } = casaInventata(t);
  fs.mkdirSync(path.join(casa, '.ssh'), { recursive: true });
  fs.writeFileSync(path.join(casa, '.ssh', 'id_ed25519'), 'chiave inventata\n');
  const frase = async (file, variabile = 'POSTHOG_PERSONAL_API_KEY') => {
    try {
      await collegaDaDove({ config, id: 'posthog', adesso: ADESSO, casa, ambiente: {}, prove: { fetch: posthogFinto().fetch }, campi: { chiave: { file, variabile }, host: { file, variabile: 'POSTHOG_HOST' }, progetto: { file, variabile: 'POSTHOG_PROJECT_ID' } } });
    } catch (e) {
      return e.message.replace(/^Da \S+ /, 'Da <file> ');
    }
    return 'collegata';
  };
  const c = await frase(path.join(casa, '.ssh', 'id_ed25519'));
  assert.equal(await frase(path.join(casa, '.ssh', 'non-esiste')), c, 'c\'è o non c\'è: la stessa frase');
  assert.equal(await frase('/etc/hosts'), c, 'fuori casa: la stessa frase');
  assert.equal(await frase(path.join(casa, '.claude', 'nessuno')), c);
  // dentro un .env permesso: la variabile che non c'è e quella vuota hanno la stessa frase
  assert.equal(await frase(env, 'NON_C_E'), (await frase(env, 'VUOTA')).replace(/VUOTA/g, 'NON_C_E'));
});

test('B2: un pezzo di valore in fondo a una frase tagliata, anche sotto gli 8 caratteri, non esce', () => {
  for (let k = 4; k <= 7; k += 1) {
    assert.equal(senzaValori(`Il servizio ha risposto: token ${CHIAVE.slice(0, k)}…`, [CHIAVE], 'generica'), 'generica', `${k} caratteri`);
    assert.equal(senzaValori(`Il servizio ha risposto: token ${CHIAVE.slice(0, k)}`, [CHIAVE], 'generica'), 'generica', `${k} caratteri senza «…»`);
  }
  assert.equal(senzaValori('Il servizio non risponde.', [CHIAVE], 'generica'), 'Il servizio non risponde.');
});

test('B3: i file di AWS valgono solo per CloudWatch: la chiave segreta di AWS non va a un altro servizio', async (t) => {
  const { casa, dati, config } = casaInventata(t);
  const chiamate = [];
  const fetch = async (url, o) => {
    chiamate.push({ url: String(url), auth: new Headers(o?.headers).get('authorization') ?? '' });
    return new Response('{}', { status: 401, headers: { 'content-type': 'application/json' } });
  };
  // una chiave con la forma di quella di Sentry, scritta in una sezione del file di AWS: prima partiva verso Sentry
  const cred = path.join(casa, '.aws', 'credentials');
  fs.appendFileSync(cred, `\n[lavoro]\naws_access_key_id = sntryu_${'a1'.repeat(32)}\n`);
  await rifiuta(collegaDaDove({
    config, id: 'sentry', adesso: ADESSO, casa, ambiente: {}, prove: { fetch },
    campi: { token: { file: cred, sezione: 'lavoro', variabile: 'aws_access_key_id' }, organizzazione: { file: path.join(casa, '.aws', 'config'), sezione: 'default', variabile: 'region' } },
  }), /I file di AWS \(~\/\.aws\) valgono solo per CloudWatch: per Sentry dimmi un file \.env/);
  assert.equal(chiamate.length, 0, 'niente è partito verso Sentry');
  assert.equal(statoDirette(dati).sentry.collegata, false);
});

test('Slack con la chiave non si collega mai da qui: una frase sola, senza aprire nessun file', async (t) => {
  const { casa, dati, config, progetto } = casaInventata(t);
  const file = path.join(progetto, '.env.slack');
  fs.writeFileSync(file, 'SLACK_USER_TOKEN=xoxp-0000-finta-per-le-prove\n');
  const aperti = [];
  for (const nome of ['readFileSync', 'statSync', 'realpathSync', 'openSync']) {
    const prima = fs[nome];
    t.mock.method(fs, nome, function (...a) {
      if (String(a[0]).startsWith(casa)) aperti.push(`${nome} ${a[0]}`);
      return prima.apply(this, a);
    });
  }
  for (const campi of [{ token: { file, variabile: 'SLACK_USER_TOKEN' } }, { token: { file: path.join(progetto, 'non-esiste'), variabile: 'X' } }, { niente: 1 }]) {
    await assert.rejects(collegaDaDove({ config, id: 'slack', da: 'la porta', adesso: ADESSO, casa, ambiente: {}, campi }), (e) => e.message === SLACK_A_MANO);
  }
  t.mock.restoreAll();
  assert.deepEqual(aperti, [], 'nessun file guardato');
  assert.equal(statoDirette(dati).slack.collegata, false);
});

// ----- la seconda passata della revisione (revisione-wv197-seconda-passata-0312, aggiunta delle 17:53) ------------------

const campiDb = (env) => ({ porta: { file: env, variabile: 'PGPORT' }, database: { file: env, variabile: 'PGDATABASE' }, utente: { file: env, variabile: 'PGUSER' }, password: { file: env, variabile: 'PGPASSWORD' } });
const risposteDiPassword = (f) => f.registro.flatMap((v) => v.messaggi).filter((m) => m.tipo === 'p').length;

test('M1, le letture dopo: il database entrato da «da dove» resta «solo SCRAM» per il lettore e per `db`; quello collegato a mano no', async (t) => {
  const { casa, dati, config, env } = casaInventata(t);
  const buono = await avviaPostgresFinto({ auth: 'scram', password: PASSWORD_DB, database: 'sito', scrive: false });
  t.after(() => buono.chiudi());
  await collegaDaDove({ config, id: 'database', adesso: ADESSO, casa, ambiente: {}, prove: { connetti: buono.connetti }, campi: campiDb(env) });
  const credenziali = credenzialiDi(dati, 'database');
  assert.equal(credenziali.soloScram, true, 'il segno è nella voce della fonte');
  // il tunnel si chiude, alla stessa porta risponde un altro che chiede la password in chiaro
  const altro = await avviaPostgresFinto({ auth: 'chiaro', password: PASSWORD_DB, database: 'sito' });
  t.after(() => altro.chiudi());
  await assert.rejects(interrogaDatabase({ credenziali: credenzialiDi(dati, 'database'), cartellaDati: dati, sql: 'SELECT 1', connetti: altro.connetti }), /solo con SCRAM/);
  await assert.rejects(leggiDatabase({ credenziali: credenzialiDi(dati, 'database'), cartellaDati: dati, connetti: altro.connetti }), /solo con SCRAM/);
  assert.ok(altro.chiamate() >= 2);
  assert.equal(risposteDiPassword(altro), 0, 'né `db` né il lettore hanno mandato la password');
  datiSenzaValori(dati);

  // collegato a mano dalla pagina: come prima (la password in chiaro verso questo computer, dove passa il tunnel)
  const aMano = cartellaTemporanea(t, 'configura-a-mano-');
  const esito = await provaDiretta({ cartellaDati: aMano, id: 'database', adesso: ADESSO, campi: { porta: '1', database: 'sito', utente: 'lettore', password: PASSWORD_DB }, prove: { connetti: altro.connetti } });
  assert.equal(esito.ok, true);
  assert.equal(credenzialiDi(aMano, 'database').soloScram, undefined, 'a mano: nessun segno');
  const r = await interrogaDatabase({ credenziali: credenzialiDi(aMano, 'database'), cartellaDati: aMano, sql: 'SELECT 1', connetti: altro.connetti });
  assert.equal(r.righe.length, 1, 'le letture del database collegato a mano non cambiano');
});

test('N2: nella strada «solo SCRAM» meno di 4096 giri non bastano: la prova della password non parte', async (t) => {
  const { casa, dati, config, env } = casaInventata(t);
  const debole = await avviaPostgresFinto({ auth: 'scram', password: PASSWORD_DB, database: 'sito', iterazioni: 1 });
  t.after(() => debole.chiudi());
  await rifiuta(collegaDaDove({ config, id: 'database', adesso: ADESSO, casa, ambiente: {}, prove: { connetti: debole.connetti }, campi: campiDb(env) }), /troppi pochi giri/);
  assert.equal(risposteDiPassword(debole), 1, 'solo il primo messaggio di SCRAM, mai quello con la prova della password');
  assert.equal(statoDirette(dati).database.collegata, false);
  // a mano dalla pagina resta com'era
  const aMano = cartellaTemporanea(t, 'configura-a-mano-');
  const esito = await provaDiretta({ cartellaDati: aMano, id: 'database', adesso: ADESSO, campi: { porta: '1', database: 'sito', utente: 'lettore', password: PASSWORD_DB }, prove: { connetti: debole.connetti } });
  assert.equal(esito.ok, true);
});

test('B1, il resto: «stesso file» e «AWS solo per CloudWatch» si decidono sui percorsi scritti, prima di guardare il disco', async (t) => {
  const { casa, config, env } = casaInventata(t);
  const toccati = [];
  for (const nome of ['readFileSync', 'statSync', 'realpathSync', 'existsSync', 'openSync', 'lstatSync']) {
    const prima = fs[nome];
    t.mock.method(fs, nome, function (...a) {
      if (String(a[0]).includes(path.basename(casa))) toccati.push(`${nome} ${a[0]}`);
      return prima.apply(this, a);
    });
  }
  const frase = async (campi, id = 'posthog') => {
    try {
      await collegaDaDove({ config, id, adesso: ADESSO, casa, ambiente: {}, prove: { fetch: posthogFinto().fetch }, campi });
    } catch (e) {
      return e.message;
    }
    return 'collegata';
  };
  const conHost = (file) => ({ chiave: { file: env, variabile: 'POSTHOG_PERSONAL_API_KEY' }, host: { file, variabile: 'POSTHOG_HOST' }, progetto: { file: env, variabile: 'POSTHOG_PROJECT_ID' } });
  const c = await frase(conHost(path.join(casa, 'Altro', '.env')));
  assert.match(c, /devono stare tutti nello stesso file/);
  assert.equal(await frase(conHost(path.join(casa, 'NonEsiste', '.env'))), c, 'il secondo file c\'è o non c\'è: la stessa frase');
  const aws = (file) => ({ token: { file, sezione: 'default', variabile: 'aws_access_key_id' } });
  const a = await frase(aws(path.join(casa, '.aws', 'credentials')), 'clarity');
  assert.match(a, /valgono solo per CloudWatch/);
  assert.equal(await frase(aws(path.join(casa, '.aws', 'config')), 'clarity'), a);
  fs.renameSync(path.join(casa, '.aws'), path.join(casa, '.aws-via'));
  toccati.length = 0;
  assert.equal(await frase(aws(path.join(casa, '.aws', 'credentials')), 'clarity'), a, 'i file di AWS ci sono o non ci sono: la stessa frase');
  assert.equal(await frase(conHost(path.join(casa, 'NonEsiste', '.env'))), c);
  t.mock.restoreAll();
  assert.deepEqual(toccati, [], 'nessun file della casa guardato');
});
