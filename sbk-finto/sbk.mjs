// SOSTITUTO DI PROVA di SBK. Non è SBK e non ne contiene il codice: risponde agli stessi comandi su dati di esempio inventati.
//
// sbk.mjs: il comando finto. Uso: node sbk-finto/sbk.mjs <comando> [argomenti]
// Comandi: lookup, search, brief, decay, tasks, draft, --version. Il formato dell'uscita è in docs/CONTRATTO-SBK.md.
// Legge solo i file generati da prepara.mjs nella cartella `SBK_DATA_DIR` (non ricalcola il mondo dall'orologio) e
// scrive un file solo: quello dei task del giorno, dentro la stessa cartella.

import fs from 'node:fs';
import path from 'node:path';
import { SEGNAPOSTO, lanciatoDirettamente, motivoRifiutoCartella } from './prepara.mjs';

const VERSIONE = 'sbk-finto 0.1.0 (sostituto di prova, non è SBK)';

const USO = [
  'Usage: sbk <command> [arguments]',
  '  lookup "<name or email>"',
  '  search "<question>" [--no-synthesis]',
  '  brief',
  '  decay',
  '  tasks',
  '  draft ["<name or email>"]',
  '  --version',
  'Stand-in for tests on invented sample data: this is not SBK.',
].join('\n');

/** Un esito che non è un guasto: un messaggio per stderr e un codice d'uscita diverso da zero. */
class Fallimento extends Error {
  constructor(codice, messaggio) {
    super(messaggio);
    this.name = 'Fallimento';
    this.codice = codice;
  }
}

// ---- Cartella dati -------------------------------------------------------------------------------------------------

/** Controlla la cartella indicata da `SBK_DATA_DIR` e legge l'ancora: si rifiuta (codice 2) se non è una cartella di prova. */
function apriDati(ambiente) {
  const indicata = ambiente.SBK_DATA_DIR;
  const motivo = motivoRifiutoCartella(indicata);
  if (motivo === 'mancante') {
    throw new Fallimento(2, 'SBK_DATA_DIR is not set: the stand-in only works on an explicit test data folder');
  }
  const cartella = path.resolve(indicata);
  if (motivo === 'riservata') {
    throw new Fallimento(2, `Refusing to use ${cartella}: ".sbk-data" in the home folder belongs to the real SBK`);
  }
  if (!fs.existsSync(path.join(cartella, SEGNAPOSTO))) {
    throw new Fallimento(2, `${cartella} is not a stand-in data folder (${SEGNAPOSTO} is missing): run "node sbk-finto/prepara.mjs --dati <folder>" first`);
  }
  const dati = { cartella, oggi: null };
  const meta = leggiJson(dati, 'l3/meta.json');
  if (!meta || meta.stand_in !== true || typeof meta.today !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(meta.today)) {
    throw new Fallimento(2, `${cartella} has no valid l3/meta.json: run "node sbk-finto/prepara.mjs --dati <folder>" again`);
  }
  dati.oggi = meta.today;
  return dati;
}

function leggiJson(dati, relativo) {
  const file = path.join(dati.cartella, ...relativo.split('/'));
  let testo;
  try {
    testo = fs.readFileSync(file, 'utf8');
  } catch {
    throw new Fallimento(1, `Missing data file: ${relativo}`);
  }
  try {
    return JSON.parse(testo);
  } catch {
    throw new Fallimento(1, `Unreadable data file: ${relativo}`);
  }
}

/** Tutti i record L1: le righe di `enriched/*.jsonl`. */
function leggiRecord(dati) {
  const cartella = path.join(dati.cartella, 'enriched');
  if (!fs.existsSync(cartella)) return [];
  const record = [];
  for (const nome of fs.readdirSync(cartella).filter((n) => n.endsWith('.jsonl')).sort()) {
    for (const riga of fs.readFileSync(path.join(cartella, nome), 'utf8').split('\n')) {
      if (!riga.trim()) continue;
      try {
        record.push(JSON.parse(riga));
      } catch {
        throw new Fallimento(1, `Unreadable data file: enriched/${nome}`);
      }
    }
  }
  return record;
}

// ---- Persone -------------------------------------------------------------------------------------------------------

/**
 * Cerca una persona senza distinguere maiuscole e minuscole: prima per nome, alias o email uguali, poi per una parte
 * del nome. Se più persone corrispondono vince il punteggio più alto.
 */
function trovaPersona(persone, relazioni, testo) {
  const fraAngoli = testo.match(/<([^<>\s]+@[^<>\s]+)>/);
  const cercato = (fraAngoli ? fraAngoli[1] : testo).trim().toLowerCase();
  if (!cercato) return null;
  const punteggio = (persona) => Number(relazioni.get(persona.id)?.score ?? 0);
  const migliore = (trovate) =>
    [...trovate].sort((a, b) => punteggio(b) - punteggio(a) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))[0] ?? null;
  const valori = (persona) => [persona.name, ...(persona.emails ?? []), ...(persona.aliases ?? []).map((alias) => alias.value)];
  const uguali = persone.filter((persona) => valori(persona).some((valore) => String(valore).toLowerCase() === cercato));
  if (uguali.length > 0) return migliore(uguali);
  return migliore(persone.filter((persona) => persona.name.toLowerCase().includes(cercato)));
}

function leggiRelazioni(dati) {
  return new Map(leggiJson(dati, 'l3/relationships.json').map((relazione) => [relazione.person_id, relazione]));
}

// ---- lookup --------------------------------------------------------------------------------------------------------

function comandoLookup(dati, argomenti) {
  const testo = argomenti.join(' ').trim();
  if (!testo) throw new Fallimento(2, USO);
  const relazioni = leggiRelazioni(dati);
  const persona = trovaPersona(leggiJson(dati, 'exports/people.json'), relazioni, testo);
  if (!persona) throw new Fallimento(1, `No match for "${testo}"`);
  const relazione = relazioni.get(persona.id) ?? {};
  const conteggi = relazione.counts ?? {};
  const emails = persona.emails ?? [];

  const bordo = '='.repeat(44);
  const righe = [bordo, `  ${persona.name}`];
  if (persona.company) righe.push(`  ${persona.company}`);
  if (emails.length > 0) righe.push(`  ${emails[0]}`);
  righe.push(`  Score: ${Number(relazione.score ?? 0).toFixed(1)}  |  ID: ${persona.id}`, bordo, '');
  if (relazione.last_contact) righe.push(`  Last contact: ${relazione.last_contact}`);
  righe.push(
    `  Email: ${conteggi.email_threads ?? 0} threads`,
    `  Meetings: ${conteggi.meetings ?? 0} events`,
    `  Attio notes: ${conteggi.attio_notes ?? 0}`,
  );
  if (emails.length > 0) {
    const etichetta = '  Email aliases: ';
    righe.push('');
    emails.forEach((email, i) => {
      righe.push(`${i === 0 ? etichetta : ' '.repeat(etichetta.length)}${email}${i < emails.length - 1 ? ',' : ''}`);
    });
  }
  return `${righe.join('\n')}\n`;
}

// ---- search --------------------------------------------------------------------------------------------------------

const TIPO_PER_FONTE = { email: 'email', calendar: 'calendar', slack: 'slack', plaud: 'recording', attio: 'note' };

const PAROLE_VUOTE = new Set(
  ('a an the and or but of to in on for with about at by from as into over is are was were be been being do does did ' +
    'have has had i you we they he she it me us them my your our their his her its this that these those what which ' +
    'who whom whose when where why how any some there here can could would should will shall may might must tell ' +
    'show give find please not no yes if so than then also just up out').split(' '),
);

/** Le parole utili di un testo: minuscole, senza parole vuote, senza la «s» del plurale. */
function parole(testo) {
  const trovate = [];
  for (const grezza of String(testo).toLowerCase().match(/[a-z0-9]+/g) ?? []) {
    if (grezza.length < 2 || PAROLE_VUOTE.has(grezza)) continue;
    trovate.push(grezza.length > 3 && grezza.endsWith('s') && !grezza.endsWith('ss') ? grezza.slice(0, -1) : grezza);
  }
  return trovate;
}

function dataLocale(iso) {
  const quando = new Date(iso);
  if (Number.isNaN(quando.getTime())) return String(iso).slice(0, 10);
  const due = (numero) => String(numero).padStart(2, '0');
  return `${quando.getFullYear()}-${due(quando.getMonth() + 1)}-${due(quando.getDate())}`;
}

/** Spezza un testo in righe di al massimo `larghezza` caratteri, senza tagliare le parole. */
function aCapo(testo, larghezza) {
  const righe = [];
  let riga = '';
  for (const parola of testo.split(/\s+/).filter(Boolean)) {
    if (riga === '') riga = parola;
    else if (riga.length + 1 + parola.length <= larghezza) riga += ` ${parola}`;
    else {
      righe.push(riga);
      riga = parola;
    }
  }
  if (riga) righe.push(riga);
  return righe;
}

function estratto(testo, massimo = 80) {
  const piatto = String(testo).replace(/\s+/g, ' ').trim();
  if (piatto.length <= massimo) return piatto;
  const taglio = piatto.lastIndexOf(' ', massimo);
  return `${piatto.slice(0, taglio > 40 ? taglio : massimo).replace(/[ ,;:.]+$/, '')}…`;
}

function frasi(testo) {
  return String(testo).replace(/\s+/g, ' ').trim().split(/(?<=[.!?])\s+/).filter(Boolean);
}

function comandoSearch(dati, argomenti) {
  const senzaSintesi = argomenti.includes('--no-synthesis');
  const domanda = argomenti.filter((argomento) => argomento !== '--no-synthesis').join(' ').trim();
  if (!domanda) throw new Fallimento(2, USO);

  const cercate = new Set(parole(domanda));
  const record = leggiRecord(dati);
  const perId = new Map(record.map((r) => [r.id, r]));
  const fonte = (r) => ({ tipo: TIPO_PER_FONTE[r.source] ?? r.source, data: dataLocale(r.when), titolo: r.title, testo: r.text });

  // 1. Le risposte note del mondo: la domanda deve toccare ogni gruppo di parole; vince chi ne tocca di più.
  let nota = null;
  let colpiMigliori = 0;
  for (const candidata of leggiJson(dati, 'l3/answers.json')) {
    const gruppi = Array.isArray(candidata.all) ? candidata.all : [];
    if (gruppi.length === 0 || !gruppi.every((gruppo) => gruppo.some((parola) => cercate.has(parola)))) continue;
    const colpi = new Set(gruppi.flat().filter((parola) => cercate.has(parola))).size;
    if (colpi > colpiMigliori) {
      nota = candidata;
      colpiMigliori = colpi;
    }
  }
  const fontiNote = nota && Array.isArray(nota.sources) ? nota.sources.map((id) => perId.get(id)).filter(Boolean) : [];

  // 2. I record con parole in comune: nel titolo valgono doppio; a parità vince il più recente.
  const pertinenti = record
    .map((r) => {
      const nelTitolo = new Set(parole(r.title));
      const nelTesto = new Set(parole(`${r.text} ${r.who}`));
      let punti = 0;
      for (const parola of cercate) punti += (nelTitolo.has(parola) ? 2 : 0) + (nelTesto.has(parola) ? 1 : 0);
      return { r, punti };
    })
    .filter((voce) => voce.punti > 0)
    .sort((a, b) => b.punti - a.punti || (a.r.when < b.r.when ? 1 : a.r.when > b.r.when ? -1 : 0) || (a.r.id < b.r.id ? -1 : 1))
    .map((voce) => voce.r);

  if (senzaSintesi) {
    const grezzi = [...fontiNote, ...pertinenti.filter((r) => !fontiNote.includes(r))].slice(0, 5).map(fonte);
    if (grezzi.length === 0) return 'No results.\n';
    return `${grezzi.map((f) => `${f.tipo} · ${f.data} · "${f.titolo}" · ${estratto(f.testo)}`).join('\n')}\n`;
  }

  let testo;
  let fonti;
  if (nota) {
    testo = nota.text;
    fonti = fontiNote.map(fonte);
  } else if (pertinenti.length > 0) {
    const scelti = pertinenti.slice(0, 2);
    testo = (scelti.length === 1 ? frasi(scelti[0].text).slice(0, 2) : scelti.map((r) => frasi(r.text)[0])).join(' ').replace(/\.$/, '');
    fonti = scelti.map(fonte);
  } else {
    return '\n## Answer\n\nNo results.\n';
  }

  const righe = ['', '## Answer', '', ...aCapo(testo, 55)];
  if (fonti.length > 0) {
    righe.push(fonti.map((f) => `[${f.tipo}, ${f.data}]`).join(' '), '', '---');
    fonti.forEach((f, i) => righe.push(`${i === 0 ? 'Sources: ' : '         '}${f.tipo} · ${f.data} · "${f.titolo}"`));
  }
  return `${righe.join('\n')}\n`;
}

// ---- brief ---------------------------------------------------------------------------------------------------------

function comandoBrief(dati) {
  let testo;
  try {
    testo = fs.readFileSync(path.join(dati.cartella, 'l3', 'brief', `brief-${dati.oggi}.md`), 'utf8');
  } catch {
    throw new Fallimento(1, `No brief for ${dati.oggi}`);
  }
  return testo.endsWith('\n') ? testo : `${testo}\n`;
}

// ---- decay ---------------------------------------------------------------------------------------------------------

function comandoDecay(dati) {
  const raffreddamento = leggiJson(dati, 'l3/decay.json');
  const voci = Array.isArray(raffreddamento.relationships) ? raffreddamento.relationships : [];
  if (voci.length === 0) return 'No relationships need attention\n';

  const distacchi = voci.map((voce) => `${Number(voce.ratio).toFixed(1)}× ${voce.pronoun ?? 'their'} usual gap`);
  const largoNome = Math.max(16, ...voci.map((voce) => voce.name.length + 2));
  const largaCerchia = Math.max(10, ...voci.map((voce) => voce.circle.length + 2));
  const largoDistacco = Math.max(...distacchi.map((distacco) => distacco.length)) + 2;
  const righe = [`${voci.length} ${voci.length === 1 ? 'relationship needs' : 'relationships need'} attention`, ''];
  voci.forEach((voce, i) => {
    righe.push(`${voce.name.padEnd(largoNome)}${voce.circle.padEnd(largaCerchia)}${distacchi[i].padEnd(largoDistacco)}${voce.state}`);
  });
  righe.push('', `alerts today: ${voci.length} of ${raffreddamento.max_alerts ?? 5} · ${raffreddamento.note ?? 'closer circles fade slower'}`);
  return `${righe.join('\n')}\n`;
}

// ---- tasks ---------------------------------------------------------------------------------------------------------

const ETICHETTA_PER_TIPO = {
  meeting_prep: 'calendar prep',
  email_reply: 'email reply',
  slack_thread: 'open thread',
  action_item: 'action item',
  reconnect: 'reconnect',
  entity_review: 'entity review',
  milestone: 'milestone',
};

function comandoTasks(dati) {
  const relativa = 'l3/tasks';
  const cartella = path.join(dati.cartella, 'l3', 'tasks');
  const nomeDiOggi = `daily-tasks-${dati.oggi}.json`;
  const fileDiOggi = path.join(cartella, nomeDiOggi);

  let giornata;
  if (fs.existsSync(fileDiOggi)) {
    giornata = leggiJson(dati, `${relativa}/${nomeDiOggi}`);
  } else {
    // Il file del giorno manca: si ricrea da quello più recente, cambiando solo la data.
    const altri = fs.existsSync(cartella)
      ? fs.readdirSync(cartella).filter((nome) => /^daily-tasks-\d{4}-\d{2}-\d{2}\.json$/.test(nome)).sort()
      : [];
    if (altri.length === 0) throw new Fallimento(1, 'No tasks file to start from');
    giornata = { ...leggiJson(dati, `${relativa}/${altri[altri.length - 1]}`), date: dati.oggi };
    fs.mkdirSync(cartella, { recursive: true });
    fs.writeFileSync(fileDiOggi, `${JSON.stringify(giornata, null, 2)}\n`, 'utf8');
  }

  const tasks = (Array.isArray(giornata.tasks) ? giornata.tasks : []).filter((t) => t && typeof t.title === 'string');
  const inQ1 = tasks.filter((t) => t.quadrant === 'Q1').length;
  const righe = [`${tasks.length} ${tasks.length === 1 ? 'task' : 'tasks'} for ${dati.oggi} · ${inQ1} in Q1`, ''];
  if (tasks.length > 0) {
    const largoTitolo = Math.max(...tasks.map((t) => t.title.length)) + 4;
    for (const t of tasks) {
      righe.push(`[${t.quadrant}] ${String(t.score).padStart(2)}  ${t.title.padEnd(largoTitolo)}${ETICHETTA_PER_TIPO[t.kind] ?? t.kind}`);
    }
    righe.push('');
  }
  righe.push(`Written to ${fileDiOggi}`);
  return `${righe.join('\n')}\n`;
}

// ---- draft ---------------------------------------------------------------------------------------------------------

function leggiBozze(dati) {
  const cartella = path.join(dati.cartella, 'l3', 'drafts');
  if (!fs.existsSync(cartella)) return [];
  return fs
    .readdirSync(cartella)
    .filter((nome) => nome.endsWith('.json'))
    .sort()
    .map((nome) => leggiJson(dati, `l3/drafts/${nome}`));
}

function comandoDraft(dati, argomenti) {
  const testo = argomenti.join(' ').trim();
  const bozze = leggiBozze(dati);

  if (!testo) {
    const inAttesa = bozze
      .filter((bozza) => bozza.needs_reply === true && bozza.original)
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || (a.name < b.name ? -1 : 1));
    if (inAttesa.length === 0) return 'No emails need a reply\n';
    const righe = [
      `${inAttesa.length} ${inAttesa.length === 1 ? 'email needs' : 'emails need'} a reply · ${inAttesa.map((bozza) => bozza.name).join(' · ')}`,
      '',
    ];
    inAttesa.forEach((bozza, i) => {
      righe.push(`${i + 1}. ${bozza.name} <${bozza.to}> · "${bozza.original.subject}" · ${bozza.original.received}`);
    });
    return `${righe.join('\n')}\n`;
  }

  const conBozza = leggiJson(dati, 'exports/people.json').filter((persona) => bozze.some((bozza) => bozza.person_id === persona.id));
  const persona = trovaPersona(conBozza, leggiRelazioni(dati), testo);
  if (!persona) throw new Fallimento(1, `No draft available for "${testo}"`);
  const bozza = bozze.find((candidata) => candidata.person_id === persona.id);
  const righe = [
    `To: ${bozza.to}`,
    `Subject: ${bozza.subject}`,
    '',
    (Array.isArray(bozza.body) ? bozza.body : [String(bozza.body ?? '')]).join('\n\n'),
    '',
    `grounded in ${bozza.grounded_in} messages`,
    'Draft · Review and adapt before sending',
  ];
  return `${righe.join('\n')}\n`;
}

// ---- Instradamento -------------------------------------------------------------------------------------------------

const COMANDI = {
  lookup: comandoLookup,
  search: comandoSearch,
  brief: comandoBrief,
  decay: comandoDecay,
  tasks: comandoTasks,
  draft: comandoDraft,
};

/**
 * Esegue un comando senza toccare il processo: serve anche a chi importa il modulo.
 * @param {string[]} argomenti il comando e i suoi argomenti
 * @param {Record<string, string|undefined>} [ambiente] da qui si legge `SBK_DATA_DIR`
 * @returns {{ codice: number, uscita: string, errore: string }} codice d'uscita, testo per stdout, testo per stderr
 */
export function esegui(argomenti = [], ambiente = process.env) {
  try {
    const [comando, ...resto] = argomenti;
    if (comando === undefined || comando === '') throw new Fallimento(2, USO);
    if (comando === '--version') return { codice: 0, uscita: `${VERSIONE}\n`, errore: '' };
    if (comando === 'pipeline' || comando === 'monitor') throw new Fallimento(2, 'Not available in the stand-in');
    if (!Object.hasOwn(COMANDI, comando)) throw new Fallimento(2, `Unknown command "${comando}"\n${USO}`);
    return { codice: 0, uscita: COMANDI[comando](apriDati(ambiente), resto), errore: '' };
  } catch (errore) {
    if (!(errore instanceof Fallimento)) throw errore;
    return { codice: errore.codice, uscita: '', errore: `${errore.message}\n` };
  }
}

if (lanciatoDirettamente(import.meta.url)) {
  let esito;
  try {
    esito = esegui(process.argv.slice(2), process.env);
  } catch (errore) {
    esito = { codice: 1, uscita: '', errore: `sbk-finto: ${errore instanceof Error ? errore.message : String(errore)}\n` };
  }
  if (esito.uscita) process.stdout.write(esito.uscita);
  if (esito.errore) process.stderr.write(esito.errore);
  process.exitCode = esito.codice;
}
