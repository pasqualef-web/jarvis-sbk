// Prove del controllo sugli indirizzi a cui si collegano la posta e il calendario: solo internet pubblico, mai questo
// computer o la rete interna, e un nome si risolve una volta sola e la connessione va proprio agli indirizzi controllati.
//
// Nessuna prova esce da questo computer: il DNS è finto (`risolvi`), e le connessioni vere vanno solo a un piccolo
// server su 127.0.0.1, con una `lookup` che dà quell'indirizzo.

import test from 'node:test';
import assert from 'node:assert/strict';
import https from 'node:https';
import net from 'node:net';
import tls from 'node:tls';
import { CODICE_INTERNO, ipPubblico, ipScritto, lookupControllata, lookupFissa, risolviPubblici } from '../lib/collega/indirizzi.mjs';

/** Un DNS finto: dà sempre questi indirizzi e conta le domande. */
function dnsFinto(...indirizzi) {
  const domande = [];
  const risolvi = async (nome) => {
    domande.push(nome);
    return indirizzi.map((address) => ({ address, family: net.isIP(address) }));
  };
  return { risolvi, domande };
}

/** Chiama una `lookup` come fa Node e restituisce quello che dà. */
function chiedi(lookup, nome, opzioni) {
  return new Promise((risolto) => {
    lookup(nome, opzioni, (errore, indirizzo, famiglia) => risolto({ errore, indirizzo, famiglia }));
  });
}

test('gli IPv4 della rete interna, di questo computer e riservati no; quelli di internet sì', () => {
  const interni = [
    '0.0.0.0', '0.1.2.3', '10.0.0.5', '127.0.0.1', '127.255.255.254', '169.254.169.254', '172.16.0.1', '172.31.255.255',
    '192.168.1.1', '100.64.0.1', '100.127.255.255', '192.0.0.8', '192.0.2.10', '192.88.99.1', '198.18.0.1',
    '198.19.255.255', '198.51.100.7', '203.0.113.200', '224.0.0.1', '239.255.255.250', '240.0.0.1', '255.255.255.255',
  ];
  for (const ip of interni) assert.equal(ipPubblico(ip), false, ip);
  const pubblici = ['1.1.1.1', '8.8.8.8', '9.9.9.9', '142.250.180.109', '17.57.152.5', '93.184.215.14', '223.255.255.255'];
  for (const ip of pubblici) assert.equal(ipPubblico(ip), true, ip);
});

test('il limite esatto dei blocchi IPv4', () => {
  const confini = [
    ['0.255.255.255', false], ['1.0.0.0', true],
    ['9.255.255.255', true], ['10.0.0.0', false], ['10.255.255.255', false], ['11.0.0.0', true],
    ['100.63.255.255', true], ['100.64.0.0', false], ['100.127.255.255', false], ['100.128.0.0', true],
    ['126.255.255.255', true], ['127.0.0.0', false], ['128.0.0.0', true],
    ['169.253.255.255', true], ['169.254.0.0', false], ['169.254.255.255', false], ['169.255.0.0', true],
    ['172.15.255.255', true], ['172.16.0.0', false], ['172.31.255.255', false], ['172.32.0.0', true],
    ['191.255.255.255', true], ['192.0.0.0', false], ['192.0.0.255', false], ['192.0.1.0', true],
    ['192.0.2.0', false], ['192.0.2.255', false], ['192.0.3.0', true],
    ['192.167.255.255', true], ['192.168.0.0', false], ['192.168.255.255', false], ['192.169.0.0', true],
    ['198.17.255.255', true], ['198.18.0.0', false], ['198.19.255.255', false], ['198.20.0.0', true],
    ['198.51.99.255', true], ['198.51.100.0', false], ['198.51.101.0', true],
    ['203.0.112.255', true], ['203.0.113.0', false], ['203.0.114.0', true],
    ['223.255.255.255', true], ['224.0.0.0', false],
  ];
  for (const [ip, pubblico] of confini) assert.equal(ipPubblico(ip), pubblico, ip);
});

test('gli IPv6: solo 2000::/3, senza documentazione e riservati', () => {
  const interni = [
    '::', '::1', '0:0:0:0:0:0:0:1', 'fc00::1', 'fd12:3456:789a::1', 'fe80::1', 'febf:ffff::1', 'fec0::1', 'feff::1', 'ff02::1',
    'ff05::1:3', '2001:db8::1', '2001:db8:ffff:ffff:ffff:ffff:ffff:ffff', '100::1', '100::ffff:ffff:ffff:ffff', '3fff::1',
    '3fff:fff:ffff::1', '2001::1', '2001:0:4136:e378:8000:63bf:3fff:fdd2', '2001:1ff:ffff::1', '1fff:ffff:ffff:ffff:ffff:ffff:ffff:ffff',
    '4000::1', '64:ff9b:1::1', 'fe80::1%3', 'fe80::1%eth0', '[::1]', 'FE80::ABCD',
  ];
  for (const ip of interni) assert.equal(ipPubblico(ip), false, ip);
  const pubblici = [
    '2000::1', '2001:200::1', '2001:4860:4860::8888', '2606:4700:4700::1111', '2a00:1450:4002:402::200e', '2001:db7:ffff::1',
    '2001:db9::1', '3ffe::1', '3fff:1000::1', '3fff:ffff:ffff:ffff:ffff:ffff:ffff:ffff', '[2606:4700:4700::1111]',
  ];
  for (const ip of pubblici) assert.equal(ipPubblico(ip), true, ip);
});

test('un IPv4 dentro un IPv6 vale come quell\'IPv4: mappato, NAT64, 6to4; il vecchio «compatibile» mai', () => {
  const interni = [
    '::ffff:127.0.0.1', '::ffff:7f00:1', '0:0:0:0:0:ffff:7f00:1', '::FFFF:10.0.0.1', '::ffff:a9fe:a9fe', '::ffff:192.168.1.10',
    '::ffff:100.64.0.0', '64:ff9b::127.0.0.1', '64:ff9b::a00:5', '64:ff9b::169.254.169.254', '2002:7f00:1::1', '2002:c0a8:10a::1',
    '2002:a9fe:a9fe::', '::127.0.0.1', '::7f00:1', '::8.8.8.8',
  ];
  for (const ip of interni) assert.equal(ipPubblico(ip), false, ip);
  const pubblici = ['::ffff:8.8.8.8', '::ffff:808:808', '::ffff:100.63.255.255', '64:ff9b::8.8.8.8', '64:ff9b::101:101', '2002:808:808::1'];
  for (const ip of pubblici) assert.equal(ipPubblico(ip), true, ip);
});

test('quello che non è un IP non è un IP pubblico; gli IP scritti in modo strano si riconoscono', () => {
  for (const cosa of ['', 'ciao', 'imap.gmail.com', '999.1.1.1', '1.2.3.4.5', '::g', null, undefined, 42, {}]) assert.equal(ipPubblico(cosa), false, String(cosa));
  assert.equal(ipScritto('127.0.0.1'), '127.0.0.1');
  assert.equal(ipScritto('127.1'), '127.0.0.1');
  assert.equal(ipScritto('0x7f.0.0.1'), '127.0.0.1');
  assert.equal(ipScritto('2130706433'), '127.0.0.1');
  assert.equal(ipScritto('0177.0.0.1'), '127.0.0.1');
  assert.equal(ipScritto('[::1]'), '::1');
  assert.equal(ipScritto('::FFFF:7F00:1'), '::ffff:7f00:1');
  for (const nome of ['imap.gmail.com', 'calendar.google.com', 'cafe.face', 'mail.123', 'localhost', '', null]) assert.equal(ipScritto(nome), null, String(nome));
});

test('un nome si risolve una volta: passa solo se TUTTI i suoi indirizzi sono pubblici', async () => {
  const buono = dnsFinto('203.0.114.10', '2001:db9::10', '203.0.114.10');
  assert.deepEqual(await risolviPubblici('calendario.finto.example', { risolvi: buono.risolvi }), [
    { address: '203.0.114.10', family: 4 }, { address: '2001:db9::10', family: 6 },
  ]);
  assert.deepEqual(buono.domande, ['calendario.finto.example']);

  for (const indirizzi of [['10.0.0.5'], ['203.0.114.10', '192.168.1.1'], ['::1'], ['2001:db9::10', '::ffff:127.0.0.1'], ['non-un-ip']]) {
    await assert.rejects(() => risolviPubblici('imap.finto.example', { risolvi: dnsFinto(...indirizzi).risolvi }), (e) => e.code === CODICE_INTERNO && !e.message.includes('finto'), indirizzi.join(' '));
  }
  // nessun indirizzo: come un nome che non c'è; gli errori del DNS passano così come sono
  await assert.rejects(() => risolviPubblici('vuoto.finto.example', { risolvi: async () => [] }), { code: 'ENOTFOUND' });
  await assert.rejects(() => risolviPubblici('sparito.finto.example', { risolvi: async () => { throw Object.assign(new Error('getaddrinfo ENOTFOUND'), { code: 'ENOTFOUND' }); } }), { code: 'ENOTFOUND' });
  // un IP scritto non chiede niente al DNS
  const muto = dnsFinto();
  assert.deepEqual(await risolviPubblici('8.8.8.8', { risolvi: muto.risolvi }), [{ address: '8.8.8.8', family: 4 }]);
  await assert.rejects(() => risolviPubblici('127.1', { risolvi: muto.risolvi }), { code: CODICE_INTERNO });
  assert.deepEqual(muto.domande, []);
});

test('la lookup controllata dà alla connessione proprio gli indirizzi controllati, come li chiede Node', async () => {
  const dns = dnsFinto('203.0.114.10', '2001:db9::10');
  const lookup = lookupControllata({ risolvi: dns.risolvi });
  // Node ≥ 20 la chiama con `all: true` (prova IPv4 e IPv6), senza `autoSelectFamily` con l'indirizzo solo
  assert.deepEqual((await chiedi(lookup, 'calendario.finto.example', { all: true, hints: 0 })).indirizzo, [
    { address: '203.0.114.10', family: 4 }, { address: '2001:db9::10', family: 6 },
  ]);
  assert.deepEqual(await chiedi(lookup, 'calendario.finto.example', { hints: 0 }), { errore: null, indirizzo: '203.0.114.10', famiglia: 4 });
  assert.deepEqual(await chiedi(lookup, 'calendario.finto.example', { family: 6 }), { errore: null, indirizzo: '2001:db9::10', famiglia: 6 });
  assert.deepEqual(dns.domande, ['calendario.finto.example', 'calendario.finto.example', 'calendario.finto.example'], 'una domanda al DNS per ogni connessione');

  const interno = await chiedi(lookupControllata({ risolvi: dnsFinto('203.0.114.10', '169.254.169.254').risolvi }), 'calendario.finto.example', { all: true });
  assert.equal(interno.errore.code, CODICE_INTERNO);
  assert.equal(interno.indirizzo, undefined);

  // la lookup fissa risponde solo per il suo nome
  const fissa = lookupFissa('imap.finto.example', [{ address: '203.0.114.10', family: 4 }]);
  assert.equal((await chiedi(fissa, 'IMAP.finto.example.', { all: true })).indirizzo[0].address, '203.0.114.10');
  assert.equal((await chiedi(fissa, 'altro.finto.example', { all: true })).errore.code, 'ENOTFOUND');
  assert.equal((await chiedi(fissa, 'imap.finto.example', { family: 6 })).errore.code, 'ENOTFOUND');
});

/** Un server TCP su 127.0.0.1 che tiene il primo pezzo ricevuto (il saluto TLS) e chiude. */
async function ascoltatore(t) {
  const arrivati = [];
  const server = net.createServer((s) => {
    s.on('error', () => {});
    s.once('data', (pezzo) => {
      arrivati.push(pezzo);
      s.destroy();
    });
  });
  await new Promise((risolvi) => server.listen(0, '127.0.0.1', risolvi));
  t.after(() => new Promise((risolvi) => server.close(risolvi)));
  return { porta: server.address().port, arrivati };
}

test('in questa versione di Node tls.connect e https.request usano davvero la lookup che si passa', async (t) => {
  const qui = await ascoltatore(t);
  const nome = 'nome.finto.example';
  const domande = [];
  const fissa = lookupFissa(nome, [{ address: '127.0.0.1', family: 4 }]);
  const lookup = (host, opzioni, richiama) => {
    domande.push([host, Boolean(opzioni?.all)]);
    fissa(host, opzioni, richiama);
  };
  const finita = (emettitore) => new Promise((risolvi) => emettitore.on('error', risolvi));

  // con la scelta automatica fra IPv4 e IPv6 (di base) e senza
  for (const autoSelectFamily of [undefined, false]) {
    const socket = tls.connect({ host: nome, port: qui.porta, servername: nome, lookup, autoSelectFamily, rejectUnauthorized: true });
    const tentativi = [];
    socket.on('connectionAttempt', (ip, porta) => tentativi.push(`${ip}:${porta}`));
    await finita(socket);
    assert.deepEqual(tentativi, [`127.0.0.1:${qui.porta}`], 'la connessione va all\'indirizzo dato dalla lookup');
  }
  const richiesta = https.request(new URL(`https://${nome}:${qui.porta}/calendario.ics`), { method: 'GET', agent: false, lookup });
  richiesta.end();
  await finita(richiesta);

  assert.deepEqual(domande, [[nome, true], [nome, false], [nome, true]]);
  assert.equal(qui.arrivati.length, 3);
  for (const saluto of qui.arrivati) {
    assert.equal(saluto[0], 0x16, 'è l\'inizio di una connessione TLS');
    assert.ok(saluto.includes(nome), 'con il nome giusto per il certificato (SNI)');
  }
});
