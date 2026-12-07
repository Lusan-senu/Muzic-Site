/* MUZIC web player — page controller.
   Wires the local library, playback engine and Metro tile grid together. All
   rendering is created with DOM APIs and textContent so file tags can never
   become markup. */
(function () {
  "use strict";

  var Muzic = window.Muzic;
  if (!Muzic || !Muzic.Library || !Muzic.AudioEngine || !Muzic.Coverflow) return;

  var $ = function (id) { return document.getElementById(id); };

  var els = {
    empty: $("empty-state"),
    libraryView: $("library-view"),
    grid: $("album-grid"),
    gridWrap: $("grid-wrap"),
    gridEmpty: $("grid-empty"),
    count: $("library-count"),
    search: $("search"),
    importStatus: $("import-status"),
    emptyStatus: $("empty-status"),
    clear: $("clear-library"),
    fabSearchWrap: $("fab-search-wrap"),
    fabSearchField: $("fab-search-field"),
    fabSearchBtn: $("fab-search"),
    searchClose: $("search-close"),
    flowTitle: $("flow-title"),
    flowArtist: $("flow-artist"),
    trackList: $("track-list"),
    storage: $("flow-storage"),
    reconnect: $("reconnect"),
    reconnectText: $("reconnect-text"),
    reconnectBtn: $("reconnect-btn"),
    emptyNote: $("empty-note"),

    playerMain: document.querySelector(".player-main"),
    playerStage: document.querySelector(".player-stage"),
    playerHero: document.querySelector(".player-hero"),
    fabRail: document.querySelector(".player-fab-rail"),
    flowCaption: document.querySelector(".flow-caption"),
    artistSection: document.querySelector(".artist-section"),
    artistList: $("artist-list"),
    dock: $("player-dock"),
    dockToggle: $("dock-toggle"),
    dockProgress: document.querySelector("#player-dock .dock-progress"),
    dockGrid: document.querySelector("#player-dock .dock-grid"),
    dockTitle: $("dock-title"),
    dockArtist: $("dock-artist"),
    dockSeek: $("dock-seek"),
    dockCurrent: $("dock-current"),
    dockTotal: $("dock-total"),
    dockPlay: $("dock-play"),
    dockPrevious: $("dock-previous"),
    dockNext: $("dock-next"),
    dockShuffle: $("dock-shuffle"),
    dockRepeat: $("dock-repeat"),
    dockLike: $("dock-like"),
    dockLocate: $("dock-locate"),

    fileInput: $("file-input"),
    folderInput: $("folder-input"),
    toastRegion: $("toasts"),
    dropOverlay: $("drop-overlay"),
    audio: $("audio"),

    mini: $("mini-player"),
    miniOpen: $("mini-open"),
    miniArt: $("mini-art"),
    miniInitial: $("mini-initial"),
    miniTitle: $("mini-title"),
    miniArtist: $("mini-artist"),
    miniPlay: $("mini-play"),
    miniNext: $("mini-next"),
    miniFill: $("mini-fill")
  };

  var store = new Muzic.Store();
  var library = new Muzic.Library(store);
  var audio = new Muzic.AudioEngine(els.audio);
  audio.setTrackResolver(function (track) {
    return library.ensurePlayable(track);
  });
  var flow = new Muzic.Coverflow(els.gridWrap, els.grid, {
    onActivate: function (key) { playAlbum(key); },
    onFocus: function (key) { onFlowFocus(key); },
    shouldCaptureWheel: function (event) {
      /* Never steal the wheel from an in-flight page scroll. Once the page
         settles, a wheel directly on a cover (or the compact strip) browses
         the shelf again. */
      if (Date.now() - lastPageScrollAt < 200) return false;
      var target = event && event.target;
      if (target && target.closest && target.closest(".tile")) return true;
      return !!(els.playerMain && els.playerMain.classList.contains("is-flow-collapsed"));
    }
  });

  var artists = Muzic.Artists ? new Muzic.Artists({
    list: els.artistList,
    coverFor: createCover,
    onPlayTrack: function (id) { playById(id); },
    onPlayAlbum: function (key) { playAlbum(key); },
    formatTime: formatTime
  }) : null;

  window.__muzicDebug = {
    library: library,
    audio: audio,
    store: store,
    flow: flow,
    artists: artists
  };

  var byId = new Map();
  var allAlbums = [];       /* every album, in shelf order */
  var albums = [];          /* albums matching the search box */
  var albumByKey = new Map();
  var albumOfTrack = new Map();
  var tileByKey = new Map();
  var queueTracks = [];     /* playback order = shelf order, never filtered */
  var focusedKey = "";
  var renderTimer = 0;
  var accessTimer = 0;
  var syncedThisSession = false;
  var filtered = [];
  var query = "";
  var selectedId = "";
  var searchTimer = 0;
  var statusTimer = 0;
  var dragDepth = 0;
  var ready = false;
  var restoring = false;
  var storageWarningShown = false;
  var lastStateSave = 0;
  var lastMiniVisible = null;
  var flowFrame = 0;
  var flowViewportH = 0;
  var flowHeroH = 0;
  var flowStripH = 150;
  var flowPadBottom = 0;
  var flowMorphEnd = 0;
  var flowMorphing = false;
  var flowFaded = false;
  var flowCollapsed = false;
  var flowFadeValue = "";
  var flowCaptionH = "";
  var lastPageScrollAt = 0;
  var autoDockCollapsed = false;
  var manualDock = null;       /* null = follow scroll, true/false = override */
  var dockCollapsedState = false;
  var pendingScrollY = 0;
  var hasPendingScrollY = false;

  function isPlayerView() {
    return document.body.dataset.view === "player";
  }

  function normalize(value) {
    var text = String(value || "");
    if (text.normalize) {
      text = text.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    }
    return text.toLowerCase().trim();
  }

  function matchesQuery(track) {
    if (!query) return true;
    var haystack = [track.title, track.artist, track.album, track.albumArtist, track.genre]
      .join(" ")
      .toLowerCase();
    return haystack.indexOf(query) !== -1;
  }

  function formatTime(seconds) {
    if (!isFinite(seconds) || seconds < 0) return "0:00";
    var minutes = Math.floor(seconds / 60);
    var secs = Math.floor(seconds % 60);
    return minutes + ":" + (secs < 10 ? "0" : "") + secs;
  }

  function formatRemaining(duration, current) {
    if (!isFinite(duration) || duration <= 0) return "0:00";
    return "-" + formatTime(Math.max(0, duration - (Number(current) || 0)));
  }

  function setRangeFill(element, percent) {
    var value = Math.max(0, Math.min(100, Number(percent) || 0));
    element.style.setProperty("--range-fill", value + "%");
  }

  function hashString(value) {
    var hash = 2166136261;
    for (var i = 0; i < value.length; i++) {
      hash ^= value.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    return hash >>> 0;
  }

  function applyFallbackPalette(element, track) {
    var hash = hashString(track.title + "|" + track.artist + "|" + track.album);
    var hue = hash % 360;
    var second = (hue + 38 + ((hash >>> 9) % 90)) % 360;
    element.style.setProperty("--fallback-a", "hsl(" + hue + " 58% 42%)");
    element.style.setProperty("--fallback-b", "hsl(" + second + " 54% 17%)");
  }

  /* ---- Album-art colour (player page only) ------------------------------- */

  var albumColorCache = new Map();
  var albumColorToken = 0;
  var albumCanvas = null;

  function clampNumber(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function rgbToHsl(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    var max = Math.max(r, g, b);
    var min = Math.min(r, g, b);
    var lightness = (max + min) / 2;
    var delta = max - min;
    var hue = 0;
    var saturation = 0;

    if (delta) {
      saturation = lightness > 0.5
        ? delta / (2 - max - min)
        : delta / (max + min);
      if (max === r) hue = (g - b) / delta + (g < b ? 6 : 0);
      else if (max === g) hue = (b - r) / delta + 2;
      else hue = (r - g) / delta + 4;
      hue *= 60;
    }

    return { h: hue, s: saturation, l: lightness };
  }

  function fallbackAlbumHue(track) {
    var seed = track
      ? track.title + "|" + track.artist + "|" + track.album
      : "MUZIC";
    return hashString(seed) % 360;
  }

  function setAlbumPalette(hue, saturation) {
    var style = document.documentElement.style;
    style.setProperty("--album-h", String(Math.round(hue)));
    style.setProperty("--album-s", Math.round(saturation) + "%");
  }

  function clearAlbumPalette() {
    var style = document.documentElement.style;
    style.removeProperty("--album-h");
    style.removeProperty("--album-s");
  }

  function readAlbumPalette(image, track, token) {
    try {
      if (token !== albumColorToken) return;

      var size = 48;
      if (!albumCanvas) albumCanvas = document.createElement("canvas");
      albumCanvas.width = size;
      albumCanvas.height = size;
      var context = albumCanvas.getContext("2d", { willReadFrequently: true });
      if (!context) throw new Error("no canvas");

      var width = image.naturalWidth || image.width;
      var height = image.naturalHeight || image.height;
      var side = Math.min(width, height) || 1;
      context.clearRect(0, 0, size, size);
      context.drawImage(
        image,
        (width - side) / 2, (height - side) / 2, side, side,
        0, 0, size, size
      );

      var data = context.getImageData(0, 0, size, size).data;
      var bins = new Array(24).fill(0);
      var sums = new Array(24);
      for (var b = 0; b < 24; b++) sums[b] = { w: 0, r: 0, g: 0, b: 0 };

      for (var i = 0; i < data.length; i += 4) {
        if (data[i + 3] < 180) continue;
        var r = data[i], g = data[i + 1], bl = data[i + 2];
        var hsl = rgbToHsl(r, g, bl);
        if (hsl.s < 0.08 || hsl.l < 0.06 || hsl.l > 0.95) continue;

        var weight = Math.pow(hsl.s, 1.7) *
          (0.35 + 0.65 * (1 - Math.abs(hsl.l - 0.52) * 1.9));
        if (weight <= 0) continue;

        var bin = Math.floor(hsl.h / 15) % 24;
        bins[bin] += weight;
        sums[bin].w += weight;
        sums[bin].r += r * weight;
        sums[bin].g += g * weight;
        sums[bin].b += bl * weight;
      }

      var best = -1;
      var bestWeight = 0;
      for (var k = 0; k < bins.length; k++) {
        if (bins[k] > bestWeight) {
          bestWeight = bins[k];
          best = k;
        }
      }
      if (best < 0 || bestWeight < 1.2) throw new Error("no colour");

      /* Blend the neighbouring hue bins so gradients do not produce a
         jarringly specific hue. */
      var left = (best + 23) % 24;
      var right = (best + 1) % 24;
      var weightTotal = sums[best].w + sums[left].w * 0.5 + sums[right].w * 0.5;
      var red = sums[best].r + sums[left].r * 0.5 + sums[right].r * 0.5;
      var green = sums[best].g + sums[left].g * 0.5 + sums[right].g * 0.5;
      var blue = sums[best].b + sums[left].b * 0.5 + sums[right].b * 0.5;
      var mixed = rgbToHsl(red / weightTotal, green / weightTotal, blue / weightTotal);

      var hue = mixed.h;
      var saturation = clampNumber(mixed.s * 100 * 1.18 + 8, 44, 82);
      albumColorCache.set(track.id, { h: hue, s: saturation });
      setAlbumPalette(hue, saturation);
    } catch (error) {
      if (token === albumColorToken) {
        setAlbumPalette(fallbackAlbumHue(track), 52);
      }
    }
  }

  function applyAlbumColor(track) {
    albumColorToken++;
    var token = albumColorToken;

    if (!track) {
      clearAlbumPalette();
      return;
    }

    var cached = albumColorCache.get(track.id);
    if (cached) {
      setAlbumPalette(cached.h, cached.s);
      return;
    }

    if (!track.coverUrl) {
      setAlbumPalette(fallbackAlbumHue(track), 52);
      return;
    }

    var image = new Image();
    image.decoding = "async";
    image.onload = function () { readAlbumPalette(image, track, token); };
    image.onerror = function () {
      if (token === albumColorToken) setAlbumPalette(fallbackAlbumHue(track), 52);
    };
    image.src = track.coverUrl;
  }

  function createCover(track) {
    if (track.coverUrl) {
      var image = document.createElement("img");
      image.className = "tile-art";
      image.src = track.coverUrl;
      image.alt = "";
      image.loading = "lazy";
      image.decoding = "async";
      image.draggable = false;
      return image;
    }

    var fallback = document.createElement("span");
    fallback.className = "tile-art album-fallback";
    applyFallbackPalette(fallback, track);

    var ring = document.createElement("span");
    ring.className = "album-fallback-ring";
    ring.setAttribute("aria-hidden", "true");

    var initial = document.createElement("span");
    initial.className = "album-fallback-initial";
    initial.textContent = (track.title || "?").slice(0, 1).toUpperCase();
    initial.setAttribute("aria-hidden", "true");

    fallback.appendChild(ring);
    fallback.appendChild(initial);
    return fallback;
  }

  var spineCanvas = null;

  /* The spine takes its colour from the cover so the shelf feels like one
     collection of real sleeves. */
  function tintSpine(tile, image) {
    try {
      if (!spineCanvas) spineCanvas = document.createElement("canvas");
      spineCanvas.width = 6;
      spineCanvas.height = 6;
      var context = spineCanvas.getContext("2d", { willReadFrequently: true });
      context.drawImage(image, 0, 0, 6, 6);
      var data = context.getImageData(0, 0, 6, 6).data;
      var r = 0, g = 0, b = 0, n = 0;
      for (var i = 0; i < data.length; i += 4) {
        r += data[i]; g += data[i + 1]; b += data[i + 2]; n++;
      }
      r = Math.round(r / n); g = Math.round(g / n); b = Math.round(b / n);
      var light = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      tile.style.setProperty("--spine-bg", "rgb(" + r + "," + g + "," + b + ")");
      tile.style.setProperty("--spine-fg", light > 0.56 ? "#14110d" : "#ffffff");
    } catch (error) { /* tainted or undecodable: keep the paper default */ }
  }

  function albumNeedsReselect(album) {
    return album.tracks.every(function (track) { return track.needsReselect; });
  }

  function fillFront(tile, album) {
    var front = tile.querySelector(".tile-front");
    front.replaceChildren();
    var cover = createCover(album.cover);
    front.appendChild(cover);

    if (cover.tagName === "IMG") {
      cover.addEventListener("load", function () { tintSpine(tile, cover); });
      if (cover.complete && cover.naturalWidth) tintSpine(tile, cover);
    } else {
      var hue = hashString(album.title + "|" + album.artist) % 360;
      tile.style.setProperty("--spine-bg", "hsl(" + hue + " 34% 82%)");
      tile.style.setProperty("--spine-fg", "#14110d");
    }
  }

  function createTile(album) {
    var tile = document.createElement("div");
    tile.className = "tile";
    tile.id = "album-" + String(album.key).replace(/[^a-zA-Z0-9_-]/g, "-");
    tile.dataset.key = album.key;
    tile.dataset.trackId = album.tracks[0].id;
    tile.setAttribute("role", "option");
    tile.setAttribute("aria-selected", "false");
    tile.setAttribute("aria-label", album.title + " by " + album.artist);

    var front = document.createElement("div");
    front.className = "tile-front";
    var edge = document.createElement("div");
    edge.className = "tile-edge";

    var spine = document.createElement("div");
    spine.className = "tile-spine";
    var line = document.createElement("span");
    var name = document.createElement("b");
    name.textContent = album.title;
    var by = document.createElement("i");
    by.textContent = album.artist;
    line.appendChild(name);
    line.appendChild(by);
    spine.appendChild(line);
    /* The far side carries the same label, so it reads from either direction. */
    edge.appendChild(line.cloneNode(true));

    tile.appendChild(front);
    tile.appendChild(spine);
    tile.appendChild(edge);
    fillFront(tile, album);

    if (albumNeedsReselect(album)) {
      tile.classList.add("is-unavailable");
      var badge = document.createElement("span");
      badge.className = "tile-badge";
      badge.textContent = "Reselect";
      front.appendChild(badge);
    }
    return tile;
  }

  function updateEmptyState() {
    if (!ready) {
      els.empty.hidden = false;
      els.libraryView.hidden = true;
      els.gridEmpty.hidden = true;
      return;
    }
    var hasTracks = library.tracks.length > 0;
    els.empty.hidden = hasTracks;
    els.libraryView.hidden = !hasTracks;
    if (!hasTracks) els.gridEmpty.hidden = true;
  }

  function updateGridEmpty() {
    var noMatches = ready && library.tracks.length > 0 && filtered.length === 0;
    els.gridEmpty.hidden = !noMatches;
  }

  function updateCount() {
    var total = library.tracks.length;
    if (!total) {
      els.count.textContent = "0 tracks";
      return;
    }
    if (query) {
      els.count.textContent = filtered.length + " of " + total + " track" + (total === 1 ? "" : "s");
    } else {
      els.count.textContent = total + " track" + (total === 1 ? "" : "s");
    }
  }

  function updateTransportAvailability() {
    var hasTracks = library.tracks.length > 0;
    var hasSelection = !!selectedId && byId.has(selectedId);
    els.dockPlay.disabled = !hasSelection;
    els.dockPrevious.disabled = !hasTracks;
    els.dockNext.disabled = !hasTracks;
    els.dockSeek.disabled = !audio.track || !(els.audio.duration > 0);
  }

  function markActive(trackId) {
    var playing = trackId ? albumOfTrack.get(trackId) : null;
    var playingKey = playing ? playing.key : "";
    tileByKey.forEach(function (tile, key) {
      var active = key === playingKey;
      tile.classList.toggle("is-active", active);
      tile.setAttribute("aria-selected", active ? "true" : "false");
    });
    refreshTrackListMarks();
  }

  function updateTileState(track) {
    if (!track) return;
    var album = albumOfTrack.get(track.id);
    var tile = album ? tileByKey.get(album.key) : null;
    if (!tile) return;

    var needs = albumNeedsReselect(album);
    tile.classList.toggle("is-unavailable", needs);
    var badge = tile.querySelector(".tile-badge");
    if (needs && !badge) {
      badge = document.createElement("span");
      badge.className = "tile-badge";
      badge.textContent = "Reselect";
      tile.querySelector(".tile-front").appendChild(badge);
    } else if (!needs && badge) {
      badge.remove();
    }

    var cover = album.tracks.find(function (item) { return item.coverUrl; });
    if (cover && album.cover !== cover) {
      album.cover = cover;
      fillFront(tile, album);
    }
  }

  /* A small local favourite flag for the heart control. It never leaves the
     browser and is keyed by the track id. */
  var likedTracks = (function () {
    try {
      var raw = JSON.parse(localStorage.getItem("muzic-liked") || "[]");
      return new Set(Array.isArray(raw) ? raw : []);
    } catch (error) {
      return new Set();
    }
  })();

  function saveLiked() {
    try {
      localStorage.setItem("muzic-liked", JSON.stringify(Array.from(likedTracks)));
    } catch (error) { /* private mode */ }
  }

  function updateLike(track) {
    if (!els.dockLike) return;
    var liked = !!track && likedTracks.has(track.id);
    els.dockLike.classList.toggle("is-on", liked);
    els.dockLike.setAttribute("aria-pressed", liked ? "true" : "false");
    els.dockLike.setAttribute("aria-label", liked ? "Unlike this track" : "Like this track");
    els.dockLike.title = liked ? "Unlike" : "Like";
    els.dockLike.disabled = !track;
  }

  function renderNow(track) {
    if (!track) {
      els.dockTitle.textContent = "Choose a track";
      els.dockArtist.textContent = "Add music to begin";
      els.dockArtist.disabled = true;
      delete els.dockArtist.dataset.trackId;
      els.dockSeek.value = "0";
      els.dockSeek.disabled = true;
      setRangeFill(els.dockSeek, 0);
      els.dockCurrent.textContent = "0:00";
      els.dockTotal.textContent = "0:00";
      applyAlbumColor(null);
      updateLike(null);
      return;
    }

    els.dockTitle.textContent = track.title;
    els.dockArtist.textContent = track.artist || "Unknown artist";
    els.dockArtist.disabled = false;
    els.dockArtist.dataset.trackId = track.id;

    var isLoaded = audio.track && audio.track.id === track.id;
    if (isLoaded && isFinite(els.audio.duration) && els.audio.duration > 0) {
      els.dockSeek.disabled = false;
      els.dockCurrent.textContent = formatTime(els.audio.currentTime || 0);
      els.dockTotal.textContent = formatRemaining(els.audio.duration, els.audio.currentTime || 0);
    } else {
      els.dockSeek.value = "0";
      els.dockSeek.disabled = true;
      setRangeFill(els.dockSeek, 0);
      els.dockCurrent.textContent = "0:00";
      els.dockTotal.textContent = formatRemaining(track.duration || 0, 0);
    }

    applyAlbumColor(track);
    updateLike(track);
  }

  function updatePlayState(playing) {
    document.body.classList.toggle("is-playing", !!playing);
    els.dockPlay.setAttribute("aria-label", playing ? "Pause" : "Play");
    els.dockPlay.title = playing ? "Pause" : "Play";
    if (!playing && !audio.track) {
      els.dockSeek.disabled = true;
    }
    updateMini();
  }

  function updateMode() {
    els.dockShuffle.classList.toggle("is-on", audio.shuffle);
    els.dockShuffle.setAttribute("aria-pressed", audio.shuffle ? "true" : "false");
    els.dockShuffle.setAttribute("aria-label", "Shuffle " + (audio.shuffle ? "on" : "off"));

    var repeatOn = audio.repeat !== "off";
    els.dockRepeat.classList.toggle("is-on", repeatOn);
    els.dockRepeat.classList.toggle("is-one", audio.repeat === "one");
    els.dockRepeat.setAttribute("aria-pressed", repeatOn ? "true" : "false");
    els.dockRepeat.setAttribute("aria-label", "Repeat " + audio.repeat);
    els.dockRepeat.title = audio.repeat === "off" ? "Repeat off" :
      audio.repeat === "all" ? "Repeat all" : "Repeat one";
  }

  function updateMiniProgress() {
    if (!els.miniFill || !els.mini || els.mini.hidden) return;
    var duration = els.audio.duration;
    var current = els.audio.currentTime || 0;
    els.miniFill.style.width = duration > 0
      ? Math.max(0, Math.min(100, (current / duration) * 100)).toFixed(2) + "%"
      : "0%";
  }

  function updateMini() {
    if (!els.mini) return;
    var track = audio.track;
    var isRadioPage = document.body.dataset.view === "radio";
    var radioActive = document.body.classList.contains("has-radio");
    var show = !!track && !isPlayerView() && !isRadioPage && !radioActive;

    els.mini.hidden = !show;
    document.body.classList.toggle("has-mini", show);

    if (lastMiniVisible !== show) {
      lastMiniVisible = show;
      window.dispatchEvent(new CustomEvent("muzic:minichange"));
    }
    if (!show) return;

    els.miniTitle.textContent = track.title;
    els.miniArtist.textContent = track.artist +
      (track.album && track.album !== track.title ? " \u00B7 " + track.album : "");

    if (track.coverUrl) {
      if (els.miniArt.getAttribute("src") !== track.coverUrl) els.miniArt.src = track.coverUrl;
      els.miniArt.hidden = false;
      els.miniInitial.hidden = true;
    } else {
      els.miniArt.hidden = true;
      els.miniArt.removeAttribute("src");
      els.miniInitial.hidden = false;
      els.miniInitial.textContent = (track.title || "?").slice(0, 1).toUpperCase();
      applyFallbackPalette(els.miniInitial, track);
    }

    var playing = document.body.classList.contains("is-playing");
    els.miniPlay.classList.toggle("is-playing", playing);
    els.miniPlay.setAttribute("aria-label", playing ? "Pause" : "Play");
    updateMiniProgress();
  }

  /* ---- Scroll morph + collapsible dock ----------------------------------- */

  function setDockCollapsed(collapsed) {
    if (!els.dock || dockCollapsedState === collapsed) return;
    dockCollapsedState = collapsed;
    els.dock.classList.toggle("is-collapsed", collapsed);
    els.dock.dataset.collapsed = collapsed ? "true" : "false";

    if (els.dockToggle) {
      els.dockToggle.setAttribute("aria-expanded", collapsed ? "false" : "true");
      els.dockToggle.setAttribute(
        "aria-label",
        collapsed ? "Expand player details" : "Collapse player details"
      );
      els.dockToggle.title = collapsed ? "Expand player details" : "Collapse player details";
    }

    /* The static title stays in the accessibility tree while folded away so
       the current track is still announced; only interactive rows go inert. */
    [els.dockProgress, els.dockGrid].forEach(function (element) {
      if (!element) return;
      if (collapsed) {
        element.setAttribute("inert", "");
        element.setAttribute("aria-hidden", "true");
      } else {
        element.removeAttribute("inert");
        element.removeAttribute("aria-hidden");
      }
    });
  }

  function applyDockState() {
    setDockCollapsed(manualDock === null ? autoDockCollapsed : manualDock);
  }

  function measureStagePadding() {
    if (!els.playerStage) return;
    var rootStyle = window.getComputedStyle(document.documentElement);
    var navBottom = parseFloat(rootStyle.getPropertyValue("--nav-bottom"));
    var navH = parseFloat(rootStyle.getPropertyValue("--nav-h"));
    var navGap = parseFloat(rootStyle.getPropertyValue("--nav-gap"));
    var dockH = parseFloat(rootStyle.getPropertyValue("--dock-h"));
    if (!isFinite(dockH)) dockH = 0;

    /* Mirror the responsive --stage-pad-bottom rules: below 900px the dock
       shares the bottom stack, and the 800-899px band adds a little more
       clearance. */
    var width = window.innerWidth || document.documentElement.clientWidth || 0;
    var extra = width <= 899 ? (width <= 799 ? 10 : 14) : 10;
    flowPadBottom =
      (isFinite(navBottom) ? navBottom : 14) +
      (isFinite(navH) ? navH : 58) +
      (isFinite(navGap) ? navGap : 12) +
      (width <= 899 ? dockH : 0) + extra;
  }

  function measureFlowGeometry() {
    flowViewportH = window.innerHeight || document.documentElement.clientHeight || 0;
    var measuredHero = els.playerHero ? els.playerHero.offsetHeight : 0;
    /* The player view is hidden on the marketing/radio routes: keep the last
       real measurement instead of collapsing the morph range to 120px. */
    if (measuredHero > 0) flowHeroH = measuredHero;
    else if (!flowHeroH) flowHeroH = flowViewportH;

    /* The strip height changes with the responsive breakpoints in CSS. Read it
       here (not on every scroll frame) so the morph can finish exactly when
       the pinned stage meets the top of the artist folder. */
    if (els.playerMain) {
      var strip = parseFloat(
        window.getComputedStyle(els.playerMain).getPropertyValue("--flow-strip-h")
      );
      if (strip > 0) flowStripH = strip;
    }
    measureStagePadding();
    flowMorphEnd = Math.max(120, flowHeroH - flowStripH);
  }

  function applyFlowFade(progress) {
    /* Keep the caption and action rail readable while the stage is still
       large; fade them only as the shelf approaches the strip. Hiding them at
       36% (the old curve) left a blank half-screen before the folder rose. */
    var fade = clampNumber(1 - (progress - 0.5) / 0.4, 0, 1);
    var fadeKey = fade.toFixed(3);
    if (fadeKey !== flowFadeValue) {
      flowFadeValue = fadeKey;
      if (els.fabRail) els.fabRail.style.opacity = fadeKey;
      if (els.empty) els.empty.style.opacity = fadeKey;
      if (els.importStatus) els.importStatus.style.opacity = fadeKey;
      if (els.reconnect) els.reconnect.style.opacity = fadeKey;
      if (els.flowCaption) els.flowCaption.style.opacity = fadeKey;
    }
    /* Quantise the height clamp to 5% steps. Changing it every frame forces a
       second layout of the caption/grid viewport (and a coverflow resize) in
       addition to the stage height change; 20 steps are visually seamless and
       far cheaper. */
    var captionHeight = (Math.max(0, 1 - Math.round(progress * 20) / 20) * 240).toFixed(1);
    if (captionHeight !== flowCaptionH) {
      flowCaptionH = captionHeight;
      if (els.flowCaption) els.flowCaption.style.maxHeight = captionHeight + "px";
    }
  }

  function applyFlowMorph() {
    if (!els.playerMain) return;
    if (!flowHeroH) measureFlowGeometry();
    var heroH = flowHeroH || flowViewportH;
    var end = flowMorphEnd || Math.max(120, heroH - flowStripH);
    var y;
    if (hasPendingScrollY) {
      y = pendingScrollY;
      hasPendingScrollY = false;
    } else {
      y = Math.max(0, window.scrollY || window.pageYOffset || 0);
    }
    /* Linear, not eased: the stage bottom and the artist folder top are both
       anchored to the document, so a linear ramp keeps them glued together for
       the whole gesture. An eased curve finishes early and leaves a large
       blank band between the strip and the folder. */
    var progress = isPlayerView()
      ? clampNumber(y / Math.max(1, end), 0, 1)
      : 0;

    if (flow && flow.setMorph) flow.setMorph(progress, flowStripH);
    if (flow && flow.setPageMorphing) {
      flow.setPageMorphing(progress > 0.0005 && progress < 0.999);
    }

    /* Write height/padding directly instead of through a custom property.
       A custom-property change on the stage makes Blink re-resolve style for
       the whole stage subtree (~200 elements) every frame; a plain height
       change is layout-only and far cheaper. */
    if (els.playerStage) {
      if (!flowPadBottom) measureFlowGeometry();
      var stageH = heroH - (heroH - flowStripH) * progress;
      els.playerStage.style.height = stageH.toFixed(1) + "px";
      els.playerStage.style.paddingBottom =
        (flowPadBottom * (1 - progress)).toFixed(1) + "px";
    }
    applyFlowFade(progress);

    var morphing = progress > 0.005;
    if (morphing !== flowMorphing) {
      flowMorphing = morphing;
      els.playerMain.classList.toggle("is-flow-morphing", morphing);
    }
    /* Everything in the fade reaches opacity 0 at this point, so it also
       leaves the tab order and the accessibility tree here. */
    var faded = progress > 0.9;
    if (faded !== flowFaded) {
      flowFaded = faded;
      els.playerMain.classList.toggle("is-flow-faded", faded);
    }
    /* At the end the whole visible shelf is the header strip, so its empty
       gaps should scroll the flow too, not the document. */
    var collapsed = progress > 0.98;
    if (collapsed !== flowCollapsed) {
      flowCollapsed = collapsed;
      els.playerMain.classList.toggle("is-flow-collapsed", collapsed);
    }

    autoDockCollapsed = progress > 0.2;
    /* An explicit "expand" is a peek: the next scroll hands control back to
       the page. An explicit collapse is kept until the arrow is tapped again. */
    if (manualDock === false && y > 4) manualDock = null;
    applyDockState();
  }

  function scheduleFlowMorph() {
    if (flowFrame) return;
    var frame = 0;
    var timer = 0;
    var run = function () {
      if (flowFrame !== frame) return;
      window.clearTimeout(timer);
      flowFrame = 0;
      applyFlowMorph();
    };
    frame = window.requestAnimationFrame(run);
    flowFrame = frame;
    /* A tab that was hidden can leave a pending animation frame behind. The
       fallback keeps the scroll morph alive when rAF never arrives. */
    timer = window.setTimeout(run, 120);
  }

  function syncDockSpace() {
    if (!els.dock) return;
    var height = els.dock.offsetHeight;
    if (height > 0) {
      document.documentElement.style.setProperty("--dock-h", height + "px");
    }
    /* The stage padding depends on --dock-h below 900px. Refresh it when the
       dock folds/unfolds so content never sits underneath it. */
    var previousPad = flowPadBottom;
    measureStagePadding();
    if (flowPadBottom !== previousPad && isPlayerView()) scheduleFlowMorph();
  }

  function showStatus(text, visible) {
    [els.importStatus, els.emptyStatus].forEach(function (element) {
      if (!element) return;
      element.textContent = text;
      element.hidden = !visible;
    });
  }

  function showToast(message, kind) {
    var toast = document.createElement("div");
    toast.className = "toast" + (kind ? " toast-" + kind : "");
    toast.setAttribute("role", "status");
    toast.textContent = message;
    els.toastRegion.appendChild(toast);

    while (els.toastRegion.children.length > 3) {
      els.toastRegion.firstElementChild.remove();
    }

    window.setTimeout(function () {
      toast.classList.add("is-out");
      window.setTimeout(function () { toast.remove(); }, 260);
    }, 4200);
  }

  function trackNumber(track) {
    var match = /^(\d+)/.exec(String(track.track || ""));
    return match ? parseInt(match[1], 10) : 9999;
  }

  function compareText(a, b) {
    return String(a || "").localeCompare(String(b || ""), undefined, {
      sensitivity: "base", numeric: true
    });
  }

  function buildAlbums() {
    var map = new Map();
    var list = [];

    library.tracks.forEach(function (track) {
      var key = track.albumKey || ("t:" + track.id);
      var album = map.get(key);
      if (!album) {
        album = { key: key, tracks: [], title: "", artist: "", year: "", cover: null };
        map.set(key, album);
        list.push(album);
      }
      album.tracks.push(track);
    });

    list.forEach(function (album) {
      album.tracks.sort(function (a, b) {
        return trackNumber(a) - trackNumber(b) || compareText(a.name, b.name);
      });
      var first = album.tracks[0];
      var sameArtist = album.tracks.every(function (item) { return item.artist === first.artist; });
      album.title = first.album || first.title;
      album.artist = first.albumArtist || (sameArtist ? first.artist : "Various artists");
      album.year = String(first.year || "").slice(0, 4);
      album.cover = album.tracks.find(function (item) { return item.coverUrl; }) || first;
    });

    list.sort(function (a, b) {
      return compareText(a.artist, b.artist) ||
        compareText(a.year, b.year) ||
        compareText(a.title, b.title);
    });
    return list;
  }

  function renderAll() {
    window.clearTimeout(renderTimer);
    library.tracks.forEach(function (track) { byId.set(track.id, track); });
    Array.from(byId.keys()).forEach(function (id) {
      if (!library.tracks.some(function (track) { return track.id === id; })) byId.delete(id);
    });

    allAlbums = buildAlbums();
    albumByKey.clear();
    albumOfTrack.clear();
    allAlbums.forEach(function (album) {
      albumByKey.set(album.key, album);
      album.tracks.forEach(function (track) { albumOfTrack.set(track.id, album); });
    });
    queueTracks = [].concat.apply([], allAlbums.map(function (album) { return album.tracks; }));

    filtered = library.tracks.filter(matchesQuery);
    albums = allAlbums.filter(function (album) { return !query || album.tracks.some(matchesQuery); });

    if (!selectedId || !byId.has(selectedId)) {
      selectedId = queueTracks.length ? queueTracks[0].id : "";
      if (selectedId && !audio.track) renderNow(byId.get(selectedId));
    }

    els.grid.replaceChildren();
    tileByKey.clear();
    var fragment = document.createDocumentFragment();
    albums.forEach(function (album) {
      var tile = createTile(album);
      tileByKey.set(album.key, tile);
      fragment.appendChild(tile);
    });
    els.grid.appendChild(fragment);

    if (audio.queue.length || audio.track) audio.setQueue(queueTracks);

    updateEmptyState();
    updateGridEmpty();
    updateCount();
    updateTransportAvailability();
    markActive(audio.track ? audio.track.id : "");

    flow.sync();
    if (artists) artists.sync(library.tracks);
    window.requestAnimationFrame(function () {
      flow.refresh();
      var album = albumOfTrack.get(selectedId);
      if (album && tileByKey.has(album.key)) flow.focusOn(album.key, false);
      else if (albums.length) onFlowFocus(focusedKey && albumByKey.has(focusedKey) ? focusedKey : albums[0].key);
      else onFlowFocus("");
    });
  }

  /* Imports arrive one track at a time; redraw the shelf in batches. */
  function scheduleRender() {
    window.clearTimeout(renderTimer);
    renderTimer = window.setTimeout(renderAll, 220);
  }

  function formatBytes(bytes) {
    if (bytes < 1024 * 1024) return Math.max(1, Math.round(bytes / 1024)) + " KB";
    if (bytes < 1024 * 1024 * 1024) return (bytes / 1048576).toFixed(bytes < 10485760 ? 1 : 0) + " MB";
    return (bytes / 1073741824).toFixed(1) + " GB";
  }

  function updateStorage() {
    if (!els.storage) return;
    store.estimate().then(function (estimate) {
      if (!estimate || !estimate.usage || !library.tracks.length) {
        els.storage.textContent = "";
        return;
      }
      els.storage.textContent = "Saved here: " + formatBytes(estimate.usage) +
        " \u00B7 your music stays on your disk";
    });
  }

  /* ---- Focused album (caption + track list) ------------------------------ */

  function onFlowFocus(key) {
    focusedKey = key || "";
    var album = key ? albumByKey.get(key) : null;
    if (!album) {
      els.flowTitle.textContent = "";
      els.flowArtist.textContent = "";
      els.trackList.replaceChildren();
      return;
    }
    var count = album.tracks.length;
    els.flowTitle.textContent = album.title;

    els.flowArtist.replaceChildren();
    var artistLink = document.createElement("button");
    artistLink.type = "button";
    artistLink.className = "flow-artist-link";
    artistLink.textContent = album.artist;
    artistLink.setAttribute("aria-label", "Show " + album.artist + " artist card");
    els.flowArtist.appendChild(artistLink);
    els.flowArtist.appendChild(document.createTextNode(
      (album.year ? " \u00B7 " + album.year : "") +
      " \u00B7 " + count + (count === 1 ? " track" : " tracks")
    ));

    renderTrackList(album);
  }

  function artistKeyFromName(name) {
    if (!artists || !name) return "";
    var names = Muzic.Artists && Muzic.Artists.artistNames
      ? Muzic.Artists.artistNames(name)
      : [name];
    for (var i = 0; i < names.length; i++) {
      var key = normalize(names[i]);
      if (artists.artistByKey.has(key)) return key;
    }
    return "";
  }

  function artistKeyForAlbum(album) {
    if (!album) return "";
    var key = artistKeyFromName(album.artist);
    if (key) return key;
    for (var i = 0; i < album.tracks.length; i++) {
      key = artistKeyFromName(album.tracks[i].artist);
      if (key) return key;
    }
    return "";
  }

  function revealArtistCard(key) {
    if (!artists || !key) return;
    var reduce = window.matchMedia &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({
      top: Math.max(0, document.documentElement.scrollHeight - window.innerHeight),
      behavior: reduce ? "auto" : "smooth"
    });
    artists.openArtist(key);
  }

  function revealArtistForFocusedAlbum() {
    var album = focusedKey ? albumByKey.get(focusedKey) : null;
    revealArtistCard(artistKeyForAlbum(album));
  }

  function revealArtistForTrack(track) {
    revealArtistCard(artistKeyFromName(track && track.artist));
  }

  function renderTrackList(album) {
    els.trackList.replaceChildren();
    album.tracks.forEach(function (track, index) {
      var item = document.createElement("li");
      var button = document.createElement("button");
      button.type = "button";
      button.className = "track-item";
      button.dataset.trackId = track.id;

      var number = document.createElement("span");
      number.className = "track-no";
      var parsed = trackNumber(track);
      number.textContent = String(parsed < 9999 ? parsed : index + 1);

      var name = document.createElement("span");
      name.className = "track-name";
      name.textContent = track.title;
      button.appendChild(number);
      button.appendChild(name);

      if (track.artist && track.artist !== album.artist) {
        var by = document.createElement("span");
        by.className = "track-by";
        by.textContent = track.artist;
        button.appendChild(by);
      }
      item.appendChild(button);
      els.trackList.appendChild(item);
    });
    refreshTrackListMarks();
  }

  function refreshTrackListMarks() {
    if (!els.trackList) return;
    var currentId = audio.track ? audio.track.id : "";
    Array.prototype.forEach.call(els.trackList.querySelectorAll(".track-item"), function (button) {
      button.classList.toggle("is-current", button.dataset.trackId === currentId);
    });
  }

  function focusAlbumOf(trackId, animate, respectUser) {
    var album = albumOfTrack.get(trackId);
    if (!album || !tileByKey.has(album.key)) return;
    if (respectUser && flow.idleFor() < 3500) return;
    flow.focusOn(album.key, animate);
  }

  /* ---- Playing ------------------------------------------------------------- */

  function playTrack(track) {
    if (!track) return;
    selectedId = track.id;
    renderNow(track);
    markActive(track.id);
    focusAlbumOf(track.id, true, false);
    audio.playTrack(track, queueTracks);
  }

  function playById(trackId) {
    playTrack(byId.get(trackId));
  }

  /* Tap the centred cover: play it, or pause/resume if it is already playing. */
  function playAlbum(key) {
    var album = albumByKey.get(key);
    if (!album) return;
    var current = audio.track && albumOfTrack.get(audio.track.id) === album ? audio.track : null;
    playTrack(current || album.tracks[0]);
  }

  function playSelected() {
    if (selectedId && byId.has(selectedId)) playById(selectedId);
    else if (queueTracks.length) playTrack(queueTracks[0]);
  }

  /* ---- Reconnecting saved folders ------------------------------------------ */

  function checkAccess() {
    window.clearTimeout(accessTimer);
    accessTimer = window.setTimeout(async function () {
      if (!library.roots.size) {
        els.reconnect.hidden = true;
        return;
      }
      var summary = await library.accessSummary();
      if (summary.pending) {
        els.reconnectText.textContent = summary.roots === 1
          ? "Your music folder is saved. Allow access once to play it and pick up new songs."
          : "Your " + summary.roots + " music folders are saved. Allow access once to play them and pick up new songs.";
        els.reconnect.hidden = false;
        return;
      }
      els.reconnect.hidden = true;
      if (!syncedThisSession) {
        syncedThisSession = true;
        library.syncAll().catch(function () {});
      }
    }, 60);
  }

  function runImport(promise) {
    Promise.resolve(promise).catch(function (error) {
      if (window.console && console.error) console.error("MUZIC import failed", error);
      showToast("Could not read those files.", "error");
    });
  }

  function pickFolder() {
    if (typeof window.showDirectoryPicker === "function") {
      window.showDirectoryPicker({ mode: "read" }).then(function (handle) {
        if (handle) runImport(library.addDirectory(handle));
      }).catch(function (error) {
        if (error && error.name === "AbortError") return;
        showToast("Folder access was not granted. Use Add files instead.", "error");
      });
      return;
    }
    els.folderInput.click();
  }

  var AUDIO_TYPES = [{
    description: "Audio",
    accept: { "audio/*": [".mp3", ".m4a", ".aac", ".flac", ".ogg", ".oga", ".opus", ".wav", ".aif", ".aiff", ".alac"] }
  }];

  /* showOpenFilePicker returns durable handles, so picked songs are
     remembered like a folder. The plain <input> is the fallback. */
  function pickFiles() {
    if (typeof window.showOpenFilePicker === "function") {
      window.showOpenFilePicker({ multiple: true, types: AUDIO_TYPES }).then(function (handles) {
        if (handles && handles.length) runImport(library.addHandles(handles));
      }).catch(function (error) {
        if (error && error.name === "AbortError") return;
        els.fileInput.click();
      });
      return;
    }
    els.fileInput.click();
  }

  function hasFiles(event) {
    var types = event.dataTransfer && event.dataTransfer.types;
    if (!types) return false;
    return Array.prototype.indexOf.call(types, "Files") !== -1;
  }

  function savePlaybackState(force) {
    if (!store.available || restoring) return;
    var now = Date.now();
    if (!force && now - lastStateSave < 4000) return;
    lastStateSave = now;

    store.saveState({
      trackId: audio.track ? audio.track.id : "",
      position: els.audio.currentTime || 0,
      shuffle: audio.shuffle,
      repeat: audio.repeat,
      updatedAt: now
    });
  }

  async function finishRestore() {
    var state = null;
    if (store.available) {
      try { state = await store.loadState(); } catch (error) { state = null; }
    }

    ready = true;
    library.tracks.forEach(function (track) { byId.set(track.id, track); });

    if (state && state.trackId && byId.has(state.trackId)) {
      selectedId = state.trackId;
    } else if (library.tracks.length) {
      selectedId = library.tracks[0].id;
    }

    if (state) {
      if (state.shuffle) audio.setShuffle(true);
      if (state.repeat && state.repeat !== "off") audio.setRepeat(state.repeat);
    }

    renderAll();
    var track = selectedId ? byId.get(selectedId) : null;
    renderNow(track);
    updateTransportAvailability();

    /* Restored folder tracks are backed by file handles, not copied blobs.
       Queue them now; the resolver opens and permission-checks the file when
       it is actually played. */
    audio.setQueue(queueTracks);

    if (track && state && state.trackId === track.id && track.url) {
      restoring = true;
      audio.prepare(track, library.tracks, state.position || 0);
      window.setTimeout(function () { restoring = false; }, 1600);
    }

    if (!library.importing) showStatus("", false);
    updateMini();
    syncDockSpace();
    checkAccess();
    updateStorage();
  }

  /* ---- Library events ---------------------------------------------------- */

  library.addEventListener("track", function (event) {
    var track = event.detail.track;
    byId.set(track.id, track);
    if (!selectedId) {
      selectedId = track.id;
      renderNow(track);
    }
    if (ready) scheduleRender();
  });

  library.addEventListener("trackremove", function () {
    if (ready) scheduleRender();
  });

  library.addEventListener("access", function () { checkAccess(); });

  library.addEventListener("trackupdate", function (event) {
    var track = event.detail.track;
    updateTileState(track);
    if (selectedId && selectedId === track.id) renderNow(track);
    if (artists) artists.sync(library.tracks);
    checkAccess();
  });

  library.addEventListener("trackerror", function (event) {
    if (window.console && console.warn) {
      console.warn("MUZIC: skipped a file", event.detail.file && event.detail.file.name, event.detail.error);
    }
  });

  library.addEventListener("importstart", function (event) {
    showStatus("Reading " + event.detail.total + " file" +
      (event.detail.total === 1 ? "" : "s") + "\u2026", true);
  });

  library.addEventListener("importprogress", function (event) {
    var detail = event.detail;
    showStatus("Reading " + detail.loaded + " of " + detail.total + "\u2026", true);
  });

  library.addEventListener("saveprogress", function (event) {
    var detail = event.detail;
    if (!detail.total) return;
    showStatus("Saving " + detail.loaded + " of " + detail.total + "\u2026", true);
  });

  library.addEventListener("storageerror", function () {
    if (storageWarningShown) return;
    storageWarningShown = true;
    showToast("This browser couldn't save the library. Tracks will last for this visit.", "error");
  });

  library.addEventListener("importend", function (event) {
    var detail = event.detail;
    window.clearTimeout(statusTimer);

    if (!detail.total) {
      showStatus("", false);
      showToast("No audio files found.", "error");
      return;
    }

    scheduleRender();
    updateStorage();

    if (detail.added || detail.updated) {
      var sessionOnly = detail.sessionOnly || 0;
      var savedCount = detail.saved || 0;
      var updated = detail.updated || 0;
      var parts = [];
      var savedNote = "";

      if (detail.added) {
        parts.push(detail.added + " track" + (detail.added === 1 ? "" : "s") + " added");
      }
      if (updated) {
        parts.push(updated + " reconnected");
      }

      if (detail.added) {
        if (savedCount && !sessionOnly && !detail.unsaved) {
          savedNote = " \u00B7 folder linked, files stay on disk";
        } else if (sessionOnly && sessionOnly === detail.added) {
          savedNote = " \u00B7 audio is session-only, re-add after reload to play";
        } else if (sessionOnly) {
          savedNote = " \u00B7 " + sessionOnly + " of " + detail.added +
            " need reselect after reload";
        }
        if (detail.unsaved) {
          savedNote += " \u00B7 " + detail.unsaved + " could not be remembered";
        }
      }

      var skippedNote = detail.skipped ? " \u00B7 " + detail.skipped + " skipped" : "";
      showStatus(parts.join(" \u00B7 ") + skippedNote, true);
      showToast(parts.join(" \u00B7 ") + skippedNote + savedNote + ".");
    } else {
      showStatus("", false);
      showToast("No playable audio found.", "error");
    }

    statusTimer = window.setTimeout(function () { showStatus("", false); }, 2600);
    updateMini();
  });

  /* ---- Playback events --------------------------------------------------- */

  audio.addEventListener("trackchange", function (event) {
    var track = event.detail.track;
    if (!track) {
      selectedId = "";
      renderNow(null);
      markActive("");
      if (isPlayerView()) document.title = "MUZIC \u2014 web player";
      updateTransportAvailability();
      updateMini();
      savePlaybackState(true);
      return;
    }

    selectedId = track.id;
    if (!byId.has(track.id)) byId.set(track.id, track);
    renderNow(track);
    markActive(track.id);
    focusAlbumOf(track.id, true, true);
    if (isPlayerView()) document.title = track.title + " \u2014 MUZIC";
    updateTransportAvailability();
    updateMini();
    savePlaybackState(true);
  });

  audio.addEventListener("time", function (event) {
    if (!audio.track) return;
    var current = event.detail.current;
    var duration = event.detail.duration;
    if (duration > 0) {
      els.dockSeek.disabled = false;
      els.dockSeek.value = String(Math.round((current / duration) * 1000));
      setRangeFill(els.dockSeek, (current / duration) * 100);
      els.dockCurrent.textContent = formatTime(current);
      els.dockTotal.textContent = formatRemaining(duration, current);
    }
    updateMiniProgress();
    savePlaybackState(false);
  });

  audio.addEventListener("duration", function (event) {
    var track = event.detail.track;
    if (track && audio.track && track.id === audio.track.id) {
      els.dockSeek.disabled = !(event.detail.duration > 0);
      els.dockTotal.textContent = formatRemaining(event.detail.duration, els.audio.currentTime || 0);
    }
  });

  audio.addEventListener("state", function (event) {
    if (event.detail.playing) {
      window.dispatchEvent(new CustomEvent("muzic:localplay"));
    }
    updatePlayState(event.detail.playing);
    savePlaybackState(false);
  });

  audio.addEventListener("volume", function () {
    /* Volume is not exposed on this page; keep the engine API happy. */
  });

  audio.addEventListener("mode", function () {
    updateMode();
    savePlaybackState(true);
  });

  audio.addEventListener("error", function (event) {
    var track = event.detail.track;
    showToast("Could not play " + (track ? track.title : "this file") +
      ". The browser may not support the format.", "error");
  });

  audio.addEventListener("trackunavailable", function (event) {
    var error = event.detail && event.detail.error;
    var track = event.detail && event.detail.track;
    var message = "Re-add this music to play it again.";
    if (error && error.code === "permission") {
      message = "Folder access was not granted. Use Add folder to reconnect it.";
    } else if (error && error.code === "missing") {
      message = "This file moved or is no longer on disk.";
    }
    showToast(track ? track.title + " \u00B7 " + message : message, "error");
  });

  audio.addEventListener("playerror", function (event) {
    if (event.detail.error && event.detail.error.name === "NotAllowedError") {
      showToast("Press play again to allow audio in this tab.", "error");
    }
  });

  /* ---- Controls ---------------------------------------------------------- */

  els.dockPlay.addEventListener("click", function () {
    if (audio.track) audio.toggle();
    else playSelected();
  });

  els.dockPrevious.addEventListener("click", function () {
    if (audio.track) audio.previous();
    else playSelected();
  });

  els.dockNext.addEventListener("click", function () {
    if (audio.track) audio.next(true);
    else playSelected();
  });

  els.dockShuffle.addEventListener("click", function () {
    audio.setShuffle(!audio.shuffle);
  });

  els.dockRepeat.addEventListener("click", function () {
    audio.setRepeat(audio.repeat === "off" ? "all" : audio.repeat === "all" ? "one" : "off");
  });

  if (els.dockLike) {
    els.dockLike.addEventListener("click", function () {
      var track = audio.track || byId.get(selectedId);
      if (!track) return;
      if (likedTracks.has(track.id)) likedTracks.delete(track.id);
      else likedTracks.add(track.id);
      saveLiked();
      updateLike(track);
    });
  }

  if (els.dockLocate) {
    els.dockLocate.addEventListener("click", function () {
      var id = audio.track ? audio.track.id : selectedId;
      if (id) focusAlbumOf(id, true, false);
    });
  }

  if (els.dockToggle) {
    els.dockToggle.addEventListener("click", function () {
      manualDock = !dockCollapsedState;
      applyDockState();
    });
  }

  els.dockSeek.addEventListener("input", function () {
    if (!audio.track || !isFinite(els.audio.duration) || els.audio.duration <= 0) return;
    var seconds = (Number(els.dockSeek.value) / 1000) * els.audio.duration;
    audio.seek(seconds);
    setRangeFill(els.dockSeek, (seconds / els.audio.duration) * 100);
    els.dockCurrent.textContent = formatTime(seconds);
    els.dockTotal.textContent = formatRemaining(els.audio.duration, seconds);
  });

  function setSearchOpen(open) {
    if (!els.fabSearchWrap) return;
    els.fabSearchWrap.classList.toggle("is-open", open);
    if (els.fabSearchBtn) els.fabSearchBtn.setAttribute("aria-expanded", open ? "true" : "false");
    els.search.tabIndex = open ? 0 : -1;
    els.search.setAttribute("aria-hidden", open ? "false" : "true");
    if (els.fabSearchField) {
      els.fabSearchField.inert = !open;
      els.fabSearchField.setAttribute("aria-hidden", open ? "false" : "true");
    }
    if (els.searchClose) els.searchClose.tabIndex = open ? 0 : -1;
    if (open) {
      window.setTimeout(function () {
        if (els.fabSearchWrap.classList.contains("is-open")) els.search.focus();
      }, 190);
    } else {
      els.search.blur();
    }
  }

  if (els.fabSearchBtn) {
    els.fabSearchBtn.addEventListener("click", function () { setSearchOpen(true); });
  }

  if (els.searchClose) {
    els.searchClose.addEventListener("click", function () {
      els.search.value = "";
      query = "";
      renderAll();
      setSearchOpen(false);
      if (els.fabSearchBtn) els.fabSearchBtn.focus();
    });
  }

  els.search.addEventListener("input", function () {
    query = normalize(els.search.value);
    window.clearTimeout(searchTimer);
    searchTimer = window.setTimeout(renderAll, 70);
  });

  els.search.addEventListener("keydown", function (event) {
    if (event.key === "Escape") {
      els.search.value = "";
      query = "";
      renderAll();
      setSearchOpen(false);
      if (els.fabSearchBtn) els.fabSearchBtn.focus();
    }
  });

  els.clear.addEventListener("click", function () {
    if (!library.tracks.length) return;
    if (!window.confirm("Remove all " + library.tracks.length +
      " saved tracks from this browser?")) return;
    audio.stop();
    library.clear();
    byId.clear();
    filtered = [];
    selectedId = "";
    query = "";
    els.search.value = "";
    lastStateSave = 0;
    els.reconnect.hidden = true;
    renderAll();
    updateStorage();
    renderNow(null);
    updateMini();
    syncDockSpace();
    showToast("Library removed from this browser.");
  });

  /* ---- Mini player ------------------------------------------------------- */

  if (els.miniOpen) {
    els.miniOpen.addEventListener("click", function () {
      window.location.hash = "#/player";
    });
  }
  if (els.miniPlay) {
    els.miniPlay.addEventListener("click", function () {
      if (audio.track) audio.toggle();
      else playSelected();
    });
  }
  if (els.miniNext) {
    els.miniNext.addEventListener("click", function () {
      if (audio.track) audio.next(true);
      else playSelected();
    });
  }

  /* ---- Import ------------------------------------------------------------ */

  document.querySelectorAll("[data-add-files]").forEach(function (button) {
    button.addEventListener("click", pickFiles);
  });

  document.querySelectorAll("[data-add-folder]").forEach(function (button) {
    button.addEventListener("click", pickFolder);
  });

  els.fileInput.addEventListener("change", function () {
    var files = els.fileInput.files;
    if (files && files.length) runImport(library.addFiles(files));
    els.fileInput.value = "";
  });

  els.folderInput.addEventListener("change", function () {
    var files = els.folderInput.files;
    if (files && files.length) runImport(library.addFiles(files));
    els.folderInput.value = "";
  });

  window.addEventListener("dragenter", function (event) {
    if (!hasFiles(event)) return;
    event.preventDefault();
    dragDepth++;
    els.dropOverlay.hidden = false;
  });

  window.addEventListener("dragover", function (event) {
    if (!hasFiles(event)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
  });

  window.addEventListener("dragleave", function () {
    dragDepth = Math.max(0, dragDepth - 1);
    if (!dragDepth) els.dropOverlay.hidden = true;
  });

  window.addEventListener("drop", function (event) {
    if (!hasFiles(event)) return;
    event.preventDefault();
    dragDepth = 0;
    els.dropOverlay.hidden = true;
    runImport(library.addDataTransfer(event.dataTransfer));
  });

  /* ---- Keyboard ---------------------------------------------------------- */

  document.addEventListener("keydown", function (event) {
    if (event.defaultPrevented) return;
    var target = event.target;
    if (target && target.closest &&
        target.closest("input, textarea, select, button, a, [contenteditable]")) return;
    if (!isPlayerView()) return;

    if (event.code === "Space") {
      event.preventDefault();
      if (audio.track) audio.toggle();
      else playSelected();
      return;
    }

    if (event.key === "ArrowLeft") {
      event.preventDefault();
      if (audio.track) audio.previous();
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      if (audio.track) audio.next(true);
    }
  });

  /* ---- SPA view changes -------------------------------------------------- */

  document.addEventListener("muzic:route", function (event) {
    var view = event.detail && event.detail.view;
    if ((view === "radio" || view === "podcast") && audio.playing) audio.pause();
    if (view === "player") {
      window.requestAnimationFrame(function () {
        syncDockSpace();
        measureFlowGeometry();
        flow.refresh();
        if (selectedId) focusAlbumOf(selectedId, false, false);
        if (artists) artists.refresh();
        scheduleFlowMorph();
      });
      document.title = audio.track
        ? audio.track.title + " \u2014 MUZIC"
        : "MUZIC \u2014 web player";
    } else {
      manualDock = null;
      autoDockCollapsed = false;
      applyDockState();
      if (flow && flow.setPageMorphing) flow.setPageMorphing(false);
      if (flow && flow.setMorph) flow.setMorph(0, flowStripH);
      if (els.playerMain) {
        if (els.playerStage) {
          els.playerStage.style.height = "";
          els.playerStage.style.paddingBottom = "";
        }
        flowFadeValue = "";
        flowCaptionH = "";
        applyFlowFade(0);
        els.playerMain.classList.remove(
          "is-flow-morphing", "is-flow-faded", "is-flow-collapsed"
        );
      }
    }
    updateMini();
  });

  /* Radio and the local library share one output. The radio controller pauses
     its stream when a local track starts; in return, starting a live station
     pauses local playback instead of layering two sources. */
  window.addEventListener("muzic:radiochange", function (event) {
    var detail = event.detail || {};
    if (detail.playing && audio.playing) audio.pause();
    updateMini();
  });

  /* Podcasts are the third audio source. Starting an episode pauses the local
     library so the two outputs never layer. */
  window.addEventListener("muzic:podcastchange", function (event) {
    var detail = event.detail || {};
    if (detail.playing && audio.playing) audio.pause();
    updateMini();
  });

  window.addEventListener("scroll", function () {
    if (isPlayerView()) {
      pendingScrollY = Math.max(0, window.scrollY || window.pageYOffset || 0);
      hasPendingScrollY = true;
      lastPageScrollAt = Date.now();
      if (flow && flow.settleMotion) flow.settleMotion();
      scheduleFlowMorph();
    }
  }, { passive: true });
  window.addEventListener("pageshow", function () {
    measureFlowGeometry();
    scheduleFlowMorph();
  });
  window.setTimeout(function () {
    measureFlowGeometry();
    scheduleFlowMorph();
  }, 180);
  window.addEventListener("resize", function () {
    syncDockSpace();
    measureFlowGeometry();
    scheduleFlowMorph();
  }, { passive: true });
  if ("ResizeObserver" in window && els.dock) {
    new ResizeObserver(function () {
      syncDockSpace();
    }).observe(els.dock);
  }

  window.addEventListener("pagehide", function () { savePlaybackState(true); });
  document.addEventListener("visibilitychange", function () {
    if (document.hidden) savePlaybackState(true);
  });

  /* ---- Track list, artist link, reconnect button ------------------------ */

  els.dockArtist.addEventListener("click", function () {
    var id = els.dockArtist.dataset.trackId;
    if (id) revealArtistForTrack(byId.get(id));
  });

  els.flowArtist.addEventListener("click", function (event) {
    if (!event.target.closest(".flow-artist-link")) return;
    revealArtistForFocusedAlbum();
  });

  els.trackList.addEventListener("click", function (event) {
    var button = event.target.closest(".track-item");
    if (!button) return;
    var track = byId.get(button.dataset.trackId);
    if (track) playTrack(track);
  });

  els.reconnectBtn.addEventListener("click", function () {
    els.reconnectBtn.disabled = true;
    library.reconnect().then(function (outcome) {
      els.reconnectBtn.disabled = false;
      if (outcome.denied && !outcome.granted) {
        showToast("Access wasn't allowed. Choose Reconnect again and pick Allow.", "error");
      } else {
        var bits = [];
        if (outcome.added) bits.push(outcome.added + " new track" + (outcome.added === 1 ? "" : "s"));
        if (outcome.removed) bits.push(outcome.removed + " removed");
        showToast(bits.length ? "Music reconnected \u00B7 " + bits.join(" \u00B7 ") : "Music reconnected.");
      }
      checkAccess();
    }).catch(function () {
      els.reconnectBtn.disabled = false;
      showToast("Couldn't reconnect your music folder.", "error");
    });
  });

  if (typeof window.showDirectoryPicker !== "function" && els.emptyNote) {
    els.emptyNote.hidden = false;
  }

  /* ---- Initial state ----------------------------------------------------- */

  updateEmptyState();
  updateTransportAvailability();
  updateMode();
  renderNow(null);
  updatePlayState(false);
  updateMini();
  syncDockSpace();
  applyFlowMorph();
  showStatus("Checking your saved library\u2026", true);

  library.init().then(finishRestore).catch(function (error) {
    if (window.console && console.error) console.error("MUZIC restore failed", error);
    ready = true;
    finishRestore();
  });
})();
