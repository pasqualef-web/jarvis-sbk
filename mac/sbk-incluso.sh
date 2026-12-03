#!/bin/sh
# Prepara SBK da mettere dentro l'app per Mac, così chi installa non deve avere Python, Homebrew o Docker: nella
# cartella data (che non deve esserci o deve essere vuota) mette
#   python/         un Python 3.12 tutto suo (python-build-standalone di Astral), con dentro solo i pacchetti di
#                   mac/sbk-requisiti.txt (pandas, pyarrow, numpy, scipy, networkx…), e i .pyc già compilati
#   sbk/            il codice di SBK (BhblastedIT/sbk, licenza MIT) al commit fissato qui sotto: solo tools/ e i file
#                   che dicono cos'è (LICENSE, VERSION, README.md, pyproject.toml, uv.lock, sbk.config.example.json)
#   versioni.json   cosa c'è dentro: Python, rilascio di python-build-standalone, commit di SBK, pacchetti
#
#   sh mac/sbk-incluso.sh <cartella-uscita>
#
# Lo chiama mac/costruisci.sh con «<app>/Contents/Resources/sbk-incluso». Niente si scarica al primo avvio dell'app:
# tutto entra qui, quando si costruisce, con versioni e impronte SHA-256 fissate (Python in questo script, i pacchetti
# in mac/sbk-requisiti.txt, SBK con lo SHA intero del commit). Gli scaricamenti restano in mac/cache: la seconda volta
# non serve la rete. Da internet arrivano solo: l'archivio di Python dal rilascio fissato di python-build-standalone
# (da GitHub o, se GitHub non risponde, dallo specchio di Astral: l'impronta è la stessa), le wheel da PyPI e il
# codice di SBK da GitHub.
#
# Solo per i Mac con Apple Silicon, e solo da un Mac con Apple Silicon: il Python appena preso deve girare qui, per
# compilare i .pyc e per il controllo finale. Serve uv (installa i pacchetti con le impronte): se manca lo script si
# ferma e dice come averlo, non lo installa da solo.
#
# I .pyc si compilano con «unchecked-hash»: valgono anche se le date dei file cambiano (per esempio dopo l'installazione)
# e Python non ha bisogno di scriverne all'avvio. Nell'app Python gira con PYTHONDONTWRITEBYTECODE=1 e in un recinto che
# non lo lascia scrivere qui: una scrittura dentro l'app romperebbe il suo sigillo (la firma). Ogni programma e libreria
# (Mach-O) che c'è qui dentro deve avere una sua firma valida, almeno «ad hoc», o Apple Silicon non lo carica: la firma
# dell'app li sigilla come risorse ma non lo controlla, quindi lo controlla questo script, e firma ad hoc quelli che non
# l'hanno.
set -eu

# Python: python-build-standalone, rilascio e impronta fissati qui. L'impronta è quella pubblicata dal rilascio
# (SHA256SUMS) ed è la stessa che uv conosce per quell'archivio; per cambiare versione si cambiano tutte e tre, dopo
# averle controllate
PYTHON_VERSIONE='3.12.15'
PBS_RILASCIO='20261013'
PYTHON_IMPRONTA='9866e11cf2ae9caa1e671383786f248859a52dd8bfb702fb4c0dc2c65f1d36de'
# SBK: il commit, intero, sul ramo main di BhblastedIT/sbk (SBK 0.1.0)
SBK_COMMIT='123877e27ba83ab9a87fe85e682b024a0d47325e'
SBK_ORIGINE='https://github.com/BhblastedIT/sbk.git'
SBK_RAMO='main'
SBK_FILE='tools LICENSE VERSION README.md pyproject.toml uv.lock sbk.config.example.json'
# il macOS più vecchio su cui l'app parte: lo passa mac/costruisci.sh. Nessuna libreria qui dentro deve chiederne uno
# più nuovo (per questo numpy e scipy sono fissati alle wheel che partono da macOS 11 e 12)
MACOS_MINIMO=${MACOS_MINIMO:-13.5}
# l'indice dei pacchetti: solo PyPI
INDICE='https://pypi.org/simple'

ferma() {
  echo "$1" >&2
  exit 1
}

USO='Uso: sh mac/sbk-incluso.sh <cartella-uscita>'
DESTINAZIONE=''
for a in "$@"; do
  case "$a" in
    --intel|--x86_64|--x64) ferma "SBK incluso c'è solo per i Mac con Apple Silicon: per i Mac Intel l'app si costruisce senza (sh mac/costruisci.sh --intel)." ;;
    -*) echo "Opzione sconosciuta: $a. $USO" >&2; exit 2 ;;
    *) [ -z "$DESTINAZIONE" ] || { echo "Una cartella sola. $USO" >&2; exit 2; }; DESTINAZIONE=$a ;;
  esac
done
[ -n "$DESTINAZIONE" ] || { echo "$USO" >&2; exit 2; }

QUI=$(cd "$(dirname "$0")" && pwd)
CACHE="$QUI/cache"
REQUISITI="$QUI/sbk-requisiti.txt"
[ -f "$REQUISITI" ] || ferma "Non trovo $REQUISITI: dice quali pacchetti mettere, con le loro impronte."

for programma in curl tar shasum git codesign otool lipo sysctl; do
  command -v "$programma" >/dev/null 2>&1 || ferma "Non trovo $programma: servono gli Strumenti da riga di comando di Apple (xcode-select --install)."
done
command -v uv >/dev/null 2>&1 \
  || ferma 'Non trovo uv, che installa i pacchetti di SBK controllando le loro impronte. Installalo tu (per esempio «brew install uv», oppure come dice https://docs.astral.sh/uv/getting-started/installation/) e rilancia: lo script non lo installa da solo.'
# anche dentro Rosetta sysctl dice se il Mac è Apple Silicon (uname -m direbbe x86_64)
[ "$(sysctl -n hw.optional.arm64 2>/dev/null || true)" = 1 ] \
  || ferma 'Per preparare SBK incluso serve un Mac con Apple Silicon: il Python appena preso deve girare qui (compila i .pyc e fa il controllo finale).'

# la cartella di uscita: nuova o vuota. Lo script non cancella niente fuori da mac/cache
mkdir -p "$DESTINAZIONE"
USCITA=$(cd "$DESTINAZIONE" && pwd)
[ -z "$(ls -A "$USCITA")" ] || ferma "$USCITA non è vuota: dammi una cartella nuova (lo script non cancella niente)."
mkdir -p "$CACHE"

# 1. Python dal rilascio fissato, controllato con l'impronta fissata
ARCHIVIO="cpython-$PYTHON_VERSIONE+$PBS_RILASCIO-aarch64-apple-darwin-install_only_stripped.tar.gz"
NOME_URL="cpython-$PYTHON_VERSIONE%2B$PBS_RILASCIO-aarch64-apple-darwin-install_only_stripped.tar.gz"
if [ ! -f "$CACHE/$ARCHIVIO" ]; then
  for BASE in 'https://github.com/astral-sh/python-build-standalone/releases/download' \
              'https://releases.astral.sh/github/python-build-standalone/releases/download'; do
    # GitHub manda il file da un altro indirizzo: si seguono i rimandi, ma solo in https
    if curl --fail --silent --show-error --location --proto '=https' --proto-redir '=https' --tlsv1.2 \
         -o "$CACHE/$ARCHIVIO.scarico" "$BASE/$PBS_RILASCIO/$NOME_URL"; then
      mv "$CACHE/$ARCHIVIO.scarico" "$CACHE/$ARCHIVIO"
      break
    fi
    rm -f "$CACHE/$ARCHIVIO.scarico"
  done
  [ -f "$CACHE/$ARCHIVIO" ] || ferma "Non riesco a scaricare $ARCHIVIO, né da GitHub né dallo specchio di Astral: serve la rete."
fi
CALCOLATA=$(shasum -a 256 "$CACHE/$ARCHIVIO" | cut -d ' ' -f 1)
if [ "$CALCOLATA" != "$PYTHON_IMPRONTA" ]; then
  rm -f "$CACHE/$ARCHIVIO"
  ferma "L'impronta di $ARCHIVIO non è quella fissata nello script: non lo uso."
fi
tar -xzf "$CACHE/$ARCHIVIO" -C "$USCITA"
PY="$USCITA/python/bin/python3"
[ -x "$PY" ] || ferma "Nell'archivio di Python non c'è python/bin/python3."
[ "$(lipo -archs "$USCITA/python/bin/python$(echo "$PYTHON_VERSIONE" | cut -d . -f 1-2)")" = arm64 ] || ferma 'Python non è per arm64: non lo uso.'
[ "$("$PY" -I -c 'import platform; print(platform.python_version())')" = "$PYTHON_VERSIONE" ] \
  || ferma "Il Python preso non è il $PYTHON_VERSIONE."
echo "Python: $ARCHIVIO (impronta controllata)"

# 2. i pacchetti: solo quelli di mac/sbk-requisiti.txt, solo wheel già pronte, solo da PyPI, ciascuno con la sua
# impronta (senza impronta uv si rifiuta), senza dipendenze in più. Copiati, non collegati alla cache di uv: le firme
# ad hoc che servissero più sotto non devono toccare la cache. Le variabili di uv che aggiungerebbero altri indici
# non valgono qui
BIN_PRIMA=$(ls "$USCITA/python/bin")
env -u UV_EXTRA_INDEX_URL -u UV_INDEX -u UV_FIND_LINKS -u UV_INDEX_URL -u UV_DEFAULT_INDEX \
  UV_CACHE_DIR="$CACHE/uv" UV_PYTHON_DOWNLOADS=never \
  uv pip install --quiet --python "$PY" --no-config --no-deps --require-hashes --only-binary :all: \
    --index-url "$INDICE" --link-mode copy -r "$REQUISITI" \
  || ferma 'I pacchetti di SBK non si sono installati (vedi sopra).'
# i comandi che le wheel aggiungono in python/bin (f2py, numpy-config, dotenv) puntano alla cartella di costruzione e
# all'assistente non servono: via
for f in "$USCITA/python/bin/"*; do
  n=$(basename "$f")
  printf '%s\n' "$BIN_PRIMA" | grep -qxF "$n" || rm -f "$f"
done

# 3. il codice di SBK: dal clone in mac/cache/sbk.git (solo la storia di main), al commit fissato, intero
SBK_GIT="$CACHE/sbk.git"
# mai una domanda di password: il repository è pubblico
export GIT_TERMINAL_PROMPT=0
[ -d "$SBK_GIT" ] || git init --quiet --bare "$SBK_GIT"
if ! git -C "$SBK_GIT" cat-file -e "$SBK_COMMIT^{commit}" 2>/dev/null; then
  git -C "$SBK_GIT" -c transfer.fsckObjects=true fetch --quiet --no-tags "$SBK_ORIGINE" "+refs/heads/$SBK_RAMO:refs/heads/$SBK_RAMO" \
    || ferma "Non riesco a prendere SBK da $SBK_ORIGINE: serve la rete."
fi
TROVATO=$(git -C "$SBK_GIT" rev-parse --verify --quiet "$SBK_COMMIT^{commit}") || ferma "Il commit $SBK_COMMIT non c'è in $SBK_ORIGINE."
[ "$TROVATO" = "$SBK_COMMIT" ] || ferma "SBK: trovato $TROVATO al posto di $SBK_COMMIT."
git -C "$SBK_GIT" merge-base --is-ancestor "$SBK_COMMIT" "refs/heads/$SBK_RAMO" \
  || ferma "Il commit $SBK_COMMIT non è sul ramo $SBK_RAMO di $SBK_ORIGINE."
mkdir "$USCITA/sbk"
# shellcheck disable=SC2086
git -C "$SBK_GIT" archive --format=tar "$SBK_COMMIT" -- $SBK_FILE | tar -x -C "$USCITA/sbk"
for f in $SBK_FILE; do
  [ -e "$USCITA/sbk/$f" ] || ferma "Nel codice di SBK manca $f."
done
[ -f "$USCITA/sbk/tools/sbk_cli.py" ] || ferma 'Nel codice di SBK manca tools/sbk_cli.py.'
echo "SBK: commit $SBK_COMMIT ($(find "$USCITA/sbk" -type f | wc -l | tr -d ' ') file)"

# 4. i .pyc di tutto quello che Python carica (la sua libreria, i pacchetti, SBK), «unchecked-hash». Dalla cartella di
# uscita, con i percorsi relativi: nei .pyc non resta il percorso di chi costruisce
(cd "$USCITA" && "$PY" -I -m compileall -q -f -j 0 --invalidation-mode unchecked-hash "python/lib/python$(echo "$PYTHON_VERSIONE" | cut -d . -f 1-2)" sbk) \
  || ferma 'I .pyc non si sono compilati tutti (vedi sopra).'

# 5. cosa c'è dentro: i pacchetti installati devono essere proprio quelli di mac/sbk-requisiti.txt, alle loro versioni
# (più pip, che viene con Python), e lo si scrive in versioni.json
"$PY" -I - "$REQUISITI" "$USCITA/versioni.json" "$PYTHON_VERSIONE" "$PBS_RILASCIO" "$SBK_COMMIT" <<'FINE' || ferma 'I pacchetti installati non sono quelli di mac/sbk-requisiti.txt.'
import json, re, sys
from importlib import metadata

requisiti, uscita, python, pbs, sbk = sys.argv[1:]
nome = lambda n: re.sub(r'[-_.]+', '-', n).lower()
voluti = {}
for riga in open(requisiti, encoding='utf-8'):
    m = re.match(r'^([A-Za-z0-9][A-Za-z0-9._-]*)==([^\s\\]+)', riga)
    if m:
        voluti[m.group(1)] = m.group(2)
installati = {nome(d.metadata['Name']): d.version for d in metadata.distributions()}
installati.pop('pip', None)
attesi = {nome(n): v for n, v in voluti.items()}
if installati != attesi:
    print('installati:', installati, '\nattesi:', attesi, file=sys.stderr)
    sys.exit(1)
with open(uscita, 'w', encoding='utf-8') as f:
    json.dump({'python': python, 'pbs': pbs, 'sbk': sbk, 'pacchetti': voluti}, f, indent=2, ensure_ascii=False)
    f.write('\n')
FINE

# 6. ogni programma e libreria (Mach-O) qui dentro: per arm64, da un macOS non più nuovo di MACOS_MINIMO, firmato. Chi
# non ha una firma valida la prende ad hoc, prima che l'app sia sigillata
# (si riconoscono dai primi quattro byte, non dal nome)
TROVA_MACHO='
import os, sys
MAGIA = {b"\xcf\xfa\xed\xfe", b"\xce\xfa\xed\xfe", b"\xca\xfe\xba\xbe", b"\xca\xfe\xba\xbf"}
for radice, cartelle, file in os.walk(sys.argv[1]):
    cartelle.sort()
    for n in sorted(file):
        p = os.path.join(radice, n)
        if not os.path.islink(p) and os.path.isfile(p):
            with open(p, "rb") as f:
                if f.read(4) in MAGIA:
                    print(p)
'
ELENCO_MACHO=$("$PY" -I -c "$TROVA_MACHO" "$USCITA") || ferma 'Non riesco a cercare i programmi e le librerie di SBK incluso.'
QUANTI_MACHO=0
FIRMATI_ORA=0
while IFS= read -r f; do
  [ -n "$f" ] || continue
  QUANTI_MACHO=$((QUANTI_MACHO + 1))
  case " $(lipo -archs "$f" 2>/dev/null) " in
    *' arm64 '*) ;;
    *) ferma "$f non è per arm64." ;;
  esac
  MINIMO_F=$(otool -l "$f" | awk '/LC_BUILD_VERSION/ { c = 1 } c && $1 == "minos" { print $2; exit }')
  [ -n "$MINIMO_F" ] || ferma "Non so da quale macOS parte $f."
  awk -v a="$MINIMO_F" -v b="$MACOS_MINIMO" 'BEGIN { split(a, x, "."); split(b, y, "."); for (i = 1; i <= 3; i++) { if (x[i] + 0 > y[i] + 0) exit 1; if (x[i] + 0 < y[i] + 0) exit 0 } exit 0 }' \
    || ferma "$f chiede almeno macOS $MINIMO_F, ma l'app vale da macOS $MACOS_MINIMO."
  if ! codesign --verify --strict "$f" 2>/dev/null; then
    codesign --force --sign - "$f" 2>/dev/null && codesign --verify --strict "$f" 2>/dev/null || ferma "Non riesco a firmare ad hoc $f."
    FIRMATI_ORA=$((FIRMATI_ORA + 1))
  fi
done <<FINE
$ELENCO_MACHO
FINE
[ "$QUANTI_MACHO" -gt 0 ] || ferma 'Non trovo nemmeno un programma in SBK incluso: qualcosa non torna.'
echo "Programmi e librerie: $QUANTI_MACHO, tutti arm64, da macOS $MACOS_MINIMO o prima, firmati ($FIRMATI_ORA firmati ad hoc qui)"

# 7. il controllo finale, in un ambiente pulito: i pacchetti si caricano, SBK risponde, e Python non scrive niente
# nella cartella (vuol dire che i .pyc ci sono tutti e valgono)
CASA=$(mktemp -d "$CACHE/casa-prova.XXXXXX")
trap 'rm -rf "$CASA"' EXIT
touch "$CASA/segno"
env -i HOME="$CASA" PATH=/usr/bin:/bin "$PY" -I -c 'import pandas, pyarrow, pyarrow.parquet, numpy, rapidfuzz, jellyfish, dotenv, networkx, scipy' \
  || ferma 'Controllo finale: i pacchetti di SBK non si caricano.'
env -i HOME="$CASA" PATH=/usr/bin:/bin "$PY" "$USCITA/sbk/tools/sbk_cli.py" --help >/dev/null \
  || ferma 'Controllo finale: «sbk_cli.py --help» non risponde.'
SCRITTI=$(find "$USCITA" -newer "$CASA/segno" -print | head -n 5)
[ -z "$SCRITTI" ] || ferma "Controllo finale: Python ha scritto nella cartella (mancano dei .pyc?):
$SCRITTI"

MB=$(du -sk "$USCITA" | awk '{ printf "%.0f", $1 / 1024 }')
echo "SBK incluso: $USCITA ($MB MB), Python $PYTHON_VERSIONE, SBK ${SBK_COMMIT%"${SBK_COMMIT#???????}"}"
