// Prove del database PostgreSQL in sola lettura: la guardia del testo (lib/collega/guardia-sql.mjs) e il client del
// protocollo (lib/collega/postgres.mjs).
//
// Nessuna prova si collega a un database vero. Il «database» è un server finto su 127.0.0.1, porta scelta dal sistema
// (prove/finti/postgres-finto.mjs); la connessione si passa con `connetti`, che va sempre lì qualunque indirizzo sia
// scritto. Utenti, database, tabelle e dati sono INVENTATI.

import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import util from 'node:util';
import { controllaLettura, paroleSql } from '../lib/collega/guardia-sql.mjs';
import { FRASI, SQL_SCHEMA, leggiDb, leggiSchema, preambolo, provaDb, rispostaMd5, scramClientFinale, scramPrimoMessaggio, scramVerificaFinale } from '../lib/collega/postgres.mjs';
import { ErroreJarvis } from '../lib/errori.mjs';
import { DATABASE, PASSWORD, UTENTE, avviaPostgresFinto, avvolgiTlsDiProva } from './finti/postgres-finto.mjs';

const CREDENZIALI = Object.freeze({ indirizzo: '127.0.0.1', porta: 5432, database: DATABASE, utente: UTENTE, password: PASSWORD });

/** Un server finto, chiuso alla fine della prova. */
async function finto(t, opzioni = {}) {
  const f = await avviaPostgresFinto(opzioni);
  t.after(() => f.chiudi());
  return f;
}

/** Una lettura contro il server finto, con le credenziali di prova (cambiabili). */
function leggi(f, sql, extra = {}) {
  const { credenziali = {}, ...resto } = extra;
  return leggiDb({ credenziali: { ...CREDENZIALI, ...credenziali }, sql, connetti: f.connetti, tempoMs: 5000, ...resto });
}

/** Aspetta un rifiuto con un ErroreJarvis e lo restituisce. */
async function rifiuto(promessa) {
  let preso = null;
  try {
    await promessa;
  } catch (e) {
    preso = e;
  }
  assert.ok(preso, 'doveva rifiutare');
  assert.ok(preso instanceof ErroreJarvis, `un ErroreJarvis, non ${preso?.name}: ${preso?.message}`);
  return preso;
}

/** Niente segreti in nessuna forma dell'errore (messaggio, pila, JSON, ispezione). */
function senzaSegreti(e, ...segreti) {
  const forme = [e.message, String(e.stack), JSON.stringify(e), util.inspect(e)];
  for (const s of segreti) for (const f of forme) assert.ok(!f.includes(s), `«${s}» non deve comparire: ${f}`);
}

const tipi = (voce) => voce.messaggi.map((m) => m.tipo);

// ----- la guardia: cosa non passa ---------------------------------------------------------------------------------

const RIFIUTATI = [
  ['INSERT INTO t VALUES (1)', /solo letture/],
  ['UPDATE t SET a = 1', /solo letture/],
  ['DELETE FROM t', /solo letture/],
  ['DROP TABLE t', /solo letture/],
  ['SELECT 1; SELECT 2', /Una sola istruzione/],
  ['SELECT 1;;', /Una sola istruzione/],
  ['SELECT 1; -- x\nDELETE FROM t', /Una sola istruzione/],
  ['/* SELECT */ DELETE FROM t', /solo letture/],
  ['SELECT 1 /* ; */ ; DROP TABLE t', /Una sola istruzione/],
  ['SELECT 1 /* esterno /* interno */ ancora */ ; DELETE FROM t', /Una sola istruzione/],
  ['SELECT 1 /* esterno /* interno */ ; DELETE FROM t', /commento \/\* che non si chiude/],
  ['SELECT $$a$$; DELETE FROM t', /Una sola istruzione/],
  ['SELECT $x$ a $x$; DELETE FROM t', /Una sola istruzione/],
  // un nome può contenere $: «a$$» è un nome, non l'inizio di un testo
  ['SELECT a$$; DELETE FROM t; $$ $$', /Una sola istruzione/],
  // nei testi normali la barra rovesciata è una lettera: il testo finisce al secondo apice
  ['SELECT \'a\\\' ; DELETE FROM t --\'', /Una sola istruzione/],
  // E'…' continuato su un\'altra riga resta con le barre: il testo finisce dopo «\' '», poi c'è codice
  ['SELECT E\'a\'\n\'\\\' \'x; DELETE FROM t --\'', /Una sola istruzione/],
  ['SELECT 1e\'\\\' \'; DELETE FROM t --\'', /Una sola istruzione/],
  ['WITH x AS (DELETE FROM t RETURNING *) SELECT * FROM x', /scrive o cambia qualcosa \(«delete»\)/],
  ['WITH x AS (INSERT INTO t VALUES (1)) SELECT 1', /«insert»/],
  ['SELECT * INTO nuova FROM t', /«into»/],
  ['SELECT * FROM t FOR UPDATE', /bloccare delle righe/],
  ['SELECT * FROM t FOR SHARE', /bloccare delle righe/],
  ['SELECT * FROM t FOR NO KEY UPDATE', /bloccare delle righe/],
  ['SELECT * FROM t for /* nascosto */ key share', /bloccare delle righe/],
  ['SELECT set_config(\'transaction_read_only\',\'off\',false)', /«set_config»/],
  ['SELECT pg_sleep(60)', /«pg_sleep»/],
  ['SELECT pg_sleep_for(\'1 minute\')', /«pg_sleep_for»/],
  ['SELECT "pg_catalog".pg_terminate_backend(1)', /«pg_catalog\.pg_terminate_backend»/],
  ['SELECT pg_catalog."pg_sleep" (1)', /«pg_catalog\.pg_sleep»/],
  ['SELECT pg_sleep /* x */ (1)', /«pg_sleep»/],
  ['SELECT * FROM PG_SLEEP(1)', /«pg_sleep»/],
  ['SELECT nextval(\'ordini_id_seq\')', /«nextval»/],
  ['SELECT lo_import(\'/tmp/x\')', /«lo_import»/],
  ['SELECT pg_read_file(\'postgresql.conf\')', /«pg_read_file»/],
  ['SELECT pg_advisory_lock(1)', /«pg_advisory_lock»/],
  ['SELECT * FROM dblink(\'x\', \'y\') AS t(a int)', /«dblink»/],
  ['SELECT query_to_xml(\'select 1\', true, true, \'\')', /«query_to_xml»/],
  ['SELECT pg_notify(\'canale\', \'x\')', /«pg_notify»/],
  // le funzioni che parlano con l'esterno o scrivono anche in sola lettura: ogni parte del nome si controlla
  ['SELECT * FROM aws_s3.query_export_to_s3(\'SELECT 1\', aws_commons.create_s3_uri(\'b\', \'k\', \'r\'))', /«aws_s3\.query_export_to_s3»/],
  ['SELECT "aws_s3"."query_export_to_s3"(1)', /«aws_s3\.query_export_to_s3»/],
  ['SELECT aws_s3 . /* x */ query_export_to_s3 (1)', /«aws_s3\.query_export_to_s3»/],
  ['SELECT query_export_to_s3(\'SELECT 1\', \'x\')', /«query_export_to_s3»/],
  ['SELECT aws_lambda.invoke(\'f\', \'{}\')', /«aws_lambda\.invoke»/],
  ['SELECT http_post(\'u\', \'x\', \'t\')', /«http_post»/],
  ['SELECT pg_background_launch(\'x\')', /«pg_background_launch»/],
  ['SELECT pg_stat_statements_reset()', /«pg_stat_statements_reset»/],
  ['SELECT pg_stat_monitor_reset()', /«pg_stat_monitor_reset»/],
  // una funzione chiamata come una colonna: `(x).http` e `s.http` chiamano http(…)
  ['SELECT (\'(GET,https://x.invalid/,{},,)\'::http_request).http', /«\.http»/],
  ['SELECT s.http FROM (SELECT \'(GET,https://x.invalid/,{},,)\'::http_request) AS s', /«\.http»/],
  ['SELECT s."HTTP", s . /* x */ "http" FROM s', /«\.http»/],
  ['SELECT brin_summarize_new_values(\'i\')', /«brin_summarize_new_values»/],
  ['SELECT gin_clean_pending_list(\'i\')', /«gin_clean_pending_list»/],
  ['SELECT pg_prewarm(\'t\')', /«pg_prewarm»/],
  ['SELECT cron.schedule(\'x\', \'y\')', /«cron\.schedule»/],
  ['SELECT estensione.funzione(1)', /funzione di un'estensione \(«estensione\.funzione»\)/],
  ['SELECT * FROM t FETCH ALL FROM c', /«fetch»/],
  // una parola vietata usata come nome di colonna: il messaggio dice come scriverla
  ['SELECT comment FROM t', /\(«comment»\): non la mando\. Se è il nome di una colonna o di una tabella, scrivilo fra virgolette doppie \("comment"\) e riprova\./],
  ['SELECT U&\'d\\0061t\\+000061\'', /U&/],
  ['SELECT U&"x"', /U&/],
  ['SELECT \'aperto', /apici/],
  ['SELECT "aperto', /virgolette/],
  ['SELECT $$aperto', /non si chiude/],
  ['SELECT /* aperto', /commento/],
  ['SELECT * FROM t WHERE id = $1', /\$1/],
  ['', /Scrivi la lettura/],
  ['   \n  ', /Scrivi la lettura/],
  ['-- solo un commento', /Scrivi la lettura/],
  ['EXPLAIN ANALYZE DELETE FROM t', /solo letture/],
  ['SHOW search_path', /solo letture/],
  ['VALUES (1)', /solo letture/],
  ['TABLE t', /solo letture/],
  ['(SELECT 1)', /solo letture/],
  [`SELECT 1${String.fromCharCode(0)}`, /carattere di controllo/],
  [`SELECT 1 ${' '.repeat(20000)}`, /troppo lunga/],
];

test('la guardia rifiuta scritture, istruzioni in più, funzioni pericolose e testi rotti, con il motivo in italiano', () => {
  for (const [sql, motivo] of RIFIUTATI) {
    assert.throws(() => controllaLettura(sql), (e) => {
      assert.ok(e instanceof ErroreJarvis, `${JSON.stringify(sql)}: un ErroreJarvis`);
      assert.equal(e.http, 400);
      assert.match(e.message, motivo, JSON.stringify(sql));
      return true;
    }, JSON.stringify(sql));
  }
  assert.throws(() => controllaLettura(undefined), /Scrivi la lettura/);
});

test('un testo rifiutato non apre nessuna connessione: il database finto non vede niente', async (t) => {
  const f = await finto(t);
  for (const [sql, motivo] of RIFIUTATI) {
    const e = await rifiuto(leggi(f, sql));
    assert.match(e.message, motivo, JSON.stringify(sql));
  }
  assert.equal(f.chiamate(), 0, 'nessuna connessione chiesta');
  assert.equal(f.registro.length, 0, 'nessuna connessione arrivata');
});

// ----- la guardia: cosa passa -------------------------------------------------------------------------------------

test('la guardia lascia passare le letture, e quello che sta fra apici, $$ o virgolette è un dato', () => {
  const passano = [
    ['SELECT * FROM persone', 'SELECT * FROM persone'],
    ['  SELECT 1;  ', 'SELECT 1'],
    ['SELECT 1; -- fine', 'SELECT 1'],
    ['select 1 -- nota in fondo', 'select 1'],
    ['WITH x AS (SELECT 1 AS n) SELECT n FROM x;', 'WITH x AS (SELECT 1 AS n) SELECT n FROM x'],
    ['WITH RECURSIVE r(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM r WHERE n < 3) SELECT n FROM r', null],
    ['select \'delete me\' as nota', null],
    ['SELECT "update", "drop table x; --" FROM t', null],
    ['SELECT $$a; DELETE FROM t$$ AS testo', null],
    ['SELECT $tag$ ; DROP TABLE t $tag$', null],
    ['SELECT \'it\'\'s; delete\' AS x', null],
    ['SELECT E\'a\\\'b; delete\' AS x', null],
    ['SELECT \'a\'\n\'; delete\' AS testo_continuato', null],
    ['SELECT * FROM t WHERE nome LIKE \'C:\\%\'', null],
    ['SELECT /* nota */ 1', null],
    ['-- prima una nota\nSELECT 1', null],
    // i commenti uno dentro l'altro: tutto quello che segue «1» è commento
    ['SELECT 1 /* /* */ ; DELETE FROM t */', 'SELECT 1'],
    ['SELECT substring(nome FROM 1 FOR 3), updated_at, offset_x FROM persone', null],
    ['SELECT count(*) FROM t WHERE stato IN (\'a\', \'b\') AND x::text <> \'\'', null],
    ['SELECT pg_size_pretty(pg_database_size(current_database()))', null],
    ['SELECT città, "Prezzo €" FROM listino', null],
    // FETCH FIRST / NEXT è il LIMIT dello standard
    ['SELECT * FROM t ORDER BY id FETCH FIRST 5 ROWS ONLY', null],
    ['SELECT * FROM t OFFSET 5 ROWS FETCH NEXT 5 ROWS ONLY', null],
    ['SELECT "comment", "close" FROM t', null],
    // con lo schema davanti: solo quelli di base
    ['SELECT pg_catalog.lower(nome), public.mia_funzione(1) FROM negozio.public.persone', null],
    // nomi che somigliano a funzioni vietate, ma non lo sono
    ['WITH http_log(a) AS (SELECT 1) SELECT t.http_status, a FROM http_log, t', null],
  ];
  for (const [sql, atteso] of passano) assert.equal(controllaLettura(sql), atteso ?? sql.trim(), JSON.stringify(sql));
});

test('il lettore di parole segue le regole di PostgreSQL (testi, nomi, commenti, numeri)', () => {
  const parole = paroleSql('SELECT "A""b", e\'x\\\'y\', $q$ ; $q$, 12, a$b /* c /* d */ */ -- e\n;');
  assert.deepEqual(parole.map((p) => [p.tipo, p.valore]), [
    ['parola', 'select'], ['nome', 'A"b'], ['segno', ','], ['testo', '\'x\\\'y\''], ['segno', ','], ['testo', ' ; '], ['segno', ','],
    ['numero', '12'], ['segno', ','], ['parola', 'a$b'], ['segno', ';'],
  ]);
});

// ----- ogni lettura -----------------------------------------------------------------------------------------------

test('ogni lettura: transazione READ ONLY con i tempi massimi prima di Parse, ROLLBACK e Terminate alla fine', async (t) => {
  const f = await finto(t);
  const r = await leggi(f, 'SELECT * FROM persone;');
  assert.equal(r.troncato, false);
  assert.equal(f.registro.length, 1);
  const voce = f.registro[0];
  const ordine = tipi(voce);
  assert.deepEqual(ordine, ['tls', 'partenza', 'p', 'p', 'Q', 'P', 'B', 'D', 'E', 'S', 'Q', 'X']);
  const [inizio, fine] = voce.messaggi.filter((m) => m.tipo === 'Q');
  assert.equal(inizio.testo, 'BEGIN TRANSACTION READ ONLY; SET LOCAL statement_timeout = \'10s\'; SET LOCAL lock_timeout = \'2s\'; SET LOCAL idle_in_transaction_session_timeout = \'20s\'');
  assert.equal(inizio.testo, preambolo(10));
  assert.equal(fine.testo, 'ROLLBACK');
  assert.ok(ordine.indexOf('Q') < ordine.indexOf('P'), 'il preambolo prima di Parse');
  // il testo mandato è quello della guardia (senza il ; finale), e l'Execute chiede una riga in più del massimo
  assert.equal(voce.messaggi.find((m) => m.tipo === 'P').testo, 'SELECT * FROM persone');
  assert.equal(voce.messaggi.find((m) => m.tipo === 'E').righe, 201);
  assert.equal(voce.messaggi.find((m) => m.tipo === 'partenza').parametri.application_name, 'assistente-sola-lettura');

  // il tempo massimo segue «secondi»
  await leggi(f, 'SELECT 1', { secondi: 3 });
  assert.match(f.registro[1].messaggi.find((m) => m.tipo === 'Q').testo, /statement_timeout = '3s'.*idle_in_transaction_session_timeout = '6s'/);

  // anche dopo un errore del database: ROLLBACK e Terminate
  const e = await rifiuto(leggi(f, 'SELECT * FROM manca'));
  assert.match(e.message, /tabella o una colonna che il database non conosce \(«relation "manca" does not exist»\)/);
  assert.deepEqual(tipi(f.registro[2]).slice(-2), ['Q', 'X']);
  assert.equal(f.registro[2].messaggi.at(-2).testo, 'ROLLBACK');
});

test('i valori tornano nel loro tipo: numeri, vero/falso, null, testo; i dati binari no', async (t) => {
  const f = await finto(t);
  const r = await leggi(f, 'SELECT * FROM persone');
  assert.deepEqual(r.colonne, ['id', 'nome', 'eta', 'attivo', 'saldo', 'grande', 'foto', 'nota', 'peso']);
  assert.deepEqual(r.righe, [
    [1, 'Anna', 34, true, '12.50', '9007199254740993', '[dati binari]', null, 61.5],
    [2, 'Bruno', 41, false, 7.5, 42, '[dati binari]', 'cliente da marzo', 'NaN'],
    [3, 'Carla', 29, true, 0, -7, null, '', 70],
  ]);
  assert.equal(typeof r.ms, 'number');
});

// ----- righe e misure ---------------------------------------------------------------------------------------------

test('al massimo 200 righe: da una tabella di 1000 tornano le prime 200 con troncato', async (t) => {
  const f = await finto(t);
  const r = await leggi(f, 'SELECT n FROM tante');
  assert.equal(r.righe.length, 200);
  assert.equal(r.troncato, true);
  assert.deepEqual(r.righe.slice(0, 2), [[1], [2]]);
  assert.deepEqual(r.righe.at(-1), [200]);
  assert.equal(f.registro[0].messaggi.find((m) => m.tipo === 'E').righe, 201, 'il server ne manda al massimo 201');

  const poche = await leggi(f, 'SELECT n FROM tante', { maxRighe: 5 });
  assert.equal(poche.righe.length, 5);
  assert.equal(poche.troncato, true);

  const e = await rifiuto(leggi(f, 'SELECT n FROM tante', { maxRighe: 1000 }));
  assert.match(e.message, /da 1 a 200/);
  assert.equal(f.registro.length, 2, 'la richiesta fuori misura non si collega');
});

test('celle oltre 2000 caratteri tagliate, circa 1 MB in tutto, e una riga assurda rifiutata subito', async (t) => {
  const f = await finto(t);
  const larga = await leggi(f, 'SELECT testo, numero FROM larga');
  assert.equal(larga.righe[0][0], `${'x'.repeat(2000)}…`);
  assert.equal(larga.righe[0][1], `${'1'.repeat(2000)}…`);

  const pesante = await leggi(f, 'SELECT a, b, c FROM pesante');
  assert.equal(pesante.troncato, true);
  assert.ok(pesante.righe.length > 100 && pesante.righe.length < 200, `${pesante.righe.length} righe`);
  const misura = pesante.righe.flat().reduce((n, v) => n + v.length, 0);
  assert.ok(misura <= 1024 * 1024 + 6000, `${misura} caratteri`);

  const inizio = Date.now();
  const e = await rifiuto(leggi(f, 'SELECT * FROM enorme'));
  assert.equal(e.message, FRASI.TROPPO_GRANDE);
  assert.ok(Date.now() - inizio < 3000, 'si ferma subito, senza aspettare i 100 MB');
});

// ----- tempo scaduto ----------------------------------------------------------------------------------------------

test('una lettura che non finisce: CancelRequest con pid e segreto giusti, poi la frase del tempo scaduto', async (t) => {
  const f = await finto(t);
  const inizio = Date.now();
  const e = await rifiuto(leggi(f, 'SELECT * FROM lenta', { scadenzaMs: 300 }));
  assert.equal(e.message, FRASI.tempoScaduto(10));
  assert.equal(e.http, 504);
  assert.ok(Date.now() - inizio < 5000);
  const annullo = f.registro.find((v) => v.messaggi[0]?.tipo === 'annulla');
  assert.ok(annullo, 'la richiesta di annullare è arrivata');
  assert.equal(annullo.messaggi[0].giusto, true, 'con pid e segreto della connessione');
  assert.equal(f.registro.length, 2);

  // il tempo massimo scaduto dalla parte del database (57014) dice la stessa cosa, con i secondi chiesti
  const e2 = await rifiuto(leggi(f, 'SELECT * FROM scade', { secondi: 3 }));
  assert.equal(e2.message, FRASI.tempoScaduto(3));
});

// ----- una alla volta ---------------------------------------------------------------------------------------------

test('le letture vanno una alla volta: mai due connessioni insieme', async (t) => {
  const f = await finto(t);
  const giri = await Promise.allSettled([
    leggi(f, 'SELECT * FROM persone'),
    leggi(f, 'SELECT n FROM tante'),
    leggi(f, 'SELECT * FROM manca'),
    provaDb({ credenziali: CREDENZIALI, connetti: f.connetti }),
    leggi(f, 'SELECT 1'),
  ]);
  assert.deepEqual(giri.map((g) => g.status), ['fulfilled', 'fulfilled', 'rejected', 'fulfilled', 'fulfilled']);
  assert.equal(f.registro.length, 5);
  assert.equal(f.massimoInsieme(), 1);
});

// ----- la password non esce mai -----------------------------------------------------------------------------------

test('la password non esce mai: né dagli errori, né dal testo del server, né da quello che si restituisce', async (t) => {
  const f = await finto(t);
  const sbagliata = 'password-sbagliata-di-prova';
  const e1 = await rifiuto(leggi(f, 'SELECT 1', { credenziali: { password: sbagliata } }));
  assert.equal(e1.message, FRASI.PASSWORD_SBAGLIATA);
  senzaSegreti(e1, sbagliata, PASSWORD, UTENTE, '127.0.0.1');

  // il server scrive la password nel suo messaggio: si toglie
  const e2 = await rifiuto(leggi(f, 'SELECT * FROM segreta'));
  assert.match(e2.message, /relation "segreta" does not exist \(la password era …\)/);
  senzaSegreti(e2, PASSWORD);

  // una cella che contiene la password: si toglie anche lì
  const r = await leggi(f, 'SELECT valore FROM eco_password');
  assert.deepEqual(r.righe, [['prima … dopo']]);
  const tutto = JSON.stringify([r, await leggi(f, 'SELECT * FROM persone'), await provaDb({ credenziali: CREDENZIALI, connetti: f.connetti })]);
  assert.ok(!tutto.includes(PASSWORD));

  // MD5 sbagliata
  const m = await finto(t, { auth: 'md5' });
  const e3 = await rifiuto(leggi(m, 'SELECT 1', { credenziali: { password: sbagliata } }));
  assert.equal(e3.message, FRASI.PASSWORD_SBAGLIATA);
  senzaSegreti(e3, sbagliata);

  // il server finto non tiene la password nel registro (e quindi neanche le prove la stampano)
  assert.ok(!JSON.stringify([f.registro, m.registro]).includes(PASSWORD));
});

test('gli errori del database diventano frasi con il passo da fare, senza indirizzo, utente o nome del database', async (t) => {
  const f = await finto(t);
  const casi = [
    [{ credenziali: { utente: 'escluso' } }, 'SELECT 1', FRASI.NON_AMMESSO, ['127.0.0.1', 'escluso', DATABASE]],
    [{ credenziali: { utente: 'pieno' } }, 'SELECT 1', FRASI.TROPPE_CONNESSIONI, ['pieno']],
    [{ credenziali: { database: 'magazzino' } }, 'SELECT 1', FRASI.DATABASE_SCONOSCIUTO, ['magazzino']],
    [{}, 'SELECT * FROM vietata', FRASI.PERMESSO, []],
    [{}, 'SELECT scrivi(1)', FRASI.SOLA_LETTURA, []],
  ];
  for (const [extra, sql, frase, assenti] of casi) {
    const e = await rifiuto(leggi(f, sql, extra));
    assert.equal(e.message, frase, sql);
    senzaSegreti(e, PASSWORD, ...assenti);
  }
  const sintassi = await rifiuto(leggi(f, 'SELECT * FORM persone'));
  assert.match(sintassi.message, /non è scritta bene \(«syntax error at or near "persone"»\)/);
  const altro = await rifiuto(leggi(f, 'SELECT 1 / 0 AS dividi_per_zero'));
  assert.match(altro.message, /errore \(codice 22012\)/);

  const vecchio = await finto(t, { testiVecchi: true });
  const e = await rifiuto(leggi(vecchio, 'SELECT 1'));
  assert.equal(e.message, FRASI.TESTI_VECCHI);
  assert.ok(!tipi(vecchio.registro[0]).includes('P'), 'nessuna lettura parte');
});

// ----- tunnel chiuso ----------------------------------------------------------------------------------------------

test('tunnel chiuso o muto: la frase del tunnel, senza indirizzo, porta o utente', async (t) => {
  // una porta appena liberata: nessuno ascolta
  const libera = net.createServer();
  await new Promise((risolvi) => libera.listen(0, '127.0.0.1', risolvi));
  const porta = libera.address().port;
  await new Promise((risolvi) => libera.close(risolvi));
  const e = await rifiuto(leggiDb({ credenziali: { ...CREDENZIALI, porta }, sql: 'SELECT 1', tempoMs: 5000 }));
  assert.equal(e.message, FRASI.NON_RISPONDE);
  senzaSegreti(e, '127.0.0.1', String(porta), UTENTE, PASSWORD);

  // un tunnel aperto che non risponde: dopo tempoMs, la stessa frase
  const muto = net.createServer((s) => s.on('error', () => {}));
  const aperti = new Set();
  muto.on('connection', (s) => aperti.add(s));
  await new Promise((risolvi) => muto.listen(0, '127.0.0.1', risolvi));
  t.after(() => new Promise((risolvi) => {
    for (const s of aperti) s.destroy();
    muto.close(risolvi);
  }));
  const e2 = await rifiuto(leggiDb({ credenziali: { ...CREDENZIALI, porta: muto.address().port }, sql: 'SELECT 1', tempoMs: 300 }));
  assert.equal(e2.message, FRASI.NON_RISPONDE);
  assert.equal(e2.http, 504);
});

test('credenziali incomplete: si dice cosa manca, senza collegarsi', async (t) => {
  const f = await finto(t);
  const casi = [
    [{ indirizzo: '' }, /indirizzo del database/],
    [{ indirizzo: 'https://db.negozio.example' }, /senza https/],
    [{ porta: 70000 }, /porta del database/],
    [{ porta: 'abc' }, /porta del database/],
    [{ database: ' ' }, /nome del database/],
    [{ utente: '' }, /utente del database/],
  ];
  for (const [cambio, motivo] of casi) {
    const e = await rifiuto(leggi(f, 'SELECT 1', { credenziali: cambio }));
    assert.match(e.message, motivo);
  }
  assert.equal(f.chiamate(), 0);
});

// ----- accesso ----------------------------------------------------------------------------------------------------

test('SCRAM-SHA-256: il vettore dell\'RFC 7677', () => {
  const nonce = 'rOprNGfwEbeRWgbNEkqO';
  const { primo, primoNudo } = scramPrimoMessaggio(nonce, 'user');
  assert.equal(primo, 'n,,n=user,r=rOprNGfwEbeRWgbNEkqO');
  const primoServer = 'r=rOprNGfwEbeRWgbNEkqO%hvYDpWUa2RaTCAfuxFIlj)hNlF$k0,s=W22ZaJ0SNY7soEsUEjb6gQ==,i=4096';
  const { finale, firmaServer } = scramClientFinale({ password: 'pencil', nonceClient: nonce, primoNudo, primoServer });
  assert.equal(finale, 'c=biws,r=rOprNGfwEbeRWgbNEkqO%hvYDpWUa2RaTCAfuxFIlj)hNlF$k0,p=dHzbZapWIk4jUhN+Ute9ytag9zjfMHgsqmmiz7AndVQ=');
  assert.equal(scramVerificaFinale('v=6rriTRBi23WpRR/wtup+mMhUZUn/dB5nLTJRsjl95G4=', firmaServer), true);
  // una firma diversa, un errore del server o niente firma: no
  assert.equal(scramVerificaFinale('v=7rriTRBi23WpRR/wtup+mMhUZUn/dB5nLTJRsjl95G4=', firmaServer), false);
  assert.equal(scramVerificaFinale('e=invalid-proof', firmaServer), false);
  assert.equal(scramVerificaFinale('', firmaServer), false);
  // un server che non riprende il nonce del client, o con iterazioni assurde, non va avanti
  assert.throws(() => scramClientFinale({ password: 'pencil', nonceClient: nonce, primoNudo, primoServer: 'r=altro,s=W22ZaJ0SNY7soEsUEjb6gQ==,i=4096' }), ErroreJarvis);
  assert.throws(() => scramClientFinale({ password: 'pencil', nonceClient: nonce, primoNudo, primoServer: `r=${nonce}x,s=W22ZaJ0SNY7soEsUEjb6gQ==,i=99999999` }), ErroreJarvis);
  // MD5 come lo calcola PostgreSQL
  assert.match(rispostaMd5('lettore', 'x', Buffer.from([1, 2, 3, 4])), /^md5[0-9a-f]{32}$/);
});

test('accesso: SCRAM (anche con una password non ASCII), MD5, senza password, e una firma del server sbagliata', async (t) => {
  const scram = await finto(t, { password: 'pàrola segreta €' });
  const r = await leggi(scram, 'SELECT 1', { credenziali: { password: 'pàrola segreta €' } });
  assert.deepEqual(r.righe, [[1]]);

  const md5 = await finto(t, { auth: 'md5' });
  assert.deepEqual((await leggi(md5, 'SELECT 1')).righe, [[1]]);

  const nessuna = await finto(t, { auth: 'nessuna' });
  assert.deepEqual((await leggi(nessuna, 'SELECT 1', { credenziali: { password: '' } })).righe, [[1]]);

  const falso = await finto(t, { firmaSbagliata: true });
  const e = await rifiuto(leggi(falso, 'SELECT 1'));
  assert.equal(e.message, FRASI.FIRMA_SBAGLIATA);
  assert.ok(!tipi(falso.registro[0]).includes('Q'), 'nessuna lettura parte');

  // un server che salta la firma e dice subito «entrato»: non basta
  const senzaFirma = await finto(t, { saltaFirma: true });
  const e1 = await rifiuto(leggi(senzaFirma, 'SELECT 1'));
  assert.equal(e1.message, FRASI.FIRMA_SBAGLIATA);
  assert.ok(!tipi(senzaFirma.registro[0]).includes('Q'), 'nessuna lettura parte');

  const vuota = await rifiuto(leggi(scram, 'SELECT 1', { credenziali: { password: '' } }));
  assert.equal(vuota.message, FRASI.SENZA_PASSWORD);
});

test('password in chiaro: no verso un altro computer senza TLS; sì verso questo computer o con TLS verificato', async (t) => {
  const chiaro = await finto(t, { auth: 'chiaro' });
  const e = await rifiuto(leggi(chiaro, 'SELECT 1', { credenziali: { indirizzo: 'db.negozio.example' } }));
  assert.equal(e.message, FRASI.CHIARO_NO);
  assert.ok(!tipi(chiaro.registro[0]).includes('p'), 'la password non è partita');

  assert.deepEqual((await leggi(chiaro, 'SELECT 1')).righe, [[1]]);
  assert.deepEqual((await leggi(chiaro, 'SELECT 1', { credenziali: { indirizzo: 'localhost' } })).righe, [[1]]);

  // TLS (con chiave condivisa, nelle prove): verificato → in chiaro va bene anche verso un altro computer
  const cifrato = await finto(t, { auth: 'chiaro', ssl: true });
  const r = await leggi(cifrato, 'SELECT 1', { credenziali: { indirizzo: 'db.negozio.example' }, avvolgiTls: avvolgiTlsDiProva });
  assert.deepEqual(r.righe, [[1]]);
  assert.equal(cifrato.registro[0].messaggi[0].tipo, 'tls');

  // TLS con un certificato che non si verifica: in chiaro no
  const nonVerificato = (opzioni) => {
    const s = avvolgiTlsDiProva(opzioni);
    s.once('secureConnect', () => {
      s.authorized = false;
    });
    return s;
  };
  const e2 = await rifiuto(leggi(cifrato, 'SELECT 1', { credenziali: { indirizzo: 'db.negozio.example' }, avvolgiTls: nonVerificato }));
  assert.equal(e2.message, FRASI.CHIARO_NO);

  // e SCRAM su TLS non verificato va bene: la password non parte, e il server deve dimostrare di conoscerla
  const scramTls = await finto(t, { ssl: true });
  const r2 = await leggi(scramTls, 'SELECT 1', { credenziali: { indirizzo: 'db.negozio.example' }, avvolgiTls: nonVerificato });
  assert.deepEqual(r2.righe, [[1]]);
});

// ----- schema -----------------------------------------------------------------------------------------------------

test('lo schema: solo i nomi di tabelle e colonne, con le stesse difese di ogni lettura', async (t) => {
  const f = await finto(t);
  const prova = await provaDb({ credenziali: CREDENZIALI, connetti: f.connetti });
  assert.equal(prova.chi, `${UTENTE}@${DATABASE}`);
  assert.equal(prova.troncato, false);
  assert.deepEqual(prova.tabelle, [
    { schema: 'public', tabella: 'persone', colonne: ['id', 'nome', 'eta', 'attivo', 'saldo', 'grande', 'foto', 'nota', 'peso'] },
    { schema: 'public', tabella: 'tante', colonne: ['n'] },
    { schema: 'vendite', tabella: 'ordini', colonne: ['id', 'totale', 'nome, con virgola'] },
  ]);
  for (const tabella of prova.tabelle) {
    assert.deepEqual(Object.keys(tabella), ['schema', 'tabella', 'colonne']);
    assert.ok(tabella.colonne.every((c) => typeof c === 'string'));
  }
  const voce = f.registro[0];
  assert.equal(voce.messaggi.find((m) => m.tipo === 'P').testo, SQL_SCHEMA);
  assert.equal(voce.messaggi.find((m) => m.tipo === 'Q').testo, preambolo(10));
  assert.equal(voce.messaggi.at(-2).testo, 'ROLLBACK');
  assert.equal(controllaLettura(SQL_SCHEMA), SQL_SCHEMA, 'la lettura dello schema passa dalla guardia');

  const molte = await finto(t, { molteTabelle: true });
  const s = await leggiSchema({ credenziali: CREDENZIALI, connetti: molte.connetti });
  assert.equal(s.tabelle.length, 200);
  assert.equal(s.troncato, true);
});
