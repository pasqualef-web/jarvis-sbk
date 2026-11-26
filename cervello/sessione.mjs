#!/usr/bin/env node
// Accende il cervello: la sessione di Claude Code che prende gli ordini liberi e porta avanti i task.
// Si lancia in un terminale suo, con il pannello già acceso (`node avvia.mjs` in un altro terminale):
//
//   node cervello/sessione.mjs
//
// Cosa fa: segna nei dati che il cervello è acceso, lancia Claude Code in questa cartella (dove stanno le sue
// regole e le sue skill) facendolo partire dalla skill `/avvio`, e quando la sessione finisce toglie il segno.
// Una copia sola alla volta. Il programma da lanciare sta in `cervello.comando` della configurazione.

import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { statoCervello } from '../lib/cervello.mjs';
import { caricaConfig } from '../lib/config.mjs';
import { apriDati } from '../lib/dati.mjs';
import { ErroreJarvis } from '../lib/errori.mjs';
import { trovaProgramma } from '../lib/programmi.mjs';

const QUI = path.dirname(fileURLToPath(import.meta.url));

/**
 * L'ambiente per la sessione: quello della persona, senza le variabili che la farebbero nascere come figlia di
 * un'altra sessione di Claude Code o di un altro programma (identità e ganci sbagliati).
 */
export function ambientePulito(ambiente, fileConfig) {
  const pulito = {};
  for (const [nome, valore] of Object.entries(ambiente)) {
    if (/^(CLAUDECODE|CLAUDE_CODE_.*|CLAUDE_PID|ORCA_.*)$/i.test(nome)) continue;
    pulito[nome] = valore;
  }
  // i comandi lanciati dalla sessione devono leggere la stessa configurazione di chi l'ha accesa
  pulito.JARVIS_SBK_CONFIG = fileConfig;
  return pulito;
}

/**
 * Lancia la sessione e aspetta che finisca.
 * @param {object} cosa
 * @param {object} cosa.config configurazione normalizzata
 * @param {string} cosa.fileConfig il file da cui è stata letta
 * @param {object} [cosa.ambiente]
 * @param {'inherit'|'ignore'} [cosa.stdio] nelle prove non si eredita il terminale
 * @returns {Promise<number>} il codice d'uscita della sessione
 */
export async function sessione({ config, fileConfig, ambiente = process.env, stdio = 'inherit' }) {
  const dati = apriDati(config.cartellaDati);
  const gia = dati.leggiCervello();
  if (statoCervello(dati).acceso) {
    throw new ErroreJarvis(`Il cervello è già acceso (processo ${gia.pid}): ne basta uno.`, { codice: 3 });
  }

  const [nome, ...primi] = config.cervello.comando;
  const programma = trovaProgramma(nome, { ambiente });
  if (!programma) {
    throw new ErroreJarvis(
      `Non trovo «${nome}». Installa Claude Code, oppure scrivi il percorso del suo eseguibile in «cervello.comando» della configurazione.`,
      { codice: 2 },
    );
  }

  dati.scriviCervello(process.pid);
  const pulisci = () => dati.togliCervello(process.pid);
  process.once('exit', pulisci);
  // Ctrl+C va alla sessione, che decide lei cosa farne: qui non si muore prima di aver pulito
  const ignora = () => {};
  process.on('SIGINT', ignora);

  try {
    return await new Promise((resolve, reject) => {
      const figlio = spawn(programma, [...primi, '/avvio', '--name', config.nome, ...config.cervello.argomenti], {
        cwd: QUI,
        env: ambientePulito(ambiente, fileConfig),
        stdio,
        windowsHide: false,
      });
      figlio.once('error', (errore) => reject(new ErroreJarvis(`Non riesco a lanciare Claude Code: ${errore.code ?? errore.message}.`)));
      figlio.once('exit', (codice) => resolve(codice ?? 1));
    });
  } finally {
    process.off('SIGINT', ignora);
    process.off('exit', pulisci);
    pulisci();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    const { config, file } = caricaConfig({ file: process.env.JARVIS_SBK_CONFIG });
    process.exitCode = await sessione({ config, fileConfig: file });
  } catch (errore) {
    console.error(errore instanceof ErroreJarvis ? errore.message : errore);
    process.exitCode = errore instanceof ErroreJarvis ? errore.codice : 1;
  }
}
