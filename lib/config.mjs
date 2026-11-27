// La configurazione: un file solo, controllato all'avvio con errori in italiano. Tutti i percorsi escono già
// assoluti. Due modalità:
// - esempio: `config.json`, oppure `config.esempio.json` se la persona non l'ha ancora creato;
// - vero:    `config.vero.json` (della persona, ignorato da git), scelto con `--vero`.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ErroreJarvis } from './errori.mjs';
import { ARGOMENTO_SICURO } from './terminale.mjs';

/** La cartella del progetto: quella sopra `lib/`. */
export const RADICE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Porte che il pannello non usa mai, perché su questa macchina possono essere di un altro assistente. */
export const PORTE_RISERVATE = [4977];

const DI_BASE = {
  modo: 'esempio',
  nome: 'Jarvis SBK',
  persona: 'Tu',
  accento: '#22c55e',
  pannello: { porta: 4990 },
  cartellaDati: 'dati',
  giro: { minuti: 2, minutiPrimaRiunione: 30, giorniSilenzio: 7 },
  sbk: {
    tipo: 'comando',
    finto: true,
    comando: ['node', 'sbk-finto/sbk.mjs'],
    cartellaDati: 'dati/sbk-data',
    tempoMassimoSecondi: 60,
    // `pagina`: il sostituto di prova costruito sulla pagina di presentazione; `cli`: il comando vero di SBK 0.1
    contratto: 'pagina',
    // il file di configurazione di SBK vero (`SBK_CONFIG`), fuori dai due repo; `null` = lo cerca lui
    config: null,
    // il container Linux che prepara i dati di SBK vero (lib/sbk/contenitore.mjs); `null` = non c'è
    contenitore: null,
  },
  taskManager: { tipo: 'file', file: 'esempio/task-manager.json' },
  cervello: { comando: ['claude'], argomenti: [], ambiente: {}, nomeSessione: 'SBK Jarvis' },
  fonti: {
    minuti: 15,
    orario: { giorni: [1, 2, 3, 4, 5], dalle: '09:00', alle: '18:30' },
    connettori: [],
    strumentiLettura: [],
    strumentiNegati: [],
    github: { attivo: false, comando: ['gh'] },
    orca: { cartella: null, codice: null },
    elenco: [],
    statiTask: {},
  },
  protetti: { cartelle: [], porte: [] },
};

/** Gli stati di un task nel pannello. `in attesa` vuol dire: fermo su qualcun altro. */
export const STATI_TASK = ['da fare', 'in corso', 'aspetta te', 'in attesa', 'fatto'];

/** I modi in cui si controlla una fonte dell'elenco (vedi lib/collegamenti.mjs). */
const TIPI_FONTE = ['cervello', 'comando', 'porta', 'chiave', 'cartella', 'sbk', 'fisso'];

/**
 * I soldi restano fuori: fra le fonti a cui collegarsi non ci stanno pagamenti, banche né account pubblicitari.
 * Si guarda il nome, l'identificativo e quello che il controllo tocca.
 */
const SOLDI = /stripe|paypal|adspower|\bads\b|advertis|pubblicitar|\bbanc[ao]\b|\bbank|pagament|payment/i;

function sbagliato(cosa) {
  return new ErroreJarvis(`Configurazione: ${cosa}`, { codice: 2 });
}

function testo(valore, nome, massimo = 80) {
  if (typeof valore !== 'string' || !valore.trim()) throw sbagliato(`«${nome}» deve essere un testo non vuoto.`);
  if (valore.length > massimo) throw sbagliato(`«${nome}» è troppo lungo (al massimo ${massimo} caratteri).`);
  return valore.trim();
}

function intero(valore, nome, minimo, massimo) {
  if (!Number.isInteger(valore) || valore < minimo || valore > massimo) {
    throw sbagliato(`«${nome}» deve essere un numero intero fra ${minimo} e ${massimo}.`);
  }
  return valore;
}

function oggetto(valore, nome) {
  if (valore === undefined || valore === null) return {};
  if (typeof valore !== 'object' || Array.isArray(valore)) throw sbagliato(`«${nome}» deve essere un gruppo di valori.`);
  return valore;
}

function uno(valore, ammessi, nome) {
  if (!ammessi.includes(valore)) throw sbagliato(`«${nome}» può essere ${ammessi.map((a) => `«${a}»`).join(' oppure ')}.`);
  return valore;
}

function ora(valore, nome) {
  if (typeof valore !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(valore)) throw sbagliato(`«${nome}» deve essere un'ora scritta come HH:MM.`);
  return valore;
}

/**
 * Controlla una configurazione e la completa con i valori di base.
 * @param {object} grezzo quello che c'è nel file
 * @param {string} radice la cartella rispetto a cui si leggono i percorsi relativi
 */
export function normalizzaConfig(grezzo = {}, radice = RADICE) {
  const c = oggetto(grezzo, 'configurazione');
  const pannello = { ...DI_BASE.pannello, ...oggetto(c.pannello, 'pannello') };
  const giro = { ...DI_BASE.giro, ...oggetto(c.giro, 'giro') };
  const sbk = { ...DI_BASE.sbk, ...oggetto(c.sbk, 'sbk') };
  const taskManager = { ...DI_BASE.taskManager, ...oggetto(c.taskManager, 'taskManager') };
  const cervello = { ...DI_BASE.cervello, ...oggetto(c.cervello, 'cervello') };
  const fonti = { ...DI_BASE.fonti, ...oggetto(c.fonti, 'fonti') };
  const orario = { ...DI_BASE.fonti.orario, ...oggetto(fonti.orario, 'fonti.orario') };
  const github = { ...DI_BASE.fonti.github, ...oggetto(fonti.github, 'fonti.github') };
  const orca = { ...DI_BASE.fonti.orca, ...oggetto(fonti.orca, 'fonti.orca') };
  const protetti = { ...DI_BASE.protetti, ...oggetto(c.protetti, 'protetti') };

  const assoluto = (p) => path.resolve(radice, p);
  const elencoDiTesti = (valore, nome, vuotoVaBene, massimo = 400) => {
    if (!Array.isArray(valore) || (!vuotoVaBene && valore.length === 0) || valore.length > 100 || valore.some((p) => typeof p !== 'string' || !p || p.length > massimo)) {
      throw sbagliato(`«${nome}» deve essere un elenco di testi${vuotoVaBene ? '' : ': il programma e i suoi primi argomenti'}.`);
    }
    return valore;
  };
  // «node» vuol dire lo stesso Node che sta girando, e solo allora gli script con percorso relativo partono
  // dalla radice. Un comando qualunque (`wsl -- sbk`, `uv run sbk`) resta esattamente com'è scritto.
  const comandoAssoluto = (pezzi) => {
    if (pezzi[0] !== 'node') return [...pezzi];
    return pezzi.map((pezzo, i) => {
      if (i === 0) return process.execPath;
      return /\.(mjs|js|cjs)$/.test(pezzo) && !path.isAbsolute(pezzo) ? assoluto(pezzo) : pezzo;
    });
  };

  const modo = uno(c.modo ?? DI_BASE.modo, ['esempio', 'vero'], 'modo');
  const accento = c.accento ?? DI_BASE.accento;
  if (typeof accento !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(accento)) {
    throw sbagliato('«accento» deve essere un colore scritto come #rrggbb.');
  }

  const cartelleProtette = elencoDiTesti(protetti.cartelle, 'protetti.cartelle', true).map(assoluto);
  if (!Array.isArray(protetti.porte) || protetti.porte.some((p) => !Number.isInteger(p) || p < 1 || p > 65535)) {
    throw sbagliato('«protetti.porte» deve essere un elenco di numeri di porta.');
  }
  const porteProtette = [...new Set([...PORTE_RISERVATE, ...protetti.porte])];

  const porta = intero(pannello.porta, 'pannello.porta', 0, 65535);
  if (porteProtette.includes(porta)) {
    throw sbagliato(`la porta ${porta} è riservata a un altro assistente: scegline un'altra.`);
  }
  const cartellaDati = assoluto(testo(c.cartellaDati ?? DI_BASE.cartellaDati, 'cartellaDati', 400));
  const sotto = (base, dove) => {
    const r = path.relative(base, dove);
    return r === '' || (!r.startsWith('..') && !path.isAbsolute(r));
  };
  if (cartelleProtette.some((protetta) => sotto(protetta, cartellaDati))) {
    throw sbagliato('«cartellaDati» sta dentro una cartella protetta: i dati di Jarvis SBK vanno tenuti altrove.');
  }

  const tipoSbk = uno(sbk.tipo, ['comando', 'nessuno'], 'sbk.tipo');
  const tipoTask = uno(taskManager.tipo, ['file', 'nessuno', 'fonti'], 'taskManager.tipo');

  if (!Array.isArray(orario.giorni) || orario.giorni.length > 7 || orario.giorni.some((g) => !Number.isInteger(g) || g < 1 || g > 7)) {
    throw sbagliato('«fonti.orario.giorni» deve essere un elenco di giorni da 1 (lunedì) a 7 (domenica).');
  }
  const connettori = elencoDiTesti(fonti.connettori, 'fonti.connettori', true, 80);
  if (connettori.some((n) => !/^[A-Za-z0-9_.-]+$/.test(n))) throw sbagliato('«fonti.connettori» vuole i nomi dei server, senza spazi né simboli.');
  const strumentiLettura = elencoDiTesti(fonti.strumentiLettura, 'fonti.strumentiLettura', true, 160);
  if (strumentiLettura.some((n) => !/^mcp__[A-Za-z0-9_.-]+__[A-Za-z0-9_.-]+$/.test(n))) {
    throw sbagliato('«fonti.strumentiLettura» vuole nomi completi di strumenti, come mcp__server__strumento.');
  }
  // gli strumenti negati per nome nei permessi della sessione: di un connettore intero o uno per uno
  const strumentiNegati = elencoDiTesti(fonti.strumentiNegati, 'fonti.strumentiNegati', true, 160);
  if (strumentiNegati.some((n) => !/^(mcp__[A-Za-z0-9_.*-]+(__[A-Za-z0-9_.*-]+)?|[A-Za-z]+)$/.test(n))) {
    throw sbagliato('«fonti.strumentiNegati» vuole nomi di strumenti, come mcp__server__strumento.');
  }
  // le variabili d'ambiente date SOLO al processo del cervello (per esempio con quale account parte)
  const ambienteCervello = {};
  const voci = Object.entries(oggetto(cervello.ambiente, 'cervello.ambiente'));
  if (voci.length > 20) throw sbagliato('«cervello.ambiente» può avere al massimo 20 variabili.');
  for (const [nome, valore] of voci) {
    if (!/^[A-Za-z_][A-Za-z0-9_]{0,79}$/.test(nome) || typeof valore !== 'string' || valore.length > 1000 || /[\r\n\0]/.test(valore)) {
      throw sbagliato('«cervello.ambiente» vuole coppie nome e valore, tutte e due testi su una riga.');
    }
    ambienteCervello[nome] = valore;
  }
  // Il nome della sessione di Claude Code (quello passato a `--name`) è una voce a parte dal nome mostrato nel
  // pannello, e non comincia mai per «Jarvis». Su una macchina dove gira anche un altro assistente che si chiama
  // così, e che si riconosce dalla sessione con quel nome, le due si confonderebbero: lui si crederebbe già acceso.
  const nomeSessione = cervello.nomeSessione;
  if (typeof nomeSessione !== 'string' || nomeSessione !== nomeSessione.trim() || !/^[\p{L}\p{N}][\p{L}\p{N} ._-]{0,39}$/u.test(nomeSessione)) {
    throw sbagliato('«cervello.nomeSessione» deve cominciare con una lettera o un numero e avere solo lettere, numeri, spazi, punti e trattini (al massimo 40 caratteri).');
  }
  if (/^jarvis/i.test(nomeSessione)) {
    throw sbagliato('«cervello.nomeSessione» non può cominciare per «Jarvis»: la sessione si confonderebbe con quella di un altro assistente con quel nome. Il nome mostrato nel pannello è un\'altra voce, «nome».');
  }
  // Le fonti a cui la persona si deve collegare per lavorare: ognuno ha le sue, quindi stanno qui e non nel codice.
  if (!Array.isArray(fonti.elenco) || fonti.elenco.length > 30) throw sbagliato('«fonti.elenco» deve essere un elenco di al massimo 30 fonti.');
  const idVisti = new Set();
  const elencoFonti = fonti.elenco.map((voce, i) => {
    const dove = `fonti.elenco[${i}]`;
    const f = oggetto(voce, dove);
    if (typeof f.id !== 'string' || !/^[a-z0-9][a-z0-9-]{0,29}$/.test(f.id) || idVisti.has(f.id)) {
      throw sbagliato(`«${dove}.id» deve essere un nome corto in minuscolo (lettere, numeri, trattini), diverso dagli altri.`);
    }
    idVisti.add(f.id);
    const fonte = { id: f.id, nome: testo(f.nome, `${dove}.nome`, 60), tipo: uno(f.tipo, TIPI_FONTE, `${dove}.tipo`), come: f.come === undefined || f.come === null ? null : testo(f.come, `${dove}.come`, 300) };
    if (fonte.tipo === 'cervello') fonte.voce = testo(f.voce, `${dove}.voce`, 40);
    if (fonte.tipo === 'comando') fonte.comando = [...elencoDiTesti(f.comando, `${dove}.comando`, false)];
    if (fonte.tipo === 'porta') {
      fonte.porta = intero(f.porta, `${dove}.porta`, 1, 65535);
      // per guardare se una porta è occupata si prova a occuparla: su quelle di un altro assistente e sulla nostra non si fa
      if (porteProtette.includes(fonte.porta) || fonte.porta === porta) throw sbagliato(`«${dove}.porta»: la porta ${fonte.porta} è del pannello o di un altro assistente, non si controlla.`);
    }
    if (fonte.tipo === 'chiave') {
      fonte.file = assoluto(testo(f.file, `${dove}.file`, 400));
      if (typeof f.variabile !== 'string' || !/^[A-Za-z_][A-Za-z0-9_]{0,79}$/.test(f.variabile)) throw sbagliato(`«${dove}.variabile» deve essere il NOME di una variabile (mai il suo valore).`);
      fonte.variabile = f.variabile;
      if (cartelleProtette.some((protetta) => sotto(protetta, fonte.file))) throw sbagliato(`«${dove}.file» sta dentro una cartella protetta: non si legge.`);
    }
    if (fonte.tipo === 'cartella') {
      fonte.cartella = assoluto(testo(f.cartella, `${dove}.cartella`, 400));
      if (cartelleProtette.some((protetta) => sotto(protetta, fonte.cartella) || sotto(fonte.cartella, protetta))) {
        throw sbagliato(`«${dove}.cartella» è una cartella protetta, o ne contiene una: non si guarda.`);
      }
    }
    if (fonte.tipo === 'fisso') fonte.stato = uno(f.stato, ['collegata', 'da-collegare', 'errore'], `${dove}.stato`);
    // Il collegamento guidato (il clic sulla fonte nel pannello). Tutto facoltativo:
    // - `avvia`: il comando UFFICIALE di login, che il pannello apre in una finestra di terminale nuova (la persona
    //   finisce lì il login). Solo caratteri innocui negli argomenti: niente spazi, virgolette o simboli della shell;
    // - `serve`: a cosa serve, in una riga; `passi`: i passi, se quelli di base per il tipo non bastano;
    // - `pagina`: la pagina del servizio da aprire nel browser (per esempio dove si crea una chiave), solo https.
    fonte.avvia = null;
    if (f.avvia !== undefined && f.avvia !== null) {
      const avvia = elencoDiTesti(f.avvia, `${dove}.avvia`, false, 200);
      if (avvia.length > 20 || /["'`$%!^&|<>\r\n;*?]/.test(avvia[0]) || avvia.slice(1).some((a) => !ARGOMENTO_SICURO.test(a))) {
        throw sbagliato(`«${dove}.avvia» vuole il programma e i suoi argomenti, uno per voce, senza spazi negli argomenti né simboli della shell.`);
      }
      fonte.avvia = [...avvia];
    }
    fonte.serve = f.serve === undefined || f.serve === null ? null : testo(f.serve, `${dove}.serve`, 200);
    fonte.passi = [];
    if (f.passi !== undefined && f.passi !== null) {
      if (!Array.isArray(f.passi) || f.passi.length > 8) throw sbagliato(`«${dove}.passi» deve essere un elenco di al massimo 8 passi.`);
      fonte.passi = f.passi.map((p, j) => testo(p, `${dove}.passi[${j}]`, 300));
    }
    fonte.pagina = null;
    if (f.pagina !== undefined && f.pagina !== null) {
      let indirizzo = null;
      try {
        indirizzo = new URL(testo(f.pagina, `${dove}.pagina`, 300));
      } catch {
        indirizzo = null;
      }
      if (!indirizzo || indirizzo.protocol !== 'https:' || indirizzo.username || indirizzo.password) {
        throw sbagliato(`«${dove}.pagina» deve essere un indirizzo https, senza nome utente né password dentro.`);
      }
      fonte.pagina = indirizzo.href;
    }
    const tocca = [fonte.id, fonte.nome, fonte.voce ?? '', (fonte.comando ?? []).join(' '), (fonte.avvia ?? []).join(' '), fonte.pagina ?? '', fonte.file ?? '', fonte.variabile ?? '', fonte.cartella ?? ''].join(' ');
    if (SOLDI.test(tocca)) throw sbagliato(`«${fonte.nome}»: pagamenti, banche e account pubblicitari non stanno fra le fonti.`);
    return fonte;
  });

  // Come si traduce lo stato scritto nel task manager in uno stato del pannello: «Doing» → «in corso», e così via.
  // La chiave può essere lo stato da solo oppure «stato / fase», che vince perché è più preciso.
  const statiTask = {};
  const coppie = Object.entries(oggetto(fonti.statiTask, 'fonti.statiTask'));
  if (coppie.length > 60) throw sbagliato('«fonti.statiTask» può avere al massimo 60 voci.');
  for (const [nome, valore] of coppie) {
    const chiave = nome.replace(/\s*\/\s*/g, ' / ').replace(/\s+/g, ' ').trim().toLowerCase();
    if (!chiave || chiave.length > 130 || !STATI_TASK.includes(valore)) {
      throw sbagliato(`«fonti.statiTask»: a ogni stato del task manager corrisponde uno fra ${STATI_TASK.map((s) => `«${s}»`).join(', ')}.`);
    }
    statiTask[chiave] = valore;
  }

  // Il container che prepara i dati di SBK vero. Il nome comincia sempre per «wv197-» (così si riconosce fra i
  // container della macchina) e l'immagine è una sola parola con la sua versione: niente opzioni nascoste.
  let contenitoreSbk = null;
  if (sbk.contenitore !== null && sbk.contenitore !== undefined) {
    // l'immagine di base è la 0.2 (la 0.1 più networkx e scipy, per il grafo): sbk-contenitore/Dockerfile.grafo
    const c = { immagine: 'wv197-sbk:0.2', nome: 'wv197-sbk-prepara', docker: ['docker'], ...oggetto(sbk.contenitore, 'sbk.contenitore') };
    if (typeof c.immagine !== 'string' || !/^[a-z0-9][a-z0-9._/-]{0,100}(:[A-Za-z0-9._-]{1,60})?$/.test(c.immagine)) {
      throw sbagliato('«sbk.contenitore.immagine» deve essere il nome di un\'immagine Docker, per esempio «wv197-sbk:0.1».');
    }
    if (typeof c.nome !== 'string' || !/^wv197-[a-z0-9-]{1,40}$/.test(c.nome)) {
      throw sbagliato('«sbk.contenitore.nome» deve cominciare per «wv197-» e avere solo lettere minuscole, numeri e trattini.');
    }
    const docker = elencoDiTesti(c.docker, 'sbk.contenitore.docker', false);
    if (docker.slice(1).some((a) => a.startsWith('-') && !/^--context=[A-Za-z0-9_.-]+$/.test(a))) {
      throw sbagliato('«sbk.contenitore.docker» è il programma Docker, al massimo con «--context=<nome>».');
    }
    // `ogniGiorno`: se c'è, il giro prepara i dati di SBK da solo una volta al giorno dopo quell'ora (lib/sbk/automatica.mjs)
    const ogniGiorno = c.ogniGiorno === undefined || c.ogniGiorno === null ? null : ora(c.ogniGiorno, 'sbk.contenitore.ogniGiorno');
    // il giro la lancia solo in orario di lavoro: dopo la fine non partirebbe mai
    if (ogniGiorno && ogniGiorno >= ora(orario.alle, 'fonti.orario.alle')) {
      throw sbagliato(`«sbk.contenitore.ogniGiorno» (${ogniGiorno}) deve venire prima della fine dell'orario di lavoro (fonti.orario.alle, ${orario.alle}): il giro la lancia solo in orario.`);
    }
    // `motore`: «docker» (il container Linux, di base) oppure «windows» (sul PC, con il Python di SBK e lo strato di
    // compatibilità di sbk-windows/, lib/sbk/nativo.mjs)
    const motore = uno(c.motore ?? 'docker', ['docker', 'windows'], 'sbk.contenitore.motore');
    // lo strato di compatibilità è per Windows: altrove SBK girerebbe sul computer senza nessuna protezione
    if (motore === 'windows' && process.platform !== 'win32') {
      throw sbagliato('«sbk.contenitore.motore: windows» va solo su Windows: qui la preparazione di SBK gira con Docker.');
    }
    // il Python dell'ambiente di SBK, con il percorso intero: mai quello che capita prima nel PATH (su Windows può
    // essere quello finto dello Store)
    const python = motore === 'windows' ? testo(c.python, 'sbk.contenitore.python', 400) : null;
    if (motore === 'windows' && !path.isAbsolute(python)) {
      throw sbagliato('«sbk.contenitore.python» è il Python dell\'ambiente di SBK, con il percorso intero.');
    }
    // `immagineScelta`: scritta in configurazione. Se non lo è e la 0.2 manca, la preparazione ripiega sulla 0.1
    const immagineScelta = sbk.contenitore.immagine !== undefined && sbk.contenitore.immagine !== null;
    contenitoreSbk = { motore, immagine: c.immagine, immagineScelta, nome: c.nome, docker, python, repo: assoluto(testo(c.repo, 'sbk.contenitore.repo', 400)), ogniGiorno };
    // il codice di SBK è un programma a parte: non sta dentro il codice di Jarvis SBK
    if (sotto(RADICE, contenitoreSbk.repo) || sotto(contenitoreSbk.repo, RADICE)) throw sbagliato('«sbk.contenitore.repo» è la cartella del codice di SBK, fuori da questo progetto.');
  }

  let codice = null;
  if (orca.codice !== null && orca.codice !== undefined) {
    const regola = oggetto(orca.codice, 'fonti.orca.codice');
    codice = { schema: testo(regola.schema, 'fonti.orca.codice.schema', 200), forma: testo(regola.forma, 'fonti.orca.codice.forma', 60) };
    try {
      new RegExp(codice.schema);
    } catch {
      throw sbagliato('«fonti.orca.codice.schema» non è un\'espressione regolare valida.');
    }
  }

  return {
    radice,
    modo,
    nome: testo(c.nome ?? DI_BASE.nome, 'nome', 40),
    persona: testo(c.persona ?? DI_BASE.persona, 'persona', 40),
    accento: accento.toLowerCase(),
    porta,
    cartellaDati,
    giro: {
      minuti: intero(giro.minuti, 'giro.minuti', 1, 1440),
      minutiPrimaRiunione: intero(giro.minutiPrimaRiunione, 'giro.minutiPrimaRiunione', 1, 240),
      giorniSilenzio: intero(giro.giorniSilenzio, 'giro.giorniSilenzio', 0, 365),
    },
    sbk: {
      tipo: tipoSbk,
      finto: tipoSbk === 'comando' && sbk.finto === true,
      comando: comandoAssoluto(elencoDiTesti(sbk.comando, 'sbk.comando', false)),
      cartellaDati: assoluto(testo(sbk.cartellaDati, 'sbk.cartellaDati', 400)),
      tempoMassimoMs: intero(sbk.tempoMassimoSecondi, 'sbk.tempoMassimoSecondi', 1, 600) * 1000,
      contratto: uno(sbk.contratto, ['pagina', 'cli'], 'sbk.contratto'),
      config: sbk.config === null || sbk.config === undefined ? null : assoluto(testo(sbk.config, 'sbk.config', 400)),
      contenitore: contenitoreSbk,
    },
    taskManager: {
      tipo: tipoTask,
      file: tipoTask === 'file' ? assoluto(testo(taskManager.file, 'taskManager.file', 400)) : null,
    },
    cervello: {
      comando: comandoAssoluto(elencoDiTesti(cervello.comando, 'cervello.comando', false)),
      argomenti: elencoDiTesti(cervello.argomenti, 'cervello.argomenti', true),
      ambiente: ambienteCervello,
      nomeSessione,
    },
    fonti: {
      minuti: intero(fonti.minuti, 'fonti.minuti', 1, 1440),
      orario: { giorni: [...new Set(orario.giorni)].sort(), dalle: ora(orario.dalle, 'fonti.orario.dalle'), alle: ora(orario.alle, 'fonti.orario.alle') },
      connettori,
      strumentiLettura,
      strumentiNegati,
      github: { attivo: github.attivo === true, comando: elencoDiTesti(github.comando, 'fonti.github.comando', false) },
      orca: { cartella: typeof orca.cartella === 'string' && orca.cartella.trim() ? assoluto(orca.cartella) : null, codice },
      elenco: elencoFonti,
      statiTask,
    },
    protetti: { cartelle: cartelleProtette, porte: porteProtette },
  };
}

/**
 * Legge la configurazione dal disco.
 * @param {object} [cosa]
 * @param {string} [cosa.file] un file preciso (vince su tutto)
 * @param {boolean} [cosa.vero] la modalità vero: `config.vero.json`
 * @param {string} [cosa.radice]
 * @returns {{ config: object, file: string }}
 */
export function caricaConfig({ file, vero = false, radice = RADICE } = {}) {
  const candidati = file
    ? [path.resolve(file)]
    : vero
      ? [path.join(radice, 'config.vero.json')]
      : [path.join(radice, 'config.json'), path.join(radice, 'config.esempio.json')];
  for (const candidato of candidati) {
    let contenuto;
    try {
      contenuto = fs.readFileSync(candidato, 'utf8');
    } catch (errore) {
      if (errore.code === 'ENOENT') continue;
      throw sbagliato(`non riesco a leggere ${candidato}.`);
    }
    if (contenuto.charCodeAt(0) === 0xfeff) contenuto = contenuto.slice(1);
    let grezzo;
    try {
      grezzo = JSON.parse(contenuto);
    } catch {
      throw sbagliato(`${path.basename(candidato)} non è un JSON valido.`);
    }
    const config = normalizzaConfig(grezzo, radice);
    if (vero && !file && config.modo !== 'vero') throw sbagliato('config.vero.json deve avere «modo»: «vero».');
    return { config, file: candidato };
  }
  if (vero && !file) {
    throw sbagliato('per la modalità vero serve config.vero.json: copia config.vero.esempio.json e mettici le tue fonti.');
  }
  throw sbagliato(`non trovo ${candidati.map((c) => path.basename(c)).join(' né ')}.`);
}
