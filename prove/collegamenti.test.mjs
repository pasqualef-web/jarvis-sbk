// Prove delle fonti a cui la persona si deve collegare (il riquadro in basso a sinistra) e degli stati veri dei task.
//
// I controlli sono letture innocue: qui si prova che dicano il giusto e, soprattutto, che non lascino mai uscire
// un valore (l'uscita di un comando, il contenuto di un file di chiavi). Nessuna prova chiama un servizio vero:
// i comandi sono piccoli script di Node, le chiavi sono finte e stanno in cartelle temporanee.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { controllaCollegamenti, leggiCollegamenti, provaCartella, provaChiave, provaComando, provaPorta, verificaFonte } from '../lib/collegamenti.mjs';
import { normalizzaConfig, RADICE, STATI_TASK } from '../lib/config.mjs';
import { apriDati } from '../lib/dati.mjs';
import { ErroreJarvis } from '../lib/errori.mjs';
import { importaStato, importaTask, leggiTaskFonti, statoDelTask } from '../lib/fonti.mjs';
import { creaGiro } from '../lib/giro.mjs';
import { unisciTask } from '../lib/task.mjs';
import { componiTutto } from '../pannello/server.mjs';
import { cartellaTemporanea, configDiProva, orologioFinto, sbkInMemoria } from './aiuti.mjs';

const NODE = process.execPath;
const SEGRETO = 'valore-segretissimo-di-prova-1234567890';

/** Dieci fonti come quelle di un PC di lavoro, con nomi e percorsi inventati. */
function elencoDiProva(cartella) {
  return [
    { id: 'task', nome: 'Task manager', tipo: 'cervello', voce: 'task', come: 'Nella sessione del cervello: /mcp e accedi al task manager.' },
    { id: 'calendario', nome: 'Calendario', tipo: 'cervello', voce: 'calendario', come: 'Nella sessione del cervello: /mcp e accedi al calendario.' },
    { id: 'posta', nome: 'Posta', tipo: 'cervello', voce: 'posta' },
    { id: 'chat', nome: 'Slack', tipo: 'cervello', voce: 'chat' },
    { id: 'codice', nome: 'GitHub', tipo: 'comando', comando: [NODE, '-e', 'process.exit(0)'], come: 'In un terminale: gh auth login' },
    { id: 'log', nome: 'CloudWatch (log AWS)', tipo: 'comando', comando: [NODE, '-e', 'process.exit(255)'], come: 'In un terminale: aws sso login' },
    { id: 'db', nome: 'Database di produzione (sola lettura)', tipo: 'porta', porta: 15999, come: 'Apri il tunnel verso il database.' },
    { id: 'analisi', nome: 'PostHog', tipo: 'chiave', file: path.join(cartella, 'chiavi.env'), variabile: 'ANALISI_API_KEY', come: 'Metti la chiave personale nel file delle chiavi.' },
    { id: 'registrazioni', nome: 'Clarity', tipo: 'chiave', file: path.join(cartella, 'chiavi.env'), variabile: 'REGISTRAZIONI_API_TOKEN' },
    { id: 'sbk', nome: 'SBK', tipo: 'sbk', come: 'Installa SBK e collega le sue sorgenti.' },
  ];
}

test('l\'elenco delle fonti viene dalla configurazione: forma controllata, e senza elenco il riquadro non c\'è', (t) => {
  const cartella = cartellaTemporanea(t);
  assert.deepEqual(normalizzaConfig({}, cartella).fonti.elenco, []);
  const config = normalizzaConfig({ fonti: { elenco: elencoDiProva(cartella) } }, cartella);
  assert.equal(config.fonti.elenco.length, 10);
  const senzaGuida = { avvia: null, serve: null, passi: [], pagina: null };
  assert.deepEqual(config.fonti.elenco[0], { id: 'task', nome: 'Task manager', tipo: 'cervello', come: 'Nella sessione del cervello: /mcp e accedi al task manager.', voce: 'task', ...senzaGuida });
  assert.equal(config.fonti.elenco[2].come, null);
  assert.deepEqual(config.fonti.elenco[6], { id: 'db', nome: 'Database di produzione (sola lettura)', tipo: 'porta', come: 'Apri il tunnel verso il database.', porta: 15999, ...senzaGuida });
  assert.equal(config.fonti.elenco[7].file, path.join(cartella, 'chiavi.env'));

  const sbagliate = [
    [{ id: 'Con Spazi', nome: 'x', tipo: 'sbk' }, /fonti\.elenco\[0\]\.id/],
    [{ id: 'x', nome: '', tipo: 'sbk' }, /fonti\.elenco\[0\]\.nome/],
    [{ id: 'x', nome: 'x', tipo: 'inventato' }, /fonti\.elenco\[0\]\.tipo/],
    [{ id: 'x', nome: 'x', tipo: 'comando', comando: [] }, /fonti\.elenco\[0\]\.comando/],
    [{ id: 'x', nome: 'x', tipo: 'comando', comando: 'gh auth status' }, /fonti\.elenco\[0\]\.comando/],
    [{ id: 'x', nome: 'x', tipo: 'cervello' }, /fonti\.elenco\[0\]\.voce/],
    [{ id: 'x', nome: 'x', tipo: 'porta', porta: 0 }, /fonti\.elenco\[0\]\.porta/],
    [{ id: 'x', nome: 'x', tipo: 'chiave', file: 'chiavi.env', variabile: 'NOME=valore' }, /il NOME di una variabile \(mai il suo valore\)/],
    [{ id: 'x', nome: 'x', tipo: 'fisso', stato: 'boh' }, /fonti\.elenco\[0\]\.stato/],
  ];
  for (const [fonte, schema] of sbagliate) {
    assert.throws(() => normalizzaConfig({ fonti: { elenco: [fonte] } }, cartella), (e) => e instanceof ErroreJarvis && schema.test(e.message), JSON.stringify(fonte));
  }
  assert.throws(() => normalizzaConfig({ fonti: { elenco: [{ id: 'x', nome: 'x', tipo: 'sbk' }, { id: 'x', nome: 'y', tipo: 'sbk' }] } }, cartella), /diverso dagli altri/);
  assert.throws(() => normalizzaConfig({ fonti: { elenco: 'no' } }, cartella), /fonti\.elenco/);
  assert.throws(() => normalizzaConfig({ fonti: { elenco: Array.from({ length: 31 }, (_, i) => ({ id: `f${i}`, nome: 'x', tipo: 'sbk' })) } }, cartella), /al massimo 30/);
});

test('le porte di un altro assistente e la nostra non si controllano, e le chiavi non si leggono dalle cartelle protette', (t) => {
  const cartella = cartellaTemporanea(t);
  const con = (fonte, extra = {}) => () => normalizzaConfig({ ...extra, fonti: { elenco: [{ id: 'x', nome: 'x', ...fonte }] } }, cartella);
  // per guardare se una porta è occupata si prova a occuparla: su quella riservata non si fa mai
  assert.throws(con({ tipo: 'porta', porta: 4977 }), /non si controlla/);
  assert.throws(con({ tipo: 'porta', porta: 5999 }, { protetti: { porte: [5999] } }), /non si controlla/);
  assert.throws(con({ tipo: 'porta', porta: 4990 }), /non si controlla/, 'nemmeno quella del pannello');
  assert.throws(con({ tipo: 'chiave', file: 'altro-assistente/segreti/chiavi.env', variabile: 'X' }, { protetti: { cartelle: ['altro-assistente'] } }), /cartella protetta/);
});

test('i soldi restano fuori: pagamenti, banche e account pubblicitari non stanno fra le fonti', (t) => {
  const cartella = cartellaTemporanea(t);
  const vietate = [
    { id: 'stripe', nome: 'Pagamenti', tipo: 'sbk' },
    { id: 'incassi', nome: 'Stripe', tipo: 'fisso', stato: 'collegata' },
    { id: 'annunci', nome: 'Meta Ads', tipo: 'sbk' },
    { id: 'annunci', nome: 'Account pubblicitari', tipo: 'sbk' },
    { id: 'conto', nome: 'La banca', tipo: 'sbk' },
    { id: 'x', nome: 'Innocuo', tipo: 'comando', comando: ['stripe', 'status'] },
    { id: 'x', nome: 'Innocuo', tipo: 'comando', comando: ['curl', 'https://api.esempio.example/v1/payments'] },
    { id: 'x', nome: 'Innocuo', tipo: 'chiave', file: 'chiavi.env', variabile: 'STRIPE_SECRET_KEY' },
    { id: 'x', nome: 'Innocuo', tipo: 'chiave', file: 'adspower/chiavi.env', variabile: 'CHIAVE' },
    { id: 'x', nome: 'Innocuo', tipo: 'cervello', voce: 'google ads' },
  ];
  for (const fonte of vietate) {
    assert.throws(() => normalizzaConfig({ fonti: { elenco: [fonte] } }, cartella), (e) => e instanceof ErroreJarvis && /pagamenti, banche e account pubblicitari non stanno fra le fonti/.test(e.message), JSON.stringify(fonte));
  }
  // parole che contengono «ad» o «ads» per caso non c'entrano
  const innocue = [{ id: 'log', nome: 'CloudWatch (log AWS)', tipo: 'comando', comando: ['aws', 'sts', 'get-caller-identity', '--profile', 'adriatico'] }, { id: 'caricamenti', nome: 'Uploads e downloads', tipo: 'sbk' }];
  assert.equal(normalizzaConfig({ fonti: { elenco: innocue } }, cartella).fonti.elenco.length, 2);
});

test('il controllo con un comando guarda solo il codice d\'uscita: quello che il comando stampa non esce mai', async () => {
  const chiacchierone = `process.stdout.write('${SEGRETO}'); process.stderr.write('${SEGRETO}'); process.exit(Number(process.argv[1]))`;
  const ok = await provaComando([NODE, '-e', chiacchierone, '0']);
  assert.deepEqual(ok, { stato: 'collegata', dettaglio: null });
  const no = await provaComando([NODE, '-e', chiacchierone, '1']);
  assert.equal(no.stato, 'da-collegare');
  assert.match(no.dettaglio, /collegamento assente o scaduto/);
  const manca = await provaComando(['programma-che-non-esiste-xyz', 'auth', 'status']);
  assert.deepEqual(manca, { stato: 'da-collegare', dettaglio: 'Su questo computer non trovo il programma «programma-che-non-esiste-xyz».' });
  const lento = await provaComando([NODE, '-e', 'setTimeout(() => {}, 20000)'], { tempoMs: 400 });
  assert.equal(lento.stato, 'errore');
  assert.match(lento.dettaglio, /non ha risposto/);
  for (const esito of [ok, no, manca, lento]) assert.equal(JSON.stringify(esito).includes(SEGRETO), false);
  // niente shell: un argomento con simboli resta un argomento
  const marca = path.join(RADICE, 'prove', `non-deve-nascere-${process.pid}.txt`);
  await provaComando([NODE, '-e', 'process.exit(0)', `; echo x > "${marca}"`, '&&', 'echo', '$(whoami)']);
  assert.equal(fs.existsSync(marca), false);
});

test('il controllo di una porta guarda se qualcuno ascolta su questo computer, senza collegarsi a niente', async (t) => {
  const server = net.createServer((presa) => {
    server.collegati = (server.collegati ?? 0) + 1;
    presa.destroy();
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const porta = server.address().port;
  assert.deepEqual(await provaPorta(porta), { stato: 'collegata', dettaglio: null });
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.equal(server.collegati ?? 0, 0, 'nessuno si è collegato al servizio: si è solo guardato se la porta è occupata');

  await new Promise((resolve) => server.close(resolve));
  const libera = await provaPorta(porta);
  assert.equal(libera.stato, 'da-collegare');
  assert.match(libera.dettaglio, new RegExp(`Sulla porta ${porta} di questo computer non ascolta nessuno`));
  // se non si riesce a capirlo lo si dice, non si inventa
  assert.equal((await provaPorta(1, { prova: async () => 'non-so' })).stato, 'errore');
});

test('il controllo di una chiave dice solo se c\'è: il valore non esce dalla funzione', (t) => {
  const cartella = cartellaTemporanea(t);
  const file = path.join(cartella, 'chiavi.env');
  fs.writeFileSync(file, [`# ANALISI_COMMENTATA=${SEGRETO}`, `ANALISI_API_KEY=${SEGRETO}`, `export REGISTRAZIONI_API_TOKEN="${SEGRETO}"`, 'VUOTA=', 'VUOTA_CON_VIRGOLETTE=""', `  CON_SPAZI = ${SEGRETO}`, ''].join('\r\n'));
  for (const nome of ['ANALISI_API_KEY', 'REGISTRAZIONI_API_TOKEN', 'CON_SPAZI']) {
    const esito = provaChiave(file, nome);
    assert.deepEqual(esito, { stato: 'collegata', dettaglio: 'Chiave presente (non provata).' }, nome);
  }
  for (const nome of ['VUOTA', 'VUOTA_CON_VIRGOLETTE', 'NON_CE', 'ANALISI_COMMENTATA', 'ANALISI_API']) {
    const esito = provaChiave(file, nome);
    assert.deepEqual(esito, { stato: 'da-collegare', dettaglio: `Nel file delle chiavi manca «${nome}».` }, nome);
  }
  assert.deepEqual(provaChiave(path.join(cartella, 'non-esiste.env'), 'X'), { stato: 'da-collegare', dettaglio: 'Non trovo il file delle chiavi.' });
  assert.equal(provaChiave(cartella, 'X').stato, 'errore', 'una cartella non è un file di chiavi');
});

test('lo stato di tutte le fonti: collegata, da collegare, errore, e quando è stata letta l\'ultima volta', async (t) => {
  const cartella = cartellaTemporanea(t);
  fs.writeFileSync(path.join(cartella, 'chiavi.env'), `ANALISI_API_KEY=${SEGRETO}\n`);
  const config = configDiProva(cartella, { fonti: { minuti: 15, elenco: elencoDiProva(cartella) } });
  const orologio = orologioFinto();
  const dati = apriDati(config.cartellaDati, { orologio });

  // prima di ogni controllo: tutto in attesa, niente inventato
  let voci = leggiCollegamenti({ config, dati }).voci;
  assert.deepEqual(voci.map((v) => v.stato), Array(10).fill('in-attesa'));
  assert.deepEqual(Object.keys(voci[0]), ['id', 'nome', 'stato', 'letta', 'dettaglio', 'come', 'tipo', 'serve', 'passi', 'avvia', 'pagina', 'verifica']);

  const lanciati = [];
  const prove = {
    comando: async (comando) => {
      lanciati.push(comando.at(-1));
      return comando.at(-1) === 'process.exit(0)' ? { stato: 'collegata', dettaglio: null } : { stato: 'da-collegare', dettaglio: 'Il controllo non è passato.' };
    },
    porta: async () => ({ stato: 'da-collegare', dettaglio: 'Sulla porta 15999 di questo computer non ascolta nessuno.' }),
  };
  assert.deepEqual(await controllaCollegamenti({ config, dati, adesso: orologio(), prove }), { controllate: 5 });
  // il cervello ha letto: task e calendario bene, la posta no, della chat non dice niente
  importaStato(dati, { fonti: [{ nome: 'Task', esito: 'ok' }, { nome: 'calendario', esito: 'ok' }, { nome: 'posta', esito: 'errore', dettaglio: 'il connettore ha risposto 401' }] }, orologio());
  dati.salvaStato({ giro: { fine: orologio().toISOString(), esito: 'ok' }, sbk: { ok: true } });

  const tutto = leggiCollegamenti({ config, dati });
  const ora = orologio().toISOString();
  assert.equal(tutto.controllato, ora);
  assert.deepEqual(tutto.voci.map((v) => [v.id, v.stato, v.letta]), [
    ['task', 'collegata', ora], ['calendario', 'collegata', ora], ['posta', 'errore', null], ['chat', 'in-attesa', null],
    ['codice', 'collegata', ora], ['log', 'da-collegare', null], ['db', 'da-collegare', null],
    ['analisi', 'collegata', ora], ['registrazioni', 'da-collegare', null], ['sbk', 'collegata', ora],
  ]);
  const per = Object.fromEntries(tutto.voci.map((v) => [v.id, v]));
  assert.equal(per.posta.dettaglio, 'il connettore ha risposto 401');
  assert.equal(per.log.come, 'In un terminale: aws sso login');
  assert.equal(per.registrazioni.dettaglio, 'Nel file delle chiavi manca «REGISTRAZIONI_API_TOKEN».');
  assert.equal(per.sbk.dettaglio, 'È il sostituto di prova, non SBK vero.');
  assert.equal(JSON.stringify(tutto).includes(SEGRETO), false);
  assert.equal(fs.readFileSync(path.join(dati.cartella, 'collegamenti.json'), 'utf8').includes(SEGRETO), false, 'nemmeno nel file salvato');

  // i comandi non si rilanciano a ogni giro: al massimo ogni `fonti.minuti`; porte e chiavi sì
  orologio.avanti(5);
  assert.deepEqual(await controllaCollegamenti({ config, dati, adesso: orologio(), prove }), { controllate: 3 });
  assert.equal(lanciati.length, 2);
  // fuori dall'orario di lavoro i comandi non si rilanciano proprio
  orologio.avanti(60);
  assert.deepEqual(await controllaCollegamenti({ config, dati, adesso: orologio(), leggeri: true, prove }), { controllate: 3 });
  assert.equal(lanciati.length, 2);

  // una fonte che cade: lo stato cambia, ma resta scritto quando era stata letta l'ultima volta
  prove.comando = async () => ({ stato: 'errore', dettaglio: 'Il controllo non ha risposto in 15 secondi.' });
  await controllaCollegamenti({ config, dati, adesso: orologio(), prove });
  const dopo = Object.fromEntries(leggiCollegamenti({ config, dati }).voci.map((v) => [v.id, v]));
  assert.deepEqual([dopo.codice.stato, dopo.codice.letta, dopo.codice.dettaglio], ['errore', ora, 'Il controllo non ha risposto in 15 secondi.']);
  // SBK che smette di rispondere, e SBK non collegato
  dati.salvaStato({ giro: { fine: orologio().toISOString() }, sbk: { ok: false, errore: 'SBK non risponde: tempo scaduto.' } });
  assert.deepEqual(leggiCollegamenti({ config, dati }).voci.at(-1).stato, 'errore');
  const senza = normalizzaConfig({ modo: 'vero', sbk: { tipo: 'nessuno' }, taskManager: { tipo: 'fonti' }, cartellaDati: 'dati', fonti: { elenco: elencoDiProva(cartella) } }, cartella);
  assert.deepEqual([leggiCollegamenti({ config: senza, dati }).voci.at(-1).stato, leggiCollegamenti({ config: senza, dati }).voci.at(-1).dettaglio], ['da-collegare', 'SBK non è collegato a questo pannello.']);
  // un controllo che risponde una cosa strana conta come errore, non come collegata
  prove.porta = async () => ({ stato: 'tutto-bene', dettaglio: 42 });
  await controllaCollegamenti({ config, dati, adesso: orologio(), prove });
  assert.deepEqual([leggiCollegamenti({ config, dati }).voci[6].stato, leggiCollegamenti({ config, dati }).voci[6].dettaglio], ['errore', null]);
});

test('il collegamento guidato nella configurazione: avvia, serve, passi e pagina, controllati', (t) => {
  const cartella = cartellaTemporanea(t);
  const con = (fonte, extra = {}) => normalizzaConfig({ ...extra, fonti: { elenco: [{ id: 'x', nome: 'GitHub', tipo: 'comando', comando: ['gh', 'auth', 'status'], ...fonte }] } }, cartella).fonti.elenco[0];
  const buona = con({
    avvia: ['gh', 'auth', 'login', '--web'],
    serve: 'Le tue PR.',
    passi: ['Primo passo.', 'Secondo passo.'],
    pagina: 'https://servizio.esempio.example/chiavi',
  });
  assert.deepEqual([buona.avvia, buona.serve, buona.passi, buona.pagina], [['gh', 'auth', 'login', '--web'], 'Le tue PR.', ['Primo passo.', 'Secondo passo.'], 'https://servizio.esempio.example/chiavi']);
  // percorsi e profili vanno bene; il programma può avere spazi nel percorso
  assert.deepEqual(con({ avvia: ['C:/Program Files/Amazon/AWSCLIV2/aws.exe', 'sso', 'login', '--profile', 'mio-profilo'] }).avvia.length, 5);

  const sbagliate = [
    [{ avvia: [] }, /avvia/],
    [{ avvia: 'gh auth login' }, /avvia/],
    [{ avvia: ['gh', 'auth login'] }, /avvia.*senza spazi/],
    [{ avvia: ['gh', 'auth', '&', 'calc'] }, /avvia/],
    [{ avvia: ['gh', 'auth', 'login"'] }, /avvia/],
    [{ avvia: ['gh', '$(whoami)'] }, /avvia/],
    [{ avvia: ['gh', 'a|b'] }, /avvia/],
    [{ avvia: ['gh', '%PATH%'] }, /avvia/],
    [{ avvia: ['gh&calc', 'auth'] }, /avvia/],
    [{ avvia: ['gh', 'auth\nlogin'] }, /avvia/],
    [{ passi: 'un passo' }, /passi/],
    [{ passi: Array(9).fill('passo') }, /al massimo 8/],
    [{ passi: [''] }, /passi\[0\]/],
    [{ serve: '' }, /serve/],
    [{ pagina: 'http://servizio.esempio.example' }, /https/],
    [{ pagina: 'javascript:alert(1)' }, /https/],
    [{ pagina: 'https://utente:password@servizio.esempio.example' }, /senza nome utente né password/],
    [{ pagina: 'non è un indirizzo' }, /https/],
  ];
  for (const [fonte, schema] of sbagliate) {
    assert.throws(() => con(fonte), (e) => e instanceof ErroreJarvis && schema.test(e.message), JSON.stringify(fonte));
  }
  // i soldi restano fuori anche dal comando di collegamento e dalla pagina
  assert.throws(() => con({ avvia: ['stripe', 'login'] }), /pagamenti, banche e account pubblicitari/);
  assert.throws(() => con({ pagina: 'https://dashboard.stripe.com/apikeys' }), /pagamenti, banche e account pubblicitari/);
});

test('una cartella: c\'è o non c\'è, senza leggere cosa contiene; una cartella protetta non si guarda', (t) => {
  const cartella = cartellaTemporanea(t);
  const appunti = path.join(cartella, 'Riunioni');
  fs.mkdirSync(appunti);
  fs.writeFileSync(path.join(appunti, 'appunti.txt'), SEGRETO);
  assert.deepEqual(provaCartella(appunti), { stato: 'collegata', dettaglio: null });
  assert.equal(provaCartella(path.join(cartella, 'non-c-e')).stato, 'da-collegare');
  assert.equal(provaCartella(path.join(appunti, 'appunti.txt')).stato, 'errore');

  const config = normalizzaConfig({ fonti: { elenco: [{ id: 'riunioni', nome: 'Appunti delle riunioni', tipo: 'cartella', cartella: 'Riunioni' }] } }, cartella);
  assert.equal(config.fonti.elenco[0].cartella, appunti);
  assert.throws(() => normalizzaConfig({ fonti: { elenco: [{ id: 'x', nome: 'x', tipo: 'cartella' }] } }, cartella), /fonti\.elenco\[0\]\.cartella/);
  const protetti = { protetti: { cartelle: ['altro-assistente/segreti'] } };
  assert.throws(() => normalizzaConfig({ ...protetti, fonti: { elenco: [{ id: 'x', nome: 'x', tipo: 'cartella', cartella: 'altro-assistente/segreti/dentro' }] } }, cartella), /cartella protetta/);
  assert.throws(() => normalizzaConfig({ ...protetti, fonti: { elenco: [{ id: 'x', nome: 'x', tipo: 'cartella', cartella: 'altro-assistente' }] } }, cartella), /cartella protetta/, 'nemmeno una che ne contiene una');
});

test('«Verifica adesso» rifà subito il controllo di una fonte, anche se è fresco, e lo salva accanto agli altri', async (t) => {
  const cartella = cartellaTemporanea(t);
  const config = configDiProva(cartella, { fonti: { minuti: 15, elenco: elencoDiProva(cartella) } });
  const orologio = orologioFinto();
  const dati = apriDati(config.cartellaDati, { orologio });
  const lanciati = [];
  let risposta = { stato: 'da-collegare', dettaglio: 'Il controllo non è passato.' };
  const prove = { comando: async (comando) => (lanciati.push(comando.at(-1)), risposta), porta: async () => ({ stato: 'collegata', dettaglio: null }) };
  await controllaCollegamenti({ config, dati, adesso: orologio(), prove });
  assert.equal(lanciati.length, 2);
  const codice = config.fonti.elenco.find((f) => f.id === 'codice');

  // la persona si è appena collegata: il controllo è fresco, ma «Verifica adesso» lo rifà lo stesso
  orologio.avanti(1);
  risposta = { stato: 'collegata', dettaglio: null };
  assert.deepEqual(await verificaFonte({ dati, fonte: codice, adesso: orologio(), prove }), { stato: 'collegata', dettaglio: null });
  assert.equal(lanciati.length, 3);
  const per = Object.fromEntries(leggiCollegamenti({ config, dati }).voci.map((v) => [v.id, v]));
  assert.deepEqual([per.codice.stato, per.codice.letta], ['collegata', orologio().toISOString()]);
  assert.equal(per.db.stato, 'collegata', 'le altre restano com\'erano');
  // e il giro subito dopo non rilancia niente: i controlli dei comandi sono freschi
  await controllaCollegamenti({ config, dati, adesso: orologio(), prove });
  assert.equal(lanciati.length, 3);
  assert.equal(leggiCollegamenti({ config, dati }).voci.find((v) => v.id === 'codice').stato, 'collegata');
  // le fonti che non si controllano da qui non passano da questa funzione
  await assert.rejects(() => verificaFonte({ dati, fonte: config.fonti.elenco[0], prove }), /non si controlla da qui/);

  // un giro lento (la rete che non risponde) e intanto «Verifica adesso»: alla fine resta il controllo più nuovo
  orologio.avanti(30);
  let sblocca;
  const lento = { ...prove, comando: (comando) => (comando.at(-1) === 'process.exit(0)' ? new Promise((resolve) => { sblocca = resolve; }) : prove.comando(comando)) };
  const giro = controllaCollegamenti({ config, dati, adesso: orologio(), prove: lento });
  await new Promise((resolve) => setTimeout(resolve, 20));
  orologio.avanti(1);
  risposta = { stato: 'collegata', dettaglio: null };
  await verificaFonte({ dati, fonte: codice, adesso: orologio(), prove });
  sblocca({ stato: 'da-collegare', dettaglio: 'Il controllo non ha risposto in 15 secondi.' });
  await giro;
  assert.deepEqual(leggiCollegamenti({ config, dati }).voci.find((v) => v.id === 'codice').stato, 'collegata');
});

test('la guida di ogni fonte: i passi di base per tipo, oppure quelli della configurazione, e cosa fa la verifica', (t) => {
  const cartella = cartellaTemporanea(t);
  const elenco = [
    { id: 'gh', nome: 'GitHub', tipo: 'comando', comando: ['gh', 'auth', 'status'], avvia: ['gh', 'auth', 'login', '--web'], serve: 'Le tue PR.' },
    { id: 'log', nome: 'Log', tipo: 'comando', comando: ['aws', 'sts', 'get-caller-identity'], come: 'In un terminale: aws sso login' },
    { id: 'posta', nome: 'Posta', tipo: 'cervello', voce: 'posta' },
    { id: 'chiave', nome: 'Analisi', tipo: 'chiave', file: 'chiavi.env', variabile: 'ANALISI_API_KEY', pagina: 'https://servizio.esempio.example/chiavi' },
    { id: 'riunioni', nome: 'Riunioni', tipo: 'cartella', cartella: 'Riunioni', passi: ['Esporta gli appunti nella cartella Riunioni.'] },
    { id: 'db', nome: 'Database', tipo: 'porta', porta: 15999, avvia: ['tunnel', '--porta', '15999'] },
  ];
  const config = configDiProva(cartella, { fonti: { elenco } });
  const dati = apriDati(config.cartellaDati);
  const per = Object.fromEntries(leggiCollegamenti({ config, dati }).voci.map((v) => [v.id, v]));

  assert.equal(per.gh.avvia, 'gh auth login --web');
  assert.equal(per.gh.serve, 'Le tue PR.');
  assert.match(per.gh.passi[0], /Avvia il collegamento.*gh auth login --web/);
  assert.match(per.gh.passi[1], /Jarvis non li vede/);
  assert.match(per.gh.verifica, /gh auth status.*la sua uscita non si legge/);
  assert.deepEqual(per.log.passi, ['In un terminale: aws sso login', 'Torna qui e premi «Verifica adesso».']);
  assert.equal(per.log.avvia, null);
  assert.match(per.posta.passi[0], /\/mcp/);
  assert.match(per.posta.verifica, /rileggerle/);
  assert.match(per.chiave.passi[0], /Apri la pagina/);
  assert.match(per.chiave.passi[1], /ANALISI_API_KEY=…/);
  assert.equal(per.chiave.pagina, 'https://servizio.esempio.example/chiavi');
  assert.match(per.chiave.verifica, /non si legge e non si prova/);
  assert.deepEqual(per.riunioni.passi, ['Esporta gli appunti nella cartella Riunioni.']);
  assert.match(per.db.passi[0], /Lasciala aperta/);
  // nella guida non c'è niente di nessuno: solo quello che c'è nella configurazione della persona
  assert.equal(JSON.stringify(per).includes('wevion'), false);
});

test('nel giro e nel pannello: il passo c\'è solo se la configurazione elenca delle fonti', async (t) => {
  const cartella = cartellaTemporanea(t);
  const orologio = orologioFinto();
  const senza = configDiProva(cartella);
  const datiSenza = apriDati(senza.cartellaDati, { orologio });
  const giroSenza = await creaGiro({ config: senza, dati: datiSenza, sbk: sbkInMemoria(orologio), orologio }).gira();
  assert.equal(giroSenza.passi.some((p) => p.nome === 'fonti collegate'), false);
  assert.equal(componiTutto({ config: senza, dati: datiSenza, orologio }).collegamenti, null);

  const altra = cartellaTemporanea(t);
  const con = configDiProva(altra, {
    fonti: { elenco: [{ id: 'codice', nome: 'GitHub', tipo: 'comando', comando: ['gh', 'auth', 'status'], come: 'gh auth login' }, { id: 'sbk', nome: 'SBK', tipo: 'sbk' }, { id: 'esempio', nome: 'Una fonte di esempio', tipo: 'fisso', stato: 'da-collegare', come: 'È solo un esempio.' }] },
  });
  const dati = apriDati(con.cartellaDati, { orologio });
  const visti = [];
  const giro = creaGiro({ config: con, dati, sbk: sbkInMemoria(orologio), orologio, lettori: { collegamenti: { comando: async (comando) => (visti.push(comando.join(' ')), { stato: 'collegata', dettaglio: null }) } } });
  const esito = await giro.gira();
  assert.deepEqual(esito.passi.find((p) => p.nome === 'fonti collegate')?.esito, 'ok');
  assert.deepEqual(visti, ['gh auth status']);
  const tutto = componiTutto({ config: con, dati, orologio });
  assert.deepEqual(tutto.collegamenti.voci.map((v) => [v.id, v.stato, v.come]), [['codice', 'collegata', 'gh auth login'], ['sbk', 'collegata', null], ['esempio', 'da-collegare', 'È solo un esempio.']]);
  // un controllo che si rompe non ferma il giro: resta l'errore nel passo
  const rotto = creaGiro({ config: con, dati: apriDati(path.join(altra, 'altri-dati'), { orologio }), sbk: sbkInMemoria(orologio), orologio, lettori: { collegamenti: { comando: async () => { throw new Error('boom'); } } } });
  const esitoRotto = await rotto.gira();
  assert.equal(esitoRotto.passi.find((p) => p.nome === 'fonti collegate').esito, 'errore');
  assert.equal(esitoRotto.passi.find((p) => p.nome === 'elenco dei task').esito, 'ok');
});

test('lo stato vero di un task: si traduce dallo stato scritto nel task manager, secondo la configurazione', (t) => {
  assert.deepEqual(STATI_TASK, ['da fare', 'in corso', 'aspetta te', 'in attesa', 'fatto']);
  const cartella = cartellaTemporanea(t);
  const config = normalizzaConfig({ fonti: { statiTask: { Doing: 'in corso', ' Waiting ': 'in attesa', Prod: 'in attesa', 'To do': 'da fare', 'Prod/Review': 'aspetta te', 'STAGE  /  Testing & debug': 'in corso', Rilasciato: 'fatto' } } }, cartella);
  const stati = config.fonti.statiTask;
  assert.deepEqual(stati, { doing: 'in corso', waiting: 'in attesa', prod: 'in attesa', 'to do': 'da fare', 'prod / review': 'aspetta te', 'stage / testing & debug': 'in corso', rilasciato: 'fatto' });
  assert.throws(() => normalizzaConfig({ fonti: { statiTask: { Doing: 'boh' } } }, cartella), /fonti\.statiTask/);
  assert.throws(() => normalizzaConfig({ fonti: { statiTask: [] } }, cartella), /fonti\.statiTask/);

  // la traduzione vince su quello che dice chi ha letto: è così che i task smettono di essere tutti «in corso»
  assert.equal(statoDelTask({ stato: 'in corso', statoFonte: 'Waiting', fase: 'Integrazione' }, stati), 'in attesa');
  assert.equal(statoDelTask({ stato: 'in corso', statoFonte: 'DOING', fase: 'Sviluppo' }, stati), 'in corso');
  assert.equal(statoDelTask({ stato: 'in corso', statoFonte: 'To do', fase: null }, stati), 'da fare');
  // «stato / fase» è più preciso del solo stato
  assert.equal(statoDelTask({ stato: 'in corso', statoFonte: 'Prod', fase: 'Review' }, stati), 'aspetta te');
  assert.equal(statoDelTask({ stato: 'in corso', statoFonte: 'Prod', fase: 'Testing & debug' }, stati), 'in attesa');
  // «aspetta te» detto da chi legge vale solo con la mossa
  assert.equal(statoDelTask({ stato: 'aspetta te', statoFonte: 'Doing', mossa: 'Ti hanno chiesto la revisione' }, stati), 'aspetta te');
  assert.equal(statoDelTask({ stato: 'aspetta te', statoFonte: 'Doing' }, stati), 'in corso');
  // uno stato che la configurazione non conosce: vale quello che dice chi ha letto, se è uno stato valido
  assert.equal(statoDelTask({ stato: 'in attesa', statoFonte: 'Parcheggiato' }, stati), 'in attesa');
  assert.equal(statoDelTask({ stato: 'inventato', statoFonte: 'Parcheggiato' }, stati), 'da fare');
  assert.equal(statoDelTask({ stato: 'aspetta te' }), 'aspetta te', 'senza configurazione resta com\'era');

  const dati = apriDati(path.join(cartella, 'dati'));
  importaTask(dati, {
    task: [
      { codice: 'ES-1', titolo: 'Uno', stato: 'in corso', statoFonte: 'Waiting', fase: 'Integrazione', mossa: 'non deve restare' },
      { codice: 'ES-2', titolo: 'Due', stato: 'aspetta te', statoFonte: 'Doing', mossa: '  Ti hanno chiesto\nla revisione  ' },
      { codice: 'ES-3', titolo: 'Tre', stato: 'in corso', statoFonte: 'Rilasciato' },
    ],
  }, { stati });
  assert.deepEqual(leggiTaskFonti(dati).map((x) => [x.codice, x.stato, x.mossa, x.statoFonte]), [['ES-1', 'in attesa', null, 'Waiting'], ['ES-2', 'aspetta te', 'Ti hanno chiesto la revisione', 'Doing'], ['ES-3', 'fatto', null, 'Rilasciato']]);
});

test('i task raggruppati: prima quelli che aspettano te, e un task tuo in scadenza sale da solo dicendo perché', (t) => {
  const cartella = cartellaTemporanea(t);
  const adesso = new Date('2026-03-12T09:00:00');
  const manager = [
    { codice: 'ES-1', titolo: 'Fatto', stato: 'fatto', scopo: 's', metodo: 'm', scadenza: null, persona: null },
    { codice: 'ES-2', titolo: 'Da fare, senza scadenza', stato: 'da fare', scopo: 's', metodo: 'm', scadenza: null, persona: null },
    { codice: 'ES-3', titolo: 'Fermo su altri, scade domani', stato: 'in attesa', scopo: 's', metodo: 'm', scadenza: '2026-03-13', persona: null },
    { codice: 'ES-4', titolo: 'In corso, scade fra una settimana', stato: 'in corso', scopo: 's', metodo: 'm', scadenza: '2026-03-19', persona: null },
    { codice: 'ES-5', titolo: 'In corso, scade domani', stato: 'in corso', scopo: 's', metodo: 'm', scadenza: '2026-03-13', persona: null },
    { codice: 'ES-6', titolo: 'Da fare, scaduto da tre giorni', stato: 'da fare', scopo: 's', metodo: 'm', scadenza: '2026-03-09', persona: null },
    { codice: 'ES-7', titolo: 'Aspetta te per una revisione', stato: 'aspetta te', mossa: 'Ti hanno chiesto la revisione', scopo: 's', metodo: 'm', scadenza: null, persona: null },
    { codice: 'ES-8', titolo: 'Da fare, scade oggi', stato: 'da fare', scopo: 's', metodo: 'm', scadenza: '2026-03-12', persona: null },
  ];
  const vero = normalizzaConfig({ modo: 'vero', sbk: { tipo: 'nessuno' }, taskManager: { tipo: 'fonti' } }, cartella);
  const task = unisciTask({ manager, config: vero, adesso });
  assert.deepEqual(task.map((x) => [x.codice, x.stato, x.mossa ?? null]), [
    ['ES-7', 'aspetta te', 'Ti hanno chiesto la revisione'],
    ['ES-6', 'aspetta te', 'Scaduto da 3 giorni.'],
    ['ES-8', 'aspetta te', 'Scade oggi.'],
    ['ES-5', 'aspetta te', 'Scade domani.'],
    ['ES-4', 'in corso', null],
    ['ES-3', 'in attesa', null],
    ['ES-2', 'da fare', null],
    ['ES-1', 'fatto', null],
  ].sort((a, b) => STATI_ORDINE[a[1]] - STATI_ORDINE[b[1]] || task.findIndex((x) => x.codice === a[0]) - task.findIndex((x) => x.codice === b[0])));
  assert.deepEqual(task.map((x) => x.stato), ['aspetta te', 'aspetta te', 'aspetta te', 'aspetta te', 'in corso', 'in attesa', 'da fare', 'fatto']);

  // in modalità esempio «aspetta te» lo mette chi lavora al task: le scadenze non spostano niente
  const esempio = configDiProva(cartella);
  assert.deepEqual(unisciTask({ manager, config: esempio, adesso }).filter((x) => x.stato === 'aspetta te').map((x) => x.codice), ['ES-7']);
});

const STATI_ORDINE = { 'aspetta te': 0, 'in corso': 1, 'in attesa': 2, 'da fare': 3, fatto: 4 };
