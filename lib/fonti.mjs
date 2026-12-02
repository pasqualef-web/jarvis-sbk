// Le fonti vere entrano da qui. Il cervello legge un connettore (task, calendario, posta, chat), scrive quello che
// ha trovato in un file JSON e lo passa a `jarvis.mjs fonte …`. Questo modulo controlla la forma e mette i dati
// dove il pannello li legge.
//
// Quello che arriva è scritto da altri (il testo di un'email, di un messaggio, di un task) e riassunto da un
// modello: è un DATO. Ogni testo ha una lunghezza massima, i collegamenti passano solo se sono `https://`, gli
// identificativi hanno una forma fissa, e quello che non torna si scarta e si conta. Niente di quello che entra
// viene mai eseguito.

import path from 'node:path';
import crypto from 'node:crypto';
import { STATI_TASK } from './config.mjs';
import { ErroreJarvis } from './errori.mjs';
import { chiavePersona, leggiDimenticati } from './memoria.mjs';
import { aggiornaJson, idCasuale, leggiJson, scriviJson } from './file.mjs';
import { eGiorno, giornoLocale, istanteValido } from './ore.mjs';

const FONTI_MESSAGGI = ['slack', 'gmail'];
const FONTI_RIUNIONI = ['calendario', 'posta', 'chat'];
const CHIAVI_GIORNO = ['urgente', 'storie', 'relazioni', 'conoscenza', 'altro'];
const EMAIL = /^[^\s<>@,;]+@[^\s<>@,;]+\.[^\s<>@,;]+$/;

// eslint-disable-next-line no-control-regex
const CONTROLLO = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g;

/** Un testo di una riga con una lunghezza massima, oppure `null`. */
function riga(valore, massimo) {
  if (typeof valore !== 'string') return null;
  const t = valore.replace(CONTROLLO, '').replace(/\s+/g, ' ').trim();
  if (!t) return null;
  return t.length > massimo ? `${t.slice(0, massimo - 1)}…` : t;
}

/** Un testo di più righe con una lunghezza massima, oppure `null`. */
function blocco(valore, massimo) {
  if (typeof valore !== 'string') return null;
  const t = valore.replace(/\r\n?/g, '\n').replace(CONTROLLO, '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if (!t) return null;
  return t.length > massimo ? `${t.slice(0, massimo - 1)}…` : t;
}

/** Un collegamento, solo se è `https://` e ben fatto; altrimenti `null`. */
export function linkSicuro(valore) {
  if (typeof valore !== 'string' || valore.length > 600) return null;
  try {
    const u = new URL(valore.trim());
    return u.protocol === 'https:' && u.hostname ? u.href : null;
  } catch {
    return null;
  }
}

function email(valore) {
  return typeof valore === 'string' && valore.length <= 200 && EMAIL.test(valore.trim()) ? valore.trim() : null;
}

function elenco(valore, massimo) {
  return Array.isArray(valore) ? valore.slice(0, massimo) : [];
}

function oggetto(valore) {
  return valore && typeof valore === 'object' && !Array.isArray(valore) ? valore : null;
}

/** Un identificativo pulito ricavato da quello della fonte, che può avere qualunque forma. */
export function idDa(prefisso, valore) {
  const testo = typeof valore === 'string' || typeof valore === 'number' ? String(valore).trim() : '';
  if (!testo || testo.length > 400) return null;
  return /^[A-Za-z0-9_-]{1,60}$/.test(testo) ? testo : `${prefisso}_${crypto.createHash('sha1').update(testo).digest('hex').slice(0, 16)}`;
}

function daLeggere(json, campo) {
  const dato = oggetto(json);
  if (!dato || !Array.isArray(dato[campo])) throw new ErroreJarvis(`Nel file manca l'elenco «${campo}».`);
  return dato[campo];
}

// ----- task ----------------------------------------------------------------------------------------------

function fileTask(dati) {
  return path.join(dati.cartella, 'fonti-task.json');
}

/**
 * Lo stato di un task nel pannello. Se la configurazione dice come si traduce lo stato scritto nel task manager
 * (`fonti.statiTask`: «doing» → «in corso»; la chiave «stato / fase» vince su quella con il solo stato), vale
 * quello: è lo stato vero, non un giudizio. Altrimenti vale quello che dice chi ha letto la fonte.
 * «aspetta te» è l'unico che non può venire da una colonna: quando chi legge dice anche qual è la mossa che tocca
 * alla persona (`mossa`), vince sulla traduzione; senza la mossa vince la traduzione.
 */
export function statoDelTask({ stato, statoFonte, fase, mossa }, stati = {}) {
  if (stato === 'aspetta te' && mossa) return 'aspetta te';
  const chiave = (testo) => (typeof testo === 'string' ? testo.replace(/\s+/g, ' ').trim().toLowerCase() : '');
  const tradotto = stati[`${chiave(statoFonte)} / ${chiave(fase)}`] ?? stati[chiave(statoFonte)];
  if (tradotto) return tradotto;
  return STATI_TASK.includes(stato) ? stato : 'da fare';
}

/**
 * I task letti dal task manager: sostituiscono l'elenco di prima.
 * @param {{ stati?: object }} [come] `fonti.statiTask` della configurazione
 */
export function importaTask(dati, json, { stati = {} } = {}) {
  const task = [];
  let scartati = 0;
  const visti = new Set();
  for (const t of daLeggere(json, 'task').slice(0, 200)) {
    const v = oggetto(t);
    const codice = v && typeof v.codice === 'string' && /^[A-Za-z0-9_.-]{1,40}$/.test(v.codice) ? v.codice : null;
    const titolo = v ? riga(v.titolo, 200) : null;
    if (!codice || !titolo || visti.has(codice)) {
      scartati += 1;
      continue;
    }
    visti.add(codice);
    const statoFonte = riga(v.statoFonte, 60);
    const fase = riga(v.fase, 60);
    const mossa = riga(v.mossa, 200);
    const stato = statoDelTask({ stato: v.stato, statoFonte, fase, mossa }, stati);
    task.push({
      codice,
      titolo,
      stato,
      // la mossa che tocca alla persona: si tiene solo se il task la aspetta davvero
      mossa: stato === 'aspetta te' ? mossa : null,
      statoFonte,
      fase,
      scopo: riga(v.scopo, 400) ?? '',
      metodo: riga(v.metodo, 400) ?? '',
      scadenza: eGiorno(v.scadenza) ? v.scadenza : null,
      // il blocco scritto nel task manager: chi o cosa si aspetta («aspetta la conferma di Meta»)
      blocco: riga(v.blocco, 200),
      persona: riga(v.persona, 120),
      link: linkSicuro(v.link),
      pr: elenco(v.pr, 10).filter((n) => Number.isInteger(n) && n > 0 && n < 10000000),
    });
  }
  scriviJson(fileTask(dati), { aggiornato: new Date().toISOString(), task });
  return { tenuti: task.length, scartati };
}

/** I task importati, nella forma che usa l'elenco unico. */
export function leggiTaskFonti(dati) {
  const dato = leggiJson(fileTask(dati), null);
  return Array.isArray(dato?.task) ? dato.task : [];
}

/** Quando sono entrati i task dell'ultima lettura e quanti sono; `null` se non ne è mai entrato nessuno. */
export function ultimiTaskFonti(dati) {
  const dato = leggiJson(fileTask(dati), null);
  if (!Array.isArray(dato?.task) || typeof dato.aggiornato !== 'string' || !Number.isFinite(Date.parse(dato.aggiornato))) return null;
  return { aggiornato: dato.aggiornato, quanti: dato.task.length };
}

// ----- riunioni e brief ------------------------------------------------------------------------------------

function partecipanti(valore, massimo = 30) {
  return elenco(valore, massimo)
    .map((p) => (oggetto(p) && riga(p.nome, 120) ? { nome: riga(p.nome, 120), email: email(p.email) } : null))
    .filter(Boolean);
}

/** Le riunioni di oggi e domani lette dal calendario: sostituiscono quelle di prima, tenendo i brief già pronti. */
export function importaRiunioni(dati, json, adesso = new Date()) {
  const prima = new Map(dati.leggiRiunioni().map((r) => [r.id, r]));
  const riunioni = [];
  let scartati = 0;
  const visti = new Set();
  for (const r of daLeggere(json, 'riunioni').slice(0, 50)) {
    const v = oggetto(r);
    const id = v ? idDa('riu', v.id) : null;
    const titolo = v ? riga(v.titolo, 200) : null;
    const inizio = v ? istanteValido(v.inizio) : null;
    if (!id || !titolo || !inizio || visti.has(id)) {
      scartati += 1;
      continue;
    }
    visti.add(id);
    const vecchia = prima.get(id);
    riunioni.push({
      id,
      titolo,
      inizio,
      minuti: Number.isInteger(v.minuti) && v.minuti > 0 && v.minuti <= 1440 ? v.minuti : 30,
      argomento: riga(v.argomento, 200),
      partecipanti: partecipanti(v.partecipanti),
      link: linkSicuro(v.link),
      fonte: FONTI_RIUNIONI.includes(v.fonte) ? v.fonte : 'calendario',
      vista: vecchia?.vista ?? adesso.toISOString(),
      // se la riunione è stata spostata il brief vecchio non vale più
      brief: vecchia && vecchia.inizio === inizio ? vecchia.brief ?? null : null,
    });
  }
  riunioni.sort((a, b) => (a.inizio < b.inizio ? -1 : 1));
  dati.salvaRiunioni(riunioni);
  return { tenuti: riunioni.length, scartati };
}

/**
 * Il brief di una riunione preparato dal cervello cercando nelle fonti: è provvisorio (non è il brief di SBK).
 * `conSbk: true` (il cervello è partito da quello che sa SBK, `node jarvis.mjs riunione <id> --bozza …`) resta solo se
 * lo dice il file E chi chiama ha controllato che SBK, per questa riunione, sapeva davvero qualcosa (`opzioni.conSbk`).
 */
export function importaBrief(dati, idRiunione, json, adesso = new Date(), opzioni = {}) {
  const v = oggetto(json);
  if (!v) throw new ErroreJarvis('Il file del brief non è un oggetto.');
  const riunioni = dati.leggiRiunioni();
  const riunione = riunioni.find((r) => r.id === idRiunione);
  if (!riunione) throw new ErroreJarvis('Questa riunione non c\'è: rileggi le riunioni prima di preparare il brief.', { http: 404 });
  const persone = elenco(v.partecipanti, 30)
    .map((p) => {
      const o = oggetto(p);
      const nome = o ? riga(o.nome, 120) : null;
      if (!nome) return null;
      return {
        nome,
        email: email(o.email),
        azienda: riga(o.azienda, 120),
        punteggio: null,
        ultimoContatto: eGiorno(o.ultimoContatto) ? o.ultimoContatto : null,
        ruolo: riga(o.ruolo, 120),
        promesse: elenco(o.promesse, 5).map((x) => riga(x, 300)).filter(Boolean),
        note: blocco(o.note, 600),
      };
    })
    .filter(Boolean);
  const punti = oggetto(v.punti);
  const risposta = punti ? blocco(punti.risposta, 2000) : null;
  riunione.brief = {
    preparato: adesso.toISOString(),
    provvisorio: true,
    ...(v.conSbk === true && opzioni.conSbk === true ? { conSbk: true } : {}),
    partecipanti: persone,
    punti: risposta ? { risposta, fonti: fonti(punti.fonti) } : null,
  };
  dati.salvaRiunioni(riunioni);
  return { partecipanti: persone.length };
}

function fonti(valore) {
  return elenco(valore, 10)
    .map((f) => {
      const o = oggetto(f);
      const tipo = o ? riga(o.tipo, 40) : null;
      if (!tipo) return null;
      return { tipo, data: eGiorno(o.data) ? o.data : null, titolo: riga(o.titolo, 200) ?? '' };
    })
    .filter(Boolean);
}

// ----- messaggi che aspettano una risposta ----------------------------------------------------------------

/**
 * I messaggi a cui la persona non ha ancora risposto, ognuno con la bozza proposta dal cervello.
 * L'elenco è «chi aspetta adesso»: una bozza ancora pronta il cui messaggio non c'è più passa a `superata`.
 * Le bozze restano qui, nel pannello: non si creano bozze nelle fonti.
 */
export function importaMessaggi(dati, json, adesso = new Date()) {
  const arrivati = [];
  let scartati = 0;
  const visti = new Set();
  for (const m of daLeggere(json, 'messaggi').slice(0, 100)) {
    const v = oggetto(m);
    const fonte = v && FONTI_MESSAGGI.includes(v.fonte) ? v.fonte : null;
    const id = v ? idDa('msg', v.id) : null;
    const persona = v ? oggetto(v.persona) : null;
    const nome = persona ? riga(persona.nome, 120) : null;
    const bozza = v ? blocco(v.bozza, 4000) : null;
    const ricevuto = v ? istanteValido(v.ricevuto) : null;
    if (!fonte || !id || !nome || !bozza || !ricevuto || visti.has(`${fonte}|${id}`)) {
      scartati += 1;
      continue;
    }
    visti.add(`${fonte}|${id}`);
    arrivati.push({
      chiave: `${fonte}|${id}`,
      fonte,
      persona: { nome, email: email(persona.email), azienda: null, punteggio: null, ultimoContatto: null },
      dove: riga(v.dove, 200),
      oggetto: riga(v.oggetto, 200),
      ricevuto,
      estratto: blocco(v.estratto, 600),
      link: linkSicuro(v.link),
      bozza,
    });
  }

  const esito = { nuove: 0, aggiornate: 0, superate: 0, scartati };
  aggiornaJson(path.join(dati.cartella, 'bozze.json'), { bozze: [] }, (prima) => {
    const bozze = Array.isArray(prima?.bozze) ? prima.bozze : [];
    const ora = adesso.toISOString();
    for (const m of arrivati) {
      const gia = bozze.find((b) => b.chiave === m.chiave);
      if (gia) {
        Object.assign(gia, { dove: m.dove, estratto: m.estratto, link: m.link, ricevuto: m.ricevuto });
        // la proposta si aggiorna solo finché la persona non l'ha toccata e non l'ha chiusa
        if (gia.stato === 'pronta' && !gia.modificata && gia.testo !== m.bozza) {
          Object.assign(gia, { testo: m.bozza, testoSbk: m.bozza, aggiornata: ora });
          esito.aggiornate += 1;
        }
        continue;
      }
      bozze.push({
        id: `bozza_${idCasuale(10)}`,
        chiave: m.chiave,
        motivo: 'risposta',
        fonte: m.fonte,
        persona: m.persona,
        dove: m.dove,
        oggettoRicevuto: m.oggetto ?? m.dove,
        ricevuta: giornoLocale(new Date(m.ricevuto)),
        ricevuto: m.ricevuto,
        estratto: m.estratto,
        link: m.link,
        a: m.fonte === 'gmail' ? m.persona.email : null,
        oggetto: m.fonte === 'gmail' && m.oggetto ? `Re: ${m.oggetto.replace(/^re:\s*/i, '')}` : null,
        testo: m.bozza,
        testoSbk: m.bozza,
        fondataSu: null,
        stato: 'pronta',
        modificata: false,
        creata: ora,
        aggiornata: ora,
      });
      esito.nuove += 1;
    }
    const aperte = new Set(arrivati.map((m) => m.chiave));
    for (const b of bozze) {
      if (b.fonte && b.stato === 'pronta' && !aperte.has(b.chiave)) {
        b.stato = 'superata';
        b.aggiornata = ora;
        esito.superate += 1;
      }
    }
    return { aggiornato: ora, bozze };
  });
  return esito;
}

// ----- schede provvisorie, giorno, stato delle fonti -------------------------------------------------------

/** La scheda di una persona preparata dal cervello cercando nelle fonti: è provvisoria, SBK non c'entra. */
export function importaScheda(dati, json) {
  const v = oggetto(json);
  const nome = v ? riga(v.nome, 120) : null;
  if (!nome) throw new ErroreJarvis('Nella scheda manca il nome della persona.');
  const ruolo = riga(v.ruolo, 120);
  const persona = {
    id: null,
    nome,
    azienda: riga(v.azienda, 120),
    email: email(v.email),
    punteggio: null,
    ultimoContatto: eGiorno(v.ultimoContatto) ? v.ultimoContatto : null,
    conteggi: [],
    alias: [],
    provvisoria: true,
    ruolo,
    note: blocco(v.note, 1200),
    fonti: fonti(v.fonti),
    storia: {
      cerchia: null,
      ruoli: ruolo ? [{ valore: ruolo, azienda: riga(v.azienda, 120), fonte: null, affidabilita: null, da: null, a: null, sostituitoDa: null }] : [],
      promesse: elenco(v.promesse, 10)
        .map((p) => {
          const o = oggetto(p);
          const testo = o ? riga(o.testo, 300) : riga(p, 300);
          return testo ? { testo, di: null, scadenza: o && eGiorno(o.scadenza) ? o.scadenza : null, fonte: null, citazione: null, aperta: true } : null;
        })
        .filter(Boolean),
      contatti: elenco(v.contatti, 20)
        .map((c) => {
          const o = oggetto(c);
          return o && eGiorno(o.quando) && riga(o.titolo, 200) ? { quando: o.quando, fonte: riga(o.fonte, 60) ?? '', titolo: riga(o.titolo, 200) } : null;
        })
        .filter(Boolean),
      settimane: [],
    },
  };
  // una persona che la persona ha tolto dalla sua memoria («La tua memoria») non si rimette
  const dimenticate = new Set(leggiDimenticati(dati.cartella).persone);
  if (dimenticate.has(chiavePersona(persona.email)) || dimenticate.has(chiavePersona(persona.nome))) {
    throw new ErroreJarvis(`La persona ha tolto ${persona.nome} dalla sua memoria: non salvo la scheda.`);
  }
  dati.ricordaPersona(persona);
  return persona;
}

/** Il riassunto del giorno scritto dal cervello dalle fonti. */
export function importaGiorno(dati, json, adesso = new Date()) {
  const v = oggetto(json);
  const sintesi = v ? blocco(v.sintesi, 1200) : null;
  if (!sintesi) throw new ErroreJarvis('Nel riassunto del giorno manca la sintesi.');
  const sezioni = elenco(v.sezioni, 8)
    .map((s) => {
      const o = oggetto(s);
      if (!o) return null;
      const voci = elenco(o.voci, 20)
        .map((x) => {
          const voce = oggetto(x);
          const titolo = voce ? riga(voce.titolo, 120) : null;
          if (!titolo) return null;
          const pronta = { titolo, testo: riga(voce.testo, 600) ?? '' };
          const azione = riga(voce.azione, 300);
          if (azione) pronta.azione = azione;
          return pronta;
        })
        .filter(Boolean);
      if (voci.length === 0) return null;
      return { chiave: CHIAVI_GIORNO.includes(o.chiave) ? o.chiave : 'altro', titolo: riga(o.titolo, 80) ?? '', voci };
    })
    .filter(Boolean);
  return dati.salvaGiorno({ data: giornoLocale(adesso), sintesi, sezioni });
}

function fileStato(dati) {
  return path.join(dati.cartella, 'fonti-stato.json');
}

/** Com'è andata l'ultima lettura, fonte per fonte: lo mostra il pannello. */
export function importaStato(dati, json, adesso = new Date()) {
  const voci = daLeggere(json, 'fonti')
    .slice(0, 20)
    .map((f) => {
      const o = oggetto(f);
      const nome = o ? riga(o.nome, 40) : null;
      if (!nome || !['ok', 'manca', 'errore'].includes(o.esito)) return null;
      return { nome, esito: o.esito, dettaglio: riga(o.dettaglio, 200) };
    })
    .filter(Boolean);
  scriviJson(fileStato(dati), { aggiornato: adesso.toISOString(), fonti: voci });
  return { fonti: voci.length };
}

/** L'ultima lettura delle fonti, oppure `null` se il cervello non le ha mai lette. */
export function leggiStatoFonti(dati) {
  const dato = leggiJson(fileStato(dati), null);
  return dato && typeof dato.aggiornato === 'string' && Array.isArray(dato.fonti) ? { aggiornato: dato.aggiornato, voci: dato.fonti } : null;
}
