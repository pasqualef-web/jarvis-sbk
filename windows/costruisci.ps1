# Costruisce l'installabile per Windows dell'assistente: windows\build\Assistente-AI-Setup-<versione>.exe
#   powershell -ExecutionPolicy Bypass -File windows\costruisci.ps1
# Servono Inno Setup 6 (gratuito, dal suo sito ufficiale) e, la prima volta, la connessione per scaricare Node dal sito
# ufficiale (poi resta in windows\cache). L'avviatore si compila con il compilatore C# che c'è in ogni Windows.
# Nel kit dell'installabile vanno i file del progetto che git conosce (più quelli nuovi non ignorati), senza le prove e
# senza questa cartella: niente configurazioni personali, niente dati.
param([string]$Versione = '0.1.0', [string]$Node = 'latest-v26.x')
$ErrorActionPreference = 'Stop'
$qui = $PSScriptRoot
$radice = Split-Path $qui -Parent
$build = Join-Path $qui 'build'
$cache = Join-Path $qui 'cache'
$app = Join-Path $build 'app'

function Trova([string]$nome, [string[]]$candidati) {
    foreach ($c in $candidati) { if ($c -and (Test-Path $c)) { return $c } }
    $comando = Get-Command $nome -ErrorAction SilentlyContinue
    if ($comando) { return $comando.Source }
    throw "Non trovo ${nome}: installalo dal suo sito ufficiale (vedi README, «L'installabile per Windows»)."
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
$estratto = Join-Path $build 'node-zip'
Expand-Archive $fileZip -DestinationPath $estratto
$cartellaNode = Get-ChildItem $estratto -Directory | Select-Object -First 1
New-Item -ItemType Directory -Force (Join-Path $app 'node') | Out-Null
Copy-Item (Join-Path $cartellaNode.FullName 'node.exe') (Join-Path $app 'node')
Copy-Item (Join-Path $cartellaNode.FullName 'LICENSE') (Join-Path $app 'node\LICENSE.txt')
Remove-Item -Recurse -Force $estratto
Write-Host "Node: $zip (impronta controllata)"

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
& $csc /nologo /target:winexe /optimize+ /reference:System.Security.dll "/out:$(Join-Path $app 'AssistenteAI.exe')" "/win32icon:$(Join-Path $build 'assistente.ico')" (Join-Path $qui 'Avviatore.cs')
if ($LASTEXITCODE -ne 0) { throw 'avviatore non compilato' }

# 4. l'installabile
Push-Location $qui
try {
    & $iscc /Q "/DAppVersion=$Versione" installabile.iss
    if ($LASTEXITCODE -ne 0) { throw 'installabile non riuscito' }
} finally {
    Pop-Location
}
$uscita = Join-Path $build "Assistente-AI-Setup-$Versione.exe"
$mb = [math]::Round((Get-Item $uscita).Length / 1MB, 1)
Write-Host "Fatto: $uscita ($mb MB)"
