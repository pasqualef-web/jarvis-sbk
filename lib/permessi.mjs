// «Cosa può fare»: quello che il cervello può fare da solo con i dati veri, oltre a leggere. Tre interruttori, tutti
// SPENTI di serie, che accende e spegne solo la persona dalla pagina del pannello:
// - `file`  lavorare a file e programmi: nelle cartelle di lavoro che la persona elenca (nessuna di serie) il
//           cervello legge, scrive e lancia comandi. Fuori da quelle cartelle resta tutto com'era;
// - `bozze` preparare bozze nei suoi strumenti: gli strumenti che creano una BOZZA (posta, chat), nei connettori
//           scelti come fonti (`fonti.connettori`) oppure elencati in `fonti.strumentiBozza`. Inviare resta negato
//           sempre, a interruttore acceso e spento;
// - `task`  aggiornare i suoi task: creare un task e aggiornare quelli della persona nel task manager. Cancellare un
//           task e commentare a nome suo restano negati sempre.
//
// Le scelte stanno nella cartella dati (`permessi.json`), come `aspetto.json` e `stile.json`: il freno nega al cervello
// quella cartella in lettura e in scrittura, i comandi di Jarvis non hanno nessun verbo che le cambi, e il pannello le
// cambia solo con il token. Chi le legge (gancio, comandi, pannello) le vede uguali con `applicaPermessi`, chiamata da
// `caricaConfig`. Valgono solo in modalità vero: in modalità esempio il freno ha la sua logica di sempre.
//
// Con tutto spento il comportamento è identico a prima di questa pagina (lo dicono le prove di sempre).

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ErroreJarvis } from './errori.mjs';
import { aggiornaJson, leggiJson } from './file.mjs';

export const FILE_PERMESSI = 'permessi.json';

/** Quante cartelle di lavoro al massimo: sono le cartelle dei progetti a cui si lavora, non un disco intero. */
export const MASSIMO_CARTELLE = 20;

/** Gli interruttori, nell'ordine della pagina, con il nome che la persona legge. */
export const INTERRUTTORI = Object.freeze([
  { id: 'file', nome: 'Lavorare a file e programmi' },
  { id: 'bozze', nome: 'Preparare bozze nei miei strumenti' },
  { id: 'task', nome: 'Aggiornare i miei task' },
]);

/** Dove si accendono, detto in una riga: lo ripetono il freno e i comandi quando una cosa è spenta. */
export const DOVE_SI_ACCENDE = 'si accende dal pannello, nella pagina «Cosa può fare»';

/** Tutto spento: com'è di serie, e com'è sempre in modalità esempio. */
export function permessiSpenti() {
  return { file: { acceso: false, cartelle: [] }, bozze: { acceso: false }, task: { acceso: false }, cambiato: null };
}

const oggetto = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : null);
const istante = (v) => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : null);

// ----- le cartelle di lavoro --------------------------------------------------------------------------------------

/** Il percorso vero (con i collegamenti risolti) di una cartella che c'è; `null` se non c'è o non si legge. */
function veraCartella(cartella) {
  try {
    const vera = fs.realpathSync.native(cartella);
    return fs.statSync(vera).isDirectory() ? vera : null;
  } catch {
    return null;
  }
}

/** Il percorso vero anche di una cartella che non c'è più (per confrontarla con quelle che ci sono). */
function veroComunque(cartella) {
  const assoluto = path.resolve(cartella);
  try {
    return fs.realpathSync.native(assoluto);
  } catch {
    const su = path.dirname(assoluto);
    return su === assoluto ? assoluto : path.join(veroComunque(su), path.basename(assoluto));
  }
}

function forma(percorso) {
  const p = path.resolve(percorso).replace(/\\/g, '/').replace(/\/+$/, '') || '/';
  return process.platform === 'win32' ? p.toLowerCase() : p;
}

/** Vero se `dove` è `base` o sta dentro. */
export function sottoCartella(base, dove) {
  const b = forma(base);
  const d = forma(dove);
  return d === b || d.startsWith(b === '/' ? '/' : `${b}/`);
}

/** Le cartelle di sistema: lì il cervello non lavora mai. */
function cartelleDiSistema() {
  if (process.platform === 'win32') {
    const radice = (process.env.SystemDrive || 'C:') + path.sep;
    return [process.env.SystemRoot, process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.ProgramData, path.join(radice, 'Windows')].filter(Boolean);
  }
  return ['/System', '/Library', '/Applications', '/usr', '/bin', '/sbin', '/etc', '/private/etc', '/dev', '/opt/homebrew', '/cores', '/boot', '/proc', '/sys', '/root'];
}

/**
 * Le zone che una cartella di lavoro non può né contenere né stare dentro: il programma, i suoi dati, quelli di SBK,
 * le cartelle di un altro assistente e la cartella dell'account di Claude del cervello.
 */
function zoneChiuse(config) {
  const suoAmbiente = config?.cervello?.ambiente ?? {};
  const chiave = Object.keys(suoAmbiente).find((nome) => nome.toLowerCase() === 'claude_config_dir');
  return [
    { cartella: config?.radice, perche: 'è la cartella del programma dell\'assistente: i suoi file non li cambia' },
    { cartella: config?.cartellaDati, perche: 'è la cartella dei dati dell\'assistente' },
    { cartella: config?.sbk?.cartellaDati, perche: 'è la cartella dei dati della memoria (SBK)' },
    ...(config?.protetti?.cartelle ?? []).map((c) => ({ cartella: c, perche: 'è di un altro assistente che lavora su questo computer' })),
    ...(chiave && suoAmbiente[chiave] ? [{ cartella: suoAmbiente[chiave], perche: 'è la cartella dell\'account di Claude del cervello' }] : []),
  ].filter((z) => typeof z.cartella === 'string' && z.cartella);
}

/**
 * Controlla una cartella di lavoro e la restituisce con il percorso vero (collegamenti risolti). Se non va, un errore
 * con la frase per la persona.
 * @param {string} grezza quello che ha scritto la persona (un percorso intero, oppure che comincia con ~)
 * @param {object} config configurazione normalizzata
 * @param {{ casa?: string }} [dove] la cartella dell'utente (si cambia solo nelle prove)
 */
export function controllaCartella(grezza, config, { casa = os.homedir() } = {}) {
  const no = (frase) => new ErroreJarvis(frase, { http: 400 });
  if (typeof grezza !== 'string' || !grezza.trim()) throw no('Scrivi il percorso della cartella, per esempio /Users/tuonome/progetti/sito.');
  let scritta = grezza.trim().replace(/^["']|["']$/g, '');
  if (scritta.length > 400) throw no('Il percorso è troppo lungo (al massimo 400 caratteri).');
  // eslint-disable-next-line no-control-regex
  if (/[\x00-\x1f\x7f]/.test(scritta)) throw no('Il percorso va scritto su una riga.');
  if (scritta === '~' || /^~[\\/]/.test(scritta)) scritta = path.join(casa, scritta.slice(1));
  if (!path.isAbsolute(scritta)) throw no('Scrivi il percorso intero della cartella, per esempio /Users/tuonome/progetti/sito (o ~/progetti/sito).');
  const vera = veraCartella(scritta);
  if (!vera) throw no(`Non trovo la cartella ${scritta}: controlla che ci sia e che sia una cartella, non un file.`);

  const casaVera = veroComunque(casa);
  if (path.dirname(vera) === vera) throw no('Il disco intero è troppo: scegli la cartella di un progetto.');
  if (sottoCartella(vera, casaVera)) {
    throw no('La tua cartella utente (o una che la contiene) è troppo larga: dentro ci sono anche le tue chiavi e le tue configurazioni. Scegli la cartella di un progetto.');
  }
  if (sottoCartella(casaVera, vera)) {
    const primo = path.relative(casaVera, vera).split(/[\\/]/)[0];
    if (primo.startsWith('.')) throw no(`Le cartelle nascoste della tua cartella utente (come ${primo}) tengono configurazioni e chiavi: lì l'assistente non lavora.`);
    if (/^(Library|AppData)$/i.test(primo)) throw no(`In ${primo} ci sono i dati dei programmi (posta, chiavi, cronologia): lì l'assistente non lavora.`);
  }
  for (const sistema of cartelleDiSistema()) {
    if (sottoCartella(veroComunque(sistema), vera) || sottoCartella(vera, veroComunque(sistema))) {
      throw no('È una cartella del sistema: lì l\'assistente non lavora. Scegli la cartella di un progetto.');
    }
  }
  for (const zona of zoneChiuse(config)) {
    const z = veroComunque(zona.cartella);
    if (sottoCartella(z, vera) || sottoCartella(vera, z)) throw no(`Questa cartella non va bene: ${zona.perche}${sottoCartella(vera, z) && !sottoCartella(z, vera) ? ', e questa la contiene' : ''}.`);
  }
  return vera;
}

// ----- la scelta, nella cartella dati -------------------------------------------------------------------------------

function sceltaPulita(dato) {
  const v = oggetto(dato) ?? {};
  const f = oggetto(v.file) ?? {};
  const cartelle = Array.isArray(f.cartelle)
    ? [...new Set(f.cartelle.filter((c) => typeof c === 'string' && c.length > 0 && c.length <= 400 && path.isAbsolute(c)))].slice(0, MASSIMO_CARTELLE)
    : [];
  return {
    file: { acceso: f.acceso === true, cartelle },
    bozze: { acceso: oggetto(v.bozze)?.acceso === true },
    task: { acceso: oggetto(v.task)?.acceso === true },
    cambiato: istante(v.cambiato),
  };
}

/** Le scelte come stanno nel file, pulite (senza controllare le cartelle: lo fa `applicaPermessi`). */
export function leggiPermessi(cartellaDati) {
  return sceltaPulita(cartellaDati ? leggiJson(path.join(cartellaDati, FILE_PERMESSI), null) : null);
}

/** Cambia le scelte sotto blocco: `cambia` riceve le scelte pulite e le modifica. */
export function salvaPermessi(cartellaDati, cambia, adesso = new Date()) {
  if (!cartellaDati) throw new ErroreJarvis('Manca la cartella dei dati.', { http: 500 });
  const salvate = aggiornaJson(path.join(cartellaDati, FILE_PERMESSI), {}, (prima) => {
    const scelta = sceltaPulita(prima);
    cambia(scelta);
    return { ...sceltaPulita(scelta), cambiato: adesso.toISOString() };
  });
  return sceltaPulita(salvate);
}

/**
 * Mette le scelte nella configurazione già letta (`config.permessi`, sul posto). Solo in modalità vero: in esempio
 * tutto resta spento. Le cartelle si ricontrollano ogni volta: una che non c'è più, o che nel frattempo è finita
 * dentro una zona chiusa (una configurazione cambiata), non vale.
 * @returns {object} la configurazione
 */
export function applicaPermessi(config, scelta = leggiPermessi(config?.cartellaDati), { casa } = {}) {
  if (!config) return config;
  if (config.modo !== 'vero') {
    config.permessi = permessiSpenti();
    return config;
  }
  const s = sceltaPulita(scelta);
  const cartelle = [];
  for (const c of s.file.cartelle) {
    try {
      const vera = controllaCartella(c, config, casa ? { casa } : {});
      if (!cartelle.includes(vera)) cartelle.push(vera);
    } catch {
      // non vale più: resta nel file (la pagina la mostra come non valida), il freno non la usa
    }
  }
  config.permessi = { file: { acceso: s.file.acceso, cartelle }, bozze: { ...s.bozze }, task: { ...s.task }, cambiato: s.cambiato };
  return config;
}

// ----- la pagina e i comandi ------------------------------------------------------------------------------------------

/**
 * Le scelte per la pagina «Cosa può fare»: gli interruttori, le cartelle (con quelle che non valgono più e perché), dove
 * sta il file. `null` fuori dalla modalità vero: la pagina non c'è.
 */
export function permessiPerLaPagina(config, { casa } = {}) {
  if (config?.modo !== 'vero') return null;
  const s = leggiPermessi(config.cartellaDati);
  const cartelle = s.file.cartelle.map((c) => {
    try {
      return { cartella: c, vera: controllaCartella(c, config, casa ? { casa } : {}), valida: true };
    } catch (errore) {
      return { cartella: c, valida: false, perche: errore instanceof ErroreJarvis ? errore.message : 'Non riesco a controllarla.' };
    }
  });
  return {
    file: { acceso: s.file.acceso, cartelle },
    bozze: { acceso: s.bozze.acceso },
    task: { acceso: s.task.acceso, taskManager: config.taskManager?.tipo === 'fonti' },
    cambiato: s.cambiato,
    dove: path.join(config.cartellaDati, FILE_PERMESSI),
    massimoCartelle: MASSIMO_CARTELLE,
  };
}

const FRASI_ACCESO = {
  file: 'Acceso: nelle cartelle che elenchi qui lavoro a file e programmi. Cancellare, pubblicare e scrivere in rete li faccio solo con il tuo sì.',
  bozze: 'Acceso: posso creare bozze nei servizi che leggo per te, la posta e la chat. Inviare resta tuo.',
  task: 'Acceso: posso creare task e aggiornare i tuoi. Se il cervello è già acceso, gli strumenti dei task li vede dalla prossima accensione.',
};
const FRASI_SPENTO = {
  file: 'Spento: fuori dai suoi appunti non scrivo e non lancio comandi.',
  bozze: 'Spento: le bozze le preparo solo qui nel pannello.',
  task: 'Spento: i task li leggo soltanto.',
};

/**
 * Le azioni della pagina (POST /api/permessi). Solo il pannello la chiama, con il token: il cervello non ha nessuna
 * strada per arrivarci. Torna la frase per la persona e le scelte aggiornate per la pagina.
 * - `{ azione: 'interruttore', id: 'file'|'bozze'|'task', acceso: true|false }`
 * - `{ azione: 'cartella-aggiungi', cartella: '<percorso>' }`
 * - `{ azione: 'cartella-togli', cartella: '<percorso come sta nel file>' }`
 */
export function azionePermessi(config, corpo, adesso = new Date(), { casa } = {}) {
  if (config?.modo !== 'vero') throw new ErroreJarvis('«Cosa può fare» vale solo con i tuoi dati veri.', { http: 409 });
  const c = oggetto(corpo) ?? {};
  let messaggio = '';
  if (c.azione === 'interruttore') {
    const voce = INTERRUTTORI.find((i) => i.id === c.id);
    if (!voce) throw new ErroreJarvis('Questo interruttore non c\'è: ricarica la pagina.', { http: 400 });
    if (typeof c.acceso !== 'boolean') throw new ErroreJarvis('L\'interruttore è acceso o spento.', { http: 400 });
    salvaPermessi(config.cartellaDati, (s) => { s[voce.id].acceso = c.acceso; }, adesso);
    messaggio = c.acceso ? FRASI_ACCESO[voce.id] : FRASI_SPENTO[voce.id];
    if (voce.id === 'file' && c.acceso && leggiPermessi(config.cartellaDati).file.cartelle.length === 0) {
      messaggio = 'Acceso, ma non c\'è ancora nessuna cartella: aggiungi qui sotto quelle dove posso lavorare. Finché l\'elenco è vuoto non cambia niente.';
    }
  } else if (c.azione === 'cartella-aggiungi') {
    const vera = controllaCartella(c.cartella, config, casa ? { casa } : {});
    salvaPermessi(config.cartellaDati, (s) => {
      if (s.file.cartelle.some((x) => sottoCartella(x, vera) && sottoCartella(vera, x))) throw new ErroreJarvis('Questa cartella c\'è già.', { http: 409 });
      if (s.file.cartelle.length >= MASSIMO_CARTELLE) throw new ErroreJarvis(`Ci sono già ${MASSIMO_CARTELLE} cartelle: togline una prima di aggiungerne un'altra.`, { http: 409 });
      s.file.cartelle.push(vera);
    }, adesso);
    messaggio = `Aggiunta: ${vera}.`;
  } else if (c.azione === 'cartella-togli') {
    if (typeof c.cartella !== 'string' || !c.cartella) throw new ErroreJarvis('Quale cartella? Ricarica la pagina.', { http: 400 });
    let tolta = false;
    salvaPermessi(config.cartellaDati, (s) => {
      const prima = s.file.cartelle.length;
      s.file.cartelle = s.file.cartelle.filter((x) => x !== c.cartella);
      tolta = s.file.cartelle.length < prima;
    }, adesso);
    if (!tolta) throw new ErroreJarvis('Questa cartella non c\'è più: ricarica la pagina.', { http: 404 });
    messaggio = `Tolta: ${c.cartella}. Da adesso lì non lavoro più.`;
  } else {
    throw new ErroreJarvis('Azione sconosciuta.', { http: 400 });
  }
  applicaPermessi(config, undefined, casa ? { casa } : {});
  return { ok: true, messaggio, permessi: permessiPerLaPagina(config, casa ? { casa } : {}) };
}

/**
 * Le righe per il cervello (`jarvis.mjs stato` e `jarvis.mjs permessi`): cosa può fare adesso e dove si accende
 * quello che è spento. Vuoto fuori dalla modalità vero.
 */
export function righePermessi(config) {
  if (config?.modo !== 'vero') return [];
  const p = config.permessi ?? permessiSpenti();
  const cartelle = p.file.cartelle;
  return [
    `Cosa puoi fare oltre a leggere (lo decide la persona: ${DOVE_SI_ACCENDE}; tu non lo cambi e non lo chiedi a nessun altro):`,
    p.file.acceso && cartelle.length
      ? `- Lavorare a file e programmi: ACCESO nelle cartelle ${cartelle.join(', ')}. Lì leggi, scrivi e lanci comandi, con \`cd "<cartella>" && <comando>\`. Cancellare, \`git push\`, scritture in rete e comandi sul sistema passano dal sì della persona (\`conferma\`). Chiavi e credenziali mai. Fuori da quelle cartelle resta tutto come prima.`
      : `- Lavorare a file e programmi: spento${p.file.acceso ? ' (acceso, ma senza cartelle)' : ''}. Scrivi solo in \`lavori/\` e non lanci comandi che non siano di Jarvis.`,
    p.bozze.acceso
      ? '- Preparare bozze nei suoi strumenti: ACCESO. Nei connettori scelti come fonti puoi creare o aggiornare una BOZZA (posta, chat); inviare resta negato sempre.'
      : '- Preparare bozze nei suoi strumenti: spento. Le bozze le scrivi in chat o con `fonte messaggi`.',
    p.task.acceso
      ? '- Aggiornare i suoi task: ACCESO. Nel task manager puoi creare task (`create_task`) e aggiornare i suoi (`update_task`, solo i task che hai letto con /fonti). Cancellare e commentare restano negati.'
      : '- Aggiornare i suoi task: spento. I task li leggi soltanto.',
  ];
}
