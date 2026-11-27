"""Gira DENTRO il container `wv197-sbk`: prepara i dati di SBK a partire da quello che gli passa Jarvis.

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
3. lancia i tre passi di SBK: unione, riconoscimento delle persone, di nuovo unione.

Sul terminale scrive UNA riga JSON con soli numeri ed esiti: mai nomi, email o titoli. Quello che dicono i passi di
SBK (che nei registri scrive anche dei nomi) va in /dati/l3/logs/jarvis-prepara.log, dentro la cartella dati di SBK,
e si cancella con lei.

Il container parte senza rete: niente di quello che succede qui può uscire dal computer.
"""

from __future__ import annotations

import json
import os
import re
import subprocess
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

import pandas as pd

SBK = Path("/sbk")
INGRESSO = Path("/ingresso")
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


def leggi(nome: str) -> list[dict]:
    file = INGRESSO / nome
    if not file.is_file():
        raise Fermo(f"manca il file d'ingresso {nome}")
    dato = json.loads(file.read_text(encoding="utf-8"))
    righe = dato.get("righe") if isinstance(dato, dict) else None
    if not isinstance(righe, list):
        raise Fermo(f"nel file {nome} manca l'elenco «righe»")
    return [r for r in righe[:MASSIMO_RIGHE] if isinstance(r, dict)]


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


def controlla_configurazione() -> None:
    file = Path(os.environ.get("SBK_CONFIG", str(DATI / "sbk.config.json")))
    if not file.is_file():
        raise Fermo("manca sbk.config.json nella cartella dati di SBK")
    config = json.loads(file.read_text(encoding="utf-8-sig"))
    if not riga(config.get("owner"), 200) or not [e for e in (config.get("own_emails") or []) if isinstance(e, str) and EMAIL.match(e)]:
        raise Fermo("in sbk.config.json mancano «owner» e «own_emails»: senza, SBK non distingue il proprietario dagli altri")
    abilitate = config.get("enabled_sources") or []
    if abilitate and "jarvis" not in abilitate:
        raise Fermo("in sbk.config.json «enabled_sources» non è vuoto e non contiene «jarvis»: SBK ignorerebbe i dati di Jarvis")


def lancia(nome: str, script: str, registro) -> dict:
    inizio = time.monotonic()
    registro.write(f"\n===== {datetime.now(timezone.utc).isoformat()} · {nome} · {script}\n")
    registro.flush()
    esito = subprocess.run(
        [sys.executable, str(SBK / script)],
        cwd=str(SBK),
        stdout=registro,
        stderr=subprocess.STDOUT,
        timeout=1800,
        check=False,
    )
    return {"nome": nome, "codice": esito.returncode, "secondi": round(time.monotonic() - inizio, 1)}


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
        controlla_configurazione()
        tabella_contatti, contatti_scartati = contatti(leggi("contatti.json"))
        tabella_interazioni, interazioni_scartate = interazioni(leggi("interazioni.json"))
        if tabella_contatti.empty and tabella_interazioni.empty:
            raise Fermo("i file d'ingresso sono vuoti: non c'è niente da dare a SBK")
        scrivi_parquet(tabella_contatti, CARTELLA_PLUGIN / "plugin-contacts.parquet")
        scrivi_parquet(tabella_interazioni, CARTELLA_PLUGIN / "plugin-interactions.parquet")
        esito.update(
            contatti=int(len(tabella_contatti)),
            contattiScartati=contatti_scartati,
            interazioni=int(len(tabella_interazioni)),
            interazioniScartate=interazioni_scartate,
            threadVuoti=thread_vuoti(),
            calendarioVuoto=calendario_vuoto(),
        )
        REGISTRO.parent.mkdir(parents=True, exist_ok=True)
        passi = []
        with REGISTRO.open("a", encoding="utf-8") as registro:
            for nome, script in PASSI:
                passo = lancia(nome, script, registro)
                passi.append(passo)
                if passo["codice"] != 0:
                    break
        esito["passi"] = passi
        esito.update(conta_persone())
        esito["ok"] = all(p["codice"] == 0 for p in passi) and len(passi) == len(PASSI)
        if not esito["ok"]:
            esito["errore"] = f"il passo «{passi[-1]['nome']}» di SBK è uscito con codice {passi[-1]['codice']}: il dettaglio è nel registro di SBK (l3/logs/jarvis-prepara.log)"
    except Fermo as motivo:
        esito["errore"] = str(motivo)
    except subprocess.TimeoutExpired:
        esito["errore"] = "un passo di SBK non è finito entro 30 minuti"
    except Exception as errore:  # noqa: BLE001 - qui si dice solo il tipo: il messaggio potrebbe contenere dati
        esito["errore"] = f"errore inatteso ({type(errore).__name__})"
    print(json.dumps(esito, ensure_ascii=False))
    return 0 if esito["ok"] else 1


if __name__ == "__main__":
    sys.exit(main())
