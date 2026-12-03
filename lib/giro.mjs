// Il giro proattivo: a ogni passaggio Jarvis prepara il lavoro prima che la persona lo chieda.
//
// - Con SBK collegato (modalità esempio, e domani con SBK vero): chiede a SBK cosa c'è da fare e ne ricava il
//   brief del giorno, le bozze per le email che aspettano, il brief prima di ogni riunione, la domanda quando una
//   relazione si raffredda. Non costa token di Jarvis: lancia i comandi di SBK.
// - In modalità vero senza SBK: legge da solo, in sola lettura, le PR (`gh`) e le cartelle di lavoro; e dice al
//   cervello quando è ora di rileggere le fonti o di preparare il brief di una riunione, scrivendogli un ordine.
//   Solo in orario di lavoro e solo se il cervello è acceso.
//
// Ogni passo è separato: se uno fallisce gli altri vanno avanti, e l'errore finisce nello stato del pannello.

import { frenoVerificato, statoCervello } from './cervello.mjs';
import { controllaCollegamenti } from './collegamenti.mjs';
import { chiediLettura, fontiMaiLette, serverBloccati } from './collega/connettori.mjs';
import { leggiSceltaTask } from './collega/taskmanager.mjs';
import { ultimiTaskFonti } from './fonti.mjs';
import { ErroreJarvis, ErroreSbk } from './errori.mjs';
import { leggiPr } from './github.mjs';
import { leggiTaskManager } from './manager.mjs';
import { leggiSessioni } from './orca.mjs';
import { elenco, giorniFra, giornoLocale, numero, oraLocale } from './ore.mjs';
import { unisciTask } from './task.mjs';
import { aggiornaSbkSeServe } from './sbk/automatica.mjs';
import { sbkHaDati } from './sbk/incluso.mjs';
import { ciSonoLavoriPerIlGiro, passoSuMisura } from './sumisura.mjs';

const MINUTI_FRA_LE_PR = 10;
const TENTATIVI_DI_BRIEF = 2;

/** La frase da mostrare per un errore: quella dei nostri errori, mai i dettagli di un errore inatteso. */
export function frase(errore) {
  return errore instanceof ErroreJarvis ? errore.message : 'Errore inatteso.';
}

/** La scheda corta di una persona: quello che serve nelle bozze e nei brief. */
export function breve(persona) {
  return {
    nome: persona.nome,
    email: persona.email ?? null,
    azienda: persona.azienda ?? null,
    punteggio: persona.punteggio ?? null,
    ultimoContatto: persona.ultimoContatto ?? null,
  };
}

/** Vero se `adesso` cade nell'orario in cui si leggono le fonti (giorni della settimana e ore, in ora locale). */
export function inOrario(orario, adesso) {
  const giorno = adesso.getDay() === 0 ? 7 : adesso.getDay();
  if (!orario.giorni.includes(giorno)) return false;
  const ora = oraLocale(adesso);
  return ora >= orario.dalle && ora < orario.alle;
}

/**
 * @param {object} cosa
 * @param {object} cosa.config
 * @param {object} cosa.dati lo strato dati (lib/dati.mjs)
 * @param {object} cosa.sbk l'adattatore (lib/sbk/adattatore.mjs)
 * @param {() => Date} [cosa.orologio]
 * @param {object} [cosa.lettori] al posto di `gh` e della lettura delle cartelle, per le prove
 * @param {boolean} [cosa.preparaDaSola] vero solo per il giro del pannello: lancia la preparazione di SBK di ogni giorno
 */
export function creaGiro({ config, dati, sbk, orologio = () => new Date(), lettori = {}, preparaDaSola = false }) {
  let inCorso = false;
  let preparazione = null;
  const vero = config.modo === 'vero';
  const leggiLePr = lettori.pr ?? (() => leggiPr(config));
  const leggiLeSessioni = lettori.sessioni ?? (() => leggiSessioni(config));
  // i controlli delle fonti a cui collegarsi (lib/collegamenti.mjs): nelle prove si sostituiscono
  const proveCollegamenti = lettori.collegamenti ?? {};

  /** Chiede la scheda a SBK e la tiene da parte. Se SBK non la conosce restituisce solo il nome. */
  async function scheda(nome, email) {
    try {
      const persona = await sbk.persona(nome);
      dati.ricordaPersona(persona);
      return persona;
    } catch (errore) {
      if (errore instanceof ErroreSbk && errore.tipo === 'non-trovato') return { nome, email: email ?? null, conteggi: [], alias: [], storia: null };
      throw errore;
    }
  }

  // ----- i passi con SBK ----------------------------------------------------------------------------------

  async function passoGiorno() {
    const giorno = await sbk.giorno();
    const { nuovoGiorno } = dati.salvaGiorno(giorno);
    if (nuovoGiorno) {
      const conta = (chiave) => giorno.sezioni.filter((s) => s.chiave === chiave).reduce((n, s) => n + s.voci.length, 0);
      const urgenti = conta('urgente');
      const storie = conta('storie');
      const pezzi = [];
      if (urgenti) pezzi.push(urgenti === 1 ? '1 cosa urgente' : `${urgenti} cose urgenti`);
      if (storie) pezzi.push(storie === 1 ? '1 storia' : `${storie} storie`);
      dati.aggiungiMessaggio({
        da: 'jarvis',
        testo: `Il brief di oggi è pronto${pezzi.length ? `: ${elenco(pezzi)}` : ''}.`,
        rif: { tipo: 'giorno', id: giorno.data },
      });
    }
  }

  async function passoRisposte() {
    const { email } = await sbk.daRispondere();
    const gia = dati.leggiBozze();
    const nuove = [];
    for (const voce of email) {
      const presente = gia.some(
        (b) =>
          b.motivo === 'risposta' &&
          ((voce.email && b.persona?.email?.toLowerCase() === voce.email.toLowerCase()) || b.persona?.nome?.toLowerCase() === voce.nome.toLowerCase()) &&
          (b.oggettoRicevuto ?? '').toLowerCase() === (voce.oggetto ?? '').toLowerCase(),
      );
      if (presente) continue;
      const persona = await scheda(voce.nome, voce.email);
      const bozza = await sbk.bozza(voce.email ?? voce.nome);
      const { nuova } = dati.aggiungiBozza({
        motivo: 'risposta',
        persona: { ...breve(persona), email: voce.email ?? persona.email ?? bozza.a ?? null },
        oggettoRicevuto: voce.oggetto,
        ricevuta: voce.ricevuta,
        a: bozza.a ?? voce.email ?? persona.email ?? null,
        oggetto: bozza.oggetto ?? (voce.oggetto ? `Re: ${voce.oggetto}` : null),
        testo: bozza.testo,
        fondataSu: bozza.fondataSu,
      });
      if (nuova) nuove.push(voce.nome);
    }
    if (nuove.length) {
      dati.aggiungiMessaggio({
        da: 'jarvis',
        testo:
          nuove.length === 1
            ? `Ho preparato la bozza di risposta per ${nuove[0]}. La trovi in Da rispondere.`
            : `Ho preparato ${nuove.length} bozze di risposta: ${elenco(nuove)}. Le trovi in Da rispondere.`,
      });
    }
  }

  async function passoRaffreddamento() {
    const esito = await sbk.raffreddamento();
    dati.salvaRaffreddamento(esito);
    const oggi = giornoLocale(orologio());
    const decisioni = dati.leggiDecisioni();
    const bozze = dati.leggiBozze();
    for (const r of esito.righe.filter((x) => x.livello === 'freddo')) {
      const chiave = `riallaccio:${r.nome.toLowerCase()}`;
      const precedenti = decisioni.filter((d) => d.chiave === chiave);
      // già chiesto e ancora aperto, oppure risposto da poco: non si richiede
      const recente = precedenti.some(
        (d) => d.stato === 'aperta' || (d.risposto && giorniFra(giornoLocale(new Date(d.risposto)), oggi) < config.giro.giorniSilenzio),
      );
      const giaInBozza = bozze.some((b) => b.motivo === 'riallaccio' && b.persona?.nome?.toLowerCase() === r.nome.toLowerCase() && b.stato === 'pronta');
      if (recente || giaInBozza) continue;
      const { nuova } = dati.apriDecisione({
        chiave,
        tipo: 'riallaccio',
        persona: r.nome,
        domanda: `${r.nome} si sta raffreddando. Preparo una bozza per riallacciare?`,
        dettaglio: `È a ${numero(r.rapporto)} volte il suo ritmo abituale (cerchia «${r.cerchia}»). Se dici sì la bozza la scrive SBK e la invii tu.`,
      });
      if (nuova) {
        dati.aggiungiMessaggio({ da: 'jarvis', testo: `${r.nome} si sta raffreddando: ti ho chiesto in Da decidere se preparo una bozza.` });
      }
    }
  }

  /** Aggiorna l'elenco delle riunioni con quelle che SBK segnala e toglie quelle finite da più di un'ora. */
  function aggiornaRiunioni(taskSbk) {
    const adesso = orologio();
    const note = new Map(dati.leggiRiunioni().map((r) => [r.id, r]));
    for (const t of taskSbk) {
      if (t.tipo !== 'meeting_prep' || !t.riunione) continue;
      const prima = note.get(t.riunione.id);
      // se la riunione è stata spostata il brief vecchio non vale più
      const spostata = prima && prima.inizio !== t.riunione.inizio;
      note.set(t.riunione.id, {
        ...t.riunione,
        taskId: t.id,
        vista: prima?.vista ?? adesso.toISOString(),
        brief: prima && !spostata ? prima.brief ?? null : null,
      });
    }
    const limite = adesso.getTime() - 3600000;
    const riunioni = [...note.values()]
      .filter((r) => new Date(r.inizio).getTime() + r.minuti * 60000 > limite)
      .sort((a, b) => (a.inizio < b.inizio ? -1 : 1));
    dati.salvaRiunioni(riunioni);
    return riunioni;
  }

  /** Vero se la riunione comincia entro la finestra, non è finita e non ha ancora il brief. */
  function vuoleIlBrief(riunione) {
    const adesso = orologio().getTime();
    const inizio = new Date(riunione.inizio).getTime();
    return !riunione.brief && inizio - adesso <= config.giro.minutiPrimaRiunione * 60000 && adesso < inizio + riunione.minuti * 60000;
  }

  /** Prepara con SBK il brief delle riunioni che cominciano entro la finestra e non sono ancora finite. */
  async function passoBrief(riunioni) {
    const adesso = orologio().getTime();
    let cambiato = false;
    for (const riunione of riunioni.filter(vuoleIlBrief)) {
      const inizio = new Date(riunione.inizio).getTime();
      const partecipanti = [];
      for (const p of riunione.partecipanti) {
        const persona = await scheda(p.nome, p.email);
        const attuale = persona.storia?.ruoli?.find((ruolo) => !ruolo.a && !ruolo.sostituitoDa) ?? persona.storia?.ruoli?.[0];
        partecipanti.push({
          ...breve(persona),
          email: persona.email ?? p.email ?? null,
          ruolo: attuale ? attuale.valore : null,
          promesse: (persona.storia?.promesse ?? []).filter((x) => x.aperta).map((x) => x.testo).slice(0, 5),
        });
      }
      let punti = null;
      try {
        const risposta = await sbk.cerca(`What is still open on ${riunione.argomento ?? riunione.titolo}?`);
        if (!risposta.vuota) punti = { risposta: risposta.risposta, fonti: risposta.fonti };
      } catch (errore) {
        // i punti aperti sono un di più: senza, il brief esce lo stesso con le schede
        if (!(errore instanceof ErroreSbk)) throw errore;
      }
      riunione.brief = { preparato: orologio().toISOString(), partecipanti, punti };
      cambiato = true;

      const minuti = Math.round((inizio - adesso) / 60000);
      const quando = minuti > 1 ? `Tra ${minuti} minuti c'è` : minuti >= 0 ? 'Sta per cominciare' : 'È già cominciata';
      dati.aggiungiMessaggio({
        da: 'jarvis',
        testo: `${quando} «${riunione.titolo}»: il brief è pronto in Oggi.`,
        rif: { tipo: 'riunione', id: riunione.id },
      });
    }
    if (cambiato) dati.salvaRiunioni(riunioni);
  }

  // ----- i passi della modalità vero ------------------------------------------------------------------------

  /** Le PR aperte, lette con `gh` al massimo ogni dieci minuti. Se `gh` non risponde restano quelle di prima. */
  async function passoPr(prima) {
    const ultima = prima.pr?.lette ? new Date(prima.pr.lette).getTime() : 0;
    if (orologio().getTime() - ultima < MINUTI_FRA_LE_PR * 60000) return prima.pr;
    const pr = await leggiLePr();
    dati.salvaPr(pr);
    return { lette: orologio().toISOString() };
  }

  /** Toglie le riunioni finite da più di un'ora (in modalità vero le aggiunge il cervello con `fonte riunioni`). */
  function pulisciRiunioni() {
    const limite = orologio().getTime() - 3600000;
    const tutte = dati.leggiRiunioni();
    const vive = tutte.filter((r) => new Date(r.inizio).getTime() + r.minuti * 60000 > limite);
    if (vive.length !== tutte.length) dati.salvaRiunioni(vive);
    return vive;
  }

  /**
   * Scrive gli ordini per il cervello: «leggi le fonti» ogni tot minuti in orario di lavoro, e «prepara il brief»
   * per ogni riunione entrata nella finestra. Solo se il cervello è acceso: senza, gli ordini resterebbero lì.
   */
  /** Il task manager dell'assistente installato, collegato e mai letto dopo il collegamento: `[{ id: 'task', dal }]`. */
  function taskManagerMaiLetto() {
    try {
      if (!config.installato || config.taskManager?.tipo !== 'fonti') return [];
      const scelta = leggiSceltaTask(config.cartellaDati);
      if (!scelta.acceso || !scelta.server || !config.fonti.connettori.includes(scelta.server)) return [];
      const ultimi = ultimiTaskFonti(dati);
      const letto = ultimi && (!scelta.dal || Date.parse(ultimi.aggiornato) >= Date.parse(scelta.dal));
      return letto ? [] : [{ id: 'task', dal: scelta.dal }];
    } catch {
      return [];
    }
  }

  function passoOrdini(prima, riunioni) {
    const ricordo = { ultimoOrdine: prima.fonti?.ultimoOrdine ?? null, brief: { ...(prima.fonti?.brief ?? {}) }, prime: { ...(prima.fonti?.prime ?? {}) } };
    if (!statoCervello(dati).acceso) return ricordo;
    // senza la prova che il gancio è attivo in questa sessione, al cervello non si chiede di leggere niente
    if (!frenoVerificato(dati)) return ricordo;
    const adesso = orologio();
    const passati = ricordo.ultimoOrdine ? adesso.getTime() - new Date(ricordo.ultimoOrdine).getTime() : Infinity;
    // senza connettori il cervello non ha fonti da rileggere (nell'assistente installato Slack, posta, calendario e gli
    // strumenti li legge il pannello): un ordine «fonti» consumerebbe il piano Claude per niente
    // il task manager dell'installato ha un ritmo suo (`taskManager.minuti`, più lento): `fonti.minuti` regola anche le
    // letture del pannello, che non devono rallentare
    // lo stesso per Slack, posta e calendario collegati «con Claude» (`minutiConnettori`, lib/collega/connettori.mjs)
    const ogni = Math.max(config.fonti.minuti, Number(config.taskManager?.minuti) || 0, Number(config.minutiConnettori) || 0);
    // un connettore «con Claude» che non si può usare (da autorizzare) non vale un ordine a ritmo: il cervello non lo legge
    const bloccati = serverBloccati(config);
    const daLeggere = config.fonti.connettori.filter((x) => !bloccati.includes(x));
    if (daLeggere.length > 0 && inOrario(config.fonti.orario, adesso) && passati >= ogni * 60000) {
      dati.creaOrdine({ tipo: 'fonti' });
      ricordo.ultimoOrdine = adesso.toISOString();
    }
    // una fonte «con Claude» collegata e mai letta: la prima lettura parte subito, senza aspettare il ritmo, quando la
    // verifica riesce a cervello acceso e quando il cervello si accende; anche fuori orario, come «Rileggi adesso».
    // Una volta per collegamento e per accensione del cervello: se non riesce, si torna al ritmo di sempre (niente
    // ordini ogni due minuti sul piano della persona).
    // Lo stesso per il task manager collegato e mai letto (nessuna lettura riuscita dopo il collegamento).
    const cervello = statoCervello(dati).dal ?? '';
    const prime = {};
    for (const { id, dal } of [...fontiMaiLette(config), ...taskManagerMaiLetto()]) {
      const volta = `${dal ?? ''}|${cervello}`;
      prime[id] = volta;
      if (ricordo.prime[id] === volta) continue;
      if (id !== 'task') chiediLettura(config.cartellaDati, id, adesso);
      dati.creaOrdine({ tipo: 'fonti' }); // ce n'è al massimo uno aperto
      ricordo.ultimoOrdine = adesso.toISOString();
    }
    ricordo.prime = prime;
    const vive = new Set(riunioni.map((r) => r.id));
    for (const id of Object.keys(ricordo.brief)) if (!vive.has(id)) delete ricordo.brief[id];
    const aperti = dati.ordiniPerCervello({ tutti: true }).filter((o) => o.tipo === 'brief').map((o) => o.riunione);
    for (const riunione of riunioni.filter(vuoleIlBrief)) {
      // se il cervello non riesce a prepararlo non si insiste all'infinito
      if (aperti.includes(riunione.id) || (ricordo.brief[riunione.id] ?? 0) >= TENTATIVI_DI_BRIEF) continue;
      dati.creaOrdine({ tipo: 'brief', riunione: riunione.id });
      ricordo.brief[riunione.id] = (ricordo.brief[riunione.id] ?? 0) + 1;
    }
    return ricordo;
  }

  // ----- l'elenco unico dei task ----------------------------------------------------------------------------

  /** Rifà l'elenco unico dei task con quello che c'è adesso nei dati. Serve anche fuori dal giro. */
  function riunisciTask(taskSbk, taskManager) {
    const task = unisciTask({
      sbk: taskSbk,
      manager: taskManager,
      bozze: dati.leggiBozze(),
      riunioni: dati.leggiRiunioni(),
      decisioni: dati.leggiDecisioni(),
      pr: dati.leggiPr(),
      sessioni: dati.leggiSessioni(),
      statoPersona: dati.leggiTaskStato(),
      config,
      adesso: orologio(),
    });
    dati.salvaTask(task);
    return task;
  }

  // ----- il giro ------------------------------------------------------------------------------------------

  /**
   * Fa un giro completo. Non dà mai errore: restituisce l'esito, con i passi riusciti e quelli falliti.
   * @returns {Promise<{ esito: 'ok'|'parziale'|'errore', passi: object[], errori: string[] }>}
   */
  async function gira() {
    if (inCorso) return { esito: 'ok', passi: [], errori: [], saltato: true };
    inCorso = true;
    // SBK si guarda a ogni giro: nell'assistente installato si accende e si spegne dal pannello (lib/sbk/incluso.mjs)
    const conSbk = config.sbk.tipo === 'comando';
    // SBK vero (contratto `cli`) oggi dà schede, task e raffreddamento; brief e bozze no. Il giro gli chiede solo
    // quello, e il resto (giorno, risposte, brief delle riunioni) resta a chi lo faceva già.
    const sbkVero = conSbk && config.sbk.contratto === 'cli';
    // SBK incluso e acceso ma mai preparato: non ha ancora dati, non c'è niente da chiedergli e non è un guasto
    const sbkSenzaDati = sbkVero && config.sbk.incluso === true && !sbkHaDati(config);
    const prima = dati.leggiStato();
    const inizio = orologio();
    const numeroGiro = (prima.giro?.numero ?? 0) + 1;
    dati.salvaStato({ ...prima, giro: { ...(prima.giro ?? {}), inCorso: true, inizioCorrente: inizio.toISOString() } });

    const passi = [];
    async function passo(nome, fn) {
      const t0 = Date.now();
      try {
        const valore = await fn();
        passi.push({ nome, esito: 'ok', ms: Date.now() - t0 });
        return valore;
      } catch (errore) {
        passi.push({ nome, esito: 'errore', ms: Date.now() - t0, errore: frase(errore), sbk: errore instanceof ErroreSbk ? errore.tipo : null });
        return undefined;
      }
    }

    try {
      let taskSbk = [];
      let scartati = 0;
      if (sbkVero && !sbkSenzaDati) {
        const esitoTask = await passo('task di SBK', () => sbk.task());
        taskSbk = esitoTask?.task ?? null;
        scartati = esitoTask?.scartati ?? 0;
        // senza i dati del calendario SBK non calcola il raffreddamento: non è un guasto, si salta e basta
        await passo('raffreddamento', async () => {
          try {
            dati.salvaRaffreddamento(await sbk.raffreddamento());
          } catch (errore) {
            if (!(errore instanceof ErroreSbk) || errore.tipo !== 'non-disponibile') throw errore;
          }
        });
      } else if (conSbk && !sbkVero) {
        await passo('giorno', passoGiorno);
        const esitoTask = await passo('task di SBK', () => sbk.task());
        await passo('risposte', passoRisposte);
        await passo('raffreddamento', passoRaffreddamento);
        taskSbk = esitoTask?.task ?? null;
        scartati = esitoTask?.scartati ?? 0;
        if (taskSbk) {
          const riunioni = await passo('riunioni', () => aggiornaRiunioni(taskSbk));
          if (riunioni) await passo('brief delle riunioni', () => passoBrief(riunioni));
        }
      }

      let ricordoPr = prima.pr ?? null;
      let ricordoFonti = prima.fonti ?? null;
      if (vero) {
        if (config.fonti.github.attivo) ricordoPr = (await passo('PR su GitHub', () => passoPr(prima))) ?? ricordoPr;
        if (config.fonti.orca.cartella) await passo('cartelle di lavoro', () => dati.salvaSessioni(leggiLeSessioni()));
        const riunioni = await passo('riunioni', pulisciRiunioni);
        ricordoFonti = (await passo('ordini per il cervello', () => passoOrdini(prima, riunioni ?? []))) ?? ricordoFonti;
        // la preparazione di SBK di ogni giorno, se è accesa in configurazione: parte in sottofondo, il giro e gli
        // ordini non la aspettano (lib/sbk/automatica.mjs). Solo dal giro del pannello (`preparaDaSola`, avvia.mjs):
        // `node jarvis.mjs giro`, lanciato dalla persona o dal cervello, non la fa partire
        if (preparaDaSola && config.sbk.contenitore?.ogniGiorno) {
          const adesso = orologio();
          preparazione = aggiornaSbkSeServe({ config, dati, adesso, inOrarioDiLavoro: inOrario(config.fonti.orario, adesso), prepara: lettori.preparaSbk })
            .catch(() => null);
        }
      }

      // Le fonti a cui la persona si deve collegare: controlli innocui, solo se la configurazione ne elenca.
      // I comandi si rilanciano al massimo ogni `fonti.minuti` e, in modalità vero, solo in orario di lavoro.
      if (config.fonti.elenco.length > 0) {
        await passo('fonti collegate', () =>
          controllaCollegamenti({ config, dati, adesso: orologio(), leggeri: vero && !inOrario(config.fonti.orario, orologio()), prove: proveCollegamenti }),
        );
      }

      // gli appuntamenti e i riquadri su misura della persona (lib/sumisura.mjs): un ordine per il cervello all'ora
      // giusta; i riquadri si aggiornano solo nelle ore di lavoro
      if (ciSonoLavoriPerIlGiro(config.cartellaDati)) {
        await passo('su misura', () => passoSuMisura({ cartellaDati: config.cartellaDati, dati, adesso: orologio(), inOrario: inOrario(config.fonti.orario, orologio()) }));
      }

      const taskManager = await passo('task manager', () => leggiTaskManager(config, dati));
      // se una delle due fonti non ha risposto si tengono i suoi task di prima, per non farli sparire
      await passo('elenco dei task', () => riunisciTask(taskSbk ?? prima.fonti?.sbk ?? [], taskManager ?? prima.fonti?.manager ?? []));

      const errori = passi.filter((p) => p.esito === 'errore');
      const diSbk = conSbk && !sbkSenzaDati ? passi.filter((p) => ['giorno', 'task di SBK', 'risposte', 'raffreddamento', 'riunioni', 'brief delle riunioni'].includes(p.nome)) : [];
      const sbkOk = !conSbk || sbkSenzaDati || (!diSbk.some((p) => p.sbk === 'non-raggiungibile') && diSbk.some((p) => p.esito === 'ok'));
      const esito = errori.length === 0 ? 'ok' : errori.length === passi.length ? 'errore' : 'parziale';
      const primoErroreSbk = diSbk.find((p) => p.esito === 'errore');

      // un solo avviso quando SBK smette di rispondere e uno quando torna, non uno a ogni giro
      const eraOk = prima.sbk?.ok !== false;
      if (!sbkOk && eraOk) dati.aggiungiMessaggio({ da: 'sistema', testo: `SBK non risponde: ${primoErroreSbk?.errore ?? 'errore sconosciuto'}` });
      if (sbkOk && !eraOk) dati.aggiungiMessaggio({ da: 'sistema', testo: 'SBK è tornato a rispondere.' });

      dati.salvaStato({
        giro: {
          numero: numeroGiro,
          inizio: inizio.toISOString(),
          fine: orologio().toISOString(),
          esito,
          inCorso: false,
          passi: passi.map(({ sbk: _tipo, ...resto }) => resto),
        },
        sbk: sbkOk ? { ok: true } : { ok: false, errore: primoErroreSbk?.errore ?? 'SBK non risponde.' },
        fonti: {
          sbk: taskSbk ?? prima.fonti?.sbk ?? [],
          manager: taskManager ?? prima.fonti?.manager ?? [],
          ultimoOrdine: ricordoFonti?.ultimoOrdine ?? null,
          brief: ricordoFonti?.brief ?? {},
          prime: ricordoFonti?.prime ?? {},
        },
        pr: ricordoPr,
        scartati,
      });
      return { esito, passi, errori: errori.map((p) => `${p.nome}: ${p.errore}`) };
    } finally {
      inCorso = false;
    }
  }

  /** Ricalcola solo l'elenco dei task dalle fonti dell'ultimo giro: dopo un'azione della persona, senza chiamare SBK. */
  function ricalcolaTask() {
    const stato = dati.leggiStato();
    // in modalità vero i task li ha appena passati il cervello: si rileggono, non si aspetta il giro dopo
    // senza task manager (appena scollegato dalla pagina) i task letti prima non restano fino al giro dopo
    const manager = config.taskManager.tipo === 'fonti' ? leggiTaskManager(config, dati) : config.taskManager.tipo === 'nessuno' ? [] : stato.fonti?.manager ?? [];
    return riunisciTask(stato.fonti?.sbk ?? [], manager);
  }

  // `preparazione()`: la preparazione di SBK partita dall'ultimo giro, se ne è partita una (le prove la aspettano)
  return { gira, ricalcolaTask, scheda, inCorso: () => inCorso, preparazione: () => preparazione };
}
