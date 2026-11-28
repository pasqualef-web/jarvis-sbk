// DOCKER FINTO, solo per le prove. Non lancia nessun container.
//
// Sta al posto di `docker` quando le prove lanciano la preparazione dei dati di SBK. Annota gli argomenti ricevuti
// in FINTO_DOCKER_REGISTRO (una riga JSON) e risponde secondo FINTO_DOCKER_ESITO:
// - `ok`        stampa la riga JSON che stamperebbe prepara.py dopo un giro riuscito;
// - `fallito`   la riga JSON di un passo di SBK andato male;
// - `spento`    l'errore di Docker Desktop spento;
// - `immagine`  l'errore di un'immagine che non c'è;
// - `muto`      esce con 1 senza dire niente.

import fs from 'node:fs';

const esito = process.env.FINTO_DOCKER_ESITO ?? 'ok';
if (process.env.FINTO_DOCKER_REGISTRO) fs.appendFileSync(process.env.FINTO_DOCKER_REGISTRO, `${JSON.stringify({ argomenti: process.argv.slice(2) })}\n`, 'utf8');

const passo = (nome, codice) => ({ nome, codice, secondi: 1.2 });
if (esito === 'ok') {
  process.stdout.write(`${JSON.stringify({ ok: true, contatti: 3, contattiScartati: 0, interazioni: 4, interazioniScartate: 0, threadVuoti: true, passi: [passo('unione', 0), passo('riconoscimento delle persone', 0), passo('unione con le persone riconosciute', 0)], persone: 3, conIdentificativo: 3, vociDellaMappa: 4 })}\n`);
  process.exit(0);
}
if (esito === 'fallito') {
  process.stdout.write(`${JSON.stringify({ ok: false, contatti: 3, interazioni: 4, passi: [passo('unione', 1)], errore: 'il passo «unione» di SBK è uscito con codice 1: il dettaglio è nel registro di SBK (l3/logs/jarvis-prepara.log)' })}\n`);
  process.exit(1);
}
if (esito === 'spento') {
  process.stderr.write('error during connect: Get "http://%2F%2F.%2Fpipe%2FdockerDesktopLinuxEngine/v1.51/containers/json": open //./pipe/dockerDesktopLinuxEngine: The system cannot find the file specified.\n');
  process.exit(1);
}
if (esito === 'immagine') {
  process.stderr.write("Unable to find image 'jarvis-sbk:0.1' locally\ndocker: Error response from daemon: pull access denied for jarvis-sbk, repository does not exist.\n");
  process.exit(125);
}
process.exit(1);
