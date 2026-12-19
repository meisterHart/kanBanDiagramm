'use strict';

/* =========================================================
   Farbschema (System, Hell oder Dunkel). Wird im <head> geladen,
   damit die Seite nicht erst hell aufblitzt.
   ========================================================= */

const THEME_KEY = 'projecthub-theme';
const darkQuery = matchMedia('(prefers-color-scheme: dark)');

function colorSchemePref() {
  try {
    return localStorage.getItem(THEME_KEY) || 'system';
  } catch {
    return 'system';
  }
}

function applyColorScheme() {
  const pref = colorSchemePref();
  const dark = pref === 'dark' || (pref === 'system' && darkQuery.matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  reportColorScheme();
}

/** Im ProjectHub-Fenster (WebView2): Titelleiste von Windows passend hell/dunkel färben */
function reportColorScheme() {
  try {
    window.chrome?.webview?.postMessage(`theme:${document.documentElement.dataset.theme}`);
  } catch { /* kein ProjectHub-Fenster */ }
}

function setColorScheme(pref) {
  try { localStorage.setItem(THEME_KEY, pref); } catch { /* dann nur bis zum Neuladen */ }
  applyColorScheme();
}

applyColorScheme();
darkQuery.addEventListener('change', applyColorScheme);
// Wechsel in einem anderen Fenster übernehmen
window.addEventListener('storage', (e) => { if (e.key === THEME_KEY) applyColorScheme(); });
// Beim Laden noch einmal melden – das Fenster hört evtl. erst danach zu
window.addEventListener('load', reportColorScheme);
