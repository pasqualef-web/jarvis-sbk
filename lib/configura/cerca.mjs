// «Configurati da solo»: la ricerca di quello che la persona ha già, la proposta e, dopo il suo sì, i collegamenti.
// La fa il PANNELLO (un programma, nessun modello), in sola lettura, e solo quando la persona lo chiede («Sì, fallo»
// nel benvenuto o in Personalizza): mai da sola. Il cervello non ci arriva (il freno gli nega la cartella dati, il
// pannello e questi moduli).
//
// Cosa guarda:
// - i suoi md: il CLAUDE.md delle cartelle di Claude Code (~/.claude, ~/.claude-*), la memoria dei progetti
//   (projects/*/memory/*.md, con l'indice MEMORY.md), i passaggi (handoffs/), la memoria delle sessioni di Orca, e il
//   CLAUDE.md in cima ai progetti git trovati. Dalle cartelle di Claude solo quei file: mai login, impostazioni o
//   trascrizioni. Entrano nella cassetta degli arrivi (lib/arrivi/cassetta.mjs), dove aspettano il «Tieni»;
// - un SBK già installato (il comando `sbk`, la sua cartella dati): lo propone per la strada di «Collegare SBK vero»;
// - un Jarvis o un orchestratore su Orca (cartelle tipiche, solo se ci sono): il rimando alla porta MCP;
// - gh già entrato (`gh auth status`, mai `gh auth token`) e i profili di aws (solo i nomi delle sezioni);
// - i file .env nelle cartelle della persona (profondità, cartelle e tempo con un tetto): solo i NOMI delle variabili,
//   per riconoscere le fonti che l'assistente sa collegare;
// - i connettori del suo Claude (`claude mcp list`): nome e indirizzo o programma, mai token, intestazioni o variabili;
// - i progetti git: solo l'elenco, da proporre come cartelle di lavoro (i permessi restano in «Cosa può fare»).
//
// Il risultato è una proposta in <dati>/configura-proposta.json: nomi, percorsi e conti, MAI un valore. Dopo il sì la
// pagina manda solo gli id delle voci: i file e le variabili li prende il pannello dalla sua proposta, e i valori li
// legge `collegaDaDove` (lib/configura/da-dove.mjs) al momento di collegare.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ErroreJarvis } from '../errori.mjs';
import { aggiornaJson, leggiJson, scriviJson } from '../file.mjs';
import { trovaProgramma } from '../programmi.mjs';
import { DIRETTE, statoDirette } from '../collega/dirette.mjs';
import { leggiGh, provaGh } from '../collega/gh.mjs';
import { conClaude, eseguiMcpList, fraseMcpList, righeMcpList } from '../collega/connettori.mjs';
import { TASK_MANAGER, leggiSceltaTask } from '../collega/taskmanager.mjs';
import { gestitoDa } from '../arrivi/travaso.mjs';
import { importaFile, LIMITI as LIMITI_CASSETTA } from '../arrivi/cassetta.mjs';
import { LIMITI_FILE, analizzaFiles } from '../arrivi/md.mjs';
import { creaAvanzamento, senzaChiavi } from './avanzamento.mjs';
import { FONTI_SOLO_A_MANO, collegaDaDove, comeSiChiama, eFileDiVariabili, fileDaLeggere, inZona, nomiDelTesto, zoneDellaPersona } from './da-dove.mjs';

export const FILE_PROPOSTA = 'configura-proposta.json';

/** I tetti della ricerca: profondità dalla casa, cartelle guardate, file .env, progetti, tempo, md. */
export const LIMITI_CERCA = Object.freeze({ profondita: 5, cartelle: 8000, fileEnv: 300, progetti: 80, ms: 20000, fileMd: 600, byteMd: 6 * 1024 * 1024 });

export const PASSI_CERCA = Object.freeze([
  { id: 'md', titolo: 'I tuoi md' },
  { id: 'memoria', titolo: 'SBK, Jarvis e orchestratori' },
  { id: 'strumenti', titolo: 'gh e aws' },
  { id: 'chiavi', titolo: 'Le chiavi nei .env' },
  { id: 'connettori', titolo: 'I connettori del tuo Claude' },
]);

const CHI = 'Configurati da solo';

/** Le cartelle della casa che non si attraversano: di sistema, dei programmi, delle librerie dei progetti. */
const SALTA = new Set(['node_modules', 'Library', 'Applications', 'Pictures', 'Music', 'Movies', 'Public', 'vendor', 'venv', 'env',
  '__pycache__', 'dist', 'build', 'target', 'Pods', 'DerivedData', 'bower_components', 'site-packages', 'coverage', 'tmp', 'temp',
  'cache', 'Caches', 'Trash']);
const PACCHETTI = /\.(app|photoslibrary|musiclibrary|bundle|framework|xcodeproj|xcworkspace|noindex|lproj|pkg|dmg)$/i;
/** Le cartelle per cui macOS chiede il permesso la prima volta: se la persona dice no, si saltano e si dice. */
const PROTETTE_MAC = Object.freeze({ Desktop: 'Scrivania', Documents: 'Documenti', Downloads: 'Scaricati' });
/** I .env di esempio hanno valori finti: non si guardano. */
const ENV_DI_ESEMPIO = /\.(example|sample|template|dist|defaults?|tpl)$/i;
const PREFISSI_PUBBLICI = ['NEXT_PUBLIC_', 'VITE_', 'REACT_APP_', 'EXPO_PUBLIC_', 'PUBLIC_', 'NUXT_PUBLIC_'];

/** I nomi delle variabili che di solito portano i campi delle fonti (il primo trovato vince). */
const NOMI_FONTI = Object.freeze({
  posthog: { chiave: ['POSTHOG_PERSONAL_API_KEY', 'POSTHOG_PERSONAL_KEY', 'POSTHOG_API_KEY'], host: ['POSTHOG_HOST', 'POSTHOG_API_HOST', 'POSTHOG_URL'], progetto: ['POSTHOG_PROJECT_ID'] },
  sentry: { token: ['SENTRY_AUTH_TOKEN', 'SENTRY_API_TOKEN', 'SENTRY_TOKEN'], organizzazione: ['SENTRY_ORG', 'SENTRY_ORG_SLUG', 'SENTRY_ORGANIZATION'], host: ['SENTRY_URL', 'SENTRY_HOST'] },
  clarity: { token: ['CLARITY_API_TOKEN', 'CLARITY_EXPORT_TOKEN', 'CLARITY_TOKEN', 'CLARITY_API_KEY'] },
  github: { token: ['GITHUB_PAT', 'GITHUB_TOKEN', 'GH_TOKEN', 'GITHUB_PERSONAL_ACCESS_TOKEN'] },
  cloudwatch: { idChiave: ['AWS_ACCESS_KEY_ID'], chiaveSegreta: ['AWS_SECRET_ACCESS_KEY'], regione: ['AWS_REGION', 'AWS_DEFAULT_REGION'] },
  slack: { token: ['SLACK_USER_TOKEN', 'SLACK_TOKEN'] },
});

const oggetto = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : null);
const plurale = (n, uno, tanti) => (n === 1 ? uno : tanti);

function dentro(cartella, percorso) {
  const rel = path.relative(cartella, percorso);
  return rel === '' || (!!rel && !rel.startsWith('..') && !path.isAbsolute(rel));
}

/** La casa com'è davvero (sul Mac /var è /private/var): i file si confrontano con lei dopo aver risolto i collegamenti. */
/** Lascia respirare il pannello fra un gruppo di letture e l'altro (le letture dei file sono sincrone). */
const respiro = () => new Promise((fatto) => setImmediate(fatto));
/** Ogni quanti file letti, o byte letti, si lascia respirare il pannello: quello che arriva prima. */
const OGNI = 20;
const OGNI_BYTE = 1024 * 1024;

/** Conta i file e i byte letti e, passata una delle due soglie, lascia respirare il pannello. */
function polmone() {
  let file = 0;
  let byte = 0;
  return async (quanti = 0) => {
    file += 1;
    byte += quanti;
    if (file >= OGNI || byte >= OGNI_BYTE) {
      file = 0;
      byte = 0;
      await respiro();
    }
  };
}
const TEMPO_SCADUTO = Symbol('tempo');

/** La lettura di una cartella, ma non oltre `ms`: una cartella di rete appesa non tiene ferma la ricerca. */
async function conTetto(promessa, ms) {
  let timer = null;
  const scade = new Promise((fatto) => {
    timer = setTimeout(() => fatto(TEMPO_SCADUTO), Math.max(0, ms));
  });
  try {
    return await Promise.race([promessa, scade]);
  } finally {
    clearTimeout(timer);
    // quella appesa, se un giorno risponde o fallisce, non lascia errori in giro
    promessa.catch(() => {});
  }
}

function veraCasa(casa) {
  try {
    return fs.realpathSync(casa);
  } catch {
    return path.resolve(casa);
  }
}

function eCartella(p) {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
}

function eFile(p) {
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
}

function elencoDi(cartella) {
  try {
    return fs.readdirSync(cartella, { withFileTypes: true });
  } catch {
    return [];
  }
}

function saltaCartella(nome) {
  return nome.startsWith('.') || SALTA.has(nome) || PACCHETTI.test(nome);
}

// ----- i md ---------------------------------------------------------------------------------------------------------

const EST_MD = new Set(['.md', '.markdown']);

/** I file md di una cartella (non ricorsivo). */
function mdIn(cartella) {
  return elencoDi(cartella).filter((d) => (d.isFile() || d.isSymbolicLink()) && EST_MD.has(path.extname(d.name).toLowerCase())).map((d) => path.join(cartella, d.name));
}

/** I md di una cartella e delle sue sottocartelle, fino a `profondita` livelli (per i passaggi). */
function mdSotto(cartella, profondita) {
  const fuori = mdIn(cartella);
  if (profondita > 0) {
    for (const d of elencoDi(cartella)) if (d.isDirectory() && !d.name.startsWith('.')) fuori.push(...mdSotto(path.join(cartella, d.name), profondita - 1));
  }
  return fuori;
}

/** La memoria di Claude Code dentro una cartella di configurazione: CLAUDE.md, projects/*\/memory/*.md, handoffs/. */
function mdDiUnaCartellaDiClaude(cartella, { conClaudeMd = true } = {}) {
  const fuori = [];
  if (conClaudeMd) fuori.push(path.join(cartella, 'CLAUDE.md'));
  const progetti = path.join(cartella, 'projects');
  for (const d of elencoDi(progetti)) if (d.isDirectory()) fuori.push(...mdIn(path.join(progetti, d.name, 'memory')));
  fuori.push(...mdSotto(path.join(cartella, 'handoffs'), 2));
  return fuori;
}

/**
 * I md della persona: dalle cartelle di Claude Code e dalle sessioni di Orca solo CLAUDE.md, la memoria dei progetti e
 * i passaggi; dei progetti git solo il CLAUDE.md in cima. Ogni file una volta sola (i collegamenti portano spesso allo
 * stesso), dentro la casa, regolare, non troppo grande.
 */
export async function trovaMd({ casa, progetti = [], limiti = LIMITI_CERCA, chiuse = [] }) {
  const diClaude = [];
  const cartelle = [];
  for (const d of elencoDi(casa)) {
    if (d.name !== '.claude' && !d.name.startsWith('.claude-')) continue;
    const c = path.join(casa, d.name);
    // le cartelle chiuse dalla persona (e quelle del recinto: lib/configura/da-dove.mjs, `zoneDellaPersona`) non si guardano
    if (inZona(chiuse, c) || !eCartella(c)) continue;
    cartelle.push(`~/${d.name}`);
    diClaude.push(...mdDiUnaCartellaDiClaude(c));
  }
  // le sessioni di Orca: ognuna ha la sua cartella di Claude Code, con la memoria dei progetti
  const orca = path.join(casa, 'Library', 'Application Support', 'orca', 'claude-profiles');
  for (const d of elencoDi(orca)) {
    const home = path.join(orca, d.name, 'home');
    if (!d.isDirectory() || inZona(chiuse, home) || !eCartella(home)) continue;
    const prima = diClaude.length;
    diClaude.push(...mdDiUnaCartellaDiClaude(home, { conClaudeMd: false }));
    if (diClaude.length > prima && !cartelle.includes('le sessioni di Orca')) cartelle.push('le sessioni di Orca');
  }
  const diProgetti = progetti.map((p) => path.join(p, 'CLAUDE.md'));
  const vera = veraCasa(casa);
  const visti = new Set();
  let byte = 0;
  let troppi = false;
  let guardati = 0;
  const buoni = async (elenco) => {
    const fuori = [];
    for (const file of elenco) {
      guardati += 1;
      if (guardati % OGNI === 0) await respiro();
      if (visti.size >= limiti.fileMd) {
        troppi = true;
        break;
      }
      let vero;
      try {
        vero = fs.realpathSync(file);
      } catch {
        continue;
      }
      if (visti.has(vero) || !dentro(vera, vero) || !EST_MD.has(path.extname(vero).toLowerCase()) || inZona(chiuse, file) || inZona(chiuse, vero)) continue;
      let st;
      try {
        st = fs.statSync(vero);
      } catch {
        continue;
      }
      if (!st.isFile() || st.size > LIMITI_FILE.byte || st.size === 0) continue;
      if (byte + st.size > limiti.byteMd) {
        troppi = true;
        break;
      }
      visti.add(vero);
      byte += st.size;
      fuori.push(file);
    }
    return fuori;
  };
  const claude = await buoni(diClaude);
  const diQuesti = await buoni(diProgetti);
  return { claude, progetti: diQuesti, cartelle, troppi };
}

/** Legge un md della proposta: solo se è ancora un md regolare dentro la casa. Null altrimenti. */
function leggiMd(file, casa, chiuse = []) {
  try {
    const vero = fs.realpathSync(file);
    if (!dentro(veraCasa(casa), vero) || !EST_MD.has(path.extname(vero).toLowerCase()) || inZona(chiuse, file) || inZona(chiuse, vero)) return null;
    const st = fs.statSync(vero);
    if (!st.isFile() || st.size > LIMITI_FILE.byte) return null;
    return fs.readFileSync(vero, 'utf8');
  } catch {
    return null;
  }
}

async function contiMd(files, casa, chiuse = []) {
  const letti = [];
  const respira = polmone();
  await respiro();
  for (const f of files) {
    const testo = leggiMd(f, casa, chiuse);
    if (typeof testo === 'string') letti.push({ percorso: comeSiChiama(f, casa), testo });
    await respira(typeof testo === 'string' ? Buffer.byteLength(testo) : 0);
  }
  const conti = analizzaFiles(letti).conti ?? {};
  return { file: letti.length, regole: conti.regole ?? 0, ricordi: conti.ricordi ?? 0, documenti: conti.documenti ?? 0, indici: conti.indici ?? 0, bloccate: conti.bloccate ?? 0, segretiTolti: conti.segretiTolti ?? 0 };
}

// ----- le cartelle della persona: .env e progetti ---------------------------------------------------------------------

/**
 * Cammina nelle cartelle normali della casa, per livelli, con i tetti: profondità, cartelle, tempo. Non entra nelle
 * cartelle nascoste, di sistema o delle librerie, e non segue i collegamenti. Torna i .env (non di esempio), i
 * progetti git e le cartelle che macOS non ha aperto.
 */
async function cammina({ casa, limiti, inizio, adessoMs, fermato, avanti, chiuse = [] }) {
  const envs = [];
  const progetti = [];
  const negati = [];
  let viste = 0;
  let tagliata = null;
  // le cartelle chiuse non si aprono nemmeno: né i .env né i progetti lì dentro
  let livello = elencoDi(casa).filter((d) => d.isDirectory() && !saltaCartella(d.name) && !inZona(chiuse, path.join(casa, d.name))).map((d) => ({ dir: path.join(casa, d.name), prof: 1, radice: d.name }));
  while (livello.length && !tagliata) {
    const prossimo = [];
    for (const { dir, prof, radice } of livello) {
      if (fermato()) tagliata = 'fermato';
      else if (viste >= limiti.cartelle) tagliata = 'cartelle';
      else if (adessoMs() - inizio > limiti.ms) tagliata = 'tempo';
      if (tagliata) break;
      let voci;
      try {
        // il tetto del tempo vale anche dentro una cartella (una cartella di rete appesa)
        voci = await conTetto(fs.promises.readdir(dir, { withFileTypes: true }), limiti.ms - (adessoMs() - inizio));
        if (voci === TEMPO_SCADUTO) {
          tagliata = 'tempo';
          break;
        }
      } catch (e) {
        if (prof === 1 && PROTETTE_MAC[radice] && (e?.code === 'EPERM' || e?.code === 'EACCES')) negati.push(PROTETTE_MAC[radice]);
        continue;
      }
      viste += 1;
      if (viste % 40 === 0) avanti(viste);
      if (voci.some((v) => v.name === '.git') && progetti.length < limiti.progetti) progetti.push(dir);
      for (const v of voci) {
        if (v.isFile() && eFileDiVariabili(v.name) && !ENV_DI_ESEMPIO.test(v.name)) {
          if (envs.length < limiti.fileEnv && !inZona(chiuse, path.join(dir, v.name))) envs.push(path.join(dir, v.name));
        } else if (v.isDirectory() && prof < limiti.profondita && !saltaCartella(v.name) && !inZona(chiuse, path.join(dir, v.name))) {
          prossimo.push({ dir: path.join(dir, v.name), prof: prof + 1, radice });
        }
      }
    }
    livello = prossimo;
  }
  return { envs, progetti, negati, viste, tagliata };
}

/** I nomi delle variabili con un valore, di un file di variabili (il testo resta qui dentro). Null se non si legge. */
function nomiPieni(file, { casa, cartellaDati, ambiente, zoneInPiu = [], letti = null }) {
  try {
    const { reale } = fileDaLeggere(file, { casa, cartellaDati, ambiente, zoneInPiu });
    const testo = fs.readFileSync(reale, 'utf8');
    if (letti) letti.byte = Buffer.byteLength(testo);
    return nomiDelTesto(testo).filter((v) => v.pieno);
  } catch {
    return null;
  }
}

const campiDi = (id) => DIRETTE.find((d) => d.id === id)?.campi ?? [];
const nomeDi = (id) => DIRETTE.find((d) => d.id === id)?.nome ?? id;
const richiesto = (c) => !c.facoltativo && c.predefinito === undefined;

/** Il primo nome dell'elenco che c'è fra quelli del file; per i campi non segreti valgono anche con NEXT_PUBLIC_ e simili. */
function primoNome(nomi, candidati, segreto) {
  for (const n of candidati) {
    if (nomi.has(n)) return n;
    if (!segreto) for (const p of PREFISSI_PUBBLICI) if (nomi.has(`${p}${n}`)) return `${p}${n}`;
  }
  return null;
}

/** Le fonti riconosciute nei nomi di un file: per ognuna i campi trovati (nome della variabile) e quelli che mancano. */
export function fontiNeiNomi(nomiDelFile) {
  const nomi = new Set(nomiDelFile);
  const fuori = [];
  for (const [id, mappa] of Object.entries(NOMI_FONTI)) {
    const campi = {};
    for (const c of campiDi(id)) {
      const n = mappa[c.id] ? primoNome(nomi, mappa[c.id], c.segreto === true) : null;
      if (n) campi[c.id] = n;
    }
    // una fonte si riconosce dal suo campo segreto: senza la chiave non c'è niente da collegare
    if (!campiDi(id).some((c) => c.segreto && campi[c.id])) continue;
    fuori.push({ fonte: id, campi, manca: campiDi(id).filter((c) => richiesto(c) && !campi[c.id]).map((c) => c.etichetta) });
  }
  // il database: PGHOST…PGPASSWORD, oppure un prefisso con DB, DATABASE o POSTGRES (DB_HOST, PROD_DB_USER…)
  const prefissi = new Set();
  if (['PGDATABASE', 'PGUSER', 'PGPASSWORD'].some((n) => nomi.has(n))) prefissi.add('PG');
  for (const n of nomi) {
    const m = n.match(/^((?:[A-Z0-9]+_)*?(?:DB|DATABASE|POSTGRES|POSTGRESQL|PG))_(?:HOST|PORT|NAME|DATABASE|DB|USER|USERNAME|PASSWORD|PASS)$/);
    if (m) prefissi.add(`${m[1]}_`);
  }
  for (const p of prefissi) {
    const mappa = { indirizzo: [`${p}HOST`], porta: [`${p}PORT`], database: [`${p}DATABASE`, `${p}NAME`, `${p}DB`], utente: [`${p}USER`, `${p}USERNAME`], password: [`${p}PASSWORD`, `${p}PASS`] };
    const campi = {};
    for (const c of campiDi('database')) {
      const n = primoNome(nomi, mappa[c.id] ?? [], true);
      if (n) campi[c.id] = n;
    }
    if (!campi.password) continue;
    fuori.push({ fonte: 'database', campi, manca: campiDi('database').filter((c) => richiesto(c) && !campi[c.id]).map((c) => c.etichetta) });
  }
  return fuori;
}

// ----- aws ------------------------------------------------------------------------------------------------------------

/** I profili di aws dai due file (solo i nomi delle sezioni e delle variabili): con chiave, con l'accesso SSO, regione. */
function profiliAws({ casa, cartellaDati, ambiente, zoneInPiu = [] }) {
  const cred = path.join(casa, '.aws', 'credentials');
  const conf = path.join(casa, '.aws', 'config');
  const nomiDi = (file) => (!inZona(zoneInPiu, file) && eFile(file) ? nomiPieni(file, { casa, cartellaDati, ambiente, zoneInPiu }) ?? [] : []);
  const inCred = nomiDi(cred);
  const inConf = nomiDi(conf);
  const sezioniCon = (elenco, nome) => new Set(elenco.filter((v) => v.nome === nome).map((v) => v.sezione));
  const conId = sezioniCon(inCred, 'aws_access_key_id');
  const conSegreta = sezioniCon(inCred, 'aws_secret_access_key');
  const conChiave = [...conId].filter((s) => s && conSegreta.has(s));
  // nel file config le sezioni si chiamano «profile nome» (tranne default)
  const nomeProfilo = (s) => String(s ?? '').replace(/^profile\s+/, '');
  const conRegione = new Set(inConf.filter((v) => v.nome === 'region').map((v) => nomeProfilo(v.sezione)));
  const sso = [...new Set(inConf.filter((v) => /^sso_/.test(v.nome)).map((v) => nomeProfilo(v.sezione)))].filter((p) => !conChiave.includes(p));
  const tutti = [...new Set([...conChiave, ...inConf.map((v) => nomeProfilo(v.sezione)).filter(Boolean)])];
  return { cred, conf, conChiave, conRegione, sso, tutti };
}

// ----- SBK, Jarvis, Orca ---------------------------------------------------------------------------------------------

function cercaProgramma(nome, { ambiente, cartelleProgrammi }) {
  const daPath = trovaProgramma(nome, { ambiente });
  if (daPath) return daPath;
  for (const c of cartelleProgrammi) if (eFile(path.join(c, nome))) return path.join(c, nome);
  return null;
}

function sbkInstallato({ casa, ambiente, cartelleProgrammi, chiuse = [] }) {
  const comando = cercaProgramma('sbk', { ambiente, cartelleProgrammi });
  const dati = ambiente.SBK_DATA_ROOT ? path.resolve(String(ambiente.SBK_DATA_ROOT).replace(/^~(?=$|\/)/, casa)) : path.join(casa, '.sbk-data');
  // la cartella dati di SBK chiusa (dalla persona, o perché è quella dell'assistente): non si guarda e non si propone
  if (inZona(chiuse, dati)) return null;
  const conConfig = eFile(path.join(dati, 'sbk.config.json'));
  if (!comando && !conConfig) return null;
  return { comando, dati, conConfig };
}

/** Un Jarvis o un orchestratore: cartelle tipiche, guardate solo se esistono (nessun file aperto). */
function orchestratori(casa, chiuse = []) {
  const trovati = [];
  for (const dove of [['Desktop', 'Jarvis'], ['Jarvis'], ['jarvis'], ['Documents', 'Jarvis']]) {
    const c = path.join(casa, ...dove);
    if (inZona(chiuse, c)) continue;
    if (eFile(path.join(c, 'CLAUDE.md')) && !trovati.some((t) => t.dove.toLowerCase() === `~/${dove.join('/')}`.toLowerCase())) trovati.push({ cosa: 'un Jarvis', dove: `~/${dove.join('/')}` });
  }
  const orcaQui = [path.join(casa, 'orca', 'workspaces'), path.join(casa, 'Library', 'Application Support', 'orca')].filter((c) => !inZona(chiuse, c));
  if (orcaQui.some((c) => eCartella(c))) {
    trovati.push({ cosa: 'Orca, con le sue sessioni di Claude Code', dove: eCartella(path.join(casa, 'orca', 'workspaces')) ? '~/orca' : 'Orca' });
  }
  return trovati;
}

// ----- i connettori del Claude della persona ---------------------------------------------------------------------------

/** Il programma di un connettore che non ha un indirizzo: solo il nome del file, mai gli argomenti (portano chiavi). */
function programmiDaMcpList(uscita) {
  const fuori = new Map();
  for (const r of String(uscita ?? '').split(/\r?\n/)) {
    const m = r.trim().match(/^(.+?): (.+) - (.+)$/);
    if (!m || /https?:\/\//i.test(m[2])) continue;
    const primo = m[2].trim().split(/\s+/)[0].replace(/["'`]/g, '');
    fuori.set(m[1].trim(), path.basename(primo).slice(0, 60));
  }
  return fuori;
}

function slug(testo) {
  return String(testo).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'senza-nome';
}

/**
 * Il nome di un connettore com'è da mostrare: senza quello che ha la forma di una chiave (un nome scritto male può
 * contenerne una), poi tagliato. Prima si toglie, poi si taglia: un pezzo di chiave non resta in fondo.
 */
function nomeConnettore(nome) {
  // eslint-disable-next-line no-control-regex
  return senzaChiavi(String(nome ?? '').replace(/[\x00-\x1f\x7f]/g, ' ')).replace(/\s+/g, ' ').trim().slice(0, 60);
}

function connettoreGia(config, gestito) {
  if (!gestito) return false;
  if (gestito === 'task') {
    try {
      return leggiSceltaTask(config.cartellaDati).acceso === true;
    } catch {
      return false;
    }
  }
  return conClaude(config.cartellaDati, gestito) || statoDirette(config.cartellaDati)?.[gestito]?.collegata === true;
}

// ----- la proposta -----------------------------------------------------------------------------------------------------

export function leggiProposta(cartellaDati) {
  const p = oggetto(leggiJson(path.join(cartellaDati, FILE_PROPOSTA), null));
  return p && Array.isArray(p.voci) ? p : null;
}

function fonteGia(config, id) {
  if (id === 'github') {
    return statoDirette(config.cartellaDati)?.github?.collegata === true || leggiGh(config.cartellaDati).acceso === true || config.githubDellaPersona?.attivo === true;
  }
  return statoDirette(config.cartellaDati)?.[id]?.collegata === true || conClaude(config.cartellaDati, id);
}

/**
 * La ricerca. Scrive l'avanzamento passo per passo e alla fine la proposta. Si ferma fra un pezzo e l'altro se la
 * persona preme «Ferma». Non tocca niente fuori dalla cartella dati: legge e basta.
 * @param {object} cosa
 * @param {object} cosa.config configurazione normalizzata (solo modalità vero)
 * @param {string} [cosa.casa] la cartella della persona (nelle prove, una inventata)
 * @param {object} [cosa.ambiente] per trovare i programmi (PATH, SBK_DATA_ROOT)
 * @param {Function} [cosa.trovaGh] trova `gh` (quello del pannello: ghVisto)
 * @param {Function} [cosa.eseguiGh] come `execFile` per `gh` (nelle prove, un finto)
 * @param {Function} [cosa.comeClaude] async: come lanciare `claude mcp list` ({ programma, primi, cartella, ambiente,
 *   esegui }); senza programma, `perche` dice quale dei due casi: 'manca' (Claude Code non c'è), 'mai' o 'scaduto'
 *   (c'è, ma non si è entrati o il login è scaduto)
 * @param {string[]} [cosa.cartelleProgrammi] dove cercare `sbk` oltre al PATH
 * @param {Function} [cosa.orologio] () => Date
 * @param {object} [cosa.limiti] i tetti (nelle prove, più piccoli)
 * @param {object} [cosa.avanzamento] uno già creato (il pannello lo crea prima di rispondere, così due clic non partono)
 */
export async function cerca({
  config, casa = os.homedir(), ambiente = process.env, trovaGh = null, eseguiGh = undefined, comeClaude = null,
  cartelleProgrammi = ['/opt/homebrew/bin', '/usr/local/bin', path.join(os.homedir(), '.local', 'bin')], orologio = () => new Date(),
  limiti = LIMITI_CERCA, avanzamento = null, connettori = false,
}) {
  if (config?.modo !== 'vero') throw new ErroreJarvis('Con i dati di esempio non c\'è niente da configurare.', { http: 400 });
  const cartellaDati = config.cartellaDati;
  const a = avanzamento ?? creaAvanzamento({ cartellaDati, origine: 'pannello', chi: CHI, passi: PASSI_CERCA, orologio });
  const inizio = orologio().getTime();
  const voci = [];
  const saltati = [];
  const fermato = () => a.fermato();
  // le cartelle chiuse: quelle della persona e quelle del recinto (lib/configura/da-dove.mjs), più la cartella dati
  const chiuse = [...zoneDellaPersona(config), ...(cartellaDati ? [cartellaDati] : [])];
  const proposta = () => ({ versione: 1, cercato: new Date(inizio).toISOString(), finito: orologio().toISOString(), voci, saltati, negati, tagliata, applicata: null });
  let negati = [];
  let tagliata = null;
  try {
    // 1. le cartelle della persona (servono i progetti per i CLAUDE.md): il cammino è anche il passo delle chiavi
    a.passo('md', { frase: 'sto guardando le cartelle di Claude Code e i tuoi progetti…' });
    const giro = await cammina({ casa, limiti, inizio, adessoMs: () => orologio().getTime(), fermato, avanti: (n) => a.frase('md', `sto guardando le tue cartelle… ${n} viste`), chiuse });
    negati = giro.negati;
    tagliata = giro.tagliata;
    if (fermato()) return chiudi();
    const md = await trovaMd({ casa, progetti: giro.progetti, limiti, chiuse });
    const gruppi = [
      { id: 'md-claude', nome: 'I tuoi md di Claude Code', files: md.claude, dove: md.cartelle },
      { id: 'md-progetti', nome: 'I CLAUDE.md dei tuoi progetti', files: md.progetti, dove: [`${md.progetti.length} ${plurale(md.progetti.length, 'progetto', 'progetti')}`] },
    ];
    const totaleMd = md.claude.length + md.progetti.length;
    a.passo('md', { totale: totaleMd });
    let contati = 0;
    for (const g of gruppi) {
      if (!g.files.length) continue;
      const conti = await contiMd(g.files, casa, chiuse);
      contati += g.files.length;
      a.conta('md', contati, totaleMd);
      if (conti.regole + conti.ricordi + conti.documenti === 0) continue;
      voci.push({ id: g.id, tipo: 'md', nome: g.nome, file: g.files, dove: g.dove, conti });
    }
    if (md.troppi) saltati.push({ cosa: 'Alcuni md', perche: `erano troppi: ne ho guardati al massimo ${limiti.fileMd}` });
    a.fatto('md');
    if (fermato()) return chiudi();

    // 2. SBK, Jarvis, Orca
    a.passo('memoria', { frase: 'sto guardando se hai già SBK, un Jarvis o Orca…' });
    const sbk = sbkInstallato({ casa, ambiente, cartelleProgrammi, chiuse });
    if (sbk) {
      voci.push({
        id: 'sbk', tipo: 'sbk', nome: 'Il tuo SBK',
        comando: sbk.comando, dati: comeSiChiama(sbk.dati, casa), conConfig: sbk.conConfig,
        blocco: JSON.stringify({ sbk: { tipo: 'comando', contratto: 'cli', finto: false, comando: [sbk.comando ?? '<il comando sbk>'], cartellaDati: sbk.dati, config: path.join(sbk.dati, 'sbk.config.json') } }, null, 2),
      });
    }
    const orch = orchestratori(casa, chiuse);
    if (orch.length) voci.push({ id: 'jarvis', tipo: 'jarvis', nome: orch.map((o) => o.cosa).join(' e '), trovati: orch });
    a.fatto('memoria');
    if (fermato()) return chiudi();

    // 3. gh e aws
    a.passo('strumenti', { frase: 'sto chiedendo a gh se è entrato in GitHub…' });
    let ghPronto = false;
    let programmaGh = null;
    try {
      programmaGh = trovaGh ? trovaGh(config) : cercaProgramma('gh', { ambiente, cartelleProgrammi });
    } catch {
      programmaGh = null;
    }
    if (programmaGh) {
      const prova = await provaGh({ programma: programmaGh, ambiente, ...(eseguiGh ? { esegui: eseguiGh } : {}) });
      if (prova.esito === 'ok') {
        ghPronto = true;
        voci.push({ id: 'gh', tipo: 'gh', fonte: 'github', nome: 'GitHub con gh', chi: prova.chi || null, gia: fonteGia(config, 'github') });
      } else if (prova.esito === 'fuori') {
        saltati.push({ cosa: 'GitHub con gh', perche: 'gh c\'è ma non è entrato in GitHub: entra con gh e rilancia' });
      }
    }
    a.frase('strumenti', 'sto guardando i profili di aws…');
    const aws = profiliAws({ casa, cartellaDati, ambiente, zoneInPiu: chiuse });
    const awsScelto = aws.conChiave.includes('default') ? 'default' : aws.conChiave[0];
    if (awsScelto) {
      const regione = aws.conRegione.has(awsScelto) ? awsScelto : aws.conRegione.has('default') ? 'default' : null;
      voci.push({
        id: 'fonte-cloudwatch', tipo: 'fonte', fonte: 'cloudwatch', nome: nomeDi('cloudwatch'),
        dove: `~/.aws (profilo ${awsScelto})`, nomi: ['aws_access_key_id', 'aws_secret_access_key', ...(regione ? ['region'] : [])],
        campi: {
          idChiave: { file: aws.cred, sezione: awsScelto, variabile: 'aws_access_key_id' },
          chiaveSegreta: { file: aws.cred, sezione: awsScelto, variabile: 'aws_secret_access_key' },
          ...(regione ? { regione: { file: aws.conf, sezione: regione, variabile: 'region' } } : {}),
        },
        manca: regione ? [] : [campiDi('cloudwatch').find((c) => c.id === 'regione')?.etichetta ?? 'Regione'],
        altri: aws.conChiave.filter((p) => p !== awsScelto).map((p) => `profilo ${p}`),
        gia: fonteGia(config, 'cloudwatch'),
      });
    }
    if (aws.sso.length) saltati.push({ cosa: `aws (${aws.sso.length === 1 ? `profilo ${aws.sso[0]}` : `profili ${aws.sso.join(', ')}`})`, perche: 'usa l\'accesso SSO, che scade: per CloudWatch serve una chiave di sola lettura' });
    a.fatto('strumenti');
    if (fermato()) return chiudi();

    // 4. i .env: solo i nomi
    a.passo('chiavi', { totale: giro.envs.length });
    const perFonte = new Map();
    let letti = 0;
    const respira = polmone();
    for (const file of giro.envs) {
      if (fermato()) return chiudi();
      const quanto = { byte: 0 };
      const nomi = nomiPieni(file, { casa, cartellaDati, ambiente, zoneInPiu: chiuse, letti: quanto });
      letti += 1;
      await respira(quanto.byte);
      a.conta('chiavi', letti, giro.envs.length);
      if (!nomi) continue;
      for (const t of fontiNeiNomi(nomi.map((v) => v.nome))) {
        if (t.fonte === 'cloudwatch' && awsScelto) continue;
        if (t.fonte === 'github' && ghPronto) continue;
        const elenco = perFonte.get(t.fonte) ?? [];
        elenco.push({ ...t, file });
        perFonte.set(t.fonte, elenco);
      }
    }
    for (const [fonte, elenco] of perFonte) {
      // la prima completa (il giro va per livelli: la più vicina alla casa), altrimenti quella con più campi
      const scelta = elenco.find((t) => !t.manca.length) ?? [...elenco].sort((x, y) => Object.keys(y.campi).length - Object.keys(x.campi).length)[0];
      voci.push({
        id: fonte === 'database' ? 'fonte-database' : `fonte-${fonte}`, tipo: 'fonte', fonte, nome: nomeDi(fonte),
        dove: comeSiChiama(scelta.file, casa), nomi: Object.values(scelta.campi),
        campi: Object.fromEntries(Object.entries(scelta.campi).map(([c, variabile]) => [c, { file: scelta.file, variabile }])),
        manca: scelta.manca, altri: elenco.filter((t) => t !== scelta).slice(0, 5).map((t) => comeSiChiama(t.file, casa)),
        gia: fonteGia(config, fonte),
        // Slack con la chiave: solo in elenco, la collega la persona da «Collega» (lib/configura/da-dove.mjs)
        ...(FONTI_SOLO_A_MANO.includes(fonte) ? { aMano: true } : {}),
      });
    }
    if (giro.tagliata === 'tempo' || giro.tagliata === 'cartelle') {
      saltati.push({ cosa: 'Una parte delle tue cartelle', perche: giro.tagliata === 'tempo' ? `ci voleva più di ${Math.round(limiti.ms / 1000)} secondi: ho guardato le più vicine` : `erano più di ${limiti.cartelle}: ho guardato le più vicine` });
    }
    for (const n of giro.negati) saltati.push({ cosa: n, perche: 'il Mac non mi ha dato il permesso: l\'ho saltata' });
    a.fatto('chiavi');
    if (fermato()) return chiudi();

    // 5. i connettori del Claude della persona: solo se li ha spuntati (`claude mcp list` li controlla uno per uno, e
    // quelli che sono programmi sul computer partono per un momento). Senza la spunta non si lancia niente
    let lancio = null;
    if (connettori === true) {
      a.passo('connettori', { frase: 'sto chiedendo al tuo Claude Code i suoi connettori (fino a un minuto)…' });
      try {
        lancio = comeClaude ? await comeClaude() : null;
      } catch {
        lancio = null;
      }
    }
    if (connettori !== true) {
      a.saltato('connettori', 'non guardati: hai scelto di saltarli');
    } else if (!lancio?.programma) {
      const perche = lancio?.perche === 'mai' ? 'Claude Code c\'è, ma non sei ancora entrato con il tuo account'
        : lancio?.perche === 'scaduto' ? 'Claude Code c\'è, ma il login del tuo account è scaduto'
          : 'Claude Code non c\'è su questo computer';
      a.saltato('connettori', perche);
      saltati.push({ cosa: 'I connettori del tuo Claude', perche });
    } else {
      const { uscita, errore } = await eseguiMcpList(lancio);
      const righe = righeMcpList(uscita);
      const programmi = programmiDaMcpList(uscita);
      if (!righe.length && errore) {
        a.errore('connettori', fraseMcpList(errore));
        saltati.push({ cosa: 'I connettori del tuo Claude', perche: fraseMcpList(errore) });
      } else {
        const visti = new Set();
        for (const r of righe) {
          const nome = nomeConnettore(r.nome);
          const id = `connettore-${slug(nome)}`;
          if (visti.has(id)) continue;
          visti.add(id);
          // il task manager dell'assistente si riconosce dal suo indirizzo, gli altri come li riconosce la porta MCP
          const gestito = r.host && r.host === TASK_MANAGER.host ? 'task' : gestitoDa({ nome: r.nome, indirizzo: r.host ? `https://${r.host}/` : '' });
          voci.push({ id, tipo: 'connettore', nome, indirizzo: r.host || '', programma: r.host ? '' : programmi.get(r.nome) ?? '', stato: r.stato, gestito, gia: connettoreGia(config, gestito) });
        }
        a.fatto('connettori', { frase: `${righe.length} ${plurale(righe.length, 'connettore', 'connettori')}` });
      }
    }
    if (giro.progetti.length) voci.push({ id: 'progetti', tipo: 'progetti', nome: 'I tuoi progetti', cartelle: giro.progetti.map((p) => comeSiChiama(p, casa)) });
    return chiudi();
  } catch (e) {
    a.fine({ stato: 'errore', riassunto: { entrati: [], aspettano: [], nonRiusciti: [{ cosa: 'La ricerca', perche: e instanceof ErroreJarvis ? e.message : 'si è fermata per un errore: riprova' }], note: [] } });
    throw e;
  }

  function chiudi() {
    const p = proposta();
    scriviJson(path.join(cartellaDati, FILE_PROPOSTA), p);
    const daDecidere = p.voci.filter((v) => selezionabile(v)).length;
    a.fine({
      riassunto: {
        entrati: [],
        aspettano: daDecidere ? [{ cosa: 'le proposte: scegli tu quali', quanti: daDecidere }] : [],
        nonRiusciti: p.saltati.map((s) => ({ cosa: s.cosa, perche: s.perche })),
        note: p.voci.length ? [] : ['Non ho trovato niente da portare dentro.'],
      },
    });
    return p;
  }
}

/**
 * Le voci che si fanno dopo il sì, da qui: i md (nella cassetta), le fonti (con la chiave da dove sta, o con gh) e i
 * connettori del suo Claude che l'assistente sa usare (con il loro «Collega»).
 */
export function selezionabile(v) {
  // già collegata prima, o fatta con successo dopo il sì: non si sceglie più (si rifà con «Rifallo»)
  if (v.gia || v.esito?.ok === true) return false;
  if (v.tipo === 'md' || v.tipo === 'gh') return true;
  if (v.tipo === 'connettore') return typeof v.gestito === 'string' && v.gestito !== '';
  // anche da una proposta salvata prima: Slack con la chiave non si sceglie mai da qui
  if (v.tipo === 'fonte' && (v.aMano === true || FONTI_SOLO_A_MANO.includes(v.fonte))) return false;
  return v.tipo === 'fonte' && Array.isArray(v.manca) && v.manca.length === 0;
}

/** Fa entrare i md di una voce nella cassetta degli arrivi, a gruppi che stanno nei limiti della cassetta. */
function mdNellaCassetta(cartellaDati, voce, { casa, adesso, conta, chiuse = [] }) {
  const quante = { regole: 0, ricordi: 0, documenti: 0, persone: 0, fatti: 0 };
  let bloccate = 0;
  let segretiTolti = 0;
  let gruppo = [];
  let byte = 0;
  let vociGruppo = 0;
  let fatti = 0;
  const manda = () => {
    if (!gruppo.length) return;
    const esito = importaFile(cartellaDati, { origine: { nome: voce.nome, via: 'configura' }, file: gruppo, adesso });
    for (const k of Object.keys(quante)) quante[k] += esito.quante?.[k] ?? 0;
    bloccate += esito.bloccate ?? 0;
    segretiTolti += esito.segretiTolti ?? 0;
    fatti += gruppo.length;
    conta(fatti);
    gruppo = [];
    byte = 0;
    vociGruppo = 0;
  };
  for (const file of voce.file) {
    // una cartella chiusa dopo la ricerca vale anche adesso: quel md non si apre
    const testo = leggiMd(file, casa, chiuse);
    if (typeof testo !== 'string') {
      fatti += 1;
      continue;
    }
    const f = { percorso: comeSiChiama(file, casa), testo };
    const suoi = analizzaFiles([f]).voci.length;
    const b = Buffer.byteLength(testo, 'utf8');
    if (gruppo.length && (gruppo.length >= LIMITI_CASSETTA.filePerVolta || byte + b > LIMITI_CASSETTA.bytePerVolta * 0.9 || vociGruppo + suoi > LIMITI_CASSETTA.vociPerChiamata * 0.9)) manda();
    gruppo.push(f);
    byte += b;
    vociGruppo += suoi;
  }
  manda();
  return { quante, bloccate, segretiTolti };
}

function fraseQuante(q) {
  const pezzi = [
    q.regole ? `${q.regole} ${plurale(q.regole, 'regola', 'regole')}` : '',
    q.ricordi ? `${q.ricordi} ${plurale(q.ricordi, 'ricordo', 'ricordi')}` : '',
    q.documenti ? `${q.documenti} ${plurale(q.documenti, 'documento', 'documenti')}` : '',
  ].filter(Boolean);
  if (!pezzi.length) return '';
  return pezzi.length === 1 ? pezzi[0] : `${pezzi.slice(0, -1).join(', ')} e ${pezzi.at(-1)}`;
}

/**
 * Le voci scelte che si fanno da qui, divise in md e fonti, con i passi della barra. Errore se non c'è una proposta o
 * se fra le scelte non c'è niente da fare.
 * @param {object} config
 * @param {string[]|null} ids null = tutte quelle che si possono fare (i connettori no: quelli solo scelti uno per uno)
 */
export function sceltePer(config, ids = null) {
  const p = leggiProposta(config.cartellaDati);
  if (!p) throw new ErroreJarvis('Prima guardo cosa hai: premi «Configurati da solo».', { http: 409 });
  const scelte = p.voci.filter((v) => selezionabile(v) && (ids === null ? v.tipo !== 'connettore' : ids.includes(v.id)));
  if (!scelte.length) throw new ErroreJarvis('Fra quello che hai scelto non c\'è niente da collegare da qui.', { http: 400 });
  const md = scelte.filter((v) => v.tipo === 'md');
  const connettori = scelte.filter((v) => v.tipo === 'connettore');
  const fonti = scelte.filter((v) => v.tipo !== 'md' && v.tipo !== 'connettore');
  // le voci che si potevano scegliere e non sono state scelte: «saltate» nel riassunto
  const saltate = ids === null ? [] : p.voci.filter((v) => selezionabile(v) && !ids.includes(v.id));
  const passi = [
    ...(md.length ? [{ id: 'md', titolo: 'I tuoi md nella cassetta' }] : []),
    ...(fonti.length ? [{ id: 'fonti', titolo: 'Le fonti' }] : []),
    ...(connettori.length ? [{ id: 'connettori', titolo: 'I connettori del tuo Claude' }] : []),
  ];
  return { proposta: p, md, fonti, connettori, saltate, passi };
}

/**
 * Dopo il sì: fa le voci scelte (`ids`, oppure tutte quelle che si possono fare da qui) e dice l'esito VERO di ognuna.
 * I md entrano nella cassetta (aspettano il «Tieni»); le fonti si collegano con `collegaDaDove` (cassaforte e prova in
 * sola lettura, la strada di oggi). I connettori, SBK e il Jarvis no: quelli li fa la persona dai loro pulsanti.
 */
/**
 * Le frasi dei connettori parlano dei pulsanti della loro scheda in «Collega» («il comando qui sotto», «premi di nuovo
 * «Verifica»»): nel risultato di «Configurati da solo» (e nel benvenuto) quella scheda non si vede, quindi si dice dove
 * trovarla. Il resto della frase resta com'è.
 */
export function frasePerConfigura(messaggio) {
  const scheda = 'nella sua scheda in «Collega»';
  return String(messaggio)
    .replace(/con il comando che trovi qui sotto/g, `con il comando che trovi ${scheda}`)
    .replace(/\(il comando è qui sotto\)/g, `(il comando è ${scheda})`)
    .replace(/Poi torna qui e premi di nuovo «([^»]+)»/g, `Poi premi «$1» ${scheda}`)
    .replace(/poi premi di nuovo «([^»]+)»/g, `poi premi «$1» ${scheda}`);
}

export async function applica({
  config, ids = null, casa = os.homedir(), ambiente = process.env, trovaGh = null, eseguiGh = undefined, prove = {},
  orologio = () => new Date(), avanzamento = null, dopo = () => {}, collegaConnettore = null,
}) {
  if (config?.modo !== 'vero') throw new ErroreJarvis('Con i dati di esempio non c\'è niente da configurare.', { http: 400 });
  const cartellaDati = config.cartellaDati;
  const { proposta: p, md, fonti, connettori, saltate, passi } = sceltePer(config, ids);
  const a = avanzamento ?? creaAvanzamento({ cartellaDati, origine: 'pannello', chi: CHI, passi, orologio });
  const esiti = {};
  const riassunto = { entrati: [], aspettano: [], nonRiusciti: [], saltati: saltate.map((v) => ({ cosa: v.nome })), note: [] };
  try {
    if (md.length) {
      const totale = md.reduce((s, v) => s + v.file.length, 0);
      a.passo('md', { totale });
      let prima = 0;
      for (const v of md) {
        if (a.fermato()) break;
        try {
          const r = mdNellaCassetta(cartellaDati, v, { casa, adesso: orologio(), conta: (n) => a.conta('md', prima + n, totale), chiuse: zoneDellaPersona(config) });
          const frase = fraseQuante(r.quante);
          esiti[v.id] = { ok: true, messaggio: frase ? `${frase} aspettano il tuo «Tieni» in Collega, «Il tuo SBK, il tuo Jarvis, i tuoi md».` : 'Niente di nuovo: quello che c\'era l\'avevi già.' };
          if (frase) riassunto.aspettano.push({ cosa: `${v.nome}: ${frase}` });
          if (r.bloccate) riassunto.note.push(`${r.bloccate} ${plurale(r.bloccate, 'regola chiedeva', 'regole chiedevano')} più permessi: ${plurale(r.bloccate, 'è arrivata bloccata', 'sono arrivate bloccate')} e non si ${plurale(r.bloccate, 'tiene', 'tengono')}.`);
          if (r.segretiTolti) riassunto.note.push(`Ho tolto ${r.segretiTolti} ${plurale(r.segretiTolti, 'chiave o password', 'chiavi o password')} dai md prima di salvarli.`);
        } catch (e) {
          const perche = e instanceof ErroreJarvis ? e.message : 'non sono riuscito a leggerli: riprova';
          esiti[v.id] = { ok: false, messaggio: perche };
          riassunto.nonRiusciti.push({ cosa: v.nome, perche });
        }
        prima += v.file.length;
        a.conta('md', prima, totale);
      }
      a.fatto('md');
    }
    if (fonti.length && !a.fermato()) {
      a.passo('fonti', { totale: fonti.length });
      let fatte = 0;
      for (const v of fonti) {
        if (a.fermato()) break;
        a.frase('fonti', `sto collegando ${v.nome}…`);
        try {
          const campi = v.tipo === 'gh' ? { token: { comando: 'gh' } } : v.campi;
          const r = await collegaDaDove({ config, id: v.fonte, campi, da: CHI, adesso: orologio(), casa, ambiente, prove, trovaGh, eseguiGh });
          esiti[v.id] = { ok: true, messaggio: r.messaggio };
          riassunto.entrati.push({ cosa: v.tipo === 'gh' ? 'GitHub, con gh' : v.nome });
        } catch (e) {
          const perche = e instanceof ErroreJarvis ? e.message : `Il collegamento di ${v.nome} non è riuscito: riprova.`;
          esiti[v.id] = { ok: false, messaggio: perche };
          riassunto.nonRiusciti.push({ cosa: v.nome, perche });
        }
        fatte += 1;
        a.conta('fonti', fatte, fonti.length);
      }
      a.fatto('fonti');
    }
    // i connettori del suo Claude scelti uno per uno: la stessa strada del loro «Collega» (lo dà il pannello)
    if (connettori.length && !a.fermato()) {
      a.passo('connettori', { totale: connettori.length });
      let fatti = 0;
      for (const v of connettori) {
        if (a.fermato()) break;
        a.frase('connettori', `sto provando ${v.nome} con il tuo Claude…`);
        try {
          if (typeof collegaConnettore !== 'function') throw new ErroreJarvis(`${v.nome} si collega dalla sua scheda in «Collega».`);
          const messaggio = await collegaConnettore(v.gestito);
          esiti[v.id] = { ok: true, messaggio: typeof messaggio === 'string' ? messaggio : `${v.nome} collegato.` };
          riassunto.entrati.push({ cosa: v.nome });
        } catch (e) {
          const perche = e instanceof ErroreJarvis ? frasePerConfigura(e.message) : `Il collegamento di ${v.nome} non è riuscito: riprova dalla sua scheda in «Collega».`;
          esiti[v.id] = { ok: false, messaggio: perche };
          riassunto.nonRiusciti.push({ cosa: v.nome, perche });
        }
        fatti += 1;
        a.conta('connettori', fatti, connettori.length);
      }
      a.fatto('connettori');
    }
  } finally {
    const quando = orologio().toISOString();
    aggiornaJson(path.join(cartellaDati, FILE_PROPOSTA), p, (prima) => {
      const q = oggetto(prima) && Array.isArray(prima.voci) ? prima : p;
      return { ...q, applicata: { quando }, voci: q.voci.map((v) => (esiti[v.id] ? { ...v, esito: { ...esiti[v.id], quando } } : v)) };
    });
    if (a.fermato()) riassunto.note.push('Ti sei fermato: quello che è già entrato resta.');
    a.fine({ riassunto });
    try {
      dopo();
    } catch {
      // la pagina si aggiorna comunque al prossimo giro
    }
  }
  return { esiti, riassunto };
}

/**
 * La proposta per la pagina: niente percorsi interi dei file letti, niente campi, solo quello che serve per decidere.
 * Null se non si è mai cercato.
 */
export function propostaPerLaPagina(cartellaDati) {
  const p = leggiProposta(cartellaDati);
  if (!p) return null;
  const voce = (v) => {
    const base = { id: v.id, tipo: v.tipo, nome: v.nome, gia: v.gia === true, si: selezionabile(v), esito: v.esito ?? null };
    if (v.tipo === 'md') return { ...base, file: Array.isArray(v.file) ? v.file.length : 0, dove: v.dove ?? [], conti: v.conti ?? {} };
    if (v.tipo === 'fonte') return { ...base, fonte: v.fonte, dove: v.dove, nomi: v.nomi ?? [], manca: v.manca ?? [], altri: v.altri ?? [], aMano: v.aMano === true || FONTI_SOLO_A_MANO.includes(v.fonte) };
    if (v.tipo === 'gh') return { ...base, fonte: 'github', chi: v.chi ?? null };
    if (v.tipo === 'sbk') return { ...base, comando: v.comando ?? null, dati: v.dati, conConfig: v.conConfig === true, blocco: v.blocco };
    if (v.tipo === 'jarvis') return { ...base, trovati: v.trovati ?? [] };
    if (v.tipo === 'connettore') return { ...base, nome: nomeConnettore(v.nome), indirizzo: v.indirizzo ?? '', programma: v.programma ?? '', stato: v.stato, gestito: v.gestito ?? null };
    if (v.tipo === 'progetti') return { ...base, cartelle: (v.cartelle ?? []).slice(0, 40), quanti: (v.cartelle ?? []).length };
    return base;
  };
  return { cercato: p.cercato, finito: p.finito, applicata: p.applicata ?? null, negati: p.negati ?? [], saltati: p.saltati ?? [], voci: p.voci.map(voce) };
}
