/* MUZIC — offline shell and bounded runtime caches.
   The site's own files open with no connection. Audio is never touched here:
   tracks are read from the visitor's disk through the File System Access API,
   so they cost no cache space. Map tiles/styles and directory JSON get their
   own small, bounded caches; stale entries can never grow without limit.
   Bump VERSION when you publish shell changes, and the old shell is dropped on
   the next visit. */
const VERSION = "muzic-shell-v46";
const MAP_CACHE = "muzic-map-v1";
const API_CACHE = "muzic-api-v1";
const MAP_CACHE_LIMIT = 520;
const API_CACHE_LIMIT = 48;

const SHELL = [
  "./",
  "index.html",
  "player.html",
  "radio.html",
  "podcast.html",
  "privacy.html",
  "terms.html",
  "manifest.webmanifest",
  "assets/style.css",
  "assets/player.css",
  "assets/radio.css",
  "assets/podcast.css",
  "assets/vendor/maplibre-gl.LICENSE.txt",
  "assets/app.js",
  "assets/router.js",
  "assets/boot-head.js",
  "assets/boot-end.js",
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
  "assets/player/artists.js",
  "assets/player/player-app.js",
  "assets/radio/radio-api.js",
  "assets/radio/radio-store.js",
  "assets/radio/radio-time.js",
  "assets/radio/radio-audio.js",
  "assets/radio/radio-globe.js",
  "assets/radio/radio-app.js",
  "assets/radio/globe-seed.json",
  "assets/podcast/podcast-api.js",
  "assets/podcast/podcast-store.js",
  "assets/podcast/podcast-audio.js",
  "assets/podcast/podcast-app.js",
  "assets/podcast/podcast-seed.json"
];

function isMapHost(url) {
  return /(^|\.)basemaps\.cartocdn\.com$/i.test(url.hostname);
}

function isRadioApi(url) {
  return /(^|\.)api\.radio-browser\.info$/i.test(url.hostname) &&
    url.pathname.indexOf("/json/") === 0;
}

async function trimCache(name, maxEntries) {
  try {
    const cache = await caches.open(name);
    const keys = await cache.keys();
    if (keys.length <= maxEntries) return;
    await Promise.all(keys.slice(0, keys.length - maxEntries).map((key) => cache.delete(key)));
  } catch (error) { /* a trim failure must not break a response */ }
}

async function cacheFirst(request) {
  const cache = await caches.open(MAP_CACHE);
  const cached = await cache.match(request, { ignoreVary: true });
  if (cached) return cached;

  try {
    const response = await fetch(request);
    /* CARTO may answer a no-cors tile request with an opaque response. It is
       still safe to store and replay as-is; CORS responses are checked. */
    if (response && (response.ok || response.type === "opaque")) {
      await cache.put(request, response.clone());
      await trimCache(MAP_CACHE, MAP_CACHE_LIMIT);
    }
    return response;
  } catch (error) {
    return new Response("", { status: 504, statusText: "Map unavailable" });
  }
}

async function staleWhileRevalidate(request, event) {
  const cache = await caches.open(MAP_CACHE);
  const cached = await cache.match(request, { ignoreVary: true });
  const network = fetch(request).then(async (response) => {
    if (response && (response.ok || response.type === "opaque")) {
      await cache.put(request, response.clone());
      await trimCache(MAP_CACHE, MAP_CACHE_LIMIT);
    }
    return response;
  }).catch(() => null);

  if (cached) {
    if (event && event.waitUntil) event.waitUntil(network);
    return cached;
  }
  const fresh = await network;
  if (fresh) return fresh;
  return new Response("", { status: 504, statusText: "Map style unavailable" });
}

async function networkFirstJson(request) {
  const cache = await caches.open(API_CACHE);
  try {
    const response = await fetch(request);
    if (response && response.ok) {
      await cache.put(request, response.clone());
      await trimCache(API_CACHE, API_CACHE_LIMIT);
      return response;
    }
    /* On a server error, a recent snapshot beats a broken screen. */
    const cached = await cache.match(request, { ignoreVary: true });
    return cached || response;
  } catch (error) {
    const cached = await cache.match(request, { ignoreVary: true });
    if (cached) return cached;
    return new Response(JSON.stringify([]), {
      status: 503,
      statusText: "Directory unavailable",
      headers: { "Content-Type": "application/json" }
    });
  }
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(VERSION).then((cache) =>
      /* One missing file must not block the install. */
      Promise.all(SHELL.map((path) => cache.add(path).catch(() => null)))
    ).then(() => self.skipWaiting())
  );
});

async function purgeOldPodcastApiCache() {
  try {
    const cache = await caches.open(API_CACHE);
    const requests = await cache.keys();
    await Promise.all(requests.map((request) => {
      try {
        if (new URL(request.url).hostname === "itunes.apple.com") {
          return cache.delete(request);
        }
      } catch (error) {}
      return null;
    }));
  } catch (error) {}
}

self.addEventListener("activate", (event) => {
  const keep = [VERSION, MAP_CACHE, API_CACHE];
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => keep.indexOf(key) === -1)
        .map((key) => caches.delete(key))))
      .then(() => purgeOldPodcastApiCache())
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET" || request.headers.has("range")) return;

  const url = new URL(request.url);

  if (isMapHost(url)) {
    if (/\/style\.json$/i.test(url.pathname)) {
      event.respondWith(staleWhileRevalidate(request, event));
    } else {
      event.respondWith(cacheFirst(request));
    }
    return;
  }

  /* Only the radio directory is cached in Cache Storage. Podcast search
     responses already have a TTL-checked localStorage cache; keeping them
     out of Cache Storage avoids long-lived search terms and stale data. */
  if (isRadioApi(url)) {
    event.respondWith(networkFirstJson(request));
    return;
  }

  if (url.origin !== self.location.origin) return;

  /* Network-first for the site's own shell. A cache-first shell can pair an
     old stylesheet with a new page after a deploy (or during local editing),
     which looks like a broken view. The cache is only the offline fallback.
     MapLibre is cached on demand when the radio view loads it. */
  event.respondWith(
    caches.open(VERSION).then(async (cache) => {
      /* Cache the document under its path, not under a route hash. Otherwise
         every ?station= deep link would add another copy of index.html. */
      const cacheUrl = new URL(request.url);
      cacheUrl.hash = "";
      const cacheKey = cacheUrl.href;

      const fresh = await fetch(request, { cache: "no-cache" }).then(async (response) => {
        if (response && response.ok &&
            new URL(response.url).origin === self.location.origin) {
          await cache.put(cacheKey, response.clone());
          await trimCache(VERSION, 80);
        }
        return response;
      }).catch(() => null);
      if (fresh) return fresh;

      const cached = await cache.match(cacheKey, { ignoreSearch: true });
      if (cached) return cached;
      if (request.mode === "navigate") {
        const shell = await cache.match("index.html");
        if (shell) return shell;
      }
      return new Response("Offline", { status: 503, statusText: "Offline" });
    })
  );
});
