// Prove di CloudWatch collegato con le chiavi di un utente IAM di sola lettura: la firma AWS Signature Version 4 scritta
// a mano (contro gli esempi pubblicati da AWS), solo due azioni di lettura, gli errori in italiano senza le chiavi, mai
// verso la rete interna.
//
// Chiavi, account e allarmi sono INVENTATI. AWS è un `fetch` finto che ricalcola la firma di ogni richiesta con la
// chiave segreta che conosce, come fa AWS: nessuna prova esce da questo computer. Il DNS, dove serve, è finto (`risolvi`).

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AZIONI_PERMESSE, chiaveDiFirma, codificaAws, credenzialiCloudwatch, firmaSigV4, HOST_PERMESSI, leggiCloudwatch, MINIMO_MINUTI, POLICY_CONSIGLIATA, provaCloudwatch,
} from '../lib/collega/cloudwatch.mjs';
import { ErroreJarvis } from '../lib/errori.mjs';

const ADESSO = new Date('2026-12-01T10:00:00Z');
const ID = 'AKIAPROVAFINTA000001';
const SEGRETA = 'SegretaFintaDiProva/0123456789+abcdefghi';
const ALTRA_SEGRETA = 'AltraSegretaSbagliata/0123456789+abcdefg';
const CRED = { idChiave: ID, chiaveSegreta: SEGRETA, regione: 'eu-west-1' };
const SEGRETI = [ID, SEGRETA, ALTRA_SEGRETA];
const ACCOUNT = '123456789012';
const ARN = `arn:aws:iam::${ACCOUNT}:user/squadra/lettore-allarmi`;
const ore = (n) => (ADESSO.getTime() - n * 3600000) / 1000;

// ----- AWS finto -------------------------------------------------------------------------------------------------

function allarmeMetrica(nome, stato, oreFa, extra = {}) {
  return { AlarmName: nome, StateValue: stato, StateReason: `Threshold Crossed: 1 datapoint for ${nome}`, StateUpdatedTimestamp: ore(oreFa), Namespace: 'AWS/EC2', MetricName: 'CPUUtilization', ...extra };
}

const ALLARMI = {
  MetricAlarms: [
    allarmeMetrica('cpu-alta-web', 'ALARM', 2),
    allarmeMetrica('disco-pieno-db', 'ALARM', 30, { StateReason: `Riga uno\nriga\u0007 due\r\t${'x'.repeat(400)}`, Namespace: 'CWAgent', MetricName: 'disk_used_percent' }),
    allarmeMetrica('errori-5xx', 'ALARM', 0.5, { AlarmName: `errori-5xx ${'lungo '.repeat(40)}` }),
    allarmeMetrica('latenza', 'INSUFFICIENT_DATA', 5),
    ...Array.from({ length: 130 }, (_, i) => allarmeMetrica(`va-bene-${i}`, 'OK', 48 + i)),
  ],
  CompositeAlarms: [{ AlarmName: 'servizio-giu', StateValue: 'ALARM', StateReason: 'arn:aws:cloudwatch:eu-west-1:123456789012:alarm:cpu-alta-web transitioned to ALARM', StateUpdatedTimestamp: ore(1), AlarmRule: 'ALARM(cpu-alta-web)' }],
  LogAlarms: [{ AlarmName: 'log-errori', StateValue: 'OK', StateReason: 'ok', StateUpdatedTimestamp: ore(100) }],
};

const dataDa = (amz) => new Date(`${amz.slice(0, 4)}-${amz.slice(4, 6)}-${amz.slice(6, 8)}T${amz.slice(9, 11)}:${amz.slice(11, 13)}:${amz.slice(13, 15)}Z`);
const XML_STS = `<GetCallerIdentityResponse xmlns="https://sts.amazonaws.com/doc/2011-06-15/"><GetCallerIdentityResult><Arn>${ARN}</Arn><UserId>AIDACKCEVSQ6C2EXAMPLE</UserId><Account>${ACCOUNT}</Account></GetCallerIdentityResult><ResponseMetadata><RequestId>01234567-89ab-cdef-0123-456789abcdef</RequestId></ResponseMetadata></GetCallerIdentityResponse>`;

/**
 * Un AWS finto: STS (API Query, GET) e CloudWatch (JSON 1.0, POST). Ricalcola la firma con la chiave segreta che
 * conosce. `sts`: 'json' o 'xml' (il formato della risposta di STS); `guasto(richiesta)`: una risposta al posto di
 * quella giusta.
 */
function awsFinto({ chiavi = { [ID]: SEGRETA }, sts = 'json', permesso = true, allarmi = ALLARMI, guasto = null } = {}) {
  const chiamate = [];
  const risposta = (stato, corpo, intestazioni = {}) => new Response(typeof corpo === 'string' ? corpo : JSON.stringify(corpo), { status: stato, headers: { 'content-type': 'application/json', ...intestazioni } });
  const erroreJson = (stato, tipo, query, messaggio) => risposta(stato, { __type: `com.amazon.coral.service#${tipo}`, message: messaggio }, { 'x-amzn-query-error': `${query};Sender` });
  const erroreXml = (stato, codice, messaggio) => risposta(stato, `<ErrorResponse><Error><Type>Sender</Type><Code>${codice}</Code><Message>${messaggio}</Message></Error></ErrorResponse>`, { 'content-type': 'text/xml' });
  const fetch = async (url, o) => {
    const u = new URL(url);
    const testa = new Headers(o.headers);
    const corpo = o.body === undefined || o.body === null ? '' : String(o.body);
    const richiesta = { host: u.hostname, percorso: u.pathname, metodo: o.method, query: Object.fromEntries(u.searchParams), target: testa.get('x-amz-target'), tipo: testa.get('content-type'), corpo, intestazioni: Object.fromEntries(testa) };
    chiamate.push(richiesta);
    if (guasto) {
      const g = await guasto(richiesta, o);
      if (g) return g;
    }
    const servizio = u.hostname.split('.')[0];
    const errore = servizio === 'sts' ? (s, c, m) => erroreXml(s, c, m) : (s, c, m) => erroreJson(s, c === 'InvalidClientTokenId' ? 'UnrecognizedClientException' : c === 'SignatureDoesNotMatch' ? 'InvalidSignatureException' : c, c, m);
    // la firma, come la controlla AWS
    const m = /^AWS4-HMAC-SHA256 Credential=([A-Z0-9]+)\/(\d{8})\/([a-z0-9-]+)\/([a-z]+)\/aws4_request, SignedHeaders=([a-z0-9;-]+), Signature=([0-9a-f]{64})$/.exec(testa.get('authorization') ?? '');
    if (!m) return errore(400, 'IncompleteSignature', 'firma mancante');
    const [, idChiave, giorno, regione, nomeServizio, firmate, firma] = m;
    if (!chiavi[idChiave]) return errore(403, 'InvalidClientTokenId', `The security token included in the request is invalid (${idChiave}).`);
    if (regione !== u.hostname.split('.')[1] || nomeServizio !== servizio || giorno !== (testa.get('x-amz-date') ?? '').slice(0, 8)) return errore(403, 'SignatureDoesNotMatch', 'Credential should be scoped to a valid Region');
    const nomi = firmate.split(';');
    assert.ok(nomi.includes('host') && nomi.includes('x-amz-date'), 'host e x-amz-date sono firmati');
    const altre = Object.fromEntries(nomi.filter((n) => n !== 'host' && n !== 'x-amz-date').map((n) => [n, testa.get(n)]));
    const attesa = firmaSigV4({ metodo: o.method, url, intestazioni: altre, corpo, idChiave, chiaveSegreta: chiavi[idChiave], regione, servizio: nomeServizio, quando: dataDa(testa.get('x-amz-date')) });
    if (attesa.firma !== firma) return errore(403, 'SignatureDoesNotMatch', `The request signature we calculated does not match the signature you provided. Check your AWS Secret Access Key ${SEGRETA}`);

    if (servizio === 'sts') {
      assert.equal(o.method, 'GET');
      assert.deepEqual(richiesta.query, { Action: 'GetCallerIdentity', Version: '2011-06-15' });
      if (sts === 'xml') return risposta(200, XML_STS, { 'content-type': 'text/xml' });
      return risposta(200, { GetCallerIdentityResponse: { GetCallerIdentityResult: { Arn: ARN, UserId: 'AIDACKCEVSQ6C2EXAMPLE', Account: ACCOUNT }, ResponseMetadata: { RequestId: 'x' } } });
    }
    assert.equal(o.method, 'POST');
    assert.equal(richiesta.target, 'GraniteServiceVersion20100801.DescribeAlarms');
    assert.equal(richiesta.tipo, 'application/x-amz-json-1.0');
    assert.ok(nomi.includes('content-type') && nomi.includes('x-amz-target'), 'content-type e x-amz-target sono firmati');
    if (!permesso) return erroreJson(403, 'AccessDeniedException', 'AccessDenied', `User: ${ARN} is not authorized to perform: cloudwatch:DescribeAlarms`);
    const p = JSON.parse(corpo);
    const tipi = p.AlarmTypes ?? ['MetricAlarm'];
    const filtra = (v) => (p.StateValue ? (v ?? []).filter((a) => a.StateValue === p.StateValue) : v ?? []);
    const tutti = [
      ...(tipi.includes('MetricAlarm') ? filtra(allarmi.MetricAlarms).map((a) => ['MetricAlarms', a]) : []),
      ...(tipi.includes('CompositeAlarm') ? filtra(allarmi.CompositeAlarms).map((a) => ['CompositeAlarms', a]) : []),
      ...(tipi.includes('LogAlarm') ? filtra(allarmi.LogAlarms).map((a) => ['LogAlarms', a]) : []),
    ];
    const da = Number(p.NextToken ?? 0);
    const pagina = tutti.slice(da, da + p.MaxRecords);
    const fuori = { MetricAlarms: [], CompositeAlarms: [], LogAlarms: [] };
    for (const [k, a] of pagina) fuori[k].push(a);
    if (da + p.MaxRecords < tutti.length) fuori.NextToken = String(da + p.MaxRecords);
    return risposta(200, fuori);
  };
  return { fetch, chiamate };
}

function senzaSegreti(valore) {
  const testo = typeof valore === 'string' ? valore : JSON.stringify(valore);
  for (const s of SEGRETI) assert.ok(!testo.includes(s), 'nessun segreto');
  assert.ok(!/https?:\/\//.test(testo), 'nessun indirizzo');
}

function rifiuta(promessa, atteso) {
  return assert.rejects(promessa, (e) => {
    assert.ok(e instanceof ErroreJarvis, `un ErroreJarvis, non ${e?.name}: ${e?.message}`);
    assert.match(e.message, atteso);
    senzaSegreti(e.message);
    return true;
  });
}

// ----- la firma --------------------------------------------------------------------------------------------------

// Gli esempi pubblicati da AWS, con i valori attesi scritti lì:
// https://docs.aws.amazon.com/AmazonS3/latest/developerguide/sig-v4-header-based-auth.html («Examples: Signature
// Calculations»). Sono di S3, ma la firma è la stessa per tutti i servizi: cambia solo il nome del servizio.
const ESEMPIO = { idChiave: 'AKIAIOSFODNN7EXAMPLE', chiaveSegreta: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY', regione: 'us-east-1', servizio: 's3', quando: new Date('2013-05-24T00:00:00Z') };
const VUOTO = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';

test('la firma SigV4 dà i valori dell\'esempio ufficiale di AWS: GET Object, richiesta canonica e stringa da firmare comprese', () => {
  const f = firmaSigV4({ ...ESEMPIO, url: 'https://examplebucket.s3.amazonaws.com/test.txt', intestazioni: { Range: 'bytes=0-9', 'x-amz-content-sha256': VUOTO } });
  assert.equal(f.richiestaCanonica, [
    'GET', '/test.txt', '',
    'host:examplebucket.s3.amazonaws.com', 'range:bytes=0-9', `x-amz-content-sha256:${VUOTO}`, 'x-amz-date:20130524T000000Z', '',
    'host;range;x-amz-content-sha256;x-amz-date', VUOTO,
  ].join('\n'));
  assert.equal(f.daFirmare, 'AWS4-HMAC-SHA256\n20130524T000000Z\n20130524/us-east-1/s3/aws4_request\n7344ae5b7ee6c3e7e6b0fe0640412a37625d1fbfff95c48bbb2dc43964946972');
  assert.equal(f.firma, 'f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41');
  assert.equal(f['x-amz-date'], '20130524T000000Z');
  assert.equal(f.authorization, 'AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request, SignedHeaders=host;range;x-amz-content-sha256;x-amz-date, Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41');
});

test('la firma SigV4: gli altri tre esempi ufficiali (PUT con corpo e «$» nel percorso, sottorisorsa senza valore, query ordinata)', () => {
  const put = firmaSigV4({
    ...ESEMPIO, metodo: 'PUT', url: 'https://examplebucket.s3.amazonaws.com/test$file.text', corpo: 'Welcome to Amazon S3.',
    intestazioni: { Date: 'Fri, 24 May 2013 00:00:00 GMT', 'x-amz-storage-class': 'REDUCED_REDUNDANCY', 'x-amz-content-sha256': '44ce7dd67c959e0d3524ffac1771dfbba87d2b6b4b4e99e42034a8b803f8b072' },
  });
  assert.equal(put.richiestaCanonica.split('\n')[1], '/test%24file.text');
  assert.equal(put.daFirmare.split('\n')[3], '9e0e90d9c76de8fa5b200d8c849cd5b8dc7a3be3951ddb7f6a76b4158342019d');
  assert.equal(put.firma, '98ad721746da40c64f1a55b78f14c238d841ea1380cd77a1b5971af0ece108bd');
  const ciclo = firmaSigV4({ ...ESEMPIO, url: 'https://examplebucket.s3.amazonaws.com/?lifecycle', intestazioni: { 'x-amz-content-sha256': VUOTO } });
  assert.equal(ciclo.richiestaCanonica.split('\n')[2], 'lifecycle=');
  assert.equal(ciclo.daFirmare.split('\n')[3], '9766c798316ff2757b517bc739a67f6213b4ab36dd5da2f94eaebf79c77395ca');
  assert.equal(ciclo.firma, 'fea454ca298b7da1c68078a5d1bdbfbbe0d65c699e0f91ac7a200a0136783543');
  const lista = firmaSigV4({ ...ESEMPIO, url: 'https://examplebucket.s3.amazonaws.com/?prefix=J&max-keys=2', intestazioni: { 'x-amz-content-sha256': VUOTO } });
  assert.equal(lista.richiestaCanonica.split('\n')[2], 'max-keys=2&prefix=J', 'ordinata per nome, dopo la codifica');
  assert.equal(lista.daFirmare.split('\n')[3], 'df57d21db20da04d7fa30298dd4488ba3a2b47ca3a489c74750e0f1e7df1b9b7');
  assert.equal(lista.firma, '34b48302e7b5fa45bde8084f4b7868a86f0a534bc59db6670ed5711ef69dc6f7');
});

test('la codifica di AWS: restano solo lettere, cifre e - _ . ~; lo spazio è %20, la barra %2F, l\'esadecimale maiuscolo', () => {
  assert.equal(codificaAws('A-Za-z0-9_.~'), 'A-Za-z0-9_.~');
  assert.equal(codificaAws('a b/c*d!e\'(f)+=&è'), 'a%20b%2Fc%2Ad%21e%27%28f%29%2B%3D%26%C3%A8');
  // la chiave di firma cambia con il giorno, la regione e il servizio
  const k = chiaveDiFirma(SEGRETA, '20261201', 'eu-west-1', 'monitoring');
  assert.equal(k.length, 32);
  assert.notDeepEqual(k, chiaveDiFirma(SEGRETA, '20261202', 'eu-west-1', 'monitoring'));
  assert.notDeepEqual(k, chiaveDiFirma(SEGRETA, '20261201', 'eu-west-1', 'sts'));
});

// ----- le credenziali --------------------------------------------------------------------------------------------

test('le credenziali: ripulite, la regione anche come la scrive la console; quello che non va lo dice senza la chiave dentro', () => {
  assert.deepEqual(credenzialiCloudwatch({ idChiave: ` ${ID} `, chiaveSegreta: `${SEGRETA}\n`, regione: 'Europe (Ireland) eu-west-1' }), CRED);
  assert.deepEqual(credenzialiCloudwatch({ ...CRED, regione: 'US-EAST-1' }).regione, 'us-east-1');
  const no = (campi, atteso) => assert.throws(() => credenzialiCloudwatch(campi), (e) => {
    assert.ok(e instanceof ErroreJarvis);
    assert.equal(e.http, 400);
    assert.match(e.message, atteso);
    senzaSegreti(e.message);
    return true;
  });
  no({}, /mancano l'ID della chiave di accesso .*, la chiave segreta .* e la regione/);
  no(undefined, /mancano/);
  no({ ...CRED, chiaveSegreta: '' }, /manca la chiave segreta/);
  no({ ...CRED, idChiave: 'ASIAPROVAFINTA000001' }, /temporanea .*AKIA/);
  no({ ...CRED, idChiave: SEGRETA, chiaveSegreta: ID }, /scambiati/);
  no({ ...CRED, idChiave: 'AKIA123' }, /ID della chiave di accesso non ha la forma giusta/);
  no({ ...CRED, chiaveSegreta: `${SEGRETA}x` }, /chiave segreta non ha la forma giusta/);
  no({ ...CRED, chiaveSegreta: 'con spazi dentro e non va bene per niente ok' }, /chiave segreta non ha la forma giusta/);
  no({ ...CRED, regione: 'irlanda' }, /regione non ha la forma giusta/);
  no({ ...CRED, regione: '10.0.0.1' }, /regione non ha la forma giusta/);
  no({ ...CRED, regione: '169.254.169.254' }, /regione non ha la forma giusta/);
  no({ ...CRED, regione: 'eu-west-1.interno.example/' }, /regione non ha la forma giusta/);
  no({ ...CRED, regione: 'cn-north-1' }, /Cina/);
});

test('le costanti: una lettura ogni 15 minuti al massimo, due azioni di lettura, gli host di STS e CloudWatch, la policy di sola lettura', () => {
  assert.equal(MINIMO_MINUTI, 15);
  assert.deepEqual([...AZIONI_PERMESSE], ['sts:GetCallerIdentity', 'cloudwatch:DescribeAlarms']);
  assert.ok(Object.isFrozen(AZIONI_PERMESSE) && Object.isFrozen(HOST_PERMESSI));
  assert.deepEqual([...HOST_PERMESSI], ['sts.{regione}.amazonaws.com', 'monitoring.{regione}.amazonaws.com']);
  assert.equal(POLICY_CONSIGLIATA, 'CloudWatchReadOnlyAccess');
});

// ----- la prova --------------------------------------------------------------------------------------------------

test('la prova riuscita: prima gli allarmi (uno solo), poi chi è; firme giuste, solo GET di STS e il POST di lettura di CloudWatch', async () => {
  const aws = awsFinto();
  const esito = await provaCloudwatch({ credenziali: CRED, fetch: aws.fetch });
  assert.deepEqual(esito, { chi: `utente lettore-allarmi, account ${ACCOUNT} (eu-west-1)` });
  senzaSegreti(esito);
  assert.deepEqual(aws.chiamate.map((c) => `${c.metodo} ${c.host}${c.percorso}`), ['POST monitoring.eu-west-1.amazonaws.com/', 'GET sts.eu-west-1.amazonaws.com/']);
  assert.deepEqual(JSON.parse(aws.chiamate[0].corpo), { MaxRecords: 1 });
  for (const c of aws.chiamate) {
    assert.equal(c.intestazioni.accept, 'application/json');
    // la chiave segreta non viaggia mai: solo l'ID, nella firma
    assert.ok(!JSON.stringify(c).includes(SEGRETA));
  }
});

test('la prova riuscita anche quando STS risponde in XML, come dice la documentazione: senza il nome dell\'utente', async () => {
  const aws = awsFinto({ sts: 'xml' });
  assert.deepEqual(await provaCloudwatch({ credenziali: CRED, fetch: aws.fetch }), { chi: 'AWS (eu-west-1)' });
  assert.equal(aws.chiamate.length, 2);
});

test('la chiave sbagliata, la chiave segreta sbagliata, l\'orologio sbagliato: frasi che dicono cosa fare, senza le chiavi', async () => {
  await rifiuta(provaCloudwatch({ credenziali: CRED, fetch: awsFinto({ chiavi: { AKIAPROVAFINTA999999: SEGRETA } }).fetch }), /non riconosce questa chiave di accesso.*«Active»/);
  await rifiuta(provaCloudwatch({ credenziali: { ...CRED, chiaveSegreta: ALTRA_SEGRETA }, fetch: awsFinto().fetch }), /non accetta la chiave segreta: non corrisponde all'ID/);
  const scaduta = awsFinto({ guasto: () => new Response(JSON.stringify({ __type: 'com.amazon.coral.service#InvalidSignatureException', message: 'Signature expired: 20261201T090000Z is now earlier than 20261201T095500Z' }), { status: 400, headers: { 'x-amzn-query-error': 'SignatureDoesNotMatch;Sender' } }) });
  await rifiuta(provaCloudwatch({ credenziali: CRED, fetch: scaduta.fetch }), /orologio di questo computer/);
  // STS in XML: il codice non si legge, conta lo stato
  const stsNo = awsFinto({ guasto: (r) => (r.host.startsWith('sts.') ? new Response(`<ErrorResponse><Error><Code>InvalidClientTokenId</Code><Message>${ID}</Message></Error></ErrorResponse>`, { status: 403, headers: { 'content-type': 'text/xml' } }) : null) });
  await rifiuta(provaCloudwatch({ credenziali: CRED, fetch: stsNo.fetch }), /AWS non accetta queste chiavi/);
});

test('il permesso mancante: la prova lo dice subito, con la policy di sola lettura da aggiungere', async () => {
  const aws = awsFinto({ permesso: false });
  await rifiuta(provaCloudwatch({ credenziali: CRED, fetch: aws.fetch }), /manca il permesso di leggere gli allarmi .*«CloudWatchReadOnlyAccess».*«Attach policies directly»/);
  await rifiuta(leggiCloudwatch({ credenziali: CRED, fetch: aws.fetch }), /CloudWatchReadOnlyAccess/);
});

test('AWS che non risponde, che è lento, che ha un guasto, che chiede di rallentare', async () => {
  await rifiuta(provaCloudwatch({ credenziali: CRED, fetch: async () => { throw new TypeError('fetch failed'); } }), /AWS non risponde: controlla la connessione/);
  const appeso = (url, o) => new Promise((_, no) => o.signal.addEventListener('abort', () => no(new DOMException('interrotta', 'AbortError'))));
  await rifiuta(provaCloudwatch({ credenziali: CRED, fetch: appeso, tempoMs: 50 }), /non ha risposto in tempo/);
  await rifiuta(provaCloudwatch({ credenziali: CRED, fetch: awsFinto({ guasto: () => new Response('guasto', { status: 503 }) }).fetch }), /AWS ha un problema in questo momento \(codice 503\)/);
  const lento = awsFinto({ guasto: () => new Response(JSON.stringify({ __type: 'ThrottlingException', message: 'Rate exceeded' }), { status: 400 }) });
  await assert.rejects(provaCloudwatch({ credenziali: CRED, fetch: lento.fetch }), (e) => e.http === 429 && /rallentare/.test(e.message));
  // un rimando non si segue
  await rifiuta(provaCloudwatch({ credenziali: CRED, fetch: async () => new Response('', { status: 302, headers: { location: 'https://altrove.example/' } }) }), /rimandando/);
});

test('mai verso la rete interna: se il nome di AWS risolve in un indirizzo interno, la connessione non parte', async () => {
  for (const interno of [{ address: '169.254.169.254', family: 4 }, { address: '10.0.0.7', family: 4 }, { address: '::ffff:127.0.0.1', family: 6 }]) {
    const chiesti = [];
    // nessun `fetch`: la strada vera, con il DNS finto; il nome non arriva mai a una connessione
    await rifiuta(provaCloudwatch({ credenziali: CRED, risolvi: async (nome) => { chiesti.push(nome); return [{ address: '52.94.0.1', family: 4 }, interno]; } }), /rete interna/);
    assert.deepEqual(chiesti, ['monitoring.eu-west-1.amazonaws.com']);
  }
});

// ----- la lettura ------------------------------------------------------------------------------------------------

test('la lettura: gli allarmi in ALARM (anche composti), i conteggi per stato, testi ripuliti e corti, niente segreti', async () => {
  const aws = awsFinto();
  const passi = [];
  const { riassunto } = await leggiCloudwatch({ credenziali: CRED, adesso: ADESSO, fetch: aws.fetch, avanzamento: (a) => passi.push(a) });
  assert.deepEqual(passi, [{ fatti: 0, totale: 2, fase: 'allarmi' }, { fatti: 1, totale: 2, fase: 'conteggi' }, { fatti: 2, totale: 2, fase: 'fatto' }]);
  assert.equal(riassunto.regione, 'eu-west-1');
  assert.equal(riassunto.inAllarme, 4);
  assert.deepEqual(riassunto.conteggi, { allarme: 4, ok: 131, datiInsufficienti: 1, tutti: 136 });
  assert.equal(riassunto.completo, true);
  assert.equal(riassunto.letto, ADESSO.toISOString());
  // i più recenti prima
  assert.deepEqual(riassunto.allarmi.map((a) => [a.nome.slice(0, 12), a.tipo, a.stato, a.dal]), [
    ['errori-5xx l', 'metrica', 'ALARM', new Date(ADESSO.getTime() - 1800000).toISOString()],
    ['servizio-giu', 'composto', 'ALARM', new Date(ADESSO.getTime() - 3600000).toISOString()],
    ['cpu-alta-web', 'metrica', 'ALARM', new Date(ADESSO.getTime() - 2 * 3600000).toISOString()],
    ['disco-pieno-', 'metrica', 'ALARM', new Date(ADESSO.getTime() - 30 * 3600000).toISOString()],
  ]);
  const disco = riassunto.allarmi[3];
  assert.equal(disco.metrica, 'CWAgent disk_used_percent');
  assert.ok(disco.motivo.length <= 200 && disco.motivo.startsWith('Riga uno riga due x') && disco.motivo.endsWith('…'));
  // eslint-disable-next-line no-control-regex
  assert.ok(!/[\x00-\x1f\x7f]/.test(JSON.stringify(riassunto.allarmi.map((a) => a.motivo + a.nome))));
  assert.ok(riassunto.allarmi[0].nome.length <= 120);
  assert.equal(riassunto.allarmi[1].metrica, '');
  senzaSegreti(riassunto);
  // le richieste: tutti i tipi di allarme (senza, AWS dà solo quelli su metriche), pagine da 100, la seconda con NextToken
  const corpi = aws.chiamate.map((c) => JSON.parse(c.corpo));
  assert.deepEqual(corpi, [
    { AlarmTypes: ['MetricAlarm', 'CompositeAlarm', 'LogAlarm'], StateValue: 'ALARM', MaxRecords: 100 },
    { AlarmTypes: ['MetricAlarm', 'CompositeAlarm', 'LogAlarm'], MaxRecords: 100 },
    { AlarmTypes: ['MetricAlarm', 'CompositeAlarm', 'LogAlarm'], MaxRecords: 100, NextToken: '100' },
  ]);
  assert.ok(aws.chiamate.every((c) => c.metodo === 'POST' && c.target === 'GraniteServiceVersion20100801.DescribeAlarms'));
});

test('la lettura con tantissimi allarmi: al massimo 20 voci, i conteggi fermi a 500 e «completo» falso', async () => {
  const tanti = { MetricAlarms: Array.from({ length: 620 }, (_, i) => allarmeMetrica(`allarme-${i}`, 'ALARM', i + 1)), CompositeAlarms: [], LogAlarms: [] };
  const aws = awsFinto({ allarmi: tanti });
  const { riassunto } = await leggiCloudwatch({ credenziali: CRED, adesso: ADESSO, fetch: aws.fetch });
  assert.equal(riassunto.allarmi.length, 20);
  assert.equal(riassunto.allarmi[0].nome, 'allarme-0');
  assert.equal(riassunto.inAllarme, 500);
  assert.equal(riassunto.conteggi.tutti, 500);
  assert.equal(riassunto.completo, false);
  assert.equal(aws.chiamate.length, 10, 'cinque pagine per passo, non di più');
});

test('la lettura non si fida di quello che arriva: stati strani, date assurde, campi mancanti', async () => {
  const strani = {
    MetricAlarms: [{ AlarmName: 'a', StateValue: 'ALARM', StateUpdatedTimestamp: 'non una data' }, { StateValue: 'ROTTO', AlarmName: 'b' }, { AlarmName: 'c', StateValue: 'ALARM', StateUpdatedTimestamp: 1e15 * 1e6 }],
    CompositeAlarms: 'non un elenco',
  };
  const crudo = awsFinto({ guasto: () => new Response(JSON.stringify(strani), { status: 200 }) });
  const { riassunto } = await leggiCloudwatch({ credenziali: CRED, adesso: ADESSO, fetch: crudo.fetch });
  assert.deepEqual(riassunto.allarmi.map((a) => [a.nome, a.dal, a.motivo]), [['a', null, ''], ['c', null, '']]);
  assert.deepEqual(riassunto.conteggi, { allarme: 2, ok: 0, datiInsufficienti: 0, tutti: 3 });
});
