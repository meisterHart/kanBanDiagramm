//! Dateien: Boards, Einstellungen, Verlauf und Sicherungen.

use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::collections::HashSet;
use std::fs;
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

/// Internes Dateiformat-Kennzeichen, bleibt unverändert, damit ältere Sicherungen lesbar bleiben
const ENCRYPTED_FORMAT: &str = "kanban-backup-encrypted";

pub struct Store {
    pub dir: PathBuf,
    /// Verhindert, dass sich zwei Schreibzugriffe überholen
    lock: Mutex<()>,
    last_prune: Mutex<Option<Instant>>,
}

pub enum SaveResult {
    Saved(String),
    Conflict(String),
}

pub fn now_ms() -> i64 {
    to_ms(SystemTime::now())
}

fn to_ms(t: SystemTime) -> i64 {
    t.duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_millis() as i64)
}

pub fn sha256_hex(data: &[u8]) -> String {
    Sha256::digest(data)
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}

/// Liest JSON; Dateien der früheren PowerShell-Fassung können mit einem BOM beginnen
pub fn read_json(file: &Path) -> Option<Value> {
    let text = fs::read_to_string(file).ok()?;
    serde_json::from_str(text.trim_start_matches('\u{feff}')).ok()
}

/// Erst in eine Temp-Datei schreiben, dann umbenennen – die Datei ist nie halb geschrieben.
/// Die vorherige Fassung bleibt als .bak erhalten.
pub fn write_atomic(file: &Path, content: &[u8]) -> io::Result<()> {
    if let Some(dir) = file.parent() {
        fs::create_dir_all(dir)?;
    }
    let with = |ext: &str| {
        let mut name = file.as_os_str().to_owned();
        name.push(ext);
        PathBuf::from(name)
    };
    let tmp = with(".tmp");
    let mut f = fs::File::create(&tmp)?;
    f.write_all(content)?;
    f.sync_all()?;
    drop(f);
    if file.exists() {
        fs::copy(file, with(".bak"))?;
    }
    fs::rename(&tmp, file)
}

impl Store {
    pub fn new(dir: PathBuf) -> io::Result<Self> {
        fs::create_dir_all(&dir)?;
        Ok(Self {
            dir,
            lock: Mutex::new(()),
            last_prune: Mutex::new(None),
        })
    }

    fn guard(&self) -> std::sync::MutexGuard<'_, ()> {
        self.lock.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn data_file(&self) -> PathBuf {
        self.dir.join("data.json")
    }
    fn settings_file(&self) -> PathBuf {
        self.dir.join("settings.json")
    }
    fn log_file(&self) -> PathBuf {
        self.dir.join("log.jsonl")
    }
    fn config_file(&self) -> PathBuf {
        self.dir.join("config.json")
    }

    // ---- Boards ----

    /// Inhalt und Version der Boards. Nur „Datei fehlt“ gilt als leer – ein Lesefehler wird gemeldet,
    /// damit die App nicht versehentlich mit einem leeren Stand weiterarbeitet.
    pub fn data(&self) -> io::Result<(Option<Vec<u8>>, String)> {
        match fs::read(self.data_file()) {
            Ok(buf) => {
                let etag = format!("\"{}\"", &sha256_hex(&buf)[..32]);
                Ok((Some(buf), etag))
            }
            Err(e) if e.kind() == io::ErrorKind::NotFound => Ok((None, "\"0\"".into())),
            Err(e) => Err(e),
        }
    }

    pub fn data_modified(&self) -> i64 {
        fs::metadata(self.data_file())
            .and_then(|m| m.modified())
            .map_or(0, to_ms)
    }

    /// Speichert die Boards. Hat inzwischen ein anderes Gerät gespeichert, gibt es einen Konflikt.
    pub fn save_data(&self, body: &[u8], if_match: Option<&str>) -> io::Result<SaveResult> {
        let _g = self.guard();
        if let Some(expected) = if_match {
            let current = self.data()?.1;
            if expected != current {
                return Ok(SaveResult::Conflict(current));
            }
        }
        write_atomic(&self.data_file(), body)?;
        Ok(SaveResult::Saved(self.data()?.1))
    }

    // ---- Einstellungen ----

    pub fn settings(&self) -> Value {
        read_json(&self.settings_file()).unwrap_or_else(|| json!({}))
    }

    pub fn save_settings(&self, body: &[u8]) -> io::Result<()> {
        let _g = self.guard();
        write_atomic(&self.settings_file(), body)
    }

    pub fn backup_folder(&self) -> Option<PathBuf> {
        let folder = read_json(&self.config_file())?
            .get("backupFolder")?
            .as_str()?
            .to_owned();
        (!folder.is_empty()).then(|| PathBuf::from(folder))
    }

    pub fn set_backup_folder(&self, folder: &Path) -> io::Result<()> {
        let config = json!({ "backupFolder": folder.to_string_lossy() });
        write_atomic(&self.config_file(), config.to_string().as_bytes())
    }

    // ---- Verlauf (ein Eintrag je Zeile) ----

    fn log_lines(&self) -> io::Result<Vec<String>> {
        match fs::read(self.log_file()) {
            Ok(b) => Ok(String::from_utf8_lossy(&b)
                .trim_start_matches('\u{feff}')
                .lines()
                .filter(|l| !l.trim().is_empty())
                .map(str::to_owned)
                .collect()),
            Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(Vec::new()),
            Err(e) => Err(e),
        }
    }

    /// Die neuesten Einträge zuerst; defekte Zeilen werden übersprungen
    pub fn log(&self, limit: usize) -> io::Result<Vec<Value>> {
        Ok(self
            .log_lines()?
            .iter()
            .rev()
            .filter_map(|l| serde_json::from_str(l).ok())
            .take(limit)
            .collect())
    }

    pub fn append_log(&self, entries: &[Value]) -> io::Result<usize> {
        let _g = self.guard();
        // Bereits gespeicherte Einträge (gleiche id) nicht doppelt ablegen
        let mut known: HashSet<String> = self
            .log_lines()?
            .iter()
            .filter_map(|l| serde_json::from_str::<Value>(l).ok())
            .filter_map(|e| e.get("id")?.as_str().map(str::to_owned))
            .collect();
        let mut out = String::new();
        let mut count = 0;
        for e in entries
            .iter()
            .filter(|e| e.get("ts").is_some_and(Value::is_number))
            .take(2000)
        {
            if let Some(id) = e.get("id").and_then(Value::as_str) {
                if !known.insert(id.to_owned()) {
                    continue;
                }
            }
            out.push_str(&e.to_string());
            out.push('\n');
            count += 1;
        }
        if count > 0 {
            let mut f = fs::OpenOptions::new()
                .create(true)
                .append(true)
                .open(self.log_file())?;
            f.write_all(out.as_bytes())?;
        }
        self.prune_log()?;
        Ok(count)
    }

    /// Alte Einträge entfernen (Frist aus den Einstellungen, Standard 1 Jahr) – höchstens stündlich
    fn prune_log(&self) -> io::Result<()> {
        let mut last = self.last_prune.lock().unwrap_or_else(|e| e.into_inner());
        if last.is_some_and(|t| t.elapsed() < Duration::from_secs(3600)) {
            return Ok(());
        }
        *last = Some(Instant::now());
        let days = self
            .settings()
            .get("logRetentionDays")
            .and_then(Value::as_i64)
            .unwrap_or(365);
        if days <= 0 {
            return Ok(());
        }
        let limit = now_ms() - days * 86_400_000;
        let lines = self.log_lines()?;
        let kept: Vec<&String> = lines
            .iter()
            .filter(|l| {
                let ts = serde_json::from_str::<Value>(l)
                    .ok()
                    .and_then(|e| e.get("ts")?.as_i64());
                ts.is_none_or(|ts| ts >= limit)
            })
            .collect();
        if kept.len() != lines.len() {
            let text: String = kept.iter().map(|l| format!("{l}\n")).collect();
            write_atomic(&self.log_file(), text.as_bytes())?;
        }
        Ok(())
    }
}

// ---- Sicherungen ----

/// projecthub-backup-<Zeitstempel>.json; ältere heißen kanban-backup-…
pub fn is_backup_name(name: &str) -> bool {
    ["projecthub-backup-", "kanban-backup-"].iter().any(|p| {
        name.strip_prefix(p)
            .and_then(|r| r.strip_suffix(".json"))
            .is_some_and(|s| {
                !s.is_empty()
                    && s.chars()
                        .all(|c| c.is_ascii_digit() || c == '_' || c == '-')
            })
    })
}

/// Beginnt die Datei mit { "format": "kanban-backup-encrypted" … ?
pub fn is_encrypted(head: &[u8]) -> bool {
    let text: String = String::from_utf8_lossy(&head[..head.len().min(200)])
        .chars()
        .filter(|c| !c.is_whitespace() && *c != '\u{feff}')
        .collect();
    text.starts_with(&format!("{{\"format\":\"{ENCRYPTED_FORMAT}\""))
}

/// Dateinamen der Sicherungen, neueste zuerst (nach Zeitstempel, unabhängig vom Präfix)
pub fn list_backups(folder: &Path) -> io::Result<Vec<String>> {
    let mut names: Vec<String> = fs::read_dir(folder)?
        .filter_map(|e| e.ok()?.file_name().into_string().ok())
        .filter(|n| is_backup_name(n))
        .collect();
    let key = |n: &String| {
        n.split_once("-backup-")
            .map_or(String::new(), |x| x.1.to_owned())
    };
    names.sort_by_key(|n| std::cmp::Reverse(key(n)));
    Ok(names)
}

pub fn backup_info(folder: &Path, name: &str) -> io::Result<Value> {
    let file = folder.join(name);
    let meta = fs::metadata(&file)?;
    let mut head = Vec::new();
    fs::File::open(&file)?.take(200).read_to_end(&mut head)?;
    let modified: chrono::DateTime<chrono::Utc> = meta.modified()?.into();
    Ok(
        json!({ "name": name, "size": meta.len(), "modified": modified.to_rfc3339(), "encrypted": is_encrypted(&head) }),
    )
}

/// Schreibt eine Sicherung und behält nur die neuesten `keep` (0 = alle)
pub fn write_backup(folder: &Path, body: &[u8], keep: usize) -> io::Result<String> {
    let name = format!("projecthub-backup-{}.json", timestamp());
    let tmp = folder.join(format!("{name}.tmp"));
    fs::write(&tmp, body)?;
    fs::rename(&tmp, folder.join(&name))?;
    if keep > 0 {
        for old in list_backups(folder)?.iter().skip(keep) {
            fs::remove_file(folder.join(old))?;
        }
    }
    Ok(name)
}

/// Ortszeit für Dateinamen. Im NAS-Container gibt es keine Zeitzonen-Dateien, daher zählt dort TZ.
fn timestamp() -> String {
    const FORMAT: &str = "%Y-%m-%d_%H-%M-%S";
    match std::env::var("TZ")
        .ok()
        .and_then(|t| t.parse::<chrono_tz::Tz>().ok())
    {
        Some(tz) => chrono::Utc::now()
            .with_timezone(&tz)
            .format(FORMAT)
            .to_string(),
        None => chrono::Local::now().format(FORMAT).to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp(name: &str) -> PathBuf {
        let dir =
            std::env::temp_dir().join(format!("projecthub-test-{}-{name}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn conflict_is_detected() {
        let s = Store::new(temp("conflict")).unwrap();
        assert_eq!(s.data().unwrap().1, "\"0\"");
        let SaveResult::Saved(first) = s.save_data(b"{\"a\":1}", Some("\"0\"")).unwrap() else {
            panic!()
        };
        assert!(
            matches!(s.save_data(b"{\"a\":2}", Some("\"0\"")).unwrap(), SaveResult::Conflict(e) if e == first)
        );
        assert_eq!(s.data().unwrap().0.unwrap(), b"{\"a\":1}");
        s.save_data(b"{\"a\":3}", Some(&first)).unwrap();
        assert_eq!(fs::read(s.dir.join("data.json.bak")).unwrap(), b"{\"a\":1}");
    }

    #[test]
    fn log_skips_duplicates_and_old_entries() {
        let s = Store::new(temp("log")).unwrap();
        let now = now_ms();
        let e = |id: &str, ts: i64| json!({ "id": id, "ts": ts });
        assert_eq!(
            s.append_log(&[e("a", now), e("a", now), e("alt", 1000)])
                .unwrap(),
            2
        );
        assert_eq!(s.append_log(&[e("a", now), e("b", now)]).unwrap(), 1);
        let ids: Vec<_> = s
            .log(10)
            .unwrap()
            .iter()
            .map(|e| e["id"].as_str().unwrap().to_owned())
            .collect();
        assert_eq!(ids, ["b", "a"]);
    }

    #[test]
    fn backup_names() {
        assert!(is_backup_name("projecthub-backup-2026-11-16_14-05-09.json"));
        assert!(is_backup_name("kanban-backup-2026-11-16.json"));
        assert!(!is_backup_name("projecthub-backup-../../x.json"));
        assert!(!is_backup_name("projecthub-backup-.json"));
        assert!(is_encrypted(
            b"{ \"format\" : \"kanban-backup-encrypted\", \"x\":1}"
        ));
        assert!(!is_encrypted(b"{\"boards\":[]}"));
    }

    #[test]
    fn keeps_newest_backups_across_prefixes() {
        let dir = temp("backups");
        for n in [
            "kanban-backup-2020-01-01_00-00-00.json",
            "projecthub-backup-2019-01-01_00-00-00.json",
            "fremd.json",
        ] {
            fs::write(dir.join(n), "{}").unwrap();
        }
        let new = write_backup(&dir, b"{}", 2).unwrap();
        assert_eq!(
            list_backups(&dir).unwrap(),
            [new, "kanban-backup-2020-01-01_00-00-00.json".into()]
        );
        assert!(dir.join("fremd.json").exists());
    }
}
