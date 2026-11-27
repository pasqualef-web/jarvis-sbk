// SOSTITUTO DI PROVA di SBK. Non è SBK e non ne contiene il codice: risponde agli stessi comandi su dati di esempio inventati.
//
// prepara.mjs: genera la cartella dati a livelli (L0, L1, L2, L3) con il mondo di esempio.
// Uso: node sbk-finto/prepara.mjs --dati <cartella> [--adesso <ISO>]
// Da un altro modulo: import { prepara } from './prepara.mjs'; prepara({ dati, adesso }).
// Importato non esegue niente e non chiude il processo: gli errori di rifiuto arrivano come eccezioni.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { FONTI, creaMondo } from './mondo.mjs';

/** Il file che dice «questa cartella è del sostituto di prova»: senza, una cartella non vuota non si tocca. */
export const SEGNAPOSTO = 'SOSTITUTO-DI-PROVA.txt';

/** Le sole sottocartelle che `prepara` cancella e rigenera. */
export const SOTTOCARTELLE = [...FONTI, 'enriched', 'exports', 'l3', 'knowledge'];

const TESTO_SEGNAPOSTO = [
  'SOSTITUTO DI PROVA di SBK.',
  'Non è SBK e non ne contiene il codice: questa cartella contiene solo dati di esempio inventati.',
  '',
  "L'ha generata sbk-finto/prepara.mjs, che a ogni giro cancella e riscrive queste sottocartelle:",
  SOTTOCARTELLE.join(', '),
  '',
  'Finché questo file è qui, prepara.mjs considera la cartella sua. Non metterci dati veri.',
  '',
].join('\n');

const USO = 'Uso: node sbk-finto/prepara.mjs --dati <cartella> [--adesso <ISO>]';

/** Un rifiuto: la cartella non è stata toccata. `codice` è il codice d'uscita da riga di comando. */
export class Rifiuto extends Error {
  constructor(messaggio, codice = 2) {
    super(messaggio);
    this.name = 'Rifiuto';
    this.codice = codice;
  }
}

/**
 * Dice se una cartella dati non si può usare, senza toccare il disco in scrittura.
 * @returns {'mancante'|'riservata'|null} `mancante` se non è indicata; `riservata` se è (o sta dentro) una cartella
 *   di nome `.sbk-data` nella home dell'utente, cioè il posto dei dati di SBK vero; `null` se va bene.
 */
export function motivoRifiutoCartella(cartella) {
  if (typeof cartella !== 'string' || cartella.trim() === '') return 'mancante';
  // Si guardano sia i percorsi come sono scritti sia quelli reali (collegamenti risolti), se esistono.
  const conReale = (percorso) => {
    try {
      return [percorso, fs.realpathSync(percorso)];
    } catch {
      return [percorso];
    }
  };
  for (const casa of conReale(path.resolve(os.homedir()))) {
    for (const assoluta of conReale(path.resolve(cartella))) {
      const relativa = path.relative(casa, assoluta);
      const fuori = relativa === '..' || relativa.startsWith(`..${path.sep}`) || path.isAbsolute(relativa);
      const dentroCasa = relativa !== '' && !fuori;
      if (dentroCasa && relativa.split(path.sep).some((pezzo) => pezzo.toLowerCase() === '.sbk-data')) return 'riservata';
    }
  }
  return null;
}

/** Vero se il modulo con questo `import.meta.url` è il file lanciato da riga di comando (e non un import). */
export function lanciatoDirettamente(urlDelModulo) {
  const lanciato = process.argv[1];
  if (!lanciato) return false;
  let reale = path.resolve(lanciato);
  try {
    reale = fs.realpathSync(reale);
  } catch {
    // resta il percorso così com'è
  }
  const urlLanciato = pathToFileURL(reale).href;
  // Su Windows la lettera del disco e i nomi possono arrivare con maiuscole diverse.
  return process.platform === 'win32' ? urlLanciato.toLowerCase() === urlDelModulo.toLowerCase() : urlLanciato === urlDelModulo;
}

/**
 * Genera la cartella dati di prova.
 * @param {object} opzioni
 * @param {string} opzioni.dati la cartella da generare (obbligatoria)
 * @param {Date|string} [opzioni.adesso] l'ancora del mondo; di base l'ora corrente
 * @returns {{ dati: string, ancora: string, oggi: string, file: number }}
 * @throws {Rifiuto} quando la cartella non si può usare: in quel caso non è stato toccato niente
 */
export function prepara({ dati, adesso } = {}) {
  const motivo = motivoRifiutoCartella(dati);
  if (motivo === 'mancante') throw new Rifiuto(`Cartella dati non indicata. ${USO}`);
  const cartella = path.resolve(dati);
  if (motivo === 'riservata') {
    throw new Rifiuto(`Mi rifiuto di usare ${cartella}: «.sbk-data» nella home è il posto dei dati di SBK vero.`);
  }

  const ancora = adesso === undefined || adesso === null ? new Date() : new Date(adesso);
  if (Number.isNaN(ancora.getTime())) throw new Rifiuto(`Data non valida per l'ancora: «${String(adesso)}». Serve una data ISO.`);

  if (fs.existsSync(cartella)) {
    if (!fs.statSync(cartella).isDirectory()) throw new Rifiuto(`Mi rifiuto di usare ${cartella}: esiste e non è una cartella.`);
    const contenuto = fs.readdirSync(cartella);
    if (contenuto.length > 0 && !contenuto.includes(SEGNAPOSTO)) {
      throw new Rifiuto(`Mi rifiuto di usare ${cartella}: non è vuota e non contiene ${SEGNAPOSTO}. Non ho toccato niente.`);
    }
  }

  // Il mondo si calcola prima di toccare il disco: se qualcosa non torna, la cartella resta com'era.
  const mondo = creaMondo(ancora);

  fs.mkdirSync(cartella, { recursive: true });
  for (const nome of SOTTOCARTELLE) fs.rmSync(path.join(cartella, nome), { recursive: true, force: true });

  let file = 0;
  const scrivi = (relativo, testo) => {
    const destinazione = path.join(cartella, ...relativo.split('/'));
    fs.mkdirSync(path.dirname(destinazione), { recursive: true });
    fs.writeFileSync(destinazione, testo, 'utf8');
    file += 1;
  };
  const scriviJson = (relativo, valore) => scrivi(relativo, `${JSON.stringify(valore, null, 2)}\n`);

  scrivi(SEGNAPOSTO, TESTO_SEGNAPOSTO);

  // L0: i file grezzi, una cartella per fonte. L1: gli stessi record con una forma sola, una riga per record.
  for (const fonte of FONTI) {
    const record = mondo.record.filter((r) => r.fonte === fonte);
    for (const r of record) scriviJson(`${fonte}/raw/${r.grezzo.id}.json`, r.grezzo);
    scrivi(`enriched/${fonte}.jsonl`, record.map((r) => `${JSON.stringify(r.l1)}\n`).join(''));
  }

  // L2: una identità per persona e per azienda.
  scriviJson('exports/people.json', mondo.persone);
  scriviJson('exports/companies.json', mondo.aziende);
  scriviJson('exports/contacts-summary.json', mondo.riassunto);
  // la rete, nella forma dello stadio del grafo di SBK vero
  scriviJson('exports/network-graph.json', mondo.rete);

  // L3: conoscenza.
  scriviJson('l3/meta.json', { anchor: mondo.ancora, today: mondo.oggi, stand_in: true });
  scriviJson('l3/relationships.json', mondo.relazioni);
  scriviJson('l3/answers.json', mondo.risposteNote);
  scriviJson('l3/decay.json', mondo.raffreddamento);
  for (const profilo of mondo.profili) scriviJson(`l3/profiles/${profilo.id}.json`, profilo);
  for (const bozza of mondo.bozze) scriviJson(`l3/drafts/${bozza.key}.json`, bozza);
  scrivi(`l3/brief/brief-${mondo.brief.date}.md`, mondo.brief.text);
  scriviJson(`l3/tasks/daily-tasks-${mondo.task.date}.json`, mondo.task);

  // La conoscenza, nella forma di SBK vero (lo stadio «conoscenza»): un profilo per persona, un file per impegno.
  for (const profilo of mondo.conoscenza.persone) scriviJson(`knowledge/entities/person/${profilo.entity_id}.json`, profilo);
  for (const impegno of mondo.conoscenza.impegni) scriviJson(`knowledge/entities/commitment/${impegno.entity_id}.json`, impegno);
  scriviJson('knowledge/meta/last-extraction.json', { timestamp: mondo.ancora, stand_in: true });

  return { dati: cartella, ancora: mondo.ancora, oggi: mondo.oggi, file };
}

function leggiArgomenti(argomenti) {
  const opzioni = {};
  for (let i = 0; i < argomenti.length; i += 1) {
    const nome = argomenti[i];
    if (nome !== '--dati' && nome !== '--adesso') throw new Rifiuto(`Argomento sconosciuto: ${nome}\n${USO}`);
    const valore = argomenti[i + 1];
    if (valore === undefined || valore.startsWith('--')) throw new Rifiuto(`Manca il valore di ${nome}.\n${USO}`);
    opzioni[nome.slice(2)] = valore;
    i += 1;
  }
  return opzioni;
}

if (lanciatoDirettamente(import.meta.url)) {
  try {
    const esito = prepara(leggiArgomenti(process.argv.slice(2)));
    process.stdout.write(
      [
        `Cartella dati di prova pronta: ${esito.dati}`,
        `Ancora: ${esito.ancora} (oggi ${esito.oggi})`,
        `File scritti: ${esito.file}`,
        'Sono dati di esempio inventati: questo non è SBK.',
        '',
      ].join('\n'),
    );
  } catch (errore) {
    if (!(errore instanceof Rifiuto)) throw errore;
    process.stderr.write(`${errore.message}\n`);
    process.exitCode = errore.codice;
  }
}
