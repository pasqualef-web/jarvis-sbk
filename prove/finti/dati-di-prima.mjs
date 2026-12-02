// Una cartella dell'assistente installato fatta da una versione di prima (la 0.1.5 o la 0.1.6), con il codice di
// quella versione: lo usa la prova dell'aggiornamento (prove/aggiornamento.test.mjs), che poi la apre con il codice di
// adesso. La usa anche la prova vera dell'installabile, con il kit della versione installata prima.
//
//   node prove/finti/dati-di-prima.mjs <radice della versione di prima> <cartella dell'assistente> [porta del database finto]
//
// <radice della versione di prima> è il suo codice tirato fuori da git (lib/, pannello/, avvia.mjs, prove/finti/ …).
// Da lì si prendono SOLO le sue funzioni e i suoi finti: la configurazione come la scrive `--installato`, il nome e la
// home scelti nel pannello, «Come scrivo», la memoria, le 8 fonti collegate con chiavi finte e la prima lettura di
// Slack e del calendario. Dalla 0.1.6 anche il task manager collegato e i task fatti entrare dal cervello, senza il
// suo «com'è andata» (fonti-stato.json): come la cartella vera di chi l'ha già usato. Dalla 0.1.8 anche il database
// collegato, con l'elenco delle tabelle letto da quella versione: un PostgreSQL FINTO, il suo (250 tabelle, che la
// 0.1.8 taglia a 200) oppure, con la porta, uno già acceso su 127.0.0.1 da chi lancia (la prova dell'installabile).
// Su Windows le credenziali si sigillano con DPAPI vero, come fa quella versione.
//
// Alla fine stampa una riga `DATI-PRIMA {…}`: le chiavi finte usate e quello che la versione di prima stessa legge in
// quella cartella, per il confronto. Persone, aziende e chiavi sono INVENTATE. Nessuna richiesta esce da questo
// computer: Slack, calendario e strumenti sono `fetch` finti, la posta è un server IMAP finto su 127.0.0.1, il task
// manager non si chiama (la scelta si salva come la salva il pannello dopo una prova riuscita).

import fs from 'node:fs';

import path from 'node:path';
import { pathToFileURL } from 'node:url';

const [radice, casa, portaDb] = process.argv.slice(2);
if (!radice || !casa || !path.isAbsolute(radice) || !path.isAbsolute(casa) || (portaDb !== undefined && !/^\d{2,5}$/.test(portaDb))) {
  console.error('Uso: node prove/finti/dati-di-prima.mjs <radice della versione di prima> <cartella dell\'assistente> [porta del database finto] (percorsi completi)');
  process.exit(2);
}

/** Un modulo della versione di prima, dal suo file. */
const diPrima = (relativo) => import(pathToFileURL(path.join(radice, relativo)).href);

// le chiavi finte degli strumenti che la versione di prima non ha fra i suoi finti (ce li ha solo dentro le sue prove)
const CLARITY = 'eyJhbGciOiJSUzI1NiJ9.eyJwcm92YSI6ImFnZ2lvcm5hbWVudG8ifQ.firmaFintaDellaProvaDiAggiornamento_0123';
const POSTHOG = 'phx_ChiaveFintaAggiornamento0123456789abcdefghijk';
const POSTHOG_PROGETTO = '12345';
const AWS_ID = 'AKIAPROVAAGGIORNA001';
const AWS_SEGRETA = 'SegretaFintaAggiorna/0123456789+abcdefgh';
const AWS_ARN = 'arn:aws:iam::123456789012:user/squadra/lettore-allarmi';

const json = (stato, corpo) => new Response(JSON.stringify(corpo), { status: stato, headers: { 'content-type': 'application/json' } });

/**
 * Un `fetch` per tutte le fonti: Clarity, PostHog e AWS qui (risposte minime, come quelle delle prove della versione di prima),
 * tutto il resto (GitHub, Sentry, Slack, calendario) ai finti della versione di prima.
 */
function fetchDiTutti(altri) {
  return async (url, opzioni = {}) => {
    const u = new URL(url);
    const auth = new Headers(opzioni.headers).get('authorization') ?? '';
    if (u.hostname === 'www.clarity.ms') {
      if (auth !== `Bearer ${CLARITY}`) return json(401, {});
      return json(200, [{ metricName: 'Traffic', information: [{ totalSessionCount: '9554', totalBotSessionCount: '12', distantUserCount: '4210', PagesPerSessionPercentage: 1.4 }] }]);
    }
    if (u.hostname === 'eu.posthog.com') {
      if (auth !== `Bearer ${POSTHOG}`) return json(401, { type: 'authentication_error', code: 'invalid_personal_api_key' });
      if (u.pathname === `/api/projects/${POSTHOG_PROGETTO}/`) return json(200, { id: Number(POSTHOG_PROGETTO), name: 'Sito principale', timezone: 'Europe/Rome' });
      if (u.pathname === `/api/projects/${POSTHOG_PROGETTO}/query/`) return json(200, { results: [[1]], columns: ['1'] });
      return json(404, { code: 'not_found' });
    }
    if (u.hostname.endsWith('.eu-west-1.amazonaws.com')) {
      if (!auth.includes(`Credential=${AWS_ID}/`)) return json(403, { __type: 'UnrecognizedClientException', message: 'chiave sconosciuta' });
      if (u.hostname.startsWith('monitoring.')) return json(200, { MetricAlarms: [], CompositeAlarms: [] });
      if (u.hostname.startsWith('sts.')) return json(200, { GetCallerIdentityResponse: { GetCallerIdentityResult: { Arn: AWS_ARN, Account: '123456789012', UserId: 'AIDAFINTO' } } });
      return json(404, {});
    }
    return altri(url, opzioni);
  };
}

/** Un PNG quadrato da 32 pixel quanto basta per `pngInIco` della versione di prima: l'icona scelta nel pannello. */
function pngFinto() {
  const testa = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(testa, 0);
  testa.writeUInt32BE(13, 8);
  testa.write('IHDR', 12, 'latin1');
  testa.writeUInt32BE(32, 16);
  testa.writeUInt32BE(32, 20);
  return testa;
}

async function principale() {
  const adesso = new Date();
  const orologio = () => new Date(adesso);

  // avvia.mjs ha la guardia del modulo principale: importarlo non accende niente
  const { preparaInstallato } = await diPrima('avvia.mjs');
  const { caricaConfig } = await diPrima('lib/config.mjs');
  const { leggiScelte, pngInIco, salvaScelte, scriviIconaDesktop } = await diPrima('lib/aspetto.mjs');
  const { azioneStile, leggiStile, proponiRegola } = await diPrima('lib/stile.mjs');
  const { apriDati } = await diPrima('lib/dati.mjs');
  const { aggiungiStorico } = await diPrima('lib/sbk/ingresso.mjs');
  const { dimenticaPersona, memoriaPerLaPagina } = await diPrima('lib/memoria.mjs');
  const { DIRETTE, creaLettoreDiretto, credenzialiDiretta, provaDiretta, statoDirette } = await diPrima('lib/collega/dirette.mjs');
  const { cassaforte } = await diPrima('lib/cassaforte.mjs');
  const { GH, SN, serviziFinti } = await diPrima('prove/finti/strumenti-finti.mjs');
  const { INDIRIZZO, TOKEN } = await diPrima('prove/finti/dirette-finte.mjs');
  const { PASSWORD, UTENTE, serverImap } = await diPrima('prove/finti/imap-finto.mjs');

  // 1. la configurazione, come la scrive `avvia.mjs --installato` della versione di prima al primo avvio
  const fileConfig = preparaInstallato(casa);
  const { config } = caricaConfig({ file: fileConfig });
  const cartellaDati = config.cartellaDati;
  const dati = apriDati(cartellaDati, { orologio });
  // il segreto del pannello: lo scrive la versione di prima alla prima accensione, l'avviatore lo legge per riconoscerlo
  dati.leggiOCreaToken();

  // 2. il benvenuto fatto: il nome dell'assistente e il suo, colori, icona, una home composta a mano
  salvaScelte(cartellaDati, {
    assistente: 'Nora',
    persona: 'Lucia Bianchi',
    tema: 'chiaro',
    accento: 'rosa',
    icona: { forma: 'esagono' },
    home: {
      riquadri: [
        { tipo: 'chat', colonna: 1, riga: 1, larghezza: 2, altezza: 2 },
        { tipo: 'fonti', colonna: 3, riga: 1, larghezza: 1, altezza: 1 },
        { tipo: 'slack', colonna: 4, riga: 1, larghezza: 1, altezza: 1 },
        { tipo: 'sentry', colonna: 3, riga: 2, larghezza: 2, altezza: 1 },
      ],
    },
    benvenuto: { fatto: true },
  });
  // l'icona del collegamento sul Desktop riscritta dal pannello (quella scelta dalla persona)
  scriviIconaDesktop(config, pngInIco(pngFinto()));

  // 3. «Come scrivo»: le regole per tutti, una persona, una regola imparata e approvata, una proposta che aspetta
  azioneStile(cartellaDati, { azione: 'generali', testo: 'Frasi corte, tono informale, niente emoji.' }, adesso);
  azioneStile(cartellaDati, { azione: 'persona-aggiungi', chi: 'Giulia Conti', testo: 'Con Giulia si dà del tu e si saluta con «ciao».' }, adesso);
  azioneStile(cartellaDati, { azione: 'impara', acceso: true }, adesso);
  proponiRegola(cartellaDati, { regola: 'Chiude i messaggi con «a presto».', da: '12 tuoi messaggi su Slack' }, adesso);
  const daApprovare = leggiStile(cartellaDati).proposte[0];
  azioneStile(cartellaDati, { azione: 'approva', id: daApprovare.id }, adesso);
  proponiRegola(cartellaDati, { regola: 'Usa elenchi puntati per i passi.', persona: 'Paolo Riva', da: '5 tue email' }, adesso);

  // 4. le 8 fonti collegate dalla pagina Collega, con le chiavi finte
  const imap = await serverImap({ after: (fn) => chiusure.push(fn) });
  const finti = serviziFinti({ adesso });
  const fetch = fetchDiTutti(finti.prove.fetch);
  const prove = { ...finti.prove, fetch, tempoMs: 10000 };
  const campi = {
    slack: { token: TOKEN },
    posta: { server: 'imap.posta.example', porta: 993, utente: UTENTE, password: PASSWORD },
    calendario: { indirizzo: INDIRIZZO },
    github: { token: GH },
    clarity: { token: CLARITY },
    sentry: { token: SN, organizzazione: 'studio' },
    posthog: { chiave: POSTHOG, host: 'eu', progetto: POSTHOG_PROGETTO },
    cloudwatch: { idChiave: AWS_ID, chiaveSegreta: AWS_SEGRETA, regione: 'eu-west-1' },
  };
  // dalla 0.1.8: il database, sempre un PostgreSQL FINTO. Senza porta, il finto della versione di prima in questo
  // processo (la porta 9 nei campi: se il finto mancasse, la connessione sarebbe rifiutata); con la porta, quello di chi
  // lancia, su 127.0.0.1
  let proveDb = null;
  if (DIRETTE.some((d) => d.id === 'database')) {
    const finto = await diPrima('prove/finti/postgres-finto.mjs');
    if (portaDb) {
      proveDb = {};
      campi.database = { indirizzo: '127.0.0.1', porta: portaDb, database: finto.DATABASE, utente: finto.UTENTE, password: finto.PASSWORD };
    } else {
      const pg = await finto.avviaPostgresFinto({ molteTabelle: true });
      chiusure.push(() => pg.chiudi());
      proveDb = { connetti: pg.connetti };
      campi.database = { indirizzo: '', porta: '9', database: finto.DATABASE, utente: finto.UTENTE, password: finto.PASSWORD };
    }
  }
  const mancanti = DIRETTE.map((d) => d.id).filter((id) => !campi[id]);
  if (mancanti.length) throw new Error(`la versione di prima ha fonti che questa prova non collega: ${mancanti.join(', ')}`);
  for (const { id } of DIRETTE) {
    await provaDiretta({ cartellaDati, id, campi: campi[id], adesso, prove: id === 'posta' ? { connetti: imap.connetti, tempoMs: 10000 } : id === 'database' ? proveDb : prove });
  }

  // 5. la prima lettura di Slack e del calendario, come la fa partire la versione di prima appena una fonte è collegata
  const lettore = creaLettoreDiretto({ config, dati, orologio, prove });
  const letture = {};
  for (const id of ['slack', 'calendario']) {
    letture[id] = await lettore.leggi(id, { settimane: 1 });
    if (!letture[id].ok) throw new Error(`la lettura di ${id} della versione di prima non è riuscita: ${letture[id].errore}`);
  }
  await lettore.ferma();
  // il database: l'elenco delle tabelle, come lo legge la versione di prima dopo la prova (solo i nomi)
  if (proveDb) {
    const lettoreDb = creaLettoreDiretto({ config, dati, orologio, prove: proveDb });
    letture.database = await lettoreDb.leggi('database', { settimane: 1 });
    await lettoreDb.ferma();
    if (!letture.database.ok) throw new Error(`l'elenco delle tabelle della versione di prima non è riuscito: ${letture.database.errore}`);
  }

  // 6. la memoria: altre persone dal cervello (registro per SBK), una scheda, una persona dimenticata apposta
  const giorniFa = (n) => new Date(adesso.getTime() - n * 86400000).toISOString();
  aggiungiStorico({
    config,
    adesso,
    json: {
      riunioni: [{ id: 'riu-initech-1', titolo: 'Proposta Initech', inizio: giorniFa(3), minuti: 45, partecipanti: [{ nome: 'Paolo Riva', email: 'paolo.riva@initech.example' }] }],
      messaggi: [
        { fonte: 'gmail', id: 'm-1', quando: giorniFa(2), verso: 'ricevuto', titolo: 'Proposta Initech', persone: [{ nome: 'Paolo Riva', email: 'paolo.riva@initech.example' }] },
        { fonte: 'gmail', id: 'm-2', quando: giorniFa(1), verso: 'inviato', titolo: 'Re: Proposta Initech', persone: [{ nome: 'Paolo Riva', email: 'paolo.riva@initech.example' }] },
        { fonte: 'gmail', id: 'm-3', quando: giorniFa(1), verso: 'ricevuto', titolo: 'Fattura di marzo', persone: [{ nome: 'Tom Baker', email: 'tom.baker@acme.example' }] },
      ],
      persone: [{ nome: 'Paolo Riva', email: 'paolo.riva@initech.example', azienda: 'Initech', ruolo: 'CTO' }],
    },
  });
  dati.ricordaPersona({ nome: 'Chiara Fontana', email: 'chiara.fontana@mail.example', azienda: 'Studio Fontana' });
  dimenticaPersona(cartellaDati, 'tom.baker@acme.example');

  // 7. dalla 0.1.6: il task manager collegato dalla pagina (la scelta come la salva il pannello dopo una prova
  //    riuscita del connettore) e i task fatti entrare dal cervello (`fonte task`), senza il suo «com'è andata»
  let task = null;
  if (fs.existsSync(path.join(radice, 'lib', 'collega', 'taskmanager.mjs'))) {
    const { leggiSceltaTask, salvaSceltaTask } = await diPrima('lib/collega/taskmanager.mjs');
    const { importaTask, leggiTaskFonti } = await diPrima('lib/fonti.mjs');
    const quando = adesso.toISOString();
    salvaSceltaTask(cartellaDati, (s) => {
      s.prova = { quando, esito: 'ok', messaggio: 'Il connettore risponde.' };
      s.dal = quando;
      s.acceso = true;
      s.server = 'wevion';
    });
    const conTask = caricaConfig({ file: fileConfig }).config;
    importaTask(dati, {
      task: [
        { codice: 'ES-51', titolo: 'Preparare la demo per il cliente', stato: 'in corso', statoFonte: 'Doing', fase: 'Sviluppo', scadenza: giorniFa(-1).slice(0, 10) },
        { codice: 'ES-52', titolo: 'Collegare il pagamento', stato: 'in attesa', statoFonte: 'Waiting', fase: 'Integrazione', blocco: 'aspetta le chiavi dal fornitore' },
      ],
    }, { stati: conTask.fonti.statiTask });
    task = {
      scelta: leggiSceltaTask(cartellaDati),
      tipo: conTask.taskManager.tipo,
      quanti: leggiTaskFonti(dati).length,
      aggiornato: JSON.parse(fs.readFileSync(path.join(cartellaDati, 'fonti-task.json'), 'utf8')).aggiornato,
    };
  }

  const credenziali = Object.fromEntries(DIRETTE.map(({ id }) => [id, credenzialiDiretta(cartellaDati, id)]));
  // la configurazione come la vede la versione di prima a un'accensione dopo il benvenuto (con i nomi scelti)
  const riletta = caricaConfig({ file: fileConfig }).config;
  const esito = {
    fileConfig,
    cartellaDati,
    cassaforte: cassaforte()?.nome ?? null,
    campi,
    // quello che la versione di prima stessa rilegge dalla cartella: il confronto per la versione nuova
    credenziali,
    stato: statoDirette(cartellaDati),
    letture,
    scelte: leggiScelte(cartellaDati),
    stile: leggiStile(cartellaDati),
    memoria: memoriaPerLaPagina(cartellaDati),
    task,
    config: { nome: riletta.nome, persona: riletta.persona, porta: riletta.porta, installato: riletta.installato },
  };
  process.stdout.write(`DATI-PRIMA ${JSON.stringify(esito)}\n`);
}

const chiusure = [];
let codice = 0;
try {
  await principale();
} catch (errore) {
  console.error(`dati-di-prima: ${errore?.stack ?? errore}`);
  codice = 1;
} finally {
  for (const chiudi of chiusure) await Promise.resolve().then(chiudi).catch(() => {});
}
// niente resta acceso: il server IMAP finto è chiuso, i timer della versione di prima non tengono vivo il processo
process.exitCode = codice;
