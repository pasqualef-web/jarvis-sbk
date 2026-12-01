// La memoria di SBK nel pannello: le persone che SBK conosce, con punteggio, cerchia, canali, primo e ultimo contatto.
//
// Non si lancia niente: si legge il riassunto che SBK stesso scrive a ogni unione, `exports/contacts-summary.json`
// nella sua cartella dati (le prime 200 persone per punteggio, più i totali). È JSON, quindi si legge anche su Windows
// senza Python. Letto nel codice di SBK: tools/cross-source/xs-l2-merge.py, righe 3456-3578.
//
// La cerchia non sta nel riassunto: si ricava dal punteggio con le soglie di SBK (tools/cross-source/xs-l3-decay.py,
// righe 69-76: stretta da 70, simpatia da 50, affinità da 30, attiva da 15; sotto, nessuna cerchia).
//
// Dal riassunto NON si prendono il telefono e il profilo LinkedIn: al pannello non servono.

import fs from 'node:fs';
import path from 'node:path';
import { eGiorno, giornoLocale, istanteValido } from '../ore.mjs';
import { pulisci } from './analisi.mjs';
import { leggiJsonDiSbk } from './vero.mjs';

/** Il file che SBK scrive a ogni unione, dentro la sua cartella dati. */
export const FILE_RIASSUNTO = path.join('exports', 'contacts-summary.json');
const MASSIMO_FILE = 8 * 1024 * 1024;
const MASSIMO_PERSONE = 500;

/** Le cerchie di SBK, dalla più stretta, con il punteggio minimo. */
export const CERCHIE_SBK = [['inner', 70], ['sympathy', 50], ['affinity', 30], ['active', 15]];

/** La cerchia di un punteggio, come la calcola SBK; `null` sotto la soglia più bassa. */
export function cerchiaDi(punteggio) {
  if (!Number.isFinite(punteggio)) return null;
  for (const [cerchia, minimo] of CERCHIE_SBK) if (punteggio >= minimo) return cerchia;
  return null;
}

// I canali del riassunto, con il nome che si legge nel pannello. Più campi di SBK possono finire in un canale solo.
const CANALI = [
  { etichetta: 'Email', unita: 'messaggi', campi: ['email_msgs_sent', 'email_msgs_recv'] },
  { etichetta: 'Calendario', unita: 'riunioni', campi: ['cal_events'] },
  { etichetta: 'Registrazioni', unita: 'riunioni', campi: ['plaud_meetings', 'tactiq_meetings'] },
  { etichetta: 'Slack', unita: 'messaggi', campi: ['slack_messages'] },
  { etichetta: 'WhatsApp', unita: 'messaggi', campi: ['whatsapp_messages'] },
  { etichetta: 'LinkedIn', unita: 'messaggi', campi: ['linkedin_messages'] },
  { etichetta: 'CRM', unita: 'note e incontri', campi: ['attio_notes_count', 'attio_meetings_count'] },
  { etichetta: 'Contratti', unita: 'firmati', campi: ['docusign_contracts'] },
  { etichetta: 'Dall\'assistente', unita: 'interazioni', campi: ['plugin_interactions'] },
];

const EMAIL = /^[^\s<>@,;]+@[^\s<>@,;]+\.[^\s<>@,;]+$/;

function riga(valore, massimo) {
  if (typeof valore !== 'string') return null;
  const t = pulisci(valore).replace(/\s+/g, ' ').trim();
  if (!t || /^(nat|nan|none|null|<na>)$/i.test(t)) return null;
  return t.length > massimo ? `${t.slice(0, massimo - 1)}…` : t;
}

function conto(valore) {
  return Number.isInteger(valore) && valore > 0 && valore < 1e9 ? valore : 0;
}

/** Il giorno di un istante di SBK (in UTC) nell'ora di questo computer, come il resto del pannello. */
function giorno(valore) {
  if (typeof valore !== 'string') return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(valore)) return eGiorno(valore) ? valore : null;
  const istante = istanteValido(valore);
  return istante ? giornoLocale(new Date(istante)) : null;
}

/**
 * La memoria dal riassunto di SBK, nella forma del pannello. Funzione pura: quello che non torna si scarta e si conta.
 * @returns {{ aggiornata: string|null, totale: number, attive7: number|null, ferme30: number|null, persone: object[], scartate: number }}
 */
export function memoriaDaRiassunto(json) {
  const nodi = Array.isArray(json?.nodes) ? json.nodes : [];
  const persone = [];
  const viste = new Set();
  let scartate = 0;
  for (const n of nodi.slice(0, MASSIMO_PERSONE)) {
    const nome = n && typeof n === 'object' ? riga(n.name, 120) : null;
    const email = n && typeof n === 'object' ? riga(n.email, 200)?.toLowerCase() ?? null : null;
    const chiave = (email && EMAIL.test(email) ? email : nome?.toLowerCase()) ?? null;
    if (!nome || !chiave || viste.has(chiave)) {
      scartate += 1;
      continue;
    }
    viste.add(chiave);
    const grezzo = typeof n.score === 'number' && Number.isFinite(n.score) && n.score >= 0 && n.score <= 1000 ? n.score : null;
    const punti = grezzo === null ? null : Math.round(grezzo * 10) / 10;
    // la cerchia sul punteggio com'è (69,96 è «simpatia», anche se si mostra 70); il sostituto di prova la scrive
    // già (`circle`), SBK vero no
    const cerchia = CERCHIE_SBK.some(([c]) => c === n.circle) ? n.circle : cerchiaDi(grezzo);
    const canali = CANALI
      .map((c) => ({ etichetta: c.etichetta, unita: c.unita, numero: c.campi.reduce((s, campo) => s + conto(n[campo]), 0) }))
      .filter((c) => c.numero > 0);
    persone.push({
      nome,
      email: email && EMAIL.test(email) ? email : null,
      dominio: riga(n.domain, 120),
      punteggio: punti,
      cerchia,
      fonti: conto(n.source_count),
      canali,
      primoContatto: giorno(n.first_contact),
      ultimoContatto: giorno(n.last_contact),
    });
  }
  // dal punteggio più alto; a parità, per nome
  persone.sort((a, b) => (b.punteggio ?? -1) - (a.punteggio ?? -1) || a.nome.localeCompare(b.nome));
  const intero = (v) => (Number.isInteger(v) && v >= 0 && v < 1e9 ? v : null);
  return {
    aggiornata: istanteValido(json?.generated) ?? null,
    totale: intero(json?.total_contacts) ?? persone.length,
    attive7: intero(json?.summary?.active_7d),
    ferme30: intero(json?.summary?.dormant_30d),
    persone,
    scartate,
  };
}

const tenute = new Map(); // percorso → { impronta, valore }

/**
 * La memoria di SBK per il pannello, letta dal riassunto nella sua cartella dati. Si rilegge solo quando il file
 * cambia. `null` se il pannello non ha SBK; se SBK c'è ma il riassunto no, lo dice in `errore`.
 * @returns {null | { aggiornata, totale, attive7, ferme30, persone, scartate, errore? }}
 */
export function leggiMemoria(config) {
  if (config.sbk.tipo !== 'comando' || !config.sbk.cartellaDati) return null;
  const file = path.join(config.sbk.cartellaDati, FILE_RIASSUNTO);
  const vuota = (errore) => ({ aggiornata: null, totale: 0, attive7: null, ferme30: null, persone: [], scartate: 0, errore });
  let stato;
  try {
    stato = fs.statSync(file);
  } catch {
    return vuota(config.sbk.contratto === 'cli'
      ? 'SBK non ha ancora preparato la sua memoria: va fatta la sua preparazione (sbk-prepara).'
      : 'I dati di esempio di SBK non sono ancora pronti: si preparano quando si accende il pannello.');
  }
  if (!stato.isFile() || stato.size > MASSIMO_FILE) return vuota('Il riassunto della memoria di SBK non si può leggere.');
  const impronta = `${stato.mtimeMs}:${stato.size}`;
  const tenuta = tenute.get(file);
  if (tenuta?.impronta === impronta) return tenuta.valore;
  let valore;
  try {
    valore = memoriaDaRiassunto(leggiJsonDiSbk(fs.readFileSync(file, 'utf8'), 'contacts-summary'));
  } catch {
    return vuota('Il riassunto della memoria di SBK non è nella forma attesa.');
  }
  tenute.set(file, { impronta, valore });
  return valore;
}

/**
 * La scheda di SBK vero (`lookup`) completata con la memoria: cerchia, primo contatto, i contatti per canale, e la
 * storia da quello che Jarvis ha dato a SBK (ultimi contatti, settimane). Non inventa niente: quello che non c'è
 * resta com'era. Funzione pura.
 * @param {object} scheda la scheda dall'adattatore
 * @param {{ voce?: object|null, storia?: { contatti: object[], settimane: number[] }|null }} da
 */
export function arricchisciScheda(scheda, { voce = null, storia = null } = {}) {
  if (!scheda) return scheda;
  const nuova = { ...scheda };
  if (voce) {
    if (nuova.punteggio === null || nuova.punteggio === undefined) nuova.punteggio = voce.punteggio;
    if (!nuova.ultimoContatto) nuova.ultimoContatto = voce.ultimoContatto;
    nuova.primoContatto = voce.primoContatto ?? null;
    if (voce.canali.length) {
      nuova.conteggi = [
        ...voce.canali.map((c) => ({ etichetta: c.etichetta, numero: c.numero, unita: c.unita })),
        ...(voce.fonti > 0 ? [{ etichetta: 'Sorgenti', numero: voce.fonti, unita: 'che la conoscono' }] : []),
      ];
    }
  }
  const prima = nuova.storia ?? { cerchia: null, ruoli: [], promesse: [], contatti: [], settimane: [] };
  const contatti = Array.isArray(prima.contatti) ? prima.contatti : [];
  nuova.storia = {
    ...prima,
    // la cerchia della memoria (sul punteggio non arrotondato); per chi non sta fra i primi 200 del riassunto, dal
    // punteggio di lookup con le stesse soglie
    cerchia: prima.cerchia ?? voce?.cerchia ?? cerchiaDi(nuova.punteggio),
    // i contatti già nella scheda (l'ultimo thread di posta) restano in cima; poi quelli del registro, senza doppioni
    contatti: storia ? [...contatti, ...storia.contatti.filter((c) => !contatti.some((x) => x.quando === c.quando && x.titolo === c.titolo))].slice(0, 10) : contatti,
    settimane: Array.isArray(prima.settimane) && prima.settimane.length ? prima.settimane : storia?.settimane ?? [],
  };
  return nuova;
}

/**
 * La voce della memoria di una persona: per email; per nome solo se una delle due email manca (due omonimi con email
 * diverse sono due persone). `null` se SBK non la tiene fra le prime.
 */
export function voceDellaMemoria(memoria, { nome, email }) {
  if (!memoria?.persone?.length) return null;
  const e = typeof email === 'string' ? email.toLowerCase() : '';
  const n = typeof nome === 'string' ? nome.toLowerCase() : '';
  return (e && memoria.persone.find((p) => p.email === e))
    || (n && memoria.persone.find((p) => p.nome.toLowerCase() === n && (!e || !p.email)))
    || null;
}
