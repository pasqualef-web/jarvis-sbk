// Un tunnel finto per le prove di lib/collega/tunnel.mjs. Ascolta su 127.0.0.1:<porta locale> e gira ogni connessione
// a 127.0.0.1:<porta di destinazione> (il Postgres finto di prove/finti/postgres-finto.mjs). Niente rete fuori da
// questo computer, niente AWS.
//   node tunnel-finto.mjs <porta locale> <porta destinazione> <file testimone> [--ritardo <ms>] [--mai] [--fallisci] [--figlio]
// Nel file testimone scrive una riga per ogni partenza («partito <pid>») e per il programma che lancia («figlio <pid>»),
// così la prova sa quante volte è partito e può controllare che alla fine non resti acceso niente.
// --ritardo: apre la porta dopo tanti millisecondi; --mai: non la apre mai; --fallisci: scrive un errore con dentro dei
// segreti INVENTATI e si ferma; --figlio: lancia un secondo programma, come il tunnel di AWS (session-manager-plugin).

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';

const [locale, destinazione, testimone, ...resto] = process.argv.slice(2);
const c = (nome) => resto.includes(nome);
const ritardo = c('--ritardo') ? Number(resto[resto.indexOf('--ritardo') + 1]) : 0;

fs.appendFileSync(testimone, `partito ${process.pid}\n`);
if (c('--figlio')) {
  const figlio = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
  fs.appendFileSync(testimone, `figlio ${figlio.pid}\n`);
}
if (c('--fallisci')) {
  console.log('Starting session with SessionId: prova-0001');
  console.error('An error occurred (ExpiredTokenException) when calling the StartSession operation: token=abcdef0123456789abcdef0123456789 della chiave AKIAABCDEFGHIJKLMNOP scaduto');
  process.exit(255);
}
if (!c('--mai')) {
  setTimeout(() => {
    net.createServer((entrata) => {
      const uscita = net.connect({ host: '127.0.0.1', port: Number(destinazione) });
      entrata.pipe(uscita).pipe(entrata);
      entrata.on('error', () => uscita.destroy());
      uscita.on('error', () => entrata.destroy());
    }).listen(Number(locale), '127.0.0.1', () => console.log(`Port ${locale} opened. Waiting for connections...`));
  }, ritardo);
}
setInterval(() => {}, 1000);
