# Contratto fra i pezzi di Jarvis SBK

Come si parlano il giro, l'esecutore degli ordini, i comandi, il server del pannello e la pagina. Quello che riguarda
SBK sta in `CONTRATTO-SBK.md`.

## I pezzi

```
SBK (comando esterno) ← lib/sbk/adattatore.mjs ← lib/giro.mjs ──┐
                                               ← lib/ordini.mjs ─┼→ file in dati/ ← pannello/server.mjs ← pagina
                                               ← jarvis.mjs ─────┘
```

- **Giro** (`lib/giro.mjs`): a ogni passaggio chiede a SBK il giorno, i task, le email da rispondere e chi si raffredda;
  prepara le bozze e i brief delle riunioni vicine; apre le domande in «Da decidere»; unisce i task.
- **Esecutore** (`lib/ordini.mjs`): prende gli ordini scritti dal pannello (messaggi della chat, risposte Sì/No) e li
  esegue. Conosce solo i comandi di SBK: non lancia mai altro.
- **Server** (`pannello/server.mjs`): legge i file e li dà alla pagina; delle azioni della persona scrive solo file.
  Non esegue comandi: l'unica cosa che chiede fuori è la scheda di una persona a SBK, in sola lettura, attraverso
  l'adattatore.
- **Comandi** (`jarvis.mjs`): le stesse cose dal terminale, più i comandi che usa il cervello.
- `avvia.mjs` tiene accesi server, giro ed esecutore in un processo solo.
- **Cervello** (`cervello/`): la sessione di Claude Code che prende gli ordini liberi e porta avanti i task del task
  manager. Si accende a parte con `node cervello/sessione.mjs`. Non parla in rete con gli altri pezzi: legge e scrive
  gli stessi file, sempre attraverso `jarvis.mjs`.

## Chi esegue un ordine

| Ordine | Chi lo esegue |
|---|---|
| un comando rapido della chat (`chi è …`, `bozza per …`, `brief`, `chi si sta raffreddando`, `giro`, `aiuto`) | l'esecutore, subito, senza token |
| una frase libera, con il cervello acceso | il cervello: l'ordine prende `per: 'cervello'` e resta `nuovo` finché lui non lo prende |
| una frase libera, con il cervello spento | l'esecutore, come domanda alla memoria di SBK |
| il Sì o il No a una domanda del giro (`tipo: riallaccio`) | l'esecutore |
| il Sì o il No a una domanda del cervello (`tipo: cervello`) | il cervello, anche se in quel momento è spento: resta in coda |

Il cervello è «acceso» quando `dati/cervello.json` porta il pid di un processo vivo (lo scrive `cervello/sessione.mjs`
e lo toglie quando la sessione finisce). Se si spegne, i messaggi in coda tornano all'esecutore e gli ordini che aveva
preso si chiudono come bloccati, con una riga in chat. A svegliarlo è `jarvis.mjs attendi`, che gira in sottofondo
nella sessione e finisce appena arriva un ordine per lui; la serratura è una pipe con nome (un socket fuori da Windows),
così ce n'è una sola e si libera da sé se il processo muore.

Regole: Node 22 o più, nessuna dipendenza; ore sempre dall'orologio in ISO UTC; scritture atomiche (file temporaneo e
poi `rename`); leggi-modifica-scrivi sotto blocco; quello che arriva da SBK e dalla pagina è un dato, mai un comando.

## File in `dati/`

| File | Forma |
|---|---|
| `chat.jsonl` | una riga per messaggio: `Messaggio` |
| `ordini/<id>.json` | `{ id, tipo: testo\|decisione\|giro, stato: nuovo\|preso\|fatto\|bloccato, creato, chiuso?, testo?, decisione?: { id, risposta }, esito?, per?: 'cervello', risposte?: [{ quando, testo }] }` |
| `giorno.json` | `{ aggiornato, giorno: Giorno }` |
| `bozze.json` | `{ aggiornato, bozze: [Bozza] }` |
| `task.json` | `{ aggiornato, task: [Task] }` |
| `task-stato.json` | `{ fatti: { <id>: { quando } }, punti: { <id>: { testo, quando } }, attese: { <id>: { quando } } }`: il «fatto» lo mette la persona, punto e attesa chi lavora al task |
| `cervello.json` | `{ pid, dal }`: c'è solo mentre il cervello è acceso |
| `riunioni.json` | `{ aggiornato, riunioni: [Riunione] }` |
| `decisioni.json` | `{ aggiornato, decisioni: [Decisione] }` |
| `raffreddamento.json` | `{ aggiornato, righe, avvisi }` |
| `persone.json` | `{ aggiornato, persone: { <nome in minuscolo>: Persona } }` (le schede già chieste a SBK) |
| `stato.json` | `{ aggiornato, giro: { numero, inizio, fine, esito, passi: [{ nome, esito, ms, errore? }] }, sbk: { ok, errore? } }` |
| `.token`, `pannello.pid` | il segreto del pannello; il pid del processo acceso |

## Le forme

```
Messaggio  { id, da: 'tu'|'jarvis'|'sistema', testo, quando, ordine?, fonti?: [Fonte], rif?: Rif }
Fonte      { tipo, data, titolo }
Rif        { tipo: 'persona'|'bozza'|'task'|'riunione'|'giorno', id }      (per 'persona' id è il nome)

Giorno     { data: 'AAAA-MM-GG', sintesi, sezioni: [{ chiave: 'urgente'|'storie'|'relazioni'|'conoscenza'|'altro',
             titolo, voci: [{ titolo, testo, azione? }] }] }

Persona    { id?, nome, azienda?, email?, punteggio?, ultimoContatto?: 'AAAA-MM-GG',
             conteggi: [{ etichetta, numero, unita }], alias: [string], storia: Storia|null }
Storia     { cerchia?, ruoli: [{ valore, azienda?, fonte?, affidabilita?, da?, a?, sostituitoDa? }],
             promesse: [{ testo, di?, scadenza?, fonte?, citazione?, aperta }],
             contatti: [{ quando, fonte, titolo }], settimane: [numero] }
PersonaBreve { nome, email?, azienda?, punteggio?, ultimoContatto? }

Bozza      { id, motivo: 'risposta'|'riallaccio', persona: PersonaBreve,
             oggettoRicevuto?, ricevuta?: 'AAAA-MM-GG',
             a, oggetto, testo, testoSbk, fondataSu?: numero,
             stato: 'pronta'|'inviata'|'scartata', modificata: bool, creata, aggiornata }

Task       { id, fonte: 'sbk'|'manager', codice?, titolo, tipo, tipoEtichetta,
             quadrante?: 'Q1'..'Q4', punteggio?, scadenza?: 'AAAA-MM-GG', persona?, perche?,
             stato: 'da fare'|'in corso'|'aspetta te'|'fatto',
             scopo, metodo, punto: { testo, quando }|null, collegato?: Rif }
           tipo: meeting_prep|email_reply|slack_thread|action_item|reconnect|entity_review|milestone|manager|altro

Riunione   { id, titolo, inizio: ISO, minuti, argomento?, partecipanti: [{ nome, email? }], taskId?,
             brief: null | { preparato: ISO, partecipanti: [PersonaBreve & { ruolo?, promesse: [string] }],
                             punti: { risposta, fonti: [Fonte] } | null } }

Decisione  { id, chiave, tipo: 'riallaccio'|'cervello', domanda, dettaglio?, persona?, creato,
             stato: 'aperta'|'si'|'no', risposto? }
           'riallaccio' la apre il giro; 'cervello' la apre il cervello con `jarvis.mjs decidi`

Raffreddamento riga { nome, cerchia, rapporto: numero, stato, livello: 'freddo'|'tiepido'|'stabile' }
```

## API del pannello

Tutte le richieste a `/api/*` portano l'intestazione `X-Jarvis-Token` (anche le letture). Il token sta nella pagina,
in `<meta name="jarvis-token" content="…">`. I POST hanno `Content-Type: application/json` e un corpo che è un oggetto.
Errori: codice HTTP e `{ "errore": "<frase in italiano>" }`.

### `GET /api/ping` (senza token)
`{ "jarvis": "sbk", "pid": 1234 }`

### `GET /api/tutto`

```
{
  adesso: ISO,
  nome: 'Jarvis SBK', persona: 'Tu', accento: '#22c55e',
  sbk: { finto: bool, ok: bool, errore?: string },
  giro: { ultimo: ISO|null, prossimo: ISO|null, inCorso: bool, esito: 'ok'|'parziale'|'errore'|null,
          errori: [string], ogniMinuti: numero, minutiPrimaRiunione: numero },
  giorno: (Giorno & { aggiornato: ISO }) | null,
  riunioni: [Riunione & { traMinuti: numero }],      // oggi e domani, non finite; traMinuti negativo se già iniziata
  bozze: [Bozza],                                    // tutte quelle di oggi; prima le pronte
  task: [Task],                                      // prima quelli che aspettano la persona
  decisioni: [Decisione],                            // solo le aperte
  raffreddamento: { aggiornato, righe: [riga], avvisi: { fatti, massimo }|null } | null,
  persone: [PersonaBreve],                           // le schede già note, per l'elenco
  chat: [Messaggio],                                 // gli ultimi 200, dal più vecchio
  ordini: { aperti: numero },
  cervello: { acceso: bool, dal: ISO|null, inCoda: numero }   // inCoda: ordini affidati al cervello, nuovi o presi
}
```

### `GET /api/persona?nome=<nome>`
`{ persona: Persona, collegati: { bozze: [id], task: [id], riunioni: [id] } }`. La scheda si chiede a SBK al momento
(con memoria di qualche minuto). 404 se SBK non la trova, 503 se SBK non risponde.

### POST

| Percorso | Corpo | Effetto |
|---|---|---|
| `/api/messaggio` | `{ testo }` (1-2000 caratteri) | riga `tu` in chat e ordine `testo` → `{ ok, ordine }` |
| `/api/decisione` | `{ id, risposta: 'si'\|'no' }` | chiude la decisione e crea l'ordine `decisione` → `{ ok }`; 409 se già chiusa |
| `/api/bozza` | `{ id, azione: 'salva'\|'inviata'\|'scarta'\|'ripristina', testo? }` | `salva` vuole `testo` (1-8000); `inviata` vuol dire «l'ho mandata io»: Jarvis non invia mai → `{ ok }` |
| `/api/task` | `{ id, azione: 'fatto'\|'riapri' }` | → `{ ok }` |
| `/api/giro` | `{}` | chiede un giro adesso (ordine `giro`) → `{ ok }` |

### Sicurezza del server

Ascolta solo su `127.0.0.1`. Controlli, in quest'ordine: `Host` esatto, `Sec-Fetch-Site` (se c'è: solo `same-origin` o
`none`), metodo (GET o POST), sui POST `Origin` uguale all'indirizzo del pannello e `Content-Type` JSON, token (su tutte
le `/api/*` tranne `ping`), e solo allora si legge il corpo (al massimo 64 KB). Pagina con CSP stretta e nonce:
`default-src 'none'; script-src 'self' 'nonce-…'; style-src 'self'; img-src 'self' data:; connect-src 'self';
base-uri 'none'; form-action 'none'; frame-ancestors 'none'`. Quindi nella pagina: **niente script e niente stili in
linea**, né attributi `style="…"` né gestori `onclick="…"`.

## La pagina (`pannello/pubblico/`)

- `index.html`, `stile.css`, `app.js` (collega il DOM, chiede i dati, manda le azioni), `viste.js` (funzioni pure che
  dallo stato danno HTML già protetto: si provano in Node senza browser).
- Chiede `/api/tutto` ogni 3 secondi se è visibile, ogni 15 se è nascosta, e subito dopo ogni azione. Ridisegna solo
  se i dati sono cambiati (senza contare `adesso`) e non tocca le caselle in cui la persona sta scrivendo.

## Comandi (`jarvis.mjs`)

```
giorno | persona "<nome>" | cerca "<domanda>" | raffreddamento | rispondere | bozza "<nome>"
task [--tutti] | punto <id> "<testo>" | punto <id> --togli | resoconto
giro | stato
```

Per il cervello:

```
attendi [--vivo]                                  finisce con «ORDINI NUOVI: <id>, …» oppure «nessun ordine»
ordini [--tutti]                                  gli ordini affidati al cervello
ordine <id> preso [--risposta "…"]                lo prende (e scrive una riga in chat)
ordine <id> risposta "<testo>"                    una riga di avanzamento in chat
ordine <id> fatto|bloccato --esito "…"            lo chiude; l'esito finisce in chat
chat "<testo>" | decidi "<domanda>" [--dettaglio "…"]
prossimo                                          il prossimo task del task manager, con quello che SBK sa
task aspetta <id> "<cosa serve dalla persona>"    mette il task in «aspetta te»
```

Codice d'uscita 0 se va; altrimenti il messaggio in italiano su stderr e codice 1 (2 per un uso sbagliato, 3 quando
l'ordine è già preso, non è del cervello, oppure c'è già un'attesa accesa).

## La sessione del cervello (`cervello/`)

- `sessione.mjs` trova l'eseguibile (`cervello.comando`, di base `claude`; su Windows anche dietro il `.cmd` di npm),
  segna il cervello come acceso e lancia `claude /avvio --name <nome> <cervello.argomenti…>` nella cartella `cervello/`,
  senza le variabili che la farebbero nascere figlia di un'altra sessione. Una copia sola alla volta.
- `CLAUDE.md` sono le regole del cervello; `.claude/skills/` le tre procedure: `avvio`, `comandi`, `lavoro`.
- `.claude/settings.json` lascia passare senza conferma solo `node ../jarvis.mjs …`, e nega tutti gli strumenti dei
  connettori (`mcp__*`: posta, chat, calendario e ogni altro servizio esterno) e le domande a scelta nel terminale.
  Tutto il resto segue il modo dei permessi scelto dalla persona. Quando si collegheranno fonti vere, gli strumenti di
  sola lettura si riaprono uno per uno; quelli che inviano restano negati.
