// L'adattatore: l'unico punto in cui Jarvis parla con SBK. Lancia i comandi di SBK come programma esterno
// (senza shell, con un tempo massimo), ne analizza il testo e restituisce le forme di Jarvis.
//
// Quando arriva SBK vero si cambia `sbk.comando` nella configurazione e, se serve, questo file e analisi.mjs.
// Il resto di Jarvis non sa come è fatto SBK. Jarvis non scrive mai nella cartella dati di SBK.

import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { ErroreSbk } from '../errori.mjs';
import { leggiJson, staDentro } from '../file.mjs';
import { giornoLocale } from '../ore.mjs';
import {
  analizzaBozza,
  analizzaElencoRisposte,
  analizzaGiorno,
  analizzaRaffreddamento,
  analizzaRiassuntoTask,
  analizzaRisposta,
  analizzaScheda,
  normalizzaProfilo,
  normalizzaTask,
  pulisci,
} from './analisi.mjs';
import { argomento } from './argomento.mjs';
import { creaAdattatoreVero } from './vero.mjs';

export { argomento };

/** Lancia il comando di SBK e restituisce codice d'uscita e testi. Non passa mai da una shell. */
function eseguiComando(config, argomenti) {
  const [programma, ...primi] = config.sbk.comando;
  return new Promise((resolve, reject) => {
    execFile(
      programma,
      [...primi, ...argomenti],
      {
        env: { ...process.env, SBK_DATA_DIR: config.sbk.cartellaDati, NO_COLOR: '1', PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8' },
        timeout: config.sbk.tempoMassimoMs,
        maxBuffer: 4 * 1024 * 1024,
        windowsHide: true,
        encoding: 'utf8',
      },
      (errore, stdout, stderr) => {
        if (errore && typeof errore.code !== 'number') {
          if (errore.code === 'ENOENT') {
            reject(new ErroreSbk('Il comando di SBK non si trova: controlla «sbk.comando» nella configurazione.', 'non-raggiungibile'));
          } else if (errore.killed || errore.signal) {
            reject(new ErroreSbk(`SBK non ha risposto entro ${Math.round(config.sbk.tempoMassimoMs / 1000)} secondi.`, 'non-raggiungibile'));
          } else {
            reject(new ErroreSbk('Non riesco a lanciare il comando di SBK.', 'non-raggiungibile', String(errore.code ?? '')));
          }
          return;
        }
        resolve({ codice: errore ? errore.code : 0, stdout: String(stdout ?? ''), stderr: String(stderr ?? '') });
      },
    );
  });
}

function primaRiga(testo) {
  return pulisci(testo).trim().split('\n')[0]?.slice(0, 200) ?? '';
}

/**
 * L'adattatore quando SBK non è collegato (`sbk.tipo: 'nessuno'`, la modalità vero di oggi): stessa forma, ma ogni
 * richiesta risponde che SBK non c'è. Il giorno in cui arriva SBK vero si cambia la configurazione e il resto del
 * sistema torna a usare l'adattatore di sempre.
 */
function adattatoreSpento() {
  const spento = async () => {
    throw new ErroreSbk('SBK non è collegato in questa modalità: schede e brief li prepara il cervello dalle fonti.', 'non-raggiungibile');
  };
  return {
    giorno: spento,
    persona: spento,
    cerca: spento,
    raffreddamento: spento,
    task: spento,
    daRispondere: spento,
    bozza: spento,
    verifica: async () => ({ ok: false, errore: 'SBK non è collegato in questa modalità.' }),
  };
}

/**
 * @param {object} config la configurazione normalizzata (vedi lib/config.mjs)
 * @param {{ esegui?: (argomenti: string[]) => Promise<{codice: number, stdout: string, stderr: string}>, orologio?: () => Date }} [opzioni]
 *   `esegui` serve alle prove per rispondere al posto del comando
 */
export function creaAdattatore(config, { esegui, orologio = () => new Date() } = {}) {
  // SBK incluso nell'assistente installato (lib/sbk/incluso.mjs): la persona lo accende e lo spegne dal pannello, quindi
  // si sceglie a ogni richiesta, guardando la configurazione di adesso
  if (config.sbk.incluso === true) {
    const vero = creaAdattatoreVero(config, { esegui });
    const spento = adattatoreSpento();
    return Object.fromEntries(Object.keys(spento).map((nome) => [nome, (...argomenti) => (config.sbk.tipo === 'comando' ? vero : spento)[nome](...argomenti)]));
  }
  if (config.sbk.tipo === 'nessuno') return adattatoreSpento();
  // SBK vero parla un'altra lingua rispetto al sostituto costruito sulla pagina: ha il suo adattatore
  if (config.sbk.contratto === 'cli') return creaAdattatoreVero(config, { esegui });
  const lancia = esegui ?? ((argomenti) => eseguiComando(config, argomenti));

  /** Lancia un comando e pretende che riesca. `nonTrovato` è la frase per quando SBK dice che non ha niente. */
  async function chiedi(argomenti, nonTrovato) {
    const esito = await lancia(argomenti);
    if (esito.codice !== 0) {
      const detto = primaRiga(esito.stderr) || primaRiga(esito.stdout);
      if (nonTrovato && /no match|not found|no draft|no such/i.test(`${esito.stderr}\n${esito.stdout}`)) {
        throw new ErroreSbk(nonTrovato, 'non-trovato', detto);
      }
      throw new ErroreSbk(`SBK ha dato errore sul comando «${argomenti[0]}»${detto ? `: ${detto}` : '.'}`, 'errore', detto);
    }
    return esito.stdout;
  }

  /** Il brief del giorno (`sbk brief`). */
  async function giorno() {
    const g = analizzaGiorno(await chiedi(['brief']));
    return { ...g, data: g.data ?? giornoLocale(orologio()) };
  }

  /** La storia di una persona da `l3/profiles/<id>.json`, se c'è. Dedotto: vedi docs/CONTRATTO-SBK.md. */
  function storia(id) {
    if (!id || !/^[A-Za-z0-9_-]{1,80}$/.test(id)) return null;
    const file = path.join(config.sbk.cartellaDati, 'l3', 'profiles', `${id}.json`);
    try {
      return normalizzaProfilo(leggiJson(file, null));
    } catch {
      return null;
    }
  }

  /** La scheda di una persona (`sbk lookup`), con la storia se SBK la tiene su disco. */
  async function persona(nome) {
    const chi = argomento(nome, 200);
    const scheda = analizzaScheda(await chiedi(['lookup', chi], `SBK non conosce nessuno che si chiami «${chi}».`));
    return { ...scheda, storia: storia(scheda.id) };
  }

  /** La risposta a una domanda (`sbk search`). */
  async function cerca(domanda) {
    const d = argomento(domanda, 500);
    return { domanda: d, ...analizzaRisposta(await chiedi(['search', d])) };
  }

  /** Le relazioni che si raffreddano (`sbk decay`). */
  async function raffreddamento() {
    return analizzaRaffreddamento(await chiedi(['decay']));
  }

  /** Il file dei task del giorno: quello indicato da SBK se sta nella sua cartella, altrimenti il più recente. */
  function fileDeiTask(indicato) {
    const cartella = path.join(config.sbk.cartellaDati, 'l3', 'tasks');
    if (indicato) {
      const candidato = path.resolve(indicato);
      if (staDentro(cartella, candidato) && /^daily-tasks-\d{4}-\d{2}-\d{2}\.json$/.test(path.basename(candidato)) && fs.existsSync(candidato)) {
        return candidato;
      }
    }
    const diOggi = path.join(cartella, `daily-tasks-${giornoLocale(orologio())}.json`);
    if (fs.existsSync(diOggi)) return diOggi;
    let nomi = [];
    try {
      nomi = fs.readdirSync(cartella).filter((n) => /^daily-tasks-\d{4}-\d{2}-\d{2}\.json$/.test(n)).sort();
    } catch {
      nomi = [];
    }
    return nomi.length ? path.join(cartella, nomi[nomi.length - 1]) : null;
  }

  /** I task del giorno (`sbk tasks`, poi il file che SBK scrive). */
  async function task() {
    const uscita = await chiedi(['tasks']);
    const file = fileDeiTask(analizzaRiassuntoTask(uscita));
    if (!file) throw new ErroreSbk('SBK non ha scritto il file dei task del giorno.', 'formato');
    const json = leggiJson(file, null);
    if (!json) throw new ErroreSbk('Il file dei task di SBK non si legge.', 'formato', path.basename(file));
    return normalizzaTask(json);
  }

  /** Le email che aspettano una risposta (`sbk draft` senza argomenti). */
  async function daRispondere() {
    return analizzaElencoRisposte(await chiedi(['draft']));
  }

  /** La bozza per una persona (`sbk draft "<nome>"`). */
  async function bozza(nome) {
    const chi = argomento(nome, 200);
    return analizzaBozza(await chiedi(['draft', chi], `SBK non ha una bozza per «${chi}».`));
  }

  /** Controlla che il comando risponda. Non dà mai errore: dice se va e, se no, perché. */
  async function verifica() {
    try {
      const esito = await lancia(['--version']);
      return { ok: true, versione: primaRiga(esito.stdout) || primaRiga(esito.stderr) || null };
    } catch (errore) {
      return { ok: false, errore: errore instanceof ErroreSbk ? errore.message : 'SBK non risponde.' };
    }
  }

  return { giorno, persona, cerca, raffreddamento, task, daRispondere, bozza, verifica };
}
