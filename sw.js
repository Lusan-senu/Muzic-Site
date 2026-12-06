/* MUZIC — offline shell.
   Caches the site's own files so the player opens with no connection. Audio
   is never touched here: tracks are read from the visitor's disk through the
   File System Access API, so they cost no cache space. Bump VERSION when you
   publish changes, and the old cache is dropped on the next visit. */
const VERSION = "muzic-shell-v19";

const SHELL = [
  "./",
  "index.html",
  "player.html",
  "radio.html",
  "privacy.html",
  "terms.html",
  "manifest.webmanifest",
  "assets/style.css",
  "assets/player.css",
  "assets/radio.css",
  "assets/vendor/maplibre-gl.css",
  "assets/vendor/maplibre-gl.js",
  "assets/vendor/maplibre-gl.LICENSE.txt",
  "assets/app.js",
  "assets/router.js",
  "assets/app-icon.png",
  "assets/app-icon-192.png",
  "assets/app-icon-512.png",
  "assets/app-icon-maskable-512.png",
  "assets/og-card.png",
  "assets/player/store.js",
  "assets/player/metadata.js",
  "assets/player/library.js",
  "assets/player/audio-engine.js",
  "assets/player/coverflow.js",
  "assets/player/player-app.js",
  "assets/radio/radio-api.js",
  "assets/radio/radio-store.js",
  "assets/radio/radio-time.js",
  "assets/radio/radio-audio.js",
  "assets/radio/radio-globe.js",
  "assets/radio/radio-app.js"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(VERSION).then((cache) =>
      /* One missing file must not block the install. */
      Promise.all(SHELL.map((path) => cache.add(path).catch(() => null)))
    ).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== VERSION).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET" || request.headers.has("range")) return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  /* Open pages from cache first and refresh them in the background. */
  event.respondWith(
    caches.open(VERSION).then(async (cache) => {
      const cached = await cache.match(request, { ignoreSearch: true });
      const network = fetch(request).then((response) => {
        if (response && response.ok) cache.put(request, response.clone());
        return response;
      }).catch(() => null);

      if (cached) {
        event.waitUntil(network);
        return cached;
      }
      const fresh = await network;
      if (fresh) return fresh;
      if (request.mode === "navigate") {
        const shell = await cache.match("index.html");
        if (shell) return shell;
      }
      return new Response("Offline", { status: 503, statusText: "Offline" });
    })
  );
});
