# Veröffentlicht den aktuellen Stand als neue ProjectHub-Version auf GitHub.
# Danach zeigen alle Geräte (Windows-PCs, NAS) oben die Leiste „Neue Version verfügbar“.
#
# Aufruf (im ProjectHub-Ordner):
#   .\Version-veroeffentlichen.ps1 -Notizen "Was sich geändert hat"
#   .\Version-veroeffentlichen.ps1 -Notizen "Großer Umbau" -Version 2.0.0
# Ohne -Version wird die letzte Stelle hochgezählt (1.1.0 -> 1.1.1).

param(
  [Parameter(Mandatory = $true)][string]$Notizen,
  [string]$Version
)

$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot

$git = (Get-Command git -ErrorAction SilentlyContinue).Source
if (-not $git) { $git = 'C:\Program Files\Git\cmd\git.exe' }
if (-not (Test-Path -LiteralPath $git)) { throw 'Git ist nicht installiert.' }

$versionFile = Join-Path $PSScriptRoot 'app\version.json'
$utf8 = New-Object System.Text.UTF8Encoding $false
$info = [System.IO.File]::ReadAllText($versionFile, $utf8) | ConvertFrom-Json

if (-not $Version) {
  $parts = @(([string]$info.version).Split('.') | ForEach-Object { [int]$_ })
  while ($parts.Count -lt 3) { $parts += 0 }
  $parts[2]++
  $Version = $parts -join '.'
}
if ($Version -notmatch '^\d+\.\d+\.\d+$') { throw "Ungültige Versionsnummer: $Version (Format 1.2.3)" }

$json = [ordered]@{ version = $Version; date = (Get-Date -Format 'yyyy-MM-dd'); notes = $Notizen } | ConvertTo-Json
[System.IO.File]::WriteAllText($versionFile, $json + "`n", $utf8)
Write-Host "Version $($info.version) -> $Version"

& $git add -A
& $git commit -m "Version ${Version}: $Notizen"
if ($LASTEXITCODE) { throw 'Commit fehlgeschlagen.' }
& $git push
if ($LASTEXITCODE) { throw 'Push zu GitHub fehlgeschlagen.' }
Write-Host "Version $Version ist auf GitHub. Die Geräte melden das Update innerhalb einiger Stunden (oder sofort über Einstellungen -> Nach Updates suchen)."
