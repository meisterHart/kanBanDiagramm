# Stellt den Ordner „nas\NAS-Paket\projectHub“ zusammen, der per UGOS-Dateimanager
# nach /volume1/docker/projectHub hochgeladen wird.
#   app\        Web-App (Ordner „app“) plus server.js – wird bei jedem Aufruf neu erstellt
#               (für Updates nur diesen Ordner hochladen)
#   data\       deine Boards und Einstellungen aus %APPDATA%\ProjectHub – nur beim ersten Mal
#   backups\    leer
#   tailscale\  HTTPS-Weiterleitung (serve.json)
# Ausführen: Rechtsklick auf die Datei -> „Mit PowerShell ausführen“

$ErrorActionPreference = 'Stop'

$projectDir = Split-Path $PSScriptRoot
$target = Join-Path $PSScriptRoot 'NAS-Paket\projectHub'
$appTarget = Join-Path $target 'app'
$dataTarget = Join-Path $target 'data'
$sourceData = Join-Path $env:APPDATA 'ProjectHub'

if (Test-Path -LiteralPath $appTarget) { Remove-Item -LiteralPath $appTarget -Recurse -Force }
New-Item -ItemType Directory -Force -Path $target, (Join-Path $target 'backups') | Out-Null
Copy-Item -LiteralPath (Join-Path $projectDir 'app') -Destination $appTarget -Recurse
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'server.js') -Destination $appTarget
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'docker-compose.yml') -Destination $target
$tailscaleTarget = Join-Path $target 'tailscale'
New-Item -ItemType Directory -Force -Path (Join-Path $tailscaleTarget 'state') | Out-Null
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'serve.json') -Destination $tailscaleTarget
Write-Host "Programmdateien: $appTarget"

if (Test-Path -LiteralPath $dataTarget) {
  Write-Host 'Daten: Ordner „data“ existiert schon im Paket – nicht überschrieben.'
} else {
  New-Item -ItemType Directory -Force -Path $dataTarget | Out-Null
  foreach ($file in 'data.json', 'settings.json') {
    $src = Join-Path $sourceData $file
    if (Test-Path -LiteralPath $src) { Copy-Item -LiteralPath $src -Destination $dataTarget }
  }
  Write-Host "Daten aus $sourceData übernommen: $dataTarget"
}

Write-Host ''
Write-Host 'Fertig. Den Ordner „projectHub“ nach /volume1/docker/ auf das NAS hochladen.'
