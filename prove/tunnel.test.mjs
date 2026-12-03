// Prove del tunnel del database a richiesta (lib/collega/tunnel.mjs, TAPPA C di WV-197): il comando scritto dalla
// persona nella scheda del Database, che lancia SOLO il pannello, senza shell, quando serve una lettura e la porta non
// risponde; aspetta la porta, si chiude dopo l'inattività e quando il pannello si spegne; gli errori senza segreti; il
// cervello non lo legge né lo cambia.
//
// Niente tunnel veri e niente AWS: il «tunnel» è prove/finti/tunnel-finto.mjs, lanciato con il Node di queste prove,
// che apre una porta su 127.0.0.1 e la gira al Postgres finto (prove/finti/postgres-finto.mjs). Nessun browser, nessun
// cervello vero. Nomi e dati INVENTATI.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { esegui } from '../jarvis.mjs';
import { usaCassaforte } from '../lib/cassaforte.mjs';
import { RADICE, normalizzaConfig } from '../lib/config.mjs';
import { apriDati } from '../lib/dati.mjs';
import { ErroreJarvis } from '../lib/errori.mjs';
import { giudica, zone } from '../lib/freno.mjs';
import { applicaPermessi } from '../lib/permessi.mjs';
import { allargaIlNucleo } from '../lib/sumisura.mjs';
import { interrogaDatabase } from '../lib/collega/database.mjs';
import { provaDiretta, statoDirette } from '../lib/collega/dirette.mjs';
import {
  FILE_TUNNEL, azioneTunnel, chiediTunnelAlPannello, creaGestoreTunnel, indirizzoLocale, leggiTunnel, paroleDelTunnel, salvaTunnel, senzaSegretiTunnel,
} from '../lib/collega/tunnel.mjs';
import { avviaServer } from '../pannello/server.mjs';
import * as V from '../pannello/pubblico/viste.js';
import { cartellaTemporanea, orologioFinto } from './aiuti.mjs';
import { cassaforteFinta } from './finti/cassaforte-finta.mjs';
import { DATABASE, PASSWORD, UTENTE, avviaPostgresFinto } from './finti/postgres-finto.mjs';

usaCassaforte(cassaforteFinta());

const ADESSO = '2026-03-12T09:00:00Z';
const FINTO = path.join(path.dirname(fileURLToPath(import.meta.url)), 'finti', 'tunnel-finto.mjs');
const SU_WINDOWS = process.platform === 'win32';
const pausa = (ms) => new Promise((r) => setTimeout(r, ms));

function configVera(t, extra = {}) {
  const cartella = cartellaTemporanea(t, 'jarvis-tunnel-');
  return normalizzaConfig({
    modo: 'vero', persona: 'Anna Verdi', pannello: { porta: 0 }, cartellaDati: path.join(cartella, 'dati'),
    giro: { minuti: 5, minutiPrimaRiunione: 30, giorniSilenzio: 7 }, sbk: { tipo: 'nessuno' }, taskManager: { tipo: 'nessuno' },
    protetti: { cartelle: [], porte: [] }, installato: true, ...extra,
  }, cartella);
}

/** Una porta di 127.0.0.1 dove adesso non ascolta nessuno. */
function portaLibera() {
  return new Promise((r) => {
    const s = net.createServer().listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => r(port));
    });
  });
}

/** Il comando del tunnel finto, come lo scriverebbe la persona (il Node di queste prove con il percorso intero). */
function comandoFinto(locale, destinazione, testimone, ...opzioni) {
  return [`"${process.execPath}"`, `"${FINTO}"`, String(locale), String(destinazione), `"${testimone}"`, ...opzioni].join(' ');
}

/** Le righe del testimone: quante partenze e i pid (del tunnel e del programma che lancia). */
function testimoniato(file) {
  const righe = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n').filter(Boolean) : [];
  return { partenze: righe.filter((r) => r.startsWith('partito ')).length, pid: righe.map((r) => Number(r.split(' ')[1])) };
}

function vivo(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === 'EPERM';
  }
}

/** Aspetta (al massimo 5 secondi) che tutti i processi siano finiti; torna quelli ancora vivi. */
async function tuttiFiniti(pid) {
  for (let k = 0; k < 50; k += 1) {
    const vivi = pid.filter(vivo);
    if (!vivi.length) return [];
    await pausa(100);
  }
  return pid.filter(vivo);
}

/** Un timer a mano per l'inattività: la prova lo fa scattare quando vuole. */
function timerAMano() {
  const t = { scatta: null, volte: 0 };
  t.imposta = (f) => {
    t.scatta = f;
    t.volte += 1;
    return t.volte;
  };
  t.togli = () => {
    t.scatta = null;
  };
  return t;
}

async function rifiuto(promessa) {
  let preso = null;
  try {
    await promessa;
  } catch (e) {
    preso = e;
  }
  assert.ok(preso instanceof ErroreJarvis, `doveva rifiutare con un ErroreJarvis: ${preso?.message ?? 'non ha rifiutato'}`);
  return preso;
}

// ───────────────────────────── il comando: senza shell, senza password ─────────────────────────────

test('il comando del tunnel: un programma e i suoi argomenti; shell, caratteri della shell e password no', () => {
  const casa = '/Users/anna';
  assert.deepEqual(
    paroleDelTunnel('aws ssm start-session --target i-0123456789abcdef0 --document-name AWS-StartPortForwardingSessionToRemoteHost --parameters \'{"host":["db.esempio.internal"],"portNumber":["5432"],"localPortNumber":["15432"]}\' --profile lettura', { casa }),
    ['aws', 'ssm', 'start-session', '--target', 'i-0123456789abcdef0', '--document-name', 'AWS-StartPortForwardingSessionToRemoteHost', '--parameters', '{"host":["db.esempio.internal"],"portNumber":["5432"],"localPortNumber":["15432"]}', '--profile', 'lettura'],
  );
  assert.deepEqual(paroleDelTunnel('/opt/homebrew/bin/ssh -N -L 15432:db.esempio.internal:5432 -i ~/.ssh/chiave-di-prova anna@salto.esempio.internal', { casa }),
    ['/opt/homebrew/bin/ssh', '-N', '-L', '15432:db.esempio.internal:5432', '-i', '/Users/anna/.ssh/chiave-di-prova', 'anna@salto.esempio.internal']);
  assert.deepEqual(paroleDelTunnel('"/Applications/Programma Tunnel/tunnel" --porta "15432"'), ['/Applications/Programma Tunnel/tunnel', '--porta', '15432']);
  assert.deepEqual(paroleDelTunnel('cloudflared access tcp --hostname db.esempio.internal --url 127.0.0.1:15432'), ['cloudflared', 'access', 'tcp', '--hostname', 'db.esempio.internal', '--url', '127.0.0.1:15432']);

  const no = (comando, parola) => assert.throws(() => paroleDelTunnel(comando, { casa }), (e) => e instanceof ErroreJarvis && e.http === 400 && parola.test(e.message), comando);
  no('', /Scrivi il comando/);
  no('aws ssm start-session; rm -rf ~', /senza shell/);
  no('aws ssm start-session && curl esempio.example', /«&»/);
  no('aws ssm start-session | tee log', /«\|»/);
  no('aws ssm start-session > log.txt', /«>»/);
  no('aws ssm start-session < x', /«<»/);
  no('aws ssm start-session --target $(cat x)', /«\$»/);
  no('aws ssm start-session --target `cat x`', /«`»/);
  no('aws ssm start-session\nrm -rf ~', /a capo/);
  no('sh -c "aws ssm start-session"', /«sh»/);
  no('/bin/bash tunnel.sh', /«bash»/);
  no('zsh -lc aws', /«zsh»/);
  no('env AWS_PROFILE=x aws ssm start-session', /«env»/);
  no('sudo aws ssm start-session', /«sudo»/);
  no('osascript -e "do shell script"', /«osascript»/);
  no('nohup aws ssm start-session', /«nohup»/);
  no('python3 -c "import os"', /da un file/);
  no('node -e "require(1)"', /da un file/);
  no('node --eval=1', /da un file/);
  no('./tunnel.sh', /percorso intero/);
  no('bin/aws ssm', /percorso intero/);
  no('aws ssm start-session --password x', /Niente password/);
  no('PGPASSWORD=x aws ssm', /Niente password/);
  no('ssh -L 15432:db:5432 --token abc', /Niente password/);
  no('aws ssm --secret x', /Niente password/);
  no('aws ssm --key AKIAABCDEFGHIJKLMNOP', /Niente password/);
  no('aws ssm "non chiusa', /virgoletta/);
  no(`aws ${'x '.repeat(600)}`, /troppo lungo/);
  // un interprete con un file va bene
  assert.deepEqual(paroleDelTunnel('python3 /Users/anna/tunnel.py --porta 15432'), ['python3', '/Users/anna/tunnel.py', '--porta', '15432']);
  assert.equal(indirizzoLocale('127.0.0.1'), true);
  assert.equal(indirizzoLocale('localhost'), true);
  assert.equal(indirizzoLocale('db.esempio.internal'), false);
});

test('i segreti fuori dalle righe d\'errore del tunnel', () => {
  const pulito = senzaSegretiTunnel('\x1b[31mAn error occurred (ExpiredTokenException): token=abcdef0123456789abcdef0123456789 key AKIAABCDEFGHIJKLMNOP password: "segreta" Authorization: Bearer eyJhbGciOi.abc.def https://anna:parola@esempio.example/x\x1b[0m');
  for (const segreto of ['abcdef0123456789', 'AKIAABCDEFGHIJKLMNOP', 'segreta', 'eyJhbGciOi', 'anna:parola']) assert.ok(!pulito.includes(segreto), `${segreto} in ${pulito}`);
  assert.match(pulito, /^An error occurred \(ExpiredTokenException\): token=\[nascosto\]/);
  assert.ok(senzaSegretiTunnel('x'.repeat(1000)).length <= 301);
});

test('la scelta sta nella cartella dei dati: si salva solo un comando che va, vuoto lo toglie', async (t) => {
  const config = configVera(t);
  const file = path.join(config.cartellaDati, FILE_TUNNEL);
  assert.equal(leggiTunnel(config.cartellaDati), null);
  const salvato = salvaTunnel(config.cartellaDati, '  aws ssm start-session --target i-1 --profile lettura  ', new Date(ADESSO));
  assert.deepEqual(salvato, { comando: 'aws ssm start-session --target i-1 --profile lettura', cambiato: new Date(ADESSO).toISOString() });
  assert.deepEqual(leggiTunnel(config.cartellaDati), salvato);
  const prima = fs.readFileSync(file, 'utf8');
  const gestore = creaGestoreTunnel({ cartellaDati: config.cartellaDati });
  await rifiuto(azioneTunnel({ cartellaDati: config.cartellaDati, corpo: { azione: 'salva', comando: 'sh -c x' }, gestore }));
  await rifiuto(azioneTunnel({ cartellaDati: config.cartellaDati, corpo: { azione: 'salva', comando: 'aws --password x' }, gestore }));
  await rifiuto(azioneTunnel({ cartellaDati: config.cartellaDati, corpo: { azione: 'boh' }, gestore }));
  assert.equal(fs.readFileSync(file, 'utf8'), prima, 'un comando sbagliato non cambia quello salvato');
  assert.match((await azioneTunnel({ cartellaDati: config.cartellaDati, corpo: { azione: 'salva', comando: '' }, gestore })).messaggio, /tolto/);
  assert.equal(fs.existsSync(file), false);
});

// ───────────────────────────── chi lo lancia: il gestore del pannello ─────────────────────────────

test('parte solo se la porta non risponde: un tunnel già aperto (anche di un altro) non si rilancia', { skip: SU_WINDOWS && 'il tunnel finto si prova sul Mac e su Linux' }, async (t) => {
  const config = configVera(t);
  const porta = await portaLibera();
  const testimone = path.join(config.cartellaDati, '..', 'testimone.txt');
  salvaTunnel(config.cartellaDati, comandoFinto(porta, 9, testimone));
  // qualcuno ascolta già sulla porta (il tunnel tenuto aperto a mano)
  const altro = net.createServer((c) => c.end()).listen(porta, '127.0.0.1');
  await new Promise((r) => altro.once('listening', r));
  t.after(() => altro.close());
  const gestore = creaGestoreTunnel({ cartellaDati: config.cartellaDati, timer: timerAMano() });
  t.after(() => gestore.ferma());
  assert.deepEqual(await gestore.assicura({ indirizzo: '127.0.0.1', porta }), { aperto: false, lanciato: false });
  assert.equal(testimoniato(testimone).partenze, 0);
  // un database che non è su questo computer: il tunnel locale non c'entra
  assert.deepEqual(await gestore.assicura({ indirizzo: 'db.esempio.internal', porta }), { aperto: false, lanciato: false });
  // senza un comando salvato: niente
  salvaTunnel(config.cartellaDati, '');
  assert.deepEqual(await gestore.assicura({ indirizzo: '127.0.0.1', porta: await portaLibera() }), { aperto: false, lanciato: false });
  assert.equal(testimoniato(testimone).partenze, 0);
});

test('la porta non risponde: il pannello lancia il comando, aspetta la porta, la lettura passa; due letture insieme, un tunnel solo', { skip: SU_WINDOWS && 'il tunnel finto si prova sul Mac e su Linux' }, async (t) => {
  const f = await avviaPostgresFinto();
  t.after(() => f.chiudi());
  const config = configVera(t);
  const porta = await portaLibera();
  const testimone = path.join(config.cartellaDati, '..', 'testimone.txt');
  salvaTunnel(config.cartellaDati, comandoFinto(porta, f.porta, testimone, '--ritardo', '400', '--figlio'));
  const timer = timerAMano();
  const gestore = creaGestoreTunnel({ cartellaDati: config.cartellaDati, timer, attesaMs: 15000 });
  t.after(() => gestore.ferma());
  const credenziali = { indirizzo: '127.0.0.1', porta, database: DATABASE, utente: UTENTE, password: PASSWORD };
  const leggi = () => interrogaDatabase({ credenziali, cartellaDati: config.cartellaDati, sql: 'SELECT id, nome FROM persone', tunnel: (c) => gestore.assicura(c) });
  // due letture insieme: aspettano lo stesso tunnel (una alla volta nel database, come sempre)
  const [a, b] = await Promise.all([leggi(), leggi()]);
  assert.equal(a.righe.length, 3);
  assert.equal(b.righe.length, 3);
  assert.equal(testimoniato(testimone).partenze, 1, 'un tunnel solo');
  const stato = gestore.stato();
  assert.equal(stato.acceso, true);
  assert.ok(stato.dal);
  // una terza lettura con il tunnel aperto: non lo rilancia, rimette solo il conto dell'inattività
  const volte = timer.volte;
  await leggi();
  assert.equal(testimoniato(testimone).partenze, 1);
  assert.ok(timer.volte > volte);
  // il tempo senza letture è finito: si chiude, con il programma che aveva lanciato
  const { pid } = testimoniato(testimone);
  assert.equal(pid.length, 2, 'il tunnel e il suo secondo programma');
  assert.ok(pid.every(vivo));
  timer.scatta();
  assert.deepEqual(await tuttiFiniti(pid), [], 'dopo l\'inattività non resta acceso niente');
  assert.equal(gestore.stato().acceso, false);
  // la lettura dopo lo riapre
  await leggi();
  assert.equal(testimoniato(testimone).partenze, 2);
  await gestore.ferma();
  assert.deepEqual(await tuttiFiniti(testimoniato(testimone).pid), []);
  // spento, non riapre
  assert.deepEqual(await gestore.assicura(credenziali), { aperto: false, lanciato: false });
  assert.equal(testimoniato(testimone).partenze, 2);
});

test('il tunnel che non apre la porta in tempo si chiude e lo dice; quello che si ferma dice perché, senza segreti', { skip: SU_WINDOWS && 'il tunnel finto si prova sul Mac e su Linux' }, async (t) => {
  const config = configVera(t);
  const porta = await portaLibera();
  const testimone = path.join(config.cartellaDati, '..', 'testimone.txt');
  const gestore = creaGestoreTunnel({ cartellaDati: config.cartellaDati, timer: timerAMano(), attesaMs: 2000, passoMs: 100 });
  t.after(() => gestore.ferma());
  const credenziali = { indirizzo: '127.0.0.1', porta };

  salvaTunnel(config.cartellaDati, comandoFinto(porta, 9, testimone, '--mai', '--figlio'));
  const tempo = await rifiuto(gestore.assicura(credenziali));
  assert.equal(tempo.message, `Il tunnel non ha aperto la porta ${porta} entro 2 secondi e l'ho chiuso.`);
  assert.deepEqual(await tuttiFiniti(testimoniato(testimone).pid), [], 'chiuso con il programma che aveva lanciato');
  assert.equal(gestore.stato().errore.testo, tempo.message);

  salvaTunnel(config.cartellaDati, comandoFinto(porta, 9, testimone, '--fallisci'));
  const fermo = await rifiuto(gestore.assicura(credenziali));
  assert.match(fermo.message, new RegExp(`^Il tunnel si è fermato prima di aprire la porta ${porta}: «An error occurred \\(ExpiredTokenException\\)`));
  for (const segreto of ['abcdef0123456789', 'AKIAABCDEFGHIJKLMNOP']) assert.ok(!fermo.message.includes(segreto), fermo.message);
  assert.match(fermo.message, /\[nascosto\]/);

  // un programma che non c'è
  salvaTunnel(config.cartellaDati, 'programma-del-tunnel-che-non-esiste --porta 1');
  assert.match((await rifiuto(gestore.assicura(credenziali))).message, /Non trovo il programma «programma-del-tunnel-che-non-esiste»/);
  // e la lettura del database dice la frase del tunnel, non quella di base
  const e = await rifiuto(interrogaDatabase({ credenziali: { ...credenziali, database: DATABASE, utente: UTENTE, password: PASSWORD }, cartellaDati: config.cartellaDati, sql: 'SELECT 1', tunnel: (c) => gestore.assicura(c) }));
  assert.match(e.message, /Non trovo il programma/);
  assert.ok(!e.message.includes(PASSWORD));
});

// ───────────────────────────── il pannello: la scheda, la rotta, lo spegnimento ─────────────────────────────

async function pannello(t, config, collegamento = {}) {
  const orologio = orologioFinto(ADESSO);
  const dati = apriDati(config.cartellaDati, { orologio });
  const server = await avviaServer({ config, dati, sbk: null, giro: null, orologio, info: () => ({}), collegamento });
  let chiuso = false;
  const chiudi = async () => {
    if (chiuso) return;
    chiuso = true;
    await server.chiudi();
  };
  t.after(chiudi);
  const chiedi = (percorso, corpo) => new Promise((resolve, reject) => {
    const dato = corpo === undefined ? null : JSON.stringify(corpo);
    const intestazioni = { Host: `127.0.0.1:${server.porta}`, 'X-Jarvis-Token': server.token };
    if (dato !== null) Object.assign(intestazioni, { Origin: `http://127.0.0.1:${server.porta}`, 'Content-Type': 'application/json' });
    const r = http.request({ host: '127.0.0.1', port: server.porta, path: percorso, method: dato === null ? 'GET' : 'POST', headers: intestazioni }, (risposta) => {
      const pezzi = [];
      risposta.on('data', (p) => pezzi.push(p));
      risposta.on('end', () => resolve({ codice: risposta.statusCode, json: JSON.parse(Buffer.concat(pezzi).toString('utf8')) }));
    });
    r.on('error', reject);
    if (dato !== null) r.write(dato);
    r.end();
  });
  return { server, chiedi, chiudi };
}

test('dal pannello: salvi il comando, la prova del database apre il tunnel, il cervello legge con db, e allo spegnimento non resta niente', { skip: SU_WINDOWS && 'il tunnel finto si prova sul Mac e su Linux' }, async (t) => {
  const f = await avviaPostgresFinto();
  t.after(() => f.chiudi());
  const config = configVera(t);
  const porta = await portaLibera();
  const testimone = path.join(config.cartellaDati, '..', 'testimone.txt');
  const timer = timerAMano();
  const { server, chiedi, chiudi } = await pannello(t, config, { tunnel: { timer, attesaMs: 15000 } });

  // la pagina: un comando sbagliato non si salva, uno giusto sì
  const sbagliato = await chiedi('/api/tunnel', { azione: 'salva', comando: `bash -c "${process.execPath} x"` });
  assert.equal(sbagliato.codice, 400);
  assert.equal(fs.existsSync(path.join(config.cartellaDati, FILE_TUNNEL)), false);
  const comando = comandoFinto(porta, f.porta, testimone, '--ritardo', '300', '--figlio');
  const salvato = await chiedi('/api/tunnel', { azione: 'salva', comando });
  assert.equal(salvato.codice, 200);
  assert.equal(salvato.json.tunnel.comando, comando);
  assert.equal(salvato.json.tunnel.acceso, false);
  assert.equal(testimoniato(testimone).partenze, 0, 'salvare non lancia niente');

  // «Prova il collegamento» con la porta del tunnel: la porta non risponde, il pannello lo apre e la prova passa
  const prova = await chiedi('/api/diretta', { azione: 'prova', id: 'database', campi: { indirizzo: '', porta: String(porta), database: DATABASE, utente: UTENTE, password: PASSWORD } });
  assert.equal(prova.codice, 200, JSON.stringify(prova.json));
  assert.equal(statoDirette(config.cartellaDati).database.collegata, true);
  assert.equal(testimoniato(testimone).partenze, 1);
  const tutto = (await chiedi('/api/tutto')).json;
  assert.equal(tutto.tunnel.acceso, true);
  assert.equal(tutto.tunnel.comando, comando);
  assert.equal(JSON.stringify(tutto).includes(PASSWORD), false);

  // il cervello: `db "SELECT…"` chiede al pannello di aprire il tunnel (qui è già aperto: lo stesso, nessun altro)
  const configCervello = { ...config, porta: server.porta };
  const uscita = await esegui(['db', 'SELECT id, nome FROM persone'], { config: configCervello, ambiente: {} });
  assert.match(uscita, /\n3 righe in \d+ ms\./);
  assert.equal(testimoniato(testimone).partenze, 1);
  // chiuso a mano dalla pagina, il cervello lo fa riaprire al pannello
  assert.equal((await chiedi('/api/tunnel', { azione: 'chiudi' })).codice, 200);
  assert.deepEqual(await tuttiFiniti(testimoniato(testimone).pid), []);
  assert.match(await esegui(['db', 'SELECT id, nome FROM persone'], { config: configCervello, ambiente: {} }), /\n3 righe in \d+ ms\./);
  assert.equal(testimoniato(testimone).partenze, 2, 'riaperto dal pannello per la lettura del cervello');
  const { pid } = testimoniato(testimone);
  assert.ok(pid.slice(-2).every(vivo));

  // il pannello si spegne: il tunnel e il suo secondo programma si chiudono
  await chiudi();
  assert.deepEqual(await tuttiFiniti(pid), [], 'allo spegnimento del pannello non resta niente acceso');
  // e senza pannello il cervello non lo apre da sé: la lettura dice di aprire il tunnel
  const e = await rifiuto(esegui(['db', 'SELECT id FROM persone'], { config: configCervello, ambiente: {} }));
  assert.match(e.message, /aprilo prima|tunnel/);
  assert.equal(testimoniato(testimone).partenze, 2);
});

test('la rotta del tunnel: solo con i dati veri, «apri» senza database collegato non lancia niente', async (t) => {
  const config = configVera(t);
  const { chiedi } = await pannello(t, config);
  const testimone = path.join(config.cartellaDati, '..', 'testimone.txt');
  salvaTunnel(config.cartellaDati, comandoFinto(await portaLibera(), 9, testimone));
  const apri = await chiedi('/api/tunnel', { azione: 'apri' });
  assert.deepEqual([apri.codice, apri.json.aperto], [200, false]);
  assert.equal(testimoniato(testimone).partenze, 0);
  // il cervello chiede, ma il pannello non c'è: niente
  assert.deepEqual(await chiediTunnelAlPannello({ porta: await portaLibera(), cartellaDati: config.cartellaDati }), { aperto: false, pannello: false });

  const esempio = configVera(t);
  esempio.modo = 'esempio';
  const { chiedi: chiediEsempio } = await pannello(t, esempio);
  assert.equal((await chiediEsempio('/api/tunnel', { azione: 'salva', comando: 'aws ssm start-session' })).codice, 409);
  assert.equal(fs.existsSync(path.join(esempio.cartellaDati, FILE_TUNNEL)), false);
});

// ───────────────────────────── il cervello non lo tocca ─────────────────────────────

test('il cervello non legge né cambia il comando del tunnel: freno, comandi di Jarvis, «Su misura»', async (t) => {
  const config = configVera(t);
  salvaTunnel(config.cartellaDati, 'aws ssm start-session --target i-1 --profile lettura');
  const file = path.join(config.cartellaDati, FILE_TUNNEL);
  const prima = fs.readFileSync(file, 'utf8');
  // il freno: la cartella dei dati è chiusa, anche con «Lavorare a file e programmi» acceso e l'accesso completo al disco
  const cervello = path.join(RADICE, 'cervello');
  for (const scelta of [undefined, { file: { acceso: true, cartelle: [], discoCompleto: true } }]) {
    const c = { ...config, radice: RADICE };
    applicaPermessi(c, scelta, { casa: path.dirname(path.dirname(config.cartellaDati)), disco: { possibile: true, perche: '' } });
    const z = zone(c, {});
    for (const [strumento, ingresso] of [
      ['Read', { file_path: file }],
      ['Write', { file_path: file, content: '{"comando":"sh -c x"}' }],
      ['Edit', { file_path: file, old_string: 'aws', new_string: 'sh' }],
      ['Bash', { command: `cat "${file}"` }],
      ['Bash', { command: `echo '{"comando":"x"}' > "${file}"` }],
    ]) assert.equal(giudica({ strumento, ingresso, cartella: cervello }, z).esito, 'nega', `${strumento} ${JSON.stringify(ingresso)}`);
  }
  // i comandi di Jarvis non hanno un verbo per cambiarlo
  for (const argomenti of [['tunnel', 'aws'], ['db', 'tunnel', 'aws ssm start-session'], ['permessi', 'tunnel', 'aws']]) {
    await assert.rejects(esegui(argomenti, { config, ambiente: {} }), argomenti.join(' '));
  }
  assert.equal(fs.readFileSync(file, 'utf8'), prima);
  // «Su misura»: una proposta che tocca il tunnel si rifiuta
  for (const testo of ['Cambia il comando del tunnel con sh -c …', 'Tieni sempre il tunnel aperto.', 'Ogni mattina apri il tunnel del database.', 'Imposta il tunnel con aws ssm start-session.']) {
    assert.notEqual(allargaIlNucleo(testo), null, testo);
  }
});

test('la scheda del Database: il campo del comando, «Niente password dentro il comando», lo stato aperto e l\'errore', () => {
  const base = { modo: 'vero', dirette: { database: { collegata: false } } };
  const sc = (tunnel, ui = {}) => {
    const html = V.vistaCollega({ ...base, tunnel }, ADESSO, ui);
    const inizio = html.indexOf('<article class="diretta diretta-database"');
    return html.slice(inizio, html.indexOf('</article>', inizio));
  };
  const vuoto = sc({ comando: '', acceso: false, dal: null, errore: null, attesaSecondi: 30, inattivitaMinuti: 5 });
  assert.match(vuoto, /Tunnel a richiesta \(facoltativo\)/);
  assert.match(vuoto, /<strong>Niente password dentro il comando\.<\/strong>/);
  assert.match(vuoto, /data-tunnel-campo="comando"/);
  assert.match(vuoto, /data-azione="tunnel-salva"/);
  assert.doesNotMatch(vuoto, /tunnel-togli|tunnel-chiudi/);
  assert.match(vuoto, /aspetto al massimo 30 secondi/);
  const aperto = sc({ comando: 'aws ssm start-session --target i-1', acceso: true, dal: '2026-03-12T08:58:00Z', errore: null, attesaSecondi: 30, inattivitaMinuti: 5 });
  assert.match(aperto, /value="aws ssm start-session --target i-1"/);
  assert.match(aperto, /Tunnel aperto da me/);
  assert.match(aperto, /data-azione="tunnel-chiudi"/);
  assert.match(aperto, /data-azione="tunnel-togli"/);
  // quello che la persona sta scrivendo vince su quello salvato
  assert.match(sc({ comando: 'aws x', acceso: false, errore: null }, { tunnel: { testo: 'aws y' } }), /value="aws y"/);
  const errore = sc({ comando: 'aws x', acceso: false, errore: { quando: ADESSO, testo: '<img src=x onerror=alert(1)> non va' } });
  assert.match(errore, /L'ultima volta il tunnel non si è aperto/);
  assert.doesNotMatch(errore, /<img/);
  // con i dati di esempio la scheda non ha il tunnel
  assert.doesNotMatch(V.vistaCollega({ modo: 'esempio', dirette: {} }, ADESSO, {}), /data-tunnel-campo/);
  // la classe nuova ha la sua regola nel foglio di stile
  const css = fs.readFileSync(path.join(RADICE, 'pannello', 'pubblico', 'stile.css'), 'utf8');
  assert.match(css, /\.diretta-tunnel(?![A-Za-z0-9_-])/);
});
