// Prove dell'avanzamento del sync (lib/configura/avanzamento.mjs): la barra conta solo i passi veri, dentro un passo i
// conteggi solo se il totale si sa, un sync alla volta, «Ferma» dalla pagina, un sync caduto vale «interrotto», il
// riassunto è quello che scrive chi lavora e nessuna forma di chiave entra nel file. Tutto inventato, solo file.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ATTESA_MS, FILE_AVANZAMENTO, chiediFermo, creaAvanzamento, leggiAvanzamento, senzaChiavi, syncInCorso } from '../lib/configura/avanzamento.mjs';
import { ErroreJarvis } from '../lib/errori.mjs';
import { cartellaTemporanea } from './aiuti.mjs';

const RADICE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PASSI = [
  { id: 'md', titolo: 'I tuoi md' },
  { id: 'strumenti', titolo: 'Gli strumenti' },
  { id: 'chiavi', titolo: 'Le chiavi nei progetti' },
];

function orologioMobile(inizio = '2026-12-03T17:00:00Z') {
  let t = Date.parse(inizio);
  const o = () => new Date(t);
  o.avanti = (ms) => {
    t += ms;
  };
  return o;
}

test('la barra conta i passi veri: in corso, poi fatti uno per uno, con i conteggi solo dove si sa il totale', (t) => {
  const cartella = cartellaTemporanea(t);
  const orologio = orologioMobile();
  assert.equal(leggiAvanzamento(cartella, orologio()), null, 'prima di tutto, niente barra');
  const a = creaAvanzamento({ cartellaDati: cartella, origine: 'pannello', passi: PASSI, orologio });
  let s = leggiAvanzamento(cartella, orologio());
  assert.equal(s.stato, 'in-corso');
  assert.equal(s.inCorso, true);
  assert.equal(s.passiFatti, 0);
  assert.equal(s.passiTotali, 3);
  assert.equal(s.ora, null, 'nessun passo comincia da solo');
  assert.ok(s.passi.every((p) => p.stato === 'attesa' && p.fatti === null && p.totale === null));

  a.passo('md', { totale: 41, frase: 'leggo i tuoi md' });
  orologio.avanti(1000);
  a.conta('md', 12);
  s = leggiAvanzamento(cartella, orologio());
  assert.equal(s.ora.id, 'md');
  assert.deepEqual([s.ora.fatti, s.ora.totale], [12, 41]);
  orologio.avanti(1000);
  a.conta('md', 99);
  assert.equal(leggiAvanzamento(cartella, orologio()).ora.fatti, 41, 'mai più fatti del totale');
  a.fatto('md');
  // un passo che non si misura: niente conteggi, solo la frase
  a.passo('strumenti', { frase: 'sto guardando gh e aws…' });
  s = leggiAvanzamento(cartella, orologio());
  assert.equal(s.passiFatti, 1);
  assert.equal(s.ora.id, 'strumenti');
  assert.equal(s.ora.totale, null);
  assert.equal(s.ora.fatti, null);
  assert.equal(s.ora.frase, 'sto guardando gh e aws…');
  a.fatto('strumenti');
  a.saltato('chiavi', 'nessuna cartella di progetti');
  a.fine({ riassunto: { entrati: [{ cosa: 'GitHub', quanti: 1 }], aspettano: [{ cosa: 'regole e ricordi dei tuoi md', quanti: 101 }], nonRiusciti: [{ cosa: 'PostHog', perche: 'la chiave non vale più' }] } });
  s = leggiAvanzamento(cartella, orologio());
  assert.equal(s.stato, 'finito');
  assert.equal(s.inCorso, false);
  assert.equal(s.passiFatti, 3);
  assert.deepEqual(s.riassunto.entrati, [{ cosa: 'GitHub', quanti: 1 }]);
  assert.deepEqual(s.riassunto.aspettano, [{ cosa: 'regole e ricordi dei tuoi md', quanti: 101 }]);
  assert.deepEqual(s.riassunto.nonRiusciti, [{ cosa: 'PostHog', perche: 'la chiave non vale più' }]);
  assert.equal(s.passi.find((p) => p.id === 'chiavi').stato, 'saltato');
});

test('un sync alla volta: il secondo si rifiuta finché il primo è vivo; uno caduto vale «interrotto» e non blocca', (t) => {
  const cartella = cartellaTemporanea(t);
  const orologio = orologioMobile();
  const primo = creaAvanzamento({ cartellaDati: cartella, origine: 'porta', chi: 'il Jarvis di Anna', passi: PASSI, orologio });
  assert.throws(() => creaAvanzamento({ cartellaDati: cartella, origine: 'pannello', passi: PASSI, orologio }), (e) => e instanceof ErroreJarvis && e.http === 409 && /il Jarvis di Anna/.test(e.message));
  assert.equal(syncInCorso(cartella, orologio()), true);
  primo.passo('md');
  orologio.avanti(ATTESA_MS + 1000);
  const s = leggiAvanzamento(cartella, orologio());
  assert.equal(s.stato, 'interrotto');
  assert.equal(s.inCorso, false);
  assert.equal(syncInCorso(cartella, orologio()), false);
  const secondo = creaAvanzamento({ cartellaDati: cartella, origine: 'pannello', passi: PASSI, orologio });
  // il primo, se si risveglia, non tocca il sync nuovo
  primo.fatto('md');
  primo.fine({ riassunto: { entrati: [{ cosa: 'non deve comparire' }] } });
  const dopo = leggiAvanzamento(cartella, orologio());
  assert.equal(dopo.id, secondo.id);
  assert.equal(dopo.stato, 'in-corso');
  assert.equal(dopo.passi.find((p) => p.id === 'md').stato, 'attesa');
});

test('«Ferma» dalla pagina: chi lavora lo vede fra un pezzo e l\'altro e chiude con «fermato»', (t) => {
  const cartella = cartellaTemporanea(t);
  const orologio = orologioMobile();
  const a = creaAvanzamento({ cartellaDati: cartella, origine: 'pannello', passi: PASSI, orologio });
  a.passo('md', { totale: 10 });
  assert.equal(a.fermato(), false);
  assert.equal(chiediFermo(cartella, orologio()), true);
  orologio.avanti(1000);
  assert.equal(a.fermato(), true);
  a.fine({ riassunto: { entrati: [], aspettano: [], nonRiusciti: [] } });
  const s = leggiAvanzamento(cartella, orologio());
  assert.equal(s.stato, 'fermato');
  assert.equal(s.passi.find((p) => p.id === 'md').stato, 'saltato', 'il passo a metà non risulta fatto');
  assert.equal(chiediFermo(cartella, orologio()), false, 'niente da fermare dopo la fine');
});

test('nessuna forma di chiave entra nel file, anche se chi chiama sbaglia', (t) => {
  const cartella = cartellaTemporanea(t);
  const orologio = orologioMobile();
  const chiavi = ['ghp_ChiaveFintaDiProva0123456789abcd', 'github_pat_11AAAAAFinto0123456789_abcdefghijklmnop', 'phx_ChiaveFintaDiProva0123456789abcdefghijklmnopq', 'xoxp-1111-2222-3333-finta', 'AKIAPROVAFINTA123456', 'sk-ant-finta0123456789abcdefghijkl'];
  const a = creaAvanzamento({ cartellaDati: cartella, origine: 'pannello', chi: `prova ${chiavi[0]}`, passi: PASSI, orologio });
  a.passo('md', { frase: `leggo ${chiavi[1]}` });
  a.fine({ riassunto: { entrati: [{ cosa: `PostHog ${chiavi[2]}` }], nonRiusciti: [{ cosa: 'Slack', perche: `rifiutata ${chiavi[3]} e ${chiavi[4]}` }], note: [`nota ${chiavi[5]}`] } });
  const testo = fs.readFileSync(path.join(cartella, FILE_AVANZAMENTO), 'utf8');
  for (const c of chiavi) assert.ok(!testo.includes(c), `${c.slice(0, 6)}… non deve stare nel file`);
  assert.match(testo, /\[tolto\]/);
  assert.equal(senzaChiavi('niente di segreto qui'), 'niente di segreto qui');
});

test('un file rovinato o sconosciuto vale come nessun sync; i passi sbagliati si rifiutano', (t) => {
  const cartella = cartellaTemporanea(t);
  fs.writeFileSync(path.join(cartella, FILE_AVANZAMENTO), '{ rotto');
  assert.equal(leggiAvanzamento(cartella), null);
  fs.writeFileSync(path.join(cartella, FILE_AVANZAMENTO), JSON.stringify({ id: '../../x', stato: 'in-corso' }));
  assert.equal(leggiAvanzamento(cartella), null);
  assert.throws(() => creaAvanzamento({ cartellaDati: cartella, origine: 'pannello', passi: [] }), ErroreJarvis);
  assert.throws(() => creaAvanzamento({ cartellaDati: cartella, origine: 'pannello', passi: [{ id: 'a', titolo: 'A' }, { id: 'a', titolo: 'B' }] }), ErroreJarvis);
  assert.throws(() => creaAvanzamento({ cartellaDati: cartella, origine: 'altrove', passi: PASSI }), ErroreJarvis);
});

test('due processi: la porta scrive in un processo suo, il pannello legge e chiede di fermare', async (t) => {
  const cartella = cartellaTemporanea(t);
  const modulo = path.join(RADICE, 'lib', 'configura', 'avanzamento.mjs');
  // il processo «porta»: comincia, conta, aspetta il fermo dal file, poi chiude
  const codice = `
    const { creaAvanzamento } = await import(${JSON.stringify(new URL(`file://${modulo}`).href)});
    const a = creaAvanzamento({ cartellaDati: ${JSON.stringify(cartella)}, origine: 'porta', chi: 'il Jarvis di prova', passi: [{ id: 'md', titolo: 'I md' }, { id: 'fatti', titolo: 'Persone e fatti' }] });
    a.passo('md', { totale: 3 });
    a.conta('md', 3, 3);
    a.fatto('md');
    a.passo('fatti', { totale: 100 });
    const fine = Date.now() + 15000;
    while (!a.fermato() && Date.now() < fine) await new Promise((r) => setTimeout(r, 50));
    a.fine({ riassunto: { aspettano: [{ cosa: 'md', quanti: 3 }] } });
  `;
  const figlio = new Promise((risolvi, rifiuta) => {
    execFile(process.execPath, ['--input-type=module', '-e', codice], { timeout: 30000 }, (e) => (e ? rifiuta(e) : risolvi()));
  });
  let visto = null;
  for (let i = 0; i < 200 && !visto; i += 1) {
    const s = leggiAvanzamento(cartella);
    if (s?.ora?.id === 'fatti') visto = s;
    else await new Promise((r) => setTimeout(r, 50));
  }
  assert.ok(visto, 'il pannello vede il passo del processo della porta');
  assert.equal(visto.origine, 'porta');
  assert.equal(visto.passiFatti, 1);
  assert.equal(chiediFermo(cartella), true);
  await figlio;
  const s = leggiAvanzamento(cartella);
  assert.equal(s.stato, 'fermato');
  assert.deepEqual(s.riassunto.aspettano, [{ cosa: 'md', quanti: 3 }]);
});
