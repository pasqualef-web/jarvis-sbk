// Il benvenuto e «Accendi il cervello» con il codice VERO di app.js (WV-197, secondo giro di correzioni del 4/12/2026).
// Le funzioni della pagina (il clic, l'arrivo dei dati, il benvenuto, «Accendi», il salvataggio dell'aspetto) si
// prendono così come sono da app.js e girano qui con un pannello finto in memoria: le prove guardano cosa fa la pagina
// (cosa mostra, quali pulsanti si possono premere, cosa chiede al pannello), non come è scritta. Si provano: due clic
// di fila su «Accendi il cervello» (una finestra sola), la ricarica al passo 3, la proposta ripresa solo se è di questo
// benvenuto («Rivedi il benvenuto» giorni dopo, chi arriva dalla 0.5 con una proposta), «Più tardi» e la riapertura, il
// passo 1 che va avanti solo con il cervello partito. Dati INVENTATI; nessuna rete, nessun browser.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as V from '../pannello/pubblico/viste.js';
import * as A from '../pannello/pubblico/aspetto.js';
import { avanzamentoDi, azioneConfigura, propostaDi } from '../pannello/pubblico/configura.js';
import { controllaCambi } from '../lib/aspetto.mjs';

const SORGENTE = fs.readFileSync(fileURLToPath(new URL('../pannello/pubblico/app.js', import.meta.url)), 'utf8');

/** Il testo di una funzione di app.js (dichiarata e chiusa in colonna 0). `serve`: se manca, la prova si ferma. */
function funzione(nome, serve = true) {
  const inizio = SORGENTE.search(new RegExp(`^(async )?function ${nome}\\(`, 'm'));
  if (inizio < 0) {
    assert.ok(!serve, `${nome} in app.js`);
    return '';
  }
  return SORGENTE.slice(inizio, SORGENTE.indexOf('\n}\n', inizio) + 2);
}

/** Una costante di app.js scritta su una riga (o, con `blocco`, fino a «};» in colonna 0). */
function costante(nome, { blocco = false, serve = true } = {}) {
  const inizio = SORGENTE.search(new RegExp(`^const ${nome} = `, 'm'));
  if (inizio < 0) {
    assert.ok(!serve, `${nome} in app.js`);
    return '';
  }
  return SORGENTE.slice(inizio, SORGENTE.indexOf(blocco ? '\n};\n' : '\n', inizio) + (blocco ? 3 : 1));
}

const ADESSO_SERVER = () => new Date().toISOString();

/** Il pannello finto: tiene le scelte d'aspetto come il vero (controllaCambi), conta le accensioni e le ricerche. */
function pannelloFinto({ cervello = {}, scelte = {}, configura = { avanzamento: null, proposta: null } } = {}) {
  const p = { cervello: { acceso: false, dal: null, inCoda: 0, freno: false, fermo: null, ...cervello }, scelte, configura, accensioni: 0, ricerche: 0 };
  p.dati = () => ({
    modo: 'vero', mac: true, installato: { spegniDopoOre: 3 },
    claudeCode: { trovato: true, collegato: true, email: 'anna.verdi@studio.example', account: { cartella: '~/conti/lavoro', diSerie: false } },
    cervello: { ...p.cervello }, configura: p.configura, aspetto: A.aspettoPieno(p.scelte), adesso: ADESSO_SERVER(),
  });
  p.api = async (rotta, corpo) => {
    if (rotta === '/api/aspetto') {
      p.scelte = controllaCambi(p.scelte, corpo);
      return { ok: true, aspetto: A.aspettoPieno(p.scelte) };
    }
    if (rotta === '/api/cervello' && corpo.azione === 'accendi') {
      // come il vero: rifiuta solo quando il segno «acceso» c'è già; prima apre un'altra finestra
      if (p.cervello.acceso) throw new Error('Il cervello è già acceso.');
      p.accensioni += 1;
      return { ok: true, messaggio: 'Accendo il cervello: si apre la sua finestra.' };
    }
    if (rotta === '/api/configura' && corpo.azione === 'cerca') {
      p.ricerche += 1;
      const ora = ADESSO_SERVER();
      p.configura = {
        avanzamento: { stato: 'finito', iniziato: ora, passi: [{ id: 'md', stato: 'fatto' }, { id: 'chiavi', stato: 'fatto' }] },
        proposta: { cercato: ora, finito: ora, voci: [{ id: 'gh', tipo: 'gh', nome: 'GitHub', si: true, gia: false, esito: null }] },
      };
      return { ok: true };
    }
    throw new Error(`rotta inattesa: ${rotta} ${JSON.stringify(corpo)}`);
  };
  return p;
}

class Elemento {
  constructor(dataset, disabled) {
    this.dataset = dataset;
    this.disabled = disabled;
  }

  closest() {
    return this;
  }
}

/** Una pagina aperta sul pannello: le funzioni vere di app.js, con la rete e il disegno finti. */
async function apriPagina(pannello) {
  const schermo = { html: '' };
  const timer = [];
  const corpo = [
    costante('MS_ACCENDO', { serve: false }),
    'let codaAspetto = Promise.resolve();',
    'let scelteInCoda = 0;',
    costante('stato', { blocco: true }),
    costante('adesso'),
    'const document = { body: { dataset: {} } };',
    'const window = { location: { hash: "" } };',
    'const nodi = {};',
    'function riordinaUi() {}',
    'function applicaAspetto() {}',
    'function api(rotta, corpo) { return pannello.api(rotta, corpo); }',
    'function aggiorna() { return Promise.resolve().then(() => accogli(pannello.dati())); }',
    'function disegna() { schermo.html = stato.ui.benvenuto ? V.benvenuto(stato.dati, new Date(adesso()), stato.ui) : V.vista("personalizza", stato.dati, new Date(adesso()), stato.ui); }',
    ...['accogli', 'alClic', 'apriBenvenuto', 'seguiBenvenuto', 'vaiAlPasso', 'avantiBenvenuto', 'chiudiBenvenuto', 'esegui', 'azioneCervello', 'salvaAspetto', 'mandaAspetto'].map((n) => funzione(n)),
    ...['ricordaBenvenuto', 'tieniAccendo', 'lasciaAccendo'].map((n) => funzione(n, false)),
    'return { stato, alClic, aggiorna };',
  ].join('\n');
  const nomi = ['V', 'A', 'avanzamentoDi', 'azioneConfigura', 'propostaConfigura', 'pannello', 'schermo', 'Element', 'setTimeout', 'clearTimeout'];
  const valori = [V, A, avanzamentoDi, azioneConfigura, propostaDi, pannello, schermo, Elemento, (fn, ms) => timer.push({ fn, ms }), () => {}];
  const app = new Function(...nomi, corpo)(...valori);
  await app.aggiorna();
  await calma();
  return {
    stato: app.stato,
    get html() {
      return schermo.html;
    },
    /** Il pulsante con questa azione, com'è disegnato adesso: etichetta e se si può premere. */
    pulsante(azione) {
      const m = schermo.html.match(new RegExp(`<button[^>]*data-azione="${azione}"[^>]*>(.*?)</button>`, 's'));
      if (!m) return null;
      return { etichetta: m[1].replace(/<[^>]*>/g, '').trim(), fermo: /\sdisabled[\s>]/.test(m[0]) };
    },
    /** Un clic come quello della persona: sul pulsante che si vede, che non fa niente se è fermo. */
    async clicca(azione) {
      const p = this.pulsante(azione);
      assert.ok(p, `il pulsante «${azione}» si vede`);
      app.alClic({ target: new Elemento({ azione }, p.fermo) });
      await calma();
      return p;
    },
    /** Il pannello manda dati nuovi (il giro di ogni pochi secondi). */
    async giro() {
      await app.aggiorna();
      await calma();
    },
    /** Passa il tempo: scattano i timer della pagina. */
    async passaIlTempo() {
      for (const t of timer.splice(0)) t.fn();
      await calma();
    },
  };
}

async function calma() {
  for (let i = 0; i < 30; i += 1) await new Promise((r) => setImmediate(r));
}

const PARTITO = () => ({ acceso: true, dal: new Date(Date.now() - 60000).toISOString(), vivo: true });

test('due clic di fila su «Accendi il cervello»: una finestra sola; il pulsante torna quando arrivano i dati o dopo una decina di secondi', async () => {
  const pannello = pannelloFinto();
  const pagina = await apriPagina(pannello);
  assert.equal(pagina.stato.ui.benvenuto?.passo, 'claude');
  assert.deepEqual(pagina.pulsante('cervello-accendi'), { etichetta: 'Accendi il cervello', fermo: false });
  // primo clic: il pannello apre la finestra; la sessione scrive «acceso» solo qualche secondo dopo
  await pagina.clicca('cervello-accendi');
  assert.equal(pannello.accensioni, 1);
  // secondo clic subito dopo, e uno dopo un giro di dati che dicono ancora «spento»: niente seconda finestra
  await pagina.clicca('cervello-accendi');
  await pagina.giro();
  await pagina.clicca('cervello-accendi');
  assert.equal(pannello.accensioni, 1, 'una finestra sola');
  assert.deepEqual(pagina.pulsante('cervello-accendi'), { etichetta: 'Accendo…', fermo: true });
  // arriva «acceso»: il passo 1 dice che si sta accendendo, senza pulsante da premere
  pannello.cervello = { ...pannello.cervello, acceso: true, dal: ADESSO_SERVER(), vivo: false };
  await pagina.giro();
  assert.equal(pagina.pulsante('cervello-accendi'), null);
  assert.match(pagina.html, /data-k="cervello-accendendo"/);
  assert.equal(pagina.stato.ui.inCorso.cervello, undefined);

  // il cervello non arriva mai (la finestra chiusa subito): dopo una decina di secondi si può riprovare
  const lento = pannelloFinto();
  const seconda = await apriPagina(lento);
  await seconda.clicca('cervello-accendi');
  assert.equal(seconda.pulsante('cervello-accendi').fermo, true);
  await seconda.passaIlTempo();
  assert.deepEqual(seconda.pulsante('cervello-accendi'), { etichetta: 'Accendi il cervello', fermo: false });
  await seconda.clicca('cervello-accendi');
  assert.equal(lento.accensioni, 2, 'dopo l\'attesa il clic vale');

  // la sessione scrive un problema (il login): si vede subito, con il pulsante
  const login = pannelloFinto();
  const terza = await apriPagina(login);
  await terza.clicca('cervello-accendi');
  login.cervello = { ...login.cervello, problema: { motivo: 'login', testo: 'Il cervello non è partito: entra in Claude Code.' } };
  await terza.giro();
  assert.equal(terza.pulsante('cervello-accendi').fermo, false);

  // in Personalizza lo stesso (il benvenuto rimandato)
  const pers = pannelloFinto({ scelte: { benvenuto: { chiuso: true } } });
  const quarta = await apriPagina(pers);
  assert.equal(quarta.stato.ui.benvenuto, null);
  await quarta.clicca('cervello-accendi');
  await quarta.clicca('cervello-accendi');
  assert.equal(pers.accensioni, 1);
  // un «accendi» rifiutato (per esempio già acceso) non tiene fermo il pulsante
  const gia = pannelloFinto({ scelte: { benvenuto: { chiuso: true } } });
  const quinta = await apriPagina(gia);
  gia.cervello.acceso = true;
  await quinta.clicca('cervello-accendi');
  assert.equal(quinta.stato.ui.inCorso.cervello, undefined);
});

test('la ricarica al passo 3 riprende dal passo 3; dopo «Comincia» il benvenuto non si riapre', async () => {
  const pannello = pannelloFinto({ cervello: PARTITO() });
  const pagina = await apriPagina(pannello);
  // il cervello è partito: si comincia da «Mi configuro da solo», e la ricerca parte da sola
  assert.equal(pagina.stato.ui.benvenuto.passo, 'configura');
  assert.equal(pannello.ricerche, 1);
  await pagina.clicca('benvenuto-avanti');
  assert.equal(pagina.stato.ui.benvenuto.passo, 'fine');
  assert.match(pagina.html, /data-azione="benvenuto-fine"/);

  const ricaricata = await apriPagina(pannello);
  assert.equal(ricaricata.stato.ui.benvenuto?.passo, 'fine', 'riprende dal passo 3');
  assert.equal(pannello.ricerche, 1, 'nessuna ricerca rifatta');
  // con il cervello spento nel frattempo: sempre il passo 3, che lo dice con «Riaccendi»
  pannello.cervello = { acceso: false, dal: null };
  const spento = await apriPagina(pannello);
  assert.equal(spento.stato.ui.benvenuto?.passo, 'fine');
  assert.match(spento.html, /Quasi fatto: il cervello è spento\./);
  // riacceso: «pronto»; «Comincia»: fatto, e una ricarica non lo riapre
  pannello.cervello = PARTITO();
  const ancora = await apriPagina(pannello);
  assert.equal(ancora.stato.ui.benvenuto.passo, 'fine');
  assert.match(ancora.html, /Fatto: .* è pronto\./);
  assert.equal(pannello.ricerche, 1);
  await ancora.clicca('benvenuto-fine');
  assert.equal(pannello.scelte.benvenuto.fatto, true);
  const dopo = await apriPagina(pannello);
  assert.equal(dopo.stato.ui.benvenuto, null);
});

test('la proposta si riprende solo se è di questo benvenuto: «Rivedi il benvenuto» giorni dopo e chi arriva dalla 0.5 cercano di nuovo', async () => {
  const vecchia = {
    avanzamento: { stato: 'finito', iniziato: '2026-11-30T10:00:00.000Z', passi: [{ id: 'md', stato: 'fatto' }, { id: 'chiavi', stato: 'fatto' }] },
    proposta: {
      cercato: '2026-11-30T10:00:00.000Z', finito: '2026-11-30T10:00:05.000Z', applicata: { quando: '2026-11-30T10:01:00.000Z' },
      voci: [{ id: 'gh', tipo: 'gh', nome: 'GitHub', si: true, gia: false, esito: { quando: '2026-11-30T10:01:00.000Z', ok: true } }],
    },
  };
  // «Rivedi il benvenuto» da Personalizza, con il benvenuto fatto giorni fa e i suoi tre numeri
  const pannello = pannelloFinto({ cervello: PARTITO(), scelte: { benvenuto: { fatto: true, passo: 'fine', ricerca: '2026-11-30T09:59:59.000Z' } }, configura: structuredClone(vecchia) });
  const pagina = await apriPagina(pannello);
  assert.equal(pagina.stato.ui.benvenuto, null);
  await pagina.clicca('benvenuto-apri');
  assert.equal(pagina.stato.ui.benvenuto.passo, 'claude');
  await pagina.clicca('benvenuto-avanti');
  assert.equal(pagina.stato.ui.benvenuto.passo, 'configura');
  assert.equal(pannello.ricerche, 1, 'una ricerca nuova');
  assert.doesNotMatch(pagina.html, /Ecco com'è andata/);
  assert.match(pagina.html, /Ecco cosa ho trovato/);
  // e una ricarica adesso riprende la proposta nuova, senza rifarla
  const ricaricata = await apriPagina(pannello);
  assert.equal(pannello.ricerche, 1);
  assert.equal(ricaricata.stato.ui.benvenuto, null, 'fatto: non si riapre da solo');

  // dalla 0.5.4: il benvenuto mai finito, il cervello partito, la proposta di «Configurati da solo» di giorni fa
  const vecchio = pannelloFinto({ cervello: PARTITO(), configura: structuredClone(vecchia) });
  const aggiornato = await apriPagina(vecchio);
  assert.equal(aggiornato.stato.ui.benvenuto.passo, 'configura');
  assert.equal(vecchio.ricerche, 1, 'la proposta di prima non è di questo benvenuto');
  assert.doesNotMatch(aggiornato.html, /Ecco com'è andata/);
  const ricarica = await apriPagina(vecchio);
  assert.equal(ricarica.stato.ui.benvenuto.passo, 'configura');
  assert.equal(vecchio.ricerche, 1, 'la sua sì: ricaricando non si rifà');
  assert.match(ricarica.html, /Ecco cosa ho trovato/);
});

test('«Più tardi» e la riapertura: non è più rimandato, la ricarica a metà riprende, la ricerca è quella nuova', async () => {
  const pannello = pannelloFinto();
  const pagina = await apriPagina(pannello);
  assert.equal(pagina.pulsante('benvenuto-chiudi')?.etichetta, 'Più tardi');
  await pagina.clicca('benvenuto-chiudi');
  assert.equal(pannello.scelte.benvenuto.chiuso, true);
  assert.equal((await apriPagina(pannello)).stato.ui.benvenuto, null, 'rimandato: non si apre da solo');
  // la riga in home riapre il benvenuto; il cervello parte e si va avanti da soli, con la ricerca
  assert.match(V.rigaRiprendiBenvenuto(pagina.stato.dati), /data-k="riprendi-benvenuto"/);
  await pagina.clicca('benvenuto-apri');
  assert.equal(pannello.scelte.benvenuto.chiuso, false);
  pannello.cervello = PARTITO();
  await pagina.giro();
  assert.equal(pagina.stato.ui.benvenuto.passo, 'configura');
  assert.equal(pannello.ricerche, 1);
  const ricaricata = await apriPagina(pannello);
  assert.equal(ricaricata.stato.ui.benvenuto?.passo, 'configura');
  assert.equal(pannello.ricerche, 1);
  // con il passo raggiunto scritto: la riga in home la seconda volta riparte dal passo 1
  assert.equal(pannello.scelte.benvenuto.passo, 'configura');
});

test('il passo 1 va avanti da solo solo con il cervello partito (non appena «acceso»), e una volta sola', async () => {
  const pannello = pannelloFinto({ cervello: { acceso: true, dal: ADESSO_SERVER(), vivo: false } });
  const pagina = await apriPagina(pannello);
  assert.equal(pagina.stato.ui.benvenuto.passo, 'claude');
  await pagina.giro();
  assert.equal(pagina.stato.ui.benvenuto.passo, 'claude');
  assert.equal(pannello.ricerche, 0);
  // il primo segno di vita: «Mi configuro da solo», e la ricerca parte
  pannello.cervello = { ...pannello.cervello, vivo: true };
  await pagina.giro();
  assert.equal(pagina.stato.ui.benvenuto.passo, 'configura');
  assert.equal(pannello.ricerche, 1);
  // ricaricando: lo stesso passo, nessuna ricerca rifatta; e i giri dopo non la rilanciano
  const ricaricata = await apriPagina(pannello);
  assert.equal(ricaricata.stato.ui.benvenuto.passo, 'configura');
  await ricaricata.giro();
  assert.equal(pannello.ricerche, 1);
});
