#!/usr/bin/env node
// Fa usare all'Assistente AI installato il Claude Code della sessione che lo lancia (lib/account-claude.mjs).
//
//   "<app>/Contents/MacOS/AssistenteAI" --usa-questo-claude   sul Mac (l'app lancia questo script con il suo Node)
//   node usa-questo-claude.mjs [--casa <cartella dell'assistente>]
//
// Risponde in una riga: quale account, fatto o perché no. Esce con 0 se è fatto, con 1 se no.

import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { OPZIONE, usaQuestoClaude } from './lib/account-claude.mjs';

/** La cartella dell'assistente: `--casa <cartella>`, oppure JARVIS_SBK_CASA (la mette l'app per Mac). */
export function casaDagliArgomenti(argomenti, ambiente = process.env) {
  const i = argomenti.indexOf('--casa');
  if (i >= 0) return argomenti[i + 1] ?? '';
  return typeof ambiente.JARVIS_SBK_CASA === 'string' ? ambiente.JARVIS_SBK_CASA : '';
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const argomenti = process.argv.slice(2).filter((a) => a !== OPZIONE);
  const sconosciuti = argomenti.filter((a, i) => a !== '--casa' && argomenti[i - 1] !== '--casa');
  if (sconosciuti.length) {
    console.log(`Non fatto: opzione sconosciuta ${sconosciuti[0].slice(0, 40)}. Uso: node usa-questo-claude.mjs [--casa <cartella dell'assistente>]`);
    process.exitCode = 2;
  } else {
    try {
      const esito = await usaQuestoClaude({ casa: casaDagliArgomenti(argomenti) });
      console.log(esito.frase);
      process.exitCode = esito.ok ? 0 : 1;
    } catch {
      console.log('Non fatto: qualcosa non è andato, riprova fra un momento.');
      process.exitCode = 1;
    }
  }
}
