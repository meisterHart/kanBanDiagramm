'use strict';

/* =========================================================
   Update-Hinweis: Leiste oben über dem Board.
   - Der Server (server.ps1 bzw. server.js) fragt auf GitHub nach der neuesten
     Version (app/version.json im Repo) und installiert sie auf Knopfdruck.
   - Wurde ProjectHub auf dem Server aktualisiert, während diese Seite offen war
     (z. B. von einem anderen Gerät aus), bietet die Leiste „Neu laden“ an.
   Wird nach backup.js geladen und nutzt api() und serverAvailable von dort.
   ========================================================= */

const UPDATE_REPO_URL = 'https://github.com/meisterHart/kanBanDiagramm';
const UPDATE_SNOOZE_KEY = 'projecthub-update-snooze';
const UPDATE_CHECK_INTERVAL = 6 * 3600 * 1000;   // GitHub alle 6 Stunden fragen
const UPDATE_SNOOZE_TIME = 24 * 3600 * 1000;     // „Später“ blendet die Leiste einen Tag aus

let loadedVersion = null;  // Version, mit der diese Seite geladen wurde
let updateInfo = null;     // letzte Antwort von GET /api/update
let updateInstalling = false;
let lastUpdateCheck = 0;

const updateBar = $('#update-bar');

/** Vergleicht Versionsnummern wie 1.2.0 und 1.10.0 – Ergebnis < 0, 0 oder > 0 */
function compareVersions(a, b) {
  const pa = String(a || '0').split('.').map((n) => parseInt(n, 10) || 0);
  const pb = String(b || '0').split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d;
  }
  return 0;
}

/** Version, die der Server gerade ausliefert */
async function fetchInstalledVersion() {
  const res = await fetch('/version.json', { cache: 'no-store' });
  if (!res.ok || res.redirected) throw new Error(`Serverfehler ${res.status}`);
  return (await res.json()).version;
}

function readSnooze() {
  try { return JSON.parse(localStorage.getItem(UPDATE_SNOOZE_KEY)) || {}; } catch { return {}; }
}

function isSnoozed(version) {
  const s = readSnooze();
  return s.version === version && s.until > Date.now();
}

/* ---------- Leiste ---------- */

/**
 * mode: 'available' (neue Version auf GitHub) | 'manual' (neue Version, aber hier nicht installierbar)
 *       | 'installing' | 'reload' (Server ist schon neuer als diese Seite) | null (ausblenden)
 */
function renderUpdateBar(mode) {
  if (!updateBar) return;
  updateBar.hidden = !mode;
  if (!mode) return;
  updateBar.dataset.mode = mode;
  const text = $('#update-text');
  const install = $('#update-install');
  const notes = $('#update-notes');
  const link = $('#update-link');
  const later = $('#update-later');

  install.hidden = notes.hidden = link.hidden = later.hidden = true;
  install.disabled = false;

  if (mode === 'available' || mode === 'manual') {
    text.textContent = `Neue Version ${updateInfo.latest} verfügbar` +
      (updateInfo.current ? ` – installiert ist ${updateInfo.current}.` : '.');
    notes.hidden = !updateInfo.notes;
    later.hidden = false;
    if (mode === 'available') {
      install.hidden = false;
      install.textContent = 'Jetzt aktualisieren';
    } else {
      text.textContent += ' ' + (updateInfo.reason || 'Hier bitte von Hand aktualisieren.');
      link.hidden = false;
    }
  } else if (mode === 'installing') {
    text.textContent = `ProjectHub wird auf Version ${updateInfo.latest} aktualisiert … ` +
      'Gleich lädt die Seite neu, deine Boards bleiben erhalten.';
    install.hidden = false;
    install.disabled = true;
    install.textContent = 'Bitte warten …';
  } else if (mode === 'reload') {
    text.textContent = 'ProjectHub wurde aktualisiert. Lade die Seite neu, um die neue Version zu verwenden.';
    install.hidden = false;
    install.textContent = 'Neu laden';
  }
}

function showUpdateState() {
  renderVersionStatus();
  if (updateInstalling) return renderUpdateBar('installing');
  if (updateBar?.dataset.mode === 'reload' && !updateBar.hidden) return;
  if (!updateInfo?.available || isSnoozed(updateInfo.latest)) return renderUpdateBar(null);
  renderUpdateBar(updateInfo.canInstall ? 'available' : 'manual');
}

/** Zeile „Version“ in den Einstellungen */
function renderVersionStatus() {
  const box = $('#version-status');
  if (!box) return;
  const current = updateInfo?.current || loadedVersion;
  let text = current ? `Installiert: ${current}` : 'Version unbekannt';
  if (updateInfo?.error) text += ` · GitHub nicht erreichbar (${updateInfo.error})`;
  else if (updateInfo?.available) text += ` · neu: ${updateInfo.latest}`;
  else if (updateInfo?.latest) text += ' · aktuell';
  box.textContent = text;
}

/* ---------- Prüfen und installieren ---------- */

async function checkForUpdate({ manual = false } = {}) {
  if (updateInstalling) return;
  if (!serverAvailable) await loadConfig();
  if (!serverAvailable) return;
  lastUpdateCheck = Date.now();
  try {
    updateInfo = await api('update' + (manual ? '?force=1' : ''));
  } catch (err) {
    // Ältere Server kennen /api/update noch nicht – dann einfach keinen Hinweis zeigen
    if (manual) toast('Update-Prüfung nicht möglich: ' + err.message, { type: 'error', duration: 8000 });
    return;
  }
  if (manual) {
    if (updateInfo.error) toast('GitHub ist gerade nicht erreichbar: ' + updateInfo.error, { type: 'error', duration: 8000 });
    else if (!updateInfo.available) toast(`ProjectHub ist aktuell (Version ${updateInfo.current}).`, { type: 'success' });
    else localStorage.removeItem(UPDATE_SNOOZE_KEY);
  }
  showUpdateState();
}

/** Prüft, ob der Server inzwischen eine neuere Version ausliefert als diese Seite */
async function checkServerVersion() {
  if (!serverAvailable || updateInstalling || !loadedVersion) return;
  try {
    const current = await fetchInstalledVersion();
    if (current && compareVersions(current, loadedVersion) > 0) renderUpdateBar('reload');
  } catch { /* offline – später wieder */ }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Noch nicht gespeicherte Änderungen zuerst zum Server schicken */
async function flushBeforeUpdate() {
  for (let i = 0; i < 40 && (saveDirty || saveInFlight); i++) {
    flushSave();
    await sleep(250);
  }
  if (saveDirty || saveInFlight) throw new Error('Deine letzten Änderungen sind noch nicht gespeichert.');
}

async function installUpdate() {
  if (updateInstalling || !updateInfo?.canInstall) return;
  updateInstalling = true;
  showUpdateState();
  try {
    await flushBeforeUpdate();
    const result = await api('update', { method: 'POST' });
    const target = result.version || updateInfo.latest;
    // Der Server startet sich ggf. neu – warten, bis er die neue Version ausliefert
    for (let i = 0; i < 90; i++) {
      await sleep(1000);
      try {
        if (compareVersions(await fetchInstalledVersion(), target) >= 0) {
          location.reload();
          return;
        }
      } catch { /* Server startet gerade neu */ }
    }
    throw new Error('Der Server meldet sich nicht mit der neuen Version. Bitte ProjectHub neu starten.');
  } catch (err) {
    updateInstalling = false;
    showUpdateState();
    toast('Update fehlgeschlagen: ' + err.message, { type: 'error', duration: 10000 });
  }
}

/* ---------- Bedienung ---------- */

if (updateBar) {
  $('#update-bar .update-icon').append(icon('download'));
  $('#update-later').append(icon('x'));
  $('#update-link').href = UPDATE_REPO_URL;

  $('#update-install').addEventListener('click', () => {
    if (updateBar.dataset.mode === 'reload') location.reload();
    else installUpdate();
  });
  $('#update-later').addEventListener('click', () => {
    try {
      localStorage.setItem(UPDATE_SNOOZE_KEY, JSON.stringify({ version: updateInfo?.latest, until: Date.now() + UPDATE_SNOOZE_TIME }));
    } catch { /* nicht kritisch */ }
    renderUpdateBar(null);
  });
  $('#update-notes').addEventListener('click', () => alertDialog({
    title: `Neu in Version ${updateInfo.latest}`,
    message: updateInfo.notes + (updateInfo.date ? ` (veröffentlicht am ${updateInfo.date})` : ''),
    type: 'info',
  }));
}

$('#update-check')?.addEventListener('click', () => checkForUpdate({ manual: true }));
$('#update-repo-link')?.setAttribute('href', UPDATE_REPO_URL);

if (location.protocol.startsWith('http')) {
  appReady.then(async () => {
    try { loadedVersion = await fetchInstalledVersion(); } catch { /* ohne Server */ }
    renderVersionStatus();
    // Kurz warten, damit der Start nicht gebremst wird
    setTimeout(() => checkForUpdate(), 3000);
  });
  setInterval(() => {
    checkServerVersion();
    if (Date.now() - lastUpdateCheck >= UPDATE_CHECK_INTERVAL) checkForUpdate();
  }, 15 * 60 * 1000);
  window.addEventListener('focus', () => {
    checkServerVersion();
    if (Date.now() - lastUpdateCheck >= UPDATE_CHECK_INTERVAL) checkForUpdate();
  });
}
