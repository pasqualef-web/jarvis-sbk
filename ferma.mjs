#!/usr/bin/env node
// Spegne Jarvis SBK acceso con `node avvia.mjs` (oppure, con `--vero`, quello acceso con `node avvia.mjs --vero`):
// pannello, giro e, se c'è, la sessione del cervello.
//
// Chiede lo spegnimento lasciando un file nella cartella dei dati: il processo acceso lo vede, chiude la sessione
// del cervello, spegne il pannello ed esce. Se entro 15 secondi non succede, ferma il processo del pannello (il pid
// che il pannello ha scritto nella cartella dei dati). Solo se sulla porta risponde proprio il pannello di questa
// cartella: lo dimostra rispondendo a una sfida con il segreto della cartella (dati/.token), che non viaggia mai.
// Mai altri processi, mai un'altra porta.

import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { caricaConfig } from './lib/config.mjs';
import { ErroreJarvis } from './lib/errori.mjs';

/** La prova che il pannello dà per una sfida: HMAC-SHA256 con il suo segreto (pannello/server.mjs, `provaPing`). */
function provaAttesa(segreto, sfida) {
  return crypto.createHmac('sha256', segreto).update(`assistente-ping:${sfida}`).digest('hex');
}

/**
 * Vero se a rispondere è il pannello di questa cartella: la prova torna con il segreto. Un pannello di una versione di
 * prima, che non conosce la sfida, si riconosce come prima dal suo `jarvis` e dal `pid`.
 */
function eLui(chi, segreto, sfida) {
  if (!chi || chi.jarvis !== 'sbk') return false;
  if (typeof chi.prova !== 'string') return chi.prova === undefined && Number.isInteger(chi.pid);
  if (!segreto) return false;
  const attesa = Buffer.from(provaAttesa(segreto, sfida));
  const data = Buffer.from(chi.prova);
  return attesa.length === data.length && crypto.timingSafeEqual(attesa, data);
}

function leggiSegreto(cartellaDati) {
  try {
    const t = fs.readFileSync(path.join(cartellaDati, '.token'), 'utf8').trim();
    return /^[0-9a-f]{64}$/.test(t) ? t : null;
  } catch {
    return null;
  }
}

function pidDelPannello(cartellaDati, chi) {
  if (Number.isInteger(chi?.pid)) return chi.pid; // un pannello di una versione di prima lo diceva nel ping
  try {
    const pid = Number(fs.readFileSync(path.join(cartellaDati, 'pannello.pid'), 'utf8').trim());
    return Number.isInteger(pid) && pid > 0 ? pid : null;
  } catch {
    return null;
  }
}

function ping(porta, sfida) {
  return new Promise((resolve) => {
    const richiesta = http.get({ host: '127.0.0.1', port: porta, path: `/api/ping?sfida=${sfida}`, timeout: 3000 }, (risposta) => {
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
  const sfida = () => crypto.randomBytes(24).toString('hex');
  const segreto = leggiSegreto(config.cartellaDati);
  const prima = sfida();
  const chi = await ping(config.porta, prima);
  if (!chi) {
    console.log(`Sulla porta ${config.porta} non risponde nessuno: Jarvis SBK è già spento.`);
  } else if (!eLui(chi, segreto, prima)) {
    console.log(`Sulla porta ${config.porta} risponde un altro programma: non lo tocco.`);
    process.exitCode = 1;
  } else {
    const richiesta = path.join(config.cartellaDati, 'ferma.richiesta');
    fs.mkdirSync(config.cartellaDati, { recursive: true });
    fs.writeFileSync(richiesta, `${new Date().toISOString()}\n`, 'utf8');
    let spento = false;
    for (let i = 0; i < 30 && !spento; i += 1) {
      await pausa(500);
      const s = sfida();
      spento = !eLui(await ping(config.porta, s), segreto, s);
    }
    const pid = spento ? null : pidDelPannello(config.cartellaDati, chi);
    if (spento) {
      console.log('Jarvis SBK spento.');
    } else if (pid) {
      // una versione che non guarda la richiesta, oppure bloccata: si ferma il processo del pannello
      fs.rmSync(richiesta, { force: true });
      process.kill(pid);
      console.log(`Jarvis SBK spento (processo ${pid} fermato). Se c'era una sessione del cervello aperta, chiudila a mano.`);
    } else {
      fs.rmSync(richiesta, { force: true });
      console.log('Jarvis SBK non si è spento e non so quale processo fermare: chiudilo dalla Gestione attività (node.exe).');
      process.exitCode = 1;
    }
  }
} catch (errore) {
  console.error(errore instanceof ErroreJarvis ? errore.message : errore);
  process.exitCode = errore instanceof ErroreJarvis ? errore.codice : 1;
}
