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
// Lo stato in modalità «vero»: dati dalle fonti della persona (qui tutti inventati), senza SBK.
const vero = () => JSON.parse(leggi('./finti/tutto-vero.json'));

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
  'h4', 'header', 'i', 'input', 'label', 'li', 'nav', 'ol', 'p', 'path', 'q', 'rect', 's', 'section', 'span', 'strong',
  'summary', 'svg', 'textarea', 'time', 'ul']);

/** Il valore di un attributo com'è scritto nell'HTML, con le entità rimesse in chiaro. */
function inChiaro(valore) {
  return valore.replace(/&(amp|lt|gt|quot|#39);/g, (e) => ENTITA[e]);
}

/** I collegamenti verso fuori (https) di un pezzo di HTML: il tag intero e l'indirizzo in chiaro. */
function esterni(html) {
  return tag(html).filter((t) => /\shref="https:/i.test(t)).map((t) => ({ tag: t, href: inChiaro(/\shref="([^"]*)"/.exec(t)[1]) }));
}

/**
 * Controlla che l'HTML non possa eseguire niente né portare stili in linea:
 * solo i tag che le viste usano, nessun attributo style o on…, indirizzi solo interni (#…) o mailto:.
 * I valori degli attributi stanno sempre fra virgolette doppie e le virgolette dei dati sono protette,
 * quindi tolti i valori resta solo quello che le viste hanno scritto di loro.
 *
 * Con `esterni: true` (lo stato della modalità «vero», che porta i collegamenti delle fonti) passa anche
 * un indirizzo https, ma solo su un <a> che si apre in un'altra scheda con rel="noopener noreferrer" e solo
 * se è uguale a quello che dà linkSicuro. Senza, come sempre: nessun indirizzo verso fuori.
 */
function controllaSicuro(html, dove = '', { esterni: conEsterni = false } = {}) {
  for (const t of tag(html)) {
    const nome = /^<\/?([A-Za-z0-9!]+)/.exec(t)[1].toLowerCase();
    assert.ok(TAG_PERMESSI.has(nome), `${dove}: tag non previsto ${t.slice(0, 80)}`);
    const senzaValori = t.replace(/"[^"]*"/g, '""');
    assert.doesNotMatch(senzaValori, /[\s"]style\s*=/i, `${dove}: attributo style in ${t.slice(0, 80)}`);
    assert.doesNotMatch(senzaValori, /[\s"]on[a-z]+\s*=/i, `${dove}: gestore in linea in ${t.slice(0, 80)}`);
    assert.doesNotMatch(senzaValori, /[\s"]srcdoc\s*=|[\s"]src\s*=/i, `${dove}: attributo src in ${t.slice(0, 80)}`);
    assert.doesNotMatch(senzaValori, /'/, `${dove}: apice fuori da un valore in ${t.slice(0, 80)}`);
    let fuori = false;
    for (const m of t.matchAll(/\shref="([^"]*)"/g)) {
      if (conEsterni && /^https:/i.test(m[1])) {
        fuori = true;
        const indirizzo = inChiaro(m[1]);
        assert.equal(V.linkSicuro(indirizzo), indirizzo, `${dove}: indirizzo non passato da linkSicuro ${m[1].slice(0, 80)}`);
        assert.equal(nome, 'a', `${dove}: indirizzo verso fuori su un tag che non è <a> ${t.slice(0, 80)}`);
        assert.match(t, /\shref="[^"]*" target="_blank" rel="noopener noreferrer">$/, `${dove}: collegamento verso fuori senza target e rel ${t.slice(0, 120)}`);
        continue;
      }
      assert.match(m[1], /^(#|mailto:)/, `${dove}: indirizzo non permesso ${m[1].slice(0, 80)}`);
    }
    // target e rel stanno solo sui collegamenti verso fuori: mai su quelli interni o sul mailto.
    if (!fuori) assert.doesNotMatch(senzaValori, /[\s"](target|rel)\s*=/i, `${dove}: target o rel fuori posto in ${t.slice(0, 80)}`);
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
    // la home con tutti i riquadri di Oggi (vedi conHome più sotto)
    oggi: V.vistaOggi(conHome(dati), adesso, ui),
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
    'raffreddamento', 'persone', 'chat', 'ordini', 'collegamenti']) {
    assert.ok(chiave in d, `manca ${chiave}`);
  }
  // Le fonti a cui collegarsi: almeno una per stato, ognuna con tutti i suoi campi (anche quando sono vuoti).
  assert.deepEqual([...new Set(d.collegamenti.voci.map((v) => v.stato))].sort(), ['collegata', 'da-collegare', 'errore', 'in-attesa']);
  for (const v of d.collegamenti.voci) assert.deepEqual(Object.keys(v), ['id', 'nome', 'stato', 'letta', 'dettaglio', 'come'], v.id);
  assert.ok(Date.parse(d.collegamenti.controllato) <= Date.parse(ADESSO));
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
  assert.deepEqual([...new Set(d.task.map((t) => t.stato))].sort(), ['aspetta te', 'da fare', 'fatto', 'in attesa', 'in corso']);
  // Arrivano già nell'ordine dei gruppi, e la mossa ce l'ha solo un task che aspetta la persona.
  assert.deepEqual(d.task.map((t) => V.gruppoDi(t)), [...d.task.map((t) => V.gruppoDi(t))].sort((a, b) =>
    V.GRUPPI_TASK.findIndex((g) => g.id === a) - V.GRUPPI_TASK.findIndex((g) => g.id === b)));
  assert.deepEqual(d.task.filter((t) => t.mossa).map((t) => t.stato), ['aspetta te']);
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
  // I numeri accanto alle viste contano solo quello che aspetta una mossa: domande e riunioni tra poco, bozze
  // pronte, task che aspettano la persona (non tutti quelli aperti). Dove non c'è niente del genere, nessun numero.
  assert.deepEqual(V.contatori(d, ADESSO), { oggi: 2, rispondere: 4, task: 3, persone: 0, chat: 0, scrivo: 0, sumisura: 0 });
  assert.ok(html.includes('<span class="voce-nome">Task</span><span class="conta conta-mossa num" title="3 task aspettano te" ' +
    'aria-label="3 task aspettano te">3</span></a>'));
  assert.ok(html.includes('<span class="conta conta-mossa num" title="4 bozze pronte" aria-label="4 bozze pronte">4</span>'));
  assert.ok(html.includes('<span class="voce-nome">Persone</span></a>'), 'accanto a Persone non c\'è nessun numero');
  assert.equal(conta(html, 'class="conta conta-mossa num"'), 3);
  assert.equal(V.contatori({ ...d, task: d.task.filter((x) => x.stato !== 'aspetta te') }, ADESSO).task, 0);
  assert.match(V.barra(d, ADESSO, 'task'), /<a class="voce" href="#task" aria-current="page">/);
  // Le viste stanno in un <nav> tutto loro; sotto, lo stato del giro; in fondo alla barra il riquadro delle fonti.
  const ordine = ['<nav class="voci-nav"', '<div class="giro"', '<section class="fonti-riquadro"'].map((s) => html.indexOf(s));
  assert.ok(ordine.every((p) => p >= 0), ordine.join());
  assert.deepEqual([...ordine].sort((a, b) => a - b), ordine);
  assert.ok(html.endsWith('</section>'), 'il riquadro delle fonti è l\'ultima cosa della barra');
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

// ───────────── Oggi: la home a riquadri ─────────────

// La home con tutti i riquadri che una volta erano le sezioni di Oggi, grandi, nello stesso ordine: la frase, le
// domande, le riunioni, le urgenze, gli avvisi, il giorno, chi si raffredda, le PR; poi le risposte e i task, che la
// frase conta. Le prove di Oggi guardano il contenuto dei riquadri così, come guardavano le sezioni.
const RIQUADRI_DI_OGGI = ['frase', 'decidere', 'riunioni', 'urgenze', 'avvisi', 'giorno', 'raffreddano', 'pr', 'risposte', 'task'];

function conHome(d, tipi = RIQUADRI_DI_OGGI, misura = 'grande') {
  return { ...(d ?? {}), aspetto: { ...(d?.aspetto ?? {}), home: { riquadri: tipi.map((tipo) => ({ tipo, misura })) } } };
}

function oggi(d, adesso = ADESSO, ui = null) {
  return V.vistaOggi(conHome(d), adesso, ui);
}

test('Oggi: la home a riquadri, con dentro la frase e tutto quello che chiede una mossa; il resto è chiuso e si apre', () => {
  const d = tutto();
  const html = oggi(d);
  const t = leggibile(html);

  // In cima la frase: la riunione tra poco, poi la domanda, poi il resto che aspetta te, e la prossima riunione.
  assert.deepEqual(V.numeriOggi(d), { urgenze: 1, risposte: 4, aspettano: 3 });
  assert.match(t, new RegExp('^ Oggi giovedì 12 marzo Modifica la home Cosa tocca a te Tra 12 minuti c\'è « Globex call »: il brief è pronto\\. Prima rispondi a una domanda \\. ' +
    `Poi 1 urgenza , 4 risposte da dare e 3 task che aspettano te \\. Più tardi un'altra riunione , alle ${V.ora(d.riunioni[1].inizio)}\\. Da decidere `));
  assert.ok(html.startsWith('<header class="testata testata-home"><h1>Oggi</h1><p class="testata-sotto">giovedì 12 marzo</p><span class="testata-azioni">' +
    '<button type="button" class="bottone" data-k="modifica" data-azione="home-modifica">'));
  assert.ok(html.includes('<section class="riquadro q-frase m-grande r-1 c-1 l-2 a-2" id="riquadro-frase" data-k="q-frase" aria-labelledby="titolo-frase" ' +
    'data-colonna="1" data-riga="1" data-larghezza="2" data-altezza="2">' +
    '<header class="riquadro-testa"><h2 class="riquadro-titolo" id="titolo-frase">Cosa tocca a te</h2></header><div class="riquadro-corpo">' +
    '<section class="adesso adesso-piena" data-k="adesso" data-chiave="riunione:evt_5521:1:brief|decidere:1|urgenze:1|risposte:4|task:3|dopo:evt_5530:1" ' +
    'aria-label="Cosa tocca a te"><span class="adesso-segno" aria-hidden="true"><svg class="segno-forma"'));
  // Ogni pezzo della frase porta dove sta il resto: la riunione, la domanda, l'urgenza, le bozze, i task, la riunione più tardi.
  assert.deepEqual([...html.matchAll(/<a class="adesso-link[^"]*" href="([^"]*)">/g)].map((m) => m[1]),
    ['#oggi/evt_5521', '#oggi/decidere', '#oggi/urgenze', '#rispondere', '#task', '#oggi/evt_5530']);
  // I numeri hanno il colore della cosa, e accanto sempre la parola.
  assert.ok(html.includes('<a class="adesso-link adesso-rosso" href="#oggi/urgenze"><span class="num">1</span> urgenza</a>'));
  assert.ok(html.includes('<a class="adesso-link adesso-ambra" href="#task"><span class="num">3</span> task che aspettano te</a>'));
  assert.ok(html.includes('«<a class="adesso-link adesso-accento" href="#oggi/evt_5521">Globex call</a>»'));
  // Le ancore a cui porta la frase sono i riquadri (e le riunioni dentro il loro), e app.js le trova con bersaglioOggi.
  for (const ancora of ['urgenze', 'riunioni', 'decidere', 'evt_5521', 'evt_5530']) assert.equal(conta(html, `id="${V.bersaglioOggi(ancora)}"`), 1, ancora);
  assert.equal(V.bersaglioOggi('urgenze'), 'oggi-urgenze');
  assert.equal(V.bersaglioOggi('decidere'), 'oggi-decidere');
  assert.equal(V.bersaglioOggi('evt_5521'), 'riunione-evt_5521');
  // Quando i minuti passano la frase cambia le parole ma non la chiave: app.js fa vedere solo i cambi veri.
  const dopo = V.fraseOggi(d, Date.parse(ADESSO) + 5 * 60000);
  assert.match(leggibile(dopo.frase), /^Tra 7 minuti/);
  assert.equal(dopo.chiave, V.fraseOggi(d, ADESSO).chiave);
  assert.notEqual(V.fraseOggi({ ...d, decisioni: [] }, ADESSO).chiave, V.fraseOggi(d, ADESSO).chiave);

  // I riquadri stanno nell'ordine scelto, ognuno al suo posto sulla griglia (grandi: due colonne e due righe).
  assert.deepEqual([...html.matchAll(/<section class="riquadro q-([a-z]+) m-grande (r-\d+ c-\d+)/g)].map((m) => `${m[1]} ${m[2]}`),
    ['frase r-1 c-1', 'decidere r-1 c-3', 'riunioni r-3 c-1', 'urgenze r-3 c-3', 'avvisi r-5 c-1', 'giorno r-5 c-3', 'raffreddano r-7 c-1', 'risposte r-9 c-1', 'task r-9 c-3']);
  // (una home salvata dalla 0.1.1, solo tipo e misura in ordine, si mette sulla griglia come la mostrava la 0.1.1)
  // il riquadro delle PR c'era nella scelta (in r-7 c-3), ma in modalità esempio senza PR non c'è da dove leggerle: non
  // si mostra, e il suo posto resta suo, vuoto, pronto per quando le PR si leggono
  assert.doesNotMatch(html, /q-pr|Le tue PR/);
  // Niente nasce aperto: il brief e le altre voci del giorno si aprono con un clic.
  assert.doesNotMatch(html, /<details[^>]* open/);
  assert.deepEqual([...html.matchAll(/<details class="piega piega-([a-z]+)"/g)].map((m) => m[1]), ['brief', 'voci', 'voci', 'voci']);
  assert.deepEqual([...html.matchAll(/<summary class="piega-testa">(.*?)<\/summary>/g)].map((m) => leggibile(m[1]).trim()),
    ['Brief 2 persone · 1 promessa aperta · punti aperti', 'Le storie di oggi 2', 'Relazioni 2', 'Cosa è cambiato in memoria 1']);
  const fuori = leggibile(html.replace(/<details class="piega[\s\S]*?<\/details>/g, ''));
  assert.match(fuori, /Da decidere Apri Da decidere Preparo una bozza .* Sì No Apri la scheda di Chiara Fontana Riunioni Apri Riunioni Tra poco Globex call tra 12 minuti .* Con Giulia Conti ?, Marco Ferri .*Più tardi .* Initech intro .* Urgenze Apri Urgenze Globex terms .* Da fare: reply before Thursday\. /);
  assert.doesNotMatch(fuori, /Promesse aperte|Punti aperti|Three messages across email/);

  assert.ok(t.includes(`tra 12 minuti · ${V.fascia(d.riunioni[0].inizio, 30)}`));
  if (ORA_ITALIANA) assert.match(t, /tra 12 minuti · 10:30-11:00/);
  assert.match(t, /Globex · VP Finance/);
  assert.match(t, /punteggio 81,2 · ultimo contatto ieri/);
  assert.match(t, /Promesse aperte Send the signed NDA back by Friday/);
  assert.match(t, /Punti aperti Two points are still open on the term sheet/);
  assert.match(t, /email · 11 mar 2026 · Term sheet markup/);
  assert.match(html, /<a class="partecipante" href="#persone\/Giulia%20Conti"/);
  assert.ok(t.includes(V.ora(d.riunioni[1].inizio)));
  assert.match(t, /il brief arriva 20 minuti prima/);

  assert.match(t, /Preparo una bozza per riallacciare con Chiara Fontana\?/);
  assert.match(t, /non vi sentite da 2,1 volte il suo ritmo abituale/);
  assert.match(html, /data-azione="decisione-si" data-id="dec_41c9" data-risposta="si"/);
  assert.match(html, /data-azione="decisione-no" data-id="dec_41c9" data-risposta="no"/);

  assert.match(t, /Globex sent a markup of the term sheet/);
  for (const titolo of ['Urgenze', 'Le storie di oggi', 'Relazioni', 'Cosa è cambiato in memoria']) assert.ok(t.includes(titolo), titolo);
  for (const inglese of ['Urgent ', "Today's Stories", 'Relationships', 'Knowledge Updates']) assert.ok(!t.includes(inglese), `titolo non tradotto: ${inglese}`);
  assert.match(t, /Da fare: reply before Thursday\./);
  assert.match(t, /Da fare: confirm the start date\./);
  assert.equal(conta(html, 'class="voce-giorno urgente"'), 1);
  assert.equal(conta(html, 'class="segno-urgente"'), 1);

  assert.match(t, /Si raffreddano Apri Si raffreddano Chiara Fontana cerchia stretta 2,1 volte il suo ritmo freddo/);
  assert.match(t, /1,6 volte il suo ritmo/);
  assert.match(html, /<a class="nome" href="#persone\/Chiara%20Fontana">Chiara Fontana<\/a>/);
  assert.match(html, /class="raffredda livello-freddo"/);
  for (const w of ['w-70', 'w-55', 'w-45']) assert.match(html, new RegExp(`misura-piena ${w}`));
  assert.match(html, /pillola pillola-freddo">freddo</);
  assert.equal(conta(html, 'pillola pillola-tiepido">tiepido<'), 2);
  assert.match(t, /3 avvisi oggi su 5 al massimo/);
  // Un riquadro senza niente da dire lo dice, senza blocchi vuoti.
  assert.match(t, /Avvisi Apri Avvisi Nessun avviso\./);
  // Ogni riquadro si apre: quelli con una vista loro ci portano, gli altri si aprono per intero.
  assert.deepEqual([...html.matchAll(/<a class="riquadro-apri" href="([^"]*)">/g)].map((m) => m[1]),
    ['#dettaglio/decidere', '#dettaglio/riunioni', '#dettaglio/urgenze', '#dettaglio/avvisi', '#dettaglio/giorno', '#dettaglio/raffreddano', '#rispondere', '#task']);
});

test('Oggi: i testi lunghi si tagliano a poche righe con «mostra tutto», quelli corti restano come sono', () => {
  const css = leggi('../pannello/pubblico/stile.css');
  const lungo = 'Una frase abbastanza lunga da non stare in due righe del pannello. '.repeat(5).trim();
  const d = tutto();
  d.giorno.sintesi = lungo;
  d.giorno.sezioni[0].voci[0].testo = lungo;
  d.giorno.sezioni[1].voci[0].testo = 'riga uno\nriga due\nriga tre';
  const html = oggi(d);
  const mostra = '<details class="tutto"><summary><span class="tutto-apri">mostra tutto</span><span class="tutto-chiudi">mostra meno</span></summary></details>';
  assert.ok(html.includes(`<p class="sintesi taglia" lang="en">${lungo}</p>${mostra}`));
  assert.ok(html.includes(`<p class="testo-sbk taglia" lang="en">${lungo}</p>${mostra}`));
  assert.ok(html.includes(`<p class="testo-sbk taglia" lang="en">riga uno\nriga due\nriga tre</p>${mostra}`), 'anche tre righe corte sono troppe');
  assert.equal(conta(html, mostra), 3);
  // Il testo è lì una volta sola e intero: tagliarlo e riaprirlo è solo stile, senza codice.
  assert.equal(conta(html, lungo), 2);
  assert.match(css, /\.taglia\s*\{[^}]*-webkit-line-clamp:\s*2;[^}]*overflow:\s*hidden;/);
  assert.match(css, /\.taglia:has\(\+ \.tutto\[open\]\)\s*\{[^}]*display:\s*block;/);
  assert.match(css, /\.tutto\[open\] \.tutto-apri,\s*\.tutto:not\(\[open\]\) \.tutto-chiudi\s*\{\s*display:\s*none;/);
  // Con i testi dell'esempio, che sono corti, non c'è niente da tagliare.
  const corto = oggi(tutto());
  assert.doesNotMatch(corto, /taglia|mostra tutto/);
  assert.ok(corto.includes('<p class="sintesi" lang="en">Globex sent a markup'));
  // Il messaggio ricevuto in una bozza si taglia a tre righe.
  const v = vero();
  v.bozze[0].estratto = lungo + '\n' + lungo;
  assert.ok(V.vistaRispondere(v, ADESSO).includes(`<p class="estratto-testo taglia taglia-3">${lungo}\n${lungo}</p>${mostra}`));
  assert.match(css, /\.taglia-3\s*\{[^}]*-webkit-line-clamp:\s*3;/);
});

test('Oggi: i casi vuoti', () => {
  const primo = tutto();
  primo.giorno = null;
  primo.giro.ultimo = null;
  primo.riunioni = [];
  primo.decisioni = [];
  primo.raffreddamento = null;
  const t1 = leggibile(oggi(primo));
  assert.match(t1, /Sto facendo il primo giro…/);
  // Senza riunioni né domande né urgenze la frase comincia da quello che aspetta te nelle altre viste; i riquadri
  // scelti restano e dicono che non c'è niente, senza blocchi vuoti.
  assert.match(t1, /^ Oggi giovedì 12 marzo Modifica la home Cosa tocca a te Ti aspettano 4 risposte da dare \. Poi 3 task che aspettano te \. Da decidere Apri Da decidere Nessuna domanda aperta\./);
  assert.match(t1, /Riunioni Apri Riunioni Nessuna riunione oggi né domani\. Urgenze Apri Urgenze Nessuna urgenza\./);
  assert.match(t1, /Si raffreddano Apri Si raffreddano Nessuna relazione si sta raffreddando\./);
  assert.doesNotMatch(oggi(primo), /<details|class="pieghe"/);
  assert.doesNotMatch(leggibile(oggi(tutto())), /niente chiede una tua mossa/);
  // Niente che aspetta te, da nessuna parte: lo dice la frase. Prima del primo giro dice che lo sta facendo.
  const niente = { ...primo, bozze: [], task: [], giro: { ...primo.giro, ultimo: ADESSO } };
  assert.match(leggibile(oggi(niente)), /^ Oggi giovedì 12 marzo Modifica la home Cosa tocca a te Adesso niente chiede una tua mossa\. Da decidere /);
  assert.equal(V.fraseOggi(niente, ADESSO).poi, '');
  assert.match(leggibile(oggi({ ...niente, giro: primo.giro })), /Cosa tocca a te Sto facendo il primo giro\. Fra poco qui trovi quello che tocca a te\. Da decidere /);
  assert.equal(conta(oggi(niente).replace(/<a class="riquadro-apri"[^>]*>/g, ''), '<a '), 0, 'nessun collegamento nei riquadri vuoti');
  // Con le sole riunioni più tardi la frase dice quando c'è la prossima, e il riquadro le elenca sotto «Più tardi».
  const soloTardi = tutto();
  soloTardi.riunioni.shift();
  assert.match(oggi(soloTardi), /<section class="riquadro q-riunioni[^"]*" id="oggi-riunioni"/);
  assert.match(leggibile(oggi(soloTardi)), new RegExp(`Cosa tocca a te C'è una domanda per te \\. Poi 1 urgenza , 4 risposte da dare e 3 task che aspettano te \\. ` +
    `La prossima riunione è alle ${V.ora(soloTardi.riunioni[0].inizio)}\\. Da decidere`));
  assert.match(leggibile(oggi(soloTardi)), /Riunioni Più tardi .* Initech intro/);
  // La riunione cominciata, o che comincia adesso; un'altra tra poco si dice in minuti.
  const cominciata = V.fraseOggi(tutto(), Date.parse(tutto().riunioni[0].inizio) + 5 * 60000);
  assert.match(leggibile(cominciata.frase), /^« Globex call » è cominciata da 5 minuti\.$/);
  // a riunione cominciata la domanda non viene «prima»: sta con il resto
  assert.match(leggibile(cominciata.poi), /^Poi 1 domanda per te , 1 urgenza , 4 risposte da dare e 3 task che aspettano te \./);
  assert.match(leggibile(V.fraseOggi(tutto(), tutto().riunioni[0].inizio).frase), /^« Globex call » comincia adesso: il brief è pronto\.$/);
  const due = tutto();
  due.riunioni[1].inizio = new Date(Date.parse(ADESSO) + 18 * 60000).toISOString();
  assert.match(leggibile(V.fraseOggi(due, ADESSO).poi), /Più tardi un'altra riunione , tra 18 minuti\.$/);
  // una seconda riunione già cominciata non si dice «più tardi»: sta nel blocco «Tra poco»
  due.riunioni[1].inizio = new Date(Date.parse(ADESSO) - 5 * 60000).toISOString();
  assert.doesNotMatch(leggibile(V.fraseOggi(due, ADESSO).poi), /Più tardi|cominciata/);
  // due riunioni già cominciate e una domani: della terza si dicono il giorno e l'ora, non i minuti
  const domani = tutto();
  domani.riunioni = [
    { ...domani.riunioni[0], id: 'a', inizio: new Date(Date.parse(ADESSO) - 10 * 60000).toISOString() },
    { ...domani.riunioni[0], id: 'b', inizio: new Date(Date.parse(ADESSO) - 5 * 60000).toISOString() },
    { ...domani.riunioni[1], id: 'c', inizio: new Date(Date.parse(ADESSO) + 26 * 3600000).toISOString() },
  ];
  const fd = V.fraseOggi(domani, ADESSO);
  assert.match(leggibile(fd.frase), /^« Globex call » è cominciata da 10 minuti\.$/);
  assert.match(leggibile(fd.poi), new RegExp(`Più tardi un'altra riunione , domani alle ${V.ora(domani.riunioni[2].inizio)}\\.$`));
  // una riunione senza titolo
  const senzaTitolo = tutto();
  senzaTitolo.riunioni[0].titolo = '';
  assert.match(leggibile(V.fraseOggi(senzaTitolo, ADESSO).frase), /^Tra 12 minuti c'è una riunione : il brief è pronto\.$/);
  senzaTitolo.riunioni[0].inizio = new Date(Date.parse(ADESSO) - 60000).toISOString();
  assert.match(leggibile(V.fraseOggi(senzaTitolo, ADESSO).frase), /^ La riunione è cominciata da 1 minuto\.$/);
  // Più domande, più riunioni più tardi; senza il brief, lo dice.
  const tante = tutto();
  tante.decisioni = [tante.decisioni[0], { ...tante.decisioni[0], id: 'dec_2' }];
  tante.riunioni.push({ ...tante.riunioni[1], id: 'evt_9', inizio: new Date(Date.parse(tante.riunioni[1].inizio) + 3600000).toISOString() });
  tante.riunioni[0].brief = null;
  const f = V.fraseOggi(tante, ADESSO);
  assert.match(leggibile(f.frase), /: sto preparando il brief\.$/);
  assert.match(leggibile(f.poi), new RegExp(`^Prima rispondi a 2 domande \\. Poi .* Più tardi altre 2 riunioni , la prima alle ${V.ora(tante.riunioni[1].inizio)}\\.$`));

  const senza = tutto();
  senza.giorno = null;
  const t2 = leggibile(oggi(senza));
  assert.match(t2, /Il brief di oggi non è ancora arrivato\./);
  assert.doesNotMatch(t2, /primo giro/);

  const attesa = tutto();
  attesa.riunioni[0].brief = null;
  const t3 = leggibile(oggi(attesa));
  assert.match(t3, /Sto preparando il brief…/);
  assert.match(t3, /Con Giulia Conti ?, Marco Ferri/);
  assert.doesNotMatch(t3, /Punti aperti/);

  const senzaPunti = tutto();
  senzaPunti.riunioni[0].brief.punti = null;
  assert.match(leggibile(oggi(senzaPunti)), /non ci sono punti aperti/);

  // Stato del tutto vuoto: non deve rompersi.
  assert.match(leggibile(oggi({})), /Sto facendo il primo giro…/);
  assert.match(leggibile(oggi(null)), /Sto facendo il primo giro\./);
});

test('Oggi: riunione già cominciata, sezione «altro», riga stabile', () => {
  const d = tutto();
  d.riunioni[0].inizio = '2026-03-12T09:13:00.000Z';
  d.giorno.sezioni.push({ chiave: 'altro', titolo: 'Open Loops', voci: [{ titolo: 'Budget', testo: 'Still pending.' }] });
  d.raffreddamento.righe.push({ nome: 'Tom Baker', cerchia: 'active', rapporto: 0.8, stato: 'steady', livello: 'stabile' });
  d.raffreddamento.righe.push({ nome: 'Anna Greco', cerchia: 'board', rapporto: 9, stato: 'unknown state', livello: 'boh' });
  const html = oggi(d);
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
  assert.ok(leggibile(oggi(domani)).includes(`domani ${V.ora('2026-03-13T08:00:00.000Z')}`));
});

test('la home a misura piccola: in ogni riquadro il numero e la cosa più importante, mai un testo tagliato', () => {
  // la frase, il giorno e la chat hanno un minimo più grande di una casella: si provano a parte, qui sotto
  const tipi = ['decidere', 'riunioni', 'urgenze', 'raffreddano', 'risposte', 'task', 'persone', 'fonti', 'slack'];
  const html = V.vistaOggi(conHome(tutto(), tipi, 'piccolo'), ADESSO);
  const t = leggibile(html);
  for (const atteso of [
    'Da decidere 1 domanda per te su Chiara Fontana Rispondi',
    'Riunioni tra 12 min Globex call poi un\'altra',
    'Urgenze 1 urgenza Globex terms',
    'Si raffreddano 3 si raffreddano 1 freddo: Chiara Fontana',
    'Risposte da dare 4 risposte da dare Giulia Conti e altri 3',
    'Task 3 task aspettano te il primo: scade oggi',
    'Le tue fonti 2/5 fonti collegate',
    'Messaggi di Slack Slack non è ancora collegato.',
  ]) assert.ok(t.includes(atteso), atteso);
  // niente testi tagliati da «mostra tutto»
  assert.doesNotMatch(html, /taglia|mostra tutto/);
  // la frase e il giorno non stanno in una casella (almeno 2 × 1), la chat nemmeno (almeno 1 × 2): una home salvata
  // più piccola li porta al loro minimo
  const minimi = V.vistaOggi(conHome(tutto(), ['frase', 'giorno', 'chat'], 'piccolo'), ADESSO);
  assert.deepEqual([...minimi.matchAll(/<section class="riquadro q-([a-z]+) m-([a-z]+) r-\d+ c-\d+ l-(\d) a-(\d)"/g)].map((m) => m.slice(1).join(' ')),
    ['frase largo 2 1', 'giorno largo 2 1', 'chat alto 1 2']);
  // i numeri hanno il colore della cosa: ambra quello che aspetta te, rosso le urgenze, l'accento la riunione vicina
  assert.match(html, /<div class="q-piccolo q-ambra"><p class="q-cifra num">1<\/p><p class="q-cosa">domanda per te<\/p>/);
  assert.match(html, /<div class="q-piccolo q-rosso"><p class="q-cifra num">1<\/p><p class="q-cosa">urgenza<\/p>/);
  assert.match(html, /<div class="q-piccolo q-accento"><p class="q-cifra num">tra 12 min<\/p>/);
  // la chat ha il suo posto: la riempie app.js con la chat vera, che è una sola nella pagina
  assert.match(minimi, /<div class="posto-chat posto-elenco" data-posto="chat" data-esterno="1"><\/div>/);
  // Slack: niente «tempo reale» promesso, dice ogni quanto si aggiorna; con un messaggio da Slack lo mostra
  assert.match(t, /Si aggiorna ogni 5 minuti, a ogni lettura delle fonti\. In tempo reale: in arrivo\./);
  const conSlack = tutto();
  conSlack.bozze[0] = { ...conSlack.bozze[0], fonte: 'slack', dove: '#acme-pilot' };
  assert.match(leggibile(V.vistaOggi(conHome(conSlack, ['slack'], 'largo'), ADESSO)), /Messaggi di Slack Apri Messaggi di Slack GC Giulia Conti #acme-pilot/);
});

test('la home vuota chiede cosa mettere, con le zone e la proposta; in modifica ogni riquadro ha i suoi comandi', () => {
  const vuota = V.vistaOggi(conHome(tutto(), []), ADESSO);
  const t = leggibile(vuota);
  assert.match(t, /^ Oggi giovedì 12 marzo Cosa vuoi avere sotto controllo nella home\? Premi un «\+» e scegli un riquadro: va proprio in quella casella\. Poi lo puoi spostare dove vuoi, ingrandire o togliere\. Parti da una proposta: 4 riquadri/);
  // ogni «+» sa la sua casella: il riquadro scelto va lì
  assert.match(vuota, /data-k="zona-2-3" data-azione="home-aggiungi" data-riga="2" data-colonna="3">/);
  assert.equal(conta(vuota, 'data-azione="home-aggiungi"'), 8, 'due righe di zone con il +, su quattro colonne');
  assert.equal(conta(V.vistaOggi(conHome(tutto(), []), ADESSO, { colonne: 2 }), 'data-azione="home-aggiungi"'), 4, 'su due colonne');
  assert.match(vuota, /data-azione="home-proposta"/);
  assert.doesNotMatch(vuota, /class="riquadro /);
  // Un server di prima non manda l'aspetto: si vede la proposta, mai una home vuota per sbaglio.
  assert.deepEqual([...V.vistaOggi(tutto(), ADESSO).matchAll(/<section class="riquadro q-([a-z]+) m-([a-z]+)/g)].map((m) => `${m[1]}:${m[2]}`),
    ['frase:largo', 'decidere:largo', 'riunioni:grande', 'chat:grande']);

  // In modifica: ogni riquadro sta dove la persona lo ha messo, si prende con il puntatore o con la tastiera, ha le
  // maniglie per la misura e «togli»; il contenuto resta visibile ma fermo; ogni casella vuota ha il suo «+».
  const home = { ...tutto(), aspetto: { home: { riquadri: [
    { tipo: 'frase', colonna: 1, riga: 1, larghezza: 2, altezza: 1 },
    { tipo: 'riunioni', colonna: 4, riga: 1, larghezza: 1, altezza: 3 },
    { tipo: 'decidere', colonna: 2, riga: 3, larghezza: 2, altezza: 1 },
  ] } } };
  const mod = V.vistaOggi(home, ADESSO, { modifica: true });
  assert.match(mod, /<section class="riquadro q-frase m-largo r-1 c-1 l-2 a-1" id="riquadro-frase" data-k="q-frase" aria-labelledby="titolo-frase" data-colonna="1" data-riga="1" data-larghezza="2" data-altezza="1" data-sposta="frase" tabindex="0" aria-roledescription="riquadro spostabile" aria-describedby="home-istruzioni" aria-label="Cosa tocca a te: colonna 1, riga 1, 2 × 1 caselle">/);
  assert.match(mod, /<section class="riquadro q-riunioni m-alto r-1 c-4 l-1 a-3"/, 'alto tre caselle, nell\'ultima colonna');
  assert.match(mod, /<section class="riquadro q-decidere m-largo r-3 c-2 l-2 a-1"/, 'con caselle vuote prima e dopo');
  assert.equal(conta(mod, ' inert>'), 3);
  for (const verso of ['destra', 'basso', 'angolo']) assert.equal(conta(mod, `data-misura-verso="${verso}"`), 3, verso);
  assert.doesNotMatch(mod, /draggable|data-azione="home-misura"|data-azione="home-sposta"/, 'niente trascinamento del browser, niente misure fisse');
  assert.match(leggibile(mod), /Togli Da decidere dalla home/);
  assert.match(leggibile(mod), /Prendi un riquadro e portalo in qualunque casella: un'ombra mostra dove cadrà\. Per la misura tira il bordo destro, quello in basso o l'angolo\. Da tastiera: Tab fino al riquadro, le frecce lo spostano, Maiuscolo e le frecce cambiano la misura\./);
  // le caselle vuote, fino a una riga sotto l'ultimo riquadro: 4 × 4 = 16, meno le 2 + 3 + 2 occupate
  assert.equal(conta(mod, 'data-azione="home-aggiungi"'), 9);
  for (const piena of ['zona-1-1', 'zona-1-2', 'zona-2-4', 'zona-3-2', 'zona-3-3']) assert.ok(!mod.includes(`data-k="${piena}"`), piena);
  assert.ok(mod.includes('data-k="zona-2-1"') && mod.includes('data-k="zona-4-4"'));
  // con due colonne (finestra stretta) si aggiunge e si toglie, ma non si sposta: lo dice
  const stretta = V.vistaOggi(home, ADESSO, { modifica: true, colonne: 2 });
  assert.doesNotMatch(stretta, /data-sposta|data-misura-verso/);
  assert.match(leggibile(stretta), /Per spostare i riquadri e cambiarne la misura allarga la finestra: servono quattro colonne\./);
  assert.match(mod, /data-azione="home-fatto"/);
  assert.ok(conta(mod, 'data-azione="home-aggiungi"') >= 1);
  // Il catalogo: nome, a cosa serve, un'anteprima con i dati veri (che non si tocca), «Aggiungi»; solo quello che manca.
  const cat = V.vistaOggi(home, ADESSO, { modifica: true, catalogo: true });
  assert.match(cat, /<div class="catalogo" role="dialog" aria-modal="true" aria-labelledby="catalogo-titolo"/);
  const voci = [...cat.matchAll(/data-azione="home-scegli" data-id="([a-z]+)"/g)].map((m) => m[1]);
  assert.ok(!voci.includes('frase') && !voci.includes('riunioni') && !voci.includes('decidere'), 'quello che c\'è già non si offre');
  assert.ok(voci.includes('chat') && voci.includes('slack') && voci.includes('persone'));
  assert.ok(!voci.includes('pr'), 'le PR solo dove c\'è da dove leggerle');
  assert.match(cat, /<div class="anteprima m-[a-z]+" aria-hidden="true" inert>/);
  assert.match(leggibile(cat), /Chat con Jarvis SBK Scrivi un ordine o una domanda, leggi le risposte\. Aggiungi/);
});

test('la frase conta solo i riquadri che ci sono nella home', () => {
  const d = tutto();
  const soloFrase = leggibile(V.vistaOggi(conHome(d, ['frase'], 'largo'), ADESSO));
  // niente riquadri delle cose che aspettano: la frase non dice «niente» come se non ci fosse niente
  assert.match(soloFrase, /Nei riquadri della tua home niente chiede una mossa\./);
  assert.doesNotMatch(soloFrase, /Adesso niente chiede una tua mossa/);
  const conRisposte = leggibile(V.vistaOggi(conHome(d, ['frase', 'risposte'], 'largo'), ADESSO));
  assert.match(conRisposte, /Cosa tocca a te Ti aspettano 4 risposte da dare \./);
  assert.doesNotMatch(conRisposte, /Globex call|urgenza|domanda/);
  const tipi = new Set(['riunioni', 'task']);
  assert.match(leggibile(V.fraseOggi(d, ADESSO, tipi).frase), /^Tra 12 minuti c'è « Globex call »/);
  assert.match(leggibile(V.fraseOggi(d, ADESSO, tipi).poi), /^Poi 3 task che aspettano te \. Più tardi/);
});

test('il dettaglio di un riquadro: il suo contenuto per intero, con la strada per tornare alla home', () => {
  const html = V.vista('dettaglio', tutto(), ADESSO, { dettaglio: 'urgenze' });
  assert.match(leggibile(html), /^ Urgenze Torna alla home Globex terms /);
  assert.match(html, /<div class="dettaglio q-urgenze" data-k="dettaglio-urgenze" id="oggi-urgenze">/);
  assert.match(leggibile(V.vista('dettaglio', tutto(), ADESSO, { dettaglio: 'nessuno' })), /Questo riquadro non c'è\./);
});

// ───────────── Da rispondere ─────────────

test('Da rispondere: le bozze pronte con i loro pulsanti', () => {
  const d = tutto();
  const html = V.vistaRispondere(d, ADESSO);
  const t = leggibile(html);
  // il nome è quello dell'assistente (nei dati di prova «Jarvis SBK»)
  assert.match(t, /Jarvis SBK non invia mai niente: le bozze le mandi tu\./);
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
  assert.ok(html.indexOf('<details class="ripiegate"') > html.lastIndexOf('<textarea'));

  // Una cosa alla volta: nasce aperta solo la prima bozza; le altre mostrano una riga e si aprono con un clic.
  assert.deepEqual([...html.matchAll(/<details class="bozza-apri" data-k="apri"( open)?>/g)].map((m) => Boolean(m[1])), [true, false, false, false]);
  const giulia = articolo(html, 'bozza-bz_giulia');
  assert.match(giulia, /^<article class="scheda bozza" id="bozza-bz_giulia" data-k="bz_giulia"><details class="bozza-apri" data-k="apri" open><summary class="bozza-testa">/);
  // Nella riga che si vede sempre: chi, perché, e una riga della bozza (o del messaggio ricevuto, quando c'è).
  assert.match(leggibile(/<summary class="bozza-testa">.*?<\/summary>/s.exec(giulia)[0]),
    /^ GC Giulia Conti Globex · punteggio 81,2 · ultimo contatto ieri Risponde a Term sheet markup · ricevuta ieri Bozza: Hi Giulia, thanks for the markup\. .*… $/);
  assert.equal(conta(html, '<span class="anteprima-cosa">Bozza:</span>'), 4);
  // Tutto il resto (campi, casella, pulsanti) sta dentro, dopo la riga.
  for (const dentro of ['<dl class="campi"', '<textarea', 'data-azione="bozza-copia"']) {
    assert.ok(giulia.indexOf(dentro) > giulia.indexOf('</summary><div class="bozza-corpo">'), dentro);
  }
  // Restano aperte anche le bozze in cui si sta scrivendo o in cui un'azione è andata male.
  const conTesto = V.vistaRispondere(d, ADESSO, { testi: { bz_paolo: 'x' }, errori: { 'bozza:bz_lucia': 'Non ha funzionato.' } });
  assert.deepEqual([...conTesto.matchAll(/<details class="bozza-apri" data-k="apri"( open)?>/g)].map((m) => Boolean(m[1])), [true, false, true, true]);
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
  assert.match(t, /Jarvis SBK non invia mai niente/);
  assert.equal(conta(html, '<textarea'), 0);
  assert.doesNotMatch(html, /<details/);

  const soloChiuse = tutto();
  soloChiuse.bozze = soloChiuse.bozze.filter((b) => b.stato !== 'pronta');
  const t2 = leggibile(V.vistaRispondere(soloChiuse, ADESSO));
  assert.match(t2, /Nessuna risposta in sospeso\./);
  assert.match(t2, /Inviate e scartate oggi 2/);
});

// ───────────── Task ─────────────

test('Task: i gruppi nell\'ordine giusto, ognuno con il suo numero; «Fatti» chiuso', () => {
  const d = tutto();
  const chiuso = V.vistaTask(d, ADESSO);
  const t = leggibile(chiuso);
  assert.match(t, /^ Task 11 aperti su 13 3 aspettano te 3 in corso 2 in attesa di altri 3 da fare 2 fatti Tutti 13 Da SBK 8 Dal task manager 5 Aspettano te 3 /);
  // I gruppi: stato → nome, nell'ordine in cui si leggono, ognuno con quanti task ha.
  assert.deepEqual(V.GRUPPI_TASK.map((g) => [g.stato, g.nome]), [['aspetta te', 'Aspettano te'], ['in corso', 'In corso'],
    ['in attesa', 'In attesa di altri'], ['da fare', 'Da fare'], ['fatto', 'Fatti']]);
  assert.deepEqual([...chiuso.matchAll(/<details class="gruppo gruppo-([a-z]+)" data-k="\1"( open)?><summary class="gruppo-testa">(.*?)<\/summary>/g)]
    .map((m) => [m[1], Boolean(m[2]), leggibile(m[3]).trim()]),
  [['aspetta', true, 'Aspettano te 3'], ['incorso', true, 'In corso 3'], ['attesa', true, 'In attesa di altri 2'],
    ['dafare', true, 'Da fare 3'], ['fatto', false, 'Fatti 2']]);
  assert.deepEqual(V.gruppiTask(d.task).map((g) => g.task.length), [3, 3, 2, 3, 2]);
  // Ogni task sta nel gruppo del suo stato, e dentro il gruppo resta l'ordine del server.
  const righeDi = (html, gruppo) => [...new RegExp(`<details class="gruppo gruppo-${gruppo}"[\\s\\S]*?</details>`).exec(html)[0]
    .matchAll(/<li class="task stato-([a-z]+)[^"]*" id="task-([^"]*)"/g)].map((m) => [m[1], m[2]]);
  assert.deepEqual(righeDi(chiuso, 'aspetta'), [['aspetta', 'task_4be2d0'], ['aspetta', 'task_77a3f9'], ['aspetta', 'ES-15']]);
  assert.deepEqual(righeDi(chiuso, 'attesa'), [['attesa', 'task_6ad19e'], ['attesa', 'ES-16']]);
  assert.deepEqual(righeDi(chiuso, 'fatto'), [['fatto', 'task_c2f605'], ['fatto', 'ES-9']]);
  assert.equal(conta(chiuso, 'class="task-riga"'), 13);
  assert.equal(conta(chiuso, 'aria-expanded="false"'), 13);
  assert.doesNotMatch(t, /Scopo/);
  // Lo stato non si ripete su ogni riga: lo dice il gruppo, con il suo pallino e la sua parola.
  for (const g of ['aspetta', 'incorso', 'attesa', 'dafare', 'fatto']) {
    assert.equal(conta(chiuso, `class="pallino pallino-${g}"`), 2, `${g}: uno nella riga di sintesi, uno nella testa del gruppo`);
  }
  assert.doesNotMatch(chiuso, /class="task-stato"/);
  assert.match(chiuso, /class="task stato-fatto" id="task-ES-9"/);

  // Dentro la riga: la mossa che tocca alla persona, poi tipo, fonte, persona; a destra la scadenza.
  assert.match(t, /Reply · Giulia Conti, term sheet Email SBK Q1 · 88 Giulia Conti scade oggi Reconnect/);
  assert.match(t, /Approvare il preventivo del pilot Acme Manca solo il tuo sì al preventivo\. ES-15 Task manager Mario Rossi scade domani In corso 3/);
  assert.match(t, /Preparare la demo per Initech ES-12 Task manager Paolo Riva tra 5 giorni In attesa di altri 2/);
  assert.match(t, /Waiting · signed NDA from Globex Impegno SBK Q2 · 54 Giulia Conti scade domani Far firmare l'ordine ad Acme ES-16 Task manager Tom Baker tra 6 giorni Da fare 3/);
  assert.ok(chiuso.includes('<span class="task-titolo">Approvare il preventivo del pilot Acme</span><span class="task-mossa">'));
  assert.equal(conta(chiuso, 'class="task-mossa"'), 1);
  // Un task fatto non ha più una scadenza da guardare.
  assert.doesNotMatch(/<details class="gruppo gruppo-fatto"[\s\S]*?<\/details>/.exec(chiuso)[0], /task-scadenza|scadut/);

  const aperto = V.vistaTask(d, ADESSO, { aperti: ['task_4be2d0', 'task_58e0b4', 'ES-9', 'task_9c41aa'] });
  const ta = leggibile(aperto);
  assert.equal(conta(aperto, 'aria-expanded="true"'), 4);
  assert.match(ta, /Scopo Rispondere a Giulia Conti sui due punti aperti/);
  assert.match(ta, /Metodo Ho chiesto a SBK la bozza/);
  assert.match(ta, /A che punto è Bozza pronta in «Da rispondere»: aspetta che tu la legga\. · aggiornato 1 ora fa/);
  assert.match(ta, /Perché, secondo SBK Markup received last night, answer expected before today's call Scadenza giovedì 12 marzo 2026 Fatto Vai alla bozza/);
  assert.match(aperto, /href="#rispondere\/bz_giulia"[^>]*>.*?Vai alla bozza/);
  assert.match(aperto, /href="#oggi\/evt_5521"[^>]*>.*?Vai al brief/);
  assert.match(aperto, /data-azione="task-fatto" data-id="task_4be2d0"/);
  assert.match(ta, /A che punto è Non ancora iniziato/);
  assert.match(aperto, /data-azione="task-riapri" data-id="ES-9"/);
  assert.doesNotMatch(aperto, /data-azione="task-fatto" data-id="ES-9"/);
  assert.match(aperto, /aria-controls="task-corpo-task_4be2d0"/);
  assert.match(aperto, /id="task-corpo-task_4be2d0"/);
  // Se la persona ha aperto un task fatto, il gruppo «Fatti» nasce aperto: altrimenti non lo vedrebbe.
  assert.match(aperto, /<details class="gruppo gruppo-fatto" data-k="fatto" open>/);

  // Le righe aperte si possono dare anche come Set (così le tiene app.js).
  assert.equal(V.vistaTask(d, ADESSO, { aperti: new Set(['ES-12']) }), V.vistaTask(d, ADESSO, { aperti: ['ES-12'] }));
});

test('Task: un gruppo vuoto non si mostra, tranne «Aspettano te»; lo stato «in attesa» può non arrivare mai', () => {
  // Il server di prima non conosce «in attesa» né la mossa: quattro gruppi al massimo, e niente si rompe.
  const diPrima = tutto();
  diPrima.task = diPrima.task.filter((x) => x.stato !== 'in attesa').map(({ mossa, ...resto }) => resto);
  const html = V.vistaTask(diPrima, ADESSO);
  assert.deepEqual([...html.matchAll(/<details class="gruppo gruppo-([a-z]+)"/g)].map((m) => m[1]), ['aspetta', 'incorso', 'dafare', 'fatto']);
  assert.match(leggibile(html), /9 aperti su 11 3 aspettano te 3 in corso 0 in attesa di altri 3 da fare 2 fatti/);
  assert.ok(html.includes('<li class="conto conto-attesa conto-zero" data-k="attesa">'));
  assert.doesNotMatch(html, /In attesa di altri|task-mossa|gruppo-attesa/);
  assert.equal(conta(html, 'class="task-riga"'), 11);
  controllaSicuro(html, 'task senza «in attesa»');

  // Nessun task aspetta la persona: lo si dice in una riga, al posto del gruppo.
  const nessuno = tutto();
  nessuno.task = nessuno.task.filter((x) => x.stato !== 'aspetta te');
  const hn = V.vistaTask(nessuno, ADESSO);
  assert.match(hn, /<div class="gruppi" data-k="gruppi"><p class="gruppo-vuoto" data-k="aspetta"><svg[^>]*>.*?<\/svg><span>Nessun task aspetta te\.<\/span><\/p><details class="gruppo gruppo-incorso"/);
  assert.doesNotMatch(hn, /gruppo-aspetta|Aspettano te/);
  // Gli altri gruppi, vuoti, spariscono e basta.
  const soloFatti = tutto();
  soloFatti.task = soloFatti.task.filter((x) => x.stato === 'fatto');
  assert.deepEqual([...V.vistaTask(soloFatti, ADESSO).matchAll(/<details class="gruppo gruppo-([a-z]+)"/g)].map((m) => m[1]), ['fatto']);
  assert.match(leggibile(V.vistaTask(soloFatti, ADESSO)), /0 aperti su 2 .* Nessun task aspetta te\. Fatti 2/);

  // Uno stato mai visto vale «da fare»: il task non sparisce e il suo stato non diventa una classe.
  const strano = tutto();
  strano.task[0].stato = 'constructor';
  strano.task[1].stato = 'IN CORSO';
  strano.task[3].stato = null;
  const hs = V.vistaTask(strano, ADESSO);
  assert.equal(conta(hs, 'class="task-riga"'), 13);
  assert.deepEqual(V.gruppiTask(strano.task).map((g) => g.task.length), [1, 2, 2, 6, 2]);
  assert.equal(V.gruppoDi({ stato: 'constructor' }), 'dafare');
  assert.equal(V.gruppoDi(null), 'dafare');
  assert.equal(V.gruppoDi({ stato: 'in attesa' }), 'attesa');
  assert.deepEqual(V.gruppiTask(null).map((g) => g.task.length), [0, 0, 0, 0, 0]);

  const vuoto = tutto();
  vuoto.task = [];
  const hv = V.vistaTask(vuoto, ADESSO);
  assert.match(leggibile(hv), /^ Task Nessun task per ora\. I task arrivano da SBK e dal task manager a ogni giro\. ?$/);
  assert.doesNotMatch(hv, /gruppo|conti|filtri/);
});

test('Task: il filtro per fonte c\'è solo con più fonti, e la fonte si legge sulle righe solo quando serve', () => {
  const d = tutto();
  const tutti = V.vistaTask(d, ADESSO);
  assert.deepEqual(V.FILTRI_TASK.map((f) => f.id), ['tutti', 'sbk', 'manager']);
  assert.equal(conta(tutti, 'data-azione="task-filtro"'), 3);
  assert.match(tutti, /data-filtro="tutti" aria-pressed="true"/);
  // Con due fonti nell'elenco ogni riga dice la sua.
  assert.equal(conta(tutti, '<span class="etichetta etichetta-fonte fonte-sbk">SBK</span>'), 8);
  assert.equal(conta(tutti, '<span class="etichetta etichetta-fonte fonte-manager">Task manager</span>'), 5);
  assert.equal(conta(leggibile(tutti), 'Task manager '), 5, 'il nome della fonte una volta sola per riga (più il filtro, in minuscolo)');
  // Il codice del task manager c'è sempre: è il nome del task, non la sua fonte.
  assert.equal(conta(tutti, '<span class="task-codice num">ES-'), 5);

  // Filtrando resta una fonte sola: sulle righe non si ripete più.
  const manager = V.vistaTask(d, ADESSO, { filtro: 'manager' });
  assert.match(manager, /data-filtro="manager" aria-pressed="true"/);
  assert.equal(conta(manager, 'class="task-riga"'), 5);
  assert.doesNotMatch(manager, /etichetta-fonte|>Task manager</);
  assert.match(leggibile(manager), /Aspettano te 1 Approvare il preventivo del pilot Acme Manca solo il tuo sì al preventivo\. ES-15 Mario Rossi scade domani In corso 1/);
  assert.match(leggibile(manager), /1 aspettano te 1 in corso 1 in attesa di altri 1 da fare 1 fatti/);
  const sbk = V.vistaTask(d, ADESSO, { filtro: 'sbk' });
  assert.equal(conta(sbk, 'class="task-riga"'), 8);
  assert.doesNotMatch(sbk, /etichetta-fonte|task-codice/);
  // Un filtro che non esiste (anche quelli di una volta) vale «Tutti».
  for (const filtro of ['inventato', 'aspettano', 'fatti', '', null]) {
    assert.equal(V.vistaTask(d, ADESSO, { filtro }), tutti, String(filtro));
  }

  // Con una fonte sola (il caso dei dati veri: tutto dal task manager) niente filtro e niente fonte sulle righe.
  const una = tutto();
  una.task = una.task.filter((x) => x.fonte === 'manager');
  const hu = V.vistaTask(una, ADESSO, { filtro: 'manager' });
  assert.doesNotMatch(hu, /class="filtri"|data-azione="task-filtro"|etichetta-fonte|Task manager/);
  assert.equal(conta(hu, 'class="task-riga"'), 5);

  const mescolati = [{ id: 'a', stato: 'fatto' }, { id: 'b', stato: 'da fare' }, { id: 'c', stato: 'fatto' }, { id: 'd', stato: 'in corso' }];
  assert.deepEqual(V.filtraTask(mescolati, 'tutti').map((x) => x.id), ['b', 'd', 'a', 'c']);
  assert.deepEqual(V.filtraTask(null, 'tutti'), []);
});

test('Task: la scadenza si legge a colpo d\'occhio, in colore; la mossa sta sulla riga; errore e attesa sul pulsante', () => {
  assert.deepEqual(V.scadenzaBreve('2026-03-10', ADESSO), { testo: 'scaduto da 2 giorni', tono: 'rossa' });
  assert.deepEqual(V.scadenzaBreve('2026-03-11', ADESSO), { testo: 'scaduto ieri', tono: 'rossa' });
  assert.deepEqual(V.scadenzaBreve('2026-03-12', ADESSO), { testo: 'scade oggi', tono: 'ambra' });
  assert.deepEqual(V.scadenzaBreve('2026-03-13', ADESSO), { testo: 'scade domani', tono: 'ambra' });
  assert.deepEqual(V.scadenzaBreve('2026-03-14', ADESSO), { testo: 'tra 2 giorni', tono: '' });
  assert.deepEqual(V.scadenzaBreve('2026-03-25', ADESSO), { testo: 'tra 13 giorni', tono: '' });
  assert.deepEqual(V.scadenzaBreve('2026-03-26', ADESSO), { testo: 'entro 26 mar', tono: '' });
  assert.deepEqual(V.scadenzaBreve('2027-01-05', ADESSO), { testo: 'entro 5 gen', tono: '' });
  assert.deepEqual(V.scadenzaBreve('presto', ADESSO), { testo: 'presto', tono: '' });
  assert.deepEqual(V.scadenzaBreve(null, ADESSO), { testo: '', tono: '' });

  const d = tutto();
  d.task[2].scadenza = '2026-03-10';
  const html = V.vistaTask(d, ADESSO, {
    aperti: ['ES-15'],
    errori: { 'task:ES-15': 'Il task manager non risponde.' },
    inCorso: { 'task:ES-15': true },
  });
  // Rossa se è passata, ambra se è oggi o domani, senza colore le altre; nel titolo la data intera.
  assert.ok(html.includes('<span class="task-scadenza scaduta" title="martedì 10 marzo 2026">scaduto da 2 giorni</span>'));
  assert.ok(html.includes('<span class="task-scadenza vicina" title="giovedì 12 marzo 2026">scade oggi</span>'));
  assert.ok(html.includes('<span class="task-scadenza" title="martedì 17 marzo 2026">tra 5 giorni</span>'));
  assert.ok(html.includes('<span class="task-scadenza" title="giovedì 2 aprile 2026">entro 2 apr</span>'));
  assert.match(leggibile(html), /11 aperti su 13 · 1 scaduto 3 aspettano te/);
  assert.match(leggibile(html), /Il task manager non risponde\./);
  assert.match(html, /data-azione="task-fatto" data-id="ES-15" disabled/);
  // La scadenza sta dopo il centro della riga e prima della freccia: è la colonna di destra.
  assert.match(html, /<\/span><\/span><span class="task-scadenza scaduta"[^>]*>scaduto da 2 giorni<\/span><span class="task-freccia">/);

  // La mossa: solo per chi aspetta la persona, sulla riga, sotto il titolo.
  const riga = (h, id) => new RegExp(`<li class="task[^"]*" id="task-${id}"[\\s\\S]*?</button>`).exec(h)[0];
  assert.match(leggibile(riga(html, 'ES-15')), /^ Approvare il preventivo del pilot Acme Manca solo il tuo sì al preventivo\. ES-15 Task manager Mario Rossi scaduto da 2 giorni ?$/);
  const mosse = tutto();
  mosse.task[0].mossa = 'Scade oggi.';
  mosse.task[1].mossa = 'Ti ha scritto due volte.';
  mosse.task[3].mossa = 'Non è la tua mossa.';
  const hm = V.vistaTask(mosse, ADESSO);
  // Se la mossa dice soltanto la scadenza non si scrive due volte: la dice l'etichetta a destra (e la porta nel titolo).
  assert.doesNotMatch(riga(hm, 'task_4be2d0'), /task-mossa/);
  assert.ok(riga(hm, 'task_4be2d0').includes('<span class="task-scadenza vicina" title="Scade oggi. giovedì 12 marzo 2026">scade oggi</span>'));
  assert.ok(riga(hm, 'task_77a3f9').includes('<span class="task-mossa">'));
  assert.match(leggibile(riga(hm, 'task_77a3f9')), /^ Reconnect · Chiara Fontana Ti ha scritto due volte\. Riallaccio SBK/);
  // Senza scadenza la stessa frase resta sulla riga: è l'unico posto in cui si legge.
  assert.match(leggibile(riga(V.vistaTask(con(mosse, (c) => { c.task[0].scadenza = null; }), ADESSO), 'task_4be2d0')), /term sheet Scade oggi\. Email/);
  assert.doesNotMatch(hm, /Non è la tua mossa/, 'la mossa di un task che non aspetta la persona non si mostra');
  for (const frase of ['Scade domani.', 'scade oggi', 'Scaduto da ieri.', 'Scaduto da 12 giorni.', 'Scaduto ieri']) {
    assert.doesNotMatch(riga(V.vistaTask(con(mosse, (c) => { c.task[0].mossa = frase; }), ADESSO), 'task_4be2d0'), /task-mossa/, frase);
  }
  assert.match(riga(V.vistaTask(con(mosse, (c) => { c.task[0].mossa = 'Scade domani: serve la tua firma.'; }), ADESSO), 'task_4be2d0'), /task-mossa/);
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
  assert.doesNotMatch(t, /sta lavorando/);
  // Dal più vecchio al più nuovo.
  assert.ok(t.indexOf('chi è Mario Rossi') < t.indexOf('bozza per Lucia Bianchi'));
});

test('Chat: ordine aperto, chat vuota, mittente sconosciuto', () => {
  const d = tutto();
  d.ordini.aperti = 1;
  const html = V.vistaChat(d, ADESSO);
  assert.match(leggibile(html), /Jarvis SBK sta lavorando…/);
  assert.match(html, /class="messaggio da-jarvis lavora"/);
  assert.ok(html.indexOf('lavora') > html.lastIndexOf('data-k="msg_007"'));

  const vuota = tutto();
  vuota.chat = [];
  assert.match(leggibile(V.vistaChat(vuota, ADESSO)), /Scrivi qui sotto\./);
  vuota.ordini.aperti = 2;
  assert.match(leggibile(V.vistaChat(vuota, ADESSO)), /Jarvis SBK sta lavorando…/);
  // con il nome scelto, il suo
  assert.match(leggibile(V.vistaChat({ ...vuota, aspetto: { assistente: 'Orsa' } }, ADESSO)), /Orsa sta lavorando…/);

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
  // la chat ha la sua pagina (la chat vera ci arriva da app.js); Personalizza e il dettaglio di un riquadro anche
  assert.equal(V.vista('chat', d, ADESSO), V.vistaPaginaChat(d));
  assert.match(V.vista('chat', d, ADESSO), /^<header class="testata"><h1>Chat con Jarvis SBK<\/h1><\/header><div class="posto-chat posto-pagina" data-posto="chat"/);
  assert.equal(V.vista('personalizza', d, ADESSO), V.vistaPersonalizza(d, ADESSO));
  assert.equal(V.vista('dettaglio', d, ADESSO, { dettaglio: 'urgenze' }), V.vistaDettaglio('urgenze', d, ADESSO, { dettaglio: 'urgenze' }));
  assert.equal(V.vista('<script>', d, ADESSO), V.vistaOggi(d, ADESSO));
  assert.deepEqual(V.VISTE.map((v) => v.id), ['oggi', 'rispondere', 'task', 'persone', 'rete', 'chat', 'collega', 'scrivo', 'sumisura', 'personalizza']);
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
  assert.equal(conta(visteOstili.rispondere, '<details class="bozza-apri"'), 4);
  assert.equal(conta(visteOstili.task, 'class="task-riga"'), 13);
  assert.equal(conta(visteOstili.task, '<details class="gruppo '), 5);
  assert.equal(conta(visteOstili.chat, '<li class="messaggio '), 7);
  // I pezzi nuovi ci sono tutti anche con i dati ostili: le cinque fonti, la frase in cima con i suoi sei
  // collegamenti, i blocchi chiusi rimasti nei riquadri di Oggi.
  assert.equal(conta(visteOstili.barra, '<li class="fonte fonte-'), 5);
  assert.equal(conta(visteOstili.oggi, '<section class="adesso '), 1);
  assert.equal(conta(visteOstili.oggi, '<a class="adesso-link'), 6);
  assert.equal(conta(visteOstili.oggi, '<details class="piega '), 4);
  assert.equal(conta(visteOstili.oggi, 'class="task-mossa"') + conta(visteOstili.task, 'class="task-mossa"'), 1);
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

// Classi che servono solo come appiglio (per le prove o per leggere l'HTML), senza uno stile loro.
const SOLO_APPIGLIO = new Set(['riunione', 'bozza', 'bozze', 'sez-giorno', 'sez-trapoco', 'sez-decidere', 'sez-urgenze',
  'piega-piutardi', 'piega-pr', 'piega-voci', 'piega-raffreddano', 'tardi-elenco', 'pr-elenco', 'raffreddano',
  'voce-oggi', 'voce-rispondere', 'voce-task', 'voce-persone', 'voce-rete', 'sez-gruppi', 'sez-lontane', 'sez-ponti', 'sez-forti', 'legame-rete',
  'task-elenco', 'stato-aspetta', 'stato-incorso', 'stato-attesa', 'stato-dafare',
  'gruppo-incorso', 'gruppo-attesa', 'gruppo-dafare', 'gruppo-fatto', 'gruppo-nome',
  'conto-incorso', 'conto-attesa', 'conto-dafare', 'conto-fatto', 'conto-nome',
  'pallino-dafare', 'fonte-collegata', 'fonte-in-attesa', 'l0', 'quadrante', 'quadrante-q2', 'quadrante-q3', 'quadrante-q4', 'quadrante-qx',
  'etichetta-fonte',
  // la home a riquadri: le classi che dicono di quale riquadro e di che misura si tratta servono da appiglio
  'voce-chat', 'voce-collega', 'voce-personalizza', 'colonne-4', 'm-piccolo', 'm-largo', 'm-alto', 'm-grande', 'adesso-piena', 'posto-largo', 'posto-alto', 'posto-grande',
  'q-frase', 'q-chat', 'q-riunioni', 'q-decidere', 'q-urgenze', 'q-avvisi', 'q-risposte', 'q-task', 'q-slack', 'q-persone', 'q-rete',
  'q-fonti', 'q-giorno', 'q-raffreddano', 'q-pr', 'q-riga-corpo',
  // in index.html: il posto dove la chat aspetta di essere spostata e quello del benvenuto
  'riserva', 'sopra',
  // «Come scrivo», «Cosa può fare» e «Su misura» nella barra
  'voce-scrivo', 'voce-permessi', 'voce-sumisura',
  // la pagina «Fonti» dell'assistente installato: l'elenco del riquadro, con le sue regole
  'fonti-di-collega']);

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
  // l'assistente installato: «Le tue fonti» e la pagina «Fonti» con le fonti di Collega, anche con un errore e un'attesa
  const installato = con(installatoConFonti(), (c) => { c.dirette.clarity.errore = 'x'; c.taskManager.lettura = null; });
  pagine.push(V.vistaFonti(installato, ADESSO), V.vistaOggi(conHome(installato, ['fonti'], 'grande'), ADESSO), V.vistaOggi(conHome(installato, ['fonti'], 'piccolo'), ADESSO));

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
  // l'icona della scheda: quella di base, poi app.js mette quella scelta dalla persona
  assert.match(html, /<link rel="icon" id="favicon" href="data:image\/svg\+xml,[^"]+">/);
  assert.match(html, /<html lang="it" data-tema="scuro">/);
  for (const m of html.matchAll(/\s(?:src|href|action)="([^"]*)"/g)) {
    assert.match(m[1], /^(\/[a-z]+\.(css|js)$|data:image\/svg\+xml,)/, m[1].slice(0, 60));
  }
  assert.doesNotMatch(html, /<form|<iframe|<img|<object|<embed|<base/i);
  for (const id of ['barra', 'contenuto', 'chat', 'chat-messaggi', 'chat-testo', 'chat-invia', 'chat-errore', 'riserva', 'sopra', 'striscia']) {
    assert.equal(conta(html, `id="${id}"`), 1, `id ${id}`);
  }
  assert.match(html, /Il pannello non risponde, riprovo…/);
  // Prima che arrivino i dati la pagina non sa se sono veri: sotto la chat una riga neutra, senza nomi inventati.
  assert.match(html, /<p class="chat-aiuto" id="chat-aiuto">Scrivi un ordine o una domanda\.<\/p>/);
  assert.doesNotMatch(html, /Mario Rossi|Lucia Bianchi|chi è/);
  // La barra è un <aside> (dentro ci sono le viste, lo stato e le fonti): il <nav> delle viste lo mette viste.js.
  assert.match(html, /<aside class="barra" id="barra" aria-label="[^"]+">/);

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
  // viste.js importa solo le regole dell'aspetto, «Come scrivo», le due strade di Slack, «Cosa può fare», «Memoria SBK»,
  // «Il tuo SBK, il tuo Jarvis, i tuoi md» e «Su misura», anche loro senza DOM e senza rete, la barra del sync e le
  // regole delle immagini della chat
  assert.deepEqual([...viste.matchAll(/^\s*import\s[\s\S]*?from\s+'([^']+)'/gm)].map((m) => m[1]), ['./aspetto.js', './scrivo.js', './connettori.js', './permessi.js', './sbk.js', './arrivi.js', './sumisura.js', './configura.js', './immagini-regole.js', './barra-sezione.js']);
  const arrivi = leggi('../pannello/pubblico/arrivi.js').replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.doesNotMatch(arrivi, /\b(document|window|fetch|localStorage|innerHTML|navigator)\b/);
  // configura.js («Configurati da solo» e la barra del sync) disegna e basta: la rete gliela dà app.js
  const configura = leggi('../pannello/pubblico/configura.js').replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.doesNotMatch(configura, /\b(document|window|fetch|localStorage|innerHTML|navigator)\b/);
  assert.deepEqual([...configura.matchAll(/^\s*import\s[\s\S]*?from\s+'([^']+)'/gm)].map((m) => m[1]), ['./viste.js']);
  // la voce della barra rapida disegna e basta (i clic e i tasti in barra-impostazioni.js); le sue regole senza import
  const barraSezione = leggi('../pannello/pubblico/barra-sezione.js').replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.doesNotMatch(barraSezione, /\b(document|window|fetch|localStorage|innerHTML|navigator)\b/);
  assert.deepEqual([...barraSezione.matchAll(/^\s*import\s[\s\S]*?from\s+'([^']+)'/gm)].map((m) => m[1]), ['./barra-regole.js', './viste.js']);
  const barraRegole = leggi('../pannello/pubblico/barra-regole.js').replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.doesNotMatch(barraRegole, /\b(document|window|fetch|localStorage|innerHTML|navigator)\b|^\s*import\s/m);
  // le regole delle immagini della chat: niente DOM, niente rete, niente import
  const regoleImmagini = leggi('../pannello/pubblico/immagini-regole.js').replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.doesNotMatch(regoleImmagini, /\b(document|window|fetch|localStorage|innerHTML|navigator)\b|^\s*import\s/m);
  const connettori = leggi('../pannello/pubblico/connettori.js').replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.doesNotMatch(connettori, /\b(document|window|fetch|localStorage|innerHTML|navigator)\b/);
  assert.deepEqual([...connettori.matchAll(/^\s*import\s[\s\S]*?from\s+'([^']+)'/gm)].map((m) => m[1]), ['./viste.js']);
  const aspetto = leggi('../pannello/pubblico/aspetto.js').replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.doesNotMatch(aspetto, /\b(document|window|fetch|localStorage|innerHTML|navigator)\b|^\s*import\s/m);
  // scrivo.js prende gli attrezzi da viste.js, e basta
  const scrivo = leggi('../pannello/pubblico/scrivo.js').replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.doesNotMatch(scrivo, /\b(document|window|fetch|localStorage|innerHTML|navigator)\b/);
  assert.deepEqual([...scrivo.matchAll(/^\s*import\s[\s\S]*?from\s+'([^']+)'/gm)].map((m) => m[1]), ['./viste.js']);
  // permessi.js («Cosa può fare») lo stesso
  const permessi = leggi('../pannello/pubblico/permessi.js').replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.doesNotMatch(permessi, /\b(document|window|fetch|localStorage|innerHTML|navigator)\b/);
  assert.deepEqual([...permessi.matchAll(/^\s*import\s[\s\S]*?from\s+'([^']+)'/gm)].map((m) => m[1]), ['./viste.js']);
  // sumisura.js anche: disegna e basta (i clic stanno in sumisura-azioni.js, che usa la rete di app.js)
  const sumisura = leggi('../pannello/pubblico/sumisura.js').replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.doesNotMatch(sumisura, /\b(document|window|fetch|localStorage|innerHTML|navigator)\b/);
  assert.deepEqual([...sumisura.matchAll(/^\s*import\s[\s\S]*?from\s+'([^']+)'/gm)].map((m) => m[1]), ['./viste.js']);
  assert.doesNotMatch(leggi('../pannello/pubblico/sumisura-azioni.js'), /\bfetch\(|XMLHttpRequest|innerHTML/);

  // l'unico indirizzo scritto in app.js è il nome dello spazio dei disegni SVG (per l'icona della scheda): non si chiama
  const app = leggi('../pannello/pubblico/app.js').replace(/^\s*\/\/.*$/gm, '').replace(/http:\/\/www\.w3\.org\/2000\/svg/g, '');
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

// ═════════════ modalità «vero»: i dati delle fonti della persona, SBK non collegato ═════════════

/** La scheda provvisoria di una persona come la dà /api/persona in modalità vero. */
function personaProvvisoria(d) {
  return { ...d.persone[0], conteggi: [], alias: [], storia: null };
}

/** L'HTML di una sola scheda (<article>) dentro una vista, trovata per id. */
function articolo(html, id) {
  const qui = html.indexOf(`id="${id}"`);
  assert.ok(qui >= 0, `manca ${id}`);
  return html.slice(html.lastIndexOf('<article', qui), html.indexOf('</article>', qui));
}

/** Una copia dello stato con un cambiamento. */
function con(dati, cambia) {
  const copia = structuredClone(dati);
  cambia(copia);
  return copia;
}

/** Tutte le pagine che lo stato vero può disegnare, anche negli stati meno comuni: per le prove «a tappeto». */
function pagineVere(d = vero()) {
  const collegati = { bozze: ['msg_gmail_18c1', 'msg_slack_c1_p1'], task: ['man_ES-15'], riunioni: ['cal_7001'] };
  const pagine = { ...tutteLeViste(d, ADESSO) };
  pagine.scheda = V.vistaPersone(d, ADESSO, { scheda: { stato: 'ok', nome: 'Giulia Conti', persona: personaProvvisoria(d), collegati } });
  pagine.schedaIntera = V.vistaPersone(d, ADESSO, { scheda: { stato: 'ok', nome: 'Mario Rossi', persona: PERSONA_MARIO, collegati: null } });
  pagine.schedaNuda = V.vistaPersone(d, ADESSO, {
    scheda: { stato: 'ok', nome: 'Lucia Bianchi', persona: { nome: 'Lucia Bianchi', conteggi: [], alias: [], storia: null } },
  });
  for (const stato of ['carica', 'non-trovata', 'sbk', 'errore']) {
    pagine['persone-' + stato] = V.vistaPersone(d, ADESSO, { scheda: { stato, nome: 'Lucia Bianchi', errore: 'Riprova fra poco.' } });
  }
  pagine.nonTrovataMuta = V.vistaPersone(d, ADESSO, { scheda: { stato: 'non-trovata', nome: 'Lucia Bianchi', errore: '' } });
  pagine.cerca = V.vistaPersone(d, ADESSO, { cerca: 'zzz' });
  pagine.nessuna = V.vistaPersone(con(d, (c) => { c.persone = []; }), ADESSO);
  pagine.scrivo = V.vistaRispondere(d, ADESSO, {
    testi: { msg_slack_c1_p1: 'Ciao Mario, a lunedì.', msg_slack_c3_p4: 'Ciao Paolo, alle 11.' },
    copiate: { msg_slack_d2_p2: true },
    errori: { 'bozza:msg_gmail_18c1': 'La bozza è già stata chiusa.' },
  });
  pagine.senzaBozze = V.vistaRispondere(con(d, (c) => { c.bozze = []; }), ADESSO);
  pagine.senzaTask = V.vistaTask(con(d, (c) => { c.task = []; }), ADESSO);
  pagine.taskDiJarvis = V.vistaTask(con(d, (c) => { c.task[3] = { ...c.task[3], fonte: 'sbk', perche: 'Scadenza vicina.' }; }), ADESSO,
    { aperti: d.task.map((t) => t.id) });
  pagine.primoGiro = oggi(con(d, (c) => {
    c.giro.ultimo = null;
    c.riunioni[0].brief.punti = null;
    c.riunioni[0].brief.preparato = null;
  }));
  pagine.inAttesa = oggi(con(d, (c) => { c.riunioni[0].brief = null; c.pr = []; c.decisioni = []; }));
  pagine.chatVuota = V.vistaChat(con(d, (c) => { c.chat = []; }), ADESSO);
  pagine.lavora = V.vistaChat(con(d, (c) => { c.ordini.aperti = 1; }), ADESSO);
  pagine.spento = V.barra(con(d, (c) => { c.cervello = { acceso: false, dal: null, inCoda: 0 }; c.fonti = null; c.collegamenti = null; }), ADESSO, 'task');
  // Il server di prima non manda `collegamenti`: il riquadro delle fonti ripiega sull'ultima lettura.
  pagine.guasta = V.barra(con(d, (c) => {
    c.sbk.ok = false;
    c.sbk.errore = 'le fonti non si leggono';
    c.giro.errori = ['pr: gh non risponde'];
    delete c.collegamenti;
    c.fonti.voci[1] = { nome: 'Slack', esito: 'manca' };
  }), ADESSO, 'oggi', { errori: { giro: 'Il giro è già in corso.' } });
  pagine.fontiVuote = V.barra(con(d, (c) => { c.collegamenti.voci = []; }), ADESSO, 'oggi');
  pagine.taskAperti = V.vistaTask(d, ADESSO, { aperti: d.task.map((t) => t.id), errori: { 'task:man_ES-15': 'Non ha funzionato.' } });
  // Il giorno preparato dal cervello, con un riassunto lungo (si taglia), un'urgenza e un'altra sezione.
  pagine.giorno = oggi(con(d, (c) => {
    c.giorno = { data: '2026-03-12', aggiornato: ADESSO, sintesi: 'Una frase lunga del riassunto. '.repeat(20), sezioni: [
      { chiave: 'urgente', titolo: 'Urgente', voci: [{ titolo: 'Accordo con Globex', testo: 'Da chiudere oggi.', azione: 'rispondere a Giulia' }] },
      { chiave: 'altro', titolo: 'Da tenere d\'occhio', voci: [{ titolo: 'Listino', testo: 'In scadenza a fine mese.' }] },
    ] };
  }));
  return pagine;
}

test('tutto-vero.json ha la forma di /api/tutto in modalità vero e solo dati inventati', () => {
  const d = vero();
  assert.equal(d.adesso, ADESSO);
  assert.equal(d.modo, 'vero');
  assert.deepEqual(d.sbk, { tipo: 'nessuno', finto: false, ok: true });
  assert.equal(d.giorno, null);
  assert.equal(d.raffreddamento, null);
  for (const chiave of ['nome', 'persona', 'accento', 'giro', 'riunioni', 'bozze', 'task', 'decisioni', 'persone', 'chat', 'ordini',
    'cervello', 'pr', 'sessioni', 'fonti', 'collegamenti']) {
    assert.ok(chiave in d, `manca ${chiave}`);
  }

  // `fonti` è l'ultima lettura del cervello, quello che manda anche un server di prima.
  assert.equal(d.fonti.voci.length, 4);
  assert.equal(d.fonti.voci.filter((v) => v.esito === 'ok').length, 3);
  assert.deepEqual(d.fonti.voci.filter((v) => v.esito !== 'ok').map((v) => [v.esito, Boolean(v.dettaglio)]), [['errore', true]]);

  // `collegamenti`: le dieci fonti a cui la persona si deve collegare, con stati misti e, per ognuna, come ci si collega.
  assert.deepEqual(d.collegamenti.voci.map((v) => v.nome), ['Task manager', 'Calendario', 'Posta', 'Slack', 'GitHub', 'CloudWatch (log AWS)',
    'Database di produzione (sola lettura)', 'PostHog', 'Clarity', 'SBK']);
  const perStato = (stato) => d.collegamenti.voci.filter((v) => v.stato === stato).length;
  assert.deepEqual(['collegata', 'da-collegare', 'errore', 'in-attesa'].map(perStato), [5, 3, 1, 1]);
  for (const v of d.collegamenti.voci) {
    assert.deepEqual(Object.keys(v), ['id', 'nome', 'stato', 'letta', 'dettaglio', 'come'], v.id);
    assert.match(v.id, /^[a-z-]+$/);
    assert.ok(v.come.length > 10 && v.come.length < 90, `${v.id}: «come» è una riga corta`);
    // generiche: niente indirizzi, percorsi, indirizzi email o nomi di account
    assert.doesNotMatch(`${v.come} ${v.dettaglio ?? ''}`, /[\\/@]|https?:|\d{3,}/, v.id);
    if (v.stato === 'collegata') assert.ok(v.letta, `${v.id}: una fonte collegata ha l'ora dell'ultima lettura`);
  }
  assert.ok(d.collegamenti.voci.some((v) => v.stato === 'collegata' && v.dettaglio), 'una collegata con un dettaglio');
  assert.ok(d.collegamenti.voci.some((v) => v.stato !== 'collegata' && v.letta), 'una non collegata che è stata letta in passato');

  // Un elenco lungo, come quello vero: stati e scadenze misti, già nell'ordine dei gruppi.
  assert.ok(d.task.length >= 25, `solo ${d.task.length} task`);
  assert.deepEqual(V.gruppiTask(d.task).map((g) => g.task.length), [4, 7, 5, 8, 3]);
  assert.deepEqual(V.gruppiTask(d.task).flatMap((g) => g.task.map((t) => t.id)), d.task.map((t) => t.id), 'arrivano già ordinati per stato');
  assert.deepEqual([...new Set(d.task.map((t) => t.statoFonte))].sort(), ['Doing', 'Prod', 'Rilasciato', 'Stage', 'To do', 'Waiting']);
  assert.ok(d.task.every((t) => (t.stato === 'aspetta te') === Boolean(t.mossa)), 'la mossa ce l\'hanno tutti e soli i task che aspettano la persona');
  const toni = d.task.filter((t) => t.stato !== 'fatto' && t.scadenza).map((t) => V.scadenzaBreve(t.scadenza, ADESSO));
  assert.ok(toni.filter((s) => s.tono === 'rossa').length >= 2 && toni.filter((s) => s.tono === 'ambra').length >= 2);
  assert.ok(toni.some((s) => /^tra \d+ giorni$/.test(s.testo)) && toni.some((s) => /^entro \d+ [a-z]{3}$/.test(s.testo)));
  assert.ok(d.task.some((t) => !t.scadenza) && d.task.some((t) => !t.persona) && d.task.some((t) => !t.fase));
  for (const t of d.task) {
    assert.equal(t.fonte, 'manager');
    assert.match(t.codice, /^ES-\d+$/);
    assert.equal(t.id, `man_${t.codice}`);
    assert.equal(t.link, `https://tasks.esempio.example/${t.codice}`);
    assert.ok(t.statoFonte && Array.isArray(t.pr) && Array.isArray(t.sessioni), t.codice);
    assert.ok(t.scopo && t.metodo && 'punto' in t, t.codice);
    for (const p of t.pr) assert.equal(p.link, `https://github.com/esempio/app/pull/${p.numero}`);
  }
  assert.ok(d.task.filter((t) => t.fase).length >= 4);
  assert.ok(d.task.some((t) => t.sessioni.length === 2) && d.task.some((t) => t.pr.length === 2));
  assert.deepEqual([...new Set(d.task.map((t) => t.stato))].sort(), ['aspetta te', 'da fare', 'fatto', 'in attesa', 'in corso']);

  assert.equal(d.pr.length, 3);
  assert.deepEqual(d.pr.map((p) => [p.controlli, p.revisione, p.bozza]),
    [['verdi', 'approvata', false], ['rossi', 'modifiche richieste', false], ['in corso', null, true]]);
  for (const p of d.pr) {
    assert.equal(p.repo, 'esempio/app');
    assert.equal(p.link, `https://github.com/esempio/app/pull/${p.numero}`);
    assert.ok(d.task.some((t) => t.codice === p.task), `la PR ${p.numero} ha un task che non c'è`);
  }
  for (const s of d.sessioni) assert.ok(s.nome && s.repo === 'esempio/app' && d.task.some((t) => t.codice === s.task));

  assert.equal(d.riunioni.length, 2);
  assert.deepEqual(d.riunioni.map((r) => V.minutiA(r.inizio, d.adesso)), [12, 50]);
  assert.deepEqual(d.riunioni.map((r) => r.traMinuti), [12, 50]);
  assert.ok(d.riunioni.every((r) => r.link.startsWith('https://meet.esempio.example/')));
  assert.equal(d.riunioni[0].brief.provvisorio, true);
  assert.ok(d.riunioni[0].brief.partecipanti.some((p) => p.note && p.note.includes('\n')));
  assert.equal(d.riunioni[1].brief, null);

  const pronte = d.bozze.filter((b) => b.stato === 'pronta');
  assert.deepEqual(pronte.map((b) => b.fonte), ['slack', 'slack', 'gmail']);
  for (const b of pronte) assert.ok(b.estratto && b.dove && b.link && b.testo && (b.ricevuto || b.ricevuta), b.id);
  assert.equal(d.bozze.filter((b) => b.stato === 'superata').length, 1);
  assert.equal(d.bozze.length, 4);

  assert.equal(d.persone.length, 1);
  assert.equal(d.persone[0].provvisoria, true);
  assert.ok(d.chat.length >= 2 && d.chat.length <= 4);
  assert.deepEqual(d.cervello, { acceso: true, dal: '2026-03-12T08:00:00.000Z', inCoda: 1 });

  // Solo dati inventati: ogni email, indirizzo, nome, azienda, repo e codice è di quelli finti.
  const grezzo = leggi('./finti/tutto-vero.json');
  const email = grezzo.match(/[A-Za-z0-9._-]+@[A-Za-z0-9.-]+/g) || [];
  assert.ok(email.length >= 8);
  for (const e of email) assert.match(e, /^[a-z]+\.[a-z]+@(acme|globex|initech)\.example$/, e);
  const indirizzi = grezzo.match(/[a-z][a-z0-9+.-]*:\/\/[^"\s\\]+/gi) || [];
  assert.ok(indirizzi.length >= 20);
  for (const i of indirizzi) {
    assert.match(i, new RegExp('^https://(tasks\\.esempio\\.example/ES-\\d+|github\\.com/esempio/app/pull/\\d+|' +
      'esempio\\.slack\\.example/archives/[A-Z]\\d/p\\d|meet\\.esempio\\.example/[a-z-]+|mail\\.esempio\\.example/m/[0-9a-z]+)$'), i);
    assert.equal(V.linkSicuro(i), i);
  }
  const nomi = new Set(['Mario Rossi', 'Tom Baker', 'Giulia Conti', 'Marco Ferri', 'Paolo Riva', 'Lucia Bianchi']);
  const usati = [...d.persone.map((p) => p.nome), ...d.bozze.map((b) => b.persona.nome),
    ...d.riunioni.flatMap((r) => [...r.partecipanti, ...(r.brief ? r.brief.partecipanti : [])].map((p) => p.nome)),
    ...d.task.map((t) => t.persona).filter(Boolean)];
  assert.ok(usati.length >= 12);
  for (const n of usati) assert.ok(nomi.has(n), `nome non previsto: ${n}`);
  const aziende = [...d.persone, ...d.bozze.map((b) => b.persona), ...d.riunioni.flatMap((r) => (r.brief ? r.brief.partecipanti : []))]
    .map((p) => p.azienda).filter(Boolean);
  for (const a of aziende) assert.ok(['Acme', 'Globex', 'Initech'].includes(a), `azienda non prevista: ${a}`);
  for (const repo of grezzo.match(/"repo": "[^"]*"/g)) assert.equal(repo, '"repo": "esempio/app"');
  for (const codice of grezzo.match(/\b[A-Z]{2,6}-\d+\b/g)) assert.match(codice, /^ES-\d+$/, codice);
});

test('linkSicuro lascia passare solo gli indirizzi https:// validi', () => {
  const buoni = [
    ['https://github.com/esempio/app/pull/12', 'https://github.com/esempio/app/pull/12'],
    ['https://tasks.esempio.example/ES-12', 'https://tasks.esempio.example/ES-12'],
    ['https://esempio.slack.example/archives/C1/p1?thread_ts=1&cid=C1#m', 'https://esempio.slack.example/archives/C1/p1?thread_ts=1&cid=C1#m'],
    ['  https://tasks.esempio.example/ES-12\n', 'https://tasks.esempio.example/ES-12'], // gli spazi attorno si tolgono
    ['https://esempio.slack.example', 'https://esempio.slack.example/'],
    ['HTTPS://Esempio.Example/Percorso', 'https://esempio.example/Percorso'],
    ['https://esempio.example:443/x', 'https://esempio.example/x'],
    ['https://esempio.example/caffè', 'https://esempio.example/caff%C3%A8'],
  ];
  for (const [dato, atteso] of buoni) {
    assert.equal(V.linkSicuro(dato), atteso, dato);
    assert.equal(V.linkSicuro(atteso), atteso, `non è stabile: ${atteso}`);
    assert.equal(new URL(V.linkSicuro(dato)).protocol, 'https:');
  }

  const cattivi = [
    // un altro protocollo
    'http://esempio.example/', 'HTTP://esempio.example/', 'javascript:alert(1)', 'JaVaScRiPt:alert(1)', ' javascript:alert(1)',
    'java\tscript:alert(1)', 'javascript://esempio.example/%0Aalert(1)', 'data:text/html,<script>alert(1)</script>',
    'data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==', 'vbscript:msgbox(1)', 'file:///C:/Users/x', 'ftp://esempio.example/x',
    'mailto:mario.rossi@acme.example', 'blob:https://esempio.example/1', 'view-source:https://esempio.example/',
    // non è un indirizzo intero
    '//esempio.example/x', '/percorso', '#task/ES-12', 'esempio.example', 'www.esempio.example/x', 'https:esempio.example',
    'https:/esempio.example', 'https://', 'https:', 'https:///', 'https', '', '   ', 'non un indirizzo',
    // spazi e caratteri che in un indirizzo vero sono sempre codificati
    'https://esempio .example/', 'https://esempio.example/a b', 'https://esempio.example/a\nb', 'https://esempio.example/a\tb',
    'ht\ttps://esempio.example/', 'https://esempio.example/\u0000', 'https://esempio.example/\u007f',
    '" onclick="x', 'https://esempio.example/" onclick="x', 'https://esempio.example/"onclick="x', 'https://esempio.example/<script>',
    'https://esempio.example\\@altro.example/', 'https://esempio.example/`x`',
    // un nome utente davanti: «https://github.com@altro.example» non porta a github.com
    'https://utente:segreto@esempio.example/', 'https://github.com@altro.example/',
  ];
  for (const cattivo of cattivi) assert.equal(V.linkSicuro(cattivo), '', JSON.stringify(cattivo));

  // Solo stringhe: un oggetto non diventa un indirizzo neanche se «si scrive» come un indirizzo buono.
  const buono = 'https://esempio.example/';
  for (const strano of [null, undefined, 0, 12, true, {}, [], [buono], { href: buono }, { toString: () => buono }, new URL(buono),
    new String(buono), Symbol('x'), () => buono]) {
    assert.equal(V.linkSicuro(strano), '', typeof strano);
  }
});

test('la modalità è scritta in grande nella barra: dati veri, dati di esempio, oppure come prima', () => {
  const css = leggi('../pannello/pubblico/stile.css');
  const d = vero();
  const html = V.barra(d, ADESSO, 'oggi');
  const t = leggibile(html);
  assert.ok(html.includes('<div class="modo modo-vero" data-k="modo"><strong class="modo-nome">dati veri</strong>' +
    '<span class="modo-sotto">fonti in sola lettura · niente parte da solo</span></div>'));
  assert.match(t, /Jarvis SBK dati veri fonti in sola lettura · niente parte da solo Oggi/);
  assert.doesNotMatch(t, /dati di esempio/);
  // Sta sotto il nome e prima delle viste.
  assert.ok(html.indexOf('class="marca-nome"') < html.indexOf('class="modo '));
  assert.ok(html.indexOf('class="modo ') < html.indexOf('class="voci"'));
  assert.equal(V.modoDi(d), 'vero');
  assert.deepEqual(V.contatori(d, ADESSO), { oggi: 2, rispondere: 3, task: 4, persone: 0, chat: 0, scrivo: 0, sumisura: 0 });

  // Il server nuovo in modalità esempio: stessa etichetta, grande uguale, in ambra.
  const esempio = V.barra({ ...tutto(), modo: 'esempio' }, ADESSO, 'oggi');
  assert.ok(esempio.includes('<div class="modo modo-esempio" data-k="esempio"><strong class="modo-nome">dati di esempio</strong></div>'));
  assert.doesNotMatch(esempio, /dati veri|modo-vero|modo-sotto|fonti in sola lettura/);
  assert.equal(conta(esempio, 'class="modo '), 1);
  assert.match(V.barra({ ...tutto(), modo: 'esempio', sbk: { tipo: 'comando', finto: false, ok: true } }, ADESSO, 'oggi'), /class="modo modo-esempio"/);

  // Il server di prima non dice la modalità: vale `sbk.finto`, come sempre.
  const vecchio = tutto();
  assert.equal('modo' in vecchio, false);
  assert.match(V.barra(vecchio, ADESSO, 'oggi'), /<div class="modo modo-esempio" data-k="esempio"><strong class="modo-nome">dati di esempio<\/strong><\/div>/);
  vecchio.sbk.finto = false;
  assert.doesNotMatch(V.barra(vecchio, ADESSO, 'oggi'), /class="modo|dati di esempio|dati veri/);
  assert.doesNotMatch(V.barra({ nome: 'Jarvis SBK', giro: {} }, ADESSO), /class="modo/);
  for (const strano of [tutto(), null, undefined, {}, { modo: 'VERO' }, { modo: ' vero' }, { modo: true }, { modo: ['vero'] }]) {
    assert.equal(V.modoDi(strano), 'esempio');
  }
  assert.equal(V.modoDi({ modo: 'vero' }), 'vero');

  // Nel foglio di stile: le due etichette sono grandi uguali (stessa classe), quella dei dati veri ha un colore
  // solo suo, e in modalità vero c'è la riga colorata in cima alla pagina.
  const colore = (nome) => new RegExp(`--${nome}:\\s*(#[0-9a-f]{6})`).exec(css)[1];
  assert.match(css, /\.modo-nome\s*\{[^}]*font-weight:\s*700;[^}]*text-transform:\s*uppercase;/);
  assert.match(css, /\.modo-vero\s*\{[^}]*background:\s*color-mix\(in srgb, var\(--vero\) \d+%, transparent\);[^}]*color:\s*var\(--vero\);/);
  assert.match(css, /\.modo-esempio\s*\{[^}]*color:\s*var\(--ambra\);/);
  for (const altro of ['accento', 'ambra', 'rosso', 'verde']) assert.notEqual(colore('vero'), colore(altro), altro);
  assert.match(css, /body\[data-modo="vero"\]::before\s*\{[^}]*position:\s*fixed;[^}]*top:\s*0;[^}]*background:\s*var\(--vero\);/);
  assert.doesNotMatch(css, /body\[data-modo="esempio"\]/);
});

/** Il riquadro «Fonti» dentro la barra: dalla sua <section> alla fine (è l'ultima cosa della barra). */
function riquadroFonti(html) {
  const trovato = /<section class="fonti-riquadro"[\s\S]*<\/section>$/.exec(html);
  assert.ok(trovato, 'nella barra manca il riquadro delle fonti');
  return trovato[0];
}

test('il riquadro «Fonti» in fondo alla barra: tutte le fonti a cui collegarsi, lo stato di ognuna e come ci si collega', () => {
  const d = vero();
  const html = V.barra(d, ADESSO, 'oggi');
  const riquadro = riquadroFonti(html);
  assert.ok(riquadro.startsWith('<section class="fonti-riquadro" data-k="fonti" aria-label="Fonti a cui collegarsi">' +
    '<div class="fonti-testa"><h2 class="fonti-titolo"><a class="fonti-titolo-link" href="#fonti">Fonti</a></h2><span class="fonti-conto num">5 su 10 collegate</span></div>' +
    '<ul class="fonti-voci" role="list"><li class="fonte fonte-errore" data-k="calendario"'));
  assert.ok(riquadro.endsWith('</ul><p class="fonti-piede">controllate 2 min fa</p></section>'));
  // Tutte e dieci, una riga ciascuna. In cima quelle che chiedono una mossa (in errore, da collegare, non ancora
  // controllate), poi le collegate; dentro ogni stato resta l'ordine del server.
  assert.deepEqual([...riquadro.matchAll(/<li class="fonte fonte-([a-z-]+)" data-k="([a-z-]+)"/g)].map((m) => `${m[2]}: ${m[1]}`), [
    'calendario: errore', 'cloudwatch: da-collegare', 'database: da-collegare', 'sbk: da-collegare', 'clarity: in-attesa',
    'task-manager: collegata', 'posta: collegata', 'slack: collegata', 'github: collegata', 'posthog: collegata']);

  // Collegata: una riga sola con pallino, nome e quando è stata letta. La parola «collegata» c'è nel titolo e per
  // i lettori di schermo; come ci si collega non si mostra mai (lo è già).
  // Tutta la riga è un collegamento alla scheda guidata della fonte (#fonti/<id>).
  assert.ok(riquadro.includes('<li class="fonte fonte-collegata" data-k="github" title="GitHub: collegata · letta 2 min fa">' +
    '<a class="fonte-link" href="#fonti/github">' +
    '<span class="fonte-riga"><span class="pallino pallino-collegata" aria-hidden="true"></span><span class="fonte-nome">GitHub</span>' +
    '<span class="fonte-quando num"><span class="solo-lettori">collegata, letta </span>2 min fa</span></span></a></li>'));
  // …e il dettaglio in piccolo, solo se c'è.
  assert.ok(riquadro.includes('<span class="fonte-nome">PostHog</span><span class="fonte-quando num"><span class="solo-lettori">collegata, letta </span>' +
    '2 min fa</span></span><span class="fonte-dettaglio">Chiave presente (non provata).</span></a></li>'));
  const collegate = [...riquadro.matchAll(/<li class="fonte fonte-collegata"[\s\S]*?<\/li>/g)].map((m) => m[0]);
  assert.equal(collegate.length, 5);
  assert.equal(collegate.filter((r) => r.includes('fonte-dettaglio')).length, 1);
  for (const r of collegate) assert.doesNotMatch(r, /fonte-come|fonte-parola/);
  assert.doesNotMatch(riquadro, /gh auth login|Collega il connettore|Metti la tua chiave personale/);

  // In errore, con una lettura passata: a destra quando, sotto il nome la parola, il dettaglio e come ci si collega.
  assert.ok(riquadro.includes('<li class="fonte fonte-errore" data-k="calendario" title="Calendario: errore · letta ieri · Accesso scaduto. · ' +
    'Rifai l&#39;accesso al connettore del calendario dalle impostazioni di Claude."><a class="fonte-link" href="#fonti/calendario"><span class="fonte-riga">' +
    '<span class="pallino pallino-errore" aria-hidden="true"></span><span class="fonte-nome">Calendario</span>' +
    '<span class="fonte-quando num"><span class="solo-lettori">ultima lettura </span>ieri</span></span>' +
    '<span class="fonte-dettaglio"><strong class="fonte-parola">errore</strong> · Accesso scaduto.</span>' +
    '<span class="fonte-come">Rifai l&#39;accesso al connettore del calendario dalle impostazioni di Claude.</span></a></li>'));
  // Da collegare e mai letta: niente a destra.
  assert.ok(riquadro.includes('<span class="fonte-nome">SBK</span></span><span class="fonte-dettaglio"><strong class="fonte-parola">da collegare</strong>' +
    ' · SBK non è collegato a questo pannello.</span><span class="fonte-come">Si collega dalla configurazione, quando SBK è installato.</span></a></li>'));
  // Non ancora controllata: neutra.
  assert.ok(riquadro.includes('<li class="fonte fonte-in-attesa" data-k="clarity" title="Clarity: in attesa · Non ancora controllata. · Metti la chiave nel file delle chiavi.">' +
    '<a class="fonte-link" href="#fonti/clarity"><span class="fonte-riga"><span class="pallino pallino-in-attesa" aria-hidden="true"></span><span class="fonte-nome">Clarity</span></span>' +
    '<span class="fonte-dettaglio"><strong class="fonte-parola">in attesa</strong> · Non ancora controllata.</span>'));
  assert.match(leggibile(riquadro), /^ Fonti 5 su 10 collegate Calendario ultima lettura ieri errore · Accesso scaduto\. Rifai l'accesso al connettore del calendario dalle impostazioni di Claude\. CloudWatch \(log AWS\) da collegare · Il controllo non è passato/);
  assert.match(leggibile(riquadro), /Task manager collegata, letta 4 min fa Posta collegata, letta 4 min fa Slack collegata, letta 4 min fa GitHub collegata, letta 2 min fa PostHog collegata, letta 2 min fa Chiave presente \(non provata\)\. controllate 2 min fa ?$/);

  // Niente è detto solo dal colore: ogni riga ha il pallino del suo stato, la parola (scritta o per i lettori di
  // schermo) e il titolo che comincia con nome e stato.
  const parole = { collegata: 'collegata', 'da-collegare': 'da collegare', errore: 'errore', 'in-attesa': 'in attesa' };
  const righe = [...riquadro.matchAll(/<li class="fonte fonte-([a-z-]+)" data-k="[^"]*" title="([^"]*)">([\s\S]*?)<\/li>/g)];
  assert.equal(righe.length, 10);
  for (const [, stato, titolo, conLink] of righe) {
    assert.match(conLink, /^<a class="fonte-link" href="#fonti\/[a-z-]+">[\s\S]*<\/a>$/, titolo);
    const dentro = conLink.replace(/^<a [^>]*>/, '').replace(/<\/a>$/, '');
    assert.ok(dentro.startsWith(`<span class="fonte-riga"><span class="pallino pallino-${stato}" aria-hidden="true"></span><span class="fonte-nome">`), stato);
    assert.ok(leggibile(dentro).includes(parole[stato]), `${titolo}: manca la parola`);
    assert.match(titolo, new RegExp(`^[^:]+: ${parole[stato]}( · |$)`));
  }

  // Si mostrano solo i campi del contratto: quello che arriva in più (una chiave, un comando, un percorso) non esce.
  const curiosa = V.barra(con(d, (c) => {
    Object.assign(c.collegamenti.voci[0], { chiave: 'sk-segreta-1', valore: 'abc', comando: ['gh', 'auth', 'status'], file: 'C:/cartella/.env', variabile: 'CHIAVE_X' });
  }), ADESSO, 'oggi');
  assert.equal(curiosa, html);

  // Tutte collegate: il conto lo dice (in verde, con le parole). Nessuna voce: lo dice in una riga.
  const tutte = riquadroFonti(V.barra(con(d, (c) => { for (const v of c.collegamenti.voci) v.stato = 'collegata'; }), ADESSO, 'oggi'));
  assert.ok(tutte.includes('<span class="fonti-conto fonti-tutte num">10 su 10 collegate</span>'));
  // …e una collegata che non ha mai avuto un'ora di lettura lo dice con la parola, a destra.
  assert.ok(tutte.includes('<span class="fonte-nome">Clarity</span><span class="fonte-quando">collegata</span></span>'));
  const nessuna = riquadroFonti(V.barra(con(d, (c) => { c.collegamenti.voci = []; c.collegamenti.controllato = null; }), ADESSO, 'oggi'));
  assert.equal(nessuna, '<section class="fonti-riquadro" data-k="fonti" aria-label="Fonti a cui collegarsi"><div class="fonti-testa">' +
    '<h2 class="fonti-titolo">Fonti</h2></div><p class="fonti-nota">Nessuna fonte in elenco.</p></section>');

  // Forme strane: uno stato mai visto vale «in attesa» (e non diventa una classe), una data che non è una data non
  // si mostra, quello che non è una voce si salta.
  const strane = con(d, (c) => {
    c.collegamenti.controllato = 'ieri sera';
    c.collegamenti.voci = [
      { id: 'a', nome: 'Uno', stato: 'constructor', letta: 'mai', dettaglio: null, come: null },
      { id: 'b', nome: 'Due', stato: 'COLLEGATA', letta: null },
      { nome: 'Tre', stato: 'errore' },
      null, 'non una fonte', 12, ['x'],
    ];
  });
  const hs = riquadroFonti(V.barra(strane, ADESSO, 'oggi'));
  assert.deepEqual([...hs.matchAll(/<li class="fonte fonte-([a-z-]+)" data-k="([^"]*)"/g)].map((m) => `${m[2]}: ${m[1]}`), ['Tre: errore', 'a: in-attesa', 'b: in-attesa']);
  assert.match(leggibile(hs), /^ Fonti 0 su 3 collegate Tre errore Uno in attesa Due in attesa ?$/);
  assert.doesNotMatch(hs, /fonti-piede|fonte-quando|constructor|COLLEGATA/);
  assert.deepEqual(V.fontiDaCollegare(strane).voci[0], {
    id: 'a', nome: 'Uno', stato: 'in-attesa', letta: 'mai', dettaglio: '', come: '',
    tipo: '', serve: '', passi: [], avvia: '', pagina: '', verifica: '',
  });

  // Anche con i dati di esempio il riquadro c'è, se il server manda le fonti: una per stato.
  const esempio = riquadroFonti(V.barra(tutto(), ADESSO, 'oggi'));
  assert.match(leggibile(esempio), /^ Fonti 2 su 5 collegate Calendario ultima lettura ieri errore · Accesso scaduto\. .* Posta da collegare Collega il connettore della posta dalle impostazioni di Claude\. GitHub in attesa · Non ancora controllata\. Dal terminale: gh auth login\. SBK collegata, letta 2 min fa È il sostituto di prova, non SBK vero\. Task manager collegata, letta 2 min fa controllate 2 min fa ?$/);
  for (const stato of Object.keys(parole)) assert.equal(conta(esempio, `class="pallino pallino-${stato}"`), stato === 'collegata' ? 2 : 1, stato);
});

test('il riquadro «Fonti» sta fisso in fondo alla barra e, se non c\'è posto, scorre da solo senza spingere fuori il resto', () => {
  const css = leggi('../pannello/pubblico/stile.css');
  const regola = (selettore) => {
    const trovata = new RegExp(`(?:^|\\})\\s*${selettore.replace(/[.*+?^${}()|[\]\\>]/g, '\\$&')}\\s*\\{([^}]*)\\}`, 'm').exec(css);
    assert.ok(trovata, `manca la regola ${selettore}`);
    return trovata[1];
  };
  // La barra è una colonna alta quanto la finestra: i suoi pezzi non si stringono…
  assert.match(regola('.barra'), /display:\s*flex;[^}]*flex-direction:\s*column;[^}]*min-height:\s*0;/);
  assert.match(regola('.barra > *'), /flex:\s*none;/);
  // …tranne il riquadro delle fonti, che ha un'altezza minima e dentro un elenco che scorre.
  assert.match(regola('.barra > .fonti-riquadro'), /flex:\s*0 1 auto;/);
  assert.match(regola('.fonti-riquadro'), /display:\s*flex;[^}]*flex-direction:\s*column;[^}]*min-height:\s*\d+px;/);
  assert.match(regola('.fonti-voci'), /flex:\s*1 1 auto;[^}]*min-height:\s*0;[^}]*overflow-y:\s*auto;/);
  // Il posto della barra di scorrimento è sempre tenuto: senza, un testo andato a capo per farle posto la terrebbe
  // lì anche quando la finestra torna alta (lo prova la prova nel browser).
  assert.match(regola('.fonti-voci'), /scrollbar-gutter:\s*stable;/);
  // Lo stato del giro, subito sopra, è spinto in fondo: così il riquadro è sempre l'ultima cosa, in basso a sinistra.
  assert.match(regola('.giro'), /margin-top:\s*auto;/);
  // Nome su una riga sola; dettaglio e «come» al massimo su due (per intero stanno nel titolo della riga).
  assert.match(regola('.fonte-nome'), /text-overflow:\s*ellipsis;[^}]*white-space:\s*nowrap;/);
  assert.match(css, /\.fonte-dettaglio,\s*\.fonte-come\s*\{[^}]*-webkit-line-clamp:\s*2;[^}]*overflow:\s*hidden;/);
  // I quattro stati hanno ognuno il suo pallino: verde, ambra (vuoto), rosso, grigio (vuoto).
  assert.match(regola('.pallino-collegata'), /background:\s*var\(--accento\);/);
  assert.match(regola('.pallino-da-collegare'), /border-color:\s*var\(--ambra\);[^}]*background:\s*transparent;/);
  assert.match(regola('.pallino-errore'), /background:\s*var\(--rosso\);/);
  assert.match(regola('.pallino-in-attesa'), /border-color:\s*var\(--testo-3\);[^}]*background:\s*transparent;/);
});

/** La memoria di SBK come la manda il server (persone inventate). */
function conMemoria(d) {
  return con(d, (c) => {
    c.memoria = {
      aggiornata: '2026-03-12T08:18:00.000Z', totale: 240, attive7: 12, ferme30: 180, scartate: 0,
      persone: [
        { nome: 'Giulia Conti', email: 'giulia.conti@globex.example', dominio: 'globex.example', punteggio: 72, cerchia: 'inner', fonti: 3, canali: [{ etichetta: 'Email', unita: 'messaggi', numero: 24 }], primoContatto: '2025-06-01', ultimoContatto: '2026-03-10' },
        { nome: 'Chiara Fontana', email: 'chiara.fontana@initech.example', dominio: 'initech.example', punteggio: 17.4, cerchia: 'active', fonti: 1, canali: [], primoContatto: '2025-11-20', ultimoContatto: '2026-01-02' },
        { nome: 'Luca Moretti', email: null, dominio: null, punteggio: 9, cerchia: null, fonti: 1, canali: [], primoContatto: null, ultimoContatto: null },
      ],
    };
  });
}

test('Persone: l\'elenco è la memoria di SBK, con cerchia e ultimo contatto, più le schede che SBK non ha', () => {
  const d = conMemoria(vero());
  // le schede già note (nel finto: preparate dal cervello) che SBK non conosce si aggiungono; quelle che conosce no
  d.persone = [
    { nome: 'Giulia Conti', email: 'giulia.conti@globex.example', azienda: 'Globex', punteggio: 72, ultimoContatto: '2026-03-10' },
    { nome: 'Tom Baker', email: null, azienda: 'Acme', punteggio: null, ultimoContatto: null },
  ];
  assert.deepEqual(V.personeInElenco(d).map((p) => [p.nome, Boolean(p.inMemoria)]), [
    ['Giulia Conti', true], ['Chiara Fontana', true], ['Luca Moretti', true], ['Tom Baker', false]]);

  const html = V.vistaPersone(d, ADESSO);
  controllaSicuro(html, 'persone con memoria');
  const conto = /<div class="memoria-conto" data-k="memoria">[\s\S]*?<\/div>/.exec(html)[0];
  assert.match(leggibile(conto), /^ SBK conosce 240 persone · aggiornata 1 ora fa 12 sentite negli ultimi 7 giorni · 180 ferme da più di 30 Qui le prime 3 per punteggio: le altre cercale per nome\. $/);
  const righe = [...html.matchAll(/<a class="persona-riga"[\s\S]*?<\/a>/g)].map((m) => leggibile(m[0]).trim());
  assert.deepEqual(righe, [
    'GC Giulia Conti globex.example cerchia stretta · 2 giorni fa 72',
    'CF Chiara Fontana initech.example cerchia attiva · 2 mesi fa 17',
    'LM Luca Moretti 9',
    'TB Tom Baker Acme',
  ]);
  // la ricerca guarda anche il dominio
  assert.deepEqual([...V.vistaPersone(d, ADESSO, { cerca: 'initech' }).matchAll(/class="persona-riga-nome">([^<]*)</g)].map((m) => m[1]), ['Chiara Fontana']);

  // la memoria che non si legge lo dice, al posto del conto; senza memoria (server di prima) l'elenco è quello di sempre
  const rotta = V.vistaPersone(con(d, (c) => { c.memoria = { persone: [], errore: 'SBK non ha ancora preparato la sua memoria: va fatta la sua preparazione (sbk-prepara).' }; }), ADESSO);
  assert.match(rotta, /<p class="discreto persone-nota memoria-nota" data-k="memoria">SBK non ha ancora preparato la sua memoria/);
  const diPrima = V.vistaPersone(con(d, (c) => { delete c.memoria; }), ADESSO);
  assert.doesNotMatch(diPrima, /memoria-conto|memoria-nota/);
  assert.deepEqual([...diPrima.matchAll(/class="persona-riga-nome">([^<]*)</g)].map((m) => m[1]), ['Giulia Conti', 'Tom Baker']);

  // nomi e domini ostili restano testo
  const ostile = V.vistaPersone(con(d, (c) => { c.memoria.persone[0].nome = '<img src=x onerror=alert(1)>'; c.memoria.persone[0].dominio = '"><script>x</script>'; c.memoria.persone[0].cerchia = 'constructor'; }), ADESSO);
  controllaSicuro(ostile, 'memoria ostile');
  assert.doesNotMatch(ostile, /<img|<script|constructor/);
});

test('Persone: due omonimi della memoria sono due righe, ognuna con la sua email, e si segna solo quella aperta', () => {
  const d = con(conMemoria(vero()), (c) => {
    c.persone = [];
    c.memoria.persone = [
      { nome: 'Marco Rossi', email: 'a@esempio.example', dominio: 'esempio.example', punteggio: 40, cerchia: 'affinity', fonti: 1, canali: [], primoContatto: null, ultimoContatto: null },
      { nome: 'Marco Rossi', email: 'b@esempio.example', dominio: 'esempio.example', punteggio: 20, cerchia: 'active', fonti: 1, canali: [], primoContatto: null, ultimoContatto: null },
    ];
  });
  const scheda = { stato: 'ok', nome: 'b@esempio.example', persona: { nome: 'Marco Rossi', email: 'b@esempio.example', punteggio: 20 }, collegati: null };
  const html = V.vistaPersone(d, ADESSO, { scheda });
  const righe = [...html.matchAll(/<li data-k="([^"]*)"><a class="persona-riga" href="([^"]*)"( aria-current="true")?>/g)].map((m) => [m[1], m[2], Boolean(m[3])]);
  assert.deepEqual(righe, [
    ['a@esempio.example', '#persone/a%40esempio.example', false],
    ['b@esempio.example', '#persone/b%40esempio.example', true],
  ]);
});

test('Persone: la scheda dice da quando SBK conosce la persona', () => {
  const persona = { nome: 'Giulia Conti', punteggio: 72, ultimoContatto: '2026-03-10', primoContatto: '2025-06-01', storia: { cerchia: 'inner', ruoli: [], promesse: [], contatti: [], settimane: [] } };
  const html = V.schedaPersona(persona, null, vero(), ADESSO);
  assert.match(leggibile(html), /Ultimo contatto: 2 giorni fa \(martedì 10 marzo 2026\) · primo contatto: 1 giu 2025 /);
  assert.match(leggibile(html), /cerchia stretta/);
  // lo stesso giorno non si ripete; senza primo contatto la riga è quella di sempre
  assert.doesNotMatch(V.schedaPersona({ ...persona, primoContatto: '2026-03-10' }, null, vero(), ADESSO), /primo contatto/);
  assert.doesNotMatch(V.schedaPersona({ ...persona, primoContatto: undefined }, null, vero(), ADESSO), /primo contatto/);
  // le classi nuove hanno il loro stile
  const css = leggi('../pannello/pubblico/stile.css');
  for (const classe of ['memoria-conto', 'memoria-nota', 'persona-riga-sotto']) assert.match(css, new RegExp(`\\.${classe}\\s*\\{`), classe);
});

/** Lo stato vero con la guida del collegamento su alcune fonti, come la manda il server nuovo. */
function conGuida() {
  return con(vero(), (c) => {
    const per = Object.fromEntries(c.collegamenti.voci.map((v) => [v.id, v]));
    Object.assign(per.github, {
      tipo: 'comando', serve: 'Le tue PR.', avvia: 'gh auth login --web',
      passi: ['Premi «Avvia il collegamento».', 'Finisci il login nel browser.', 'Torna qui e premi «Verifica adesso».'],
      verifica: 'Si lancia «gh auth status» e si guarda solo se riesce: la sua uscita non si legge.',
    });
    Object.assign(per.posthog, { tipo: 'chiave', pagina: 'https://servizio.esempio.example/chiavi', passi: ['Crea la chiave.'] });
    Object.assign(per.cloudwatch, { tipo: 'comando', passi: ['Rifai il login AWS.'] });
    Object.assign(per.sbk, { tipo: 'fisso' });
  });
}

test('il clic su una fonte porta alla sua scheda guidata: passi, «Avvia il collegamento» solo se c\'è il comando, «Verifica adesso»', () => {
  const d = conGuida();
  assert.ok(V.NOMI_VISTE.includes('fonti'));
  assert.equal(V.VISTE.some((v) => v.id === 'fonti'), false, 'nella barra non c\'è: ci si arriva dal riquadro');
  assert.equal(V.hrefFonte('github'), '#fonti/github');
  const html = V.vistaFonti(d, ADESSO, { fonte: 'github' });
  assert.equal(V.vista('fonti', d, ADESSO, { fonte: 'github' }), html);
  controllaSicuro(html, 'fonti', { esterni: true });
  assert.match(leggibile(html), /^ Fonti Collega le fonti da cui Jarvis SBK legge, in sola lettura\. Il login lo fai sempre tu, con il tuo account: Jarvis SBK non vede password né codici\./);

  // una scheda per fonte, nello stesso ordine del riquadro (prima quelle da sistemare)
  assert.deepEqual([...html.matchAll(/<article class="scheda fonte-scheda fonte-([a-z-]+)[^"]*" id="fonte-([a-z-]+)"/g)].map((m) => `${m[2]}: ${m[1]}`), [
    'calendario: errore', 'cloudwatch: da-collegare', 'database: da-collegare', 'sbk: da-collegare', 'clarity: in-attesa',
    'task-manager: collegata', 'posta: collegata', 'slack: collegata', 'github: collegata', 'posthog: collegata']);
  const scheda = (id) => new RegExp(`<article [^>]*id="fonte-${id}"[\\s\\S]*?</article>`).exec(html)[0];

  // GitHub: è quella cliccata (segnata), con a cosa serve, i passi in ordine, i due pulsanti e cosa fa la verifica
  const gh = scheda('github');
  assert.match(gh, /class="scheda fonte-scheda fonte-collegata fonte-aperta"/);
  assert.match(leggibile(gh), /GitHub collegata · letta 2 min fa Le tue PR\. Premi «Avvia il collegamento»\. Finisci il login nel browser\. Torna qui e premi «Verifica adesso»\. Avvia il collegamento Verifica adesso Si lancia «gh auth status»/);
  assert.match(gh, /<ol class="fonte-passi"><li>Premi «Avvia il collegamento»\.<\/li>/);
  assert.match(gh, /<button type="button" class="bottone" data-k="fonte-avvia" data-azione="fonte-avvia" data-id="github">/);
  assert.match(gh, /<button type="button" class="bottone" data-k="fonte-verifica" data-azione="fonte-verifica" data-id="github">/);
  assert.equal(conta(html, 'fonte-aperta'), 1);
  // una fonte senza comando di login: solo «Verifica adesso», in evidenza se non è collegata
  const cw = scheda('cloudwatch');
  assert.doesNotMatch(cw, /fonte-avvia/);
  assert.match(cw, /class="bottone bottone-pieno" data-k="fonte-verifica"/);
  // la pagina del servizio si apre in un'altra scheda, solo https
  assert.match(scheda('posthog'), /<a class="collegamento esterno" data-k="pagina" href="https:\/\/servizio\.esempio\.example\/chiavi" target="_blank" rel="noopener noreferrer"><span>Apri la pagina<\/span><\/a>/);
  const ostile = V.vistaFonti(con(d, (c) => { c.collegamenti.voci.find((v) => v.id === 'posthog').pagina = 'javascript:alert(1)'; }), ADESSO);
  assert.doesNotMatch(ostile, /Apri la pagina|javascript:/);
  // una fonte d'esempio non si verifica; una senza guida (server di prima) mostra il «come» come passo, senza pulsanti
  assert.doesNotMatch(scheda('sbk'), /<button/);
  assert.match(scheda('calendario'), /<ol class="fonte-passi"><li>Rifai l&#39;accesso al connettore del calendario dalle impostazioni di Claude\.<\/li><\/ol>/);
  assert.doesNotMatch(scheda('calendario'), /<button/);

  // mentre la richiesta viaggia i pulsanti sono fermi; poi la frase del server, o l'errore
  const ferma = V.vistaFonti(d, ADESSO, { fonte: 'github', inCorso: { 'fonte:github': true } });
  assert.equal(conta(/<article [^>]*id="fonte-github"[\s\S]*?<\/article>/.exec(ferma)[0], ' disabled>'), 2);
  assert.match(ferma, /Un momento…/);
  const fatta = V.vistaFonti(d, ADESSO, { esiti: { 'fonte:github': 'Si è aperta una finestra con «gh auth login --web».' } });
  assert.match(fatta, /<p class="fonte-esito" role="status" data-k="esito">Si è aperta una finestra con «gh auth login --web»\.<\/p>/);
  const andataMale = V.vistaFonti(d, ADESSO, { errori: { 'fonte:github': 'Su questo computer non trovo il programma «gh».' } });
  assert.match(andataMale, /<p class="errore" role="alert" data-k="errore">.*Su questo computer non trovo il programma «gh»\./);

  // nomi e testi ostili restano testo
  const brutta = V.vistaFonti(con(d, (c) => {
    Object.assign(c.collegamenti.voci[0], { nome: '<img src=x onerror=alert(1)>', serve: '"><script>x</script>', passi: ['<b>uno</b>'], avvia: 'x" onclick="y' });
  }), ADESSO);
  controllaSicuro(brutta, 'fonti ostili', { esterni: true });
  assert.doesNotMatch(brutta, /<img|<script|<b>/);

  // nessuna fonte, o un server che non le manda: lo dice
  assert.match(leggibile(V.vistaFonti(con(d, (c) => { c.collegamenti.voci = []; }), ADESSO)), /Nessuna fonte in elenco\./);
  assert.match(leggibile(V.vistaFonti({}, ADESSO)), /Nessuna fonte in elenco\./);
});

test('nel riquadro la fonte aperta nella pagina Fonti è segnata; sulle altre viste nessuna', () => {
  const d = conGuida();
  const segnate = (html) => [...html.matchAll(/<a class="fonte-link" href="#fonti\/([a-z-]+)" aria-current="true">/g)].map((m) => m[1]);
  assert.deepEqual(segnate(V.barra(d, ADESSO, 'fonti', { fonte: 'github' })), ['github']);
  assert.deepEqual(segnate(V.barra(d, ADESSO, 'oggi', { fonte: 'github' })), []);
  assert.deepEqual(segnate(V.barra(d, ADESSO, 'fonti', { fonte: '' })), []);
  // il titolo del riquadro porta alla pagina con tutte le fonti
  assert.match(V.barra(d, ADESSO, 'oggi'), /<h2 class="fonti-titolo"><a class="fonti-titolo-link" href="#fonti">Fonti<\/a><\/h2>/);
  // e le classi nuove hanno il loro stile
  const css = leggi('../pannello/pubblico/stile.css');
  const usate = new Set();
  for (const html of [V.vistaFonti(d, ADESSO, { fonte: 'github', esiti: { 'fonte:github': 'ok' } }), V.barra(d, ADESSO, 'fonti', { fonte: 'github' })]) {
    for (const m of html.matchAll(/\sclass="([^"]*)"/g)) for (const c of m[1].split(/\s+/).filter(Boolean)) usate.add(c);
  }
  const mancanti = [...usate].filter((c) => !SOLO_APPIGLIO.has(c) && !new RegExp(`\\.${c}(?![A-Za-z0-9_-])`).test(css));
  assert.deepEqual(mancanti, []);
});

test('con un server di prima (senza collegamenti) il riquadro «Fonti» ripiega sull\'ultima lettura; senza niente non c\'è', () => {
  const d = vero();
  delete d.collegamenti;
  const html = V.barra(d, ADESSO, 'oggi');
  const riquadro = riquadroFonti(html);
  // ok → collegata (letta quando è stata fatta la lettura), errore → errore; le fonti non hanno un id né un «come».
  assert.deepEqual(V.fontiDaCollegare(d), { controllato: '2026-03-12T09:14:00.000Z', voci: [
    { id: '', nome: 'Task manager', stato: 'collegata', letta: '2026-03-12T09:14:00.000Z', dettaglio: '', come: '' },
    { id: '', nome: 'Slack', stato: 'collegata', letta: '2026-03-12T09:14:00.000Z', dettaglio: '', come: '' },
    { id: '', nome: 'Gmail', stato: 'collegata', letta: '2026-03-12T09:14:00.000Z', dettaglio: '', come: '' },
    { id: '', nome: 'Calendario', stato: 'errore', letta: null, dettaglio: 'accesso scaduto: va rifatto il collegamento', come: '' },
  ] });
  assert.match(leggibile(riquadro), /^ Fonti 3 su 4 collegate Calendario errore · accesso scaduto: va rifatto il collegamento Task manager collegata, letta 4 min fa Slack collegata, letta 4 min fa Gmail collegata, letta 4 min fa controllate 4 min fa ?$/);
  assert.ok(riquadro.includes('<li class="fonte fonte-errore" data-k="Calendario" title="Calendario: errore · accesso scaduto: va rifatto il collegamento">'));
  assert.doesNotMatch(riquadro, /fonte-come/);
  // `collegamenti: null` (nella configurazione non c'è un elenco) vale come il campo che manca.
  assert.equal(V.barra({ ...d, collegamenti: null }, ADESSO, 'oggi'), html);
  for (const strano of ['x', 12, true, [], [{ nome: 'x', stato: 'collegata' }]]) {
    assert.equal(V.barra({ ...d, collegamenti: strano }, ADESSO, 'oggi'), html, JSON.stringify(strano));
  }

  // «manca» → da collegare; un esito mai visto pure; quello che non è una voce si salta.
  const altre = con(d, (c) => {
    c.fonti.aggiornato = '2026-03-12T07:10:00.000Z';
    c.fonti.voci = [
      { nome: 'Slack', esito: 'manca', dettaglio: 'connettore non collegato' },
      { nome: 'Gmail', esito: 'manca' },
      { nome: 'Calendario', esito: 'errore' },
      { nome: 'Drive', esito: 'constructor', dettaglio: 'esito sconosciuto' },
      { nome: 'Task manager', esito: 'ok' },
      null,
      'non una fonte',
    ];
  });
  const ha = riquadroFonti(V.barra(altre, ADESSO, 'oggi'));
  assert.deepEqual([...ha.matchAll(/<li class="fonte fonte-([a-z-]+)" data-k="([^"]*)"/g)].map((m) => `${m[2]}: ${m[1]}`),
    ['Calendario: errore', 'Slack: da-collegare', 'Gmail: da-collegare', 'Drive: da-collegare', 'Task manager: collegata']);
  assert.match(leggibile(ha), /^ Fonti 1 su 5 collegate Calendario errore Slack da collegare · connettore non collegato Gmail da collegare Drive da collegare · esito sconosciuto Task manager collegata, letta 2 ore fa controllate 2 ore fa ?$/);
  assert.match(leggibile(riquadroFonti(V.barra(con(d, (c) => { c.fonti.voci = []; }), ADESSO, 'oggi'))), /^ Fonti Nessuna fonte in elenco\. controllate 4 min fa ?$/);

  // Se il server nuovo manda tutti e due, vale `collegamenti`.
  const tutti = riquadroFonti(V.barra(vero(), ADESSO, 'oggi'));
  assert.match(tutti, /5 su 10 collegate/);
  assert.doesNotMatch(tutti, /Gmail|va rifatto il collegamento/);

  // Né `collegamenti` né `fonti`: il riquadro non c'è, e la barra finisce con lo stato del giro.
  const senzaNiente = [con(d, (c) => { c.fonti = null; }), con(d, (c) => { delete c.fonti; }), con(d, (c) => { c.fonti = 'x'; }),
    con(tutto(), (c) => { delete c.collegamenti; }), { nome: 'Jarvis SBK', giro: {} }, {}, null, undefined];
  for (const dati of senzaNiente) {
    const barra = V.barra(dati, ADESSO, 'oggi');
    assert.doesNotMatch(barra, /fonti-riquadro|fonti-voci|collegate|class="fonte /, JSON.stringify(dati)?.slice(0, 60));
    assert.ok(barra.endsWith('</div>'));
    assert.equal(V.fontiDaCollegare(dati), null);
  }
});

test('Oggi in modalità vero: «Le tue PR» con controlli, revisione, task e collegamento a GitHub', () => {
  const d = vero();
  const html = oggi(d);
  // l'ordine dei riquadri, sotto la frase in cima (che può dire «più tardi» anche lei)
  const t = leggibile(html.replace(/<section class="adesso [\s\S]*?<\/section>/, ''));
  const ordine = ['Da decidere', 'Tra poco', 'Più tardi', 'Il giorno', 'Le tue PR'].map((s) => t.indexOf(s));
  assert.ok(ordine.every((p) => p >= 0), ordine.join());
  assert.deepEqual([...ordine].sort((a, b) => a - b), ordine);
  // Le PR hanno il loro riquadro: piccolo dice quante sono e quante sono rosse, grande le elenca tutte.
  const piccole = leggibile(V.vistaOggi(conHome(d, ['pr'], 'piccolo'), ADESSO));
  assert.match(piccole, /Le tue PR Apri Le tue PR 3 PR aperte 1 con i controlli rossi/);
  assert.match(leggibile(V.vistaOggi(conHome(con(d, (c) => { c.pr[1].controlli = 'verdi'; }), ['pr'], 'piccolo'), ADESSO)), /3 PR aperte controlli a posto/);
  assert.ok(html.includes('<ul class="pr-elenco"><li class="pr" data-k="esempio/app#12">'));
  assert.equal(conta(html, '<li class="pr" '), 3);

  assert.match(t, /#12 Demo per Initech: scaletta e dati di prova esempio\/app approvata aggiornata 38 min fa ES-12 controlli verdi Apri su GitHub/);
  assert.match(t, /#14 Preventivo del pilot: nuove voci esempio\/app modifiche richieste aggiornata ieri ES-15 controlli rossi Apri su GitHub/);
  assert.match(t, /#21 Il calendario nel pannello esempio\/app bozza aggiornata 8 min fa ES-18 controlli in corso Apri su GitHub/);
  assert.equal(conta(html, '<span class="pillola pillola-verde">controlli verdi</span>'), 1);
  assert.equal(conta(html, '<span class="pillola pillola-rossa">controlli rossi</span>'), 1);
  assert.equal(conta(html, '<span class="pillola pillola-ambra">controlli in corso</span>'), 1);
  assert.equal(conta(html, '<span class="etichetta">bozza</span>'), 1);
  assert.equal(conta(html, '<span class="etichetta etichetta-verde">approvata</span>'), 1);
  assert.equal(conta(html, '<span class="etichetta etichetta-rossa">modifiche richieste</span>'), 1);
  assert.ok(html.includes('<li class="pr" data-k="esempio/app#12"><span class="pr-numero num">#12</span>'));
  // Il codice del task porta al task che ha quel codice (il suo id è un altro).
  assert.ok(html.includes('<a class="etichetta fonte-manager pr-task" href="#task/man_ES-12">ES-12</a>'));
  assert.ok(html.includes('<a class="etichetta fonte-manager pr-task" href="#task/man_ES-18">ES-18</a>'));
  assert.ok(html.includes('<a class="collegamento esterno" href="https://github.com/esempio/app/pull/12" target="_blank" ' +
    'rel="noopener noreferrer"><span>Apri su GitHub</span></a>'));
  assert.deepEqual(esterni(/<section class="riquadro q-pr[\s\S]*?<\/section>/.exec(html)[0]).map((e) => e.href),
    [12, 14, 21].map((n) => `https://github.com/esempio/app/pull/${n}`));

  // Ogni stato dei controlli ha il suo colore; quello che non si riconosce è «nessun controllo», in grigio.
  const stati = [['verdi', 'verde', 'controlli verdi'], ['rossi', 'rossa', 'controlli rossi'], ['in corso', 'ambra', 'controlli in corso'],
    ['nessuno', 'spenta', 'nessun controllo'], [null, 'spenta', 'nessun controllo'], [undefined, 'spenta', 'nessun controllo'],
    ['inventato', 'spenta', 'nessun controllo'], ['constructor', 'spenta', 'nessun controllo'], ['VERDI', 'spenta', 'nessun controllo'],
    [12, 'spenta', 'nessun controllo'], [{ verdi: true }, 'spenta', 'nessun controllo']];
  for (const [valore, classe, parole] of stati) {
    const una = V.vistaOggi(conHome(con(d, (c) => { c.pr = [{ ...c.pr[0], controlli: valore }]; }), ['pr']), ADESSO);
    assert.equal(conta(una, 'class="pillola pillola-'), 1, String(valore));
    assert.ok(una.includes(`<div class="pr-lato"><span class="pillola pillola-${classe}">${parole}</span>`), String(valore));
  }

  // Revisione: «da rivedere» senza colore, una parola mai vista resta com'è, senza revisione niente etichetta.
  const riviste = leggibile(oggi(con(d, (c) => {
    c.pr[0].revisione = 'da rivedere';
    c.pr[1].revisione = 'in attesa del team';
    c.pr[2].bozza = 'sì';
  })));
  assert.match(riviste, /esempio\/app da rivedere aggiornata 38 min fa/);
  assert.match(riviste, /esempio\/app in attesa del team aggiornata ieri/);
  assert.doesNotMatch(riviste, /esempio\/app bozza/, '«bozza» solo se il server dice true');
  const rivedere = oggi(con(d, (c) => { c.pr[0].revisione = 'da rivedere'; }));
  assert.ok(rivedere.includes('<span class="etichetta">da rivedere</span>'));

  // Il task: senza quel codice in elenco resta un'etichetta, non un collegamento; senza codice non c'è.
  const orfana = oggi(con(d, (c) => { c.pr[0].task = 'ES-99'; delete c.pr[1].task; c.pr[2].task = 'es-18 '; }));
  assert.ok(orfana.includes('<span class="etichetta fonte-manager">ES-99</span>'));
  assert.doesNotMatch(orfana, /href="#task\/[^"]*">ES-99/);
  assert.equal(conta(orfana, 'class="etichetta fonte-manager'), 2);
  assert.ok(orfana.includes('href="#task/man_ES-18">es-18</a>'), 'il codice si confronta senza badare a maiuscole e spazi');

  // Senza PR dal server il riquadro lo dice, senza elenco; fuori dalla modalità vero il catalogo lo offre solo se ce ne sono.
  for (const nessuna of [[], null, undefined, 'tre', {}, [null, 'x', 12]]) {
    const senza = oggi(con(d, (c) => { c.pr = nessuna; }));
    assert.doesNotMatch(senza, /pr-elenco/, JSON.stringify(nessuna));
    assert.match(leggibile(senza), /Le tue PR Apri Le tue PR Nessuna PR aperta\./, JSON.stringify(nessuna));
  }
  assert.ok(!V.riquadriDisponibili(tutto()).some((r) => r.id === 'pr'));
  assert.ok(V.riquadriDisponibili({ ...tutto(), pr: d.pr }).some((r) => r.id === 'pr'));
  assert.ok(V.riquadriDisponibili({ ...tutto(), modo: 'vero', pr: [] }).some((r) => r.id === 'pr'), 'in modalità vero le PR arrivano da GitHub');
  assert.match(leggibile(oggi({ ...tutto(), pr: d.pr })), /Le tue PR Apri Le tue PR #12 Demo per Initech/);
});

test('Oggi in modalità vero: la riunione si apre, il brief è provvisorio e ha le note, il giorno lo prepara il cervello', () => {
  const css = leggi('../pannello/pubblico/stile.css');
  const d = vero();
  const html = oggi(d);
  const t = leggibile(html);
  const scheda = articolo(html, 'riunione-cal_7001');
  assert.ok(scheda.includes('<a class="bottone riunione-apri esterno" href="https://meet.esempio.example/glo-bex-punto" target="_blank" ' +
    'rel="noopener noreferrer">'));
  assert.match(scheda, /<\/div><a class="bottone riunione-apri esterno"[^>]*>.*?<span>Apri la riunione<\/span><\/a><\/header>/);
  assert.ok(html.includes('<a class="collegamento tardi-apri esterno" href="https://meet.esempio.example/ini-tech-demo" target="_blank" ' +
    'rel="noopener noreferrer"><span>Apri la riunione</span></a>'));
  assert.equal(conta(t, 'Apri la riunione'), 2);

  assert.ok(scheda.includes('<p class="discreto piede" data-k="piede">brief preparato 6 min fa ' +
    '<span class="etichetta etichetta-provvisoria">provvisorio, senza SBK</span></p>'));
  assert.equal(conta(html, 'provvisorio, senza SBK'), 1);
  assert.ok(scheda.includes('<div class="partecipante-note"><span class="mini-titolo">Note</span><p class="note-testo">' +
    'Ieri ha mandato la terza versione della bozza di accordo.\nAspetta una risposta su due punti: tetto di responsabilità e preavviso.</p></div>'));
  assert.equal(conta(html, 'class="partecipante-note"'), 1, 'solo chi ha le note');
  assert.match(css, /\.note-testo\s*\{[^}]*white-space:\s*pre-line;/);
  assert.match(t, /Giulia Conti Globex · Responsabile finanza ultimo contatto ieri Promesse aperte Rimandare l'accordo firmato entro venerdì Note Ieri ha mandato/);
  // Le note stanno sotto le righe della persona, dentro la sua scheda (che è un collegamento: dentro non ce ne sono altri).
  const giulia = /<a class="partecipante"[^>]*data-k="Giulia Conti">[\s\S]*?<\/a>/.exec(scheda)[0];
  assert.ok(giulia.indexOf('class="partecipante-promesse"') < giulia.indexOf('class="partecipante-note"'));
  assert.equal(conta(giulia, '<a '), 1);

  // Della riunione tra poco si vede subito chi c'è; il brief intero sta chiuso, con una riga che dice cosa c'è dentro.
  assert.ok(scheda.includes('</header><p class="discreto riunione-con" data-k="con">Con <a class="nome" href="#persone/Giulia%20Conti">Giulia Conti</a>, ' +
    '<a class="nome" href="#persone/Marco%20Ferri">Marco Ferri</a></p><details class="piega piega-brief" data-k="brief"><summary class="piega-testa">' +
    '<span class="piega-titolo">Brief</span><span class="piega-nota">2 persone · 1 promessa aperta · punti aperti</span></summary><div class="piega-corpo">'));
  assert.ok(scheda.indexOf('class="partecipanti"') > scheda.indexOf('<div class="piega-corpo">'));

  assert.match(t, /Il giorno Apri Il giorno Il riassunto del giorno lo prepara il cervello alla prima lettura delle fonti\. /);
  assert.match(t, /Riunioni Apri Riunioni Tra poco .* Più tardi /);
  assert.ok(html.includes('<p class="nota-riga" data-k="riassunto">Il riassunto del giorno lo prepara il cervello alla prima lettura delle fonti.</p>'));
  assert.doesNotMatch(t, /primo giro|Chiedo a SBK|Il brief di oggi non è ancora arrivato/);
  assert.match(t, /Si raffreddano Apri Si raffreddano Nessuna relazione si sta raffreddando\./);
  const primo = leggibile(oggi(con(d, (c) => { c.giro.ultimo = null; })));
  assert.match(primo, /Il riassunto del giorno lo prepara il cervello alla prima lettura delle fonti\./);
  assert.doesNotMatch(primo, /Sto facendo il primo giro/);
  // Quando il cervello l'ha preparato, il giorno si legge come sempre.
  const conGiorno = leggibile(oggi({ ...d, giorno: tutto().giorno }));
  assert.match(conGiorno, /Globex sent a markup of the term sheet/);
  assert.doesNotMatch(conGiorno, /lo prepara il cervello/);

  // Il brief: senza `provvisorio` niente etichetta; provvisorio senza l'ora resta l'etichetta; senza punti nessuna «memoria».
  assert.doesNotMatch(oggi(con(d, (c) => { c.riunioni[0].brief.provvisorio = false; })), /etichetta-provvisoria/);
  assert.doesNotMatch(oggi(con(d, (c) => { c.riunioni[0].brief.provvisorio = 'sì'; })), /etichetta-provvisoria/);
  const senzaOra = oggi(con(d, (c) => { c.riunioni[0].brief.preparato = null; c.riunioni[0].brief.punti = null; }));
  assert.ok(senzaOra.includes('<p class="discreto piede" data-k="piede"><span class="etichetta etichetta-provvisoria">provvisorio, senza SBK</span></p>'));
  assert.match(leggibile(senzaOra), /Punti aperti Non ci sono punti aperti per questa riunione\./);
  assert.doesNotMatch(leggibile(senzaOra), /memoria/i);

  // Con lo stato d'esempio di sempre non cambia niente: né collegamenti, né etichette, né note.
  const esempio = oggi(tutto());
  assert.doesNotMatch(esempio, /Apri la riunione|etichetta-provvisoria|partecipante-note|target=/);
  assert.match(esempio, /<p class="discreto piede" data-k="piede">brief preparato 6 min fa<\/p>/);
});

test('i collegamenti delle fonti: quelli sicuri si aprono in un\'altra scheda, gli altri non si mostrano mai', () => {
  const d = vero();
  const viste = tutteLeViste(d, ADESSO);
  const trovati = Object.values(viste).flatMap(esterni);
  assert.deepEqual([...new Set(trovati.map((e) => e.href))].sort(), [...new Set([
    ...d.riunioni.map((r) => r.link), ...d.pr.map((p) => p.link), ...d.task.map((t) => t.link),
    ...d.task.flatMap((t) => t.pr.map((p) => p.link)), ...d.bozze.filter((b) => b.stato === 'pronta').map((b) => b.link),
  ])].sort());
  for (const { tag: t, href } of trovati) {
    assert.match(t, /^<a class="[^"]* esterno"( data-k="[a-z]+")? href="https:\/\/[^"]+" target="_blank" rel="noopener noreferrer">$/, t);
    assert.equal(V.linkSicuro(href), href);
  }
  const frasi = { 'Apri la riunione': ['oggi', 2], 'Apri su GitHub': ['oggi', 3], 'Apri il messaggio': ['rispondere', 3], 'Apri nel task manager': ['task', d.task.length] };
  for (const [frase, [vista, quante]] of Object.entries(frasi)) assert.equal(conta(leggibile(viste[vista]), frase), quante, frase);
  for (const [nome, html] of Object.entries(viste)) controllaSicuro(html, nome, { esterni: true });
  // Senza l'opzione «esterni» il controllo di sempre li rifiuta: non si è ammorbidito.
  assert.throws(() => controllaSicuro(viste.oggi, 'oggi'), /indirizzo non permesso/);

  // Un indirizzo con & e con un apice resta lo stesso indirizzo, protetto dentro l'attributo.
  const strani = oggi(con(d, (c) => {
    c.pr[0].link = 'https://github.com/esempio/app/pull/12?a=1&b=2';
    c.pr[1].link = "https://github.com/esempio/app/pull/14/o'neil";
  }), ADESSO);
  assert.ok(strani.includes('href="https://github.com/esempio/app/pull/12?a=1&amp;b=2" target="_blank"'));
  assert.ok(strani.includes('href="https://github.com/esempio/app/pull/14/o&#39;neil" target="_blank"'));
  controllaSicuro(strani, 'strani', { esterni: true });

  // Tutto quello che non è un https:// valido: nessun collegamento, nessuna scritta «Apri…», e la pagina resta sana.
  const cattivi = ['http://esempio.example/x', 'javascript:alert(1)', 'data:text/html,<script>alert(1)</script>', '" onclick="x',
    'https://esempio.example/" onclick="x', 'https://utente:segreto@esempio.example/', '//esempio.example/x', 'esempio.example/x', '',
    null, undefined, 12, {}, ['https://esempio.example/'], { toString: () => 'https://esempio.example/' }];
  for (const cattivo of cattivi) {
    const c = vero();
    for (const r of c.riunioni) r.link = cattivo;
    for (const p of c.pr) p.link = cattivo;
    for (const b of c.bozze) b.link = cattivo;
    for (const k of c.task) {
      k.link = cattivo;
      for (const p of k.pr) p.link = cattivo;
    }
    const pagine = tutteLeViste(c, ADESSO, { testi: { msg_slack_c3_p4: 'scrivo' } });
    for (const [nome, html] of Object.entries(pagine)) {
      const dove = `${nome} con ${JSON.stringify(cattivo)}`;
      assert.deepEqual(esterni(html), [], dove);
      assert.doesNotMatch(html, /\starget=|\srel=|class="[^"]*esterno/, dove);
      assert.doesNotMatch(html, /href="(?!#|mailto:)/, dove);
      assert.doesNotMatch(html, /https?:|javascript:|data:text/i, dove);
      assert.doesNotMatch(leggibile(html), /Apri la riunione|Apri su GitHub|Apri il messaggio|Apri nel task manager/, dove);
      controllaSicuro(html, dove);
    }
    // Il resto della riga c'è tutto: la PR, il suo numero nel task (non cliccabile), la bozza.
    assert.equal(conta(pagine.oggi, '<li class="pr" '), 3);
    assert.ok(pagine.task.includes('<dd class="task-pr"><span class="pillola pillola-rossa pr-mini num">#14'));
    assert.equal(conta(pagine.rispondere, '<textarea'), 4);
  }
});

test('Da rispondere in modalità vero: da dove arriva il messaggio, cosa dice, niente mailto per Slack', () => {
  const css = leggi('../pannello/pubblico/stile.css');
  const d = vero();
  const html = V.vistaRispondere(d, ADESSO);
  const t = leggibile(html);
  assert.match(t, /Jarvis SBK non invia niente e non crea bozze in Slack o in Gmail: copi il testo e lo mandi tu\./);
  assert.doesNotMatch(t, /non invia mai niente/);
  assert.equal(conta(html, 'class="nota-fissa"'), 1);
  assert.match(t, /3 bozze pronte/);
  assert.equal(conta(html, '<textarea'), 3);

  assert.equal(conta(html, '<span class="etichetta etichetta-canale">Slack</span>'), 2);
  assert.equal(conta(html, '<span class="etichetta etichetta-canale">Gmail</span>'), 1);
  assert.match(t, /Mario Rossi Slack Acme #acme-pilot · ricevuto 26 min fa/);
  assert.match(t, /Tom Baker Slack Acme messaggio diretto · ricevuto ieri/);
  assert.match(t, /Giulia Conti Gmail Globex Bozza di accordo, versione 3 · ricevuto ieri/);
  assert.doesNotMatch(t, /Risponde a|bozza di SBK|fondata su/);
  assert.equal(conta(t, 'bozza proposta dal cervello'), 3);

  // Slack: il messaggio ricevuto prima della bozza, «Apri il messaggio», niente posta, né destinatario né oggetto.
  const mario = articolo(html, 'bozza-msg_slack_c1_p1');
  assert.ok(mario.includes('<a class="nome" href="#persone/Mario%20Rossi">Mario Rossi</a><span class="etichetta etichetta-canale">Slack</span>'));
  assert.ok(mario.includes('<div class="estratto" data-k="estratto"><span class="mini-titolo">Ti ha scritto:</span>' +
    '<p class="estratto-testo">Ciao, ci confermi la data di partenza del pilot?\nA noi andrebbe bene lunedì 23.</p></div>'));
  assert.ok(mario.indexOf('class="estratto"') < mario.indexOf('<textarea'));
  assert.match(css, /\.estratto-testo\s*\{[^}]*white-space:\s*pre-wrap;/);
  assert.ok(mario.includes('<a class="bottone esterno" data-k="messaggio" href="https://esempio.slack.example/archives/C1/p1" ' +
    'target="_blank" rel="noopener noreferrer">'));
  assert.doesNotMatch(mario, /mailto:|Apri nella posta|class="campi"|<dt>/);
  assert.deepEqual([...mario.matchAll(/data-azione="([^"]+)"/g)].map((m) => m[1]), ['bozza-copia', 'bozza-inviata', 'bozza-scarta']);
  assert.match(leggibile(mario), /Copia Apri il messaggio L'ho inviata Scarta ?$/);

  // Gmail: lo stesso, e in più la posta con destinatario e oggetto.
  const giulia = articolo(html, 'bozza-msg_gmail_18c1');
  assert.match(leggibile(giulia), /A giulia\.conti@globex\.example Oggetto Re: Bozza di accordo, versione 3 Ti ha scritto: In allegato la terza versione\./);
  assert.match(leggibile(giulia), /Copia Apri il messaggio Apri nella posta L'ho inviata Scarta ?$/);
  const posta = inChiaro(/href="(mailto:[^"]*)"/.exec(giulia)[1]);
  assert.equal(new URL(posta).pathname, 'giulia.conti@globex.example');
  assert.equal(new URL(posta).searchParams.get('subject'), 'Re: Bozza di accordo, versione 3');
  assert.equal(new URL(posta).searchParams.get('body'), d.bozze[2].testo.replace(/\n/g, '\r\n'));
  assert.equal(conta(html, 'href="mailto:'), 1);
  assert.equal(conta(t, 'Apri il messaggio'), 3);
  // Il testo di una fonte è nella lingua in cui è arrivato: la casella non lo dà per inglese.
  assert.doesNotMatch(html, /lang="en"/);
  assert.match(mario, /<textarea class="bozza-testo" id="testo-msg_slack_c1_p1" data-bozza="msg_slack_c1_p1" rows="9" maxlength="8000" spellcheck="true">\nCiao Mario, confermo/);

  // Scrivendo: «Salva» e «Torna alla bozza proposta» (non «di SBK»).
  const scritto = V.vistaRispondere(d, ADESSO, { testi: { msg_slack_c1_p1: 'Ciao Mario, a lunedì.' } });
  assert.match(scritto, /data-azione="bozza-salva" data-id="msg_slack_c1_p1"/);
  assert.match(leggibile(articolo(scritto, 'bozza-msg_slack_c1_p1')), /Salva Copia Apri il messaggio L'ho inviata Scarta Torna alla bozza proposta ?$/);
  assert.equal(conta(scritto, 'data-azione="bozza-ripristina"'), 1);
  // Se il server non manda `testoSbk`, senza modifiche non c'è niente a cui tornare.
  const senzaProposta = V.vistaRispondere(con(d, (c) => { for (const b of c.bozze) delete b.testoSbk; }), ADESSO);
  assert.equal(conta(senzaProposta, 'data-azione="bozza-ripristina"'), 0);

  // «ricevuto» regge i due nomi del campo, un giorno o un istante; quello che non è una data non si mostra.
  const tempi = (cambia) => leggibile(articolo(V.vistaRispondere(con(d, (c) => { cambia(c.bozze[0]); }), ADESSO), 'bozza-msg_slack_c1_p1'));
  assert.match(tempi((b) => { delete b.ricevuto; b.ricevuta = '2026-03-12T09:16:00.000Z'; }), /#acme-pilot · ricevuto 2 min fa/);
  assert.match(tempi((b) => { delete b.ricevuto; b.ricevuta = '2026-03-10'; }), /#acme-pilot · ricevuto 2 giorni fa/);
  assert.match(tempi((b) => { b.ricevuto = '2026-03-12'; }), /#acme-pilot · ricevuto oggi/);
  assert.match(tempi((b) => { b.ricevuto = '2026-03-12T07:10:00.000Z'; }), /#acme-pilot · ricevuto 2 ore fa/);
  assert.match(tempi((b) => { b.ricevuto = 'stamattina'; }), /Acme #acme-pilot Ti ha scritto/);
  assert.match(tempi((b) => { b.ricevuto = '2026-13-45'; }), /Acme #acme-pilot Ti ha scritto/);
  assert.match(tempi((b) => { delete b.ricevuto; }), /Acme #acme-pilot Ti ha scritto/);
  assert.match(tempi((b) => { delete b.dove; }), /Acme ricevuto 26 min fa Ti ha scritto/);
  assert.doesNotMatch(tempi((b) => { delete b.estratto; }), /Ti ha scritto/);

  // Una fonte mai vista: l'etichetta porta il suo nome com'è, e la posta resta.
  const altra = articolo(V.vistaRispondere(con(d, (c) => { c.bozze[0].fonte = 'Teams'; }), ADESSO), 'bozza-msg_slack_c1_p1');
  assert.ok(altra.includes('<span class="etichetta etichetta-canale">Teams</span>'));
  assert.match(altra, /Apri nella posta/);
  // «SLACK» scritto in grande è sempre Slack.
  assert.doesNotMatch(articolo(V.vistaRispondere(con(d, (c) => { c.bozze[0].fonte = 'SLACK'; }), ADESSO), 'bozza-msg_slack_c1_p1'), /mailto:/);

  // Nessuna bozza: la frase parla di Slack e Gmail, non della sola posta.
  const vuota = leggibile(V.vistaRispondere(con(d, (c) => { c.bozze = []; }), ADESSO));
  assert.match(vuota, /Nessuna risposta in sospeso\. Quando qualcuno aspetta una tua risposta su Slack o in Gmail, la bozza compare qui\./);

  // Con lo stato d'esempio di sempre: la riga fissa di prima, «Risponde a», la posta su tutte, nessuna etichetta.
  const esempio = V.vistaRispondere(tutto(), ADESSO);
  assert.doesNotMatch(esempio, /etichetta-canale|class="estratto"|Apri il messaggio|Torna alla bozza proposta|target=/);
  assert.equal(conta(esempio, 'href="mailto:'), 4);
  assert.equal(conta(esempio, '<textarea class="bozza-testo" id="testo-'), conta(esempio, 'spellcheck="true" lang="en">'));
  // Una bozza con la fonte arriva anche lì, se il server la manda: conta la bozza, non la modalità.
  assert.match(V.vistaRispondere({ ...tutto(), bozze: d.bozze }, ADESSO), /etichetta-canale">Slack</);
});

test('una bozza superata va fra le chiuse con «non aspetta più»; se ci stavi scrivendo resta aperta con il tuo testo', () => {
  const css = leggi('../pannello/pubblico/stile.css');
  const d = vero();
  const html = V.vistaRispondere(d, ADESSO);
  assert.ok(html.includes('<details class="ripiegate" data-k="chiuse"><summary>Chiuse oggi <span class="conta num">1</span></summary>'));
  assert.ok(html.includes('<li class="chiusa" data-k="msg_slack_c3_p4"><span class="pillola pillola-spenta">non aspetta più</span>'));
  assert.match(leggibile(html), /Chiuse oggi 1 non aspetta più Paolo Riva #initech-demo/);
  assert.doesNotMatch(html, /id="bozza-msg_slack_c3_p4"|data-id="msg_slack_c3_p4"/);
  assert.ok(html.indexOf('<details class="ripiegate"') > html.lastIndexOf('<textarea'));
  assert.equal(V.contatori(d, ADESSO).rispondere, 3);
  // La colonna dell'etichetta è larga abbastanza per «non aspetta più».
  assert.match(css, /\.chiusa\s*\{[^}]*grid-template-columns:\s*124px /);

  // Insieme a inviate e scartate; senza superate il titolo resta quello di sempre.
  const miste = con(d, (c) => { c.bozze[0].stato = 'inviata'; c.bozze[1].stato = 'scartata'; });
  const tm = leggibile(V.vistaRispondere(miste, ADESSO));
  assert.match(tm, /1 bozza pronta/);
  assert.match(tm, /Chiuse oggi 3 inviata da te Mario Rossi #acme-pilot .* scartata Tom Baker messaggio diretto .* non aspetta più Paolo Riva #initech-demo/);
  miste.bozze.pop();
  assert.match(leggibile(V.vistaRispondere(miste, ADESSO)), /Inviate e scartate oggi 2/);
  assert.match(leggibile(V.vistaRispondere(tutto(), ADESSO)), /Inviate e scartate oggi 2/);

  // Quello che la persona sta scrivendo non si perde: la scheda resta aperta finché non la lascia lei.
  const scritto = 'Ciao Paolo, scusa il ritardo:\nalle 11 & poi <ci> sentiamo.';
  const aperta = V.vistaRispondere(d, ADESSO, { testi: { msg_slack_c3_p4: scritto } });
  const scheda = articolo(aperta, 'bozza-msg_slack_c3_p4');
  assert.ok(scheda.includes('>\nCiao Paolo, scusa il ritardo:\nalle 11 &amp; poi &lt;ci&gt; sentiamo.</textarea>'));
  assert.ok(scheda.includes('<p class="bozza-superata" data-k="superata"><span class="pillola pillola-spenta">non aspetta più</span>'));
  assert.deepEqual([...scheda.matchAll(/data-azione="([^"]+)"/g)].map((m) => m[1]), ['bozza-copia', 'bozza-lascia']);
  assert.match(leggibile(scheda), /Copia Apri il messaggio Lascia perdere ?$/);
  assert.equal(conta(aperta, '<textarea'), 4);
  assert.match(leggibile(aperta), /3 bozze pronte/);
  assert.doesNotMatch(aperta, /<details class="ripiegate"/);
  // Nasce aperta, come ogni bozza in cui la persona sta scrivendo: il suo testo si deve vedere.
  assert.ok(scheda.startsWith('<article class="scheda bozza" id="bozza-msg_slack_c3_p4" data-k="msg_slack_c3_p4"><details class="bozza-apri" data-k="apri" open>'));
  assert.equal(V.testoBozza(d.bozze[3], { testi: { msg_slack_c3_p4: scritto } }), scritto);
  // Un testo scritto in un'altra bozza non la riapre.
  assert.doesNotMatch(V.vistaRispondere(d, ADESSO, { testi: { msg_slack_c1_p1: 'x' } }), /id="bozza-msg_slack_c3_p4"/);
});

test('Task in modalità vero: lo stato scritto dal task manager e la fase bene in vista, PR colorate, sessioni al lavoro, collegamento', () => {
  const css = leggi('../pannello/pubblico/stile.css');
  const d = vero();
  const es = (dati, codice) => dati.task.find((x) => x.codice === codice);
  const chiuso = V.vistaTask(d, ADESSO);
  const t = leggibile(chiuso);
  // Un elenco lungo: la riga di sintesi in cima dice quanti sono in ogni stato, anche per i gruppi più in basso.
  assert.match(t, /^ Task 24 aperti su 27 · 2 scaduti 4 aspettano te 7 in corso 5 in attesa di altri 8 da fare 3 fatti Aspettano te 4 /);
  assert.equal(conta(chiuso, 'class="task-riga"'), 27);
  assert.deepEqual([...chiuso.matchAll(/<details class="gruppo gruppo-([a-z]+)" data-k="[a-z]+"( open)?>/g)].map((m) => [m[1], Boolean(m[2])]),
    [['aspetta', true], ['incorso', true], ['attesa', true], ['dafare', true], ['fatto', false]]);
  // Tutti i task vengono dal task manager: niente filtro, e «Task manager» non si ripete su ogni riga.
  assert.doesNotMatch(chiuso, /data-azione="task-filtro"|class="filtri"|etichetta-fonte/);
  assert.doesNotMatch(t, /Task manager|Da SBK|Da Jarvis/);

  // Nella riga: codice, stato com'è nel task manager, fase, le PR colorate come i loro controlli, la persona; a destra la scadenza.
  assert.match(t, /Approvare il preventivo del pilot Acme Ti hanno chiesto di approvare il preventivo\. ES-15 Stage review #14 , controlli rossi Mario Rossi scade domani Rivedere/);
  assert.match(t, /Mostrare il calendario nel pannello ES-18 Doing sviluppo #21 , controlli in corso #22 , nessun controllo tra 8 giorni Portare/);
  assert.match(t, /Avere i dati di prova da Initech ES-21 Waiting sviluppo Paolo Riva scaduto ieri Parere/);
  assert.match(t, /Scrivere la guida per chi arriva nel gruppo ES-20 To do Lucia Bianchi Preparare/);
  assert.ok(chiuso.includes('<span class="task-meta"><span class="task-codice num">ES-15</span><span class="etichetta etichetta-stato">Stage</span>' +
    '<span class="etichetta etichetta-contorno">review</span>' +
    '<span class="pillola pillola-rossa pr-mini num">#14<span class="solo-lettori">, controlli rossi</span></span>' +
    '<span class="task-persona">Mario Rossi</span></span></span>' +
    '<span class="task-scadenza vicina" title="venerdì 13 marzo 2026">scade domani</span>'));
  // Lo stato del task manager c'è su ogni riga (è quello che la persona riconosce), la fase solo dove c'è.
  assert.equal(conta(chiuso, 'class="etichetta etichetta-stato"'), 27);
  for (const stato of ['Doing', 'Waiting', 'Stage', 'Prod', 'To do', 'Rilasciato']) {
    const quanti = d.task.filter((x) => x.statoFonte === stato).length;
    assert.ok(quanti > 0, stato);
    assert.equal(conta(chiuso, `<span class="etichetta etichetta-stato">${stato}</span>`), quanti, stato);
  }
  assert.equal(conta(chiuso, 'class="etichetta etichetta-contorno"'), d.task.filter((x) => x.fase).length, 'la fase solo dove c\'è');
  assert.match(css, /\.etichetta-stato\s*\{[^}]*color:\s*var\(--testo\);[^}]*font-weight:\s*600;/);
  for (const [classe, quante] of [['verde', 4], ['rossa', 1], ['ambra', 1], ['spenta', 1]]) {
    assert.equal(conta(chiuso, `<span class="pillola pillola-${classe} pr-mini num">#`), quante, classe);
  }
  // Il nome della persona è un pezzo solo che non si spezza, e davanti non ha separatori: una riga non comincia mai con un puntino.
  assert.match(css, /\.task-persona\s*\{[^}]*white-space:\s*nowrap;/);
  assert.doesNotMatch(css, /\.task-persona::before|\.task-scadenza::before/);
  assert.doesNotMatch(chiuso, /class="task-meta">\s*·|<span class="task-persona">\s*·/);

  // La mossa: se è una frase sta sotto il titolo; se dice solo la scadenza la porta l'etichetta a destra, in colore.
  assert.equal(conta(chiuso, 'class="task-mossa"'), 2);
  assert.ok(chiuso.includes('<span class="task-titolo">Scegliere il fornitore per le notifiche</span><span class="task-mossa">'));
  assert.ok(chiuso.includes('<span class="task-scadenza scaduta" title="Scaduto da 2 giorni. martedì 10 marzo 2026">scaduto da 2 giorni</span>'));
  assert.ok(chiuso.includes('<span class="task-scadenza vicina" title="Scade oggi. giovedì 12 marzo 2026">scade oggi</span>'));
  assert.equal(conta(chiuso, 'class="task-scadenza scaduta"'), 2);
  assert.equal(conta(chiuso, 'class="task-scadenza vicina"'), 3);
  // La riga è un pulsante: dentro non ci sono collegamenti (e chiusa non mostra il resto).
  assert.doesNotMatch(chiuso, /<a\s/);
  assert.doesNotMatch(t, /Al lavoro|Apri nel task manager|Scopo/);

  // Aperto: le PR si aprono su GitHub, chi ci lavora, la scadenza per intero, il collegamento al task manager.
  const aperto = V.vistaTask(d, ADESSO, { aperti: ['man_ES-18', 'man_ES-14'] });
  const ta = leggibile(aperto);
  assert.match(ta, /A che punto è PR aperta in bozza, i controlli stanno girando\. · aggiornato 8 min fa PR #21 , controlli in corso #22 , nessun controllo Al lavoro es18-calendario, es18-prove Scadenza venerdì 20 marzo 2026 Fatto Apri nel task manager/);
  assert.ok(aperto.includes('<div><dt>PR</dt><dd class="task-pr"><a class="pillola pillola-ambra pr-mini num esterno" ' +
    'href="https://github.com/esempio/app/pull/21" target="_blank" rel="noopener noreferrer">#21<span class="solo-lettori">, controlli in corso</span></a>' +
    '<a class="pillola pillola-spenta pr-mini num esterno" href="https://github.com/esempio/app/pull/22" target="_blank" rel="noopener noreferrer">#22'));
  assert.ok(aperto.includes('<div><dt>Al lavoro</dt><dd>es18-calendario, es18-prove</dd></div>'));
  assert.match(aperto, /<a class="bottone esterno" data-k="manager" href="https:\/\/tasks\.esempio\.example\/ES-18" target="_blank" rel="noopener noreferrer"><svg[^>]*>.*?<\/svg><span>Apri nel task manager<\/span><\/a>/);
  assert.equal(conta(ta, 'Apri nel task manager'), 2);
  // Un task senza PR e senza sessioni non ha quelle due righe.
  const listino = /<li class="task[^"]*" id="task-man_ES-14"[\s\S]*?<\/li>/.exec(aperto)[0];
  assert.doesNotMatch(listino, /<dt>PR<\/dt>|<dt>Al lavoro<\/dt>|pr-mini/);
  assert.match(leggibile(listino), /A che punto è Non ancora iniziato Scadenza martedì 31 marzo 2026 Fatto Apri nel task manager ?$/);
  // In nessun pulsante c'è un collegamento.
  for (const m of aperto.matchAll(/<button\b[\s\S]*?<\/button>/g)) assert.doesNotMatch(m[0], /<a\s|href=/);

  // Forme vicine a quelle del contratto: PR date come soli numeri, sessioni date come oggetti; quello che è vuoto non c'è.
  const larga = con(d, (c) => {
    es(c, 'ES-12').pr = [12, '13', null, { numero: '' }, {}];
    es(c, 'ES-12').sessioni = [{ nome: 'es12-demo-initech', repo: 'esempio/app' }, '  ', null, 'es12-prove'];
    es(c, 'ES-18').statoFonte = '  ';
    es(c, 'ES-18').fase = null;
  });
  const tl = leggibile(V.vistaTask(larga, ADESSO, { aperti: ['man_ES-12'] }));
  assert.match(tl, /ES-12 Doing sviluppo #12 , nessun controllo #13 , nessun controllo Paolo Riva tra 5 giorni/);
  assert.match(tl, /PR #12 , nessun controllo #13 , nessun controllo Al lavoro es12-demo-initech, es12-prove/);
  assert.match(tl, /Mostrare il calendario nel pannello ES-18 #21/);

  // Un task che non viene dal task manager, senza SBK, è di Jarvis. Ora le fonti sono due: torna il filtro (che non
  // nomina SBK) e ogni riga dice la sua fonte.
  const suoi = con(d, (c) => { Object.assign(es(c, 'ES-14'), { fonte: 'sbk', tipo: 'altro', tipoEtichetta: 'Altro', perche: 'Scadenza vicina.' }); });
  const hs = V.vistaTask(suoi, ADESSO, { aperti: ['man_ES-14'] });
  assert.ok(hs.includes('<span class="etichetta">Altro</span><span class="etichetta etichetta-fonte fonte-sbk">Jarvis SBK</span>'));
  assert.equal(conta(hs, '<span class="etichetta etichetta-fonte fonte-manager">Task manager</span>'), 26);
  assert.match(leggibile(hs), /Tutti 27 Da Jarvis SBK 1 Dal task manager 26/);
  assert.match(leggibile(hs), /A che punto è Non ancora iniziato Perché Scadenza vicina\./);
  assert.equal(conta(V.vistaTask(suoi, ADESSO, { filtro: 'sbk' }), 'class="task-riga"'), 1);
  assert.equal(conta(V.vistaTask(d, ADESSO, { filtro: 'sbk' }), 'class="task-riga"'), 27, 'un filtro che non c\'è vale «Tutti»');

  // Con lo stato d'esempio lo stato del task manager e la fase non arrivano: quelle etichette non ci sono.
  const esempio = V.vistaTask(tutto(), ADESSO, { aperti: tutto().task.map((x) => x.id) });
  assert.doesNotMatch(esempio, /pr-mini|etichetta-contorno|etichetta-stato|Al lavoro|Apri nel task manager|target=|Da Jarvis/);
  assert.match(leggibile(esempio), /Da SBK 8/);
});

test('Persone in modalità vero: la scheda provvisoria, con ruolo, note e fonti', () => {
  const css = leggi('../pannello/pubblico/stile.css');
  const d = vero();
  const persona = personaProvvisoria(d);
  const collegati = { bozze: ['msg_gmail_18c1', 'msg_slack_c1_p1'], task: [], riunioni: ['cal_7001'] };
  const html = V.vistaPersone(d, ADESSO, { scheda: { stato: 'ok', nome: 'giulia conti', persona, collegati } });
  const t = leggibile(html);
  assert.ok(html.includes('<h2>Giulia Conti <span class="etichetta etichetta-provvisoria">provvisoria, senza SBK</span></h2>'));
  assert.match(t, /Giulia Conti provvisoria, senza SBK Globex · Responsabile finanza giulia\.conti@globex\.example Ultimo contatto: ieri \(mercoledì 11 marzo 2026\)/);
  assert.ok(html.includes('<section class="blocco" data-k="note"><h3 class="titolo-sezione">Note</h3><p class="note-testo">' +
    'Segue per Globex la bozza di accordo.\nScrive quasi sempre per email, risponde entro la giornata.</p></section>'));
  assert.match(css, /\.note-testo\s*\{[^}]*white-space:\s*pre-line;/);
  assert.ok(html.includes('<section class="blocco" data-k="fonti"><h3 class="titolo-sezione">Fonti</h3><ul class="fonti" aria-label="Fonti">' +
    '<li>gmail · 11 mar 2026 · Bozza di accordo, versione 3</li><li>calendario · 12 mar 2026 · Punto settimanale con Globex</li></ul></section>'));
  assert.doesNotMatch(t, /non ha ancora una storia|punteggio su 100|Alias|Ruoli nel tempo/);
  // I collegati: una bozza di Slack non ha oggetto, si dice dove è arrivato il messaggio.
  assert.match(t, /Collegati Bozza Re: Bozza di accordo, versione 3 Bozza #acme-pilot Riunione Punto settimanale con Globex tra 12 minuti/);
  const ordine = ['data-k="ultimo"', 'data-k="note"', 'data-k="fonti"', 'data-k="collegati"'].map((s) => html.indexOf(s));
  assert.ok(ordine.every((p) => p >= 0));
  assert.deepEqual([...ordine].sort((a, b) => a - b), ordine);
  assert.match(html, /<a class="persona-riga" href="#persone\/Giulia%20Conti" aria-current="true">/);
  assert.match(leggibile(V.vistaPersone(d, ADESSO)), /Invio apre la scheda già preparata dal cervello/);

  // Senza note, ruolo e fonti quei pezzi non ci sono; `provvisoria` vale solo se è proprio true.
  const nuda = V.schedaPersona({ nome: 'Lucia Bianchi', provvisoria: 'forse', conteggi: [], alias: [], storia: null }, null, d, ADESSO);
  assert.doesNotMatch(nuda, /etichetta-provvisoria|data-k="note"|data-k="fonti"|senza-storia/);
  assert.match(nuda, /<h2>Lucia Bianchi<\/h2>/);

  // Una scheda provvisoria arrivata con lo stato d'esempio: l'etichetta c'è e non si dice che «SBK non ha una storia».
  const mista = V.schedaPersona(persona, null, tutto(), ADESSO);
  assert.match(mista, /etichetta-provvisoria/);
  assert.doesNotMatch(mista, /senza-storia/);
  // Una scheda di SBK resta com'era: nessuna etichetta, nessun blocco nuovo.
  const diSbk = V.schedaPersona(PERSONA_MARIO, COLLEGATI_MARIO, tutto(), ADESSO);
  assert.doesNotMatch(diSbk, /etichetta-provvisoria|data-k="note"|data-k="fonti"/);
  assert.match(leggibile(V.schedaPersona({ nome: 'Chiara Fontana', conteggi: [], alias: [], storia: null }, null, tutto(), ADESSO)),
    /SBK non ha ancora una storia per questa persona\./);
});

test('Persone: se la scheda non c\'è, in modalità vero si legge la frase scritta dal server', () => {
  const d = vero();
  const frase = 'Non ho ancora una scheda di «Lucia Bianchi». Chiedila in chat: chi è Lucia Bianchi';
  const html = V.vistaPersone(d, ADESSO, { scheda: { stato: 'non-trovata', nome: 'Lucia Bianchi', errore: frase } });
  assert.ok(html.includes(`<div class="vuoto" data-k="non-trovata"><p class="vuoto-titolo">${frase}</p></div>`));
  assert.doesNotMatch(leggibile(html), /SBK non conosce|Controlla come è scritto/);

  // Il server non ha scritto niente: una frase della pagina, che non nomina SBK e dice come chiederla.
  const muta = leggibile(V.vistaPersone(d, ADESSO, { scheda: { stato: 'non-trovata', nome: 'Lucia Bianchi', errore: '' } }));
  assert.match(muta, /Non c'è ancora una scheda per «Lucia Bianchi»\. Per farla preparare scrivi in chat: chi è Lucia Bianchi/);
  assert.doesNotMatch(muta, /SBK/);
  assert.match(leggibile(V.vistaPersone(d, ADESSO, { scheda: { stato: 'non-trovata', nome: 'Lucia Bianchi' } })), /Non c'è ancora una scheda/);

  // Una frase ostile resta un testo.
  const ostile = V.vistaPersone(d, ADESSO, { scheda: { stato: 'non-trovata', nome: 'x', errore: '<script>alert(1)</script>" onclick="x' } });
  assert.ok(ostile.includes('<p class="vuoto-titolo">&lt;script&gt;alert(1)&lt;/script&gt;&quot; onclick=&quot;x</p>'));
  controllaSicuro(ostile, 'non-trovata');

  // In modalità esempio (e con il server di prima) resta la frase di sempre, anche se il server ne manda una.
  const diPrima = 'SBK non conosce nessuno che si chiami «Ugo Neri».';
  for (const stato of [tutto(), { ...tutto(), modo: 'esempio', sbk: { tipo: 'comando', finto: true, ok: true } }]) {
    const te = leggibile(V.vistaPersone(stato, ADESSO, { scheda: { stato: 'non-trovata', nome: 'Ugo Neri', errore: diPrima } }));
    assert.match(te, /SBK non conosce «Ugo Neri»\. Controlla come è scritto il nome, oppure prova con il suo indirizzo email\./);
    assert.doesNotMatch(te, /nessuno che si chiami/);
  }

  // Gli altri stati: il 503 con SBK collegato resta com'è; senza SBK non si dà la colpa a SBK.
  const guasto = { scheda: { stato: 'sbk', nome: 'Mario Rossi', errore: 'I dati sono occupati da un altro processo.' } };
  assert.match(leggibile(V.vistaPersone(tutto(), ADESSO, guasto)), /SBK non risponde in questo momento\. La scheda di «Mario Rossi» non si può leggere adesso\. I dati sono occupati/);
  const tv = leggibile(V.vistaPersone(d, ADESSO, guasto));
  assert.match(tv, /La scheda non si può leggere in questo momento\. La scheda di «Mario Rossi» non si può leggere adesso\. I dati sono occupati/);
  assert.match(V.vistaPersone(d, ADESSO, guasto), /data-azione="persona-riprova" data-id="Mario Rossi"/);
  assert.match(leggibile(V.vistaPersone(d, ADESSO, { scheda: { stato: 'carica', nome: 'Paolo Riva' } })), /Cerco la scheda di Paolo Riva…/);
});

test('senza SBK collegato nessuna frase della pagina dice che SBK risponde o che i dati vengono da SBK', () => {
  const d = vero();
  assert.equal(V.senzaSbk(d), true);
  const pagine = pagineVere(d);
  assert.ok(Object.keys(pagine).length >= 25);
  for (const [nome, html] of Object.entries(pagine)) {
    // Restano il nome del prodotto («Jarvis SBK»), l'etichetta che dice proprio che SBK non c'è e, nel riquadro
    // delle fonti, la riga che lo elenca fra quelle da collegare.
    const t = leggibile(html.replace(/<section class="fonti-riquadro"[\s\S]*?<\/section>/, '')).replaceAll('Jarvis SBK', 'Jarvis').replaceAll('senza SBK', '');
    assert.doesNotMatch(t, /SBK/i, `${nome}: ${(/.{0,60}SBK.{0,40}/i.exec(t) || [''])[0]}`);
    assert.doesNotMatch(t, /memoria/i, `${nome}: ${(/.{0,60}memoria.{0,40}/i.exec(t) || [''])[0]}`);
    assert.ok(html.length > 60, nome);
  }
  // Le frasi che prendono il posto di quelle su SBK.
  assert.match(leggibile(pagine.scrivo), /Torna alla bozza proposta/);
  assert.match(leggibile(pagine.cerca), /Nessuna fra le persone già note\. Premi Invio per cercare la sua scheda\./);
  assert.match(leggibile(pagine.nessuna), /Le schede le prepara il cervello dalle tue fonti\./);
  assert.match(leggibile(pagine.senzaTask), /I task arrivano dal task manager: li legge il cervello insieme alle altre fonti\./);
  assert.match(leggibile(pagine.chatVuota), /Scrivi qui sotto\. Gli ordini li prende il cervello, che ti dice da dove viene ogni risposta\./);
  assert.match(leggibile(pagine.spento), /cervello spento · le fonti non si rileggono/);
  assert.match(leggibile(pagine.guasta), /le fonti non si leggono pr: gh non risponde/);
  assert.doesNotMatch(leggibile(pagine.guasta), /non risponde: /);
  // Sotto la chat, con i dati veri, non si fanno esempi con nomi inventati: si dice solo come si scrive il comando.
  assert.equal(V.aiutoChat(d), 'Scrivi un ordine per il cervello, oppure: chi è + nome · chi sa cosa su + argomento · giro');
  assert.equal(V.aiutoChat({ modo: 'vero', sbk: { tipo: 'comando', finto: false, ok: true } }), 'Chiedi alla memoria, oppure: chi è + nome · chi sa cosa su + argomento · bozza per + nome · giro');
  for (const veri of [d, { modo: 'vero' }, { modo: 'vero', sbk: { tipo: 'comando' } }, { modo: 'esempio', sbk: { tipo: 'nessuno' } }]) {
    assert.doesNotMatch(V.aiutoChat(veri), /Mario|Rossi|Lucia|Bianchi/, JSON.stringify(veri).slice(0, 60));
  }
  for (const [nome, html] of Object.entries(pagine)) {
    // (nelle pagine della scheda che manca il nome dopo «chi è» è quello che la persona ha cercato)
    if (!/^(scheda|persone|cerca|nonTrovata)/.test(nome)) assert.doesNotMatch(leggibile(html), /chi è (Mario Rossi|Lucia Bianchi)/, nome);
  }

  // senzaSbk: lo dice `sbk.tipo`; in modalità vero vale anche se il server non lo scrive, salvo che SBK sia collegato.
  assert.equal(V.senzaSbk({ sbk: { tipo: 'nessuno' } }), true);
  assert.equal(V.senzaSbk({ modo: 'vero' }), true);
  assert.equal(V.senzaSbk({ modo: 'vero', sbk: { tipo: 'comando', finto: false, ok: true } }), false);
  for (const collegato of [tutto(), { ...tutto(), modo: 'esempio', sbk: { tipo: 'comando', finto: true, ok: true } }, {}, null, undefined]) {
    assert.equal(V.senzaSbk(collegato), false);
  }
  // Con SBK collegato le frasi di sempre restano (e la riga d'aiuto è quella scritta in index.html).
  const e = tutto();
  assert.match(leggibile(V.vistaPersone(e, ADESSO)), /Invio chiede la scheda a SBK .* La scheda arriva da SBK/);
  assert.match(leggibile(V.vistaChat({ ...e, chat: [] }, ADESSO)), /Jarvis SBK risponde dalla memoria di SBK/);
  assert.match(leggibile(V.barra({ ...e, cervello: { acceso: false, dal: null, inCoda: 0 } }, ADESSO)), /cervello spento · la chat interroga la memoria/);
  assert.equal(V.aiutoChat(e), 'Chiedi alla memoria, oppure: chi è Mario Rossi · chi sa cosa su Globex · bozza per Lucia Bianchi · giro');
  assert.equal(V.aiutoChat(null), V.aiutoChat(e));
});

// Nella prova «mirata» sullo stato vero restano buone anche le chiavi che decidono la forma dei pezzi nuovi:
// la modalità, il tipo di SBK, l'esito di una fonte, i controlli e la revisione di una PR, da dove arriva un
// messaggio e i codici che legano una PR al suo task (con o senza collegamento).
function tieniLaFormaVera(chiave, valore, genitore) {
  if (['modo', 'esito', 'controlli', 'revisione', 'codice', 'task'].includes(chiave)) return true;
  if (chiave === 'fonte') return ['sbk', 'manager', 'slack', 'gmail', 'calendario'].includes(valore);
  if (chiave === 'tipo' && genitore && 'finto' in genitore) return true;
  return tieniLaForma(chiave, valore, genitore);
}

test('dati ostili ovunque nello stato vero: niente esce come tag o attributo, e nessun collegamento verso fuori', () => {
  // Avvelenato tutto (anche la modalità, gli stati e gli id), e poi tutto tranne le chiavi di forma.
  for (const tieni of [() => false, tieniLaFormaVera]) {
    const dati = avvelena(vero(), ciclo(OSTILI), tieni);
    const persona = avvelena(personaProvvisoria(vero()), ciclo(OSTILI), (chiave) => chiave === 'provvisoria');
    const ui = uiOstile(dati, persona);
    const viste = tutteLeViste(dati, ADESSO, ui);
    for (const stato of ['non-trovata', 'sbk', 'errore', 'carica']) {
      viste['persone-' + stato] = V.vistaPersone(dati, ADESSO, { ...ui, scheda: { stato, nome: OSTILI[1], errore: OSTILI[0] } });
    }
    for (const [nome, html] of Object.entries(viste)) {
      controllaSicuro(html, nome);
      assert.deepEqual(esterni(html), [], nome);
      assert.ok(html.length > 100, nome);
    }
  }
});

test('dati ostili nei contenuti dello stato vero: stessi tag che con un testo qualunque, tutto protetto', () => {
  const buoni = avvelena(vero(), () => 'testo', tieniLaFormaVera);
  const ostili = avvelena(vero(), ciclo(OSTILI), tieniLaFormaVera);
  assert.equal(ostili.modo, 'vero');
  const personaBuona = { ...avvelena(personaProvvisoria(vero()), () => 'testo'), provvisoria: true };
  const personaOstile = { ...avvelena(personaProvvisoria(vero()), ciclo(OSTILI)), provvisoria: true };
  const uiBuona = uiOstile(buoni, personaBuona);
  const uiCattiva = uiOstile(ostili, personaOstile);
  const protetti = OSTILI.map(V.esc);

  const visteBuone = tutteLeViste(buoni, ADESSO, uiBuona);
  const visteOstili = tutteLeViste(ostili, ADESSO, uiCattiva);
  for (const nome of Object.keys(visteOstili)) {
    const html = visteOstili[nome];
    controllaSicuro(html, nome);
    assert.ok(protetti.some((p) => html.includes(p)), `${nome}: il dato ostile non è arrivato nella pagina`);
    for (const grezzo of OSTILI.filter((o) => V.esc(o) !== o)) {
      assert.ok(!html.includes(grezzo), `${nome}: dato non protetto ${grezzo}`);
    }
  }
  for (const nome of ['oggi', 'task', 'chat', 'barra']) {
    assert.deepEqual(nomiDeiTag(visteOstili[nome]), nomiDeiTag(visteBuone[nome]), nome);
  }
  // I pezzi nuovi ci sono tutti, con dentro i dati ostili e niente di più.
  assert.equal(conta(visteOstili.barra, '<li class="fonte fonte-'), 10);
  assert.equal(conta(visteOstili.barra, 'class="fonte-come"'), 5, 'come ci si collega: solo per le cinque fonti non collegate');
  assert.equal(conta(visteOstili.barra, 'class="modo modo-vero"'), 1);
  assert.equal(conta(visteOstili.oggi, '<li class="pr" '), 3);
  assert.equal(conta(visteOstili.oggi, 'class="partecipante-note"'), 1);
  assert.equal(conta(visteOstili.oggi, '<section class="adesso '), 1);
  assert.equal(conta(visteOstili.oggi, '<a class="adesso-link'), 5);
  assert.equal(conta(visteOstili.task, 'class="task-riga"'), 27);
  assert.equal(conta(visteOstili.task, '<details class="gruppo '), 5);
  assert.equal(conta(visteOstili.task, 'class="task-mossa"'), 4);
  assert.equal(conta(visteOstili.task, 'class="etichetta etichetta-stato"'), 27);
  assert.equal(conta(visteOstili.task, '<dt>Al lavoro</dt>'), 3);
  const aperte = ostili.bozze.filter((b) => b.stato === 'pronta' || (b.stato === 'superata' && typeof uiCattiva.testi[b.id] === 'string')).length;
  assert.ok(aperte >= 3);
  assert.equal(conta(visteOstili.rispondere, '<textarea'), aperte);
  assert.equal(conta(visteOstili.rispondere, '</textarea>'), aperte);
  assert.equal(conta(visteOstili.rispondere, '<article class="scheda bozza"'), aperte);
  assert.equal(conta(visteOstili.rispondere, 'class="estratto"'), aperte);
  assert.match(visteOstili.persone, /etichetta-provvisoria/);
  assert.equal(conta(visteOstili.persone, 'data-k="note"'), 1);
});

test('dati ostili nei campi nuovi della modalità vero, uno per uno: sempre protetti, e i collegamenti buoni restano', () => {
  const script = '<script>alert(1)</script>';
  const img = '"><img src=x onerror=alert(1)>';
  const attr = '" onclick="alert(1)" style="x';
  const pScript = '&lt;script&gt;alert(1)&lt;/script&gt;';
  const pImg = '&quot;&gt;&lt;img src=x onerror=alert(1)&gt;';
  const pAttr = '&quot; onclick=&quot;alert(1)&quot; style=&quot;x';
  const d = vero();
  d.collegamenti.voci[0].nome = script;
  d.collegamenti.voci[1] = { id: img, nome: img, stato: attr, letta: script, dettaglio: script, come: attr };
  Object.assign(d.collegamenti.voci[5], { dettaglio: attr, come: script });
  d.collegamenti.controllato = script;
  Object.assign(d.pr[0], { numero: img, titolo: script, repo: attr, revisione: script, task: img, controlli: attr, aggiornata: script });
  d.pr[1].bozza = script;
  d.riunioni[0].brief.partecipanti[0].note = `${script}\n${img}`;
  d.riunioni[0].brief.provvisorio = attr;
  Object.assign(d.bozze[0], { dove: script, estratto: `</p></div></article>${script}`, ricevuto: img });
  Object.assign(d.bozze[1], { fonte: img, dove: attr, ricevuta: script });
  d.bozze[3].dove = img;
  Object.assign(d.task[0], { statoFonte: script, fase: img, sessioni: [script, { nome: img }, attr] });
  d.task[0].pr[0] = { numero: img, link: d.task[0].pr[0].link, controlli: attr };
  d.task[1].pr = [script];
  const persona = { ...personaProvvisoria(d), ruolo: img, note: `${script}\n${attr}`, provvisoria: true };
  persona.fonti = [{ tipo: img, data: script, titolo: attr }];
  const ui = { scheda: { stato: 'ok', nome: 'Giulia Conti', persona, collegati: { bozze: ['msg_slack_d2_p2'], task: [], riunioni: [] } } };

  const viste = tutteLeViste(d, ADESSO, ui);
  viste.nonTrovata = V.vistaPersone(d, ADESSO, { scheda: { stato: 'non-trovata', nome: img, errore: `${script}${attr}` } });
  for (const [nome, html] of Object.entries(viste)) {
    controllaSicuro(html, nome, { esterni: true });
    for (const grezzo of [script, img, attr]) assert.ok(!html.includes(grezzo), `${nome}: dato non protetto ${grezzo}`);
  }

  // Barra, riquadro delle fonti: nome, dettaglio, «come», id, e uno stato mai visto (vale «in attesa», e il suo
  // testo non diventa una classe); una data che non è una data non si mostra.
  assert.ok(viste.barra.includes(`<span class="fonte-nome">${pScript}</span><span class="fonte-quando num"><span class="solo-lettori">collegata, letta </span>4 min fa</span>`));
  // l'id ostile finisce anche nel collegamento alla scheda guidata: codificato, resta dentro #fonti/
  assert.ok(viste.barra.includes(`<li class="fonte fonte-in-attesa" data-k="${pImg}" title="${pImg}: in attesa · ${pScript} · ${pAttr}">` +
    '<a class="fonte-link" href="#fonti/%22%3E%3Cimg%20src%3Dx%20onerror%3Dalert(1)%3E">' +
    `<span class="fonte-riga"><span class="pallino pallino-in-attesa" aria-hidden="true"></span><span class="fonte-nome">${pImg}</span></span>` +
    `<span class="fonte-dettaglio"><strong class="fonte-parola">in attesa</strong> · ${pScript}</span><span class="fonte-come">${pAttr}</span></a></li>`));
  assert.ok(viste.barra.includes(`<strong class="fonte-parola">da collegare</strong> · ${pAttr}</span><span class="fonte-come">${pScript}</span>`));
  assert.equal(conta(viste.barra, '<li class="fonte fonte-'), 10);
  assert.doesNotMatch(leggibile(viste.barra), /controllate /, 'una data che non è una data non si mostra');
  // Lo stesso con il server di prima, che manda solo l'ultima lettura: un esito mai visto vale «da collegare».
  const diPrima = V.barra(con(vero(), (c) => {
    delete c.collegamenti;
    c.fonti.voci[0].nome = script;
    c.fonti.voci[1] = { nome: img, esito: attr, dettaglio: script };
    c.fonti.voci[3].dettaglio = attr;
    c.fonti.aggiornato = script;
  }), ADESSO, 'oggi');
  controllaSicuro(diPrima, 'barra con il server di prima');
  for (const grezzo of [script, img, attr]) assert.ok(!diPrima.includes(grezzo), `barra con il server di prima: dato non protetto ${grezzo}`);
  assert.ok(diPrima.includes(`<span class="fonte-nome">${pScript}</span><span class="fonte-quando">collegata</span></span></li>`));
  assert.ok(diPrima.includes(`<li class="fonte fonte-da-collegare" data-k="${pImg}" title="${pImg}: da collegare · ${pScript}">`));
  assert.ok(diPrima.includes(`<strong class="fonte-parola">errore</strong> · ${pAttr}</span></li>`));
  assert.doesNotMatch(leggibile(diPrima), /controllate /);

  // Oggi: la PR ostile resta una riga sola, con il suo collegamento buono a GitHub e nessun colore inventato.
  assert.ok(viste.oggi.includes(`<li class="pr" data-k="${pAttr}#${pImg}"><span class="pr-numero num">#${pImg}</span>` +
    `<div class="pr-corpo"><span class="pr-titolo">${pScript}</span><span class="pr-meta"><span class="pr-repo">${pAttr}</span>` +
    `<span class="etichetta">${pScript}</span><span class="etichetta fonte-manager">${pImg}</span></span></div>` +
    '<div class="pr-lato"><span class="pillola pillola-spenta">nessun controllo</span>' +
    '<a class="collegamento esterno" href="https://github.com/esempio/app/pull/12" target="_blank" rel="noopener noreferrer">'));
  assert.equal(conta(viste.oggi, '<li class="pr" '), 3);
  assert.equal(conta(viste.oggi, '<span class="etichetta">bozza</span>'), 1, 'solo la PR che è davvero una bozza');
  assert.ok(viste.oggi.includes(`<p class="note-testo">${pScript}\n${pImg}</p>`));
  assert.doesNotMatch(viste.oggi, /etichetta-provvisoria/);

  // Da rispondere: dove, estratto e fonte mai vista.
  assert.ok(viste.rispondere.includes(`<span class="bozza-ricevuta"><strong>${pScript}</strong></span>`));
  assert.ok(viste.rispondere.includes(`<p class="estratto-testo">&lt;/p&gt;&lt;/div&gt;&lt;/article&gt;${pScript}</p></div>`));
  assert.ok(viste.rispondere.includes(`<span class="etichetta etichetta-canale">${pImg}</span>`));
  assert.ok(viste.rispondere.includes(`<span class="bozza-ricevuta"><strong>${pAttr}</strong></span>`));
  assert.ok(viste.rispondere.includes(`<span class="discreto">${pImg}</span>`));
  assert.equal(conta(viste.rispondere, '<article class="scheda bozza"'), 3);
  assert.equal(conta(viste.rispondere, '</article>'), 3);
  assert.equal(conta(viste.rispondere, '<textarea'), 3);

  // Task: stato, fase, sessioni e numeri delle PR.
  assert.ok(viste.task.includes(`<span class="etichetta etichetta-stato">${pScript}</span><span class="etichetta etichetta-contorno">${pImg}</span>` +
    `<span class="pillola pillola-spenta pr-mini num">#${pImg}<span class="solo-lettori">, nessun controllo</span></span>`));
  assert.ok(viste.task.includes(`<dd class="task-pr"><a class="pillola pillola-spenta pr-mini num esterno" href="https://github.com/esempio/app/pull/14" ` +
    `target="_blank" rel="noopener noreferrer">#${pImg}`));
  assert.ok(viste.task.includes(`<div><dt>Al lavoro</dt><dd>${pScript}, ${pImg}, ${pAttr}</dd></div>`));
  assert.ok(viste.task.includes(`<dd class="task-pr"><span class="pillola pillola-spenta pr-mini num">#${pScript}`));
  assert.equal(conta(viste.task, 'class="task-riga"'), 27);
  // La mossa ostile sta sulla riga, protetta; quella di un task che non aspetta la persona non esce.
  const mosse = V.vistaTask(con(vero(), (c) => { c.task[0].mossa = script; c.task[3].mossa = `${img}${attr}`; c.task[5].mossa = attr; }), ADESSO);
  assert.ok(mosse.includes(`</svg><span>${pScript}</span></span>`) && mosse.includes(`</svg><span>${pImg}${pAttr}</span></span>`));
  assert.equal(conta(mosse, pAttr), 1);
  controllaSicuro(mosse, 'task con le mosse ostili');

  // Persone: ruolo, note, fonti, e la frase del server quando la scheda non c'è.
  assert.ok(viste.persone.includes(`<p class="sotto">Globex · ${pImg}</p>`));
  assert.ok(viste.persone.includes(`<p class="note-testo">${pScript}\n${pAttr}</p>`));
  assert.ok(viste.persone.includes(`<li>${pImg} · ${pScript} · ${pAttr}</li>`));
  assert.ok(viste.persone.includes(`<span>${pAttr}</span></a></li>`), 'la bozza collegata dice dove è arrivato il messaggio');
  assert.ok(viste.nonTrovata.includes(`<p class="vuoto-titolo">${pScript}${pAttr}</p>`));
});

test("nell'HTML generato con lo stato vero non ci sono style=, gestori on…= né javascript:, e https solo nei collegamenti", () => {
  const pagine = pagineVere();
  let fuori = 0;
  for (const [nome, html] of Object.entries(pagine)) {
    assert.doesNotMatch(html, /style\s*=/i, nome);
    assert.doesNotMatch(html, /\son[a-z]+\s*=/i, nome);
    assert.doesNotMatch(html, /onclick|onerror|onload/i, nome);
    assert.doesNotMatch(html, /javascript:/i, nome);
    assert.doesNotMatch(html, /<style|<script|<link|<iframe|<img|<form/i, nome);
    // Un indirizzo verso fuori compare solo come href di un collegamento che si apre in un'altra scheda.
    const collegamenti = html.match(/<a class="[^"]* esterno"( data-k="[a-z]+")? href="https:\/\/[^"]+" target="_blank" rel="noopener noreferrer">/g) || [];
    fuori += collegamenti.length;
    assert.equal(conta(html, 'target='), collegamenti.length, nome);
    assert.equal(conta(html, 'rel='), collegamenti.length, nome);
    assert.doesNotMatch(collegamenti.reduce((resto, c) => resto.replace(c, ''), html), /https?:|\/\//i, nome);
    controllaSicuro(html, nome, { esterni: true });
  }
  assert.ok(fuori >= 30, `pochi collegamenti verso fuori: ${fuori}`);
});

test('ogni classe usata nelle viste con lo stato vero esiste nel foglio di stile', () => {
  const css = leggi('../pannello/pubblico/stile.css');
  const pagine = Object.values(pagineVere());
  const d = vero();
  pagine.push(V.barra(con(d, (c) => { c.fonti.voci[0].esito = 'manca'; }), ADESSO, 'oggi'));
  pagine.push(V.vistaOggi(con(d, (c) => { c.pr[0].revisione = 'da rivedere'; c.pr[1].controlli = null; }), ADESSO));
  pagine.push(V.barra({ ...tutto(), modo: 'esempio' }, ADESSO, 'oggi'));
  const usate = new Set();
  for (const html of pagine) {
    for (const m of html.matchAll(/\sclass="([^"]*)"/g)) for (const c of m[1].split(/\s+/).filter(Boolean)) usate.add(c);
  }
  // Le classi nate con la modalità vero ci sono tutte, e hanno tutte una regola.
  const nuove = ['modo', 'modo-vero', 'modo-esempio', 'modo-nome', 'modo-sotto', 'esterno',
    // il riquadro delle fonti
    'fonti-riquadro', 'fonti-testa', 'fonti-titolo', 'fonti-conto', 'fonti-voci', 'fonti-piede', 'fonti-nota', 'fonte', 'fonte-riga',
    'fonte-errore', 'fonte-da-collegare', 'fonte-nome', 'fonte-quando', 'fonte-parola', 'fonte-dettaglio', 'fonte-come',
    'pallino-collegata', 'pallino-da-collegare', 'pallino-errore', 'pallino-in-attesa',
    // Oggi: la frase in cima, i blocchi che si aprono, i testi tagliati
    'adesso', 'adesso-segno', 'adesso-testo', 'adesso-frase', 'adesso-poi', 'adesso-link', 'adesso-accento', 'adesso-ambra',
    'piega', 'piega-testa', 'piega-titolo',
    'piega-nota', 'piega-corpo', 'piega-brief', 'riassunto', 'sintesi', 'nota-riga', 'taglia', 'tutto', 'tutto-apri', 'tutto-chiudi',
    'riunione-apri', 'riunione-con', 'tardi-apri', 'partecipante-note', 'note-testo', 'etichetta-provvisoria', 'etichetta-verde', 'etichetta-rossa',
    'pr', 'pr-numero', 'pr-corpo', 'pr-titolo', 'pr-meta', 'pr-repo', 'pr-quando', 'pr-task', 'pr-lato', 'pr-mini',
    'pillola-verde', 'pillola-rossa', 'pillola-ambra',
    // Task: i gruppi, la riga di sintesi, lo stato del task manager, la mossa, la scadenza
    'conti', 'conto', 'conto-cifra', 'conto-aspetta', 'gruppi', 'gruppo', 'gruppo-testa', 'gruppo-aspetta', 'pallino-attesa',
    'task-codice', 'etichetta-stato', 'etichetta-contorno', 'task-mossa', 'task-scadenza', 'scaduta', 'vicina', 'task-persona', 'task-pr',
    // Da rispondere: la scheda che si apre
    'bozza-apri', 'bozza-testa', 'bozza-anteprima', 'anteprima-cosa', 'bozza-corpo', 'etichetta-canale', 'estratto', 'estratto-testo',
    'bozza-superata'];
  for (const c of nuove) assert.ok(usate.has(c), `la classe ${c} non è più usata`);
  const mancanti = [...usate].filter((c) => !SOLO_APPIGLIO.has(c) && !new RegExp(`\\.${c}(?![A-Za-z0-9_-])`).test(css));
  assert.deepEqual(mancanti, []);
  // La vecchia pillolina dell'esempio non c'è più, né nelle viste né nel foglio di stile.
  assert.ok(!usate.has('etichetta-esempio'));
  assert.doesNotMatch(css, /\.etichetta-esempio/);
});

test('con il server di prima (senza modo, pr, sessioni, fonti, collegamenti, «in attesa», mossa) la pagina nuova funziona', () => {
  // Il server di prima: niente `collegamenti`, nessun task «in attesa», nessuna `mossa`.
  const diPrima = tutto();
  delete diPrima.collegamenti;
  diPrima.task = diPrima.task.filter((x) => x.stato !== 'in attesa').map(({ mossa, ...resto }) => resto);
  for (const chiave of ['modo', 'pr', 'sessioni', 'fonti', 'cervello', 'collegamenti']) assert.equal(chiave in diPrima, false, chiave);
  assert.equal('tipo' in diPrima.sbk, false);
  assert.deepEqual([...new Set(diPrima.task.map((x) => x.stato))].sort(), ['aspetta te', 'da fare', 'fatto', 'in corso']);
  const ui = { testi: { bz_giulia: 'x' }, scheda: { stato: 'ok', nome: 'Mario Rossi', persona: PERSONA_MARIO, collegati: COLLEGATI_MARIO } };
  const vecchie = tutteLeViste(diPrima, ADESSO, ui);
  // Il server nuovo in modalità esempio, se manda i campi nuovi vuoti, dà lo stesso identico HTML.
  const nuovo = { ...diPrima, modo: 'esempio', sbk: { tipo: 'comando', finto: true, ok: true }, pr: [], sessioni: [], fonti: null, collegamenti: null };
  assert.deepEqual(tutteLeViste(nuovo, ADESSO, ui), vecchie);
  for (const [nome, html] of Object.entries(vecchie)) {
    assert.doesNotMatch(html, /Le tue PR|fonti-riquadro|class="fonte |dati veri|modo-vero|class="[^"]*esterno|target=|rel=|https?:/, nome);
    assert.doesNotMatch(html, /etichetta-canale|class="estratto"|pr-mini|etichetta-provvisoria|etichetta-contorno|etichetta-stato|bozza-superata|Da Jarvis/, nome);
    assert.doesNotMatch(html, /gruppo-attesa|In attesa di altri|task-mossa/, nome);
    assert.ok(html.length > 100, nome);
    controllaSicuro(html, nome);
  }
  // Senza le fonti la barra finisce con lo stato del giro; i task stanno in quattro gruppi; i numeri di Oggi ci sono.
  assert.ok(vecchie.barra.endsWith('</div>'));
  assert.deepEqual([...vecchie.task.matchAll(/<details class="gruppo gruppo-([a-z]+)"/g)].map((m) => m[1]), ['aspetta', 'incorso', 'dafare', 'fatto']);
  assert.equal(conta(vecchie.task, 'class="task-riga"'), 11);
  assert.match(leggibile(vecchie.oggi), /^ Oggi giovedì 12 marzo Modifica la home Cosa tocca a te Tra 12 minuti c'è « Globex call »: il brief è pronto\. Prima rispondi a una domanda \. Poi 1 urgenza , 4 risposte da dare e 3 task che aspettano te \. .* Da decidere Apri Da decidere /);
  // Con i dati di esempio gli esempi sotto la chat restano quelli di sempre (i nomi sono inventati come tutto il resto).
  assert.equal(V.aiutoChat(diPrima), 'Chiedi alla memoria, oppure: chi è Mario Rossi · chi sa cosa su Globex · bozza per Lucia Bianchi · giro');
  assert.match(leggibile(vecchie.barra), /Jarvis SBK dati di esempio Oggi/);
  assert.match(leggibile(vecchie.rispondere), /Jarvis SBK non invia mai niente: le bozze le mandi tu\./);
  assert.match(leggibile(vecchie.rispondere), /Torna alla bozza di SBK/);
  // Uno stato quasi vuoto, o vuoto del tutto, non rompe niente (e non è mai «vero»).
  for (const povero of [{}, null, undefined, { modo: 'vero' }, { modo: 'vero', sbk: null, fonti: 'x', pr: 'x', task: 'x', bozze: 'x', riunioni: 'x' },
    { collegamenti: {} }, { collegamenti: { controllato: 12, voci: 'x' } }, { collegamenti: 'x', fonti: { voci: null } },
    { task: [null, 'x', 12, {}, { stato: 'in attesa' }, { id: 'a', titolo: 'Senza altro', stato: 'aspetta te', mossa: 12, scadenza: 12 }] }]) {
    for (const [nome, html] of Object.entries({ barra: V.barra(povero, ADESSO), oggi: V.vistaOggi(povero, ADESSO),
      rispondere: V.vistaRispondere(povero, ADESSO), task: V.vistaTask(povero, ADESSO), persone: V.vistaPersone(povero, ADESSO),
      chat: V.vistaChat(povero, ADESSO) })) {
      assert.ok(html.length > 40, nome);
      controllaSicuro(html, nome);
    }
  }
});

test('accessibilità di base: ogni pulsante e ogni riga che si apre ha un testo, le icone sono dette o nascoste, i grigi si leggono', () => {
  const css = leggi('../pannello/pubblico/stile.css');
  const pagina = leggi('../pannello/pubblico/index.html');
  const pagine = { ...pagineVere(), indice: pagina };
  for (const [nome, html] of Object.entries(tutteLeViste(tutto(), ADESSO, { testi: { bz_giulia: 'x' } }))) pagine['esempio-' + nome] = html;
  let pulsanti = 0;
  for (const [nome, html] of Object.entries(pagine)) {
    // Un pulsante o la riga di un blocco che si apre: o ha un testo, o ha un nome per chi non vede l'icona.
    for (const m of html.matchAll(/<(button|summary)\b([^>]*)>([\s\S]*?)<\/\1>/g)) {
      pulsanti += 1;
      assert.ok(leggibile(m[3]).trim().length > 0 || /\saria-label="[^"]+"/.test(m[2]), `${nome}: <${m[1]}> senza testo né nome`);
    }
    // Un'icona è decorativa (nascosta ai lettori di schermo) oppure ha il suo nome; un pallino è sempre decorativo.
    for (const m of html.matchAll(/<svg\b[^>]*>/g)) assert.match(m[0], /aria-hidden="true"|role="img" aria-label="[^"]+"/, nome);
    for (const m of html.matchAll(/<span class="pallino[^"]*"[^>]*>/g)) assert.match(m[0], /aria-hidden="true"/, nome);
    // Un collegamento ha sempre un testo.
    for (const m of html.matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>/g)) assert.ok(leggibile(m[1]).trim().length > 0, `${nome}: collegamento senza testo`);
  }
  assert.ok(pulsanti > 150, `pochi pulsanti guardati: ${pulsanti}`);
  assert.match(pagina, /<button type="button" id="chat-invia" class="bottone-tondo" aria-label="Invia il messaggio"/);
  // Il fuoco da tastiera si vede su tutto; dove il contorno uscirebbe dal riquadro rientra, non sparisce.
  assert.match(css, /:focus-visible\s*\{[^}]*outline:\s*2px solid var\(--accento\);/);
  for (const m of css.matchAll(/([^{}]*):focus-visible[^{]*\{([^}]*)\}/g)) {
    if (/outline:\s*none/.test(m[2])) assert.match(m[2], /box-shadow:[^;]*var\(--accento\)/, `${m[1].trim()}: fuoco tolto senza un altro segno`);
  }
  // I testi grigi più chiari usati per le scritte piccole si leggono sui fondi scuri: contrasto di almeno 4,5 a 1.
  const colore = (nome) => new RegExp(`--${nome}:\\s*(#[0-9a-f]{6})`).exec(css)[1];
  const luce = (esa) => {
    const [r, g, b] = [1, 3, 5].map((i) => {
      const v = parseInt(esa.slice(i, i + 2), 16) / 255;
      return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrasto = (a, b) => (Math.max(luce(a), luce(b)) + 0.05) / (Math.min(luce(a), luce(b)) + 0.05);
  for (const testo of ['testo', 'testo-2', 'testo-3', 'rosso', 'ambra', 'verde', 'accento', 'vero']) {
    for (const fondo of ['sfondo', 'barra', 'sup-1', 'sup-2']) {
      assert.ok(contrasto(colore(testo), colore(fondo)) >= 4.5, `--${testo} su --${fondo}: ${contrasto(colore(testo), colore(fondo)).toFixed(2)}`);
    }
  }
});

test('app.js e index.html: la modalità sul <body>, la frase del server per la scheda che manca, ogni pulsante ha la sua azione', () => {
  const app = leggi('../pannello/pubblico/app.js').replace(/^\s*\/\/.*$/gm, '');
  const pagina = leggi('../pannello/pubblico/index.html');
  // La modalità finisce su <body data-modo="…"> (per la riga colorata in cima) con la stessa regola delle viste.
  assert.match(app, /document\.body\.dataset\.modo = V\.modoDi\(dati\);/);
  assert.doesNotMatch(pagina, /data-modo=/, 'prima dei dati la pagina non dichiara una modalità');
  // La riga d'aiuto della chat cambia senza passare dall'HTML.
  assert.equal(conta(pagina, 'id="chat-aiuto"'), 1);
  assert.match(app, /chatAiuto: perId\('chat-aiuto'\)/);
  assert.match(app, /nodi\.chatAiuto\.textContent = aiuto;/);
  // Il 404 della scheda porta alla vista la frase del server, e solo quella.
  assert.match(app, /const delServer = Boolean\(json\) && typeof json\.errore === 'string' && json\.errore !== '';/);
  assert.match(app, /throw new ErrorePannello\(frase, risposta\.status, delServer\);/);
  assert.match(app, /errore: tipo === 'non-trovata' && !e\.delServer \? '' : e\.message/);
  // Il testo scritto in una bozza diventata «superata» non si butta.
  assert.match(app, /const aperta = Boolean\(b\) && \(b\.stato === 'pronta' \|\| b\.stato === 'superata'\);/);
  // Quello che sta chiuso in un <details> lo apre e lo chiude il browser: il ridisegno non tocca mai `open`…
  assert.match(app, /\(nodo\.nodeName === 'DETAILS' && nome === 'open'\)/);
  // …ma per portare in vista un elemento (un task fatto, una riunione più tardi, una bozza) si aprono i blocchi che lo contengono.
  assert.match(app, /apriFinoA\(nodo\);\s*nodo\.scrollIntoView\(/);
  assert.match(app, /if \(su\.nodeName === 'DETAILS'\) su\.open = true;/);
  assert.match(app, /nodo\.querySelector\(':scope > details'\)/);
  // I pezzi della frase in cima a Oggi portano alle loro ancore.
  assert.match(app, /stato\.bersaglio = V\.bersaglioOggi\(parametro\);/);
  // Gli stili non si mettono mai come attributo: solo classi, e le due proprietà del colore d'accento.
  assert.doesNotMatch(app, /\.style\.(?!setProperty\('--)|cssText|setAttribute\(\s*'style'/);
  // le due proprietà del colore d'accento, e le due dello spostamento di un riquadro (mentre lo si porta e per rimetterlo)
  assert.equal(conta(app, ".style.setProperty('--"), 6);
  assert.equal(conta(app, ".style.setProperty('--sposta-"), 4);

  // Ogni azione che le viste mettono su un pulsante (nei due stati) ha il suo caso in app.js.
  const azioni = new Set();
  const d = tutto();
  const pagine = [...Object.values(pagineVere()),
    ...Object.values(tutteLeViste(d, ADESSO, { testi: { bz_giulia: 'x' }, scheda: { stato: 'sbk', nome: 'x', errore: 'x' } }))];
  for (const html of pagine) for (const m of html.matchAll(/data-azione="([^"]+)"/g)) azioni.add(m[1]);
  assert.ok(azioni.has('bozza-lascia') && azioni.has('bozza-ripristina') && azioni.has('persona-riprova') && azioni.size >= 13, [...azioni].join());
  for (const azione of azioni) assert.ok(app.includes(`case '${azione}':`), `app.js non conosce l'azione ${azione}`);
});

test('Persone: la scheda mostra quello che SBK ha estratto (la sua conoscenza); senza, il blocco non c\'è', () => {
  const conoscenza = {
    id: 'person_k1', nome: 'Chiara Fontana', altriNomi: ['C. Fontana'], email: ['chiara.fontana@initech.example'],
    aziende: [{ valore: 'Initech', affidabilita: 0.8, daJarvis: false }, { valore: 'Umbrella', affidabilita: 0.45, daJarvis: true }],
    ruoli: [{ valore: 'CEO <b>', affidabilita: 0.45, daJarvis: false }],
    canali: [
      { chiave: 'email', etichetta: 'Email', primo: '2026-02-10', ultimo: '2026-03-10' },
      { chiave: 'jarvis', etichetta: 'Da Jarvis', primo: null, ultimo: '2026-03-05' },
      { chiave: 'riunioni', etichetta: 'Riunioni', primo: '2026-03-01', ultimo: '2026-03-01' },
    ],
    impegni: [{ titolo: 'Mandare la proposta', scadenza: '2026-03-20' }],
    aggiornata: '2026-03-12T07:00:00.000Z',
  };
  const persona = { nome: 'Chiara Fontana', punteggio: 40, storia: { cerchia: 'affinity', ruoli: [], promesse: [], contatti: [], settimane: [] }, conoscenza };
  const html = V.schedaPersona(persona, null, vero(), ADESSO);
  const t = leggibile(html);
  assert.match(t, /Cosa sa SBK Dai fatti che SBK ha estratto · aggiornata \d+ or[ae] fa /);
  assert.match(t, /Azienda Initech, Umbrella da Jarvis SBK Ruolo CEO <b> poco sicuro Email chiara\.fontana@initech\.example Anche come C\. Fontana /);
  assert.match(t, /Primo e ultimo contatto Email dal 10 feb 2026 al 10 mar 2026 Da Jarvis l'ultima volta il 5 mar 2026 Riunioni l'ultima volta il 1 mar 2026 /);
  assert.match(t, /Impegni Mandare la proposta entro 20 mar 2026/);
  assert.match(html, /CEO &lt;b&gt;/, 'i valori sono testo, mai HTML');
  assert.match(html, /<section class="blocco" data-k="conoscenza">/);
  // niente conti nella conoscenza: quelli giusti sono della memoria, in cima alla scheda
  assert.doesNotMatch(t, /messaggi|fatti estratti/);
  // senza conoscenza, o con una conoscenza vuota, il blocco non c'è
  assert.doesNotMatch(V.schedaPersona({ ...persona, conoscenza: undefined }, null, vero(), ADESSO), /Cosa sa SBK/);
  assert.doesNotMatch(V.schedaPersona({ ...persona, conoscenza: { aggiornata: conoscenza.aggiornata } }, null, vero(), ADESSO), /Cosa sa SBK/);
  // le classi nuove hanno il loro stile
  const css = leggi('../pannello/pubblico/stile.css');
  for (const classe of ['fatti-sbk', 'fatto-sbk', 'canali-sbk', 'canale-sbk', 'canali-titolo', 'impegni-sbk', 'conoscenza-testa']) {
    assert.match(css, new RegExp(`\\.${classe}[\\s,{]`), classe);
  }
});

// la rete di SBK come la manda il server (lib/sbk/rete.mjs, riassuntoRete): persone inventate
const RETE = {
  aggiornata: '2026-03-12T07:00:00.000Z', persone: 6, legami: 7, gruppi: 2, diretti: 4, conProprietario: true,
  elencoGruppi: [
    { id: 0, totale: 3, persone: [{ nome: 'Giulia Conti', email: 'giulia.conti@globex.example', azienda: 'Globex' }, { nome: 'Marco <b>Ferri</b>', email: 'marco.ferri@globex.example', azienda: 'Globex' }], aziende: ['Globex'] },
    { id: 1, totale: 2, persone: [{ nome: 'Mario Rossi', email: 'mario.rossi@acme.example', azienda: 'Acme' }, { nome: 'Tom Baker', email: null, azienda: 'Acme' }], aziende: ['Acme'] },
  ],
  ponti: [{ nome: 'Giulia Conti', email: 'giulia.conti@globex.example', azienda: 'Globex', gruppi: 2 }],
  legamiForti: [{ a: { nome: 'Giulia Conti', email: 'giulia.conti@globex.example' }, b: { nome: 'Mario Rossi', email: 'mario.rossi@acme.example' }, email: 2, riunioni: 3, messaggi: 0 }],
  soloTramite: { totale: 1, persone: [{ nome: 'Emma Clarke', email: 'emma.clarke@globex.example', azienda: 'Globex' }] },
};

test('Rete: numeri, gruppi, chi si raggiunge solo attraverso altri, ponti, legami forti; ogni nome apre la sua scheda', () => {
  const html = V.vistaRete({ ...vero(), rete: RETE }, ADESSO);
  const t = leggibile(html);
  assert.match(t, /^\s*Rete Chi si scrive e chi si vede con chi, dalla rete di SBK\./);
  assert.match(t, /6 persone aggiornata \d+ or[ae] fa 4 le conosci direttamente 2 gruppi 7 legami/);
  assert.match(t, /Gruppi 2 3 persone · Globex GC Giulia Conti /);
  assert.match(t, /Marco <b>Ferri<\/b> e un'altra 2 persone · Acme MR Mario Rossi TB Tom Baker /);
  assert.match(t, /Solo attraverso altri 1 EC Emma Clarke Globex · apri per vedere chi può presentartela/);
  assert.match(t, /Chi fa da ponte GC Giulia Conti collega 2 gruppi · Globex/);
  assert.match(t, /I legami più forti GC Giulia Conti — MR Mario Rossi si sono visti 3 volte e scritti 2 volte/);
  assert.match(html, /href="#persone\/giulia\.conti%40globex\.example"/, 'per email, quando c\'è');
  assert.match(html, /href="#persone\/Tom%20Baker"/, 'per nome, quando l\'email manca');
  assert.match(html, /Marco &lt;b&gt;Ferri&lt;\/b&gt;/, 'i nomi sono testo, mai HTML');
  // senza SBK, senza rete, senza te nella rete
  assert.match(leggibile(V.vistaRete({ ...vero(), rete: null }, ADESSO)), /La rete arriva con SBK\./);
  assert.match(leggibile(V.vistaRete({ ...vero(), rete: { assente: true } }, ADESSO)), /SBK non ha ancora la sua rete\. La costruisce con la sua preparazione \(sbk-prepara\), con l'immagine jarvis-sbk:0\.2\./);
  assert.match(leggibile(V.vistaRete({ ...vero(), rete: { ...RETE, conProprietario: false } }, ADESSO)), /Nella rete di SBK non ci sei tu/);
  // chi è fuori dalla tua rete si conta e basta; chi era solo nella stessa email è detto a parte
  assert.doesNotMatch(t, /fuori dalla tua rete/);
  const conFuori = leggibile(V.vistaRete({ ...vero(), rete: { ...RETE, staccate: 2, legamiForti: [{ ...RETE.legamiForti[0], email: 0, riunioni: 0, inCopia: 3 }] } }, ADESSO));
  assert.match(conFuori, /2 persone sono fuori dalla tua rete: si conoscono fra loro, ma da te non arriva nessuna strada\./);
  assert.match(conFuori, /Giulia Conti — MR Mario Rossi si sono trovati nella stessa email 3 volte/);
  // nella barra c'è la voce, dopo Persone
  assert.match(V.barra(vero(), ADESSO, 'rete'), /<li class="voce-rete"><a class="voce" href="#rete" aria-current="page">/);
  assert.equal(V.vista('rete', { ...vero(), rete: RETE }, ADESSO), html);
});

test('Persone: nella scheda chi può presentartela, prima la strada più forte; niente se vi conoscete già', () => {
  const persona = { nome: 'Emma Clarke', email: 'emma.clarke@globex.example', storia: { cerchia: null, ruoli: [], promesse: [], contatti: [], settimane: [] } };
  const presentazioni = { diretta: false, strade: [
    { tramite: [{ nome: 'Giulia Conti', email: 'giulia.conti@globex.example', azienda: 'Globex' }], legami: [{ email: 4, riunioni: 0, messaggi: 0 }, { email: 0, riunioni: 3, messaggi: 0 }] },
    { tramite: [{ nome: 'Marco Ferri', email: null, azienda: null }], legami: [{ email: 1, riunioni: 0, messaggi: 0 }, { email: 1, riunioni: 0, messaggi: 0 }] },
  ] };
  const html = V.schedaPersona({ ...persona, presentazioni }, null, vero(), ADESSO);
  const t = leggibile(html);
  assert.match(t, /Chi può presentartela Tu → Giulia Conti \(Globex\) → Emma Clarke Giulia Conti e Emma Clarke si sono visti 3 volte · la strada più forte Tu → Marco Ferri → Emma Clarke Marco Ferri e Emma Clarke si sono scritti 1 volta/);
  assert.match(html, /<li class="strada strada-prima">/);
  assert.match(html, /href="#persone\/giulia\.conti%40globex\.example">Giulia Conti<\/a>/);
  assert.match(html, /href="#persone\/Marco%20Ferri">Marco Ferri<\/a>/);
  assert.doesNotMatch(V.schedaPersona({ ...persona, presentazioni: { diretta: true, legame: { email: 2 } } }, null, vero(), ADESSO), /Chi può presentartela/);
  assert.doesNotMatch(V.schedaPersona(persona, null, vero(), ADESSO), /Chi può presentartela/);
  assert.match(leggibile(V.schedaPersona({ ...persona, presentazioni: { diretta: false, strade: [] } }, null, vero(), ADESSO)), /Chi può presentartela Nella rete di SBK non c'è una strada fino a questa persona\./);
  const css = leggi('../pannello/pubblico/stile.css');
  for (const classe of ['strade', 'strada', 'strada-prima', 'strada-tu', 'strada-freccia', 'rete-gruppi', 'rete-gruppo', 'rete-gruppo-testa', 'rete-gruppo-persone', 'righe-rete', 'riga-rete', 'persona-rete', 'persona-rete-nome', 'legame-segno', 'iniziali-piccole', 'nota-rete']) {
    assert.match(css, new RegExp(`\\.${classe}[\\s,{:]`), classe);
  }
});

test('Oggi: con SBK, al posto di «Con …» chi c\'è con quello che SBK ne sa; in «Più tardi» quante persone nuove', () => {
  const d = vero();
  const giulia = { nome: 'Giulia Conti', email: 'giulia.conti@globex.example', azienda: 'Globex' };
  d.riunioni[0].sbk = {
    persone: [
      { ...giulia, come: 'diretta', tramite: null, cerchia: 'inner', punteggio: 72, ultimoContatto: '2026-03-05' },
      { nome: 'Marco Ferri', email: 'marco.ferri@globex.example', come: 'tramite', tramite: giulia, cerchia: null, punteggio: null, ultimoContatto: null, azienda: null },
      { nome: 'Ada <b>Nuova</b>', email: null, come: 'nuova', tramite: null },
      { nome: 'Lucia Bianchi', email: 'lucia.bianchi@mail.example', come: 'nota', cerchia: 'constructor' },
      { nome: 'Bea Nuova', email: 'bea@altrove.example', come: 'nuova' },
      { nome: 'Chi Sa', come: 'boh' },
      { nome: 'Chi Altro', come: 'constructor' },
      null,
    ],
    fraLoro: [{ a: giulia, b: { nome: 'Marco Ferri' }, legame: { email: 0, inCopia: 0, riunioni: 3, messaggi: 0 } }, { a: giulia, b: {} }],
    conti: { diretta: 1, tramite: 1, nota: 1, nuova: 1 },
  };
  d.riunioni[1].sbk = { persone: [{ nome: 'Paolo Riva', come: 'nuova' }, { nome: 'Lucia Bianchi', come: 'nuova' }], conti: { diretta: 0, tramite: 0, nota: 0, nuova: 2 } };
  const html = oggi(d);
  // fuori dai blocchi chiusi: al posto della riga «Con …», una riga per persona; il blocco non è chiuso
  const fuori = leggibile(html.replace(/<details class="piega[\s\S]*?<\/details>/g, ''));
  assert.match(fuori, /Tra poco Punto settimanale con Globex tra 12 minuti .* Apri la riunione Chi c'è, secondo SBK GC Giulia Conti la conosci cerchia stretta · ultimo contatto 7 giorni fa · Globex MF Marco Ferri attraverso Giulia Conti A< Ada <b>Nuova<\/b> nuova per te LB Lucia Bianchi SBK la conosce BN Bea Nuova nuova per te Fra loro: Giulia Conti e Marco Ferri si sono visti 3 volte\. Più tardi/);
  // un «come» o una cerchia che il pannello non conosce (anche una chiave di Object) non si mostra e non rompe niente
  assert.doesNotMatch(fuori, /Con Giulia Conti|Chi Sa|Chi Altro|function|undefined/);
  // chi è nuovo per te si apre per nome (SBK non lo conosce: la scheda provvisoria è per nome); gli altri per email
  assert.match(html, /<a class="persona-rete" href="#persone\/Bea%20Nuova">/);
  assert.match(html, /<a class="persona-rete" href="#persone\/lucia\.bianchi%40mail\.example">/);
  assert.equal(conta(html, 'data-k="sbk"'), 1);
  assert.ok(html.includes('Ada &lt;b&gt;Nuova&lt;/b&gt;') && !html.includes('<b>Nuova'), 'il nome si scrive com\'è, non come codice');
  assert.match(html, /<a class="persona-rete" href="#persone\/giulia\.conti%40globex\.example">/);
  // in «Più tardi», la riga della riunione dice quante persone sono nuove per te
  assert.match(leggibile(html), /il brief arriva 20 minuti prima · 2 persone nuove per te/);
  // senza SBK, o con un blocco senza nessuno da mostrare, resta la riga di prima
  const senza = vero();
  senza.riunioni[0].sbk = { persone: [{ nome: 'Chi Sa', come: 'boh' }], conti: {} };
  const t = leggibile(oggi(senza));
  assert.match(t, /Con Giulia Conti ?, Marco Ferri/);
  assert.doesNotMatch(t, /secondo SBK|persone? nuov/);
  // in «Il giorno», finché il riassunto non c'è: il mattino secondo SBK, e in modalità vero la riga del cervello
  const MATTINO = { voci: [
    { chiave: 'riunioni', titolo: 'Riunioni', testo: '2 riunioni oggi, la prima alle 10:30 («Globex call»). Nuove per te: Ada <b>Nuova</b>.' },
    { chiave: 'rispondere', titolo: 'Da rispondere', testo: '3 risposte da dare.' },
    { titolo: 'senza testo' }, null,
  ] };
  const conMattino = leggibile(oggi({ ...vero(), giorno: null, mattino: MATTINO }));
  assert.match(conMattino, /Il giorno Apri Il giorno Il mattino secondo SBK Riunioni 2 riunioni oggi, la prima alle 10:30 \(«Globex call»\)\. Nuove per te: Ada <b>Nuova<\/b>\. Da rispondere 3 risposte da dare\. Il riassunto del giorno lo prepara il cervello alla prima lettura delle fonti\./);
  assert.ok(oggi({ ...vero(), giorno: null, mattino: MATTINO }).includes('Ada &lt;b&gt;Nuova&lt;/b&gt;'));
  // in modalità vero con SBK, senza mattino, la riga giusta (non «lo richiedo al prossimo giro»)
  const veroConSbk = leggibile(oggi({ ...vero(), giorno: null, mattino: null, sbk: { tipo: 'comando', finto: false, ok: true } }));
  assert.match(veroConSbk, /Il giorno Apri Il giorno Il riassunto del giorno lo prepara il cervello alla prima lettura delle fonti\./);
  assert.doesNotMatch(veroConSbk, /Il mattino secondo SBK|prossimo giro/);
  // in modalità esempio, prima che il giorno arrivi: il mattino al posto della riga d'attesa
  const esempio = { ...tutto(), giorno: null, mattino: MATTINO };
  assert.match(leggibile(oggi(esempio)), /Il giorno Apri Il giorno Il mattino secondo SBK Riunioni 2 riunioni oggi/);
  assert.doesNotMatch(leggibile(oggi(esempio)), /Sto facendo il primo giro|non è ancora arrivato/);
  // con un riassunto che non è di oggi (il server manda il mattino solo allora): il mattino sta sopra
  const sopra = leggibile(oggi({ ...tutto(), mattino: MATTINO }));
  assert.match(sopra, /Il giorno Apri Il giorno Il mattino secondo SBK Riunioni .* Da rispondere 3 risposte da dare\. Globex sent a markup/);
  assert.doesNotMatch(leggibile(oggi(tutto())), /Il mattino secondo SBK/);
  // il brief del cervello partito da quello che sa SBK lo dice, al posto di «provvisorio, senza SBK»
  const conSbk = vero();
  conSbk.riunioni[0].brief = { ...conSbk.riunioni[0].brief, conSbk: true };
  const conSbkHtml = oggi(conSbk);
  assert.match(conSbkHtml, /<span class="etichetta etichetta-verde">dal cervello, con SBK<\/span><\/p>/);
  assert.equal(conta(conSbkHtml, 'provvisorio, senza SBK'), 0);
  // ogni classe nuova ha la sua regola nel foglio di stile
  const css = leggi('../pannello/pubblico/stile.css');
  const tutteLeClassi = html + oggi({ ...vero(), giorno: null, mattino: MATTINO });
  for (const c of ['sbk-riunione', 'sbk-partecipanti', 'sbk-partecipante', 'sbk-fra', 'pillola-verde', 'pillola-accento', 'pillola-ambra', 'pillola-spenta', 'mattino', 'mattino-voci', 'mattino-voce']) {
    assert.ok(tutteLeClassi.includes(c), `la classe ${c} non è usata`);
    assert.match(css, new RegExp(`\\.${c}[\\s,{:]`), c);
  }
});

test('Oggi: gli avvisi di SBK sotto le urgenze, i gravi in rosso e gli altri in ambra, con cosa fare; senza avvisi niente', () => {
  const d = tutto();
  d.avvisi = [
    { chiave: 'preparazione', grave: true, titolo: 'La preparazione di SBK non è riuscita', testo: 'L\'ultima, il 2026-03-12: Docker <b>non</b> risponde.', azione: 'rilanciala' },
    { chiave: 'impegni', grave: false, titolo: '1 impegno entro domani', testo: 'Giulia Conti, «Sign» entro domani.', azione: null },
    { titolo: 'senza testo' }, null,
  ];
  const html = oggi(d);
  const fuori = leggibile(html.replace(/<details class="piega[\s\S]*?<\/details>/g, ''));
  assert.match(fuori, /Urgenze Apri Urgenze Globex terms .* Avvisi Apri Avvisi La preparazione di SBK non è riuscita L'ultima, il 2026-03-12: Docker <b>non<\/b> risponde\. Da fare: rilanciala 1 impegno entro domani Giulia Conti, «Sign» entro domani\. Il giorno/);
  assert.ok(html.includes('Docker &lt;b&gt;non&lt;/b&gt; risponde'), 'il testo si scrive com\'è, non come codice');
  assert.match(html, /<section class="riquadro q-avvisi[^>]*id="oggi-avvisi" data-k="q-avvisi"[^>]*>/);
  assert.match(html, /<li class="voce-giorno urgente" data-k="preparazione">/);
  assert.match(html, /<li class="voce-giorno avviso-lieve" data-k="impegni">/);
  // senza avvisi la sezione non c'è; gli avvisi li dice anche la frase in cima (in rosso se uno è grave), dopo le
  // urgenze, e porta alla loro sezione; con soli avvisi la frase comincia da loro, mai «niente chiede una tua mossa»
  assert.doesNotMatch(oggi(tutto()), /avvisi di SBK|avviso-lieve/);
  assert.match(leggibile(oggi(tutto())), /Avvisi Apri Avvisi Nessun avviso\./);
  assert.match(leggibile(html), /Poi 1 urgenza , 2 avvisi di SBK , 4 risposte da dare e 3 task che aspettano te \./);
  assert.ok(html.includes('<a class="adesso-link adesso-rosso" href="#oggi/avvisi"><span class="num">2</span> avvisi di SBK</a>'));
  assert.equal(V.bersaglioOggi('avvisi'), 'oggi-avvisi');
  assert.match(html, /id="oggi-avvisi"/);
  // (gli avvisi senza testo, o vuoti, non si contano: come nella sezione)
  const lieve = V.fraseOggi({ ...d, avvisi: d.avvisi.filter((a) => a?.grave !== true) }, ADESSO);
  assert.ok(lieve.poi.includes('<a class="adesso-link adesso-ambra" href="#oggi/avvisi"><span class="num">1</span> avviso di SBK</a>'));
  const soloAvvisi = { ...tutto(), decisioni: [], riunioni: [], giorno: null, bozze: [], task: [], avvisi: d.avvisi };
  const ts = leggibile(oggi(soloAvvisi));
  assert.match(ts, /^ Oggi giovedì 12 marzo Modifica la home Cosa tocca a te Ci sono 2 avvisi di SBK \. Da decidere /);
  assert.match(ts, /Avvisi Apri Avvisi La preparazione di SBK non è riuscita/);
  assert.doesNotMatch(ts, /niente chiede una tua mossa/);
  // ogni classe nuova ha la sua regola nel foglio di stile
  const css = leggi('../pannello/pubblico/stile.css');
  for (const c of ['avvisi-sbk', 'avviso-lieve', 'avviso-testo']) {
    assert.ok(html.includes(c), `la classe ${c} non è usata`);
    assert.match(css, new RegExp(`\\.${c}[\\s,{:.]`), c);
  }
});

test('Oggi: gli impegni già negli avvisi di SBK il mattino non li ripete', () => {
  const mattino = { voci: [
    { chiave: 'riunioni', titolo: 'Riunioni', testo: '1 riunione oggi, alle 10:30 («Globex call»).' },
    { chiave: 'impegni', titolo: 'Impegni in scadenza', testo: 'Giulia Conti, «Sign» entro domani.' },
  ] };
  const avvisi = [{ chiave: 'impegni', grave: false, titolo: '1 impegno entro domani', testo: 'Giulia Conti, «Sign» entro domani.', azione: null }];
  const con = leggibile(oggi({ ...vero(), giorno: null, mattino, avvisi }));
  assert.equal(con.split('«Sign» entro domani').length - 1, 1, 'una volta sola, negli avvisi');
  assert.match(con, /Il mattino secondo SBK Riunioni 1 riunione oggi/);
  const senza = leggibile(oggi({ ...vero(), giorno: null, mattino, avvisi: [] }));
  assert.match(senza, /Impegni in scadenza Giulia Conti, «Sign» entro domani\./);
});

// ───────────── «Le tue fonti» nell'assistente installato: le fonti collegate in «Collega» ─────────────

/**
 * I dati della pagina come li manda l'assistente installato dopo l'aggiornamento: «fonti.elenco» vuoto (niente
 * `collegamenti`), nessuno stato scritto dal cervello (niente `fonti`), le fonti collegate da «Collega» e il task
 * manager. Nomi e indirizzi inventati.
 */
function installatoConFonti() {
  return con(vero(), (d) => {
    d.collegamenti = null;
    d.fonti = null;
    d.installato = { spegniDopoOre: 0 };
    const spenta = { collegata: false, chi: null, dal: null, letta: null, lettura: null, errore: null, conti: null };
    const accesa = (letta, altro = {}) => ({ collegata: true, chi: 'lucia@esempio.it', dal: '2026-03-01T08:00:00.000Z', letta, lettura: null, errore: null, conti: null, ...altro });
    d.dirette = {
      slack: { ...spenta, attese: [] },
      posta: accesa('2026-03-12T09:00:00.000Z'),
      calendario: accesa('2026-03-12T08:48:00.000Z'),
      github: accesa('2026-03-12T09:10:00.000Z', { riassunto: null }),
      clarity: accesa('2026-03-12T06:18:00.000Z', { riassunto: null }),
      sentry: { ...spenta, riassunto: null },
      posthog: accesa('2026-03-12T08:18:00.000Z', { riassunto: null }),
      cloudwatch: accesa('2026-03-12T09:15:00.000Z', { riassunto: null }),
    };
    d.taskManager = {
      acceso: true, server: 'compiti', dal: '2026-03-12T07:00:00.000Z', prova: null,
      connettore: { trovato: true, server: 'compiti', nomeStrano: null }, nome: 'Task manager (Compiti)', prodotto: 'Compiti', comando: '',
      lettura: { quando: '2026-03-12T09:02:00.000Z', esito: 'ok', dettaglio: null, quanti: 44 },
    };
    d.cervello = { ...(d.cervello ?? {}), acceso: true };
  });
}

const tileFonti = (d, misura) => V.contenutoRiquadro('fonti', misura, d, ADESSO);

test('«Le tue fonti» nell\'assistente installato: le fonti di Collega, con lo stato, l\'ultima lettura e il task manager', () => {
  const d = installatoConFonti();
  // la forma piccola: collegate su quelle che si possono collegare (3 fonti, 6 strumenti con il database, il task manager)
  const piccolo = tileFonti(d, 'piccolo');
  assert.match(leggibile(piccolo), /^ ?7\/10 fonti collegate nessun errore ?$/);
  assert.doesNotMatch(piccolo, /q-ambra|Nessuna fonte/);
  // nella home, con il suo titolo
  assert.ok(leggibile(V.vistaOggi(conHome(d, ['fonti'], 'piccolo'), ADESSO)).includes('Le tue fonti 7/10 fonti collegate nessun errore'));

  // la forma grande: le fonti collegate, nell'ordine di Collega, ognuna con la sua ultima lettura e il link alla scheda
  const grande = tileFonti(d, 'grande');
  const righe = [...grande.matchAll(/<li class="q-riga" data-k="([^"]+)"[^>]*>[\s\S]*?<a class="q-titolo" href="([^"]+)">([^<]+)<\/a><span class="discreto">([^<]*)<\/span>/g)]
    .map((m) => [m[1], m[2], m[3], m[4]]);
  assert.deepEqual(righe, [
    ['posta', '#collega/posta', 'Posta', 'collegata · letta 18 min fa'],
    ['calendario', '#collega/calendario', 'Calendario', 'collegata · letta 30 min fa'],
    ['github', '#collega/github', 'GitHub', 'collegata · letta 8 min fa'],
    ['clarity', '#collega/clarity', 'Clarity', 'collegata · letta 3 ore fa'],
    ['posthog', '#collega/posthog', 'PostHog', 'collegata · letta 1 ora fa'],
    ['cloudwatch', '#collega/cloudwatch', 'CloudWatch', 'collegata · letta 3 min fa'],
    ['taskmanager', '#collega/taskmanager', 'Task manager (Compiti)', 'collegata · letta 16 min fa · 44 task'],
  ]);
  assert.doesNotMatch(grande, /Nessuna fonte|fonti\.elenco|#fonti\//);
  // le fonti non collegate (Slack, Sentry) non ci sono
  assert.doesNotMatch(leggibile(grande), /Slack|Sentry/);
  // il link della riga porta alla scheda in Collega: app.js la porta in vista (diretta-<id>)
  assert.equal(V.idDom('diretta', 'taskmanager'), 'diretta-taskmanager');
  assert.equal(V.hrefCollega('github'), '#collega/github');
});

test('«Le tue fonti» nell\'assistente installato: un errore si vede subito, in tutte e due le forme', () => {
  const d = con(installatoConFonti(), (c) => {
    c.dirette.clarity.errore = 'Il token non vale più: <b>scollega</b> e collega di nuovo.';
  });
  const piccolo = tileFonti(d, 'piccolo');
  assert.match(piccolo, /<div class="q-piccolo q-ambra"><p class="q-cifra num">7\/10<\/p><p class="q-cosa">fonti collegate<\/p><p class="q-dettaglio"><a href="#collega\/clarity">Clarity: errore<\/a><\/p>/);
  const grande = tileFonti(d, 'grande');
  // prima quella con l'errore, con la sua frase (mai HTML vero dentro)
  assert.match(grande, /^<ul class="q-elenco"><li class="q-riga" data-k="clarity" title="Il token non vale più: &lt;b&gt;scollega&lt;\/b&gt; e collega di nuovo\.">/);
  assert.match(leggibile(grande), /Clarity errore · letta 3 ore fa · Il token non vale più: <b>scollega<\/b> e collega di nuovo\./);
  assert.match(grande, /pallino-errore/);
  assert.doesNotMatch(grande, /<b>/);

  // il task manager: lettura non riuscita, non ancora letto, cervello spento
  const conErrore = con(installatoConFonti(), (c) => { c.taskManager.lettura = { quando: '2026-03-12T09:02:00.000Z', esito: 'errore', dettaglio: 'Il connettore non risponde.', quanti: 0 }; });
  assert.match(leggibile(tileFonti(conErrore, 'piccolo')), /7\/10 fonti collegate Task manager \(Compiti\): errore/);
  // «letta» è l'ultima lettura riuscita: l'ora di quella andata male non si dice
  assert.match(leggibile(tileFonti(conErrore, 'grande')), /Task manager \(Compiti\) errore · Il connettore non risponde\./);
  const maiLetto = con(installatoConFonti(), (c) => { c.taskManager.lettura = null; });
  assert.match(leggibile(tileFonti(maiLetto, 'grande')), /Task manager \(Compiti\) in attesa · non li ho ancora letti/);
  const spento = con(maiLetto, (c) => { c.cervello.acceso = false; });
  assert.match(leggibile(tileFonti(spento, 'piccolo')), /Task manager \(Compiti\): in attesa/);
  assert.match(leggibile(tileFonti(spento, 'grande')), /in attesa · li legge il cervello, che adesso è spento/);
  // una fonte che sta leggendo adesso resta collegata e lo dice
  const leggendo = con(installatoConFonti(), (c) => { c.dirette.posta.lettura = { fatti: 2, totale: 10, fase: 'arrivo' }; });
  assert.match(leggibile(tileFonti(leggendo, 'grande')), /Posta collegata · letta 18 min fa · sto leggendo/);
  // un errore di prima, mentre rilegge: vale la lettura in corso, come nella sua scheda in Collega
  const rilegge = con(leggendo, (c) => { c.dirette.posta.errore = 'La password non va più.'; });
  assert.match(leggibile(tileFonti(rilegge, 'grande')), /Posta collegata · letta 18 min fa · sto leggendo/);
  assert.match(leggibile(tileFonti(rilegge, 'piccolo')), /^ ?7\/10 fonti collegate nessun errore ?$/);
  // scollegato il task manager: non c'è più, e restano 6 su 10
  const senzaTask = con(installatoConFonti(), (c) => { c.taskManager.acceso = false; c.taskManager.lettura = null; });
  assert.match(leggibile(tileFonti(senzaTask, 'piccolo')), /6\/10 fonti collegate/);
  assert.doesNotMatch(tileFonti(senzaTask, 'grande'), /taskmanager/);
});

test('«Le tue fonti» nell\'assistente installato senza fonti collegate: porta a «Collega», non a «fonti.elenco»', () => {
  const d = con(installatoConFonti(), (c) => {
    for (const s of Object.values(c.dirette)) s.collegata = false;
    c.taskManager.acceso = false;
  });
  for (const misura of ['piccolo', 'grande']) {
    const html = tileFonti(d, misura);
    assert.equal(html, '<div class="q-vuoto"><p>Nessuna fonte collegata.</p><p class="discreto"><a href="#collega">Collegale in «Collega»</a></p></div>');
  }
  // la pagina «Fonti» (dove porta «Apri» del riquadro) non parla della configurazione
  const pagina = leggibile(V.vistaFonti(d, ADESSO));
  assert.match(pagina, /Nessuna fonte collegata\. Collegale in «Collega»/);
  assert.doesNotMatch(pagina, /fonti\.elenco|configurazione|README/);
});

test('l\'assistente installato: la pagina «Fonti» mostra le fonti di Collega, la barra e Collega non parlano di «fonti.elenco»', () => {
  const d = installatoConFonti();
  const pagina = V.vistaFonti(d, ADESSO);
  const t = leggibile(pagina);
  assert.match(t, /Fonti Le fonti da cui .+ legge, sempre in sola lettura\. Le colleghi, le rileggi e le scolleghi in «Collega»\./);
  for (const nome of ['Posta', 'Calendario', 'GitHub', 'Clarity', 'PostHog', 'CloudWatch', 'Task manager (Compiti)']) assert.ok(t.includes(nome), nome);
  assert.match(pagina, /<a class="bottone" href="#collega" data-k="apri-collega">Apri «Collega»<\/a>/);
  assert.doesNotMatch(t, /fonti\.elenco|Nessuna fonte in elenco/);
  // la barra a sinistra: il riquadro «Fonti» (quello della configurazione) non c'è
  assert.doesNotMatch(V.barra(d, ADESSO, 'oggi'), /fonti-riquadro/);
  // la pagina «Collega» non rimanda al riquadro «Fonti» in basso a sinistra
  assert.doesNotMatch(leggibile(V.vistaCollega(d, ADESSO)), /già scritte nella tua configurazione/);
  // il riquadro di Slack: Slack qui non è collegato, e non lo diventa per sbaglio
  const senzaBozze = con(d, (c) => { c.bozze = []; });
  assert.match(leggibile(V.contenutoRiquadro('slack', 'grande', senzaBozze, ADESSO)), /Slack non è ancora collegato\./);
});

test('«Le tue fonti» fuori dall\'assistente installato non cambia: l\'elenco della configurazione o lo stato del cervello', () => {
  // i dati di esempio dell'assistente installato: niente fonti di Collega
  const esempio = con(installatoConFonti(), (c) => { c.modo = 'esempio'; });
  assert.equal(V.fontiDaCollegare(esempio), null);
  // la modalità vero fuori dall'assistente installato: vale `collegamenti`, poi `fonti`
  const sviluppo = con(installatoConFonti(), (c) => { delete c.installato; });
  assert.equal(V.fontiDaCollegare(sviluppo), null);
  assert.match(tileFonti(sviluppo, 'piccolo'), /Nessuna fonte in elenco\.[\s\S]*href="#fonti">Vai alle fonti/);
  assert.match(leggibile(tileFonti(vero(), 'piccolo')), /fonti collegate/);
  assert.equal(V.fontiDaCollegare(vero()).collega, undefined);
});

test('Oggi: un accesso da rifare ha il link al sito e le risposte «Fatto, sono dentro» e «Lascia perdere»', () => {
  const d = tutto();
  d.decisioni = [{ id: 'dec_acc1', tipo: 'accesso', domanda: 'Rientra su Notion: la sessione è scaduta.', dettaglio: 'il riassunto della pagina Clienti', link: 'https://www.notion.so/login', stato: 'aperta' }];
  const html = oggi(d);
  const t = leggibile(html);
  assert.match(t, /Rientra su Notion: la sessione è scaduta\. Messo da parte: il riassunto della pagina Clienti https:\/\/www\.notion\.so\/login Entra tu da Chrome, lo stesso dove lavora il cervello/);
  assert.match(html, /href="https:\/\/www\.notion\.so\/login" target="_blank" rel="noopener noreferrer">/);
  assert.match(t, /Apri il sito Fatto, sono dentro Lascia perdere/);
  d.decisioni[0].link = 'javascript:alert(1)';
  assert.doesNotMatch(oggi(d), /javascript:/, 'un link che non è http non si mostra');
  // un indirizzo http (un programma sul computer) non diventa un collegamento, ma si legge per copiarlo in Chrome
  d.decisioni[0].link = 'http://localhost:3000/login';
  const locale = oggi(d);
  assert.doesNotMatch(locale, /href="http:\/\/localhost/);
  assert.match(leggibile(locale), /http:\/\/localhost:3000\/login Entra tu da Chrome/);
  assert.match(leggibile(V.vistaOggi(conHome(d, ['decidere'], 'piccolo'), ADESSO)), /un sito dove rientrare/);
});
