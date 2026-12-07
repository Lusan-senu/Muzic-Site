/* MUZIC podcasts — page controller.
   The room is a full-viewport Metro shell: a scrolling home stage, a folder-tab
   sheet for Discover and Library, a show page, a now-playing page and a mini
   player. Directory data comes from the public Apple Podcasts search API;
   follows, likes, queue, history and progress stay in this browser.

   Every directory string reaches the DOM through createElement/textContent.
   Nothing fetched is ever interpolated into innerHTML. */
(function () {
  "use strict";

  var Muzic = window.Muzic;
  if (!Muzic || typeof Muzic.PodcastApi !== "function" ||
      typeof Muzic.PodcastStore !== "function" ||
      typeof Muzic.PodcastAudio !== "function") return;

  var $ = function (id) { return document.getElementById(id); };
  var reduceMotion = window.matchMedia &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  var els = {
    app: $("podcast-app"),
    home: $("podcast-home"),
    stage: $("podcast-stage"),
    sheet: $("podcast-sheet"),
    sheetBody: $("podcast-sheet-body"),
    sheetGrab: $("podcast-sheet-grab"),
    sheetTitle: $("podcast-sheet-title"),
    sheetKicker: $("podcast-sheet-kicker"),
    sheetClose: $("podcast-sheet-close"),
    sheetSearch: $("podcast-sheet-search"),
    panelDiscover: $("podcast-panel-discover"),
    panelLibrary: $("podcast-panel-library"),
    discover: $("podcast-discover"),
    categoryGrid: $("podcast-category-grid"),
    picksRail: $("podcast-picks-rail"),
    shortRail: $("podcast-short-rail"),
    recentSearches: $("podcast-recent-searches"),
    searchForm: $("podcast-search-form"),
    searchInput: $("podcast-search-input"),
    searchClear: $("podcast-search-clear"),
    searchResults: $("podcast-search-results"),
    searchStatus: $("podcast-search-status"),
    resultTabs: $("podcast-result-tabs"),
    libraryPivots: $("podcast-library-pivots"),
    library: $("podcast-library"),
    topSearch: $("podcast-top-search"),
    tabs: $("podcast-tabs"),
    mini: $("podcast-mini"),
    miniOpen: $("podcast-mini-open"),
    miniArt: $("podcast-mini-art"),
    miniInitial: $("podcast-mini-initial"),
    miniTitle: $("podcast-mini-title"),
    miniShow: $("podcast-mini-show"),
    miniBack: $("podcast-mini-back"),
    miniToggle: $("podcast-mini-toggle"),
    miniForward: $("podcast-mini-forward"),
    miniClose: $("podcast-mini-close"),
    miniProgress: $("podcast-mini-progress-bar"),
    show: $("podcast-show"),
    showBody: $("podcast-show-body"),
    showBack: $("podcast-show-back"),
    showClose: $("podcast-show-close"),
    player: $("podcast-player"),
    playerBg: $("podcast-player-bg"),
    playerClose: $("podcast-player-close"),
    playerArt: $("podcast-player-art"),
    playerArtFallback: $("podcast-player-art-fallback"),
    playerShow: $("podcast-player-show"),
    playerTitle: $("podcast-player-title"),
    playerMeta: $("podcast-player-meta"),
    playerProgress: $("podcast-player-progress"),
    playerCurrent: $("podcast-player-current"),
    playerDuration: $("podcast-player-duration"),
    playerBack: $("podcast-player-back"),
    playerPrevious: $("podcast-player-previous"),
    playerToggle: $("podcast-player-toggle"),
    playerNext: $("podcast-player-next"),
    playerForward: $("podcast-player-forward"),
    playerLike: $("podcast-player-like"),
    playerRate: $("podcast-player-rate"),
    playerRateLabel: $("podcast-player-rate-label"),
    playerSleep: $("podcast-player-sleep"),
    playerSleepLabel: $("podcast-player-sleep-label"),
    playerShare: $("podcast-player-share"),
    playerMute: $("podcast-player-mute"),
    playerVolume: $("podcast-player-volume"),
    playerVolumeRange: $("podcast-player-volume-range"),
    playerVolumeValue: $("podcast-player-volume-value"),
    playerOpenShow: $("podcast-player-open-show"),
    playerMenu: $("podcast-player-menu"),
    playerQueueButton: $("podcast-player-queue"),
    playerQueuePanel: $("podcast-player-queue-panel"),
    playerQueueClose: $("podcast-player-queue-close"),
    playerQueueList: $("podcast-player-queue-list"),
    playerNextSection: $("podcast-player-next-up"),
    playerDescription: $("podcast-player-description"),
    scopeButtons: document.querySelectorAll("[data-pod-scope]"),
    scopeNote: $("podcast-scope-note"),
    actions: $("podcast-actions"),
    actionsBackdrop: document.querySelector("[data-pod-actions-close]"),
    actionsArt: $("podcast-actions-art"),
    actionsShow: $("podcast-actions-show"),
    actionsTitle: $("podcast-actions-title"),
    actionsMeta: $("podcast-actions-meta"),
    actionsList: $("podcast-actions-list"),
    actionsClose: $("podcast-actions-close"),
    opmlInput: $("podcast-opml-input"),
    toasts: $("podcast-toasts"),
    audio: $("podcast-audio")
  };

  if (!els.app || !els.home || !els.sheet || !els.tabs) return;

  var api = new Muzic.PodcastApi();
  var store = new Muzic.PodcastStore();
  var player = new Muzic.PodcastAudio(els.audio, store);

  var CATEGORY_COLORS = [
    "#9fe7c8", "#f3f0a0", "#9aa7ff", "#f4a6df",
    "#f3efe2", "#ffb38a", "#a8e6ff", "#ffd0a8"
  ];
  var COVER_COLORS = [
    ["#0b7a60", "#d9fff0"], ["#9b3a05", "#ffe6d4"],
    ["#303a9e", "#e4e7ff"], ["#7a1558", "#ffe0f5"],
    ["#5b5300", "#fbf7c4"], ["#134f6b", "#dff4ff"],
    ["#5d236f", "#f4dcff"], ["#7a1d2e", "#ffe1e6"]
  ];
  var FALLBACK_CATEGORIES = [
    { id: "news", name: "News", term: "news", blurb: "The world, explained" },
    { id: "true-crime", name: "True Crime", term: "true crime", blurb: "Cases and investigations" },
    { id: "comedy", name: "Comedy", term: "comedy", blurb: "Long-form funny" },
    { id: "technology", name: "Technology", term: "technology", blurb: "How we build things" },
    { id: "science", name: "Science", term: "science", blurb: "Curiosity, tested" },
    { id: "history", name: "History", term: "history", blurb: "The long view" },
    { id: "business", name: "Business", term: "business", blurb: "Money and work" },
    { id: "health", name: "Health", term: "health", blurb: "The body and mind" },
    { id: "culture", name: "Society & Culture", term: "society culture", blurb: "People and ideas" },
    { id: "arts", name: "Arts", term: "arts", blurb: "Books, film and music" },
    { id: "sports", name: "Sports", term: "sports", blurb: "Games and the people in them" },
    { id: "fiction", name: "Fiction", term: "fiction audio drama", blurb: "Stories in sound" }
  ];
  var SUGGESTIONS = ["true crime", "technology", "comedy", "science", "history", "health", "fiction"];
  var SPEEDS = [0.8, 1, 1.2, 1.5, 1.75, 2, 2.5];
  var SLEEP_OPTIONS = [
    { label: "5 minutes", value: 5 },
    { label: "10 minutes", value: 10 },
    { label: "15 minutes", value: 15 },
    { label: "30 minutes", value: 30 },
    { label: "45 minutes", value: 45 },
    { label: "60 minutes", value: 60 },
    { label: "End of episode", value: -1 },
    { label: "Off", value: 0 }
  ];

  var lastPlayerError = "";
  var state = {
    started: false,
    visible: false,
    seeded: false,
    seed: null,
    seedError: null,
    tab: "home",
    sheetOpen: false,
    sheetTimer: 0,
    libraryTab: "subscriptions",
    playlistOpen: null,
    playlistEditing: false,
    searchTerm: "",
    searchType: "shows",
    searchScope: "directory",
    searchTimer: 0,
    searchToken: 0,
    searchLoading: false,
    searchError: null,
    searchResults: null,
    recentSearches: [],
    show: null,
    showOpen: false,
    actionOpen: false,
    actionEpisode: null,
    actionContext: [],
    actionFocus: null,
    actionView: "main",
    importing: false,
    playerOpen: false,
    menu: "",
    seeking: false,
    lastFocus: null,
    sheetFocus: null,
    overlayFocus: null,
    lastDeepLink: "",
    deepToken: 0,
    drag: null,
    restoreAttempted: false,
    playerState: null
  };

  /* ---- small helpers ----------------------------------------------------- */

  function node(tag, className, text) {
    var element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined && text !== null) element.textContent = String(text);
    return element;
  }

  function button(className, label) {
    var element = node("button", className);
    element.type = "button";
    if (label !== undefined && label !== null) element.textContent = label;
    return element;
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
    var element = button(className || "pod-icon-btn");
    element.setAttribute("aria-label", label);
    element.title = label;
    element.appendChild(icon(name));
    return element;
  }

  function clear(element) {
    while (element && element.firstChild) element.removeChild(element.firstChild);
  }

  function append(parent, children) {
    children.forEach(function (child) {
      if (child) parent.appendChild(child);
    });
    return parent;
  }

  function text(value, max) {
    var out = typeof value === "string" ? value : "";
    out = out.replace(/\s+/g, " ").trim();
    if (max && out.length > max) {
      out = out.slice(0, Math.max(0, max - 1)).replace(/\s+\S*$/, "") + "\u2026";
    }
    return out;
  }

  function longText(value, max) {
    var out = typeof value === "string" ? value : "";
    out = out.replace(/\r/g, "").replace(/[ \t]+\n/g, "\n").trim();
    if (max && out.length > max) out = out.slice(0, max).replace(/\s+\S*$/, "") + "\u2026";
    return out;
  }

  function https(value) {
    return typeof value === "string" && /^https:\/\//i.test(value);
  }

  function hashText(value) {
    var hash = 0;
    for (var i = 0; i < value.length; i++) hash = ((hash << 5) - hash + value.charCodeAt(i)) | 0;
    return Math.abs(hash);
  }

  function initialOf(value) {
    var clean = text(value, 40);
    return clean ? clean.charAt(0).toUpperCase() : "P";
  }

  function cover(item, className) {
    var title = item && (item.title || item.podcastTitle || item.podcastName) || "Podcast";
    var art = item && (item.art || item.artSmall);
    var wrap = node("span", "pod-cover" + (className ? " " + className : ""));
    var pair = COVER_COLORS[hashText(String(item && item.id || title)) % COVER_COLORS.length];
    var fallback = node("span", "pod-cover-fallback", initialOf(title));
    fallback.style.background = pair[0];
    fallback.style.color = pair[1];
    wrap.appendChild(fallback);
    if (https(art)) {
      var image = document.createElement("img");
      image.alt = "";
      image.loading = "lazy";
      image.decoding = "async";
      image.referrerPolicy = "no-referrer";
      image.addEventListener("error", function () { image.remove(); });
      image.src = art;
      wrap.appendChild(image);
    }
    return wrap;
  }

  function parseDate(episode) {
    if (episode && typeof episode.date === "number" && isFinite(episode.date)) return episode.date;
    var iso = episode && episode.published;
    var time = iso ? Date.parse(iso) : NaN;
    return isFinite(time) ? time : 0;
  }

  function dateLabel(episode) {
    var time = parseDate(episode);
    if (!time) return "";
    var date = new Date(time);
    var now = new Date();
    var days = Math.floor((Date.now() - time) / 86400000);
    if (days === 0) return "Today";
    if (days === 1) return "Yesterday";
    if (days > 1 && days < 7) return days + " days ago";
    return date.toLocaleDateString(undefined, {
      day: "numeric",
      month: "short",
      year: date.getFullYear() === now.getFullYear() ? undefined : "numeric"
    });
  }

  function clock(seconds) {
    if (!isFinite(seconds) || seconds < 0) seconds = 0;
    seconds = Math.floor(seconds);
    var hours = Math.floor(seconds / 3600);
    var minutes = Math.floor((seconds % 3600) / 60);
    var secs = seconds % 60;
    if (hours) return hours + ":" + String(minutes).padStart(2, "0") + ":" + String(secs).padStart(2, "0");
    return minutes + ":" + String(secs).padStart(2, "0");
  }

  function spokenDuration(seconds) {
    if (!isFinite(seconds) || seconds <= 0) return "";
    var minutes = Math.round(seconds / 60);
    if (minutes < 60) return minutes + " min";
    var hours = Math.floor(minutes / 60);
    var rest = minutes % 60;
    return hours + " hr" + (rest ? " " + rest + " min" : "");
  }

  function rateLabel(rate) {
    return String(Math.round(rate * 100) / 100).replace(".", ".") + "\u00D7";
  }

  function progressFor(episode) {
    var saved = store.progressFor(episode.id);
    if (!saved) return null;
    var duration = saved.duration > 0 ? saved.duration : (episode.duration || 0);
    var ratio = duration > 0 ? Math.min(1, Math.max(0, saved.position / duration)) : 0;
    return {
      position: saved.position,
      duration: duration,
      ratio: ratio,
      completed: !!saved.completed || (duration > 0 && saved.position / duration >= 0.95),
      updated: saved.updated || 0
    };
  }

  function progressBar(ratio, className) {
    var bar = node("span", "pod-progress" + (className ? " " + className : ""));
    var fill = node("span", "pod-progress-bar");
    fill.style.width = Math.round(Math.min(1, Math.max(0, ratio || 0)) * 100) + "%";
    bar.appendChild(fill);
    return bar;
  }

  function toast(message, kind) {
    if (!els.toasts) return;
    var item = node("div", "pod-toast" + (kind === "error" ? " pod-toast-error" : ""), message);
    item.setAttribute("role", "status");
    els.toasts.appendChild(item);
    while (els.toasts.children.length > 3) els.toasts.firstElementChild.remove();
    window.setTimeout(function () {
      item.classList.add("is-out");
      window.setTimeout(function () { item.remove(); }, 260);
    }, 4200);
  }

  function emptyState(title, detail, actions) {
    var box = node("div", "pod-empty");
    box.appendChild(node("span", "pod-empty-glyph", "\u25CF"));
    box.appendChild(node("h3", "", title));
    box.appendChild(node("p", "", detail));
    if (actions && actions.length) {
      var row = node("div", "pod-empty-actions");
      actions.forEach(function (action) {
        var element = button(action.primary ? "pod-btn pod-btn-primary" : "pod-btn");
        if (action.icon) {
          element.appendChild(icon(action.icon));
          element.appendChild(node("span", "", action.label));
        } else {
          element.textContent = action.label;
        }
        element.addEventListener("click", action.onClick);
        row.appendChild(element);
      });
      box.appendChild(row);
    }
    return box;
  }

  function errorState(message, retry) {
    var card = node("div", "pod-error");
    card.appendChild(node("strong", "", "That did not load"));
    card.appendChild(node("p", "", message || "The podcast directory could not be reached."));
    var again = button("pod-btn");
    again.appendChild(icon("refresh"));
    again.appendChild(node("span", "", "Try again"));
    again.addEventListener("click", retry);
    card.appendChild(again);
    return card;
  }

  function sectionHead(title, eyebrow, note, action) {
    var head = node("div", "pod-section-head");
    var copy = node("div", "pod-section-head-copy");
    if (eyebrow) copy.appendChild(node("p", "pod-eyebrow", eyebrow));
    copy.appendChild(node("h3", "", title));
    if (note) copy.appendChild(node("p", "pod-section-note", note));
    head.appendChild(copy);
    if (action) {
      var actionButton = button("pod-section-action", action.label);
      actionButton.appendChild(icon("chevron"));
      actionButton.addEventListener("click", action.onClick);
      head.appendChild(actionButton);
    }
    return head;
  }

  function externalLink(url, label, className) {
    if (!https(url)) return null;
    var link = document.createElement("a");
    link.className = className || "pod-btn pod-btn-ghost";
    link.href = url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.referrerPolicy = "no-referrer";
    link.appendChild(node("span", "", label));
    link.appendChild(icon("external"));
    return link;
  }

  function metaLine(parts) {
    return parts.filter(Boolean).join(" \u00B7 ");
  }

  function plural(count, singular, pluralForm) {
    return count + " " + (count === 1 ? singular : (pluralForm || singular + "s"));
  }

  /* Lookup responses often omit the long show description that the search
     catalogue carries. A live refresh must enrich the cached show, never
     blank fields with empty values. */
  var SHOW_FIELDS = {
    id: true, title: true, author: true, description: true, category: true,
    categories: true, art: true, artSmall: true, feed: true, appleUrl: true,
    episodeCount: true, explicit: true, episodes: true
  };

  function mergeShow(base, patch) {
    var out = Object.assign({}, base || {});
    if (!patch || typeof patch !== "object") return out;
    Object.keys(patch).forEach(function (key) {
      if (!Object.prototype.hasOwnProperty.call(SHOW_FIELDS, key)) return;
      var value = patch[key];
      if (value === undefined || value === null || value === "") return;
      if (Array.isArray(value) && !value.length) return;
      out[key] = value;
    });
    return out;
  }

  function focusElement(element) {
    if (!element || typeof element.focus !== "function") return;
    try { element.focus({ preventScroll: true }); }
    catch (error) { element.focus(); }
  }

  function replaceChildren(element, children) {
    if (!element) return;
    var top = element.scrollTop;
    var left = element.scrollLeft;
    clear(element);
    append(element, children);
    element.scrollTop = top;
    element.scrollLeft = left;
  }

  /* Keep background layers out of the tab order and the accessibility tree.
     The folder tabs stay live while a sheet is open; an overlay owns focus. */
  function syncInert() {
    var overlay = state.playerOpen || state.showOpen || state.actionOpen;
    if (els.stage) els.stage.inert = overlay || state.sheetOpen;
    if (els.sheet) els.sheet.inert = !state.sheetOpen || overlay;
    if (els.show) els.show.inert = state.playerOpen || state.actionOpen;
    if (els.player) els.player.inert = !state.playerOpen || state.actionOpen;
    if (els.actions) els.actions.inert = !state.actionOpen;
    /* The bottom drawer is out of view while a folder page owns the screen;
       the folder page carries its own tab strip. */
    if (els.tabs) els.tabs.inert = !!overlay || state.sheetOpen;
    if (els.mini) els.mini.inert = !!overlay;
  }

  /* A transition can be throttled in a background tab or interrupted by the
     browser. After the intended duration, snap the element to its open state
     so a click can never leave the folder page stranded below the viewport. */
  function settleOpen(element, isOpen) {
    if (!element || reduceMotion) return;
    window.setTimeout(function () {
      if (!isOpen()) return;
      element.classList.add("is-settled");
      window.setTimeout(function () { element.classList.remove("is-settled"); }, 120);
    }, 620);
  }

  /* ---- seed -------------------------------------------------------------- */

  function podcasts() {
    return state.seed && Array.isArray(state.seed.podcasts) ? state.seed.podcasts : [];
  }

  function categories() {
    return state.seed && Array.isArray(state.seed.categories) && state.seed.categories.length
      ? state.seed.categories : FALLBACK_CATEGORIES;
  }

  function podcastById(id) {
    if (!id) return null;
    var list = podcasts();
    for (var i = 0; i < list.length; i++) {
      if (String(list[i].id) === String(id)) return list[i];
    }
    var follows = store.follows();
    for (var j = 0; j < follows.length; j++) {
      if (String(follows[j].id) === String(id)) return follows[j];
    }
    return null;
  }

  function episodeById(id) {
    if (!id) return null;
    var lists = [];
    if (state.show && state.show.episodes) lists.push(state.show.episodes);
    if (state.playerState && state.playerState.episode) lists.push([state.playerState.episode]);
    lists.push(store.likedEpisodes());
    lists.push(store.history().map(function (entry) { return entry.episode; }));
    lists.push(store.queue());
    lists.push(podcasts().reduce(function (all, item) {
      return all.concat(item.episodes || []);
    }, []));
    for (var i = 0; i < lists.length; i++) {
      var list = lists[i];
      for (var j = 0; j < list.length; j++) {
        if (String(list[j].id) === String(id)) return list[j];
      }
    }
    return null;
  }

  function latestEpisode(show) {
    if (!show || !show.episodes || !show.episodes.length) return null;
    return show.episodes[0];
  }

  function allSeedEpisodes() {
    var out = [];
    podcasts().forEach(function (show) {
      (show.episodes || []).forEach(function (episode) {
        out.push(episode);
      });
    });
    return out.sort(function (a, b) { return parseDate(b) - parseDate(a); });
  }

  function picks() {
    var list = podcasts();
    if (!list.length) return [];
    var featured = state.seed && state.seed.featured;
    if (!Array.isArray(featured) || !featured.length) return list.slice(0, 12);
    var out = [];
    var seen = Object.create(null);
    featured.forEach(function (id) {
      var show = podcastById(id);
      if (show && !seen[show.id]) {
        seen[show.id] = true;
        out.push(show);
      }
    });
    list.forEach(function (show) {
      if (!seen[show.id]) {
        seen[show.id] = true;
        out.push(show);
      }
    });
    return out;
  }

  function featuredShow() {
    var shelf = picks();
    if (!shelf.length) return null;
    var index = Math.floor(Date.now() / 86400000) % shelf.length;
    return shelf[index];
  }

  function followingCategories() {
    var counts = Object.create(null);
    var follows = store.follows();
    follows.forEach(function (show) {
      (show.categories && show.categories.length ? show.categories : [show.category]).forEach(function (name) {
        if (name) counts[name] = (counts[name] || 0) + 1;
      });
    });
    return Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a]; });
  }

  function listeningCategories() {
    var counts = Object.create(null);
    function add(show, weight) {
      if (!show) return;
      (show.categories && show.categories.length ? show.categories : [show.category]).forEach(function (name) {
        if (name) counts[name] = (counts[name] || 0) + weight;
      });
    }
    store.follows().forEach(function (show) { add(show, 3); });
    store.history().slice(0, 30).forEach(function (entry) {
      add(podcastById(entry.episode.podcastId), 1);
    });
    return Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a]; });
  }

  function lastPlayedShow() {
    var history = store.history();
    if (!history.length) return null;
    var episode = history[0].episode;
    var show = podcastById(episode.podcastId);
    if (show) return show;
    return podcasts().filter(function (candidate) {
      return candidate.title === episode.podcastTitle;
    })[0] || null;
  }

  /* Daily Mix is generated entirely on-device. It uses the categories the
     visitor follows and actually listens to, one fresh episode per show, and
     a stable day-seeded order so it does not jump around on every render. */
  function dailyMix() {
    var cats = listeningCategories();
    var catSet = Object.create(null);
    cats.slice(0, 4).forEach(function (name) { catSet[name] = true; });
    var shelf = podsForMix(catSet);
    var episodes = [];
    var seen = Object.create(null);
    function add(episode) {
      if (!episode || !episode.id || !https(episode.audio) || seen[episode.id]) return;
      var progress = progressFor(episode);
      if (progress && progress.completed) return;
      seen[episode.id] = true;
      episodes.push(episode);
    }
    shelf.forEach(function (show) {
      (show.episodes || []).slice(0, 2).forEach(add);
    });
    if (!episodes.length) allSeedEpisodes().forEach(add);
    var dayKey = new Date().toISOString().slice(0, 10);
    episodes.sort(function (a, b) {
      var ah = hashText(dayKey + ":" + a.id);
      var bh = hashText(dayKey + ":" + b.id);
      return ah - bh;
    });
    episodes = episodes.slice(0, 24);
    var total = episodes.reduce(function (sum, episode) { return sum + (episode.duration || 0); }, 0);
    return {
      episodes: episodes,
      categories: cats.slice(0, 3),
      total: total,
      title: "Your Daily Mix",
      blurb: cats.length
        ? "Built from " + cats.slice(0, 3).join(", ") + " and the shows you actually play."
        : "One episode from each corner of the MUZIC shelf, refreshed every day."
    };
  }

  function podsForMix(catSet) {
    var shelf = picks();
    if (!Object.keys(catSet).length) return shelf.slice(0, 8);
    var filtered = shelf.filter(function (show) {
      var names = show.categories && show.categories.length ? show.categories : [show.category];
      return names.some(function (name) { return catSet[name]; });
    });
    return filtered.length ? filtered : shelf.slice(0, 8);
  }

  function mixSection(mix) {
    if (!mix || !mix.episodes.length) return null;
    var section = node("section", "pod-section pod-mix-section");
    var card = node("div", "pod-mix-card");
    var art = node("div", "pod-mix-art");
    mix.episodes.slice(0, 4).forEach(function (episode, index) {
      var tile = cover(episode, "pod-mix-cover pod-mix-cover-" + (index + 1));
      tile.setAttribute("aria-hidden", "true");
      art.appendChild(tile);
    });
    art.appendChild(node("span", "pod-mix-badge", "MIX"));
    card.appendChild(art);

    var copy = node("div", "pod-mix-copy");
    var eyebrow = node("p", "pod-eyebrow");
    eyebrow.appendChild(icon("spark"));
    eyebrow.appendChild(document.createTextNode("Made for you · " +
      new Date().toLocaleDateString(undefined, { weekday: "long" })));
    copy.appendChild(eyebrow);
    copy.appendChild(node("h3", "", mix.title));
    copy.appendChild(node("p", "pod-mix-blurb", mix.blurb));
    copy.appendChild(node("p", "pod-meta", metaLine([
      mix.episodes.length + " episodes",
      spokenDuration(mix.total),
      mix.categories.length ? mix.categories.join(" / ") : "All categories"
    ])));

    var actions = node("div", "pod-mix-actions");
    var play = button("pod-btn pod-btn-primary");
    play.appendChild(icon("play", "icon--fill"));
    play.appendChild(node("span", "", "Play mix"));
    play.addEventListener("click", function () {
      playEpisode(mix.episodes[0], mix.episodes);
    });
    actions.appendChild(play);

    var queue = button("pod-btn pod-btn-ghost");
    queue.appendChild(icon("queue"));
    queue.appendChild(node("span", "", "Add all to queue"));
    queue.addEventListener("click", function () {
      var added = typeof store.enqueueMany === "function"
        ? store.enqueueMany(mix.episodes, { next: true })
        : 0;
      if (typeof player.enqueue === "function") {
        mix.episodes.forEach(function (episode) { player.enqueue(episode); });
      }
      if (added) {
        toast("Added " + added + " episode" + (added === 1 ? "" : "s") + " to your queue.");
        if (state.sheetOpen && state.tab === "library") renderLibrary();
        syncPlayer();
      } else {
        toast("Those episodes are already in your queue.");
      }
    });
    actions.appendChild(queue);
    copy.appendChild(actions);
    card.appendChild(copy);
    section.appendChild(card);
    return section;
  }

  function continueListening() {
    var entries = store.history().filter(function (entry) {
      var progress = progressFor(entry.episode);
      return progress && progress.position > 15 && !progress.completed;
    });
    return entries.slice(0, 10).map(function (entry) {
      return { episode: entry.episode, progress: progressFor(entry.episode) };
    });
  }

  function newEpisodes() {
    var followed = Object.create(null);
    store.follows().forEach(function (show) { followed[String(show.id)] = true; });
    var cats = Object.create(null);
    listeningCategories().slice(0, 4).forEach(function (name) { cats[name] = true; });
    var preferred = podcasts().filter(function (show) {
      if (followed[String(show.id)]) return true;
      var names = show.categories && show.categories.length ? show.categories : [show.category];
      return names.some(function (name) { return cats[name]; });
    });
    var list = [];
    var seen = Object.create(null);
    function add(episode) {
      if (!episode || seen[episode.id]) return;
      seen[episode.id] = true;
      list.push(episode);
    }
    preferred.forEach(function (show) {
      (show.episodes || []).slice(0, 2).forEach(add);
    });
    if (list.length < 10) allSeedEpisodes().forEach(add);
    list.sort(function (a, b) { return parseDate(b) - parseDate(a); });
    if (!list.length) {
      list = store.history().map(function (entry) { return entry.episode; });
    }
    return list.slice(0, 14);
  }

  function shortEpisodes() {
    return allSeedEpisodes().filter(function (episode) {
      return episode.duration > 0 && episode.duration <= 30 * 60;
    }).slice(0, 12);
  }

  function forYouShows() {
    var followed = store.follows().map(function (show) { return String(show.id); });
    var categoriesLiked = listeningCategories();
    if (!categoriesLiked.length) return [];
    return podcasts().filter(function (show) {
      if (followed.indexOf(String(show.id)) !== -1) return false;
      var names = show.categories && show.categories.length ? show.categories : [show.category];
      return names.some(function (name) { return categoriesLiked.indexOf(name) !== -1; });
    }).slice(0, 10);
  }

  /* ---- player actions ---------------------------------------------------- */

  function playEpisode(episode, list, options) {
    var opts = options || {};
    if (!episode || !https(episode.audio)) {
      toast("This episode does not have a playable audio file.", "error");
      return;
    }
    var queue = Array.isArray(list) && list.length ? list.slice() : [episode];
    if (!queue.some(function (item) { return item.id === episode.id; })) queue.unshift(episode);
    store.setQueue(queue);
    player.playEpisode(episode, {
      queue: queue,
      autoplay: opts.autoplay !== false,
      startAt: typeof opts.startAt === "number" ? opts.startAt : null
    });
    state.playerState = player.state();
    renderHome();
    if (state.sheetOpen && state.tab === "library") renderLibrary();
    syncPlayer();
  }

  function togglePlayback() {
    if (!player.episode) {
      var show = featuredShow();
      var latest = latestEpisode(show);
      if (latest) playEpisode(latest, show.episodes);
      else openSheet("discover", { focusSearch: true });
      return;
    }
    player.toggle();
  }

  function addToQueue(episode) {
    if (!episode) return;
    var added = store.enqueue(episode);
    if (typeof player.enqueue === "function") player.enqueue(episode);
    if (added >= 0) {
      toast("Episode added to your queue.");
      if (state.sheetOpen && state.tab === "library" && state.libraryTab === "queue") renderLibrary();
      syncPlayer();
    } else {
      toast("That episode is already in your queue.");
    }
  }

  function toggleLike(episode) {
    if (!episode) return;
    var liked = store.toggleLike(episode);
    toast(liked ? "Saved to your liked episodes." : "Removed from liked episodes.");
    if (state.showOpen) renderShow();
    if (state.sheetOpen && state.tab === "library" && state.libraryTab === "liked") renderLibrary();
    if (state.playerOpen) syncPlayer();
  }

  function openActions(episode, context) {
    if (!episode) return;
    if (state.actionOpen) closeActions({ restoreFocus: false });
    state.actionEpisode = episode;
    state.actionContext = context || [episode];
    state.actionView = "main";
    state.actionFocus = document.activeElement;
    state.actionOpen = true;
    if (els.actions) {
      els.actions.hidden = false;
      els.actions.removeAttribute("inert");
      void els.actions.offsetWidth;
      els.actions.classList.add("is-open");
    }
    renderActions();
    syncInert();
    updateMiniVisibility();
    window.setTimeout(function () {
      if (state.actionOpen) focusElement(els.actionsClose);
    }, reduceMotion ? 0 : 160);
  }

  function closeActions(options) {
    var opts = options || {};
    if (!state.actionOpen) return;
    state.actionOpen = false;
    state.actionEpisode = null;
    state.actionView = "main";
    if (els.actions) {
      els.actions.classList.remove("is-open");
      els.actions.hidden = true;
      els.actions.setAttribute("inert", "");
    }
    syncInert();
    updateMiniVisibility();
    if (opts.restoreFocus !== false && state.actionFocus && document.contains(state.actionFocus)) {
      focusElement(state.actionFocus);
    }
    state.actionFocus = null;
  }

  function renderActions() {
    if (!els.actionsList || !state.actionEpisode) return;
    var episode = state.actionEpisode;
    var progress = progressFor(episode);
    var completed = !!(progress && progress.completed);
    if (els.actionsArt) {
      clear(els.actionsArt);
      els.actionsArt.appendChild(cover(episode));
    }
    if (els.actionsShow) els.actionsShow.textContent = episode.podcastTitle || "Podcast";
    if (els.actionsTitle) els.actionsTitle.textContent = episode.title;
    if (els.actionsMeta) {
      els.actionsMeta.textContent = metaLine([
        dateLabel(episode),
        spokenDuration(episode.duration),
        completed ? "Played" : ""
      ]);
    }
    clear(els.actionsList);

    if (state.actionView === "playlist") {
      renderPlaylistChooser(episode);
      return;
    }

    var items = [];
    items.push({
      icon: "play",
      label: "Play episode",
      detail: progress && !completed ? "Resume at " + clock(progress.position) : "Start from the beginning",
      onClick: function () {
        closeActions();
        playEpisode(episode, state.actionContext, {
          startAt: progress && !completed ? progress.position : null
        });
      }
    });
    items.push({
      icon: "next",
      label: "Play next",
      detail: "Jump the queue",
      onClick: function () {
        if (typeof store.enqueue === "function") store.enqueue(episode, { next: true });
        if (typeof player.playNext === "function") player.playNext(episode);
        toast("Playing next after the current episode.");
        closeActions();
        syncPlayer();
      }
    });
    items.push({
      icon: "queue",
      label: store.isQueued(episode.id) ? "In your queue" : "Add to queue",
      detail: store.isQueued(episode.id) ? "Already saved for later" : "Save for later",
      disabled: store.isQueued(episode.id),
      onClick: function () {
        addToQueue(episode);
        closeActions();
      }
    });
    items.push({
      icon: store.isLiked(episode.id) ? "heart" : "heart",
      label: store.isLiked(episode.id) ? "Remove from liked" : "Like episode",
      detail: store.isLiked(episode.id) ? "Remove the heart" : "Keep it in your library",
      filled: store.isLiked(episode.id),
      onClick: function () {
        toggleLike(episode);
        renderActions();
      }
    });
    items.push({
      icon: "plus",
      label: "Add to playlist",
      detail: "Collect episodes for later",
      onClick: function () {
        state.actionView = "playlist";
        renderActions();
      }
    });
    items.push({
      icon: completed ? "refresh" : "check",
      label: completed ? "Mark as unplayed" : "Mark as played",
      detail: completed ? "Put it back in the feed" : "Skip it without finishing",
      onClick: function () {
        if (completed) store.markUnplayed(episode.id);
        else store.markPlayed(episode);
        toast(completed ? "Marked as unplayed." : "Marked as played.");
        if (state.showOpen) renderShow();
        renderHome();
        closeActions();
      }
    });
    items.push({
      icon: "share",
      label: "Share episode",
      detail: "Copy a deep link",
      onClick: function () {
        closeActions();
        shareEpisode(episode);
      }
    });
    items.push({
      icon: "info",
      label: "Open show",
      detail: text(episode.podcastTitle, 60),
      onClick: function () {
        var show = podcastById(episode.podcastId);
        closeActions();
        openShow(show || showStub(episode));
      }
    });

    items.forEach(function (item) {
      els.actionsList.appendChild(actionItem(item));
    });
  }

  function actionItem(item) {
    var element = button("pod-action-item" + (item.disabled ? " is-disabled" : ""));
    if (item.disabled) element.disabled = true;
    var mark = node("span", "pod-action-icon");
    mark.appendChild(icon(item.icon, item.filled ? "icon--fill" : ""));
    element.appendChild(mark);
    var copy = node("span", "pod-action-copy");
    copy.appendChild(node("strong", "", item.label));
    if (item.detail) copy.appendChild(node("span", "", item.detail));
    element.appendChild(copy);
    element.appendChild(icon("chevron", "pod-action-arrow"));
    element.addEventListener("click", item.onClick);
    return element;
  }

  function renderPlaylistChooser(episode) {
    var back = button("pod-action-back");
    back.appendChild(icon("arrow-left"));
    back.appendChild(node("span", "", "Add to playlist"));
    back.addEventListener("click", function () {
      state.actionView = "main";
      renderActions();
    });
    els.actionsList.appendChild(back);

    var playlists = typeof store.playlists === "function" ? store.playlists() : [];
    if (!playlists.length) {
      els.actionsList.appendChild(node("p", "pod-actions-note",
        "No playlists yet. Give this one a name — the episode is added straight away."));
    } else {
      var list = node("div", "pod-playlist-picker");
      playlists.forEach(function (playlist) {
        var contains = (playlist.episodes || []).some(function (row) {
          return String(row.id) === String(episode.id);
        });
        var row = button("pod-playlist-pick" + (contains ? " is-added" : ""));
        row.appendChild(icon(contains ? "check" : "plus"));
        var copy = node("span", "pod-playlist-pick-copy");
        copy.appendChild(node("strong", "", playlist.name));
        copy.appendChild(node("span", "", plural((playlist.episodes || []).length, "episode")));
        row.appendChild(copy);
        if (contains) row.appendChild(node("span", "pod-playlist-pick-state", "Added"));
        row.addEventListener("click", function () {
          if (typeof store.removeFromPlaylist === "function" && contains) {
            store.removeFromPlaylist(playlist.id, episode.id);
            toast("Removed from " + playlist.name + ".");
          } else if (typeof store.addToPlaylist === "function") {
            store.addToPlaylist(playlist.id, episode);
            toast("Added to " + playlist.name + ".");
          }
          renderActions();
          if (state.sheetOpen && state.tab === "library") renderLibrary();
        });
        list.appendChild(row);
      });
      els.actionsList.appendChild(list);
    }

    var form = node("form", "pod-playlist-create pod-playlist-create-compact");
    var input = document.createElement("input");
    input.type = "text";
    input.maxLength = 60;
    input.placeholder = "New playlist name";
    input.setAttribute("aria-label", "New playlist name");
    var create = button("pod-btn pod-btn-primary", "Create & add");
    create.type = "submit";
    form.appendChild(input);
    form.appendChild(create);
    form.addEventListener("submit", function (event) {
      event.preventDefault();
      if (typeof store.createPlaylist !== "function") {
        toast("Playlists are unavailable in this browser session.", "error");
        return;
      }
      var name = input.value.trim();
      var playlist = name ? store.createPlaylist(name) : null;
      if (!playlist) {
        toast("Use a new playlist name.", "error");
        focusElement(input);
        return;
      }
      if (typeof store.addToPlaylist === "function") store.addToPlaylist(playlist.id, episode);
      toast("Added to " + playlist.name + ".");
      state.actionView = "main";
      renderActions();
      if (state.sheetOpen && state.tab === "library") renderLibrary();
    });
    els.actionsList.appendChild(form);
  }

  function toggleFollow(show) {
    if (!show) return;
    var following = store.toggleFollow(show);
    toast(following ? "Show followed." : "Show unfollowed.");
    if (state.showOpen) renderShow();
    if (state.sheetOpen && state.tab === "library") renderLibrary();
    renderHome();
    if (state.sheetOpen && state.tab === "discover") renderDiscover();
  }

  function shareEpisode(episode) {
    if (!episode) return;
    var url = location.origin + location.pathname +
      "#/podcast?episode=" + encodeURIComponent(episode.id) +
      "&show=" + encodeURIComponent(episode.podcastId || "");
    share(episode.title, episode.podcastTitle || "MUZIC Podcasts", url);
  }

  function shareShow(show) {
    if (!show) return;
    var url = location.origin + location.pathname + "#/podcast?show=" + encodeURIComponent(show.id);
    share(show.title, show.author || "MUZIC Podcasts", url);
  }

  function share(title, textValue, url) {
    if (navigator.share) {
      navigator.share({ title: text(title, 120), text: textValue, url: url }).catch(function () {});
      return;
    }
    copyText(url).then(function () {
      toast("Link copied to the clipboard.");
    }).catch(function () {
      toast("Could not copy the link.", "error");
    });
  }

  function copyText(value) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(value);
    }
    return new Promise(function (resolve, reject) {
      var area = document.createElement("textarea");
      area.value = value;
      area.setAttribute("readonly", "");
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      var ok = false;
      try { ok = document.execCommand("copy"); } catch (error) { ok = false; }
      area.remove();
      if (ok) resolve();
      else reject(new Error("copy failed"));
    });
  }

  /* ---- tabs and sheet ---------------------------------------------------- */

  function setFolderState() {
    els.app.dataset.podTab = state.tab;
    Array.prototype.forEach.call(els.app.querySelectorAll("button[data-pod-tab]"), function (tab) {
      var active = tab.dataset.podTab === state.tab;
      var inBottomDrawer = !!tab.closest(".pod-tabs");
      if (inBottomDrawer) {
        tab.classList.toggle("is-active", active && state.sheetOpen);
        tab.setAttribute("aria-expanded",
          state.sheetOpen && active ? "true" : "false");
      } else {
        tab.classList.toggle("is-active", active);
        tab.setAttribute("aria-selected", active ? "true" : "false");
      }
      /* The bottom drawer holds two plain buttons, so both stay tabbable.
         The top folder strip is a real tablist with roving tabindex. */
      tab.tabIndex = inBottomDrawer ? 0 : (active ? 0 : -1);
    });
  }

  /* Keep the address bar shareable without firing the hash router. Deep-link
     queries (?show= / ?episode=) are left untouched. */
  function syncRouteHash() {
    if (!state.visible || !window.history || typeof window.history.replaceState !== "function") return;
    if (window.location.hash.indexOf("?") !== -1) return;
    var target = state.tab === "home" ? "#/podcast" : "#/podcast/" + state.tab;
    if (window.location.hash !== target) {
      try { window.history.replaceState(null, "", target); } catch (error) {}
    }
  }

  function selectTab(name, options) {
    var opts = options || {};
    if (name !== "home" && name !== "discover" && name !== "library") name = "home";
    var previous = state.tab;
    state.tab = name;
    setFolderState();
    syncRouteHash();

    if (name === "home") {
      closeSheet({ restoreFocus: opts.focus !== false });
      return;
    }

    openSheet(name, {
      focusSearch: !!opts.focusSearch,
      fromTab: previous !== name
    });
  }

  function openSheet(name, options) {
    var opts = options || {};
    if (name !== "discover" && name !== "library") return;
    state.tab = name;
    setFolderState();
    syncRouteHash();
    updateSheetChrome();

    if (!state.sheetOpen) {
      state.sheetFocus = document.activeElement;
      state.sheetOpen = true;
      state.tab = name;
      els.app.classList.add("is-sheet-open");
      els.sheet.hidden = false;
      els.sheet.removeAttribute("inert");
      els.sheet.setAttribute("aria-hidden", "false");
      els.sheet.classList.remove("is-settled");
      /* Force a style flush so the full-page slide-up starts immediately. */
      void els.sheet.offsetWidth;
      els.sheet.classList.add("is-open");
      settleOpen(els.sheet, function () { return state.sheetOpen; });
      if (els.sheetBody) els.sheetBody.scrollTop = 0;
    }

    renderSheetPanels();
    if (els.sheetBody) els.sheetBody.scrollTop = 0;
    updateMiniVisibility();
    syncInert();

    if (opts.focusSearch) {
      window.setTimeout(function () {
        if (state.sheetOpen && els.searchInput) focusElement(els.searchInput);
      }, reduceMotion ? 0 : 260);
    } else if (state.sheetOpen) {
      window.setTimeout(function () {
        if (state.sheetOpen) focusElement(els.sheetTitle);
      }, reduceMotion ? 0 : 220);
    }
  }

  function closeSheet(options) {
    var opts = options || {};
    if (!state.sheetOpen) return;
    state.sheetOpen = false;
    state.tab = "home";
    setFolderState();
    syncRouteHash();
    els.app.classList.remove("is-sheet-open");
    els.sheet.classList.remove("is-open", "is-settled");
    els.sheet.setAttribute("aria-hidden", "true");
    if (state.sheetTimer) window.clearTimeout(state.sheetTimer);
    state.sheetTimer = 0;
    /* Close is immediate. A transition that gets throttled can otherwise
       leave the drawer stuck over the app; the opening animation is enough. */
    els.sheet.hidden = true;
    els.sheet.setAttribute("inert", "");

    var focusTarget = opts.restoreFocus === false ? null :
      (state.sheetFocus && document.contains(state.sheetFocus) ? state.sheetFocus :
        els.tabs.querySelector(".pod-folder"));
    state.sheetFocus = null;
    updateMiniVisibility();
    syncInert();
    if (focusTarget) focusElement(focusTarget);
  }

  function updateSheetChrome() {
    var discover = state.tab === "discover";
    if (els.sheetTitle) els.sheetTitle.textContent = discover ? "Discover" : "Library";
    if (els.sheetKicker) {
      els.sheetKicker.textContent = discover ? "Browse the directory" : "Saved on this device";
    }
  }

  function renderSheetPanels() {
    if (!els.panelDiscover || !els.panelLibrary) return;
    els.panelDiscover.hidden = state.tab !== "discover";
    els.panelLibrary.hidden = state.tab !== "library";
    if (state.tab === "discover") renderDiscover();
    else renderLibrary();
  }

  /* ---- home -------------------------------------------------------------- */

  function renderHome() {
    if (!els.home) return;
    if (!state.seeded) {
      if (!state.seedError) return;
    }
    var fragment = document.createDocumentFragment();
    var shelf = picks();
    var featured = featuredShow();

    fragment.appendChild(featured
      ? heroCard(featured)
      : genericHero());

    var mix = dailyMix();
    var mixEl = mixSection(mix);
    if (mixEl) fragment.appendChild(mixEl);

    var continuing = continueListening();
    if (continuing.length) {
      fragment.appendChild(railSection(
        "Continue listening",
        "Where you left off",
        "Your saved progress",
        continuing.map(function (entry) {
          return episodeCard(entry.episode, { progress: entry.progress, context: continuing.map(function (row) { return row.episode; }) });
        }),
        { label: "Library", onClick: function () { selectTab("library"); setLibraryTab("history"); } }
      ));
    }

    var newest = newEpisodes();
    if (newest.length) {
      fragment.appendChild(railSection(
        "New episodes",
        "Fresh in the feed",
        "The latest from the shows on your shelf",
        newest.map(function (episode) {
          return episodeCard(episode, { context: newest });
        }),
        { label: "Discover", onClick: function () { openSheet("discover", { focusSearch: true }); } }
      ));
    }

    if (shelf.length) {
      var chartSection = node("section", "pod-section pod-chart-section");
      chartSection.appendChild(sectionHead(
        "The MUZIC chart",
        "Ranked by the shelf",
        "A hand-kept top ten, refreshed with the site",
        { label: "All shows", onClick: function () { openSheet("discover"); } }
      ));
      var chart = node("div", "pod-rank-list");
      shelf.slice(0, 10).forEach(function (show, index) {
        chart.appendChild(rankRow(show, index));
      });
      chartSection.appendChild(chart);
      fragment.appendChild(chartSection);
    }

    var cats = categories();
    if (cats.length) {
      var categorySection = node("section", "pod-section");
      categorySection.appendChild(sectionHead(
        "Find your next show",
        "Browse",
        cats.length + " doors into the directory",
        { label: "Discover", onClick: function () { openSheet("discover"); } }
      ));
      var grid = node("div", "pod-category-grid");
      cats.slice(0, 12).forEach(function (category, index) {
        grid.appendChild(categoryTile(category, index));
      });
      categorySection.appendChild(grid);
      fragment.appendChild(categorySection);
    }

    if (shelf.length) {
      fragment.appendChild(railSection(
        "The MUZIC shelf",
        "Picks",
        "Shows worth keeping",
        shelf.slice(0, 10).map(showCard),
        { label: "Discover", onClick: function () { openSheet("discover"); } }
      ));
    }

    var shorts = shortEpisodes();
    if (shorts.length) {
      fragment.appendChild(railSection(
        "Short listens",
        "Under 30 minutes",
        "For the walk, the kettle, the gap before a meeting",
        shorts.slice(0, 10).map(function (episode) {
          return episodeCard(episode, { context: shorts });
        })
      ));
    }

    var suggested = forYouShows();
    if (suggested.length) {
      var lastShow = lastPlayedShow();
      var because = lastShow
        ? "Because you listened to " + text(lastShow.title, 44)
        : "Because you follow " + listeningCategories()[0];
      fragment.appendChild(railSection(
        because,
        "For you",
        "More from the corners of the directory you keep returning to",
        suggested.slice(0, 10).map(showCard),
        { label: "Library", onClick: function () { selectTab("library"); } }
      ));
    }

    if (state.seedError) {
      fragment.appendChild(errorState("The curated shelf could not load, but live search still works.", function () {
        loadSeed(true);
      }));
    }

    var stageTop = els.stage ? els.stage.scrollTop : 0;
    replaceChildren(els.home, [fragment]);
    /* On phones the stage itself is the scroller; keep the reader's place
       when a like, follow or playback change rebuilds the home rails. */
    if (els.stage) els.stage.scrollTop = stageTop;
  }

  function genericHero() {
    var hero = node("section", "pod-hero pod-hero-generic");
    var copy = node("div", "pod-hero-copy");
    copy.appendChild(node("p", "pod-kicker", "MUZIC Podcasts \u00B7 " + new Date().toLocaleDateString(undefined, { weekday: "long" })));
    copy.appendChild(node("h2", "pod-hero-title", "Listen to something worth your time."));
    copy.appendChild(node("p", "pod-hero-desc",
      "Follow the shows you love, search the whole directory and keep your place. No account, no ads, no feed algorithm."));
    var actions = node("div", "pod-hero-actions");
    var discover = button("pod-btn pod-btn-primary");
    discover.appendChild(icon("compass"));
    discover.appendChild(node("span", "", "Browse the directory"));
    discover.addEventListener("click", function () { openSheet("discover", { focusSearch: true }); });
    actions.appendChild(discover);
    copy.appendChild(actions);
    var art = node("div", "pod-hero-art pod-hero-art-generic");
    art.appendChild(node("span", "pod-hero-monogram", "P"));
    art.appendChild(node("span", "pod-hero-tag", "No account. No ads. Your shelf."));
    hero.appendChild(copy);
    hero.appendChild(art);
    return hero;
  }

  function heroCard(show) {
    var latest = latestEpisode(show);
    var hero = node("section", "pod-hero");
    var copy = node("div", "pod-hero-copy");

    var kicker = node("p", "pod-kicker");
    kicker.appendChild(node("span", "pod-dot"));
    kicker.appendChild(document.createTextNode(" Daily pick \u00B7 " + text(show.category || "Podcast", 40)));
    copy.appendChild(kicker);
    copy.appendChild(node("h2", "pod-hero-title", show.title));
    copy.appendChild(node("p", "pod-hero-desc", text(show.description, 210) || "A show from the MUZIC shelf."));

    var meta = node("p", "pod-hero-meta");
    meta.appendChild(node("span", "", text(show.author, 60) || "Podcast"));
    if (show.episodeCount) {
      meta.appendChild(node("span", "", show.episodeCount.toLocaleString() + " episodes"));
    }
    if (latest) {
      meta.appendChild(node("span", "", "Latest " + (dateLabel(latest) || "episode")));
    }
    copy.appendChild(meta);

    var actions = node("div", "pod-hero-actions");
    if (latest) {
      var play = button("pod-btn pod-btn-primary");
      play.appendChild(icon("play", "icon--fill"));
      play.appendChild(node("span", "", "Play latest"));
      play.addEventListener("click", function () {
        playEpisode(latest, show.episodes && show.episodes.length ? show.episodes : [latest]);
      });
      actions.appendChild(play);
    }
    var about = button("pod-btn");
    about.appendChild(node("span", "", "About the show"));
    about.addEventListener("click", function () { openShow(show); });
    actions.appendChild(about);
    copy.appendChild(actions);

    if (latest) {
      var latestLine = node("p", "pod-hero-latest");
      latestLine.appendChild(node("span", "pod-eyebrow", "Latest episode"));
      latestLine.appendChild(node("strong", "", latest.title));
      copy.appendChild(latestLine);
    }

    var artButton = button("pod-hero-art");
    var heroCover = cover(show, "pod-hero-cover");
    heroCover.setAttribute("aria-hidden", "true");
    artButton.appendChild(heroCover);
    var artTag = node("span", "pod-hero-art-tag", "Listen");
    artTag.appendChild(icon("play", "icon--fill"));
    artButton.appendChild(artTag);
    artButton.appendChild(node("span", "sr-only", "Open " + text(show.title, 80)));
    artButton.addEventListener("click", function () { openShow(show); });

    hero.appendChild(copy);
    hero.appendChild(artButton);
    return hero;
  }

  function railSection(title, eyebrow, note, cards, action) {
    var section = node("section", "pod-section");
    section.appendChild(sectionHead(title, eyebrow, note, action));
    var rail = node("div", "pod-rail");
    cards.forEach(function (card) { if (card) rail.appendChild(card); });
    section.appendChild(rail);
    return section;
  }

  function episodeCard(episode, options) {
    var opts = options || {};
    var card = node("article", "pod-episode-card");
    var artButton = button("pod-episode-card-art");
    artButton.setAttribute("aria-label", "Play " + text(episode.title, 100));
    artButton.appendChild(cover(episode));
    var playBadge = node("span", "pod-episode-card-play");
    playBadge.appendChild(icon("play", "icon--fill"));
    artButton.appendChild(playBadge);
    if (opts.progress) {
      artButton.appendChild(progressBar(opts.progress.ratio, "pod-progress-onart"));
    }
    var current = state.playerState && state.playerState.episode &&
      state.playerState.episode.id === episode.id && state.playerState.playing;
    if (current) artButton.classList.add("is-playing");
    artButton.addEventListener("click", function () {
      playEpisode(episode, opts.context);
    });
    card.appendChild(artButton);
    var more = iconButton("more", "Episode actions", "pod-episode-card-more");
    more.setAttribute("aria-haspopup", "dialog");
    more.addEventListener("click", function () {
      openActions(episode, opts.context);
    });
    card.appendChild(more);
    card.appendChild(node("p", "pod-episode-card-show", text(episode.podcastTitle, 70)));
    card.appendChild(node("h4", "pod-episode-card-title", episode.title));
    card.appendChild(node("p", "pod-meta", metaLine([
      dateLabel(episode),
      spokenDuration(episode.duration),
      opts.progress && opts.progress.position > 15 ? Math.round(opts.progress.ratio * 100) + "% played" : ""
    ])));
    return card;
  }

  function showCard(show) {
    var card = node("article", "pod-show-card");
    var art = button("pod-show-card-art");
    art.setAttribute("aria-label", "Open " + text(show.title, 90));
    art.appendChild(cover(show));
    var latest = latestEpisode(show);
    if (latest) {
      var play = node("span", "pod-show-card-play");
      play.appendChild(icon("play", "icon--fill"));
      art.appendChild(play);
    }
    art.addEventListener("click", function () { openShow(show); });
    card.appendChild(art);

    var title = button("pod-show-card-title", show.title);
    title.addEventListener("click", function () { openShow(show); });
    card.appendChild(title);
    card.appendChild(node("p", "pod-show-card-author", text(show.author, 70) || "Podcast"));

    var foot = node("div", "pod-show-card-foot");
    foot.appendChild(node("span", "pod-badge", text(show.category || "Podcast", 32)));
    var follow = button("pod-show-follow");
    var following = store.isFollowing(show.id);
    follow.classList.toggle("is-following", following);
    follow.setAttribute("aria-pressed", following ? "true" : "false");
    follow.appendChild(icon(following ? "check" : "plus"));
    follow.appendChild(node("span", "", following ? "Following" : "Follow"));
    follow.addEventListener("click", function (event) {
      event.stopPropagation();
      toggleFollow(show);
    });
    foot.appendChild(follow);
    card.appendChild(foot);
    return card;
  }

  function rankRow(show, index) {
    var latest = latestEpisode(show);
    var row = node("article", "pod-rank-row");
    var main = button("pod-rank-main");
    main.appendChild(node("span", "pod-rank-num", String(index + 1).padStart(2, "0")));
    main.appendChild(cover(show, "pod-rank-art"));
    var copy = node("span", "pod-rank-copy");
    copy.appendChild(node("strong", "", show.title));
    copy.appendChild(node("span", "", metaLine([text(show.author, 60), text(show.category, 30)])));
    main.appendChild(copy);
    main.addEventListener("click", function () { openShow(show); });
    row.appendChild(main);

    if (latest) {
      var play = iconButton("play", "Play the latest " + text(show.title, 60), "pod-play-btn pod-rank-play");
      clear(play);
      play.appendChild(icon("play", "icon--fill"));
      play.addEventListener("click", function () {
        playEpisode(latest, show.episodes && show.episodes.length ? show.episodes : [latest]);
      });
      row.appendChild(play);
    }
    return row;
  }

  function categoryTile(category, index) {
    var tile = button("pod-category-tile");
    tile.style.setProperty("--tile", CATEGORY_COLORS[index % CATEGORY_COLORS.length]);
    tile.appendChild(node("span", "pod-category-num", String(index + 1).padStart(2, "0")));
    tile.appendChild(node("strong", "", category.name));
    tile.appendChild(node("span", "", category.blurb || ""));
    tile.appendChild(icon("chevron", "pod-category-arrow"));
    tile.addEventListener("click", function () {
      openSheet("discover", { focusSearch: false });
      if (els.searchInput) els.searchInput.value = category.name;
      runSearch(category.term || category.name, { force: true });
      if (els.searchInput) focusElement(els.searchInput);
    });
    return tile;
  }

  /* ---- discover ---------------------------------------------------------- */

  function renderDiscover() {
    if (!els.categoryGrid) return;
    var cats = categories();
    var categoryFragment = document.createDocumentFragment();
    cats.slice(0, 12).forEach(function (category, index) {
      categoryFragment.appendChild(categoryTile(category, index));
    });
    replaceChildren(els.categoryGrid, [categoryFragment]);

    var shelf = picks();
    if (els.picksRail) {
      replaceChildren(els.picksRail, shelf.slice(0, 12).map(showCard));
    }
    var shorts = shortEpisodes();
    if (els.shortRail) {
      replaceChildren(els.shortRail, shorts.slice(0, 12).map(function (episode) {
        return episodeCard(episode, { context: shorts });
      }));
    }

    if (els.recentSearches) {
      var recents = store.recentSearches();
      var parent = els.recentSearches.closest(".pod-section");
      if (!recents.length) {
        if (parent) parent.hidden = true;
      } else {
        if (parent) parent.hidden = false;
        var chips = node("div", "pod-chips");
        var fragment = document.createDocumentFragment();
        recents.forEach(function (term) {
          var chip = button("pod-chip");
          chip.appendChild(icon("search"));
          chip.appendChild(node("span", "", term));
          chip.addEventListener("click", function () {
            if (els.searchInput) els.searchInput.value = term;
            runSearch(term, { force: true });
          });
          fragment.appendChild(chip);
        });
        var clearChip = button("pod-chip pod-chip-clear", "Clear");
        clearChip.addEventListener("click", function () {
          if (typeof store.clearRecentSearches === "function") store.clearRecentSearches();
          state.recentSearches = [];
          renderDiscover();
        });
        fragment.appendChild(clearChip);
        chips.appendChild(fragment);
        replaceChildren(els.recentSearches, [chips]);
      }
    }

    if (state.searchTerm) {
      if (els.discover) els.discover.hidden = true;
    } else {
      if (els.discover) els.discover.hidden = false;
      if (els.searchResults) clear(els.searchResults);
      if (els.resultTabs) els.resultTabs.hidden = true;
    }
  }

  function showSearchUi(active) {
    if (els.discover) els.discover.hidden = active;
    if (els.searchResults) els.searchResults.hidden = !active;
    if (els.resultTabs) {
      els.resultTabs.hidden = !active || state.searchTerm.length < 2;
    }
  }

  function updateSearchClear() {
    if (!els.searchClear) return;
    els.searchClear.hidden = !(els.searchInput && els.searchInput.value);
  }

  function announceSearch(message) {
    if (els.searchStatus) els.searchStatus.textContent = message;
  }

  function setSearchScope(scope) {
    if (scope !== "directory" && scope !== "library") scope = "directory";
    state.searchScope = scope;
    Array.prototype.forEach.call(els.scopeButtons || [], function (button) {
      var active = button.dataset.podScope === scope;
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-pressed", active ? "true" : "false");
    });
    if (els.searchInput) {
      els.searchInput.placeholder = scope === "library"
        ? "Search your follows, queue and saved episodes"
        : "Search shows and episodes";
      els.searchInput.setAttribute("aria-label", scope === "library"
        ? "Search your podcast library"
        : "Search shows and episodes");
    }
    if (els.scopeNote) {
      els.scopeNote.textContent = scope === "library"
        ? "On-device only · nothing leaves this browser"
        : "Requests go directly to Apple Podcasts";
    }
    if (state.searchTerm) runSearch(state.searchTerm, { force: false });
    else renderDiscover();
  }

  /* A genuinely local search across follows, queue, likes, history and
     playlists. No directory request is made in this mode. */
  function libraryEpisodes() {
    var out = [];
    var seen = Object.create(null);
    function add(episode) {
      if (!episode || !episode.id || seen[episode.id]) return;
      seen[episode.id] = true;
      out.push(episode);
    }
    store.follows().forEach(function (show) {
      (show.episodes || []).forEach(add);
      var seeded = podcastById(show.id);
      if (seeded) (seeded.episodes || []).forEach(add);
    });
    store.queue().forEach(add);
    store.likedEpisodes().forEach(add);
    store.history().forEach(function (entry) { add(entry.episode); });
    if (typeof store.playlists === "function") {
      store.playlists().forEach(function (playlist) {
        (playlist.episodes || []).forEach(add);
      });
    }
    return out;
  }

  function localSearch(term) {
    var query = term.toLowerCase();
    var podcasts = store.follows().filter(function (show) {
      return [show.title, show.author, show.category, show.description]
        .concat(show.categories || [])
        .join(" ").toLowerCase().indexOf(query) !== -1;
    }).slice(0, 40);
    var episodes = libraryEpisodes().filter(function (episode) {
      return [episode.title, episode.podcastTitle, episode.description]
        .join(" ").toLowerCase().indexOf(query) !== -1;
    }).slice(0, 60);
    return { podcasts: podcasts, episodes: episodes, cached: true, local: true };
  }

  function runLocalSearch(term) {
    var token = ++state.searchToken;
    state.searchLoading = false;
    state.searchError = null;
    state.searchResults = localSearch(term);
    store.addRecentSearch(term);
    if (state.searchResults.podcasts.length) state.searchType = "shows";
    else if (state.searchResults.episodes.length) state.searchType = "episodes";
    announceSearch("Library search: " + plural(state.searchResults.podcasts.length, "show") +
      " and " + plural(state.searchResults.episodes.length, "episode") + " found.");
    renderSearch();
    return token;
  }

  function runSearch(term, options) {
    var opts = options || {};
    term = String(term || "").trim();
    state.searchTerm = term;
    if (state.searchTimer) {
      window.clearTimeout(state.searchTimer);
      state.searchTimer = 0;
    }
    updateSearchClear();
    if (!term) {
      state.searchResults = null;
      state.searchError = null;
      state.searchLoading = false;
      state.searchToken++;
      showSearchUi(false);
      if (els.searchResults) clear(els.searchResults);
      if (els.resultTabs) els.resultTabs.hidden = true;
      announceSearch("Search cleared.");
      if (state.sheetOpen && state.tab === "discover") renderDiscover();
      return;
    }
    if (term.length < 2) {
      state.searchResults = null;
      state.searchError = null;
      state.searchLoading = false;
      state.searchToken++;
      showSearchUi(true);
      announceSearch("Type at least two letters to search.");
      renderSearch();
      return;
    }

    showSearchUi(true);
    if (els.searchResults) els.searchResults.scrollTop = 0;
    if (els.sheetBody) els.sheetBody.scrollTop = 0;
    if (state.searchScope === "library") {
      runLocalSearch(term);
      return;
    }

    var token = ++state.searchToken;
    state.searchLoading = true;
    state.searchError = null;
    state.searchResults = null;
    announceSearch("Searching Apple Podcasts.");
    renderSearch();

    api.searchAll(term, { limit: 24, force: !!opts.force }).then(function (result) {
      if (token !== state.searchToken) return;
      state.searchResults = result;
      state.searchLoading = false;
      state.searchError = null;
      store.addRecentSearch(term);
      announceSearch("Directory search: " +
        plural((result.podcasts && result.podcasts.length) || 0, "show") + " and " +
        plural((result.episodes && result.episodes.length) || 0, "episode") + " found.");
      if (state.searchResults && state.searchResults.podcasts && state.searchResults.podcasts.length) {
        state.searchType = "shows";
      } else if (state.searchResults && state.searchResults.episodes && state.searchResults.episodes.length) {
        state.searchType = "episodes";
      }
      renderSearch();
      if (state.sheetOpen && state.tab === "discover") renderDiscover();
    }).catch(function (error) {
      if (token !== state.searchToken) return;
      state.searchLoading = false;
      state.searchError = error && error.message ? error.message : "Search could not be completed.";
      announceSearch("Search failed.");
      renderSearch();
    });
  }

  function renderSearch() {
    if (!els.searchResults) return;
    var top = els.searchResults.scrollTop;
    clear(els.searchResults);

    if (!state.searchTerm) {
      els.searchResults.hidden = true;
      return;
    }
    els.searchResults.hidden = false;
    if (els.resultTabs) {
      els.resultTabs.hidden = false;
      var result = state.searchResults || { podcasts: [], episodes: [] };
      var showCount = (result.podcasts || []).length;
      var episodeCount = (result.episodes || []).length;
      Array.prototype.forEach.call(els.resultTabs.querySelectorAll("[data-pod-result]"), function (tab) {
        var type = tab.dataset.podResult;
        var active = type === state.searchType;
        tab.classList.toggle("is-active", active);
        tab.setAttribute("aria-selected", active ? "true" : "false");
        tab.tabIndex = active ? 0 : -1;
        tab.textContent = (type === "shows" ? "Shows" : "Episodes") +
          (!state.searchLoading ? " \u00B7 " + (type === "shows" ? showCount : episodeCount) : "");
      });
    }

    if (state.searchLoading) {
      var loading = node("div", "pod-search-loading");
      loading.appendChild(node("p", "pod-eyebrow", "Searching the directory"));
      for (var i = 0; i < 4; i++) loading.appendChild(node("span", "pod-skeleton pod-skeleton-row"));
      els.searchResults.appendChild(loading);
      return;
    }

    if (state.searchError) {
      els.searchResults.appendChild(errorState(state.searchError, function () {
        runSearch(state.searchTerm, { force: true });
      }));
      return;
    }

    if (state.searchTerm.length < 2) {
      if (els.resultTabs) els.resultTabs.hidden = true;
      els.searchResults.appendChild(emptyState(
        "Keep typing",
        state.searchScope === "library"
          ? "Search your follows, queue, likes, history and playlists with at least two letters."
          : "Search the show directory and episode titles with at least two letters.",
        []
      ));
      return;
    }

    var data = state.searchResults;
    if (!data || ((!data.podcasts || !data.podcasts.length) && (!data.episodes || !data.episodes.length))) {
      if (state.searchScope === "library") {
        var localEmpty = emptyState(
          "Nothing in your library matches \u201C" + state.searchTerm + "\u201D",
          "Your library search only covers shows you follow, saved episodes, history, the queue and playlists. Search the directory to find something new.",
          [{
            label: "Search Apple Podcasts",
            primary: true,
            icon: "search",
            onClick: function () {
              if (els.searchInput) els.searchInput.value = state.searchTerm;
              setSearchScope("directory");
            }
          }]
        );
        els.searchResults.appendChild(localEmpty);
        announceSearch("No matches in your library.");
        return;
      }
      var suggestions = node("div", "pod-chips");
      SUGGESTIONS.forEach(function (suggestion) {
        var chip = button("pod-chip", suggestion);
        chip.addEventListener("click", function () {
          if (els.searchInput) els.searchInput.value = suggestion;
          runSearch(suggestion, { force: true });
        });
        suggestions.appendChild(chip);
      });
      els.searchResults.appendChild(emptyState(
        "Nothing matched \u201C" + state.searchTerm + "\u201D",
        "Try a broader term, a host name or a category. The directory is large; the spelling is literal.",
        []
      ));
      els.searchResults.lastElementChild.appendChild(suggestions);
      announceSearch("No matches found.");
      return;
    }

    var scopeNote = state.searchScope === "library" ? "On this device" : "Directory";

    if (state.searchType === "episodes") {
      var episodeSection = node("section", "pod-section");
      episodeSection.appendChild(sectionHead("Episodes", "Results", metaLine([
        plural(data.episodes.length, "match", "matches"), scopeNote
      ])));
      if (!data.episodes.length) {
        episodeSection.appendChild(emptyState(
          "No episode titles matched",
          "The show search found something, but no individual episode title did. Open the Shows tab instead.",
          []
        ));
      } else {
        var list = node("div", "pod-list");
        data.episodes.forEach(function (episode) {
          list.appendChild(episodeRow(episode, { context: data.episodes, showPodcast: true }));
        });
        episodeSection.appendChild(list);
      }
      els.searchResults.appendChild(episodeSection);
    } else {
      var showSection = node("section", "pod-section");
      showSection.appendChild(sectionHead("Shows", "Results", metaLine([
        plural(data.podcasts.length, "match", "matches"), scopeNote
      ])));
      if (!data.podcasts.length) {
        showSection.appendChild(emptyState(
          "No shows matched",
          "Try a broader term. Episode titles may still match, so check the Episodes tab.",
          []
        ));
      } else {
        var grid = node("div", "pod-show-grid");
        data.podcasts.forEach(function (show) { grid.appendChild(showCard(show)); });
        showSection.appendChild(grid);
      }
      els.searchResults.appendChild(showSection);
    }
    els.searchResults.scrollTop = top;
  }

  /* ---- library ----------------------------------------------------------- */

  function setLibraryTab(name) {
    if (["subscriptions", "queue", "playlists", "history", "liked", "settings"].indexOf(name) === -1) return;
    state.libraryTab = name;
    if (name !== "playlists") {
      state.playlistOpen = null;
      state.playlistEditing = false;
    }
    Array.prototype.forEach.call(els.libraryPivots.querySelectorAll("[data-pod-library]"), function (tab) {
      var active = tab.dataset.podLibrary === name;
      tab.classList.toggle("is-active", active);
      tab.setAttribute("aria-selected", active ? "true" : "false");
      tab.tabIndex = active ? 0 : -1;
    });
    renderLibrary();
    if (els.sheetBody) els.sheetBody.scrollTop = 0;
  }

  function libraryStats() {
    var stats = store.stats();
    var minutes = Math.round((stats.seconds || 0) / 60);
    var playlistCount = typeof store.playlists === "function" ? store.playlists().length : 0;
    var row = node("div", "pod-library-stats");
    [
      { value: store.follows().length, label: "Following" },
      { value: store.queue().length, label: "Queued" },
      { value: playlistCount, label: "Playlists" },
      { value: minutes < 60 ? minutes + "m" : Math.round(minutes / 6) / 10 + "h", label: "Listened" }
    ].forEach(function (stat) {
      var cell = node("div", "pod-stat");
      cell.appendChild(node("b", "", String(stat.value)));
      cell.appendChild(node("span", "", stat.label));
      row.appendChild(cell);
    });
    var exportButton = button("pod-btn pod-btn-ghost pod-export", "Export OPML");
    exportButton.appendChild(icon("download"));
    exportButton.addEventListener("click", exportOPML);
    row.appendChild(exportButton);
    return row;
  }

  function renderLibrary() {
    if (!els.library) return;
    var fragment = document.createDocumentFragment();
    fragment.appendChild(libraryStats());

    if (state.libraryTab === "subscriptions") renderSubscriptions(fragment);
    else if (state.libraryTab === "queue") renderQueue(fragment);
    else if (state.libraryTab === "playlists") renderPlaylists(fragment);
    else if (state.libraryTab === "history") renderHistory(fragment);
    else if (state.libraryTab === "liked") renderLiked(fragment);
    else renderSettings(fragment);

    replaceChildren(els.library, [fragment]);
  }

  function renderSubscriptions(fragment) {
    var follows = store.follows();
    if (!follows.length) {
      fragment.appendChild(emptyState(
        "Your shelf is empty",
        "Follow a show and it will wait here. No account, no newsletter, no notification permission.",
        [{
          label: "Discover podcasts",
          primary: true,
          icon: "compass",
          onClick: function () { openSheet("discover", { focusSearch: true }); }
        }]
      ));
      return;
    }
    var section = node("section", "pod-section");
    section.appendChild(sectionHead("Subscriptions", "On this device", follows.length + " show" + (follows.length === 1 ? "" : "s")));
    var grid = node("div", "pod-show-grid");
    follows.forEach(function (show) { grid.appendChild(showCard(show)); });
    section.appendChild(grid);
    fragment.appendChild(section);
  }

  function playlistArt(playlist) {
    var art = node("span", "pod-playlist-art");
    art.setAttribute("aria-hidden", "true");
    var episodes = (playlist.episodes || []).slice(0, 4);
    if (episodes.length) {
      episodes.forEach(function (episode) {
        art.appendChild(cover(episode));
      });
    } else {
      art.appendChild(icon("library", "pod-playlist-art-glyph"));
    }
    return art;
  }

  function playlistCreateForm() {
    var form = node("form", "pod-playlist-create");
    var input = document.createElement("input");
    input.type = "text";
    input.maxLength = 60;
    input.placeholder = "Name a new playlist";
    input.setAttribute("aria-label", "New playlist name");
    var submit = button("pod-btn pod-btn-primary", "Create");
    submit.type = "submit";
    submit.appendChild(icon("plus"));
    form.appendChild(input);
    form.appendChild(submit);
    form.addEventListener("submit", function (event) {
      event.preventDefault();
      if (typeof store.createPlaylist !== "function") {
        toast("Playlists are unavailable in this browser session.", "error");
        return;
      }
      var name = input.value.trim();
      var playlist = name ? store.createPlaylist(name) : null;
      if (!playlist) {
        toast("Use a new playlist name.", "error");
        focusElement(input);
        return;
      }
      state.playlistOpen = playlist.id;
      state.playlistEditing = false;
      renderLibrary();
      toast("Created " + playlist.name + ".");
    });
    return form;
  }

  function renderPlaylists(fragment) {
    var playlists = typeof store.playlists === "function" ? store.playlists() : [];
    if (state.playlistOpen) {
      var selected = playlists.filter(function (playlist) {
        return playlist.id === state.playlistOpen;
      })[0];
      if (selected) {
        renderPlaylistDetail(fragment, selected);
        return;
      }
      state.playlistOpen = null;
    }

    var section = node("section", "pod-section");
    section.appendChild(sectionHead("Playlists", "Made by you", playlists.length + " playlist" + (playlists.length === 1 ? "" : "s")));
    section.appendChild(playlistCreateForm());

    if (!playlists.length) {
      section.appendChild(emptyState(
        "Make your first playlist",
        "Collect episodes across shows for a commute, a walk or a long night. Playlists stay on this device.",
        []
      ));
      fragment.appendChild(section);
      return;
    }

    var grid = node("div", "pod-playlist-grid");
    playlists.forEach(function (playlist) {
      var card = node("article", "pod-playlist-card");
      var main = button("pod-playlist-card-main");
      main.appendChild(playlistArt(playlist));
      var copy = node("span", "pod-playlist-card-copy");
      copy.appendChild(node("strong", "", playlist.name));
      copy.appendChild(node("span", "pod-meta", metaLine([
        plural((playlist.episodes || []).length, "episode"),
        spokenDuration((playlist.episodes || []).reduce(function (sum, episode) {
          return sum + (episode.duration || 0);
        }, 0))
      ])));
      main.appendChild(copy);
      main.addEventListener("click", function () {
        state.playlistOpen = playlist.id;
        state.playlistEditing = false;
        renderLibrary();
        if (els.sheetBody) els.sheetBody.scrollTop = 0;
      });
      card.appendChild(main);
      if ((playlist.episodes || []).length) {
        var play = iconButton("play", "Play " + playlist.name, "pod-play-btn pod-playlist-play");
        clear(play);
        play.appendChild(icon("play", "icon--fill"));
        play.addEventListener("click", function () {
          playEpisode(playlist.episodes[0], playlist.episodes.slice());
        });
        card.appendChild(play);
      }
      grid.appendChild(card);
    });
    section.appendChild(grid);
    fragment.appendChild(section);
  }

  function renderPlaylistDetail(fragment, playlist) {
    var episodes = playlist.episodes || [];
    var section = node("section", "pod-section pod-playlist-detail");
    var back = button("pod-action-back");
    back.appendChild(icon("arrow-left"));
    back.appendChild(node("span", "", "All playlists"));
    back.addEventListener("click", function () {
      state.playlistOpen = null;
      state.playlistEditing = false;
      renderLibrary();
      if (els.sheetBody) els.sheetBody.scrollTop = 0;
    });
    section.appendChild(back);

    var head = node("div", "pod-playlist-detail-head");
    head.appendChild(playlistArt(playlist));
    var copy = node("div", "pod-playlist-detail-copy");
    copy.appendChild(node("p", "pod-eyebrow", "Your playlist"));
    if (state.playlistEditing) {
      var form = node("form", "pod-playlist-rename");
      var input = document.createElement("input");
      input.type = "text";
      input.maxLength = 60;
      input.value = playlist.name;
      input.setAttribute("aria-label", "Playlist name");
      var save = button("pod-btn pod-btn-primary", "Save");
      save.type = "submit";
      var cancel = button("pod-btn pod-btn-ghost", "Cancel");
      cancel.type = "button";
      cancel.addEventListener("click", function () {
        state.playlistEditing = false;
        renderLibrary();
      });
      form.appendChild(input);
      form.appendChild(save);
      form.appendChild(cancel);
      form.addEventListener("submit", function (event) {
        event.preventDefault();
        var name = input.value.trim();
        if (!name || typeof store.renamePlaylist !== "function" ||
            !store.renamePlaylist(playlist.id, name)) {
          toast("Use a new playlist name.", "error");
          focusElement(input);
          return;
        }
        state.playlistEditing = false;
        renderLibrary();
        toast("Playlist renamed.");
      });
      copy.appendChild(form);
    } else {
      copy.appendChild(node("h3", "", playlist.name));
    }
    copy.appendChild(node("p", "pod-meta", metaLine([
      plural(episodes.length, "episode"),
      spokenDuration(episodes.reduce(function (sum, episode) { return sum + (episode.duration || 0); }, 0)),
      "On this device"
    ])));

    var actions = node("div", "pod-playlist-detail-actions");
    if (episodes.length) {
      var playAll = button("pod-btn pod-btn-primary", "Play all");
      playAll.appendChild(icon("play", "icon--fill"));
      playAll.addEventListener("click", function () {
        playEpisode(episodes[0], episodes.slice());
      });
      actions.appendChild(playAll);
    }
    var edit = button("pod-btn pod-btn-ghost", "Rename");
    edit.appendChild(icon("settings"));
    edit.addEventListener("click", function () {
      state.playlistEditing = true;
      renderLibrary();
    });
    var remove = button("pod-btn pod-btn-ghost pod-btn-danger", "Delete");
    remove.appendChild(icon("trash"));
    remove.addEventListener("click", function () {
      if (!window.confirm("Delete the playlist \u201C" + playlist.name + "\u201D? The episodes stay in your library.")) return;
      if (typeof store.deletePlaylist === "function") store.deletePlaylist(playlist.id);
      state.playlistOpen = null;
      renderLibrary();
      toast("Playlist deleted.");
    });
    actions.appendChild(edit);
    actions.appendChild(remove);
    copy.appendChild(actions);
    head.appendChild(copy);
    section.appendChild(head);

    if (!episodes.length) {
      section.appendChild(emptyState(
        "This playlist is empty",
        "Use the actions button on any episode and choose Add to playlist.",
        []
      ));
    } else {
      var list = node("div", "pod-list");
      episodes.forEach(function (episode, index) {
        list.appendChild(playlistEpisodeRow(playlist, episode, index, episodes.length));
      });
      section.appendChild(list);
    }
    fragment.appendChild(section);
  }

  function playlistEpisodeRow(playlist, episode, index, total) {
    var context = (playlist.episodes || []).slice();
    var row = node("div", "pod-queue-row pod-playlist-row");
    row.appendChild(node("span", "pod-rank-num", String(index + 1).padStart(2, "0")));
    var main = button("pod-queue-main");
    main.appendChild(cover(episode, "pod-queue-art"));
    var copy = node("span", "pod-queue-copy");
    copy.appendChild(node("strong", "", episode.title));
    copy.appendChild(node("span", "pod-meta", metaLine([
      text(episode.podcastTitle, 60),
      spokenDuration(episode.duration)
    ])));
    main.appendChild(copy);
    main.addEventListener("click", function () { playEpisode(episode, context); });
    row.appendChild(main);

    var actions = node("div", "pod-row-actions");
    var up = iconButton("chevron-up", "Move up", "pod-icon-btn pod-icon-btn-small");
    up.disabled = index === 0;
    up.style.transform = "rotate(-90deg)";
    up.addEventListener("click", function () {
      store.movePlaylistItem(playlist.id, episode.id, -1);
      renderLibrary();
    });
    var down = iconButton("chevron", "Move down", "pod-icon-btn pod-icon-btn-small");
    down.disabled = index === total - 1;
    down.style.transform = "rotate(90deg)";
    down.addEventListener("click", function () {
      store.movePlaylistItem(playlist.id, episode.id, 1);
      renderLibrary();
    });
    var remove = iconButton("close", "Remove from playlist", "pod-icon-btn pod-icon-btn-small");
    remove.addEventListener("click", function () {
      store.removeFromPlaylist(playlist.id, episode.id);
      renderLibrary();
      toast("Removed from " + playlist.name + ".");
    });
    actions.appendChild(up);
    actions.appendChild(down);
    actions.appendChild(remove);
    row.appendChild(actions);

    var play = iconButton("play", "Play " + text(episode.title, 60), "pod-play-btn");
    clear(play);
    play.appendChild(icon("play", "icon--fill"));
    play.addEventListener("click", function () { playEpisode(episode, context); });
    row.appendChild(play);
    return row;
  }

  function renderQueue(fragment) {
    var queue = store.queue();
    if (!queue.length) {
      fragment.appendChild(emptyState(
        "Nothing queued",
        "Add episodes with the queue button. Your queue stays on this device and survives a reload.",
        [{
          label: "Find episodes",
          primary: true,
          icon: "compass",
          onClick: function () { openSheet("discover", { focusSearch: true }); }
        }]
      ));
      return;
    }
    var total = queue.reduce(function (sum, episode) { return sum + (episode.duration || 0); }, 0);
    var section = node("section", "pod-section");
    var head = sectionHead("Up next", "Queue", metaLine([queue.length + " episodes", spokenDuration(total)]));
    var actions = node("div", "pod-section-actions");
    var playAll = button("pod-btn pod-btn-primary", "Play all");
    playAll.appendChild(icon("play", "icon--fill"));
    playAll.addEventListener("click", function () { playEpisode(queue[0], queue); });
    var clear = button("pod-btn pod-btn-ghost", "Clear");
    clear.addEventListener("click", function () {
      if (!window.confirm("Clear the whole queue?")) return;
      store.clearQueue();
      if (typeof player.setQueue === "function") player.setQueue([]);
      renderLibrary();
      syncPlayer();
    });
    actions.appendChild(playAll);
    actions.appendChild(clear);
    head.appendChild(actions);
    section.appendChild(head);

    var list = node("div", "pod-list");
    queue.forEach(function (episode, index) {
      list.appendChild(queueRow(episode, index, queue.length));
    });
    section.appendChild(list);
    fragment.appendChild(section);
  }

  function queueRow(episode, index, total) {
    var row = node("div", "pod-queue-row");
    row.appendChild(node("span", "pod-rank-num", String(index + 1).padStart(2, "0")));
    var main = button("pod-queue-main");
    main.appendChild(cover(episode, "pod-queue-art"));
    var copy = node("span", "pod-queue-copy");
    copy.appendChild(node("strong", "", episode.title));
    copy.appendChild(node("span", "pod-meta", metaLine([
      text(episode.podcastTitle, 60),
      spokenDuration(episode.duration)
    ])));
    main.appendChild(copy);
    main.addEventListener("click", function () { playEpisode(episode, store.queue()); });
    row.appendChild(main);

    var actions = node("div", "pod-row-actions");
    var up = iconButton("chevron-up", "Move up", "pod-icon-btn pod-icon-btn-small");
    up.disabled = index === 0;
    up.style.transform = "rotate(-90deg)";
    up.addEventListener("click", function () {
      store.moveQueue(episode.id, -1);
      if (state.playerState && state.playerState.episode &&
          typeof player.setQueue === "function") player.setQueue(store.queue());
      renderLibrary();
    });
    var down = iconButton("chevron", "Move down", "pod-icon-btn pod-icon-btn-small");
    down.disabled = index === total - 1;
    down.style.transform = "rotate(90deg)";
    down.addEventListener("click", function () {
      store.moveQueue(episode.id, 1);
      if (state.playerState && state.playerState.episode &&
          typeof player.setQueue === "function") player.setQueue(store.queue());
      renderLibrary();
    });
    var remove = iconButton("close", "Remove from queue", "pod-icon-btn pod-icon-btn-small");
    remove.addEventListener("click", function () {
      store.dequeue(episode.id);
      if (state.playerState && state.playerState.episode &&
          typeof player.setQueue === "function") player.setQueue(store.queue());
      renderLibrary();
      syncPlayer();
    });
    actions.appendChild(up);
    actions.appendChild(down);
    actions.appendChild(remove);
    row.appendChild(actions);

    var play = iconButton("play", "Play " + text(episode.title, 60), "pod-play-btn");
    clear(play);
    play.appendChild(icon("play", "icon--fill"));
    play.addEventListener("click", function () { playEpisode(episode, store.queue()); });
    row.appendChild(play);
    return row;
  }

  function renderHistory(fragment) {
    var history = store.history();
    if (!history.length) {
      fragment.appendChild(emptyState(
        "No listening history",
        "Play an episode and it will appear here with your place saved. Nothing leaves the browser.",
        [{
          label: "Discover podcasts",
          primary: true,
          icon: "compass",
          onClick: function () { openSheet("discover", { focusSearch: true }); }
        }]
      ));
      return;
    }
    var section = node("section", "pod-section");
    var head = sectionHead("History", "On this device", history.length + " episode" + (history.length === 1 ? "" : "s"));
    var actions = node("div", "pod-section-actions");
    var clearButton = button("pod-btn pod-btn-ghost", "Clear history");
    clearButton.addEventListener("click", function () {
      if (!window.confirm("Clear your listening history? Saved progress will be removed too.")) return;
      clearListeningData();
      renderLibrary();
      renderHome();
    });
    actions.appendChild(clearButton);
    head.appendChild(actions);
    section.appendChild(head);

    var list = node("div", "pod-list");
    history.slice(0, 60).forEach(function (entry) {
      var row = episodeRow(entry.episode, {
        context: history.map(function (item) { return item.episode; }),
        progress: progressFor(entry.episode),
        dateNote: dateLabel(entry.episode),
        showPodcast: true
      });
      list.appendChild(row);
    });
    section.appendChild(list);
    fragment.appendChild(section);
  }

  function renderLiked(fragment) {
    var liked = store.likedEpisodes();
    if (!liked.length) {
      fragment.appendChild(emptyState(
        "No liked episodes yet",
        "Tap the heart on an episode to keep it. Likes are stored in this browser only.",
        [{
          label: "Discover podcasts",
          primary: true,
          icon: "compass",
          onClick: function () { openSheet("discover", { focusSearch: true }); }
        }]
      ));
      return;
    }
    var section = node("section", "pod-section");
    section.appendChild(sectionHead("Liked episodes", "Saved", liked.length + " episode" + (liked.length === 1 ? "" : "s")));
    var list = node("div", "pod-list");
    liked.forEach(function (episode) {
      list.appendChild(episodeRow(episode, { context: liked, showPodcast: true }));
    });
    section.appendChild(list);
    fragment.appendChild(section);
  }

  function renderInsights(fragment) {
    var insights = typeof store.insights === "function" ? store.insights() : null;
    if (!insights) return;
    var section = node("section", "pod-section pod-settings");
    section.appendChild(sectionHead("Listening insights", "On this device",
      "Private summaries built only from local history"));

    var grid = node("div", "pod-insight-grid");
    [
      {
        label: "Listened",
        value: Math.round((insights.seconds || 0) / 60) + " min",
        detail: (insights.completed || 0) + " episodes finished"
      },
      {
        label: "Following",
        value: String(insights.followed || 0),
        detail: (insights.playlists || 0) + " playlists · " + (insights.queued || 0) + " queued"
      },
      {
        label: "Top category",
        value: insights.topCategories && insights.topCategories.length
          ? insights.topCategories[0].name : "—",
        detail: insights.topCategories && insights.topCategories.length
          ? insights.topCategories[0].count + " signals" : "Listen to a few shows"
      }
    ].forEach(function (item) {
      var card = node("article", "pod-insight-card");
      card.appendChild(node("span", "pod-eyebrow", item.label));
      card.appendChild(node("strong", "", item.value));
      card.appendChild(node("span", "", item.detail));
      grid.appendChild(card);
    });
    section.appendChild(grid);

    if (insights.topCategories && insights.topCategories.length) {
      var bars = node("div", "pod-insight-bars");
      var max = insights.topCategories[0].count || 1;
      insights.topCategories.slice(0, 5).forEach(function (category) {
        var row = node("div", "pod-insight-bar");
        row.appendChild(node("span", "pod-insight-label", category.name));
        var meter = node("span", "pod-insight-meter");
        var fill = node("span", "pod-insight-fill");
        fill.style.width = Math.round((category.count / max) * 100) + "%";
        meter.appendChild(fill);
        row.appendChild(meter);
        row.appendChild(node("span", "pod-insight-count", String(category.count)));
        bars.appendChild(row);
      });
      section.appendChild(bars);
    }

    if (insights.topShows && insights.topShows.length) {
      var top = node("div", "pod-insight-shows");
      insights.topShows.slice(0, 5).forEach(function (show) {
        var row = node("div", "pod-insight-show");
        row.appendChild(cover(show, "pod-insight-show-art"));
        var copy = node("span", "pod-insight-show-copy");
        copy.appendChild(node("strong", "", show.title));
        copy.appendChild(node("span", "pod-meta", metaLine([show.author, show.count + " plays"])));
        row.appendChild(copy);
        var open = button("pod-link", "Open");
        open.addEventListener("click", function () {
          var found = podcastById(show.id);
          openShow(found || show);
        });
        row.appendChild(open);
        top.appendChild(row);
      });
      section.appendChild(top);
    }

    if (!insights.seconds && !insights.followed && !insights.topShows.length) {
      section.appendChild(node("p", "pod-actions-note",
        "Listen to a few episodes and this page will show your own local patterns."));
    }
    fragment.appendChild(section);
  }

  function renderSettings(fragment) {
    var settings = store.settings();
    var stats = store.stats();
    var section = node("section", "pod-section pod-settings");
    section.appendChild(sectionHead("Playback", "Settings", "These stay with this browser"));

    section.appendChild(settingRow(
      "Skip back",
      "The rewind button and the left media key.",
      selectControl([10, 15, 30], settings.skipBack, function (value) {
        store.updateSettings({ skipBack: value });
        syncSkipLabels();
      }, function (value) { return value + " sec"; }, "Skip back")
    ));
    section.appendChild(settingRow(
      "Skip forward",
      "The fast-forward button and the right media key.",
      selectControl([15, 30, 45, 60], settings.skipForward, function (value) {
        store.updateSettings({ skipForward: value });
        syncSkipLabels();
      }, function (value) { return value + " sec"; }, "Skip forward")
    ));
    section.appendChild(settingRow(
      "Playback speed",
      "Also available on the now-playing page.",
      selectControl(SPEEDS, settings.rate, function (value) {
        store.updateSettings({ rate: value });
        player.setRate(value);
        syncPlayer();
      }, rateLabel, "Playback speed")
    ));
    section.appendChild(settingRow(
      "Play next automatically",
      "Continue through the queue when an episode ends.",
      switchControl(settings.autoplayNext, function (value) {
        store.updateSettings({ autoplayNext: value });
      }, "Play next automatically")
    ));
    section.appendChild(settingRow(
      "Sleep fade-out",
      "Lower the volume gently before the sleep timer pauses.",
      selectControl([0, 5, 10, 15, 30], settings.sleepFade || 0, function (value) {
        store.updateSettings({ sleepFade: value });
        if (typeof player.setSleepFade === "function") player.setSleepFade(value);
      }, function (value) {
        return value === 0 ? "Off" : value + " sec";
      }, "Sleep fade-out")
    ));
    fragment.appendChild(section);
    renderInsights(fragment);

    var dataSection = node("section", "pod-section pod-settings");
    dataSection.appendChild(sectionHead("Your data", "Local-first", "Nothing is stored on a MUZIC server"));
    var storage = podcastStorageBytes();
    dataSection.appendChild(settingRow(
      "Storage used",
      "Follows, playlists, queue, likes, history, settings and cached directory results.",
      node("span", "pod-settings-value", formatBytes(storage))
    ));
    dataSection.appendChild(settingRow(
      "Listening",
      "Total time in this browser.",
      node("span", "pod-settings-value", Math.round((stats.seconds || 0) / 60) + " min")
    ));

    var exportRow = settingRow("Subscriptions", "Download an OPML file for another podcast app.", null);
    var exportButton = button("pod-btn pod-btn-ghost", "Export OPML");
    exportButton.appendChild(icon("download"));
    exportButton.addEventListener("click", exportOPML);
    exportRow.appendChild(exportButton);
    dataSection.appendChild(exportRow);

    var importRow = settingRow(
      "Import subscriptions",
      "Read an OPML export from another podcast app. Show titles are looked up on Apple Podcasts; the file itself never leaves this browser.",
      null
    );
    var importButton = button("pod-btn pod-btn-ghost", "Import OPML");
    importButton.appendChild(icon("download"));
    importButton.addEventListener("click", function () {
      if (state.importing) {
        toast("An OPML import is already running.");
        return;
      }
      if (els.opmlInput) els.opmlInput.click();
    });
    importRow.appendChild(importButton);
    dataSection.appendChild(importRow);

    var cacheRow = settingRow(
      "Directory cache",
      "Show and episode search responses cached on this device for up to six hours.",
      null
    );
    var clearCache = button("pod-btn pod-btn-ghost", "Clear cache");
    clearCache.appendChild(icon("trash"));
    clearCache.addEventListener("click", function () {
      clearPodcastCaches();
      renderLibrary();
      toast("Cached directory results cleared.");
    });
    cacheRow.appendChild(clearCache);
    dataSection.appendChild(cacheRow);

    var searchRow = settingRow("Recent searches", "The last few search terms kept in this browser.", null);
    var clearSearch = button("pod-btn pod-btn-ghost", "Clear searches");
    clearSearch.addEventListener("click", function () {
      if (typeof store.clearRecentSearches === "function") store.clearRecentSearches();
      clearPodcastCaches();
      renderLibrary();
      renderDiscover();
      toast("Recent searches and directory cache cleared.");
    });
    searchRow.appendChild(clearSearch);
    dataSection.appendChild(searchRow);

    var clearHistoryRow = settingRow("Listening history", "Remove history and saved progress.", null);
    var clearHistory = button("pod-btn pod-btn-ghost", "Clear history");
    clearHistory.addEventListener("click", function () {
      if (!window.confirm("Clear listening history and saved progress?")) return;
      clearListeningData();
      renderLibrary();
      renderHome();
      toast("Listening history cleared.");
    });
    clearHistoryRow.appendChild(clearHistory);
    dataSection.appendChild(clearHistoryRow);

    var resetRow = settingRow("Reset podcast data", "Follows, queue, likes, history and settings.", null);
    var reset = button("pod-btn pod-btn-ghost pod-btn-danger", "Reset all");
    reset.appendChild(icon("trash"));
    reset.addEventListener("click", function () {
      if (!window.confirm("Reset all podcast data in this browser? This cannot be undone.")) return;
      store.clearAll();
      clearPodcastCaches();
      player.stop();
      state.playerState = null;
      renderAll();
      closePlayer({ restoreFocus: false });
      toast("Podcast data reset.");
    });
    resetRow.appendChild(reset);
    dataSection.appendChild(resetRow);
    fragment.appendChild(dataSection);

    var about = node("section", "pod-section pod-settings");
    about.appendChild(sectionHead("About this room", "Podcasts", "No account. No ads. No analytics."));
    var note = node("p", "pod-note");
    note.textContent = "The show directory and episode search come from Apple Podcasts. " +
      "Artwork and audio are served by Apple, the publishers and sometimes their ad/analytics " +
      "redirect hosts (for example Podtrac, Spotify/Megaphone or Acast). Opening a show or playing " +
      "an episode contacts those hosts directly, so they see your IP address and normal request " +
      "metadata. Follows, playlists, queue, likes, history, progress and settings are kept in this " +
      "browser and are never uploaded. MUZIC has no podcast server and no analytics SDK.";
    about.appendChild(note);
    fragment.appendChild(about);
  }

  function settingRow(title, detail, control) {
    var row = node("div", "pod-settings-row");
    var copy = node("div", "pod-settings-copy");
    copy.appendChild(node("strong", "", title));
    copy.appendChild(node("span", "", detail));
    row.appendChild(copy);
    if (control) row.appendChild(control);
    return row;
  }

  function selectControl(values, current, onChange, format, label) {
    var select = node("select", "pod-select");
    if (label) select.setAttribute("aria-label", label);
    values.forEach(function (value) {
      var option = document.createElement("option");
      option.value = String(value);
      option.textContent = format ? format(value) : String(value);
      if (Number(value) === Number(current)) option.selected = true;
      select.appendChild(option);
    });
    select.addEventListener("change", function () {
      var number = Number(select.value);
      onChange(isFinite(number) ? number : current);
    });
    return select;
  }

  function switchControl(value, onChange, label) {
    var control = button("pod-switch");
    control.setAttribute("role", "switch");
    if (label) control.setAttribute("aria-label", label);
    control.setAttribute("aria-checked", value ? "true" : "false");
    control.classList.toggle("is-on", !!value);
    control.appendChild(node("span", "pod-switch-thumb"));
    control.addEventListener("click", function () {
      var next = control.getAttribute("aria-checked") !== "true";
      control.setAttribute("aria-checked", next ? "true" : "false");
      control.classList.toggle("is-on", next);
      onChange(next);
    });
    return control;
  }

  function clearListeningData() {
    store.history().forEach(function (entry) {
      store.removeProgress(entry.episode.id);
    });
    store.clearHistory();
  }

  /* Directory search terms are stored in the API key cache. Clear both the
     localStorage cache and any podcast entries left in the service-worker
     Cache Storage by older builds. */
  function clearPodcastCaches() {
    if (api && typeof api.clearCache === "function") api.clearCache();
    if (typeof caches === "undefined" || !caches || typeof caches.open !== "function") return;
    caches.open("muzic-api-v1").then(function (cache) {
      return cache.keys().then(function (requests) {
        return Promise.all(requests.map(function (request) {
          try {
            if (new URL(request.url).hostname === "itunes.apple.com") {
              return cache.delete(request);
            }
          } catch (error) {}
          return null;
        }));
      });
    }).catch(function () {});
  }

  function podcastStorageBytes() {
    var total = 0;
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var key = localStorage.key(i);
        if (!key || key.indexOf("muzic-podcast") !== 0) continue;
        var value = localStorage.getItem(key);
        total += (key.length + (value ? value.length : 0)) * 2;
      }
    } catch (error) { return store.storageBytes(); }
    return total;
  }

  function formatBytes(bytes) {
    var value = Number(bytes) || 0;
    if (value < 1024) return value + " B";
    if (value < 1024 * 1024) return Math.round(value / 102.4) / 10 + " KB";
    return Math.round(value / 104857.6) / 10 + " MB";
  }

  function exportOPML() {
    if (!store.follows().length) {
      toast("Follow a show first, then export your subscriptions.");
      return;
    }
    var opml = store.exportOPML();
    var blob = new Blob([opml], { type: "text/x-opml;charset=utf-8" });
    var url = URL.createObjectURL(blob);
    var link = document.createElement("a");
    link.href = url;
    link.download = "muzic-podcasts.opml";
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
    toast("Subscriptions exported.");
  }

  function normalizeTitle(value) {
    return String(value || "").toLowerCase()
      .replace(/&amp;/g, "&")
      .replace(/[^a-z0-9]+/g, " ")
      .replace(/^the /, "")
      .trim();
  }

  async function importOPML(file) {
    if (!file || state.importing) return;
    if (file.size > 512 * 1024) {
      toast("That OPML file is larger than the 512 KB limit.", "error");
      return;
    }
    var content = "";
    try {
      content = await file.text();
    } catch (error) {
      toast("That OPML file could not be read.", "error");
      return;
    }
    if (/<!DOCTYPE|<!ENTITY/i.test(content)) {
      toast("That OPML file uses XML declarations this importer does not accept.", "error");
      return;
    }
    var doc;
    try {
      doc = new DOMParser().parseFromString(content, "text/xml");
    } catch (error) {
      toast("That file is not valid OPML XML.", "error");
      return;
    }
    if (!doc || doc.querySelector("parsererror") ||
        !doc.documentElement ||
        String(doc.documentElement.nodeName).toLowerCase() !== "opml") {
      toast("That file is not a valid OPML document.", "error");
      return;
    }
    var outlines = doc.getElementsByTagName("outline");
    var titles = [];
    var seen = Object.create(null);
    for (var i = 0; i < outlines.length && titles.length < 30; i++) {
      var title = outlines[i].getAttribute("text") || outlines[i].getAttribute("title") ||
        outlines[i].getAttribute("xmlUrl");
      title = text(title, 120);
      if (!title || seen[title.toLowerCase()]) continue;
      seen[title.toLowerCase()] = true;
      titles.push(title);
    }
    if (!titles.length) {
      toast("No subscription titles were found in that OPML file.", "error");
      return;
    }
    state.importing = true;
    var existing = store.follows().map(function (show) { return normalizeTitle(show.title); });
    var added = 0;
    var skipped = 0;
    var failed = 0;
    toast("Importing up to " + Math.min(12, titles.length) + " subscriptions. Show titles are looked up on Apple Podcasts.");
    for (var j = 0; j < titles.length && j < 12; j++) {
      var wanted = normalizeTitle(titles[j]);
      if (!wanted || existing.indexOf(wanted) !== -1) {
        skipped++;
        continue;
      }
      try {
        var result = await api.searchShows(titles[j], { limit: 3 });
        var matches = result && result.podcasts ? result.podcasts : [];
        var chosen = matches.filter(function (show) {
          var candidate = normalizeTitle(show.title);
          return candidate === wanted || candidate.indexOf(wanted) !== -1 ||
            wanted.indexOf(candidate) !== -1;
        })[0];
        if (chosen) {
          if (store.follow(chosen)) added++;
          else skipped++;
          existing.push(normalizeTitle(chosen.title));
        } else {
          skipped++;
        }
      } catch (error) {
        failed++;
      }
    }
    state.importing = false;
    renderLibrary();
    renderHome();
    if (state.sheetOpen && state.tab === "discover") renderDiscover();
    toast("OPML import finished: " + added + " added, " + skipped + " skipped" +
      (failed ? ", " + failed + " could not be looked up" : "") + ".");
  }

  /* ---- episode rows ------------------------------------------------------ */

  function episodeRow(episode, options) {
    var opts = options || {};
    var progress = opts.progress || progressFor(episode);
    var current = !!(state.playerState && state.playerState.episode &&
      state.playerState.episode.id === episode.id);
    var playing = current && !!state.playerState.playing;
    var row = node("article", "pod-episode-row" +
      (current ? " is-current" : "") +
      (playing ? " is-playing" : "") +
      (progress && progress.completed ? " is-complete" : ""));
    if (progress) row.style.setProperty("--pod-row-progress", Math.round(progress.ratio * 100) + "%");

    var main = button("pod-episode-row-main");
    main.appendChild(cover(episode, "pod-episode-row-art"));
    var copy = node("span", "pod-episode-row-copy");
    if (opts.showPodcast !== false) {
      copy.appendChild(node("span", "pod-episode-row-show", text(episode.podcastTitle, 70)));
    }
    copy.appendChild(node("strong", "", episode.title));
    var meta = node("span", "pod-meta", metaLine([
      opts.dateNote,
      dateLabel(episode),
      spokenDuration(episode.duration),
      progress && progress.position > 15 ? Math.round(progress.ratio * 100) + "% played" : "",
      progress && progress.completed ? "Played" : ""
    ]));
    copy.appendChild(meta);
    if (progress && progress.ratio > 0.01) {
      copy.appendChild(progressBar(progress.ratio, "pod-row-progress"));
    }
    main.appendChild(copy);
    main.addEventListener("click", function () {
      if (current) {
        openPlayer();
        return;
      }
      var startAt = progress && !progress.completed ? progress.position : null;
      playEpisode(episode, opts.context || [episode], { startAt: startAt });
    });
    row.appendChild(main);

    var actions = node("div", "pod-episode-row-actions");
    var queued = store.isQueued(episode.id);
    var queueButton = iconButton(queued ? "check" : "plus", queued ? "Already queued" : "Add to queue", "pod-icon-btn pod-icon-btn-small");
    queueButton.setAttribute("aria-pressed", queued ? "true" : "false");
    if (queued) queueButton.classList.add("is-active");
    queueButton.addEventListener("click", function (event) {
      event.stopPropagation();
      if (!store.isQueued(episode.id)) addToQueue(episode);
      else toast("That episode is already in your queue.");
    });
    actions.appendChild(queueButton);

    var more = iconButton("more", "Episode actions", "pod-icon-btn pod-icon-btn-small pod-row-more");
    more.setAttribute("aria-haspopup", "dialog");
    more.addEventListener("click", function (event) {
      event.stopPropagation();
      openActions(episode, opts.context || [episode]);
    });
    actions.appendChild(more);

    var play = iconButton("play", current ? (playing ? "Pause episode" : "Resume episode") : "Play episode", "pod-play-btn");
    clear(play);
    play.appendChild(icon(playing ? "pause" : "play", "icon--fill"));
    play.addEventListener("click", function (event) {
      event.stopPropagation();
      if (current) {
        if (playing) player.pause();
        else player.play();
      } else {
        playEpisode(episode, opts.context || [episode], {
          startAt: progress && !progress.completed ? progress.position : null
        });
      }
    });
    actions.appendChild(play);
    row.appendChild(actions);
    return row;
  }

  /* ---- show detail ------------------------------------------------------- */

  function openShow(show, options) {
    var opts = options || {};
    if (!show || !show.id) return;
    if (state.actionOpen) closeActions({ restoreFocus: false });
    if (state.playerOpen) closePlayer({ restoreFocus: false });
    if (!state.showOpen) state.lastFocus = document.activeElement;
    var cached = podcastById(show.id);
    var merged = mergeShow(cached || {}, show);
    var episodes = Array.isArray(opts.episodes) ? opts.episodes.slice() :
      (merged.episodes && merged.episodes.length ? merged.episodes.slice() : []);
    state.show = {
      podcast: merged,
      episodes: episodes,
      loading: !opts.noFetch,
      error: null,
      filter: "all",
      query: "",
      sort: "newest",
      expanded: false,
      listEl: null,
      countEl: null,
      token: (state.show && state.show.token || 0) + 1
    };
    state.showOpen = true;
    els.show.hidden = false;
    els.show.removeAttribute("inert");
    els.show.setAttribute("aria-hidden", "false");
    void els.show.offsetWidth;
    els.show.classList.add("is-open");
    settleOpen(els.show, function () { return state.showOpen; });
    renderShow();
    updateMiniVisibility();
    syncInert();
    window.setTimeout(function () { focusElement(els.showClose); }, reduceMotion ? 0 : 240);
    if (opts.noFetch) return;
    loadShowEpisodes(merged, state.show.token);
  }

  function loadShowEpisodes(show, token) {
    api.episodes(show.id, { limit: 120 }).then(function (result) {
      if (!state.show || state.show.token !== token) return;
      if (result.podcast) {
        state.show.podcast = mergeShow(state.show.podcast, result.podcast);
        if (store.isFollowing(show.id)) store.follow(state.show.podcast);
      }
      if (result.episodes && result.episodes.length) {
        state.show.episodes = result.episodes;
      }
      state.show.loading = false;
      state.show.error = null;
      renderShow();
      if (state.playerOpen) syncPlayer();
    }).catch(function (error) {
      if (!state.show || state.show.token !== token) return;
      state.show.loading = false;
      state.show.error = error && error.message ? error.message : "Episodes could not load.";
      renderShow();
    });
  }

  function renderShow() {
    if (!els.showBody || !state.show) return;
    var show = state.show.podcast;
    var fragment = document.createDocumentFragment();
    var top = els.showBody.scrollTop;

    var detail = node("div", "pod-detail");
    var hero = node("div", "pod-detail-hero");
    var art = node("div", "pod-detail-art");
    art.appendChild(cover(show));
    if (store.isFollowing(show.id)) {
      var badge = node("span", "pod-detail-follow-badge");
      badge.appendChild(icon("check"));
      badge.appendChild(node("span", "", "Following"));
      art.appendChild(badge);
    }
    hero.appendChild(art);

    var copy = node("div", "pod-detail-copy");
    copy.appendChild(node("p", "pod-kicker", text(show.category || (show.categories && show.categories[0]) || "Podcast", 50)));
    var title = node("h2", "", show.title);
    title.id = "podcast-show-title";
    copy.appendChild(title);
    copy.appendChild(node("p", "pod-detail-author", text(show.author, 90) || "Podcast"));
    copy.appendChild(node("p", "pod-detail-meta", metaLine([
      show.episodeCount ? show.episodeCount.toLocaleString() + " episodes" : "",
      store.isFollowing(show.id) ? "On your shelf" : "",
      show.explicit ? "Explicit" : ""
    ])));

    var description = state.show.expanded ? longText(show.description, 2600) : text(show.description, 360);
    copy.appendChild(node("p", "pod-detail-desc", description || "No description provided by the publisher."));
    if (show.description && show.description.length > 380) {
      var more = button("pod-link", state.show.expanded ? "Show less" : "Read more");
      more.addEventListener("click", function () {
        state.show.expanded = !state.show.expanded;
        renderShow();
      });
      copy.appendChild(more);
    }

    var actions = node("div", "pod-detail-actions");
    var latest = latestEpisode(state.show);
    if (latest) {
      var play = button("pod-btn pod-btn-primary");
      play.appendChild(icon("play", "icon--fill"));
      play.appendChild(node("span", "", "Play latest"));
      play.addEventListener("click", function () {
        playEpisode(latest, state.show.episodes);
      });
      actions.appendChild(play);
    }
    var following = store.isFollowing(show.id);
    var follow = button("pod-btn" + (following ? " is-following" : ""));
    follow.appendChild(icon(following ? "check" : "plus"));
    follow.appendChild(node("span", "", following ? "Following" : "Follow"));
    follow.setAttribute("aria-pressed", following ? "true" : "false");
    follow.addEventListener("click", function () { toggleFollow(state.show.podcast); });
    actions.appendChild(follow);

    var shareButton = iconButton("share", "Share this show", "pod-icon-btn pod-detail-share");
    shareButton.addEventListener("click", function () { shareShow(state.show.podcast); });
    actions.appendChild(shareButton);

    var apple = externalLink(show.appleUrl, "Apple Podcasts", "pod-btn pod-btn-ghost");
    if (apple) actions.appendChild(apple);
    var feed = externalLink(show.feed, "RSS feed", "pod-btn pod-btn-ghost");
    if (feed) actions.appendChild(feed);
    copy.appendChild(actions);
    hero.appendChild(copy);
    detail.appendChild(hero);

    var episodeSection = node("section", "pod-section pod-detail-episodes");
    var head = sectionHead(
      "Episodes",
      "The feed",
      state.show.loading ? "Refreshing the latest from the publisher\u2026" :
        state.show.episodes.length + " episode" + (state.show.episodes.length === 1 ? "" : "s")
    );
    state.show.countEl = head.querySelector(".pod-section-note");
    var filters = node("div", "pod-chips pod-show-filters");
    [["all", "All"], ["unplayed", "Unplayed"]].forEach(function (pair) {
      var chip = button("pod-chip" + (state.show.filter === pair[0] ? " is-active" : ""), pair[1]);
      chip.setAttribute("aria-pressed", state.show.filter === pair[0] ? "true" : "false");
      chip.dataset.podShowFilter = pair[0];
      chip.addEventListener("click", function () {
        state.show.filter = pair[0];
        Array.prototype.forEach.call(filters.querySelectorAll("[data-pod-show-filter]"), function (buttonEl) {
          var active = buttonEl.dataset.podShowFilter === pair[0];
          buttonEl.classList.toggle("is-active", active);
          buttonEl.setAttribute("aria-pressed", active ? "true" : "false");
        });
        renderShowEpisodes();
      });
      filters.appendChild(chip);
    });
    head.appendChild(filters);
    episodeSection.appendChild(head);

    if (!state.show.loading || state.show.episodes.length) {
      var tools = node("div", "pod-show-tools");
      var searchWrap = node("label", "pod-show-search");
      searchWrap.appendChild(icon("search"));
      var episodeSearch = document.createElement("input");
      episodeSearch.type = "search";
      episodeSearch.autocomplete = "off";
      episodeSearch.spellcheck = false;
      episodeSearch.placeholder = "Search episodes in this show";
      episodeSearch.setAttribute("aria-label", "Search episodes in this show");
      episodeSearch.value = state.show.query;
      episodeSearch.addEventListener("input", function () {
        state.show.query = episodeSearch.value;
        renderShowEpisodes();
      });
      searchWrap.appendChild(episodeSearch);
      tools.appendChild(searchWrap);

      var sortLabel = node("label", "pod-show-sort");
      var sortSelect = document.createElement("select");
      sortSelect.setAttribute("aria-label", "Sort episodes");
      [["newest", "Newest first"], ["oldest", "Oldest first"],
       ["shortest", "Shortest first"], ["longest", "Longest first"]].forEach(function (pair) {
        var option = document.createElement("option");
        option.value = pair[0];
        option.textContent = pair[1];
        if (state.show.sort === pair[0]) option.selected = true;
        sortSelect.appendChild(option);
      });
      sortSelect.addEventListener("change", function () {
        state.show.sort = sortSelect.value;
        renderShowEpisodes();
      });
      sortLabel.appendChild(icon("filter"));
      sortLabel.appendChild(sortSelect);
      tools.appendChild(sortLabel);
      episodeSection.appendChild(tools);
    }

    if (state.show.loading && !state.show.episodes.length) {
      var skeleton = node("div", "pod-skeleton-list");
      for (var i = 0; i < 5; i++) skeleton.appendChild(node("span", "pod-skeleton pod-skeleton-row"));
      episodeSection.appendChild(skeleton);
    } else if (state.show.error && !state.show.episodes.length) {
      episodeSection.appendChild(errorState(state.show.error, function () {
        if (!state.show) return;
        state.show.loading = true;
        state.show.error = null;
        renderShow();
        loadShowEpisodes(state.show.podcast, state.show.token);
      }));
    } else {
      var listWrap = node("div", "pod-show-episode-list");
      state.show.listEl = listWrap;
      episodeSection.appendChild(listWrap);
      renderShowEpisodes();
      if (state.show.error) {
        var stale = node("p", "pod-inline-error");
        stale.appendChild(document.createTextNode("Showing saved episodes. "));
        var retry = button("pod-link", "Retry");
        retry.addEventListener("click", function () {
          if (!state.show) return;
          state.show.loading = true;
          state.show.error = null;
          renderShow();
          loadShowEpisodes(state.show.podcast, state.show.token);
        });
        stale.appendChild(retry);
        episodeSection.appendChild(stale);
      }
    }
    detail.appendChild(episodeSection);

    var rights = node("p", "pod-note");
    rights.textContent = "Show notes and audio belong to the publisher. The directory listing comes from Apple Podcasts.";
    detail.appendChild(rights);
    fragment.appendChild(detail);
    replaceChildren(els.showBody, [fragment]);
    els.showBody.scrollTop = top;
  }

  function visibleShowEpisodes() {
    if (!state.show) return [];
    var query = String(state.show.query || "").trim().toLowerCase();
    var list = state.show.episodes.filter(function (episode) {
      if (state.show.filter === "unplayed") {
        var progress = progressFor(episode);
        if (progress && progress.completed) return false;
      }
      if (!query) return true;
      return [episode.title, episode.description, episode.podcastTitle]
        .join(" ").toLowerCase().indexOf(query) !== -1;
    });
    var sort = state.show.sort || "newest";
    list.sort(function (a, b) {
      if (sort === "oldest") return parseDate(a) - parseDate(b);
      if (sort === "shortest") {
        if (!a.duration) return 1;
        if (!b.duration) return -1;
        return a.duration - b.duration;
      }
      if (sort === "longest") return (b.duration || 0) - (a.duration || 0);
      return parseDate(b) - parseDate(a);
    });
    return list;
  }

  function renderShowEpisodes() {
    if (!state.show || !state.show.listEl) return;
    var total = state.show.episodes.length;
    var visible = visibleShowEpisodes();
    if (state.show.countEl && !state.show.loading) {
      state.show.countEl.textContent = visible.length === total
        ? total + " episode" + (total === 1 ? "" : "s")
        : visible.length + " of " + total + " episodes";
    }
    clear(state.show.listEl);
    if (!visible.length) {
      var hasQuery = !!String(state.show.query || "").trim();
      state.show.listEl.appendChild(emptyState(
        hasQuery ? "No episodes match that search" :
          state.show.filter === "unplayed" ? "Every episode is played" : "No episodes published",
        hasQuery ? "Try a word from the title, guest or description." :
          state.show.filter === "unplayed"
            ? "Switch back to All to see the whole feed."
            : "The publisher has not listed an episode with playable audio yet.",
        hasQuery || state.show.filter === "unplayed"
          ? [{
              label: "Clear filters",
              primary: true,
              onClick: function () {
                state.show.query = "";
                state.show.filter = "all";
                renderShow();
              }
            }]
          : []
      ));
      return;
    }
    var list = node("div", "pod-list");
    visible.forEach(function (episode) {
      list.appendChild(episodeRow(episode, {
        context: visible,
        showPodcast: false
      }));
    });
    state.show.listEl.appendChild(list);
  }

  function closeShow(options) {
    var opts = options || {};
    if (!state.showOpen) return;
    state.showOpen = false;
    els.show.classList.remove("is-open", "is-settled");
    els.show.setAttribute("aria-hidden", "true");
    window.setTimeout(function () {
      if (!state.showOpen) {
        els.show.hidden = true;
        els.show.setAttribute("inert", "");
      }
    }, reduceMotion ? 0 : 240);
    state.show = null;
    updateMiniVisibility();
    syncInert();
    renderHome();
    if (opts.restoreFocus !== false && state.lastFocus && document.contains(state.lastFocus)) {
      focusElement(state.lastFocus);
    }
    state.lastFocus = null;
  }

  /* ---- player ------------------------------------------------------------ */

  function openPlayer() {
    if (state.actionOpen) closeActions({ restoreFocus: false });
    state.playerState = player.state();
    if (!state.playerState || !state.playerState.episode) return;
    if (!state.playerOpen) state.overlayFocus = document.activeElement;
    state.playerOpen = true;
    els.player.hidden = false;
    els.player.removeAttribute("inert");
    els.player.setAttribute("aria-hidden", "false");
    void els.player.offsetWidth;
    els.player.classList.add("is-open");
    settleOpen(els.player, function () { return state.playerOpen; });
    syncPlayer();
    updateMiniVisibility();
    syncInert();
    window.setTimeout(function () { focusElement(els.playerClose); }, reduceMotion ? 0 : 220);
  }

  function closePlayer(options) {
    var opts = options || {};
    if (!state.playerOpen) return;
    state.playerOpen = false;
    closeMenu();
    closePlayerQueue();
    els.player.classList.remove("is-open", "is-settled");
    els.player.setAttribute("aria-hidden", "true");
    window.setTimeout(function () {
      if (!state.playerOpen) {
        els.player.hidden = true;
        els.player.setAttribute("inert", "");
      }
    }, reduceMotion ? 0 : 240);
    updateMiniVisibility();
    syncInert();
    if (opts.restoreFocus !== false && state.overlayFocus && document.contains(state.overlayFocus)) {
      focusElement(state.overlayFocus);
    }
    state.overlayFocus = null;
  }

  function syncSkipLabels() {
    var settings = store.settings();
    var pairs = [
      [els.playerBack, settings.skipBack, "Back"],
      [els.miniBack, settings.skipBack, "Back"],
      [els.playerForward, settings.skipForward, "Forward"],
      [els.miniForward, settings.skipForward, "Forward"]
    ];
    pairs.forEach(function (pair) {
      var element = pair[0];
      var seconds = pair[1];
      if (!element) return;
      var label = pair[2] + " " + seconds + " seconds";
      element.setAttribute("aria-label", label);
      element.title = label;
      var badge = element.querySelector("b");
      if (badge) badge.textContent = String(seconds);
    });
  }

  function syncPlayer() {
    syncSkipLabels();
    var snapshot = player.state();
    state.playerState = snapshot;
    var episode = snapshot.episode;
    if (els.playerDescription) {
      els.playerDescription.textContent = episode
        ? (longText(episode.description, 6000) || "The publisher did not provide notes for this episode.")
        : "";
    }

    if (els.playerToggle) {
      els.playerToggle.classList.toggle("is-playing", !!snapshot.playing);
      els.playerToggle.setAttribute("aria-label", snapshot.playing ? "Pause episode" : "Play episode");
    }
    if (els.miniToggle) {
      els.miniToggle.classList.toggle("is-playing", !!snapshot.playing);
      els.miniToggle.setAttribute("aria-label", snapshot.playing ? "Pause episode" : "Play episode");
    }
    if (!episode) {
      if (els.playerTitle) els.playerTitle.textContent = "Choose an episode";
      if (els.playerShow) els.playerShow.textContent = "MUZIC Podcasts";
      if (els.playerMeta) els.playerMeta.textContent = "";
      if (els.playerDescription) els.playerDescription.textContent = "";
      if (els.playerNextSection) {
        clear(els.playerNextSection);
        els.playerNextSection.hidden = true;
      }
      if (els.playerArt) els.playerArt.hidden = true;
      if (els.playerArtFallback) els.playerArtFallback.hidden = false;
      updateMiniVisibility();
      return;
    }

    var duration = snapshot.duration > 0 ? snapshot.duration : (episode.duration || 0);
    if (els.playerTitle) els.playerTitle.textContent = episode.title;
    if (els.playerShow) els.playerShow.textContent = episode.podcastTitle || "Podcast";
    if (els.playerMeta) {
      els.playerMeta.textContent = metaLine([
        dateLabel(episode),
        spokenDuration(duration),
        episode.podcastAuthor || ""
      ]);
    }

    syncArtwork(els.playerArt, els.playerArtFallback, episode);
    if (els.playerBg) {
      var bgUrl = episode.art || episode.artSmall;
      els.playerBg.style.backgroundImage = https(bgUrl)
        ? 'url("' + bgUrl.replace(/"/g, "%22") + '")'
        : "";
      els.playerBg.classList.toggle("is-empty", !https(bgUrl));
    }

    if (els.playerCurrent && !state.seeking) els.playerCurrent.textContent = clock(snapshot.position);
    if (els.playerDuration) els.playerDuration.textContent = clock(duration);
    if (els.playerProgress && !state.seeking) {
      var ratio = duration > 0 ? snapshot.position / duration : 0;
      els.playerProgress.value = String(Math.round(Math.min(1, Math.max(0, ratio)) * 1000));
      els.playerProgress.setAttribute("aria-valuetext",
        clock(snapshot.position) + " of " + clock(duration));
    }
    if (els.playerRateLabel) els.playerRateLabel.textContent = rateLabel(snapshot.rate);
    if (els.playerLike) {
      var liked = store.isLiked(episode.id);
      els.playerLike.classList.toggle("is-active", liked);
      els.playerLike.setAttribute("aria-pressed", liked ? "true" : "false");
      var likeLabel = els.playerLike.querySelector("span");
      if (likeLabel) likeLabel.textContent = liked ? "Liked" : "Like";
    }

    var sleep = snapshot.sleepRemaining || 0;
    if (els.playerSleepLabel) {
      if (snapshot.sleepAtEnd) els.playerSleepLabel.textContent = "End";
      else if (sleep > 0) els.playerSleepLabel.textContent = Math.max(1, Math.ceil(sleep / 60000)) + "m";
      else els.playerSleepLabel.textContent = "Sleep";
    }
    if (els.playerSleep) els.playerSleep.classList.toggle("is-active", sleep > 0 || !!snapshot.sleepAtEnd);
    if (els.playerMute) {
      var muted = !!snapshot.muted || snapshot.volume <= 0;
      els.playerMute.classList.toggle("is-active", muted);
      els.playerMute.setAttribute("aria-pressed", muted ? "true" : "false");
      els.playerMute.setAttribute("aria-label", muted ? "Unmute podcast" : "Mute podcast");
      els.playerMute.title = muted ? "Unmute" : "Mute";
      var muteIcon = els.playerMute.querySelector("use");
      if (muteIcon) muteIcon.setAttribute("href", muted ? "#i-volume-muted" : "#i-volume");
    }
    if (els.playerVolumeRange) {
      if (document.activeElement !== els.playerVolumeRange) {
        els.playerVolumeRange.value = String(Math.round((snapshot.volume || 0) * 100));
      }
      els.playerVolumeRange.setAttribute("aria-valuetext",
        (snapshot.muted ? "Muted, " : "") + Math.round((snapshot.volume || 0) * 100) + " percent");
    }
    if (els.playerVolumeValue) {
      els.playerVolumeValue.textContent = snapshot.muted
        ? "Muted" : Math.round((snapshot.volume || 0) * 100) + "%";
    }

    renderPlayerNext(snapshot);
    if (els.playerQueuePanel && els.playerQueuePanel.classList.contains("is-open")) {
      renderPlayerQueue();
    }
    renderMini(snapshot, episode, duration);
    if (snapshot.error) {
      if (els.playerMeta) els.playerMeta.textContent = snapshot.error;
      if (snapshot.error !== lastPlayerError) {
        lastPlayerError = snapshot.error;
        toast(snapshot.error, "error");
      }
    } else {
      lastPlayerError = "";
    }
  }

  function syncArtwork(image, fallback, item) {
    var art = item.art || item.artSmall;
    var failed = !!(image && image.dataset.failed === "1" && image.dataset.failedSrc === art);
    if (image) {
      image.referrerPolicy = "no-referrer";
      if (https(art) && !failed) {
        if (image.getAttribute("src") !== art) {
          image.dataset.failed = "";
          image.dataset.failedSrc = "";
          image.src = art;
        }
        image.hidden = false;
        image.onerror = function () {
          image.dataset.failed = "1";
          image.dataset.failedSrc = art;
          image.hidden = true;
          if (fallback) fallback.hidden = false;
        };
      } else {
        image.hidden = true;
        if (image.getAttribute("src") && !https(art)) image.removeAttribute("src");
      }
    }
    if (fallback) {
      fallback.hidden = https(art) && !failed;
      var pair = COVER_COLORS[hashText(String(item.id || item.title)) % COVER_COLORS.length];
      fallback.style.background = pair[0];
      fallback.style.color = pair[1];
      var span = fallback.querySelector("span");
      if (!span) {
        fallback.textContent = "";
        span = node("span", "", initialOf(item.title || item.podcastTitle));
        fallback.appendChild(span);
      } else {
        span.textContent = initialOf(item.title || item.podcastTitle);
      }
    }
  }

  function renderMini(snapshot, episode, duration) {
    if (!els.mini || !els.miniTitle) return;
    els.miniTitle.textContent = episode.title;
    els.miniShow.textContent = episode.podcastTitle || "Podcast";
    if (els.miniOpen) {
      els.miniOpen.setAttribute("aria-label",
        (episode.title || "Episode") + " — " + (episode.podcastTitle || "Podcast") +
        ". Open the podcast player.");
    }
    syncArtwork(els.miniArt, els.miniInitial, episode);
    var ratio = duration > 0 ? snapshot.position / duration : 0;
    if (els.miniProgress) els.miniProgress.style.width = Math.round(Math.min(1, Math.max(0, ratio)) * 100) + "%";
    updateMiniVisibility(snapshot);
  }

  function updateMiniVisibility(snapshot) {
    var current = snapshot || state.playerState || player.state();
    var hasEpisode = !!(current && current.episode);
    /* Keep the mini player available inside the full-screen folder pages too;
       it docks above the content instead of disappearing behind the drawer. */
    var show = hasEpisode && !state.playerOpen && !state.showOpen && !state.actionOpen;
    if (els.mini) els.mini.hidden = !show;
    els.app.classList.toggle("has-mini", show);
    syncInert();
  }

  function renderPlayerNext(snapshot) {
    if (!els.playerNextSection) return;
    clear(els.playerNextSection);
    var queue = snapshot.queue || [];
    var index = -1;
    for (var i = 0; i < queue.length; i++) {
      if (snapshot.episode && queue[i].id === snapshot.episode.id) {
        index = i;
        break;
      }
    }
    var next = index >= 0 ? queue.slice(index + 1, index + 4) : queue.slice(0, 3);
    if (!next.length) {
      els.playerNextSection.hidden = true;
      return;
    }
    els.playerNextSection.hidden = false;
    var head = node("div", "pod-player-next-head");
    head.appendChild(node("p", "pod-kicker", "Playing next"));
    var queueButton = button("pod-link", "Open queue");
    queueButton.addEventListener("click", openPlayerQueue);
    head.appendChild(queueButton);
    els.playerNextSection.appendChild(head);
    var list = node("div", "pod-player-next-list");
    next.forEach(function (episode) {
      var row = button("pod-player-next-row");
      row.appendChild(cover(episode, "pod-player-next-art"));
      var copy = node("span", "pod-player-next-copy");
      copy.appendChild(node("strong", "", episode.title));
      copy.appendChild(node("span", "pod-meta", metaLine([episode.podcastTitle, spokenDuration(episode.duration)])));
      row.appendChild(copy);
      row.addEventListener("click", function () {
        playEpisode(episode, snapshot.queue);
      });
      list.appendChild(row);
    });
    els.playerNextSection.appendChild(list);
  }

  function openPlayerQueue() {
    if (!els.playerQueuePanel) return;
    els.playerQueuePanel.hidden = false;
    els.playerQueuePanel.classList.add("is-open");
    if (els.playerQueueButton) els.playerQueueButton.setAttribute("aria-expanded", "true");
    renderPlayerQueue();
  }

  function closePlayerQueue() {
    if (!els.playerQueuePanel) return;
    els.playerQueuePanel.classList.remove("is-open");
    els.playerQueuePanel.hidden = true;
    if (els.playerQueueButton) els.playerQueueButton.setAttribute("aria-expanded", "false");
  }

  function renderPlayerQueue() {
    if (!els.playerQueueList) return;
    var snapshot = state.playerState || player.state();
    var queue = snapshot.queue || [];
    clear(els.playerQueueList);
    if (!queue.length) {
      els.playerQueueList.appendChild(emptyState("The queue is empty", "Play a show or add episodes to your queue.", []));
      return;
    }
    queue.forEach(function (episode, index) {
      var row = episodeRow(episode, {
        context: queue,
        showPodcast: true,
        progress: progressFor(episode)
      });
      var rank = node("span", "pod-player-queue-rank", String(index + 1).padStart(2, "0"));
      row.insertBefore(rank, row.firstChild);
      els.playerQueueList.appendChild(row);
    });
  }

  function toggleMenu(name) {
    if (!els.playerMenu) return;
    if (state.menu === name) {
      closeMenu();
      return;
    }
    state.menu = name;
    clear(els.playerMenu);
    els.playerMenu.hidden = false;
    els.playerMenu.classList.add("is-open");
    if (els.playerRate) els.playerRate.setAttribute("aria-expanded", name === "rate" ? "true" : "false");
    if (els.playerSleep) els.playerSleep.setAttribute("aria-expanded", name === "sleep" ? "true" : "false");

    var head = node("p", "pod-menu-head", name === "rate" ? "Playback speed" : "Sleep timer");
    els.playerMenu.appendChild(head);

    if (name === "rate") {
      var snapshot = player.state();
      SPEEDS.forEach(function (speed) {
        var item = button("pod-menu-item" + (Math.abs(snapshot.rate - speed) < 0.01 ? " is-active" : ""));
        item.setAttribute("role", "menuitemradio");
        item.setAttribute("aria-checked", Math.abs(snapshot.rate - speed) < 0.01 ? "true" : "false");
        item.appendChild(node("span", "", rateLabel(speed)));
        if (Math.abs(snapshot.rate - speed) < 0.01) item.appendChild(icon("check"));
        item.addEventListener("click", function () {
          player.setRate(speed);
          store.updateSettings({ rate: speed });
          closeMenu();
          syncPlayer();
          toast("Playback speed " + rateLabel(speed) + ".");
        });
        els.playerMenu.appendChild(item);
      });
    } else {
      var current = player.state();
      SLEEP_OPTIONS.forEach(function (option) {
        var active = option.value === 0
          ? !(current.sleepRemaining > 0 || current.sleepAtEnd)
          : option.value === -1
            ? !!current.sleepAtEnd
            : Math.abs((current.sleepRemaining || 0) / 60000 - option.value) < 1;
        var item = button("pod-menu-item" + (active ? " is-active" : ""));
        item.setAttribute("role", "menuitemradio");
        item.setAttribute("aria-checked", active ? "true" : "false");
        item.appendChild(node("span", "", option.label));
        if (active) item.appendChild(icon("check"));
        item.addEventListener("click", function () {
          player.sleepTimer(option.value);
          closeMenu();
          syncPlayer();
          if (option.value === 0) toast("Sleep timer off.");
          else if (option.value === -1) toast("Playback stops at the end of this episode.");
          else toast("Sleep timer set for " + option.value + " minutes.");
        });
        els.playerMenu.appendChild(item);
      });
    }
  }

  function closeMenu() {
    if (!els.playerMenu) return;
    state.menu = "";
    els.playerMenu.classList.remove("is-open");
    els.playerMenu.hidden = true;
    if (els.playerRate) els.playerRate.setAttribute("aria-expanded", "false");
    if (els.playerSleep) els.playerSleep.setAttribute("aria-expanded", "false");
  }

  function syncTime(snapshot) {
    var duration = snapshot.duration > 0 ? snapshot.duration : (snapshot.episode && snapshot.episode.duration || 0);
    if (els.playerCurrent && !state.seeking) els.playerCurrent.textContent = clock(snapshot.position);
    if (els.playerDuration) els.playerDuration.textContent = clock(duration);
    if (els.playerProgress && !state.seeking) {
      var ratio = duration > 0 ? snapshot.position / duration : 0;
      els.playerProgress.value = String(Math.round(Math.min(1, Math.max(0, ratio)) * 1000));
      els.playerProgress.setAttribute("aria-valuetext", clock(snapshot.position) + " of " + clock(duration));
    }
    if (els.miniProgress) {
      var miniRatio = duration > 0 ? snapshot.position / duration : 0;
      els.miniProgress.style.width = Math.round(Math.min(1, Math.max(0, miniRatio)) * 100) + "%";
    }
  }

  function currentEpisode() {
    return state.playerState && state.playerState.episode || player.episode || null;
  }

  function openCurrentShow() {
    var episode = currentEpisode();
    if (!episode) return;
    var known = podcastById(episode.podcastId);
    if (state.playerOpen) closePlayer({ restoreFocus: false });
    openShow(known || {
      id: episode.podcastId,
      title: episode.podcastTitle || "Podcast",
      author: episode.podcastAuthor || "",
      description: "",
      art: episode.art,
      artSmall: episode.artSmall,
      categories: [],
      category: "",
      appleUrl: episode.appleUrl || "",
      episodes: state.playerState && state.playerState.queue || [episode]
    });
  }

  /* ---- deep links -------------------------------------------------------- */

  function handleDeepLink() {
    var hash = window.location.hash || "";
    var qIndex = hash.indexOf("?");
    if (qIndex === -1) return;
    if (hash === state.lastDeepLink) return;
    var params;
    try { params = new URLSearchParams(hash.slice(qIndex + 1)); }
    catch (error) { return; }
    var showId = params.get("show");
    var episodeId = params.get("episode");
    if (!showId && !episodeId) return;
    state.lastDeepLink = hash;

    if (episodeId) {
      var existing = episodeById(episodeId);
      if (existing) {
        var existingShow = podcastById(existing.podcastId);
        var existingEpisodes = existingShow && existingShow.episodes && existingShow.episodes.length
          ? existingShow.episodes.slice() : [existing];
        openShow(existingShow || showStub(existing), {
          episodes: existingEpisodes,
          noFetch: false
        });
        queueDeepEpisode(episodeId, existingEpisodes, existingShow);
        return;
      }
      var targetShowId = showId;
      if (!targetShowId && existing && existing.podcastId) targetShowId = existing.podcastId;
      if (!targetShowId) {
        toast("That episode link is missing its show.", "error");
        return;
      }
      var token = ++state.deepToken;
      api.episodes(targetShowId, { limit: 80 }).then(function (result) {
        if (token !== state.deepToken || !result.podcast) {
          if (token === state.deepToken) toast("That episode could not be opened.", "error");
          return;
        }
        openShow(result.podcast, { episodes: result.episodes, noFetch: true });
        queueDeepEpisode(episodeId, result.episodes, result.podcast);
      }).catch(function () {
        if (token === state.deepToken) toast("That episode could not be opened.", "error");
      });
      return;
    }

    if (showId) {
      var known = podcastById(showId);
      if (known) {
        openShow(known);
        return;
      }
      var showToken = ++state.deepToken;
      api.episodes(showId, { limit: 80 }).then(function (result) {
        if (showToken !== state.deepToken || !result.podcast) return;
        openShow(result.podcast, { episodes: result.episodes, noFetch: true });
      }).catch(function () {
        if (showToken === state.deepToken) toast("That show could not be opened.", "error");
      });
    }
  }

  function showStub(episode) {
    return {
      id: episode.podcastId,
      title: episode.podcastTitle || "Podcast",
      author: episode.podcastAuthor || "",
      art: episode.art,
      artSmall: episode.artSmall,
      description: "",
      categories: [],
      appleUrl: episode.appleUrl || ""
    };
  }

  function queueDeepEpisode(episodeId, episodes, show) {
    var episode = null;
    (episodes || []).forEach(function (item) {
      if (String(item.id) === String(episodeId)) episode = item;
    });
    if (!episode) {
      toast("That episode is not in the show's current feed.", "error");
      return;
    }
    var progress = progressFor(episode);
    player.playEpisode(episode, {
      queue: episodes && episodes.length ? episodes : [episode],
      autoplay: false,
      startAt: progress && !progress.completed ? progress.position : 0
    });
    store.setQueue(episodes && episodes.length ? episodes : [episode]);
    state.playerState = player.state();
    syncPlayer();
    openPlayer();
    toast("Loaded from the shared link. Press play to listen.");
  }

  /* ---- boot and bindings ------------------------------------------------- */

  function bind() {
    els.tabs.addEventListener("click", function (event) {
      var tab = event.target.closest("[data-pod-tab]");
      if (!tab) return;
      selectTab(tab.dataset.podTab);
    });

    var sheetTabs = els.sheet.querySelector(".pod-sheet-tabs");
    if (sheetTabs) {
      sheetTabs.addEventListener("click", function (event) {
        var tab = event.target.closest("[data-pod-tab]");
        if (!tab) return;
        selectTab(tab.dataset.podTab);
      });
      sheetTabs.addEventListener("keydown", function (event) {
        if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
        event.preventDefault();
        var tabs = Array.prototype.slice.call(sheetTabs.querySelectorAll("[data-pod-tab]"));
        var index = tabs.indexOf(document.activeElement);
        if (index === -1) index = 0;
        index = (index + (event.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
        selectTab(tabs[index].dataset.podTab);
        focusElement(tabs[index]);
      });
    }

    if (els.sheetClose) els.sheetClose.addEventListener("click", function () { closeSheet(); });
    if (els.sheetSearch) {
      els.sheetSearch.addEventListener("click", function () {
        if (state.tab !== "discover") openSheet("discover", { focusSearch: true });
        else if (els.searchInput) focusElement(els.searchInput);
      });
    }
    if (els.topSearch) {
      els.topSearch.addEventListener("click", function () {
        openSheet("discover", { focusSearch: true });
      });
    }

    if (els.searchForm) {
      els.searchForm.addEventListener("submit", function (event) {
        event.preventDefault();
        runSearch(els.searchInput ? els.searchInput.value : "", { force: true });
      });
    }
    if (els.searchInput) {
      els.searchInput.addEventListener("input", function () {
        updateSearchClear();
        if (state.searchTimer) window.clearTimeout(state.searchTimer);
        var value = els.searchInput.value;
        if (!value.trim()) {
          runSearch("");
          return;
        }
        state.searchTimer = window.setTimeout(function () {
          state.searchTimer = 0;
          runSearch(value);
        }, 380);
      });
      els.searchInput.addEventListener("keydown", function (event) {
        if (event.key === "Escape") {
          event.stopPropagation();
          if (els.searchInput.value) {
            els.searchInput.value = "";
            updateSearchClear();
            runSearch("");
          } else {
            closeSheet();
          }
        }
      });
    }
    if (els.searchClear) {
      els.searchClear.addEventListener("click", function () {
        if (els.searchInput) {
          els.searchInput.value = "";
          focusElement(els.searchInput);
        }
        updateSearchClear();
        runSearch("");
      });
    }
    if (els.resultTabs) {
      els.resultTabs.addEventListener("click", function (event) {
        var tab = event.target.closest("[data-pod-result]");
        if (!tab) return;
        state.searchType = tab.dataset.podResult === "episodes" ? "episodes" : "shows";
        renderSearch();
      });
    }

    Array.prototype.forEach.call(els.scopeButtons || [], function (scopeButton) {
      scopeButton.addEventListener("click", function () {
        setSearchScope(scopeButton.dataset.podScope);
        if (els.searchInput && state.searchTerm) focusElement(els.searchInput);
      });
    });

    if (els.libraryPivots) {
      els.libraryPivots.addEventListener("click", function (event) {
        var tab = event.target.closest("[data-pod-library]");
        if (!tab) return;
        setLibraryTab(tab.dataset.podLibrary);
      });
      els.libraryPivots.addEventListener("keydown", function (event) {
        if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
        event.preventDefault();
        var tabs = Array.prototype.slice.call(els.libraryPivots.querySelectorAll("[data-pod-library]"));
        var index = tabs.indexOf(document.activeElement);
        if (index === -1) index = 0;
        index = (index + (event.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
        setLibraryTab(tabs[index].dataset.podLibrary);
        focusElement(tabs[index]);
      });
    }

    /* Mini player */
    if (els.miniOpen) els.miniOpen.addEventListener("click", openPlayer);
    if (els.miniToggle) els.miniToggle.addEventListener("click", function () { player.toggle(); });
    if (els.miniBack) els.miniBack.addEventListener("click", function () {
      player.skip(-(store.settings().skipBack || 15));
    });

    if (els.miniForward) els.miniForward.addEventListener("click", function () {
      player.skip(store.settings().skipForward || 30);
    });
    if (els.miniClose) {
      els.miniClose.addEventListener("click", function () {
        player.stop();
        state.playerState = null;
        updateMiniVisibility();
        if (state.playerOpen) closePlayer({ restoreFocus: false });
        toast("Stopped podcast playback.");
      });
    }

    /* Episode actions sheet */
    if (els.actionsClose) els.actionsClose.addEventListener("click", function () { closeActions(); });
    if (els.actionsBackdrop) els.actionsBackdrop.addEventListener("click", function () { closeActions(); });
    if (els.opmlInput) {
      els.opmlInput.addEventListener("change", function () {
        var file = els.opmlInput.files && els.opmlInput.files[0];
        els.opmlInput.value = "";
        if (file) importOPML(file);
      });
    }

    /* Show overlay */
    if (els.showBack) els.showBack.addEventListener("click", function () { closeShow(); });
    if (els.showClose) els.showClose.addEventListener("click", function () { closeShow(); });

    /* Player overlay */
    if (els.playerClose) els.playerClose.addEventListener("click", function () { closePlayer(); });
    if (els.playerToggle) els.playerToggle.addEventListener("click", function () {
      player.toggle();
    });
    if (els.playerBack) els.playerBack.addEventListener("click", function () {
      player.skip(-(store.settings().skipBack || 15));
    });
    if (els.playerForward) els.playerForward.addEventListener("click", function () {
      player.skip(store.settings().skipForward || 30);
    });
    if (els.playerPrevious) els.playerPrevious.addEventListener("click", function () { player.previous(); });
    if (els.playerNext) els.playerNext.addEventListener("click", function () { player.next(); });
    if (els.playerLike) {
      els.playerLike.addEventListener("click", function () {
        var episode = currentEpisode();
        if (episode) toggleLike(episode);
      });
    }
    if (els.playerRate) els.playerRate.addEventListener("click", function () { toggleMenu("rate"); });
    if (els.playerSleep) els.playerSleep.addEventListener("click", function () { toggleMenu("sleep"); });
    if (els.playerShare) {
      els.playerShare.addEventListener("click", function () {
        var episode = currentEpisode();
        if (episode) shareEpisode(episode);
      });
    }
    if (els.playerMute) {
      els.playerMute.addEventListener("click", function () {
        var snapshot = player.state();
        player.setMuted(!snapshot.muted);
        syncPlayer();
      });
    }
    if (els.playerVolumeRange) {
      els.playerVolumeRange.addEventListener("input", function () {
        var value = Number(els.playerVolumeRange.value);
        if (!isFinite(value)) return;
        player.setVolume(Math.max(0, Math.min(1, value / 100)));
        if (els.playerVolumeValue) els.playerVolumeValue.textContent = Math.round(value) + "%";
        syncPlayer();
      });
    }
    if (els.playerOpenShow) els.playerOpenShow.addEventListener("click", openCurrentShow);
    if (els.playerQueueButton) els.playerQueueButton.addEventListener("click", function () {
      if (els.playerQueuePanel && els.playerQueuePanel.classList.contains("is-open")) closePlayerQueue();
      else openPlayerQueue();
    });
    if (els.playerQueueClose) els.playerQueueClose.addEventListener("click", closePlayerQueue);

    if (els.playerProgress) {
      els.playerProgress.addEventListener("pointerdown", function () {
        state.seeking = true;
        els.playerProgress.classList.add("is-seeking");
      });
      els.playerProgress.addEventListener("input", function () {
        var duration = state.playerState && state.playerState.duration ||
          (state.playerState && state.playerState.episode && state.playerState.episode.duration) || 0;
        if (duration > 0 && els.playerCurrent) {
          els.playerCurrent.textContent = clock((Number(els.playerProgress.value) / 1000) * duration);
        }
      });
      els.playerProgress.addEventListener("change", function () {
        var duration = state.playerState && state.playerState.duration ||
          (state.playerState && state.playerState.episode && state.playerState.episode.duration) || 0;
        if (duration > 0) player.seek((Number(els.playerProgress.value) / 1000) * duration);
        state.seeking = false;
        els.playerProgress.classList.remove("is-seeking");
        syncPlayer();
      });
      els.playerProgress.addEventListener("pointerup", function () {
        state.seeking = false;
        els.playerProgress.classList.remove("is-seeking");
      });
    }

    /* Closing menus and sheets by clicking the dimmed stage */
    if (els.stage) {
      els.stage.addEventListener("click", function (event) {
        if (!state.sheetOpen) return;
        if (event.target === els.stage || event.target === els.home) {
          closeSheet();
        }
      });
    }

    /* Swipe the sheet down */
    if (els.sheetGrab) {
      els.sheetGrab.addEventListener("pointerdown", function (event) {
        if (!state.sheetOpen || reduceMotion) return;
        state.drag = { startY: event.clientY, lastY: event.clientY, startTime: Date.now(), id: event.pointerId };
        els.sheet.classList.add("is-dragging");
        els.sheet.style.transform = "translateY(0px)";
        try { els.sheetGrab.setPointerCapture(event.pointerId); } catch (error) {}
      });
      els.sheetGrab.addEventListener("pointermove", function (event) {
        if (!state.drag || event.pointerId !== state.drag.id) return;
        state.drag.lastY = event.clientY;
        var delta = Math.max(0, event.clientY - state.drag.startY);
        els.sheet.style.transform = "translateY(" + delta + "px)";
      });
      var endDrag = function (event) {
        if (!state.drag || event.pointerId !== state.drag.id) return;
        var delta = Math.max(0, state.drag.lastY - state.drag.startY);
        var elapsed = Math.max(1, Date.now() - state.drag.startTime);
        var velocity = delta / elapsed;
        state.drag = null;
        els.sheet.classList.remove("is-dragging");
        els.sheet.style.transform = "";
        try { els.sheetGrab.releasePointerCapture ? els.sheetGrab.releasePointerCapture(event.pointerId) : null; } catch (error) {}
        if (delta > 90 || velocity > 0.55) closeSheet();
      };
      els.sheetGrab.addEventListener("pointerup", endDrag);
      els.sheetGrab.addEventListener("pointercancel", endDrag);
    }

    document.addEventListener("keydown", onKeydown);
    window.addEventListener("hashchange", function () {
      if (state.visible) window.setTimeout(handleDeepLink, 0);
    });
    document.addEventListener("click", function (event) {
      if (!state.menu) return;
      var insideMenu = els.playerMenu && els.playerMenu.contains(event.target);
      var onRate = els.playerRate && els.playerRate.contains(event.target);
      var onSleep = els.playerSleep && els.playerSleep.contains(event.target);
      if (!insideMenu && !onRate && !onSleep) closeMenu();
    });

    /* Player events */
    ["change", "ended", "rate", "volume", "sleep"].forEach(function (name) {
      player.on(name, function (event) {
        syncPlayer();
        if (name === "sleep" && event && event.reason === "timer") {
          toast("Sleep timer ended. Playback paused.");
        }
        if (name === "sleep" && event && event.reason === "episode") {
          toast("End of episode. Playback paused.");
        }
        if (name === "ended") {
          renderHome();
          if (state.showOpen) renderShow();
          if (state.sheetOpen && state.tab === "library") renderLibrary();
        }
      });
    });
    player.on("time", syncTime);

    window.addEventListener("muzic:localplay", function () {
      if (player.playing) player.pause();
    });
    window.addEventListener("muzic:radiochange", function (event) {
      if (event && event.detail && event.detail.playing && player.playing) player.pause();
    });

    window.addEventListener("pagehide", function () {
      try { player.pause(); } catch (error) {}
    });
  }

  function onKeydown(event) {
    if (event.key === "Escape") {
      if (state.actionOpen) {
        closeActions();
        event.preventDefault();
        return;
      }
      if (state.menu) {
        closeMenu();
        event.preventDefault();
        return;
      }
      if (els.playerQueuePanel && els.playerQueuePanel.classList.contains("is-open")) {
        closePlayerQueue();
        event.preventDefault();
        return;
      }
      if (state.playerOpen) {
        closePlayer();
        event.preventDefault();
        return;
      }
      if (state.showOpen) {
        closeShow();
        event.preventDefault();
        return;
      }
      if (state.sheetOpen) {
        closeSheet();
        event.preventDefault();
        return;
      }
      return;
    }

    if (event.key === "Tab") {
      /* The sheet is a region, not a modal: the folder tabs stay in the tab
         order so a keyboard visitor can switch folders. Only the two true
         overlays trap focus. */
      var container = null;
      if (state.actionOpen) container = els.actions;
      else if (state.playerOpen) container = els.player;
      else if (state.showOpen) container = els.show;
      if (container && trapFocus(event, container)) return;
    }

    var target = event.target;
    var tag = target && target.tagName ? target.tagName.toLowerCase() : "";
    var typing = tag === "input" || tag === "select" || tag === "textarea" ||
      (target && target.isContentEditable);
    var interactive = typing || tag === "button" || tag === "a" || tag === "summary";

    if (state.playerOpen && !typing) {
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        player.skip(-(store.settings().skipBack || 15));
        return;
      }
      if (event.key === "ArrowRight") {
        event.preventDefault();
        player.skip(store.settings().skipForward || 30);
        return;
      }
      if (event.code === "Space") {
        event.preventDefault();
        player.toggle();
        return;
      }
      if (event.key === "m" || event.key === "M") {
        event.preventDefault();
        player.setMuted(!player.state().muted);
        syncPlayer();
        return;
      }
      if (event.key === "ArrowUp" || event.key === "ArrowDown") {
        event.preventDefault();
        var step = event.key === "ArrowUp" ? 0.05 : -0.05;
        player.setVolume(Math.max(0, Math.min(1, player.state().volume + step)));
        syncPlayer();
        return;
      }
    }

    if (!interactive && event.code === "Space" && !state.playerOpen &&
        state.playerState && state.playerState.episode) {
      if (state.sheetOpen || state.showOpen) return;
      event.preventDefault();
      player.toggle();
    }
  }

  function trapFocus(event, container) {
    var focusable = container.querySelectorAll(
      'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), ' +
      'textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])'
    );
    var list = Array.prototype.filter.call(focusable, function (element) {
      return element.getClientRects().length > 0 &&
        element.getAttribute("aria-hidden") !== "true";
    });
    if (!list.length) return false;
    var first = list[0];
    var last = list[list.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      focusElement(last);
      return true;
    }
    if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      focusElement(first);
      return true;
    }
    return false;
  }

  function onRoute(event) {
    var view = event && event.detail ? event.detail.view : "";
    var nowVisible = view === "podcast";
    if (nowVisible) {
      state.visible = true;
      if (!state.started) init();
      renderAll();
      if (event.detail && /#\/podcast\/discover/.test(window.location.hash)) {
        openSheet("discover");
      } else if (event.detail && /#\/podcast\/library/.test(window.location.hash)) {
        openSheet("library");
      }
      handleDeepLink();
    } else {
      if (!state.visible) return;
      state.visible = false;
      state.lastDeepLink = "";
      if (state.actionOpen) closeActions({ restoreFocus: false });
      closeMenu();
      closePlayerQueue();
      if (state.playerOpen) closePlayer({ restoreFocus: false });
      if (state.showOpen) closeShow({ restoreFocus: false });
      if (state.sheetOpen) closeSheet({ restoreFocus: false });
      if (player.playing) player.pause();
    }
  }

  function init() {
    if (state.started) return;
    state.started = true;
    bind();

    state.recentSearches = store.recentSearches();
    if (typeof player.setSleepFade === "function") {
      player.setSleepFade(store.settings().sleepFade || 0);
    }
    var saved = store.playerState();
    if (saved && saved.episode) {
      try {
        player.playEpisode(saved.episode, {
          queue: saved.queue && saved.queue.length ? saved.queue : [saved.episode],
          autoplay: false,
          startAt: typeof saved.position === "number" ? saved.position : 0
        });
        state.playerState = player.state();
        syncPlayer();
      } catch (error) {
        state.playerState = null;
      }
    }

    renderDiscover();
    renderLibrary();
    syncPlayer();
    updateSearchClear();
    setFolderState();
    updateMiniVisibility();
    loadSeed(false);
  }

  function loadSeed(force) {
    if (!force && (state.seeded || state.seedError)) {
      renderAll();
      return;
    }
    state.seedError = null;
    api.loadSeed().then(function (seed) {
      if (!seed) throw new Error("The curated shelf is empty.");
      state.seed = seed;
      state.seeded = true;
      state.recentSearches = store.recentSearches();
      /* A deep link can open before the curated seed arrives. Once it does,
         enrich the open show with the seed description and episode snapshots
         instead of leaving the API's sparse lookup response in place. */
      if (state.showOpen && state.show && state.show.podcast) {
        var seedShow = podcastById(state.show.podcast.id);
        if (seedShow) {
          state.show.podcast = mergeShow(seedShow, state.show.podcast);
          if ((!state.show.episodes || !state.show.episodes.length) && seedShow.episodes) {
            state.show.episodes = seedShow.episodes.slice();
          }
          renderShow();
        }
      }
      renderAll();
    }).catch(function (error) {
      state.seeded = true;
      state.seedError = error && error.message ? error.message : "The curated shelf could not load.";
      renderAll();
    });
  }

  function renderAll() {
    syncPlayer();
    renderHome();
    if (state.sheetOpen) {
      if (state.tab === "discover") renderDiscover();
      else renderLibrary();
    }
  }

  /* Expose a tiny surface for the browser devtools and for a future native
     shell; the page never depends on it. */
  Muzic.PodcastApp = {
    tab: function (name) { if (name) selectTab(name); return state.tab; },
    openShow: openShow,
    player: player,
    store: store,
    api: api
  };

  document.addEventListener("muzic:route", onRoute);
  if (document.body && document.body.dataset.view === "podcast") {
    onRoute({ detail: { view: "podcast", initial: true } });
  }
})();
