// Prove dell'avviso «il cervello è fermo»: quando un ordine per lui resta nuovo senza attesa, e perché (limite d'uso,
// login, errore dell'API) dal gancio `StopFailure`. Nessuna prova avvia una sessione vera: il gancio si lancia a mano
// con lo stesso ingresso che gli manderebbe Claude Code.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { normalizzaConfig, RADICE } from '../lib/config.mjs';
import { apriDati } from '../lib/dati.mjs';
import { giudica, zone } from '../lib/freno.mjs';
import { controllaSveglia, diagnosiCervello, erroreDaGancio, leggiErroreCervello, leggiSveglia, leggiVita, oraDiRitorno, quandoTorna, segnaVita } from '../lib/sveglia.mjs';
import { componiTutto } from '../pannello/server.mjs';
import { barra } from '../pannello/pubblico/viste.js';
import { cartellaTemporanea, configDiProva } from './aiuti.mjs';

const locale = (anno, mese, giorno, ore, minuti = 0) => new Date(anno, mese - 1, giorno, ore, minuti, 0, 0);

test('quando torna il limite, dal messaggio di Claude Code (ora di questo computer)', () => {
  const mezzogiorno = locale(2026, 11, 27, 12, 0); // venerdì
  assert.equal(oraDiRitorno('You\'ve hit your session limit · resets 3:45pm', mezzogiorno), locale(2026, 11, 27, 15, 45).toISOString());
  assert.equal(oraDiRitorno('You\'ve hit your limit · resets 2pm', locale(2026, 11, 27, 15, 0)), locale(2026, 11, 28, 14, 0).toISOString(), 'già passata: domani');
  assert.equal(oraDiRitorno('You\'ve hit your weekly limit · resets Mon 12:00am', mezzogiorno), locale(2026, 11, 30, 0, 0).toISOString());
  assert.equal(oraDiRitorno('resets 14:00', mezzogiorno), locale(2026, 11, 27, 14, 0).toISOString());
  assert.equal(oraDiRitorno('Claude AI usage limit reached|1764248400', mezzogiorno), new Date(1764248400 * 1000).toISOString());
  for (const strano of ['API Error: Rate limit reached', 'resets 13pm', 'resets 25:00', '', null, 42]) assert.equal(oraDiRitorno(strano, mezzogiorno), null, String(strano));
});

test('il gancio degli errori tiene solo il tipo, il dettaglio e la riga dell\'errore: niente della conversazione', () => {
  const adesso = locale(2026, 11, 27, 11, 47);
  const limite = erroreDaGancio({ hook_event_name: 'StopFailure', session_id: 'x', transcript_path: '/da/non/tenere.jsonl', error: 'rate_limit', error_details: '429 Too Many Requests', last_assistant_message: 'You\'ve hit your session limit · resets 2pm' }, adesso);
  assert.deepEqual(limite, { quando: adesso.toISOString(), errore: 'rate_limit', dettaglio: '429 Too Many Requests', messaggio: 'You\'ve hit your session limit · resets 2pm', torna: locale(2026, 11, 27, 14, 0).toISOString() });
  // un ultimo messaggio che non è un errore (una risposta del cervello) non si tiene
  assert.equal(erroreDaGancio({ hook_event_name: 'StopFailure', error: 'server_error', last_assistant_message: 'Ecco la bozza per Giulia Conti: ciao Giulia, ti scrivo per…' }, adesso).messaggio, null);
  assert.equal(erroreDaGancio({ hook_event_name: 'StopFailure', error: 'qualcosa-di-nuovo' }, adesso).errore, 'unknown');
  assert.equal(erroreDaGancio({ hook_event_name: 'Stop' }, adesso), null);
  assert.equal(erroreDaGancio('non un oggetto', adesso), null);
  assert.equal(erroreDaGancio({ hook_event_name: 'StopFailure', error: 'rate_limit', error_details: 'x'.repeat(500) }, adesso).dettaglio.length, 120);
});

test('il gancio vero, lanciato come lo lancerebbe Claude Code: scrive per il pannello e non disturba mai', (t) => {
  const cartella = cartellaTemporanea(t);
  const file = path.join(cartella, 'config.json');
  fs.writeFileSync(file, JSON.stringify({ cartellaDati: path.join(cartella, 'dati'), sbk: { finto: true, comando: ['node', 'x.mjs'], cartellaDati: path.join(cartella, 'sbk') } }));
  const gancio = path.join(RADICE, 'cervello', 'ganci', 'errore.mjs');
  const lancia = (ingresso) => spawnSync(process.execPath, [gancio], { input: ingresso, encoding: 'utf8', env: { ...process.env, JARVIS_SBK_CONFIG: file }, cwd: path.join(RADICE, 'cervello') });
  const fatto = lancia(JSON.stringify({ hook_event_name: 'StopFailure', error: 'rate_limit', last_assistant_message: 'You\'ve hit your session limit · resets 2pm' }));
  assert.deepEqual([fatto.status, fatto.stdout, fatto.stderr], [0, '', '']);
  const dati = apriDati(path.join(cartella, 'dati'));
  assert.equal(leggiErroreCervello(dati).errore, 'rate_limit');
  // un ingresso rotto: esce zitto, senza scrivere niente di nuovo
  fs.rmSync(path.join(dati.cartella, 'cervello-errore.json'));
  assert.deepEqual([lancia('non è json').status, lancia('').status], [0, 0]);
  assert.equal(leggiErroreCervello(dati), null);
  // ed è registrato fra i ganci del cervello, su StopFailure
  const impostazioni = JSON.parse(fs.readFileSync(path.join(RADICE, 'cervello', '.claude', 'settings.json'), 'utf8'));
  assert.deepEqual(impostazioni.hooks.StopFailure[0].hooks[0].args, ['${CLAUDE_PROJECT_DIR}/ganci/errore.mjs']);

  // il gancio del freno lascia il segno di vita a ogni strumento: solo l'ora
  assert.equal(leggiVita(dati), null);
  const freno = spawnSync(process.execPath, [path.join(RADICE, 'cervello', 'ganci', 'freno.mjs')], {
    input: JSON.stringify({ hook_event_name: 'PreToolUse', cwd: path.join(RADICE, 'cervello'), tool_name: 'Read', tool_input: { file_path: path.join(RADICE, 'cervello', 'CLAUDE.md') } }),
    encoding: 'utf8', env: { ...process.env, JARVIS_SBK_CONFIG: file },
  });
  assert.equal(freno.status, 0);
  assert.ok(leggiVita(dati));
  assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(path.join(dati.cartella, 'cervello-vivo.json'), 'utf8'))), ['quando']);
});

test('quando il cervello è fermo: dai segni di vita, dagli ordini che aspettano e dall\'errore scritto dal gancio', () => {
  const adesso = new Date('2026-11-27T11:10:00Z');
  const fa = (minuti) => new Date(adesso.getTime() - minuti * 60000).toISOString();
  const stato = { acceso: true, dal: fa(60) };
  const nuovo = (minuti) => ({ id: `o${minuti}`, tipo: 'fonti', stato: 'nuovo', creato: fa(minuti) });
  const preso = (minuti, ultimo = minuti) => ({ stato: 'preso', creato: fa(minuti + 1), preso: fa(minuti), risposte: ultimo !== minuti ? [{ quando: fa(ultimo), testo: 'leggo' }] : [] });
  const diagnosi = (cosa) => diagnosiCervello({ stato, inAttesa: false, ordini: [], errore: null, vivo: null, adesso, ...cosa });

  // tutto normale: spento, in attesa, niente ordini, ordine appena arrivato
  assert.equal(diagnosi({ stato: { acceso: false, dal: null }, ordini: [nuovo(30)] }), null);
  assert.equal(diagnosi({ inAttesa: true, ordini: [nuovo(30)] }), null);
  assert.equal(diagnosi({}), null);
  assert.equal(diagnosi({ ordini: [nuovo(2)] }), null);
  // lavora: l'ultimo strumento che ha usato è di un minuto fa (fra un ordine e l'altro, o un ordine lungo senza passi)
  assert.equal(diagnosi({ ordini: [nuovo(10)], vivo: fa(1) }), null);
  assert.equal(diagnosi({ ordini: [preso(30)], vivo: fa(2) }), null);
  // appena acceso: l'ordine arrivato prima conta da quando la sessione si è accesa
  assert.equal(diagnosi({ stato: { acceso: true, dal: fa(2) }, ordini: [nuovo(40)] }), null);

  // fermo, e non si sa perché: un ordine aspetta, nessun segno di vita
  const senza = diagnosi({ ordini: [nuovo(23)], vivo: fa(25) });
  assert.equal(senza.motivo, 'senza-attesa');
  assert.match(senza.testo, /^Il cervello non prende gli ordini: 1 ordine aspetta da 23 minuti e non è in attesa\. .*\/comandi/);
  assert.equal(senza.breve, 'cervello fermo · non prende gli ordini');
  // fermo a metà: un ordine in mano e nessun segno di vita da più di venti minuti
  const aMeta = diagnosi({ ordini: [preso(40, 30)], vivo: fa(25) });
  assert.deepEqual([aMeta.motivo, aMeta.minuti], ['a-meta', 25]);

  // il limite d'uso a metà di un ordine: lo dice subito, con l'ora in cui torna
  const limite = { quando: fa(1), errore: 'rate_limit', dettaglio: null, messaggio: 'You\'ve hit your session limit · resets 2pm', torna: '2026-11-27T13:00:00.000Z' };
  const fermo = diagnosi({ ordini: [preso(3), nuovo(1)], vivo: fa(2), errore: limite });
  assert.equal(fermo.motivo, 'limite');
  assert.equal(fermo.torna, '2026-11-27T13:00:00.000Z');
  const alle = new Date('2026-11-27T13:00:00Z').toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
  assert.equal(fermo.testo, `Il cervello è fermo: il suo account ha finito il limite d'uso (torna alle ${alle}). 2 ordini restano in coda. Quando torna scrivi /avvio nel suo terminale.`);
  assert.equal(fermo.breve, `cervello fermo · limite d'uso, torna alle ${alle}`);
  // anche senza ordini: quelli che arrivano restano in coda
  assert.match(diagnosi({ vivo: fa(2), errore: limite }).testo, /Gli ordini che arrivano restano in coda/);
  // passata l'ora: lo dice, e dice di farlo adesso; senza l'ora: lo dice
  assert.match(diagnosiCervello({ stato, inAttesa: false, ordini: [nuovo(200)], errore: limite, vivo: fa(5), adesso: new Date('2026-11-27T13:30:00Z') }).testo, /doveva tornare alle .*Adesso scrivi \/avvio/);
  assert.match(diagnosi({ ordini: [nuovo(23)], errore: { ...limite, torna: null, messaggio: null } }).testo, /non so quando torna: lo dice il suo terminale/);
  // il login, un altro errore
  assert.equal(diagnosi({ ordini: [nuovo(23)], errore: { ...limite, errore: 'authentication_failed' } }).motivo, 'login');
  assert.equal(diagnosi({ ordini: [nuovo(23)], errore: { ...limite, errore: 'oauth_org_not_allowed' } }).motivo, 'login');
  assert.match(diagnosi({ ordini: [nuovo(23)], errore: { ...limite, errore: 'server_error', messaggio: 'API Error: 500' } }).testo, /errore dell'API \(«API Error: 500»\)/);
  // un errore di prima di questa sessione, o seguito da un segno di vita (il cervello è ripartito), non conta
  assert.equal(diagnosi({ ordini: [nuovo(23)], vivo: fa(30), errore: { ...limite, quando: fa(90) } }).motivo, 'senza-attesa');
  assert.equal(diagnosi({ ordini: [nuovo(23)], vivo: fa(10), errore: { ...limite, quando: fa(40) } }).motivo, 'senza-attesa');
  assert.equal(diagnosi({ vivo: fa(10), errore: { ...limite, quando: fa(40) } }), null);
});

test('l\'ora in cui torna il limite, detta con il giorno quando non è oggi', () => {
  const venerdi = new Date(2026, 10, 27, 12, 0);
  const ora = (d) => d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
  const alle = (giorno, ore) => new Date(2026, 10, giorno, ore, 0);
  assert.equal(quandoTorna(alle(27, 14).toISOString(), venerdi), `alle ${ora(alle(27, 14))}`);
  assert.equal(quandoTorna(alle(28, 14).toISOString(), venerdi), `domani alle ${ora(alle(28, 14))}`);
  assert.equal(quandoTorna(alle(30, 0).toISOString(), venerdi), `lunedì alle ${ora(alle(30, 0))}`);
  assert.match(quandoTorna(new Date(2026, 11, 20, 9, 0).toISOString(), venerdi), /^il 20 dicembre alle /);
});

test('il controllo del pannello: salva cosa ha visto, e la pagina lo mostra nella barra', async (t) => {
  const cartella = cartellaTemporanea(t);
  const config = configDiProva(cartella);
  const dati = apriDati(config.cartellaDati);
  dati.scriviCervello(process.pid);
  t.after(() => dati.togliCervello(process.pid));
  const ordine = dati.creaOrdine({ tipo: 'testo', testo: 'prepara la nota per la call' });
  dati.affidaOrdine(ordine.id, 'cervello');
  const adesso = new Date(new Date(ordine.creato).getTime() + 1000);
  // il cervello è partito (ha risposto alle domande della prima volta e ha usato uno strumento): senza questo primo
  // segno di vita non sarebbe mai «fermo», solo in attesa di una risposta nella sua finestra (vedi la prova dopo)
  segnaVita(dati, adesso);

  // appena arrivato: niente
  assert.equal(await controllaSveglia({ dati, adesso }), null);
  assert.equal(leggiSveglia(dati), null);
  // dopo cinque minuti, senza attesa: fermo
  const dopo = new Date(adesso.getTime() + 5 * 60000);
  const fermo = await controllaSveglia({ dati, adesso: dopo });
  assert.equal(fermo.motivo, 'senza-attesa');
  assert.deepEqual(leggiSveglia(dati), fermo);
  const tutto = componiTutto({ config, dati, orologio: () => dopo });
  assert.deepEqual(tutto.cervello.fermo, fermo);
  const html = barra(tutto, dopo.toISOString(), 'oggi');
  assert.ok(html.includes('data-k="cervello">cervello fermo · non prende gli ordini</p>'));
  assert.ok(html.includes('<li>Il cervello non prende gli ordini: 1 ordine aspetta da 5 minuti e non è in attesa.'));
  // un controllo di più di due minuti fa (il pannello appena riacceso) non vale
  assert.equal(leggiSveglia(dati, { acceso: true, dal: null }, new Date(dopo.getTime() + 3 * 60000)), null);
  // nemmeno uno della sessione di prima: il cervello riacceso subito dopo non è «fermo» per il suo perché
  const prima = new Date(dopo.getTime() - 60000).toISOString();
  assert.deepEqual(leggiSveglia(dati, { acceso: true, dal: prima }, new Date(dopo.getTime() + 1000)), fermo);
  assert.equal(leggiSveglia(dati, { acceso: true, dal: new Date(dopo.getTime() + 500).toISOString() }, new Date(dopo.getTime() + 1000)), null);
  // un segno di vita (il gancio del freno, a ogni strumento): lavora, non è fermo
  segnaVita(dati, new Date(dopo.getTime() - 60000));
  assert.equal(leggiVita(dati), new Date(dopo.getTime() - 60000).toISOString());
  assert.equal(await controllaSveglia({ dati, adesso: dopo }), null);
  assert.equal(leggiSveglia(dati), null);

  // cervello spento: non si dice che è fermo
  dati.togliCervello(process.pid);
  assert.equal(leggiSveglia(dati), null);
  assert.equal(componiTutto({ config, dati, orologio: () => dopo }).cervello.fermo, null);
});

test('fermo alle domande della prima volta (nessun segno di vita da questa accensione): mai «non prende gli ordini», mai /comandi', async (t) => {
  const adesso = new Date('2026-12-04T09:10:00Z');
  const fa = (minuti) => new Date(adesso.getTime() - minuti * 60000).toISOString();
  const stato = { acceso: true, dal: fa(10) };
  const ordini = [{ id: 'o1', tipo: 'testo', stato: 'nuovo', creato: fa(8) }];
  const diagnosi = (cosa) => diagnosiCervello({ stato, inAttesa: false, ordini, errore: null, vivo: null, adesso, ...cosa });
  // un ordine aspetta da 8 minuti, ma Claude Code non è mai partito: aspetta una risposta nella sua finestra
  assert.equal(diagnosi({}), null);
  // un segno di vita della sessione di prima non conta
  assert.equal(diagnosi({ vivo: fa(30) }), null);
  // partito e poi fermo: come prima
  assert.equal(diagnosi({ vivo: fa(9) }).motivo, 'senza-attesa');
  // il limite d'uso al primo turno (nessuno strumento usato): si dice subito, con il perché vero
  const limite = { quando: fa(1), errore: 'rate_limit', dettaglio: null, messaggio: null, torna: null };
  assert.equal(diagnosi({ errore: limite }).motivo, 'limite');

  // il controllo del pannello e la pagina: la riga a sinistra dice di rispondere nella sua finestra, niente /comandi
  const cartella = cartellaTemporanea(t);
  const config = configDiProva(cartella);
  const dati = apriDati(config.cartellaDati);
  dati.scriviCervello(process.pid);
  t.after(() => dati.togliCervello(process.pid));
  const ordine = dati.creaOrdine({ tipo: 'testo', testo: 'prepara la nota per la call' });
  dati.affidaOrdine(ordine.id, 'cervello');
  const dopo = new Date(new Date(ordine.creato).getTime() + 5 * 60000);
  assert.equal(await controllaSveglia({ dati, adesso: dopo }), null);
  const tutto = componiTutto({ config, dati, orologio: () => dopo });
  assert.equal(tutto.cervello.fermo, null);
  assert.equal(tutto.cervello.vivo, false);
  const html = barra(tutto, dopo.toISOString(), 'oggi');
  assert.ok(html.includes('data-k="cervello">cervello acceso · aspetta una tua risposta nella sua finestra</p>'));
  assert.doesNotMatch(html, /\/comandi|non prende gli ordini/);
});

test('il freno: l\'uscita dell\'attesa in sottofondo non si legge, e la frase dice di non riprovare', (t) => {
  const cartella = cartellaTemporanea(t);
  for (const modo of ['esempio', 'vero']) {
    const extra = modo === 'vero' ? { modo: 'vero', sbk: { tipo: 'nessuno' }, taskManager: { tipo: 'fonti' } } : {};
    const z = zone(normalizzaConfig({ cartellaDati: 'dati', ...extra }, cartella), { casa: path.join(cartella, 'casa') });
    const qui = path.join(RADICE, 'cervello');
    const uscita = 'C:\\Users\\Persona\\AppData\\Local\\Temp\\claude\\abc\\def\\tasks\\b7x2k.output';
    const lettura = giudica({ strumento: 'Read', ingresso: { file_path: uscita }, cartella: qui }, z, 'win32');
    assert.equal(lettura.esito, 'nega', modo);
    assert.match(lettura.motivo, /ti sveglia da solo.*Non riprovare/);
    assert.equal(giudica({ strumento: 'Read', ingresso: { file_path: '/tmp/claude/x/tasks/abc.output' }, cartella: qui }, z, 'linux').esito, 'nega');
    assert.match(giudica({ strumento: 'Bash', ingresso: { command: `type "${uscita}"` }, cartella: qui }, z, 'win32').motivo, /Non riprovare/);
    // un file qualunque del progetto resta com'era
    assert.notEqual(giudica({ strumento: 'Read', ingresso: { file_path: path.join(qui, 'CLAUDE.md') }, cartella: qui }, z).motivo, lettura.motivo);
  }
});
