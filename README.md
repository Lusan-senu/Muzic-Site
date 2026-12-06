# MUZIC website

A centered landing page, a local-first web player, an online radio room, the
privacy policy and the Terms of Service Play Console needs — all in one
hash-routed document. It takes
its atmosphere from exoplan.io — a dark stage, one wide green bloom, lots of
air — and its bones from Zune / Windows Phone Metro: thin oversized type,
uppercase micro-labels, flat hairline tiles and a kinetic label strip. A
floating top pill that slides away on scroll, a bottom page switcher, a Metro
tile library, light parallax, one accent gradient (mint → cyan → blue),
light/dark themes, and a dependency-free globe for live radio.

```
muzic-site/
├── index.html              single-page shell: home, player, radio, privacy, terms
├── player.html             redirect to index.html#/player
├── radio.html              redirect to index.html#/radio
├── privacy.html            redirect to index.html#/privacy  ← Play Console policy URL
├── terms.html              redirect to index.html#/terms    ← Play Console trader ToS URL
├── manifest.webmanifest    PWA manifest (square 192/512 icons, player/radio shortcuts)
├── sw.js                   offline shell cache
├── .nojekyll               keep GitHub Pages from running Jekyll
├── assets/
│   ├── style.css           design system + light/dark tokens + dormant ASCII styles
│   ├── player.css          Metro tile grid, now-playing dock and mini-player
│   ├── radio.css           full-screen map chrome, browse drawer, station sheets and live player
│   ├── app.js              theme, top/bottom chrome, parallax, reveals
│   ├── router.js           hash router for #/ , #/player, #/radio and #/privacy
│   ├── app-icon.png        192 px app logo
│   ├── app-icon-192.png    PWA icon
│   ├── app-icon-512.png    PWA icon (also maskable)
│   ├── og-card.png         social preview (1024×500)
│   ├── player/
│   │   ├── store.js        IndexedDB library + playback-state persistence
│   │   ├── metadata.js     ID3v2 / MP4 / FLAC tag + cover reader
│   │   ├── library.js      file ingestion, dedupe, restore, object-URL lifecycle
│   │   ├── audio-engine.js queue, shuffle/repeat, Media Session bridge
│   │   ├── coverflow.js    size-aware tile grid, wheel-to-horizontal scrolling
│   │   └── player-app.js   page controller and DOM rendering
│   ├── vendor/
│   │   ├── maplibre-gl.js  vendored MapLibre GL JS (BSD-3-Clause)
│   │   ├── maplibre-gl.css MapLibre control styling
│   │   └── maplibre-gl.LICENSE.txt
│   └── radio/
│       ├── radio-api.js    Radio Browser client: mirrors, validation, timeouts
│       ├── radio-store.js  favourites, recents and directory cache
│       ├── radio-time.js   station local time (state/country/longitude)
│       ├── radio-audio.js  live stream engine, queue, sleep timer, Media Session
│       ├── radio-globe.js  MapLibre globe: CARTO basemaps, dots, fly-to, auto-rotate
│       └── radio-app.js    radio page controller and DOM rendering
└── README.md
```

No build step and no dependencies. Open `index.html` in a browser to preview.
Everything except the app icon is text, with no external fonts, no framework and no
trackers.

The views live in one document and are selected by the hash, so playback,
the library, the theme and a live stream survive navigation. `player.html`,
`radio.html` and `privacy.html` remain as tiny redirect stubs for old links and
direct URLs.

## Web player

`index.html#/player` is a local-first music player. It reads files directly in the
browser; nothing is uploaded and there is no account or server.

- **Add files** uses a normal multi-file picker, which works on desktop, Android and
  iOS. **Add folder** uses the File System Access API on Chromium desktop and falls
  back to `webkitdirectory` elsewhere.
- Drag a selection or a folder onto the page to import it. Files are deduplicated by
  name, size and modification time.
- Tags are read without a library: ID3v2 for MP3, MP4 atoms for M4A/AAC and Vorbis
  comments plus pictures for FLAC. Everything else falls back to a cleaned filename
  and the parent folder name.
- **Folders are linked, not copied.** Add folder keeps a `FileSystemFileHandle` for
  each track in IndexedDB (`muzic-web`) along with lightweight metadata and a small
  cover thumbnail. The audio bytes never enter browser storage, so a 10 GB folder does
  not cost another 10 GB of disk. Chrome may ask once for read permission after a
  reload; the original files are opened directly from where they live.
- Add files and drag-and-drop cannot give the page a durable handle, so those tracks
  are session-only. They are never copied into IndexedDB either.
- Database version 3 drops the old v2 records that stored whole audio blobs, and
  reclaims that space when the player is next opened.
- The library is a Metro-style tile field: large and small square covers flow in columns
  with the song title and artist over a gradient inside each tile. The mouse wheel over
  the grid pans it right-to-left; trackpad, touch, ←/→ and Home/End also work. Clicking a
  tile plays it.
- On the player page the chrome is Material 3 Expressive: tonal rounded surfaces,
  springy motion and a colour palette sampled from the current album artwork. The
  home, radio and privacy views keep the fixed mint/cyan chrome palette.
- Playback uses one `HTMLAudioElement`, a queue with shuffle and repeat modes, and
  the Media Session API for lock-screen / media-key metadata. Because the four
  views share the document, music keeps playing when you visit the home or privacy
  view; a compact mini-player appears there with play/pause and next. Opening the
  radio page pauses local music so the two audio outputs never overlap.
- Object URLs for audio and cover blobs are revoked when the library is cleared.
  **Clear** removes the IndexedDB records as well.
- The theme is shared across views and open tabs through the `storage` event.

The page is split into a persistence layer, a metadata reader, a library model, a
playback engine, the cover-flow tile controller, a router and a page controller. Each module
uses classic deferred scripts under one `window.Muzic` namespace, so `file://`
previews still work and there is no bundler.

## Live radio

`index.html#/radio` is a full radio room built on the public
[Radio Browser](https://www.radio-browser.info/) directory. It mirrors the Android
radio screen's feature set and adds web-specific sharing and a persistent
transport.

- **A real globe with street maps.** The page is a full-viewport MapLibre GL
  globe on the CARTO Dark Matter (dark) / Positron (light) basemaps, the same
  setup as the Android radio screen. It starts at `[0, 20]`, zoom `1.5`; drag,
  wheel/pinch and double-click zoom down to street level. The most-clicked
  geo-tagged stations are dots; favourite and selected stations get their own
  colour and the selected station pulses. Click a dot to fly in and open the
  station sheet. Auto-rotation pauses on touch/scroll and resumes at globe zoom.
- **Minimal chrome.** The map fills the page. A floating glass bar holds the
  search field and Browse/Surprise actions; the Discover, Favourites and Search
  lists live in a drawer that stays closed until you ask for it. Map zoom/reset
  controls and the OpenStreetMap/CARTO credit sit over the globe.
- **Discover** shows popular stations, six genre collections and four country
  collections, then browse chips for genres, countries and languages. Every
  browse chip opens a filtered search.
- **Favourites** and **recently played** are kept in `localStorage`, on this
  device only. Up to 300 favourites and 40 recents are stored as validated
  station snapshots.
- **Search** runs against the directory with a 450 ms debounce. It supports a
  free-text query plus country, genre and language from browse, and filters for
  online-only, HTTPS-only, minimum bitrate and codec. Sort by popularity, A–Z or
  votes. Active filters are removable chips.
- **Station sheet** shows the logo, place, local time, codec, bitrate, HLS and
  online/HTTPS state, tags, votes and plays. Play/pause, favourite, stop, retry,
  sleep timer, the station's own website, native share and a deep link are all
  available.
- **Persistent live player** sits above the bottom switcher on every view while
  radio is active. It has previous/next through the current queue, play/pause,
  stop, retry, buffering, a volume slider with mute, and a sleep timer
  (15–90 minutes). Starting a radio station pauses local music; opening the web
  player pauses the radio, so the two outputs never layer.
- **Media Session** publishes the station name, place and favicon, so lock-screen
  and keyboard media keys work.
- **Deep links** look like `#/radio?station=<stationuuid>` and open the station
  sheet. The hash is updated with `history.replaceState` while a station is
  selected so copying the address is enough to share it.

### How radio stays secure

The site is public and static, so every request leaves from the visitor's
browser. The radio code is written for that:

- The API host is allowlisted and HTTPS-only (`*.api.radio-browser.info`); the
  directory is reached through a mirror list with timeouts and retries, never a
  hard-coded single server.
- MapLibre is vendored locally (no runtime CDN script); the basemap style, vector
  tiles, glyphs and sprites come from CARTO over HTTPS (`*.basemaps.cartocdn.com`)
  with OpenStreetMap/CARTO attribution shown on the page.
- Station names, tags and every other directory field are rendered with
  `textContent`, never `innerHTML`. Stored snapshots are re-validated on read.
- Only `http:`/`https:` stream, logo and homepage URLs are accepted. Logos are
  upgraded to HTTPS and use `referrerpolicy="no-referrer"`; external website
  links open with `noopener noreferrer`.
- Streams are always tried over HTTPS. Browsers refuse mixed-content audio on an
  HTTPS page, so an HTTP-only station is explained rather than silently failing.
- `index.html` sends a Content-Security-Policy that limits scripts/styles/images
  and media to the site, HTTPS, the Radio Browser API and CARTO's map hosts, plus
  a `no-referrer` policy. MapLibre's worker is restricted to `self` and `blob:`.
- Favourites and recents never leave the browser. Playing a station contacts
  Radio Browser (for the directory and a click count) and the station's own
  server (for audio and artwork). The privacy policy lists both.

The radio page is split the same way as the player: a network client, a local
store, a time-zone helper, a stream engine, a MapLibre globe wrapper and a page
controller. No frameworks, no bundler, no API keys and no server.

### Quick local preview

```bash
cd muzic-site
python3 -m http.server 8000
# open http://localhost:8000/           (home)
#      http://localhost:8000/#/player   (player)
#      http://localhost:8000/#/radio    (live radio)
#      http://localhost:8000/#/privacy  (policy)
```

IndexedDB is more reliable over `http://` than `file://`; use the local server when
testing that the library survives a reload. The radio directory also needs a
network connection for its first load; afterwards the small directory responses
are cached in `localStorage` for a few hours.

## Chrome

- A pill floats 14 px from the top, centered, with the logo, Home, Player, Radio,
  Privacy and a theme toggle. It only exists while the page is at the top.
- Scrolling away slides it up and out, then a short icon-only page switcher rises from
  the bottom with Home, Player, Radio, Privacy and the theme toggle.
- Returning to the top slides the switcher away and restores the pill.
- The web player and live radio pages have no top bar at all; their bottom
  switchers are always visible.
- On radio, the live transport sits directly above that switcher. The web
  player's now-playing dock and the radio transport are never shown together:
  starting one pauses the other.
- When the local mini-player appears on the home or privacy view, it sits above the bottom
  switcher instead of covering it. Navigating to radio pauses local music first.

## Parallax

`app.js` writes the scroll position to `--sy` on `<html>`; elements with
`data-parallax` read it:

```html
<span class="ring ring-1" data-parallax style="--speed:0.20"></span>
```

The value is multiplied by the scroll offset: positive speeds make a layer lag behind
the page, negative speeds drift the other way. The background orbs and the hero copy use
different speeds for depth. `prefers-reduced-motion` turns it all off.

## Light / dark

- Theme is chosen in an inline script before first paint, so there is no flash.
- Saved choice → OS `prefers-color-scheme` → dark.
- The sun/moon button stores the choice in `localStorage` (`muzic-theme`); the OS is
  followed only until the visitor picks one.
- A `storage` listener applies the choice in every open tab and every standalone
  page, so the theme never drifts between home, player, radio and privacy.
- `<meta name="theme-color">` is updated for the mobile browser chrome.

## The ASCII headset is disabled (code kept)

The rotating ASCII turntable is not loaded (it cost ~485 KB of frames). The dormant
renderer remains in `assets/app.js` and the styles at the bottom of `assets/style.css`;
the frame data is not part of this repository.

## Before publishing

The policy already uses `themuzicapp@gmail.com`, and the app no longer declares location
or All-files access, so those older checklist items are done.

1. **Download button.** Until the first Play release the hero shows a non-clickable
   “Coming soon on Google Play” pill. Once the store page is live, replace the `btn-soon`
   span in `index.html` with an anchor to
   `https://play.google.com/store/apps/details?id=com.muzic.player`.
2. **Privacy URL.** After publishing, use
   `https://Lusan-senu.github.io/Muzic-Site/privacy.html` in Play Console and in the app's
   About screen.

## Publish free on GitHub Pages

1. On GitHub, create a **new public repository** named `Muzic-Site` (no README or
   license; this repository already has them).
2. Push this repository:

   ```bash
   git remote add origin https://github.com/Lusan-senu/Muzic-Site.git
   git branch -M main
   git push -u origin main
   ```

   Push the whole repository, not selected files: `manifest.webmanifest`, `sw.js`,
   `.nojekyll` and `assets/` are required for the PWA and the offline shell.
3. **Settings → Pages** → Source: *Deploy from a branch* → `main`, folder `/ (root)` → Save.
4. Wait 1–2 minutes, then open:
   - `https://Lusan-senu.github.io/Muzic-Site/`
   - `https://Lusan-senu.github.io/Muzic-Site/privacy.html` ← paste this in Play Console

Verify in a private window — it must load without logging in.

## Where the privacy URL goes

- Play Console → **App content → Privacy policy**
- Play Console → **Store presence → Store listing → Privacy policy**
- Play Console → **Trader status → Terms of Service**:
  `https://lusan-senu.github.io/Muzic-Site/terms.html`
- The app's own About screen (the Support & legal section)

## Notes

- The page has no open-source or GitHub links; the only external links are the Play Store
  download button (plus `mailto:` for contact), Radio Browser attribution and a
  station's own website when you open its sheet.
- Radio station data is public domain from Radio Browser; station streams, logos
  and websites remain the property of their broadcasters. The globe uses CARTO
  basemaps with OpenStreetMap data; both are credited on the page and handle the
  request under their own policies. MapLibre GL JS is vendored under
  BSD-3-Clause.
- Features are flat cells on a 1 px hairline grid (3 → 2 → 1 columns) — no boxes, no
  shadows, no rounded cards.
- The hero has no decorative circles: just the green bloom, the type and the button.
- The ticker under the hero is the Metro-style label strip.
- The band is a rounded panel with the privacy link; the policy page reuses the same
  header, theme and parallax orbs.
- `prefers-reduced-motion` disables reveals and parallax.
- The policy prints cleanly: Ctrl+P gives a white page without navigation.
