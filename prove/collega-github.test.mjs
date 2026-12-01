// Prove di GitHub collegato con un token fine-grained in sola lettura: solo GET, solo verso api.github.com, il token
// mai negli errori né nel riassunto, lo stato dei controlli dal combined status (al massimo 10 per lettura).
//
// Persone, repository e PR sono INVENTATI. «GitHub» è un `fetch` finto: nessuna prova esce da questo computer.

import test from 'node:test';
import assert from 'node:assert/strict';
import { credenzialiGithub, leggiGithub, MINIMO_MINUTI, prDalRiassunto, provaGithub } from '../lib/collega/github.mjs';
import { ErroreJarvis } from '../lib/errori.mjs';

const ADESSO = new Date('2026-03-12T10:00:00Z');
const TOKEN = 'github_pat_11FINTOFINTO0123456789_chiavefintadiprovaABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789abcdefghi';
const CLASSICO = 'ghp_chiavefintaclassica0123456789ABCDEFGHIJ';
const SEGRETO = 'TESTO-DELLA-PR-CHE-NON-DEVE-USCIRE';
const sha = (n) => String(n).padStart(4, '0').repeat(10);
const ore = (n) => new Date(ADESSO.getTime() - n * 3600000).toISOString();

/** Una PR come la dà la ricerca di GitHub. */
function item(repo, numero, titolo, oreFa, altro = {}) {
  return {
    url: `https://api.github.com/repos/${repo}/issues/${numero}`,
    repository_url: `https://api.github.com/repos/${repo}`,
    html_url: `https://github.com/${repo}/pull/${numero}`,
    number: numero,
    title: titolo,
    body: SEGRETO,
    user: { login: 'octo-anna' },
    state: 'open',
    draft: false,
    updated_at: ore(oreFa),
    pull_request: { url: `https://api.github.com/repos/${repo}/pulls/${numero}`, html_url: `https://github.com/${repo}/pull/${numero}` },
    ...altro,
  };
}

const json = (stato, corpo, intestazioni = {}) => new Response(typeof corpo === 'string' ? corpo : JSON.stringify(corpo), { status: stato, headers: { 'content-type': 'application/json', ...intestazioni } });

/** Una run delle Actions per lo sha `s`. */
const run = (s, status, conclusion = null) => ({ id: Math.floor(Math.random() * 1e9), name: SEGRETO, head_sha: s, status, conclusion, display_title: SEGRETO });

/**
 * Un GitHub finto. `rotte(percorso, parametri)` risponde per le strade che la prova vuole cambiare; il resto ha le
 * risposte di base: /user, le due ricerche, le PR (con lo sha), gli stati (di base nessuno status) e le run delle
 * Actions (di base nessuna run).
 */
function githubFinto({ mie = [], revisioni = [], stati = {}, runs = {}, pr = {}, rotte = () => null, utente = { login: 'octo-anna', name: 'Anna Verdi' } } = {}) {
  const chiamate = [];
  const fetch = async (url, opzioni = {}) => {
    const u = new URL(url);
    const intestazioni = Object.fromEntries(Object.entries(opzioni.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v]));
    chiamate.push({ url: u.href, host: u.host, percorso: u.pathname, parametri: Object.fromEntries(u.searchParams), metodo: opzioni.method, corpo: opzioni.body, intestazioni });
    const speciale = await rotte(u.pathname, Object.fromEntries(u.searchParams), opzioni);
    if (speciale) return speciale;
    if (intestazioni.authorization !== `Bearer ${TOKEN}`) return json(401, { message: 'Bad credentials', documentation_url: 'https://docs.github.com/rest' });
    if (u.pathname === '/user') return json(200, utente);
    if (u.pathname === '/search/issues') {
      const lista = /review-requested:@me/.test(u.searchParams.get('q')) ? revisioni : mie;
      return json(200, { total_count: lista.length, incomplete_results: false, items: lista });
    }
    let m = u.pathname.match(/^\/repos\/([^/]+)\/([^/]+)\/pulls\/(\d+)$/);
    if (m) {
      const chiave = `${m[1]}/${m[2]}#${m[3]}`;
      if (pr[chiave]) return pr[chiave]();
      return json(200, { number: Number(m[3]), body: SEGRETO, draft: false, head: { sha: sha(m[3]), ref: 'ramo' } });
    }
    m = u.pathname.match(/^\/repos\/([^/]+)\/([^/]+)\/commits\/([0-9a-f]+)\/status$/);
    if (m) {
      const s = stati[m[3]];
      if (typeof s === 'function') return s();
      if (s) return json(200, s);
      return json(200, { state: 'pending', total_count: 0, statuses: [] });
    }
    if (/^\/repos\/[^/]+\/[^/]+\/actions\/runs$/.test(u.pathname)) {
      const r = runs[u.searchParams.get('head_sha')];
      if (typeof r === 'function') return r();
      const elenco = r ?? [];
      return json(200, { total_count: elenco.length, workflow_runs: elenco });
    }
    return json(404, { message: 'Not Found' });
  };
  return { fetch, chiamate };
}

const senzaToken = (re) => (e) => e instanceof ErroreJarvis && re.test(e.message) && !e.message.includes(TOKEN) && !e.message.includes('chiavefinta');

test('il token dai campi: fine-grained sì, classico no, e i motivi senza mai il token dentro', () => {
  assert.deepEqual(credenzialiGithub({ token: `  ${TOKEN}\n` }), { token: TOKEN });
  const casi = [
    [{}, /Incolla il token/],
    [{ token: '   ' }, /Incolla il token/],
    [null, /Incolla il token/],
    [{ token: CLASSICO }, /token classico \(comincia con ghp_\)[\s\S]*Fine-grained/],
    [{ token: 'gho_chiavefintaoauth0123456789' }, /non è un token personale/],
    [{ token: 'github_pat_chiavefinta corta con spazi' }, /non ha la forma giusta/],
    [{ token: 'xoxp-chiavefinta-di-slack-0123456789' }, /non ha la forma giusta/],
    [{ token: 42 }, /Incolla il token/],
  ];
  for (const [campi, re] of casi) {
    assert.throws(() => credenzialiGithub(campi), (e) => senzaToken(re)(e) && e.http === 400 && !e.message.includes(String(campi?.token ?? '§').trim() || '§'), JSON.stringify(campi));
  }
  assert.equal(MINIMO_MINUTI, 15);
});

test('prova di GitHub: chi sei, con le intestazioni giuste, una GET sola verso api.github.com/user', async () => {
  const gh = githubFinto();
  assert.deepEqual(await provaGithub({ credenziali: { token: TOKEN }, fetch: gh.fetch }), { chi: 'octo-anna (Anna Verdi)' });
  assert.equal(gh.chiamate.length, 1);
  const [c] = gh.chiamate;
  assert.equal(c.url, 'https://api.github.com/user');
  assert.equal(c.metodo, 'GET');
  assert.equal(c.corpo, undefined);
  assert.equal(c.intestazioni.authorization, `Bearer ${TOKEN}`);
  assert.equal(c.intestazioni.accept, 'application/vnd.github+json');
  assert.equal(c.intestazioni['x-github-api-version'], '2022-11-28');
  assert.ok(c.intestazioni['user-agent']);

  // senza nome, solo il login; un nome con caratteri strani si ripulisce
  assert.deepEqual(await provaGithub({ credenziali: { token: TOKEN }, fetch: githubFinto({ utente: { login: 'octo-anna', name: null } }).fetch }), { chi: 'octo-anna' });
  assert.deepEqual(await provaGithub({ credenziali: { token: TOKEN }, fetch: githubFinto({ utente: { login: 'octo-anna', name: ` Anna\n‮Verdi ${TOKEN}` } }).fetch }), { chi: 'octo-anna (Anna Verdi …)' });
  // una risposta senza login non vale
  await assert.rejects(() => provaGithub({ credenziali: { token: TOKEN }, fetch: githubFinto({ utente: { name: 'x' } }).fetch }), senzaToken(/non capisco/));
});

test('gli errori della prova dicono cosa fare, senza mai il token; il token classico non parte nemmeno', async () => {
  // token classico e campi vuoti: nessuna chiamata
  const gh = githubFinto();
  await assert.rejects(() => provaGithub({ credenziali: { token: CLASSICO }, fetch: gh.fetch }), senzaToken(/token classico/));
  await assert.rejects(() => leggiGithub({ credenziali: { token: CLASSICO }, fetch: gh.fetch }), senzaToken(/token classico/));
  await assert.rejects(() => provaGithub({ credenziali: {}, fetch: gh.fetch }), senzaToken(/Incolla/));
  assert.equal(gh.chiamate.length, 0);

  // 401: sbagliato, scaduto o revocato
  const sbagliato = `${TOKEN}x`;
  await assert.rejects(() => provaGithub({ credenziali: { token: sbagliato }, fetch: gh.fetch }), (e) => senzaToken(/sbagliato, scaduto o revocato/)(e) && e.tipo === 'accesso' && !e.message.includes(sbagliato));

  // il limite: 429, 403 con x-ratelimit-remaining 0, 403 con retry-after, 403 del limite secondario
  const limiti = [
    () => json(429, { message: 'Too many requests' }),
    () => json(403, { message: 'API rate limit exceeded for user ID 1.' }, { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '1773312000' }),
    () => json(403, { message: 'qualcosa' }, { 'retry-after': '60' }),
    () => json(403, { message: 'You have exceeded a secondary rate limit.' }, { 'x-ratelimit-remaining': '4999' }),
  ];
  for (const risposta of limiti) {
    const limitato = githubFinto({ rotte: (p) => (p === '/user' ? risposta() : null) });
    await assert.rejects(() => provaGithub({ credenziali: { token: TOKEN }, fetch: limitato.fetch }), (e) => senzaToken(/rallentare[\s\S]*Riprova più tardi/)(e) && e.tipo === 'limite');
  }
  // un altro 403: il permesso, non il limite
  const vietato = githubFinto({ rotte: () => json(403, { message: 'Resource not accessible by personal access token' }, { 'x-ratelimit-remaining': '4990' }) });
  await assert.rejects(() => provaGithub({ credenziali: { token: TOKEN }, fetch: vietato.fetch }), (e) => senzaToken(/«Pull requests», «Commit statuses», «Actions» e «Metadata»/)(e) && e.tipo === 'rifiutato');

  // rete giù, tempo scaduto, guasto di GitHub, risposta che non è JSON, un rimando
  const giu = async () => {
    throw new TypeError(`fetch failed ${TOKEN}`);
  };
  await assert.rejects(() => provaGithub({ credenziali: { token: TOKEN }, fetch: giu }), (e) => senzaToken(/non risponde: controlla la connessione/)(e) && e.tipo === 'rete');
  const lento = (url, { signal }) => new Promise((_, rifiuta) => signal.addEventListener('abort', () => rifiuta(signal.reason)));
  await assert.rejects(() => provaGithub({ credenziali: { token: TOKEN }, fetch: lento, tempoMs: 30 }), (e) => senzaToken(/non ha risposto in tempo/)(e) && e.tipo === 'tempo');
  await assert.rejects(() => provaGithub({ credenziali: { token: TOKEN }, fetch: githubFinto({ rotte: () => json(502, '<html>Bad gateway</html>') }).fetch }), senzaToken(/problema in questo momento \(codice 502\)/));
  await assert.rejects(() => provaGithub({ credenziali: { token: TOKEN }, fetch: githubFinto({ rotte: () => json(200, '<html>non json</html>') }).fetch }), senzaToken(/non capisco/));
  await assert.rejects(() => provaGithub({ credenziali: { token: TOKEN }, fetch: githubFinto({ rotte: () => new Response(null, { status: 302, headers: { location: 'https://altro.example/' } }) }).fetch }), senzaToken(/non capisco/));
});

test('senza fetch finto: se api.github.com porta alla rete interna, la richiesta non parte', async () => {
  let chiesto = '';
  const risolvi = async (nome) => {
    chiesto = nome;
    return [{ address: '127.0.0.1', family: 4 }];
  };
  await assert.rejects(() => provaGithub({ credenziali: { token: TOKEN }, risolvi, tempoMs: 2000 }), (e) => senzaToken(/rete interna/)(e) && e.tipo === 'interno');
  assert.equal(chiesto, 'api.github.com');
});

test('lettura: le mie PR, le revisioni chieste e lo stato dei controlli; uno stato che non si legge non ferma niente', async () => {
  const mie = [
    item('acme/sito', 12, `WV-7 Nuova\u0000 pagina\n  prezzi ${TOKEN} ghp_ABCDEFGHIJ0123456789`, 1, { draft: true }),
    item('acme/api', 40, 'Corregge il login', 3),
    item('acme/api', 41, 'Rotta', 5),
    item('acme/api', 7, 'Indirizzo non di GitHub', 2, { html_url: 'https://github.example/acme/api/pull/7' }),
    item('acme/api', 8, 'Numero che non torna', 2, { number: 9 }),
    item('acme/api', 10, 'Non è una PR', 2, { pull_request: undefined }),
    item('acme/../segreto', 11, 'Percorso furbo', 2, { html_url: 'https://github.com/acme/../segreto/pull/11' }),
    item('acme/sito', 13, 'x'.repeat(400), 8),
  ];
  const revisioni = [
    item('globex/app', 3, 'Rivedi il carrello', 2),
    item('globex/app', 4, 'Rivedi la cassa', 6),
  ];
  const gh = githubFinto({
    mie,
    revisioni,
    stati: {
      [sha(12)]: { state: 'success', total_count: 2, statuses: [{ state: 'success', description: SEGRETO }, { state: 'success' }] },
      [sha(40)]: { state: 'failure', total_count: 1, statuses: [{ state: 'failure', target_url: `https://ci.example/${SEGRETO}` }] },
      [sha(41)]: () => json(500, { message: SEGRETO }),
      [sha(13)]: { state: 'pending', total_count: 1, statuses: [{ state: 'pending' }] },
      [sha(3)]: { state: 'pending', total_count: 0, statuses: [] },
    },
    pr: { 'globex/app#4': () => json(404, { message: 'Not Found' }) },
  });
  const passi = [];
  const { riassunto } = await leggiGithub({ credenziali: { token: TOKEN }, adesso: ADESSO, fetch: gh.fetch, avanzamento: (p) => passi.push(p) });

  const lungo = `${'x'.repeat(199)}…`;
  assert.deepEqual(riassunto, {
    letta: ADESSO.toISOString(),
    mie: [
      { repo: 'acme/sito', numero: 12, titolo: 'WV-7 Nuova pagina prezzi … …', link: 'https://github.com/acme/sito/pull/12', aggiornata: ore(1), bozza: false, controlli: 'verdi' },
      { repo: 'acme/api', numero: 40, titolo: 'Corregge il login', link: 'https://github.com/acme/api/pull/40', aggiornata: ore(3), bozza: false, controlli: 'rossi' },
      { repo: 'acme/api', numero: 41, titolo: 'Rotta', link: 'https://github.com/acme/api/pull/41', aggiornata: ore(5), bozza: false, controlli: 'sconosciuto' },
      { repo: 'acme/sito', numero: 13, titolo: lungo, link: 'https://github.com/acme/sito/pull/13', aggiornata: ore(8), bozza: false, controlli: 'in corso' },
    ],
    revisioni: [
      { repo: 'globex/app', numero: 3, titolo: 'Rivedi il carrello', link: 'https://github.com/globex/app/pull/3', aggiornata: ore(2), bozza: false, controlli: 'nessuno' },
      { repo: 'globex/app', numero: 4, titolo: 'Rivedi la cassa', link: 'https://github.com/globex/app/pull/4', aggiornata: ore(6), bozza: false, controlli: 'sconosciuto' },
    ],
    totali: { mie: 8, revisioni: 2 },
  });

  // le ricerche: is:pr is:open author:@me e review-requested:@me, 20 per pagina, le aggiornate più di recente prima
  const ricerche = gh.chiamate.filter((c) => c.percorso === '/search/issues').map((c) => c.parametri);
  assert.deepEqual(ricerche, [
    { q: 'is:pr is:open author:@me', sort: 'updated', order: 'desc', per_page: '20' },
    { q: 'is:pr is:open review-requested:@me', sort: 'updated', order: 'desc', per_page: '20' },
  ]);
  // dopo lo stato non riuscito di #41 si va avanti: #13, poi le revisioni
  assert.deepEqual(gh.chiamate.filter((c) => c.percorso.endsWith('/status')).map((c) => c.percorso), [
    `/repos/acme/sito/commits/${sha(12)}/status`,
    `/repos/acme/api/commits/${sha(40)}/status`,
    `/repos/acme/api/commits/${sha(41)}/status`,
    `/repos/acme/sito/commits/${sha(13)}/status`,
    `/repos/globex/app/commits/${sha(3)}/status`,
  ]);
  // #3 non ha status: si guardano le Actions del suo commit (nessuna run: «nessuno»)
  assert.deepEqual(gh.chiamate.filter((c) => c.percorso.endsWith('/actions/runs')).map((c) => [c.percorso, c.parametri]), [
    ['/repos/globex/app/actions/runs', { head_sha: sha(3), per_page: '20' }],
  ]);
  // solo GET, senza corpo, solo verso api.github.com, sempre con le stesse intestazioni
  for (const c of gh.chiamate) {
    assert.equal(c.metodo, 'GET', c.url);
    assert.equal(c.corpo, undefined, c.url);
    assert.ok(c.url.startsWith('https://api.github.com/'), c.url);
    assert.equal(c.host, 'api.github.com');
    assert.equal(c.intestazioni['x-github-api-version'], '2022-11-28');
  }
  assert.deepEqual(passi, [
    { fatti: 0, totale: 0, fase: 'pr' },
    ...[0, 1, 2, 3, 4, 5].map((fatti) => ({ fatti, totale: 6, fase: 'controlli' })),
    { fatti: 6, totale: 6, fase: 'fatto' },
  ]);

  // il riassunto è piccolo e senza segreti: niente token, niente testo delle PR
  const tutto = JSON.stringify(riassunto);
  for (const vietato of [TOKEN, 'chiavefinta', SEGRETO, 'ghp_', 'github_pat_', 'body', 'octo-anna']) assert.equal(tutto.includes(vietato), false, vietato);
  assert.ok(tutto.length < 3000, `${tutto.length} caratteri`);
});

test('al massimo 10 stati per lettura, prima le mie PR; dopo il limite non si chiama più', async () => {
  const mie = Array.from({ length: 15 }, (_, i) => item('acme/molte', i + 1, `PR ${i + 1}`, i + 1));
  const revisioni = Array.from({ length: 5 }, (_, i) => item('globex/altre', i + 100, `Rev ${i + 1}`, i + 1));
  const stati = Object.fromEntries(Array.from({ length: 200 }, (_, i) => [sha(i + 1), { state: 'success', total_count: 1, statuses: [{ state: 'success' }] }]));
  const gh = githubFinto({ mie, revisioni, stati });
  const passi = [];
  const { riassunto } = await leggiGithub({ credenziali: { token: TOKEN }, adesso: ADESSO, fetch: gh.fetch, avanzamento: (p) => passi.push(p) });
  const contate = (re) => gh.chiamate.filter((c) => re.test(c.percorso)).length;
  assert.equal(contate(/\/status$/), 10);
  assert.equal(contate(/\/pulls\/\d+$/), 10);
  assert.equal(contate(/\/actions\/runs$/), 0, 'con gli status, le Actions non si chiedono');
  assert.equal(gh.chiamate.length, 22, 'due ricerche, dieci PR, dieci stati');
  assert.deepEqual(riassunto.mie.map((v) => v.controlli), [...new Array(10).fill('verdi'), ...new Array(5).fill('sconosciuto')]);
  assert.deepEqual(riassunto.revisioni.map((v) => v.controlli), new Array(5).fill('sconosciuto'));
  assert.deepEqual(passi.at(-1), { fatti: 10, totale: 10, fase: 'fatto' });

  // GitHub dice di rallentare al secondo stato: la lettura finisce, gli altri restano «sconosciuto»
  let statiChiesti = 0;
  const limitato = githubFinto({
    mie: mie.slice(0, 4),
    stati,
    rotte: (p) => {
      if (!p.endsWith('/status')) return null;
      statiChiesti += 1;
      return statiChiesti === 2 ? json(403, { message: 'API rate limit exceeded' }, { 'x-ratelimit-remaining': '0' }) : null;
    },
  });
  const letto = await leggiGithub({ credenziali: { token: TOKEN }, adesso: ADESSO, fetch: limitato.fetch });
  assert.deepEqual(letto.riassunto.mie.map((v) => v.controlli), ['verdi', 'sconosciuto', 'sconosciuto', 'sconosciuto']);
  assert.equal(statiChiesti, 2);
});

test('senza status si guardano le Actions: rosse, in corso, verdi, nessuna run', async () => {
  const mie = [1, 2, 3, 4, 5].map((n) => item('acme/ci', n, `PR ${n}`, n));
  const gh = githubFinto({
    mie,
    stati: { [sha(5)]: { state: 'success', total_count: 1, statuses: [{ state: 'success' }] } },
    runs: {
      // una rossa vince anche su una ancora in corso, in qualunque ordine
      [sha(1)]: [run(sha(1), 'completed', 'success'), run(sha(1), 'in_progress'), run(sha(1), 'completed', 'timed_out')],
      [sha(2)]: [run(sha(2), 'completed', 'success'), run(sha(2), 'queued')],
      // una run di un altro commit non conta
      [sha(3)]: [run(sha(3), 'completed', 'success'), run(sha(3), 'completed', 'skipped'), run(sha(3), 'completed', 'neutral'), run(sha(99), 'completed', 'failure')],
      [sha(4)]: [],
    },
  });
  const { riassunto } = await leggiGithub({ credenziali: { token: TOKEN }, adesso: ADESSO, fetch: gh.fetch });
  assert.deepEqual(riassunto.mie.map((v) => [v.numero, v.controlli]), [[1, 'rossi'], [2, 'in corso'], [3, 'verdi'], [4, 'nessuno'], [5, 'verdi']]);
  assert.deepEqual(gh.chiamate.filter((c) => c.percorso.endsWith('/actions/runs')).map((c) => c.parametri.head_sha), [sha(1), sha(2), sha(3), sha(4)], '#5 ha gli status: le Actions non si chiedono');
  assert.ok(gh.chiamate.every((c) => c.metodo === 'GET' && c.host === 'api.github.com'));
  for (const conclusione of ['failure', 'cancelled', 'action_required', 'startup_failure']) {
    const una = githubFinto({ mie: [item('acme/ci', 1, 'PR 1', 1)], runs: { [sha(1)]: [run(sha(1), 'completed', conclusione)] } });
    assert.equal((await leggiGithub({ credenziali: { token: TOKEN }, fetch: una.fetch })).riassunto.mie[0].controlli, 'rossi', conclusione);
  }
  const tuttoTesto = JSON.stringify(riassunto);
  assert.equal(tuttoTesto.includes(SEGRETO), false, 'dei workflow non si tiene niente');
});

test('Actions senza permesso (403) o spente (404): nessun controllo, la lettura continua; il limite invece ferma', async () => {
  const mie = [1, 2, 3, 4].map((n) => item('acme/ci', n, `PR ${n}`, n));
  const gh = githubFinto({
    mie,
    stati: { [sha(4)]: { state: 'failure', total_count: 1, statuses: [{ state: 'failure' }] } },
    runs: {
      [sha(1)]: () => json(404, { message: 'Not Found' }),
      [sha(2)]: () => json(403, { message: 'Resource not accessible by personal access token' }, { 'x-ratelimit-remaining': '4990' }),
      [sha(3)]: [run(sha(3), 'completed', 'failure')],
    },
  });
  const { riassunto } = await leggiGithub({ credenziali: { token: TOKEN }, adesso: ADESSO, fetch: gh.fetch });
  assert.deepEqual(riassunto.mie.map((v) => v.controlli), ['nessuno', 'nessuno', 'nessuno', 'rossi']);
  // dopo il 403 il token non ha il permesso «Actions»: per #3 non si chiede più
  assert.deepEqual(gh.chiamate.filter((c) => c.percorso.endsWith('/actions/runs')).map((c) => c.parametri.head_sha), [sha(1), sha(2)]);
  assert.equal(gh.chiamate.filter((c) => c.percorso.endsWith('/status')).length, 4);

  // il limite sulle Actions: quella PR resta «sconosciuto» e non si chiama più niente
  const limitato = githubFinto({ mie: mie.slice(0, 3), runs: { [sha(1)]: () => json(403, { message: 'API rate limit exceeded' }, { 'x-ratelimit-remaining': '0' }) } });
  const letto = await leggiGithub({ credenziali: { token: TOKEN }, adesso: ADESSO, fetch: limitato.fetch });
  assert.deepEqual(letto.riassunto.mie.map((v) => v.controlli), ['sconosciuto', 'sconosciuto', 'sconosciuto']);
  assert.equal(limitato.chiamate.length, 5, 'due ricerche, una PR, uno stato, una richiesta delle Actions');
});

test('il tetto di 10 conta insieme status e Actions', async () => {
  const verdi = (n) => [run(sha(n), 'completed', 'success')];
  const mie = Array.from({ length: 8 }, (_, i) => item('acme/ci', i + 1, `PR ${i + 1}`, i + 1));
  const runs = Object.fromEntries(Array.from({ length: 8 }, (_, i) => [sha(i + 1), verdi(i + 1)]));
  const gh = githubFinto({ mie, runs });
  const { riassunto } = await leggiGithub({ credenziali: { token: TOKEN }, adesso: ADESSO, fetch: gh.fetch });
  const contate = (g, re) => g.chiamate.filter((c) => re.test(c.percorso)).length;
  assert.deepEqual([contate(gh, /\/status$/), contate(gh, /\/actions\/runs$/), contate(gh, /\/pulls\/\d+$/)], [5, 5, 5]);
  assert.deepEqual(riassunto.mie.map((v) => v.controlli), [...new Array(5).fill('verdi'), ...new Array(3).fill('sconosciuto')]);

  // la decima chiamata è uno stato vuoto: per le Actions non resta posto, e quella PR resta «sconosciuto»
  const misto = githubFinto({ mie, runs, stati: { [sha(1)]: { state: 'success', total_count: 1, statuses: [{ state: 'success' }] } } });
  const letto = await leggiGithub({ credenziali: { token: TOKEN }, adesso: ADESSO, fetch: misto.fetch });
  assert.deepEqual([contate(misto, /\/status$/), contate(misto, /\/actions\/runs$/)], [6, 4]);
  assert.deepEqual(letto.riassunto.mie.map((v) => v.controlli), ['verdi', 'verdi', 'verdi', 'verdi', 'verdi', 'sconosciuto', 'sconosciuto', 'sconosciuto']);
});

test('una ricerca che non riesce ferma la lettura, con una frase senza token', async () => {
  const gh = githubFinto({ rotte: (p, q) => (p === '/search/issues' && /review-requested/.test(q.q) ? json(422, { message: `Validation Failed ${TOKEN}` }) : null) });
  await assert.rejects(() => leggiGithub({ credenziali: { token: TOKEN }, adesso: ADESSO, fetch: gh.fetch }), senzaToken(/errore \(codice 422\)/));
  const revocato = githubFinto();
  await assert.rejects(() => leggiGithub({ credenziali: { token: `${TOKEN}z` }, adesso: ADESSO, fetch: revocato.fetch }), senzaToken(/sbagliato, scaduto o revocato/));
  assert.equal(revocato.chiamate.length, 1, 'dopo il 401 della prima ricerca non si chiama altro');
  const senzaItems = githubFinto({ rotte: (p) => (p === '/search/issues' ? json(200, { total_count: 1 }) : null) });
  await assert.rejects(() => leggiGithub({ credenziali: { token: TOKEN }, fetch: senzaItems.fetch }), senzaToken(/non capisco/));
});

test('prDalRiassunto: la forma del riquadro «Le tue PR», solo le mie, i controlli sconosciuti a null', async () => {
  const gh = githubFinto({
    mie: [item('acme/sito', 12, 'WV-7 Nuova pagina prezzi', 1, { draft: true }), item('acme/api', 40, 'Corregge il login', 3)],
    revisioni: [item('globex/app', 3, 'Rivedi il carrello', 2)],
    stati: { [sha(12)]: { state: 'success', total_count: 1, statuses: [{ state: 'success' }] } },
    pr: { 'acme/api#40': () => json(500, {}) },
  });
  const { riassunto } = await leggiGithub({ credenziali: { token: TOKEN }, adesso: ADESSO, fetch: gh.fetch });
  const regola = { schema: 'wv-?(\\d+)', forma: 'WV-$1' };
  assert.deepEqual(prDalRiassunto(riassunto, regola), [
    { numero: 12, titolo: 'WV-7 Nuova pagina prezzi', repo: 'acme/sito', link: 'https://github.com/acme/sito/pull/12', bozza: false, aggiornata: ore(1), controlli: 'verdi', revisione: null, task: 'WV-7' },
    { numero: 40, titolo: 'Corregge il login', repo: 'acme/api', link: 'https://github.com/acme/api/pull/40', bozza: false, aggiornata: ore(3), controlli: null, revisione: null, task: null },
  ]);
  // senza regola nessun task; la bozza la dice la PR letta (draft: false), la ricerca da sola sì
  assert.equal(prDalRiassunto(riassunto)[0].task, null);
  assert.equal(prDalRiassunto({ mie: [{ ...riassunto.mie[0], bozza: true }] })[0].bozza, true);

  // pura e prudente: voci malfatte si scartano, niente errori
  for (const nulla of [null, undefined, 42, 'testo', {}, { mie: 'no' }, { mie: [null, 1, 'x'] }]) assert.deepEqual(prDalRiassunto(nulla), []);
  const buona = riassunto.mie[0];
  const malfatte = [
    { ...buona, link: 'https://github.example/acme/sito/pull/12' },
    { ...buona, link: 'javascript:alert(1)' },
    { ...buona, numero: 13 },
    { ...buona, repo: 'altro/repo' },
    { ...buona, titolo: '   ' },
    { ...buona, aggiornata: 'ieri' },
  ];
  assert.deepEqual(prDalRiassunto({ mie: [...malfatte, buona, { ...buona }] }).map((p) => p.numero), [12], 'le malfatte via, i doppioni una volta');
  assert.equal(prDalRiassunto({ mie: [{ ...buona, controlli: 'boh' }] })[0].controlli, null);
  assert.equal(prDalRiassunto({ mie: [{ ...buona, controlli: 'nessuno' }] })[0].controlli, 'nessuno');
  // il riassunto non cambia
  assert.equal(riassunto.mie[0].controlli, 'verdi');
});
