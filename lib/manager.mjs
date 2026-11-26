// La fonte dei task del task manager. È un adattatore con tre forme:
// - `file`:    un file JSON (l'esempio del progetto);
// - `fonti`:   i task che il cervello ha letto dal task manager vero e passato con `jarvis.mjs fonte task`;
// - `nessuno`: niente task manager.
// Il resto del codice non sa da dove arrivano: riceve sempre la stessa forma.

import { STATI_TASK as STATI } from './config.mjs';
import { ErroreJarvis } from './errori.mjs';
import { leggiJson } from './file.mjs';
import { leggiTaskFonti, statoDelTask } from './fonti.mjs';
import { eGiorno } from './ore.mjs';

function riga(valore, massimo) {
  const t = String(valore ?? '').replace(/\s+/g, ' ').trim();
  return t.length > massimo ? `${t.slice(0, massimo - 1)}…` : t;
}

/**
 * I task del task manager, già in forma sicura.
 * @param {object} config
 * @param {object} [dati] lo strato dati: serve solo per la forma `fonti`
 * @returns {{ codice: string, titolo: string, stato: string, scopo: string, metodo: string, scadenza: string|null,
 *   persona: string|null, link?: string|null, statoFonte?: string|null, fase?: string|null, pr?: number[] }[]}
 */
export function leggiTaskManager(config, dati) {
  if (config.taskManager.tipo === 'nessuno') return [];
  if (config.taskManager.tipo === 'fonti') {
    // lo stato si ritraduce anche qui, a ogni lettura: così una traduzione cambiata nella configurazione vale
    // subito, senza aspettare che il cervello rilegga il task manager
    return (dati ? leggiTaskFonti(dati) : []).map((t) => {
      const stato = statoDelTask(t, config.fonti.statiTask);
      return { ...t, stato, mossa: stato === 'aspetta te' ? t.mossa ?? null : null };
    });
  }
  const json = leggiJson(config.taskManager.file, null);
  if (!json || !Array.isArray(json.task)) {
    throw new ErroreJarvis('Non riesco a leggere i task del task manager: controlla «taskManager.file» nella configurazione.');
  }
  const task = [];
  for (const t of json.task.slice(0, 200)) {
    if (!t || typeof t !== 'object' || typeof t.codice !== 'string' || !/^[A-Za-z0-9_.-]{1,40}$/.test(t.codice)) continue;
    if (typeof t.titolo !== 'string' || !t.titolo.trim()) continue;
    task.push({
      codice: t.codice,
      titolo: riga(t.titolo, 200),
      stato: STATI.includes(t.stato) ? t.stato : 'da fare',
      scopo: riga(t.scopo, 400),
      metodo: riga(t.metodo, 400),
      scadenza: eGiorno(t.scadenza) ? t.scadenza : null,
      persona: typeof t.persona === 'string' && t.persona.trim() ? riga(t.persona, 120) : null,
    });
  }
  return task;
}
