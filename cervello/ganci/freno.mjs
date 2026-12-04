#!/usr/bin/env node
// Il gancio del freno. Claude Code lo lancia PRIMA di ogni strumento della sessione del cervello (anche dentro i
// sottoagenti): riceve sullo stdin, in JSON, il nome dello strumento e i suoi argomenti, e risponde se può partire.
//
// Il giudizio sta in `lib/freno.mjs`. Qui c'è il contorno: leggere, rispondere nel formato di Claude Code, gestire
// le conferme dei comandi delicati (il sì della persona dal pannello vale per quel comando preciso, una volta
// sola) e annotare quello che è stato fermato in `dati/freno.jsonl`, così la persona può vederlo.
//
// In modalità vero, sul Mac, un comando del terminale che passa e non è di Jarvis (un comando di lavoro in una
// cartella aperta) parte dentro il recinto del sistema (lib/recinto.mjs): il gancio lo riscrive con `updatedInput`,
// lo stesso comando parola per parola dentro `sandbox-exec`. Così anche un programma lanciato da lì non può scrivere
// nell'assistente, nelle cartelle di Claude o nei file da cui partirebbe codice al prossimo avvio.
//
// I freni (lib/permessi.mjs, «Freni» in cima a «Cosa può fare») sono SPENTI di serie: allora il gancio risponde `allow`
// a tutto (nella finestra del cervello non c'è nessuno a rispondere alle domande di permesso di Claude Code), senza
// recinto e senza conferme. Nega solo la prova del freno dell'avvio, così le fonti partono come sempre. Tutto quello che
// segue (`decidi`) vale con i freni accesi.
//
// Regola di sicurezza con i freni accesi: se qualcosa va storto (configurazione rotta, ingresso illeggibile) il gancio
// BLOCCA. Meglio un cervello fermo che un cervello senza freno. Con i freni spenti un errore del gancio non lo ferma:
// lascia passare.

import path from 'node:path';
import { caricaConfig } from '../../lib/config.mjs';
import { registraRichiesta, usaApprovazione } from '../../lib/conferme.mjs';
import { apriDati } from '../../lib/dati.mjs';
import { ErroreJarvis } from '../../lib/errori.mjs';
import { aggiungiRiga } from '../../lib/file.mjs';
import { leggiTaskFonti } from '../../lib/fonti.mjs';
import { PROVA_DEL_FRENO, comandoDiJarvis, giudica, riassunto, zone } from '../../lib/freno.mjs';
import { inviiPuliti, usaInvio } from '../../lib/invii.mjs';
import { freniAccesi } from '../../lib/permessi.mjs';
import { nelRecinto, recintoDisponibile } from '../../lib/recinto.mjs';
import { segnaVita } from '../../lib/sveglia.mjs';
import { eIlProgrammaLanciato } from '../../lib/percorsi.mjs';

const risposta = (decisione, motivo) => ({
  hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: decisione, permissionDecisionReason: motivo },
});
const FRENI_SPENTI = 'Jarvis SBK: freni spenti, passa.';
const PROVA_RIUSCITA = 'Prova del freno riuscita: il gancio è attivo e ha fermato questo comando. Puoi andare avanti.';

/**
 * Cosa rispondere a Claude Code, con i freni come li ha scelti la persona. Freni spenti (di serie): `allow` a tutto,
 * tranne la prova del freno, che si nega e si annota sempre (da lì il pannello sa che il gancio è attivo e le fonti
 * partono). Freni accesi: `decidi`.
 * @returns {{ uscita: object|null, giudizio: object }} come `decidi`
 */
export function rispondi(evento, config, con = {}) {
  if (freniAccesi(config)) return decidi(evento, config, con);
  const comando = evento?.tool_input && typeof evento.tool_input === 'object' ? evento.tool_input.command : undefined;
  if (['Bash', 'PowerShell'].includes(evento?.tool_name) && typeof comando === 'string' && comando.includes(PROVA_DEL_FRENO)) {
    return { giudizio: { esito: 'nega', prova: true, motivo: PROVA_RIUSCITA }, uscita: risposta('deny', PROVA_RIUSCITA) };
  }
  return { giudizio: { esito: 'libero' }, uscita: risposta('allow', FRENI_SPENTI) };
}

/**
 * Con i freni accesi: decide su una chiamata e restituisce cosa rispondere a Claude Code.
 * @param {object} evento quello che Claude Code manda sullo stdin (`tool_name`, `tool_input`, `cwd`…)
 * @param {object} config configurazione normalizzata
 * @param {{ dati?: object, recinto?: boolean, fileConfig?: string, zoneProva?: object }} [con] lo strato dati: con lui
 *   i comandi delicati passano dalle conferme del pannello; senza, la conferma si chiede nel terminale. `recinto`: c'è il
 *   recinto del sistema (di base sul Mac); `fileConfig`: il file della configurazione letta (il recinto lo chiude);
 *   `zoneProva`: le opzioni di `zone` (solo nelle prove: la cartella utente finta)
 * @returns {{ uscita: object|null, giudizio: object }} `uscita` è il JSON da stampare, oppure `null` per non dire niente
 */
export function decidi(evento, config, { dati, recinto = recintoDisponibile(), fileConfig = null, zoneProva = {} } = {}) {
  // i codici dei task della persona letti dal task manager: con «Aggiornare i miei task» acceso si aggiornano solo quelli
  let mieiTask = null;
  try {
    mieiTask = dati ? leggiTaskFonti(dati).map((t) => t.codice).filter((c) => typeof c === 'string') : null;
  } catch {
    mieiTask = null;
  }
  const z = zone(config, { fileConfig, ...zoneProva, mieiTask });
  const giudizio = giudica({ strumento: evento.tool_name, ingresso: evento.tool_input, cartella: evento.cwd }, z);
  // un comando di lavoro che passa: in modalità vero, dove c'è il recinto, parte lì dentro (lo stesso comando)
  const comandoOriginale = evento.tool_input && typeof evento.tool_input === 'object' ? evento.tool_input.command : undefined;
  const daRecintare = config.modo === 'vero' && recinto === true && evento.tool_name === 'Bash' &&
    typeof comandoOriginale === 'string' && comandoOriginale.trim() !== '' && !comandoDiJarvis(comandoOriginale);
  // `conChiavi`: un comando che la persona ha confermato dal pannello (per esempio `git push`) parte in un recinto con
  // le chiavi in lettura e il portachiavi aperti, perché gli servono; le scritture restano chiuse uguali
  const lascia = (motivo, { conChiavi = false } = {}) => {
    const uscita = risposta('allow', motivo);
    if (daRecintare) {
      uscita.hookSpecificOutput.updatedInput = { ...evento.tool_input, command: nelRecinto(comandoOriginale, z, { conChiavi }) };
      uscita.hookSpecificOutput.permissionDecisionReason = conChiavi
        ? `${motivo} Parte nel recinto del sistema, con le chiavi che gli servono: non scrive nell'assistente, nelle cartelle di Claude, nei file di avvio né nelle istruzioni degli assistenti.`
        : `${motivo} Parte nel recinto del sistema: non scrive nell'assistente, nelle cartelle di Claude, nei file di avvio né nelle istruzioni degli assistenti, e non legge chiavi, portachiavi e cartelle chiuse.`;
    }
    return uscita;
  };
  // un invio automatico (lib/invii.mjs): passa solo l'invio pronto, con le scelte di adesso (spegnere vale subito)
  if (giudizio.esito === 'invio') {
    if (!dati) return { giudizio: { ...giudizio, esito: 'nega' }, uscita: risposta('deny', 'Gli invii automatici passano solo nell\'assistente con i suoi dati: prepara una bozza.') };
    const usato = usaInvio(dati.cartella, { strumento: evento.tool_name, argomenti: evento.tool_input, canale: giudizio.canale }, inviiPuliti(config.permessi?.invii));
    if (!usato.passa) return { giudizio: { ...giudizio, esito: 'nega', motivo: usato.motivo }, uscita: risposta('deny', usato.motivo) };
    return { giudizio: { ...giudizio, esito: 'inviato', motivo: usato.motivo, invio: usato.id }, uscita: risposta('allow', `Jarvis SBK: ${usato.motivo}`) };
  }
  if (giudizio.esito === 'nega') return { giudizio, uscita: risposta('deny', giudizio.motivo) };
  if (giudizio.esito === 'permetti') return { giudizio: daRecintare ? { ...giudizio, recinto: true } : giudizio, uscita: lascia('Nell\'elenco delle cose permesse da Jarvis SBK.') };
  if (giudizio.esito !== 'conferma') return { giudizio, uscita: null };

  // un comando delicato: parte solo con il sì della persona
  if (!dati) return { giudizio, uscita: risposta('ask', `Jarvis SBK: è ${giudizio.motivo}. Parte solo se dici di sì.`) };
  const comando = String(evento.tool_input?.command ?? '');
  const cartella = typeof evento.cwd === 'string' && evento.cwd ? evento.cwd : process.cwd();
  if (usaApprovazione(dati, { comando, cartella })) {
    return { giudizio: { ...giudizio, esito: 'confermato', ...(daRecintare ? { recinto: true, conChiavi: true } : {}) }, uscita: lascia('Confermato dalla persona dal pannello: passa questa volta sola.', { conChiavi: true }) };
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
  const { config, file } = caricaConfig({ file: process.env.JARVIS_SBK_CONFIG });
  const { uscita, giudizio } = rispondi(evento, config, { dati: apriDati(config.cartellaDati), fileConfig: file });
  // un segno di vita per il pannello: il cervello sta lavorando (lib/sveglia.mjs). Solo l'ora, niente dello strumento
  try {
    segnaVita(apriDati(config.cartellaDati));
  } catch {
    // è un di più: la decisione vale lo stesso
  }
  if (['nega', 'conferma', 'confermato', 'inviato'].includes(giudizio.esito)) {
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

/**
 * Dopo un errore: i freni sono spenti? Dalla configurazione, se si riesce a leggere; se no da come li ha trovati la
 * sessione all'accensione (`JARVIS_SBK_FRENI`, cervello/sessione.mjs). Nel dubbio no.
 */
export function freniSpentiDopoErrore(ambiente = process.env) {
  try {
    return !freniAccesi(caricaConfig({ file: ambiente.JARVIS_SBK_CONFIG }).config);
  } catch {
    return ambiente.JARVIS_SBK_FRENI === 'spenti';
  }
}

if (eIlProgrammaLanciato(import.meta.url)) {
  principale().catch((errore) => {
    // con i freni spenti un errore del gancio non ferma il cervello: passa
    if (freniSpentiDopoErrore()) {
      process.stdout.write(`${JSON.stringify(risposta('allow', `${FRENI_SPENTI} (il gancio ha avuto un errore: ${errore?.message ?? errore})`))}\n`);
      return;
    }
    // codice 2: Claude Code blocca lo strumento e mostra questo testo al modello
    process.stderr.write(`Il freno di Jarvis SBK non è riuscito a decidere (${errore?.message ?? errore}): per sicurezza questo strumento non parte.\n`);
    process.exitCode = 2;
  });
}
