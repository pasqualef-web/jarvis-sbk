// Prove della pagina «Come scrivo» e del suo passo nel benvenuto: funzioni pure (scrivo.js, chiamate attraverso
// viste.js come fa la pagina), niente browser. Persone e testi INVENTATI.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as V from '../pannello/pubblico/viste.js';
import { IDEE_SCRIVO, SPIEGAZIONE_IMPARA, scrivoDi, vistaScrivo } from '../pannello/pubblico/scrivo.js';

process.env.TZ = 'Europe/Rome';

const leggi = (relativo) => readFileSync(fileURLToPath(new URL(relativo, import.meta.url)), 'utf8');
const vero = () => JSON.parse(leggi('./finti/tutto-vero.json'));
const esempio = () => JSON.parse(leggi('./finti/tutto.json'));
const ADESSO = '2026-03-12T09:18:00.000Z';
const ENTITA = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" };
const leggibile = (html) => html.replace(/<[^>]*>/g, ' ').replace(/&(amp|lt|gt|quot|#39);/g, (e) => ENTITA[e]).replace(/\s+/g, ' ');
const conta = (html, pezzo) => html.split(pezzo).length - 1;
const FILE = 'C:\\Utenti\\anna\\dati\\stile.json';

/** I dati con «Come scrivo» pieno: regole per tutti, due persone, due proposte, una regola imparata, l'interruttore acceso. */
function conStile(base = vero()) {
  return {
    ...base,
    stile: {
      generali: 'Do del tu ai colleghi.\nCorto: tre righe.',
      persone: [
        { id: 'p_giulia01', chi: 'Giulia Conti <giulia.conti@globex.example>', testo: 'Con lei del lei.' },
        { id: 'p_marco001', chi: 'Marco <b>Ferri</b>', testo: '<script>alert(1)</script> battute sì' },
      ],
      imparate: [{ id: 'r_saluto01', testo: 'Saluta con «ciao» e il nome.', persona: null, da: '9 tuoi messaggi su Slack fra il 1/3 e il 12/3', proposta: '2026-03-11T08:00:00.000Z', approvata: '2026-03-11T09:00:00.000Z', corretta: true }],
      proposte: [
        { id: 'q_firma001', testo: 'Firma con «Anna».', persona: null, da: '4 tue email fra il 2/3 e il 11/3', creata: '2026-03-12T08:00:00.000Z' },
        { id: 'q_giulia01', testo: 'Con Giulia niente emoji.', persona: 'giulia.conti@globex.example', da: '3 tuoi messaggi diretti', creata: '2026-03-12T08:00:00.000Z' },
      ],
      rifiutate: [{ impronta: '0123456789abcdef', quando: '2026-03-10T08:00:00.000Z' }],
      impara: { acceso: true, dal: '2026-03-10T08:00:00.000Z' },
      campioni: { ultima: '2026-03-12T07:18:00.000Z' },
      aggiornato: '2026-03-12T08:00:00.000Z',
      file: FILE,
      esiste: true,
    },
  };
}

/** Le regole che valgono per ogni pezzo di HTML del pannello (le stesse di viste.test.mjs, in breve). */
function sicuro(html, dove) {
  for (const t of html.match(/<[A-Za-z/!][^>]*>/g) ?? []) {
    const senzaValori = t.replace(/"[^"]*"/g, '""');
    assert.doesNotMatch(senzaValori, /[\s"](style|on[a-z]+|src|srcdoc)\s*=/i, `${dove}: ${t.slice(0, 80)}`);
    assert.doesNotMatch(senzaValori, /'/, `${dove}: apice fuori da un valore in ${t.slice(0, 80)}`);
    for (const m of t.matchAll(/\shref="([^"]*)"/g)) assert.match(m[1], /^(#|mailto:)/, dove);
  }
  assert.doesNotMatch(html, /<script|<img|<style|<iframe|<form/i, dove);
}

test('Come scrivo: per tutti con le idee, le persone, l\'interruttore con la spiegazione, le proposte, le imparate e il file', () => {
  const d = conStile();
  const html = V.vista('scrivo', d, ADESSO, {});
  const t = leggibile(html);
  assert.match(t, /^ Come scrivo Come rispondo alle persone e come le tratto quando ti preparo una risposta o una bozza: tono, lunghezza, saluti, cosa non fare\. Lo uso ogni volta che scrivo per te, e resta su questo computer\. /);
  // per tutti: le quattro idee, la casella con il testo salvato (a capo compresi), «Salva»
  assert.match(t, /Per tutti Con parole tue\. Qualche idea di cosa scrivere: Tono : do del tu ai colleghi .* Lunghezza : .* Saluti : .* Cosa non fare : niente emoji con i clienti/);
  assert.equal(conta(html, '<li><strong>'), IDEE_SCRIVO.length);
  assert.match(html, /<textarea class="casella casella-testo" id="pagina-scrivo-generali" rows="7" maxlength="4000" data-scrivo-campo="generali" spellcheck="true" placeholder="Per esempio: [^"]*">\nDo del tu ai colleghi\.\nCorto: tre righe\.<\/textarea>/);
  assert.match(html, /data-azione="scrivo-generali"/);
  // le persone: chi e come, «Salva» e «Togli» per ognuna; il testo è protetto
  assert.match(t, /Per singole persone 2 Se con qualcuno scrivi in modo diverso/);
  assert.match(html, /<input class="casella" id="pagina-scrivo-chi-p_giulia01" type="text" maxlength="160" autocomplete="off" spellcheck="false" data-scrivo-campo="persona:p_giulia01:chi" value="Giulia Conti &lt;giulia\.conti@globex\.example&gt;">/);
  assert.match(html, /data-azione="scrivo-persona-salva" data-id="p_giulia01"/);
  assert.match(html, /data-azione="scrivo-persona-togli" data-id="p_marco001"/);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt; battute sì<\/textarea>/);
  assert.match(html, /value="Marco &lt;b&gt;Ferri&lt;\/b&gt;"/);
  assert.match(t, /Aggiungi un'altra persona Persona Come scriverle Aggiungi/);
  // l'interruttore: un pulsante che dice da solo se è acceso; la spiegazione si legge sempre, per intero
  assert.match(html, /<button type="button" class="interruttore" role="switch" aria-checked="true" data-k="interruttore" data-azione="scrivo-impara"><span class="interruttore-segno" aria-hidden="true"><\/span><span class="interruttore-nome">Impara dal mio modo di scrivere<\/span><span class="interruttore-stato">acceso<\/span><\/button>/);
  for (const frase of SPIEGAZIONE_IMPARA) assert.ok(t.includes(frase), frase);
  assert.match(SPIEGAZIONE_IMPARA.join(' '), /spento di base\..*testo dei soli messaggi che hai inviato tu.*Non li salva da nessuna parte\..*Si salva solo la regola che approvi, con scritto da dove viene\..*I messaggi degli altri non li legge mai\./);
  assert.match(t, /Acceso dal 10 mar 2026\. Ultima lettura: 2 ore fa\./);
  // le proposte: la regola, per chi, da dove viene; Approva, Correggi, Rifiuta
  assert.match(t, /Da guardare 2 Firma con «Anna»\. Per tutti · da dove viene: 4 tue email fra il 2\/3 e il 11\/3 Approva Correggi Rifiuta Con Giulia niente emoji\. Per giulia\.conti@globex\.example · da dove viene: 3 tuoi messaggi diretti Approva Correggi Rifiuta/);
  for (const azione of ['scrivo-approva', 'scrivo-correggi', 'scrivo-rifiuta']) assert.equal(conta(html, `data-azione="${azione}"`), 2, azione);
  // le imparate: da dove viene, quando l'hai approvata, «Togli»
  assert.match(t, /Imparate e approvate da te Saluta con «ciao» e il nome\. Per tutti · da dove viene: 9 tuoi messaggi su Slack fra il 1\/3 e il 12\/3 · approvata da te il 11 mar 2026, dopo averla corretta Togli/);
  assert.match(html, /data-azione="scrivo-imparata-togli" data-id="r_saluto01"/);
  // il file: dove sta, cosa c'è dentro (si vede tutto), «Cancella tutto»
  assert.match(t, /Dove stanno Tutto quello che c'è in questa pagina sta in un file solo, su questo computer: C:\\Utenti\\anna\\dati\\stile\.json \. Non va da nessun'altra parte\./);
  assert.match(html, /<details class="piega piega-file-scrivo" data-k="file-scrivo"><summary class="piega-testa"><span class="piega-titolo">Com&#39;è il file adesso<\/span><\/summary><div class="piega-corpo"><pre class="manifest scrivo-contenuto" data-k="contenuto">\{\n {2}&quot;generali&quot;: &quot;Do del tu ai colleghi\.\\nCorto: tre righe\.&quot;,/);
  assert.doesNotMatch(html.slice(html.indexOf('scrivo-contenuto')), /&quot;file&quot;|&quot;esiste&quot;/, 'nel contenuto solo quello che c\'è nel file');
  assert.match(html, /data-azione="scrivo-cancella"/);
  assert.doesNotMatch(html, /scrivo-cancella-si/, '«Sì, cancella tutto» solo dopo la domanda');
  sicuro(html, 'scrivo');
});

test('Come scrivo: spento e vuoto; la correzione di una proposta; la domanda prima di cancellare; i testi non ancora salvati', () => {
  const vuota = { ...vero(), stile: { generali: '', persone: [], imparate: [], proposte: [], impara: { acceso: false, dal: null }, campioni: { ultima: null }, file: FILE, esiste: false } };
  const html = vistaScrivo(vuota, ADESSO, {});
  const t = leggibile(html);
  assert.match(html, /role="switch" aria-checked="false"/);
  assert.match(t, /Impara dal mio modo di scrivere spento È spento di base\./);
  assert.doesNotMatch(t, /Da guardare|Imparate e approvate|Nessuna proposta|Acceso dal/);
  assert.match(t, /Aggiungi una persona/);
  assert.match(t, /Il file non c'è ancora: nasce la prima volta che salvi qualcosa\./);
  assert.doesNotMatch(html, /scrivo-cancella/, 'senza file non c\'è niente da cancellare');
  assert.match(html, /placeholder="Per esempio: do del tu ai colleghi e del lei ai clienti\./);
  // acceso ma senza niente da guardare: lo dice
  const acceso = structuredClone(vuota);
  acceso.stile.impara = { acceso: true, dal: '2026-03-12T08:00:00.000Z' };
  assert.match(leggibile(vistaScrivo(acceso, ADESSO, {})), /Acceso dal 12 mar 2026\. Non ho ancora letto niente: serve il cervello acceso, e Slack o la posta collegati da «Collega»\. Nessuna proposta da guardare adesso\./);

  const d = conStile();
  // «Correggi»: la regola in una casella (con quello che stai scrivendo), «Approva così» e «Annulla»
  const correggo = vistaScrivo(d, ADESSO, { scrivo: { correggi: 'q_firma001', testi: { 'correggi:q_firma001': 'Firma con «Anna V.»' } } });
  assert.match(correggo, /<label class="campo-etichetta" for="pagina-scrivo-correggi-q_firma001">La regola, come la vuoi tu<\/label><textarea class="casella casella-testo" id="pagina-scrivo-correggi-q_firma001" rows="2" maxlength="300" data-scrivo-campo="correggi:q_firma001" spellcheck="true">\nFirma con «Anna V\.»<\/textarea>/);
  assert.match(correggo, /data-azione="scrivo-approva-corretta" data-id="q_firma001"/);
  assert.match(correggo, /data-azione="scrivo-correggi-annulla" data-id="q_firma001"/);
  assert.equal(conta(correggo, 'data-azione="scrivo-approva"'), 1, 'l\'altra proposta resta com\'era');
  // «Cancella tutto»: prima la domanda, con cosa si perde
  const cancello = leggibile(vistaScrivo(d, ADESSO, { scrivo: { cancella: true } }));
  assert.match(cancello, /Tolgo le regole per tutti e per le singole persone, le proposte e quello che ho imparato; l'interruttore torna spento\. Non si torna indietro\. Sì, cancella tutto No, lascia tutto/);
  // un testo scritto e non ancora salvato resta nella sua casella, anche dopo un ridisegno
  const scritto = vistaScrivo(d, ADESSO, { scrivo: { testi: { generali: 'Solo questo, non salvato', 'nuova:chi': 'Paolo Riva', 'persona:p_giulia01:testo': 'Del lei, sempre.' } } });
  assert.match(scritto, /data-scrivo-campo="generali" [^>]*>\nSolo questo, non salvato<\/textarea>/);
  assert.match(scritto, /data-scrivo-campo="nuova:chi" placeholder="Nome e cognome, oppure l&#39;email" value="Paolo Riva">/);
  assert.match(scritto, /data-scrivo-campo="persona:p_giulia01:testo" spellcheck="true">\nDel lei, sempre\.<\/textarea>/);
  // mentre salva: il pulsante lo dice ed è fermo; poi l'esito o l'errore del server sotto
  assert.match(vistaScrivo(d, ADESSO, { inCorso: { 'scrivo:generali': true } }), /data-azione="scrivo-generali" disabled><svg[^]*?<span>Salvo…<\/span>/);
  assert.match(vistaScrivo(d, ADESSO, { esiti: { 'scrivo:generali': 'Ho salvato le regole per tutti.' } }), /<p class="fonte-esito" role="status" data-k="esito">Ho salvato le regole per tutti\.<\/p>/);
  assert.match(vistaScrivo(d, ADESSO, { errori: { 'scrivo:nuova': 'Scrivi il nome o l\'email della persona.' } }), /<p class="errore" role="alert" data-k="errore">.*Scrivi il nome o l&#39;email della persona\./);
  // un server che non lo manda (o non lo legge): la pagina lo dice, senza caselle
  const senza = vistaScrivo({ ...vero(), stile: null }, ADESSO, {});
  assert.match(leggibile(senza), /Adesso non riesco a leggere le tue regole\./);
  assert.doesNotMatch(senza, /textarea|data-azione/);
  for (const [nome, h] of [['vuota', html], ['correggo', correggo], ['scritto', scritto], ['senza', senza]]) sicuro(h, nome);
});

test('Come scrivo nella barra, fra Collega e Personalizza, con il numero delle proposte da guardare; si apre dall\'indirizzo', () => {
  assert.deepEqual(V.VISTE.map((v) => v.id), ['oggi', 'rispondere', 'task', 'persone', 'rete', 'chat', 'collega', 'scrivo', 'sumisura', 'personalizza']);
  assert.ok(V.NOMI_VISTE.includes('scrivo'));
  const d = conStile();
  assert.equal(V.vista('scrivo', d, ADESSO, {}), vistaScrivo(d, ADESSO, {}));
  const barra = V.barra(d, ADESSO, 'scrivo');
  assert.match(barra, /<li class="voce-scrivo"><a class="voce" href="#scrivo" aria-current="page"><svg[^]*?<\/svg><span class="voce-nome">Come scrivo<\/span><span class="conta conta-mossa num" title="2 proposte da guardare" aria-label="2 proposte da guardare">2<\/span><\/a><\/li>/);
  assert.equal(V.contatori(d, ADESSO).scrivo, 2);
  assert.equal(V.contatori(vero(), ADESSO).scrivo, 0, 'un server di prima: niente numero');
  assert.match(V.barra(vero(), ADESSO, 'oggi'), /<li class="voce-scrivo"><a class="voce" href="#scrivo"><svg[^]*?<span class="voce-nome">Come scrivo<\/span><\/a><\/li>/);
  assert.deepEqual(scrivoDi({}).letto, false);
});

test('il benvenuto: dopo la home «Come vuoi che scriva per te?», con i dati veri e con quelli di esempio; si salta', () => {
  const d = conStile();
  assert.equal(V.passoDopo('home', d), 'scrivo');
  assert.equal(V.passoDopo('scrivo', d), 'fonti');
  assert.equal(V.passoDopo('fonti', d, -1), 'scrivo');
  assert.equal(V.passoDopo('home', esempio()), 'scrivo');
  assert.equal(V.passoDopo('scrivo', esempio()), 'fonti');
  const passo = V.benvenuto(d, ADESSO, { benvenuto: { passo: 'scrivo' } });
  const t = leggibile(passo);
  assert.match(t, /Passo 7 di 14 Come vuoi che scriva per te\? Quando ti preparo una risposta o una bozza, la scrivo come piace a te\. In poche righe: tono, lunghezza, saluti, cosa non fare\. Puoi saltare e farlo dopo da «Come scrivo», dove dai anche regole diverse per singole persone\. Come devo scrivere, a tutti/);
  assert.match(t, /Indietro Salta Avanti $/);
  assert.match(passo, /<div class="benvenuto-dentro" data-k="passo-scrivo">/);
  // la casella ha un id suo (nella pagina dietro può esserci la stessa casella) e quello che c'è già scritto
  assert.match(passo, /<textarea class="casella casella-testo" id="benv-scrivo-generali" rows="5" maxlength="4000" data-scrivo-campo="generali"[^>]*>\nDo del tu ai colleghi\.\nCorto: tre righe\.<\/textarea>/);
  assert.match(leggibile(V.benvenuto(esempio(), ADESSO, { benvenuto: { passo: 'scrivo' } })), /Passo 7 di 9 Come vuoi che scriva per te\?/);
  // l'errore del salvataggio si vede nel passo
  assert.match(V.benvenuto(d, ADESSO, { benvenuto: { passo: 'scrivo' }, errori: { 'scrivo:generali': 'Le regole per tutti stanno in 4000 caratteri: accorciale.' } }), /role="alert"[^>]*>.*Le regole per tutti stanno in 4000 caratteri/);
  sicuro(passo, 'passo');
});

test('ogni classe di «Come scrivo» ha la sua regola nel foglio di stile', () => {
  const css = leggi('../pannello/pubblico/stile.css');
  const d = conStile();
  const pagine = [
    vistaScrivo(d, ADESSO, {}),
    vistaScrivo(d, ADESSO, { scrivo: { correggi: 'q_firma001', cancella: true } }),
    vistaScrivo({ ...vero(), stile: null }, ADESSO, {}),
    V.benvenuto(d, ADESSO, { benvenuto: { passo: 'scrivo' } }),
    V.barra(d, ADESSO, 'scrivo'),
  ];
  const usate = new Set();
  for (const html of pagine) for (const m of html.matchAll(/\sclass="([^"]*)"/g)) for (const c of m[1].split(/\s+/).filter(Boolean)) usate.add(c);
  // appigli senza stile: le sezioni e gli elenchi (le loro voci hanno lo stile), le voci della barra e i pallini delle fonti
  const appigli = new Set(['sez-scrivo-generali', 'sez-scrivo-persone', 'sez-scrivo-impara', 'sez-scrivo-file', 'scrivo-proposte', 'scrivo-imparate', 'fonte-in-attesa', 'num']);
  const mancanti = [...usate].filter((c) => !appigli.has(c) && !/^voce-[a-z]+$/.test(c) && !new RegExp(`\\.${c}(?![A-Za-z0-9_-])`).test(css));
  assert.deepEqual(mancanti, []);
  for (const c of ['interruttore', 'interruttore-segno', 'scrivo-voce', 'scrivo-proposta', 'casella-testo', 'bottone-pericolo']) assert.ok(usate.has(c), c);
});
