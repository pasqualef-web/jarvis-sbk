// Il pannello per la scheda «Il tuo SBK, il tuo Jarvis, i tuoi md» (Collega) e per quello che la persona ha tenuto
// («La tua memoria»): lo stato per GET /api/tutto e le azioni di POST /api/arrivi. Solo con i dati veri.
//
// Le azioni le fa solo la pagina, con il token: la porta MCP fa arrivare, ma tenere, scartare, dimenticare e gli
// interruttori della porta li decide la persona da qui. Le frasi di risposta sono per la pagina.

import { ErroreJarvis } from '../errori.mjs';
import {
  LIMITI, arriviPerLaPagina as statoCassetta, dimenticaOrigine, dimenticaVoce, importaFile, leggiPorta, sblocca, scarta, scriviPorta, tieni,
} from './cassetta.mjs';
import { comandoPorta } from './comando.mjs';
import { connettoriPerLaPagina, fontiDaPerLaPagina } from './travaso.mjs';

const plurale = (n, uno, tanti) => (n === 1 ? uno : tanti);

/** Lo stato per la pagina, con il comando da copiare per Claude Code. Null fuori dalla modalità vero. */
export function arriviPerLaPagina(config, { fileConfig = process.env.JARVIS_SBK_CONFIG } = {}) {
  if (config?.modo !== 'vero') return null;
  try {
    return statoCassetta(config.cartellaDati, {
      comando: comandoPorta({ fileConfig, installato: config.installato === true, segno: leggiPorta(config.cartellaDati).segno }),
      fontiDa: fontiDaPerLaPagina(config.cartellaDati),
      connettori: connettoriPerLaPagina(config.cartellaDati),
    });
  } catch (e) {
    // la pagina non deve cadere per la cassetta: la scheda dice che non si legge adesso
    return { errore: e instanceof ErroreJarvis ? e.message : 'Non riesco a leggere la cassetta degli arrivi adesso: riprova fra poco.' };
  }
}

/** «ho trovato 34 regole, 12 ricordi e 3 documenti» */
export function fraseTrovati(q) {
  const pezzi = [
    q.regole ? `${q.regole} ${plurale(q.regole, 'regola', 'regole')}` : '',
    q.ricordi ? `${q.ricordi} ${plurale(q.ricordi, 'ricordo', 'ricordi')}` : '',
    q.documenti ? `${q.documenti} ${plurale(q.documenti, 'documento', 'documenti')}` : '',
    q.persone ? `${q.persone} ${plurale(q.persone, 'persona', 'persone')}` : '',
    q.fatti ? `${q.fatti} ${plurale(q.fatti, 'fatto', 'fatti')}` : '',
  ].filter(Boolean);
  if (!pezzi.length) return '';
  return pezzi.length === 1 ? pezzi[0] : `${pezzi.slice(0, -1).join(', ')} e ${pezzi.at(-1)}`;
}

/**
 * Le azioni della scheda: importa (i file letti dalla pagina, solo il testo), tieni, scarta, sblocca, porta-tieni-sempre,
 * dimentica-origine, dimentica-voce, porta (accesa o spenta), porta-fonti («può collegarmi le fonti»).
 * @returns {{ ok: true, messaggio: string, esito?: object }}
 */
export function azioneArrivi({ config, corpo, adesso = new Date() }) {
  if (config?.modo !== 'vero') throw new ErroreJarvis('Con i dati di esempio non si importa niente: qui si portano dentro le tue cose solo nell\'assistente con i tuoi dati.', { http: 400 });
  const c = config.cartellaDati;
  const azione = corpo?.azione;
  if (azione === 'importa') {
    const nome = typeof corpo.nome === 'string' && corpo.nome.trim() ? corpo.nome : 'i tuoi md';
    const esito = importaFile(c, { origine: { nome, via: 'pagina' }, file: corpo.file, adesso });
    const trovati = fraseTrovati(esito.conti ?? {});
    const scartati = (esito.file ?? []).filter((f) => f.come === 'scartato').length;
    const pezzi = [
      trovati ? `Ho trovato ${trovati}` : 'Non ho trovato niente da portare dentro',
      esito.conti?.indici ? `${esito.conti.indici} ${plurale(esito.conti.indici, 'indice', 'indici')} (MEMORY.md) non ${plurale(esito.conti.indici, 'è un ricordo', 'sono ricordi')}` : '',
      scartati ? `${scartati} ${plurale(scartati, 'file lasciato fuori', 'file lasciati fuori')}` : '',
      esito.bloccate ? `${esito.bloccate} ${plurale(esito.bloccate, 'voce barrata', 'voci barrate')} da leggere prima di ${plurale(esito.bloccate, 'tenerla', 'tenerle')}` : '',
      esito.segretiTolti ? `${esito.segretiTolti} ${plurale(esito.segretiTolti, 'chiave o password tolta', 'chiavi o password tolte')} prima di salvare` : '',
      esito.giaTenute ? `${esito.giaTenute} ${plurale(esito.giaTenute, 'voce c\'era già', 'voci c\'erano già')}` : '',
    ].filter(Boolean);
    const dopo = trovati ? ' Guarda l\'anteprima qui sotto e premi «Tieni».' : '';
    return { ok: true, messaggio: `${pezzi.join('; ')}.${dopo}`, esito: { origine: esito.origine, conti: esito.conti, file: esito.file, segretiTolti: esito.segretiTolti, bloccate: esito.bloccate } };
  }
  if (azione === 'tieni') {
    const { tenute, quante } = tieni(c, { origine: corpo.origine, ids: corpo.ids ?? null, adesso });
    if (!tenute) return { ok: true, messaggio: 'Non c\'era niente da tenere.' };
    const versoSbk = quante.persone || quante.fatti ? ' Persone e fatti entrano in SBK alla prossima preparazione.' : '';
    return { ok: true, messaggio: `Tenut${tenute === 1 ? 'a 1 voce' : `e ${tenute} voci`}: ${fraseTrovati(quante)}. Le trovi in «La tua memoria», con scritto da dove vengono.${versoSbk}` };
  }
  if (azione === 'scarta') {
    const { scartate } = scarta(c, { origine: corpo.origine, ids: corpo.ids ?? null, adesso });
    return { ok: true, messaggio: scartate ? `Scartat${scartate === 1 ? 'a 1 voce' : `e ${scartate} voci`}.` : 'Non c\'era niente da scartare.' };
  }
  if (azione === 'sblocca') {
    sblocca(c, { origine: corpo.origine, id: corpo.id, adesso });
    return { ok: true, messaggio: 'Sbloccata: adesso la puoi tenere o scartare. Non allarga comunque i permessi: il freno resta quello di «Cosa può fare».' };
  }
  if (azione === 'porta-tieni-sempre') {
    if (typeof corpo.acceso !== 'boolean') throw new ErroreJarvis('Acceso o spento?', { http: 400 });
    const p = scriviPorta(c, { tieniSempre: corpo.acceso }, adesso);
    return { ok: true, messaggio: p.tieniSempre ? 'Da adesso persone, fatti e documenti dal tuo Claude Code (con il comando copiato da qui) entrano senza passare da te. Le regole e i ricordi aspettano sempre il tuo «Tieni», e non danno mai permessi.' : 'Da adesso tutto quello che arriva dalla porta aspetta il tuo «Tieni».' };
  }
  if (azione === 'dimentica-origine') {
    const { dimenticate, inAttesa } = dimenticaOrigine(c, corpo.origine, adesso);
    return { ok: true, messaggio: `Dimenticat${dimenticate === 1 ? 'a 1 voce' : `e ${dimenticate} voci`}${inAttesa ? ` e scartate ${inAttesa} in attesa` : ''}. Persone e fatti escono anche da SBK alla prossima preparazione.` };
  }
  if (azione === 'dimentica-voce') {
    dimenticaVoce(c, corpo.id, adesso);
    return { ok: true, messaggio: 'Dimenticata.' };
  }
  if (azione === 'porta') {
    if (typeof corpo.acceso !== 'boolean') throw new ErroreJarvis('Accesa o spenta?', { http: 400 });
    const p = scriviPorta(c, { acceso: corpo.acceso }, adesso);
    return { ok: true, messaggio: p.acceso ? 'Porta accesa: il tuo Claude Code può leggere quello che so e mandarmi le tue cose. Quello che arriva aspetta qui il tuo «Tieni».' : 'Porta spenta: chi la chiama sente solo che è spenta. Anche «tieni sempre» è spento.' };
  }
  if (azione === 'porta-fonti') {
    if (typeof corpo.acceso !== 'boolean') throw new ErroreJarvis('Acceso o spento?', { http: 400 });
    const p = scriviPorta(c, { fonti: corpo.acceso }, adesso);
    return { ok: true, messaggio: p.fonti ? 'Dalla porta si possono collegare le fonti: il valore delle chiavi lo legge solo il programma, mai Claude.' : 'Dalla porta non si collegano più fonti.' };
  }
  throw new ErroreJarvis('Sulla cassetta puoi fare «importa», «tieni», «scarta», «sblocca», «porta-tieni-sempre», «dimentica-origine», «dimentica-voce», «porta» o «porta-fonti».', { http: 400 });
}

export { LIMITI };
