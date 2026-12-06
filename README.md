# MUZIC website

A centered landing page, a local-first web player and the privacy policy Play Console
needs — all in one hash-routed document. It takes its atmosphere from exoplan.io — a dark
stage, one wide green bloom, lots of air — and its bones from Zune / Windows Phone Metro:
thin oversized type, uppercase micro-labels, flat hairline tiles and a kinetic label strip.
A floating top pill that slides away on scroll, a bottom page switcher, a Metro tile
library, light parallax, one accent gradient (mint → cyan → blue), light/dark themes.

```
muzic-site/
├── index.html              single-page shell: home, player and privacy views
├── player.html             redirect to index.html#/player
├── privacy.html            redirect to index.html#/privacy  ← the URL Play Console needs
├── manifest.webmanifest    PWA manifest (square 192/512 icons)
├── sw.js                   offline shell cache
├── .nojekyll               keep GitHub Pages from running Jekyll
├── assets/
│   ├── style.css           design system + light/dark tokens + dormant ASCII styles
│   ├── player.css          Metro tile grid, now-playing dock and mini-player
│   ├── app.js              theme, top/bottom chrome, parallax, reveals
│   ├── router.js           hash router for #/ , #/player and #/privacy
│   ├── app-icon.png        192 px app logo
│   ├── app-icon-192.png    PWA icon
│   ├── app-icon-512.png    PWA icon (also maskable)
│   ├── og-card.png         social preview (1024×500)
│   └── player/
│       ├── store.js        IndexedDB library + playback-state persistence
│       ├── metadata.js     ID3v2 / MP4 / FLAC tag + cover reader
│       ├── library.js      file ingestion, dedupe, restore, object-URL lifecycle
│       ├── audio-engine.js queue, shuffle/repeat, Media Session bridge
│       ├── coverflow.js    size-aware tile grid, wheel-to-horizontal scrolling
│       └── player-app.js   page controller and DOM rendering
└── README.md
```

No build step and no dependencies. Open `index.html` in a browser to preview.
Everything except the app icon is text, with no external fonts, no framework and no
trackers.

The three views live in one document and are selected by the hash, so playback,
the library and the theme survive navigation. `player.html` and `privacy.html`
remain as tiny redirect stubs for old links and for the Play Console policy URL.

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
  home and privacy views keep the fixed mint/cyan chrome palette.
- Playback uses one `HTMLAudioElement`, a queue with shuffle and repeat modes, and
  the Media Session API for lock-screen / media-key metadata. Because the three
  views share the document, music keeps playing when you visit the home or privacy
  view; a compact mini-player appears there with play/pause and next.
- Object URLs for audio and cover blobs are revoked when the library is cleared.
  **Clear** removes the IndexedDB records as well.
- The theme is shared across views and open tabs through the `storage` event.

The page is split into a persistence layer, a metadata reader, a library model, a
playback engine, the cover-flow tile controller, a router and a page controller. Each module
uses classic deferred scripts under one `window.Muzic` namespace, so `file://`
previews still work and there is no bundler.

### Quick local preview

```bash
cd muzic-site
python3 -m http.server 8000
# open http://localhost:8000/           (home)
#      http://localhost:8000/#/player   (player)
#      http://localhost:8000/#/privacy  (policy)
```

IndexedDB is more reliable over `http://` than `file://`; use the local server when
testing that the library survives a reload.

## Chrome

- A pill floats 14 px from the top, centered, with the logo, Home, Player, Privacy and
  a theme toggle. It only exists while the page is at the top.
- Scrolling away slides it up and out, then a short icon-only page switcher rises from
  the bottom with Home, Player, Privacy and the theme toggle.
- Returning to the top slides the switcher away and restores the pill.
- The web player has no top bar at all; its bottom switcher is always visible, with the
  round now-playing dock sitting directly above it.
- When the mini-player appears on the home or privacy view, it sits above the bottom
  switcher instead of covering it.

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
  page, so the theme never drifts between home, player and privacy.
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
   `https://Lusan-senu.github.io/muzic-site/privacy.html` in Play Console and in the app's
   About screen.

## Publish free on GitHub Pages

1. On GitHub, create a **new public repository** named `muzic-site` (no README or
   license; this repository already has them).
2. Push this repository:

   ```bash
   git remote add origin https://github.com/Lusan-senu/muzic-site.git
   git branch -M main
   git push -u origin main
   ```

   Push the whole repository, not selected files: `manifest.webmanifest`, `sw.js`,
   `.nojekyll` and `assets/` are required for the PWA and the offline shell.
3. **Settings → Pages** → Source: *Deploy from a branch* → `main`, folder `/ (root)` → Save.
4. Wait 1–2 minutes, then open:
   - `https://Lusan-senu.github.io/muzic-site/`
   - `https://Lusan-senu.github.io/muzic-site/privacy.html` ← paste this in Play Console

Verify in a private window — it must load without logging in.

## Where the privacy URL goes

- Play Console → **App content → Privacy policy**
- Play Console → **Store presence → Store listing → Privacy policy**
- The app's own About screen (the Support & legal section)

## Notes

- The page has no open-source or GitHub links; the only external links are the Play Store
  download button (plus `mailto:` for contact).
- Features are flat cells on a 1 px hairline grid (3 → 2 → 1 columns) — no boxes, no
  shadows, no rounded cards.
- The hero has no decorative circles: just the green bloom, the type and the button.
- The ticker under the hero is the Metro-style label strip.
- The band is a rounded panel with the privacy link; the policy page reuses the same
  header, theme and parallax orbs.
- `prefers-reduced-motion` disables reveals and parallax.
- The policy prints cleanly: Ctrl+P gives a white page without navigation.
