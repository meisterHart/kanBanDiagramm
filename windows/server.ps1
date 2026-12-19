# Winziger lokaler Webserver für ProjectHub.
# - Nur über http://localhost erreichbar (nicht aus dem Netzwerk).
# - Liefert die App-Dateien (Ordner „app“) aus und schreibt Sicherungen in den gewählten Ordner
#   (dafür braucht der Browser keine Ordner-Berechtigung).
# - Beendet sich selbst, wenn ProjectHub eine Weile nicht mehr geöffnet war.
# Wird von ProjectHub-starten.ps1 unsichtbar gestartet.

param(
  [int]$Port = 8765,
  [int]$IdleMinutes = 10,
  [string]$DataDir = (Join-Path $env:APPDATA 'ProjectHub')
)

$ErrorActionPreference = 'Stop'
$ServerVersion = 'projecthub 8'
# Internes Dateiformat-Kennzeichen bleibt unverändert, damit ältere Sicherungen lesbar bleiben
$encryptedMarker = '^\s*\{\s*"format"\s*:\s*"kanban-backup-encrypted"'
# Die Web-App liegt im Ordner „app“ neben „windows“
$root = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\app')).TrimEnd('\') + '\'
$configDir = $DataDir
$configFile = Join-Path $configDir 'config.json'
$dataFile = Join-Path $configDir 'data.json'          # die Boards
$settingsFile = Join-Path $configDir 'settings.json'  # Einstellungen der Sicherung
$logFile = Join-Path $configDir 'log.jsonl'          # Verlauf, ein Eintrag je Zeile
$utf8 = New-Object System.Text.UTF8Encoding $false
# Neue Sicherungen heißen projecthub-backup-…, ältere kanban-backup-… werden weiter erkannt
$backupPattern = '^(projecthub|kanban)-backup-[0-9_-]+\.json$'

# Einstellungen aus dem früheren Ordner „Kanban-Board“ übernehmen
$legacyConfig = Join-Path $env:APPDATA 'Kanban-Board\config.json'
if (-not (Test-Path -LiteralPath $configFile) -and (Test-Path -LiteralPath $legacyConfig)) {
  New-Item -ItemType Directory -Force -Path $configDir | Out-Null
  Copy-Item -LiteralPath $legacyConfig -Destination $configFile
}

$mimeTypes = @{
  '.html' = 'text/html; charset=utf-8'
  '.css'  = 'text/css; charset=utf-8'
  '.js'   = 'text/javascript; charset=utf-8'
  '.svg'  = 'image/svg+xml'
  '.ico'  = 'image/x-icon'
  '.png'  = 'image/png'
  '.webmanifest' = 'application/manifest+json'
  '.json' = 'application/json; charset=utf-8'
}

# ---- Updates von GitHub ----
# Die neueste Version steht in app/version.json im Repo. Installiert wird das ganze Repo
# (ZIP von GitHub) über den ProjectHub-Ordner – Boards und Einstellungen liegen in %APPDATA%
# und bleiben unberührt.
$UpdateRepo = 'meisterHart/kanBanDiagramm'
$UpdateBranch = 'main'
$installRoot = [System.IO.Path]::GetFullPath((Join-Path $root '..')).TrimEnd('\')
$script:updateCache = $null

function Get-InstalledVersion {
  try { return [string](Get-Content -LiteralPath (Join-Path $root 'version.json') -Raw -Encoding UTF8 | ConvertFrom-Json).version } catch { return '0.0.0' }
}

function Get-WebBytes([string]$url, [string]$outFile) {
  [System.Net.ServicePointManager]::SecurityProtocol = [System.Net.ServicePointManager]::SecurityProtocol -bor [System.Net.SecurityProtocolType]::Tls12
  $params = @{ Uri = $url; UseBasicParsing = $true; TimeoutSec = 60; Headers = @{ 'Cache-Control' = 'no-cache' } }
  if ($outFile) { Invoke-WebRequest @params -OutFile $outFile | Out-Null; return }
  return (Invoke-WebRequest @params).RawContentStream.ToArray()
}

function ConvertTo-Version([string]$text) {
  $v = $null
  if ([version]::TryParse(($text -replace '[^0-9.]', ''), [ref]$v)) { return $v }
  return [version]'0.0'
}

# Kann dieser PC sich selbst aktualisieren? Nicht im Entwicklungsordner (Git) und nur mit Schreibrecht.
function Get-UpdateBlocker {
  if (Test-Path -LiteralPath (Join-Path $installRoot '.git')) {
    return 'Dieser ProjectHub-Ordner ist ein Git-Arbeitsordner – bitte mit „git pull“ aktualisieren.'
  }
  try {
    $probe = Join-Path $installRoot '.update-test'
    [System.IO.File]::WriteAllText($probe, 'ok')
    Remove-Item -LiteralPath $probe -Force
  } catch {
    return 'Kein Schreibrecht im ProjectHub-Ordner – bitte von Hand aktualisieren.'
  }
  return $null
}

function Get-UpdateInfo([bool]$force) {
  $current = Get-InstalledVersion
  $cache = $script:updateCache
  if ($force -or -not $cache -or ((Get-Date) - $cache.at).TotalMinutes -ge 10) {
    $cache = @{ at = Get-Date; latest = $null; notes = $null; date = $null; error = $null }
    try {
      $bytes = Get-WebBytes "https://raw.githubusercontent.com/$UpdateRepo/$UpdateBranch/app/version.json"
      $remote = $utf8.GetString($bytes).TrimStart([char]0xFEFF) | ConvertFrom-Json
      $cache.latest = [string]$remote.version
      $cache.notes = [string]$remote.notes
      $cache.date = [string]$remote.date
    } catch {
      $cache.error = $_.Exception.Message
    }
    $script:updateCache = $cache
  }
  $available = [bool]($cache.latest -and ((ConvertTo-Version $cache.latest) -gt (ConvertTo-Version $current)))
  $blocker = if ($available) { Get-UpdateBlocker } else { $null }
  return @{
    current = $current
    latest = $cache.latest
    notes = $cache.notes
    date = $cache.date
    error = $cache.error
    available = $available
    canInstall = [bool]($available -and -not $blocker)
    reason = $blocker
    repo = "https://github.com/$UpdateRepo"
  }
}

# Lädt das Repo als ZIP und kopiert alle geänderten Dateien in den ProjectHub-Ordner.
# Wird server.ps1 dabei ersetzt, startet sich der Server danach selbst neu (Test-ScriptUpdated).
function Install-Update {
  $blocker = Get-UpdateBlocker
  if ($blocker) { throw $blocker }
  $tmp = Join-Path ([System.IO.Path]::GetTempPath()) ('projecthub-update-' + [guid]::NewGuid().ToString('N'))
  New-Item -ItemType Directory -Force -Path $tmp | Out-Null
  try {
    $zip = Join-Path $tmp 'update.zip'
    Get-WebBytes "https://codeload.github.com/$UpdateRepo/zip/refs/heads/$UpdateBranch" $zip
    $extract = Join-Path $tmp 'x'
    Expand-Archive -LiteralPath $zip -DestinationPath $extract -Force
    $src = Get-ChildItem -LiteralPath $extract -Directory | Select-Object -First 1
    if (-not $src -or -not (Test-Path -LiteralPath (Join-Path $src.FullName 'app\version.json'))) {
      throw 'Das heruntergeladene Paket ist unvollständig.'
    }
    $changed = 0
    foreach ($file in Get-ChildItem -LiteralPath $src.FullName -Recurse -File -Force) {
      $rel = $file.FullName.Substring($src.FullName.Length + 1)
      if ($rel -match '^(\.git|\.claude|nas\\NAS-Paket)(\\|$)' -or $rel -eq '.gitignore') { continue }
      $dest = Join-Path $installRoot $rel
      if ((Test-Path -LiteralPath $dest -PathType Leaf) -and
          (Get-FileHash -LiteralPath $dest).Hash -eq (Get-FileHash -LiteralPath $file.FullName).Hash) { continue }
      New-Item -ItemType Directory -Force -Path (Split-Path $dest) | Out-Null
      Copy-Item -LiteralPath $file.FullName -Destination $dest -Force
      $changed++
    }
    $script:updateCache = $null
    return @{ ok = $true; version = Get-InstalledVersion; changed = $changed }
  } finally {
    Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue
  }
}

function Send([System.Net.HttpListenerResponse]$res, [int]$status, [byte[]]$body, [string]$type) {
  $res.StatusCode = $status
  $res.Headers['Cache-Control'] = 'no-cache'
  $res.Headers['X-Content-Type-Options'] = 'nosniff'
  if ($type) { $res.ContentType = $type }
  if ($body) {
    $res.ContentLength64 = $body.Length
    $res.OutputStream.Write($body, 0, $body.Length)
  }
  $res.Close()
}

function Send-Json($res, [int]$status, $obj) {
  $json = ConvertTo-Json -InputObject $obj -Depth 5 -Compress
  Send $res $status ($utf8.GetBytes($json)) 'application/json; charset=utf-8'
}

function Get-BackupFolder {
  if (-not (Test-Path -LiteralPath $configFile)) { return $null }
  try { return (Get-Content -LiteralPath $configFile -Raw -Encoding UTF8 | ConvertFrom-Json).backupFolder } catch { return $null }
}

function Set-BackupFolder([string]$folder) {
  New-Item -ItemType Directory -Force -Path $configDir | Out-Null
  [System.IO.File]::WriteAllText($configFile, (ConvertTo-Json -InputObject @{ backupFolder = $folder }), $utf8)
}

function Select-Folder([string]$current) {
  Add-Type -AssemblyName System.Windows.Forms
  # Unsichtbares Fenster, das immer oben liegt, damit der Dialog nicht hinter Edge verschwindet
  $owner = New-Object System.Windows.Forms.Form
  $owner.TopMost = $true
  $owner.ShowInTaskbar = $false
  $owner.Opacity = 0
  $owner.StartPosition = 'CenterScreen'
  $owner.Show()
  $owner.Activate()
  $dlg = New-Object System.Windows.Forms.FolderBrowserDialog
  $dlg.Description = 'Ordner für die ProjectHub-Sicherungen wählen'
  $dlg.ShowNewFolderButton = $true
  if ($current -and (Test-Path -LiteralPath $current)) { $dlg.SelectedPath = $current }
  try {
    if ($dlg.ShowDialog($owner) -eq [System.Windows.Forms.DialogResult]::OK) { return $dlg.SelectedPath }
    return $null
  } finally {
    $owner.Close()
    $dlg.Dispose()
  }
}

function Get-Backups([string]$folder) {
  # Nach Zeitstempel sortieren (neueste zuerst), unabhängig vom Namenspräfix
  @(Get-ChildItem -LiteralPath $folder -File -Filter '*-backup-*.json' |
    Where-Object { $_.Name -match $backupPattern } |
    Sort-Object { $_.Name -replace '^.*?-backup-', '' } -Descending)
}

function Test-Encrypted([string]$file) {
  $stream = [System.IO.File]::OpenRead($file)
  try {
    $buffer = New-Object byte[] 200
    $read = $stream.Read($buffer, 0, $buffer.Length)
    return $utf8.GetString($buffer, 0, $read) -match $encryptedMarker
  } finally {
    $stream.Close()
  }
}

function Read-Body($req) {
  $reader = New-Object System.IO.StreamReader($req.InputStream, [System.Text.Encoding]::UTF8)
  try { return $reader.ReadToEnd() } finally { $reader.Close() }
}

# Erst in eine Temp-Datei schreiben, dann austauschen – so bleibt die Datei nie halb geschrieben.
# Die vorherige Version bleibt als .bak erhalten.
function Write-FileAtomic([string]$file, [string]$content) {
  New-Item -ItemType Directory -Force -Path (Split-Path $file) | Out-Null
  $tmp = "$file.tmp"
  [System.IO.File]::WriteAllText($tmp, $content, $utf8)
  if (Test-Path -LiteralPath $file) {
    [System.IO.File]::Replace($tmp, $file, "$file.bak")
  } else {
    [System.IO.File]::Move($tmp, $file)
  }
}

# Alte Verlaufseinträge entfernen (Frist aus den Einstellungen, Standard 1 Jahr) – höchstens stündlich
$script:lastLogPrune = [DateTime]::MinValue
function Limit-Log {
  if (((Get-Date) - $script:lastLogPrune).TotalHours -lt 1) { return }
  $script:lastLogPrune = Get-Date
  if (-not (Test-Path -LiteralPath $logFile)) { return }
  $days = 365
  try {
    $value = (Get-Content -LiteralPath $settingsFile -Raw -Encoding UTF8 | ConvertFrom-Json).logRetentionDays
    if ($null -ne $value) { $days = [int]$value }
  } catch { }
  if ($days -le 0) { return }
  $limit = [DateTimeOffset]::UtcNow.AddDays(-$days).ToUnixTimeMilliseconds()
  $lines = [System.IO.File]::ReadAllLines($logFile, $utf8)
  $kept = @($lines | Where-Object { $_ -and (-not ($_ -match '"ts":(\d+)') -or [long]$Matches[1] -ge $limit) })
  if ($kept.Count -ne $lines.Count) { Write-FileAtomic $logFile (($kept -join "`n") + "`n") }
}

function Get-DataETag {
  if (-not (Test-Path -LiteralPath $dataFile)) { return '"0"' }
  return '"' + (Get-Item -LiteralPath $dataFile).LastWriteTimeUtc.Ticks + '"'
}

function Get-DataModified {
  if (-not (Test-Path -LiteralPath $dataFile)) { return 0 }
  return [DateTimeOffset]::new((Get-Item -LiteralPath $dataFile).LastWriteTimeUtc).ToUnixTimeMilliseconds()
}

function Handle-Api($ctx, [string]$path) {
  $req = $ctx.Request
  $res = $ctx.Response

  # Schutz vor Aufrufen fremder Webseiten: eigener Header erzwingt CORS-Preflight, Origin muss passen
  $origin = $req.Headers['Origin']
  if ($req.Headers['X-Kanban'] -ne '1' -or ($origin -and $origin -ne "http://localhost:$Port")) {
    Send-Json $res 403 @{ error = 'Nicht erlaubt' }
    return
  }

  $route = "$($req.HttpMethod) $path"
  $folder = Get-BackupFolder

  if ($route -eq 'GET /api/config') {
    Send-Json $res 200 @{
      version = $ServerVersion
      folder = $folder
      exists = [bool]($folder -and (Test-Path -LiteralPath $folder -PathType Container))
      dataModified = Get-DataModified
    }
    return
  }

  # ---- Boards (data.json) ----
  if ($route -eq 'GET /api/data') {
    $res.Headers['ETag'] = Get-DataETag
    if (Test-Path -LiteralPath $dataFile) {
      Send $res 200 ([System.IO.File]::ReadAllBytes($dataFile)) 'application/json; charset=utf-8'
    } else {
      Send-Json $res 200 @{ empty = $true }
    }
    return
  }
  if ($route -eq 'GET /api/data/meta') {
    Send-Json $res 200 @{ etag = Get-DataETag; modified = Get-DataModified }
    return
  }
  if ($route -eq 'PUT /api/data') {
    # Schutz vor Überschreiben: Hat ein anderes Fenster inzwischen gespeichert, gibt es 409
    $ifMatch = $req.Headers['If-Match']
    if ($ifMatch -and $ifMatch -ne (Get-DataETag)) {
      Send-Json $res 409 @{ error = 'conflict'; etag = Get-DataETag }
      return
    }
    $body = Read-Body $req
    if (-not $body.TrimStart().StartsWith('{')) {
      Send-Json $res 400 @{ error = 'Ungültige Daten' }
      return
    }
    Write-FileAtomic $dataFile $body
    Send-Json $res 200 @{ etag = Get-DataETag }
    return
  }

  # ---- Einstellungen der Sicherung (settings.json) ----
  if ($route -eq 'GET /api/settings') {
    if (Test-Path -LiteralPath $settingsFile) {
      Send $res 200 ([System.IO.File]::ReadAllBytes($settingsFile)) 'application/json; charset=utf-8'
    } else {
      Send-Json $res 200 @{}
    }
    return
  }
  if ($route -eq 'PUT /api/settings') {
    $body = Read-Body $req
    if (-not $body.TrimStart().StartsWith('{')) {
      Send-Json $res 400 @{ error = 'Ungültige Daten' }
      return
    }
    Write-FileAtomic $settingsFile $body
    Send-Json $res 200 @{ ok = $true }
    return
  }

  # ---- Verlauf (log.jsonl, ein Eintrag je Zeile) ----
  if ($route -eq 'GET /api/log') {
    $limit = 1000
    [void][int]::TryParse($req.QueryString['limit'], [ref]$limit)
    $limit = [Math]::Min([Math]::Max($limit, 1), 10000)
    $lines = @()
    if (Test-Path -LiteralPath $logFile) {
      $lines = @([System.IO.File]::ReadAllLines($logFile, $utf8) | Where-Object { $_ })
    }
    $selected = @($lines | Select-Object -Last $limit)
    [array]::Reverse($selected)
    $json = '{"entries":[' + ($selected -join ',') + ']}'
    Send $res 200 ($utf8.GetBytes($json)) 'application/json; charset=utf-8'
    return
  }
  if ($route -eq 'POST /api/log') {
    $entries = $null
    try { $entries = @((Read-Body $req | ConvertFrom-Json).entries) } catch { }
    if ($null -eq $entries) {
      Send-Json $res 400 @{ error = 'Ungültige Daten' }
      return
    }
    # Bereits gespeicherte Einträge (gleiche id) nicht doppelt ablegen
    $known = New-Object 'System.Collections.Generic.HashSet[string]'
    if (Test-Path -LiteralPath $logFile) {
      foreach ($m in [regex]::Matches([System.IO.File]::ReadAllText($logFile, $utf8), '"id":"([^"]*)"')) {
        [void]$known.Add($m.Groups[1].Value)
      }
    }
    $lines = @($entries | Where-Object { $_ -and $null -ne $_.ts -and -not $known.Contains([string]$_.id) } |
      Select-Object -First 2000 |
      ForEach-Object { ConvertTo-Json -InputObject $_ -Compress -Depth 5 })
    if ($lines.Count) {
      [System.IO.File]::AppendAllText($logFile, (($lines -join "`n") + "`n"), $utf8)
    }
    Limit-Log
    Send-Json $res 200 @{ ok = $true; count = $lines.Count }
    return
  }

  # ---- Updates von GitHub ----
  if ($route -eq 'GET /api/update') {
    Send-Json $res 200 (Get-UpdateInfo ($req.QueryString['force'] -eq '1'))
    return
  }
  if ($route -eq 'POST /api/update') {
    try {
      Send-Json $res 200 (Install-Update)
    } catch {
      Send-Json $res 500 @{ error = $_.Exception.Message }
    }
    return
  }

  if ($route -eq 'POST /api/pick-folder') {
    $picked = Select-Folder $folder
    if ($picked) {
      Set-BackupFolder $picked
      Send-Json $res 200 @{ folder = $picked }
    } else {
      Send-Json $res 200 @{ cancelled = $true }
    }
    return
  }

  if (-not $folder -or -not (Test-Path -LiteralPath $folder -PathType Container)) {
    Send-Json $res 409 @{ error = 'Kein Sicherungsordner gewählt oder der Ordner existiert nicht mehr.' }
    return
  }

  if ($route -eq 'GET /api/backups') {
    $items = @(Get-Backups $folder | ForEach-Object {
      @{ name = $_.Name; size = $_.Length; modified = $_.LastWriteTime.ToString('o'); encrypted = (Test-Encrypted $_.FullName) }
    })
    Send-Json $res 200 @{ items = $items }
    return
  }

  if ($route -eq 'POST /api/backups') {
    $body = Read-Body $req
    # Nur verschlüsselte Sicherungen annehmen – Klartext landet nie auf der Platte
    $head = $body.Substring(0, [Math]::Min(200, $body.Length))
    if ($head -notmatch $encryptedMarker) {
      Send-Json $res 400 @{ error = 'Nur verschlüsselte Sicherungen werden gespeichert.' }
      return
    }
    $name = 'projecthub-backup-' + (Get-Date -Format 'yyyy-MM-dd_HH-mm-ss') + '.json'
    [System.IO.File]::WriteAllText((Join-Path $folder $name), $body, $utf8)

    $keep = 0
    [void][int]::TryParse($req.QueryString['keep'], [ref]$keep)
    if ($keep -gt 0) { Get-Backups $folder | Select-Object -Skip $keep | Remove-Item -Force }

    Send-Json $res 200 @{ name = $name }
    return
  }

  if ($route -eq 'POST /api/open-folder') {
    Start-Process -FilePath 'explorer.exe' -ArgumentList "`"$folder`""
    Send-Json $res 200 @{ ok = $true }
    return
  }

  if ($path -match '^/api/backups/(.+)$') {
    $name = $Matches[1]
    $file = Join-Path $folder $name
    if ($name -notmatch $backupPattern -or -not (Test-Path -LiteralPath $file -PathType Leaf)) {
      Send-Json $res 404 @{ error = 'Sicherung nicht gefunden' }
      return
    }
    if ($req.HttpMethod -eq 'GET') {
      Send $res 200 ([System.IO.File]::ReadAllBytes($file)) 'application/json; charset=utf-8'
      return
    }
    if ($req.HttpMethod -eq 'DELETE') {
      Remove-Item -LiteralPath $file -Force
      Send-Json $res 200 @{ ok = $true }
      return
    }
  }

  Send-Json $res 404 @{ error = 'Unbekannte Anfrage' }
}

# Wurde server.ps1 aktualisiert, startet sich der Server selbst mit der neuen Version neu
$scriptStamp = (Get-Item -LiteralPath $PSCommandPath).LastWriteTimeUtc
function Test-ScriptUpdated {
  try { return (Get-Item -LiteralPath $PSCommandPath).LastWriteTimeUtc -ne $scriptStamp } catch { return $false }
}
function Start-NewInstance {
  Start-Process -FilePath 'powershell.exe' -WindowStyle Hidden -ArgumentList @(
    '-NoProfile', '-STA', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden',
    '-File', "`"$PSCommandPath`"", '-Port', $Port, '-IdleMinutes', $IdleMinutes, '-DataDir', "`"$DataDir`""
  )
}

$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add("http://localhost:$Port/")
# Nach einem Selbst-Neustart kann der Port noch kurz belegt sein
for ($attempt = 1; ; $attempt++) {
  try { $listener.Start(); break } catch {
    if ($attempt -ge 20) { throw }
    $listener.Close()
    $listener = New-Object System.Net.HttpListener
    $listener.Prefixes.Add("http://localhost:$Port/")
    Start-Sleep -Milliseconds 250
  }
}
$lastRequest = Get-Date

try {
  while ($listener.IsListening) {
    if (Test-ScriptUpdated) { Start-NewInstance; return }
    $pending = $listener.GetContextAsync()
    while (-not $pending.Wait(5000)) {
      if (((Get-Date) - $lastRequest).TotalMinutes -ge $IdleMinutes) { return }
      if (Test-ScriptUpdated) { Start-NewInstance; return }
    }
    $ctx = $pending.Result
    $lastRequest = Get-Date
    $res = $ctx.Response

    try {
      $path = [System.Uri]::UnescapeDataString($ctx.Request.Url.AbsolutePath)
      if ($path -eq '/__ping') {
        Send $res 200 ($utf8.GetBytes($ServerVersion)) 'text/plain'
        continue
      }
      if ($path.StartsWith('/api/')) {
        Handle-Api $ctx $path
        continue
      }
      if ($path -eq '/') { $path = '/index.html' }

      $full = [System.IO.Path]::GetFullPath((Join-Path $root $path.TrimStart('/')))
      $ext = [System.IO.Path]::GetExtension($full).ToLowerInvariant()

      # Nur Dateien aus dem App-Ordner ausliefern
      if (-not $full.StartsWith($root, [System.StringComparison]::OrdinalIgnoreCase) -or
          -not $mimeTypes.ContainsKey($ext) -or
          -not (Test-Path -LiteralPath $full -PathType Leaf)) {
        Send $res 404 ($utf8.GetBytes('Nicht gefunden')) 'text/plain'
        continue
      }
      Send $res 200 ([System.IO.File]::ReadAllBytes($full)) $mimeTypes[$ext]
    } catch {
      try { Send-Json $res 500 @{ error = $_.Exception.Message } } catch { }
    }
  }
} finally {
  $listener.Stop()
  $listener.Close()
}
