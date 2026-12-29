//! Updates: fertige Programme aus den GitHub-Releases. Boards und Einstellungen liegen im
//! Datenordner und bleiben unberührt.

use crate::store::sha256_hex;
use serde_json::{json, Value};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, Instant};

pub const REPO_URL: &str = "https://github.com/meisterHart/kanBanDiagramm";

/// Name der Programmdatei im Release, passend zu diesem Programm
const ASSET: Option<&str> = if cfg!(all(windows, target_arch = "x86_64")) {
    Some("projecthub-windows-x64.exe")
} else if cfg!(all(
    target_os = "linux",
    target_arch = "x86_64",
    feature = "window"
)) {
    Some("projecthub-linux-x64")
} else if cfg!(all(target_os = "linux", target_arch = "x86_64")) {
    Some("projecthub-server-x64")
} else if cfg!(all(
    target_os = "linux",
    target_arch = "aarch64",
    not(feature = "window")
)) {
    Some("projecthub-server-arm64")
} else {
    None
};

/// Eigene Programmdatei. Beim Start festgehalten – nach dem Austausch zeigt Linux auf die alte Datei.
pub static EXE: LazyLock<Option<PathBuf>> = LazyLock::new(|| std::env::current_exe().ok());

#[derive(Default)]
pub struct Updater {
    cache: Mutex<Option<(Instant, Value)>>,
    running: Mutex<()>,
}

fn base_url() -> String {
    std::env::var("PROJECTHUB_UPDATE_URL")
        .unwrap_or_else(|_| format!("{REPO_URL}/releases/latest/download"))
}

fn download(name: &str, timeout: u64) -> Result<Vec<u8>, String> {
    #[allow(unused_mut)]
    let mut config = ureq::Agent::config_builder()
        .timeout_connect(Some(Duration::from_secs(10)))
        .timeout_global(Some(Duration::from_secs(timeout)));
    #[cfg(windows)]
    {
        config = config.tls_config(
            ureq::tls::TlsConfig::builder()
                .provider(ureq::tls::TlsProvider::NativeTls)
                .root_certs(ureq::tls::RootCerts::PlatformVerifier)
                .build(),
        );
    }
    let agent = ureq::Agent::new_with_config(config.build());
    let mut res = agent
        .get(format!("{}/{name}", base_url()))
        .call()
        .map_err(|e| match e {
            ureq::Error::StatusCode(404) => {
                "auf GitHub ist noch keine fertige Version veröffentlicht".to_owned()
            }
            ureq::Error::StatusCode(c) => format!("GitHub antwortet mit {c}"),
            ureq::Error::HostNotFound => "keine Internetverbindung".to_owned(),
            e => e.to_string(),
        })?;
    res.body_mut()
        .with_config()
        .limit(200 << 20)
        .read_to_vec()
        .map_err(|e| e.to_string())
}

fn numbers(v: &str) -> [u32; 3] {
    let mut parts = v
        .trim_start_matches('v')
        .split('.')
        .map(|p| p.parse().unwrap_or(0));
    std::array::from_fn(|_| parts.next().unwrap_or(0))
}

pub fn is_newer(latest: &str, current: &str) -> bool {
    numbers(latest) > numbers(current)
}

fn sibling(exe: &Path, ext: &str) -> PathBuf {
    let mut name = exe.as_os_str().to_owned();
    name.push(ext);
    PathBuf::from(name)
}

/// Kann sich dieses Programm selbst ersetzen? Sonst der Grund, warum nicht.
fn blocker() -> Result<PathBuf, String> {
    if ASSET.is_none() {
        return Err(
            "Für dieses System gibt es kein fertiges Programm – bitte selbst bauen.".into(),
        );
    }
    let exe = EXE.clone().ok_or("Programmdatei nicht gefunden.")?;
    if exe.components().any(|c| c.as_os_str() == "target") {
        return Err(
            "Dies ist eine Entwicklungsfassung – bitte mit „git pull“ aktualisieren.".into(),
        );
    }
    let probe = sibling(&exe, ".test");
    fs::write(&probe, b"ok").map_err(|_| {
        "Kein Schreibrecht im Programmordner – bitte von Hand aktualisieren.".to_owned()
    })?;
    let _ = fs::remove_file(probe);
    Ok(exe)
}

/// Reste des letzten Updates entfernen. Windows kann das laufende Programm nur umbenennen, und die
/// alte Fassung beendet sich evtl. gerade erst – daher im Hintergrund und mit etwas Geduld.
pub fn cleanup() {
    std::thread::spawn(|| {
        let Some(exe) = &*EXE else { return };
        for file in [sibling(exe, ".alt"), sibling(exe, ".test")] {
            for _ in 0..10 {
                if !file.exists() || fs::remove_file(&file).is_ok() {
                    break;
                }
                std::thread::sleep(Duration::from_secs(1));
            }
        }
    });
}

impl Updater {
    pub fn info(&self, current: &str, force: bool) -> Value {
        let mut cache = self.cache.lock().unwrap_or_else(|e| e.into_inner());
        let fresh = cache
            .as_ref()
            .is_some_and(|(t, _)| t.elapsed() < Duration::from_secs(600));
        let remote = match &*cache {
            Some((_, v)) if fresh && !force => Ok(v.clone()),
            _ => download("version.json", 20)
                .and_then(|b| serde_json::from_slice::<Value>(&b).map_err(|e| e.to_string())),
        };
        // Fehler nicht merken: Sobald das Netz wieder da ist, soll die nächste Abfrage klappen
        let (remote, error) = match remote {
            Ok(v) => {
                if !fresh || force {
                    *cache = Some((Instant::now(), v.clone()));
                }
                (v, None)
            }
            Err(e) => (json!({}), Some(e)),
        };
        let latest = remote["version"].as_str();
        let available = latest.is_some_and(|l| is_newer(l, current));
        let reason = if available { blocker().err() } else { None };
        json!({
            "current": current, "latest": latest, "notes": remote["notes"], "date": remote["date"],
            "error": error, "available": available, "canInstall": available && reason.is_none(),
            "reason": reason, "repo": REPO_URL,
        })
    }

    /// Lädt das neue Programm, prüft die Prüfsumme und tauscht die Programmdatei aus
    pub fn install(&self, current: &str) -> Result<String, String> {
        let _g = self
            .running
            .try_lock()
            .map_err(|_| "Das Update läuft bereits.".to_owned())?;
        let exe = blocker()?;
        let asset = ASSET.unwrap_or_default();
        let info: Value =
            serde_json::from_slice(&download("version.json", 20)?).map_err(|e| e.to_string())?;
        let version = info["version"].as_str().unwrap_or_default().to_owned();
        if !is_newer(&version, current) {
            return Err("ProjectHub ist bereits aktuell.".into());
        }
        let sums = String::from_utf8_lossy(&download("SHA256SUMS", 20)?).into_owned();
        let expected = sums
            .lines()
            .filter_map(|l| l.split_once(char::is_whitespace))
            .find(|(_, n)| n.trim().trim_start_matches('*') == asset)
            .map(|(h, _)| h.to_lowercase())
            .ok_or("Im Release fehlt das Programm für dieses System.")?;
        let program = download(asset, 600)?;
        if sha256_hex(&program) != expected {
            return Err("Die heruntergeladene Datei ist beschädigt (Prüfsumme falsch).".into());
        }
        replace(&exe, &program)
            .map_err(|e| format!("Programmdatei konnte nicht ersetzt werden: {e}"))?;
        Ok(version)
    }
}

fn replace(exe: &Path, program: &[u8]) -> std::io::Result<()> {
    let new = sibling(exe, ".neu");
    let old = sibling(exe, ".alt");
    fs::write(&new, program)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(&new, fs::Permissions::from_mode(0o755))?;
    }
    let _ = fs::remove_file(&old);
    fs::rename(exe, &old)?;
    if let Err(e) = fs::rename(&new, exe) {
        fs::rename(&old, exe)?; // zurück zum alten Programm
        return Err(e);
    }
    #[cfg(unix)]
    let _ = fs::remove_file(&old);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn versions() {
        assert!(is_newer("1.10.0", "1.9.9"));
        assert!(is_newer("2.0", "1.9.9"));
        assert!(!is_newer("2.0.0", "2.0"));
        assert!(!is_newer("", "1.0.0"));
    }
}
