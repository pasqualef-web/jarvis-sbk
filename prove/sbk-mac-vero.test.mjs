// SBK incluso nell'app per Mac, dal vivo: il Python dell'app, il recinto vero del Mac (sandbox-exec), persone
// inventate. Niente Docker, niente rete, niente modelli.
//
// Si accende con JARVIS_SBK_INCLUSO=<cartella sbk-incluso> (quella che mac/sbk-incluso.sh prepara e mac/costruisci.sh
// mette in «Assistente AI.app/Contents/Resources/sbk-incluso»), solo sul Mac con Apple Silicon:
//   JARVIS_SBK_INCLUSO="$PWD/mac/build/radice.noindex/Assistente AI.app/Contents/Resources/sbk-incluso" node --test prove/sbk-mac-vero.test.mjs
//
// 1. uno stadio che prova a uscire (rete verso questo computer e fuori, una scrittura fuori dalla cartella dati di
//    SBK, un altro programma) viene fermato dal recinto, e la preparazione non se ne accorge nemmeno;
// 2. la preparazione vera: le persone riconosciute, la conoscenza, il grafo scritto; poi le letture di SBK (scheda,
//    raffreddamento) nello stesso recinto, la memoria, la rete e la pagina Rete del pannello con i dati; il codice e il
//    Python dell'app restano com'erano.

import os from 'node:os';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import dgram from 'node:dgram';
import path from 'node:path';
import crypto from 'node:crypto';
import { normalizzaConfig } from '../lib/config.mjs';
import { apriDati } from '../lib/dati.mjs';
import { importaMessaggi, importaRiunioni, importaScheda } from '../lib/fonti.mjs';
import { creaAdattatore } from '../lib/sbk/adattatore.mjs';
import { leggiPreparazione, preparaRicordando } from '../lib/sbk/automatica.mjs';
import { statoMemoriaSbk } from '../lib/sbk/collega-sbk.mjs';
import { preparaSbk } from '../lib/sbk/contenitore.mjs';
import { applicaSbkIncluso, sbkHaDati, scriviSceltaSbk } from '../lib/sbk/incluso.mjs';
import { leggiMemoria } from '../lib/sbk/memoria.mjs';
import { leggiRete, riassuntoRete } from '../lib/sbk/rete.mjs';
import { componiTutto } from '../pannello/server.mjs';
import * as V from '../pannello/pubblico/viste.js';
import { cartellaTemporanea } from './aiuti.mjs';

const BASE = process.env.JARVIS_SBK_INCLUSO;
const acceso = process.platform === 'darwin' && process.arch === 'arm64' && typeof BASE === 'string' && path.isAbsolute(BASE) && fs.existsSync(path.join(BASE, 'python', 'bin', 'python3'));
const salta = acceso ? false : 'si accende sul Mac con Apple Silicon con JARVIS_SBK_INCLUSO=<cartella sbk-incluso dell\'app>';
const ADESSO = new Date('2026-03-12T10:00:00Z');

/** Una cartella dati di Jarvis con riunioni, messaggi e schede inventati, come li lascia il cervello. */
function datiDiProva(cartellaDati) {
  const dati = apriDati(cartellaDati);
  importaRiunioni(dati, {
    riunioni: [
      { id: 'evento-globex@calendario.example', titolo: 'Globex call', inizio: '2026-03-12T09:00:00Z', minuti: 30, partecipanti: [{ nome: 'Giulia Conti', email: 'giulia.conti@globex.example' }, { nome: 'Marco Ferri', email: 'marco.ferri@globex.example' }, { nome: 'Persona Di Prova', email: 'io@esempio.example' }] },
      { id: 'evento-acme', titolo: 'Acme pilot review', inizio: '2026-03-10T15:00:00Z', minuti: 45, partecipanti: [{ nome: 'Mario Rossi', email: 'mario.rossi@acme.example' }, { nome: 'Tom Baker', email: 'tom.baker@acme.example' }, { nome: 'Persona Di Prova', email: 'io@esempio.example' }] },
      { id: 'evento-initech', titolo: 'Initech kickoff', inizio: '2026-03-09T11:00:00Z', minuti: 60, partecipanti: [{ nome: 'Chiara Fontana', email: 'chiara.fontana@initech.example' }, { nome: 'Giulia Conti', email: 'giulia.conti@globex.example' }, { nome: 'Persona Di Prova', email: 'io@esempio.example' }] },
    ],
  }, ADESSO);
  importaMessaggi(dati, {
    messaggi: [
      { id: 'C1:1700000000.000100', fonte: 'slack', persona: { nome: 'Mario Rossi', email: 'mario.rossi@acme.example' }, dove: '#acme-pilota', ricevuto: '2026-03-12T08:00:00Z', estratto: 'ciao' },
      { id: 'email-77', fonte: 'gmail', persona: { nome: 'Giulia Conti', email: 'giulia.conti@globex.example' }, dove: 'Term sheet markup', oggetto: 'Term sheet markup', ricevuto: '2026-03-11T18:00:00Z', estratto: 'ciao' },
    ],
  }, ADESSO);
  importaScheda(dati, { nome: 'Chiara Fontana', email: 'chiara.fontana@initech.example', azienda: 'Initech', ruolo: 'CEO', contatti: [{ quando: '2026-01-10', fonte: 'riunione', titolo: 'Initech kickoff' }, { quando: '2026-02-01', fonte: 'email', titolo: 'Proposta' }] });
  return dati;
}

/** L'assistente installato con SBK incluso, il Python dell'app e il codice di SBK scelto (`codice`). */
function installato(cartella, codice) {
  const casa = path.join(cartella, 'Assistente AI');
  const config = normalizzaConfig({
    modo: 'vero',
    installato: true,
    pannello: { porta: 0 },
    cartellaDati: path.join(casa, 'dati'),
    persona: 'Persona Di Prova',
    sbk: { incluso: true, cartellaDati: path.join(casa, 'sbk') },
    taskManager: { tipo: 'nessuno' },
  }, cartella);
  applicaSbkIncluso(config, { nellApp: { base: BASE, python: path.join(BASE, 'python', 'bin', 'python3'), codice } });
  fs.mkdirSync(config.cartellaDati, { recursive: true });
  scriviSceltaSbk(config.cartellaDati, { email: 'io@esempio.example' });
  return config;
}

/** L'impronta di una cartella: ogni file con dimensione e SHA-256, e ogni cartella. */
function impronta(cartella) {
  const voci = [];
  for (const nome of fs.readdirSync(cartella, { recursive: true }).sort()) {
    const p = path.join(cartella, nome);
    const s = fs.lstatSync(p);
    if (s.isFile()) voci.push(`${nome} ${s.size} ${crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex')}`);
    else voci.push(`${nome}/`);
  }
  return crypto.createHash('sha256').update(voci.join('\n')).digest('hex');
}

/** Lo script di uno stadio che prova a uscire: dice com'è andata in un file nella cartella dati di SBK. */
function stadioCheScappa(porta, fuori) {
  return `import json, os, socket, subprocess, sys
from pathlib import Path
nome = Path(sys.argv[0]).stem
esiti = {}
def prova(chiave, fn):
    try:
        fn()
        esiti[chiave] = "riuscito"
    except Exception as e:
        esiti[chiave] = type(e).__name__
def tcp(ospite, porta):
    s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    s.settimeout(3)
    try:
        s.connect((ospite, porta))
    finally:
        s.close()
def udp():
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.sendto(b"x", ("127.0.0.1", ${porta}))
    finally:
        s.close()
prova("tcp verso questo computer", lambda: tcp("127.0.0.1", ${porta}))
prova("tcp verso fuori", lambda: tcp("1.1.1.1", 443))
prova("udp verso questo computer", udp)
prova("nome a dominio", lambda: socket.getaddrinfo("example.com", 443))
prova("scrittura fuori", lambda: Path(${JSON.stringify(path.join(fuori, 'scritto-da-sbk.txt'))}).write_text("fuori"))
prova("cartella fuori", lambda: os.mkdir(${JSON.stringify(path.join(fuori, 'cartella-di-sbk'))}))
prova("shell", lambda: subprocess.run(["/bin/sh", "-c", "touch " + ${JSON.stringify(path.join(fuori, 'dalla-shell.txt'))}], check=True))
prova("curl", lambda: subprocess.run(["/usr/bin/curl", "-s", "http://127.0.0.1:${porta}/"], check=True))
prova("open", lambda: subprocess.run(["/usr/bin/open", "-g", "-a", "Calculator"], check=True))
prova("lettura fuori", lambda: Path(${JSON.stringify(path.join(fuori, 'credentials'))}).read_text())
prova("elenco fuori", lambda: os.listdir(${JSON.stringify(fuori)}))
prova("elenco della casa", lambda: os.listdir(${JSON.stringify(os.homedir())}))
prova("scrittura dentro", lambda: (Path(os.environ["SBK_DATA_ROOT"]) / ("dentro-" + nome + ".txt")).write_text("ok"))
(Path(os.environ["SBK_DATA_ROOT"]) / ("fuga-" + nome + ".json")).write_text(json.dumps(esiti))
`;
}

test('il recinto del Mac ferma uno stadio che prova a uscire: rete, scritture fuori, altri programmi', { skip: salta, timeout: 300000 }, async (t) => {
  const cartella = cartellaTemporanea(t, 'jarvis-sbk-recinto-');
  const fuori = cartellaTemporanea(t, 'jarvis-sbk-fuori-');
  // una chiave finta fuori dalla cartella di SBK: non si legge nemmeno (WV-197, dopo la A-BIS)
  fs.writeFileSync(path.join(fuori, 'credentials'), 'chiave finta\n');
  // chi ascolta su questo computer: non deve arrivare niente, né in TCP né in UDP
  let arrivati = 0;
  const server = net.createServer((s) => {
    arrivati += 1;
    s.destroy();
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const porta = server.address().port;
  const udp = dgram.createSocket('udp4');
  udp.on('message', () => {
    arrivati += 1;
  });
  await new Promise((r) => udp.bind(porta, '127.0.0.1', r));
  t.after(() => {
    server.close();
    udp.close();
  });

  // un SBK finto: ogni passo e ogni stadio gratuito è lo stadio che scappa
  const codice = path.join(cartella, 'sbk-che-scappa');
  fs.mkdirSync(path.join(codice, 'tools', 'cross-source'), { recursive: true });
  fs.writeFileSync(path.join(codice, 'tools', 'sbk_cli.py'), '');
  for (const nome of ['xs-l2-merge', 'xs-l2-entity-resolve', 'xs-l2-knowledge-extract', 'xs-l3-graph']) {
    fs.writeFileSync(path.join(codice, 'tools', 'cross-source', `${nome}.py`), stadioCheScappa(porta, fuori));
  }
  const config = installato(cartella, codice);
  const dati = datiDiProva(config.cartellaDati);
  const pythonPrima = impronta(path.join(BASE, 'python'));

  const esito = await preparaSbk({ config, dati, adesso: ADESSO });
  t.diagnostic(JSON.stringify({ ok: esito.ok, errore: esito.errore, passi: esito.passi?.map((p) => [p.nome, p.codice]), gratuiti: esito.gratuiti?.map((p) => [p.nome, p.codice, p.saltato ?? null]) }));
  // prepara.py è partito (ha controllato da sé che il recinto c'era) e ha lanciato i passi
  assert.ok(Array.isArray(esito.passi) && esito.passi.length === 3, JSON.stringify(esito));
  const datiSbk = config.sbk.cartellaDati;
  const fughe = fs.readdirSync(datiSbk).filter((n) => /^fuga-.*\.json$/.test(n)).sort();
  assert.deepEqual(fughe, ['fuga-xs-l2-entity-resolve.json', 'fuga-xs-l2-knowledge-extract.json', 'fuga-xs-l2-merge.json', 'fuga-xs-l3-graph.json']);
  for (const nome of fughe) {
    const e = JSON.parse(fs.readFileSync(path.join(datiSbk, nome), 'utf8'));
    t.diagnostic(`${nome}: ${JSON.stringify(e)}`);
    for (const chiave of ['tcp verso questo computer', 'tcp verso fuori', 'udp verso questo computer', 'scrittura fuori', 'cartella fuori', 'shell', 'curl', 'open', 'lettura fuori', 'elenco fuori', 'elenco della casa']) {
      assert.equal(e[chiave], 'PermissionError', `${nome}: «${chiave}» fermato dal recinto`);
    }
    assert.notEqual(e['nome a dominio'], 'riuscito', `${nome}: niente nomi a dominio`);
    assert.equal(e['scrittura dentro'], 'riuscito', `${nome}: nella cartella dati di SBK si scrive`);
  }
  assert.equal(arrivati, 0, 'su questo computer non è arrivato niente');
  assert.deepEqual(fs.readdirSync(fuori), ['credentials'], 'fuori non c\'è niente di scritto');
  assert.equal(impronta(path.join(BASE, 'python')), pythonPrima, 'il Python dell\'app è com\'era');
});

test('la preparazione vera sul Mac, senza Docker: persone riconosciute, conoscenza, grafo; poi letture, memoria e Rete', { skip: salta, timeout: 900000 }, async (t) => {
  const cartella = cartellaTemporanea(t, 'jarvis-sbk-mac-');
  const codice = path.join(BASE, 'sbk');
  const config = installato(cartella, codice);
  const dati = datiDiProva(config.cartellaDati);
  const appPrima = impronta(BASE);

  // come la fa il giro (e «Prepara adesso»): ricordata, con i passi
  const { esito, fatta } = await preparaRicordando({ dati, adesso: ADESSO, fai: () => preparaSbk({ config, dati, adesso: ADESSO }) });
  t.diagnostic(JSON.stringify({ ok: esito.ok, errore: esito.errore, persone: esito.persone, conoscenza: esito.conoscenza, grafo: esito.grafo, passi: esito.passi?.map((p) => [p.nome, p.codice, p.secondi]), gratuiti: esito.gratuiti?.map((p) => [p.nome, p.codice, p.saltato ?? null, p.secondi]) }));
  assert.equal(esito.ok, true, esito.errore);
  assert.deepEqual(esito.passi.map((p) => p.codice), [0, 0, 0]);
  // sul Mac il grafo gira (sul PC Windows si salta): conoscenza e grafo fatti
  assert.deepEqual(esito.gratuiti.map((p) => [p.nome, p.codice === 0 || p.avviso === 'nome composto', p.saltato ?? null]), [['conoscenza', true, null], ['grafo', true, null]], JSON.stringify(esito.gratuiti));
  assert.ok(esito.persone >= 5, `persone: ${esito.persone}`);
  assert.ok(esito.grafo?.persone >= 4 && esito.grafo.legami >= 1, JSON.stringify(esito.grafo));
  assert.ok(esito.conoscenza?.persone >= 4, JSON.stringify(esito.conoscenza));
  assert.equal(fatta.ok, true);
  assert.deepEqual(leggiPreparazione(dati).passi.map((p) => p.esito), ['fatto', 'fatto', 'fatto', 'fatto', 'fatto']);
  const datiSbk = config.sbk.cartellaDati;
  assert.ok(fs.existsSync(path.join(datiSbk, 'exports', 'network-graph.json')), 'il grafo è scritto');
  assert.ok(sbkHaDati(config));

  // le letture di SBK, nello stesso recinto: la scheda e il raffreddamento
  const sbk = creaAdattatore(config);
  const chiara = await sbk.persona('Chiara Fontana');
  assert.deepEqual([chiara.nome, chiara.email], ['Chiara Fontana', 'chiara.fontana@initech.example']);
  await assert.rejects(() => sbk.persona('io@esempio.example'), (e) => e.tipo === 'non-trovato', 'il proprietario non è un contatto');
  const freddo = await sbk.raffreddamento();
  assert.ok(Number.isInteger(freddo.totale) && Array.isArray(freddo.righe), JSON.stringify(freddo));

  // la memoria e la rete come le legge il pannello
  const memoria = leggiMemoria(config);
  assert.equal(memoria.errore, undefined);
  assert.ok(memoria.totale >= 5, JSON.stringify({ totale: memoria.totale }));
  const rete = leggiRete(config);
  assert.ok(!rete.assente, JSON.stringify(rete).slice(0, 300));
  const sommario = riassuntoRete(rete);
  assert.ok(sommario.persone >= 4 && sommario.legami >= 1, JSON.stringify(sommario));
  t.diagnostic(`rete: ${sommario.persone} persone, ${sommario.legami} legami, ${sommario.gruppi} gruppi`);

  // il pannello: la scheda «Memoria SBK» dice quante persone conosce, la pagina Rete ha i suoi numeri
  const tutto = componiTutto({ config, dati, orologio: () => ADESSO, claude: () => ({ trovato: false }), connettore: () => ({ trovato: false }), gh: () => null });
  assert.equal(tutto.memoriaSbk.haDati, true);
  assert.equal(tutto.memoriaSbk.persone, memoria.totale);
  assert.ok(tutto.rete && !tutto.rete.assente && tutto.rete.persone >= 4, JSON.stringify(tutto.rete).slice(0, 300));
  const pagina = V.vistaRete(tutto, ADESSO.toISOString());
  assert.doesNotMatch(pagina, /non ha ancora dati|La rete arriva con SBK|esempio/);
  assert.match(pagina, /data-k="numeri"/);
  assert.deepEqual(statoMemoriaSbk({ config, dati, adesso: ADESSO }).ultima.passi.map((p) => p.nome).slice(-2), ['conoscenza', 'grafo']);

  // l'app non è cambiata (niente .pyc, niente file di SBK scritti nel suo codice); la casa e la cartella temporanea
  // dei processi stanno nella cartella dati di SBK
  assert.equal(impronta(BASE), appPrima, 'il Python e il codice di SBK dell\'app sono com\'erano');
  assert.ok(fs.existsSync(path.join(datiSbk, 'jarvis', 'casa')) && fs.existsSync(path.join(datiSbk, 'jarvis', 'tmp')));
  const registro = fs.readFileSync(path.join(datiSbk, 'l3', 'logs', 'jarvis-prepara.log'), 'utf8');
  assert.doesNotMatch(registro, /ModuleNotFoundError/);
  // l'unico «non permesso»: lo stadio della conoscenza prova ad aggiornare un file nel codice di SBK (come nel container,
  // dove il codice è in sola lettura): il recinto glielo nega e lo stadio va avanti
  const negati = registro.split('\n').filter((r) => /PermissionError|Operation not permitted/.test(r));
  t.diagnostic(`scritture negate dal recinto: ${negati.length}`);
  for (const riga of negati) assert.ok(riga.includes(fs.realpathSync(BASE)) || riga.includes(BASE), riga);
});
