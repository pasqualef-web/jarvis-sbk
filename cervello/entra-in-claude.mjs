#!/usr/bin/env node
// «Entra adesso» (il benvenuto e Personalizza, nell'assistente installato): Claude Code nella finestra del Terminale,
// con lo stesso account e lo stesso ambiente con cui partirà il cervello (`cervello.ambiente` della configurazione,
// come cervello/sessione.mjs), per entrare con il proprio account. Lo apre il pannello (lib/terminale.mjs); quando la
// persona è entrata la pagina se ne accorge da sola (`claude auth status`). Non accende il cervello e non usa le sue
// regole: parte dalla cartella della persona, senza freno e senza gancio, perché serve solo a entrare.

import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { caricaConfig } from '../lib/config.mjs';
import { claudeCodeQui } from '../lib/accensione.mjs';
import { ErroreJarvis } from '../lib/errori.mjs';
import { trovaProgramma } from '../lib/programmi.mjs';
import { ambientePulito } from './sessione.mjs';

/** Il programma e l'ambiente con cui entrare: quelli del cervello. */
export function comeEntrare(config, fileConfig, ambiente = process.env) {
  const suo = ambientePulito(ambiente, fileConfig, config.cervello.ambiente);
  const [nome, ...primi] = config.cervello.comando;
  const programma = trovaProgramma(nome, { ambiente: suo }) ?? (nome === 'claude' ? claudeCodeQui({ ambiente: suo }).programma : null);
  if (!programma) throw new ErroreJarvis(`Non trovo «${nome}»: installa Claude Code, poi riprova.`, { codice: 2 });
  return { programma, primi, ambiente: suo };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    const { config, file } = caricaConfig({ file: process.env.JARVIS_SBK_CONFIG });
    const { programma, primi, ambiente } = comeEntrare(config, file);
    console.log('Entra con il tuo account Claude (se non te lo chiede, scrivi /login). Poi chiudi pure questa finestra: l\'assistente se ne accorge da solo.\n');
    const figlio = spawn(programma, primi, { cwd: os.homedir(), env: ambiente, stdio: 'inherit' });
    figlio.once('error', (e) => {
      console.error(`Non riesco a lanciare Claude Code: ${e.code ?? e.message}.`);
      process.exitCode = 1;
    });
    figlio.once('exit', (codice) => {
      process.exitCode = codice ?? 0;
    });
  } catch (errore) {
    console.error(errore instanceof ErroreJarvis ? errore.message : errore);
    process.exitCode = 1;
  }
}
