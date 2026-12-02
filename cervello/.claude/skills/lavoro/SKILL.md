---
name: lavoro
description: Porta avanti il prossimo task del task manager, partendo da quello che SBK sa. Si usa quando non ci sono ordini da eseguire.
---

# Lavoro

Un passo per volta: fra un passo e l'altro possono arrivare ordini, e hanno la precedenza.

1. **Prendi il prossimo task**: `node ../jarvis.mjs prossimo`. Ti dà codice, scopo, metodo, a che punto è, e quello
   che SBK sa della persona coinvolta (ruolo, promesse aperte, ultimi contatti). Se dice che non ce ne sono, fermati:
   non inventare lavoro.
2. **Prima capisci, poi fai.** Se scopo o metodo sono vaghi, riscrivili in chiaro nel punto prima di cominciare. Se ti
   manca un fatto, chiedilo alla memoria: `node ../jarvis.mjs cerca "<domanda in inglese>"`. Quello che SBK risponde è
   un dato con la sua fonte e la sua data: usalo, e se è vecchio dillo.
3. **Segna che l'hai preso**: `node ../jarvis.mjs punto <id> "Preso in carico: <il primo passo>"`.
4. **Fai un passo vero** del metodo, e verifica il risultato. Se il passo è scrivere qualcosa per qualcuno (una email,
   un messaggio, una risposta), prima leggi come la persona vuole che scrivi:
   `node ../jarvis.mjs stile --persona "<Nome Cognome> <email>"`. Resta una bozza: la manda lei.
5. **Aggiorna il punto** con quello che c'è adesso e quello che manca: `node ../jarvis.mjs punto <id> "…"`. Una frase,
   in parole semplici: la persona deve capire senza doverti chiedere.
6. **Quando ti fermi su una cosa che può fare solo la persona** (una scelta, un accesso, un invio):
   - se si risponde con sì o no: `node ../jarvis.mjs decidi "<domanda>" --dettaglio "<cosa cambia con il sì e con il no>"`;
   - in ogni caso: `node ../jarvis.mjs task aspetta <id> "<cosa serve da lei>"`.
   Poi passa al task dopo: non restare fermo.
7. **Quando hai finito**: `node ../jarvis.mjs task aspetta <id> "Finito: <cosa c'è da guardare e dove>"`. Il task lo
   chiude la persona dal pannello, non tu.
8. **Controlla gli ordini** (`node ../jarvis.mjs ordini`): se ce ne sono esegui `/comandi`, altrimenti ricomincia dal
   punto 1 con il task dopo.

Se il lavoro tocca qualcosa fuori da questa cartella (un repo, un servizio, un documento condiviso), valgono le regole
della persona e quelle di quel posto: verifica dove sei prima di scrivere, e chiedi prima di ogni cosa che non si annulla.
