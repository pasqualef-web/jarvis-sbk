// Prove degli account del cervello da scegliere nella pagina e del cambio da solo quando uno finisce il limite
// (lib/scegli-account.mjs, pannello/server.mjs, la vista in Personalizza). Account, email e cartelle sono INVENTATI:
// nessuna prova lancia Claude Code, apre il Terminale o fa un login vero.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import {
  assicuraFiducia, cartelleAccount, chiaveDi, daRiprovare, fermoFino, FILE_CAMBIO, FILE_LIMITI, leggiLimiti, leggiRicordate, liberaSeLavora, percheBreve,
  primoCheTorna, prossimaRiprova, provaAccount, quandoTorna, ricordaCartella, RIPROVA_MS, scegliProssimo, scriviAccount, scriviCambioAutomatico, segnaLimite,
  segnaRiprovato, togliLimite,
} from '../lib/scegli-account.mjs';
import { FILE_SPEGNI_CERVELLO } from '../lib/accensione.mjs';
import { normalizzaConfig } from '../lib/config.mjs';
import { apriDati } from '../lib/dati.mjs';
import { segnaVita } from '../lib/sveglia.mjs';
import { avviaServer } from '../pannello/server.mjs';
import * as V from '../pannello/pubblico/viste.js';
import { cartellaTemporanea } from './aiuti.mjs';

const ENTITA = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" };
const leggibile = (html) => html.replace(/<[^>]*>/g, ' ').replace(/&(amp|lt|gt|quot|#39);/g, (e) => ENTITA[e]).replace(/\s+/g, ' ');
const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
const ORA = 3_600_000;

async function finche(condizione, ms = 5000) {
  const fine = Date.now() + ms;
  while (Date.now() < fine) {
    if (condizione()) return true;
    await pausa(20);
  }
  return condizione();
}

// ───────────────────────────── la libreria ─────────────────────────────

test('gli account di questo computer: quello di serie, le ~/.claude-qualcosa con un login dentro, e quella della configurazione', (t) => {
  const casa = cartellaTemporanea(t);
  fs.mkdirSync(path.join(casa, '.claude'));
  for (const nome of ['.claude-lavoro', '.claude-max']) {
    fs.mkdirSync(path.join(casa, nome));
    fs.writeFileSync(path.join(casa, nome, '.claude.json'), '{}');
  }
  fs.mkdirSync(path.join(casa, '.claude-vuota')); // senza login: non è un account
  fs.writeFileSync(path.join(casa, '.claude-file'), 'x'); // un file, non una cartella
  const altrove = path.join(casa, 'altrove', 'profilo');
  fs.mkdirSync(altrove, { recursive: true });
  assert.deepEqual(cartelleAccount({ casaUtente: casa }), [
    { chiave: 'di-serie', cartella: null },
    { chiave: path.join(casa, '.claude-lavoro'), cartella: path.join(casa, '.claude-lavoro') },
    { chiave: path.join(casa, '.claude-max'), cartella: path.join(casa, '.claude-max') },
  ]);
  assert.deepEqual(cartelleAccount({ casaUtente: casa, configurata: altrove }).at(-1), { chiave: altrove, cartella: altrove });
  // quella della configurazione già in elenco non si ripete
  assert.equal(cartelleAccount({ casaUtente: casa, configurata: path.join(casa, '.claude-max') }).length, 3);
  assert.equal(chiaveDi(null), 'di-serie');
  assert.equal(chiaveDi(''), 'di-serie');
});

test('le cartelle fuori da ~/.claude-qualcosa (una sessione di Orca) si ricordano e restano in elenco finché esistono', (t) => {
  const casa = cartellaTemporanea(t);
  const dati = path.join(casa, 'dati');
  fs.mkdirSync(dati);
  fs.mkdirSync(path.join(casa, '.claude'));
  const orca = path.join(casa, 'Library', 'Application Support', 'orca', 'claude-profiles', 'abc', 'home');
  fs.mkdirSync(orca, { recursive: true });
  fs.writeFileSync(path.join(orca, '.claude.json'), '{}');
  assert.equal(ricordaCartella(dati, orca, casa), true);
  assert.equal(ricordaCartella(dati, orca, casa), false, 'già la prima: non si riscrive');
  assert.equal(ricordaCartella(dati, path.join(casa, '.claude-lavoro'), casa), false, 'le ~/.claude-qualcosa si trovano da sole');
  assert.equal(ricordaCartella(dati, path.join(casa, '.claude'), casa), false);
  assert.equal(ricordaCartella(dati, null, casa), false);
  assert.deepEqual(leggiRicordate(dati), [orca]);
  // non è più quella della configurazione, ma resta in elenco
  assert.deepEqual(cartelleAccount({ casaUtente: casa, ricordate: leggiRicordate(dati) }).map((a) => a.cartella), [null, orca]);
  // tolta (Orca ha cambiato profilo): sparisce dall'elenco da sola
  fs.rmSync(path.join(casa, 'Library'), { recursive: true });
  assert.deepEqual(cartelleAccount({ casaUtente: casa, ricordate: leggiRicordate(dati) }).map((a) => a.cartella), [null]);
  // al massimo le ultime sei, la più recente prima
  for (let i = 0; i < 8; i++) ricordaCartella(dati, path.join(casa, `altra-${i}`), casa);
  assert.equal(leggiRicordate(dati).length, 6);
  assert.equal(leggiRicordate(dati)[0], path.join(casa, 'altra-7'));
});

test('il perché di un account fermo, corto e in italiano', () => {
  assert.equal(percheBreve('You\'ve hit your 5-hour limit · resets 2:20pm (Europe/Rome)'), 'limite di 5 ore finito');
  assert.equal(percheBreve('You\'ve hit your weekly limit · resets Dec 17 at 2pm'), 'limite settimanale finito');
  assert.equal(percheBreve('Usage limit reached · limit resets 2:50pm'), 'limite d\'uso finito');
  assert.equal(percheBreve('login scaduto'), 'login scaduto');
  assert.equal(percheBreve('Ignoring 2 permissions.allow entries from .claude/settings.json: this workspace has not been trusted. Run Claude Code interactively').length, 58, 'un avviso lungo si accorcia');
  assert.equal(percheBreve(''), '');
});

test('quando torna il limite, dalla riga di Claude Code', () => {
  const da = new Date(2026, 11, 16, 11, 30);
  assert.deepEqual(quandoTorna('You\'ve hit your 5-hour limit · resets 2:20pm (Europe/Rome)', da), new Date(2026, 11, 16, 14, 20));
  assert.deepEqual(quandoTorna('weekly limit · resets Dec 17 at 2pm', da), new Date(2026, 11, 17, 14, 0));
  assert.deepEqual(quandoTorna('resets 2pm', da), new Date(2026, 11, 16, 14, 0));
  assert.deepEqual(quandoTorna('resets 3am', da), new Date(2026, 11, 17, 3, 0), 'già passata oggi: domani');
  assert.deepEqual(quandoTorna('resets Jan 2 at 9am', da), new Date(2027, 0, 2, 9, 0), 'a dicembre, gennaio è l\'anno dopo');
  assert.equal(quandoTorna('nessuna ora qui', da), null);
  assert.equal(quandoTorna(undefined, da), null);
});

test('i limiti: si segnano, si leggono, scadono; il primo che torna', (t) => {
  const dati = cartellaTemporanea(t);
  const adesso = new Date();
  assert.deepEqual(leggiLimiti(dati), {});
  segnaLimite(dati, 'di-serie', new Date(adesso.getTime() + 2 * ORA), 'limite d\'uso finito');
  segnaLimite(dati, '/b', new Date(adesso.getTime() + ORA), 'login scaduto');
  segnaLimite(dati, '/vecchio', new Date(adesso.getTime() - 30 * ORA), 'tornato da un pezzo');
  const limiti = leggiLimiti(dati);
  assert.deepEqual(Object.keys(limiti).sort(), ['/b', 'di-serie'], 'quelli tornati da più di un giorno si tolgono');
  assert.ok(fermoFino(limiti, 'di-serie', adesso));
  assert.equal(fermoFino(limiti, 'di-serie', new Date(adesso.getTime() + 3 * ORA)), null, 'dopo l\'ora di ritorno non è più fermo');
  assert.equal(fermoFino(limiti, '/c', adesso), null);
  assert.equal(primoCheTorna(limiti, [{ chiave: 'di-serie' }, { chiave: '/b' }, { chiave: '/c' }], adesso).getTime(), Date.parse(limiti['/b'].fino));
  assert.equal(primoCheTorna({}, [{ chiave: '/c' }], adesso), null);
  // un file rovinato vale vuoto
  fs.writeFileSync(path.join(dati, FILE_LIMITI), '[1,2]');
  assert.deepEqual(leggiLimiti(dati), {});
});

test('un account fermo torna buono da solo: il cervello su quell\'account usa ancora uno strumento dopo il segno', (t) => {
  const dati = cartellaTemporanea(t);
  // le ore vicine a adesso: segnaLimite toglie i segni tornati da più di un giorno (con l'orologio vero)
  const segnato = new Date(Math.floor(Date.now() / 60_000) * 60_000);
  const acceso = new Date(segnato.getTime() - 7 * 60_000);
  const adesso = new Date(segnato.getTime() + 20 * 60_000);
  const s = (ms) => new Date(segnato.getTime() + ms).toISOString();
  segnaLimite(dati, '/b', new Date(segnato.getTime() + 70 * 60_000), 'limite di 5 ore finito', segnato);
  assert.equal(leggiLimiti(dati)['/b'].dal, segnato.toISOString(), 'il segno dice quando è stato messo');
  const base = { chiave: '/b', dal: acceso.toISOString(), adesso };
  // un segno di vita di prima del segno, o di pochi secondi dopo (uno strumento partito prima): resta fermo
  assert.equal(liberaSeLavora(dati, { ...base, vita: s(-60_000) }), false);
  assert.equal(liberaSeLavora(dati, { ...base, vita: s(3000) }), false);
  assert.equal(liberaSeLavora(dati, { ...base, vita: null }), false);
  assert.equal(liberaSeLavora(dati, { ...base, dal: null, vita: s(60_000) }), false, 'senza la sessione accesa non si sa di chi è');
  // dopo il segno ma prima di un errore venuto dopo: resta fermo; dopo l'errore: torna buono
  assert.equal(liberaSeLavora(dati, { ...base, vita: s(60_000), errore: s(120_000) }), false);
  assert.ok(fermoFino(leggiLimiti(dati), '/b', adesso));
  assert.equal(liberaSeLavora(dati, { ...base, vita: s(130_000), errore: s(120_000) }), true);
  assert.equal(leggiLimiti(dati)['/b'], undefined, 'il segno si toglie');
  assert.equal(liberaSeLavora(dati, { ...base, vita: s(200_000) }), false, 'già tolto');
  // un segno di prima, senza `dal`: vale l'accensione della sessione (e l'errore, se c'è)
  fs.writeFileSync(path.join(dati, FILE_LIMITI), JSON.stringify({ 'di-serie': { fino: s(90 * 60_000), perche: 'limite di 5 ore finito' } }));
  assert.equal(liberaSeLavora(dati, { ...base, chiave: 'di-serie', vita: new Date(acceso.getTime() + 2000).toISOString() }), false);
  assert.equal(liberaSeLavora(dati, { ...base, chiave: 'di-serie', vita: new Date(acceso.getTime() + 60_000).toISOString() }), true);
  // un segno già scaduto non si tocca (lo toglie segnaLimite dopo un giorno)
  segnaLimite(dati, '/c', new Date(adesso.getTime() - 60_000), 'limite', segnato);
  assert.equal(liberaSeLavora(dati, { ...base, chiave: '/c', vita: s(60_000) }), false);
  assert.ok(leggiLimiti(dati)['/c']);
});

test('riprovare gli account fermi: ogni 15 minuti dal segno o dall\'ultima prova, e quando si riprova', (t) => {
  const dati = cartellaTemporanea(t);
  assert.equal(RIPROVA_MS, 15 * 60_000);
  const segnato = new Date(Math.floor(Date.now() / 60_000) * 60_000);
  const min = (n) => new Date(segnato.getTime() + n * 60_000);
  segnaLimite(dati, 'a', min(70), 'limite di 5 ore finito', segnato);
  segnaLimite(dati, 'b', min(10), 'limite di 5 ore finito', segnato);
  let limiti = leggiLimiti(dati);
  assert.equal(daRiprovare(limiti, 'a', min(14)), false, 'segnato da meno di 15 minuti');
  assert.equal(daRiprovare(limiti, 'a', min(15)), true);
  assert.equal(daRiprovare(limiti, 'c', min(30)), false, 'non è fermo: niente da riprovare');
  assert.equal(daRiprovare(limiti, 'b', min(15)), false, 'già tornato da solo dopo 10 minuti');
  segnaRiprovato(dati, 'a', min(16));
  limiti = leggiLimiti(dati);
  assert.deepEqual([limiti.a.fino, limiti.a.perche, limiti.a.provato], [min(70).toISOString(), 'limite di 5 ore finito', min(16).toISOString()], 'l\'ora segnata e il perché restano');
  assert.equal(daRiprovare(limiti, 'a', min(30)), false, 'riprovato da 14 minuti');
  assert.equal(daRiprovare(limiti, 'a', min(31)), true);
  segnaRiprovato(dati, 'nessuno', min(16));
  assert.equal(leggiLimiti(dati).nessuno, undefined, 'un account senza segno non si segna');
  // un segno di prima, senza `dal` né `provato`: si riprova subito
  assert.equal(daRiprovare({ x: { fino: min(70).toISOString() } }, 'x', min(1)), true);
  // quando si riprova: la prima riprova o il primo ritorno, il più vicino
  const elenco = [{ chiave: 'a' }, { chiave: 'b' }];
  assert.deepEqual(prossimaRiprova(limiti, elenco, min(5)), min(10), 'b torna dopo 10 minuti, prima della sua riprova dopo 15');
  assert.deepEqual(prossimaRiprova(limiti, [{ chiave: 'a' }], min(17)), min(31));
  assert.deepEqual(prossimaRiprova(limiti, [{ chiave: 'a' }], min(40)), min(40), 'già da riprovare: adesso');
  assert.equal(prossimaRiprova(limiti, [{ chiave: 'c' }], min(5)), null);
  assert.equal(togliLimite(dati, 'a'), true);
  assert.equal(togliLimite(dati, 'a'), false);
  assert.deepEqual(Object.keys(leggiLimiti(dati)), ['b']);
});

test('il prossimo account: dopo l\'attuale, saltando i fermi, chi non è entrato e chi non risponde alla prova', async () => {
  const elenco = ['a', 'b', 'c', 'd'].map((chiave) => ({ chiave, cartella: `/${chiave}` }));
  const adesso = new Date('2026-12-16T10:30:00Z');
  const limiti = { c: { fino: '2026-12-16T13:00:00Z', perche: 'limite' } };
  const provati = [];
  const { scelto, scartati } = await scegliProssimo({
    elenco, attuale: 'b', limiti, adesso,
    login: async (a) => { provati.push(`login ${a.chiave}`); return a.chiave === 'd' ? { collegato: false, motivo: 'scaduto' } : { collegato: true }; },
    prova: async (a) => { provati.push(`prova ${a.chiave}`); return a.chiave === 'a' ? { ok: true } : { ok: false, fino: new Date('2026-12-17T13:00:00Z'), perche: 'weekly limit' }; },
  });
  assert.equal(scelto.chiave, 'a');
  assert.deepEqual(provati, ['login d', 'login a', 'prova a'], 'c è fermo: non si prova; d non è entrato: niente prova');
  assert.deepEqual(scartati, [{ chiave: 'd', fino: new Date(adesso.getTime() + 6 * ORA), perche: 'login scaduto' }]);
  // nessuno risponde: nessuno scelto, tutti scartati con il loro perché; l'attuale si prova per ultimo
  const visti = [];
  const r = await scegliProssimo({
    elenco: elenco.slice(0, 2), attuale: 'a', limiti: {}, adesso,
    login: async () => ({ collegato: true }),
    prova: async (a) => { visti.push(a.chiave); return { ok: false, fino: new Date(adesso.getTime() + ORA), perche: 'limit' }; },
  });
  assert.equal(r.scelto, null);
  assert.deepEqual(visti, ['b', 'a']);
  assert.equal(r.scartati.length, 2);
});

test('il prossimo account con la riprova: prima i liberi, poi i fermi da riprovare, uno alla volta, nello stesso ordine', async () => {
  const elenco = ['a', 'b', 'c', 'd'].map((chiave) => ({ chiave, cartella: `/${chiave}` }));
  const adesso = new Date('2026-12-16T12:30:00Z');
  const limiti = { a: { fino: '2026-12-16T14:00:00Z' }, b: { fino: '2026-12-16T14:00:00Z' }, c: { fino: '2026-12-16T14:00:00Z' } };
  const provati = [];
  let insieme = 0;
  let massimo = 0;
  const prova = (risponde) => async (a) => {
    insieme += 1;
    massimo = Math.max(massimo, insieme);
    provati.push(a.chiave);
    await pausa(5);
    insieme -= 1;
    return risponde.includes(a.chiave) ? { ok: true } : { ok: false, fino: new Date('2026-12-17T14:00:00Z'), perche: 'weekly limit' };
  };
  const login = async (a) => (a.chiave === 'b' ? { collegato: false, motivo: 'scaduto' } : { collegato: true });
  // d è libero ma non risponde; poi si riprovano i fermi scelti da `riprova` (c no), a partire da quello dopo l'attuale
  const r = await scegliProssimo({ elenco, attuale: 'a', limiti, adesso, login, prova: prova([]), riprova: (a) => a.chiave !== 'c' });
  assert.equal(r.scelto, null);
  assert.deepEqual(provati, ['d', 'a'], 'b non è entrato: niente prova; c non è da riprovare; l\'attuale per ultimo');
  assert.equal(massimo, 1, 'mai due prove insieme');
  assert.deepEqual(r.scartati.map((s) => [s.chiave, s.riprovato === true]), [['d', false], ['b', true], ['a', true]]);
  // un fermo riprovato che risponde viene scelto; un libero che risponde viene prima di ogni riprova
  provati.length = 0;
  assert.equal((await scegliProssimo({ elenco, attuale: 'd', limiti, adesso, login, prova: prova(['c']), riprova: () => true })).scelto.chiave, 'c');
  assert.deepEqual(provati, ['d', 'a', 'c'], 'd è libero e si prova per primo anche se è l\'attuale');
  provati.length = 0;
  assert.equal((await scegliProssimo({ elenco, attuale: 'a', limiti, adesso, login, prova: prova(['d', 'c']), riprova: () => true })).scelto.chiave, 'd');
  assert.deepEqual(provati, ['d']);
  // senza `riprova` (com'era): i fermi si saltano
  provati.length = 0;
  assert.equal((await scegliProssimo({ elenco, attuale: 'a', limiti, adesso, login, prova: prova(['c']) })).scelto, null);
  assert.deepEqual(provati, ['d']);
});

test('la prova di un account: una domanda minima a Haiku, senza connettori; il limite con la sua ora di ritorno', async () => {
  const chiamate = [];
  const finto = (risposta) => (programma, argomenti, opzioni, fatto) => {
    chiamate.push({ programma, argomenti, opzioni });
    setImmediate(() => fatto(...risposta));
    return { stdin: { end() {} } };
  };
  const adesso = () => new Date(2026, 11, 16, 11, 30);
  const base = { programma: '/bin/claude-finto', primi: ['--x'], ambiente: { CLAUDE_CONFIG_DIR: '/b' }, cartella: '/kit/cervello', adesso };
  assert.deepEqual(await provaAccount({ ...base, esegui: finto([null, 'ok\n', '']) }), { ok: true });
  assert.deepEqual(chiamate[0].argomenti, ['--x', '-p', '--model', 'haiku', '--max-turns', '1', '--strict-mcp-config', 'Rispondi solo: ok']);
  assert.equal(chiamate[0].opzioni.env.CLAUDE_CONFIG_DIR, '/b');
  assert.equal(chiamate[0].opzioni.cwd, '/kit/cervello');
  const limite = await provaAccount({ ...base, esegui: finto([new Error('uscita 1'), 'You\'ve hit your 5-hour limit · resets 2:20pm (Europe/Rome)\n', '']) });
  assert.equal(limite.ok, false);
  assert.deepEqual(limite.fino, new Date(2026, 11, 16, 14, 20));
  assert.equal(limite.perche, 'limite di 5 ore finito');
  // il limite prima di un avviso: il perché è il limite, non l'avviso (successo davvero il 16/12 con t1 e pasqualef)
  const conAvviso = await provaAccount({ ...base, esegui: finto([new Error('uscita 1'), 'You\'ve hit your weekly limit · resets Dec 17 at 2pm\n', 'Ignoring 2 permissions.allow entries from .claude/settings.json: this workspace has not been trusted.\n']) });
  assert.deepEqual([conAvviso.perche, conAvviso.fino], ['limite settimanale finito', new Date(2026, 11, 17, 14, 0)]);
  const altro = await provaAccount({ ...base, esegui: finto([new Error('uscita 1'), '', 'qualcosa non va']) });
  assert.deepEqual([altro.ok, altro.fino.getTime() - adesso().getTime()], [false, 15 * 60_000], 'un altro errore: si riprova fra un quarto d\'ora');
  assert.equal((await provaAccount({ ...base, programma: null })).ok, false);
});

test('scrivere l\'account nella configurazione: solo CLAUDE_CONFIG_DIR, le altre variabili del cervello restano', (t) => {
  const cartella = cartellaTemporanea(t);
  const file = path.join(cartella, 'config.json');
  const memoria = path.join(cartella, 'memoria-cervello');
  fs.writeFileSync(file, JSON.stringify({ modo: 'vero', installato: true, nome: 'Assistente AI', cartellaDati: path.join(cartella, 'dati'), sbk: { tipo: 'nessuno' }, cervello: { ambiente: { claude_config_dir: '/vecchia', CLAUDE_COWORK_MEMORY_PATH_OVERRIDE: memoria } } }));
  scriviAccount(file, '/Users/anna/.claude-lavoro', cartella);
  let scritto = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.deepEqual(scritto.cervello.ambiente, { CLAUDE_COWORK_MEMORY_PATH_OVERRIDE: memoria, CLAUDE_CONFIG_DIR: '/Users/anna/.claude-lavoro' });
  assert.equal(scritto.nome, 'Assistente AI', 'il resto della configurazione non cambia');
  scriviAccount(file, null, cartella);
  scritto = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.deepEqual(scritto.cervello.ambiente, { CLAUDE_COWORK_MEMORY_PATH_OVERRIDE: memoria }, 'quello di serie: niente CLAUDE_CONFIG_DIR');
  scriviCambioAutomatico(file, true, cartella);
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).cervello.cambioAutomatico, true);
  assert.equal(normalizzaConfig(JSON.parse(fs.readFileSync(file, 'utf8')), cartella).cervello.cambioAutomatico, true);
  scriviCambioAutomatico(file, false, cartella);
  assert.equal(normalizzaConfig(JSON.parse(fs.readFileSync(file, 'utf8')), cartella).cervello.cambioAutomatico, false);
  // una configurazione rotta non si riscrive
  fs.writeFileSync(file, '{rotta');
  assert.throws(() => scriviAccount(file, '/x', cartella));
  assert.equal(fs.readFileSync(file, 'utf8'), '{rotta');
});

test('la fiducia nella cartella del cervello: si aggiunge una volta sola, il resto del file e i permessi restano', (t) => {
  const casa = cartellaTemporanea(t);
  const cartella = path.join(casa, '.claude-lavoro');
  fs.mkdirSync(cartella);
  const file = path.join(cartella, '.claude.json');
  const cervello = '/Applicazioni/Assistente AI/kit/cervello';
  fs.writeFileSync(file, JSON.stringify({ oauthAccount: { emailAddress: 'anna@studio.example' }, projects: { '/altro': { hasTrustDialogAccepted: true, x: 1 }, [cervello]: { allowedTools: ['Read'] } } }), { mode: 0o600 });
  assert.equal(assicuraFiducia({ cartella, cartellaCervello: cervello, casaUtente: casa }), true);
  const dato = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.deepEqual(dato.projects[cervello], { allowedTools: ['Read'], hasTrustDialogAccepted: true });
  assert.deepEqual(dato.projects['/altro'], { hasTrustDialogAccepted: true, x: 1 });
  assert.equal(dato.oauthAccount.emailAddress, 'anna@studio.example');
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  assert.equal(assicuraFiducia({ cartella, cartellaCervello: cervello, casaUtente: casa }), false, 'già fatto: non si riscrive');
  // quello di serie: ~/.claude.json; un file che non c'è non si crea
  assert.equal(assicuraFiducia({ cartella: null, cartellaCervello: cervello, casaUtente: casa }), false);
  assert.equal(fs.existsSync(path.join(casa, '.claude.json')), false);
});

// ───────────────────────────── il pannello ─────────────────────────────

/**
 * Il pannello installato con tre account inventati (a: quello di serie, b e c), Claude Code finto, il Terminale finto
 * e un cervello finto: «acceso» è il segno con il pid di questa prova; quando il pannello chiede di spegnerlo, il segno
 * si toglie; «Accendi» lo riscrive.
 */
async function pannello(t, { automatico = false, login = null, prova = null, acceso = true, attesaErrore = 0, riprova = undefined } = {}) {
  const cartella = cartellaTemporanea(t);
  const file = path.join(cartella, 'config.json');
  const memoria = path.join(cartella, 'memoria-cervello');
  const grezzo = {
    modo: 'vero', installato: true, nome: 'Assistente AI', persona: 'Anna Verdi', pannello: { porta: 0 }, cartellaDati: path.join(cartella, 'dati'),
    sbk: { tipo: 'nessuno' }, taskManager: { tipo: 'nessuno' }, protetti: { cartelle: [], porte: [] },
    cervello: { ambiente: { CLAUDE_COWORK_MEMORY_PATH_OVERRIDE: memoria }, cambioAutomatico: automatico },
  };
  fs.writeFileSync(file, JSON.stringify(grezzo));
  const config = normalizzaConfig(grezzo, cartella);
  const dati = apriDati(config.cartellaDati);
  const b = path.join(cartella, '.claude-b');
  const c = path.join(cartella, '.claude-c');
  const elenco = [{ chiave: 'di-serie', cartella: null }, { chiave: b, cartella: b }, { chiave: c, cartella: c }];
  const email = { 'di-serie': 'a@studio.example', [b]: 'b@studio.example', [c]: 'c@studio.example' };
  const aperte = [];
  const finestre = [];
  if (acceso) dati.scriviCervello(process.pid, { account: null });
  const spegni = setInterval(() => {
    const richiesta = path.join(config.cartellaDati, FILE_SPEGNI_CERVELLO);
    if (fs.existsSync(richiesta)) {
      dati.togliCervello(process.pid);
      fs.rmSync(richiesta, { force: true });
    }
  }, 10);
  const server = await avviaServer({
    config, dati, sbk: null, giro: null, info: () => ({}),
    collegamento: {
      fileConfig: file,
      claudeCode: () => ({ trovato: true, collegato: true }),
      apriTerminale: async (cosa) => {
        aperte.push(cosa);
        dati.scriviCervello(process.pid, { account: config.cervello.ambiente.CLAUDE_CONFIG_DIR ?? null });
        return { comando: 'x' };
      },
      cartelleAccount: () => elenco,
      elencoAccount: () => elenco.map((a) => ({ chiave: a.chiave, nome: a.cartella ?? '~/.claude', collegato: true, motivo: 'ok', email: email[a.chiave] })),
      loginAccount: login ?? (async (a) => ({ collegato: true, motivo: 'ok', email: email[a.chiave] })),
      provaAccount: prova ?? (async () => ({ ok: true })),
      chiudiFinestre: () => finestre.push('chiuse'),
      attesaCambioMs: 5,
      attesaErroreMs: attesaErrore,
      riprovaAccountMs: riprova,
      passoAccountMs: 40,
      rileggiAccountMs: 0,
    },
  });
  t.after(async () => {
    clearInterval(spegni);
    await server.chiudi();
  });
  const chiedi = (percorso, corpo) => new Promise((resolve, reject) => {
    const dato = corpo === undefined ? null : JSON.stringify(corpo);
    const intestazioni = { Host: `127.0.0.1:${server.porta}`, 'X-Jarvis-Token': server.token };
    if (dato !== null) Object.assign(intestazioni, { Origin: `http://127.0.0.1:${server.porta}`, 'Content-Type': 'application/json' });
    const r = http.request({ host: '127.0.0.1', port: server.porta, path: percorso, method: dato === null ? 'GET' : 'POST', headers: intestazioni }, (risposta) => {
      const pezzi = [];
      risposta.on('data', (p) => pezzi.push(p));
      risposta.on('end', () => resolve({ codice: risposta.statusCode, json: JSON.parse(Buffer.concat(pezzi).toString('utf8')) }));
    });
    r.on('error', reject);
    if (dato !== null) r.write(dato);
    r.end();
  });
  const scritto = () => JSON.parse(fs.readFileSync(file, 'utf8'));
  const cambio = () => JSON.parse(fs.readFileSync(path.join(config.cartellaDati, FILE_CAMBIO), 'utf8'));
  const cambioC = () => fs.existsSync(path.join(config.cartellaDati, FILE_CAMBIO));
  return { config, dati, file, memoria, b, c, aperte, finestre, chiedi, scritto, cambio, cambioC };
}

test('la pagina ha l\'elenco degli account con lo stato, quello in uso e il cambio da solo', async (t) => {
  const p = await pannello(t, { acceso: false });
  segnaLimite(p.config.cartellaDati, p.b, new Date(Date.now() + 2 * ORA), 'limite d\'uso finito');
  const account = (await p.chiedi('/api/tutto')).json.claudeCode.account;
  assert.equal(account.automatico, false);
  assert.deepEqual(account.elenco.map((a) => [a.email, a.inUso, Boolean(a.fermoFino)]), [
    ['a@studio.example', true, false], ['b@studio.example', false, true], ['c@studio.example', false, false],
  ]);
  assert.equal(account.elenco[1].perche, 'limite d\'uso finito');
});

test('«Usa questo» a cervello spento: scrive l\'account, non accende niente', async (t) => {
  const p = await pannello(t, { acceso: false });
  const r = await p.chiedi('/api/cervello', { azione: 'account', chiave: p.c });
  assert.equal(r.codice, 200, JSON.stringify(r.json));
  assert.match(r.json.messaggio, /il cervello partirà con c@studio\.example/);
  assert.ok(await finche(() => p.cambioC()));
  assert.deepEqual(p.scritto().cervello.ambiente, { CLAUDE_COWORK_MEMORY_PATH_OVERRIDE: p.memoria, CLAUDE_CONFIG_DIR: p.c });
  assert.equal(p.config.cervello.ambiente.CLAUDE_CONFIG_DIR, p.c);
  assert.equal(p.aperte.length, 0);
  // già in uso; un account che non c'è; uno senza login
  assert.match((await p.chiedi('/api/cervello', { azione: 'account', chiave: p.c })).json.messaggio, /usa già questo account/);
  assert.equal((await p.chiedi('/api/cervello', { azione: 'account', chiave: '/non/esiste' })).codice, 400);
  assert.equal((await p.chiedi('/api/cervello', { azione: 'account' })).codice, 400);
});

test('«Usa questo» con un account senza login: dice il comando per entrare, non cambia niente', async (t) => {
  const p = await pannello(t, { acceso: false, login: async () => ({ collegato: false, motivo: 'scaduto' }) });
  const r = await p.chiedi('/api/cervello', { azione: 'account', chiave: p.b });
  assert.equal(r.codice, 409);
  assert.match(r.json.errore, /il login è scaduto/);
  assert.ok(r.json.errore.includes(`CLAUDE_CONFIG_DIR="${p.b}" claude auth login`), r.json.errore);
  assert.equal(p.scritto().cervello.ambiente.CLAUDE_CONFIG_DIR, undefined);
});

test('«Usa questo» a cervello acceso: lo spegne e lo riaccende con l\'account nuovo, chiude la finestra di prima', async (t) => {
  const p = await pannello(t);
  const r = await p.chiedi('/api/cervello', { azione: 'account', chiave: p.b });
  assert.equal(r.codice, 200, JSON.stringify(r.json));
  assert.match(r.json.messaggio, /Passo a b@studio\.example: il cervello si spegne e riparte/);
  assert.ok(await finche(() => p.aperte.length === 1 && p.cambioC()), 'riacceso una volta');
  assert.equal(p.scritto().cervello.ambiente.CLAUDE_CONFIG_DIR, p.b);
  assert.equal(p.dati.leggiCervello().account, p.b, 'la sessione nuova è partita con b');
  assert.deepEqual(p.finestre, ['chiuse']);
  assert.match(p.cambio().testo, /hai scelto b@studio\.example: il cervello è ripartito/);
  assert.equal(p.cambio().inProva.chiave, p.b);
  // la pagina mostra l'ultimo cambio
  assert.match((await p.chiedi('/api/tutto')).json.claudeCode.account.ultimoCambio.testo, /hai scelto b@studio\.example/);
});

test('l\'ultimo cambio non si mostra più quando il cervello è passato a un altro account da fuori', async (t) => {
  const p = await pannello(t, { acceso: false });
  fs.writeFileSync(path.join(p.config.cartellaDati, FILE_CAMBIO), JSON.stringify({ quando: new Date().toISOString(), testo: 'Alle 12:24 tutti gli account erano fermi.', account: 'di-serie' }));
  assert.match((await p.chiedi('/api/tutto')).json.claudeCode.account.ultimoCambio.testo, /tutti gli account erano fermi/);
  // «--usa-questo-claude» da un'altra sessione: la configurazione dice c
  const grezzo = p.scritto();
  grezzo.cervello.ambiente.CLAUDE_CONFIG_DIR = p.c;
  fs.writeFileSync(p.file, JSON.stringify(grezzo));
  assert.equal((await p.chiedi('/api/tutto')).json.claudeCode.account.ultimoCambio, undefined);
});

test('«Cambia da solo»: acceso e spento dalla pagina, scritto nella configurazione', async (t) => {
  const p = await pannello(t, { acceso: false });
  let r = await p.chiedi('/api/cervello', { azione: 'automatico', acceso: true });
  assert.equal(r.codice, 200);
  assert.match(r.json.messaggio, /passo da solo/);
  assert.equal(p.scritto().cervello.cambioAutomatico, true);
  assert.equal((await p.chiedi('/api/tutto')).json.claudeCode.account.automatico, true);
  r = await p.chiedi('/api/cervello', { azione: 'automatico', acceso: false });
  assert.equal(p.scritto().cervello.cambioAutomatico, false);
  assert.equal((await p.chiedi('/api/cervello', { azione: 'boh' })).codice, 400);
});

/** Il cervello acceso si ferma: l'errore dell'API, come lo scrive il gancio degli errori, dopo l'accensione. */
function fermaPerLimite(p, messaggio = 'You\'ve hit your 5-hour limit · resets 2:20pm (Europe/Rome)', errore = 'rate_limit') {
  const dal = Date.parse(p.dati.leggiCervello().dal);
  // all'ora dell'accensione: la sessione nuova (riaccesa qualche millisecondo dopo) è dopo l'errore, come dal vero
  fs.writeFileSync(path.join(p.config.cartellaDati, 'cervello-errore.json'), JSON.stringify({ quando: new Date(dal).toISOString(), errore, messaggio, torna: null }));
}

test('il cambio da solo: l\'account finisce il limite, il cervello riparte con il primo che risponde alla prova', async (t) => {
  const provati = [];
  const p = await pannello(t, {
    automatico: true,
    prova: async (a) => { provati.push(a.chiave); return a.cartella?.endsWith('.claude-b') ? { ok: false, fino: new Date(Date.now() + 2 * ORA), perche: 'weekly limit' } : { ok: true }; },
  });
  fermaPerLimite(p);
  assert.ok(await finche(() => p.cambioC() && p.cambio().inProva), 'cambiato');
  assert.deepEqual(provati, [p.b, p.c], 'si parte da quello dopo l\'attuale');
  assert.deepEqual(p.scritto().cervello.ambiente, { CLAUDE_COWORK_MEMORY_PATH_OVERRIDE: p.memoria, CLAUDE_CONFIG_DIR: p.c });
  assert.equal(p.aperte.length, 1);
  assert.equal(p.dati.leggiCervello().account, p.c);
  assert.match(p.cambio().testo, /sono passato da a@studio\.example a c@studio\.example: a@studio\.example aveva finito il limite \(torna /);
  const limiti = leggiLimiti(p.config.cartellaDati);
  assert.ok(limiti['di-serie'] && limiti[p.b], 'l\'attuale e quello scartato restano fermi fino al loro ritorno');
  assert.match(limiti[p.b].perche, /weekly limit/);
  // in prova: finché il cervello nuovo non dà un segno di vita resta in prova (meno di 5 minuti); poi si toglie
  await pausa(150);
  assert.equal(p.aperte.length, 1, 'nessun altro cambio');
  segnaVita(p.dati);
  assert.ok(await finche(() => !p.cambio().inProva), 'partito: non più in prova');
  assert.match(p.cambio().testo, /sono passato da a@studio\.example a c@studio\.example/);
});

test('il cambio da solo con tutti gli account fermi: lo dice una volta e non tocca niente', async (t) => {
  let prove = 0;
  const p = await pannello(t, { automatico: true, prova: async () => { prove += 1; return { ok: false, fino: new Date(Date.now() + ORA), perche: 'limit' }; } });
  fermaPerLimite(p);
  assert.ok(await finche(() => p.cambioC()), 'detto');
  assert.match(p.cambio().testo, /tutti gli account erano fermi: riprovo da solo alle \d\d:\d\d/);
  await pausa(200);
  assert.equal(prove, 2, 'b e c provati una volta sola: poi sono fermi fino al loro ritorno');
  assert.equal(p.aperte.length, 0);
  assert.equal(p.scritto().cervello.ambiente.CLAUDE_CONFIG_DIR, undefined);
});

test('il cambio da solo spento, o un errore di prima dell\'accensione: non cambia niente', async (t) => {
  const spento = await pannello(t, { automatico: false });
  fermaPerLimite(spento);
  const vecchio = await pannello(t, { automatico: true });
  fs.writeFileSync(path.join(vecchio.config.cartellaDati, 'cervello-errore.json'), JSON.stringify({ quando: new Date(Date.parse(vecchio.dati.leggiCervello().dal) - 60_000).toISOString(), errore: 'rate_limit', messaggio: 'resets 2pm', torna: null }));
  await pausa(250);
  assert.deepEqual([spento.aperte.length, spento.cambioC(), vecchio.aperte.length, vecchio.cambioC()], [0, false, 0, false]);
});

test('il cambio da solo per un login perso: l\'account si lascia stare per qualche ora', async (t) => {
  const p = await pannello(t, { automatico: true });
  fermaPerLimite(p, 'OAuth token has expired', 'authentication_failed');
  assert.ok(await finche(() => p.cambioC() && p.cambio().inProva));
  assert.match(p.cambio().testo, /a@studio\.example aveva perso il login/);
  assert.equal(leggiLimiti(p.config.cartellaDati)['di-serie'].perche, 'login scaduto');
  assert.equal(p.scritto().cervello.ambiente.CLAUDE_CONFIG_DIR, p.b);
});

test('il cambio da solo: se dopo l\'errore il cervello lavora ancora, il limite non era del suo account e non cambia niente', async (t) => {
  const p = await pannello(t, { automatico: true });
  fermaPerLimite(p);
  // il gancio lascia un segno di vita qualche secondo dopo l'errore: il cervello sta lavorando
  const dal = Date.parse(p.dati.leggiCervello().dal);
  fs.writeFileSync(path.join(p.config.cartellaDati, 'cervello-vivo.json'), JSON.stringify({ quando: new Date(dal + 30_000).toISOString() }));
  await pausa(250);
  assert.deepEqual([p.aperte.length, p.cambioC(), leggiLimiti(p.config.cartellaDati)], [0, false, {}]);
  // appena successo, senza segni di vita: si aspetta ancora
  const q = await pannello(t, { automatico: true, attesaErrore: 60_000 });
  fermaPerLimite(q);
  await pausa(250);
  assert.deepEqual([q.aperte.length, q.cambioC()], [0, false]);
});

test('il cambio da solo: se con l\'account nuovo il cervello non parte in 5 minuti, si passa al prossimo', async (t) => {
  const p = await pannello(t, { automatico: true });
  const prima = new Date(Date.now() - 6 * 60_000).toISOString();
  fs.writeFileSync(path.join(p.config.cartellaDati, FILE_CAMBIO), JSON.stringify({ quando: prima, testo: 'cambiato', inProva: { chiave: 'di-serie', dal: prima } }));
  assert.ok(await finche(() => p.aperte.length === 1 && p.cambio().inProva?.chiave === p.b), 'passato a b');
  assert.match(p.cambio().testo, /a@studio\.example non faceva partire il cervello/);
  assert.equal(leggiLimiti(p.config.cartellaDati)['di-serie'].perche, 'il cervello non è partito in 5 minuti');
  // meno di 5 minuti: si aspetta
  const q = await pannello(t, { automatico: true });
  const adesso = new Date().toISOString();
  fs.writeFileSync(path.join(q.config.cartellaDati, FILE_CAMBIO), JSON.stringify({ quando: adesso, testo: 'cambiato', inProva: { chiave: 'di-serie', dal: adesso } }));
  await pausa(200);
  assert.deepEqual([q.aperte.length, q.cambio().inProva.chiave], [0, 'di-serie']);
});

test('il segno di un account si toglie da solo se il cervello ci lavora: la pagina non dice più «fermo»', async (t) => {
  // il caso del 16/12: tutti fermi, il cervello resta sull'account del limite, il limite torna prima dell'ora segnata
  const p = await pannello(t, { automatico: true, prova: async () => ({ ok: false, fino: new Date(Date.now() + ORA), perche: 'limit' }) });
  fermaPerLimite(p);
  assert.ok(await finche(() => p.cambioC() && /tutti gli account erano fermi/.test(p.cambio().testo)));
  assert.ok(fermoFino(leggiLimiti(p.config.cartellaDati), 'di-serie'), 'segnato fermo');
  let account = (await p.chiedi('/api/tutto')).json.claudeCode.account;
  assert.match(account.elenco[0].fermoFino ?? '', /\d/, 'la pagina lo dice fermo');
  // il gancio lascia un segno di vita: il cervello ha usato uno strumento dopo il segno
  segnaVita(p.dati, new Date(Date.now() + 10_000));
  assert.ok(await finche(() => !leggiLimiti(p.config.cartellaDati)['di-serie']), 'il segno si toglie');
  assert.ok(await finche(() => /a@studio\.example è tornato prima dell'ora segnata: il cervello lavora di nuovo/.test(p.cambio().testo)));
  account = (await p.chiedi('/api/tutto')).json.claudeCode.account;
  assert.equal(account.elenco[0].inUso, true);
  assert.equal(account.elenco[0].fermoFino, undefined, 'la pagina non lo dice più fermo');
  assert.match(account.ultimoCambio.testo, /è tornato prima dell'ora segnata/);
  await pausa(150);
  assert.equal(p.aperte.length, 0, 'il cervello lavora già: non si riaccende');
  assert.ok(leggiLimiti(p.config.cartellaDati)[p.b], 'gli altri restano fermi: di loro non c\'è una prova');
});

test('il segno si toglie anche con il cambio da solo spento, ma solo con un segno di vita dopo il segno', async (t) => {
  const p = await pannello(t, { automatico: false });
  segnaLimite(p.config.cartellaDati, 'di-serie', new Date(Date.now() + 2 * ORA), 'limite di 5 ore finito');
  segnaLimite(p.config.cartellaDati, p.b, new Date(Date.now() + 2 * ORA), 'limite di 5 ore finito');
  segnaVita(p.dati, new Date(Date.now() - 60_000));
  await pausa(200);
  assert.ok(leggiLimiti(p.config.cartellaDati)['di-serie'], 'un segno di vita di prima del segno non basta');
  segnaVita(p.dati, new Date(Date.now() + 10_000));
  assert.ok(await finche(() => !leggiLimiti(p.config.cartellaDati)['di-serie']));
  assert.ok(leggiLimiti(p.config.cartellaDati)[p.b], 'b non è l\'account del cervello: resta');
  assert.equal(p.aperte.length, 0);
});

test('tutti fermi e il cervello aspetta: i segnati si riprovano da soli, uno alla volta, e il primo che risponde lo fa ripartire', async (t) => {
  const RIPROVA = 300;
  const prove = [];
  let insieme = 0;
  let massimo = 0;
  let cRisponde = false;
  const p = await pannello(t, {
    automatico: true, riprova: RIPROVA,
    prova: async (a) => {
      insieme += 1;
      massimo = Math.max(massimo, insieme);
      prove.push({ chiave: a.chiave, quando: Date.now() });
      await pausa(10);
      insieme -= 1;
      return cRisponde && a.chiave === p.c ? { ok: true } : { ok: false, fino: new Date(Date.now() + 2 * ORA), perche: 'You\'ve hit your 5-hour limit' };
    },
  });
  fermaPerLimite(p);
  assert.ok(await finche(() => p.cambioC() && /tutti gli account erano fermi: riprovo da solo alle \d\d:\d\d/.test(p.cambio().testo)));
  const prime = prove.length;
  assert.equal(prime, 2, 'b e c provati una volta');
  // ognuno dei segnati si riprova da solo, attuale compreso, senza aspettare l'ora segnata (fra due ore)
  const riprovati = () => {
    const l = leggiLimiti(p.config.cartellaDati);
    return [p.b, p.c, 'di-serie'].every((k) => l[k]?.provato);
  };
  assert.ok(await finche(riprovati, 3000), 'riprovati tutti');
  const limiti = leggiLimiti(p.config.cartellaDati);
  assert.ok(fermoFino(limiti, p.b) && Date.parse(limiti[p.b].fino) > Date.now() + ORA, 'ancora fermo, con l\'ora segnata di prima');
  assert.equal(limiti[p.b].perche, 'You\'ve hit your 5-hour limit', 'il perché di prima resta');
  assert.equal(p.aperte.length, 0);
  // c torna prima dell'ora segnata: alla prossima riprova il cervello riparte con c
  cRisponde = true;
  assert.ok(await finche(() => p.aperte.length === 1 && p.cambio().inProva, 3000), 'ripartito');
  assert.equal(p.scritto().cervello.ambiente.CLAUDE_CONFIG_DIR, p.c);
  assert.equal(p.dati.leggiCervello().account, p.c);
  assert.match(p.cambio().testo, /sono passato da a@studio\.example a c@studio\.example: a@studio\.example aveva finito il limite.*, e c@studio\.example è tornato prima dell'ora segnata\./);
  const dopo = leggiLimiti(p.config.cartellaDati);
  assert.equal(dopo[p.c], undefined, 'c non è più fermo');
  assert.ok(dopo[p.b] && dopo['di-serie'], 'gli altri restano fermi');
  // mai due prove insieme, e mai lo stesso account due volte prima di RIPROVA millisecondi
  assert.equal(massimo, 1);
  for (const chiave of ['di-serie', p.b, p.c]) {
    const tempi = prove.filter((x) => x.chiave === chiave).map((x) => x.quando);
    for (let i = 1; i < tempi.length; i++) assert.ok(tempi[i] - tempi[i - 1] >= RIPROVA, `${chiave}: ${tempi[i] - tempi[i - 1]} ms fra due prove`);
  }
});

test('tutti fermi: se a tornare è l\'account del cervello, riparte con lo stesso account', async (t) => {
  let aRisponde = false;
  const p = await pannello(t, {
    automatico: true, riprova: 250,
    prova: async (a) => (aRisponde && a.chiave === 'di-serie' ? { ok: true } : { ok: false, fino: new Date(Date.now() + 2 * ORA), perche: 'limit' }),
  });
  fermaPerLimite(p);
  assert.ok(await finche(() => p.cambioC() && /tutti gli account erano fermi/.test(p.cambio().testo)));
  aRisponde = true;
  assert.ok(await finche(() => p.aperte.length === 1 && p.cambio().inProva, 3000), 'ripartito');
  assert.equal(p.scritto().cervello.ambiente.CLAUDE_CONFIG_DIR, undefined, 'lo stesso account, quello di serie');
  assert.match(p.cambio().testo, /a@studio\.example funziona di nuovo prima dell'ora segnata: il cervello è ripartito con lo stesso account\./);
  assert.equal(leggiLimiti(p.config.cartellaDati)['di-serie'], undefined);
});

// ───────────────────────────── la vista ─────────────────────────────

test('Personalizza: «Cambia» apre l\'elenco degli account con lo stato e «Usa questo»; sotto, il cambio da solo e la frase per gli altri', () => {
  const ADESSO = new Date(2026, 11, 16, 11, 30);
  const altra = 'Fai in modo che l\'Assistente AI usi il Claude che stiamo usando: lancia "/x/AssistenteAI" --usa-questo-claude';
  const elenco = [
    { chiave: 'di-serie', nome: '~/.claude', collegato: true, motivo: 'ok', email: 'a@studio.example', inUso: false, fermoFino: new Date(2026, 11, 16, 14, 20).toISOString(), perche: 'limite d\'uso finito' },
    { chiave: '/u/.claude-b', nome: '~/.claude-b', collegato: true, motivo: 'ok', email: 'b@studio.example', inUso: true },
    { chiave: '/u/.claude-c', nome: '~/.claude-c', collegato: false, motivo: 'scaduto', inUso: false },
    { chiave: '/u/.claude-d', nome: '~/.claude-d', collegato: true, motivo: 'ok', email: 'd@studio.example', inUso: false, fermoFino: new Date(2026, 11, 17, 14, 0).toISOString() },
  ];
  const d = {
    modo: 'vero', sbk: { tipo: 'nessuno' }, installato: { spegniDopoOre: 3 }, aspetto: { benvenuto: { fatto: true } },
    claudeCode: { trovato: true, collegato: true, email: 'b@studio.example', altraSessione: altra, account: { cartella: '~/.claude-b', diSerie: false, elenco, automatico: false, ultimoCambio: { quando: ADESSO.toISOString(), testo: 'Alle 11:26 sono passato da a@studio.example a b@studio.example.' } } },
  };
  const chiusa = leggibile(V.vistaPersonalizza(d, ADESSO, {}));
  assert.match(chiusa, /Claude Code: account b@studio\.example · Cambia/);
  assert.match(chiusa, /Alle 11:26 sono passato da a@studio\.example a b@studio\.example\./, 'l\'ultimo cambio si vede anche chiuso');
  assert.doesNotMatch(chiusa, /Usa questo/);
  const html = V.vistaPersonalizza(d, ADESSO, { claudeCambia: true });
  const aperta = leggibile(html);
  assert.match(aperta, /a@studio\.example ~\/\.claude fermo fino alle 14:20 \(limite d'uso finito\) Usa questo/);
  assert.match(aperta, /b@studio\.example ~\/\.claude-b in uso/);
  assert.match(aperta, /~\/\.claude-c login scaduto Usa questo/);
  assert.match(aperta, /d@studio\.example ~\/\.claude-d fermo fino il 17\/12 alle 14:00 Usa questo/);
  assert.equal((html.match(/data-azione="account-usa"/g) ?? []).length, 3, 'quello in uso non ha «Usa questo»');
  assert.match(html, /data-azione="account-usa" data-chiave="\/u\/\.claude-c">/, 'anche senza login si clicca: la risposta dice il comando per rientrare');
  assert.equal((V.vistaPersonalizza(d, ADESSO, { claudeCambia: true, inCorso: { cervello: true } }).match(/data-azione="account-usa"[^>]*disabled/g) ?? []).length, 3, 'mentre cambia, fermi');
  assert.match(aperta, /il cervello si ferma finché non ne scegli un altro\. Cambia da solo/);
  assert.match(html, /data-azione="account-automatico" data-acceso="true"/);
  assert.match(aperta, /Per un account che non è in elenco, di' questo alla sessione di Claude Code che lo usa:/);
  assert.doesNotMatch(aperta, /vale dalla prossima accensione/, 'con l\'elenco il cervello riparte subito');
  // acceso il cambio da solo
  const auto = { ...d, claudeCode: { ...d.claudeCode, account: { ...d.claudeCode.account, automatico: true } } };
  const conAuto = V.vistaPersonalizza(auto, ADESSO, { claudeCambia: true });
  assert.match(leggibile(conAuto), /passo da solo al primo che funziona\. Spegni il cambio da solo/);
  assert.match(conAuto, /data-azione="account-automatico" data-acceso="false"/);
  // l'elenco ancora vuoto (il primo minuto): lo dice
  const vuoto = { ...d, claudeCode: { ...d.claudeCode, account: { ...d.claudeCode.account, elenco: [] } } };
  assert.match(leggibile(V.vistaPersonalizza(vuoto, ADESSO, { claudeCambia: true })), /Cerco gli account di Claude Code di questo computer/);
});
