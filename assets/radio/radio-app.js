/* MUZIC live radio — page controller.
   The globe fills the viewport; a collapsible glass browser and a compact dock
   hold Discover / Favourites / Search and the live transport. Directory
   strings never reach innerHTML; every element is created through the DOM and
   filled with textContent. */
(function () {
  "use strict";

  var Muzic = window.Muzic;
  if (!Muzic || !Muzic.RadioApi || !Muzic.RadioStore || !Muzic.RadioAudio || !Muzic.RadioTime) return;

  var util = Muzic.RadioUtil;
  var $ = function (id) { return document.getElementById(id); };

  var els = {
    root: $("radio-app"),
    globe: $("radio-globe"),
    panel: $("radio-panel"),
    panelBody: $("radio-panel-body"),
    panelToggle: $("radio-panel-toggle"),
    surprise: $("radio-surprise"),
    searchSlot: $("radio-search-slot"),
    searchField: $("radio-search-field"),
    searchToggle: $("radio-search-toggle"),
    searchClose: $("radio-search-close"),
    mapCount: $("radio-map-count"),
    zoomIn: $("radio-zoom-in"),
    zoomOut: $("radio-zoom-out"),
    resetView: $("radio-reset"),
    discover: $("radio-discover"),
    favourites: $("radio-favourites"),
    search: $("radio-search"),
    results: $("radio-results"),
    activeFilters: $("radio-active-filters"),
    filterBtn: $("radio-filter-btn"),
    sort: $("radio-sort"),
    tabs: document.querySelectorAll("[data-radio-tab]"),
    panels: document.querySelectorAll("[data-radio-panel]"),
    modal: $("radio-modal"),
    modalBody: $("radio-modal-body"),
    sleepModal: $("radio-sleep-modal"),
    sleepStatus: $("radio-sleep-status"),
    player: $("radio-player"),
    playerOpen: $("radio-player-open"),
    playerArt: $("radio-player-art"),
    playerTitle: $("radio-player-title"),
    playerSub: $("radio-player-sub"),
    playerSpinner: $("radio-player-spinner"),
    playerControls: $("radio-player-controls"),
    dockMeta: $("radio-dock-meta"),
    dockMetaLabel: $("radio-dock-meta-label"),
    dockMetaValue: $("radio-dock-meta-value"),
    volumeToggle: $("radio-volume-toggle"),
    volumePopover: $("radio-volume-popover"),
    volumeMute: $("radio-volume-mute"),
    volumeRange: $("radio-volume-range"),
    volumeValue: $("radio-volume-value"),
    toasts: $("toasts"),
    audio: $("radio-audio")
  };

  if (!els.root || !els.globe || !els.discover || !els.favourites || !els.results) return;

  var api = new Muzic.RadioApi();
  var store = new Muzic.RadioStore();
  var player = new Muzic.RadioAudio(els.audio || new Audio());
  var globe = null;

  var SECURE = window.location.protocol === "https:";
  var TTL = {
    popular: 3 * 60 * 60 * 1000,
    browse: 12 * 60 * 60 * 1000,
    globe: 3 * 60 * 60 * 1000,
    stats: 60 * 60 * 1000
  };
  var STALE_MAX = 30 * 24 * 60 * 60 * 1000;
  var SEED_URL = "assets/radio/globe-seed.json";
  var MAPLIBRE_SRC = "assets/vendor/maplibre-gl.js";
  var MAPLIBRE_CSS = "assets/vendor/maplibre-gl.css";
  var DEFAULT_FILTERS = {
    query: "",
    countryCode: null,
    tag: null,
    language: null,
    codec: null,
    minBitrate: 0,
    minVotes: 0,
    onlyOnline: true,
    onlyHttps: SECURE
  };

  var state = {
    started: false,
    visible: false,
    tab: "discover",
    browseTab: "genres",
    sort: "popular",
    filters: freshFilters(),
    catalog: {
      popular: [],
      tags: [],
      countries: [],
      languages: [],
      globe: [],
      stats: null
    },
    loading: { popular: false, browse: false, globe: false, stats: false },
    cacheStale: {
      popular: false, browse: false, globe: false, stats: false,
      tags: false, countries: false, languages: false
    },
    dirty: { discover: true, favourites: true, search: true },
    errors: { popular: null, browse: null, globe: null, stats: null },
    results: null,
    resultsLoading: false,
    resultsError: null,
    hasSearched: false,
    current: null,
    playing: false,
    buffering: false,
    error: null,
    queue: [],
    sleepRemaining: 0,
    sheetStation: null,
    lastDeepLink: "",
    searchTimer: 0,
    searchToken: 0,
    clockTimer: 0,
    seedLoading: false,
    globeFromSeed: false,
    mapReady: false,
    activeModal: "",
    panelOpen: false,
    panelOpener: null
  };

  /* ---- small DOM helpers ------------------------------------------------- */

  function freshFilters() {
    return Object.assign({}, DEFAULT_FILTERS);
  }

  function node(tag, className, text) {
    var element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined && text !== null) element.textContent = String(text);
    return element;
  }

  function button(label, className) {
    var element = node("button", className || "");
    element.type = "button";
    if (label !== undefined && label !== null) element.textContent = label;
    return element;
  }

  function clear(element) {
    while (element && element.firstChild) element.removeChild(element.firstChild);
  }

  function icon(name, extra) {
    var svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("class", "icon" + (extra ? " " + extra : ""));
    svg.setAttribute("aria-hidden", "true");
    var use = document.createElementNS("http://www.w3.org/2000/svg", "use");
    use.setAttribute("href", "#i-" + name);
    svg.appendChild(use);
    return svg;
  }

  function iconButton(name, label, className) {
    var element = button("", className || "radio-icon-btn");
    element.setAttribute("aria-label", label);
    element.title = label;
    element.appendChild(icon(name));
    return element;
  }

  function showToast(message, kind) {
    var region = els.toasts;
    if (!region) return;
    var toast = node("div", "toast" + (kind ? " toast-" + kind : ""), message);
    toast.setAttribute("role", "status");
    region.appendChild(toast);
    while (region.children.length > 3) region.firstElementChild.remove();
    window.setTimeout(function () {
      toast.classList.add("is-out");
      window.setTimeout(function () { toast.remove(); }, 260);
    }, 4200);
  }

  var noteTimer = 0;

  /* Native dialogs live in the browser's top layer, above the fixed toast
     stack. While a station sheet is open, feedback belongs inside it. */
  function notify(message, kind) {
    if (els.modal && els.modal.open && state.activeModal === "station" && els.modalBody) {
      var note = document.getElementById("radio-sheet-note");
      if (!note) {
        note = node("p", "radio-sheet-note");
        note.id = "radio-sheet-note";
        note.setAttribute("role", "status");
        els.modalBody.appendChild(note);
      }
      note.textContent = message;
      note.classList.toggle("is-error", kind === "error");
      note.hidden = false;
      if (noteTimer) window.clearTimeout(noteTimer);
      noteTimer = window.setTimeout(function () {
        if (note) note.hidden = true;
      }, 4200);
      return;
    }
    showToast(message, kind);
  }

  function cleanStations(list) {
    if (!Array.isArray(list)) return [];
    var out = [];
    var seen = Object.create(null);
    list.forEach(function (entry) {
      var station = util.snapshot(entry);
      if (!station || seen[station.id]) return;
      seen[station.id] = true;
      out.push(station);
    });
    return out;
  }

  function cleanTags(list) {
    if (!Array.isArray(list)) return [];
    var out = [];
    var seen = Object.create(null);
    list.forEach(function (entry) {
      if (!entry) return;
      var name = util.text(entry.name, 60);
      var key = name.toLowerCase();
      if (!name || seen[key] || out.length >= 240) return;
      seen[key] = true;
      out.push({ name: name, count: util.number(entry.count, 0, 100000) });
    });
    return out;
  }

  function cleanCountries(list) {
    if (!Array.isArray(list)) return [];
    var out = [];
    var seen = Object.create(null);
    list.forEach(function (entry) {
      if (!entry) return;
      var code = util.text(entry.code, 2).toUpperCase();
      if (!code || seen[code] || out.length >= 240) return;
      seen[code] = true;
      out.push({
        code: code,
        name: util.text(entry.name, 80) || code,
        count: util.number(entry.count, 0, 100000)
      });
    });
    return out;
  }

  function cleanStats(value) {
    if (!value || typeof value !== "object") return null;
    var stations = util.number(value.stations, 0, 10000000);
    var countries = util.number(value.countries, 0, 10000);
    if (!stations && !countries) return null;
    return { stations: stations, countries: countries };
  }

  function cacheEntry(name, ttl) {
    if (typeof store.cachedEntry === "function") {
      var entry = store.cachedEntry(name, STALE_MAX);
      if (entry) return { data: entry.data, stale: entry.age > ttl };
    }
    var fresh = store.cached(name, ttl);
    return fresh ? { data: fresh, stale: false } : null;
  }

  function mergeStations(primary, extra) {
    var out = [];
    var seen = Object.create(null);
    function add(list) {
      if (!Array.isArray(list)) return;
      for (var i = 0; i < list.length; i++) {
        var station = list[i];
        if (!station || !station.id || seen[station.id]) continue;
        seen[station.id] = true;
        out.push(station);
      }
    }
    add(primary);
    add(extra);
    return out;
  }

  function hydrate() {
    var popular = cacheEntry("popular", TTL.popular);
    var tags = cacheEntry("tags", TTL.browse);
    var countries = cacheEntry("countries", TTL.browse);
    var languages = cacheEntry("languages", TTL.browse);
    var globe = cacheEntry("globe-streets", TTL.globe);
    var stats = cacheEntry("stats", TTL.stats);

    state.catalog.popular = cleanStations(popular && popular.data);
    state.catalog.tags = cleanTags(tags && tags.data);
    state.catalog.countries = cleanCountries(countries && countries.data);
    state.catalog.languages = cleanTags(languages && languages.data);
    state.catalog.globe = cleanStations(globe && globe.data);
    state.catalog.stats = cleanStats(stats && stats.data);

    state.cacheStale.popular = !!(popular && popular.stale);
    state.cacheStale.tags = !!(tags && tags.stale);
    state.cacheStale.countries = !!(countries && countries.stale);
    state.cacheStale.languages = !!(languages && languages.stale);
    state.cacheStale.globe = !!(globe && globe.stale);
    state.cacheStale.stats = !!(stats && stats.stale);
  }

  function stationPlace(station) {
    return util.place(station) || station.countryName || station.countryCode || "Live radio";
  }

  function stationMeta(station) {
    return [
      stationPlace(station),
      station.codec,
      station.bitrate > 0 ? station.bitrate + " kbps" : "",
      station.hls ? "HLS" : ""
    ].filter(Boolean).join(" \u00B7 ");
  }

  function stationTags(station) {
    return (station.tags || []).slice(0, 3).join(" \u00B7 ");
  }

  function logo(station, size) {
    var box = node("span", "radio-logo");
    box.style.width = size + "px";
    box.style.height = size + "px";
    box.style.fontSize = Math.max(12, Math.round(size * 0.32)) + "px";
    box.appendChild(icon("radio", "radio-logo-mark"));

    var source = util.upgradedUrl(station.favicon, true);
    if (source) {
      var image = document.createElement("img");
      image.alt = "";
      image.width = size;
      image.height = size;
      image.loading = "lazy";
      image.decoding = "async";
      image.referrerPolicy = "no-referrer";
      image.addEventListener("error", function () { image.remove(); });
      image.src = source;
      box.appendChild(image);
    }
    return box;
  }

  function emptyState(title, detail, actions) {
    var box = node("div", "radio-empty");
    box.appendChild(node("span", "radio-empty-glyph", "\u25C9"));
    box.appendChild(node("h3", "", title));
    box.appendChild(node("p", "", detail));
    if (actions && actions.length) {
      var row = node("div", "radio-empty-actions");
      actions.forEach(function (action) {
        var actionButton = button(action.label, action.primary ? "radio-btn radio-btn-primary" : "radio-btn");
        if (action.icon) actionButton.insertBefore(icon(action.icon), actionButton.firstChild);
        actionButton.addEventListener("click", action.onClick);
        row.appendChild(actionButton);
      });
      box.appendChild(row);
    }
    return box;
  }

  function errorCard(message, retry) {
    var card = node("div", "radio-error");
    card.appendChild(node("strong", "", "Radio is offline"));
    card.appendChild(node("p", "", message || "The station directory could not be reached."));
    var tryAgain = button("Try again", "radio-btn");
    tryAgain.addEventListener("click", retry);
    card.appendChild(tryAgain);
    return card;
  }

  function sectionHead(title, subtitle) {
    var head = node("div", "radio-section-head");
    head.appendChild(node("h3", "", title));
    if (subtitle) head.appendChild(node("p", "", subtitle));
    return head;
  }

  /* ---- data -------------------------------------------------------------- */

  function hasActiveFilters(filters) {
    var streamDefaultsChanged = !filters.onlyOnline ||
      filters.onlyHttps !== DEFAULT_FILTERS.onlyHttps;
    return !!(filters.query || filters.countryCode || filters.tag ||
      filters.language || filters.codec || filters.minBitrate > 0 ||
      filters.minVotes > 0 || streamDefaultsChanged);
  }

  async function loadPopular(force) {
    if (state.loading.popular) return;
    if (!force && state.catalog.popular.length && !state.cacheStale.popular) return;
    state.loading.popular = true;
    state.errors.popular = null;
    refreshTab("discover");
    try {
      var list = cleanStations(await api.popular(28));
      state.catalog.popular = list;
      state.cacheStale.popular = false;
      store.cache("popular", list);
    } catch (error) {
      state.errors.popular = error && error.message ? error.message : "Popular stations could not load.";
    } finally {
      state.loading.popular = false;
      refreshTab("discover");
    }
  }

  async function loadBrowse(force) {
    if (state.loading.browse) return;
    state.errors.browse = null;
    var jobs = [];
    if (force || !state.catalog.tags.length || state.cacheStale.tags) {
      jobs.push(api.tags(180).then(function (list) {
        state.catalog.tags = cleanTags(list);
        state.cacheStale.tags = false;
        store.cache("tags", state.catalog.tags);
      }).catch(function (error) {
        state.errors.browse = error && error.message ? error.message : "Genres could not load.";
      }));
    }
    if (force || !state.catalog.countries.length || state.cacheStale.countries) {
      jobs.push(api.countries(160).then(function (list) {
        state.catalog.countries = cleanCountries(list);
        state.cacheStale.countries = false;
        store.cache("countries", state.catalog.countries);
      }).catch(function (error) {
        state.errors.browse = error && error.message ? error.message : "Countries could not load.";
      }));
    }
    if (force || !state.catalog.languages.length || state.cacheStale.languages) {
      jobs.push(api.languages(120).then(function (list) {
        state.catalog.languages = cleanTags(list);
        state.cacheStale.languages = false;
        store.cache("languages", state.catalog.languages);
      }).catch(function (error) {
        state.errors.browse = error && error.message ? error.message : "Languages could not load.";
      }));
    }
    if (!jobs.length) return;

    state.loading.browse = true;
    refreshTab("discover");
    await Promise.allSettled(jobs);
    state.loading.browse = false;
    refreshTab("discover");
  }

  async function loadStats(force) {
    if (state.loading.stats) return;
    if (!force && state.catalog.stats && !state.cacheStale.stats) return;
    state.errors.stats = null;
    state.loading.stats = true;
    renderMapMeta();
    try {
      state.catalog.stats = cleanStats(await api.stats());
      if (state.catalog.stats) {
        state.cacheStale.stats = false;
        store.cache("stats", state.catalog.stats);
      }
    } catch (error) {
      state.errors.stats = error && error.message ? error.message : "Directory stats could not load.";
    } finally {
      state.loading.stats = false;
      renderMapMeta();
    }
  }

  async function loadGlobe(force) {
    if (state.loading.globe) return;
    if (!force && state.catalog.globe.length && !state.cacheStale.globe) {
      ensureGlobe();
      renderMapMeta();
      return;
    }
    state.loading.globe = true;
    state.errors.globe = null;
    renderMapMeta();
    try {
      /* If there is no cache and no seed, a small request gets dots on the
         globe in about a second; the full directory follows in the same
         task and is merged into the map without blanking it. */
      if (!state.catalog.globe.length) {
        try {
          var quick = cleanStations(await api.globeStations(320));
          if (quick.length) {
            state.catalog.globe = mergeStations(quick, state.catalog.globe);
            state.globeFromSeed = true;
            ensureGlobe();
            renderMapMeta();
          }
        } catch (quickError) {
          /* The small first request is only an optimization; still ask for
             the full directory if it fails. */
        }
      }

      var list = cleanStations(await api.globeStations(1800));
      if (list.length) {
        state.catalog.globe = list;
        state.cacheStale.globe = false;
        state.globeFromSeed = false;
        store.cache("globe-streets", list);
        ensureGlobe();
      }
    } catch (error) {
      state.errors.globe = error && error.message ? error.message : "The globe could not load stations.";
    } finally {
      state.loading.globe = false;
      renderMapMeta();
      if (state.visible && globe) globe.start();
    }
  }

  var seedPromise = null;

  function prefetchSeed() {
    if (seedPromise) return seedPromise;
    if (typeof fetch !== "function") {
      seedPromise = Promise.resolve(null);
      return seedPromise;
    }
    seedPromise = fetch(SEED_URL, {
      method: "GET",
      credentials: "omit",
      cache: "default"
    }).then(function (response) {
      if (!response.ok) throw new Error("HTTP " + response.status);
      return response.json();
    }).catch(function () {
      return null;
    });
    return seedPromise;
  }

  function loadSeed() {
    if (state.seedLoading || state.catalog.globe.length) return Promise.resolve();
    state.seedLoading = true;
    return prefetchSeed().then(function (rows) {
      if (state.catalog.globe.length) return;
      var seed = cleanStations(rows);
      if (!seed.length) return;
      state.catalog.globe = seed;
      state.globeFromSeed = true;
      ensureGlobe();
      renderMapMeta();
      if (state.visible && globe && !document.hidden) globe.start();
    }).finally(function () {
      state.seedLoading = false;
    });
  }

  /* ---- globe ------------------------------------------------------------- */

  /* ---- map engine and network hints -------------------------------------- */

  var mapLibrePromise = null;

  function addResourceHint(rel, href, crossOrigin) {
    if (!href) return;
    var key = rel + "|" + href;
    var selector = 'link[data-radio-hint="' + key.replace(/"/g, "") + '"]';
    if (document.querySelector(selector)) return;
    var link = document.createElement("link");
    link.rel = rel;
    link.href = href;
    link.setAttribute("data-radio-hint", key);
    if (crossOrigin) link.crossOrigin = "anonymous";
    document.head.appendChild(link);
  }

  function addMapResourceHints() {
    addResourceHint("preconnect", "https://basemaps.cartocdn.com", true);
    addResourceHint("preconnect", "https://tiles.basemaps.cartocdn.com", true);
    addResourceHint("dns-prefetch", "https://basemaps.cartocdn.com");
    addResourceHint("dns-prefetch", "https://tiles.basemaps.cartocdn.com");
    addResourceHint("preconnect", "https://all.api.radio-browser.info", true);
    addResourceHint("dns-prefetch", "https://all.api.radio-browser.info");
  }

  function loadMapLibre() {
    if (window.maplibregl) {
      state.mapReady = true;
      return Promise.resolve(true);
    }
    if (mapLibrePromise) return mapLibrePromise;

    addMapResourceHints();
    if (!document.querySelector('link[data-maplibre-css]')) {
      var css = document.createElement("link");
      css.rel = "stylesheet";
      css.href = MAPLIBRE_CSS;
      css.setAttribute("data-maplibre-css", "");
      document.head.appendChild(css);
    }

    mapLibrePromise = new Promise(function (resolve) {
      var script = document.createElement("script");
      script.src = MAPLIBRE_SRC;
      script.async = true;
      script.setAttribute("data-maplibre-js", "");
      script.onload = function () {
        state.mapReady = !!window.maplibregl;
        if (state.started) {
          ensureGlobe();
          if (state.visible && globe && !document.hidden) {
            globe.resize();
            globe.start();
          }
        }
        resolve(!!window.maplibregl);
      };
      script.onerror = function () {
        mapLibrePromise = null;
        resolve(false);
      };
      document.head.appendChild(script);
    });
    return mapLibrePromise;
  }

  function isDarkTheme() {
    var theme = document.documentElement.dataset.theme || "";
    if (theme === "light") return false;
    if (theme === "dark") return true;
    return !(window.matchMedia && window.matchMedia("(prefers-color-scheme: light)").matches);
  }

  function ensureGlobe() {
    if (!els.globe || typeof Muzic.RadioGlobe !== "function") return;
    if (!globe) {
      globe = new Muzic.RadioGlobe(els.globe, {
        isDark: isDarkTheme(),
        onSelect: function (station) { openStation(station); }
      });
    }
    globe.setStations(state.catalog.globe, store.favouriteIds(), state.current ? state.current.id : "");
    globe.setFavourites(store.favouriteIds());
    globe.setCurrent(state.current ? state.current.id : "");
    globe.setTheme(isDarkTheme());
    globe.setPanelOpen(state.panelOpen);
  }

  function refreshGlobeCurrent() {
    if (globe) globe.setCurrent(state.current ? state.current.id : "");
  }

  function flyToStation(station) {
    if (!station || station.lat === null || station.lat === undefined ||
        station.lon === null || station.lon === undefined) return;
    ensureGlobe();
    if (globe) globe.flyToStation(station);
  }

  /* ---- navigation -------------------------------------------------------- */

  function invalidate(name) {
    if (name === "browse") {
      state.dirty.discover = true;
      return;
    }
    if (Object.prototype.hasOwnProperty.call(state.dirty, name)) state.dirty[name] = true;
  }

  function refreshTab(name) {
    state.dirty[name] = true;
    if (state.visible && state.tab === name) renderTab(name, true);
  }

  function renderTab(name, force) {
    if (!force && state.tab !== name) {
      if (Object.prototype.hasOwnProperty.call(state.dirty, name)) state.dirty[name] = true;
      return;
    }
    if (name === "favourites") renderFavourites();
    else if (name === "search") renderSearchResults();
    else renderDiscover();
  }

  function setTab(name) {
    if (name !== "discover" && name !== "favourites" && name !== "search") return;
    state.tab = name;
    els.tabs.forEach(function (tab) {
      var active = tab.dataset.radioTab === name;
      tab.classList.toggle("is-active", active);
      tab.setAttribute("aria-selected", active ? "true" : "false");
      tab.tabIndex = active ? 0 : -1;
    });
    els.panels.forEach(function (panel) {
      panel.hidden = panel.dataset.radioPanel !== name;
    });
    renderTab(name, true);
    if (name === "discover" && !state.catalog.globe.length &&
        !state.loading.globe && !state.seedLoading) {
      loadGlobe(false);
    }
  }

  function selectTab(name) {
    expandPanel(name, { focus: false });
  }

  function expandPanel(name, options) {
    var opts = options || {};
    if (!els.panel) return;
    if (name && state.tab !== name) setTab(name);

    var wasOpen = state.panelOpen;
    state.panelOpen = true;
    els.panel.classList.add("is-open");
    if (globe) globe.setPanelOpen(true);
    if (els.panelBody) {
      els.panelBody.removeAttribute("inert");
      els.panelBody.setAttribute("aria-hidden", "false");
    }
    if (els.panelToggle) {
      els.panelToggle.setAttribute("aria-expanded", "true");
      els.panelToggle.setAttribute("aria-label", "Collapse station browser");
      els.panelToggle.title = "Collapse station browser";
    }

    if (!wasOpen) {
      var active = document.activeElement;
      state.panelOpener = active && active !== document.body &&
        els.panel.contains(active) === false ? active : null;
      if (opts.focus !== false) {
        var target = els.panel.querySelector(".radio-tab.is-active") || els.panelToggle;
        if (target) target.focus();
      }
    }
    syncDockHeight();
  }

  function collapsePanel(options) {
    var opts = options || {};
    if (!els.panel) return;
    var wasOpen = state.panelOpen;
    state.panelOpen = false;
    els.panel.classList.remove("is-open");
    if (globe) globe.setPanelOpen(false);
    if (els.panelBody) {
      els.panelBody.setAttribute("aria-hidden", "true");
      els.panelBody.setAttribute("inert", "");
    }
    if (els.panelToggle) {
      els.panelToggle.setAttribute("aria-expanded", "false");
      els.panelToggle.setAttribute("aria-label", "Expand station browser");
      els.panelToggle.title = "Expand station browser";
    }

    var opener = state.panelOpener;
    state.panelOpener = null;
    if (wasOpen && opts.restoreFocus !== false) {
      if (opener && document.contains(opener) && typeof opener.focus === "function") {
        opener.focus();
      } else if (els.panel.contains(document.activeElement)) {
        var tab = els.panel.querySelector(".radio-tab.is-active");
        if (tab) tab.focus();
      }
    }
  }

  function togglePanel() {
    if (state.panelOpen) collapsePanel({ restoreFocus: false });
    else expandPanel(state.tab, { focus: false });
  }

  /* The search field morphs out of the right-hand control column. */
  function searchFieldOpen() {
    return !!(els.searchSlot && els.searchSlot.classList.contains("is-open"));
  }

  function openSearchField() {
    if (!els.searchSlot) return;
    els.searchSlot.classList.add("is-open");
    if (els.searchField) {
      els.searchField.removeAttribute("inert");
      els.searchField.setAttribute("aria-hidden", "false");
    }
    if (els.searchToggle) {
      els.searchToggle.setAttribute("aria-expanded", "true");
      els.searchToggle.setAttribute("aria-label", "Close station search");
      els.searchToggle.title = "Close search";
    }
    if (els.search) {
      try { els.search.focus({ preventScroll: true }); }
      catch (error) { els.search.focus(); }
    }
  }

  function closeSearchField(restoreFocus) {
    if (!searchFieldOpen()) return;
    els.searchSlot.classList.remove("is-open");
    if (els.searchField) {
      els.searchField.setAttribute("aria-hidden", "true");
      els.searchField.setAttribute("inert", "");
    }
    if (els.searchToggle) {
      els.searchToggle.setAttribute("aria-expanded", "false");
      els.searchToggle.setAttribute("aria-label", "Search stations");
      els.searchToggle.title = "Search stations";
      if (restoreFocus) els.searchToggle.focus();
    }
  }

  /* Keep the browser panel stacked on the real dock height. */
  function syncDockHeight() {
    if (!els.player) return;
    var height = 0;
    if (!els.player.hidden) {
      var rect = els.player.getBoundingClientRect();
      height = rect && rect.height ? rect.height : els.player.offsetHeight;
    }
    document.documentElement.style.setProperty("--radio-dock-h", Math.round(height || 0) + "px");
  }

  function onRoute(event) {
    var view = event && event.detail ? event.detail.view : "";
    state.visible = view === "radio";
    if (state.visible) {
      var wasStarted = state.started;
      addMapResourceHints();
      loadMapLibre();
      ensureInit();
      ensureGlobe();
      if (state.globeFromSeed && !state.loading.globe) loadGlobe(true);
      else if (wasStarted && !state.catalog.globe.length &&
          !state.loading.globe && !state.seedLoading) {
        /* The seed finished (or failed) while another view was open. */
        loadGlobe(true);
      }
      if (globe) {
        globe.resize();
        if (!document.hidden) globe.start();
      }
      renderAll();
      if (window.location.hash.indexOf("?station=") === -1 && els.modal && els.modal.open) {
        closeModal();
      }
      handleDeepLink();
    } else {
      if (globe) globe.stop();
      closeSearchField(false);
      collapsePanel({ restoreFocus: false });
      if (els.modal && els.modal.open) closeModal();
      if (els.sleepModal && els.sleepModal.open) els.sleepModal.close();
      if ((view === "player" || view === "podcast") && (state.playing || state.buffering)) player.pause();
    }
    syncChrome();
  }

  function ensureInit() {
    if (state.started) return;
    state.started = true;
    hydrate();
    renderAll();
    if (!state.catalog.popular.length || state.cacheStale.popular) loadPopular(false);
    if (!state.catalog.tags.length || !state.catalog.countries.length ||
        !state.catalog.languages.length || state.cacheStale.tags ||
        state.cacheStale.countries || state.cacheStale.languages) {
      loadBrowse(false);
    }
    if (!state.catalog.stats || state.cacheStale.stats) loadStats(false);
    ensureGlobe();

    if (state.catalog.globe.length) {
      /* Cached full globe: visible now. Refresh it only when stale. */
      if (state.cacheStale.globe) window.setTimeout(function () { loadGlobe(false); }, 500);
    } else {
      /* A same-origin seed renders dots immediately; the live full directory
         replaces it in the background. If the seed is unavailable the loader
         falls back to a quick 320-station request first. */
      loadSeed().finally(function () {
        if (state.visible) loadGlobe(true);
      });
    }

    state.clockTimer = window.setInterval(function () {
      if (state.visible) updateSheetTime();
      updateDockTime();
    }, 30000);
  }

  /* ---- rendering: map meta ----------------------------------------------- */

  function renderMapMeta() {
    if (els.mapCount) {
      var stats = state.catalog.stats;
      if (stats && stats.stations) {
        els.mapCount.textContent = stats.stations.toLocaleString() + " stations \u00B7 " +
          (stats.countries ? stats.countries.toLocaleString() + " countries" : "worldwide");
      } else if (state.catalog.globe.length) {
        els.mapCount.textContent = state.catalog.globe.length.toLocaleString() + " stations on the globe";
      } else if (state.errors.globe && !state.loading.globe) {
        els.mapCount.textContent = "Station directory unavailable";
      } else if (state.loading.globe) {
        els.mapCount.textContent = "Tuning the world\u2026";
      } else {
        els.mapCount.textContent = "Live radio directory";
      }
    }
  }

  function surpriseMe() {
    var pool = state.catalog.globe.length ? state.catalog.globe
      : (state.catalog.popular.length ? state.catalog.popular : state.results);
    if (!pool || !pool.length) {
      showToast("The directory is still loading. Try again in a moment.", "error");
      return;
    }
    var station = pool[Math.floor(Math.random() * pool.length)];
    playStation(station, pool);
    ensureGlobe();
    if (globe) {
      globe.setCurrent(station.id);
      flyToStation(station);
    }
  }

  /* ---- rendering: discover ---------------------------------------------- */

  function renderDiscover() {
    if (!els.discover) return;
    state.dirty.discover = false;
    clear(els.discover);
    var popular = state.catalog.popular;
    var tags = state.catalog.tags;
    var countries = state.catalog.countries;
    var languages = state.catalog.languages;

    if (!popular.length && !tags.length && state.loading.popular && state.loading.browse) {
      els.discover.appendChild(skeletonSection("Popular now"));
      els.discover.appendChild(skeletonSection("Browse collections"));
      return;
    }

    if (state.errors.popular && !popular.length) {
      els.discover.appendChild(errorCard(state.errors.popular, function () { loadPopular(true); }));
    }

    var popularSection = node("section", "radio-section");
    popularSection.appendChild(sectionHead("Popular now", "Most-clicked stations on Radio Browser"));
    if (popular.length) {
      var row = node("div", "radio-card-row");
      var popularFragment = document.createDocumentFragment();
      popular.slice(0, 20).forEach(function (station) {
        popularFragment.appendChild(renderCard(station));
      });
      row.appendChild(popularFragment);
      popularSection.appendChild(row);
    } else if (state.loading.popular) {
      popularSection.appendChild(skeletonRow(4));
    }
    els.discover.appendChild(popularSection);

    var collections = buildCollections(tags, countries);
    if (collections.length) {
      var collectionSection = node("section", "radio-section");
      collectionSection.appendChild(sectionHead("Browse collections", "Genres and places worth getting lost in"));
      var collectionRow = node("div", "radio-collection-row");
      var collectionFragment = document.createDocumentFragment();
      collections.forEach(function (collection, index) {
        collectionFragment.appendChild(renderCollection(collection, index));
      });
      collectionRow.appendChild(collectionFragment);
      collectionSection.appendChild(collectionRow);
      els.discover.appendChild(collectionSection);
    }

    var browseSection = node("section", "radio-section");
    browseSection.appendChild(sectionHead("Browse", "Pick a genre, country or language"));
    var pills = node("div", "radio-pills");
    [["genres", "Genres"], ["countries", "Countries"], ["languages", "Languages"]].forEach(function (pair) {
      var pill = button(pair[1], "radio-pill" + (state.browseTab === pair[0] ? " is-active" : ""));
      pill.setAttribute("aria-pressed", state.browseTab === pair[0] ? "true" : "false");
      pill.addEventListener("click", function () {
        state.browseTab = pair[0];
        renderDiscover();
      });
      pills.appendChild(pill);
    });
    browseSection.appendChild(pills);

    var chipWrap = node("div", "radio-chip-row");
    var chips = state.browseTab === "genres" ? tags.slice(0, 30)
      : state.browseTab === "countries" ? countries.slice(0, 30)
      : languages.slice(0, 30);
    if (!chips.length && state.loading.browse) {
      chipWrap.appendChild(node("span", "radio-inline-loading", "Loading\u2026"));
    } else if (!chips.length && state.errors.browse) {
      chipWrap.appendChild(node("span", "radio-inline-error", "Could not load this list."));
    } else {
      var chipFragment = document.createDocumentFragment();
      chips.forEach(function (entry) {
        var chip = button("", "radio-chip");
        chip.appendChild(document.createTextNode(entry.name));
        chip.appendChild(node("b", "", String(entry.count)));
        chip.addEventListener("click", function () {
          if (state.browseTab === "genres") applyFilter({ tag: entry.name });
          else if (state.browseTab === "countries") applyFilter({ countryCode: entry.code });
          else applyFilter({ language: entry.name });
        });
        chipFragment.appendChild(chip);
      });
      chipWrap.appendChild(chipFragment);
    }
    browseSection.appendChild(chipWrap);
    if (state.errors.browse && (tags.length || countries.length || languages.length)) {
      var refresh = node("p", "radio-inline-error", "Some browse lists could not refresh. ");
      var refreshButton = button("Retry", "radio-link");
      refreshButton.addEventListener("click", function () { loadBrowse(true); });
      refresh.appendChild(refreshButton);
      browseSection.appendChild(refresh);
    }
    els.discover.appendChild(browseSection);
  }

  function skeletonSection(title) {
    var section = node("section", "radio-section");
    section.appendChild(sectionHead(title, "Loading\u2026"));
    section.appendChild(skeletonRow(4));
    return section;
  }

  function skeletonRow(count) {
    var row = node("div", "radio-card-row");
    for (var i = 0; i < count; i++) row.appendChild(node("span", "radio-skeleton-card"));
    return row;
  }

  function skeletonList(count) {
    var list = node("div", "radio-skeleton-list");
    for (var i = 0; i < count; i++) list.appendChild(node("span", "radio-skeleton-line"));
    return list;
  }

  function buildCollections(tags, countries) {
    var list = [];
    tags.slice(0, 6).forEach(function (tag) {
      list.push({
        title: tag.name.charAt(0).toUpperCase() + tag.name.slice(1),
        subtitle: tag.count.toLocaleString() + " stations",
        tag: tag.name
      });
    });
    countries.slice(0, 4).forEach(function (country) {
      list.push({
        title: country.name,
        subtitle: "Sounds of " + country.name,
        countryCode: country.code
      });
    });
    return list;
  }

  function renderCollection(collection, index) {
    var card = button("", "radio-collection accent-" + (index % 3));
    card.appendChild(node("span", "radio-collection-kicker", collection.countryCode ? "COUNTRY" : "GENRE"));
    card.appendChild(node("strong", "", collection.title));
    card.appendChild(node("span", "", collection.subtitle));
    card.appendChild(icon("chevron", "radio-collection-arrow"));
    card.addEventListener("click", function () {
      if (collection.tag) applyFilter({ tag: collection.tag });
      else applyFilter({ countryCode: collection.countryCode });
    });
    return card;
  }

  /* ---- rendering: station cards and rows -------------------------------- */

  function renderCard(station) {
    var card = node("article", "radio-card");
    var main = button("", "radio-card-main");
    var art = node("span", "radio-card-art");
    art.appendChild(logo(station, 88));
    if (store.isFavourite(station.id)) art.appendChild(icon("heart", "icon--fill radio-card-fav"));
    main.appendChild(art);
    var copy = node("span", "radio-card-copy");
    copy.appendChild(node("strong", "", station.name));
    copy.appendChild(node("span", "", stationPlace(station) || stationTags(station)));
    main.appendChild(copy);
    main.addEventListener("click", function () { openStation(station); });
    card.appendChild(main);

    var play = iconButton("play", "Play " + station.name, "radio-card-play");
    clear(play);
    play.appendChild(icon("play", "icon--fill"));
    play.addEventListener("click", function () { playStation(station); });
    card.appendChild(play);
    return card;
  }

  function renderRow(station, list) {
    var current = state.current && state.current.id === station.id;
    var row = node("div", "radio-row" + (current ? " is-current" : ""));
    var main = button("", "radio-row-main");
    main.appendChild(logo(station, 52));
    var copy = node("span", "radio-row-copy");
    var title = node("span", "radio-row-title");
    title.appendChild(node("strong", "", station.name));
    copy.appendChild(title);
    copy.appendChild(node("span", "radio-row-meta", stationMeta(station)));
    if (station.tags.length) copy.appendChild(node("span", "radio-row-tags", stationTags(station)));
    main.appendChild(copy);
    main.addEventListener("click", function () { openStation(station); });
    row.appendChild(main);

    var isFavourite = store.isFavourite(station.id);
    var fav = iconButton(isFavourite ? "heart" : "heart", isFavourite ? "Remove favourite" : "Add favourite", "radio-icon-btn");
    if (isFavourite) {
      clear(fav);
      fav.appendChild(icon("heart", "icon--fill"));
      fav.classList.add("is-active");
    }
    fav.setAttribute("aria-pressed", isFavourite ? "true" : "false");
    fav.addEventListener("click", function () { toggleFavourite(station); });
    row.appendChild(fav);

    var play = iconButton("play", "Toggle " + station.name + " live radio",
      "radio-icon-btn radio-row-play");
    play.firstChild.classList.add("icon--fill");
    play.addEventListener("click", function () {
      if (current) {
        if (state.error) player.retry();
        else player.toggle();
      } else playStation(station, list);
    });
    row.appendChild(play);
    return row;
  }

  /* ---- rendering: favourites -------------------------------------------- */

  function renderFavourites() {
    if (!els.favourites) return;
    state.dirty.favourites = false;
    clear(els.favourites);
    var favourites = store.favourites();
    if (!favourites.length) {
      els.favourites.appendChild(emptyState(
        "No favourites yet",
        "Tap the heart on any station to keep it here, on this device.",
        [{ label: "Discover stations", primary: true, icon: "radio", onClick: function () { selectTab("discover"); } }]
      ));
      return;
    }
    var section = node("section", "radio-section");
    section.appendChild(sectionHead("Your favourites", favourites.length + " station" + (favourites.length === 1 ? "" : "s")));
    var list = node("div", "radio-list");
    var fragment = document.createDocumentFragment();
    favourites.forEach(function (station) {
      fragment.appendChild(renderRow(station, favourites));
    });
    list.appendChild(fragment);
    section.appendChild(list);
    els.favourites.appendChild(section);
  }

  /* ---- rendering: search ------------------------------------------------- */

  function renderSearchResults() {
    if (!els.results) return;
    state.dirty.search = false;
    syncSearchUi();
    clear(els.results);

    if (state.resultsLoading && !state.results) {
      els.results.appendChild(skeletonList(4));
      return;
    }

    if (state.resultsError) {
      els.results.appendChild(errorCard(state.resultsError, function () { runSearch(); }));
      return;
    }

    if (state.hasSearched) {
      if (!state.results || !state.results.length) {
        els.results.appendChild(emptyState(
          "No stations match that search",
          "Try a broader name, a country, or clear some filters.",
          [
            { label: "Clear filters", primary: true, onClick: resetSearch },
            { label: "Surprise me", icon: "radio", onClick: surpriseMe }
          ]
        ));
        return;
      }
      var section = node("section", "radio-section");
      section.appendChild(sectionHead("Results", state.results.length + " stations"));
      var list = node("div", "radio-list");
      var fragment = document.createDocumentFragment();
      state.results.forEach(function (station) {
        fragment.appendChild(renderRow(station, state.results));
      });
      list.appendChild(fragment);
      section.appendChild(list);
      els.results.appendChild(section);
      return;
    }

    var recents = store.recents();
    if (recents.length) {
      var recentSection = node("section", "radio-section");
      var head = sectionHead("Recently played", "Pick up where you left off");
      var clearButton = button("Clear", "radio-link");
      clearButton.addEventListener("click", function () {
        store.clearHistory();
        renderSearchResults();
        invalidate("discover");
        showToast("Listening history cleared.");
      });
      head.appendChild(clearButton);
      recentSection.appendChild(head);
      var recentList = node("div", "radio-list");
      var recentFragment = document.createDocumentFragment();
      recents.forEach(function (station) {
        recentFragment.appendChild(renderRow(station, recents));
      });
      recentList.appendChild(recentFragment);
      recentSection.appendChild(recentList);
      els.results.appendChild(recentSection);
    } else {
      els.results.appendChild(emptyState(
        "Search the world",
        "Try a station, city, country, genre or language. Results are live from Radio Browser.",
        [
          { label: "Surprise me", primary: true, icon: "radio", onClick: surpriseMe },
          { label: "Browse genres", onClick: function () { selectTab("discover"); } }
        ]
      ));
    }
  }

  function syncSearchUi() {
    if (els.search && document.activeElement !== els.search) els.search.value = state.filters.query || "";
    if (els.sort) els.sort.value = state.sort;
    renderActiveFilters();
  }

  function renderActiveFilters() {
    if (!els.activeFilters) return;
    clear(els.activeFilters);
    var filters = state.filters;
    var chips = [];

    if (filters.query) chips.push({ label: "Search: " + filters.query, patch: { query: "" } });
    if (filters.countryCode) chips.push({ label: "Country: " + filters.countryCode, patch: { countryCode: null } });
    if (filters.tag) chips.push({ label: "Genre: " + filters.tag, patch: { tag: null } });
    if (filters.language) chips.push({ label: "Language: " + filters.language, patch: { language: null } });
    if (filters.codec) chips.push({ label: "Codec: " + filters.codec, patch: { codec: null } });
    if (filters.minBitrate > 0) chips.push({ label: filters.minBitrate + "+ kbps", patch: { minBitrate: 0 } });
    if (!filters.onlyOnline) chips.push({ label: "Include offline", patch: { onlyOnline: true } });
    if (filters.onlyHttps !== DEFAULT_FILTERS.onlyHttps) {
      chips.push({
        label: filters.onlyHttps ? "HTTPS only" : "Allow HTTP",
        patch: { onlyHttps: DEFAULT_FILTERS.onlyHttps }
      });
    }

    if (!chips.length) {
      els.activeFilters.hidden = true;
      return;
    }
    els.activeFilters.hidden = false;
    chips.forEach(function (chip) {
      var element = button("", "radio-filter-chip");
      element.appendChild(document.createTextNode(chip.label));
      element.appendChild(icon("close"));
      element.addEventListener("click", function () { updateFilters(chip.patch); });
      els.activeFilters.appendChild(element);
    });
    var clearAll = button("Clear all", "radio-link");
    clearAll.addEventListener("click", resetSearch);
    els.activeFilters.appendChild(clearAll);
  }

  function updateFilters(patch) {
    state.filters = Object.assign({}, state.filters, patch);
    if (state.filters.query === "" && els.search) els.search.value = "";
    if (hasActiveFilters(state.filters)) runSearch();
    else {
      state.hasSearched = false;
      state.results = null;
      state.resultsError = null;
      state.resultsLoading = false;
      renderSearchResults();
      renderActiveFilters();
    }
  }

  function applyFilter(patch) {
    state.filters = Object.assign(freshFilters(), patch);
    state.sort = "popular";
    if (els.search) els.search.value = state.filters.query;
    selectTab("search");
    runSearch();
  }

  function resetSearch() {
    state.filters = freshFilters();
    state.sort = "popular";
    state.hasSearched = false;
    state.results = null;
    state.resultsError = null;
    state.resultsLoading = false;
    state.searchToken++;
    if (state.searchTimer) {
      window.clearTimeout(state.searchTimer);
      state.searchTimer = 0;
    }
    if (els.search) els.search.value = "";
    renderSearchResults();
  }

  function runSearch() {
    if (!hasActiveFilters(state.filters)) {
      resetSearch();
      return;
    }
    if (state.searchTimer) {
      window.clearTimeout(state.searchTimer);
      state.searchTimer = 0;
    }
    var filters = Object.assign({}, state.filters, { sort: state.sort });
    var token = ++state.searchToken;
    state.hasSearched = true;
    state.resultsLoading = true;
    state.resultsError = null;
    state.results = null;
    renderSearchResults();

    api.search(filters, { limit: 100 }).then(function (list) {
      if (token !== state.searchToken) return;
      var sorted = cleanStations(list);
      if (state.sort === "name") {
        sorted.sort(function (a, b) { return a.name.localeCompare(b.name, undefined, { sensitivity: "base" }); });
      } else if (state.sort === "votes") {
        sorted.sort(function (a, b) { return b.votes - a.votes; });
      } else {
        sorted.sort(function (a, b) { return b.clicks - a.clicks; });
      }
      state.results = sorted;
      state.resultsLoading = false;
      renderSearchResults();
    }).catch(function (error) {
      if (token !== state.searchToken) return;
      state.resultsLoading = false;
      state.resultsError = error && error.message ? error.message : "Search failed. Check your connection.";
      renderSearchResults();
    });
  }

  /* ---- playback ---------------------------------------------------------- */

  function listFor(station) {
    var lists = [
      state.results,
      state.catalog.globe,
      store.favourites(),
      store.recents(),
      state.catalog.popular
    ];
    for (var i = 0; i < lists.length; i++) {
      var list = lists[i];
      if (!list || !list.length) continue;
      for (var j = 0; j < list.length; j++) {
        if (list[j].id === station.id) return list;
      }
    }
    return [station];
  }

  function playStation(station, list) {
    var queue = list || listFor(station);
    player.playStation(station, queue);
  }

  function toggleFavourite(station) {
    var added = store.toggleFavourite(station);
    if (globe) globe.setFavourites(store.favouriteIds());
    notify(added ? "Added " + station.name + " to favourites." : "Removed " + station.name + " from favourites.");
    invalidate("discover");
    invalidate("favourites");
    invalidate("search");
    renderTab(state.tab, true);
    renderBar();
    updateSheetState();
  }

  function sleepLabel(remaining) {
    if (!remaining) return "Sleep timer off";
    var minutes = Math.max(1, Math.ceil(remaining / 60000));
    return "Sleep timer: " + minutes + " min left";
  }

  function volumeMuted() {
    return player.muted || player.volume <= 0;
  }

  function volumeOpen() {
    return !!(els.volumePopover && !els.volumePopover.hidden);
  }

  function updateVolumeUI() {
    var muted = volumeMuted();
    var percent = Math.round(player.volume * 100);
    if (els.volumeRange) {
      if (document.activeElement !== els.volumeRange) els.volumeRange.value = String(percent);
      els.volumeRange.setAttribute("aria-valuetext", muted ? "Muted" : percent + " percent");
    }
    if (els.volumeValue) els.volumeValue.textContent = muted ? "Muted" : percent + "%";
    if (els.volumeMute) {
      clear(els.volumeMute);
      els.volumeMute.appendChild(icon(muted ? "volume-muted" : "volume"));
      els.volumeMute.setAttribute("aria-label", muted ? "Unmute radio" : "Mute radio");
      els.volumeMute.setAttribute("aria-pressed", muted ? "true" : "false");
      els.volumeMute.title = muted ? "Unmute radio" : "Mute radio";
    }
    if (els.volumeToggle) {
      clear(els.volumeToggle);
      els.volumeToggle.appendChild(icon(muted ? "volume-muted" : "volume"));
      els.volumeToggle.classList.toggle("is-muted", muted);
      els.volumeToggle.setAttribute("aria-label",
        muted ? "Volume, muted" : "Volume, " + percent + " percent");
    }
  }

  function openVolumePopover() {
    if (!els.volumePopover) return;
    updateVolumeUI();
    els.volumePopover.hidden = false;
    document.body.classList.add("radio-volume-open");
    if (els.volumeToggle) els.volumeToggle.setAttribute("aria-expanded", "true");
    if (els.volumeRange) {
      try { els.volumeRange.focus({ preventScroll: true }); }
      catch (error) { els.volumeRange.focus(); }
    }
  }

  function closeVolumePopover(restoreFocus) {
    if (!els.volumePopover || els.volumePopover.hidden) return;
    els.volumePopover.hidden = true;
    document.body.classList.remove("radio-volume-open");
    if (els.volumeToggle) {
      els.volumeToggle.setAttribute("aria-expanded", "false");
      if (restoreFocus) els.volumeToggle.focus();
    }
  }

  function updateSleepButton() {
    if (!els.playerControls) return;
    var timer = els.playerControls.querySelector('[data-radio-action="timer"]');
    if (!timer) return;
    timer.disabled = !state.current;
    timer.classList.toggle("is-active", state.sleepRemaining > 0);
    timer.setAttribute("aria-label", sleepLabel(state.sleepRemaining));
    timer.title = sleepLabel(state.sleepRemaining);
  }

  function updateDockTime() {
    if (!els.dockMetaValue) return;
    var station = state.current;
    if (!station || state.buffering || state.error) return;
    els.dockMetaValue.textContent = Muzic.RadioTime.format(station) || "\u2014";
    els.dockMetaValue.title = "Local time at " + stationPlace(station);
  }

  function syncChrome() {
    var view = document.body.dataset.view || "home";
    var radioView = view === "radio";
    var hasStation = !!state.current;
    var active = state.playing || state.buffering || !!state.error;
    var show = radioView ? true : (view !== "player" && hasStation && active);
    if (els.player) els.player.hidden = !show;
    if (!show) closeVolumePopover(false);
    document.body.classList.toggle("has-radio", show);
    syncDockHeight();
    window.dispatchEvent(new CustomEvent("muzic:radiochange", {
      detail: { visible: show, playing: state.playing, station: state.current }
    }));
  }

  function renderBar() {
    if (!els.player) return;
    var station = state.current;
    if (els.playerArt) {
      clear(els.playerArt);
      if (station) els.playerArt.appendChild(logo(station, 44));
      else els.playerArt.appendChild(icon("radio"));
    }
    if (els.playerTitle) els.playerTitle.textContent = station ? station.name : "Live radio";
    if (els.playerSub) {
      var sub;
      if (!station) sub = "Pick a station on the globe";
      else if (state.error) sub = state.error;
      else if (state.buffering) sub = "Buffering\u2026";
      else if (state.playing) sub = "Live \u00B7 " + stationPlace(station);
      else sub = "Paused \u00B7 " + stationPlace(station);
      els.playerSub.textContent = sub;
      els.playerSub.title = sub;
      els.playerSub.classList.toggle("is-error", !!state.error);
    }
    if (els.playerSpinner) els.playerSpinner.hidden = !state.buffering;
    if (els.dockMeta) {
      if (!station) {
        els.dockMeta.hidden = true;
      } else {
        els.dockMeta.hidden = false;
        var status = !!state.error || state.buffering;
        if (els.dockMetaLabel) els.dockMetaLabel.textContent = status ? "Status" : "Local time";
        if (els.dockMetaValue) {
          var metaText = state.error ? "Stream error"
            : state.buffering ? "Buffering\u2026"
            : (Muzic.RadioTime.format(station) || "\u2014");
          els.dockMetaValue.textContent = metaText;
          els.dockMetaValue.classList.toggle("is-error", !!state.error);
          els.dockMetaValue.title = state.error ? state.error
            : state.buffering ? "Buffering\u2026"
            : "Local time at " + stationPlace(station);
        }
      }
    }
    if (els.playerControls) {
      var toggle = els.playerControls.querySelector('[data-radio-action="toggle"]');
      if (toggle) {
        clear(toggle);
        toggle.appendChild(icon(state.error ? "refresh" : (state.playing ? "pause" : "play"),
          state.error || state.playing ? "" : "icon--fill"));
        toggle.setAttribute("aria-label",
          state.error ? "Retry stream" : (state.playing ? "Pause live radio" : "Play live radio"));
        toggle.title = toggle.getAttribute("aria-label");
        toggle.classList.toggle("is-active", state.playing);
        toggle.disabled = !station;
      }
      var previous = els.playerControls.querySelector('[data-radio-action="previous"]');
      var next = els.playerControls.querySelector('[data-radio-action="next"]');
      var queueReady = !!station && player.queue.length > 1;
      if (previous) previous.disabled = !queueReady;
      if (next) next.disabled = !queueReady;
      var stop = els.playerControls.querySelector('[data-radio-action="stop"]');
      if (stop) stop.disabled = !station;

      var favourite = els.playerControls.querySelector('[data-radio-action="favourite"]');
      if (favourite) {
        var isFavourite = !!station && store.isFavourite(station.id);
        clear(favourite);
        favourite.appendChild(icon("heart", isFavourite ? "icon--fill" : ""));
        favourite.classList.toggle("is-on", isFavourite);
        favourite.setAttribute("aria-pressed", isFavourite ? "true" : "false");
        favourite.disabled = !station;
        favourite.setAttribute("aria-label",
          isFavourite ? "Remove station from favourites" : "Add station to favourites");
        favourite.title = isFavourite ? "Remove from favourites" : "Favourite";
      }

      var locate = els.playerControls.querySelector('[data-radio-action="locate"]');
      if (locate) {
        locate.disabled = !station || station.lat === null || station.lat === undefined ||
          station.lon === null || station.lon === undefined;
      }
      updateSleepButton();
    }
    els.player.classList.toggle("is-playing", state.playing);
    els.player.classList.toggle("is-buffering", state.buffering);
    els.player.classList.toggle("has-error", !!state.error);
    updateVolumeUI();
    syncChrome();
    syncDockHeight();
  }

  function renderAll() {
    renderMapMeta();
    renderTab(state.tab, true);
    renderBar();
    updateSheetState();
  }

  /* ---- station sheet ----------------------------------------------------- */

  function openModal(kind) {
    if (!els.modal) return;
    state.activeModal = kind || "station";
    els.modal.setAttribute("aria-label", state.activeModal === "filters" ? "Stream filters" : "Station details");
    if (!els.modal.open) els.modal.showModal();
  }

  function closeModal() {
    if (els.modal && els.modal.open) els.modal.close();
    state.activeModal = "";
    state.sheetStation = null;
  }

  function openStation(station) {
    if (!station || !station.id) return;
    flyToStation(station);
    state.sheetStation = station;
    renderSheet();
    openModal("station");
  }

  function pill(text, tone) {
    return node("span", "radio-info-pill" + (tone ? " is-" + tone : ""), text);
  }

  function renderSheet() {
    if (!els.modalBody) return;
    var station = state.sheetStation;
    if (!station) return;
    clear(els.modalBody);

    var close = iconButton("close", "Close station details", "radio-modal-close");
    close.addEventListener("click", closeModal);
    els.modalBody.appendChild(close);

    var header = node("div", "radio-sheet-head");
    header.appendChild(logo(station, 96));
    var title = node("div", "radio-sheet-title");
    title.appendChild(node("h2", "", station.name));
    title.appendChild(node("p", "", stationPlace(station)));
    var time = node("p", "radio-sheet-time");
    time.id = "radio-sheet-time";
    time.textContent = "Local time " + (Muzic.RadioTime.format(station) || "\u2014");
    title.appendChild(time);
    header.appendChild(title);
    els.modalBody.appendChild(header);

    var pills = node("div", "radio-info-pills");
    if (station.codec) pills.appendChild(pill(station.codec));
    if (station.bitrate > 0) pills.appendChild(pill(station.bitrate + " kbps"));
    if (station.hls) pills.appendChild(pill("HLS"));
    pills.appendChild(pill(station.online ? "Online" : "Unverified", station.online ? "ok" : "warn"));
    pills.appendChild(pill(/^https:/i.test(station.streamOriginal || station.stream) ? "HTTPS" : "HTTP",
      /^https:/i.test(station.streamOriginal || station.stream) ? "ok" : "warn"));
    els.modalBody.appendChild(pills);

    if (station.tags.length) {
      els.modalBody.appendChild(node("p", "radio-sheet-tags", station.tags.join(" \u00B7 ")));
    }

    var error = node("p", "radio-sheet-error", "");
    error.id = "radio-sheet-error";
    error.hidden = true;
    els.modalBody.appendChild(error);

    var actions = node("div", "radio-sheet-actions");
    var play = button("", "radio-btn radio-btn-primary radio-sheet-play");
    play.id = "radio-sheet-play";
    play.addEventListener("click", function () {
      var current = state.current && state.current.id === station.id;
      if (current && state.error) player.retry();
      else if (current) player.toggle();
      else playStation(station);
    });
    actions.appendChild(play);

    var favourite = button("", "radio-btn radio-sheet-favourite");
    favourite.id = "radio-sheet-favourite";
    favourite.addEventListener("click", function () { toggleFavourite(station); });
    actions.appendChild(favourite);

    var timer = button("", "radio-btn");
    timer.appendChild(icon("timer"));
    timer.appendChild(document.createTextNode("Sleep"));
    timer.addEventListener("click", openSleepTimer);
    actions.appendChild(timer);

    var stop = button("", "radio-btn radio-sheet-stop");
    stop.id = "radio-sheet-stop";
    stop.appendChild(icon("stop"));
    stop.appendChild(document.createTextNode("Stop"));
    stop.addEventListener("click", function () {
      player.stop();
      closeModal();
    });
    actions.appendChild(stop);

    var retry = button("", "radio-btn radio-sheet-retry");
    retry.id = "radio-sheet-retry";
    retry.appendChild(icon("refresh"));
    retry.appendChild(document.createTextNode("Retry"));
    retry.addEventListener("click", function () { player.retry(); });
    actions.appendChild(retry);
    els.modalBody.appendChild(actions);

    var links = node("div", "radio-sheet-links");
    if (station.homepage) {
      var website = button("", "radio-btn radio-btn-ghost");
      website.appendChild(icon("external"));
      website.appendChild(document.createTextNode("Station website"));
      website.addEventListener("click", function () { openExternal(station.homepage); });
      links.appendChild(website);
    }
    var share = button("", "radio-btn radio-btn-ghost");
    share.appendChild(icon("share"));
    share.appendChild(document.createTextNode("Share"));
    share.addEventListener("click", function () { shareStation(station); });
    links.appendChild(share);

    var copy = button("", "radio-btn radio-btn-ghost");
    copy.appendChild(icon("copy"));
    copy.appendChild(document.createTextNode("Copy link"));
    copy.addEventListener("click", function () { copyStationLink(station); });
    links.appendChild(copy);
    els.modalBody.appendChild(links);

    var stats = node("div", "radio-sheet-stats");
    stats.appendChild(node("span", "", station.votes.toLocaleString() + " votes"));
    stats.appendChild(node("span", "", station.clicks.toLocaleString() + " plays"));
    stats.appendChild(node("span", "", "Station data by Radio Browser"));
    els.modalBody.appendChild(stats);

    updateSheetState();
  }

  function updateSheetState() {
    if (!state.sheetStation) return;
    var station = state.sheetStation;
    var current = state.current && state.current.id === station.id;
    var play = document.getElementById("radio-sheet-play");
    if (play) {
      clear(play);
      play.appendChild(icon(current && state.error ? "refresh" : (current && state.playing ? "pause" : "play"),
        current && state.playing && !state.error ? "" : "icon--fill"));
      play.appendChild(document.createTextNode(
        current && state.error ? "Retry stream" :
        current && state.playing ? "Pause live radio" :
        current ? "Resume live radio" : "Play station"
      ));
    }
    var favourite = document.getElementById("radio-sheet-favourite");
    if (favourite) {
      var isFavourite = store.isFavourite(station.id);
      clear(favourite);
      favourite.appendChild(icon("heart", isFavourite ? "icon--fill" : ""));
      favourite.appendChild(document.createTextNode(isFavourite ? "Favourited" : "Favourite"));
      favourite.classList.toggle("is-active", isFavourite);
      favourite.setAttribute("aria-pressed", isFavourite ? "true" : "false");
    }
    var stop = document.getElementById("radio-sheet-stop");
    if (stop) stop.hidden = !current;
    var retry = document.getElementById("radio-sheet-retry");
    if (retry) retry.hidden = !(current && state.error);
    var error = document.getElementById("radio-sheet-error");
    if (error) {
      error.textContent = current ? (state.error || "") : "";
      error.hidden = !error.textContent;
    }
    updateSheetTime();
  }

  function updateSheetTime() {
    var time = document.getElementById("radio-sheet-time");
    if (!time || !state.sheetStation) return;
    time.textContent = "Local time " + (Muzic.RadioTime.format(state.sheetStation) || "\u2014");
  }

  /* ---- filters, sleep, sharing ------------------------------------------ */

  function openFilters() {
    if (!els.modalBody || !els.modal) return;
    state.activeModal = "filters";
    clear(els.modalBody);
    var close = iconButton("close", "Close filters", "radio-modal-close");
    close.addEventListener("click", closeModal);
    els.modalBody.appendChild(close);
    els.modalBody.appendChild(node("p", "radio-kicker", "Stream filters"));
    els.modalBody.appendChild(node("h2", "radio-modal-heading", "Only play what works"));

    var form = node("div", "radio-filter-form");
    var temp = Object.assign({}, state.filters);

    function toggleRow(label, detail, key) {
      var row = node("label", "radio-switch-row");
      var input = document.createElement("input");
      input.type = "checkbox";
      input.checked = !!temp[key];
      input.addEventListener("change", function () { temp[key] = input.checked; });
      row.appendChild(input);
      var copy = node("span", "radio-switch-copy");
      copy.appendChild(node("strong", "", label));
      copy.appendChild(node("span", "", detail));
      row.appendChild(copy);
      return row;
    }

    form.appendChild(toggleRow("Only working stations",
      "Hide stations the directory has not reached recently.", "onlyOnline"));
    form.appendChild(toggleRow("HTTPS streams only",
      "Browsers block unencrypted audio on a secure page.", "onlyHttps"));

    var quality = node("div", "radio-filter-group");
    quality.appendChild(node("span", "radio-filter-label", "Minimum quality"));
    var qualityRow = node("div", "radio-pills");
    [0, 64, 128, 192].forEach(function (kbps) {
      var pillButton = button(kbps === 0 ? "Any" : kbps + " kbps",
        "radio-pill" + (temp.minBitrate === kbps ? " is-active" : ""));
      pillButton.addEventListener("click", function () {
        temp.minBitrate = kbps;
        qualityRow.querySelectorAll(".radio-pill").forEach(function (entry) {
          entry.classList.toggle("is-active", entry === pillButton);
        });
      });
      qualityRow.appendChild(pillButton);
    });
    quality.appendChild(qualityRow);
    form.appendChild(quality);

    var codec = node("label", "radio-filter-group");
    codec.appendChild(node("span", "radio-filter-label", "Codec"));
    var select = document.createElement("select");
    select.className = "radio-select";
    ["Any", "MP3", "AAC", "OGG", "FLAC"].forEach(function (name) {
      var option = document.createElement("option");
      option.value = name === "Any" ? "" : name;
      option.textContent = name;
      if ((temp.codec || "") === option.value) option.selected = true;
      select.appendChild(option);
    });
    select.addEventListener("change", function () { temp.codec = select.value || null; });
    codec.appendChild(select);
    form.appendChild(codec);

    form.appendChild(node("p", "radio-filter-note",
      "Filters run against the public Radio Browser directory. Stream quality and availability are controlled by each station."));

    var actions = node("div", "radio-sheet-actions");
    var reset = button("Reset", "radio-btn radio-btn-ghost");
    reset.addEventListener("click", function () {
      state.filters = Object.assign(freshFilters(), {
        query: state.filters.query,
        tag: state.filters.tag,
        countryCode: state.filters.countryCode,
        language: state.filters.language
      });
      openFilters();
    });
    var apply = button("Apply filters", "radio-btn radio-btn-primary");
    apply.addEventListener("click", function () {
      state.filters = Object.assign({}, state.filters, {
        onlyOnline: temp.onlyOnline,
        onlyHttps: temp.onlyHttps,
        minBitrate: temp.minBitrate,
        codec: temp.codec
      });
      closeModal();
      selectTab("search");
      if (hasActiveFilters(state.filters)) runSearch();
      else resetSearch();
    });
    actions.appendChild(reset);
    actions.appendChild(apply);
    form.appendChild(actions);
    els.modalBody.appendChild(form);
    openModal("filters");
  }

  function openSleepTimer() {
    if (!els.sleepModal) return;
    updateSleepStatus();
    if (!els.sleepModal.open) els.sleepModal.showModal();
  }

  function updateSleepStatus() {
    if (!els.sleepStatus) return;
    els.sleepStatus.textContent = state.sleepRemaining
      ? "Timer running \u00B7 " + Math.max(1, Math.ceil(state.sleepRemaining / 60000)) + " min left"
      : "No timer running.";
    if (els.sleepModal) {
      els.sleepModal.querySelectorAll("[data-sleep]").forEach(function (entry) {
        entry.classList.toggle("is-active", Number(entry.dataset.sleep) * 60000 === state.sleepRemaining);
      });
    }
  }

  function openExternal(url) {
    var safe = util.httpUrl(url);
    if (!safe) return;
    var link = document.createElement("a");
    link.href = safe;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.referrerPolicy = "no-referrer";
    link.style.display = "none";
    document.body.appendChild(link);
    link.click();
    window.setTimeout(function () { link.remove(); }, 0);
  }

  function stationLink(station) {
    var base = window.location.origin + window.location.pathname;
    return base + "#/radio?station=" + encodeURIComponent(station.id);
  }

  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(text);
    }
    return new Promise(function (resolve, reject) {
      var area = document.createElement("textarea");
      area.value = text;
      area.setAttribute("readonly", "");
      area.style.position = "fixed";
      area.style.left = "-9999px";
      document.body.appendChild(area);
      area.select();
      try {
        if (document.execCommand("copy")) resolve();
        else reject(new Error("copy failed"));
      } catch (error) {
        reject(error);
      } finally {
        area.remove();
      }
    });
  }

  function copyStationLink(station) {
    copyText(stationLink(station)).then(function () {
      notify("Station link copied.");
    }).catch(function () {
      notify("Could not copy the link.", "error");
    });
  }

  function shareStation(station) {
    var url = stationLink(station);
    var text = station.name + " \u00B7 " + stationPlace(station) + " on MUZIC live radio";
    if (navigator.share) {
      navigator.share({ title: station.name, text: text, url: url }).catch(function () {});
    } else {
      copyStationLink(station);
    }
  }

  function handleDeepLink() {
    var hash = window.location.hash || "";
    if (hash.indexOf("#/radio") !== 0) return;
    var queryIndex = hash.indexOf("?");
    var params = new URLSearchParams(queryIndex >= 0 ? hash.slice(queryIndex + 1) : "");
    var id = util.uuid(params.get("station"));
    if (!id || id === state.lastDeepLink) return;
    state.lastDeepLink = id;

    var local = null;
    [state.catalog.globe, state.catalog.popular, store.favourites(), store.recents(), state.results || []]
      .some(function (list) {
        local = list.find(function (station) { return station.id === id; });
        return !!local;
      });
    if (local) {
      openStation(local);
      return;
    }
    api.station(id).then(function (station) {
      if (station) openStation(station);
      else showToast("That station is not in the directory any more.", "error");
    }).catch(function () {
      showToast("Could not open that station link.", "error");
    });
  }

  function updateHash() {
    if (document.body.dataset.view !== "radio") return;
    var next = state.current && state.current.id
      ? "#/radio?station=" + encodeURIComponent(state.current.id)
      : "#/radio";
    if (state.current && state.current.id) state.lastDeepLink = state.current.id;
    if (window.location.hash === next) return;
    try { window.history.replaceState(null, "", next); } catch (error) {}
  }

  /* ---- events ------------------------------------------------------------ */

  function bind() {
    /* Warm the map engine and station seed only when a visitor is clearly
       heading to the radio room — never on ordinary home/player page loads. */
    document.querySelectorAll('a[href="#/radio"], [data-nav="radio"]').forEach(function (link) {
      var warm = function () {
        addMapResourceHints();
        loadMapLibre();
        prefetchSeed();
      };
      link.addEventListener("pointerenter", warm, { once: true });
      link.addEventListener("focus", warm, { once: true });
      link.addEventListener("touchstart", warm, { once: true, passive: true });
    });

    els.tabs.forEach(function (tab, index) {
      tab.addEventListener("click", function () { selectTab(tab.dataset.radioTab); });
      tab.addEventListener("keydown", function (event) {
        var next = -1;
        if (event.key === "ArrowRight") next = (index + 1) % els.tabs.length;
        else if (event.key === "ArrowLeft") next = (index - 1 + els.tabs.length) % els.tabs.length;
        else if (event.key === "Home") next = 0;
        else if (event.key === "End") next = els.tabs.length - 1;
        if (next < 0) return;
        event.preventDefault();
        els.tabs[next].focus();
        selectTab(els.tabs[next].dataset.radioTab);
      });
    });

    if (els.search) {
      els.search.addEventListener("input", function () {
        if (!state.panelOpen || state.tab !== "search") expandPanel("search", { focus: false });
        state.filters.query = els.search.value.trim();
        if (state.searchTimer) {
          window.clearTimeout(state.searchTimer);
          state.searchTimer = 0;
        }
        if (!hasActiveFilters(state.filters)) {
          state.hasSearched = false;
          state.results = null;
          state.resultsError = null;
          state.resultsLoading = false;
          renderSearchResults();
          return;
        }
        renderActiveFilters();
        state.resultsLoading = true;
        state.resultsError = null;
        renderSearchResults();
        state.searchTimer = window.setTimeout(function () {
          state.searchTimer = 0;
          runSearch();
        }, 450);
      });
    }

    if (els.filterBtn) els.filterBtn.addEventListener("click", openFilters);

    if (els.sort) {
      els.sort.addEventListener("change", function () {
        state.sort = els.sort.value;
        if (state.hasSearched && hasActiveFilters(state.filters)) runSearch();
      });
    }

    if (els.surprise) els.surprise.addEventListener("click", surpriseMe);

    if (els.searchToggle) {
      els.searchToggle.addEventListener("click", function () {
        if (searchFieldOpen()) closeSearchField(true);
        else openSearchField();
      });
    }

    if (els.searchClose) {
      els.searchClose.addEventListener("click", function () {
        closeSearchField(true);
      });
    }

    document.addEventListener("pointerdown", function (event) {
      if (!searchFieldOpen()) return;
      if (els.searchSlot && els.searchSlot.contains(event.target)) return;
      closeSearchField(false);
    }, true);

    if (els.panelToggle) {
      els.panelToggle.addEventListener("click", togglePanel);
    }

    if (els.zoomIn) {
      els.zoomIn.addEventListener("click", function () {
        ensureGlobe();
        if (globe) globe.zoomIn();
      });
    }
    if (els.zoomOut) {
      els.zoomOut.addEventListener("click", function () {
        ensureGlobe();
        if (globe) globe.zoomOut();
      });
    }
    if (els.resetView) {
      els.resetView.addEventListener("click", function () {
        ensureGlobe();
        if (globe) globe.resetView();
      });
    }

    if (window.MutationObserver) {
      var themeObserver = new MutationObserver(function () {
        if (globe) globe.setTheme(isDarkTheme());
      });
      themeObserver.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ["data-theme"]
      });
    }

    document.addEventListener("keydown", function (event) {
      if (document.body.dataset.view !== "radio") return;
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if (els.modal && els.modal.open) return;
      if (els.sleepModal && els.sleepModal.open) return;
      if (searchFieldOpen()) {
        event.preventDefault();
        closeSearchField(true);
        return;
      }
      if (!state.panelOpen) return;
      event.preventDefault();
      collapsePanel();
    });

    if (els.playerControls) {
      els.playerControls.addEventListener("click", function (event) {
        var action = event.target.closest("[data-radio-action]");
        if (!action) return;
        var name = action.dataset.radioAction;
        if (name === "toggle") {
          if (state.error) player.retry();
          else player.toggle();
        } else if (name === "stop") {
          player.stop();
        } else if (name === "previous") {
          player.previous();
        } else if (name === "next") {
          player.next(true);
        } else if (name === "favourite") {
          if (state.current) toggleFavourite(state.current);
        } else if (name === "locate") {
          if (!state.current) return;
          if (document.body.dataset.view === "radio") {
            flyToStation(state.current);
          } else {
            var target = state.current;
            if (Muzic.Router && typeof Muzic.Router.go === "function") Muzic.Router.go("radio");
            else window.location.hash = "#/radio";
            window.setTimeout(function () { flyToStation(target); }, 180);
          }
        } else if (name === "volume") {
          if (volumeOpen()) closeVolumePopover(true);
          else openVolumePopover();
        } else if (name === "timer") {
          openSleepTimer();
        }
      });
    }

    if (els.volumeMute) {
      els.volumeMute.addEventListener("click", function () {
        player.toggleMute();
        updateVolumeUI();
      });
    }

    if (els.volumeRange) {
      els.volumeRange.addEventListener("input", function () {
        player.setVolume(Number(els.volumeRange.value) / 100);
        updateVolumeUI();
      });
    }

    document.addEventListener("pointerdown", function (event) {
      if (!volumeOpen()) return;
      if (els.volumePopover.contains(event.target)) return;
      if (els.volumeToggle && els.volumeToggle.contains(event.target)) return;
      closeVolumePopover(false);
    }, true);

    document.addEventListener("keydown", function (event) {
      if (event.key !== "Escape" || !volumeOpen()) return;
      event.preventDefault();
      closeVolumePopover(true);
    });

    updateVolumeUI();

    if (els.playerOpen) {
      els.playerOpen.addEventListener("click", function () {
        if (state.current) openStation(state.current);
        else selectTab("discover");
      });
    }

    if (els.modal) {
      els.modal.addEventListener("click", function (event) {
        if (event.target === els.modal) closeModal();
      });
      els.modal.addEventListener("close", function () {
        state.activeModal = "";
        state.sheetStation = null;
      });
    }

    if (els.sleepModal) {
      els.sleepModal.addEventListener("click", function (event) {
        if (event.target === els.sleepModal) els.sleepModal.close();
      });
      els.sleepModal.querySelectorAll("[data-sleep]").forEach(function (entry) {
        entry.addEventListener("click", function () {
          var minutes = Number(entry.dataset.sleep);
          player.setSleepTimer(minutes);
          state.sleepRemaining = minutes * 60000;
          updateSleepStatus();
          renderBar();
          els.sleepModal.close();
          notify(minutes ? "Radio will pause in " + minutes + " minutes." : "Sleep timer turned off.");
        });
      });
      var closeSleep = els.sleepModal.querySelector("[data-close-sleep]");
      if (closeSleep) closeSleep.addEventListener("click", function () { els.sleepModal.close(); });
    }

    player.addEventListener("stationchange", function (event) {
      var station = event.detail.station;
      state.current = station;
      state.error = null;
      updateHash();
      if (station) {
        store.addRecent(station);
        api.recordClick(station.id);
        refreshGlobeCurrent();
        if (document.body.dataset.view === "radio") {
          document.title = station.name + " \u2014 MUZIC live radio";
        }
        if (state.panelOpen && state.activeModal !== "station") {
          collapsePanel({ restoreFocus: false });
        }
        if (state.activeModal !== "station") closeSearchField(false);
      } else {
        refreshGlobeCurrent();
        if (document.body.dataset.view === "radio") document.title = "MUZIC \u2014 live radio";
      }
      if (state.sheetStation && station && state.activeModal === "station" &&
          state.sheetStation.id !== station.id) {
        state.sheetStation = station;
        renderSheet();
      }
      updateSheetState();
      renderMapMeta();
      renderBar();
      refreshTab("search");
      refreshTab("favourites");
    });

    player.addEventListener("state", function (event) {
      state.playing = event.detail.playing;
      state.buffering = event.detail.buffering;
      state.error = event.detail.error;
      renderMapMeta();
      renderBar();
      updateSheetState();
    });

    player.addEventListener("queue", function (event) {
      state.queue = event.detail.queue || [];
      renderBar();
    });

    player.addEventListener("volume", function () {
      updateVolumeUI();
    });

    player.addEventListener("sleep", function (event) {
      state.sleepRemaining = event.detail.remaining || 0;
      updateSleepStatus();
      updateSleepButton();
      if (event.detail.expired) {
        notify("Sleep timer finished. Radio paused.");
        renderBar();
      }
    });

    window.addEventListener("muzic:minichange", syncChrome);
    document.addEventListener("muzic:route", onRoute);
    window.addEventListener("muzic:localplay", function () {
      if (state.playing || state.buffering) player.pause();
    });
    window.addEventListener("muzic:podcastchange", function (event) {
      if (event && event.detail && event.detail.playing &&
          (state.playing || state.buffering)) player.pause();
    });
    window.addEventListener("resize", function () {
      if (globe) globe.resize();
      syncDockHeight();
    }, { passive: true });
    if (window.ResizeObserver && els.player) {
      var dockObserver = new ResizeObserver(function () { syncDockHeight(); });
      dockObserver.observe(els.player);
    }
    document.addEventListener("visibilitychange", function () {
      if (!globe) return;
      if (document.hidden) globe.stop();
      else if (state.visible) {
        globe.resize();
        globe.start();
      }
    });

    document.addEventListener("keydown", function (event) {
      if (document.body.dataset.view !== "radio") return;
      if (event.defaultPrevented) return;
      var target = event.target;
      if (target && target.closest &&
          target.closest("input, textarea, select, button, a, [contenteditable], dialog")) return;
      if (event.code === "Space") {
        event.preventDefault();
        if (state.current) player.toggle();
      }
    });
  }

  bind();

  /* A reload on #/radio gets the route event from router.js; if this module is
     ever loaded after the router, boot it directly instead. */
  if (document.body.dataset.view === "radio") {
    onRoute({ detail: { view: "radio" } });
  }
})();
