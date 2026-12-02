// Prove dei messaggi INVIATI letti con un pezzo di testo, per imparare come scrive la persona (`mieiMessaggiPosta`,
// usata solo da `node jarvis.mjs stile campioni`): solo la cartella della posta inviata, aperta con EXAMINE; del testo
// solo il primo pezzo della prima parte di testo, con BODY.PEEK; niente allegati, niente citazioni, niente firma;
// link ed email tolti. La posta in arrivo (il testo degli altri) non si apre mai.
//
// Persone, aziende e caselle sono INVENTATE. Il «server della posta» è un piccolo server IMAP finto su 127.0.0.1,
// senza TLS (la connessione si passa con `connetti`): nessuna prova esce da questo computer.

import test from 'node:test';
import assert from 'node:assert/strict';
import { ClienteImap, COMANDI_PERMESSI, mieiMessaggiPosta, testoMio } from '../lib/collega/posta.mjs';
import { ErroreJarvis } from '../lib/errori.mjs';
import { ADESSO, GIULIA, IO, MARCO, PASSWORD, UTENTE, VIETATI, caselle, fa, serverImap } from './finti/imap-finto.mjs';

const leggi = (finto, altro = {}) => mieiMessaggiPosta({ server: 'mail.studio.example', utente: UTENTE, password: PASSWORD, adesso: ADESSO, connetti: finto.connetti, ...altro });

test('un messaggio di un altro finito nella posta inviata non è della persona: si salta, e i suoi destinatari restano', async (t) => {
  const casella = caselle();
  casella.Sent.push({ uid: 37, interna: fa(0.5), oggetto: 'Re: Ciao', da: [GIULIA], a: [IO, MARCO], struttura: '("TEXT" "PLAIN" ("CHARSET" "UTF-8") NIL NIL "7BIT" 20 1 NIL NIL NIL NIL)', parti: { 1: Buffer.from('SEGRETO-DI-GIULIA') } });
  const finto = await serverImap(t, { casella });
  const { messaggi } = await leggi(finto);
  assert.equal(JSON.stringify(messaggi).includes('SEGRETO-DI-GIULIA'), false);
  assert.equal(messaggi.length, 4);
  assert.ok(messaggi.some((m) => m.a.some((x) => x.includes('giulia.conti@globex.example'))), 'i messaggi veri a Giulia restano');
  // del messaggio di Giulia non si è chiesto nemmeno il testo
  assert.ok(finto.righe.filter((r) => /BODY\.PEEK/.test(r)).every((r) => !/\b37\b/.test(r.replace(/^\S+ UID FETCH /, '').split(' ')[0])));
});

// ----- le prove ------------------------------------------------------------------------------------------------

test('i messaggi inviati: dal più recente, il testo della persona pulito, i destinatari senza di lei', async (t) => {
  const finto = await serverImap(t);
  const { messaggi, cartella } = await leggi(finto);
  assert.equal(cartella, 'Sent');
  assert.deepEqual(messaggi.map((m) => [m.quando, m.oggetto, m.a]), [
    [fa(1), 'Re: Lunedì', ['Giulia Conti <giulia.conti@globex.example>']],
    [fa(2), 'Re: Perché no', ['Marco Ferri <marco.ferri@globex.example>']],
    [fa(3), 'Re: Proposta Initech', ['Paolo Riva <paolo.riva@initech.example>']],
    [fa(4), 'La proposta', ['Giulia Conti <giulia.conti@globex.example>', 'Tom Baker <tom.baker@acme.example>']],
  ]);
  // quoted-printable in ISO-8859-1, con l'a capo morbido; la citazione sotto «Il giorno … ha scritto:» non c'è; il
  // link e l'email nel testo tolti
  assert.equal(messaggi[0].testo, 'Ciao Giulia,\nper me va benissimo: ci sentiamo lunedì alle 10. Il documento è qui [link] e se serve scrivi a [email].\nUn abbraccio,\nAnna');
  // multipart/alternative: la parte di testo semplice, in base64 UTF-8; la firma («-- ») non c'è
  assert.equal(messaggi[1].testo, 'Grazie Marco!\nPerfetto così, procedo io.');
  // solo HTML: senza tag, stili e citazioni, con le entità
  assert.equal(messaggi[2].testo, 'Buongiorno Paolo,\n\nla proposta è pronta & firmata: la trovi qui.\nA presto');
  // con gli allegati: il testo dentro l'alternative, mai l'allegato di testo
  assert.equal(messaggi[3].testo, 'Ecco il file, dimmi se va.');

  const tutto = JSON.stringify(messaggi);
  for (const vietato of [...VIETATI, PASSWORD, 'Troppo vecchio', 'Promemoria', 'I: Vecchio', 'https://', 'globex.example.']) assert.equal(tutto.includes(vietato), false, vietato);
});

test('al server: solo la cartella della posta inviata, aperta con EXAMINE; del testo solo il primo pezzo, con BODY.PEEK', async (t) => {
  const finto = await serverImap(t);
  await leggi(finto);
  assert.ok(finto.comandi.every((c) => COMANDI_PERMESSI.includes(c)), finto.comandi.join(' '));
  assert.deepEqual(finto.aperte, ['EXAMINE Sent'], 'mai la posta in arrivo, mai SELECT');
  const fetch = finto.righe.filter((r) => / UID FETCH /i.test(r)).map((r) => r.replace(/^\S+ UID FETCH /, ''));
  assert.equal(fetch[0], '31:36 (UID ENVELOPE INTERNALDATE BODYSTRUCTURE)', 'la busta e la struttura di quelli nella finestra');
  // il testo: una richiesta per numero di parte, solo per i messaggi che contano (non quello a me stessa, non il vecchio)
  assert.deepEqual(fetch.slice(1).sort(), ['31 (UID BODY.PEEK[2.1]<0.8192>)', '32,34:36 (UID BODY.PEEK[1]<0.8192>)']);
  assert.ok(finto.righe.every((r) => !/BODY\[|RFC822|BINARY\[/i.test(r)), 'mai una lettura che segna i messaggi come letti');
  assert.equal(finto.righe.some((r) => /INBOX/.test(r) && !/LIST/.test(r)), false);
});

test('il tetto di messaggi e il taglio del testo', async (t) => {
  const finto = await serverImap(t);
  const due = await leggi(finto, { massimo: 2 });
  assert.deepEqual(due.messaggi.map((m) => m.oggetto), ['Re: Lunedì', 'Re: Perché no'], 'i due più recenti con un testo (l\'inoltro vuoto non conta)');
  const corti = await leggi(finto, { caratteri: 60 });
  for (const m of corti.messaggi) assert.ok(Array.from(m.testo).length <= 60, m.testo);
  assert.equal(Array.from(corti.messaggi[0].testo).length, 60);
  assert.match(corti.messaggi[0].testo, /^Ciao Giulia,\nper me va benissimo: .*…$/s);
  assert.equal(corti.messaggi.at(-1).testo, 'Ecco il file, dimmi se va.', 'un testo corto resta com\'è');
  // la finestra di giorni: con 2 giorni restano quelli degli ultimi due
  assert.deepEqual((await leggi(finto, { giorni: 2 })).messaggi.map((m) => m.oggetto), ['Re: Lunedì', 'Re: Perché no']);
});

test('senza la cartella della posta inviata lo dice, e non apre niente', async (t) => {
  const finto = await serverImap(t, { cartelle: [{ nome: 'INBOX' }, { nome: 'Archivio' }] });
  await assert.rejects(() => leggi(finto), (e) => e instanceof ErroreJarvis && /^Non trovo la cartella della posta inviata/.test(e.message) && !e.message.includes(UTENTE));
  assert.deepEqual(finto.aperte, []);
  assert.equal(finto.comandi.at(-1), 'LOGOUT', 'esce lo stesso');
});

test('la cartella inviata si riconosce anche dal nome; i limiti sbagliati si fermano prima di collegarsi', async (t) => {
  const casella = caselle();
  casella['Posta inviata'] = casella.Sent;
  delete casella.Sent;
  const finto = await serverImap(t, { cartelle: [{ nome: 'INBOX' }, { nome: 'Posta inviata' }], casella });
  const { messaggi, cartella } = await leggi(finto);
  assert.equal(cartella, 'Posta inviata');
  assert.equal(messaggi.length, 4);
  const prima = finto.connessioni();
  for (const sbagliato of [{ massimo: 0 }, { massimo: 101 }, { massimo: 1.5 }, { giorni: 0 }, { giorni: 91 }, { caratteri: 49 }, { caratteri: 2001 }, { porta: 143 }, { server: '127.0.0.1' }]) {
    await assert.rejects(() => leggi(finto, sbagliato), ErroreJarvis, JSON.stringify(sbagliato));
  }
  assert.equal(finto.connessioni(), prima, 'nessuna connessione per i limiti sbagliati');
  // la password sbagliata: l'errore non dice né l'utente né la password
  await assert.rejects(() => leggi(finto, { password: 'sbagliata-di-prova' }), (e) => e instanceof ErroreJarvis && /password per le app/.test(e.message) && !e.message.includes('sbagliata-di-prova') && !e.message.includes(UTENTE));
});

test('il client non manda una lettura che segna i messaggi come letti: solo BODY.PEEK', async (t) => {
  const finto = await serverImap(t);
  const cliente = new ClienteImap(finto.connetti(), { tempoMs: 5000 });
  await cliente.attendiSaluto();
  for (const elementi of ['(BODY[1])', '(UID BODY[TEXT])', '(body[])', '(RFC822)', '(RFC822.TEXT)', '(BINARY[1])', '(UID ENVELOPE BODY[HEADER])']) {
    await assert.rejects(() => cliente.comando('UID FETCH', ['1', elementi]), /solo con BODY\.PEEK/, elementi);
  }
  await assert.rejects(() => cliente.comando('UID FETCH', ['1', { stringa: 'BODY[1]' }]), /solo con BODY\.PEEK/);
  // queste non cambiano niente: partono
  for (const elementi of ['(UID BODY.PEEK[1]<0.100>)', '(RFC822.SIZE)', '(BINARY.PEEK[1])', '(UID ENVELOPE BODYSTRUCTURE)']) {
    assert.equal((await cliente.comando('UID FETCH', ['1', elementi])).stato, 'OK', elementi);
  }
  await cliente.esci();
  assert.equal(finto.righe.filter((r) => / UID FETCH /.test(r)).length, 4, 'al server sono arrivate solo le letture che non segnano');
});

test('la pulizia del testo: citazioni, intestazioni di risposte e inoltri, firma, link, email, spazi, taglio', () => {
  assert.equal(testoMio('Va bene.\r\n\r\nOn Mon, Mar 9, 2026 at 10:00 AM Giulia <g@globex.example> wrote:\r\n> no'), 'Va bene.');
  assert.equal(testoMio('Ok per me\n\nDa: Giulia Conti\nInviato: lunedì 9 marzo\nA: Anna\nOggetto: x\n\nsotto'), 'Ok per me');
  assert.equal(testoMio('Sì\n-----Original Message-----\nFrom: x'), 'Sì');
  assert.equal(testoMio('Giro a te\n\n---------- Messaggio inoltrato ---------\nDa: Paolo'), 'Giro a te');
  assert.equal(testoMio('Fatto\n________________________________\nDa: x'), 'Fatto');
  assert.equal(testoMio('Ciao\n-- \nAnna Verdi\nTel. 333'), 'Ciao');
  assert.equal(testoMio('a\n> citato\nb'), 'a\nb');
  assert.equal(testoMio('vedi www.esempio.example/x e <https://a.example/b>, scrivi a mailto:x.y@z.example'), 'vedi [link] e <[link]>, scrivi a [email]');
  assert.equal(testoMio('uno   due\t tre\n\n\n\nquattro\u00a0cinque'), 'uno due tre\n\nquattro cinque');
  assert.equal(testoMio('> solo una citazione'), '');
  const lungo = testoMio('parola '.repeat(100), 50);
  assert.ok(Array.from(lungo).length <= 50 && Array.from(lungo).length >= 45, lungo);
  assert.match(lungo, /^parola parola .*parola…$/);
});
