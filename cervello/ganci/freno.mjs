#!/usr/bin/env node
// Il gancio del freno. Claude Code lo lancia PRIMA di ogni strumento della sessione del cervello (anche dentro i
// sottoagenti): riceve sullo stdin, in JSON, il nome dello strumento e i suoi argomenti, e risponde se può partire.
//
// Il giudizio sta in `lib/freno.mjs`. Qui c'è solo il contorno: leggere, rispondere nel formato di Claude Code,
// e annotare quello che è stato negato in `dati/freno.jsonl`, così la persona può vedere cosa il freno ha fermato.
//
// Regola di sicurezza: se qualcosa va storto (configurazione rotta, ingresso illeggibile) il gancio BLOCCA.
// Meglio un cervello fermo che un cervello senza freno.

import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { caricaConfig } from '../../lib/config.mjs';
import { aggiungiRiga } from '../../lib/file.mjs';
import { giudica, riassunto, zone } from '../../lib/freno.mjs';

/**
 * Decide su una chiamata e restituisce cosa rispondere a Claude Code.
 * @param {object} evento quello che Claude Code manda sullo stdin (`tool_name`, `tool_input`, `cwd`…)
 * @param {object} config configurazione normalizzata
 * @returns {{ uscita: object|null, giudizio: object }} `uscita` è il JSON da stampare, oppure `null` per non dire niente
 */
export function decidi(evento, config) {
  const giudizio = giudica({ strumento: evento.tool_name, ingresso: evento.tool_input, cartella: evento.cwd }, zone(config));
  const risposta = (decisione, motivo) => ({
    hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: decisione, permissionDecisionReason: motivo },
  });
  if (giudizio.esito === 'nega') return { giudizio, uscita: risposta('deny', giudizio.motivo) };
  if (giudizio.esito === 'permetti') return { giudizio, uscita: risposta('allow', 'Nell\'elenco delle cose permesse da Jarvis SBK.') };
  if (giudizio.esito === 'conferma') {
    // un comando delicato: la conferma la dà la persona nel terminale, con scritto perché
    return { giudizio, uscita: risposta('ask', `Jarvis SBK: è ${giudizio.motivo}. Parte solo se dici di sì.`) };
  }
  return { giudizio, uscita: null };
}

async function leggiStdin() {
  const pezzi = [];
  for await (const pezzo of process.stdin) pezzi.push(pezzo);
  return Buffer.concat(pezzi).toString('utf8');
}

async function principale() {
  const evento = JSON.parse(await leggiStdin());
  if (!evento || typeof evento !== 'object' || typeof evento.tool_name !== 'string') throw new Error('ingresso senza il nome dello strumento');
  const { config } = caricaConfig({ file: process.env.JARVIS_SBK_CONFIG });
  const { uscita, giudizio } = decidi(evento, config);
  if (giudizio.esito === 'nega' || giudizio.esito === 'conferma') {
    // Fra queste righe c'è anche la prova del freno: è da lì che il sistema sa che il gancio è attivo. Se non si
    // riesce a scriverla la decisione vale lo stesso, ma la prova non risulta e le fonti non partono: il lato sicuro.
    try {
      aggiungiRiga(path.join(config.cartellaDati, 'freno.jsonl'), {
        quando: new Date().toISOString(),
        esito: giudizio.esito,
        cosa: riassunto(evento.tool_name, evento.tool_input),
        motivo: giudizio.motivo,
        ...(giudizio.prova ? { prova: true } : {}),
      });
    } catch {
      // il registro è un di più: se non si riesce a scrivere, la decisione vale lo stesso
    }
  }
  if (uscita) process.stdout.write(`${JSON.stringify(uscita)}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  principale().catch((errore) => {
    // codice 2: Claude Code blocca lo strumento e mostra questo testo al modello
    process.stderr.write(`Il freno di Jarvis SBK non è riuscito a decidere (${errore?.message ?? errore}): per sicurezza questo strumento non parte.\n`);
    process.exitCode = 2;
  });
}
