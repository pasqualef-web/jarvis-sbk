// Prove di Microsoft Clarity collegato con il token dell'API di esportazione dei dati: una sola GET di lettura, il
// limite di 10 chiamate al giorno rispettato, gli errori in italiano senza il token, mai verso la rete interna.
//
// Token, siti e numeri sono INVENTATI. Clarity è un `fetch` finto: nessuna prova esce da questo computer. Il DNS, dove
// serve, è finto (`risolvi`).

import test from 'node:test';
import assert from 'node:assert/strict';
import { CHIAMATE_AL_GIORNO, credenzialiClarity, HOST_PERMESSI, leggiClarity, MINIMO_MINUTI, provaClarity } from '../lib/collega/clarity.mjs';
import { ErroreJarvis } from '../lib/errori.mjs';

const ADESSO = new Date('2026-12-01T10:00:00Z');
const TOKEN = 'eyJhbGciOiJSUzI1NiJ9.eyJwcm92YSI6InRva2VuLWZpbnRvIn0.firmaFintaDiProva_0123456789-abcdef';
const CRED = { token: TOKEN };
const SEGRETI = [TOKEN, TOKEN.split('.')[2]];

// La risposta: il traffico come nell'esempio della documentazione (i conteggi sono testo, «distantUserCount» scritto
// così); le altre metriche con i nomi di campo più probabili, che la documentazione non scrive.
const METRICHE = [
  { metricName: 'Traffic', information: [{ totalSessionCount: '9554', totalBotSessionCount: '8369', distantUserCount: '189733', PagesPerSessionPercentage: 1.0931 }] },
  { metricName: 'ScrollDepth', information: [{ averageScrollDepth: 54.27 }] },
  { metricName: 'EngagementTime', information: [{ totalTime: '312', activeTime: '96' }] },
  { metricName: 'DeadClickCount', information: [{ sessionsCount: '120', sessionsWithMetricPercentage: 3.14, sessionsWithoutMetricPercentage: 96.86, subTotal: '410' }] },
  { metricName: 'Rage Click Count', information: [{ sessionsCount: '15', sessionsWithMetricPercentage: 0.4 }] },
  { metricName: 'QuickbackClick', information: [{ sessionsCount: 'non un numero', sessionsWithMetricPercentage: -2 }] },
  {
    metricName: 'PopularPages',
    information: [
      ...Array.from({ length: 30 }, (_, i) => ({ url: `https://sito.example/pagina-${i}`, visitsCount: String(100 + i) })),
      { url: `https://sito.example/conferma?email=anna.verdi@studio.example&chiave=${TOKEN}#fine`, visitsCount: '5000' },
      { url: 'https://sito.example/a\u0007capo\nqui', visitsCount: '4000' },
      { url: 42, visitsCount: '9999' },
    ],
  },
];

/** Una Clarity finta: risponde a `project-live-insights` se il token è giusto. `guasto(richiesta)`: una risposta al posto di quella giusta. */
function clarityFinta({ risposta = METRICHE, guasto = null } = {}) {
  const chiamate = [];
  const fetch = async (url, o) => {
    const u = new URL(url);
    const testa = new Headers(o.headers);
    const richiesta = { metodo: o.method, host: u.hostname, percorso: u.pathname, query: Object.fromEntries(u.searchParams), auth: testa.get('authorization'), corpo: o.body };
    chiamate.push(richiesta);
    if (guasto) {
      const g = await guasto(richiesta);
      if (g) return g;
    }
    if (richiesta.auth !== `Bearer ${TOKEN}`) return new Response('', { status: 401 });
    return new Response(JSON.stringify(risposta), { status: 200, headers: { 'content-type': 'application/json' } });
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
    assert.ok(!/https?:\/\//.test(e.message), 'nessun indirizzo');
    return true;
  });
}

test('le credenziali: il token ripulito (anche con «Bearer» davanti); quello che non va lo dice senza il token dentro', () => {
  assert.deepEqual(credenzialiClarity({ token: `  Bearer ${TOKEN}\n` }), CRED);
  const no = (campi, atteso) => assert.throws(() => credenzialiClarity(campi), (e) => {
    assert.ok(e instanceof ErroreJarvis);
    assert.equal(e.http, 400);
    assert.match(e.message, atteso);
    senzaSegreti(e.message);
    return true;
  });
  no({}, /Incolla il token di Clarity.*«Settings» → «Data Export» → «Generate new API token»/);
  no(null, /Incolla il token/);
  no({ token: `${TOKEN.slice(0, 30)} ${TOKEN.slice(30)}` }, /spazi/);
  no({ token: 'abcdef0123456789abcdef0123456789' }, /non ha la forma giusta/);
  no({ token: 'eyJ.a.b' }, /non ha la forma giusta/);
  no({ token: `${TOKEN}<script>` }, /non ha la forma giusta/);
});

test('le costanti: 10 chiamate al giorno, una lettura ogni 180 minuti al massimo (8 al giorno, ne restano 2 per le prove), un solo host', () => {
  assert.equal(CHIAMATE_AL_GIORNO, 10);
  assert.equal(MINIMO_MINUTI, 180);
  assert.ok(Math.ceil((24 * 60) / MINIMO_MINUTI) + 2 <= CHIAMATE_AL_GIORNO);
  assert.deepEqual([...HOST_PERMESSI], ['www.clarity.ms']);
  assert.ok(Object.isFrozen(HOST_PERMESSI));
});

test('la prova riuscita: UNA sola GET a project-live-insights, ultime 24 ore, con il token; chi dice le sessioni', async () => {
  const clarity = clarityFinta();
  const esito = await provaClarity({ credenziali: CRED, fetch: clarity.fetch });
  assert.deepEqual(esito, { chi: 'Progetto Clarity (9.554 sessioni nelle ultime 24 ore)' });
  senzaSegreti(esito);
  assert.deepEqual(clarity.chiamate, [{ metodo: 'GET', host: 'www.clarity.ms', percorso: '/export-data/api/v1/project-live-insights', query: { numOfDays: '1' }, auth: `Bearer ${TOKEN}`, corpo: undefined }]);
  // senza il traffico la prova riesce lo stesso
  assert.deepEqual(await provaClarity({ credenziali: CRED, fetch: clarityFinta({ risposta: [] }).fetch }), { chi: 'Progetto Clarity' });
});

test('token sbagliato, token senza permesso, chiamate del giorno finite, guasti: frasi che dicono cosa fare, mai il token', async () => {
  await rifiuta(provaClarity({ credenziali: { token: `${TOKEN}x` }, fetch: clarityFinta().fetch }), /Clarity non accetta questo token.*«Generate new API token»/, 400);
  await rifiuta(provaClarity({ credenziali: CRED, fetch: clarityFinta({ guasto: () => new Response(JSON.stringify({ error: TOKEN }), { status: 403 }) }).fetch }), /amministratore del progetto/, 400);
  await rifiuta(leggiClarity({ credenziali: CRED, fetch: clarityFinta({ guasto: () => new Response('Exceeded daily limit', { status: 429 }) }).fetch }), /letture di Clarity sono finite .*10 al giorno.*domani/, 429);
  await rifiuta(provaClarity({ credenziali: CRED, fetch: clarityFinta({ guasto: () => new Response('', { status: 500 }) }).fetch }), /problema in questo momento \(codice 500\)/, 502);
  await rifiuta(provaClarity({ credenziali: CRED, fetch: clarityFinta({ guasto: () => new Response('', { status: 400 }) }).fetch }), /errore \(codice 400\)/);
  // una pagina web al posto del JSON, un JSON che non è l'elenco delle metriche
  await rifiuta(provaClarity({ credenziali: CRED, fetch: clarityFinta({ guasto: () => new Response('<html>ciao</html>', { status: 200 }) }).fetch }), /non capisco/);
  await rifiuta(provaClarity({ credenziali: CRED, fetch: clarityFinta({ risposta: { metriche: 'no' } }).fetch }), /non capisco/);
});

test('Clarity che non risponde o è lenta', async () => {
  await rifiuta(provaClarity({ credenziali: CRED, fetch: async () => { throw new TypeError('fetch failed'); } }), /Clarity non risponde/);
  const appeso = (url, o) => new Promise((_, no) => o.signal.addEventListener('abort', () => no(new DOMException('interrotta', 'AbortError'))));
  await rifiuta(provaClarity({ credenziali: CRED, fetch: appeso, tempoMs: 50 }), /non ha risposto in tempo/, 504);
});

test('mai verso la rete interna: se il nome di Clarity risolve in un indirizzo interno, la connessione non parte', async () => {
  for (const interno of ['127.0.0.1', '192.168.1.20', 'fe80::1']) {
    const chiesti = [];
    await rifiuta(provaClarity({ credenziali: CRED, risolvi: async (nome) => { chiesti.push(nome); return [{ address: interno, family: interno.includes(':') ? 6 : 4 }]; } }), /rete interna/);
    assert.deepEqual(chiesti, ['www.clarity.ms']);
  }
});

test('la lettura: i numeri del giorno, i segnali di frustrazione, le pagine più viste ripulite; niente segreti', async () => {
  const clarity = clarityFinta();
  const { riassunto } = await leggiClarity({ credenziali: CRED, adesso: ADESSO, fetch: clarity.fetch });
  assert.equal(riassunto.giorni, 1);
  assert.equal(riassunto.sessioni, 9554);
  assert.equal(riassunto.sessioniBot, 8369);
  assert.equal(riassunto.utenti, 189733);
  assert.equal(riassunto.paginePerSessione, 1.09);
  assert.equal(riassunto.scorrimentoMedio, 54.27);
  assert.deepEqual(riassunto.tempo, { totale: 312, attivo: 96 });
  assert.deepEqual(riassunto.segnali, {
    clicRabbia: { sessioni: 15, percentuale: 0.4 },
    clicMorti: { sessioni: 120, percentuale: 3.14 },
    scorrimentoEccessivo: null,
    // valori che non sono numeri buoni: null, non un numero inventato
    ritornoRapido: { sessioni: null, percentuale: null },
    erroriScript: null,
    clicErrore: null,
  });
  assert.equal(riassunto.letto, ADESSO.toISOString());
  assert.equal(riassunto.pagine.length, 20);
  assert.deepEqual(riassunto.pagine.slice(0, 3), [{ indirizzo: 'sito.example/conferma', visite: 5000 }, { indirizzo: 'sito.example/a capo qui', visite: 4000 }, { indirizzo: 'sito.example/pagina-29', visite: 129 }]);
  assert.ok(!JSON.stringify(riassunto).includes('anna.verdi'), 'la parte dopo «?» non si tiene');
  // eslint-disable-next-line no-control-regex
  assert.ok(!/[\x00-\x1f\x7f]/.test(JSON.stringify(riassunto.pagine.map((p) => p.indirizzo))));
  senzaSegreti(riassunto);
  assert.equal(clarity.chiamate.length, 1, 'una lettura è una chiamata sola');
  assert.ok(clarity.chiamate.every((c) => c.metodo === 'GET'));
});

test('la lettura di 2 o 3 giorni; fuori da 1-3 non parte nessuna chiamata', async () => {
  const clarity = clarityFinta();
  assert.equal((await leggiClarity({ credenziali: CRED, adesso: ADESSO, fetch: clarity.fetch, giorni: 3 })).riassunto.giorni, 3);
  assert.equal(clarity.chiamate[0].query.numOfDays, '3');
  for (const giorni of [0, 4, 1.5, '2']) await rifiuta(leggiClarity({ credenziali: CRED, fetch: clarity.fetch, giorni }), /ultimi 1, 2 o 3 giorni/, 400);
  await rifiuta(leggiClarity({ credenziali: {}, fetch: clarity.fetch }), /Incolla il token/, 400);
  assert.equal(clarity.chiamate.length, 1);
});
