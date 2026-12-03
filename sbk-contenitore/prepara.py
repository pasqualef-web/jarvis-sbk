"""Prepara i dati di SBK a partire da quello che gli passa Jarvis. Gira DENTRO il container `jarvis-sbk`, oppure sul
computer senza Docker:
- su Windows, con il Python di SBK e lo strato di compatibilità di Jarvis SBK (sbk-windows/, vedi lib/sbk/nativo.mjs):
  niente parte se lo strato non è acceso (`controlla_strato`);
- sul Mac, con il Python dell'app dentro il recinto del Mac (sbk-mac/recinto.sb con `sandbox-exec`, vedi
  lib/sbk/mac.mjs): niente parte se il recinto non c'è davvero (`controlla_recinto` prova la rete e una scrittura
  fuori dalla cartella dati, e tutte e due devono essere rifiutate).
Fuori dal container le cartelle le dicono JARVIS_SBK_CODICE, JARVIS_SBK_INGRESSO e SBK_DATA_ROOT.

Cartelle viste dal container (le monta `lib/sbk/contenitore.mjs`):
    /sbk       il codice di SBK, in sola lettura
    /ingresso  i due file scritti da Jarvis (contatti.json, interazioni.json), in sola lettura
    /dati      la cartella dati di SBK: l'unico posto dove si scrive
    /jarvis    questa cartella, in sola lettura

Cosa fa, nell'ordine:
1. trasforma i due file di Jarvis nei due file della porta di SBK per le sorgenti nuove
   (/dati/jarvis/processed/plugin-contacts.parquet e plugin-interactions.parquet, vedi docs/PLUGINS.md di SBK);
2. se SBK non ha l'elenco dei thread di posta (Jarvis non gli dà la posta), ne scrive uno vuoto con le sue colonne:
   senza, il comando `lookup` di SBK si ferma; lo stesso per le interazioni del calendario, senza le quali si ferma
   il calcolo del raffreddamento (`decay`);
3. lancia i tre passi di SBK: unione, riconoscimento delle persone, di nuovo unione;
4. se sono andati bene, gli stadi gratuiti della sua catena (`GRATUITI`: conoscenza e grafo), senza modelli, senza
   rete, con i controlli della conoscenza accesi e una copia della conoscenza di prima.

Sul terminale scrive UNA riga JSON con soli numeri ed esiti: mai nomi, email o titoli. Quello che dicono i passi di
SBK (che nei registri scrive anche dei nomi) va in /dati/l3/logs/jarvis-prepara.log, dentro la cartella dati di SBK,
e si cancella con lei.

Il container parte senza rete, sul PC Windows la rete la chiude lo strato, sul Mac il recinto: niente di quello che
succede qui può uscire dal computer.
"""

from __future__ import annotations

import hashlib
import importlib.util
import json
import os
import re
import socket
import subprocess
import sys
import tarfile
import time
from datetime import datetime, timezone
from pathlib import Path

import pandas as pd

# nel container le cartelle sono fisse; sul PC (Windows, senza Docker) le dice Jarvis (lib/sbk/nativo.mjs)
SBK = Path(os.environ.get("JARVIS_SBK_CODICE", "/sbk"))
INGRESSO = Path(os.environ.get("JARVIS_SBK_INGRESSO", "/ingresso"))
DATI = Path(os.environ.get("SBK_DATA_ROOT", "/dati"))
CARTELLA_PLUGIN = DATI / "jarvis" / "processed"
REGISTRO = DATI / "l3" / "logs" / "jarvis-prepara.log"

COLONNE_CONTATTI = ["source", "name", "email", "phone", "company", "title", "first_seen", "last_seen", "interactions", "url"]
COLONNE_INTERAZIONI = ["source", "ts", "kind", "title", "text", "participants", "owner_role", "due", "url", "status"]
TIPI = {"meeting", "issue", "pr", "review", "message", "record"}
RUOLI = {"organizer", "assignee", "author", "attendee", "other"}
STATI = {"open", "done"}
EMAIL = re.compile(r"^[^@\s<>,;|]+@[^@\s<>,;|]+\.[^@\s<>,;|]+$")
MASSIMO_RIGHE = 50_000

# I soli passi di SBK che questo script lancia. Nessuno scarica dati, invia o chiama un modello.
PASSI = [
    ("unione", "tools/cross-source/xs-l2-merge.py"),
    ("riconoscimento delle persone", "tools/cross-source/xs-l2-entity-resolve.py"),
    ("unione con le persone riconosciute", "tools/cross-source/xs-l2-merge.py"),
]

# Gli stadi gratuiti della catena di SBK che girano dopo l'unione: regole e conti, niente modelli, niente rete, scritture
# solo nella cartella dati (letto nel codice di SBK 123877e, vedi docs/CONTRATTO-SBK.md di Jarvis SBK).
# - conoscenza: i profili delle persone e gli impegni, dai file di posta, calendario e porta che scrive Jarvis;
# - grafo: la rete delle persone (chi si scrive e chi si vede), i gruppi e chi fa da ponte (exports/network-graph.json,
#   l3/graph/). Vuole networkx e scipy: ci sono nell'immagine jarvis-sbk:0.2 e nel Python dell'app per Mac; senza (la
#   0.1) si salta, dicendolo. Sul PC Windows si salta per scelta (con lo strato non è provato).
# Il raffreddamento (xs-l3-decay.py) qui NON gira: lanciato davvero segnerebbe gli avvisi di oggi come già dati, e il
# pannello, che lo chiede a SBK in prova (`decay --dry-run`), non vedrebbe più quelle persone fino a domani.
# Fuori, e `controlla_elenchi` lo verifica a ogni giro: gli stadi a pagamento (xs-l3-extract*, xs-l3-deep-extract),
# l'indice che scarica i modelli (xs-l3-index), quello che scrive sul calendario Google (xs-l3-birthday-calendar),
# il raffreddamento vero e l'orchestratore.
GRATUITI = [
    ("conoscenza", "tools/cross-source/xs-l2-knowledge-extract.py", ["--incremental"]),
    ("grafo", "tools/cross-source/xs-l3-graph.py", []),
]
# i pacchetti che servono a uno stadio oltre a quelli di base: se mancano, lo stadio si salta (e il resoconto lo dice)
SERVONO = {"grafo": ("networkx", "scipy")}
# gli stadi che girano solo in un recinto vero (il container, o quello del Mac): sul PC Windows, con lo strato di
# compatibilità, non sono ancora provati
SOLO_NEL_CONTAINER = {"grafo"}
VIETATI = ("xs-l3-extract", "xs-l3-deep-extract", "xs-l3-index", "xs-l3-birthday-calendar", "xs-l3-decay", "xs-pipeline-run")
# il tempo massimo di ogni passo e di ogni stadio
TEMPO_PASSO = 1800
# le variabili che aprono la spesa o danno una chiave: agli stadi non arrivano mai
SPESA = ("SBK_ALLOW_SPEND", "SBK_CONSENTI_SPESA", "SBK_SPESA_STADI", "ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN")
# i controlli della conoscenza come li accende l'orchestratore di SBK (xs-pipeline-run.py, «--sentinelle blocco»)
SENTINELLE = ("SBK_REGISTRO", "SBK_IGNOTO", "SBK_RELAZIONE", "SBK_ORGANIZZAZIONE", "SBK_ARCHIVIO")
# i file .pid che i passi lanciati da qui lasciano nella cartella dati (sbk_config.py, `acquire_pid_lock`)
PID_NOSTRI = ("xs-l2-merge", "xs-l2-entity-resolve", "knowledge-extract", "l3-graph")
COPIE_DELLA_CONOSCENZA = 3


class Fermo(Exception):
    """Un motivo per non andare avanti, da dire in una riga."""


def riga(valore, massimo: int) -> str:
    if not isinstance(valore, str):
        return ""
    testo = re.sub(r"[\x00-\x1f\x7f]", " ", valore)
    testo = re.sub(r"\s+", " ", testo).strip()
    return testo[:massimo]


def istante(valore) -> str:
    """Un istante ISO 8601 in UTC, oppure stringa vuota."""
    testo = riga(valore, 40)
    if not testo:
        return ""
    try:
        quando = datetime.fromisoformat(testo.replace("Z", "+00:00"))
    except ValueError:
        return ""
    if quando.tzinfo is None:
        quando = quando.replace(tzinfo=timezone.utc)
    return quando.astimezone(timezone.utc).isoformat()


# I file d'ingresso letti una volta sola per giro: se Jarvis li riscrive mentre il container lavora (lo storico che
# arriva, un'altra preparazione), questo giro va avanti con quelli che ha letto all'inizio.
_LETTI: dict[str, list[dict] | None] = {}


def leggi(nome: str) -> list[dict]:
    if nome in _LETTI:
        return _LETTI[nome]
    file = INGRESSO / nome
    if not file.is_file():
        raise Fermo(f"manca il file d'ingresso {nome}")
    dato = json.loads(file.read_text(encoding="utf-8"))
    righe = dato.get("righe") if isinstance(dato, dict) else None
    if not isinstance(righe, list):
        raise Fermo(f"nel file {nome} manca l'elenco «righe»")
    _LETTI[nome] = [r for r in righe[:MASSIMO_RIGHE] if isinstance(r, dict)]
    return _LETTI[nome]


def contatti(righe: list[dict]) -> tuple[pd.DataFrame, int]:
    tenuti, scartati = [], 0
    for r in righe:
        nome, email = riga(r.get("name"), 120), riga(r.get("email"), 200).lower()
        if email and not EMAIL.match(email):
            email = ""
        if not nome and not email:
            scartati += 1
            continue
        quante = r.get("interactions")
        tenuti.append(
            {
                "source": "jarvis",
                "name": nome,
                "email": email,
                "phone": "",
                "company": riga(r.get("company"), 120),
                "title": riga(r.get("title"), 120),
                "first_seen": istante(r.get("first_seen")),
                "last_seen": istante(r.get("last_seen")),
                "interactions": int(quante) if isinstance(quante, int) and 0 <= quante < 10**7 else 0,
                "url": "",
            }
        )
    return pd.DataFrame(tenuti, columns=COLONNE_CONTATTI).astype({"interactions": "int64"}), scartati


def interazioni(righe: list[dict]) -> tuple[pd.DataFrame, int]:
    tenute, scartate = [], 0
    for r in righe:
        quando, titolo = istante(r.get("ts")), riga(r.get("title"), 200)
        chi = [riga(p, 200) for p in (r.get("participants") or []) if isinstance(p, str)]
        chi = [p for p in chi if p][:50]
        tipo = r.get("kind") if r.get("kind") in TIPI else ""
        if not quando or not titolo or not chi or not tipo:
            scartate += 1
            continue
        tenute.append(
            {
                "source": "jarvis",
                "ts": quando,
                "kind": tipo,
                "title": titolo,
                # il testo dei messaggi non entra in SBK: non gli serve per riconoscere le persone
                "text": "",
                "participants": "|||".join(chi),
                "owner_role": r.get("owner_role") if r.get("owner_role") in RUOLI else "other",
                "due": istante(r.get("due")),
                "url": "",
                "status": r.get("status") if r.get("status") in STATI else "done",
            }
        )
    return pd.DataFrame(tenute, columns=COLONNE_INTERAZIONI), scartate


def scrivi_parquet(tabella: pd.DataFrame, file: Path) -> None:
    """Scrittura in un colpo solo: chi legge vede il file di prima o quello nuovo, mai uno a metà."""
    file.parent.mkdir(parents=True, exist_ok=True)
    provvisorio = file.with_name(file.name + ".tmp")
    tabella.to_parquet(provvisorio, index=False)
    os.replace(provvisorio, file)


def thread_vuoti() -> bool:
    """L'elenco dei thread di posta che `lookup` legge sempre. Si scrive vuoto solo se non c'è."""
    file = DATI / "enriched" / "threads.parquet"
    if file.exists():
        return False
    vuoto = pd.DataFrame(
        {
            "thread_id": pd.Series([], dtype="string"),
            "subject": pd.Series([], dtype="string"),
            "msg_count": pd.Series([], dtype="int64"),
            "date_end": pd.Series([], dtype="datetime64[ns, UTC]"),
            "account": pd.Series([], dtype="string"),
            "participants": pd.Series([], dtype="string"),
            "labels": pd.Series([], dtype="string"),
        }
    )
    scrivi_parquet(vuoto, file)
    return True


def calendario_vuoto() -> bool:
    """Le interazioni del calendario che `decay` legge sempre. Si scrive vuoto solo se non c'è.

    Senza questo file il calcolo del raffreddamento di SBK si ferma (xs_l3_common.py, `calendar_interactions`). Le
    colonne sono quelle che scrive la sorgente calendario di SBK (tools/calendar/ca-l1-extract.py): se un giorno la si
    collega, il suo passo riscrive il file con i dati veri.
    """
    file = DATI / "enriched" / "interactions-calendar.parquet"
    if file.exists():
        return False
    vuoto = pd.DataFrame(
        {
            "from_email": pd.Series([], dtype="string"),
            "to_email": pd.Series([], dtype="string"),
            "event_count": pd.Series([], dtype="int64"),
            "first_date": pd.Series([], dtype="string"),
            "last_date": pd.Series([], dtype="string"),
            "calendars": pd.Series([], dtype="string"),
            "source": pd.Series([], dtype="string"),
        }
    )
    scrivi_parquet(vuoto, file)
    return True


# ----- posta e calendario nella forma delle sorgenti di SBK ---------------------------------------------------------
#
# Merge (tools/cross-source/xs-l2-merge.py) calcola frequenza, reciprocità e conversazioni solo dai file delle sorgenti
# posta e calendario: `enriched/contacts.parquet` + `enriched/interactions.parquet` (righe 623-641) e
# `enriched/contacts-calendar.parquet` (644-655). Qui si scrivono con le colonne che scrivono i passi di SBK
# (tools/email/em-l1-enrich.py 143-380, tools/calendar/ca-l1-extract.py 165-385), da quello che Jarvis ha letto in sola
# lettura: chi, quando, verso, oggetto. Mai il testo. Se SBK ha già le sue sorgenti (`<dati>/emails/`,
# `<dati>/calendars/`), i loro file non si toccano.


def indirizzi_propri() -> list[str]:
    """Gli indirizzi di `own_emails`: il primo sta dall'altra parte di ogni email; nessuno diventa un contatto."""
    config = json.loads(Path(os.environ.get("SBK_CONFIG", str(DATI / "sbk.config.json"))).read_text(encoding="utf-8"))
    return [e.lower() for e in config.get("own_emails") or [] if isinstance(e, str) and EMAIL.match(e)]


def nome_per(e: str, nomi: dict[str, str]) -> str:
    """Il nome da dare a SBK: vuoto se è l'indirizzo stesso (SBK toglierebbe la persona, xs-l2-merge.py 431)."""
    nome = nomi.get(e, "")
    return "" if not nome or "@" in nome or nome.lower() == e else nome


def facoltativo(nome: str) -> list[dict] | None:
    """Un file d'ingresso che può mancare (le versioni di prima di Jarvis non lo scrivevano). Anche il «manca» vale per
    tutto il giro: un file che compare a metà lo legge il giro dopo."""
    if nome not in _LETTI and not (INGRESSO / nome).is_file():
        _LETTI[nome] = None
    return _LETTI[nome] if nome in _LETTI else leggi(nome)


def indirizzi(valore, propri: set[str], esclusi: set[str] = frozenset()) -> list[str]:
    tenuti = []
    for p in valore if isinstance(valore, list) else []:
        e = riga(p, 200).lower()
        if e and EMAIL.match(e) and e not in propri and e not in esclusi and e not in tenuti:
            tenuti.append(e)
    return tenuti[:50]


def dominio(indirizzo: str) -> str:
    return indirizzo.split("@", 1)[1]


def posta(righe: list[dict], propri: list[str], nomi: dict[str, str], esclusi: set[str] = frozenset()) -> tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame, int]:
    """Le email come le lascerebbe la sorgente posta di SBK: contatti, interazioni dirette con il proprietario, thread."""
    io = propri[0]
    coppie: dict[tuple[str, str], dict] = {}
    persone: dict[str, dict] = {}
    thread: dict[str, dict] = {}
    scartate = 0
    for r in righe:
        quando = istante(r.get("ts"))
        verso = r.get("verso")
        altri = indirizzi(r.get("persone"), set(propri), esclusi)
        if not quando or verso not in ("inviato", "ricevuto") or not altri:
            scartate += 1
            continue
        t = pd.Timestamp(quando)
        oggetto = riga(r.get("oggetto"), 200)
        # il thread: quello di Gmail se il cervello l'ha letto, altrimenti l'oggetto senza «Re:» e «Fwd:»
        base = re.sub(r"^((re|r|fwd?|i|inoltra)\s*:\s*)+", "", oggetto, flags=re.I).strip().lower()
        chiave_thread = riga(r.get("thread"), 200) or ("jarvis:" + hashlib.sha1(base.encode("utf-8")).hexdigest()[:16])
        mittente = altri[0] if verso == "ricevuto" else io
        th = thread.setdefault(chiave_thread, {"subject": oggetto, "msg_count": 0, "date_start": t, "date_end": t, "senders": []})
        th["msg_count"] += 1
        th["date_start"] = min(th["date_start"], t)
        th["date_end"] = max(th["date_end"], t)
        if mittente not in th["senders"]:
            th["senders"].append(mittente)
        # ricevuta: una riga dal mittente al proprietario; inviata: una dal proprietario a ogni destinatario
        dirette = [(altri[0], io)] if verso == "ricevuto" else [(io, a) for a in altri]
        for da, a in dirette:
            c = coppie.setdefault((da, a), {"msg_count": 0, "thread": set(), "first_date": t, "last_date": t})
            c["msg_count"] += 1
            c["thread"].add(chiave_thread)
            c["first_date"] = min(c["first_date"], t)
            c["last_date"] = max(c["last_date"], t)
        for e in altri if verso == "inviato" else altri[:1]:
            p = persone.setdefault(e, {"from": 0, "to": 0, "first": t, "last": t})
            p["from" if verso == "ricevuto" else "to"] += 1
            p["first"] = min(p["first"], t)
            p["last"] = max(p["last"], t)
    contatti = pd.DataFrame(
        [
            {
                "email": e, "name": nome_per(e, nomi), "domain": dominio(e), "first_seen": p["first"], "last_seen": p["last"],
                "msg_count_from": p["from"], "msg_count_to": p["to"], "msg_count_cc": 0, "msg_count_bcc": 0, "total_mentions": p["from"] + p["to"],
            }
            for e, p in sorted(persone.items())
        ],
        columns=["email", "name", "domain", "first_seen", "last_seen", "msg_count_from", "msg_count_to", "msg_count_cc", "msg_count_bcc", "total_mentions"],
    )
    interazioni = pd.DataFrame(
        [
            {
                "from_email": da, "to_email": a, "relation_type": "direct", "msg_count": c["msg_count"], "thread_count": len(c["thread"]),
                "first_date": c["first_date"], "last_date": c["last_date"], "subjects_sample": "",
            }
            for (da, a), c in sorted(coppie.items())
        ],
        columns=["from_email", "to_email", "relation_type", "msg_count", "thread_count", "first_date", "last_date", "subjects_sample"],
    )
    elenco_thread = pd.DataFrame(
        [
            {
                "thread_id": k, "subject": th["subject"], "msg_count": th["msg_count"], "date_start": th["date_start"], "date_end": th["date_end"],
                "account": "jarvis", "participants": ",".join(th["senders"]), "labels": "",
                "duration_h": round((th["date_end"] - th["date_start"]).total_seconds() / 3600, 2),
            }
            for k, th in sorted(thread.items())
        ],
        columns=["thread_id", "subject", "msg_count", "date_start", "date_end", "account", "participants", "labels", "duration_h"],
    )
    for tabella, colonne in ((contatti, ["first_seen", "last_seen"]), (interazioni, ["first_date", "last_date"]), (elenco_thread, ["date_start", "date_end"])):
        for colonna in colonne:
            tabella[colonna] = pd.to_datetime(tabella[colonna], utc=True)
    for tabella, colonne in ((contatti, ["msg_count_from", "msg_count_to", "msg_count_cc", "msg_count_bcc", "total_mentions"]), (interazioni, ["msg_count", "thread_count"]), (elenco_thread, ["msg_count"])):
        tabella[colonne] = tabella[colonne].astype("int64")
    return contatti, interazioni, elenco_thread, scartate


def calendario(righe: list[dict], propri: list[str], nomi: dict[str, str], esclusi: set[str] = frozenset()) -> tuple[pd.DataFrame, pd.DataFrame, int]:
    """Le riunioni come le lascerebbe la sorgente calendario di SBK: un contatto per indirizzo, le coppie che si sono viste."""
    persone: dict[str, dict] = {}
    coppie: dict[tuple[str, str], dict] = {}
    scartate = 0
    for r in righe:
        quando = istante(r.get("ts"))
        altri = indirizzi(r.get("persone"), set(propri), esclusi)
        if not quando or not altri:
            scartate += 1
            continue
        giorno = quando[:10]
        for e in altri:
            p = persone.setdefault(e, {"eventi": 0, "first": giorno, "last": giorno})
            p["eventi"] += 1
            p["first"] = min(p["first"], giorno)
            p["last"] = max(p["last"], giorno)
        # come la sorgente di SBK: le coppie di partecipanti, senza il proprietario (ca-l1-extract.py 343-358)
        ordinati = sorted(altri)
        for i, a in enumerate(ordinati):
            for b in ordinati[i + 1:]:
                c = coppie.setdefault((a, b), {"event_count": 0, "first": giorno, "last": giorno})
                c["event_count"] += 1
                c["first"] = min(c["first"], giorno)
                c["last"] = max(c["last"], giorno)
    contatti = pd.DataFrame(
        [
            {
                "email": e, "name": nome_per(e, nomi), "total_events": p["eventi"], "as_organizer": 0, "as_attendee": p["eventi"],
                "first_seen": p["first"], "last_seen": p["last"], "calendars": '["jarvis"]', "domain": dominio(e), "source": "jarvis",
            }
            for e, p in sorted(persone.items())
        ],
        columns=["email", "name", "total_events", "as_organizer", "as_attendee", "first_seen", "last_seen", "calendars", "domain", "source"],
    )
    interazioni = pd.DataFrame(
        [
            {"from_email": a, "to_email": b, "event_count": c["event_count"], "first_date": c["first"], "last_date": c["last"], "calendars": '["jarvis"]', "source": "jarvis"}
            for (a, b), c in sorted(coppie.items())
        ],
        columns=["from_email", "to_email", "event_count", "first_date", "last_date", "calendars", "source"],
    )
    contatti[["total_events", "as_organizer", "as_attendee"]] = contatti[["total_events", "as_organizer", "as_attendee"]].astype("int64")
    interazioni["event_count"] = interazioni["event_count"].astype("int64")
    return contatti, interazioni, scartate


def sorgenti_da_jarvis(nomi: dict[str, str], esclusi: set[str] = frozenset()) -> dict:
    """Scrive i file di posta e calendario, se Jarvis li ha dati e se SBK non ha già le sue sorgenti. Dice cosa ha fatto.

    `esclusi`: gli indirizzi da non mettere (quelli che SBK toglierebbe: vanno alla porta, vedi `alla_porta`).
    """
    esito: dict = {}
    righe_posta = facoltativo("posta.json")
    righe_calendario = facoltativo("calendario.json")
    if not righe_posta and not righe_calendario:
        return esito
    propri = indirizzi_propri()
    if righe_posta:
        if (DATI / "emails").exists():
            esito["posta"] = {"nativa": True}
        else:
            contatti_posta, interazioni_posta, elenco_thread, scartate = posta(righe_posta, propri, nomi, esclusi)
            scrivi_parquet(contatti_posta, DATI / "enriched" / "contacts.parquet")
            scrivi_parquet(interazioni_posta, DATI / "enriched" / "interactions.parquet")
            scrivi_parquet(elenco_thread, DATI / "enriched" / "threads.parquet")
            esito["posta"] = {"righe": len(righe_posta) - scartate, "persone": int(len(contatti_posta)), "scartate": scartate}
    if righe_calendario:
        if (DATI / "calendars").exists():
            esito["calendario"] = {"nativa": True}
        else:
            contatti_cal, interazioni_cal, scartate = calendario(righe_calendario, propri, nomi, esclusi)
            scrivi_parquet(contatti_cal, DATI / "enriched" / "contacts-calendar.parquet")
            scrivi_parquet(interazioni_cal, DATI / "enriched" / "interactions-calendar.parquet")
            esito["calendario"] = {"righe": len(righe_calendario) - scartate, "persone": int(len(contatti_cal)), "scartate": scartate}
    return esito


def tolti_da_sbk(esito: dict) -> set[str]:
    """Le persone date a SBK nei file di posta e calendario che lui ha tolto (i suoi filtri sui nomi e sui domini).

    Dalla porta per le sorgenti nuove SBK le teneva (toglieva solo il nome), quindi lì tornano: vedi `alla_porta`.
    """
    propri = set(indirizzi_propri())
    date: set[str] = set()
    for nome, chiave in (("posta.json", "posta"), ("calendario.json", "calendario")):
        if esito.get(chiave, {}).get("nativa") or chiave not in esito:
            continue
        for r in facoltativo(nome) or []:
            date.update(indirizzi(r.get("persone"), propri))
    unite = DATI / "enriched" / "contacts-merged.parquet"
    if not date or not unite.exists():
        return set()
    tabella = pd.read_parquet(unite)
    # gli indirizzi per cui SBK ha davvero contato email o riunioni (una persona può restare nella memoria anche
    # senza: come contatto della porta, con zero interazioni)
    contate: set[str] = set()
    for _, r in tabella.iterrows():
        numeri = [r.get("email_total_msgs"), r.get("cal_events")]
        if not any(isinstance(n, (int, float)) and not pd.isna(n) and n > 0 for n in numeri):
            continue
        suoi = [r.get("email")]
        elenco = r.get("all_emails")
        try:
            suoi += json.loads(elenco) if isinstance(elenco, str) else list(elenco) if elenco is not None and not isinstance(elenco, float) else []
        except (TypeError, ValueError):
            pass
        contate.update(str(e).lower() for e in suoi if isinstance(e, str) and e)
    return date - contate


def alla_porta(esclusi: set[str], nomi: dict[str, str], tabella_contatti: pd.DataFrame, tabella_interazioni: pd.DataFrame) -> tuple[pd.DataFrame, pd.DataFrame]:
    """Le email e le riunioni delle persone tolte da SBK, rimesse nei file della porta per le sorgenti nuove."""
    propri = set(indirizzi_propri())
    righe = []
    for r in facoltativo("posta.json") or []:
        chi = [e for e in indirizzi(r.get("persone"), propri) if e in esclusi]
        quando = istante(r.get("ts"))
        if chi and quando and r.get("verso") in ("inviato", "ricevuto"):
            righe.append({"ts": quando, "kind": "message", "title": riga(r.get("oggetto"), 200) or "Email", "participants": chi, "owner_role": "author" if r.get("verso") == "inviato" else "other"})
    for r in facoltativo("calendario.json") or []:
        chi = [e for e in indirizzi(r.get("persone"), propri) if e in esclusi]
        quando = istante(r.get("ts"))
        if chi and quando:
            righe.append({"ts": quando, "kind": "meeting", "title": riga(r.get("titolo"), 200) or "Riunione", "participants": chi, "owner_role": "attendee"})
    nuove = pd.DataFrame(
        [
            {"source": "jarvis", "ts": r["ts"], "kind": r["kind"], "title": r["title"], "text": "", "participants": "|||".join(r["participants"]),
             "owner_role": r["owner_role"], "due": "", "url": "", "status": "done"}
            for r in righe
        ],
        columns=COLONNE_INTERAZIONI,
    )
    contatti_nuovi = tabella_contatti.copy()
    for e in sorted(esclusi):
        sue = [r["ts"] for r in righe if e in r["participants"]]
        if not sue:
            continue
        gia = contatti_nuovi["email"] == e
        if gia.any():
            i = contatti_nuovi.index[gia][0]
            contatti_nuovi.loc[i, "interactions"] = int(contatti_nuovi.loc[i, "interactions"]) + len(sue)
            contatti_nuovi.loc[i, "first_seen"] = min([s for s in [contatti_nuovi.loc[i, "first_seen"], *sue] if s])
            contatti_nuovi.loc[i, "last_seen"] = max([s for s in [contatti_nuovi.loc[i, "last_seen"], *sue] if s])
        else:
            riga_nuova = {"source": "jarvis", "name": nomi.get(e, ""), "email": e, "phone": "", "company": "", "title": "",
                          "first_seen": min(sue), "last_seen": max(sue), "interactions": len(sue), "url": ""}
            contatti_nuovi = pd.concat([contatti_nuovi, pd.DataFrame([riga_nuova], columns=COLONNE_CONTATTI)], ignore_index=True)
    contatti_nuovi["interactions"] = contatti_nuovi["interactions"].astype("int64")
    return contatti_nuovi, pd.concat([tabella_interazioni, nuove], ignore_index=True)


def lancia_passi() -> list[dict]:
    """I tre passi di SBK, nell'ordine; si ferma al primo che non riesce."""
    REGISTRO.parent.mkdir(parents=True, exist_ok=True)
    passi = []
    with REGISTRO.open("a", encoding="utf-8") as registro:
        for nome, script in PASSI:
            passo = lancia(nome, script, registro)
            passi.append(passo)
            if passo["codice"] != 0:
                break
    return passi


def controlla_configurazione() -> None:
    file = Path(os.environ.get("SBK_CONFIG", str(DATI / "sbk.config.json")))
    if not file.is_file():
        raise Fermo("manca sbk.config.json nella cartella dati di SBK")
    # SBK lo legge in UTF-8 senza BOM (sbk_config.py:88): con il BOM lo salterebbe tutto e girerebbe senza proprietario
    if file.read_bytes()[:3] == b"\xef\xbb\xbf":
        raise Fermo("sbk.config.json comincia con il BOM: SBK non lo leggerebbe. Salvalo in UTF-8 senza BOM")
    config = json.loads(file.read_text(encoding="utf-8"))
    if not riga(config.get("owner"), 200) or not [e for e in (config.get("own_emails") or []) if isinstance(e, str) and EMAIL.match(e)]:
        raise Fermo("in sbk.config.json mancano «owner» e «own_emails»: senza, SBK non distingue il proprietario dagli altri")
    abilitate = config.get("enabled_sources") or []
    if abilitate and "jarvis" not in abilitate:
        raise Fermo("in sbk.config.json «enabled_sources» non è vuoto e non contiene «jarvis»: SBK ignorerebbe i dati di Jarvis")


def sul_pc() -> bool:
    """Fuori dal container: su Windows, o con le cartelle date da Jarvis per il PC (lib/sbk/nativo.mjs)."""
    return os.name == "nt" or "JARVIS_SBK_CODICE" in os.environ


def nel_recinto_del_mac() -> bool:
    """Sul Mac, lanciato da Jarvis nel recinto del Mac (lib/sbk/mac.mjs). Che il recinto ci sia lo prova
    `controlla_recinto`, non questa variabile."""
    return sys.platform == "darwin" and os.environ.get("JARVIS_SBK_RECINTO") == "mac"


def controlla_strato() -> None:
    """Fuori dal container (su Windows, o con le cartelle date da Jarvis per il PC) i passi di SBK girano solo con lo
    strato di compatibilità di Jarvis SBK acceso (sbk-windows/sitecustomize.py): senza, sostituirebbero male i file,
    potrebbero mandare un Ctrl+C a un processo, andare in rete e scrivere fuori dalla cartella dati. Sul Mac al posto
    dello strato c'è il recinto, e lo controlla `controlla_recinto`."""
    if nel_recinto_del_mac():
        controlla_recinto()
        return
    if sul_pc() and not getattr(sys.modules.get("sitecustomize"), "ATTIVO", False):
        raise Fermo("sul PC i passi di SBK girano solo con lo strato di compatibilità di Jarvis SBK (sbk-windows), su Windows")


def controlla_recinto() -> None:
    """Sul Mac: il recinto deve esserci davvero, prima di lanciare qualunque cosa. Si prova a fare due cose che il
    recinto vieta, e tutte e due devono essere rifiutate dal sistema:
    - una connessione verso questo computer (una porta qualsiasi): senza recinto risponderebbe «rifiutata», nel recinto
      è «operazione non permessa» prima ancora di partire. Non esce niente in nessun caso: è verso questo computer;
    - un file nella cartella d'ingresso di Jarvis, fuori dalla cartella dati di SBK. Se si crea, si toglie subito e ci
      si ferma.
    """
    prova = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    try:
        prova.settimeout(2)
        prova.connect(("127.0.0.1", 9))
        rete = "aperta"
    except PermissionError:
        rete = "chiusa"
    except OSError:
        rete = "aperta"
    finally:
        prova.close()
    if rete != "chiusa":
        raise Fermo("sul Mac i passi di SBK girano solo nel recinto del Mac, senza rete: il recinto non c'è")
    fuori = INGRESSO / f".prova-del-recinto-{os.getpid()}"
    try:
        with open(fuori, "x", encoding="utf-8") as file:
            file.write("x")
    except PermissionError:
        return
    except OSError:
        raise Fermo("sul Mac non riesco a controllare il recinto: la cartella d'ingresso non si trova") from None
    try:
        fuori.unlink()
    except OSError:
        pass
    raise Fermo("sul Mac i passi di SBK girano solo nel recinto del Mac, che scrive solo nella cartella dati: il recinto non c'è")


def passi_ancora_accesi() -> list[str]:
    """I passi lanciati da qui che hanno ancora il loro blocco (`<dati>/.locks/<nome>.lock`, sbk_config.py
    `acquire_pid_lock`): un giro di prima finito male può averne lasciato uno vivo. Se c'è, il giro non parte (togliere
    il suo .pid gli farebbe credere di essere solo, e due passi scriverebbero gli stessi file)."""
    try:
        import fcntl
    except ImportError:
        return []
    accesi = []
    for nome in PID_NOSTRI:
        file = DATI / ".locks" / f"{nome}.lock"
        if not file.exists():
            continue
        with open(file, "a") as fd:
            try:
                fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
                fcntl.flock(fd, fcntl.LOCK_UN)
            except BlockingIOError:
                accesi.append(nome)
            except OSError:
                pass
    return accesi


def controlla_elenchi() -> None:
    """Prima di lanciare qualcosa: nessuno degli script da lanciare è fra quelli che non si lanciano mai qui."""
    for _, script, *_ in [*PASSI, *GRATUITI]:
        if any(v in script for v in VIETATI):
            raise Fermo(f"lo script {script} non si lancia nel container: chiama un modello, la rete o scrive fuori")


def lancia(nome: str, script: str, registro, argomenti: list[str] | None = None, ambiente: dict | None = None) -> dict:
    inizio = time.monotonic()
    registro.write(f"\n===== {datetime.now(timezone.utc).isoformat()} · {nome} · {script} {' '.join(argomenti or [])}\n")
    registro.flush()
    esito = subprocess.run(
        [sys.executable, str(SBK / script), *(argomenti or [])],
        cwd=str(SBK),
        stdout=registro,
        stderr=subprocess.STDOUT,
        env=ambiente,
        timeout=TEMPO_PASSO,
        check=False,
    )
    return {"nome": nome, "codice": esito.returncode, "secondi": round(time.monotonic() - inizio, 1)}


# ----- gli stadi gratuiti dopo l'unione --------------------------------------------------------------------------------


_BLOCCO = None


def un_giro_alla_volta() -> None:
    """Un giro di preparazione alla volta sulla stessa cartella dati.

    Nel container lo garantisce già il suo nome fisso; sul PC (Windows, senza Docker) lo fa questo blocco, tenuto fino
    alla fine del processo. Se è già preso, un altro giro sta lavorando: ci si ferma.
    """
    global _BLOCCO
    file = DATI / "jarvis" / "prepara.lock"
    file.parent.mkdir(parents=True, exist_ok=True)
    fd = open(file, "a")
    try:
        import fcntl

        fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        fd.close()
        raise Fermo("un altro giro di preparazione di SBK è già in corso su questa cartella dati")
    except (ImportError, OSError):
        pass
    _BLOCCO = fd


def togli_pid_rimasti() -> int:
    """I file .pid dei passi lanciati da qui, rimasti da un giro interrotto.

    In un container nuovo i numeri dei processi ripartono da capo, e sul PC un numero può passare a un altro programma:
    SBK potrebbe scambiare quello scritto nel file per un giro ancora vivo e saltare il passo (sbk_config.py,
    `acquire_pid_lock`). Si chiama dopo `un_giro_alla_volta` e `passi_ancora_accesi`: quando parte, nessun altro giro e
    nessun passo di prima sta usando questi file.
    """
    tolti = 0
    for nome in PID_NOSTRI:
        file = DATI / f"{nome}.pid"
        if file.exists():
            file.unlink()
            tolti += 1
    return tolti


def ambiente_gratuiti() -> dict:
    """L'ambiente degli stadi gratuiti: quello del container, senza niente che apra la spesa, con i controlli accesi.

    Un `.env` nel codice di SBK lo carica `xs_l3_common.py` (riga 46), che il grafo importa: con
    PYTHON_DOTENV_DISABLED (python-dotenv 1.2, nel container e nel Python di SBK) non si legge, così chiavi, consensi e
    cartelle scritti lì non tornano nel processo. In ogni caso il container è senza rete.
    """
    ambiente = {k: v for k, v in os.environ.items() if k not in SPESA}
    ambiente.update({s: "blocco" for s in SENTINELLE})
    ambiente["SBK_CHIAVI_ANTHROPIC"] = "spente"
    ambiente["PYTHON_DOTENV_DISABLED"] = "1"
    return ambiente


def salva_conoscenza() -> bool:
    """Prima di riscriverla, una copia della conoscenza di prima, dove SBK cerca le sue (tools/util/sb-kb-ripara.py).

    Si tengono le ultime COPIE_DELLA_CONOSCENZA copie fatte da qui; quelle di SBK, con un altro nome, non si toccano.
    Una copia lasciata a metà da un giro interrotto (`.tmp`) si toglie.
    """
    conoscenza = DATI / "knowledge"
    cartella = DATI / "backups-compaction"
    for meta in cartella.glob("jarvis-knowledge-*.tar.gz.tmp") if cartella.is_dir() else []:
        meta.unlink()
    if not conoscenza.is_dir():
        return False
    cartella.mkdir(parents=True, exist_ok=True)
    nome = f"jarvis-knowledge-{datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%S%fZ')}.tar.gz"
    provvisorio = cartella / (nome + ".tmp")
    with tarfile.open(provvisorio, "w:gz") as archivio:
        archivio.add(conoscenza, arcname="knowledge")
    os.replace(provvisorio, cartella / nome)
    for vecchia in sorted(cartella.glob("jarvis-knowledge-*.tar.gz"))[:-COPIE_DELLA_CONOSCENZA]:
        vecchia.unlink()
    return True


def nel_registro_dal(posizione: int, testo: bytes) -> bool:
    with REGISTRO.open("rb") as registro:
        registro.seek(posizione)
        return testo in registro.read()


def lancia_gratuiti() -> list[dict]:
    """Gli stadi gratuiti, uno per uno. Non danno mai errore: com'è andato ogni stadio sta nel suo esito.

    Codici: quello dello script; -1 se non è finito in tempo; -2 per un errore inatteso; -3 se la copia della
    conoscenza di prima non è riuscita (e allora la conoscenza non si riscrive).
    """
    REGISTRO.parent.mkdir(parents=True, exist_ok=True)
    ambiente = ambiente_gratuiti()
    stadi = []
    with REGISTRO.open("a", encoding="utf-8") as registro:
        for nome, script, argomenti in GRATUITI:
            if nome in SOLO_NEL_CONTAINER and sul_pc() and not nel_recinto_del_mac():
                stadi.append({"nome": nome, "codice": 0, "secondi": 0, "saltato": "sul PC non è ancora provato, gira nel container"})
                continue
            mancano = [m for m in SERVONO.get(nome, ()) if importlib.util.find_spec(m) is None]
            if mancano:
                stadi.append({"nome": nome, "codice": 0, "secondi": 0, "saltato": f"mancano {' e '.join(mancano)}"})
                continue
            inizio = time.monotonic()
            secondi = lambda: round(time.monotonic() - inizio, 1)  # noqa: E731
            if nome == "conoscenza":
                try:
                    salva_conoscenza()
                except Exception as errore:  # noqa: BLE001 - solo il tipo: il messaggio potrebbe contenere percorsi
                    stadi.append({"nome": nome, "codice": -3, "secondi": secondi(), "errore": f"copia della conoscenza non riuscita ({type(errore).__name__})"})
                    continue
            try:
                registro.flush()
                posizione = REGISTRO.stat().st_size
                stadio = lancia(nome, script, registro, argomenti, ambiente)
                registro.flush()
                # La conoscenza esce con 1 anche quando ha scritto tutto ma ha segnalato un nome composto (per esempio
                # «Rossi, Mario»: xs-l2-knowledge-extract.py, «COINING GATE RED»): è fatta, con un avviso.
                if nome == "conoscenza" and stadio["codice"] == 1 and nel_registro_dal(posizione, b"COINING GATE RED"):
                    stadio["avviso"] = "nome composto"
            except subprocess.TimeoutExpired:
                stadio = {"nome": nome, "codice": -1, "secondi": secondi(), "errore": f"non è finito entro {TEMPO_PASSO // 60} minuti"}
            except Exception as errore:  # noqa: BLE001
                stadio = {"nome": nome, "codice": -2, "secondi": secondi(), "errore": f"errore inatteso ({type(errore).__name__})"}
            stadi.append(stadio)
    return stadi


def conta_gratuiti(stadi: list[dict] | None = None) -> dict:
    """Quanto sanno adesso la conoscenza e il grafo di SBK: soli numeri. Non dà mai errore.

    La rete si conta solo se il grafo è stato fatto in questo giro (altrimenti il file è quello di un giro di prima), e
    come la mostra il pannello: senza il proprietario, con i soli gruppi di almeno due persone.
    """
    uscita: dict = {}
    entita = DATI / "knowledge" / "entities"
    try:
        if (entita / "person").is_dir():
            profili = list((entita / "person").glob("*.json"))
            fatti = 0
            for file in profili:
                try:
                    dato = json.loads(file.read_text(encoding="utf-8"))
                except (OSError, ValueError):
                    continue
                elenco = dato.get("facts") if isinstance(dato, dict) else None
                fatti += sum(1 for f in elenco if isinstance(f, dict) and not f.get("expired_at") and not f.get("superseded_by")) if isinstance(elenco, list) else 0
            impegni = len(list((entita / "commitment").glob("*.json"))) if (entita / "commitment").is_dir() else 0
            uscita["conoscenza"] = {"persone": len(profili), "fatti": fatti, "impegni": impegni}
    except OSError:
        pass
    fatto = any(p.get("nome") == "grafo" and p.get("codice") == 0 and not p.get("saltato") for p in stadi or [])
    if not fatto:
        return uscita
    try:
        grafo = json.loads((DATI / "exports" / "network-graph.json").read_text(encoding="utf-8"))
        propri = set(indirizzi_propri())
        nodi = [n for n in grafo.get("nodes") or [] if isinstance(n, dict)]
        miei = {n.get("person_id") for n in nodi if n.get("person_id") == "p_owner" or str(n.get("email") or "").lower() in propri}
        altri = [n for n in nodi if n.get("person_id") not in miei]
        conta_gruppi: dict = {}
        for n in altri:
            c = n.get("community")
            if isinstance(c, int) and c >= 0:
                conta_gruppi[c] = conta_gruppi.get(c, 0) + 1
        legami = [e for e in grafo.get("edges") or [] if isinstance(e, dict)]
        uscita["grafo"] = {"persone": len(altri), "legami": len(legami), "gruppi": sum(1 for v in conta_gruppi.values() if v >= 2)}
    except (OSError, ValueError, AttributeError):
        pass
    return uscita


def conta_persone() -> dict:
    uscita = {}
    unite = DATI / "enriched" / "contacts-merged.parquet"
    if unite.exists():
        tabella = pd.read_parquet(unite, columns=["person_id"])
        uscita["persone"] = int(len(tabella))
        uscita["conIdentificativo"] = int(tabella["person_id"].fillna("").astype(str).str.len().gt(0).sum())
    mappa = DATI / "enriched" / "entity-map.json"
    if mappa.exists():
        uscita["vociDellaMappa"] = len(json.loads(mappa.read_text(encoding="utf-8")))
    return uscita


def main() -> int:
    esito: dict = {"ok": False}
    try:
        controlla_strato()
        controlla_configurazione()
        controlla_elenchi()
        un_giro_alla_volta()
        accesi = passi_ancora_accesi()
        if accesi:
            raise Fermo(f"un passo di SBK di un giro di prima è ancora acceso ({', '.join(accesi)}): aspetta che finisca e riprova")
        esito["pidRimasti"] = togli_pid_rimasti()
        tabella_contatti, contatti_scartati = contatti(leggi("contatti.json"))
        tabella_interazioni, interazioni_scartate = interazioni(leggi("interazioni.json"))
        if tabella_contatti.empty and tabella_interazioni.empty and not facoltativo("posta.json") and not facoltativo("calendario.json"):
            raise Fermo("i file d'ingresso sono vuoti: non c'è niente da dare a SBK")
        scrivi_parquet(tabella_contatti, CARTELLA_PLUGIN / "plugin-contacts.parquet")
        scrivi_parquet(tabella_interazioni, CARTELLA_PLUGIN / "plugin-interactions.parquet")
        # i nomi che Jarvis conosce, per i contatti della posta e del calendario (SBK li ricava dalle intestazioni)
        nomi = {r["email"]: r["name"] for _, r in tabella_contatti.iterrows() if r["email"] and r["name"]}
        esito.update(sorgenti_da_jarvis(nomi))
        esito.update(
            contatti=int(len(tabella_contatti)),
            contattiScartati=contatti_scartati,
            interazioni=int(len(tabella_interazioni)),
            interazioniScartate=interazioni_scartate,
            # vuoti solo se mancano ancora (né Jarvis né una sorgente di SBK li hanno scritti)
            threadVuoti=thread_vuoti(),
            calendarioVuoto=calendario_vuoto(),
        )
        passi = lancia_passi()
        # Chi SBK ha tolto dalla posta e dal calendario con i suoi filtri sui nomi e sui domini (per esempio un
        # «Augusto»: SBK cerca «gusto»), dalla porta lo teneva: si rifà il giro con quelle persone alla porta.
        if len(passi) == len(PASSI) and all(p["codice"] == 0 for p in passi):
            tolti = tolti_da_sbk(esito)
            if tolti:
                esito.update(sorgenti_da_jarvis(nomi, tolti))
                contatti_porta, interazioni_porta = alla_porta(tolti, nomi, tabella_contatti, tabella_interazioni)
                scrivi_parquet(contatti_porta, CARTELLA_PLUGIN / "plugin-contacts.parquet")
                scrivi_parquet(interazioni_porta, CARTELLA_PLUGIN / "plugin-interactions.parquet")
                esito["allaPorta"] = len(tolti)
                passi = lancia_passi()
        esito["passi"] = passi
        esito.update(conta_persone())
        esito["ok"] = all(p["codice"] == 0 for p in passi) and len(passi) == len(PASSI)
        if not esito["ok"]:
            esito["errore"] = f"il passo «{passi[-1]['nome']}» di SBK è uscito con codice {passi[-1]['codice']}: il dettaglio è nel registro di SBK (l3/logs/jarvis-prepara.log)"
        else:
            # le persone sono pronte: gli stadi gratuiti le fanno crescere. Se uno non riesce, la preparazione resta
            # riuscita e il resoconto lo dice (lancia_gratuiti e conta_gratuiti non danno mai errore).
            esito["gratuiti"] = lancia_gratuiti()
            esito.update(conta_gratuiti(esito["gratuiti"]))
    except Fermo as motivo:
        esito["ok"] = False
        esito["errore"] = str(motivo)
    except subprocess.TimeoutExpired:
        esito["ok"] = False
        esito["errore"] = f"un passo di SBK non è finito entro {TEMPO_PASSO // 60} minuti"
    except Exception as errore:  # noqa: BLE001 - qui si dice solo il tipo: il messaggio potrebbe contenere dati
        esito["ok"] = False
        esito["errore"] = f"errore inatteso ({type(errore).__name__})"
    print(json.dumps(esito, ensure_ascii=False))
    return 0 if esito["ok"] else 1


if __name__ == "__main__":
    sys.exit(main())
