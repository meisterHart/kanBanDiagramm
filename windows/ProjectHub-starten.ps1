# Startet ProjectHub: lokalen Server (falls nötig) und das ProjectHub-Fenster.
# -Oeffnen legt fest, wie ProjectHub erscheint (installieren.ps1 trägt es in die Verknüpfung ein):
#   fenster   eigenes ProjectHub-Fenster (WebView2, unabhängig vom Browser) – fehlt WebView2,
#             geht es automatisch wie bei „standard“ weiter
#   standard  im Standard-Browser – Chromium-Browser (Edge, Chrome, Brave, Vivaldi) als eigenes
#             App-Fenster, alle anderen (z. B. Firefox) in einem neuen Fenster
#   app       immer als eigenes App-Fenster; ist der Standard-Browser keiner der obigen,
#             wird Edge bzw. Chrome dafür verwendet
# Wird von der Desktop-Verknüpfung und dem Startmenü-Eintrag aufgerufen.

param(
  [ValidateSet('fenster', 'standard', 'app')]
  [string]$Oeffnen = 'fenster'
)

$ErrorActionPreference = 'Stop'
$port = 8765
$url = "http://localhost:$port/"
$expectedVersion = 'projecthub 8'

function Get-ServerVersion {
  try {
    return (Invoke-WebRequest -Uri "${url}__ping" -UseBasicParsing -TimeoutSec 1).Content
  } catch {
    return $null
  }
}

# Programmpfad des Standard-Browsers aus der Windows-Registrierung.
# Store-Apps (z. B. Firefox aus dem Microsoft Store) liegen unter „WindowsApps“ und lassen sich
# dort nicht direkt starten – dafür gibt es einen Startbefehl in %LOCALAPPDATA%\Microsoft\WindowsApps.
function Get-DefaultBrowserExe {
  try {
    $progId = (Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\Shell\Associations\UrlAssociations\http\UserChoice' -ErrorAction Stop).ProgId
    $command = (Get-ItemProperty "Registry::HKEY_CLASSES_ROOT\$progId\shell\open\command" -ErrorAction Stop).'(default)'
    if ($command -match '^\s*"([^"]+)"' -or $command -match '^\s*(\S+\.exe)') {
      $exe = $Matches[1]
      if ($exe -match '\\WindowsApps\\') {
        $alias = Join-Path $env:LOCALAPPDATA ('Microsoft\WindowsApps\' + [System.IO.Path]::GetFileName($exe))
        if (Test-Path -LiteralPath $alias) { return $alias }
        return $null
      }
      if (Test-Path -LiteralPath $exe) { return $exe }
    }
  } catch { }
  return $null
}

# Installierten Browser über „App Paths“ der Registrierung oder die üblichen Ordner finden
function Find-BrowserExe([string]$exe, [string[]]$subPaths) {
  foreach ($hive in 'HKCU:', 'HKLM:') {
    try {
      $path = (Get-ItemProperty "$hive\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\$exe" -ErrorAction Stop).'(default)'
      if ($path -and (Test-Path -LiteralPath $path)) { return $path }
    } catch { }
  }
  foreach ($root in ${env:ProgramFiles(x86)}, $env:ProgramFiles, $env:LOCALAPPDATA) {
    foreach ($sub in $subPaths) {
      if (-not $root) { continue }
      $path = Join-Path $root $sub
      if (Test-Path -LiteralPath $path) { return $path }
    }
  }
  return $null
}

$version = Get-ServerVersion
if ($version -and $version -ne $expectedVersion) {
  # Veraltete Server-Version läuft noch -> beenden und neu starten
  Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" |
    Where-Object { $_.CommandLine -match 'server\.ps1' } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
  Start-Sleep -Milliseconds 500
  $version = $null
}

if (-not $version) {
  $server = Join-Path $PSScriptRoot 'server.ps1'
  Start-Process -FilePath 'powershell.exe' -WindowStyle Hidden -ArgumentList @(
    '-NoProfile', '-STA', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden',
    '-File', "`"$server`"", '-Port', $port
  )
  for ($i = 0; $i -lt 40 -and (Get-ServerVersion) -ne $expectedVersion; $i++) { Start-Sleep -Milliseconds 150 }
}

if ($Oeffnen -eq 'fenster') {
  . (Join-Path $PSScriptRoot 'ProjectHub-fenster.ps1')
  if (Test-WebView2) {
    Show-ProjectHubWindow -Url $url -IconFile (Join-Path $PSScriptRoot '..\app\icons\icon.ico')
    return
  }
  Add-Type -AssemblyName System.Windows.Forms
  [System.Windows.Forms.MessageBox]::Show(
    "Die Windows-Komponente WebView2 fehlt auf diesem PC, daher öffnet ProjectHub im Browser.`n`n" +
    'WebView2 lässt sich bei Microsoft ohne Administratorrechte nachinstallieren („Evergreen Bootstrapper“).',
    'ProjectHub', 'OK', 'Information') | Out-Null
  $Oeffnen = 'standard'
}

$appModeBrowsers = 'msedge.exe', 'chrome.exe', 'brave.exe', 'vivaldi.exe'
$isAppModeBrowser = { param($exe) $exe -and ($appModeBrowsers -contains [System.IO.Path]::GetFileName($exe).ToLowerInvariant()) }

$browser = Get-DefaultBrowserExe
if (-not (& $isAppModeBrowser $browser) -and $Oeffnen -eq 'app') {
  $browser = Find-BrowserExe 'msedge.exe' @('Microsoft\Edge\Application\msedge.exe')
  if (-not $browser) { $browser = Find-BrowserExe 'chrome.exe' @('Google\Chrome\Application\chrome.exe') }
}

if (& $isAppModeBrowser $browser) {
  Start-Process -FilePath $browser -ArgumentList "--app=$url"
} elseif ($browser -and [System.IO.Path]::GetFileName($browser) -ieq 'firefox.exe') {
  try { Start-Process -FilePath $browser -ArgumentList '-new-window', $url } catch { Start-Process $url }
} else {
  Start-Process $url # Standard-Browser, wie Windows ihn öffnet
}
