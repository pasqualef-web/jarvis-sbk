// Prove dello storico per SBK: il cervello legge le settimane passate (in sola lettura) e Jarvis ne tiene solo chi,
// quando e su cosa, nel registro di `sbk-ingresso`.
//
// Persone, aziende e messaggi sono INVENTATI. Al posto del cervello c'è il Claude finto (copione «storico»).

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { sessione } from '../cervello/sessione.mjs';
import { frenoVerificato } from '../lib/cervello.mjs';
import { normalizzaConfig, RADICE } from '../lib/config.mjs';
import { apriDati } from '../lib/dati.mjs';
import { ErroreJarvis } from '../lib/errori.mjs';
import { aggiungiRiga } from '../lib/file.mjs';
import { importaMessaggi, importaRiunioni } from '../lib/fonti.mjs';
import { aggiornaIngresso, aggiungiStorico, normalizzaStorico, riassuntoRegistro } from '../lib/sbk/ingresso.mjs';
import { giornoLocale } from '../lib/ore.mjs';
import { esegui } from '../jarvis.mjs';
import { cartellaTemporanea } from './aiuti.mjs';

const CLAUDE_FINTO = path.join(RADICE, 'prove', 'finti', 'claude-finto.mjs');
const ADESSO = new Date('2026-03-12T10:00:00Z');
const SEGRETO = 'TESTO-CHE-NON-DEVE-ENTRARE';
const pausa = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function vero(t) {
  const cartella = cartellaTemporanea(t);
  const grezzo = {
    modo: 'vero',
    pannello: { porta: 0 },
    cartellaDati: path.join(cartella, 'dati-vero'),
    sbk: { tipo: 'nessuno' },
    taskManager: { tipo: 'fonti' },
    cervello: { comando: ['node', CLAUDE_FINTO], argomenti: [] },
    fonti: { connettori: ['posta'], github: { attivo: false } },
  };
  const file = path.join(cartella, 'config.vero.json');
  fs.writeFileSync(file, JSON.stringify(grezzo));
  const config = normalizzaConfig(grezzo, cartella);
  return { cartella, file, config, dati: apriDati(config.cartellaDati) };
}

/** Il cervello acceso e frenato, senza lanciare niente: quello che lo stato di Jarvis vede quando c'è. */
function cervelloAcceso(dati) {
  fs.writeFileSync(path.join(dati.cartella, 'cervello.json'), JSON.stringify({ pid: process.pid, dal: new Date(Date.now() - 60000).toISOString() }));
  aggiungiRiga(path.join(dati.cartella, 'freno.jsonl'), { quando: new Date().toISOString(), esito: 'nega', cosa: 'Bash: echo prova-del-freno-di-jarvis-sbk', motivo: 'Prova del freno riuscita.', prova: true });
}

test('lo storico si controlla campo per campo: solo chi, quando e su cosa; i testi non passano', () => {
  const fa = (giorni) => new Date(ADESSO.getTime() - giorni * 86400000).toISOString();
  const esito = normalizzaStorico({
    riunioni: [
      { id: 'evento-1@calendario.example', titolo: 'Globex term sheet', inizio: fa(10), minuti: 30, descrizione: SEGRETO, link: 'https://riunioni.example/x', partecipanti: [{ nome: 'Giulia Conti', email: 'GIULIA.CONTI@globex.example', note: SEGRETO }, { nome: 'Marco Ferri' }] },
      { id: 'evento-futuro', titolo: 'Acme review', inizio: new Date(ADESSO.getTime() + 2 * 86400000).toISOString(), partecipanti: [{ email: 'mario.rossi@acme.example' }] },
      { id: 'senza-persone', titolo: 'Solo io', inizio: fa(1), partecipanti: [] },
      { id: 'troppo-vecchia', titolo: 'Vecchia', inizio: '2020-01-01T10:00:00Z', partecipanti: [{ email: 'a@b.example' }] },
      { id: 'troppo-avanti', titolo: 'Fra un anno', inizio: '2027-03-12T10:00:00Z', partecipanti: [{ email: 'a@b.example' }] },
      'non un oggetto',
    ],
    messaggi: [
      { id: 'm-1', fonte: 'gmail', verso: 'ricevuto', quando: fa(9), titolo: 'Markup', corpo: SEGRETO, anteprima: SEGRETO, persone: [{ nome: 'Giulia Conti', email: 'giulia.conti@globex.example' }] },
      { id: 'm-2', fonte: 'gmail', verso: 'inviato', quando: fa(8), titolo: '', persone: [{ nome: 'Giulia Conti', email: 'giulia.conti@globex.example' }] },
      { id: 'C9:1700000000.000200', fonte: 'slack', verso: 'ricevuto', quando: fa(2), titolo: 'Messaggio diretto', testo: SEGRETO, persone: [{ nome: 'Chiara Fontana' }] },
      { id: 'x', fonte: 'telegram', verso: 'ricevuto', quando: fa(1), persone: [{ nome: 'A' }] },
      { id: 'y', fonte: 'gmail', verso: 'boh', quando: fa(1), persone: [{ nome: 'A' }] },
      { id: 'z', fonte: 'gmail', verso: 'ricevuto', quando: fa(1), persone: [] },
    ],
    persone: [{ nome: 'Chiara Fontana', email: 'chiara.fontana@initech.example', azienda: 'Initech', ruolo: 'CEO', telefono: '+39 000', note: SEGRETO }, {}],
    altro: SEGRETO,
  }, ADESSO);

  assert.deepEqual(esito.tenute, { riunioni: 2, messaggi: 3, persone: 1 });
  assert.equal(esito.scartate, 4 + 3 + 1);
  const righe = Object.values(esito.interazioni).sort((a, b) => (a.ts < b.ts ? -1 : 1));
  assert.deepEqual(righe.map((r) => [r.kind, r.title, r.participants, r.owner_role, r.status]), [
    ['meeting', 'Globex term sheet', ['giulia.conti@globex.example', 'nome:marco ferri'], 'attendee', 'done'],
    ['message', 'Markup', ['giulia.conti@globex.example'], 'other', 'done'],
    ['message', 'Email', ['giulia.conti@globex.example'], 'author', 'done'],
    ['message', 'Messaggio diretto', ['nome:chiara fontana'], 'other', 'done'],
    ['meeting', 'Acme review', ['mario.rossi@acme.example'], 'attendee', 'open'],
  ]);
  // in più, solo il canale (per sapere in quale sorgente di SBK va), la durata delle riunioni e il thread della posta
  assert.deepEqual(Object.keys(righe[0]).sort(), ['canale', 'kind', 'minuti', 'owner_role', 'participants', 'status', 'title', 'ts']);
  assert.deepEqual(righe.map((r) => r.canale), ['calendario', 'email', 'email', 'slack', 'calendario']);
  const conThread = normalizzaStorico({ messaggi: [
    { id: 'm-1', fonte: 'gmail', verso: 'ricevuto', quando: fa(3), thread: '18c2f0a9b1d4e7aa', persone: [{ email: 'a@b.example' }] },
    { id: 'm-2', fonte: 'gmail', verso: 'ricevuto', quando: fa(3), thread: 'non va bene: ha spazi', persone: [{ email: 'a@b.example' }] },
    { id: 'm-3', fonte: 'slack', verso: 'ricevuto', quando: fa(3), thread: '1700000000.000100', persone: [{ email: 'a@b.example' }] },
  ] }, ADESSO);
  assert.deepEqual(Object.values(conThread.interazioni).map((r) => r.thread ?? null).sort(), ['18c2f0a9b1d4e7aa', null, null], 'il thread si tiene solo per la posta, e solo se è un id');
  assert.deepEqual(esito.persone['chiara.fontana@initech.example'], { nome: 'Chiara Fontana', email: 'chiara.fontana@initech.example', azienda: 'Initech', ruolo: 'CEO' });
  const tutto = JSON.stringify(esito);
  for (const vietato of [SEGRETO, 'https://', '+39', 'evento-1@']) assert.equal(tutto.includes(vietato), false, vietato);

  assert.throws(() => normalizzaStorico([]), ErroreJarvis);
  assert.throws(() => normalizzaStorico({ riunioni: 'no' }), /«riunioni» deve essere un elenco/);
  assert.deepEqual(normalizzaStorico({}).tenute, { riunioni: 0, messaggi: 0, persone: 0 });
});

test('il thread letto con lo storico resta anche quando lo stesso messaggio torna dalla lettura per il pannello', (t) => {
  const { config, dati } = vero(t);
  const giulia = { nome: 'Giulia Conti', email: 'giulia.conti@globex.example' };
  aggiungiStorico({ config, adesso: ADESSO, json: { messaggi: [{ id: 'email-77', fonte: 'gmail', verso: 'ricevuto', quando: '2026-03-11T18:00:00Z', titolo: 'Term sheet markup', thread: '18c2f0a9b1d4e7aa', persone: [giulia] }] } });
  importaMessaggi(dati, { messaggi: [{ id: 'email-77', fonte: 'gmail', persona: giulia, dove: 'Term sheet markup', oggetto: 'Term sheet markup', ricevuto: '2026-03-11T18:00:00Z', bozza: 'ok' }] }, ADESSO);
  const giro = aggiornaIngresso({ config, dati, adesso: ADESSO });
  assert.equal(giro.nuove, 0, 'è lo stesso messaggio');
  const posta = JSON.parse(fs.readFileSync(path.join(giro.cartella, 'posta.json'), 'utf8')).righe;
  assert.deepEqual(posta.map((r) => [r.oggetto, r.thread]), [['Term sheet markup', '18c2f0a9b1d4e7aa']]);
});

test('lo storico si somma al registro senza doppioni con le riunioni e i messaggi già letti per il pannello', (t) => {
  const { config, dati } = vero(t);
  importaRiunioni(dati, { riunioni: [{ id: 'evento-1@calendario.example', titolo: 'Globex term sheet', inizio: '2026-03-12T09:00:00Z', partecipanti: [{ nome: 'Giulia Conti', email: 'giulia.conti@globex.example' }] }] }, ADESSO);
  importaMessaggi(dati, { messaggi: [{ id: 'C1:1700000000.000100', fonte: 'slack', persona: { nome: 'Mario Rossi', email: 'mario.rossi@acme.example' }, dove: '#acme', ricevuto: '2026-03-12T08:00:00Z', bozza: 'ok' }] }, ADESSO);
  assert.equal(aggiornaIngresso({ config, dati, adesso: ADESSO }).interazioni, 2);

  const primo = aggiungiStorico({ config, adesso: ADESSO, json: {
    riunioni: [
      { id: 'evento-1@calendario.example', titolo: 'Globex term sheet', inizio: '2026-03-12T09:00:00Z', partecipanti: [{ email: 'giulia.conti@globex.example' }] },
      { id: 'evento-0', titolo: 'Kickoff', inizio: '2026-02-20T09:00:00Z', partecipanti: [{ nome: 'Tom Baker', email: 'tom.baker@acme.example' }] },
    ],
    messaggi: [{ id: 'C1:1700000000.000100', fonte: 'slack', verso: 'ricevuto', quando: '2026-03-12T08:00:00Z', titolo: '#acme', persone: [{ email: 'mario.rossi@acme.example' }] }],
  } });
  assert.deepEqual([primo.nuove, primo.interazioni, primo.contatti], [1, 3, 3], 'la stessa riunione e lo stesso messaggio non entrano due volte');
  // un secondo pezzo si somma
  const secondo = aggiungiStorico({ config, adesso: ADESSO, json: { messaggi: [{ id: 'm-9', fonte: 'gmail', verso: 'inviato', quando: '2026-03-01T08:00:00Z', titolo: 'Proposta', persone: [{ nome: 'Tom Baker', email: 'tom.baker@acme.example' }] }] } });
  assert.deepEqual([secondo.nuove, secondo.interazioni, secondo.contatti], [1, 4, 3]);
  const righe = (nome) => JSON.parse(fs.readFileSync(path.join(secondo.cartella, nome), 'utf8')).righe;
  // Tom resta fra i contatti (nome, azienda, ruolo), ma la sua riunione e la sua email vanno nelle sorgenti posta e
  // calendario di SBK, non anche alla porta: così non contano due volte
  assert.deepEqual(righe('contatti.json').find((c) => c.email === 'tom.baker@acme.example'), { name: 'Tom Baker', email: 'tom.baker@acme.example', company: '', title: '', first_seen: '', last_seen: '', interactions: 0 });
  assert.deepEqual(righe('posta.json'), [{ ts: '2026-03-01T08:00:00.000Z', verso: 'inviato', persone: ['tom.baker@acme.example'], oggetto: 'Proposta', thread: '' }]);
  assert.deepEqual(righe('calendario.json').map((r) => [r.titolo, r.persone]), [['Kickoff', ['tom.baker@acme.example']], ['Globex term sheet', ['giulia.conti@globex.example']]]);
  assert.deepEqual(righe('interazioni.json').map((r) => r.title), ['#acme']);
});

test('il comando «storico»: lo chiede la persona, in modalità vero, con il cervello acceso e frenato; un solo ordine aperto', async (t) => {
  const { config, dati, cartella } = vero(t);
  const comando = (argomenti, ambiente = {}) => esegui(argomenti, { config, ambiente });
  await assert.rejects(() => comando(['storico'], { JARVIS_SBK_CONFIG: 'x' }), (e) => e.codice === 3 && /non il cervello/.test(e.message));
  await assert.rejects(() => comando(['storico']), /Il cervello è spento/);
  fs.writeFileSync(path.join(dati.cartella, 'cervello.json'), JSON.stringify({ pid: process.pid, dal: new Date(Date.now() - 60000).toISOString() }));
  await assert.rejects(() => comando(['storico']), /non ha ancora dimostrato di essere attivo/);
  cervelloAcceso(dati);
  for (const sbagliate of [['--settimane', '0'], ['--settimane', '13'], ['--settimane', 'tante'], ['--settimane', '2.5']]) {
    await assert.rejects(() => comando(['storico', ...sbagliate]), /da 1 a 12/, sbagliate.join(' '));
  }
  const detto = await comando(['storico', '--settimane', '6']);
  assert.match(detto, /^Ordine «storico» per il cervello \([a-z0-9]+\): le ultime 6 settimane, dal \d{4}-\d{2}-\d{2}\. Quando ha finito lo dice in chat\. Dopo l'ultimo pezzo lancia «node jarvis\.mjs sbk-prepara --vero»\.$/);
  const [ordine] = dati.ordiniPerCervello();
  assert.deepEqual([ordine.tipo, ordine.per, ordine.settimane], ['storico', 'cervello', 6]);
  assert.equal(Math.round((new Date(ordine.a) - new Date(ordine.da)) / 86400000), 42);
  assert.match(await comando(['storico']), new RegExp(`\\(${ordine.id}\\)`), 'un secondo «storico» restituisce quello aperto');
  assert.equal(dati.ordiniPerCervello().length, 1);
  const elenco = await comando(['ordini']);
  assert.match(elenco, /· storico · nuovo ·[\s\S]*Leggi per SBK lo storico delle ultime 6 settimane[\s\S]*\.claude\/skills\/storico\/SKILL\.md[\s\S]*MAI il testo dei messaggi o delle email\./);

  const esempio = normalizzaConfig({ modo: 'esempio', cartellaDati: 'dati' }, cartella);
  await assert.rejects(() => esegui(['storico'], { config: esempio, ambiente: {} }), /solo in modalità vero/);
});

test('«fonte storico» toglie il file letto solo se sta nella cartella di lavoro del cervello', async (t) => {
  const { config, cartella } = vero(t);
  const lavori = path.join(cartella, 'cervello', 'lavori');
  fs.mkdirSync(lavori, { recursive: true });
  const dato = JSON.stringify({ riunioni: [{ id: 'e1', titolo: 'Call', inizio: '2026-03-10T09:00:00Z', partecipanti: [{ email: 'a@b.example' }] }] });
  const dentro = path.join(lavori, 'storico-calendario.json');
  fs.writeFileSync(dentro, dato);
  const detto = await esegui(['fonte', 'storico', dentro], { config, ambiente: {} });
  assert.match(detto, /^Storico per SBK: 1 riunioni, 0 messaggi e 0 persone tenuti, 0 scartati\. Nel registro ora: 1 interazioni \(1 nuove\), 1 persone\. Il file storico-calendario\.json è stato tolto da lavori\/\.$/);
  assert.equal(fs.existsSync(dentro), false);
  const fuori = path.join(cartella, 'storico-fuori.json');
  fs.writeFileSync(fuori, dato);
  assert.doesNotMatch(await esegui(['fonte', 'storico', fuori], { config, ambiente: {} }), /tolto/);
  assert.equal(fs.existsSync(fuori), true);
  const altroNome = path.join(lavori, 'task.json');
  fs.writeFileSync(altroNome, dato);
  await esegui(['fonte', 'storico', altroNome], { config, ambiente: {} });
  assert.equal(fs.existsSync(altroNome), true, 'si toglie solo un file che si chiama storico…');
});

test('dall\'inizio alla fine con il cervello finto: Jarvis chiede lo storico, il cervello lo legge, il registro lo tiene senza testi', async (t) => {
  const { cartella, file, config } = vero(t);
  const lavori = path.join(cartella, 'lavori-finti');
  fs.mkdirSync(lavori);
  const fine = sessione({ config, fileConfig: file, ambiente: { ...process.env, FINTO_CLAUDE_COPIONE: 'storico', FINTO_CLAUDE_LAVORI: lavori }, stdio: 'ignore' });
  const dati = apriDati(config.cartellaDati);
  for (let i = 0; i < 100 && !frenoVerificato(dati); i += 1) await pausa(100);
  assert.equal(frenoVerificato(dati), true);
  await esegui(['storico', '--settimane', '4'], { config, ambiente: {} });
  assert.equal(await fine, 0);

  const ordini = fs.readdirSync(path.join(config.cartellaDati, 'ordini')).map((n) => JSON.parse(fs.readFileSync(path.join(config.cartellaDati, 'ordini', n), 'utf8')));
  assert.deepEqual(ordini.map((o) => [o.tipo, o.stato]), [['storico', 'fatto']]);
  assert.ok(dati.chat(10).some((m) => /^Storico per SBK \(cervello finto\)/.test(m.testo)), 'l\'esito arriva in chat');
  const cartellaIngresso = path.join(config.cartellaDati, 'sbk-ingresso');
  const righe = (nome) => JSON.parse(fs.readFileSync(path.join(cartellaIngresso, nome), 'utf8')).righe;
  const contatti = righe('contatti.json');
  // le due email e le due riunioni nelle sorgenti posta e calendario di SBK, il messaggio Slack alla porta
  assert.deepEqual([righe('posta.json').length, righe('calendario.json').length, righe('interazioni.json').length, contatti.length], [2, 2, 1, 4]);
  assert.deepEqual(righe('posta.json').map((r) => r.verso), ['ricevuto', 'inviato']);
  assert.deepEqual(contatti.map((c) => c.name).sort(), ['Chiara Fontana', 'Giulia Conti', 'Marco Ferri', 'Mario Rossi']);
  assert.equal(contatti.find((c) => c.name === 'Chiara Fontana').company, 'Initech');
  const scritto = fs.readdirSync(cartellaIngresso).map((n) => fs.readFileSync(path.join(cartellaIngresso, n), 'utf8')).join('\n');
  assert.equal(scritto.includes(SEGRETO), false, 'nessun testo nel registro né nei file per SBK');
  // nel pannello lo storico non entra: riunioni e messaggi di oggi restano quelli letti per il pannello
  assert.deepEqual([dati.leggiRiunioni().length, dati.leggiBozze().length], [0, 0]);
});

test('lo storico lungo a pezzi: --salta sposta la finestra indietro; uno alla volta; i tre pezzi uno dopo l\'altro', async (t) => {
  const { config, dati } = vero(t);
  const comando = (argomenti) => esegui(argomenti, { config, ambiente: {} });
  cervelloAcceso(dati);
  const giorniFa = (iso) => Math.round((Date.now() - new Date(iso)) / 86400000) || 0;
  // finestre sbagliate e parole in più: errori, anche con uno storico già aperto
  const sbagliate = [['--salta', '-1'], ['--salta', '1.5'], ['--salta', 'x'], ['--settimane', '4', '--salta', '9']];
  for (const a of sbagliate) await assert.rejects(() => comando(['storico', ...a]), /non si va oltre le 12 settimane indietro/, a.join(' '));
  await assert.rejects(() => comando(['storico', '--settimane', '4', 'salta', '4']), (e) => e.codice === 2 && /Non so cosa vuol dire «salta 4»/.test(e.message));
  // il primo pezzo: le ultime 4 settimane
  assert.match(await comando(['storico', '--settimane', '4']), /: le ultime 4 settimane, dal /);
  const [primo] = dati.ordiniPerCervello();
  assert.deepEqual([giorniFa(primo.da), giorniFa(primo.a), primo.salta], [28, 0, undefined]);
  for (const a of [...sbagliate, ['--settimane', '40']]) await assert.rejects(() => comando(['storico', ...a]), /settimane/, `con uno aperto: ${a.join(' ')}`);
  // uno alla volta: il pezzo dopo, chiesto adesso, è quello aperto, e lo si dice
  assert.match(await comando(['storico', '--settimane', '4', '--salta', '4']), new RegExp(`\\(${primo.id}\\): le ultime 4 settimane, .*C'era già uno storico aperto: è questo\\.`));
  dati.prendiOrdine(primo.id);
  dati.chiudiOrdine(primo.id, { stato: 'fatto', esito: 'Storico per SBK: 1 riunioni, 0 messaggi, 1 persone.' });
  // il secondo e il terzo, uno dopo l'altro: le finestre si toccano (8 e 4, 12 e 8 settimane fa)
  assert.match(await comando(['storico', '--settimane', '4', '--salta', '4']), /^Ordine «storico» per il cervello \([a-z0-9]+\): 4 settimane, dal \d{4}-\d{2}-\d{2} al \d{4}-\d{2}-\d{2}\. Quando ha finito/);
  const [secondo] = dati.ordiniPerCervello();
  assert.deepEqual([secondo.settimane, secondo.salta, giorniFa(secondo.da), giorniFa(secondo.a)], [4, 4, 56, 28]);
  assert.match(await comando(['ordini']), /Leggi per SBK lo storico di 4 settimane, da \S+ a \S+, giorni di confine compresi: la finestra finisce 4 settimane fa, da lì a oggi non leggere\. In sola lettura\./);
  dati.prendiOrdine(secondo.id);
  dati.chiudiOrdine(secondo.id, { stato: 'fatto', esito: 'ok' });
  await comando(['storico', '--settimane', '4', '--salta', '8']);
  const [terzo] = dati.ordiniPerCervello();
  assert.deepEqual([terzo.salta, giorniFa(terzo.da), giorniFa(terzo.a)], [8, 84, 56]);
});

test('un pezzo dello storico interrotto: preso da un cervello poi ripartito si chiude, e rifatto non dà doppioni', async (t) => {
  const { config, dati } = vero(t);
  const comando = (argomenti) => esegui(argomenti, { config, ambiente: {} });
  cervelloAcceso(dati);
  await comando(['storico', '--settimane', '4', '--salta', '4']);
  const [pezzo] = dati.ordiniPerCervello();
  // il cervello lo prende e passa un file, poi si ferma
  assert.ok(dati.prendiOrdine(pezzo.id));
  const meta = { riunioni: [{ id: 'ev-1', titolo: 'Kickoff', inizio: new Date(Date.now() - 40 * 86400000).toISOString(), partecipanti: [{ nome: 'Tom Baker', email: 'tom.baker@acme.example' }] }] };
  assert.equal(aggiungiStorico({ config, json: meta }).interazioni, 1);
  // il cervello è ancora quello di prima: lo stesso pezzo resta suo, e si dice
  assert.match(await comando(['storico', '--settimane', '4', '--salta', '4']), /C'era già uno storico aperto/);
  // il cervello riparte (una sessione nuova, più tardi): il pezzo preso prima nessuno lo finirà, si chiude da solo
  fs.writeFileSync(path.join(dati.cartella, 'cervello.json'), JSON.stringify({ pid: process.pid, dal: new Date(Date.now() + 1000).toISOString() }));
  // la sessione nuova rifà la prova del freno
  aggiungiRiga(path.join(dati.cartella, 'freno.jsonl'), { quando: new Date(Date.now() + 2000).toISOString(), esito: 'nega', cosa: 'Bash: echo prova-del-freno-di-jarvis-sbk', motivo: 'Prova del freno riuscita.', prova: true });
  const detto = await comando(['storico', '--settimane', '4', '--salta', '4']);
  assert.doesNotMatch(detto, /C'era già/);
  assert.equal(dati.leggiOrdine(pezzo.id).stato, 'bloccato');
  assert.match(dati.leggiOrdine(pezzo.id).esito, /Il cervello è ripartito mentre leggeva questo pezzo/);
  assert.notEqual(dati.ordiniPerCervello()[0].id, pezzo.id);
  // rifatto: la riunione già letta non entra di nuovo, l'email nuova sì
  const tutto = aggiungiStorico({ config, json: { ...meta, messaggi: [{ id: 'm-1', fonte: 'gmail', verso: 'ricevuto', quando: new Date(Date.now() - 35 * 86400000).toISOString(), titolo: 'Proposta', persone: [{ email: 'tom.baker@acme.example' }] }] } });
  assert.deepEqual([tutto.nuove, tutto.interazioni], [1, 2]);
  // «stato» dice quanto c'è nel registro per SBK, ognuno con il suo periodo: solo numeri e date
  const stato = await comando(['stato']);
  assert.match(stato, /\nPer SBK \(registro\): 1 riunioni \(dal \d{4}-\d{2}-\d{2} al \d{4}-\d{2}-\d{2}\), 1 messaggi \(dal \d{4}-\d{2}-\d{2} al \d{4}-\d{2}-\d{2}\), 0 altri contatti; 1 persone/);
  assert.doesNotMatch(stato, /Tom|Baker|acme|Kickoff|Proposta/);
});

test('il riassunto del registro: per chiave, con il giorno locale, e le persone come le conta SBK', () => {
  const r = riassuntoRegistro({
    persone: { 'tom@acme.example': { nome: 'Tom Baker', email: 'tom@acme.example' }, 'nome:tom baker': { nome: 'Tom Baker', email: '' }, 'nome:ada': { nome: 'Ada', email: '' } },
    interazioni: {
      'riunione:1': { ts: '2026-03-10T10:00:00.000Z', kind: 'meeting' },
      'riunione:2': { ts: '2026-03-12T10:00:00.000Z', kind: 'meeting' },
      'messaggio:1': { ts: '2026-02-01T10:00:00.000Z', kind: 'message' },
      'scheda:1': { ts: '2026-03-10T12:00:00.000Z', kind: 'meeting' },
      'rotta': { ts: 'ieri' },
    },
  });
  const giorno = (iso) => giornoLocale(new Date(iso));
  assert.deepEqual(r, {
    riunioni: { n: 2, dal: giorno('2026-03-10T10:00:00.000Z'), al: giorno('2026-03-12T10:00:00.000Z') },
    messaggi: { n: 1, dal: giorno('2026-02-01T10:00:00.000Z'), al: giorno('2026-02-01T10:00:00.000Z') },
    altre: 1,
    persone: 2,
  });
  assert.deepEqual(riassuntoRegistro(null), { riunioni: { n: 0, dal: null, al: null }, messaggi: { n: 0, dal: null, al: null }, altre: 0, persone: 0 });
});
