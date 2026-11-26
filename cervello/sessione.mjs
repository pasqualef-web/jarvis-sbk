#!/usr/bin/env node
// Accende il cervello: la sessione di Claude Code che prende gli ordini liberi e, in modalità vero, legge le fonti.
//
//   node cervello/sessione.mjs           modalità esempio, con il pannello già acceso in un altro terminale
//   node cervello/sessione.mjs --vero    modalità vero (di solito la accende `node avvia.mjs --vero`, tutto insieme)
//
// Cosa fa: segna nei dati che il cervello è acceso, lancia Claude Code in questa cartella (dove stanno le sue
// regole, le sue procedure e il gancio del freno) facendolo partire dalla procedura `/avvio`, e quando la sessione
// finisce toglie il segno. Una copia sola alla volta. Il programma sta in `cervello.comando` della configurazione.

import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { statoCervello } from '../lib/cervello.mjs';
import { caricaConfig } from '../lib/config.mjs';
import { apriDati } from '../lib/dati.mjs';
import { ErroreJarvis } from '../lib/errori.mjs';
import { scriviJson } from '../lib/file.mjs';
import { trovaProgramma } from '../lib/programmi.mjs';

const QUI = path.dirname(fileURLToPath(import.meta.url));

/**
 * L'ambiente per la sessione del cervello.
 *
 * Parte da quello del terminale, ma senza NESSUNA variabile che comincia per `CLAUDE_` o `ANTHROPIC_` (più
 * `CLAUDECODE` e quelle di Orca): sono quelle che dicono a Claude Code con quale account e in quale cartella di
 * configurazione lavorare, o che la farebbero nascere come figlia di un'altra sessione. Così l'account non si
 * eredita mai dal terminale da cui parte. Poi si aggiungono quelle scritte in `cervello.ambiente` della
 * configurazione, che vanno solo a questo processo, e la configurazione di Jarvis SBK.
 *
 * @param {object} ambiente l'ambiente del terminale
 * @param {string} fileConfig il file di configurazione di Jarvis SBK
 * @param {object} [suoAmbiente] `cervello.ambiente` della configurazione
 */
export function ambientePulito(ambiente, fileConfig, suoAmbiente = {}) {
  const pulito = {};
  for (const [nome, valore] of Object.entries(ambiente)) {
    if (/^(CLAUDECODE$|CLAUDE_|ANTHROPIC_|ORCA_)/i.test(nome)) continue;
    pulito[nome] = valore;
  }
  // su Windows i nomi delle variabili non distinguono maiuscole e minuscole: una scritta qui deve sostituire
  // quella del terminale anche se è scritta in un altro modo
  for (const [nome, valore] of Object.entries(suoAmbiente)) {
    for (const esistente of Object.keys(pulito)) {
      if (esistente.toLowerCase() === nome.toLowerCase()) delete pulito[esistente];
    }
    pulito[nome] = valore;
  }
  // i comandi lanciati dalla sessione e il gancio devono leggere la stessa configurazione di chi l'ha accesa
  pulito.JARVIS_SBK_CONFIG = fileConfig;
  return pulito;
}

/**
 * I permessi che dipendono dalla modalità. Si sommano a quelli fissi di `.claude/settings.json`, e una negazione
 * vince sempre: quello che è negato qui non lo riapre nessuno, nemmeno il gancio.
 * - esempio: tutti i connettori negati;
 * - vero: negati per nome gli strumenti che inviano o scrivono nelle fonti (dalla configurazione) e il web.
 *   La lettura dei connettori scelti la lascia passare il gancio, strumento per strumento.
 */
export function impostazioniDiModo(config) {
  const nega = config.modo === 'vero' ? [...config.fonti.strumentiNegati, 'WebFetch', 'WebSearch'] : ['mcp__*'];
  return { permissions: { deny: [...new Set(nega)] } };
}

/**
 * Gli argomenti con cui parte Claude Code. In modalità esempio i connettori non si caricano nemmeno.
 * Il nome della sessione è `cervello.nomeSessione`, non il nome mostrato nel pannello: la configurazione
 * garantisce che non cominci per «Jarvis» (vedi lib/config.mjs).
 */
export function argomentiSessione(config, fileImpostazioni) {
  return [
    '/avvio',
    '--name', config.cervello.nomeSessione,
    '--settings', fileImpostazioni,
    ...(config.modo === 'vero' ? [] : ['--strict-mcp-config']),
    ...config.cervello.argomenti,
  ];
}

/**
 * Lancia la sessione e aspetta che finisca.
 * @param {object} cosa
 * @param {object} cosa.config configurazione normalizzata
 * @param {string} cosa.fileConfig il file da cui è stata letta
 * @param {object} [cosa.ambiente]
 * @param {'inherit'|'ignore'} [cosa.stdio] nelle prove non si eredita il terminale
 * @param {AbortSignal} [cosa.interrompi] per spegnere la sessione da fuori (lo usa `ferma.mjs` attraverso `avvia.mjs`)
 * @returns {Promise<number>} il codice d'uscita della sessione
 */
export async function sessione({ config, fileConfig, ambiente = process.env, stdio = 'inherit', interrompi }) {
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

  const fileImpostazioni = path.join(config.cartellaDati, 'cervello-impostazioni.json');
  scriviJson(fileImpostazioni, impostazioniDiModo(config));

  dati.scriviCervello(process.pid);
  const pulisci = () => dati.togliCervello(process.pid);
  process.once('exit', pulisci);
  // Ctrl+C va alla sessione, che decide lei cosa farne: qui non si muore prima di aver pulito
  const ignora = () => {};
  process.on('SIGINT', ignora);

  try {
    return await new Promise((resolve, reject) => {
      const figlio = spawn(programma, [...primi, ...argomentiSessione(config, fileImpostazioni)], {
        cwd: QUI,
        env: ambientePulito(ambiente, fileConfig, config.cervello.ambiente),
        stdio,
        windowsHide: false,
      });
      const spegni = () => figlio.kill();
      interrompi?.addEventListener('abort', spegni, { once: true });
      if (interrompi?.aborted) spegni();
      figlio.once('error', (errore) => reject(new ErroreJarvis(`Non riesco a lanciare Claude Code: ${errore.code ?? errore.message}.`)));
      figlio.once('exit', (codice) => {
        interrompi?.removeEventListener('abort', spegni);
        resolve(codice ?? 1);
      });
    });
  } finally {
    process.off('SIGINT', ignora);
    process.off('exit', pulisci);
    pulisci();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    const argomenti = process.argv.slice(2);
    if (argomenti.some((a) => a !== '--vero')) throw new ErroreJarvis('Uso: node cervello/sessione.mjs [--vero]', { codice: 2 });
    const { config, file } = caricaConfig({ file: process.env.JARVIS_SBK_CONFIG, vero: argomenti.includes('--vero') });
    process.exitCode = await sessione({ config, fileConfig: file });
  } catch (errore) {
    console.error(errore instanceof ErroreJarvis ? errore.message : errore);
    process.exitCode = errore instanceof ErroreJarvis ? errore.codice : 1;
  }
}
