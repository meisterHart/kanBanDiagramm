# Übergang von ProjectHub 1.x: Alte Verknüpfungen zeigen noch auf dieses Skript.
# Es richtet einmalig das neue Programm (Rust) ein, das danach die Verknüpfungen übernimmt.
param([string]$Oeffnen)
$ErrorActionPreference = 'Stop'
$installed = Join-Path $env:LOCALAPPDATA 'Programs\ProjectHub\ProjectHub.exe'
if (Test-Path -LiteralPath $installed) { Start-Process -FilePath $installed; return }

try {
  # Im Entwicklungsordner das selbst gebaute Programm nehmen, sonst das von GitHub
  $setup = Join-Path $PSScriptRoot '..\target\release\projecthub.exe'
  if (-not (Test-Path -LiteralPath $setup)) {
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
    $ProgressPreference = 'SilentlyContinue'
    $base = 'https://github.com/meisterHart/kanBanDiagramm/releases/latest/download'
    $setup = Join-Path $env:TEMP 'projecthub-setup.exe'
    $sums = Join-Path $env:TEMP 'projecthub-setup.sha256'
    Invoke-WebRequest "$base/projecthub-windows-x64.exe" -OutFile $setup -UseBasicParsing
    Invoke-WebRequest "$base/SHA256SUMS" -OutFile $sums -UseBasicParsing
    $line = Get-Content -LiteralPath $sums | Where-Object { $_ -match 'projecthub-windows-x64\.exe$' }
    if (-not $line -or ($line -split '\s+')[0] -ne (Get-FileHash -LiteralPath $setup).Hash) { throw 'Prüfsumme falsch' }
  }
  Start-Process -FilePath $setup -ArgumentList 'install'
} catch {
  # Kein Netz: mit den noch vorhandenen Dateien der alten Fassung weiterarbeiten
  $server = Join-Path $PSScriptRoot 'server.ps1'
  if (Test-Path -LiteralPath $server) {
    Start-Process powershell.exe -WindowStyle Hidden -ArgumentList '-NoProfile', '-STA', '-ExecutionPolicy', 'Bypass', '-File', "`"$server`""
    Start-Sleep -Seconds 2
    . (Join-Path $PSScriptRoot 'ProjectHub-fenster.ps1')
    if (Test-WebView2) { Show-ProjectHubWindow -Url 'http://localhost:8765/' -IconFile (Join-Path $PSScriptRoot '..\app\icons\icon.ico') }
    else { Start-Process 'http://localhost:8765/' }
  } else {
    Add-Type -AssemblyName System.Windows.Forms
    [void][System.Windows.Forms.MessageBox]::Show("Das neue ProjectHub konnte nicht geladen werden:`n$($_.Exception.Message)", 'ProjectHub')
  }
}
