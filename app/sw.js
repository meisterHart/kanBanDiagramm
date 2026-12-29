'use strict';

/* =========================================================
   Service Worker: hält die Programmdateien vor, damit ProjectHub auch ohne
   Verbindung startet (z. B. als App auf dem iPad-Home-Bildschirm).
   Immer zuerst das Netz (Updates kommen sofort an), sonst der Zwischenspeicher.
   Daten (/api) laufen nie über den Zwischenspeicher – die hält app.js selbst vor.
   ========================================================= */

const CACHE = 'projecthub-app-v4';
const APP_FILES = [
  '/index.html', '/css/styles.css', '/js/theme.js', '/js/dialogs.js', '/js/sync.js', '/js/app.js', '/js/crypto.js',
  '/js/backup.js', '/js/update.js', '/version.json', '/manifest.webmanifest', '/icons/icon.svg', '/icons/icon.ico', '/icons/icon.png', '/icons/icon-180.png',
  '/icons/icon-192.png', '/icons/icon-512.png',
];

/** Nur echte Programmdateien ablegen – keine Umleitung zur Anmeldeseite */
async function store(cache, request, response) {
  if (response.ok && !response.redirected && response.type === 'basic') {
    await cache.put(request, response.clone());
  }
  return response;
}

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key !== CACHE) await caches.delete(key);
    const cache = await caches.open(CACHE);
    await Promise.all(APP_FILES.map(async (file) => {
      try { await store(cache, file, await fetch(file, { cache: 'no-store' })); } catch { /* offline */ }
    }));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin ||
      url.pathname.startsWith('/api/') || url.pathname === '/__ping') return;

  const isPage = event.request.mode === 'navigate';
  // Die Startseite liegt unter /index.html im Zwischenspeicher
  const key = isPage && (url.pathname === '/' || url.pathname === '/index.html') ? '/index.html' : event.request;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(key, { ignoreSearch: true });
    const network = fetch(event.request).then((res) => store(cache, key, res));
    if (!cached) return network;
    // Antwortet das Netz nicht (z. B. VPN noch nicht verbunden), nicht minutenlang warten
    network.catch(() => {});
    const timeout = new Promise((_, reject) => { setTimeout(() => reject(new Error('Zeitüberschreitung')), 5000); });
    try {
      return await Promise.race([network, timeout]);
    } catch {
      return cached;
    }
  })());
});
