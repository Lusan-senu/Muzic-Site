# Security and privacy

MUZIC is a static, open-source site. It has no server, accounts, API keys or
database. This document describes what the podcast room stores locally, which
third parties it contacts, and how to report a security issue.

## Reporting a vulnerability

Email **themuzicapp@gmail.com** with enough detail to reproduce the issue. Please
do not publish a working exploit before we have had a chance to respond. This is
a small project, so there is no paid bounty programme.

## Design

- All pages and scripts are served from the same origin. There is no MUZIC
  analytics, tracker, advertising SDK, external font or third-party script.
- Fetched show and episode text is inserted with DOM text APIs, never
  `innerHTML`. External URLs are restricted to HTTPS.
- The site's Content Security Policy allows same-origin scripts only, blocks
  inline event handlers and frames, and limits network connections to the
  services the features actually use.
- Podcast audio is streamed directly from the publisher. Episode files are not
  uploaded to, proxied through, or cached by MUZIC.
- The service worker caches the site shell for offline use. It does not cache
  podcast API responses or episode audio.
- Podcast directory responses have a short, TTL-checked `localStorage` cache.
  The cache can be cleared from **Library → Settings**.
- All external links use `noopener`, `noreferrer` and
  `referrerpolicy="no-referrer"`. Artwork and audio requests use
  `no-referrer` / `credentials: omit`.

## Local data

The podcast room stores the following in this browser's `localStorage`:

| Key | Contents |
| --- | --- |
| `muzic-podcast:v1:FOLLOWS` | Shows you follow |
| `muzic-podcast:v1:LIKED` | Liked episode snapshots |
| `muzic-podcast:v1:QUEUE` | Saved up-next queue |
| `muzic-podcast:v1:PLAYLISTS` | Your playlists |
| `muzic-podcast:v1:HISTORY` | Listening history and resume positions |
| `muzic-podcast:v1:PLAYER` | Last episode and playback state |
| `muzic-podcast:v1:SETTINGS` | Playback, sleep and volume preferences |
| `muzic-podcast:v1:STATS` | Local listening totals |
| `muzic-podcast:v1:SEARCHES` | Recent search terms |
| `muzic-podcast-api:v1:*` | Normalised Apple Podcasts responses, TTL-checked |

The theme choice is stored under `muzic-theme`. The local music player also has
its own `muzic-web` IndexedDB library. None of this is sent to MUZIC.

**Reset all** in podcast Settings clears the podcast namespace and any remaining
podcast API cache entries. The separate action and search controls can clear
the directory cache, recent searches, listening history or all podcast data
independently.

## Third parties

Opening or using the podcast room may contact:

- **Apple Podcasts** (`itunes.apple.com`) for show and episode lookups.
- **Apple artwork hosts** (`*.mzstatic.com`) for cover art.
- **Podcast publishers and their delivery networks** for episode audio. Some
  publishers use ad/analytics redirect hosts such as Podtrac, Spotify/Megaphone
  or Acast. Those hosts receive your IP address and ordinary request metadata;
  MUZIC does not add identifiers or local data.
- **Apple Podcasts** again during OPML import, for up to 12 show titles from the
  file you choose. The file itself is read locally and is never uploaded.

Other site views contact the radio directory, CARTO/OpenStreetMap and
Wikipedia as described in the privacy policy. There is no MUZIC proxy that
hides or logs these requests.

## Known limitations

- GitHub Pages does not let this repository set HTTP response headers. A meta
  Content Security Policy cannot set `frame-ancestors`, HSTS or
  `Permissions-Policy`. The site blocks frames with `frame-src 'none'` and has no
  authentication or payment UI, which keeps clickjacking impact low.
- **Do not commit secrets.** The repository intentionally contains no API keys,
  tokens or private endpoints. The Apple Podcasts search API is keyless.
- If you fork the project and add a backend, analytics or a proxy, update this
  document and the privacy policy before deploying it.
