// Prove della rete di SBK (lib/sbk/rete.mjs): la lettura di exports/network-graph.json, la vista «Rete» e le
// presentazioni calde. Il grafo è scritto a mano nella forma di SBK vero (xs-l3-graph.py), con persone inventate.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { normalizzaConfig } from '../lib/config.mjs';
import { chiSonoIo, comeNellaRete, legamiFra, leggiRete, presentazioniPer, reteDaGrafo, riassuntoRete, righePresentazioni } from '../lib/sbk/rete.mjs';
import { prepara } from '../sbk-finto/prepara.mjs';
import { cartellaTemporanea } from './aiuti.mjs';

const IO = { email: ['io@esempio.example'] };
const persona = (id, name, email, score, community, altro = {}) => ({ person_id: id, name, email, score, organization: altro.organization ?? '', community, is_internal: false, ...altro });
const legame = (source, target, altro = {}) => ({ source, target, weight: 1, email_msgs: 0, email_co_msgs: 0, cal_events: 0, tactiq_meetings: 0, slack_msgs: 0, ...altro });

/**
 * Il proprietario scrive a Giulia (forte) e a Tom (debole). Emma si raggiunge da Giulia (forte) o da Tom (debole);
 * Noah da Emma o da Tom. Paolo è isolato. Due Marco Ferri omonimi. Sara e Ugo si vedono fra loro ma da te non arriva
 * niente. Un legame da soli fatti di relazione (famiglia) e uno «citato da» non entrano.
 */
function grafo() {
  return {
    generated: '2026-11-27T10:00:00+00:00',
    nodes: [
      { person_id: 'p_owner', name: 'Persona Di Prova', email: 'io@esempio.example', score: 100, is_internal: true, community: -1 },
      persona('p1', 'Giulia Conti', 'giulia.conti@globex.example', 80, 0, { organization: 'Globex', centrality: { betweenness: 0.4 }, family: 'SEGRETO-FAMIGLIA', financial_exposure: 'SEGRETO-SOLDI', background: 'SEGRETO-STORIA' }),
      persona('p2', 'Tom Baker', 'tom.baker@acme.example', 10, 1, { organization: 'Acme', centrality: { betweenness: 0.1 } }),
      persona('p3', 'Emma Clarke', 'emma.clarke@globex.example', 40, 0, { organization: 'Globex' }),
      persona('p4', 'Noah Fischer', 'noah.fischer@initech.example', 30, 1, { organization: 'Initech' }),
      persona('p5', 'Paolo Riva', 'paolo.riva@umbrella.example', 20, -1),
      persona('p6', 'Marco Ferri', 'marco.ferri@globex.example', 15, 0),
      persona('p7', 'Marco Ferri', 'm.ferri@altro.example', 15, 1),
      persona('p8', 'Senza Nome', null, 5, NaN),
      persona('p10', 'Sara Gallo', 'sara.gallo@contoso.example', 25, 2),
      persona('p11', 'Ugo Neri', 'ugo.neri@contoso.example', 12, 2),
      { person_id: 'p9', name: '', email: 'vuoto@esempio.example', score: 1 },
    ],
    edges: [
      legame('p_owner', 'p1', { weight: 50, email_msgs: 40 }),
      legame('p_owner', 'p2', { weight: 2, email_msgs: 2 }),
      legame('p1', 'p3', { weight: 30, cal_events: 3 }),
      legame('p2', 'p3', { weight: 2, email_co_msgs: 1 }),
      legame('p3', 'p4', { weight: 5, email_msgs: 2, cal_events: 1 }),
      legame('p2', 'p4', { weight: 1, slack_msgs: 4 }),
      legame('p1', 'p6', { weight: 3, cal_events: 1 }),
      legame('p2', 'p7', { weight: 1, cal_events: 1 }),
      legame('p10', 'p11', { weight: 4, cal_events: 2 }),
      legame('p1', 'p3', { weight: 99, cal_events: 9 }),
      legame('p1', 'pX', { email_msgs: 1 }),
      legame('p5', 'p8', { weight: 9, rel_weight: 9, rel_family: 'SEGRETO-PARENTE' }),
      { source: 'p1', target: 'p5', weight: 9, edge_type: 'mentioned_by', email_msgs: 3 },
    ],
    shadow_nodes: [{ person_id: 's1', name: 'Ombra', node_type: 'shadow_person' }],
  };
}

test('dal grafo di SBK: solo quello che serve; il proprietario per id, per email o per own_person_id; niente dati personali in più', () => {
  const r = reteDaGrafo(grafo(), IO);
  assert.equal(r.proprietario, 'p_owner');
  assert.deepEqual([...r.persone.keys()], ['p_owner', 'p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7', 'p8', 'p10', 'p11']);
  assert.deepEqual(r.persone.get('p1'), { id: 'p1', nome: 'Giulia Conti', email: 'giulia.conti@globex.example', azienda: 'Globex', punteggio: 80, gruppo: 0, ponte: 0.4, proprietario: false });
  assert.equal(r.persone.get('p8').gruppo, -1);
  // doppioni, legami verso chi non c'è, «citato da» e legami da soli fatti di relazione fuori
  assert.equal(r.legami.length, 9);
  assert.deepEqual(r.legami[0], { a: 'p_owner', b: 'p1', peso: 50, email: 40, inCopia: 0, riunioni: 0, messaggi: 0 });
  assert.equal(r.legami.some((l) => l.a === 'p5' || l.b === 'p5'), false, 'il legame di famiglia non entra');
  assert.equal(JSON.stringify({ persone: [...r.persone.values()], legami: r.legami }).includes('SEGRETO'), false, 'famiglia, soldi, storia, parenti non entrano');
  // il proprietario per email, e per own_person_id
  const g = grafo();
  g.nodes[0].person_id = 'p_mio';
  g.edges = g.edges.map((e) => ({ ...e, source: e.source === 'p_owner' ? 'p_mio' : e.source }));
  assert.equal(reteDaGrafo(g, { email: ['IO@esempio.example'] }).proprietario, 'p_mio');
  g.nodes[0].email = null;
  assert.equal(reteDaGrafo(g, { email: [], id: 'p_mio' }).proprietario, 'p_mio');
  assert.equal(reteDaGrafo(g, {}).proprietario, null);
});

test('due nodi del proprietario sono uno solo: nessuna strada passa da «Tu» a metà', () => {
  const g = grafo();
  // un secondo nodo con una sua email, legato a Zeno, che il primo non conosce
  g.nodes.push({ person_id: 'p_altro_io', name: 'Persona Di Prova', email: 'io@esempio.example', score: 90, is_internal: true }, persona('p12', 'Zeno Russo', 'zeno.russo@globex.example', 30, 0));
  g.edges.push(legame('p_altro_io', 'p12', { weight: 10, email_msgs: 5 }), legame('p_altro_io', 'p1', { weight: 5, email_msgs: 3 }));
  const r = reteDaGrafo(g, IO);
  assert.equal(r.persone.has('p_altro_io'), false);
  // Zeno lo conosci direttamente (attraverso l'altro tuo nodo); i conti con Giulia si sommano in un legame solo
  assert.deepEqual(presentazioniPer(r, { email: 'zeno.russo@globex.example' }), { diretta: true, legame: { email: 5, inCopia: 0, riunioni: 0, messaggi: 0 } });
  assert.deepEqual(r.legami.filter((l) => l.b === 'p1' && l.a === 'p_owner').map((l) => l.email), [43]);
});

test('il riassunto per la vista: gruppi, ponti, legami forti senza il proprietario; solo attraverso altri chi ha una strada, gli altri contati a parte', () => {
  const s = riassuntoRete(reteDaGrafo(grafo(), IO));
  assert.deepEqual([s.persone, s.legami, s.gruppi, s.diretti, s.staccate, s.conProprietario], [10, 9, 3, 2, 2, true]);
  assert.deepEqual(s.elencoGruppi.map((g) => [g.id, g.totale, g.persone.map((p) => p.nome), g.aziende]), [
    [0, 3, ['Giulia Conti', 'Emma Clarke', 'Marco Ferri'], ['Globex']],
    [1, 3, ['Noah Fischer', 'Marco Ferri', 'Tom Baker'], ['Acme', 'Initech']],
    [2, 2, ['Sara Gallo', 'Ugo Neri'], []],
  ]);
  // ponte: chi ha vicini in almeno due gruppi (Tom tocca 0 e 1)
  assert.deepEqual(s.ponti.map((p) => [p.nome, p.gruppi]), [['Tom Baker', 2]]);
  assert.deepEqual(s.legamiForti.map((l) => `${l.a.nome}-${l.b.nome}`).slice(0, 3), ['Giulia Conti-Emma Clarke', 'Emma Clarke-Noah Fischer', 'Sara Gallo-Ugo Neri']);
  // Sara e Ugo hanno legami, ma da te non arriva nessuna strada: non sono «solo attraverso altri», si contano a parte
  assert.deepEqual([s.soloTramite.totale, s.soloTramite.persone.map((p) => p.nome)], [4, ['Emma Clarke', 'Noah Fischer', 'Marco Ferri', 'Marco Ferri']]);
  const r = reteDaGrafo(grafo(), IO);
  for (const p of riassuntoRete(r).soloTramite.persone) assert.ok(presentazioniPer(r, p).strade.length >= 1, p.email);
  assert.equal(riassuntoRete(r), riassuntoRete(r), 'si calcola una volta per rete');
  assert.equal(riassuntoRete(null), null);
  assert.deepEqual(riassuntoRete({ assente: true }), { assente: true });
});

test('chi può presentarti una persona: la strada più forte come la calcola SBK, poi altre con un primo intermediario diverso', () => {
  const r = reteDaGrafo(grafo(), IO);
  // Emma: da Giulia (punteggi alti, legame forte) e non da Tom, anche se le strade sono lunghe uguali
  const emma = presentazioniPer(r, { nome: 'Emma Clarke', email: 'EMMA.CLARKE@globex.example' });
  assert.deepEqual(emma.strade.map((s) => s.tramite.map((t) => t.nome)), [['Giulia Conti'], ['Tom Baker']]);
  assert.deepEqual(emma.strade[0].legami, [{ email: 40, inCopia: 0, riunioni: 0, messaggi: 0 }, { email: 0, inCopia: 0, riunioni: 12, messaggi: 0 }]);
  // Noah: la più forte passa da Giulia ed Emma; l'altra comincia da Tom
  const noah = presentazioniPer(r, { nome: 'Noah Fischer', email: 'noah.fischer@initech.example' });
  assert.deepEqual(noah.strade.map((s) => s.tramite.map((t) => t.nome)), [['Giulia Conti', 'Emma Clarke'], ['Tom Baker']]);
  // diretta, nessuna strada, sconosciuta, omonimi senza email
  assert.deepEqual(presentazioniPer(r, { email: 'giulia.conti@globex.example' }), { diretta: true, legame: { email: 40, inCopia: 0, riunioni: 0, messaggi: 0 } });
  assert.deepEqual(presentazioniPer(r, { email: 'sara.gallo@contoso.example' }), { diretta: false, strade: [] });
  assert.deepEqual(presentazioniPer(r, { email: 'paolo.riva@umbrella.example' }), { diretta: false, strade: [] });
  assert.equal(presentazioniPer(r, { nome: 'Nessuno Qui', email: 'nessuno@esempio.example' }), null);
  assert.equal(presentazioniPer(r, { nome: 'Marco Ferri' }), null, 'due omonimi senza email: nessuno');
  assert.equal(presentazioniPer(r, { nome: 'Marco Ferri', email: 'm.ferri@altro.example' }).strade[0].tramite[0].nome, 'Tom Baker');
  // senza il proprietario nella rete non si calcola niente
  const senza = grafo();
  senza.nodes[0].person_id = 'p_mio';
  assert.equal(presentazioniPer(reteDaGrafo(senza, {}), { email: 'emma.clarke@globex.example' }), null);
});

test('le righe per il cervello, e le parole dei legami (chi era solo nella stessa email è detto a parte)', () => {
  const r = reteDaGrafo(grafo(), IO);
  assert.deepEqual(righePresentazioni(presentazioniPer(r, { email: 'emma.clarke@globex.example' }), 'Emma Clarke'), [
    'Chi può presentartela (dalla rete di SBK, prima la strada più forte):',
    '- tu → Giulia Conti (Globex) → Emma Clarke: Giulia Conti e Emma Clarke si sono visti 12 volte',
    '- tu → Tom Baker (Acme) → Emma Clarke: Tom Baker e Emma Clarke si sono trovati nella stessa email 1 volta',
  ]);
  assert.deepEqual(righePresentazioni(presentazioniPer(r, { email: 'giulia.conti@globex.example' }), 'Giulia Conti'), ['Chi può presentartela: nessuno serve, vi conoscete già (scritti 40 volte).']);
  assert.deepEqual(righePresentazioni(presentazioniPer(r, { email: 'sara.gallo@contoso.example' }), 'Sara Gallo'), ['Chi può presentartela: nella rete di SBK non c\'è una strada fino a lei.']);
  assert.deepEqual(righePresentazioni(null, 'x'), []);
});

test('dalla cartella dati di SBK: si rilegge quando cambia il file o la configurazione di SBK; i NaN si leggono; un file rotto si ricorda', (t) => {
  const cartella = cartellaTemporanea(t);
  const datiSbk = path.join(cartella, 'sbk-dati');
  fs.mkdirSync(path.join(datiSbk, 'exports'), { recursive: true });
  const configSbk = path.join(datiSbk, 'sbk.config.json');
  const config = normalizzaConfig({ sbk: { tipo: 'comando', contratto: 'cli', finto: false, comando: ['sbk'], cartellaDati: datiSbk } }, cartella);
  assert.deepEqual(leggiRete(config), { assente: true });
  assert.equal(leggiRete(normalizzaConfig({ sbk: { tipo: 'nessuno' } }, cartella)), null);
  // il proprietario solo per email (niente p_owner): la configurazione di SBK si legge anche con il BOM
  const g = grafo();
  g.nodes[0].person_id = 'p_mio';
  g.edges = g.edges.map((e) => ({ ...e, source: e.source === 'p_owner' ? 'p_mio' : e.source }));
  fs.writeFileSync(path.join(datiSbk, 'exports', 'network-graph.json'), JSON.stringify(g).replace('"score":30', '"score":NaN'));
  fs.writeFileSync(configSbk, '\uFEFF' + JSON.stringify({ owner: 'Persona Di Prova', own_emails: ['altro@esempio.example'] }));
  const prima = leggiRete(config);
  assert.deepEqual([prima.proprietario, prima.persone.size, prima.persone.get('p4').punteggio], [null, 11, 0]);
  assert.equal(leggiRete(config), prima, 'niente è cambiato: la stessa');
  // cambia la configurazione di SBK (la sua email giusta): si rilegge
  const fra = new Date(Date.now() + 5000);
  fs.writeFileSync(configSbk, JSON.stringify({ owner: 'Persona Di Prova', own_emails: ['io@esempio.example'] }));
  fs.utimesSync(configSbk, fra, fra);
  assert.equal(leggiRete(config).proprietario, 'p_mio');
  // un file rotto: si dice, e si ricorda fino al prossimo cambiamento
  fs.writeFileSync(path.join(datiSbk, 'exports', 'network-graph.json'), '{ rotto');
  const rotta = leggiRete(config);
  assert.deepEqual(rotta, { assente: true, errore: 'Il file della rete di SBK non è nella forma attesa.' });
  assert.equal(leggiRete(config), rotta);
});

test('il sostituto di SBK (modalità esempio) scrive la rete nella forma di SBK vero, con qualcuno da presentare', (t) => {
  const cartella = cartellaTemporanea(t);
  const datiSbk = path.join(cartella, 'sbk-data');
  prepara({ dati: datiSbk, adesso: '2026-03-12T10:00:00Z' });
  const config = normalizzaConfig({ sbk: { finto: true, comando: ['node', 'sbk-finto/sbk.mjs'], cartellaDati: datiSbk } }, cartella);
  const r = leggiRete(config);
  assert.equal(r.proprietario, 'p_owner');
  const s = riassuntoRete(r);
  assert.equal(s.persone, 16);
  assert.ok(s.elencoGruppi.length >= 3 && s.ponti.length >= 1 && s.soloTramite.totale === 3 && s.staccate === 0, JSON.stringify({ gruppi: s.elencoGruppi.length, ponti: s.ponti.length, lontane: s.soloTramite.totale, staccate: s.staccate }));
  for (const p of s.soloTramite.persone) assert.ok(presentazioniPer(r, p).strade.length >= 1, p.nome);
  // per le riunioni: il primo della strada più forte, con un solo calcolo per rete, è lo stesso delle presentazioni
  for (const p of [...r.persone.values()].filter((x) => !x.proprietario)) {
    const pr = presentazioniPer(r, p);
    assert.deepEqual(comeNellaRete(r, p), { id: p.id, diretta: pr.diretta, tramite: pr.diretta ? null : pr.strade[0]?.tramite[0] ?? null }, p.nome);
  }
});

test('per le riunioni: dove sta una persona rispetto a te, i legami fra alcune persone, chi sei tu', (t) => {
  const r = reteDaGrafo(grafo(), IO);
  assert.deepEqual(comeNellaRete(r, { email: 'giulia.conti@globex.example' }), { id: 'p1', diretta: true, tramite: null });
  assert.deepEqual(comeNellaRete(r, { email: ' Noah.Fischer@initech.example ' }), { id: 'p4', diretta: false, tramite: { nome: 'Giulia Conti', email: 'giulia.conti@globex.example', azienda: 'Globex' } });
  assert.deepEqual(comeNellaRete(r, { email: 'sara.gallo@contoso.example' }), { id: 'p10', diretta: false, tramite: null });
  assert.equal(comeNellaRete(r, { email: 'io@esempio.example' }), null, 'tu non sei una persona della rete');
  assert.equal(comeNellaRete(r, { nome: 'Marco Ferri' }), null, 'due omonimi senza email');
  assert.equal(comeNellaRete({ assente: true }, { email: 'x@y.example' }), null);
  // i legami fra alcune persone, dal più forte; il proprietario e chi non c'è non contano
  assert.deepEqual(legamiFra(r, [{ email: 'giulia.conti@globex.example' }, { email: 'emma.clarke@globex.example' }, { email: 'noah.fischer@initech.example' }, { email: 'io@esempio.example' }])
    .map((l) => [l.a.nome, l.b.nome, l.legame.riunioni]), [['Giulia Conti', 'Emma Clarke', 12], ['Emma Clarke', 'Noah Fischer', 1]]);
  assert.deepEqual(legamiFra(null, [{ email: 'x@y.example' }]), []);
  assert.deepEqual(r.emailProprie, ['io@esempio.example']);
  // chi sei tu: email, id, nomi (owner e own_names, in minuscolo); si rilegge quando cambia il file
  const cartella = cartellaTemporanea(t);
  const datiSbk = path.join(cartella, 'sbk-dati');
  fs.mkdirSync(datiSbk, { recursive: true });
  const config = normalizzaConfig({ sbk: { tipo: 'comando', contratto: 'cli', finto: false, comando: ['sbk'], cartellaDati: datiSbk } }, cartella);
  assert.deepEqual(chiSonoIo(config), { email: [], id: null, nomi: [] });
  const file = path.join(datiSbk, 'sbk.config.json');
  fs.writeFileSync(file, JSON.stringify({ owner: 'Persona Di Prova ', own_names: ['PDP', 'persona di prova', 3], own_emails: ['io@esempio.example', ''], own_person_id: 'p_mio' }));
  const io = chiSonoIo(config);
  assert.deepEqual(io, { email: ['io@esempio.example'], id: 'p_mio', nomi: ['pdp', 'persona di prova'] });
  assert.equal(chiSonoIo(config), io, 'niente è cambiato: lo stesso');
  const fra = new Date(Date.now() + 5000);
  fs.writeFileSync(file, JSON.stringify({ owner: 'Altro Nome', own_emails: ['altro@esempio.example'] }));
  fs.utimesSync(file, fra, fra);
  assert.deepEqual(chiSonoIo(config), { email: ['altro@esempio.example'], id: null, nomi: ['altro nome'] });
});
