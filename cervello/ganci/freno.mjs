#!/usr/bin/env node
// Il gancio del freno. Claude Code lo lancia PRIMA di ogni strumento della sessione del cervello (anche dentro i
// sottoagenti): riceve sullo stdin, in JSON, il nome dello strumento e i suoi argomenti, e risponde se può partire.
//
// Il giudizio sta in `lib/freno.mjs`. Qui c'è il contorno: leggere, rispondere nel formato di Claude Code, gestire
// le conferme dei comandi delicati (il sì della persona dal pannello vale per quel comando preciso, una volta
// sola) e annotare quello che è stato fermato in `dati/freno.jsonl`, così la persona può vederlo.
//
// Regola di sicurezza: se qualcosa va storto (configurazione rotta, ingresso illeggibile) il gancio BLOCCA.
// Meglio un cervello fermo che un cervello senza freno.

import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { caricaConfig } from '../../lib/config.mjs';
import { registraRichiesta, usaApprovazione } from '../../lib/conferme.mjs';
import { apriDati } from '../../lib/dati.mjs';
import { ErroreJarvis } from '../../lib/errori.mjs';
import { aggiungiRiga } from '../../lib/file.mjs';
import { leggiTaskFonti } from '../../lib/fonti.mjs';
import { giudica, riassunto, zone } from '../../lib/freno.mjs';
import { segnaVita } from '../../lib/sveglia.mjs';

/**
 * Decide su una chiamata e restituisce cosa rispondere a Claude Code.
 * @param {object} evento quello che Claude Code manda sullo stdin (`tool_name`, `tool_input`, `cwd`…)
 * @param {object} config configurazione normalizzata
 * @param {{ dati?: object }} [con] lo strato dati: con lui i comandi delicati passano dalle conferme del pannello;
 *   senza, la conferma si chiede nel terminale
 * @returns {{ uscita: object|null, giudizio: object }} `uscita` è il JSON da stampare, oppure `null` per non dire niente
 */
export function decidi(evento, config, { dati } = {}) {
  // i codici dei task della persona letti dal task manager: con «Aggiornare i miei task» acceso si aggiornano solo quelli
  let mieiTask = null;
  try {
    mieiTask = dati ? leggiTaskFonti(dati).map((t) => t.codice).filter((c) => typeof c === 'string') : null;
  } catch {
    mieiTask = null;
  }
  const giudizio = giudica({ strumento: evento.tool_name, ingresso: evento.tool_input, cartella: evento.cwd }, zone(config, { mieiTask }));
  const risposta = (decisione, motivo) => ({
    hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: decisione, permissionDecisionReason: motivo },
  });
  if (giudizio.esito === 'nega') return { giudizio, uscita: risposta('deny', giudizio.motivo) };
  if (giudizio.esito === 'permetti') return { giudizio, uscita: risposta('allow', 'Nell\'elenco delle cose permesse da Jarvis SBK.') };
  if (giudizio.esito !== 'conferma') return { giudizio, uscita: null };

  // un comando delicato: parte solo con il sì della persona
  if (!dati) return { giudizio, uscita: risposta('ask', `Jarvis SBK: è ${giudizio.motivo}. Parte solo se dici di sì.`) };
  const comando = String(evento.tool_input?.command ?? '');
  const cartella = typeof evento.cwd === 'string' && evento.cwd ? evento.cwd : process.cwd();
  if (usaApprovazione(dati, { comando, cartella })) {
    return { giudizio: { ...giudizio, esito: 'confermato' }, uscita: risposta('allow', 'Confermato dalla persona dal pannello: passa questa volta sola.') };
  }
  let richiesta;
  try {
    richiesta = registraRichiesta(dati, { comando, cartella, strumento: evento.tool_name, perche: giudizio.motivo });
  } catch (errore) {
    if (!(errore instanceof ErroreJarvis)) throw errore;
    return { giudizio: { ...giudizio, esito: 'nega', motivo: errore.message }, uscita: risposta('deny', `${errore.message} Spezzalo in comandi più corti.`) };
  }
  return {
    giudizio: { ...giudizio, richiesta: richiesta.id },
    uscita: risposta(
      'deny',
      `Questo comando è ${giudizio.motivo}: parte solo con il sì della persona, dato dal pannello. ` +
        `Chiedilo con: node ../jarvis.mjs conferma ${richiesta.id} "<cosa fa questo comando e perché serve, in parole semplici>". ` +
        'Poi vai avanti con altro: la risposta ti arriva come ordine. Se è sì, rilancia lo stesso identico comando dalla stessa cartella: passa una volta sola, entro 30 minuti.',
    ),
  };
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
  const { uscita, giudizio } = decidi(evento, config, { dati: apriDati(config.cartellaDati) });
  // un segno di vita per il pannello: il cervello sta lavorando (lib/sveglia.mjs). Solo l'ora, niente dello strumento
  try {
    segnaVita(apriDati(config.cartellaDati));
  } catch {
    // è un di più: la decisione vale lo stesso
  }
  if (['nega', 'conferma', 'confermato'].includes(giudizio.esito)) {
    // Fra queste righe c'è anche la prova del freno: è da lì che il sistema sa che il gancio è attivo. Se non si
    // riesce a scriverla la decisione vale lo stesso, ma la prova non risulta e le fonti non partono: il lato sicuro.
    try {
      aggiungiRiga(path.join(config.cartellaDati, 'freno.jsonl'), {
        quando: new Date().toISOString(),
        esito: giudizio.esito,
        cosa: riassunto(evento.tool_name, evento.tool_input),
        motivo: giudizio.motivo,
        ...(giudizio.prova ? { prova: true } : {}),
        ...(giudizio.richiesta ? { richiesta: giudizio.richiesta } : {}),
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
