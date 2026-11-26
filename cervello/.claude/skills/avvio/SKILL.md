---
name: avvio
description: Si esegue una volta all'accensione del cervello. Accende l'attesa degli ordini, smaltisce quelli già arrivati e prende il primo task.
---

# Avvio

Deve finire in un paio di minuti. Il lavoro lungo non si fa qui.

1. **Guarda a che punto è il sistema**: `node ../jarvis.mjs stato`. Se dice che SBK non risponde, scrivilo in chat
   con `node ../jarvis.mjs chat "…"` e vai avanti lo stesso: gli ordini si possono prendere.
2. **Accendi l'attesa in sottofondo**: lancia `node ../jarvis.mjs attendi` con Bash e `run_in_background: true`.
   Non aspettarla e non controllarla: quando finisce vieni svegliato tu.
   - Se finisce con `ORDINI NUOVI: …` esegui `/comandi`.
   - Se finisce con `nessun ordine` riaccendila.
   - Se dice `già in attesa` va bene così: ce n'è già una.
3. **Smaltisci quello che c'è già**: esegui `/comandi` una volta.
4. **Dillo alla persona**, in una riga: `node ../jarvis.mjs chat "Sono acceso. Prendo gli ordini dalla chat e porto avanti i task."`
5. **Prendi il primo task**: esegui `/lavoro`.
