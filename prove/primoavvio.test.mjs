// Prove del primo avvio guidato (lib/primoavvio.mjs e «Per cominciare» in Oggi): in modalità vero, i passi che
// mancano e cosa fare per ognuno; quando sono fatti tutti, niente. Persone inventate.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { normalizzaConfig, RADICE } from '../lib/config.mjs';
import { apriDati } from '../lib/dati.mjs';
import { importaStato } from '../lib/fonti.mjs';
import { primoAvvio } from '../lib/primoavvio.mjs';
import { giornoLocale } from '../lib/ore.mjs';
import { aggiungiStorico, riassuntoDalDisco } from '../lib/sbk/ingresso.mjs';
import { componiTutto } from '../pannello/server.mjs';
import * as V from '../pannello/pubblico/viste.js';
import { cartellaTemporanea } from './aiuti.mjs';

const ADESSO = new Date(2026, 10, 28, 10, 0);
const giorniFa = (n, da = ADESSO) => giornoLocale(new Date(da.getTime() - n * 86400000));
const ESEMPIO = JSON.parse(fs.readFileSync(path.join(RADICE, 'config.vero.esempio.json'), 'utf8'));
const config = (altro = {}) => normalizzaConfig({ ...ESEMPIO, ...altro }, RADICE);
const chiavi = (p) => p.passi.filter((x) => !x.fatto).map((x) => x.chiave);
const SBK_VERO = { tipo: 'comando', contratto: 'cli', finto: false, comando: ['sbk'], cartellaDati: 'x' };
const LETTA = { aggiornato: ADESSO.toISOString(), voci: [{ nome: 'Calendario', esito: 'ok' }, { nome: 'Posta', esito: 'manca' }] };
const registro = ({ riunioni = null, messaggi = null } = {}) => ({ riunioni: { n: riunioni ? 1 : 0, dal: riunioni, al: riunioni }, messaggi: { n: messaggi ? 1 : 0, dal: messaggi, al: messaggi } });

test('i passi del primo avvio: da una configurazione appena fatta dall\'esempio, mancano tutti', () => {
  const p = primoAvvio({ config: config(), adesso: ADESSO });
  assert.deepEqual([p.fatti, p.totale], [0, 6]);
  assert.deepEqual(p.passi.map((x) => [x.chiave, x.titolo]), [
    ['persona', 'Chi sei'], ['connettori', 'I connettori da leggere'], ['fonti', 'La prima lettura delle fonti'],
    ['sbk', 'SBK, la memoria delle persone'], ['storico', 'Le settimane passate per SBK'], ['preparazione', 'I dati di SBK'],
  ]);
  assert.match(p.passi[0].come, /config\.vero\.json, alla voce «persona»/);
  assert.match(p.passi[4].come, /«node jarvis\.mjs storico --settimane 4 --vero», poi lo stesso con «--salta 4» e con «--salta 8»/);
  assert.match(p.passi[5].come, /^prima collega SBK/);
  // fuori dalla modalità vero: niente
  assert.equal(primoAvvio({ config: normalizzaConfig({}, RADICE), adesso: ADESSO }), null);
});

test('i passi si fanno uno a uno, da quello che Jarvis ha già; tutti fatti, niente da fare', () => {
  const c = config({ persona: 'Ada Nuova', fonti: { ...ESEMPIO.fonti, connettori: ['claude_ai_Slack', 'perpetuo-crm'] }, sbk: SBK_VERO });
  assert.deepEqual(chiavi(primoAvvio({ config: c, adesso: ADESSO })), ['fonti', 'storico', 'preparazione'], '«perpetuo-crm» non è il connettore d\'esempio');
  // lo storico: riunioni di almeno una settimana fa nel registro (l'oggi del pannello non basta)
  assert.ok(chiavi(primoAvvio({ config: c, registro: registro({ riunioni: giorniFa(6) }), adesso: ADESSO })).includes('storico'));
  const tutti = primoAvvio({ config: c, statoFonti: LETTA, registro: registro({ riunioni: giorniFa(7) }), memoria: { aggiornata: ADESSO.toISOString() }, adesso: ADESSO });
  assert.deepEqual([tutti.fatti, tutti.totale, chiavi(tutti)], [6, 6, []]);
  assert.match(tutti.passi[5].come, /sbk-prepara --vero», dopo lo storico$/);
});

test('niente falsi «fatto»: valori d\'esempio, fonti mai lette, vecchie email, il sostituto di SBK', () => {
  const vero = { persona: 'Ada', fonti: { ...ESEMPIO.fonti, connettori: ['claude_ai_Slack'] }, sbk: SBK_VERO };
  const manca = (altro, cosa = {}) => chiavi(primoAvvio({ config: config({ ...vero, ...altro }), adesso: ADESSO, ...cosa }));
  // i nomi d'esempio, anche quello dell'installazione; il connettore d'esempio; nessun connettore
  for (const persona of ['Tu', 'Il tuo nome', 'Nome Cognome']) assert.ok(manca({ persona }).includes('persona'), persona);
  assert.ok(manca({ fonti: { ...ESEMPIO.fonti } }).includes('connettori'), 'l\'esempio ha «nome-del-tuo-task-manager»');
  assert.ok(manca({ fonti: { ...ESEMPIO.fonti, connettori: [] } }).includes('connettori'));
  // il cervello ha passato lo stato, ma senza leggere niente: non è fatta
  const nienteLetto = { aggiornato: ADESSO.toISOString(), voci: [{ nome: 'Posta', esito: 'manca' }, { nome: 'Chat', esito: 'errore' }] };
  assert.ok(manca({}, { statoFonti: nienteLetto }).includes('fonti'));
  assert.ok(!manca({}, { statoFonti: LETTA }).includes('fonti'));
  // una vecchia email che aspetta risposta entra fra i messaggi con la sua data: non è lo storico
  assert.ok(manca({}, { registro: registro({ messaggi: giorniFa(9) }) }).includes('storico'));
  // il sostituto di prova di SBK (una config vero senza «sbk»): né SBK né la preparazione
  const finto = chiavi(primoAvvio({ config: config({ persona: 'Ada', fonti: vero.fonti, sbk: undefined }), memoria: { aggiornata: ADESSO.toISOString() }, adesso: ADESSO }));
  assert.ok(normalizzaConfig({ ...ESEMPIO, sbk: undefined }, RADICE).sbk.finto);
  assert.ok(finto.includes('sbk') && finto.includes('preparazione'), JSON.stringify(finto));
  // SBK spento: la memoria non conta
  assert.ok(manca({ sbk: { tipo: 'nessuno' } }, { memoria: { aggiornata: ADESSO.toISOString() } }).includes('preparazione'));
});

test('la settimana dello storico si conta in giorni di calendario, anche col cambio dell\'ora', () => {
  // la notte fra il 28 e il 29 marzo l'ora cambia: dal 28 marzo al 4 aprile sono 7 giorni
  const adesso = new Date(2026, 3, 4, 0, 30);
  const c = config({ persona: 'Ada', sbk: SBK_VERO });
  assert.ok(!chiavi(primoAvvio({ config: c, registro: registro({ riunioni: '2026-03-28' }), adesso })).includes('storico'));
  assert.ok(chiavi(primoAvvio({ config: c, registro: registro({ riunioni: '2026-03-29' }), adesso })).includes('storico'));
});

test('/api/tutto: i passi da quello che c\'è su disco (stato delle fonti, registro), solo in modalità vero', (t) => {
  const cartella = cartellaTemporanea(t);
  const vero = normalizzaConfig({ ...ESEMPIO, persona: 'Ada Nuova', cartellaDati: path.join(cartella, 'dati-vero'), fonti: { ...ESEMPIO.fonti, connettori: ['chat'], github: { attivo: false } } }, cartella);
  const dati = apriDati(vero.cartellaDati);
  const tutto = () => componiTutto({ config: vero, dati, orologio: () => ADESSO });
  assert.deepEqual([tutto().primoAvvio.fatti, chiavi(tutto().primoAvvio)], [2, ['fonti', 'sbk', 'storico', 'preparazione']]);
  // il cervello legge le fonti e lo storico porta una riunione di dieci giorni fa (persone inventate)
  importaStato(dati, { fonti: [{ nome: 'Calendario', esito: 'ok' }] }, ADESSO);
  const riunione = (id, giorni) => ({ riunioni: [{ id, titolo: 'Kickoff', inizio: new Date(ADESSO.getTime() - giorni * 86400000).toISOString(), partecipanti: [{ nome: 'Tom Baker', email: 'tom.baker@acme.example' }] }] });
  aggiungiStorico({ config: vero, adesso: ADESSO, json: riunione('ev-1', 3) });
  assert.deepEqual(chiavi(tutto().primoAvvio), ['sbk', 'storico', 'preparazione']);
  // il riassunto è tenuto finché il registro non cambia; quando cambia, si rilegge
  assert.equal(riassuntoDalDisco(vero), riassuntoDalDisco(vero), 'lo stesso, senza rileggere');
  aggiungiStorico({ config: vero, adesso: ADESSO, json: riunione('ev-2', 10) });
  assert.deepEqual(chiavi(tutto().primoAvvio), ['sbk', 'preparazione']);
  const esempio = normalizzaConfig({ cartellaDati: path.join(cartella, 'dati') }, cartella);
  assert.equal(componiTutto({ config: esempio, dati: apriDati(esempio.cartellaDati), orologio: () => ADESSO }).primoAvvio, null);
});

test('Oggi: «Per cominciare» in cima, solo i passi che mancano, con cosa fare; tutti fatti, non c\'è', () => {
  // una home con tutti i riquadri che la frase in cima può contare
  const home = { riquadri: ['frase', 'decidere', 'riunioni', 'urgenze', 'avvisi', 'giorno', 'risposte', 'task'].map((tipo) => ({ tipo, misura: 'grande' })) };
  const dati = { ...JSON.parse(fs.readFileSync(path.join(RADICE, 'prove', 'finti', 'tutto-vero.json'), 'utf8')), aspetto: { home } };
  const leggibile = (html) => html.replace(/<[^>]*>/g, ' ').replace(/&(amp|lt|gt|quot|#39);/g, (e) => ({ '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': '\'' })[e]).replace(/\s+/g, ' ');
  const p = primoAvvio({ config: config({ persona: 'Ada <b>Nuova</b>' }), statoFonti: LETTA, adesso: ADESSO });
  const html = V.vistaOggi({ ...dati, primoAvvio: p }, ADESSO.toISOString());
  const t = leggibile(html);
  // «Per cominciare» sta sopra la griglia dei riquadri, subito sotto il titolo
  assert.match(t, /^ Oggi \S+ \d+ \S+ Modifica la home Per cominciare 4 2 passi fatti su 6\. Quando sono fatti tutti, questa parte sparisce\. I connettori da leggere scrivi in config\.vero\.json/);
  assert.ok(t.indexOf('Per cominciare 4') < t.indexOf('Da decidere'), 'prima di tutto il resto');
  assert.doesNotMatch(t, /Chi sei|La prima lettura delle fonti/, 'i passi fatti non si ripetono');
  assert.match(html, /<li class="passo-avvio" data-k="storico">/);
  // la frase in cima li conta e porta lì; quando non c'è altro, comincia da loro
  assert.match(t, / Cosa tocca a te .* Poi 4 passi per cominciare , (1 domanda per te , )?3 risposte da dare e /);
  assert.match(html, /<a class="adesso-link adesso-ambra" href="#oggi\/avvio"><span class="num">4<\/span> passi per cominciare<\/a>/);
  assert.equal(V.bersaglioOggi('avvio'), 'oggi-avvio');
  assert.match(html, /id="oggi-avvio"/);
  const quieto = { ...dati, decisioni: [], riunioni: [], giorno: null, task: [], pr: [], avvisi: [], bozze: [], primoAvvio: p };
  const tq = leggibile(V.vistaOggi(quieto, ADESSO.toISOString()));
  assert.match(tq, /^ Oggi \S+ \d+ \S+ Modifica la home Per cominciare 4 2 passi fatti su 6\..* Cosa tocca a te Per cominciare mancano 4 passi \./, tq.slice(0, 300));
  assert.doesNotMatch(tq, /niente chiede una tua mossa/);
  // tutti fatti, o fuori dalla modalità vero: la sezione non c'è
  const fatti = { ...p, passi: p.passi.map((x) => ({ ...x, fatto: true })) };
  assert.doesNotMatch(V.vistaOggi({ ...dati, primoAvvio: fatti }, ADESSO.toISOString()), /Per cominciare/);
  assert.doesNotMatch(V.vistaOggi({ ...dati, primoAvvio: null }, ADESSO.toISOString()), /Per cominciare/);
  // ogni classe nuova ha la sua regola nel foglio di stile
  const css = fs.readFileSync(path.join(RADICE, 'pannello', 'pubblico', 'stile.css'), 'utf8');
  for (const c of ['passi-avvio', 'passo-avvio', 'passo-avvio-segno', 'passo-avvio-corpo', 'passo-avvio-come']) {
    assert.ok(html.includes(c), `la classe ${c} non è usata`);
    assert.match(css, new RegExp(`\\.${c}[\\s,{:.]`), c);
  }
});
