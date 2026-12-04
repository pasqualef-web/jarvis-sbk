// Il benvenuto e il cervello «partito davvero» (WV-197, visto dal vero il 4/12/2026): al primo «Accendi il cervello»
// Claude Code chiede nella sua finestra, in inglese, «Is this a project you created or one you trust?» con il cursore su
// «No, exit»; con Invio si chiude. La pagina non lo diceva e passava al passo 2 appena nato il segno «acceso».
// Qui: le istruzioni con le parole dello schermo, il passo 1 che aspetta il segno di vita (con «Avanti lo stesso» dopo
// un po'), il cervello spento detto nei passi 2 e 3 con il perché e «Riaccendi», «Fatto» che non dice «pronto» con il
// cervello spento, Personalizza che dice «si sta accendendo», l'account con cui è partito davvero, la ripresa dopo
// una ricarica, il passo 2 mai fermo su «Comincio…», «Collego…» subito dopo il clic. Dati INVENTATI.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { faseConfigura, passoConfigura } from '../pannello/pubblico/configura.js';
import { rigaCervello } from '../pannello/pubblico/barra.js';
import * as V from '../pannello/pubblico/viste.js';

const ENTITA = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" };
const leggibile = (html) => html.replace(/<[^>]*>/g, ' ').replace(/&(amp|lt|gt|quot|#39);/g, (e) => ENTITA[e]).replace(/\s+/g, ' ');
const leggi = (relativo) => fs.readFileSync(fileURLToPath(new URL(relativo, import.meta.url)), 'utf8');

const DAL = '2026-12-04T09:00:00.000Z';
const ADESSO = new Date('2026-12-04T09:00:20.000Z');
const DOPO_UN_MINUTO = new Date(Date.parse(DAL) + V.MS_AVANTI_LO_STESSO + 1000);

/** L'assistente installato sul Mac, Claude Code collegato; il cervello come dice `cervello`. */
function dati(cervello = {}, extra = {}) {
  return {
    modo: 'vero', mac: true, installato: { spegniDopoOre: 3 },
    claudeCode: {
      trovato: true, collegato: true, email: 'anna.verdi@studio.example', account: { cartella: '~/conti/lavoro', diSerie: false },
      altraSessione: 'Fai in modo che l\'Assistente AI usi il Claude che stiamo usando: lancia "/Applicazioni/Assistente AI.app/Contents/MacOS/AssistenteAI" --usa-questo-claude',
    },
    cervello: { acceso: false, dal: null, inCoda: 0, freno: false, fermo: null, ...cervello },
    configura: { avanzamento: null, proposta: null },
    ...extra,
  };
}
const SPENTO = {};
const ACCENDENDO = { acceso: true, dal: DAL, vivo: false };
const PARTITO = { acceso: true, dal: DAL, vivo: true };
const ui = (extra = {}) => ({ esiti: {}, errori: {}, inCorso: {}, ...extra });
const passo = (d, nome, adesso = ADESSO, u = {}) => V.benvenuto(d, adesso, ui({ benvenuto: { passo: nome }, ...u }));

test('le istruzioni della prima volta: accanto ad «Accendi il cervello», con le parole inglesi dello schermo e i tasti', () => {
  const html = passo(dati(SPENTO), 'claude');
  const t = leggibile(html);
  assert.match(t, /Collega Claude e accendi il cervello/);
  assert.match(t, /La prima volta Claude Code ti fa una o due domande in inglese, nella sua finestra del Terminale: /);
  assert.match(t, /«Is this a project you created or one you trust\?»: scegli «Yes, I trust this folder» con ↓ \(freccia giù\), poi Invio \. /);
  assert.match(t, /Con Invio su «No, exit» il cervello si chiude\./);
  assert.match(t, /Se chiede del browser \(«Claude in Chrome extension detected»\): basta Invio \./);
  assert.match(html, /<kbd>↓<\/kbd>.*<kbd>Invio<\/kbd>/s);
  // ben visibili (un riquadro suo, non una riga grigia) e prima del pulsante
  assert.match(html, /<div class="prima-volta" data-k="prima-volta">/);
  assert.ok(html.indexOf('data-k="prima-volta"') < html.indexOf('data-azione="cervello-accendi"'));
  // ha la sua regola nel foglio di stile, con il bordo dell'accento
  const css = leggi('../pannello/pubblico/stile.css');
  for (const classe of ['prima-volta', 'prima-volta-titolo', 'prima-volta-passi', 'cervello-avviso', 'cervello-avviso-spento']) assert.match(css, new RegExp(`\\.${classe}\\b[^{]*\\{`), classe);
  // fuori dal Mac la finestra non è «del Terminale»
  assert.match(leggibile(passo(dati(SPENTO, { mac: false }), 'claude')), /domande in inglese, nella sua finestra: /);
});

test('acceso non vuol dire partito: il passo 1 aspetta il segno di vita, con le istruzioni; dopo un minuto «Avanti lo stesso»', () => {
  assert.equal(V.cervelloPartito(dati(ACCENDENDO)), false);
  assert.equal(V.cervelloPartito(dati(PARTITO)), true);
  assert.equal(V.cervelloPartito(dati(SPENTO)), false);
  // un server di prima non manda `vivo`: vale «acceso»
  assert.equal(V.cervelloPartito(dati({ acceso: true, dal: DAL })), true);

  const html = passo(dati(ACCENDENDO), 'claude');
  const t = leggibile(html);
  assert.match(t, /^ Passo 1 di 3 Il cervello si sta accendendo Il cervello si sta accendendo dalle \d\d:\d\d: comincia appena rispondi alle domande nella sua finestra\. La prima volta Claude Code /);
  assert.match(t, /«Yes, I trust this folder»/);
  assert.doesNotMatch(t, /Il cervello è acceso/);
  assert.doesNotMatch(html, /avanti-lo-stesso|data-k="avanti"/, 'niente scorciatoie nel primo minuto');
  assert.match(html, /data-azione="benvenuto-chiudi">Più tardi/);
  // dopo un minuto senza segno di vita: si può andare avanti lo stesso (mai un vicolo cieco)
  const tardi = passo(dati(ACCENDENDO), 'claude', DOPO_UN_MINUTO);
  assert.match(leggibile(tardi), /Non vedo ancora il cervello al lavoro\. Se nella sua finestra ha già risposto e lavora, vai avanti lo stesso\./);
  assert.match(tardi, /data-k="avanti-lo-stesso" data-azione="benvenuto-avanti">Avanti lo stesso</);
  // anche con l'ora della pagina come numero (app.js passa i millisecondi)
  assert.match(passo(dati(ACCENDENDO), 'claude', DOPO_UN_MINUTO.getTime()), /avanti-lo-stesso/);
  // partito: com'era, con «Avanti»
  assert.match(leggibile(passo(dati(PARTITO), 'claude')), /Il cervello è acceso dalle \d\d:\d\d, con anna\.verdi@studio\.example\. Avanti/);
});

test('il cervello che si spegne nei passi 2 e 3: lo dice con il perché e «Riaccendi»; «Fatto» non dice «pronto» con il cervello spento', () => {
  const nonPartito = {
    quando: DAL, motivo: 'non-partito',
    testo: 'Il cervello si è chiuso prima di cominciare. Il motivo più probabile: alla domanda di Claude Code «Is this a project you created or one you trust?» è stato scelto «No, exit» (il cursore parte lì: basta Invio), oppure la sua finestra è stata chiusa. Premi di nuovo «Accendi il cervello» e, se te lo chiede, scegli «Yes, I trust this folder»: freccia giù, poi Invio.',
  };
  for (const nome of ['configura', 'fine']) {
    // spento senza un perché scritto: il perché più probabile
    const spento = passo(dati(SPENTO), nome);
    assert.match(spento, /<div class="cervello-avviso cervello-avviso-spento" role="alert" data-k="cervello-spento">/, nome);
    assert.match(leggibile(spento), /Il cervello si è spento\. Forse si è chiusa la sua finestra, o l'hai spento tu\. Riaccendi il cervello/, nome);
    assert.match(spento, /data-azione="cervello-accendi"/, nome);
    // subito sotto il titolo del passo
    assert.ok(spento.indexOf('</h2>') < spento.indexOf('data-k="cervello-spento"'), nome);
    // chiuso alla prima domanda: il perché della sessione, con le istruzioni per la volta dopo
    const chiuso = leggibile(passo(dati({ problema: nonPartito }), nome));
    assert.match(chiuso, /Il cervello si è spento\. Il cervello si è chiuso prima di cominciare\. .*«No, exit».*La prima volta Claude Code ti fa una o due domande/, nome);
    // ancora fermo alle domande («Avanti lo stesso»): lo dice, con le istruzioni
    assert.match(leggibile(passo(dati(ACCENDENDO), nome)), /Il cervello si sta ancora accendendo : comincia appena rispondi alle domande nella sua finestra\. La prima volta/, nome);
    // partito: niente avviso
    assert.doesNotMatch(passo(dati(PARTITO), nome), /cervello-avviso/, nome);
    // un errore di «Riaccendi» si vede lì
    assert.match(leggibile(passo(dati(SPENTO), nome, ADESSO, { errori: { cervello: 'Claude Code c\'è ma non sei ancora entrato.' } })), /Riaccendi il cervello Claude Code c'è ma non sei ancora entrato\./, nome);
  }
  assert.match(leggibile(passo(dati(SPENTO), 'fine')), /Passo 3 di 3 Quasi fatto: il cervello è spento\. Il cervello si è spento\./);
  assert.match(leggibile(passo(dati(ACCENDENDO), 'fine')), /Quasi fatto: il cervello si sta ancora accendendo\./);
  assert.match(leggibile(passo(dati(PARTITO), 'fine')), /Fatto: .* è pronto\./);
  assert.doesNotMatch(leggibile(passo(dati(SPENTO), 'fine')), /è pronto/);
  // fuori dall'installato il cervello si accende dal terminale: niente avviso, «Fatto» come prima
  const terminale = dati(SPENTO);
  delete terminale.installato;
  assert.doesNotMatch(passo(terminale, 'fine'), /cervello-avviso/);
  assert.match(leggibile(passo(terminale, 'fine')), /Fatto: .* è pronto\./);
});

test('Personalizza: «si sta accendendo» con le istruzioni; l\'account con cui il cervello acceso è partito davvero', () => {
  const pers = (d, extra = {}) => V.vista('personalizza', d, ADESSO, ui(extra));
  const accendendo = leggibile(pers(dati(ACCENDENDO)));
  assert.match(accendendo, /Il cervello si sta accendendo dalle \d\d:\d\d: comincia appena rispondi alle domande nella sua finestra\. La prima volta Claude Code ti fa una o due domande in inglese/);
  assert.match(accendendo, /Spegni il cervello/);
  assert.doesNotMatch(accendendo, /Il cervello è acceso/);
  // cambiato l'account a cervello acceso: si dice con quale gira davvero, e quando vale quello nuovo
  const cambiato = dati({ ...PARTITO, altroAccount: { cartella: '~/conti/casa' } });
  const t = leggibile(pers(cambiato));
  assert.match(t, /Il cervello è acceso dalle \d\d:\d\d\. Claude Code: account anna\.verdi@studio\.example · Cambia Il cervello acceso usa ancora l'account con cui è partito \(~\/conti\/casa\): anna\.verdi@studio\.example vale dalla prossima accensione\. Per passare subito, spegnilo e riaccendilo\./);
  // aperto «Cambia», la frase di prima non si ripete
  assert.doesNotMatch(leggibile(pers(cambiato, { claudeCambia: true })), /resta con l'account con cui è partito/);
  // nel passo 1 del benvenuto
  assert.match(leggibile(passo(cambiato, 'claude')), /Il cervello è acceso dalle \d\d:\d\d, con l'account con cui è partito \(~\/conti\/casa\)\. anna\.verdi@studio\.example vale dalla prossima accensione\./);
  // senza cambio: com'era
  assert.doesNotMatch(leggibile(pers(dati(PARTITO))), /usa ancora/);
});

test('la riga in basso a sinistra e la barra rapida non dicono «prende gli ordini» mentre Claude Code aspetta una risposta', () => {
  const sinistra = (d) => leggibile(V.barra(d, ADESSO, 'oggi', ui()));
  assert.match(sinistra(dati(ACCENDENDO)), /cervello acceso · aspetta una tua risposta nella sua finestra/);
  assert.doesNotMatch(sinistra(dati(ACCENDENDO)), /prende gli ordini/);
  assert.match(sinistra(dati({ ...PARTITO, freno: true })), /cervello acceso · prende gli ordini dalla chat/);
  assert.deepEqual(rigaCervello(dati(ACCENDENDO)), { testo: 'Il cervello si sta accendendo: rispondi alle sue domande nella sua finestra («Yes, I trust this folder»: freccia giù, poi Invio).', accendi: false });
  assert.equal(rigaCervello(dati(PARTITO)), null);
  // spento dopo «No, exit»: la barra dice anche il perché scritto dalla sessione
  assert.match(rigaCervello(dati({ problema: { motivo: 'non-partito', testo: 'Il cervello si è chiuso prima di cominciare.' } })).testo, /L'ultima volta: Il cervello si è chiuso prima di cominciare\./);
});

test('la ricarica: con il cervello partito il benvenuto riprende da «Mi configuro da solo»; altrimenti dal passo 1', () => {
  assert.equal(V.passoDiRipresa(dati(PARTITO)), 'configura');
  assert.equal(V.passoDiRipresa(dati(ACCENDENDO)), 'claude');
  assert.equal(V.passoDiRipresa(dati(SPENTO)), 'claude');
  // con i dati di esempio (niente «configura») il primo passo
  assert.equal(V.passoDiRipresa({ modo: 'esempio', claudeCode: { trovato: true, collegato: true }, cervello: PARTITO }), 'claude');
  // «Rivedi il benvenuto» parte sempre dal passo 1
  assert.equal(V.primoPasso(dati(PARTITO)), 'claude');
});

test('il benvenuto riaperto dopo «Più tardi» non è più rimandato: ricaricando a metà riprende (visto sul percorso intero)', async () => {
  // senza: «Più tardi», poi la riga in home, il cervello acceso, il passo 2, una ricarica → né benvenuto né riga (la
  // riga sparisce con il cervello acceso)
  const app = leggi('../pannello/pubblico/app.js').replace(/^\s*\/\/.*$/gm, '');
  assert.match(app, /case 'benvenuto-apri':\s+apriBenvenuto\(V\.primoPasso\(stato\.dati\)\);\s+disegna\(\);\s+if \(stato\.dati\?\.aspetto\?\.benvenuto\?\.chiuso === true && stato\.dati\.aspetto\.benvenuto\.fatto !== true\) salvaAspetto\(\{ benvenuto: \{ chiuso: false \} \}\);\s+break;/);
  // il server lo accetta e tiene il resto; con «chiuso» falso la riga in home non c'è e la ripresa della ricarica vale
  const { controllaCambi } = await import('../lib/aspetto.mjs');
  assert.deepEqual(controllaCambi({ benvenuto: { chiuso: true } }, { benvenuto: { chiuso: false } }).benvenuto, { chiuso: false });
  assert.deepEqual(controllaCambi({ benvenuto: { fatto: true } }, { benvenuto: { chiuso: false } }).benvenuto, { fatto: true, chiuso: false });
  const spento = { ...dati(SPENTO), aspetto: { benvenuto: { chiuso: true } } };
  assert.match(V.rigaRiprendiBenvenuto(spento), /data-k="riprendi-benvenuto"/);
  assert.equal(V.rigaRiprendiBenvenuto({ ...spento, aspetto: { benvenuto: { chiuso: false } } }), '');
});

test('app.js: avanti solo con il cervello partito, la ripresa dopo una ricarica, nessuna ricerca rifatta da capo', () => {
  const app = leggi('../pannello/pubblico/app.js').replace(/^\s*\/\/.*$/gm, '');
  assert.match(app, /if \(dati\.aspetto\.benvenuto\?\.fatto !== true && dati\.aspetto\.benvenuto\?\.chiuso !== true\) apriBenvenuto\(V\.passoDiRipresa\(dati\)\);/);
  assert.match(app, /daSpento: prima\?\.daSpento === true \|\| !V\.cervelloPartito\(stato\.dati\),/);
  assert.match(app, /if \(b\.passo === 'claude' && b\.daSpento && V\.cervelloPartito\(stato\.dati\)\) \{/);
  assert.doesNotMatch(app, /b\.daSpento && stato\.dati\.cervello\?\.acceso === true/);
  // nel passo 2: un giro in corso si guarda, una ricerca già fatta si mostra (scelte o tre numeri), altrimenti si lancia
  assert.match(app, /if \(avanzamentoDi\(stato\.dati\)\?\.stato === 'in-corso'\) return;\s+if \(propostaConfigura\(stato\.dati\)\?\.cercato\) return;\s+azioneConfigura\('configura-cerca'/);
  assert.match(app, /import \{ avanzamentoDi, azioneConfigura, propostaDi as propostaConfigura \} from '\.\/configura\.js';/);
});

test('il passo 2 non resta fermo su «Comincio…»; subito dopo «Collega quello che ho scelto» dice già «Collego…»', () => {
  const conPassi = (p, a) => ({ modo: 'vero', configura: { avanzamento: a, proposta: p } });
  const u = (benvenuto = {}, extra = {}) => ({ esiti: {}, errori: {}, inCorso: {}, benvenuto: { passo: 'configura', ...benvenuto }, ...extra });
  // un giro trovato in corso entrando (di un altro), poi interrotto o fermato, senza proposta: si dice, con i pulsanti
  for (const stato of ['interrotto', 'fermato', 'finito', 'errore']) {
    const a = { stato, iniziato: '2026-12-04T08:58:00.000Z', passi: [{ id: 'md', titolo: 'I tuoi md', stato: 'fatto' }] };
    assert.equal(faseConfigura(conPassi(null, a), u()), 'errore', stato);
    const html = passoConfigura(conPassi(null, a), u(), ADESSO);
    assert.match(html, /data-azione="configura-cerca">Riprova/, stato);
    assert.match(html, /data-azione="benvenuto-avanti">Avanti/, stato);
  }
  // la ricerca partita da questo benvenuto e fermata («Ferma»): lo stesso
  const partita = '2026-12-04T09:00:00.000Z';
  assert.equal(faseConfigura(conPassi(null, { stato: 'fermato', iniziato: '2026-12-04T09:00:01.000Z', passi: [] }), u({ partita })), 'errore');
  // ancora niente: «Comincio…» (la pagina la lancia da sola)
  assert.equal(faseConfigura(conPassi(null, null), u()), 'parto');
  assert.equal(faseConfigura(conPassi(null, { stato: 'errore', iniziato: '2026-12-04T08:00:00.000Z', passi: [] }), u({ partita })), 'parto', 'il giro di prima non conta');

  // dopo il clic, prima che il giro dei collegamenti cominci: l'avanzamento è ancora quello della ricerca
  const proposta = { cercato: '2026-12-04T08:59:00.000Z', finito: '2026-12-04T08:59:00.000Z', voci: [{ id: 'gh', tipo: 'gh', nome: 'GitHub', si: true, gia: false, esito: null }] };
  const ricerca = { stato: 'finito', iniziato: '2026-12-04T08:58:00.000Z', passi: [{ id: 'md', stato: 'fatto' }, { id: 'chiavi', stato: 'fatto' }] };
  const appena = passoConfigura(conPassi(proposta, ricerca), u({ collego: true }, { inCorso: { configura: true } }), ADESSO);
  assert.match(leggibile(appena), /Mi configuro da solo Collego quello che hai scelto\./);
  assert.doesNotMatch(appena, /cosa-guardo|permesso-mac|Guardo sul tuo computer/);
  // la ricerca lanciata dal benvenuto, invece, dice cosa guarda
  assert.match(leggibile(passoConfigura({ ...conPassi(null, null), mac: true }, u({}, { inCorso: { configura: true } }), ADESSO)), /Guardo sul tuo computer cosa hai già/);
  // il clic segna `collego` nel benvenuto, la ricerca lo toglie (configura.js)
  const configura = leggi('../pannello/pubblico/configura.js');
  assert.match(configura, /if \(stato\.ui\.benvenuto\) stato\.ui\.benvenuto\.collego = true;/);
  assert.match(configura, /delete stato\.ui\.benvenuto\.collego;/);
});
