<!-- SOSTITUTO DI PROVA di SBK. Non è SBK e non ne contiene il codice: risponde agli stessi comandi su dati di esempio inventati. -->
# sbk-finto

Un sostituto di prova di SBK (Super Brain Kernel): serve a far lavorare Jarvis finché il codice vero non arriva.
**Non è SBK** e non ne contiene il codice: risponde agli stessi comandi, con lo stesso aspetto dell'uscita, su dati di
esempio inventati. Il formato che rispetta è scritto in `docs/CONTRATTO-SBK.md`.

## Come si usa
1. Genera la cartella dati: `node sbk-finto/prepara.mjs --dati <cartella> [--adesso <ISO>]`.
2. Indica la stessa cartella al comando con la variabile `SBK_DATA_DIR`.
3. Lancia `node sbk-finto/sbk.mjs` con `lookup "<nome>"`, `search "<domanda>"`, `brief`, `decay`, `tasks` o `draft`.

Il mondo è ancorato al momento di `prepara` (salvato in `l3/meta.json`): le riunioni cominciano pochi minuti dopo, le
email sono dei giorni prima. Per un giorno nuovo si rilancia `prepara`. Prove: `node --test prove/sbk-finto.test.mjs`.

## Il secondo sostituto: `sbk-cli.mjs`
`sbk.mjs` segue la pagina di presentazione di SBK e serve alla modalità esempio. `sbk-cli.mjs` invece parla come il
**comando vero** di SBK 0.1.0 (`tools/sbk_cli.py` nella sua repo): stessi sottocomandi, stesse opzioni, stesse forme
d'uscita, stessi codici, compresi gli errori di quando i dati non sono preparati. Serve solo alle prove
dell'adattatore `lib/sbk/vero.mjs` (`prove/sbk-vero.test.mjs`). Legge la cartella da `SBK_DATA_ROOT`, dove cerca
`mondo-cli.json`, e annota ogni chiamata in `chiamate.jsonl`: così una prova può dimostrare che l'adattatore non ha
mai lanciato una forma che in SBK vero scrive o chiama un modello. Non è SBK e non ne contiene il codice.

## Sicurezza
- Senza cartella indicata non parte, e rifiuta sempre `.sbk-data` nella home: lì stanno i dati di SBK vero.
- `prepara` lascia nella cartella il file `SOSTITUTO-DI-PROVA.txt`. Una cartella non vuota che non lo contiene non
  viene toccata; se c'è, si rigenerano solo le sottocartelle del sostituto.
- Il comando scrive un file solo, `l3/tasks/daily-tasks-<data>.json`. Non manda email e non usa la rete.

## Cosa è inventato da noi
- Persone, aziende, email, riunioni, numeri e testi: tutto di esempio, niente di reale.
- I nomi dei file nei livelli, i campi di task, profili e bozze, e i file `l3/meta.json`, `l3/relationships.json` e
  `l3/answers.json`. La ricerca conta le parole in comune: non usa nessun modello.
