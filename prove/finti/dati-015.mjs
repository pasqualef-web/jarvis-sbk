// Una cartella dell'assistente installato fatta dalla versione 0.1.5, con il codice della 0.1.5: lo usa la prova
// dell'aggiornamento (prove/aggiornamento.test.mjs), che poi la apre con il codice di adesso.
//
//   node prove/finti/dati-015.mjs <radice della 0.1.5> <cartella dell'assistente>
//
// <radice della 0.1.5> è il codice della 0.1.5 tirato fuori da git (lib/, pannello/, avvia.mjs, prove/finti/ …). Da lì
// si prendono SOLO le funzioni della 0.1.5 e i suoi finti: la configurazione come la scrive `--installato`, il nome e la
// home scelti nel pannello, «Come scrivo», la memoria, le 8 fonti collegate con chiavi finte e la prima lettura di
// Slack e del calendario. Su Windows le credenziali si sigillano con DPAPI vero, come fa la 0.1.5.
//
// Alla fine stampa una riga `DATI-015 {…}`: le chiavi finte usate e quello che la 0.1.5 stessa legge in quella
// cartella, per il confronto. Persone, aziende e chiavi sono INVENTATE. Nessuna richiesta esce da questo computer:
// Slack, calendario e strumenti sono `fetch` finti, la posta è un server IMAP finto su 127.0.0.1.

import path from 'node:path';
import { pathToFileURL } from 'node:url';

const [radice, casa] = process.argv.slice(2);
if (!radice || !casa || !path.isAbsolute(radice) || !path.isAbsolute(casa)) {
  console.error('Uso: node prove/finti/dati-015.mjs <radice della 0.1.5> <cartella dell\'assistente> (percorsi completi)');
  process.exit(2);
}

/** Un modulo della 0.1.5, dal suo file. */
const della015 = (relativo) => import(pathToFileURL(path.join(radice, relativo)).href);

// le chiavi finte degli strumenti che la 0.1.5 non ha fra i suoi finti (ce li ha solo dentro le sue prove)
const CLARITY = 'eyJhbGciOiJSUzI1NiJ9.eyJwcm92YSI6ImFnZ2lvcm5hbWVudG8ifQ.firmaFintaDellaProvaDiAggiornamento_0123';
const POSTHOG = 'phx_ChiaveFintaAggiornamento0123456789abcdefghijk';
const POSTHOG_PROGETTO = '12345';
const AWS_ID = 'AKIAPROVAAGGIORNA001';
const AWS_SEGRETA = 'SegretaFintaAggiorna/0123456789+abcdefgh';
const AWS_ARN = 'arn:aws:iam::123456789012:user/squadra/lettore-allarmi';

const json = (stato, corpo) => new Response(JSON.stringify(corpo), { status: stato, headers: { 'content-type': 'application/json' } });

/**
 * Un `fetch` per tutte le fonti: Clarity, PostHog e AWS qui (risposte minime, come quelle delle prove della 0.1.5),
 * tutto il resto (GitHub, Sentry, Slack, calendario) ai finti della 0.1.5.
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

/** Un PNG quadrato da 32 pixel quanto basta per `pngInIco` della 0.1.5: l'icona scelta nel pannello. */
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
  const { preparaInstallato } = await della015('avvia.mjs');
  const { caricaConfig } = await della015('lib/config.mjs');
  const { leggiScelte, pngInIco, salvaScelte, scriviIconaDesktop } = await della015('lib/aspetto.mjs');
  const { azioneStile, leggiStile, proponiRegola } = await della015('lib/stile.mjs');
  const { apriDati } = await della015('lib/dati.mjs');
  const { aggiungiStorico } = await della015('lib/sbk/ingresso.mjs');
  const { dimenticaPersona, memoriaPerLaPagina } = await della015('lib/memoria.mjs');
  const { DIRETTE, creaLettoreDiretto, credenzialiDiretta, provaDiretta, statoDirette } = await della015('lib/collega/dirette.mjs');
  const { cassaforte } = await della015('lib/cassaforte.mjs');
  const { GH, SN, serviziFinti } = await della015('prove/finti/strumenti-finti.mjs');
  const { INDIRIZZO, TOKEN } = await della015('prove/finti/dirette-finte.mjs');
  const { PASSWORD, UTENTE, serverImap } = await della015('prove/finti/imap-finto.mjs');

  // 1. la configurazione, come la scrive `avvia.mjs --installato` della 0.1.5 al primo avvio
  const fileConfig = preparaInstallato(casa);
  const { config } = caricaConfig({ file: fileConfig });
  const cartellaDati = config.cartellaDati;
  const dati = apriDati(cartellaDati, { orologio });
  // il segreto del pannello: lo scrive la 0.1.5 alla prima accensione, l'avviatore lo legge per riconoscerlo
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
  const mancanti = DIRETTE.map((d) => d.id).filter((id) => !campi[id]);
  if (mancanti.length) throw new Error(`la 0.1.5 ha fonti che questa prova non collega: ${mancanti.join(', ')}`);
  for (const { id } of DIRETTE) {
    await provaDiretta({ cartellaDati, id, campi: campi[id], adesso, prove: id === 'posta' ? { connetti: imap.connetti, tempoMs: 10000 } : prove });
  }

  // 5. la prima lettura di Slack e del calendario, come la fa partire la 0.1.5 appena una fonte è collegata
  const lettore = creaLettoreDiretto({ config, dati, orologio, prove });
  const letture = {};
  for (const id of ['slack', 'calendario']) {
    letture[id] = await lettore.leggi(id, { settimane: 1 });
    if (!letture[id].ok) throw new Error(`la lettura di ${id} della 0.1.5 non è riuscita: ${letture[id].errore}`);
  }
  await lettore.ferma();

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

  const credenziali = Object.fromEntries(DIRETTE.map(({ id }) => [id, credenzialiDiretta(cartellaDati, id)]));
  // la configurazione come la vede la 0.1.5 a un'accensione dopo il benvenuto (con i nomi scelti)
  const riletta = caricaConfig({ file: fileConfig }).config;
  const esito = {
    fileConfig,
    cartellaDati,
    cassaforte: cassaforte()?.nome ?? null,
    campi,
    // quello che la 0.1.5 stessa rilegge dalla cartella: il confronto per la versione nuova
    credenziali,
    stato: statoDirette(cartellaDati),
    letture,
    scelte: leggiScelte(cartellaDati),
    stile: leggiStile(cartellaDati),
    memoria: memoriaPerLaPagina(cartellaDati),
    config: { nome: riletta.nome, persona: riletta.persona, porta: riletta.porta, installato: riletta.installato },
  };
  process.stdout.write(`DATI-015 ${JSON.stringify(esito)}\n`);
}

const chiusure = [];
let codice = 0;
try {
  await principale();
} catch (errore) {
  console.error(`dati-015: ${errore?.stack ?? errore}`);
  codice = 1;
} finally {
  for (const chiudi of chiusure) await Promise.resolve().then(chiudi).catch(() => {});
}
// niente resta acceso: il server IMAP finto è chiuso, i timer della 0.1.5 non tengono vivo il processo
process.exitCode = codice;
