//! ProjectHub: ein Programm für Windows, Linux und das NAS.
//!   projecthub              Fenster mit eingebautem Server (ohne Anzeige-Komponente: im Browser)
//!   projecthub --browser    im Standard-Browser öffnen
//!   projecthub install      für den angemeldeten Benutzer einrichten
//!   projecthub server       NAS-Betrieb: Netzwerk, Anmeldung mit PROJECTHUB_PASSWORD
#![cfg_attr(all(windows, not(debug_assertions)), windows_subsystem = "windows")]

mod auth;
mod install;
mod server;
mod store;
mod update;
#[cfg(feature = "window")]
mod window;

use server::{App, Mode, SERVER_VERSION};
use std::net::TcpListener;
use std::path::PathBuf;
use std::process::ExitCode;
use std::sync::atomic::Ordering;
use std::sync::Arc;
use std::time::Duration;
use store::Store;

type Error = Box<dyn std::error::Error>;

const DEFAULT_PORT: u16 = 8765;
/// Betrieb im Browser: nach 12 Stunden ohne Anfrage beenden
const IDLE_LIMIT: u32 = 12 * 60;

fn main() -> ExitCode {
    std::sync::LazyLock::force(&update::EXE);
    update::cleanup();
    let arg = std::env::args().nth(1).unwrap_or_default();
    let result = match arg.as_str() {
        "server" => run_nas(),
        "install" => run_install(),
        "--version" => {
            println!("{}", server::version());
            Ok(())
        }
        "" | "--browser" => run_desktop(arg == "--browser"),
        _ => {
            println!("Aufruf: projecthub [--browser | install | server | --version]");
            return ExitCode::from(2);
        }
    };
    match result {
        Ok(()) => ExitCode::SUCCESS,
        Err(e) => {
            eprintln!("ProjectHub: {e}");
            if arg != "server" {
                message(
                    &format!("ProjectHub konnte nicht gestartet werden:\n{e}"),
                    rfd::MessageLevel::Error,
                );
            }
            ExitCode::FAILURE
        }
    }
}

fn message(text: &str, level: rfd::MessageLevel) {
    if cfg!(windows) {
        rfd::MessageDialog::new()
            .set_title("ProjectHub")
            .set_description(text)
            .set_level(level)
            .show();
    } else {
        println!("{text}");
    }
}

fn env(name: &str) -> Option<String> {
    std::env::var(name).ok().filter(|v| !v.is_empty())
}

fn port(variable: &str) -> u16 {
    env(variable)
        .and_then(|p| p.parse().ok())
        .unwrap_or(DEFAULT_PORT)
}

fn data_dir() -> Result<PathBuf, Error> {
    if let Some(dir) = env("PROJECTHUB_DATA_DIR") {
        return Ok(dir.into());
    }
    #[cfg(windows)]
    return Ok(
        PathBuf::from(env("APPDATA").ok_or("Benutzerordner nicht gefunden")?).join("ProjectHub"),
    );
    #[cfg(not(windows))]
    return Ok(match env("XDG_DATA_HOME") {
        Some(dir) => PathBuf::from(dir),
        None => {
            PathBuf::from(env("HOME").ok_or("Benutzerordner nicht gefunden")?).join(".local/share")
        }
    }
    .join("projecthub"));
}

// ---- NAS ----

fn run_nas() -> Result<(), Error> {
    let password = env("PROJECTHUB_PASSWORD").unwrap_or_default();
    if password.chars().count() < 8 || password == "BITTE-AENDERN" {
        return Err(
            "PROJECTHUB_PASSWORD fehlt, ist kürzer als 8 Zeichen oder noch nicht geändert – \
                    bitte in docker-compose.yml setzen."
                .into(),
        );
    }
    let data: PathBuf = env("DATA_DIR").unwrap_or_else(|| "/data".into()).into();
    let backups: PathBuf = env("BACKUP_DIR")
        .unwrap_or_else(|| "/backups".into())
        .into();
    std::fs::create_dir_all(&backups)?;
    let store = Store::new(data.clone())?;
    let mode = Mode::Nas {
        auth: Box::new(auth::Auth::new(&password, data.join("sessions.json"))),
        backups: backups.clone(),
        label: env("BACKUP_LABEL").unwrap_or_else(|| "NAS: Ordner „backups“".into()),
    };
    let app = App::new(port("PORT"), mode, store);
    app.serve(TcpListener::bind(("0.0.0.0", app.port))?)?;
    println!(
        "ProjectHub {} läuft auf Port {} (Daten: {}, Sicherungen: {})",
        server::version(),
        app.port,
        data.display(),
        backups.display()
    );
    loop {
        std::thread::park();
    }
}

// ---- Eigener PC ----

fn run_install() -> Result<(), Error> {
    let exe = install::install()?;
    message(
        &format!("ProjectHub ist eingerichtet:\n{}", exe.display()),
        rfd::MessageLevel::Info,
    );
    if cfg!(windows) {
        std::process::Command::new(exe).spawn()?;
    }
    Ok(())
}

/// Erster Start der heruntergeladenen Datei unter Windows: Einrichten anbieten
fn offer_install() -> bool {
    if !cfg!(all(windows, not(debug_assertions)))
        || install::is_installed()
        || env("PROJECTHUB_DATA_DIR").is_some()
    {
        return false;
    }
    let answer = rfd::MessageDialog::new()
        .set_title("ProjectHub")
        .set_description(
            "ProjectHub auf diesem PC einrichten?\n\nDas legt Symbole auf dem Desktop und im Startmenü an. \
             Administratorrechte sind nicht nötig.\n\n„Nein“ startet ProjectHub ohne Einrichtung.",
        )
        .set_buttons(rfd::MessageButtons::YesNo)
        .show();
    answer == rfd::MessageDialogResult::Yes
}

fn agent() -> ureq::Agent {
    ureq::Agent::new_with_config(
        ureq::Agent::config_builder()
            .timeout_global(Some(Duration::from_secs(2)))
            .build(),
    )
}

/// Kennung des Programms, das den Port schon belegt
fn ping(url: &str) -> Option<String> {
    agent()
        .get(format!("{url}__ping"))
        .call()
        .ok()?
        .body_mut()
        .read_to_string()
        .ok()
}

/// PowerShell ohne Konsolenfenster
#[cfg(windows)]
pub fn hidden_powershell(script: &str) -> std::process::Command {
    use std::os::windows::process::CommandExt;
    let mut cmd = std::process::Command::new("powershell.exe");
    cmd.args(["-NoProfile", "-NonInteractive", "-Command", script])
        .creation_flags(0x0800_0000);
    cmd
}

/// Die frühere PowerShell-Fassung (bis 1.x) läuft evtl. noch und hält den Port
fn stop_legacy_server() {
    #[cfg(windows)]
    let _ = hidden_powershell(
        "Get-CimInstance Win32_Process -Filter \"Name='powershell.exe'\" | \
         Where-Object { $_.CommandLine -match '-File.*(server|ProjectHub-starten)\\.ps1' } | \
         ForEach-Object { Stop-Process -Id $_.ProcessId -Force }",
    )
    .status();
}

fn bind_local(port: u16, url: &str) -> Result<Option<TcpListener>, Error> {
    let restarted = env("PROJECTHUB_RESTART").is_some();
    let mut last = None;
    for attempt in 0..40 {
        match TcpListener::bind(("127.0.0.1", port)) {
            Ok(l) => return Ok(Some(l)),
            Err(e) => last = Some(e),
        }
        // Nach einem Update beendet sich die alte Fassung gerade – dann nur warten
        if !restarted {
            match ping(url).as_deref() {
                Some(SERVER_VERSION) => return Ok(None),
                Some(v) if v.starts_with("projecthub ") && attempt == 0 => stop_legacy_server(),
                None if attempt >= 8 => break,
                _ => {}
            }
        }
        std::thread::sleep(Duration::from_millis(250));
    }
    Err(format!(
        "Port {port} ist belegt ({}).",
        last.map(|e| e.to_string()).unwrap_or_default()
    )
    .into())
}

fn run_desktop(browser: bool) -> Result<(), Error> {
    if offer_install() {
        return run_install();
    }
    let port = port("PROJECTHUB_PORT");
    let url = format!("http://localhost:{port}/");
    let Some(listener) = bind_local(port, &url)? else {
        // ProjectHub läuft schon: vorhandenes Fenster nach vorn holen
        let focused = agent()
            .post(format!("{url}api/focus"))
            .header("X-Kanban", "1")
            .send_empty()
            .ok()
            .and_then(|mut r| r.body_mut().read_to_string().ok())
            .is_some_and(|b| b.contains("true"));
        if !focused || browser {
            open::that_detached(&url)?;
        }
        return Ok(());
    };

    let dir = data_dir()?;
    #[cfg(windows)]
    if let (Some(appdata), false) = (env("APPDATA"), dir.join("config.json").exists()) {
        // Einstellungen aus dem früheren Ordner „Kanban-Board“ übernehmen
        let legacy = PathBuf::from(appdata)
            .join("Kanban-Board")
            .join("config.json");
        if legacy.exists() {
            std::fs::create_dir_all(&dir)?;
            std::fs::copy(legacy, dir.join("config.json"))?;
        }
    }
    let app = App::new(port, Mode::Local, Store::new(dir)?);
    app.serve(listener)?;
    // „localhost“ kann auch die IPv6-Adresse meinen
    if let Ok(l) = TcpListener::bind(("::1", port)) {
        app.serve(l)?;
    }

    #[cfg(feature = "window")]
    if !browser && window::available() {
        return window::run(app, url);
    }
    println!("ProjectHub läuft: {url}");
    open::that_detached(&url)?;
    wait_until_idle(&app);
    Ok(())
}

/// Zählt Minuten statt Uhrzeiten zu vergleichen: Zeit im Energiesparmodus gilt nicht als Leerlauf,
/// sonst wäre der Server nach dem Aufwachen sofort weg.
fn wait_until_idle(app: &Arc<App>) {
    while app.idle_ticks.fetch_add(1, Ordering::Relaxed) < IDLE_LIMIT {
        std::thread::sleep(Duration::from_secs(60));
    }
}
