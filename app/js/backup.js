'use strict';

/* =========================================================
   Sicherung: manuell oder nach Zeitplan in einen Ordner.
   Das Schreiben übernimmt der Server (Rust-Programm), daher
   braucht der Browser keine Ordner-Berechtigung. Ohne Server
   (index.html direkt geöffnet) bleibt die Sicherung per Datei.
   Alle Sicherungen werden mit einem Passwort verschlüsselt (crypto.js).
   ========================================================= */

const BACKUP_SETTINGS_KEY = 'kanban-backup-settings';

const backupDialog = $('#backup-dialog');
const backupSettings = loadBackupSettings();
let dataModified = 0;      // Zeitpunkt der letzten Änderung an den Boards (vom Server)
let serverAvailable = false;
let backupFolder = null;   // vollständiger Pfad des Sicherungsordners
let folderFixed = false;   // NAS: Sicherungsordner ist fest vorgegeben
let serverMode = 'local';  // 'local' (auf diesem PC) | 'nas' (Docker-Container)
let backupRunning = false;
let backupKey = null;      // AES-Schlüssel (CryptoKey), nur wenn entsperrt
let keyRemembered = false; // Schlüssel liegt (nicht exportierbar) in IndexedDB

function loadBackupSettings() {
  const defaults = { intervalMin: 0, keep: 20, lastBackupAt: null, lastChangeAt: Date.now(), encryption: null };
  try {
    return { ...defaults, ...JSON.parse(localStorage.getItem(BACKUP_SETTINGS_KEY)) };
  } catch {
    return defaults;
  }
}

/** Mit Server liegen die Einstellungen in %APPDATA%\ProjectHub\settings.json (für alle Browser gleich). */
function saveBackupSettings() {
  if (serverAvailable) {
    api('settings', { method: 'PUT', body: JSON.stringify(backupSettings) }).catch(() => {});
    return;
  }
  try {
    localStorage.setItem(BACKUP_SETTINGS_KEY, JSON.stringify(backupSettings));
  } catch { /* Einstellungen sind nicht kritisch */ }
}

async function loadServerSettings() {
  if (!serverAvailable) return;
  try {
    const stored = await api('settings');
    if (stored && Object.keys(stored).length) {
      Object.assign(backupSettings, stored);
    } else if (localStorage.getItem(BACKUP_SETTINGS_KEY)) {
      saveBackupSettings(); // einmalig die Einstellungen aus diesem Browser übernehmen
    }
  } catch { /* lokale Werte behalten */ }
}

// Ohne Server: Änderungszeitpunkt selbst merken (mit Server liefert ihn die Datendatei)
document.addEventListener('kanban:saved', () => {
  if (serverAvailable) return;
  backupSettings.lastChangeAt = Date.now();
  saveBackupSettings();
});

/* ---------- Server-Schnittstelle ---------- */

async function api(path, { method = 'GET', body, timeout } = {}) {
  const headers = { 'X-Kanban': '1' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await apiFetch('/api/' + path, { method, headers, body, timeout, cache: 'no-store' });
  const type = res.headers.get('Content-Type') || '';
  const data = type.includes('json') ? await res.json() : null;
  if (!res.ok) throw new Error((data && data.error) || `Serverfehler ${res.status}`);
  return data;
}

const EXPECTED_SERVER_VERSION = 'projecthub 9';
let outdatedWarned = false;

async function loadConfig() {
  if (!location.protocol.startsWith('http')) return;
  try {
    const config = await api('config');
    serverAvailable = true;
    backupFolder = config.exists ? config.folder : null;
    folderFixed = !!config.folderFixed;
    serverMode = config.mode || 'local';
    $('#logout-section').hidden = serverMode !== 'nas';
    dataModified = config.dataModified || 0;
    if (config.version !== EXPECTED_SERVER_VERSION && !outdatedWarned) {
      outdatedWarned = true;
      toast('Das Update ist fast fertig: Bitte ProjectHub schließen und über das Desktop-Symbol neu starten.',
        { type: 'info', duration: 60000 });
    }
  } catch {
    serverAvailable = false;
  }
}

/* ---------- Hilfsfunktionen ---------- */

const pad = (n) => String(n).padStart(2, '0');

function backupFileName(d = new Date()) {
  return `projecthub-backup-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` +
    `_${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}.json`;
}

function formatDate(ts) {
  const d = new Date(ts);
  const time = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return `heute, ${time} Uhr`;
  if (d.toDateString() === yesterday.toDateString()) return `gestern, ${time} Uhr`;
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}, ${time} Uhr`;
}

function labelFromName(name) {
  const m = name.match(/(\d{4})-(\d{2})-(\d{2})(?:_(\d{2})-(\d{2})-(\d{2}))?/);
  if (!m) return name;
  return m[4] ? `${m[3]}.${m[2]}.${m[1]}, ${m[4]}:${m[5]}:${m[6]} Uhr` : `${m[3]}.${m[2]}.${m[1]}`;
}

function intervalLabel(min) {
  const opt = [...$('#backup-interval').options].find((o) => Number(o.value) === min);
  return opt ? opt.textContent : `alle ${min} Min.`;
}

/* ---------- Passwort & Schlüssel ---------- */

function passwordFields({ confirm = false, showRemember = true } = {}) {
  const pw1 = el('input', {
    type: 'password',
    class: 'field',
    placeholder: confirm ? 'Neues Passwort (mind. 8 Zeichen)' : 'Passwort',
    autocomplete: confirm ? 'new-password' : 'current-password',
    'aria-label': 'Passwort',
  });
  const pw2 = confirm ? el('input', {
    type: 'password',
    class: 'field',
    placeholder: 'Passwort wiederholen',
    autocomplete: 'new-password',
    'aria-label': 'Passwort wiederholen',
  }) : null;
  const rememberBox = el('input', { type: 'checkbox', checked: true });
  const wrap = el('div', { class: 'pw-fields' },
    pw1,
    pw2,
    showRemember
      ? el('label', { class: 'check-label' }, rememberBox, 'Auf diesem PC merken (nötig für automatische Sicherungen)')
      : null,
  );
  for (const input of [pw1, pw2].filter(Boolean)) {
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        wrap.closest('dialog')?.querySelector('.modal-actions .primary')?.click();
      }
    });
  }
  requestAnimationFrame(() => pw1.focus());
  return { wrap, pw1, pw2, rememberBox };
}

async function useKey(key, remember) {
  backupKey = key;
  keyRemembered = !!(key && remember);
  try { await idbSet('backupKey', keyRemembered ? key : undefined); } catch { /* nur merken klappt nicht */ }
  renderBackupStatus();
  if (backupDialog.open) await renderBackupDialog();
}

async function setupPassword() {
  if (!cryptoAvailable) {
    toast('Dieser Browser unterstützt keine Verschlüsselung.', { type: 'error' });
    return false;
  }
  const changing = !!backupSettings.encryption;
  const f = passwordFields({ confirm: true });
  let result = null;
  const choice = await choiceDialog({
    title: changing ? 'Neues Sicherungs-Passwort' : 'Sicherungs-Passwort festlegen',
    message: 'Sicherungen werden mit AES-256 verschlüsselt. Ohne dieses Passwort lassen sie sich nicht ' +
      'wiederherstellen – es kann nicht zurückgesetzt werden. Bewahre es gut auf, z. B. im Passwort-Manager.' +
      (changing ? ' Bereits vorhandene Sicherungen behalten ihr bisheriges Passwort.' : ''),
    type: 'lock',
    extra: f.wrap,
    choices: [{ value: 'ok', label: 'Passwort speichern', style: 'primary' }],
    validate: async () => {
      const pw = f.pw1.value;
      if (pw.length < 8) return 'Das Passwort muss mindestens 8 Zeichen lang sein.';
      if (pw !== f.pw2.value) return 'Die Passwörter stimmen nicht überein.';
      const salt = randomBytes(16);
      const key = await deriveKey(pw, salt);
      result = { key, encryption: { salt: bytesToB64(salt), iterations: PBKDF2_ITERATIONS, check: await createKeyCheck(key) } };
      return null;
    },
  });
  if (choice !== 'ok' || !result) return false;

  backupSettings.encryption = result.encryption;
  saveBackupSettings();
  await useKey(result.key, f.rememberBox.checked);
  toast('Passwort gespeichert – Sicherungen werden ab jetzt verschlüsselt.', { type: 'success' });
  await offerPurgePlain();
  return true;
}

async function unlock() {
  const enc = backupSettings.encryption;
  if (!enc) return setupPassword();
  const f = passwordFields();
  let key = null;
  const choice = await choiceDialog({
    title: 'Sicherungen entsperren',
    message: 'Gib dein Sicherungs-Passwort ein.',
    type: 'lock',
    extra: f.wrap,
    choices: [{ value: 'ok', label: 'Entsperren', style: 'primary' }],
    validate: async () => {
      const candidate = await deriveKey(f.pw1.value, b64ToBytes(enc.salt), enc.iterations);
      if (!(await verifyKeyCheck(candidate, enc.check))) return 'Falsches Passwort.';
      key = candidate;
      return null;
    },
  });
  if (choice !== 'ok' || !key) return false;
  await useKey(key, f.rememberBox.checked);
  toast('Sicherungen entsperrt', { type: 'success' });
  return true;
}

const ensureKey = () => (backupKey ? Promise.resolve(true) : unlock());

async function forgetKey() {
  await useKey(null, false);
  toast('Passwort auf diesem PC vergessen. Für die nächste Sicherung wird es wieder abgefragt.');
}

function encryptState() {
  const enc = backupSettings.encryption;
  return encryptToEnvelope(backupKey, enc.salt, enc.iterations, JSON.stringify(state));
}

/** Schlüssel für eine verschlüsselte Datei – fragt nach dem Passwort, falls nötig. */
async function keyForEnvelope(env, label) {
  const enc = backupSettings.encryption;
  if (backupKey && enc && env.kdf.salt === enc.salt) return backupKey;

  const f = passwordFields({ showRemember: !enc });
  let key = null;
  const choice = await choiceDialog({
    title: 'Passwort für diese Sicherung',
    message: `„${label}“ ist verschlüsselt. Gib das Passwort ein, mit dem sie erstellt wurde.`,
    type: 'lock',
    extra: f.wrap,
    choices: [{ value: 'ok', label: 'Entschlüsseln', style: 'primary' }],
    validate: async () => {
      const candidate = await deriveKey(f.pw1.value, b64ToBytes(env.kdf.salt), env.kdf.iterations);
      try { await decryptEnvelope(candidate, env); } catch { return 'Falsches Passwort.'; }
      key = candidate;
      return null;
    },
  });
  if (choice !== 'ok' || !key) return null;

  // Noch kein Passwort eingerichtet (z. B. erster Start): dieses Passwort weiterverwenden
  if (!enc) {
    backupSettings.encryption = {
      salt: env.kdf.salt,
      iterations: env.kdf.iterations,
      check: await createKeyCheck(key),
    };
    saveBackupSettings();
    await useKey(key, f.rememberBox.checked);
  }
  return key;
}

/* ---------- Ordner ---------- */

async function pickFolder() {
  toast('Die Ordnerauswahl öffnet sich in einem eigenen Fenster …', { duration: 4000 });
  try {
    const result = await api('pick-folder', { method: 'POST', timeout: 0 });
    if (result.folder) {
      backupFolder = result.folder;
      toast('Sicherungsordner gewählt', { type: 'success' });
    }
  } catch (err) {
    toast('Ordner konnte nicht gewählt werden: ' + err.message, { type: 'error', duration: 8000 });
  }
  renderBackupStatus();
  if (backupDialog.open) await renderBackupDialog();
}

async function openFolder() {
  try {
    await api('open-folder', { method: 'POST' });
  } catch (err) {
    toast('Ordner konnte nicht geöffnet werden: ' + err.message, { type: 'error' });
  }
}

/* ---------- Sichern ---------- */

async function listBackups() {
  const data = await api('backups');
  return data.items || [];
}

async function writeBackup() {
  if (backupRunning) return;
  if (!backupKey) throw new Error('Die Sicherung ist gesperrt – bitte Passwort eingeben.');
  backupRunning = true;
  try {
    const keep = backupSettings.keep || 0;
    await api(`backups?keep=${keep}`, { method: 'POST', body: await encryptState(), timeout: 60000 });
    backupSettings.lastBackupAt = Date.now();
    saveBackupSettings();
  } finally {
    backupRunning = false;
    renderBackupStatus();
  }
}

async function backupNow() {
  if (!backupFolder) {
    await pickFolder();
    if (!backupFolder) return;
  }
  if (!(await ensureKey())) return;
  try {
    await writeBackup();
    toast('Verschlüsselte Sicherung erstellt', { type: 'success' });
  } catch (err) {
    toast('Sicherung fehlgeschlagen: ' + err.message, { type: 'error', duration: 8000 });
  }
  if (backupDialog.open) await renderBackupDialog();
}

async function runScheduledBackup() {
  // Stand anderer Browser berücksichtigen (z. B. dort gerade gesichert)
  await loadConfig();
  await loadServerSettings();
  const s = backupSettings;
  renderBackupStatus();
  if (!s.intervalMin || !serverAvailable || !backupFolder || !backupKey) return;

  const due = !s.lastBackupAt || Date.now() - s.lastBackupAt >= s.intervalMin * 60 * 1000;
  const lastChange = serverAvailable ? dataModified : s.lastChangeAt;
  const changed = !s.lastBackupAt || lastChange > s.lastBackupAt;
  if (!due || !changed) return;

  try {
    await writeBackup();
    toast('Automatische Sicherung erstellt', { type: 'success', duration: 2500 });
    if (backupDialog.open) await renderBackupDialog();
  } catch (err) {
    toast('Automatische Sicherung fehlgeschlagen: ' + err.message, { type: 'error', duration: 8000 });
  }
}

/* ---------- Unverschlüsselte Altlasten ---------- */

async function plainBackups() {
  if (!serverAvailable || !backupFolder) return [];
  try {
    return (await listBackups()).filter((item) => !item.encrypted);
  } catch {
    return [];
  }
}

async function deletePlain(items) {
  let failed = 0;
  for (const item of items) {
    try { await api('backups/' + encodeURIComponent(item.name), { method: 'DELETE' }); } catch { failed++; }
  }
  if (failed) toast(`${failed} Datei(en) konnten nicht gelöscht werden.`, { type: 'error' });
  else toast(`${items.length} unverschlüsselte Sicherung(en) gelöscht`, { type: 'success' });
  if (backupDialog.open) await renderBackupDialog();
}

/** Nach dem Festlegen des Passworts: alte Klartext-Sicherungen ersetzen. */
async function offerPurgePlain() {
  const plain = await plainBackups();
  if (!plain.length) return;
  const choice = await choiceDialog({
    title: 'Unverschlüsselte Sicherungen gefunden',
    message: `Im Sicherungsordner liegen ${plain.length} unverschlüsselte Sicherung(en). ` +
      'Soll jetzt eine verschlüsselte Sicherung erstellt und die unverschlüsselten gelöscht werden?',
    type: 'warning',
    cancelText: 'Behalten',
    choices: [{ value: 'purge', label: 'Verschlüsseln & löschen', style: 'primary' }],
  });
  if (choice !== 'purge') return;
  try {
    await writeBackup();
  } catch (err) {
    toast('Sicherung fehlgeschlagen – nichts gelöscht: ' + err.message, { type: 'error', duration: 8000 });
    return;
  }
  await deletePlain(plain);
}

async function purgePlainManually() {
  const plain = await plainBackups();
  if (!plain.length) return;
  const ok = await confirmDialog({
    title: 'Unverschlüsselte Sicherungen löschen?',
    message: `${plain.length} unverschlüsselte Datei(en) werden endgültig aus dem Ordner entfernt.`,
    confirmText: 'Endgültig löschen',
  });
  if (ok) await deletePlain(plain);
}

/* ---------- Wiederherstellen ---------- */

async function restoreFromText(text, label, { safetyBackup = true } = {}) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('Die Datei enthält kein gültiges JSON.');
  }

  let wasEncrypted = false;
  if (isEncryptedEnvelope(data)) {
    if (!cryptoAvailable) throw new Error('Dieser Browser unterstützt keine Entschlüsselung.');
    const key = await keyForEnvelope(data, label);
    if (!key) return;
    data = JSON.parse(await decryptEnvelope(key, data));
    wasEncrypted = true;
  }
  if (data && data.format === WORKSPACE_FORMAT) {
    await importWorkspace(data, label);
    if (backupDialog.open) await renderBackupDialog();
    return;
  }
  if (!isValidState(data)) throw new Error('Die Datei ist keine ProjectHub-Sicherung.');

  const safety = safetyBackup && serverAvailable && backupFolder && backupKey;
  const ok = await confirmDialog({
    title: 'Sicherung wiederherstellen?',
    message: `„${label}“ enthält ${data.boards.length} Board(s). Dein aktueller Stand wird ersetzt` +
      (safety ? ' – vorher wird er automatisch verschlüsselt gesichert.' : '.') +
      (wasEncrypted ? '' : ' Hinweis: Diese Sicherung ist unverschlüsselt.'),
    confirmText: 'Wiederherstellen',
    type: 'warning',
  });
  if (!ok) return;

  if (safety) {
    try { await writeBackup(); } catch { /* Wiederherstellen trotzdem zulassen */ }
  }
  const before = JSON.stringify(state);
  // Eine Wiederherstellung ist ein Eintrag im Verlauf – nicht hunderte Einzeländerungen
  const replace = (next, text) => {
    state = next;
    normalizeState();
    resetChangeTracking();
    addLogEntries([{ type: 'state.restore', name: text }]);
    commit();
  };
  replace(data, label);
  toast('Sicherung wiederhergestellt', {
    type: 'success',
    actionText: 'Rückgängig',
    onAction: () => replace(JSON.parse(before), `Rückgängig: ${label}`),
  });
  if (backupDialog.open) await renderBackupDialog();
}

async function restoreBackup(item, options) {
  try {
    const res = await fetch('/api/backups/' + encodeURIComponent(item.name), {
      headers: { 'X-Kanban': '1' },
      cache: 'no-store',
    });
    if (!res.ok) throw new Error(`Serverfehler ${res.status}`);
    await restoreFromText(await res.text(), labelFromName(item.name), options);
  } catch (err) {
    toast('Wiederherstellen fehlgeschlagen: ' + err.message, { type: 'error', duration: 8000 });
  }
}

async function deleteBackup(item) {
  const ok = await confirmDialog({
    title: 'Sicherung löschen?',
    message: `Die Datei „${item.name}“ wird endgültig aus dem Ordner entfernt.`,
    confirmText: 'Endgültig löschen',
  });
  if (!ok) return;
  try {
    await api('backups/' + encodeURIComponent(item.name), { method: 'DELETE' });
    toast('Sicherung gelöscht', { type: 'success' });
  } catch (err) {
    toast('Löschen fehlgeschlagen: ' + err.message, { type: 'error' });
  }
  await renderBackupList();
}

/* ---------- Datei herunterladen / hochladen ---------- */

async function exportData() {
  if (!cryptoAvailable) {
    toast('Dieser Browser unterstützt keine Verschlüsselung.', { type: 'error' });
    return;
  }
  if (!(await ensureKey())) return;
  downloadText(await encryptState(), backupFileName());
}

function downloadText(text, fileName) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = el('a', { href: url, download: fileName });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/* ---------- Einzelnen Bereich exportieren / importieren ----------
   Damit lassen sich z. B. Vereins-Boards vom PC auf das NAS übertragen.
   Die Datei ist wie eine Sicherung verschlüsselt. */

const WORKSPACE_FORMAT = 'projecthub-workspace';

async function exportWorkspace(ws) {
  if (!cryptoAvailable) {
    toast('Dieser Browser unterstützt keine Verschlüsselung.', { type: 'error' });
    return;
  }
  if (!(await ensureKey())) return;
  const enc = backupSettings.encryption;
  const payload = {
    format: WORKSPACE_FORMAT,
    version: 1,
    workspace: { name: ws.name, color: ws.color },
    boards: boardsOf(ws),
  };
  const text = await encryptToEnvelope(backupKey, enc.salt, enc.iterations, JSON.stringify(payload));
  const slug = ws.name.toLowerCase().replace(/[^a-z0-9äöüß]+/g, '-').replace(/^-|-$/g, '') || 'bereich';
  const date = backupFileName().match(/\d{4}-\d{2}-\d{2}/)[0];
  downloadText(text, `projecthub-bereich-${slug}-${date}.json`);
  toast(`Bereich „${ws.name}“ exportiert (verschlüsselt)`, { type: 'success' });
}

async function importWorkspace(data, label) {
  const boards = (Array.isArray(data.boards) ? data.boards : [])
    .filter((b) => b && Array.isArray(b.columns) && Array.isArray(b.rows) && Array.isArray(b.cards));
  if (!boards.length) throw new Error('Die Datei enthält keine Boards.');
  const original = String(data.workspace?.name || 'Importiert');
  const name = state.workspaces.some((w) => w.name === original) ? `${original} (importiert)` : original;
  const ok = await confirmDialog({
    title: 'Bereich importieren?',
    message: `„${label}“ enthält den Bereich „${original}“ mit ${boards.length} Board(s). ` +
      `Er wird als neuer Bereich „${name}“ hinzugefügt – deine vorhandenen Boards bleiben unverändert.`,
    confirmText: 'Importieren',
    type: 'info',
  });
  if (!ok) return;
  const ws = defaultWorkspace(name, data.workspace?.color || nextWorkspaceColor());
  withUndo(`Bereich „${name}“ importiert`, () => {
    state.workspaces.push(ws);
    for (const b of boards) state.boards.push({ ...b, id: uid(), workspaceId: ws.id });
    state.activeWorkspaceId = ws.id;
    state.activeBoardId = null;
  });
}

async function importFile(file) {
  try {
    await restoreFromText(await file.text(), file.name);
  } catch (err) {
    toast('Import fehlgeschlagen: ' + err.message, { type: 'error', duration: 8000 });
  }
}

/* ---------- Anzeige ---------- */

function renderBackupStatus() {
  const box = $('#backup-status');
  const s = backupSettings;
  let line;

  if (!serverAvailable) {
    line = el('span', { class: 'muted' }, 'Ordner-Sicherung nur beim Start über das Desktop-Symbol');
  } else if (!backupFolder) {
    line = el('span', { class: 'status warn' }, 'Keine Sicherung eingerichtet');
  } else if (!s.encryption) {
    line = el('button', { type: 'button', class: 'status-btn', onclick: setupPassword }, 'Sicherungs-Passwort festlegen');
  } else if (!backupKey) {
    line = el('button', { type: 'button', class: 'status-btn', onclick: unlock }, 'Sicherung gesperrt – entsperren');
  } else {
    line = el('span', { class: 'status ok' },
      s.lastBackupAt ? `Verschlüsselt gesichert: ${formatDate(s.lastBackupAt)}` : 'Noch keine Sicherung',
      el('br'),
      el('span', { class: 'muted' }, s.intervalMin ? `Automatisch: ${intervalLabel(s.intervalMin)}` : 'Automatisch: aus'));
  }
  box.replaceChildren(line);

  const ready = serverAvailable && !!backupFolder && !!s.encryption && !!backupKey;
  $('#settings-backup-now').hidden = !ready;
  // Hinweispunkt am Einstellungen-Knopf, solange die Sicherung nicht läuft
  $('#settings-btn').classList.toggle('attention', serverAvailable && !ready);
}

function renderCryptoSection() {
  const enc = backupSettings.encryption;
  const status = $('#crypto-status');
  if (!cryptoAvailable) {
    status.replaceChildren(el('span', { class: 'crypto-badge warn' }, 'Dieser Browser unterstützt keine Verschlüsselung.'));
  } else if (!enc) {
    status.replaceChildren(el('span', { class: 'crypto-badge warn' },
      'Kein Passwort festgelegt – ohne Passwort wird nicht gesichert.'));
  } else if (!backupKey) {
    status.replaceChildren(el('span', { class: 'crypto-badge locked' }, icon('lock'),
      'AES-256 aktiv · gesperrt (Passwort nötig)'));
  } else {
    status.replaceChildren(el('span', { class: 'crypto-badge ok' }, icon('lock'),
      `AES-256 aktiv · entsperrt${keyRemembered ? ' · auf diesem PC gemerkt' : ' bis zum Schließen'}`));
  }
  $('#pw-set').textContent = enc ? 'Passwort ändern …' : 'Passwort festlegen …';
  $('#pw-set').hidden = !cryptoAvailable;
  $('#pw-unlock').hidden = !enc || !!backupKey;
  $('#pw-forget').hidden = !backupKey;
}

async function renderBackupDialog() {
  $('#fs-unsupported').hidden = serverAvailable;
  for (const id of ['#folder-section', '#schedule-section', '#list-section']) $(id).hidden = !serverAvailable;
  renderCryptoSection();
  if (!serverAvailable) return;

  const name = $('#folder-name');
  name.textContent = backupFolder || 'Kein Ordner gewählt';
  name.title = backupFolder || '';
  name.classList.toggle('muted', !backupFolder);
  $('#folder-pick').textContent = backupFolder ? 'Ändern …' : 'Ordner wählen …';
  $('#folder-pick').hidden = folderFixed;
  $('#folder-open').hidden = !backupFolder || folderFixed;
  $('#last-backup').textContent = backupSettings.lastBackupAt
    ? `Letzte Sicherung: ${formatDate(backupSettings.lastBackupAt)}`
    : 'Noch keine Sicherung';
  $('#backup-interval').value = String(backupSettings.intervalMin);
  $('#backup-keep').value = String(backupSettings.keep);
  await renderBackupList();
}

async function renderBackupList() {
  const list = $('#backup-list');
  const count = $('#backup-count');
  const purge = $('#purge-plain');
  count.textContent = '';
  purge.hidden = true;
  const empty = (text) => list.replaceChildren(el('li', { class: 'empty' }, text));

  if (!backupFolder) return empty('Wähle zuerst einen Sicherungsordner.');

  let items;
  try {
    items = await listBackups();
  } catch (err) {
    return empty('Ordner nicht lesbar: ' + err.message);
  }
  if (!items.length) return empty('Noch keine Sicherungen in diesem Ordner.');

  count.textContent = `(${items.length})`;
  const plainCount = items.filter((i) => !i.encrypted).length;
  purge.hidden = plainCount === 0;
  purge.textContent = `${plainCount} unverschlüsselte löschen`;

  list.replaceChildren(...items.map((item) => el('li', {},
    item.encrypted
      ? el('span', { class: 'enc-icon ok', title: 'Verschlüsselt' }, icon('lock'))
      : el('span', { class: 'enc-icon warn', title: 'Unverschlüsselt (Klartext)' }, '!'),
    el('div', { class: 'backup-info' },
      el('span', { class: 'backup-label' }, labelFromName(item.name),
        item.encrypted ? null : el('span', { class: 'plain-tag' }, 'unverschlüsselt')),
      el('span', { class: 'muted backup-file' }, item.name)),
    el('button', { type: 'button', class: 'ghost small', onclick: () => restoreBackup(item) }, 'Wiederherstellen'),
    iconBtn('trash', 'Sicherung löschen', () => deleteBackup(item), 'danger-hover'),
  )));
}

/* ---------- Ereignisse ---------- */

$('#settings-btn').addEventListener('click', async () => {
  await loadConfig();
  renderBackupStatus();
});
$('#settings-backup-now').addEventListener('click', async () => {
  await backupNow();
  renderBackupStatus();
});
$('#logout-btn').addEventListener('click', async () => {
  try { await api('logout', { method: 'POST' }); } catch { /* trotzdem zur Anmeldung */ }
  location.replace('/login.html');
});
$('#backup-btn').addEventListener('click', async () => {
  backupDialog.showModal();
  await loadConfig();
  renderBackupStatus();
  await renderBackupDialog();
});
backupDialog.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => backupDialog.close()));
backupDialog.addEventListener('click', (e) => { if (e.target === backupDialog) backupDialog.close(); });
$('#backup-close').append(icon('x'));

$('#folder-pick').addEventListener('click', pickFolder);
$('#folder-open').addEventListener('click', openFolder);
$('#backup-now').addEventListener('click', backupNow);
$('#pw-set').addEventListener('click', setupPassword);
$('#pw-unlock').addEventListener('click', unlock);
$('#pw-forget').addEventListener('click', forgetKey);
$('#purge-plain').addEventListener('click', purgePlainManually);

$('#backup-interval').addEventListener('change', (e) => {
  backupSettings.intervalMin = Number(e.target.value);
  saveBackupSettings();
  renderBackupStatus();
  if (backupSettings.intervalMin && !backupFolder) {
    toast('Wähle noch einen Sicherungsordner, damit der Zeitplan greift.', { type: 'info' });
  } else if (backupSettings.intervalMin && !backupKey) {
    toast('Entsperre die Sicherung (Passwort), damit der Zeitplan greift.', { type: 'info' });
  }
  runScheduledBackup();
});
$('#backup-keep').addEventListener('change', (e) => {
  backupSettings.keep = Number(e.target.value);
  saveBackupSettings();
  toast('Gilt ab der nächsten Sicherung.', { duration: 2500 });
});

$('#export-btn').addEventListener('click', exportData);
$('#import-btn').addEventListener('click', () => $('#import-file').click());
$('#import-file').addEventListener('change', (e) => {
  const file = e.target.files[0];
  if (file) importFile(file);
  e.target.value = '';
});

/* ---------- Erster Start: Daten übernehmen ---------- */

async function offerDataImport() {
  const choice = await choiceDialog({
    title: 'Willkommen bei ProjectHub',
    message: 'Hier sind noch keine Boards gespeichert. Möchtest du deine Daten aus einer Sicherung übernehmen? ' +
      'Tipp: Hast du ProjectHub bisher in einem anderen Browser genutzt, öffne es zuerst einmal dort – ' +
      'deine Boards werden dann automatisch übernommen.',
    type: 'info',
    cancelText: '',
    choices: [
      { value: 'empty', label: 'Leer beginnen', style: 'ghost' },
      { value: 'file', label: 'Aus Datei …', style: 'ghost' },
      ...(serverAvailable ? [{ value: 'folder', label: 'Aus Sicherungsordner', style: 'primary' }] : []),
    ],
  });

  if (choice === 'file') {
    $('#import-file').click();
  } else if (choice === 'folder') {
    if (!backupFolder) await pickFolder();
    if (!backupFolder) return;
    try {
      const items = await listBackups();
      if (items.length) await restoreBackup(items[0], { safetyBackup: false });
      else toast('In diesem Ordner liegen keine Sicherungen.', { type: 'info' });
    } catch (err) {
      toast('Sicherungen konnten nicht gelesen werden: ' + err.message, { type: 'error' });
    }
  } else {
    save(); // Leeres Board merken, damit die Frage nicht erneut kommt
  }
}

// Server ist wieder da: Sicherung nicht länger als „nicht verfügbar“ anzeigen
document.addEventListener('projecthub:online', async () => {
  await loadConfig();
  await loadServerSettings();
  renderBackupStatus();
});

/* ---------- Start ---------- */

(async function initBackup() {
  await appReady;
  await loadConfig();
  await loadServerSettings();
  const enc = backupSettings.encryption;
  if (enc && cryptoAvailable) {
    try {
      const stored = await idbGet('backupKey');
      if (stored && await verifyKeyCheck(stored, enc.check)) {
        backupKey = stored;
        keyRemembered = true;
      }
    } catch { /* dann eben gesperrt */ }
  }
  renderBackupStatus();
  if (isFirstRun) await offerDataImport();
  await runScheduledBackup();
  setInterval(runScheduledBackup, 60 * 1000);
})();
