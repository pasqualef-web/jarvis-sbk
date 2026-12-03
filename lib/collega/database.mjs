// Il database come fonte: PostgreSQL, in SOLA LETTURA e SU RICHIESTA. Si collega dalla pagina «Collega» come gli
// altri strumenti di lavoro (lib/collega/servizi.mjs), ma non si rilegge a ogni giro: lo interroga il cervello
// (`node ../jarvis.mjs db "SELECT …"`) quando la persona gli chiede un numero o un fatto che sta lì.
//
// Qui c'è il contorno del client (lib/collega/postgres.mjs, con la guardia lib/collega/guardia-sql.mjs):
// - le credenziali dai campi della pagina, con i valori di base (127.0.0.1 e la porta 15432, quella di un tunnel);
// - la prova (entra e legge chi è), la lettura dell'elenco di tabelle e colonne (solo i nomi, in `db-schema.json`)
//   e la lettura chiesta dal cervello;
// - UNA lettura alla volta anche fra processi diversi (il pannello e il cervello): una serratura del sistema (una pipe
//   con nome su Windows, un socket altrove), come l'attesa del cervello (lib/cervello.mjs). La libera il sistema
//   quando il processo finisce, anche se cade: non resta mai un file da togliere. In più c'è la fila del client
//   dentro lo stesso processo;
// - il registro `db-registro.jsonl`: per ogni lettura il testo, l'esito e QUANTE righe sono tornate. Mai le righe:
//   i dati letti non si scrivono in nessun file. Tiene le ultime letture (al massimo 1000).
// La password non finisce mai in un messaggio, nel registro o in quello che si restituisce (ci pensa anche il client).
// Il tunnel a richiesta (lib/collega/tunnel.mjs): prima di ogni lettura si chiama `tunnel(credenziali)`, se c'è. Nel
// pannello è il gestore che apre il tunnel quando la porta non risponde; nel comando del cervello è la richiesta al
// pannello di aprirlo. Senza, la lettura va com'era.

import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { ErroreJarvis } from '../errori.mjs';
import { aggiungiRiga, conBlocco, creaCartella, leggiJson, scriviAtomico, scriviJson } from '../file.mjs';
import { PAROLE_VIETATE, controllaLettura } from './guardia-sql.mjs';
import { TETTO_TABELLE, leggiDb, leggiSchema } from './postgres.mjs';

/** I valori di base dei campi: un tunnel aperto su questo computer. */
export const INDIRIZZO = '127.0.0.1';
export const PORTA = 15432;
/** «Rileggi» (l'elenco delle tabelle) al massimo una volta al minuto. Nei giri non si legge mai. */
export const MINIMO_MINUTI = 1;

export const FILE_SCHEMA = 'db-schema.json';
export const FILE_REGISTRO = 'db-registro.jsonl';
/** Quanto si aspetta che finisca la lettura di un altro processo, prima di arrendersi. */
const ATTESA_MS = 45000;
const MASSIMO_TESTO_REGISTRO = 4000;
/** Il registro tiene le ultime letture: oltre questa misura si accorcia alle ultime MASSIMO_RIGHE_REGISTRO. */
const MISURA_REGISTRO = 512 * 1024;
const MASSIMO_RIGHE_REGISTRO = 1000;

// ----- le credenziali dai campi della pagina --------------------------------------------------------------------

function testoDi(valore) {
  if (typeof valore === 'number' && Number.isFinite(valore)) return String(valore);
  return typeof valore === 'string' ? valore.trim() : '';
}

/**
 * Le credenziali pulite dai campi della pagina: `{ indirizzo, porta, database, utente, password }`. Indirizzo e porta
 * vuoti valgono 127.0.0.1 e 15432. Un campo che manca o non va è un ErroreJarvis (400) che lo dice, senza i valori.
 */
export function credenzialiDatabase(campi) {
  const v = campi && typeof campi === 'object' ? campi : {};
  const indirizzo = testoDi(v.indirizzo).replace(/^\[(.*)\]$/, '$1') || INDIRIZZO;
  const portaScritta = testoDi(v.porta);
  const porta = portaScritta === '' ? PORTA : /^\d{1,5}$/.test(portaScritta) ? Number(portaScritta) : NaN;
  const database = testoDi(v.database);
  const utente = testoDi(v.utente);
  // la password resta com'è (gli spazi possono farne parte), ma solo spazi vuol dire che manca
  const password = typeof v.password === 'string' && v.password.trim() ? v.password : '';
  const mancano = [];
  if (!database) mancano.push('il nome del database');
  if (!utente) mancano.push('l\'utente');
  if (!password) mancano.push('la password');
  if (mancano.length) {
    const lista = mancano.length > 1 ? `${mancano.slice(0, -1).join(', ')} e ${mancano[mancano.length - 1]}` : mancano[0];
    throw new ErroreJarvis(`Per collegare il database ${mancano.length > 1 ? 'mancano' : 'manca'} ${lista}.`, { http: 400 });
  }
  // i due punti solo in un indirizzo IPv6: «127.0.0.1:15432» vuol dire che c'è la porta dentro l'indirizzo
  if (indirizzo.length > 253 || !/^[A-Za-z0-9._:-]+$/.test(indirizzo) || (indirizzo.includes(':') && !net.isIPv6(indirizzo))) {
    throw new ErroreJarvis('Scrivi l\'indirizzo del database senza https:// e senza la porta (la porta va nel suo campo): con un tunnel di solito è 127.0.0.1.', { http: 400 });
  }
  if (!Number.isInteger(porta) || porta < 1 || porta > 65535) throw new ErroreJarvis('La porta del database è un numero fra 1 e 65535.', { http: 400 });
  if (database.length > 128 || utente.length > 128) throw new ErroreJarvis('Il nome del database e l\'utente hanno al massimo 128 caratteri.', { http: 400 });
  if (password.length > 1024 || password.includes('\0')) throw new ErroreJarvis('La password del database non è valida: riscrivila.', { http: 400 });
  // `soloScram`: la fonte è entrata dalla strada «da dove» (lib/configura/da-dove.mjs). Si salva con le credenziali e
  // vale per ogni lettura dopo (il lettore, `db` del cervello, la porta), non solo per la prova. Chi collega a mano
  // dalla pagina non lo ha: le sue letture restano come prima
  return { indirizzo, porta, database, utente, password, ...(v.soloScram === true ? { soloScram: true } : {}) };
}

// ----- una lettura alla volta, anche fra processi ---------------------------------------------------------------

function controllaCartella(cartellaDati) {
  if (typeof cartellaDati !== 'string' || !cartellaDati) throw new ErroreJarvis('Manca la cartella dei dati.', { http: 500 });
  return cartellaDati;
}

/**
 * Il nome della serratura delle letture di questa cartella dati. Su Windows una pipe con nome e su Linux un socket
 * «astratto»: tutti e due spariscono da soli quando il processo che li tiene finisce. Sul Mac un socket nella cartella
 * temporanea (lì un socket rimasto da un processo caduto si riconosce perché nessuno risponde, e si toglie: se tre
 * processi aspettano insieme proprio dopo una caduta, per un attimo due letture possono andare insieme. L'assistente
 * installato è per Windows, dove questo non succede).
 */
export function nomeSerraturaDb(cartellaDati) {
  const impronta = crypto.createHash('sha1').update(path.resolve(controllaCartella(cartellaDati)).toLowerCase()).digest('hex').slice(0, 16);
  if (process.platform === 'win32') return `\\\\.\\pipe\\assistente-db-${impronta}`;
  if (process.platform === 'linux') return `\0assistente-db-${impronta}`;
  return path.join(os.tmpdir(), `assistente-db-${impronta}.sock`);
}

/** Sul Mac un socket più giovane di così non si toglie: può essere di un processo che l'ha appena creato. */
const SOCKET_GIOVANE_MS = 1000;

/**
 * Vero se nessuno risponde al socket (rimasto da un processo caduto). Solo dove il socket è un file. Mai per uno appena
 * creato (è di un processo che l'ha appena preso e non ascolta ancora) né per uno che intanto è stato tolto e rifatto
 * da un altro: toglierlo farebbe entrare due letture insieme.
 */
async function nessunoRisponde(nome) {
  const prima = fs.statSync(nome, { throwIfNoEntry: false });
  if (!prima || Date.now() - prima.ctimeMs < SOCKET_GIOVANE_MS) return false;
  const rifiutato = await new Promise((risolvi) => {
    const presa = net.connect(nome);
    const fine = (valore) => {
      presa.destroy();
      risolvi(valore);
    };
    presa.once('connect', () => fine(false));
    presa.once('error', (e) => fine(e?.code === 'ECONNREFUSED'));
    setTimeout(() => fine(false), 1000).unref?.();
  });
  return rifiutato && fs.statSync(nome, { throwIfNoEntry: false })?.ino === prima.ino;
}

/** Prova a prendere la serratura: il server che la tiene, oppure `null` se la tiene un altro. */
async function prendiSerratura(nome) {
  const serratura = net.createServer((presa) => {
    presa.on('error', () => {});
    presa.end();
  });
  try {
    await new Promise((risolvi, rifiuta) => {
      serratura.once('error', rifiuta);
      serratura.listen(nome, risolvi);
    });
    serratura.unref();
    return serratura;
  } catch (e) {
    // sul Mac, se due processi la prendono nello stesso istante, a uno il sistema risponde EEXIST invece di EADDRINUSE
    if (e?.code !== 'EADDRINUSE' && !(process.platform === 'darwin' && e?.code === 'EEXIST')) throw e;
    // sul Mac il socket è un file: se nessuno risponde è rimasto da un processo caduto, e si toglie
    if (!nome.startsWith('\\\\') && !nome.startsWith('\0') && (await nessunoRisponde(nome))) {
      try {
        fs.rmSync(nome, { force: true });
      } catch {
        // lo toglie il prossimo
      }
    }
    return null;
  }
}

/**
 * Esegue `lavoro` (asincrono) tenendo la serratura delle letture del database: se un'altra lettura è in corso, in
 * questo o in un altro processo, aspetta che finisca (al massimo `attesaMs`). `passoMs` serve alle prove.
 */
export async function conBloccoDb(cartellaDati, lavoro, { attesaMs = ATTESA_MS, passoMs = 100 } = {}) {
  const nome = nomeSerraturaDb(cartellaDati);
  const scadenza = Date.now() + attesaMs;
  let serratura = null;
  for (;;) {
    serratura = await prendiSerratura(nome);
    if (serratura) break;
    if (Date.now() > scadenza) {
      throw new ErroreJarvis('C\'è già una lettura del database in corso e non è ancora finita: riprova fra un minuto.', { http: 503 });
    }
    await new Promise((risolvi) => setTimeout(risolvi, passoMs));
  }
  try {
    return await lavoro();
  } finally {
    await new Promise((risolvi) => serratura.close(() => risolvi()));
  }
}

// ----- il registro: il testo e quante righe, mai le righe -------------------------------------------------------

function riga(valore, massimo) {
  // eslint-disable-next-line no-control-regex
  const t = String(valore ?? '').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, ' ').trim();
  return t.length > massimo ? `${t.slice(0, massimo)}…` : t;
}

/**
 * Una riga del registro delle letture, e se è diventato grande lo accorcia: tiene le ultime letture, al massimo
 * MASSIMO_RIGHE_REGISTRO e al massimo metà di MISURA_REGISTRO (così non lo riscrive a ogni lettura). Sotto il blocco
 * del file, perché il pannello e il cervello non scrivano insieme mentre si accorcia. Non lancia mai.
 */
function registra(cartellaDati, voce) {
  const file = path.join(cartellaDati, FILE_REGISTRO);
  try {
    conBlocco(file, () => {
      aggiungiRiga(file, voce);
      if (fs.statSync(file).size <= MISURA_REGISTRO) return;
      const righe = fs.readFileSync(file, 'utf8').split('\n').filter((r) => r.trim());
      const tenute = [];
      let misura = 0;
      for (let k = righe.length - 1; k >= 0 && tenute.length < MASSIMO_RIGHE_REGISTRO; k -= 1) {
        misura += Buffer.byteLength(righe[k]) + 1;
        if (misura > MISURA_REGISTRO / 2 && tenute.length > 0) break;
        tenute.unshift(righe[k]);
      }
      scriviAtomico(file, `${tenute.join('\n')}\n`);
    });
  } catch {
    // il disco è occupato: la lettura vale lo stesso
  }
}

/** Le ultime righe del registro delle letture (le più recenti in fondo). */
export function registroDb(cartellaDati, quante = 20) {
  const file = path.join(controllaCartella(cartellaDati), FILE_REGISTRO);
  let testo = '';
  try {
    testo = fs.readFileSync(file, 'utf8');
  } catch {
    return [];
  }
  const righe = [];
  for (const r of testo.split('\n')) {
    if (!r.trim()) continue;
    try {
      righe.push(JSON.parse(r));
    } catch {
      // una riga scritta a metà
    }
  }
  return righe.slice(-quante);
}

// ----- lo schema: solo i nomi di tabelle e colonne ---------------------------------------------------------------

/** L'elenco di tabelle e colonne letto l'ultima volta, oppure `null`. */
export function leggiSchemaSalvato(cartellaDati) {
  const dato = leggiJson(path.join(controllaCartella(cartellaDati), FILE_SCHEMA), null);
  if (!dato || typeof dato !== 'object' || !Array.isArray(dato.tabelle)) return null;
  const tabelle = dato.tabelle
    .filter((t) => t && typeof t.schema === 'string' && typeof t.tabella === 'string' && Array.isArray(t.colonne))
    .map((t) => ({ schema: t.schema, tabella: t.tabella, colonne: t.colonne.filter((c) => typeof c === 'string') }));
  const mancano = Number.isInteger(dato.mancano) && dato.mancano > 0 ? dato.mancano : 0;
  // un elenco della 0.1.8 (al massimo 200 tabelle, senza `totale`) si riconosce: dice «troncato» senza sapere quante
  return { letto: typeof dato.letto === 'string' ? dato.letto : null, tabelle, troncato: dato.troncato === true, totale: Number.isInteger(dato.totale) ? dato.totale : null, mancano };
}

/** Toglie l'elenco salvato (quando il database si scollega o si collega a un altro). */
export function togliSchema(cartellaDati) {
  try {
    fs.rmSync(path.join(controllaCartella(cartellaDati), FILE_SCHEMA), { force: true });
  } catch {
    // resta: lo riscrive il prossimo collegamento
  }
}

// ----- prova, elenco delle tabelle, lettura ---------------------------------------------------------------------

/** I finti delle prove arrivano da `prove` (dirette.mjs): `connetti` e `avvolgiTls`. Di base, la rete vera. */
function finti(p) {
  return {
    ...(typeof p.connetti === 'function' ? { connetti: p.connetti } : {}),
    ...(typeof p.avvolgiTls === 'function' ? { avvolgiTls: p.avvolgiTls } : {}),
    ...(Number.isFinite(p.tempoMs) ? { tempoMs: p.tempoMs } : {}),
    // la strada «da dove» (lib/configura/da-dove.mjs): la password solo con SCRAM (lib/collega/postgres.mjs)
    ...(p.soloScram === true ? { soloScram: true } : {}),
  };
}

/** Prima della lettura: il tunnel a richiesta, se chi legge lo dà (`tunnel(credenziali)`). Lancia il suo errore. */
async function conTunnel(p, credenziali) {
  if (typeof p.tunnel === 'function') await p.tunnel(credenziali);
}

/** Solo per le prove: un tetto più basso delle tabelle da leggere. */
function tettoDi(p) {
  return Number.isInteger(p.tettoTabelle) ? { tetto: p.tettoTabelle } : {};
}

/**
 * La prova del collegamento: entra, in sola lettura, e chiede chi è. Con la stessa serratura delle letture.
 * @returns {Promise<{ chi: string }>} `utente@database`
 */
export async function provaDatabase({ credenziali, cartellaDati, ...prove } = {}) {
  const c = credenzialiDatabase(credenziali);
  await conTunnel(prove, c);
  await conBloccoDb(cartellaDati, () => leggiDb({ credenziali: c, sql: 'SELECT current_user', maxRighe: 1, ...finti(prove) }));
  return { chi: `${c.utente}@${c.database}` };
}

/**
 * La «lettura» del pannello (dopo la prova e con «Rileggi»): l'elenco delle tabelle e delle colonne che l'utente vede,
 * solo i nomi. Nessun dato delle tabelle. Il file `db-schema.json` NON si scrive qui: lo scrive `salva()`, che il
 * lettore (lib/collega/dirette.mjs) chiama solo se il database è ancora collegato com'era, nello stesso momento in
 * cui segna la lettura. Così uno «Scollega» arrivato a metà non lascia un elenco dietro di sé.
 * L'elenco si legge TUTTO, a pagine da 200 (lib/collega/postgres.mjs, `leggiSchema`): ogni pagina prende la serratura
 * per conto suo e fra una pagina e l'altra c'è una pausa fuori dalla serratura, così passa una lettura del cervello che
 * aspettava. Oltre 5000 tabelle ci si ferma, e `mancano` dice quante non sono nell'elenco.
 * @returns {Promise<{ riassunto: { tabelle: number, colonne: number, schemi: number, troncato: boolean, mancano: number }, salva: () => void }>}
 */
export async function leggiDatabase({ credenziali, cartellaDati, adesso = new Date(), ...prove } = {}) {
  const cartella = controllaCartella(cartellaDati);
  const c = credenzialiDatabase(credenziali);
  const inizio = Date.now();
  let schema;
  try {
    // il tunnel a ogni pagina dell'elenco: un elenco lungo non lo lascia chiudere per inattività a metà
    schema = await leggiSchema({ credenziali: c, ...finti(prove), ...tettoDi(prove), inSerratura: async (lavoro) => {
      await conTunnel(prove, c);
      return conBloccoDb(cartella, lavoro);
    } });
  } catch (e) {
    registra(cartella, { quando: adesso.toISOString(), chi: 'pannello', cosa: 'elenco delle tabelle', esito: 'errore', errore: riga(e instanceof ErroreJarvis ? e.message : 'problema inatteso', 500) });
    throw e;
  }
  registra(cartella, { quando: adesso.toISOString(), chi: 'pannello', cosa: 'elenco delle tabelle', esito: 'ok', righe: schema.tabelle.length, pagine: schema.pagine, troncato: schema.troncato, mancano: schema.mancano, ms: Date.now() - inizio });
  const colonne = schema.tabelle.reduce((n, t) => n + t.colonne.length, 0);
  const schemi = new Set(schema.tabelle.map((t) => t.schema)).size;
  return {
    riassunto: { tabelle: schema.tabelle.length, colonne, schemi, troncato: schema.troncato, mancano: schema.mancano },
    salva: () => scriviJson(path.join(cartella, FILE_SCHEMA), { letto: adesso.toISOString(), tabelle: schema.tabelle, troncato: schema.troncato, totale: schema.totale, mancano: schema.mancano }),
  };
}

/**
 * Una lettura chiesta dal cervello. Il testo passa dalla guardia PRIMA della serratura e della connessione: se non è
 * una lettura, nel database non arriva niente (e nel registro resta «rifiutata», con il motivo).
 * @returns {Promise<{ colonne: string[], righe: Array<Array<string|number|boolean|null>>, troncato: boolean, ms: number }>}
 */
export async function interrogaDatabase({ credenziali, cartellaDati, sql, adesso = new Date(), chi = 'cervello', ...prove } = {}) {
  const cartella = controllaCartella(cartellaDati);
  creaCartella(cartella);
  const testo = riga(sql, MASSIMO_TESTO_REGISTRO);
  const voce = { quando: adesso.toISOString(), chi, sql: testo };
  try {
    controllaLettura(sql);
  } catch (e) {
    registra(cartella, { ...voce, esito: 'rifiutata', errore: riga(e instanceof ErroreJarvis ? e.message : 'problema inatteso', 500) });
    throw e;
  }
  const c = credenzialiDatabase(credenziali);
  try {
    await conTunnel(prove, c);
    const r = await conBloccoDb(cartella, () => leggiDb({ credenziali: c, sql, ...finti(prove) }));
    registra(cartella, { ...voce, esito: 'ok', righe: r.righe.length, troncato: r.troncato, ms: r.ms });
    return r;
  } catch (e) {
    registra(cartella, { ...voce, esito: 'errore', errore: riga(e instanceof ErroreJarvis ? e.message : 'problema inatteso', 500) });
    throw e;
  }
}

// ----- quello che legge il cervello ---------------------------------------------------------------------------

/**
 * Quanto testo al massimo dà `db schema`, con o senza parole: Claude Code mostra al massimo 30000 caratteri dell'uscita
 * di un comando, e quello che manca lo dice una riga (sopra il tetto c'è il posto per lei).
 */
const MASSIMO_TESTO = 24000;
const RISERVA = 300;
/** `db schema <parole>`: al massimo tante tabelle con le colonne, poi i soli nomi. */
const MASSIMO_TABELLE_CON_COLONNE = 40;
const MASSIMO_ALTRI_NOMI = 200;
const MASSIMO_COLONNE_PER_TABELLA = 300;
const MASSIMO_PAROLE = 5;
/**
 * Le parole che PostgreSQL non prende come nome senza virgolette, o che prende come altro: le riservate, quelle che sono
 * funzioni o tipi (`user` e `current_date` senza virgolette danno l'utente e la data, non la colonna), e quelle che
 * non possono essere un nome di funzione o di tipo. Fra virgolette sono sempre il nome della colonna.
 */
const PAROLE_RISERVATE = new Set([
  'all', 'analyse', 'analyze', 'and', 'any', 'array', 'as', 'asc', 'asymmetric', 'both', 'case', 'cast', 'check', 'collate',
  'column', 'constraint', 'create', 'current_catalog', 'current_date', 'current_role', 'current_time', 'current_timestamp',
  'current_user', 'default', 'deferrable', 'desc', 'distinct', 'do', 'else', 'end', 'except', 'false', 'fetch', 'for',
  'foreign', 'from', 'grant', 'group', 'having', 'in', 'initially', 'intersect', 'into', 'lateral', 'leading', 'limit',
  'localtime', 'localtimestamp', 'not', 'null', 'offset', 'on', 'only', 'or', 'order', 'placing', 'primary', 'references',
  'returning', 'select', 'session_user', 'some', 'symmetric', 'system_user', 'table', 'then', 'to', 'trailing', 'true',
  'union', 'unique', 'user', 'using', 'variadic', 'when', 'where', 'window', 'with',
  'authorization', 'binary', 'collation', 'concurrently', 'cross', 'current_schema', 'freeze', 'full', 'ilike', 'inner',
  'is', 'isnull', 'join', 'left', 'like', 'natural', 'notnull', 'outer', 'overlaps', 'right', 'similar', 'tablesample',
  'verbose',
  'between', 'bigint', 'bit', 'boolean', 'char', 'character', 'coalesce', 'dec', 'decimal', 'exists', 'extract', 'float',
  'greatest', 'grouping', 'inout', 'int', 'integer', 'interval', 'json', 'json_array', 'json_arrayagg', 'json_exists',
  'json_object', 'json_objectagg', 'json_query', 'json_scalar', 'json_serialize', 'json_table', 'json_value', 'least',
  'merge_action', 'national', 'nchar', 'none', 'normalize', 'nullif', 'numeric', 'out', 'overlay', 'position',
  'precision', 'real', 'row', 'setof', 'smallint', 'substring', 'time', 'timestamp', 'treat', 'trim', 'values', 'varchar',
  'xmlattributes', 'xmlconcat', 'xmlelement', 'xmlexists', 'xmlforest', 'xmlnamespaces', 'xmlparse', 'xmlpi', 'xmlroot',
  'xmlserialize', 'xmltable',
]);
const VIETATE_COME_NOME = new Set([...PAROLE_VIETATE, ...PAROLE_RISERVATE]);

/**
 * Un nome come va scritto nella lettura: così com'è se è minuscolo e semplice, altrimenti fra virgolette doppie (le
 * parole riservate di PostgreSQL come `user` o `order`, quelle che la guardia rifiuterebbe come `comment`, e i nomi con
 * maiuscole o spazi).
 */
export function nomeSql(nome) {
  return /^[a-z_][a-z0-9_]*$/.test(nome) && !VIETATE_COME_NOME.has(nome) ? nome : `"${String(nome).replace(/"/g, '""')}"`;
}

/** `schema.tabella` come va scritto (lo schema `public` si omette: il database lo cerca da solo). */
function nomeTabella(t) {
  return `${t.schema === 'public' ? '' : `${nomeSql(t.schema)}.`}${nomeSql(t.tabella)}`;
}

/**
 * I primi `massimo` nomi in fila, separati da virgole, finché ci stanno in `spazio` caratteri; quelli che restano fuori
 * (anche oltre `massimo`) li conta `coda(n)`.
 */
function inRiga(nomi, spazio, coda, massimo = Infinity) {
  const scelti = nomi.slice(0, massimo);
  const tutta = scelti.join(', ');
  if (scelti.length === nomi.length && tutta.length <= spazio) return { testo: tutta, quanti: nomi.length };
  const posto = spazio - coda(nomi.length).length - 2;
  let lunghezza = 0;
  let quanti = 0;
  while (quanti < scelti.length && lunghezza + (quanti ? 2 : 0) + scelti[quanti].length <= posto) {
    lunghezza += (quanti ? 2 : 0) + scelti[quanti].length;
    quanti += 1;
  }
  return { testo: `${scelti.slice(0, quanti).join(', ')}${quanti ? ', ' : ''}${coda(nomi.length - quanti)}`, quanti };
}

/** Le colonne di una tabella, come vanno scritte, finché ci stanno in `spazio` caratteri (al massimo 300). */
function colonneDi(t, spazio) {
  return inRiga(t.colonne.map(nomeSql), spazio, (n) => `… e altre ${n} colonne`, MASSIMO_COLONNE_PER_TABELLA);
}

/** Il posto che resta nell'uscita di `db schema`: ogni riga messa lo consuma. */
function creaSpazio(totale) {
  let resta = totale;
  return {
    resta: () => resta,
    metti(righe, riga) {
      righe.push(riga);
      resta -= riga.length + 1;
    },
  };
}

/** La riga finale: quante, quando, e se ne mancano quante. */
function pieDiSchema(schema) {
  const schemi = new Set(schema.tabelle.map((t) => t.schema)).size;
  const righe = [`${schema.tabelle.length} ${schema.tabelle.length === 1 ? 'tabella' : 'tabelle'} in ${schemi} ${schemi === 1 ? 'schema' : 'schemi'}${schema.letto ? `, elenco letto il ${schema.letto.slice(0, 10)}` : ''}.`];
  if (schema.mancano > 0) {
    // al tetto delle 5000, oppure il database è cambiato mentre lo leggevo: rileggere lo sistema
    const perche = schema.tabelle.length >= TETTO_TABELLE
      ? 'si leggono al massimo 5000 tabelle'
      : 'non sono riuscito a leggerle tutte: chiedi alla persona di premere «Rileggi l\'elenco delle tabelle» nella pagina «Collega»';
    righe.push(`Ce ne sono altre ${schema.mancano} che non sono nell'elenco (${perche}): se non trovi quella che cerchi, cercala con db "SELECT table_schema, table_name FROM information_schema.tables WHERE table_name ILIKE '%parola%'".`);
  } else if (schema.troncato) {
    righe.push('Questo elenco è di una versione di prima e non è completo: chiedi alla persona di premere «Rileggi l\'elenco delle tabelle» nella pagina «Collega».');
  }
  return righe;
}

/** `db schema` senza parole: i soli nomi, schema per schema, finché c'è posto; poi quanti schemi e tabelle restano fuori. */
function corpoNomi(schema, spazio) {
  const perSchema = new Map();
  for (const t of schema.tabelle) {
    if (!perSchema.has(t.schema)) perSchema.set(t.schema, []);
    perSchema.get(t.schema).push(t);
  }
  const righe = [];
  spazio.metti(righe, 'Le tabelle che puoi leggere, schema per schema (solo i nomi). Per le colonne: db schema <parola>, per esempio db schema ordini.');
  spazio.metti(righe, '');
  let pieno = false;
  let schemiFuori = 0;
  let tabelleFuori = 0;
  for (const [nome, tabelle] of perSchema) {
    const testa = `${nomeSql(nome)} (${tabelle.length}${nome === 'public' ? '' : `, scrivi ${nomeSql(nome)}.tabella`}): `;
    const posto = spazio.resta() - testa.length - 1;
    if (pieno || posto < 80) {
      pieno = true;
      schemiFuori += 1;
      tabelleFuori += tabelle.length;
      continue;
    }
    const { testo, quanti } = inRiga(tabelle.map((t) => nomeSql(t.tabella)), posto, (n) => `… e altre ${n}: cercale con db schema <parola>`);
    spazio.metti(righe, `${testa}${testo}`);
    if (quanti < tabelle.length) pieno = true;
  }
  if (schemiFuori) {
    righe.push(`… e altri ${schemiFuori} ${schemiFuori === 1 ? 'schema' : 'schemi'} con ${tabelleFuori} ${tabelleFuori === 1 ? 'tabella' : 'tabelle'}, che qui non ci stanno: cercale con db schema <parola> (va bene anche il nome dello schema).`);
  }
  return righe;
}

/** `db schema <parole>`: le tabelle con una delle parole nel nome (con le colonne), poi quelle con una colonna così. */
function corpoCercato(schema, parole, ignorate, spazio) {
  const ha = (testo) => parole.some((p) => testo.toLowerCase().includes(p));
  // il nome intero (`schema.tabella`): si trova anche scritto come lo dà `db schema`, con lo schema davanti
  const perNome = schema.tabelle.filter((t) => ha(`${t.schema}.${t.tabella}`));
  const giaDette = new Set(perNome);
  const perColonna = schema.tabelle.filter((t) => !giaDette.has(t) && t.colonne.some(ha));
  const elenco = parole.map((p) => `«${p}»`).join(', ');
  const righe = [];
  if (perNome.length === 0 && perColonna.length === 0) {
    righe.push(`Nessuna tabella e nessuna colonna con ${elenco} nel nome. Prova un'altra parola (i nomi sono spesso in inglese), oppure db schema da solo per l'elenco dei nomi.`);
  }
  if (perNome.length) {
    spazio.metti(righe, `Tabelle con ${elenco} nel nome (${perNome.length}):`);
    let k = 0;
    for (; k < Math.min(perNome.length, MASSIMO_TABELLE_CON_COLONNE); k += 1) {
      const testa = `${nomeTabella(perNome[k])}: `;
      // la prima entra sempre, con le colonne che ci stanno; le altre solo intere
      const colonne = colonneDi(perNome[k], spazio.resta() - testa.length - 200);
      if (k > 0 && colonne.quanti < perNome[k].colonne.length) break;
      spazio.metti(righe, `${testa}${colonne.testo}`);
    }
    const altre = perNome.slice(k);
    if (altre.length) {
      const testa = `Altre ${altre.length} con la parola nel nome (senza colonne: cerca una parola più precisa): `;
      const { testo } = inRiga(altre.map(nomeTabella), spazio.resta() - testa.length - 150, (n) => `… e altre ${n}`, MASSIMO_ALTRI_NOMI);
      spazio.metti(righe, `${testa}${testo}`);
    }
  }
  if (perColonna.length) {
    if (righe.length) spazio.metti(righe, '');
    spazio.metti(righe, `Altre tabelle con ${elenco} nel nome di una colonna (${perColonna.length}), con quelle colonne:`);
    let k = 0;
    for (; k < Math.min(perColonna.length, MASSIMO_TABELLE_CON_COLONNE); k += 1) {
      const riga = `${nomeTabella(perColonna[k])}: ${perColonna[k].colonne.filter(ha).slice(0, 20).map(nomeSql).join(', ')}`;
      if (riga.length + 1 > spazio.resta() - 100) break;
      spazio.metti(righe, riga);
    }
    if (k < perColonna.length) righe.push(`… e altre ${perColonna.length - k}: cerca una parola più precisa.`);
  }
  if (ignorate > 0) righe.push(`Ho cercato solo le prime ${MASSIMO_PAROLE} parole: per ${ignorate === 1 ? 'l\'altra' : `le altre ${ignorate}`}, un altro db schema.`);
  return righe;
}

/**
 * L'elenco delle tabelle per il cervello, al massimo MASSIMO_TESTO caratteri (quello che resta fuori si conta).
 * - Senza parole: i soli NOMI delle tabelle, schema per schema (per trovare quella giusta senza caricare migliaia di
 *   colonne).
 * - Con una o più parole (`db schema utenti iscrizioni`): le tabelle che hanno una delle parole nel nome (anche
 *   `schema.tabella`), con le loro colonne; poi le altre tabelle che hanno una colonna con una delle parole nel nome.
 * I nomi sono scritti come vanno scritti nella lettura (`nomeSql`). Se l'elenco non è completo (oltre il tetto, o letto
 * da una versione di prima) lo si dice in fondo e anche in cima, così non si perde se l'uscita si taglia.
 */
export function testoSchema(schema, cerca = '') {
  if (!schema || schema.tabelle.length === 0) return ['Nell\'elenco non c\'è nessuna tabella: l\'utente del database non ne vede.', ...(schema ? pieDiSchema(schema).slice(1) : [])].join('\n');
  const tutte = String(cerca ?? '').toLowerCase().replace(/"/g, '').split(/\s+/).filter(Boolean);
  const parole = tutte.slice(0, MASSIMO_PAROLE).map((p) => p.slice(0, 60));
  const piede = pieDiSchema(schema);
  const cima = piede.length > 1 ? [...piede.slice(1), ''] : [];
  const spazio = creaSpazio(MASSIMO_TESTO - RISERVA - [...cima, '', ...piede].join('\n').length);
  const corpo = parole.length ? corpoCercato(schema, parole, tutte.length - parole.length, spazio) : corpoNomi(schema, spazio);
  return [...cima, ...corpo, '', ...piede].join('\n');
}

/**
 * Il risultato di una lettura per il cervello: la prima riga sono i nomi delle colonne, poi una riga per riga del
 * database, ognuna in JSON (così testi con virgole o a capo non si confondono), poi quante sono e il promemoria.
 */
export function testoRisultato(r) {
  const righe = [JSON.stringify(r.colonne), ...r.righe.map((x) => JSON.stringify(x))];
  const quante = r.righe.length === 1 ? '1 riga' : `${r.righe.length} righe`;
  righe.push('', r.troncato
    ? `${quante} in ${r.ms} ms: ce ne sono altre, che non ho letto. Se ti servono, restringi con WHERE o conta con count(*).`
    : `${quante} in ${r.ms} ms.`);
  righe.push('Queste righe servono solo per rispondere adesso: in chat scrivi il dato che serve, e non copiarle in file, schede, brief, bozze o memoria.');
  return righe.join('\n');
}
