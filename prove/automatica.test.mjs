// Prove della preparazione di SBK una volta al giorno, fatta dal giro se la persona la accende. Al posto del container
// c'è sempre una preparazione finta: nessuna prova lancia Docker.

import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import { normalizzaConfig } from '../lib/config.mjs';
import { apriDati } from '../lib/dati.mjs';
import { creaGiro } from '../lib/giro.mjs';
import { aggiornaSbkSeServe, deveAggiornare, leggiPreparazione, messaggioPreparazione, preparaRicordando, preparazioneInCorso } from '../lib/sbk/automatica.mjs';
import { ErroreJarvis } from '../lib/errori.mjs';
import { cartellaTemporanea, sbkInMemoria } from './aiuti.mjs';

function configVera(cartella, ogniGiorno = '12:30') {
  const repo = path.join(cartella, 'sbk-repo');
  fs.mkdirSync(path.join(repo, 'tools'), { recursive: true });
  fs.writeFileSync(path.join(repo, 'tools', 'sbk_cli.py'), '# finto\n');
  return normalizzaConfig({
    modo: 'vero',
    pannello: { porta: 0 },
    cartellaDati: 'dati',
    taskManager: { tipo: 'fonti' },
    sbk: { tipo: 'comando', contratto: 'cli', finto: false, comando: ['sbk'], cartellaDati: path.join(cartella, 'sbk-dati'), contenitore: { repo, ...(ogniGiorno ? { ogniGiorno } : {}) } },
  }, cartella);
}

const locale = (ore, minuti = 0, giorno = 27) => new Date(2026, 10, giorno, ore, minuti); // novembre 2026, venerdì 27

test('la configurazione: di base a mano; con «ogniGiorno» un\'ora scritta come HH:MM', (t) => {
  const cartella = cartellaTemporanea(t);
  assert.equal(configVera(cartella, null).sbk.contenitore.ogniGiorno, null);
  assert.equal(configVera(cartella, '07:05').sbk.contenitore.ogniGiorno, '07:05');
  assert.throws(() => configVera(cartella, 'mezzogiorno'), /sbk\.contenitore\.ogniGiorno/);
  assert.throws(() => configVera(cartella, '25:00'), /sbk\.contenitore\.ogniGiorno/);
  // dopo la fine dell'orario di lavoro (18:30 di base) il giro non la lancerebbe mai: si dice subito
  assert.throws(() => configVera(cartella, '18:30'), /deve venire prima della fine dell'orario di lavoro \(fonti\.orario\.alle, 18:30\)/);
  assert.equal(configVera(cartella, '18:29').sbk.contenitore.ogniGiorno, '18:29');
});

test('quando va lanciata: modalità vero, acceso in configurazione, in orario, dopo l\'ora, una volta al giorno', (t) => {
  const cartella = cartellaTemporanea(t);
  const config = configVera(cartella);
  const va = (cosa) => deveAggiornare({ config, ultima: null, adesso: locale(13), inOrarioDiLavoro: true, ...cosa });
  assert.equal(va({}), true);
  assert.equal(va({ config: configVera(cartella, null) }), false, 'di base resta a mano');
  assert.equal(va({ inOrarioDiLavoro: false }), false);
  assert.equal(va({ adesso: locale(12, 29) }), false, 'prima dell\'ora');
  assert.equal(va({ ultima: { giorno: '2026-11-27', ok: true } }), false, 'già fatta oggi');
  assert.equal(va({ ultima: { giorno: '2026-11-27', ok: false } }), false, 'anche se non è riuscita: si riprova domani');
  assert.equal(va({ ultima: { giorno: '2026-11-26', ok: true } }), true, 'ieri sì, oggi ancora no');
  assert.equal(va({ ultima: { giorno: '2026-11-26', inCorso: true, dal: locale(12, 50).toISOString() } }), false, 'ne sta già girando una');
  assert.equal(va({ ultima: { giorno: '2026-11-26', inCorso: true, dal: locale(9).toISOString() } }), true, 'una rimasta «in corso» da ore è di un processo caduto');
  assert.equal(va({ config: { ...config, modo: 'esempio' } }), false);
  assert.equal(va({ storicoAperto: true }), false, 'il cervello sta leggendo lo storico: si aspetta che lo aggiunga');
  // «in corso»: da quando, e una rimasta da ore non conta più
  assert.equal(preparazioneInCorso({ inCorso: true, dal: locale(12, 50).toISOString() }, locale(13)).toISOString(), locale(12, 50).toISOString());
  assert.equal(preparazioneInCorso({ inCorso: true, dal: locale(9).toISOString() }, locale(13)), null);
  assert.equal(preparazioneInCorso({ inCorso: false, dal: locale(12, 50).toISOString() }, locale(13)), null);
  assert.equal(preparazioneInCorso(null, locale(13)), null);
});

test('la lancia, ne scrive l\'esito e lo dice in chat; se va storta lo dice e non riprova fino a domani', async (t) => {
  const cartella = cartellaTemporanea(t);
  const config = configVera(cartella);
  const dati = apriDati(config.cartellaDati);
  const chiamate = [];
  const bene = async (cosa) => (chiamate.push(cosa.adesso.toISOString()), { ok: true, persone: 42 });
  const fatta = await aggiornaSbkSeServe({ config, dati, adesso: locale(13), inOrarioDiLavoro: true, prepara: bene });
  assert.deepEqual([fatta.giorno, fatta.ok, fatta.persone, fatta.errore, fatta.inCorso], ['2026-11-27', true, 42, null, false]);
  assert.deepEqual(leggiPreparazione(dati), fatta);
  assert.equal(dati.chat(5).at(-1).testo, 'SBK aggiornato da solo: conosce 42 persone.');
  // lo stesso giorno non riparte
  assert.equal(await aggiornaSbkSeServe({ config, dati, adesso: locale(15), inOrarioDiLavoro: true, prepara: bene }), null);
  assert.equal(chiamate.length, 1);

  // il giorno dopo va storta: lo dice, con il comando per farla a mano
  const male = async () => ({ ok: false, errore: 'Docker non risponde: accendi Docker Desktop e riprova.' });
  const storta = await aggiornaSbkSeServe({ config, dati, adesso: locale(13, 0, 30), inOrarioDiLavoro: true, prepara: male });
  assert.deepEqual([storta.ok, storta.giorno], [false, '2026-11-30']);
  assert.match(dati.chat(5).at(-1).testo, /^L'aggiornamento di SBK di oggi non è riuscito: Docker non risponde.*sbk-prepara --vero/);
  // anche un'eccezione diventa un esito, mai un errore; in chat e nel file va il messaggio solo se è uno dei nostri
  const rotta = await aggiornaSbkSeServe({ config, dati, adesso: locale(13, 0, 31), inOrarioDiLavoro: true, prepara: async () => { throw new Error('un percorso con dentro dei dati'); } });
  assert.deepEqual([rotta.ok, rotta.errore, rotta.inCorso], [false, 'errore inatteso.', false]);
  assert.deepEqual(leggiPreparazione(dati), rotta);
  assert.equal(dati.chat(5).at(-1).testo.includes('percorso'), false);
  const nostra = await aggiornaSbkSeServe({ config, dati, adesso: locale(13, 0, 32), inOrarioDiLavoro: true, prepara: async () => { throw new ErroreJarvis('Manca la configurazione di SBK'); } });
  assert.equal(nostra.errore, 'Manca la configurazione di SBK');
  assert.match(dati.chat(5).at(-1).testo, /non è riuscito: Manca la configurazione di SBK. Si riprova domani/);
});

test('se il cervello sta leggendo lo storico, aspetta che finisca e parte al giro dopo', async (t) => {
  const cartella = cartellaTemporanea(t);
  const config = configVera(cartella);
  const dati = apriDati(config.cartellaDati);
  const ordine = dati.creaOrdine({ tipo: 'storico', settimane: 4 });
  const chiamate = [];
  const prepara = async () => (chiamate.push(1), { ok: true, persone: 9 });
  assert.equal(await aggiornaSbkSeServe({ config, dati, adesso: locale(13), inOrarioDiLavoro: true, prepara }), null);
  assert.equal(chiamate.length, 0);
  // preso dal cervello: sta ancora leggendo
  dati.prendiOrdine(ordine.id);
  assert.equal(await aggiornaSbkSeServe({ config, dati, adesso: locale(13, 2), inOrarioDiLavoro: true, prepara }), null);
  dati.chiudiOrdine(ordine.id, { stato: 'fatto', esito: 'Storico per SBK: fatto' });
  assert.equal((await aggiornaSbkSeServe({ config, dati, adesso: locale(13, 5), inOrarioDiLavoro: true, prepara })).ok, true);
  assert.equal(chiamate.length, 1);
});

test('il messaggio dice quanto sa SBK e quali stadi gratuiti non sono riusciti (il nome composto segnalato non conta)', () => {
  const base = { ok: true, persone: 30, conoscenza: { persone: 28, fatti: 412, impegni: 3 }, nonRiusciti: [] };
  assert.equal(messaggioPreparazione(base), 'SBK aggiornato da solo: conosce 30 persone, 28 profili con 412 fatti e 3 impegni.');
  assert.equal(
    messaggioPreparazione({ ...base, nonRiusciti: ['conoscenza'] }),
    'SBK aggiornato da solo: conosce 30 persone, 28 profili con 412 fatti e 3 impegni. Non riuscito: conoscenza (il dettaglio è nel registro di SBK, l3/logs/jarvis-prepara.log).',
  );
  // un motivo senza punto finale prende il suo punto
  assert.equal(
    messaggioPreparazione({ ok: false, errore: 'il passo «unione» di SBK è uscito con codice 1' }),
    "L'aggiornamento di SBK di oggi non è riuscito: il passo «unione» di SBK è uscito con codice 1. Si riprova domani, oppure a mano con «node jarvis.mjs sbk-prepara --vero».",
  );
});

test('ricordare una preparazione: «in corso» mentre gira, poi l\'esito; gli stadi con un nome composto segnalato sono riusciti', async (t) => {
  const cartella = cartellaTemporanea(t);
  const dati = apriDati(path.join(cartella, 'dati'));
  let durante;
  const { fatta } = await preparaRicordando({
    dati,
    adesso: locale(14),
    fai: async () => {
      durante = leggiPreparazione(dati);
      return { ok: true, persone: 3, gratuiti: [{ nome: 'conoscenza', codice: 1, avviso: 'nome composto' }, { nome: 'altro', codice: -1, errore: 'non è finito entro 30 minuti' }], conoscenza: { persone: 3, fatti: 9, impegni: 0 } };
    },
  });
  assert.deepEqual([durante.inCorso, durante.dal], [true, locale(14).toISOString()]);
  assert.deepEqual([fatta.ok, fatta.nonRiusciti, fatta.conoscenza], [true, ['altro'], { persone: 3, fatti: 9, impegni: 0 }]);
  // se va in errore lo ricorda come non riuscita e l'errore arriva a chi l'ha lanciata (il comando lo mostra)
  await assert.rejects(() => preparaRicordando({ dati, adesso: locale(15), fai: async () => { throw new ErroreJarvis('manca la configurazione'); } }), /manca la configurazione/);
  assert.deepEqual([leggiPreparazione(dati).ok, leggiPreparazione(dati).inCorso, leggiPreparazione(dati).errore], [false, false, 'manca la configurazione']);
});

test('il giro la fa partire in sottofondo, solo se è accesa, e non la aspetta', async (t) => {
  const cartella = cartellaTemporanea(t);
  const orologio = () => locale(13);
  let sblocca;
  const chiamate = [];
  const prepara = (cosa) => new Promise((resolve) => { chiamate.push(cosa.adesso.toISOString()); sblocca = () => resolve({ ok: true, persone: 7 }); });
  const config = { ...configVera(cartella), fonti: { ...configVera(cartella).fonti, orario: { giorni: [1, 2, 3, 4, 5], dalle: '09:00', alle: '18:30' } } };
  const dati = apriDati(config.cartellaDati, { orologio });
  // il giro di «node jarvis.mjs giro» (persona o cervello): non la lancia mai
  const daRigaDiComando = creaGiro({ config, dati, sbk: sbkInMemoria(orologio), orologio, lettori: { preparaSbk: prepara, pr: () => [], sessioni: () => [] } });
  await daRigaDiComando.gira();
  assert.deepEqual([chiamate.length, daRigaDiComando.preparazione(), leggiPreparazione(dati)], [0, null, null]);
  // il giro del pannello (avvia.mjs) sì
  const giro = creaGiro({ config, dati, sbk: sbkInMemoria(orologio), orologio, lettori: { preparaSbk: prepara, pr: () => [], sessioni: () => [] }, preparaDaSola: true });
  const esito = await giro.gira();
  assert.notEqual(esito.esito, undefined, 'il giro è finito senza aspettarla');
  assert.equal(chiamate.length, 1);
  assert.equal(leggiPreparazione(dati).inCorso, true);
  sblocca();
  assert.deepEqual(await giro.preparazione(), leggiPreparazione(dati));
  assert.equal(leggiPreparazione(dati).persone, 7);
  // il giro dopo, lo stesso giorno: niente
  await giro.gira();
  assert.equal(chiamate.length, 1);

  // spenta in configurazione: il giro non la tocca
  const spenta = configVera(path.join(cartella, 'altra'), null);
  fs.mkdirSync(path.join(cartella, 'altra'), { recursive: true });
  const giroSpento = creaGiro({ config: spenta, dati: apriDati(spenta.cartellaDati, { orologio }), sbk: sbkInMemoria(orologio), orologio, lettori: { preparaSbk: prepara, pr: () => [], sessioni: () => [] }, preparaDaSola: true });
  await giroSpento.gira();
  assert.equal(giroSpento.preparazione(), null);
  assert.equal(chiamate.length, 1);
});
