//! Anmeldung für den NAS-Betrieb: Passwort, Sitzung per Cookie, Bremse gegen Durchprobieren.

use crate::store::{now_ms, read_json, sha256_hex, write_atomic};
use serde_json::{json, Map, Value};
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::{Duration, Instant};

pub const SESSION_DAYS: i64 = 180;
const DAY_MS: i64 = 86_400_000;

pub struct Auth {
    password_hash: String,
    file: PathBuf,
    /// Hash des Sitzungs-Tokens -> { created, expires, agent }
    sessions: Mutex<Map<String, Value>>,
    failed: Mutex<HashMap<String, (u32, Option<Instant>)>>,
}

impl Auth {
    pub fn new(password: &str, file: PathBuf) -> Self {
        let sessions = match read_json(&file) {
            Some(Value::Object(m)) => m,
            _ => Map::new(),
        };
        Self {
            password_hash: sha256_hex(password.as_bytes()),
            file,
            sessions: Mutex::new(sessions),
            failed: Mutex::new(HashMap::new()),
        }
    }

    fn save(&self, sessions: &mut Map<String, Value>) {
        let now = now_ms();
        sessions.retain(|_, s| s["expires"].as_i64().unwrap_or(0) >= now);
        if let Err(e) = write_atomic(
            &self.file,
            Value::Object(sessions.clone()).to_string().as_bytes(),
        ) {
            eprintln!("Sitzungen konnten nicht gespeichert werden: {e}");
        }
    }

    /// Ist das Token gültig? Wer ProjectHub nutzt, bleibt angemeldet (gleitende Laufzeit).
    pub fn check(&self, token: Option<&str>) -> bool {
        let Some(token) = token.filter(|t| !t.is_empty()) else {
            return false;
        };
        let key = sha256_hex(token.as_bytes());
        let mut sessions = self.sessions.lock().unwrap_or_else(|e| e.into_inner());
        let now = now_ms();
        let expires = sessions
            .get(&key)
            .and_then(|s| s["expires"].as_i64())
            .unwrap_or(0);
        if expires < now {
            return false;
        }
        if expires - now < (SESSION_DAYS - 1) * DAY_MS {
            sessions[&key]["expires"] = json!(now + SESSION_DAYS * DAY_MS);
            self.save(&mut sessions);
        }
        true
    }

    /// Liefert ein neues Token oder (Status, Meldung)
    pub fn login(
        &self,
        ip: &str,
        password: &str,
        agent: &str,
    ) -> Result<String, (u16, &'static str)> {
        {
            // Nach 5 Fehlversuchen je Adresse 1 Minute Sperre
            let mut failed = self.failed.lock().unwrap_or_else(|e| e.into_inner());
            let f = failed.entry(ip.to_owned()).or_default();
            if f.1.is_some_and(|until| until > Instant::now()) {
                return Err((429, "Zu viele Fehlversuche. Bitte eine Minute warten."));
            }
            // Verglichen werden Hashes – die Vergleichsdauer verrät nichts über das Passwort
            if password.is_empty() || sha256_hex(password.as_bytes()) != self.password_hash {
                f.0 += 1;
                if f.0 >= 5 {
                    *f = (0, Some(Instant::now() + Duration::from_secs(60)));
                }
                drop(failed);
                std::thread::sleep(Duration::from_millis(600));
                return Err((401, "Falsches Passwort."));
            }
            failed.remove(ip);
        }
        let mut raw = [0u8; 32];
        getrandom::fill(&mut raw).map_err(|_| (500, "Kein Zufallsgenerator verfügbar."))?;
        let token: String = raw.iter().map(|b| format!("{b:02x}")).collect();
        let now = now_ms();
        let agent: String = agent.chars().take(120).collect();
        let mut sessions = self.sessions.lock().unwrap_or_else(|e| e.into_inner());
        sessions.insert(
            sha256_hex(token.as_bytes()),
            json!({ "created": now, "expires": now + SESSION_DAYS * DAY_MS, "agent": agent }),
        );
        self.save(&mut sessions);
        Ok(token)
    }

    pub fn logout(&self, token: &str) {
        let mut sessions = self.sessions.lock().unwrap_or_else(|e| e.into_inner());
        sessions.remove(&sha256_hex(token.as_bytes()));
        self.save(&mut sessions);
    }
}
