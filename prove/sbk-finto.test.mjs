// SOSTITUTO DI PROVA di SBK. Non è SBK e non ne contiene il codice: risponde agli stessi comandi su dati di esempio inventati.
//
// Prove del sostituto: la forma dell'uscita di ogni comando (docs/CONTRATTO-SBK.md), il contenuto atteso, i file
// generati, i rifiuti di sicurezza e la ripetibilità. Lancio: node --test prove/sbk-finto.test.mjs
// Le date attese si calcolano dall'ancora come fa il mondo (data locale), così le prove valgono in ogni fuso orario.

import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { creaMondo } from '../sbk-finto/mondo.mjs';
import { SEGNAPOSTO, SOTTOCARTELLE, motivoRifiutoCartella, prepara } from '../sbk-finto/prepara.mjs';

const RADICE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SBK = path.join(RADICE, 'sbk-finto', 'sbk.mjs');
const PREPARA = path.join(RADICE, 'sbk-finto', 'prepara.mjs');
const ANCORA = '2026-03-12T09:00:00Z';
const DICHIARAZIONE = 'SOSTITUTO DI PROVA di SBK. Non è SBK e non ne contiene il codice: risponde agli stessi comandi su dati di esempio inventati.';

// ---- Aiuti ---------------------------------------------------------------------------------------------------------

const GIORNI = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const due = (numero) => String(numero).padStart(2, '0');
const mezzogiorno = (base, spostamento) => new Date(base.getFullYear(), base.getMonth(), base.getDate() + spostamento, 12);
const giornoDi = (base, spostamento) => {
  const quando = mezzogiorno(base, spostamento);
  return `${quando.getFullYear()}-${due(quando.getMonth() + 1)}-${due(quando.getDate())}`;
};
const ancora = new Date(ANCORA);
const giorno = (spostamento) => giornoDi(ancora, spostamento);
const nomeGiorno = (spostamento) => GIORNI[mezzogiorno(ancora, spostamento).getDay()];
const OGGI = giorno(0);
const giorniFra = (da, a) => Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${da}T00:00:00Z`)) / 86_400_000);

const temporanee = [];
function cartellaTemporanea() {
  const cartella = fs.mkdtempSync(path.join(os.tmpdir(), 'sbk-finto-'));
  temporanee.push(cartella);
  return cartella;
}

/** L'ambiente del processo con alcune variabili cambiate o tolte (su Windows i nomi non distinguono le maiuscole). */
function ambienteCon(modifiche = {}, daTogliere = []) {
  const escluse = new Set([...Object.keys(modifiche), ...daTogliere].map((nome) => nome.toUpperCase()));
  const ambiente = {};
  for (const [nome, valore] of Object.entries(process.env)) if (!escluse.has(nome.toUpperCase())) ambiente[nome] = valore;
  return { ...ambiente, ...modifiche };
}

function lancia(file, argomenti, ambiente) {
  try {
    const uscita = execFileSync(process.execPath, [file, ...argomenti], {
      env: ambiente,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 120_000,
    });
    return { codice: 0, uscita, errore: '' };
  } catch (errore) {
    if (typeof errore.status !== 'number') throw errore;
    return { codice: errore.status, uscita: String(errore.stdout ?? ''), errore: String(errore.stderr ?? '') };
  }
}

let DATI;
const sbk = (argomenti, dati = DATI) => lancia(SBK, argomenti, { ...process.env, SBK_DATA_DIR: dati });
const riuscito = (argomenti, dati = DATI) => {
  const esito = sbk(argomenti, dati);
  assert.equal(esito.codice, 0, `«${argomenti.join(' ')}» doveva riuscire: ${esito.errore}`);
  return esito.uscita;
};
const leggi = (relativo, dati = DATI) => JSON.parse(fs.readFileSync(path.join(dati, ...relativo.split('/')), 'utf8'));

/** Tutti i file di una cartella con il loro contenuto: serve a dire «non è cambiato niente». */
function fotografa(cartella) {
  const file = {};
  const visita = (relativa) => {
    const voci = fs.readdirSync(path.join(cartella, relativa), { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1));
    for (const voce of voci) {
      const dove = relativa ? `${relativa}/${voce.name}` : voce.name;
      if (voce.isDirectory()) visita(dove);
      else file[dove] = fs.readFileSync(path.join(cartella, dove), 'utf8');
    }
  };
  visita('');
  return file;
}

let fotoIniziale;

before(() => {
  DATI = cartellaTemporanea();
  const esito = lancia(PREPARA, ['--dati', DATI, '--adesso', ANCORA], process.env);
  assert.equal(esito.codice, 0, esito.errore);
  fotoIniziale = fotografa(DATI);
});

after(() => {
  for (const cartella of temporanee) fs.rmSync(cartella, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

// ---- prepara: la cartella dati a livelli ---------------------------------------------------------------------------

describe('prepara: cartella dati a livelli', () => {
  test('ogni file del sostituto comincia con la dichiarazione', () => {
    for (const relativo of ['sbk-finto/mondo.mjs', 'sbk-finto/prepara.mjs', 'sbk-finto/sbk.mjs', 'sbk-finto/LEGGIMI.md', 'prove/sbk-finto.test.mjs']) {
      const primaRiga = fs.readFileSync(path.join(RADICE, ...relativo.split('/')), 'utf8').split('\n')[0];
      assert.ok(primaRiga.includes(DICHIARAZIONE), `${relativo} non comincia con la dichiarazione`);
    }
  });

  test('segnaposto e ancora in l3/meta.json', () => {
    assert.match(fs.readFileSync(path.join(DATI, SEGNAPOSTO), 'utf8'), /SOSTITUTO DI PROVA di SBK/);
    assert.deepEqual(leggi('l3/meta.json'), { anchor: ANCORA, today: OGGI, stand_in: true });
  });

  test('L0 e L1: file grezzi per fonte e record con la forma del contratto', () => {
    const persone = new Set(leggi('exports/people.json').map((persona) => persona.id));
    const idVisti = new Set();
    let totale = 0;
    for (const fonte of ['email', 'calendar', 'slack', 'plaud', 'attio']) {
      const grezzi = fs.readdirSync(path.join(DATI, fonte, 'raw')).filter((nome) => nome.endsWith('.json'));
      assert.ok(grezzi.length >= 3, `pochi file grezzi per ${fonte}`);
      const righe = fs.readFileSync(path.join(DATI, 'enriched', `${fonte}.jsonl`), 'utf8').split('\n').filter(Boolean);
      assert.equal(righe.length, grezzi.length, `${fonte}: un record L1 per ogni file grezzo`);
      for (const riga of righe) {
        const record = JSON.parse(riga);
        assert.deepEqual(Object.keys(record), ['id', 'source', 'when', 'who', 'title', 'text', 'people']);
        assert.equal(record.source, fonte);
        assert.match(record.id, /^[a-z]+_[0-9a-f]{4,6}$/);
        assert.match(record.when, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
        for (const campo of ['who', 'title', 'text']) assert.ok(typeof record[campo] === 'string' && record[campo].length > 0);
        assert.ok(Array.isArray(record.people) && record.people.length > 0);
        for (const id of record.people) assert.ok(persone.has(id), `persona sconosciuta ${id} in ${record.id}`);
        assert.ok(grezzi.includes(`${record.id}.json`), `manca il file grezzo di ${record.id}`);
        assert.ok(!idVisti.has(record.id), `id ripetuto ${record.id}`);
        idVisti.add(record.id);
        totale += 1;
      }
    }
    assert.ok(totale >= 30 && totale <= 90, `qualche decina di record, trovati ${totale}`);
  });

  test('L2: sedici persone e quattro aziende, solo indirizzi di esempio', () => {
    const persone = leggi('exports/people.json');
    const attese = {
      Acme: ['Mario Rossi', 'Tom Baker'],
      Globex: ['Giulia Conti', 'Marco Ferri', 'Emma Clarke'],
      Initech: ['Anna Greco', 'Paolo Riva', 'Noah Fischer'],
      Contoso: ['Sara Gallo', 'Luca Moretti', 'Davide Neri', 'Ines Duarte'],
      '': ['Lucia Bianchi', 'Chiara Fontana', 'Kenji Mori', 'Elena Costa'],
    };
    assert.equal(persone.length, 16);
    assert.equal(new Set(persone.map((persona) => persona.id)).size, 16);
    for (const [azienda, nomi] of Object.entries(attese)) {
      for (const nome of nomi) {
        const persona = persone.find((candidata) => candidata.name === nome);
        assert.ok(persona, `manca ${nome}`);
        assert.deepEqual(Object.keys(persona), ['id', 'name', 'company', 'emails', 'aliases']);
        assert.match(persona.id, /^person_[0-9a-f]{6}$/);
        assert.equal(persona.company, azienda || null);
        const dominio = azienda ? `${azienda.toLowerCase()}.example` : 'mail.example';
        assert.equal(persona.emails[0], `${nome.toLowerCase().replace(' ', '.')}@${dominio}`);
        for (const alias of persona.aliases) assert.deepEqual(Object.keys(alias), ['value', 'source', 'match']);
      }
    }
    const mario = persone.find((persona) => persona.name === 'Mario Rossi');
    assert.equal(mario.id, 'person_3f9a1c');
    assert.deepEqual(mario.emails, ['mario.rossi@acme.example', 'm.rossi@acme.example']);
    assert.ok(mario.aliases.some((alias) => alias.value === 'M. Rossi' && alias.source === 'calendar'));

    const aziende = leggi('exports/companies.json');
    assert.deepEqual(aziende.map((azienda) => azienda.name), ['Acme', 'Globex', 'Initech', 'Contoso']);
    for (const azienda of aziende) {
      assert.deepEqual(Object.keys(azienda), ['id', 'name', 'domain']);
      assert.equal(azienda.domain, `${azienda.name.toLowerCase()}.example`);
    }
  });

  test('in tutta la cartella non c’è un indirizzo fuori dai domini di esempio', () => {
    for (const [nome, testo] of Object.entries(fotoIniziale)) {
      for (const indirizzo of testo.match(/[A-Za-z0-9._-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) ?? []) {
        assert.match(indirizzo, /@(acme|globex|initech|contoso|mail)\.example$/, `${indirizzo} in ${nome}`);
      }
    }
  });

  test('file in UTF-8 senza BOM, JSON con rientro di due spazi', () => {
    for (const [nome, testo] of Object.entries(fotoIniziale)) {
      const inizio = fs.readFileSync(path.join(DATI, ...nome.split('/'))).subarray(0, 3);
      assert.notDeepEqual([...inizio], [0xef, 0xbb, 0xbf], `${nome} ha il BOM`);
      assert.ok(!testo.includes('\r'), `${nome} ha fine riga di Windows`);
      if (nome.endsWith('.json')) assert.equal(testo, `${JSON.stringify(JSON.parse(testo), null, 2)}\n`, `${nome} non ha il rientro di due spazi`);
    }
  });

  test('senza --adesso l’ancora è l’ora corrente', () => {
    const cartella = cartellaTemporanea();
    const prima = giornoDi(new Date(), 0);
    const esito = prepara({ dati: cartella });
    const dopo = giornoDi(new Date(), 0);
    const meta = leggi('l3/meta.json', cartella);
    assert.ok([prima, dopo].includes(meta.today));
    assert.equal(meta.today, esito.oggi);
    assert.ok(Math.abs(Date.parse(meta.anchor) - Date.now()) < 120_000);
    assert.ok(fs.existsSync(path.join(cartella, 'l3', 'tasks', `daily-tasks-${meta.today}.json`)));
  });
});

// ---- lookup --------------------------------------------------------------------------------------------------------

function controllaFormaScheda(testo) {
  const righe = testo.split('\n');
  assert.equal(righe.at(-1), '', 'la scheda finisce con un a capo');
  assert.match(righe[0], /^={44}$/);
  const chiusura = righe.indexOf(righe[0], 1);
  assert.ok(chiusura === 4 || chiusura === 5, 'fra le due righe di = ci sono nome, [azienda], email, punteggio');
  const dentro = righe.slice(1, chiusura);
  assert.match(dentro[0], /^ {2}[A-Z][a-z]+ [A-Z][a-z]+$/);
  if (dentro.length === 4) assert.match(dentro[1], /^ {2}(Acme|Globex|Initech|Contoso)$/);
  assert.match(dentro.at(-2), /^ {2}[a-z]+\.[a-z]+@[a-z]+\.example$/);
  assert.match(dentro.at(-1), /^ {2}Score: \d+\.\d {2}\| {2}ID: person_[0-9a-f]{6}$/);
  const dopo = righe.slice(chiusura + 1, -1);
  assert.equal(dopo[0], '');
  assert.match(dopo[1], /^ {2}Last contact: \d{4}-\d{2}-\d{2}$/);
  assert.match(dopo[2], /^ {2}Email: \d+ threads$/);
  assert.match(dopo[3], /^ {2}Meetings: \d+ events$/);
  assert.match(dopo[4], /^ {2}Attio notes: \d+$/);
  assert.equal(dopo[5], '');
  const alias = dopo.slice(6);
  assert.match(alias[0], /^ {2}Email aliases: [^\s,]+@[^\s,]+$|^ {2}Email aliases: [^\s,]+@[^\s,]+,$/);
  for (const riga of alias.slice(1)) assert.match(riga, /^ {17}[^\s,]+@[^\s,]+,?$/);
  alias.forEach((riga, i) => assert.equal(riga.endsWith(','), i < alias.length - 1, 'virgola su tutte le righe di alias tranne l’ultima'));
}

describe('sbk lookup', () => {
  test('la scheda di Mario Rossi è quella della pagina', () => {
    const attesa = [
      '============================================',
      '  Mario Rossi',
      '  Acme',
      '  mario.rossi@acme.example',
      '  Score: 72.4  |  ID: person_3f9a1c',
      '============================================',
      '',
      `  Last contact: ${giorno(-2)}`,
      '  Email: 41 threads',
      '  Meetings: 6 events',
      '  Attio notes: 3',
      '',
      '  Email aliases: mario.rossi@acme.example,',
      '                 m.rossi@acme.example',
      '',
    ].join('\n');
    const uscita = riuscito(['lookup', 'Mario Rossi']);
    assert.equal(uscita, attesa);
    controllaFormaScheda(uscita);
  });

  test('tutte le persone hanno una scheda nella forma del contratto, con numeri diversi', () => {
    const punteggi = new Set();
    const conteggi = new Set();
    for (const persona of leggi('exports/people.json')) {
      const uscita = riuscito(['lookup', persona.name]);
      controllaFormaScheda(uscita);
      assert.ok(uscita.includes(`\n  ${persona.name}\n`));
      assert.ok(uscita.includes(`ID: ${persona.id}\n`));
      assert.equal(uscita.includes('\n  Acme\n') || uscita.includes('\n  Globex\n') || uscita.includes('\n  Initech\n') || uscita.includes('\n  Contoso\n'), persona.company !== null);
      const ultimo = uscita.match(/Last contact: (\d{4}-\d{2}-\d{2})/)[1];
      assert.ok(ultimo < OGGI, `${persona.name}: ultimo contatto prima di oggi`);
      punteggi.add(uscita.match(/Score: (\d+\.\d)/)[1]);
      conteggi.add(uscita.match(/Email: \d+ threads\n {2}Meetings: \d+ events\n {2}Attio notes: \d+/)[0]);
    }
    assert.equal(punteggi.size, 16);
    assert.equal(conteggi.size, 16);
  });

  test('cerca senza distinguere maiuscole, per alias, per email e per una parte del nome', () => {
    const mario = riuscito(['lookup', 'Mario Rossi']);
    for (const testo of ['mario rossi', 'MARIO ROSSI', 'm.rossi@acme.example', 'M.ROSSI@ACME.EXAMPLE', 'Mario.Rossi@acme.example', 'M. Rossi', 'm. rossi', 'rossi', 'Mario']) {
      assert.equal(riuscito(['lookup', testo]), mario, `«${testo}» doveva trovare Mario Rossi`);
    }
    assert.ok(riuscito(['lookup', 'fontana']).includes('\n  Chiara Fontana\n'));
    assert.ok(riuscito(['lookup', 'kenji.mori@mail.example']).includes('\n  Kenji Mori\n'));
  });

  test('una parte del nome che indica più persone sceglie il punteggio più alto', () => {
    // «mar» sta in Mario Rossi (72.4) e in Marco Ferri (47.9); «co» in molte: vince Giulia Conti (81.6).
    assert.ok(riuscito(['lookup', 'mar']).includes('\n  Mario Rossi\n'));
    assert.ok(riuscito(['lookup', 'co']).includes('\n  Giulia Conti\n'));
  });

  test('una persona senza azienda non ha la riga dell’azienda', () => {
    const righe = riuscito(['lookup', 'Chiara Fontana']).split('\n');
    assert.deepEqual(righe.slice(1, 3), ['  Chiara Fontana', '  chiara.fontana@mail.example']);
    assert.match(righe[3], /^ {2}Score: 68\.9 {2}\| {2}ID: person_[0-9a-f]{6}$/);
    assert.match(righe[4], /^={44}$/);
    assert.deepEqual(righe.slice(5, 7), ['', `  Last contact: ${giorno(-21)}`]);
  });

  test('persona non trovata: messaggio su stderr e codice 1', () => {
    const esito = sbk(['lookup', 'Nessuno Inesistente']);
    assert.deepEqual(esito, { codice: 1, uscita: '', errore: 'No match for "Nessuno Inesistente"\n' });
  });

  test('senza testo: uso e codice 2', () => {
    const esito = sbk(['lookup']);
    assert.equal(esito.codice, 2);
    assert.match(esito.errore, /^Usage: sbk /);
  });
});

// ---- search --------------------------------------------------------------------------------------------------------

function controllaFormaRisposta(testo) {
  const righe = testo.split('\n');
  assert.deepEqual(righe.slice(0, 3), ['', '## Answer', ''], 'riga vuota, «## Answer», riga vuota');
  assert.equal(righe.at(-1), '');
  const separatore = righe.indexOf('---');
  assert.ok(separatore >= 5, 'manca la riga ---');
  assert.equal(righe[separatore - 1], '');
  assert.match(righe[separatore - 2], /^\[[a-z]+, \d{4}-\d{2}-\d{2}\]( \[[a-z]+, \d{4}-\d{2}-\d{2}\])*$/, 'riga delle citazioni');
  const corpo = righe.slice(3, separatore - 2);
  assert.ok(corpo.length >= 1);
  for (const riga of corpo) {
    assert.ok(riga.length > 0 && riga.length <= 56 && riga === riga.trim(), `riga della risposta fuori misura: «${riga}»`);
  }
  const fonti = righe.slice(separatore + 1, -1);
  assert.ok(fonti.length >= 1 && fonti.length <= 2);
  assert.match(fonti[0], /^Sources: [a-z]+ · \d{4}-\d{2}-\d{2} · "[^"]+"$/);
  for (const riga of fonti.slice(1)) assert.match(riga, /^ {9}[a-z]+ · \d{4}-\d{2}-\d{2} · "[^"]+"$/);
  return { risposta: corpo.join(' '), fonti: fonti.map((riga) => riga.replace(/^(Sources:| {8}) /, '')) };
}

describe('sbk search', () => {
  test('il pilota di Acme: la risposta della pagina, parola per parola', () => {
    const attesa = [
      '',
      '## Answer',
      '',
      'A six-week pilot on two sites, starting after Acme',
      'signs the order form. Mario asked for weekly check-ins;',
      'you agreed to send the first report on day 10',
      `[email, ${giorno(-13)}] [recording, ${giorno(-10)}]`,
      '',
      '---',
      `Sources: email · ${giorno(-13)} · "Re: pilot scope"`,
      `         recording · ${giorno(-10)} · "Acme pilot review"`,
      '',
    ].join('\n');
    const uscita = riuscito(['search', 'what did we agree with Acme on the pilot?']);
    assert.equal(uscita, attesa);
    controllaFormaRisposta(uscita);
  });

  test('il term sheet di Globex: i due punti aperti del markup', () => {
    const { risposta, fonti } = controllaFormaRisposta(riuscito(['search', 'what is still open on the Globex term sheet?']));
    assert.match(risposta, /two points/);
    assert.match(risposta, /net 60/);
    assert.match(risposta, /5% cap/);
    assert.deepEqual(fonti, [`email · ${giorno(-1)} · "Term sheet markup"`, `recording · ${giorno(-3)} · "Globex terms call"`]);
  });

  test('la presentazione al CTO di Initech', () => {
    const { risposta, fonti } = controllaFormaRisposta(riuscito(['search', 'who offered an introduction to the Initech CTO?']));
    assert.match(risposta, /Paolo Riva/);
    assert.match(risposta, /Noah Fischer/);
    assert.equal(fonti[0], `email · ${giorno(-2)} · "Intro to our CTO"`);
  });

  test('«cosa resta aperto» sugli argomenti delle tre riunioni ha una risposta sensata', () => {
    const globex = controllaFormaRisposta(riuscito(['search', 'What is still open on Globex term sheet?']));
    assert.match(globex.risposta, /net 60/);
    const acme = controllaFormaRisposta(riuscito(['search', 'What is still open on Acme pilot?']));
    assert.match(acme.risposta, /start date is still open/);
    assert.deepEqual(acme.fonti, [`email · ${giorno(-3)} · "Pilot, next steps"`, `slack · ${giorno(-2)} · "#acme pilot thread"`]);
    const initech = controllaFormaRisposta(riuscito(['search', 'What is still open on Initech rollout?']));
    assert.match(initech.risposta, /admin users/);
    assert.match(initech.risposta, /Noah Fischer/);
    assert.deepEqual(initech.fonti, [`email · ${giorno(-22)} · "Initech rollout, access setup"`, `email · ${giorno(-36)} · "Security review, questions"`]);
  });

  test('una domanda qualunque: risposta breve dai record più pertinenti, citati come fonti', () => {
    const { risposta, fonti } = controllaFormaRisposta(riuscito(['search', 'onboarding guide for customers']));
    assert.match(risposta, /onboarding guide/);
    assert.equal(fonti[0], `slack · ${giorno(-5)} · "#contoso partners thread"`);
    const unaSola = controllaFormaRisposta(riuscito(['search', 'logo']));
    assert.deepEqual(unaSola.fonti, [`email · ${giorno(-19)} · "Logo options"`]);
  });

  test('niente da dire: «No results.» e nessuna riga Sources', () => {
    assert.equal(riuscito(['search', 'quantum zebra xylophone']), '\n## Answer\n\nNo results.\n');
  });

  test('--no-synthesis: solo righe «tipo · data · "titolo" · estratto»', () => {
    const uscita = riuscito(['search', 'what did we agree with Acme on the pilot?', '--no-synthesis']);
    assert.ok(!uscita.includes('## Answer') && !uscita.includes('Sources:'));
    const righe = uscita.split('\n');
    assert.equal(righe.pop(), '');
    assert.ok(righe.length >= 2 && righe.length <= 5);
    for (const riga of righe) assert.match(riga, /^[a-z]+ · \d{4}-\d{2}-\d{2} · "[^"]+" · \S.*$/);
    assert.ok(righe[0].startsWith(`email · ${giorno(-13)} · "Re: pilot scope" · Confirming what we discussed`));
    assert.ok(righe[1].startsWith(`recording · ${giorno(-10)} · "Acme pilot review" · `));
    assert.equal(riuscito(['search', '--no-synthesis', 'what did we agree with Acme on the pilot?']), uscita, 'l’opzione vale anche prima della domanda');
    assert.equal(riuscito(['search', 'quantum zebra xylophone', '--no-synthesis']), 'No results.\n');
  });

  test('stesse parole in ingresso, stessa uscita', () => {
    for (const domanda of ['what did we agree with Acme on the pilot?', 'rollout waves', 'webinar', 'quantum zebra xylophone']) {
      assert.equal(riuscito(['search', domanda]), riuscito(['search', domanda]));
    }
  });

  test('senza domanda: uso e codice 2', () => {
    assert.equal(sbk(['search']).codice, 2);
    assert.equal(sbk(['search', '--no-synthesis']).codice, 2);
  });
});

// ---- brief ---------------------------------------------------------------------------------------------------------

describe('sbk brief', () => {
  test('il brief ha la forma esatta del contratto, con la data di oggi', () => {
    const [anno, mese, giornoDelMese] = OGGI.split('-');
    const atteso = [
      `# Digest ${giornoDelMese}/${mese}/${anno}`,
      '',
      '## TL;DR',
      'Globex sent a markup of the term sheet and wants an',
      `answer before ${nomeGiorno(0)}'s call. Mario Rossi has asked`,
      'about the Acme pilot twice and is still waiting.',
      '',
      '## Urgent',
      '- Globex terms. Giulia Conti sent a markup last night',
      `  (email) and raised the same two points on ${nomeGiorno(-3)}'s`,
      `  call (recording). Action: reply before ${nomeGiorno(0)}.`,
      '',
      "## Today's Stories",
      '- Acme pilot. Three messages across email and Slack,',
      '  no reply yet. Action: confirm the start date.',
      '- Initech intro. Paolo Riva offered to introduce you',
      '  to their CTO. Action: say yes, suggest two slots.',
      '',
      '## Relationships',
      '- Chiara Fontana (inner circle). Twice her usual gap.',
      '',
      '## Knowledge Updates',
      '- "M. Rossi" (calendar) and "Mario Rossi" (email) merged,',
      '  same email address.',
      '',
    ].join('\n');
    assert.equal(riuscito(['brief']), atteso);
  });

  test('riga per riga: testata, sezioni, voci e righe di continuazione', () => {
    const righe = riuscito(['brief']).split('\n');
    assert.equal(righe.pop(), '');
    assert.match(righe[0], /^# Digest \d{2}\/\d{2}\/\d{4}$/);
    assert.deepEqual(righe.filter((riga) => riga.startsWith('## ')), ['## TL;DR', '## Urgent', "## Today's Stories", '## Relationships', '## Knowledge Updates']);
    let sezione = null;
    let voceAperta = false;
    for (const riga of righe.slice(1)) {
      assert.ok(riga.length <= 58, `riga troppo lunga: «${riga}»`);
      if (riga.startsWith('## ')) {
        sezione = riga;
        voceAperta = false;
      } else if (riga === '') {
        voceAperta = false;
      } else if (sezione === '## TL;DR') {
        assert.match(riga, /^\S.*\S$/);
      } else if (riga.startsWith('- ')) {
        assert.match(riga, /^- \S/);
        voceAperta = true;
      } else {
        assert.match(riga, /^ {2}\S/, `riga di continuazione senza i due spazi: «${riga}»`);
        assert.ok(voceAperta, 'una riga di continuazione segue sempre una voce');
      }
    }
  });
});

// ---- decay ---------------------------------------------------------------------------------------------------------

describe('sbk decay', () => {
  test('le tre relazioni che si raffreddano, allineate come nel contratto', () => {
    const atteso = [
      '3 relationships need attention',
      '',
      'Chiara Fontana  inner     2.1× her usual gap  going cold',
      'Lucia Bianchi   affinity  1.6× her usual gap  cooling',
      'Paolo Riva      sympathy  1.3× his usual gap  cooling',
      '',
      'alerts today: 3 of 5 · closer circles fade slower',
      '',
    ].join('\n');
    const uscita = riuscito(['decay']);
    assert.equal(uscita, atteso);
    const righe = uscita.split('\n');
    assert.match(righe[0], /^\d+ relationships need attention$/);
    for (const riga of righe.slice(2, 5)) {
      assert.match(riga, /^.{14}  (inner|affinity|sympathy|active) {2,}\d\.\d× (her|his|their) usual gap {2}(going cold|cooling|steady)$/);
      assert.equal(riga.indexOf('×'), 29, 'il rapporto sta nella stessa colonna: nome a 16 caratteri, cerchia a 10');
    }
    assert.match(righe[6], /^alerts today: \d+ of \d+ · .+$/);
  });

  test('il file l3/decay.json è coerente con le persone', () => {
    const persone = leggi('exports/people.json');
    const decadimento = leggi('l3/decay.json');
    assert.equal(decadimento.max_alerts, 5);
    for (const voce of decadimento.relationships) {
      assert.equal(persone.find((persona) => persona.id === voce.person_id)?.name, voce.name);
      assert.equal(leggi(`l3/profiles/${voce.person_id}.json`).circle, voce.circle);
    }
  });
});

// ---- tasks ---------------------------------------------------------------------------------------------------------

const TIPI = ['meeting_prep', 'email_reply', 'slack_thread', 'action_item', 'reconnect', 'entity_review', 'milestone'];
const ETICHETTE = 'calendar prep|email reply|open thread|action item|reconnect|entity review|milestone';

describe('sbk tasks', () => {
  test('il riassunto a terminale ha la forma del contratto e indica il file', () => {
    const fileAtteso = path.join(DATI, 'l3', 'tasks', `daily-tasks-${OGGI}.json`);
    const righe = riuscito(['tasks']).split('\n');
    assert.equal(righe.pop(), '');
    const testata = righe[0].match(/^(\d+) tasks for (\d{4}-\d{2}-\d{2}) · (\d+) in Q1$/);
    assert.ok(testata, `testata non riconosciuta: «${righe[0]}»`);
    assert.equal(testata[2], OGGI);
    assert.equal(righe[1], '');
    const voci = righe.slice(2, -2);
    assert.equal(voci.length, Number(testata[1]));
    assert.equal(voci.filter((riga) => riga.startsWith('[Q1]')).length, Number(testata[3]));
    const schema = new RegExp(`^\\[Q[1-4]\\] [ \\d]\\d {2}\\S.{40}(${ETICHETTE})$`);
    for (const riga of voci) assert.match(riga, schema);
    for (const attesa of [
      `[Q1] 92  ${`Prep · Globex call, ${nomeGiorno(0)}`.padEnd(41)}calendar prep`,
      '[Q1] 88  Reply · Giulia Conti, term sheet         email reply',
      '[Q2] 64  Slack · #acme pilot thread               open thread',
      '[Q3] 41  Review merge · M. Rossi → Mario Rossi    entity review',
    ]) {
      assert.ok(voci.includes(attesa), `manca la riga del contratto «${attesa}»`);
    }
    assert.equal(righe.at(-2), '');
    const scritto = righe.at(-1).match(/^Written to (.+)$/);
    assert.ok(scritto);
    assert.ok(path.isAbsolute(scritto[1]));
    assert.equal(path.resolve(scritto[1]), path.resolve(fileAtteso));
    assert.ok(fs.existsSync(scritto[1]));
  });

  test('il file del giorno: forma, sette tipi, ordine e quadranti', () => {
    const persone = leggi('exports/people.json');
    const giornata = leggi(`l3/tasks/daily-tasks-${OGGI}.json`);
    assert.deepEqual(Object.keys(giornata), ['date', 'generated_at', 'tasks']);
    assert.equal(giornata.date, OGGI);
    assert.equal(giornata.generated_at, '2026-03-12T08:00:00Z');
    assert.ok(giornata.tasks.length >= 8 && giornata.tasks.length <= 10);
    assert.deepEqual([...new Set(giornata.tasks.map((t) => t.kind))].sort(), [...TIPI].sort());
    assert.equal(new Set(giornata.tasks.map((t) => t.id)).size, giornata.tasks.length);

    let precedente = 101;
    for (const t of giornata.tasks) {
      assert.deepEqual(Object.keys(t), ['id', 'title', 'kind', 'quadrant', 'score', 'due', 'person', 'person_id', 'source', 'why', 'done', 'meeting', 'email']);
      assert.match(t.id, /^task_[0-9a-f]{6}$/);
      assert.ok(t.title.length > 0 && t.why.length > 0 && t.source.length > 0);
      assert.match(t.quadrant, /^Q[1-4]$/);
      assert.ok(Number.isInteger(t.score) && t.score >= 0 && t.score <= 100);
      assert.ok(t.score <= precedente, 'punteggio decrescente');
      precedente = t.score;
      assert.match(t.due, /^\d{4}-\d{2}-\d{2}$/);
      const scadeFra = giorniFra(giornata.date, t.due);
      assert.ok(scadeFra >= 0);
      assert.equal(t.quadrant === 'Q1', t.score >= 70 && scadeFra <= 3, `Q1 solo con punteggio da 70 e scadenza entro tre giorni: ${t.title}`);
      assert.equal(persone.find((persona) => persona.id === t.person_id)?.name, t.person);
      assert.equal(t.done, false);
      assert.equal(t.meeting !== null, t.kind === 'meeting_prep', `meeting solo per meeting_prep: ${t.title}`);
      assert.equal(t.email !== null, t.kind === 'email_reply', `email solo per email_reply: ${t.title}`);
    }
  });

  test('le due riunioni di oggi e le tre email, con i campi pieni', () => {
    const { tasks } = leggi(`l3/tasks/daily-tasks-${OGGI}.json`);
    const riunioni = tasks.filter((t) => t.kind === 'meeting_prep');
    assert.deepEqual(riunioni.map((t) => t.title), [`Prep · Globex call, ${nomeGiorno(0)}`, `Prep · Acme pilot review, ${nomeGiorno(0)}`]);
    assert.ok(riunioni.every((t) => t.quadrant === 'Q1' && t.due === OGGI && t.source === 'calendar'));
    const [globex, acme] = riunioni.map((t) => t.meeting);
    assert.match(globex.id, /^evt_[0-9a-f]{4}$/);
    assert.deepEqual({ ...globex, id: null }, {
      id: null,
      title: 'Globex call',
      start: '2026-03-12T09:12:00Z',
      minutes: 30,
      topic: 'Globex term sheet',
      attendees: [
        { name: 'Giulia Conti', email: 'giulia.conti@globex.example' },
        { name: 'Marco Ferri', email: 'marco.ferri@globex.example' },
      ],
    });
    assert.deepEqual({ ...acme, id: null }, {
      id: null,
      title: 'Acme pilot review',
      start: '2026-03-12T09:50:00Z',
      minutes: 45,
      topic: 'Acme pilot',
      attendees: [
        { name: 'Mario Rossi', email: 'mario.rossi@acme.example' },
        { name: 'Tom Baker', email: 'tom.baker@acme.example' },
      ],
    });

    const risposte = tasks.filter((t) => t.kind === 'email_reply');
    assert.deepEqual(risposte.map((t) => t.title), ['Reply · Giulia Conti, term sheet', 'Reply · Mario Rossi, pilot next steps', 'Reply · Paolo Riva, CTO intro']);
    assert.deepEqual(
      risposte.map((t) => ({ ...t.email, thread_id: null })),
      [
        { from: 'giulia.conti@globex.example', subject: 'Term sheet markup', received: giorno(-1), thread_id: null },
        { from: 'mario.rossi@acme.example', subject: 'Pilot, next steps', received: giorno(-3), thread_id: null },
        { from: 'paolo.riva@initech.example', subject: 'Intro to our CTO', received: giorno(-2), thread_id: null },
      ],
    );
    for (const t of risposte) assert.match(t.email.thread_id, /^thr_[0-9a-f]{6}$/);

    const titoli = tasks.map((t) => t.title);
    for (const atteso of ['Slack · #acme pilot thread', 'Reconnect with Chiara Fontana', 'Review merge · M. Rossi → Mario Rossi']) {
      assert.ok(titoli.includes(atteso), `manca il task «${atteso}»`);
    }
    assert.equal(tasks.find((t) => t.kind === 'reconnect').person, 'Chiara Fontana');
    assert.equal(tasks.find((t) => t.kind === 'entity_review').person_id, 'person_3f9a1c');
  });

  test('la terza riunione è domani alle 10 locali (nel calendario, non fra i task di oggi)', () => {
    const calendario = fs.readFileSync(path.join(DATI, 'enriched', 'calendar.jsonl'), 'utf8').split('\n').filter(Boolean).map((riga) => JSON.parse(riga));
    const sync = calendario.find((evento) => evento.title === 'Initech rollout sync');
    const inizio = new Date(sync.when);
    assert.equal(giornoDi(inizio, 0), giorno(1));
    assert.deepEqual([inizio.getHours(), inizio.getMinutes()], [10, 0]);
    const grezzo = leggi(`calendar/raw/${sync.id}.json`);
    assert.equal(grezzo.topic, 'Initech rollout');
    assert.deepEqual(grezzo.attendees.map((p) => p.name), ['Anna Greco', 'Paolo Riva']);
  });

  test('se il file del giorno c’è lo rilegge: stessa uscita, file intatto', () => {
    const file = path.join(DATI, 'l3', 'tasks', `daily-tasks-${OGGI}.json`);
    const prima = fs.readFileSync(file, 'utf8');
    assert.equal(riuscito(['tasks']), riuscito(['tasks']));
    assert.equal(fs.readFileSync(file, 'utf8'), prima);
  });

  test('se il file del giorno manca lo ricrea dal più recente cambiando la data', () => {
    const cartella = cartellaTemporanea();
    prepara({ dati: cartella, adesso: ANCORA });
    const compiti = path.join(cartella, 'l3', 'tasks');
    const diOggi = path.join(compiti, `daily-tasks-${OGGI}.json`);
    const originale = JSON.parse(fs.readFileSync(diOggi, 'utf8'));
    const vecchio = path.join(compiti, `daily-tasks-${giorno(-2)}.json`);
    const piuVecchio = path.join(compiti, `daily-tasks-${giorno(-5)}.json`);
    fs.renameSync(diOggi, vecchio);
    fs.writeFileSync(vecchio, `${JSON.stringify({ ...originale, date: giorno(-2) }, null, 2)}\n`, 'utf8');
    fs.writeFileSync(piuVecchio, `${JSON.stringify({ date: giorno(-5), generated_at: originale.generated_at, tasks: [] }, null, 2)}\n`, 'utf8');
    const testoVecchio = fs.readFileSync(vecchio, 'utf8');

    const uscita = riuscito(['tasks'], cartella);
    assert.match(uscita, new RegExp(`^${originale.tasks.length} tasks for ${OGGI} · \\d+ in Q1\\n`));
    assert.equal(path.resolve(uscita.trimEnd().split('\n').at(-1).replace(/^Written to /, '')), path.resolve(diOggi));
    assert.deepEqual(JSON.parse(fs.readFileSync(diOggi, 'utf8')), originale, 'stessi task, con la data di oggi');
    assert.equal(fs.readFileSync(vecchio, 'utf8'), testoVecchio, 'il file di partenza resta com’era');
    assert.deepEqual(fs.readdirSync(compiti).sort(), [piuVecchio, vecchio, diOggi].map((p) => path.basename(p)).sort());
  });

  test('senza nessun file dei task: errore su stderr e codice 1', () => {
    const cartella = cartellaTemporanea();
    prepara({ dati: cartella, adesso: ANCORA });
    fs.renameSync(path.join(cartella, 'l3', 'tasks'), path.join(cartella, 'l3', 'tasks-da-parte'));
    const esito = sbk(['tasks'], cartella);
    assert.deepEqual(esito, { codice: 1, uscita: '', errore: 'No tasks file to start from\n' });
  });
});

// ---- draft ---------------------------------------------------------------------------------------------------------

function controllaFormaBozza(testo) {
  const righe = testo.split('\n');
  assert.equal(righe.pop(), '');
  assert.match(righe[0], /^To: [a-z]+\.[a-z]+@[a-z]+\.example$/);
  assert.match(righe[1], /^Subject: \S.*$/);
  assert.equal(righe[2], '');
  assert.equal(righe.at(-1), 'Draft · Review and adapt before sending');
  const fondata = righe.at(-2).match(/^grounded in (\d+) messages$/);
  assert.ok(fondata, 'penultima riga «grounded in N messages»');
  assert.equal(righe.at(-3), '');
  const corpo = righe.slice(3, -3);
  assert.ok(corpo[0].length > 0 && corpo.at(-1).length > 0);
  const frasi = corpo.join(' ').split(/(?<=[.!?])\s+/).filter((frase) => frase.trim());
  assert.ok(frasi.length >= 3 && frasi.length <= 6, `da 3 a 6 frasi, trovate ${frasi.length}`);
  return { a: righe[0].slice(4), oggetto: righe[1].slice(9), corpo, messaggi: Number(fondata[1]) };
}

describe('sbk draft', () => {
  test('senza argomenti: le tre email che aspettano risposta, in ordine', () => {
    const atteso = [
      '3 emails need a reply · Giulia Conti · Mario Rossi · Paolo Riva',
      '',
      `1. Giulia Conti <giulia.conti@globex.example> · "Term sheet markup" · ${giorno(-1)}`,
      `2. Mario Rossi <mario.rossi@acme.example> · "Pilot, next steps" · ${giorno(-3)}`,
      `3. Paolo Riva <paolo.riva@initech.example> · "Intro to our CTO" · ${giorno(-2)}`,
      '',
    ].join('\n');
    const uscita = riuscito(['draft']);
    assert.equal(uscita, atteso);
    const righe = uscita.split('\n');
    assert.match(righe[0], /^\d+ emails need a reply( · [A-Z][a-z]+ [A-Z][a-z]+)+$/);
    for (const riga of righe.slice(2, 5)) assert.match(riga, /^\d\. [A-Z][a-z]+ [A-Z][a-z]+ <[a-z.]+@[a-z]+\.example> · "[^"]+" · \d{4}-\d{2}-\d{2}$/);
    assert.ok(!uscita.includes('Chiara Fontana') && !uscita.includes('Lucia Bianchi'), 'chi è solo da riallacciare non è in elenco');
  });

  test('la bozza per Giulia Conti', () => {
    const uscita = riuscito(['draft', 'Giulia Conti']);
    const righe = uscita.split('\n');
    assert.deepEqual(righe.slice(0, 5), [
      'To: giulia.conti@globex.example',
      'Subject: Re: Term sheet markup',
      '',
      "Hi Giulia, thanks for the markup. On the two open points, here's where we land.",
      '',
    ]);
    assert.deepEqual(righe.slice(-4), ['', 'grounded in 14 messages', 'Draft · Review and adapt before sending', '']);
    const bozza = controllaFormaBozza(uscita);
    assert.match(bozza.corpo.join(' '), /net 60/);
    assert.match(bozza.corpo.join(' '), /5% cap/);
  });

  test('le cinque bozze: destinatario, oggetto e messaggi su cui si fondano', () => {
    const attese = [
      ['Giulia Conti', 'giulia.conti@globex.example', 'Re: Term sheet markup', 14, /^Hi Giulia, /],
      ['Mario Rossi', 'mario.rossi@acme.example', 'Re: Pilot, next steps', 9, /^Hi Mario, /],
      ['Paolo Riva', 'paolo.riva@initech.example', 'Re: Intro to our CTO', 5, /^Hi Paolo, /],
      ['Chiara Fontana', 'chiara.fontana@mail.example', 'Catching up', 6, /^Hi Chiara, /],
      ['Lucia Bianchi', 'lucia.bianchi@mail.example', 'Catching up', 4, /^Hi Lucia, /],
    ];
    for (const [nome, a, oggetto, messaggi, saluto] of attese) {
      const bozza = controllaFormaBozza(riuscito(['draft', nome]));
      assert.deepEqual({ a: bozza.a, oggetto: bozza.oggetto, messaggi: bozza.messaggi }, { a, oggetto, messaggi }, nome);
      assert.match(bozza.corpo[0], saluto);
    }
    assert.equal(fs.readdirSync(path.join(DATI, 'l3', 'drafts')).length, 5);
  });

  test('si chiede per nome, per email o per una parte del nome, senza distinguere le maiuscole', () => {
    const giulia = riuscito(['draft', 'Giulia Conti']);
    for (const testo of ['giulia conti', 'GIULIA.CONTI@GLOBEX.EXAMPLE', 'giulia', 'Giulia Conti <giulia.conti@globex.example>']) {
      assert.equal(riuscito(['draft', testo]), giulia, `«${testo}» doveva dare la bozza per Giulia`);
    }
    assert.match(riuscito(['draft', 'm.rossi@acme.example']), /^To: mario\.rossi@acme\.example\n/);
  });

  test('persona senza bozza: messaggio su stderr e codice 1', () => {
    assert.deepEqual(sbk(['draft', 'Tom Baker']), { codice: 1, uscita: '', errore: 'No draft available for "Tom Baker"\n' });
    assert.deepEqual(sbk(['draft', 'Nessuno Inesistente']), { codice: 1, uscita: '', errore: 'No draft available for "Nessuno Inesistente"\n' });
  });
});

// ---- profili -------------------------------------------------------------------------------------------------------

describe('profili l3/profiles', () => {
  test('ogni persona ha un profilo nella forma del contratto', () => {
    const relazioni = leggi('l3/relationships.json');
    for (const persona of leggi('exports/people.json')) {
      const profilo = leggi(`l3/profiles/${persona.id}.json`);
      assert.deepEqual(Object.keys(profilo), ['id', 'name', 'circle', 'facts', 'commitments', 'timeline', 'weekly_contacts']);
      assert.equal(profilo.id, persona.id);
      assert.equal(profilo.name, persona.name);
      assert.match(profilo.circle, /^(inner|affinity|sympathy|active)$/);

      const ruoli = profilo.facts.filter((fatto) => fatto.kind === 'role');
      assert.ok(ruoli.length >= 1, `${persona.name}: almeno un ruolo`);
      assert.equal(ruoli.filter((fatto) => fatto.valid_to === null).length, 1, `${persona.name}: un solo ruolo attuale`);
      for (const fatto of profilo.facts) {
        assert.deepEqual(Object.keys(fatto), ['kind', 'value', 'company', 'source', 'confidence', 'valid_from', 'valid_to', 'superseded_by']);
        assert.equal(fatto.company, persona.company);
        assert.ok(fatto.confidence > 0 && fatto.confidence <= 1);
        assert.match(fatto.valid_from, /^\d{4}-\d{2}-\d{2}$/);
        assert.ok(fatto.valid_from <= OGGI);
        assert.equal(fatto.valid_to === null, fatto.superseded_by === null, 'un ruolo chiuso dice da cosa è stato sostituito');
        if (fatto.valid_to !== null) assert.ok(fatto.valid_from < fatto.valid_to && fatto.valid_to < OGGI);
      }
      for (const impegno of profilo.commitments) {
        assert.deepEqual(Object.keys(impegno), ['text', 'by', 'due', 'source', 'quote', 'open']);
        assert.match(impegno.due, /^\d{4}-\d{2}-\d{2}$/);
        assert.equal(typeof impegno.open, 'boolean');
      }

      assert.ok(profilo.timeline.length >= 1 && profilo.timeline.length <= 8);
      for (const [i, voce] of profilo.timeline.entries()) {
        assert.deepEqual(Object.keys(voce), ['when', 'source', 'title']);
        assert.match(voce.when, /^\d{4}-\d{2}-\d{2}$/);
        assert.ok(voce.when < OGGI, 'la storia non contiene il futuro');
        assert.match(voce.source, /^(email|calendar|slack|recording|note)$/);
        if (i > 0) assert.ok(voce.when <= profilo.timeline[i - 1].when, 'dal più recente al più vecchio');
      }

      assert.equal(profilo.weekly_contacts.length, 18);
      assert.ok(profilo.weekly_contacts.every((n) => Number.isInteger(n) && n >= 0));
      // L'ultima settimana con contatti è quella dell'ultimo contatto della scheda.
      const relazione = relazioni.find((candidata) => candidata.person_id === persona.id);
      const settimaneFa = Math.floor(giorniFra(relazione.last_contact, OGGI) / 7);
      assert.ok(profilo.weekly_contacts[17 - settimaneFa] > 0, `${persona.name}: contatti nella settimana dell'ultimo contatto`);
      assert.ok(profilo.weekly_contacts.slice(18 - settimaneFa).every((n) => n === 0), `${persona.name}: niente contatti dopo l'ultimo`);
      assert.equal(relazione.circle, profilo.circle);
    }
  });

  test('Mario Rossi: i due ruoli e la promessa del contratto', () => {
    const anno = ancora.getFullYear();
    const profilo = leggi('l3/profiles/person_3f9a1c.json');
    assert.equal(profilo.circle, 'active');
    assert.deepEqual(profilo.facts, [
      { kind: 'role', value: 'Head of Partnerships', company: 'Acme', source: 'email signature', confidence: 0.88, valid_from: `${anno}-01-01`, valid_to: null, superseded_by: null },
      { kind: 'role', value: 'Sales lead', company: 'Acme', source: 'crm', confidence: 0.85, valid_from: `${anno - 2}-03-01`, valid_to: `${anno - 1}-12-31`, superseded_by: 'Head of Partnerships' },
    ]);
    const alVenerdi = (5 - mezzogiorno(ancora, 0).getDay() + 7) % 7;
    assert.deepEqual(profilo.commitments[0], {
      text: 'Send the pilot proposal by Friday',
      by: 'Mario Rossi',
      due: giorno(alVenerdi),
      source: 'recording',
      quote: 'we can send you the pilot proposal by Friday',
      open: true,
    });
    assert.deepEqual(profilo.timeline[0], { when: giorno(-2), source: 'slack', title: '#acme pilot thread' });
    assert.deepEqual(profilo.timeline[1], { when: giorno(-3), source: 'email', title: 'Pilot, next steps' });
  });

  test('Giulia Conti: Partnerships Manager dal 2024, poi Head of Partnerships', () => {
    const giulia = leggi('exports/people.json').find((persona) => persona.name === 'Giulia Conti');
    const { facts } = leggi(`l3/profiles/${giulia.id}.json`);
    assert.equal(facts.length, 2);
    const attuale = facts.find((fatto) => fatto.valid_to === null);
    const vecchio = facts.find((fatto) => fatto.valid_to !== null);
    assert.equal(attuale.value, 'Head of Partnerships');
    assert.equal(vecchio.value, 'Partnerships Manager');
    assert.equal(vecchio.superseded_by, 'Head of Partnerships');
    assert.ok(vecchio.valid_from.startsWith(`${ancora.getFullYear() - 2}-`), 'dal 2024 con l’ancora nel 2026');
    assert.ok(vecchio.valid_to < attuale.valid_from);
  });

  test('le persone principali hanno da 4 a 8 voci recenti nella storia', () => {
    const persone = leggi('exports/people.json');
    for (const nome of ['Mario Rossi', 'Giulia Conti', 'Paolo Riva', 'Chiara Fontana', 'Lucia Bianchi', 'Tom Baker', 'Marco Ferri', 'Anna Greco']) {
      const { timeline } = leggi(`l3/profiles/${persone.find((persona) => persona.name === nome).id}.json`);
      assert.ok(timeline.length >= 4 && timeline.length <= 8, `${nome}: ${timeline.length} voci`);
    }
  });
});

// ---- sicurezza -----------------------------------------------------------------------------------------------------

describe('sicurezza della cartella dati', () => {
  test('senza SBK_DATA_DIR il comando si rifiuta con codice 2', () => {
    for (const ambiente of [ambienteCon({}, ['SBK_DATA_DIR']), ambienteCon({ SBK_DATA_DIR: '' })]) {
      for (const argomenti of [['lookup', 'Mario Rossi'], ['decay'], ['tasks']]) {
        const esito = lancia(SBK, argomenti, ambiente);
        assert.equal(esito.codice, 2);
        assert.equal(esito.uscita, '');
        assert.match(esito.errore, /SBK_DATA_DIR/);
      }
    }
  });

  test('una cartella senza segnaposto non è del sostituto: codice 2 e niente scritto', () => {
    const cartella = cartellaTemporanea();
    const esito = sbk(['tasks'], cartella);
    assert.equal(esito.codice, 2);
    assert.match(esito.errore, /SOSTITUTO-DI-PROVA\.txt/);
    assert.deepEqual(fs.readdirSync(cartella), []);
  });

  test('«.sbk-data» nella home è rifiutata dal comando e da prepara, anche se esiste già', () => {
    assert.equal(motivoRifiutoCartella(path.join(os.homedir(), '.sbk-data')), 'riservata');
    assert.equal(motivoRifiutoCartella(path.join(os.homedir(), '.sbk-data', 'sotto')), 'riservata');
    assert.equal(motivoRifiutoCartella(undefined), 'mancante');
    assert.equal(motivoRifiutoCartella(DATI), null);

    // I lanci veri usano una home finta: così nella home vera non può finire niente, nemmeno per sbaglio.
    const casa = cartellaTemporanea();
    const riservata = path.join(casa, '.sbk-data');
    const ambiente = ambienteCon({ USERPROFILE: casa, HOME: casa }, ['SBK_DATA_DIR']);

    const comando = lancia(SBK, ['decay'], { ...ambiente, SBK_DATA_DIR: riservata });
    assert.equal(comando.codice, 2);
    assert.equal(comando.uscita, '');
    assert.match(comando.errore, /\.sbk-data/);
    const preparazione = lancia(PREPARA, ['--dati', riservata, '--adesso', ANCORA], ambiente);
    assert.equal(preparazione.codice, 2);
    assert.match(preparazione.errore, /\.sbk-data/);
    assert.equal(fs.existsSync(riservata), false, 'la cartella non è stata creata');

    fs.mkdirSync(riservata);
    fs.writeFileSync(path.join(riservata, SEGNAPOSTO), 'finto segnaposto', 'utf8');
    fs.writeFileSync(path.join(riservata, 'vero.txt'), 'dati veri', 'utf8');
    const prima = fotografa(riservata);
    assert.equal(lancia(SBK, ['tasks'], { ...ambiente, SBK_DATA_DIR: riservata }).codice, 2);
    assert.equal(lancia(PREPARA, ['--dati', riservata, '--adesso', ANCORA], ambiente).codice, 2);
    assert.deepEqual(fotografa(riservata), prima);
  });

  test('prepara senza cartella: codice 2', () => {
    const esito = lancia(PREPARA, ['--adesso', ANCORA], process.env);
    assert.equal(esito.codice, 2);
    assert.match(esito.errore, /--dati/);
    assert.throws(() => prepara({ adesso: ANCORA }), (errore) => errore.codice === 2);
    assert.throws(() => prepara(), (errore) => errore.codice === 2);
  });

  test('prepara non tocca una cartella non vuota senza segnaposto', () => {
    const cartella = cartellaTemporanea();
    fs.mkdirSync(path.join(cartella, 'l3', 'tasks'), { recursive: true });
    fs.mkdirSync(path.join(cartella, 'email', 'raw'), { recursive: true });
    fs.writeFileSync(path.join(cartella, 'appunti.txt'), 'cose mie\n', 'utf8');
    fs.writeFileSync(path.join(cartella, 'l3', 'tasks', 'daily-tasks-2026-03-12.json'), '{"tasks":["veri"]}\n', 'utf8');
    fs.writeFileSync(path.join(cartella, 'email', 'raw', 'vera.json'), '{"vera":true}\n', 'utf8');
    const prima = fotografa(cartella);

    const esito = lancia(PREPARA, ['--dati', cartella, '--adesso', ANCORA], process.env);
    assert.equal(esito.codice, 2);
    assert.equal(esito.uscita, '');
    assert.match(esito.errore, /SOSTITUTO-DI-PROVA\.txt/);
    assert.deepEqual(fotografa(cartella), prima, 'i file che c’erano sono rimasti intatti');

    assert.throws(() => prepara({ dati: cartella, adesso: ANCORA }), (errore) => errore.name === 'Rifiuto' && errore.codice === 2);
    assert.deepEqual(fotografa(cartella), prima);
    assert.equal(fs.existsSync(path.join(cartella, SEGNAPOSTO)), false);
  });

  test('prepara si rifiuta se il percorso è un file o la data non è valida', () => {
    const cartella = cartellaTemporanea();
    const file = path.join(cartella, 'non-una-cartella.txt');
    fs.writeFileSync(file, 'x', 'utf8');
    assert.equal(lancia(PREPARA, ['--dati', file, '--adesso', ANCORA], process.env).codice, 2);
    assert.equal(fs.readFileSync(file, 'utf8'), 'x');

    const nuova = path.join(cartella, 'nuova');
    const esito = lancia(PREPARA, ['--dati', nuova, '--adesso', 'non-una-data'], process.env);
    assert.equal(esito.codice, 2);
    assert.equal(fs.existsSync(nuova), false);
    assert.equal(lancia(PREPARA, ['--dati', nuova, '--adesso'], process.env).codice, 2);
    assert.equal(lancia(PREPARA, ['--dati', nuova, '--altro', 'x'], process.env).codice, 2);
    assert.equal(fs.existsSync(nuova), false);
  });

  test('con il segnaposto prepara rigenera solo le sue sottocartelle', () => {
    const cartella = cartellaTemporanea();
    prepara({ dati: cartella, adesso: ANCORA });
    fs.writeFileSync(path.join(cartella, 'appunti.txt'), 'cose mie\n', 'utf8');
    fs.mkdirSync(path.join(cartella, 'altro'));
    fs.writeFileSync(path.join(cartella, 'altro', 'nota.txt'), 'resta qui\n', 'utf8');
    fs.writeFileSync(path.join(cartella, 'l3', 'avanzo.json'), '{}\n', 'utf8');
    fs.writeFileSync(path.join(cartella, 'l3', 'tasks', `daily-tasks-${giorno(-1)}.json`), '{}\n', 'utf8');

    const esito = prepara({ dati: cartella, adesso: ANCORA });
    assert.equal(path.resolve(esito.dati), path.resolve(cartella));
    const dopo = fotografa(cartella);
    assert.equal(dopo['appunti.txt'], 'cose mie\n');
    assert.equal(dopo['altro/nota.txt'], 'resta qui\n');
    assert.ok(!('l3/avanzo.json' in dopo), 'le sottocartelle del sostituto si rigenerano da zero');
    assert.ok(!(`l3/tasks/daily-tasks-${giorno(-1)}.json` in dopo));
    const { 'appunti.txt': _appunti, 'altro/nota.txt': _nota, ...generati } = dopo;
    assert.deepEqual(generati, fotoIniziale);
    assert.deepEqual(
      fs.readdirSync(cartella).sort(),
      [SEGNAPOSTO, 'altro', 'appunti.txt', ...SOTTOCARTELLE].sort(),
    );
  });
});

// ---- ripetibilità e tempo ------------------------------------------------------------------------------------------

describe('ripetibilità e ancora', () => {
  test('due cartelle generate con la stessa ancora sono identiche', () => {
    const altra = cartellaTemporanea();
    const esito = prepara({ dati: altra, adesso: new Date(ANCORA) });
    assert.deepEqual({ ancora: esito.ancora, oggi: esito.oggi }, { ancora: ANCORA, oggi: OGGI });
    const foto = fotografa(altra);
    assert.equal(esito.file, Object.keys(foto).length);
    assert.deepEqual(foto, fotoIniziale);
  });

  test('due esecuzioni dello stesso comando danno la stessa uscita, anche su un’altra cartella', () => {
    const altra = cartellaTemporanea();
    prepara({ dati: altra, adesso: ANCORA });
    const comandi = [['lookup', 'Giulia Conti'], ['search', 'rollout plan'], ['brief'], ['decay'], ['draft'], ['draft', 'Paolo Riva']];
    for (const argomenti of comandi) {
      const prima = riuscito(argomenti);
      assert.equal(riuscito(argomenti), prima, argomenti.join(' '));
      assert.equal(riuscito(argomenti, altra), prima, `${argomenti.join(' ')} su un'altra cartella`);
    }
    const senzaPercorso = (uscita) => uscita.replace(/^Written to .*$/m, 'Written to <file>');
    assert.equal(senzaPercorso(riuscito(['tasks'], altra)), senzaPercorso(riuscito(['tasks'])));
  });

  test('il mondo è una funzione pura dell’ancora: cambia l’ancora, si spostano le date', () => {
    assert.deepEqual(creaMondo(new Date(ANCORA)), creaMondo(new Date(ANCORA)));

    const altraAncora = new Date('2026-07-01T08:00:00Z');
    const altro = creaMondo(altraAncora);
    const base = creaMondo(new Date(ANCORA));
    assert.equal(altro.oggi, giornoDi(altraAncora, 0));
    assert.equal(altro.relazioni.find((r) => r.name === 'Mario Rossi').last_contact, giornoDi(altraAncora, -2));
    assert.deepEqual(altro.emailInAttesa.map((e) => e.received), [giornoDi(altraAncora, -1), giornoDi(altraAncora, -3), giornoDi(altraAncora, -2)]);
    assert.equal(altro.riunioni[0].start, '2026-07-01T08:12:00Z');
    assert.equal(altro.riunioni[1].start, '2026-07-01T08:50:00Z');
    assert.equal(altro.task.date, altro.oggi);
    assert.ok(altro.brief.text.startsWith(`# Digest ${altro.oggi.slice(8)}/${altro.oggi.slice(5, 7)}/${altro.oggi.slice(0, 4)}\n`));
    // Gli id delle persone non dipendono dall'ancora; quelli dei record nemmeno.
    assert.deepEqual(altro.persone.map((p) => p.id), base.persone.map((p) => p.id));
    assert.deepEqual(altro.record.map((r) => r.l1.id).sort(), base.record.map((r) => r.l1.id).sort());
    assert.throws(() => creaMondo(new Date('non-una-data')), TypeError);
  });

  test('i comandi che leggono non scrivono: la cartella dati è rimasta com’era', () => {
    for (const argomenti of [['lookup', 'Mario Rossi'], ['search', 'pilot'], ['brief'], ['decay'], ['draft'], ['draft', 'Mario Rossi'], ['tasks']]) riuscito(argomenti);
    assert.deepEqual(fotografa(DATI), fotoIniziale);
  });
});

// ---- altri comandi e import ----------------------------------------------------------------------------------------

describe('altri comandi', () => {
  test('--version', () => {
    assert.deepEqual(sbk(['--version']), { codice: 0, uscita: 'sbk-finto 0.1.0 (sostituto di prova, non è SBK)\n', errore: '' });
    assert.equal(lancia(SBK, ['--version'], ambienteCon({}, ['SBK_DATA_DIR'])).uscita, 'sbk-finto 0.1.0 (sostituto di prova, non è SBK)\n');
  });

  test('pipeline e monitor non ci sono nel sostituto', () => {
    for (const comando of ['pipeline', 'monitor']) {
      assert.deepEqual(sbk([comando]), { codice: 2, uscita: '', errore: 'Not available in the stand-in\n' });
    }
  });

  test('comando sconosciuto o mancante: uso breve su stderr e codice 2', () => {
    for (const argomenti of [[], ['inventato'], ['LOOKUP', 'Mario Rossi']]) {
      const esito = sbk(argomenti);
      assert.equal(esito.codice, 2);
      assert.equal(esito.uscita, '');
      assert.match(esito.errore, /Usage: sbk <command> \[arguments\]/);
      assert.ok(esito.errore.split('\n').length <= 12, 'uso breve');
    }
  });

  test('importati, i moduli non eseguono niente e non chiudono il processo', async () => {
    // prepara.mjs e mondo.mjs sono importati in cima a questo file: se avessero eseguito qualcosa non saremmo qui.
    const modulo = await import(pathToFileURL(SBK).href);
    assert.equal(typeof modulo.esegui, 'function');
    assert.deepEqual(modulo.esegui(['--version']), { codice: 0, uscita: 'sbk-finto 0.1.0 (sostituto di prova, non è SBK)\n', errore: '' });
    assert.deepEqual(modulo.esegui(['decay'], {}).codice, 2);
    assert.equal(modulo.esegui(['lookup', 'Mario Rossi'], { SBK_DATA_DIR: DATI }).uscita, riuscito(['lookup', 'Mario Rossi']));
    assert.equal(process.exitCode ?? 0, 0);
  });
});
