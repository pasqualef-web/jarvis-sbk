// L'esecutore degli ordini: prende quello che la persona ha scritto in chat o deciso con un Sì/No e lo esegue.
//
// Conosce SOLO i comandi di SBK (attraverso l'adattatore), il giro e «chi sa cosa» (lib/sbk/chisa.mjs, dai dati di
// Jarvis): non lancia mai altro. Il testo della persona è un dato: si confronta con poche forme note. Tutto il resto va
// al cervello (la sessione di Claude Code) se è acceso; se è spento diventa una domanda alla memoria di SBK, e in
// modalità vero una ricerca nella conoscenza che sta già sul computer (lib/ricerca.mjs), con le fonti.

import { frenoVerificato, statoCervello } from './cervello.mjs';
import { ErroreSbk } from './errori.mjs';
import { frase, breve } from './giro.mjs';
import { chiSaCosaDaJarvis, testoChiSa } from './sbk/chisa.mjs';
import { elenco, giorniFra, giornoLocale, numero } from './ore.mjs';
import { cercaNellaConoscenza, fontiPerLaChat, pezziPerLaChat, testoPerLaChat } from './ricerca.mjs';

const AIUTO = [
  'Puoi farmi una domanda sulla memoria di SBK, in parole tue, oppure scrivere:',
  '· chi è <nome>: la scheda di una persona',
  '· chi sa cosa su <argomento>: chi era nelle riunioni e nei messaggi su quello',
  '· bozza per <nome>: preparo una bozza da rivedere',
  '· brief: il riassunto di oggi',
  '· chi si sta raffreddando',
  '· giro: rifaccio subito il giro',
].join('\n');

/**
 * Capisce cosa chiede un messaggio. Non esegue niente.
 * @returns {{ cosa: 'persona'|'chisa'|'bozza'|'giorno'|'raffreddamento'|'giro'|'aiuto'|'domanda', argomento?: string }}
 */
export function interpreta(testo) {
  const t = String(testo ?? '').replace(/\s+/g, ' ').trim();
  // «chi sa cosa su …» prima di «chi è …»: non si confondono, ma l'ordine dice cosa vince
  let m = t.match(/^(?:chi\s+(?:ne\s+)?sa\s+(?:qualcosa|cosa)\s+(?:(?:sull|dell)['’]\s*|(?:sulla|sullo|sulle|sugli|sul|sui|su|della|dello|delle|degli|dei|del|di)\s+)|who\s+knows\s+about\s+)(.+?)[\s?]*$/i);
  if (m) return { cosa: 'chisa', argomento: m[1] };
  m = t.match(/^(?:chi\s+(?:è|e'|e)|scheda(?:\s+di)?|lookup|who\s+is)\s+(.+?)\s*\??$/i);
  if (m) return { cosa: 'persona', argomento: m[1] };
  m = t.match(/^(?:(?:prepara(?:mi)?|scrivi(?:mi)?)\s+(?:una\s+)?)?(?:bozza|draft)\s+(?:per|a|for|to)\s+(.+?)\s*$/i);
  if (m) return { cosa: 'bozza', argomento: m[1] };
  if (/^(?:il\s+)?(?:brief|giorno)(?:\s+di\s+oggi)?\s*\??$/i.test(t) || /^cosa\s+c'è\s+oggi\s*\??$/i.test(t)) return { cosa: 'giorno' };
  if (/^(?:chi\s+(?:si\s+)?st[ao]\s+(?:raffreddando|perdendo)|raffreddamento|decay)\b.*$/i.test(t)) return { cosa: 'raffreddamento' };
  if (/^(?:giro|fai\s+un\s+giro|aggiorna)\s*$/i.test(t)) return { cosa: 'giro' };
  if (/^(?:aiuto|help|\?|cosa\s+sai\s+fare\s*\??)$/i.test(t)) return { cosa: 'aiuto' };
  return { cosa: 'domanda', argomento: t };
}

function quantoFa(giorno, oggi) {
  const n = giorniFra(giorno, oggi);
  if (n <= 0) return 'oggi';
  if (n === 1) return 'ieri';
  return `${n} giorni fa`;
}

/**
 * @param {object} cosa
 * @param {object} cosa.config
 * @param {object} cosa.dati
 * @param {object} cosa.sbk l'adattatore
 * @param {object} cosa.giro il giro (lib/giro.mjs)
 * @param {() => Date} [cosa.orologio]
 */
export function creaEsecutore({ config, dati, sbk, giro, orologio = () => new Date() }) {
  let alLavoro = false;

  const rispondi = (ordine, testo, extra = {}) => dati.aggiungiMessaggio({ da: 'jarvis', testo, ordine: ordine.id, ...extra });

  /** Prepara una bozza che non risponde a un'email: per riallacciare o perché la persona l'ha chiesta. */
  async function bozzaPer(nome) {
    const persona = await giro.scheda(nome);
    const gia = dati.leggiBozze().find((b) => b.stato === 'pronta' && b.persona?.nome?.toLowerCase() === persona.nome.toLowerCase());
    if (gia) return { bozza: gia, nuova: false, persona };
    const scritta = await sbk.bozza(persona.email ?? persona.nome);
    const esito = dati.aggiungiBozza({
      motivo: 'riallaccio',
      persona: breve(persona),
      a: scritta.a ?? persona.email ?? null,
      oggetto: scritta.oggetto,
      testo: scritta.testo,
      fondataSu: scritta.fondataSu,
    });
    return { ...esito, persona };
  }

  /** @param {object|null} [schedaPronta] la scheda già avuta da SBK vero per questa richiesta, se c'è */
  async function eseguiTesto(ordine, schedaPronta = null) {
    // le immagini della chat le guarda solo il cervello: qui si arriva se non è pronto
    if (Array.isArray(ordine.immagini) && ordine.immagini.length) {
      rispondi(ordine, statoCervello(dati).acceso
        ? 'Il cervello è acceso, ma il gancio che lo frena non ha ancora dimostrato di essere attivo: per sicurezza non gli passo le immagini. Guarda il suo terminale, poi rimandamele.'
        : 'Le immagini le guarda il cervello, e adesso è spento: accendilo e rimandamele.');
      return 'Immagini: cervello non pronto.';
    }
    const richiesta = interpreta(ordine.testo);

    if (richiesta.cosa === 'aiuto') {
      rispondi(ordine, AIUTO);
      return 'Spiegato cosa so fare.';
    }

    // chi sa cosa: dal registro di quello che Jarvis dà a SBK (titoli e partecipanti), senza cervello e senza SBK. Se
    // non trova nessuno, la frase torna una domanda: alla memoria di SBK se c'è, altrimenti si dice che serve il cervello
    if (richiesta.cosa === 'chisa') {
      const adesso = orologio();
      const esito = chiSaCosaDaJarvis({ config, dati, domanda: richiesta.argomento, adesso });
      const testo = testoChiSa(esito, richiesta.argomento, adesso);
      if (esito?.persone.length) {
        rispondi(ordine, testo);
        return 'Chi sa cosa.';
      }
      if (senzaSbk) {
        rispondi(ordine, esito ? `${testo} Per cercarlo nelle fonti serve il cervello acceso.` : testo);
        return 'Chi sa cosa: niente.';
      }
      const risposta = await sbk.cerca(ordine.testo);
      if (risposta.vuota || !risposta.risposta) {
        rispondi(ordine, testo, { fonti: risposta.fonti });
        return 'Chi sa cosa: niente.';
      }
      rispondi(ordine, risposta.risposta, { fonti: risposta.fonti });
      return 'Risposta dalla memoria di SBK.';
    }

    // qui si arriva, senza SBK, solo se il cervello non è pronto: meglio dirlo che dare un errore di SBK
    if (senzaSbk && SENZA_SBK.includes(richiesta.cosa) && !schedaPronta) {
      if (statoCervello(dati).acceso) {
        rispondi(ordine, 'Il cervello è acceso, ma il gancio che lo frena non ha ancora dimostrato di essere attivo: per sicurezza non gli passo niente da leggere. Guarda il suo terminale.');
        return 'Freno non verificato.';
      }
      // una domanda libera, a cervello spento: prima quello che c'è già nella conoscenza, con la fonte (lib/ricerca.mjs)
      if (richiesta.cosa === 'domanda' && config.modo === 'vero') {
        const esito = cercaNellaConoscenza(config.cartellaDati, richiesta.argomento, { escludiOrdine: ordine.id });
        const testo = testoPerLaChat(esito);
        if (testo) {
          rispondi(ordine, testo, { fonti: fontiPerLaChat({ risultati: pezziPerLaChat(esito) }) });
          return 'Risposta dalla conoscenza.';
        }
      }
      rispondi(
        ordine,
        soloSchede && richiesta.cosa === 'persona'
          ? 'SBK non conosce questa persona, e per cercarla nelle fonti serve il cervello acceso. Adesso è spento.'
          : 'Per questo serve il cervello acceso: senza SBK le risposte le cerca lui nelle fonti. Adesso è spento.',
      );
      return 'Cervello spento.';
    }

    if (richiesta.cosa === 'persona') {
      const p = schedaPronta ?? (await sbk.persona(richiesta.argomento));
      dati.ricordaPersona(p);
      const pezzi = [`${p.nome}${p.azienda ? `, ${p.azienda}` : ''}.`];
      if (p.punteggio !== null && p.punteggio !== undefined) pezzi.push(`Punteggio ${numero(p.punteggio)}.`);
      if (p.ultimoContatto) pezzi.push(`Ultimo contatto ${quantoFa(p.ultimoContatto, giornoLocale(orologio()))}.`);
      if (p.conteggi.length) pezzi.push(`${p.conteggi.map((c) => `${c.etichetta}: ${c.numero}${c.unita ? ` ${c.unita}` : ''}`).join(' · ')}.`);
      rispondi(ordine, pezzi.join(' '), { rif: { tipo: 'persona', id: p.nome } });
      return `Scheda di ${p.nome}.`;
    }

    if (richiesta.cosa === 'bozza') {
      const { bozza, nuova, persona } = await bozzaPer(richiesta.argomento);
      rispondi(
        ordine,
        nuova ? `Bozza per ${persona.nome} pronta in Da rispondere. La invii tu.` : `C'è già una bozza per ${persona.nome} in Da rispondere.`,
        { rif: { tipo: 'bozza', id: bozza.id } },
      );
      return `Bozza per ${persona.nome}.`;
    }

    if (richiesta.cosa === 'giorno') {
      let salvato = dati.leggiGiorno();
      if (!salvato) {
        await giro.gira();
        salvato = dati.leggiGiorno();
      }
      if (!salvato) {
        rispondi(ordine, senzaSbk ? 'Il riassunto di oggi non c\'è ancora: lo prepara il cervello alla prima lettura delle fonti.' : 'Il brief di oggi non c\'è ancora: SBK non me l\'ha dato.');
        return 'Brief non disponibile.';
      }
      rispondi(ordine, salvato.giorno.sintesi || 'Il brief di oggi è in Oggi.', { rif: { tipo: 'giorno', id: salvato.giorno.data } });
      return 'Brief di oggi.';
    }

    if (richiesta.cosa === 'raffreddamento') {
      const esito = await sbk.raffreddamento();
      dati.salvaRaffreddamento(esito);
      rispondi(
        ordine,
        esito.righe.length
          ? `Si stanno raffreddando: ${elenco(esito.righe.map((r) => `${r.nome} (${numero(r.rapporto)} volte il suo ritmo)`))}.`
          : 'Nessuna relazione si sta raffreddando.',
      );
      return 'Relazioni che si raffreddano.';
    }

    if (richiesta.cosa === 'giro') {
      const esito = await giro.gira();
      rispondi(ordine, esito.errori.length ? `Giro fatto, ma qualcosa non è andato: ${esito.errori.join('; ')}` : 'Giro fatto: è tutto aggiornato.');
      return 'Giro fatto.';
    }

    const risposta = await sbk.cerca(richiesta.argomento);
    if (risposta.vuota || !risposta.risposta) {
      rispondi(ordine, 'SBK non ha trovato niente su questo nelle sue fonti. Per gli ordini di lavoro serve il cervello acceso.', { fonti: risposta.fonti });
      return 'Nessun risultato.';
    }
    rispondi(ordine, risposta.risposta, { fonti: risposta.fonti });
    return 'Risposta dalla memoria di SBK.';
  }

  async function eseguiDecisione(ordine) {
    const decisione = dati.leggiDecisioni().find((d) => d.id === ordine.decisione.id);
    if (!decisione) throw new ErroreSbk('Non trovo più la domanda a cui hai risposto.', 'errore');
    if (decisione.tipo === 'riallaccio') {
      if (ordine.decisione.risposta === 'no') {
        rispondi(ordine, `Va bene: per ${config.giro.giorniSilenzio} giorni non ti richiedo di ${decisione.persona}.`);
        return 'Risposta: no.';
      }
      const { bozza, persona } = await bozzaPer(decisione.persona);
      rispondi(ordine, `Bozza per riallacciare con ${persona.nome} pronta in Da rispondere. La invii tu.`, { rif: { tipo: 'bozza', id: bozza.id } });
      return `Bozza per ${persona.nome}.`;
    }
    return 'Risposta registrata.';
  }

  /** Senza SBK (modalità vero) queste richieste le può soddisfare solo il cervello, cercando nelle fonti. */
  const SENZA_SBK = ['persona', 'bozza', 'raffreddamento', 'domanda'];
  // SBK vero (contratto `cli`) oggi dà le schede e basta: ricerca e bozze restano spente. Per tutto tranne le
  // schede ci si comporta come senza SBK; per una scheda si chiede prima a lui, e se non conosce la persona
  // la cerca il cervello nelle fonti.
  const soloSchede = config.sbk.tipo === 'comando' && config.sbk.contratto === 'cli';
  const senzaSbk = config.sbk.tipo !== 'comando' || soloSchede;

  /** La scheda di SBK vero per un messaggio «chi è …», oppure `null` se non la chiede o SBK non conosce la persona. */
  async function schedaDaSbkVero(ordine) {
    if (!soloSchede || ordine.tipo !== 'testo' || ordine.immagini?.length) return null;
    const richiesta = interpreta(ordine.testo);
    if (richiesta.cosa !== 'persona') return null;
    try {
      return await sbk.persona(richiesta.argomento);
    } catch (errore) {
      if (errore instanceof ErroreSbk) return null;
      throw errore;
    }
  }

  /**
   * Vero se al cervello si può passare un ordine: è acceso e, in modalità vero, il gancio che lo frena ha
   * dimostrato di essere attivo in questa sessione. Senza quella prova non gli si chiede di leggere niente.
   */
  function cervelloPronto() {
    return statoCervello(dati).acceso && (config.modo !== 'vero' || frenoVerificato(dati));
  }

  /** Vero se l'ordine tocca al cervello: un testo libero quando è pronto, o la risposta a una sua domanda. */
  function perIlCervello(ordine) {
    if (ordine.tipo === 'testo') {
      // un messaggio con immagini va sempre al cervello: solo lui le può guardare
      if (Array.isArray(ordine.immagini) && ordine.immagini.length) return cervelloPronto();
      const richiesta = interpreta(ordine.testo);
      // «chi sa cosa su …» lo risponde Jarvis se trova qualcuno; se no, come ogni domanda, va al cervello
      if (richiesta.cosa === 'chisa') return cervelloPronto() && !chiSaCosaDaJarvis({ config, dati, domanda: richiesta.argomento, adesso: orologio() })?.persone.length;
      return (richiesta.cosa === 'domanda' || (senzaSbk && SENZA_SBK.includes(richiesta.cosa))) && cervelloPronto();
    }
    // le risposte alle domande che ha fatto lui: le sue (`cervello`), le conferme dei comandi (`conferma`) e gli
    // accessi da rifare (`accesso`)
    if (ordine.tipo === 'decisione') return ['cervello', 'conferma', 'accesso'].includes(dati.leggiDecisioni().find((d) => d.id === ordine.decisione.id)?.tipo);
    return false;
  }

  /**
   * Se il cervello è spento: i messaggi che gli erano stati affidati tornano all'esecutore, gli ordini che Jarvis
   * gli aveva scritto da solo («leggi le fonti», «prepara il brief») si chiudono in silenzio, e quelli che aveva
   * già preso si chiudono come bloccati, dicendolo.
   */
  function riprendi() {
    if (statoCervello(dati).acceso) return;
    for (const ordine of dati.ordiniPerCervello({ tutti: true })) {
      if (ordine.stato === 'nuovo' && ordine.tipo === 'testo') {
        dati.affidaOrdine(ordine.id, null);
      } else if (ordine.stato === 'nuovo' && ['fonti', 'brief', 'storico'].includes(ordine.tipo)) {
        if (dati.prendiOrdine(ordine.id)) dati.chiudiOrdine(ordine.id, { stato: 'bloccato', esito: 'Il cervello era spento.' });
      } else if (ordine.stato === 'preso') {
        dati.chiudiOrdine(ordine.id, { stato: 'bloccato', esito: 'Il cervello si è spento mentre ci lavorava.' });
        dati.aggiungiMessaggio({ da: 'sistema', testo: 'Il cervello si è spento mentre lavorava a un ordine: riaccendilo e ridaglielo.', ordine: ordine.id });
      }
    }
  }

  /** Vero se c'è qualcosa che l'esecutore deve fare adesso. */
  function daFare() {
    if (dati.ordiniNuovi().length) return true;
    if (statoCervello(dati).acceso) return false;
    return dati.ordiniPerCervello({ tutti: true }).some((o) => o.stato === 'preso' || ['testo', 'fonti', 'brief', 'storico'].includes(o.tipo));
  }

  async function eseguiUno(ordine) {
    const schedaPronta = await schedaDaSbkVero(ordine);
    if (!schedaPronta && perIlCervello(ordine)) {
      if (dati.affidaOrdine(ordine.id, 'cervello') && ordine.tipo === 'decisione' && !statoCervello(dati).acceso) {
        dati.aggiungiMessaggio({ da: 'sistema', testo: 'Risposta registrata: il cervello la legge appena si riaccende.', ordine: ordine.id });
      }
      return;
    }
    const preso = dati.prendiOrdine(ordine.id);
    if (!preso) return;
    try {
      let esito;
      if (preso.tipo === 'testo') esito = await eseguiTesto(preso, schedaPronta);
      else if (preso.tipo === 'decisione') esito = await eseguiDecisione(preso);
      else {
        const giroFatto = await giro.gira();
        esito = giroFatto.errori.length ? `Giro con errori: ${giroFatto.errori.join('; ')}` : 'Giro fatto.';
      }
      dati.chiudiOrdine(preso.id, { stato: 'fatto', esito });
    } catch (errore) {
      const perche = frase(errore);
      // «SBK non lo conosce» è una risposta, non un guasto: l'ordine è fatto
      const risposta = errore instanceof ErroreSbk && errore.tipo === 'non-trovato';
      rispondi(preso, risposta ? perche : `Non ci sono riuscito: ${perche}`);
      dati.chiudiOrdine(preso.id, { stato: risposta ? 'fatto' : 'bloccato', esito: perche });
    }
    try {
      giro.ricalcolaTask();
    } catch {
      // l'elenco dei task si rifà comunque al prossimo giro
    }
  }

  /**
   * Esegue tutti gli ordini nuovi, uno alla volta, dal più vecchio.
   * @returns {Promise<number>} quanti ne ha presi
   */
  async function esegui() {
    if (alLavoro) return 0;
    alLavoro = true;
    let fatti = 0;
    try {
      riprendi();
      for (;;) {
        const nuovi = dati.ordiniNuovi();
        if (nuovi.length === 0) break;
        for (const ordine of nuovi) {
          await eseguiUno(ordine);
          fatti += 1;
        }
      }
    } finally {
      alLavoro = false;
    }
    return fatti;
  }

  return { esegui, daFare, alLavoro: () => alLavoro };
}
