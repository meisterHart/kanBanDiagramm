//! Veröffentlicht den aktuellen Stand als neue Version (nur auf dem Entwicklungs-PC):
//!   cargo run --bin veroeffentlichen -- "Was sich geändert hat" [2.1.0]
//! Ohne Versionsnummer wird die letzte Stelle hochgezählt. Der Tag lässt GitHub die Programme
//! bauen; sind sie fertig, melden die Geräte das Update.

use serde_json::{json, Value};
use std::process::Command;

const FILE: &str = "app/version.json";

fn git(args: &[&str]) -> Result<(), String> {
    let program = if cfg!(windows) && Command::new("git").arg("--version").output().is_err() {
        r"C:\Program Files\Git\cmd\git.exe"
    } else {
        "git"
    };
    let status = Command::new(program)
        .args(args)
        .status()
        .map_err(|e| format!("Git: {e}"))?;
    status
        .success()
        .then_some(())
        .ok_or_else(|| format!("„git {}“ ist fehlgeschlagen", args[0]))
}

fn parse(version: &str) -> Option<Vec<u32>> {
    let parts: Vec<u32> = version
        .split('.')
        .map(|p| p.parse().ok())
        .collect::<Option<_>>()?;
    (parts.len() == 3).then_some(parts)
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let mut args = std::env::args().skip(1);
    let notes = args.next().ok_or("Bitte angeben, was sich geändert hat.")?;
    let old = serde_json::from_slice::<Value>(&std::fs::read(FILE)?)?["version"]
        .as_str()
        .unwrap_or("")
        .to_owned();
    let version = args.next().unwrap_or_else(|| {
        let mut p = parse(&old).unwrap_or_else(|| vec![0, 0, 0]);
        p[2] += 1;
        format!("{}.{}.{}", p[0], p[1], p[2])
    });
    if parse(&version).ok_or("Die Versionsnummer muss die Form 1.2.3 haben.")?
        < parse(&old).unwrap_or_default()
    {
        return Err(format!("{version} ist älter als {old}.").into());
    }
    let date = chrono::Local::now().format("%Y-%m-%d").to_string();
    let info = json!({ "version": version, "date": date, "notes": notes });
    std::fs::write(FILE, serde_json::to_string_pretty(&info)? + "\n")?;
    let tag = format!("v{version}");
    git(&["add", "-A"])?;
    git(&["commit", "-m", &format!("Version {version}: {notes}")])?;
    git(&["tag", "-a", &tag, "-m", &notes])?;
    git(&["push", "origin", "HEAD", &tag])?;
    println!("Version {version} ist unterwegs. GitHub baut die Programme (etwa 10 Minuten),\ndanach melden die Geräte das Update.");
    Ok(())
}
