// La fonte dei task del task manager. È un adattatore: oggi legge un file JSON (l'esempio del progetto),
// domani il task manager vero dietro la stessa funzione. Niente nomi di strumenti nel resto del codice.

import { ErroreJarvis } from './errori.mjs';
import { leggiJson } from './file.mjs';
import { eGiorno } from './ore.mjs';

const STATI = ['da fare', 'in corso', 'fatto'];

function riga(valore, massimo) {
  const t = String(valore ?? '').replace(/\s+/g, ' ').trim();
  return t.length > massimo ? `${t.slice(0, massimo - 1)}…` : t;
}

/**
 * I task del task manager, già in forma sicura.
 * @returns {{ codice: string, titolo: string, stato: string, scopo: string, metodo: string, scadenza: string|null, persona: string|null }[]}
 */
export function leggiTaskManager(config) {
  if (config.taskManager.tipo === 'nessuno') return [];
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
