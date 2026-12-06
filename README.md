<p align="center">
  <img src="assets/og-card.png" alt="MUZIC — your music, your way" width="820">
</p>

<h1 align="center">MUZIC</h1>

<p align="center">
  <strong>A private, local-first Android music player — and a matching static web site with a local player and a full-screen live-radio globe.</strong>
</p>

<p align="center">
  <a href="https://Lusan-senu.github.io/Muzic-Site/">Live site</a> ·
  <a href="https://Lusan-senu.github.io/Muzic-Site/#/player">Web player</a> ·
  <a href="https://Lusan-senu.github.io/Muzic-Site/#/radio">Live radio</a> ·
  <a href="https://Lusan-senu.github.io/Muzic-Site/#/privacy">Privacy</a> ·
  <a href="https://Lusan-senu.github.io/Muzic-Site/#/terms">Terms</a>
</p>

MUZIC plays the music already on your device. The site is plain HTML, CSS and JavaScript: no build step, no framework, no account, no ads and no analytics SDKs. The web player keeps your files on your disk; the radio room puts live stations on a real, zoomable world map.

> The Android app is still in development. The web player and live radio are live now.

## What is live

The site is one hash-routed document, so the theme and playback survive navigation. These five routes are available:

| Route | Page | What it does |
| --- | --- | --- |
| [`#/`](https://Lusan-senu.github.io/Muzic-Site/) | **Home** | Introduces MUZIC and links to the player, radio and legal pages. |
| [`#/player`](https://Lusan-senu.github.io/Muzic-Site/#/player) | **Web player** | Plays local audio files in the browser. Nothing is uploaded. |
| [`#/radio`](https://Lusan-senu.github.io/Muzic-Site/#/radio) | **Live radio** | Full-screen MapLibre globe with CARTO basemaps and the Radio Browser directory. |
| [`#/privacy`](https://Lusan-senu.github.io/Muzic-Site/#/privacy) | **Privacy policy** | How the app and site handle data, permissions and third-party services. |
| [`#/terms`](https://Lusan-senu.github.io/Muzic-Site/#/terms) | **Terms of Service** | The rules for using MUZIC, including the trial and one-time unlock. |

[`player.html`](player.html), [`radio.html`](radio.html), [`privacy.html`](privacy.html) and [`terms.html`](terms.html) are small redirect stubs so older and direct URLs keep working.

## Highlights

- **Private by default.** No account, no ads and no analytics SDKs. There is no MUZIC server that stores your library.
- **Local-only web player.** Pick files or link a folder and playback happens in your browser. Audio is never uploaded, and folder linking uses the File System Access API where available so tracks are read in place instead of copied into browser storage.
- **Metadata without extra services.** The player reads ID3v2, MP4 and FLAC tags and cover art locally, falls back to clean filenames, and keeps a lightweight library index in IndexedDB. Search, shuffle/repeat, likes, drag-and-drop and Media Session controls are included.
- **Metro meets Material 3 Expressive.** Oversized type, flat tiles, a kinetic label strip and a colour palette sampled from album artwork, with a light/dark theme that follows you across views and tabs.
- **A real radio globe.** Drag, scroll and zoom from the whole planet down to street level. Station dots, favourites, search, genre/country/language filters, recents, a sleep timer, volume/mute, media keys, native share, copy-link and station deep links are all built in.
- **One audio source at a time.** Starting a radio station pauses local music; opening the web player pauses the radio. The two outputs never layer.
- **Installable shell, honest offline.** A web app manifest and service worker cache the site's own files so the shell opens without a connection. They never cache audio: local tracks come from your disk and radio needs the network.

## How the radio works

**Directory.** Stations come from the public [Radio Browser](https://www.radio-browser.info/) directory. There is no API key, no account and no proxy. The browser contacts a Radio Browser mirror over HTTPS, with alternative mirrors and timeouts if one is unavailable.

**Map.** The globe is [MapLibre GL JS](https://maplibre.org/) using CARTO Dark Matter (dark theme) and Positron (light theme) styles, built on OpenStreetMap data. The map starts as a globe and reveals street-level detail as you zoom in. OpenStreetMap and CARTO attribution is shown on the map. MapLibre is vendored in [`assets/vendor/`](assets/vendor/), so there is no runtime CDN script.

**Streams.** On the HTTPS site, stream URLs are upgraded from HTTP to HTTPS before playback because browsers block mixed-content audio. Some stations only publish plain HTTP; those are reported clearly instead of failing silently, and the search filters include an HTTPS-only option.

**Privacy.** Requests go directly from the visitor's browser, not through a MUZIC server. Loading the radio room contacts Radio Browser (directory) and CARTO/OpenStreetMap hosts (map styles, tiles, glyphs and sprites). Choosing a station contacts that station's stream and logo host, and opening its website or homepage link contacts the broadcaster. Those providers see the visitor's IP address and normal request metadata under their own policies. Favourites, recents and volume stay in local browser storage.

## Project structure

```text
.
├── index.html                  single-page shell for all five views
├── player.html                 redirect to index.html#/player
├── radio.html                  redirect to index.html#/radio
├── privacy.html                redirect to index.html#/privacy
├── terms.html                  redirect to index.html#/terms
├── manifest.webmanifest        PWA manifest, icons and player/radio shortcuts
├── sw.js                       offline shell cache; audio is never cached
├── .nojekyll                   keep GitHub Pages from running Jekyll
├── assets/
│   ├── style.css               design system, light/dark tokens, home page
│   ├── player.css              player layout, coverflow, now-playing dock
│   ├── radio.css               full-screen map chrome, drawer, sheets, transport
│   ├── app.js                  theme, header, parallax, reveals
│   ├── router.js               hash router for all five routes
│   ├── app-icon.png            site icon
│   ├── app-icon-192.png        PWA icon
│   ├── app-icon-512.png        PWA icon
│   ├── app-icon-maskable-512.png
│   ├── og-card.png             social preview card used above
│   ├── player/
│   │   ├── store.js            IndexedDB library and playback state
│   │   ├── metadata.js         ID3v2/MP4/FLAC tag and cover reader
│   │   ├── library.js          import, dedupe, restore, file handles
│   │   ├── audio-engine.js     queue, shuffle/repeat, Media Session
│   │   ├── coverflow.js        cover shelf, wheel and drag navigation
│   │   └── player-app.js       player page controller and rendering
│   ├── radio/
│   │   ├── radio-api.js        Radio Browser client, mirrors, validation
│   │   ├── radio-store.js      favourites, recents and directory cache
│   │   ├── radio-time.js       station local time
│   │   ├── radio-audio.js      stream engine, volume, sleep timer, Media Session
│   │   ├── radio-globe.js      MapLibre globe, CARTO styles, station dots
│   │   └── radio-app.js        radio page controller and rendering
│   └── vendor/
│       ├── maplibre-gl.js      vendored MapLibre GL JS
│       ├── maplibre-gl.css     MapLibre control styling
│       └── maplibre-gl.LICENSE.txt
└── README.md
```

## Run locally

From the repository root:

```bash
python3 -m http.server 8000
```

Then open:

```text
http://localhost:8000/           home
http://localhost:8000/#/player   web player
http://localhost:8000/#/radio    live radio
http://localhost:8000/#/privacy  privacy policy
http://localhost:8000/#/terms    Terms of Service
```

Use the local server rather than opening [`index.html`](index.html) as a `file://` URL: IndexedDB and saved File System Access handles are more reliable over HTTP, and the service worker only registers on `http:` or `https:`. The radio room needs a network connection for the directory, map tiles and streams on first use; the shell itself can open from the service-worker cache afterwards.

## Deploy on GitHub Pages

The repository is [Lusan-senu/Muzic-Site](https://github.com/Lusan-senu/Muzic-Site). There is no build step, so the repository root is the published site.

1. Push the site to the `main` branch.
2. In the repository, open **Settings → Pages**.
3. Under **Build and deployment**, choose **Deploy from a branch**.
4. Select branch **`main`** and folder **`/ (root)`**, then **Save**.
5. Wait a minute or two for the deployment, then open:

- Home: <https://Lusan-senu.github.io/Muzic-Site/>
- Privacy page: <https://Lusan-senu.github.io/Muzic-Site/privacy.html>
- Terms page: <https://Lusan-senu.github.io/Muzic-Site/terms.html>

The legal `.html` files redirect to the corresponding hash routes. Keep [`.nojekyll`](.nojekyll), [`manifest.webmanifest`](manifest.webmanifest), [`sw.js`](sw.js) and the [`assets/`](assets/) folder at the repository root so the PWA and offline shell continue to work.

## Privacy and security

- **Public and static.** The repository contains no server code, database, secrets or API keys. Everything visitors see is served from GitHub Pages.
- **Content Security Policy.** [`index.html`](index.html) sets a CSP that restricts scripts and styles, limits images and media to local files, `data:`, `blob:` and HTTPS sources, and allows connections only to Radio Browser mirrors and CARTO basemap hosts. MapLibre's worker is restricted to `self` and `blob:`.
- **Vendored map engine.** MapLibre GL JS is served from this site, not a third-party CDN. Its BSD-3-Clause license is included at [`assets/vendor/maplibre-gl.LICENSE.txt`](assets/vendor/maplibre-gl.LICENSE.txt).
- **Allowlisted hosts.** The Radio Browser host pattern and CARTO map hosts are validated over HTTPS. Station fields are treated as untrusted text, URLs are limited to `http(s)`, and logos are upgraded to HTTPS where possible.
- **Local browser storage.** The local player keeps library metadata, cover thumbnails and file handles in IndexedDB (`muzic-web`); audio bytes are not copied there. Theme, liked tracks, radio favourites (up to 300), recents (up to 40) and radio volume are kept in `localStorage`.
- **No uploads.** Local audio never leaves the browser. The service worker caches only same-origin shell files and bypasses ranged audio requests, so it does not store music or radio streams.
- **Third-party requests are visible.** Radio playback contacts the directory, map providers and the selected station directly. There is no MUZIC proxy to hide or log those requests.

## Credits and licensing

- **MapLibre GL JS** — BSD-3-Clause. The vendored build and license are in `assets/vendor/`.
- **CARTO basemaps** — Dark Matter and Positron styles, built on **OpenStreetMap** data. Attribution is displayed on the radio map; use of the tiles and data is subject to CARTO's and OpenStreetMap's terms.
- **Radio Browser** — public-domain station directory data. Station streams, logos, names and websites remain the property of their broadcasters and are used only when a visitor chooses to play or open them.
- **MUZIC branding** — the name, wordmark, app icon, `og-card.png` and site design are project branding. The repository does not grant a separate open-source license for the MUZIC name or artwork.

## Status and roadmap

**Live now:** the home page, local web player, full-screen live radio and the privacy and terms pages, all installable as a PWA.

**Android:** MUZIC is in active development. A Google Play release is coming soon; the site currently shows a non-clickable “Coming soon on Google Play” label, and this repository does not contain an APK or a downloadable Android build.

**Next:** publish the Android app on Google Play. The Play Store listing will be at [play.google.com/store/apps/details?id=com.muzic.player](https://play.google.com/store/apps/details?id=com.muzic.player) once the release is available.
