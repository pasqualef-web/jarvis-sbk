#!/usr/bin/env node
// SOSTITUTO DI PROVA di SBK. NON è SBK e non ne contiene il codice.
//
// Parla come il comando VERO di SBK 0.1.0 (`tools/sbk_cli.py` nella sua repo): stessi comandi, stesse opzioni,
// stesse forme d'uscita, stessi codici. Le forme sono state copiate dal codice di SBK e, per `lookup` e `tasks`,
// da come il comando vero ha risposto dal vivo. Serve solo alle prove dell'adattatore `lib/sbk/vero.mjs`.
//
// Persone e aziende sono inventate. Come quello vero legge la cartella dati da `SBK_DATA_ROOT`: lì cerca il file
// `mondo-cli.json` (lo scrivono le prove). Se manca risponde come SBK vero senza dati preparati.
//
// In più, per le prove: ogni chiamata viene annotata in `<SBK_DATA_ROOT>/chiamate.jsonl` con gli argomenti e con le
// variabili d'ambiente «pericolose» che ha ricevuto (solo i NOMI), e le forme che in SBK vero scrivono o chiamano
// un modello vengono annotate con `scrive: true`. Così una prova può dimostrare che l'adattatore non le lancia mai.

import fs from 'node:fs';
import path from 'node:path';

const argomenti = process.argv.slice(2);
const radice = process.env.SBK_DATA_ROOT ?? '';
const [comando, ...resto] = argomenti;
const ha = (opzione) => resto.includes(opzione);

/** Le forme che in SBK vero scrivono sul disco, mandano dati a un modello o toccano servizi esterni. */
const scrive =
  comando === 'pipeline' ||
  comando === 'monitor' ||
  (['decay', 'tasks', 'brief', 'draft'].includes(comando) && !ha('--dry-run')) ||
  (comando === 'search' && !ha('--no-synthesis'));

if (radice) {
  try {
    fs.mkdirSync(radice, { recursive: true });
    const pericolose = Object.keys(process.env).filter((n) => /^(ANTHROPIC_|OPENAI_|DEEPSEEK_|GEMINI_|SBK_MONITOR_MODEL|SBK_ALLOW_SPEND|GOOGLE_API_KEY)/i.test(n));
    fs.appendFileSync(path.join(radice, 'chiamate.jsonl'), `${JSON.stringify({ argomenti, scrive, pericolose, utf8: process.env.PYTHONUTF8 ?? null, config: process.env.SBK_CONFIG ?? null })}\n`, 'utf8');
  } catch {
    // il registro serve solo alle prove
  }
}

function esci(codice, { stdout = '', stderr = '' } = {}) {
  if (stdout) process.stdout.write(stdout);
  if (stderr) process.stderr.write(stderr);
  process.exit(codice);
}

function mondo() {
  try {
    return JSON.parse(fs.readFileSync(path.join(radice, 'mondo-cli.json'), 'utf8'));
  } catch {
    return null;
  }
}

/** Come scrive il registro SBK vero: `data ora,ms [nome] LIVELLO testo`, su stderr. */
function registro(nome, righe) {
  const ora = new Date().toISOString().replace('T', ' ').slice(0, 19);
  return righe.map((r) => `${ora},000 [${nome}] INFO ${r}\n`).join('');
}

if (!comando || comando === '-h' || comando === '--help') {
  esci(0, {
    stdout: [
      'sbk — SBK unified CLI\n',
      'Usage: sbk <command> [options]\n',
      'Commands:',
      '  search     Semantic search across all indexed data',
      '  brief      Generate morning intelligence digest (V2)',
      '  decay      Relationship decay analysis and alerts',
      '  lookup     Person lookup with cross-source context',
      '  pipeline   Smart pipeline orchestrator',
      '  monitor    Monitor daemon control and status',
      '  tasks      Daily task board',
      '  draft      Communication draft generator',
      '\nRun \'sbk <command> --help\' for command-specific options.',
      '',
    ].join('\n'),
  });
}

const COMANDI = ['search', 'brief', 'decay', 'lookup', 'pipeline', 'monitor', 'tasks', 'draft'];
if (!COMANDI.includes(comando)) {
  esci(1, { stderr: `Unknown command: ${comando}\nAvailable commands: ${COMANDI.join(', ')}\n` });
}

const dati = mondo();

if (comando === 'lookup') {
  const nome = resto.find((a) => !a.startsWith('-'));
  if (!nome) esci(2, { stderr: 'usage: sbk lookup [-h] [--json] [--verbose] name\nsbk lookup: error: the following arguments are required: name\n' });
  // SBK vero senza i dati preparati: l'errore è il nome del file che non trova
  if (!dati) esci(1, { stderr: `Error: [Errno 2] No such file or directory: '${path.join(radice, 'enriched', 'entity-map.json').replace(/\\/g, '\\\\')}'\n` });
  const cercato = nome.trim().toLowerCase();
  const persona = (dati.persone ?? []).find((p) => p.email?.toLowerCase() === cercato || p.name?.toLowerCase() === cercato);
  if (!persona) esci(1, { stdout: `No contact found for: ${nome}\n` });
  if (ha('--json')) {
    // come `json.dumps(ctx, indent=2, ensure_ascii=False, default=str)`: le date vuote di pandas escono come "NaT",
    // e un numero mancante può uscire come NaN senza virgolette, che in JSON non esiste
    const ctx = {
      email: persona.email,
      found: true,
      name: persona.name,
      person_id: persona.person_id,
      organization: persona.organization ?? '',
      job_title: persona.job_title ?? '',
      score: persona.score,
      source_count: persona.source_count ?? 1,
      is_internal: persona.is_internal === true,
      email_total_msgs: persona.email_total_msgs ?? 0,
      email_last_seen: persona.email_last_seen ?? '',
      last_contact: persona.last_contact ?? 'NaT',
      last_contact_source: persona.last_contact_source ?? '',
      cal_last_seen: persona.cal_last_seen ?? '',
      slack_last_seen: 'NaT',
      cal_events: persona.cal_events ?? 0,
      plaud_meetings: 0,
      tactiq_meetings: 0,
      attio_connection_strength: '',
      attio_sourcing_stage: '',
      attio_notes_count: '__NAN__',
      linkedin_url: '',
      ...(persona.last_thread_subject ? { last_thread_subject: persona.last_thread_subject, last_thread_date: persona.last_thread_date } : {}),
      ...(persona.relationship_facts ? { relationship_facts: persona.relationship_facts } : {}),
    };
    esci(0, { stdout: `${JSON.stringify(ctx, null, 2).replace('"__NAN__"', 'NaN')}\n` });
  }
  const riga = '='.repeat(60);
  const pezzi = [`\n${riga}`, `  ${persona.name}`];
  if (persona.organization) pezzi.push(`  ${persona.organization}`);
  pezzi.push(`  ${persona.email}`, `  Score: ${Number(persona.score).toFixed(1)}  |  ID: ${persona.person_id}`, riga);
  if (persona.last_contact) pezzi.push(`\n  Last contact: ${persona.last_contact}`);
  esci(0, { stdout: `${pezzi.join('\n')}\n\n` });
}

if (comando === 'tasks') {
  if (!dati) esci(1, { stderr: 'Error: \'person_id\'\n' });
  const elenco = dati.tasks ?? [];
  const perQuadrante = { Q1: 0, Q2: 0, Q3: 0, Q4: 0 };
  for (const t of elenco) if (perQuadrante[t.quadrant] !== undefined) perQuadrante[t.quadrant] += 1;
  const uscita = {
    date: new Date().toISOString().slice(0, 10),
    generated_at: new Date().toISOString().slice(0, 26),
    total_collected: elenco.length,
    total_deduped: elenco.length,
    budgeted_count: elenco.length,
    overflow_count: 0,
    tasks: elenco,
    overflow: [],
    stats: { by_quadrant: perQuadrante, by_type: {} },
  };
  // senza --json SBK vero non stampa niente su stdout; senza --dry-run scrive il file del giorno
  esci(0, {
    stdout: ha('--json') ? `${JSON.stringify(uscita, null, 2)}\n` : '',
    stderr: registro('sbk-l3-tasks', [`Result: ${elenco.length} budgeted, 0 overflow (Q1=${perQuadrante.Q1} Q2=${perQuadrante.Q2} Q3=${perQuadrante.Q3} Q4=${perQuadrante.Q4})`, ha('--dry-run') ? 'Dry run — no file written' : 'Written daily tasks']),
  });
}

if (comando === 'decay') {
  // senza i dati del calendario SBK vero esce così, con il percorso del file che gli manca
  if (!dati || dati.calendario === false) {
    esci(1, { stderr: `${registro('sbk-l3-decay', ['Eligible contacts: 6', 'Building multi-channel contact timelines...'])}Error: ${path.join(radice, 'enriched', 'interactions-calendar.parquet').replace(/\\/g, '/')}\n` });
  }
  const avvisi = dati.decay ?? [];
  const righe = [`Eligible contacts: ${(dati.persone ?? []).length}`];
  if (avvisi.length === 0) righe.push(`No decay alerts for ${new Date().toISOString().slice(0, 10)}. All relationships within expected rhythm.`);
  else {
    righe.push(`DECAY ALERTS — ${new Date().toISOString().slice(0, 10)} — ${avvisi.length} of ${avvisi.length} candidates (budget: 5)`);
    avvisi.forEach((a, i) => {
      const volte = (a.days / a.expected).toFixed(1);
      righe.push(`  [${i + 1}] ${a.name} (${a.tier}) — Score: ${a.score.toFixed(1)} | Days since contact: ${a.days} | Expected gap: ${a.expected.toFixed(1)}d | Decay: ${a.decay.toFixed(1)}% | Reason: Contact gap ${volte}x normal rhythm (${a.days}d vs ${Math.round(a.expected)}d expected)`);
    });
  }
  if (ha('--dry-run')) righe.push('Dry run: state and alerts not written');
  righe.push(`Summary: ${(dati.persone ?? []).length} tracked | inner: 1 | sympathy: 1 | affinity: 1 | active: 3`);
  esci(0, { stderr: registro('sbk-l3-decay', righe) });
}

if (comando === 'brief') {
  // con --dry-run e senza elementi SBK vero non stampa niente; senza --dry-run chiamerebbe un modello
  esci(0, { stderr: registro('sbk-l3-digest-v2', ['Total items collected: 0', 'No items to include. Skipping.']) });
}

// search, draft, pipeline, monitor: l'adattatore non li deve mai lanciare. Se arrivano qui la prova lo vede nel registro.
esci(97, { stderr: `SOSTITUTO DI PROVA: «${comando}» non andava lanciato.\n` });
