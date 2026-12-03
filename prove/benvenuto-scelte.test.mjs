// «Mi configuro da solo» nel benvenuto rifatto (WV-197): la ricerca che dice perché salta i connettori (un caso alla
// volta), i connettori del suo Claude che si scelgono nella lista e si collegano con il loro «Collega», la lista con un
// interruttore per riga (acceso quello sicuro, spento il resto), un solo pulsante, poi i tre numeri. Casa inventata,
// Claude finto.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { usaCassaforte } from '../lib/cassaforte.mjs';
import { leggiAvanzamento } from '../lib/configura/avanzamento.mjs';
import { applica, cerca, frasePerConfigura, leggiProposta, propostaPerLaPagina, sceltePer } from '../lib/configura/cerca.mjs';
import { ErroreJarvis } from '../lib/errori.mjs';
import { accesoDiSerie, azioneConfigura, esitoApplica, faseConfigura, passoConfigura, quanteScelte, sceltaDi, schedaConfigura } from '../pannello/pubblico/configura.js';
import { benvenuto } from '../pannello/pubblico/viste.js';
import { casaInventata, strumenti } from './finti/casa-configura.mjs';
import { cassaforteFinta } from './finti/cassaforte-finta.mjs';

usaCassaforte(cassaforteFinta());

const ENTITA = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" };
const leggibile = (html) => html.replace(/<[^>]*>/g, ' ').replace(/&(amp|lt|gt|quot|#39);/g, (e) => ENTITA[e]).replace(/\s+/g, ' ');
const leggi = (relativo) => fs.readFileSync(fileURLToPath(new URL(relativo, import.meta.url)), 'utf8');

test('la ricerca senza Claude Code dice quale dei casi: non c\'è, non sei entrato, login scaduto (mai «non c\'è, o non sei entrato»)', async (t) => {
  const attesi = {
    manca: 'Claude Code non c\'è su questo computer',
    mai: 'Claude Code c\'è, ma non sei ancora entrato con il tuo account',
    scaduto: 'Claude Code c\'è, ma il login del tuo account è scaduto',
  };
  for (const [perche, frase] of Object.entries(attesi)) {
    const casa = casaInventata(t);
    const { opzioni } = strumenti(casa);
    const p = await cerca({ config: casa.config, ...opzioni, comeClaude: async () => ({ programma: null, perche }), connettori: true });
    assert.deepEqual(p.saltati.filter((s) => s.cosa === 'I connettori del tuo Claude'), [{ cosa: 'I connettori del tuo Claude', perche: frase }], perche);
    const passo = leggiAvanzamento(casa.config.cartellaDati).passi.find((x) => x.id === 'connettori');
    assert.equal(passo.stato, 'saltato');
    assert.equal(passo.frase, frase);
    assert.ok(!JSON.stringify(p).includes('o non sei entrato'));
  }
});

test('i connettori che l\'assistente sa usare si scelgono nella lista e si collegano con il loro «Collega»; «tutte» non li prende', async (t) => {
  const casa = casaInventata(t);
  const { opzioni } = strumenti(casa);
  await cerca({ config: casa.config, ...opzioni });
  const pagina = propostaPerLaPagina(casa.config.cartellaDati);
  const conn = pagina.voci.filter((v) => v.tipo === 'connettore');
  const slack = conn.find((v) => v.gestito === 'slack');
  const task = conn.find((v) => v.gestito === 'task');
  assert.ok(slack && task, JSON.stringify(conn.map((v) => [v.id, v.gestito])));
  assert.deepEqual([slack.si, task.si], [true, true], 'si scelgono');
  assert.ok(conn.filter((v) => !v.gestito).every((v) => v.si === false), 'quelli che non sa usare no');
  // «tutte» (com'era «Sì a tutte»): i connettori restano fuori
  assert.ok(!sceltePer(casa.config, null).connettori.length);

  // la scelta: Slack e il task manager; il primo va, il secondo no (con il suo perché)
  const chiamati = [];
  const collegaConnettore = async (gestito) => {
    chiamati.push(gestito);
    if (gestito === 'task') throw new ErroreJarvis('Il connettore del task manager non risponde: riprova dalla sua scheda.');
    return 'Slack: il connettore «claude.ai Slack» c\'è nel tuo Claude.';
  };
  const { esiti, riassunto } = await applica({ config: casa.config, ids: [slack.id, task.id], ...opzioni, collegaConnettore });
  assert.deepEqual(chiamati, ['slack', 'task']);
  assert.deepEqual(esiti[slack.id], { ok: true, messaggio: 'Slack: il connettore «claude.ai Slack» c\'è nel tuo Claude.' });
  assert.deepEqual(esiti[task.id], { ok: false, messaggio: 'Il connettore del task manager non risponde: riprova dalla sua scheda.' });
  assert.ok(riassunto.entrati.some((e) => e.cosa === slack.nome));
  assert.ok(riassunto.nonRiusciti.some((e) => e.cosa === task.nome));
  // le altre voci che si potevano scegliere: saltate
  assert.ok(riassunto.saltati.some((e) => e.cosa === 'PostHog'), JSON.stringify(riassunto.saltati));
  assert.equal(leggiAvanzamento(casa.config.cartellaDati).riassunto.saltati.length, riassunto.saltati.length);
  // nella proposta: esito con il giro; Slack collegato non si sceglie più, il task manager sì
  const dopo = propostaPerLaPagina(casa.config.cartellaDati);
  const giro = leggiProposta(casa.config.cartellaDati).applicata.quando;
  assert.equal(dopo.voci.find((v) => v.id === slack.id).esito.quando, giro);
  assert.equal(dopo.voci.find((v) => v.id === slack.id).si, false);
  assert.equal(dopo.voci.find((v) => v.id === task.id).si, true);
  // senza la strada per collegarli (un pannello di prima): non riusciti, con dove farlo
  await cerca({ config: casa.config, ...opzioni });
  const senza = await applica({ config: casa.config, ids: [slack.id], ...opzioni });
  assert.match(senza.esiti[slack.id].messaggio, /si collega dalla sua scheda in «Collega»/);
});

test('nel risultato di «Configurati da solo» il perché di un connettore dice dove sono il comando e il pulsante (la sua scheda non si vede)', async (t) => {
  const { fraseConnettoreMancante } = await import('../lib/collega/taskmanager.mjs');
  const casa = casaInventata(t);
  const { opzioni } = strumenti(casa);
  await cerca({ config: casa.config, ...opzioni });
  const conn = propostaPerLaPagina(casa.config.cartellaDati).voci.filter((v) => v.tipo === 'connettore');
  const slack = conn.find((v) => v.gestito === 'slack');
  const task = conn.find((v) => v.gestito === 'task');
  // le frasi vere delle due schede: il task manager senza connettore, e un connettore di Claude da ricollegare
  const frasi = {
    task: fraseConnettoreMancante({}),
    slack: 'Il connettore «claude.ai Slack» c\'è, ma non è collegato al tuo Slack (o il collegamento è scaduto). Collegalo su claude.ai, Slack, «Collega»; poi premi di nuovo «Verifica».',
  };
  assert.match(frasi.task, /qui sotto.*premi di nuovo «Prova il collegamento»/, 'la frase della scheda (se cambia, cambia anche qui)');
  const { esiti } = await applica({ config: casa.config, ids: [slack.id, task.id], ...opzioni, collegaConnettore: async (g) => { throw new ErroreJarvis(frasi[g]); } });
  for (const id of [slack.id, task.id]) {
    const m = esiti[id].messaggio;
    assert.doesNotMatch(m, /qui sotto|premi di nuovo|torna qui/, m);
    assert.match(m, /nella sua scheda in «Collega»/, m);
  }
  assert.match(esiti[task.id].messaggio, /^Nel tuo Claude Code non c'è il connettore di Wevion Task\. Aggiungilo con il comando che trovi nella sua scheda in «Collega» \(.*\), poi premi «Prova il collegamento» nella sua scheda in «Collega»\.$/);
  assert.match(esiti[slack.id].messaggio, /poi premi «Verifica» nella sua scheda in «Collega»\.$/);
  // e le altre frasi restano com'erano
  assert.equal(frasePerConfigura('Il connettore «x» c\'è, ma adesso Slack non risponde (forse manca la rete). Riprova fra qualche minuto.'), 'Il connettore «x» c\'è, ma adesso Slack non risponde (forse manca la rete). Riprova fra qualche minuto.');
  assert.equal(frasePerConfigura('Nel tuo Claude non trovo il connettore di Slack. Aggiungilo su claude.ai. Poi torna qui e premi di nuovo «Verifica».'), 'Nel tuo Claude non trovo il connettore di Slack. Aggiungilo su claude.ai. Poi premi «Verifica» nella sua scheda in «Collega».');
});

// ───────────────────────────── la pagina ─────────────────────────────

const QUANDO = '2026-12-03T17:00:05.000Z';
function proposta() {
  return {
    cercato: '2026-12-03T17:00:00.000Z', finito: QUANDO, applicata: null, negati: [], saltati: [],
    voci: [
      { id: 'md-claude', tipo: 'md', nome: 'I tuoi md di Claude Code', gia: false, si: true, esito: null, file: 4, dove: ['~/.claude'], conti: { regole: 3, ricordi: 1, documenti: 0 } },
      { id: 'fonte-posthog', tipo: 'fonte', nome: 'PostHog', fonte: 'posthog', dove: '~/Progetti/sito/.env', nomi: ['POSTHOG_PERSONAL_API_KEY'], manca: [], altri: [], gia: false, si: true, aMano: false, esito: null },
      { id: 'gh', tipo: 'gh', nome: 'GitHub con gh', fonte: 'github', chi: 'anna-verdi', gia: false, si: true, esito: null },
      { id: 'connettore-slack', tipo: 'connettore', nome: 'Slack', indirizzo: 'mcp.slack.com', programma: '', stato: 'ok', gestito: 'slack', gia: false, si: true, esito: null },
      { id: 'fonte-slack', tipo: 'fonte', nome: 'Slack', fonte: 'slack', dove: '~/Progetti/chat/.env', nomi: ['SLACK_USER_TOKEN'], manca: [], altri: [], gia: false, si: false, aMano: true, esito: null },
    ],
  };
}
const dati = (p, avanzamento = null) => ({ modo: 'vero', configura: { avanzamento, proposta: p } });

test('la lista: nasce acceso quello sicuro (fonti, gh), spento md e connettori con il perché; un solo pulsante con il numero', () => {
  const p = proposta();
  const [md, ph, gh, conn] = p.voci;
  assert.deepEqual([accesoDiSerie(md), accesoDiSerie(ph), accesoDiSerie(gh), accesoDiSerie(conn)], [false, true, true, false]);
  assert.equal(sceltaDi(md, { configura: { scelte: { 'md-claude': true } } }), true);
  assert.equal(sceltaDi(ph, { configura: { scelte: { 'fonte-posthog': false } } }), false);
  assert.equal(quanteScelte(dati(p), {}), 2);
  const html = schedaConfigura(dati(p), new Date('2026-12-03T17:01:00Z'), { esiti: {}, errori: {}, inCorso: {} });
  const l = leggibile(html);
  // una riga per cosa, nome in chiaro, una frase, l'interruttore a destra
  assert.match(l, /Dai tuoi md di Claude Code: 3 regole e 1 ricordo Le porto qui: entrano solo quando dici «Tieni», e non mi danno permessi\. Parte su no: le scegli tu\./);
  assert.match(l, /Slack, con il tuo Claude Lo leggo con il tuo Claude, solo in lettura\. Parte su no: è un connettore che può anche scrivere\./);
  assert.match(l, /PostHog Lo leggo in sola lettura, con la chiave che hai già, e ti dico se funziona\./);
  assert.match(html, /aria-checked="true" aria-label="PostHog"[^>]*>.*?<span class="interruttore-stato">Sì<\/span>/);
  assert.match(html, /aria-checked="false" aria-label="Slack, con il tuo Claude"[^>]*>.*?<span class="interruttore-stato">No<\/span>/);
  // prima quello che nasce acceso
  assert.ok(html.indexOf('voce-fonte-posthog') < html.indexOf('voce-md-claude'));
  // «Dettagli» chiuso; Slack con la chiave senza interruttore
  assert.match(html, /<details class="scelta-dettagli" data-k="dettagli-fonte-posthog"><summary>Dettagli<\/summary><p>da ~\/Progetti\/sito\/\.env \(POSTHOG_PERSONAL_API_KEY\)<\/p><\/details>/);
  assert.doesNotMatch(html, /<details[^>]* open/);
  assert.doesNotMatch(html, /data-id="fonte-slack"/);
  // un solo pulsante principale, con il numero; niente «Sì a tutte»
  assert.equal(html.split('bottone-pieno').length - 1, 1);
  assert.match(l, /Collega quello che ho scelto \(2\)/);
  assert.doesNotMatch(html, /configura-tutte|Sì a tutte/);
  // niente scelto: il pulsante è fermo
  const nessuna = schedaConfigura(dati(p), new Date(), { esiti: {}, errori: {}, inCorso: {}, configura: { scelte: { 'fonte-posthog': false, gh: false } } });
  assert.match(nessuna, /data-azione="configura-applica"[^>]* disabled/);
  assert.match(leggibile(nessuna), /Collega quello che ho scelto \(0\)/);
  // ogni classe ha la sua regola
  const css = leggi('../pannello/pubblico/configura.css') + leggi('../pannello/pubblico/stile.css');
  for (const c of ['scelte', 'scelta-riga', 'scelta-si', 'scelta-testo', 'scelta-nome', 'scelta-frase', 'scelta-dettagli', 'interruttore-grande', 'scelte-piede', 'scelte-altro', 'scelte-titolo']) {
    assert.match(css, new RegExp(`\\.${c}[\\s,{.:\\[]`), c);
  }
});

test('i clic: l\'interruttore cambia la scelta, «Collega quello che ho scelto» manda gli id scelti; nel benvenuto la ricerca va con i connettori', () => {
  const mandati = [];
  const stato = { dati: dati(proposta()), ui: { esiti: {}, errori: {} } };
  let disegni = 0;
  const strumenti = {
    stato,
    api: async (url, corpo) => { mandati.push([url, corpo]); return { ok: true, messaggio: 'ok' }; },
    esegui: (chi, lavoro) => { lavoro(); },
    disegna: () => { disegni += 1; },
  };
  azioneConfigura('configura-applica', { dataset: {} }, strumenti);
  assert.deepEqual(mandati.at(-1), ['/api/configura', { azione: 'applica', ids: ['fonte-posthog', 'gh'] }], 'di serie: le fonti e gh');
  azioneConfigura('configura-scegli', { dataset: { id: 'md-claude' } }, strumenti);
  azioneConfigura('configura-scegli', { dataset: { id: 'gh' } }, strumenti);
  azioneConfigura('configura-scegli', { dataset: { id: 'connettore-slack' } }, strumenti);
  assert.equal(disegni, 3);
  azioneConfigura('configura-applica', { dataset: {} }, strumenti);
  assert.deepEqual(mandati.at(-1), ['/api/configura', { azione: 'applica', ids: ['fonte-posthog', 'md-claude', 'connettore-slack'] }]);
  // un id che non c'è non cambia niente
  azioneConfigura('configura-scegli', { dataset: { id: 'boh' } }, strumenti);
  assert.equal(stato.ui.configura.scelte.boh, undefined);
  // tutto spento: non manda niente
  for (const id of ['fonte-posthog', 'md-claude', 'connettore-slack']) azioneConfigura('configura-scegli', { dataset: { id } }, strumenti);
  const quanti = mandati.length;
  azioneConfigura('configura-applica', { dataset: {} }, strumenti);
  assert.equal(mandati.length, quanti);
  // dalla pagina «cerca» azzera le scelte; nel benvenuto segna quando è partita e con i connettori decisi da app.js
  stato.ui.benvenuto = { passo: 'configura' };
  azioneConfigura('configura-cerca', null, { ...strumenti, connettori: true });
  assert.deepEqual(mandati.at(-1), ['/api/configura', { azione: 'cerca', connettori: true }]);
  assert.deepEqual(stato.ui.configura.scelte, {});
  assert.equal(stato.ui.benvenuto.connettori, true);
  assert.ok(Date.parse(stato.ui.benvenuto.partita) <= Date.now());
});

test('il passo «Mi configuro da solo»: parte, gira, le scelte, il lavoro dopo il clic, i tre numeri con il perché, «Avanti»', () => {
  const adesso = new Date('2026-12-03T17:01:00Z');
  const ui = (extra = {}) => ({ esiti: {}, errori: {}, inCorso: {}, benvenuto: { passo: 'configura' }, ...extra });
  // niente ancora: la pagina la lancia da sola
  assert.equal(faseConfigura(dati(null), ui()), 'parto');
  assert.match(leggibile(passoConfigura(dati(null), ui(), adesso)), /Mi configuro da solo Guardo sul tuo computer cosa hai già: .* Comincio…/);
  // partita da questo benvenuto: la proposta di prima non vale, si aspetta quella nuova
  const partita = '2026-12-03T17:05:00.000Z';
  assert.equal(faseConfigura(dati(proposta()), ui({ benvenuto: { passo: 'configura', partita } })), 'parto');
  // gira
  const gira = { stato: 'in-corso', iniziato: partita, passi: [{ id: 'md', titolo: 'I tuoi md', stato: 'in-corso' }, { id: 'chiavi', titolo: 'Le chiavi nei .env', stato: 'attesa' }] };
  assert.equal(faseConfigura(dati(null, gira), ui()), 'lavoro');
  // la ricerca nuova è finita: le scelte
  assert.equal(faseConfigura(dati({ ...proposta(), cercato: '2026-12-03T17:05:01.000Z' }), ui({ benvenuto: { passo: 'configura', partita } })), 'scelte');
  const scelte = passoConfigura(dati(proposta()), ui(), adesso);
  assert.match(leggibile(scelte), /Mi configuro da solo Ecco cosa ho trovato\. Scegli tu cosa collegare: il sì è l'interruttore a destra\./);
  assert.match(scelte, /data-azione="configura-applica"/);
  assert.match(scelte, /data-k="non-adesso" data-azione="benvenuto-avanti">Non adesso</);
  // dopo il clic: i collegamenti girano (senza il passo delle chiavi)
  const collega = { stato: 'in-corso', iniziato: '2026-12-03T17:02:00.000Z', passi: [{ id: 'fonti', titolo: 'Le fonti', stato: 'in-corso' }] };
  assert.match(leggibile(passoConfigura(dati(proposta(), collega), ui(), adesso)), /Collego quello che hai scelto\./);
  // finito: tre numeri (collegati, saltati, non riusciti con il perché) e «Avanti»
  const fatta = proposta();
  const giro = '2026-12-03T17:02:30.000Z';
  fatta.applicata = { quando: giro };
  fatta.voci[1] = { ...fatta.voci[1], si: false, esito: { ok: true, messaggio: 'Fonte collegata: PostHog.', quando: giro } };
  fatta.voci[3] = { ...fatta.voci[3], esito: { ok: false, messaggio: 'Il connettore non risponde.', quando: giro } };
  const e = esitoApplica(fatta);
  assert.deepEqual([e.collegati.length, e.saltati.map((v) => v.id), e.no.length], [1, ['md-claude', 'gh'], 1]);
  assert.equal(faseConfigura(dati(fatta), ui()), 'fatto');
  const fine = passoConfigura(dati(fatta), ui(), adesso);
  assert.match(leggibile(fine), /Fatto\. Ecco com'è andata\. 1 collegato 2 saltati 1 non riuscito Slack, con il tuo Claude : Il connettore non risponde\. Avanti/);
  assert.match(fine, /data-azione="benvenuto-avanti">Avanti</);
  // una ricerca nuova dopo il giro: di nuovo le scelte
  assert.equal(faseConfigura(dati({ ...fatta, finito: '2026-12-03T17:09:00.000Z' }), ui()), 'scelte');
  // la ricerca si è fermata: lo dice, «Riprova» e «Avanti»
  const errore = { stato: 'errore', iniziato: partita, passi: [{ id: 'md', titolo: 'I tuoi md', stato: 'errore' }] };
  const rotta = passoConfigura(dati(null, errore), ui({ benvenuto: { passo: 'configura', partita } }), adesso);
  assert.match(leggibile(rotta), /La ricerca si è fermata\./);
  assert.match(rotta, /data-azione="configura-cerca">Riprova/);
  // non è partita (gira già un altro sync): l'errore, «Riprova» e «Avanti»
  const nonPartita = passoConfigura(dati(null), ui({ errori: { configura: 'Un sync alla volta: aspetta che finisca.' } }), adesso);
  assert.match(leggibile(nonPartita), /Un sync alla volta: aspetta che finisca\..*Avanti Riprova/);
  // con i dati di esempio niente: nel benvenuto il passo non c'è
  assert.equal(benvenuto({ modo: 'esempio', claudeCode: { trovato: false } }, adesso, { benvenuto: { passo: 'configura' } }), '');
});

test('app.js: il benvenuto si apre su Claude, va avanti da solo quando il cervello è partito, lancia la ricerca, «Più tardi» lo chiude', () => {
  const app = leggi('../pannello/pubblico/app.js').replace(/^\s*\/\/.*$/gm, '');
  // aperto da solo: dal passo 1, o da «Mi configuro da solo» se il cervello è già partito (vedi benvenuto-partito)
  assert.match(app, /apriBenvenuto\(V\.passoDiRipresa\(dati\)\)/);
  assert.match(app, /case 'benvenuto-apri':\s+apriBenvenuto\(V\.primoPasso\(stato\.dati\)\);/);
  assert.match(app, /if \(b\.passo === 'claude' && b\.daSpento && V\.cervelloPartito\(stato\.dati\)\) \{/);
  assert.match(app, /if \(b\.passo === 'configura' && !b\.avviata\) \{\s+b\.avviata = true;\s+if \(avanzamentoDi\(stato\.dati\)\?\.stato === 'in-corso'\) return;\s+if \(propostaConfigura\(stato\.dati\)\?\.cercato\) return;\s+azioneConfigura\('configura-cerca', null, \{ stato, api, esegui, disegna, connettori: stato\.dati\.cervello\?\.acceso === true \}\);/);
  assert.match(app, /seguiBenvenuto\(\);\s+disegna\(\);\s+\}/, 'a ogni dato nuovo');
  assert.match(app, /if \(azione === 'claude-entra' \|\| azione === 'claude-ricontrolla'\) \{\s+azioneCervello\(azione === 'claude-entra' \? 'entra' : 'ricontrolla'\);/);
  assert.match(app, /if \(cosa === 'ricontrolla' && risposta\?\.trovato === true\) return;/, '«Ricontrolla»: niente frase doppia');
  assert.match(app, /case 'benvenuto-chiudi':\s+chiudiBenvenuto\(false\);/);
  assert.match(app, /await salvaAspetto\(\{ benvenuto: fatto \? \{ fatto: true \} : \{ chiuso: true \} \}\);/);
  // il benvenuto non si riapre da solo per chi l'ha già fatto o chiuso (chi aggiorna non lo rivede)
  assert.match(app, /if \(dati\.aspetto\.benvenuto\?\.fatto !== true && dati\.aspetto\.benvenuto\?\.chiuso !== true\) apriBenvenuto/);
});

test('il benvenuto nuovo arriva con la 0.6.0: la versione è almeno quella (anche dopo l\'unione con altri rami che la alzano)', () => {
  const costruisci = fs.readFileSync(fileURLToPath(new URL('../mac/costruisci.sh', import.meta.url)), 'utf8');
  const versione = costruisci.match(/^VERSIONE='(\d+)\.(\d+)\.(\d+)'$/m)?.slice(1).map(Number);
  assert.ok(versione, 'VERSIONE in mac/costruisci.sh');
  const [a, b] = versione;
  assert.ok(a > 0 || b >= 6, `versione ${versione.join('.')} prima della 0.6.0`);
});
