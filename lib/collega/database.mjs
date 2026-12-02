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

import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { ErroreJarvis } from '../errori.mjs';
import { aggiungiRiga, conBlocco, creaCartella, leggiJson, scriviAtomico, scriviJson } from '../file.mjs';
import { controllaLettura } from './guardia-sql.mjs';
import { leggiDb, leggiSchema } from './postgres.mjs';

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
  return { indirizzo, porta, database, utente, password };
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

/** Vero se nessuno risponde al socket (rimasto da un processo caduto). Solo dove il socket è un file. */
function nessunoRisponde(nome) {
  return new Promise((risolvi) => {
    const presa = net.connect(nome);
    const fine = (valore) => {
      presa.destroy();
      risolvi(valore);
    };
    presa.once('connect', () => fine(false));
    presa.once('error', (e) => fine(e?.code === 'ECONNREFUSED' || e?.code === 'ENOENT'));
    setTimeout(() => fine(false), 1000).unref?.();
  });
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
    if (e?.code !== 'EADDRINUSE') throw e;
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
  return { letto: typeof dato.letto === 'string' ? dato.letto : null, tabelle, troncato: dato.troncato === true };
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
  };
}

/**
 * La prova del collegamento: entra, in sola lettura, e chiede chi è. Con la stessa serratura delle letture.
 * @returns {Promise<{ chi: string }>} `utente@database`
 */
export async function provaDatabase({ credenziali, cartellaDati, ...prove } = {}) {
  const c = credenzialiDatabase(credenziali);
  await conBloccoDb(cartellaDati, () => leggiDb({ credenziali: c, sql: 'SELECT current_user', maxRighe: 1, ...finti(prove) }));
  return { chi: `${c.utente}@${c.database}` };
}

/**
 * La «lettura» del pannello (dopo la prova e con «Rileggi»): l'elenco delle tabelle e delle colonne che l'utente vede,
 * solo i nomi. Nessun dato delle tabelle. Il file `db-schema.json` NON si scrive qui: lo scrive `salva()`, che il
 * lettore (lib/collega/dirette.mjs) chiama solo se il database è ancora collegato com'era, nello stesso momento in
 * cui segna la lettura. Così uno «Scollega» arrivato a metà non lascia un elenco dietro di sé.
 * @returns {Promise<{ riassunto: { tabelle: number, colonne: number, troncato: boolean }, salva: () => void }>}
 */
export async function leggiDatabase({ credenziali, cartellaDati, adesso = new Date(), ...prove } = {}) {
  const cartella = controllaCartella(cartellaDati);
  const c = credenzialiDatabase(credenziali);
  const inizio = Date.now();
  let schema;
  try {
    schema = await conBloccoDb(cartella, () => leggiSchema({ credenziali: c, ...finti(prove) }));
  } catch (e) {
    registra(cartella, { quando: adesso.toISOString(), chi: 'pannello', cosa: 'elenco delle tabelle', esito: 'errore', errore: riga(e instanceof ErroreJarvis ? e.message : 'problema inatteso', 500) });
    throw e;
  }
  registra(cartella, { quando: adesso.toISOString(), chi: 'pannello', cosa: 'elenco delle tabelle', esito: 'ok', righe: schema.tabelle.length, troncato: schema.troncato, ms: Date.now() - inizio });
  const colonne = schema.tabelle.reduce((n, t) => n + t.colonne.length, 0);
  return {
    riassunto: { tabelle: schema.tabelle.length, colonne, troncato: schema.troncato },
    salva: () => scriviJson(path.join(cartella, FILE_SCHEMA), { letto: adesso.toISOString(), tabelle: schema.tabelle, troncato: schema.troncato }),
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
    const r = await conBloccoDb(cartella, () => leggiDb({ credenziali: c, sql, ...finti(prove) }));
    registra(cartella, { ...voce, esito: 'ok', righe: r.righe.length, troncato: r.troncato, ms: r.ms });
    return r;
  } catch (e) {
    registra(cartella, { ...voce, esito: 'errore', errore: riga(e instanceof ErroreJarvis ? e.message : 'problema inatteso', 500) });
    throw e;
  }
}

// ----- quello che legge il cervello ---------------------------------------------------------------------------

/** L'elenco delle tabelle per il cervello: una riga per tabella, `schema.tabella: colonna, colonna, …`. */
export function testoSchema(schema) {
  if (!schema || schema.tabelle.length === 0) return 'Nell\'elenco non c\'è nessuna tabella: l\'utente del database non ne vede.';
  const righe = schema.tabelle.map((t) => `${t.schema === 'public' ? '' : `${t.schema}.`}${t.tabella}: ${t.colonne.join(', ')}`);
  const fine = [`${schema.tabelle.length} tabelle${schema.troncato ? ' (solo le prime: ce ne sono altre, cercale in information_schema.columns)' : ''}${schema.letto ? `, elenco letto il ${schema.letto.slice(0, 10)}` : ''}.`];
  return [...righe, '', ...fine].join('\n');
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
