// GH FINTO, solo per le prove: non parla con GitHub.
//
// Sta al posto di `gh` quando le prove lanciano `lib/github.mjs` come processo vero, così nessuna prova chiama
// GitHub. Conosce solo i due comandi di lettura che Jarvis usa, `search prs` e `pr view <indirizzo>`: a
// qualunque altro risponde con un errore. Come quello vero, stampa solo i campi chiesti con `--json`.
// Comandato da variabili d'ambiente:
// - GH_FINTO_REGISTRO: file dove annota, una riga JSON per chiamata, gli argomenti ricevuti (e le due variabili
//   d'ambiente che Jarvis gli deve passare);
// - GH_FINTO_RISPOSTE: file JSON con le risposte da dare al posto di quelle di base:
//     { "search": <risposta>, "view": { "<indirizzo>": <risposta> }, "errore": { "codice": 1, "stderr": "…" } }
//   Una <risposta> è il JSON da stampare, oppure { "errore": { "codice": 1, "stderr": "…" } } per uscire con un
//   errore, oppure { "testo": "…" } per stampare un testo così com'è (anche uno che non è JSON).
//   `errore` in cima vale per ogni chiamata;
// - GH_FINTO_MS: quanti millisecondi aspettare prima di rispondere (per provare un `gh` che non risponde).
//
// I dati di base sono tutti inventati.

import fs from 'node:fs';

const ambiente = process.env;
const argomenti = process.argv.slice(2);

const indirizzo = (numero) => `https://github.com/esempio/app/pull/${numero}`;
const repository = { name: 'app', nameWithOwner: 'esempio/app' };

const DI_BASE = {
  search: [
    { number: 41, title: 'feat(ES-12): proposta per il pilota Acme', url: indirizzo(41), repository, isDraft: false, updatedAt: '2026-03-11T16:40:00Z', state: 'open' },
    { number: 44, title: 'docs(ES-18): guida di avvio per Initech', url: indirizzo(44), repository, isDraft: true, updatedAt: '2026-03-12T08:05:00Z', state: 'open' },
    { number: 37, title: 'fix: data sbagliata nel riepilogo della settimana', url: indirizzo(37), repository, isDraft: false, updatedAt: '2026-03-09T10:15:00Z', state: 'open' },
  ],
  view: {
    [indirizzo(41)]: {
      statusCheckRollup: [
        { __typename: 'CheckRun', name: 'prove', workflowName: 'CI', status: 'COMPLETED', conclusion: 'SUCCESS' },
        { __typename: 'StatusContext', context: 'anteprima', state: 'SUCCESS' },
      ],
      reviewDecision: 'APPROVED',
      title: 'feat(ES-12): proposta per il pilota Acme',
    },
    [indirizzo(44)]: {
      statusCheckRollup: [{ __typename: 'CheckRun', name: 'prove', workflowName: 'CI', status: 'IN_PROGRESS', conclusion: '' }],
      reviewDecision: 'REVIEW_REQUIRED',
      title: 'docs(ES-18): guida di avvio per Initech',
    },
    [indirizzo(37)]: {
      statusCheckRollup: [
        { __typename: 'CheckRun', name: 'prove', workflowName: 'CI', status: 'COMPLETED', conclusion: 'FAILURE' },
        { __typename: 'CheckRun', name: 'stile', workflowName: 'CI', status: 'COMPLETED', conclusion: 'SUCCESS' },
      ],
      reviewDecision: 'CHANGES_REQUESTED',
      title: 'fix: data sbagliata nel riepilogo della settimana',
    },
  },
};

if (ambiente.GH_FINTO_REGISTRO) {
  const annotazione = {
    argomenti,
    ambiente: { GH_PROMPT_DISABLED: ambiente.GH_PROMPT_DISABLED ?? null, NO_COLOR: ambiente.NO_COLOR ?? null },
  };
  fs.appendFileSync(ambiente.GH_FINTO_REGISTRO, `${JSON.stringify(annotazione)}\n`, 'utf8');
}

const risposte = ambiente.GH_FINTO_RISPOSTE ? JSON.parse(fs.readFileSync(ambiente.GH_FINTO_RISPOSTE, 'utf8')) : DI_BASE;

/** La risposta preparata per il comando ricevuto. */
function scegli() {
  if (risposte.errore) return { errore: risposte.errore };
  if (argomenti[0] === 'search' && argomenti[1] === 'prs') return risposte.search ?? [];
  if (argomenti[0] === 'pr' && argomenti[1] === 'view') {
    return risposte.view?.[argomenti[2]] ?? { errore: { codice: 1, stderr: `gh finto: nessuna risposta preparata per ${argomenti[2]}` } };
  }
  return { errore: { codice: 2, stderr: `gh finto: conosco solo «search prs» e «pr view», non «${argomenti.slice(0, 2).join(' ')}»` } };
}

/** Come `gh`: di ogni voce stampa solo i campi chiesti con `--json`. */
function soloCampiChiesti(dato) {
  const posto = argomenti.indexOf('--json');
  if (posto < 0 || !argomenti[posto + 1]) return dato;
  const campi = argomenti[posto + 1].split(',');
  const riduci = (voce) => (voce && typeof voce === 'object' && !Array.isArray(voce) ? Object.fromEntries(campi.filter((c) => c in voce).map((c) => [c, voce[c]])) : voce);
  return Array.isArray(dato) ? dato.map(riduci) : riduci(dato);
}

function rispondi() {
  const risposta = scegli();
  const speciale = risposta && typeof risposta === 'object' && !Array.isArray(risposta);
  if (speciale && risposta.errore) {
    process.stderr.write(`${risposta.errore.stderr ?? ''}\n`);
    process.exitCode = Number(risposta.errore.codice ?? 1);
  } else if (speciale && typeof risposta.testo === 'string') {
    process.stdout.write(risposta.testo);
  } else {
    process.stdout.write(`${JSON.stringify(soloCampiChiesti(risposta))}\n`);
  }
}

// niente `process.exit`: si esce quando l'uscita è stata scritta tutta
setTimeout(rispondi, Number(ambiente.GH_FINTO_MS ?? 0));
