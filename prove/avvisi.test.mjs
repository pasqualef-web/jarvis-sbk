// Prove degli avvisi di SBK nel pannello (lib/sbk/avvisi.mjs): preparazione, dati vecchi, impegni, disco. Persone
// inventate. Le date si costruiscono nell'ora del PC: le prove valgono in qualunque fuso.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { normalizzaConfig } from '../lib/config.mjs';
import { apriDati } from '../lib/dati.mjs';
import { preparaRicordando } from '../lib/sbk/automatica.mjs';
import { avvisiDaJarvis, avvisiDiSbk, leggiDisco, righeAvvisi } from '../lib/sbk/avvisi.mjs';
import { giornoLocale } from '../lib/ore.mjs';
import { cartellaTemporanea } from './aiuti.mjs';

// venerdì 27 novembre 2026, le 9 del mattino nell'ora del PC
const ADESSO = new Date(2026, 10, 27, 9, 0);
const OGGI = giornoLocale(ADESSO);
const piu = (n) => giornoLocale(new Date(2026, 10, 27 + n, 12, 0));
const alle = (giorno, ora = 9, minuti = 0) => new Date(2026, 10, giorno, ora, minuti);
const memoriaDel = (data) => ({ aggiornata: data.toISOString(), persone: [] });
const fresca = memoriaDel(new Date(ADESSO.getTime() - 3600000));
const conImpegni = (impegni, altro = {}) => ({ conoscenza: { profili: [{ nome: 'Giulia Conti', email: ['giulia.conti@globex.example'], impegni }, ...(altro.profili ?? [])] }, proprie: altro.proprie ?? [], nomiMiei: [] });

test('la preparazione: non riuscita, fermata a metà, riuscita in parte; solo con SBK vero; mai date strane', () => {
  const fallita = { giorno: OGGI, inCorso: false, ok: false, errore: 'Docker non risponde.', nonRiusciti: [] };
  assert.deepEqual(avvisiDiSbk({ preparazione: fallita, memoria: fresca, vero: true, ogniGiorno: true, adesso: ADESSO }), [{
    chiave: 'preparazione', grave: true, titolo: 'La preparazione di SBK non è riuscita',
    testo: `L'ultima, il ${OGGI}: Docker non risponde.`, azione: 'si riprova da sola alla prossima preparazione di ogni giorno, oppure subito con «node jarvis.mjs sbk-prepara --vero»',
  }]);
  assert.equal(avvisiDiSbk({ preparazione: fallita, memoria: fresca, vero: true, adesso: ADESSO })[0].azione, 'rilanciala con «node jarvis.mjs sbk-prepara --vero»');
  assert.equal(avvisiDiSbk({ preparazione: { ok: false }, memoria: fresca, vero: true, adesso: ADESSO })[0].testo, 'L\'ultima: motivo sconosciuto.');
  // in corso da poco: niente (nemmeno «dati vecchi» o «non ha i suoi dati»); da più di 90 minuti: si è fermata
  const dal = (minuti) => ({ inCorso: true, dal: new Date(ADESSO.getTime() - minuti * 60000).toISOString() });
  assert.deepEqual(avvisiDiSbk({ preparazione: dal(10), memoria: null, vero: true, adesso: ADESSO }), []);
  assert.deepEqual(avvisiDiSbk({ preparazione: dal(10), memoria: memoriaDel(alle(10)), vero: true, ogniGiorno: true, adesso: ADESSO }), []);
  assert.deepEqual(avvisiDiSbk({ preparazione: dal(120), memoria: fresca, vero: true, adesso: ADESSO }).map((a) => [a.titolo, a.testo, a.grave]),
    [['La preparazione di SBK si è fermata a metà', `È partita il ${OGGI} e non è mai finita.`, true]]);
  assert.equal(avvisiDiSbk({ preparazione: { inCorso: true, dal: 'boh' }, memoria: fresca, vero: true, adesso: ADESSO })[0].testo, 'È partita e non è mai finita.');
  // riuscita in parte: avviso non grave, con dove guardare
  const inParte = avvisiDiSbk({ preparazione: { giorno: OGGI, inCorso: false, ok: true, nonRiusciti: ['conoscenza', 'grafo'] }, memoria: fresca, vero: true, adesso: ADESSO });
  assert.deepEqual(inParte.map((a) => [a.grave, a.testo, a.azione]), [[false, `L'ultima, il ${OGGI}: conoscenza, grafo.`, 'il dettaglio è nel registro di SBK, l3/logs/jarvis-prepara.log']]);
  // riuscita: niente; con il sostituto (non SBK vero): niente su preparazione e freschezza
  assert.deepEqual(avvisiDiSbk({ preparazione: { giorno: OGGI, ok: true, nonRiusciti: [] }, memoria: fresca, vero: true, adesso: ADESSO }), []);
  assert.deepEqual(avvisiDiSbk({ preparazione: fallita, memoria: null, vero: false, adesso: ADESSO }), []);
});

test('i dati vecchi: con la preparazione di ogni giorno, più di 2 giorni di lavoro (il fine settimana non conta); senza, più di 14 giorni', () => {
  const titoli = (memoria, adesso, ogniGiorno = true, giorniDiLavoro) => avvisiDiSbk({ memoria, vero: true, ogniGiorno, giorniDiLavoro, adesso }).map((a) => a.titolo);
  // aggiornata venerdì 27 alle 9:35: lunedì 30 alle 9:00 è un giorno di lavoro dopo, niente allarme
  assert.deepEqual(titoli(memoriaDel(alle(27, 9, 35)), alle(30, 9)), []);
  assert.deepEqual(titoli(memoriaDel(alle(27, 9, 35)), new Date(2026, 11, 1, 18)), [], 'martedì: due giorni di lavoro');
  assert.deepEqual(titoli(memoriaDel(alle(27, 9, 35)), new Date(2026, 11, 2, 9)), ['I dati di SBK sono vecchi'], 'mercoledì: tre');
  assert.match(avvisiDiSbk({ memoria: memoriaDel(alle(27, 9, 35)), vero: true, ogniGiorno: true, adesso: new Date(2026, 11, 2, 9) })[0].testo,
    /^Non si aggiornano da 3 giorni di lavoro \(l'ultima volta il 2026-11-27\):/);
  // con il sabato fra i giorni di lavoro, sabato conta
  assert.deepEqual(titoli(memoriaDel(alle(27, 9, 35)), new Date(2026, 11, 1, 9), true, [1, 2, 3, 4, 5, 6]), ['I dati di SBK sono vecchi']);
  // senza la preparazione di ogni giorno: giorni interi, come SBK
  assert.deepEqual(titoli(memoriaDel(new Date(ADESSO.getTime() - 14.9 * 86400000)), ADESSO, false), []);
  assert.deepEqual(titoli(memoriaDel(new Date(ADESSO.getTime() - 15 * 86400000)), ADESSO, false), ['I dati di SBK sono vecchi']);
  // la memoria non c'è, o non si sa da quando: SBK non ha i suoi dati, con il motivo se Jarvis lo sa
  for (const m of [null, { persone: [] }, { aggiornata: 'ieri' }]) {
    assert.deepEqual(avvisiDiSbk({ memoria: m, vero: true, adesso: ADESSO }).map((a) => [a.chiave, a.titolo]), [['freschezza', 'SBK non ha i suoi dati']]);
  }
  assert.equal(avvisiDiSbk({ memoria: { persone: [], errore: 'Il riassunto di SBK è rotto.' }, vero: true, adesso: ADESSO })[0].testo, 'Il riassunto di SBK è rotto.');
  // con la preparazione non riuscita la causa è quella: un avviso solo
  assert.deepEqual(avvisiDiSbk({ preparazione: { giorno: OGGI, ok: false, errore: 'x' }, memoria: null, vero: true, adesso: ADESSO }).map((a) => a.chiave), ['preparazione']);
});

test('gli impegni: solo se qualcosa scade oggi o domani, prima quelli e poi gli scaduti; mai in rosso; i tuoi no', () => {
  const sbk = conImpegni([
    { titolo: 'Send the deck', scadenza: piu(-2) },
    { titolo: 'Old one', scadenza: piu(-5) },
    { titolo: 'Book the venue', scadenza: OGGI },
    { titolo: 'Sign the NDA', scadenza: piu(1) },
    { titolo: 'Later', scadenza: piu(2) },
    { titolo: 'Ancient', scadenza: piu(-31) },
  ], { profili: [{ nome: 'Persona Di Prova', email: ['io@esempio.example'], impegni: [{ titolo: 'Mio', scadenza: OGGI }] }], proprie: ['io@esempio.example'] });
  assert.deepEqual(avvisiDiSbk({ sbk, adesso: ADESSO }), [{
    chiave: 'impegni', grave: false, titolo: '2 impegni entro domani e 2 scaduti',
    testo: `Giulia Conti, «Book the venue» entro oggi; Giulia Conti, «Sign the NDA» entro domani; Giulia Conti, «Send the deck» scaduto il ${piu(-2)} (e un altro).`, azione: null,
  }]);
  assert.equal(avvisiDiSbk({ sbk: conImpegni([{ titolo: 'Sign', scadenza: piu(1) }]), adesso: ADESSO })[0].titolo, '1 impegno entro domani');
  assert.equal(avvisiDiSbk({ sbk: conImpegni([{ titolo: 'Sign', scadenza: OGGI }, { titolo: 'A', scadenza: piu(-1) }]), adesso: ADESSO })[0].titolo, '1 impegno entro domani e 1 scaduto');
  // solo scaduti: nessun avviso (SBK oggi non chiude gli impegni: sarebbe un rosso fisso per 30 giorni)
  assert.deepEqual(avvisiDiSbk({ sbk: conImpegni([{ titolo: 'A', scadenza: piu(-1) }, { titolo: 'B', scadenza: piu(-3) }]), adesso: ADESSO }), []);
});

test('il disco: attenzione dal 90%, grave dal 95%; prima i gravi; la riga per il cervello', () => {
  assert.deepEqual(avvisiDiSbk({ disco: { usato: 89.9, liberiGb: 50 }, adesso: ADESSO }), []);
  assert.deepEqual(avvisiDiSbk({ disco: { usato: 91.2, liberiGb: 20.5 }, adesso: ADESSO }), [{
    chiave: 'disco', grave: false, titolo: 'Il disco di SBK si sta riempiendo', testo: '91,2% usato, 20,5 GB liberi, dove SBK tiene i suoi dati.', azione: null,
  }]);
  const tutti = avvisiDiSbk({ disco: { usato: 96, liberiGb: 4 }, sbk: conImpegni([{ titolo: 'Sign', scadenza: piu(1) }]), adesso: ADESSO });
  assert.deepEqual(tutti.map((a) => [a.chiave, a.grave]), [['disco', true], ['impegni', false]]);
  assert.deepEqual(righeAvvisi(tutti), [
    'Avvisi di SBK:',
    '- [!] Il disco di SBK è quasi pieno: 96% usato, 4 GB liberi, dove SBK tiene i suoi dati. Da fare: libera spazio: senza, la preparazione di SBK si ferma.',
    '- 1 impegno entro domani: Giulia Conti, «Sign» entro domani.',
  ]);
  assert.deepEqual(righeAvvisi([]), []);
  // il disco di questa cartella si legge (se il sistema dice quanto è grande); una cartella che non c'è no
  const d = leggiDisco(process.cwd());
  assert.ok(d === null || (d.usato >= 0 && d.usato <= 100 && d.liberiGb >= 0), JSON.stringify(d));
  assert.equal(leggiDisco('Z:/questa/cartella/non/esiste/davvero'), null);
});

test('dai dati di Jarvis: senza SBK nessuno; con SBK vero la preparazione ricordata, la frequenza dalla configurazione', async (t) => {
  const cartella = cartellaTemporanea(t);
  const senza = normalizzaConfig({ sbk: { tipo: 'nessuno' } }, cartella);
  assert.deepEqual(avvisiDaJarvis({ config: senza, dati: apriDati(senza.cartellaDati), adesso: ADESSO }), []);
  const vero = normalizzaConfig({ cartellaDati: 'dati', sbk: { tipo: 'comando', contratto: 'cli', finto: false, comando: ['sbk'], cartellaDati: 'sbk-dati' } }, cartella);
  const dati = apriDati(vero.cartellaDati);
  // prima della prima preparazione: SBK non ha i suoi dati
  assert.ok(avvisiDaJarvis({ config: vero, dati, adesso: ADESSO }).some((a) => a.chiave === 'freschezza'));
  // una preparazione non riuscita, ricordata come la ricorda il giro: un avviso solo, quello della preparazione
  await assert.rejects(() => preparaRicordando({ dati, adesso: ADESSO, fai: async () => { throw new Error('qualcosa'); } }));
  const dopo = avvisiDaJarvis({ config: vero, dati, adesso: ADESSO });
  assert.deepEqual(dopo.filter((a) => a.chiave !== 'disco').map((a) => [a.chiave, a.titolo]), [['preparazione', 'La preparazione di SBK non è riuscita']]);
  assert.equal(dopo[0].azione, 'rilanciala con «node jarvis.mjs sbk-prepara --vero»', 'senza la preparazione di ogni giorno in configurazione');
  // la memoria di SBK di venerdì e la preparazione di ogni giorno: lunedì nessun allarme, mercoledì sì
  const ogniGiorno = normalizzaConfig({ cartellaDati: 'dati2', sbk: { tipo: 'comando', contratto: 'cli', finto: false, comando: ['sbk'], cartellaDati: 'sbk-dati', contenitore: { repo: cartella, ogniGiorno: '09:30' } } }, cartella);
  fs.mkdirSync(path.join(cartella, 'sbk-dati', 'exports'), { recursive: true });
  fs.writeFileSync(path.join(cartella, 'sbk-dati', 'exports', 'contacts-summary.json'), JSON.stringify({ generated: alle(27, 9, 35).toISOString(), nodes: [] }));
  const dati2 = apriDati(ogniGiorno.cartellaDati);
  assert.ok(!avvisiDaJarvis({ config: ogniGiorno, dati: dati2, adesso: alle(30, 9) }).some((a) => a.chiave === 'freschezza'), 'lunedì');
  assert.ok(avvisiDaJarvis({ config: ogniGiorno, dati: dati2, adesso: new Date(2026, 11, 2, 9) }).some((a) => a.chiave === 'freschezza'), 'mercoledì');
  // tutti dicono chiavi note
  assert.ok(dopo.every((a) => ['preparazione', 'freschezza', 'impegni', 'disco'].includes(a.chiave)));
});
