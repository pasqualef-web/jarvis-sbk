// CLAUDE FINTO, solo per le prove. Non è Claude Code e non parla con nessun modello.
//
// Sta al posto dell'eseguibile vero quando le prove lanciano `cervello/sessione.mjs`, così nessuna prova avvia
// una sessione vera. Fa tre cose, comandate da variabili d'ambiente:
// - CLAUDE_FINTO_REGISTRO: scrive in quel file (una riga JSON) gli argomenti, la cartella e l'ambiente ricevuti;
// - CLAUDE_FINTO_COPIONE=ordini: recita la parte del cervello usando SOLO i comandi veri (`node ../jarvis.mjs …`),
//   come dicono le skill: aspetta un ordine, lo prende, risponde, lo chiude. Un ordine solo, poi esce;
// - CLAUDE_FINTO_MS e CLAUDE_FINTO_CODICE: quanto restare acceso e con che codice uscire.

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const ambiente = process.env;

if (ambiente.CLAUDE_FINTO_REGISTRO) {
  const riga = {
    argomenti: process.argv.slice(2),
    cartella: process.cwd(),
    ambiente: Object.fromEntries(Object.entries(ambiente).filter(([nome]) => /^(CLAUDE|ORCA|JARVIS)/i.test(nome) && !/^CLAUDE_FINTO/.test(nome))),
  };
  fs.appendFileSync(ambiente.CLAUDE_FINTO_REGISTRO, `${JSON.stringify(riga)}\n`, 'utf8');
}

/** Lancia un comando di Jarvis come farebbe la sessione: dalla cartella del cervello, `node ../jarvis.mjs …`. */
function jarvis(...argomenti) {
  return execFileSync(process.execPath, [path.join('..', 'jarvis.mjs'), ...argomenti], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

if (ambiente.CLAUDE_FINTO_COPIONE === 'ordini') {
  const sveglia = jarvis('attendi');
  const id = sveglia.match(/^ORDINI NUOVI: ([a-z0-9]+)/)?.[1];
  if (!id) throw new Error(`il copione si aspettava un ordine, l'attesa ha detto: ${sveglia}`);
  const elenco = jarvis('ordini');
  const testo = elenco.match(/«(.*)»/s)?.[1] ?? '';
  jarvis('ordine', id, 'preso', '--risposta', 'Ricevuto: ci penso io.');
  jarvis('ordine', id, 'risposta', 'Sto leggendo cosa mi hai chiesto.');
  jarvis('ordine', id, 'fatto', '--esito', `Fatto (cervello finto): ho letto «${testo}».`);
}

const ms = Number(ambiente.CLAUDE_FINTO_MS ?? 0);
setTimeout(() => process.exit(Number(ambiente.CLAUDE_FINTO_CODICE ?? 0)), ms);
