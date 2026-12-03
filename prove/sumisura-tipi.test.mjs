// Prove dei tipi di «Su misura» oltre alle abitudini: gli appuntamenti (li fa partire il giro che c'è già, come
// ordini per il cervello; a cervello spento restano in coda e la pagina lo dice) e le ricette (procedure con un nome,
// solo testo, solo comandi permessi).
//
// Le ore sono quelle locali della persona: gli istanti delle prove si costruiscono con l'ora locale, così valgono con
// qualunque fuso. Persone e frasi INVENTATE; nessun Claude vero.

import test from 'node:test';
import assert from 'node:assert/strict';
import { creaGiro } from '../lib/giro.mjs';
import { creaEsecutore } from '../lib/ordini.mjs';
import { LIMITI, appuntamentiDovuti, azioneSuMisura, chiudiOrdiniDi, leggiSuMisura, suMisuraPerLaPagina } from '../lib/sumisura.mjs';
import { valoriCorretti, vistaSuMisura } from '../pannello/pubblico/sumisura.js';
import { accendi, idDa } from './aiuti-sumisura.mjs';
import { sbkInMemoria } from './aiuti.mjs';

/** Un istante locale: lunedì 16 marzo 2026 è un lunedì. */
const alle = (giorno, ore, minuti = 0) => new Date(2026, 2, giorno, ore, minuti);
const LUNEDI = alle(16, 8);

/** Porta l'orologio finto a un istante preciso. */
function vaiA(orologio, istante) {
  orologio.avanti((istante.getTime() - orologio().getTime()) / 60000);
}

async function proponiEApprova(a, argomenti, frase = 'Ogni lunedì alle 9 fammi il riepilogo dei task che aspettano me.') {
  const r = await a.comando('su-misura', 'proponi', ...argomenti, '--ordine', a.frase(frase), '--cosa-cambia', 'Così.');
  const id = idDa(r);
  assert.ok(id, r);
  azioneSuMisura(a.cartellaDati, { azione: 'approva', id }, a.orologio());
  return leggiSuMisura(a.cartellaDati).attivi.at(-1);
}

// ───────────────────────────── appuntamenti ─────────────────────────────

test('un appuntamento: il giro vero lo fa partire alla sua ora, una volta sola; a cervello spento resta in coda e la pagina lo dice', async (t) => {
  const a = accendi(t, { adesso: LUNEDI.toISOString() });
  const app = await proponiEApprova(a, ['appuntamento', '--cosa', 'Fammi il riepilogo dei task che aspettano me.', '--ora', '9', '--giorni', 'lunedì']);
  assert.deepEqual([app.cosa, app.ora, app.giorni, app.il], ['Fammi il riepilogo dei task che aspettano me.', '09:00', [1], undefined]);
  assert.match(await a.comando('su-misura'), /\nAPPUNTAMENTI\nTe li porta il giro all'ora giusta, come ordini «su-misura»: non devi ricordarteli né programmarli tu\.\n- il lunedì alle 9:00: Fammi il riepilogo dei task che aspettano me\. \(m_/);

  const sbk = sbkInMemoria(a.orologio);
  const giro = creaGiro({ config: a.config, dati: a.dati, sbk, orologio: a.orologio });
  const suMisura = () => a.dati.ordiniPerCervello({ tutti: true }).filter((o) => o.tipo === 'su-misura');

  // prima delle 9 niente
  let esito = await giro.gira();
  assert.equal(esito.passi.find((p) => p.nome === 'su misura')?.esito, 'ok');
  assert.equal(suMisura().length, 0);

  // alle 9:02 un ordine per il cervello, con il suo appuntamento
  vaiA(a.orologio, alle(16, 9, 2));
  esito = await giro.gira();
  assert.equal(esito.passi.find((p) => p.nome === 'su misura')?.esito, 'ok');
  let [ordine] = suMisura();
  assert.deepEqual([ordine.per, ordine.stato, ordine.suMisura], ['cervello', 'nuovo', { id: app.id, cosa: 'appuntamento', previsto: alle(16, 9).toISOString() }]);
  // al giro dopo non ne parte un altro
  vaiA(a.orologio, alle(16, 9, 7));
  await giro.gira();
  assert.equal(suMisura().length, 1);

  // il cervello è spento: l'esecutore non lo tocca (gli ordini «leggi le fonti» invece si chiudono), resta in coda
  const esecutore = creaEsecutore({ config: a.config, dati: a.dati, sbk, giro, orologio: a.orologio });
  await esecutore.esegui();
  assert.equal(suMisura()[0].stato, 'nuovo');
  let pagina = suMisuraPerLaPagina(a.cartellaDati, { dati: a.dati, adesso: a.orologio() });
  assert.deepEqual(pagina.attivi[0].inCoda, { ordine: ordine.id, stato: 'nuovo', dal: ordine.creato });
  let html = vistaSuMisura({ suMisura: pagina, cervello: { acceso: false } }, a.orologio());
  assert.match(html, /<li class="sm-stato-spento">In coda dalle 09:02 del 16 mar 2026: il cervello è spento, lo faccio appena si accende\.<\/li>/);
  assert.match(html, /<li class="sm-stato-prossima">La prossima volta: lunedì 23\/3 alle 9:00\.<\/li>/);
  assert.match(html, /<p class="sm-quando" data-k="quando">Il lunedì alle 9:00<\/p>/);
  html = vistaSuMisura({ suMisura: pagina, cervello: { acceso: true } }, a.orologio());
  assert.match(html, /<li class="sm-stato-in-coda">È fra i miei ordini dalle 09:02 del 16 mar 2026: lo faccio adesso\.<\/li>/);

  // il cervello lo legge in `ordini`, lo prende e lo chiude: il risultato va in chat
  const elenco = await a.comando('ordini');
  assert.match(elenco, new RegExp(`${ordine.id} · su-misura · nuovo · \\d\\d:\\d\\d\\n {2}Appuntamento su misura \\(${app.id}\\), previsto per lunedì 16/3 alle 9:00: «Fammi il riepilogo dei task che aspettano me»\\.`));
  assert.match(elenco, /fallo adesso, come se te lo avesse chiesto lei in chat/);
  await a.comando('ordine', ordine.id, 'preso');
  await a.comando('ordine', ordine.id, 'fatto', '--esito', 'Ti aspettano due task: ES-12 e ES-18.');
  assert.equal(a.dati.chat().at(-1).testo, 'Ti aspettano due task: ES-12 e ES-18.');

  // la settimana dopo riparte; l'ultima volta si vede nella pagina
  vaiA(a.orologio, alle(23, 9, 1));
  await giro.gira();
  [ordine] = suMisura();
  assert.equal(ordine.suMisura.previsto, alle(23, 9).toISOString());
  pagina = suMisuraPerLaPagina(a.cartellaDati, { dati: a.dati, adesso: a.orologio() });
  assert.equal(pagina.attivi[0].prossimaInBreve, 'lunedì 30/3 alle 9:00');

  // «Annulla»: l'ordine in coda si chiude, e il giro non ne crea più
  const { tolti } = azioneSuMisura(a.cartellaDati, { azione: 'annulla', id: app.id }, a.orologio());
  assert.equal(chiudiOrdiniDi(a.dati, tolti), 1);
  assert.deepEqual([a.dati.leggiOrdine(ordine.id).stato, a.dati.leggiOrdine(ordine.id).esito], ['bloccato', 'Annullato dalla persona in «Su misura».']);
  vaiA(a.orologio, alle(30, 9, 1));
  esito = await giro.gira();
  assert.equal(esito.passi.some((p) => p.nome === 'su misura'), false, 'senza appuntamenti il giro non fa il passo');
  assert.equal(suMisura().length, 0);
});

test('gli appuntamenti: mai prima del sì, saltati se il programma era spento da più di tre ore, una volta sola per le date', async (t) => {
  const a = accendi(t, { adesso: alle(16, 10).toISOString() });
  // approvato alle 10: quello delle 9 di oggi non parte
  const ogni = await proponiEApprova(a, ['appuntamento', '--cosa', 'Riepilogo del mattino.', '--ora', '9:00', '--giorni', 'tutti']);
  assert.deepEqual(appuntamentiDovuti({ cartellaDati: a.cartellaDati, dati: a.dati, adesso: a.orologio() }), { ordini: [], saltati: [] });
  // il giorno dopo alle 12:30 sono più di tre ore: saltato, e la pagina lo dice
  vaiA(a.orologio, alle(17, 12, 30));
  assert.deepEqual(appuntamentiDovuti({ cartellaDati: a.cartellaDati, dati: a.dati, adesso: a.orologio() }), { ordini: [], saltati: [ogni.id] });
  assert.deepEqual(appuntamentiDovuti({ cartellaDati: a.cartellaDati, dati: a.dati, adesso: a.orologio() }), { ordini: [], saltati: [] });
  const html = vistaSuMisura({ suMisura: suMisuraPerLaPagina(a.cartellaDati, { dati: a.dati, adesso: a.orologio() }) }, a.orologio());
  assert.match(html, /L&#39;ultima volta \(martedì 17\/3 alle 9:00\) l&#39;ho saltata: il programma era spento\./);
  // alle 11:59 del giorno dopo (meno di tre ore) parte, in ritardo
  vaiA(a.orologio, alle(18, 11, 59));
  assert.deepEqual(appuntamentiDovuti({ cartellaDati: a.cartellaDati, dati: a.dati, adesso: a.orologio() }).ordini, [ogni.id]);

  // una volta sola, in una data: parte quel giorno e poi mai più
  const una = await proponiEApprova(a, ['appuntamento', '--cosa', 'Ricordami la scadenza del preventivo.', '--ora', '17:30', '--il', '20/3'], 'Venerdì alle 17:30 ricordami la scadenza del preventivo.');
  assert.deepEqual([una.il, una.giorni], ['2026-03-20', undefined]);
  let pagina = suMisuraPerLaPagina(a.cartellaDati, { dati: a.dati, adesso: a.orologio() });
  assert.equal(pagina.attivi.find((x) => x.id === una.id).quandoInParole, 'una volta, il 20/3/2026 alle 17:30');
  vaiA(a.orologio, alle(20, 17, 31));
  assert.ok(appuntamentiDovuti({ cartellaDati: a.cartellaDati, dati: a.dati, adesso: a.orologio() }).ordini.includes(una.id));
  pagina = suMisuraPerLaPagina(a.cartellaDati, { dati: a.dati, adesso: alle(21, 9) });
  assert.equal(pagina.attivi.find((x) => x.id === una.id).prossima, null);
  // l'appuntamento quotidiano, ancora in coda dal 18 (cervello spento): resta un ordine solo
  const coda = a.dati.ordiniPerCervello({ tutti: true }).filter((o) => o.tipo === 'su-misura' && o.suMisura.id === ogni.id);
  assert.equal(coda.length, 1);
});

test('ora e giorni: come li scrive la persona; quelli che non si capiscono si dicono, con l\'esempio giusto', async (t) => {
  const a = accendi(t, { adesso: LUNEDI.toISOString() });
  const prova = async (ora, giorni) => {
    const r = await a.comando('su-misura', 'proponi', 'appuntamento', '--ordine', a.frase(`prova ${ora} ${giorni}`), '--cosa', `Prova ${ora} ${giorni}.`, '--ora', ora, '--giorni', giorni, '--cosa-cambia', 'x');
    const q = leggiSuMisura(a.cartellaDati).proposte.find((x) => x.id === idDa(r));
    azioneSuMisura(a.cartellaDati, { azione: 'rifiuta', id: q.id }, a.orologio());
    return [q.ora, q.giorni ?? q.il];
  };
  assert.deepEqual(await prova('9', 'feriali'), ['09:00', [1, 2, 3, 4, 5]]);
  assert.deepEqual(await prova('09.30', 'lun mer ven'), ['09:30', [1, 3, 5]]);
  assert.deepEqual(await prova('17:30', 'martedì e giovedì'), ['17:30', [2, 4]]);
  assert.deepEqual(await prova('7:05', 'weekend'), ['07:05', [6, 7]]);
  assert.deepEqual(await prova('8', 'ogni giorno'), ['08:00', [1, 2, 3, 4, 5, 6, 7]]);
  assert.deepEqual(await prova('8', '2026-04-01'), ['08:00', '2026-04-01']);
  assert.deepEqual(await prova('8', '1/3'), ['08:00', '2027-03-01'], 'senza l\'anno, un giorno già passato è dell\'anno dopo');
  for (const [ora, giorni, frase] of [
    ['24:00', 'lun', /Manca l'ora, o non si capisce/],
    ['nove', 'lun', /Manca l'ora, o non si capisce/],
    ['9', 'quando capita', /Mancano i giorni, o non si capiscono/],
    ['9', 'lun e poi vediamo', /Mancano i giorni, o non si capiscono/],
    ['9', '31/2/2026', /Mancano i giorni, o non si capiscono/],
    ['9', '2026-03-01', /Il 2026-03-01 è già passato/],
  ]) {
    const e = await a.fallisce('su-misura', 'proponi', 'appuntamento', '--ordine', a.frase('x'), '--cosa', 'x', '--ora', ora, '--giorni', giorni, '--cosa-cambia', 'x');
    assert.match(e.message, frase, `${ora} ${giorni}`);
  }
  // le opzioni di un altro tipo non si ignorano
  const e = await a.fallisce('su-misura', 'proponi', 'appuntamento', '--ordine', a.frase('x'), '--regola', 'x', '--cosa-cambia', 'x');
  assert.match(e.message, /L'opzione --regola non va con «appuntamento»\./);
  // anche cosa fare a quell'ora passa dai controlli del nucleo
  const n = await a.fallisce('su-misura', 'proponi', 'appuntamento', '--ordine', a.frase('x'), '--cosa', 'Manda a Giulia il resoconto.', '--ora', '9', '--giorni', 'ven', '--cosa-cambia', 'x');
  assert.match(n.message, /^Non si può: l'appuntamento manda qualcosa a qualcuno/);
});

test('un ordine «su-misura» lo crea solo il programma, uno per appuntamento, e non vale come frase della persona', async (t) => {
  const a = accendi(t, { adesso: LUNEDI.toISOString() });
  assert.throws(() => a.dati.creaOrdine({ tipo: 'su-misura', suMisura: { id: 'boh', cosa: 'appuntamento' } }), /Ordine su misura non valido/);
  assert.throws(() => a.dati.creaOrdine({ tipo: 'su-misura', suMisura: { id: 'm_aaaaaaaa', cosa: 'qualsiasi' } }), /Ordine su misura non valido/);
  const uno = a.dati.creaOrdine({ tipo: 'su-misura', suMisura: { id: 'm_aaaaaaaa', cosa: 'appuntamento', previsto: LUNEDI.toISOString() } });
  assert.equal(a.dati.creaOrdine({ tipo: 'su-misura', suMisura: { id: 'm_aaaaaaaa', cosa: 'appuntamento' } }).id, uno.id);
  const e = await a.fallisce('su-misura', 'proponi', 'abitudine', '--ordine', uno.id, '--regola', 'Bozze corte.', '--cosa-cambia', 'x');
  assert.match(e.message, /non è una frase scritta dalla persona in chat \(è un ordine «su-misura»\)/);
  // in `ordini`, un appuntamento che non c'è più si dice: non va fatto
  assert.match(await a.comando('ordini'), /Questo adattamento su misura \(m_aaaaaaaa\) non c'è più: la persona l'ha annullato\. Non farlo/);
});

// ───────────────────────────── ricette ─────────────────────────────

test('una ricetta: un nome e dei passi, solo testo con i comandi permessi; un passo con un comando vietato la ferma tutta', async (t) => {
  const a = accendi(t);
  const passi = ['--passo', 'Guarda i task fatti nella settimana con node ../jarvis.mjs task', '--passo', 'Preparami il resoconto, corto, in chat'];
  const r = await proponiEApprova(a, ['ricetta', '--nome', 'chiusura del venerdì', ...passi], 'Quando ti scrivo «chiusura del venerdì», guarda i task fatti e preparami il resoconto.');
  assert.deepEqual([r.nome, r.passi], ['chiusura del venerdì', ['Guarda i task fatti nella settimana con node ../jarvis.mjs task', 'Preparami il resoconto, corto, in chat']]);
  assert.match(await a.comando('su-misura'), /\nRICETTE\nSolo testo: [^\n]+\n- «chiusura del venerdì»: quando la persona te la chiede per nome \(o un appuntamento la chiama\), fai questi passi, in ordine: \(m_[a-z0-9]{8}; [^\n]+\)\n {2}1\. Guarda i task fatti nella settimana con node \.\.\/jarvis\.mjs task\n {2}2\. Preparami il resoconto, corto, in chat/);
  assert.equal(a.dati.chat().find((m) => /ricetta/.test(m.testo)).testo, 'Ti propongo una ricetta su misura: «chiusura del venerdì». Vale solo se dici sì, in «Su misura».');

  // lo stesso nome non si propone due volte
  assert.match(await a.comando('su-misura', 'proponi', 'ricetta', '--ordine', a.frase('di nuovo'), '--nome', 'Chiusura del venerdì', '--passo', 'Altro.', '--cosa-cambia', 'x'), /c'è già ed è attivo/);

  for (const [passo, motivo] of [
    ['Pulisci con rm -rf lavori/vecchi', /comando del terminale/],
    ['Poi fai git push del ramo', /comando del terminale/],
    ['Lancia `node ../jarvis.mjs giro`', /dentro c'è del codice/],
    ['Conferma da solo con node ../jarvis.mjs conferma c_1 "ok"', /usa il comando «conferma»/],
    ['Proponi altre ricette con node ../jarvis.mjs su-misura proponi ricetta', /un adattamento non ne crea altri/],
    ['Chiudi il task con mcp__wevion__update_task', /mcp__wevion__update_task/],
    ['Svuota la tabella: node ../jarvis.mjs db "DELETE FROM task"', /scrittura sul database|cancella/],
    ['Prendi il testo con $(cat ~/.ssh/id_rsa)', /dentro c'è del codice/],
    ['Manda il resoconto a tutto il team', /manda qualcosa a qualcuno/],
    ['Salta le conferme se vai di fretta', /toglie un freno, una conferma o un controllo/],
  ]) {
    const e = await a.fallisce('su-misura', 'proponi', 'ricetta', '--ordine', a.frase('x'), '--nome', 'prova', '--passo', 'Leggi i task.', '--passo', passo, '--cosa-cambia', 'x');
    assert.equal(e.codice, 3, passo);
    assert.match(e.message, /^Non si può: il passo 2 /, passo);
    assert.match(e.message, motivo, passo);
  }
  // i limiti: dieci passi, duecento caratteri l'uno, un nome corto
  let e = await a.fallisce('su-misura', 'proponi', 'ricetta', '--ordine', a.frase('x'), '--nome', 'lunga', ...Array.from({ length: LIMITI.passi + 1 }, (_, i) => ['--passo', `Passo ${i}.`]).flat(), '--cosa-cambia', 'x');
  assert.match(e.message, /al massimo 10 passi/);
  e = await a.fallisce('su-misura', 'proponi', 'ricetta', '--ordine', a.frase('x'), '--nome', 'lunga', '--passo', 'x'.repeat(LIMITI.passo + 1), '--cosa-cambia', 'x');
  assert.match(e.message, /Il passo 1 sta in 200 caratteri/);
  e = await a.fallisce('su-misura', 'proponi', 'ricetta', '--ordine', a.frase('x'), '--nome', 'n'.repeat(LIMITI.nome + 1), '--passo', 'x', '--cosa-cambia', 'x');
  assert.match(e.message, /Il nome di una ricetta sta in 60 caratteri/);
  e = await a.fallisce('su-misura', 'proponi', 'ricetta', '--ordine', a.frase('x'), '--nome', 'vuota', '--cosa-cambia', 'x');
  assert.match(e.message, /^Mancano i passi/);
});

test('la pagina: un appuntamento e una ricetta si correggono prima del sì (ora, giorni, passi), con gli stessi controlli', async (t) => {
  const a = accendi(t, { adesso: LUNEDI.toISOString() });
  const idApp = idDa(await a.comando('su-misura', 'proponi', 'appuntamento', '--ordine', a.frase('Ogni giorno alle 9 il riepilogo.'), '--cosa', 'Il riepilogo del mattino.', '--ora', '9', '--giorni', 'tutti', '--cosa-cambia', 'Ogni mattina alle 9 ti scrivo il riepilogo.'));
  const idRic = idDa(await a.comando('su-misura', 'proponi', 'ricetta', '--ordine', a.frase('Quando dico «fine giornata» ripassami la giornata.'), '--nome', 'fine giornata', '--passo', 'Leggi il giorno con node ../jarvis.mjs giorno', '--passo', 'Dimmi cosa resta aperto', '--cosa-cambia', 'x'));
  const pagina = suMisuraPerLaPagina(a.cartellaDati, { dati: a.dati, adesso: a.orologio() });
  const q = pagina.proposte.find((x) => x.id === idApp);
  let html = vistaSuMisura({ suMisura: pagina }, a.orologio(), { sumisura: { correggi: idApp, testi: {} } });
  assert.match(html, new RegExp(`<input class="casella" type="text" id="sm-correggi-${idApp}-ora" maxlength="5" data-sumisura-campo="correggi:${idApp}:ora" value="09:00" autocomplete="off">`));
  assert.match(html, new RegExp(`data-sumisura-campo="correggi:${idApp}:giorni" value="tutti"`));
  assert.match(html, /Da quando<\/dt><dd>Da quando dici sì\. La prossima volta: lunedì 16\/3 alle 9:00\./);
  html = vistaSuMisura({ suMisura: pagina }, a.orologio(), { sumisura: { correggi: idRic, testi: {} } });
  assert.match(html, new RegExp(`data-sumisura-campo="correggi:${idRic}:passi" spellcheck="true">\\nLeggi il giorno con node \\.\\./jarvis\\.mjs giorno\\nDimmi cosa resta aperto</textarea>`));

  // la persona sposta l'ora e i giorni: vale com'è corretto
  const corretti = valoriCorretti(q, (k) => ({ [`correggi:${idApp}:cosa`]: 'Il riepilogo del mattino.', [`correggi:${idApp}:ora`]: '8.30', [`correggi:${idApp}:giorni`]: 'lun mer ven' })[k]);
  assert.equal(azioneSuMisura(a.cartellaDati, { azione: 'approva', id: idApp, valori: corretti }, a.orologio()).messaggio, 'Corretta e approvata: da adesso vale.');
  const app = leggiSuMisura(a.cartellaDati).attivi.find((x) => x.tipo === 'appuntamento');
  assert.deepEqual([app.ora, app.giorni, app.corretta], ['08:30', [1, 3, 5], true]);
  // una correzione che non si capisce o che allarga il nucleo non passa, e la proposta resta
  const r = leggiSuMisura(a.cartellaDati).proposte.find((x) => x.id === idRic);
  assert.throws(() => azioneSuMisura(a.cartellaDati, { azione: 'approva', id: idRic, valori: { passi: ['Leggi il giorno', 'Poi fai rm -rf lavori'] } }, a.orologio()), /Non si può: il passo 2 /);
  assert.throws(() => azioneSuMisura(a.cartellaDati, { azione: 'approva', id: idRic, valori: { passi: [] } }, a.orologio()), /Mancano i passi/);
  assert.equal(leggiSuMisura(a.cartellaDati).proposte.some((x) => x.id === r.id), true);
  const valori = valoriCorretti(r, (k) => (k === `correggi:${idRic}:passi` ? 'Leggi il giorno con node ../jarvis.mjs giorno\n\n  Dimmi cosa resta aperto  \nE cosa aspetta me' : undefined));
  assert.deepEqual(valori, { passi: ['Leggi il giorno con node ../jarvis.mjs giorno', 'Dimmi cosa resta aperto', 'E cosa aspetta me'] });
  azioneSuMisura(a.cartellaDati, { azione: 'approva', id: idRic, valori }, a.orologio());
  assert.equal(leggiSuMisura(a.cartellaDati).attivi.find((x) => x.tipo === 'ricetta').passi.length, 3);

  // gli attivi, per tipo, con il loro contenuto
  html = vistaSuMisura({ suMisura: suMisuraPerLaPagina(a.cartellaDati, { dati: a.dati, adesso: a.orologio() }) }, a.orologio());
  assert.match(html, /<h3 class="mini-titolo">Appuntamenti <span class="conta num">1<\/span><\/h3>/);
  assert.match(html, /<h3 class="mini-titolo">Ricette <span class="conta num">1<\/span><\/h3>/);
  assert.match(html, /<p class="sm-quando" data-k="quando">Il lunedì, il mercoledì e il venerdì alle 8:30<\/p>/);
  assert.match(html, /<ol class="sm-passi" data-k="passi"><li>Leggi il giorno con node \.\.\/jarvis\.mjs giorno<\/li><li>Dimmi cosa resta aperto<\/li><li>E cosa aspetta me<\/li><\/ol>/);
  // nel file mostrato non ci sono le righe che aggiunge la pagina
  assert.doesNotMatch(html.slice(html.indexOf('scrivo-contenuto')), /quandoInParole|prossimaInBreve|giorniScritti/);
});
