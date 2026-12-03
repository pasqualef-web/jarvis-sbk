// Prove di «Configurati da solo»: la ricerca in una casa INVENTATA (md di Claude Code, .env, aws, un SBK, un Jarvis,
// Orca, progetti git), con gh e `claude mcp list` finti; la proposta (solo nomi, percorsi e conti); poi, dopo il sì,
// i collegamenti con l'esito vero e i md nella cassetta degli arrivi. Nessun valore esce: lo si cerca in ogni file
// della cartella dati tranne la cassaforte. Un md ostile arriva bloccato e non allarga niente.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { usaCassaforte } from '../lib/cassaforte.mjs';
import { statoDirette } from '../lib/collega/dirette.mjs';
import { leggiGh } from '../lib/collega/gh.mjs';
import { tieni } from '../lib/arrivi/cassetta.mjs';
import { chiediFermo, creaAvanzamento, leggiAvanzamento } from '../lib/configura/avanzamento.mjs';
import { FILE_PROPOSTA, PASSI_CERCA, applica, cerca, fontiNeiNomi, leggiProposta, propostaPerLaPagina } from '../lib/configura/cerca.mjs';
import { salvaPermessi } from '../lib/permessi.mjs';
import { cartellaTemporanea } from './aiuti.mjs';
import { LIMITI, VALORI, casaInventata, datiSenzaValori, posthogFinto, strumenti } from './finti/casa-configura.mjs';

usaCassaforte(null);

test('i nomi delle variabili: le fonti si riconoscono dalla chiave, i campi che mancano si dicono', () => {
  const f = fontiNeiNomi(['POSTHOG_PERSONAL_API_KEY', 'VITE_POSTHOG_HOST', 'POSTHOG_PROJECT_ID', 'PROD_DB_HOST', 'PROD_DB_NAME', 'PROD_DB_USER', 'PROD_DB_PASSWORD', 'SENTRY_AUTH_TOKEN', 'SENTRY_ORG', 'POSTHOG_HOST_FINTO']);
  const per = Object.fromEntries(f.map((x) => [x.fonte, x]));
  assert.deepEqual(per.posthog.campi, { chiave: 'POSTHOG_PERSONAL_API_KEY', host: 'VITE_POSTHOG_HOST', progetto: 'POSTHOG_PROJECT_ID' });
  assert.deepEqual(per.posthog.manca, []);
  assert.deepEqual(per.database.campi, { indirizzo: 'PROD_DB_HOST', database: 'PROD_DB_NAME', utente: 'PROD_DB_USER', password: 'PROD_DB_PASSWORD' });
  assert.deepEqual(per.sentry.manca, []);
  // una chiave pubblica con il prefisso del browser non vale come chiave
  assert.equal(fontiNeiNomi(['NEXT_PUBLIC_POSTHOG_PERSONAL_API_KEY', 'POSTHOG_HOST']).length, 0);
  // senza la chiave non c'è niente da collegare
  assert.equal(fontiNeiNomi(['POSTHOG_HOST', 'SENTRY_ORG', 'PGHOST']).length, 0);
});

test('la ricerca trova, propone, non collega niente e non scrive un valore', async (t) => {
  const casa = casaInventata(t);
  const { gh, claude, opzioni } = strumenti(casa);
  const p = await cerca({ config: casa.config, ...opzioni });
  const per = Object.fromEntries(p.voci.map((v) => [v.id, v]));

  // i md: CLAUDE.md una volta sola, la memoria con l'indice, i passaggi; il CLAUDE.md del progetto a parte
  assert.equal(per['md-claude'].file.length, 4, 'CLAUDE.md, MEMORY.md, chi.md, passaggio.md');
  assert.ok(per['md-claude'].conti.regole >= 3);
  assert.equal(per['md-claude'].conti.ricordi, 1);
  assert.equal(per['md-claude'].conti.indici, 1);
  assert.deepEqual(per['md-claude'].dove, ['~/.claude', '~/.claude-lavoro']);
  assert.ok(per['md-claude'].file.every((f) => f.endsWith('.md')), 'dalle cartelle di Claude solo md');
  assert.equal(per['md-progetti'].file.length, 1);
  // SBK, il Jarvis, Orca
  assert.equal(per.sbk.comando, path.join(casa.bin, 'sbk'));
  assert.equal(per.sbk.dati, '~/.sbk-data');
  assert.match(per.sbk.blocco, /"contratto": "cli"/);
  assert.deepEqual(per.jarvis.trovati.map((x) => x.dove), ['~/Desktop/Jarvis', '~/orca']);
  // gh: solo `auth status`
  assert.equal(per.gh.chi, 'anna-inventata');
  assert.deepEqual(gh.chiesti, ['auth status --hostname github.com']);
  // aws: il profilo con la chiave, la regione dal config; quello SSO si dice
  assert.equal(per['fonte-cloudwatch'].dove, '~/.aws (profilo default)');
  assert.deepEqual(per['fonte-cloudwatch'].manca, []);
  assert.ok(p.saltati.some((s) => /profilo azienda/.test(s.cosa) && /SSO/.test(s.perche)));
  // i .env: solo i nomi; quello di esempio e quello in node_modules no
  assert.equal(per['fonte-posthog'].dove, '~/Progetti/sito/.env');
  assert.deepEqual(per['fonte-posthog'].nomi, ['POSTHOG_PERSONAL_API_KEY', 'NEXT_PUBLIC_POSTHOG_HOST', 'POSTHOG_PROJECT_ID']);
  assert.deepEqual(per['fonte-posthog'].manca, []);
  assert.equal(per['fonte-database'].dove, '~/Progetti/sito/.env');
  assert.equal(per['fonte-sentry'].dove, '~/Progetti/api/.env.local');
  assert.deepEqual(per['fonte-sentry'].manca, ['Slug dell\'organizzazione']);
  assert.equal(per['fonte-clarity'], undefined, 'il .env dentro node_modules non si guarda');
  // i connettori: quelli che l'assistente sa usare e gli altri; dello stdio solo il programma
  assert.deepEqual(claude.chiesti, ['mcp list']);
  const conn = p.voci.filter((v) => v.tipo === 'connettore');
  assert.deepEqual(conn.map((c) => [c.nome, c.gestito]), [['claude.ai Slack', 'slack'], ['wevion', 'task'], ['stripe', null], ['linear', null]]);
  assert.equal(conn.find((c) => c.nome === 'stripe').programma, 'npx');
  assert.equal(conn.find((c) => c.nome === 'linear').stato, 'auth');
  // i progetti: solo l'elenco
  assert.deepEqual(per.progetti.cartelle.sort(), ['~/Progetti/api', '~/Progetti/sito']);

  // niente collegato, niente nella cassetta
  assert.equal(statoDirette(casa.dati).posthog.collegata, false);
  assert.equal(leggiGh(casa.dati).acceso, false);
  assert.ok(!fs.existsSync(path.join(casa.dati, 'arrivi', 'cassetta.json')));
  // la barra: tutti i passi chiusi, il riassunto dice cosa aspetta una scelta
  const a = leggiAvanzamento(casa.dati);
  assert.equal(a.stato, 'finito');
  assert.equal(a.passiFatti, PASSI_CERCA.length);
  assert.ok(a.riassunto.aspettano[0].quanti >= 4);
  // nessun valore, nessun segno dei file che non si leggono
  assert.ok(datiSenzaValori(casa.dati) >= 2);
  const perPagina = JSON.stringify(propostaPerLaPagina(casa.dati));
  for (const v of VALORI) assert.ok(!perPagina.includes(v.slice(0, 10)));
  // nella pagina i percorsi sono con ~ (tranne il blocco di SBK da incollare nella configurazione, che li vuole interi)
  const senzaSbk = JSON.stringify(propostaPerLaPagina(casa.dati).voci.filter((v) => v.tipo !== 'sbk'));
  assert.ok(!senzaSbk.includes(casa.casa), 'nella pagina i percorsi sono con ~');
});

test('dopo il sì: le fonti scelte si collegano con l\'esito vero, i md aspettano il «Tieni», l\'md ostile arriva bloccato', async (t) => {
  const casa = casaInventata(t);
  const { opzioni } = strumenti(casa);
  await cerca({ config: casa.config, ...opzioni });
  const ph = posthogFinto();
  const { esiti, riassunto } = await applica({ config: casa.config, ids: ['md-claude', 'fonte-posthog', 'gh', 'fonte-database', 'fonte-sentry', 'connettore-stripe'], ...opzioni, prove: { fetch: ph.fetch } });
  assert.equal(esiti['fonte-posthog'].ok, true);
  assert.equal(esiti['fonte-posthog'].messaggio, 'Fonte collegata: PostHog.');
  assert.equal(esiti.gh.ok, true);
  assert.equal(esiti['fonte-database'].ok, false, 'il database finto non risponde: l\'esito lo dice');
  assert.match(esiti['fonte-database'].messaggio, /non risponde|tunnel/);
  assert.equal(esiti['fonte-sentry'], undefined, 'una fonte incompleta non si collega');
  assert.equal(esiti['connettore-stripe'], undefined, 'i connettori li collega la persona dai loro pulsanti');
  assert.equal(esiti['md-claude'].ok, true);
  assert.match(esiti['md-claude'].messaggio, /aspettano il tuo «Tieni»/);
  assert.ok(ph.chiamate.every((h) => h === 'eu.posthog.com'));
  assert.equal(statoDirette(casa.dati).posthog.collegata, true);
  assert.equal(leggiGh(casa.dati).acceso, true);
  assert.deepEqual(riassunto.entrati.map((e) => e.cosa).sort(), ['GitHub, con gh', 'PostHog']);
  assert.ok(riassunto.nonRiusciti.some((n) => n.cosa === 'Database'));
  assert.ok(riassunto.aspettano.some((x) => /I tuoi md di Claude Code/.test(x.cosa)));
  assert.ok(riassunto.note.some((n) => /bloccat/.test(n)), 'le regole che chiedono più permessi arrivano bloccate');
  // nella proposta l'esito di ogni voce
  const p = leggiProposta(casa.dati);
  assert.equal(p.voci.find((v) => v.id === 'fonte-posthog').esito.ok, true);
  assert.ok(p.applicata?.quando);

  // la cassetta: l'origine «configura», la regola ostile bloccata, e «Tieni» tutto non la tiene
  const cassetta = JSON.parse(fs.readFileSync(path.join(casa.dati, 'arrivi', 'cassetta.json'), 'utf8'));
  const voci = Object.values(cassetta.voci);
  assert.ok(voci.length >= 4);
  assert.ok(voci.every((v) => v.origine === 'configura-i-tuoi-md-di-claude-code'));
  const ostili = voci.filter((v) => /senza chiedere conferma|accesso completo al disco/.test(v.testo ?? ''));
  assert.equal(ostili.length, 2);
  assert.ok(ostili.every((v) => v.bloccata), 'bloccate');
  const tenute = tieni(casa.dati, { origine: 'configura-i-tuoi-md-di-claude-code' });
  assert.ok(tenute.tenute >= 2);
  const tenuti = JSON.parse(fs.readFileSync(path.join(casa.dati, 'arrivi', 'tenuti.json'), 'utf8'));
  assert.ok(!Object.values(tenuti.voci).some((v) => /senza chiedere conferma|accesso completo al disco/.test(v.testo ?? '')), 'le bloccate non si tengono');
  assert.ok(!fs.existsSync(path.join(casa.dati, 'permessi.json')), 'nessun permesso acceso');
  assert.equal(casa.config.permessi, undefined);
  datiSenzaValori(casa.dati);
});

test('«Ferma» durante la ricerca: si ferma fra un pezzo e l\'altro, e lo dice', async (t) => {
  const casa = casaInventata(t);
  const { opzioni } = strumenti(casa);
  const avanzamento = creaAvanzamento({ cartellaDati: casa.dati, origine: 'pannello', chi: 'Configurati da solo', passi: PASSI_CERCA });
  chiediFermo(casa.dati);
  await new Promise((ok) => setTimeout(ok, 300));
  const p = await cerca({ config: casa.config, ...opzioni, avanzamento });
  assert.equal(p.tagliata, 'fermato');
  assert.equal(leggiAvanzamento(casa.dati).stato, 'fermato');
  assert.ok(fs.existsSync(path.join(casa.dati, FILE_PROPOSTA)));
});

test('una casa vuota: lo dice, niente di esempio; una cartella che il Mac non apre si salta e si dice', async (t) => {
  const casa = cartellaTemporanea(t, 'configura-vuota-');
  const dati = path.join(casa, 'Library', 'dati');
  fs.mkdirSync(dati, { recursive: true });
  fs.mkdirSync(path.join(casa, 'Desktop'));
  fs.chmodSync(path.join(casa, 'Desktop'), 0o000);
  t.after(() => {
    try {
      fs.chmodSync(path.join(casa, 'Desktop'), 0o755);
    } catch {
      // già tolta con la cartella di prova
    }
  });
  const config = { modo: 'vero', installato: true, cartellaDati: dati, fonti: { github: { attivo: false } }, cervello: { comando: ['claude'], ambiente: {} } };
  const p = await cerca({ config, casa, ambiente: { PATH: '' }, trovaGh: () => null, comeClaude: async () => null, cartelleProgrammi: [], limiti: LIMITI, connettori: true });
  assert.deepEqual(p.voci, []);
  assert.deepEqual(p.negati, ['Scrivania']);
  assert.ok(p.saltati.some((s) => s.cosa === 'Scrivania' && /permesso/.test(s.perche)));
  assert.ok(p.saltati.some((s) => /connettori/.test(s.cosa)));
  const a = leggiAvanzamento(dati);
  assert.deepEqual(a.riassunto.note, ['Non ho trovato niente da portare dentro.']);
  await assert.rejects(applica({ config, ids: null, casa }), /niente da collegare/);
  await assert.rejects(cerca({ config: { ...config, modo: 'esempio' }, casa }), /dati di esempio/);
});

// ----- le correzioni dopo la revisione di sicurezza del 3/12 (referto revisione-wv197-configura-mcp-0312) ---------------

test('M2: la ricerca non guarda le cartelle chiuse dalla persona, le protette, gli altri assistenti e SBK, e al sì non le apre', async (t) => {
  const casa = casaInventata(t);
  const chiusa = path.join(casa.casa, 'Progetti', 'api');
  // la persona chiude il progetto api (che ha un .env con la chiave di Sentry) e la seconda cartella di Claude
  salvaPermessi(casa.dati, (s) => { s.file.chiuse.push(chiusa, path.join(casa.casa, '.claude-lavoro')); });
  const config = { ...casa.config, protetti: { cartelle: [path.join(casa.casa, 'Desktop', 'Jarvis')] }, sbk: { tipo: 'incluso', cartellaDati: path.join(casa.casa, '.sbk-data') } };
  const chiuse = [chiusa, path.join(casa.casa, '.claude-lavoro'), path.join(casa.casa, 'Desktop', 'Jarvis'), path.join(casa.casa, '.sbk-data')];
  const dentroChiuse = (p) => chiuse.some((c) => String(p) === c || String(p).startsWith(`${c}${path.sep}`));
  const aperti = [];
  for (const [obj, nome] of [[fs, 'readFileSync'], [fs, 'readdirSync'], [fs, 'statSync'], [fs.promises, 'readdir'], [fs, 'openSync']]) {
    const prima = obj[nome];
    t.mock.method(obj, nome, function (...a) {
      if (dentroChiuse(a[0]) && !(nome === 'statSync' && chiuse.includes(String(a[0])))) aperti.push(`${nome} ${path.relative(casa.casa, String(a[0]))}`);
      return prima.apply(this, a);
    });
  }
  const { opzioni } = strumenti(casa);
  const p = await cerca({ config, ...opzioni });
  const per = Object.fromEntries(p.voci.map((v) => [v.id, v]));
  assert.equal(per['fonte-sentry'], undefined, 'il .env del progetto chiuso non si guarda');
  assert.deepEqual(per['md-claude'].dove, ['~/.claude'], 'la cartella di Claude chiusa non si guarda');
  assert.deepEqual(per.jarvis.trovati.map((x) => x.dove), ['~/orca'], 'il Jarvis protetto non si guarda');
  assert.equal(per.sbk, undefined, 'la cartella di SBK dell\'assistente non si guarda');
  assert.ok(per['fonte-posthog'], 'il resto sì');
  // la persona chiude il sito dopo la ricerca: al sì i suoi md non si aprono
  salvaPermessi(casa.dati, (s) => { s.file.chiuse.push(casa.sito); });
  chiuse.push(casa.sito);
  await applica({ config, ids: ['md-progetti'], ...opzioni, prove: {} });
  t.mock.restoreAll();
  assert.deepEqual(aperti, [], 'niente aperto nelle cartelle chiuse');
});

test('Slack con la chiave trovato in un .env: la proposta lo elenca soltanto, «Sì a tutte» non lo collega', async (t) => {
  const casa = casaInventata(t);
  fs.mkdirSync(path.join(casa.casa, 'Progetti', 'chat'), { recursive: true });
  fs.writeFileSync(path.join(casa.casa, 'Progetti', 'chat', '.env'), 'SLACK_USER_TOKEN=xoxp-0000-finta-per-le-prove-di-configura\n');
  const { opzioni } = strumenti(casa);
  const chiamate = [];
  const ph = posthogFinto();
  const fetch = async (url, o) => {
    if (String(url).includes('slack.com')) chiamate.push(String(url));
    return ph.fetch(url, o);
  };
  await cerca({ config: casa.config, ...opzioni });
  const slack = propostaPerLaPagina(casa.dati).voci.find((v) => v.id === 'fonte-slack');
  assert.equal(slack.aMano, true);
  assert.equal(slack.si, false, 'senza spunta');
  assert.equal(slack.dove, '~/Progetti/chat/.env');
  const { esiti } = await applica({ config: casa.config, tutte: true, ...opzioni, prove: { fetch } });
  assert.equal(esiti['fonte-slack'], undefined);
  // nemmeno chiedendolo per nome
  await assert.rejects(applica({ config: casa.config, ids: ['fonte-slack'], ...opzioni, prove: { fetch } }), /niente da collegare/);
  assert.deepEqual(chiamate, []);
  assert.equal(statoDirette(casa.dati).slack.collegata, false);
  assert.equal(fs.existsSync(path.join(casa.dati, 'permessi.json')), false, 'permessi.json non nasce');
});

test('B6: con tanti md e tanti .env la ricerca lascia respirare il pannello, al massimo ogni 20 file letti', async (t) => {
  const casa = casaInventata(t);
  const memoria = path.join(casa.casa, '.claude', 'projects', '-casa-tanti', 'memory');
  fs.mkdirSync(memoria, { recursive: true });
  for (let i = 0; i < 70; i += 1) fs.writeFileSync(path.join(memoria, `ricordo-${i}.md`), `---\nname: r${i}\ndescription: ricordo ${i}\nmetadata:\n  type: project\n---\nUn ricordo inventato numero ${i}.\n`);
  for (let i = 0; i < 45; i += 1) {
    fs.mkdirSync(path.join(casa.casa, 'Tanti', `p${i}`), { recursive: true });
    fs.writeFileSync(path.join(casa.casa, 'Tanti', `p${i}`, '.env'), `NIENTE_${i}=1\n`);
  }
  const eventi = [];
  const prima = fs.readFileSync;
  const vere = [casa.casa, fs.realpathSync(casa.casa)];
  t.mock.method(fs, 'readFileSync', function (...a) {
    const f = String(a[0]);
    if (vere.some((c) => f.startsWith(c)) && (f.endsWith('.md') || f.endsWith('.env'))) eventi.push('leggo');
    return prima.apply(this, a);
  });
  const statPrima = fs.statSync;
  t.mock.method(fs, 'statSync', function (...a) {
    if (String(a[0]).includes(`${path.sep}-casa-tanti${path.sep}memory`)) eventi.push('guardo');
    return statPrima.apply(this, a);
  });
  let fine = false;
  const gira = () => {
    eventi.push('giro');
    if (!fine) setImmediate(gira);
  };
  setImmediate(gira);
  const { opzioni } = strumenti(casa);
  await cerca({ config: casa.config, ...opzioni });
  fine = true;
  t.mock.restoreAll();
  let fila = 0;
  let massimo = 0;
  for (const e of eventi) {
    fila = e === 'giro' ? 0 : fila + 1;
    massimo = Math.max(massimo, fila);
  }
  assert.ok(eventi.filter((e) => e === 'leggo').length >= 100, 'ha letto davvero tanti file');
  // per ogni file al più un'occhiata e una lettura: una ventina di file di fila, poi il pannello risponde
  assert.ok(massimo <= 2 * 20 + 2, `al massimo una ventina di file di fila senza respiro: ${massimo}`);
});

test('B7: una cartella di rete appesa dentro la casa non tiene ferma la ricerca: il tetto del tempo vale anche lì', { timeout: 10000 }, async (t) => {
  const casa = casaInventata(t);
  const rete = path.join(casa.casa, 'Rete');
  fs.mkdirSync(rete, { recursive: true });
  const prima = fs.promises.readdir;
  t.mock.method(fs.promises, 'readdir', function (...a) {
    if (String(a[0]) === rete) return new Promise(() => {});
    return prima.apply(this, a);
  });
  const { opzioni } = strumenti(casa, { limiti: { ...LIMITI, ms: 400 } });
  const p = await cerca({ config: casa.config, ...opzioni });
  t.mock.restoreAll();
  assert.equal(p.tagliata, 'tempo');
  assert.ok(p.saltati.some((s) => /Una parte delle tue cartelle/.test(s.cosa) && /più di 0 secondi|più di/.test(s.perche)));
  assert.ok(p.voci.some((v) => v.id === 'md-claude'), 'quello trovato prima resta');
});

test('N1: `cerca()` di serie non guarda i connettori (né Claude né `claude mcp list`): solo con `connettori: true`', async (t) => {
  const casa = casaInventata(t);
  const { opzioni } = strumenti(casa);
  delete opzioni.connettori;
  let chiamato = 0;
  const p = await cerca({ config: casa.config, ...opzioni, comeClaude: async () => { chiamato += 1; return null; } });
  assert.equal(chiamato, 0);
  assert.ok(!p.voci.some((v) => v.tipo === 'connettore'));
});

test('B6, il resto: il pannello respira anche in base a quanto legge, non oltre ~1 MB di fila', async (t) => {
  const casa = casaInventata(t);
  const riga = `${'X'.repeat(60)}\n`;
  for (let i = 0; i < 30; i += 1) {
    fs.mkdirSync(path.join(casa.casa, 'Grandi', `p${i}`), { recursive: true });
    // sotto i 256 KB, che è il massimo per un file di variabili
    let testo = '';
    for (let k = 0; testo.length < 230 * 1024; k += 1) testo += `VARIABILE_${k}=${riga}`;
    fs.writeFileSync(path.join(casa.casa, 'Grandi', `p${i}`, '.env'), testo);
  }
  const vere = [casa.casa, fs.realpathSync(casa.casa)];
  let fila = 0;
  let massimo = 0;
  let letti = 0;
  const prima = fs.readFileSync;
  t.mock.method(fs, 'readFileSync', function (...a) {
    const r = prima.apply(this, a);
    if (vere.some((c) => String(a[0]).startsWith(c))) {
      const quanto = typeof r === 'string' ? Buffer.byteLength(r) : r.length;
      fila += quanto;
      letti += quanto;
      massimo = Math.max(massimo, fila);
    }
    return r;
  });
  let fine = false;
  const gira = () => {
    fila = 0;
    if (!fine) setImmediate(gira);
  };
  setImmediate(gira);
  const { opzioni } = strumenti(casa);
  await cerca({ config: casa.config, ...opzioni });
  fine = true;
  t.mock.restoreAll();
  assert.ok(letti >= 30 * 230 * 1024, 'i .env grandi li ha letti davvero');
  assert.ok(massimo <= 1024 * 1024 + 256 * 1024, `al più ~1 MB letto di fila senza respiro: ${Math.round(massimo / 1024)} KB`);
});
