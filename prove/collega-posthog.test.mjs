// Prove di PostHog collegato con una chiave API personale di sola lettura: solo la lettura del progetto e una query
// HogQL `SELECT`, l'host scelto dalla persona mai nella rete interna, gli errori in italiano senza la chiave.
//
// Chiavi, progetti e numeri sono INVENTATI. PostHog è un `fetch` finto: nessuna prova esce da questo computer. Il DNS,
// dove serve, è finto (`risolvi`).

import test from 'node:test';
import assert from 'node:assert/strict';
import { credenzialiPosthog, HOST_PERMESSI, leggiPosthog, MINIMO_MINUTI, NOME_QUERY, PERMESSI_POSTHOG, provaPosthog } from '../lib/collega/posthog.mjs';
import { ErroreJarvis } from '../lib/errori.mjs';

const ADESSO = new Date('2026-12-01T23:30:00Z');
const CHIAVE = 'phx_ChiaveFintaDiProva0123456789abcdefghijklmnopq';
const CRED = { chiave: CHIAVE, host: 'eu.posthog.com', progetto: '12345' };
const SEGRETI = [CHIAVE, CHIAVE.slice(4)];
const PROGETTO = { id: 12345, name: 'Sito principale', timezone: 'Europe/Rome', api_token: 'phc_PubblicaDelProgetto0123456789' };

/**
 * Un PostHog finto. `permessi`: gli scope della chiave; `progetti`: quelli che la chiave può leggere (vuoto = tutti);
 * `righe`: la risposta della query dei 7 giorni; `guasto(richiesta)`: una risposta al posto di quella giusta.
 */
function posthogFinto({ permessi = PERMESSI_POSTHOG, progetti = [], progetto = PROGETTO, righe = null, guasto = null } = {}) {
  const chiamate = [];
  const json = (stato, corpo) => new Response(JSON.stringify(corpo), { status: stato, headers: { 'content-type': 'application/json' } });
  const fetch = async (url, o) => {
    const u = new URL(url);
    const testa = new Headers(o.headers);
    const corpo = o.body === undefined ? null : JSON.parse(String(o.body));
    const richiesta = { metodo: o.method, host: u.hostname, percorso: u.pathname, query: u.search, auth: testa.get('authorization'), tipo: testa.get('content-type'), corpo };
    chiamate.push(richiesta);
    if (guasto) {
      const g = await guasto(richiesta);
      if (g) return g;
    }
    if (richiesta.auth !== `Bearer ${CHIAVE}`) return json(401, { type: 'authentication_error', code: 'invalid_personal_api_key', detail: 'Invalid Personal API key.' });
    const m = /^\/api\/projects\/(\d+)\/(query\/)?$/.exec(u.pathname);
    if (!m) return json(404, { type: 'invalid_request', code: 'not_found', detail: 'Not found.' });
    if (m[1] !== String(progetto.id)) return json(404, { type: 'invalid_request', code: 'not_found', detail: 'Not found.' });
    if (progetti.length && !progetti.includes(m[1])) return json(403, { type: 'authentication_error', code: 'permission_denied', detail: `API key does not have access to the requested project: ID ${m[1]}.` });
    const serve = m[2] ? 'query:read' : 'project:read';
    if (!permessi.includes(serve)) return json(403, { type: 'authentication_error', code: 'permission_denied', detail: `API key missing required scope '${serve}'` });
    if (!m[2]) {
      assert.equal(o.method, 'GET');
      return json(200, progetto);
    }
    assert.equal(o.method, 'POST');
    assert.equal(richiesta.tipo, 'application/json');
    assert.equal(corpo.query.kind, 'HogQLQuery');
    assert.equal(corpo.name, NOME_QUERY);
    if (corpo.query.query === 'SELECT 1') return json(200, { results: [[1]], columns: ['1'], types: [['1', 'UInt8']] });
    return json(200, {
      results: righe ?? [['2026-11-27', 12, 340, 1500], ['2026-12-02', 3, 41, 90], ['settimana', 40, 2100, 9000]],
      columns: ['giorno', 'utenti', 'pagine', 'eventi'],
      is_cached: false,
    });
  };
  return { fetch, chiamate };
}

function senzaSegreti(valore) {
  const testo = typeof valore === 'string' ? valore : JSON.stringify(valore);
  for (const s of SEGRETI) assert.ok(!testo.includes(s), 'nessun segreto');
}

function rifiuta(promessa, atteso, http) {
  return assert.rejects(promessa, (e) => {
    assert.ok(e instanceof ErroreJarvis, `un ErroreJarvis, non ${e?.name}: ${e?.message}`);
    assert.match(e.message, atteso);
    if (http) assert.equal(e.http, http);
    senzaSegreti(e.message);
    assert.ok(!/https?:\/\/(?!us\.posthog\.com\/project\/2\/insights)/.test(e.message), 'nessun indirizzo, salvo l\'esempio della documentazione');
    return true;
  });
}

// ----- le credenziali --------------------------------------------------------------------------------------------

test('le credenziali: la chiave personale, US o EU (anche scritti per intero), il server proprio, l\'ID anche dentro un indirizzo', () => {
  assert.deepEqual(credenzialiPosthog({ chiave: ` ${CHIAVE} `, host: 'EU', progetto: ' 12345 ' }), CRED);
  const host = (h) => credenzialiPosthog({ ...CRED, host: h }).host;
  assert.equal(host('us'), 'us.posthog.com');
  assert.equal(host('US Cloud'), 'us.posthog.com');
  assert.equal(host('https://us.posthog.com/'), 'us.posthog.com');
  assert.equal(host('us.i.posthog.com'), 'us.posthog.com', 'l\'host che riceve gli eventi diventa quello dell\'API');
  assert.equal(host('eu.i.posthog.com'), 'eu.posthog.com');
  assert.equal(host('https://PostHog.Azienda.example'), 'posthog.azienda.example');
  assert.equal(credenzialiPosthog({ ...CRED, progetto: 'https://eu.posthog.com/project/12345/insights?x=1' }).progetto, '12345');
  assert.equal(credenzialiPosthog({ ...CRED, progetto: 12345 }).progetto, '12345');
});

test('le credenziali sbagliate: cosa manca o non va, detto senza la chiave dentro', () => {
  const no = (campi, atteso) => assert.throws(() => credenzialiPosthog(campi), (e) => {
    assert.ok(e instanceof ErroreJarvis);
    assert.equal(e.http, 400);
    assert.match(e.message, atteso);
    senzaSegreti(e.message);
    return true;
  });
  no({}, /mancano la chiave API personale \(comincia con phx_\) e l'ID del progetto/);
  no({ ...CRED, progetto: '' }, /manca l'ID del progetto/);
  no({ ...CRED, host: '' }, /Scegli dove sta il tuo PostHog: US cloud, EU cloud/);
  no({ ...CRED, chiave: 'phc_PubblicaDelProgetto0123456789' }, /chiave del progetto \(phc_\).*phx_.*«Personal API keys»/);
  no({ ...CRED, chiave: `${CHIAVE.slice(0, 20)} ${CHIAVE.slice(20)}` }, /spazi/);
  no({ ...CRED, chiave: 'sk_live_0123456789abcdefghij' }, /comincia con phx_/);
  no({ ...CRED, progetto: 'progetto-uno' }, /è un numero/);
  no({ ...CRED, progetto: '0' }, /è un numero/);
  no({ ...CRED, host: 'http://posthog.azienda.example' }, /deve usare https/);
  no({ ...CRED, host: 'posthog.azienda.example/percorso' }, /solo il nome del server/);
  no({ ...CRED, host: 'posthog.azienda.example:8443' }, /solo il nome del server/);
  no({ ...CRED, host: 'utente:password@posthog.azienda.example' }, /solo il nome del server/);
});

test('le credenziali: un host della rete interna è rifiutato subito, anche scritto in modo strano', () => {
  for (const h of ['10.0.0.5', '192.168.1.10', '127.1', '0x7f000001', '2130706433', '[::1]', '[::ffff:127.0.0.1]', '169.254.169.254', 'https://172.16.0.1/', 'localhost', 'posthog.local', 'metadata.internal']) {
    assert.throws(() => credenzialiPosthog({ ...CRED, host: h }), (e) => e instanceof ErroreJarvis && e.http === 400 && /rete interna/.test(e.message), h);
  }
});

test('le costanti: una lettura ogni 60 minuti al massimo, i due host del cloud, solo permessi di lettura', () => {
  assert.equal(MINIMO_MINUTI, 60);
  assert.deepEqual([...HOST_PERMESSI], ['us.posthog.com', 'eu.posthog.com']);
  assert.deepEqual([...PERMESSI_POSTHOG], ['project:read', 'query:read']);
  assert.ok(Object.isFrozen(HOST_PERMESSI) && Object.isFrozen(PERMESSI_POSTHOG));
  assert.equal(NOME_QUERY, 'assistente_ultimi_7_giorni');
});

// ----- la prova --------------------------------------------------------------------------------------------------

test('la prova riuscita: il progetto (GET) e una query minima (SELECT 1); chi dice il nome del progetto e dove sta', async () => {
  const ph = posthogFinto();
  const esito = await provaPosthog({ credenziali: CRED, fetch: ph.fetch });
  assert.deepEqual(esito, { chi: 'Sito principale (PostHog EU)' });
  senzaSegreti(esito);
  assert.deepEqual(ph.chiamate.map((c) => `${c.metodo} ${c.host}${c.percorso}${c.query}`), ['GET eu.posthog.com/api/projects/12345/', 'POST eu.posthog.com/api/projects/12345/query/']);
  assert.deepEqual(ph.chiamate[1].corpo, { query: { kind: 'HogQLQuery', query: 'SELECT 1' }, name: NOME_QUERY });
  // un server proprio
  const proprio = posthogFinto();
  assert.deepEqual(await provaPosthog({ credenziali: { ...CRED, host: 'posthog.azienda.example' }, fetch: proprio.fetch }), { chi: 'Sito principale (posthog.azienda.example)' });
  assert.equal(proprio.chiamate[0].host, 'posthog.azienda.example');
  // un nome di progetto vuoto o strano
  const senzaNome = posthogFinto({ progetto: { ...PROGETTO, name: '\u0007\n' } });
  assert.deepEqual(await provaPosthog({ credenziali: CRED, fetch: senzaNome.fetch }), { chi: 'Progetto 12345 (PostHog EU)' });
});

test('chiave sbagliata, permessi mancanti, progetto inesistente o non concesso: frasi che dicono cosa fare, mai la chiave', async () => {
  await rifiuta(provaPosthog({ credenziali: { ...CRED, chiave: `${CHIAVE}x` }, fetch: posthogFinto().fetch }), /PostHog non accetta questa chiave.*un'altra regione.*EU cloud.*«Personal API keys»/, 400);
  await rifiuta(provaPosthog({ credenziali: CRED, fetch: posthogFinto({ permessi: ['project:read'] }).fetch }), /manca un permesso di lettura: «Query» → «Read»/, 400);
  await rifiuta(provaPosthog({ credenziali: CRED, fetch: posthogFinto({ permessi: ['query:read'] }).fetch }), /manca un permesso di lettura: «Project» → «Read»/, 400);
  await rifiuta(provaPosthog({ credenziali: CRED, fetch: posthogFinto({ progetti: ['999'] }).fetch }), /non può leggere il progetto 12345.*«Organization & project access»/, 400);
  await rifiuta(provaPosthog({ credenziali: { ...CRED, progetto: '777' }, fetch: posthogFinto().fetch }), /Su PostHog EU non c'è un progetto con ID 777/, 400);
  const invalido = posthogFinto({ guasto: () => new Response(JSON.stringify({ type: 'validation_error', code: 'invalid_project', detail: 'Invalid Project ID.', attr: 'project_id' }), { status: 400 }) });
  await rifiuta(provaPosthog({ credenziali: CRED, fetch: invalido.fetch }), /non c'è un progetto con ID 12345/);
});

test('PostHog che non risponde, lento, in difficoltà, che chiede di rallentare; un host che non è PostHog', async () => {
  await rifiuta(provaPosthog({ credenziali: CRED, fetch: async () => { throw new TypeError('fetch failed'); } }), /PostHog non risponde/, 502);
  const appeso = (url, o) => new Promise((_, no) => o.signal.addEventListener('abort', () => no(new DOMException('interrotta', 'AbortError'))));
  await rifiuta(provaPosthog({ credenziali: CRED, fetch: appeso, tempoMs: 50 }), /non ha risposto in tempo/, 504);
  await rifiuta(provaPosthog({ credenziali: CRED, fetch: posthogFinto({ guasto: () => new Response('', { status: 502 }) }).fetch }), /problema in questo momento \(codice 502\)/);
  await rifiuta(provaPosthog({ credenziali: CRED, fetch: posthogFinto({ guasto: () => new Response(JSON.stringify({ code: 'throttled' }), { status: 429 }) }).fetch }), /rallentare/, 429);
  await rifiuta(leggiPosthog({ credenziali: CRED, fetch: posthogFinto({ guasto: (r) => (r.metodo === 'POST' ? new Response(JSON.stringify({ code: 'api_queries_budget_exceeded' }), { status: 429, headers: { 'retry-after': '3600' } }) : null) }).fetch }), /quest'ora/, 429);
  await rifiuta(provaPosthog({ credenziali: CRED, fetch: posthogFinto({ guasto: () => new Response('<html>il sito</html>', { status: 200 }) }).fetch }), /non risponde l'API di PostHog/);
  await rifiuta(provaPosthog({ credenziali: CRED, fetch: posthogFinto({ guasto: () => new Response('', { status: 301, headers: { location: 'https://altrove.example/' } }) }).fetch }), /rimandando/);
});

test('mai verso la rete interna: un host scritto come IP interno non parte; un nome che risolve in un IP interno nemmeno', async () => {
  const ph = posthogFinto();
  await rifiuta(provaPosthog({ credenziali: { ...CRED, host: '192.168.1.10' }, fetch: ph.fetch }), /rete interna/, 400);
  assert.equal(ph.chiamate.length, 0);
  for (const interno of [{ address: '10.0.0.9', family: 4 }, { address: '100.64.1.1', family: 4 }, { address: 'fd00::5', family: 6 }]) {
    const chiesti = [];
    // nessun `fetch`: la strada vera, con il DNS finto; la connessione non parte
    await rifiuta(provaPosthog({ credenziali: { ...CRED, host: 'posthog.azienda.example' }, risolvi: async (nome) => { chiesti.push(nome); return [interno]; } }), /rete interna/);
    assert.deepEqual(chiesti, ['posthog.azienda.example']);
  }
});

// ----- la lettura ------------------------------------------------------------------------------------------------

test('la lettura: 7 giorni nel fuso del progetto, i giorni senza dati a zero, la settimana; una query sola, di sola lettura', async () => {
  const ph = posthogFinto();
  const passi = [];
  const { riassunto } = await leggiPosthog({ credenziali: CRED, adesso: ADESSO, fetch: ph.fetch, avanzamento: (a) => passi.push(a) });
  assert.deepEqual(passi, [{ fatti: 0, totale: 2, fase: 'progetto' }, { fatti: 1, totale: 2, fase: 'numeri' }, { fatti: 2, totale: 2, fase: 'fatto' }]);
  // a Roma è già il 2 dicembre
  assert.deepEqual(riassunto, {
    progetto: 'Sito principale',
    area: 'PostHog EU',
    fuso: 'Europe/Rome',
    dal: '2026-11-26',
    al: '2026-12-02',
    giorni: [
      { giorno: '2026-11-26', utenti: 0, pagine: 0, eventi: 0 },
      { giorno: '2026-11-27', utenti: 12, pagine: 340, eventi: 1500 },
      { giorno: '2026-11-28', utenti: 0, pagine: 0, eventi: 0 },
      { giorno: '2026-11-29', utenti: 0, pagine: 0, eventi: 0 },
      { giorno: '2026-11-30', utenti: 0, pagine: 0, eventi: 0 },
      { giorno: '2026-12-01', utenti: 0, pagine: 0, eventi: 0 },
      { giorno: '2026-12-02', utenti: 3, pagine: 41, eventi: 90 },
    ],
    settimana: { utenti: 40, pagine: 2100, eventi: 9000 },
    letto: ADESSO.toISOString(),
  });
  senzaSegreti(riassunto);
  assert.ok(!JSON.stringify(riassunto).includes('phc_'), 'nemmeno la chiave pubblica del progetto');
  // solo letture: una GET del progetto e una query SELECT, con il nome
  assert.deepEqual(ph.chiamate.map((c) => c.metodo), ['GET', 'POST']);
  const q = ph.chiamate[1].corpo.query.query;
  assert.match(q, /^SELECT /);
  assert.ok(!q.includes(';'));
  assert.ok(!/\b(INSERT|ALTER|DELETE|DROP|UPDATE|CREATE|TRUNCATE)\b/i.test(q));
  assert.match(q, /toDate\('2026-11-26'\).*toDate\('2026-12-02'\)/);
  assert.match(q, /countIf\(event = '\$pageview'\)/);
  assert.match(q, /count\(DISTINCT person_id\)/);
});

test('la lettura: fuso orario sconosciuto (si usa UTC), righe strane, nome lungo e sporco, query non ancora finita', async () => {
  const strano = posthogFinto({
    progetto: { ...PROGETTO, name: `Sito\u0000 con\n${'nome '.repeat(60)}`, timezone: 'Marte/Base Alfa' },
    righe: [['2026-11-28', '7', null, -3], ['non-una-data', 1, 1, 1], 'non una riga', ['settimana', 1e3, '5', 'x']],
  });
  const { riassunto } = await leggiPosthog({ credenziali: CRED, adesso: ADESSO, fetch: strano.fetch });
  assert.equal(riassunto.fuso, 'UTC');
  assert.equal(riassunto.al, '2026-12-01');
  assert.ok(riassunto.progetto.length <= 120 && riassunto.progetto.startsWith('Sito con nome nome'));
  assert.equal(riassunto.giorni.length, 7);
  assert.deepEqual(riassunto.giorni.find((g) => g.giorno === '2026-11-28'), { giorno: '2026-11-28', utenti: 7, pagine: 0, eventi: 0 });
  assert.deepEqual(riassunto.settimana, { utenti: 1000, pagine: 5, eventi: 0 });
  // la query che PostHog non ha ancora finito (senza `results`)
  const lenta = posthogFinto({ guasto: (r) => (r.metodo === 'POST' ? new Response(JSON.stringify({ query_status: { complete: false } }), { status: 200 }) : null) });
  await rifiuta(leggiPosthog({ credenziali: CRED, adesso: ADESSO, fetch: lenta.fetch }), /ancora calcolando/, 503);
});
