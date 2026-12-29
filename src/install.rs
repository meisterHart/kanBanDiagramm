//! Einrichten für den angemeldeten Benutzer – ohne Administratorrechte.

use crate::update::EXE;
use std::path::{Path, PathBuf};
use std::{fs, io};

pub fn target() -> Option<PathBuf> {
    #[cfg(windows)]
    return Some(
        PathBuf::from(std::env::var_os("LOCALAPPDATA")?)
            .join("Programs")
            .join("ProjectHub")
            .join("ProjectHub.exe"),
    );
    #[cfg(not(windows))]
    return Some(PathBuf::from(std::env::var_os("HOME")?).join(".local/bin/projecthub"));
}

pub fn is_installed() -> bool {
    target().is_some_and(|t| t.exists())
}

/// Kopiert das Programm an seinen festen Platz und legt die Menüeinträge an
pub fn install() -> io::Result<PathBuf> {
    let target = target().ok_or_else(|| io::Error::other("Benutzerordner nicht gefunden"))?;
    let exe = EXE
        .clone()
        .ok_or_else(|| io::Error::other("Programmdatei nicht gefunden"))?;
    if fs::canonicalize(&exe).ok() != fs::canonicalize(&target).ok() {
        if let Some(dir) = target.parent() {
            fs::create_dir_all(dir)?;
        }
        // Läuft die alte Fassung noch, lässt sich die Datei nur umbenennen, nicht überschreiben
        let new = target.with_extension("neu");
        let old = target.with_extension("alt");
        fs::copy(&exe, &new)?;
        let _ = fs::remove_file(&old);
        if target.exists() {
            fs::rename(&target, &old)?;
        }
        fs::rename(&new, &target)?;
        let _ = fs::remove_file(&old);
    }
    shortcuts(&target)?;
    Ok(target)
}

#[cfg(windows)]
fn shortcuts(exe: &Path) -> io::Result<()> {
    // Verknüpfungen kann Windows nur über seine Shell anlegen
    const SCRIPT: &str = "$ErrorActionPreference='Stop'; $s=New-Object -ComObject WScript.Shell; \
        foreach($d in [Environment]::GetFolderPath('Desktop'),[Environment]::GetFolderPath('Programs')){ \
        $l=$s.CreateShortcut((Join-Path $d 'ProjectHub.lnk')); $l.TargetPath=$env:PH_EXE; $l.Arguments=''; \
        $l.WorkingDirectory=(Split-Path $env:PH_EXE); $l.IconLocation=\"$env:PH_EXE,0\"; $l.WindowStyle=1; \
        $l.Description='ProjectHub'; $l.Save() }";
    let status = crate::hidden_powershell(SCRIPT)
        .env("PH_EXE", exe)
        .status()?;
    if status.success() {
        Ok(())
    } else {
        Err(io::Error::other(
            "Verknüpfungen konnten nicht angelegt werden",
        ))
    }
}

#[cfg(not(windows))]
fn shortcuts(exe: &Path) -> io::Result<()> {
    use std::os::unix::fs::PermissionsExt;
    fs::set_permissions(exe, fs::Permissions::from_mode(0o755))?;
    let share = std::env::var_os("XDG_DATA_HOME")
        .map(PathBuf::from)
        .or_else(|| Some(PathBuf::from(std::env::var_os("HOME")?).join(".local/share")))
        .ok_or_else(|| io::Error::other("Benutzerordner nicht gefunden"))?;
    let icons = share.join("icons/hicolor/512x512/apps");
    let apps = share.join("applications");
    fs::create_dir_all(&icons)?;
    fs::create_dir_all(&apps)?;
    fs::write(
        icons.join("projecthub.png"),
        include_bytes!("../app/icons/icon-512.png"),
    )?;
    let entry = format!(
        "[Desktop Entry]\nType=Application\nName=ProjectHub\nComment=Kanban-Boards\nExec=\"{}\"\nIcon=projecthub\n\
         Terminal=false\nCategories=Office;ProjectManagement;\nStartupWMClass=projecthub\n",
        exe.display()
    );
    fs::write(apps.join("projecthub.desktop"), entry)
}
