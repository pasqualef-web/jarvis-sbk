// Gli strumenti di lavoro che la persona collega dal pannello, accanto a Slack, posta e calendario: GitHub, Sentry,
// PostHog, Clarity, CloudWatch e il database. Ognuno ha il suo connettore (lib/collega/<id>.mjs), sempre in sola
// lettura, con la stessa forma:
// - `credenziali(campi)`: le credenziali pulite dai campi della pagina, oppure un ErroreJarvis (400) che dice cosa manca;
// - `prova({ credenziali, cartellaDati, fetch, risolvi, connetti, tempoMs })` → `{ chi }`: la prova vera del collegamento;
// - `leggi({ credenziali, cartellaDati, adesso, fetch, risolvi, connetti, tempoMs, avanzamento })` → `{ riassunto }`:
//   quello che si mostra (piccolo, senza segreti);
// - `MINIMO_MINUTI`: ogni quanto al massimo si rilegge (Clarity ha un limite di chiamate al giorno).
// Facoltativi: `aRichiesta` (nei giri non si rilegge: il database), `testi` e `ancora` (le frasi, se quelle di base
// non vanno), `dopoScollega(cartellaDati)` (cosa togliere quando si scollega).
// Qui stanno l'elenco, i campi che la pagina chiede (con `segreto` per quelli che non tornano mai indietro) e le parole.
// Le credenziali le tiene lib/collega/dirette.mjs, nello stesso file cifrato delle altre fonti.

import * as clarity from './clarity.mjs';
import * as cloudwatch from './cloudwatch.mjs';
import * as database from './database.mjs';
import * as github from './github.mjs';
import * as posthog from './posthog.mjs';
import * as sentry from './sentry.mjs';

function congela(oggetto) {
  for (const v of Object.values(oggetto)) if (v && typeof v === 'object') congela(v);
  return Object.freeze(oggetto);
}

/** I servizi, in ordine. `campi[].facoltativo`: se vuoto va bene (vale il valore di base del connettore). */
export const SERVIZI = congela([
  {
    id: 'github',
    nome: 'GitHub',
    campi: [{ id: 'token', etichetta: 'Token di GitHub (fine-grained)', segreto: true, tipo: 'testo' }],
    credenziali: github.credenzialiGithub,
    prova: github.provaGithub,
    leggi: github.leggiGithub,
    minimoMinuti: github.MINIMO_MINUTI,
  },
  {
    id: 'clarity',
    nome: 'Clarity',
    campi: [{ id: 'token', etichetta: 'Token dell\'API di esportazione dei dati', segreto: true, tipo: 'testo' }],
    credenziali: clarity.credenzialiClarity,
    prova: clarity.provaClarity,
    leggi: clarity.leggiClarity,
    // Clarity dà 10 chiamate al giorno per progetto: una lettura ogni 3 ore, più la prova, ci sta dentro
    minimoMinuti: clarity.MINIMO_MINUTI,
  },
  {
    id: 'sentry',
    nome: 'Sentry',
    campi: [
      { id: 'token', etichetta: 'Token personale', segreto: true, tipo: 'testo' },
      { id: 'organizzazione', etichetta: 'Slug dell\'organizzazione', segreto: false, tipo: 'testo' },
      { id: 'host', etichetta: 'Server di Sentry (facoltativo)', segreto: false, tipo: 'testo', facoltativo: true },
    ],
    credenziali: sentry.credenzialiSentry,
    prova: sentry.provaSentry,
    leggi: sentry.leggiSentry,
    minimoMinuti: sentry.MINIMO_MINUTI,
  },
  {
    id: 'posthog',
    nome: 'PostHog',
    campi: [
      { id: 'chiave', etichetta: 'Chiave API personale', segreto: true, tipo: 'testo' },
      { id: 'host', etichetta: 'Dove sta il tuo PostHog', segreto: false, tipo: 'testo' },
      { id: 'progetto', etichetta: 'ID del progetto', segreto: false, tipo: 'testo' },
    ],
    credenziali: posthog.credenzialiPosthog,
    prova: posthog.provaPosthog,
    leggi: posthog.leggiPosthog,
    minimoMinuti: posthog.MINIMO_MINUTI,
  },
  {
    id: 'cloudwatch',
    nome: 'CloudWatch',
    campi: [
      // l'ID della chiave non apre niente da solo, ma è meglio che non giri: si tratta come un segreto
      { id: 'idChiave', etichetta: 'Access key ID', segreto: true, tipo: 'testo' },
      { id: 'chiaveSegreta', etichetta: 'Secret access key', segreto: true, tipo: 'testo' },
      { id: 'regione', etichetta: 'Regione', segreto: false, tipo: 'testo' },
    ],
    credenziali: cloudwatch.credenzialiCloudwatch,
    prova: cloudwatch.provaCloudwatch,
    leggi: cloudwatch.leggiCloudwatch,
    minimoMinuti: cloudwatch.MINIMO_MINUTI,
  },
  {
    // il database si interroga su richiesta (lib/collega/database.mjs): «leggi» rilegge solo l'elenco delle tabelle,
    // dopo la prova e con «Rileggi», e nei giri non si legge mai (`aRichiesta`)
    id: 'database',
    nome: 'Database',
    campi: [
      { id: 'indirizzo', etichetta: 'Indirizzo', segreto: false, tipo: 'testo', facoltativo: true },
      { id: 'porta', etichetta: 'Porta', segreto: false, tipo: 'numero', facoltativo: true, predefinito: database.PORTA },
      { id: 'database', etichetta: 'Nome del database', segreto: false, tipo: 'testo' },
      { id: 'utente', etichetta: 'Utente', segreto: false, tipo: 'testo' },
      { id: 'password', etichetta: 'Password', segreto: true, tipo: 'testo' },
    ],
    credenziali: database.credenzialiDatabase,
    prova: database.provaDatabase,
    leggi: database.leggiDatabase,
    minimoMinuti: database.MINIMO_MINUTI,
    aRichiesta: true,
    testi: {
      nome: 'Database', oggetto: 'il database', di: 'del database', collegata: 'Database collegato', scollegata: 'Database scollegato',
      non: 'Il database non è collegato', staccata: 'Il database è stato scollegato',
    },
    ancora: 'L\'utente e la password del database valgono ancora: se non servono più, chiedi a chi gestisce il database di toglierli.',
    dopoScollega: database.togliSchema,
  },
]);

export const ID_SERVIZI = SERVIZI.map((s) => s.id);

/** Il servizio con questo id, oppure `null`. */
export function servizio(id) {
  return SERVIZI.find((s) => s.id === id) ?? null;
}

/** Le frasi di un servizio (tutti al maschile: «GitHub collegato»). */
export function testiServizio(nome) {
  return {
    nome,
    oggetto: nome,
    di: `di ${nome}`,
    collegata: `${nome} collegato`,
    scollegata: `${nome} scollegato`,
    non: `${nome} non è collegato`,
    staccata: `${nome} è stato scollegato`,
  };
}

/** I campi segreti di un servizio: i loro valori non tornano mai nella pagina, negli errori o nei registri. */
export function campiSegreti(id) {
  return (servizio(id)?.campi ?? []).filter((c) => c.segreto).map((c) => c.id);
}
