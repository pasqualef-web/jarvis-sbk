// Prove dello spegnimento dell'assistente installato: «Spegni» nella pagina (la rotta /api/spegni), lo spegnimento da
// solo dopo un po' di ore senza la pagina aperta, e quello che la pagina dice. Tutto con un orologio finto: nessuna
// attesa vera lunga, nessun pannello vero, nessuna rete. Lo spegnimento vero (il file `ferma.richiesta` visto da
// avvia.mjs) lo prova installabile.test.mjs, «il kit dell'installato … si spegne».

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { preparaInstallato } from '../avvia.mjs';
import { usaCassaforte } from '../lib/cassaforte.mjs';
import { caricaConfig, normalizzaConfig, RADICE } from '../lib/config.mjs';
import { apriDati } from '../lib/dati.mjs';
import { ErroreJarvis } from '../lib/errori.mjs';
import { avviaServer, creaSpegnimentoDaSolo, oreSenzaPagina } from '../pannello/server.mjs';
import * as V from '../pannello/pubblico/viste.js';
import { cartellaTemporanea, orologioFinto } from './aiuti.mjs';
import { cassaforteFinta } from './finti/cassaforte-finta.mjs';

// le credenziali delle fonti non servono qui; la cassaforte finta non lancia programmi, per sicurezza
usaCassaforte(cassaforteFinta());

const ADESSO = '2026-03-12T09:00:00Z';
const ORA = 60; // minuti
const ENTITA = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" };
const leggibile = (html) => html.replace(/<[^>]*>/g, ' ').replace(/&(amp|lt|gt|quot|#39);/g, (e) => ENTITA[e]).replace(/\s+/g, ' ');
const leggi = (relativo) => readFileSync(fileURLToPath(new URL(relativo, import.meta.url)), 'utf8');

/** Il pannello, come lo accende l'assistente installato (o, con `installato: false`, il kit da terminale). */
async function accendi(t, { installato = true, pannello = {} } = {}) {
  const cartella = cartellaTemporanea(t);
  const config = normalizzaConfig({
    modo: 'vero',
    installato,
    pannello: { porta: 0, ...pannello },
    cartellaDati: path.join(cartella, 'dati'),
    sbk: { tipo: 'nessuno' },
    taskManager: { tipo: 'nessuno' },
  }, cartella);
  const orologio = orologioFinto(ADESSO);
  const dati = apriDati(config.cartellaDati, { orologio });
  const server = await avviaServer({ config, dati, sbk: null, giro: null, orologio, info: () => ({}) });
  t.after(() => server.chiudi());
  const richiesta = path.join(config.cartellaDati, 'ferma.richiesta');

  /** Una richiesta fatta a mano. Di base ha tutto quello che serve; ogni prova toglie o cambia un pezzo. */
  function chiedi(percorso, { metodo = 'GET', corpo, intestazioni = {}, senza = [] } = {}) {
    const base = { Host: `127.0.0.1:${server.porta}`, 'X-Jarvis-Token': server.token };
    if (metodo === 'POST') {
      base.Origin = `http://127.0.0.1:${server.porta}`;
      base['Content-Type'] = 'application/json';
    }
    const tutte = { ...base, ...intestazioni };
    for (const nome of senza) delete tutte[nome];
    const dato = corpo === undefined ? null : typeof corpo === 'string' ? corpo : JSON.stringify(corpo);
    return new Promise((resolve, reject) => {
      const r = http.request({ host: '127.0.0.1', port: server.porta, path: percorso, method: metodo, headers: tutte }, (risposta) => {
        const pezzi = [];
        risposta.on('data', (p) => pezzi.push(p));
        risposta.on('end', () => {
          const testo = Buffer.concat(pezzi).toString('utf8');
          let json = null;
          try {
            json = JSON.parse(testo);
          } catch {
            // non è JSON: resta il testo
          }
          resolve({ codice: risposta.statusCode, testo, json });
        });
      });
      r.on('error', reject);
      if (dato !== null) r.write(dato);
      r.end();
    });
  }
  const spegni = (opzioni = {}) => chiedi('/api/spegni', { metodo: 'POST', corpo: {}, ...opzioni });
  return { config, server, chiedi, spegni, orologio, richiesta, chiesto: () => fs.existsSync(richiesta) };
}

// ═════════════ la configurazione ═════════════

test('pannello.spegniDopoOre: di base 3 ore, 0 vuol dire mai, solo numeri interi fra 0 e 168; conta solo nell\'installato', (t) => {
  assert.equal(normalizzaConfig({}).spegniDopoOre, 3);
  assert.equal(normalizzaConfig({ pannello: { porta: 4990 } }).spegniDopoOre, 3, 'scrivere solo la porta non toglie il valore di base');
  assert.equal(normalizzaConfig({ pannello: { spegniDopoOre: 0 } }).spegniDopoOre, 0);
  assert.equal(normalizzaConfig({ pannello: { spegniDopoOre: 168 } }).spegniDopoOre, 168);
  for (const sbagliato of [-1, 1.5, '3', null, 169, true]) {
    assert.throws(() => normalizzaConfig({ pannello: { spegniDopoOre: sbagliato } }), (e) => e instanceof ErroreJarvis && /«pannello\.spegniDopoOre» deve essere un numero intero fra 0 e 168/.test(e.message), String(sbagliato));
  }
  // la configurazione che scrive l'installabile al primo avvio prende il valore di base
  const { config } = caricaConfig({ file: preparaInstallato(path.join(cartellaTemporanea(t), 'Assistente AI')) });
  assert.deepEqual([config.installato, config.spegniDopoOre, oreSenzaPagina(config)], [true, 3, 3]);
  // fuori dall'installato non si spegne mai da solo, qualunque cosa dica la configurazione
  assert.equal(oreSenzaPagina(normalizzaConfig({ pannello: { spegniDopoOre: 5 } })), 0);
  assert.equal(oreSenzaPagina({ ...config, spegniDopoOre: 0 }), 0);
  assert.equal(oreSenzaPagina({ installato: true }), 0, 'una configurazione scritta a mano senza il valore: mai');
});

// ═════════════ «Spegni»: la rotta ═════════════

test('/api/spegni nell\'installato: risponde 200 e lascia la richiesta di spegnimento, come ferma.mjs', async (t) => {
  const { spegni, chiesto, richiesta, orologio } = await accendi(t);
  assert.equal(chiesto(), false);
  const r = await spegni();
  assert.equal(r.codice, 200);
  assert.deepEqual(r.json, { ok: true, messaggio: 'Mi spengo.' });
  assert.equal(chiesto(), true);
  assert.equal(fs.readFileSync(richiesta, 'utf8'), `${orologio().toISOString()}\n`);
});

test('/api/spegni è protetta come gli altri POST: senza token, con l\'origine sbagliata o non in JSON non spegne niente', async (t) => {
  const { spegni, chiedi, chiesto } = await accendi(t);
  assert.equal((await spegni({ senza: ['X-Jarvis-Token'] })).codice, 403);
  assert.equal((await spegni({ intestazioni: { 'X-Jarvis-Token': 'a'.repeat(64) } })).codice, 403);
  assert.equal((await spegni({ senza: ['Origin'] })).codice, 403);
  assert.equal((await spegni({ intestazioni: { Origin: 'http://sito-cattivo.example' } })).codice, 403);
  assert.equal((await spegni({ intestazioni: { Host: 'sito-cattivo.example' } })).codice, 403);
  assert.equal((await spegni({ intestazioni: { 'Sec-Fetch-Site': 'cross-site' } })).codice, 403);
  assert.equal((await spegni({ intestazioni: { 'Content-Type': 'text/plain' } })).codice, 415);
  assert.equal((await spegni({ intestazioni: { 'Content-Type': 'application/x-www-form-urlencoded' } })).codice, 415);
  assert.equal((await spegni({ corpo: 'non json' })).codice, 400);
  // con GET non si spegne: è solo un POST
  assert.equal((await chiedi('/api/spegni')).codice, 404);
  assert.equal(chiesto(), false, 'nessuna delle richieste rifiutate ha chiesto lo spegnimento');
});

test('/api/spegni fuori dall\'installato: rifiutata con una frase chiara, e non spegne niente', async (t) => {
  const { spegni, chiesto } = await accendi(t, { installato: false });
  const r = await spegni();
  assert.equal(r.codice, 409);
  assert.match(r.json.errore, /^Da qui non mi spengo: spegnimi da dove mi hai acceso \(Ctrl\+C nel terminale, oppure «node ferma\.mjs»\)\.$/);
  assert.equal(chiesto(), false);
});

test('/api/tutto: nell\'installato la pagina sa dopo quante ore si spegne da solo; fuori la voce non c\'è', async (t) => {
  const installato = await accendi(t);
  assert.deepEqual((await installato.chiedi('/api/tutto')).json.installato, { spegniDopoOre: 3 });
  assert.equal((await installato.chiedi('/api/tutto')).json.mac, process.platform === 'darwin' ? true : undefined, 'la voce «mac» solo sul Mac');
  const mai = await accendi(t, { pannello: { spegniDopoOre: 0 } });
  assert.deepEqual((await mai.chiedi('/api/tutto')).json.installato, { spegniDopoOre: 0 });
  const kit = await accendi(t, { installato: false });
  assert.equal('installato' in (await kit.chiedi('/api/tutto')).json, false);
});

// ═════════════ lo spegnimento da solo ═════════════

/** Lo spegnimento da solo con un orologio finto: i controlli si fanno a mano, un minuto alla volta. */
function daSolo(t, ore) {
  const orologio = orologioFinto(ADESSO);
  let chieste = 0;
  const s = creaSpegnimentoDaSolo({ ore, orologio, chiedi: () => { chieste += 1; } });
  t.after(() => s.ferma());
  /** Fa passare `minuti` minuti, con un controllo ogni minuto; `prima` gira prima di ogni controllo. Vero se ha chiesto. */
  const passano = (minuti, prima = () => {}) => {
    let chiesto = false;
    for (let m = 0; m < minuti; m += 1) {
      orologio.avanti(1);
      prima(m + 1);
      chiesto = s.controlla() || chiesto;
    }
    return chiesto;
  };
  return { s, orologio, passano, chieste: () => chieste };
}

test('da solo: senza la pagina per 3 ore chiede lo spegnimento, una volta sola', (t) => {
  const { passano, chieste } = daSolo(t, 3);
  assert.equal(passano(3 * ORA - 1), false, 'a 2 ore e 59 minuti no');
  assert.equal(passano(1), true, 'a 3 ore sì');
  assert.equal(chieste(), 1);
  assert.equal(passano(10 * ORA), false, 'chiesto una volta, non si richiede');
  assert.equal(chieste(), 1);
});

test('da solo: con la pagina aperta (richieste regolari, anche rallentate a una ogni mezz\'ora) non si spegne mai', (t) => {
  const { s, passano, chieste } = daSolo(t, 3);
  // la pagina nascosta chiede ogni 15 secondi; qui anche molto più di rado
  assert.equal(passano(24 * ORA, (m) => { if (m % 30 === 0) s.visto(); }), false);
  assert.equal(chieste(), 0);
  // chiusa la finestra il conto riparte dall'ultima richiesta
  s.visto();
  assert.equal(passano(3 * ORA - 1), false);
  assert.equal(passano(1), true);
});

test('da solo: il tempo in cui il computer dorme non conta, così al risveglio la pagina aperta ha il tempo di farsi vedere', (t) => {
  const { s, orologio, passano, chieste } = daSolo(t, 3);
  assert.equal(passano(2 * ORA), false);
  // il computer dorme 8 ore: il primo controllo al risveglio conta al massimo tre minuti
  orologio.avanti(8 * ORA);
  assert.equal(s.controlla(), false);
  // la pagina aperta si fa sentire: si riparte da zero
  s.visto();
  assert.equal(passano(3 * ORA - 1), false);
  // senza pagina, dopo un altro sonno: 2 ore e 59 minuti già contati, più tre minuti al massimo per il sonno
  orologio.avanti(10 * ORA);
  assert.equal(s.controlla(), true);
  assert.equal(chieste(), 1);
  // un orologio che torna indietro (cambio dell'ora a mano) non toglie e non aggiunge niente
  const altro = daSolo(t, 1);
  altro.orologio.avanti(-5 * ORA);
  assert.equal(altro.s.controlla(), false);
  assert.equal(altro.passano(ORA - 1), false);
  assert.equal(altro.passano(1), true);
});

test('da solo: con 0 ore mai, e niente timer', (t) => {
  const { passano, chieste } = daSolo(t, 0);
  assert.equal(passano(1000 * ORA), false);
  assert.equal(chieste(), 0);
});

test('da solo: se la richiesta non si scrive (cartella occupata) si riprova al controllo dopo, senza far cadere il pannello', (t) => {
  const orologio = orologioFinto(ADESSO);
  let tentativi = 0;
  const s = creaSpegnimentoDaSolo({ ore: 1, orologio, chiedi: () => { tentativi += 1; if (tentativi === 1) throw new Error('EBUSY'); } });
  t.after(() => s.ferma());
  for (let m = 0; m < ORA; m += 1) {
    orologio.avanti(1);
    s.controlla();
  }
  assert.equal(tentativi, 1, 'il primo tentativo non è andato');
  orologio.avanti(1);
  assert.equal(s.controlla(), true);
  assert.equal(tentativi, 2);
});

test('da solo: il timer vero fa i controlli da sé, e non tiene acceso il processo', async (t) => {
  // un limite piccolissimo (50 millesimi di secondo) e un controllo ogni 10: con l'orologio vero
  let chieste = 0;
  const s = creaSpegnimentoDaSolo({ ore: 50 / 3600000, ogniMs: 10, chiedi: () => { chieste += 1; } });
  t.after(() => s.ferma());
  for (let i = 0; i < 500 && chieste === 0; i += 1) await new Promise((r) => setTimeout(r, 10));
  assert.equal(chieste, 1);
  // un processo che ha solo il timer (3 ore, un controllo al minuto) esce subito: il timer non lo tiene acceso
  const server = pathToFileURL(path.join(RADICE, 'pannello', 'server.mjs')).href;
  const codice = `const { creaSpegnimentoDaSolo } = await import(${JSON.stringify(server)}); creaSpegnimentoDaSolo({ ore: 3, chiedi: () => {} });`;
  const figlio = spawnSync(process.execPath, ['--input-type=module', '-e', codice], { encoding: 'utf8', timeout: 30000, windowsHide: true, env: { ...process.env, TELEGRAM_MCP_AUTOSTART: 'false' } });
  assert.equal(figlio.error, undefined, 'il processo è uscito da solo');
  assert.equal(figlio.status, 0, figlio.stderr);
});

test('da solo nel pannello installato: le richieste della pagina (con il token) lo tengono acceso; ping e richieste senza token no', async (t) => {
  const { server, chiedi, orologio, chiesto } = await accendi(t);
  // 6 ore con la pagina aperta, che si fa sentire ogni mezz'ora (GET e POST valgono uguale)
  for (let m = 1; m <= 6 * ORA; m += 1) {
    orologio.avanti(1);
    if (m % 30 === 0) assert.equal((await chiedi(m % 60 === 0 ? '/api/tutto' : '/api/giro', m % 60 === 0 ? {} : { metodo: 'POST', corpo: {} })).codice, 200);
    assert.equal(server.spegnimento.controlla(), false, `minuto ${m}`);
  }
  assert.equal(chiesto(), false);
  // poi solo il ping (lo fa l'avviatore) e richieste senza il token: non sono la pagina
  for (let m = 1; m <= 3 * ORA; m += 1) {
    orologio.avanti(1);
    if (m % 20 === 0) {
      assert.equal((await chiedi('/api/ping', { senza: ['X-Jarvis-Token'] })).codice, 200);
      assert.equal((await chiedi('/api/tutto', { senza: ['X-Jarvis-Token'] })).codice, 403);
    }
    assert.equal(server.spegnimento.controlla(), m === 3 * ORA, `minuto ${m}`);
  }
  assert.equal(chiesto(), true, 'dopo 3 ore senza la pagina c\'è la richiesta di spegnimento');
});

test('da solo: con 0 ore nell\'installato, e sempre fuori dall\'installato, il pannello non si spegne mai', async (t) => {
  for (const come of [{ pannello: { spegniDopoOre: 0 } }, { installato: false }, { installato: false, pannello: { spegniDopoOre: 1 } }]) {
    const { server, orologio, chiesto } = await accendi(t, come);
    for (let m = 0; m < 48 * ORA; m += 1) {
      orologio.avanti(1);
      assert.equal(server.spegnimento.controlla(), false);
    }
    assert.equal(chiesto(), false, JSON.stringify(come));
  }
});

// ═════════════ la pagina ═════════════

const vero = () => JSON.parse(leggi('./finti/tutto-vero.json'));
const esempio = () => JSON.parse(leggi('./finti/tutto.json'));
const conInstallato = (ore = 3) => ({ ...vero(), installato: { spegniDopoOre: ore } });

test('viste: «Spegni» in Personalizza, con la frase corta e come riaccenderlo, solo nell\'installato', () => {
  const html = V.vistaPersonalizza(conInstallato(), ADESSO, {});
  const sezione = html.slice(html.indexOf('<section class="sezione sez-spegni"'));
  assert.ok(sezione.startsWith('<section class="sezione sez-spegni" data-k="spegni"><h2 class="titolo-sezione">Lo spegnimento</h2>'), 'l\'ultima sezione');
  assert.equal(leggibile(sezione).trim(), 'Lo spegnimento Chiusa la finestra resto acceso per rileggere le fonti; dopo 3 ore senza la finestra mi spengo da solo. ' +
    'Mi riaccendi dal collegamento sul Desktop o dal menu Start. Spegni');
  assert.match(sezione, /<button type="button" class="bottone" data-k="spegni" data-azione="spegni"><svg class="icona"[^>]*>.*?<\/svg><span>Spegni<\/span><\/button>/);
  // un'ora sola, e «mai»
  assert.match(leggibile(V.vistaPersonalizza(conInstallato(1), ADESSO, {})), /dopo un'ora senza la finestra mi spengo da solo\./);
  const mai = leggibile(V.vistaPersonalizza(conInstallato(0), ADESSO, {}));
  assert.match(mai, /Chiusa la finestra resto acceso per rileggere le fonti, finché non mi spegni da qui\. Mi riaccendi dal collegamento sul Desktop o dal menu Start\. Spegni/);
  assert.doesNotMatch(mai, /dopo \d|dopo un'ora/);
  // mentre la richiesta è in viaggio il pulsante è fermo; se non va, la frase del server sta lì
  assert.match(V.vistaPersonalizza(conInstallato(), ADESSO, { inCorso: { spegni: true } }), /data-azione="spegni" disabled>/);
  const sbaglio = V.vistaPersonalizza(conInstallato(), ADESSO, { errori: { spegni: 'Non riesco a spegnermi adesso: riprova fra un momento.' } });
  assert.match(sbaglio, /<span>Spegni<\/span><\/button><\/div><p class="errore" role="alert" data-k="errore">.*<span>Non riesco a spegnermi adesso: riprova fra un momento\.<\/span><\/p><\/section>$/);
  // fuori dall'installato (dati veri da terminale, dati di esempio) niente pulsante e niente frasi
  for (const d of [vero(), esempio(), { ...vero(), installato: null }, { ...vero(), installato: 'sì' }]) {
    const fuori = V.vistaPersonalizza(d, ADESSO, {});
    assert.doesNotMatch(fuori, /spegni|Spegni|spengo|menu Start/);
  }
});

test('viste: il benvenuto, alla fine, dice che resto acceso, quando mi spengo da solo e come mi spegni; solo nell\'installato', () => {
  const fine = (d) => V.benvenuto(d, ADESSO, { benvenuto: { passo: 'fine' } });
  assert.match(leggibile(fine(conInstallato())), /Nome, colori e home li cambi in «Personalizza»\. Quando chiudi la finestra resto acceso per rileggere le fonti; dopo 3 ore senza la finestra aperta mi spengo da solo\. Puoi spegnermi quando vuoi da «Personalizza», «Spegni»\. Comincia/);
  assert.match(fine(conInstallato()), /<li data-k="spegnimento">/);
  assert.match(leggibile(fine(conInstallato(5))), /dopo 5 ore senza la finestra aperta/);
  assert.match(leggibile(fine(conInstallato(0))), /Quando chiudi la finestra resto acceso per rileggere le fonti\. Puoi spegnermi quando vuoi da «Personalizza», «Spegni»\./);
  for (const d of [vero(), esempio()]) assert.doesNotMatch(fine(d), /spengo|Spegni/);
  // solo alla fine: negli altri passi no
  for (const passo of ['claude', 'configura']) assert.doesNotMatch(V.benvenuto(conInstallato(), ADESSO, { benvenuto: { passo } }), /spengo|Spegni/, passo);
  // le frasi pure
  assert.equal(V.fraseSpegnimento(3), 'Quando chiudi la finestra resto acceso per rileggere le fonti; dopo 3 ore senza la finestra aperta mi spengo da solo. Puoi spegnermi quando vuoi da «Personalizza», «Spegni».');
  assert.deepEqual([V.installatoDi(vero()), V.installatoDi(conInstallato()), V.installatoDi(conInstallato(0)), V.installatoDi({ installato: { spegniDopoOre: -2 } }), V.installatoDi({ installato: {} })],
    [null, { ore: 3 }, { ore: 0 }, { ore: 0 }, { ore: 0 }]);
});

test('viste: spento, la pagina dice che è spento, come riaccenderlo e di chiudere la finestra', () => {
  const d = { ...conInstallato(), aspetto: { assistente: 'Orsa <b>' } };
  const html = V.spento(d);
  assert.match(html, /^<div class="benvenuto-velo" data-k="velo"><\/div><div class="benvenuto spento" role="dialog" aria-modal="true" aria-labelledby="spento-titolo" data-k="spento">/);
  assert.match(html, /<h2 id="spento-titolo" tabindex="-1">Orsa &lt;b&gt; è spento\.<\/h2>/);
  assert.equal(leggibile(html).trim(), 'Orsa <b> è spento. Non rileggo più le fonti. Per riaccendermi apri l\'assistente dal collegamento sul Desktop o dal menu Start. Puoi chiudere questa finestra.');
  assert.doesNotMatch(html, /data-azione|<a |href=/, 'niente da premere: il pannello è spento');
});

test('viste sul Mac (il server manda «mac: true»): Launchpad, Dock e Terminale al posto di menu Start e PowerShell', () => {
  const mac = (d) => ({ ...d, mac: true });
  const riaccendi = 'da Launchpad, dal Dock o con Spotlight (Cmd+Spazio, poi il nome dell\'assistente)';
  // «Spegni» in Personalizza, e la pagina «spento»
  const sezione = (d) => leggibile(V.vistaPersonalizza(d, ADESSO, {}).split('<section class="sezione sez-spegni"')[1]);
  assert.match(sezione(mac(conInstallato())), new RegExp(`mi spengo da solo\\. Mi riaccendi ${riaccendi.replace(/[()+]/g, '\\$&')}\\. Spegni`));
  assert.equal(leggibile(V.spento(mac({ ...conInstallato(), aspetto: { assistente: 'Orsa' } }))).trim(),
    `Orsa è spento. Non rileggo più le fonti. Per riaccendermi apri l'assistente ${riaccendi}. Puoi chiudere questa finestra.`);
  assert.equal(V.fraseSpegnimentoCorta(0, true), `Chiusa la finestra resto acceso per rileggere le fonti, finché non mi spegni da qui. Mi riaccendi ${riaccendi}.`);
  // l'icona va anche nel Dock (con «desktop»: l'installato ha il file dell'icona)
  const icona = (d) => leggibile(V.vistaPersonalizza({ ...d, aspetto: { ...d.aspetto, desktop: true } }, ADESSO, {}));
  assert.match(icona(mac(conInstallato())), /La stessa icona va anche nel Dock, mentre l'assistente è aperto\./);
  assert.match(icona(conInstallato()), /collegamento del Desktop \(Windows può metterci un momento ad aggiornarla\)/, 'su Windows come prima');
  // il cervello: Claude Code che manca si installa dal Terminale con il comando per Mac; per entrare, il Terminale
  const passo = (d) => V.benvenuto(d, ADESSO, { benvenuto: { passo: 'claude' } });
  const senza = passo(mac({ ...conInstallato(), cervello: { acceso: false }, claudeCode: { trovato: false, collegato: false } }));
  assert.match(leggibile(senza), /apri il Terminale, incolla questo comando e premi Invio/);
  assert.match(senza, /<pre class="manifest comando-claude" data-k="comando-benv">curl -fsSL https:\/\/claude\.ai\/install\.sh \| bash<\/pre>/);
  assert.doesNotMatch(senza, /PowerShell|install\.ps1/);
  assert.match(passo({ ...conInstallato(), cervello: { acceso: false }, claudeCode: { trovato: false, collegato: false } }), /irm https:\/\/claude\.ai\/install\.ps1 \| iex/, 'su Windows come prima');
  assert.match(leggibile(passo(mac({ ...conInstallato(), cervello: { acceso: false }, claudeCode: { trovato: true, collegato: false } }))), /Si apre il Terminale con Claude Code: entra con il tuo account/);
  assert.match(leggibile(passo({ ...conInstallato(), cervello: { acceso: false }, claudeCode: { trovato: true, collegato: false } })), /Si apre PowerShell con Claude Code/, 'su Windows PowerShell');
  // niente «menu Start» né «PowerShell» in nessuna pagina del Mac
  for (const html of [V.vistaPersonalizza(mac(conInstallato()), ADESSO, {}), V.vistaCollega(mac(conInstallato()), ADESSO, {}), senza]) {
    assert.doesNotMatch(html, /menu Start|PowerShell/);
  }
});

test('app.js: «Spegni» va alla rotta, poi la pagina smette di chiedere, mostra «spento» e chiede di chiudere la finestra', () => {
  const app = leggi('../pannello/pubblico/app.js').replace(/^\s*\/\/.*$/gm, '');
  assert.match(app, /case 'spegni':\s+spegni\(\);/);
  assert.match(app, /await api\('\/api\/spegni', \{\}\);/);
  // spento: niente più richieste e niente «il pannello non risponde»
  assert.match(app, /function aggiorna\(\) \{\s+clearTimeout\(orologio\);\s+if \(stato\.spento\) return Promise\.resolve\(\);/);
  assert.match(app, /function programma\(\) \{\s+clearTimeout\(orologio\);\s+if \(stato\.spento\) return;/);
  assert.match(app, /if \(!errore \|\| stato\.spento\) \{/);
  // la pagina spenta sopra tutto, il resto fermo, e la finestra che si chiude
  assert.match(app, /applica\('sopra', nodi\.sopra, stato\.spento \? V\.spento\(stato\.dati\) : V\.benvenuto\(/);
  assert.match(app, /const modale = stato\.spento \|\|/);
  assert.match(app, /stato\.spento = true;[\s\S]*?disegna\(\);[\s\S]*?window\.close\(\);/);
});
