# Costruisce l'installabile per Windows dell'assistente: windows\build\Assistente-AI-Setup-<versione>.exe
#   powershell -ExecutionPolicy Bypass -File windows\costruisci.ps1
# Servono Inno Setup 6 (gratuito, dal suo sito ufficiale) e, la prima volta, la connessione per scaricare Node dal sito
# ufficiale (poi resta in windows\cache). L'avviatore si compila con il compilatore C# che c'è in ogni Windows.
# Nel kit dell'installabile vanno i file del progetto che git conosce (più quelli nuovi non ignorati), senza le prove e
# senza questa cartella: niente configurazioni personali, niente dati.
# La finestra dell'assistente usa WebView2: le sue librerie ufficiali Microsoft si scaricano da nuget.org, nella versione
# e con l'impronta scritte qui sotto, e si usano solo se sono firmate da Microsoft.
#
# Con -Prova costruisce la variante di prova (windows\build-prova\Assistente-AI-Prova-Setup-<versione>.exe): stesso
# codice, ma nome, cartella dei dati, porta (4986) e registrazione fra i programmi diversi. Serve a provare davvero
# l'installabile su un PC dove l'assistente è già installato, senza toccarlo.
param([string]$Versione = '0.1.1', [string]$Node = 'latest-v26.x', [switch]$Prova)
$ErrorActionPreference = 'Stop'
$qui = $PSScriptRoot
$radice = Split-Path $qui -Parent
$nomeBuild = if ($Prova) { 'build-prova' } else { 'build' }
$build = Join-Path $qui $nomeBuild
$cache = Join-Path $qui 'cache'
$app = Join-Path $build 'app'

# WebView2: versione e impronta del pacchetto ufficiale fissate qui
$WebView2 = '1.0.4370.26'
$WebView2Impronta = '1c0dacac84b70109b3fd42f90c53a0ba942abc3a87590d7a4e0ccd86e4a06cf4'

function Trova([string]$nome, [string[]]$candidati) {
    foreach ($c in $candidati) { if ($c -and (Test-Path $c)) { return $c } }
    $comando = Get-Command $nome -ErrorAction SilentlyContinue
    if ($comando) { return $comando.Source }
    throw "Non trovo ${nome}: installalo dal suo sito ufficiale (vedi README, «L'installabile per Windows»)."
}
Add-Type -AssemblyName System.IO.Compression.FileSystem
# Da uno zip si prendono solo i file che servono (percorso nello zip → file di arrivo), senza scompattare tutto: così
# non si superano i 260 caratteri dei percorsi di Windows anche se il progetto sta in una cartella profonda.
function Estrai([string]$zip, [hashtable]$voci) {
    $archivio = [IO.Compression.ZipFile]::OpenRead($zip)
    try {
        foreach ($nome in $voci.Keys) {
            $voce = $archivio.Entries | Where-Object { $_.FullName -eq $nome } | Select-Object -First 1
            if (-not $voce) { throw "Nello zip $(Split-Path $zip -Leaf) manca $nome." }
            New-Item -ItemType Directory -Force (Split-Path $voci[$nome] -Parent) | Out-Null
            [IO.Compression.ZipFileExtensions]::ExtractToFile($voce, $voci[$nome], $true)
        }
    } finally {
        $archivio.Dispose()
    }
}

$iscc = Trova 'ISCC' @("$env:LOCALAPPDATA\Programs\Inno Setup 6\ISCC.exe", "${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe", "$env:ProgramFiles\Inno Setup 6\ISCC.exe")
$csc = Trova 'csc' @("$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe", "$env:WINDIR\Microsoft.NET\Framework\v4.0.30319\csc.exe")

# la cartella build è solo di questo script: si rifà da capo ogni volta
if (Test-Path $build) { Remove-Item -Recurse -Force $build }
New-Item -ItemType Directory -Force $app, $cache | Out-Null

# 1. Node dal sito ufficiale, controllato con l'impronta SHA-256 che il sito pubblica
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$base = "https://nodejs.org/dist/$Node"
$somme = (Invoke-WebRequest -UseBasicParsing "$base/SHASUMS256.txt").Content
if ($somme -is [byte[]]) { $somme = [Text.Encoding]::ASCII.GetString($somme) }
$riga = ($somme -split "`n") | Where-Object { $_ -match '\s(node-v[\d.]+-win-x64\.zip)\s*$' } | Select-Object -First 1
if (-not $riga) { throw "Nel sito di Node non trovo lo zip per Windows a 64 bit ($base)." }
$impronta, $zip = ($riga.Trim() -split '\s+')
$fileZip = Join-Path $cache $zip
if (-not (Test-Path $fileZip)) { Invoke-WebRequest -UseBasicParsing "$base/$zip" -OutFile $fileZip }
$calcolata = (Get-FileHash $fileZip -Algorithm SHA256).Hash.ToLowerInvariant()
if ($calcolata -ne $impronta.ToLowerInvariant()) {
    Remove-Item $fileZip
    throw "L'impronta di $zip non è quella pubblicata dal sito di Node: non lo uso."
}
$dentroZip = [IO.Path]::GetFileNameWithoutExtension($zip)
Estrai $fileZip @{ "$dentroZip/node.exe" = (Join-Path $app 'node\node.exe'); "$dentroZip/LICENSE" = (Join-Path $app 'node\LICENSE.txt') }
Write-Host "Node: $zip (impronta controllata)"

# 1b. WebView2, per la finestra: il pacchetto ufficiale da nuget.org, con l'impronta fissata sopra; dentro, le tre
# librerie che servono, ognuna firmata da Microsoft
$pacchetto = Join-Path $cache "microsoft.web.webview2.$WebView2.nupkg"
if (-not (Test-Path $pacchetto)) {
    Invoke-WebRequest -UseBasicParsing "https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/$WebView2/microsoft.web.webview2.$WebView2.nupkg" -OutFile $pacchetto
}
if ((Get-FileHash $pacchetto -Algorithm SHA256).Hash.ToLowerInvariant() -ne $WebView2Impronta) {
    Remove-Item $pacchetto
    throw "L'impronta del pacchetto WebView2 $WebView2 non è quella attesa: non lo uso."
}
$librerie = @('lib/net462/Microsoft.Web.WebView2.Core.dll', 'lib/net462/Microsoft.Web.WebView2.WinForms.dll', 'runtimes/win-x64/native/WebView2Loader.dll')
$voci = @{ 'LICENSE.txt' = (Join-Path $app 'WebView2-LICENSE.txt') }
foreach ($l in $librerie) { $voci[$l] = Join-Path $app (Split-Path $l -Leaf) }
Estrai $pacchetto $voci
foreach ($l in $librerie) {
    $firma = Get-AuthenticodeSignature (Join-Path $app (Split-Path $l -Leaf))
    if ($firma.Status -ne 'Valid' -or $firma.SignerCertificate.Subject -notmatch '^CN=Microsoft Corporation,') { throw "$l non è firmata da Microsoft: non la uso." }
}
Write-Host "WebView2: $WebView2 (impronta e firme controllate)"

# 2. il kit
$kit = Join-Path $app 'kit'
$elenco = & git -C $radice -c core.quotepath=off ls-files -co --exclude-standard
if ($LASTEXITCODE -ne 0) { throw 'git non elenca i file del progetto' }
$copiati = 0
foreach ($f in $elenco) {
    if ($f -match '^(prove|windows)/') { continue }
    $da = Join-Path $radice $f
    if (-not (Test-Path -LiteralPath $da -PathType Leaf)) { continue }
    $a = Join-Path $kit $f
    New-Item -ItemType Directory -Force (Split-Path $a -Parent) | Out-Null
    Copy-Item -LiteralPath $da $a
    $copiati++
}
Write-Host "Kit: $copiati file"

# 3. l'icona di base e l'avviatore
$nodeExe = Join-Path $app 'node\node.exe'
& $nodeExe (Join-Path $qui 'icona.mjs') (Join-Path $build 'assistente.ico')
if ($LASTEXITCODE -ne 0) { throw 'icona non disegnata' }
Copy-Item (Join-Path $build 'assistente.ico') (Join-Path $app 'assistente.ico')
$simboli = if ($Prova) { @('/define:PROVA') } else { @() }
& $csc /nologo /target:winexe /platform:x64 /optimize+ @simboli /reference:System.Security.dll /reference:System.Windows.Forms.dll /reference:System.Drawing.dll "/reference:$(Join-Path $app 'Microsoft.Web.WebView2.Core.dll')" "/reference:$(Join-Path $app 'Microsoft.Web.WebView2.WinForms.dll')" "/out:$(Join-Path $app 'AssistenteAI.exe')" "/win32icon:$(Join-Path $build 'assistente.ico')" (Join-Path $qui 'Avviatore.cs') (Join-Path $qui 'Finestra.cs')
if ($LASTEXITCODE -ne 0) { throw 'avviatore non compilato' }

# 4. l'installabile
$nomeSetup = if ($Prova) { "Assistente-AI-Prova-Setup-$Versione" } else { "Assistente-AI-Setup-$Versione" }
$variante = if ($Prova) { @('/DAppName=Assistente AI Prova', '/DAppGuid=9C3D5E1A-7B2F-4A60-8E4D-2F1B6C9A0D37', "/DCartella=$nomeBuild", "/DUscita=$nomeSetup") } else { @() }
Push-Location $qui
try {
    & $iscc /Q "/DAppVersion=$Versione" @variante installabile.iss
    if ($LASTEXITCODE -ne 0) { throw 'installabile non riuscito' }
} finally {
    Pop-Location
}
$uscita = Join-Path $build "$nomeSetup.exe"
$mb = [math]::Round((Get-Item $uscita).Length / 1MB, 1)
Write-Host "Fatto: $uscita ($mb MB)"
