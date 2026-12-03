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
import { azioneConfigura, barraSync, bloccoAvanzamento, schedaConfigura } from '../pannello/pubblico/configura.js';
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
  // la spunta dei connettori c'è, spenta di serie, con la frase prima del clic
  assert.match(scheda, /data-azione="configura-connettori"(?! checked)[^>]*>/);
  // con la spunta, come la manda la pagina
  const r = await conCasa.chiedi('/api/configura', { azione: 'cerca', connettori: true });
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
  // una riga per cosa, con l'interruttore: le fonti e gh nascono accese, i md e i connettori spenti
  assert.match(scheda, /role="switch" aria-checked="true" aria-label="PostHog" data-k="si-no-fonte-posthog" data-azione="configura-scegli" data-id="fonte-posthog"/);
  assert.match(scheda, /aria-checked="true" aria-label="GitHub"/);
  assert.match(scheda, /aria-checked="false" aria-label="Dai tuoi md di Claude Code: [^"]*" data-k="si-no-md-claude"/);
  assert.match(scheda, /aria-checked="false" aria-label="Slack, con il tuo Claude"/, 'Slack: con il tuo Claude, spento');
  assert.match(scheda, /aria-checked="false" aria-label="Il task manager, con il tuo Claude"/);
  assert.doesNotMatch(scheda, /configura-tutte|type="checkbox" data-azione="configura-scegli"|connettore-verifica|task-manager-prova/, 'niente «Sì a tutte», niente caselle, niente «Collega» per voce');
  assert.match(scheda, /data-azione="configura-applica"[^>]*>.*Collega quello che ho scelto \(\d+\)/);
  assert.match(leggibile(scheda), /Connettori che non so ancora usare: stripe, linear\. Non li do al cervello\./);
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

test('il passo del benvenuto: la ricerca parte da sola; mentre gira dice cosa guarda e cosa no, e che i connettori che sono programmi partono', async (t) => {
  const { tutto, config } = await accendiPannello(t);
  const stato = { ...(await tutto()), claudeCode: { trovato: true }, mac: true };
  // appena entrati: niente pulsante da premere, la pagina la lancia (app.js)
  const prima = benvenuto(stato, Date.now(), { benvenuto: { passo: 'configura' } });
  const l = leggibile(prima);
  assert.match(l, /Passo 2 di 3 Mi configuro da solo/);
  assert.match(l, /i \.env dei tuoi progetti \(solo i nomi delle variabili\)/);
  assert.match(l, /Non guardo login, impostazioni e conversazioni di Claude, né il portachiavi\. Le chiavi le legge il programma, mai Claude/);
  assert.match(l, /La prima volta il Mac ti chiede il permesso per Scrivania, Documenti e Scaricati/);
  assert.doesNotMatch(prima, /Sì, fallo|configura-connettori/);
  // M3 nel benvenuto: senza spunta (il cervello acceso ha già aperto i connettori), ma lo dice
  const conConnettori = leggibile(benvenuto(stato, Date.now(), { benvenuto: { passo: 'configura', partita: new Date().toISOString(), connettori: true } }));
  assert.match(conConnettori, /Guardo anche i connettori del tuo Claude: chiedo l'elenco a Claude, e quelli che sono programmi sul tuo computer partono per un momento, come quando si è acceso il cervello\./);
  // mentre gira: la barra dei passi
  const a = creaAvanzamento({ cartellaDati: config.cartellaDati, origine: 'pannello', passi: [{ id: 'md', titolo: 'I tuoi md' }, { id: 'chiavi', titolo: 'Le chiavi nei .env' }] });
  a.passo('md', { totale: 4 });
  const gira = benvenuto(await tutto(), Date.now(), { benvenuto: { passo: 'configura' } });
  assert.match(gira, /data-azione="configura-ferma"/);
  assert.match(leggibile(gira), /I tuoi md/);
  a.fine({});
  // la pagina di «Configurati da solo» e la sezione in Personalizza tengono la spunta (spenta di serie)
  const FRASE = /Guarda anche i connettori del mio Claude Per vedere i tuoi connettori chiedo l'elenco a Claude, che li controlla uno per uno: quelli che sono programmi sul tuo computer partono per un momento\./;
  const pagina = vista('configura', stato, Date.now(), {});
  assert.match(leggibile(pagina), FRASE);
  assert.match(pagina, /<input type="checkbox" data-azione="configura-connettori">/);
  assert.ok(pagina.indexOf('configura-connettori') < pagina.indexOf('data-azione="configura-cerca"'), 'prima del tasto');
  assert.match(vista('configura', stato, Date.now(), {}), /<h1>Configurati da solo<\/h1>/);
  assert.match(vista('personalizza', stato, Date.now(), {}), /data-k="sez-configura"|Configurati da solo/);
});

test('M3: la spunta dei connettori nella pagina: spenta di serie, il clic la cambia, «cerca» manda `connettori` com\'è', () => {
  const mandati = [];
  const stato = { dati: {}, ui: { esiti: {}, errori: {} } };
  let disegni = 0;
  const strumenti = {
    stato,
    api: async (url, corpo) => { mandati.push([url, corpo]); return { ok: true, messaggio: 'ok' }; },
    esegui: (chi, lavoro) => { lavoro(); },
    disegna: () => { disegni += 1; },
    avanti: () => {},
  };
  azioneConfigura('configura-cerca', { dataset: {} }, strumenti);
  assert.deepEqual(mandati.at(-1), ['/api/configura', { azione: 'cerca', connettori: false }], 'di serie non li guarda');
  azioneConfigura('configura-connettori', { dataset: {} }, strumenti);
  assert.equal(stato.ui.configura.connettori, true);
  assert.equal(disegni, 1);
  azioneConfigura('configura-cerca', { dataset: { poi: 'avanti' } }, strumenti);
  assert.deepEqual(mandati.at(-1), ['/api/configura', { azione: 'cerca', connettori: true }]);
  azioneConfigura('configura-connettori', { dataset: {} }, strumenti);
  assert.equal(stato.ui.configura.connettori, false);
  // dopo un clic su una voce la spunta resta com'era
  azioneConfigura('configura-connettori', { dataset: {} }, strumenti);
  azioneConfigura('configura-scegli', { dataset: { id: 'md-claude' } }, strumenti);
  assert.equal(stato.ui.configura.connettori, true);
});

test('Slack con la chiave nella proposta: «Da collegare tu», senza interruttore e senza tasto', () => {
  const proposta = {
    cercato: '2026-12-03T17:00:00.000Z', finito: '2026-12-03T17:00:05.000Z', applicata: null, negati: [], saltati: [],
    voci: [
      { id: 'fonte-posthog', tipo: 'fonte', nome: 'PostHog', fonte: 'posthog', dove: '~/Progetti/sito/.env', nomi: ['POSTHOG_PERSONAL_API_KEY'], manca: [], altri: [], gia: false, si: true, aMano: false, esito: null },
      { id: 'fonte-slack', tipo: 'fonte', nome: 'Slack', fonte: 'slack', dove: '~/Progetti/chat/.env', nomi: ['SLACK_USER_TOKEN'], manca: [], altri: [], gia: false, si: false, aMano: true, esito: null },
    ],
  };
  const html = schedaConfigura({ configura: { proposta } }, new Date('2026-12-03T17:01:00Z'), { esiti: {}, errori: {}, inCorso: {} });
  assert.match(html, /<h4 class="scelte-titolo">Da collegare tu, da «Collega»<\/h4>/);
  assert.match(html, /Ho trovato una chiave di Slack in ~\/Progetti\/chat\/\.env: se è tua collegala tu da «Collega», dove vedi di chi è\./);
  const voceSlack = html.slice(html.indexOf('data-k="a-mano-fonte-slack"'));
  assert.doesNotMatch(voceSlack.slice(0, voceSlack.indexOf('</li>')), /<input|<button|<a /, 'niente interruttore, niente tasto');
  assert.doesNotMatch(html, /data-id="fonte-slack"/, 'non fra le voci da scegliere');
  assert.match(html, /data-id="fonte-posthog"/, 'PostHog sì');
  assert.match(html, /Collega quello che ho scelto \(1\)/);
});
