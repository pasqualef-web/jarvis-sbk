// La guardia delle letture SQL: decide se un testo si può mandare al database, PRIMA di aprire qualsiasi connessione.
//
// Passa solo una lettura: una sola istruzione, che comincia con SELECT o WITH, senza comandi che scrivono o cambiano
// qualcosa e senza le funzioni che toccano il server (fermare processi, dormire, leggere file, cambiare impostazioni).
// È la prima difesa, non l'unica: la lettura gira comunque dentro una transazione READ ONLY, con un tempo massimo,
// e alla fine si fa sempre ROLLBACK (vedi lib/collega/postgres.mjs).
//
// Il testo si legge con un vero lettore di parole (tokenizer) che segue le regole di PostgreSQL, non con espressioni
// regolari sul testo intero: i commenti (`--` e `/* */`, anche uno dentro l'altro) contano come spazi, e quello che
// sta fra apici, fra $$ o fra virgolette è un dato, non un comando. Così `SELECT 'delete'` passa, e
// `SELECT 1 /* ; */ ; DROP TABLE t` no.
//
// Il lettore dà per scontato `standard_conforming_strings = on` (la barra rovesciata nei testi fra apici normali è
// una lettera come le altre): il client lo chiede al database e si ferma se il database non lo conferma.

import { ErroreJarvis } from '../errori.mjs';

/** Quanti caratteri al massimo può avere una lettura. */
export const MASSIMO_CARATTERI = 20000;

/** Le parole che non possono comparire fuori dai testi: scrivono, cambiano qualcosa o aprono un'altra istruzione. */
export const PAROLE_VIETATE = Object.freeze([
  'insert', 'update', 'delete', 'merge', 'into', 'drop', 'create', 'alter', 'truncate', 'grant', 'revoke', 'copy', 'call',
  'do', 'execute', 'prepare', 'deallocate', 'listen', 'notify', 'unlisten', 'lock', 'vacuum', 'analyze', 'analyse',
  'cluster', 'reindex', 'refresh', 'set', 'reset', 'discard', 'returning', 'comment', 'security', 'begin', 'commit',
  'rollback', 'savepoint', 'release', 'checkpoint', 'load', 'import', 'declare', 'fetch', 'move', 'close',
]);
const VIETATE = new Set(PAROLE_VIETATE);

/** Dopo FOR, queste parole chiedono di bloccare le righe (FOR UPDATE, FOR SHARE, FOR NO KEY UPDATE, FOR KEY SHARE). */
const BLOCCO_RIGHE = new Set(['update', 'share', 'no', 'key']);

/**
 * Le funzioni che non si chiamano: cambiano impostazioni, fermano o tengono fermo il server, leggono file del server,
 * scrivono (sequenze, oggetti grandi, notifiche, statistiche, indici), aprono connessioni verso fuori (altri database,
 * indirizzi web, S3, Lambda, lavori in sottofondo) o eseguono altro SQL scritto come testo. Si controlla ogni parte
 * del nome: `aws_s3.query_export_to_s3(…)` si ferma sia per `aws_s3` sia per `query_export_to_s3`.
 */
const FUNZIONI_VIETATE = [
  /^set_config$/, /^pg_terminate_backend$/, /^pg_cancel_backend$/, /^pg_reload_conf$/, /^pg_rotate_logfile/,
  /^pg_(try_)?advisory/, /^pg_sleep/, /^pg_read_(binary_)?file/, /^pg_ls_/, /^pg_stat_file$/, /^pg_file_/, /^pg_logdir_/,
  /^lo_/, /^lo(read|write)$/, /^dblink/, /^(query|cursor|table|database|schema)_to_xml/, /^query_to_json/,
  /^ts_(stat|rewrite)$/, /^nextval$/, /^setval$/, /^pg_switch_/, /^pg_create_/, /^pg_drop_/, /^pg_copy_/, /^pg_.*backup/,
  /^pg_promote$/, /^pg_logical_/, /^pg_replication_/, /^pg_notify$/, /^txid_current/, /^pg_current_xact_id/, /^aws_/,
  /^binary_upgrade_/, /^pg_import_system_collations$/, /^pg_stat_.*reset/, /^pg_wal_replay_/, /^pg_xlog_replay_/, /^pg_log_/,
  /^pg_restore_/, /^pg_clear_/, /^pg_prewarm/, /^pg_background/, /^brin_.*summarize/, /^gin_clean_pending_list$/,
  /^http(_(get|post|put|patch|delete|head|set_curlopt|reset_curlopt))?$/, /^invoke$/, /^query_export_to_s3$/,
  /^table_import_from_s3$/, /^pglogical/, /^cron$/, /^(un)?schedule(_in_database)?$/, /^alter_job$/,
];

/**
 * In PostgreSQL una funzione con un solo argomento di tipo composto si chiama anche come una colonna, senza parentesi:
 * `(x::http_request).http` e `s.http` chiamano `http(…)`, cioè una richiesta web. Questi nomi non passano nemmeno
 * dopo un punto. (Gli altri dell'elenco hanno argomenti semplici, che questa scrittura non accetta.)
 */
const NOMI_DOPO_PUNTO_VIETATI = new Set(['http']);

/**
 * Una funzione scritta con lo schema davanti (`schema.funzione(…)`) si chiama solo dagli schemi di sempre: quelli
 * delle estensioni (che possono parlare con l'esterno) restano fuori anche se il nome della funzione non è nell'elenco.
 */
const SCHEMI_AMMESSI = new Set(['pg_catalog', 'public', 'information_schema']);

/** FETCH FIRST / FETCH NEXT sono il modo standard di dire LIMIT: lì FETCH non apre un cursore. */
const DOPO_FETCH = new Set(['first', 'next']);

const SPAZI = ' \t\n\r\f';
// eslint-disable-next-line no-control-regex
const CONTROLLO = /[\x00-\x08\x0b\x0e-\x1f\x7f]/;

const inizioNome = (c) => (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || c === '_' || (c !== undefined && c.charCodeAt(0) >= 0x80);
const cifra = (c) => c >= '0' && c <= '9';
const restoNome = (c) => inizioNome(c) || cifra(c) || c === '$';
const restoEtichetta = (c) => inizioNome(c) || cifra(c);

function no(frase) {
  return new ErroreJarvis(frase, { http: 400 });
}

/** Una parola della lettura dentro un messaggio: corta e su una riga. */
function citata(parola) {
  const t = String(parola).replace(/\s+/g, ' ').trim();
  return t.length > 40 ? `${t.slice(0, 40)}…` : t;
}

/**
 * Dopo l'apice che chiude un testo: se fra questo e il prossimo apice ci sono solo spazi e commenti `--`, con almeno
 * un a capo, PostgreSQL considera il testo CONTINUATO (nello stesso modo: con le barre rovesciate se era E'…').
 * Restituisce la posizione dell'apice che continua, oppure -1.
 */
function continuazione(sql, da) {
  let i = da;
  let aCapo = false;
  while (i < sql.length) {
    const c = sql[i];
    if (c === '\n' || c === '\r') {
      aCapo = true;
      i += 1;
    } else if (SPAZI.includes(c)) {
      i += 1;
    } else if (c === '-' && sql[i + 1] === '-') {
      while (i < sql.length && sql[i] !== '\n' && sql[i] !== '\r') i += 1;
    } else break;
  }
  return aCapo && sql[i] === '\'' ? i : -1;
}

/** Un testo fra apici che comincia in `da` (sull'apice). Con `barre` le barre rovesciate tolgono valore alla lettera dopo. */
function fineTesto(sql, da, barre) {
  let i = da + 1;
  for (;;) {
    if (i >= sql.length) throw no('Nella lettura c\'è un testo fra apici (\') che non si chiude: controlla gli apici.');
    const c = sql[i];
    if (barre && c === '\\') {
      i += 2;
    } else if (c === '\'') {
      if (sql[i + 1] === '\'') {
        i += 2;
        continue;
      }
      const ancora = continuazione(sql, i + 1);
      if (ancora < 0) return i + 1;
      i = ancora + 1;
    } else i += 1;
  }
}

/**
 * Le parole della lettura, come le legge PostgreSQL, senza spazi e commenti. Ogni parola ha `tipo`:
 * - `parola`: una parola nuda (comando o nome), in minuscolo;
 * - `nome`: un nome fra virgolette (`"…"`), così com'è scritto;
 * - `testo`: un testo fra apici (anche E'…', B'…', X'…', N'…') o fra $$;
 * - `numero`, e `segno` per ogni altro carattere (parentesi, punto, virgola, operatori, `;`).
 * `inizio` e `fine` sono le posizioni nel testo. Un testo, un nome o un commento che non si chiude è un errore.
 * @returns {{ tipo: string, valore: string, inizio: number, fine: number }[]}
 */
export function paroleSql(sql) {
  const parole = [];
  let i = 0;
  while (i < sql.length) {
    const c = sql[i];
    const dopo = sql[i + 1];
    if (SPAZI.includes(c)) {
      i += 1;
    } else if (c === '-' && dopo === '-') {
      while (i < sql.length && sql[i] !== '\n' && sql[i] !== '\r') i += 1;
    } else if (c === '/' && dopo === '*') {
      // i commenti /* */ possono stare uno dentro l'altro, come in PostgreSQL
      let profondita = 1;
      i += 2;
      while (profondita > 0) {
        if (i >= sql.length) throw no('Nella lettura c\'è un commento /* che non si chiude: chiudilo con */ oppure toglilo.');
        if (sql[i] === '/' && sql[i + 1] === '*') {
          profondita += 1;
          i += 2;
        } else if (sql[i] === '*' && sql[i + 1] === '/') {
          profondita -= 1;
          i += 2;
        } else i += 1;
      }
    } else if ((c === 'u' || c === 'U') && dopo === '&' && (sql[i + 2] === '\'' || sql[i + 2] === '"')) {
      throw no('Le scritture U&\'…\' e U&"…" non le accetto: scrivi il testo o il nome normale, senza U&.');
    } else if (c === '\'' || ((c === 'e' || c === 'E') && dopo === '\'') || ('bBxXnN'.includes(c) && dopo === '\'')) {
      const apice = c === '\'' ? i : i + 1;
      const fine = fineTesto(sql, apice, c === 'e' || c === 'E');
      parole.push({ tipo: 'testo', valore: sql.slice(apice, fine), inizio: i, fine });
      i = fine;
    } else if (c === '"') {
      let j = i + 1;
      let valore = '';
      for (;;) {
        if (j >= sql.length) throw no('Nella lettura c\'è un nome fra virgolette (") che non si chiude: controlla le virgolette.');
        if (sql[j] === '"') {
          if (sql[j + 1] === '"') {
            valore += '"';
            j += 2;
            continue;
          }
          break;
        }
        valore += sql[j];
        j += 1;
      }
      parole.push({ tipo: 'nome', valore, inizio: i, fine: j + 1 });
      i = j + 1;
    } else if (c === '$' && cifra(dopo)) {
      throw no('La lettura non può avere parametri come $1: scrivi il valore direttamente.');
    } else if (c === '$' && (dopo === '$' || inizioNome(dopo))) {
      let j = i + 1;
      while (j < sql.length && restoEtichetta(sql[j])) j += 1;
      if (sql[j] === '$') {
        const etichetta = sql.slice(i, j + 1);
        const chiusa = sql.indexOf(etichetta, j + 1);
        if (chiusa < 0) throw no(`Nella lettura c'è un testo fra ${citata(etichetta)} che non si chiude: controlla i segni $.`);
        parole.push({ tipo: 'testo', valore: sql.slice(j + 1, chiusa), inizio: i, fine: chiusa + etichetta.length });
        i = chiusa + etichetta.length;
      } else {
        parole.push({ tipo: 'segno', valore: '$', inizio: i, fine: i + 1 });
        i += 1;
      }
    } else if (cifra(c)) {
      let j = i;
      while (j < sql.length && cifra(sql[j])) j += 1;
      parole.push({ tipo: 'numero', valore: sql.slice(i, j), inizio: i, fine: j });
      i = j;
    } else if (inizioNome(c)) {
      let j = i;
      while (j < sql.length && restoNome(sql[j])) j += 1;
      parole.push({ tipo: 'parola', valore: sql.slice(i, j).toLowerCase(), inizio: i, fine: j });
      i = j;
    } else {
      parole.push({ tipo: 'segno', valore: c, inizio: i, fine: i + 1 });
      i += 1;
    }
  }
  return parole;
}

/**
 * Controlla che il testo sia una lettura e basta. Restituisce il testo da mandare (senza spazi ai lati e senza
 * l'eventuale `;` finale), oppure lancia un ErroreJarvis (400) con il motivo, in italiano.
 * @param {string} sql
 * @returns {string}
 */
export function controllaLettura(sql) {
  if (typeof sql !== 'string' || !sql.trim()) throw no('Scrivi la lettura da fare: una domanda in SQL che comincia con SELECT o WITH.');
  if (sql.length > MASSIMO_CARATTERI) throw no(`La lettura è troppo lunga (più di ${MASSIMO_CARATTERI.toLocaleString('it-IT')} caratteri): accorciala.`);
  if (CONTROLLO.test(sql)) throw no('Nella lettura c\'è un carattere di controllo invisibile: riscrivila a mano, senza incollare caratteri strani.');

  const parole = paroleSql(sql);
  if (parole.length === 0) throw no('Scrivi la lettura da fare: una domanda in SQL che comincia con SELECT o WITH.');
  const prima = parole[0];
  if (prima.tipo !== 'parola' || (prima.valore !== 'select' && prima.valore !== 'with')) {
    throw no('Posso fare solo letture: la lettura deve cominciare con SELECT o WITH.');
  }
  // il punto e virgola solo in fondo: dopo, niente altro
  const ultima = parole[parole.length - 1];
  const finale = ultima.tipo === 'segno' && ultima.valore === ';' ? 1 : 0;
  const corpo = parole.slice(0, parole.length - finale);
  if (corpo.some((p) => p.tipo === 'segno' && p.valore === ';')) {
    throw no('Una sola istruzione per volta: togli il punto e virgola in mezzo e manda una lettura sola.');
  }

  for (let k = 0; k < corpo.length; k += 1) {
    const p = corpo[k];
    const seguente = corpo[k + 1];
    const fetchCome = p.valore === 'fetch' && seguente?.tipo === 'parola' && DOPO_FETCH.has(seguente.valore);
    if (p.tipo === 'parola' && VIETATE.has(p.valore) && !fetchCome) {
      throw no(`Nella lettura c'è un comando che scrive o cambia qualcosa («${citata(p.valore)}»): non la mando. Se è il nome di una colonna o di una tabella, scrivilo fra virgolette doppie ("${citata(p.valore)}") e riprova.`);
    }
    const precedente = corpo[k - 1];
    if ((p.tipo === 'parola' || p.tipo === 'nome') && precedente?.tipo === 'segno' && precedente.valore === '.' && NOMI_DOPO_PUNTO_VIETATI.has(p.valore.toLowerCase())) {
      throw no(`Nella lettura c'è «.${citata(p.valore.toLowerCase())}»: in PostgreSQL può chiamare una funzione che parla con l'esterno. Toglilo.`);
    }
    if (p.tipo === 'parola' && p.valore === 'for' && seguente?.tipo === 'parola' && BLOCCO_RIGHE.has(seguente.valore)) {
      throw no(`La lettura chiede di bloccare delle righe («for ${citata(seguente.valore)}»): qui si legge soltanto, toglilo.`);
    }
    if ((p.tipo === 'parola' || p.tipo === 'nome') && seguente?.tipo === 'segno' && seguente.valore === '(') {
      // il nome intero, con lo schema davanti se c'è: `a.b.funzione(` dà [a, b, funzione]
      const parti = [p.valore.toLowerCase()];
      for (let j = k - 1; j >= 1 && corpo[j].tipo === 'segno' && corpo[j].valore === '.' && (corpo[j - 1].tipo === 'parola' || corpo[j - 1].tipo === 'nome'); j -= 2) {
        parti.unshift(corpo[j - 1].valore.toLowerCase());
      }
      const vietata = parti.find((parte) => FUNZIONI_VIETATE.some((r) => r.test(parte)));
      if (vietata) {
        throw no(`Nella lettura c'è una funzione che non uso («${citata(parti.join('.'))}»): può cambiare qualcosa, parlare con l'esterno o tenere fermo il database. Toglila.`);
      }
      if (parti.length > 1 && !SCHEMI_AMMESSI.has(parti[parti.length - 2])) {
        throw no(`Nella lettura c'è una funzione di un'estensione («${citata(parti.join('.'))}»): uso solo le funzioni di base di PostgreSQL. Toglila.`);
      }
    }
  }
  return sql.slice(0, corpo[corpo.length - 1].fine).trim();
}
