# ProjectHub

Kanban-Boards mit Bereichen, Checklisten, Notizen, verschlüsselter Sicherung und Verlauf.
Ein einziges Programm in Rust für **Windows**, **Linux** und das **NAS**.

Alle fertigen Programme: https://github.com/meisterHart/kanBanDiagramm/releases/latest

## Windows

1. `projecthub-windows-x64.exe` herunterladen und doppelklicken.
2. Die Frage „ProjectHub auf diesem PC einrichten?“ mit **Ja** beantworten. Das legt Symbole auf dem
   Desktop und im Startmenü an. Administratorrechte sind nicht nötig.

Das Programm ist nicht signiert. Windows zeigt deshalb beim ersten Start evtl. „Der Computer wurde durch
Windows geschützt“ → **Weitere Informationen** → **Trotzdem ausführen**.

Das Fenster nutzt WebView2 (unter Windows 11 immer vorhanden). Fehlt es, öffnet sich ProjectHub im Browser.

## Linux

```sh
curl -fsSL https://raw.githubusercontent.com/meisterHart/kanBanDiagramm/main/linux/installieren.sh | sh
```

Das richtet ProjectHub ohne root im Anwendungsmenü ein. Für das eigene Fenster braucht es WebKitGTK 4.1
(Ubuntu 22.04 oder neuer: `sudo apt install libwebkit2gtk-4.1-0`). Fehlt es, öffnet sich ProjectHub im
Browser. Auf ARM-Geräten läuft ProjectHub immer im Browser.

## NAS (Docker)

1. `projecthub-nas-arm64.zip` oder `projecthub-nas-x64.zip` herunterladen (je nach Prozessor) und den Ordner
   `projectHub` nach `/volume1/docker/` hochladen.
2. In `docker-compose.yml` das Passwort und den Tailscale-Schlüssel eintragen und das Projekt starten.
3. Vorhandene Boards mitnehmen: `data.json` und `settings.json` aus dem Datenordner des PCs in den Ordner
   `data` kopieren, bevor der Container zum ersten Mal startet.

## Daten

| System | Datenordner |
|---|---|
| Windows | `%APPDATA%\ProjectHub` |
| Linux | `~/.local/share/projecthub` |
| NAS | `/volume1/docker/projectHub/data` |

Die App auf einem PC speichert auf diesem PC. **Gemeinsame Boards auf mehreren Geräten** gibt es über das
NAS: Dort auf jedem Gerät im Browser anmelden und als App installieren bzw. zum Home-Bildschirm hinzufügen.

## Updates

ProjectHub fragt beim Start und alle 6 Stunden nach einer neuen Version und zeigt dann oben eine Leiste.
**Jetzt aktualisieren** lädt das neue Programm, prüft die Prüfsumme und startet neu. Klappt die Abfrage
nicht, versucht ProjectHub es jede Minute wieder, sobald das Netz da ist sofort.

### Umstieg von Version 1.x

- **Windows mit Update-Leiste (1.1):** „Jetzt aktualisieren“, danach ProjectHub schließen und über das
  Desktop-Symbol starten. Das richtet das neue Programm ein; die Daten bleiben, wo sie sind.
- **NAS mit Update-Leiste (1.1):** „Jetzt aktualisieren“ genügt.
- **Ältere Fassungen:** wie oben neu einrichten. Vorhandene Daten werden übernommen.

## Entwicklung

| Ordner | Inhalt |
|---|---|
| `src\` | das Programm (Rust): Server, Fenster, Updates, Einrichtung |
| `app\` | die Oberfläche (HTML, CSS, JavaScript), wird ins Programm eingebettet |
| `linux\` | Installationsskript und Prüfskript für Linux |
| `nas\` | Docker-Projekt; `server.js` nur für den Umstieg von 1.x |
| `windows\` | nur für den Umstieg von 1.x |

```powershell
cargo run                 # starten (Entwicklungsfassung liest app\ direkt von der Platte)
cargo build --release     # fertiges Programm: target\release\projecthub.exe
cargo run --bin veroeffentlichen -- "Was sich geändert hat"   # neue Version auf GitHub
```

Unter Linux zusätzlich `sudo apt install build-essential pkg-config libwebkit2gtk-4.1-dev`.
Beim Testen halten `PROJECTHUB_PORT` und `PROJECTHUB_DATA_DIR` die echten Daten heraus.
