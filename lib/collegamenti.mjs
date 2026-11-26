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

/**
 * Fa i controlli che vanno fatti e ne salva l'esito. I comandi costano (un processo, a volte la rete): si
 * rifanno al massimo ogni `fonti.minuti` minuti e, se `leggeri` è vero, non si rifanno proprio. Porte e chiavi
 * si guardano ogni volta.
 * @param {object} cosa
 * @param {object} cosa.config
 * @param {object} cosa.dati
 * @param {Date} [cosa.adesso]
 * @param {boolean} [cosa.leggeri] salta i comandi già controllati almeno una volta (fuori dall'orario di lavoro)
 * @param {object} [cosa.prove] al posto dei controlli veri, per le prove
 * @returns {Promise<{ controllate: number }>}
 */
export async function controllaCollegamenti({ config, dati, adesso = new Date(), leggeri = false, prove = {} }) {
  const comando = prove.comando ?? provaComando;
  const porta = prove.porta ?? provaPorta;
  const chiave = prove.chiave ?? provaChiave;
  const prima = leggiJson(file(dati), null);
  const vecchie = prima && typeof prima.voci === 'object' && prima.voci ? prima.voci : {};
  const ora = adesso.toISOString();
  const voci = {};
  let controllate = 0;

  await Promise.all(
    config.fonti.elenco.map(async (fonte) => {
      const vecchia = vecchie[fonte.id];
      let esito = null;
      if (fonte.tipo === 'comando') {
        const fresca = vecchia && adesso.getTime() - new Date(vecchia.quando).getTime() < config.fonti.minuti * 60000;
        if (vecchia && (fresca || leggeri)) {
          voci[fonte.id] = vecchia;
          return;
        }
        esito = await comando(fonte.comando);
      } else if (fonte.tipo === 'porta') {
        esito = await porta(fonte.porta);
      } else if (fonte.tipo === 'chiave') {
        esito = chiave(fonte.file, fonte.variabile);
      } else {
        return; // cervello, sbk e fisso non hanno niente da lanciare: si leggono al momento
      }
      controllate += 1;
      const stato = STATI_COLLEGAMENTO.includes(esito?.stato) ? esito.stato : 'errore';
      voci[fonte.id] = {
        stato,
        dettaglio: typeof esito?.dettaglio === 'string' ? esito.dettaglio.slice(0, 200) : null,
        quando: ora,
        // l'ultima volta che è risultata collegata resta scritta anche quando poi cade
        letta: stato === 'collegata' ? ora : vecchia?.letta ?? null,
      };
    }),
  );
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

/**
 * Lo stato di tutte le fonti dell'elenco, pronto per il pannello. Non lancia niente: unisce i controlli salvati
 * con quello che si sa già (l'ultima lettura del cervello, l'ultimo giro).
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
    return { id: fonte.id, nome: fonte.nome, stato: esito.stato, letta: esito.letta, dettaglio: esito.dettaglio, come: fonte.come };
  });
  return { controllato: salvato?.controllato ?? null, voci };
}
