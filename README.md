<p align="center">
  <img src="assets/og-card.png" alt="MUZIC — your music, your way" width="820">
</p>

<h1 align="center">MUZIC</h1>

<p align="center">
  <strong>A private, local-first Android music player — and a matching static web site with a local player, a full-screen podcast room and a live-radio globe.</strong>
</p>

<p align="center">
  <a href="https://Lusan-senu.github.io/Muzic-Site/">Live site</a> ·
  <a href="https://Lusan-senu.github.io/Muzic-Site/#/player">Web player</a> ·
  <a href="https://Lusan-senu.github.io/Muzic-Site/#/podcast">Podcasts</a> ·
  <a href="https://Lusan-senu.github.io/Muzic-Site/#/radio">Live radio</a> ·
  <a href="https://Lusan-senu.github.io/Muzic-Site/#/privacy">Privacy</a> ·
  <a href="https://Lusan-senu.github.io/Muzic-Site/#/terms">Terms</a>
</p>

MUZIC plays the music already on your device. The site is plain HTML, CSS and JavaScript: no build step, no framework, no account, no ads and no analytics SDKs. The web player keeps your files on your disk; the podcast room follows shows and searches episodes through Apple Podcasts; the radio room puts live stations on a real, zoomable world map.

> The Android app is still in development. The web player and live radio are live now.

## What is live

The site is one hash-routed document, so the theme and playback survive navigation. These six routes are available:

| Route | Page | What it does |
| --- | --- | --- |
| [`#/`](https://Lusan-senu.github.io/Muzic-Site/) | **Home** | Introduces MUZIC and links to the player, podcasts, radio and legal pages. |
| [`#/player`](https://Lusan-senu.github.io/Muzic-Site/#/player) | **Web player** | Plays local audio files in the browser. Nothing is uploaded. |
| [`#/podcast`](https://Lusan-senu.github.io/Muzic-Site/#/podcast) | **Podcasts** | Full-screen Metro podcast player with live Apple Podcasts search, follows, queue, history and progress. |
| [`#/radio`](https://Lusan-senu.github.io/Muzic-Site/#/radio) | **Live radio** | Full-screen MapLibre globe with CARTO basemaps and the Radio Browser directory. |
| [`#/privacy`](https://Lusan-senu.github.io/Muzic-Site/#/privacy) | **Privacy policy** | How the app and site handle data, permissions and third-party services. |
| [`#/terms`](https://Lusan-senu.github.io/Muzic-Site/#/terms) | **Terms of Service** | The rules for using MUZIC, including the trial and one-time unlock. |

[`player.html`](player.html), [`podcast.html`](podcast.html), [`radio.html`](radio.html), [`privacy.html`](privacy.html) and [`terms.html`](terms.html) are small redirect stubs so older and direct URLs keep working.

## Highlights

- **Private by default.** No account, no ads and no analytics SDKs. There is no MUZIC server that stores your library.
- **Local-only web player.** Pick files or link a folder and playback happens in your browser. Audio is never uploaded, and folder linking uses the File System Access API where available so tracks are read in place instead of copied into browser storage.
- **Metadata without extra services.** The player reads ID3v2, MP4 and FLAC tags and cover art locally, falls back to clean filenames, and keeps a lightweight library index in IndexedDB. Search, shuffle/repeat, likes, drag-and-drop and Media Session controls are included.
- **Metro meets Material 3 Expressive.** Oversized type, flat tiles, a kinetic label strip and a colour palette sampled from album artwork, with a light/dark theme that follows you across views and tabs.
- **A player that folds as you scroll.** The coverflow compresses into a floating top strip as the page settles into a full-height artist shelf. Artists live in a book-spine strip: every card keeps its vertical name and number, one opens into a sheet with a square-only album mosaic, its tracks and a short Wikipedia summary, and vertical wheel over the cards browses the rest of the shelf sideways. The now-playing dock morphs down to its transport keys and keeps floating.
- **A real radio globe.** Drag, scroll and zoom from the whole planet down to street level. Station dots, favourites, search, genre/country/language filters, recents, a sleep timer, volume/mute, media keys, native share, copy-link and station deep links are all built in.
- **A complete podcast room.** A Metro/Zune-inspired full-screen player with cascading folder tabs, a curated shelf and live Apple Podcasts search. Follow shows, search shows and episodes, open a full show page, build an up-next queue, like episodes, keep history with resume points, create playlists, export and import subscriptions as OPML, and play with 0.8×–2.5× speed, 15/30-second skips, volume, a fading sleep timer, media-key support and deep links to shows and episodes. An episode action sheet covers play-next, queue, playlists, likes, played state, sharing and show pages.
- **Smarter without a server.** A Daily Mix, "Because you listened to…" recommendations, in-progress resume, short listens, per-show episode search/sort, local library search and private listening insights are computed entirely on-device. No behavioural data is uploaded to a MUZIC server; the only directory requests are the searches and titles the visitor explicitly asks for.
- **One audio source at a time.** Starting a radio station pauses local music; opening the web player pauses the radio; starting a podcast pauses both. The three outputs never layer.
- **Installable shell, honest offline.** A web app manifest and network-first service worker keep the shell current and fall back to its cache when the connection drops. They never cache audio: local tracks come from your disk, and podcasts and radio need the network.

## How podcasts work

**Directory.** Shows and episodes come from the public [Apple Podcasts search API](https://performance-partners.apple.com/search-api) (`itunes.apple.com`) which is keyless and sends CORS headers for browsers. Show search, episode search and show lookups happen directly from the visitor's browser. The curated seed in [`assets/podcast/podcast-seed.json`](assets/podcast/podcast-seed.json) is generated from the same public API and is replaced on demand by live results.

**Playback.** Episode audio streams directly from the publisher's CDN. There is no MUZIC proxy. Progress is saved every few seconds and on pause, so an interrupted episode resumes where it stopped. The queue, likes, follows, history, sleep timer and playback speed are local state; nothing is posted to a MUZIC server.

**Interface.** The room opens on **Home**. Two stacked folder tabs — Discover and Library — rise from the bottom; choosing one pulls a full-screen folder page up over Home, with its own folder-tab strip at the top (Home, Discover, Library) so the sections, and the way back, are always one tap away. Discover searches the live directory or **My library** (which never makes a network request) and browses categories. Library holds subscriptions, the queue, **playlists**, history, liked episodes, listening insights and settings. An episode action sheet covers play-next, queue, playlists, likes, played state, sharing and the show page. A show page supports episode search, sorting and unplayed filters. The now-playing page carries notes, queue, speed, sleep fade and a volume slider, and the mini player follows you into folder pages.

**Deep links.** `#/podcast?show=SHOW_ID` opens a show and `#/podcast?episode=EPISODE_ID&show=SHOW_ID` loads a shared episode paused at its saved position.

## How the radio works

**Directory.** Stations come from the public [Radio Browser](https://www.radio-browser.info/) directory. There is no API key, no account and no proxy. The browser contacts a Radio Browser mirror over HTTPS, with alternative mirrors and timeouts if one is unavailable.

**Map.** The globe is [MapLibre GL JS](https://maplibre.org/) using CARTO Dark Matter (dark theme) and Positron (light theme) styles, built on OpenStreetMap data. The map starts as a globe and reveals street-level detail as you zoom in. OpenStreetMap and CARTO attribution is shown on the map. MapLibre is vendored in [`assets/vendor/`](assets/vendor/), so there is no runtime CDN script.

**Streams.** On the HTTPS site, stream URLs are upgraded from HTTP to HTTPS before playback because browsers block mixed-content audio. Some stations only publish plain HTTP; those are reported clearly instead of failing silently, and the search filters include an HTTPS-only option.

**Privacy.** Requests go directly from the visitor's browser, not through a MUZIC server. Loading the radio room contacts Radio Browser (directory) and CARTO/OpenStreetMap hosts (map styles, tiles, glyphs and sprites). Choosing a station contacts that station's stream and logo host, and opening its website or homepage link contacts the broadcaster. Those providers see the visitor's IP address and normal request metadata under their own policies. Favourites, recents and volume stay in local browser storage.

## Project structure

```text
.
├── index.html                  single-page shell for all six views
├── player.html                 redirect to index.html#/player
├── podcast.html                redirect to index.html#/podcast
├── radio.html                  redirect to index.html#/radio
├── privacy.html                redirect to index.html#/privacy
├── terms.html                  redirect to index.html#/terms
├── manifest.webmanifest        PWA manifest, icons and player/radio shortcuts
├── sw.js                       offline shell cache; audio is never cached
├── SECURITY.md                 local-data inventory, third parties and disclosure
├── .nojekyll                   keep GitHub Pages from running Jekyll
├── assets/
│   ├── style.css               design system, light/dark tokens, home page
│   ├── player.css              player layout, coverflow, now-playing dock
│   ├── radio.css               full-screen map chrome, drawer, sheets, transport
│   ├── podcast.css             Metro podcast shell, folder tabs, sheets, player
│   ├── app.js                  theme, header, parallax, reveals
│   ├── boot-head.js            pre-paint theme, js marker, radio hints
│   ├── boot-end.js             skip link and service-worker registration
│   ├── router.js               hash router for all six routes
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
│   │   ├── artists.js          book-spine artist shelf, square album mosaic and Wikipedia notes
│   │   └── player-app.js       player page controller and rendering
│   ├── radio/
│   │   ├── radio-api.js        Radio Browser client, mirrors, validation
│   │   ├── radio-store.js      favourites, recents and directory cache
│   │   ├── radio-time.js       station local time
│   │   ├── radio-audio.js      stream engine, volume, sleep timer, Media Session
│   │   ├── radio-globe.js      MapLibre globe, CARTO styles, station dots
│   │   └── radio-app.js        radio page controller and rendering
│   ├── podcast/
│   │   ├── podcast-api.js      Apple Podcasts client, validation, local cache
│   │   ├── podcast-store.js    follows, likes, queue, playlists, history, insights, OPML
│   │   ├── podcast-audio.js    episode engine, queue, speed, sleep fade, Media Session
│   │   ├── podcast-app.js      podcast page controller, actions, playlists, mixes
│   │   └── podcast-seed.json   curated starter shelf with recent episodes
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
http://localhost:8000/#/podcast  podcasts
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

See [`SECURITY.md`](SECURITY.md) for the full local-data inventory, third-party
request list and vulnerability-reporting process.

- **Public and static.** The repository contains no server code, database, secrets or API keys. Everything visitors see is served from GitHub Pages.
- **Content Security Policy.** [`index.html`](index.html) sets a CSP that restricts scripts to same-origin files, blocks inline event handlers and frames, limits styles, allows images and media from local, `data:`, `blob:` and HTTPS sources, and allows connections only to the Apple Podcasts search API, Radio Browser mirrors, CARTO basemap hosts and Wikipedia for optional artist summaries. MapLibre's worker is restricted to `self` and `blob:`. Boot scripts are external, so `script-src` no longer needs `'unsafe-inline'`; the remaining `style-src 'unsafe-inline'` covers a few static presentation variables.
- **Vendored map engine.** MapLibre GL JS is served from this site, not a third-party CDN. Its BSD-3-Clause license is included at [`assets/vendor/maplibre-gl.LICENSE.txt`](assets/vendor/maplibre-gl.LICENSE.txt).
- **Allowlisted hosts.** Apple Podcasts lookups, the Radio Browser host pattern and CARTO map hosts are validated over HTTPS. Station fields and podcast metadata are treated as untrusted text, audio is restricted to HTTPS, and artwork/logo URLs are upgraded to HTTPS where possible.
- **Local browser storage.** The local player keeps library metadata, cover thumbnails and file handles in IndexedDB (`muzic-web`); audio bytes are not copied there. Theme, liked tracks, radio favourites (up to 300), recents (up to 40) and radio volume are kept in `localStorage`. Podcast follows (up to 200), queue (up to 100), liked episodes (up to 500), playlists (up to 24, 120 episodes each), listening history (up to 120), progress, recent searches and settings are kept under the `muzic-podcast:v1:` prefix. Normalised directory responses are cached under `muzic-podcast-api:v1:` for one hour (search) or six hours (episode lookups) and can be cleared from Settings. The service worker does not cache podcast API responses or episode audio.
- **No uploads.** Local audio never leaves the browser. The service worker caches only same-origin shell files and bypasses ranged audio requests, so it does not store music, podcasts or radio streams.
- **Third-party requests are visible.** Podcast search and metadata contact Apple Podcasts; podcast artwork comes from Apple's image hosts and episode audio from the publisher's delivery chain. Some publishers route audio through ad/analytics redirect hosts such as Podtrac, Spotify/Megaphone and Acast; those hosts see your IP address and normal request metadata. MUZIC does not add identifiers or local data to those requests. Radio playback contacts the directory, map providers and the selected station directly. Opening an artist card asks Wikipedia for a short public biography; the artist name is the only information sent. There is no MUZIC proxy to hide or log those requests.
- **Importing and clearing.** An OPML file is read locally; up to 12 show titles are sent to Apple Podcasts to look up the shows, and the file itself is never uploaded. Settings can clear the directory cache, recent searches, OPML import data and all podcast state. Clearing searches or resetting all data also purges any older podcast entries left in the service-worker cache.

## Credits and licensing

- **MapLibre GL JS** — BSD-3-Clause. The vendored build and license are in `assets/vendor/`.
- **CARTO basemaps** — Dark Matter and Positron styles, built on **OpenStreetMap** data. Attribution is displayed on the radio map; use of the tiles and data is subject to CARTO's and OpenStreetMap's terms.
- **Radio Browser** — public-domain station directory data. Station streams, logos, names and websites remain the property of their broadcasters and are used only when a visitor chooses to play or open them.
- **Apple Podcasts** — show and episode metadata is read through Apple's public search API. Podcast artwork, show notes and audio remain the property of Apple and the publishers; they are fetched only when a visitor searches, opens or plays something.
- **MUZIC branding** — the name, wordmark, app icon, `og-card.png` and site design are project branding. The repository does not grant a separate open-source license for the MUZIC name or artwork.

## Status and roadmap

**Live now:** the home page, local web player, full-screen podcasts, full-screen live radio and the privacy and terms pages, all installable as a PWA.

**Android:** MUZIC is in active development. A Google Play release is coming soon; the site currently shows a non-clickable “Coming soon on Google Play” label, and this repository does not contain an APK or a downloadable Android build.

**Next:** publish the Android app on Google Play. The Play Store listing will be at [play.google.com/store/apps/details?id=com.muzic.player](https://play.google.com/store/apps/details?id=com.muzic.player) once the release is available.
