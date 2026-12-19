# ProjectHub

Kanban-Boards mit Bereichen, Checklisten, Notizen, verschlüsselter Sicherung und Verlauf.

## Auf einem Windows-PC einrichten

Doppelklick auf **`ProjectHub installieren.cmd`**. Das legt „ProjectHub“ auf dem Desktop und im
Startmenü an. ProjectHub öffnet dann in einem **eigenen Fenster** – unabhängig vom Standard-Browser.
Administratorrechte sind nicht nötig.

Das Fenster nutzt **WebView2**, die Anzeige-Komponente von Windows (auch von Teams und Outlook
verwendet; unter Windows 11 immer vorhanden). Fehlt sie doch einmal, öffnet ProjectHub
automatisch im Browser. WebView2 lässt sich bei Microsoft ohne Administratorrechte nachinstallieren
(„Evergreen Bootstrapper“), danach `ProjectHub installieren.cmd` erneut ausführen.

## Daten und Rechnerwechsel

- Boards, Einstellungen und Verlauf liegen unter `%APPDATA%\ProjectHub`, nicht in diesem Ordner.
- Neuer Rechner: diesen Ordner kopieren, `ProjectHub installieren.cmd` ausführen und entweder
  `%APPDATA%\ProjectHub` mitnehmen oder die verschlüsselte Sicherung wiederherstellen.
- Das Sicherungs-Passwort einmal im ProjectHub-Fenster eingeben (Einstellungen → Sicherung).

## Ordner

| Ordner / Datei | Inhalt |
|---|---|
| `ProjectHub installieren.cmd` | Einrichtung auf dem PC (Verknüpfungen) |
| `app\` | die Web-App selbst: Seiten, `css\`, `js\`, `icons\` |
| `windows\` | PC-Betrieb: lokaler Server, Starter, ProjectHub-Fenster, Installationsskript |
| `windows\webview2\` | Bibliotheken von Microsoft für das Fenster (signiert, NuGet-Paket Microsoft.Web.WebView2) |
| `nas\` | NAS-Betrieb (Docker): Server, `docker-compose.yml`, Tailscale-Weiterleitung |
| `nas\NAS-Paket\` | wird von `nas\NAS-Paket-erstellen.ps1` erzeugt und aufs NAS hochgeladen |
| `Version-veroeffentlichen.ps1` | neue Version auf GitHub veröffentlichen |

## Updates über GitHub

Der aktuelle Stand liegt auf GitHub: https://github.com/meisterHart/kanBanDiagramm
Die Versionsnummer steht in `app\version.json`.

- **Auf den Geräten:** ProjectHub fragt beim Start und alle 6 Stunden auf GitHub nach einer neuen
  Version. Gibt es eine, erscheint oben eine Leiste „Neue Version verfügbar“. **Jetzt aktualisieren**
  lädt die neuen Programmdateien, ersetzt sie und lädt die Seite neu. Boards, Einstellungen und
  Sicherungen bleiben unberührt. Von Hand prüfen: Einstellungen → Version → „Nach Updates suchen“.
- **Andere Geräte am selben Server** (z. B. iPad am NAS) zeigen nach dem Update „Neu laden“.
- **Neue Version veröffentlichen** (auf dem Entwicklungs-PC):

  ```powershell
  .\Version-veroeffentlichen.ps1 -Notizen "Was sich geändert hat"
  ```

  Das zählt die Versionsnummer hoch, committet und pusht zu GitHub. Ohne neue Versionsnummer
  melden die Geräte kein Update.
- Ein Ordner mit `.git` (Entwicklungsordner) aktualisiert sich nicht selbst, dort gilt `git pull`.

## Einmalig: Umstellung auf Updates per Knopfdruck

Geräte mit einer älteren Version (ohne Update-Leiste) brauchen **ein letztes Mal** ein Update von Hand:

- **Windows-PC:** das Repo von GitHub als ZIP herunterladen („Code → Download ZIP“) und den Inhalt
  über den bisherigen ProjectHub-Ordner kopieren.
- **NAS:**
  1. `nas\NAS-Paket-erstellen.ps1` ausführen (Rechtsklick → „Mit PowerShell ausführen“).
  2. Auf dem NAS in `/volume1/docker/projectHub` den Ordner `app` durch
     `nas\NAS-Paket\projectHub\app` ersetzen.
  3. In `docker-compose.yml` auf dem NAS die Zeile `./app:/app:ro` in `./app:/app` ändern
     (ohne `:ro`, sonst darf ProjectHub keine Updates schreiben) und das Projekt in der
     Docker-App neu erstellen.
