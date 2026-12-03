// Le tre fonti «dirette»: Slack, la posta e il calendario, collegate dal pannello senza passare dal cervello.
//
// La persona incolla nel pannello la chiave di Slack, la password per le app della posta o l'indirizzo iCal del
// calendario. Qui si prova il collegamento con il connettore (lib/collega/*.mjs, tutti in sola lettura) e, se riesce,
// credenziali e stato si salvano in UN file: `<cartella dati>/collegate.json` (il cervello non legge quella cartella).
// Poi un lettore legge le fonti collegate, in sottofondo, e mette quello che trova nel registro per SBK
// (`aggiungiStorico`): chi, quando, su cosa. Mai il testo dei messaggi.
//
// Le credenziali restano in quel file: non vanno nello stato per la pagina, in un messaggio d'errore o nel registro
// delle cose fatte (`scrivi`). Su Windows nel file sono cifrate con DPAPI per l'utente corrente (lib/cassaforte.mjs):
// le riapre solo lui, su questo computer. Un file scritto in chiaro da una versione di prima si cifra alla prima
// lettura. Su Mac e Linux restano in chiaro, con il permesso 600 (le legge solo il proprietario del file).

import fs from 'node:fs';
import path from 'node:path';
import { apri, eSigillo, sigilla } from '../cassaforte.mjs';
import { ErroreJarvis } from '../errori.mjs';
import { aggiornaJson, leggiJson } from '../file.mjs';
import { importaRiunioni } from '../fonti.mjs';
import { elenco, giornoLocale, istanteValido } from '../ore.mjs';
import { aggiungiStorico } from '../sbk/ingresso.mjs';
import { leggiCalendario, provaCalendario } from './calendario.mjs';
import { leggiPosta, provaPosta } from './posta.mjs';
import { SERVIZI, servizio, testiServizio } from './servizi.mjs';
import { leggiSlack, provaSlack, revocaSlack } from './slack.mjs';

const FILE = 'collegate.json';
const GIORNO = 86400000;
/** Ogni quanto, al massimo, si scrive l'avanzamento di una lettura. */
const PASSO_MS = 500;
const MINUTO_MS = 60000;
/** Le riletture in sottofondo: mai più spesso di così. */
const MINIMO_MINUTI = 5;
const MASSIMO_ATTESE = 20;
const EMAIL = /^[^\s<>@,;:"]+@[^\s<>@,;:"]+\.[^\s<>@,;:"]+$/;

function congela(oggetto) {
  for (const v of Object.values(oggetto)) if (v && typeof v === 'object') congela(v);
  return Object.freeze(oggetto);
}

/**
 * Le tre fonti dirette, in ordine, con i campi che la pagina chiede. Solo dati: le spiegazioni le scrive la pagina.
 * `segreto: true` vuol dire che il valore non torna mai indietro (nemmeno l'indirizzo del calendario, che vale come
 * una password).
 */
export const DIRETTE = congela([
  {
    id: 'slack',
    nome: 'Slack',
    campi: [{ id: 'token', etichetta: 'Chiave utente di Slack (xoxp-…)', segreto: true, tipo: 'testo' }],
  },
  {
    id: 'posta',
    nome: 'Posta',
    campi: [
      { id: 'server', etichetta: 'Server della posta (IMAP)', segreto: false, tipo: 'testo' },
      { id: 'porta', etichetta: 'Porta', segreto: false, tipo: 'numero', predefinito: 993 },
      { id: 'utente', etichetta: 'Utente (di solito il tuo indirizzo email)', segreto: false, tipo: 'testo' },
      { id: 'password', etichetta: 'Password per le app', segreto: true, tipo: 'testo' },
    ],
  },
  {
    id: 'calendario',
    nome: 'Calendario',
    campi: [{ id: 'indirizzo', etichetta: 'Indirizzo segreto del calendario (iCal)', segreto: true, tipo: 'testo' }],
  },
  // gli strumenti di lavoro (lib/collega/servizi.mjs): GitHub, Sentry, PostHog, Clarity, CloudWatch
  ...SERVIZI.map((s) => ({ id: s.id, nome: s.nome, campi: s.campi.map((c) => ({ ...c })) })),
]);

const IDS = DIRETTE.map((d) => d.id);

// le frasi, con il genere giusto: Slack e il calendario sono maschili, la posta femminile
const TESTI = {
  slack: { nome: 'Slack', oggetto: 'Slack', di: 'di Slack', collegata: 'Slack collegato', scollegata: 'Slack scollegato', non: 'Slack non è collegato', staccata: 'Slack è stato scollegato' },
  posta: { nome: 'Posta', oggetto: 'la posta', di: 'della posta', collegata: 'Posta collegata', scollegata: 'Posta scollegata', non: 'La posta non è collegata', staccata: 'La posta è stata scollegata' },
  calendario: { nome: 'Calendario', oggetto: 'il calendario', di: 'del calendario', collegata: 'Calendario collegato', scollegata: 'Calendario scollegato', non: 'Il calendario non è collegato', staccata: 'Il calendario è stato scollegato' },
  ...Object.fromEntries(SERVIZI.map((s) => [s.id, s.testi ?? testiServizio(s.nome)])),
};

const MANCA = {
  token: 'la chiave di Slack (lo «User OAuth Token», che comincia con xoxp-)',
  server: 'il server della posta',
  utente: 'l\'utente della casella (di solito il tuo indirizzo email)',
  password: 'la password per le app della casella',
  indirizzo: 'l\'indirizzo del calendario in formato iCal',
};

function riga(valore, massimo) {
  if (typeof valore !== 'string') return '';
  // eslint-disable-next-line no-control-regex
  const t = valore.replace(/[\x00-\x1f\x7f]/g, ' ').replace(/\s+/g, ' ').trim();
  return t.length > massimo ? t.slice(0, massimo) : t;
}

function oggetto(valore) {
  return valore && typeof valore === 'object' && !Array.isArray(valore) ? valore : null;
}

const confronta = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

function controllaId(id) {
  if (typeof id !== 'string' || !IDS.includes(id)) {
    throw new ErroreJarvis(`Fonte sconosciuta: dal pannello si collegano solo Slack, la posta, il calendario, ${SERVIZI.map((s) => s.nome).join(', ')}.`, { http: 400 });
  }
  return id;
}

function controllaCartella(cartellaDati) {
  if (typeof cartellaDati !== 'string' || !cartellaDati) throw new ErroreJarvis('Manca la cartella dei dati.', { http: 500 });
  return cartellaDati;
}

const fileDi = (cartellaDati) => path.join(controllaCartella(cartellaDati), FILE);

// ----- il file delle fonti collegate --------------------------------------------------------------------------

/** Le credenziali ben fatte di una fonte, oppure `null`. */
function credenzialiValide(id, valore) {
  const c = oggetto(valore);
  if (!c) return null;
  const pieno = (x) => typeof x === 'string' && x.trim() !== '';
  if (id === 'slack') return pieno(c.token) ? c : null;
  if (id === 'posta') return pieno(c.server) && Number.isInteger(c.porta) && c.porta >= 1 && c.porta <= 65535 && pieno(c.utente) && pieno(c.password) ? c : null;
  if (id === 'calendario') return pieno(c.indirizzo) ? c : null;
  // uno strumento di lavoro: sono ben fatte se il suo connettore le accetta così come sono
  try {
    servizio(id)?.credenziali({ ...c });
    return servizio(id) ? c : null;
  } catch {
    return null;
  }
}

const CHIUSA = 'Non riesco ad aprire le credenziali salvate (forse il file viene da un altro computer o da un altro utente di Windows): scollega e collega di nuovo.';

/**
 * Una voce dal file alla memoria, con le credenziali in chiaro, oppure `null` se è rovinata. Le credenziali cifrate
 * si aprono (lib/cassaforte.mjs); se non si aprono la voce resta, segnata `chiusa`, con il sigillo com'è: si vede
 * collegata con un errore, non si legge, si può scollegare. Così un guasto di un momento non perde il collegamento.
 */
function apriVoce(id, voce) {
  if (eSigillo(voce.credenziali)) {
    let credenziali = null;
    try {
      const testo = apri(voce.credenziali);
      credenziali = testo === null ? null : JSON.parse(testo);
    } catch {
      credenziali = null;
    }
    if (!credenziali) return { ...voce, chiusa: true };
    return credenzialiValide(id, credenziali) ? { ...voce, credenziali } : null;
  }
  const { chiusa, ...resto } = voce;
  return credenzialiValide(id, resto.credenziali) ? resto : null;
}

/** Le fonti collegate come stanno nel file, solo quelle ben fatte. Un file rovinato vale come niente collegato. */
function pulisciTutte(dato) {
  const tutte = {};
  const v = oggetto(dato);
  if (!v) return tutte;
  for (const id of IDS) {
    const voce = oggetto(v[id]);
    const aperta = voce ? apriVoce(id, voce) : null;
    if (aperta) tutte[id] = aperta;
  }
  return tutte;
}

/**
 * Dalla memoria al file: le credenziali si cifrano, dove c'è la cassaforte (Windows). Una voce `chiusa` si riscrive
 * con il suo sigillo, com'era.
 */
function sigillaTutte(tutte) {
  const fuori = {};
  for (const [id, voce] of Object.entries(tutte)) {
    const { chiusa, ...resto } = voce;
    if (chiusa) fuori[id] = resto;
    else {
      const sigillo = sigilla(JSON.stringify(resto.credenziali));
      fuori[id] = sigillo === null ? resto : { ...resto, credenziali: sigillo };
    }
  }
  return fuori;
}

/** Vero se nel file c'è ancora una credenziale in chiaro e la cassaforte c'è: va cifrata. */
function daCifrare(grezzo) {
  const v = oggetto(grezzo);
  if (!v) return false;
  return IDS.some((id) => {
    const voce = oggetto(v[id]);
    return Boolean(voce && credenzialiValide(id, voce.credenziali));
  });
}

function leggiTutte(cartellaDati) {
  const grezzo = leggiJson(fileDi(cartellaDati), null);
  const tutte = pulisciTutte(grezzo);
  if (daCifrare(grezzo)) {
    try {
      // un file scritto in chiaro (da una versione di prima): si cifra adesso, alla prima lettura. Senza cassaforte
      // (Mac, Linux) `sigilla` non cifra e il file non si riscrive.
      const sigilli = Object.values(tutte).filter((voce) => !voce.chiusa).map((voce) => sigilla(JSON.stringify(voce.credenziali)));
      if (sigilli.some((s) => s !== null)) cambiaTutte(cartellaDati, (t) => t);
    } catch {
      // non si cifra adesso: si riprova alla prossima lettura
    }
  }
  return tutte;
}

/** Leggi-modifica-scrivi di `collegate.json` sotto blocco. `fn` restituisce `undefined` per non scrivere niente. */
function cambiaTutte(cartellaDati, fn) {
  const file = fileDi(cartellaDati);
  // le credenziali si aprono prima di prendere il blocco (poi restano in memoria): sotto blocco non si aspetta DPAPI
  pulisciTutte(leggiJson(file, null));
  const dopo = aggiornaJson(file, {}, (prima) => {
    const cambiate = fn(pulisciTutte(prima));
    return cambiate === undefined ? undefined : sigillaTutte(cambiate);
  });
  if (dopo !== undefined) {
    try {
      // su Mac e Linux il file con le credenziali lo legge solo chi lo possiede. Su Windows chmod cambia solo il segno
      // «sola lettura» e valgono i permessi della cartella: lì le credenziali sono cifrate (lib/cassaforte.mjs)
      fs.chmodSync(file, 0o600);
    } catch {
      // su alcuni dischi non si può: va bene così
    }
  }
  return dopo;
}

/** Cosa rende una fonte «la stessa» durante una lettura: se è stata scollegata (o ricollegata) nel frattempo, cambia. */
const identitaDi = (voce) => `${voce?.dal ?? ''}|${JSON.stringify(voce?.credenziali ?? null)}`;

/** Cambia la voce di una fonte solo se è ancora quella con `identita`. Vero se ha scritto. */
function cambiaVoce(cartellaDati, id, identita, cambia) {
  let scritto = false;
  cambiaTutte(cartellaDati, (tutte) => {
    const voce = tutte[id];
    if (!voce || identitaDi(voce) !== identita) return undefined;
    cambia(voce);
    scritto = true;
    return tutte;
  });
  return scritto;
}

// ----- messaggi senza segreti -----------------------------------------------------------------------------------

/** Toglie da un testo i valori segreti delle credenziali (per sicurezza: i connettori già non li scrivono). */
function senzaSegreti(testo, credenziali) {
  let t = String(testo ?? '');
  const c = oggetto(credenziali) ?? {};
  const segreti = [];
  for (const campo of CAMPI_SEGRETI) if (typeof c[campo] === 'string') segreti.push(c[campo], c[campo].trim());
  if (typeof c.indirizzo === 'string') {
    try {
      const url = new URL(c.indirizzo.trim().replace(/^webcals?:\/\//i, 'https://'));
      segreti.push(`${url.pathname}${url.search}`);
    } catch {
      // non è un indirizzo: basta il valore intero
    }
  }
  for (const s of segreti) if (s.length >= 6) t = t.split(s).join('[nascosto]');
  return t;
}

// i campi segreti di tutte le fonti (la chiave di Slack, la password, l'indirizzo del calendario, i token e le chiavi
// degli strumenti di lavoro): i loro valori si tolgono da ogni testo che esce
const CAMPI_SEGRETI = [...new Set(DIRETTE.flatMap((d) => d.campi.filter((c) => c.segreto).map((c) => c.id)))];

const MASSIMO_RIASSUNTO = 64 * 1024;

/**
 * Il riassunto di uno strumento di lavoro, come si tiene e come va alla pagina: solo dati JSON semplici, piccolo, e
 * senza nessun segreto delle credenziali dentro. Se dentro c'è un segreto non si tiene niente (`null`).
 */
function riassuntoSicuro(valore, credenziali) {
  if (!oggetto(valore)) return null;
  let testo;
  try {
    testo = JSON.stringify(valore);
  } catch {
    return null;
  }
  if (!testo || testo.length > MASSIMO_RIASSUNTO || senzaSegreti(testo, credenziali) !== testo) return null;
  return JSON.parse(testo);
}

/** Il messaggio da mostrare: quello in italiano dell'ErroreJarvis, oppure `generico` (mai i dettagli tecnici). */
function messaggioDi(errore, credenziali, generico) {
  if (errore instanceof ErroreJarvis) return riga(senzaSegreti(errore.message, credenziali), 500) || generico;
  return generico;
}

/** Il tipo di un errore inatteso, per il registro delle cose fatte: solo il nome, mai il messaggio. */
function tipoErrore(errore) {
  const tipo = [errore?.name, errore?.code].filter((x) => typeof x === 'string').map((x) => x.replace(/[^A-Za-z0-9_]/g, '').slice(0, 40)).filter(Boolean);
  return tipo.length ? ` (${tipo.join(' ')})` : '';
}

// ----- i campi incollati nella pagina --------------------------------------------------------------------------

function portaDa(valore) {
  if (valore === undefined || valore === null || valore === '') return 993;
  if (typeof valore === 'number') return Number.isInteger(valore) ? valore : null;
  if (typeof valore === 'string' && /^\s*\d{1,5}\s*$/.test(valore)) return Number(valore.trim());
  return null;
}

/** Le credenziali dai campi della pagina; quelli vuoti o del tipo sbagliato si fermano qui, con una frase. */
function credenzialiDai(id, campi) {
  // uno strumento di lavoro: le pulisce il suo connettore (con le sue frasi)
  const s = servizio(id);
  if (s) return s.credenziali({ ...(oggetto(campi) ?? {}) });
  const v = oggetto(campi) ?? {};
  const testo = (x) => (typeof x === 'string' && x.trim() ? x.trim() : null);
  const mancano = [];
  const prendi = (campo, valore) => {
    if (!valore) mancano.push(MANCA[campo]);
    return valore;
  };
  let credenziali;
  if (id === 'slack') credenziali = { token: prendi('token', testo(v.token)) };
  else if (id === 'calendario') credenziali = { indirizzo: prendi('indirizzo', testo(v.indirizzo)) };
  else {
    credenziali = {
      server: prendi('server', testo(v.server)),
      porta: portaDa(v.porta),
      utente: prendi('utente', testo(v.utente)),
      // la password resta com'è (gli spazi possono farne parte), ma solo spazi vuol dire che manca
      password: prendi('password', typeof v.password === 'string' && v.password.trim() ? v.password : null),
    };
  }
  if (mancano.length) {
    throw new ErroreJarvis(`Per collegare ${TESTI[id].oggetto} ${mancano.length > 1 ? 'mancano' : 'manca'} ${elenco(mancano)}.`, { http: 400 });
  }
  if (id === 'posta' && credenziali.porta === null) {
    throw new ErroreJarvis('La porta del server della posta è un numero intero: di solito 993.', { http: 400 });
  }
  return credenziali;
}

function emailDa(valore) {
  const t = typeof valore === 'string' ? valore.trim().toLowerCase() : '';
  return EMAIL.test(t) ? t : '';
}

// ----- lo stato per la pagina ------------------------------------------------------------------------------------

function interoDa(valore) {
  return Number.isInteger(valore) && valore >= 0 ? valore : 0;
}

function letturaDa(valore) {
  const v = oggetto(valore);
  return v ? { fatti: interoDa(v.fatti), totale: interoDa(v.totale), fase: riga(v.fase, 40) || 'lettura' } : null;
}

function contiDa(valore) {
  const v = oggetto(valore);
  return v ? { messaggi: interoDa(v.messaggi), riunioni: interoDa(v.riunioni), persone: interoDa(v.persone) } : null;
}

function atteseDa(valore) {
  if (!Array.isArray(valore)) return [];
  return valore
    .map((a) => (oggetto(a) ? { nome: riga(a.nome, 120), email: emailDa(a.email), dove: riga(a.dove, 80), quando: istanteValido(a.quando) } : null))
    .filter((a) => a && a.quando && (a.nome || a.email))
    .slice(0, MASSIMO_ATTESE);
}

/**
 * A che punto sono le tre fonti dirette, per la pagina. Mai un segreto: niente chiave, password o indirizzo del
 * calendario. `chi` dice con quale conto: «<utente> su <squadra>» per Slack, l'utente per la posta, il nome del
 * calendario (o «Calendario»). Per Slack anche `attese`: i messaggi diretti e i gruppi dove l'ultima parola è
 * dell'altro, degli ultimi 7 giorni. Un file rovinato vale come niente collegato.
 * @returns {{ slack: object, posta: object, calendario: object }} per ognuna `{ collegata, chi, dal, letta, lettura,
 *   errore, conti }`, e per Slack anche `attese: { nome, email, dove, quando }[]`
 */
export function statoDirette(cartellaDati) {
  const tutte = leggiTutte(cartellaDati);
  const stato = {};
  for (const { id } of DIRETTE) {
    const voce = tutte[id];
    const s = voce
      ? {
          collegata: true,
          chi: riga(senzaSegreti(voce.chi, voce.credenziali), 200) || TESTI[id].nome,
          dal: istanteValido(voce.dal),
          letta: istanteValido(voce.letta),
          lettura: voce.chiusa ? null : letturaDa(voce.lettura),
          errore: voce.chiusa ? CHIUSA : typeof voce.errore === 'string' ? riga(senzaSegreti(voce.errore, voce.credenziali), 500) || null : null,
          conti: contiDa(voce.conti),
        }
      : { collegata: false, chi: null, dal: null, letta: null, lettura: null, errore: null, conti: null };
    if (id === 'slack') s.attese = voce ? atteseDa(voce.attese) : [];
    // gli strumenti di lavoro: quello che si è letto, per la pagina e i riquadri (senza segreti)
    if (servizio(id)) s.riassunto = voce && !voce.chiusa ? riassuntoSicuro(voce.riassunto, voce.credenziali) : null;
    stato[id] = s;
  }
  return stato;
}

// ----- collegare e scollegare ------------------------------------------------------------------------------------

/**
 * Prova il collegamento di una fonte con i campi incollati nella pagina e, se riesce, lo salva (le altre due fonti non
 * si toccano). Se non riesce non salva niente e lancia un ErroreJarvis (http 400) con una frase in italiano, senza
 * segreti dentro. `prove` porta i finti delle prove: `fetch`, `base`, `aspetta` (Slack), `connetti`, `tempoMs` (posta),
 * `fetch`, `perProva`, `tempoMs` (calendario).
 * @returns {Promise<{ ok: true, chi: string, messaggio: string }>}
 */
export async function provaDiretta({ cartellaDati, id, campi, adesso = new Date(), prove = {} } = {}) {
  controllaId(id);
  controllaCartella(cartellaDati);
  const credenziali = credenzialiDai(id, campi);
  const p = oggetto(prove) ?? {};
  // il database entrato dalla strada «da dove»: solo SCRAM, salvato nella sua voce (lib/collega/database.mjs)
  if (id === 'database' && p.soloScram === true) credenziali.soloScram = true;
  let chi;
  let conNome = true;
  try {
    if (id === 'slack') {
      const esito = await provaSlack({ token: credenziali.token, fetch: p.fetch, base: p.base, aspetta: p.aspetta });
      chi = esito.utente && esito.squadra ? `${esito.utente} su ${esito.squadra}` : esito.utente || esito.squadra;
    } else if (id === 'posta') {
      await provaPosta({ ...credenziali, connetti: p.connetti, tempoMs: p.tempoMs });
      chi = credenziali.utente;
    } else if (servizio(id)) {
      chi = (await servizio(id).prova({ credenziali, cartellaDati, fetch: p.fetch, risolvi: p.risolvi, connetti: p.connetti, avvolgiTls: p.avvolgiTls, tempoMs: p.tempoMs, tunnel: p.tunnel, ...(p.soloScram === true ? { soloScram: true } : {}) }))?.chi;
    } else {
      const esito = await provaCalendario({ indirizzo: credenziali.indirizzo, fetch: p.fetch, adesso, perProva: p.perProva, tempoMs: p.tempoMs });
      chi = esito.nome;
    }
  } catch (e) {
    throw new ErroreJarvis(messaggioDi(e, credenziali, `Il collegamento ${TESTI[id].di} non è riuscito per un problema inatteso: riprova fra poco.`), { http: 400 });
  }
  chi = riga(senzaSegreti(chi ?? '', credenziali), 200);
  if (!chi) {
    chi = TESTI[id].nome;
    conNome = false;
  }
  const dal = adesso.toISOString();
  // la cifratura prima di salvare (su Windows): se non riesce non si salva niente, nemmeno in chiaro
  sigilla(JSON.stringify(credenziali));
  cambiaTutte(cartellaDati, (tutte) => {
    const prima = tutte[id];
    // lo stesso conto collegato di nuovo: quello che si era già letto resta. Per il database conta anche dove sta: lo
    // stesso utente su un altro server (un altro tunnel) è un altro conto
    const stessoPosto = !servizio(id)?.aRichiesta || (prima?.credenziali?.indirizzo === credenziali.indirizzo && prima?.credenziali?.porta === credenziali.porta);
    const stesso = prima?.chi === chi && stessoPosto;
    const voce = { credenziali, chi, dal, letta: stesso ? prima.letta ?? null : null, lettura: null, errore: null, conti: stesso ? prima.conti ?? null : null };
    if (id === 'slack') {
      voce.attese = stesso && Array.isArray(prima.attese) ? prima.attese : [];
      voce.io = stesso && oggetto(prima.io) ? prima.io : { email: '', nome: '' };
    }
    if (id === 'posta') voce.io = { email: emailDa(credenziali.utente), nome: '' };
    if (servizio(id)) {
      voce.riassunto = stesso && oggetto(prima.riassunto) ? prima.riassunto : null;
      voce.provata = stesso ? prima.provata ?? null : null;
      // un altro conto: quello che lo strumento teneva del conto di prima (l'elenco delle tabelle) non vale più
      if (!stesso) servizio(id).dopoScollega?.(cartellaDati);
    }
    tutte[id] = voce;
    return tutte;
  });
  const messaggio = conNome ? `${TESTI[id].collegata}: ${chi.replace(/\.+$/, '')}.` : `${TESTI[id].collegata}.`;
  return { ok: true, chi, messaggio };
}

// dopo «Scollega»: cosa vale ancora presso il servizio, finché la persona non lo revoca (i passi li mostra la pagina)
const ANCORA = {
  posta: 'La password per le app vale ancora finché non la togli: nella scheda ci sono i passi.',
  calendario: 'L\'indirizzo segreto vale ancora finché non lo reimposti: nella scheda ci sono i passi.',
  // gli strumenti di lavoro: da qui si fanno solo letture, e revocare non è una lettura
  ...Object.fromEntries(SERVIZI.map((s) => [s.id, s.ancora ?? `Presso ${s.nome} la credenziale vale ancora finché non la revochi: nella scheda ci sono i passi.`])),
};

/**
 * Scollega una fonte: toglie dal file le sue credenziali e il suo stato. Quello che è già nel registro per SBK resta.
 * Per Slack prima revoca la chiave presso Slack (`auth.revoke`, lib/collega/slack.mjs): se Slack non risponde la
 * fonte si scollega lo stesso, e `revocata: false` dice alla pagina di mostrare i passi per toglierla a mano. Posta e
 * calendario non si revocano da qui (non c'è un modo con quelle credenziali): la frase lo dice, i passi li mostra la
 * pagina. `prove` porta il `fetch` e la `base` finti di Slack.
 * @returns {Promise<{ ok: true, messaggio: string, revocata: boolean|null }>} `revocata` solo per Slack collegato
 */
export async function scollegaDiretta({ cartellaDati, id, prove = {} } = {}) {
  controllaId(id);
  controllaCartella(cartellaDati);
  const voce = leggiTutte(cartellaDati)[id];
  let revocata = null;
  if (voce && id === 'slack') {
    const p = oggetto(prove) ?? {};
    revocata = voce.chiusa ? false : (await revocaSlack({ token: voce.credenziali.token, fetch: p.fetch, base: p.base, aspetta: p.aspetta })).revocata;
  }
  let tolta = false;
  cambiaTutte(cartellaDati, (tutte) => {
    if (!tutte[id]) return undefined;
    delete tutte[id];
    tolta = true;
    return tutte;
  });
  if (!tolta) return { ok: true, messaggio: `${TESTI[id].non}.`, revocata: null };
  // quello che resta di uno strumento oltre alle credenziali (l'elenco delle tabelle del database)
  try {
    servizio(id)?.dopoScollega?.(cartellaDati);
  } catch {
    // si riscrive al prossimo collegamento
  }
  // del database si toglie l'elenco delle tabelle (`dopoScollega`): le righe lette non si tengono mai, e nel registro
  // delle letture (`db-registro.jsonl`) restano solo i testi delle letture e quante righe sono tornate
  const letto = servizio(id)?.aRichiesta ? 'Ho tolto anche l\'elenco delle tabelle.' : 'Quello che avevo già letto resta.';
  let messaggio;
  if (id === 'slack') {
    messaggio = revocata
      ? `Slack scollegato, e la sua chiave è stata revocata: non vale più. ${letto}`
      : `Slack scollegato, ma non sono riuscito a revocare la chiave presso Slack: toglila tu, nella scheda ci sono i passi. ${letto}`;
  } else {
    messaggio = `${TESTI[id].scollegata}. ${letto} ${ANCORA[id]}`;
  }
  return { ok: true, messaggio, revocata: id === 'slack' ? revocata === true : null };
}

/**
 * Le credenziali in chiaro di UNA fonte collegata, per chi la interroga su richiesta (il database, da
 * `jarvis.mjs db`). Apre solo quella voce. Lancia un ErroreJarvis (409) se non è collegata o non si apre. Mai in una
 * risposta, in un messaggio o in un registro.
 */
export function credenzialiDi(cartellaDati, id) {
  controllaId(id);
  const v = oggetto(leggiJson(fileDi(cartellaDati), null));
  const grezza = oggetto(v?.[id]);
  const voce = grezza ? apriVoce(id, grezza) : null;
  if (!voce) throw new ErroreJarvis(`${TESTI[id].non}: si collega dalla pagina «Collega».`, { http: 409 });
  if (voce.chiusa) throw new ErroreJarvis(CHIUSA, { http: 409 });
  return voce.credenziali;
}

/** Chi è collegato per una fonte, senza aprire le credenziali (niente cassaforte): `{ chi, dal }`, oppure `null`. */
export function collegataNelFile(cartellaDati, id) {
  controllaId(id);
  const voce = oggetto(oggetto(leggiJson(fileDi(cartellaDati), null))?.[id]);
  if (!voce || !voce.credenziali) return null;
  return { chi: riga(voce.chi, 200) || TESTI[id].nome, dal: istanteValido(voce.dal) };
}

// ----- la lettura --------------------------------------------------------------------------------------------------

/** Chiave di una persona come nel registro: l'email, altrimenti il nome. */
function chiavePersona(p) {
  const email = emailDa(p?.email);
  const nome = riga(p?.nome, 120).toLowerCase();
  return email || (nome ? `nome:${nome}` : '');
}

function contaPersone(gruppi) {
  const viste = new Set();
  for (const gruppo of gruppi) for (const p of Array.isArray(gruppo) ? gruppo : []) {
    const k = chiavePersona(p);
    if (k) viste.add(k);
  }
  return viste.size;
}

/**
 * Le conversazioni di Slack che aspettano la persona: messaggi diretti e gruppi dove l'ultimo messaggio letto è
 * dell'altro ed è degli ultimi 7 giorni. Le più recenti prima, al massimo 20.
 */
function atteseDai(messaggi, adesso) {
  const ultimi = new Map();
  for (const m of Array.isArray(messaggi) ? messaggi : []) {
    if (m?.titolo !== 'Messaggio diretto' && m?.titolo !== 'Gruppo') continue;
    const conversazione = String(m.id ?? '').split(':')[0];
    const prima = ultimi.get(conversazione);
    if (conversazione && typeof m.quando === 'string' && (!prima || m.quando >= prima.quando)) ultimi.set(conversazione, m);
  }
  const da = adesso.getTime() - 7 * GIORNO;
  return [...ultimi.values()]
    .filter((m) => m.verso === 'ricevuto' && Date.parse(m.quando) >= da && m.persone?.[0])
    .sort((a, b) => confronta(b.quando, a.quando))
    .slice(0, MASSIMO_ATTESE)
    .map((m) => ({ nome: riga(m.persone[0].nome, 120), email: emailDa(m.persone[0].email), dove: m.titolo, quando: m.quando }));
}

/** Le riunioni che il pannello mostra: quelle che cominciano fra 12 ore fa e 3 giorni da adesso. */
function riunioniVicine(riunioni, adesso) {
  const da = adesso.getTime() - 12 * 3600000;
  const a = adesso.getTime() + 3 * GIORNO;
  return (Array.isArray(riunioni) ? riunioni : []).filter((r) => {
    const t = Date.parse(r?.inizio);
    return Number.isFinite(t) && t >= da && t <= a;
  });
}

/**
 * Il lettore delle fonti dirette. Gira in sottofondo: le letture non lanciano mai, si risolvono con l'esito.
 * - `leggi(id, { settimane })`: legge una fonte collegata (una lettura per fonte alla volta: chiamata di nuovo mentre
 *   gira, restituisce la stessa promessa) e mette quello che trova nel registro per SBK. Lancia subito un
 *   ErroreJarvis se la fonte non esiste (400), non è collegata (409) o le settimane non vanno (400).
 * - `inCorso(id)`: vero mentre la fonte si sta leggendo.
 * - `programma()`: ogni `max(5, config.fonti.minuti)` minuti rilegge le fonti collegate, l'ultima settimana, una alla
 *   volta. Il timer non tiene acceso il processo.
 * - `ferma()`: spegne il timer e aspetta le letture in corso.
 * `prove`: i finti dei connettori (come in `provaDiretta`), più `passoMs` (ogni quanto si scrive l'avanzamento) e
 * `minutoMs` (quanto dura un minuto, per le prove del timer). `salta(id)`: vero per le fonti che nei giri non si
 * rileggono (quelle collegate «con Claude», che legge il cervello).
 */
export function creaLettoreDiretto({ config, dati, orologio = () => new Date(), prove = {}, scrivi = () => {}, salta = () => false } = {}) {
  const cartellaDati = controllaCartella(config?.cartellaDati);
  const p = oggetto(prove) ?? {};
  const passoMs = Number.isFinite(p.passoMs) && p.passoMs >= 0 ? p.passoMs : PASSO_MS;
  const minutoMs = Number.isFinite(p.minutoMs) && p.minutoMs > 0 ? p.minutoMs : MINUTO_MS;
  const inCorsoOra = new Map();
  let timer = null;
  let acceso = false;
  let generazione = 0;
  let giroInCorso = null;

  const annota = (testo) => {
    try {
      scrivi(testo);
    } catch {
      // il registro delle cose fatte non deve fermare la lettura
    }
  };

  // una lettura rimasta a metà (il processo si è chiuso mentre leggeva) non resta «in corso» per sempre
  try {
    if (Object.values(leggiTutte(cartellaDati)).some((voce) => voce.lettura)) cambiaTutte(cartellaDati, (tutte) => {
      let cambiato = false;
      for (const voce of Object.values(tutte)) {
        if (voce.lettura) {
          voce.lettura = null;
          cambiato = true;
        }
      }
      return cambiato ? tutte : undefined;
    });
  } catch {
    // si sistema alla prossima lettura
  }

  function leggiFonte(id, credenziali, { settimane, adesso, avanzamento }) {
    if (id === 'slack') return leggiSlack({ token: credenziali.token, settimane, adesso, fetch: p.fetch, base: p.base, aspetta: p.aspetta, avanzamento });
    if (id === 'posta') {
      const { server, porta, utente, password } = credenziali;
      return leggiPosta({ server, porta, utente, password, settimane, adesso, connetti: p.connetti, tempoMs: p.tempoMs, avanzamento });
    }
    return leggiCalendario({ indirizzo: credenziali.indirizzo, settimane, adesso, fetch: p.fetch, perProva: p.perProva, tempoMs: p.tempoMs });
  }

  async function esegui(id, voce, settimane) {
    const adesso = orologio();
    const identita = identitaDi(voce);
    const testi = TESTI[id];
    let ultimo = 0;
    let passo = { fatti: 0, totale: 0, fase: 'inizio' };
    const segna = (avanti) => {
      passo = { fatti: interoDa(avanti?.fatti), totale: interoDa(avanti?.totale), fase: riga(avanti?.fase, 40) || 'lettura' };
      ultimo = Date.now();
      try {
        cambiaVoce(cartellaDati, id, identita, (v) => {
          v.lettura = passo;
        });
      } catch {
        // l'avanzamento è solo per la pagina: se il file è occupato si salta
      }
    };
    const avanzamento = (avanti) => {
      if (Date.now() - ultimo >= passoMs) segna(avanti);
    };
    // uno strumento di lavoro: si legge con il suo connettore, e si tiene il riassunto (non va nel registro per SBK)
    if (servizio(id)) return eseguiServizio(id, voce, { adesso, identita, testi, segna, avanzamento });
    annota(`Leggo ${testi.di}: ${settimane === 1 ? 'l\'ultima settimana' : `le ultime ${settimane} settimane`}.`);
    segna(passo);
    try {
      const letto = await leggiFonte(id, voce.credenziali, { settimane, adesso, avanzamento });
      const staccata = { ok: false, errore: `${testi.staccata} durante la lettura: non ho salvato niente.` };
      if (identitaDi(leggiTutte(cartellaDati)[id]) !== identita) {
        annota(staccata.errore);
        return staccata;
      }
      segna({ fatti: passo.totale, totale: passo.totale, fase: 'salvo' });
      const json = id === 'calendario' ? { riunioni: letto.riunioni } : { messaggi: letto.messaggi, persone: letto.persone };
      const esito = aggiungiStorico({ config, json, adesso });
      if (id === 'calendario' && config.modo === 'vero' && dati) importaRiunioni(dati, { riunioni: riunioniVicine(letto.riunioni, adesso) }, adesso);
      const persone = id === 'calendario' ? contaPersone((letto.riunioni ?? []).map((r) => r.partecipanti)) : contaPersone((letto.messaggi ?? []).map((m) => m.persone));
      const conti = { messaggi: esito.tenute.messaggi, riunioni: esito.tenute.riunioni, persone };
      const scritto = cambiaVoce(cartellaDati, id, identita, (v) => {
        v.letta = adesso.toISOString();
        v.conti = conti;
        v.errore = null;
        v.lettura = null;
        if (id === 'slack') {
          v.attese = atteseDai(letto.messaggi, adesso);
          v.io = { email: emailDa(letto.io?.email), nome: riga(letto.io?.nome, 120) };
        }
        if (id === 'posta') v.io = { email: emailDa(voce.credenziali.utente), nome: '' };
      });
      if (!scritto) {
        annota(staccata.errore);
        return staccata;
      }
      const quanti = id === 'calendario' ? `${conti.riunioni} riunioni` : `${conti.messaggi} messaggi`;
      annota(`Lettura ${testi.di} finita: ${quanti} e ${conti.persone} persone.`);
      return { ok: true, conti };
    } catch (e) {
      const errore = messaggioDi(e, voce.credenziali, `La lettura ${testi.di} non è riuscita per un problema inatteso: riprova più tardi.`);
      try {
        cambiaVoce(cartellaDati, id, identita, (v) => {
          v.errore = errore;
          v.lettura = null;
        });
      } catch {
        // il file è occupato: l'errore resta nell'esito
      }
      annota(e instanceof ErroreJarvis ? `Lettura ${testi.di} non riuscita: ${errore}` : `Lettura ${testi.di} non riuscita per un problema inatteso${tipoErrore(e)}.`);
      return { ok: false, errore };
    }
  }

  async function eseguiServizio(id, voce, { adesso, identita, testi, segna, avanzamento }) {
    annota(`Leggo ${testi.di}.`);
    segna({ fatti: 0, totale: 0, fase: 'lettura' });
    try {
      const letto = await servizio(id).leggi({ credenziali: voce.credenziali, cartellaDati, adesso, fetch: p.fetch, risolvi: p.risolvi, connetti: p.connetti, avvolgiTls: p.avvolgiTls, tempoMs: p.tempoMs, tunnel: p.tunnel, avanzamento });
      const riassunto = riassuntoSicuro(letto?.riassunto, voce.credenziali);
      if (!riassunto) throw new ErroreJarvis(`La lettura ${testi.di} ha dato una risposta che non posso tenere: riprova più tardi.`);
      const scritto = cambiaVoce(cartellaDati, id, identita, (v) => {
        // quello che lo strumento tiene accanto al riassunto (l'elenco delle tabelle del database) si scrive qui, solo
        // se la fonte è ancora collegata com'era: uno «Scollega» arrivato durante la lettura non lascia niente
        letto.salva?.();
        v.letta = adesso.toISOString();
        v.provata = adesso.toISOString();
        v.riassunto = riassunto;
        v.errore = null;
        v.lettura = null;
      });
      if (!scritto) {
        const staccata = `${testi.staccata} durante la lettura: non ho salvato niente.`;
        annota(staccata);
        return { ok: false, errore: staccata };
      }
      annota(`Lettura ${testi.di} finita.`);
      return { ok: true };
    } catch (e) {
      const errore = messaggioDi(e, voce.credenziali, `La lettura ${testi.di} non è riuscita per un problema inatteso: riprova più tardi.`);
      try {
        cambiaVoce(cartellaDati, id, identita, (v) => {
          // anche una lettura non riuscita conta per il minimo fra due letture: le chiamate al servizio le ha fatte
          // lo stesso (Clarity ne concede 10 al giorno)
          v.provata = adesso.toISOString();
          v.errore = errore;
          v.lettura = null;
        });
      } catch {
        // il file è occupato: l'errore resta nell'esito
      }
      annota(e instanceof ErroreJarvis ? `Lettura ${testi.di} non riuscita: ${errore}` : `Lettura ${testi.di} non riuscita per un problema inatteso${tipoErrore(e)}.`);
      return { ok: false, errore };
    }
  }

  /** L'ultima volta che si è chiamato uno strumento di lavoro per leggerlo, riuscita o no (ms), oppure NaN. */
  function ultimoTentativo(voce) {
    const volte = [Date.parse(voce?.letta ?? ''), Date.parse(voce?.provata ?? '')].filter(Number.isFinite);
    return volte.length ? Math.max(...volte) : NaN;
  }

  function leggi(id, opzioni = {}) {
    controllaId(id);
    const settimane = opzioni?.settimane ?? 4;
    if (!Number.isInteger(settimane) || settimane < 1 || settimane > 104) throw new ErroreJarvis('Le settimane da leggere vanno da 1 a 104.', { http: 400 });
    const gia = inCorsoOra.get(id);
    if (gia) return gia;
    const voce = leggiTutte(cartellaDati)[id];
    if (!voce) throw new ErroreJarvis(`${TESTI[id].non}: ${id === 'posta' ? 'collegala prima di leggerla' : 'collegalo prima di leggerlo'}.`, { http: 409 });
    if (voce.chiusa) throw new ErroreJarvis(CHIUSA, { http: 409 });
    // uno strumento di lavoro non si rilegge prima del suo MINIMO_MINUTI, nemmeno a mano (i limiti del servizio)
    const s = servizio(id);
    const ultima = ultimoTentativo(voce);
    if (s && Number.isFinite(ultima)) {
      const mancano = Math.ceil((ultima + s.minimoMinuti * minutoMs - orologio().getTime()) / minutoMs);
      const riuscita = Date.parse(voce.letta ?? '') === ultima;
      const fra = `${mancano} ${mancano === 1 ? 'minuto' : 'minuti'}`;
      if (mancano > 0 && s.aRichiesta) throw new ErroreJarvis(`${riuscita ? 'Ho letto' : 'Ho provato a leggere'} l'elenco delle tabelle da poco: riprova fra ${fra}.`, { http: 429 });
      if (mancano > 0) throw new ErroreJarvis(`${riuscita ? 'Ho letto' : 'Ho provato a leggere'} ${s.nome} da poco: per stare nei limiti di ${s.nome} la prossima lettura si può fare fra ${fra}.`, { http: 429 });
    }
    const promessa = (async () => {
      try {
        return await esegui(id, voce, settimane);
      } finally {
        inCorsoOra.delete(id);
      }
    })();
    inCorsoOra.set(id, promessa);
    return promessa;
  }

  function inCorso(id) {
    return inCorsoOra.has(id);
  }

  async function giro(mia) {
    for (const { id } of DIRETTE) {
      if (!acceso || mia !== generazione) return;
      try {
        const voce = leggiTutte(cartellaDati)[id];
        if (!voce) continue;
        // collegata «con Claude» (lib/collega/connettori.mjs): la legge il cervello, la chiave resta ferma
        if (salta(id)) continue;
        // uno strumento di lavoro si rilegge al massimo ogni MINIMO_MINUTI del suo connettore (Clarity ha un limite di
        // chiamate al giorno)
        const s = servizio(id);
        // il database si interroga solo su richiesta: nei giri mai
        if (s?.aRichiesta) continue;
        const ultima = ultimoTentativo(voce);
        if (s && Number.isFinite(ultima) && orologio().getTime() - ultima < s.minimoMinuti * minutoMs) continue;
        await leggi(id, { settimane: 1 });
      } catch (e) {
        annota(`Rilettura ${TESTI[id].di} saltata: ${messaggioDi(e, null, 'problema inatteso')}`);
      }
    }
  }

  function programma() {
    if (acceso) return;
    acceso = true;
    generazione += 1;
    const mia = generazione;
    const minuti = Math.max(MINIMO_MINUTI, Number(config?.fonti?.minuti) || 0);
    const prossimo = () => {
      if (!acceso || mia !== generazione) return;
      timer = setTimeout(() => {
        timer = null;
        giroInCorso = giro(mia).finally(() => {
          giroInCorso = null;
          prossimo();
        });
      }, minuti * minutoMs);
      timer.unref?.();
    };
    prossimo();
  }

  async function ferma() {
    acceso = false;
    generazione += 1;
    clearTimeout(timer);
    timer = null;
    await giroInCorso;
    await Promise.all([...inCorsoOra.values()]);
  }

  return { leggi, inCorso, programma, ferma };
}

// ----- cosa ha capito ------------------------------------------------------------------------------------------

// titoli che non dicono niente dell'argomento
const GENERICI = new Set(['messaggio diretto', 'gruppo', 'email', 'slack', 'senza titolo', '(senza titolo)']);
const PREFISSO = /^\s*(re|r|fwd|fw|i)\s*:\s*/i;

function senzaPrefissi(titolo) {
  let t = titolo;
  for (let i = 0; i < 10 && PREFISSO.test(t); i += 1) t = t.replace(PREFISSO, '');
  return t.trim();
}

/**
 * Cosa si è capito dalle letture, dal registro per SBK: con chi si parla di più e di cosa. È provvisorio: lo dice SBK
 * quando ha letto tutto. Funzione pura. `null` se nel registro non c'è ancora niente.
 * - `persone`: le 6 con più interazioni, esclusa la persona stessa (`io`: per email, e per nome senza badare alle
 *   maiuscole); chi è scritto solo con il nome conta con la sua email, se la stessa persona è nota anche con quella.
 * - `argomenti`: al massimo 5 fra i canali di Slack, i titoli delle riunioni che tornano almeno 2 volte e gli oggetti
 *   delle email che tornano almeno 2 volte (senza «Re:», «R:», «Fwd:», «I:»). Mai i titoli generici.
 * - `quante`: riunioni e messaggi; `dal`, `al`: il primo e l'ultimo giorno.
 * I contatti scritti nelle schede del cervello non contano: ripetono riunioni ed email già nel registro.
 * @returns {{ provvisorio: true, persone: { nome: string, email: string, volte: number }[], argomenti: { testo: string, volte: number }[], quante: { riunioni: number, messaggi: number }, dal: string, al: string } | null}
 */
export function capito({ registro, io = { nomi: [], email: [] } } = {}) {
  const interazioni = oggetto(registro?.interazioni) ?? {};
  const schede = oggetto(registro?.persone) ?? {};
  const testi = (valore) => (Array.isArray(valore) ? valore.filter((x) => typeof x === 'string') : []);
  const mieEmail = new Set(testi(io?.email).map((x) => x.trim().toLowerCase()).filter(Boolean));
  const mieiNomi = new Set(testi(io?.nomi).map((x) => riga(x, 120).toLowerCase()).filter(Boolean));

  // chi è scritto solo con il nome prende l'email, se la stessa persona è nota anche con l'email (come fa SBK)
  const perNome = new Map();
  for (const s of Object.values(schede)) {
    const nome = riga(s?.nome, 120).toLowerCase();
    const email = emailDa(s?.email);
    if (nome && email && !perNome.has(nome)) perNome.set(nome, email);
  }
  const risolvi = (k) => (k.startsWith('nome:') && perNome.has(k.slice(5)) ? perNome.get(k.slice(5)) : k);
  const chi = new Map();
  const scheda = (k) => (Object.hasOwn(schede, k) ? oggetto(schede[k]) : null);
  const info = (k, originale) => {
    if (!chi.has(k)) chi.set(k, { nome: '', email: k.startsWith('nome:') ? '' : emailDa(k) });
    const v = chi.get(k);
    if (!v.nome) v.nome = riga(scheda(k)?.nome, 120) || riga(scheda(originale)?.nome, 120);
    return v;
  };
  const mia = (originale, v) => (v.email && mieEmail.has(v.email))
    || (v.nome && mieiNomi.has(v.nome.toLowerCase()))
    || (originale.startsWith('nome:') && mieiNomi.has(originale.slice(5)));

  const quante = { riunioni: 0, messaggi: 0 };
  let dal = null;
  let al = null;
  const volte = new Map();
  const canali = new Map();
  const riunioni = new Map();
  const oggetti = new Map();
  const conta = (mappa, testo) => {
    const k = testo.toLowerCase();
    const v = mappa.get(k);
    if (v) v.volte += 1;
    else mappa.set(k, { testo, volte: 1 });
  };

  for (const [k, i] of Object.entries(interazioni)) {
    if (k.startsWith('scheda:') || !oggetto(i)) continue;
    const ts = istanteValido(i.ts);
    const tipo = i.kind === 'meeting' ? 'riunioni' : i.kind === 'message' ? 'messaggi' : null;
    if (!ts || !tipo) continue;
    quante[tipo] += 1;
    const giorno = giornoLocale(new Date(ts));
    if (!dal || giorno < dal) dal = giorno;
    if (!al || giorno > al) al = giorno;

    const viste = new Set();
    for (const originale of Array.isArray(i.participants) ? i.participants : []) {
      if (typeof originale !== 'string' || !originale) continue;
      const chiave = risolvi(originale);
      const v = info(chiave, originale);
      if (viste.has(chiave) || mia(originale, v)) continue;
      viste.add(chiave);
      volte.set(chiave, (volte.get(chiave) ?? 0) + 1);
    }

    const titolo = riga(i.title, 200);
    if (!titolo) continue;
    if (tipo === 'riunioni') conta(riunioni, titolo);
    else if (i.canale === 'email') {
      const o = senzaPrefissi(titolo);
      if (o) conta(oggetti, o);
    } else if (titolo.length > 1 && titolo.startsWith('#')) conta(canali, titolo);
  }
  if (quante.riunioni + quante.messaggi === 0) return null;

  const persone = [...volte]
    .map(([k, n]) => ({ nome: chi.get(k).nome, email: chi.get(k).email, volte: n }))
    .sort((a, b) => b.volte - a.volte || confronta((a.nome || a.email).toLowerCase(), (b.nome || b.email).toLowerCase()) || confronta(a.email, b.email))
    .slice(0, 6);

  const uniti = new Map();
  const candidati = [...canali.values(), ...[...riunioni.values()].filter((t) => t.volte >= 2), ...[...oggetti.values()].filter((t) => t.volte >= 2)];
  for (const c of candidati) {
    const k = c.testo.toLowerCase();
    if (GENERICI.has(k)) continue;
    const v = uniti.get(k);
    if (v) v.volte += c.volte;
    else uniti.set(k, { testo: c.testo, volte: c.volte });
  }
  const argomenti = [...uniti.values()]
    .sort((a, b) => b.volte - a.volte || confronta(a.testo.toLowerCase(), b.testo.toLowerCase()) || confronta(a.testo, b.testo))
    .slice(0, 5);

  return { provvisorio: true, persone, argomenti, quante, dal, al };
}

/**
 * Chi è la persona stessa, da quello che dicono le fonti dirette: il nome scelto nella configurazione (se non è «Tu»),
 * il nome e l'email di Slack (dopo la prima lettura), l'utente della posta se è un indirizzo email.
 * @returns {{ nomi: string[], email: string[] }}
 */
export function ioDalleDirette(cartellaDati, config = {}) {
  const tutte = leggiTutte(cartellaDati);
  const nomi = [];
  const email = [];
  const nome = (valore) => {
    const t = riga(valore, 120);
    if (t && !nomi.some((n) => n.toLowerCase() === t.toLowerCase())) nomi.push(t);
  };
  const posta = (valore) => {
    const t = emailDa(valore);
    if (t && !email.includes(t)) email.push(t);
  };
  const persona = riga(config?.persona, 120);
  if (persona && persona.toLowerCase() !== 'tu') nome(persona);
  nome(tutte.slack?.io?.nome);
  posta(tutte.slack?.io?.email);
  posta(tutte.posta?.credenziali?.utente);
  return { nomi, email };
}

/**
 * Le credenziali in chiaro di una fonte collegata, solo per chi gira sul server e le usa subito (oggi: `node jarvis.mjs
 * stile campioni`, lib/stile.mjs). `null` se la fonte non è collegata o se le credenziali salvate non si aprono. Non
 * vanno mai in un testo, in un registro o alla pagina.
 */
export function credenzialiDiretta(cartellaDati, id) {
  controllaId(id);
  const voce = leggiTutte(cartellaDati)[id];
  return voce && !voce.chiusa ? { ...voce.credenziali } : null;
}
