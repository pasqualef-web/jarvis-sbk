// Prove della conoscenza di SBK nella scheda di una persona e per il cervello (lib/sbk/conoscenza.mjs).
// I profili sono scritti a mano nella forma di SBK vero (knowledge_schema.py), con persone inventate.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { normalizzaConfig } from '../lib/config.mjs';
import { conoscenzaDi, conoscenzaDaProfili, fattoValido, impegniDaProfili, leggiConoscenza, notaValore, righeConoscenza, vistaProfilo } from '../lib/sbk/conoscenza.mjs';
import { prepara } from '../sbk-finto/prepara.mjs';
import { cartellaTemporanea } from './aiuti.mjs';

const OGGI = '2026-11-27';

let n = 0;
/** Un fatto come lo scrive SBK, con i campi che servono alla prova. */
function fatto(attribute, value, altro = {}) {
  n += 1;
  return {
    fact_id: `f${n}`, entity_id: 'person_prova', entity_type: 'person', attribute, value, confidence: 0.9,
    valid_from: null, valid_to: null, created_at: '2026-11-20T10:00:00Z', expired_at: null,
    source: { source_type: 'email', source_file: 'enriched/contacts-merged.parquet', record_id: 'r1', evidence_quote: 'CITAZIONE-SEGRETA' },
    superseded_by: null, ...altro,
  };
}

function profilo(nome, fatti, id = `person_${nome.toLowerCase().replace(/\W+/g, '_')}`, aggiornato = '2026-11-20T10:00:00Z') {
  return { entity_id: id, entity_type: 'person', canonical_name: nome, facts: fatti, created_at: '2026-11-01T10:00:00Z', updated_at: aggiornato, version: 1 };
}

test('un fatto vale oggi come per SBK: ritirato, sostituito, scaduto, chiuso, non ancora cominciato', () => {
  const vale = (altro) => fattoValido(fatto('employment.company', 'Initech', altro), OGGI);
  assert.equal(vale({}), true);
  // ritirato: scartato sempre; ritirato con una data passata o senza data, no; con una data futura, vale ancora
  assert.equal(vale({ ritiro: { motivo: 'errore', effetto: 'drop', quando: '2027-01-01' } }), false);
  assert.equal(vale({ ritiro: { motivo: 'uscita', quando: '2026-11-01' } }), false);
  assert.equal(vale({ ritiro: { motivo: 'uscita' } }), false);
  assert.equal(vale({ ritiro: { motivo: 'uscita', quando: '2026-12-15' } }), true);
  assert.equal(vale({ ritiro: { quando: '2026-11-01' } }), true, 'senza motivo non è un ritiro');
  // sostituito: da oggi o da prima, o senza data, no; da una data futura, vale ancora
  assert.equal(vale({ superseded_by: 'f9' }), false);
  assert.equal(vale({ superseded_by: 'f9', superseded_at: '2026-11-27T08:00:00Z' }), false);
  assert.equal(vale({ superseded_by: 'f9', superseded_at: '2026-12-01' }), true);
  // scaduto o chiuso da oggi o da prima: no; dopo: sì
  assert.equal(vale({ expired_at: '2026-11-27T00:00:00Z' }), false);
  assert.equal(vale({ expired_at: '2026-11-28' }), true);
  assert.equal(vale({ valid_to: '2026-10-31' }), false);
  assert.equal(vale({ valid_to: '2027-01-01' }), true);
  // non ancora cominciato
  assert.equal(vale({ valid_from: '2026-11-28' }), false);
  assert.equal(vale({ valid_from: '2026-11-27' }), true);
  // una data che non si legge non conta (come `_data` di SBK)
  assert.equal(vale({ expired_at: 'presto' }), true);
  assert.equal(vale({ valid_to: '2026-02-31' }), true);
  assert.equal(fattoValido({ value: 'x' }, OGGI), false, 'senza attributo non è un fatto');
  assert.equal(fattoValido(null, OGGI), false);
});

test('la vista di un profilo: chi è, primo e ultimo contatto per canale, riunioni, impegni; tutto il resto fuori', () => {
  const daJarvis = { source_type: 'jarvis', record_id: 'j' };
  const fatti = [
    fatto('identity.name', 'Chiara Fontana'),
    fatto('identity.name', 'C. Fontana', { source: { source_type: 'calendar', record_id: 'c' } }),
    fatto('contact.email', 'CHIARA.FONTANA@initech.example'),
    fatto('contact.email', 'non-un-indirizzo'),
    // fuori: telefono, indirizzi, classe interna, fonti, e quello che altre sorgenti di SBK possono scrivere
    fatto('contact.phone', '+39 000 0000000'),
    fatto('contact.jarvis_url', 'https://esempio.example/chiara'),
    fatto('identity.classe', 'persona'),
    fatto('source.attio_record_id', 'abc'),
    fatto('employment.iban', 'IT00X0000000000000000000000'),
    fatto('identity.fiscal_code', 'CODICE-FISCALE'),
    fatto('employment.personal_phone_number', '+39 111'),
    fatto('skill.language', 'Italiano'),
    // l'azienda: prima la più sicura; quella chiusa non c'è; quella data solo da Jarvis lo dice
    fatto('employment.company', 'Umbrella', { confidence: 0.45, source: daJarvis }),
    fatto('employment.company', 'Initech', { confidence: 0.8 }),
    fatto('employment.company', 'Vecchia Srl', { valid_to: '2025-12-31' }),
    fatto('identity.headline', 'CEO', { confidence: 0.45 }),
    // i conti non si prendono (non scendono mai): solo primo e ultimo contatto
    fatto('communication.email_total', 14),
    fatto('communication.email_first_contact', '2026-03-02'),
    fatto('communication.email_first_contact', '2026-02-10'),
    fatto('communication.email_last_contact', '2026-11-20'),
    fatto('communication.jarvis_interactions', 3),
    fatto('communication.jarvis_last_contact', '2026-11-24'),
    fatto('communication.slack_total', 0),
    // un canale con il trattino basso nel nome
    fatto('communication.my_app_last_contact', '2026-09-09'),
    fatto('meeting.total_events', 2),
    fatto('meeting.first_meeting', '2026-05-05'),
    fatto('meeting.last_meeting', '2026-10-01'),
    fatto('relationship.commitment', 'Mandare la proposta', { source: { source_type: 'jarvis', record_id: 'imp-1' } }),
    fatto('relationship.commitment', 'Chiudere il contratto', { source: { source_type: 'jarvis', record_id: 'imp-2' } }),
    fatto('relationship.commitment', 'Mandare la proposta', { source: { source_type: 'jarvis', record_id: 'imp-1' } }),
  ];
  const impegni = impegniDaProfili([
    // la scadenza più recente (spostata dal 5 al 12)
    { entity_id: 'commitment_1', entity_type: 'commitment', facts: [
      { ...fatto('commitment.status', 'open'), source: { record_id: 'imp-1' } },
      { ...fatto('commitment.due_date', '2026-12-05', { created_at: '2026-11-01T00:00:00Z' }), source: { record_id: 'imp-1' } },
      { ...fatto('commitment.due_date', '2026-12-12', { created_at: '2026-11-15T00:00:00Z' }), source: { record_id: 'imp-1' } },
    ] },
    // uno stato chiuso (SBK oggi non lo scrive: se un giorno lo fa, l'impegno non si mostra)
    { entity_id: 'commitment_2', entity_type: 'commitment', facts: [{ ...fatto('commitment.status', 'done'), source: { record_id: 'imp-2' } }] },
  ], OGGI);
  const v = vistaProfilo(profilo('Chiara Fontana', fatti, 'person_chiara'), OGGI, impegni);
  assert.deepEqual([v.id, v.nome, v.altriNomi, v.email], ['person_chiara', 'Chiara Fontana', ['C. Fontana'], ['chiara.fontana@initech.example']]);
  assert.deepEqual(v.aziende, [{ valore: 'Initech', affidabilita: 0.8, daJarvis: false }, { valore: 'Umbrella', affidabilita: 0.45, daJarvis: true }]);
  assert.deepEqual(v.ruoli, [{ valore: 'CEO', affidabilita: 0.45, daJarvis: false }]);
  assert.deepEqual(v.aziende.map(notaValore), ['', 'da Jarvis']);
  assert.equal(notaValore(v.ruoli[0]), 'poco sicuro');
  // il primo contatto più vecchio, l'ultimo più nuovo; dal più recente; le riunioni in fondo; un canale con solo un
  // conto (Slack) non c'è
  assert.deepEqual(v.canali, [
    { chiave: 'jarvis', etichetta: 'Dall\'assistente', primo: null, ultimo: '2026-11-24' },
    { chiave: 'email', etichetta: 'Email', primo: '2026-02-10', ultimo: '2026-11-20' },
    { chiave: 'my_app', etichetta: 'My app', primo: null, ultimo: '2026-09-09' },
    { chiave: 'riunioni', etichetta: 'Riunioni', primo: '2026-05-05', ultimo: '2026-10-01' },
  ]);
  assert.deepEqual(v.impegni, [{ titolo: 'Mandare la proposta', scadenza: '2026-12-12' }]);
  // niente di quello che è fuori, né le citazioni delle fonti, né i conti
  const tutto = JSON.stringify(v);
  for (const fuori of ['+39', 'esempio.example/chiara', '"persona"', 'abc', 'IT00', 'CODICE-FISCALE', 'Italiano', 'CITAZIONE-SEGRETA', 'Vecchia']) {
    assert.equal(tutto.includes(fuori), false, fuori);
  }
  assert.equal('numero' in v.canali[0] || 'fatti' in v || 'altri' in v, false);

  // un profilo lungo: si leggono tutti i fatti, anche quelli in fondo (il limite è la grandezza del file)
  const lungo = vistaProfilo(profilo('Paolo Riva', [...Array.from({ length: 700 }, () => fatto('employment.company', 'Chiusa', { valid_to: '2025-01-01' })), fatto('employment.company', 'Umbrella')]), OGGI);
  assert.deepEqual(lungo.aziende.map((a) => a.valore), ['Umbrella']);

  assert.equal(vistaProfilo({ ...profilo('Acme', fatti), entity_type: 'organization' }, OGGI), null, 'solo persone');
  assert.equal(vistaProfilo({ entity_type: 'person', facts: [] }, OGGI), null, 'senza nome non è una scheda');
  assert.equal(vistaProfilo(profilo('Ada Nessuno', []), OGGI).nome, 'Ada Nessuno', 'il nome del profilo basta');
});

test('il legame con la persona: per email; per nome solo se una email manca e il nome è di una persona sola', () => {
  const k = conoscenzaDaProfili([
    profilo('Giulia Conti', [fatto('contact.email', 'giulia.conti@globex.example')]),
    profilo('Marco Ferri', [fatto('contact.email', 'marco.ferri@globex.example')], 'person_marco_1'),
    profilo('Marco Ferri', [fatto('contact.email', 'marco.ferri@altro.example')], 'person_marco_2'),
    profilo('Tom Baker', []),
  ], new Map(), OGGI, '2026-11-27T13:00:00.000Z');
  assert.equal(conoscenzaDi(k, { nome: 'Chiunque', email: 'GIULIA.CONTI@globex.example' }).nome, 'Giulia Conti');
  assert.equal(conoscenzaDi(k, { nome: 'Giulia Conti', email: 'giulia@altrove.example' }), null, 'stesso nome, email diversa: un\'altra persona');
  assert.equal(conoscenzaDi(k, { nome: 'Giulia Conti' }).nome, 'Giulia Conti', 'chi cerco non ha email: per nome sì');
  assert.equal(conoscenzaDi(k, { nome: 'tom baker', email: 'tom@acme.example' }).nome, 'Tom Baker', 'il profilo non ha email: per nome sì');
  assert.equal(conoscenzaDi(k, { nome: 'Tom Baker', email: null }).aggiornata, '2026-11-27T13:00:00.000Z');
  assert.equal(conoscenzaDi(k, { nome: 'Marco Ferri', email: 'marco.ferri@altro.example' }).id, 'person_marco_2');
  assert.equal(conoscenzaDi(k, { nome: 'Marco Ferri' }), null, 'due omonimi: nessuno');
  assert.equal(conoscenzaDi(null, { nome: 'Tom Baker' }), null);
});

test('più profili con la stessa email sono la stessa persona: si uniscono, con il nome del più recente', () => {
  const k = conoscenzaDaProfili([
    profilo('Giulia', [fatto('contact.email', 'giulia.conti@globex.example'), fatto('meeting.last_meeting', '2026-06-01')], 'person_vecchio', '2026-06-02T00:00:00Z'),
    profilo('Giulia Conti', [
      fatto('contact.email', 'giulia.conti@globex.example'),
      fatto('contact.email', 'g.conti@globex.example'),
      fatto('employment.company', 'Globex'),
      fatto('communication.email_last_contact', '2026-11-20'),
    ], 'person_nuovo', '2026-11-21T00:00:00Z'),
    // a catena: un terzo profilo con la seconda email
    profilo('G. Conti', [fatto('contact.email', 'g.conti@globex.example'), fatto('meeting.first_meeting', '2026-01-15')], 'person_terzo', '2026-02-01T00:00:00Z'),
  ], new Map(), OGGI);
  assert.equal(k.profili.length, 1);
  const g = conoscenzaDi(k, { email: 'g.conti@globex.example' });
  assert.deepEqual([g.id, g.nome, g.altriNomi.sort(), g.email.sort(), g.aziende.map((a) => a.valore)], ['person_nuovo', 'Giulia Conti', ['G. Conti', 'Giulia'], ['g.conti@globex.example', 'giulia.conti@globex.example'], ['Globex']]);
  assert.deepEqual(g.canali.map((c) => [c.chiave, c.primo, c.ultimo]), [['email', null, '2026-11-20'], ['riunioni', '2026-01-15', '2026-06-01']]);
  // anche per l'email numero sei
  const molte = conoscenzaDaProfili([profilo('Lucia Bianchi', Array.from({ length: 7 }, (_, i) => fatto('contact.email', `lucia${i}@mail.example`)))], new Map(), OGGI);
  assert.equal(conoscenzaDi(molte, { email: 'lucia6@mail.example' })?.nome, 'Lucia Bianchi');
  assert.equal(conoscenzaDi(molte, { email: 'lucia6@mail.example' }).email.length, 5, 'se ne mostrano 5');
});

test('dalla cartella dati di SBK: si rilegge solo quello che cambia (anche un file riscritto, anche il giorno dopo); i NaN di SBK si leggono', (t) => {
  const cartella = cartellaTemporanea(t);
  const datiSbk = path.join(cartella, 'sbk-dati');
  const config = normalizzaConfig({ sbk: { tipo: 'comando', contratto: 'cli', finto: false, comando: ['sbk'], cartellaDati: datiSbk } }, cartella);
  const adesso = new Date(2026, 10, 27, 12);
  assert.deepEqual(leggiConoscenza(config, adesso), { aggiornata: null, profili: [], scartati: 0, assente: true });
  assert.equal(leggiConoscenza(normalizzaConfig({ sbk: { tipo: 'nessuno' } }, cartella), adesso), null);

  const persone = path.join(datiSbk, 'knowledge', 'entities', 'person');
  fs.mkdirSync(persone, { recursive: true });
  fs.mkdirSync(path.join(datiSbk, 'knowledge', 'meta'), { recursive: true });
  const scrivi = (nome, testo) => fs.writeFileSync(path.join(persone, nome), testo);
  // SBK scrive senza vietare NaN (json.dumps): un profilo così si legge lo stesso
  scrivi('person_a.json', JSON.stringify(profilo('Paolo Riva', [fatto('contact.email', 'paolo.riva@umbrella.example'), fatto('employment.company', 'Umbrella')])).replace('"confidence":0.9', '"confidence":NaN'));
  scrivi('person_b.json', '{ rotto');
  scrivi('person_c.json', JSON.stringify({ entity_type: 'organization', facts: [] }));
  scrivi('leggimi.txt', 'non è un profilo');
  // un ruolo che finisce stanotte
  scrivi('person_d.json', JSON.stringify(profilo('Lucia Bianchi', [fatto('contact.email', 'lucia.bianchi@mail.example'), fatto('identity.headline', 'Advisor', { valid_to: '2026-11-28' })])));
  fs.writeFileSync(path.join(datiSbk, 'knowledge', 'meta', 'last-extraction.json'), '{}');
  const prima = leggiConoscenza(config, adesso);
  assert.deepEqual([prima.profili.map((p) => p.nome).sort(), prima.scartati, Boolean(prima.aggiornata)], [['Lucia Bianchi', 'Paolo Riva'], 2, true]);
  assert.deepEqual(conoscenzaDi(prima, { email: 'paolo.riva@umbrella.example' }).aziende.map((a) => a.valore), ['Umbrella']);
  assert.equal(leggiConoscenza(config, adesso), prima, 'niente è cambiato: la stessa, senza rileggere');

  // SBK riscrive un profilo con lo stesso nome di file (come fa davvero: un file nuovo al posto del vecchio)
  const fra = new Date(Date.now() + 5000);
  scrivi('person_a.json', JSON.stringify(profilo('Paolo Riva', [fatto('contact.email', 'paolo.riva@umbrella.example'), fatto('employment.company', 'Initech')])));
  fs.utimesSync(path.join(persone, 'person_a.json'), fra, fra);
  fs.utimesSync(persone, fra, fra);
  const dopo = leggiConoscenza(config, adesso);
  assert.deepEqual(conoscenzaDi(dopo, { email: 'paolo.riva@umbrella.example' }).aziende.map((a) => a.valore), ['Initech']);
  // il giorno dopo il ruolo è chiuso: si rifà, anche senza che SBK abbia scritto niente
  assert.deepEqual(conoscenzaDi(dopo, { email: 'lucia.bianchi@mail.example' }).ruoli.map((r) => r.valore), ['Advisor']);
  const domani = leggiConoscenza(config, new Date(2026, 10, 28, 9));
  assert.deepEqual(conoscenzaDi(domani, { email: 'lucia.bianchi@mail.example' }).ruoli, []);
});

test('le righe per il cervello: quello che SBK sa, in chiaro, con le note', () => {
  const k = conoscenzaDi(conoscenzaDaProfili([profilo('Chiara Fontana', [
    fatto('contact.email', 'chiara.fontana@initech.example'),
    fatto('employment.company', 'Initech', { confidence: 0.45, source: { source_type: 'jarvis', record_id: 'j' } }),
    fatto('identity.headline', 'CEO', { confidence: 0.45 }),
    fatto('communication.email_first_contact', '2026-02-10'),
    fatto('communication.email_last_contact', '2026-11-20'),
    fatto('meeting.last_meeting', '2026-10-01'),
    fatto('relationship.commitment', 'Mandare la proposta', { source: { record_id: 'imp-1' } }),
  ])], new Map([['imp-1', { stato: 'open', scadenza: '2026-12-05' }]]), OGGI, '2026-11-27T13:00:00.000Z'), { email: 'chiara.fontana@initech.example' });
  assert.deepEqual(righeConoscenza(k), [
    'Conoscenza di SBK (aggiornata il 2026-11-27):',
    'Azienda: Initech (da Jarvis)',
    'Ruolo: CEO (poco sicuro)',
    'Email: chiara.fontana@initech.example',
    'Primo e ultimo contatto per canale:',
    '- Email: dal 2026-02-10 al 2026-11-20',
    '- Riunioni: l\'ultima volta il 2026-10-01',
    'Impegno: Mandare la proposta (entro il 2026-12-05)',
  ]);
  assert.deepEqual(righeConoscenza(null), []);
});

test('il sostituto di SBK (modalità esempio) scrive la conoscenza nella forma di SBK vero', (t) => {
  const cartella = cartellaTemporanea(t);
  const datiSbk = path.join(cartella, 'sbk-data');
  prepara({ dati: datiSbk, adesso: '2026-03-12T10:00:00Z' });
  const config = normalizzaConfig({ sbk: { finto: true, comando: ['node', 'sbk-finto/sbk.mjs'], cartellaDati: datiSbk } }, cartella);
  const k = leggiConoscenza(config, new Date('2026-03-12T10:00:00Z'));
  assert.equal(k.profili.length, 16);
  assert.equal(k.scartati, 0);
  const mario = conoscenzaDi(k, { nome: 'Mario Rossi', email: 'mario.rossi@acme.example' });
  assert.deepEqual(mario.ruoli.map((r) => r.valore), ['Head of Partnerships'], 'il ruolo passato è chiuso');
  assert.deepEqual(mario.aziende.map((a) => [a.valore, notaValore(a)]), [['Acme', 'da Jarvis']]);
  assert.deepEqual(mario.canali.map((c) => c.chiave), ['email', 'riunioni']);
  assert.ok(mario.impegni.length > 0 && mario.impegni.every((i) => i.titolo && i.scadenza));
  assert.equal(JSON.stringify(k).includes('"persona"'), false, 'la classe interna non si vede');
});
