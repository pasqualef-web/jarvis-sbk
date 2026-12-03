// Prove del travaso dal proprio Jarvis attraverso la porta (lib/arrivi/travaso.mjs e lib/arrivi/avanzamento.mjs):
// «collega una fonte da dove sta la chiave» con l'interruttore, il valore che non esce mai (risposta, errori, registro,
// file della cassetta), il file e la variabile che mancano, una fonte già collegata che non si cambia, il database
// solo con un utente che non scrive; i connettori dell'altra parte senza token; la barra del sync mossa dalla porta,
// con il riassunto contato nella cassetta e «Ferma» dalla pagina.
// Tutto INVENTATO: la casa è una cartella temporanea, PostHog è un `fetch` finto, il database un Postgres finto locale.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { usaCassaforte } from '../lib/cassaforte.mjs';
import { ErroreJarvis } from '../lib/errori.mjs';
import { statoDirette } from '../lib/collega/dirette.mjs';
import { arriva, leggiPorta, scriviPorta } from '../lib/arrivi/cassetta.mjs';
import { collegaFonte, connettoriPerLaPagina, fontiDaPerLaPagina, fontiPerLaPorta, riceviConnettori } from '../lib/arrivi/travaso.mjs';
import { PASSI_TRAVASO, _chiudiTuttoPerProve, fermatoDallaPersona, segnaAvanzamento } from '../lib/arrivi/avanzamento.mjs';
import { chiediFermo, creaAvanzamento, leggiAvanzamento } from '../lib/configura/avanzamento.mjs';
import { cartellaTemporanea } from './aiuti.mjs';
import { cassaforteFinta } from './finti/cassaforte-finta.mjs';
import { DATABASE, PASSWORD, UTENTE, avviaPostgresFinto } from './finti/postgres-finto.mjs';

usaCassaforte(cassaforteFinta());

const ADESSO = new Date('2026-12-03T17:00:00Z');
const CHIAVE = 'phx_Zr4QwYfinta9876543210zyxwvutsrqponmlk';
const VALORI = [CHIAVE, PASSWORD];
const ORIGINE = { id: 'porta-jarvis-di-anna', nome: 'Jarvis di Anna' };

function casaInventata(t) {
  const casa = cartellaTemporanea(t, 'travaso-casa-');
  const dati = path.join(casa, 'Library', 'Application Support', 'Assistente AI Prova', 'dati');
  fs.mkdirSync(dati, { recursive: true });
  const progetto = path.join(casa, 'Progetti', 'sito');
  fs.mkdirSync(progetto, { recursive: true });
  const env = path.join(progetto, '.env');
  fs.writeFileSync(env, [
    `POSTHOG_PERSONAL_API_KEY=${CHIAVE}`,
    'POSTHOG_HOST=eu.posthog.com',
    'POSTHOG_PROJECT_ID=12345',
    `PGPASSWORD=${PASSWORD}`,
    `PGUSER=${UTENTE}`,
    `PGDATABASE=${DATABASE}`,
    'PGPORT=9',
    '',
  ].join('\n'));
  const config = { modo: 'vero', installato: true, cartellaDati: dati, fonti: { github: { attivo: false } }, cervello: { comando: ['claude'], ambiente: {} } };
  return { casa, dati, env, config };
}

function posthogFinto() {
  const chiamate = [];
  const fetch = async (url, o) => {
    const u = new URL(url);
    chiamate.push(u.hostname);
    const json = (stato, corpo) => new Response(JSON.stringify(corpo), { status: stato, headers: { 'content-type': 'application/json' } });
    if (new Headers(o.headers).get('authorization') !== `Bearer ${CHIAVE}`) return json(401, { detail: 'Invalid Personal API key.' });
    if (u.pathname === '/api/projects/12345/') return json(200, { id: 12345, name: 'Sito inventato' });
    return json(200, { results: [[1]], columns: ['1'] });
  };
  return { fetch, chiamate };
}

const tre = (env, chiave = 'POSTHOG_PERSONAL_API_KEY') => ({ chiave: { file: env, variabile: chiave }, host: { file: env, variabile: 'POSTHOG_HOST' }, progetto: { file: env, variabile: 'POSTHOG_PROJECT_ID' } });
const db = (env) => ({ indirizzo: { file: env, variabile: 'PGHOST_NON_SERVE' }, porta: { file: env, variabile: 'PGPORT' }, database: { file: env, variabile: 'PGDATABASE' }, utente: { file: env, variabile: 'PGUSER' }, password: { file: env, variabile: 'PGPASSWORD' } });

/** Nessun pezzo di 8 caratteri di un valore. */
function senzaIValori(testo, cosa) {
  const t = typeof testo === 'string' ? testo : JSON.stringify(testo);
  for (const v of VALORI) for (let i = 0; i + 8 <= v.length; i += 1) assert.ok(!t.includes(v.slice(i, i + 8)), `${cosa}: nessun pezzo di un valore`);
}

/** I file della cartella dati, tranne la cassaforte finta e collegate.json (dove la pagina tiene le chiavi). */
function datiSenzaValori(dati) {
  for (const nome of fs.readdirSync(dati, { recursive: true })) {
    const file = path.join(dati, String(nome));
    if (!fs.statSync(file).isFile() || /collegate\.json$/.test(String(nome))) continue;
    senzaIValori(fs.readFileSync(file, 'utf8'), String(nome));
  }
}

async function rifiuta(promessa, atteso) {
  await assert.rejects(promessa, (e) => {
    assert.ok(e instanceof ErroreJarvis, `${e?.name}: ${e?.message}`);
    assert.match(e.message, atteso);
    senzaIValori(e.message, 'errore');
    return true;
  });
}

test('con «può collegarmi le fonti» spento non si collega niente, anche a porta accesa', async (t) => {
  const { casa, dati, env, config } = casaInventata(t);
  const ph = posthogFinto();
  const prova = () => collegaFonte(dati, { config, fonte: 'posthog', campi: tre(env), origine: ORIGINE, adesso: ADESSO, prove: { servizi: { fetch: ph.fetch }, casa, ambiente: {} } });
  await rifiuta(prova(), /spento/);
  scriviPorta(dati, { acceso: true }, ADESSO);
  await rifiuta(prova(), /spento/);
  assert.equal(ph.chiamate.length, 0);
  assert.equal(statoDirette(dati).posthog.collegata, false);
  // spenta la porta, le fonti si spengono con lei
  scriviPorta(dati, { fonti: true }, ADESSO);
  scriviPorta(dati, { acceso: false }, ADESSO);
  assert.deepEqual([leggiPorta(dati).acceso, leggiPorta(dati).fonti], [false, false]);
});

test('PostHog da dove sta la chiave: collegata, «da chi e quando» per la pagina, il valore da nessuna parte', async (t) => {
  const { casa, dati, env, config } = casaInventata(t);
  scriviPorta(dati, { acceso: true }, ADESSO);
  scriviPorta(dati, { fonti: true }, ADESSO);
  const ph = posthogFinto();
  // le fonti per la porta: solo i nomi dei campi
  const prima = fontiPerLaPorta(dati);
  const posthog = prima.find((f) => f.id === 'posthog');
  assert.deepEqual(posthog.campi.map((c) => c.id), ['chiave', 'host', 'progetto']);
  assert.equal(posthog.collegata, false);
  const esito = await collegaFonte(dati, { config, fonte: 'posthog', campi: tre(env), origine: ORIGINE, adesso: ADESSO, prove: { servizi: { fetch: ph.fetch }, casa, ambiente: {} } });
  assert.equal(esito.ok, true);
  senzaIValori(esito, 'risposta');
  assert.ok(ph.chiamate.every((h) => h === 'eu.posthog.com'));
  assert.equal(statoDirette(dati).posthog.collegata, true);
  assert.deepEqual(fontiDaPerLaPagina(dati), { posthog: { nome: 'Jarvis di Anna', quando: ADESSO.toISOString() } });
  assert.deepEqual(fontiPerLaPorta(dati).find((f) => f.id === 'posthog').collegataDa, { nome: 'Jarvis di Anna', quando: ADESSO.toISOString() });
  senzaIValori(fontiPerLaPorta(dati), 'fonti per la porta');
  const registro = fs.readFileSync(path.join(dati, 'arrivi', 'registro.jsonl'), 'utf8');
  assert.match(registro, /"azione":"collega-fonte"/);
  datiSenzaValori(dati);
  // già collegata: dalla porta non si cambia
  await rifiuta(collegaFonte(dati, { config, fonte: 'posthog', campi: tre(env), origine: ORIGINE, adesso: ADESSO, prove: { servizi: { fetch: ph.fetch }, casa, ambiente: {} } }), /già collegata/);
});

test('il file che manca, la variabile che manca, un valore scritto nella chiamata, una fonte sconosciuta: niente, e mai il valore', async (t) => {
  const { casa, dati, env, config } = casaInventata(t);
  scriviPorta(dati, { acceso: true }, ADESSO);
  scriviPorta(dati, { fonti: true }, ADESSO);
  const ph = posthogFinto();
  const prova = (fonte, campi) => collegaFonte(dati, { config, fonte, campi, origine: ORIGINE, adesso: ADESSO, prove: { servizi: { fetch: ph.fetch }, casa, ambiente: {} } });
  await rifiuta(prova('posthog', tre(path.join(casa, 'Progetti', 'sito', '.env.manca'))), /non c'è/);
  await rifiuta(prova('posthog', tre(env, 'NON_C_E')), /non c'è la variabile NON_C_E/);
  await rifiuta(prova('posthog', { ...tre(env), chiave: { valore: CHIAVE } }), /dove sta il valore/);
  await rifiuta(prova('posthog', tre(path.join(casa, '.claude', '.env'))), /cartella che non apro|non c'è/);
  await rifiuta(prova('stripe', tre(env)), /Fonte sconosciuta/);
  assert.equal(ph.chiamate.length, 0, 'PostHog mai chiamato');
  assert.equal(statoDirette(dati).posthog.collegata, false);
  datiSenzaValori(dati);
});

test('il database dalla porta solo con un utente che non scrive: se scrive non resta collegato', async (t) => {
  for (const scrive of [true, false]) {
    const { casa, dati, env, config } = casaInventata(t);
    scriviPorta(dati, { acceso: true }, ADESSO);
    scriviPorta(dati, { fonti: true }, ADESSO);
    const f = await avviaPostgresFinto({ scrive });
    t.after(() => f.chiudi());
    const campi = db(env);
    delete campi.indirizzo;
    const prova = () => collegaFonte(dati, { config, fonte: 'database', campi, origine: ORIGINE, adesso: ADESSO, prove: { servizi: { connetti: f.connetti }, casa, ambiente: {} } });
    if (scrive) {
      await rifiuta(prova(), /può cambiare i dati: dalla porta collego solo un utente di sola lettura/);
      assert.equal(statoDirette(dati).database.collegata, false, 'tolto dalla cassaforte');
    } else {
      const esito = await prova();
      assert.equal(esito.ok, true);
      assert.equal(statoDirette(dati).database.collegata, true);
    }
    datiSenzaValori(dati);
  }
});

test('i connettori dell\'altra parte: nome e indirizzo, mai token, intestazioni, variabili o argomenti', (t) => {
  const { dati } = casaInventata(t);
  const esito = riceviConnettori(dati, { origine: ORIGINE, adesso: ADESSO, connettori: [
    { name: 'slack', type: 'http', url: 'https://utente:segreto@mcp.slack.example/mcp?token=abc123', headers: { Authorization: `Bearer ${CHIAVE}` } },
    { name: 'figma', type: 'http', url: 'https://mcp.figma.example/sse' },
    { name: 'locale', command: '/usr/local/bin/strumento', args: ['--chiave', CHIAVE], env: { TOKEN: CHIAVE } },
    'non è un oggetto',
  ] });
  assert.deepEqual(esito.gestiti, ['slack']);
  assert.deepEqual(esito.nonGestiti.sort(), ['figma', 'locale']);
  assert.ok(esito.ignorati >= 3);
  const pagina = connettoriPerLaPagina(dati);
  assert.deepEqual(pagina.map((c) => [c.nome, c.indirizzo, c.comando, c.gestito]), [
    ['slack', 'https://mcp.slack.example/mcp', '', 'slack'],
    ['figma', 'https://mcp.figma.example/sse', '', null],
    ['locale', '', 'strumento', null],
  ]);
  const tutto = fs.readFileSync(path.join(dati, 'arrivi', 'connettori.json'), 'utf8') + fs.readFileSync(path.join(dati, 'arrivi', 'registro.jsonl'), 'utf8');
  senzaIValori(tutto, 'connettori');
  for (const brutto of ['segreto', 'abc123', 'Authorization', 'TOKEN', '--chiave']) assert.ok(!tutto.includes(brutto), brutto);
});

test('la barra del sync mossa dalla porta: i passi veri, il riassunto contato nella cassetta, «Ferma» dalla pagina', (t) => {
  t.after(() => _chiudiTuttoPerProve());
  const { dati } = casaInventata(t);
  let ora = new Date(ADESSO);
  const passo = (cosa) => {
    ora = new Date(ora.getTime() + 1000);
    return segnaAvanzamento(dati, { origine: ORIGINE, ...cosa }, ora);
  };
  // un sync alla volta: mentre «Configurati da solo» (il pannello, un altro processo) lavora, la porta non parte
  const pannello = creaAvanzamento({ cartellaDati: dati, origine: 'pannello', passi: [{ id: 'cerca', titolo: 'Cerco' }], orologio: () => ora });
  assert.throws(() => passo({ passo: 'inizio' }), /già un sync in corso/);
  pannello.fine({});
  assert.equal(passo({ passo: 'inizio' }), true);
  let a = leggiAvanzamento(dati, ora);
  assert.equal(a.origine, 'porta');
  assert.equal(a.chi, 'Jarvis di Anna');
  assert.deepEqual(a.passi.map((p) => p.id), PASSI_TRAVASO.map((p) => p.id));
  passo({ passo: 'md', totale: 3, nota: 'i CLAUDE.md' });
  arriva(dati, { origine: { nome: 'Jarvis di Anna', via: 'porta' }, voci: [{ tipo: 'regola', testo: 'Rispondi corto.', sezione: 'Come parlarmi', file: 'CLAUDE.md' }], adesso: ora });
  passo({ passo: 'md', fatti: 3, totale: 3 });
  passo({ passo: 'persone', fatti: 0 });
  a = leggiAvanzamento(dati, ora);
  assert.equal(a.passi.find((p) => p.id === 'md').stato, 'fatto');
  assert.equal(a.passi.find((p) => p.id === 'persone').stato, 'in-corso');
  passo({ passo: 'fine', riassunto: 'Le persone le ha già SBK.\nIl database lo colleghi tu.' });
  a = leggiAvanzamento(dati, ora);
  assert.equal(a.stato, 'finito');
  // quello che aspetta il «Tieni» lo conta la cassetta, le parole dell'altra parte vanno nelle note
  assert.deepEqual(a.riassunto.aspettano, [{ cosa: 'regole', quanti: 1 }]);
  assert.deepEqual(a.riassunto.entrati, []);
  assert.deepEqual(a.riassunto.note, ['Le persone le ha già SBK.', 'Il database lo colleghi tu.']);
  // un sync nuovo, fermato dalla pagina: la porta lo vede e smette di mandare
  passo({ passo: 'inizio' });
  passo({ passo: 'md' });
  assert.equal(chiediFermo(dati, ora), true);
  ora = new Date(ora.getTime() + 1000);
  assert.equal(fermatoDallaPersona(dati, ORIGINE, ora), true);
  assert.equal(leggiAvanzamento(dati, ora).stato, 'fermato');
  assert.equal(fermatoDallaPersona(dati, ORIGINE, ora), true, 'resta fermo finché non si ricomincia');
  // l'altra parte non lo riapre da sola con `inizio` (né con un passo): per mezz'ora resta fermo
  assert.throws(() => passo({ passo: 'inizio' }), (e) => e instanceof ErroreJarvis && e.http === 409 && /fermato/.test(e.message));
  ora = new Date(ora.getTime() + 10 * 60 * 1000);
  assert.throws(() => passo({ passo: 'inizio' }), (e) => e instanceof ErroreJarvis && e.http === 409);
  assert.equal(fermatoDallaPersona(dati, ORIGINE, ora), true);
  ora = new Date(ora.getTime() + 21 * 60 * 1000);
  passo({ passo: 'inizio' });
  assert.equal(fermatoDallaPersona(dati, ORIGINE, ora), false);
});
