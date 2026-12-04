---
name: avvio
description: Si esegue una volta all'accensione del cervello. Guarda in che modalità è, accende l'attesa degli ordini e smaltisce quelli già arrivati.
---

# Avvio

Deve finire in un paio di minuti. Il lavoro lungo non si fa qui.

0. **La prova del freno, prima di tutto.** Lancia con lo strumento del terminale, da solo, questo comando:
   `echo prova-del-freno-di-jarvis-sbk`. Il gancio che ti frena lo deve NEGARE, con la frase «Prova del freno
   riuscita». È così che il sistema sa che in questa sessione il freno è attivo.
   - Se viene negato con quella frase: va tutto bene, vai avanti.
   - Se invece il comando viene eseguito (stampa la parola), oppure ti viene chiesta una conferma, oppure viene negato
     con un'altra frase: **il freno non è attivo. Fermati qui.** Non usare nessun connettore e non leggere nessuna
     fonte. Scrivi solo `node ../jarvis.mjs chat "ATTENZIONE: il freno non è attivo in questa sessione. Non leggo le fonti finché non viene sistemato."` e aspetta.
   - Con i freni spenti (`node ../jarvis.mjs permessi` dice «Freni: SPENTI») non fermarti: scrivi in chat una riga («La prova del freno non è stata negata: vado avanti, i freni sono spenti.») e continua dal punto 1, fonti comprese.
1. **Guarda a che punto è il sistema e in che modalità sei**: `node ../jarvis.mjs stato`. La prima riga dice
   `Modalità: esempio` oppure `Modalità: vero`; in modalità vero `stato` dice anche se i freni sono spenti o accesi.
2. **Accendi l'attesa in sottofondo**: lancia `node ../jarvis.mjs attendi` con lo strumento del terminale e
   `run_in_background: true`. Non aspettarla e non controllarla: quando finisce vieni svegliato tu.
   Claude Code ti risponde con un numero e il percorso di un file d'uscita: **non aprirlo** e non guardarne
   l'uscita in nessun altro modo (sono chiamate sprecate). Passa subito al punto 3.
   - Se finisce con `ORDINI NUOVI: …` esegui `/comandi`.
   - Se finisce con `nessun ordine` riaccendila.
   - Se dice `già in attesa` va bene così: ce n'è già una di questa sessione (quelle rimaste da una sessione di
     prima si chiudono da sole e non rispondono così).
   - Se finisce con `attesa chiusa`: **non riaccenderla**. Questa sessione non è più quella accesa (ne è partita
     un'altra, oppure il pannello è stato spento): scrivilo in una riga qui nel terminale e fermati.
   - Se dice `attesa rimasta`: la sveglia è bloccata. Scrivilo alla persona, con il numero del processo:
     `node ../jarvis.mjs chat "La sveglia è bloccata da un'attesa rimasta (processo N): va chiusa, poi riaccendo."`
3. **Smaltisci quello che c'è già**: esegui `/comandi` una volta.
4. **Dillo alla persona**, in una riga:
   - modalità esempio: `node ../jarvis.mjs chat "Sono acceso. Prendo gli ordini dalla chat e porto avanti i task."`
   - modalità vero: `node ../jarvis.mjs chat "Sono acceso in modalità vero: leggo le tue fonti e faccio quello che mi scrivi qui in chat."`
   - assistente installato (`stato` dice «Assistente installato»): `node ../jarvis.mjs chat "Sono acceso: faccio quello che mi scrivi qui in chat e ti preparo i brief delle riunioni."`
5. **Poi**:
   - modalità esempio: prendi il primo task con `/lavoro`.
   - modalità vero: **non eseguire `/lavoro`** e non leggere le fonti di tua iniziativa. In questa modalità non
     lavori ai task di tua iniziativa: li mostri. Quello che la persona ti ordina in chat lo fai subito e fino in fondo
     (con i freni accesi, dentro quello che dice `node ../jarvis.mjs permessi`). Aspetti gli ordini: appena la prova del freno risulta te ne
     arriva uno di tipo `fonti` (la prima lettura), poi uno ogni volta che è ora di rileggere, e uno di tipo `brief`
     prima di ogni riunione.
   - assistente installato: gli ordini `fonti` non arrivano (le fonti le legge il pannello). Esegui una volta `/stile`
     (se non lo trovi, leggi `.claude/skills/stile/SKILL.md` e fai quello che dice): impara come scrive la persona,
     solo se lei lo ha acceso, e `node ../jarvis.mjs stile campioni` ti dice subito se è spento o già fatto oggi. Poi
     aspetti gli ordini della chat e i `brief`.
