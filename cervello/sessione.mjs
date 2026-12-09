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
import { fileURLToPath } from 'node:url';
import {
  claudeCodeQui, comandoPerEntrare, fraseNonCollegato, fraseNonPartito, loginClaudeCode, segnaProblemaCervello,
  spegnimentoCervelloChiesto, togliProblemaCervello, togliRichiestaSpegnimento,
} from '../lib/accensione.mjs';
import { chiudiAttesaSenzaCervello, ripulisciSegnoRimasto, statoCervello } from '../lib/cervello.mjs';
import { caricaConfig } from '../lib/config.mjs';
import { apriDati } from '../lib/dati.mjs';
import { ErroreJarvis } from '../lib/errori.mjs';
import { scriviJson } from '../lib/file.mjs';
import { leggiErroreCervello, leggiVita, vitaDopo } from '../lib/sveglia.mjs';
import { freniAccesi } from '../lib/permessi.mjs';
import { trovaProgramma } from '../lib/programmi.mjs';
import { eIlProgrammaLanciato } from '../lib/percorsi.mjs';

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
 * - freni spenti (di serie, lib/permessi.mjs): niente di negato, in tutte e due le modalità;
 * - esempio: tutti i connettori negati;
 * - vero: negati per nome gli strumenti che inviano o scrivono nelle fonti (dalla configurazione) e il web.
 *   La lettura dei connettori scelti la lascia passare il gancio, strumento per strumento.
 */
export function impostazioniDiModo(config) {
  if (!freniAccesi(config)) return { permissions: { deny: [] } };
  const nega = config.modo === 'vero' ? [...config.fonti.strumentiNegati, 'WebFetch', 'WebSearch'] : ['mcp__*'];
  return { permissions: { deny: [...new Set(nega)] } };
}

/**
 * Gli argomenti con cui parte Claude Code. In modalità esempio i connettori non si caricano nemmeno.
 * Il nome della sessione è `cervello.nomeSessione`, non il nome mostrato nel pannello: la configurazione
 * garantisce che non cominci per «Jarvis» (vedi lib/config.mjs).
 * Con `cervello.chrome` il cervello usa il Chrome della persona, con le sue sessioni già aperte (Claude in Chrome):
 * solo a freni spenti, perché nel browser si scrive e i freni lasciano passare solo letture e bozze.
 */
export function argomentiSessione(config, fileImpostazioni) {
  const chrome = config.cervello.chrome === true && config.modo === 'vero' && !freniAccesi(config)
    && !config.cervello.argomenti.some((a) => a === '--chrome' || a === '--no-chrome');
  return [
    '/avvio',
    '--name', config.cervello.nomeSessione,
    '--settings', fileImpostazioni,
    ...(config.modo === 'vero' ? [] : ['--strict-mcp-config']),
    ...(chrome ? ['--chrome'] : []),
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
  // il segno rimasto dalla sera prima, con un pid che oggi è di un altro programma, non deve dire «già acceso»
  ripulisciSegnoRimasto(dati);
  const gia = dati.leggiCervello();
  if (statoCervello(dati).acceso) {
    throw new ErroreJarvis(`Il cervello è già acceso (processo ${gia.pid}): ne basta uno.`, { codice: 3 });
  }

  const [nome, ...primi] = config.cervello.comando;
  // l'installazione ufficiale di Claude Code per Windows lo mette in ~/.local/bin, che non sempre è nel PATH
  const programma = trovaProgramma(nome, { ambiente }) ?? (nome === 'claude' ? claudeCodeQui({ ambiente }).programma : null);
  if (!programma) {
    throw new ErroreJarvis(
      `Non trovo «${nome}». Installa Claude Code, oppure scrivi il percorso del suo eseguibile in «cervello.comando» della configurazione.`,
      { codice: 2 },
    );
  }

  // Claude Code non collegato (mai entrati, o login scaduto): partirebbe la sua schermata di login e la pagina vedrebbe
  // il cervello «acceso» senza che prenda ordini. Lo si chiede prima a Claude Code (`claude auth status`, con lo stesso
  // ambiente della sessione: non usa il piano); se dice di no, il motivo va nella cartella dati (la pagina lo mostra
  // subito) e nel terminale, e la sessione non parte. Se non risponde in modo chiaro si parte come prima.
  const suoAmbiente = ambientePulito(ambiente, fileConfig, config.cervello.ambiente);
  const login = await loginClaudeCode({ programma, primi, ambiente: suoAmbiente, cartella: QUI });
  if (login.collegato === false) {
    const terminale = process.platform === 'darwin' ? 'il Terminale' : process.platform === 'win32' ? 'PowerShell' : 'il terminale';
    const testo = `Il cervello non è partito. ${fraseNonCollegato(login, { terminale, comando: comandoPerEntrare(config.cervello.ambiente), dopo: config.installato === true ? 'poi premi di nuovo «Accendi il cervello»' : 'poi riaccendilo' })}`;
    segnaProblemaCervello(config.cartellaDati, { motivo: login.motivo === 'scaduto' ? 'login-scaduto' : 'login', testo });
    throw new ErroreJarvis(testo, { codice: 4 });
  }
  togliProblemaCervello(config.cartellaDati);

  // una richiesta di spegnimento rimasta da prima spegnerebbe subito questa sessione
  togliRichiestaSpegnimento(config.cartellaDati);
  const fileImpostazioni = path.join(config.cartellaDati, 'cervello-impostazioni.json');
  scriviJson(fileImpostazioni, impostazioniDiModo(config));

  // un'attesa rimasta da una sessione di prima terrebbe la serratura: la sessione nuova resterebbe senza sveglia
  await chiudiAttesaSenzaCervello(dati);
  // con quale account parte (la pagina lo mostra finché resta acceso, anche se nel frattempo l'account cambia)
  const account = typeof config.cervello.ambiente?.CLAUDE_CONFIG_DIR === 'string' && config.cervello.ambiente.CLAUDE_CONFIG_DIR.trim()
    ? config.cervello.ambiente.CLAUDE_CONFIG_DIR : null;
  dati.scriviCervello(process.pid, { account });
  // la sessione si riconosce dall'ora di accensione: l'attesa che lancerà la porta con sé (JARVIS_SBK_SESSIONE), così
  // una finestra di Claude rimasta aperta da prima non può prendersi la sveglia di questa
  const suaSessione = dati.leggiCervello()?.dal;
  const pulisci = () => dati.togliCervello(process.pid);
  process.once('exit', pulisci);
  // Ctrl+C va alla sessione, che decide lei cosa farne: qui non si muore prima di aver pulito
  const ignora = () => {};
  process.on('SIGINT', ignora);

  // spento da qui («Spegni il cervello», o il pannello che si spegne): non è un problema da mostrare
  let spentoDaQui = false;
  try {
    const codice = await new Promise((resolve, reject) => {
      const figlio = spawn(programma, [...primi, ...argomentiSessione(config, fileImpostazioni)], {
        cwd: QUI,
        // JARVIS_SBK_FRENI: come erano i freni all'accensione, per il gancio quando non riesce a leggere la configurazione
        env: { ...suoAmbiente, JARVIS_SBK_FRENI: freniAccesi(config) ? 'accesi' : 'spenti', ...(suaSessione ? { JARVIS_SBK_SESSIONE: suaSessione } : {}) },
        stdio,
        windowsHide: false,
      });
      const spegni = () => {
        spentoDaQui = true;
        figlio.kill();
      };
      interrompi?.addEventListener('abort', spegni, { once: true });
      if (interrompi?.aborted) spegni();
      // «Spegni il cervello» dalla pagina dell'assistente installato: una richiesta nella cartella dati
      const guarda = setInterval(() => {
        if (!spegnimentoCervelloChiesto(config.cartellaDati)) return;
        togliRichiestaSpegnimento(config.cartellaDati);
        spegni();
      }, 1500);
      guarda.unref?.();
      figlio.once('error', (errore) => {
        clearInterval(guarda);
        reject(new ErroreJarvis(`Non riesco a lanciare Claude Code: ${errore.code ?? errore.message}.`));
      });
      figlio.once('exit', (codice) => {
        clearInterval(guarda);
        interrompi?.removeEventListener('abort', spegni);
        resolve(codice ?? 1);
      });
    });
    // Claude Code si è chiuso senza aver mai lavorato (il gancio del freno non ha lasciato nessun segno di vita da
    // questa accensione) e nessuno l'ha spento: quasi sempre «No, exit» alla sua prima domanda. Lo si scrive per la
    // pagina (che lo mostra accanto ad «Accendi il cervello», anche fuori dal benvenuto) e nel terminale. Non se, da
    // questa accensione, il gancio degli errori ha scritto un errore dell'API (il limite d'uso, il login): il perché è
    // quello, e la pagina l'ha detto finché era acceso.
    const errore = leggiErroreCervello(dati);
    const conErrore = Boolean(errore) && vitaDopo(errore.quando, suaSessione);
    if (!spentoDaQui && !conErrore && !vitaDopo(leggiVita(dati), suaSessione)) {
      const testo = fraseNonPartito({ installato: config.installato === true });
      segnaProblemaCervello(config.cartellaDati, { motivo: 'non-partito', testo });
      console.error(testo);
    }
    return codice;
  } finally {
    process.off('SIGINT', ignora);
    process.off('exit', pulisci);
    pulisci();
    // l'attesa lanciata in sottofondo dalla sessione può sopravviverle: senza sessione non sveglierebbe nessuno
    try {
      await chiudiAttesaSenzaCervello(dati);
    } catch {
      // si chiude comunque da sola appena vede che la sessione non c'è più
    }
  }
}

if (eIlProgrammaLanciato(import.meta.url)) {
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
