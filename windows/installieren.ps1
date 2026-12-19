# Installiert ProjectHub für den aktuellen Benutzer: Verknüpfung auf dem Desktop und im Startmenü.
# Wird über „ProjectHub installieren.cmd“ im Hauptordner aufgerufen. Keine Administratorrechte nötig.
# Erneut ausführen, wenn der Ordner verschoben wurde oder die Art des Öffnens geändert werden soll.
#   -Oeffnen fenster    eigenes ProjectHub-Fenster (WebView2) – Standard, wenn WebView2 vorhanden ist
#   -Oeffnen standard   im Standard-Browser (Firefox: neues Fenster, Edge/Chrome: App-Fenster)
#   -Oeffnen app        als App-Fenster eines Browsers (notfalls über Edge)
# Ohne Angabe: eigenes Fenster; fehlt WebView2, wird nach dem Browser gefragt.

param(
  [ValidateSet('', 'fenster', 'standard', 'app')]
  [string]$Oeffnen = ''
)

$ErrorActionPreference = 'Stop'

$windowsDir = $PSScriptRoot
$projectDir = Split-Path $windowsDir
$starter = Join-Path $windowsDir 'ProjectHub-starten.ps1'
$iconFile = Join-Path $projectDir 'app\icons\icon.ico'

# Aus dem Internet/Netzwerk kopierte Dateien sind von Windows markiert -> Markierung entfernen,
# damit PowerShell die Skripte ohne Rückfrage ausführt
Get-ChildItem -LiteralPath $projectDir -File -Recurse | Unblock-File

# Standard-Browser ermitteln (für die Frage nach der Art des Öffnens)
$browserName = $null
try {
  $progId = (Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\Shell\Associations\UrlAssociations\http\UserChoice' -ErrorAction Stop).ProgId
  # Store-Apps tragen sich mit einer AppX-Kennung ein, der Name steht dann unter „Application“
  $appName = (Get-ItemProperty "Registry::HKEY_CLASSES_ROOT\$progId\Application" -ErrorAction SilentlyContinue).ApplicationName
  $browserName = switch -Regex ("$progId $appName") {
    'MSEdge|Microsoft Edge' { 'Edge' }
    'Chrome' { 'Chrome' }
    'Brave' { 'Brave' }
    'Vivaldi' { 'Vivaldi' }
    'Firefox' { 'Firefox' }
    default { if ($appName) { $appName } else { $progId } }
  }
} catch { }
$canAppWindow = $browserName -in 'Edge', 'Chrome', 'Brave', 'Vivaldi'

if (-not $Oeffnen) {
  . (Join-Path $windowsDir 'ProjectHub-fenster.ps1')
  if (Test-WebView2) {
    $Oeffnen = 'fenster'
  } elseif ($canAppWindow) {
    $Oeffnen = 'standard'
  } else {
    Write-Host ''
    Write-Host "Dein Standard-Browser ist $(if ($browserName) { $browserName } else { 'unbekannt' })."
    Write-Host 'Wie soll ProjectHub geöffnet werden?'
    Write-Host "  [1] Im Standard-Browser$(if ($browserName) { " ($browserName)" }), in einem eigenen Fenster"
    Write-Host '  [2] Als eigenes App-Fenster ohne Adressleiste (über Microsoft Edge)'
    $answer = Read-Host 'Auswahl (1 oder 2, Enter = 1)'
    $Oeffnen = if ($answer -eq '2') { 'app' } else { 'standard' }
  }
}

$desktop = [Environment]::GetFolderPath('Desktop')
$startMenu = [Environment]::GetFolderPath('Programs')

# Verknüpfung unter dem früheren Namen entfernen
$legacyLnk = Join-Path $desktop 'Kanban-Board.lnk'
if (Test-Path -LiteralPath $legacyLnk) { Remove-Item -LiteralPath $legacyLnk -Force }

$shell = New-Object -ComObject WScript.Shell
foreach ($folder in $desktop, $startMenu) {
  $lnkPath = Join-Path $folder 'ProjectHub.lnk'
  $lnk = $shell.CreateShortcut($lnkPath)
  $lnk.TargetPath = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
  $lnk.Arguments = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$starter`" -Oeffnen $Oeffnen"
  $lnk.WorkingDirectory = $projectDir
  $lnk.IconLocation = "$iconFile,0"
  $lnk.WindowStyle = 7 # minimiert starten, damit kein Konsolenfenster aufblitzt
  $lnk.Description = 'ProjectHub (lokal)'
  $lnk.Save()
  Write-Host "Verknüpfung erstellt: $lnkPath"
}

Write-Host ''
$mode = switch ($Oeffnen) {
  'fenster' { 'als eigenes ProjectHub-Fenster' }
  'app' { 'als App-Fenster des Browsers' }
  default { 'im Standard-Browser' }
}
Write-Host "ProjectHub ist installiert ($mode)."
Write-Host 'Start über das Desktop-Symbol oder das Startmenü.'
Write-Host 'Tipp: Im Startmenü Rechtsklick auf „ProjectHub“ -> „An Taskleiste anheften“.'
