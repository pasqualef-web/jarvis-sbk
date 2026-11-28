// Gli avvisi di SBK nel pannello, al posto dei messaggi che il suo monitor manda in Slack (tools/monitoring/
// sbk-monitor.py). Solo quelli che non chiedono un modello né sorgenti che Jarvis non ha:
// - la preparazione non riuscita, fermata a metà o riuscita in parte (`alert_pipeline_failure`);
// - i dati vecchi: la regola di SBK (tools/cross-source/xs-util-freshness.py: critico oltre il doppio della frequenza
//   di aggiornamento), contata in giorni di lavoro, perché la preparazione di ogni giorno gira solo in quelli. Nel
//   monitor di SBK questo avviso oggi non parte mai: `check_freshness` cerca un campo `status` che `collect_sources`
//   non scrive;
// - gli impegni: come `check_commitments`, solo quando qualcosa scade oggi o domani, e allora con gli scaduti in coda;
// - il disco dove SBK tiene i dati, come `check_disk_usage`: 90% attenzione, 95% grave.
// Il monitor di SBK non gira qui: legge Slack, posta e calendario con le sue chiavi, e fa il triage con un modello.

import fs from 'node:fs';
import { giornoLocale, istanteValido } from '../ore.mjs';
import { leggiPreparazione, preparazioneInCorso } from './automatica.mjs';
import { leggiConoscenza } from './conoscenza.mjs';
import { impegniInScadenza, righeImpegni } from './mattino.mjs';
import { leggiMemoria } from './memoria.mjs';
import { chiSonoIo } from './rete.mjs';

const PREPARA = '«node jarvis.mjs sbk-prepara --vero»';
const GIORNO = 86400000;
const FERIALI = [1, 2, 3, 4, 5];

/**
 * Lo spazio del disco dove sta una cartella, come lo conta SBK (`shutil.disk_usage`): percentuale usata da `bfree`,
 * GB liberi da `bavail`. `null` se non si legge.
 */
export function leggiDisco(cartella) {
  try {
    const s = fs.statfsSync(cartella);
    if (!s.blocks) return null;
    return { usato: Math.round(1000 * (1 - s.bfree / s.blocks)) / 10, liberiGb: Math.round((10 * s.bavail * s.bsize) / 1024 ** 3) / 10 };
  } catch {
    return null;
  }
}

/** I giorni di lavoro passati dopo `giorno` fino a oggi compreso (il giorno dell'aggiornamento non conta). */
function giorniDiLavoroDopo(giorno, adesso, giorni) {
  let n = 0;
  const oggi = giornoLocale(adesso);
  for (let d = new Date(`${giorno}T12:00:00`); giornoLocale(d) < oggi; ) {
    d = new Date(d.getTime() + GIORNO);
    const g = d.getDay() === 0 ? 7 : d.getDay();
    if (giorni.includes(g)) n += 1;
    if (n > 60) break;
  }
  return n;
}

/**
 * Gli avvisi di SBK, dal più grave. Funzione pura.
 * @param {object} cosa
 * @param {object|null} [cosa.preparazione] l'ultima preparazione (lib/sbk/automatica.mjs, leggiPreparazione)
 * @param {object|null} [cosa.memoria] la memoria di SBK (lib/sbk/memoria.mjs): da quando è aggiornata
 * @param {object} [cosa.sbk] conoscenza, proprie, nomiMiei
 * @param {{ usato: number, liberiGb: number }|null} [cosa.disco]
 * @param {boolean} [cosa.vero] SBK vero (contratto `cli`): solo lì preparazione e freschezza vogliono dire qualcosa
 * @param {boolean} [cosa.ogniGiorno] la preparazione è accesa ogni giorno di lavoro
 * @param {number[]} [cosa.giorniDiLavoro] i giorni della settimana (1 lunedì … 7 domenica) in cui gira
 * @param {Date} cosa.adesso
 * @returns {{ chiave: string, grave: boolean, titolo: string, testo: string, azione: string|null }[]}
 */
export function avvisiDiSbk({ preparazione = null, memoria = null, sbk = {}, disco = null, vero = false, ogniGiorno = false, giorniDiLavoro = FERIALI, adesso }) {
  const oggi = giornoLocale(adesso);
  const avvisi = [];
  const inCorso = Boolean(preparazione && preparazioneInCorso(preparazione, adesso));

  if (vero && preparazione && !inCorso) {
    const dal = istanteValido(preparazione.dal);
    const quando = typeof preparazione.giorno === 'string' && preparazione.giorno ? `, il ${preparazione.giorno}` : '';
    if (preparazione.inCorso) {
      avvisi.push({
        chiave: 'preparazione', grave: true, titolo: 'La preparazione di SBK si è fermata a metà',
        testo: dal ? `È partita il ${giornoLocale(new Date(dal))} e non è mai finita.` : 'È partita e non è mai finita.',
        azione: `rilanciala con ${PREPARA}`,
      });
    } else if (preparazione.ok === false) {
      avvisi.push({
        chiave: 'preparazione', grave: true, titolo: 'La preparazione di SBK non è riuscita',
        testo: `L'ultima${quando}: ${String(preparazione.errore || 'motivo sconosciuto').replace(/[.\s]+$/, '')}.`,
        azione: ogniGiorno ? `si riprova da sola alla prossima preparazione di ogni giorno, oppure subito con ${PREPARA}` : `rilanciala con ${PREPARA}`,
      });
    } else if (Array.isArray(preparazione.nonRiusciti) && preparazione.nonRiusciti.length) {
      avvisi.push({
        chiave: 'preparazione', grave: false, titolo: 'Una parte della preparazione di SBK non è riuscita',
        testo: `L'ultima${quando}: ${preparazione.nonRiusciti.join(', ')}.`,
        azione: 'il dettaglio è nel registro di SBK, l3/logs/jarvis-prepara.log',
      });
    }
  }

  // i dati vecchi: non mentre una preparazione gira, e non se c'è già l'avviso della preparazione (la causa è quella)
  if (vero && !inCorso && !avvisi.some((a) => a.chiave === 'preparazione' && a.grave)) {
    const quando = typeof memoria?.aggiornata === 'string' && Number.isFinite(Date.parse(memoria.aggiornata)) ? memoria.aggiornata : null;
    if (!quando) {
      avvisi.push({
        chiave: 'freschezza', grave: true, titolo: 'SBK non ha i suoi dati',
        testo: typeof memoria?.errore === 'string' && memoria.errore ? memoria.errore : 'Senza la sua memoria le pagine Persone e Rete restano vuote.',
        azione: `lancia la preparazione con ${PREPARA}`,
      });
    } else if (ogniGiorno) {
      // ogni giorno di lavoro: oltre due giorni di lavoro senza aggiornamento è critico (il fine settimana non conta)
      const giorni = giorniDiLavoroDopo(giornoLocale(new Date(quando)), adesso, giorniDiLavoro);
      if (giorni > 2) {
        avvisi.push({
          chiave: 'freschezza', grave: true, titolo: 'I dati di SBK sono vecchi',
          testo: `Non si aggiornano da ${giorni} giorni di lavoro (l'ultima volta il ${giornoLocale(new Date(quando))}): persone, rete e conoscenza non sanno quello che è successo dopo.`,
          azione: `guarda perché la preparazione di ogni giorno non parte, o lanciala con ${PREPARA}`,
        });
      }
    } else {
      // senza la preparazione di ogni giorno: una a settimana, critico oltre 14 giorni interi (come SBK)
      const giorni = Math.floor((adesso.getTime() - Date.parse(quando)) / GIORNO);
      if (giorni > 14) {
        avvisi.push({
          chiave: 'freschezza', grave: true, titolo: 'I dati di SBK sono vecchi',
          testo: `L'ultimo aggiornamento è di ${giorni} giorni fa: persone, rete e conoscenza non sanno quello che è successo dopo.`,
          azione: `lancia la preparazione con ${PREPARA}`,
        });
      }
    }
  }

  // gli impegni: solo se qualcosa scade oggi o domani (come SBK); prima quelli, poi gli scaduti; mai in rosso
  const { prossimi, scaduti } = impegniInScadenza(sbk, { oggi, giorni: 1 });
  if (prossimi.length) {
    const titolo = `${prossimi.length} ${prossimi.length === 1 ? 'impegno' : 'impegni'} entro domani` +
      (scaduti.length ? ` e ${scaduti.length} ${scaduti.length === 1 ? 'scaduto' : 'scaduti'}` : '');
    avvisi.push({ chiave: 'impegni', grave: false, titolo, testo: righeImpegni([...prossimi, ...scaduti], oggi), azione: null });
  }

  if (disco && Number.isFinite(disco.usato) && disco.usato >= 90) {
    const grave = disco.usato >= 95;
    avvisi.push({
      chiave: 'disco', grave, titolo: grave ? 'Il disco di SBK è quasi pieno' : 'Il disco di SBK si sta riempiendo',
      testo: `${String(disco.usato).replace('.', ',')}% usato, ${String(disco.liberiGb).replace('.', ',')} GB liberi, dove SBK tiene i suoi dati.`,
      azione: grave ? 'libera spazio: senza, la preparazione di SBK si ferma' : null,
    });
  }

  return avvisi.sort((a, b) => Number(b.grave) - Number(a.grave));
}

/** Prova una lettura: se non riesce, quel pezzo manca e gli altri restano. */
function provando(leggi, altrimenti = null) {
  try {
    return leggi();
  } catch {
    return altrimenti;
  }
}

/**
 * Gli avvisi dai dati di Jarvis e dai file di SBK. Senza SBK nessuno; non dà mai errore, e una lettura che non riesce
 * toglie solo il suo pezzo. Della conoscenza servono solo gli impegni, di chi sei solo email e nomi.
 */
export function avvisiDaJarvis({ config, dati, adesso = new Date() }) {
  if (config.sbk.tipo !== 'comando') return [];
  const vero = config.sbk.contratto === 'cli';
  const io = provando(() => chiSonoIo(config), { email: [], nomi: [] });
  return provando(() => avvisiDiSbk({
    preparazione: provando(() => leggiPreparazione(dati)),
    memoria: provando(() => leggiMemoria(config)),
    sbk: { conoscenza: provando(() => leggiConoscenza(config, adesso)), proprie: io.email, nomiMiei: [...io.nomi, ...(config.persona && config.persona !== 'Tu' ? [config.persona] : [])] },
    // il disco conta per SBK vero, come per il suo monitor; con il sostituto di prova no
    disco: vero && config.sbk.cartellaDati ? leggiDisco(config.sbk.cartellaDati) : null,
    vero,
    ogniGiorno: Boolean(config.sbk.contenitore?.ogniGiorno),
    giorniDiLavoro: Array.isArray(config.fonti?.orario?.giorni) ? config.fonti.orario.giorni : FERIALI,
    adesso,
  }), []);
}

/** Le righe per `node jarvis.mjs stato`. */
export function righeAvvisi(avvisi) {
  if (!avvisi.length) return [];
  return ['Avvisi di SBK:', ...avvisi.map((a) => `- ${a.grave ? '[!] ' : ''}${a.titolo}: ${a.testo}${a.azione ? ` Da fare: ${a.azione}.` : ''}`)];
}
