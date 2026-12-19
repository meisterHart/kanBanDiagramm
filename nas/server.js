'use strict';

/* =========================================================
   ProjectHub-Server für das NAS (Docker, Node.js ohne Zusatzpakete).
   Gleiche Schnittstelle wie server.ps1, zusätzlich:
   - Anmeldung mit Passwort (PROJECTHUB_PASSWORD), Sitzung per Cookie
   - fester Sicherungsordner (/backups), Daten in /data
   ========================================================= */

const http = require('node:http');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const zlib = require('node:zlib');

const PORT = Number(process.env.PORT) || 8765;
const APP_DIR = path.resolve(process.env.APP_DIR || __dirname);
const DATA_DIR = path.resolve(process.env.DATA_DIR || '/data');
const BACKUP_DIR = path.resolve(process.env.BACKUP_DIR || '/backups');
const BACKUP_LABEL = process.env.BACKUP_LABEL || 'NAS: Ordner „backups“';
const PASSWORD = process.env.PROJECTHUB_PASSWORD || '';
const TIME_ZONE = process.env.TZ || 'Europe/Berlin';

const SERVER_VERSION = 'projecthub 8'; // gleiche Schnittstelle wie server.ps1
const SESSION_DAYS = 180;
const MAX_BODY = 25 * 1024 * 1024;

const DATA_FILE = path.join(DATA_DIR, 'data.json');
const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json');
const SESSIONS_FILE = path.join(DATA_DIR, 'sessions.json');
const LOG_FILE = path.join(DATA_DIR, 'log.jsonl');   // Verlauf, ein Eintrag je Zeile

// Internes Dateiformat-Kennzeichen bleibt unverändert, damit ältere Sicherungen lesbar bleiben
const ENCRYPTED_MARKER = /^\s*\{\s*"format"\s*:\s*"kanban-backup-encrypted"/;
const BACKUP_PATTERN = /^(projecthub|kanban)-backup-[0-9_-]+\.json$/;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.png': 'image/png',
  '.webmanifest': 'application/manifest+json',
  '.json': 'application/json; charset=utf-8',
};
// Ohne Anmeldung erreichbar: Anmeldeseite und was sie braucht
const PUBLIC_FILES = new Set(['/login.html', '/icons/icon.svg', '/icons/icon.ico', '/icons/icon.png', '/icons/icon-180.png',
  '/icons/icon-192.png', '/icons/icon-512.png', '/js/theme.js', '/manifest.webmanifest', '/sw.js']);
// Nie ausliefern
const PRIVATE_FILES = new Set(['/server.js']);

if (!PASSWORD || PASSWORD.length < 8 || PASSWORD === 'BITTE-AENDERN') {
  console.error('PROJECTHUB_PASSWORD fehlt, ist kürzer als 8 Zeichen oder noch nicht geändert – bitte in docker-compose.yml setzen.');
  process.exit(1);
}
fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(BACKUP_DIR, { recursive: true });

/* ---------- Hilfsfunktionen ---------- */

function send(res, status, body, type, headers = {}) {
  res.writeHead(status, {
    'Cache-Control': 'no-cache',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    ...(type ? { 'Content-Type': type } : {}),
    ...headers,
  });
  res.end(body);
}

const sendJson = (res, status, obj, headers) =>
  send(res, status, JSON.stringify(obj), 'application/json; charset=utf-8', headers);

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) { reject(Object.assign(new Error('Zu groß'), { status: 413 })); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

/** Erst in eine Temp-Datei schreiben, dann umbenennen – die Datei ist nie halb geschrieben. Vorversion als .bak. */
async function writeFileAtomic(file, content) {
  const tmp = `${file}.tmp`;
  await fsp.writeFile(tmp, content, 'utf8');
  try { await fsp.copyFile(file, `${file}.bak`); } catch { /* noch keine Vorversion */ }
  await fsp.rename(tmp, file);
}

async function readOrNull(file) {
  try { return await fsp.readFile(file); } catch { return null; }
}

const hash = (s) => crypto.createHash('sha256').update(s).digest('hex');

async function dataETag() {
  const buf = await readOrNull(DATA_FILE);
  return buf ? `"${hash(buf).slice(0, 32)}"` : '"0"';
}

async function dataModified() {
  try { return Math.round((await fsp.stat(DATA_FILE)).mtimeMs); } catch { return 0; }
}

/** Zeitstempel für Dateinamen in der eingestellten Zeitzone, z. B. 2026-11-16_14-05-09 */
function timestamp(d = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('de-DE', {
    timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}_${p.hour}-${p.minute}-${p.second}`;
}

async function listBackups() {
  const names = (await fsp.readdir(BACKUP_DIR)).filter((n) => BACKUP_PATTERN.test(n));
  // Nach Zeitstempel sortieren (neueste zuerst), unabhängig vom Namenspräfix
  const key = (n) => n.replace(/^.*?-backup-/, '');
  names.sort((a, b) => key(b).localeCompare(key(a)));
  return names;
}

async function isEncrypted(file) {
  const fh = await fsp.open(file, 'r');
  try {
    const { bytesRead, buffer } = await fh.read(Buffer.alloc(200), 0, 200, 0);
    return ENCRYPTED_MARKER.test(buffer.toString('utf8', 0, bytesRead));
  } finally {
    await fh.close();
  }
}

/* ---------- Verlauf aufräumen ---------- */

let lastPrune = 0;

/** Alte Einträge entfernen (Frist aus den Einstellungen, Standard 1 Jahr) – höchstens stündlich */
async function pruneLog() {
  if (Date.now() - lastPrune < 3600 * 1000) return;
  lastPrune = Date.now();
  let days = 365;
  try {
    const value = JSON.parse(await fsp.readFile(SETTINGS_FILE, 'utf8')).logRetentionDays;
    if (typeof value === 'number') days = value;
  } catch { /* Standard */ }
  if (!days) return;
  const limit = Date.now() - days * 864e5;
  const lines = ((await readOrNull(LOG_FILE)) || '').toString('utf8').split('\n').filter(Boolean);
  const kept = lines.filter((l) => { const m = l.match(/"ts":(\d+)/); return !m || Number(m[1]) >= limit; });
  if (kept.length !== lines.length) await writeFileAtomic(LOG_FILE, kept.map((l) => l + '\n').join(''));
}

/* ---------- Updates von GitHub ----------
   Die neueste Version steht in app/version.json im Repo. Installiert werden app/ und
   nas/server.js aus dem Repo-Archiv in den App-Ordner (muss dafür beschreibbar
   eingebunden sein). Danach beendet sich der Server; Docker startet ihn neu
   (restart: unless-stopped). Daten und Sicherungen bleiben unberührt. */

const UPDATE_REPO = process.env.UPDATE_REPO || 'meisterHart/kanBanDiagramm';
const UPDATE_BRANCH = process.env.UPDATE_BRANCH || 'main';
let updateCache = null;
let updateRunning = false;

async function installedVersion() {
  try { return String(JSON.parse(await fsp.readFile(path.join(APP_DIR, 'version.json'), 'utf8')).version); } catch { return '0.0.0'; }
}

function compareVersions(a, b) {
  const pa = String(a || '0').split('.').map((n) => parseInt(n, 10) || 0);
  const pb = String(b || '0').split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d;
  }
  return 0;
}

async function updateBlocker() {
  const probe = path.join(APP_DIR, '.update-test');
  try {
    await fsp.writeFile(probe, 'ok');
    await fsp.unlink(probe);
    return null;
  } catch {
    return 'Der App-Ordner ist schreibgeschützt eingebunden. In docker-compose.yml „./app:/app:ro“ durch ' +
      '„./app:/app“ ersetzen und den Container neu erstellen – danach klappt das Update auf Knopfdruck.';
  }
}

async function updateInfo(force) {
  const current = await installedVersion();
  if (force || !updateCache || Date.now() - updateCache.at > 10 * 60 * 1000) {
    updateCache = { at: Date.now() };
    try {
      const res = await fetch(`https://raw.githubusercontent.com/${UPDATE_REPO}/${UPDATE_BRANCH}/app/version.json`,
        { signal: AbortSignal.timeout(10000), headers: { 'Cache-Control': 'no-cache' } });
      if (!res.ok) throw new Error(`GitHub antwortet mit ${res.status}`);
      const remote = await res.json();
      Object.assign(updateCache, { latest: String(remote.version), notes: remote.notes || '', date: remote.date || '' });
    } catch (err) {
      updateCache.error = err.message;
    }
  }
  const available = !!updateCache.latest && compareVersions(updateCache.latest, current) > 0;
  const reason = available ? await updateBlocker() : null;
  return {
    current, latest: updateCache.latest || null, notes: updateCache.notes || '', date: updateCache.date || '',
    error: updateCache.error || null, available, canInstall: available && !reason, reason,
    repo: `https://github.com/${UPDATE_REPO}`,
  };
}

/** Liest Dateien aus einem (entpackten) tar-Archiv, wie GitHub es liefert */
function* readTar(buf) {
  let offset = 0;
  let longName = null;
  while (offset + 512 <= buf.length) {
    const head = buf.subarray(offset, offset + 512);
    if (head.every((b) => b === 0)) break;
    const field = (start, len) => head.toString('utf8', start, start + len).replace(/\0[\s\S]*$/, '');
    const size = parseInt(field(124, 12).trim() || '0', 8);
    const type = head[156] ? String.fromCharCode(head[156]) : '0';
    const prefix = field(345, 155);
    let name = prefix ? `${prefix}/${field(0, 100)}` : field(0, 100);
    const data = buf.subarray(offset + 512, offset + 512 + size);
    offset += 512 + Math.ceil(size / 512) * 512;
    if (type === 'x') {
      // PAX-Kopf: Einträge „<Länge> <Schlüssel>=<Wert>\n“ – hier zählt nur der lange Pfad
      const m = data.toString('utf8').match(/^\d+ path=(.*)$/m);
      if (m) longName = m[1];
      continue;
    }
    if (type === 'L') { longName = data.toString('utf8').replace(/\0[\s\S]*$/, ''); continue; }
    if (type === 'g') continue;
    if (longName) { name = longName; longName = null; }
    if (type === '0' || type === '7') yield { name, data };
  }
}

async function installUpdate() {
  const blocker = await updateBlocker();
  if (blocker) throw Object.assign(new Error(blocker), { status: 409 });
  const res = await fetch(`https://codeload.github.com/${UPDATE_REPO}/tar.gz/refs/heads/${UPDATE_BRANCH}`,
    { signal: AbortSignal.timeout(120000) });
  if (!res.ok) throw new Error(`GitHub antwortet mit ${res.status}`);
  const tar = zlib.gunzipSync(Buffer.from(await res.arrayBuffer()));

  // Repo-Pfade auf den App-Ordner abbilden: app/** -> /app/**, nas/server.js -> /app/server.js
  const files = new Map();
  for (const { name, data } of readTar(tar)) {
    const rel = name.split('/').slice(1).join('/');   // erster Ordner ist „<repo>-<branch>“
    let target = null;
    if (rel.startsWith('app/')) target = rel.slice(4);
    else if (rel === 'nas/server.js') target = 'server.js';
    if (!target) continue;
    const full = path.resolve(APP_DIR, target);
    if (!full.startsWith(APP_DIR + path.sep)) continue;
    files.set(full, data);
  }
  if (!files.has(path.join(APP_DIR, 'version.json')) || !files.has(path.join(APP_DIR, 'server.js'))) {
    throw new Error('Das heruntergeladene Paket ist unvollständig.');
  }

  let changed = 0;
  let serverChanged = false;
  for (const [full, data] of files) {
    const old = await readOrNull(full);
    if (old && old.equals(data)) continue;
    await fsp.mkdir(path.dirname(full), { recursive: true });
    await fsp.writeFile(`${full}.tmp`, data);
    await fsp.rename(`${full}.tmp`, full);
    changed++;
    if (full === path.join(APP_DIR, 'server.js')) serverChanged = true;
  }
  updateCache = null;
  return { ok: true, version: await installedVersion(), changed, restart: serverChanged };
}

// Gespeichert wird nur der Hash des Sitzungs-Tokens
let sessions = {};
try { sessions = JSON.parse(fs.readFileSync(SESSIONS_FILE, 'utf8')); } catch { /* noch keine */ }
let sessionsSaveTimer = null;

function saveSessions() {
  clearTimeout(sessionsSaveTimer);
  sessionsSaveTimer = setTimeout(() => {
    const now = Date.now();
    for (const [k, s] of Object.entries(sessions)) if (s.expires < now) delete sessions[k];
    writeFileAtomic(SESSIONS_FILE, JSON.stringify(sessions)).catch((e) => console.error('Sitzungen:', e.message));
  }, 1000);
}

function parseCookies(req) {
  return Object.fromEntries((req.headers.cookie || '').split(';').map((c) => {
    const i = c.indexOf('=');
    return i < 0 ? [c.trim(), ''] : [c.slice(0, i).trim(), decodeURIComponent(c.slice(i + 1).trim())];
  }));
}

// Hinter Tailscale (HTTPS) kommt die Anfrage per HTTP vom Proxy an
const isHttps = (req) => req.socket.encrypted || req.headers['x-forwarded-proto'] === 'https' ||
  /^https:/.test(req.headers.origin || '');

function sessionCookie(req, token, maxAgeSec) {
  return `ph_session=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAgeSec}` +
    (isHttps(req) ? '; Secure' : '');
}

function currentSession(req) {
  const token = parseCookies(req).ph_session;
  if (!token) return null;
  const key = hash(token);
  const s = sessions[key];
  if (!s || s.expires < Date.now()) return null;
  // Gleitende Laufzeit: wer ProjectHub nutzt, bleibt angemeldet
  if (s.expires - Date.now() < (SESSION_DAYS - 1) * 864e5) {
    s.expires = Date.now() + SESSION_DAYS * 864e5;
    saveSessions();
  }
  return { key, token };
}

// Bremse gegen Durchprobieren: nach 5 Fehlversuchen je Adresse 1 Minute Sperre
const failedLogins = new Map();

function passwordMatches(input) {
  const a = Buffer.from(hash(String(input)));
  const b = Buffer.from(hash(PASSWORD));
  return crypto.timingSafeEqual(a, b);
}

async function handleLogin(req, res) {
  const ip = req.socket.remoteAddress;
  const f = failedLogins.get(ip) || { count: 0, until: 0 };
  if (f.until > Date.now()) {
    return sendJson(res, 429, { error: 'Zu viele Fehlversuche. Bitte eine Minute warten.' });
  }
  let password = '';
  try { password = JSON.parse(await readBody(req)).password; } catch { /* leer */ }
  if (!password || !passwordMatches(password)) {
    f.count += 1;
    if (f.count >= 5) { f.count = 0; f.until = Date.now() + 60 * 1000; }
    failedLogins.set(ip, f);
    await new Promise((r) => setTimeout(r, 600));
    return sendJson(res, 401, { error: 'Falsches Passwort.' });
  }
  failedLogins.delete(ip);
  const token = crypto.randomBytes(32).toString('hex');
  sessions[hash(token)] = { created: Date.now(), expires: Date.now() + SESSION_DAYS * 864e5, agent: String(req.headers['user-agent'] || '').slice(0, 120) };
  saveSessions();
  sendJson(res, 200, { ok: true }, { 'Set-Cookie': sessionCookie(req, token, SESSION_DAYS * 86400) });
}

/* ---------- API ---------- */

async function handleApi(req, res, route, url) {
  // Schutz vor Aufrufen fremder Webseiten: eigener Header erzwingt CORS-Preflight, Origin muss passen
  // (Vergleich über den Host, da hinter dem HTTPS-Proxy das Schema nicht sicher bekannt ist)
  const origin = req.headers.origin;
  let originHost = null;
  try { originHost = origin ? new URL(origin).host : null; } catch { /* ungültig */ }
  const ownHosts = [req.headers.host, req.headers['x-forwarded-host']].filter(Boolean);
  if (req.headers['x-kanban'] !== '1' || (origin && !ownHosts.includes(originHost))) {
    return sendJson(res, 403, { error: 'Nicht erlaubt' });
  }

  if (route === 'POST /api/login') return handleLogin(req, res);

  const session = currentSession(req);
  if (!session) return sendJson(res, 401, { error: 'Nicht angemeldet' });

  if (route === 'POST /api/logout') {
    delete sessions[session.key];
    saveSessions();
    return sendJson(res, 200, { ok: true }, { 'Set-Cookie': sessionCookie(req, '', 0) });
  }

  if (route === 'GET /api/config') {
    return sendJson(res, 200, {
      version: SERVER_VERSION,
      mode: 'nas',
      folder: BACKUP_LABEL,
      folderFixed: true,
      exists: true,
      dataModified: await dataModified(),
    });
  }

  // ---- Boards (data.json) ----
  if (route === 'GET /api/data') {
    const buf = await readOrNull(DATA_FILE);
    const etag = await dataETag();
    if (buf) return send(res, 200, buf, 'application/json; charset=utf-8', { ETag: etag });
    return sendJson(res, 200, { empty: true }, { ETag: etag });
  }
  if (route === 'GET /api/data/meta') {
    return sendJson(res, 200, { etag: await dataETag(), modified: await dataModified() });
  }
  if (route === 'PUT /api/data') {
    // Schutz vor Überschreiben: Hat ein anderes Gerät inzwischen gespeichert, gibt es 409
    const ifMatch = req.headers['if-match'];
    if (ifMatch && ifMatch !== await dataETag()) {
      return sendJson(res, 409, { error: 'conflict', etag: await dataETag() });
    }
    const body = await readBody(req);
    try { JSON.parse(body); } catch { return sendJson(res, 400, { error: 'Ungültige Daten' }); }
    await writeFileAtomic(DATA_FILE, body);
    return sendJson(res, 200, { etag: await dataETag() });
  }

  // ---- Einstellungen der Sicherung (settings.json) ----
  if (route === 'GET /api/settings') {
    const buf = await readOrNull(SETTINGS_FILE);
    return buf ? send(res, 200, buf, 'application/json; charset=utf-8') : sendJson(res, 200, {});
  }
  if (route === 'PUT /api/settings') {
    const body = await readBody(req);
    try { JSON.parse(body); } catch { return sendJson(res, 400, { error: 'Ungültige Daten' }); }
    await writeFileAtomic(SETTINGS_FILE, body);
    return sendJson(res, 200, { ok: true });
  }

  // ---- Verlauf (log.jsonl) ----
  if (route === 'GET /api/log') {
    const limit = Math.min(parseInt(url.searchParams.get('limit'), 10) || 1000, 10000);
    const lines = ((await readOrNull(LOG_FILE)) || '').toString('utf8').split('\n').filter(Boolean);
    const entries = [];
    for (const line of lines.slice(-limit).reverse()) {
      try { entries.push(JSON.parse(line)); } catch { /* defekte Zeile überspringen */ }
    }
    return sendJson(res, 200, { entries });
  }
  if (route === 'POST /api/log') {
    let entries;
    try { entries = JSON.parse(await readBody(req)).entries; } catch { /* unten abgelehnt */ }
    if (!Array.isArray(entries)) return sendJson(res, 400, { error: 'Ungültige Daten' });
    // Bereits gespeicherte Einträge (gleiche id) nicht doppelt ablegen
    const known = new Set((((await readOrNull(LOG_FILE)) || '').toString('utf8').match(/"id":"[^"]*"/g) || []).slice(-5000));
    const lines = entries.filter((e) => e && typeof e === 'object' && typeof e.ts === 'number' &&
      !known.has(`"id":${JSON.stringify(String(e.id))}`))
      .slice(0, 2000).map((e) => JSON.stringify(e).slice(0, 4000) + '\n');
    await fsp.appendFile(LOG_FILE, lines.join(''), 'utf8');
    await pruneLog();
    return sendJson(res, 200, { ok: true, count: lines.length });
  }

  // ---- Updates von GitHub ----
  if (route === 'GET /api/update') {
    return sendJson(res, 200, await updateInfo(url.searchParams.get('force') === '1'));
  }
  if (route === 'POST /api/update') {
    if (updateRunning) return sendJson(res, 409, { error: 'Das Update läuft bereits.' });
    updateRunning = true;
    let result;
    try { result = await installUpdate(); } finally { updateRunning = false; }
    sendJson(res, 200, result);
    if (result.restart) {
      // Neuer Server-Code: beenden, Docker startet den Container mit der neuen Fassung neu
      console.log(`Update auf Version ${result.version} installiert – Neustart.`);
      setTimeout(() => server.close(() => process.exit(0)), 500);
      setTimeout(() => process.exit(0), 3000);
    }
    return;
  }

  // Der Sicherungsordner ist auf dem NAS fest (Volume „backups“)
  if (route === 'POST /api/pick-folder') return sendJson(res, 200, { cancelled: true, fixed: true });
  if (route === 'POST /api/open-folder') return sendJson(res, 200, { ok: false, fixed: true });

  if (route === 'GET /api/backups') {
    const items = [];
    for (const name of await listBackups()) {
      const file = path.join(BACKUP_DIR, name);
      const st = await fsp.stat(file);
      items.push({ name, size: st.size, modified: st.mtime.toISOString(), encrypted: await isEncrypted(file) });
    }
    return sendJson(res, 200, { items });
  }

  if (route === 'POST /api/backups') {
    const body = await readBody(req);
    // Nur verschlüsselte Sicherungen annehmen – Klartext landet nie auf der Platte
    if (!ENCRYPTED_MARKER.test(body.slice(0, 200))) {
      return sendJson(res, 400, { error: 'Nur verschlüsselte Sicherungen werden gespeichert.' });
    }
    const name = `projecthub-backup-${timestamp()}.json`;
    await fsp.writeFile(path.join(BACKUP_DIR, name), body, 'utf8');
    const keep = parseInt(url.searchParams.get('keep'), 10) || 0;
    if (keep > 0) {
      for (const old of (await listBackups()).slice(keep)) await fsp.unlink(path.join(BACKUP_DIR, old));
    }
    return sendJson(res, 200, { name });
  }

  const m = route.match(/^(GET|DELETE) \/api\/backups\/(.+)$/);
  if (m) {
    const name = m[2];
    const file = path.join(BACKUP_DIR, name);
    if (!BACKUP_PATTERN.test(name) || !(await readOrNull(file))) {
      return sendJson(res, 404, { error: 'Sicherung nicht gefunden' });
    }
    if (m[1] === 'GET') return send(res, 200, await fsp.readFile(file), 'application/json; charset=utf-8');
    await fsp.unlink(file);
    return sendJson(res, 200, { ok: true });
  }

  return sendJson(res, 404, { error: 'Unbekannte Anfrage' });
}

/* ---------- Statische Dateien ---------- */

async function handleStatic(req, res, pathname) {
  if (pathname === '/') pathname = '/index.html';
  const isPublic = PUBLIC_FILES.has(pathname);

  if (!isPublic && !currentSession(req)) {
    // Nicht angemeldet: zur Anmeldeseite
    if (pathname.endsWith('.html')) return send(res, 302, '', null, { Location: '/login.html' });
    return send(res, 401, 'Nicht angemeldet', 'text/plain; charset=utf-8');
  }

  const full = path.resolve(APP_DIR, '.' + pathname);
  const type = MIME_TYPES[path.extname(full).toLowerCase()];
  // Nur App-Dateien aus dem App-Ordner ausliefern
  if (!full.startsWith(APP_DIR + path.sep) || !type || PRIVATE_FILES.has(pathname)) {
    return send(res, 404, 'Nicht gefunden', 'text/plain; charset=utf-8');
  }
  const buf = await readOrNull(full);
  if (!buf) return send(res, 404, 'Nicht gefunden', 'text/plain; charset=utf-8');
  return send(res, 200, buf, type);
}

/* ---------- Server ---------- */

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    const pathname = decodeURIComponent(url.pathname);
    if (pathname === '/__ping') return send(res, 200, SERVER_VERSION, 'text/plain');
    if (pathname.startsWith('/api/')) return await handleApi(req, res, `${req.method} ${pathname}`, url);
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, '', null);
    return await handleStatic(req, res, pathname);
  } catch (err) {
    console.error(err);
    if (!res.headersSent) sendJson(res, err.status || 500, { error: err.message });
    else res.end();
  }
});

server.listen(PORT, () => {
  console.log(`ProjectHub läuft auf Port ${PORT} (Daten: ${DATA_DIR}, Sicherungen: ${BACKUP_DIR})`);
});

for (const sig of ['SIGTERM', 'SIGINT']) {
  process.on(sig, () => server.close(() => process.exit(0)));
}
