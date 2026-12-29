//! HTTP-Server: liefert die Web-App (im Programm eingebettet) und die Schnittstelle /api aus.
//! Zwei Betriebsarten: „Local“ (nur dieser PC, http://localhost) und „Nas“ (Netzwerk, mit Anmeldung).

use crate::auth::{Auth, SESSION_DAYS};
use crate::store::{self, SaveResult, Store};
use crate::update::{Updater, EXE};
use rust_embed::RustEmbed;
use serde_json::{json, Value};
use std::io::{self, Read};
use std::net::TcpListener;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU32, AtomicUsize, Ordering};
use std::sync::mpsc::{channel, Sender};
use std::sync::{Arc, OnceLock};
use std::time::Duration;
use tiny_http::{Header, Method, Request, Response, Server, StatusCode};

/// Kennung der Schnittstelle, wird mit backup.js abgeglichen
pub const SERVER_VERSION: &str = "projecthub 9";
const MAX_BODY: u64 = 25 * 1024 * 1024;
const WORKERS: usize = 8;

#[derive(RustEmbed)]
#[folder = "app/"]
struct Assets;

/// Ohne Anmeldung erreichbar (NAS): Anmeldeseite und was sie braucht
const PUBLIC_FILES: &[&str] = &[
    "login.html",
    "icons/icon.svg",
    "icons/icon.ico",
    "icons/icon.png",
    "icons/icon-180.png",
    "icons/icon-192.png",
    "icons/icon-512.png",
    "js/theme.js",
    "manifest.webmanifest",
    "sw.js",
];

/// Aufträge an das Programmfenster
#[cfg_attr(not(feature = "window"), allow(dead_code))]
pub enum UiCommand {
    Focus,
    PickFolder(Option<PathBuf>, Sender<Option<PathBuf>>),
}
type UiHandler = Box<dyn Fn(UiCommand) -> bool + Send + Sync>;

pub enum Mode {
    Local,
    Nas {
        auth: Box<Auth>,
        backups: PathBuf,
        label: String,
    },
}

pub struct App {
    pub port: u16,
    pub mode: Mode,
    pub store: Store,
    pub updater: Updater,
    /// Gesetzt, sobald es ein Programmfenster gibt
    pub ui: OnceLock<UiHandler>,
    /// Zählt die Zeitscheiben seit der letzten Anfrage (nur Betrieb im Browser)
    pub idle_ticks: AtomicU32,
    pub active: AtomicUsize,
}

pub fn version() -> String {
    Assets::get("version.json")
        .and_then(|f| serde_json::from_slice::<Value>(&f.data).ok())
        .and_then(|v| v["version"].as_str().map(str::to_owned))
        .unwrap_or_else(|| "0.0.0".into())
}

struct Reply {
    status: u16,
    body: Vec<u8>,
    content_type: &'static str,
    headers: Vec<(&'static str, String)>,
    restart: bool,
}

impl Reply {
    fn new(status: u16, body: impl Into<Vec<u8>>, content_type: &'static str) -> Self {
        Self {
            status,
            body: body.into(),
            content_type,
            headers: Vec::new(),
            restart: false,
        }
    }
    fn json(status: u16, value: Value) -> Self {
        Self::new(status, value.to_string(), "application/json; charset=utf-8")
    }
    fn error(status: u16, message: impl Into<String>) -> Self {
        Self::json(status, json!({ "error": message.into() }))
    }
    fn header(mut self, name: &'static str, value: impl Into<String>) -> Self {
        self.headers.push((name, value.into()));
        self
    }
}

impl From<io::Error> for Reply {
    fn from(e: io::Error) -> Self {
        Reply::error(500, e.to_string())
    }
}
type Result<T = Reply> = std::result::Result<T, Reply>;

fn header<'a>(req: &'a Request, name: &str) -> Option<&'a str> {
    req.headers()
        .iter()
        .find(|h| h.field.as_str().as_str().eq_ignore_ascii_case(name))
        .map(|h| h.value.as_str())
}

fn read_body(req: &mut Request) -> Result<Vec<u8>> {
    let mut body = Vec::new();
    req.as_reader().take(MAX_BODY + 1).read_to_end(&mut body)?;
    if body.len() as u64 > MAX_BODY {
        return Err(Reply::error(413, "Zu groß"));
    }
    Ok(body)
}

/// Liest den Inhalt und prüft, dass es ein JSON-Objekt ist
fn read_object(req: &mut Request) -> Result<(Vec<u8>, Value)> {
    let body = read_body(req)?;
    match serde_json::from_slice::<Value>(&body) {
        Ok(v) if v.is_object() => Ok((body, v)),
        _ => Err(Reply::error(400, "Ungültige Daten")),
    }
}

fn query(url: &str, key: &str) -> Option<String> {
    url.split_once('?')?
        .1
        .split('&')
        .find_map(|p| p.split_once('=').filter(|(k, _)| *k == key))
        .map(|(_, v)| v.to_owned())
}

fn session_token(req: &Request) -> Option<&str> {
    header(req, "Cookie")?
        .split(';')
        .find_map(|c| c.trim().strip_prefix("ph_session="))
}

fn session_cookie(req: &Request, token: &str, max_age: i64) -> String {
    // Hinter Tailscale (HTTPS) kommt die Anfrage per HTTP vom Proxy an
    let https = header(req, "X-Forwarded-Proto") == Some("https")
        || header(req, "Origin").is_some_and(|o| o.starts_with("https:"));
    format!(
        "ph_session={token}; Path=/; HttpOnly; SameSite=Strict; Max-Age={max_age}{}",
        if https { "; Secure" } else { "" }
    )
}

impl App {
    pub fn new(port: u16, mode: Mode, store: Store) -> Arc<Self> {
        Arc::new(Self {
            port,
            mode,
            store,
            updater: Updater::default(),
            ui: OnceLock::new(),
            idle_ticks: AtomicU32::new(0),
            active: AtomicUsize::new(0),
        })
    }

    /// Nimmt Anfragen im Hintergrund an
    pub fn serve(self: &Arc<Self>, listener: TcpListener) -> io::Result<()> {
        let server = Arc::new(Server::from_listener(listener, None).map_err(io::Error::other)?);
        for _ in 0..WORKERS {
            let (server, app) = (server.clone(), self.clone());
            std::thread::spawn(move || loop {
                match server.recv() {
                    Ok(req) => {
                        app.active.fetch_add(1, Ordering::SeqCst);
                        // Ein Fehler in einer Anfrage darf den Server nicht nach und nach lahmlegen
                        let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                            app.handle(req)
                        }));
                        app.active.fetch_sub(1, Ordering::SeqCst);
                        if result.is_err() {
                            eprintln!("Interner Fehler bei einer Anfrage");
                        }
                    }
                    Err(e) => {
                        eprintln!("Verbindung: {e}");
                        std::thread::sleep(Duration::from_millis(200));
                    }
                }
            });
        }
        Ok(())
    }

    fn handle(&self, mut req: Request) {
        self.idle_ticks.store(0, Ordering::Relaxed);
        let reply = self.route(&mut req).unwrap_or_else(|e| e);
        let mut res = Response::from_data(reply.body).with_status_code(StatusCode(reply.status));
        let common = [
            ("Content-Type", reply.content_type.to_owned()),
            ("Cache-Control", "no-cache".into()),
            ("X-Content-Type-Options", "nosniff".into()),
            ("Referrer-Policy", "no-referrer".into()),
        ];
        for (name, value) in common.into_iter().chain(reply.headers) {
            if let Ok(h) = Header::from_bytes(name, value) {
                res.add_header(h);
            }
        }
        let _ = req.respond(res);
        if reply.restart {
            self.restart();
        }
    }

    /// Nach einem Update mit dem neuen Programm weitermachen. Auf dem NAS startet Docker neu.
    fn restart(&self) {
        std::thread::sleep(Duration::from_millis(600));
        if matches!(self.mode, Mode::Local) {
            if let Some(exe) = &*EXE {
                let started = std::process::Command::new(exe)
                    .args(std::env::args_os().skip(1))
                    .env("PROJECTHUB_RESTART", "1")
                    .spawn();
                if let Err(e) = started {
                    eprintln!("Neustart fehlgeschlagen: {e}");
                }
            }
        }
        std::process::exit(0);
    }

    fn route(&self, req: &mut Request) -> Result {
        let url = req.url().to_owned();
        let path = url.split('?').next().unwrap_or("/").to_owned();
        // Nur unter dem eigenen Namen antworten: schützt vor fremden Seiten, die ihren Namen auf
        // diesen PC umleiten (DNS-Rebinding)
        if matches!(self.mode, Mode::Local) {
            let host = header(req, "Host").unwrap_or("");
            if ![
                format!("localhost:{}", self.port),
                format!("127.0.0.1:{}", self.port),
            ]
            .iter()
            .any(|h| h == host)
            {
                return Err(Reply::error(403, "Nicht erlaubt"));
            }
        }
        if path == "/__ping" {
            return Ok(Reply::new(200, SERVER_VERSION, "text/plain"));
        }
        if let Some(api) = path.strip_prefix("/api/") {
            return self.api(req, api, &url);
        }
        if !matches!(req.method(), Method::Get | Method::Head) {
            return Err(Reply::new(405, "", "text/plain"));
        }
        self.file(req, &path)
    }

    fn file(&self, req: &Request, path: &str) -> Result {
        let name = if path == "/" {
            "index.html"
        } else {
            path.trim_start_matches('/')
        };
        if let Mode::Nas { auth, .. } = &self.mode {
            if !PUBLIC_FILES.contains(&name) && !auth.check(session_token(req)) {
                if name.ends_with(".html") {
                    return Ok(Reply::new(302, "", "text/plain").header("Location", "/login.html"));
                }
                return Err(Reply::new(
                    401,
                    "Nicht angemeldet",
                    "text/plain; charset=utf-8",
                ));
            }
        }
        let content_type = match name.rsplit('.').next().unwrap_or("") {
            "html" => "text/html; charset=utf-8",
            "css" => "text/css; charset=utf-8",
            "js" => "text/javascript; charset=utf-8",
            "json" => "application/json; charset=utf-8",
            "svg" => "image/svg+xml",
            "ico" => "image/x-icon",
            "png" => "image/png",
            "webmanifest" => "application/manifest+json",
            _ => "application/octet-stream",
        };
        match Assets::get(name) {
            Some(f) => Ok(Reply::new(200, f.data.into_owned(), content_type)),
            None => Err(Reply::new(
                404,
                "Nicht gefunden",
                "text/plain; charset=utf-8",
            )),
        }
    }

    /// Eigener Header erzwingt bei fremden Webseiten einen CORS-Preflight, außerdem muss die
    /// Herkunft passen (nur der Host, da das Schema hinter dem HTTPS-Proxy nicht sicher ist)
    fn check_origin(&self, req: &Request) -> Result<()> {
        let own = [header(req, "Host"), header(req, "X-Forwarded-Host")];
        let origin_ok = header(req, "Origin").is_none_or(|o| {
            let host = o.split_once("://").map(|x| x.1);
            host.is_some() && own.contains(&host)
        });
        if header(req, "X-Kanban") != Some("1") || !origin_ok {
            return Err(Reply::error(403, "Nicht erlaubt"));
        }
        Ok(())
    }

    fn backup_folder(&self) -> Result<PathBuf> {
        match &self.mode {
            Mode::Nas { backups, .. } => Ok(backups.clone()),
            Mode::Local => self
                .store
                .backup_folder()
                .filter(|f| f.is_dir())
                .ok_or_else(|| {
                    Reply::error(
                        409,
                        "Kein Sicherungsordner gewählt oder der Ordner existiert nicht mehr.",
                    )
                }),
        }
    }

    fn api(&self, req: &mut Request, path: &str, url: &str) -> Result {
        self.check_origin(req)?;
        let method = req.method().to_string();
        let route = (method.as_str(), path);

        if let Mode::Nas { auth, .. } = &self.mode {
            if route == ("POST", "login") {
                let ip = req
                    .remote_addr()
                    .map(|a| a.ip().to_string())
                    .unwrap_or_default();
                let agent = header(req, "User-Agent").unwrap_or("").to_owned();
                let password = read_object(req)
                    .ok()
                    .and_then(|(_, v)| v["password"].as_str().map(str::to_owned));
                let token = auth
                    .login(&ip, &password.unwrap_or_default(), &agent)
                    .map_err(|(status, message)| Reply::error(status, message))?;
                let cookie = session_cookie(req, &token, SESSION_DAYS * 86400);
                return Ok(Reply::json(200, json!({ "ok": true })).header("Set-Cookie", cookie));
            }
            if !auth.check(session_token(req)) {
                return Err(Reply::error(401, "Nicht angemeldet"));
            }
            if route == ("POST", "logout") {
                auth.logout(session_token(req).unwrap_or(""));
                return Ok(Reply::json(200, json!({ "ok": true }))
                    .header("Set-Cookie", session_cookie(req, "", 0)));
            }
        }

        match route {
            ("GET", "config") => Ok(Reply::json(200, self.config())),

            // ---- Boards ----
            ("GET", "data") => {
                let (data, etag) = self.store.data()?;
                let body = data.unwrap_or_else(|| br#"{"empty":true}"#.to_vec());
                Ok(Reply::new(200, body, "application/json; charset=utf-8").header("ETag", etag))
            }
            ("GET", "data/meta") => Ok(Reply::json(
                200,
                json!({ "etag": self.store.data()?.1, "modified": self.store.data_modified() }),
            )),
            ("PUT", "data") => {
                let if_match = header(req, "If-Match").map(str::to_owned);
                let (body, _) = read_object(req)?;
                Ok(match self.store.save_data(&body, if_match.as_deref())? {
                    SaveResult::Saved(etag) => Reply::json(200, json!({ "etag": etag })),
                    SaveResult::Conflict(etag) => {
                        Reply::json(409, json!({ "error": "conflict", "etag": etag }))
                    }
                })
            }

            // ---- Einstellungen der Sicherung ----
            ("GET", "settings") => Ok(Reply::json(200, self.store.settings())),
            ("PUT", "settings") => {
                let (body, _) = read_object(req)?;
                self.store.save_settings(&body)?;
                Ok(Reply::json(200, json!({ "ok": true })))
            }

            // ---- Verlauf ----
            ("GET", "log") => {
                let limit = query(url, "limit")
                    .and_then(|l| l.parse().ok())
                    .unwrap_or(1000usize)
                    .clamp(1, 10_000);
                Ok(Reply::json(
                    200,
                    json!({ "entries": self.store.log(limit)? }),
                ))
            }
            ("POST", "log") => {
                let (_, v) = read_object(req)?;
                let entries = v["entries"]
                    .as_array()
                    .ok_or_else(|| Reply::error(400, "Ungültige Daten"))?;
                Ok(Reply::json(
                    200,
                    json!({ "ok": true, "count": self.store.append_log(entries)? }),
                ))
            }

            // ---- Updates von GitHub ----
            ("GET", "update") => {
                let force = query(url, "force").as_deref() == Some("1");
                Ok(Reply::json(200, self.updater.info(&version(), force)))
            }
            ("POST", "update") => {
                let version = self
                    .updater
                    .install(&version())
                    .map_err(|e| Reply::error(500, e))?;
                let mut reply = Reply::json(200, json!({ "ok": true, "version": version }));
                reply.restart = true;
                Ok(reply)
            }

            // ---- Fenster und Ordner (nur auf dem eigenen PC) ----
            ("POST", "focus") => Ok(Reply::json(
                200,
                json!({ "window": self.ui.get().is_some_and(|ui| ui(UiCommand::Focus)) }),
            )),
            ("POST", "pick-folder") => self.pick_folder(),
            ("POST", "open-folder") => {
                if matches!(self.mode, Mode::Nas { .. }) {
                    return Ok(Reply::json(200, json!({ "ok": false, "fixed": true })));
                }
                open::that_detached(self.backup_folder()?)?;
                Ok(Reply::json(200, json!({ "ok": true })))
            }

            // ---- Sicherungen ----
            ("GET", "backups") => {
                let folder = self.backup_folder()?;
                let items: Vec<Value> = store::list_backups(&folder)?
                    .iter()
                    .filter_map(|n| store::backup_info(&folder, n).ok())
                    .collect();
                Ok(Reply::json(200, json!({ "items": items })))
            }
            ("POST", "backups") => {
                let folder = self.backup_folder()?;
                let body = read_body(req)?;
                // Nur verschlüsselte Sicherungen annehmen – Klartext landet nie auf der Platte
                if !store::is_encrypted(&body) {
                    return Err(Reply::error(
                        400,
                        "Nur verschlüsselte Sicherungen werden gespeichert.",
                    ));
                }
                let keep = query(url, "keep").and_then(|k| k.parse().ok()).unwrap_or(0);
                Ok(Reply::json(
                    200,
                    json!({ "name": store::write_backup(&folder, &body, keep)? }),
                ))
            }
            ("GET" | "DELETE", p) if p.starts_with("backups/") => {
                let name = &p["backups/".len()..];
                let file = self.backup_folder()?.join(name);
                if !store::is_backup_name(name) || !file.is_file() {
                    return Err(Reply::error(404, "Sicherung nicht gefunden"));
                }
                if route.0 == "GET" {
                    return Ok(Reply::new(
                        200,
                        std::fs::read(file)?,
                        "application/json; charset=utf-8",
                    ));
                }
                std::fs::remove_file(file)?;
                Ok(Reply::json(200, json!({ "ok": true })))
            }
            _ => Err(Reply::error(404, "Unbekannte Anfrage")),
        }
    }

    fn config(&self) -> Value {
        let modified = self.store.data_modified();
        match &self.mode {
            Mode::Nas { label, .. } => json!({
                "version": SERVER_VERSION, "mode": "nas", "folder": label, "folderFixed": true,
                "exists": true, "dataModified": modified,
            }),
            Mode::Local => {
                let folder = self.store.backup_folder();
                json!({
                    "version": SERVER_VERSION, "mode": "local", "folder": folder,
                    "exists": folder.as_ref().is_some_and(|f| f.is_dir()), "dataModified": modified,
                })
            }
        }
    }

    fn pick_folder(&self) -> Result {
        if matches!(self.mode, Mode::Nas { .. }) {
            // Der Sicherungsordner ist auf dem NAS fest
            return Ok(Reply::json(
                200,
                json!({ "cancelled": true, "fixed": true }),
            ));
        }
        let current = self.store.backup_folder().filter(|f| f.is_dir());
        let (tx, rx) = channel();
        let picked = match self.ui.get() {
            Some(ui) if ui(UiCommand::PickFolder(current.clone(), tx)) => rx.recv().ok().flatten(),
            _ => folder_dialog(current).pick_folder(),
        };
        match picked {
            Some(folder) => {
                self.store.set_backup_folder(&folder)?;
                Ok(Reply::json(200, json!({ "folder": folder })))
            }
            None => Ok(Reply::json(200, json!({ "cancelled": true }))),
        }
    }
}

pub fn folder_dialog(current: Option<PathBuf>) -> rfd::FileDialog {
    let dialog = rfd::FileDialog::new().set_title("Ordner für die ProjectHub-Sicherungen wählen");
    match current {
        Some(dir) => dialog.set_directory(dir),
        None => dialog,
    }
}
