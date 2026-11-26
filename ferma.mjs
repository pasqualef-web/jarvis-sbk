#!/usr/bin/env node
// Spegne Jarvis SBK acceso con `node avvia.mjs` (oppure, con `--vero`, quello acceso con `node avvia.mjs --vero`):
// pannello, giro e, se c'è, la sessione del cervello.
//
// Chiede lo spegnimento lasciando un file nella cartella dei dati: il processo acceso lo vede, chiude la sessione
// del cervello, spegne il pannello ed esce. Se entro 15 secondi non succede, ferma il processo che risponde sulla
// porta del pannello dicendo di essere Jarvis SBK. Mai altri processi, mai un'altra porta.

import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { caricaConfig } from './lib/config.mjs';
import { ErroreJarvis } from './lib/errori.mjs';

function ping(porta) {
  return new Promise((resolve) => {
    const richiesta = http.get({ host: '127.0.0.1', port: porta, path: '/api/ping', timeout: 3000 }, (risposta) => {
      let testo = '';
      risposta.on('data', (pezzo) => {
        testo += pezzo;
      });
      risposta.on('end', () => {
        try {
          resolve(JSON.parse(testo));
        } catch {
          resolve(null);
        }
      });
    });
    richiesta.on('timeout', () => richiesta.destroy());
    richiesta.on('error', () => resolve(null));
  });
}

const pausa = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

try {
  const argomenti = process.argv.slice(2);
  if (argomenti.some((a) => a !== '--vero')) throw new ErroreJarvis('Uso: node ferma.mjs [--vero]', { codice: 2 });
  const { config } = caricaConfig({ file: process.env.JARVIS_SBK_CONFIG, vero: argomenti.includes('--vero') });
  const chi = await ping(config.porta);
  if (!chi) {
    console.log(`Sulla porta ${config.porta} non risponde nessuno: Jarvis SBK è già spento.`);
  } else if (chi.jarvis !== 'sbk' || !Number.isInteger(chi.pid)) {
    console.log(`Sulla porta ${config.porta} risponde un altro programma: non lo tocco.`);
    process.exitCode = 1;
  } else {
    const richiesta = path.join(config.cartellaDati, 'ferma.richiesta');
    fs.mkdirSync(config.cartellaDati, { recursive: true });
    fs.writeFileSync(richiesta, `${new Date().toISOString()}\n`, 'utf8');
    let spento = false;
    for (let i = 0; i < 30 && !spento; i += 1) {
      await pausa(500);
      spento = !(await ping(config.porta));
    }
    if (spento) {
      console.log('Jarvis SBK spento.');
    } else {
      // una versione che non guarda la richiesta, oppure bloccata: si ferma il processo del pannello
      fs.rmSync(richiesta, { force: true });
      process.kill(chi.pid);
      console.log(`Jarvis SBK spento (processo ${chi.pid} fermato). Se c'era una sessione del cervello aperta, chiudila a mano.`);
    }
  }
} catch (errore) {
  console.error(errore instanceof ErroreJarvis ? errore.message : errore);
  process.exitCode = errore instanceof ErroreJarvis ? errore.codice : 1;
}
