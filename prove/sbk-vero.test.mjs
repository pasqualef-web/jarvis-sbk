// Prove dell'adattatore per SBK VERO (`lib/sbk/vero.mjs`) e della regola «di SBK si usano solo le letture».
//
// Nessuna prova lancia SBK vero: al suo posto c'è `sbk-finto/sbk-cli.mjs`, un sostituto che parla come il comando
// vero (stessi comandi, stesse forme, stessi codici) e che annota ogni chiamata ricevuta. Le forme d'uscita usate
// qui sono quelle del codice di SBK 0.1.0; quella di `lookup --json` è copiata da una risposta vera del comando,
// avuta su persone inventate.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { avvia } from '../avvia.mjs';
import { normalizzaConfig, RADICE } from '../lib/config.mjs';
import { apriDati } from '../lib/dati.mjs';
import { ErroreSbk } from '../lib/errori.mjs';
import { importaScheda, importaTask } from '../lib/fonti.mjs';
import { giudica, zone } from '../lib/freno.mjs';
import { creaGiro } from '../lib/giro.mjs';
import { creaEsecutore } from '../lib/ordini.mjs';
import { creaAdattatore } from '../lib/sbk/adattatore.mjs';
import { ambienteSbk, FORME, leggiJsonDiSbk, permessa, raffreddamentoDaSbk, schedaDaSbk, taskDaSbk } from '../lib/sbk/vero.mjs';
import { cartellaTemporanea, orologioFinto } from './aiuti.mjs';

const SBK_CLI_FINTO = path.join(RADICE, 'sbk-finto', 'sbk-cli.mjs');

/** La risposta vera di `sbk lookup "Giulia Conti" --json` (SBK 0.1.0 su Windows, persone inventate), così com'è uscita. */
const LOOKUP_VERO = `{
  "email": "giulia.conti@globex.example",
  "found": true,
  "name": "Giulia Conti",
  "person_id": "p_2ea00d22",
  "organization": "Globex",
  "job_title": "",
  "score": 21.8,
  "source_count": 1,
  "is_internal": false,
  "email_total_msgs": 0,
  "email_last_seen": "",
  "last_contact": "2026-11-25 15:42:51+00:00",
  "last_contact_source": "jarvis-prova",
  "cal_last_seen": "",
  "slack_last_seen": "NaT",
  "cal_events": 0,
  "plaud_meetings": 0,
  "tactiq_meetings": 0,
  "attio_connection_strength": "",
  "attio_sourcing_stage": "",
  "attio_notes_count": 0,
  "linkedin_url": ""
}
`;

/** Il mondo del sostituto: persone e aziende inventate, nelle forme di SBK vero. */
const MONDO = {
  persone: [
    { name: 'Giulia Conti', email: 'giulia.conti@globex.example', person_id: 'p_2ea00d22', organization: 'Globex', job_title: 'Head of Partnerships', score: 81.24, source_count: 3, email_total_msgs: 46, cal_events: 5, last_contact: '2026-03-11 09:14:00+00:00', last_contact_source: 'email', last_thread_subject: 'Term sheet markup', last_thread_date: '2026-03-11 09:14:00+00:00', relationship_facts: [{ type: 'role', predicate: 'works at', subject: 'Giulia Conti', object: 'Globex', context: '', confidence: 0.9 }] },
    { name: 'Chiara Fontana', email: 'chiara.fontana@initech.example', person_id: 'p_77aa0011', organization: '', score: 64, last_contact: 'NaT' },
  ],
  tasks: [
    { type: 'action_item', title: 'Send the revised quote', person: 'Giulia Conti', person_email: 'giulia.conti@globex.example', deadline: '2026-03-13', urgency: '1-2gg', context: {}, what_unlocks: 'Chiude il rinnovo con Globex', source: 'nlp', external_id: 'ai:42', person_tier: 'inner', priority_score: 72.6, quadrant: 'Q1' },
    { type: 'decay_reconnect', title: 'Reconnect with Chiara Fontana', person: 'Chiara Fontana', person_email: 'chiara.fontana@initech.example', deadline: null, urgency: '>7gg', context: {}, what_unlocks: '', source: 'decay', external_id: 'un id con spazi / e simboli', person_tier: 'sympathy', priority_score: 40, quadrant: 'Q2' },
    { type: 'tipo_nuovo', title: '   ', person: '', priority_score: 10, quadrant: 'Q9' },
  ],
  decay: [{ name: 'Chiara Fontana', tier: 'sympathy', score: 64, days: 61, expected: 14, decay: 73.8 }],
};

/** Una configurazione con SBK «vero» (il sostituto che parla come lui), su file e cartelle temporanee. */
function conSbkVero(t, { modo = 'vero', mondo = MONDO, extra = {} } = {}) {
  const cartella = cartellaTemporanea(t);
  const datiSbk = path.join(cartella, 'sbk-data');
  fs.mkdirSync(datiSbk, { recursive: true });
  if (mondo) fs.writeFileSync(path.join(datiSbk, 'mondo-cli.json'), JSON.stringify(mondo));
  const config = normalizzaConfig(
    {
      modo,
      pannello: { porta: 0 },
      cartellaDati: 'dati',
      sbk: { tipo: 'comando', contratto: 'cli', finto: true, comando: ['node', SBK_CLI_FINTO], cartellaDati: 'sbk-data', config: 'sbk-data/sbk.config.json', tempoMassimoSecondi: 30 },
      taskManager: { tipo: modo === 'vero' ? 'fonti' : 'nessuno' },
      ...extra,
    },
    cartella,
  );
  const chiamate = () => {
    try {
      return fs.readFileSync(path.join(datiSbk, 'chiamate.jsonl'), 'utf8').trim().split('\n').map((r) => JSON.parse(r));
    } catch {
      return [];
    }
  };
  return { cartella, config, datiSbk, chiamate, sbk: creaAdattatore(config) };
}

test('le sole forme con cui si lancia SBK vero: letture, con le opzioni che le tengono innocue', () => {
  assert.deepEqual(FORME.persona('Giulia Conti'), ['lookup', 'Giulia Conti', '--json']);
  assert.deepEqual(FORME.task(), ['tasks', '--json', '--dry-run']);
  assert.deepEqual(FORME.raffreddamento(), ['decay', '--dry-run']);
  for (const forma of [FORME.persona('x'), FORME.task(), FORME.raffreddamento(), FORME.aiuto()]) assert.equal(permessa(forma), true, forma.join(' '));

  const vietate = [
    ['pipeline'], ['pipeline', '--propagate'], ['pipeline', '--dry-run'], ['monitor'], ['monitor', '--once', 'slack'], // la pipeline in coda scrive sul calendario, il monitor manda messaggi
    ['decay'], ['decay', '--budget', '5'], ['decay', '--dry-run', '--verbose'], // senza --dry-run consuma gli avvisi
    ['tasks'], ['tasks', '--json'], ['tasks', '--dry-run'], // senza --dry-run scrive il file del giorno
    ['brief'], ['brief', '--dry-run'], ['draft', '--to', 'a@b.example', '--context', 'x'], ['draft', '--to', 'a@b.example', '--context', 'x', '--dry-run'], // chiamano un modello
    ['search', 'term sheet'], ['search', 'term sheet', '--no-synthesis'], // la ricerca resta spenta
    ['lookup', 'Mario Rossi'], ['lookup', '--json'], ['lookup', '--json', '--json'], ['lookup', '-x', '--json'], ['lookup', 'Mario', '--json', '--verbose'],
    ['--help', 'pipeline'], [], ['lookup', 42, '--json'], null, 'lookup x --json',
  ];
  for (const forma of vietate) assert.equal(permessa(forma), false, JSON.stringify(forma));
});

test('al processo di SBK non arrivano chiavi di modelli né consensi: non potrebbe chiamarne uno nemmeno per sbaglio', (t) => {
  const { config, datiSbk } = conSbkVero(t);
  const sporco = { PATH: 'x', Path: 'y', ANTHROPIC_API_KEY: 'k', anthropic_base_url: 'u', OPENAI_API_KEY: 'k', DEEPSEEK_API_KEY: 'k', GOOGLE_API_KEY: 'k', GEMINI_API_KEY: 'k', SBK_MONITOR_MODEL: '1', SBK_ALLOW_SPEND: '1', SBK_CONTAINERIZED: '1', SBK_DATA_ROOT: 'altrove', CLAUDE_CONFIG_DIR: 'c', ALTRO: 'resta' };
  assert.deepEqual(ambienteSbk(config, sporco), {
    PATH: 'x', Path: 'y', ALTRO: 'resta',
    SBK_DATA_ROOT: datiSbk, SBK_CHIAVI_ANTHROPIC: 'spente', PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8', PYTHONDONTWRITEBYTECODE: '1', NO_COLOR: '1', SBK_CONFIG: path.join(datiSbk, 'sbk.config.json'),
  });
});

test('la scheda di una persona dal JSON vero di SBK: quello che SBK non sa resta vuoto', () => {
  const scheda = schedaDaSbk(leggiJsonDiSbk(LOOKUP_VERO, 'lookup'));
  assert.deepEqual(scheda, {
    id: 'p_2ea00d22', nome: 'Giulia Conti', azienda: 'Globex', email: 'giulia.conti@globex.example', punteggio: 21.8, ultimoContatto: '2026-11-25',
    conteggi: [{ etichetta: 'Sorgenti', numero: 1, unita: 'che la conoscono' }], alias: [], storia: null,
    fonteUltimoContatto: 'jarvis-prova', interna: false, fatti: [],
  });
  assert.equal(scheda.provvisoria, undefined, 'una scheda di SBK non è provvisoria');

  // Python scrive NaN e Infinity senza virgolette, e le date vuote come "NaT": niente di questo arriva al pannello
  const strano = leggiJsonDiSbk('avviso prima del JSON\n{"found": true, "name": "Mario Rossi", "person_id": "id con spazi", "email": "non-una-email", "score": NaN, "cal_events": Infinity, "organization": "nan", "last_contact": "NaT", "job_title": "None", "x": [NaN, -Infinity]}', 'lookup');
  assert.deepEqual(schedaDaSbk(strano), { id: null, nome: 'Mario Rossi', azienda: null, email: null, punteggio: null, ultimoContatto: null, conteggi: [], alias: [], storia: null, fonteUltimoContatto: null, interna: false, fatti: [] });
  assert.throws(() => leggiJsonDiSbk('non è json', 'lookup'), (e) => e instanceof ErroreSbk && e.tipo === 'formato');
  assert.throws(() => leggiJsonDiSbk('[1, 2]', 'lookup'), (e) => e.tipo === 'formato');
  assert.throws(() => schedaDaSbk({ found: false, email: 'x@y.example' }), (e) => e.tipo === 'formato');
  // testo che sembra codice resta testo, tagliato
  const ostile = schedaDaSbk({ found: true, name: '<img src=x onerror=alert(1)>\u001b[31m Rossi', job_title: 'x'.repeat(500), organization: 'Acme' });
  assert.equal(ostile.nome, '<img src=x onerror=alert(1)> Rossi');
  assert.equal(ostile.storia.ruoli[0].valore.length, 120);
});

test('i task dal JSON vero di SBK: tipi tradotti, identificativi sicuri, quelli senza titolo scartati', () => {
  const esito = taskDaSbk({ date: '2026-03-12', tasks: MONDO.tasks });
  assert.equal(esito.data, '2026-03-12');
  assert.equal(esito.scartati, 1);
  assert.deepEqual(esito.task[0], { id: 'ai:42', titolo: 'Send the revised quote', tipo: 'action_item', quadrante: 'Q1', punteggio: 73, scadenza: '2026-03-13', persona: 'Giulia Conti', perche: 'Chiude il rinnovo con Globex', fatto: false, riunione: null, email: null });
  assert.equal(esito.task[1].tipo, 'reconnect');
  assert.match(esito.task[1].id, /^sbk_[0-9a-f]{16}$/, 'un id che non può stare in un indirizzo viene sostituito con uno fisso');
  assert.equal(taskDaSbk({ tasks: MONDO.tasks }).task[1].id, esito.task[1].id, 'sempre lo stesso');
  assert.deepEqual([esito.task[1].scadenza, esito.task[1].perche], [null, null]);
  assert.deepEqual(taskDaSbk({ date: 'boh', tasks: [] }), { data: null, task: [], scartati: 0 });
  assert.throws(() => taskDaSbk({ nope: [] }), (e) => e instanceof ErroreSbk && e.tipo === 'formato');
});

test('il raffreddamento dalle righe del registro di SBK', () => {
  const registro = [
    '2026-03-12 09:00:02,500 [sbk-l3-decay] INFO Eligible contacts: 412',
    '2026-03-12 09:00:02,900 [sbk-l3-decay] INFO DECAY ALERTS — 2026-03-12 — 2 of 23 candidates (budget: 5)',
    '2026-03-12 09:00:02,900 [sbk-l3-decay] INFO   [1] Chiara Fontana (sympathy) — Score: 64.0 | Days since contact: 61 | Expected gap: 14.0d | Decay: 73.8% | Reason: Contact gap 4.4x normal rhythm (61d vs 14d expected)',
    '2026-03-12 09:00:02,900 [sbk-l3-decay] INFO   [2] Paolo Riva (active) — Score: 30.5 | Days since contact: 40 | Expected gap: 0.0d | Decay: 10.0% | Reason: x',
    '2026-03-12 09:00:02,901 [sbk-l3-decay] INFO Summary: 388 tracked | inner: 3 | sympathy: 11 | affinity: 40 | active: 334',
  ].join('\r\n');
  assert.deepEqual(raffreddamentoDaSbk(registro), { totale: 412, righe: [{ nome: 'Chiara Fontana', cerchia: 'sympathy', rapporto: 4.4, stato: '61 giorni senza contatti', livello: 'freddo' }], avvisi: null });
  assert.deepEqual(raffreddamentoDaSbk('2026-03-12 09:00:02,900 [sbk-l3-decay] INFO No decay alerts for 2026-03-12. All relationships within expected rhythm.'), { totale: 0, righe: [], avvisi: null });
});

test('con il comando lanciato davvero (il sostituto che parla come SBK vero): scheda, task, raffreddamento', async (t) => {
  const { sbk, chiamate } = conSbkVero(t);
  assert.deepEqual(await sbk.verifica(), { ok: true, versione: null });

  const giulia = await sbk.persona('Giulia Conti');
  assert.deepEqual([giulia.id, giulia.nome, giulia.azienda, giulia.punteggio, giulia.ultimoContatto, giulia.fonteUltimoContatto], ['p_2ea00d22', 'Giulia Conti', 'Globex', 81.2, '2026-03-11', 'email']);
  assert.deepEqual(giulia.conteggi, [{ etichetta: 'Email', numero: 46, unita: 'messaggi' }, { etichetta: 'Riunioni', numero: 5, unita: 'incontri' }, { etichetta: 'Sorgenti', numero: 3, unita: 'che la conoscono' }]);
  assert.deepEqual(giulia.storia, { cerchia: null, ruoli: [{ valore: 'Head of Partnerships', azienda: 'Globex', fonte: null, affidabilita: null, da: null, a: null, sostituitoDa: null }], promesse: [], contatti: [{ quando: '2026-03-11', fonte: 'email', titolo: 'Term sheet markup' }], settimane: [] });
  assert.deepEqual(giulia.fatti, ['Giulia Conti works at Globex']);
  assert.equal((await sbk.persona('chiara.fontana@initech.example')).nome, 'Chiara Fontana', 'anche per email');
  // un nome che comincia con un trattino non diventa mai un'opzione
  await assert.rejects(() => sbk.persona('--json'), (e) => e instanceof ErroreSbk && e.tipo === 'non-trovato');
  await assert.rejects(() => sbk.persona('Nessuno Inesistente'), (e) => e instanceof ErroreSbk && e.tipo === 'non-trovato' && e.http === 404 && /SBK non conosce nessuno che si chiami «Nessuno Inesistente»/.test(e.message));

  const task = await sbk.task();
  assert.deepEqual(task.task.map((x) => [x.id.slice(0, 4), x.tipo, x.titolo]), [['ai:4', 'action_item', 'Send the revised quote'], ['sbk_', 'reconnect', 'Reconnect with Chiara Fontana']]);
  assert.deepEqual((await sbk.raffreddamento()).righe.map((r) => [r.nome, r.rapporto, r.livello]), [['Chiara Fontana', 4.4, 'freddo']]);

  // quello che in SBK chiama un modello resta spento, e lo dice: nessun comando parte
  for (const [cosa, schema] of [[() => sbk.cerca('term sheet'), /La ricerca di SBK in questa versione resta spenta/], [() => sbk.bozza('Giulia Conti'), /La bozza di SBK in questa versione resta spenta: chiama un modello/], [() => sbk.giorno(), /Il brief di SBK/]]) {
    await assert.rejects(cosa, (e) => e instanceof ErroreSbk && e.tipo === 'non-disponibile' && schema.test(e.message));
  }
  assert.deepEqual(await sbk.daRispondere(), { email: [] });

  // quello che è arrivato a SBK: solo forme di sola lettura, in UTF-8, senza chiavi, con la sua configurazione
  const viste = chiamate();
  assert.deepEqual([...new Set(viste.map((c) => c.argomenti[0]))].sort(), ['--help', 'decay', 'lookup', 'tasks']);
  assert.ok(viste.length >= 7);
  assert.ok(viste.every((c) => c.scrive === false), 'nessuna forma che scrive o chiama un modello');
  assert.ok(viste.every((c) => c.pericolose.length === 0 && c.utf8 === '1' && c.config.endsWith('sbk.config.json')));
  assert.deepEqual(viste.find((c) => c.argomenti[0] === 'decay').argomenti, ['decay', '--dry-run']);
  assert.deepEqual(viste.find((c) => c.argomenti[0] === 'tasks').argomenti, ['tasks', '--json', '--dry-run']);
});

test('SBK vero senza i dati preparati, o senza calendario: lo dice, non è un guasto', async (t) => {
  const senzaDati = conSbkVero(t, { mondo: null });
  await assert.rejects(() => senzaDati.sbk.persona('Giulia Conti'), (e) => e instanceof ErroreSbk && e.tipo === 'non-disponibile' && /non ha ancora i dati su cui cercare le persone/.test(e.message));
  const senzaCalendario = conSbkVero(t, { mondo: { ...MONDO, calendario: false } });
  await assert.rejects(() => senzaCalendario.sbk.raffreddamento(), (e) => e instanceof ErroreSbk && e.tipo === 'non-disponibile' && /non ha i dati del calendario/.test(e.message));
  // il comando che non si trova: SBK non raggiungibile
  const cartella = cartellaTemporanea(t);
  const rotta = normalizzaConfig({ sbk: { tipo: 'comando', contratto: 'cli', comando: ['programma-che-non-esiste-xyz'], cartellaDati: 'x' } }, cartella);
  await assert.rejects(() => creaAdattatore(rotta).persona('x'), (e) => e instanceof ErroreSbk && e.tipo === 'non-raggiungibile');
  assert.equal((await creaAdattatore(rotta).verifica()).ok, false);
});

test('il giro con SBK vero in modalità vero: gli chiede task e raffreddamento, il resto resta al cervello', async (t) => {
  const { config, sbk, chiamate } = conSbkVero(t, { mondo: { ...MONDO, calendario: false }, extra: { fonti: { elenco: [{ id: 'sbk', nome: 'SBK', tipo: 'sbk', come: 'Installa SBK.' }] } } });
  const orologio = orologioFinto('2026-03-12T09:00:00');
  const dati = apriDati(config.cartellaDati, { orologio });
  importaTask(dati, { task: [{ codice: 'ES-12', titolo: 'Proposta Acme', stato: 'in corso', scopo: 'Dare una proposta.', metodo: 'Stesura.' }] });
  const giro = creaGiro({ config, dati, sbk, orologio, lettori: { pr: async () => [], sessioni: () => [] } });
  const esito = await giro.gira();
  assert.deepEqual(esito.passi.map((p) => [p.nome, p.esito]), [['task di SBK', 'ok'], ['raffreddamento', 'ok'], ['riunioni', 'ok'], ['ordini per il cervello', 'ok'], ['fonti collegate', 'ok'], ['task manager', 'ok'], ['elenco dei task', 'ok']]);
  assert.equal(esito.esito, 'ok', 'il raffreddamento che manca non fa diventare parziale il giro');
  // i task di SBK stanno nello stesso elenco di quelli del task manager
  assert.deepEqual(dati.leggiTask().map((x) => [x.fonte, x.codice ?? x.id.slice(0, 4), x.stato]), [['manager', 'ES-12', 'in corso'], ['sbk', 'ai:4', 'da fare'], ['sbk', 'sbk_', 'da fare']]);
  assert.equal(dati.leggiGiorno(), null, 'il riassunto del giorno non lo chiede a SBK');
  assert.equal(dati.leggiStato().sbk.ok, true);
  assert.ok(chiamate().every((c) => c.scrive === false && ['tasks', 'decay'].includes(c.argomenti[0])));
});

test('«chi è …» con SBK vero: se SBK conosce la persona risponde lui; se no, la cerca il cervello', async (t) => {
  const { config, sbk } = conSbkVero(t);
  const orologio = orologioFinto('2026-03-12T09:00:00');
  const dati = apriDati(config.cartellaDati, { orologio });
  const giro = creaGiro({ config, dati, sbk, orologio, lettori: { pr: async () => [], sessioni: () => [] } });
  const esecutore = creaEsecutore({ config, dati, sbk, giro, orologio });

  const conosciuta = dati.creaOrdine({ tipo: 'testo', testo: 'chi è Giulia Conti?' });
  await esecutore.esegui();
  const risposta = dati.chat(10).find((m) => m.ordine === conosciuta.id && m.da === 'jarvis');
  assert.match(risposta.testo, /^Giulia Conti, Globex\. Punteggio 81,2\. Ultimo contatto /);
  assert.deepEqual(risposta.rif, { tipo: 'persona', id: 'Giulia Conti' });
  assert.equal(dati.leggiOrdine(conosciuta.id).stato, 'fatto');
  assert.equal(dati.leggiPersone()['giulia conti'].provvisoria, undefined);

  // SBK non la conosce e il cervello è spento: lo dice, senza errori di SBK in faccia alla persona
  const ignota = dati.creaOrdine({ tipo: 'testo', testo: 'chi è Nessuno Inesistente' });
  await esecutore.esegui();
  assert.match(dati.chat(10).find((m) => m.ordine === ignota.id && m.da === 'jarvis').testo, /SBK non conosce questa persona, e per cercarla nelle fonti serve il cervello acceso/);
  // una domanda libera non va a SBK (la sua ricerca è spenta): serve il cervello
  const domanda = dati.creaOrdine({ tipo: 'testo', testo: 'cosa è rimasto aperto con Globex?' });
  await esecutore.esegui();
  assert.match(dati.chat(10).find((m) => m.ordine === domanda.id && m.da === 'jarvis').testo, /serve il cervello acceso/);
});

test('nel pannello la scheda viene da SBK vero; se SBK non conosce la persona resta quella provvisoria del cervello', async (t) => {
  const { config, sbk } = conSbkVero(t);
  const acceso = await avvia({ config, scrivi: () => {}, sbk });
  t.after(() => acceso.ferma());
  const chiedi = (percorso) => new Promise((resolve, reject) => {
    const richiesta = http.request({ host: '127.0.0.1', port: acceso.porta, path: percorso, method: 'GET', headers: { Host: `127.0.0.1:${acceso.porta}`, 'X-Jarvis-Token': acceso.token } }, (r) => {
      const pezzi = [];
      r.on('data', (p) => pezzi.push(p));
      r.on('end', () => resolve({ codice: r.statusCode, json: JSON.parse(Buffer.concat(pezzi).toString('utf8')) }));
    });
    richiesta.on('error', reject);
    richiesta.end();
  });
  const tutto = await chiedi('/api/tutto');
  assert.deepEqual([tutto.json.modo, tutto.json.sbk.tipo, tutto.json.sbk.finto], ['vero', 'comando', true]);

  const daSbk = await chiedi(`/api/persona?nome=${encodeURIComponent('Giulia Conti')}`);
  assert.equal(daSbk.codice, 200);
  assert.deepEqual([daSbk.json.persona.id, daSbk.json.persona.punteggio, daSbk.json.persona.provvisoria], ['p_2ea00d22', 81.2, undefined]);

  // una persona che SBK non conosce, ma di cui il cervello ha preparato una scheda cercando nelle fonti
  importaScheda(apriDati(config.cartellaDati), { nome: 'Tom Baker', azienda: 'Acme', ruolo: 'Product Manager', note: 'Trovato nei messaggi.' });
  const provvisoria = await chiedi(`/api/persona?nome=${encodeURIComponent('Tom Baker')}`);
  assert.deepEqual([provvisoria.codice, provvisoria.json.persona.nome, provvisoria.json.persona.provvisoria], [200, 'Tom Baker', true]);
  const nessuna = await chiedi(`/api/persona?nome=${encodeURIComponent('Nessuno Inesistente')}`);
  assert.equal(nessuna.codice, 404);
  assert.match(nessuna.json.errore, /SBK non conosce «Nessuno Inesistente»\. Chiedila in chat/);
});

test('il freno nega per nome le parti di SBK che scrivono verso fuori, in tutte e due le modalità, senza conferma', (t) => {
  const cartella = cartellaTemporanea(t);
  const esempio = normalizzaConfig({ modo: 'esempio' }, cartella);
  const vero = normalizzaConfig({ modo: 'vero', sbk: { tipo: 'nessuno' }, taskManager: { tipo: 'fonti' } }, cartella);
  const prova = (config, command, strumento = 'Bash') => giudica({ strumento, ingresso: { command }, cartella: path.join(cartella, 'cervello') }, zone(config));
  const versoFuori = [
    // Gmail: bozze nella casella, invii, etichette e filtri, il login con l'accesso pieno
    'python tools/email/em-draft-create.py --to a@b.example --subject x --body y', 'uv run python tools/email/em-draft-create.py --to a@b.example --send',
    'python tools/email/em-followup-watch.py --notify a@b.example', 'python tools/email/em-util-inbox-zero.py pulizia --esegui', 'python tools/email/em-l0-auth.py lavoro',
    // Slack: messaggi a chiunque, briefing, avvisi, monitor
    'python tools/notify/slack_notify.py --channel generale --text ciao', 'python tools/briefing/br-daily-briefing.py', 'python tools/monitoring/sbk-monitor.py',
    'python tools/monitoring/signal-detector.py --scan', 'python tools/monitoring/commitment-tracker.py --check', 'python tools/monitoring/slack_alerter.py --test',
    // calendario, Drive, foglio, ClickUp, Plaud
    'python tools/cross-source/xs-l3-birthday-calendar.py --applica', 'python tools/util/sb-archivio-drive.py carica x.pdf', 'python tools/cross-source/xs-util-pipeline-status.py --push',
    'python tools/secondbrain/sb_cose.py fatta 123', 'python tools/secondbrain/sb_inspiration_azioni.py giro', 'python tools/plaud/pl-l0-download.py', 'python tools/plaud/pl_write.py x --apply',
    // la pipeline (in coda scrive sul calendario), gli scarichi, gli stadi a pagamento
    'uv run python tools/cross-source/xs-pipeline-run.py --ingest', 'python tools/cross-source/xs-pipeline-run.py --all --allow-spend', 'python tools/cross-source/xs-l0-refresh.py', 'python altro.py --allow-spend',
    // il comando sbk nelle forme che scrivono o chiamano un modello
    'sbk pipeline', 'sbk pipeline --rebuild', 'sbk monitor', 'python tools/sbk_cli.py monitor --once slack', 'sbk decay', 'sbk decay --budget 3', 'sbk tasks --json', 'sbk brief', 'sbk brief --force',
    'sbk draft --to a@b.example --context "x"', 'python "tools/sbk_cli.py" draft --to a@b.example --context x', 'sbk search "term sheet"', 'uv run sbk search "term sheet" --top 5',
    // la dashboard di SBK e le sue rotte che inviano o lanciano
    'uv run python dashboard/run.py', 'curl -X POST http://127.0.0.1:8000/api/slack/send -d x', 'curl http://127.0.0.1:8000/api/pipeline/smart-run', 'SBK_MONITOR_MODEL=1 python x.py',
  ];
  for (const comando of versoFuori) {
    for (const [config, strumento] of [[esempio, 'Bash'], [esempio, 'PowerShell'], [vero, 'Bash']]) {
      const esito = prova(config, comando, strumento);
      assert.equal(esito.esito, 'nega', `${config.modo} ${strumento}: ${comando}`);
      assert.match(esito.motivo, /parte di SBK che scrive verso fuori/, `${config.modo}: ${comando}`);
    }
  }
  // le letture di SBK in modalità esempio non sono toccate da questa regola (decide il normale modo dei permessi)
  for (const comando of ['sbk lookup "Mario Rossi" --json', 'python tools/sbk_cli.py tasks --json --dry-run', 'sbk decay --dry-run', 'sbk brief --dry-run --no-research', 'sbk draft --to a@b.example --context x --dry-run', 'sbk search "term sheet" --no-synthesis', 'python tools/cross-source/xs-util-pipeline-status.py']) {
    assert.deepEqual(prova(esempio, comando), { esito: 'passa' }, comando);
    assert.equal(prova(vero, comando).esito, 'nega', 'in modalità vero dal terminale passano solo i comandi di Jarvis');
  }
  // detto a parole dentro un messaggio di Jarvis non è un comando
  assert.equal(prova(esempio, 'node ../jarvis.mjs chat "non ho lanciato sbk pipeline: scrive sul calendario"').esito, 'permetti');
});
