# Installazione di Jarvis SBK su Windows: controlla che ci sia Node 22 o più, poi lascia fare a Jarvis
# («node jarvis.mjs installa»). Non installa niente da solo e non mette niente all'avvio del computer. Uso:
#   powershell -ExecutionPolicy Bypass -File installa.ps1
#   powershell -ExecutionPolicy Bypass -File installa.ps1 --nome "Nome Cognome" --crea
$node = Get-Command node -ErrorAction SilentlyContinue
if (-not $node) {
  Write-Host "Node non c'è. Installalo (serve la 22 o più): winget install OpenJS.NodeJS.LTS"
  exit 1
}
$maggiore = [int](& $node.Source -p "process.versions.node.split('.')[0]")
if ($maggiore -lt 22) {
  Write-Host "Node è troppo vecchio: serve la 22 o più. Aggiornalo: winget upgrade OpenJS.NodeJS.LTS"
  exit 1
}
& $node.Source (Join-Path $PSScriptRoot 'jarvis.mjs') installa @args
exit $LASTEXITCODE
