// Prepara i dati di SBK vero nel container Linux `jarvis-sbk` (vedi sbk-contenitore/), oppure senza Docker: su Windows
// sul PC, con lo strato di compatibilità (`sbk.contenitore.motore: "windows"`, vedi lib/sbk/nativo.mjs), e sul Mac con il
// Python dell'app nel recinto del Mac (`sbk.contenitore.motore: "mac"`, vedi lib/sbk/mac.mjs: è quello dell'assistente
// installato, lib/sbk/incluso.mjs).
//
// Perché un container: su Windows i passi di SBK che costruiscono i dati si fermano alla seconda scrittura di un
// file. In Linux no. Le letture (`lookup` e gli altri) restano sul PC, sulla stessa cartella dati.
//
// Come parte il container, sempre così (lo controllano le prove):
// - `--network none`: senza rete, niente può uscire dal computer;
// - `--read-only` con `/tmp` in memoria: può scrivere solo nella cartella dati di SBK;
// - `--rm`: si cancella da solo quando finisce; niente volumi Docker, solo cartelle di Windows;
// - il codice di SBK, i file d'ingresso di Jarvis e lo script `prepara.py` li vede in sola lettura;
// - nessuna variabile d'ambiente oltre alle due che dicono a SBK dove sono i dati e la sua configurazione.
// Dal container torna una riga JSON con soli numeri ed esiti.
//
// Dentro, dopo unione e riconoscimento delle persone, girano anche gli stadi gratuiti della catena di SBK (
// conoscenza e grafo): niente modelli, niente rete. L'elenco chiuso è `GRATUITI` in sbk-contenitore/prepara.py.

import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { RADICE } from '../config.mjs';
import { ErroreJarvis } from '../errori.mjs';
import { aggiornaIngresso, cartellaIngresso } from './ingresso.mjs';
import { lanciaNativo } from './nativo.mjs';
import { lanciaMac, percheMac } from './mac.mjs';
import { fraseChiSei, scriviConfigSbk } from './chisei.mjs';

const SCRIPT = path.join(RADICE, 'sbk-contenitore');
// l'immagine di base (sbk-contenitore/Dockerfile.grafo: la 0.1 più networkx e scipy) e quella di riserva
const IMMAGINE_DI_BASE = 'jarvis-sbk:0.2';
const IMMAGINE_DI_RISERVA = 'jarvis-sbk:0.1';
const IMMAGINE_MANCANTE = /unable to find image|no such image|pull access denied/i;
const TEMPO_MASSIMO_MS = 45 * 60 * 1000;

function montaggio(sorgente, destinazione, solaLettura) {
  return `type=bind,source=${sorgente},target=${destinazione}${solaLettura ? ',readonly' : ''}`;
}

/**
 * Gli argomenti di `docker` per un giro di preparazione. Funzione pura: le prove la guardano riga per riga.
 * @param {object} config configurazione normalizzata, con `sbk.contenitore`
 */
export function argomentiDocker(config) {
  const c = config.sbk.contenitore;
  return [
    ...c.docker.slice(1),
    'run', '--rm', '--name', c.nome,
    '--network', 'none',
    '--read-only', '--tmpfs', '/tmp:rw,size=256m',
    '--security-opt', 'no-new-privileges',
    '--cap-drop', 'ALL',
    '--mount', montaggio(c.repo, '/sbk', true),
    '--mount', montaggio(cartellaIngresso(config), '/ingresso', true),
    '--mount', montaggio(config.sbk.cartellaDati, '/dati', false),
    '--mount', montaggio(SCRIPT, '/jarvis', true),
    '-e', 'SBK_DATA_ROOT=/dati',
    '-e', 'SBK_CONFIG=/dati/sbk.config.json',
    // l'immagine è solo quella costruita qui: Docker non prova mai a scaricarla da internet
    '--pull', 'never',
    c.immagine,
    'python', '/jarvis/prepara.py',
  ];
}

function lanciaDocker(config) {
  const [programma] = config.sbk.contenitore.docker;
  return new Promise((resolve) => {
    execFile(programma, argomentiDocker(config), { timeout: TEMPO_MASSIMO_MS, maxBuffer: 1024 * 1024, windowsHide: true, encoding: 'utf8' }, (errore, stdout, stderr) => {
      resolve({ codice: errore ? (typeof errore.code === 'number' ? errore.code : -1) : 0, stdout: String(stdout ?? ''), stderr: String(stderr ?? ''), avvio: errore && typeof errore.code !== 'number' ? String(errore.code ?? errore.signal ?? '') : null, scaduto: Boolean(errore?.killed) });
    });
  });
}

/** Perché Docker non è partito, in una riga che si può mostrare (mai l'uscita intera: potrebbe contenere dati). */
function perche(esito, immagine, nome, motore = 'docker') {
  if (motore === 'windows') {
    if (esito.scaduto) return `La preparazione di SBK ha superato i ${TEMPO_MASSIMO_MS / 60000} minuti: l'ho fermata, con i passi che aveva acceso.`;
    if (esito.avvio === 'ENOENT') return 'Il Python di SBK non si trova: controlla «sbk.contenitore.python».';
    if (esito.avvio) return 'Il Python di SBK non è partito.';
    if (/ModuleNotFoundError/.test(esito.stderr)) return 'Nel Python di SBK manca un pacchetto: «sbk.contenitore.python» deve essere quello dell\'ambiente di SBK.';
    return null;
  }
  if (esito.scaduto) return `La preparazione di SBK ha superato i ${TEMPO_MASSIMO_MS / 60000} minuti e l'ho lasciata: il container «${nome}» potrebbe essere ancora acceso (lo vedi con «docker ps»).`;
  if (esito.avvio === 'ENOENT') return 'Docker non si trova su questo computer: controlla «sbk.contenitore.docker».';
  if (esito.avvio) return 'Docker non è partito in tempo.';
  if (/cannot connect to the docker daemon|error during connect|docker desktop is not running|pipe.*docker_engine/i.test(esito.stderr)) return 'Docker non risponde: accendi Docker Desktop e riprova.';
  if (IMMAGINE_MANCANTE.test(esito.stderr)) {
    return immagine === 'jarvis-sbk:0.2'
      ? "L'immagine «jarvis-sbk:0.2» non c'è: dalla cartella del progetto, «docker build -t jarvis-sbk:0.1 sbk-contenitore» e poi «docker build -t jarvis-sbk:0.2 -f sbk-contenitore/Dockerfile.grafo sbk-contenitore»."
      : `L'immagine «${immagine}» non c'è: costruiscila con «docker build -t ${immagine} sbk-contenitore» dalla cartella del progetto.`;
  }
  if (/is already in use by container|conflict.*container name/i.test(esito.stderr)) return 'Un altro giro di preparazione di SBK è già in corso.';
  return null;
}

/**
 * Un giro di preparazione: aggiorna i file d'ingresso dai dati di Jarvis, poi lancia il container.
 * @param {{ config: object, dati: object, adesso?: Date, lancia?: (config: object) => Promise<object> }} cosa
 *   `lancia` serve alle prove: al posto di Docker
 * @returns {Promise<object>} quello che dice `prepara.py`, più `ingresso` (cosa è stato dato a SBK)
 */
export async function preparaSbk({ config, dati, adesso = new Date(), lancia }) {
  if (config.sbk.tipo !== 'comando' || config.sbk.contratto !== 'cli' || !config.sbk.contenitore) {
    throw new ErroreJarvis('Per preparare i dati di SBK vero servono «sbk.tipo: comando», «sbk.contratto: cli» e «sbk.contenitore» nella configurazione.', { codice: 2 });
  }
  if (!fs.existsSync(path.join(config.sbk.contenitore.repo, 'tools', 'sbk_cli.py'))) {
    throw new ErroreJarvis('In «sbk.contenitore.repo» non c\'è il codice di SBK.', { codice: 2 });
  }
  // SBK incluso nell'assistente installato: chi sei lo sa l'assistente (lib/sbk/chisei.mjs). Se non lo sa ancora, si
  // aspetta (`rimanda`): la preparazione di ogni giorno non lo conta come un giro non riuscito
  if (config.sbk.incluso) {
    const chi = scriviConfigSbk(config);
    if (!chi.ok) return { ok: false, rimanda: true, chiSei: chi.mancano, errore: fraseChiSei(chi.mancano), ingresso: null };
  }
  const configSbk = path.join(config.sbk.cartellaDati, 'sbk.config.json');
  if (!fs.existsSync(configSbk)) {
    throw new ErroreJarvis(`Manca la configurazione di SBK (${configSbk}): ci vanno almeno «owner» e «own_emails».`, { codice: 2 });
  }
  const ingresso = aggiornaIngresso({ config, dati, adesso });
  if (ingresso.contatti === 0 && ingresso.interazioni === 0 && !ingresso.posta && !ingresso.calendario) {
    return { ok: false, rimanda: true, errore: 'Nei dati di Jarvis non c\'è ancora niente da dare a SBK: servono riunioni, messaggi o schede lette dalle fonti.', ingresso };
  }
  const motore = config.sbk.contenitore.motore ?? 'docker';
  const lanciaQui = lancia ?? (motore === 'windows' ? lanciaNativo : motore === 'mac' ? lanciaMac : lanciaDocker);
  let esito = await lanciaQui(config);
  let detto = dettoDa(esito);
  if (detto) return { ...detto, ingresso };
  // l'immagine di base (la 0.2, con il grafo) non c'è e la configurazione non ne sceglie una: si ripiega sulla 0.1,
  // senza la rete, e lo si dice. Con un'immagine scelta apposta, invece, ci si ferma
  const c = config.sbk.contenitore;
  if (motore === 'docker' && !c.immagineScelta && c.immagine === IMMAGINE_DI_BASE && IMMAGINE_MANCANTE.test(esito.stderr)) {
    const conLaRiserva = { ...config, sbk: { ...config.sbk, contenitore: { ...c, immagine: IMMAGINE_DI_RISERVA } } };
    esito = await lanciaQui(conLaRiserva);
    detto = dettoDa(esito);
    if (detto) return { ...detto, ingresso, immagineDiRiserva: IMMAGINE_DI_RISERVA };
  }
  const motivo = motore === 'mac' ? percheMac(esito) : perche(esito, c.immagine, c.nome, motore);
  const chi = motore === 'windows' ? 'La preparazione di SBK sul PC' : motore === 'mac' ? 'La preparazione di SBK sul Mac' : 'Il container di SBK';
  return { ok: false, errore: motivo ?? `${chi} è uscit${motore === 'docker' ? 'o' : 'a'} con codice ${esito.codice} senza dire com'è andata.`, ingresso };
}

/** Quello che `prepara.py` ha detto nella sua ultima riga, se è la sua riga JSON. */
function dettoDa(esito) {
  try {
    const detto = JSON.parse(esito.stdout.trim().split('\n').pop() ?? '');
    return detto && typeof detto === 'object' && typeof detto.ok === 'boolean' ? detto : null;
  } catch {
    return null;
  }
}

/** Il resoconto di un giro di preparazione, in poche righe e con soli numeri. */
export function resocontoPreparazione(esito) {
  const righe = [];
  if (esito.ingresso) {
    const i = esito.ingresso;
    righe.push(`Dati per SBK: ${i.contatti} persone e ${i.interazioni} interazioni (${i.nuove} nuove da questo giro): ` +
      `${i.posta ?? 0} email e ${i.calendario ?? 0} riunioni nelle sue sorgenti posta e calendario, ${i.altre ?? i.interazioni} dalla porta per le sorgenti nuove.`);
  }
  // le sorgenti posta e calendario di SBK, scritte da Jarvis (oppure lasciate stare, se SBK ha già le sue)
  for (const [nome, cosa] of [['posta', 'Posta'], ['calendario', 'Calendario']]) {
    const s = esito[nome];
    if (s && typeof s === 'object') {
      righe.push(s.nativa
        ? `· ${cosa}: SBK ha già la sua sorgente, non la tocco.`
        : `· ${cosa} per SBK: ${s.righe ?? 0} ${nome === 'posta' ? 'email' : 'riunioni'}, ${s.persone ?? 0} persone.`);
    }
  }
  for (const p of esito.passi ?? []) righe.push(`· ${p.nome}: ${p.codice === 0 ? 'fatto' : `errore (codice ${p.codice})`} in ${p.secondi} s`);
  if (Number.isInteger(esito.persone)) righe.push(`SBK conosce ${esito.persone} persone (${esito.conIdentificativo ?? 0} riconosciute).`);
  // gli stadi gratuiti della catena di SBK (sbk-contenitore/prepara.py, GRATUITI)
  for (const p of esito.gratuiti ?? []) {
    const registro = 'il dettaglio è nel registro di SBK (l3/logs/jarvis-prepara.log)';
    if (p.saltato) righe.push(`· ${p.nome}: saltato, ${p.saltato} (ci sono nell'immagine jarvis-sbk:0.2)`);
    else if (p.codice === 0) righe.push(`· ${p.nome}: fatto in ${p.secondi} s`);
    else if (p.avviso === 'nome composto') righe.push(`· ${p.nome}: fatto in ${p.secondi} s, con un nome composto segnalato da SBK: ${registro}`);
    else if (p.codice < 0) righe.push(`· ${p.nome}: non riuscito in ${p.secondi} s: ${p.errore ?? 'motivo sconosciuto'}`);
    else righe.push(`· ${p.nome}: non riuscito (codice ${p.codice}) in ${p.secondi} s: ${registro}`);
  }
  const c = esito.conoscenza;
  if (c && typeof c === 'object') righe.push(`Conoscenza di SBK: ${c.persone ?? 0} profili di persone con ${c.fatti ?? 0} fatti, ${c.impegni ?? 0} impegni.`);
  const g = esito.grafo;
  if (g && typeof g === 'object') righe.push(`Rete di SBK: ${g.persone ?? 0} persone, ${g.legami ?? 0} legami, ${g.gruppi ?? 0} gruppi.`);
  if (esito.immagineDiRiserva) {
    righe.push(`· immagine: la jarvis-sbk:0.2 non c'è, ho usato la ${esito.immagineDiRiserva} (senza la rete). Per la rete: «docker build -t jarvis-sbk:0.2 -f sbk-contenitore/Dockerfile.grafo sbk-contenitore».`);
  }
  righe.push(esito.ok ? 'Dati di SBK pronti.' : `Non riuscito: ${esito.errore ?? 'motivo sconosciuto'}`);
  return righe.join('\n');
}
