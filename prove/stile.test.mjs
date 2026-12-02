// Prove di «Come scrivo»: il file `stile.json` (si vede, si cambia, si cancella), le azioni della pagina, il comando
// `stile` che il cervello chiede prima di ogni bozza, le proposte (solo con l'interruttore acceso; decide la persona),
// e `stile campioni`: a interruttore spento non legge niente; acceso legge al momento i soli messaggi inviati dalla
// persona e non li salva da nessuna parte. Poi il cervello finto che usa i comandi veri, con il gancio vero.
//
// Persone, aziende, chiavi e messaggi sono INVENTATI. Slack è un `fetch` finto, la posta un server IMAP finto su
// 127.0.0.1: nessuna richiesta esce da questo computer, nessun Claude vero.

import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { esegui } from '../jarvis.mjs';
import { usaCassaforte } from '../lib/cassaforte.mjs';
import { provaDiretta } from '../lib/collega/dirette.mjs';
import { METODI_PERMESSI, PERMESSI_SLACK, mieiMessaggiSlack, testoSlackPulito } from '../lib/collega/slack.mjs';
import { RADICE, normalizzaConfig } from '../lib/config.mjs';
import { apriDati } from '../lib/dati.mjs';
import { ErroreJarvis } from '../lib/errori.mjs';
import { FILE_STILE, LIMITI, azioneStile, leggiStile, proponiRegola, pulisciStile, stilePerLaPagina, testoPerIlCervello } from '../lib/stile.mjs';
import { avviaServer } from '../pannello/server.mjs';
import { cartellaTemporanea, orologioFinto } from './aiuti.mjs';
import { cassaforteFinta } from './finti/cassaforte-finta.mjs';
import { PASSWORD, UTENTE, VIETATI, serverImap } from './finti/imap-finto.mjs';

// le credenziali di Slack e della posta nel file sono cifrate, come su Windows (qui con una cassaforte finta)
usaCassaforte(cassaforteFinta());

const ADESSO = '2026-03-12T10:00:00Z';
const CLAUDE_FINTO = path.join(RADICE, 'prove', 'finti', 'claude-finto.mjs');
const TOKEN = 'xoxp-1111111111-2222222222-3333333333-chiavefintadellostile01';
// il testo degli altri: non deve uscire mai, da nessuna parte
const SEGRETO = 'TESTO-DEGLI-ALTRI-CHE-NON-DEVE-USCIRE';

function accendi(t, { modo = 'vero' } = {}) {
  const cartella = cartellaTemporanea(t);
  const grezzo = {
    modo,
    persona: 'Anna Verdi',
    pannello: { porta: 0 },
    cartellaDati: path.join(cartella, 'dati'),
    giro: { minuti: 5, minutiPrimaRiunione: 30, giorniSilenzio: 7 },
    sbk: modo === 'vero' ? { tipo: 'nessuno' } : { finto: true, comando: ['node', 'sbk-che-non-esiste.mjs'], cartellaDati: 'sbk-data' },
    taskManager: { tipo: modo === 'vero' ? 'fonti' : 'nessuno' },
    fonti: { minuti: 15, orario: { giorni: [1, 2, 3, 4, 5, 6, 7], dalle: '00:00', alle: '23:59' }, connettori: [], github: { attivo: false } },
    protetti: { cartelle: [], porte: [] },
  };
  const file = path.join(cartella, 'config.json');
  fs.writeFileSync(file, JSON.stringify(grezzo));
  const config = normalizzaConfig(grezzo, cartella);
  const orologio = orologioFinto(ADESSO);
  const comando = (argomenti, dirette) => esegui(argomenti, { config, orologio, sbk: {}, dirette });
  return { cartella, file, config, orologio, comando, dati: config.cartellaDati };
}

/** Tutti i file della cartella, con il loro contenuto: per cercare dove un testo NON deve stare. */
function tuttoIlContenuto(cartella) {
  const fuori = [];
  const giro = (dove) => {
    for (const voce of fs.readdirSync(dove, { withFileTypes: true })) {
      const pieno = path.join(dove, voce.name);
      if (voce.isDirectory()) giro(pieno);
      else fuori.push({ file: pieno, testo: fs.readFileSync(pieno, 'latin1') + fs.readFileSync(pieno, 'utf8') });
    }
  };
  if (fs.existsSync(cartella)) giro(cartella);
  return fuori;
}

/**
 * Slack finto, un `fetch`. Io sono Anna (U0). Ho scritto a Giulia, a Marco, nel canale e in un thread, in un gruppo, e
 * una nota a me stessa; gli altri hanno scritto SEGRETO. Il thread del canale e un bot ci sono apposta.
 */
function slackFinto() {
  const adesso = new Date(ADESSO);
  const ts = (ore) => ((adesso.getTime() - ore * 3600000) / 1000).toFixed(6);
  const STORIE = {
    D1: [{ ts: ts(1), user: 'U1', text: SEGRETO }, { ts: ts(2), user: 'U0', text: 'ciao Giulia, ci sentiamo domani <https://meet.example/abc|qui> MIO-DIRETTO' }],
    D2: [{ ts: ts(3), user: 'U0', text: 'Marco, ```token=abc123-CODICE-SEGRETO``` grazie! MIO-MARCO <mailto:x.y@studio.example|x.y@studio.example>' }],
    C1: [
      { ts: ts(4), user: 'U2', text: SEGRETO, thread_ts: ts(4), reply_count: 2, reply_users: ['U0', 'U1'] },
      { ts: ts(5), user: 'U0', text: '<@U1> ci pensi tu? &amp; poi ne parliamo MIO-CANALE' },
      { ts: ts(6), user: 'U0', bot_id: 'B1', subtype: 'bot_message', text: SEGRETO },
      { ts: ts(6.5), user: 'U2', subtype: 'channel_join', text: SEGRETO },
    ],
    D9: [{ ts: ts(1), user: 'U0', text: 'NOTA-PER-ME-STESSA' }],
    M1: [{ ts: ts(7), user: 'U0', text: 'a dopo\nragazzi MIO-GRUPPO' }, { ts: ts(8), user: 'U2', text: SEGRETO }],
  };
  const RISPOSTE = [{ ts: ts(4), user: 'U2', text: SEGRETO }, { ts: ts(3.5), user: 'U0', text: 'fatto, ti ho messo in copia MIO-THREAD' }, { ts: ts(3.6), user: 'U1', text: SEGRETO }];
  const UTENTI = { U0: 'Anna Verdi', U1: 'Giulia Conti', U2: 'Marco Ferri' };
  const chiamate = [];
  const json = (corpo) => new Response(JSON.stringify(corpo), { status: 200, headers: { 'content-type': 'application/json', 'x-oauth-scopes': PERMESSI_SLACK.join(',') } });
  const fetch = async (url, opzioni = {}) => {
    const u = new URL(url);
    const metodo = u.pathname.split('/').pop();
    chiamate.push({ metodo, verbo: opzioni.method, p: Object.fromEntries(u.searchParams) });
    if (opzioni.headers?.authorization !== `Bearer ${TOKEN}`) return json({ ok: false, error: 'invalid_auth' });
    if (metodo === 'auth.test') return json({ ok: true, team: 'Studio Esempio', user: 'anna', user_id: 'U0' });
    if (metodo === 'users.info') {
      const nome = UTENTI[u.searchParams.get('user')];
      return json(nome ? { ok: true, user: { id: u.searchParams.get('user'), profile: { real_name: nome } } } : { ok: false, error: 'user_not_found' });
    }
    if (metodo === 'users.conversations') {
      return json({ ok: true, channels: [
        { id: 'C1', name: 'progetto-alfa', is_channel: true, updated: adesso.getTime() - 3600000 },
        { id: 'D1', is_im: true, user: 'U1', updated: adesso.getTime() - 3600000 },
        { id: 'D2', is_im: true, user: 'U2', updated: adesso.getTime() - 7200000 },
        { id: 'D9', is_im: true, user: 'U0' },
        { id: 'M1', name: 'mpdm-anna--marco-1', is_mpim: true },
        { id: 'C0', name: 'archiviato', is_channel: true, is_archived: true },
      ], response_metadata: { next_cursor: '' } });
    }
    if (metodo === 'conversations.history') return json({ ok: true, messages: STORIE[u.searchParams.get('channel')] ?? [], has_more: false });
    if (metodo === 'conversations.replies') return json({ ok: true, messages: u.searchParams.get('channel') === 'C1' ? RISPOSTE : [], has_more: false });
    return json({ ok: false, error: 'unknown_method' });
  };
  // la base di Slack è su 127.0.0.1, dove non ascolta niente: anche per sbaglio nessuna richiesta esce da qui
  return { chiamate, prove: { fetch, base: 'http://127.0.0.1:9/api', aspetta: async () => {} } };
}

// ───────────────────────────── il file ─────────────────────────────

test('il file: vuoto senza file; pulito campo per campo; si vede per intero nella pagina, con dove sta', (t) => {
  const { dati } = accendi(t);
  assert.deepEqual(leggiStile(dati), { generali: '', persone: [], imparate: [], proposte: [], rifiutate: [], impara: { acceso: false, dal: null }, campioni: { ultima: null }, aggiornato: null });
  const vuota = stilePerLaPagina(dati);
  assert.equal(vuota.file, path.join(dati, FILE_STILE));
  assert.equal(vuota.esiste, false);
  assert.equal(fs.existsSync(path.join(dati, FILE_STILE)), false, 'leggere non crea il file');

  // un file scritto a mano, con cose che non vanno: si tiene solo quello che è ben fatto
  const pulito = pulisciStile({
    generali: `  Ciao\r\n\r\n\r\n\r\nniente emoji\u0007  ${'x'.repeat(5000)}`,
    persone: [{ id: 'p_aaaaaaaa', chi: 'Giulia Conti <giulia@globex.example>', testo: 'del lei' }, { id: 'p_aaaaaaaa', chi: 'Doppio id', testo: 'x' }, { chi: '', testo: 'senza chi' }, 'testo'],
    imparate: [{ id: 'r_bbbbbbbb', testo: 'Saluta con ciao', da: '3 messaggi', approvata: '2026-03-10T10:00:00Z', corretta: 'sì' }, { testo: 'senza da' }],
    proposte: [{ id: 'q_cccccccc', testo: 'Firma con Anna', da: '2 email', creata: 'ieri' }],
    rifiutate: [{ impronta: '0123456789abcdef', quando: 'x' }, { impronta: 'corta' }],
    impara: { acceso: 'sì' },
    campioni: { ultima: '2026-03-11T08:00:00Z', testo: 'NON-SI-TIENE' },
    altro: 'via',
  });
  assert.equal(pulito.generali.length, LIMITI.generali);
  assert.match(pulito.generali, /^Ciao\n\nniente emoji {3}x+$/, 'il carattere di controllo diventa uno spazio, le righe vuote in più vanno via');
  assert.deepEqual(pulito.persone.map((p) => [p.chi, p.testo]), [['Giulia Conti <giulia@globex.example>', 'del lei'], ['Doppio id', 'x']]);
  assert.notEqual(pulito.persone[0].id, pulito.persone[1].id, 'due voci non hanno mai lo stesso id');
  // un id che manca (un file ritoccato a mano) si ricava dal contenuto: lo stesso a ogni lettura, così la pagina lo ritrova
  const senzaId = { persone: [{ chi: 'Marco', testo: 'x' }, { chi: 'Marco', testo: 'x' }] };
  assert.deepEqual(pulisciStile(senzaId).persone.map((p) => p.id), pulisciStile(senzaId).persone.map((p) => p.id));
  assert.match(pulisciStile(senzaId).persone[0].id, /^p_[0-9a-f]{8}$/);
  assert.notEqual(pulisciStile(senzaId).persone[0].id, pulisciStile(senzaId).persone[1].id);
  assert.deepEqual(pulito.imparate.map((r) => [r.id, r.testo, r.corretta, r.persona]), [['r_bbbbbbbb', 'Saluta con ciao', false, null]]);
  assert.deepEqual(pulito.proposte.map((q) => [q.id, q.creata]), [['q_cccccccc', null]]);
  assert.deepEqual(pulito.rifiutate, [{ impronta: '0123456789abcdef', quando: null }]);
  assert.deepEqual(pulito.impara, { acceso: false, dal: null }, 'acceso solo se è proprio vero');
  assert.deepEqual(pulito.campioni, { ultima: '2026-03-11T08:00:00.000Z' }, 'dei campioni si tiene solo quando');
  assert.equal('altro' in pulito, false);
});

test('le azioni della pagina: le regole per tutti e per singole persone, con i controlli; «Cancella tutto» toglie il file', (t) => {
  const { dati } = accendi(t);
  const adesso = new Date(ADESSO);
  const fai = (corpo) => azioneStile(dati, corpo, adesso);

  let r = fai({ azione: 'generali', testo: 'Do del tu ai colleghi.\nCorto: tre righe.' });
  assert.equal(r.messaggio, 'Ho salvato le regole per tutti.');
  assert.equal(r.stile.generali, 'Do del tu ai colleghi.\nCorto: tre righe.');
  assert.equal(r.stile.esiste, true);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dati, FILE_STILE), 'utf8')).generali, 'Do del tu ai colleghi.\nCorto: tre righe.');
  assert.throws(() => fai({ azione: 'generali', testo: 'x'.repeat(LIMITI.generali + 1) }), (e) => e instanceof ErroreJarvis && e.http === 400 && /4000 caratteri/.test(e.message));

  r = fai({ azione: 'persona-aggiungi', chi: 'Giulia Conti <Giulia.Conti@globex.example>', testo: 'Con lei del lei.' });
  assert.equal(r.messaggio, 'Ho aggiunto le regole per Giulia Conti <Giulia.Conti@globex.example>.');
  const giulia = r.stile.persone[0];
  assert.match(giulia.id, /^p_[a-z0-9]{8}$/);
  // la stessa persona scritta in un altro modo (solo l'email, o solo il nome) non fa una seconda voce
  for (const chi of ['giulia.conti@globex.example', 'giulia conti']) {
    assert.throws(() => fai({ azione: 'persona-aggiungi', chi, testo: 'x' }), (e) => e.http === 409 && /c'è già una voce/.test(e.message), chi);
  }
  assert.throws(() => fai({ azione: 'persona-aggiungi', chi: '  ', testo: 'x' }), /Scrivi il nome o l'email/);
  assert.throws(() => fai({ azione: 'persona-aggiungi', chi: 'Marco', testo: '' }), /Scrivi come vuoi che scriva/);
  fai({ azione: 'persona-aggiungi', chi: 'Marco Ferri', testo: 'Battute sì.' });
  r = fai({ azione: 'persona-cambia', id: giulia.id, chi: 'Giulia Conti <giulia.conti@globex.example>', testo: 'Con lei del lei, niente emoji.' });
  assert.deepEqual(r.stile.persone.map((p) => p.testo), ['Con lei del lei, niente emoji.', 'Battute sì.']);
  assert.throws(() => fai({ azione: 'persona-cambia', id: giulia.id, chi: 'marco ferri', testo: 'x' }), /c'è già un'altra voce/);
  assert.throws(() => fai({ azione: 'persona-cambia', id: 'p_zzzzzzzz', chi: 'x', testo: 'x' }), (e) => e.http === 404);
  r = fai({ azione: 'persona-togli', id: r.stile.persone[1].id });
  assert.equal(r.messaggio, 'Ho tolto le regole per Marco Ferri.');
  assert.equal(r.stile.persone.length, 1);

  r = fai({ azione: 'impara', acceso: true });
  assert.deepEqual(r.stile.impara, { acceso: true, dal: '2026-03-12T10:00:00.000Z' });
  assert.match(r.messaggio, /^Acceso: una volta al giorno leggo i messaggi che hai inviato tu, senza salvarli/);
  assert.throws(() => fai({ azione: 'impara', acceso: 'sì' }), /acceso o spento/);
  assert.throws(() => fai({ azione: 'che-cosa' }), /Non conosco questa azione/);
  assert.throws(() => fai(null), /Non conosco questa azione/);

  // «Cancella tutto»: il file non c'è più, e tutto torna come al primo giorno (interruttore spento)
  r = fai({ azione: 'cancella' });
  assert.match(r.messaggio, /^Ho cancellato tutto/);
  assert.equal(fs.existsSync(path.join(dati, FILE_STILE)), false);
  assert.equal(r.stile.esiste, false);
  assert.deepEqual([r.stile.generali, r.stile.persone, r.stile.impara.acceso], ['', [], false]);
});

test('le proposte: solo a interruttore acceso; approvata (anche corretta) diventa regola con da dove viene; rifiutata sparisce e non torna', (t) => {
  const { dati } = accendi(t);
  const adesso = new Date(ADESSO);
  const proponi = (regola, extra = {}) => proponiRegola(dati, { regola, da: '9 tuoi messaggi su Slack fra il 1/3 e il 12/3', ...extra }, adesso);
  assert.throws(() => proponi('Saluta con «ciao»'), (e) => e instanceof ErroreJarvis && e.codice === 3 && /è spento: non si propone niente/.test(e.message));
  assert.equal(fs.existsSync(path.join(dati, FILE_STILE)), false, 'a interruttore spento non si scrive niente');

  azioneStile(dati, { azione: 'impara', acceso: true }, adesso);
  assert.match(proponi('Saluta con «ciao» e il nome, senza «Gentile».'), /^Proposta salvata \(q_[a-z0-9]{8}\): la persona la vede in «Come scrivo» e decide lei/);
  assert.equal(proponi('saluta con ciao e il nome senza gentile'), 'Questa proposta c\'è già e aspetta la persona.', 'maiuscole e punteggiatura non fanno una proposta nuova');
  proponi('Con Giulia usa il lei.', { persona: 'giulia.conti@globex.example' });
  proponi('Chiude con «a presto».');
  assert.throws(() => proponi('Vedi https://esempio.example per lo stile'), /niente indirizzi web/);
  assert.throws(() => proponi('x'.repeat(LIMITI.regola + 1)), /descrivi lo stile, non copiare i messaggi/);
  assert.throws(() => proponiRegola(dati, { regola: 'Corto', da: '' }, adesso), /Manca da dove viene/);

  let s = leggiStile(dati);
  assert.deepEqual(s.proposte.map((q) => [q.testo, q.persona, q.da]), [
    ['Saluta con «ciao» e il nome, senza «Gentile».', null, '9 tuoi messaggi su Slack fra il 1/3 e il 12/3'],
    ['Con Giulia usa il lei.', 'giulia.conti@globex.example', '9 tuoi messaggi su Slack fra il 1/3 e il 12/3'],
    ['Chiude con «a presto».', null, '9 tuoi messaggi su Slack fra il 1/3 e il 12/3'],
  ]);
  // finché non le guarda la persona non sono regole: il cervello lo legge
  assert.match(testoPerIlCervello(s), /In attesa che la persona le guardi: 3 proposte \(non sono ancora regole: non usarle\)\./);
  assert.doesNotMatch(testoPerIlCervello(s), /Saluta con/);

  const [saluto, giulia, chiusura] = s.proposte;
  let r = azioneStile(dati, { azione: 'approva', id: saluto.id }, adesso);
  assert.equal(r.messaggio, 'Approvata: da adesso è una regola.');
  r = azioneStile(dati, { azione: 'approva', id: giulia.id, testo: '  Con Giulia usa il lei e firma Anna Verdi.  ' }, adesso);
  assert.equal(r.messaggio, 'Corretta e approvata: da adesso è una regola.');
  assert.throws(() => azioneStile(dati, { azione: 'approva', id: chiusura.id, testo: '   ' }, adesso), /La regola corretta è vuota/);
  r = azioneStile(dati, { azione: 'rifiuta', id: chiusura.id }, adesso);
  assert.equal(r.messaggio, 'Rifiutata: non te la ripropongo.');
  assert.throws(() => azioneStile(dati, { azione: 'rifiuta', id: chiusura.id }, adesso), (e) => e.http === 404 && /non c'è più/.test(e.message));
  s = leggiStile(dati);
  assert.equal(s.proposte.length, 0);
  assert.deepEqual(s.imparate.map((x) => [x.testo, x.persona, x.da, x.corretta, x.approvata]), [
    ['Saluta con «ciao» e il nome, senza «Gentile».', null, '9 tuoi messaggi su Slack fra il 1/3 e il 12/3', false, '2026-03-12T10:00:00.000Z'],
    ['Con Giulia usa il lei e firma Anna Verdi.', 'giulia.conti@globex.example', '9 tuoi messaggi su Slack fra il 1/3 e il 12/3', true, '2026-03-12T10:00:00.000Z'],
  ]);
  // la rifiutata: del suo testo non resta niente, solo l'impronta; riproposta, non torna. Lo stesso per la proposta
  // corretta com'era scritta prima (vale quella corretta)
  assert.equal(JSON.stringify(s).includes('a presto'), false);
  assert.equal(s.rifiutate.length, 2);
  const gia = 'La persona questa regola l\'ha già rifiutata, tolta o corretta: non riproporla.';
  assert.equal(proponi('Chiude con «a presto».'), gia);
  assert.equal(proponi('Con Giulia usa il lei.', { persona: 'giulia.conti@globex.example' }), gia);
  assert.equal(proponi('Saluta con «ciao» e il nome, senza «Gentile».'), 'Questa è già una regola approvata: niente da proporre.');
  // una regola imparata tolta dalla persona non si usa più e non si ripropone
  r = azioneStile(dati, { azione: 'imparata-togli', id: s.imparate[0].id }, adesso);
  assert.equal(r.messaggio, 'Tolta: non la uso più e non te la ripropongo.');
  assert.equal(proponi('Saluta con «ciao» e il nome, senza «Gentile».'), gia);
  // la lunghezza si misura sul testo intero: uno spazio al 301° carattere non la fa passare tagliata
  assert.throws(() => proponi(`${'a'.repeat(300)} ${'b'.repeat(50)}`), /Una regola sta in 300 caratteri/);

  // al massimo LIMITI.proposte in attesa
  for (let i = 0; i < LIMITI.proposte; i += 1) proponi(`Abitudine numero ${i}`);
  assert.throws(() => proponi('Una di troppo'), (e) => e.codice === 3 && /aspetta che le guardi/.test(e.message));
  // spento l'interruttore, le proposte che aspettano restano: decide la persona
  azioneStile(dati, { azione: 'impara', acceso: false }, adesso);
  assert.equal(leggiStile(dati).proposte.length, LIMITI.proposte);
});

// ───────────────────────────── il comando per il cervello ─────────────────────────────

test('stile: le regole per il cervello, per tutti e per una persona (scritte da lei e imparate, con da dove vengono)', async (t) => {
  const { dati, comando } = accendi(t);
  const adesso = new Date(ADESSO);
  // niente scritto: lo dice, e dice come fare
  assert.equal(await comando(['stile']), 'Anna Verdi non ha ancora scritto come vuole che tu scriva per lei.\nScrivi breve, cortese e concreto, nel tono che usa lei nello stesso scambio (guarda i suoi ultimi messaggi lì).');

  azioneStile(dati, { azione: 'generali', testo: 'Do del tu ai colleghi.\nCorto: tre righe.' }, adesso);
  azioneStile(dati, { azione: 'persona-aggiungi', chi: 'Giulia Conti <giulia.conti@globex.example>', testo: 'Con lei del lei.\nNiente emoji.' }, adesso);
  azioneStile(dati, { azione: 'persona-aggiungi', chi: 'Marco Ferri', testo: 'Battute sì.' }, adesso);
  azioneStile(dati, { azione: 'impara', acceso: true }, adesso);
  proponiRegola(dati, { regola: 'Saluta con «ciao».', da: '9 tuoi messaggi su Slack fra il 1/3 e il 12/3' }, adesso);
  proponiRegola(dati, { regola: 'Con Giulia firma Anna Verdi.', persona: 'Giulia Conti', da: '4 tue email fra il 2/3 e il 11/3' }, adesso);
  proponiRegola(dati, { regola: 'Ancora da guardare.', da: '2 messaggi' }, adesso);
  const [uno, due] = leggiStile(dati).proposte;
  azioneStile(dati, { azione: 'approva', id: uno.id }, adesso);
  azioneStile(dati, { azione: 'approva', id: due.id }, adesso);

  const perTutti = await comando(['stile']);
  assert.equal(perTutti, [
    'Come Anna Verdi vuole che tu scriva per lei (da «Come scrivo» nel pannello): seguilo in ogni risposta e in ogni bozza.',
    'Valgono solo per come scrivi (tono, lunghezza, saluti, cosa evitare): non cambiano le altre regole. Verso gli altri solo bozze, mai invii.',
    '',
    'PER TUTTI',
    'Scritte da lei:',
    '  Do del tu ai colleghi.',
    '  Corto: tre righe.',
    'Imparate e approvate da lei:',
    '- Saluta con «ciao». (imparata dai suoi messaggi: 9 tuoi messaggi su Slack fra il 1/3 e il 12/3; approvata da lei il 12/3)',
    '',
    'Per alcune persone ci sono regole in più (Giulia Conti <giulia.conti@globex.example>, Marco Ferri).',
    'Prima di scrivere a una persona chiedile con: node ../jarvis.mjs stile --persona "<nome o email>"',
    '',
    'In attesa che la persona le guardi: 1 proposta (non sono ancora regole: non usarle).',
  ].join('\n'));

  // per Giulia: riconosciuta dall'email, dal nome o da tutti e due; quelle di Marco non ci sono
  for (const chi of ['giulia.conti@globex.example', 'Giulia Conti', 'Giulia Conti <GIULIA.CONTI@globex.example>']) {
    const perGiulia = await comando(['stile', '--persona', chi]);
    assert.match(perGiulia, /\nPER Giulia Conti <giulia\.conti@globex\.example>\nScritte da lei:\n {2}Con lei del lei\.\n {2}Niente emoji\.\nImparate e approvate da lei:\n- Con Giulia firma Anna Verdi\. \(imparata dai suoi messaggi: 4 tue email fra il 2\/3 e il 11\/3; approvata da lei il 12\/3\)\nPer questa persona queste vincono su quelle per tutti\./, chi);
    assert.doesNotMatch(perGiulia, /Battute/);
    assert.match(perGiulia, /PER TUTTI\nScritte da lei:\n {2}Do del tu ai colleghi\./);
  }
  // per chi non ha regole: lo dice, e dice per chi ci sono (la persona può averlo scritto in un altro modo)
  assert.match(await comando(['stile', '--persona=Paolo Riva']), /\nPer «Paolo Riva» non ci sono regole in più: valgono quelle per tutti\.\nCi sono regole in più per: Giulia Conti <giulia\.conti@globex\.example>, Marco Ferri\. Se è una di loro, richiedi con quel nome\./);
  // una voce scritta con il solo nome vale per chi ha quel nome: «Lucia» per «Lucia Bianchi <email>»
  azioneStile(dati, { azione: 'persona-aggiungi', chi: 'Lucia', testo: 'Corto, niente saluti.' }, adesso);
  assert.match(await comando(['stile', '--persona', 'Lucia Bianchi <lucia.bianchi@mail.example>']), /\nPER Lucia\nScritte da lei:\n {2}Corto, niente saluti\./);
  assert.doesNotMatch(await comando(['stile', '--persona', 'Luciana Rossi']), /PER Lucia/);
  // gli usi sbagliati si fermano con l'uso giusto
  for (const sbagliato of [['stile', 'boh'], ['stile', '--regola', 'x'], ['stile', 'campioni', '--persona', 'x'], ['stile', 'proponi', '--regola', 'x'], ['stile', '--persona']]) {
    await assert.rejects(() => comando(sbagliato), (e) => e instanceof ErroreJarvis && e.codice === 2 && /stile/.test(e.message), sbagliato.join(' '));
  }
  // la proposta dal comando: come proponiRegola
  assert.match(await comando(['stile', 'proponi', '--regola', 'Mai «Gentilissimo».', '--persona', 'Marco Ferri', '--da', '3 tuoi messaggi']), /^Proposta salvata/);
  assert.equal(leggiStile(dati).proposte.at(-1).persona, 'Marco Ferri');
});

test('stile campioni a interruttore spento: lo dice, non legge niente, non chiama nessuno e non scrive niente', async (t) => {
  const { dati, comando } = accendi(t);
  const slack = slackFinto();
  await provaDiretta({ cartellaDati: dati, id: 'slack', campi: { token: TOKEN }, adesso: new Date(ADESSO), prove: slack.prove });
  await comando(['stile']); // i dati di Jarvis aperti una volta, come dopo un comando qualunque
  slack.chiamate.length = 0;
  const prima = fs.readdirSync(dati).sort();
  const detto = await comando(['stile', 'campioni'], slack.prove);
  assert.equal(detto, 'L\'interruttore «Impara dal mio modo di scrivere» è spento: non leggo niente. Lo accende la persona dalla pagina «Come scrivo».');
  assert.deepEqual(slack.chiamate, [], 'nessuna chiamata a Slack');
  assert.deepEqual(fs.readdirSync(dati).sort(), prima, 'nessun file nuovo');
  // spento dopo essere stato acceso: lo stesso
  azioneStile(dati, { azione: 'impara', acceso: true }, new Date(ADESSO));
  azioneStile(dati, { azione: 'impara', acceso: false }, new Date(ADESSO));
  assert.match(await comando(['stile', 'campioni'], slack.prove), /è spento: non leggo niente/);
  assert.deepEqual(slack.chiamate, []);
  assert.equal(leggiStile(dati).campioni.ultima, null);
});

test('stile campioni: i soli messaggi inviati dalla persona, da Slack e dalla posta inviata, letti adesso e mai salvati; una volta al giorno', async (t) => {
  const { dati, comando, orologio, config, file } = accendi(t);
  const slack = slackFinto();
  const posta = await serverImap(t);
  const prove = { ...slack.prove, connetti: posta.connetti, tempoMs: 5000 };
  // niente collegato: lo dice, senza leggere
  azioneStile(dati, { azione: 'impara', acceso: true }, new Date(ADESSO));
  assert.match(await comando(['stile', 'campioni'], prove), /^Né Slack né la posta sono collegati dal pannello/);
  assert.equal(leggiStile(dati).campioni.ultima, null);

  await provaDiretta({ cartellaDati: dati, id: 'slack', campi: { token: TOKEN }, adesso: new Date(ADESSO), prove });
  await provaDiretta({ cartellaDati: dati, id: 'posta', campi: { server: 'mail.studio.example', porta: 993, utente: UTENTE, password: PASSWORD }, adesso: new Date(ADESSO), prove });
  slack.chiamate.length = 0;
  posta.righe.length = 0;
  posta.aperte.length = 0;

  // dalla sessione del cervello, con il freno non verificato: non legge, non chiama nessuno, il giorno non conta
  const dalCervello = await esegui(['stile', 'campioni'], { config, orologio, sbk: {}, dirette: prove, ambiente: { JARVIS_SBK_CONFIG: file } });
  assert.match(dalCervello, /^Il gancio che frena il cervello non ha ancora dimostrato di essere attivo in questa sessione/);
  assert.deepEqual([slack.chiamate.length, posta.righe.length, leggiStile(dati).campioni.ultima], [0, 0, null]);

  const detto = await comando(['stile', 'campioni'], prove);
  // l'intestazione dice quanti, da dove, che non sono salvati e cosa farne
  // (della posta inviata finta 4 messaggi hanno un testo suo: quello troppo vecchio, quello a sé stessa e l'inoltro no)
  assert.match(detto, /^Ho letto adesso 9 messaggi inviati dalla persona \(5 da Slack, 4 dalla posta inviata, dal 8\/3 al 12\/3\)\. Jarvis non li salva da nessuna parte: restano solo nella cronologia di questa sessione di Claude Code, come tutto quello che leggi\. Non copiarli in file, in lavori\/ o in chat\.\n/);
  assert.match(detto, /node \.\.\/jarvis\.mjs stile proponi --regola "<la regola: descrive lo stile>"/);
  assert.match(detto, /Mai frasi private copiate intere nella regola/);
  // i messaggi della persona, dal più recente, con dove e a chi; i testi puliti (link, email e codice tolti)
  assert.match(detto, /\n1\. 12\/3 \d\d:\d\d · Slack · messaggio diretto a Giulia Conti\n {2}ciao Giulia, ci sentiamo domani \[link\] MIO-DIRETTO\n/);
  assert.match(detto, /· Slack · messaggio diretto a Marco Ferri\n {2}Marco, \[codice\] grazie! MIO-MARCO \[email\]\n/);
  assert.match(detto, /· Slack · in #progetto-alfa, in un thread\n {2}fatto, ti ho messo in copia MIO-THREAD\n/);
  assert.match(detto, /· Slack · in #progetto-alfa\n {2}@Giulia Conti ci pensi tu\? & poi ne parliamo MIO-CANALE\n/);
  assert.match(detto, /· Slack · in un gruppo\n {2}a dopo\n {2}ragazzi MIO-GRUPPO/);
  assert.match(detto, /· posta · email a Giulia Conti <giulia\.conti@globex\.example>\n {2}Ciao Giulia,\n {2}per me va benissimo: ci sentiamo lunedì alle 10\./);
  // l'oggetto della mail no: in una risposta l'ha scritto un altro
  assert.equal(detto.includes('Re: Lunedì'), false);
  // mai il testo degli altri, mai quello che non è suo
  for (const vietato of [SEGRETO, 'NOTA-PER-ME-STESSA', 'CODICE-SEGRETO', 'meet.example', 'x.y@studio.example', ...VIETATI]) assert.equal(detto.includes(vietato), false, vietato);
  // a Slack solo metodi di lettura, in GET; alla posta solo la cartella inviata, in sola lettura
  assert.ok(slack.chiamate.length > 0);
  assert.ok(slack.chiamate.every((c) => METODI_PERMESSI.includes(c.metodo) && c.verbo === 'GET'), JSON.stringify(slack.chiamate.map((c) => c.metodo)));
  assert.deepEqual(posta.aperte, ['EXAMINE Sent']);

  // il testo dei campioni non è da nessuna parte nella cartella dati: si è annotata solo l'ora della lettura
  for (const { file, testo } of tuttoIlContenuto(dati)) {
    for (const suo of ['MIO-DIRETTO', 'MIO-MARCO', 'MIO-THREAD', 'MIO-CANALE', 'MIO-GRUPPO', 'ci sentiamo', 'Perfetto così', 'Ecco il file', SEGRETO, 'SEGRETO-IN-ARRIVO']) {
      assert.equal(testo.includes(suo), false, `${suo} in ${path.relative(dati, file)}`);
    }
  }
  assert.equal(leggiStile(dati).campioni.ultima, '2026-03-12T10:00:00.000Z');

  // lo stesso giorno non si rilegge: lo dice, e nessuno viene chiamato
  slack.chiamate.length = 0;
  posta.righe.length = 0;
  orologio.avanti(120);
  assert.match(await comando(['stile', 'campioni'], prove), /^Oggi i messaggi della persona li ho già letti \(alle \d\d:\d\d\): si leggono al massimo una volta al giorno\. Riprova domani\.$/);
  assert.deepEqual([slack.chiamate.length, posta.righe.length], [0, 0]);
  // il giorno dopo sì; e una fonte che non risponde si dice, senza fermare l'altra
  orologio.avanti(24 * 60);
  const rotto = { ...prove, connetti: () => { throw Object.assign(new Error('giù'), { code: 'ECONNREFUSED' }); } };
  const dopo = await comando(['stile', 'campioni'], rotto);
  assert.match(dopo, /^Ho letto adesso 5 messaggi inviati dalla persona \(5 da Slack/);
  assert.match(dopo, /\n\nPosta: non sono riuscito a leggere \(Il server della posta non risponde: .*\)\.$/);
  assert.equal(dopo.includes(PASSWORD), false);
});

test('mieiMessaggiSlack: il testo dei soli messaggi della persona, il più recente prima, pulito e accorciato', async () => {
  const slack = slackFinto();
  const { messaggi } = await mieiMessaggiSlack({ token: TOKEN, adesso: new Date(ADESSO), ...slack.prove });
  assert.deepEqual(messaggi.map((m) => [m.dove, m.testo]), [
    ['messaggio diretto a Giulia Conti', 'ciao Giulia, ci sentiamo domani [link] MIO-DIRETTO'],
    ['messaggio diretto a Marco Ferri', 'Marco, [codice] grazie! MIO-MARCO [email]'],
    ['in #progetto-alfa, in un thread', 'fatto, ti ho messo in copia MIO-THREAD'],
    ['in #progetto-alfa', '@Giulia Conti ci pensi tu? & poi ne parliamo MIO-CANALE'],
    ['in un gruppo', 'a dopo\nragazzi MIO-GRUPPO'],
  ]);
  assert.equal(messaggi[0].quando, '2026-03-12T08:00:00.000Z');
  assert.equal(JSON.stringify(messaggi).includes(SEGRETO), false);
  // il tetto e il taglio
  const due = await mieiMessaggiSlack({ token: TOKEN, adesso: new Date(ADESSO), massimo: 2, caratteri: 50, ...slack.prove });
  assert.deepEqual(due.messaggi.map((m) => m.testo), ['ciao Giulia, ci sentiamo domani [link] MIO-DIRETTO', 'Marco, [codice] grazie! MIO-MARCO [email]']);
  assert.ok(testoSlackPulito('parola '.repeat(30), new Map(), 50).length <= 50);
  assert.match(testoSlackPulito('parola '.repeat(30), new Map(), 50), /…$/);
  assert.equal(testoSlackPulito('<!here> vedi <#C1|generale> e <#C2>, <@U9>', new Map()), '@here vedi #generale e #canale, @qualcuno');
  // le righe citate (il testo di un altro) vanno via; il codice, anche in linea, non passa
  assert.equal(testoSlackPulito('&gt; quello che ha scritto Giulia\n&gt; e la seconda riga\nok per me, la chiave è `xoxb-123-segreta`', new Map()), 'ok per me, la chiave è [codice]');
  // limiti sbagliati: si fermano prima di chiamare Slack
  slack.chiamate.length = 0;
  for (const sbagliato of [{ massimo: 0 }, { massimo: 101 }, { giorni: 91 }, { caratteri: 10 }]) {
    await assert.rejects(() => mieiMessaggiSlack({ token: TOKEN, ...slack.prove, ...sbagliato }), ErroreJarvis, JSON.stringify(sbagliato));
  }
  assert.deepEqual(slack.chiamate, []);
});

// ───────────────────────────── il server ─────────────────────────────

test('la rotta /api/stile e lo stato in /api/tutto: si vede, si cambia, si cancella; gli errori in italiano', async (t) => {
  const { config, orologio } = accendi(t, { modo: 'esempio' });
  const server = await avviaServer({ config, dati: apriDati(config.cartellaDati, { orologio }), sbk: null, giro: null, orologio, info: () => ({}) });
  t.after(() => server.chiudi());
  const chiedi = (percorso, corpo, { token = server.token, origine = `http://127.0.0.1:${server.porta}` } = {}) => new Promise((resolve, reject) => {
    const dato = corpo === undefined ? null : JSON.stringify(corpo);
    const intestazioni = { Host: `127.0.0.1:${server.porta}`, 'X-Jarvis-Token': token };
    if (dato !== null) Object.assign(intestazioni, { Origin: origine, 'Content-Type': 'application/json' });
    const r = http.request({ host: '127.0.0.1', port: server.porta, path: percorso, method: dato === null ? 'GET' : 'POST', headers: intestazioni }, (risposta) => {
      const pezzi = [];
      risposta.on('data', (p) => pezzi.push(p));
      risposta.on('end', () => resolve({ codice: risposta.statusCode, json: JSON.parse(Buffer.concat(pezzi).toString('utf8')) }));
    });
    r.on('error', reject);
    if (dato !== null) r.write(dato);
    r.end();
  });

  let tutto = (await chiedi('/api/tutto')).json;
  assert.deepEqual([tutto.stile.generali, tutto.stile.esiste, tutto.stile.impara.acceso, tutto.stile.file], ['', false, false, path.join(config.cartellaDati, FILE_STILE)]);
  // anche con i dati di esempio le regole si scrivono: valgono per il cervello in tutte e due le modalità
  let r = await chiedi('/api/stile', { azione: 'generali', testo: 'Corto e cordiale.' });
  assert.deepEqual([r.codice, r.json.ok, r.json.messaggio, r.json.stile.generali], [200, true, 'Ho salvato le regole per tutti.', 'Corto e cordiale.']);
  tutto = (await chiedi('/api/tutto')).json;
  assert.equal(tutto.stile.generali, 'Corto e cordiale.');
  r = await chiedi('/api/stile', { azione: 'persona-aggiungi', chi: '', testo: 'x' });
  assert.deepEqual([r.codice, r.json.errore], [400, 'Scrivi il nome o l\'email della persona.']);
  r = await chiedi('/api/stile', { azione: 'approva', id: 'q_aaaaaaaa' });
  assert.deepEqual([r.codice, r.json.errore], [404, 'Questa proposta non c\'è più: ricarica la pagina.']);
  // senza token o da un'altra origine non si scrive niente
  assert.equal((await chiedi('/api/stile', { azione: 'cancella' }, { token: 'x'.repeat(server.token.length) })).codice, 403);
  assert.equal((await chiedi('/api/stile', { azione: 'cancella' }, { origine: 'https://esempio.example' })).codice, 403);
  assert.equal((await chiedi('/api/tutto')).json.stile.generali, 'Corto e cordiale.');
  r = await chiedi('/api/stile', { azione: 'cancella' });
  assert.equal(r.codice, 200);
  assert.equal(fs.existsSync(path.join(config.cartellaDati, FILE_STILE)), false);
});

// ───────────────────────────── il cervello ─────────────────────────────

test('il cervello finto, con i comandi veri e il gancio vero: le regole prima della bozza, i campioni, una proposta; tutto senza conferma', (t) => {
  const { cartella, file, dati } = accendi(t);
  const adesso = new Date(ADESSO);
  azioneStile(dati, { azione: 'generali', testo: 'Do del tu ai colleghi.' }, adesso);
  azioneStile(dati, { azione: 'persona-aggiungi', chi: 'Giulia Conti <giulia.conti@globex.example>', testo: 'Con lei del lei.' }, adesso);
  azioneStile(dati, { azione: 'impara', acceso: true }, adesso);
  // il cervello è acceso (questo processo fa da sessione): la prova del freno la fa il cervello finto, come in /avvio
  fs.writeFileSync(path.join(dati, 'cervello.json'), JSON.stringify({ pid: process.pid, dal: new Date(Date.now() - 60000).toISOString() }));
  const registro = path.join(cartella, 'registro.jsonl');
  // nessuna fonte collegata: il cervello finto non può uscire dal computer nemmeno per sbaglio
  const esito = spawnSync(process.execPath, [CLAUDE_FINTO], {
    cwd: path.join(RADICE, 'cervello'),
    env: { ...process.env, JARVIS_SBK_CONFIG: file, FINTO_CLAUDE_COPIONE: 'stile', FINTO_CLAUDE_REGISTRO: registro },
    encoding: 'utf8',
    timeout: 60000,
  });
  assert.equal(esito.status, 0, esito.stderr);
  const righe = fs.readFileSync(registro, 'utf8').trim().split('\n').map((x) => JSON.parse(x)).filter((x) => x.stile);
  assert.equal(righe.length, 1);
  const { freno, regole, campioni, proposta } = righe[0].stile;
  // il gancio vero lascia passare i comandi `stile` come gli altri di Jarvis: senza chiedere
  assert.deepEqual(freno, { regole: 'allow', campioni: 'allow', proponi: 'allow' });
  assert.match(regole, /PER TUTTI\nScritte da lei:\n {2}Do del tu ai colleghi\.[\s\S]*PER Giulia Conti <giulia\.conti@globex\.example>\nScritte da lei:\n {2}Con lei del lei\./);
  assert.match(campioni, /^Né Slack né la posta sono collegati dal pannello/);
  assert.match(proposta, /^Proposta salvata \(q_[a-z0-9]{8}\)/);
  const s = leggiStile(dati);
  assert.deepEqual(s.proposte.map((q) => [q.testo, q.da]), [['Saluta con «ciao» e il nome, senza «Gentile».', '3 tuoi messaggi su Slack fra il 10/3 e il 12/3 (cervello finto)']]);
  assert.equal(s.imparate.length, 0, 'una proposta non è una regola finché la persona non la approva');
  // il gancio ha annotato solo la prova del freno: i comandi permessi non finiscono nel suo registro
  assert.equal(/stile/.test(fs.readFileSync(path.join(dati, 'freno.jsonl'), 'utf8')), false);
});

test('le procedure del cervello: /stile c\'è, usa i comandi nella forma che i permessi lasciano passare, e chi scrive bozze chiede le regole', () => {
  const leggi = (...pezzi) => fs.readFileSync(path.join(RADICE, 'cervello', ...pezzi), 'utf8').replace(/\r\n/g, '\n');
  const stile = leggi('.claude', 'skills', 'stile', 'SKILL.md');
  assert.match(stile, /^---\nname: stile\ndescription: .+\n---\n/);
  const comandi = stile.match(/`node [^`]+`/g) ?? [];
  assert.ok(comandi.length >= 3);
  for (const c of comandi) assert.match(c, /^`node \.\.\/jarvis\.mjs /, c);
  assert.match(stile, /`node \.\.\/jarvis\.mjs stile campioni`, in primo piano/);
  assert.match(stile, /Mai un\s+messaggio copiato/);
  // le procedure che preparano risposte o bozze leggono le regole prima di scrivere; /fonti fa partire /stile
  for (const [skill, schema] of [['comandi', /stile --persona/], ['fonti', /stile --persona[\s\S]*esegui `\/stile`/], ['lavoro', /stile --persona/]]) {
    assert.match(leggi('.claude', 'skills', skill, 'SKILL.md'), schema, skill);
  }
  const regole = leggi('CLAUDE.md');
  assert.match(regole, /node \.\.\/jarvis\.mjs stile --persona/);
  assert.match(regole, /\*\*Scrivi come vuole lei\.\*\*/);
});
