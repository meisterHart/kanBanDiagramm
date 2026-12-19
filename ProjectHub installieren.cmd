@echo off
rem Legt die ProjectHub-Verknuepfungen auf dem Desktop und im Startmenue an.
rem Einfach doppelklicken. Erneut ausfuehren, wenn der Ordner verschoben wurde.
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0windows\installieren.ps1" %*
echo.
pause
