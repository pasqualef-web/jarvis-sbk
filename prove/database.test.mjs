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
import { FRASI, TETTO_TABELLE, improntaElenco, leggiDb, leggiSchema, preambolo, provaDb, rispostaMd5, scramClientFinale, scramPrimoMessaggio, scramVerificaFinale, sqlControlloSchema, sqlSchemaPagina } from '../lib/collega/postgres.mjs';
import { ErroreJarvis } from '../lib/errori.mjs';
import { DATABASE, PASSWORD, UTENTE, avviaPostgresFinto, avvolgiTlsDiProva, improntaTabella, tabelleGrandi } from './finti/postgres-finto.mjs';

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
  // 4 letture, e la prova: l'elenco (una pagina) e il conteggio
  assert.equal(f.registro.length, 6);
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
  assert.deepEqual([prova.totale, prova.mancano, prova.cambiato, prova.pagine], [3, 0, false, 1]);
  const voce = f.registro[0];
  assert.equal(voce.messaggi.find((m) => m.tipo === 'P').testo, sqlSchemaPagina(null));
  assert.equal(voce.messaggi.find((m) => m.tipo === 'Q').testo, preambolo(10));
  assert.equal(voce.messaggi.at(-2).testo, 'ROLLBACK');
  for (const sql of [sqlSchemaPagina(null), sqlSchemaPagina(['public', "l'ultima; DROP TABLE x"], 200), sqlSchemaPagina(['public', 'x'], 200, 400), sqlControlloSchema(0), sqlControlloSchema(5000)]) {
    assert.equal(controllaLettura(sql), sql, 'le letture dello schema passano dalla guardia');
  }

  // 250 tabelle: due pagine, tutte lette (la 0.1.8 si fermava a 200)
  const molte = await finto(t, { molteTabelle: true });
  const s = await leggiSchema({ credenziali: CREDENZIALI, connetti: molte.connetti });
  assert.deepEqual([s.tabelle.length, s.troncato, s.mancano, s.pagine], [250, false, 0, 2]);
});

test('lo schema di un database grande (640 tabelle in 3 schemi): tutte, a pagine da 200, una alla volta, ognuna con i suoi freni', async (t) => {
  const f = await finto(t, { tabelle: 640 });
  const s = await leggiSchema({ credenziali: CREDENZIALI, connetti: f.connetti });
  assert.equal(s.tabelle.length, 640);
  assert.deepEqual([s.troncato, s.cambiato, s.totale, s.mancano, s.pagine], [false, false, 640, 0, 4]);
  // nessuna tabella manca o torna due volte, e le ultime dell'alfabeto ci sono
  assert.deepEqual(s.tabelle.map((x) => `${x.schema}.${x.tabella}`), tabelleGrandi(640).map(([a, b]) => `${a}.${b}`));
  assert.deepEqual(s.tabelle.at(-1), { schema: 'public', tabella: 'sessioni_utente', colonne: ['id', 'utente_id', 'iniziata_il', 'Durata Secondi'] });
  // ogni pagina è una lettura intera: la sua connessione, READ ONLY con i tempi massimi, al massimo 200 righe, ROLLBACK;
  // alla fine una lettura in più controlla l'elenco: quante sono e l'impronta delle prime 640 (sempre: così nessun salto
  // resta nascosto)
  assert.equal(f.registro.length, 5);
  assert.equal(f.registro[4].messaggi.find((m) => m.tipo === 'P').testo, sqlControlloSchema(640));
  assert.equal(f.massimoInsieme(), 1);
  f.registro.slice(0, 4).forEach((v, k) => {
    assert.equal(v.messaggi.find((m) => m.tipo === 'Q').testo, preambolo(10));
    // ogni pagina comincia dopo l'ultima tabella della pagina prima (niente OFFSET)
    assert.equal(v.messaggi.find((m) => m.tipo === 'P').testo, sqlSchemaPagina(k ? tabelleGrandi(640)[k * 200 - 1].slice(0, 2) : null));
    assert.equal(v.messaggi.find((m) => m.tipo === 'E').righe, 201);
    assert.equal(v.messaggi.at(-2).testo, 'ROLLBACK');
  });
  // esattamente 600 tabelle: la terza pagina è piena, la quarta vuota chiude l'elenco
  const seicento = await finto(t, { tabelle: 600 });
  const s600 = await leggiSchema({ credenziali: CREDENZIALI, connetti: seicento.connetti });
  assert.deepEqual([s600.tabelle.length, s600.troncato, s600.pagine], [600, false, 4]);
});

test('lo schema oltre il tetto: si ferma, conta quante sono in tutto e dice quante mancano', async (t) => {
  const f = await finto(t, { tabelle: 640 });
  const s = await leggiSchema({ credenziali: CREDENZIALI, connetti: f.connetti, tetto: 450 });
  // le 450 lette sono proprio le prime 450 del database (l'impronta torna): le 190 dopo l'ultima letta sono quelle che mancano
  assert.deepEqual([s.tabelle.length, s.troncato, s.cambiato, s.totale, s.mancano], [450, true, false, 640, 190]);
  // tre pagine (200, 200, 50) e una lettura per il controllo delle prime 450
  assert.deepEqual(f.registro.map((v) => v.messaggi.find((m) => m.tipo === 'P').testo), [sqlSchemaPagina(null), sqlSchemaPagina(tabelleGrandi(640)[199].slice(0, 2)), sqlSchemaPagina(tabelleGrandi(640)[399].slice(0, 2), 50), sqlControlloSchema(450)]);
  // il tetto vero è 5000, e non si può alzare
  assert.equal(TETTO_TABELLE, 5000);
  await assert.rejects(leggiSchema({ credenziali: CREDENZIALI, connetti: f.connetti, tetto: 5001 }), /tetto/);
  // ogni pagina passa dalla serratura che le si dà: una per volta, con una pausa FUORI dalla serratura fra una e l'altra
  const giri = [];
  let uscita = 0;
  await leggiSchema({
    credenziali: CREDENZIALI, connetti: f.connetti, respiroMs: 120,
    inSerratura: async (lavoro) => { giri.push(uscita ? Date.now() - uscita : 'prima'); const r = await lavoro(); uscita = Date.now(); return r; },
  });
  assert.equal(giri.length, 5, '4 pagine e il conteggio');
  assert.equal(giri[0], 'prima');
  for (const ms of giri.slice(1)) assert.ok(ms >= 100, `fra una pagina e l'altra la serratura resta libera: ${ms} ms`);
});

test('lo schema a pagine: se a metà lettura se ne toglie una già letta e se ne aggiunge una prima del segnalibro, il numero torna ma l\'elenco risulta cambiato, e Rileggi lo sistema', async (t) => {
  // l'elenco cambia dopo la prima pagina: si toglie una tabella GIÀ letta e se ne aggiungono una prima e una dopo il
  // punto letto. Con OFFSET le pagine dopo scorrerebbero di uno e una tabella salterebbe senza dirlo; con il segnalibro
  // non scorre niente, ma quella aggiunta prima del punto letto non si vede, e il conteggio da solo (641 = 641) non lo
  // diceva: la 0.1.9 dava questo elenco per completo. L'impronta delle prime 641 non torna: «cambiato».
  let elenco = tabelleGrandi(640);
  let letture = 0;
  const f = await finto(t, {
    tabelle: () => {
      letture += 1;
      if (letture === 2) {
        elenco = elenco.filter(([s, n]) => !(s === 'contabilita' && n === 'conto_3'))
          .concat([['contabilita', 'conto_00x', 'id'], ['public', 'nuova_dopo', 'id']])
          .sort((a, b) => (a[0] === b[0] ? (a[1] < b[1] ? -1 : 1) : (a[0] < b[0] ? -1 : 1)));
      }
      return elenco;
    },
  });
  const s = await leggiSchema({ credenziali: CREDENZIALI, connetti: f.connetti, respiroMs: 0 });
  const nomi = new Set(s.tabelle.map((x) => `${x.schema}.${x.tabella}`));
  // tutte quelle che c'erano dall'inizio alla fine ci sono, una volta sola
  for (const [schema, tabella] of tabelleGrandi(640)) {
    if (schema === 'contabilita' && tabella === 'conto_3') continue;
    assert.ok(nomi.has(`${schema}.${tabella}`), `${schema}.${tabella} non deve mancare`);
  }
  assert.equal(nomi.size, s.tabelle.length, 'nessuna due volte');
  // quella tolta era già nella prima pagina; quella aggiunta dopo il punto letto entra, quella prima no
  assert.ok(nomi.has('contabilita.conto_3') && nomi.has('public.nuova_dopo') && !nomi.has('contabilita.conto_00x'));
  // il numero torna (641 lette, 641 nel database), ma l'elenco non è completo e lo dice
  assert.deepEqual([s.tabelle.length, s.totale, s.mancano, s.cambiato, s.troncato], [641, 641, 0, true, true]);
  // «Rileggi»: il database non cambia più, e l'elenco è quello giusto, completo
  const riletto = await leggiSchema({ credenziali: CREDENZIALI, connetti: f.connetti, respiroMs: 0 });
  assert.deepEqual(riletto.tabelle.map((x) => `${x.schema}.${x.tabella}`), elenco.map(([a, b]) => `${a}.${b}`));
  assert.deepEqual([riletto.tabelle.length, riletto.cambiato, riletto.troncato, riletto.mancano], [641, false, false, 0]);
});

test('lo schema a pagine: un nome con un carattere di controllo o con la password dentro, proprio in fondo a una pagina, non blocca e non fa saltare niente', async (t) => {
  // 450 tabelle in public, in ordine; in fondo alla prima pagina (la 200ª) un nome con dentro la password (il client la
  // copre con «…»: non è più il nome vero), in fondo alla seconda (la 400ª) uno con un carattere di controllo (la
  // guardia rifiuterebbe una lettura che lo contiene)
  const nomi = Array.from({ length: 450 }, (_, k) => `t${String(k).padStart(3, '0')}`);
  nomi[199] = `t199_${PASSWORD}`;
  nomi[399] = 't399_\x01';
  const elenco = nomi.map((n) => ['public', n, 'id']);
  const f = await finto(t, { tabelle: () => elenco });
  const s = await leggiSchema({ credenziali: CREDENZIALI, connetti: f.connetti, respiroMs: 0 });
  const letti = s.tabelle.map((x) => x.tabella);
  assert.equal(letti.length, 450, 'tutte, una volta sola');
  assert.equal(new Set(letti).size, 450);
  // la password resta coperta anche nell'elenco
  assert.ok(letti.includes('t199_…') && !letti.some((n) => n.includes(PASSWORD)));
  assert.ok(letti.includes('t399_\x01'));
  for (const k of [200, 201, 400, 401, 449]) assert.ok(letti.includes(`t${k}`), `t${k} non deve mancare`);
  assert.deepEqual([s.troncato, s.mancano, s.totale], [false, 0, 450]);
  // ogni pagina è passata dalla guardia e nessuna porta la password
  for (const v of f.registro) {
    const p = v.messaggi.find((m) => m.tipo === 'P').testo;
    assert.equal(controllaLettura(p), p);
    assert.ok(!p.includes(PASSWORD));
  }
});

test('lo schema a pagine: uno schema con la password nel nome e più di 200 tabelle (nessun segnalibro buono in una pagina intera) si legge lo stesso', async (t) => {
  const elenco = [
    ...Array.from({ length: 250 }, (_, k) => [`x_${PASSWORD}`, `t${String(k).padStart(3, '0')}`, 'id']),
    ...Array.from({ length: 100 }, (_, k) => ['public', `p${String(k).padStart(3, '0')}`, 'id']),
  ].sort((a, b) => (a[0] === b[0] ? (a[1] < b[1] ? -1 : 1) : (a[0] < b[0] ? -1 : 1)));
  const f = await finto(t, { tabelle: () => elenco });
  const s = await leggiSchema({ credenziali: CREDENZIALI, connetti: f.connetti, respiroMs: 0 });
  assert.deepEqual([s.tabelle.length, new Set(s.tabelle.map((x) => `${x.schema}.${x.tabella}`)).size, s.mancano, s.troncato], [350, 350, 0, false]);
  assert.ok(s.tabelle.some((x) => x.schema === 'x_…' && x.tabella === 't249'));
  // nessuna lettura porta la password, tutte passano dalla guardia; la pagina senza segnalibro va avanti con OFFSET
  const testi = f.registro.map((v) => v.messaggi.find((m) => m.tipo === 'P').testo);
  for (const p of testi) {
    assert.equal(controllaLettura(p), p);
    assert.ok(!p.includes(PASSWORD));
  }
  assert.ok(testi.some((p) => /\nOFFSET 200$/.test(p)), testi.join('\n---\n').slice(0, 600));
});

test('lo schema: se l\'elenco salta qualcosa (qui il database ne conta più di quante ne ha date), lo dice: mancano, mai in silenzio', async (t) => {
  const f = await finto(t, { conta: '5' });
  const s = await leggiSchema({ credenziali: CREDENZIALI, connetti: f.connetti, respiroMs: 0 });
  assert.deepEqual([s.tabelle.length, s.totale, s.mancano, s.troncato, s.cambiato], [3, 5, 2, true, false]);
});

test('lo schema oltre il tetto: se il conteggio o l\'impronta non sono un numero, niente elenco a metà senza dirlo', async (t) => {
  for (const [conta, impronta] of [[null, undefined], ['molte', undefined], ['-1', undefined], [undefined, null], [undefined, 'abc'], [undefined, '']]) {
    const f = await finto(t, { tabelle: 640, conta, impronta });
    await assert.rejects(leggiSchema({ credenziali: CREDENZIALI, connetti: f.connetti, tetto: 450, respiroMs: 0 }), (e) => {
      assert.equal(e.message, 'Non sono riuscito a contare le tabelle del database: riprova più tardi.');
      return true;
    }, `${conta} ${impronta}`);
  }
  // meno tabelle di quelle lette (se ne sono tolte mentre leggevo): l'elenco ne ha qualcuna che non c'è più, è cambiato
  const f = await finto(t, { tabelle: 640, conta: '300' });
  const s = await leggiSchema({ credenziali: CREDENZIALI, connetti: f.connetti, tetto: 450, respiroMs: 0 });
  assert.deepEqual([s.tabelle.length, s.totale, s.mancano, s.troncato, s.cambiato], [450, 300, 0, true, true]);
  // un'impronta diversa da quella delle tabelle lette: cambiato, anche se il numero torna
  const g = await finto(t, { tabelle: 640, impronta: '12345' });
  const d = await leggiSchema({ credenziali: CREDENZIALI, connetti: g.connetti, respiroMs: 0 });
  assert.deepEqual([d.tabelle.length, d.totale, d.mancano, d.troncato, d.cambiato], [640, 640, 0, true, true]);
});

// ----- l'impronta dell'elenco (0.1.10): un cambio a metà lettura non passa mai per un elenco completo ---------------
//
// I tre casi del controllo indipendente del 2/12, che la 0.1.9 dava per completi («mancano 0»): una tabella GIÀ letta si
// toglie mentre si legge, e il numero finale scende di uno coprendo proprio una tabella mai letta. Ognuno si chiude con
// «Rileggi»: a database fermo l'elenco riletto è completo.

/** In ordine di schema e di nome, come li dà PostgreSQL (per i nomi delle prove, l'ordine delle stringhe di JavaScript). */
const ordina = (l) => l.sort((a, b) => (a[0] === b[0] ? (a[1] < b[1] ? -1 : 1) : (a[0] < b[0] ? -1 : 1)));

/** Un database finto il cui elenco cambia alla lettura numero `quando` (1 = la prima pagina). */
async function cheCambia(t, iniziale, quando, cambia) {
  const stato = { elenco: iniziale, letture: 0 };
  const f = await finto(t, {
    tabelle: () => {
      stato.letture += 1;
      if (stato.letture === quando) stato.elenco = cambia(stato.elenco);
      return stato.elenco;
    },
  });
  return { f, stato };
}

/** Le tabelle del database che non sono nell'elenco letto (con la password coperta come la copre il client). */
function mancantiVere(elenco, s) {
  const nomi = new Set(s.tabelle.map((x) => `${x.schema}|${x.tabella}`));
  return elenco.filter(([sc, n]) => !nomi.has(`${sc.split(PASSWORD).join('…')}|${n}`)).map(([sc, n]) => `${sc.split(PASSWORD).join('…')}.${n}`);
}

test('caso A: uno schema con la password nel nome (si va avanti con OFFSET) e una tabella già letta tolta a metà: l\'elenco risulta cambiato, Rileggi lo sistema', async (t) => {
  const iniziale = ordina([
    ...Array.from({ length: 450 }, (_, k) => [`x_${PASSWORD}`, `t${String(k).padStart(3, '0')}`, 'id']),
    ...Array.from({ length: 100 }, (_, k) => ['public', `p${String(k).padStart(3, '0')}`, 'id']),
  ]);
  // dopo la seconda pagina (senza segnalibro: si va avanti con OFFSET) si toglie una tabella già letta
  const { f, stato } = await cheCambia(t, iniziale, 3, (l) => l.filter(([s, n]) => !(s === `x_${PASSWORD}` && n === 't050')));
  const s = await leggiSchema({ credenziali: CREDENZIALI, connetti: f.connetti, respiroMs: 0 });
  // la 0.1.9 qui diceva 549 su 549, «mancano 0», e t200 mancava davvero
  assert.deepEqual(mancantiVere(stato.elenco, s), ['x_….t200'], 'il buco c\'è ancora: la lettura a pagine da sola non lo vede');
  assert.deepEqual([s.tabelle.length, s.totale, s.cambiato, s.troncato], [549, 549, true, true]);
  assert.ok(f.registro.some((v) => /\nOFFSET \d+$/.test(v.messaggi.find((m) => m.tipo === 'P').testo)), 'questa prova passa davvero dall\'OFFSET');
  // la password non è in nessuna lettura mandata al database
  for (const v of f.registro) assert.ok(!v.messaggi.find((m) => m.tipo === 'P').testo.includes(PASSWORD));
  // «Rileggi»: tutte, una volta sola, e completo
  const riletto = await leggiSchema({ credenziali: CREDENZIALI, connetti: f.connetti, respiroMs: 0 });
  assert.deepEqual(mancantiVere(stato.elenco, riletto), []);
  assert.deepEqual([riletto.tabelle.length, riletto.totale, riletto.mancano, riletto.cambiato, riletto.troncato], [549, 549, 0, false, false]);
});

test('caso B: al tetto (qui 450), una tabella già letta tolta a metà: l\'elenco risulta cambiato; senza cambi, dopo l\'ultima letta si contano proprio quelle che mancano', async (t) => {
  const iniziale = ordina(Array.from({ length: 451 }, (_, k) => ['public', `t${String(k).padStart(3, '0')}`, 'id']));
  const { f, stato } = await cheCambia(t, iniziale, 2, (l) => l.filter(([, n]) => n !== 't010'));
  const s = await leggiSchema({ credenziali: CREDENZIALI, connetti: f.connetti, respiroMs: 0, tetto: 450 });
  // la 0.1.9 qui diceva 450 su 450, «mancano 0», e t450 mancava davvero
  assert.deepEqual(mancantiVere(stato.elenco, s), ['public.t450']);
  assert.deepEqual([s.tabelle.length, s.totale, s.cambiato, s.troncato], [450, 450, true, true]);
  // «Rileggi»: ora sono 450 e ci stanno tutte nel tetto
  const riletto = await leggiSchema({ credenziali: CREDENZIALI, connetti: f.connetti, respiroMs: 0, tetto: 450 });
  assert.deepEqual(mancantiVere(stato.elenco, riletto), []);
  assert.deepEqual([riletto.tabelle.length, riletto.mancano, riletto.cambiato, riletto.troncato], [450, 0, false, false]);
  // senza cambi, 451 tabelle e il tetto a 450: ne manca proprio una, quella dopo l'ultima letta, e non è «cambiato»
  const fermo = await finto(t, { tabelle: () => iniziale });
  const alTetto = await leggiSchema({ credenziali: CREDENZIALI, connetti: fermo.connetti, respiroMs: 0, tetto: 450 });
  assert.deepEqual([alTetto.tabelle.length, alTetto.totale, alTetto.mancano, alTetto.cambiato, alTetto.troncato], [450, 451, 1, false, true]);
  assert.equal(alTetto.tabelle.at(-1).tabella, 't449');
  // esattamente 450 tabelle e il tetto a 450: niente manca
  const giuste = await finto(t, { tabelle: () => iniziale.slice(0, 450) });
  const pieno = await leggiSchema({ credenziali: CREDENZIALI, connetti: giuste.connetti, respiroMs: 0, tetto: 450 });
  assert.deepEqual([pieno.tabelle.length, pieno.totale, pieno.mancano, pieno.cambiato, pieno.troncato], [450, 450, 0, false, false]);
});

test('caso C: lettura normale, una tabella aggiunta prima del segnalibro e una già letta tolta: l\'elenco risulta cambiato, Rileggi lo sistema', async (t) => {
  const iniziale = ordina(Array.from({ length: 450 }, (_, k) => ['public', `t${String(k).padStart(3, '0')}`, 'id']));
  const { f, stato } = await cheCambia(t, iniziale, 2, (l) => ordina(l.filter(([, n]) => n !== 't010').concat([['public', 't005b', 'id']])));
  const s = await leggiSchema({ credenziali: CREDENZIALI, connetti: f.connetti, respiroMs: 0 });
  // la 0.1.9 qui diceva 450 su 450, «mancano 0», e t005b mancava davvero
  assert.deepEqual(mancantiVere(stato.elenco, s), ['public.t005b']);
  assert.deepEqual([s.tabelle.length, s.totale, s.mancano, s.cambiato, s.troncato], [450, 450, 0, true, true]);
  const riletto = await leggiSchema({ credenziali: CREDENZIALI, connetti: f.connetti, respiroMs: 0 });
  assert.deepEqual(mancantiVere(stato.elenco, riletto), []);
  assert.deepEqual([riletto.tabelle.length, riletto.mancano, riletto.cambiato, riletto.troncato], [450, 0, false, false]);
});

test('l\'impronta non dà falsi allarmi: i cambi DOPO il punto letto si leggono normalmente; una tabella nuova in fondo dopo l\'ultima pagina si conta', async (t) => {
  const iniziale = ordina(Array.from({ length: 450 }, (_, k) => ['public', `t${String(k).padStart(3, '0')}`, 'id']));
  // dopo la prima pagina: una tolta e una aggiunta fra quelle non ancora lette
  const { f, stato } = await cheCambia(t, iniziale, 2, (l) => ordina(l.filter(([, n]) => n !== 't300').concat([['public', 't300b', 'id']])));
  const s = await leggiSchema({ credenziali: CREDENZIALI, connetti: f.connetti, respiroMs: 0 });
  assert.deepEqual(mancantiVere(stato.elenco, s), []);
  assert.deepEqual([s.tabelle.length, s.mancano, s.cambiato, s.troncato], [450, 0, false, false]);
  // una aggiunta in fondo fra l'ultima pagina e il controllo: le lette sono ancora le prime, e quella dopo si conta
  // (pagine 200, 200, 50: la quarta lettura è il controllo)
  const coda = await cheCambia(t, iniziale, 4, (l) => l.concat([['public', 'zz_nuova', 'id']]));
  const c = await leggiSchema({ credenziali: CREDENZIALI, connetti: coda.f.connetti, respiroMs: 0 });
  assert.deepEqual([c.tabelle.length, c.totale, c.mancano, c.cambiato, c.troncato], [450, 451, 1, false, true]);
  assert.deepEqual(mancantiVere(coda.stato.elenco, c), ['public.zz_nuova']);
});

test('due tabelle diverse che arrivano con lo stesso nome (la password coperta con «…» in tutte e due) restano due, e l\'elenco è completo', async (t) => {
  // «x_<password>» e «x_…» arrivano tutti e due come «x_…»: la 0.1.9 ne teneva una sola e diceva «manca 1» a ogni lettura
  const elenco = ordina([[`x_${PASSWORD}`, 'conti', 'id'], ['x_…', 'conti', 'id'], ['public', 'persone', 'id']]);
  const f = await finto(t, { tabelle: () => elenco });
  const s = await leggiSchema({ credenziali: CREDENZIALI, connetti: f.connetti, respiroMs: 0 });
  assert.deepEqual(s.tabelle.map((x) => `${x.schema}.${x.tabella}`), ['public.persone', 'x_….conti', 'x_….conti']);
  assert.deepEqual([s.totale, s.mancano, s.cambiato, s.troncato], [3, 0, false, false]);
});

test('l\'impronta del client è quella di PostgreSQL: i primi 64 bit dell\'md5, con il segno, in cifre', () => {
  // valori dati da PostgreSQL (PGlite 0.6.1, in memoria su questo computer) per ('x' || left(md5(<testo>), 16))::bit(64)::bigint
  assert.equal(improntaElenco([]), '-3162216497309240828');
  assert.equal(improntaElenco(['1', '-2', '3']), '-3335542690230504141');
  // e l'impronta di una tabella del finto è quella che calcola PostgreSQL con la lettura vera (sqlSchemaPagina)
  assert.equal(improntaTabella('public', 't1'), '-8884249252028192970');
  assert.equal(improntaTabella('x_…', 'conti'), '988446578340240946');
  assert.equal(improntaTabella(`x_${PASSWORD}`, 'conti'), '4772547633544750379');
});

test('un\'impronta «tonda» (un bigint grande che come numero di JavaScript si scrive con le stesse cifre) non ferma la lettura', async (t) => {
  // trovato sul PostgreSQL vero (PGlite): circa un'impronta su mille arriva al client come numero, e la prima stesura
  // della correzione la scartava e fermava tutta la lettura («non capisco»), sia nelle pagine sia nel controllo
  const tonda = (h) => {
    const n = Number(h);
    return String(n) === h && !Number.isSafeInteger(n);
  };
  let k = 0;
  while (!tonda(improntaTabella('public', `r${k}`))) k += 1;
  let j = 0;
  while (!tonda(improntaElenco([improntaTabella('public', `c${j}`)]))) j += 1;
  for (const elenco of [[['public', `r${k}`, 'id'], ['public', 'zeta', 'id']], [['public', `c${j}`, 'id']]]) {
    const f = await finto(t, { tabelle: () => elenco });
    const s = await leggiSchema({ credenziali: CREDENZIALI, connetti: f.connetti, respiroMs: 0 });
    assert.deepEqual([s.tabelle.length, s.totale, s.mancano, s.cambiato, s.troncato], [elenco.length, elenco.length, 0, false, false], elenco[0][1]);
  }
});
