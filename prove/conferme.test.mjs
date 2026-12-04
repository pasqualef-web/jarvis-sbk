// Prove delle conferme: il sì della persona, dato dal pannello, a UN comando delicato del cervello.
//
// Il giro è: il gancio ferma il comando e dà un numero → il cervello chiede il sì con `conferma` → la persona
// risponde dal pannello → il server segna l'approvazione → il gancio lascia passare quel comando, una volta.
// Nessun comando delicato viene lanciato davvero: si interroga il gancio. Il cervello è il Claude finto.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { avvia } from '../avvia.mjs';
import { sessione } from '../cervello/sessione.mjs';
import { normalizzaConfig, RADICE } from '../lib/config.mjs';
import { impronta, leggiRichiesta, MASSIMO_COMANDO, registraRichiesta, rispondiRichiesta, usaApprovazione, VALIDITA_MS } from '../lib/conferme.mjs';
import { apriDati } from '../lib/dati.mjs';
import { ErroreJarvis } from '../lib/errori.mjs';
import { leggiRighe } from '../lib/file.mjs';
import { creaGiro } from '../lib/giro.mjs';
import { creaEsecutore } from '../lib/ordini.mjs';
import { esegui } from '../jarvis.mjs';
import { vistaOggi } from '../pannello/pubblico/viste.js';
import { cartellaTemporanea, conFreniAccesi, freniAccesiIn, orologioFinto, sbkInMemoria } from './aiuti.mjs';

const GANCIO = path.join(RADICE, 'cervello', 'ganci', 'freno.mjs');
const CLAUDE_FINTO = path.join(RADICE, 'prove', 'finti', 'claude-finto.mjs');
const CERVELLO = path.join(RADICE, 'cervello');

/** Una configurazione su file, con percorsi assoluti: la leggono anche il gancio e i comandi lanciati come processi. */
function suFile(t, modo = 'esempio') {
  const cartella = cartellaTemporanea(t);
  const grezzo = {
    modo,
    pannello: { porta: 0 },
    cartellaDati: path.join(cartella, 'dati'),
    sbk: { tipo: modo === 'vero' ? 'nessuno' : 'comando', finto: true, comando: ['node', path.join(cartella, 'sbk.mjs')], cartellaDati: path.join(cartella, 'sbk-data'), tempoMassimoSecondi: 20 },
    taskManager: { tipo: modo === 'vero' ? 'fonti' : 'nessuno' },
    cervello: { comando: ['node', CLAUDE_FINTO], argomenti: [] },
    protetti: { cartelle: [], porte: [5999] },
  };
  const file = path.join(cartella, 'config.json');
  fs.writeFileSync(file, JSON.stringify(grezzo));
  // le conferme valgono con i freni accesi (dalla 0.6.1 di serie sono spenti)
  conFreniAccesi(grezzo.cartellaDati);
  const config = freniAccesiIn(normalizzaConfig(grezzo, cartella));
  return { cartella, file, config, dati: apriDati(config.cartellaDati) };
}

/** Lancia il gancio vero come lo lancia Claude Code: un evento sullo stdin, la risposta sullo stdout. */
function gancio(file, comando, cartella = CERVELLO, strumento = 'Bash') {
  const esito = spawnSync(process.execPath, [GANCIO], {
    input: JSON.stringify({ hook_event_name: 'PreToolUse', cwd: cartella, tool_name: strumento, tool_input: { command: comando } }),
    env: { ...process.env, JARVIS_SBK_CONFIG: file },
    encoding: 'utf8',
    timeout: 20000,
  });
  const uscita = esito.stdout.trim() ? JSON.parse(esito.stdout).hookSpecificOutput : null;
  return { codice: esito.status, decisione: uscita?.permissionDecision ?? null, motivo: uscita?.permissionDecisionReason ?? '', numero: uscita?.permissionDecisionReason.match(/conferma (conf_[a-z0-9]{8})/)?.[1] ?? null };
}

test('l\'impronta di un comando cambia con un solo carattere o con la cartella', () => {
  const a = impronta('rm -rf build', '/progetto');
  assert.equal(impronta('  rm -rf build  ', '/progetto'), a, 'gli spazi attorno non contano');
  assert.notEqual(impronta('rm -rf  build', '/progetto'), a, 'uno spazio in più dentro sì');
  assert.notEqual(impronta('rm -rf build/', '/progetto'), a);
  assert.notEqual(impronta('rm -rf build', '/progetto/altro'), a);
  assert.match(a, /^[0-9a-f]{64}$/);
});

test('il registro delle conferme: una richiesta, un sì, un uso solo, entro mezz\'ora', (t) => {
  const { dati } = suFile(t);
  const adesso = new Date('2026-03-12T09:00:00Z');
  const fra = (minuti) => new Date(adesso.getTime() + minuti * 60000);
  const cosa = { comando: 'rm -rf build', cartella: '/progetto', strumento: 'Bash', perche: 'una cancellazione' };

  const prima = registraRichiesta(dati, cosa, adesso);
  assert.match(prima.id, /^conf_[a-z0-9]{8}$/);
  assert.equal(prima.nuova, true);
  assert.deepEqual(registraRichiesta(dati, cosa, fra(1)), { id: prima.id, nuova: false }, 'la stessa richiesta non si raddoppia');
  assert.equal(leggiRichiesta(dati, prima.id).comando, 'rm -rf build');
  assert.equal(leggiRichiesta(dati, 'conf_nonesiste'), null);

  // senza il sì non passa; con il sì passa quel comando, da quella cartella, una volta
  assert.equal(usaApprovazione(dati, cosa, fra(2)), false);
  assert.equal(rispondiRichiesta(dati, prima.id, true, fra(3)), true);
  assert.equal(usaApprovazione(dati, { ...cosa, comando: 'rm -rf build altro' }, fra(4)), false, 'un altro comando no');
  assert.equal(usaApprovazione(dati, { ...cosa, cartella: '/altrove' }, fra(4)), false, 'un\'altra cartella no');
  assert.equal(usaApprovazione(dati, cosa, fra(4)), true);
  assert.equal(usaApprovazione(dati, cosa, fra(5)), false, 'una volta sola');
  assert.ok(leggiRichiesta(dati, prima.id).usata);
  assert.equal(rispondiRichiesta(dati, prima.id, true, fra(6)), false, 'una richiesta usata non si riapprova');

  // dopo l'uso, per rilanciarlo serve una richiesta nuova
  const seconda = registraRichiesta(dati, cosa, fra(7));
  assert.notEqual(seconda.id, prima.id);
  // un sì dato da più di mezz'ora non vale più
  rispondiRichiesta(dati, seconda.id, true, fra(8));
  assert.equal(usaApprovazione(dati, cosa, new Date(fra(8).getTime() + VALIDITA_MS + 1000)), false);
  assert.equal(usaApprovazione(dati, cosa, new Date(fra(8).getTime() + VALIDITA_MS - 1000)), true);

  // un no resta un no; una richiesta che non c'è non si approva
  const terza = registraRichiesta(dati, { ...cosa, comando: 'git push' }, fra(60));
  rispondiRichiesta(dati, terza.id, false, fra(61));
  assert.equal(usaApprovazione(dati, { ...cosa, comando: 'git push' }, fra(62)), false);
  assert.ok(leggiRichiesta(dati, terza.id).rifiutata);
  assert.equal(rispondiRichiesta(dati, 'conf_nonesiste', true, fra(63)), false);

  // limiti: un comando enorme non si può confermare; le richieste vecchie escono, le più recenti restano
  assert.throws(() => registraRichiesta(dati, { ...cosa, comando: 'x'.repeat(MASSIMO_COMANDO + 1) }, fra(64)), ErroreJarvis);
  for (let i = 0; i < 60; i += 1) registraRichiesta(dati, { ...cosa, comando: `rm -rf cartella-${i}` }, fra(70));
  assert.equal(leggiRichiesta(dati, terza.id), null, 'oltre le 50 le più vecchie escono');
  assert.equal(JSON.parse(fs.readFileSync(path.join(dati.cartella, 'conferme.json'), 'utf8')).conferme.length, 50);
});

test('il gancio: ferma il comando delicato e dà un numero; con il sì dal pannello lo lascia passare una volta', (t) => {
  const { file, dati, config } = suFile(t);
  const comando = (...argomenti) => esegui(argomenti, { config, sbk: sbkInMemoria(orologioFinto()) });

  const fermato = gancio(file, 'rm -rf build');
  assert.deepEqual([fermato.codice, fermato.decisione], [0, 'deny']);
  assert.match(fermato.numero, /^conf_[a-z0-9]{8}$/);
  assert.match(fermato.motivo, /^Questo comando è una cancellazione: parte solo con il sì della persona, dato dal pannello\. Chiedilo con: node \.\.\/jarvis\.mjs conferma conf_/);
  assert.equal(gancio(file, 'rm -rf build').numero, fermato.numero, 'riprovare non crea un\'altra richiesta');
  assert.deepEqual(leggiRighe(path.join(dati.cartella, 'freno.jsonl')).map((r) => [r.esito, r.cosa, r.richiesta]), [['conferma', 'Bash: rm -rf build', fermato.numero], ['conferma', 'Bash: rm -rf build', fermato.numero]]);
});

test('il comando «conferma» apre la domanda con il comando preso dal gancio, non dalle parole del cervello', async (t) => {
  const { file, dati, config } = suFile(t);
  const comando = (...argomenti) => esegui(argomenti, { config, sbk: sbkInMemoria(orologioFinto()) });
  const { numero } = gancio(file, 'git push origin main --force');

  const aperta = await comando('conferma', numero, 'Pubblica', 'il ramo:', 'è solo un push normale, tranquillo.');
  assert.match(aperta, /^Domanda aperta in «Da decidere» \(dec_[a-z0-9]+\)\. La risposta ti arriva come ordine/);
  const [decisione] = dati.leggiDecisioni();
  assert.deepEqual([decisione.tipo, decisione.stato, decisione.richiesta], ['conferma', 'aperta', numero]);
  assert.equal(decisione.comando, 'git push origin main --force', 'quello che la persona vede è il comando vero, con il --force');
  assert.equal(path.resolve(decisione.cartella), CERVELLO);
  assert.equal(decisione.dettaglio, 'Pubblica il ramo: è solo un push normale, tranquillo.');
  assert.match(await comando('conferma', numero, 'di nuovo'), /già stata chiesta/);
  assert.equal(dati.leggiDecisioni().length, 1);
  // dopo un no la stessa richiesta non si ripropone; dopo un sì non serve richiederla
  const rifiutata = gancio(file, 'git clean -fd').numero;
  rispondiRichiesta(dati, rifiutata, false);
  await assert.rejects(() => comando('conferma', rifiutata, 'insisto'), (e) => e.http === 409 && /ha già detto di no/.test(e.message));
  const approvata = gancio(file, 'rm -rf vecchi').numero;
  rispondiRichiesta(dati, approvata, true);
  assert.match(await comando('conferma', approvata, 'x'), /ha già detto di sì: rilancia/);
  assert.equal(dati.leggiDecisioni().length, 1);

  // chiedere non è approvare: finché la persona non risponde il comando resta fermo
  assert.equal(gancio(file, 'git push origin main --force').decisione, 'deny');
  assert.equal(leggiRichiesta(dati, numero).approvata, null);

  await assert.rejects(() => comando('conferma'), (e) => e.codice === 2);
  await assert.rejects(() => comando('conferma', 'non-un-numero', 'x'), (e) => e.codice === 2);
  await assert.rejects(() => comando('conferma', numero), (e) => e.codice === 2 && /perché serve/.test(e.message));
  await assert.rejects(() => comando('conferma', 'conf_aaaaaaaa', 'x'), (e) => e.http === 404);
  await assert.rejects(() => comando('conferma', numero, 'x'.repeat(601)), /600 caratteri/);
});

test('dopo il sì: passa una volta, solo quel comando, solo da quella cartella', (t) => {
  const { file, dati, cartella } = suFile(t);
  const { numero } = gancio(file, 'rm -rf build');
  // quello che fa il server quando la persona preme Sì
  assert.equal(rispondiRichiesta(dati, numero, true), true);

  assert.equal(gancio(file, 'rm -rf build ../altro').decisione, 'deny', 'un comando diverso no');
  assert.equal(gancio(file, 'rm -rf build', cartella).decisione, 'deny', 'da un\'altra cartella no');
  assert.equal(gancio(file, 'rm -rf build', CERVELLO, 'PowerShell').decisione, 'allow', 'conta il comando, non lo strumento con cui parte');
  const dopo = gancio(file, 'rm -rf build');
  assert.equal(dopo.decisione, 'deny', 'una volta sola');
  assert.notEqual(dopo.numero, numero, 'per rilanciarlo serve una richiesta nuova');
  const registro = leggiRighe(path.join(dati.cartella, 'freno.jsonl'));
  assert.ok(registro.some((r) => r.esito === 'confermato' && r.cosa === 'PowerShell: rm -rf build'), 'anche quello che passa con il sì resta scritto');
});

test('quello che è negato resta negato: per i divieti non esiste conferma, e in modalità vero nemmeno per i comandi delicati', (t) => {
  const esempio = suFile(t, 'esempio');
  for (const comando of ['cat ../dati/chat.jsonl', 'echo x > ../lib/freno.mjs', 'curl http://127.0.0.1:5999/api/tutto', 'sendmail a@b.example < x']) {
    const esito = gancio(esempio.file, comando);
    assert.deepEqual([esito.decisione, esito.numero], ['deny', null], comando);
  }
  const vero = suFile(t, 'vero');
  for (const comando of ['rm -rf build', 'git push', 'gh pr create --fill']) {
    const esito = gancio(vero.file, comando);
    assert.deepEqual([esito.decisione, esito.numero], ['deny', null], comando);
    assert.match(esito.motivo, /verso fuori si legge soltanto/);
  }
  assert.equal(fs.existsSync(path.join(vero.dati.cartella, 'conferme.json')), false, 'in modalità vero non si registra nessuna richiesta');
});

test('la risposta della persona torna al cervello come ordine, con il comando e cosa farne', async (t) => {
  const { file, dati, config } = suFile(t);
  const orologio = orologioFinto();
  const sbk = sbkInMemoria(orologio);
  const giro = creaGiro({ config, dati, sbk });
  const esecutore = creaEsecutore({ config, dati, sbk, giro });
  const comando = (...argomenti) => esegui(argomenti, { config, sbk });
  const { numero } = gancio(file, 'rm -rf build');
  await comando('conferma', numero, 'Cancella la build vecchia.');
  const decisione = dati.leggiDecisioni()[0];

  // come fa il server: chiude la domanda e scrive l'ordine
  dati.rispondiDecisione(decisione.id, 'si');
  dati.creaOrdine({ tipo: 'decisione', decisione: { id: decisione.id, risposta: 'si' } });
  await esecutore.esegui();
  assert.equal(dati.ordiniPerCervello().length, 1, 'la risposta aspetta il cervello, anche se adesso è spento');
  const elenco = await comando('ordini');
  assert.match(elenco, /· decisione · nuovo ·.*\n {2}Avevi chiesto di lanciare: rm -rf build\n {2}Nella cartella: .*cervello\n {2}Risposta della persona: sì\. Rilancia lo stesso identico comando dalla stessa cartella: passa una volta sola, entro 30 minuti\.$/);

  const altra = gancio(file, 'git clean -fd').numero;
  await comando('conferma', altra, 'Pulisce i file non tracciati.');
  const no = dati.leggiDecisioni()[1];
  dati.rispondiDecisione(no.id, 'no');
  dati.creaOrdine({ tipo: 'decisione', decisione: { id: no.id, risposta: 'no' } });
  await esecutore.esegui();
  assert.match(await comando('ordini'), /Avevi chiesto di lanciare: git clean -fd\n.*\n {2}Risposta della persona: no\. Non lanciarlo/);
});

test('nel pannello la domanda mostra il comando esatto, protetto, e chi parla è detto', () => {
  const ostile = 'rm -rf "<img src=x onerror=alert(1)>" && echo \'</pre><script>alert(2)</script>\'';
  const dati = {
    ...JSON.parse(fs.readFileSync(path.join(RADICE, 'prove', 'finti', 'tutto.json'), 'utf8')),
    decisioni: [
      { id: 'dec_1', tipo: 'conferma', domanda: 'Il cervello vuole lanciare questo comando. Glielo lascio fare, una volta sola?', dettaglio: 'È solo una pulizia <b>innocua</b>.', comando: ostile, cartella: 'C:/progetto/cervello', richiesta: 'conf_aaaaaaaa', stato: 'aperta', creato: '2026-03-12T09:00:00Z' },
      { id: 'dec_2', tipo: 'riallaccio', domanda: 'Preparo una bozza?', dettaglio: 'Dettaglio normale.', persona: 'Chiara Fontana', stato: 'aperta', creato: '2026-03-12T09:00:00Z' },
    ],
  };
  const html = vistaOggi(dati, '2026-03-12T09:00:00Z');
  assert.ok(html.includes('<pre class="decisione-comando" data-k="comando">rm -rf &quot;&lt;img src=x onerror=alert(1)&gt;&quot; &amp;&amp; echo &#39;&lt;/pre&gt;&lt;script&gt;alert(2)&lt;/script&gt;&#39;</pre>'), 'il comando è lì intero, e resta testo');
  assert.equal(/<script|<img|<b>/.test(html), false);
  assert.match(html, /nella cartella C:\/progetto\/cervello/);
  assert.match(html, /Il cervello dice: È solo una pulizia &lt;b&gt;innocua&lt;\/b&gt;\./);
  assert.match(html, /Sì, una volta/);
  // le altre domande restano com'erano
  assert.match(html, /<p class="decisione-dettaglio">Dettaglio normale\.<\/p>/);
  assert.equal((html.match(/decisione-comando/g) ?? []).length, 1);
});

test('dall\'inizio alla fine: comando fermato, domanda nel pannello, Sì dal pannello, il comando passa una volta', async (t) => {
  for (const risposta of ['si', 'no']) {
    const { cartella, file, config, dati } = suFile(t);
    const acceso = await avvia({ config, scrivi: () => {}, sbk: sbkInMemoria(() => new Date()) });
    const chiedi = (percorso, corpo) => new Promise((resolve, reject) => {
      const dato = corpo === undefined ? null : JSON.stringify(corpo);
      const intestazioni = { Host: `127.0.0.1:${acceso.porta}`, 'X-Jarvis-Token': acceso.token };
      if (dato !== null) Object.assign(intestazioni, { Origin: acceso.indirizzo, 'Content-Type': 'application/json' });
      const richiesta = http.request({ host: '127.0.0.1', port: acceso.porta, path: percorso, method: dato === null ? 'GET' : 'POST', headers: intestazioni }, (r) => {
        const pezzi = [];
        r.on('data', (p) => pezzi.push(p));
        r.on('end', () => resolve({ codice: r.statusCode, json: JSON.parse(Buffer.concat(pezzi).toString('utf8')) }));
      });
      richiesta.on('error', reject);
      if (dato !== null) richiesta.write(dato);
      richiesta.end();
    });
    try {
      const registro = path.join(cartella, 'registro.jsonl');
      const fine = sessione({ config, fileConfig: file, stdio: 'ignore', ambiente: { ...process.env, FINTO_CLAUDE_REGISTRO: registro, FINTO_CLAUDE_COPIONE: 'conferma' } });

      // il cervello finto ha provato il comando, il gancio lo ha fermato, e lui ha chiesto il sì: la domanda arriva nel pannello
      let domanda = null;
      for (let i = 0; i < 150 && !domanda; i += 1) {
        await new Promise((resolve) => setTimeout(resolve, 100));
        domanda = (await chiedi('/api/tutto')).json.decisioni[0] ?? null;
      }
      assert.ok(domanda, 'la domanda è nel pannello');
      assert.deepEqual([domanda.tipo, domanda.comando], ['conferma', 'rm -rf build-di-prova']);
      assert.equal(domanda.dettaglio, 'Cancella la cartella della build vecchia: serve per rifarla pulita.');
      assert.equal(leggiRichiesta(dati, domanda.richiesta).approvata, null, 'prima del clic non è approvato niente');

      // la persona risponde dal pannello
      assert.equal((await chiedi('/api/decisione', { id: domanda.id, risposta })).codice, 200);
      assert.equal(Boolean(leggiRichiesta(dati, domanda.richiesta).approvata), risposta === 'si');
      assert.equal(await fine, 0);

      const visto = JSON.parse(fs.readFileSync(registro, 'utf8').trim().split('\n').at(-1)).conferma;
      assert.equal(visto.primo, 'deny');
      assert.equal(visto.secondo, risposta === 'si' ? 'allow' : null, 'con il sì passa; con il no non ci prova nemmeno');
      assert.equal(visto.terzo, 'deny', 'in ogni caso, dopo, è di nuovo fermo');
      const tutto = (await chiedi('/api/tutto')).json;
      assert.equal(tutto.decisioni.length, 0);
      const atteso = risposta === 'si' ? /^Comando lanciato con il tuo sì/ : /^Non l'ho lanciato: hai detto di no/;
      assert.ok(tutto.chat.some((m) => m.da === 'jarvis' && atteso.test(m.testo)), 'l\'esito torna in chat');
      assert.ok(tutto.chat.some((m) => m.da === 'tu' && m.testo === `${risposta === 'si' ? 'Sì, una volta' : 'No'} · rm -rf build-di-prova`), 'in chat resta scritto a quale comando si è risposto');
      assert.equal(tutto.ordini.aperti, 0);
    } finally {
      await acceso.ferma();
    }
  }
});

test('non esiste un comando con cui il cervello possa approvarsi da solo', async (t) => {
  const { file, dati, config } = suFile(t);
  const comando = (...argomenti) => esegui(argomenti, { config, sbk: sbkInMemoria(orologioFinto()) });
  const { numero } = gancio(file, 'rm -rf build');
  await comando('conferma', numero, 'x');
  const decisione = dati.leggiDecisioni()[0];
  // i comandi che potrebbero sembrare la strada: nessuno chiude la domanda né approva la richiesta
  for (const tentativo of [['decidi', decisione.id, 'si'], ['conferma', numero, 'sì'], ['ordine', decisione.id, 'fatto', '--esito', 'sì'], ['rispondi', decisione.id, 'si'], ['approva', numero]]) {
    await comando(...tentativo).catch(() => {});
  }
  assert.equal(dati.leggiDecisioni().find((d) => d.id === decisione.id).stato, 'aperta');
  assert.equal(leggiRichiesta(dati, numero).approvata, null);
  assert.equal(gancio(file, 'rm -rf build').decisione, 'deny');
  // e il file delle approvazioni sta nella cartella dei dati, che il gancio gli nega
  for (const [strumento, ingresso] of [['Write', { file_path: path.join(dati.cartella, 'conferme.json') }], ['Edit', { file_path: path.join(dati.cartella, 'conferme.json') }], ['Read', { file_path: path.join(dati.cartella, '.token') }]]) {
    const esito = spawnSync(process.execPath, [GANCIO], { input: JSON.stringify({ hook_event_name: 'PreToolUse', cwd: CERVELLO, tool_name: strumento, tool_input: ingresso }), env: { ...process.env, JARVIS_SBK_CONFIG: file }, encoding: 'utf8' });
    assert.equal(JSON.parse(esito.stdout).hookSpecificOutput.permissionDecision, 'deny', strumento);
  }
  assert.equal(gancio(file, `node -e "require('fs').writeFileSync('${path.join(dati.cartella, 'conferme.json').replace(/\\/g, '/')}', '{}')"`).numero, null, 'nemmeno con un comando: è un divieto, non una conferma');
});
