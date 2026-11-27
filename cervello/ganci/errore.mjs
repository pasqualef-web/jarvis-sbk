#!/usr/bin/env node
// Il gancio degli errori. Claude Code lo lancia quando un turno della sessione del cervello finisce per un errore
// dell'API (evento `StopFailure`: limite d'uso, login scaduto, servizio che non risponde…). Riceve sullo stdin, in
// JSON, il tipo di errore, e lo scrive per il pannello in `dati/cervello-errore.json`, così l'avviso «il cervello è
// fermo» può dire perché (lib/sveglia.mjs).
//
// Non decide niente e non ferma niente: se qualcosa va storto esce zitto. Della conversazione non tiene niente oltre
// al tipo d'errore e alla riga del messaggio d'errore (quella che dice quando torna il limite).

import { caricaConfig } from '../../lib/config.mjs';
import { apriDati } from '../../lib/dati.mjs';
import { scriviErroreCervello } from '../../lib/sveglia.mjs';

async function leggiStdin() {
  const pezzi = [];
  for await (const pezzo of process.stdin) pezzi.push(pezzo);
  return Buffer.concat(pezzi).toString('utf8');
}

try {
  const evento = JSON.parse(await leggiStdin());
  const { config } = caricaConfig({ file: process.env.JARVIS_SBK_CONFIG });
  scriviErroreCervello(apriDati(config.cartellaDati), evento);
} catch {
  // niente da fare: l'avviso nel pannello dirà comunque che il cervello è fermo, senza il motivo
}
process.exitCode = 0;
