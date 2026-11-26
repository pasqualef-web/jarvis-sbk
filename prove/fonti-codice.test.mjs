// Prove delle fonti che Node legge da solo in modalità «vero»: il codice del task (lib/codice.mjs), le PR aperte
// (lib/github.mjs) e le cartelle di lavoro (lib/orca.mjs).
//
// Nessuna prova parla con GitHub: `gh` è sempre un sostituto, in memoria (`esegui`) oppure lanciato davvero come
// processo (`prove/finti/gh-finto.mjs`). La configurazione è costruita a mano, con i soli campi che i moduli
// leggono. Tutti i dati sono inventati.

import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { codiceTask } from '../lib/codice.mjs';
import { ErroreJarvis } from '../lib/errori.mjs';
import { leggiPr, soloLettura } from '../lib/github.mjs';
import { leggiSessioni } from '../lib/orca.mjs';

const QUI = path.dirname(fileURLToPath(import.meta.url));
const GH_FINTO = path.join(QUI, 'finti', 'gh-finto.mjs');
const REGOLA = { schema: 'es-?(\\d+)', forma: 'ES-$1' };

// ----- attrezzi ---------------------------------------------------------------------------------------------

/** Una cartella temporanea nuova, tolta alla fine della prova. */
function cartellaTemporanea(t) {
  const cartella = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-fonti-'));
  t.after(() => fs.rmSync(cartella, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));
  return cartella;
}

/**
 * La configurazione minima. Di base il comando è un programma che non esiste: se una prova lo lanciasse per
 * sbaglio non partirebbe niente (e di sicuro non il `gh` vero).
 */
function config({ comando = ['gh-che-non-si-lancia-mai'], orca = { cartella: null, codice: REGOLA } } = {}) {
  return { fonti: { github: { comando }, orca } };
}

/** Cambia delle variabili d'ambiente per la durata della prova (`undefined` = toglila), poi le rimette com'erano. */
function conAmbiente(t, variabili) {
  const prima = Object.fromEntries(Object.keys(variabili).map((nome) => [nome, process.env[nome]]));
  const metti = (valori) => {
    for (const [nome, valore] of Object.entries(valori)) {
      if (valore === undefined) delete process.env[nome];
      else process.env[nome] = valore;
    }
  };
  metti(variabili);
  t.after(() => metti(prima));
}

const link = (numero, repo = 'esempio/app') => `https://github.com/${repo}/pull/${numero}`;
const RICERCA = ['search', 'prs', '--author', '@me', '--state', 'open', '--limit', '30', '--json', 'number,title,url,repository,isDraft,updatedAt'];
const dettaglio = (indirizzo) => ['pr', 'view', indirizzo, '--json', 'statusCheckRollup,reviewDecision'];

/** Una voce come le stampa `gh search prs --json …`: più alto il numero, più recente l'aggiornamento. */
function voce(numero, extra = {}) {
  return {
    number: numero,
    title: `feat(ES-${numero}): lavoro numero ${numero}`,
    url: link(numero),
    repository: { name: 'app', nameWithOwner: 'esempio/app' },
    isDraft: false,
    updatedAt: new Date(Date.UTC(2026, 2, 1, 9, numero)).toISOString(),
    ...extra,
  };
}

const bene = (dato) => ({ codice: 0, stdout: JSON.stringify(dato), stderr: '' });
const male = (stderr, codice = 1) => ({ codice, stdout: '', stderr });
const VERDE = { __typename: 'CheckRun', name: 'prove', status: 'COMPLETED', conclusion: 'SUCCESS' };

/**
 * Un `gh` in memoria. `ricerca` è quello che risponde a `search prs`; `dettagli` dice cosa rispondere a
 * `pr view <indirizzo>` (una mappa oppure una funzione). Una risposta è il dato da stampare come JSON, oppure
 * un esito già fatto (`{ codice, stdout, stderr }`). Tiene il registro delle chiamate.
 */
function ghInMemoria(ricerca, dettagli = {}) {
  const chiamate = [];
  const esito = (risposta) => (risposta && typeof risposta === 'object' && !Array.isArray(risposta) && 'codice' in risposta ? risposta : bene(risposta));
  const esegui = async (argomenti) => {
    chiamate.push(argomenti);
    if (argomenti[0] === 'search') return esito(ricerca);
    const risposta = typeof dettagli === 'function' ? dettagli(argomenti[2]) : dettagli[argomenti[2]];
    return esito(risposta ?? { statusCheckRollup: [], reviewDecision: '' });
  };
  return { esegui, chiamate };
}

/** Controlla che un errore sia di Jarvis, con quella frase e quel tipo. */
function erroreCon(frase, tipo, http) {
  return (errore) => {
    assert.ok(errore instanceof ErroreJarvis, `mi aspettavo un ErroreJarvis, è arrivato ${errore?.name}: ${errore?.message}`);
    assert.equal(errore.message, frase);
    assert.equal(errore.tipo, tipo);
    if (http) assert.equal(errore.http, http);
    return true;
  };
}

const FRASI = {
  manca: 'Non trovo «gh»: per vedere le PR serve la riga di comando di GitHub.',
  accesso: 'GitHub chiede di rifare l\'accesso: lancia «gh auth login».',
  nonRisponde: 'GitHub non risponde in questo momento.',
  formato: 'GitHub ha risposto in un formato che non riconosco.',
};

/** Indirizzi che NON sono `https://github.com/<owner>/<repo>/pull/<numero>` e basta. */
const INDIRIZZI_CATTIVI = [
  'http://github.com/esempio/app/pull/12',
  'https://example.com/esempio/app/pull/12',
  'https://github.com.example.com/esempio/app/pull/12',
  'https://example.com/github.com/esempio/app/pull/12',
  'https://gist.github.com/esempio/app/pull/12',
  'https://GITHUB.com/esempio/app/pull/12',
  'https://github.com:8443/esempio/app/pull/12',
  'https://utente:segreto@github.com/esempio/app/pull/12',
  'https://github.com@example.com/esempio/app/pull/12',
  'https://github.com/esempio/app/pull/12/files',
  'https://github.com/esempio/app/pull/12/',
  'https://github.com/esempio/app/pull/12?x=1',
  'https://github.com/esempio/app/pull/12#issuecomment-1',
  'https://github.com/esempio/app/issues/12',
  'https://github.com/esempio/app/pull/0',
  'https://github.com/esempio/app/pull/-1',
  'https://github.com/esempio/app/pull/12abc',
  'https://github.com/esempio/app/pull/12 --web',
  'https://github.com/esempio/app/pull/12\n',
  'https://github.com/esempio/../pull/12',
  'https://github.com/esempio/./pull/12',
  'https://github.com/esempio/app/../../altro/repo/pull/12',
  'https://github.com//app/pull/12',
  'https://github.com/esempio/app%2Fx/pull/12',
  'https://github.com/-web/app/pull/12',
  ' https://github.com/esempio/app/pull/12',
  'file:///C:/Windows/win.ini',
  'javascript:alert(1)',
  '--web',
  '-R',
  'api',
  '12',
  '',
];

// ----- codiceTask -------------------------------------------------------------------------------------------

test('codiceTask: trova il codice nel nome di un ramo, di una cartella e nel titolo di una PR', () => {
  assert.equal(codiceTask('es12-proposta-acme', REGOLA), 'ES-12');
  assert.equal(codiceTask('feat(ES-12): proposta', REGOLA), 'ES-12');
  assert.equal(codiceTask('feature/Es-7-guida', REGOLA), 'ES-7');
  // se ce n'è più d'uno vale il primo
  assert.equal(codiceTask('es3 e poi es4', REGOLA), 'ES-3');
  // più gruppi, e `$0` per tutto quello che ha trovato
  assert.equal(codiceTask('wv197-jarvis-sbk', { schema: '(wv)(\\d+)', forma: '$1-$2' }), 'wv-197');
  assert.equal(codiceTask('lavoro ES-197 in corso', { schema: 'es-\\d+', forma: '$0' }), 'ES-197');
  // una forma senza gruppi è un codice fisso
  assert.equal(codiceTask('qualunque cosa', { schema: 'cosa', forma: 'FISSO' }), 'FISSO');
  // niente da trovare
  assert.equal(codiceTask('guida di avvio', REGOLA), null);
  assert.equal(codiceTask('', REGOLA), null);
});

test('codiceTask: senza regola, o con una regola sbagliata, non trova niente e non cade', () => {
  const senzaRegola = [null, undefined, {}, 'es-(\\d+)', 42, [], { schema: 'es-(\\d+)' }, { forma: 'ES-$1' }, { schema: '', forma: 'ES-$1' }, { schema: 'es-(\\d+)', forma: '' }, { schema: 12, forma: 'ES-$1' }, { schema: 'es-(\\d+)', forma: 7 }];
  for (const regola of senzaRegola) assert.equal(codiceTask('es-12-proposta-acme', regola), null, JSON.stringify(regola));
  assert.equal(codiceTask('es-12-proposta-acme'), null);

  // uno schema che non è un'espressione regolare valida
  for (const schema of ['es-(\\d+', '[', '(?<x', '*es']) assert.equal(codiceTask('es-12', { schema, forma: 'ES-$1' }), null, schema);

  // uno schema troppo lungo: 200 caratteri vanno, 201 no
  const lungo = (caratteri) => `es-?(\\d+)|${'z'.repeat(caratteri - 10)}`;
  assert.equal(lungo(200).length, 200);
  assert.equal(codiceTask('es-12', { schema: lungo(200), forma: 'ES-$1' }), 'ES-12');
  assert.equal(codiceTask('es-12', { schema: lungo(201), forma: 'ES-$1' }), null);

  // il testo non è un testo
  for (const testo of [null, undefined, 12, {}, ['es-12']]) assert.equal(codiceTask(testo, REGOLA), null);
});

test('codiceTask: guarda solo i primi 500 caratteri e scarta quello che non ha la forma di un codice', () => {
  assert.equal(codiceTask(`${'a'.repeat(495)}es-12`, REGOLA), 'ES-12');
  assert.equal(codiceTask(`${'a'.repeat(500)}es-12`, REGOLA), null);

  const tutto = { schema: '(.+)', forma: '$1' };
  assert.equal(codiceTask('ES-12', tutto), 'ES-12');
  assert.equal(codiceTask('a_b.c-9', tutto), 'a_b.c-9');
  assert.equal(codiceTask('ciao mondo', tutto), null);
  assert.equal(codiceTask('es/12', tutto), null);
  assert.equal(codiceTask('<b>12</b>', tutto), null);
  assert.equal(codiceTask('x'.repeat(40), tutto), 'x'.repeat(40));
  assert.equal(codiceTask('x'.repeat(41), tutto), null);
  // la forma mette uno spazio; un gruppo che non c'è resta vuoto; un gruppo che non ha trovato niente pure
  assert.equal(codiceTask('es-12', { schema: 'es-(\\d+)', forma: 'ES $1' }), null);
  assert.equal(codiceTask('es-12', { schema: 'es-(\\d+)', forma: '$2' }), null);
  assert.equal(codiceTask('es-', { schema: 'es-(\\d*)', forma: '$1' }), null);
  assert.equal(codiceTask('es-12', { schema: 'es-(\\d+)(x)?', forma: 'ES-$1$2' }), 'ES-12');
});

// ----- leggiPr con un gh in memoria -------------------------------------------------------------------------

test('leggiPr: le PR escono nella forma del contratto, le più aggiornate per prime', async () => {
  const sito = link(5, 'esempio/sito');
  const gh = ghInMemoria(
    [
      voce(12, { title: 'feat(ES-12): proposta per il pilota Acme', updatedAt: '2026-03-10T08:00:00Z' }),
      voce(18, { title: 'docs: guida di avvio per Initech', isDraft: true, updatedAt: '2026-03-12T07:30:00+02:00' }),
      voce(5, { title: 'fix(es5): data sbagliata nel riepilogo', url: sito, repository: { name: 'sito', nameWithOwner: 'esempio/sito' }, updatedAt: '2026-03-11T08:00:00Z' }),
    ],
    {
      [link(12)]: { statusCheckRollup: [VERDE], reviewDecision: 'APPROVED' },
      [link(18)]: { statusCheckRollup: [{ __typename: 'CheckRun', name: 'prove', status: 'IN_PROGRESS', conclusion: '' }], reviewDecision: 'REVIEW_REQUIRED' },
      [sito]: { statusCheckRollup: [{ __typename: 'StatusContext', context: 'anteprima', state: 'FAILURE' }], reviewDecision: 'CHANGES_REQUESTED' },
    },
  );
  const pr = await leggiPr(config(), { esegui: gh.esegui });
  assert.deepEqual(pr, [
    { numero: 18, titolo: 'docs: guida di avvio per Initech', repo: 'esempio/app', link: link(18), bozza: true, aggiornata: '2026-03-12T05:30:00.000Z', controlli: 'in corso', revisione: 'da rivedere', task: null },
    { numero: 5, titolo: 'fix(es5): data sbagliata nel riepilogo', repo: 'esempio/sito', link: sito, bozza: false, aggiornata: '2026-03-11T08:00:00.000Z', controlli: 'rossi', revisione: 'modifiche richieste', task: 'ES-5' },
    { numero: 12, titolo: 'feat(ES-12): proposta per il pilota Acme', repo: 'esempio/app', link: link(12), bozza: false, aggiornata: '2026-03-10T08:00:00.000Z', controlli: 'verdi', revisione: 'approvata', task: 'ES-12' },
  ]);
  // prima la ricerca, poi una `pr view` per PR, nello stesso ordine in cui escono
  assert.deepEqual(gh.chiamate, [RICERCA, dettaglio(link(18)), dettaglio(sito), dettaglio(link(12))]);

  // senza la regola del codice il task non c'è; senza PR aperte l'elenco è vuoto e non parte nessuna `pr view`
  const senzaRegola = await leggiPr(config({ orca: null }), { esegui: ghInMemoria([voce(12)]).esegui });
  assert.equal(senzaRegola[0].task, null);
  const nessuna = ghInMemoria([]);
  assert.deepEqual(await leggiPr(config(), { esegui: nessuna.esegui }), []);
  assert.deepEqual(nessuna.chiamate, [RICERCA]);
});

test('leggiPr: i controlli in tutte le combinazioni', async () => {
  const run = (status, conclusion = '') => ({ __typename: 'CheckRun', name: 'prove', status, conclusion });
  const stato = (state) => ({ __typename: 'StatusContext', context: 'anteprima', state });
  const casi = [
    ['nessuno', []],
    ['verdi', [VERDE]],
    ['verdi', [stato('SUCCESS')]],
    ['verdi', [VERDE, run('COMPLETED', 'SKIPPED'), run('COMPLETED', 'NEUTRAL'), stato('SUCCESS')]],
    // falliti: basta uno
    ...['FAILURE', 'TIMED_OUT', 'CANCELLED', 'ACTION_REQUIRED', 'STARTUP_FAILURE'].map((esito) => ['rossi', [VERDE, run('COMPLETED', esito)]]),
    ['rossi', [stato('ERROR')]],
    ['rossi', [stato('FAILURE'), VERDE]],
    // non finiti: basta uno, se nessuno è fallito
    ...['IN_PROGRESS', 'QUEUED', 'PENDING', 'WAITING', 'REQUESTED'].map((status) => ['in corso', [VERDE, run(status)]]),
    ['in corso', [stato('PENDING')]],
    ['in corso', [stato('EXPECTED'), VERDE]],
    // rosso batte in corso, in corso batte verde, in qualunque ordine
    ['rossi', [run('IN_PROGRESS'), run('COMPLETED', 'FAILURE'), VERDE]],
    ['rossi', [run('COMPLETED', 'FAILURE'), run('QUEUED')]],
    ['rossi', [stato('PENDING'), stato('ERROR')]],
    ['in corso', [run('QUEUED'), VERDE, stato('SUCCESS')]],
    // le voci che non dicono niente non contano
    ['nessuno', [null, 'x', 7, {}, { name: 'senza stato' }, { status: '', conclusion: null }]],
    ['verdi', [{}, VERDE]],
    ['rossi', [{ conclusion: 'failure' }]],
    // l'elenco non c'è: non si sa
    [null, null],
    [null, undefined],
    [null, 'SUCCESS'],
    [null, { conclusion: 'FAILURE' }],
  ];
  for (const [atteso, rollup] of casi) {
    const gh = ghInMemoria([voce(1)], { [link(1)]: { statusCheckRollup: rollup, reviewDecision: '' } });
    const [pr] = await leggiPr(config(), { esegui: gh.esegui });
    assert.equal(pr.controlli, atteso, `controlli per ${JSON.stringify(rollup)}`);
  }
});

test('leggiPr: la revisione', async () => {
  const casi = [
    ['APPROVED', 'approvata'],
    ['CHANGES_REQUESTED', 'modifiche richieste'],
    ['REVIEW_REQUIRED', 'da rivedere'],
    ['', null],
    [null, null],
    [undefined, null],
    ['ALTRO', null],
    ['approved', null],
    ['constructor', null],
    [42, null],
    [['APPROVED'], null],
  ];
  for (const [decisione, attesa] of casi) {
    const gh = ghInMemoria([voce(1)], { [link(1)]: { statusCheckRollup: [VERDE], reviewDecision: decisione } });
    const [pr] = await leggiPr(config(), { esegui: gh.esegui });
    assert.equal(pr.revisione, attesa, `revisione per ${JSON.stringify(decisione)}`);
    assert.equal(pr.controlli, 'verdi');
  }
});

test('leggiPr: quello che arriva da gh è un dato: le voci malfatte si scartano, i testi si puliscono', async () => {
  const buone = [
    voce(7, { title: '  feat(ES-7):\n\tprima riga\r\nseconda\x00riga \x1b[31mrossa  ' }),
    voce(8, { title: `feat(ES-8): ${'parola '.repeat(60)}` }),
    voce(9, { repository: undefined }),
    voce(10, { repository: { nameWithOwner: '<script>alert(1)</script>' } }),
    voce(11, { isDraft: 'true' }),
  ];
  const malfatte = [
    null,
    'testo',
    42,
    [voce(50)],
    // numeri che non sono interi positivi, o che non sono quello dell'indirizzo
    voce(20, { number: '20' }),
    voce(21, { number: 21.5 }),
    voce(22, { number: 23 }),
    voce(0),
    voce(-3),
    // titoli che non ci sono
    voce(24, { title: '' }),
    voce(25, { title: '   \n ' }),
    voce(26, { title: null }),
    voce(27, { title: { a: 1 } }),
    // date che non sono istanti ISO
    voce(28, { updatedAt: 'ieri' }),
    voce(29, { updatedAt: null }),
    voce(30, { updatedAt: '2026-13-45T99:00:00Z' }),
    voce(31, { updatedAt: 1773000000 }),
    voce(32, { updatedAt: '2026-03-10' }),
    // indirizzi che non sono di una PR su github.com
    voce(33, { url: undefined }),
    voce(34, { url: 'https://example.com/esempio/app/pull/34' }),
  ];
  const gh = ghInMemoria([...malfatte.slice(0, 10), ...buone, ...malfatte.slice(10)]);
  const pr = await leggiPr(config(), { esegui: gh.esegui });

  assert.deepEqual(pr.map((p) => p.numero), [11, 10, 9, 8, 7]);
  const perNumero = Object.fromEntries(pr.map((p) => [p.numero, p]));
  // su una riga, senza caratteri di controllo
  assert.equal(perNumero[7].titolo, 'feat(ES-7): prima riga seconda riga [31mrossa');
  // tagliato a 200 caratteri
  assert.equal(perNumero[8].titolo.length, 200);
  assert.ok(perNumero[8].titolo.startsWith('feat(ES-8): parola parola') && perNumero[8].titolo.endsWith('…'));
  assert.equal(perNumero[8].task, 'ES-8');
  // un repo che manca o che non ha la forma owner/nome si prende dall'indirizzo, già controllato
  assert.equal(perNumero[9].repo, 'esempio/app');
  assert.equal(perNumero[10].repo, 'esempio/app');
  // bozza solo con un vero `true`
  assert.equal(perNumero[11].bozza, false);
  // per le voci scartate non parte nessuna `pr view`
  assert.deepEqual(gh.chiamate, [RICERCA, ...[11, 10, 9, 8, 7].map((n) => dettaglio(link(n)))]);

  // al massimo 30 PR, le più recenti, anche se gh ne desse di più
  const troppe = await leggiPr(config(), { esegui: ghInMemoria(Array.from({ length: 40 }, (_, i) => voce(i + 1))).esegui });
  assert.deepEqual(troppe.map((p) => p.numero), Array.from({ length: 30 }, (_, i) => 40 - i));
});

test('leggiPr: controlli e revisione solo per le 15 PR più recenti, una alla volta', async () => {
  const gh = ghInMemoria(Array.from({ length: 20 }, (_, i) => voce(i + 1)).reverse().sort((a, b) => (a.number % 3) - (b.number % 3)), () => ({ statusCheckRollup: [VERDE], reviewDecision: 'APPROVED' }));
  let aperte = 0;
  let insieme = 0;
  const esegui = async (argomenti) => {
    aperte += 1;
    insieme = Math.max(insieme, aperte);
    await new Promise((fatto) => setImmediate(fatto));
    try {
      return await gh.esegui(argomenti);
    } finally {
      aperte -= 1;
    }
  };
  const pr = await leggiPr(config(), { esegui });

  const inOrdine = Array.from({ length: 20 }, (_, i) => 20 - i);
  assert.deepEqual(pr.map((p) => p.numero), inOrdine);
  assert.equal(gh.chiamate.length, 16, 'una ricerca e 15 «pr view»');
  assert.deepEqual(gh.chiamate.slice(1), inOrdine.slice(0, 15).map((n) => dettaglio(link(n))));
  assert.equal(insieme, 1, 'mai due comandi insieme');
  for (const p of pr.slice(0, 15)) assert.deepEqual([p.controlli, p.revisione], ['verdi', 'approvata'], `PR ${p.numero}`);
  for (const p of pr.slice(15)) assert.deepEqual([p.controlli, p.revisione], [null, null], `PR ${p.numero}`);
});

test('leggiPr: una «pr view» che fallisce lascia quella PR senza controlli né revisione, le altre no', async () => {
  const gh = ghInMemoria([voce(1), voce(2), voce(3), voce(4), voce(5), voce(6)], (indirizzo) => {
    if (indirizzo === link(5)) return male('GraphQL: Could not resolve to a PullRequest with the number of 5. (repository.pullRequest)');
    if (indirizzo === link(4)) return { codice: 0, stdout: 'questo non è JSON', stderr: '' };
    if (indirizzo === link(3)) return male('To get started with GitHub CLI, please run:  gh auth login', 4);
    if (indirizzo === link(2)) return bene('un testo al posto di un oggetto');
    return { statusCheckRollup: [VERDE], reviewDecision: 'APPROVED' };
  });
  const pr = await leggiPr(config(), { esegui: gh.esegui });
  assert.deepEqual(pr.map((p) => [p.numero, p.controlli, p.revisione]), [
    [6, 'verdi', 'approvata'],
    [5, null, null],
    [4, null, null],
    [3, null, null],
    [2, null, null],
    [1, 'verdi', 'approvata'],
  ]);
  assert.equal(gh.chiamate.length, 7, 'dopo un errore su una PR si va avanti con le altre');
});

test('leggiPr: se gh sparisce o smette di rispondere a metà, non si insiste con le altre PR', async () => {
  for (const tipo of ['tempo', 'manca']) {
    const chiamate = [];
    const esegui = async (argomenti) => {
      chiamate.push(argomenti);
      if (argomenti[0] === 'search') return bene([voce(1), voce(2), voce(3)]);
      if (argomenti[2] === link(3)) return bene({ statusCheckRollup: [VERDE], reviewDecision: 'APPROVED' });
      throw Object.assign(new ErroreJarvis('GitHub non risponde in questo momento.'), { tipo });
    };
    const pr = await leggiPr(config(), { esegui });
    assert.deepEqual(pr.map((p) => [p.numero, p.controlli, p.revisione]), [[3, 'verdi', 'approvata'], [2, null, null], [1, null, null]], tipo);
    assert.deepEqual(chiamate, [RICERCA, dettaglio(link(3)), dettaglio(link(2))], `${tipo}: la terza «pr view» non parte`);
  }

  // un errore che non è di Jarvis è un errore di programmazione: non si nasconde dietro un `null`
  const rotto = async (argomenti) => {
    if (argomenti[0] === 'search') return bene([voce(1)]);
    throw new TypeError('rotto');
  };
  await assert.rejects(() => leggiPr(config(), { esegui: rotto }), TypeError);
});

// ----- leggiPr: errori --------------------------------------------------------------------------------------

test('leggiPr: ogni errore della ricerca ha la sua frase', async (t) => {
  // per il tempo scaduto, più sotto: il gh finto aspetta un minuto prima di rispondere
  conAmbiente(t, { GH_FINTO_MS: '60000', GH_FINTO_REGISTRO: undefined, GH_FINTO_RISPOSTE: undefined });
  const con = (esito) => leggiPr(config(), { esegui: async () => esito });

  // bisogna rifare l'accesso
  const accesso = [
    'To get started with GitHub CLI, please run:  gh auth login\nAlternatively, populate the GH_TOKEN environment variable with a GitHub API authentication token.',
    'HTTP 401: Bad credentials (https://api.github.com/graphql)\nTry authenticating with:  gh auth login',
    'You are not logged into any GitHub hosts.',
  ];
  for (const stderr of accesso) await assert.rejects(() => con(male(stderr, 4)), erroreCon(FRASI.accesso, 'accesso', 503));

  // la rete
  const rete = [
    'error connecting to api.github.com\ncheck your internet connection or https://githubstatus.com',
    'Post "https://api.github.com/graphql": dial tcp: lookup api.github.com: no such host',
    'Get "https://api.github.com/search/issues": net/http: TLS handshake timeout',
    'fatal: Could not resolve host: github.com',
    'context deadline exceeded (Client.Timeout exceeded while awaiting headers)',
    'read tcp 10.0.0.2:51234->192.0.2.6:443: wsarecv: An existing connection was forcibly closed by the remote host.',
    'remote error: tls: internal error',
  ];
  for (const stderr of rete) await assert.rejects(() => con(male(stderr)), erroreCon(FRASI.nonRisponde, 'rete', 503));

  // un'uscita che non è il JSON atteso
  const nonJson = ['', 'Showing 3 of 3 open pull requests', '<html>502 Bad Gateway</html>', '[{"number": 1,', '{"number": 1}', '"testo"', '12', 'null'];
  for (const stdout of nonJson) await assert.rejects(() => con({ codice: 0, stdout, stderr: '' }), erroreCon(FRASI.formato, 'formato', 502));

  // un errore suo: la prima riga (non vuota) di stderr, su una riga, tagliata a 160 caratteri
  await assert.rejects(
    () => con(male('\n\n  HTTP 422: Validation Failed (https://api.github.com/search/issues)  \nuna seconda riga che non serve')),
    erroreCon('GitHub ha dato errore: HTTP 422: Validation Failed (https://api.github.com/search/issues)', 'errore', 502),
  );
  await assert.rejects(() => con(male(`\x1b[31mX\x1b[0m ${'molto '.repeat(60)}`)), (errore) => {
    const coda = errore.message.replace('GitHub ha dato errore: ', '');
    assert.equal(coda.length, 160);
    assert.ok(coda.startsWith('X molto molto') && coda.endsWith('…'));
    return errore instanceof ErroreJarvis && errore.tipo === 'errore';
  });
  await assert.rejects(() => con(male('', 3)), erroreCon('GitHub ha dato errore: è uscito con codice 3 senza dire perché.', 'errore'));

  // il programma non c'è (lancio vero, di un programma che non esiste)
  await assert.rejects(() => leggiPr(config({ comando: ['programma-che-non-esiste-xyz'] })), erroreCon(FRASI.manca, 'manca', 503));

  // il tempo scade (lancio vero del gh finto, che non risponde in tempo)
  const inizio = Date.now();
  await assert.rejects(() => leggiPr(config({ comando: [process.execPath, GH_FINTO] }), { tempoMassimoMs: 300 }), erroreCon(FRASI.nonRisponde, 'tempo', 503));
  assert.ok(Date.now() - inizio < 30000, 'non ha aspettato il gh finto: l\'ha fermato allo scadere del tempo');
});

test('leggiPr: un token non finisce mai in un messaggio', async () => {
  // costruiti qui, così nel file non c'è niente che somigli a un token vero
  const cuore = 'Finto0123456789';
  const finti = [...'pousr'].map((lettera) => `gh${lettera}_${cuore.repeat(3)}`).concat(`github_pat_${cuore.repeat(4)}_${cuore}`);
  const pulito = (errore, segreto) => {
    const tutto = JSON.stringify([errore.message, String(errore), errore.stack, { ...errore }]);
    assert.ok(!tutto.includes(segreto) && !tutto.includes(cuore), `il token è finito nell'errore: ${errore.message}`);
    return errore instanceof ErroreJarvis;
  };

  for (const segreto of finti) {
    const stderr = [
      `error: token ${segreto} is not valid`,
      `${'x'.repeat(150)} ${segreto}`,
      `incollato${segreto}`,
      `https://x-access-token:${segreto}@github.com/esempio/app.git: non autorizzato`,
      `prima riga pulita\nAuthorization: token ${segreto}`,
      `${segreto}\n${segreto} ${segreto}`,
      `gh auth login --with-token ${segreto}`,
      `dial tcp: ${segreto}`,
    ];
    for (const testo of stderr) await assert.rejects(() => leggiPr(config(), { esegui: async () => male(testo) }), (errore) => pulito(errore, segreto));
    // anche se il token arrivasse nell'uscita, che non è JSON
    await assert.rejects(() => leggiPr(config(), { esegui: async () => ({ codice: 0, stdout: segreto, stderr: segreto }) }), (errore) => pulito(errore, segreto));
  }

  // al posto del token restano i puntini
  await assert.rejects(
    () => leggiPr(config(), { esegui: async () => male(`error: token ${finti[0]} is not valid`) }),
    erroreCon('GitHub ha dato errore: error: token … is not valid', 'errore'),
  );
});

// ----- leggiPr: sola lettura --------------------------------------------------------------------------------

test('sola lettura: possono partire soltanto «search prs» e «pr view <indirizzo di una PR>»', async () => {
  // i due comandi che servono passano così come sono (e torna una copia)
  assert.deepEqual(soloLettura(RICERCA), RICERCA);
  assert.notEqual(soloLettura(RICERCA), RICERCA);
  assert.deepEqual(soloLettura(dettaglio(link(12))), dettaglio(link(12)));

  const pr = link(12);
  const vietati = [
    // scritture sulle PR, e ogni altro comando di `pr`
    ['pr', 'create', '--title', 'x', '--body', 'y'],
    ['pr', 'merge', pr],
    ['pr', 'merge', pr, '--merge', '--admin'],
    ['pr', 'close', pr],
    ['pr', 'comment', pr, '--body', 'x'],
    ['pr', 'review', pr, '--approve'],
    ['pr', 'edit', pr, '--title', 'x'],
    ['pr', 'ready', pr],
    ['pr', 'reopen', pr],
    ['pr', 'checkout', '12'],
    ['pr', 'list'],
    ['pr', 'status'],
    ['pr'],
    // tutto il resto di gh
    ['api', 'user'],
    ['api', '-X', 'DELETE', 'repos/esempio/app'],
    ['api', 'graphql', '-f', 'query=mutation{}'],
    ['issue', 'create', '--title', 'x'],
    ['repo', 'delete', 'esempio/app', '--yes'],
    ['release', 'create', 'v1'],
    ['workflow', 'run', 'ci.yml'],
    ['secret', 'set', 'X'],
    ['auth', 'token'],
    ['auth', 'login'],
    ['gist', 'create', 'file.txt'],
    ['extension', 'install', 'esempio/estensione'],
    ['alias', 'set', 'x', 'pr merge'],
    ['config', 'set', 'editor', 'x'],
    ['browse'],
    ['search', 'repos', 'x'],
    ['search', 'issues', 'x'],
    ['search'],
    // conta l'inizio: il comando giusto più avanti, o scritto diverso, non basta
    ['api', 'search', 'prs'],
    ['--repo', 'esempio/app', 'pr', 'view', pr],
    ['-R', 'esempio/app', 'pr', 'merge', pr],
    ['', 'search', 'prs'],
    [' search', 'prs'],
    ['search ', 'prs'],
    ['SEARCH', 'PRS'],
    ['search prs'],
    ['search', 'prs;', 'pr', 'merge', pr],
    ['pr view', pr],
    ['pr', 'view ', pr],
    // `pr view` vuole proprio l'indirizzo di una PR di github.com
    ['pr', 'view'],
    ['pr', 'view', '--json', 'statusCheckRollup,reviewDecision'],
    ['pr', 'view', 'un-ramo', '--json', 'statusCheckRollup,reviewDecision'],
    ['pr', 'view', '--json', 'title', pr],
    ...INDIRIZZI_CATTIVI.map((indirizzo) => dettaglio(indirizzo)),
    // mai l'opzione che apre il browser
    [...RICERCA, '--web'],
    [...RICERCA, '-w'],
    ['search', 'prs', '--web=true'],
    ['pr', 'view', pr, '--web'],
    ['pr', 'view', pr, '-w'],
    ['pr', 'view', pr, '-cw'],
    // cose che non sono un elenco di testi
    [],
    null,
    undefined,
    'search prs',
    [['search', 'prs']],
    ['search', 'prs', 30],
    { 0: 'search', 1: 'prs', length: 2 },
  ];
  for (const argomenti of vietati) {
    assert.throws(
      () => soloLettura(argomenti),
      (errore) => errore instanceof Error && !(errore instanceof ErroreJarvis) && /sola lettura/.test(errore.message),
      `doveva essere vietato: ${JSON.stringify(argomenti)}`,
    );
  }

  // dati ostili in arrivo da gh: nessun indirizzo cattivo diventa un comando, e quelle PR si saltano
  const ostili = INDIRIZZI_CATTIVI.map((url) => voce(12, { url }));
  const gh = ghInMemoria([...ostili, voce(12, { title: 'pr merge --admin; api -X DELETE "$(whoami)" `id` | more' }), ...ostili]);
  const lette = await leggiPr(config(), { esegui: gh.esegui });
  assert.deepEqual(lette.map((p) => [p.link, p.titolo]), [[pr, 'pr merge --admin; api -X DELETE "$(whoami)" `id` | more']]);
  assert.deepEqual(gh.chiamate, [RICERCA, dettaglio(pr)]);
});

test('sola lettura nel codice: gh parte da un punto solo, che prima controlla il comando', () => {
  const sorgente = fs.readFileSync(path.join(QUI, '..', 'lib', 'github.mjs'), 'utf8');
  const importati = [...sorgente.matchAll(/^import .* from '([^']+)';$/gm)].map((m) => m[1]).sort();
  assert.deepEqual(importati, ['./codice.mjs', './errori.mjs', './ore.mjs', 'node:child_process']);
  assert.match(sorgente, /^import \{ execFile \} from 'node:child_process';$/m);

  // un solo lancio vero e una sola chiamata al sostituto, tutti e due dentro `lanciaGh` e dopo il controllo
  assert.equal(sorgente.match(/\bexecFile\s*\(/g).length, 1);
  assert.equal(sorgente.match(/\besegui\s*\(/g).length, 1);
  const daLancia = sorgente.slice(sorgente.indexOf('async function lanciaGh('));
  const corpo = daLancia.slice(0, daLancia.indexOf('\n}\n'));
  const controllo = corpo.indexOf('soloLettura(argomenti)');
  assert.ok(controllo > 0, 'lanciaGh controlla gli argomenti');
  assert.ok(corpo.search(/\besegui\s*\(/) > controllo, 'il sostituto parte dopo il controllo');
  assert.ok(corpo.search(/\bexecFile\s*\(/) > controllo, 'il programma parte dopo il controllo');

  // nessun altro modo di lanciare programmi, nessuna shell, niente rete fatta in casa, niente file
  assert.doesNotMatch(sorgente, /\b(spawn|spawnSync|execSync|execFileSync|fork)\b|(?<![.\w])exec\s*\(|\bshell\s*:|\bimport\s*\(|\brequire\s*\(|\bfetch\s*\(/);
});

test('leggiPr con il gh finto lanciato davvero: argomenti esatti e ambiente passato', async (t) => {
  const cartella = cartellaTemporanea(t);
  const registro = path.join(cartella, 'registro.jsonl');
  conAmbiente(t, { GH_FINTO_REGISTRO: registro, GH_FINTO_RISPOSTE: undefined, GH_FINTO_MS: undefined, GH_PROMPT_DISABLED: undefined, NO_COLOR: undefined });

  const pr = await leggiPr(config({ comando: [process.execPath, GH_FINTO] }));
  assert.deepEqual(pr, [
    { numero: 44, titolo: 'docs(ES-18): guida di avvio per Initech', repo: 'esempio/app', link: link(44), bozza: true, aggiornata: '2026-03-12T08:05:00.000Z', controlli: 'in corso', revisione: 'da rivedere', task: 'ES-18' },
    { numero: 41, titolo: 'feat(ES-12): proposta per il pilota Acme', repo: 'esempio/app', link: link(41), bozza: false, aggiornata: '2026-03-11T16:40:00.000Z', controlli: 'verdi', revisione: 'approvata', task: 'ES-12' },
    { numero: 37, titolo: 'fix: data sbagliata nel riepilogo della settimana', repo: 'esempio/app', link: link(37), bozza: false, aggiornata: '2026-03-09T10:15:00.000Z', controlli: 'rossi', revisione: 'modifiche richieste', task: null },
  ]);

  const righe = fs.readFileSync(registro, 'utf8').trim().split('\n').map((riga) => JSON.parse(riga));
  assert.deepEqual(righe.map((riga) => riga.argomenti), [RICERCA, dettaglio(link(44)), dettaglio(link(41)), dettaglio(link(37))]);
  for (const riga of righe) assert.deepEqual(riga.ambiente, { GH_PROMPT_DISABLED: '1', NO_COLOR: '1' });
});

test('leggiPr con il gh finto lanciato davvero: risposte preparate ed errori di un processo vero', async (t) => {
  const cartella = cartellaTemporanea(t);
  const registro = path.join(cartella, 'registro.jsonl');
  const risposte = path.join(cartella, 'risposte.json');
  conAmbiente(t, { GH_FINTO_REGISTRO: registro, GH_FINTO_RISPOSTE: risposte, GH_FINTO_MS: undefined });
  const conFinto = config({ comando: [process.execPath, GH_FINTO] });
  const prepara = (dato) => fs.writeFileSync(risposte, JSON.stringify(dato));

  // una `pr view` esce con un errore: quella PR resta senza controlli, l'altra li ha
  prepara({
    search: [voce(2), voce(1)],
    view: {
      [link(2)]: { errore: { codice: 1, stderr: 'GraphQL: Could not resolve to a PullRequest with the number of 2. (repository.pullRequest)' } },
      [link(1)]: { statusCheckRollup: [VERDE], reviewDecision: 'APPROVED' },
    },
  });
  const pr = await leggiPr(conFinto);
  assert.deepEqual(pr.map((p) => [p.numero, p.controlli, p.revisione, p.task]), [[2, null, null, 'ES-2'], [1, 'verdi', 'approvata', 'ES-1']]);

  // gh esce con un codice diverso da zero e dice perché su stderr
  prepara({ errore: { codice: 4, stderr: 'To get started with GitHub CLI, please run:  gh auth login' } });
  await assert.rejects(() => leggiPr(conFinto), erroreCon(FRASI.accesso, 'accesso'));
  prepara({ errore: { codice: 1, stderr: 'error connecting to api.github.com\ncheck your internet connection or https://githubstatus.com' } });
  await assert.rejects(() => leggiPr(conFinto), erroreCon(FRASI.nonRisponde, 'rete'));
  prepara({ errore: { codice: 1, stderr: 'HTTP 422: Validation Failed (https://api.github.com/search/issues)' } });
  await assert.rejects(() => leggiPr(conFinto), erroreCon('GitHub ha dato errore: HTTP 422: Validation Failed (https://api.github.com/search/issues)', 'errore'));

  // gh esce bene ma stampa un testo che non è JSON
  prepara({ search: { testo: 'Showing 2 of 2 open pull requests\n' } });
  await assert.rejects(() => leggiPr(conFinto), erroreCon(FRASI.formato, 'formato'));

  // in tutto questo sono partiti solo i due comandi di lettura
  const partiti = fs.readFileSync(registro, 'utf8').trim().split('\n').map((riga) => JSON.parse(riga).argomenti);
  assert.deepEqual(partiti, [RICERCA, dettaglio(link(2)), dettaglio(link(1)), RICERCA, RICERCA, RICERCA, RICERCA]);
});

// ----- leggiSessioni ----------------------------------------------------------------------------------------

/** Scrive un file creando le cartelle che servono. */
function scrivi(file, testo) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, testo);
}

/** Tutto quello che c'è sotto una cartella: percorso, tipo, grandezza, data di modifica e impronta del contenuto. */
function fotografia(cartella) {
  const voci = [];
  const scendi = (dove) => {
    const nomi = fs.readdirSync(dove, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1));
    for (const voceDisco of nomi) {
      const percorso = path.join(dove, voceDisco.name);
      const stato = fs.lstatSync(percorso);
      const eCartella = voceDisco.isDirectory();
      voci.push({
        percorso: path.relative(cartella, percorso),
        tipo: eCartella ? 'cartella' : 'file',
        grandezza: eCartella ? 0 : stato.size,
        modificato: stato.mtimeMs,
        impronta: eCartella ? '' : crypto.createHash('sha256').update(fs.readFileSync(percorso)).digest('hex'),
      });
      if (eCartella) scendi(percorso);
    }
  };
  scendi(cartella);
  return voci;
}

const SHA = '3f9a1c0de4b5a69788c7d6e5f4a3b2c1d0e9f8a7';

test('leggiSessioni: le cartelle di lavoro con il loro ramo e il loro task, senza toccare niente', (t) => {
  const base = cartellaTemporanea(t);
  const orca = path.join(base, 'orca');
  const lavoro = (repo, nome) => path.join(orca, repo, nome);
  const conCartellaGit = (repo, nome, head) => scrivi(path.join(lavoro(repo, nome), '.git', 'HEAD'), head);
  const conFileGit = (repo, nome, contenuto) => scrivi(path.join(lavoro(repo, nome), '.git'), contenuto);

  // `.git` è una cartella: il ramo sta in `.git/HEAD`
  conCartellaGit('app', 'es12-proposta-acme', 'ref: refs/heads/es12-proposta-acme\n');
  // `.git` è un file, con un percorso relativo alla cartella di lavoro
  scrivi(path.join(orca, '.depositi', 'app', 'worktrees', 'guida', 'HEAD'), 'ref: refs/heads/feature/es-18-guida\n');
  conFileGit('app', 'guida', 'gitdir: ../../.depositi/app/worktrees/guida\n');
  // `.git` è un file, con un percorso assoluto come lo scrive git (barre dritte); il codice sta solo nel nome
  const fuori = path.join(base, 'altrove', 'deposito', '.git', 'worktrees', 'es7');
  scrivi(path.join(fuori, 'HEAD'), 'ref: refs/heads/main\n');
  conFileGit('app', 'es7-assoluto', `gitdir: ${fuori.replace(/\\/g, '/')}\n`);
  // HEAD staccata: uno SHA nudo, oppure un riferimento che non è un ramo
  conCartellaGit('app', 'staccata', `${SHA}\n`);
  conCartellaGit('app', 'altro-riferimento', 'ref: refs/remotes/origin/main\n');
  // il codice si cerca prima nel ramo e poi nel nome; le righe possono finire alla Windows
  conCartellaGit('sito', 'es1-nome-vecchio', 'ref: refs/heads/es2-nome-nuovo\r\n');
  // un file di 4 KB esatti si legge ancora
  conCartellaGit('sito', 'al-limite', 'ref: refs/heads/es4-al-limite\n'.padEnd(4096, '#'));

  // --- quello che NON deve uscire ---
  scrivi(path.join(lavoro('app', 'senza-git'), 'appunti.txt'), 'es99: una cartella qualunque');
  conCartellaGit('app', '.nascosta', 'ref: refs/heads/es98-nascosta\n');
  conCartellaGit('.repo-nascosto', 'es97-dentro', 'ref: refs/heads/es97-dentro\n');
  conCartellaGit('app', 'head-enorme', 'ref: refs/heads/es96-enorme\n'.padEnd(4097, '#'));
  conFileGit('app', 'git-enorme', 'gitdir: ../../.depositi/app/worktrees/guida\n'.padEnd(5000, '#'));
  conFileGit('app', 'gitdir-che-non-esiste', 'gitdir: ../non-esiste\n');
  conFileGit('app', 'gitdir-di-rete', 'gitdir: //server-che-non-esiste.invalid/condivisa/deposito/.git/worktrees/x\n');
  conFileGit('app', 'git-strano', 'questo non è un gitdir\n');
  conCartellaGit('app', 'head-strana', 'boh\n');
  conCartellaGit('app', 'head-vuota', '');
  fs.mkdirSync(path.join(lavoro('app', 'git-senza-head'), '.git'), { recursive: true });
  scrivi(path.join(orca, 'app', 'appunti.txt'), 'un file accanto alle cartelle di lavoro');
  scrivi(path.join(orca, 'nota.txt'), 'un file accanto ai repo');
  fs.mkdirSync(path.join(orca, 'vuoto'));

  const attese = [
    { nome: 'altro-riferimento', repo: 'app', ramo: null, task: null },
    { nome: 'es12-proposta-acme', repo: 'app', ramo: 'es12-proposta-acme', task: 'ES-12' },
    { nome: 'es7-assoluto', repo: 'app', ramo: 'main', task: 'ES-7' },
    { nome: 'guida', repo: 'app', ramo: 'feature/es-18-guida', task: 'ES-18' },
    { nome: 'staccata', repo: 'app', ramo: null, task: null },
    { nome: 'al-limite', repo: 'sito', ramo: 'es4-al-limite', task: 'ES-4' },
    { nome: 'es1-nome-vecchio', repo: 'sito', ramo: 'es2-nome-nuovo', task: 'ES-2' },
  ];

  const prima = fotografia(base);
  // si annota ogni file che il modulo apre (le prove non usano `fs.openSync`)
  const aperture = t.mock.method(fs, 'openSync');
  assert.deepEqual(leggiSessioni(config({ orca: { cartella: orca, codice: REGOLA } })), attese);
  const aperti = aperture.mock.calls.map((chiamata) => chiamata.arguments);
  aperture.mock.restore();
  assert.ok(aperti.length >= attese.length, 'il modulo ha letto i file di HEAD');
  for (const [file, modo] of aperti) {
    assert.equal(modo, 'r', `${file} si apre solo in lettura`);
    assert.match(path.basename(file), /^(HEAD|\.git)$/, 'si aprono solo `.git` e `HEAD`');
    // su Windows `//server/…` è un altro computer: non si prova nemmeno ad aprirlo
    if (process.platform === 'win32') assert.ok(!file.startsWith('\\\\') && !file.includes('server-che-non-esiste'), `percorso di rete aperto: ${file}`);
  }
  // senza regola (o con una regola rotta) le cartelle escono lo stesso, senza task
  const senzaTask = attese.map((sessione) => ({ ...sessione, task: null }));
  assert.deepEqual(leggiSessioni(config({ orca: { cartella: orca, codice: null } })), senzaTask);
  assert.deepEqual(leggiSessioni(config({ orca: { cartella: orca } })), senzaTask);
  assert.deepEqual(leggiSessioni(config({ orca: { cartella: orca, codice: { schema: 'es-(\\d+', forma: 'ES-$1' } } })), senzaTask);

  // dopo tutte queste letture l'albero è identico: stessi file, stesso contenuto, stesse date di modifica
  assert.deepEqual(fotografia(base), prima);
});

test('leggiSessioni: senza la fonte, o se la cartella non esiste, non c\'è niente e non è un errore', (t) => {
  const base = cartellaTemporanea(t);
  scrivi(path.join(base, 'un-file'), 'non è una cartella');
  const senza = [
    undefined,
    null,
    {},
    { fonti: {} },
    { fonti: { orca: null } },
    { fonti: { orca: {} } },
    { fonti: { orca: { cartella: null, codice: REGOLA } } },
    { fonti: { orca: { cartella: '', codice: REGOLA } } },
    { fonti: { orca: { cartella: '   ' } } },
    { fonti: { orca: { cartella: 42 } } },
    { fonti: { orca: { cartella: path.join(base, 'non-esiste'), codice: REGOLA } } },
    { fonti: { orca: { cartella: path.join(base, 'un-file'), codice: REGOLA } } },
  ];
  for (const configurazione of senza) assert.deepEqual(leggiSessioni(configurazione), [], JSON.stringify(configurazione));
  // e non ha creato niente
  assert.deepEqual(fs.readdirSync(base), ['un-file']);
});

test('leggiSessioni: al massimo 20 repo e 60 cartelle, in ordine, con i nomi tagliati', (t) => {
  const base = cartellaTemporanea(t);
  const due = (n) => String(n).padStart(2, '0');
  const sessioniDi = (cartella) => leggiSessioni(config({ orca: { cartella, codice: REGOLA } }));
  const lavoro = (cartella, repo, nome, ramo = 'main') => scrivi(path.join(cartella, repo, nome, '.git', 'HEAD'), `ref: refs/heads/${ramo}\n`);

  // 25 repo con una cartella ciascuno: si guardano i primi 20
  const tantiRepo = path.join(base, 'tanti-repo');
  for (let r = 1; r <= 25; r += 1) lavoro(tantiRepo, `repo-${due(r)}`, 'lavoro');
  assert.deepEqual(sessioniDi(tantiRepo).map((s) => s.repo), Array.from({ length: 20 }, (_, i) => `repo-${due(i + 1)}`));

  // 3 repo con 30 cartelle ciascuno: escono le prime 60
  const tanteCartelle = path.join(base, 'tante-cartelle');
  for (const repo of ['a', 'b', 'c']) for (let c = 1; c <= 30; c += 1) lavoro(tanteCartelle, repo, `lavoro-${due(c)}`);
  const sessanta = sessioniDi(tanteCartelle);
  assert.equal(sessanta.length, 60);
  assert.deepEqual(sessanta.map((s) => `${s.repo}/${s.nome}`), ['a', 'b'].flatMap((repo) => Array.from({ length: 30 }, (_, i) => `${repo}/lavoro-${due(i + 1)}`)));

  // l'ordine è per repo e poi per nome, senza distinguere maiuscole e minuscole
  const ordine = path.join(base, 'ordine');
  for (const [repo, nome] of [['gamma', 'x'], ['Beta', 'b-lavoro'], ['Beta', 'A-lavoro'], ['alfa', 'z'], ['Beta', 'c-lavoro']]) lavoro(ordine, repo, nome);
  assert.deepEqual(sessioniDi(ordine).map((s) => `${s.repo}/${s.nome}`), ['alfa/z', 'Beta/A-lavoro', 'Beta/b-lavoro', 'Beta/c-lavoro', 'gamma/x']);

  // nomi e rami lunghi si tagliano a 120 caratteri; il codice si trova lo stesso
  const lunghi = path.join(base, 'lunghi');
  lavoro(lunghi, 'repo', `es5-${'n'.repeat(126)}`, `es6-${'r'.repeat(146)}`);
  assert.deepEqual(sessioniDi(lunghi), [{ nome: `es5-${'n'.repeat(116)}`, repo: 'repo', ramo: `es6-${'r'.repeat(116)}`, task: 'ES-6' }]);
});

test('le cartelle di lavoro si leggono soltanto: nel codice non c\'è modo di scrivere né di lanciare programmi', () => {
  const sorgente = fs.readFileSync(path.join(QUI, '..', 'lib', 'orca.mjs'), 'utf8');
  const importati = [...sorgente.matchAll(/^import .* from '([^']+)';$/gm)].map((m) => m[1]).sort();
  assert.deepEqual(importati, ['./codice.mjs', 'node:fs', 'node:path']);

  // di `fs` si usano solo funzioni che leggono, e i file si aprono solo in lettura
  const usate = [...new Set([...sorgente.matchAll(/\bfs\s*\.\s*(\w+)/g)].map((m) => m[1]))].sort();
  assert.deepEqual(usate, ['closeSync', 'fstatSync', 'lstatSync', 'openSync', 'readSync', 'readdirSync']);
  assert.deepEqual([...sorgente.matchAll(/\bopenSync\(([^)]*)\)/g)].map((m) => m[1]), ["file, 'r'"]);
  assert.doesNotMatch(sorgente, /child_process|\bimport\s*\(|\brequire\s*\(|\bfetch\s*\(|node:(http|https|net|dgram|worker_threads)/);
});
