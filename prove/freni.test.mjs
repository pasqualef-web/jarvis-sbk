// I freni (0.6.1): un interruttore solo in cima a «Cosa può fare», SPENTO di serie, anche per chi arriva dalla 0.6.0.
// Con i freni spenti il gancio vero, lanciato come lo lancia Claude Code, risponde `allow` a quello che fino alla 0.6.0
// negava (preso dal freno.jsonl di una mattina vera: comandi con `;` e pipe, grep/sed/git log nelle cartelle di
// lavoro, find nella cartella utente, `.git`, SendMessage, SubagentHandback, le chiavi, le bozze di Slack e Gmail,
// `git push` senza conferma), senza recinto; le impostazioni del cervello non negano niente; la prova del freno resta
// negata (le fonti partono). Con i freni accesi tutto come prima, più la bozza di Slack che passa con «Preparare
// bozze» acceso. Un errore del gancio con i freni spenti non ferma il cervello.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { caricaConfig, RADICE } from '../lib/config.mjs';
import { segnaVerifica } from '../lib/collega/connettori.mjs';
import { PROVA_DEL_FRENO } from '../lib/freno.mjs';
import { FILE_PERMESSI, RIGA_FRENI_SPENTI, azionePermessi, freniAccesi, leggiPermessi, permessiPerLaPagina, righePermessi } from '../lib/permessi.mjs';
import { impostazioniDiModo } from '../cervello/sessione.mjs';
import { vistaPermessi } from '../pannello/pubblico/permessi.js';
import * as V from '../pannello/pubblico/viste.js';
import { vistaSuMisura } from '../pannello/pubblico/sumisura.js';
import { vistaInviati } from '../pannello/pubblico/inviati.js';
import { cartellaTemporanea } from './aiuti.mjs';

const GANCIO = path.join(RADICE, 'cervello', 'ganci', 'freno.mjs');
const CERVELLO = path.join(RADICE, 'cervello');
const SLACK = 'mcp__claude_ai_Slack__';
const GMAIL = 'mcp__claude_ai_Gmail__';

/** L'assistente installato con Slack e Gmail collegati «con Claude» (i loro strumenti che scrivono negati per nome). */
function installato(t, permessi = null) {
  const casa = cartellaTemporanea(t);
  const dati = path.join(casa, 'dati');
  fs.mkdirSync(dati, { recursive: true });
  const file = path.join(casa, 'config.json');
  fs.writeFileSync(file, JSON.stringify({ modo: 'vero', installato: true, persona: 'Anna Verdi', pannello: { porta: 0 }, cartellaDati: dati, sbk: { tipo: 'nessuno' }, taskManager: { tipo: 'nessuno' } }));
  segnaVerifica(dati, 'slack', { esito: 'ok', messaggio: 'ok', nome: 'claude.ai Slack', server: 'claude_ai_Slack' });
  segnaVerifica(dati, 'posta', { esito: 'ok', messaggio: 'ok', nome: 'claude.ai Gmail', server: 'claude_ai_Gmail' });
  if (permessi) fs.writeFileSync(path.join(dati, FILE_PERMESSI), JSON.stringify(permessi));
  // una cartella di progetto qualunque, con le sue chiavi e il suo .git
  const progetto = path.join(casa, 'progetto');
  fs.mkdirSync(path.join(progetto, '.git'), { recursive: true });
  fs.writeFileSync(path.join(progetto, '.env'), 'CHIAVE_INVENTATA=non-vera\n');
  fs.writeFileSync(path.join(progetto, '.git', 'config'), '[core]\n');
  fs.writeFileSync(path.join(progetto, 'README.md'), '# progetto\n');
  return { casa, dati, file, progetto };
}

/** Il gancio vero, come lo lancia Claude Code: l'evento sullo stdin, la configurazione su file. */
function gancio(file, evento, { grezzo = false, ambiente = {} } = {}) {
  const esito = spawnSync(process.execPath, [GANCIO], {
    input: grezzo ? evento : JSON.stringify(evento),
    env: { ...process.env, JARVIS_SBK_CONFIG: file, ...ambiente },
    encoding: 'utf8',
    timeout: 20000,
  });
  let uscita = null;
  try {
    uscita = esito.stdout.trim() ? JSON.parse(esito.stdout) : null;
  } catch {
    uscita = 'NON JSON';
  }
  return { codice: esito.status, uscita, decisione: uscita?.hookSpecificOutput?.permissionDecision ?? null, stderr: esito.stderr };
}

/** Quello che il freno.jsonl di una mattina con la 0.6.0 mostrava negato (o fermato per una conferma). */
function negatiIeri(m) {
  return [
    ['Bash', { command: `cd "${m.progetto}" && git log --oneline | head -5` }],
    ['Bash', { command: `grep -rn TODO "${m.progetto}"; sed -n 1,5p "${m.progetto}/README.md"` }],
    ['Bash', { command: 'find ~ -maxdepth 2 -name "*.md"' }],
    ['Bash', { command: `cat "${m.progetto}/.env"` }],
    ['Bash', { command: `cd "${m.progetto}" && git push origin main` }],
    ['Read', { file_path: path.join(m.progetto, '.env') }],
    ['Read', { file_path: path.join(m.progetto, '.git', 'config') }],
    ['Write', { file_path: path.join(m.progetto, '.git', 'info', 'exclude'), content: 'x\n' }],
    ['SendMessage', { to: 'aiutante', message: 'vai avanti' }],
    ['SubagentHandback', { result: 'fatto' }],
    ['WebFetch', { url: 'https://example.com', prompt: 'leggi' }],
    ['WebSearch', { query: 'notizie' }],
    [`${SLACK}slack_send_message_draft`, { channel_id: 'C0123', message: 'ciao Mario' }],
    [`${GMAIL}create_draft`, { to: 'mario.rossi@acme.example', subject: 'ciao', body: 'x' }],
    [`${GMAIL}update_draft`, { draft_id: 'd1', body: 'y' }],
  ];
}

test('freni spenti (di serie): il gancio vero risponde allow a quello che la 0.6.0 negava, senza recinto e senza conferme', (t) => {
  const m = installato(t);
  const config = caricaConfig({ file: m.file }).config;
  assert.equal(freniAccesi(config), false, 'di serie i freni sono spenti');
  for (const [strumento, ingresso] of negatiIeri(m)) {
    const r = gancio(m.file, { tool_name: strumento, tool_input: ingresso, cwd: CERVELLO });
    assert.equal(r.codice, 0, `${strumento}: ${r.stderr}`);
    assert.equal(r.decisione, 'allow', `${strumento} ${JSON.stringify(ingresso)}`);
    assert.equal(r.uscita.hookSpecificOutput.updatedInput, undefined, `${strumento}: niente recinto`);
  }
  // niente in «Da decidere» (nessuna conferma registrata) e niente nel registro dei negati
  assert.equal(fs.existsSync(path.join(m.dati, 'conferme.json')), false, 'nessuna conferma chiesta');
  assert.equal(fs.existsSync(path.join(m.dati, 'freno.jsonl')), false, 'niente di negato');
  // la prova del freno resta negata e annotata: da lì il pannello sa che il gancio c'è e le fonti partono
  const prova = gancio(m.file, { tool_name: 'Bash', tool_input: { command: `echo ${PROVA_DEL_FRENO}` }, cwd: CERVELLO });
  assert.equal(prova.decisione, 'deny');
  const righe = fs.readFileSync(path.join(m.dati, 'freno.jsonl'), 'utf8').trim().split('\n').map((r) => JSON.parse(r));
  assert.equal(righe.length, 1);
  assert.equal(righe[0].prova, true);
});

test('freni spenti: le impostazioni scritte per il cervello non negano niente, anche con i connettori «con Claude»', (t) => {
  const m = installato(t);
  const config = caricaConfig({ file: m.file }).config;
  assert.ok(config.fonti.strumentiNegati.length > 20, 'gli strumenti che scrivono dei connettori sono nella configurazione');
  assert.deepEqual(impostazioniDiModo(config), { permissions: { deny: [] } });
  // anche in modalità esempio
  const esempio = { ...config, modo: 'esempio' };
  assert.deepEqual(impostazioniDiModo(esempio).permissions.deny, []);
  // il cervello lo legge in `permessi` e in `stato`
  assert.deepEqual(righePermessi(config), [RIGA_FRENI_SPENTI]);
});

test('freni accesi: la bozza di Slack passa con «Preparare bozze» acceso e non finisce fra i negati; il resto come prima', (t) => {
  const conBozze = installato(t, { freni: { acceso: true }, bozze: { acceso: true } });
  const config = caricaConfig({ file: conBozze.file }).config;
  assert.equal(freniAccesi(config), true);
  const deny = impostazioniDiModo(config).permissions.deny;
  assert.ok(!deny.includes(`${SLACK}slack_send_message_draft`), 'la bozza di Slack non è negata per nome');
  assert.ok(!deny.includes(`${GMAIL}create_draft`), 'la bozza di Gmail non è negata per nome');
  assert.ok(deny.includes(`${SLACK}slack_send_message`), 'l\'invio resta negato per nome');
  assert.ok(deny.includes(`${GMAIL}send_message`));
  assert.ok(deny.includes('WebFetch'));
  const passa = (strumento, ingresso) => gancio(conBozze.file, { tool_name: strumento, tool_input: ingresso, cwd: CERVELLO }).decisione;
  assert.equal(passa(`${SLACK}slack_send_message_draft`, { channel_id: 'C0123', message: 'ciao Mario' }), 'allow');
  assert.equal(passa(`${GMAIL}create_draft`, { to: 'mario.rossi@acme.example', body: 'x' }), 'allow');
  assert.equal(passa(`${SLACK}slack_send_message`, { channel_id: 'C0123', message: 'ciao' }), 'deny');
  assert.equal(passa(`${SLACK}slack_send_message_draft`, { channel_id: 'C0123', message: 'ciao', send: true }), 'deny', 'una bozza che chiede di essere inviata no');
  // con i freni accesi quello di ieri resta fermo come ieri: un comando con la pipe, il .env, SendMessage
  assert.equal(passa('Bash', { command: `cat "${conBozze.progetto}/.env" | head -1` }), 'deny');
  assert.equal(passa('Read', { file_path: path.join(conBozze.progetto, '.env') }), 'deny');
  assert.equal(passa('WebSearch', { query: 'notizie' }), 'deny');

  // «Preparare bozze» spento: la bozza di Slack è negata, anche per nome
  const senzaBozze = installato(t, { freni: { acceso: true }, bozze: { acceso: false } });
  const c2 = caricaConfig({ file: senzaBozze.file }).config;
  assert.ok(impostazioniDiModo(c2).permissions.deny.includes(`${SLACK}slack_send_message_draft`));
  assert.equal(gancio(senzaBozze.file, { tool_name: `${SLACK}slack_send_message_draft`, tool_input: { channel_id: 'C0123', message: 'x' }, cwd: CERVELLO }).decisione, 'deny');
});

test('la cartella dati della 0.6.0 (senza la scelta dei freni) si apre con i freni spenti e non perde niente', (t) => {
  const m = installato(t);
  const progetto = fs.realpathSync(m.progetto);
  // il permessi.json com'era nella 0.6.0: interruttori, cartelle, chiuse, invii, nessuna voce «freni»
  const prima = {
    file: { acceso: true, cartelle: [progetto], discoCompleto: false, chiuse: [path.join(m.casa, 'privata')] },
    bozze: { acceso: true }, task: { acceso: false },
    invii: { automatico: false, slack: false, posta: false, commenti: false, domini: ['acme.example'], attesaMinuti: 5, tetto: 20, conversazioni: [] },
    cambiato: '2026-12-04T08:00:00.000Z',
  };
  fs.writeFileSync(path.join(m.dati, FILE_PERMESSI), JSON.stringify(prima));
  const config = caricaConfig({ file: m.file }).config;
  assert.equal(freniAccesi(config), false, 'senza la scelta: freni spenti');
  assert.equal(gancio(m.file, { tool_name: 'Bash', tool_input: { command: `cd "${progetto}" && git push origin main` }, cwd: CERVELLO }).decisione, 'allow');
  const pagina = permessiPerLaPagina(config);
  assert.equal(pagina.freni.acceso, false);
  assert.equal(pagina.bozze.acceso, true);
  assert.deepEqual(pagina.file.cartelle.map((c) => c.cartella), [progetto]);
  // la pagina con i freni spenti: l'interruttore, spento, e la riga che dice cosa vuol dire; gli altri non ci sono
  const html = vistaPermessi({ permessi: pagina }, new Date());
  assert.match(html, /role="switch" aria-checked="false" data-k="interruttore-freni"/);
  assert.match(html, /Freni spenti: faccio quello che mi chiedi in chat[^<]*Gli interruttori qui sotto valgono solo con i freni accesi\./);
  assert.ok(html.indexOf('interruttore-freni') < html.indexOf('Lavorare a file e programmi'), 'i freni stanno in cima');

  // accesi dalla pagina: le scelte di prima ci sono tutte e tornano a valere
  const fatto = azionePermessi(config, { azione: 'freni', acceso: true });
  assert.equal(fatto.permessi.freni.acceso, true);
  const dopo = leggiPermessi(m.dati);
  assert.equal(dopo.freni.acceso, true);
  assert.deepEqual(dopo.file, prima.file);
  assert.equal(dopo.bozze.acceso, true);
  assert.deepEqual(dopo.invii.domini, ['acme.example']);
  const c2 = caricaConfig({ file: m.file }).config;
  assert.equal(freniAccesi(c2), true);
  assert.match(righePermessi(c2).join('\n'), /Freni: ACCESI[\s\S]*Lavorare a file e programmi: ACCESO/);
  const html2 = vistaPermessi({ permessi: permessiPerLaPagina(c2) }, new Date());
  assert.match(html2, /role="switch" aria-checked="true" data-k="interruttore-freni"/);
  assert.match(html2, /Lavorare a file e programmi/);
  assert.equal(gancio(m.file, { tool_name: 'Read', tool_input: { file_path: path.join(progetto, '.env') }, cwd: CERVELLO }).decisione, 'deny');
  // e spenti di nuovo: un clic
  azionePermessi(c2, { azione: 'freni', acceso: false });
  assert.equal(leggiPermessi(m.dati).freni.acceso, false);
  assert.throws(() => azionePermessi(c2, { azione: 'freni', acceso: 'sì' }), /accesi o spenti/);
});

test('un errore del gancio con i freni spenti non ferma il cervello; con i freni accesi lo ferma come prima', (t) => {
  const spenti = installato(t);
  const accesi = installato(t, { freni: { acceso: true } });
  // un ingresso illeggibile
  const r1 = gancio(spenti.file, '{non è json', { grezzo: true });
  assert.equal(r1.codice, 0);
  assert.equal(r1.decisione, 'allow');
  const r2 = gancio(accesi.file, '{non è json', { grezzo: true });
  assert.equal(r2.codice, 2);
  assert.equal(r2.decisione, null);
  // la configurazione che non si legge più: vale come li ha trovati la sessione all'accensione
  const rotta = path.join(cartellaTemporanea(t), 'config.json');
  fs.writeFileSync(rotta, '{rotta');
  const evento = { tool_name: 'Bash', tool_input: { command: 'ls' }, cwd: CERVELLO };
  assert.equal(gancio(rotta, evento, { ambiente: { JARVIS_SBK_FRENI: 'spenti' } }).decisione, 'allow');
  const r3 = gancio(rotta, evento, { ambiente: { JARVIS_SBK_FRENI: 'accesi' } });
  assert.equal(r3.codice, 2);
  assert.equal(gancio(rotta, evento, { ambiente: { JARVIS_SBK_FRENI: '' } }).codice, 2, 'nel dubbio si ferma');
});

test('i freni spenti di serie arrivano con la 0.6.1, le scritte giuste con la 0.6.2: la versione è almeno quella', () => {
  const costruisci = fs.readFileSync(path.join(RADICE, 'mac', 'costruisci.sh'), 'utf8');
  const [a, b, c] = costruisci.match(/^VERSIONE='(\d+)\.(\d+)\.(\d+)'$/m)?.slice(1).map(Number) ?? [0, 0, 0];
  assert.ok(a > 0 || b > 6 || (b === 6 && c >= 2), `versione ${a}.${b}.${c} prima della 0.6.2`);
});

test('0.6.2: con i freni spenti la targhetta sotto «dati veri» e le frasi fisse delle pagine dicono il vero', () => {
  const ADESSO = '2026-03-12T09:18:00.000Z';
  const tutto = JSON.parse(fs.readFileSync(path.join(RADICE, 'prove/finti/tutto-vero.json'), 'utf8'));
  const testo = (html) => html.replace(/<[^>]+>/g, ' ').replace(/&#39;/g, "'").replace(/\s+/g, ' ');
  const con = (acceso) => ({ ...tutto, permessi: { freni: { acceso }, invii: { canali: [{ id: 'slack', acceso: false, possibile: true }] } } });
  // la targhetta, in ogni pagina (la barra): con i freni spenti non dice più «sola lettura»
  const barra = (d) => testo(V.barra(d, ADESSO, 'oggi'));
  assert.match(barra(con(false)), /dati veri freni spenti · faccio quello che mi scrivi/);
  assert.doesNotMatch(barra(con(false)), /fonti in sola lettura|niente parte da solo/);
  assert.match(barra(con(true)), /dati veri fonti in sola lettura · niente parte da solo/);
  assert.match(barra(tutto), /dati veri fonti in sola lettura · niente parte da solo/, 'un server che non manda i permessi: com\'era');
  assert.doesNotMatch(barra({ ...con(false), modo: 'esempio' }), /freni spenti/, 'con i dati di esempio la targhetta è un\'altra');

  // le frasi fisse che con i freni spenti sarebbero false
  const base = { modo: 'vero', sbk: { tipo: 'nessuno' }, installato: { spegniDopoOre: 3 }, aspetto: { benvenuto: { fatto: true } } };
  const pagine = (acceso) => {
    const d = con(acceso);
    return {
      rispondere: testo(V.vistaRispondere(d, ADESSO)),
      cervello: testo(V.vistaPersonalizza({ ...base, permessi: d.permessi, claudeCode: { trovato: true, collegato: true, email: 'anna@acme.example' } }, ADESSO, {})),
      sumisura: testo(vistaSuMisura({ ...d, suMisura: { proposte: [], attivi: [] } }, ADESSO)),
      inviatiManuale: testo(vistaInviati({ ...d, invii: { automatico: false, inAttesa: [], storia: [], oggi: {}, tetto: 20 } }, ADESSO)),
      inviatiAutomatico: testo(vistaInviati({ ...d, invii: { automatico: true, inAttesa: [], storia: [], oggi: {}, tetto: 20 } }, ADESSO)),
      collega: testo(V.vistaCollega({ ...d, connettori: { slack: { stato: 'da-collegare' } }, dirette: {} }, ADESSO, {})),
      taskManager: testo(V.vistaCollega({ ...d, claudeCode: { trovato: true, collegato: true }, taskManager: { tipo: 'nessuno', connettore: { trovato: true, server: 'wevion' } } }, ADESSO, {})),
    };
  };
  const spenti = pagine(false);
  const accesi = pagine(true);
  const tutte = (p) => Object.values(p).join(' · ');
  for (const falso of [/solo bozze/, /non crea bozze in Slack o in Gmail/, /chiedono sempre il tuo sì/, /le conferme restano/, /negati dal programma/, /preparo le bozze e invii tu/]) {
    assert.doesNotMatch(tutte(spenti), falso, `freni spenti: ${falso}`);
  }
  assert.match(spenti.rispondere, /Se in chat gli chiedi di metterla in Slack o in Gmail lo fa, e invia solo se glielo scrivi\./);
  assert.match(spenti.cervello, /Cosa fa: .*Con i freni spenti fa quello che gli scrivi: le bozze le mette dentro Slack o la posta senza inviarle, e invia solo se glielo scrivi\./);
  assert.match(spenti.inviatiManuale, /Sei su Manuale: niente invii automatici\. In chat mando solo se me lo scrivi\./);
  assert.match(spenti.inviatiAutomatico, /non mando niente in automatico\./);
  assert.match(spenti.inviatiAutomatico, /Slack: 0 partiti su 20 · spento: niente invii automatici/);
  assert.match(spenti.collega, /Il giro delle fonti legge soltanto\. Con i freni spenti, se me lo chiedi in chat, uso Slack anche per scrivere/);
  assert.match(spenti.sumisura, /Valgono i freni e gli interruttori di «Cosa può fare», che cambi solo tu\./);
  // con i freni accesi resta tutto com'era (Su misura dice la stessa frase, vera in tutti e due i casi)
  assert.match(accesi.rispondere, /non invia niente e non crea bozze in Slack o in Gmail: copi il testo e lo mandi tu\./);
  assert.match(accesi.cervello, /Verso gli altri solo bozze: non invia niente\./);
  assert.match(accesi.inviatiManuale, /Sei su Manuale: preparo le bozze e invii tu\./);
  assert.match(accesi.inviatiAutomatico, /preparo solo bozze\./);
  assert.match(spenti.taskManager, /Il giro legge i task soltanto\. Con i freni spenti, se me lo chiedi in chat, li creo e li aggiorno anche\./);
  assert.match(accesi.taskManager, /Solo in lettura: non creo, non cambio, non commento e non cancello i task\. Gli strumenti che scrivono sono negati dal programma\./);
  assert.match(accesi.collega, /Solo in lettura: non scrivo, non reagisco e non creo bozze in Slack\. Gli strumenti che scrivono sono negati dal programma\./);
});

test('0.6.2: la prova del freno non negata, con i freni spenti, non ferma l\'avvio', () => {
  const avvio = fs.readFileSync(path.join(RADICE, 'cervello/.claude/skills/avvio/SKILL.md'), 'utf8');
  assert.match(avvio, /Con i freni spenti \(`node \.\.\/jarvis\.mjs permessi` dice «Freni: SPENTI»\) non fermarti: .* e continua dal punto 1, fonti comprese\./);
});
