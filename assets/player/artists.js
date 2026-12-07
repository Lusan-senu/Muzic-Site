/* MUZIC web player — the artist shelf.
   A full-height row of book-spine cards. Every spine keeps its vertical name
   and number while one card opens sideways into an artist sheet: a square
   album mosaic, the track list and a short Wikipedia note. The strip only
   scrolls sideways while the pointer is over it; a click opens a card and
   never moves the page. */
(function (global) {
  "use strict";

  var Muzic = global.Muzic = global.Muzic || {};

  var WIKI_SUMMARY = "https://en.wikipedia.org/api/rest_v1/page/summary/";
  var WIKI_SEARCH = "https://en.wikipedia.org/w/api.php?action=query&list=search" +
    "&format=json&origin=*&srsearch=";

  /* The shelf palette follows the weight specimen: warm paper, saturated
     bands and black ink. Colours cycle for larger libraries. */
  var PALETTE = [
    "#dc3c84", "#ff4000", "#ebe23e", "#18bc42", "#4365ff", "#6157bd",
    "#a26ed6", "#f66bc8", "#b76745", "#b5b5b5", "#dfdfdf"
  ];

  /* Weight names from the specimen become a typographic rhythm for the
     spines, so no two neighbouring cards have the same stroke. */
  var WEIGHTS = [100, 150, 250, 300, 350, 400, 500, 600, 700, 800, 900];

  var reduceMotion = global.matchMedia
    ? global.matchMedia("(prefers-reduced-motion: reduce)")
    : { matches: false };

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function normalize(value) {
    var text = String(value || "");
    if (text.normalize) text = text.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    return text.toLowerCase().replace(/\s+/g, " ").trim();
  }

  function compareText(a, b) {
    return String(a || "").localeCompare(String(b || ""), undefined, {
      sensitivity: "base",
      numeric: true
    });
  }

  /* Artist tags often pack the billed act and its guests into one string.
     Split those credits, keeping names like AC/DC and M/A/R/R/S intact. */
  var FEATURING = /\s*(?:[\(\[]\s*)?\b(?:feat|ft|featuring)\b\.?\s*/i;

  function cleanArtistName(value) {
    return String(value || "")
      .replace(/^[\s\u2018\u2019"'([{]+/, "")
      .replace(/[\s\u2018\u2019"')\]},;:.]+$/, "")
      .replace(/\s+/g, " ")
      .trim();
  }

  function pushUniqueNames(target, names) {
    (names || []).forEach(function (name) {
      var cleaned = cleanArtistName(name);
      if (!cleaned) return;
      var key = normalize(cleaned);
      if (target.some(function (existing) { return normalize(existing) === key; })) return;
      target.push(cleaned);
    });
  }

  function splitSlashes(value) {
    var text = String(value || "");
    var parts = text.split(/\s*\/\s*/).filter(function (part) {
      return cleanArtistName(part);
    });
    if (parts.length < 2) return [text];

    /* Slash-heavy names such as AC/DC and M/A/R/R/S are one artist, not
       two. Short or all-caps segments stay together. */
    var acronym = parts.every(function (part) {
      var letters = part.replace(/[^A-Za-z0-9]/g, "");
      return letters.length <= 3 ||
        (letters.length <= 4 && letters === letters.toUpperCase());
    });
    return acronym ? [text] : parts;
  }

  /* A few well-known names contain a comma. They must survive the comma
     separator without turning into two artists. */
  var COMMA_GROUP_NAMES = [
    "earth, wind & fire",
    "earth, wind and fire",
    "crosby, stills & nash",
    "crosby, stills and nash",
    "crosby, stills, nash & young",
    "crosby, stills, nash and young",
    "blood, sweat & tears",
    "blood, sweat and tears",
    "sly, slick & wicked",
    "sly, slick and wicked",
    "tyler, the creator",
    "chance, the rapper"
  ];

  function isCommaGroup(text) {
    var key = normalize(text);
    return COMMA_GROUP_NAMES.some(function (name) { return name === key; });
  }

  function splitCommas(value) {
    var text = String(value || "");
    if (text.indexOf(",") === -1) return [text];
    if (isCommaGroup(text)) return [text];

    var parts = text.split(/\s*,\s*/).filter(function (part) {
      return cleanArtistName(part);
    });
    var names = [];

    /* Check longest first so "Earth, Wind & Fire, Guest" keeps the group
       name together but still exposes the guest after it. */
    for (var i = 0; i < parts.length; i++) {
      var match = null;
      for (var j = parts.length; j > i + 1; j--) {
        var candidate = parts.slice(i, j).join(", ");
        if (isCommaGroup(candidate)) {
          match = { text: candidate, next: j };
          break;
        }
      }
      if (match) {
        names.push(match.text);
        i = match.next - 1;
      } else {
        names.push(parts[i]);
      }
    }
    return names;
  }

  function splitPrimaryNames(value) {
    var names = [];
    String(value || "").split(/\s*[;|]\s*/).forEach(function (part) {
      splitSlashes(part).forEach(function (piece) {
        pushUniqueNames(names, splitCommas(piece));
      });
    });
    return names;
  }

  function splitFeaturedNames(value) {
    var text = String(value || "");
    var names = [];
    if (isCommaGroup(text)) {
      pushUniqueNames(names, [text]);
      return names;
    }
    text.split(/\s*(?:;|\||&)\s*/).forEach(function (part) {
      splitSlashes(part).forEach(function (piece) {
        pushUniqueNames(names, splitCommas(piece));
      });
    });
    return names;
  }

  /* A track's first credit is its primary artist. Everything after a slash
     or a "feat." marker is a featured credit. */
  function artistNames(value) {
    var text = String(value || "").trim();
    if (!text) return [];
    var parts = text.split(FEATURING);
    var names = [];
    var primaryParts = splitPrimaryNames(parts.shift());

    /* The first slash-separated credit is the primary artist. Any credits
       after it are featured and may use a guest list separator. */
    if (primaryParts.length) {
      pushUniqueNames(names, [primaryParts[0]]);
      for (var i = 1; i < primaryParts.length; i++) {
        pushUniqueNames(names, splitFeaturedNames(primaryParts[i]));
      }
    }

    parts.forEach(function (part) {
      pushUniqueNames(names, splitFeaturedNames(part));
    });
    return names;
  }

  function trackNumber(track) {
    var match = /^(\d+)/.exec(String(track && track.track || ""));
    return match ? parseInt(match[1], 10) : 9999;
  }

  function formatTime(seconds) {
    var total = Math.round(Number(seconds) || 0);
    if (!isFinite(total) || total <= 0) return "";
    var minutes = Math.floor(total / 60);
    var rest = total % 60;
    return minutes + ":" + (rest < 10 ? "0" : "") + rest;
  }

  function shorten(text, max) {
    var value = String(text || "").replace(/\s+/g, " ").trim();
    if (value.length <= max) return value;
    var cut = value.slice(0, max);
    var stop = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("! "), cut.lastIndexOf("? "));
    if (stop > 80) return cut.slice(0, stop + 1);
    return cut.replace(/\s+\S*$/, "") + "\u2026";
  }

  function create(tag, className, text) {
    var element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  }

  function safeWikiUrl(data, name) {
    var url = data && data.content_urls && data.content_urls.desktop &&
      data.content_urls.desktop.page;
    if (url && /^https:\/\/[a-z0-9.-]+\.wikipedia\.org\//i.test(url)) return url;
    var title = data && data.title ? data.title : name;
    return "https://en.wikipedia.org/wiki/" +
      encodeURIComponent(String(title || "").replace(/\s+/g, "_"));
  }

  function fetchJson(url, timeout) {
    var controller = typeof AbortController === "function" ? new AbortController() : null;
    var timer = 0;
    var options = {
      credentials: "omit",
      mode: "cors",
      headers: { Accept: "application/json" }
    };
    if (controller) {
      options.signal = controller.signal;
      timer = window.setTimeout(function () { controller.abort(); }, timeout || 8000);
    }
    return fetch(url, options).then(function (response) {
      if (!response.ok) throw new Error("HTTP " + response.status);
      return response.json();
    }).finally(function () {
      window.clearTimeout(timer);
    });
  }

  function summaryForTitle(title) {
    var path = encodeURIComponent(String(title || "").replace(/\s+/g, "_"));
    return fetchJson(WIKI_SUMMARY + path).then(function (data) {
      return data && data.type !== "disambiguation" && data.extract ? data : null;
    }).catch(function () { return null; });
  }

  function summaryFor(name) {
    return summaryForTitle(name).then(function (data) {
      if (data) return data;
      var query = encodeURIComponent(name + " musician");
      return fetchJson(WIKI_SEARCH + query).then(function (result) {
        var hits = result && result.query && result.query.search;
        if (!hits || !hits.length) return null;
        var wanted = normalize(name);
        var hit = null;
        for (var i = 0; i < hits.length; i++) {
          var title = normalize(hits[i].title);
          if (title === wanted || title.indexOf(wanted) === 0 || wanted.indexOf(title) === 0) {
            hit = hits[i];
            break;
          }
        }
        if (!hit) return null;
        return summaryForTitle(hit.title);
      }).catch(function () { return null; });
    });
  }

  function buildArtists(tracks) {
    var map = new Map();

    tracks.forEach(function (track) {
      if (!track) return;
      var names = artistNames(track.artist || "Unknown artist");
      if (!names.length) names = ["Unknown artist"];

      var seen = new Set();
      names.forEach(function (name, index) {
        var key = normalize(name);
        if (!key || seen.has(key)) return;
        seen.add(key);

        var artist = map.get(key);
        if (!artist) {
          artist = { key: key, name: name, tracks: [], albumMap: new Map() };
          map.set(key, artist);
        }

        artist.tracks.push({ track: track, featured: index > 0 });

        /* Albums belong only to the primary artist. A featured credit gets
           the song in its track list but never claims the album. */
        if (index > 0) return;

        var albumKey = track.albumKey || ("t:" + track.id);
        var album = artist.albumMap.get(albumKey);
        if (!album) {
          album = {
            key: albumKey,
            title: track.album || track.title || "Single",
            year: track.year || "",
            tracks: [],
            coverTrack: null
          };
          artist.albumMap.set(albumKey, album);
        }
        album.tracks.push(track);
        if (!album.coverTrack && track.coverUrl) album.coverTrack = track;
        if (!album.year && track.year) album.year = track.year;
      });
    });

    var list = [];
    map.forEach(function (artist) {
      artist.albums = Array.from(artist.albumMap.values());
      artist.albumMap = null;
      artist.albums.sort(function (a, b) {
        return b.tracks.length - a.tracks.length || compareText(a.title, b.title);
      });
      artist.albums.forEach(function (album) {
        if (!album.coverTrack) album.coverTrack = album.tracks[0];
      });
      artist.dominant = artist.albums[0] || null;
      artist.tracks.sort(function (a, b) {
        return compareText(a.track.album || a.track.title, b.track.album || b.track.title) ||
          trackNumber(a.track) - trackNumber(b.track) ||
          compareText(a.track.title, b.track.title);
      });
      list.push(artist);
    });

    list.sort(function (a, b) { return compareText(a.name, b.name); });
    return list;
  }

  function signature(tracks) {
    var hash = 2166136261;
    for (var i = 0; i < tracks.length; i++) {
      var track = tracks[i];
      if (!track) continue;
      var text = [
        track.id, track.artist, track.album, track.albumKey,
        track.title, track.track, track.coverUrl
      ].join("\u0001");
      for (var j = 0; j < text.length; j++) {
        hash ^= text.charCodeAt(j);
        hash = Math.imul(hash, 16777619);
      }
    }
    return tracks.length + ":" + (hash >>> 0);
  }

  /* The card takes its colour from the artist's first (largest) album tile. */
  var coverColorCache = new Map();
  var coverColorJobs = new Map();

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

  function hslToRgb(hue, saturation, lightness) {
    var h = (((hue % 360) + 360) % 360) / 360;
    var s = clamp(saturation, 0, 1);
    var l = clamp(lightness, 0, 1);
    if (!s) {
      var grey = Math.round(l * 255);
      return { r: grey, g: grey, b: grey };
    }
    var q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    var p = 2 * l - q;
    var channel = function (t) {
      if (t < 0) t += 1;
      if (t > 1) t -= 1;
      if (t < 1 / 6) return p + (q - p) * 6 * t;
      if (t < 1 / 2) return q;
      if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
      return p;
    };
    return {
      r: Math.round(channel(h + 1 / 3) * 255),
      g: Math.round(channel(h) * 255),
      b: Math.round(channel(h - 1 / 3) * 255)
    };
  }

  function relativeLuminance(r, g, b) {
    var convert = function (value) {
      value /= 255;
      return value <= 0.03928
        ? value / 12.92
        : Math.pow((value + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * convert(r) + 0.7152 * convert(g) + 0.0722 * convert(b);
  }

  function readCoverColor(image) {
    try {
      var size = 32;
      var canvas = document.createElement("canvas");
      canvas.width = size;
      canvas.height = size;
      var context = canvas.getContext("2d", { willReadFrequently: true });
      if (!context) return null;

      var width = image.naturalWidth || image.width || 1;
      var height = image.naturalHeight || image.height || 1;
      var side = Math.min(width, height) || 1;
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
        if (data[i + 3] < 170) continue;
        var r = data[i], g = data[i + 1], bl = data[i + 2];
        var hsl = rgbToHsl(r, g, bl);
        if (hsl.s < 0.1 || hsl.l < 0.07 || hsl.l > 0.95) continue;

        var weight = Math.pow(hsl.s, 1.6) *
          (0.4 + 0.6 * (1 - Math.abs(hsl.l - 0.5) * 1.8));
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
      if (best < 0 || bestWeight < 1) return null;

      /* Blend the two neighbouring hue bins so a gradient does not produce
         an overly specific colour. */
      var left = (best + 23) % 24;
      var right = (best + 1) % 24;
      var total = sums[best].w + sums[left].w * 0.45 + sums[right].w * 0.45;
      if (total <= 0) return null;
      var red = (sums[best].r + sums[left].r * 0.45 + sums[right].r * 0.45) / total;
      var green = (sums[best].g + sums[left].g * 0.45 + sums[right].g * 0.45) / total;
      var blue = (sums[best].b + sums[left].b * 0.45 + sums[right].b * 0.45) / total;
      var mixed = rgbToHsl(red, green, blue);

      var hue = mixed.h;
      var saturation = clamp(mixed.s * 100 * 1.16 + 7, 46, 82);
      var lightness = clamp(58 + (mixed.l * 100 - 50) * 0.32, 46, 66);
      var rgb = hslToRgb(hue, saturation / 100, lightness / 100);
      var ink = relativeLuminance(rgb.r, rgb.g, rgb.b) > 0.4 ? "#14110d" : "#ffffff";

      return { h: hue, s: saturation, l: lightness, ink: ink };
    } catch (error) {
      return null;
    }
  }

  function coverColor(url) {
    if (!url) return Promise.resolve(null);
    if (coverColorCache.has(url)) return Promise.resolve(coverColorCache.get(url));
    if (coverColorJobs.has(url)) return coverColorJobs.get(url);

    var job = new Promise(function (resolve) {
      var image = new Image();
      var settled = false;
      var finish = function (color) {
        if (settled) return;
        settled = true;
        coverColorCache.set(url, color || null);
        coverColorJobs.delete(url);
        resolve(color || null);
      };
      image.decoding = "async";
      image.onload = function () { finish(readCoverColor(image)); };
      image.onerror = function () { finish(null); };
      image.src = url;
    });
    coverColorJobs.set(url, job);
    return job;
  }

  /* Every mosaic tile is a square: 3x3, 2x2 or 1x1 of the same base cell. */
  function albumClass(index, total) {
    if (index === 0 && total >= 5) return "artist-album is-huge";
    if (index === 0 || index === 3) return "artist-album is-large";
    if (index === 7) return "artist-album is-large";
    return "artist-album";
  }

  class Artists {
    constructor(options) {
      var settings = options || {};
      this.list = settings.list || null;
      this.section = settings.section ||
        (this.list && this.list.closest ? this.list.closest(".artist-section") : null);
      this.coverFor = settings.coverFor || function () { return null; };
      this.onPlayTrack = settings.onPlayTrack || function () {};
      this.onPlayAlbum = settings.onPlayAlbum || function () {};
      this.formatTime = settings.formatTime || formatTime;

      this.artists = [];
      this.artistByKey = new Map();
      this.activeKey = "";
      this.bioCache = new Map();
      this.signature = "";
      this._panels = new Map();
      this._order = [];
      this._bioObserver = null;
      this._bioTimer = 0;
      this._bioScroll = null;
      this._resizeObserver = null;
      this._measureFrame = 0;
      this._measureTimer = 0;
      this._dragMoved = false;

      if (this.list) {
        this.list.classList.add("artist-strip");
        this.list.addEventListener("click", (event) => this._onClick(event));
        this.list.addEventListener("wheel", (event) => this._onWheel(event), { passive: false });
        this.list.addEventListener("keydown", (event) => this._onKeyDown(event));
        this.list.addEventListener("pointerover", (event) => {
          var panel = event.target.closest && event.target.closest(".artist-panel");
          if (!panel || panel.classList.contains("is-open")) return;
          this._ensureBuilt(panel, this.artistByKey.get(panel.dataset.artistKey));
        });
        this.list.addEventListener("focusin", (event) => {
          var panel = event.target.closest && event.target.closest(".artist-panel");
          if (!panel) return;
          this._ensureBuilt(panel, this.artistByKey.get(panel.dataset.artistKey));
        });
        this._bindDrag();

        if ("ResizeObserver" in window) {
          this._resizeObserver = new ResizeObserver(() => this._measure());
          this._resizeObserver.observe(this.list);
        }
        global.addEventListener("resize", () => this._measure(), { passive: true });
      }
    }

    sync(tracks) {
      var list = Array.isArray(tracks) ? tracks.filter(Boolean) : [];
      var next = signature(list);
      if (next === this.signature) return;
      this.signature = next;
      this.artists = buildArtists(list);
      this.artistByKey.clear();

      var present = new Set();
      this.artists.forEach((artist) => {
        this.artistByKey.set(artist.key, artist);
        present.add(artist.key);
      });
      if (!this.activeKey || !present.has(this.activeKey)) {
        this.activeKey = this.artists.length ? this.artists[0].key : "";
      }
      this.render();
    }

    /* Refresh widths after the player view becomes visible or the window
       changes size. Layout changes are not animated. */
    refresh() {
      this._measure();
    }

    render() {
      if (!this.list) return;
      this._panels = new Map();
      this._order = [];
      this.list.replaceChildren();

      if (!this.artists.length) {
        this.list.classList.add("is-empty");
        this.list.removeAttribute("role");
        this.list.appendChild(create("p", "artist-empty",
          "Artists appear here when your library has tracks."));
        this._updateFolderTheme();
        return;
      }

      this.list.classList.remove("is-empty");
      this.list.setAttribute("role", "list");
      var fragment = document.createDocumentFragment();
      var total = this.artists.length;

      this.artists.forEach((artist, index) => {
        var panel = this._createPanel(artist, index, total);
        this._panels.set(artist.key, panel);
        this._order.push(panel);
        fragment.appendChild(panel);
      });
      this.list.replaceChildren(fragment);

      this._measure();
      this._applyActive(false);
      this._updateFolderTheme();
      this._observeSection();
    }

    loadActiveBio() {
      this._loadActiveBio();
    }

    openArtist(key) {
      if (!key || !this.artistByKey.has(key)) return false;
      if (key !== this.activeKey) {
        this._setActive(key);
      } else {
        this._updateFolderTheme();
        this._scheduleActiveBio();
        this._revealActive(this._panels.get(key));
      }
      return true;
    }

    _updateFolderTheme() {
      if (!this.section) return;
      var artist = this.artistByKey.get(this.activeKey);
      var panel = this._panels.get(this.activeKey);
      var bg = artist && artist.bg;
      var ink = artist && artist.ink;
      if (!bg && panel) bg = panel.style.getPropertyValue("--artist-bg");
      if (!ink && panel) ink = panel.style.getPropertyValue("--artist-ink");

      if (bg) this.section.style.setProperty("--artist-folder-bg", bg);
      else this.section.style.removeProperty("--artist-folder-bg");
      if (ink) this.section.style.setProperty("--artist-folder-ink", ink);
      else this.section.style.removeProperty("--artist-folder-ink");
    }

    /* ---- markup ----------------------------------------------------------- */

    _createPanel(artist, index, total) {
      var panel = create("article", "artist-panel");
      panel.dataset.artistKey = artist.key;
      panel.setAttribute("role", "listitem");
      artist.bg = PALETTE[index % PALETTE.length];
      artist.ink = "#171310";
      panel.style.setProperty("--artist-bg", artist.bg);
      panel.style.setProperty("--artist-ink", artist.ink);
      panel.style.setProperty("--artist-weight", String(WEIGHTS[index % WEIGHTS.length]));
      this._applyArtistColor(panel, artist);

      var panelId = "artist-panel-" + (index + 1);
      var spine = create("button", "artist-spine");
      spine.type = "button";
      spine.setAttribute("aria-expanded", "false");
      spine.setAttribute("aria-controls", panelId);
      spine.setAttribute("aria-label", "Show " + artist.name);
      spine.appendChild(create("span", "artist-spine-name", artist.name));
      spine.appendChild(create("span", "artist-spine-number", String(index + 1)));

      var content = create("div", "artist-panel-content");
      content.id = panelId;
      content.setAttribute("aria-hidden", "true");
      content.setAttribute("inert", "");
      content.dataset.built = "0";

      panel.appendChild(spine);
      panel.appendChild(content);
      return panel;
    }

    _colorTrackFor(artist) {
      var album = artist.dominant;
      if (album && album.coverTrack) return album.coverTrack;
      var first = artist.tracks[0];
      return first ? first.track : null;
    }

    _applyArtistColor(panel, artist) {
      var track = this._colorTrackFor(artist);
      var url = track && track.coverUrl;
      if (!url) return;

      var self = this;
      var key = panel.dataset.artistKey;
      var apply = function (color) {
        if (!color || !panel.isConnected || panel.dataset.artistKey !== key) return;
        var bg = "hsl(" + color.h.toFixed(1) + ", " + color.s.toFixed(1) + "%, " +
          color.l.toFixed(1) + "%)";
        artist.bg = bg;
        artist.ink = color.ink;
        panel.style.setProperty("--artist-bg", bg);
        panel.style.setProperty("--artist-ink", color.ink);
        if (artist.key === self.activeKey) self._updateFolderTheme();
      };

      var cached = coverColorCache.get(url);
      if (cached !== undefined) {
        apply(cached);
        return;
      }
      coverColor(url).then(apply);
    }

    _blockHead(title, count) {
      var head = create("div", "artist-block-head");
      head.appendChild(create("h4", null, title));
      head.appendChild(create("span", null, count === "" ? "" : String(count)));
      return head;
    }

    _trackRow(entry, index) {
      var track = entry && entry.track ? entry.track : entry;
      var featured = !!(entry && entry.featured);
      var button = create("button", "artist-track");
      button.type = "button";
      button.dataset.artistTrack = track.id;
      if (featured) button.classList.add("is-featured");

      var parsed = trackNumber(track);
      var number = create("span", "artist-track-no", String(parsed < 9999 ? parsed : index + 1));
      var title = create("span", "artist-track-title", track.title || "Untitled");
      var time = create("span", "artist-track-time", this.formatTime(track.duration));

      button.appendChild(number);
      button.appendChild(title);
      if (featured) {
        button.appendChild(create("span", "artist-track-badge", "Featured"));
      }
      button.appendChild(time);
      button.setAttribute("aria-label",
        "Play " + (track.title || "Untitled") +
        (track.album ? " from " + track.album : "") +
        (featured ? " (featured)" : ""));
      return button;
    }

    _albumTile(artist, album, index, total) {
      var button = create("button", albumClass(index, total));
      button.type = "button";
      button.dataset.artistAlbum = album.key;
      button.setAttribute("aria-label", "Play " + album.title + " by " + artist.name);

      var art = create("span", "artist-album-art");
      var cover = this.coverFor(album.coverTrack || {
        title: album.title,
        artist: artist.name,
        album: album.title
      });
      if (cover) art.appendChild(cover);

      var copy = create("span", "artist-album-copy");
      copy.appendChild(create("strong", null, album.title));
      var trackWord = album.tracks.length === 1 ? "track" : "tracks";
      var meta = album.tracks.length + " " + trackWord;
      if (album.year) meta += " \u00B7 " + album.year;
      copy.appendChild(create("span", null, meta));

      button.appendChild(art);
      button.appendChild(copy);
      return button;
    }

    _buildContent(content, artist) {
      var head = create("div", "artist-panel-head");
      head.appendChild(create("h3", "artist-panel-name", artist.name));
      var trackWord = artist.tracks.length === 1 ? "track" : "tracks";
      var albumWord = artist.albums.length === 1 ? "album" : "albums";
      head.appendChild(create("p", "artist-panel-meta",
        artist.tracks.length + " " + trackWord + " \u00B7 " +
        artist.albums.length + " " + albumWord));

      var main = create("div", "artist-panel-main");

      var left = create("div", "artist-panel-col is-left");
      left.appendChild(this._blockHead("Tracks", artist.tracks.length));
      var tracks = create("div", "artist-tracks");
      artist.tracks.forEach((entry, index) => {
        tracks.appendChild(this._trackRow(entry, index));
      });
      left.appendChild(tracks);

      var bio = create("div", "artist-bio");
      bio.setAttribute("aria-live", "polite");
      bio.dataset.state = "idle";
      left.appendChild(bio);

      var right = create("div", "artist-panel-col is-right");
      right.appendChild(this._blockHead("Albums", artist.albums.length));
      if (!artist.albums.length) {
        right.appendChild(create("p", "artist-albums-empty",
          "No albums as the primary artist. Featured appearances are listed with the tracks."));
      } else {
        var wrap = create("div", "artist-albums-wrap");
        var albums = create("div", "artist-albums");
        if (artist.albums.length <= 3) albums.classList.add("is-sparse");
        if (artist.albums.length === 1) albums.classList.add("is-solo");
        artist.albums.forEach((album, index) => {
          albums.appendChild(this._albumTile(artist, album, index, artist.albums.length));
        });
        wrap.appendChild(albums);
        right.appendChild(wrap);
      }

      main.appendChild(left);
      main.appendChild(right);
      content.appendChild(head);
      content.appendChild(main);
    }

    /* ---- active card ------------------------------------------------------ */

    _ensureBuilt(panel, artist) {
      if (!panel || !artist) return;
      var content = panel.querySelector(".artist-panel-content");
      if (!content || content.dataset.built === "1") return;
      this._buildContent(content, artist);
      content.dataset.built = "1";
    }

    _applyActive(animate) {
      var self = this;
      this._order.forEach(function (panel) {
        var key = panel.dataset.artistKey;
        var open = key === self.activeKey;
        var wasOpen = panel.classList.contains("is-open");
        var spine = panel.querySelector(".artist-spine");
        var content = panel.querySelector(".artist-panel-content");

        if (open) self._ensureBuilt(panel, self.artistByKey.get(key));
        panel.classList.toggle("is-open", open);
        if (open || !animate) {
          window.clearTimeout(panel._closingTimer);
          panel.classList.remove("is-closing");
        }

        if (spine) {
          spine.setAttribute("aria-expanded", open ? "true" : "false");
        }
        if (content) {
          if (open) {
            content.removeAttribute("inert");
            content.setAttribute("aria-hidden", "false");
          } else {
            content.setAttribute("inert", "");
            content.setAttribute("aria-hidden", "true");
          }
        }

        /* Keep the old sheet visible while its width collapses, so the
           closing card clips instead of blinking out. */
        if (!open && wasOpen && animate) {
          panel.classList.add("is-closing");
          window.clearTimeout(panel._closingTimer);
          panel._closingTimer = window.setTimeout(function () {
            panel.classList.remove("is-closing");
          }, 660);
        }
      });
    }

    _setActive(key) {
      if (!this.artistByKey.has(key) || key === this.activeKey) return;
      this.activeKey = key;
      this._applyActive(true);
      this._updateFolderTheme();
      this._scheduleActiveBio();
      this._revealActive(this._panels.get(key));
    }

    /* If the opened sheet extends past the shelf, glide just enough to show
       it. The page itself never moves. */
    _revealActive(panel) {
      var scroller = this.list;
      if (!panel || !scroller) return;
      var styles = getComputedStyle(scroller);
      var open = parseFloat(styles.getPropertyValue("--artist-open-w"));
      var closed = parseFloat(styles.getPropertyValue("--artist-closed-w"));
      var gap = parseFloat(styles.columnGap) || 2;
      var index = this._order.indexOf(panel);
      if (!open || !closed || index < 0) return;

      /* Every other card will be closed once this one has opened, so the
         final left edge is simply index × (closed width + gap). */
      var left = index * (closed + gap);
      var right = left + open;
      var viewLeft = scroller.scrollLeft;
      var viewRight = viewLeft + scroller.clientWidth;
      var target = viewLeft;
      if (right > viewRight) target = right - scroller.clientWidth;
      if (left < viewLeft) target = left;
      var max = scroller.scrollWidth - scroller.clientWidth;
      target = Math.max(0, Math.min(target, max));
      if (Math.abs(target - viewLeft) < 1) return;
      scroller.scrollTo({
        left: target,
        behavior: reduceMotion.matches ? "auto" : "smooth"
      });
    }

    _loadActiveBio() {
      var artist = this.artistByKey.get(this.activeKey);
      var panel = this._panels.get(this.activeKey);
      if (!artist || !panel) return;
      var bio = panel.querySelector(".artist-bio");
      if (bio) this._loadBio(artist, bio);
    }

    _loadBio(artist, container) {
      if (!container) return;
      if (container.dataset.state === "loading" || container.dataset.state === "done") return;

      var cached = this.bioCache.get(artist.key);
      if (cached !== undefined) {
        this._renderBio(container, artist, cached);
        return;
      }

      if (!artist.name || /^unknown artist$/i.test(artist.name)) {
        this._renderBio(container, artist, null);
        return;
      }

      var self = this;
      container.dataset.state = "loading";
      container.replaceChildren(create("p", "artist-bio-loading", "Looking up artist\u2026"));

      summaryFor(artist.name).then(function (data) {
        self.bioCache.set(artist.key, data || null);
        if (container.isConnected) self._renderBio(container, artist, data);
      }).catch(function () {
        self.bioCache.set(artist.key, null);
        if (container.isConnected) self._renderBio(container, artist, null);
      });
    }

    _renderBio(container, artist, data) {
      container.dataset.state = "done";
      container.replaceChildren();

      if (!data || !data.extract) {
        container.appendChild(create("p", "artist-bio-empty",
          "No artist description found."));
        return;
      }

      container.appendChild(create("p", "artist-bio-text", shorten(data.extract, 420)));

      var link = create("a", "artist-bio-link", "From Wikipedia");
      link.href = safeWikiUrl(data, artist.name);
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      container.appendChild(link);
    }

    _observeSection() {
      if (this._bioObserver) {
        this._bioObserver.disconnect();
        this._bioObserver = null;
      }
      if (!this.list) {
        this._scheduleActiveBio();
        return;
      }
      if (!("IntersectionObserver" in window)) {
        this._scheduleActiveBio();
        return;
      }
      var self = this;
      this._bioObserver = new IntersectionObserver(function (entries) {
        if (entries.some(function (entry) { return entry.isIntersecting; })) {
          if (self._bioObserver) self._bioObserver.disconnect();
          self._bioObserver = null;
          self._scheduleActiveBio();
        }
      }, { rootMargin: "0px 0px -8% 0px", threshold: 0.12 });
      this._bioObserver.observe(this.list);
    }

    /* The folder rises into view while the coverflow is still collapsing. A
       network round-trip plus a bio text swap at that moment is a large layout
       hitch, so wait until the page has been still for a moment. */
    _scheduleActiveBio() {
      var self = this;
      window.clearTimeout(this._bioTimer);
      if (this._bioScroll) {
        window.removeEventListener("scroll", this._bioScroll);
        this._bioScroll = null;
      }
      var run = function () {
        window.clearTimeout(self._bioTimer);
        if (self._bioScroll) {
          window.removeEventListener("scroll", self._bioScroll);
          self._bioScroll = null;
        }
        self._loadActiveBio();
      };
      this._bioScroll = function () {
        window.clearTimeout(self._bioTimer);
        self._bioTimer = window.setTimeout(run, 240);
      };
      window.addEventListener("scroll", this._bioScroll, { passive: true });
      this._bioTimer = window.setTimeout(run, 240);
    }

    /* ---- geometry --------------------------------------------------------- */

    _measure() {
      if (!this.list) return;
      var width = this.list.clientWidth;
      if (width < 2) return;

      var count = this.artists.length;
      if (!count) return;

      var gap = parseFloat(getComputedStyle(this.list).columnGap) || 2;
      var spine = clamp(width * 0.072, 52, 104);
      var minClosed = 56;
      var open = width;

      if (count > 1) {
        open = Math.min(
          Math.max(width * 0.60, spine + 320),
          width - minClosed - gap,
          780
        );
        open = Math.max(open, spine + 200);
      }

      var closed = count > 1
        ? Math.max(minClosed, (width - open - gap * (count - 1)) / (count - 1))
        : width;

      this.list.classList.add("is-measuring");
      this.list.style.setProperty("--artist-spine-w", spine.toFixed(2) + "px");
      this.list.style.setProperty("--artist-open-w", open.toFixed(2) + "px");
      this.list.style.setProperty("--artist-closed-w", closed.toFixed(2) + "px");
      this.list.style.setProperty("--artist-content-w",
        Math.max(0, open - spine).toFixed(2) + "px");
      this.list.classList.toggle("is-single", count === 1);

      /* Force the un-animated values to land before transitions return. */
      void this.list.offsetWidth;
      if (this._measureFrame) return;
      var done = () => {
        if (this._measureTimer) {
          window.clearTimeout(this._measureTimer);
          this._measureTimer = 0;
        }
        this._measureFrame = 0;
        this.list.classList.remove("is-measuring");
      };
      this._measureFrame = window.requestAnimationFrame(done);
      /* A hidden tab may never deliver a frame; the timer keeps the class
         from sticking and freezing later card animations. */
      this._measureTimer = window.setTimeout(done, 120);
    }

    /* ---- input ------------------------------------------------------------ */

    _onWheel(event) {
      var scroller = this.list;
      if (!scroller) return;
      var max = scroller.scrollWidth - scroller.clientWidth;
      if (max <= 0) return;

      /* Let the page finish bringing the shelf into view first. Only once
         the whole carousel is visible does a vertical wheel browse it. */
      var pageMax = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
      if (window.scrollY < pageMax - 2) return;

      var dx = event.deltaX;
      var dy = event.deltaY;
      var horizontal = Math.abs(dx) > Math.abs(dy);
      var unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? scroller.clientHeight : 1;
      var delta = horizontal ? dx * unit : dy * unit;
      if (!delta) return;

      /* Track and album lists scroll themselves until they reach an edge. */
      var inner = event.target && event.target.closest
        ? event.target.closest(".artist-tracks, .artist-albums")
        : null;
      if (inner && inner.scrollHeight > inner.clientHeight + 1) {
        var goingDown = delta > 0;
        var atTop = inner.scrollTop <= 0.5;
        var atEnd = inner.scrollTop >= inner.scrollHeight - inner.clientHeight - 0.5;
        if ((goingDown && !atEnd) || (!goingDown && !atTop)) return;
      }

      /* At either end the gesture belongs to the page again, so the shelf
         never traps someone who is scrolling away from it. */
      if (delta < 0 && scroller.scrollLeft <= 0) return;
      if (delta > 0 && scroller.scrollLeft >= max - 1) return;

      event.preventDefault();
      scroller.scrollLeft = clamp(scroller.scrollLeft + delta, 0, max);
    }

    _bindDrag() {
      var self = this;
      var scroller = this.list;
      var startX = 0;
      var startLeft = 0;
      var dragging = false;

      scroller.addEventListener("mousedown", function (event) {
        /* Keep a mouse click on an off-screen spine from scrolling the page
           just to focus it; the click still opens the card. */
        var spine = event.target.closest && event.target.closest(".artist-spine");
        if (spine) event.preventDefault();
      });

      scroller.addEventListener("pointerdown", function (event) {
        if (event.pointerType !== "mouse" || event.button !== 0) return;
        dragging = true;
        self._dragMoved = false;
        startX = event.clientX;
        startLeft = scroller.scrollLeft;
      });

      global.addEventListener("pointermove", function (event) {
        if (!dragging) return;
        var dx = event.clientX - startX;
        if (!self._dragMoved && Math.abs(dx) > 6) {
          self._dragMoved = true;
          scroller.classList.add("is-dragging");
        }
        if (self._dragMoved) {
          event.preventDefault();
          scroller.scrollLeft = clamp(startLeft - dx, 0,
            scroller.scrollWidth - scroller.clientWidth);
        }
      });

      var end = function () {
        if (!dragging) return;
        dragging = false;
        scroller.classList.remove("is-dragging");
        window.setTimeout(function () { self._dragMoved = false; }, 0);
      };
      global.addEventListener("pointerup", end);
      global.addEventListener("pointercancel", end);

      /* A drag must not also open the card it started on. */
      scroller.addEventListener("click", function (event) {
        if (!self._dragMoved) return;
        event.preventDefault();
        event.stopPropagation();
      }, true);
    }

    _onKeyDown(event) {
      var spine = event.target.closest && event.target.closest(".artist-spine");
      if (!spine) return;
      var key = event.key;
      if (key !== "ArrowLeft" && key !== "ArrowRight" &&
          key !== "Home" && key !== "End") return;

      var panel = spine.closest(".artist-panel");
      var index = this._order.indexOf(panel);
      if (index < 0) return;

      var next = index;
      if (key === "ArrowLeft") next = index - 1;
      else if (key === "ArrowRight") next = index + 1;
      else if (key === "Home") next = 0;
      else if (key === "End") next = this._order.length - 1;
      next = clamp(next, 0, this._order.length - 1);
      if (next === index) return;

      event.preventDefault();
      var nextPanel = this._order[next];
      var nextSpine = nextPanel && nextPanel.querySelector(".artist-spine");
      if (nextSpine) nextSpine.focus();
      this._setActive(nextPanel.dataset.artistKey);
    }

    _onClick(event) {
      var target = event.target;
      if (!target || !target.closest) return;

      var spine = target.closest(".artist-spine");
      if (spine) {
        var panel = spine.closest(".artist-panel");
        if (panel) this._setActive(panel.dataset.artistKey);
        return;
      }

      var track = target.closest("[data-artist-track]");
      if (track) {
        this.onPlayTrack(track.dataset.artistTrack);
        return;
      }

      var album = target.closest("[data-artist-album]");
      if (album) {
        this.onPlayAlbum(album.dataset.artistAlbum);
        return;
      }

      var closed = target.closest(".artist-panel");
      if (closed && !closed.classList.contains("is-open") &&
          !target.closest("button, a")) {
        this._setActive(closed.dataset.artistKey);
      }
    }
  }

  Artists.artistNames = artistNames;
  Muzic.Artists = Artists;
})(window);
