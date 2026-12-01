// Il primo avvio guidato (fetta 6 del piano: il kit per chiunque). In modalità vero, finché manca qualcosa, Oggi dice
// i passi per cominciare e, per ognuno, cosa fare: chi sei, i connettori, la prima lettura delle fonti, SBK, lo storico,
// la preparazione dei dati di SBK. Si calcola da quello che Jarvis ha già (configurazione, stato delle fonti, registro
// per SBK, memoria di SBK): non scrive niente e non lancia niente. Quando i passi sono tutti fatti, non c'è più.

import { giornoLocale, giorniFra } from './ore.mjs';

// i valori che l'esempio della configurazione vero e l'installazione mettono al posto di quelli veri
const NOMI_DI_ESEMPIO = new Set(['tu', 'il tuo nome', 'nome cognome']);
const CONNETTORE_DI_ESEMPIO = /^nome-del-tuo-/i;
const GIORNI_DI_STORICO = 7;

/**
 * I passi del primo avvio. Funzione pura. `null` fuori dalla modalità vero.
 * @param {object} cosa
 * @param {object} cosa.config
 * @param {{ aggiornato: string, voci: { esito: string }[] }|null} [cosa.statoFonti] lib/fonti.mjs, leggiStatoFonti
 * @param {{ riunioni: { dal: string|null } }|null} [cosa.registro] lib/sbk/ingresso.mjs, riassuntoRegistro
 * @param {{ aggiornata?: string|null }|null} [cosa.memoria] lib/sbk/memoria.mjs, leggiMemoria
 * @param {Date} cosa.adesso
 * @returns {null | { fatti: number, totale: number, passi: { chiave: string, titolo: string, fatto: boolean, come: string }[] }}
 */
export function primoAvvio({ config, statoFonti = null, registro = null, memoria = null, dirette = null, adesso }) {
  if (config.modo !== 'vero') return null;
  // l'assistente installato con l'installabile: niente terminale né file da scrivere. I passi sono quelli del
  // benvenuto: chi sei, almeno una fonte collegata (Slack, posta o calendario), la sua prima lettura
  if (config.installato === true) {
    const voci = dirette && typeof dirette === 'object' ? Object.values(dirette).filter((d) => d && typeof d === 'object') : [];
    const passi = [
      {
        chiave: 'persona', titolo: 'Chi sei',
        fatto: typeof config.persona === 'string' && !NOMI_DI_ESEMPIO.has(config.persona.trim().toLowerCase()),
        come: 'scrivi il tuo nome in Personalizza, nella barra a sinistra',
      },
      {
        chiave: 'collega', titolo: 'Slack, la posta o il calendario',
        fatto: voci.some((d) => d.collegata === true),
        come: 'collegane almeno uno dalla pagina Collega, nella barra a sinistra: ci vogliono pochi minuti',
      },
      {
        chiave: 'lettura', titolo: 'La prima lettura',
        fatto: voci.some((d) => d.collegata === true && typeof d.letta === 'string' && Boolean(d.letta)),
        come: 'parte da sola appena colleghi una fonte: nella pagina Collega vedi a che punto è',
      },
    ];
    return { fatti: passi.filter((p) => p.fatto).length, totale: passi.length, passi };
  }
  const connettori = Array.isArray(config.fonti?.connettori) ? config.fonti.connettori : [];
  // SBK vero: il sostituto di prova non conta (e «sbk-prepara --vero» lo rifiuta)
  const conSbk = config.sbk?.tipo === 'comando' && config.sbk.finto !== true;
  // Lo storico c'è se nel registro per SBK ci sono riunioni di almeno una settimana fa. Solo le riunioni: il pannello
  // legge quelle di oggi, mentre fra i messaggi può entrare anche una vecchia email che aspetta risposta.
  const dal = registro?.riunioni?.dal;
  const passi = [
    {
      chiave: 'persona', titolo: 'Chi sei',
      fatto: typeof config.persona === 'string' && !NOMI_DI_ESEMPIO.has(config.persona.trim().toLowerCase()),
      come: 'scrivi il tuo nome in config.vero.json, alla voce «persona», e riaccendi',
    },
    {
      chiave: 'connettori', titolo: 'I connettori da leggere',
      fatto: connettori.length > 0 && !connettori.some((c) => CONNETTORE_DI_ESEMPIO.test(String(c))),
      come: 'scrivi in config.vero.json, alla voce «fonti.connettori», i connettori di Claude Code che il cervello legge (README, «La modalità vero»), e riaccendi',
    },
    {
      // fatta quando il cervello ha letto davvero almeno una fonte, non solo passato lo stato
      chiave: 'fonti', titolo: 'La prima lettura delle fonti',
      fatto: Array.isArray(statoFonti?.voci) && statoFonti.voci.some((v) => v?.esito === 'ok'),
      come: 'la fa il cervello da solo quando è acceso, in orario di lavoro: il riquadro Fonti in basso a sinistra dice quali fonti non ha letto e come collegarle',
    },
    {
      chiave: 'sbk', titolo: 'SBK, la memoria delle persone',
      fatto: conSbk,
      come: 'collegalo seguendo il README, «Collegare SBK vero»',
    },
    {
      chiave: 'storico', titolo: 'Le settimane passate per SBK',
      fatto: typeof dal === 'string' && giorniFra(dal, giornoLocale(adesso)) >= GIORNI_DI_STORICO,
      come: 'dal terminale, «node jarvis.mjs storico --settimane 4 --vero», poi lo stesso con «--salta 4» e con «--salta 8», uno alla volta',
    },
    {
      chiave: 'preparazione', titolo: 'I dati di SBK',
      fatto: conSbk && typeof memoria?.aggiornata === 'string' && Boolean(memoria.aggiornata),
      come: conSbk ? 'dal terminale, «node jarvis.mjs sbk-prepara --vero», dopo lo storico' : 'prima collega SBK, poi «node jarvis.mjs sbk-prepara --vero»',
    },
  ];
  return { fatti: passi.filter((p) => p.fatto).length, totale: passi.length, passi };
}
