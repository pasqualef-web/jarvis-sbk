"""Lo strato di compatibilità di Jarvis SBK: fa girare i passi di SBK su Windows, senza Docker e senza toccarne il codice.

Python lo carica da solo all'avvio di ogni suo processo quando questa cartella è in PYTHONPATH (è un `sitecustomize`).
Jarvis la mette solo nei processi di SBK che lancia lui, e lo strato si accende solo con JARVIS_SBK_STRATO=1: in
qualunque altro programma Python non fa niente. Se si deve accendere e non ci riesce, il processo si ferma subito
(codice 70): niente gira senza.

Che cosa è, detto chiaro: una protezione contro gli errori noti del codice Python di SBK, NON un recinto come il
container. Copre quello che passa da Python; quello che le librerie scritte in C fanno da sé (pyarrow che scrive un
parquet, sqlite, duckdb) non passa da qui. Per i passi che Jarvis lancia oggi (unione, riconoscimento delle persone,
conoscenza) basta: le loro scritture stanno nella cartella dati di SBK, non vanno in rete e non avviano altri programmi
(letto nel codice di SBK 123877e).

Cosa fa:

1. Le cose di Linux che SBK usa e che Windows non ha, o fa in un altro modo:
   - `fcntl.flock` (i blocchi sui file, tools/sbk_config.py e tools/pipeline_dlq.py) con i blocchi di Windows
     (`msvcrt.locking`); con LOCK_NB, se è già preso, BlockingIOError come su Linux;
   - `Path.rename` e `os.rename` sopra un file che c'è già: su Linux lo sostituiscono, su Windows danno FileExistsError
     (è il motivo per cui ogni passo si fermava alla seconda scrittura, tools/sbk_config.py righe 2245 e 2300) →
     come `os.replace`, ritentato per un attimo se un altro programma (un lettore, l'antivirus) tiene il file aperto;
   - `os.kill(pid, 0)`, «quel processo c'è ancora?» (tools/sbk_config.py riga 2764): su Windows il segnale 0 è il
     Ctrl+C! → una verifica che non manda niente. Ogni altro `os.kill` è rifiutato.
2. Niente rete: ogni connessione e ogni ricerca di un nome di rete fatta da Python è rifiutata. Anche quelle verso il
   computer stesso: il container aveva una rete sua, qui ci sono i servizi del PC.
3. Si scrive solo nella cartella dati di SBK (SBK_DATA_ROOT) e in quelle di JARVIS_SBK_SCRIVIBILI: aprire in
   scrittura, creare, copiare, spostare, cambiare o cancellare altrove dà PermissionError. La cartella temporanea
   (TEMP) deve stare nella cartella dati: Jarvis la sceglie lì. Il codice di SBK resta com'è.
4. Altri programmi: solo lo stesso Python, con lo strato acceso e senza le opzioni che lo spengono (-I, -S, -E). Niente
   shell, niente `os.system`.
5. Niente file compilati (`__pycache__`) accanto al codice di SBK.

`ATTIVO` dice se lo strato è acceso: `prepara.py` non lancia niente sul PC se non lo è.
"""

from __future__ import annotations

import builtins
import errno
import io
import os
import pathlib
import socket
import sys
import time
import types

ATTIVO = False
STRATO = os.path.dirname(os.path.abspath(__file__))


def _accendi() -> None:
    global ATTIVO
    sys.dont_write_bytecode = True

    def _vero(percorso) -> str:
        return os.path.normcase(os.path.realpath(os.fsdecode(os.fspath(percorso))))

    def _sotto(percorso: str, radici: list[str]) -> bool:
        return any(percorso == r or percorso.startswith(r.rstrip("\\/") + os.sep) for r in radici)

    # ----- 3. dove si può scrivere ----------------------------------------------------------------------------------
    dati = os.environ.get("SBK_DATA_ROOT")
    if not dati:
        raise RuntimeError("manca SBK_DATA_ROOT: lo strato non sa dove si può scrivere")
    permesse = [_vero(r) for r in [dati, *os.environ.get("JARVIS_SBK_SCRIVIBILI", "").split(os.pathsep)] if r]
    temporanea = os.environ.get("TEMP") or os.environ.get("TMP") or ""
    if not temporanea or not _sotto(_vero(temporanea), permesse):
        raise RuntimeError("TEMP deve stare nella cartella dati di SBK")
    # il dispositivo «nul» (subprocess.DEVNULL, os.devnull): non è un file, ci si può scrivere
    nulli = {_vero(os.devnull), os.path.normcase("\\\\.\\nul")}

    def _dentro(percorso) -> bool:
        if isinstance(percorso, int):
            return True  # un file già aperto: si è controllato quando lo si è aperto
        p = _vero(percorso)
        return p in nulli or _sotto(p, permesse)

    def _controlla(*percorsi) -> None:
        for p in percorsi:
            if p is not None and not _dentro(p):
                raise PermissionError(errno.EACCES, "Jarvis SBK: qui SBK non scrive, solo nella sua cartella dati", os.fsdecode(os.fspath(p)))

    apri = io.open

    def open_(file, mode="r", *args, **kwargs):
        if any(c in mode for c in "wax+"):
            _controlla(file)
        return apri(file, mode, *args, **kwargs)

    io.open = open_
    builtins.open = open_

    os_open = os.open
    SCRIVE = os.O_WRONLY | os.O_RDWR | os.O_CREAT | os.O_APPEND | os.O_TRUNC

    def os_open_(path, flags, *args, **kwargs):
        if flags & SCRIVE:
            _controlla(path)
        return os_open(path, flags, *args, **kwargs)

    os.open = os_open_

    sostituisci = os.replace

    def replace_(src, dst, *args, **kwargs):
        _controlla(src, dst)
        for tentativo in range(20):
            try:
                return sostituisci(src, dst, *args, **kwargs)
            except PermissionError as errore:
                # accesso negato o file in uso da un altro programma (un lettore, l'antivirus): si riprova per un attimo
                if getattr(errore, "winerror", None) not in (5, 32) or tentativo == 19:
                    raise
                time.sleep(0.05)

    def replace_nomi(*args, **kwargs):
        src = kwargs.pop("src", args[0] if args else None)
        dst = kwargs.pop("dst", args[1] if len(args) > 1 else None)
        return replace_(src, dst, *args[2:], **kwargs)

    os.replace = replace_nomi
    # 1. rinominare sopra un file che c'è già: come su Linux
    os.rename = replace_nomi

    def rinomina(self, target):
        replace_(self, target)
        return self.with_segments(target)

    pathlib.Path.rename = rinomina

    # quello che cambia, per ogni funzione: il percorso; i due file (link); il collegamento nuovo (symlink)
    for nome, posizioni, nomi in (
        ("remove", (0,), ("path",)), ("unlink", (0,), ("path",)), ("rmdir", (0,), ("path",)), ("mkdir", (0,), ("path",)),
        ("chmod", (0,), ("path",)), ("utime", (0,), ("path",)), ("truncate", (0,), ("path",)),
        ("link", (0, 1), ("src", "dst")), ("symlink", (1,), ("dst",)),
    ):
        originale = getattr(os, nome, None)
        if originale is None:
            continue

        def avvolta(*args, _originale=originale, _posizioni=posizioni, _nomi=nomi, **kwargs):
            _controlla(*[args[i] for i in _posizioni if i < len(args)], *[kwargs[n] for n in _nomi if n in kwargs])
            return _originale(*args, **kwargs)

        setattr(os, nome, avvolta)

    # ----- 4. altri programmi: solo lo stesso Python, con lo strato --------------------------------------------------
    def nessun_programma(*_args, **_kwargs):
        raise PermissionError(errno.EPERM, "Jarvis SBK: da qui non partono altri programmi")

    for nome in ("system", "popen", "startfile", "execv", "execve", "execl", "execle", "execlp", "execlpe", "execvp", "execvpe",
                 "spawnv", "spawnve", "spawnl", "spawnle"):
        if hasattr(os, nome):
            setattr(os, nome, nessun_programma)

    import subprocess

    questo_python = _vero(sys.executable)
    radice_dati = _vero(dati)

    def _figlio_ammesso(args, programma, ambiente, shell) -> None:
        if shell or isinstance(args, (str, bytes)):
            nessun_programma()
        elenco = [os.fsdecode(os.fspath(a)) for a in args]
        if not elenco or _vero(programma or elenco[0]) != questo_python:
            nessun_programma()
        for opzione in elenco[1:]:
            if not opzione.startswith("-") or opzione == "-c" or opzione == "-m":
                break
            if any(c in opzione[1:] for c in "ISE"):
                nessun_programma()
        if ambiente is not None:
            cartelle = [_vero(p) for p in str(ambiente.get("PYTHONPATH", "")).split(os.pathsep) if p]
            if ambiente.get("JARVIS_SBK_STRATO") != "1" or _vero(STRATO) not in cartelle or _vero(ambiente.get("SBK_DATA_ROOT", "")) != radice_dati:
                nessun_programma()

    Popen = subprocess.Popen

    class PopenConStrato(Popen):
        def __init__(self, args, *altri, **kwargs):
            _figlio_ammesso(args, kwargs.get("executable"), kwargs.get("env"), kwargs.get("shell", False))
            super().__init__(args, *altri, **kwargs)

    subprocess.Popen = PopenConStrato

    # ----- 3. copie e spostamenti: shutil (importato ora, così anche bz2 e lzma usano l'open di qui) -------------
    import shutil

    for nome in ("copyfile", "copy", "copy2", "copytree", "move"):
        originale = getattr(shutil, nome)

        def avvolta(src, dst, *args, _originale=originale, **kwargs):
            _controlla(dst)
            return _originale(src, dst, *args, **kwargs)

        setattr(shutil, nome, avvolta)
    try:
        import _winapi

        copia_di_windows = _winapi.CopyFile2

        def copia(src, dst, *args, **kwargs):
            _controlla(dst)
            return copia_di_windows(src, dst, *args, **kwargs)

        _winapi.CopyFile2 = copia
    except (ImportError, AttributeError):
        pass

    import tempfile

    tempfile.tempdir = temporanea

    # ----- 2. niente rete --------------------------------------------------------------------------------------------
    def senza_rete(*_args, **_kwargs):
        raise OSError(errno.ENETUNREACH, "Jarvis SBK: SBK gira senza rete")

    for nome in ("connect", "connect_ex", "sendto", "sendmsg"):
        setattr(socket.socket, nome, senza_rete)
    for nome in ("create_connection", "getaddrinfo", "gethostbyname", "gethostbyname_ex", "gethostbyaddr", "getnameinfo"):
        setattr(socket, nome, senza_rete)

    # ----- 1. fcntl con i blocchi di Windows --------------------------------------------------------------------------
    import msvcrt

    fcntl = types.ModuleType("fcntl")
    fcntl.LOCK_SH, fcntl.LOCK_EX, fcntl.LOCK_NB, fcntl.LOCK_UN = 1, 2, 4, 8
    fcntl.F_GETLK, fcntl.F_SETLK, fcntl.F_SETLKW = 5, 6, 7
    fcntl.F_RDLCK, fcntl.F_WRLCK, fcntl.F_UNLCK = 0, 1, 2
    occupato = {errno.EACCES, errno.EDEADLK, getattr(errno, "EDEADLOCK", errno.EDEADLK)}

    def flock(fd, operazione):
        """Un byte bloccato all'inizio del file. Su Windows non c'è il blocco condiviso: LOCK_SH vale come LOCK_EX."""
        fd = fd if isinstance(fd, int) else fd.fileno()
        dove = os.lseek(fd, 0, os.SEEK_CUR)
        try:
            os.lseek(fd, 0, os.SEEK_SET)
            if operazione & fcntl.LOCK_UN:
                try:
                    msvcrt.locking(fd, msvcrt.LK_UNLCK, 1)
                except OSError:
                    pass
                return None
            while True:
                try:
                    msvcrt.locking(fd, msvcrt.LK_NBLCK, 1)
                    return None
                except OSError as errore:
                    # solo «già preso» si aspetta; ogni altro errore (un file chiuso, un descrittore sbagliato) esce
                    if errore.errno not in occupato:
                        raise
                    if operazione & fcntl.LOCK_NB:
                        raise BlockingIOError(errno.EAGAIN, "Jarvis SBK: il blocco è già preso") from errore
                    time.sleep(0.05)
        finally:
            os.lseek(fd, dove, os.SEEK_SET)

    def lockf(fd, operazione, *_args):
        return flock(fd, operazione)

    def fcntl_(*_args, **_kwargs):
        raise OSError(errno.EINVAL, "Jarvis SBK: fcntl.fcntl non c'è su Windows")

    fcntl.flock, fcntl.lockf, fcntl.fcntl = flock, lockf, fcntl_
    sys.modules["fcntl"] = fcntl

    # ----- 1. os.kill: mai un segnale vero ----------------------------------------------------------------------------
    import ctypes

    kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel32.OpenProcess.restype = ctypes.c_void_p
    kernel32.OpenProcess.argtypes = (ctypes.c_uint32, ctypes.c_int, ctypes.c_uint32)
    kernel32.GetExitCodeProcess.argtypes = (ctypes.c_void_p, ctypes.POINTER(ctypes.c_uint32))
    kernel32.CloseHandle.argtypes = (ctypes.c_void_p,)

    def vivo(pid: int) -> bool:
        maniglia = kernel32.OpenProcess(0x1000, False, int(pid))  # PROCESS_QUERY_LIMITED_INFORMATION
        if not maniglia:
            return ctypes.get_last_error() == 5  # accesso negato: il processo c'è, ma è di un altro utente
        try:
            codice = ctypes.c_uint32()
            return bool(kernel32.GetExitCodeProcess(maniglia, ctypes.byref(codice))) and codice.value == 259  # STILL_ACTIVE
        finally:
            kernel32.CloseHandle(maniglia)

    def kill(pid, segnale):
        if segnale == 0:
            if not vivo(pid):
                raise ProcessLookupError(errno.ESRCH, "Jarvis SBK: quel processo non c'è")
            return None
        raise PermissionError(errno.EPERM, "Jarvis SBK: da qui non si manda nessun segnale")

    os.kill = kill
    ATTIVO = True


if os.environ.get("JARVIS_SBK_STRATO") == "1":
    try:
        if os.name != "nt":
            raise RuntimeError("lo strato di compatibilità è per Windows")
        _accendi()
    except Exception as motivo:  # noqa: BLE001 - qualunque cosa: senza lo strato non si gira
        sys.stderr.write(f"Jarvis SBK: lo strato di compatibilità non si è acceso ({motivo}). Mi fermo.\n")
        sys.stderr.flush()
        os._exit(70)
