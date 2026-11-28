# Contratto con SBK

Jarvis parla con SBK (Super Brain Kernel) solo attraverso gli adattatori in `lib/sbk/`. I contratti sono due.

# Parte 1: il comando vero di SBK 0.1.0 (`lib/sbk/vero.mjs`, `sbk.contratto: 'cli'`)

Viene dal codice di SBK (`tools/sbk_cli.py` e gli script che lancia, commit `123877e` del 25/11/2026). Etichette:
**visto** = il comando vero ha risposto così, dal vivo, su persone inventate; **letto** = sta nel codice di SBK, non
l'abbiamo ancora visto uscire.

## Regole del confine

1. SBK è un programma a parte. Jarvis lo lancia senza shell, con un tempo massimo, e **solo** in queste forme:
   `lookup "<nome o email>" --json`, `tasks --json --dry-run`, `decay --dry-run`, `--help`. Ogni riga di comando passa
   da `permessa()` prima di partire.
2. Non partono mai da Jarvis: `pipeline` (in coda scrive su Google Calendar: letto), `monitor` (manda messaggi su
   Slack: letto), `draft` e `brief` senza `--dry-run` (chiamano un modello a pagamento: letto), `search` senza
   `--no-synthesis` (manda i brani a un modello: letto), `decay` e `tasks` senza `--dry-run` (scrivono il loro stato).
3. L'ambiente del processo: `SBK_DATA_ROOT` (la cartella dati), `SBK_CONFIG` (il suo file di configurazione),
   `PYTHONUTF8=1` (senza, su Windows i nomi con gli accenti si rompono), e nessuna variabile `SBK_*`, `ANTHROPIC_*`,
   `OPENAI_*`, `DEEPSEEK_*`, `GEMINI_*`, `GOOGLE_API_KEY` ereditata: né chiavi di modelli né consensi a spendere.
4. Jarvis non scrive nella cartella dati di SBK. Ci scrivono solo i passi di SBK, dentro il container lanciato da
   `sbk-prepara` (vedi «Come Jarvis dà i dati a SBK»). SBK stesso, a ogni comando, crea le sue cartelle vuote e i suoi
   registri in `l3/logs` (visto). Il processo di SBK sul PC parte con `PYTHONDONTWRITEBYTECODE=1`: niente file
   compilati scritti accanto al codice di SBK (visto: senza, Python li scrive).

## I comandi

**`lookup "<nome o email>" --json`** (visto). Esce un oggetto con queste chiavi: `email, found, name, person_id,
organization, job_title, score, source_count, is_internal, email_total_msgs, email_last_seen, last_contact,
last_contact_source, cal_last_seen, slack_last_seen, cal_events, plaud_meetings, tactiq_meetings,
attio_connection_strength, attio_sourcing_stage, attio_notes_count, linkedin_url`; a volte anche
`last_thread_subject, last_thread_date, network_profile, relationship_facts[], annotations` (letto).
Le date sono testo (`"2026-11-25 15:42:51+00:00"`); una data vuota esce come `"NaT"` (visto), un numero mancante può
uscire come `NaN` senza virgolette, che in JSON non esiste (letto): l'adattatore li trasforma in «vuoto».
Persona non trovata: `No contact found for: <nome>` su stdout e codice 1 (visto). Dati non preparati: `Error: …` su
stderr con il nome del file che manca e codice 1 (visto: `entity-map.json`, poi `'participants'`).
Il comando non ha `--history`: la storia di una persona come la mostrava la pagina oggi non esce.

**`tasks --json --dry-run`** (visto, con l'elenco vuoto). `{ date, generated_at, total_collected, total_deduped,
budgeted_count, overflow_count, tasks: [], overflow: [], stats }`. Ogni task (letto): `type` (`calendar_prep`,
`email_reply`, `slack_thread`, `action_item`, `decay_reconnect`, `entity_review`, `notion_milestone`), `title`,
`person`, `person_email`, `deadline`, `urgency`, `what_unlocks`, `external_id`, `priority_score`, `quadrant`.

**`decay --dry-run`** (visto solo l'errore). Su stdout non scrive niente: il risultato sta nel registro, su stderr,
una riga per avviso (letto): `[1] Nome (cerchia) — Score: 82.4 | Days since contact: 61 | Expected gap: 14.0d |
Decay: 73.8% | Reason: …`. Senza i dati del calendario esce con codice 1 e `Error: …/interactions-calendar.parquet`
(visto): per Jarvis vuol dire «non disponibile», non «guasto».

## Posta e calendario nelle sorgenti di SBK (letto nel codice, provato dal vivo su persone inventate il 27/11)

Il punteggio di `xs-l2-merge.py` (`compute_cross_source_score`, righe 3193-3325) pesa soprattutto la posta (frequenza
fino a 16, reciprocità 9, conversazioni 5), il calendario (14) e quanto è recente l'ultimo contatto (20). La porta per
le sorgenti nuove vale al massimo 3: con i soli dati dati da lì un contatto arriva a 23. Per questo le email e le
riunioni che Jarvis ha letto vanno nei file che scriverebbero le sorgenti posta e calendario di SBK, e solo lì:

| File (`<dati>/enriched/`) | Lo scriverebbe | Colonne scritte da `prepara.py` | Lo usa |
|---|---|---|---|
| `contacts.parquet` | `email/em-l1-enrich.py` 143-212 | `email`, `name` (da Jarvis), `domain`, `first_seen`, `last_seen` (UTC), `msg_count_from/_to/_cc/_bcc`, `total_mentions` | merge 623-641 |
| `interactions.parquet` | `email/em-l1-enrich.py` 218-322 | `from_email`, `to_email`, `relation_type="direct"` (sempre con il proprietario da un lato), `msg_count`, `thread_count`, `first_date`, `last_date` (UTC), `subjects_sample=""` | merge 1451-1480, entity-resolve, decay |
| `threads.parquet` | `email/em-l1-enrich.py` 328-380 | `thread_id` (quello di Gmail, o l'oggetto senza «Re:»), `subject`, `msg_count`, `date_start`, `date_end`, `account="jarvis"`, `participants` (i mittenti), `labels=""`, `duration_h` | `lookup` (ultimo thread) |
| `contacts-calendar.parquet` | `calendar/ca-l1-extract.py` 165-333 | `email`, `name`, `total_events`, `as_organizer=0`, `as_attendee`, `first_seen`, `last_seen` (`YYYY-MM-DD`), `calendars='["jarvis"]'`, `domain`, `source="jarvis"` | merge 644-655 |
| `interactions-calendar.parquet` | `calendar/ca-l1-extract.py` 336-385 | le coppie di partecipanti senza il proprietario: `from_email`, `to_email`, `event_count`, `first_date`, `last_date`, `calendars`, `source="jarvis"` | entity-resolve (vincoli), decay |

- Il proprietario è il primo indirizzo di `own_emails`: una email «ricevuta» va dal mittente a lui (solo dal mittente:
  chi è in copia resta alla porta), una «inviata» da lui a ogni destinatario. Nessun indirizzo di `own_emails` diventa
  un contatto. Un nome che è l'indirizzo stesso si lascia vuoto (merge toglierebbe la persona, 431-432; vuoto, lo
  ricava lui dall'indirizzo). Niente testo: `subjects_sample` resta vuoto.
- **Chi SBK toglie** con i suoi filtri sui nomi e sui domini (per esempio un «Augusto»: `NOISE_NAMES_PATTERNS` contiene
  «gusto»): dalla porta lo teneva (toglieva solo il nome). Dopo i tre passi `prepara.py` guarda in `contacts-merged`
  chi ha dato nella posta o nel calendario ed è finito senza email né riunioni contate, toglie queste persone dai file
  di posta e calendario, le rimette alla porta con le loro email e riunioni, e rifà i tre passi (`allaPorta` nel
  resoconto). Dal vivo: un Augusto con 6 email passa da 0 a 21 punti.
- Se SBK ha già le sue sorgenti (`<dati>/emails/`, `<dati>/calendars/`), questi file sono loro e `prepara.py` non li
  tocca (lo dice nel resoconto).
- Quello che va in questi file non passa anche dalla porta (`righePerSbk`): niente conta due volte. Alla porta restano
  Slack, i contatti delle schede, e chi è noto solo per nome.
- Dal vivo, persone inventate: una persona con 40 email nei due versi in 10 conversazioni e 10 riunioni passa da 21 a 46
  punti (cerchia «affinità»); `lookup` dà i conteggi Email e Riunioni e l'ultimo thread.
- Limiti di SBK, non toccati: `NOISE_DOMAINS` toglie anche persone vere (per esempio tutto `@google.com`; quelle
  tornano dalla porta come sopra, se la porta le tiene); `multi_source_bonus` vale sempre 0; il decay
  legge `email_a`/`email_b` dal calendario, che nessuna sorgente scrive, quindi il calendario non entra nei suoi intervalli
  (entra comunque nell'ultimo contatto). Con posta, calendario e porta il massimo è 67: la cerchia «stretta» (da 70)
  resta fuori portata senza altre sorgenti.
- `sbk.config.json` con il BOM: SBK lo salterebbe e girerebbe senza proprietario (`sbk_config.py:88`). `prepara.py` si
  ferma e lo dice.

## La memoria: il riassunto che SBK scrive a ogni unione (letto nel codice e dal vivo, persone inventate)

`xs-l2-merge.py` (righe 3456-3578) scrive `exports/contacts-summary.json`: `generated`, `total_contacts`,
`summary.{active_7d, dormant_30d, top_10}`, `sources`, e in `nodes` le prime 200 persone per punteggio con `email`,
`name`, `domain`, `score`, i conti per canale (`email_msgs_sent`, `email_msgs_recv`, `cal_events`, `plaud_meetings`,
`tactiq_meetings`, `slack_messages`, `whatsapp_messages`, `linkedin_messages`, `attio_notes_count`,
`attio_meetings_count`, `docusign_contracts`, `plugin_interactions`), `source_count`, `first_contact`, `last_contact`,
più `phone_primary` e `linkedin_url` (che Jarvis non prende). Jarvis lo legge in `lib/sbk/memoria.mjs`. La cerchia
non c'è: si ricava dal punteggio con `TIERS` di `xs-l3-decay.py` (righe 69-76). Verificato dal vivo il 27/11: con le
sole interazioni date da Jarvis i punteggi restano bassi (fra 15 e 25), perché pesano soprattutto email e calendario.

`decay --dry-run` con dati dentro (dal vivo, 27/11, persone inventate): stampa su stderr `Eligible contacts: N` e una
riga `[n] Nome (cerchia) — Score: … | Days since contact: … | Expected gap: …d | Decay: …%` per chi si raffredda; la
lettura di `raffreddamentoDaSbk` torna con quello che stampa.

## La conoscenza: i profili delle persone (letto nel codice, provato dal vivo su persone inventate il 27/11)

Lo stadio `xs-l2-knowledge-extract.py` scrive un profilo per persona in `knowledge/entities/person/<entity_id>.json`
(`knowledge_schema.py`, `profile_to_dict`): `{ entity_id, entity_type: 'person', canonical_name, facts, created_at,
updated_at, version }`, con ogni fatto `{ fact_id, entity_id, entity_type, attribute, value, confidence, valid_from,
valid_to, created_at, expired_at, source: { source_type, source_file, record_id, … }, superseded_by, superseded_at?,
ritiro?, … }` (`fact_to_dict`). L'`entity_id` è suo, non il `person_id` di `lookup`.

Con i dati di Jarvis gli attributi sono (visti dal vivo): `identity.name`, `contact.email`, `employment.company` e
`identity.headline` (dalla porta, affidabilità 0,45), `communication.<canale>_total|_interactions|_first_contact|_last_contact`
(`email` dalla posta, `jarvis` dalla porta), `meeting.total_events|first_meeting|last_meeting` dal calendario,
`identity.classe` (interna). `relationship.commitment` (il titolo di un impegno; stato e scadenza stanno
nell'impegno, `knowledge/entities/commitment/<id>.json`, con lo stesso `source.record_id`) con i dati di Jarvis
**non** nasce: SBK crea un impegno solo da un'interazione aperta con `owner_role: assignee` o con `due`
(`plugin_intake.py` righe 391-398, `xs-l2-knowledge-extract.py` riga 4108), e Jarvis usa solo `attendee`, `other`,
`author`, senza `due`. SBK estrae solo gli impegni aperti e non li chiude.

Altre sorgenti di SBK scrivono attributi che non devono uscire: per esempio `employment.iban`,
`identity.fiscal_code`, `identity.date_of_birth` (`xs-l2-knowledge-extract.py` righe 1351-1428) e
`employment.<colonna>` per ogni colonna di Personio (riga 1857).

`lib/sbk/conoscenza.mjs` li legge:
- un fatto vale oggi come in `fatto_valido_oggi` di `tools/knowledge_view.py` (righe 320-472) per il presente: non
  ritirato (`ritiro.motivo` con `effetto: 'drop'`, o con una data di oggi o passata, o senza data), non sostituito
  (`superseded_by` con `superseded_at` di oggi o passato, o senza data), non scaduto (`expired_at`), non chiuso
  (`valid_to`), già cominciato (`valid_from`). Le date si leggono dai primi 10 caratteri, come `_data` (righe
  310-317). L'ultimo controllo di SBK, sul testo che annuncia un'uscita (`dice_uscita`), non si rifà;
- prende **solo** `identity.name`, `contact.email`, `employment.company`, `identity.headline`,
  `employment.title`, `employment.role`, `communication.<canale>_first_contact|_last_contact`,
  `meeting.first_meeting|last_meeting`, `relationship.commitment` (e degli impegni `commitment.status` e
  `commitment.due_date`). Tutto il resto non esce, citazioni delle fonti comprese;
- per ogni attributo: i valori diversi dal più sicuro e più recente, con `daJarvis` se vengono solo dalla porta; per
  le date il primo più vecchio e l'ultimo più nuovo; per un impegno lo stato e la scadenza più recenti;
- **niente conti**: un valore nuovo è un fatto nuovo e quello vecchio resta valido (righe 3255-3332), quindi un conto
  non scende mai. I conti giusti sono nel riassunto (`exports/contacts-summary.json`);
- più profili con la stessa email (anche a catena) sono una persona: nome e id del più recente (`updated_at`), il
  resto unito. L'id di SBK nasce dal nome (`knowledge_schema.py` righe 1253-1261), quindi la stessa email vista con
  due nomi fa due profili;
- i file si leggono come le altre risposte di SBK (`leggiJsonDiSbk`, che accetta `NaN` e `Infinity`), uno per uno,
  e in memoria resta solo la vista. Si rilegge quando cambiano `knowledge/meta/last-extraction.json` (SBK lo scrive
  alla fine di ogni estrazione, riga 4675), le cartelle delle persone o degli impegni, o il giorno; e si rileggono solo
  i file con data o grandezza cambiate. Un file che non si legge in quel momento si riprova la volta dopo. Al massimo
  20.000 profili, file fino a 16 MB.

## Come si preparano i dati (visto su Windows, con persone inventate)

SBK accetta una sorgente nuova da due file (`<dati>/<sorgente>/processed/plugin-contacts.parquet` e
`plugin-interactions.parquet`, vedi `docs/PLUGINS.md` nella sua repo). Da lì: `xs-l2-merge.py` (unisce e calcola i
punteggi), `xs-l2-entity-resolve.py` (dà un id a ogni persona), di nuovo `xs-l2-merge.py`. Per `lookup` servono
anche `enriched/entity-map.json` e `enriched/threads.parquet` (anche vuoto, con le sue colonne).
Su Windows ogni passo riesce solo la prima volta su una cartella nuova: alla seconda scrittura dello stesso file si
ferma (`FileExistsError`). L'orchestratore `xs-pipeline-run.py` su Windows non parte (letto).

## La rete: lo stadio del grafo (letto nel codice, provato dal vivo su persone inventate il 27/11)

`xs-l3-graph.py` (senza argomenti) vuole `networkx` (requisito di SBK, `pyproject.toml` «networkx>=3.6.1») e `scipy`
(per il pagerank; `uv.lock` 1.17.0): l'immagine `jarvis-sbk:0.2` (`sbk-contenitore/Dockerfile.grafo`) è la 0.1 più
`networkx==3.6.1` e `scipy==1.17.0`, installati con `--no-deps`. Il blocco del passo è `<dati>/.locks/l3-graph.lock`
(e il `.pid` `l3-graph`). In `prepara.py` è nell'elenco `GRATUITI`; `SERVONO` dice i pacchetti che gli servono, e se
mancano lo stadio si salta (`saltato`); sul PC si salta sempre (`SOLO_NEL_CONTAINER`), perché lo strato di
compatibilità non l'ha provato. Importa `xs_l3_common`, che carica il `.env` del codice di SBK (riga 46): per gli
stadi gratuiti è spento con `PYTHON_DOTENV_DISABLED=1` (python-dotenv 1.2, nel container e nel Python di SBK). Nella
riga JSON, solo se il grafo è stato fatto in questo giro: `grafo: { persone, legami, gruppi }`, contati come li mostra
il pannello (senza il proprietario, gruppi da due persone in su). Senza igraph e leidenalg (non ci sono nella 0.2) i
gruppi vengono dal ripiego di SBK, `greedy_modularity` (`xs-l3-graph.py` righe 1434-1466).

L'immagine di base è la 0.2. Se manca e la configurazione non ne sceglie una (`immagineScelta: false`), la
preparazione riprova con la 0.1 e lo dice (`immagineDiRiserva`). Il `docker run` ha `--pull never`.

Scrive `exports/network-graph.json` (`export_network_graph`, righe 1713-1914): `{ generated, total_nodes, total_edges,
communities, nodes, edges, org_nodes, org_edges, shadow_nodes, shadow_edges }`.
- I nodi persona hanno `person_id`, `email`, `name`, `score`, `organization`, `community` (-1 = nessun gruppo),
  `centrality` (`pagerank`, `betweenness`, …) e, se SBK li ha da altre sorgenti, `family`, `financial_exposure`,
  `background`, `interests`… che Jarvis **non** legge.
- Il proprietario è il nodo `OWNER_GRAPH_ID` (`p_owner` di base, `tools/sbk_config.py` riga 758) con
  `is_internal: true`; i suoi legami vengono dalle email (`interactions.parquet`, coppie con lui da una parte).
- I legami hanno `source`, `target`, `weight`, `email_msgs`, `email_co_msgs`, `cal_events`, `tactiq_meetings`,
  `slack_msgs`. Le riunioni legano i partecipanti fra loro, senza il proprietario. Il grafo non legge la porta per le
  sorgenti nuove: chi Jarvis passa solo da lì non ha legami.

`lib/sbk/rete.mjs` ne prende solo quei campi.
- Il proprietario è `p_owner`, l'`own_person_id` di `sbk.config.json` o un nodo con una delle sue `own_emails`;
  più nodi suoi diventano uno solo, con i loro legami.
- Si scartano i legami `mentioned_by` e quelli senza email, riunioni o messaggi, cioè nati solo da fatti di
  relazione (righe 220-447).

Le presentazioni calde rifanno `find_warm_intros` (righe 1553-1663):
- Dijkstra dal proprietario sulle sole persone. SBK tiene anche le persone ombra, Jarvis no: non le legge;
- peso di un legame = `1 / max(fiducia, 0,01)`, con fiducia = media dei due punteggi divisi per il più alto ×
  `(1 + min(weight, 100) / 100)`;
- SBK dà fino a 5 strade semplici, Jarvis fino a 3, ognuna senza il primo intermediario delle precedenti.

«Solo attraverso altri» sono le persone non dirette a cui arriva una strada dal proprietario; quelle con legami ma
senza strada sono `staccate`.

Visto dal vivo, con i dati di prova:
- il grafo si fa in circa un secondo: 5 persone oltre al proprietario, 3 legami, 2 gruppi;
- la persona che ti scrive è diretta;
- quella vista in riunione con lei si raggiunge solo attraverso lei;
- le due viste in un'altra riunione, senza email con te, restano fuori dalla tua rete.

## SBK sul PC, senza Docker: lo strato di compatibilità (letto nel codice, provato dal vivo su persone inventate il 27/11)

Con `sbk.contenitore.motore: "windows"` e `sbk.contenitore.python`, `lib/sbk/nativo.mjs` lancia lo stesso
`sbk-contenitore/prepara.py` sul PC con il Python dell'ambiente di SBK, con `PYTHONPATH=sbk-windows` e
`JARVIS_SBK_STRATO=1`. L'ambiente è chiuso: `SystemRoot`, `windir`, `PATH`, `PATHEXT`, `COMSPEC`,
`NUMBER_OF_PROCESSORS`, `PROCESSOR_ARCHITECTURE`, `OS` dal PC, e poi `SBK_DATA_ROOT`, `SBK_CONFIG`,
`JARVIS_SBK_CODICE`, `JARVIS_SBK_INGRESSO`, `HOME` e `USERPROFILE` (`<dati>/jarvis/casa`), `TEMP` e `TMP`
(`<dati>/jarvis/tmp`), `PYTHONUTF8`, `PYTHONIOENCODING`, `PYTHONDONTWRITEBYTECODE`, `PYTHONNOUSERSITE`, `NO_COLOR`.
Dopo 45 minuti si ferma `prepara.py` con i passi che ha acceso (`taskkill /T`).

Quello che su Windows non andava, nel codice di SBK 123877e, e cosa fa `sbk-windows/sitecustomize.py`:
- `safe_write_parquet` e `safe_write_json` (`tools/sbk_config.py` righe 2245 e 2300) scrivono un `.tmp` e fanno
  `tmp.rename(p)`: su Linux sostituisce, su Windows dà `FileExistsError` se `p` c'è già. Lo strato fa `Path.rename` e
  `os.rename` come `os.replace`;
- `fcntl.flock` (`tools/sbk_config.py` righe 1863, 2526, 2801; `tools/pipeline_dlq.py`): un modulo `fcntl` con
  `msvcrt.locking` su un byte; con `LOCK_NB` dà `BlockingIOError` come si aspetta `acquire_pid_lock` (riga 2808);
  `LOCK_SH` vale come `LOCK_EX`; `fcntl.fcntl` dà `OSError`;
- `os.kill(old_pid, 0)` (riga 2764): su Windows il segnale 0 è `CTRL_C_EVENT` e Python lo manda con
  `GenerateConsoleCtrlEvent`. Lo strato risponde con `OpenProcess` e `GetExitCodeProcess`, senza mandare niente
  (`ProcessLookupError` se il processo non c'è); ogni altro segnale dà `PermissionError`;
- `os.replace`/`os.rename` ritentano per un attimo (20 volte, 50 ms) se Windows dice «accesso negato» o «file in
  uso» (`winerror` 5 o 32): un lettore o l'antivirus che tiene aperto il file;
- rete: `socket.socket.connect`, `connect_ex`, `sendto`, `sendmsg`, `socket.create_connection`, `getaddrinfo`,
  `gethostbyname`, `gethostbyname_ex`, `gethostbyaddr`, `getnameinfo` danno `OSError`, anche verso il PC stesso.
  Quindi `socket.socketpair()` e `asyncio` su Windows non partono: nessuno dei passi lanciati li usa;
- scritture: `open`/`io.open` in scrittura, `os.open` con flag di scrittura, `os.replace`, `os.rename`,
  `os.remove`, `os.unlink`, `os.rmdir`, `os.mkdir`, `os.chmod`, `os.utime`, `os.truncate`, `os.link`,
  `os.symlink` (anche con i percorsi passati per nome), `shutil.copyfile`, `copy`, `copy2`, `copytree`, `move` e
  `_winapi.CopyFile2` fuori da `SBK_DATA_ROOT` e da `JARVIS_SBK_SCRIVIBILI` danno `PermissionError`. `shutil`,
  `bz2`, `lzma` e `tempfile` si importano dopo, così usano l'`open` dello strato. Il dispositivo `nul` è ammesso.
  Lo stadio della conoscenza prova a scrivere nel codice di SBK (`tools/util/sb-ratchet.py`, dentro un `try`): resta
  un avviso nel registro;
- cartella temporanea: `TEMP` (o `TMP`) deve stare nella cartella dati, e `tempfile.tempdir` è quella: niente
  ripiego su `C:\Windows\Temp` o sulla cartella corrente;
- altri programmi: `subprocess.Popen` (e quindi `run`) solo con lo stesso `sys.executable`, un elenco di argomenti,
  senza `shell`, senza le opzioni `-I`, `-S`, `-E` e, se c'è un `env`, con `JARVIS_SBK_STRATO=1`, la cartella
  dello strato in `PYTHONPATH` e la stessa `SBK_DATA_ROOT`; `os.system`, `os.popen`, `os.startfile`, `os.exec*`,
  `os.spawn*` danno `PermissionError`. Un processo può ancora fermare i suoi figli (`Popen.kill`);
- `sys.dont_write_bytecode`: niente `__pycache__` accanto al codice;
- se lo strato non si accende (manca `SBK_DATA_ROOT`, `TEMP` fuori dai dati, non è Windows), il processo esce subito
  con codice 70.

Cosa NON copre, perché non passa da Python: le scritture e la rete delle librerie in C (pyarrow scrive i parquet da sé,
nella cartella dati), `_socket` usato direttamente, `ctypes`. Per i tre passi e la conoscenza basta (letto: non usano
né `subprocess` né la rete, scrivono solo sotto `DATA_ROOT`); per altri passi va riletto prima. Il recinto vero resta
il container.

`prepara.py` sul PC si ferma se lo strato non è acceso (`controlla_strato`, su Windows o con `JARVIS_SBK_CODICE`),
prende un blocco (`<dati>/jarvis/prepara.lock`) per fare un giro alla volta, e non parte se un passo di un giro di prima
tiene ancora il suo blocco in `<dati>/.locks/` (`passi_ancora_accesi`). La configurazione accetta `motore: windows`
solo su Windows. Visto dal vivo: due preparazioni di fila riescono, la
conoscenza nasce, `git status` del codice di SBK è lo stesso prima e dopo. L'orchestratore `xs-pipeline-run.py` e
gli stadi che usano `fcntl.fcntl` (`un_run_alla_volta.py`) non sono provati.

## Come Jarvis dà i dati a SBK (`node jarvis.mjs sbk-prepara`, visto su persone inventate il 27/11)

1. `lib/sbk/ingresso.mjs` prende dalla cartella dati di Jarvis riunioni, messaggi venuti da Slack o Gmail e schede
   provvisorie del cervello, e scrive in `<cartella dati di Jarvis>/sbk-ingresso/`:
   - `registro.json`: `{ aggiornato, interazioni: { <chiave>: Interazione }, persone: { <email o nome:…>: { nome, email, azienda, ruolo } } }`,
     che si accumula (al massimo le 20.000 interazioni più recenti);
   - `contatti.json`: `{ aggiornato, righe: [{ name, email, company, title, first_seen, last_seen, interactions }] }`;
   - `interazioni.json`: `{ aggiornato, righe: [Interazione] }` con
     `Interazione { ts, kind: 'meeting'|'message'|'record', title, participants: [email o nome], owner_role, status: 'open'|'done' }`.
   Niente testi, estratti, bozze, note, collegamenti, task.
   In più, nello stesso registro, lo **storico** che il cervello legge apposta per SBK (`jarvis.mjs storico`, poi
   `fonte storico`): riunioni e messaggi delle settimane passate, con le stesse chiavi (niente doppioni), messaggi
   inviati con `owner_role: 'author'`, ricevuti con `'other'`.
2. `lib/sbk/contenitore.mjs` lancia `docker run --rm --name jarvis-sbk-prepara --network none --read-only` con
   `/tmp` in memoria, senza privilegi, il codice di SBK, l'ingresso e lo script in sola lettura, e la cartella dati di
   SBK come unico posto in cui scrivere.
3. Dentro, `sbk-contenitore/prepara.py` scrive `<dati>/jarvis/processed/plugin-contacts.parquet` e
   `plugin-interactions.parquet` (il «generic intake» di SBK, colonne di `tools/cross-source/plugin_intake.py`), un
   `enriched/threads.parquet` vuoto se manca (senza, `lookup` si ferma), un `enriched/interactions-calendar.parquet`
   vuoto se manca (con le colonne di `tools/calendar/ca-l1-extract.py`: senza, `decay` si ferma su
   `SBKData.calendar_interactions`), e lancia `xs-l2-merge.py`,
   `xs-l2-entity-resolve.py`, `xs-l2-merge.py`. Sul terminale stampa una riga JSON con soli numeri; quello che dicono
   i passi va in `<dati>/l3/logs/jarvis-prepara.log`.
4. Si rifiuta se in `sbk.config.json` mancano `owner` e `own_emails`, o se `enabled_sources` non è vuoto e non
   contiene `jarvis`.
5. Prima di tutto toglie i file `.pid` dei passi che lancia lui (`xs-l2-merge`, `xs-l2-entity-resolve`,
   `knowledge-extract`), rimasti da un giro interrotto: in un container nuovo i numeri dei processi ripartono da capo e
   `acquire_pid_lock` (`tools/sbk_config.py`) potrebbe credere vivo il giro di prima e saltare il passo.
6. Se i tre passi sono andati bene, lancia gli **stadi gratuiti** (`GRATUITI`), uno per uno; non danno mai errore
   (codice dello script, -1 tempo scaduto, -2 errore inatteso, -3 copia della conoscenza non riuscita). Prima di
   tutto `controlla_elenchi` rifiuta il giro se un passo o uno stadio è fra i `VIETATI`. Oggi lo stadio è uno:
   - `xs-l2-knowledge-extract.py --incremental`: lo store della conoscenza in `<dati>/knowledge/`
     (`entities/{person,organization,commitment}/<id>.json`, `facts/<tipo>/<id>.jsonl`, `meta/`). Dei suoi 12
     estrattori lavorano quelli di posta, calendario e porta (gli altri non trovano i loro file e danno `[]`). Prima
     una copia di `knowledge/` in `<dati>/backups-compaction/jarvis-knowledge-<istante>.tar.gz` (le ultime 3). Esce con
     1 anche quando ha scritto tutto ma segnala un nome composto («COINING GATE RED» nel registro): per Jarvis è fatto,
     con un avviso. Prova a scrivere un file nel codice di SBK (`tools/util/sb-ratchet.py`, dentro un `try`): con
     `/sbk` in sola lettura resta un avviso nel registro.

   Il raffreddamento vero (`xs-l3-decay.py` senza `--dry-run`) è fra i vietati: scrive in `cooldown.json` gli avvisi
   del giorno (righe 970-978) e chi è lì viene saltato (righe 874-879), quindi il `decay --dry-run` del pannello non
   vedrebbe più quelle persone fino al giorno dopo. La storia salvata (`decay-state.json`) non cambierebbe chi viene
   segnalato: la percentuale è `exp(-λ·giorni)`, la base si semplifica (righe 818-819).

   L'ambiente degli stadi è quello del container, più `SBK_REGISTRO`, `SBK_IGNOTO`, `SBK_RELAZIONE`,
   `SBK_ORGANIZZAZIONE`, `SBK_ARCHIVIO` a `blocco` (come li mette l'orchestratore, `xs-pipeline-run.py`) e
   `SBK_CHIAVI_ANTHROPIC=spente`; senza `SBK_ALLOW_SPEND`, `SBK_CONSENTI_SPESA`, `SBK_SPESA_STADI`,
   `ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN`. Un `.env` nel codice di SBK lo carica `xs_l3_common.py` (riga 46):
   né i tre passi né la conoscenza, né i moduli che la conoscenza carica al volo, lo importano o chiamano `load_dotenv`
   (controllati gli import diretti, non tutta la catena); in ogni caso il container è senza rete. Nella riga JSON: `gratuiti: [{ nome,
   codice, secondi, avviso?, errore? }]`, `conoscenza: { persone, fatti, impegni }`, `pidRimasti`.

   I file d'ingresso si leggono una volta sola per giro: se Jarvis li riscrive mentre il container lavora, il giro va
   avanti con quelli letti all'inizio.

   Restano fuori (letto nel codice di SBK 123877e): `xs-l3-extract.py`, `xs-l3-extract-relationships.py`,
   `xs-l3-deep-extract.py` (chiamano il modello, a pagamento: il consenso `SBK_ALLOW_SPEND` lo controlla solo
   l'orchestratore, non gli script); `xs-l3-index.py` (scarica i modelli di embedding); `xs-l3-birthday-calendar.py`
   (scrive sul calendario Google); `xs-l3-decay.py` (vedi sopra); `xs-pipeline-run.py`. Non servono ancora: i punteggi v4 (`rq_*`, `rq/events.db`)
   contano eventi di posta e calendario che leggono solo da `emails/` e `calendars/` o dalle coppie con il
   proprietario, quindi con i dati di Jarvis avrebbero solo gli impegni; episodi, «chi sa cosa» e indici vogliono i fatti
   degli stadi a pagamento. Il grafo c'è dalla fetta 14 (vedi «La rete»).
7. Due cose di SBK viste nel codice e non corrette (il codice di SBK non si tocca): il raffreddamento legge il
   calendario dalle colonne `email_a`/`email_b` con il proprietario da una parte (`xs-l3-decay.py` 618-619), mentre
   le sorgenti calendario scrivono `from_email`/`to_email` senza il proprietario, quindi le riunioni non gli contano;
   il periodo di silenzio degli avvisi si cancella il giorno dopo (righe 183-184 e 975), quindi gli stessi avvisi
   tornano ogni giorno.

Visto: due giri di fila nella stessa cartella riescono (su Windows il secondo si fermava); 6 contatti diventano 5
persone riconosciute (quella senza email SBK la conta ma non la tiene); il proprietario non compare fra i contatti;
`lookup --json` sul PC trova le persone per nome e per email. SBK tiene da solo 3 copie di ogni file che riscrive
(`enriched/.backup`, `exports/.backup`, `enriched/*.bak`).

## Il sostituto per le prove

`sbk-finto/sbk-cli.mjs` parla come questo comando: stessi sottocomandi, stesse opzioni, stesse forme, stessi codici.
Annota ogni chiamata ricevuta, così le prove dimostrano che l'adattatore non lancia mai una forma che scrive.

# Parte 2: il sostituto della modalità esempio (`lib/sbk/adattatore.mjs`, `sbk.contratto: 'pagina'`)

Questa parte è stata scritta quando di SBK conoscevamo solo la pagina di presentazione (v0.1.0), non il codice. Oggi
sappiamo che il comando vero è diverso (parte 1): il sostituto della modalità esempio mostra anche cose che SBK oggi
non dà, o dà solo chiamando un modello (storia di una persona, brief scritto, bozze). Resta finché la modalità
esempio non passa al contratto vero. Ogni punto ha un'etichetta:

- **certo**: sta scritto o si vede nella pagina;
- **dedotto**: scelta nostra, ragionevole ma da confermare sul codice vero. Quando SBK arriva si correggono questi punti.

Il sostituto di prova in `sbk-finto/` rispetta questo contratto alla lettera. Non è SBK e non ne contiene il codice.

## Regole del confine

1. Jarvis lancia SBK come comando esterno, senza shell, con un tempo massimo. Il comando sta in `config.json`
   (`sbk.comando`, un elenco: programma e primi argomenti). **dedotto**: il nome dell'eseguibile vero è `sbk` (certo),
   come si lancia da fuori dal suo repo no.
2. Jarvis **non scrive mai** nella cartella dati di SBK. La legge soltanto, e solo dove serve (i task del giorno e,
   se ci sono, i profili).
3. La cartella dati arriva a SBK con la variabile `SBK_DATA_DIR`. **dedotto**: SBK vero usa `~/.sbk-data` (certo) e non
   sappiamo se si può spostare. Il sostituto si rifiuta di partire se `SBK_DATA_DIR` manca o punta a una cartella di
   nome `.sbk-data` nella home: i dati di prova non devono mai finire lì.
4. I testi che SBK scrive restano in inglese (certo: «Docs, CLI and interface in English»).
5. Codice d'uscita 0 quando il comando riesce. **dedotto**: diverso da 0 e messaggio su stderr quando non riesce.

## Cartelle (certo per i livelli, dedotto per i nomi dei file)

```
<SBK_DATA_DIR>/
  <fonte>/raw/            L0  file grezzi, una cartella per fonte (email, calendar, slack, plaud, attio…)   certo
  enriched/               L1  record con la stessa forma per ogni fonte                                     certo
  exports/                L2  unione fra fonti: una identità per persona o azienda                          certo
  l3/                     L3  conoscenza: profili, relazioni, brief, raffreddamento                         certo
  l3/tasks/daily-tasks-<AAAA-MM-GG>.json   i task del giorno                                               certo (percorso)
```

Nomi usati dal sostituto, tutti **dedotti**:

```
email/raw/<id>.json  calendar/raw/<id>.json  slack/raw/<id>.json  plaud/raw/<id>.json  attio/raw/<id>.json
enriched/<fonte>.jsonl          una riga per record: { id, source, when, who, title, text, people: [person_id] }
exports/people.json             [{ id, name, company, emails: [], aliases: [{ value, source, match }] }]
exports/companies.json          [{ id, name, domain }]
l3/profiles/<person_id>.json    profilo completo di una persona (vedi sotto)
l3/decay.json                   relazioni che si raffreddano
l3/brief/brief-<AAAA-MM-GG>.md  il brief del giorno
l3/drafts/<chiave>.json         bozze di risposta
l3/tasks/daily-tasks-<AAAA-MM-GG>.json
```

In più il sostituto scrive la conoscenza nella forma **certa** di SBK vero (vedi «La conoscenza»):
`knowledge/entities/person/<entity_id>.json`, `knowledge/entities/commitment/<entity_id>.json` (gli impegni aperti) e
`knowledge/meta/last-extraction.json`.

## I comandi

### `sbk lookup "<nome o email>"` (uscita: certo)

```
============================================
  Mario Rossi
  Acme
  mario.rossi@acme.example
  Score: 72.4  |  ID: person_3f9a1c
============================================

  Last contact: 2026-03-10
  Email: 41 threads
  Meetings: 6 events
  Attio notes: 3

  Email aliases: mario.rossi@acme.example,
                 m.rossi@acme.example
```

- Fra le due righe di `=`: nome, poi azienda (può mancare), poi email (può mancare), poi `Score: <numero>  |  ID: <id>`.
- Dopo: righe `Etichetta: valore`. L'adattatore riconosce `Last contact` (data) e tratta ogni altra riga
  `Etichetta: <numero> [unità]` come un conteggio. `Recordings: <numero>` è **dedotto** (la scheda della pagina conta
  anche le registrazioni, il terminale di esempio no).
- `Email aliases:` continua sulle righe dopo, rientrate, separate da virgole.
- Persona non trovata, **dedotto**: su stderr `No match for "<testo>"`, codice 1.

### `sbk search "<domanda>"` (uscita: certo)

```

## Answer

A six-week pilot on two sites, starting after Acme
signs the order form. Mario asked for weekly check-ins;
you agreed to send the first report on day 10
[email, 2026-02-27] [recording, 2026-03-02]

---
Sources: email · 2026-02-27 · "Re: pilot scope"
         recording · 2026-03-02 · "Acme pilot review"
```

- Dopo `## Answer` il testo della risposta fino alla riga `---`. Le citazioni `[tipo, data]` in coda al testo si tolgono.
- Dopo `Sources:` una fonte per riga: `tipo · data · "titolo"`.
- `--no-synthesis` (certo che esiste: risultati grezzi senza modello). Forma dei risultati grezzi, **dedotto**: nessun
  `## Answer`, solo le righe `tipo · data · "titolo" · estratto`.
- Niente da dire, **dedotto**: `## Answer`, poi `No results.` e nessuna riga `Sources:`.

### `sbk brief` (uscita: certo)

```
# Digest 12/03/2026

## TL;DR
Globex sent a markup of the term sheet and wants an
answer before Thursday's call. Mario Rossi has asked
about the Acme pilot twice and is still waiting.

## Urgent
- Globex terms. Giulia Conti sent a markup last night
  (email) and raised the same two points on Monday's
  call (recording). Action: reply before Thursday.

## Today's Stories
- Acme pilot. Three messages across email and Slack,
  no reply yet. Action: confirm the start date.
- Initech intro. Paolo Riva offered to introduce you
  to their CTO. Action: say yes, suggest two slots.

## Relationships
- Chiara Fontana (inner circle). Twice her usual gap.

## Knowledge Updates
- "M. Rossi" (calendar) and "Mario Rossi" (email) merged,
  same email address.
```

- Prima riga `# Digest GG/MM/AAAA` (giorno prima del mese: nell'esempio gli altri dati sono di marzo 2026).
- Sezioni `## Titolo`. Sotto `TL;DR` testo libero; sotto le altre un elenco con `- `, le righe rientrate continuano la voce.
- Una voce è `Titolo. Testo. Action: cosa fare.` Il titolo arriva al primo punto, `Action:` può mancare.
- Sezioni che l'adattatore riconosce: `Urgent`, `Today's Stories`, `Relationships`, `Knowledge Updates`. Le altre passano
  come «altro».

### `sbk decay` (uscita: certo)

```
3 relationships need attention

Chiara Fontana  inner     2.1× her usual gap  going cold
Lucia Bianchi   affinity  1.6× her usual gap  cooling
Paolo Riva      sympathy  1.3× his usual gap  cooling

alerts today: 3 of 5 · closer circles fade slower
```

- Una riga per persona: nome, cerchia (`inner`, `affinity`, `sympathy`, `active`), `<numero>× her|his|their usual gap`,
  stato (`going cold`, `cooling`, `steady`).
- Ultima riga `alerts today: <fatti> of <massimo>` (certo: al massimo cinque avvisi al giorno).
- Nessuna relazione da segnalare, **dedotto**: `No relationships need attention`.

### `sbk tasks` (percorso del file: certo; campi del file e uscita a terminale: dedotto)

Scrive i task del giorno in `l3/tasks/daily-tasks-<AAAA-MM-GG>.json` e stampa un riassunto. L'adattatore lancia il
comando e poi legge il file: del terminale usa solo la riga `Written to <percorso>`, se c'è.

```
6 tasks for 2026-03-12 · 2 in Q1

[Q1] 92  Prep · Globex call, Thursday             calendar prep
[Q1] 88  Reply · Giulia Conti, term sheet         email reply
[Q2] 64  Slack · #acme pilot thread               open thread
[Q3] 41  Review merge · M. Rossi → Mario Rossi    entity review

Written to <SBK_DATA_DIR>/l3/tasks/daily-tasks-2026-03-12.json
```

Il file:

```json
{
  "date": "2026-03-12",
  "generated_at": "2026-03-12T08:00:00Z",
  "tasks": [
    {
      "id": "task_9c41aa",
      "title": "Prep · Globex call, Thursday",
      "kind": "meeting_prep",
      "quadrant": "Q1",
      "score": 92,
      "due": "2026-03-12",
      "person": "Giulia Conti",
      "person_id": "person_71be20",
      "source": "calendar",
      "why": "Call with Globex in 20 minutes, two open points on the term sheet",
      "done": false,
      "meeting": {
        "id": "evt_5521",
        "title": "Globex call",
        "start": "2026-03-12T10:30:00Z",
        "minutes": 30,
        "topic": "Globex term sheet",
        "attendees": [{ "name": "Giulia Conti", "email": "giulia.conti@globex.example" }]
      },
      "email": null
    }
  ]
}
```

- `kind`, dai sette raccoglitori della pagina (certo che sono sette, **dedotti** i nomi): `meeting_prep`, `email_reply`,
  `slack_thread`, `action_item`, `reconnect`, `entity_review`, `milestone`.
- `quadrant` da `Q1` a `Q4`, `score` da 0 a 100 (certo: Q1 solo con punteggio da 70 e scadenza entro tre giorni; al
  massimo 15 task al giorno).
- `meeting` c'è solo per `meeting_prep`; `email` (`{ "from", "subject", "received", "thread_id" }`) solo per `email_reply`.
- Campi sconosciuti si ignorano; un task senza `id` o senza `title` si scarta e si conta fra gli avvisi.

### `sbk draft` senza argomenti (prima riga: certo; il resto: dedotto)

```
3 emails need a reply · Giulia Conti · Mario Rossi · Paolo Riva

1. Giulia Conti <giulia.conti@globex.example> · "Term sheet markup" · 2026-03-11
2. Mario Rossi <mario.rossi@acme.example> · "Pilot, next steps" · 2026-03-09
3. Paolo Riva <paolo.riva@initech.example> · "Intro to our CTO" · 2026-03-10
```

Nessuna email in attesa, **dedotto**: `No emails need a reply`.

### `sbk draft "<nome o email>"` (dedotto, ricalcato sulle schede della pagina)

```
To: giulia.conti@globex.example
Subject: Re: Term sheet markup

Hi Giulia, thanks for the markup. On the two open points, here's where we land.

(…testo…)

grounded in 14 messages
Draft · Review and adapt before sending
```

- Intestazioni `To:` e `Subject:`, riga vuota, testo, poi in coda `grounded in <numero> messages` e la riga `Draft · …`.
- Le email non partono mai (certo: «Emails are drafts and are never sent for you»). Jarvis tiene la stessa regola.

## Il profilo di una persona (dedotto)

Il comando `lookup` dà la scheda. La storia (ruoli nel tempo, ultimi contatti, promesse aperte) nella pagina si vede
solo nella dashboard. L'adattatore la prende, se c'è, da `l3/profiles/<person_id>.json`; se il file manca la scheda
esce lo stesso, senza storia.

```json
{
  "id": "person_3f9a1c",
  "name": "Mario Rossi",
  "circle": "active",
  "facts": [
    { "kind": "role", "value": "Head of Partnerships", "company": "Acme", "source": "email signature",
      "confidence": 0.88, "valid_from": "2026-01-01", "valid_to": null, "superseded_by": null },
    { "kind": "role", "value": "Sales lead", "company": "Acme", "source": "crm",
      "confidence": 0.85, "valid_from": "2024-03-01", "valid_to": "2025-12-31", "superseded_by": "Head of Partnerships" }
  ],
  "commitments": [
    { "text": "Send the pilot proposal by Friday", "by": "Mario Rossi", "due": "2026-03-13", "source": "recording",
      "quote": "we can send you the pilot proposal by Friday", "open": true }
  ],
  "timeline": [
    { "when": "2026-03-10", "source": "email", "title": "Pilot, next steps" }
  ],
  "weekly_contacts": [0, 1, 3, 2]
}
```

Certo, dalla pagina: ogni fatto ha fonte, affidabilità, valido da, valido fino a e da cosa è stato sostituito; un ruolo
cambiato resta come storia. I nomi dei campi sono nostri.

## Quando arriva SBK vero

1. Mettere in `config.json` il comando vero al posto del sostituto.
2. Lanciare `node --test prove/adattatore.test.mjs` con `JARVIS_SBK_VERO=1`: le stesse prove contro i comandi veri.
3. Correggere in `lib/sbk/analisi.mjs` e `lib/sbk/adattatore.mjs` solo i punti che qui sono «dedotto».
4. Verificare su Windows: la pagina dichiara macOS o Linux.
