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
 * Dice se il cervello è acceso.
 * @returns {{ acceso: boolean, dal: string|null }}
 */
export function statoCervello(dati) {
  const segno = dati.leggiCervello();
  if (segno && processoVivo(segno.pid)) return { acceso: true, dal: segno.dal };
  return { acceso: false, dal: null };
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

/** Chiede alla serratura chi è in attesa. Restituisce `{ pid, dal }` oppure `null` se non c'è nessuno. */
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
        fine(Number.isInteger(chi?.pid) ? { pid: chi.pid, dal: chi.dal ?? null } : null);
      } catch {
        fine(null);
      }
    });
    presa.on('error', () => fine(null));
  });
}

/**
 * Aspetta un ordine per il cervello. Finisce con:
 * - `{ esito: 'ordini', ordini: [id…] }` appena ce n'è almeno uno;
 * - `{ esito: 'nessuno' }` allo scadere del tempo massimo;
 * - `{ esito: 'occupata', chi }` se c'è già un'altra attesa viva sugli stessi dati (ne basta una).
 *
 * @param {object} cosa
 * @param {object} cosa.dati
 * @param {number} [cosa.massimoMs] quanto aspettare al massimo (di base 12 ore)
 * @param {number} [cosa.controlloMs] ogni quanto ricontrollare la cartella degli ordini, oltre agli avvisi del sistema
 */
export async function attendi({ dati, massimoMs = 12 * 3600 * 1000, controlloMs = 2000 }) {
  const subito = dati.ordiniPerCervello();
  if (subito.length) return { esito: 'ordini', ordini: subito.map((o) => o.id) };

  const nome = nomeSerratura(dati.cartella);
  const chi = await attesaViva(dati.cartella);
  if (chi) return { esito: 'occupata', chi };
  // fuori da Windows un socket rimasto da un processo caduto va tolto a mano: nessuno ci risponde più
  if (process.platform !== 'win32') fs.rmSync(nome, { force: true });

  const io = { pid: process.pid, dal: new Date().toISOString() };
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
    const controlla = () => {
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
