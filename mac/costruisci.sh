#!/bin/sh
# Costruisce l'installabile per Mac dell'assistente: mac/build/Assistente-AI-<versione>.dmg, con accanto la sua
# impronta SHA-256 (….dmg.sha256), da controllare prima di installare. Nel .dmg ci sono il pacchetto «Installa
# Assistente AI.pkg» (doppio clic: installa e apre l'assistente) e «Leggimi.txt». Dentro il pacchetto c'è un'app vera,
# «Assistente AI.app»: l'avviatore con la sua finestra (mac/Avviatore.swift), Node (preso dal sito ufficiale) e il kit.
# Accanto al .dmg resta anche il .pkg da solo, con la sua impronta (per installarlo da riga di comando).
#   sh mac/costruisci.sh            per i Mac con Apple Silicon (M1, M2, M3, M4…)
#   sh mac/costruisci.sh --intel    per i Mac con processore Intel (mac/build/Assistente-AI-<versione>-Intel.dmg)
#   sh mac/costruisci.sh --prova    la variante di prova (vedi sotto)
# Servono gli Strumenti da riga di comando di Apple (gratuiti: `xcode-select --install`) e, la prima volta, la rete per
# scaricare Node dal sito ufficiale (poi resta in mac/cache). Tutto il resto c'è già in macOS (pkgbuild, productbuild,
# codesign, shasum). Nessuna firma a pagamento: l'app ha la firma «ad hoc» che Apple Silicon vuole per partire, il
# pacchetto non è firmato (README, «L'installabile per Mac»).
#
# Si costruisce solo da un commit: se nel progetto ci sono modifiche non committate o file nuovi lo script si ferma, e
# il kit esce da `git archive HEAD`. Nel kit vanno solo i file che l'installato usa (windows/kit.json, lo stesso elenco
# dell'installabile per Windows): niente prove, niente configurazioni di esempio, niente appunti o chiavi lasciati nella
# cartella. Node ha versione e impronta SHA-256 fissate qui sotto; in più deve essere firmato dalla Node.js Foundation
# (Developer ID, squadra HX7739G8FX) e quella firma resta com'è dentro l'app.
#
# Con --prova costruisce la variante di prova (mac/build-prova/Assistente-AI-Prova-<versione>.dmg): stesso codice, ma
# nome, cartella dei dati, porta (4986) e identificativo diversi. Serve a provare davvero l'installabile su un Mac dove
# l'assistente è già installato, senza toccarlo.
set -eu

VERSIONE='0.4.0'
# Node: versione e impronte degli archivi ufficiali per Mac, fissate qui (sono quelle che nodejs.org pubblica per
# quella versione, in SHASUMS256.txt; per cambiare versione si cambiano tutte, dopo averle controllate)
NODE_VERSIONE='v26.14.0'
NODE_IMPRONTA_ARM64='1c65aaa7d4f1a86e3448f09c536ea45f6e23e2ef472390eee080e9a8deb9a1fe'
NODE_IMPRONTA_X64='beb83702da2b17cef03a9b714ece776ccdc4cc424c21d6403e4f5d12d9a74ce8'
NODE_SQUADRA='HX7739G8FX'
# il macOS più vecchio su cui l'assistente parte: quello che chiede il Node fissato qui sopra (la v26 vuole il 13.5).
# Vale per il pacchetto (che rifiuta di installarsi sotto), per l'app e per il Leggimi; lo script controlla che il Node
# preso non chieda di più
MACOS_MINIMO='13.5'

PROVA=0
INTEL=0
for a in "$@"; do
  case "$a" in
    --prova) PROVA=1 ;;
    --intel) INTEL=1 ;;
    *) echo "Opzione sconosciuta: $a. Uso: sh mac/costruisci.sh [--intel] [--prova]" >&2; exit 2 ;;
  esac
done

ferma() {
  echo "$1" >&2
  exit 1
}

QUI=$(cd "$(dirname "$0")" && pwd)
RADICE=$(dirname "$QUI")
CACHE="$QUI/cache"
if [ "$PROVA" = 1 ]; then
  NOME='Assistente AI Prova'; ID='local.assistente-ai.prova'; BUILD="$QUI/build-prova"; USCITA="Assistente-AI-Prova-$VERSIONE"
else
  NOME='Assistente AI'; ID='local.assistente-ai'; BUILD="$QUI/build"; USCITA="Assistente-AI-$VERSIONE"
fi
if [ "$INTEL" = 1 ]; then
  ARCH='x64'; ARCH_APPLE='x86_64'; NODE_IMPRONTA="$NODE_IMPRONTA_X64"; USCITA="$USCITA-Intel"; PROCESSORE='processore Intel'
else
  ARCH='arm64'; ARCH_APPLE='arm64'; NODE_IMPRONTA="$NODE_IMPRONTA_ARM64"; PROCESSORE='Apple Silicon (M1, M2, M3, M4 e successivi)'
fi

for programma in git curl tar shasum codesign pkgbuild productbuild hdiutil lipo otool xcrun; do
  command -v "$programma" >/dev/null 2>&1 || ferma "Non trovo $programma: servono gli Strumenti da riga di comando di Apple (xcode-select --install)."
done
xcrun --sdk macosx --find swiftc >/dev/null 2>&1 || ferma 'Non trovo il compilatore Swift: installa gli Strumenti da riga di comando di Apple (xcode-select --install).'

# 0. solo da un commit: niente modifiche non committate, niente file nuovi (anche quelli che git non ignora)
SPORCO=$(git -C "$RADICE" -c core.quotepath=off status --porcelain --untracked-files=all) || ferma 'git non dice lo stato del progetto'
if [ -n "$SPORCO" ]; then
  printf 'Nel progetto ci sono modifiche non committate o file nuovi: la costruzione parte solo da un commit.\n%s\n' "$SPORCO" >&2
  exit 1
fi
COMMIT=$(git -C "$RADICE" rev-parse --short HEAD)

# la cartella build è solo di questo script: si rifà da capo ogni volta. L'app che si prepara qui dentro (anche quella
# di prova) non deve comparire in Spotlight cercando «Assistente AI», dove si aprirebbe al posto di quella installata:
# sta in una cartella che finisce per .noindex, che Spotlight salta sempre (un file .metadata_never_index in una
# cartella qualsiasi invece non basta: provato su macOS 27)
rm -rf "$BUILD"
RADICE_APP="$BUILD/radice.noindex"
APP="$RADICE_APP/$NOME.app"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Helpers" "$APP/Contents/Resources/kit" "$CACHE"

# 1. Node dal sito ufficiale, nella versione fissata, controllato con l'impronta fissata e con la firma
ARCHIVIO="node-$NODE_VERSIONE-darwin-$ARCH.tar.gz"
if [ ! -f "$CACHE/$ARCHIVIO" ]; then
  curl --fail --silent --show-error --proto '=https' --tlsv1.2 -o "$CACHE/$ARCHIVIO.scarico" "https://nodejs.org/dist/$NODE_VERSIONE/$ARCHIVIO"
  mv "$CACHE/$ARCHIVIO.scarico" "$CACHE/$ARCHIVIO"
fi
CALCOLATA=$(shasum -a 256 "$CACHE/$ARCHIVIO" | cut -d ' ' -f 1)
if [ "$CALCOLATA" != "$NODE_IMPRONTA" ]; then
  rm -f "$CACHE/$ARCHIVIO"
  ferma "L'impronta di $ARCHIVIO non è quella fissata nello script: non lo uso."
fi
DENTRO="node-$NODE_VERSIONE-darwin-$ARCH"
tar -xzf "$CACHE/$ARCHIVIO" -C "$BUILD" "$DENTRO/bin/node" "$DENTRO/LICENSE"
NODE="$APP/Contents/Helpers/node"
mv "$BUILD/$DENTRO/bin/node" "$NODE"
mv "$BUILD/$DENTRO/LICENSE" "$APP/Contents/Resources/Node-LICENSE.txt"
rm -rf "$BUILD/$DENTRO"
[ "$(lipo -archs "$NODE")" = "$ARCH_APPLE" ] || ferma "node non è per $ARCH_APPLE: non lo uso."
# firmato con un certificato Developer ID di Apple dato alla squadra della Node.js Foundation, e intatto
codesign --verify --strict -R="anchor apple generic and certificate leaf[subject.OU] = \"$NODE_SQUADRA\"" "$NODE" 2>/dev/null \
  || ferma "node non è firmato dalla Node.js Foundation: non lo uso."
# il macOS più vecchio che chiede node non deve essere più nuovo di quello dichiarato dal pacchetto
MINIMO_NODE=$(otool -l "$NODE" | awk '/LC_BUILD_VERSION/ { c = 1 } c && $1 == "minos" { print $2; exit }')
[ -n "$MINIMO_NODE" ] || ferma "non so da quale macOS parte node"
awk -v a="$MINIMO_NODE" -v b="$MACOS_MINIMO" 'BEGIN { split(a, x, "."); split(b, y, "."); for (i = 1; i <= 3; i++) { if (x[i] + 0 > y[i] + 0) exit 1; if (x[i] + 0 < y[i] + 0) exit 0 } exit 0 }' \
  || ferma "node chiede almeno macOS $MINIMO_NODE, ma il pacchetto dice $MACOS_MINIMO: alza MACOS_MINIMO in questo script."
echo "Node: $ARCHIVIO (impronta e firma controllate, da macOS $MINIMO_NODE)"

# il Node appena preso disegna le icone e legge l'elenco del kit, se gira su questo Mac (un Mac con Apple Silicon che
# costruisce per Intel senza Rosetta non lo fa girare): se no, quello del sistema
ESEGUI_NODE="$NODE"
"$ESEGUI_NODE" -e '' >/dev/null 2>&1 || ESEGUI_NODE=$(command -v node) || ferma 'Serve Node per finire la costruzione: questo Mac non fa girare quello appena preso.'

# 2. il kit: da `git archive HEAD`, solo i file che l'installato usa (windows/kit.json, lo stesso di Windows)
KIT="$APP/Contents/Resources/kit"
ELENCO=$(git -C "$RADICE" show HEAD:windows/kit.json | "$ESEGUI_NODE" -e 'let t = ""; process.stdin.on("data", (d) => { t += d; }).on("end", () => console.log(JSON.parse(t).dentro.join("\n")));') \
  || ferma 'windows/kit.json non dice cosa mettere nel kit'
[ -n "$ELENCO" ] || ferma 'windows/kit.json non dice cosa mettere nel kit'
# shellcheck disable=SC2086
(cd "$RADICE" && git archive --format=tar HEAD -- $ELENCO) | tar -x -C "$KIT"
QUANTI=$(find "$KIT" -type f | wc -l | tr -d ' ')
echo "Kit: $QUANTI file, dal commit $COMMIT"

# 3. le icone: quella dell'app (.icns) e quella di base della cartella dell'assistente (.ico, la riscrive il pannello)
"$ESEGUI_NODE" "$RADICE/windows/icona.mjs" "$APP/Contents/Resources/assistente.ico" >/dev/null
MODULO="$QUI/icona.mjs" FILE_ICNS="$APP/Contents/Resources/AppIcon.icns" "$ESEGUI_NODE" --input-type=module -e '
  const { pathToFileURL } = await import("node:url");
  const { icns } = await import(pathToFileURL(process.env.MODULO).href);
  (await import("node:fs")).writeFileSync(process.env.FILE_ICNS, icns());'

# 4. l'avviatore, per l'architettura scelta e dallo stesso macOS di Node in su
if [ "$PROVA" = 1 ]; then
  xcrun --sdk macosx swiftc -O -target "$ARCH_APPLE-apple-macos$MACOS_MINIMO" -D PROVA -o "$APP/Contents/MacOS/AssistenteAI" "$QUI/Avviatore.swift"
else
  xcrun --sdk macosx swiftc -O -target "$ARCH_APPLE-apple-macos$MACOS_MINIMO" -o "$APP/Contents/MacOS/AssistenteAI" "$QUI/Avviatore.swift"
fi

# 5. l'Info.plist: nome, identificativo, versione e commit (l'avviatore li legge per sapere se il kit copiato è il suo)
# e le frasi che il Mac mostra quando chiede un permesso: le cartelle scelte come fonte, il microfono e il
# riconoscimento vocale (la voce nella chat; senza le due frasi il programma si chiuderebbe alla prima richiesta)
cat > "$APP/Contents/Info.plist" <<FINE
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleDevelopmentRegion</key><string>it</string>
  <key>CFBundleName</key><string>$NOME</string>
  <key>CFBundleDisplayName</key><string>$NOME</string>
  <key>CFBundleIdentifier</key><string>$ID</string>
  <key>CFBundleExecutable</key><string>AssistenteAI</string>
  <key>CFBundleIconFile</key><string>AppIcon</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>$VERSIONE</string>
  <key>CFBundleVersion</key><string>$VERSIONE</string>
  <key>AssistenteCommit</key><string>$COMMIT</string>
  <key>LSMinimumSystemVersion</key><string>$MACOS_MINIMO</string>
  <key>LSApplicationCategoryType</key><string>public.app-category.productivity</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>NSSupportsAutomaticTermination</key><false/>
  <key>NSSupportsSuddenTermination</key><false/>
  <key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict>
  <key>NSDesktopFolderUsageDescription</key><string>Per leggere una cartella che hai scelto come fonte (per esempio gli appunti delle riunioni).</string>
  <key>NSDocumentsFolderUsageDescription</key><string>Per leggere una cartella che hai scelto come fonte (per esempio gli appunti delle riunioni).</string>
  <key>NSDownloadsFolderUsageDescription</key><string>Per leggere una cartella che hai scelto come fonte (per esempio gli appunti delle riunioni).</string>
  <key>NSMicrophoneUsageDescription</key><string>Per sentire quello che dici quando premi il microfono nella chat, e scriverlo nel campo come testo. L'audio non si registra e non si salva.</string>
  <key>NSSpeechRecognitionUsageDescription</key><string>Per trasformare in testo quello che dici quando premi il microfono nella chat. Se il Mac può, lo fa sul computer; se no passa dal servizio di dettatura di Apple.</string>
</dict>
</plist>
FINE
plutil -lint "$APP/Contents/Info.plist" >/dev/null || ferma 'Info.plist non valido'

# 6. permessi semplici (leggibili da tutti, scrivibili solo da chi installa) e la firma «ad hoc» dell'app. Senza --deep:
# node resta firmato dalla Node.js Foundation, e si controlla che lo sia ancora
chmod -R u+rwX,go+rX,go-w "$APP"
codesign --force --sign - --identifier "$ID" "$APP" 2>/dev/null || ferma 'firma ad hoc non riuscita'
codesign --verify --deep --strict "$APP" 2>/dev/null || ferma "la firma dell'app non torna"
codesign --verify --strict -R="anchor apple generic and certificate leaf[subject.OU] = \"$NODE_SQUADRA\"" "$NODE" 2>/dev/null \
  || ferma "dentro l'app node non è più quello firmato dalla Node.js Foundation"

# 7. l'installabile: un .pkg solo per la persona che installa (~/Applications), con gli script prima e dopo
SCRIPT="$BUILD/script"
RISORSE="$BUILD/risorse"
mkdir -p "$SCRIPT" "$RISORSE"
riempi() {
  sed -e "s|@NOME@|$NOME|g" -e "s|@ID@|$ID|g" -e "s|@VERSIONE@|$VERSIONE|g" -e "s|@ARCHITETTURA@|$ARCH_APPLE|g" \
    -e "s|@PROCESSORE@|$PROCESSORE|g" -e "s|@MACOS@|$MACOS_MINIMO|g" "$1" > "$2"
}
riempi "$QUI/pacchetto/preinstall" "$SCRIPT/preinstall"
riempi "$QUI/pacchetto/postinstall" "$SCRIPT/postinstall"
chmod 755 "$SCRIPT/preinstall" "$SCRIPT/postinstall"
riempi "$QUI/pacchetto/benvenuto.html" "$RISORSE/benvenuto.html"
riempi "$QUI/pacchetto/fine.html" "$RISORSE/fine.html"
riempi "$QUI/pacchetto/distribuzione.xml" "$BUILD/distribuzione.xml"
# l'app va sempre nella stessa cartella: mai «trasferita» dove l'Installer ne trova un'altra con lo stesso
# identificativo (per esempio una copia rimasta in una cartella di costruzione)
cat > "$BUILD/componenti.plist" <<FINE
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<array>
  <dict>
    <key>RootRelativeBundlePath</key><string>$NOME.app</string>
    <key>BundleIsRelocatable</key><false/>
    <key>BundleIsVersionChecked</key><false/>
    <key>BundleHasStrictIdentifier</key><true/>
    <key>BundleOverwriteAction</key><string>upgrade</string>
  </dict>
</array>
</plist>
FINE
pkgbuild --quiet --root "$RADICE_APP" --component-plist "$BUILD/componenti.plist" --scripts "$SCRIPT" \
  --identifier "$ID" --version "$VERSIONE" --install-location /Applications "$BUILD/programma.pkg"
productbuild --quiet --distribution "$BUILD/distribuzione.xml" --resources "$RISORSE" --package-path "$BUILD" "$BUILD/$USCITA.pkg"
rm -f "$BUILD/programma.pkg"

# 8. il .dmg da consegnare: il pacchetto con un nome che dice cosa fa, e il Leggimi. Compresso, in sola lettura
DISCO="$BUILD/disco"
mkdir -p "$DISCO"
cp "$BUILD/$USCITA.pkg" "$DISCO/Installa $NOME.pkg"
riempi "$QUI/pacchetto/Leggimi.txt" "$DISCO/Leggimi.txt"
hdiutil create -quiet -volname "$NOME $VERSIONE" -srcfolder "$DISCO" -fs HFS+ -format UDZO -ov "$BUILD/$USCITA.dmg" \
  || ferma 'il .dmg non si è creato'
hdiutil verify -quiet "$BUILD/$USCITA.dmg" || ferma 'il .dmg non torna'
rm -rf "$DISCO"

# 9. le impronte, in un file accanto a ciascuno: chi li riceve le confronta prima di installare (README)
for FILE in "$USCITA.dmg" "$USCITA.pkg"; do
  printf '%s  %s\n' "$(shasum -a 256 "$BUILD/$FILE" | cut -d ' ' -f 1)" "$FILE" > "$BUILD/$FILE.sha256"
done
MB=$(du -k "$BUILD/$USCITA.dmg" | awk '{ printf "%.1f", $1 / 1024 }')
echo "Fatto: $BUILD/$USCITA.dmg ($MB MB), dal commit $COMMIT"
echo "SHA-256: $(cut -d ' ' -f 1 "$BUILD/$USCITA.dmg.sha256")"
