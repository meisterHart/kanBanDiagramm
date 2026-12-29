'use strict';

/* =========================================================
   ProjectHub – lokal, ohne Server.
   Alle Daten liegen im localStorage des Browsers.
   ========================================================= */

const STORAGE_KEY = 'kanban-app-v1';

const $ = (sel) => document.querySelector(sel);
const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36);

const ICONS = {
  plus: '<path d="M12 5v14M5 12h14"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16v4z"/><path d="M13.5 6.5l4 4"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  left: '<path d="M15 6l-6 6 6 6"/>',
  right: '<path d="M9 6l6 6-6 6"/>',
  up: '<path d="M6 15l6-6 6 6"/>',
  down: '<path d="M6 9l6 6 6-6"/>',
  check: '<circle cx="12" cy="12" r="9"/><path d="M8 12l3 3 5-6"/>',
  note: '<path d="M6 4h9l4 4v12H6z"/><path d="M9 12h7M9 16h5"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  archive: '<rect x="3" y="4" width="18" height="4" rx="1"/><path d="M5 8v11h14V8M10 12h4"/>',
  limit: '<path d="M4 18a8 8 0 1 1 16 0"/><path d="M12 18l4-6"/>',
  restore: '<path d="M4 12a8 8 0 1 0 3-6.2"/><path d="M4 4v4h4"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 ' +
    '1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 ' +
    '.3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 ' +
    '1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0 ' +
    '-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  move: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M10 13h6M13 10l3 3-3 3"/>',
  chevron: '<path d="M7 10l5 5 5-5"/>',
  layers: '<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/>',
  download: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
  more: '<circle cx="5" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="19" cy="12" r="1.4"/>',
  grip: '<circle cx="9" cy="6" r="1.2"/><circle cx="15" cy="6" r="1.2"/><circle cx="9" cy="12" r="1.2"/>' +
    '<circle cx="15" cy="12" r="1.2"/><circle cx="9" cy="18" r="1.2"/><circle cx="15" cy="18" r="1.2"/>',
};

const CARD_COLORS = [
  { id: 'red', label: 'Rot', hex: '#e5484d' },
  { id: 'orange', label: 'Orange', hex: '#f76b15' },
  { id: 'yellow', label: 'Gelb', hex: '#e8b400' },
  { id: 'green', label: 'Grün', hex: '#30a46c' },
  { id: 'blue', label: 'Blau', hex: '#3e7bfa' },
  { id: 'purple', label: 'Lila', hex: '#8e4ec6' },
];
const colorById = (id) => CARD_COLORS.find((c) => c.id === id);

// Kopfzeilenfarben je Board (wie die Pläne in Microsoft Planner) – Verlauf von c1 nach c2
const BOARD_THEMES = [
  { id: 'blue', label: 'Blau', c1: '#1e5bc6', c2: '#3b82f6' },
  { id: 'teal', label: 'Türkis', c1: '#0e6f86', c2: '#14a3a8' },
  { id: 'green', label: 'Grün', c1: '#1f7a4a', c2: '#34a36b' },
  { id: 'purple', label: 'Lila', c1: '#5b3cc4', c2: '#8b5cf6' },
  { id: 'pink', label: 'Pink', c1: '#b0306f', c2: '#e05597' },
  { id: 'red', label: 'Rot', c1: '#b42b35', c2: '#e5484d' },
  { id: 'orange', label: 'Orange', c1: '#c2410c', c2: '#f07a2a' },
  { id: 'gold', label: 'Gold', c1: '#9a5d06', c2: '#d49b14' },
  { id: 'slate', label: 'Schiefer', c1: '#334155', c2: '#5b6b82' },
  { id: 'none', label: 'Neutral', c1: null, c2: null },
];
const themeOf = (board) => BOARD_THEMES.find((t) => t.id === board.theme) || BOARD_THEMES[0];

/** Farbe für ein neues Board: die bisher am seltensten verwendete */
function nextTheme() {
  const used = (id) => state.boards.filter((b) => b.theme === id).length;
  return BOARD_THEMES.filter((t) => t.c1).reduce((best, t) => (used(t.id) < used(best.id) ? t : best)).id;
}

/** Bis zu zwei Anfangsbuchstaben, z. B. „Projekt Alpha“ → „PA“ */
function initials(name) {
  const words = name.trim().split(/\s+/).filter(Boolean);
  return (words.length > 1 ? words[0][0] + words[1][0] : (words[0] || '?').slice(0, 2)).toUpperCase();
}

function boardTile(board, extraClass = '') {
  const t = themeOf(board);
  return el('span', {
    class: `board-tile ${extraClass}` + (t.c1 ? '' : ' neutral'),
    style: t.c1 ? `--c1:${t.c1};--c2:${t.c2}` : null,
    'aria-hidden': 'true',
  }, initials(board.name));
}

function icon(name) {
  const span = document.createElement('span');
  span.style.display = 'contents';
  span.innerHTML = `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;
  return span.firstChild;
}

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key === 'class') node.className = value;
    else if (key === 'dataset') Object.assign(node.dataset, value);
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (value === true) node.setAttribute(key, '');
    else if (value !== false && value != null) node.setAttribute(key, value);
  }
  for (const child of children.flat()) {
    if (child == null || child === false) continue;
    node.append(child instanceof Node ? child : String(child));
  }
  return node;
}

function iconBtn(name, label, onClick, extraClass = '') {
  return el('button', {
    type: 'button',
    class: `icon-btn ${extraClass}`,
    title: label,
    'aria-label': label,
    onclick: onClick,
  }, icon(name));
}

/* ---------- Daten ---------- */

function defaultBoard(name = 'Mein Board', theme = 'blue') {
  return {
    id: uid(),
    name,
    theme,
    columns: [
      { id: uid(), name: 'Zu erledigen' },
      { id: uid(), name: 'In Arbeit' },
      { id: uid(), name: 'Erledigt' },
    ],
    rows: [{ id: uid(), name: 'Allgemein' }],
    cards: [],
  };
}

/* ---------- Bereiche (z. B. Arbeit, Privat, Verein) ----------
   Jedes Board gehört zu genau einem Bereich; die Seitenleiste zeigt nur
   die Boards des aktiven Bereichs. */

function defaultWorkspace(name = 'Allgemein', color = 'blue') {
  return { id: uid(), name, color };
}

/** Ältere Daten kennen keine Bereiche: ergänzen und Verweise reparieren */
function normalizeState(s = state) {
  if (!Array.isArray(s.workspaces) || !s.workspaces.length) s.workspaces = [defaultWorkspace()];
  const ids = new Set(s.workspaces.map((w) => w.id));
  for (const b of s.boards) if (!ids.has(b.workspaceId)) b.workspaceId = s.workspaces[0].id;
  if (!ids.has(s.activeWorkspaceId)) {
    s.activeWorkspaceId = s.boards.find((b) => b.id === s.activeBoardId)?.workspaceId || s.workspaces[0].id;
  }
  // Jeder Bereich hat mindestens ein Board, das nicht archiviert ist
  for (const w of s.workspaces) {
    if (!s.boards.some((b) => b.workspaceId === w.id && !b.archived)) s.boards.push({ ...defaultBoard(), workspaceId: w.id });
  }
  return s;
}

function activeWorkspace() {
  if (!state.workspaces) normalizeState();
  return state.workspaces.find((w) => w.id === state.activeWorkspaceId) || state.workspaces[0];
}

const workspaceOf = (board) => state.workspaces.find((w) => w.id === board.workspaceId);
const boardsOf = (ws) => state.boards.filter((b) => b.workspaceId === ws.id);
/** Boards, die in der Seitenleiste stehen (ohne archivierte) */
const liveBoardsOf = (ws) => boardsOf(ws).filter((b) => !b.archived);
const archivedBoardsOf = (ws) => boardsOf(ws).filter((b) => b.archived);
const workspaceTheme = (ws) => BOARD_THEMES.find((t) => t.id === ws.color && t.c1) || BOARD_THEMES[0];

function isValidState(s) {
  return s && Array.isArray(s.boards) && s.boards.length > 0 &&
    s.boards.every((b) => b && Array.isArray(b.columns) && Array.isArray(b.rows) && Array.isArray(b.cards));
}

/* ---------- Speicherort ----------
   Mit lokalem Server (Start über das Desktop-Symbol) liegen die Boards in
   %APPDATA%\ProjectHub\data.json – damit sieht jeder Browser dieselben Daten.
   Ohne Server (index.html direkt geöffnet) bleibt der Browser-Speicher. */

const API_HEADERS = { 'X-Kanban': '1' };
const API_TIMEOUT = 10 * 1000;

/** Server nicht erreichbar (kein Netz, Frist abgelaufen, Proxy ohne Server) – im Unterschied zu einer Fehlerantwort */
const isUnreachable = (err) => err instanceof TypeError || err.name === 'TimeoutError' || err.name === 'AbortError' ||
  [502, 503, 504].includes(err.status);

const serverError = (res) => Object.assign(new Error(`Serverfehler ${res.status}`), { status: res.status });

/** fetch für /api – ohne Anmeldung (NAS) geht es zur Anmeldeseite, statt still lokal weiterzuarbeiten */
async function apiFetch(url, { timeout = API_TIMEOUT, ...options } = {}) {
  // Ohne Frist hängt eine Anfrage nach einem Netzwechsel oder Energiesparmodus ewig, und
  // ProjectHub bliebe bis zum Neustart „offline“
  if (timeout) options.signal = AbortSignal.timeout(timeout);
  const res = await fetch(url, options);
  if (res.status === 401) {
    location.replace('/login.html');
    await new Promise(() => {}); // hier geht es nicht weiter
  }
  return res;
}
let storageMode = 'local'; // 'server' | 'local'
let isFirstRun = false;
let dataEtag = null;       // Version der Datendatei, schützt vor Überschreiben
let saveDirty = false;
let saveInFlight = false;
let saveRetryTimer = null;

/* ---------- Offline-Kopie und Abgleich ----------
   Mit Server liegt auf jedem Gerät eine Kopie (localStorage). Ist der Server nicht
   erreichbar, wird darauf weitergearbeitet. Später werden die Änderungen mit dem
   Server-Stand zusammengeführt (mergeStates in sync.js). */

const SYNC_CACHE_KEY = 'projecthub-sync-v1';
let baseJson = null;           // letzter Stand, den Server und dieses Gerät gemeinsam kennen
let online = true;
let hadOfflineChanges = false; // offline gearbeitet – beim nächsten Abgleich melden
let trackedState = null;       // Vergleichsstand für Verlauf und Zeitstempel

function writeSyncCache() {
  if (storageMode !== 'server') return;
  try {
    localStorage.setItem(SYNC_CACHE_KEY, JSON.stringify({
      base: baseJson, etag: dataEtag, state: JSON.stringify(state), dirty: saveDirty || saveInFlight,
    }));
  } catch { /* Speicher voll – der Server hat den Stand trotzdem */ }
}

function readSyncCache() {
  try {
    const c = JSON.parse(localStorage.getItem(SYNC_CACHE_KEY));
    if (!c) return null;
    return { baseJson: c.base, base: c.base ? JSON.parse(c.base) : null, etag: c.etag, state: JSON.parse(c.state), dirty: !!c.dirty };
  } catch {
    return null;
  }
}

const isUserEditing = () => !!document.querySelector('dialog[open]') ||
  !!document.activeElement?.matches('input, textarea, [contenteditable="true"]');

function setOnline(value) {
  if (online === value) return;
  online = value;
  renderSyncStatus();
  if (value) document.dispatchEvent(new Event('projecthub:online'));
  if (!value) {
    toast('Server nicht erreichbar – ProjectHub speichert auf diesem Gerät und gleicht später ab.',
      { type: 'error', duration: 8000 });
  }
}

function renderSyncStatus() {
  const box = $('#sync-status');
  if (!box) return;
  box.hidden = online;
  box.textContent = 'Server nicht erreichbar – Änderungen bleiben auf diesem Gerät. Neuer Versuch läuft …';
}

/** Vergleichsstand neu setzen, wenn der Stand von außen kommt (Laden, Abgleich, Wiederherstellen) */
function resetChangeTracking() {
  trackedState = JSON.parse(JSON.stringify(state));
}

/** Änderungen seit dem letzten Speichern: Zeitstempel setzen und im Verlauf festhalten */
function trackChanges() {
  if (trackedState) {
    const entries = detectChanges(trackedState, state);
    if (entries.length) addLogEntries(entries);
  }
  resetChangeTracking();
}

/** Kurzfassung einer verdrängten Fassung für den Verlauf */
function summarizeLost(value) {
  if (value == null) return undefined;
  if (isPlainObject(value)) {
    const notes = value.notes ? ` – ${value.notes}` : '';
    return String(value.title || value.name || value.text || JSON.stringify(value)).slice(0, 200) + notes.slice(0, 300);
  }
  return String(value).slice(0, 300);
}

/** Meinen Stand mit dem des Servers zusammenführen und übernehmen */
function applyMerge(base, theirs) {
  const { state: merged, conflicts } = mergeStates(base, state, theirs);
  state = merged;
  baseJson = JSON.stringify(theirs);
  normalizeState();
  saveDirty = saveDirty || JSON.stringify(state) !== baseJson;
  if (conflicts.length) {
    addLogEntries(conflicts.map((c) => ({
      type: 'sync.conflict', name: c.name, kept: c.kept,
      deletedElsewhere: c.deletedElsewhere, deletedHere: c.deletedHere, lost: summarizeLost(c.lost),
    })));
    toast(`${conflicts.length === 1 ? 'Ein Element wurde' : `${conflicts.length} Elemente wurden`} auf zwei Geräten ` +
      'geändert – die neuere Fassung gilt.', { type: 'info', duration: 10000, actionText: 'Verlauf', onAction: openHistory });
  }
  if (hadOfflineChanges) {
    hadOfflineChanges = false;
    addLogEntries([{ type: 'sync.offline' }]);
    toast('Offline-Änderungen wurden mit dem Server abgeglichen.', { type: 'success' });
  }
  resetChangeTracking();
}

async function mergeWithServer() {
  const { data, etag } = await fetchServerData();
  if (!isValidState(data)) return;
  dataEtag = etag;
  applyMerge(baseJson ? JSON.parse(baseJson) : data, data);
  writeSyncCache();
  render();
}

function freshState() {
  const ws = defaultWorkspace();
  const board = { ...defaultBoard(), workspaceId: ws.id };
  return { workspaces: [ws], activeWorkspaceId: ws.id, boards: [board], activeBoardId: board.id };
}

function loadLocal() {
  try {
    const s = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (isValidState(s)) return s;
  } catch { /* leer oder defekt */ }
  return null;
}

let state = freshState();

async function fetchServerData() {
  const res = await apiFetch('/api/data', { headers: API_HEADERS, cache: 'no-store' });
  if (!res.ok) throw serverError(res);
  return { data: await res.json(), etag: res.headers.get('ETag') };
}

async function initStorage() {
  const local = loadLocal();
  let unreachable = false;
  if (location.protocol.startsWith('http')) {
    const cache = readSyncCache();
    try {
      const { data, etag } = await fetchServerData();
      storageMode = 'server';
      dataEtag = etag;
      if (isValidState(data)) {
        if (cache?.dirty && cache.base && isValidState(cache.state)) {
          // Auf diesem Gerät gab es noch nicht abgeglichene Änderungen (z. B. offline)
          state = cache.state;
          hadOfflineChanges = true;
          applyMerge(cache.base, data);
        } else {
          state = data;
          baseJson = JSON.stringify(data);
        }
        if (local) leftoverLocal = local;
      } else if (local) {
        // Einmalige Übernahme der bisherigen Boards aus diesem Browser in die Datendatei
        state = local;
        saveDirty = true;
        await flushSave();
        if (!saveDirty) {
          localStorage.setItem(STORAGE_KEY + '-migrated', localStorage.getItem(STORAGE_KEY));
          localStorage.removeItem(STORAGE_KEY);
          toast('Deine Boards wurden aus diesem Browser in die ProjectHub-Datendatei übernommen.',
            { type: 'success', duration: 8000 });
        }
      } else {
        isFirstRun = true;
      }
      resetChangeTracking();
      writeSyncCache();
      if (saveDirty) flushSave();
      return;
    } catch (err) {
      unreachable = isUnreachable(err);
      // Nicht erreichbar und eine Kopie auf diesem Gerät: offline weiterarbeiten
      if (unreachable && cache && isValidState(cache.state)) {
        storageMode = 'server';
        state = cache.state;
        baseJson = cache.baseJson;
        dataEtag = cache.etag;
        saveDirty = cache.dirty;
        hadOfflineChanges = cache.dirty;
        resetChangeTracking();
        setOnline(false);
        saveRetryTimer = setTimeout(flushSave, 15000);
        return;
      }
    }
  }
  storageMode = 'local';
  if (local) state = local;
  else if (!unreachable) isFirstRun = true;
  resetChangeTracking();
  // Es gibt einen Server, er antwortet nur gerade nicht: syncFromServer versucht es weiter
  if (unreachable) setOnline(false);
}

/** In diesem Browser liegen noch Boards von vor der Umstellung, die Datendatei hat aber schon andere. */
let leftoverLocal = null;

async function offerLeftoverLocal() {
  if (!leftoverLocal) return;
  const local = leftoverLocal;
  leftoverLocal = null;
  const names = local.boards.map((b) => b.name).join(', ');
  const choice = await choiceDialog({
    title: 'Ältere Boards in diesem Browser gefunden',
    message: `In diesem Browser liegen noch Boards aus der Zeit vor der Umstellung (${names}). ` +
      'ProjectHub verwendet jetzt die gemeinsame Datendatei. Sollen stattdessen diese älteren Boards geladen werden?',
    type: 'warning',
    cancelText: '',
    choices: [
      { value: 'discard', label: 'Verwerfen', style: 'ghost' },
      { value: 'load', label: 'Ältere Boards laden', style: 'primary' },
    ],
  });
  localStorage.setItem(STORAGE_KEY + '-migrated', JSON.stringify(local));
  localStorage.removeItem(STORAGE_KEY);
  if (choice === 'load') {
    withUndo('Ältere Boards geladen', () => { state = local; });
  }
}

function save() {
  trackChanges();
  document.dispatchEvent(new Event('kanban:saved'));
  if (storageMode === 'server') {
    saveDirty = true;
    if (!online) hadOfflineChanges = true;
    writeSyncCache();
    flushSave();
    return;
  }
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (err) {
    toast('Speichern fehlgeschlagen: ' + err.message, { type: 'error', duration: 8000 });
  }
}

/** Schickt den aktuellen Stand an den Server. Höchstens eine Anfrage gleichzeitig. */
async function flushSave() {
  if (saveInFlight || !saveDirty || storageMode !== 'server') return;
  saveInFlight = true;
  saveDirty = false;
  clearTimeout(saveRetryTimer);
  let failed = false;
  try {
    const body = JSON.stringify(state);
    const headers = { ...API_HEADERS, 'Content-Type': 'application/json' };
    if (dataEtag) headers['If-Match'] = dataEtag;
    const res = await apiFetch('/api/data', { method: 'PUT', headers, body });
    if (res.status === 409) {
      // Ein anderes Gerät hat inzwischen gespeichert: zusammenführen – aber nicht mitten in einer Eingabe
      saveDirty = true;
      setOnline(true);
      if (isUserEditing()) {
        failed = true;
        saveRetryTimer = setTimeout(flushSave, 3000);
      } else {
        await mergeWithServer();
      }
    } else {
      if (!res.ok) throw serverError(res);
      dataEtag = (await res.json()).etag;
      baseJson = body;
      setOnline(true);
      if (hadOfflineChanges) {
        hadOfflineChanges = false;
        addLogEntries([{ type: 'sync.offline' }]);
        toast('Wieder verbunden – deine Offline-Änderungen sind gespeichert.', { type: 'success' });
      }
    }
  } catch {
    failed = true;
    saveDirty = true;
    setOnline(false);
    saveRetryTimer = setTimeout(flushSave, 15000);
  } finally {
    saveInFlight = false;
    writeSyncCache();
  }
  if (!failed && saveDirty) flushSave();
}

let syncRunning = false;
let syncFailures = 0;

/**
 * Verbindung prüfen und Änderungen anderer Geräte übernehmen. Geprüft wird immer, auch während
 * einer Eingabe; übernommen wird nur, wenn hier gerade nichts offen ist.
 */
async function syncFromServer() {
  // Lokaler Betrieb (index.html ohne Server) – außer der Server war beim Start nur nicht erreichbar
  if (syncRunning || saveInFlight || (storageMode !== 'server' && online)) return;
  syncRunning = true;
  try {
    const res = await apiFetch('/api/data/meta', { headers: API_HEADERS, cache: 'no-store' });
    if (!res.ok) throw serverError(res);
    const meta = await res.json();
    syncFailures = 0;
    if (storageMode !== 'server') {
      // Ohne Server und ohne Kopie gestartet: jetzt mit den echten Boards neu laden
      if (!isUserEditing()) location.reload();
      return;
    }
    setOnline(true);
    if (isUserEditing() || saveInFlight) return;
    if (meta.etag !== dataEtag) await mergeWithServer();
    if (saveDirty) flushSave();
    flushLog();
  } catch {
    // Direkt nach dem Aufwachen ist das Netz oft noch nicht da: erst beim zweiten Mal melden
    syncFailures += 1;
    if (syncFailures > 1) setOnline(false);
    else setTimeout(syncFromServer, 3000);
  } finally {
    syncRunning = false;
  }
}

// Ungespeichertes beim Schließen noch losschicken (die Kopie auf dem Gerät hat es ohnehin)
window.addEventListener('pagehide', () => {
  flushLog({ keepalive: true });
  if (storageMode !== 'server' || !saveDirty) return;
  try {
    const headers = { ...API_HEADERS, 'Content-Type': 'application/json' };
    if (dataEtag) headers['If-Match'] = dataEtag;
    fetch('/api/data', { method: 'PUT', keepalive: true, headers, body: JSON.stringify(state) });
  } catch { /* zu groß für keepalive – die Kopie auf dem Gerät wird beim nächsten Start abgeglichen */ }
});
window.addEventListener('online', syncFromServer);
window.addEventListener('pageshow', (e) => { if (e.persisted) syncFromServer(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) syncFromServer(); });

/* ---------- Verlauf ----------
   Einträge sammeln sich kurz (Tippen wird zusammengefasst) und gehen dann an den Server
   (/api/log) bzw. ohne Server in den Browser-Speicher. */

const LOG_PENDING_KEY = 'projecthub-log-pending';
const LOG_LOCAL_KEY = 'projecthub-log';
const LOG_MERGE_WINDOW = 3 * 60 * 1000;
let pendingLog = [];
try { pendingLog = JSON.parse(localStorage.getItem(LOG_PENDING_KEY)) || []; } catch { /* leer */ }
let logFlushTimer = null;
let logFlushing = false;

function persistPendingLog() {
  try { localStorage.setItem(LOG_PENDING_KEY, JSON.stringify(pendingLog)); } catch { /* nicht kritisch */ }
}

function addLogEntries(entries) {
  const now = Date.now();
  const device = deviceName();
  for (const e of entries) {
    const recent = (key) => pendingLog.find((p) => p.key === key && now - p.ts < LOG_MERGE_WINDOW);
    const id = e.key?.split(':')[1];
    // Umbenennen direkt nach dem Anlegen: im Eintrag „angelegt“ aufgehen lassen
    const added = id && /^rename:/.test(e.key) && recent(`add:${id}`);
    if (added) {
      if (added.type === 'check.add') added.to = e.to; else added.name = e.to;
      continue;
    }
    const same = e.key && recent(e.key);
    if (same) {
      Object.assign(same, { ...e, from: same.from, ts: now });
      if (same.from !== undefined && same.from === same.to) pendingLog.splice(pendingLog.indexOf(same), 1);
      continue;
    }
    pendingLog.push({ id: uid(), ts: now, device, ...e });
  }
  persistPendingLog();
  clearTimeout(logFlushTimer);
  logFlushTimer = setTimeout(flushLog, 8000);
}

function logRetentionDays() {
  return typeof backupSettings !== 'undefined' && backupSettings.logRetentionDays != null
    ? backupSettings.logRetentionDays : 365;
}

async function flushLog({ keepalive = false } = {}) {
  if (logFlushing || !pendingLog.length) return;
  const batch = pendingLog.slice();
  const strip = ({ key, ...rest }) => rest;
  if (storageMode !== 'server') {
    try {
      const days = logRetentionDays();
      const limit = days ? Date.now() - days * 864e5 : 0;
      const all = [...(JSON.parse(localStorage.getItem(LOG_LOCAL_KEY)) || []), ...batch.map(strip)]
        .filter((e) => e.ts >= limit).slice(-3000);
      localStorage.setItem(LOG_LOCAL_KEY, JSON.stringify(all));
      pendingLog = pendingLog.filter((e) => !batch.includes(e));
      persistPendingLog();
    } catch { /* nicht kritisch */ }
    return;
  }
  logFlushing = true;
  try {
    const res = await apiFetch('/api/log', {
      method: 'POST',
      keepalive,
      headers: { ...API_HEADERS, 'Content-Type': 'application/json' },
      body: JSON.stringify({ entries: batch.map(strip) }),
    });
    if (res.ok) {
      pendingLog = pendingLog.filter((e) => !batch.includes(e));
      persistPendingLog();
    }
  } catch { /* später erneut */ } finally {
    logFlushing = false;
  }
}

async function loadLog() {
  let entries = [];
  if (storageMode === 'server') {
    try {
      const res = await apiFetch('/api/log?limit=3000', { headers: API_HEADERS, cache: 'no-store' });
      if (res.ok) entries = (await res.json()).entries || [];
    } catch { /* offline: nur die Einträge dieses Geräts */ }
  } else {
    try { entries = JSON.parse(localStorage.getItem(LOG_LOCAL_KEY)) || []; } catch { /* leer */ }
  }
  // Doppelte Einträge (z. B. beim Schließen gesendet und danach erneut) nur einmal zeigen
  const seen = new Set();
  return [...entries, ...pendingLog].filter((e) => !seen.has(e.id) && seen.add(e.id))
    .sort((a, b) => b.ts - a.ts);
}

/** Löschen mit „Rückgängig“-Möglichkeit: Vorher-Stand merken, danach Toast anbieten. */
function withUndo(message, change) {
  const before = JSON.stringify(state);
  change();
  commit();
  toast(message, {
    type: 'success',
    actionText: 'Rückgängig',
    onAction: () => { state = JSON.parse(before); commit(); },
  });
}

function commit() {
  normalizeState();
  save();
  render();
}

function activeBoard() {
  const ws = activeWorkspace();
  let board = state.boards.find((b) => b.id === state.activeBoardId && b.workspaceId === ws.id && !b.archived);
  if (!board) {
    const boards = liveBoardsOf(ws);
    board = boards.find((b) => b.id === ws.lastBoardId) || boards[0];
    state.activeBoardId = board.id;
  }
  ws.lastBoardId = board.id; // beim Zurückwechseln in den Bereich wieder dieses Board öffnen
  return board;
}

const cardsIn = (board, rowId, colId) => board.cards.filter((c) => c.rowId === rowId && c.colId === colId);
const archiveOf = (board) => (board.archive ||= []);

/* ---------- Suche & Farbfilter ---------- */

let searchTerm = '';
const activeColors = new Set();

const isFiltering = () => searchTerm !== '' || activeColors.size > 0;

function cardText(card) {
  return [card.title, card.notes, ...(card.checklist || []).map((i) => i.text)].join('\n').toLowerCase();
}

function matchesFilter(card) {
  if (activeColors.size && !activeColors.has(card.color || 'none')) return false;
  if (searchTerm && !cardText(card).includes(searchTerm)) return false;
  return true;
}

function renderFilters() {
  const box = $('#color-filter');
  box.replaceChildren(...[...CARD_COLORS, { id: 'none', label: 'Ohne Farbe', hex: 'transparent' }].map((c) =>
    el('button', {
      type: 'button',
      class: 'swatch' + (c.id === 'none' ? ' none' : '') + (activeColors.has(c.id) ? ' active' : ''),
      style: `--swatch:${c.hex}`,
      title: `Filter: ${c.label}`,
      'aria-label': `Filter: ${c.label}`,
      'aria-pressed': String(activeColors.has(c.id)),
      onclick: () => {
        if (activeColors.has(c.id)) activeColors.delete(c.id);
        else activeColors.add(c.id);
        renderFilters();
        renderBoard();
      },
    })));

  const info = $('#filter-info');
  if (isFiltering()) {
    const board = activeBoard();
    const hits = board.cards.filter(matchesFilter).length;
    info.replaceChildren(
      `${hits} von ${board.cards.length}`,
      el('button', { type: 'button', class: 'link-btn', onclick: clearFilters }, 'Filter zurücksetzen'),
    );
  } else {
    info.replaceChildren();
  }
}

function clearFilters() {
  searchTerm = '';
  $('#search').value = '';
  activeColors.clear();
  renderFilters();
  renderBoard();
}

function moveInArray(arr, index, delta) {
  const target = index + delta;
  if (target < 0 || target >= arr.length) return;
  [arr[index], arr[target]] = [arr[target], arr[index]];
}

/* ---------- Boards (Seitenleiste) ---------- */

function createBoard() {
  const board = { ...defaultBoard('Neues Board', nextTheme()), workspaceId: activeWorkspace().id };
  state.boards.push(board);
  state.activeBoardId = board.id;
  commit();
  const name = document.querySelector('.board-item.active .board-name');
  if (name) inlineEdit(name, board.name, (v) => { board.name = v; });
}

async function copyBoard(board) {
  let withCards = false;
  if (board.cards.length) {
    const choice = await choiceDialog({
      title: `Board „${board.name}“ kopieren`,
      message: `Sollen die ${board.cards.length} Aufgabe(n) samt Checklisten und Notizen mitkopiert werden ` +
        'oder nur die Struktur aus Spalten und Zeilen?',
      type: 'copy',
      choices: [
        { value: 'structure', label: 'Nur Struktur', style: 'ghost' },
        { value: 'all', label: 'Mit Aufgaben', style: 'primary' },
      ],
    });
    if (!choice) return;
    withCards = choice === 'all';
  }

  const colMap = {};
  const rowMap = {};
  const copyCard = (c) => ({
    ...c,
    id: uid(),
    colId: colMap[c.colId],
    rowId: rowMap[c.rowId],
    checklist: (c.checklist || []).map((i) => ({ ...i, id: uid() })),
  });
  const copy = {
    id: uid(),
    name: board.name + ' (Kopie)',
    theme: board.theme,
    workspaceId: board.workspaceId,
    columns: board.columns.map((c) => { colMap[c.id] = uid(); return { ...c, id: colMap[c.id] }; }),
    rows: board.rows.map((r) => { rowMap[r.id] = uid(); return { ...r, id: rowMap[r.id] }; }),
    cards: withCards ? board.cards.map(copyCard) : [],
    archive: withCards ? archiveOf(board).map(copyCard) : [],
  };
  state.boards.splice(state.boards.indexOf(board) + 1, 0, copy);
  state.activeBoardId = copy.id;
  commit();
}

async function deleteBoard(board) {
  const ok = await confirmDialog({
    title: `Board „${board.name}“ löschen?`,
    message: `Das Board und ${board.cards.length} Aufgabe(n) werden entfernt.`,
    confirmText: 'Board löschen',
  });
  if (!ok) return;
  withUndo(`Board „${board.name}“ gelöscht`, () => {
    const ws = workspaceOf(board);
    const idx = liveBoardsOf(ws).indexOf(board);
    state.boards.splice(state.boards.indexOf(board), 1);
    if (!liveBoardsOf(ws).length) state.boards.push({ ...defaultBoard(), workspaceId: ws.id });
    if (state.activeBoardId === board.id) {
      state.activeBoardId = liveBoardsOf(ws)[Math.max(0, idx - 1)].id;
    }
  });
}

/* ---------- Inline-Bearbeitung ---------- */

function inlineEdit(node, value, onSave) {
  const input = el('input', { class: 'inline-input', type: 'text', value });
  let done = false;
  const finish = (doSave) => {
    if (done) return;
    done = true;
    const v = input.value.trim();
    if (doSave && v && v !== value) onSave(v);
    commit();
  };
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') finish(true);
    if (e.key === 'Escape') finish(false);
    e.stopPropagation();
  });
  input.addEventListener('blur', () => finish(true));
  input.addEventListener('click', (e) => e.stopPropagation());
  input.addEventListener('dblclick', (e) => e.stopPropagation());
  node.replaceWith(input);
  input.focus();
  input.select();
}

/* ---------- Rendern ---------- */

function render() {
  normalizeState();
  renderWorkspaceSwitcher();
  renderSidebar();
  renderBoard();
  renderArchive();
  renderBoardArchive();
}

function renderSidebar() {
  const list = $('#board-list');
  list.replaceChildren();
  for (const board of liveBoardsOf(activeWorkspace())) {
    const name = el('span', { class: 'board-name', title: board.name }, board.name);
    const rename = () => inlineEdit(name, board.name, (v) => { board.name = v; });
    name.addEventListener('dblclick', (e) => { e.stopPropagation(); rename(); });
    list.append(el('li', {
      class: 'board-item' + (board.id === state.activeBoardId ? ' active' : ''),
      draggable: 'true',
      dataset: { boardId: board.id },
      title: 'Ziehen, um die Reihenfolge zu ändern',
      onclick: () => { state.activeBoardId = board.id; commit(); },
      ondragstart: (e) => {
        if (e.target.closest('input')) { e.preventDefault(); return; } // Umbenennen läuft
        dragBoardId = board.id;
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', board.name);
        e.currentTarget.classList.add('board-dragging');
      },
      ondragend: (e) => {
        dragBoardId = null;
        e.currentTarget.classList.remove('board-dragging');
        clearBoardDropMarks();
      },
    },
      boardTile(board),
      name,
      el('div', { class: 'board-actions' },
        iconBtn('more', 'Aktionen für dieses Board', (e) => {
          e.stopPropagation();
          openPopupMenu(e.currentTarget, [
            { icon: 'edit', label: 'Umbenennen', action: rename },
            { icon: 'copy', label: 'Kopieren …', action: () => copyBoard(board) },
            { icon: 'move', label: 'In anderen Bereich …', action: () => moveBoardToWorkspace(board) },
            { icon: 'archive', label: 'Archivieren', action: () => archiveBoard(board) },
            { icon: 'trash', label: 'Löschen …', action: () => deleteBoard(board), danger: true },
          ]);
        }),
      ),
    ));
  }
  const archived = archivedBoardsOf(activeWorkspace()).length;
  const link = $('#board-archive-link');
  link.hidden = !archived;
  link.replaceChildren(icon('archive'), `Archivierte Boards (${archived})`);
}

/* ---------- Kleines Aufklappmenü (z. B. Aktionen eines Boards) ---------- */

/**
 * anchor: ein Element (Menü darunter) oder ein Punkt { x, y } (z. B. Mausposition beim Rechtsklick).
 * items: { icon, label, action, danger?, disabled? } oder '-' für eine Trennlinie.
 */
function openPopupMenu(anchor, items) {
  const menu = $('#popup-menu');
  menu.replaceChildren(...items.map((item) => (item === '-'
    ? el('div', { class: 'ws-menu-sep', role: 'separator' })
    : el('button', {
      type: 'button',
      role: 'menuitem',
      class: 'ws-menu-item' + (item.danger ? ' is-danger' : ''),
      disabled: !!item.disabled,
      onclick: (e) => {
        e.stopPropagation();
        closePopupMenu();
        item.action();
      },
    }, icon(item.icon), el('span', { class: 'ws-name' }, item.label)))));
  menu.hidden = false;
  const r = anchor instanceof Element
    ? anchor.getBoundingClientRect()
    : { left: anchor.x, right: anchor.x, top: anchor.y, bottom: anchor.y };
  const width = menu.offsetWidth;
  const height = menu.offsetHeight;
  menu.style.left = `${Math.max(8, Math.min(r.left, innerWidth - width - 8))}px`;
  menu.style.top = `${r.bottom + 4 + height > innerHeight - 8 ? r.top - height - 4 : r.bottom + 4}px`;
  menu.querySelector('button:not(:disabled)')?.focus();
}

function closePopupMenu() {
  $('#popup-menu').hidden = true;
}

/* ---------- Boards archivieren ---------- */

const boardArchiveDialog = $('#board-archive-dialog');

function archiveBoard(board) {
  withUndo(`Board „${board.name}“ archiviert`, () => {
    board.archived = true;
    board.archivedAt = Date.now();
  });
}

function restoreBoard(board) {
  delete board.archived;
  delete board.archivedAt;
  state.activeWorkspaceId = board.workspaceId;
  state.activeBoardId = board.id;
  commit();
  toast(`Board „${board.name}“ wiederhergestellt`, { type: 'success' });
}

async function deleteArchivedBoard(board) {
  const ok = await confirmDialog({
    title: `Board „${board.name}“ endgültig löschen?`,
    message: `Das Board und ${board.cards.length + archiveOf(board).length} Aufgabe(n) werden entfernt.`,
    confirmText: 'Endgültig löschen',
  });
  if (!ok) return;
  withUndo(`Board „${board.name}“ gelöscht`, () => {
    state.boards.splice(state.boards.indexOf(board), 1);
  });
}

function renderBoardArchive() {
  if (!boardArchiveDialog.open) return;
  const ws = activeWorkspace();
  const boards = archivedBoardsOf(ws);
  $('#board-archive-ws').textContent = `im Bereich „${ws.name}“`;
  const list = $('#board-archive-list');
  if (!boards.length) {
    list.replaceChildren(el('li', { class: 'empty' }, 'Keine archivierten Boards in diesem Bereich.'));
    return;
  }
  list.replaceChildren(...boards.map((board) => {
    const tasks = board.cards.length;
    const meta = [
      `${tasks} offene Aufgabe${tasks === 1 ? '' : 'n'}`,
      board.archivedAt ? `archiviert am ${formatDay(board.archivedAt)}` : null,
    ].filter(Boolean).join(' · ');
    return el('li', {},
      boardTile(board),
      el('div', { class: 'archive-info' },
        el('span', { class: 'archive-title' }, board.name),
        el('span', { class: 'muted archive-meta' }, meta)),
      el('button', { type: 'button', class: 'ghost small', onclick: () => restoreBoard(board) }, 'Wiederherstellen'),
      iconBtn('trash', 'Endgültig löschen', () => deleteArchivedBoard(board), 'danger-hover'),
    );
  }));
}

/* ---------- Bereiche: Umschalter, Verwaltung, Board verschieben ---------- */

const wsDialog = $('#ws-dialog');

function wsDot(ws) {
  const t = workspaceTheme(ws);
  return el('span', { class: 'ws-dot', style: `--c1:${t.c1};--c2:${t.c2}`, 'aria-hidden': 'true' });
}

function renderWorkspaceSwitcher() {
  const ws = activeWorkspace();
  $('#ws-switcher').replaceChildren(
    wsDot(ws),
    el('span', { class: 'ws-name' }, ws.name),
    el('span', { class: 'ws-count', title: 'Boards in diesem Bereich' }, String(liveBoardsOf(ws).length)),
    icon('chevron'),
  );
  if (!$('#ws-menu').hidden) renderWorkspaceMenu();
  if (wsDialog.open) renderWorkspaceList();
}

function switchWorkspace(ws) {
  state.activeWorkspaceId = ws.id;
  state.activeBoardId = ws.lastBoardId || null;
  commit();
}

function renderWorkspaceMenu() {
  const active = activeWorkspace();
  $('#ws-menu').replaceChildren(
    el('div', { class: 'ws-menu-label' }, 'Bereiche'),
    ...state.workspaces.map((ws) => el('button', {
      type: 'button',
      role: 'menuitemradio',
      'aria-checked': String(ws === active),
      class: 'ws-menu-item' + (ws === active ? ' active' : ''),
      onclick: () => {
        closeWorkspaceMenu();
        if (ws !== active) switchWorkspace(ws);
      },
    }, wsDot(ws), el('span', { class: 'ws-name' }, ws.name), el('span', { class: 'ws-count' }, String(liveBoardsOf(ws).length)))),
    el('div', { class: 'ws-menu-sep', role: 'separator' }),
    el('button', { type: 'button', role: 'menuitem', class: 'ws-menu-item', onclick: () => { closeWorkspaceMenu(); createWorkspace(); } },
      icon('plus'), el('span', { class: 'ws-name' }, 'Neuer Bereich …')),
    el('button', { type: 'button', role: 'menuitem', class: 'ws-menu-item', onclick: () => { closeWorkspaceMenu(); openWorkspaceDialog(); } },
      icon('edit'), el('span', { class: 'ws-name' }, 'Bereiche verwalten …')),
  );
}

function openWorkspaceMenu() {
  renderWorkspaceMenu();
  $('#ws-menu').hidden = false;
  $('#ws-switcher').setAttribute('aria-expanded', 'true');
  $('#ws-menu .ws-menu-item.active')?.focus();
}

function closeWorkspaceMenu() {
  $('#ws-menu').hidden = true;
  $('#ws-switcher').setAttribute('aria-expanded', 'false');
}

/** Farbe für einen neuen Bereich: die erste noch nicht vergebene */
function nextWorkspaceColor() {
  const used = new Set(state.workspaces.map((w) => w.color));
  return (BOARD_THEMES.find((t) => t.c1 && !used.has(t.id)) || BOARD_THEMES[0]).id;
}

async function createWorkspace() {
  const name = (await promptDialog({
    title: 'Neuer Bereich',
    message: 'Zum Beispiel Arbeit, Privat oder Verein. Der Bereich bekommt gleich ein erstes Board.',
    placeholder: 'Name des Bereichs',
    confirmText: 'Anlegen',
  }))?.trim();
  if (!name) return;
  const ws = defaultWorkspace(name, nextWorkspaceColor());
  const board = { ...defaultBoard('Erstes Board', nextTheme()), workspaceId: ws.id };
  state.workspaces.push(ws);
  state.boards.push(board);
  state.activeWorkspaceId = ws.id;
  state.activeBoardId = board.id;
  commit();
}

function openWorkspaceDialog() {
  renderWorkspaceList();
  if (!wsDialog.open) wsDialog.showModal();
}

function renderWorkspaceList() {
  const last = state.workspaces.length - 1;
  $('#ws-list').replaceChildren(...state.workspaces.map((ws, i) => {
    const name = el('input', { type: 'text', class: 'field ws-name-input', value: ws.name, 'aria-label': 'Name des Bereichs' });
    name.addEventListener('change', () => {
      const v = name.value.trim();
      if (v) { ws.name = v; commit(); } else name.value = ws.name;
    });
    name.addEventListener('keydown', (e) => { if (e.key === 'Enter') name.blur(); });

    const colors = el('div', { class: 'ws-colors', role: 'radiogroup', 'aria-label': `Farbe für ${ws.name}` },
      ...BOARD_THEMES.filter((t) => t.c1).map((t) => el('button', {
        type: 'button',
        role: 'radio',
        class: 'swatch' + (ws.color === t.id ? ' active' : ''),
        style: `--swatch:${t.c2}`,
        title: t.label,
        'aria-label': t.label,
        'aria-checked': String(ws.color === t.id),
        onclick: () => { ws.color = t.id; commit(); },
      })));

    const up = iconBtn('up', 'Nach oben', () => { moveInArray(state.workspaces, i, -1); commit(); });
    const down = iconBtn('down', 'Nach unten', () => { moveInArray(state.workspaces, i, 1); commit(); });
    const del = iconBtn('trash', 'Bereich löschen', () => deleteWorkspace(ws), 'danger-hover');
    up.disabled = i === 0;
    down.disabled = i === last;
    del.disabled = last === 0;
    const count = liveBoardsOf(ws).length;
    const archivedCount = archivedBoardsOf(ws).length;

    return el('li', { class: ws === activeWorkspace() ? 'active' : '' },
      wsDot(ws),
      name,
      el('span', { class: 'muted ws-list-count' }, `${count} Board${count === 1 ? '' : 's'}` +
        (archivedCount ? ` · ${archivedCount} archiviert` : '')),
      colors,
      el('div', { class: 'ws-list-actions' },
        up, down,
        iconBtn('download', 'Bereich exportieren (verschlüsselte Datei)', () => exportWorkspace(ws)),
        del),
    );
  }));
}

async function deleteWorkspace(ws) {
  if (state.workspaces.length < 2) return;
  const boards = boardsOf(ws);
  const target = el('select', { class: 'field', 'aria-label': 'Ziel-Bereich' },
    ...state.workspaces.filter((w) => w !== ws).map((w) => el('option', { value: w.id }, w.name)));
  const choice = await choiceDialog({
    title: `Bereich „${ws.name}“ löschen?`,
    message: `Der Bereich enthält ${boards.length} Board(s). Sollen sie in einen anderen Bereich verschoben ` +
      'oder samt allen Aufgaben mitgelöscht werden?',
    type: 'danger',
    extra: el('label', { class: 'ws-target' }, 'Verschieben nach', target),
    choices: [
      { value: 'delete', label: 'Mit Boards löschen', style: 'danger-solid' },
      { value: 'move', label: 'Boards verschieben', style: 'primary' },
    ],
  });
  if (!choice) return;
  withUndo(`Bereich „${ws.name}“ gelöscht`, () => {
    if (choice === 'move') boards.forEach((b) => { b.workspaceId = target.value; });
    else state.boards = state.boards.filter((b) => b.workspaceId !== ws.id);
    state.workspaces = state.workspaces.filter((w) => w !== ws);
    if (state.activeWorkspaceId === ws.id) {
      state.activeWorkspaceId = choice === 'move' ? target.value : state.workspaces[0].id;
    }
  });
}

async function moveBoardToWorkspace(board) {
  const others = state.workspaces.filter((w) => w.id !== board.workspaceId);
  if (!others.length) {
    const create = await confirmDialog({
      title: 'Noch kein weiterer Bereich',
      message: 'Lege zuerst einen weiteren Bereich an, z. B. „Privat“ oder „Verein“.',
      confirmText: 'Bereich anlegen',
      type: 'info',
    });
    if (create) createWorkspace();
    return;
  }
  const targetId = await choiceDialog({
    title: `„${board.name}“ verschieben`,
    message: 'In welchen Bereich soll das Board?',
    type: 'info',
    choices: others.map((w) => ({ value: w.id, label: w.name, style: 'ghost' })),
  });
  if (!targetId) return;
  const ws = state.workspaces.find((w) => w.id === targetId);
  board.workspaceId = ws.id;
  // Im Ziel-Bereich ans Ende
  state.boards.splice(state.boards.indexOf(board), 1);
  state.boards.push(board);
  commit();
  toast(`„${board.name}“ nach „${ws.name}“ verschoben`, {
    type: 'success',
    actionText: 'Zum Bereich',
    onAction: () => {
      state.activeWorkspaceId = ws.id;
      state.activeBoardId = board.id;
      commit();
    },
  });
}

/* ---------- Boards in der Seitenleiste verschieben ---------- */

let dragBoardId = null;

function clearBoardDropMarks() {
  $('#board-list').querySelectorAll('.drop-before, .drop-after')
    .forEach((li) => li.classList.remove('drop-before', 'drop-after'));
}

/** Ziel-Eintrag und ob davor oder dahinter eingefügt wird; null, wenn sich nichts ändert */
function boardDropTarget(e) {
  const items = [...$('#board-list').querySelectorAll('.board-item')];
  if (!items.length) return null;
  let li = e.target.closest?.('.board-item');
  // Unterhalb des letzten Eintrags: ans Ende
  if (!li) li = items[items.length - 1];
  const rect = li.getBoundingClientRect();
  const before = e.clientY < rect.top + rect.height / 2;
  // Positionen innerhalb des sichtbaren Bereichs vergleichen
  const visible = liveBoardsOf(activeWorkspace());
  const from = visible.findIndex((b) => b.id === dragBoardId);
  const to = visible.findIndex((b) => b.id === li.dataset.boardId);
  if (from === to || (before && to === from + 1) || (!before && to === from - 1)) return { li: null };
  return { li, before, to };
}

function setupBoardDragAndDrop() {
  const list = $('#board-list');
  list.addEventListener('dragover', (e) => {
    if (!dragBoardId) return;
    const t = boardDropTarget(e);
    if (!t) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    clearBoardDropMarks();
    if (t.li) t.li.classList.add(t.before ? 'drop-before' : 'drop-after');
  });
  list.addEventListener('dragleave', (e) => {
    if (dragBoardId && !list.contains(e.relatedTarget)) clearBoardDropMarks();
  });
  list.addEventListener('drop', (e) => {
    if (!dragBoardId) return;
    e.preventDefault();
    const t = boardDropTarget(e);
    clearBoardDropMarks();
    if (!t?.li) return;
    const from = state.boards.findIndex((b) => b.id === dragBoardId);
    const [moved] = state.boards.splice(from, 1);
    const target = state.boards.findIndex((b) => b.id === t.li.dataset.boardId);
    state.boards.splice(t.before ? target : target + 1, 0, moved);
    dragBoardId = null;
    commit();
  });
}

let composerCell = null; // { rowId, colId } – offenes Eingabefeld für neue Karte

function renderBoard() {
  const board = activeBoard();
  $('#board-title').replaceChildren(el('span', {}, board.name));
  document.title = `${board.name} – ProjectHub`;
  applyBoardTheme(board);

  const grid = $('#board');
  grid.replaceChildren();

  if (board.columns.length === 0 || board.rows.length === 0) {
    grid.style.gridTemplateColumns = '1fr';
    grid.append(el('div', { class: 'empty-hint' },
      'Dieses Board hat noch keine Spalten oder Zeilen. Lege oben rechts welche an.'));
    return;
  }

  grid.style.gridTemplateColumns =
    `var(--row-label-w) repeat(${board.columns.length}, var(--col-w))`;

  grid.append(el('div', { class: 'corner' }));
  board.columns.forEach((col, i) => grid.append(columnHeader(board, col, i)));
  board.rows.forEach((row, i) => {
    grid.append(rowHeader(board, row, i));
    board.columns.forEach((col) => grid.append(cell(board, row, col)));
  });

  $('#archive-btn').textContent = archiveOf(board).length ? `Archiv (${archiveOf(board).length})` : 'Archiv';
  renderFilters();
}

/** Kopfzeile in der Farbe des Boards einfärben */
function applyBoardTheme(board) {
  const t = themeOf(board);
  const toolbar = $('#toolbar');
  toolbar.classList.toggle('themed', !!t.c1);
  toolbar.style.setProperty('--c1', t.c1 || '');
  toolbar.style.setProperty('--c2', t.c2 || '');
  $('#board-badge').replaceChildren(boardTile(board));
  $('meta[name="theme-color"]').content = t.c1 || '#1f2a3c';
}

/* ---------- Einstellungen ---------- */

const settingsDialog = $('#settings-dialog');

function renderThemePicker() {
  const board = activeBoard();
  const current = themeOf(board).id;
  $('#theme-board').textContent = `für „${board.name}“`;
  $('#theme-picker').replaceChildren(...BOARD_THEMES.map((t) => el('button', {
    type: 'button',
    role: 'radio',
    class: 'theme-tile' + (t.c1 ? '' : ' neutral') + (t.id === current ? ' active' : ''),
    style: t.c1 ? `--c1:${t.c1};--c2:${t.c2}` : null,
    title: t.label,
    'aria-checked': String(t.id === current),
    onclick: () => {
      board.theme = t.id;
      commit();
      renderThemePicker();
    },
  }, el('span', { class: 'theme-check' }, icon('check')), el('span', { class: 'theme-label' }, t.label))));
}

function renderSchemePicker() {
  const pref = colorSchemePref();
  $('#scheme-picker').querySelectorAll('[data-scheme]').forEach((b) => {
    b.classList.toggle('active', b.dataset.scheme === pref);
    b.setAttribute('aria-checked', String(b.dataset.scheme === pref));
  });
}

function renderLogSettings() {
  $('#device-name').value = deviceName();
  $('#log-retention').value = String(logRetentionDays());
}

function openSettings() {
  renderLogSettings();
  renderSchemePicker();
  renderThemePicker();
  if (!settingsDialog.open) settingsDialog.showModal();
}

/** 'over' | 'at' | '' – Stand der Spalte gegenüber ihrem WIP-Limit */
function limitState(board, col) {
  if (!col.limit) return '';
  const n = board.cards.filter((c) => c.colId === col.id).length;
  if (n > col.limit) return 'over';
  if (n === col.limit) return 'at';
  return '';
}

async function editLimit(board, col) {
  const value = await promptDialog({
    title: `Limit für „${col.name}“`,
    message: 'Wie viele Aufgaben dürfen höchstens gleichzeitig in dieser Spalte sein? ' +
      'Leer lassen oder 0 für kein Limit.',
    value: col.limit ? String(col.limit) : '',
    inputType: 'number',
    placeholder: 'z. B. 3',
    confirmText: 'Speichern',
  });
  if (value === null) return;
  const n = Math.max(0, Math.floor(Number(value) || 0));
  if (n) col.limit = n;
  else delete col.limit;
  commit();
}

function columnHeader(board, col, index) {
  const name = el('span', { class: 'name', title: col.name }, col.name);
  const rename = () => inlineEdit(name, col.name, (v) => { col.name = v; });
  name.addEventListener('dblclick', rename);
  const count = board.cards.filter((c) => c.colId === col.id).length;
  const last = board.columns.length - 1;

  const left = iconBtn('left', 'Nach links', () => { moveInArray(board.columns, index, -1); commit(); });
  const right = iconBtn('right', 'Nach rechts', () => { moveInArray(board.columns, index, 1); commit(); });
  const del = iconBtn('trash', 'Spalte löschen', () => deleteColumn(board, col), 'danger-hover');
  const archive = iconBtn('archive', 'Alle Aufgaben der Spalte archivieren', () => archiveColumn(board, col));
  left.disabled = index === 0;
  right.disabled = index === last;
  del.disabled = board.columns.length === 1;
  archive.disabled = count === 0;

  const limit = limitState(board, col);
  const countBadge = el('button', {
    type: 'button',
    class: `count count-btn ${limit ? 'limit-' + limit : ''}`,
    title: col.limit
      ? `${count} von max. ${col.limit} Aufgaben${limit === 'over' ? ' – Limit überschritten!' : ''} (Klick: Limit ändern)`
      : `${count} Aufgaben (Klick: Limit festlegen)`,
    onclick: () => editLimit(board, col),
  }, col.limit ? `${count}/${col.limit}` : count);

  return el('div', { class: `col-header ${limit ? 'limit-' + limit : ''}`, dataset: { colId: col.id } },
    name,
    countBadge,
    el('div', { class: 'header-actions' },
      left, right,
      iconBtn('edit', 'Umbenennen', rename),
      iconBtn('limit', 'Limit festlegen', () => editLimit(board, col)),
      archive,
      del),
  );
}

function rowHeader(board, row, index) {
  const name = el('span', { class: 'name', title: row.name }, row.name);
  const rename = () => inlineEdit(name, row.name, (v) => { row.name = v; });
  name.addEventListener('dblclick', rename);
  const count = board.cards.filter((c) => c.rowId === row.id).length;
  const last = board.rows.length - 1;

  const up = iconBtn('up', 'Nach oben', () => { moveInArray(board.rows, index, -1); commit(); });
  const down = iconBtn('down', 'Nach unten', () => { moveInArray(board.rows, index, 1); commit(); });
  const del = iconBtn('trash', 'Zeile löschen', () => deleteRow(board, row), 'danger-hover');
  up.disabled = index === 0;
  down.disabled = index === last;
  del.disabled = board.rows.length === 1;

  const header = el('div', { class: 'row-header' + (row.collapsed ? ' collapsed' : ''), dataset: { rowId: row.id } });
  const toggle = el('button', {
    type: 'button',
    class: 'row-toggle',
    title: row.collapsed ? 'Zeile ausklappen' : 'Zeile einklappen',
    'aria-label': row.collapsed ? 'Zeile ausklappen' : 'Zeile einklappen',
    'aria-expanded': String(!row.collapsed),
    onclick: () => toggleRow(row),
  }, icon(row.collapsed ? 'right' : 'down'));
  const grip = el('span', {
    class: 'row-grip',
    draggable: 'true',
    title: 'Ziehen, um die Zeile zu verschieben',
    'aria-label': 'Zeile verschieben',
  }, icon('grip'));
  grip.addEventListener('dragstart', (e) => {
    dragRowId = row.id;
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', row.name);
    e.dataTransfer.setDragImage(header, 12, 12);
    // Ganze Zeile (Kopf + Zellen) abblenden, solange sie gezogen wird
    requestAnimationFrame(() => document.querySelectorAll(`[data-row-id="${row.id}"]`)
      .forEach((n) => n.classList.add('row-dragging')));
  });
  grip.addEventListener('dragend', () => {
    dragRowId = null;
    document.querySelectorAll('.row-dragging').forEach((n) => n.classList.remove('row-dragging'));
    clearRowDropMarks();
  });

  header.append(
    el('div', { class: 'top' }, grip, toggle, name, el('span', { class: 'count' }, count)),
    el('div', { class: 'header-actions' }, up, down, iconBtn('edit', 'Umbenennen', rename), del),
  );
  return header;
}

function toggleRow(row) {
  if (row.collapsed) delete row.collapsed;
  else row.collapsed = true;
  commit();
}

/* ---------- Zeilen per Drag & Drop ---------- */

let dragRowId = null;

function clearRowDropMarks() {
  $('#board .row-drop-line')?.remove();
}

/** Einfügemarke über die volle Breite des Boards, mittig im Abstand zwischen zwei Zeilen. */
function showRowDropLine(t) {
  const board = activeBoard();
  const from = board.rows.findIndex((r) => r.id === dragRowId);
  const to = board.rows.findIndex((r) => r.id === t.rowId);
  // Kein Hinweis, wenn sich die Reihenfolge gar nicht ändern würde
  if (from === to || (t.before && to === from + 1) || (!t.before && to === from - 1)) {
    clearRowDropMarks();
    return;
  }
  const grid = $('#board');
  let line = grid.querySelector('.row-drop-line');
  if (!line) {
    const row = board.rows[from];
    line = el('div', { class: 'row-drop-line', 'aria-hidden': 'true' },
      el('span', { class: 'row-drop-label' }, `„${row.name}“ hier einfügen`));
    grid.append(line);
  }
  const gap = parseFloat(getComputedStyle(grid).rowGap) || 10;
  const y = t.before
    ? t.header.offsetTop - gap / 2
    : t.header.offsetTop + t.header.offsetHeight + gap / 2;
  line.style.top = `${y}px`;
}

/** Ziel-Zeile und ob davor oder danach eingefügt wird – ermittelt über alle Elemente der Zeile. */
function rowDropTarget(e) {
  const target = e.target.closest('[data-row-id]');
  if (!target) return null;
  const header = document.querySelector(`.row-header[data-row-id="${target.dataset.rowId}"]`);
  if (!header) return null;
  const box = header.getBoundingClientRect();
  return { rowId: target.dataset.rowId, header, before: e.clientY < box.top + box.height / 2 };
}

function setupRowDragAndDrop() {
  const grid = $('#board');
  grid.addEventListener('dragover', (e) => {
    if (!dragRowId) return;
    const t = rowDropTarget(e);
    if (!t) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    showRowDropLine(t);
  });
  grid.addEventListener('dragleave', (e) => {
    if (dragRowId && !grid.contains(e.relatedTarget)) clearRowDropMarks();
  });
  grid.addEventListener('drop', (e) => {
    if (!dragRowId) return;
    const t = rowDropTarget(e);
    e.preventDefault();
    const moving = dragRowId;
    dragRowId = null;
    clearRowDropMarks();
    if (!t || t.rowId === moving) return;
    const board = activeBoard();
    const row = board.rows.find((r) => r.id === moving);
    board.rows = board.rows.filter((r) => r.id !== moving);
    const idx = board.rows.findIndex((r) => r.id === t.rowId);
    board.rows.splice(t.before ? idx : idx + 1, 0, row);
    commit();
  });
}

function cell(board, row, col) {
  const list = el('div', { class: 'cards' });
  const all = cardsIn(board, row.id, col.id);
  const visible = all.filter(matchesFilter);
  const limit = limitState(board, col);
  const node = el('div', {
    class: `cell ${limit === 'over' ? 'limit-over' : ''} ${row.collapsed ? 'collapsed' : ''}`,
    dataset: { rowId: row.id, colId: col.id },
  }, list);

  // Eingeklappte Zeile: nur Anzahl zeigen; Aufgaben können trotzdem hineingezogen werden
  if (row.collapsed) {
    if (visible.length) {
      node.append(el('button', {
        type: 'button',
        class: 'collapsed-summary',
        title: 'Zeile ausklappen',
        onclick: () => toggleRow(row),
      },
        el('span', { class: 'collapsed-dots' }, ...visible.slice(0, 8).map((c) => {
          const color = colorById(c.color);
          return el('span', { class: 'dot', style: color ? `--dot:${color.hex}` : null });
        })),
        `${visible.length} ${visible.length === 1 ? 'Aufgabe' : 'Aufgaben'}`));
    }
    setupDropZone(node, list, board, row, col);
    return node;
  }

  for (const card of visible) list.append(cardElement(card));
  if (visible.length < all.length) {
    list.append(el('div', { class: 'hidden-hint' }, `${all.length - visible.length} ausgeblendet`));
  }

  if (composerCell && composerCell.rowId === row.id && composerCell.colId === col.id) {
    node.append(composer(board, row, col));
  } else {
    node.append(el('button', {
      type: 'button',
      class: 'add-card',
      onclick: () => { composerCell = { rowId: row.id, colId: col.id }; renderBoard(); },
    }, '+ Aufgabe hinzufügen'));
  }

  setupDropZone(node, list, board, row, col);
  return node;
}

function composer(board, row, col) {
  const input = el('textarea', { rows: 2, placeholder: 'Titel der Aufgabe … (Enter)' });
  const close = () => { composerCell = null; renderBoard(); };
  const add = () => {
    const title = input.value.trim();
    if (!title) return close();
    board.cards.push({ id: uid(), title, rowId: row.id, colId: col.id, notes: '', checklist: [] });
    commit(); // Composer bleibt offen für die nächste Aufgabe
  };
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); add(); }
    if (e.key === 'Escape') close();
  });
  input.addEventListener('blur', () => {
    // Schließen, wenn außerhalb geklickt wird und nichts eingegeben ist
    setTimeout(() => {
      if (composerCell && !input.value.trim() && document.activeElement !== input &&
          !wrap.contains(document.activeElement)) close();
    }, 150);
  });
  const wrap = el('div', { class: 'composer' },
    input,
    el('div', { class: 'composer-actions' },
      el('button', { type: 'button', class: 'primary small', onclick: add }, 'Hinzufügen'),
      iconBtn('x', 'Abbrechen', close),
    ),
  );
  requestAnimationFrame(() => input.focus());
  return wrap;
}

function cardElement(card) {
  const checklist = card.checklist || [];
  const done = checklist.filter((i) => i.done).length;
  const badges = el('div', { class: 'badges' });

  if (checklist.length) {
    badges.append(el('span', {
      class: 'badge' + (done === checklist.length ? ' complete' : ''),
      title: 'Checkliste',
    }, icon('check'), `${done}/${checklist.length}`));
  }
  if (card.notes && card.notes.trim()) {
    badges.append(el('span', { class: 'badge', title: 'Hat Notizen' }, icon('note')));
  }

  const color = colorById(card.color);
  const node = el('div', {
    class: 'card' + (color ? ' has-color' : ''),
    style: color ? `--card-color:${color.hex}` : null,
    title: color ? `Farbe: ${color.label}` : null,
    draggable: 'true',
    dataset: { id: card.id },
    onclick: () => openCard(card.id),
  },
    el('div', { class: 'title' }, card.title),
    badges,
    checklist.length
      ? el('div', { class: 'mini-progress' },
          el('div', { style: `width:${Math.round((done / checklist.length) * 100)}%` }))
      : null,
  );

  node.addEventListener('dragstart', (e) => {
    dragCardId = card.id;
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', card.id);
    requestAnimationFrame(() => node.classList.add('dragging'));
  });
  node.addEventListener('dragend', () => {
    dragCardId = null;
    node.classList.remove('dragging');
    clearDropIndicators();
  });
  return node;
}

/* ---------- Spalten & Zeilen ---------- */

/** Neue Spalte an Position `at` (Standard: ganz rechts), danach gleich den Namen eingeben */
function addColumn(at = activeBoard().columns.length) {
  const board = activeBoard();
  const col = { id: uid(), name: 'Neue Spalte' };
  board.columns.splice(at, 0, col);
  commit();
  const name = document.querySelector(`.col-header[data-col-id="${col.id}"] .name`);
  if (name) {
    name.scrollIntoView({ inline: 'nearest', block: 'nearest' });
    inlineEdit(name, col.name, (v) => { col.name = v; });
  }
}

/** Neue Zeile an Position `at` (Standard: ganz unten), danach gleich den Namen eingeben */
function addRow(at = activeBoard().rows.length) {
  const board = activeBoard();
  const row = { id: uid(), name: 'Neue Zeile' };
  board.rows.splice(at, 0, row);
  commit();
  const name = document.querySelector(`.row-header[data-row-id="${row.id}"] .name`);
  if (name) {
    name.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    inlineEdit(name, row.name, (v) => { row.name = v; });
  }
}

/* ---------- Rechtsklick im Board: Spalten, Zeilen und Aufgaben einfügen ---------- */

function boardContextMenu(e) {
  // In Eingabefeldern bleibt das normale Menü (Kopieren, Einfügen …)
  if (e.target.closest('input, textarea, [contenteditable="true"]')) return;
  e.preventDefault();
  const board = activeBoard();
  const colIndex = (id) => board.columns.findIndex((c) => c.id === id);
  const rowIndex = (id) => board.rows.findIndex((r) => r.id === id);
  const renameIn = (header) => header.querySelector('.name')?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
  const columnItems = (i) => [
    { icon: 'left', label: 'Spalte links einfügen', action: () => addColumn(i) },
    { icon: 'right', label: 'Spalte rechts einfügen', action: () => addColumn(i + 1) },
  ];
  const rowItems = (i) => [
    { icon: 'up', label: 'Zeile darüber einfügen', action: () => addRow(i) },
    { icon: 'down', label: 'Zeile darunter einfügen', action: () => addRow(i + 1) },
  ];

  let items;
  const colHeader = e.target.closest('.col-header');
  const rowHead = e.target.closest('.row-header');
  const cellNode = e.target.closest('.cell');
  const cardNode = e.target.closest('.card');
  if (colHeader) {
    const col = board.columns[colIndex(colHeader.dataset.colId)];
    items = [...columnItems(colIndex(col.id)), '-',
      { icon: 'edit', label: 'Umbenennen', action: () => renameIn(colHeader) },
      { icon: 'trash', label: 'Spalte löschen …', action: () => deleteColumn(board, col), danger: true,
        disabled: board.columns.length === 1 }];
  } else if (rowHead) {
    const row = board.rows[rowIndex(rowHead.dataset.rowId)];
    items = [...rowItems(rowIndex(row.id)), '-',
      { icon: 'edit', label: 'Umbenennen', action: () => renameIn(rowHead) },
      { icon: 'trash', label: 'Zeile löschen …', action: () => deleteRow(board, row), danger: true,
        disabled: board.rows.length === 1 }];
  } else if (cellNode) {
    const { rowId, colId } = cellNode.dataset;
    items = [
      ...(cardNode ? [{ icon: 'edit', label: 'Aufgabe öffnen', action: () => openCard(cardNode.dataset.id) }] : []),
      { icon: 'plus', label: 'Neue Aufgabe hier', action: () => { composerCell = { rowId, colId }; renderBoard(); } },
      '-', ...columnItems(colIndex(colId)), ...rowItems(rowIndex(rowId)),
    ];
  } else {
    items = [
      { icon: 'plus', label: 'Neue Spalte', action: () => addColumn() },
      { icon: 'plus', label: 'Neue Zeile', action: () => addRow() },
    ];
  }

  // Per Tastatur (Kontextmenü-Taste) gibt es keine Mausposition: am Element öffnen
  const point = e.clientX || e.clientY ? { x: e.clientX, y: e.clientY } : e.target;
  openPopupMenu(point, items);
}

async function deleteColumn(board, col) {
  const n = board.cards.filter((c) => c.colId === col.id).length;
  const ok = await confirmDialog({
    title: `Spalte „${col.name}“ löschen?`,
    message: n ? `${n} Aufgabe(n) in dieser Spalte werden ebenfalls gelöscht.` : 'Die Spalte ist leer.',
    confirmText: 'Spalte löschen',
  });
  if (!ok) return;
  withUndo(`Spalte „${col.name}“ gelöscht`, () => {
    board.columns = board.columns.filter((c) => c.id !== col.id);
    board.cards = board.cards.filter((c) => c.colId !== col.id);
  });
}

async function deleteRow(board, row) {
  const n = board.cards.filter((c) => c.rowId === row.id).length;
  const ok = await confirmDialog({
    title: `Zeile „${row.name}“ löschen?`,
    message: n ? `${n} Aufgabe(n) in dieser Zeile werden ebenfalls gelöscht.` : 'Die Zeile ist leer.',
    confirmText: 'Zeile löschen',
  });
  if (!ok) return;
  withUndo(`Zeile „${row.name}“ gelöscht`, () => {
    board.rows = board.rows.filter((r) => r.id !== row.id);
    board.cards = board.cards.filter((c) => c.rowId !== row.id);
  });
}

/* ---------- Drag & Drop ---------- */

let dragCardId = null;

function clearDropIndicators() {
  document.querySelectorAll('.drop-indicator').forEach((n) => n.remove());
  document.querySelectorAll('.cell.drag-over').forEach((n) => n.classList.remove('drag-over'));
}

function cardAfterPointer(list, y) {
  const cards = [...list.querySelectorAll('.card:not(.dragging)')];
  return cards.find((c) => {
    const box = c.getBoundingClientRect();
    return y < box.top + box.height / 2;
  }) || null;
}

function setupDropZone(node, list, board, row, col) {
  node.addEventListener('dragover', (e) => {
    if (!dragCardId) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (!node.classList.contains('drag-over')) {
      clearDropIndicators();
      node.classList.add('drag-over');
    }
    const after = cardAfterPointer(list, e.clientY);
    let indicator = list.querySelector('.drop-indicator');
    if (!indicator) indicator = el('div', { class: 'drop-indicator' });
    if (after) {
      if (indicator.nextSibling !== after) list.insertBefore(indicator, after);
    } else if (list.lastChild !== indicator) {
      list.append(indicator);
    }
  });
  node.addEventListener('dragleave', (e) => {
    if (!node.contains(e.relatedTarget)) {
      node.classList.remove('drag-over');
      list.querySelector('.drop-indicator')?.remove();
    }
  });
  node.addEventListener('drop', (e) => {
    if (!dragCardId) return;
    e.preventDefault();
    const after = cardAfterPointer(list, e.clientY);
    moveCard(board, dragCardId, row.id, col.id, after ? after.dataset.id : null);
    dragCardId = null;
    clearDropIndicators();
    commit();
  });
}

function moveCard(board, cardId, rowId, colId, beforeId) {
  const card = board.cards.find((c) => c.id === cardId);
  if (!card || cardId === beforeId) return;
  board.cards = board.cards.filter((c) => c.id !== cardId);
  card.rowId = rowId;
  card.colId = colId;
  const idx = beforeId ? board.cards.findIndex((c) => c.id === beforeId) : -1;
  if (idx < 0) board.cards.push(card);
  else board.cards.splice(idx, 0, card);
}

/* ---------- Aufgaben-Dialog ---------- */

const dialog = $('#card-dialog');
let openCardId = null;

function currentCard() {
  return activeBoard().cards.find((c) => c.id === openCardId);
}

function autosizeTitle() {
  const t = $('#card-title');
  t.style.height = 'auto';
  t.style.height = t.scrollHeight + 'px';
}

function openCard(cardId) {
  openCardId = cardId;
  const card = currentCard();
  if (!card) return;
  card.checklist ||= [];
  const board = activeBoard();

  $('#card-title').value = card.title;
  $('#card-notes').innerHTML = sanitizeNotes(card.notesHtml ?? textToHtml(card.notes || ''));
  updateToolbarState();
  $('#checklist-new').value = '';

  const fill = (select, items, selected) => {
    select.replaceChildren(...items.map((it) =>
      el('option', { value: it.id, selected: it.id === selected }, it.name)));
  };
  fill($('#card-col'), board.columns, card.colId);
  fill($('#card-row'), board.rows, card.rowId);
  $('#card-row').parentElement.hidden = board.rows.length < 2;

  renderColorPicker();
  renderChecklist();
  if (!dialog.open) dialog.showModal();
  autosizeTitle();
}

function renderColorPicker() {
  const card = currentCard();
  if (!card) return;
  const options = [{ id: null, label: 'Keine Farbe', hex: 'transparent' }, ...CARD_COLORS];
  $('#card-colors').replaceChildren(...options.map((c) => {
    const selected = (card.color || null) === c.id;
    return el('button', {
      type: 'button',
      class: 'swatch' + (c.id ? '' : ' none') + (selected ? ' active' : ''),
      style: `--swatch:${c.hex}`,
      title: c.label,
      'aria-label': c.label,
      'aria-pressed': String(selected),
      onclick: () => {
        if (c.id) card.color = c.id;
        else delete card.color;
        save();
        renderColorPicker();
      },
    });
  }));
}

function closeCard() {
  if (dialog.open) dialog.close();
}

dialog.addEventListener('close', () => {
  const card = currentCard();
  if (card && !card.title.trim()) card.title = 'Ohne Titel';
  openCardId = null;
  commit();
});

function renderChecklist() {
  const card = currentCard();
  if (!card) return;
  const items = card.checklist;
  const done = items.filter((i) => i.done).length;
  const pct = items.length ? Math.round((done / items.length) * 100) : 0;

  $('#checklist-count').textContent = items.length ? `${done}/${items.length} · ${pct} %` : '';
  const bar = $('#checklist-bar');
  bar.style.width = pct + '%';
  bar.classList.toggle('complete', items.length > 0 && done === items.length);
  bar.parentElement.hidden = items.length === 0;

  const list = $('#checklist');
  list.replaceChildren(...items.map((item, index) => {
    const checkbox = el('input', { type: 'checkbox', checked: item.done, 'aria-label': 'Erledigt' });
    checkbox.addEventListener('change', () => {
      item.done = checkbox.checked;
      save();
      renderChecklist();
    });

    const text = el('input', { type: 'text', value: item.text });
    text.addEventListener('input', () => { item.text = text.value; save(); });
    text.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); $('#checklist-new').focus(); }
      if (e.key === 'Backspace' && text.value === '') {
        e.preventDefault();
        items.splice(index, 1);
        save();
        renderChecklist();
        const inputs = list.querySelectorAll('input[type=text]');
        (inputs[index - 1] || $('#checklist-new')).focus();
      }
    });
    text.addEventListener('blur', () => {
      if (!item.text.trim() && items.includes(item)) {
        items.splice(items.indexOf(item), 1);
        save();
        renderChecklist();
      }
    });

    return el('li', { class: item.done ? 'done' : '' },
      checkbox,
      text,
      iconBtn('x', 'Punkt entfernen', () => {
        items.splice(items.indexOf(item), 1);
        save();
        renderChecklist();
      }, 'danger-hover'),
    );
  }));
}

function addChecklistItem() {
  const card = currentCard();
  const input = $('#checklist-new');
  const text = input.value.trim();
  if (!card || !text) return;
  card.checklist.push({ id: uid(), text, done: false });
  input.value = '';
  save();
  renderChecklist();
  input.focus();
}

$('#card-title').addEventListener('input', (e) => {
  const card = currentCard();
  if (!card) return;
  card.title = e.target.value.replace(/\n/g, ' ');
  save();
  autosizeTitle();
});
$('#card-title').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); }
});
/* ---------- Notizen mit einfacher Formatierung ---------- */

const NOTE_TAGS = new Set(['B', 'STRONG', 'I', 'EM', 'U', 'UL', 'OL', 'LI', 'BR', 'DIV', 'P']);
const NOTE_DROP = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'TEMPLATE', 'HEAD', 'META', 'LINK', 'TITLE']);

function textToHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML.replace(/\n/g, '<br>');
}

/** Lässt nur einfache Formatierungen ohne Attribute zu – alles andere wird entfernt bzw. ausgepackt. */
function sanitizeNotes(html) {
  const tpl = document.createElement('template');
  tpl.innerHTML = html;
  const clean = (node) => {
    for (const child of [...node.childNodes]) {
      if (child.nodeType === Node.TEXT_NODE) continue;
      if (child.nodeType !== Node.ELEMENT_NODE || NOTE_DROP.has(child.tagName)) {
        child.remove();
        continue;
      }
      clean(child);
      if (NOTE_TAGS.has(child.tagName)) {
        for (const attr of [...child.attributes]) child.removeAttribute(attr.name);
      } else {
        child.replaceWith(...child.childNodes);
      }
    }
  };
  clean(tpl.content);
  return tpl.innerHTML;
}

const notesEditor = $('#card-notes');
document.execCommand('styleWithCSS', false, false);

function saveNotes() {
  const card = currentCard();
  if (!card) return;
  // Leeren Editor wirklich leeren, damit der Platzhalter wieder erscheint
  if (!notesEditor.innerText.trim() && !notesEditor.querySelector('li')) notesEditor.innerHTML = '';
  card.notesHtml = sanitizeNotes(notesEditor.innerHTML);
  card.notes = notesEditor.innerText.trim(); // reiner Text für Suche und Notiz-Symbol
  save();
}

function updateToolbarState() {
  const inEditor = notesEditor.contains(document.getSelection()?.anchorNode);
  for (const btn of document.querySelectorAll('.notes-toolbar [data-cmd]')) {
    let active = false;
    try { active = inEditor && document.queryCommandState(btn.dataset.cmd); } catch { /* ignorieren */ }
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', String(active));
  }
}

notesEditor.addEventListener('input', () => { saveNotes(); updateToolbarState(); });
notesEditor.addEventListener('paste', (e) => {
  e.preventDefault();
  const html = e.clipboardData.getData('text/html');
  const content = html ? sanitizeNotes(html) : textToHtml(e.clipboardData.getData('text/plain'));
  document.execCommand('insertHTML', false, content);
});
notesEditor.addEventListener('drop', (e) => e.preventDefault());
document.addEventListener('selectionchange', () => { if (dialog.open) updateToolbarState(); });

for (const btn of document.querySelectorAll('.notes-toolbar [data-cmd]')) {
  btn.addEventListener('mousedown', (e) => e.preventDefault()); // Auswahl im Editor behalten
  btn.addEventListener('click', () => {
    notesEditor.focus();
    document.execCommand(btn.dataset.cmd, false, null);
    saveNotes();
    updateToolbarState();
  });
}
$('#card-col').addEventListener('change', (e) => {
  const card = currentCard();
  if (!card) return;
  moveCard(activeBoard(), card.id, card.rowId, e.target.value, null);
  save();
});
$('#card-row').addEventListener('change', (e) => {
  const card = currentCard();
  if (!card) return;
  moveCard(activeBoard(), card.id, e.target.value, card.colId, null);
  save();
});
$('#checklist-new').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); addChecklistItem(); }
});
$('#checklist-add-btn').addEventListener('click', addChecklistItem);
$('#card-delete').addEventListener('click', async () => {
  const card = currentCard();
  if (!card) return;
  const ok = await confirmDialog({
    title: `Aufgabe „${card.title}“ löschen?`,
    message: 'Checkliste und Notizen werden mit gelöscht.',
    confirmText: 'Aufgabe löschen',
  });
  if (!ok) return;
  closeCard();
  const board = activeBoard();
  withUndo(`Aufgabe „${card.title}“ gelöscht`, () => {
    board.cards = board.cards.filter((c) => c.id !== card.id);
  });
});
$('#card-duplicate').addEventListener('click', () => {
  const card = currentCard();
  if (!card) return;
  const board = activeBoard();
  // Kopie direkt unter dem Original; Checkliste wird übernommen, Haken zurückgesetzt
  const copy = {
    ...JSON.parse(JSON.stringify(card)),
    id: uid(),
    title: `${card.title} (Kopie)`,
    checklist: (card.checklist || []).map((item) => ({ ...item, id: uid(), done: false })),
  };
  board.cards.splice(board.cards.indexOf(card) + 1, 0, copy);
  commit();
  openCard(copy.id); // Dialog bleibt offen und zeigt jetzt die Kopie
  $('#card-title').focus();
  $('#card-title').select();
  toast('Aufgabe dupliziert – du bearbeitest jetzt die Kopie.', { type: 'success' });
});
$('#card-archive').addEventListener('click', () => {
  const card = currentCard();
  if (!card) return;
  closeCard();
  archiveCards(activeBoard(), [card.id], `Aufgabe „${card.title}“ archiviert`);
});
dialog.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', closeCard));
dialog.addEventListener('click', (e) => { if (e.target === dialog) closeCard(); });
$('#card-close').append(icon('x'));

/* ---------- Archiv ---------- */

const archiveDialog = $('#archive-dialog');

function archiveCards(board, ids, message) {
  withUndo(message, () => {
    const now = Date.now();
    const moving = board.cards.filter((c) => ids.includes(c.id));
    board.cards = board.cards.filter((c) => !ids.includes(c.id));
    archiveOf(board).unshift(...moving.map((c) => ({ ...c, archivedAt: now })));
  });
}

async function archiveColumn(board, col) {
  const ids = board.cards.filter((c) => c.colId === col.id).map((c) => c.id);
  if (!ids.length) return;
  const ok = await confirmDialog({
    title: `Spalte „${col.name}“ aufräumen?`,
    message: `${ids.length} Aufgabe(n) werden ins Archiv verschoben. Du kannst sie dort jederzeit wiederherstellen.`,
    confirmText: 'Archivieren',
    type: 'info',
  });
  if (!ok) return;
  archiveCards(board, ids, `${ids.length} Aufgabe(n) archiviert`);
}

function restoreArchived(board, item) {
  const col = board.columns.find((c) => c.id === item.colId) || board.columns[0];
  const row = board.rows.find((r) => r.id === item.rowId) || board.rows[0];
  board.archive = archiveOf(board).filter((a) => a.id !== item.id);
  const { archivedAt, ...card } = item;
  board.cards.push({ ...card, colId: col.id, rowId: row.id });
  commit();
  renderArchive();
  toast(`„${item.title}“ wiederhergestellt in „${col.name}“`, { type: 'success' });
}

async function deleteArchived(board, item) {
  const ok = await confirmDialog({
    title: `„${item.title}“ endgültig löschen?`,
    message: 'Die Aufgabe wird samt Checkliste und Notizen aus dem Archiv entfernt.',
    confirmText: 'Endgültig löschen',
  });
  if (!ok) return;
  withUndo(`„${item.title}“ gelöscht`, () => {
    board.archive = archiveOf(board).filter((a) => a.id !== item.id);
  });
  renderArchive();
}

function formatDay(ts) {
  return new Date(ts).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

function renderArchive() {
  if (!archiveDialog.open) return;
  const board = activeBoard();
  const items = archiveOf(board);
  const term = $('#archive-search').value.trim().toLowerCase();
  const shown = term ? items.filter((c) => cardText(c).includes(term)) : items;
  $('#archive-count').textContent = items.length ? `(${items.length})` : '';

  const list = $('#archive-list');
  if (!shown.length) {
    list.replaceChildren(el('li', { class: 'empty' },
      items.length ? 'Keine Treffer.' : 'Das Archiv ist leer. Archivierte Aufgaben erscheinen hier.'));
    return;
  }
  list.replaceChildren(...shown.map((item) => {
    const color = colorById(item.color);
    const col = board.columns.find((c) => c.id === item.colId);
    const checklist = item.checklist || [];
    const meta = [
      col ? `aus „${col.name}“` : 'Spalte gelöscht',
      checklist.length ? `${checklist.filter((i) => i.done).length}/${checklist.length} erledigt` : null,
      item.archivedAt ? `archiviert am ${formatDay(item.archivedAt)}` : null,
    ].filter(Boolean).join(' · ');
    return el('li', { class: color ? 'has-color' : '', style: color ? `--card-color:${color.hex}` : null },
      el('div', { class: 'archive-info' },
        el('span', { class: 'archive-title' }, item.title),
        el('span', { class: 'muted archive-meta' }, meta)),
      el('button', { type: 'button', class: 'ghost small', onclick: () => restoreArchived(board, item) },
        'Wiederherstellen'),
      iconBtn('trash', 'Endgültig löschen', () => deleteArchived(board, item), 'danger-hover'),
    );
  }));
}

$('#archive-btn').addEventListener('click', () => {
  $('#archive-search').value = '';
  archiveDialog.showModal();
  renderArchive();
});
$('#archive-search').addEventListener('input', renderArchive);
archiveDialog.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => archiveDialog.close()));
archiveDialog.addEventListener('click', (e) => { if (e.target === archiveDialog) archiveDialog.close(); });
$('#archive-close').append(icon('x'));

/* ---------- Verlauf (Dialog) ---------- */

const historyDialog = $('#history-dialog');
let historyEntries = [];

async function openHistory() {
  $('#history-search').value = '';
  historyDialog.showModal();
  $('#history-list').replaceChildren(el('li', { class: 'empty' }, 'Verlauf wird geladen …'));
  await flushLog();
  historyEntries = await loadLog();
  const devices = [...new Set(historyEntries.map((e) => e.device).filter(Boolean))].sort();
  const deviceSelect = $('#history-device');
  const chosen = deviceSelect.value;
  deviceSelect.replaceChildren(el('option', { value: '' }, 'Alle Geräte'),
    ...devices.map((d) => el('option', { value: d }, d)));
  deviceSelect.value = devices.includes(chosen) ? chosen : '';
  renderHistory();
}

function dayLabel(ts) {
  const d = new Date(ts);
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return 'Heute';
  if (d.toDateString() === yesterday.toDateString()) return 'Gestern';
  return d.toLocaleDateString('de-DE', { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' });
}

function renderHistory() {
  const board = activeBoard();
  const ws = activeWorkspace();
  const scope = $('#history-scope').value;
  const device = $('#history-device').value;
  const term = $('#history-search').value.trim().toLowerCase();
  const boardIds = new Set(boardsOf(ws).map((b) => b.id));

  const shown = historyEntries.filter((e) => {
    if (scope === 'board' && e.board !== board.id) return false;
    if (scope === 'ws' && e.ws !== ws.id && !boardIds.has(e.board)) return false;
    if (device && e.device !== device) return false;
    return !term || `${describeLogEntry(e)} ${e.boardName || ''} ${e.device || ''}`.toLowerCase().includes(term);
  });
  $('#history-count').textContent = shown.length ? `(${shown.length})` : '';

  const list = $('#history-list');
  if (!shown.length) {
    list.replaceChildren(el('li', { class: 'empty' },
      historyEntries.length ? 'Keine passenden Einträge.' : 'Noch keine Änderungen aufgezeichnet.'));
    return;
  }
  const items = [];
  let lastDay = '';
  for (const e of shown.slice(0, 500)) {
    const day = dayLabel(e.ts);
    if (day !== lastDay) {
      items.push(el('li', { class: 'history-day' }, day));
      lastDay = day;
    }
    const target = e.card && state.boards.find((b) => b.id === e.board);
    const exists = target && target.cards.some((c) => c.id === e.card);
    const time = new Date(e.ts).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
    items.push(el('li', {
      class: 'history-item' + (exists ? ' clickable' : '') + (e.type === 'sync.conflict' ? ' conflict' : ''),
      title: exists ? 'Aufgabe öffnen' : null,
      onclick: exists ? () => {
        historyDialog.close();
        state.activeWorkspaceId = target.workspaceId;
        state.activeBoardId = target.id;
        render();
        openCard(e.card);
      } : null,
    },
      el('span', { class: 'history-time' }, time),
      el('div', { class: 'history-body' },
        el('span', { class: 'history-text' }, describeLogEntry(e)),
        el('span', { class: 'history-meta' },
          el('span', { class: 'history-device' }, e.device || '?'),
          scope !== 'board' && e.boardName ? ` · ${e.boardName}` : ''),
        e.lost ? el('details', { class: 'history-lost', onclick: (ev) => ev.stopPropagation() },
          el('summary', {}, 'Verdrängte Fassung anzeigen'), el('p', {}, e.lost)) : null),
    ));
  }
  list.replaceChildren(...items);
}

$('#history-btn').addEventListener('click', openHistory);
for (const id of ['#history-scope', '#history-device']) $(id).addEventListener('change', renderHistory);
$('#history-search').addEventListener('input', renderHistory);
historyDialog.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => historyDialog.close()));
historyDialog.addEventListener('click', (e) => { if (e.target === historyDialog) historyDialog.close(); });
$('#history-close').append(icon('x'));

/* ---------- Start ---------- */

setupRowDragAndDrop();
setupBoardDragAndDrop();
document.addEventListener('click', (e) => {
  if (!$('#popup-menu').hidden && !e.target.closest('#popup-menu')) closePopupMenu();
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closePopupMenu(); });
$('#board-list').addEventListener('scroll', closePopupMenu);
$('#board-scroll').addEventListener('scroll', closePopupMenu);
$('#board-scroll').addEventListener('contextmenu', boardContextMenu);
window.addEventListener('resize', closePopupMenu);
$('#board-archive-link').addEventListener('click', () => {
  boardArchiveDialog.showModal();
  renderBoardArchive();
});
boardArchiveDialog.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => boardArchiveDialog.close()));
boardArchiveDialog.addEventListener('click', (e) => { if (e.target === boardArchiveDialog) boardArchiveDialog.close(); });
$('#board-archive-close').append(icon('x'));
$('#ws-switcher').addEventListener('click', (e) => {
  e.stopPropagation();
  if ($('#ws-menu').hidden) openWorkspaceMenu();
  else closeWorkspaceMenu();
});
document.addEventListener('click', (e) => {
  if (!$('#ws-menu').hidden && !e.target.closest('#ws-menu')) closeWorkspaceMenu();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !$('#ws-menu').hidden) {
    closeWorkspaceMenu();
    $('#ws-switcher').focus();
  }
});
wsDialog.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => wsDialog.close()));
wsDialog.addEventListener('click', (e) => { if (e.target === wsDialog) wsDialog.close(); });
$('#ws-close').append(icon('x'));
$('#ws-add').addEventListener('click', createWorkspace);
$('#ws-import').addEventListener('click', () => $('#import-file').click());
$('#new-board').addEventListener('click', createBoard);
$('#add-column').addEventListener('click', () => addColumn());
$('#add-row').addEventListener('click', () => addRow());
$('#board-title').addEventListener('dblclick', (e) => {
  const span = e.currentTarget.querySelector('span');
  if (!span) return;
  const board = activeBoard();
  inlineEdit(span, board.name, (v) => { board.name = v; });
});
$('#search').addEventListener('input', (e) => {
  searchTerm = e.target.value.trim().toLowerCase();
  renderBoard();
});
$('#search').addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { clearFilters(); e.target.blur(); }
});
document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f' && !document.querySelector('dialog[open]')) {
    e.preventDefault();
    $('#search').focus();
    $('#search').select();
  }
});
$('#settings-btn').prepend(icon('settings'));
$('#settings-btn').addEventListener('click', openSettings);
$('#board-badge').addEventListener('click', openSettings);
settingsDialog.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => settingsDialog.close()));
settingsDialog.addEventListener('click', (e) => { if (e.target === settingsDialog) settingsDialog.close(); });
$('#settings-close').append(icon('x'));
$('#device-name').addEventListener('change', (e) => { setDeviceName(e.target.value); renderLogSettings(); });
$('#log-retention').addEventListener('change', (e) => {
  backupSettings.logRetentionDays = Number(e.target.value);
  saveBackupSettings();
});
$('#scheme-picker').addEventListener('click', (e) => {
  const btn = e.target.closest('[data-scheme]');
  if (!btn) return;
  setColorScheme(btn.dataset.scheme);
  renderSchemePicker();
});
$('#sidebar-toggle').append(icon('menu'));
$('#sidebar-toggle').addEventListener('click', () => document.body.classList.toggle('sidebar-hidden'));

// Lebenszeichen an den lokalen Server, damit er läuft, solange das Board offen ist
if (location.protocol.startsWith('http')) {
  setInterval(() => fetch('/__ping', { cache: 'no-store' }).catch(() => {}), 60 * 1000);
}

// Änderungen aus einem anderen Fenster übernehmen
window.addEventListener('storage', (e) => {
  if (storageMode === 'local' && e.key === STORAGE_KEY && !dialog.open) {
    state = loadLocal() || freshState();
    resetChangeTracking();
    render();
  }
});
window.addEventListener('focus', syncFromServer);
setInterval(syncFromServer, 15 * 1000);
setInterval(() => { if (!online) syncFromServer(); }, 5 * 1000);

// Programmdateien zwischenspeichern: ProjectHub startet so auch ohne Verbindung (iPad, Home-Bildschirm)
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  navigator.serviceWorker.register('/sw.js').catch(() => { /* ohne Offline-Start weiter */ });
}

const appReady = initStorage().then(() => {
  render();
  renderSyncStatus();
  flushLog();
  offerLeftoverLocal();
});
