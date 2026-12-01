// Prove di Sentry collegato con un token personale: solo richieste GET, il token solo nell'intestazione e mai negli
// errori o nel riassunto, mai verso questo computer o la rete interna, una pagina sola di problemi.
//
// Organizzazioni, progetti e problemi sono INVENTATI, e il token è finto. «Sentry» è un `fetch` finto, oppure (per la
// strada vera, con il DNS finto `risolvi`) un piccolo server su 127.0.0.1: nessuna prova esce da questo computer.

import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { credenzialiSentry, leggiSentry, MINIMO_MINUTI, provaSentry } from '../lib/collega/sentry.mjs';
import { ErroreJarvis } from '../lib/errori.mjs';

const ADESSO = new Date('2026-05-20T12:00:00Z');
const PEZZO = '0123456789abcdef';
const TOKEN = `sntryu_${PEZZO.repeat(4)}`;
const VECCHIO = 'f'.repeat(64);
const SEGRETO = 'DATO-DI-UN-EVENTO-CHE-NON-DEVE-USCIRE';
const CREDENZIALI = { token: TOKEN, organizzazione: 'studio-esempio', host: 'sentry.io' };
const ora = (ore) => new Date(ADESSO.getTime() - ore * 3600000).toISOString();

/** L'errore giusto, in italiano, senza il token (né un suo pezzo) dentro. */
const senzaToken = (re) => (e) => {
  const tutto = `${e?.message} ${JSON.stringify(e)}`;
  return e instanceof ErroreJarvis && e.http === 400 && re.test(e.message) && !tutto.includes(PEZZO) && !tutto.includes(VECCHIO);
};

/** Un Sentry finto al posto del fetch: `rispondi(url)` dà la Response; tiene ogni chiamata. */
function sentryFinto(rispondi) {
  const chiamate = [];
  const fetch = async (url, opzioni = {}) => {
    chiamate.push({ url: new URL(url), metodo: opzioni.method, intestazioni: { ...opzioni.headers }, corpo: opzioni.body, rimandi: opzioni.redirect });
    return rispondi(new URL(url), opzioni);
  };
  return { fetch, chiamate };
}

const json = (stato, corpo, intestazioni = {}) => new Response(JSON.stringify(corpo), { status: stato, headers: { 'content-type': 'application/json', ...intestazioni } });
const ORGANIZZAZIONE = { id: '2', slug: 'studio-esempio', name: 'Studio\nEsempio\u0007 Srl', links: { organizationUrl: 'https://studio-esempio.sentry.io', regionUrl: 'https://de.sentry.io' } };

test('i limiti: Sentry si legge al massimo ogni 15 minuti', () => {
  assert.equal(MINIMO_MINUTI, 15);
});

test('le credenziali: il token personale, lo slug e il server, puliti', () => {
  assert.deepEqual(credenzialiSentry({ token: ` ${TOKEN} `, organizzazione: ' Studio-Esempio ' }), { token: TOKEN, organizzazione: 'studio-esempio', host: 'sentry.io' });
  assert.deepEqual(credenzialiSentry({ token: VECCHIO, organizzazione: 'acme2', host: '' }), { token: VECCHIO, organizzazione: 'acme2', host: 'sentry.io' }, 'il token di prima, senza prefisso');
  const host = (h) => credenzialiSentry({ ...CREDENZIALI, host: h }).host;
  assert.equal(host('https://de.sentry.io/'), 'de.sentry.io');
  assert.equal(host('HTTPS://US.Sentry.IO//'), 'us.sentry.io');
  assert.equal(host('sentry.esempio.example:9000'), 'sentry.esempio.example:9000');
  assert.equal(host('sentry.io:443'), 'sentry.io', 'la porta di https non serve');
  assert.equal(host('sentry.esempio.example.'), 'sentry.esempio.example');
  assert.equal(host('8.8.8.8'), '8.8.8.8', 'un IP di internet va bene');
  assert.equal(host(null), 'sentry.io');
  // una seconda volta non cambia niente
  const pulite = credenzialiSentry({ ...CREDENZIALI, host: 'https://de.sentry.io/' });
  assert.deepEqual(credenzialiSentry(pulite), pulite);
});

test('le credenziali sbagliate: una frase su cosa manca o non va, mai il token', () => {
  const no = (campi, re) => assert.throws(() => credenzialiSentry(campi), senzaToken(re), String(JSON.stringify(campi)).replace(PEZZO, '…'));
  no(undefined, /mancano il token personale \(comincia con sntryu_\) e lo slug/);
  no({ token: '   ', organizzazione: 'acme' }, /manca il token personale/);
  no({ token: TOKEN, organizzazione: '' }, /manca lo slug dell'organizzazione/);
  no({ token: 12345, organizzazione: 'acme' }, /manca il token personale/);
  // un token che non è quello personale
  no({ ...CREDENZIALI, token: `sntrys_eyJpYXQiOjE3MDAwMDAwMDB9_${'A'.repeat(43)}` }, /token dell'organizzazione \(comincia con sntrys_\)[\s\S]*sntryu_/);
  no({ ...CREDENZIALI, token: 'https://abc123@o123.ingest.de.sentry.io/456' }, /DSN di un progetto/);
  no({ ...CREDENZIALI, token: `${TOKEN.slice(0, 20)} ${TOKEN.slice(20)}` }, /non ha la forma giusta/);
  no({ ...CREDENZIALI, token: `${TOKEN}0` }, /non ha la forma giusta/);
  no({ ...CREDENZIALI, token: `Bearer ${TOKEN}` }, /non ha la forma giusta/);
  // lo slug
  no({ ...CREDENZIALI, organizzazione: 'https://acme.sentry.io/' }, /solo lo slug dell'organizzazione, non l'indirizzo/);
  no({ ...CREDENZIALI, organizzazione: 'acme.sentry.io' }, /non l'indirizzo/);
  for (const slug of ['acme_corp', '-acme', 'acme-', 'àcme', 'a'.repeat(51), '../acme']) no({ ...CREDENZIALI, organizzazione: slug }, /lettere minuscole, cifre e trattini|non l'indirizzo/);
  // il server: solo il nome, solo https
  for (const h of ['https://sentry.esempio.example/api/0/', 'sentry.esempio.example/organizations/acme', 'sentry.esempio.example?x=1', 'utente@sentry.esempio.example', 'sentry', 'sentry .io', 'localhost']) {
    no({ ...CREDENZIALI, host: h }, /solo col nome, senza percorsi/);
  }
  no({ ...CREDENZIALI, host: 'http://sentry.esempio.example' }, /solo in https/);
  no({ ...CREDENZIALI, host: 42 }, /solo col nome/);
});

test('un server scritto come IP di questo computer o della rete interna si rifiuta subito, in ogni forma', () => {
  for (const h of ['10.0.0.5', '127.0.0.1:9000', 'https://192.168.1.10:8443/', '172.16.5.4', '169.254.169.254', '100.64.0.1', '0.0.0.0', '127.1', '0x7f000001', '2130706433', '[::1]', '[::ffff:127.0.0.1]', '[fd00::1]', '[fe80::1]']) {
    assert.throws(() => credenzialiSentry({ ...CREDENZIALI, host: h }), senzaToken(/porta a questo computer o alla rete interna/), h);
  }
});

test('prova riuscita: una GET all\'organizzazione, il token solo nell\'intestazione, chi è il nome ripulito', async () => {
  const sentry = sentryFinto(() => json(200, ORGANIZZAZIONE));
  assert.deepEqual(await provaSentry({ credenziali: { ...CREDENZIALI, organizzazione: 'Studio-Esempio' }, fetch: sentry.fetch }), { chi: 'Studio Esempio Srl' });
  assert.equal(sentry.chiamate.length, 1);
  const [c] = sentry.chiamate;
  assert.equal(c.url.href, 'https://sentry.io/api/0/organizations/studio-esempio/?detailed=0');
  assert.equal(c.metodo, 'GET');
  assert.equal(c.corpo, undefined);
  assert.equal(c.rimandi, 'manual', 'i rimandi non si seguono');
  assert.equal(c.intestazioni.authorization, `Bearer ${TOKEN}`);
  assert.equal(c.url.href.includes(PEZZO), false, 'il token non va nell\'indirizzo');

  // la regione europea o un Sentry sul proprio server: la richiesta va lì
  const de = sentryFinto(() => json(200, { slug: 'studio-esempio' }));
  assert.deepEqual(await provaSentry({ credenziali: { ...CREDENZIALI, host: 'de.sentry.io' }, fetch: de.fetch }), { chi: 'studio-esempio' }, 'senza nome, lo slug');
  assert.equal(de.chiamate[0].url.origin, 'https://de.sentry.io');
  const proprio = sentryFinto(() => json(200, {}));
  assert.deepEqual(await provaSentry({ credenziali: { ...CREDENZIALI, host: 'sentry.esempio.example:9000' }, fetch: proprio.fetch }), { chi: 'studio-esempio' });
  assert.equal(proprio.chiamate[0].url.href, 'https://sentry.esempio.example:9000/api/0/organizations/studio-esempio/?detailed=0');
});

test('prova non riuscita: token scaduto, permessi, organizzazione sbagliata e gli altri errori, in italiano e senza il token', async () => {
  const prova = (risposta, credenziali = CREDENZIALI) => provaSentry({ credenziali, fetch: sentryFinto(() => risposta).fetch, tempoMs: 2000 });
  await assert.rejects(() => prova(json(401, { detail: 'Invalid token' })), senzaToken(/non accetta questo token: forse è scaduto o è stato revocato[\s\S]*«Personal Tokens»/));
  await assert.rejects(() => prova(json(403, { detail: 'You do not have permission to perform this action.' })), senzaToken(/servono «org:read», «project:read» e «event:read»[\s\S]*non si cambiano dopo/));
  await assert.rejects(() => prova(json(404, { detail: 'The requested resource does not exist' }), { ...CREDENZIALI, organizzazione: 'studio-sbagliato' }), senzaToken(/non trova l'organizzazione «studio-sbagliato»: controlla lo slug/));
  await assert.rejects(() => prova(json(429, { detail: 'Too many requests' }, { 'x-sentry-rate-limit-remaining': '0' })), senzaToken(/chiede di rallentare/));
  await assert.rejects(() => prova(json(502, {})), senzaToken(/errore \(codice 502\): riprova più tardi/));
  await assert.rejects(() => prova(new Response('<html>Pagina</html>', { status: 200, headers: { 'content-type': 'text/html' } })), senzaToken(/non risponde l'API di Sentry/));
  await assert.rejects(() => prova(json(200, ['non', 'un', 'oggetto'])), senzaToken(/in un modo che non capisco/));
  await assert.rejects(() => prova(new Response(null, { status: 302, headers: { location: 'https://altrove.example/' } })), senzaToken(/rimanda a un altro indirizzo/));

  // la rete: Sentry non risponde, o non risponde in tempo
  const rotto = sentryFinto(() => {
    throw new Error(`connessione rifiutata ${TOKEN}`);
  });
  await assert.rejects(() => provaSentry({ credenziali: CREDENZIALI, fetch: rotto.fetch }), senzaToken(/Sentry non risponde: controlla la connessione/));
  const lento = (url, opzioni) => new Promise((_, rifiuta) => opzioni.signal.addEventListener('abort', () => rifiuta(new Error(`interrotto ${TOKEN}`))));
  await assert.rejects(() => provaSentry({ credenziali: CREDENZIALI, fetch: lento, tempoMs: 30 }), senzaToken(/non ha risposto in tempo/));
});

test('un server della rete interna scritto come IP si rifiuta senza chiamare, anche se le credenziali arrivano già «pulite»', async () => {
  const sentry = sentryFinto(() => json(200, ORGANIZZAZIONE));
  for (const host of ['10.0.0.5', '127.0.0.1:8443', '169.254.169.254', '[::1]', '0x7f000001']) {
    const credenziali = { ...CREDENZIALI, host };
    await assert.rejects(() => provaSentry({ credenziali, fetch: sentry.fetch }), senzaToken(/porta a questo computer o alla rete interna/), host);
    await assert.rejects(() => leggiSentry({ credenziali, adesso: ADESSO, fetch: sentry.fetch }), senzaToken(/porta a questo computer o alla rete interna/), host);
  }
  assert.equal(sentry.chiamate.length, 0, 'non è partita nessuna richiesta');
});

// ----- la strada vera: il nome si risolve una volta, mai verso la rete interna -----------------------------------

/** Un DNS finto: per ogni nome i suoi indirizzi; un nome che non c'è dà ENOTFOUND. Tiene le domande. */
function dnsFinto(mappa) {
  const domande = [];
  const risolvi = async (nome) => {
    domande.push(nome);
    if (!Object.hasOwn(mappa, nome)) throw Object.assign(new Error('getaddrinfo ENOTFOUND'), { code: 'ENOTFOUND' });
    return mappa[nome].map((address) => ({ address, family: net.isIP(address) }));
  };
  return { risolvi, domande };
}

const DNS = {
  'sentry.finto.example': ['203.0.114.10', '2001:db9::10'],
  'interno.finto.example': ['10.0.0.7'],
  'mezzo.finto.example': ['203.0.114.11', '169.254.169.254'],
};

/**
 * Sentry «su internet»: un server http su 127.0.0.1. La richiesta vera di web.mjs (https.request) si porta qui, in
 * http: la lookup controllata si chiama davvero, si tiene cosa dà alla connessione, e poi la connessione va su
 * 127.0.0.1. Se la lookup rifiuta, la connessione non parte.
 */
async function sentrySuInternet(t) {
  const arrivate = [];
  const server = http.createServer((req, res) => {
    arrivate.push({ host: String(req.headers.host).replace(/:\d+$/, ''), metodo: req.method, percorso: req.url, autorizzazione: req.headers.authorization });
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(ORGANIZZAZIONE));
  });
  await new Promise((risolvi) => server.listen(0, '127.0.0.1', risolvi));
  t.after(() => new Promise((risolvi) => {
    server.closeAllConnections();
    server.close(risolvi);
  }));
  const porta = server.address().port;
  const vista = { richieste: [], date: [] };
  t.mock.method(https, 'request', (url, opzioni, richiama) => {
    vista.richieste.push({ url: String(url), metodo: opzioni.method, lookup: typeof opzioni.lookup });
    const qui = new URL(url);
    qui.protocol = 'http:';
    qui.port = String(porta);
    const lookup = (host, o, cb) => opzioni.lookup(host, o, (errore, indirizzi, famiglia) => {
      vista.date.push(errore ? errore.code : o.all ? indirizzi : [{ address: indirizzi, family: famiglia }]);
      if (errore) cb(errore);
      else if (o.all) cb(null, [{ address: '127.0.0.1', family: 4 }]);
      else cb(null, '127.0.0.1', 4);
    });
    return http.request(qui, { ...opzioni, lookup }, richiama);
  });
  return { arrivate, vista };
}

test('la strada vera: il nome del server si risolve una volta e la connessione va agli indirizzi controllati', async (t) => {
  const { arrivate, vista } = await sentrySuInternet(t);
  const dns = dnsFinto(DNS);
  assert.deepEqual(await provaSentry({ credenziali: { ...CREDENZIALI, host: 'sentry.finto.example' }, risolvi: dns.risolvi, tempoMs: 5000 }), { chi: 'Studio Esempio Srl' });
  assert.deepEqual(dns.domande, ['sentry.finto.example']);
  assert.deepEqual(vista.date, [[{ address: '203.0.114.10', family: 4 }, { address: '2001:db9::10', family: 6 }]]);
  assert.deepEqual(vista.richieste, [{ url: 'https://sentry.finto.example/api/0/organizations/studio-esempio/?detailed=0', metodo: 'GET', lookup: 'function' }]);
  assert.deepEqual(arrivate, [{ host: 'sentry.finto.example', metodo: 'GET', percorso: '/api/0/organizations/studio-esempio/?detailed=0', autorizzazione: `Bearer ${TOKEN}` }]);
});

test('la strada vera: un server che risolve nella rete interna si rifiuta senza collegarsi', async (t) => {
  const { arrivate, vista } = await sentrySuInternet(t);
  const dns = dnsFinto(DNS);
  for (const host of ['interno.finto.example', 'mezzo.finto.example']) {
    const credenziali = { ...CREDENZIALI, host };
    await assert.rejects(() => provaSentry({ credenziali, risolvi: dns.risolvi, tempoMs: 5000 }), senzaToken(/porta a questo computer o alla rete interna/), host);
    await assert.rejects(() => leggiSentry({ credenziali, adesso: ADESSO, risolvi: dns.risolvi, tempoMs: 5000 }), senzaToken(/porta a questo computer o alla rete interna/), host);
  }
  assert.deepEqual(arrivate, [], 'al server non è arrivato niente');
  assert.deepEqual(vista.date, Array(4).fill('ERR_JARVIS_INDIRIZZO_INTERNO'));
  assert.deepEqual(dns.domande, ['interno.finto.example', 'interno.finto.example', 'mezzo.finto.example', 'mezzo.finto.example']);

  // un nome che non c'è (web.mjs lo dice come un errore di rete)
  await assert.rejects(() => provaSentry({ credenziali: { ...CREDENZIALI, host: 'sparito.finto.example' }, risolvi: dns.risolvi, tempoMs: 5000 }), senzaToken(/non risponde: controlla la connessione a internet e il nome del server/));
  assert.deepEqual(arrivate, []);
});

// ----- la lettura ----------------------------------------------------------------------------------------------

const problema = (n, campi = {}) => ({
  id: String(1000 + n),
  shortId: `SITO-${n}`,
  title: `Errore numero ${n}`,
  culprit: SEGRETO,
  count: String(500 - n * 10),
  userCount: 40 - n,
  level: 'error',
  status: 'unresolved',
  firstSeen: ora(24 * 30),
  lastSeen: ora(n / 10),
  permalink: `https://studio-esempio.sentry.io/issues/${1000 + n}/`,
  project: { id: '7', name: 'Sito', slug: 'sito', platform: 'javascript' },
  metadata: { value: SEGRETO, filename: SEGRETO },
  assignedTo: { email: 'anna.verdi@studio.example', name: SEGRETO },
  stats: { '24h': [[1, 2]] },
  ...campi,
});

const PROBLEMI = [
  problema(1, { title: `  TypeError:\tCannot read\nproperties\u0000 of undefined ${'(lungo) '.repeat(40)}\u202e`, level: 'fatal', firstSeen: ora(2) }),
  problema(2, { permalink: 'https://sentry.io/organizations/studio-esempio/issues/1002/', firstSeen: ora(23) }),
  problema(3, { permalink: 'http://studio-esempio.sentry.io/issues/1003/' }),
  problema(4, { permalink: 'https://altro.example/issues/1004/', level: 'boom' }),
  problema(5, { permalink: 'https://sentry.io.altro.example/issues/1005/', count: 'tanti', userCount: -3 }),
  problema(6, { permalink: 'javascript:alert(1)', shortId: 'SITO 6<script>', firstSeen: ora(25) }),
  problema(7, { permalink: 'https://utente:parola@sentry.io/issues/1007/', lastSeen: 'non una data', title: '' }),
  problema(8, { project: { slug: 'app-mobile' }, level: 'warning', count: 1234567 }),
  problema(9, { permalink: 'https://sentry.esempio.example/organizations/studio-esempio/issues/1009/' }),
  problema(10, { title: 'Decimo 😀😀😀' }),
  problema(11, { firstSeen: ora(1) }),
  problema(12),
];

test('lettura: una pagina sola di problemi non risolti delle ultime 24 ore, riassunta e senza segreti', async () => {
  const sentry = sentryFinto(() => json(200, PROBLEMI, { 'x-hits': '137', link: '<https://sentry.io/api/0/organizations/studio-esempio/issues/?cursor=0:25:0>; rel="next"; results="true"; cursor="0:25:0"' }));
  const passi = [];
  const { riassunto } = await leggiSentry({ credenziali: CREDENZIALI, adesso: ADESSO, fetch: sentry.fetch, avanzamento: (p) => passi.push(p) });

  // una richiesta sola, GET, con i parametri giusti; la pagina dopo non si chiede
  assert.equal(sentry.chiamate.length, 1);
  const [c] = sentry.chiamate;
  assert.equal(c.metodo, 'GET');
  assert.equal(c.corpo, undefined);
  assert.equal(c.intestazioni.authorization, `Bearer ${TOKEN}`);
  assert.equal(c.url.origin + c.url.pathname, 'https://sentry.io/api/0/organizations/studio-esempio/issues/');
  assert.deepEqual(Object.fromEntries(c.url.searchParams), { query: 'is:unresolved', statsPeriod: '24h', sort: 'freq', limit: '25' });
  assert.deepEqual(passi, [{ fatti: 0, totale: 1, fase: 'problemi' }, { fatti: 1, totale: 1, fase: 'fatto' }]);

  assert.equal(riassunto.quando, ADESSO.toISOString());
  assert.equal(riassunto.ore, 24);
  assert.equal(riassunto.nonRisolti, 137, 'il totale detto da Sentry');
  assert.equal(riassunto.piuDi, false);
  assert.equal(riassunto.nuovi, 3, 'visti per la prima volta nelle ultime 24 ore: 1, 2 e 11');
  assert.equal(riassunto.problemi.length, 10, 'al massimo 10');
  assert.deepEqual(riassunto.problemi.map((p) => p.codice), ['SITO-1', 'SITO-2', 'SITO-3', 'SITO-4', 'SITO-5', '', 'SITO-7', 'SITO-8', 'SITO-9', 'SITO-10'], 'nell\'ordine di Sentry');

  const [primo] = riassunto.problemi;
  assert.ok(primo.titolo.startsWith('TypeError: Cannot read properties of undefined (lungo)'), primo.titolo);
  assert.ok([...primo.titolo].length <= 120 && primo.titolo.endsWith('…'), 'accorciato');
  assert.equal(/[\x00-\x1f\u202e]/.test(primo.titolo), false, 'ripulito');
  assert.deepEqual({ ...primo, titolo: undefined }, { titolo: undefined, codice: 'SITO-1', progetto: 'Sito', volte: 490, persone: 39, livello: 'fatal', ultimaVolta: ora(0.1), link: 'https://studio-esempio.sentry.io/issues/1001/' });

  // i link: solo https, solo su sentry.io (anche acme.sentry.io) o sul server collegato
  assert.deepEqual(riassunto.problemi.map((p) => p.link), [
    'https://studio-esempio.sentry.io/issues/1001/',
    'https://sentry.io/organizations/studio-esempio/issues/1002/',
    '', // http
    '', // un altro server
    '', // sentry.io.altro.example non è sentry.io
    '', // javascript:
    '', // con utente e password dentro
    'https://studio-esempio.sentry.io/issues/1008/',
    '', // il server di un altro Sentry: non è quello collegato
    'https://studio-esempio.sentry.io/issues/1010/',
  ]);
  // i numeri e il resto, anche quando Sentry li manda strani
  assert.deepEqual([riassunto.problemi[3].livello, riassunto.problemi[4].volte, riassunto.problemi[4].persone], ['', 0, 0]);
  assert.deepEqual([riassunto.problemi[6].ultimaVolta, riassunto.problemi[6].titolo], [null, 'Problema senza titolo']);
  assert.deepEqual([riassunto.problemi[7].progetto, riassunto.problemi[7].volte, riassunto.problemi[7].livello], ['app-mobile', 1234567, 'warning']);
  assert.equal(riassunto.problemi[9].titolo, 'Decimo 😀😀😀');

  // niente segreti: né il token né i dati degli eventi
  const tutto = JSON.stringify(riassunto);
  for (const vietato of [PEZZO, 'sntryu_', SEGRETO, 'anna.verdi', 'metadata', 'stats']) assert.equal(tutto.includes(vietato), false, vietato);
});

test('lettura: senza il totale di Sentry si contano i letti, e l\'intestazione Link dice se ce ne sono altri', async () => {
  const leggi = async (intestazioni, problemi = PROBLEMI) => (await leggiSentry({ credenziali: CREDENZIALI, adesso: ADESSO, fetch: sentryFinto(() => json(200, problemi, intestazioni)).fetch })).riassunto;
  const altri = await leggi({ link: '<https://sentry.io/x?cursor=0:0:1>; rel="previous"; results="false"; cursor="0:0:1", <https://sentry.io/x?cursor=0:25:0>; rel="next"; results="true"; cursor="0:25:0"' });
  assert.deepEqual([altri.nonRisolti, altri.piuDi], [12, true]);
  const finiti = await leggi({ link: '<https://sentry.io/x?cursor=0:0:1>; rel="previous"; results="false"; cursor="0:0:1", <https://sentry.io/x?cursor=0:25:0>; rel="next"; results="false"; cursor="0:25:0"' });
  assert.deepEqual([finiti.nonRisolti, finiti.piuDi], [12, false]);
  const nessuno = await leggi({}, []);
  assert.deepEqual(nessuno, { quando: ADESSO.toISOString(), ore: 24, nonRisolti: 0, piuDi: false, nuovi: 0, problemi: [] });
  // un totale strano non vale
  assert.equal((await leggi({ 'x-hits': 'molti' })).nonRisolti, 12);
  assert.equal((await leggi({ 'x-hits': '3' })).nonRisolti, 12, 'mai meno di quelli letti');
  // oltre 25 se ne guardano solo 25
  const tanti = Array.from({ length: 40 }, (_, i) => problema(i + 1, { firstSeen: ora(1) }));
  const troppi = await leggi({}, tanti);
  assert.deepEqual([troppi.nonRisolti, troppi.nuovi, troppi.problemi.length], [25, 25, 10]);
});

test('lettura: un Sentry sul proprio server, i link sul suo indirizzo; gli errori come nella prova', async () => {
  const proprio = { ...CREDENZIALI, host: 'sentry.esempio.example:9000' };
  const problemi = [
    problema(1, { permalink: 'https://sentry.esempio.example:9000/organizations/studio-esempio/issues/1001/' }),
    problema(2, { permalink: 'https://sentry.esempio.example/organizations/studio-esempio/issues/1002/' }),
  ];
  const sentry = sentryFinto(() => json(200, problemi));
  const { riassunto } = await leggiSentry({ credenziali: proprio, adesso: ADESSO, fetch: sentry.fetch });
  assert.equal(sentry.chiamate[0].url.origin, 'https://sentry.esempio.example:9000');
  assert.deepEqual(riassunto.problemi.map((p) => p.link), ['https://sentry.esempio.example:9000/organizations/studio-esempio/issues/1001/', ''], 'un\'altra porta è un altro server');

  const leggi = (risposta) => leggiSentry({ credenziali: CREDENZIALI, adesso: ADESSO, fetch: sentryFinto(() => risposta).fetch });
  await assert.rejects(() => leggi(json(401, {})), senzaToken(/scaduto o è stato revocato/));
  await assert.rejects(() => leggi(json(403, {})), senzaToken(/«event:read»/));
  await assert.rejects(() => leggi(json(404, {})), senzaToken(/non trova l'organizzazione «studio-esempio»/));
  await assert.rejects(() => leggi(json(200, { detail: 'non una lista' })), senzaToken(/non capisco/));
  await assert.rejects(() => leggiSentry({ credenziali: CREDENZIALI, adesso: new Date('mai'), fetch: sentry.fetch }), /ora della lettura non è valida/);
  assert.ok(sentry.chiamate.every((c) => c.metodo === 'GET'));
});
