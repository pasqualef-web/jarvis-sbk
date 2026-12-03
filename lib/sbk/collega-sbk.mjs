// La scheda «Memoria SBK» nella pagina Collega dell'assistente installato (SBK incluso nell'app, lib/sbk/incluso.mjs):
// lo stato vero (acceso o spento, quante persone conosce, quando è stata preparata l'ultima volta e com'è andato ogni
// passo, chi sei per SBK), «Prepara adesso», l'interruttore per spegnerla e riaccenderla, e l'email se le fonti non la
// dicono. Le azioni arrivano solo dal pannello, con il suo token: il cervello non ci arriva.

import { ErroreJarvis } from '../errori.mjs';
import { giornoLocale, oraLocale } from '../ore.mjs';
import { leggiPreparazione, preparaRicordando, preparazioneInCorso } from './automatica.mjs';
import { chiSeiPerSbk, fraseChiSei, scriviConfigSbk } from './chisei.mjs';
import { preparaSbk } from './contenitore.mjs';
import { applicaSbkIncluso, emailValida, leggiSceltaSbk, sbkHaDati, scriviSceltaSbk } from './incluso.mjs';
import { leggiMemoria } from './memoria.mjs';

function sicuro(fn, altrimenti = null) {
  try {
    return fn();
  } catch {
    return altrimenti;
  }
}

/** Quando parte la prossima preparazione da sola, in parole. */
function prossima(config, ultima, adesso) {
  const ogniGiorno = config.sbk.contenitore?.ogniGiorno;
  if (!ogniGiorno) return null;
  if (!ultima?.giorno) return 'appena le fonti hanno dato qualcosa da leggere';
  if (ultima.giorno !== giornoLocale(adesso)) return `oggi, dalle ${ogniGiorno}, nell'orario di lavoro`;
  return `domani, dalle ${ogniGiorno}, nell'orario di lavoro`;
}

/**
 * Lo stato per la scheda. `null` fuori dall'assistente installato con SBK incluso. Non dà mai errore.
 * @param {{ config: object, dati: object, adesso?: Date }} cosa
 */
export function statoMemoriaSbk({ config, dati, adesso = new Date() }) {
  if (!config?.installato || !config.sbk?.incluso) return null;
  const acceso = config.sbk.tipo === 'comando';
  const ultima = sicuro(() => leggiPreparazione(dati));
  const inCorso = sicuro(() => preparazioneInCorso(ultima, adesso));
  const memoria = acceso ? sicuro(() => leggiMemoria(config)) : null;
  const chi = sicuro(() => chiSeiPerSbk(config), { owner: null, email: [], mancano: ['nome', 'email'] });
  return {
    // `disponibile`: l'app porta SBK (sul Mac con Apple Silicon); `acceso`: sta lavorando; `spento`: l'ha spento la persona
    disponibile: config.sbk.disponibile !== false,
    acceso,
    spento: leggiSceltaSbk(config.cartellaDati).acceso === false,
    haDati: acceso && sicuro(() => sbkHaDati(config), false),
    persone: memoria && !memoria.errore ? memoria.totale : null,
    aggiornata: memoria && !memoria.errore ? memoria.aggiornata : null,
    chiSei: { nome: chi.owner, email: chi.email[0] ?? null, mancano: chi.mancano },
    inCorso: inCorso ? inCorso.toISOString() : null,
    // l'ultima finita (anche mentre ne gira un'altra: il file tiene quella di prima)
    ultima: ultima?.quando
      ? {
        quando: ultima.quando,
        ok: ultima.ok === true,
        errore: ultima.errore ?? null,
        persone: ultima.persone ?? null,
        conoscenza: ultima.conoscenza ?? null,
        grafo: ultima.grafo ?? null,
        passi: Array.isArray(ultima.passi) ? ultima.passi : [],
      }
      : null,
    prossima: acceso ? prossima(config, ultima, adesso) : null,
  };
}

/**
 * Le azioni della scheda: «prepara» (parte in sottofondo, com'è andata lo dice in chat), «accendi», «spegni» e
 * «chi-sei» (l'email, quando le fonti non la dicono).
 * @param {{ config: object, dati: object, corpo: object, adesso?: Date, prepara?: Function, nellApp?: object|null }} cosa
 *   `prepara` al posto di `preparaSbk` e `nellApp` al posto dell'app vera, per le prove
 * @returns {{ ok: true, messaggio: string, promessa?: Promise }}
 */
export function azioneMemoriaSbk({ config, dati, corpo, adesso = new Date(), prepara = preparaSbk, nellApp }) {
  if (config.modo !== 'vero' || !config.installato || !config.sbk?.incluso) {
    throw new ErroreJarvis('La memoria SBK si accende da qui solo nell\'assistente installato.', { http: 409 });
  }
  const azione = corpo?.azione;
  if (azione === 'spegni' || azione === 'accendi') {
    const acceso = azione === 'accendi';
    if (acceso && config.sbk.disponibile === false) {
      throw new ErroreJarvis('Questa versione dell\'assistente non porta SBK (c\'è solo nell\'app per Mac con chip Apple).', { http: 409 });
    }
    const inCorso = preparazioneInCorso(leggiPreparazione(dati), adesso);
    if (!acceso && inCorso) throw new ErroreJarvis(`Una preparazione è in corso dalle ${oraLocale(inCorso)}: aspetta che finisca, poi spegni.`, { http: 409 });
    applicaSbkIncluso(config, { scelta: scriviSceltaSbk(config.cartellaDati, { acceso }, adesso), nellApp });
    return {
      ok: true,
      messaggio: acceso
        ? 'Memoria SBK accesa: le schede delle persone, la rete e chi si sta raffreddando tornano da SBK.'
        : 'Memoria SBK spenta: SBK non lavora più e il pannello non la usa. I suoi dati restano dove sono: riaccendendola tornano.',
    };
  }
  if (azione === 'chi-sei') {
    const email = typeof corpo.email === 'string' ? corpo.email.trim().toLowerCase() : '';
    if (email && !emailValida(email)) throw new ErroreJarvis('Questa non sembra un\'email: scrivila come nome@dominio.it.', { http: 400 });
    scriviSceltaSbk(config.cartellaDati, { email: email || null }, adesso);
    const chi = chiSeiPerSbk(config);
    return { ok: true, messaggio: chi.mancano.length ? fraseChiSei(chi.mancano) : `Per SBK sei ${chi.owner} (${chi.email[0]}).` };
  }
  if (azione !== 'prepara') throw new ErroreJarvis('Sulla memoria SBK puoi fare «prepara», «accendi», «spegni» oppure «chi-sei».', { http: 400 });
  if (config.sbk.tipo !== 'comando') throw new ErroreJarvis('La memoria SBK è spenta: accendila, poi prepara.', { http: 409 });
  const inCorso = preparazioneInCorso(leggiPreparazione(dati), adesso);
  if (inCorso) throw new ErroreJarvis(`Una preparazione è già in corso dalle ${oraLocale(inCorso)}: com'è andata lo dico in chat.`, { http: 409 });
  const chi = scriviConfigSbk(config);
  if (!chi.ok) throw new ErroreJarvis(fraseChiSei(chi.mancano), { http: 409 });
  const promessa = preparaRicordando({ dati, adesso, fai: () => prepara({ config, dati, adesso }) })
    .then(({ esito, fatta }) => {
      dati.aggiungiMessaggio({ da: 'sistema', testo: fatta ? fraseFatta(fatta) : `La preparazione di SBK non è partita: ${esito.errore}` });
      return fatta;
    })
    .catch(() => {
      dati.aggiungiMessaggio({ da: 'sistema', testo: 'La preparazione di SBK non è riuscita per un errore inatteso: riprova più tardi.' });
      return null;
    });
  return { ok: true, messaggio: 'Preparazione di SBK partita: ci mette qualche minuto. Com\'è andata lo dico in chat, e la scheda si aggiorna.', promessa };
}

/** La riga in chat dopo «Prepara adesso». */
function fraseFatta(fatta) {
  if (!fatta.ok) return `La preparazione di SBK non è riuscita: ${fatta.errore}`;
  const c = fatta.conoscenza ? `, ${fatta.conoscenza.persone} profili con ${fatta.conoscenza.fatti} fatti` : '';
  const g = fatta.grafo ? `, una rete di ${fatta.grafo.persone} persone con ${fatta.grafo.legami} legami` : '';
  const storti = fatta.nonRiusciti?.length ? ` Non riuscito: ${fatta.nonRiusciti.join(', ')}.` : '';
  return `SBK preparato: conosce ${fatta.persone ?? '?'} persone${c}${g}.${storti}`;
}
