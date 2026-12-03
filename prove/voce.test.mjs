// Prove della voce nella chat (pannello/pubblico/voce.js e il ponte della voce in mac/Avviatore.swift).
//
// La pagina si prova con un ponte finto (al posto di quello della finestra del Mac), con un riconoscimento del browser
// finto e con un DOM finto: parziali, finale, clic e tenuto premuto, silenzio, Esc che annulla, permesso negato, tasto
// assente quando non c'è niente per trascrivere. Il ponte nativo si compila davvero (sul Mac, con il compilatore Swift
// degli Strumenti di Apple) e se ne provano le regole: a chi risponde e quali richieste accetta. Nessuna prova usa il
// microfono, chiede un permesso al sistema o apre una finestra.

import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { RADICE } from '../lib/config.mjs';
import {
  ATTESA_FINALE_MS, MASSIMO_MS, SILENZIO_INIZIO_MS, SILENZIO_MS, TENUTO_MS,
  aggiungiDetto, collegaVoce, creaVoce, dentroWebView2, fraseErrore, linguaDellaVoce, nelCampo, notaServizio, nuovoDetto,
  ponteBrowser, ponteNativo, rigaAiuto, scegliMotore, testoDetto,
} from '../pannello/pubblico/voce.js';
import { cartellaTemporanea } from './aiuti.mjs';
import { DocumentoFinto, FinestraFinta, eventoFinto } from './finti/dom-finto.mjs';

const eseguiFile = promisify(execFile);
const leggi = (...p) => fs.readFileSync(path.join(RADICE, ...p), 'utf8');
const giro = () => new Promise((r) => setImmediate(r));

/** Orologio finto per i timer della voce: si sposta solo con `avanti`. */
function tempiFinti() {
  let ora = 0;
  let id = 0;
  const coda = new Map();
  return {
    dopo(fn, ms) {
      id += 1;
      coda.set(id, { fn, quando: ora + ms });
      return id;
    },
    togli(i) {
      coda.delete(i);
    },
    avanti(ms) {
      const fine = ora + ms;
      for (;;) {
        const prossimo = [...coda.entries()].filter(([, t]) => t.quando <= fine).sort((a, b) => a[1].quando - b[1].quando)[0];
        if (!prossimo) break;
        coda.delete(prossimo[0]);
        ora = prossimo[1].quando;
        prossimo[1].fn();
      }
      ora = fine;
    },
    quanti: () => coda.size,
  };
}

/** Il ponte finto, nella forma dei ponti di voce.js. Registra le chiamate; `dici` manda un evento alla pagina. */
function ponteFinto({ stato = {}, ascolta = { ok: true, sulComputer: true }, tipo = 'nativo' } = {}) {
  const chiamate = [];
  const ascoltatori = [];
  return {
    tipo,
    chiamate,
    async stato(lingua) {
      chiamate.push(['stato', lingua]);
      return { disponibile: true, sulComputer: true, microfono: 'si', riconoscimento: 'si', app: 'Assistente AI', ...stato };
    },
    async ascolta(r) {
      chiamate.push(['ascolta', r]);
      return typeof ascolta === 'function' ? ascolta(r) : ascolta;
    },
    ferma: (s) => chiamate.push(['ferma', s]),
    annulla: (s) => chiamate.push(['annulla', s]),
    suEvento: (f) => ascoltatori.push(f),
    dici(e) {
      for (const f of ascoltatori) f(e);
    },
    cosa: () => chiamate.map((c) => c[0]),
  };
}

/** Le regole con il ponte finto, un campo finto e l'orologio finto. */
async function voceFinta({ prima = '', ...opzioni } = {}) {
  const motore = ponteFinto(opzioni);
  const campo = { value: prima, readOnly: false, focus() {}, setSelectionRange() {} };
  const mandati = [];
  const viste = [];
  const tempi = tempiFinti();
  // come inviaMessaggio di app.js: manda quello che c'è nel campo e, partito, lo svuota
  const manda = () => {
    mandati.push(campo.value);
    campo.value = '';
  };
  const voce = creaVoce({ motore, campo, manda, tempi, suCambio: (v) => viste.push(v) });
  motore.suEvento((e) => voce.evento(e));
  await voce.prepara();
  return { voce, motore, campo, mandati, viste, tempi, ultima: () => viste.at(-1) };
}

/** Un clic breve sul microfono: giù e su prima del tempo del «tenuto premuto». */
async function clic(f) {
  f.voce.premi();
  await giro();
  f.voce.lascia();
}

// ───────────────────────────── lingua e testo ─────────────────────────────

test('la lingua della voce: quella della pagina, nella forma it-IT; di serie l\'italiano', () => {
  assert.equal(linguaDellaVoce('it'), 'it-IT');
  assert.equal(linguaDellaVoce('en'), 'en-US');
  assert.equal(linguaDellaVoce('fr-ca'), 'fr-CA');
  assert.equal(linguaDellaVoce('pt_BR'), 'pt-BR');
  for (const strana of ['', null, undefined, 'italiano', 'it-IT; rm -rf', '../', 42]) assert.equal(linguaDellaVoce(strana), 'it-IT', String(strana));
});

test('il dettato: i pezzi dopo una pausa si accodano, un riconoscimento che ridà tutto non si ripete', () => {
  // il Mac ricomincia da capo dopo una pausa: il pezzo chiuso resta e il nuovo gli va dietro
  let d = nuovoDetto();
  d = aggiungiDetto(d, { testo: 'manda a Mario' });
  d = aggiungiDetto(d, { testo: 'Manda a Mario il report', chiuso: true });
  d = aggiungiDetto(d, { testo: 'entro' });
  d = aggiungiDetto(d, { testo: 'entro stasera.' });
  assert.equal(testoDetto(d), 'Manda a Mario il report entro stasera.');
  // un riconoscimento che ridà ogni volta tutto da capo (anche con la punteggiatura cambiata): niente doppioni
  let c = nuovoDetto();
  c = aggiungiDetto(c, { testo: 'ciao come stai', chiuso: true });
  c = aggiungiDetto(c, { testo: 'Ciao, come stai? Tutto bene' });
  assert.equal(testoDetto(c), 'Ciao, come stai? Tutto bene');
  // alla fine, dopo una pausa, il Mac può ridare l'ultimo pezzo tale e quale: prende il suo posto, non si ripete
  let f = nuovoDetto();
  f = aggiungiDetto(f, { testo: 'Ciao.', chiuso: true });
  f = aggiungiDetto(f, { testo: 'Manda la bozza a Mario.', chiuso: true });
  f = aggiungiDetto(f, { testo: 'manda la bozza a Mario', finale: true });
  assert.equal(testoDetto(f), 'Ciao. manda la bozza a Mario');
  // nel campo il dettato va dopo quello che c'era, con uno spazio
  assert.equal(nelCampo('Ricordati:', 'chiama Anna'), 'Ricordati: chiama Anna');
  assert.equal(nelCampo('riga\n', 'chiama Anna'), 'riga\nchiama Anna');
  assert.equal(nelCampo('', 'chiama Anna'), 'chiama Anna');
  assert.equal(nelCampo('scritto', ''), 'scritto');
  assert.equal(nelCampo('', 'x'.repeat(3000)).length, 2000, 'non più lungo del campo');
});

test('le frasi: dove si ridanno i permessi, da dove passa la voce, la riga d\'aiuto con la scorciatoia', () => {
  assert.match(fraseErrore('permesso-microfono', { app: 'Assistente AI' }), /«Assistente AI».*Impostazioni di sistema › Privacy e sicurezza › Microfono/);
  assert.match(fraseErrore('permesso-riconoscimento', { app: 'Assistente AI' }), /Impostazioni di sistema › Privacy e sicurezza › Riconoscimento vocale/);
  assert.match(fraseErrore('permesso-microfono', { tipo: 'browser' }), /impostazioni del sito/);
  assert.match(fraseErrore('lingua', { lingua: 'it-IT' }), /l'italiano/);
  assert.match(fraseErrore('riconoscimento', { codice: 'kAFAssistantErrorDomain 1101' }), /\(kAFAssistantErrorDomain 1101\)/);
  // sul computer non c'è niente da dire; dal servizio di Apple o del browser sì, prima del primo uso
  assert.equal(notaServizio({ sulComputer: true }, 'nativo', 'it-IT'), '');
  assert.match(notaServizio({ sulComputer: false }, 'nativo', 'it-IT'), /l'italiano.*servizio di dettatura di Apple/);
  assert.match(notaServizio({ sulComputer: false }, 'browser', 'it-IT'), /servizio di riconoscimento del browser/);
  assert.match(rigaAiuto(true), /tenuto premuto \(o ⌥M\).*al rilascio mando · Esc annulla/);
  assert.match(rigaAiuto(false), /Alt\+M/);
});

// ───────────────────────────── le regole, con il ponte finto ─────────────────────────────

test('un clic: ascolta, i parziali entrano nel campo mentre parli, un altro clic smette e il testo resta da rileggere', async () => {
  const f = await voceFinta({ prima: 'Nota:' });
  assert.deepEqual(f.motore.chiamate[0], ['stato', 'it-IT']);
  assert.equal(f.ultima().visibile, true);
  assert.equal(f.ultima().nota, '', 'sul computer: nessuna riga sul servizio');
  assert.match(f.ultima().titolo, /La voce resta su questo Mac/);

  await clic(f);
  assert.deepEqual(f.motore.chiamate[1], ['ascolta', { lingua: 'it-IT', sessione: 1 }]);
  assert.equal(f.ultima().ascolta, true);
  assert.equal(f.ultima().modo, 'clic');
  assert.match(f.ultima().riga, /^Ti ascolto… Quando hai finito, clic sul microfono .*Esc annulla/);
  assert.equal(f.campo.readOnly, true, 'mentre ascolta il campo non si scrive a mano');

  f.motore.dici({ sessione: 1, tipo: 'testo', testo: 'manda il', chiuso: false, finale: false });
  assert.equal(f.campo.value, 'Nota: manda il');
  f.motore.dici({ sessione: 1, tipo: 'testo', testo: 'manda il report a Mario', chiuso: false, finale: false });
  assert.equal(f.campo.value, 'Nota: manda il report a Mario');
  // un evento di un'altra sessione non conta
  f.motore.dici({ sessione: 7, tipo: 'testo', testo: 'ALTRO', chiuso: false, finale: false });
  assert.equal(f.campo.value, 'Nota: manda il report a Mario');

  // secondo clic: smette
  f.voce.premi();
  f.voce.lascia();
  assert.deepEqual(f.motore.chiamate.at(-1), ['ferma', 1]);
  assert.match(f.ultima().riga, /finisco di scrivere/);
  f.motore.dici({ sessione: 1, tipo: 'testo', testo: 'Manda il report a Mario.', chiuso: false, finale: true });
  f.motore.dici({ sessione: 1, tipo: 'fine' });
  assert.equal(f.campo.value, 'Nota: Manda il report a Mario.');
  assert.equal(f.campo.readOnly, false);
  assert.equal(f.ultima().ascolta, false);
  assert.equal(f.ultima().riga, '');
  assert.deepEqual(f.mandati, [], 'con un clic non parte da solo: si rilegge e si preme Invio');
});

test('un clic: qualche secondo di silenzio smette da solo; senza parole dice che non ha sentito niente', async () => {
  const f = await voceFinta();
  await clic(f);
  f.motore.dici({ sessione: 1, tipo: 'testo', testo: 'chi è Anna', chiuso: false, finale: false });
  f.tempi.avanti(SILENZIO_MS - 100);
  assert.equal(f.voce.fase, 'ascolto', 'una pausa breve non ferma');
  f.motore.dici({ sessione: 1, tipo: 'testo', testo: 'chi è Anna Verdi', chiuso: false, finale: false });
  f.tempi.avanti(SILENZIO_MS - 100);
  assert.equal(f.voce.fase, 'ascolto', 'ogni parola nuova rimette il conto da capo');
  f.tempi.avanti(200);
  assert.deepEqual(f.motore.chiamate.at(-1), ['ferma', 1]);
  // il finale non arriva: dopo l'attesa si chiude con quello che c'è
  f.tempi.avanti(ATTESA_FINALE_MS);
  assert.equal(f.voce.fase, 'spento');
  assert.equal(f.campo.value, 'chi è Anna Verdi');
  assert.deepEqual(f.mandati, []);

  // di nuovo, senza dire niente: si ferma dopo il silenzio dell'inizio, e lo dice
  await clic(f);
  f.tempi.avanti(SILENZIO_INIZIO_MS);
  assert.deepEqual(f.motore.chiamate.at(-1), ['ferma', 2]);
  f.motore.dici({ sessione: 2, tipo: 'errore', errore: 'niente' });
  assert.equal(f.voce.fase, 'spento');
  assert.equal(f.campo.value, 'chi è Anna Verdi', 'il testo di prima resta');
  assert.match(f.ultima().riga, /Non ho sentito niente/);
  assert.equal(f.ultima().rigaErrore, true);
});

test('tenuto premuto: ascolta finché è giù e al rilascio manda, con la stessa funzione di Invio', async () => {
  const f = await voceFinta();
  f.voce.premi();
  await giro();
  f.tempi.avanti(TENUTO_MS);
  assert.equal(f.ultima().modo, 'tenuto');
  assert.match(f.ultima().riga, /Lascia il tasto e lo mando/);
  f.motore.dici({ sessione: 1, tipo: 'testo', testo: 'brief', chiuso: false, finale: false });
  f.tempi.avanti(SILENZIO_INIZIO_MS + SILENZIO_MS);
  assert.equal(f.voce.fase, 'ascolto', 'tenuto premuto, il silenzio non ferma');
  f.voce.lascia();
  assert.deepEqual(f.motore.chiamate.at(-1), ['ferma', 1]);
  assert.deepEqual(f.mandati, [], 'si manda solo con il testo finale');
  f.motore.dici({ sessione: 1, tipo: 'testo', testo: 'Brief.', chiuso: false, finale: true });
  assert.deepEqual(f.mandati, ['Brief.']);
  f.motore.dici({ sessione: 1, tipo: 'fine' });
  assert.deepEqual(f.mandati, ['Brief.'], 'una volta sola');

  // tenuto premuto senza dire niente: non manda niente
  f.voce.premi();
  await giro();
  f.tempi.avanti(TENUTO_MS);
  f.voce.lascia();
  f.motore.dici({ sessione: 2, tipo: 'fine' });
  assert.deepEqual(f.mandati, ['Brief.']);
  assert.match(f.ultima().riga, /Non ho sentito niente/);

  // il tasto lasciato fuori dalla pagina (la finestra perde il fuoco): smette, ma non manda
  f.voce.premi();
  await giro();
  f.tempi.avanti(TENUTO_MS);
  f.motore.dici({ sessione: 3, tipo: 'testo', testo: 'cancella tutto', chiuso: false, finale: false });
  f.voce.lascia({ perde: true });
  f.motore.dici({ sessione: 3, tipo: 'testo', testo: 'Cancella tutto', chiuso: false, finale: true });
  assert.deepEqual(f.mandati, ['Brief.']);
  assert.equal(f.campo.value, 'Cancella tutto', 'il testo resta da rileggere');
});

test('Esc annulla: il campo torna com\'era, quello che arriva dopo non conta, non parte niente', async () => {
  const f = await voceFinta({ prima: 'già scritto' });
  f.voce.premi();
  await giro();
  f.tempi.avanti(TENUTO_MS);
  f.motore.dici({ sessione: 1, tipo: 'testo', testo: 'manda la bozza a tutti', chiuso: false, finale: false });
  assert.equal(f.campo.value, 'già scritto manda la bozza a tutti');
  assert.equal(f.voce.annulla(), true);
  assert.deepEqual(f.motore.chiamate.at(-1), ['annulla', 1]);
  assert.equal(f.campo.value, 'già scritto');
  assert.equal(f.campo.readOnly, false);
  assert.match(f.ultima().riga, /Annullato: non ho scritto né mandato niente/);
  f.motore.dici({ sessione: 1, tipo: 'testo', testo: 'manda la bozza a tutti', chiuso: false, finale: true });
  f.motore.dici({ sessione: 1, tipo: 'fine' });
  f.voce.lascia();
  assert.equal(f.campo.value, 'già scritto');
  assert.deepEqual(f.mandati, []);
  f.tempi.avanti(5000);
  assert.equal(f.ultima().riga, '', 'la riga «Annullato» va via da sola');
  assert.equal(f.voce.annulla(), false, 'senza niente in corso Esc non è suo');
  assert.equal(f.tempi.quanti(), 0, 'nessun timer resta acceso');
});

test('Invio mentre ascolta: smette e lascia il testo, non manda un testo a metà', async () => {
  const f = await voceFinta();
  await clic(f);
  f.motore.dici({ sessione: 1, tipo: 'testo', testo: 'giro', chiuso: false, finale: false });
  assert.equal(f.voce.invio(), true);
  assert.deepEqual(f.motore.chiamate.at(-1), ['ferma', 1]);
  f.motore.dici({ sessione: 1, tipo: 'fine' });
  assert.deepEqual(f.mandati, []);
  assert.equal(f.voce.invio(), false, 'a microfono spento Invio è della chat');
});

test('permesso negato: lo dice e dice dove si ridà, senza insistere; se poi c\'è, va', async () => {
  let risposta = { ok: false, errore: 'permesso-microfono' };
  const f = await voceFinta({ ascolta: () => risposta });
  await clic(f);
  await giro();
  assert.equal(f.voce.fase, 'spento');
  assert.equal(f.campo.readOnly, false);
  assert.equal(f.ultima().negato, true);
  assert.equal(f.ultima().visibile, true, 'il tasto resta: spiega');
  assert.match(f.ultima().riga, /Impostazioni di sistema › Privacy e sicurezza › Microfono/);
  assert.match(f.ultima().titolo, /Privacy e sicurezza › Microfono/);
  assert.match(f.ultima().etichetta, /non è permesso/);
  assert.equal(f.motore.cosa().filter((c) => c === 'ascolta').length, 1, 'nessuna richiesta in più da sola');
  // la persona lo ridà nelle Impostazioni: il clic dopo funziona
  risposta = { ok: true, sulComputer: false };
  await clic(f);
  await giro();
  assert.equal(f.voce.fase, 'ascolto');
  assert.equal(f.ultima().negato, false);
  assert.match(f.ultima().nota, /servizio di dettatura di Apple/, 'il ponte dice che per questa volta passa da Apple');

  // già negato quando la pagina si apre: il tasto lo spiega prima del clic
  const g = await voceFinta({ stato: { riconoscimento: 'no' } });
  assert.equal(g.ultima().negato, true);
  assert.match(g.ultima().titolo, /Privacy e sicurezza › Riconoscimento vocale/);
});

test('la prima volta: mentre il Mac chiede i permessi la riga lo dice, e il rilascio del tasto diventa un clic', async () => {
  let rispondi;
  const f = await voceFinta({ stato: { microfono: 'da-chiedere', riconoscimento: 'da-chiedere' }, ascolta: () => new Promise((r) => { rispondi = r; }) });
  f.voce.premi();
  await giro();
  assert.equal(f.voce.fase, 'avvio');
  assert.match(f.ultima().riga, /Se il Mac te lo chiede, permetti il microfono e il riconoscimento vocale/);
  f.tempi.avanti(TENUTO_MS * 3);
  f.voce.lascia({ perde: true }); // la richiesta del sistema porta via il fuoco
  rispondi({ ok: true, sulComputer: true });
  await giro();
  assert.equal(f.voce.fase, 'ascolto');
  assert.equal(f.ultima().modo, 'clic', 'niente partenza da sola dopo la domanda del sistema');
  f.motore.dici({ sessione: 1, tipo: 'testo', testo: 'ciao', chiuso: false, finale: true });
  f.motore.dici({ sessione: 1, tipo: 'fine' });
  assert.deepEqual(f.mandati, []);

  // annullato mentre il sistema chiede: quando il microfono si accende, si spegne subito
  let r2;
  const g = await voceFinta({ ascolta: () => new Promise((r) => { r2 = r; }) });
  await clic(g);
  assert.equal(g.voce.annulla(), true);
  r2({ ok: true });
  await giro();
  assert.deepEqual(g.motore.chiamate.slice(-2), [['annulla', 1], ['annulla', 1]]);
  assert.equal(g.voce.fase, 'spento');
});

test('nessun riconoscimento per la lingua (o il ponte non risponde): il tasto non compare', async () => {
  const f = await voceFinta({ stato: { disponibile: false } });
  assert.equal(f.ultima().visibile, false);
  f.voce.premi();
  f.voce.clic();
  assert.equal(f.motore.cosa().includes('ascolta'), false);
  const motore = ponteFinto();
  motore.stato = async () => {
    throw new Error('rotto');
  };
  const voce = creaVoce({ motore, campo: { value: '' }, manda() {}, tempi: tempiFinti() });
  assert.equal((await voce.prepara()).visibile, false);
});

test('la finestra si nasconde mentre detti: il microfono si spegne, il testo resta e non parte', async () => {
  const f = await voceFinta();
  f.voce.premi();
  await giro();
  f.tempi.avanti(TENUTO_MS);
  f.motore.dici({ sessione: 1, tipo: 'testo', testo: 'prepara la bozza', chiuso: false, finale: false });
  f.voce.chiudi();
  assert.deepEqual(f.motore.chiamate.at(-1), ['ferma', 1]);
  f.motore.dici({ sessione: 1, tipo: 'testo', testo: 'Prepara la bozza.', chiuso: false, finale: true });
  assert.equal(f.voce.fase, 'spento');
  assert.equal(f.campo.value, 'Prepara la bozza.');
  assert.deepEqual(f.mandati, []);
  // ancora prima che il microfono sia acceso: si annulla e basta
  let rispondi;
  const g = await voceFinta({ ascolta: () => new Promise((r) => { rispondi = r; }) });
  await clic(g);
  g.voce.chiudi();
  rispondi({ ok: true });
  await giro();
  assert.equal(g.voce.fase, 'spento');
  assert.deepEqual(g.motore.cosa(), ['stato', 'ascolta', 'annulla', 'annulla']);
});

test('un minuto al massimo: poi smette da solo, anche tenuto premuto, e non manda (lo dice)', async () => {
  const f = await voceFinta();
  f.voce.premi();
  await giro();
  f.tempi.avanti(TENUTO_MS);
  f.motore.dici({ sessione: 1, tipo: 'testo', testo: 'un ordine molto lungo', chiuso: false, finale: false });
  f.tempi.avanti(MASSIMO_MS);
  assert.deepEqual(f.motore.chiamate.at(-1), ['ferma', 1]);
  // il tasto lasciato subito dopo, o molto dopo: non manda in nessun caso
  f.tempi.avanti(1000);
  f.voce.lascia();
  f.motore.dici({ sessione: 1, tipo: 'testo', testo: 'Un ordine molto lungo.', chiuso: false, finale: true });
  assert.deepEqual(f.mandati, []);
  assert.equal(f.campo.value, 'Un ordine molto lungo.');
  assert.match(f.ultima().riga, /Un minuto al massimo: ho smesso di ascoltare\. Rileggi e premi Invio\./);
});

test('il microfono che non si accende (la domanda del Mac lasciata aperta): dopo un minuto si annulla, il campo torna scrivibile', async () => {
  const f = await voceFinta({ prima: 'bozza', ascolta: () => new Promise(() => {}) });
  await clic(f);
  assert.match(f.ultima().riga, /Accendo il microfono… Esc annulla\./);
  assert.equal(f.campo.readOnly, true);
  f.tempi.avanti(MASSIMO_MS);
  assert.equal(f.voce.fase, 'spento');
  assert.equal(f.campo.readOnly, false);
  assert.equal(f.campo.value, 'bozza');
  assert.deepEqual(f.motore.chiamate.at(-1), ['annulla', 1]);
  assert.match(f.ultima().riga, /Il microfono non si è acceso in tempo: riprova\./);
  assert.equal(f.ultima().rigaErrore, true);
  assert.equal(f.tempi.quanti(), 0);
});

test('il rilascio perso di un tasto tenuto premuto: una nuova pressione smette, senza mandare', async () => {
  const f = await voceFinta();
  f.voce.premi();
  await giro();
  f.tempi.avanti(TENUTO_MS);
  f.motore.dici({ sessione: 1, tipo: 'testo', testo: 'cancella', chiuso: false, finale: false });
  // il rilascio non arriva mai; Invio e il clic da tastiera non restano bloccati
  assert.equal(f.voce.invio(), true, 'Invio mentre il tasto è giù resta della voce');
  assert.equal(f.voce.fase, 'ascolto', 'ma non smette: il tasto risulta ancora giù');
  f.voce.premi();
  assert.deepEqual(f.motore.chiamate.at(-1), ['ferma', 1]);
  f.voce.lascia();
  f.motore.dici({ sessione: 1, tipo: 'testo', testo: 'Cancella.', chiuso: false, finale: true });
  assert.equal(f.voce.fase, 'spento');
  assert.deepEqual(f.mandati, []);
  assert.equal(f.campo.value, 'Cancella.');
});

// ───────────────────────────── i ponti ─────────────────────────────

/** La finestra del Mac finta: il gestore «voce» risponde come il ponte nativo, e gli eventi arrivano alla pagina. */
function finestraMac({ stato = {}, ascolta = { ok: true, sulComputer: true } } = {}) {
  const posta = [];
  const finestra = new FinestraFinta({ navigator: { platform: 'MacIntel', userAgent: 'Mozilla/5.0 (Macintosh)' } });
  finestra.webkit = {
    messageHandlers: {
      voce: {
        postMessage(corpo) {
          posta.push(corpo);
          if (corpo.cosa === 'stato') return Promise.resolve({ disponibile: true, sulComputer: false, microfono: 'si', riconoscimento: 'si', app: 'Assistente AI', ...stato });
          if (corpo.cosa === 'ascolta') return Promise.resolve(ascolta);
          return Promise.resolve({ ok: true });
        },
      },
    },
  };
  const dici = (detail) => finestra.dispatchEvent(eventoFinto('assistente-voce', { detail }));
  return { finestra, posta, dici };
}

test('il ponte nativo: le quattro richieste come le vuole il Mac, il testo torna con l\'evento assistente-voce', async () => {
  const { finestra, posta, dici } = finestraMac();
  const ponte = ponteNativo(finestra);
  assert.equal(ponte.tipo, 'nativo');
  assert.deepEqual(await ponte.stato('it-IT'), { disponibile: true, sulComputer: false, microfono: 'si', riconoscimento: 'si', app: 'Assistente AI' });
  assert.deepEqual(await ponte.ascolta({ lingua: 'it-IT', sessione: 4 }), { ok: true, sulComputer: true });
  await ponte.ferma(4);
  await ponte.annulla(4);
  assert.deepEqual(posta, [
    { cosa: 'stato', lingua: 'it-IT' },
    { cosa: 'ascolta', lingua: 'it-IT', sessione: 4 },
    { cosa: 'ferma', sessione: 4 },
    { cosa: 'annulla', sessione: 4 },
  ]);
  const visti = [];
  ponte.suEvento((e) => visti.push(e));
  dici({ sessione: 4, tipo: 'testo', testo: 'ciao' });
  dici(null);
  assert.deepEqual(visti, [{ sessione: 4, tipo: 'testo', testo: 'ciao' }]);
  // senza il gestore della finestra (una pagina in un browser), niente ponte nativo
  assert.equal(ponteNativo(new FinestraFinta({})), null);
  assert.equal(ponteNativo(new FinestraFinta({ webkit: { messageHandlers: {} } })), null);
});

/** Un riconoscimento del browser finto (SpeechRecognition): `ultimo` è l'ultimo creato, con i suoi gesti. */
function riconoscimentoFinto({ negato = false } = {}) {
  const creati = [];
  class Riconoscimento {
    constructor() {
      creati.push(this);
      this.fatti = [];
    }

    start() {
      this.fatti.push('start');
      queueMicrotask(() => {
        if (negato) {
          this.onerror?.({ error: 'not-allowed' });
          this.onend?.();
        } else this.onstart?.();
      });
    }

    stop() {
      this.fatti.push('stop');
    }

    abort() {
      this.fatti.push('abort');
      this.onerror?.({ error: 'aborted' });
      this.onend?.();
    }

    /** Il browser manda i risultati: ogni evento li ha tutti, dall'inizio della sessione. */
    risultati(...pezzi) {
      const results = pezzi.map(([t, isFinal]) => Object.assign([{ transcript: t }], { isFinal }));
      this.onresult?.({ results });
    }
  }
  Riconoscimento.creati = creati;
  return Riconoscimento;
}

test('il riconoscimento del browser: parziali, finale, annulla, permesso negato; nella finestra per Windows non c\'è', async () => {
  const Riconoscimento = riconoscimentoFinto();
  const finestra = new FinestraFinta({ webkitSpeechRecognition: Riconoscimento, navigator: { permissions: { query: async () => ({ state: 'prompt' }) } } });
  const ponte = scegliMotore(finestra);
  assert.equal(ponte.tipo, 'browser');
  assert.deepEqual(await ponte.stato('it-IT'), { disponibile: true, sulComputer: false, microfono: 'da-chiedere', riconoscimento: 'si' });
  const visti = [];
  ponte.suEvento((e) => visti.push(e));
  assert.deepEqual(await ponte.ascolta({ lingua: 'it-IT', sessione: 1 }), { ok: true, sulComputer: false });
  const r = Riconoscimento.creati[0];
  assert.equal(r.lang, 'it-IT');
  assert.equal(r.continuous, true);
  assert.equal(r.interimResults, true);
  r.risultati(['manda il', false]);
  r.risultati(['manda il report', true], [' a Mario', false]);
  ponte.ferma(1);
  assert.deepEqual(r.fatti, ['start', 'stop']);
  r.risultati(['manda il report', true], [' a Mario.', true]);
  r.onend();
  assert.deepEqual(visti.map((e) => [e.tipo, e.testo?.trim()]), [
    ['testo', 'manda il'], ['testo', 'manda il report  a Mario'], ['testo', 'manda il report  a Mario.'], ['fine', undefined],
  ]);

  // con le regole: il testo del browser nel campo, ripulito; Esc lo toglie
  const campo = { value: '', readOnly: false };
  const voce = creaVoce({ motore: ponte, campo, manda() {}, tempi: tempiFinti() });
  ponte.suEvento((e) => voce.evento(e));
  assert.match((await voce.prepara()).nota, /servizio di riconoscimento del browser/);
  voce.clic();
  await giro();
  await giro();
  Riconoscimento.creati[1].risultati(['chi sa cosa', true], [' su Globex', false]);
  assert.equal(campo.value, 'chi sa cosa su Globex');
  voce.annulla();
  assert.deepEqual(Riconoscimento.creati[1].fatti, ['start', 'abort']);
  assert.equal(campo.value, '');

  // il browser nega il microfono: la frase giusta, per il browser
  const Negato = riconoscimentoFinto({ negato: true });
  const pn = ponteBrowser(new FinestraFinta({ SpeechRecognition: Negato, navigator: {} }));
  assert.deepEqual(await pn.ascolta({ lingua: 'it-IT', sessione: 1 }), { ok: false, errore: 'permesso-microfono' });
  const cn = { value: '', readOnly: false };
  const vn = creaVoce({ motore: pn, campo: cn, manda() {}, tempi: tempiFinti() });
  await vn.prepara();
  vn.clic();
  await giro();
  await giro();
  assert.match(vn.vista().riga, /Il browser non dà il microfono a questa pagina/);

  // senza niente, o nella finestra per Windows (WebView2), nessun ponte
  assert.equal(scegliMotore(new FinestraFinta({})), null);
  assert.equal(dentroWebView2(new FinestraFinta({ chrome: { webview: {} } })), true);
  assert.equal(dentroWebView2(new FinestraFinta({ navigator: { userAgentData: { brands: [{ brand: 'Microsoft Edge WebView2' }] } } })), true);
  assert.equal(scegliMotore(new FinestraFinta({ webkitSpeechRecognition: Riconoscimento, chrome: { webview: {} } })), null);
});

// ───────────────────────────── nella pagina, con il DOM finto ─────────────────────────────

/** La chat come in index.html, con i gestori della pagina (app.js) per vedere che non ricevono quello che non devono. */
function chatFinta({ finestra, prima = '' } = {}) {
  const doc = new DocumentoFinto();
  doc.documentElement.lang = 'it';
  const crea = (tag, classi = '') => {
    const n = doc.createElement(tag);
    n.className = classi;
    return n;
  };
  const riserva = crea('div', 'riserva');
  const posto = crea('div', 'posto');
  const chat = crea('section', 'chat');
  const scrivi = crea('div', 'chat-scrivi');
  const casella = crea('div', 'chat-casella');
  const campo = crea('textarea', 'chat-testo');
  campo.value = prima;
  const invia = crea('button', 'bottone-tondo');
  casella.append(campo, invia);
  const errore = crea('p', 'errore');
  const aiuto = crea('p', 'chat-aiuto');
  const tasti = crea('p', 'chat-aiuto chat-tasti');
  scrivi.append(casella, errore, aiuto, tasti);
  chat.append(scrivi);
  posto.append(chat);
  riserva.hidden = true;
  doc.body.append(posto, riserva);
  const app = { tasti: [], invii: 0, mandati: [] };
  doc.addEventListener('keydown', (e) => app.tasti.push(e.key));
  invia.addEventListener('click', () => {
    app.invii += 1;
  });
  const tempi = tempiFinti();
  const voce = collegaVoce({ finestra, documento: doc, campo, invia, manda: () => app.mandati.push(campo.value), tempi });
  return { doc, campo, invia, casella, scrivi, riserva, chat, app, voce, tempi, tasto: () => casella.childNodes.find((n) => n.id === 'chat-voce') };
}

const tasto = (doc, tipo, campi) => eventoFinto(tipo, { bubbles: true, ...campi });

test('nella pagina senza un modo di trascrivere (Firefox, la finestra per Windows): il tasto non compare', () => {
  for (const finestra of [new FinestraFinta({ navigator: {} }), new FinestraFinta({ webkitSpeechRecognition: riconoscimentoFinto(), chrome: { webview: {} } })]) {
    const c = chatFinta({ finestra });
    assert.equal(c.voce, null);
    assert.equal(c.tasto(), undefined);
    assert.equal(c.casella.childNodes.length, 2);
    assert.equal(c.scrivi.childNodes.length, 4, 'nessuna riga in più');
  }
});

test('nella pagina, con il ponte del Mac finto: il tasto accanto a «Invia», clic, Esc, scorciatoia tenuta premuta', async () => {
  const mac = finestraMac();
  const c = chatFinta({ finestra: mac.finestra, prima: '' });
  const t = c.tasto();
  assert.ok(t, 'il tasto c\'è');
  assert.equal(c.casella.childNodes.indexOf(t), c.casella.childNodes.indexOf(c.invia) - 1, 'subito prima di «Invia»');
  assert.equal(t.hidden, true, 'nascosto finché il ponte non risponde');
  await giro();
  assert.equal(t.hidden, false);
  assert.equal(t.type, 'button');
  assert.equal(t.getAttribute('aria-pressed'), 'false');
  assert.equal(t.getAttribute('aria-label'), 'Detta a voce');
  const [riga, nota] = [c.scrivi.childNodes[1], c.scrivi.childNodes[2]];
  assert.equal(riga.id, 'chat-voce-riga');
  assert.equal(riga.getAttribute('role'), 'status');
  assert.equal(riga.hidden, true);
  assert.match(nota.textContent, /servizio di dettatura di Apple/, 'il Mac di prova non riconosce sul computer: lo dice prima del primo uso');
  assert.equal(nota.hidden, false);
  const aiuto = c.scrivi.childNodes.at(-1);
  assert.match(aiuto.textContent, /tenuto premuto \(o ⌥M\)/);

  // un clic: giù e su, subito
  t.dispatchEvent(eventoFinto('pointerdown', { button: 0, pointerId: 1 }));
  t.dispatchEvent(eventoFinto('pointerup', { button: 0, pointerId: 1 }));
  t.dispatchEvent(eventoFinto('click', { detail: 1 }));
  await giro();
  assert.deepEqual(mac.posta.at(-1), { cosa: 'ascolta', lingua: 'it-IT', sessione: 1 });
  assert.equal(t.getAttribute('aria-pressed'), 'true');
  assert.equal(t.classList.contains('in-ascolto'), true);
  assert.equal(c.casella.classList.contains('in-ascolto'), true);
  assert.equal(riga.hidden, false);
  assert.match(riga.textContent, /^Ti ascolto…/);
  mac.dici({ sessione: 1, tipo: 'testo', testo: 'chi è Mario Rossi', chiuso: false, finale: false });
  assert.equal(c.campo.value, 'chi è Mario Rossi');

  // Invio nel campo mentre ascolta: smette, la chat non lo vede (non parte niente)
  c.campo.dispatchEvent(tasto(c.doc, 'keydown', { key: 'Enter' }));
  assert.deepEqual(c.app.tasti, []);
  assert.deepEqual(mac.posta.at(-1), { cosa: 'ferma', sessione: 1 });
  mac.dici({ sessione: 1, tipo: 'testo', testo: 'Chi è Mario Rossi?', chiuso: false, finale: true });
  await giro();
  assert.equal(c.campo.value, 'Chi è Mario Rossi?');
  assert.equal(t.getAttribute('aria-pressed'), 'false');
  assert.deepEqual(c.app.mandati, []);
  // ora Invio è della chat, come sempre
  c.campo.dispatchEvent(tasto(c.doc, 'keydown', { key: 'Enter' }));
  assert.deepEqual(c.app.tasti, ['Enter']);

  // Esc mentre ascolta: annulla, e la pagina non lo usa per altro
  c.campo.value = '';
  t.dispatchEvent(eventoFinto('pointerdown', { button: 0, pointerId: 1 }));
  t.dispatchEvent(eventoFinto('pointerup', { button: 0, pointerId: 1 }));
  await giro();
  mac.dici({ sessione: 2, tipo: 'testo', testo: 'manda tutto', chiuso: false, finale: false });
  c.campo.dispatchEvent(tasto(c.doc, 'keydown', { key: 'Escape' }));
  assert.deepEqual(mac.posta.at(-1), { cosa: 'annulla', sessione: 2 });
  assert.equal(c.campo.value, '');
  assert.deepEqual(c.app.tasti, ['Enter'], 'Esc non è arrivato alla pagina');

  // «Invia» cliccato mentre ascolta: smette e basta, non manda il testo a metà
  t.dispatchEvent(eventoFinto('pointerdown', { button: 0, pointerId: 1 }));
  t.dispatchEvent(eventoFinto('pointerup', { button: 0, pointerId: 1 }));
  await giro();
  // dopo Esc le sessioni saltano un numero: quello annullato non vale più
  let s = mac.posta.at(-1).sessione;
  assert.ok(s > 2);
  mac.dici({ sessione: s, tipo: 'testo', testo: 'giro', chiuso: false, finale: false });
  c.invia.dispatchEvent(eventoFinto('click', { detail: 1 }));
  assert.equal(c.app.invii, 0);
  assert.deepEqual(mac.posta.at(-1), { cosa: 'ferma', sessione: s });
  mac.dici({ sessione: s, tipo: 'fine' });

  // ⌥M tenuto premuto: ascolta, al rilascio manda con la funzione di Invio
  c.campo.value = '';
  c.doc.body.dispatchEvent(tasto(c.doc, 'keydown', { key: 'µ', code: 'KeyM', altKey: true }));
  c.doc.body.dispatchEvent(tasto(c.doc, 'keydown', { key: 'µ', code: 'KeyM', altKey: true, repeat: true }));
  await giro();
  assert.equal(c.doc.activeElement, c.campo, 'il fuoco va nel campo');
  assert.deepEqual(mac.posta.at(-1), { cosa: 'ascolta', lingua: 'it-IT', sessione: s + 1 });
  s += 1;
  c.tempi.avanti(TENUTO_MS);
  assert.match(riga.textContent, /Lascia il tasto e lo mando/);
  mac.dici({ sessione: s, tipo: 'testo', testo: 'brief', chiuso: false, finale: false });
  c.doc.body.dispatchEvent(tasto(c.doc, 'keyup', { key: 'µ', code: 'KeyM', altKey: true }));
  assert.deepEqual(mac.posta.at(-1), { cosa: 'ferma', sessione: s });
  mac.dici({ sessione: s, tipo: 'testo', testo: 'Brief.', chiuso: false, finale: true });
  assert.deepEqual(c.app.mandati, ['Brief.']);
  assert.deepEqual(c.app.tasti, ['Enter'], 'la scorciatoia non arriva alla pagina');

  // il mouse sul microfono mentre ⌥M è giù: conta la scorciatoia, un invio solo
  c.campo.value = '';
  c.doc.body.dispatchEvent(tasto(c.doc, 'keydown', { key: 'µ', code: 'KeyM', altKey: true }));
  await giro();
  s = mac.posta.at(-1).sessione;
  t.dispatchEvent(eventoFinto('pointerdown', { button: 0, pointerId: 1 }));
  t.dispatchEvent(eventoFinto('pointerup', { button: 0, pointerId: 1 }));
  c.tempi.avanti(TENUTO_MS);
  assert.equal(mac.posta.at(-1).cosa, 'ascolta', 'il clic non ha fermato niente');
  mac.dici({ sessione: s, tipo: 'testo', testo: 'giro', chiuso: false, finale: false });
  c.doc.body.dispatchEvent(tasto(c.doc, 'keyup', { key: 'µ', code: 'KeyM', altKey: true }));
  mac.dici({ sessione: s, tipo: 'testo', testo: 'Giro.', chiuso: false, finale: true });
  assert.deepEqual(c.app.mandati, ['Brief.', 'Giro.']);

  // ctrl-clic (il menu contestuale del Mac) non accende; il menu aperto mentre il tasto è giù smette senza mandare
  const quante = mac.posta.length;
  t.dispatchEvent(eventoFinto('pointerdown', { button: 0, ctrlKey: true, pointerId: 1 }));
  await giro();
  assert.equal(mac.posta.length, quante, 'il ctrl-clic non chiede niente al ponte');
  c.campo.value = '';
  t.dispatchEvent(eventoFinto('pointerdown', { button: 0, pointerId: 1 }));
  await giro();
  s = mac.posta.at(-1).sessione;
  c.tempi.avanti(TENUTO_MS);
  mac.dici({ sessione: s, tipo: 'testo', testo: 'cancella tutto', chiuso: false, finale: false });
  const menu = eventoFinto('contextmenu');
  t.dispatchEvent(menu);
  assert.equal(menu.defaultPrevented, true);
  assert.deepEqual(mac.posta.at(-1), { cosa: 'ferma', sessione: s });
  t.dispatchEvent(eventoFinto('lostpointercapture', { pointerId: 1 }));
  mac.dici({ sessione: s, tipo: 'testo', testo: 'Cancella tutto.', chiuso: false, finale: true });
  assert.deepEqual(c.app.mandati, ['Brief.', 'Giro.'], 'niente parte');
  assert.equal(c.campo.value, 'Cancella tutto.');

  // con la chat non in vista (nella riserva nascosta) la scorciatoia non fa niente
  c.riserva.appendChild(c.chat);
  const prima = mac.posta.length;
  c.doc.body.dispatchEvent(tasto(c.doc, 'keydown', { key: 'µ', code: 'KeyM', altKey: true }));
  await giro();
  assert.equal(mac.posta.length, prima);
});

test('nella pagina: il permesso negato si vede sul tasto (barrato) e il clic spiega dove si ridà', async () => {
  const mac = finestraMac({ stato: { microfono: 'no', sulComputer: true }, ascolta: { ok: false, errore: 'permesso-microfono' } });
  const c = chatFinta({ finestra: mac.finestra });
  await giro();
  const t = c.tasto();
  assert.equal(t.hidden, false);
  assert.equal(t.classList.contains('negata'), true);
  assert.match(t.title, /Impostazioni di sistema › Privacy e sicurezza › Microfono/);
  assert.equal(c.scrivi.childNodes[2].hidden, true, 'sul computer: nessuna nota sul servizio');
  t.dispatchEvent(eventoFinto('click', { detail: 0 })); // da tastiera
  await giro();
  await giro();
  const riga = c.scrivi.childNodes[1];
  assert.equal(riga.hidden, false);
  assert.equal(riga.classList.contains('chat-voce-errore'), true);
  assert.match(riga.textContent, /Il Mac non dà il microfono a «Assistente AI».*Privacy e sicurezza › Microfono/);
  // scrivere nel campo toglie la frase
  c.campo.dispatchEvent(eventoFinto('input'));
  assert.equal(riga.hidden, true);
});

test('index.html e voce.css: il foglio della voce c\'è, senza indirizzi esterni né stili in linea; le classi della voce hanno le loro regole', () => {
  const html = leggi('pannello', 'pubblico', 'index.html');
  assert.match(html, /<link rel="stylesheet" href="\/stile\.css">\n<link rel="stylesheet" href="\/voce\.css">/);
  const css = leggi('pannello', 'pubblico', 'voce.css');
  assert.doesNotMatch(css, /https?:|\/\/|javascript:|@import|url\(/i);
  const js = leggi('pannello', 'pubblico', 'voce.js');
  assert.doesNotMatch(js, /https?:\/\/|fetch\(|XMLHttpRequest|localStorage|indexedDB|MediaRecorder|getUserMedia/, 'la voce non va da nessuna parte e non si registra');
  for (const classe of ['bottone-voce', 'negata', 'voce-barra', 'in-ascolto', 'chat-voce-riga', 'chat-voce-ascolto', 'chat-voce-errore', 'chat-voce-nota']) {
    assert.match(css, new RegExp(`\\.${classe}(?![A-Za-z0-9_-])`), classe);
  }
  assert.match(css, /prefers-reduced-motion/);
  // app.js: solo l'aggancio, con la funzione di Invio
  const app = leggi('pannello', 'pubblico', 'app.js');
  assert.match(app, /import \{ collegaVoce \} from '\.\/voce\.js';/);
  assert.match(app, /collegaVoce\(\{ campo: nodi\.chatTesto, invia: nodi\.chatInvia, manda: inviaMessaggio \}\);/);
});

// ───────────────────────────── il ponte nativo (Swift) ─────────────────────────────

let swiftc = '';
if (process.platform === 'darwin') {
  try {
    swiftc = execFileSync('xcrun', ['--sdk', 'macosx', '--find', 'swiftc'], { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  } catch {
    swiftc = '';
  }
}
const senzaSwift = !swiftc && 'solo su un Mac con il compilatore Swift (xcode-select --install)';

const AVVIATORE = leggi('mac', 'Avviatore.swift');
const INIZIO = AVVIATORE.indexOf('// ───────────────────────────── la voce: inizio');
const FINE = AVVIATORE.indexOf('// ───────────────────────────── la voce: fine');
const BLOCCO = AVVIATORE.slice(INIZIO, FINE);

test('il ponte nativo nel sorgente: solo la pagina dell\'assistente, sul computer quando si può, l\'audio mai su file', () => {
  assert.ok(INIZIO > 0 && FINE > INIZIO, 'il blocco della voce c\'è');
  // il gestore è uno solo, con la risposta, nel mondo della pagina; la cornice si controlla a ogni messaggio
  assert.equal((AVVIATORE.match(/addScriptMessageHandler\(/g) ?? []).length, 1);
  assert.match(AVVIATORE, /addScriptMessageHandler\(voce, contentWorld: \.page, name: "voce"\)/);
  assert.match(AVVIATORE, /guard permessa\(m\) else \{/);
  assert.match(AVVIATORE, /m\.webView === pagina && nostro\(pagina\.url\?\.absoluteString \?\? ""\) &&\s+richiestaDallAssistente\(protocollo: o\.protocol, host: o\.host, porta: o\.port, principale: m\.frameInfo\.isMainFrame, portaAssistente: portaPagina\)/);
  assert.match(AVVIATORE, /portaPagina = porta/);
  // il testo torna solo alla pagina dell'assistente, come argomento (niente codice composto con il testo dentro)
  assert.match(AVVIATORE, /guard nostro\(pagina\.url\?\.absoluteString \?\? ""\) else \{ return \}\s+pagina\.callAsyncJavaScript\("window\.dispatchEvent\(new CustomEvent\('assistente-voce', \{ detail: evento \}\)\);",\s+arguments: \["evento": evento\]/);
  assert.doesNotMatch(AVVIATORE, /evaluateJavaScript/);
  // sul computer quando il Mac lo permette: chiesto esplicitamente
  assert.match(BLOCCO, /richiesta\.requiresOnDeviceRecognition = sulComputer/);
  assert.match(BLOCCO, /let sulComputer = r\.supportsOnDeviceRecognition/);
  // l'audio solo in memoria: niente file audio, niente scritture
  assert.doesNotMatch(BLOCCO, /AVAudioFile|AVAudioRecorder|\.write\(|FileManager|createFile|URL\(fileURLWithPath/);
  // il microfono si spegne quando la pagina cambia o la finestra si chiude
  assert.match(AVVIATORE, /didStartProvisionalNavigation n: WKNavigation!\) \{ voce\.annulla\(\) \}/);
  assert.match(AVVIATORE, /func windowWillClose\(_ notifica: Notification\) \{ voce\.annulla\(\) \}/);
  // i permessi li chiede il sistema, con le due frasi dell'Info.plist; nessuna impostazione cambiata dal programma
  const costruisci = leggi('mac', 'costruisci.sh');
  assert.match(costruisci, /<key>NSMicrophoneUsageDescription<\/key><string>Per sentire quello che dici quando premi il microfono nella chat[^<]*<\/string>/);
  assert.match(costruisci, /<key>NSSpeechRecognitionUsageDescription<\/key><string>Per trasformare in testo quello che dici[^<]*<\/string>/);
  assert.doesNotMatch(AVVIATORE, /x-apple\.systempreferences|tccutil|defaults write/);
  // la voce arriva con la 0.3.1: la versione è almeno quella (anche dopo l'unione con altri rami che la alzano)
  const versione = costruisci.match(/^VERSIONE='(\d+)\.(\d+)\.(\d+)'$/m)?.slice(1).map(Number);
  assert.ok(versione, 'VERSIONE in mac/costruisci.sh');
  const [a, b, c] = versione;
  assert.ok(a > 0 || b > 3 || (b === 3 && c >= 1), `versione ${versione.join('.')} prima della 0.3.1`);
});

test('il ponte nativo si compila da solo e le sue regole tengono: a chi risponde, quali richieste accetta', { skip: senzaSwift, timeout: 300000 }, async (t) => {
  const cartella = cartellaTemporanea(t, 'jarvis-sbk-voce-');
  const prova = `import AppKit
import AVFoundation
import Speech
import WebKit

${BLOCCO}

var falliti: [String] = []
func controlla(_ vero: Bool, _ cosa: String) { if !vero { falliti.append(cosa) } }

// a chi risponde: solo la cornice principale di http://127.0.0.1 sulla porta dell'assistente
controlla(richiestaDallAssistente(protocollo: "http", host: "127.0.0.1", porta: 4985, principale: true, portaAssistente: 4985), "la pagina dell'assistente")
controlla(!richiestaDallAssistente(protocollo: "http", host: "127.0.0.1", porta: 4986, principale: true, portaAssistente: 4985), "un'altra porta")
controlla(!richiestaDallAssistente(protocollo: "http", host: "127.0.0.1", porta: 4985, principale: false, portaAssistente: 4985), "una cornice dentro la pagina")
controlla(!richiestaDallAssistente(protocollo: "https", host: "127.0.0.1", porta: 4985, principale: true, portaAssistente: 4985), "https")
controlla(!richiestaDallAssistente(protocollo: "http", host: "localhost", porta: 4985, principale: true, portaAssistente: 4985), "localhost")
controlla(!richiestaDallAssistente(protocollo: "http", host: "127.0.0.1.esempio.example", porta: 4985, principale: true, portaAssistente: 4985), "un nome che comincia come l'indirizzo")
controlla(!richiestaDallAssistente(protocollo: "file", host: "", porta: 0, principale: true, portaAssistente: 0), "una pagina nostra prima dell'accensione")
controlla(!richiestaDallAssistente(protocollo: "http", host: "127.0.0.1", porta: 0, principale: true, portaAssistente: 0), "porta non ancora nota")
controlla(!richiestaDallAssistente(protocollo: "about", host: "", porta: 0, principale: true, portaAssistente: 4985), "about:blank")

// quali richieste: le quattro, ben fatte
controlla(leggiRichiestaVoce(["cosa": "stato", "lingua": "it-IT"]) == .stato(lingua: "it-IT"), "stato")
controlla(leggiRichiestaVoce(["cosa": "stato"]) == .stato(lingua: "it-IT"), "stato senza lingua: italiano")
controlla(leggiRichiestaVoce(["cosa": "stato", "lingua": "en-US"]) == .stato(lingua: "en-US"), "stato in inglese")
controlla(leggiRichiestaVoce(["cosa": "ascolta", "lingua": "it", "sessione": 3]) == .ascolta(lingua: "it", sessione: 3), "ascolta")
controlla(leggiRichiestaVoce(["cosa": "ascolta", "lingua": "../../etc", "sessione": 3]) == .ascolta(lingua: "it-IT", sessione: 3), "lingua strana: italiano")
controlla(leggiRichiestaVoce(["cosa": "ascolta", "lingua": "it-IT; x", "sessione": 3]) == .ascolta(lingua: "it-IT", sessione: 3), "lingua con altro: italiano")
controlla(leggiRichiestaVoce(["cosa": "ascolta", "lingua": 5, "sessione": 3]) == .ascolta(lingua: "it-IT", sessione: 3), "lingua non testo: italiano")
controlla(leggiRichiestaVoce(["cosa": "ferma", "sessione": 3]) == .ferma(sessione: 3), "ferma")
controlla(leggiRichiestaVoce(["cosa": "annulla", "sessione": 1_000_000_000]) == .annulla(sessione: 1_000_000_000), "annulla")
for storta: [String: Any] in [["cosa": "ascolta"], ["cosa": "ascolta", "sessione": 0], ["cosa": "ascolta", "sessione": -1], ["cosa": "ascolta", "sessione": 1.5],
                               ["cosa": "ascolta", "sessione": true], ["cosa": "ascolta", "sessione": "3"], ["cosa": "ferma", "sessione": 1e12], ["cosa": "annulla"]] {
  controlla(leggiRichiestaVoce(storta) == nil, "sessione storta: \\(storta)")
}
for altra: Any in [["cosa": "leggi", "file": "/etc/passwd"], ["cosa": "esegui"], ["cosa": "apri"], ["cosa": 5], "ascolta", [1, 2], [String: Any]()] {
  controlla(leggiRichiestaVoce(altra) == nil, "richiesta non prevista: \\(altra)")
}

// gli errori del riconoscimento, detti alla pagina
controlla(erroreDellaVoce(dominio: "kAFAssistantErrorDomain", codice: 1110) == "niente", "niente parlato")
controlla(erroreDellaVoce(dominio: "kLSRErrorDomain", codice: 201) == "spento", "dettatura spenta")
controlla(erroreDellaVoce(dominio: "kAFAssistantErrorDomain", codice: 1101) == "riconoscimento", "un altro errore")

// il ponte si crea senza chiedere niente al sistema
_ = PonteVoce(permessa: { _ in false }, rimanda: { _ in })

if falliti.isEmpty { print("tutto bene") } else { print(falliti.joined(separator: "\\n")); exit(1) }
`;
  const sorgente = path.join(cartella, 'main.swift');
  fs.writeFileSync(sorgente, prova);
  const eseguibile = path.join(cartella, 'prova-voce');
  await eseguiFile('xcrun', ['--sdk', 'macosx', 'swiftc', '-o', eseguibile, sorgente], { timeout: 240000 });
  const { stdout } = await eseguiFile(eseguibile, [], { timeout: 30000 });
  assert.equal(stdout.trim(), 'tutto bene');
});

test('l\'avviatore intero si compila, normale e di prova, con il ponte della voce', { skip: senzaSwift, timeout: 300000 }, async (t) => {
  // come in mac/costruisci.sh: Avviatore.swift è il programma (main.swift), gli altri file Swift di mac/ gli stanno accanto
  const cartella = cartellaTemporanea(t);
  fs.copyFileSync(path.join(RADICE, 'mac', 'Avviatore.swift'), path.join(cartella, 'main.swift'));
  const altri = fs.readdirSync(path.join(RADICE, 'mac')).filter((f) => f.endsWith('.swift') && f !== 'Avviatore.swift');
  assert.ok(altri.includes('Barra.swift'), 'la barra rapida si compila con l\'avviatore');
  for (const f of altri) fs.copyFileSync(path.join(RADICE, 'mac', f), path.join(cartella, f));
  const sorgenti = ['main.swift', ...altri].map((f) => path.join(cartella, f));
  for (const opzioni of [[], ['-D', 'PROVA']]) {
    const { stderr } = await eseguiFile('xcrun', ['--sdk', 'macosx', 'swiftc', '-typecheck', '-target', 'arm64-apple-macos13.5', ...opzioni, ...sorgenti], { timeout: 240000 });
    assert.doesNotMatch(stderr, /error:/, opzioni.join(' '));
  }
});
