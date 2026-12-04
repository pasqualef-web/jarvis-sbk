// Attrezzi comuni delle prove: cartelle temporanee, configurazione di prova, un orologio che si sposta a mano
// e un SBK in memoria che risponde nelle forme dell'adattatore (così giro, ordini e server si provano senza
// lanciare nessun programma).

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { normalizzaConfig } from '../lib/config.mjs';
import { ErroreSbk } from '../lib/errori.mjs';

/** Una cartella temporanea nuova, tolta alla fine della prova. */
export function cartellaTemporanea(t, prefisso = 'jarvis-sbk-') {
  const cartella = fs.mkdtempSync(path.join(os.tmpdir(), prefisso));
  t.after(() => fs.rmSync(cartella, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));
  return cartella;
}

/** Una configurazione di prova: porta scelta dal sistema, tutto dentro la cartella temporanea. */
export function configDiProva(cartella, extra = {}) {
  const fileTask = path.join(cartella, 'task-manager.json');
  if (!fs.existsSync(fileTask)) {
    fs.writeFileSync(
      fileTask,
      JSON.stringify({
        task: [
          { codice: 'ES-12', titolo: 'Preparare la proposta per il pilota Acme', stato: 'in corso', scopo: 'Dare ad Acme una proposta chiara.', metodo: 'Scrivo la proposta e te la faccio rivedere.', persona: 'Mario Rossi' },
          { codice: 'ES-18', titolo: 'Scrivere la guida di avvio per Initech', stato: 'da fare', scopo: 'Far partire Initech da sola.', metodo: 'Scaletta, stesura, prova.' },
        ],
      }),
    );
  }
  return normalizzaConfig(
    {
      pannello: { porta: 0 },
      cartellaDati: 'dati',
      giro: { minuti: 5, minutiPrimaRiunione: 30, giorniSilenzio: 7 },
      sbk: { finto: true, comando: ['node', 'sbk-che-non-esiste.mjs'], cartellaDati: 'sbk-data', tempoMassimoSecondi: 20 },
      taskManager: { tipo: 'file', file: 'task-manager.json' },
      ...extra,
    },
    cartella,
  );
}

/** Un orologio che parte da un istante fisso e si sposta solo quando lo dice la prova. */
export function orologioFinto(inizio = '2026-03-12T09:00:00Z') {
  let adesso = new Date(inizio).getTime();
  const orologio = () => new Date(adesso);
  orologio.avanti = (minuti) => {
    adesso += minuti * 60000;
  };
  return orologio;
}

const minutiDopo = (orologio, minuti) => new Date(orologio().getTime() + minuti * 60000).toISOString();

/**
 * Un SBK in memoria, nelle forme dell'adattatore. Tiene il registro delle chiamate (`chiamate`) e si può
 * rompere a comando (`rotto = 'non-raggiungibile'`) per provare cosa succede quando SBK non risponde.
 */
export function sbkInMemoria(orologio) {
  const persone = {
    'giulia conti': { id: 'person_71be20', nome: 'Giulia Conti', azienda: 'Globex', email: 'giulia.conti@globex.example', punteggio: 81.2, ultimoContatto: '2026-03-11' },
    'marco ferri': { id: 'person_0c11aa', nome: 'Marco Ferri', azienda: 'Globex', email: 'marco.ferri@globex.example', punteggio: 58.4, ultimoContatto: '2026-03-05' },
    'mario rossi': { id: 'person_3f9a1c', nome: 'Mario Rossi', azienda: 'Acme', email: 'mario.rossi@acme.example', punteggio: 72.4, ultimoContatto: '2026-03-10' },
    'tom baker': { id: 'person_5d2e9f', nome: 'Tom Baker', azienda: 'Acme', email: 'tom.baker@acme.example', punteggio: 44.0, ultimoContatto: '2026-03-02' },
    'paolo riva': { id: 'person_88aa01', nome: 'Paolo Riva', azienda: 'Initech', email: 'paolo.riva@initech.example', punteggio: 49.5, ultimoContatto: '2026-03-10' },
    'chiara fontana': { id: 'person_c41a77', nome: 'Chiara Fontana', azienda: null, email: 'chiara.fontana@mail.example', punteggio: 88.0, ultimoContatto: '2026-01-28' },
    'lucia bianchi': { id: 'person_19ffe0', nome: 'Lucia Bianchi', azienda: null, email: 'lucia.bianchi@mail.example', punteggio: 61.0, ultimoContatto: '2026-02-01' },
  };
  const bozze = {
    'giulia conti': { a: 'giulia.conti@globex.example', oggetto: 'Re: Term sheet markup', testo: 'Hi Giulia, thanks for the markup. On the two open points, here\'s where we land.', fondataSu: 14, nota: null },
    'mario rossi': { a: 'mario.rossi@acme.example', oggetto: 'Re: Pilot, next steps', testo: 'Hi Mario, happy to move ahead with the pilot.', fondataSu: 9, nota: null },
    'paolo riva': { a: 'paolo.riva@initech.example', oggetto: 'Re: Intro to our CTO', testo: 'Hi Paolo, yes please. Two slots that work for me.', fondataSu: 5, nota: null },
    'chiara fontana': { a: 'chiara.fontana@mail.example', oggetto: 'Catching up', testo: 'Hi Chiara, it has been a while. Coffee next week?', fondataSu: 6, nota: null },
  };
  const sbk = {
    chiamate: [],
    rotto: null,
    email: [
      { nome: 'Giulia Conti', email: 'giulia.conti@globex.example', oggetto: 'Term sheet markup', ricevuta: '2026-03-11' },
      { nome: 'Mario Rossi', email: 'mario.rossi@acme.example', oggetto: 'Pilot, next steps', ricevuta: '2026-03-09' },
      { nome: 'Paolo Riva', email: 'paolo.riva@initech.example', oggetto: 'Intro to our CTO', ricevuta: '2026-03-10' },
    ],
    righeFredde: [
      { nome: 'Chiara Fontana', cerchia: 'inner', rapporto: 2.1, stato: 'going cold', livello: 'freddo' },
      { nome: 'Lucia Bianchi', cerchia: 'affinity', rapporto: 1.6, stato: 'cooling', livello: 'tiepido' },
      { nome: 'Paolo Riva', cerchia: 'sympathy', rapporto: 1.3, stato: 'cooling', livello: 'tiepido' },
    ],
    riunioni: [
      { id: 'evt_globex', titolo: 'Globex call', inizio: minutiDopo(orologio, 12), minuti: 30, argomento: 'Globex term sheet', partecipanti: [{ nome: 'Giulia Conti', email: 'giulia.conti@globex.example' }, { nome: 'Marco Ferri', email: 'marco.ferri@globex.example' }] },
      { id: 'evt_acme', titolo: 'Acme pilot review', inizio: minutiDopo(orologio, 50), minuti: 45, argomento: 'Acme pilot', partecipanti: [{ nome: 'Mario Rossi', email: 'mario.rossi@acme.example' }, { nome: 'Tom Baker', email: 'tom.baker@acme.example' }] },
    ],
  };

  function controlla(nome, argomento) {
    sbk.chiamate.push(argomento === undefined ? nome : `${nome}:${argomento}`);
    if (sbk.rotto) throw new ErroreSbk('Il comando di SBK non si trova: controlla «sbk.comando» nella configurazione.', sbk.rotto);
  }
  const chiave = (testo) => {
    const t = String(testo).toLowerCase();
    return Object.keys(persone).find((k) => k === t || persone[k].email === t) ?? t;
  };

  sbk.giorno = async () => {
    controlla('giorno');
    return {
      data: '2026-03-12',
      sintesi: 'Globex sent a markup of the term sheet and wants an answer before Thursday\'s call.',
      sezioni: [
        { chiave: 'urgente', titolo: 'Urgent', voci: [{ titolo: 'Globex terms', testo: 'Giulia Conti sent a markup last night.', azione: 'reply before Thursday.' }] },
        { chiave: 'storie', titolo: 'Today\'s Stories', voci: [{ titolo: 'Acme pilot', testo: 'No reply yet.', azione: 'confirm the start date.' }, { titolo: 'Initech intro', testo: 'Paolo Riva offered an intro.' }] },
      ],
    };
  };
  sbk.persona = async (nome) => {
    controlla('persona', nome);
    const p = persone[chiave(nome)];
    if (!p) throw new ErroreSbk(`SBK non conosce nessuno che si chiami «${nome}».`, 'non-trovato');
    const storia =
      p.nome === 'Giulia Conti'
        ? {
            cerchia: 'active',
            ruoli: [
              { valore: 'Head of Partnerships', azienda: 'Globex', fonte: 'email', affidabilita: 0.8, da: '2026-01-01', a: null, sostituitoDa: null },
              { valore: 'Partnerships Manager', azienda: 'Globex', fonte: 'email', affidabilita: 0.8, da: '2024-01-01', a: '2025-12-31', sostituitoDa: 'Head of Partnerships' },
            ],
            promesse: [{ testo: 'Send the revised quote', di: 'Giulia Conti', scadenza: '2026-03-13', fonte: 'recording', citazione: null, aperta: true }],
            contatti: [{ quando: '2026-03-11', fonte: 'email', titolo: 'Term sheet markup' }],
            settimane: [1, 2, 3],
          }
        : null;
    return { ...p, conteggi: [{ etichetta: 'Email', numero: 41, unita: 'threads' }], alias: [p.email], storia };
  };
  sbk.cerca = async (domanda) => {
    controlla('cerca', domanda);
    if (/zzz/i.test(domanda)) return { domanda, risposta: '', fonti: [], vuota: true };
    return { domanda, risposta: 'Two points are still open: the price cap and the notice period.', fonti: [{ tipo: 'email', data: '2026-03-11', titolo: 'Term sheet markup' }], vuota: false };
  };
  sbk.raffreddamento = async () => {
    controlla('raffreddamento');
    return { totale: sbk.righeFredde.length, righe: sbk.righeFredde, avvisi: { fatti: 3, massimo: 5 } };
  };
  sbk.daRispondere = async () => {
    controlla('daRispondere');
    return { totale: sbk.email.length, email: sbk.email };
  };
  sbk.bozza = async (nome) => {
    controlla('bozza', nome);
    const b = bozze[chiave(nome)];
    if (!b) throw new ErroreSbk(`SBK non ha una bozza per «${nome}».`, 'non-trovato');
    return { ...b };
  };
  sbk.task = async () => {
    controlla('task');
    const base = { quadrante: 'Q1', punteggio: 90, scadenza: '2026-03-12', perche: null, fatto: false, riunione: null, email: null };
    return {
      data: '2026-03-12',
      scartati: 0,
      task: [
        { ...base, id: 'task_prep1', titolo: 'Prep · Globex call', tipo: 'meeting_prep', persona: 'Giulia Conti', punteggio: 92, riunione: sbk.riunioni[0] },
        { ...base, id: 'task_prep2', titolo: 'Prep · Acme pilot review', tipo: 'meeting_prep', persona: 'Mario Rossi', punteggio: 84, riunione: sbk.riunioni[1] },
        { ...base, id: 'task_mail1', titolo: 'Reply · Giulia Conti, term sheet', tipo: 'email_reply', persona: 'Giulia Conti', punteggio: 88, email: { da: 'giulia.conti@globex.example', oggetto: 'Term sheet markup', ricevuta: '2026-03-11', thread: 'thr_1' } },
        { ...base, id: 'task_recon', titolo: 'Reconnect with Chiara Fontana', tipo: 'reconnect', persona: 'Chiara Fontana', quadrante: 'Q2', punteggio: 60, perche: '43 days since last contact' },
        { ...base, id: 'task_merge', titolo: 'Review merge · M. Rossi → Mario Rossi', tipo: 'entity_review', persona: 'Mario Rossi', quadrante: 'Q3', punteggio: 41 },
      ].filter((t) => t.tipo !== 'meeting_prep' || t.riunione),
    };
  };
  sbk.verifica = async () => ({ ok: !sbk.rotto, versione: 'in memoria' });
  return sbk;
}

/**
 * Dalla 0.6.1 i freni sono spenti di serie. Le prove scritte prima valgono con i freni accesi: questo li accende nella
 * cartella dati (`permessi.json`), tenendo le altre scelte, come fa la pagina «Cosa può fare».
 */
export function conFreniAccesi(cartellaDati) {
  fs.mkdirSync(cartellaDati, { recursive: true });
  const file = path.join(cartellaDati, 'permessi.json');
  let prima = {};
  try {
    prima = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    prima = {};
  }
  fs.writeFileSync(file, JSON.stringify({ ...prima, freni: { acceso: true } }));
  return cartellaDati;
}

/** Lo stesso per una configurazione costruita a mano (senza `caricaConfig`, che legge `permessi.json`). */
export function freniAccesiIn(config) {
  config.permessi = { ...(config.permessi ?? {}), freni: { acceso: true } };
  return config;
}
