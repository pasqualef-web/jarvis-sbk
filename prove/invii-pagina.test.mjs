// Prove della pagina di «Come mando i messaggi» (in «Cosa può fare», permessi.js) e di «Inviati da me» (inviati.js):
// funzioni pure chiamate con oggetti di dati, niente browser. Persone, indirizzi e testi INVENTATI. In fondo una prova
// con la forma vera dei dati, prodotta da lib/invii.mjs e lib/permessi.mjs in una cartella temporanea.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as V from '../pannello/pubblico/viste.js';
import {
  INVIARE_IN_AUTOMATICO, NEGATO_SEMPRE, SPIEGAZIONI, SPIEGAZIONI_INVII, inviiDi, negatoSempre, vistaPermessi,
} from '../pannello/pubblico/permessi.js';
import { azioneInviati, contoAllaRovescia, inviiInAttesa, secondiCheMancano, vistaInviati } from '../pannello/pubblico/inviati.js';
import * as libInvii from '../lib/invii.mjs';
import { accoda, annullaInvio, inviiPerLaPagina, inviiPuliti } from '../lib/invii.mjs';
import { permessiPerLaPagina, salvaPermessi } from '../lib/permessi.mjs';
import { cartellaTemporanea } from './aiuti.mjs';

process.env.TZ = 'Europe/Rome';

const leggi = (relativo) => readFileSync(fileURLToPath(new URL(relativo, import.meta.url)), 'utf8');
const ADESSO = '2026-12-03T10:00:00.000Z';
const ms = (iso) => Date.parse(iso);
const ENTITA = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" };
const leggibile = (html) => html.replace(/<[^>]*>/g, ' ').replace(/&(amp|lt|gt|quot|#39);/g, (e) => ENTITA[e]).replace(/\s+/g, ' ');
const conta = (html, pezzo) => html.split(pezzo).length - 1;
const LIMITI = { attesa: { base: 2, minimo: 1, massimo: 60 }, tetto: { base: 20, minimo: 1, massimo: 200 }, domini: 20, conversazioni: 20 };

/** «Come mando i messaggi» come lo manda permessiPerLaPagina. */
function invii({ automatico = false, slack = false, posta = false, commenti = false, domini = [], conversazioni = [], slackConChiave = true, attesaMinuti = 2, tetto = 20, possibili = {}, limiti = {} } = {}) {
  const perche = { slack: '', posta: '', commenti: 'Il task manager non è collegato in «Collega».', ...possibili };
  const canale = (id, nome, acceso) => ({ id, nome, acceso, possibile: !perche[id], perche: perche[id] });
  return {
    automatico, slack, posta, commenti, domini, conversazioni, slackConChiave, attesaMinuti, tetto,
    canali: [canale('slack', 'Slack', slack), canale('posta', 'Posta', posta), canale('commenti', 'Commenti ai task', commenti)],
    limiti: { ...LIMITI, ...limiti },
  };
}

/** I dati della pagina con i dati veri: «Cosa può fare» con gli invii scelti, e «Inviati da me». */
function dati(scelte = {}, inviati = null) {
  return {
    modo: 'vero',
    adesso: ADESSO,
    permessi: {
      // queste prove sono di prima dei freni: valgono con i freni accesi (spenti: prove/freni.test.mjs)
      freni: { acceso: true },
      file: { acceso: false, cartelle: [] },
      disco: { acceso: false, possibile: false, perche: 'Su questo computer non c\'è.', mac: false, radici: [], chiuso: [], verita: '', tenuteChiuse: [], massimoChiuse: 50 },
      bozze: { acceso: false },
      task: { acceso: true, taskManager: true },
      invii: invii(scelte),
      dove: '/Utenti/anna/dati/permessi.json',
      massimoCartelle: 20,
    },
    invii: inviati,
  };
}

const ATTESA_SLACK = {
  id: 'inv_attesa0001', canale: 'slack', nomeCanale: 'Slack', destinatari: ['C0TEAM1234'],
  testo: 'Ciao a tutti,\nla riunione di domani slitta alle 11.\nAnna',
  perche: 'Me l\'hai chiesto in chat: avvisare il canale del team.',
  origine: { tipo: 'ordine', id: 'ord_1', descrizione: 'il tuo messaggio «avvisa il team che domani slitta»' },
  chiesto: '2026-12-03T09:59:00.000Z', parte: '2026-12-03T10:01:05.000Z', inviato: null, annullato: null,
  stato: 'in-attesa', bozza: null, secondi: 65,
};
const PRONTO_POSTA = {
  id: 'inv_pronto0001', canale: 'posta', nomeCanale: 'Posta', destinatari: ['marco@acme.example', 'giulia@acme.example'],
  testo: 'Oggetto: report\n\nEcco il report.', perche: 'Il report del lunedì.',
  origine: { tipo: 'su-misura', id: 'm_abcdefgh', descrizione: 'l\'adattamento su misura che hai approvato («il lunedì manda il report»)' },
  chiesto: '2026-12-03T09:55:00.000Z', parte: '2026-12-03T09:57:00.000Z', inviato: null, annullato: null,
  stato: 'pronto', bozza: null, secondi: null,
};
const STORIA = [
  { id: 'inv_bozza00001', canale: 'posta', nomeCanale: 'Posta', destinatari: ['cliente@fuori.example'], testo: 'Gentile cliente…', perche: 'Risposta al cliente.',
    origine: { tipo: 'ordine', id: 'ord_2', descrizione: 'il tuo messaggio «rispondi al cliente»' }, chiesto: '2026-12-03T09:40:00.000Z', parte: null, inviato: null, annullato: null,
    stato: 'bozza', bozza: 'cliente@fuori.example non è fra i domini dei tuoi colleghi (acme.example)', secondi: null },
  { id: 'inv_annul00001', canale: 'slack', nomeCanale: 'Slack', destinatari: ['D0MARCO123'], testo: 'Ti giro il file.', perche: 'Me l\'hai chiesto.',
    origine: { tipo: 'ordine', id: 'ord_3', descrizione: 'il tuo messaggio «scrivi a Marco»' }, chiesto: '2026-12-03T09:20:00.000Z', parte: '2026-12-03T09:22:00.000Z', inviato: null, annullato: '2026-12-03T09:21:00.000Z',
    stato: 'annullato', bozza: null, secondi: null },
  { id: 'inv_partito001', canale: 'commenti', nomeCanale: 'Commenti ai task', destinatari: ['WV-12'], testo: 'Fatto, chiudo.', perche: 'Me l\'hai chiesto.',
    origine: { tipo: 'ordine', id: 'ord_4', descrizione: 'il tuo messaggio «commenta WV-12»' }, chiesto: '2026-12-03T08:00:00.000Z', parte: '2026-12-03T08:02:00.000Z', inviato: '2026-12-03T08:02:10.000Z', annullato: null,
    stato: 'inviato', bozza: null, secondi: null },
];
const INVIATI = { automatico: true, inAttesa: [ATTESA_SLACK, PRONTO_POSTA], storia: STORIA, oggi: { slack: 3, posta: 0, commenti: 1 }, tetto: 20 };

// ───────────────────────────── «Come mando i messaggi» in «Cosa può fare» ─────────────────────────────

test('«Come mando i messaggi» in Manuale: le due scelte, Manuale premuto, nessun canale né riquadro; il negato sempre dice «invii tu»', () => {
  const html = vistaPermessi(dati(), ADESSO, {});
  assert.match(html, /<section class="sezione sez-permessi-invii" data-k="permessi-invii" id="permessi-invii"><h2 class="titolo-sezione">Come mando i messaggi<\/h2>/);
  assert.match(html, /<button type="button" class="invii-scelta" aria-pressed="true" data-k="invii-manuale" data-azione="permessi-invii-manuale">/);
  assert.match(html, /<button type="button" class="invii-scelta" aria-pressed="false" data-k="invii-automatico" data-azione="permessi-invii-automatico">/);
  assert.ok(leggibile(html).includes(SPIEGAZIONI_INVII.manuale));
  // in Manuale niente canali, niente domini, niente sì
  assert.doesNotMatch(html, /permessi-invii-canale|permessi-invii-automatico-si|permessi-dominio|permessi-attesa/);
  // prima di «Cosa resta negato sempre», dopo «Aggiornare i miei task»
  assert.ok(html.indexOf('sez-permessi-task') < html.indexOf('sez-permessi-invii'));
  assert.ok(html.indexOf('sez-permessi-invii') < html.indexOf('sez-permessi-sempre'));
  const sempre = /<ul class="permessi-sempre" data-k="sempre">([\s\S]*?)<\/ul>/.exec(html)[1];
  assert.ok(leggibile(sempre).includes(NEGATO_SEMPRE[0]));
  assert.ok(!leggibile(sempre).includes(INVIARE_IN_AUTOMATICO));
  // le spiegazioni di bozze e task restano quelle di sempre
  assert.ok(leggibile(html).includes(SPIEGAZIONI.bozze[1]));
  assert.ok(leggibile(html).includes(SPIEGAZIONI.task[1]));
});

test('Automatico si accende solo dal riquadro del passo: il primo clic lo apre, il sì sta lì e dice cosa vuol dire', () => {
  const chiuso = vistaPermessi(dati(), ADESSO, { permessi: { passoAutomatico: false } });
  assert.doesNotMatch(chiuso, /automatico-passo|permessi-invii-automatico-si/);
  const passo = vistaPermessi(dati({ attesaMinuti: 3, tetto: 15 }), ADESSO, { permessi: { passoAutomatico: true } });
  const riquadro = /<div class="permessi-passo" role="group" aria-label="Passare ad Automatico" data-k="automatico-passo">[\s\S]*?<\/div><\/div>/.exec(passo)?.[0];
  assert.ok(riquadro, 'il riquadro del passo');
  assert.match(riquadro, /data-azione="permessi-invii-automatico-si"[^>]*><svg[\s\S]*?<span>Sì, passa ad Automatico<\/span>/);
  assert.match(riquadro, /data-azione="permessi-invii-automatico-annulla"/);
  const t = leggibile(riquadro);
  // la verità, semplice: solo i canali accesi, solo i colleghi, l'attesa con «Annulla», pannello spento, tetto, allegati
  assert.match(t, /solo nei canali che accendi tu, uno per uno/);
  assert.match(t, /Passare ad Automatico non accende nessun canale/);
  assert.match(t, /Mando solo ai tuoi colleghi: su Slack nelle conversazioni che scegli tu in «Dove posso mandare da solo» oppure, con la chiave di Slack, alle persone del tuo stesso spazio di lavoro, non agli ospiti e mai in una conversazione condivisa con un'altra azienda; per email solo agli indirizzi dei domini che scrivi in «I miei colleghi»/);
  assert.match(t, /nemmeno per un adattamento «Su misura»/);
  assert.match(t, /aspetta 3 minuti qui nel pannello, in «Inviati da me», con il testo intero, a chi va e il tasto «Annulla»/);
  assert.match(t, /Con il pannello spento non parte niente/);
  assert.match(t, /Al massimo 15 invii al giorno per canale: oltre, il messaggio resta una bozza\. Niente allegati\./);
  assert.match(t, /Accendere un canale vale dalla prossima accensione del cervello; spegnerlo, o tornare a Manuale, vale subito/);
  assert.match(SPIEGAZIONI_INVII.automatico(1, 20)[3], /aspetta 1 minuto qui/);
  // fermo mentre la richiesta viaggia
  assert.match(vistaPermessi(dati(), ADESSO, { permessi: { passoAutomatico: true }, inCorso: { 'permessi:invii-modo': true } }), /data-azione="permessi-invii-automatico-si" disabled><svg[\s\S]*?<span>Passo…<\/span>/);
  // in Automatico il riquadro non c'è più: Automatico è premuto, Manuale torna con un clic
  const auto = vistaPermessi(dati({ automatico: true }), ADESSO, { permessi: { passoAutomatico: true } });
  assert.doesNotMatch(auto, /automatico-passo|permessi-invii-automatico-si/);
  assert.match(auto, /aria-pressed="true" data-k="invii-automatico"/);
  assert.match(auto, /aria-pressed="false" data-k="invii-manuale" data-azione="permessi-invii-manuale">/);
});

test('app.js manda «capito» solo dal sì dei riquadri: Automatico e ogni canale; Manuale e spegnere sono un clic', () => {
  const app = leggi('../pannello/pubblico/app.js');
  const corpo = /function azioneInvii\(azione, bersaglio, id\) \{([\s\S]*?)\n\}\n/.exec(app)?.[1];
  assert.ok(corpo, 'azioneInvii in app.js');
  // `capito: true` tre volte sole, ognuna nel ramo del sì: Automatico, un canale, una conversazione di Slack (TAPPA D)
  assert.equal(conta(corpo, 'capito: true'), 3);
  assert.match(corpo, /case 'permessi-invii-automatico-si':\s*salvaPermessi\('permessi:invii-modo', \{ azione: 'invii-modo', automatico: true, capito: true \}/);
  assert.match(corpo, /case 'permessi-invii-canale-si':\s*if \(canale\) salvaPermessi\(`permessi:invii-canale:\$\{canale\}`, \{ azione: 'invii-canale', canale, acceso: true, capito: true \}/);
  assert.equal(conta(corpo, 'automatico: true'), 1);
  assert.equal(conta(corpo, 'acceso: true'), 1);
  // il primo clic su Automatico e su un canale spento apre solo il riquadro
  assert.match(corpo, /p\.passoAutomatico = azione === 'permessi-invii-automatico';/);
  assert.match(corpo, /p\.passoCanale = canale;/);
  // tornare a Manuale e spegnere: un clic, senza capito
  assert.match(corpo, /\{ azione: 'invii-modo', automatico: false \}/);
  assert.equal(conta(corpo, "{ azione: 'invii-canale', canale, acceso: false }"), 2);
  // i canali sono solo quelli tre
  assert.match(app, /const CANALI_INVII = \['slack', 'posta', 'commenti'\];/);
  // domini, attesa e tetto vanno a /api/permessi con le azioni del server
  for (const azione of ['invii-dominio-aggiungi', 'invii-dominio-togli', 'invii-attesa', 'invii-tetto']) assert.ok(corpo.includes(`azione: '${azione}'`), azione);
  assert.match(app, /const risposta = await api\('\/api\/permessi', corpo\);/);
});

test('in Automatico: i tre canali, ognuno con il suo interruttore e il suo riquadro; un canale che qui non c\'è dice perché, senza interruttore', () => {
  const scelte = { automatico: true, slack: true, posta: false, domini: ['acme.example'] };
  const html = vistaPermessi(dati(scelte), ADESSO, {});
  assert.match(html, /<button type="button" class="interruttore" role="switch" aria-checked="true" data-k="interruttore-invii-slack" data-azione="permessi-invii-canale" data-id="slack">/);
  assert.match(html, /<button type="button" class="interruttore" role="switch" aria-checked="false" data-k="interruttore-invii-posta" data-azione="permessi-invii-canale" data-id="posta">/);
  // commenti: il task manager non è collegato → il perché, niente interruttore
  assert.doesNotMatch(html, /interruttore-invii-commenti|data-id="commenti"/);
  const commenti = /<li class="scrivo-voce invii-canale" data-k="canale-commenti">([\s\S]*?)<\/li>/.exec(html)[1];
  assert.match(leggibile(commenti), /Commenti ai task Il task manager non è collegato in «Collega»\./);
  assert.match(leggibile(html), /Acceso: qui mando da solo ai tuoi colleghi\. Se l'hai appena acceso, vale dalla prossima accensione del cervello\./);
  assert.match(leggibile(html), /Spento: qui preparo solo bozze\./);
  assert.match(html, /<a href="#inviati">Inviati da me<\/a>/);
  // nessun riquadro finché non si preme l'interruttore spento
  assert.doesNotMatch(html, /canale-passo|permessi-invii-canale-si/);

  // il riquadro di un canale: uno solo, quello premuto, con le sue frasi e il suo sì
  const posta = vistaPermessi(dati(scelte), ADESSO, { permessi: { passoCanale: 'posta' } });
  assert.equal(conta(posta, 'data-k="canale-passo"'), 1);
  const riquadro = /<li class="scrivo-voce invii-canale" data-k="canale-posta">([\s\S]*?)<\/li>/.exec(posta)[1];
  assert.match(riquadro, /data-k="canale-passo"/);
  assert.match(riquadro, /data-azione="permessi-invii-canale-si" data-id="posta"><svg[\s\S]*?<span>Sì, accendi la posta<\/span>/);
  assert.match(riquadro, /data-azione="permessi-invii-canale-annulla" data-id="posta"/);
  assert.match(leggibile(riquadro), /soltanto agli indirizzi dei domini che scrivi in «I miei colleghi», anche in copia/);
  assert.match(leggibile(riquadro), /Ogni invio aspetta 2 minuti in «Inviati da me», dove lo puoi annullare, e al massimo 20 al giorno\. Accenderlo vale dalla prossima accensione del cervello; spegnerlo vale subito\./);
  // quello di Slack ha le sue frasi
  const slack = vistaPermessi(dati({ ...scelte, slack: false }), ADESSO, { permessi: { passoCanale: 'slack' } });
  assert.match(leggibile(slack), /nelle conversazioni che scegli tu qui sotto, in «Dove posso mandare da solo», e con la chiave di Slack di sola lettura controllo anche che non ci siano ospiti/);
  assert.match(leggibile(slack), /senza la chiave no, perché non so di chi è il messaggio/);
  assert.match(slack, /<span>Sì, accendi Slack<\/span>/);
  // un canale già acceso non apre riquadri: si spegne con un clic sull'interruttore
  assert.doesNotMatch(vistaPermessi(dati(scelte), ADESSO, { permessi: { passoCanale: 'slack' } }), /canale-passo/);
  // un canale che non c'è non apre riquadri nemmeno se lo si chiede
  assert.doesNotMatch(vistaPermessi(dati(scelte), ADESSO, { permessi: { passoCanale: 'commenti' } }), /canale-passo/);
  // acceso nel file ma qui adesso non c'è: il perché e solo «Spegnilo», niente interruttore
  const sparito = vistaPermessi(dati({ ...scelte, possibili: { slack: 'Slack non è collegato «con Claude» in «Collega».' } }), ADESSO, {});
  assert.doesNotMatch(sparito, /interruttore-invii-slack/);
  assert.match(sparito, /data-azione="permessi-invii-canale-spegni" data-id="slack"/);
  assert.match(leggibile(sparito), /Slack non è collegato «con Claude» in «Collega»\./);
});

test('in Automatico: «I miei colleghi» (senza domini la posta resta bozza), l\'attesa e il tetto', () => {
  const senza = vistaPermessi(dati({ automatico: true, posta: true }), ADESSO, { permessi: { dominio: 'acme' } });
  assert.match(leggibile(senza), /I miei colleghi/);
  assert.match(leggibile(senza), /Nessun dominio: finché l'elenco è vuoto, ogni email resta una bozza\./);
  assert.match(leggibile(senza), /Non hai scritto domini in «I miei colleghi»: finché l'elenco è vuoto, ogni email resta una bozza\./);
  assert.match(senza, /<input class="casella" id="permessi-dominio" type="text"[^>]*data-permessi-campo="dominio"[^>]*value="acme">/);
  assert.match(senza, /data-azione="permessi-invii-dominio-aggiungi"/);

  const con = vistaPermessi(dati({ automatico: true, posta: true, domini: ['acme.example', 'acme-group.example'], attesaMinuti: 5, tetto: 30 }), ADESSO, {
    permessi: { tetto: '31' }, esiti: { 'permessi:invii-attesa': 'Attesa: 5 minuti.' }, errori: { 'permessi:invii-tetto': 'Il tetto è un numero intero.' },
  });
  assert.match(con, /data-azione="permessi-invii-dominio-togli" data-id="acme\.example"/);
  assert.match(con, /data-azione="permessi-invii-dominio-togli" data-id="acme-group\.example"/);
  assert.match(leggibile(con), /@acme\.example/);
  assert.doesNotMatch(con, /nessun-dominio|posta-senza-domini/);
  assert.match(con, /<input class="casella casella-numero" id="permessi-attesa" type="number" inputmode="numeric" step="1" min="1" max="60" data-permessi-campo="attesa" value="5">/);
  // il tetto scritto e non ancora salvato resta quello scritto
  assert.match(con, /id="permessi-tetto" type="number" inputmode="numeric" step="1" min="1" max="200" data-permessi-campo="tetto" value="31">/);
  assert.match(con, /data-azione="permessi-invii-attesa"/);
  assert.match(con, /data-azione="permessi-invii-tetto"/);
  assert.match(con, /role="status" data-k="esito">Attesa: 5 minuti\.<\/p>/);
  assert.match(con, /role="alert" data-k="errore">[\s\S]*?Il tetto è un numero intero\./);
  // pieni: niente casella per aggiungerne altri
  const pieni = vistaPermessi(dati({ automatico: true, domini: Array.from({ length: 20 }, (_, i) => `d${i}.example`) }), ADESSO, {});
  assert.doesNotMatch(pieni, /id="permessi-dominio"/);
  assert.match(leggibile(pieni), /Ci sono già 20 domini/);
});

test('«Cosa resta negato sempre» dice la verità per il modo scelto; bozze e commenti anche', () => {
  assert.deepEqual(negatoSempre(false), NEGATO_SEMPRE);
  assert.equal(negatoSempre(true)[0], INVIARE_IN_AUTOMATICO);
  assert.deepEqual(negatoSempre(true).slice(1), NEGATO_SEMPRE.slice(1));
  assert.match(INVIARE_IN_AUTOMATICO, /^Inviare a nome tuo fuori dai canali che hai acceso, a chi non è un tuo collega, con allegati, oltre il tetto del giorno o senza l'attesa che puoi annullare: lì preparo solo bozze\.$/);

  const html = vistaPermessi(dati({ automatico: true, commenti: true, possibili: { commenti: '' } }), ADESSO, {});
  const sempre = leggibile(/<ul class="permessi-sempre" data-k="sempre">([\s\S]*?)<\/ul>/.exec(html)[1]);
  assert.ok(sempre.includes(INVIARE_IN_AUTOMATICO));
  assert.ok(!sempre.includes('preparo solo bozze, invii tu'));
  // soldi, la cartella dei dati e le chiavi, cambiare queste scelte: restano
  assert.match(sempre, /Soldi: pagamenti, banche, account pubblicitari/);
  assert.match(sempre, /chiavi e credenziali/);
  assert.match(sempre, /Cambiare queste scelte: le cambi solo tu, da qui\./);
  // le bozze non promettono più «inviare resta negato sempre»; i commenti accesi passano dalle regole degli invii
  const t = leggibile(html);
  assert.ok(!t.includes(SPIEGAZIONI.bozze[1]));
  assert.ok(t.includes(SPIEGAZIONI.bozzeAutomatico));
  assert.ok(!t.includes(SPIEGAZIONI.task[1]));
  assert.ok(t.includes(SPIEGAZIONI.taskCommenti));
  assert.match(SPIEGAZIONI.taskCommenti, /Cancellare un task resta negato sempre/);
  // Automatico con i commenti spenti: la frase dei task resta quella di sempre
  assert.ok(leggibile(vistaPermessi(dati({ automatico: true }), ADESSO, {})).includes(SPIEGAZIONI.task[1]));
});

test('«Come mando i messaggi» non c\'è con i dati di esempio, né con un server che non lo manda', () => {
  const esempio = vistaPermessi({ modo: 'esempio', permessi: null, invii: INVIATI }, ADESSO, {});
  assert.match(esempio, /vale solo con i tuoi dati veri/);
  assert.doesNotMatch(esempio, /invii|Automatico|inv_/);
  const vecchio = dati();
  delete vecchio.permessi.invii;
  const html = vistaPermessi(vecchio, ADESSO, {});
  assert.doesNotMatch(html, /sez-permessi-invii|invii-scelta/);
  assert.ok(leggibile(html).includes(NEGATO_SEMPRE[0]));
  // la forma una sola: quello che manca vale «spento, qui non c'è»
  const vuoto = inviiDi({});
  assert.equal(vuoto.letto, true);
  assert.equal(vuoto.automatico, false);
  assert.deepEqual(vuoto.canali.map((c) => [c.id, c.acceso, c.possibile]), [['slack', false, false], ['posta', false, false], ['commenti', false, false]]);
  assert.equal(inviiDi(null).letto, false);
});

// ───────────────────────────── TAPPA D: «Dove posso mandare da solo» (Slack) ─────────────────────────────

const SENZA_CHIAVE = 'Senza la chiave di Slack non posso controllare chi c\'è in queste conversazioni: mettici solo conversazioni con i tuoi colleghi. Se in un canale c\'è o entra un ospite o un cliente, il messaggio lo legge anche lui.';
const CONVERSAZIONI = [{ id: 'C0TEAM1234', nome: '#team' }, { id: 'D0MARCO123', nome: null }, { id: 'G0GRUPPO12', nome: 'Gruppo progetto' }];
const PERCHE_SLACK_SENZA = 'Per mandare da solo su Slack ho due strade: scegli qui sotto le conversazioni dove posso farlo («Dove posso mandare da solo»), oppure collega in «Collega» la chiave di Slack di sola lettura. Finché non c\'è nessuna delle due, preparo solo bozze.';
const dalla = (html, da, a) => html.slice(html.indexOf(da), a ? html.indexOf(a) : undefined);
const riquadroConversazione = (html) => /<div class="permessi-passo" role="group" aria-label="Aggiungere una conversazione di Slack" data-k="conversazione-passo">[\s\S]*?<\/div><\/div>/.exec(html)?.[0];
const corpoDi = (app, etichetta) => new RegExp(`case '${etichetta}':([\\s\\S]*?)\\n {4}case `).exec(app)?.[1];

test('«Dove posso mandare da solo» c\'è solo in Automatico, nella scheda di Slack, anche quando Slack qui non è ancora possibile', () => {
  // Manuale: niente, anche se il file ha già delle conversazioni e il riquadro risultasse aperto
  for (const html of [vistaPermessi(dati({ conversazioni: CONVERSAZIONI }), ADESSO, { permessi: { passoConversazione: true } }), vistaPermessi(dati(), ADESSO, {})]) {
    assert.doesNotMatch(html, /dove-slack|Dove posso mandare da solo|permessi-conversazione|permessi-invii-conversazione|C0TEAM1234/);
  }
  // Automatico con Slack possibile: il blocco sta nella scheda di Slack, una volta sola
  const html = vistaPermessi(dati({ automatico: true, slack: true }), ADESSO, {});
  assert.equal(conta(html, 'data-k="dove-slack"'), 1);
  const slack = dalla(html, 'data-k="canale-slack"', 'data-k="canale-posta"');
  assert.match(slack, /<div class="invii-dove" data-k="dove-slack"><p class="mini-titolo" data-k="titolo-dove-slack">Dove posso mandare da solo<\/p>/);
  assert.match(slack, /<input class="casella" id="permessi-conversazione-link" type="text" maxlength="500"[^>]*data-permessi-campo="conversazione-link"[^>]*value="">/);
  assert.match(slack, /<input class="casella" id="permessi-conversazione-nome" type="text" maxlength="60"[^>]*data-permessi-campo="conversazione-nome"[^>]*value="">/);
  assert.match(leggibile(slack), /Link o identificativo della conversazione/);
  assert.match(leggibile(slack), /Un nome per riconoscerla/);
  assert.match(slack, /data-azione="permessi-invii-conversazione-apri"><svg[\s\S]*?<span>Aggiungi…<\/span>/);
  // elenco vuoto, con la chiave: vale il controllo con la chiave, in qualunque conversazione
  assert.match(leggibile(slack), /Nessuna conversazione scelta: finché l'elenco è vuoto, su Slack mando ai tuoi colleghi in qualunque conversazione, dopo aver controllato chi c'è con la chiave di Slack\./);

  // Automatico senza chiave e senza conversazioni: Slack qui non è possibile (il perché del server), il blocco c'è lo stesso
  const senza = vistaPermessi(dati({ automatico: true, slackConChiave: false, possibili: { slack: PERCHE_SLACK_SENZA } }), ADESSO, {});
  assert.doesNotMatch(senza, /interruttore-invii-slack/);
  const scheda = dalla(senza, 'data-k="canale-slack"', 'data-k="canale-posta"');
  assert.ok(leggibile(scheda).includes(PERCHE_SLACK_SENZA));
  assert.match(scheda, /data-k="dove-slack"/);
  assert.match(scheda, /data-azione="permessi-invii-conversazione-apri"/);
  assert.match(leggibile(scheda), /Nessuna conversazione scelta: senza la chiave di Slack, finché l'elenco è vuoto, su Slack preparo solo bozze\./);
  // le altre schede non ce l'hanno
  assert.doesNotMatch(dalla(senza, 'data-k="canale-posta"', 'data-k="titolo-colleghi"'), /dove-slack|conversazione/);

  // le caselle scritte restano al ridisegno (le tiene app.js in ui.permessi)
  const scritte = vistaPermessi(dati({ automatico: true, slack: true }), ADESSO, { permessi: { conversazioneLink: 'https://acme.slack.com/archives/C0NUOVO123', conversazioneNome: '#nuovo' } });
  assert.match(scritte, /id="permessi-conversazione-link"[^>]*value="https:\/\/acme\.slack\.com\/archives\/C0NUOVO123">/);
  assert.match(scritte, /id="permessi-conversazione-nome"[^>]*value="#nuovo">/);
});

test('senza la chiave di Slack la frase esatta sta accanto all\'elenco e nel riquadro; con la chiave non c\'è', () => {
  assert.equal(SPIEGAZIONI_INVII.conversazioni.senzaChiave, SENZA_CHIAVE);
  // la stessa di lib/invii.mjs, se lib la esporta
  if ('SENZA_CHIAVE_SLACK' in libInvii) assert.equal(libInvii.SENZA_CHIAVE_SLACK, SENZA_CHIAVE);

  const senza = vistaPermessi(dati({ automatico: true, slack: true, slackConChiave: false, conversazioni: CONVERSAZIONI }), ADESSO, {});
  assert.equal(conta(leggibile(senza), SENZA_CHIAVE), 1);
  assert.match(senza, /<p class="invii-senza-chiave" data-k="senza-chiave">Senza la chiave di Slack non posso controllare chi c&#39;è in queste conversazioni/);
  // accanto all'elenco: dopo il titolo, subito prima delle conversazioni
  assert.ok(senza.indexOf('data-k="titolo-dove-slack"') < senza.indexOf('data-k="senza-chiave"'));
  assert.ok(senza.indexOf('data-k="senza-chiave"') < senza.indexOf('data-k="conversazioni"'));
  // anche a elenco vuoto, prima di aggiungerne una
  assert.equal(conta(leggibile(vistaPermessi(dati({ automatico: true, slackConChiave: false }), ADESSO, {})), SENZA_CHIAVE), 1);
  // e nel riquadro del passo
  const passo = vistaPermessi(dati({ automatico: true, slack: true, slackConChiave: false, conversazioni: CONVERSAZIONI }), ADESSO, { permessi: { passoConversazione: true } });
  assert.equal(conta(leggibile(passo), SENZA_CHIAVE), 2);
  assert.ok(leggibile(riquadroConversazione(passo)).includes(SENZA_CHIAVE));

  // con la chiave: mai, né accanto all'elenco né nel riquadro
  for (const ui of [{}, { permessi: { passoConversazione: true } }]) {
    const con = vistaPermessi(dati({ automatico: true, slack: true, slackConChiave: true, conversazioni: CONVERSAZIONI }), ADESSO, ui);
    assert.ok(!leggibile(con).includes(SENZA_CHIAVE));
    assert.doesNotMatch(con, /invii-senza-chiave|data-k="senza-chiave"/);
  }
  // un server che non dice se c'è la chiave vale «senza»: la pagina avvisa invece di promettere un controllo
  const dubbio = dati({ automatico: true, slack: true });
  delete dubbio.permessi.invii.slackConChiave;
  assert.equal(conta(leggibile(vistaPermessi(dubbio, ADESSO, {})), SENZA_CHIAVE), 1);
  assert.equal(inviiDi({}).slackConChiave, false);
  assert.deepEqual(inviiDi({}).conversazioni, []);
  assert.equal(inviiDi({}).limiti.conversazioni, 20);
});

test('aggiungere una conversazione è un passo esplicito: «Aggiungi…» e Invio aprono solo il riquadro, «capito» parte solo dal sì', () => {
  const scelte = { automatico: true, slack: true, conversazioni: CONVERSAZIONI, attesaMinuti: 3 };
  // senza il riquadro aperto: nessun sì nella pagina
  const chiuso = vistaPermessi(dati(scelte), ADESSO, { permessi: { passoConversazione: false } });
  assert.doesNotMatch(chiuso, /conversazione-passo|permessi-invii-conversazione-si/);
  assert.match(chiuso, /data-azione="permessi-invii-conversazione-apri"/);
  // il riquadro: cosa vuol dire, il sì e Annulla; «Aggiungi…» non c'è più finché è aperto
  const aperto = vistaPermessi(dati(scelte), ADESSO, { permessi: { passoConversazione: true } });
  assert.equal(conta(aperto, 'data-k="conversazione-passo"'), 1);
  assert.doesNotMatch(aperto, /data-azione="permessi-invii-conversazione-apri"/);
  const riquadro = riquadroConversazione(aperto);
  assert.ok(riquadro, 'il riquadro del passo');
  assert.match(riquadro, /<button type="button" class="bottone" data-k="permessi-invii-conversazione-si" data-azione="permessi-invii-conversazione-si"><svg[\s\S]*?<span>Sì, aggiungi<\/span><\/button>/);
  assert.match(riquadro, /data-azione="permessi-invii-conversazione-annulla"><span>Annulla<\/span>/);
  const t = leggibile(riquadro);
  assert.match(t, /Prima di aggiungerla, leggi cosa vuol dire\./);
  assert.match(t, /In questa conversazione, con Slack acceso, potrò mandare da solo messaggi a nome tuo: li legge chiunque ci sia dentro\./);
  assert.match(t, /prima aspetta 3 minuti in «Inviati da me», dove lo puoi annullare/);
  assert.match(t, /Da quando l'elenco non è vuoto, su Slack mando da solo soltanto nelle conversazioni dell'elenco: in tutte le altre preparo solo bozze\./);
  // il riquadro sta sotto le caselle, dentro «Dove posso mandare da solo»
  assert.ok(aperto.indexOf('id="permessi-conversazione-nome"') < aperto.indexOf('data-k="conversazione-passo"'));
  // fermo mentre la richiesta viaggia
  assert.match(vistaPermessi(dati(scelte), ADESSO, { permessi: { passoConversazione: true }, inCorso: { 'permessi:invii-conversazione': true } }),
    /data-azione="permessi-invii-conversazione-si" disabled><svg[\s\S]*?<span>Aggiungo…<\/span>/);
  // la frase del server e l'errore restano sotto
  const esiti = vistaPermessi(dati(scelte), ADESSO, { esiti: { 'permessi:invii-conversazione': 'Aggiunta: #nuovo.' }, errori: { 'permessi:invii-conversazione': 'Questo non è un link di Slack.' } });
  const nuova = dalla(esiti, 'data-k="nuova-conversazione"', 'data-k="canale-posta"');
  assert.match(nuova, /role="status" data-k="esito">Aggiunta: #nuovo\.<\/p>/);
  assert.match(nuova, /role="alert" data-k="errore">[\s\S]*?Questo non è un link di Slack\./);

  // app.js: il sì è l'unico che manda `capito`, con il link e il nome scritti
  const app = leggi('../pannello/pubblico/app.js');
  const corpo = /function azioneInvii\(azione, bersaglio, id\) \{([\s\S]*?)\n\}\n/.exec(app)[1];
  assert.match(corpo, /case 'permessi-invii-conversazione-si': \{[\s\S]*?salvaPermessi\('permessi:invii-conversazione', \{ azione: 'invii-conversazione-aggiungi', link, nome, capito: true \}/);
  assert.equal(conta(app, "azione: 'invii-conversazione-aggiungi'"), 1);
  assert.equal(conta(app, "'permessi-invii-conversazione-si'"), 1);
  // «Aggiungi…» apre solo il riquadro: niente rete, niente capito (senza link o senza nome, la frase e basta)
  const apri = corpoDi(corpo, 'permessi-invii-conversazione-apri');
  assert.ok(apri, 'il ramo di «Aggiungi…»');
  assert.doesNotMatch(apri, /salvaPermessi|capito|api\(/);
  assert.match(apri, /if \(!link\) stato\.ui\.errori\['permessi:invii-conversazione'\] = [^\n]*\n\s*else if \(!nome\) stato\.ui\.errori\['permessi:invii-conversazione'\] = [^\n]*\n\s*else p\.passoConversazione = true;/);
  const annulla = corpoDi(corpo, 'permessi-invii-conversazione-annulla');
  assert.match(annulla, /p\.passoConversazione = false;/);
  assert.doesNotMatch(annulla, /salvaPermessi|capito/);
  // Invio nel nome apre il riquadro, non il sì
  assert.match(app, /if \(casella instanceof HTMLInputElement && casella\.dataset\.permessiCampo === 'conversazione-nome'\) \{\s*evento\.preventDefault\(\);\s*azionePermessi\('permessi-invii-conversazione-apri', casella\);/);
  // le caselle scritte non si perdono al ridisegno; il riquadro parte chiuso e si chiude tornando a Manuale
  assert.match(app, /stato\.ui\.permessi\[casella\.dataset\.permessiCampo === 'conversazione-link' \? 'conversazioneLink' : 'conversazioneNome'\] = casella\.value;/);
  assert.match(app, /passoConversazione: false, conversazioneLink: '', conversazioneNome: ''/);
  assert.match(corpoDi(corpo, 'permessi-invii-manuale'), /p\.passoConversazione = false;/);
});

test('l\'elenco delle conversazioni: nome scritto, ID in piccolo, «Togli» con l\'id in un clic; sotto, «solo in queste»', () => {
  const html = vistaPermessi(dati({ automatico: true, slack: true, conversazioni: CONVERSAZIONI }), ADESSO, {
    inCorso: { 'permessi:invii-conversazione-togli:G0GRUPPO12': true }, errori: { 'permessi:invii-conversazione-togli:D0MARCO123': 'Non riesco a toglierla.' },
  });
  const elenco = /<ul class="invii-conversazioni" data-k="conversazioni">([\s\S]*?)<\/ul>/.exec(html)[1];
  // nell'ordine in cui sono arrivate
  const posti = CONVERSAZIONI.map((c) => elenco.indexOf(`data-k="conversazione-${c.id}"`));
  assert.ok(posti.every((p) => p >= 0) && posti[0] < posti[1] && posti[1] < posti[2], String(posti));
  assert.match(elenco, /<li class="invii-conversazione" data-k="conversazione-C0TEAM1234"><p class="invii-conversazione-nome">#team <span class="invii-conversazione-id">C0TEAM1234<\/span><\/p>/);
  // senza nome: solo l'ID
  assert.match(elenco, /<p class="invii-conversazione-nome"><span class="invii-conversazione-id">D0MARCO123<\/span><\/p>/);
  // «Togli» con l'id; fermo mentre viaggia; l'errore accanto
  assert.match(elenco, /<button type="button" class="bottone bottone-quieto" data-k="permessi-invii-conversazione-togli" data-azione="permessi-invii-conversazione-togli" data-id="C0TEAM1234"><svg[\s\S]*?<span>Togli<\/span><\/button>/);
  assert.match(elenco, /data-azione="permessi-invii-conversazione-togli" data-id="G0GRUPPO12" disabled><svg[\s\S]*?<span>Tolgo…<\/span>/);
  assert.match(/data-k="conversazione-D0MARCO123">([\s\S]*?)<\/li>/.exec(elenco)[1], /role="alert" data-k="errore">[\s\S]*?Non riesco a toglierla\./);
  // sotto l'elenco, in parole semplici
  assert.match(html, /<\/ul><p class="discreto" data-k="conversazioni-solo">Su Slack mando da solo soltanto in queste conversazioni: in tutte le altre preparo solo bozze\.<\/p>/);
  assert.doesNotMatch(html, /nessuna-conversazione/);

  // app.js: un clic, l'id e basta, senza passo né capito
  const app = leggi('../pannello/pubblico/app.js');
  assert.match(app, /case 'permessi-invii-conversazione-togli':\s*if \(id\) salvaPermessi\(`permessi:invii-conversazione-togli:\$\{id\}`, \{ azione: 'invii-conversazione-togli', id \}\);\s*return;/);
});

test('al massimo 20 conversazioni: con 20 niente caselle né «Aggiungi…», e la pagina dice che il massimo è 20', () => {
  const venti = Array.from({ length: 20 }, (_, i) => ({ id: `C0CANALE${String(i).padStart(2, '0')}`, nome: `#canale-${i}` }));
  for (const ui of [{}, { permessi: { passoConversazione: true } }]) {
    const pieno = vistaPermessi(dati({ automatico: true, slack: true, conversazioni: venti }), ADESSO, ui);
    assert.equal(conta(pieno, 'data-azione="permessi-invii-conversazione-togli"'), 20);
    assert.doesNotMatch(pieno, /permessi-conversazione-link|permessi-conversazione-nome|permessi-invii-conversazione-apri|permessi-invii-conversazione-si|conversazione-passo/);
    assert.match(pieno, /<p class="discreto" data-k="conversazioni-piene">Il massimo è 20 conversazioni: togline una per aggiungerne un&#39;altra\.<\/p>/);
  }
  // con 19 si aggiunge ancora
  const diciannove = vistaPermessi(dati({ automatico: true, slack: true, conversazioni: venti.slice(1) }), ADESSO, {});
  assert.match(diciannove, /id="permessi-conversazione-link"/);
  assert.match(diciannove, /data-azione="permessi-invii-conversazione-apri"/);
  assert.doesNotMatch(diciannove, /conversazioni-piene/);
  // il massimo è quello del server
  const tre = vistaPermessi(dati({ automatico: true, slack: true, conversazioni: CONVERSAZIONI, limiti: { conversazioni: 3 } }), ADESSO, {});
  assert.match(leggibile(tre), /Il massimo è 3 conversazioni/);
  assert.doesNotMatch(tre, /id="permessi-conversazione-link"/);
});

test('nome e ID delle conversazioni restano testo: niente HTML dal file, dalle caselle o dalle frasi del server', () => {
  const ostile = { id: 'C0"><img src=x onerror=alert(1)>', nome: '<script>alert(1)</script>' };
  const html = vistaPermessi(dati({ automatico: true, slack: true, slackConChiave: false, conversazioni: [ostile, { id: 'C0TEAM1234', nome: '<b>team</b>' }] }), ADESSO, {
    permessi: { passoConversazione: true, conversazioneLink: '"><script>x</script>', conversazioneNome: '<img src=y>' },
    esiti: { 'permessi:invii-conversazione': '<i>ok</i>' }, errori: { 'permessi:invii-conversazione-togli:C0TEAM1234': '<u>no</u>' },
  });
  assert.doesNotMatch(html, /<script|<img|<b>|<i>|<u>/);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt; <span class="invii-conversazione-id">C0&quot;&gt;&lt;img src=x onerror=alert\(1\)&gt;<\/span>/);
  assert.match(html, /data-id="C0&quot;&gt;&lt;img src=x onerror=alert\(1\)&gt;"/);
  assert.match(html, /data-k="conversazione-C0&quot;&gt;&lt;img src=x onerror=alert\(1\)&gt;"/);
  assert.match(html, /value="&quot;&gt;&lt;script&gt;x&lt;\/script&gt;"/);
  assert.ok(leggibile(html).includes('<script>alert(1)</script>'));
});

// ───────────────────────────── «Inviati da me» ─────────────────────────────

test('«Inviati da me»: chi aspetta con canale, destinatari, testo intero, perché, da dove nasce, il conto alla rovescia e «Annulla» con l\'id', () => {
  const d = dati({ automatico: true, slack: true, posta: true, domini: ['acme.example'] }, INVIATI);
  const html = vistaInviati(d, ADESSO, {});
  const attesa = /<li class="scrivo-voce inviati-voce inviati-in-attesa" data-k="invio-inv_attesa0001">([\s\S]*?)<\/li>/.exec(html)[1];
  assert.match(attesa, /<span class="etichetta etichetta-canale">Slack<\/span>/);
  assert.match(attesa, /<span class="inviati-conto num" data-k="conto">Parte tra 1:05<\/span>/);
  assert.match(attesa, /<span class="inviati-cosa">Conversazione di Slack:<\/span> C0TEAM1234/);
  // il testo intero, con i suoi a capo
  assert.ok(attesa.includes('<p class="inviati-testo" data-k="testo">Ciao a tutti,\nla riunione di domani slitta alle 11.\nAnna</p>'));
  assert.match(leggibile(attesa), /Perché: Me l'hai chiesto in chat: avvisare il canale del team\./);
  assert.match(leggibile(attesa), /Nasce da: il tuo messaggio «avvisa il team che domani slitta»/);
  assert.match(attesa, /<button type="button" class="bottone" data-k="inviati-annulla" data-azione="inviati-annulla" data-id="inv_attesa0001"><svg[\s\S]*?<span>Annulla<\/span><\/button>/);
  // pronto: l'attesa è finita, ma finché non è partito si annulla ancora
  const pronto = /data-k="invio-inv_pronto0001">([\s\S]*?)<\/li>/.exec(html)[1];
  assert.match(leggibile(pronto), /L'attesa è finita: sta partendo\./);
  assert.match(leggibile(pronto), /A: marco@acme\.example, giulia@acme\.example/);
  assert.match(pronto, /data-azione="inviati-annulla" data-id="inv_pronto0001"/);
  assert.match(html, /<h2 class="titolo-sezione">Aspettano di partire <span class="conta num">2<\/span><\/h2>/);
  assert.match(leggibile(html), /Con il pannello spento non parte niente/);

  // il conto scende con l'orologio della pagina, a partire dall'ora della risposta del server
  assert.match(vistaInviati(d, ms(ADESSO) + 5000, {}), /Parte tra 1:00</);
  assert.match(vistaInviati(d, ms(ADESSO) + 64200, {}), /Parte tra 0:01</);
  assert.match(leggibile(vistaInviati(d, ms(ADESSO) + 70000, {})), /L'attesa è finita: parte a momenti\./);
  assert.equal(secondiCheMancano({ secondi: 65 }, ms(ADESSO), ms(ADESSO) + 2500), 63);
  assert.equal(secondiCheMancano({ secondi: 65 }, NaN, ms(ADESSO)), 65);
  assert.equal(secondiCheMancano({ secondi: null }, ms(ADESSO), ms(ADESSO)), null);
  assert.equal(contoAllaRovescia(3600), '60:00');
  assert.equal(contoAllaRovescia(9), '0:09');
  assert.equal(inviiInAttesa(d), 2);
  assert.equal(inviiInAttesa(dati({}, { ...INVIATI, inAttesa: [] })), 0);

  // mentre «Annulla» viaggia il pulsante è fermo; un errore resta accanto all'invio, la frase del server in cima
  const ferma = vistaInviati(d, ADESSO, { inCorso: { 'inviati:annulla:inv_attesa0001': true }, errori: { 'inviati:annulla:inv_pronto0001': 'Troppo tardi: questo invio è già partito.' }, esiti: { inviati: 'Annullato: non parte.' } });
  assert.match(ferma, /data-id="inv_attesa0001" disabled><svg[\s\S]*?<span>Annullo…<\/span>/);
  assert.match(/data-k="invio-inv_pronto0001">([\s\S]*?)<\/li>/.exec(ferma)[1], /role="alert" data-k="errore">[\s\S]*?Troppo tardi: questo invio è già partito\./);
  assert.match(ferma, /<\/header><p class="fonte-esito" role="status" data-k="esito">Annullato: non parte\.<\/p>/);
});

test('«Inviati da me»: su Slack la conversazione si legge «nome (ID)», o solo l\'ID se il nome manca, in attesa e nella storia', () => {
  const conDove = {
    ...INVIATI,
    inAttesa: [{ ...ATTESA_SLACK, dove: { id: 'C0TEAM1234', nome: '#team' } }, { ...ATTESA_SLACK, id: 'inv_attesa0002', destinatari: ['D0MARCO123'], dove: { id: 'D0MARCO123', nome: null } }],
    storia: [
      { ...STORIA[1], dove: { id: 'D0MARCO123', nome: 'Marco' } },
      { ...STORIA[1], id: 'inv_annul00002', dove: { id: 'G0GRUPPO12' } },
      // un'altra conversazione senza `dove` (un invio di prima): restano i destinatari
      { ...STORIA[1], id: 'inv_annul00003' },
      // `dove` vale solo per Slack: la posta resta con i suoi indirizzi
      { ...STORIA[0], dove: { id: 'C0ALTRO123', nome: 'non conta' } },
    ],
  };
  const html = vistaInviati(dati({ automatico: true, slack: true, posta: true, domini: ['acme.example'] }, conDove), ADESSO, {});
  const voce = (k) => new RegExp(`data-k="${k}">([\\s\\S]*?)<\\/li>`).exec(html)[1];
  assert.match(voce('invio-inv_attesa0001'), /<span class="inviati-cosa">Conversazione di Slack:<\/span> #team \(C0TEAM1234\)<\/p>/);
  assert.match(voce('invio-inv_attesa0002'), /<span class="inviati-cosa">Conversazione di Slack:<\/span> D0MARCO123<\/p>/);
  assert.match(voce('storia-inv_annul00001'), /<span class="inviati-cosa">Conversazione di Slack:<\/span> Marco \(D0MARCO123\)<\/p>/);
  assert.match(voce('storia-inv_annul00002'), /<span class="inviati-cosa">Conversazione di Slack:<\/span> G0GRUPPO12<\/p>/);
  assert.match(voce('storia-inv_annul00003'), /<span class="inviati-cosa">Conversazione di Slack:<\/span> D0MARCO123<\/p>/);
  assert.match(voce('storia-inv_bozza00001'), /<span class="inviati-cosa">A:<\/span> cliente@fuori\.example<\/p>/);
  assert.doesNotMatch(html, /non conta|C0ALTRO123/);
  // un nome ostile resta testo
  const ostile = vistaInviati(dati({ automatico: true, slack: true }, { ...INVIATI, inAttesa: [{ ...ATTESA_SLACK, dove: { id: 'C0TEAM1234', nome: '<script>alert(1)</script>' } }], storia: [] }), ADESSO, {});
  assert.doesNotMatch(ostile, /<script/);
  assert.match(ostile, /Conversazione di Slack:<\/span> &lt;script&gt;alert\(1\)&lt;\/script&gt; \(C0TEAM1234\)<\/p>/);
});

test('«Inviati da me»: oggi rispetto al tetto per canale, poi la storia dalla più recente, con il perché delle bozze', () => {
  const d = dati({ automatico: true, slack: true, posta: true, domini: ['acme.example'] }, INVIATI);
  const t = leggibile(vistaInviati(d, ADESSO, {}));
  assert.match(t, /Slack: 3 partiti su 20 , 1 aspetta/);
  assert.match(t, /Posta: 0 partiti su 20 , 1 aspetta/);
  assert.match(t, /Commenti ai task: 1 partito su 20 · spento: qui preparo solo bozze/);
  assert.match(t, /Il tetto è di 20 invii al giorno per canale, e conta anche quelli che aspettano\. Oltre, il messaggio resta una bozza\./);
  const html = vistaInviati(d, ADESSO, {});
  // la storia: com'è finita, quando, e il perché di una bozza; l'ordine è quello del server (dalla più recente)
  assert.match(html, /<h2 class="titolo-sezione">Partiti, annullati e bozze <span class="conta num">3<\/span><\/h2>/);
  const posti = ['inv_bozza00001', 'inv_annul00001', 'inv_partito001'].map((id) => html.indexOf(`data-k="storia-${id}"`));
  assert.ok(posti.every((p) => p > 0) && posti[0] < posti[1] && posti[1] < posti[2], String(posti));
  const bozza = /data-k="storia-inv_bozza00001">([\s\S]*?)<\/li>/.exec(html)[1];
  assert.match(bozza, /<span class="etichetta etichetta-provvisoria">rimasto bozza<\/span><span class="inviati-quando num">10:40<\/span>/);
  assert.match(leggibile(bozza), /Non è partito: cliente@fuori\.example non è fra i domini dei tuoi colleghi \(acme\.example\)\. Se vuoi, lo mandi tu\./);
  assert.match(leggibile(bozza), /Gentile cliente…/);
  const annullato = /data-k="storia-inv_annul00001">([\s\S]*?)<\/li>/.exec(html)[1];
  assert.match(annullato, /<span class="etichetta etichetta-contorno">annullato da te<\/span><span class="inviati-quando num">10:21<\/span>/);
  const partito = /data-k="storia-inv_partito001">([\s\S]*?)<\/li>/.exec(html)[1];
  assert.match(partito, /<span class="etichetta etichetta-verde">inviato<\/span><span class="inviati-quando num">09:02<\/span>/);
  assert.match(leggibile(partito), /Sul task: WV-12/);
  // nella storia non si annulla niente
  assert.doesNotMatch(/data-k="inviati-storia">[\s\S]*$/.exec(html)[0], /data-azione="inviati-annulla"/);
  // niente nella storia: lo dice
  assert.match(leggibile(vistaInviati(dati({ automatico: true, slack: true }, { ...INVIATI, inAttesa: [], storia: [] }), ADESSO, {})), /Niente che aspetta\..*Ancora niente: qui restano i messaggi partiti/);
});

test('«Inviati da me» con i dati di esempio non mostra niente, nemmeno se arrivasse; Manuale lo dice e porta a «Cosa può fare»', () => {
  const esempio = vistaInviati({ modo: 'esempio', adesso: ADESSO, invii: INVIATI }, ADESSO, {});
  assert.match(leggibile(esempio), /L'invio automatico c'è solo con i tuoi dati veri\./);
  assert.doesNotMatch(esempio, /inv_|C0TEAM1234|riunione di domani|acme|data-azione="inviati-annulla"|scrivo-voce/);
  assert.equal(inviiInAttesa({ modo: 'esempio', adesso: ADESSO, invii: INVIATI }), 0);
  // un server di prima (senza modo) vale come esempio
  assert.doesNotMatch(vistaInviati({ invii: INVIATI }, ADESSO, {}), /inv_/);
  // dati veri, ma adesso non si leggono
  assert.match(leggibile(vistaInviati(dati({}, null), ADESSO, {})), /Adesso non riesco a leggere gli invii\./);
  // Manuale, niente da mostrare: lo dice e porta a «Cosa può fare»
  const manuale = vistaInviati(dati({}, { automatico: false, inAttesa: [], storia: [], oggi: { slack: 0, posta: 0, commenti: 0 }, tetto: 20 }), ADESSO, {});
  assert.match(leggibile(manuale), /Sei su Manuale: preparo le bozze e invii tu\./);
  assert.match(manuale, /<a href="#permessi">Cosa può fare<\/a>/);
  assert.doesNotMatch(manuale, /sez-inviati/);
  // Manuale con la storia di prima: la nota, e la storia resta
  const prima = vistaInviati(dati({}, { ...INVIATI, automatico: false, inAttesa: [] }), ADESSO, {});
  assert.match(leggibile(prima), /Sei su Manuale: da adesso non mando niente da solo\./);
  assert.match(prima, /data-k="storia-inv_partito001"/);
  // Automatico senza canali accesi: lo dice
  assert.match(leggibile(vistaInviati(dati({ automatico: true }, INVIATI), ADESSO, {})), /Sei su Automatico, ma nessun canale è acceso/);
  // voci storte non passano
  const storte = vistaInviati(dati({ automatico: true, slack: true }, { ...INVIATI, inAttesa: [{ ...ATTESA_SLACK, id: '../x' }, { ...ATTESA_SLACK, stato: 'boh' }, null, 'x'], storia: [] }), ADESSO, {});
  assert.doesNotMatch(storte, /data-azione="inviati-annulla"/);
});

test('«Annulla» manda { azione: annulla, id } a /api/invii con gli attrezzi di app.js; la frase del server va in cima', async () => {
  const chiamate = [];
  const stato = { ui: { esiti: { inviati: 'vecchia' }, errori: {}, inCorso: {} } };
  let fatto = null;
  const esegui = (nome, lavoro) => {
    chiamate.push(['esegui', nome]);
    fatto = lavoro();
    return fatto;
  };
  const api = async (percorso, corpo) => {
    chiamate.push([percorso, corpo]);
    return { ok: true, messaggio: 'Annullato: non parte. Lo trovi in «Inviati da me», fra quelli annullati.', invii: INVIATI };
  };
  azioneInviati('inviati-annulla', { dataset: { id: 'inv_attesa0001' } }, { stato, api, esegui });
  await fatto;
  assert.deepEqual(chiamate, [['esegui', 'inviati:annulla:inv_attesa0001'], ['/api/invii', { azione: 'annulla', id: 'inv_attesa0001' }]]);
  assert.equal(stato.ui.esiti.inviati, 'Annullato: non parte. Lo trovi in «Inviati da me», fra quelli annullati.');
  // un id storto o un'azione che non c'è: niente
  chiamate.length = 0;
  azioneInviati('inviati-annulla', { dataset: { id: 'inv_x"><b>' } }, { stato, api, esegui });
  azioneInviati('inviati-manda', { dataset: { id: 'inv_attesa0001' } }, { stato, api, esegui });
  assert.deepEqual(chiamate, []);
});

test('«Inviati da me» nella barra solo con i dati veri, dopo «Cosa può fare»; app.js la disegna con inviati.js, che non tocca DOM né rete', () => {
  const barra = V.barra(dati(), ADESSO, 'inviati');
  assert.match(barra, /<li class="voce-inviati"><a class="voce" href="#inviati" aria-current="page"><svg[\s\S]*?<span class="voce-nome">Inviati da me<\/span><\/a><\/li>/);
  assert.ok(barra.indexOf('href="#permessi"') < barra.indexOf('href="#inviati"'));
  assert.doesNotMatch(V.barra({ modo: 'esempio' }, ADESSO, 'oggi'), /href="#inviati"/);
  assert.ok(V.NOMI_VISTE.includes('inviati'));

  const app = leggi('../pannello/pubblico/app.js');
  assert.match(app, /import \{ azioneInviati, inviiInAttesa, vistaInviati \} from '\.\/inviati\.js';/);
  assert.match(app, /return nome === 'inviati' \? vistaInviati\(stato\.dati, ora, stato\.ui\) : V\.vista\(nome, stato\.dati, ora, stato\.ui\);/);
  assert.match(app, /if \(azione\.startsWith\('inviati-'\)\) \{\s*azioneInviati\(azione, bersaglio, \{ stato, api, esegui \}\);/);
  // il conto alla rovescia: ogni secondo, solo sulla pagina e solo se qualcosa aspetta
  assert.match(app, /const OGNI_SECONDO = 1000;/);
  assert.match(app, /if \(!document\.hidden && stato\.vista === 'inviati' && stato\.dati && inviiInAttesa\(stato\.dati\) > 0\) disegna\(\);\s*\}, OGNI_SECONDO\);/);

  const inviati = leggi('../pannello/pubblico/inviati.js').replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.doesNotMatch(inviati, /\b(document|window|fetch|localStorage|innerHTML|navigator|XMLHttpRequest)\b/);
  assert.deepEqual([...inviati.matchAll(/^\s*import\s[\s\S]*?from\s+'([^']+)'/gm)].map((m) => m[1]), ['./viste.js']);
});

test('ogni classe delle due pagine ha il suo stile; testi ostili restano testo', () => {
  const ostile = '<img src=x onerror=alert(1)>';
  const brutti = dati({ automatico: true, slack: true, domini: [`x${ostile}`], possibili: { commenti: `<script>alert(1)</script>` } }, {
    ...INVIATI,
    inAttesa: [{ ...ATTESA_SLACK, testo: ostile, perche: '<b>perché</b>', destinatari: ['"><script>x</script>'], origine: { descrizione: '<i>da</i>' } }],
    storia: [{ ...STORIA[0], bozza: '<u>bozza</u>', nomeCanale: '<s>canale</s>' }],
  });
  const pagine = [
    vistaPermessi(brutti, ADESSO, { permessi: { passoCanale: 'posta', dominio: ostile } }),
    vistaPermessi(dati(), ADESSO, { permessi: { passoAutomatico: true } }),
    vistaPermessi(dati({ automatico: true, posta: true }), ADESSO, { esiti: { 'permessi:invii-modo': 'ok' }, errori: { 'permessi:invii-dominio': 'no' } }),
    vistaPermessi(dati({ automatico: true, slack: true, possibili: { slack: 'non qui' } }), ADESSO, {}),
    vistaInviati(brutti, ADESSO, { esiti: { inviati: ostile }, errori: { 'inviati:annulla:inv_attesa0001': ostile } }),
    vistaInviati(dati({ automatico: true, slack: true, posta: true }, INVIATI), ADESSO, {}),
    vistaInviati(dati({}, { ...INVIATI, automatico: false, inAttesa: [], storia: [] }), ADESSO, {}),
    vistaInviati(dati({ automatico: true }, INVIATI), ADESSO, {}),
    vistaInviati({ modo: 'esempio' }, ADESSO, {}),
    vistaInviati(dati({}, null), ADESSO, {}),
    // TAPPA D: «Dove posso mandare da solo», con e senza chiave, con il riquadro, vuoto e pieno
    vistaPermessi(dati({ automatico: true, slack: true, slackConChiave: false, conversazioni: CONVERSAZIONI }), ADESSO, {
      permessi: { passoConversazione: true }, errori: { 'permessi:invii-conversazione-togli:C0TEAM1234': 'no', 'permessi:invii-conversazione': 'no' }, esiti: { 'permessi:invii-conversazione': 'ok' },
    }),
    vistaPermessi(dati({ automatico: true, possibili: { slack: 'non qui' } }), ADESSO, {}),
    vistaPermessi(dati({ automatico: true, slack: true, conversazioni: Array.from({ length: 20 }, (_, i) => ({ id: `C0CANALE${String(i).padStart(2, '0')}`, nome: null })) }), ADESSO, {}),
  ];
  for (const html of pagine.slice(0, 1).concat(pagine[4])) assert.doesNotMatch(html, /<img|<script|<b>|<i>|<u>|<s>/);
  const css = leggi('../pannello/pubblico/stile.css');
  const usate = new Set();
  for (const html of pagine) for (const m of html.matchAll(/\sclass="([^"]*)"/g)) for (const c of m[1].split(/\s+/).filter(Boolean)) usate.add(c);
  // le sezioni di «Cosa può fare» senza regola propria sono appigli (come nelle prove di permessi)
  const mancanti = [...usate].filter((c) => !/^sez-permessi-(file|bozze|task|dove)$/.test(c) && !new RegExp(`\\.${c}(?![A-Za-z0-9_-])`).test(css));
  assert.deepEqual(mancanti, []);
  for (const c of ['invii-scelta', 'invii-modo', 'invii-canale', 'casella-numero', 'sez-permessi-invii', 'inviati-in-attesa', 'inviati-testo', 'inviati-conto', 'inviati-perche-bozza', 'inviati-oggi', 'voce-inviati',
    'invii-dove', 'invii-senza-chiave', 'invii-conversazioni', 'invii-conversazione', 'invii-conversazione-nome', 'invii-conversazione-id', 'invii-dove-nuova']) {
    assert.ok(usate.has(c) || c === 'voce-inviati', c);
    assert.match(css, new RegExp(`\\.${c}(?![A-Za-z0-9_-])`), c);
  }
});

// ───────────────────────────── la forma vera dei dati ─────────────────────────────

test('con la forma vera di lib/invii.mjs e lib/permessi.mjs: Automatico con Slack acceso, un invio che aspetta, uno annullato, una bozza', (t) => {
  const cartella = cartellaTemporanea(t, 'jarvis-sbk-invii-pagina-');
  const adesso = new Date(ADESSO);
  salvaPermessi(cartella, (s) => {
    s.freni.acceso = true;
    s.invii.automatico = true;
    s.invii.slack = true;
    s.invii.domini = ['acme.example'];
  }, adesso);
  const possibili = {
    slack: { strumento: 'mcp__slack__slack_send_message', perche: '' },
    posta: { strumento: null, perche: 'La posta non è collegata «con Claude» in «Collega»: è il connettore con cui mando.' },
    commenti: { strumento: null, perche: 'Il task manager non è collegato in «Collega».' },
  };
  const permessi = permessiPerLaPagina({ modo: 'vero', cartellaDati: cartella }, { disco: { possibile: false, perche: 'no' }, possibili });
  const scelte = inviiPuliti(permessi.invii);
  const origine = { tipo: 'ordine', id: 'ord_1', descrizione: 'il tuo messaggio «avvisa il team»' };
  const invio = (testo, extra = {}) => ({ canale: 'slack', strumento: possibili.slack.strumento, argomenti: { channel_id: 'C0TEAM1234', message: testo }, destinatari: ['C0TEAM1234'], testo, perche: 'Me l\'hai chiesto.', origine, ...extra });
  const annullato = accoda(cartella, invio('Primo'), scelte, new Date(ms(ADESSO) - 60000));
  accoda(cartella, invio('Con una chiave', { bozza: 'nel testo c\'è una chiave o una password' }), scelte, new Date(ms(ADESSO) - 30000));
  const attesa = accoda(cartella, invio('Ultimo, aspetta'), scelte, adesso);
  assert.equal(annullaInvio(cartella, annullato.id, new Date(ms(ADESSO) - 50000)), 'annullato');
  const d = { modo: 'vero', adesso: ADESSO, permessi, invii: inviiPerLaPagina(cartella, scelte, adesso) };

  const pagina = vistaPermessi(d, ADESSO, {});
  assert.match(pagina, /aria-pressed="true" data-k="invii-automatico"/);
  assert.match(pagina, /aria-checked="true" data-k="interruttore-invii-slack" data-azione="permessi-invii-canale" data-id="slack"/);
  assert.doesNotMatch(pagina, /interruttore-invii-posta|interruttore-invii-commenti/);
  assert.match(leggibile(pagina), /La posta non è collegata «con Claude» in «Collega»/);
  assert.match(pagina, /data-id="acme\.example"/);
  assert.ok(leggibile(pagina).includes(INVIARE_IN_AUTOMATICO));

  const html = vistaInviati(d, ADESSO, {});
  assert.match(html, new RegExp(`data-azione="inviati-annulla" data-id="${attesa.id}"`));
  assert.match(html, /Parte tra 2:00</);
  assert.match(leggibile(html), /Ultimo, aspetta/);
  assert.match(leggibile(html), /Nasce da: il tuo messaggio «avvisa il team»/);
  assert.match(leggibile(html), /Non è partito: nel testo c'è una chiave o una password\. Se vuoi, lo mandi tu\./);
  assert.match(html, new RegExp(`data-k="storia-${annullato.id}">[\\s\\S]*?annullato da te`));
  assert.match(leggibile(html), /Slack: 0 partiti su 20 , 1 aspetta/);
  assert.match(leggibile(html), /Posta: 0 partiti su 20 · spento: qui preparo solo bozze/);
});
