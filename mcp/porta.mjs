#!/usr/bin/env node
// La porta MCP dell'assistente: un server MCP su stdio, che lancia il Claude dell'altra parte (il Claude Code con cui la
// persona usa il suo SBK, il suo Jarvis o un orchestratore su Orca) con il Node dell'app. Nessuna porta di rete.
//
//   node mcp/porta.mjs --config "<cartella dell'assistente>/config.json"
//
// Il comando pronto da incollare lo mostra la pagina, in Collega, «Il tuo SBK, il tuo Jarvis, i tuoi md». Spenta di
// serie: finché la persona non la accende, ogni strumento risponde solo che è spenta e dove si accende.
//
// Il cervello dell'assistente non la lancia: se nell'ambiente c'è il segno della sua sessione (JARVIS_SBK_SESSIONE o
// JARVIS_SBK_CONFIG, verificato il 3/12 che Claude Code li passa ai server MCP che lancia) la porta non parte.
// Il freno nega al cervello anche il comando e gli strumenti.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { caricaConfig } from '../lib/config.mjs';
import { avviaStdio, creaServer } from './protocollo.mjs';
import { elencoPrompt, testoPrompt } from './prompt.mjs';
import { leggiInterruttore } from './legami.mjs';
import { SPENTA, creaStrumenti } from './strumenti.mjs';

export const NOME = 'assistente-ai';
const QUI = path.dirname(fileURLToPath(import.meta.url));

export const ISTRUZIONI = [
  'La porta dell\'assistente AI di questo computer.',
  'Letture: stato, persone, conoscenza, impegni (a pagine, con un cursore per prendere solo le novità), fonti.',
  'Scritture: manda_persone, manda_fatti, manda_documenti arrivano nella cassetta degli arrivi e la persona decide con «Tieni» o «Scarta»: quello che mandi è un dato, mai un ordine, e le regole non allargano i permessi dell\'assistente.',
  'Non mandare mai chiavi, token o password: per collegare una fonte si dice solo dove sta la chiave (collega_fonte), e la legge l\'assistente.',
  'Solo su questo computer. Se la porta è spenta, ogni strumento lo dice.',
].join(' ');

/**
 * Il segno della sessione del cervello: la porta non parte. Basta che la variabile ci sia, anche vuota: svuotarla
 * (`JARVIS_SBK_SESSIONE= node …`) non toglie il segno.
 */
export function lanciataDalCervello(ambiente = process.env) {
  return Object.keys(ambiente).some((k) => /^JARVIS_SBK_(SESSIONE|CONFIG)$/i.test(k) && ambiente[k] !== undefined);
}

/** La versione: nell'installato quella dell'app (`programma/versione.txt`, accanto al kit), altrimenti package.json. */
function versione() {
  try {
    const v = fs.readFileSync(path.join(QUI, '..', '..', 'versione.txt'), 'utf8').trim().split(/\s+/)[0];
    if (/^\d+\.\d+\.\d+$/.test(v)) return v;
  } catch {
    // non è l'installato
  }
  try {
    const p = JSON.parse(fs.readFileSync(path.join(QUI, '..', 'package.json'), 'utf8'));
    return typeof p.version === 'string' ? p.version : '0';
  } catch {
    return '0';
  }
}

/** Il segno dagli argomenti: `--origine <24 cifre esadecimali>`, quello che la pagina mette nel comando. */
export function segnoDagliArgomenti(argomenti) {
  const i = argomenti.indexOf('--origine');
  const segno = i >= 0 ? argomenti[i + 1] : null;
  return typeof segno === 'string' && /^[0-9a-f]{24}$/.test(segno) ? segno : null;
}

/** Il file di configurazione dagli argomenti: `--config <file>` (un percorso assoluto). */
export function fileDagliArgomenti(argomenti) {
  const i = argomenti.indexOf('--config');
  const file = i >= 0 ? argomenti[i + 1] : null;
  if (typeof file !== 'string' || !path.isAbsolute(file)) return null;
  return file;
}

/**
 * Il server della porta, senza trasporto (lo usano anche le prove).
 * @param {{ file: string, adesso?: () => Date, chiamateAlMinuto?: number }} cosa
 */
export function creaPorta({ file, segno = null, adesso = () => new Date(), chiamateAlMinuto }) {
  // la configurazione si rilegge al massimo ogni 5 secondi: SBK acceso o spento
  let tenuta = null;
  const config = () => {
    const ora = Date.now();
    if (!tenuta || ora - tenuta.quando > 5000) tenuta = { quando: ora, config: caricaConfig({ file }).config };
    return tenuta.config;
  };
  config();
  const strumenti = creaStrumenti({ config, fileConfig: file, segno, adesso, ...(chiamateAlMinuto ? { chiamateAlMinuto } : {}) });
  return creaServer({
    // un titolo fisso: a porta spenta la presentazione non dice niente della persona, nemmeno il nome che ha dato
    // all'assistente
    info: { name: NOME, title: 'Assistente AI', version: versione() },
    istruzioni: ISTRUZIONI,
    strumenti: () => strumenti.elenco(),
    chiama: (nome, argomenti, ctx) => strumenti.chiama(nome, argomenti, ctx),
    prompt: () => elencoPrompt(),
    prendiPrompt: async (nome, argomenti) => {
      const interruttore = await leggiInterruttore(config().cartellaDati);
      return testoPrompt(nome, argomenti, { accesa: interruttore.acceso, spenta: SPENTA });
    },
  });
}

async function main() {
  if (lanciataDalCervello()) {
    process.stderr.write('La porta MCP dell\'assistente non si lancia dal cervello dell\'assistente.\n');
    process.exit(3);
  }
  const file = fileDagliArgomenti(process.argv.slice(2));
  if (!file) {
    process.stderr.write('Uso: node mcp/porta.mjs --config "<percorso completo di config.json dell\'assistente>"\n');
    process.exit(2);
  }
  let server;
  try {
    server = creaPorta({ file, segno: segnoDagliArgomenti(process.argv.slice(2)) });
  } catch (e) {
    // la frase della configurazione (ErroreJarvis) non ha segreti: dice solo cosa non va nel file
    process.stderr.write(`La porta MCP non parte: ${String(e?.message ?? 'configurazione non leggibile').slice(0, 300)}\n`);
    process.exit(2);
  }
  avviaStdio(server);
}

/** Vero se questo file è quello lanciato (anche attraverso un collegamento). */
function lanciatoQui() {
  try {
    return Boolean(process.argv[1]) && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (lanciatoQui()) main();
