# Jarvis SBK

Una prova: un sistema unico che somma la memoria di lavoro di SBK (Super Brain Kernel) e un assistente proattivo che
prende i task, li porta avanti e chiede alla persona solo dove serve.

Stato: in costruzione, solo in locale. Due modalità: **esempio** (dati inventati, SBK finto) e **vero** (le fonti vere
della persona, in sola lettura, senza SBK). Nome provvisorio.

## L'idea in due righe

- **SBK è la memoria.** Sa chi sono le persone con cui lavori, cosa vi siete detti e cosa è rimasto aperto. Ma
  risponde solo quando gli chiedi.
- **Jarvis è chi gliele chiede da solo.** Ogni pochi minuti fa un giro: prende da SBK il riassunto del giorno, le
  email che aspettano una risposta (e ti fa trovare la bozza già scritta), i task, chi stai perdendo di vista, e
  mezz'ora prima di una riunione ti prepara il brief con la scheda di chi incontri. Ti chiede solo dove serve, e non
  invia mai niente: le bozze le mandi tu.

## Cosa c'è di vero e cosa di finto

| Pezzo | Stato |
|---|---|
| Jarvis (giro, pannello, comandi, ordini) | vero, scritto da zero |
| SBK | **finto**: `sbk-finto/` è un sostituto di prova che risponde agli stessi comandi su dati inventati |
| Persone, aziende, email, riunioni | **inventate** (Mario Rossi di Acme, Giulia Conti di Globex…), domini `.example` |
| Task manager | finto: tre task di esempio in `esempio/task-manager.json` |
| Collegamenti a caselle, calendari, CRM, Slack | nessuno |

Di SBK conosciamo solo la pagina di presentazione, non il codice. Jarvis gli parla attraverso un adattatore
(`lib/sbk/adattatore.mjs`) costruito su quello che la pagina mostra: quando arriva SBK vero si cambia il comando nella
configurazione e si correggono i punti segnati «dedotto» in `docs/CONTRATTO-SBK.md`.

## Come si avvia

Serve solo Node 22 o più recente. Non c'è niente da installare.

```
node avvia.mjs
```

Stampa l'indirizzo del pannello (di base `http://127.0.0.1:4990`, raggiungibile solo da questo computer): aprilo nel
browser. Al primo avvio genera i dati di esempio in `dati/sbk-data` e fa subito un giro. Si ferma con Ctrl+C, oppure
da un altro terminale con `node ferma.mjs`.

- `node avvia.mjs --apri` apre anche il pannello nel browser.
- `node avvia.mjs --da-capo` mette da parte lo stato di prima (in `dati/vecchi/`) e rigenera i dati di esempio: le due
  riunioni finte tornano a 12 e a 50 minuti da adesso.

### Il cervello (facoltativo)

Fin qui Jarvis fa da solo tutto quello che non richiede di ragionare: il giro, le bozze, i brief, i comandi rapidi
della chat. Per gli **ordini liberi** («prepara una nota per la call con Globex») e per portare avanti i **task del
task manager** serve il cervello: una sessione di Claude Code. Si accende in un secondo terminale, con il pannello già
acceso:

```
node cervello/sessione.mjs
```

Serve Claude Code installato e con il login fatto. La sessione parte nella cartella `cervello/`, dove stanno le sue
regole (`CLAUDE.md`) e le sue tre procedure (`avvio`, `comandi`, `lavoro`). Da lì:

- prende dalla chat le frasi che non sono comandi rapidi, risponde in chat e dice quando ha finito;
- prende il prossimo task, guarda cosa SBK sa della persona coinvolta, lavora, e aggiorna «a che punto è»;
- quando gli serve una scelta tua apre una domanda in «Da decidere», e intanto va avanti con altro;
- non invia niente a nessuno e non chiude i task: quello lo fai tu dal pannello. In questa cartella i connettori
  (posta, chat, calendario) sono spenti apposta.

Di base Claude Code chiede conferma nel suo terminale prima di modificare file o lanciare comandi che non siano quelli
di Jarvis: per la prima prova conviene lasciarlo così e guardare cosa chiede.

I **comandi delicati** (cancellare, `git push`, una scrittura in rete o su GitHub, un comando sul sistema) non partono
e non aspettano nel terminale: il freno li ferma e in «Da decidere» ti arriva una domanda con il comando esatto, la
cartella da cui partirebbe e la spiegazione del cervello. Il tuo Sì vale per quel comando preciso, una volta sola, per
30 minuti. Con il No il cervello non lo lancia. Il sì lo può segnare solo il pannello: il cervello non ha modo di
darselo da solo.

Nella barra del pannello si legge se è acceso. Se è spento, le frasi libere della chat tornano a essere domande alla
memoria di SBK. Si spegne chiudendo la sessione.

## La modalità vero: le tue fonti, in sola lettura

Nella modalità esempio tutto è inventato. Nella modalità **vero** il pannello mostra le tue cose: i task del tuo task
manager con scopo, metodo e a che punto sono; le riunioni di oggi e domani con il brief prima che comincino; i messaggi
a cui non hai risposto con una bozza proposta; le tue PR aperte e chi sta lavorando a quale task.

```
node avvia.mjs --vero        accende pannello, giro e cervello in questo terminale
node ferma.mjs --vero        da un altro terminale: spegne tutto
```

Prima volta: copia `config.vero.esempio.json` in `config.vero.json` (git lo ignora) e mettici i tuoi connettori, la
cartella dei tuoi worktree e le cartelle di altri assistenti da non toccare.

Come funziona:

- **Le fonti le legge il cervello**, perché i connettori (task, calendario, posta, chat) esistono solo dentro una
  sessione di Claude Code. Jarvis gli dice quando: ogni `fonti.minuti` minuti, solo dentro `fonti.orario`. Quello che
  il cervello legge passa da un controllo (`node jarvis.mjs fonte …`) prima di arrivare nel pannello.
- **GitHub e le cartelle di lavoro le legge Jarvis da solo**, senza cervello: `gh` in sola lettura e i nomi dei worktree.
- **SBK non c'è**: schede delle persone e brief li prepara il cervello al momento cercando nelle fonti, e nel pannello
  c'è scritto «provvisorio, senza SBK». Quando arriva SBK vero si riattacca l'adattatore e basta.
- **Verso fuori si legge soltanto.** Niente viene inviato, non si creano bozze in Slack o in Gmail (restano nel
  pannello), non si scrive sui task, sul calendario, su GitHub, nei repo. Lo fa rispettare un gancio che gira prima di
  ogni strumento della sessione: in modalità vero passa solo quello che è in un elenco corto (gli strumenti di lettura
  dei connettori scelti, i comandi di Jarvis, la lettura dei file del progetto, la scrittura nella cartella
  `cervello/lavori/`), e tutto il resto è negato. `node jarvis.mjs freno --vero` mostra cosa ha fermato.
- **Le fonti si leggono solo dopo la prova del freno.** All'accensione il cervello lancia un comando innocuo che il
  gancio deve negare. Finché quella prova non c'è, Jarvis non gli chiede di leggere niente e il pannello scrive
  «freno non ancora verificato». Se il gancio non parte, quindi, le fonti restano chiuse.
- **I dati veri restano sul tuo computer**: `config.vero.json`, `dati-vero/` e `cervello/lavori/` sono ignorati da git.
  Le due modalità hanno porta e cartella dati diverse e possono stare accese insieme.
- **Con quale account parte il cervello lo decide solo la configurazione.** Dall'ambiente del terminale si tolgono
  tutte le variabili che cominciano per `CLAUDE_` o `ANTHROPIC_`, poi si aggiungono quelle di `cervello.ambiente`. Così
  la sessione non eredita mai l'account del terminale da cui parte. Le cartelle di configurazione di Claude Code (nella
  tua cartella utente, tutto quello che comincia per `.claude`: lì ci sono le credenziali) il cervello non le può
  leggere né toccare, in nessuna delle due modalità.

**Quanto consuma.** Il cervello è una sessione di Claude Code in più, sempre accesa. Da ferma non consuma: aspetta gli
ordini a costo zero. Consuma a ogni lettura delle fonti (un turno che interroga tre o quattro connettori), a ogni
brief e a ogni domanda in chat. Con i valori di base sono circa 38 letture al giorno (una ogni 15 minuti dalle 9:00
alle 18:30, dal lunedì al venerdì). Per spendere meno: alza `fonti.minuti` o stringi `fonti.orario`.

## Cosa guardare nel pannello

1. **Oggi**: «Tra poco» con la riunione fra 12 minuti e il suo brief (chi c'è, che ruolo ha, cosa ha promesso, i punti
   aperti). La seconda riunione è fra 50 minuti: il suo brief compare da solo quando mancano 30 minuti. Sotto, «Da
   decidere» (una persona si sta raffreddando: preparo una bozza?), il riassunto del giorno e chi si raffredda.
2. **Da rispondere**: tre email aspettano, ognuna con la bozza già pronta e su quanti messaggi è fondata. La puoi
   ritoccare, copiare, aprire nella posta, segnare come inviata o scartare.
3. **Task**: un elenco solo, quelli di SBK e quelli del task manager, ognuno con scopo, metodo e a che punto è.
4. **Persone**: la scheda con punteggio, ultimo contatto, ruoli nel tempo, promesse aperte.
5. **Chat**: una domanda in parole tue va alla memoria di SBK («What did we agree with Acme on the pilot?»), oppure
   `chi è Mario Rossi`, `bozza per Lucia Bianchi`, `brief`, `chi si sta raffreddando`, `giro`.

I contenuti che arrivano da SBK sono in inglese, come li scrive SBK. L'interfaccia è in italiano.

## Gli stessi comandi dal terminale

```
node jarvis.mjs giorno
node jarvis.mjs persona "Mario Rossi"
node jarvis.mjs cerca "what did we agree with Acme on the pilot?"
node jarvis.mjs raffreddamento
node jarvis.mjs rispondere
node jarvis.mjs bozza "Giulia Conti"
node jarvis.mjs giro
node jarvis.mjs task
node jarvis.mjs punto ES-12 "Prima stesura pronta, manca la revisione"
node jarvis.mjs resoconto
node jarvis.mjs stato
```

## Configurazione

`config.esempio.json` è quella che si usa finché non crei la tua: copialo in `config.json` (che git ignora) e cambia
quello che serve.

| Voce | A cosa serve |
|---|---|
| `nome`, `persona`, `accento` | il nome dell'assistente, il tuo, il colore del pannello (`#rrggbb`) |
| `pannello.porta` | la porta del pannello |
| `cartellaDati` | dove Jarvis tiene il suo stato |
| `giro.minuti` | ogni quanti minuti fa il giro |
| `giro.minutiPrimaRiunione` | quanto prima di una riunione prepara il brief |
| `giro.giorniSilenzio` | per quanti giorni non richiede una cosa a cui hai detto no |
| `sbk.comando` | come si lancia SBK: oggi il sostituto, domani il comando vero |
| `sbk.cartellaDati` | la cartella dati di SBK (Jarvis la legge soltanto) |
| `sbk.finto` | `true` finché si usa il sostituto: accende la scritta «dati di esempio» e la generazione dei dati |
| `taskManager` | da dove arrivano i task del task manager (`file` oppure `nessuno`) |
| `cervello.comando` | il programma della sessione: di base `claude`, oppure il percorso del suo eseguibile |
| `cervello.argomenti` | opzioni in più per Claude Code, per esempio `["--permission-mode", "acceptEdits"]` |
| `cervello.ambiente` | variabili date solo al processo del cervello, per esempio `{ "CLAUDE_CONFIG_DIR": "<cartella dell'account>" }` |
| `modo` | `esempio` oppure `vero` |
| `sbk.tipo` | `comando` (SBK collegato, finto o vero) oppure `nessuno` |
| `fonti.minuti`, `fonti.orario` | ogni quanto il cervello rilegge le fonti, e in quali giorni e ore |
| `fonti.connettori` | i soli connettori che il cervello può usare in modalità vero, e solo in lettura |
| `fonti.strumentiLettura` | strumenti di lettura che dal nome non si riconoscono come tali |
| `fonti.strumentiNegati` | strumenti negati per nome nei permessi della sessione (quelli che inviano o scrivono) |
| `fonti.github`, `fonti.orca` | le PR lette con `gh`; la cartella dei worktree e come ricavarne il codice del task |
| `protetti` | cartelle e porte di un altro assistente sulla stessa macchina: mai lette, mai toccate |

Per lanciare SBK vero dentro WSL basta scrivere il comando com'è: `"comando": ["wsl", "--", "sbk"]` e in
`sbk.cartellaDati` il percorso della sua cartella visto da Windows (`\\\\wsl$\\<distribuzione>\\home\\<tu>\\.sbk-data`).

## Com'è fatto

```
avvia.mjs            accende pannello, giro ed esecutore degli ordini (un processo solo)
jarvis.mjs           i comandi dal terminale
lib/sbk/             l'adattatore verso SBK e l'analisi del testo dei suoi comandi
lib/giro.mjs         il giro proattivo
lib/ordini.mjs       esegue i messaggi della chat e le risposte Sì/No, o li passa al cervello
lib/cervello.mjs     sapere se il cervello è acceso e l'attesa che lo sveglia
lib/fonti.mjs        quello che il cervello legge dalle fonti vere, controllato prima di entrare
lib/github.mjs       le PR aperte, con `gh` in sola lettura
lib/orca.mjs         le cartelle di lavoro e a quale task lavorano
lib/freno.mjs        cosa può fare il cervello: il giudizio del gancio
lib/task.mjs         l'elenco unico dei task, con scopo, metodo e punto
lib/dati.mjs         tutto lo stato, in file dentro dati/
pannello/            il server (solo 127.0.0.1, con token) e la pagina, senza build
cervello/            la sessione di Claude Code: lanciatore, regole, procedure e il gancio del freno
sbk-finto/           SOSTITUTO DI PROVA di SBK e generatore dei dati di esempio
esempio/             task di esempio del task manager
docs/                CONTRATTO-SBK.md (cosa ci aspettiamo da SBK) e CONTRATTO.md (come si parlano i pezzi)
prove/               le prove automatiche
```

Regole che il codice rispetta: nessuna dipendenza; il pannello non esegue comandi, scrive ordini su file; l'esecutore
conosce solo i comandi di SBK; Jarvis non scrive mai nella cartella dati di SBK; niente viene inviato a nessuno.

## Prove

```
node --test "prove/*.test.mjs"
```

Usano cartelle temporanee, una porta scelta dal sistema e il sostituto di SBK. Non aprono browser, non avviano
sessioni di Claude Code, non toccano niente fuori dalla loro cartella temporanea.

C'è anche una prova nel browser vero (`prove/browser.test.mjs`), che di base si salta. Guida un Chrome o un Edge
senza finestra, con un profilo temporaneo e vuoto, sulla pagina locale del pannello: clic, testo, tasti. Si accende
indicando l'eseguibile del browser:

```
JARVIS_SBK_BROWSER="/percorso/di/chrome" node --test prove/browser.test.mjs
```

Su Windows con PowerShell: `$env:JARVIS_SBK_BROWSER = '<percorso di msedge.exe o chrome.exe>'` e poi il comando.

## Cosa manca

- **SBK vero**: arriva quando avremo il codice. La pagina dichiara macOS o Linux: su Windows è da verificare.
- **Il cervello con una sessione vera**: tutto il giro (ordini, lettura delle fonti, brief) è provato con un Claude
  finto, che usa i comandi veri. Come si comporta una sessione vera con queste regole e queste procedure, e se il
  gancio viene chiamato come dice la documentazione di Claude Code, è da vedere alla prima accensione.
- **I nomi veri degli strumenti dei connettori**: il gancio decide dal nome se uno strumento legge o scrive. Uno
  strumento di lettura con un nome che non riconosce viene negato (lo si aggiunge a `fonti.strumentiLettura`); il
  contrario, uno di scrittura che passa per lettura, è il caso da tenere d'occhio in `node jarvis.mjs freno`.
- **Le conferme dal pannello con una sessione vera**: il giro (comando fermato, domanda, Sì, comando che passa una
  volta) è provato con il Claude finto. In modalità vero non servono: verso fuori non si scrive proprio.
- **Il freno non è una gabbia**: in modalità esempio guarda il testo dei comandi, e del codice nascosto in uno script
  non lo vede. Per questo il modo di serie resta quello in cui Claude Code chiede conferma.
- Avvio all'accensione, notifiche, lavoro in parallelo.
