// Prove delle viste di «Collega»: Slack, posta e calendario nel benvenuto e nella loro pagina, quello che ho capito,
// gli strumenti di lavoro (GitHub, Sentry, PostHog, Clarity, CloudWatch), e i riquadri che leggono dalle fonti
// collegate. Funzioni pure, niente browser.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as V from '../pannello/pubblico/viste.js';

process.env.TZ = 'Europe/Rome';

const leggi = (relativo) => readFileSync(fileURLToPath(new URL(relativo, import.meta.url)), 'utf8');
const vero = () => JSON.parse(leggi('./finti/tutto-vero.json'));
const esempio = () => JSON.parse(leggi('./finti/tutto.json'));
const ADESSO = '2026-03-12T09:18:00.000Z';
const ENTITA = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" };
const leggibile = (html) => html.replace(/<[^>]*>/g, ' ').replace(/&(amp|lt|gt|quot|#39);/g, (e) => ENTITA[e]).replace(/\s+/g, ' ');
const conta = (html, pezzo) => html.split(pezzo).length - 1;
const scheda = (html, id) => {
  const inizio = html.indexOf(`<article class="diretta diretta-${id}"`);
  return inizio < 0 ? '' : html.slice(inizio, html.indexOf('</article>', inizio) + 10);
};

/** I dati veri con Slack che legge, la posta da collegare e il calendario letto; e quello che ho capito. */
function collegate() {
  const d = vero();
  d.dirette = {
    slack: {
      collegata: true, chi: 'Marta su Esempio', dal: '2026-03-12T08:40:00.000Z', letta: null, errore: null, conti: null,
      lettura: { fatti: 12, totale: 40, fase: 'messaggi' },
      attese: [
        { nome: 'Ada <b>Bianchi</b>', email: 'ada@esempio.example', dove: 'Messaggio diretto', quando: '2026-03-12T08:18:00.000Z' },
        { nome: 'Bruno Verdi', email: 'bruno@esempio.example', dove: 'Gruppo', quando: '2026-03-11T16:00:00.000Z' },
      ],
    },
    posta: { collegata: false, chi: null, dal: null, letta: null, lettura: null, errore: null, conti: null },
    calendario: { collegata: true, chi: 'Lavoro', dal: '2026-03-12T08:41:00.000Z', letta: '2026-03-12T09:08:00.000Z', lettura: null, errore: null, conti: { riunioni: 31, messaggi: 0, persone: 12 } },
  };
  d.capito = {
    provvisorio: true,
    persone: [{ nome: 'Ada Bianchi', email: 'ada@esempio.example', volte: 14 }, { nome: 'Bruno Verdi', email: 'bruno@esempio.example', volte: 9 }],
    argomenti: [{ testo: '#progetto-alfa', volte: 20 }, { testo: 'Revisione settimanale', volte: 4 }],
    quante: { riunioni: 31, messaggi: 120 }, dal: '2026-02-12', al: '2026-03-12',
  };
  d.manifestSlack = '{\n  "display_information": { "name": "Orsa (sola lettura)" }\n}';
  return d;
}

test('Collega, dati veri: per ognuna cosa serve, come si fa, le caselle e la prova; collegata, chi e la lettura', () => {
  const d = collegate();
  const html = V.vistaCollega(d, ADESSO, {});
  const t = leggibile(html);
  assert.match(t, /^ Collega Le fonti da cui leggo per capire con chi lavori e di cosa ti occupi\. Sempre e solo in lettura\. Slack, posta e calendario /);
  // Slack sta leggendo: chi, l'avanzamento con i numeri e la barra; niente caselle (le credenziali le tiene il server)
  const slack = scheda(html, 'slack');
  assert.match(leggibile(slack), /Slack sto leggendo .* Collegata: Marta su Esempio\. Sto leggendo i messaggi: 12 su 40 Rileggi adesso Scollega/);
  assert.match(slack, /<span class="lettura-pieno w-30"><\/span>/);
  assert.doesNotMatch(slack, /data-diretta-campo|diretta-prova/);
  assert.match(slack, /data-azione="diretta-rileggi" data-id="slack" disabled/, 'mentre legge non si rilegge');
  // la posta da collegare: cosa serve, i passi, il collegamento alla pagina giusta, quattro caselle, la prova
  const posta = scheda(html, 'posta');
  assert.match(leggibile(posta), /Posta da collegare A chi scrivi e chi ti scrive.* Cosa ti serve\. Il server della posta e una «password per le app»: non la tua password di sempre\. Leggo solo mittenti, destinatari, oggetto e data, mai il testo\./);
  assert.equal(conta(posta, '<li>'), 4);
  assert.match(leggibile(posta), /Outlook\.com e Hotmail per ora no/);
  assert.deepEqual([...posta.matchAll(/data-diretta-campo="([a-z]+)"/g)].map((m) => m[1]), ['server', 'porta', 'utente', 'password']);
  assert.match(posta, /<input class="casella" id="pagina-posta-password" type="password" data-diretta-campo="password" data-serve="1" autocomplete="off"/);
  assert.match(posta, /<label class="campo-etichetta" for="pagina-posta-server">Server della posta \(IMAP\)<\/label>/);
  assert.match(posta, /data-azione="diretta-prova" data-id="posta"/);
  assert.match(posta, /<a class="bottone esterno" data-k="link" href="https:\/\/myaccount\.google\.com\/apppasswords" target="_blank" rel="noopener noreferrer">/);
  // il calendario letto: quando e quanto
  assert.match(leggibile(scheda(html, 'calendario')), /Calendario collegata .* Collegata: Lavoro\. letta 10 min fa · 31 riunioni, 12 persone Rileggi adesso Scollega/);
  // cosa ho capito: le persone, gli argomenti, provvisorio, e che sto ancora leggendo
  assert.match(t, /Cosa ho capito di te Le persone con cui lavori di più AB Ada Bianchi 14 contatti BV Bruno Verdi 9 contatti Di cosa ti occupi, a quanto vedo #progetto-alfa Revisione settimanale provvisorio L'ho capito da titoli, partecipanti e date, dal 12 feb 2026 al 12 mar 2026: si affina a ogni lettura\. Sto ancora leggendo\./);
  // gli strumenti di lavoro: niente più «in arrivo», ognuno ha la sua scheda vera, con i passi, le caselle e la prova
  assert.doesNotMatch(t, /in arrivo/);
  assert.match(t, /Gli strumenti di lavoro Il codice, gli errori, i numeri del prodotto, il sito e i server/);
  assert.deepEqual(V.STRUMENTI.map((s) => s.id).sort(), ['clarity', 'cloudwatch', 'database', 'github', 'posthog', 'sentry']);
  for (const s of V.STRUMENTI) {
    const sc = scheda(html, s.id);
    assert.ok(sc, s.id);
    assert.match(leggibile(sc), new RegExp(`Cosa ti serve\. `), s.id);
    assert.ok(conta(sc, '<li>') >= 3, `${s.id}: i passi`);
    assert.match(sc, new RegExp(`data-azione="diretta-prova" data-id="${s.id}"`), s.id);
    // a campi vuoti la prova è spenta, e le caselle che servono lo dicono ad app.js
    assert.match(sc, new RegExp(`data-azione="diretta-prova" data-id="${s.id}" disabled`), `${s.id}: spenta a campi vuoti`);
    assert.equal(conta(sc, 'data-serve="1"'), s.campi.filter((c) => !c.facoltativo).length, s.id);
    // il database non ha una pagina da aprire: ci si arriva con il proprio tunnel
    if (s.id !== 'database') assert.ok(s.link.startsWith('https://'), s.id);
    assert.ok(V.REVOCHE[s.id]?.passi.length >= 2, `${s.id}: i passi per revocare`);
  }
  // le credenziali segrete in caselle segrete
  assert.match(scheda(html, 'github'), /type="password" data-diretta-campo="token" data-serve="1"/);
  assert.match(scheda(html, 'sentry'), /data-diretta-campo="host" autocomplete="off"/, 'il server di Sentry si può lasciare vuoto');
});

test('Collega, Slack da collegare: le impostazioni dell\'app da copiare, la pagina di Slack, il codice in una casella segreta', () => {
  const d = collegate();
  d.dirette.slack = { collegata: false };
  const slack = scheda(V.vistaCollega(d, ADESSO, {}), 'slack');
  assert.match(leggibile(slack), /Premi «Copia le impostazioni dell'app» qui sotto\..*«User OAuth Token» \(comincia con xoxp-\)/);
  assert.match(slack, /data-azione="diretta-manifest"/);
  assert.match(slack, /<a class="bottone esterno" data-k="link" href="https:\/\/api\.slack\.com\/apps\?new_app=1" target="_blank" rel="noopener noreferrer">/);
  assert.match(slack, /type="password" data-diretta-campo="token"/);
  // le impostazioni anche da copiare a mano, protette come testo
  assert.match(slack, /<pre class="manifest" data-k="manifest-testo">\{\n {2}&quot;display_information&quot;: \{ &quot;name&quot;: &quot;Orsa \(sola lettura\)&quot; \}\n\}<\/pre>/);
  // copiate: il pulsante lo dice per un momento
  assert.match(V.vistaCollega(d, ADESSO, { copiate: { manifest: true } }), /<span>Copiate<\/span>/);
  // mentre la prova è in viaggio il pulsante lo dice ed è fermo; l'esito e l'errore restano sotto
  const inViaggio = scheda(V.vistaCollega(d, ADESSO, { inCorso: { 'diretta:slack': true } }), 'slack');
  assert.match(inViaggio, /data-azione="diretta-prova" data-id="slack" disabled><svg[^]*?<span>Provo il collegamento…<\/span>/);
  const sbagliata = scheda(V.vistaCollega(d, ADESSO, { errori: { 'diretta:slack': 'Slack non accetta questo codice.' } }), 'slack');
  assert.match(sbagliata, /<p class="errore" role="alert" data-k="errore">.*Slack non accetta questo codice\./);
  const riuscita = scheda(V.vistaCollega(d, ADESSO, { esiti: { 'diretta:slack': 'Slack collegato: Marta su Esempio.' } }), 'slack');
  assert.match(riuscita, /<p class="fonte-esito" role="status" data-k="esito">Slack collegato: Marta su Esempio\.<\/p>/);
  // una lettura finita male lo dice, con il motivo
  d.dirette.posta = { collegata: true, chi: 'marta@esempio.example', errore: 'La posta non risponde.' };
  assert.match(leggibile(scheda(V.vistaCollega(d, ADESSO, {}), 'posta')), /L'ultima lettura non è riuscita: La posta non risponde\./);
});

test('dopo «Scollega» la scheda mostra come togliere l\'accesso presso il servizio; Slack dice se la chiave è già revocata', () => {
  const d = collegate();
  d.dirette.slack = { collegata: false };
  d.dirette.calendario = { collegata: false };
  // senza «Scollega» appena fatto, niente passi
  for (const id of ['slack', 'posta', 'calendario']) assert.doesNotMatch(scheda(V.vistaCollega(d, ADESSO, {}), id), /data-k="revoca"/, id);
  const u = { revoche: { slack: { revocata: true }, posta: { revocata: false }, calendario: { revocata: false } } };
  const html = V.vistaCollega(d, ADESSO, u);
  const slack = leggibile(scheda(html, 'slack'));
  assert.match(slack, /La chiave è stata revocata presso Slack: non vale più\. Se non usi più l'app, puoi toglierla del tutto: 1?\s*Apri la pagina delle tue app di Slack.*«Delete App»/);
  assert.match(scheda(html, 'slack'), /<a class="bottone esterno" data-k="link-revoca" href="https:\/\/api\.slack\.com\/apps"/);
  assert.match(leggibile(scheda(V.vistaCollega(d, ADESSO, { revoche: { slack: { revocata: false } } }), 'slack')), /Non sono riuscito a revocare la chiave presso Slack\. Vale ancora finché non la togli tu:/);
  const posta = scheda(html, 'posta');
  assert.match(leggibile(posta), /Ho tolto le credenziali da questo computer\. La password per le app vale ancora finché non la togli: .*elimina quella creata per l'assistente.*iCloud/);
  assert.match(posta, /data-k="link-revoca" href="https:\/\/myaccount\.google\.com\/apppasswords"/);
  assert.match(leggibile(scheda(html, 'calendario')), /L'indirizzo segreto vale ancora finché non lo reimposti: .*premi «Reimposta»\. L'indirizzo vecchio smette di funzionare\./);
  // i passi vengono prima delle istruzioni per ricollegare, e ricollegata la fonte non si vedono più
  assert.ok(posta.indexOf('data-k="revoca"') < posta.indexOf('Cosa ti serve'));
  d.dirette.posta = { collegata: true, chi: 'marta@esempio.example' };
  assert.doesNotMatch(scheda(V.vistaCollega(d, ADESSO, u), 'posta'), /data-k="revoca"/);
});

test('i passi per revocare sono gli stessi nella pagina, nel messaggio della disinstallazione e nel README', () => {
  const iss = leggi('../windows/installabile.iss');
  const readme = leggi('../README.md');
  const messaggio = iss.slice(iss.indexOf('procedure CurUninstallStepChanged'));
  assert.match(messaggio, /usPostUninstall\) and not UninstallSilent/);
  for (const pezzo of ['api.slack.com/apps', '«Basic Information»', '«Delete App»', 'myaccount.google.com/apppasswords', '«Password specifiche per le app»', '«Indirizzo segreto in formato iCal»', '«Reimposta»', '«Reimposta i collegamenti»']) {
    assert.ok(messaggio.includes(pezzo), `disinstallazione: ${pezzo}`);
    assert.ok(readme.includes(pezzo), `README: ${pezzo}`);
    assert.ok(JSON.stringify(V.REVOCHE).includes(pezzo.replace('myaccount.google.com/apppasswords', 'password per le app').replace('api.slack.com/apps', 'app di Slack')), `pagina: ${pezzo}`);
  }
  assert.equal(V.REVOCHE.slack.link, 'https://api.slack.com/apps');
  assert.equal(V.REVOCHE.posta.link, 'https://myaccount.google.com/apppasswords');
});

test('Collega, dati di esempio: si legge a cosa servono, ma niente caselle né pulsanti; niente «cosa ho capito»', () => {
  const d = esempio();
  const html = V.vistaCollega(d, ADESSO, {});
  const t = leggibile(html);
  assert.match(t, /Qui i dati sono di esempio: Slack, posta, calendario e gli strumenti di lavoro si collegano nell'assistente con i tuoi dati\./);
  assert.equal(conta(html, '<article class="diretta '), 3 + V.STRUMENTI.length);
  assert.doesNotMatch(html, /data-diretta-campo|diretta-prova|diretta-rileggi|diretta-scollega|diretta-manifest/);
  assert.doesNotMatch(t, /Cosa ho capito/);
  assert.equal(conta(t, 'Con i dati di esempio non si collega niente di vero'), 3 + V.STRUMENTI.length);
});

test('cosa ho capito: mentre legge lo dice; senza niente dice di collegare una fonte', () => {
  const d = collegate();
  d.capito = null;
  assert.match(leggibile(V.vistaCollega(d, ADESSO, {})), /Cosa ho capito di te Sto ancora leggendo\. Appena finisce la prima lettura ti dico con chi lavori di più e di cosa ti occupi\./);
  d.dirette.slack.lettura = null;
  assert.match(leggibile(V.vistaCollega(d, ADESSO, {})), /Cosa ho capito di te Non ho ancora letto niente\. Collega almeno una fonte: dopo la prima lettura ti dico cosa ho capito\./);
});

const PROPOSTA = {
  cercato: '2026-03-12T09:10:00.000Z', finito: '2026-03-12T09:10:05.000Z', applicata: null, negati: [], saltati: [{ cosa: 'Scaricati', perche: 'il Mac non ha dato il permesso' }],
  voci: [
    { id: 'md-claude', tipo: 'md', nome: 'I tuoi md di Claude Code', gia: false, si: true, esito: null, file: 4, dove: ['~/.claude'], conti: { regole: 3, ricordi: 1, documenti: 0 } },
    { id: 'fonte-posthog', tipo: 'fonte', nome: 'PostHog', fonte: 'posthog', dove: '~/Progetti/sito/.env', nomi: ['POSTHOG_PERSONAL_API_KEY'], manca: [], altri: [], gia: false, si: true, aMano: false, esito: null },
    { id: 'gh', tipo: 'gh', nome: 'GitHub con gh', fonte: 'github', chi: 'anna-verdi', gia: false, si: true, esito: null },
    { id: 'connettore-posta', tipo: 'connettore', nome: 'Gmail', indirizzo: 'https://gmail.mcp.claude.com/mcp', programma: '', stato: 'ok', gestito: 'posta', gia: false, si: true, esito: null },
    { id: 'connettore-linear', tipo: 'connettore', nome: 'linear', indirizzo: 'https://mcp.linear.app/sse', programma: '', stato: 'ok', gestito: null, gia: false, si: false, esito: null },
    { id: 'fonte-slack', tipo: 'fonte', nome: 'Slack', fonte: 'slack', dove: '~/Progetti/chat/.env', nomi: ['SLACK_USER_TOKEN'], manca: [], altri: [], gia: false, si: false, aMano: true, esito: null },
    { id: 'fonte-sentry', tipo: 'fonte', nome: 'Sentry', fonte: 'sentry', dove: '~/Progetti/api/.env', nomi: ['SENTRY_AUTH_TOKEN'], manca: ['Slug dell\'organizzazione'], altri: [], gia: false, si: false, aMano: false, esito: null },
    { id: 'progetti', tipo: 'progetti', nome: 'I tuoi progetti', cartelle: ['sito', 'api'], quanti: 2, gia: false, si: false, esito: null },
  ],
};

test('il benvenuto: tre schermate (Claude e il cervello, mi configuro da solo, la guida); con i dati di esempio resta corto', () => {
  const d = { ...collegate(), installato: { spegniDopoOre: 3 }, claudeCode: { trovato: true, collegato: true }, configura: { avanzamento: null, proposta: null } };
  d.cervello = { ...d.cervello, acceso: false };
  const passi = [];
  for (let p = V.primoPasso(d); p; p = V.passoDopo(p, d)) passi.push(p);
  assert.deepEqual(passi, ['claude', 'configura', 'fine']);
  assert.deepEqual(V.PASSI_BENVENUTO, ['claude', 'configura', 'fine']);
  assert.equal(V.passoDopo('fine', d, -1), 'configura');
  // con i dati di esempio niente «Mi configuro da solo»: Claude e la guida
  const es = { ...esempio(), claudeCode: { trovato: false, collegato: false } };
  const diEsempio = [];
  for (let p = V.primoPasso(es); p; p = V.passoDopo(p, es)) diEsempio.push(p);
  assert.deepEqual(diEsempio, ['claude', 'fine']);
  // un server di prima (senza la voce di Claude Code): solo la guida
  assert.equal(V.primoPasso(esempio()), 'fine');
  // i passi di prima non si aprono più, nemmeno chiedendoli: stanno in Personalizza e in Collega
  for (const passo of ['ciao', 'cervello', 'nome', 'persona', 'colori', 'icona', 'home', 'scrivo', 'fonti', 'slack', 'posta', 'calendario', 'altro', 'capito']) {
    assert.equal(V.benvenuto(d, ADESSO, { benvenuto: { passo } }), '', passo);
  }
  const claude = V.benvenuto(d, ADESSO, { benvenuto: { passo: 'claude' } });
  assert.match(leggibile(claude), /^ Passo 1 di 3 Collega Claude e accendi il cervello /);
  assert.match(claude, /data-azione="benvenuto-chiudi">Più tardi/);
  assert.doesNotMatch(claude, /benvenuto-salta|benvenuto-indietro/);
  // la guida: al massimo 5 righe e «Comincia» (con il cervello partito: spento non dice «pronto», vedi benvenuto-partito)
  const fine = V.benvenuto({ ...d, cervello: { ...d.cervello, acceso: true, dal: '2026-03-12T08:59:00.000Z', vivo: true }, mac: true, barra: { acceso: true, etichetta: '⌃⌥Spazio', aParole: 'Ctrl+Opzione+Spazio' } }, ADESSO, { benvenuto: { passo: 'fine' } });
  assert.ok(conta(fine, '<li ') <= 5, 'al massimo 5 righe');
  assert.match(leggibile(fine), /Passo 3 di 3 .*Fatto: .* è pronto\. Parlami : scrivimi nella chat, o detta con il microfono accanto a «Invia»\. Da qualunque programma: ⌃⌥Spazio \(Ctrl\+Opzione\+Spazio\) apre la barra rapida\. Cosa posso fare e cosa no lo decidi tu, in «Cosa può fare»\. Le altre fonti le colleghi in «Collega»\. Nome, colori e home li cambi in «Personalizza»\. .*Comincia $/);
  assert.match(fine, /data-azione="benvenuto-fine"[^>]*>Comincia/);
  // la barra spenta non si nomina; su Windows niente microfono
  assert.doesNotMatch(leggibile(V.benvenuto({ ...d, barra: { acceso: false, etichetta: 'x' } }, ADESSO, { benvenuto: { passo: 'fine' } })), /barra rapida|microfono/);
  // con i dati di esempio la guida non parla di «Cosa può fare» (lì non c'è)
  assert.doesNotMatch(leggibile(V.benvenuto(es, ADESSO, { benvenuto: { passo: 'fine' } })), /Cosa può fare/);

  // ogni classe nuova ha la sua regola nel foglio di stile (stile.css e configura.css)
  const css = leggi('../pannello/pubblico/stile.css') + leggi('../pannello/pubblico/configura.css');
  const conProposta = { ...d, cervello: { ...d.cervello, acceso: true }, configura: { avanzamento: null, proposta: PROPOSTA } };
  const fatta = structuredClone(PROPOSTA);
  fatta.applicata = { quando: '2026-03-12T09:11:00.000Z' };
  fatta.voci[1].esito = { ok: true, messaggio: 'Fonte collegata: PostHog.', quando: '2026-03-12T09:11:00.000Z' };
  fatta.voci[1].si = false;
  fatta.voci[3].esito = { ok: false, messaggio: 'Gmail non risponde.', quando: '2026-03-12T09:11:00.000Z' };
  const html = [
    claude, fine,
    V.benvenuto({ ...d, claudeCode: { trovato: false } }, ADESSO, { benvenuto: { passo: 'claude' } }),
    V.benvenuto({ ...d, claudeCode: { trovato: true, collegato: false, altraSessione: 'Fai in modo che… --usa-questo-claude' } }, ADESSO, { benvenuto: { passo: 'claude' } }),
    V.benvenuto(conProposta, ADESSO, { benvenuto: { passo: 'configura' } }),
    V.benvenuto({ ...conProposta, configura: { avanzamento: null, proposta: fatta } }, ADESSO, { benvenuto: { passo: 'configura' } }),
    V.vistaOggi({ ...d, aspetto: { ...d.aspetto, benvenuto: { chiuso: true } } }, ADESSO, {}),
    V.vistaPersonalizza({ ...d, claudeCode: { trovato: true, collegato: true, email: 'anna@acme.example', altraSessione: 'x' } }, ADESSO, { claudeCambia: true }),
  ];
  const usate = new Set();
  for (const h of html) for (const m of h.matchAll(/\sclass="([^"]*)"/g)) for (const c of m[1].split(/\s+/).filter(Boolean)) usate.add(c);
  for (const c of ['scelta-riga', 'interruttore-grande', 'scelte-piede', 'conti-fine', 'altra-sessione', 'guida', 'riga-riprendi', 'bottone-grande']) assert.ok(usate.has(c), c);
  // appigli senza stile proprio, di Personalizza e della home (c'erano già)
  const appigli = new Set(['diretta-slack', 'diretta-posta', 'diretta-calendario', ...V.STRUMENTI.map((s) => `diretta-${s.id}`), 'sez-dirette', 'sez-capito', 'sez-strumenti', 'esterno', 'num',
    'home-vuota', 'scelta-tema', 'gruppo-colori', 'scelta-colore', 'gruppo-forme']);
  const mancanti = [...usate].filter((c) => !appigli.has(c) && !/^(sez|voce|q|r|c|w|misura|riquadro|tipo|colonne)-[a-z0-9-]+$/.test(c) && !new RegExp(`\\.${c}(?![A-Za-z0-9_-])`).test(css));
  assert.deepEqual(mancanti, []);
});

test('«Più tardi» al passo 1: in home una riga sola che riporta al benvenuto, finché il cervello non è acceso', () => {
  const d = { ...collegate(), installato: { spegniDopoOre: 3 }, claudeCode: { trovato: true, collegato: true }, configura: { avanzamento: null, proposta: null } };
  d.cervello = { ...d.cervello, acceso: false };
  const home = (dati, ui = {}) => V.vistaOggi(dati, ADESSO, ui);
  const chiuso = { ...d, aspetto: { ...d.aspetto, benvenuto: { chiuso: true } } };
  assert.equal(conta(home(chiuso), 'data-k="riprendi-benvenuto"'), 1);
  assert.match(leggibile(home(chiuso)), /Collega Claude e accendi il cervello Poi mi configuro da solo\./);
  assert.match(home(chiuso), /data-azione="benvenuto-apri"/);
  // fatto, mai chiuso, aperto adesso, o con il cervello acceso: niente riga
  assert.doesNotMatch(home({ ...d, aspetto: { ...d.aspetto, benvenuto: { fatto: true } } }), /riprendi-benvenuto/);
  assert.doesNotMatch(home({ ...d, aspetto: { ...d.aspetto, benvenuto: {} } }), /riprendi-benvenuto/);
  assert.doesNotMatch(home(chiuso, { benvenuto: { passo: 'claude' } }), /riprendi-benvenuto/);
  assert.doesNotMatch(home({ ...chiuso, cervello: { ...d.cervello, acceso: true } }), /riprendi-benvenuto/);
});

test('mai più «non c\'è, o non sei entrato» in una frase sola: nella pagina e nel programma', () => {
  for (const file of ['../pannello/pubblico/viste.js', '../pannello/pubblico/configura.js', '../pannello/server.mjs', '../lib/configura/cerca.mjs', '../lib/accensione.mjs']) {
    assert.doesNotMatch(leggi(file), /non c'è,? o non (sei|è) entrat|non c\\'è,? o non (sei|è) entrat|manca o non (sei|è) entrat/i, file);
  }
});

test('il riquadro di Slack: i messaggi diretti che aspettano una risposta, dalla lettura; ogni nome porta alla sua scheda', () => {
  const d = collegate();
  const home = { riquadri: [{ tipo: 'slack', misura: 'alto' }] };
  const html = V.vistaOggi({ ...d, aspetto: { home } }, ADESSO, {});
  const t = leggibile(html);
  // prima le bozze già pronte (dal cervello), poi chi aspetta dalla lettura diretta
  assert.match(t, /Messaggi di Slack Apri Messaggi di Slack MR Mario Rossi #acme-pilot · \d+ min fa TB Tom Baker messaggio diretto A< Ada <b>Bianchi<\/b> Messaggio diretto · 1 ora fa BV Bruno Verdi Gruppo · ieri Si aggiorna/);
  assert.match(html, /<a class="q-titolo" href="#persone\/ada%40esempio\.example">Ada &lt;b&gt;Bianchi&lt;\/b&gt;<\/a>/);
  // piccolo: quanti e chi
  const piccolo = leggibile(V.vistaOggi({ ...d, aspetto: { home: { riquadri: [{ tipo: 'slack', misura: 'piccolo' }] } } }, ADESSO, {}));
  assert.match(piccolo, /4 messaggi aspettano Mario Rossi/);
  const soloAttese = leggibile(V.vistaOggi({ ...d, bozze: [], aspetto: { home: { riquadri: [{ tipo: 'slack', misura: 'piccolo' }] } } }, ADESSO, {}));
  assert.match(soloAttese, /2 messaggi aspettano Ada <b>Bianchi<\/b>/);
  // Slack non collegato: lo dice e porta a Collega
  // (né diretto né dal cervello: nell'elenco delle fonti della configurazione Slack non c'è)
  const senza = V.vistaOggi({ ...d, bozze: [], dirette: {}, collegamenti: null, fonti: null, aspetto: { home } }, ADESSO, {});
  assert.match(leggibile(senza), /Slack non è ancora collegato\. Collegalo/);
  assert.match(senza, /<a href="#collega">Collegalo<\/a>/);
});

test('il riquadro Persone senza SBK: le persone con cui lavori di più, da quello che ho letto, dichiarato provvisorio', () => {
  const d = collegate();
  d.memoria = null;
  d.persone = [];
  const t = leggibile(V.vistaOggi({ ...d, aspetto: { home: { riquadri: [{ tipo: 'persone', misura: 'alto' }] } } }, ADESSO, {}));
  assert.match(t, /Persone Apri Persone AB Ada Bianchi 14 contatti nelle ultime settimane BV Bruno Verdi 9 contatti nelle ultime settimane Provvisorio: da quello che ho letto nelle tue fonti\./);
});

test('con i dati veri e il cervello spento la pagina non promette il brief; il riquadro delle PR solo se le PR si leggono', () => {
  const d = vero();
  const home = { riquadri: [{ tipo: 'frase', misura: 'largo' }, { tipo: 'riunioni', misura: 'grande' }, { tipo: 'pr', misura: 'largo' }] };
  const acceso = leggibile(V.vistaOggi({ ...d, aspetto: { home } }, ADESSO, {}));
  assert.match(acceso, /Più tardi .* il brief arriva \d+ minuti prima/);
  const spento = { ...d, cervello: { ...d.cervello, acceso: false }, aspetto: { home } };
  spento.riunioni = spento.riunioni.map((r) => ({ ...r, brief: null }));
  const t = leggibile(V.vistaOggi(spento, ADESSO, {}));
  assert.match(t, /Tra 12 minuti c'è « Punto settimanale con Globex »\. /);
  assert.doesNotMatch(t, /preparando il brief|il brief arriva/);
  // le PR: con prAttive falso il riquadro non si offre (e non si mostra), con vero sì; un server di prima vale come prima
  assert.ok(!V.riquadriDisponibili({ ...d, pr: [], prAttive: false }).some((r) => r.id === 'pr'));
  assert.ok(V.riquadriDisponibili({ ...d, pr: [], prAttive: true }).some((r) => r.id === 'pr'));
  assert.ok(V.riquadriDisponibili({ ...d, pr: [] }).some((r) => r.id === 'pr'));
  assert.doesNotMatch(V.vistaOggi({ ...d, pr: [], prAttive: false, aspetto: { home } }, ADESSO, {}), /Le tue PR/);
});

test('Collega sta nella barra, fra Chat e Personalizza, e si apre dall\'indirizzo', () => {
  assert.deepEqual(V.VISTE.map((v) => v.id), ['oggi', 'rispondere', 'task', 'persone', 'rete', 'chat', 'collega', 'scrivo', 'sumisura', 'personalizza']);
  assert.ok(V.NOMI_VISTE.includes('collega'));
  assert.equal(V.vista('collega', vero(), ADESSO, {}), V.vistaCollega(vero(), ADESSO, {}));
  assert.match(V.barra(vero(), ADESSO, 'collega'), /<li class="voce-collega"><a class="voce" href="#collega" aria-current="page">/);
  // a cervello spento la barra dice chi rilegge Slack, posta e calendario: il pannello stesso
  const d = collegate();
  d.cervello = { acceso: false };
  assert.match(leggibile(V.barra(d, ADESSO, 'oggi')), /cervello spento · rileggo io Slack e il calendario/);
  d.dirette = {};
  assert.match(leggibile(V.barra(d, ADESSO, 'oggi')), /cervello spento · le fonti non si rileggono/);
});

test('i riquadri degli strumenti di lavoro: solo se collegati; con il riassunto i numeri, piccoli e grandi; senza dicono perché', () => {
  const d = collegate();
  const strumenti = ['sentry', 'posthog', 'clarity', 'cloudwatch'];
  // non collegati: nel catalogo non ci sono
  assert.deepEqual(V.riquadriDisponibili(d).filter((r) => strumenti.includes(r.id)), []);
  d.dirette.sentry = { collegata: true, chi: 'Studio', letta: '2026-03-12T09:00:00.000Z', riassunto: {
    nonRisolti: 3, piuDi: false, nuovi: 1, problemi: [{ titolo: 'TypeError: <b>prezzo</b>', progetto: 'sito', volte: 42, persone: 7, ultimaVolta: '2026-03-12T08:30:00.000Z', link: 'https://studio.sentry.io/issues/1/' }, { titolo: 'Vecchio', link: 'javascript:alert(1)' }] } };
  d.dirette.posthog = { collegata: true, chi: 'Sito', riassunto: { progetto: 'Sito', giorni: [{ giorno: '2026-03-11', utenti: 10, pagine: 30, eventi: 90 }, { giorno: '2026-03-12', utenti: 4, pagine: 9, eventi: 20 }], settimana: { utenti: 12, pagine: 39, eventi: 110 } } };
  d.dirette.clarity = { collegata: true, chi: 'Progetto', riassunto: { sessioni: 250, utenti: 180, segnali: { clicRabbia: { sessioni: 5, percentuale: 2 }, clicMorti: null }, pagine: [{ indirizzo: 'esempio.example/prezzi', visite: 90 }] } };
  d.dirette.cloudwatch = { collegata: true, chi: 'AWS (eu-west-1)', riassunto: { regione: 'eu-west-1', inAllarme: 1, completo: true, conteggi: { allarme: 1, ok: 8, datiInsufficienti: 0, tutti: 9 }, allarmi: [{ nome: 'cpu-alta', tipo: 'metrica', stato: 'ALARM', dal: '2026-03-12T08:00:00.000Z', motivo: 'Threshold Crossed', metrica: 'AWS/EC2 CPUUtilization' }] } };
  assert.deepEqual(V.riquadriDisponibili(d).filter((r) => strumenti.includes(r.id)).map((r) => r.id), strumenti);
  const testoDi = (tipo, misura) => leggibile(V.contenutoRiquadro(tipo, misura, d, ADESSO));
  // Sentry: il titolo è testo (niente HTML), un link non https non diventa un collegamento
  const sentry = V.contenutoRiquadro('sentry', 'largo', d, ADESSO);
  assert.match(leggibile(sentry), /3 problemi aperti, 1 nuovo nelle ultime 24 ore TypeError: <b>prezzo<\/b> sito · 42 volte · 7 persone · 48 min fa Vecchio/);
  assert.match(sentry, /href="https:\/\/studio\.sentry\.io\/issues\/1\/" target="_blank" rel="noopener noreferrer"/);
  assert.doesNotMatch(sentry, /javascript:|<b>/);
  assert.match(testoDi('sentry', 'piccolo'), /^ 3 problemi aperti 1 nuovo nelle ultime 24 ore $/);
  assert.match(testoDi('posthog', 'alto'), /Sito · ultimi 7 giorni Persone: 12 Pagine viste: 39 Eventi: 110/);
  assert.match(testoDi('posthog', 'piccolo'), /^ 12 persone in 7 giorni 4 oggi $/);
  assert.match(testoDi('posthog', 'pieno'), /12 mar 2026 4 persone · 9 pagine viste 11 mar 2026 10 persone · 30 pagine viste/);
  assert.match(testoDi('clarity', 'alto'), /250 visite, 180 persone nelle ultime 24 ore Clic di rabbia: 5 2% delle visite Le pagine più viste esempio\.example\/prezzi 90 visite/);
  assert.match(testoDi('clarity', 'piccolo'), /^ 250 visite nelle ultime 24 ore 5 con clic di rabbia $/);
  assert.match(testoDi('cloudwatch', 'largo'), /1 allarme suona in eu-west-1 cpu-alta AWS\/EC2 CPUUtilization · scattato 1 ora fa/);
  assert.match(testoDi('cloudwatch', 'piccolo'), /^ 1 allarme suona cpu-alta $/);
  d.dirette.cloudwatch.riassunto = { ...d.dirette.cloudwatch.riassunto, inAllarme: 0, allarmi: [] };
  assert.match(testoDi('cloudwatch', 'largo'), /Nessun allarme suona in eu-west-1\. 9 allarmi controllati\./);
  // collegato ma non ancora letto, o letto male, o scollegato: lo dice
  d.dirette.sentry = { collegata: true, riassunto: null, lettura: { fatti: 0, totale: 1, fase: 'problemi' } };
  assert.match(testoDi('sentry', 'largo'), /Sto leggendo Sentry…/);
  d.dirette.sentry = { collegata: true, riassunto: null, errore: 'Sentry non risponde.' };
  assert.match(testoDi('sentry', 'largo'), /L'ultima lettura di Sentry non è riuscita\./);
  d.dirette.sentry = { collegata: false };
  assert.match(testoDi('sentry', 'largo'), /Sentry non è collegato\. Collegalo/);
  // nella pagina Collega, la riga di ognuno dice cosa ha letto
  d.dirette.posthog.letta = '2026-03-12T09:08:00.000Z';
  assert.match(leggibile(scheda(V.vistaCollega(d, ADESSO, {}), 'posthog')), /Collegata: Sito\. letto 10 min fa · 12 persone e 39 pagine viste in 7 giorni Rileggi adesso Scollega/);
  // ogni classe dei riquadri ha la sua regola nel foglio di stile
  const css = leggi('../pannello/pubblico/stile.css');
  for (const c of ['strumento-elenco', 'strumento-voce', 'strumento-titolo']) assert.match(css, new RegExp(`\\.${c}[\\s,{]`), c);
});
