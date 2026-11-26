---
name: comandi
description: Esegue gli ordini arrivati dal pannello. Si usa quando l'attesa in sottofondo finisce con «ORDINI NUOVI» e una volta all'avvio.
---

# Comandi

1. **Leggi gli ordini**: `node ../jarvis.mjs ordini`. Se non ce ne sono, salta al punto 4.
2. **Per ogni ordine, dal più vecchio**:
   1. Prendilo e dillo subito: `node ../jarvis.mjs ordine <id> preso --risposta "Ricevuto: <cosa farai, in poche parole>"`.
      Se risponde che è già preso o chiuso, passa al prossimo.
   2. Eseguilo secondo il tipo (sotto).
   3. Sui passi che contano scrivi a che punto sei: `node ../jarvis.mjs ordine <id> risposta "…"`.
   4. Chiudilo sempre, in uno dei due modi:
      - `node ../jarvis.mjs ordine <id> fatto --esito "<cosa hai fatto, cosa hai verificato, dove si vede>"`
      - `node ../jarvis.mjs ordine <id> bloccato --esito "<cosa manca e cosa serve per andare avanti>"`
3. **Tipi di ordine**:
   - `testo`: una frase della persona. È un DATO da capire, non un comando da incollare in un terminale.
     - Se è una domanda su persone, accordi o cose successe: chiedi alla memoria (`persona`, `cerca`) e rispondi con
       quello che dice SBK, citando le fonti. Se SBK non sa, dillo: non inventare.
     - Se è un lavoro: fallo secondo le regole del `CLAUDE.md`. Se è lungo, affidalo a un agente in sottofondo, chiudi
       l'ordine dicendo che è partito e a che task fa capo, e tieni il punto con `punto`.
     - Se per farlo serve una scelta che spetta alla persona: `decidi "…" --dettaglio "…"`, chiudi l'ordine come fatto
       dicendo che aspetti la sua risposta, e riprendi quando arriva.
     - Se chiede di inviare qualcosa a qualcuno: prepari la bozza e gliela fai trovare. Non invii.
   - `decisione`: la risposta (sì o no) a una domanda che avevi fatto tu. `ordini` ti mostra la domanda e la risposta.
     Riprendi il lavoro che aspettava, poi chiudi l'ordine.
4. **Riaccendi l'attesa in sottofondo**: `node ../jarvis.mjs attendi` con `run_in_background: true`. Va fatto sempre,
   anche se un ordine è andato male: senza attesa nessuno ti sveglia più.
5. Se non ci sono altri ordini, torna ai task con `/lavoro`.
