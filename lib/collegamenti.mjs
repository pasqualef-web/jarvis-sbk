// Le fonti a cui la persona si deve collegare per lavorare, e in che stato sono.
//
// L'elenco non sta nel codice: viene dalla configurazione (`fonti.elenco`), perché ognuno ha le sue. Per ognuna si
// fa un CONTROLLO INNOCUO, cioè una lettura che non cambia niente fuori e che non mostra niente:
// - `comando`  si lancia un comando di sola lettura (per esempio «sono ancora collegato?») e si guarda SOLO se
//              esce con 0: la sua uscita non viene letta, non viene tenuta e non finisce da nessuna parte;
// - `porta`    si guarda se su questo computer qualcuno ascolta su una porta (un tunnel aperto), provando a
//              occuparla noi: verso il servizio dall'altra parte non parte nemmeno un byte;
// - `chiave`   si guarda se in un file di chiavi c'è una riga con quel NOME e un valore non vuoto: il valore non
//              esce da quella funzione, e la chiave non viene provata (non si consumano chiamate);
// - `cartella` si guarda se una cartella c'è su questo computer (senza leggere cosa contiene);
// - `cervello` lo dice l'ultima lettura delle fonti fatta dal cervello;
// - `sbk`      lo dice l'ultimo giro;
// - `fisso`    lo stato è scritto nella configurazione: serve per gli esempi.
//
// Quattro stati: `collegata`, `da-collegare`, `errore`, `in-attesa` (non ancora controllata).

import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { leggiJson, scriviJson } from './file.mjs';
import { leggiStatoFonti } from './fonti.mjs';
import { trovaProgramma } from './programmi.mjs';
import { testoComando } from './terminale.mjs';

export const STATI_COLLEGAMENTO = ['collegata', 'da-collegare', 'errore', 'in-attesa'];
const TEMPO_COMANDO_MS = 15000;
const MASSIMO_FILE_CHIAVI = 1024 * 1024;

function file(dati) {
  return path.join(dati.cartella, 'collegamenti.json');
}

/**
 * Lancia un comando senza shell e guarda SOLO il codice d'uscita. Quello che il comando stampa non viene letto.
 * @param {string[]} comando programma e argomenti
 * @returns {Promise<{ stato: string, dettaglio: string|null }>}
 */
export function provaComando(comando, { tempoMs = TEMPO_COMANDO_MS, ambiente = process.env } = {}) {
  return new Promise((resolve) => {
    const programma = trovaProgramma(comando[0], { ambiente });
    if (!programma) {
      resolve({ stato: 'da-collegare', dettaglio: `Su questo computer non trovo il programma «${path.basename(comando[0])}».` });
      return;
    }
    let finito = false;
    let timer = null;
    const fine = (esito) => {
      if (finito) return;
      finito = true;
      clearTimeout(timer);
      resolve(esito);
    };
    let figlio;
    try {
      // `stdio: 'ignore'`: l'uscita del comando va persa apposta, potrebbe contenere nomi di account o pezzi di chiavi
      figlio = spawn(programma, comando.slice(1), { stdio: 'ignore', windowsHide: true, env: ambiente });
    } catch {
      fine({ stato: 'errore', dettaglio: 'Il controllo non è partito.' });
      return;
    }
    timer = setTimeout(() => {
      figlio.kill();
      fine({ stato: 'errore', dettaglio: `Il controllo non ha risposto in ${Math.round(tempoMs / 1000)} secondi.` });
    }, tempoMs);
    figlio.on('error', () => fine({ stato: 'errore', dettaglio: 'Il controllo non è partito.' }));
    figlio.on('exit', (codice) =>
      fine(codice === 0 ? { stato: 'collegata', dettaglio: null } : { stato: 'da-collegare', dettaglio: 'Il controllo non è passato: collegamento assente o scaduto, oppure la rete non risponde.' }),
    );
  });
}

/** Prova a mettersi in ascolto su una porta di questo computer: se è occupata, qualcuno la sta già usando. */
function occupata(porta, indirizzo) {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.unref();
    server.once('error', (errore) => resolve(errore.code === 'EADDRINUSE' ? 'occupata' : 'non-so'));
    server.once('listening', () => server.close(() => resolve('libera')));
    server.listen({ port: porta, host: indirizzo, exclusive: true });
  });
}

/**
 * Guarda se su questo computer qualcuno ascolta su una porta (per esempio un tunnel verso un database).
 * Non si collega a niente: prova solo a occupare la porta, e se ci riesce la lascia subito.
 */
export async function provaPorta(porta, { prova = occupata } = {}) {
  const esiti = await Promise.all([prova(porta, '127.0.0.1'), prova(porta, '::1')]);
  if (esiti.includes('occupata')) return { stato: 'collegata', dettaglio: null };
  if (esiti.includes('libera')) return { stato: 'da-collegare', dettaglio: `Sulla porta ${porta} di questo computer non ascolta nessuno.` };
  return { stato: 'errore', dettaglio: `Non riesco a controllare la porta ${porta}.` };
}

/**
 * Guarda se in un file di chiavi c'è una riga `NOME=valore` con un valore non vuoto. Il valore non viene
 * restituito, e nemmeno la sua lunghezza: solo sì o no. La chiave non viene provata.
 */
export function provaChiave(fileChiavi, variabile) {
  let testo;
  try {
    const dove = fs.statSync(fileChiavi);
    if (!dove.isFile() || dove.size > MASSIMO_FILE_CHIAVI) return { stato: 'errore', dettaglio: 'Il file delle chiavi non è leggibile.' };
    testo = fs.readFileSync(fileChiavi, 'utf8');
  } catch (errore) {
    return errore.code === 'ENOENT'
      ? { stato: 'da-collegare', dettaglio: 'Non trovo il file delle chiavi.' }
      : { stato: 'errore', dettaglio: 'Il file delle chiavi non è leggibile.' };
  }
  // il nome è già stato controllato dalla configurazione: solo lettere, numeri e trattino basso
  const riga = new RegExp(`^[ \\t]*(?:export[ \\t]+)?${variabile}[ \\t]*=[ \\t]*(.*)$`, 'm').exec(testo);
  const piena = Boolean(riga) && riga[1].trim().replace(/^(['"])(.*)\1$/, '$2').trim().length > 0;
  return piena
    ? { stato: 'collegata', dettaglio: 'Chiave presente (non provata).' }
    : { stato: 'da-collegare', dettaglio: `Nel file delle chiavi manca «${variabile}».` };
}

/** Guarda se una cartella c'è su questo computer. Non legge niente di quello che contiene. */
export function provaCartella(cartella) {
  try {
    return fs.statSync(cartella).isDirectory()
      ? { stato: 'collegata', dettaglio: null }
      : { stato: 'errore', dettaglio: 'Al suo posto c\'è un file, non una cartella.' };
  } catch (errore) {
    return errore.code === 'ENOENT'
      ? { stato: 'da-collegare', dettaglio: 'La cartella non c\'è su questo computer.' }
      : { stato: 'errore', dettaglio: 'La cartella non è leggibile.' };
  }
}

/** I tipi di fonte che si controllano da qui, lanciando qualcosa o guardando il computer. */
const DA_CONTROLLARE = ['comando', 'porta', 'chiave', 'cartella'];

/** Il controllo di una fonte, con i controlli veri o con quelli delle prove. */
async function esitoDi(fonte, prove = {}) {
  if (fonte.tipo === 'comando') return (prove.comando ?? provaComando)(fonte.comando);
  if (fonte.tipo === 'porta') return (prove.porta ?? provaPorta)(fonte.porta);
  if (fonte.tipo === 'chiave') return (prove.chiave ?? provaChiave)(fonte.file, fonte.variabile);
  return (prove.cartella ?? provaCartella)(fonte.cartella);
}

/** La voce da salvare per un esito. L'ultima volta che è risultata collegata resta scritta anche quando poi cade. */
function voceDi(esito, ora, vecchia) {
  const stato = STATI_COLLEGAMENTO.includes(esito?.stato) ? esito.stato : 'errore';
  return {
    stato,
    dettaglio: typeof esito?.dettaglio === 'string' ? esito.dettaglio.slice(0, 200) : null,
    quando: ora,
    letta: stato === 'collegata' ? ora : vecchia?.letta ?? null,
  };
}

/**
 * Rifà ADESSO il controllo di una sola fonte (il pulsante «Verifica adesso»), anche fuori orario e anche se è
 * fresco, e ne salva l'esito accanto agli altri.
 * @returns {Promise<{ stato: string, dettaglio: string|null }>}
 */
export async function verificaFonte({ dati, fonte, adesso = new Date(), prove = {} }) {
  if (!DA_CONTROLLARE.includes(fonte.tipo)) throw new Error(`la fonte «${fonte.id}» non si controlla da qui`);
  const esito = await esitoDi(fonte, prove);
  const salvato = leggiJson(file(dati), null);
  const voci = salvato && typeof salvato.voci === 'object' && salvato.voci ? { ...salvato.voci } : {};
  const voce = voceDi(esito, adesso.toISOString(), voci[fonte.id]);
  voci[fonte.id] = voce;
  scriviJson(file(dati), { controllato: salvato?.controllato ?? null, voci });
  return { stato: voce.stato, dettaglio: voce.dettaglio };
}

/**
 * Fa i controlli che vanno fatti e ne salva l'esito. I comandi costano (un processo, a volte la rete): si
 * rifanno al massimo ogni `fonti.minuti` minuti e, se `leggeri` è vero, non si rifanno proprio. Porte, chiavi e
 * cartelle si guardano ogni volta.
 * @param {object} cosa
 * @param {object} cosa.config
 * @param {object} cosa.dati
 * @param {Date} [cosa.adesso]
 * @param {boolean} [cosa.leggeri] salta i comandi già controllati almeno una volta (fuori dall'orario di lavoro)
 * @param {object} [cosa.prove] al posto dei controlli veri, per le prove
 * @returns {Promise<{ controllate: number }>}
 */
export async function controllaCollegamenti({ config, dati, adesso = new Date(), leggeri = false, prove = {} }) {
  const prima = leggiJson(file(dati), null);
  const vecchie = prima && typeof prima.voci === 'object' && prima.voci ? prima.voci : {};
  const ora = adesso.toISOString();
  const voci = {};
  let controllate = 0;

  await Promise.all(
    config.fonti.elenco.map(async (fonte) => {
      // cervello, sbk e fisso non hanno niente da lanciare: si leggono al momento
      if (!DA_CONTROLLARE.includes(fonte.tipo)) return;
      const vecchia = vecchie[fonte.id];
      if (fonte.tipo === 'comando') {
        const fresca = vecchia && adesso.getTime() - new Date(vecchia.quando).getTime() < config.fonti.minuti * 60000;
        if (vecchia && (fresca || leggeri)) {
          voci[fonte.id] = vecchia;
          return;
        }
      }
      const esito = await esitoDi(fonte, prove);
      controllate += 1;
      voci[fonte.id] = voceDi(esito, ora, vecchia);
    }),
  );
  // Mentre i controlli giravano la persona può aver premuto «Verifica adesso»: quel controllo è più nuovo di questo
  // giro e resta (se no la scheda tornerebbe allo stato di prima fino al giro dopo).
  const intanto = leggiJson(file(dati), null);
  const nuove = intanto && typeof intanto.voci === 'object' && intanto.voci ? intanto.voci : {};
  for (const [id, voce] of Object.entries(voci)) {
    const altra = nuove[id];
    if (altra && typeof altra.quando === 'string' && new Date(altra.quando).getTime() > new Date(voce.quando).getTime()) voci[id] = altra;
  }
  scriviJson(file(dati), { controllato: ora, voci });
  return { controllate };
}

function daCervello(fonte, lettura) {
  if (!lettura) return { stato: 'in-attesa', letta: null, dettaglio: 'Non ancora letta: la legge il cervello alla prima lettura delle fonti.' };
  const cercata = fonte.voce.toLowerCase();
  const voce = lettura.voci.find((v) => typeof v.nome === 'string' && v.nome.toLowerCase() === cercata);
  if (!voce) return { stato: 'in-attesa', letta: null, dettaglio: 'Nell\'ultima lettura il cervello non ne ha detto niente.' };
  if (voce.esito === 'ok') return { stato: 'collegata', letta: lettura.aggiornato, dettaglio: null };
  return { stato: voce.esito === 'manca' ? 'da-collegare' : 'errore', letta: null, dettaglio: voce.dettaglio ?? null };
}

function daSbk(config, stato) {
  if (config.sbk.tipo !== 'comando') return { stato: 'da-collegare', letta: null, dettaglio: 'SBK non è collegato a questo pannello.' };
  if (!stato.giro?.fine) return { stato: 'in-attesa', letta: null, dettaglio: 'Lo dice il primo giro.' };
  if (stato.sbk?.ok === false) return { stato: 'errore', letta: null, dettaglio: typeof stato.sbk.errore === 'string' ? stato.sbk.errore.slice(0, 200) : null };
  return { stato: 'collegata', letta: stato.giro.fine, dettaglio: config.sbk.finto ? 'È il sostituto di prova, non SBK vero.' : null };
}

const VERIFICA = {
  comando: (f) => `Si lancia «${testoComando(f.comando)}» e si guarda solo se riesce: la sua uscita non si legge.`,
  porta: (f) => `Si guarda se su questo computer qualcuno ascolta sulla porta ${f.porta}: verso il servizio non parte niente.`,
  chiave: (f) => `Si guarda solo se nel file delle chiavi c'è «${f.variabile}» con un valore: la chiave non si legge e non si prova.`,
  cartella: () => 'Si guarda solo se la cartella c\'è: quello che contiene non si legge.',
  cervello: () => 'Lo dice il cervello quando rilegge le fonti: «Verifica adesso» gli chiede di rileggerle.',
  sbk: () => 'Lo dice il giro: «Verifica adesso» ne fa partire uno.',
  fisso: () => 'È una fonte di esempio: lo stato è scritto nella configurazione.',
};

/** I passi di base per collegarsi, per tipo. Valgono per chiunque: niente nomi, account o indirizzi di qualcuno. */
function passiDiBase(fonte) {
  const verifica = 'Torna qui e premi «Verifica adesso».';
  const come = fonte.come ? [fonte.come] : [];
  switch (fonte.tipo) {
    case 'comando':
      return fonte.avvia
        ? [
          `Premi «Avvia il collegamento»: si apre una finestra con «${testoComando(fonte.avvia)}».`,
          'Finisci il login dove te lo chiede, di solito nel browser, con il tuo account. Password e codici li scrivi solo tu: il pannello non li vede.',
          verifica,
        ]
        : [...(come.length ? come : ['Collegati da un terminale con il login del programma.']), verifica];
    case 'porta':
      return fonte.avvia
        ? [`Premi «Avvia il collegamento»: si apre una finestra con «${testoComando(fonte.avvia)}». Lasciala aperta finché lavori.`, verifica]
        : [...(come.length ? come : [`Apri il collegamento che ascolta sulla porta ${fonte.porta} di questo computer.`]), verifica];
    case 'chiave':
      return [
        fonte.pagina ? 'Crea la chiave sul sito del servizio: «Apri la pagina» ti porta lì.' : 'Crea la chiave sul sito del servizio.',
        `Scrivila tu nel file ${fonte.file}, su una riga «${fonte.variabile}=…». Il pannello guarda solo che ci sia: non la legge e non la prova.`,
        verifica,
      ];
    case 'cartella':
      return [...(come.length ? come : [`Controlla che su questo computer ci sia la cartella ${fonte.cartella}.`]), verifica];
    case 'cervello':
      return [
        'Nel terminale del cervello scrivi /mcp e scegli il connettore di questa fonte.',
        'Accedi con il tuo account, nel browser. Se il connettore non c\'è, aggiungilo nelle impostazioni dei connettori del tuo account Claude.',
        'Torna qui e premi «Verifica adesso»: il cervello rilegge le fonti.',
      ];
    case 'sbk':
      return [...(come.length ? come : ['Collega SBK come spiega il README, alla voce «sbk.comando».']), 'Poi premi «Verifica adesso»: parte un giro.'];
    default:
      return [];
  }
}

/** Quello che serve alla pagina per la scheda guidata di una fonte. */
function guidaDi(fonte) {
  return {
    tipo: fonte.tipo,
    serve: fonte.serve ?? null,
    passi: fonte.passi?.length ? fonte.passi : passiDiBase(fonte),
    avvia: fonte.avvia ? testoComando(fonte.avvia) : null,
    pagina: fonte.pagina ?? null,
    verifica: VERIFICA[fonte.tipo]?.(fonte) ?? null,
  };
}

/**
 * Lo stato di tutte le fonti dell'elenco, pronto per il pannello, con la guida per collegarle. Non lancia niente:
 * unisce i controlli salvati con quello che si sa già (l'ultima lettura del cervello, l'ultimo giro).
 * @returns {{ controllato: string|null, voci: object[] } | null} `null` se nella configurazione non c'è un elenco
 */
export function leggiCollegamenti({ config, dati, stato = dati.leggiStato() }) {
  if (config.fonti.elenco.length === 0) return null;
  const salvato = leggiJson(file(dati), null);
  const salvate = salvato && typeof salvato.voci === 'object' && salvato.voci ? salvato.voci : {};
  const lettura = leggiStatoFonti(dati);
  const voci = config.fonti.elenco.map((fonte) => {
    let esito;
    if (fonte.tipo === 'cervello') esito = daCervello(fonte, lettura);
    else if (fonte.tipo === 'sbk') esito = daSbk(config, stato);
    else if (fonte.tipo === 'fisso') esito = { stato: fonte.stato, letta: null, dettaglio: null };
    else {
      const v = salvate[fonte.id];
      esito = v && STATI_COLLEGAMENTO.includes(v.stato)
        ? { stato: v.stato, letta: v.letta ?? null, dettaglio: v.dettaglio ?? null }
        : { stato: 'in-attesa', letta: null, dettaglio: 'Non ancora controllata.' };
    }
    return { id: fonte.id, nome: fonte.nome, stato: esito.stato, letta: esito.letta, dettaglio: esito.dettaglio, come: fonte.come, ...guidaDi(fonte) };
  });
  return { controllato: salvato?.controllato ?? null, voci };
}
