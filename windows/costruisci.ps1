# Costruisce l'installabile per Windows dell'assistente: windows\build\Assistente-AI-Setup-<versione>.exe, con accanto
# la sua impronta SHA-256 (Assistente-AI-Setup-<versione>.exe.sha256), da controllare prima di installare.
#   powershell -ExecutionPolicy Bypass -File windows\costruisci.ps1
# Servono Inno Setup 6 (gratuito, dal suo sito ufficiale) e, la prima volta, la connessione per scaricare Node e
# WebView2 dai siti ufficiali (poi restano in windows\cache). L'avviatore si compila con il compilatore C# che c'è in
# ogni Windows.
#
# Si costruisce solo da un commit: se nel worktree ci sono modifiche non committate o file nuovi lo script si ferma, e
# il kit esce da `git archive HEAD`. Nel kit vanno solo i file che l'installato usa (windows\kit.json): niente prove,
# niente configurazioni di esempio, niente cervello, niente appunti o chiavi lasciati nella cartella.
# Node e WebView2 hanno versione e impronta SHA-256 fissate qui sotto; in più node.exe deve essere firmato dalla
# OpenJS Foundation e le librerie di WebView2 da Microsoft.
#
# Con -Prova costruisce la variante di prova (windows\build-prova\Assistente-AI-Prova-Setup-<versione>.exe): stesso
# codice, ma nome, cartella dei dati, porta (4986) e registrazione fra i programmi diversi. Serve a provare davvero
# l'installabile su un PC dove l'assistente è già installato, senza toccarlo.
param([string]$Versione = '0.1.10', [switch]$Prova)
$ErrorActionPreference = 'Stop'
$qui = $PSScriptRoot
$radice = Split-Path $qui -Parent
$nomeBuild = if ($Prova) { 'build-prova' } else { 'build' }
$build = Join-Path $qui $nomeBuild
$cache = Join-Path $qui 'cache'
$app = Join-Path $build 'app'

# Node: versione e impronta dello zip ufficiale per Windows a 64 bit, fissate qui (l'impronta è quella che nodejs.org
# pubblica per quella versione; per cambiare versione si cambiano tutte e due, dopo averle controllate)
$NodeVersione = 'v26.14.0'
$NodeImpronta = '3a86e25cddbf8d669289f91130c59ba6b0d4a0f4726a5a1d85f26ea50806920c'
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
function Firmato([string]$file, [string]$chi) {
    $firma = Get-AuthenticodeSignature $file
    if ($firma.Status -ne 'Valid' -or $firma.SignerCertificate.Subject -notmatch "^CN=$chi,") { throw "$(Split-Path $file -Leaf) non è firmato da ${chi}: non lo uso." }
}

$iscc = Trova 'ISCC' @("$env:LOCALAPPDATA\Programs\Inno Setup 6\ISCC.exe", "${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe", "$env:ProgramFiles\Inno Setup 6\ISCC.exe")
$csc = Trova 'csc' @("$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe", "$env:WINDIR\Microsoft.NET\Framework\v4.0.30319\csc.exe")

# 0. solo da un commit: niente modifiche non committate, niente file nuovi (anche quelli che git non ignora)
$sporco = & git -C $radice -c core.quotepath=off status --porcelain --untracked-files=all
if ($LASTEXITCODE -ne 0) { throw 'git non dice lo stato del progetto' }
if ($sporco) {
    throw "Nel progetto ci sono modifiche non committate o file nuovi: la costruzione parte solo da un commit.`n$($sporco -join "`n")"
}
$commit = (& git -C $radice rev-parse --short HEAD).Trim()

# la cartella build è solo di questo script: si rifà da capo ogni volta
if (Test-Path $build) { Remove-Item -Recurse -Force $build }
New-Item -ItemType Directory -Force $app, $cache | Out-Null

# 1. Node dal sito ufficiale, nella versione fissata, controllato con l'impronta fissata e con la firma
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$zip = "node-$NodeVersione-win-x64.zip"
$fileZip = Join-Path $cache $zip
if (-not (Test-Path $fileZip)) { Invoke-WebRequest -UseBasicParsing "https://nodejs.org/dist/$NodeVersione/$zip" -OutFile $fileZip }
$calcolata = (Get-FileHash $fileZip -Algorithm SHA256).Hash.ToLowerInvariant()
if ($calcolata -ne $NodeImpronta) {
    Remove-Item $fileZip
    throw "L'impronta di $zip non è quella fissata nello script: non lo uso."
}
$dentroZip = [IO.Path]::GetFileNameWithoutExtension($zip)
Estrai $fileZip @{ "$dentroZip/node.exe" = (Join-Path $app 'node\node.exe'); "$dentroZip/LICENSE" = (Join-Path $app 'node\LICENSE.txt') }
Firmato (Join-Path $app 'node\node.exe') 'OpenJS Foundation'
Write-Host "Node: $zip (impronta e firma controllate)"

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
foreach ($l in $librerie) { Firmato (Join-Path $app (Split-Path $l -Leaf)) 'Microsoft Corporation' }
Write-Host "WebView2: $WebView2 (impronta e firme controllate)"

# 2. il kit: da `git archive HEAD`, solo i file che l'installato usa (windows\kit.json)
$kit = Join-Path $app 'kit'
$dentro = @((Get-Content -Raw -Encoding UTF8 (Join-Path $qui 'kit.json') | ConvertFrom-Json).dentro)
$archivioKit = Join-Path $build 'kit.zip'
& git -C $radice archive --format=zip -o $archivioKit HEAD
if ($LASTEXITCODE -ne 0) { throw 'git archive non ha preparato il kit' }
$scelti = @{}
$zipKit = [IO.Compression.ZipFile]::OpenRead($archivioKit)
try {
    foreach ($voce in $zipKit.Entries) {
        $nome = $voce.FullName
        if ($nome.EndsWith('/')) { continue }
        $va = $dentro | Where-Object { $nome -eq $_ -or ($_.EndsWith('/') -and $nome.StartsWith($_)) }
        if ($va) { $scelti[$nome] = Join-Path $kit ($nome -replace '/', '\') }
    }
} finally {
    $zipKit.Dispose()
}
Estrai $archivioKit $scelti
Remove-Item $archivioKit
Write-Host "Kit: $($scelti.Count) file, dal commit $commit"

# 3. l'icona di base e l'avviatore, con la versione di questa costruzione
$nodeExe = Join-Path $app 'node\node.exe'
& $nodeExe (Join-Path $qui 'icona.mjs') (Join-Path $build 'assistente.ico')
if ($LASTEXITCODE -ne 0) { throw 'icona non disegnata' }
Copy-Item (Join-Path $build 'assistente.ico') (Join-Path $app 'assistente.ico')
$versioneCs = Join-Path $build 'Versione.cs'
$quattro = (($Versione -split '\.') + @('0', '0', '0', '0'))[0..3] -join '.'
Set-Content -Encoding UTF8 $versioneCs "[assembly: System.Reflection.AssemblyVersion(`"$quattro`")]`r`n[assembly: System.Reflection.AssemblyFileVersion(`"$quattro`")]`r`n[assembly: System.Reflection.AssemblyInformationalVersion(`"$Versione $commit`")]"
[string[]]$simboli = @(if ($Prova) { '/define:PROVA' })
& $csc /nologo /target:winexe /platform:x64 /optimize+ @simboli /reference:System.Security.dll /reference:System.Windows.Forms.dll /reference:System.Drawing.dll "/reference:$(Join-Path $app 'Microsoft.Web.WebView2.Core.dll')" "/reference:$(Join-Path $app 'Microsoft.Web.WebView2.WinForms.dll')" "/out:$(Join-Path $app 'AssistenteAI.exe')" "/win32icon:$(Join-Path $build 'assistente.ico')" (Join-Path $qui 'Avviatore.cs') (Join-Path $qui 'Finestra.cs') $versioneCs
if ($LASTEXITCODE -ne 0) { throw 'avviatore non compilato' }

# 4. l'installabile
$nomeSetup = if ($Prova) { "Assistente-AI-Prova-Setup-$Versione" } else { "Assistente-AI-Setup-$Versione" }
[string[]]$variante = @(if ($Prova) { '/DAppName=Assistente AI Prova', '/DAppGuid=9C3D5E1A-7B2F-4A60-8E4D-2F1B6C9A0D37', "/DCartella=$nomeBuild", "/DUscita=$nomeSetup" })
Push-Location $qui
try {
    & $iscc /Q "/DAppVersion=$Versione" @variante installabile.iss
    if ($LASTEXITCODE -ne 0) { throw 'installabile non riuscito' }
} finally {
    Pop-Location
}
$uscita = Join-Path $build "$nomeSetup.exe"
$mb = [math]::Round((Get-Item $uscita).Length / 1MB, 1)

# 5. l'impronta del setup, in un file accanto: chi lo riceve la confronta prima di installare (README)
$impronta = (Get-FileHash $uscita -Algorithm SHA256).Hash.ToLowerInvariant()
[IO.File]::WriteAllText("$uscita.sha256", "$impronta  $nomeSetup.exe`n", (New-Object Text.UTF8Encoding $false))
Write-Host "Fatto: $uscita ($mb MB), dal commit $commit"
Write-Host "SHA-256: $impronta"
