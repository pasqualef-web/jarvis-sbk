// Prove della barra del sync nella pagina e della strada del server: lo stato arriva con /api/tutto, la barra piccola
// in alto c'è solo mentre un sync gira (da ogni pagina), la barra grande dice i passi veri e il riassunto, «Ferma» passa
// solo dalla pagina con il token. Tutto inventato: nessun servizio, nessun cervello.

import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import { usaCassaforte } from '../lib/cassaforte.mjs';
import { apriDati } from '../lib/dati.mjs';
import { normalizzaConfig } from '../lib/config.mjs';
import { creaAvanzamento } from '../lib/configura/avanzamento.mjs';
import { avviaServer } from '../pannello/server.mjs';
import { barra, benvenuto, vista } from '../pannello/pubblico/viste.js';
import { barraSync, bloccoAvanzamento, schedaConfigura } from '../pannello/pubblico/configura.js';
import { cartellaTemporanea } from './aiuti.mjs';
import { cassaforteFinta } from './finti/cassaforte-finta.mjs';

usaCassaforte(cassaforteFinta());

const ENTITA = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" };
const leggibile = (html) => html.replace(/<[^>]*>/g, ' ').replace(/&(amp|lt|gt|quot|#39);/g, (e) => ENTITA[e]).replace(/\s+/g, ' ');

const SEMPRE = { giorni: [1, 2, 3, 4, 5, 6, 7], dalle: '00:00', alle: '23:59' };
const PASSI = [{ id: 'md', titolo: 'I tuoi md' }, { id: 'strumenti', titolo: 'Gli strumenti' }, { id: 'connettori', titolo: 'I connettori del tuo Claude' }];

export async function accendiPannello(t, { modo = 'vero', installato = true, collegamento = {} } = {}) {
  const cartella = cartellaTemporanea(t);
  const config = normalizzaConfig({
    modo,
    persona: 'Anna Verdi',
    pannello: { porta: 0 },
    cartellaDati: path.join(cartella, 'dati'),
    giro: { minuti: 5, minutiPrimaRiunione: 30, giorniSilenzio: 7 },
    sbk: modo === 'vero' ? { tipo: 'nessuno' } : { finto: true, comando: ['node', 'sbk-che-non-esiste.mjs'], cartellaDati: 'sbk-data' },
    taskManager: { tipo: 'nessuno' },
    fonti: { minuti: 15, orario: SEMPRE, github: { attivo: false } },
    protetti: { cartelle: [], porte: [] },
  }, cartella);
  if (installato) config.installato = true;
  const dati = apriDati(config.cartellaDati, {});
  const server = await avviaServer({ config, dati, sbk: null, giro: null, info: () => ({}), collegamento: { claudeCode: async () => ({ trovato: false, collegato: false, motivo: 'mai' }), trovaGh: () => null, ...collegamento } });
  t.after(() => server.chiudi());
  const chiedi = (percorso, corpo, { token = server.token } = {}) => new Promise((resolve, reject) => {
    const dato = corpo === undefined ? null : JSON.stringify(corpo);
    const intestazioni = { Host: `127.0.0.1:${server.porta}`, 'X-Jarvis-Token': token };
    if (dato !== null) Object.assign(intestazioni, { Origin: `http://127.0.0.1:${server.porta}`, 'Content-Type': 'application/json' });
    const r = http.request({ host: '127.0.0.1', port: server.porta, path: percorso, method: dato === null ? 'GET' : 'POST', headers: intestazioni }, (risposta) => {
      const pezzi = [];
      risposta.on('data', (p) => pezzi.push(p));
      risposta.on('end', () => {
        const testo = Buffer.concat(pezzi).toString('utf8');
        let json = null;
        try {
          json = JSON.parse(testo);
        } catch {
          json = null;
        }
        resolve({ codice: risposta.statusCode, testo, json });
      });
    });
    r.on('error', reject);
    if (dato !== null) r.write(dato);
    r.end();
  });
  const tutto = async () => (await chiedi('/api/tutto')).json;
  return { cartella, config, dati, server, chiedi, tutto };
}

test('la barra in alto c\'è solo mentre un sync gira, da ogni pagina; dice i passi veri', async (t) => {
  const { config, tutto } = await accendiPannello(t);
  let stato = await tutto();
  assert.deepEqual(stato.configura, { avanzamento: null, proposta: null });
  assert.equal(barraSync(stato), '', 'niente barra prima del primo sync');
  assert.ok(!barra(stato, Date.now(), 'oggi').includes('sync-in-alto'));

  const a = creaAvanzamento({ cartellaDati: config.cartellaDati, origine: 'porta', chi: 'il Jarvis di prova', passi: PASSI });
  a.passo('md', { totale: 41 });
  a.conta('md', 12, 41);
  // il conteggio subito dopo l'inizio del passo si scrive poco dopo, non si perde
  await new Promise((ok) => setTimeout(ok, 400));
  stato = await tutto();
  for (const vista of ['oggi', 'collega', 'personalizza', 'chat']) {
    const html = barra(stato, Date.now(), vista);
    assert.match(html, /sync-in-alto/, `in alto anche nella vista ${vista}`);
  }
  const piccola = barraSync(stato);
  assert.match(piccola, /il Jarvis di prova/);
  assert.match(piccola, /0 su 3 passi/);
  assert.match(piccola, /I tuoi md: 12 su 41/);
  assert.match(piccola, /w-0/, 'nessun passo chiuso: la barra è vuota, non inventata');
  assert.match(piccola, /href="#configura"/);

  a.fatto('md');
  a.passo('strumenti', { frase: 'sto guardando gh e aws…' });
  stato = await tutto();
  assert.match(barraSync(stato), /w-35/, '1 passo su 3: un terzo, arrotondato a passi di 5');
  assert.match(barraSync(stato), /Gli strumenti: sto guardando gh e aws…/);
  assert.ok(!/\d+%/.test(barraSync(stato)), 'nessuna percentuale scritta');
  const grande = bloccoAvanzamento(stato, Date.now(), { inCorso: {}, errori: {} });
  assert.match(grande, /data-azione="configura-ferma"/);
  assert.match(grande, /1 passi su 3/);

  a.fatto('strumenti');
  a.saltato('connettori', 'Claude Code non c\'è su questo computer');
  a.fine({ riassunto: { entrati: [{ cosa: 'GitHub con gh' }], aspettano: [{ cosa: 'regole e ricordi dei tuoi md', quanti: 34 }], nonRiusciti: [{ cosa: 'PostHog', perche: 'la chiave non vale più' }] } });
  stato = await tutto();
  assert.equal(barraSync(stato), '', 'finito: la barra in alto sparisce');
  const fine = bloccoAvanzamento(stato, Date.now(), { inCorso: {}, errori: {} });
  assert.match(fine, /È entrato/);
  assert.match(fine, /GitHub con gh/);
  assert.match(fine, /Aspetta il tuo «Tieni»/);
  assert.match(fine, /regole e ricordi dei tuoi md \(34\)/);
  assert.match(fine, /PostHog: la chiave non vale più/);
  assert.ok(!fine.includes('configura-ferma'));
});

test('«Ferma» passa solo dalla pagina con il token, e ferma il sync della porta', async (t) => {
  const { config, chiedi, tutto } = await accendiPannello(t);
  const a = creaAvanzamento({ cartellaDati: config.cartellaDati, origine: 'porta', passi: PASSI });
  a.passo('md', { totale: 5 });
  const senza = await chiedi('/api/configura', { azione: 'ferma' }, { token: 'x'.repeat(64) });
  assert.equal(senza.codice, 403);
  assert.equal(a.fermato(), false);
  const r = await chiedi('/api/configura', { azione: 'ferma' });
  assert.equal(r.codice, 200);
  assert.match(r.json.messaggio, /Mi fermo/);
  await new Promise((ok) => setTimeout(ok, 300));
  assert.equal(a.fermato(), true);
  a.fine({});
  assert.equal((await tutto()).configura.avanzamento.stato, 'fermato');
  const sbagliata = await chiedi('/api/configura', { azione: 'boh' });
  assert.equal(sbagliata.codice, 400);
});

test('con i dati di esempio non c\'è niente da configurare', async (t) => {
  const { chiedi, tutto } = await accendiPannello(t, { modo: 'esempio', installato: false });
  assert.equal((await tutto()).configura, null);
  const r = await chiedi('/api/configura', { azione: 'ferma' });
  assert.equal(r.codice, 400);
});

// ----- la ricerca, la proposta e il sì dalla pagina, con il server vero e una casa inventata -----------------------

async function finito() {
  const { ultimoLavoro } = await import('../lib/configura/pannello.mjs');
  await ultimoLavoro();
}

test('dalla pagina: «Configurati da solo» cerca, la proposta arriva con /api/tutto, il sì collega e dice com\'è andata', async (t) => {
  const { casaInventata, strumenti, posthogFinto, datiSenzaValori, VALORI } = await import('./finti/casa-configura.mjs');
  const casa = casaInventata(t);
  const { opzioni } = strumenti(casa);
  const ph = posthogFinto();
  // la casa inventata fa da cartella della persona; la cartella dati è quella del pannello
  const conCasa = await accendiPannello(t, { collegamento: { configura: { ...opzioni, prove: { fetch: ph.fetch } } } });

  // prima di cercare: la scheda c'è, con cosa guarda e il tasto; niente proposta
  let stato = await conCasa.tutto();
  assert.deepEqual(stato.configura.proposta, null);
  let scheda = schedaConfigura(stato, Date.now(), { inCorso: {}, errori: {}, esiti: {} });
  assert.match(scheda, /data-azione="configura-cerca"/);
  assert.match(scheda, /solo i nomi delle variabili/);
  assert.match(scheda, /mai Claude/);

  // il token serve anche qui
  assert.equal((await conCasa.chiedi('/api/configura', { azione: 'cerca' }, { token: 'x'.repeat(64) })).codice, 403);
  const r = await conCasa.chiedi('/api/configura', { azione: 'cerca' });
  assert.equal(r.codice, 200);
  assert.match(r.json.messaggio, /Non collego niente finché non me lo dici tu/);
  // un secondo clic mentre gira: un sync alla volta
  const doppio = await conCasa.chiedi('/api/configura', { azione: 'cerca' });
  assert.ok(doppio.codice === 409 || doppio.codice === 200, `codice ${doppio.codice}`);
  await finito();
  stato = await conCasa.tutto();
  const p = stato.configura.proposta;
  assert.ok(p.voci.length >= 8);
  scheda = schedaConfigura(stato, Date.now(), { inCorso: {}, errori: {}, esiti: {} });
  assert.match(leggibile(scheda), /Ho trovato[^:]*: \d+ regole, 1 ricordo e 1 documento nei tuoi md; (una chiave|le chiavi) per [^;]*PostHog[^;]*; GitHub già pronto con gh; 4 connettori nel tuo Claude; il tuo SBK; un Jarvis e Orca, con le sue sessioni di Claude Code; 2 progetti\./);
  assert.match(scheda, /data-azione="configura-scegli" data-id="fonte-posthog" checked/);
  assert.match(scheda, /data-azione="configura-tutte"/);
  assert.match(scheda, /data-azione="connettore-verifica" data-id="slack"/, 'Slack: «Collega» per la strada con Claude');
  assert.match(scheda, /data-azione="task-manager-prova"/, 'il task manager: «Collega»');
  assert.match(leggibile(scheda), /Non ancora gestiti: stripe, linear\. Non li do al cervello\./);
  assert.match(scheda, /href="#permessi"/);
  assert.match(scheda, /href="#collega"/);
  assert.match(leggibile(scheda), /Sentry Ho trovato la chiave in ~\/Progetti\/api\/\.env\.local, ma non «Slug dell'organizzazione»/);

  // ids sbagliati: no
  assert.equal((await conCasa.chiedi('/api/configura', { azione: 'applica', ids: ['../x'] })).codice, 400);
  assert.equal((await conCasa.chiedi('/api/configura', { azione: 'applica', ids: [] })).codice, 400);
  // il sì a due voci
  const si = await conCasa.chiedi('/api/configura', { azione: 'applica', ids: ['fonte-posthog', 'md-claude'] });
  assert.equal(si.codice, 200);
  assert.match(si.json.messaggio, /collego 1 fonte e porto i tuoi md nella cassetta/);
  await finito();
  stato = await conCasa.tutto();
  const ph2 = stato.configura.proposta.voci.find((v) => v.id === 'fonte-posthog');
  assert.deepEqual([ph2.esito.ok, ph2.esito.messaggio], [true, 'Fonte collegata: PostHog.']);
  assert.equal(ph2.si, false, 'collegata: non si sceglie più');
  assert.equal(stato.dirette.posthog.collegata, true);
  assert.ok(stato.arrivi, 'la cassetta si vede nella scheda degli arrivi');
  const fine = bloccoAvanzamento(stato, Date.now(), { inCorso: {}, errori: {} });
  assert.match(fine, /È entrato[\s\S]*PostHog/);
  assert.match(fine, /Aspetta il tuo «Tieni»[\s\S]*I tuoi md di Claude Code/);
  // nessun valore nella risposta di /api/tutto, né nei file dei dati
  const tutta = (await conCasa.chiedi('/api/tutto')).testo;
  for (const v of VALORI) assert.ok(!tutta.includes(v.slice(0, 10)), 'nessun valore in /api/tutto');
  datiSenzaValori(conCasa.config.cartellaDati);
});

test('il passo del benvenuto: subito dopo il cervello, due righe su cosa guarda e cosa no, «Sì, fallo» e «Più tardi»', async (t) => {
  const { tutto } = await accendiPannello(t);
  const stato = { ...(await tutto()), claudeCode: { trovato: true }, mac: true };
  const passo = benvenuto(stato, Date.now(), { benvenuto: { passo: 'configura' } });
  const l = leggibile(passo);
  assert.match(l, /Passo 3 di \d+ Vuoi che mi configuri da solo\?/);
  assert.match(l, /i \.env dei tuoi progetti \(solo i nomi delle variabili\)/);
  assert.match(l, /Non guardo login, impostazioni e conversazioni di Claude, né il portachiavi\. Le chiavi le legge il programma, mai Claude/);
  assert.match(l, /La prima volta il Mac ti chiede il permesso per Scrivania, Documenti e Scaricati/);
  assert.match(passo, /data-azione="configura-cerca" data-poi="avanti"[^>]*>Sì, fallo/);
  assert.match(passo, /data-azione="benvenuto-avanti">Più tardi/);
  // la pagina di «Configurati da solo» e la sezione in Personalizza
  assert.match(vista('configura', stato, Date.now(), {}), /<h1>Configurati da solo<\/h1>/);
  assert.match(vista('personalizza', stato, Date.now(), {}), /data-k="sez-configura"|Configurati da solo/);
});
