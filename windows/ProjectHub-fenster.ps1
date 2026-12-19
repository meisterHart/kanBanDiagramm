# Eigenes ProjectHub-Fenster mit WebView2 (die Anzeige-Komponente von Windows, wie in Teams
# oder dem neuen Outlook). Unabhängig vom Standard-Browser, mit eigenem Speicher unter
# %APPDATA%\ProjectHub\WebView2. Wird von ProjectHub-starten.ps1 geladen.
#   Test-WebView2           $true, wenn WebView2 auf diesem PC nutzbar ist
#   Show-ProjectHubWindow   öffnet das Fenster und kehrt erst nach dem Schließen zurück

$script:webViewDir = Join-Path $PSScriptRoot 'webview2'
$script:windowDataDir = Join-Path $env:APPDATA 'ProjectHub'

function Test-WebView2 {
  try {
    Add-Type -AssemblyName System.Windows.Forms, System.Drawing
    Add-Type -Path (Join-Path $script:webViewDir 'Microsoft.Web.WebView2.Core.dll')
    Add-Type -Path (Join-Path $script:webViewDir 'Microsoft.Web.WebView2.WinForms.dll')
    $arch = if ([Environment]::Is64BitProcess) { 'x64' } else { 'x86' }
    [Microsoft.Web.WebView2.Core.CoreWebView2Environment]::SetLoaderDllFolderPath((Join-Path $script:webViewDir $arch))
    # Wirft eine Ausnahme, wenn die WebView2-Laufzeit fehlt
    return [bool][Microsoft.Web.WebView2.Core.CoreWebView2Environment]::GetAvailableBrowserVersionString()
  } catch {
    return $false
  }
}

# Eigene Taskleisten-Gruppe statt „Windows PowerShell“; Titelleiste hell oder dunkel wie ProjectHub
Add-Type -Namespace ProjectHub -Name Shell -MemberDefinition @'
[System.Runtime.InteropServices.DllImport("shell32.dll", CharSet = System.Runtime.InteropServices.CharSet.Unicode)]
public static extern int SetCurrentProcessExplicitAppUserModelID(string appId);

[System.Runtime.InteropServices.DllImport("dwmapi.dll")]
private static extern int DwmSetWindowAttribute(System.IntPtr hwnd, int attribute, ref int value, int size);

// Dunkle Titelleiste (Windows 10 ab 20H1 / Windows 11) und auf Windows 11 die Farbe von ProjectHub
public static void SetTitleBar(System.IntPtr hwnd, bool dark) {
  int on = dark ? 1 : 0;
  DwmSetWindowAttribute(hwnd, 20, ref on, 4);                  // DWMWA_USE_IMMERSIVE_DARK_MODE
  int caption = dark ? 0x001F1814 : unchecked((int)0xFFFFFFFF); // #14181f als 0x00BBGGRR, sonst Standard
  DwmSetWindowAttribute(hwnd, 35, ref caption, 4);             // DWMWA_CAPTION_COLOR
  // Rahmen neu zeichnen lassen, sonst bleibt die alte Farbe bis zum nächsten Größenwechsel stehen
  SetWindowPos(hwnd, System.IntPtr.Zero, 0, 0, 0, 0, 0x0001 | 0x0002 | 0x0004 | 0x0010 | 0x0020);
}

[System.Runtime.InteropServices.DllImport("user32.dll")]
private static extern bool SetWindowPos(System.IntPtr hwnd, System.IntPtr after, int x, int y, int cx, int cy, uint flags);
'@

# Hell oder dunkel laut Windows-Einstellung (bis ProjectHub sein eigenes Farbschema meldet)
function Test-SystemDarkMode {
  try {
    return (Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize' -ErrorAction Stop).AppsUseLightTheme -eq 0
  } catch {
    return $false
  }
}

function Show-ProjectHubWindow([string]$Url, [string]$IconFile) {
  # Nur ein Fenster: ein zweiter Start holt das vorhandene nach vorn
  $created = $false
  $mutex = New-Object System.Threading.Mutex($true, 'Local\ProjectHubWindow', [ref]$created)
  $activate = New-Object System.Threading.EventWaitHandle($false, 'AutoReset', 'Local\ProjectHubActivate')
  if (-not $created) {
    [void]$activate.Set()
    return
  }

  [void][ProjectHub.Shell]::SetCurrentProcessExplicitAppUserModelID('ProjectHub.App')
  [System.Windows.Forms.Application]::EnableVisualStyles()

  $form = New-Object System.Windows.Forms.Form
  $form.Text = 'ProjectHub'
  $form.BackColor = [System.Drawing.ColorTranslator]::FromHtml('#14181f')
  $form.StartPosition = 'Manual'
  $form.MinimumSize = New-Object System.Drawing.Size(640, 420)
  if (Test-Path -LiteralPath $IconFile) { $form.Icon = New-Object System.Drawing.Icon($IconFile) }
  $startDark = Test-SystemDarkMode
  if (-not $startDark) { $form.BackColor = [System.Drawing.ColorTranslator]::FromHtml('#f3f4f7') }
  $form.add_HandleCreated({ [ProjectHub.Shell]::SetTitleBar($form.Handle, $startDark) }.GetNewClosure())
  $form.add_Shown({ [ProjectHub.Shell]::SetTitleBar($form.Handle, $startDark) }.GetNewClosure())

  # Größe und Position vom letzten Mal (nur, wenn sie auf einen vorhandenen Bildschirm passen)
  $dataDir = $script:windowDataDir   # lokal, damit die Ereignis-Handler (Closures) ihn sehen
  $stateFile = Join-Path $dataDir 'fenster.json'
  $bounds = New-Object System.Drawing.Rectangle(80, 60, 1360, 860)
  $maximized = $false
  try {
    $saved = Get-Content -LiteralPath $stateFile -Raw -Encoding UTF8 | ConvertFrom-Json
    $rect = New-Object System.Drawing.Rectangle([int]$saved.x, [int]$saved.y, [int]$saved.width, [int]$saved.height)
    if ([System.Windows.Forms.Screen]::AllScreens | Where-Object { $_.WorkingArea.IntersectsWith($rect) }) { $bounds = $rect }
    $maximized = [bool]$saved.maximized
  } catch { }
  $form.Bounds = $bounds
  if ($maximized) { $form.WindowState = 'Maximized' }

  $view = New-Object Microsoft.Web.WebView2.WinForms.WebView2
  $props = New-Object Microsoft.Web.WebView2.WinForms.CoreWebView2CreationProperties
  $props.UserDataFolder = Join-Path $dataDir 'WebView2'
  $view.CreationProperties = $props
  $view.DefaultBackgroundColor = $form.BackColor
  $view.Dock = 'Fill'
  $form.Controls.Add($view)

  $view.add_CoreWebView2InitializationCompleted({
    param($s, $e)
    if (-not $e.IsSuccess) {
      [System.Windows.Forms.MessageBox]::Show("ProjectHub konnte nicht gestartet werden:`n$($e.InitializationException.Message)",
        'ProjectHub', 'OK', 'Error') | Out-Null
      $form.Close()
      return
    }
    $core = $view.CoreWebView2
    $core.Settings.IsStatusBarEnabled = $false
    $core.Settings.IsPasswordAutosaveEnabled = $false
    $core.Settings.IsGeneralAutofillEnabled = $false
    $core.add_DocumentTitleChanged({ $form.Text = $view.CoreWebView2.DocumentTitle })
    # ProjectHub meldet sein Farbschema (theme.js) – die Titelleiste zieht mit
    $core.add_WebMessageReceived({
      param($s, $args2)
      $message = $args2.TryGetWebMessageAsString()
      if ($message -eq 'theme:dark' -or $message -eq 'theme:light') {
        [ProjectHub.Shell]::SetTitleBar($form.Handle, $message -eq 'theme:dark')
      }
    })
    # Links auf andere Seiten im Standard-Browser öffnen, nicht im ProjectHub-Fenster
    $core.add_NewWindowRequested({
      param($s, $args2)
      $args2.Handled = $true
      if ($args2.Uri -match '^https?://') { Start-Process $args2.Uri }
    })
    $core.add_NavigationStarting({
      param($s, $args2)
      if (-not $args2.Uri.StartsWith($Url, [System.StringComparison]::OrdinalIgnoreCase) -and $args2.Uri -match '^https?://') {
        $args2.Cancel = $true
        Start-Process $args2.Uri
      }
    }.GetNewClosure())
  }.GetNewClosure())

  # Zweiter Start: vorhandenes Fenster nach vorn holen
  $timer = New-Object System.Windows.Forms.Timer
  $timer.Interval = 400
  $timer.add_Tick({
    if ($activate.WaitOne(0)) {
      if ($form.WindowState -eq 'Minimized') { $form.WindowState = 'Normal' }
      $form.Activate()
      $form.TopMost = $true
      $form.TopMost = $false
    }
  }.GetNewClosure())
  $timer.Start()

  $form.add_FormClosing({
    $timer.Stop()
    $r = if ($form.WindowState -eq 'Normal') { $form.Bounds } else { $form.RestoreBounds }
    try {
      New-Item -ItemType Directory -Force -Path $dataDir | Out-Null
      @{ x = $r.X; y = $r.Y; width = $r.Width; height = $r.Height; maximized = ($form.WindowState -eq 'Maximized') } |
        ConvertTo-Json | Set-Content -LiteralPath $stateFile -Encoding UTF8
    } catch { }
  }.GetNewClosure())

  $view.Source = [Uri]$Url
  [System.Windows.Forms.Application]::Run($form)

  $view.Dispose()
  $mutex.ReleaseMutex()
  $mutex.Dispose()
  $activate.Dispose()
}
