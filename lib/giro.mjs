// Il giro proattivo: quello che rende SBK «attivo». A ogni passaggio Jarvis chiede a SBK cosa c'è da fare e
// prepara il lavoro prima che la persona lo chieda: il brief del giorno, le bozze per le email che aspettano,
// il brief prima di ogni riunione, la domanda quando una relazione si raffredda, l'elenco unico dei task.
//
// Non costa token di Jarvis: lancia i comandi di SBK. Ogni passo è separato: se uno fallisce gli altri vanno
// avanti, e l'errore finisce nello stato che il pannello mostra.

import { ErroreJarvis, ErroreSbk } from './errori.mjs';
import { elenco, giorniFra, giornoLocale, numero } from './ore.mjs';
import { leggiTaskManager } from './manager.mjs';
import { unisciTask } from './task.mjs';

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

/**
 * @param {object} cosa
 * @param {object} cosa.config
 * @param {object} cosa.dati lo strato dati (lib/dati.mjs)
 * @param {object} cosa.sbk l'adattatore (lib/sbk/adattatore.mjs)
 * @param {() => Date} [cosa.orologio]
 */
export function creaGiro({ config, dati, sbk, orologio = () => new Date() }) {
  let inCorso = false;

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

  // ----- i passi ------------------------------------------------------------------------------------------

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

  /** Prepara il brief delle riunioni che cominciano entro la finestra e non sono ancora finite. */
  async function passoBrief(riunioni) {
    const adesso = orologio().getTime();
    const finestra = config.giro.minutiPrimaRiunione * 60000;
    let cambiato = false;
    for (const riunione of riunioni) {
      const inizio = new Date(riunione.inizio).getTime();
      const fine = inizio + riunione.minuti * 60000;
      if (riunione.brief || inizio - adesso > finestra || adesso >= fine) continue;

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

  /** Rifà l'elenco unico dei task con quello che c'è adesso nei dati. Serve anche fuori dal giro. */
  function riunisciTask(taskSbk, taskManager) {
    const task = unisciTask({
      sbk: taskSbk,
      manager: taskManager,
      bozze: dati.leggiBozze(),
      riunioni: dati.leggiRiunioni(),
      decisioni: dati.leggiDecisioni(),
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
      await passo('giorno', passoGiorno);
      const esitoTask = await passo('task di SBK', () => sbk.task());
      await passo('risposte', passoRisposte);
      await passo('raffreddamento', passoRaffreddamento);
      const taskSbk = esitoTask?.task ?? null;
      if (taskSbk) {
        const riunioni = await passo('riunioni', () => aggiornaRiunioni(taskSbk));
        if (riunioni) await passo('brief delle riunioni', () => passoBrief(riunioni));
      }
      const taskManager = await passo('task manager', () => leggiTaskManager(config));
      // se una delle due fonti non ha risposto si tengono i suoi task di prima, per non farli sparire
      await passo('elenco dei task', () => riunisciTask(taskSbk ?? prima.fonti?.sbk ?? [], taskManager ?? prima.fonti?.manager ?? []));

      const errori = passi.filter((p) => p.esito === 'errore');
      const diSbk = passi.filter((p) => !['task manager', 'elenco dei task'].includes(p.nome));
      const sbkOk = !diSbk.some((p) => p.sbk === 'non-raggiungibile') && diSbk.some((p) => p.esito === 'ok');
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
        },
        scartati: esitoTask?.scartati ?? 0,
      });
      return { esito, passi, errori: errori.map((p) => `${p.nome}: ${p.errore}`) };
    } finally {
      inCorso = false;
    }
  }

  /** Ricalcola solo l'elenco dei task dalle fonti dell'ultimo giro: dopo un'azione della persona, senza chiamare SBK. */
  function ricalcolaTask() {
    const stato = dati.leggiStato();
    return riunisciTask(stato.fonti?.sbk ?? [], stato.fonti?.manager ?? []);
  }

  return { gira, ricalcolaTask, scheda, inCorso: () => inCorso };
}
