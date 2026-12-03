// L'adattatore per SBK VERO: il comando `sbk` della versione 0.1.0 (`tools/sbk_cli.py` nella sua repo), così com'è
// nel suo codice e così come ha risposto dal vivo. Non è il sostituto costruito sulla pagina di presentazione.
//
// SBK resta un programma a parte: qui lo si lancia soltanto, senza shell e con un tempo massimo.
//
// REGOLA DURA: di SBK si usano solo le LETTURE. Le forme con cui lo si lancia sono scritte qui sotto, una per una,
// con le opzioni che le tengono in sola lettura (`--dry-run`) e senza modelli. Ogni riga di comando passa da
// `permessa()` prima di partire: `pipeline` (che in coda scrive sul calendario), `monitor` (che manda messaggi),
// `draft`, `search` con la sintesi, e `decay`/`tasks`/`brief` senza `--dry-run` non possono partire da qui.
// In più al processo di SBK non arriva nessuna chiave di modelli: non potrebbe chiamarne uno nemmeno per sbaglio.

import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { ErroreSbk } from '../errori.mjs';
import { eGiorno } from '../ore.mjs';
import { pulisci } from './analisi.mjs';
import { argomento } from './argomento.mjs';
import { ambienteRecinto } from './mac.mjs';

/** Le SOLE forme con cui si lancia SBK vero. */
export const FORME = {
  persona: (chi) => ['lookup', chi, '--json'],
  task: () => ['tasks', '--json', '--dry-run'],
  raffreddamento: () => ['decay', '--dry-run'],
  aiuto: () => ['--help'],
};

/** Vero se questa riga di comando è una delle forme di sola lettura. Tutto il resto non parte. */
export function permessa(argomenti) {
  if (!Array.isArray(argomenti) || argomenti.some((a) => typeof a !== 'string')) return false;
  const [comando, ...resto] = argomenti;
  if (comando === '--help') return resto.length === 0;
  if (comando === 'lookup') return resto.length === 2 && resto[1] === '--json' && resto[0].length > 0 && !resto[0].startsWith('-');
  if (comando === 'tasks') return resto.length === 2 && resto.includes('--json') && resto.includes('--dry-run');
  if (comando === 'decay') return resto.length === 1 && resto[0] === '--dry-run';
  return false;
}

/**
 * L'ambiente del processo di SBK: quello di Jarvis senza chiavi di modelli e senza le variabili di SBK ereditate
 * (consensi a spendere o a usare modelli compresi), più la cartella dati e la configurazione scelte qui.
 */
export function ambienteSbk(config, ambiente = process.env) {
  // nel recinto del Mac (SBK incluso nell'assistente installato, lib/sbk/mac.mjs) l'ambiente è chiuso come quello della
  // preparazione: niente di quello di Jarvis, la casa e la cartella temporanea dentro la cartella dati di SBK
  if (config.sbk.recinto === 'mac') return ambienteRecinto({ cartellaDati: config.sbk.cartellaDati, config: config.sbk.config });
  const pulito = {};
  for (const [nome, valore] of Object.entries(ambiente)) {
    if (/^(SBK_|ANTHROPIC_|OPENAI_|DEEPSEEK_|GEMINI_|GOOGLE_API_KEY$|CLAUDE_)/i.test(nome)) continue;
    pulito[nome] = valore;
  }
  // PYTHONDONTWRITEBYTECODE: Python non scrive file compilati accanto al codice di SBK, che resta com'è
  Object.assign(pulito, { SBK_DATA_ROOT: config.sbk.cartellaDati, SBK_CHIAVI_ANTHROPIC: 'spente', PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8', PYTHONDONTWRITEBYTECODE: '1', NO_COLOR: '1' });
  if (config.sbk.config) pulito.SBK_CONFIG = config.sbk.config;
  return pulito;
}

function eseguiComando(config, argomenti) {
  const [programma, ...primi] = config.sbk.comando;
  return new Promise((resolve, reject) => {
    execFile(
      programma,
      [...primi, ...argomenti],
      { env: ambienteSbk(config), timeout: config.sbk.tempoMassimoMs, maxBuffer: 8 * 1024 * 1024, windowsHide: true, encoding: 'utf8' },
      (errore, stdout, stderr) => {
        if (errore && typeof errore.code !== 'number') {
          if (errore.code === 'ENOENT') {
            reject(new ErroreSbk('Il comando di SBK non si trova: controlla «sbk.comando» nella configurazione.', 'non-raggiungibile'));
          } else if (errore.killed || errore.signal) {
            reject(new ErroreSbk(`SBK non ha risposto entro ${Math.round(config.sbk.tempoMassimoMs / 1000)} secondi.`, 'non-raggiungibile'));
          } else {
            reject(new ErroreSbk('Non riesco a lanciare il comando di SBK.', 'non-raggiungibile', String(errore.code ?? '')));
          }
          return;
        }
        resolve({ codice: errore ? errore.code : 0, stdout: String(stdout ?? ''), stderr: String(stderr ?? '') });
      },
    );
  });
}

const EMAIL = /^[^\s<>@,;]+@[^\s<>@,;]+\.[^\s<>@,;]+$/;

/** Un testo di una riga con una lunghezza massima; i «vuoti» di pandas (`NaT`, `nan`, `None`) diventano `null`. */
function riga(valore, massimo = 200) {
  if (valore === null || valore === undefined || typeof valore === 'object') return null;
  const t = pulisci(String(valore)).replace(/\s+/g, ' ').trim();
  if (!t || /^(nat|nan|none|null|<na>)$/i.test(t)) return null;
  return t.length > massimo ? `${t.slice(0, massimo - 1)}…` : t;
}

function giorno(valore) {
  const t = riga(valore, 40);
  const m = t ? t.match(/^\d{4}-\d{2}-\d{2}/) : null;
  return m && eGiorno(m[0]) ? m[0] : null;
}

function conto(valore) {
  const n = Number(valore);
  return Number.isFinite(n) && n > 0 && n < 1e9 ? Math.round(n) : 0;
}

/** Il JSON di SBK. Python può scrivere `NaN` e `Infinity`, che in JSON non esistono: diventano `null`. */
export function leggiJsonDiSbk(testo, comando) {
  const pulito = pulisci(testo).trim();
  const inizio = pulito.indexOf('{');
  const corpo = inizio >= 0 ? pulito.slice(inizio) : pulito;
  for (const candidato of [corpo, corpo.replace(/([:[,]\s*)(-?Infinity|NaN)(?=\s*[,\]}])/g, '$1null')]) {
    try {
      const dato = JSON.parse(candidato);
      if (dato && typeof dato === 'object' && !Array.isArray(dato)) return dato;
    } catch {
      // si prova la forma ripulita
    }
  }
  throw new ErroreSbk(`SBK ha risposto a «${comando}» con un testo che non è il JSON atteso.`, 'formato', corpo.slice(0, 120));
}

/**
 * La scheda di una persona dal JSON di `sbk lookup --json`, nella forma di Jarvis.
 * Quello che SBK non sa resta vuoto: qui non si inventa niente.
 */
export function schedaDaSbk(json) {
  const nome = riga(json?.name, 120);
  if (json?.found !== true || !nome) throw new ErroreSbk('SBK ha risposto a «lookup» senza la persona.', 'formato');
  const id = riga(json.person_id, 80);
  const posta = riga(json.email, 200);
  // un punteggio che manca resta vuoto: non diventa zero
  const punti = typeof json.score === 'number' ? json.score : NaN;
  const azienda = riga(json.organization, 120);
  const ruolo = riga(json.job_title, 120);

  const conteggi = [];
  const aggiungi = (etichetta, numero, unita) => {
    if (numero > 0) conteggi.push({ etichetta, numero, unita });
  };
  aggiungi('Email', conto(json.email_total_msgs), 'messaggi');
  aggiungi('Riunioni', conto(json.cal_events) + conto(json.plaud_meetings) + conto(json.tactiq_meetings), 'incontri');
  aggiungi('Sorgenti', conto(json.source_count), 'che la conoscono');

  const contatti = [];
  const oggetto = riga(json.last_thread_subject, 200);
  if (oggetto && giorno(json.last_thread_date)) contatti.push({ quando: giorno(json.last_thread_date), fonte: 'email', titolo: oggetto });
  const fatti = (Array.isArray(json.relationship_facts) ? json.relationship_facts : [])
    .slice(0, 10)
    .map((f) => (f && typeof f === 'object' ? riga([f.subject, f.predicate, f.object].map((x) => riga(x, 80)).filter(Boolean).join(' '), 240) : null))
    .filter(Boolean);
  const ruoli = ruolo ? [{ valore: ruolo, azienda, fonte: null, affidabilita: null, da: null, a: null, sostituitoDa: null }] : [];

  return {
    id: id && /^[A-Za-z0-9_.:-]{1,80}$/.test(id) ? id : null,
    nome,
    azienda,
    email: posta && EMAIL.test(posta) ? posta : null,
    punteggio: Number.isFinite(punti) && punti >= 0 && punti <= 1000 ? Math.round(punti * 10) / 10 : null,
    ultimoContatto: giorno(json.last_contact),
    conteggi,
    alias: [],
    storia: ruoli.length + contatti.length ? { cerchia: null, ruoli, promesse: [], contatti, settimane: [] } : null,
    // in più rispetto al sostituto: da dove viene l'ultimo contatto, se è una persona interna, i fatti noti
    fonteUltimoContatto: riga(json.last_contact_source, 40),
    interna: json.is_internal === true,
    fatti,
  };
}

/** Come si chiamano in Jarvis i tipi di task di SBK vero. */
const TIPI_TASK = {
  calendar_prep: 'meeting_prep',
  email_reply: 'email_reply',
  slack_thread: 'slack_thread',
  action_item: 'action_item',
  decay_reconnect: 'reconnect',
  entity_review: 'entity_review',
  notion_milestone: 'milestone',
};

/** I task dal JSON di `sbk tasks --json`, nella forma di Jarvis. Quelli senza titolo si scartano e si contano. */
export function taskDaSbk(json) {
  if (!Array.isArray(json?.tasks)) throw new ErroreSbk('SBK ha risposto a «tasks» senza l\'elenco «tasks».', 'formato');
  const task = [];
  const visti = new Set();
  let scartati = 0;
  for (const t of json.tasks.slice(0, 100)) {
    const titolo = t && typeof t === 'object' ? riga(t.title, 200) : null;
    if (!titolo) {
      scartati += 1;
      continue;
    }
    const scadenza = giorno(t.deadline);
    const esterno = riga(t.external_id, 80);
    // l'id deve poter stare in un indirizzo e in un attributo: se quello di SBK non va bene se ne ricava uno fisso
    const id = esterno && /^[A-Za-z0-9_.:-]{1,80}$/.test(esterno) ? esterno : `sbk_${crypto.createHash('sha1').update([t.type, titolo, t.person_email, scadenza].join('|')).digest('hex').slice(0, 16)}`;
    if (visti.has(id)) {
      scartati += 1;
      continue;
    }
    visti.add(id);
    const punti = typeof t.priority_score === 'number' ? t.priority_score : NaN;
    task.push({
      id,
      titolo,
      tipo: TIPI_TASK[t.type] ?? 'altro',
      quadrante: typeof t.quadrant === 'string' && /^Q[1-4]$/.test(t.quadrant) ? t.quadrant : null,
      punteggio: Number.isFinite(punti) && punti >= 0 && punti <= 100 ? Math.round(punti) : null,
      scadenza,
      persona: riga(t.person, 120),
      perche: riga(t.what_unlocks, 400),
      fatto: false,
      riunione: null,
      email: null,
    });
  }
  return { data: giorno(json.date), task, scartati };
}

/**
 * Le relazioni che si raffreddano, dalle righe che `sbk decay --dry-run` scrive nel suo registro (su stderr):
 * `[1] Nome (cerchia) — Score: 82.4 | Days since contact: 61 | Expected gap: 14.0d | Decay: 73.8% | Reason: …`
 * (forma ricavata dal codice di SBK: dal vivo non l'abbiamo ancora vista con dei dati dentro).
 */
export function raffreddamentoDaSbk(registro) {
  const righe = [];
  let totale = null;
  for (const grezza of pulisci(registro).split('\n')) {
    const quanti = grezza.match(/Summary:\s*(\d+)\s+tracked/i) ?? grezza.match(/Eligible contacts:\s*(\d+)/i);
    if (quanti && totale === null) totale = Number(quanti[1]);
    const m = grezza.match(/\[\d+\]\s+(.+?)\s+\(([^)]{1,30})\)\s+[—-]\s+Score:\s*[\d.]+\s*\|\s*Days since contact:\s*(\d+)\s*\|\s*Expected gap:\s*([\d.]+)d\s*\|\s*Decay:\s*([\d.]+)%/);
    if (!m || righe.length >= 50) continue;
    const giorni = Number(m[3]);
    const atteso = Number(m[4]);
    if (!Number.isFinite(giorni) || !Number.isFinite(atteso) || atteso <= 0) continue;
    righe.push({ nome: riga(m[1], 120), cerchia: riga(m[2], 30), rapporto: Math.round((giorni / atteso) * 10) / 10, stato: `${giorni} giorni senza contatti`, livello: 'freddo' });
  }
  return { totale: totale ?? righe.length, righe, avvisi: null };
}

/**
 * @param {object} config la configurazione normalizzata, con `sbk.contratto: 'cli'`
 * @param {{ esegui?: (argomenti: string[]) => Promise<{codice: number, stdout: string, stderr: string}> }} [opzioni]
 *   `esegui` serve alle prove per rispondere al posto del comando
 */
export function creaAdattatoreVero(config, { esegui } = {}) {
  const parti = esegui ?? ((argomenti) => eseguiComando(config, argomenti));

  /** L'unica porta da cui parte un comando di SBK: se non è una forma di sola lettura, non parte. */
  async function lancia(argomenti) {
    if (!permessa(argomenti)) {
      throw new ErroreSbk(`Di SBK si usano solo le letture: «${String(argomenti?.[0] ?? '').slice(0, 40)}» in questa forma non si lancia.`, 'errore');
    }
    return parti(argomenti);
  }

  /** Cosa ha detto SBK quando è uscito con un errore, in una riga. */
  function detto(esito) {
    const riga1 = (testo) => pulisci(testo).split('\n').map((r) => r.trim()).filter((r) => /^Error:/i.test(r)).pop();
    return (riga1(esito.stderr) ?? riga1(esito.stdout) ?? '').slice(0, 200);
  }

  /** Vero se l'errore di SBK dice che i suoi dati non sono ancora stati preparati. */
  function senzaDati(errore) {
    return /entity-map\.json|contacts-merged|interactions(-calendar)?\.parquet|threads\.parquet|Error: '(email|name|participants|person_id|date_end)'|No such file or directory/i.test(errore);
  }

  /** La scheda di una persona (`sbk lookup "<nome o email>" --json`). */
  async function persona(nome) {
    const chi = argomento(nome, 200);
    const esito = await lancia(FORME.persona(chi));
    if (esito.codice !== 0) {
      if (/No contact found for:/i.test(esito.stdout)) throw new ErroreSbk(`SBK non conosce nessuno che si chiami «${chi}».`, 'non-trovato');
      const errore = detto(esito);
      if (senzaDati(errore)) throw new ErroreSbk('SBK non ha ancora i dati su cui cercare le persone: va fatta la sua preparazione.', 'non-disponibile', errore);
      throw new ErroreSbk(`SBK ha dato errore sul comando «lookup»${errore ? `: ${errore}` : '.'}`, 'errore', errore);
    }
    return schedaDaSbk(leggiJsonDiSbk(esito.stdout, 'lookup'));
  }

  /** I task del giorno (`sbk tasks --json --dry-run`: li calcola e li stampa, senza scrivere il suo file). */
  async function task() {
    const esito = await lancia(FORME.task());
    if (esito.codice !== 0) {
      const errore = detto(esito);
      throw new ErroreSbk(`SBK ha dato errore sul comando «tasks»${errore ? `: ${errore}` : '.'}`, 'errore', errore);
    }
    return taskDaSbk(leggiJsonDiSbk(esito.stdout, 'tasks'));
  }

  /** Le relazioni che si raffreddano (`sbk decay --dry-run`: calcola senza consumare gli avvisi). */
  async function raffreddamento() {
    const esito = await lancia(FORME.raffreddamento());
    if (esito.codice !== 0) {
      const errore = detto(esito);
      if (senzaDati(errore)) throw new ErroreSbk('SBK non ha i dati del calendario: senza, non calcola quali relazioni si raffreddano.', 'non-disponibile', errore);
      throw new ErroreSbk(`SBK ha dato errore sul comando «decay»${errore ? `: ${errore}` : '.'}`, 'errore', errore);
    }
    return raffreddamentoDaSbk(esito.stderr);
  }

  const spenta = (cosa) => async () => {
    throw new ErroreSbk(`${cosa} di SBK in questa versione resta spenta: ${cosa === 'La ricerca' ? 'vuole un indice e dei modelli ancora da preparare' : 'chiama un modello con i tuoi dati'}.`, 'non-disponibile');
  };

  /** Controlla che il comando risponda. Non dà mai errore: dice se va e, se no, perché. */
  async function verifica() {
    try {
      const esito = await lancia(FORME.aiuto());
      return esito.codice === 0 && /sbk/i.test(esito.stdout) ? { ok: true, versione: null } : { ok: false, errore: 'Il comando di SBK non ha risposto come atteso.' };
    } catch (errore) {
      return { ok: false, errore: errore instanceof ErroreSbk ? errore.message : 'SBK non risponde.' };
    }
  }

  return {
    persona,
    task,
    raffreddamento,
    giorno: spenta('Il brief'),
    cerca: spenta('La ricerca'),
    bozza: spenta('La bozza'),
    daRispondere: async () => ({ email: [] }),
    verifica,
  };
}
