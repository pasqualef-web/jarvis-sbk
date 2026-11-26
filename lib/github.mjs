// Le pull request aperte della persona, lette da GitHub con la sua riga di comando (`gh`).
//
// SOLA LETTURA, garantita qui dentro: `gh` parte da un punto solo (`lanciaGh`), e quel punto lascia passare
// soltanto `search prs` e `pr view <indirizzo di una PR>`. Si lancia senza shell e con un tempo massimo.
// Tutto quello che torna da `gh` è un dato: si controlla, si taglia e, se non torna, si scarta.

import { execFile } from 'node:child_process';
import { codiceTask } from './codice.mjs';
import { ErroreJarvis } from './errori.mjs';
import { istanteValido } from './ore.mjs';

const TEMPO_MASSIMO_MS = 30000;
const MASSIMO_USCITA = 4 * 1024 * 1024;
const MASSIMO_PR = 30;
const MASSIMO_DETTAGLI = 15;
const MASSIMO_TITOLO = 200;
const MASSIMO_ERRORE = 160;
const CAMPI_RICERCA = 'number,title,url,repository,isDraft,updatedAt';
const CAMPI_DETTAGLIO = 'statusCheckRollup,reviewDecision';

/**
 * @typedef {object} Pr
 * @property {number} numero
 * @property {string} titolo su una riga, al massimo 200 caratteri
 * @property {string} repo `owner/nome`
 * @property {string} link sempre `https://github.com/<owner>/<repo>/pull/<numero>`
 * @property {boolean} bozza
 * @property {string} aggiornata istante ISO dell'ultimo aggiornamento
 * @property {'verdi'|'rossi'|'in corso'|'nessuno'|null} controlli `null` se non si è riusciti a leggerli
 * @property {'approvata'|'modifiche richieste'|'da rivedere'|null} revisione
 * @property {string|null} task il codice del task trovato nel titolo; `null` se non c'è
 */

// ----- testi ------------------------------------------------------------------------------------------------

/** Un testo su una riga sola, senza caratteri di controllo, con una lunghezza massima. */
function riga(valore, massimo) {
  // eslint-disable-next-line no-control-regex
  const t = String(valore ?? '').replace(/[\x00-\x1f\x7f-\x9f]/g, ' ').replace(/\s+/g, ' ').trim();
  return t.length > massimo ? `${t.slice(0, massimo - 1)}…` : t;
}

/** Qualcosa che somiglia a un token di GitHub: `ghp_…`, `gho_…`, `ghu_…`, `ghs_…`, `ghr_…`, `github_pat_…`. */
const TOKEN = /gh[pousr]_[A-Za-z0-9_]+|github_pat_[A-Za-z0-9_]+/g;
// eslint-disable-next-line no-control-regex
const ANSI = /\x1b\[[0-9;?]*[A-Za-z]/g;

/** Toglie dal testo tutto quello che somiglia a un token: in un messaggio non deve mai finirne uno. */
function senzaSegreti(testo) {
  return String(testo ?? '').replace(TOKEN, '…');
}

/** La prima riga non vuota di un testo già senza segreti, tagliata a 160 caratteri. */
function primaRiga(testo) {
  for (const pezzo of testo.replace(ANSI, '').split(/\r\n?|\n/)) {
    const pulita = riga(pezzo, MASSIMO_ERRORE);
    if (pulita) return pulita;
  }
  return '';
}

// ----- errori -----------------------------------------------------------------------------------------------

const FRASI = {
  manca: 'Non trovo «gh»: per vedere le PR serve la riga di comando di GitHub.',
  accesso: 'GitHub chiede di rifare l\'accesso: lancia «gh auth login».',
  rete: 'GitHub non risponde in questo momento.',
  tempo: 'GitHub non risponde in questo momento.',
  formato: 'GitHub ha risposto in un formato che non riconosco.',
};

/**
 * Un errore da mostrare alla persona. `tipo` dice a chi lo riceve cosa è successo: `manca` (il programma non si
 * trova), `accesso` (bisogna rifare l'accesso), `rete`, `tempo` (non ha risposto entro il tempo massimo),
 * `formato` (ha risposto con qualcosa che non è il JSON atteso), `errore` (un errore suo, con la sua prima riga).
 */
function erroreGithub(tipo, dettaglio = '') {
  const errore = new ErroreJarvis(FRASI[tipo] ?? `GitHub ha dato errore: ${dettaglio}`, { http: tipo === 'formato' || tipo === 'errore' ? 502 : 503 });
  errore.tipo = tipo;
  return errore;
}

/** Traduce un'uscita andata male (codice diverso da zero) guardando quello che `gh` ha scritto su stderr. */
function erroreDaUscita(esito) {
  const detto = senzaSegreti(esito?.stderr);
  if (/gh auth login|not logged/i.test(detto)) return erroreGithub('accesso');
  if (/could not resolve|timeout|connection|dial tcp|\btls\b/i.test(detto)) return erroreGithub('rete');
  const codice = Number.isInteger(esito?.codice) ? esito.codice : '?';
  return erroreGithub('errore', primaRiga(detto) || `è uscito con codice ${codice} senza dire perché.`);
}

// ----- il lancio di gh --------------------------------------------------------------------------------------

const INDIRIZZO_PR = /^https:\/\/github\.com\/([A-Za-z0-9][A-Za-z0-9_-]{0,99})\/([A-Za-z0-9_.-]{1,100})\/pull\/([1-9][0-9]{0,9})$/;
const REPO = /^[A-Za-z0-9][A-Za-z0-9_-]{0,99}\/[A-Za-z0-9_.-]{1,100}$/;

/**
 * Controlla l'indirizzo di una PR: deve essere proprio `https://github.com/<owner>/<repo>/pull/<numero>`, senza
 * nient'altro (porta, credenziali, domande, ancore, pezzi di percorso in più).
 * @returns {{ link: string, repo: string, numero: number } | null}
 */
function indirizzoPr(valore) {
  if (typeof valore !== 'string') return null;
  const pezzi = valore.match(INDIRIZZO_PR);
  if (!pezzi) return null;
  let indirizzo;
  try {
    indirizzo = new URL(valore);
  } catch {
    return null;
  }
  const percorso = `/${pezzi[1]}/${pezzi[2]}/pull/${pezzi[3]}`;
  const pulito = indirizzo.protocol === 'https:' && indirizzo.hostname === 'github.com' && !indirizzo.port && !indirizzo.username && !indirizzo.password && !indirizzo.search && !indirizzo.hash;
  // `new URL` risolve i pezzi come `..`: se il percorso cambia, l'indirizzo non era quello che sembrava
  if (!pulito || indirizzo.pathname !== percorso) return null;
  return { link: `https://github.com${percorso}`, repo: `${pezzi[1]}/${pezzi[2]}`, numero: Number(pezzi[3]) };
}

/** L'opzione che apre il browser (`--web`, `-w`, anche insieme ad altre lettere): non è una scrittura, ma non si usa. */
const APRE_IL_BROWSER = /^(--web(=.*)?|-[A-Za-z]*w[A-Za-z]*)$/;

/**
 * Controlla che gli argomenti per `gh` siano uno dei due comandi di lettura che questo modulo usa:
 * `search prs …` oppure `pr view <https://github.com/<owner>/<repo>/pull/<numero>> …`, senza l'opzione che apre
 * il browser. Qualunque altra cosa (`pr create`, `pr merge`, `api`, `repo delete`…) è un errore di programmazione.
 *
 * @param {string[]} argomenti gli argomenti da passare a `gh`, senza il programma
 * @returns {string[]} una copia degli stessi argomenti, se sono permessi
 * @throws {Error} se il comando non è permesso. Non è un `ErroreJarvis`: non è una cosa da mostrare alla persona
 */
export function soloLettura(argomenti) {
  const a = Array.isArray(argomenti) && argomenti.every((pezzo) => typeof pezzo === 'string') ? argomenti : [];
  const ricerca = a[0] === 'search' && a[1] === 'prs';
  const indirizzo = indirizzoPr(a[2]);
  const dettaglio = a[0] === 'pr' && a[1] === 'view' && indirizzo !== null && indirizzo.link === a[2];
  if ((!ricerca && !dettaglio) || a.some((pezzo) => APRE_IL_BROWSER.test(pezzo))) {
    throw new Error('lib/github.mjs è di sola lettura: può lanciare soltanto «gh search prs» e «gh pr view <indirizzo di una PR>».');
  }
  return [...a];
}

/** Il programma e i suoi primi argomenti: `fonti.github.comando`, di base `gh`. */
function comandoDi(config) {
  const comando = config?.fonti?.github?.comando;
  return Array.isArray(comando) && comando.length > 0 && comando.every((pezzo) => typeof pezzo === 'string' && pezzo) ? comando : ['gh'];
}

/**
 * L'UNICO punto di questo modulo da cui parte `gh` (o il suo sostituto nelle prove). Prima di tutto controlla che
 * il comando sia di lettura: se non lo è dà errore e non lancia niente. Non passa mai da una shell.
 * @returns {Promise<{ codice: number, stdout: string, stderr: string }>}
 */
async function lanciaGh(config, argomenti, { esegui, tempoMassimoMs } = {}) {
  const sicuri = soloLettura(argomenti);
  if (esegui) return esegui(sicuri);

  const [programma, ...primi] = comandoDi(config);
  // il tempo massimo si può solo accorciare (serve alle prove): mai più di 30 secondi
  const tempo = Number.isFinite(tempoMassimoMs) && tempoMassimoMs > 0 ? Math.min(tempoMassimoMs, TEMPO_MASSIMO_MS) : TEMPO_MASSIMO_MS;
  return new Promise((resolve, reject) => {
    execFile(
      programma,
      [...primi, ...sicuri],
      {
        env: { ...process.env, GH_PROMPT_DISABLED: '1', NO_COLOR: '1' },
        timeout: tempo,
        maxBuffer: MASSIMO_USCITA,
        windowsHide: true,
        encoding: 'utf8',
      },
      (errore, stdout, stderr) => {
        if (errore && typeof errore.code !== 'number') {
          if (errore.code === 'ENOENT') reject(erroreGithub('manca'));
          else if (errore.killed || errore.signal) reject(erroreGithub('tempo'));
          else if (errore.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') reject(erroreGithub('formato'));
          else reject(erroreGithub('errore', `non riesco a lanciare «gh» (${String(errore.code ?? '?').replace(/[^A-Za-z0-9_?]/g, '').slice(0, 40)}).`));
          return;
        }
        resolve({ codice: errore ? errore.code : 0, stdout: String(stdout ?? ''), stderr: String(stderr ?? '') });
      },
    );
  });
}

/** Pretende che `gh` sia uscito bene e che abbia stampato un JSON; restituisce il dato. */
function leggiRisposta(esito) {
  if (!esito || esito.codice !== 0) throw erroreDaUscita(esito);
  let testo = String(esito.stdout ?? '');
  if (testo.charCodeAt(0) === 0xfeff) testo = testo.slice(1);
  try {
    return JSON.parse(testo);
  } catch {
    throw erroreGithub('formato');
  }
}

// ----- traduzione -------------------------------------------------------------------------------------------

const FALLITI = new Set(['FAILURE', 'TIMED_OUT', 'CANCELLED', 'ACTION_REQUIRED', 'STARTUP_FAILURE', 'ERROR']);
const NON_FINITI = new Set(['IN_PROGRESS', 'QUEUED', 'PENDING', 'WAITING', 'REQUESTED', 'EXPECTED']);

/**
 * I controlli di una PR in una parola. Ogni voce di `statusCheckRollup` è un check run (dice `status` e
 * `conclusion`) oppure uno status (dice `state`): rossi se almeno uno è fallito, altrimenti in corso se almeno
 * uno non è finito, altrimenti verdi se ce n'è almeno uno, altrimenti nessuno. `null` se l'elenco non c'è.
 */
function traduciControlli(elenco) {
  if (!Array.isArray(elenco)) return null;
  let quanti = 0;
  let inCorso = false;
  for (const voce of elenco) {
    if (!voce || typeof voce !== 'object') continue;
    const detti = [voce.conclusion, voce.status, voce.state].filter((v) => typeof v === 'string' && v).map((v) => v.toUpperCase());
    if (detti.length === 0) continue;
    quanti += 1;
    if (detti.some((v) => FALLITI.has(v))) return 'rossi';
    if (detti.some((v) => NON_FINITI.has(v))) inCorso = true;
  }
  if (inCorso) return 'in corso';
  return quanti > 0 ? 'verdi' : 'nessuno';
}

const REVISIONI = { APPROVED: 'approvata', CHANGES_REQUESTED: 'modifiche richieste', REVIEW_REQUIRED: 'da rivedere' };

function traduciRevisione(decisione) {
  return typeof decisione === 'string' && Object.hasOwn(REVISIONI, decisione) ? REVISIONI[decisione] : null;
}

const ISTANTE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,9})?(Z|[+-]\d{2}:\d{2})$/;

/** Una voce della ricerca nella forma di Jarvis, oppure `null` se è malfatta (e allora si scarta). */
function normalizzaPr(voce, regola) {
  if (!voce || typeof voce !== 'object' || Array.isArray(voce)) return null;
  const indirizzo = indirizzoPr(voce.url);
  if (!indirizzo) return null;
  if (!Number.isSafeInteger(voce.number) || voce.number < 1 || voce.number !== indirizzo.numero) return null;
  const titolo = typeof voce.title === 'string' ? riga(voce.title, MASSIMO_TITOLO) : '';
  if (!titolo) return null;
  const aggiornata = typeof voce.updatedAt === 'string' && ISTANTE.test(voce.updatedAt) ? istanteValido(voce.updatedAt) : null;
  if (!aggiornata) return null;
  const dichiarato = voce.repository?.nameWithOwner;
  return {
    numero: voce.number,
    titolo,
    // se `gh` non dice il repo in una forma pulita, vale quello scritto nell'indirizzo (già controllato)
    repo: typeof dichiarato === 'string' && REPO.test(dichiarato) ? dichiarato : indirizzo.repo,
    link: indirizzo.link,
    bozza: voce.isDraft === true,
    aggiornata,
    controlli: null,
    revisione: null,
    task: codiceTask(titolo, regola),
  };
}

/** Prima le PR aggiornate più di recente; a parità per repo e poi per numero. */
function piuRecentiPrima(a, b) {
  const differenza = Date.parse(b.aggiornata) - Date.parse(a.aggiornata);
  if (differenza !== 0) return differenza;
  if (a.repo !== b.repo) return a.repo < b.repo ? -1 : 1;
  return b.numero - a.numero;
}

/**
 * Le pull request aperte della persona (al massimo 30, le più aggiornate di recente per prime). Per le prime 15
 * legge anche controlli e revisione, una alla volta: se per una PR non ci riesce, quella esce lo stesso con
 * `controlli: null` e `revisione: null`. Non guarda `fonti.github.attivo`: se chiamare o no lo decide chi chiama.
 *
 * @param {object} config la configurazione; si leggono `fonti.github.comando` (di base `['gh']`) e `fonti.orca.codice`
 * @param {{ esegui?: (argomenti: string[]) => Promise<{codice: number, stdout: string, stderr: string}>, tempoMassimoMs?: number }} [opzioni]
 *   `esegui` serve alle prove per rispondere al posto di `gh`; `tempoMassimoMs` per accorciare i 30 secondi di attesa
 * @returns {Promise<Pr[]>}
 * @throws {ErroreJarvis} con una frase in italiano e un `tipo` (`manca`, `accesso`, `rete`, `tempo`, `formato`,
 *   `errore`) se la ricerca non riesce
 */
export async function leggiPr(config, { esegui, tempoMassimoMs } = {}) {
  const regola = config?.fonti?.orca?.codice ?? null;
  const chiedi = async (argomenti) => leggiRisposta(await lanciaGh(config, argomenti, { esegui, tempoMassimoMs }));

  const trovate = await chiedi(['search', 'prs', '--author', '@me', '--state', 'open', '--limit', String(MASSIMO_PR), '--json', CAMPI_RICERCA]);
  if (!Array.isArray(trovate)) throw erroreGithub('formato');

  const pr = [];
  for (const voce of trovate) {
    const normale = normalizzaPr(voce, regola);
    if (normale) pr.push(normale);
  }
  pr.sort(piuRecentiPrima);
  const elenco = pr.slice(0, MASSIMO_PR);

  for (const una of elenco.slice(0, MASSIMO_DETTAGLI)) {
    try {
      const dettaglio = await chiedi(['pr', 'view', una.link, '--json', CAMPI_DETTAGLIO]);
      una.controlli = traduciControlli(dettaglio?.statusCheckRollup);
      una.revisione = traduciRevisione(dettaglio?.reviewDecision);
    } catch (errore) {
      // un errore di programmazione non si nasconde; tutto il resto lascia la PR senza controlli né revisione
      if (!(errore instanceof ErroreJarvis)) throw errore;
      // se `gh` è sparito o non risponde, insistere terrebbe fermo il giro per minuti: le altre restano senza
      if (errore.tipo === 'manca' || errore.tipo === 'tempo') break;
    }
  }
  return elenco;
}
