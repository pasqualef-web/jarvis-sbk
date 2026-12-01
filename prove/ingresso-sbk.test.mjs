// Prove di quello che Jarvis dà a SBK vero (lib/sbk/ingresso.mjs) e del container che ne prepara i dati
// (lib/sbk/contenitore.mjs, sbk-contenitore/).
//
// Persone, aziende e messaggi sono inventati. Nessuna prova lancia Docker vero, tranne l'ultima, che si salta se
// non la si accende apposta (vedi in fondo).

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { normalizzaConfig, RADICE } from '../lib/config.mjs';
import { apriDati } from '../lib/dati.mjs';
import { ErroreJarvis } from '../lib/errori.mjs';
import { importaMessaggi, importaRiunioni, importaScheda } from '../lib/fonti.mjs';
import { giudica, zone } from '../lib/freno.mjs';
import { creaAdattatore } from '../lib/sbk/adattatore.mjs';
import { leggiPreparazione } from '../lib/sbk/automatica.mjs';
import { argomentiDocker, preparaSbk, resocontoPreparazione } from '../lib/sbk/contenitore.mjs';
import { aggiornaIngresso, aggiungiStorico, cartellaIngresso, ricava, righePerSbk } from '../lib/sbk/ingresso.mjs';
import { conoscenzaDi, leggiConoscenza } from '../lib/sbk/conoscenza.mjs';
import { leggiRete, presentazioniPer, riassuntoRete } from '../lib/sbk/rete.mjs';
import { leggiMemoria } from '../lib/sbk/memoria.mjs';
import { esegui } from '../jarvis.mjs';
import { cartellaTemporanea } from './aiuti.mjs';

const DOCKER_FINTO = path.join(RADICE, 'prove', 'finti', 'docker-finto.mjs');
const ADESSO = new Date('2026-03-12T10:00:00Z');
// parole che stanno nei testi dei messaggi, nelle bozze, nelle note e nei collegamenti: non devono mai arrivare a SBK
const SEGRETI = ['TESTO-DEL-MESSAGGIO', 'BOZZA-DI-RISPOSTA', 'NOTA-DELLA-SCHEDA', 'https://link.esempio.example/segreto'];

/** Una cartella dati di Jarvis con riunioni, messaggi e schede inventati, come li lascia il cervello. */
function datiDiProva(cartella) {
  const dati = apriDati(path.join(cartella, 'dati'));
  importaRiunioni(dati, {
    riunioni: [
      { id: 'evento-globex@calendario.example', titolo: 'Globex call', inizio: '2026-03-12T09:00:00Z', minuti: 30, link: SEGRETI[3], partecipanti: [{ nome: 'Giulia Conti', email: 'giulia.conti@globex.example' }, { nome: 'Marco Ferri', email: 'MARCO.FERRI@globex.example' }, { nome: 'Persona Di Prova', email: 'io@esempio.example' }] },
      { id: 'evento-acme', titolo: 'Acme pilot review', inizio: '2026-03-13T15:00:00Z', minuti: 45, partecipanti: [{ nome: 'Mario Rossi' }, { nome: 'Tom Baker', email: 'tom.baker@acme.example' }] },
      { id: 'evento-senza-persone', titolo: 'Solo io', inizio: '2026-03-12T12:00:00Z', partecipanti: [] },
    ],
  }, ADESSO);
  importaMessaggi(dati, {
    messaggi: [
      { id: 'C1:1700000000.000100', fonte: 'slack', persona: { nome: 'Mario Rossi', email: 'mario.rossi@acme.example' }, dove: '#acme-pilota', ricevuto: '2026-03-12T08:00:00Z', estratto: SEGRETI[0], link: SEGRETI[3], bozza: SEGRETI[1] },
      { id: 'email-77', fonte: 'gmail', persona: { nome: 'Giulia Conti', email: 'giulia.conti@globex.example' }, dove: 'Term sheet markup', oggetto: 'Term sheet markup', ricevuto: '2026-03-11T18:00:00Z', estratto: SEGRETI[0], bozza: SEGRETI[1] },
    ],
  }, ADESSO);
  // una bozza preparata da SBK stesso (non viene da Slack o Gmail): non torna dentro SBK
  dati.aggiungiBozza({ motivo: 'riallaccio', persona: { nome: 'Chiara Fontana', email: 'chiara.fontana@initech.example' }, a: 'chiara.fontana@initech.example', oggetto: 'Ciao', testo: SEGRETI[1] });
  importaScheda(dati, { nome: 'Chiara Fontana', email: 'chiara.fontana@initech.example', azienda: 'Initech', ruolo: 'CEO', note: SEGRETI[2], contatti: [{ quando: '2026-01-10', fonte: 'riunione', titolo: 'Initech kickoff' }, { quando: '2026-02-01', fonte: 'email', titolo: 'Proposta' }] });
  // una scheda venuta da SBK: non è provvisoria, non torna dentro SBK
  dati.ricordaPersona({ id: 'p_1', nome: 'Paolo Riva', email: 'paolo.riva@umbrella.example', azienda: 'Umbrella', conteggi: [], alias: [], storia: { contatti: [{ quando: '2026-03-01', fonte: 'email', titolo: 'Ordine' }] } });
  return dati;
}

function configConContenitore(cartella, extra = {}) {
  const repo = path.join(cartella, 'sbk-repo');
  fs.mkdirSync(path.join(repo, 'tools'), { recursive: true });
  fs.writeFileSync(path.join(repo, 'tools', 'sbk_cli.py'), '# finto\n');
  const datiSbk = path.join(cartella, 'sbk-dati');
  fs.mkdirSync(datiSbk, { recursive: true });
  return normalizzaConfig({
    modo: 'vero',
    pannello: { porta: 0 },
    cartellaDati: 'dati',
    taskManager: { tipo: 'fonti' },
    sbk: { tipo: 'comando', contratto: 'cli', finto: false, comando: ['python', path.join(repo, 'tools', 'sbk_cli.py')], cartellaDati: datiSbk, contenitore: { repo, docker: ['node', DOCKER_FINTO], ...extra } },
  }, cartella);
}

test('cosa si ricava dai dati di Jarvis: chi, quando, su cosa; mai i testi, le bozze, le note, i collegamenti', (t) => {
  const cartella = cartellaTemporanea(t);
  const dati = datiDiProva(cartella);
  const { interazioni, persone } = ricava({ riunioni: dati.leggiRiunioni(), bozze: dati.leggiBozze(), persone: dati.leggiPersone(), adesso: ADESSO });

  const righe = Object.values(interazioni).sort((a, b) => (a.ts < b.ts ? -1 : 1));
  assert.deepEqual(righe.map((r) => [r.ts.slice(0, 10), r.kind, r.title, r.participants, r.owner_role, r.status]), [
    ['2026-01-10', 'meeting', 'Initech kickoff', ['chiara.fontana@initech.example'], 'other', 'done'],
    ['2026-02-01', 'message', 'Proposta', ['chiara.fontana@initech.example'], 'other', 'done'],
    ['2026-03-11', 'message', 'Term sheet markup', ['giulia.conti@globex.example'], 'other', 'open'],
    ['2026-03-12', 'message', '#acme-pilota', ['mario.rossi@acme.example'], 'other', 'open'],
    ['2026-03-12', 'meeting', 'Globex call', ['giulia.conti@globex.example', 'marco.ferri@globex.example', 'io@esempio.example'], 'attendee', 'done'],
    ['2026-03-13', 'meeting', 'Acme pilot review', ['nome:mario rossi', 'tom.baker@acme.example'], 'attendee', 'open'],
  ]);
  assert.equal(Object.keys(interazioni).every((k) => /^(riunione|messaggio|scheda):[0-9a-f]{16}$/.test(k)), true, 'le chiavi non portano gli id delle fonti');
  assert.deepEqual(persone['chiara.fontana@initech.example'], { nome: 'Chiara Fontana', email: 'chiara.fontana@initech.example', azienda: 'Initech', ruolo: 'CEO' });
  assert.equal(persone['paolo.riva@umbrella.example'], undefined, 'una scheda venuta da SBK non torna dentro SBK');
  const tutto = JSON.stringify({ interazioni, persone });
  for (const segreto of SEGRETI) assert.equal(tutto.includes(segreto), false, segreto);
  assert.equal(tutto.includes('evento-globex'), false);
});

test('i due file per SBK: le persone scritte solo con il nome prendono l\'email, con conti e date', () => {
  const registro = {
    interazioni: {
      a: { ts: '2026-03-12T08:00:00.000Z', kind: 'message', title: '#acme', participants: ['mario.rossi@acme.example'], owner_role: 'other', status: 'open' },
      b: { ts: '2026-03-13T15:00:00.000Z', kind: 'meeting', title: 'Acme pilot review', participants: ['nome:mario rossi', 'nome:ada nessuno'], owner_role: 'attendee', status: 'open' },
    },
    persone: {
      'mario.rossi@acme.example': { nome: 'Mario Rossi', email: 'mario.rossi@acme.example', azienda: '', ruolo: '' },
      'nome:mario rossi': { nome: 'Mario Rossi', email: '', azienda: 'Acme', ruolo: '' },
      'nome:ada nessuno': { nome: 'Ada Nessuno', email: '', azienda: '', ruolo: '' },
    },
  };
  const { contatti, interazioni } = righePerSbk(registro);
  assert.deepEqual(interazioni.map((i) => i.participants), [['mario.rossi@acme.example'], ['mario.rossi@acme.example', 'Ada Nessuno']]);
  assert.deepEqual(contatti, [
    { name: 'Mario Rossi', email: 'mario.rossi@acme.example', company: 'Acme', title: '', first_seen: '2026-03-12T08:00:00.000Z', last_seen: '2026-03-13T15:00:00.000Z', interactions: 2 },
    { name: 'Ada Nessuno', email: '', company: '', title: '', first_seen: '2026-03-13T15:00:00.000Z', last_seen: '2026-03-13T15:00:00.000Z', interactions: 1 },
  ]);
});

test('posta e calendario per SBK: la ricevuta conta per chi l\'ha mandata, chi è solo per nome resta alla porta, niente due volte', () => {
  const registro = {
    interazioni: {
      'messaggio:1': { ts: '2026-03-10T09:00:00.000Z', kind: 'message', title: 'Markup', participants: ['giulia.conti@globex.example', 'marco.ferri@globex.example'], owner_role: 'other', status: 'done', canale: 'email', thread: 't1' },
      'messaggio:2': { ts: '2026-03-10T10:00:00.000Z', kind: 'message', title: 'Ciao', participants: ['nome:ada nessuno', 'marco.ferri@globex.example'], owner_role: 'other', status: 'done', canale: 'email' },
      'messaggio:3': { ts: '2026-03-10T11:00:00.000Z', kind: 'message', title: 'Proposta', participants: ['marco.ferri@globex.example', 'nome:ada nessuno'], owner_role: 'author', status: 'done', canale: 'email' },
      'riunione:1': { ts: '2026-03-11T09:00:00.000Z', kind: 'meeting', title: 'Globex call', participants: ['giulia.conti@globex.example'], owner_role: 'attendee', status: 'done', canale: 'calendario', minuti: 45 },
      // lo stesso contatto scritto nella scheda preparata dal cervello: non si ripete alla porta
      'scheda:1': { ts: '2026-03-11T12:00:00.000Z', kind: 'meeting', title: 'Globex call', participants: ['giulia.conti@globex.example'], owner_role: 'other', status: 'done' },
      'scheda:2': { ts: '2026-03-01T12:00:00.000Z', kind: 'record', title: 'Nota vecchia', participants: ['giulia.conti@globex.example'], owner_role: 'other', status: 'done' },
    },
    persone: {
      'giulia.conti@globex.example': { nome: 'Giulia Conti', email: 'giulia.conti@globex.example', azienda: '', ruolo: '' },
      'marco.ferri@globex.example': { nome: 'Marco Ferri', email: 'marco.ferri@globex.example', azienda: '', ruolo: '' },
      'nome:ada nessuno': { nome: 'Ada Nessuno', email: '', azienda: '', ruolo: '' },
    },
  };
  const { posta, calendario, interazioni } = righePerSbk(registro);
  assert.deepEqual(posta, [
    // ricevuta: conta solo per chi l'ha mandata, con il thread
    { ts: '2026-03-10T09:00:00.000Z', verso: 'ricevuto', persone: ['giulia.conti@globex.example'], oggetto: 'Markup', thread: 't1' },
    // inviata: i destinatari con l'email
    { ts: '2026-03-10T11:00:00.000Z', verso: 'inviato', persone: ['marco.ferri@globex.example'], oggetto: 'Proposta', thread: '' },
  ]);
  assert.deepEqual(calendario, [{ ts: '2026-03-11T09:00:00.000Z', minuti: 45, titolo: 'Globex call', persone: ['giulia.conti@globex.example'] }]);
  assert.deepEqual(interazioni.map((i) => [i.title, i.participants]), [
    ['Nota vecchia', ['giulia.conti@globex.example']],
    // chi era in copia alla ricevuta resta alla porta, lui solo
    ['Markup', ['marco.ferri@globex.example']],
    // il mittente è noto solo per nome: l'email intera resta alla porta
    ['Ciao', ['Ada Nessuno', 'marco.ferri@globex.example']],
    ['Proposta', ['Ada Nessuno']],
  ]);
});

test('il registro si accumula: una riunione che esce dai dati di Jarvis resta per SBK; si scrive solo in sbk-ingresso', (t) => {
  const cartella = cartellaTemporanea(t);
  const config = configConContenitore(cartella);
  const dati = datiDiProva(cartella);
  const prima = fs.readdirSync(dati.cartella).sort();
  const primo = aggiornaIngresso({ config, dati, adesso: ADESSO });
  // l'email e le due riunioni vanno nelle sorgenti posta e calendario di SBK; Slack e i contatti della scheda alla porta
  assert.deepEqual(primo, { nuove: 6, interazioni: 6, contatti: 6, posta: 1, calendario: 2, altre: 3, cartella: path.join(cartella, 'dati', 'sbk-ingresso') });
  assert.equal(cartellaIngresso(config), primo.cartella);
  assert.deepEqual(fs.readdirSync(dati.cartella).sort(), [...prima, 'sbk-ingresso'].sort(), 'nessun altro file nei dati di Jarvis');
  assert.deepEqual(fs.readdirSync(primo.cartella).filter((n) => !n.endsWith('.lock')).sort(), ['calendario.json', 'contatti.json', 'interazioni.json', 'posta.json', 'registro.json']);

  // il giorno dopo le riunioni di ieri non ci sono più nei dati di Jarvis, ne arriva una nuova
  importaRiunioni(dati, { riunioni: [{ id: 'evento-nuovo', titolo: 'Umbrella intro', inizio: '2026-03-14T09:00:00Z', partecipanti: [{ nome: 'Paolo Riva', email: 'paolo.riva@umbrella.example' }] }] }, ADESSO);
  const secondo = aggiornaIngresso({ config, dati, adesso: new Date('2026-03-14T10:00:00Z') });
  assert.deepEqual([secondo.nuove, secondo.interazioni, secondo.contatti, secondo.calendario], [1, 7, 7, 3]);
  const leggiRighe = (nome) => JSON.parse(fs.readFileSync(path.join(primo.cartella, nome), 'utf8')).righe;
  assert.deepEqual(leggiRighe('interazioni.json').map((r) => r.title), ['Initech kickoff', 'Proposta', '#acme-pilota']);
  assert.deepEqual(leggiRighe('posta.json'), [{ ts: '2026-03-11T18:00:00.000Z', verso: 'ricevuto', persone: ['giulia.conti@globex.example'], oggetto: 'Term sheet markup', thread: '' }]);
  assert.deepEqual(leggiRighe('calendario.json').map((r) => [r.titolo, r.minuti, r.persone]), [
    ['Globex call', 30, ['giulia.conti@globex.example', 'marco.ferri@globex.example', 'io@esempio.example']],
    // Mario Rossi è scritto solo con il nome, ma è noto con l'email da Slack: la prende
    ['Acme pilot review', 45, ['mario.rossi@acme.example', 'tom.baker@acme.example']],
    ['Umbrella intro', 30, ['paolo.riva@umbrella.example']],
  ]);
  const registro = JSON.parse(fs.readFileSync(path.join(primo.cartella, 'registro.json'), 'utf8'));
  assert.equal(Object.values(registro.interazioni).find((r) => r.title === 'Acme pilot review').status, 'open', 'lo stato resta quello visto quando la riunione era nei dati');
  const tutto = fs.readdirSync(primo.cartella).map((n) => fs.readFileSync(path.join(primo.cartella, n), 'utf8')).join('\n');
  for (const segreto of SEGRETI) assert.equal(tutto.includes(segreto), false, segreto);
});

test('la configurazione del container: nome che comincia per jarvis-sbk-, un\'immagine, Docker senza opzioni nascoste', (t) => {
  const cartella = cartellaTemporanea(t);
  const config = configConContenitore(cartella);
  assert.deepEqual(Object.keys(config.sbk.contenitore).sort(), ['docker', 'immagine', 'immagineScelta', 'motore', 'nome', 'ogniGiorno', 'python', 'repo']);
  // l'immagine: di base non è scelta (si può ripiegare sulla 0.1), scritta sì
  assert.equal(config.sbk.contenitore.immagineScelta, false);
  assert.equal(config.sbk.contenitore.ogniGiorno, null, 'di base la preparazione resta a mano');
  // di base l'immagine 0.2 (la 0.1 più networkx e scipy, per il grafo)
  assert.deepEqual([config.sbk.contenitore.immagine, config.sbk.contenitore.nome], ['jarvis-sbk:0.2', 'jarvis-sbk-prepara']);
  assert.equal(normalizzaConfig({}, cartella).sbk.contenitore, null);
  const con = (contenitore) => () => normalizzaConfig({ sbk: { contenitore } }, cartella);
  // di base con Docker; su Windows anche sul PC, con il Python di SBK scritto per intero (mai quello del PATH);
  // altrove il motore «windows» non si può scegliere
  assert.deepEqual([config.sbk.contenitore.motore, config.sbk.contenitore.python], ['docker', null]);
  assert.throws(con({ repo: 'x', motore: 'linux' }), /«sbk\.contenitore\.motore» può essere «docker» oppure «windows»/);
  if (process.platform !== 'win32') {
    assert.throws(con({ repo: 'x', motore: 'windows', python: '/usr/bin/python3' }), /va solo su Windows/);
    return;
  }
  const sulPc = con({ repo: 'x', motore: 'windows', python: 'C:\\sbk-ambiente\\Scripts\\python.exe' })();
  assert.deepEqual([sulPc.sbk.contenitore.motore, sulPc.sbk.contenitore.python], ['windows', 'C:\\sbk-ambiente\\Scripts\\python.exe']);
  assert.throws(con({ repo: 'x', motore: 'windows' }), /«sbk\.contenitore\.python» deve essere un testo non vuoto/);
  assert.throws(con({ repo: 'x', motore: 'windows', python: 'python' }), /con il percorso intero/);
  assert.throws(con({ repo: 'x', nome: 'sbk-prepara' }), /deve cominciare per «jarvis-sbk-»/);
  assert.throws(con({ repo: 'x', nome: 'jarvis-sbk-X Y' }), /deve cominciare per «jarvis-sbk-»/);
  assert.throws(con({ repo: 'x', immagine: 'jarvis-sbk:0.1 --privileged' }), /il nome di un'immagine Docker/);
  assert.throws(con({ repo: 'x', docker: ['docker', '--host=tcp://altrove:2375'] }), /al massimo con «--context=<nome>»/);
  assert.throws(con({ repo: 'x', docker: [] }), /sbk\.contenitore\.docker/);
  assert.throws(con({}), /sbk\.contenitore\.repo/);
  assert.throws(con({ repo: RADICE }), /fuori da questo progetto/);
  assert.throws(con({ repo: path.join(RADICE, 'sbk-finto') }), /fuori da questo progetto/);
  assert.equal(con({ repo: 'x', docker: ['docker', '--context=desktop-linux'] })().sbk.contenitore.docker[1], '--context=desktop-linux');
});

test('come parte il container: senza rete, disco in sola lettura, si cancella da solo, scrive solo nella cartella dati di SBK', (t) => {
  const cartella = cartellaTemporanea(t);
  const config = configConContenitore(cartella);
  const a = argomentiDocker({ ...config, sbk: { ...config.sbk, contenitore: { ...config.sbk.contenitore, docker: ['docker'] } } });
  assert.deepEqual(a.slice(0, 4), ['run', '--rm', '--name', 'jarvis-sbk-prepara']);
  const dopo = (opzione) => a[a.indexOf(opzione) + 1];
  assert.equal(dopo('--network'), 'none');
  assert.ok(a.includes('--read-only'));
  assert.equal(dopo('--tmpfs'), '/tmp:rw,size=256m');
  assert.equal(dopo('--cap-drop'), 'ALL');
  assert.equal(dopo('--security-opt'), 'no-new-privileges');
  const montaggi = a.map((x, i) => (x === '--mount' ? a[i + 1] : null)).filter(Boolean);
  assert.deepEqual(montaggi, [
    `type=bind,source=${config.sbk.contenitore.repo},target=/sbk,readonly`,
    `type=bind,source=${path.join(cartella, 'dati', 'sbk-ingresso')},target=/ingresso,readonly`,
    `type=bind,source=${config.sbk.cartellaDati},target=/dati`,
    `type=bind,source=${path.join(RADICE, 'sbk-contenitore')},target=/jarvis,readonly`,
  ]);
  assert.deepEqual(a.map((x, i) => (x === '-e' ? a[i + 1] : null)).filter(Boolean), ['SBK_DATA_ROOT=/dati', 'SBK_CONFIG=/dati/sbk.config.json']);
  assert.deepEqual(a.slice(-5), ['--pull', 'never', 'jarvis-sbk:0.2', 'python', '/jarvis/prepara.py'], 'l\'immagine non si scarica mai da internet');
  for (const vietata of ['-p', '--publish', '-P', '--publish-all', '--privileged', '-v', '--volume', '--network=host', '--env-file', '--restart', '-d', '--detach']) {
    assert.equal(a.includes(vietata), false, vietata);
  }
  assert.equal(a.filter((x) => /readonly$/.test(x)).length, 3, 'solo la cartella dati di SBK si scrive');
});

test('un giro di preparazione con Docker finto: riuscito, fallito, Docker spento, immagine che manca', async (t) => {
  const cartella = cartellaTemporanea(t);
  const config = configConContenitore(cartella);
  const dati = datiDiProva(cartella);
  const registro = path.join(cartella, 'docker.jsonl');
  const prima = { ...process.env };
  t.after(() => {
    for (const k of ['FINTO_DOCKER_ESITO', 'FINTO_DOCKER_REGISTRO']) if (prima[k] === undefined) delete process.env[k];
  });
  process.env.FINTO_DOCKER_REGISTRO = registro;

  // senza la configurazione di SBK (proprietario ed email) non parte niente
  await assert.rejects(() => preparaSbk({ config, dati, adesso: ADESSO }), (e) => e instanceof ErroreJarvis && /Manca la configurazione di SBK/.test(e.message));
  assert.equal(fs.existsSync(registro), false, 'Docker non è stato chiamato');
  fs.writeFileSync(path.join(config.sbk.cartellaDati, 'sbk.config.json'), JSON.stringify({ owner: 'Persona Di Prova', own_emails: ['io@esempio.example'] }));

  process.env.FINTO_DOCKER_ESITO = 'ok';
  const riuscito = await preparaSbk({ config, dati, adesso: ADESSO });
  assert.equal(riuscito.ok, true);
  assert.deepEqual([riuscito.persone, riuscito.ingresso.contatti, riuscito.ingresso.interazioni], [3, 6, 6]);
  const chiamata = JSON.parse(fs.readFileSync(registro, 'utf8').trim().split('\n')[0]);
  assert.deepEqual(chiamata.argomenti.slice(0, 6), ['run', '--rm', '--name', 'jarvis-sbk-prepara', '--network', 'none']);
  assert.equal(resocontoPreparazione(riuscito), [
    'Dati per SBK: 6 persone e 6 interazioni (6 nuove da questo giro): 1 email e 2 riunioni nelle sue sorgenti posta e calendario, 3 dalla porta per le sorgenti nuove.',
    '· unione: fatto in 1.2 s', '· riconoscimento delle persone: fatto in 1.2 s', '· unione con le persone riconosciute: fatto in 1.2 s',
    'SBK conosce 3 persone (3 riconosciute).', 'Dati di SBK pronti.',
  ].join('\n'));

  process.env.FINTO_DOCKER_ESITO = 'fallito';
  const fallito = await preparaSbk({ config, dati, adesso: ADESSO });
  assert.deepEqual([fallito.ok, fallito.ingresso.nuove], [false, 0]);
  assert.match(resocontoPreparazione(fallito), /· unione: errore \(codice 1\)[\s\S]*Non riuscito: il passo «unione» di SBK/);

  process.env.FINTO_DOCKER_ESITO = 'spento';
  assert.deepEqual(await preparaSbk({ config, dati, adesso: ADESSO }).then((e) => [e.ok, e.errore]), [false, 'Docker non risponde: accendi Docker Desktop e riprova.']);
  process.env.FINTO_DOCKER_ESITO = 'immagine';
  // la 0.2 si costruisce dalla 0.1: il messaggio dà tutti e due i comandi; un'altra immagine il suo
  assert.equal((await preparaSbk({ config, dati, adesso: ADESSO })).errore, "L'immagine «jarvis-sbk:0.2» non c'è: dalla cartella del progetto, «docker build -t jarvis-sbk:0.1 sbk-contenitore» e poi «docker build -t jarvis-sbk:0.2 -f sbk-contenitore/Dockerfile.grafo sbk-contenitore».");
  const conLa01 = { ...config, sbk: { ...config.sbk, contenitore: { ...config.sbk.contenitore, immagine: 'jarvis-sbk:0.1', immagineScelta: true } } };
  assert.match((await preparaSbk({ config: conLa01, dati, adesso: ADESSO })).errore, /^L'immagine «jarvis-sbk:0\.1» non c'è: costruiscila con «docker build -t jarvis-sbk:0\.1 sbk-contenitore»/);

  // la 0.2 manca, la 0.1 c'è: senza un'immagine scelta si ripiega sulla 0.1 e lo si dice; con la 0.2 scelta, no
  const immagini = [];
  const soloLa01 = async (c) => {
    immagini.push(c.sbk.contenitore.immagine);
    return c.sbk.contenitore.immagine === 'jarvis-sbk:0.1'
      ? { codice: 0, stdout: `${JSON.stringify({ ok: true, passi: [], persone: 3 })}\n`, stderr: '' }
      : { codice: 125, stdout: '', stderr: "docker: Error response from daemon: No such image: jarvis-sbk:0.2." };
  };
  const ripiego = await preparaSbk({ config, dati, adesso: ADESSO, lancia: soloLa01 });
  assert.deepEqual([ripiego.ok, ripiego.immagineDiRiserva, immagini], [true, 'jarvis-sbk:0.1', ['jarvis-sbk:0.2', 'jarvis-sbk:0.1']]);
  assert.match(resocontoPreparazione(ripiego), /· immagine: la jarvis-sbk:0\.2 non c'è, ho usato la jarvis-sbk:0\.1 \(senza la rete\)\. Per la rete: «docker build -t jarvis-sbk:0\.2 -f sbk-contenitore\/Dockerfile\.grafo sbk-contenitore»/);
  immagini.length = 0;
  const conLa02 = { ...config, sbk: { ...config.sbk, contenitore: { ...config.sbk.contenitore, immagineScelta: true } } };
  assert.equal((await preparaSbk({ config: conLa02, dati, adesso: ADESSO, lancia: soloLa01 })).ok, false);
  assert.deepEqual(immagini, ['jarvis-sbk:0.2']);
  const scaduto = await preparaSbk({ config, dati, adesso: ADESSO, lancia: async () => ({ codice: -1, stdout: '', stderr: '', avvio: 'SIGTERM', scaduto: true }) });
  assert.equal(scaduto.errore, 'La preparazione di SBK ha superato i 45 minuti e l\'ho lasciata: il container «jarvis-sbk-prepara» potrebbe essere ancora acceso (lo vedi con «docker ps»).');
  process.env.FINTO_DOCKER_ESITO = 'muto';
  assert.match((await preparaSbk({ config, dati, adesso: ADESSO })).errore, /è uscito con codice 1 senza dire com'è andata/);

  // niente da dare a SBK: Docker non parte
  const vuota = cartellaTemporanea(t);
  const configVuota = configConContenitore(vuota);
  fs.writeFileSync(path.join(configVuota.sbk.cartellaDati, 'sbk.config.json'), '{}');
  const righe = fs.readFileSync(registro, 'utf8').trim().split('\n').length;
  const nulla = await preparaSbk({ config: configVuota, dati: apriDati(path.join(vuota, 'dati')), adesso: ADESSO });
  assert.deepEqual([nulla.ok, /non c'è ancora niente da dare a SBK/.test(nulla.errore)], [false, true]);
  assert.equal(fs.readFileSync(registro, 'utf8').trim().split('\n').length, righe);
});

test('gli stadi gratuiti di SBK nel container: un elenco chiuso, senza modelli, senza calendario Google, senza chiavi', () => {
  const codice = fs.readFileSync(path.join(RADICE, 'sbk-contenitore', 'prepara.py'), 'utf8');
  const blocco = /^GRATUITI = \[([\s\S]*?)^\]/m.exec(codice)[1];
  const script = [...blocco.matchAll(/"(tools\/[^"]+\.py)"/g)].map((m) => m[1]);
  assert.deepEqual(script, ['tools/cross-source/xs-l2-knowledge-extract.py', 'tools/cross-source/xs-l3-graph.py']);
  // il grafo vuole networkx e scipy: se mancano si salta; il suo .pid si toglie come gli altri
  assert.match(codice, /^SERVONO = \{"grafo": \("networkx", "scipy"\)\}/m);
  assert.match(/^PID_NOSTRI = \(([^)]*)\)/m.exec(codice)[1], /"l3-graph"/);
  // in tutto lo script non c'è nessuno stadio a pagamento, l'indice che scarica i modelli, il calendario Google, il
  // raffreddamento vero (consumerebbe gli avvisi che il pannello chiede in prova) o l'orchestratore (che ha il suo
  // consenso alla spesa): né fra i passi né altrove
  const lanciati = [...codice.matchAll(/"(tools\/[^"]+\.py)"/g)].map((m) => m[1]);
  const vietati = ['xs-l3-extract', 'xs-l3-deep-extract', 'xs-l3-index', 'xs-l3-birthday-calendar', 'xs-l3-decay', 'xs-pipeline-run'];
  for (const vietato of [...vietati, 'xs-l3-extract-relationships']) assert.equal(lanciati.some((s) => s.includes(vietato)), false, vietato);
  // e lo script stesso lo controlla prima di lanciare qualunque cosa (controlla_elenchi, chiamata all'inizio di main)
  const elenco = /^VIETATI = \(([^)]*)\)/m.exec(codice)[1];
  for (const vietato of vietati) assert.match(elenco, new RegExp(`"${vietato}"`));
  assert.match(codice, /controlla_configurazione\(\)\n\s+controlla_elenchi\(\)\n/);
  // l'ambiente degli stadi: via tutto quello che apre la spesa o porta una chiave, controlli della conoscenza accesi
  const spesa = /^SPESA = \(([^)]*)\)/m.exec(codice)[1];
  for (const v of ['SBK_ALLOW_SPEND', 'SBK_CONSENTI_SPESA', 'SBK_SPESA_STADI', 'ANTHROPIC_API_KEY']) assert.match(spesa, new RegExp(`"${v}"`));
  assert.match(codice, /ambiente\["SBK_CHIAVI_ANTHROPIC"\] = "spente"/);
  assert.match(codice, /ambiente\.update\(\{s: "blocco" for s in SENTINELLE\}\)/);
  // i soli argomenti passati: nessun «--allow-spend», nessun «--dry-run» (scriverebbe lo stesso, a metà)
  assert.deepEqual([...blocco.matchAll(/\[("[^\]]*")?\]\)/g)].map((m) => m[1] ?? ''), ['"--incremental"', '']);
});

test('il resoconto con gli stadi gratuiti: fatti, non riusciti, nome composto segnalato; quanto sa SBK', () => {
  const esito = {
    ok: true, persone: 5, conIdentificativo: 5, passi: [{ nome: 'unione', codice: 0, secondi: 2 }],
    gratuiti: [
      { nome: 'conoscenza', codice: 1, secondi: 30.5, avviso: 'nome composto' },
      { nome: 'altro', codice: 2, secondi: 1.1 },
      { nome: 'lento', codice: -1, secondi: 1800, errore: 'non è finito entro 30 minuti' },
      { nome: 'grafo', codice: 0, secondi: 0, saltato: 'mancano networkx e scipy' },
    ],
    conoscenza: { persone: 5, fatti: 61, impegni: 2 },
    grafo: { persone: 6, legami: 9, gruppi: 2 },
  };
  assert.equal(resocontoPreparazione(esito), [
    '· unione: fatto in 2 s',
    'SBK conosce 5 persone (5 riconosciute).',
    '· conoscenza: fatto in 30.5 s, con un nome composto segnalato da SBK: il dettaglio è nel registro di SBK (l3/logs/jarvis-prepara.log)',
    '· altro: non riuscito (codice 2) in 1.1 s: il dettaglio è nel registro di SBK (l3/logs/jarvis-prepara.log)',
    '· lento: non riuscito in 1800 s: non è finito entro 30 minuti',
    '· grafo: saltato, mancano networkx e scipy (ci sono nell\'immagine jarvis-sbk:0.2)',
    'Conoscenza di SBK: 5 profili di persone con 61 fatti, 2 impegni.',
    'Rete di SBK: 6 persone, 9 legami, 2 gruppi.',
    'Dati di SBK pronti.',
  ].join('\n'));
});

test('il comando sbk-prepara: lo lancia la persona dal suo terminale, mai il cervello; senza SBK vero non parte', async (t) => {
  const cartella = cartellaTemporanea(t);
  const config = configConContenitore(cartella);
  datiDiProva(cartella);
  fs.writeFileSync(path.join(config.sbk.cartellaDati, 'sbk.config.json'), JSON.stringify({ owner: 'Persona Di Prova', own_emails: ['io@esempio.example'] }));
  const lanciaContenitore = async () => ({ codice: 0, stdout: `${JSON.stringify({ ok: true, passi: [], persone: 4, conIdentificativo: 4 })}\n`, stderr: '' });
  const comando = (ambiente, conf = config) => esegui(['sbk-prepara'], { config: conf, ambiente, lanciaContenitore, orologio: () => ADESSO });

  assert.equal(await comando({}), 'Dati per SBK: 6 persone e 6 interazioni (6 nuove da questo giro): 1 email e 2 riunioni nelle sue sorgenti posta e calendario, 3 dalla porta per le sorgenti nuove.\nSBK conosce 4 persone (4 riconosciute).\nDati di SBK pronti.');
  // ricordata come quella del giro: se il giro la fa ogni giorno, oggi non la rifà
  const ricordata = leggiPreparazione(apriDati(config.cartellaDati));
  assert.deepEqual([ricordata.giorno, ricordata.ok, ricordata.persone, ricordata.inCorso], ['2026-03-12', true, 4, false]);
  // se ne sta già girando una (per esempio quella del giro), non ne parte un'altra: Docker non viene chiamato
  fs.writeFileSync(path.join(config.cartellaDati, 'sbk-preparazione.json'), JSON.stringify({ ...ricordata, inCorso: true, dal: new Date(ADESSO.getTime() - 5 * 60000).toISOString() }));
  let chiamato = false;
  await assert.rejects(
    () => esegui(['sbk-prepara'], { config, ambiente: {}, lanciaContenitore: async () => { chiamato = true; return { codice: 0, stdout: '', stderr: '' }; }, orologio: () => ADESSO }),
    (e) => /^Una preparazione di SBK è già in corso dalle \d\d:\d\d: aspetta che finisca/.test(e.message),
  );
  assert.equal(chiamato, false);
  fs.writeFileSync(path.join(config.cartellaDati, 'sbk-preparazione.json'), JSON.stringify(ricordata));
  await assert.rejects(() => comando({ JARVIS_SBK_CONFIG: path.join(cartella, 'config.vero.json') }), (e) => e.codice === 3 && /non si lancia dalla sessione del cervello/.test(e.message));
  const senzaSbk = normalizzaConfig({ modo: 'vero', cartellaDati: 'dati', sbk: { tipo: 'nessuno' }, taskManager: { tipo: 'fonti' } }, cartella);
  await assert.rejects(() => comando({}, senzaSbk), (e) => e.codice === 2 && /servono «sbk\.tipo: comando», «sbk\.contratto: cli» e «sbk\.contenitore»/.test(e.message));

  // e dal cervello, in modalità vero, il freno lascia passare i comandi di Jarvis: è il comando stesso a rifiutarsi
  const vero = normalizzaConfig({ modo: 'vero', sbk: { tipo: 'nessuno' }, taskManager: { tipo: 'fonti' } }, cartella);
  assert.equal(giudica({ strumento: 'Bash', ingresso: { command: 'docker run --rm jarvis-sbk:0.1' }, cartella: path.join(cartella, 'cervello') }, zone(vero)).esito, 'nega');
});

test('con SBK vero il generatore dei dati di esempio non entra mai nella sua cartella, nemmeno con «finto» rimasto acceso', async (t) => {
  const { preparaEsempio } = await import('../avvia.mjs');
  const cartella = cartellaTemporanea(t);
  const datiSbk = path.join(cartella, 'sbk-dati');
  fs.mkdirSync(datiSbk);
  fs.writeFileSync(path.join(datiSbk, 'sbk.config.json'), '{}');
  const config = normalizzaConfig({ sbk: { tipo: 'comando', contratto: 'cli', finto: true, comando: ['python', 'sbk_cli.py'], cartellaDati: datiSbk } }, cartella);
  assert.equal(config.sbk.finto, true);
  assert.equal(await preparaEsempio(config, { forza: true }), false);
  assert.deepEqual(fs.readdirSync(datiSbk), ['sbk.config.json']);
});

// ---------------------------------------------------------------------------------------------------------------
// La prova dal vivo, a richiesta: Docker vero, SBK vero, persone inventate.
//   JARVIS_SBK_REPO      la cartella del codice di SBK (per esempio la copia in sola lettura)
//   JARVIS_SBK_PYTHON    il Python dell'ambiente di SBK sul PC, per il `lookup` finale
//   JARVIS_SBK_DOCKER=1  per accenderla (serve Docker Desktop acceso e l'immagine jarvis-sbk:0.2)
// ---------------------------------------------------------------------------------------------------------------

const dalVivo = process.env.JARVIS_SBK_DOCKER === '1' && process.env.JARVIS_SBK_REPO && process.env.JARVIS_SBK_PYTHON;

test('dal vivo: dai dati di Jarvis alla scheda di SBK vero, passando per il container senza rete', { skip: dalVivo ? false : 'si accende con JARVIS_SBK_DOCKER=1, JARVIS_SBK_REPO e JARVIS_SBK_PYTHON' }, async (t) => {
  const cartella = cartellaTemporanea(t, 'jarvis-sbk-vivo-');
  const datiSbk = path.join(cartella, 'sbk-dati');
  fs.mkdirSync(datiSbk, { recursive: true });
  fs.writeFileSync(path.join(datiSbk, 'sbk.config.json'), JSON.stringify({ owner: 'Persona Di Prova', own_emails: ['io@esempio.example'], own_names: ['persona di prova'], enabled_sources: [] }));
  const config = normalizzaConfig({
    modo: 'vero',
    pannello: { porta: 0 },
    cartellaDati: 'dati',
    taskManager: { tipo: 'fonti' },
    sbk: { tipo: 'comando', contratto: 'cli', finto: false, comando: [process.env.JARVIS_SBK_PYTHON, path.join(process.env.JARVIS_SBK_REPO, 'tools', 'sbk_cli.py')], cartellaDati: datiSbk, config: path.join(datiSbk, 'sbk.config.json'), tempoMassimoSecondi: 120, contenitore: { repo: process.env.JARVIS_SBK_REPO, nome: 'jarvis-sbk-prova' } },
  }, cartella);
  const dati = datiDiProva(cartella);
  // uno che SBK toglierebbe dalla posta per il nome (cerca «gusto»): deve tornare dalla porta, con le sue email
  const augusto = { nome: 'Augusto Bianchi', email: 'augusto.bianchi@umbrella.example' };
  aggiungiStorico({ config, adesso: ADESSO, json: { messaggi: [1, 2, 3].map((n) => ({ id: `aug-${n}`, fonte: 'gmail', verso: n % 2 ? 'ricevuto' : 'inviato', quando: `2026-03-0${n}T09:00:00Z`, titolo: 'Umbrella', persone: [augusto] })) } });

  // un giro di prima interrotto ha lasciato il file .pid dell'unione: con i numeri dei processi che ripartono da capo,
  // SBK potrebbe crederlo vivo e saltare il passo. Il container lo toglie prima di cominciare.
  fs.writeFileSync(path.join(datiSbk, 'xs-l2-merge.pid'), '7');

  const esito = await preparaSbk({ config, dati, adesso: ADESSO });
  assert.equal(esito.ok, true, esito.errore);
  assert.deepEqual(esito.passi.map((p) => p.codice), [0, 0, 0]);
  assert.ok(esito.persone >= 4, `persone: ${esito.persone}`);
  assert.equal(esito.pidRimasti, 1);
  // gli stadi gratuiti: la conoscenza fa i profili delle persone
  // con l'immagine 0.2 c'è anche il grafo
  assert.deepEqual(esito.gratuiti.map((p) => [p.nome, p.codice === 0 || p.avviso === 'nome composto', p.saltato ?? null]), [['conoscenza', true, null], ['grafo', true, null]], JSON.stringify(esito.gratuiti));
  assert.ok(esito.grafo?.persone >= 4 && esito.grafo.legami >= 1, JSON.stringify(esito.grafo));
  assert.ok(esito.conoscenza.persone >= 4 && esito.conoscenza.fatti > esito.conoscenza.persone, JSON.stringify(esito.conoscenza));
  const profili = fs.readdirSync(path.join(datiSbk, 'knowledge', 'entities', 'person')).map((n) => JSON.parse(fs.readFileSync(path.join(datiSbk, 'knowledge', 'entities', 'person', n), 'utf8')));
  assert.ok(profili.some((p) => p.canonical_name === 'Chiara Fontana'), profili.map((p) => p.canonical_name).join(', '));
  assert.equal(profili.some((p) => /persona di prova/i.test(p.canonical_name)), false, 'il proprietario non ha un profilo');
  const attributi = new Set(profili.flatMap((p) => p.facts.map((x) => x.attribute)));
  t.diagnostic(`attributi dei profili: ${[...attributi].sort().join(', ')}`);
  // la stessa conoscenza come la leggono la scheda del pannello e il cervello (lib/sbk/conoscenza.mjs)
  const conoscenza = leggiConoscenza(config);
  assert.equal(conoscenza.scartati, 0);
  const diChiara = conoscenzaDi(conoscenza, { nome: 'Chiara Fontana', email: 'chiara.fontana@initech.example' });
  assert.deepEqual([diChiara?.nome, diChiara?.aziende.map((a) => a.valore)], ['Chiara Fontana', ['Initech']], JSON.stringify(diChiara));
  const diGiulia = conoscenzaDi(conoscenza, { nome: 'Giulia Conti', email: 'giulia.conti@globex.example' });
  assert.deepEqual(diGiulia?.canali.map((c) => c.chiave), ['email', 'riunioni'], JSON.stringify(diGiulia));
  assert.ok(diGiulia.canali.every((c) => /^\d{4}-\d{2}-\d{2}$/.test(c.ultimo ?? '')), JSON.stringify(diGiulia.canali));
  assert.equal(conoscenzaDi(conoscenza, { nome: 'Persona Di Prova', email: 'io@esempio.example' }), null, 'il proprietario non ha una scheda');
  t.diagnostic(`conoscenza letta: ${conoscenza.profili.length} persone, Chiara ${diChiara.canali.length} canali, Giulia ${diGiulia.canali.length} canali`);
  // il raffreddamento vero non gira nel container: gli avvisi di oggi restano al pannello, che lo chiede in prova
  assert.equal(fs.existsSync(path.join(datiSbk, 'l3', 'decay', 'cooldown.json')), false);

  const sbk = creaAdattatore(config);
  const chiara = await sbk.persona('Chiara Fontana');
  assert.deepEqual([chiara.nome, chiara.azienda, chiara.email, Boolean(chiara.id)], ['Chiara Fontana', 'Initech', 'chiara.fontana@initech.example', true]);
  assert.equal((await sbk.persona('giulia.conti@globex.example')).nome, 'Giulia Conti');
  await assert.rejects(() => sbk.persona('io@esempio.example'), (e) => e.tipo === 'non-trovato', 'il proprietario non è un contatto');

  // la memoria: il riassunto che SBK ha scritto nella sua cartella, letto senza lanciare niente
  // le interazioni del calendario ci sono (senza, decay si ferma): qui le ha scritte Jarvis con le riunioni, quindi
  // il file vuoto non serve
  assert.equal(esito.calendarioVuoto, false);
  const memoria = leggiMemoria(config);
  assert.equal(memoria.errore, undefined);
  assert.ok(memoria.totale >= 4 && memoria.aggiornata, JSON.stringify({ totale: memoria.totale, aggiornata: memoria.aggiornata }));
  const suaVoce = memoria.persone.find((p) => p.email === 'chiara.fontana@initech.example');
  assert.ok(suaVoce && Number.isFinite(suaVoce.punteggio) && suaVoce.ultimoContatto, JSON.stringify(suaVoce));
  assert.equal(memoria.persone.some((p) => p.email === 'io@esempio.example'), false, 'il proprietario non è nella memoria');
  // il raffreddamento di SBK vero adesso parte (prima si fermava senza il calendario) e si legge
  const freddo = await sbk.raffreddamento();
  assert.ok(Number.isInteger(freddo.totale) && Array.isArray(freddo.righe), JSON.stringify(freddo));
  // l'email e le riunioni sono arrivate nelle sorgenti posta e calendario di SBK, che le ha contate come sue, una volta
  // sola: Giulia ha la sua email e la sua riunione, e niente dalla porta per le sorgenti nuove
  assert.deepEqual([esito.posta?.righe, esito.calendario?.righe, esito.allaPorta], [1, 2, 1]);
  assert.deepEqual(memoria.persone.find((p) => p.email === augusto.email)?.canali.map((c) => `${c.etichetta} ${c.numero}`), ['Dall\'assistente 3'], 'Augusto non resta a zero');
  const sueVoci = memoria.persone.find((p) => p.email === 'giulia.conti@globex.example');
  assert.deepEqual(sueVoci.canali.map((c) => `${c.etichetta} ${c.numero}`), ['Email 1', 'Calendario 1'], JSON.stringify(sueVoci));
  assert.deepEqual((await sbk.persona('Giulia Conti')).conteggi.map((c) => c.etichetta), ['Email', 'Riunioni', 'Sorgenti']);
  // nella cartella dati di SBK non c'è niente dei testi, delle bozze o delle note
  const leggibili = fs.readdirSync(datiSbk, { recursive: true }).filter((n) => /\.(json|jsonl|log)$/.test(n)).map((n) => fs.readFileSync(path.join(datiSbk, n), 'utf8')).join('\n');
  for (const segreto of SEGRETI) assert.equal(leggibili.includes(segreto), false, segreto);

  // un altro giorno: lo storico porta le email recenti con Giulia, nei due versi e in più conversazioni. Prima di
  // riscrivere la conoscenza il container ne salva una copia; la conoscenza riparte da dov'era e cresce
  const oggi = new Date();
  const giulia = { nome: 'Giulia Conti', email: 'giulia.conti@globex.example' };
  aggiungiStorico({ config, adesso: oggi, json: { messaggi: Array.from({ length: 8 }, (_, n) => ({ id: `giulia-${n}`, fonte: 'gmail', verso: n % 2 ? 'ricevuto' : 'inviato', quando: new Date(oggi.getTime() - (n + 1) * 86400000).toISOString(), titolo: `Globex ${n % 4}`, thread: `globex-${n % 4}`, persone: [giulia] })) } });
  const secondo = await preparaSbk({ config, dati, adesso: oggi });
  assert.equal(secondo.ok, true, secondo.errore);
  assert.deepEqual(secondo.gratuiti.map((p) => p.codice === 0 || p.avviso === 'nome composto'), [true, true], JSON.stringify(secondo.gratuiti));
  assert.equal(secondo.pidRimasti, 0, 'il giro di prima non ha lasciato file .pid');
  // la rete di SBK vero letta come la leggono il pannello e il cervello: il proprietario c'è, Giulia ha i suoi legami
  const rete = leggiRete(config);
  assert.ok(rete.proprietario && !rete.assente, JSON.stringify({ proprietario: rete.proprietario }));
  const sommario = riassuntoRete(rete);
  const versoGiulia = presentazioniPer(rete, { nome: 'Giulia Conti', email: 'giulia.conti@globex.example' });
  // Giulia ti scrive: la conosci direttamente; chi si raggiunge solo attraverso altri ha davvero una strada
  assert.equal(versoGiulia?.diretta, true, JSON.stringify(versoGiulia));
  for (const p of sommario.soloTramite.persone) assert.ok(presentazioniPer(rete, p).strade.length >= 1, JSON.stringify(p));
  t.diagnostic(`rete letta: ${sommario.persone} persone, ${sommario.legami} legami, ${sommario.gruppi} gruppi, ${sommario.diretti} dirette, ${sommario.soloTramite.totale} solo attraverso altri, ${sommario.staccate} fuori dalla rete`);
  assert.deepEqual(fs.readdirSync(path.join(datiSbk, 'backups-compaction')).filter((n) => /^jarvis-knowledge-.*\.tar\.gz$/.test(n)).length, 1);
  assert.ok(secondo.conoscenza.persone >= esito.conoscenza.persone && secondo.conoscenza.fatti > esito.conoscenza.fatti, JSON.stringify([esito.conoscenza, secondo.conoscenza]));
  t.diagnostic(resocontoPreparazione(secondo).replaceAll('\n', ' | '));
  assert.equal(fs.existsSync(path.join(datiSbk, 'l3', 'decay', 'cooldown.json')), false);
});

// ---------------------------------------------------------------------------------------------------------------
// La prova dal vivo sul PC, senza Docker, a richiesta: SBK vero lanciato con il suo Python e lo strato di
// compatibilità di sbk-windows/, persone inventate.
//   JARVIS_SBK_NATIVO=1  per accenderla (solo su Windows), con JARVIS_SBK_REPO e JARVIS_SBK_PYTHON
// ---------------------------------------------------------------------------------------------------------------

const sulPc = process.platform === 'win32' && process.env.JARVIS_SBK_NATIVO === '1' && process.env.JARVIS_SBK_REPO && process.env.JARVIS_SBK_PYTHON;

/** Lo stato della cartella del codice di SBK, senza scrivere niente nemmeno nel suo git (`--no-optional-locks`). */
function statoDelCodice(repo) {
  // --ignored=matching e -uall: anche un file nuovo dentro una cartella già ignorata (per esempio un __pycache__)
  return execFileSync('git', ['--no-optional-locks', '-C', repo, 'status', '--porcelain', '--ignored=matching', '--untracked-files=all'], { encoding: 'utf8', windowsHide: true });
}

test('sul PC, senza Docker: due preparazioni di fila con lo strato di compatibilità, e il codice di SBK resta com\'era', { skip: sulPc ? false : 'si accende su Windows con JARVIS_SBK_NATIVO=1, JARVIS_SBK_REPO e JARVIS_SBK_PYTHON' }, async (t) => {
  const repo = process.env.JARVIS_SBK_REPO;
  const cartella = cartellaTemporanea(t, 'jarvis-sbk-pc-');
  const datiSbk = path.join(cartella, 'sbk-dati');
  fs.mkdirSync(datiSbk, { recursive: true });
  fs.writeFileSync(path.join(datiSbk, 'sbk.config.json'), JSON.stringify({ owner: 'Persona Di Prova', own_emails: ['io@esempio.example'], own_names: ['persona di prova'], enabled_sources: [] }));
  const config = normalizzaConfig({
    modo: 'vero',
    pannello: { porta: 0 },
    cartellaDati: 'dati',
    taskManager: { tipo: 'fonti' },
    sbk: { tipo: 'comando', contratto: 'cli', finto: false, comando: [process.env.JARVIS_SBK_PYTHON, path.join(repo, 'tools', 'sbk_cli.py')], cartellaDati: datiSbk, config: path.join(datiSbk, 'sbk.config.json'), tempoMassimoSecondi: 120, contenitore: { repo, motore: 'windows', python: process.env.JARVIS_SBK_PYTHON } },
  }, cartella);
  const dati = datiDiProva(cartella);
  const prima = statoDelCodice(repo);

  const primo = await preparaSbk({ config, dati, adesso: ADESSO });
  assert.equal(primo.ok, true, primo.errore);
  assert.deepEqual(primo.passi.map((p) => p.codice), [0, 0, 0]);
  // sul PC il grafo si salta per scelta (lo strato non l'ha provato), dicendolo
  assert.deepEqual(primo.gratuiti.map((p) => [p.codice === 0 || p.avviso === 'nome composto', p.saltato ?? null]), [[true, null], [true, 'sul PC non è ancora provato, gira nel container']], JSON.stringify(primo.gratuiti));
  // la seconda: su Windows, senza lo strato, ogni passo si fermava alla seconda scrittura dello stesso file
  const secondo = await preparaSbk({ config, dati, adesso: new Date(ADESSO.getTime() + 86400000) });
  assert.equal(secondo.ok, true, secondo.errore);
  assert.deepEqual(secondo.passi.map((p) => p.codice), [0, 0, 0]);
  assert.deepEqual(secondo.gratuiti.map((p) => p.codice === 0 || p.avviso === 'nome composto'), [true, true], JSON.stringify(secondo.gratuiti));
  assert.equal(fs.readdirSync(path.join(datiSbk, 'backups-compaction')).filter((n) => /^jarvis-knowledge-.*\.tar\.gz$/.test(n)).length, 1);
  t.diagnostic(resocontoPreparazione(secondo).replaceAll('\n', ' | '));

  // la stessa memoria e la stessa conoscenza del container
  const sbk = creaAdattatore(config);
  const chiara = await sbk.persona('Chiara Fontana');
  assert.deepEqual([chiara.nome, chiara.azienda, chiara.email], ['Chiara Fontana', 'Initech', 'chiara.fontana@initech.example']);
  await assert.rejects(() => sbk.persona('io@esempio.example'), (e) => e.tipo === 'non-trovato', 'il proprietario non è un contatto');
  const diChiara = conoscenzaDi(leggiConoscenza(config), { nome: 'Chiara Fontana', email: 'chiara.fontana@initech.example' });
  assert.deepEqual(diChiara?.aziende.map((a) => a.valore), ['Initech'], JSON.stringify(diChiara));

  // il codice di SBK non è cambiato (lo stadio della conoscenza prova a scriverci: lo strato glielo nega), niente file
  // compilati accanto allo strato, la casa e la cartella temporanea dei processi stanno nella cartella dati di SBK
  assert.equal(statoDelCodice(repo), prima);
  assert.deepEqual(fs.readdirSync(path.join(RADICE, 'sbk-windows')), ['sitecustomize.py']);
  assert.ok(fs.existsSync(path.join(datiSbk, 'jarvis', 'casa')) && fs.existsSync(path.join(datiSbk, 'jarvis', 'tmp')));
  const registro = fs.readFileSync(path.join(datiSbk, 'l3', 'logs', 'jarvis-prepara.log'), 'utf8');
  assert.doesNotMatch(registro, /FileExistsError|fcntl|ModuleNotFoundError/);
});
