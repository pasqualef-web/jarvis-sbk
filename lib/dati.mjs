// Lo strato dati: tutto lo stato di Jarvis SBK sta in file dentro una cartella (`dati/`).
// Giro, esecutore, comandi e server passano tutti da qui: nessuno scrive i file a mano.
// Le forme stanno in docs/CONTRATTO.md.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { ErroreJarvis } from './errori.mjs';
import { aggiornaJson, aggiungiRiga, conBlocco, creaCartella, idCasuale, leggiJson, leggiRighe, scriviAtomico, scriviJson } from './file.mjs';
import { chiavePersona, leggiDimenticati } from './memoria.mjs';
import { immaginiPulite } from './immagini.mjs';
import { nascitaDiQuestoProcesso } from './sistema.mjs';

const ID_ORDINE = /^[a-z0-9]{16}$/;
const ID_GENERICO = /^[A-Za-z0-9_.:-]{1,80}$/;
const STATI_ORDINE = ['nuovo', 'preso', 'fatto', 'bloccato'];
const MASSIMO_ORDINI_APERTI = 50;

function nonTrovato(cosa) {
  return new ErroreJarvis(`${cosa} non esiste.`, { http: 404 });
}

/**
 * Apre la cartella dei dati.
 * @param {string} cartella
 * @param {{ orologio?: () => Date }} [opzioni] l'orologio si può sostituire nelle prove
 */
export function apriDati(cartella, { orologio = () => new Date() } = {}) {
  creaCartella(cartella);
  const f = (nome) => path.join(cartella, nome);
  const cartellaOrdini = f('ordini');
  creaCartella(cartellaOrdini);

  let ultimoMs = 0;
  /** Millisecondi sempre crescenti, anche con due scritture nello stesso istante. */
  function ms() {
    const ora = orologio().getTime();
    ultimoMs = ora > ultimoMs ? ora : ultimoMs + 1;
    return ultimoMs;
  }
  const adesso = () => orologio().toISOString();

  // ----- chat -----------------------------------------------------------------------------------------

  /**
   * Aggiunge un messaggio alla chat. `da`: `tu`, `jarvis` o `sistema`. Un messaggio della persona può portare delle
   * immagini (già salvate da lib/immagini.mjs) e allora può anche non avere testo.
   */
  function aggiungiMessaggio({ da, testo, ordine, fonti, rif, immagini }) {
    if (!['tu', 'jarvis', 'sistema'].includes(da)) throw new ErroreJarvis('Mittente del messaggio non valido.');
    const pulito = String(testo ?? '').trim();
    const sueImmagini = da === 'tu' ? immaginiPulite(immagini) : [];
    if (!pulito && !sueImmagini.length) throw new ErroreJarvis('Il messaggio è vuoto.');
    const messaggio = { id: `${da[0]}-${ms()}`, da, testo: pulito.slice(0, 4000), quando: adesso() };
    if (sueImmagini.length) messaggio.immagini = sueImmagini;
    if (ordine) messaggio.ordine = ordine;
    if (Array.isArray(fonti) && fonti.length) messaggio.fonti = fonti.slice(0, 20);
    if (rif && typeof rif === 'object' && typeof rif.tipo === 'string' && typeof rif.id === 'string') {
      messaggio.rif = { tipo: rif.tipo, id: rif.id };
    }
    aggiungiRiga(f('chat.jsonl'), messaggio);
    return messaggio;
  }

  function chat(limite = 200) {
    return leggiRighe(f('chat.jsonl'))
      .filter((m) => typeof m.id === 'string' && typeof m.testo === 'string' && typeof m.quando === 'string')
      .slice(-limite);
  }

  // ----- ordini ---------------------------------------------------------------------------------------

  function fileOrdine(id) {
    if (typeof id !== 'string' || !ID_ORDINE.test(id)) throw new ErroreJarvis('Identificativo dell\'ordine non valido.');
    return path.join(cartellaOrdini, `${id}.json`);
  }

  function tuttiGliOrdini() {
    let nomi = [];
    try {
      nomi = fs.readdirSync(cartellaOrdini);
    } catch {
      return [];
    }
    const ordini = [];
    for (const nome of nomi) {
      const m = nome.match(/^([a-z0-9]{16})\.json$/);
      if (!m) continue;
      const ordine = leggiJson(path.join(cartellaOrdini, nome), null);
      // l'id scritto dentro deve essere quello del nome: un file messo lì a mano non passa per un altro
      if (ordine && ordine.id === m[1] && STATI_ORDINE.includes(ordine.stato)) ordini.push(ordine);
    }
    return ordini.sort((a, b) => (a.creato < b.creato ? -1 : a.creato > b.creato ? 1 : a.id < b.id ? -1 : 1));
  }

  /**
   * Crea un ordine: `testo` (un messaggio della chat), `decisione` (un Sì o un No), `giro`, oppure i due che Jarvis
   * scrive da solo per il cervello in modalità vero: `fonti` («leggi le fonti») e `brief` («prepara il brief di
   * questa riunione»), e `storico` («leggi lo storico delle ultime settimane per SBK», lo chiede la persona con
   * `jarvis.mjs storico`). Di `giro`, di `fonti`, di `storico` e di `brief` per la stessa riunione ce n'è al massimo
   * uno aperto.
   */
  function creaOrdine({ tipo, testo, decisione, riunione, settimane, salta = 0, suMisura, invio, immagini }) {
    if (!['testo', 'decisione', 'giro', 'fonti', 'brief', 'storico', 'su-misura', 'invio'].includes(tipo)) throw new ErroreJarvis('Tipo di ordine non valido.');
    const aperti = tuttiGliOrdini().filter((o) => o.stato === 'nuovo' || o.stato === 'preso');
    if (aperti.length >= MASSIMO_ORDINI_APERTI) {
      throw new ErroreJarvis('Ci sono già troppi ordini in attesa: aspetta che vengano eseguiti.', { http: 429 });
    }
    if (tipo === 'storico' && !(Number.isInteger(settimane) && settimane >= 1 && settimane <= 12)) {
      throw new ErroreJarvis('Lo storico si legge per un numero intero di settimane, da 1 a 12.');
    }
    // un pezzo della storia: salta le settimane più recenti, senza andare oltre le 12 settimane indietro
    if (tipo === 'storico' && !(Number.isInteger(salta) && salta >= 0 && settimane + salta <= 12)) {
      throw new ErroreJarvis('Le settimane da saltare sono un numero intero da 0, e con quelle da leggere non si va oltre le 12 settimane indietro.');
    }
    if (tipo === 'giro' || tipo === 'fonti' || tipo === 'storico') {
      const gia = aperti.find((o) => o.tipo === tipo);
      if (gia) return gia;
    }
    // un invio automatico la cui attesa è finita (lib/invii.mjs): lo crea solo il pannello, uno per invio
    if (tipo === 'invio') {
      if (!/^inv_[a-z0-9]{10}$/.test(String(invio ?? ''))) throw new ErroreJarvis('Ordine di invio non valido.');
      const gia = aperti.find((o) => o.tipo === 'invio' && o.invio === invio);
      if (gia) return gia;
    }
    // un appuntamento della persona (lib/sumisura.mjs): lo crea solo il giro, uno solo aperto per adattamento
    if (tipo === 'su-misura') {
      if (!/^m_[a-z0-9]{8}$/.test(String(suMisura?.id ?? '')) || !['appuntamento', 'riquadro'].includes(suMisura?.cosa)) throw new ErroreJarvis('Ordine su misura non valido.');
      const gia = aperti.find((o) => o.tipo === 'su-misura' && o.suMisura?.id === suMisura.id);
      if (gia) return gia;
    }
    if (tipo === 'brief') {
      if (!ID_GENERICO.test(String(riunione ?? ''))) throw new ErroreJarvis('Riunione non valida.');
      const gia = aperti.find((o) => o.tipo === 'brief' && o.riunione === riunione);
      if (gia) return gia;
    }
    const ordine = { id: idCasuale(16), tipo, stato: 'nuovo', creato: new Date(ms()).toISOString() };
    // questi li può eseguire solo il cervello: nascono già affidati a lui
    if (tipo === 'fonti' || tipo === 'brief' || tipo === 'storico' || tipo === 'su-misura' || tipo === 'invio') ordine.per = 'cervello';
    if (tipo === 'invio') ordine.invio = invio;
    if (tipo === 'su-misura') ordine.suMisura = { id: suMisura.id, cosa: suMisura.cosa, previsto: typeof suMisura.previsto === 'string' ? suMisura.previsto : null };
    if (tipo === 'brief') ordine.riunione = riunione;
    if (tipo === 'storico') {
      // la finestra si fissa adesso, così il cervello legge esattamente quella anche se prende l'ordine più tardi
      ordine.settimane = settimane;
      if (salta) ordine.salta = salta;
      ordine.da = new Date(ms() - (settimane + salta) * 7 * 86400000).toISOString();
      ordine.a = new Date(ms() - salta * 7 * 86400000).toISOString();
    }
    if (tipo === 'testo') {
      const pulito = typeof testo === 'string' ? testo.trim() : '';
      // con le immagini della chat (lib/immagini.mjs) il testo può mancare
      const sueImmagini = immaginiPulite(immagini).map(({ id, tipo: t }) => ({ id, tipo: t }));
      if ((!pulito && !sueImmagini.length) || pulito.length > 2000) throw new ErroreJarvis('Il messaggio deve avere fra 1 e 2000 caratteri.');
      ordine.testo = pulito;
      if (sueImmagini.length) ordine.immagini = sueImmagini;
    }
    if (tipo === 'decisione') {
      if (!decisione || !ID_GENERICO.test(decisione.id ?? '') || !['si', 'no'].includes(decisione.risposta)) {
        throw new ErroreJarvis('Decisione non valida.');
      }
      ordine.decisione = { id: decisione.id, risposta: decisione.risposta };
    }
    scriviJson(fileOrdine(ordine.id), ordine);
    return ordine;
  }

  /** Gli ordini nuovi che esegue l'esecutore: quelli affidati al cervello non sono suoi. */
  function ordiniNuovi() {
    return tuttiGliOrdini().filter((o) => o.stato === 'nuovo' && !o.per);
  }

  function ordiniAperti() {
    return tuttiGliOrdini().filter((o) => o.stato === 'nuovo' || o.stato === 'preso');
  }

  /** Gli ordini affidati al cervello (la sessione di Claude Code): i nuovi, e con `tutti` anche quelli già presi. */
  function ordiniPerCervello({ tutti = false } = {}) {
    return tuttiGliOrdini().filter((o) => o.per === 'cervello' && (o.stato === 'nuovo' || (tutti && o.stato === 'preso')));
  }

  function leggiOrdine(id) {
    const ordine = leggiJson(fileOrdine(id), null);
    if (!ordine || ordine.id !== id) throw nonTrovato('L\'ordine');
    return ordine;
  }

  /** Affida un ordine nuovo al cervello (`a = 'cervello'`) oppure lo riprende per l'esecutore (`a = null`). */
  function affidaOrdine(id, a) {
    if (a !== 'cervello' && a !== null) throw new ErroreJarvis('Un ordine si affida al cervello oppure a nessuno.');
    const file = fileOrdine(id);
    return conBlocco(file, () => {
      const ordine = leggiJson(file, null);
      if (!ordine || ordine.stato !== 'nuovo') return null;
      if (a) ordine.per = a;
      else delete ordine.per;
      scriviJson(file, ordine);
      return ordine;
    });
  }

  /** Aggiunge una riga di avanzamento a un ordine preso. Restano le ultime dieci. */
  function rispostaOrdine(id, testo) {
    const pulito = String(testo ?? '').trim();
    if (!pulito || pulito.length > 1000) throw new ErroreJarvis('La risposta deve avere fra 1 e 1000 caratteri.');
    const file = fileOrdine(id);
    return conBlocco(file, () => {
      const ordine = leggiJson(file, null);
      if (!ordine) throw nonTrovato('L\'ordine');
      if (ordine.stato !== 'preso') throw new ErroreJarvis('Si risponde solo a un ordine preso in carico.', { http: 409 });
      ordine.risposte = [...(Array.isArray(ordine.risposte) ? ordine.risposte : []), { quando: adesso(), testo: pulito }].slice(-10);
      scriviJson(file, ordine);
      return ordine;
    });
  }

  /** Prende in carico un ordine nuovo. Restituisce `null` se qualcun altro l'ha già preso. */
  function prendiOrdine(id) {
    const file = fileOrdine(id);
    return conBlocco(file, () => {
      const ordine = leggiJson(file, null);
      if (!ordine || ordine.stato !== 'nuovo') return null;
      ordine.stato = 'preso';
      ordine.preso = adesso();
      scriviJson(file, ordine);
      return ordine;
    });
  }

  /** Chiude un ordine preso: `fatto` oppure `bloccato`, sempre con una frase di esito. */
  function chiudiOrdine(id, { stato, esito }) {
    if (!['fatto', 'bloccato'].includes(stato)) throw new ErroreJarvis('Un ordine si chiude come «fatto» o «bloccato».');
    const file = fileOrdine(id);
    return conBlocco(file, () => {
      const ordine = leggiJson(file, null);
      if (!ordine) throw nonTrovato('L\'ordine');
      if (ordine.stato !== 'preso') throw new ErroreJarvis('Si può chiudere solo un ordine preso in carico.', { http: 409 });
      ordine.stato = stato;
      ordine.chiuso = adesso();
      ordine.esito = String(esito ?? '').trim().slice(0, 1000) || (stato === 'fatto' ? 'Fatto.' : 'Bloccato.');
      scriviJson(file, ordine);
      return ordine;
    });
  }

  /** Toglie gli ordini chiusi da più di `giorni` giorni. Quelli aperti restano sempre. */
  function pulisciOrdini(giorni = 7) {
    const limite = orologio().getTime() - giorni * 86400000;
    let tolti = 0;
    for (const ordine of tuttiGliOrdini()) {
      if ((ordine.stato === 'fatto' || ordine.stato === 'bloccato') && new Date(ordine.chiuso ?? ordine.creato).getTime() < limite) {
        fs.rmSync(fileOrdine(ordine.id), { force: true });
        tolti += 1;
      }
    }
    return tolti;
  }

  // ----- giorno ---------------------------------------------------------------------------------------

  function leggiGiorno() {
    const dato = leggiJson(f('giorno.json'), null);
    return dato && dato.giorno ? dato : null;
  }

  /** Salva il brief del giorno. Dice se è cambiato e se è il primo di una data nuova. */
  function salvaGiorno(giorno) {
    let esito = { cambiato: false, nuovoGiorno: false };
    aggiornaJson(f('giorno.json'), null, (prima) => {
      const uguale = prima && JSON.stringify(prima.giorno) === JSON.stringify(giorno);
      if (uguale) return undefined;
      esito = { cambiato: true, nuovoGiorno: !prima || prima.giorno?.data !== giorno.data };
      return { aggiornato: adesso(), giorno };
    });
    return esito;
  }

  // ----- bozze ----------------------------------------------------------------------------------------

  function leggiBozze() {
    const dato = leggiJson(f('bozze.json'), null);
    return Array.isArray(dato?.bozze) ? dato.bozze : [];
  }

  /** La chiave che dice «è la stessa bozza»: stesso motivo, stesso destinatario, stesso oggetto ricevuto. */
  function chiaveBozza({ motivo, persona, oggettoRicevuto }) {
    const chi = (persona?.email || persona?.nome || '').toLowerCase();
    return `${motivo}|${chi}|${(oggettoRicevuto ?? '').toLowerCase()}`;
  }

  /** Aggiunge una bozza se non c'è già. Restituisce `{ bozza, nuova }`. */
  function aggiungiBozza(dati) {
    let esito = null;
    aggiornaJson(f('bozze.json'), { bozze: [] }, (prima) => {
      const bozze = Array.isArray(prima?.bozze) ? prima.bozze : [];
      const chiave = chiaveBozza(dati);
      const gia = bozze.find((b) => b.chiave === chiave);
      if (gia) {
        esito = { bozza: gia, nuova: false };
        return undefined;
      }
      const ora = adesso();
      const bozza = {
        id: `bozza_${idCasuale(10)}`,
        chiave,
        motivo: dati.motivo,
        persona: dati.persona,
        oggettoRicevuto: dati.oggettoRicevuto ?? null,
        ricevuta: dati.ricevuta ?? null,
        a: dati.a ?? dati.persona?.email ?? null,
        oggetto: dati.oggetto ?? null,
        testo: dati.testo,
        testoSbk: dati.testo,
        fondataSu: dati.fondataSu ?? null,
        stato: 'pronta',
        modificata: false,
        creata: ora,
        aggiornata: ora,
      };
      esito = { bozza, nuova: true };
      return { aggiornato: ora, bozze: [...bozze, bozza] };
    });
    return esito;
  }

  /**
   * Quello che la persona fa su una bozza: `salva` (ha cambiato il testo), `inviata` (l'ha mandata lei),
   * `scarta`, `ripristina` (torna al testo di SBK e la riapre). Jarvis non invia mai niente.
   */
  function azioneBozza(id, azione, testo) {
    if (!ID_GENERICO.test(String(id ?? ''))) throw new ErroreJarvis('Identificativo della bozza non valido.');
    let esito = null;
    aggiornaJson(f('bozze.json'), { bozze: [] }, (prima) => {
      const bozze = Array.isArray(prima?.bozze) ? prima.bozze : [];
      const bozza = bozze.find((b) => b.id === id);
      if (!bozza) throw nonTrovato('La bozza');
      if (azione === 'salva') {
        const pulito = typeof testo === 'string' ? testo.replace(/\r\n?/g, '\n').trim() : '';
        if (!pulito || pulito.length > 8000) throw new ErroreJarvis('Il testo della bozza deve avere fra 1 e 8000 caratteri.');
        if (bozza.stato !== 'pronta') throw new ErroreJarvis('Questa bozza è già chiusa: riaprila prima di cambiarla.', { http: 409 });
        bozza.testo = pulito;
        bozza.modificata = pulito !== bozza.testoSbk;
      } else if (azione === 'inviata') {
        bozza.stato = 'inviata';
      } else if (azione === 'scarta') {
        bozza.stato = 'scartata';
      } else if (azione === 'ripristina') {
        bozza.testo = bozza.testoSbk;
        bozza.modificata = false;
        bozza.stato = 'pronta';
      } else {
        throw new ErroreJarvis('Azione sulla bozza non valida.');
      }
      bozza.aggiornata = adesso();
      esito = bozza;
      return { aggiornato: bozza.aggiornata, bozze };
    });
    return esito;
  }

  // ----- task -----------------------------------------------------------------------------------------

  function leggiTask() {
    const dato = leggiJson(f('task.json'), null);
    return Array.isArray(dato?.task) ? dato.task : [];
  }

  function salvaTask(task) {
    scriviJson(f('task.json'), { aggiornato: adesso(), task });
  }

  const gruppo = (valore) => (valore && typeof valore === 'object' && !Array.isArray(valore) ? valore : {});

  /** Quello che è stato segnato a mano sui task: quali sono fatti, a che punto sono, quali aspettano la persona. */
  function leggiTaskStato() {
    const dato = leggiJson(f('task-stato.json'), null) ?? {};
    return { fatti: gruppo(dato.fatti), punti: gruppo(dato.punti), attese: gruppo(dato.attese) };
  }

  function cambiaTaskStato(fn) {
    aggiornaJson(f('task-stato.json'), {}, (prima) => {
      const stato = { fatti: gruppo(prima?.fatti), punti: gruppo(prima?.punti), attese: gruppo(prima?.attese) };
      fn(stato);
      return stato;
    });
  }

  function controllaIdTask(id) {
    if (!ID_GENERICO.test(String(id ?? ''))) throw new ErroreJarvis('Identificativo del task non valido.');
    if (!leggiTask().some((t) => t.id === id)) throw nonTrovato('Il task');
  }

  /** Segna un task come fatto per scelta della persona; riaprirlo toglie la sua scelta e torna lo stato calcolato. */
  function segnaTask(id, fatto) {
    controllaIdTask(id);
    cambiaTaskStato((stato) => {
      if (fatto) stato.fatti[id] = { quando: adesso() };
      else delete stato.fatti[id];
    });
  }

  /**
   * Scrive a che punto è un task (una frase), oppure la toglie con `testo` vuoto.
   * Con `aspetta` il task passa a «aspetta te»: il lavoro è fermo finché la persona non fa la sua parte.
   */
  function mettiPunto(id, testo, { aspetta = false } = {}) {
    controllaIdTask(id);
    const pulito = String(testo ?? '').replace(/\s+/g, ' ').trim();
    if (pulito.length > 240) throw new ErroreJarvis('Il punto deve stare in 240 caratteri.');
    if (aspetta && !pulito) throw new ErroreJarvis('Per mettere un task in attesa scrivi cosa serve dalla persona.');
    cambiaTaskStato((stato) => {
      if (pulito) stato.punti[id] = { testo: pulito, quando: adesso() };
      else delete stato.punti[id];
      if (aspetta) stato.attese[id] = { quando: adesso() };
      else delete stato.attese[id];
    });
  }

  // ----- riunioni, decisioni, raffreddamento, persone, stato --------------------------------------------

  function leggiRiunioni() {
    const dato = leggiJson(f('riunioni.json'), null);
    return Array.isArray(dato?.riunioni) ? dato.riunioni : [];
  }

  function salvaRiunioni(riunioni) {
    scriviJson(f('riunioni.json'), { aggiornato: adesso(), riunioni });
  }

  function leggiDecisioni() {
    const dato = leggiJson(f('decisioni.json'), null);
    return Array.isArray(dato?.decisioni) ? dato.decisioni : [];
  }

  /**
   * Chi è il cervello acceso, se c'è: `{ pid, dal, nato? }` scritto da `cervello/sessione.mjs`. `nato` è quando è nato
   * il processo che l'ha scritto (manca nei segni scritti da una versione di prima).
   */
  function leggiCervello() {
    const dato = leggiJson(f('cervello.json'), null);
    if (!(dato && Number.isInteger(dato.pid) && typeof dato.dal === 'string')) return null;
    const segno = Number.isFinite(dato.nato) ? { pid: dato.pid, dal: dato.dal, nato: dato.nato } : { pid: dato.pid, dal: dato.dal };
    // con quale account è partito: la cartella, oppure null (quello di serie); manca nei segni di prima della 0.6.0
    if (Object.hasOwn(dato, 'account') && (dato.account === null || typeof dato.account === 'string')) segno.account = dato.account;
    return segno;
  }

  /**
   * Segna il cervello acceso. Lo scrive sempre il processo stesso (`pid` è il suo): `nato` è quando è nato lui, e
   * nelle prove si può dare a mano. `account`: la cartella dell'account di Claude Code con cui parte (`null` = quello
   * di serie), così la pagina sa quale usa davvero anche dopo un cambio di account a cervello acceso.
   */
  function scriviCervello(pid, { nato = nascitaDiQuestoProcesso(), account } = {}) {
    scriviJson(f('cervello.json'), { pid, dal: adesso(), nato, ...(account !== undefined ? { account } : {}) });
  }

  /** Toglie il segno del cervello, ma solo se è quello di `pid`: una seconda copia non cancella quello della prima. */
  function togliCervello(pid) {
    const dato = leggiCervello();
    if (dato && dato.pid === pid) fs.rmSync(f('cervello.json'), { force: true });
  }

  /**
   * Apre una domanda per la persona, se non ce n'è già una con la stessa chiave. Restituisce `{ decisione, nuova }`.
   * `comando`, `cartella` e `richiesta` ci sono solo per le conferme di un comando (tipo `conferma`); `link` e
   * `ordine` solo per un accesso da rifare (tipo `accesso`: il sito dove rientrare e l'ordine messo da parte).
   */
  function apriDecisione({ chiave, tipo, domanda, dettaglio, persona, comando, cartella, richiesta, link, ordine }) {
    let esito = null;
    aggiornaJson(f('decisioni.json'), { decisioni: [] }, (prima) => {
      const decisioni = Array.isArray(prima?.decisioni) ? prima.decisioni : [];
      const gia = decisioni.find((d) => d.chiave === chiave && d.stato === 'aperta');
      if (gia) {
        esito = { decisione: gia, nuova: false };
        return undefined;
      }
      const decisione = { id: `dec_${idCasuale(10)}`, chiave, tipo, domanda, dettaglio: dettaglio ?? null, persona: persona ?? null, creato: adesso(), stato: 'aperta' };
      if (comando) Object.assign(decisione, { comando, cartella: cartella ?? null, richiesta: richiesta ?? null });
      if (tipo === 'accesso') Object.assign(decisione, { link: link ?? null, ordini: ordine ? [ordine] : [] });
      esito = { decisione, nuova: true };
      return { aggiornato: decisione.creato, decisioni: [...decisioni, decisione] };
    });
    return esito;
  }

  /**
   * Un altro passo bloccato sullo stesso sito di un accesso ancora aperto: il perché si aggiunge al dettaglio (al
   * massimo 1200 caratteri) e l'ordine all'elenco. `false` se c'era già, o se la domanda non è più aperta.
   */
  function aggiungiAccesso(id, { dettaglio, ordine }) {
    let aggiunto = false;
    aggiornaJson(f('decisioni.json'), { decisioni: [] }, (prima) => {
      const decisioni = Array.isArray(prima?.decisioni) ? prima.decisioni : [];
      const d = decisioni.find((x) => x.id === id && x.tipo === 'accesso' && x.stato === 'aperta');
      if (!d) return undefined;
      const ordini = Array.isArray(d.ordini) ? d.ordini : [];
      const nuovoOrdine = ordine && !ordini.includes(ordine);
      const nuovoPerche = dettaglio && !String(d.dettaglio ?? '').split(' · ').includes(dettaglio);
      if (!nuovoOrdine && !nuovoPerche) return undefined;
      if (nuovoPerche) d.dettaglio = [d.dettaglio, dettaglio].filter(Boolean).join(' · ').slice(0, 1200);
      if (nuovoOrdine) d.ordini = [...ordini, ordine].slice(-10);
      aggiunto = true;
      return { aggiornato: adesso(), decisioni };
    });
    return aggiunto;
  }

  /** Registra il Sì o il No della persona. Una decisione già chiusa non si riapre. */
  function rispondiDecisione(id, risposta) {
    if (!['si', 'no'].includes(risposta)) throw new ErroreJarvis('La risposta può essere «si» oppure «no».');
    let esito = null;
    aggiornaJson(f('decisioni.json'), { decisioni: [] }, (prima) => {
      const decisioni = Array.isArray(prima?.decisioni) ? prima.decisioni : [];
      const decisione = decisioni.find((d) => d.id === id);
      if (!decisione) throw nonTrovato('La decisione');
      if (decisione.stato !== 'aperta') throw new ErroreJarvis('A questa domanda hai già risposto.', { http: 409 });
      decisione.stato = risposta;
      decisione.risposto = adesso();
      esito = decisione;
      return { aggiornato: decisione.risposto, decisioni };
    });
    return esito;
  }

  function leggiRaffreddamento() {
    const dato = leggiJson(f('raffreddamento.json'), null);
    return dato && Array.isArray(dato.righe) ? dato : null;
  }

  function salvaRaffreddamento({ righe, avvisi }) {
    scriviJson(f('raffreddamento.json'), { aggiornato: adesso(), righe, avvisi: avvisi ?? null });
  }

  function leggiPersone() {
    const dato = leggiJson(f('persone.json'), null);
    return dato?.persone && typeof dato.persone === 'object' ? dato.persone : {};
  }

  /** Tiene la scheda di una persona già chiesta a SBK, con l'ora in cui è stata presa. */
  function ricordaPersona(persona) {
    if (!persona?.nome) return;
    // chi la persona ha tolto da «La tua memoria» non si rimette, da nessuna strada (lib/memoria.mjs)
    const dimenticate = new Set(leggiDimenticati(cartella).persone);
    if (dimenticate.has(chiavePersona(persona.email)) || dimenticate.has(chiavePersona(persona.nome))) return;
    aggiornaJson(f('persone.json'), { persone: {} }, (prima) => {
      const persone = prima?.persone && typeof prima.persone === 'object' ? prima.persone : {};
      persone[persona.nome.toLowerCase()] = { ...persona, presa: adesso() };
      return { aggiornato: adesso(), persone };
    });
  }

  /** Le PR aperte della persona, come le ha lette l'ultimo giro (modalità vero). */
  function leggiPr() {
    const dato = leggiJson(f('pr.json'), null);
    return Array.isArray(dato?.pr) ? dato.pr : [];
  }

  function salvaPr(pr) {
    scriviJson(f('pr.json'), { aggiornato: adesso(), pr });
  }

  /** Le cartelle di lavoro e a quale task lavorano, come le ha lette l'ultimo giro (modalità vero). */
  function leggiSessioni() {
    const dato = leggiJson(f('sessioni.json'), null);
    return Array.isArray(dato?.sessioni) ? dato.sessioni : [];
  }

  function salvaSessioni(sessioni) {
    scriviJson(f('sessioni.json'), { aggiornato: adesso(), sessioni });
  }

  function leggiStato() {
    return leggiJson(f('stato.json'), null) ?? {};
  }

  function salvaStato(stato) {
    scriviJson(f('stato.json'), { ...stato, aggiornato: adesso() });
  }

  // ----- token e pid del pannello -----------------------------------------------------------------------

  /** Il segreto del pannello: 32 byte casuali. Se c'è già ed è ben fatto, si riusa. */
  function leggiOCreaToken() {
    const file = f('.token');
    try {
      const esistente = fs.readFileSync(file, 'utf8').trim();
      if (/^[0-9a-f]{64}$/.test(esistente)) return esistente;
    } catch {
      // non c'è ancora
    }
    const token = crypto.randomBytes(32).toString('hex');
    scriviAtomico(file, `${token}\n`);
    return token;
  }

  return {
    cartella,
    cartellaOrdini,
    aggiungiMessaggio,
    chat,
    creaOrdine,
    ordiniNuovi,
    ordiniAperti,
    ordiniPerCervello,
    leggiOrdine,
    affidaOrdine,
    rispostaOrdine,
    leggiCervello,
    scriviCervello,
    togliCervello,
    prendiOrdine,
    chiudiOrdine,
    pulisciOrdini,
    leggiGiorno,
    salvaGiorno,
    leggiBozze,
    aggiungiBozza,
    azioneBozza,
    leggiTask,
    salvaTask,
    leggiTaskStato,
    segnaTask,
    mettiPunto,
    leggiRiunioni,
    salvaRiunioni,
    leggiDecisioni,
    apriDecisione,
    rispondiDecisione,
    aggiungiAccesso,
    leggiRaffreddamento,
    salvaRaffreddamento,
    leggiPersone,
    ricordaPersona,
    leggiPr,
    salvaPr,
    leggiSessioni,
    salvaSessioni,
    leggiStato,
    salvaStato,
    leggiOCreaToken,
  };
}
