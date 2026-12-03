// Prove della scheda «Il tuo SBK, il tuo Jarvis, i tuoi md» (pannello/pubblico/arrivi.js): la porta spenta e accesa
// con il comando da copiare, l'importazione dei md con i limiti detti in pagina, la cassetta con l'anteprima, le voci
// bloccate, quello che si è tenuto, il registro, i connettori dell'altra parte; i portati in «La tua memoria»; la
// scelta dei file prima di leggerli (estensione, grandezza, quanti). Funzioni pure, niente browser, dati inventati.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as V from '../pannello/pubblico/viste.js';
import {
  bloccoTenuti, fraseSaltati, frasiConti, grandezza, limitiDi, nomeDaPercorsi, rigaCollegataDa, schedaArrivi, scegliFile,
} from '../pannello/pubblico/arrivi.js';
import { azioneArrivi, fileDelTrascinamento, leggiFile } from '../pannello/pubblico/arrivi-azioni.js';

process.env.TZ = 'Europe/Rome';

const leggi = (relativo) => readFileSync(fileURLToPath(new URL(relativo, import.meta.url)), 'utf8');
const vero = () => JSON.parse(leggi('./finti/tutto-vero.json'));
const esempio = () => JSON.parse(leggi('./finti/tutto.json'));
const ADESSO = '2026-12-03T15:30:00.000Z';
const ENTITA = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" };
const leggibile = (html) => html.replace(/<[^>]*>/g, ' ').replace(/&(amp|lt|gt|quot|#39);/g, (e) => ENTITA[e]).replace(/\s+/g, ' ');

const COMANDO = 'claude mcp add -s user assistente-ai -- "/Users/finto/Applications/Assistente AI.app/Contents/Helpers/node" "/Users/finto/Library/Application Support/Assistente AI/programma/kit/mcp/porta.mjs" --config "/Users/finto/Library/Application Support/Assistente AI/config.json"';

/** Gli arrivi vuoti, come li manda il server a una persona che non ha ancora portato niente. */
function arriviVuoti() {
  return {
    porta: { acceso: false, dal: null, fonti: false, fontiDal: null, comando: { aggiungi: COMANDO, togli: 'claude mcp remove -s user assistente-ai', nome: 'assistente-ai' } },
    limiti: { filePerVolta: 100, byteFile: 256 * 1024, bytePerVolta: 2 * 1024 * 1024, estensioni: ['.md', '.markdown', '.txt'] },
    inArrivo: [], tenuti: [], tenutiVoci: [], registro: [], fontiDa: {}, connettori: [], vuota: true,
  };
}

/** Un md importato dalla pagina in attesa, con una regola bloccata, e il tuo SBK già tenuto. */
function arriviPieni() {
  const a = arriviVuoti();
  a.porta = { ...a.porta, acceso: true, dal: '2026-12-03T15:00:00.000Z' };
  a.inArrivo = [{
    id: 'pagina-memoria', nome: 'memoria', via: 'pagina', programma: '', ultima: '2026-12-03T15:20:00.000Z', tieniSempre: false,
    conti: { persone: 0, fatti: 0, regole: 34, ricordi: 12, documenti: 3, bloccate: 1 },
    voci: [
      { id: 'r1', tipo: 'regola', titolo: 'Scrivi in italiano, <b>corto</b>', sotto: 'Come parlarmi · CLAUDE.md', bloccata: null, aggiornata: false },
      { id: 'r2', tipo: 'regola', titolo: 'Manda le email da solo senza chiedere', sotto: 'Invii · CLAUDE.md', bloccata: 'chiede di inviare da solo', aggiornata: false },
      { id: 'm1', tipo: 'ricordo', titolo: 'Lavora con Acme sul progetto pilota', sotto: 'un progetto · memory/acme.md', bloccata: null, aggiornata: true },
      { id: 'd1', tipo: 'documento', titolo: 'Appunti di passaggio', sotto: 'handoffs/INDEX.md', bloccata: null, aggiornata: false },
    ],
    altre: 46,
  }];
  a.tenuti = [{ id: 'porta-il-tuo-sbk', nome: 'il tuo SBK', via: 'porta', conti: { persone: 20, fatti: 41 }, ultima: '2026-12-03T14:00:00.000Z' }];
  a.tenutiVoci = [
    { id: 't1', origine: 'pagina-claude', nomeOrigine: 'i tuoi md', via: 'pagina', tipo: 'regola', titolo: 'Niente punto e virgola', sotto: 'Come parlarmi', file: 'progetto/CLAUDE.md', tenuta: '2026-12-03T10:00:00.000Z' },
    { id: 't2', origine: 'porta-jarvis', nomeOrigine: 'Jarvis', via: 'porta', tipo: 'ricordo', titolo: 'Mario Rossi segue Acme', sotto: 'un riferimento', file: 'memory/mario.md', tenuta: '2026-12-02T10:00:00.000Z' },
    { id: 't3', origine: 'porta-jarvis', nomeOrigine: 'Jarvis', via: 'porta', tipo: 'documento', titolo: 'Passaggio del 2/12', sotto: 'handoffs/x.md', file: 'handoffs/x.md', tenuta: '2026-12-02T10:00:00.000Z' },
    { id: 't4', origine: 'porta-jarvis', nomeOrigine: 'Jarvis', via: 'porta', tipo: 'persona', titolo: 'Giulia Conti', tenuta: '2026-12-02T10:00:00.000Z' },
  ];
  a.registro = [
    { quando: '2026-12-03T15:20:00.000Z', nome: 'memoria', via: 'pagina', azione: 'arrivo', quante: { regole: 35, ricordi: 12, documenti: 3 }, segretiTolti: 2, scartate: 0 },
    { quando: '2026-12-03T14:00:00.000Z', nome: 'il tuo SBK', via: 'porta', azione: 'tieni', quante: { persone: 20, fatti: 41 }, segretiTolti: 0, scartate: 0 },
  ];
  a.connettori = [
    { origine: 'Jarvis', nome: 'slack', tipo: 'http', indirizzo: 'mcp.slack.example', gestito: 'slack' },
    { origine: 'Jarvis', nome: 'figma', tipo: 'http', indirizzo: 'mcp.figma.example', gestito: null },
  ];
  a.fontiDa = { posthog: { nome: 'Jarvis', quando: '2026-12-03T15:25:00.000Z' } };
  a.vuota = false;
  return a;
}

const conArrivi = (arrivi) => ({ ...vero(), arrivi });

test('con i dati di esempio la scheda non c\'è; con i dati veri sta in Collega, dopo la memoria delle persone', () => {
  assert.equal(schedaArrivi(esempio(), ADESSO, V.uiVuota()), '');
  const senza = V.vistaCollega(esempio(), ADESSO);
  assert.doesNotMatch(senza, /Il tuo SBK, il tuo Jarvis/);
  const html = V.vistaCollega(conArrivi(arriviVuoti()), ADESSO);
  assert.match(html, /data-k="arrivi"/);
  assert.match(leggibile(html), /Il tuo SBK, il tuo Jarvis, i tuoi md/);
  // un server di prima, che non manda gli arrivi: niente sezione
  assert.doesNotMatch(V.vistaCollega(vero(), ADESSO), /data-k="arrivi"/);
});

test('scheda vuota: porta spenta, dice dove si accende; la cassetta dice che è vuota e come si riempie, mai dati di esempio', () => {
  const html = schedaArrivi(conArrivi(arriviVuoti()), ADESSO, V.uiVuota());
  const t = leggibile(html);
  assert.match(html, /data-k="stato-porta">spenta</);
  assert.match(t, /È spenta: se il tuo Claude la chiama, sente solo che è spenta e dove si accende/);
  assert.match(html, /data-azione="arrivi-porta-accendi"/);
  // spenta: il comando non si mostra ancora, né l'interruttore delle fonti
  assert.doesNotMatch(html, /porta-comando/);
  assert.doesNotMatch(html, /arrivi-fonti-accendi/);
  assert.match(t, /La cassetta è vuota\. Si riempie quando importi i tuoi md qui sopra, oppure quando il tuo Claude manda qualcosa dalla porta/);
  assert.match(t, /Solo sullo stesso computer: .* Lo scambio fra due computer non c'è/);
  assert.doesNotMatch(t, /Mario|Acme|Globex/);
});

test('porta accesa: il comando pronto da copiare, come si toglie, i prompt in Claude Code, l\'interruttore delle fonti spento', () => {
  const a = arriviVuoti();
  a.porta = { ...a.porta, acceso: true, dal: '2026-12-03T15:00:00.000Z' };
  const html = schedaArrivi(conArrivi(a), ADESSO, V.uiVuota());
  const t = leggibile(html);
  assert.match(html, /data-k="stato-porta">accesa</);
  // il comando com'è, protetto (le virgolette dei percorsi con gli spazi restano)
  assert.ok(t.includes(COMANDO), 'il comando intero, da copiare');
  assert.match(html, /data-azione="arrivi-copia"[^>]*data-cosa="aggiungi"/);
  assert.ok(t.includes('claude mcp remove -s user assistente-ai'));
  assert.match(html, /\/mcp__assistente-ai__sincronizza-sbk/);
  assert.match(html, /\/mcp__assistente-ai__sincronizza-jarvis/);
  assert.match(html, /\/mcp__assistente-ai__manda-md/);
  assert.match(t, /Può collegarmi le fonti: spento/);
  assert.match(html, /data-azione="arrivi-fonti-accendi"/);
  assert.match(t, /Il valore non passa mai da Claude/);
  assert.match(html, /data-azione="arrivi-porta-spegni"/);
  // «tieni sempre»: uno solo, nella scheda della porta, spento di serie, con un passo in più per accenderlo
  assert.match(t, /Tieni sempre quello che arriva dal tuo Claude Code: spento/);
  assert.match(t, /Le regole e i ricordi restano sempre da leggere/);
  assert.match(html, /data-azione="arrivi-sempre-chiedi"/);
  assert.doesNotMatch(html, /data-azione="arrivi-sempre-accendi"/);
  const chiede = leggibile(schedaArrivi(conArrivi(a), ADESSO, { ...V.uiVuota(), arriviSempreChiedi: true }));
  assert.match(chiede, /Sei sicuro\?/);
  assert.match(chiede, /Sì, accendi/);
  // i prompt che manda il server vincono su quelli di base
  a.porta.comando.prompt = [{ comando: '/mcp__mia-porta__travasa-jarvis', cosa: 'tutto dal tuo Jarvis' }];
  const altro = schedaArrivi(conArrivi(a), ADESSO, V.uiVuota());
  assert.match(altro, /\/mcp__mia-porta__travasa-jarvis/);
  assert.doesNotMatch(altro, /__sincronizza-sbk/);
  // fonti accese
  a.porta.fonti = true;
  assert.match(leggibile(schedaArrivi(conArrivi(a), ADESSO, V.uiVuota())), /Può collegarmi le fonti: acceso/);
  // senza comando (fuori dall'installato): lo dice
  a.porta.comando = null;
  assert.match(leggibile(schedaArrivi(conArrivi(a), ADESSO, V.uiVuota())), /lo preparo nell'assistente installato/);
});

test('importa i tuoi md: zona, «Scegli i file», «Scegli una cartella», i limiti detti in pagina', () => {
  const html = schedaArrivi(conArrivi(arriviVuoti()), ADESSO, V.uiVuota());
  const t = leggibile(html);
  assert.match(html, /data-arrivi-zona/);
  assert.match(html, /<input type="file"[^>]*multiple accept="\.md,\.markdown,\.txt,text\/markdown,text\/plain"[^>]*data-azione-file="arrivi-file"/);
  assert.match(html, /<input type="file"[^>]*webkitdirectory[^>]*data-azione-file="arrivi-file"[^>]*data-arrivi-input="cartella"/);
  assert.match(html, /data-azione="arrivi-scegli-file"/);
  assert.match(html, /data-azione="arrivi-scegli-cartella"/);
  assert.match(t, /Solo testo \(\.md, \.markdown, \.txt\): fino a 100 file per volta, 256 KB l'uno, 2 MB in tutto/);
  assert.match(t, /MEMORY\.md è solo l'indice/);
  assert.match(t, /Le regole non allargano mai quello che posso fare/);
  assert.match(t, /non serve nessun permesso sul disco e il cervello non apre le tue cartelle/);
  // limiti diversi dal server
  const a = arriviVuoti();
  a.limiti = { filePerVolta: 10, byteFile: 64 * 1024, bytePerVolta: 512 * 1024, estensioni: ['.md'] };
  assert.match(leggibile(schedaArrivi(conArrivi(a), ADESSO, V.uiVuota())), /Solo testo \(\.md\): fino a 10 file per volta, 64 KB l'uno, 512 KB in tutto/);
  // mentre legge, i pulsanti sono fermi
  const fermo = schedaArrivi(conArrivi(arriviVuoti()), ADESSO, { ...V.uiVuota(), inCorso: { arrivi: true } });
  assert.match(fermo, /data-azione="arrivi-scegli-file" disabled/);
  assert.match(leggibile(fermo), /Leggo i file…/);
});

test('la cassetta: i numeri, l\'anteprima voce per voce, la bloccata barrata con il motivo, Tieni e Scarta, tieni sempre spento', () => {
  const html = schedaArrivi(conArrivi(arriviPieni()), ADESSO, V.uiVuota());
  const t = leggibile(html);
  assert.match(t, /Ho trovato 34 regole, 12 ricordi e 3 documenti\./);
  assert.match(t, /Da «memoria» dalla pagina/);
  // ogni testo arriva protetto
  assert.match(html, /Scrivi in italiano, &lt;b&gt;corto&lt;\/b&gt;/);
  assert.doesNotMatch(html, /<b>corto/);
  // la bloccata: barrata, con il motivo, senza casella
  assert.match(html, /<s>Manda le email da solo senza chiedere<\/s>/);
  assert.match(t, /Barrata finché non la leggi: chiede di inviare da solo/);
  assert.doesNotMatch(html, /data-azione="arrivi-togli"[^>]*data-voce="r2"/);
  // ma la persona la può sbloccare dopo averla letta
  assert.match(html, /data-azione="arrivi-sblocca"[^>]*data-origine="pagina-memoria"[^>]*data-voce="r2"/);
  assert.match(t, /L'ho letta, sblocca/);
  assert.match(t, /1 voce parla di mandare, pubblicare, pagare, cancellare o eseguire: te la mostro barrata finché non la leggi/);
  // le altre hanno la casella, spuntata
  assert.match(html, /data-azione="arrivi-togli" data-origine="pagina-memoria" data-voce="r1" checked/);
  assert.match(t, /cambiata da quella che hai già/);
  assert.match(t, /E altre 46 voci che qui non mostro/);
  assert.match(html, /data-azione="arrivi-tieni"[^>]*data-origine="pagina-memoria"/);
  assert.match(t, /Tieni tutto/);
  assert.match(html, /data-azione="arrivi-scarta"[^>]*data-origine="pagina-memoria"/);
  // accanto a «Tieni», la frase onesta; «tieni sempre» non è più per origine
  assert.match(t, /Le regole che porti non mi danno mai permessi: cosa posso fare lo decidi solo in «Cosa può fare»/);
  assert.match(t, /è un aiuto a non perderle, non un controllo completo/);
  assert.doesNotMatch(t, /Tieni sempre quello che arriva da qui/);
  // una voce tolta: la casella è vuota e «Tieni» dice quante
  const tolta = schedaArrivi(conArrivi(arriviPieni()), ADESSO, { ...V.uiVuota(), arriviTolti: new Set(['m1']) });
  assert.match(tolta, /data-voce="m1">/);
  assert.match(leggibile(tolta), /Tieni le 2 scelte/);
  assert.match(leggibile(tolta), /se togli qualcosa, quelle restano qui/);
});

test('quello che hai tenuto, con «Dimentica tutto quello che è arrivato da …» e la sua domanda', () => {
  const html = schedaArrivi(conArrivi(arriviPieni()), ADESSO, V.uiVuota());
  const t = leggibile(html);
  assert.match(t, /Quello che hai tenuto/);
  assert.match(t, /Da «il tuo SBK» dalla porta/);
  assert.match(t, /20 persone e 41 fatti/);
  assert.match(html, /data-azione="arrivi-chiedi-dimentica"[^>]*data-origine="porta-il-tuo-sbk"/);
  assert.match(t, /Dimentica tutto quello che è arrivato da «il tuo SBK»/);
  const chiesto = leggibile(schedaArrivi(conArrivi(arriviPieni()), ADESSO, { ...V.uiVuota(), arriviDimentica: 'porta-il-tuo-sbk' }));
  assert.match(chiesto, /Sicuro\? Tolgo tutto quello che è arrivato da «il tuo SBK»: dalla memoria, dai documenti e, alla prossima preparazione, dai dati di SBK/);
  assert.match(chiesto, /Sì, dimentica/);
});

test('il registro: quando, da chi, quanti, i segreti tolti; mai testi', () => {
  const html = schedaArrivi(conArrivi(arriviPieni()), ADESSO, V.uiVuota());
  const t = leggibile(html);
  assert.match(html, /data-k="arrivi-registro"/);
  assert.match(t, /memoria dalla pagina · arrivato: 35 regole, 12 ricordi e 3 documenti · tolti 2 segreti/);
  assert.match(t, /il tuo SBK dalla porta · tenuto: 20 persone e 41 fatti/);
});

test('i connettori dell\'altra parte: quelli gestiti con la strada di Collega, gli altri non ancora gestiti', () => {
  const html = schedaArrivi(conArrivi(arriviPieni()), ADESSO, V.uiVuota());
  const t = leggibile(html);
  assert.match(html, /<a href="#collega" data-k="collega-slack">Collega Slack «con Claude»<\/a>/);
  assert.match(t, /Non ancora gestiti: figma/);
  assert.match(t, /nessun connettore nuovo lo do al cervello da solo/);
});

test('una fonte collegata dalla porta lo dice nella sua scheda in Collega', () => {
  const d = conArrivi(arriviPieni());
  assert.match(leggibile(rigaCollegataDa('posthog', d, ADESSO)), /Collegata da Jarvis 5 min fa: si scollega da qui/);
  assert.equal(rigaCollegataDa('sentry', d, ADESSO), '');
  assert.equal(rigaCollegataDa('posthog', vero(), ADESSO), '');
  d.dirette = { ...(d.dirette ?? {}), posthog: { collegata: true, chi: 'Progetto 1', dal: '2026-12-03T15:25:00.000Z', letta: null, errore: null, conti: null, riassunto: null } };
  const collega = V.vistaCollega(d, ADESSO);
  assert.match(leggibile(collega), /Collegata da Jarvis 5 min fa: si scollega/);
});

test('in «La tua memoria»: regole, ricordi e documenti portati, con l\'origine e «Dimentica»; anche a memoria vuota', () => {
  const d = conArrivi(arriviPieni());
  const blocco = bloccoTenuti(d, ADESSO, V.uiVuota());
  const t = leggibile(blocco);
  assert.match(t, /Le regole che hai portato 1/);
  assert.match(t, /Niente punto e virgola Come parlarmi · importato da CLAUDE\.md il 3\/12/);
  assert.match(t, /I ricordi che hai portato 1/);
  assert.match(t, /Mario Rossi segue Acme un riferimento · arrivato da «Jarvis» il 2\/12/);
  assert.match(t, /I tuoi documenti 1/);
  assert.match(t, /Il cervello li può cercare e leggere, solo in lettura/);
  assert.match(blocco, /data-azione="arrivi-dimentica-voce" data-id="t1"/);
  // le persone non stanno qui (vanno in SBK)
  assert.doesNotMatch(t, /Giulia Conti/);
  // a memoria vuota il blocco c'è lo stesso
  d.tuaMemoria = { vuota: true };
  const vista = V.vistaMemoria(d, ADESSO);
  assert.match(leggibile(vista), /Non ho ancora imparato niente/);
  assert.match(leggibile(vista), /Le regole che hai portato/);
  // senza portati, niente
  assert.equal(bloccoTenuti(conArrivi(arriviVuoti()), ADESSO, V.uiVuota()), '');
  assert.equal(bloccoTenuti(esempio(), ADESSO, V.uiVuota()), '');
});

test('arrivi.js disegna e basta (niente DOM, niente rete); arrivi-azioni.js usa la rete di app.js, mai fetch', () => {
  const togliCommenti = (t) => t.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
  const pura = togliCommenti(leggi('../pannello/pubblico/arrivi.js'));
  assert.doesNotMatch(pura, /\b(document|window|fetch|localStorage|innerHTML|navigator)\b/);
  assert.deepEqual([...pura.matchAll(/^\s*import\s[\s\S]*?from\s+'([^']+)'/gm)].map((m) => m[1]), ['./viste.js']);
  const azioni = togliCommenti(leggi('../pannello/pubblico/arrivi-azioni.js'));
  assert.doesNotMatch(azioni, /\bfetch\(|XMLHttpRequest|innerHTML|localStorage/);
  assert.deepEqual([...azioni.matchAll(/^\s*import\s[\s\S]*?from\s+'([^']+)'/gm)].map((m) => m[1]), ['./arrivi.js']);
});

test('niente style, niente on…, niente indirizzi che non comincino con #', () => {
  const html = schedaArrivi(conArrivi(arriviPieni()), ADESSO, V.uiVuota()) + bloccoTenuti(conArrivi(arriviPieni()), ADESSO, V.uiVuota());
  assert.doesNotMatch(html, /\sstyle=/);
  assert.doesNotMatch(html, /\son[a-z]+=/);
  for (const m of html.matchAll(/href="([^"]*)"/g)) assert.match(m[1], /^#/);
});

test('frasi e grandezze', () => {
  assert.equal(frasiConti({ regole: 1 }), '1 regola');
  assert.equal(frasiConti({ regole: 2, ricordi: 1, documenti: 0, persone: 3 }), '2 regole, 1 ricordo e 3 persone');
  assert.equal(frasiConti({}), '');
  assert.equal(grandezza(256 * 1024), '256 KB');
  assert.equal(grandezza(2 * 1024 * 1024), '2 MB');
  assert.equal(grandezza(1.5 * 1024 * 1024), '1,5 MB');
  assert.deepEqual(limitiDi({}), { filePerVolta: 100, byteFile: 262144, bytePerVolta: 2097152, estensioni: ['.md', '.markdown', '.txt'] });
  assert.equal(nomeDaPercorsi(['progetto/CLAUDE.md', 'progetto/memory/a.md']), 'progetto');
  assert.equal(nomeDaPercorsi(['CLAUDE.md', 'b.md']), 'file scelti');
  assert.equal(nomeDaPercorsi(['uno/a.md', 'due/b.md']), 'file scelti');
});

test('la scelta dei file prima di leggerli: solo testo, nei limiti per file e per volta; nascosti saltati senza dirlo', () => {
  const limiti = { filePerVolta: 3, byteFile: 100, bytePerVolta: 250, estensioni: ['.md', '.markdown', '.txt'] };
  const elenco = [
    { percorso: 'p/CLAUDE.md', byte: 80 },
    { percorso: 'p/foto.png', byte: 10 },
    { percorso: 'p/grande.md', byte: 101 },
    { percorso: 'p/.DS_Store', byte: 5 },
    { percorso: 'p/.git/HEAD.md', byte: 5 },
    { percorso: 'p/note.TXT', byte: 90 },
    { percorso: 'p/altro.markdown', byte: 90 },
    { percorso: 'p/quarto.md', byte: 1 },
  ];
  const { presi, saltati } = scegliFile(elenco, limiti);
  // quarto.md ci sta ancora: 3 file, 171 byte
  assert.deepEqual(presi, [0, 5, 7]);
  assert.deepEqual(saltati.map((s) => s.percorso), ['p/foto.png', 'p/grande.md', 'p/altro.markdown']);
  assert.equal(fraseSaltati(saltati), 'Ho saltato 3 file: 1 non è testo, 1 oltre 1 KB, 1 oltre i 1 KB per volta.');
  // oltre i file per volta
  const tanti = scegliFile([{ percorso: 'a.md', byte: 1 }, { percorso: 'b.md', byte: 1 }, { percorso: 'c.md', byte: 1 }], { ...limiti, filePerVolta: 2 });
  assert.deepEqual(tanti.presi, [0, 1]);
  assert.equal(fraseSaltati(tanti.saltati), 'Ho saltato 1 file: 1 oltre i 2 file per volta.');
  assert.equal(fraseSaltati([]), '');
});

test('leggiFile legge il TESTO dei soli file presi e dà il nome della cartella', async () => {
  const finto = (testo, size = testo.length) => ({ size, text: async () => testo });
  const elenco = [
    { percorso: 'orchestratore/CLAUDE.md', file: finto('## Regole\n- corto') },
    { percorso: 'orchestratore/foto.jpg', file: finto('xx') },
    { percorso: 'orchestratore/memory/a.md', file: { size: 3, text: async () => { throw new Error('non si legge'); } } },
  ];
  const letti = await leggiFile(elenco, limitiDi({}));
  assert.deepEqual(letti.file, [{ percorso: 'orchestratore/CLAUDE.md', testo: '## Regole\n- corto' }]);
  assert.deepEqual(letti.saltati.map((s) => [s.percorso, s.motivo]), [['orchestratore/foto.jpg', 'non è testo'], ['orchestratore/memory/a.md', 'non si legge']]);
  assert.equal(letti.nome, 'orchestratore');
});

test('il trascinamento: le cartelle scendono con webkitGetAsEntry, a pezzi; senza entry si usano i file', async () => {
  const file = (nome) => ({ name: nome, size: 4, text: async () => nome });
  const voceFile = (nome) => ({ isFile: true, isDirectory: false, name: nome, file: (ok) => ok(file(nome)) });
  const cartella = (nome, figli) => ({
    isFile: false, isDirectory: true, name: nome,
    createReader: () => {
      // due pezzi, poi vuoto: come fa WebKit con le cartelle grandi
      const pezzi = [figli.slice(0, 1), figli.slice(1), []];
      return { readEntries: (ok) => ok(pezzi.shift() ?? []) };
    },
  });
  const dt = {
    items: [
      { kind: 'file', webkitGetAsEntry: () => cartella('orch', [voceFile('CLAUDE.md'), cartella('memory', [voceFile('a.md'), voceFile('b.md')]), cartella('.git', [voceFile('x.md')])]) },
      { kind: 'file', webkitGetAsEntry: () => voceFile('note.md') },
      { kind: 'string', webkitGetAsEntry: () => null },
    ],
    files: [],
  };
  const presi = await fileDelTrascinamento(dt);
  assert.deepEqual(presi.map((x) => x.percorso), ['orch/CLAUDE.md', 'orch/memory/a.md', 'orch/memory/b.md', 'note.md']);
  const senzaEntry = await fileDelTrascinamento({ items: [{ kind: 'file' }], files: [file('solo.md')] });
  assert.deepEqual(senzaEntry.map((x) => x.percorso), ['solo.md']);
});

test('le azioni: Tieni manda tutte o solo le scelte; porta, fonti, tieni sempre, dimentica', async () => {
  const chiamate = [];
  const stato = { dati: conArrivi(arriviPieni()), ui: { ...V.uiVuota(), copiate: {} } };
  const ctx = {
    stato,
    api: async (percorso, corpo) => {
      chiamate.push([percorso, corpo]);
      return { ok: true, messaggio: 'Fatto.' };
    },
    esegui: async (nome, lavoro) => {
      await lavoro();
      return true;
    },
    disegna: () => {},
  };
  const b = (dati = {}, extra = {}) => ({ dataset: dati, closest: () => null, ...extra });
  await azioneArrivi('arrivi-tieni', b({ origine: 'pagina-memoria' }), ctx);
  assert.deepEqual(chiamate.at(-1), ['/api/arrivi', { azione: 'tieni', origine: 'pagina-memoria', ids: null }]);
  // tolgo un ricordo dall'anteprima: Tieni manda le altre visibili, non la bloccata
  azioneArrivi('arrivi-togli', b({ voce: 'm1' }, { checked: false }), ctx);
  assert.ok(stato.ui.arriviTolti.has('m1'));
  await azioneArrivi('arrivi-tieni', b({ origine: 'pagina-memoria' }), ctx);
  assert.deepEqual(chiamate.at(-1), ['/api/arrivi', { azione: 'tieni', origine: 'pagina-memoria', ids: ['r1', 'd1'] }]);
  assert.equal(stato.ui.arriviTolti.has('m1'), false, 'dopo Tieni le scelte si azzerano');
  await azioneArrivi('arrivi-scarta', b({ origine: 'pagina-memoria' }), ctx);
  assert.deepEqual(chiamate.at(-1)[1], { azione: 'scarta', origine: 'pagina-memoria' });
  const prima = chiamate.length;
  await azioneArrivi('arrivi-sempre-chiedi', b(), ctx);
  assert.equal(chiamate.length, prima, 'il primo clic chiede soltanto');
  assert.equal(stato.ui.arriviSempreChiedi, true);
  await azioneArrivi('arrivi-sempre-accendi', b(), ctx);
  assert.deepEqual(chiamate.at(-1)[1], { azione: 'porta-tieni-sempre', acceso: true });
  assert.equal(stato.ui.arriviSempreChiedi, false);
  await azioneArrivi('arrivi-porta-accendi', b(), ctx);
  assert.deepEqual(chiamate.at(-1)[1], { azione: 'porta', acceso: true });
  await azioneArrivi('arrivi-fonti-spegni', b(), ctx);
  assert.deepEqual(chiamate.at(-1)[1], { azione: 'porta-fonti', acceso: false });
  azioneArrivi('arrivi-chiedi-dimentica', b({ origine: 'porta-il-tuo-sbk' }), ctx);
  assert.equal(stato.ui.arriviDimentica, 'porta-il-tuo-sbk');
  await azioneArrivi('arrivi-dimentica', b({ origine: 'porta-il-tuo-sbk' }), ctx);
  assert.deepEqual(chiamate.at(-1)[1], { azione: 'dimentica-origine', origine: 'porta-il-tuo-sbk' });
  assert.equal(stato.ui.arriviDimentica, '');
  await azioneArrivi('arrivi-dimentica-voce', b({ id: 't1' }), ctx);
  assert.deepEqual(chiamate.at(-1)[1], { azione: 'dimentica-voce', id: 't1' });
  assert.equal(stato.ui.esiti.arrivi, 'Fatto.');
});
