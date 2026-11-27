// Il cervello è la sessione di Claude Code che prende gli ordini liberi e porta avanti i task.
// Qui stanno le due cose che servono al resto del sistema per parlarci senza rete:
//
// - sapere se è acceso: `cervello/sessione.mjs` scrive `dati/cervello.json` con il suo pid quando parte e lo
//   toglie quando la sessione finisce; se il processo muore senza pulire, il pid non risponde più;
// - svegliarlo: dentro la sessione gira in sottofondo `jarvis.mjs attendi`, che finisce appena arriva un ordine
//   per il cervello. Quando finisce, la sessione si sveglia e lo esegue. Costa zero finché non c'è niente.

import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { leggiRighe } from './file.mjs';
import { stessoProcesso } from './sistema.mjs';

/** Vero se un processo con quel pid esiste (anche se è di un altro utente). */
export function processoVivo(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (errore) {
    return errore.code === 'EPERM';
  }
}

/**
 * Dice se il cervello è acceso. Guarda solo se il pid del segno è vivo: è la domanda che si fa spesso, e deve costare
 * poco. Che quel pid sia ancora il processo che ha scritto il segno lo controlla `ripulisciSegnoRimasto`, quando il
 * pannello o la sessione si accendono.
 * @returns {{ acceso: boolean, dal: string|null }}
 */
export function statoCervello(dati) {
  const segno = dati.leggiCervello();
  if (segno && processoVivo(segno.pid)) return { acceso: true, dal: segno.dal };
  return { acceso: false, dal: null };
}

/**
 * Toglie il segno del cervello rimasto da un processo che non c'è più, quando il suo numero oggi è di un altro
 * programma: succede dopo lo spegnimento della notte (il segno non si toglie, e la mattina quel pid può essere di
 * chiunque). Senza, il cervello resterebbe «già acceso» e gli ordini andrebbero a una sessione che non esiste.
 * Chiede al sistema quando è nato il processo con quel numero: costa un processo (mezzo secondo su Windows), per questo
 * si fa solo all'accensione. Un segno di una versione di prima, senza l'ora di nascita, non si tocca; se il sistema non
 * risponde, nemmeno.
 * @returns {boolean} vero se il segno era rimasto ed è stato tolto
 */
export function ripulisciSegnoRimasto(dati, { stesso = stessoProcesso } = {}) {
  const segno = dati.leggiCervello();
  if (!segno || segno.pid === process.pid || !processoVivo(segno.pid)) return false;
  if (stesso(segno.pid, segno.nato) !== false) return false;
  dati.togliCervello(segno.pid);
  return true;
}

/**
 * Vero se in QUESTA sessione del cervello il gancio del freno ha dimostrato di essere attivo: cioè se, da quando
 * il cervello è acceso, il gancio ha negato e annotato la prova che la procedura di avvio gli fa fare.
 * Serve perché nessuno può controllare da fuori che Claude Code stia davvero chiamando il gancio: lo dimostra lui.
 */
export function frenoVerificato(dati) {
  const stato = statoCervello(dati);
  if (!stato.acceso) return false;
  const dal = new Date(stato.dal).getTime();
  return leggiRighe(path.join(dati.cartella, 'freno.jsonl')).some((r) => r.prova === true && new Date(r.quando).getTime() >= dal);
}

/**
 * Il nome della serratura dell'attesa: una pipe con nome su Windows, un socket altrove. Chi la tiene è l'attesa
 * viva; il sistema la libera da solo se il processo muore, così non resta mai un file che blocca.
 */
export function nomeSerratura(cartellaDati) {
  const impronta = crypto.createHash('sha1').update(path.resolve(cartellaDati).toLowerCase()).digest('hex').slice(0, 16);
  return process.platform === 'win32' ? `\\\\.\\pipe\\jarvis-sbk-attesa-${impronta}` : path.join(os.tmpdir(), `jarvis-sbk-attesa-${impronta}.sock`);
}

/**
 * Chiede alla serratura chi è in attesa. Restituisce `{ pid, dal, sessione }` oppure `null` se non c'è nessuno.
 * `sessione` è l'ora di accensione della sessione del cervello per cui aspetta (`null` se aspetta fuori da una
 * sessione, o se è un'attesa di una versione di prima, che non lo diceva).
 */
export function attesaViva(cartellaDati, ms = 1000) {
  return new Promise((resolve) => {
    const presa = net.connect(nomeSerratura(cartellaDati));
    let testo = '';
    const fine = (valore) => {
      clearTimeout(scadenza);
      presa.destroy();
      resolve(valore);
    };
    const scadenza = setTimeout(() => fine(null), ms);
    presa.setEncoding('utf8');
    presa.on('data', (pezzo) => {
      testo += pezzo;
    });
    presa.on('end', () => {
      try {
        const chi = JSON.parse(testo);
        fine(Number.isInteger(chi?.pid) && chi.pid > 0 ? { pid: chi.pid, dal: chi.dal ?? null, sessione: chi.sessione ?? null } : null);
      } catch {
        fine(null);
      }
    });
    presa.on('error', () => fine(null));
  });
}

/** La sessione del cervello accesa adesso: la sua ora di accensione, oppure `null` se non ce n'è una viva. */
function sessioneAccesa(dati) {
  const stato = statoCervello(dati);
  return stato.acceso ? stato.dal : null;
}

/**
 * Vero se un'attesa è rimasta da una sessione del cervello che non c'è più: è legata a un'altra sessione, oppure (se
 * è di una versione di prima, che non lo diceva) è partita prima che la sessione di adesso si accendesse.
 */
export function attesaRimasta(chi, sessione) {
  if (!chi || !sessione) return false;
  if (chi.sessione) return chi.sessione !== sessione;
  const partita = chi.dal ? new Date(chi.dal).getTime() : NaN;
  return Number.isFinite(partita) && partita < new Date(sessione).getTime();
}

/**
 * Chiude un'attesa rimasta: ferma il processo che tiene la serratura e aspetta che la serratura sia libera.
 * Il processo è per forza un'attesa di Jarvis SBK su questi dati: è lui che risponde sulla serratura.
 * @returns {Promise<boolean>} vero se adesso la serratura è libera
 */
export async function chiudiAttesa(cartellaDati, chi, { ms = 5000 } = {}) {
  if (!chi || !Number.isInteger(chi.pid) || chi.pid <= 0 || chi.pid === process.pid) return false;
  try {
    process.kill(chi.pid);
  } catch {
    // già finita da sola
  }
  const scadenza = Date.now() + ms;
  while (Date.now() < scadenza) {
    if (!(await attesaViva(cartellaDati, 500))) return true;
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  return false;
}

/**
 * Chiude l'attesa rimasta accesa quando il cervello è spento: nessuna sessione la aspetta più. La usano la sessione
 * quando parte e il pannello quando si accende o si spegne. Se il cervello è acceso non tocca niente.
 * @returns {Promise<number|null>} il pid dell'attesa chiusa, oppure `null`
 */
export async function chiudiAttesaSenzaCervello(dati) {
  if (statoCervello(dati).acceso) return null;
  const chi = await attesaViva(dati.cartella);
  if (!chi) return null;
  return (await chiudiAttesa(dati.cartella, chi)) ? chi.pid : null;
}

/**
 * Aspetta un ordine per il cervello. Finisce con:
 * - `{ esito: 'ordini', ordini: [id…] }` appena ce n'è almeno uno;
 * - `{ esito: 'nessuno' }` allo scadere del tempo massimo;
 * - `{ esito: 'occupata', chi }` se c'è già un'altra attesa viva sugli stessi dati per la stessa sessione (ne basta una);
 * - `{ esito: 'superata' }` se la sessione del cervello per cui aspetta non è (o non è più) quella accesa: l'attesa
 *   non parte, o si chiude da sola e libera la serratura, così la sessione accesa può avere la sua;
 * - `{ esito: 'rimasta', chi }` se un'attesa di una sessione che non c'è più tiene la serratura e non si riesce a
 *   chiudere: senza sveglia gli ordini restano fermi, lo deve sapere la persona.
 *
 * Un'attesa rimasta da una sessione che non c'è più (anche di una versione di prima) non blocca: la si chiude e si
 * prende la serratura.
 *
 * @param {object} cosa
 * @param {object} cosa.dati
 * @param {string} [cosa.sessione] la sessione per cui si aspetta: la passa il lanciatore della sessione nell'ambiente
 *   (`JARVIS_SBK_SESSIONE`). Senza, vale la sessione accesa adesso (se c'è).
 * @param {number} [cosa.massimoMs] quanto aspettare al massimo (di base 12 ore)
 * @param {number} [cosa.controlloMs] ogni quanto ricontrollare la cartella degli ordini, oltre agli avvisi del sistema
 */
export async function attendi({ dati, sessione: suaSessione, massimoMs = 12 * 3600 * 1000, controlloMs = 2000 }) {
  // Una sessione che non è più quella accesa (per esempio una finestra di Claude rimasta aperta dopo che il pannello
  // è stato fermato) non aspetta e non prende ordini: se no si porterebbe via la sveglia della sessione nuova.
  const accesa = sessioneAccesa(dati);
  if (suaSessione && suaSessione !== accesa) return { esito: 'superata' };

  const subito = dati.ordiniPerCervello();
  if (subito.length) return { esito: 'ordini', ordini: subito.map((o) => o.id) };

  const nome = nomeSerratura(dati.cartella);
  // la sessione del cervello per cui si aspetta (se si aspetta dentro una sessione)
  const sessione = suaSessione || accesa;
  let chi = await attesaViva(dati.cartella);
  if (chi && attesaRimasta(chi, sessione)) {
    if (!(await chiudiAttesa(dati.cartella, chi))) return { esito: 'rimasta', chi };
    chi = await attesaViva(dati.cartella);
  }
  if (chi) return { esito: 'occupata', chi };
  // fuori da Windows un socket rimasto da un processo caduto va tolto a mano: nessuno ci risponde più
  if (process.platform !== 'win32') fs.rmSync(nome, { force: true });

  const io = { pid: process.pid, dal: new Date().toISOString(), sessione };
  const serratura = net.createServer((presa) => {
    presa.on('error', () => {});
    presa.end(`${JSON.stringify(io)}\n`);
  });
  try {
    await new Promise((resolve, reject) => {
      serratura.once('error', reject);
      serratura.listen(nome, resolve);
    });
  } catch (errore) {
    // un'altra attesa è partita nello stesso istante: vale quella
    if (errore.code === 'EADDRINUSE') return { esito: 'occupata', chi: await attesaViva(dati.cartella) };
    throw errore;
  }

  return new Promise((resolve) => {
    let finito = false;
    let guardia = null;
    const chiudi = (valore) => {
      if (finito) return;
      finito = true;
      clearInterval(giro);
      clearTimeout(scadenza);
      try {
        guardia?.close();
      } catch {
        // già chiusa
      }
      serratura.close(() => resolve(valore));
    };
    let diverse = 0;
    const controlla = () => {
      // la sessione per cui si aspettava non c'è più (o ne è partita un'altra): nessuno leggerebbe la sveglia.
      // Si aspetta di vederlo due volte di fila, perché un file letto nell'istante in cui viene riscritto non basta.
      if (sessione) {
        let adesso;
        try {
          adesso = sessioneAccesa(dati);
        } catch {
          adesso = sessione; // file occupato per un attimo: non conta, si riguarda al prossimo controllo
        }
        diverse = adesso === sessione ? 0 : diverse + 1;
        if (diverse >= 2) {
          chiudi({ esito: 'superata' });
          return;
        }
      }
      let ordini = [];
      try {
        ordini = dati.ordiniPerCervello();
      } catch {
        return; // cartella occupata per un attimo: si riprova
      }
      if (ordini.length) chiudi({ esito: 'ordini', ordini: ordini.map((o) => o.id) });
    };
    const giro = setInterval(controlla, controlloMs);
    const scadenza = setTimeout(() => chiudi({ esito: 'nessuno' }), massimoMs);
    try {
      guardia = fs.watch(dati.cartellaOrdini, () => setTimeout(controlla, 100));
      guardia.on('error', () => {});
    } catch {
      // senza avvisi del sistema resta il controllo periodico
    }
    controlla();
  });
}
