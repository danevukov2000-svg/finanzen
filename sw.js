/* =========================================================
   Service Worker – macht die App offline-fähig.
   Er legt beim ersten Besuch alle Dateien der App in einen
   Zwischenspeicher (Cache) und liefert sie danach von dort,
   auch ganz ohne Internet.
   ========================================================= */

// Bei größeren Änderungen die Nummer erhöhen, dann wird der alte Cache entfernt.
const CACHE_NAME = 'finanzen-v10';

// Alle Dateien der App – relativ angegeben, damit es auch unter
// https://name.github.io/repo-name/ funktioniert.
const APP_FILES = [
  './',
  './index.html',
  './styles.css',
  './app.js',
  './manifest.json',
  './icons/icon.svg',
  './icons/icon-180.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
];

// 1. Installieren: Dateien in den Cache legen
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      // cache: 'reload' = wirklich vom Server holen, nicht aus dem Browser-Zwischenspeicher
      .then((cache) => cache.addAll(APP_FILES.map((url) => new Request(url, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});

// 2. Aktivieren: alte Caches aufräumen
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// 3. Anfragen beantworten: zuerst aus dem Cache (schnell & offline),
//    im Hintergrund die Datei aus dem Internet aktualisieren, falls online.
//    So kommen Updates beim nächsten Öffnen der App automatisch an.
self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return; // nur eigene Dateien

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const isPage = request.mode === 'navigate';
    const cached = isPage
      ? (await cache.match('./index.html')) || (await cache.match('./'))
      : await cache.match(request, { ignoreSearch: true });

    // cache: 'no-cache' = beim Server nachfragen, ob es eine neue Version gibt
    // (Seitenaufrufe über die Adresse laden – dort sind keine Zusatzoptionen erlaubt.)
    const network = fetch(isPage ? request.url : request, { cache: 'no-cache' })
      .then((response) => {
        if (response && response.ok) {
          cache.put(isPage ? './index.html' : request, response.clone());
        }
        return response;
      })
      .catch(() => null);

    if (cached) {
      event.waitUntil(network); // Update im Hintergrund
      return cached;
    }
    const fresh = await network;
    return fresh || new Response('Offline – diese Datei ist nicht im Speicher.', {
      status: 503,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
  })());
});
