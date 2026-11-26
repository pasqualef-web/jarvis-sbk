// Prove delle viste del pannello: funzioni pure, niente browser.
// Si lanciano con: node --test prove/viste.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as V from '../pannello/pubblico/viste.js';

// Le ore si mostrano nell'ora locale: qui la fissiamo, così «10:30» vale su ogni macchina.
process.env.TZ = 'Europe/Rome';

const percorso = (relativo) => fileURLToPath(new URL(relativo, import.meta.url));
const leggi = (relativo) => readFileSync(percorso(relativo), 'utf8');
const tutto = () => JSON.parse(leggi('./finti/tutto.json'));

const ADESSO = '2026-03-12T09:18:00.000Z';
const ORA_ITALIANA = new Date(ADESSO).getHours() === 10; // falso solo se la macchina ignora TZ

const due = (n) => String(n).padStart(2, '0');
const oraLocale = (iso) => {
  const d = new Date(iso);
  return `${due(d.getHours())}:${due(d.getMinutes())}`;
};

// ───────────── attrezzi ─────────────

const ENTITA = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" };

/** Il testo che si legge: via i tag, entità rimesse in chiaro. */
function leggibile(html) {
  return html.replace(/<[^>]*>/g, ' ').replace(/&(amp|lt|gt|quot|#39);/g, (e) => ENTITA[e]).replace(/\s+/g, ' ');
}

function conta(html, pezzo) {
  return html.split(pezzo).length - 1;
}

function tag(html) {
  return html.match(/<[A-Za-z/!][^>]*>/g) || [];
}

const TAG_PERMESSI = new Set(['a', 'article', 'button', 'circle', 'dd', 'details', 'div', 'dl', 'dt', 'h1', 'h2', 'h3',
  'h4', 'header', 'i', 'input', 'label', 'li', 'ol', 'p', 'path', 'q', 'rect', 's', 'section', 'span', 'strong',
  'summary', 'svg', 'textarea', 'time', 'ul']);

/**
 * Controlla che l'HTML non possa eseguire niente né portare stili in linea:
 * solo i tag che le viste usano, nessun attributo style o on…, indirizzi solo interni (#…) o mailto:.
 * I valori degli attributi stanno sempre fra virgolette doppie e le virgolette dei dati sono protette,
 * quindi tolti i valori resta solo quello che le viste hanno scritto di loro.
 */
function controllaSicuro(html, dove = '') {
  for (const t of tag(html)) {
    const nome = /^<\/?([A-Za-z0-9!]+)/.exec(t)[1].toLowerCase();
    assert.ok(TAG_PERMESSI.has(nome), `${dove}: tag non previsto ${t.slice(0, 80)}`);
    const senzaValori = t.replace(/"[^"]*"/g, '""');
    assert.doesNotMatch(senzaValori, /[\s"]style\s*=/i, `${dove}: attributo style in ${t.slice(0, 80)}`);
    assert.doesNotMatch(senzaValori, /[\s"]on[a-z]+\s*=/i, `${dove}: gestore in linea in ${t.slice(0, 80)}`);
    assert.doesNotMatch(senzaValori, /[\s"]srcdoc\s*=|[\s"]src\s*=/i, `${dove}: attributo src in ${t.slice(0, 80)}`);
    assert.doesNotMatch(senzaValori, /'/, `${dove}: apice fuori da un valore in ${t.slice(0, 80)}`);
    for (const m of t.matchAll(/\shref="([^"]*)"/g)) {
      assert.match(m[1], /^(#|mailto:)/, `${dove}: indirizzo non permesso ${m[1].slice(0, 80)}`);
    }
  }
  assert.doesNotMatch(html, /<script/i, `${dove}: tag script`);
  assert.doesNotMatch(html, /<img/i, `${dove}: tag img`);
  assert.doesNotMatch(html, /<iframe/i, `${dove}: tag iframe`);
}

const PERSONA_MARIO = {
  id: 'person_3f9a1c',
  nome: 'Mario Rossi',
  azienda: 'Acme',
  email: 'mario.rossi@acme.example',
  punteggio: 72.4,
  ultimoContatto: '2026-03-10',
  conteggi: [
    { etichetta: 'Email', numero: 41, unita: 'threads' },
    { etichetta: 'Meetings', numero: 6, unita: 'events' },
    { etichetta: 'Attio notes', numero: 3, unita: '' },
  ],
  alias: ['mario.rossi@acme.example', 'm.rossi@acme.example'],
  storia: {
    cerchia: 'active',
    ruoli: [
      { valore: 'Head of Partnerships', azienda: 'Acme', fonte: 'email signature', affidabilita: 0.88, da: '2026-01-01' },
      { valore: 'Sales lead', azienda: 'Acme', fonte: 'crm', affidabilita: 0.85, da: '2024-03-01', a: '2025-12-31',
        sostituitoDa: 'Head of Partnerships' },
    ],
    promesse: [
      { testo: 'Send the pilot proposal by Friday', di: 'Mario Rossi', scadenza: '2026-03-13', fonte: 'recording',
        citazione: 'we can send you the pilot proposal by Friday', aperta: true },
      { testo: 'Share the site list', di: 'Mario Rossi', fonte: 'email', aperta: false },
    ],
    contatti: [
      { quando: '2026-03-10', fonte: 'email', titolo: 'Pilot, next steps' },
      { quando: '2026-03-02', fonte: 'recording', titolo: 'Acme pilot review' },
    ],
    settimane: [0, 1, 3, 2, 0, 0, 1, 4, 6, 2, 1, 0, 0, 2, 3, 1, 0, 2],
  },
};

const COLLEGATI_MARIO = { bozze: ['bz_mario'], task: ['task_31d7c2', 'ES-15'], riunioni: [] };

function tutteLeViste(dati, adesso, ui = {}) {
  const idTask = (dati.task || []).map((t) => t && t.id);
  const aperta = { ...ui, aperti: idTask };
  return {
    barra: V.barra(dati, adesso, 'oggi', ui),
    oggi: V.vistaOggi(dati, adesso, ui),
    rispondere: V.vistaRispondere(dati, adesso, ui),
    task: V.vistaTask(dati, adesso, aperta),
    persone: V.vistaPersone(dati, adesso, ui),
    chat: V.vistaChat(dati, adesso),
  };
}

// ───────────── protezione e attrezzi ─────────────

test('esc protegge i cinque caratteri pericolosi e regge i valori vuoti', () => {
  assert.equal(V.esc('<script>alert(1)</script>'), '&lt;script&gt;alert(1)&lt;/script&gt;');
  assert.equal(V.esc('"><img src=x onerror=alert(1)>'), '&quot;&gt;&lt;img src=x onerror=alert(1)&gt;');
  assert.equal(V.esc("Tom & 'Jerry'"), 'Tom &amp; &#39;Jerry&#39;');
  assert.equal(V.esc(null), '');
  assert.equal(V.esc(undefined), '');
  assert.equal(V.esc(72.4), '72.4');
});

test('coloreSicuro accetta solo #rrggbb', () => {
  assert.equal(V.coloreSicuro('#22C55E'), '#22c55e');
  assert.equal(V.coloreSicuro('#3b82f6'), '#3b82f6');
  for (const cattivo of ['red', '#fff', '#22c55e;background:url(x)', 'rgb(1,2,3)', '', null, 12, '#22c55eff',
    'var(--x)', '#22c55g']) {
    assert.equal(V.coloreSicuro(cattivo), '#22c55e', String(cattivo));
  }
  assert.equal(V.testoSu('#22c55e'), '#06130b');
  assert.equal(V.testoSu('#1e3a8a'), '#ffffff');
  assert.equal(V.testoSu('non un colore'), '#06130b');
});

test('iniziali, numeri, larghezze e livelli', () => {
  assert.equal(V.iniziali('Mario Rossi'), 'MR');
  assert.equal(V.iniziali('giulia'), 'G');
  assert.equal(V.iniziali('Anna Maria De Santis'), 'AS');
  assert.equal(V.iniziali(''), '?');
  assert.equal(V.numero(72.4), '72,4');
  assert.equal(V.numero(2.1), '2,1');
  assert.equal(V.numero(81), '81');
  assert.equal(V.numero(72.4, 0), '72');
  assert.equal(V.numero('x'), '');
  assert.equal(V.classeLarghezza(72.4), 'w-70');
  assert.equal(V.classeLarghezza(0), 'w-0');
  assert.equal(V.classeLarghezza(180), 'w-100');
  assert.equal(V.classeLarghezza(-3), 'w-0');
  assert.equal(V.classeLarghezza(NaN), 'w-0');
  assert.deepEqual([0, 1, 2, 3, 4, 9].map(V.livelloSettimana), [0, 1, 2, 2, 3, 3]);
  assert.equal(V.idDom('bozza', 'bz 1"><x'), 'bozza-bz_1___x');
});

// ───────────── date in italiano ─────────────

test('le date escono in italiano con un adesso fisso', () => {
  assert.equal(V.dataLunga('2026-03-12'), 'giovedì 12 marzo');
  assert.equal(V.dataLunga('2026-03-10', true), 'martedì 10 marzo 2026');
  assert.equal(V.dataLunga('2026-01-01'), 'giovedì 1 gennaio');
  assert.equal(V.dataBreve('2026-02-27'), '27 feb 2026');
  assert.equal(V.dataBreve('non una data'), 'non una data');

  assert.equal(V.giorniFa('2026-03-12', ADESSO), 'oggi');
  assert.equal(V.giorniFa('2026-03-11', ADESSO), 'ieri');
  assert.equal(V.giorniFa('2026-03-10', ADESSO), '2 giorni fa');
  assert.equal(V.giorniFa('2026-02-03', ADESSO), '5 settimane fa');
  assert.equal(V.giorniFa('2026-01-22', ADESSO), '7 settimane fa');
  assert.equal(V.giorniFa('2025-09-01', ADESSO), '6 mesi fa');
  assert.equal(V.giorniFa('2026-03-13', ADESSO), 'domani');
  assert.equal(V.giorniFa('2026-03-16', ADESSO), 'tra 4 giorni');

  assert.equal(V.tempoFa('2026-03-12T09:17:40.000Z', ADESSO), 'adesso');
  assert.equal(V.tempoFa('2026-03-12T09:16:00.000Z', ADESSO), '2 min fa');
  assert.equal(V.tempoFa('2026-03-12T08:01:10.000Z', ADESSO), '1 ora fa');
  assert.equal(V.tempoFa('2026-03-11T16:40:00.000Z', ADESSO), 'ieri');
  assert.equal(V.tempoFa('2026-03-10T15:05:00.000Z', ADESSO), '2 giorni fa');

  assert.equal(V.traQuanto('2026-03-12T09:30:00.000Z', ADESSO), 'tra 12 minuti');
  assert.equal(V.traQuanto('2026-03-12T09:19:00.000Z', ADESSO), 'tra 1 minuto');
  assert.equal(V.traQuanto('2026-03-12T10:08:00.000Z', ADESSO), 'tra 50 minuti');
  assert.equal(V.traQuanto('2026-03-12T10:23:00.000Z', ADESSO), 'tra 1 ora e 5 min');
  assert.equal(V.traQuanto('2026-03-12T09:18:00.000Z', ADESSO), 'comincia adesso');
  assert.equal(V.traQuanto('2026-03-12T09:13:00.000Z', ADESSO), 'cominciata da 5 minuti');
  assert.equal(V.traBreve('2026-03-12T09:21:00.000Z', ADESSO), 'tra 3 min');
  assert.equal(V.traBreve('2026-03-12T09:10:00.000Z', ADESSO), 'a momenti');
  assert.equal(V.minutiA('2026-03-12T09:30:00.000Z', ADESSO), 12);

  assert.equal(V.scadenzaTesto('2026-03-12', ADESSO), 'scade oggi');
  assert.equal(V.scadenzaTesto('2026-03-13', ADESSO), 'scade domani');
  assert.equal(V.scadenzaTesto('2026-03-10', ADESSO), 'scaduto da 2 giorni');
  assert.equal(V.scadenzaTesto('2026-03-17', ADESSO), 'entro martedì 17 marzo');

  assert.equal(V.ora('2026-03-12T09:30:00.000Z'), oraLocale('2026-03-12T09:30:00.000Z'));
  assert.equal(V.fascia('2026-03-12T09:30:00.000Z', 30),
    `${oraLocale('2026-03-12T09:30:00.000Z')}-${oraLocale('2026-03-12T10:00:00.000Z')}`);
  assert.equal(V.oraMessaggio('2026-03-12T09:12:10.000Z', ADESSO), oraLocale('2026-03-12T09:12:10.000Z'));
  assert.equal(V.oraMessaggio('2026-03-11T17:02:00.000Z', ADESSO), `ieri ${oraLocale('2026-03-11T17:02:00.000Z')}`);
  if (ORA_ITALIANA) {
    assert.equal(V.fascia('2026-03-12T09:30:00.000Z', 30), '10:30-11:00');
    assert.equal(V.ora(ADESSO), '10:18');
  }
});

test('adesso si può dare come ISO, come millisecondi o come Date', () => {
  const ms = Date.parse(ADESSO);
  assert.equal(V.traQuanto('2026-03-12T09:30:00.000Z', ms), 'tra 12 minuti');
  assert.equal(V.traQuanto('2026-03-12T09:30:00.000Z', new Date(ms)), 'tra 12 minuti');
  assert.equal(V.giorniFa('2026-03-11', ms), 'ieri');
  assert.equal(V.tempoFa('data rotta', ADESSO), '');
  assert.equal(V.traQuanto(null, ADESSO), '');
});

// ───────────── collegamenti ─────────────

test('il mailto è codificato pezzo per pezzo', () => {
  const url = V.mailto('giulia.conti@globex.example', 'Re: Term sheet markup', 'Hi Giulia,\nthanks & regards?\n\n#1 50% "ok"');
  assert.equal(url, 'mailto:giulia.conti@globex.example?subject=Re%3A%20Term%20sheet%20markup' +
    '&body=Hi%20Giulia%2C%0D%0Athanks%20%26%20regards%3F%0D%0A%0D%0A%231%2050%25%20%22ok%22');
  const letto = new URL(url);
  assert.equal(letto.protocol, 'mailto:');
  assert.equal(letto.searchParams.get('subject'), 'Re: Term sheet markup');
  assert.equal(letto.searchParams.get('body'), 'Hi Giulia,\r\nthanks & regards?\r\n\r\n#1 50% "ok"');

  // Un destinatario ostile non può aggiungere campi né cambiare schema.
  const ostile = V.mailto('a@b.example?bcc=spia@c.example&body=x', 'x&bcc=spia@c.example', 'y');
  assert.equal(conta(ostile, '?'), 1);
  assert.equal(conta(ostile, '&'), 1);
  assert.equal(new URL(ostile).searchParams.get('bcc'), null);
  assert.match(V.mailto('javascript:alert(1)', '', ''), /^mailto:javascript%3Aalert\(1\)$/);
  assert.equal(V.mailto('mario.rossi@acme.example', '', ''), 'mailto:mario.rossi@acme.example');
});

test('gli indirizzi interni portano alla vista giusta', () => {
  assert.equal(V.hrefPersona('Mario Rossi'), '#persone/Mario%20Rossi');
  assert.equal(V.hrefPersona('a/b?c#d'), '#persone/a%2Fb%3Fc%23d');
  assert.equal(V.hrefRif({ tipo: 'persona', id: 'Lucia Bianchi' }), '#persone/Lucia%20Bianchi');
  assert.equal(V.hrefRif({ tipo: 'bozza', id: 'bz_lucia' }), '#rispondere/bz_lucia');
  assert.equal(V.hrefRif({ tipo: 'task', id: 'ES-12' }), '#task/ES-12');
  assert.equal(V.hrefRif({ tipo: 'riunione', id: 'evt_5521' }), '#oggi/evt_5521');
  assert.equal(V.hrefRif({ tipo: 'giorno', id: '2026-03-12' }), '#oggi');
  assert.equal(V.hrefRif({ tipo: 'javascript:alert(1)', id: 'x' }), '#oggi');
  assert.equal(V.hrefRif(null), '#oggi');
  assert.equal(V.etichettaRif({ tipo: 'persona' }), 'Apri la scheda');
  assert.equal(V.etichettaRif({ tipo: 'bozza' }), 'Vai alla bozza');
  assert.equal(V.etichettaRif({ tipo: 'riunione' }), 'Vai al brief');
  assert.equal(V.etichettaRif({ tipo: 'task' }), 'Vai al task');
});

// ───────────── i dati d'esempio ─────────────

test('tutto.json ha la forma di /api/tutto e solo persone e aziende inventate', () => {
  const d = tutto();
  assert.equal(d.adesso, ADESSO);
  for (const chiave of ['nome', 'persona', 'accento', 'sbk', 'giro', 'giorno', 'riunioni', 'bozze', 'task', 'decisioni',
    'raffreddamento', 'persone', 'chat', 'ordini']) {
    assert.ok(chiave in d, `manca ${chiave}`);
  }
  assert.deepEqual(d.giorno.sezioni.map((s) => s.chiave), ['urgente', 'storie', 'relazioni', 'conoscenza']);
  assert.equal(d.riunioni.length, 2);
  assert.deepEqual(d.riunioni.map((r) => V.minutiA(r.inizio, d.adesso)), [12, 50]);
  assert.deepEqual(d.riunioni.map((r) => r.traMinuti), [12, 50]);
  assert.ok(d.riunioni[0].brief && !d.riunioni[1].brief);
  const pronte = d.bozze.filter((b) => b.stato === 'pronta');
  assert.equal(pronte.filter((b) => b.motivo === 'risposta').length, 3);
  assert.equal(pronte.filter((b) => b.motivo === 'riallaccio').length, 1);
  assert.ok(d.task.length >= 10);
  for (const tipo of ['meeting_prep', 'email_reply', 'slack_thread', 'action_item', 'reconnect', 'entity_review', 'milestone']) {
    assert.ok(d.task.some((t) => t.fonte === 'sbk' && t.tipo === tipo), `manca il tipo ${tipo}`);
  }
  assert.ok(d.task.filter((t) => t.fonte === 'manager').every((t) => /^ES-\d+$/.test(t.codice)));
  assert.deepEqual([...new Set(d.task.map((t) => t.stato))].sort(), ['aspetta te', 'da fare', 'fatto', 'in corso']);
  assert.ok(d.task.every((t) => t.scopo && t.metodo && 'punto' in t));
  assert.equal(d.decisioni.length, 1);
  assert.equal(d.decisioni[0].persona, 'Chiara Fontana');
  assert.equal(d.decisioni[0].stato, 'aperta');
  assert.equal(d.raffreddamento.righe.length, 3);
  assert.ok(d.persone.length >= 5 && d.persone.length <= 6);
  assert.ok(d.chat.length >= 6 && d.chat.length <= 7);
  assert.ok(d.chat.some((m) => m.da === 'jarvis' && Array.isArray(m.fonti) && m.fonti.length));

  const grezzo = leggi('./finti/tutto.json');
  const email = grezzo.match(/[A-Za-z0-9._-]+@[A-Za-z0-9.-]+/g) || [];
  assert.ok(email.length > 10);
  for (const e of email) assert.match(e, /^[a-z]+\.[a-z]+@(acme|globex|initech|mail)\.example$/, e);
  const nomi = new Set(['Mario Rossi', 'Tom Baker', 'Giulia Conti', 'Marco Ferri', 'Paolo Riva', 'Anna Greco',
    'Lucia Bianchi', 'Chiara Fontana']);
  const usati = [...d.persone.map((p) => p.nome), ...d.bozze.map((b) => b.persona.nome),
    ...d.riunioni.flatMap((r) => r.partecipanti.map((p) => p.nome)), ...d.raffreddamento.righe.map((r) => r.nome),
    ...d.task.map((t) => t.persona).filter(Boolean)];
  for (const n of usati) assert.ok(nomi.has(n), `nome non previsto: ${n}`);
});

test("l'impronta non cambia con adesso e traMinuti, cambia con i dati", () => {
  const a = tutto();
  const b = tutto();
  b.adesso = '2026-03-12T09:19:03.000Z';
  b.riunioni[0].traMinuti = 11;
  assert.equal(V.impronta(a), V.impronta(b));
  b.bozze[0].testo += ' x';
  assert.notEqual(V.impronta(a), V.impronta(b));
  assert.equal(V.impronta(null), '');
});

// ───────────── la barra ─────────────

test('la barra mostra nome, viste con contatore e stato del giro', () => {
  const d = tutto();
  const html = V.barra(d, ADESSO, 'oggi');
  const t = leggibile(html);
  assert.match(t, /Jarvis SBK/);
  assert.match(t, /dati di esempio/);
  assert.match(t, /ultimo giro 2 min fa · prossimo tra 3 min/);
  assert.match(t, /Fai un giro adesso/);
  for (const nome of ['Oggi', 'Da rispondere', 'Task', 'Persone', 'Chat']) assert.ok(t.includes(nome), nome);
  assert.match(html, /<a class="voce" href="#oggi" aria-current="page">/);
  assert.equal(conta(html, 'aria-current="page"'), 1);
  assert.match(html, /data-azione="giro"/);
  assert.doesNotMatch(html, /class="avviso"/);
  assert.deepEqual(V.contatori(d, ADESSO), { oggi: 2, rispondere: 4, task: 9, persone: 6, chat: 0 });
  assert.match(V.barra(d, ADESSO, 'task'), /<a class="voce" href="#task" aria-current="page">/);
});

test('la barra avvisa in rosso se SBK non risponde o il giro ha errori', () => {
  const d = tutto();
  d.sbk = { finto: false, ok: false, errore: 'comando sbk non trovato' };
  d.giro.errori = ['brief: tempo scaduto dopo 30 secondi'];
  const html = V.barra(d, ADESSO, 'oggi');
  const t = leggibile(html);
  assert.match(html, /class="avviso" role="alert"/);
  assert.match(t, /SBK non risponde: comando sbk non trovato/);
  assert.match(t, /brief: tempo scaduto dopo 30 secondi/);
  assert.doesNotMatch(t, /dati di esempio/);

  const solo = tutto();
  solo.giro.errori = ['task: file non leggibile'];
  assert.match(leggibile(V.barra(solo, ADESSO, 'oggi')), /task: file non leggibile/);
});

test('la barra dice quando il giro è in corso o non è mai partito', () => {
  const d = tutto();
  d.giro.inCorso = true;
  const html = V.barra(d, ADESSO, 'oggi');
  assert.match(leggibile(html), /giro in corso…/);
  assert.match(html, /data-azione="giro" disabled/);

  const mai = tutto();
  mai.giro = { ultimo: null, prossimo: null, inCorso: false, esito: null, errori: [], ogniMinuti: 5, minutiPrimaRiunione: 20 };
  assert.match(leggibile(V.barra(mai, ADESSO, 'oggi')), /nessun giro ancora/);

  const errore = V.barra(tutto(), ADESSO, 'oggi', { errori: { giro: 'Il giro è già in corso.' } });
  assert.match(leggibile(errore), /Il giro è già in corso\./);
});

// ───────────── Oggi ─────────────

test('Oggi: tra poco con il brief, più tardi, da decidere, il giorno, si raffreddano', () => {
  const d = tutto();
  const html = V.vistaOggi(d, ADESSO);
  const t = leggibile(html);

  assert.match(t, /Tra poco/);
  assert.match(t, /Globex call/);
  assert.ok(t.includes(`tra 12 minuti · ${V.fascia(d.riunioni[0].inizio, 30)}`));
  if (ORA_ITALIANA) assert.match(t, /tra 12 minuti · 10:30-11:00/);
  assert.match(t, /Giulia Conti/);
  assert.match(t, /Globex · VP Finance/);
  assert.match(t, /punteggio 81,2 · ultimo contatto ieri/);
  assert.match(t, /Promesse aperte Send the signed NDA back by Friday/);
  assert.match(t, /Marco Ferri/);
  assert.match(t, /Punti aperti Two points are still open on the term sheet/);
  assert.match(t, /email · 11 mar 2026 · Term sheet markup/);
  assert.match(html, /<a class="partecipante" href="#persone\/Giulia%20Conti"/);
  assert.match(html, /id="riunione-evt_5521"/);

  assert.match(t, /Più tardi/);
  assert.match(t, /Initech intro/);
  assert.ok(t.includes(V.ora(d.riunioni[1].inizio)));
  assert.match(t, /il brief arriva 20 minuti prima/);

  assert.match(t, /Da decidere/);
  assert.match(t, /Preparo una bozza per riallacciare con Chiara Fontana\?/);
  assert.match(t, /non vi sentite da 2,1 volte il suo ritmo abituale/);
  assert.match(html, /data-azione="decisione-si" data-id="dec_41c9" data-risposta="si"/);
  assert.match(html, /data-azione="decisione-no" data-id="dec_41c9" data-risposta="no"/);

  assert.match(t, /Il giorno/);
  assert.match(t, /giovedì 12 marzo/);
  assert.match(t, /Globex sent a markup of the term sheet/);
  for (const titolo of ['Urgente', 'Le storie di oggi', 'Relazioni', 'Cosa è cambiato in memoria']) {
    assert.ok(t.includes(titolo), titolo);
  }
  for (const inglese of ['Urgent ', "Today's Stories", 'Relationships', 'Knowledge Updates']) {
    assert.ok(!t.includes(inglese), `titolo non tradotto: ${inglese}`);
  }
  assert.match(t, /Da fare: reply before Thursday\./);
  assert.match(t, /Da fare: confirm the start date\./);
  assert.equal(conta(html, 'class="voce-giorno urgente"'), 1);
  assert.equal(conta(html, 'class="segno-urgente"'), 1);

  assert.match(t, /Si raffreddano/);
  assert.match(t, /2,1 volte il suo ritmo/);
  assert.match(t, /1,6 volte il suo ritmo/);
  assert.match(t, /cerchia stretta/);
  assert.match(html, /<a class="nome" href="#persone\/Chiara%20Fontana">Chiara Fontana<\/a>/);
  assert.match(html, /class="raffredda livello-freddo"/);
  assert.match(html, /misura-piena w-70/);
  assert.match(html, /misura-piena w-55/);
  assert.match(html, /misura-piena w-45/);
  assert.match(html, /pillola pillola-freddo">freddo</);
  assert.equal(conta(html, 'pillola pillola-tiepido">tiepido<'), 2);
  assert.match(t, /3 avvisi oggi su 5 al massimo/);

  // L'ordine delle sezioni è quello che la persona si aspetta.
  const ordine = ['Tra poco', 'Più tardi', 'Da decidere', 'Il giorno', 'Si raffreddano'].map((s) => t.indexOf(s));
  assert.deepEqual([...ordine].sort((a, b) => a - b), ordine);
});

test('Oggi: i casi vuoti', () => {
  const primo = tutto();
  primo.giorno = null;
  primo.giro.ultimo = null;
  primo.riunioni = [];
  primo.decisioni = [];
  primo.raffreddamento = null;
  const t1 = leggibile(V.vistaOggi(primo, ADESSO));
  assert.match(t1, /Sto facendo il primo giro…/);
  for (const assente of ['Tra poco', 'Più tardi', 'Da decidere', 'Si raffreddano']) {
    assert.ok(!t1.includes(assente), `non doveva esserci: ${assente}`);
  }

  const senza = tutto();
  senza.giorno = null;
  const t2 = leggibile(V.vistaOggi(senza, ADESSO));
  assert.match(t2, /Il brief di oggi non è ancora arrivato\./);
  assert.doesNotMatch(t2, /primo giro/);

  const attesa = tutto();
  attesa.riunioni[0].brief = null;
  const t3 = leggibile(V.vistaOggi(attesa, ADESSO));
  assert.match(t3, /Sto preparando il brief…/);
  assert.match(t3, /Con Giulia Conti ?, Marco Ferri/);
  assert.doesNotMatch(t3, /Punti aperti/);

  const senzaPunti = tutto();
  senzaPunti.riunioni[0].brief.punti = null;
  assert.match(leggibile(V.vistaOggi(senzaPunti, ADESSO)), /non ci sono punti aperti/);

  const quieto = tutto();
  quieto.raffreddamento.righe = [];
  assert.match(leggibile(V.vistaOggi(quieto, ADESSO)), /Nessuna relazione si sta raffreddando\./);

  // Stato del tutto vuoto: non deve rompersi.
  assert.match(leggibile(V.vistaOggi({}, ADESSO)), /Sto facendo il primo giro…/);
  assert.match(leggibile(V.vistaOggi(null, ADESSO)), /Sto facendo il primo giro…/);
});

test('Oggi: riunione già cominciata, sezione «altro», riga stabile', () => {
  const d = tutto();
  d.riunioni[0].inizio = '2026-03-12T09:13:00.000Z';
  d.giorno.sezioni.push({ chiave: 'altro', titolo: 'Open Loops', voci: [{ titolo: 'Budget', testo: 'Still pending.' }] });
  d.raffreddamento.righe.push({ nome: 'Tom Baker', cerchia: 'active', rapporto: 0.8, stato: 'steady', livello: 'stabile' });
  d.raffreddamento.righe.push({ nome: 'Anna Greco', cerchia: 'board', rapporto: 9, stato: 'unknown state', livello: 'boh' });
  const html = V.vistaOggi(d, ADESSO);
  const t = leggibile(html);
  assert.match(t, /cominciata da 5 minuti/);
  assert.match(html, /class="riunione-tra in-corso"/);
  assert.match(t, /Open Loops/);
  assert.match(html, /pillola pillola-stabile">stabile</);
  assert.match(html, /class="raffredda livello-stabile"/);
  assert.match(t, /unknown state/);
  assert.match(t, /board/);
  assert.match(html, /misura-piena w-100/);

  const domani = tutto();
  domani.riunioni[1].inizio = '2026-03-13T08:00:00.000Z';
  assert.ok(leggibile(V.vistaOggi(domani, ADESSO)).includes(`domani ${V.ora('2026-03-13T08:00:00.000Z')}`));
});

// ───────────── Da rispondere ─────────────

test('Da rispondere: le bozze pronte con i loro pulsanti', () => {
  const d = tutto();
  const html = V.vistaRispondere(d, ADESSO);
  const t = leggibile(html);
  assert.match(t, /Jarvis non invia mai niente: le bozze le mandi tu\./);
  assert.equal(conta(html, '<textarea'), 4);
  assert.match(t, /4 bozze pronte/);

  assert.match(t, /Giulia Conti Globex · punteggio 81,2 · ultimo contatto ieri/);
  assert.match(t, /Risponde a Term sheet markup · ricevuta ieri/);
  assert.match(t, /Risponde a Pilot, next steps · ricevuta 3 giorni fa/);
  assert.match(t, /Risponde a Intro to our CTO · ricevuta 2 giorni fa/);
  assert.equal(conta(t, 'Per riallacciare'), 1);
  assert.match(t, /A giulia\.conti@globex\.example Oggetto Re: Term sheet markup/);
  assert.match(t, /fondata su 14 messaggi/);
  assert.match(t, /fondata su 5 messaggi/);
  assert.match(html, /<textarea class="bozza-testo" id="testo-bz_giulia" data-bozza="bz_giulia"[^>]*>\nHi Giulia, thanks for the markup\./);
  assert.match(html, /id="bozza-bz_lucia"/);

  for (const etichetta of ['Copia', 'Apri nella posta', "L'ho inviata", 'Scarta']) {
    assert.equal(conta(t, etichetta + ' '), 4, etichetta);
  }
  for (const azione of ['bozza-copia', 'bozza-inviata', 'bozza-scarta']) {
    assert.equal(conta(html, `data-azione="${azione}"`), 4, azione);
  }
  // Solo la bozza di Mario è già stata cambiata rispetto a quella di SBK.
  assert.equal(conta(html, 'data-azione="bozza-ripristina"'), 1);
  assert.match(html, /data-azione="bozza-ripristina" data-id="bz_mario"/);
  assert.equal(conta(html, 'data-azione="bozza-salva"'), 0);
  assert.match(t, /modificata da te/);

  // Quelle chiuse oggi stanno in fondo, ripiegate.
  assert.match(html, /<details class="ripiegate"/);
  assert.match(t, /Inviate e scartate oggi 2/);
  assert.match(t, /inviata da te Tom Baker/);
  assert.match(t, /scartata Anna Greco/);
  assert.ok(html.indexOf('<details') > html.lastIndexOf('<textarea'));
});

test('Da rispondere: il mailto porta destinatario, oggetto e testo della bozza', () => {
  const d = tutto();
  const html = V.vistaRispondere(d, ADESSO);
  const collegamenti = [...html.matchAll(/href="(mailto:[^"]*)"/g)].map((m) => m[1].replace(/&amp;/g, '&').replace(/&#39;/g, "'"));
  assert.equal(collegamenti.length, 4);
  const giulia = new URL(collegamenti[0]);
  assert.equal(giulia.pathname, 'giulia.conti@globex.example');
  assert.equal(giulia.searchParams.get('subject'), 'Re: Term sheet markup');
  assert.equal(giulia.searchParams.get('body'), d.bozze[0].testo.replace(/\n/g, '\r\n'));
  for (const c of collegamenti) assert.doesNotMatch(c, /[\s<>"]/);
});

test('Da rispondere: scrivendo compaiono Salva e Torna alla bozza di SBK, e il testo scritto resta', () => {
  const d = tutto();
  const scritto = "Hi Giulia,\nlet's talk at 10:30 & close it.";
  const ui = { testi: { bz_giulia: scritto } };
  const html = V.vistaRispondere(d, ADESSO, ui);
  assert.match(html, /data-azione="bozza-salva" data-id="bz_giulia"/);
  assert.match(html, /data-azione="bozza-ripristina" data-id="bz_giulia"/);
  assert.equal(conta(html, 'data-azione="bozza-salva"'), 1);
  assert.match(html, /data-bozza="bz_giulia"[^>]*>\nHi Giulia,\nlet&#39;s talk at 10:30 &amp; close it\.<\/textarea>/);
  assert.match(leggibile(html), /modifiche non salvate/);
  const posta = /href="(mailto:giulia[^"]*)"/.exec(html)[1].replace(/&amp;/g, '&').replace(/&#39;/g, "'");
  assert.equal(new URL(posta).searchParams.get('body'), scritto.replace(/\n/g, '\r\n'));
  assert.equal(V.testoBozza(d.bozze[0], ui), scritto);
  assert.equal(V.testoBozza(d.bozze[0], {}), d.bozze[0].testo);

  // Gli a capo di Windows non contano come una modifica.
  const windows = tutto();
  windows.bozze[0].testo = windows.bozze[0].testo.replace(/\n/g, '\r\n');
  windows.bozze[0].testoSbk = windows.bozze[0].testo;
  const uguale = V.vistaRispondere(windows, ADESSO, { testi: { bz_giulia: V.aCapo(windows.bozze[0].testo) } });
  assert.doesNotMatch(uguale, /data-azione="bozza-salva" data-id="bz_giulia"/);
  assert.doesNotMatch(uguale, /data-azione="bozza-ripristina" data-id="bz_giulia"/);
});

test('Da rispondere: copiata, errore del server, pulsanti fermi durante la richiesta', () => {
  const d = tutto();
  const html = V.vistaRispondere(d, ADESSO, {
    copiate: { bz_paolo: true },
    errori: { 'bozza:bz_mario': 'La bozza è già stata chiusa.' },
    inCorso: { 'bozza:bz_lucia': true },
  });
  const t = leggibile(html);
  assert.equal(conta(t, 'Copiata'), 1);
  assert.match(html, /<p class="errore" role="alert"[^>]*>.*La bozza è già stata chiusa\./);
  assert.match(html, /data-azione="bozza-inviata" data-id="bz_lucia" disabled/);
  assert.match(html, /data-azione="bozza-scarta" data-id="bz_lucia" disabled/);
  assert.doesNotMatch(html, /data-azione="bozza-inviata" data-id="bz_giulia" disabled/);
  // «Copia» resta sempre usabile.
  assert.doesNotMatch(html, /data-azione="bozza-copia" data-id="bz_lucia" disabled/);
});

test('Da rispondere: nessuna bozza', () => {
  const d = tutto();
  d.bozze = [];
  const html = V.vistaRispondere(d, ADESSO);
  const t = leggibile(html);
  assert.match(t, /Nessuna risposta in sospeso\./);
  assert.match(t, /Jarvis non invia mai niente/);
  assert.equal(conta(html, '<textarea'), 0);
  assert.doesNotMatch(html, /<details/);

  const soloChiuse = tutto();
  soloChiuse.bozze = soloChiuse.bozze.filter((b) => b.stato !== 'pronta');
  const t2 = leggibile(V.vistaRispondere(soloChiuse, ADESSO));
  assert.match(t2, /Nessuna risposta in sospeso\./);
  assert.match(t2, /Inviate e scartate oggi 2/);
});

// ───────────── Task ─────────────

test('Task: filtri, righe e dettagli aperti', () => {
  const d = tutto();
  const chiuso = V.vistaTask(d, ADESSO);
  const t = leggibile(chiuso);
  for (const filtro of ['Tutti 11', 'Aspettano te 3', 'Da SBK 7', 'Dal task manager 4', 'Fatti 2']) {
    assert.ok(t.includes(filtro), filtro);
  }
  assert.match(chiuso, /data-filtro="tutti" aria-pressed="true"/);
  assert.equal(conta(chiuso, 'class="task-riga"'), 11);
  assert.equal(conta(chiuso, 'aria-expanded="false"'), 11);
  assert.doesNotMatch(t, /Scopo/);
  assert.match(t, /9 aperti su 11/);
  assert.match(t, /aspetta te Reply · Giulia Conti, term sheet SBK Email Q1 · 88 scade oggi Giulia Conti/);
  assert.match(t, /in corso Preparare la demo per Initech ES-12 Task manager entro martedì 17 marzo Paolo Riva/);
  assert.match(chiuso, /class="pallino pallino-aspetta"/);
  assert.match(chiuso, /class="pallino pallino-incorso"/);
  assert.match(chiuso, /class="pallino pallino-dafare"/);
  assert.match(chiuso, /class="pallino pallino-fatto"/);
  assert.match(chiuso, /class="task stato-fatto" id="task-ES-9"/);
  // Un task fatto non risulta «scaduto».
  assert.doesNotMatch(chiuso, /class="task-scadenza scaduta"/);

  const aperto = V.vistaTask(d, ADESSO, { aperti: ['task_4be2d0', 'task_58e0b4', 'ES-9', 'task_9c41aa'] });
  const ta = leggibile(aperto);
  assert.equal(conta(aperto, 'aria-expanded="true"'), 4);
  assert.match(ta, /Scopo Rispondere a Giulia Conti sui due punti aperti/);
  assert.match(ta, /Metodo Ho chiesto a SBK la bozza/);
  assert.match(ta, /A che punto è Bozza pronta in «Da rispondere»: aspetta che tu la legga\. · aggiornato 1 ora fa/);
  assert.match(ta, /Perché, secondo SBK Markup received last night/);
  assert.match(aperto, /href="#rispondere\/bz_giulia"[^>]*>.*?Vai alla bozza/);
  assert.match(aperto, /href="#oggi\/evt_5521"[^>]*>.*?Vai al brief/);
  assert.match(aperto, /data-azione="task-fatto" data-id="task_4be2d0"/);
  assert.match(ta, /A che punto è Non ancora iniziato/);
  assert.match(aperto, /data-azione="task-riapri" data-id="ES-9"/);
  assert.doesNotMatch(aperto, /data-azione="task-fatto" data-id="ES-9"/);
  assert.match(aperto, /aria-controls="task-corpo-task_4be2d0"/);
  assert.match(aperto, /id="task-corpo-task_4be2d0"/);

  // Le righe aperte si possono dare anche come Set (così le tiene app.js).
  assert.equal(V.vistaTask(d, ADESSO, { aperti: new Set(['ES-12']) }), V.vistaTask(d, ADESSO, { aperti: ['ES-12'] }));
});

test('Task: ogni filtro mostra le righe giuste, quelle fatte in fondo', () => {
  const d = tutto();
  const righe = (filtro) => conta(V.vistaTask(d, ADESSO, { filtro }), 'class="task-riga"');
  assert.equal(righe('aspettano'), 3);
  assert.equal(righe('sbk'), 7);
  assert.equal(righe('manager'), 4);
  assert.equal(righe('fatti'), 2);
  assert.equal(righe('inventato'), 11);
  assert.match(V.vistaTask(d, ADESSO, { filtro: 'fatti' }), /data-filtro="fatti" aria-pressed="true"/);

  const mescolati = [{ id: 'a', stato: 'fatto' }, { id: 'b', stato: 'da fare' }, { id: 'c', stato: 'fatto' }, { id: 'd', stato: 'in corso' }];
  assert.deepEqual(V.filtraTask(mescolati, 'tutti').map((x) => x.id), ['b', 'd', 'a', 'c']);
  assert.deepEqual(V.filtraTask(null, 'tutti'), []);

  const vuoto = tutto();
  vuoto.task = [];
  assert.match(leggibile(V.vistaTask(vuoto, ADESSO)), /Nessun task per ora\./);
  const nessuno = tutto();
  nessuno.task = nessuno.task.filter((x) => x.stato !== 'fatto');
  assert.match(leggibile(V.vistaTask(nessuno, ADESSO, { filtro: 'fatti' })), /Nessun task con questo filtro\./);
});

test('Task: scadenza passata in rosso, errore e attesa sul pulsante', () => {
  const d = tutto();
  d.task[2].scadenza = '2026-03-10';
  const html = V.vistaTask(d, ADESSO, {
    aperti: ['ES-15'],
    errori: { 'task:ES-15': 'Il task manager non risponde.' },
    inCorso: { 'task:ES-15': true },
  });
  assert.match(html, /class="task-scadenza scaduta">scaduto da 2 giorni</);
  assert.match(leggibile(html), /Il task manager non risponde\./);
  assert.match(html, /data-azione="task-fatto" data-id="ES-15" disabled/);
});

// ───────────── Persone ─────────────

test('Persone: elenco per punteggio, ricerca e scheda vuota', () => {
  const d = tutto();
  d.persone.reverse();
  const html = V.vistaPersone(d, ADESSO);
  const t = leggibile(html);
  const posti = ['Giulia Conti', 'Mario Rossi', 'Chiara Fontana', 'Paolo Riva', 'Lucia Bianchi', 'Tom Baker'].map((n) => t.indexOf(n));
  assert.ok(posti.every((p) => p >= 0));
  assert.deepEqual([...posti].sort((a, b) => a - b), posti);
  assert.match(html, /<input type="search" id="cerca-persona"[^>]*placeholder="Cerca una persona…"[^>]*data-libero=""/);
  assert.match(t, /Scegli una persona dall'elenco, oppure cercala per nome\./);
  assert.equal(conta(html, 'class="persona-riga"'), 6);

  const filtrato = V.vistaPersone(d, ADESSO, { cerca: 'ACME' });
  assert.equal(conta(filtrato, 'class="persona-riga"'), 2);
  assert.match(filtrato, /value="ACME"/);
  assert.match(leggibile(V.vistaPersone(d, ADESSO, { cerca: 'zzz' })), /Premi Invio per chiederla a SBK\./);

  const nessuna = tutto();
  nessuna.persone = [];
  assert.match(leggibile(V.vistaPersone(nessuna, ADESSO)), /Ancora nessuna scheda\./);
});

test('Persone: la scheda completa con storia e collegati', () => {
  const d = tutto();
  const ui = { scheda: { stato: 'ok', nome: 'mario rossi', persona: PERSONA_MARIO, collegati: COLLEGATI_MARIO } };
  const html = V.vistaPersone(d, ADESSO, ui);
  const t = leggibile(html);

  assert.match(html, /<h2>Mario Rossi<\/h2>/);
  assert.match(html, /class="iniziali iniziali-grandi" aria-hidden="true">MR</);
  assert.match(t, /Acme · cerchia attiva/);
  assert.match(html, /href="mailto:mario\.rossi@acme\.example">mario\.rossi@acme\.example</);
  assert.match(html, /class="punteggio-numero num">72,4</);
  assert.match(html, /aria-label="Punteggio 72,4 su 100"><span class="misura-piena w-70">/);
  assert.match(t, /Ultimo contatto: 2 giorni fa \(martedì 10 marzo 2026\)/);
  assert.match(t, /41 Email · threads/);
  assert.match(t, /6 Meetings · events/);
  assert.match(t, /3 Attio notes/);
  assert.match(t, /Alias mario\.rossi@acme\.example m\.rossi@acme\.example/);

  assert.match(t, /Ruoli nel tempo/);
  assert.match(html, /<li class="ruolo ruolo-attuale">.*?<strong class="ruolo-valore">Head of Partnerships<\/strong>/);
  assert.match(t, /Head of Partnerships Acme attuale dal 1 gen 2026 · fonte: email signature · affidabilità 88%/);
  assert.match(html, /<li class="ruolo ruolo-passato">.*?<s class="ruolo-valore">Sales lead<\/s>/);
  assert.match(t, /Sales lead Acme fino al 31 dic 2025 · sostituito da Head of Partnerships · fonte: crm · affidabilità 85%/);

  assert.match(t, /Promesse aperte Send the pilot proposal by Friday di Mario Rossi · entro 13 mar 2026 · fonte: recording/);
  assert.match(t, /we can send you the pilot proposal by Friday/);
  assert.doesNotMatch(t, /Share the site list/);

  assert.match(t, /Ultimi contatti 10 mar 2026 email Pilot, next steps 2 mar 2026 recording Acme pilot review/);

  assert.match(t, /Ultime 18 settimane/);
  const striscia = /<div class="settimane"[^>]*>(.*?)<\/div>/.exec(html);
  assert.equal(conta(striscia[1], '<span class="cella l'), 18);
  assert.deepEqual([...striscia[1].matchAll(/cella l(\d)/g)].map((m) => Number(m[1])),
    [0, 1, 2, 2, 0, 0, 1, 3, 3, 2, 1, 0, 0, 2, 2, 1, 0, 2]);
  assert.match(html, /aria-label="28 contatti nelle ultime 18 settimane"/);

  assert.match(t, /Collegati/);
  assert.match(html, /href="#rispondere\/bz_mario"/);
  assert.match(t, /Bozza Re: Pilot, next steps/);
  assert.match(html, /href="#task\/task_31d7c2"/);
  assert.match(t, /Task Send first pilot report to Acme in corso/);
  assert.match(html, /href="#task\/ES-15"/);

  // Nell'elenco la persona scelta è segnata, anche se il nome è scritto in minuscolo.
  assert.match(html, /<a class="persona-riga" href="#persone\/Mario%20Rossi" aria-current="true">/);
  assert.equal(conta(html, 'aria-current="true"'), 1);
});

test('Persone: poche settimane, senza storia, senza punteggio', () => {
  const d = tutto();
  const corta = structuredClone(PERSONA_MARIO);
  corta.storia.settimane = [5, 0, 1];
  const html = V.schedaPersona(corta, null, d, ADESSO);
  const livelli = [...(/<div class="settimane"[^>]*>(.*?)<\/div>/.exec(html)[1]).matchAll(/cella l(\d)/g)].map((m) => Number(m[1]));
  assert.equal(livelli.length, 18);
  assert.deepEqual(livelli.slice(-3), [3, 0, 1]);
  assert.ok(livelli.slice(0, 15).every((l) => l === 0));
  assert.doesNotMatch(leggibile(html), /Collegati/);

  const nuda = { nome: 'Chiara Fontana', conteggi: [], alias: [], storia: null };
  const t = leggibile(V.schedaPersona(nuda, { bozze: [], task: [], riunioni: [] }, d, ADESSO));
  assert.match(t, /Chiara Fontana/);
  assert.match(t, /SBK non ha ancora una storia per questa persona\./);
  assert.doesNotMatch(t, /punteggio su 100/);
  assert.doesNotMatch(t, /Alias/);

  // Un collegato che non è più nei dati resta un collegamento, con un nome generico.
  const perso = leggibile(V.schedaPersona(nuda, { bozze: ['bz_vecchia'], task: ['x'], riunioni: ['evt_5521'] }, d, ADESSO));
  assert.match(perso, /Bozza Bozza di risposta/);
  assert.match(perso, /Riunione Globex call tra 12 minuti/);
});

test('Persone: non trovata, SBK che non risponde, in caricamento', () => {
  const d = tutto();
  const nonTrovata = leggibile(V.vistaPersone(d, ADESSO, { scheda: { stato: 'non-trovata', nome: 'Ugo Neri' } }));
  assert.match(nonTrovata, /SBK non conosce «Ugo Neri»\./);
  assert.doesNotMatch(nonTrovata, /non risponde/);

  const guasto = V.vistaPersone(d, ADESSO, { scheda: { stato: 'sbk', nome: 'Mario Rossi', errore: 'SBK non ha risposto in 20 secondi.' } });
  assert.match(leggibile(guasto), /SBK non risponde in questo momento\./);
  assert.match(leggibile(guasto), /SBK non ha risposto in 20 secondi\./);
  assert.doesNotMatch(leggibile(guasto), /non conosce/);
  assert.match(guasto, /data-azione="persona-riprova" data-id="Mario Rossi"/);

  const altro = leggibile(V.vistaPersone(d, ADESSO, { scheda: { stato: 'errore', nome: 'Mario Rossi', errore: 'Il pannello non risponde.' } }));
  assert.match(altro, /Non riesco a leggere la scheda di «Mario Rossi»\./);

  const carica = leggibile(V.vistaPersone(d, ADESSO, { scheda: { stato: 'carica', nome: 'Paolo Riva' } }));
  assert.match(carica, /Chiedo a SBK la scheda di Paolo Riva…/);
});

// ───────────── Chat ─────────────

test('Chat: messaggi, fonti, collegamenti e ore', () => {
  const d = tutto();
  const html = V.vistaChat(d, ADESSO);
  const t = leggibile(html);
  assert.equal(conta(html, '<li class="messaggio '), 7);
  assert.equal(conta(html, 'class="messaggio da-tu"'), 3);
  assert.equal(conta(html, 'class="messaggio da-jarvis"'), 3);
  assert.equal(conta(html, 'class="messaggio da-sistema"'), 1);
  assert.match(t, /chi è Mario Rossi/);
  assert.match(t, /A six-week pilot on two sites/);
  assert.match(t, /email · 27 feb 2026 · Re: pilot scope/);
  assert.match(t, /recording · 2 mar 2026 · Acme pilot review/);
  assert.match(html, /<a class="rif" href="#persone\/Mario%20Rossi">Apri la scheda/);
  assert.match(html, /<a class="rif" href="#rispondere\/bz_lucia">Vai alla bozza/);
  assert.ok(t.includes(oraLocale('2026-03-12T09:12:10.000Z')));
  if (ORA_ITALIANA) assert.match(html, /<time class="messaggio-ora num" datetime="2026-03-12T09:12:10.000Z">10:12<\/time>/);
  assert.doesNotMatch(t, /Jarvis sta lavorando/);
  // Dal più vecchio al più nuovo.
  assert.ok(t.indexOf('chi è Mario Rossi') < t.indexOf('bozza per Lucia Bianchi'));
});

test('Chat: ordine aperto, chat vuota, mittente sconosciuto', () => {
  const d = tutto();
  d.ordini.aperti = 1;
  const html = V.vistaChat(d, ADESSO);
  assert.match(leggibile(html), /Jarvis sta lavorando…/);
  assert.match(html, /class="messaggio da-jarvis lavora"/);
  assert.ok(html.indexOf('lavora') > html.lastIndexOf('data-k="msg_007"'));

  const vuota = tutto();
  vuota.chat = [];
  assert.match(leggibile(V.vistaChat(vuota, ADESSO)), /Scrivi qui sotto\./);
  vuota.ordini.aperti = 2;
  assert.match(leggibile(V.vistaChat(vuota, ADESSO)), /Jarvis sta lavorando…/);

  const strano = tutto();
  strano.chat = [{ id: 'm1', da: 'qualcun altro', testo: 'ciao', quando: ADESSO }];
  assert.match(V.vistaChat(strano, ADESSO), /class="messaggio da-jarvis"/);
  assert.match(leggibile(V.vistaChat(null, ADESSO)), /Scrivi qui sotto\./);
});

test('vista() sceglie la vista per nome e parte da Oggi', () => {
  const d = tutto();
  assert.equal(V.vista('rispondere', d, ADESSO), V.vistaRispondere(d, ADESSO));
  assert.equal(V.vista('task', d, ADESSO), V.vistaTask(d, ADESSO));
  assert.equal(V.vista('persone', d, ADESSO), V.vistaPersone(d, ADESSO));
  assert.equal(V.vista('oggi', d, ADESSO), V.vistaOggi(d, ADESSO));
  assert.equal(V.vista('chat', d, ADESSO), V.vistaOggi(d, ADESSO));
  assert.equal(V.vista('<script>', d, ADESSO), V.vistaOggi(d, ADESSO));
  assert.deepEqual(V.VISTE.map((v) => v.id), ['oggi', 'rispondere', 'task', 'persone', 'chat']);
});

// ───────────── dati ostili ─────────────

const OSTILI = [
  '<script>alert(1)</script>',
  '"><img src=x onerror=alert(1)>',
  "' onclick='alert(1)",
  'javascript:alert(1)',
  '</textarea><script>alert(2)</script>',
  '<svg/onload=alert(1)>',
  '" style="position:fixed" data-x="',
  '&lt;b&gt; &amp; <!-- -->',
];

// Chiavi che decidono quale pezzo di pagina si disegna: nella prova «mirata» restano buone,
// così il dato ostile arriva davvero in ogni scheda.
const CHIAVI_DI_FORMA = new Set(['stato', 'motivo', 'da', 'livello', 'tipo', 'chiave', 'quadrante', 'fonte:task']);

/** Copia `valore` cambiando ogni stringa con quella data da `cambia`; `tieni` dice quali lasciare. */
function avvelena(valore, cambia, tieni = () => false, chiave = '', genitore = null) {
  if (typeof valore === 'string') return tieni(chiave, valore, genitore) ? valore : cambia();
  if (Array.isArray(valore)) return valore.map((v) => avvelena(v, cambia, tieni, chiave, genitore));
  if (valore && typeof valore === 'object') {
    return Object.fromEntries(Object.entries(valore).map(([k, v]) => [k, avvelena(v, cambia, tieni, k, valore)]));
  }
  return valore;
}

function ciclo(lista) {
  let i = 0;
  return () => lista[i++ % lista.length];
}

function tieniLaForma(chiave, valore, genitore) {
  if (chiave === 'fonte') return valore === 'sbk' || valore === 'manager';
  if (chiave === 'da') return ['tu', 'jarvis', 'sistema'].includes(valore);
  if (chiave === 'tipo') return genitore && 'id' in genitore && !('titolo' in genitore); // solo il tipo di un Rif
  return CHIAVI_DI_FORMA.has(chiave);
}

function uiOstile(dati, persona) {
  const idBozze = dati.bozze.map((b) => b.id);
  return {
    filtro: 'tutti',
    aperti: dati.task.map((t) => t.id),
    testi: Object.fromEntries(idBozze.slice(0, 2).map((id, i) => [id, OSTILI[(i + 4) % OSTILI.length]])),
    errori: Object.fromEntries([...idBozze.map((id) => 'bozza:' + id), ...dati.task.map((t) => 'task:' + t.id),
      ...dati.decisioni.map((x) => 'decisione:' + x.id), 'giro'].map((k, i) => [k, OSTILI[i % OSTILI.length]])),
    inCorso: {},
    copiate: {},
    cerca: OSTILI[1],
    scheda: { stato: 'ok', nome: OSTILI[0], persona, collegati: { bozze: [OSTILI[1], idBozze[0]], task: [OSTILI[2]], riunioni: [OSTILI[3]] } },
  };
}

function nomiDeiTag(html) {
  return tag(html).map((t) => /^<\/?[A-Za-z0-9!]+/.exec(t)[0].toLowerCase());
}

test('dati ostili ovunque (anche negli stati e negli id): niente esce come tag o attributo', () => {
  const dati = avvelena(tutto(), ciclo(OSTILI));
  const persona = avvelena(PERSONA_MARIO, ciclo(OSTILI));
  const ui = uiOstile(dati, persona);
  const viste = tutteLeViste(dati, ADESSO, ui);
  for (const stato of ['non-trovata', 'sbk', 'errore', 'carica']) {
    viste['persone-' + stato] = V.vistaPersone(dati, ADESSO, { ...ui, scheda: { stato, nome: OSTILI[1], errore: OSTILI[0] } });
  }
  for (const [nome, html] of Object.entries(viste)) {
    controllaSicuro(html, nome);
    assert.ok(html.length > 100, nome);
  }
});

test('dati ostili nei contenuti: la pagina ha gli stessi tag che avrebbe con un testo qualunque', () => {
  const buoni = avvelena(tutto(), () => 'testo', tieniLaForma);
  const ostili = avvelena(tutto(), ciclo(OSTILI), tieniLaForma);
  const personaBuona = avvelena(PERSONA_MARIO, () => 'testo');
  const personaOstile = avvelena(PERSONA_MARIO, ciclo(OSTILI));
  const uiBuona = uiOstile(buoni, personaBuona);
  const uiCattiva = uiOstile(ostili, personaOstile);
  const protetti = OSTILI.map(V.esc);

  const visteBuone = tutteLeViste(buoni, ADESSO, uiBuona);
  const visteOstili = tutteLeViste(ostili, ADESSO, uiCattiva);
  for (const nome of Object.keys(visteOstili)) {
    const html = visteOstili[nome];
    controllaSicuro(html, nome);
    assert.ok(protetti.some((p) => html.includes(p)), `${nome}: il dato ostile non è arrivato nella pagina`);
    // «javascript:alert(1)» come testo è innocuo e resta com'è: conta solo che non finisca in un href,
    // e questo lo guarda controllaSicuro. Gli altri devono uscire sempre protetti.
    for (const grezzo of OSTILI.filter((o) => V.esc(o) !== o)) {
      assert.ok(!html.includes(grezzo), `${nome}: dato non protetto ${grezzo}`);
    }
  }
  // Stessa ossatura: i dati non hanno aggiunto né tolto neanche un tag.
  for (const nome of ['oggi', 'task', 'chat', 'barra']) {
    assert.deepEqual(nomiDeiTag(visteOstili[nome]), nomiDeiTag(visteBuone[nome]), nome);
  }
  // Le caselle delle bozze restano quattro e chiuse bene, anche con </textarea> nel testo.
  assert.equal(conta(visteOstili.rispondere, '<textarea'), 4);
  assert.equal(conta(visteOstili.rispondere, '</textarea>'), 4);
  assert.equal(conta(visteOstili.rispondere, '<article class="scheda bozza"'), 4);
  assert.equal(conta(visteOstili.task, 'class="task-riga"'), 11);
  assert.equal(conta(visteOstili.chat, '<li class="messaggio '), 7);
});

test('dati ostili nei punti più esposti: nomi, testi di bozza, messaggi, titoli', () => {
  const script = '<script>alert(1)</script>';
  const img = '"><img src=x onerror=alert(1)>';
  const d = tutto();
  d.nome = script;
  d.persone[0].nome = img;
  d.bozze[0].persona.nome = script;
  d.bozze[0].testo = `</textarea>${script}`;
  d.bozze[0].a = `x@y.example${img}`;
  d.bozze[0].oggetto = img;
  d.bozze[0].id = img;
  d.chat[1].testo = script;
  d.chat[2].testo = img;
  d.chat[2].rif = { tipo: 'persona', id: img };
  d.chat[4].fonti[0].titolo = script;
  d.riunioni[0].titolo = script;
  d.riunioni[0].brief.partecipanti[0].nome = img;
  d.riunioni[0].brief.punti.risposta = script;
  d.task[0].titolo = img;
  d.task[0].id = script;
  d.task[0].collegato = { tipo: 'bozza', id: img };
  d.giorno.sintesi = script;
  d.giorno.sezioni[0].voci[0].titolo = img;
  d.giorno.sezioni[0].voci[0].azione = script;
  d.decisioni[0].domanda = script;
  d.decisioni[0].id = img;
  d.raffreddamento.righe[0].nome = img;
  d.giro.errori = [script];
  d.sbk = { finto: true, ok: false, errore: img };

  const viste = tutteLeViste(d, ADESSO, { aperti: [script] });
  const scriptProtetto = '&lt;script&gt;alert(1)&lt;/script&gt;';
  const imgProtetto = '&quot;&gt;&lt;img src=x onerror=alert(1)&gt;';
  for (const [nome, html] of Object.entries(viste)) {
    controllaSicuro(html, nome);
    assert.ok(html.includes(scriptProtetto) || html.includes(imgProtetto), `${nome}: manca il dato protetto`);
  }
  assert.ok(viste.barra.includes(`<strong class="marca-nome">${scriptProtetto}</strong>`));
  assert.ok(viste.rispondere.includes(`>\n&lt;/textarea&gt;${scriptProtetto}</textarea>`));
  assert.ok(viste.chat.includes(`<p class="messaggio-testo">${scriptProtetto}</p>`));
  assert.ok(viste.chat.includes(`<p class="messaggio-testo">${imgProtetto}</p>`));
  assert.ok(viste.oggi.includes(`<h3>${scriptProtetto}</h3>`));
  assert.ok(viste.task.includes(`<span class="task-titolo">${imgProtetto}</span>`));
  assert.ok(viste.persone.includes(`<span class="persona-riga-nome">${imgProtetto}</span>`));

  // Un nome ostile nell'indirizzo resta dentro la sua vista, codificato.
  assert.ok(viste.chat.includes('href="#persone/%22%3E%3Cimg%20src%3Dx%20onerror%3Dalert(1)%3E"'));
  // Il mailto di una bozza con destinatario ostile non perde il suo schema né guadagna campi.
  const posta = /href="(mailto:x@y[^"]*)"/.exec(viste.rispondere)[1].replace(/&amp;/g, '&');
  assert.equal(conta(posta, '?'), 1);
  assert.equal(conta(posta, '&'), 1);
});

test("l'accento ostile non arriva mai al foglio di stile", () => {
  for (const cattivo of ['red;}body{display:none', 'url(x)', '#22c55e" onload="x', 'expression(alert(1))']) {
    assert.equal(V.coloreSicuro(cattivo), '#22c55e');
  }
});

// ───────────── niente stili né codice in linea ─────────────

test("nell'HTML generato non ci sono mai style=, gestori on…= né javascript:", () => {
  const d = tutto();
  const pagine = { ...tutteLeViste(d, ADESSO) };
  pagine.scheda = V.vistaPersone(d, ADESSO, { scheda: { stato: 'ok', nome: 'Mario Rossi', persona: PERSONA_MARIO, collegati: COLLEGATI_MARIO } });
  pagine.modifica = V.vistaRispondere(d, ADESSO, { testi: { bz_giulia: 'x' }, copiate: { bz_mario: true }, errori: { 'bozza:bz_paolo': 'errore' } });
  pagine.lavora = V.vistaChat({ ...d, ordini: { aperti: 1 } }, ADESSO);
  pagine.guasta = V.barra({ ...d, sbk: { finto: false, ok: false, errore: 'giù' } }, ADESSO, 'task');
  pagine.vuota = V.vistaOggi({ ...d, giorno: null, riunioni: [], decisioni: [], raffreddamento: null }, ADESSO);
  for (const [nome, html] of Object.entries(pagine)) {
    assert.doesNotMatch(html, /style\s*=/i, nome);
    assert.doesNotMatch(html, /\son[a-z]+\s*=/i, nome);
    assert.doesNotMatch(html, /onclick|onerror|onload/i, nome);
    assert.doesNotMatch(html, /javascript:/i, nome);
    assert.doesNotMatch(html, /<style|<script|<link|<iframe|<img|<form/i, nome);
    assert.doesNotMatch(html, /https?:|\/\//i, nome);
    controllaSicuro(html, nome);
  }
});

test('ogni classe usata nelle viste esiste nel foglio di stile', () => {
  const css = leggi('../pannello/pubblico/stile.css');
  const d = tutto();
  d.ordini.aperti = 1;
  d.sbk = { finto: true, ok: false, errore: 'x' };
  d.raffreddamento.righe.push({ nome: 'Tom Baker', cerchia: 'active', rapporto: 0.8, stato: 'steady', livello: 'stabile' });
  d.riunioni.push({ ...d.riunioni[0], id: 'evt_x', inizio: '2026-03-12T09:10:00.000Z', brief: null });
  d.task[2].scadenza = '2026-03-01';
  const ui = { testi: { bz_giulia: 'x' }, copiate: { bz_mario: true }, errori: { 'bozza:bz_paolo': 'e', giro: 'e' } };
  const pagine = Object.values(tutteLeViste(d, ADESSO, ui));
  pagine.push(V.vistaPersone(d, ADESSO, { scheda: { stato: 'ok', nome: 'Mario Rossi', persona: PERSONA_MARIO, collegati: COLLEGATI_MARIO } }));
  pagine.push(V.vistaPersone(d, ADESSO, { scheda: { stato: 'sbk', nome: 'x' } }));
  pagine.push(V.vistaPersone(d, ADESSO, { scheda: { stato: 'carica', nome: 'x' } }));
  pagine.push(V.vistaOggi({ ...d, giorno: null }, ADESSO));
  pagine.push(V.vistaChat({ ...d, chat: [], ordini: { aperti: 0 } }, ADESSO));
  pagine.push(leggi('../pannello/pubblico/index.html'));

  // Classi che servono solo come appiglio (per le prove o per leggere l'HTML), senza uno stile loro.
  const SOLO_APPIGLIO = new Set(['riunione', 'bozza', 'bozze', 'sez-giorno', 'sez-trapoco', 'sez-piutardi', 'sez-decidere',
    'sez-raffreddano', 'voce-oggi', 'voce-rispondere', 'voce-task', 'voce-persone', 'stato-dafare', 'stato-incorso',
    'pallino-dafare', 'l0', 'quadrante', 'quadrante-q2', 'quadrante-q3', 'quadrante-q4', 'quadrante-qx',
    'etichetta-fonte']);
  const usate = new Set();
  for (const html of pagine) {
    for (const m of html.matchAll(/\sclass="([^"]*)"/g)) for (const c of m[1].split(/\s+/).filter(Boolean)) usate.add(c);
  }
  assert.ok(usate.size > 120, `poche classi trovate: ${usate.size}`);
  const mancanti = [...usate].filter((c) => !SOLO_APPIGLIO.has(c) && !new RegExp(`\\.${c}(?![A-Za-z0-9_-])`).test(css));
  assert.deepEqual(mancanti, []);
  for (let p = 0; p <= 100; p += 5) assert.match(css, new RegExp(`\\.w-${p}\\s*\\{\\s*width:`), `manca .w-${p}`);
  for (const livello of ['l1', 'l2', 'l3']) assert.match(css, new RegExp(`\\.cella\\.${livello}\\s*\\{`));
});

test('index.html e stile.css: niente script o stili in linea, niente indirizzi esterni', () => {
  const html = leggi('../pannello/pubblico/index.html');
  const css = leggi('../pannello/pubblico/stile.css');
  for (const [nome, sorgente] of [['index.html', html], ['stile.css', css]]) {
    assert.doesNotMatch(sorgente, /<style/i, nome);
    assert.doesNotMatch(sorgente, /style\s*=/i, nome);
    assert.doesNotMatch(sorgente, /https?:\/\//i, nome);
    assert.doesNotMatch(sorgente, /\/\//, nome);
    assert.doesNotMatch(sorgente, /javascript:/i, nome);
  }

  const script = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
  assert.equal(script.length, 1);
  assert.equal(conta(html.toLowerCase(), '<script'), 1);
  assert.match(script[0][1], /type="module"/);
  assert.match(script[0][1], /src="\/app\.js"/);
  assert.equal(script[0][2].trim(), '');
  for (const t of tag(html)) {
    assert.doesNotMatch(t.replace(/"[^"]*"/g, '""'), /\son[a-z]+\s*=/i, t.slice(0, 60));
  }

  assert.match(html, /<meta name="jarvis-token" content="">/);
  assert.match(html, /<link rel="stylesheet" href="\/stile\.css">/);
  assert.match(html, /<link rel="icon" href="data:image\/svg\+xml,[^"]+">/);
  assert.match(html, /<html lang="it">/);
  for (const m of html.matchAll(/\s(?:src|href|action)="([^"]*)"/g)) {
    assert.match(m[1], /^(\/[a-z]+\.(css|js)$|data:image\/svg\+xml,)/, m[1].slice(0, 60));
  }
  assert.doesNotMatch(html, /<form|<iframe|<img|<object|<embed|<base/i);
  for (const id of ['barra', 'contenuto', 'chat-messaggi', 'chat-testo', 'chat-invia', 'chat-errore', 'striscia']) {
    assert.equal(conta(html, `id="${id}"`), 1, `id ${id}`);
  }
  assert.match(html, /Il pannello non risponde, riprovo…/);
  assert.match(html, /Chiedi alla memoria, oppure: chi è Mario Rossi · bozza per Lucia Bianchi · giro/);

  assert.doesNotMatch(css, /@import/i);
  assert.doesNotMatch(css, /url\(/i);
  assert.doesNotMatch(css, /expression\(/i);
  assert.match(css, /prefers-reduced-motion:\s*reduce/);
  assert.match(css, /--accento:\s*#22c55e/);
  assert.equal(conta(css, '{'), conta(css, '}'));
});

test('viste.js non tocca il DOM né la rete; app.js manda sempre il token e non usa codice in linea', () => {
  const viste = leggi('../pannello/pubblico/viste.js').replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.doesNotMatch(viste, /\b(document|window|fetch|localStorage|innerHTML|navigator)\b/);
  assert.doesNotMatch(viste, /^\s*import\s/m);

  const app = leggi('../pannello/pubblico/app.js').replace(/^\s*\/\/.*$/gm, '');
  assert.equal(conta(app, 'fetch('), 1);
  assert.match(app, /'X-Jarvis-Token': token/);
  assert.match(app, /'Content-Type'\] = 'application\/json'/);
  assert.match(app, /from '\.\/viste\.js'/);
  assert.equal(conta(app, '.innerHTML'), 1);
  assert.match(app, /modello\.innerHTML = html;/);
  assert.doesNotMatch(app, /\beval\(|new Function|document\.write|insertAdjacentHTML|outerHTML|setAttribute\('style'/);
  assert.doesNotMatch(app, /https?:\/\//);
  for (const percorso of ['/api/tutto', '/api/persona?nome=', '/api/messaggio', '/api/decisione', '/api/bozza', '/api/task', '/api/giro']) {
    assert.ok(app.includes(`'${percorso}'`), percorso);
  }
  assert.match(app, /OGNI_VISIBILE = 3000/);
  assert.match(app, /OGNI_NASCOSTA = 15000/);
});
