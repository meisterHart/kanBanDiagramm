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

## NAS aktualisieren

1. `nas\NAS-Paket-erstellen.ps1` ausführen (Rechtsklick → „Mit PowerShell ausführen“).
2. Auf dem NAS in `/volume1/docker/projectHub` den Ordner `app` durch
   `nas\NAS-Paket\projectHub\app` ersetzen.
3. In der Docker-App den Container `projecthub` neu starten.
