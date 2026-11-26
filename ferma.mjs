#!/usr/bin/env node
// Spegne Jarvis SBK acceso con `node avvia.mjs`, quando non hai sotto mano il terminale per fare Ctrl+C.
// Ferma solo il processo che risponde sulla porta del pannello dicendo di essere Jarvis SBK: mai altri.

import http from 'node:http';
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

try {
  const { config } = caricaConfig({ file: process.env.JARVIS_SBK_CONFIG });
  const chi = await ping(config.porta);
  if (!chi) {
    console.log(`Sulla porta ${config.porta} non risponde nessuno: Jarvis SBK è già spento.`);
  } else if (chi.jarvis !== 'sbk' || !Number.isInteger(chi.pid)) {
    console.log(`Sulla porta ${config.porta} risponde un altro programma: non lo tocco.`);
    process.exitCode = 1;
  } else {
    process.kill(chi.pid);
    console.log(`Jarvis SBK spento (processo ${chi.pid}).`);
  }
} catch (errore) {
  console.error(errore instanceof ErroreJarvis ? errore.message : errore);
  process.exitCode = 1;
}
