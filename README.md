# Jarvis SBK

Una prova: un sistema unico che somma la memoria di lavoro di SBK (Super Brain Kernel) e un assistente proattivo che
prende i task, li porta avanti e chiede alla persona solo dove serve.

Stato: in costruzione, in locale, **solo su dati di esempio**. Nome provvisorio.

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

Nella barra del pannello si legge se è acceso. Se è spento, le frasi libere della chat tornano a essere domande alla
memoria di SBK. Si spegne chiudendo la sessione.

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

## Com'è fatto

```
avvia.mjs            accende pannello, giro ed esecutore degli ordini (un processo solo)
jarvis.mjs           i comandi dal terminale
lib/sbk/             l'adattatore verso SBK e l'analisi del testo dei suoi comandi
lib/giro.mjs         il giro proattivo
lib/ordini.mjs       esegue i messaggi della chat e le risposte Sì/No, o li passa al cervello
lib/cervello.mjs     sapere se il cervello è acceso e l'attesa che lo sveglia
lib/task.mjs         l'elenco unico dei task, con scopo, metodo e punto
lib/dati.mjs         tutto lo stato, in file dentro dati/
pannello/            il server (solo 127.0.0.1, con token) e la pagina, senza build
cervello/            la sessione di Claude Code: lanciatore, regole e procedure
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
- **Il cervello con una sessione vera**: tutto il giro degli ordini è provato con un Claude finto, che usa i comandi
  veri. Come si comporta una sessione vera con queste regole e queste procedure è ancora da vedere.
- **I freni del cervello**: oggi passano senza conferma solo i comandi di Jarvis, i connettori esterni (posta, chat,
  calendario) sono spenti del tutto, e il resto segue il modo dei permessi che scegli. Mancano le conferme Sì/No dal
  pannello per i comandi delicati: finché non ci sono, il cervello va tenuto nel modo che chiede conferma.
- **Il task manager vero** dietro lo stesso adattatore.
- Avvio all'accensione, notifiche, lavoro in parallelo.
