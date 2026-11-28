// L'installazione di Jarvis SBK su un computer nuovo (fetta 6 del piano: il kit per chiunque). Non installa niente e
// non lancia niente: guarda quali programmi ci sono (con `trovaProgramma`, la stessa ricerca che usa il cervello per
// lanciare Claude Code: cerca i file, non li esegue; niente Claude vero, niente Docker acceso), dice cosa manca e come
// si installa (lo fa la persona, se vuole), e prepara la configurazione della modalità vero da
// `config.vero.esempio.json` con il nome della persona. Una configurazione che c'è già non si tocca mai. Niente
// all'avvio del computer.

import fs from 'node:fs';
import path from 'node:path';
import { ErroreJarvis } from './errori.mjs';
import { trovaProgramma } from './programmi.mjs';

const GUIDA = (cosa) => `installa ${cosa} dalla sua guida per il tuo sistema`;

/** I programmi che contano, con a cosa servono e come si installano (il comando lo lancia la persona). */
export const PROGRAMMI = [
  { chiave: 'claude', nome: 'Claude Code', serve: 'il cervello: legge le fonti e prepara brief e bozze', obbligatorio: true,
    comeFare: { win32: GUIDA('Claude Code') + ', poi fai il login con il tuo account', darwin: GUIDA('Claude Code') + ', poi fai il login con il tuo account', linux: GUIDA('Claude Code') + ', poi fai il login con il tuo account' } },
  { chiave: 'gh', nome: 'GitHub CLI (gh)', serve: 'le PR nel pannello, in sola lettura', obbligatorio: false,
    comeFare: { win32: 'winget install GitHub.cli', darwin: 'brew install gh', linux: GUIDA('GitHub CLI') } },
  { chiave: 'docker', nome: 'Docker', serve: 'SBK nel container senza rete (in alternativa SBK gira sul PC con Python)', obbligatorio: false,
    comeFare: { win32: GUIDA('Docker Desktop'), darwin: GUIDA('Docker Desktop'), linux: GUIDA('Docker') } },
  { chiave: 'uv', nome: 'uv (Python per SBK)', serve: 'SBK sul PC senza Docker', obbligatorio: false,
    comeFare: { win32: 'winget install astral-sh.uv', darwin: 'brew install uv', linux: GUIDA('uv') } },
];

const NODE_MINIMO = 22;
const COME_NODE = { win32: 'winget install OpenJS.NodeJS.LTS', darwin: 'brew install node', linux: GUIDA('Node') };
const comeFare = (voci, sistema) => voci[sistema] ?? voci.linux;

/**
 * I controlli di questo computer. Funzione pura: la versione di Node e la ricerca dei programmi le dà chi chiama.
 * Node non si cerca: è quello che sta girando.
 * @param {{ versioneNode: string, cerca: (nome: string) => string|null, sistema?: string }} cosa
 * @returns {{ chiave, nome, ok: boolean, obbligatorio: boolean, dettaglio: string, comeFare: string|null }[]}
 */
export function controlli({ versioneNode, cerca, sistema = process.platform }) {
  const versione = String(versioneNode).replace(/^v/, '');
  const maggiore = Number(versione.split('.')[0]);
  const esito = [{
    chiave: 'node', nome: 'Node', obbligatorio: true, ok: Number.isInteger(maggiore) && maggiore >= NODE_MINIMO,
    dettaglio: `${versione} (serve almeno la ${NODE_MINIMO})`, comeFare: comeFare(COME_NODE, sistema),
  }];
  for (const p of PROGRAMMI) {
    const trovato = cerca(p.chiave);
    esito.push({
      chiave: p.chiave, nome: p.nome, obbligatorio: p.obbligatorio, ok: Boolean(trovato),
      dettaglio: `${trovato ? 'trovato' : 'non trovato'} (serve per ${p.serve})`,
      comeFare: comeFare(p.comeFare, sistema),
    });
  }
  return esito.map((c) => (c.ok ? { ...c, comeFare: null } : c));
}

/** Il nome della persona, pulito; un errore se non va bene (vuoto, troppo lungo, caratteri di controllo, un'opzione). */
export function nomePulito(nome) {
  const pulito = typeof nome === 'string' ? nome.replace(/\s+/g, ' ').trim() : '';
  if (!pulito || pulito.length > 40 || pulito.startsWith('-') || /[<>{}"\\\p{Cc}\p{Cf}]/u.test(pulito)) {
    throw new ErroreJarvis('Il nome va scritto così: --nome "Nome Cognome" (al massimo 40 caratteri, senza simboli).', { codice: 2 });
  }
  return pulito;
}

/** La configurazione della modalità vero di partenza: l'esempio con il nome della persona. Funzione pura. */
export function configurazioneIniziale(esempio, { nome }) {
  if (!esempio || typeof esempio !== 'object' || esempio.modo !== 'vero') throw new ErroreJarvis('L\'esempio della configurazione vero non è nella forma attesa.');
  return { ...esempio, persona: nomePulito(nome) };
}

/** Vero se al percorso c'è già qualcosa, anche un collegamento che punta a un file che non c'è. */
function cEGia(percorso) {
  try {
    fs.lstatSync(percorso);
    return true;
  } catch {
    return false;
  }
}

/**
 * L'installazione: i controlli e, con `crea`, la configurazione vero (solo se non c'è). Non installa niente.
 * @param {{ radice: string, crea?: boolean, nome?: string|null, versioneNode?: string, cerca?: (nome) => string|null, sistema?: string }} cosa
 * @returns {{ righe: string[], creata: boolean, manca: string[] }}
 */
export function installa({ radice, crea = false, nome = null, versioneNode = process.version, cerca = (n) => trovaProgramma(n), sistema = process.platform }) {
  const esiti = controlli({ versioneNode, cerca, sistema });
  const righe = ['Controlli per Jarvis SBK su questo computer (non installo niente: i comandi li lanci tu, se vuoi):'];
  for (const c of esiti) {
    const segno = c.ok ? 'ok' : c.obbligatorio ? 'MANCA' : 'manca';
    righe.push(`- ${segno} · ${c.nome}: ${c.dettaglio}${c.comeFare ? `. Per installarlo: ${c.comeFare}` : ''}`);
  }
  const manca = esiti.filter((c) => !c.ok && c.obbligatorio).map((c) => c.nome);

  const fileVero = path.join(radice, 'config.vero.json');
  const fileEsempio = path.join(radice, 'config.vero.esempio.json');
  let creata = false;
  righe.push('');
  if (cEGia(fileVero)) {
    righe.push('Configurazione della modalità vero: config.vero.json c\'è già. Non la tocco.');
  } else if (!crea) {
    righe.push('Configurazione della modalità vero: config.vero.json non c\'è. Con «node jarvis.mjs installa --nome "Nome Cognome" --crea» la preparo da config.vero.esempio.json.');
  } else {
    let esempio;
    try {
      esempio = JSON.parse(fs.readFileSync(fileEsempio, 'utf8').replace(/^\uFEFF/, ''));
    } catch {
      throw new ErroreJarvis('Non riesco a leggere config.vero.esempio.json nella cartella del progetto.');
    }
    const iniziale = configurazioneIniziale(esempio, { nome });
    // «wx»: se nel frattempo qualcuno l'ha creata, non si sovrascrive
    try {
      fs.writeFileSync(fileVero, `${JSON.stringify(iniziale, null, 2)}\n`, { flag: 'wx' });
    } catch (errore) {
      if (errore.code === 'EEXIST') throw new ErroreJarvis('config.vero.json è comparsa adesso: non la tocco.');
      throw new ErroreJarvis('Non riesco a scrivere config.vero.json nella cartella del progetto.');
    }
    creata = true;
    righe.push(`Configurazione della modalità vero: config.vero.json preparata da config.vero.esempio.json, a nome di «${iniziale.persona}». SBK resta spento («sbk.tipo: nessuno»): si collega dopo, dal README.`);
  }

  righe.push('', 'Dopo:');
  if (manca.length) righe.push(`- prima installa ${manca.join(' e ')};`);
  righe.push(
    '- in Claude Code collega i connettori che vuoi leggere (Slack, Gmail, Calendario…): solo lettura, il freno nega il resto;',
    '- scrivi in config.vero.json i nomi dei connettori in «fonti.connettori» e quelli degli strumenti che scrivono in «fonti.strumentiNegati» (vedi README, «La modalità vero»);',
    '- se la tua azienda ti dà un profilo con le sue fonti, scrivi dove sta in «organizzazione» (vedi README, «Il profilo dell\'organizzazione»);',
    '- accendi: «node avvia.mjs --vero». Niente parte all\'avvio del computer, se non lo chiedi tu.',
  );
  return { righe, creata, manca };
}
