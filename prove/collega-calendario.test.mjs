// Prove del calendario collegato con l'indirizzo iCal privato: il file si legge in sola lettura e se ne tiene solo
// chi, quando e il titolo. Le ripetizioni, i fusi orari, le eccezioni e gli eventi annullati si contano bene.
//
// Persone, aziende e calendari sono INVENTATI. Il «calendario» è un piccolo server su 127.0.0.1: nessuna prova esce
// da questo computer.

import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { indirizzoCalendario, leggiCalendario, leggiIcs, provaCalendario } from '../lib/collega/calendario.mjs';
import { ErroreJarvis } from '../lib/errori.mjs';
import { normalizzaStorico } from '../lib/sbk/ingresso.mjs';

const ADESSO = new Date('2026-04-10T10:00:00Z');
const SEGRETO = 'TESTO-CHE-NON-DEVE-USCIRE';
const PEZZO_SEGRETO = 'segreto-a1b2c3d4';

const ICS = [
  'BEGIN:VCALENDAR',
  'VERSION:2.0',
  'PRODID:-//Prova//Calendario finto//IT',
  'X-WR-CALNAME:anna.verdi@studio.example',
  'X-WR-TIMEZONE:Europe/Rome',
  'BEGIN:VTIMEZONE',
  'TZID:Europe/Rome',
  'BEGIN:STANDARD',
  'DTSTART:19701025T030000',
  'TZOFFSETFROM:+0200',
  'TZOFFSETTO:+0100',
  'END:STANDARD',
  'END:VTIMEZONE',
  // una riunione semplice, in UTC, con quello che non deve uscire
  'BEGIN:VEVENT',
  'UID:evento-uno@calendario.example',
  'DTSTAMP:20260301T000000Z',
  'DTSTART:20260320T140000Z',
  'DTEND:20260320T150000Z',
  'SUMMARY:Budget\\, piano\\; revisione \\\\ Q2',
  `DESCRIPTION:${SEGRETO}`,
  `LOCATION:${SEGRETO}`,
  `URL:https://riunioni.example/${SEGRETO}`,
  `ATTACH:https://file.example/${SEGRETO}`,
  'ORGANIZER;CN=Anna Verdi:mailto:anna.verdi@studio.example',
  'ATTENDEE;CN="Conti, Giulia";PARTSTAT=ACCEPTED:mailto:Giulia.Conti@globex.example',
  'ATTENDEE;CUTYPE=INDIVIDUAL;CN=marco.ferri@globex.example:mailto:marco.ferri@globex.example',
  'ATTENDEE;CUTYPE=ROOM;CN=Sala Grande:mailto:sala.grande@risorse.example',
  'ATTENDEE;CN=Sala del calendario:mailto:c_1234@resource.calendar.google.com',
  'ATTENDEE;CN=Anna Verdi:mailto:anna.verdi@studio.example',
  'BEGIN:VALARM',
  'ACTION:DISPLAY',
  `DESCRIPTION:${SEGRETO}`,
  'TRIGGER:-PT10M',
  'END:VALARM',
  'END:VEVENT',
  // ogni martedì e giovedì alle 10 di Roma, 16 volte: in mezzo cambia l'ora legale (29 marzo)
  'BEGIN:VEVENT',
  'UID:settimanale@calendario.example',
  'DTSTART;TZID=Europe/Rome:20260303T100000',
  'DTEND;TZID=Europe/Rome:20260303T103000',
  'RRULE:FREQ=WEEKLY;BYDAY=TU,TH;COUNT=16',
  'EXDATE;TZID=Europe/Rome:20260324T100000',
  'SUMMARY:Punto settimanale',
  'ATTENDEE;CN=Tom Baker:mailto:tom.baker@acme.example',
  'END:VEVENT',
  // una volta spostata (e con un invitato in più)
  'BEGIN:VEVENT',
  'UID:settimanale@calendario.example',
  'RECURRENCE-ID;TZID=Europe/Rome:20260326T100000',
  'DTSTART;TZID=Europe/Rome:20260326T150000',
  'DTEND;TZID=Europe/Rome:20260326T160000',
  'SUMMARY:Punto settimanale (spostato)',
  'ATTENDEE;CN=Tom Baker:mailto:tom.baker@acme.example',
  'ATTENDEE;CN=Paolo Riva:mailto:paolo.riva@initech.example',
  'END:VEVENT',
  // una volta annullata
  'BEGIN:VEVENT',
  'UID:settimanale@calendario.example',
  'RECURRENCE-ID;TZID=Europe/Rome:20260402T100000',
  'DTSTART;TZID=Europe/Rome:20260402T100000',
  'STATUS:CANCELLED',
  'SUMMARY:Punto settimanale',
  'END:VEVENT',
  // il secondo martedì e l'ultimo venerdì del mese
  'BEGIN:VEVENT',
  'UID:mensile@calendario.example',
  'DTSTART:20260130T160000Z',
  'DURATION:PT45M',
  'RRULE:FREQ=MONTHLY;BYDAY=2TU,-1FR',
  'SUMMARY:Revisione mensile',
  'ATTENDEE:mailto:giulia.conti@globex.example',
  'END:VEVENT',
  // un giorno sì e uno no, fino al 7 aprile compreso
  'BEGIN:VEVENT',
  'UID:ogni-due-giorni@calendario.example',
  'DTSTART:20260401T070000Z',
  'DTEND:20260401T071500Z',
  'RRULE:FREQ=DAILY;INTERVAL=2;UNTIL=20260407T235959Z',
  'SUMMARY:Allineamento',
  'ATTENDEE;CN=Marco Ferri:mailto:marco.ferri@globex.example',
  'END:VEVENT',
  // ogni due settimane dal 2024: si salta avanti senza perdere il passo
  'BEGIN:VEVENT',
  'UID:quindicinale@calendario.example',
  'DTSTART:20240103T080000Z',
  'DTEND:20240103T090000Z',
  'RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=WE',
  'SUMMARY:Quindicinale',
  'ATTENDEE;CN=Chiara Fontana:mailto:chiara.fontana@mail.example',
  'END:VEVENT',
  // fusi di Windows, descrittivi, con il prefisso di Mozilla, sconosciuti, e senza fuso
  'BEGIN:VEVENT',
  'UID:windows@calendario.example',
  'DTSTART;TZID=W. Europe Standard Time:20260401T090000',
  'DTEND;TZID=W. Europe Standard Time:20260401T100000',
  'SUMMARY:Da Outlook',
  'ATTENDEE;CN=Lucia Bianchi:mailto:lucia.bianchi@mail.example',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'UID:descrittivo@calendario.example',
  'DTSTART;TZID="(UTC+01:00) Amsterdam, Berlin, Bern, Rome, Stockholm, Vienna":20260403T100000',
  'DTEND;TZID="(UTC+01:00) Amsterdam, Berlin, Bern, Rome, Stockholm, Vienna":20260403T110000',
  'SUMMARY:Da Outlook con le città',
  'ATTENDEE;CN=Lucia Bianchi:mailto:lucia.bianchi@mail.example',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'UID:mozilla@calendario.example',
  'DTSTART;TZID=/mozilla.org/20050126_1/America/New_York:20260403T090000',
  'DTEND;TZID=/mozilla.org/20050126_1/America/New_York:20260403T093000',
  'SUMMARY:Chiamata con New York',
  'ATTENDEE;CN=Tom Baker:mailto:tom.baker@acme.example',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'UID:sconosciuto@calendario.example',
  'DTSTART;TZID=Fuso Inventato:20260402T150000',
  'SUMMARY:Fuso che non esiste',
  'ATTENDEE;CN=Tom Baker:mailto:tom.baker@acme.example',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'UID:senza-fuso@calendario.example',
  'DTSTART:20260406T110000',
  'DTEND:20260406T113000',
  'SUMMARY:Senza fuso',
  'ATTENDEE;CN=Tom Baker:mailto:tom.baker@acme.example',
  'END:VEVENT',
  // tutto il giorno, annullato, troppo vecchio, troppo avanti: fuori
  'BEGIN:VEVENT',
  'UID:tutto-il-giorno@calendario.example',
  'DTSTART;VALUE=DATE:20260405',
  'DTEND;VALUE=DATE:20260406',
  'SUMMARY:Ferie',
  'ATTENDEE;CN=Tom Baker:mailto:tom.baker@acme.example',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'UID:annullato@calendario.example',
  'DTSTART:20260408T090000Z',
  'STATUS:CANCELLED',
  'SUMMARY:Annullata',
  'ATTENDEE;CN=Tom Baker:mailto:tom.baker@acme.example',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'UID:vecchio@calendario.example',
  'DTSTART:20250101T090000Z',
  'SUMMARY:Vecchia',
  'ATTENDEE;CN=Tom Baker:mailto:tom.baker@acme.example',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'UID:lontano@calendario.example',
  'DTSTART:20260530T090000Z',
  'SUMMARY:Lontana',
  'ATTENDEE;CN=Tom Baker:mailto:tom.baker@acme.example',
  'END:VEVENT',
  // senza invitati, con un titolo lungo che va a capo
  'BEGIN:VEVENT',
  'UID:focus@calendario.example',
  'DTSTART:20260409T130000Z',
  'DTEND:20260409T150000Z',
  'SUMMARY:Lavoro concentrato sulla città nuova con un titolo che va a',
  '  capo',
  'END:VEVENT',
  'END:VCALENDAR',
  '',
].join('\r\n');

test('l\'indirizzo del calendario: https e webcal sì, il resto no; 127.0.0.1 solo per le prove', () => {
  assert.equal(indirizzoCalendario('webcal://calendario.example/privato/abc.ics'), 'https://calendario.example/privato/abc.ics');
  assert.equal(indirizzoCalendario('  https://calendario.example/abc.ics#x  '), 'https://calendario.example/abc.ics');
  const segreto = `https://calendario.example/${PEZZO_SEGRETO}/basic.ics`;
  for (const sbagliato of [
    'http://calendario.example/abc.ics', 'ftp://calendario.example/abc.ics', 'javascript:alert(1)', 'calendario.example/abc.ics', '',
    `https://utente:${PEZZO_SEGRETO}@calendario.example/abc.ics`, `https://calendario.example/${'x'.repeat(3000)}`, `${segreto} altro testo`,
    'http://127.0.0.1:9/x.ics', 'http://localhost:9/x.ics',
  ]) {
    assert.throws(() => indirizzoCalendario(sbagliato), (e) => e instanceof ErroreJarvis && !e.message.includes(PEZZO_SEGRETO), sbagliato.slice(0, 60));
  }
  assert.throws(() => indirizzoCalendario(null), ErroreJarvis);
  assert.equal(indirizzoCalendario('http://127.0.0.1:9/x.ics', { perProva: true }), 'http://127.0.0.1:9/x.ics');
  assert.throws(() => indirizzoCalendario('http://localhost:9/x.ics', { perProva: true }), ErroreJarvis);
  assert.throws(() => indirizzoCalendario('http://127.0.0.1:9/x.ics', { perProva: 'sì' }), ErroreJarvis);
});

test('il file iCal: ripetizioni, eccezioni, volte spostate e annullate, fusi orari; solo chi, quando e titolo', () => {
  const { riunioni, nome, proprietario } = leggiIcs(ICS, { adesso: ADESSO, settimane: 4 });
  assert.equal(nome, 'anna.verdi@studio.example');
  assert.equal(proprietario, 'anna.verdi@studio.example');

  // la riunione semplice: il proprietario non è fra i partecipanti, sale e risorse nemmeno
  const uno = riunioni.find((r) => r.id === 'evento-uno@calendario.example');
  assert.deepEqual(uno, {
    id: 'evento-uno@calendario.example', titolo: 'Budget, piano; revisione \\ Q2', inizio: '2026-03-20T14:00:00.000Z', minuti: 60,
    partecipanti: [{ nome: 'Conti, Giulia', email: 'giulia.conti@globex.example' }, { nome: '', email: 'marco.ferri@globex.example' }],
  });

  // la settimanale: le 10 di Roma sono le 9 UTC prima del 29 marzo e le 8 dopo; il 24 è tolto, il 26 spostato, il 2 annullato
  const settimanale = riunioni.filter((r) => r.id.startsWith('settimanale@'));
  assert.deepEqual(settimanale.map((r) => [r.inizio, r.titolo, r.minuti]), [
    ['2026-03-17T09:00:00.000Z', 'Punto settimanale', 30],
    ['2026-03-19T09:00:00.000Z', 'Punto settimanale', 30],
    ['2026-03-26T14:00:00.000Z', 'Punto settimanale (spostato)', 60],
    ['2026-03-31T08:00:00.000Z', 'Punto settimanale', 30],
    ['2026-04-07T08:00:00.000Z', 'Punto settimanale', 30],
    ['2026-04-09T08:00:00.000Z', 'Punto settimanale', 30],
    ['2026-04-14T08:00:00.000Z', 'Punto settimanale', 30],
    ['2026-04-16T08:00:00.000Z', 'Punto settimanale', 30],
    ['2026-04-21T08:00:00.000Z', 'Punto settimanale', 30],
    ['2026-04-23T08:00:00.000Z', 'Punto settimanale', 30],
  ]);
  // ogni volta ha il suo id, stabile: la volta spostata tiene quello dell'orario di prima
  assert.equal(settimanale[0].id, 'settimanale@calendario.example_20260317T090000Z');
  assert.equal(settimanale[2].id, 'settimanale@calendario.example_20260326T090000Z');
  assert.deepEqual(settimanale[2].partecipanti.map((p) => p.email), ['tom.baker@acme.example', 'paolo.riva@initech.example']);

  assert.deepEqual(riunioni.filter((r) => r.id.startsWith('mensile@')).map((r) => [r.inizio, r.minuti]), [['2026-03-27T16:00:00.000Z', 45], ['2026-04-14T16:00:00.000Z', 45]]);
  assert.deepEqual(riunioni.filter((r) => r.id.startsWith('ogni-due-giorni@')).map((r) => r.inizio), ['2026-04-01T07:00:00.000Z', '2026-04-03T07:00:00.000Z', '2026-04-05T07:00:00.000Z', '2026-04-07T07:00:00.000Z']);
  assert.deepEqual(riunioni.filter((r) => r.id.startsWith('quindicinale@')).map((r) => r.inizio), ['2026-03-25T08:00:00.000Z', '2026-04-08T08:00:00.000Z', '2026-04-22T08:00:00.000Z']);

  // i fusi: Windows e i nomi descrittivi di Outlook, il prefisso di Mozilla, il fuso del calendario, quello di questo computer
  assert.equal(riunioni.find((r) => r.id === 'windows@calendario.example').inizio, '2026-04-01T07:00:00.000Z');
  assert.equal(riunioni.find((r) => r.id === 'descrittivo@calendario.example').inizio, '2026-04-03T08:00:00.000Z');
  assert.equal(riunioni.find((r) => r.id === 'mozilla@calendario.example').inizio, '2026-04-03T13:00:00.000Z');
  assert.equal(riunioni.find((r) => r.id === 'senza-fuso@calendario.example').inizio, '2026-04-06T09:00:00.000Z');
  const sconosciuto = riunioni.find((r) => r.id === 'sconosciuto@calendario.example');
  assert.equal(sconosciuto.inizio, new Date(2026, 3, 2, 15, 0, 0).toISOString());
  assert.equal(sconosciuto.minuti, 30, 'senza fine: mezz\'ora');

  // fuori: tutto il giorno, annullate, troppo vecchie o troppo avanti
  for (const fuori of ['tutto-il-giorno@', 'annullato@', 'vecchio@', 'lontano@']) assert.equal(riunioni.some((r) => r.id.startsWith(fuori)), false, fuori);

  // senza invitati resta, con il titolo rimesso insieme
  assert.deepEqual(riunioni.find((r) => r.id === 'focus@calendario.example'), {
    id: 'focus@calendario.example', titolo: 'Lavoro concentrato sulla città nuova con un titolo che va a capo', inizio: '2026-04-09T13:00:00.000Z', minuti: 120, partecipanti: [],
  });

  // in ordine, e nient'altro che chi, quando e titolo
  assert.deepEqual(riunioni.map((r) => r.inizio), [...riunioni.map((r) => r.inizio)].sort());
  for (const r of riunioni) assert.deepEqual(Object.keys(r), ['id', 'titolo', 'inizio', 'minuti', 'partecipanti']);
  const tutto = JSON.stringify(riunioni);
  for (const vietato of [SEGRETO, 'https://', 'Sala', 'resource.calendar', 'anna.verdi']) assert.equal(tutto.includes(vietato), false, vietato);
  assert.equal(riunioni.length, 1 + 10 + 2 + 4 + 3 + 5 + 1);

  // lo storico per SBK le prende tutte (quelle con almeno un invitato), senza scartarne nessuna
  const conPersone = riunioni.filter((r) => r.partecipanti.length > 0);
  const esito = normalizzaStorico({ riunioni: conPersone }, ADESSO);
  assert.deepEqual([esito.tenute.riunioni, esito.scartate], [conPersone.length, 0]);

  // a capo solo con LF: lo stesso
  assert.deepEqual(leggiIcs(ICS.replace(/\r\n/g, '\n'), { adesso: ADESSO, settimane: 4 }).riunioni, riunioni);
});

test('la finestra: le settimane indietro e i giorni avanti; le regole che non si contano danno solo la prima volta', () => {
  const corta = leggiIcs(ICS, { adesso: ADESSO, settimane: 1, avanti: 0 }).riunioni;
  assert.ok(corta.every((r) => r.inizio >= '2026-04-03T10:00:00.000Z' && r.inizio <= '2026-04-10T10:00:00.000Z'));
  assert.deepEqual(corta.filter((r) => r.id.startsWith('settimanale@')).map((r) => r.inizio), ['2026-04-07T08:00:00.000Z', '2026-04-09T08:00:00.000Z']);
  assert.throws(() => leggiIcs(ICS, { adesso: ADESSO, settimane: 0 }), /da 1 a 104/);
  assert.throws(() => leggiIcs(ICS, { adesso: ADESSO, avanti: 40 }), /da 0 a 31/);

  const strana = [
    'BEGIN:VCALENDAR',
    'BEGIN:VEVENT', 'UID:ore@calendario.example', 'DTSTART:20260401T090000Z', 'RRULE:FREQ=HOURLY;COUNT=5', 'SUMMARY:Ogni ora', 'ATTENDEE:mailto:a@b.example', 'END:VEVENT',
    'BEGIN:VEVENT', 'UID:anno@calendario.example', 'DTSTART:20250407T090000Z', 'RRULE:FREQ=YEARLY', 'SUMMARY:Ogni anno', 'ATTENDEE:mailto:a@b.example', 'END:VEVENT',
    'BEGIN:VEVENT', 'UID:fine-mese@calendario.example', 'DTSTART:20260131T090000Z', 'RRULE:FREQ=MONTHLY;COUNT=4', 'SUMMARY:Il 31', 'ATTENDEE:mailto:a@b.example', 'END:VEVENT',
    'BEGIN:VEVENT', 'DTSTART:20260402T090000Z', 'SUMMARY:Senza UID', 'ATTENDEE:mailto:a@b.example', 'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');
  const r = leggiIcs(strana, { adesso: ADESSO }).riunioni;
  // FREQ=HOURLY non si conta: resta la prima volta, con l'id di una volta della serie
  assert.deepEqual(r.filter((x) => x.titolo === 'Ogni ora').map((x) => [x.id, x.inizio]), [['ore@calendario.example_20260401T090000Z', '2026-04-01T09:00:00.000Z']]);
  assert.deepEqual(r.filter((x) => x.titolo === 'Ogni anno').map((x) => x.inizio), ['2026-04-07T09:00:00.000Z']);
  // il 31 del mese: aprile non ce l'ha, e il conto (4 volte: gennaio, marzo, maggio, luglio) non arriva oltre
  assert.deepEqual(r.filter((x) => x.titolo === 'Il 31').map((x) => x.inizio), ['2026-03-31T09:00:00.000Z']);
  assert.match(r.find((x) => x.titolo === 'Senza UID').id, /^senza-uid-[0-9a-f]{16}$/);
  assert.deepEqual(leggiIcs('BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n', { adesso: ADESSO }), { riunioni: [], nome: null, proprietario: null });
});

/** Un piccolo server su 127.0.0.1 che fa da calendario. */
async function calendarioFinto(t) {
  const chiamate = [];
  const server = http.createServer((req, res) => {
    chiamate.push(`${req.method} ${req.url}`);
    if (req.url === `/${PEZZO_SEGRETO}/basic.ics`) {
      res.writeHead(200, { 'content-type': 'text/calendar; charset=utf-8' });
      res.end(`﻿${ICS}`);
    } else if (req.url === '/vecchio') {
      res.writeHead(302, { location: `/${PEZZO_SEGRETO}/basic.ics` });
      res.end();
    } else if (req.url === '/fuori') {
      res.writeHead(302, { location: 'http://calendario.example/x.ics' });
      res.end();
    } else if (req.url === '/pagina') {
      res.writeHead(200, { 'content-type': 'text/html' });
      res.end('<html><body>Accedi</body></html>');
    } else if (req.url === '/grande') {
      res.writeHead(200, { 'content-type': 'text/calendar' });
      res.end(`BEGIN:VCALENDAR\r\n${'X-RIEMPITIVO:xxxxxxxxxx\r\n'.repeat(200)}END:VCALENDAR\r\n`);
    } else if (req.url === '/lento') {
      // non risponde mai
    } else if (req.url === '/rotto') {
      res.writeHead(500);
      res.end();
    } else {
      res.writeHead(404);
      res.end();
    }
  });
  await new Promise((risolvi) => server.listen(0, '127.0.0.1', risolvi));
  t.after(() => new Promise((risolvi) => {
    server.closeAllConnections();
    server.close(risolvi);
  }));
  return { base: `http://127.0.0.1:${server.address().port}`, chiamate };
}

test('prova e lettura del calendario da un indirizzo: solo GET, la forma dello storico, i rimandi', async (t) => {
  const { base, chiamate } = await calendarioFinto(t);
  const prova = await provaCalendario({ indirizzo: `${base}/${PEZZO_SEGRETO}/basic.ics`, adesso: ADESSO, perProva: true });
  assert.deepEqual(prova, { ok: true, eventi: 26, nome: 'anna.verdi@studio.example' });

  const letto = await leggiCalendario({ indirizzo: `${base}/vecchio`, settimane: 4, adesso: ADESSO, perProva: true });
  assert.equal(letto.proprietario, 'anna.verdi@studio.example');
  assert.equal(letto.riunioni.length, 26);
  assert.equal(normalizzaStorico({ riunioni: letto.riunioni.filter((r) => r.partecipanti.length) }, ADESSO).scartate, 0);
  assert.ok(chiamate.every((c) => c.startsWith('GET ')), 'verso il calendario solo letture');
  assert.deepEqual(chiamate.slice(-2), ['GET /vecchio', `GET /${PEZZO_SEGRETO}/basic.ics`]);

  // senza il permesso esplicito delle prove, 127.0.0.1 in http non passa
  await assert.rejects(() => provaCalendario({ indirizzo: `${base}/${PEZZO_SEGRETO}/basic.ics`, adesso: ADESSO }), ErroreJarvis);
});

test('gli errori del calendario dicono cosa fare, senza mai l\'indirizzo dentro', async (t) => {
  const { base, chiamate } = await calendarioFinto(t);
  const senzaSegreto = (re) => (e) => e instanceof ErroreJarvis && re.test(e.message) && !e.message.includes(PEZZO_SEGRETO) && !e.message.includes('127.0.0.1');
  const prova = (percorso, extra = {}) => provaCalendario({ indirizzo: `${base}${percorso}`, adesso: ADESSO, perProva: true, ...extra });
  await assert.rejects(() => prova(`/${PEZZO_SEGRETO}/sparito.ics`), senzaSegreto(/non vale più[\s\S]*Copialo di nuovo/));
  await assert.rejects(() => prova('/pagina'), senzaSegreto(/non c'è un calendario in formato iCal/));
  await assert.rejects(() => prova('/rotto'), senzaSegreto(/codice 500/));
  await assert.rejects(() => prova('/grande', { massimoByte: 1000 }), senzaSegreto(/troppo grande/));
  await assert.rejects(() => prova('/lento', { tempoMs: 300 }), senzaSegreto(/non ha risposto in tempo/));
  const prima = chiamate.length;
  await assert.rejects(() => prova('/fuori'), senzaSegreto(/pagina non sicura/));
  assert.deepEqual(chiamate.slice(prima), ['GET /fuori'], 'il rimando verso http fuori da qui non si segue');

  // un server che non c'è più
  const spento = http.createServer();
  await new Promise((risolvi) => spento.listen(0, '127.0.0.1', risolvi));
  const porta = spento.address().port;
  await new Promise((risolvi) => spento.close(risolvi));
  await assert.rejects(() => provaCalendario({ indirizzo: `http://127.0.0.1:${porta}/${PEZZO_SEGRETO}.ics`, perProva: true }), senzaSegreto(/non risponde/));
});
