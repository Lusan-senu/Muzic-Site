/* MUZIC podcasts — Apple Podcasts directory client.
   The iTunes Search API is CORS-open and keyless, so requests go straight
   from the browser. Everything it returns is untrusted: URLs are restricted
   to HTTPS (HTTP audio is dropped), text is flattened and clamped, numbers
   are bounded, and malformed items are skipped instead of throwing. */
(function (global) {
  "use strict";

  var Muzic = global.Muzic = global.Muzic || {};
  var API_ORIGIN = "https://itunes.apple.com";
  var CACHE_PREFIX = "muzic-podcast-api:v1:";
  var CACHE_MAX_ENTRIES = 40;
  var CACHE_BYTE_LIMIT = 1200 * 1024;
  var CACHE_DESCRIPTION_LIMIT = 600;
  var CACHE_SHORT_DESCRIPTION_LIMIT = 240;
  var REQUEST_TIMEOUT = 15000;
  var SEARCH_TTL = 60 * 60 * 1000;
  var EPISODES_TTL = 6 * 60 * 60 * 1000;

  var util = Muzic.PodcastUtil = {
    text: function (value, limit) {
      var text = typeof value === "string" ? value.trim() : "";
      text = text.replace(/\u0000/g, "")
        .replace(/[\u202A-\u202E\u2066-\u2069]/g, "");
      return limit ? text.slice(0, limit) : text;
    },

    number: function (value, min, max, fallback) {
      var number = Number(value);
      if (!isFinite(number)) return fallback === undefined ? min : fallback;
      return Math.max(min, Math.min(max, number));
    },

    integer: function (value, min, max, fallback) {
      var number = Number(value);
      if (!isFinite(number)) return fallback === undefined ? min : fallback;
      return Math.round(Math.max(min, Math.min(max, number)));
    },

    id: function (value) {
      var text = typeof value === "number" && isFinite(value)
        ? String(value)
        : util.text(value, 80);
      return /^[A-Za-z0-9_-]{1,80}$/.test(text) ? text : "";
    },

    country: function (value) {
      var text = util.text(value, 2).toUpperCase();
      return /^[A-Z]{2}$/.test(text) ? text : "US";
    },

    limit: function (value, fallback, max) {
      var number = Number(value);
      if (!isFinite(number)) return fallback;
      return Math.max(1, Math.min(max || 200, Math.floor(number)));
    },

    /* Only absolute HTTPS URLs survive. Artwork and feed URLs may be
       upgraded from HTTP because they are only ever loaded as media; audio
       is never upgraded (an HTTP stream cannot play on an HTTPS page). */
    httpsUrl: function (value, upgrade) {
      var text = util.text(value, 2048);
      if (!text) return "";
      try {
        var url = new URL(text);
        if (url.protocol === "http:" && upgrade) url.protocol = "https:";
        if (url.protocol !== "https:") return "";
        if (!url.hostname || url.username || url.password) return "";
        return url.href;
      } catch (error) {
        return "";
      }
    },

    plain: function (value, limit) {
      var text = typeof value === "string" ? value : "";
      if (!text) return "";
      /* Clamp before the regex/entity passes so an oversized API field cannot
         burn CPU on a mobile device. */
      if (limit) text = text.slice(0, Math.max(limit * 8, 8000));
      text = text.replace(/<\s*(script|style)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, " ");
      text = text.replace(/<\s*br\s*\/?>/gi, "\n");
      text = text.replace(/<\s*\/\s*(p|div|li|h[1-6])\s*>/gi, "\n");
      text = text.replace(/<[^>]*>/g, " ");
      text = decodeEntities(text);
      text = text.replace(/\r\n?/g, "\n")
        .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, " ")
        .replace(/[\u202A-\u202E\u2066-\u2069]/g, "")
        .replace(/[ \t\f\v]+/g, " ")
        .replace(/\n[ \t]+/g, "\n")
        .replace(/\n{3,}/g, "\n\n")
        .replace(/\s+([,.;:!?])/g, "$1")
        .replace(/([(\[])\s+/g, "$1")
        .trim();
      if (limit && text.length > limit) {
        var budget = Math.max(1, limit - 1);
        var cut = text.slice(0, budget);
        var space = cut.lastIndexOf(" ");
        if (space > Math.floor(budget * 0.6)) cut = cut.slice(0, space);
        text = cut.replace(/[\s,.;:!?\-–—]+$/, "") + "…";
      }
      return text;
    }
  };

  function decodeEntities(value) {
    var named = {
      amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: " ",
      hellip: "…", mdash: "—", ndash: "–", rsquo: "’", lsquo: "‘",
      ldquo: "“", rdquo: "”", copy: "©", reg: "®", trade: "™"
    };
    return value.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z][a-z0-9]+);/gi, function (match, entity) {
      var key = entity.toLowerCase();
      if (key.charAt(0) === "#") {
        var code = key.charAt(1) === "x" ? parseInt(key.slice(2), 16) : parseInt(key.slice(1), 10);
        if (isFinite(code) && code > 0 && code <= 0x10ffff) {
          try { return String.fromCodePoint(code); } catch (error) { return match; }
        }
        return match;
      }
      return Object.prototype.hasOwnProperty.call(named, key) ? named[key] : match;
    });
  }

  function categoriesOf(dto) {
    var out = [];
    var seen = Object.create(null);
    function add(value) {
      var name = util.text(
        value && typeof value === "object" ? value.name : value,
        60
      );
      if (!name || /^podcasts?$/i.test(name)) return;
      var key = name.toLowerCase();
      if (seen[key] || out.length >= 8) return;
      seen[key] = true;
      out.push(name);
    }
    add(dto.primaryGenreName);
    if (Array.isArray(dto.genres)) dto.genres.forEach(add);
    return out;
  }

  function isExplicit(dto) {
    if (dto.explicit === true) return true;
    var raw = dto.collectionExplicitness || dto.trackExplicitness ||
      dto.contentAdvisoryRating || "";
    return /^(explicit|yes|true|1)$/i.test(String(raw).trim());
  }

  function dateInfo(value) {
    var text = util.text(value, 64);
    var time = text ? Date.parse(text) : NaN;
    if (!isFinite(time)) return { date: 0, published: "" };
    var year = new Date(time).getUTCFullYear();
    if (year < 1990 || year > 2100) return { date: 0, published: "" };
    return { date: time, published: new Date(time).toISOString() };
  }

  function artOf(dto, fallback) {
    var art = util.httpsUrl(dto.artworkUrl600, true) ||
      util.httpsUrl(dto.artworkUrl100, true) ||
      util.httpsUrl(dto.artworkUrl60, true);
    var small = util.httpsUrl(dto.artworkUrl160, true) ||
      util.httpsUrl(dto.artworkUrl100, true);
    var fallbackArt = fallback && fallback.art ? util.httpsUrl(fallback.art, true) : "";
    var fallbackSmall = fallback && fallback.artSmall ? util.httpsUrl(fallback.artSmall, true) : "";
    if (!art) art = fallbackArt || fallbackSmall;
    if (!small) small = fallbackSmall || art;
    return { art: art, artSmall: small };
  }

  function cleanStrings(value, limit, max) {
    if (!Array.isArray(value)) return [];
    var out = [];
    var seen = Object.create(null);
    for (var i = 0; i < value.length; i++) {
      var text = util.text(value[i], limit);
      var key = text.toLowerCase();
      if (!text || seen[key] || out.length >= max) continue;
      seen[key] = true;
      out.push(text);
    }
    return out;
  }

  /* Accepts the already-normalised Podcast shape. Used for the baked seed
     and for anything read back out of localStorage, so a hand-edited cache
     entry cannot smuggle in an unsafe URL or a wrong field type. */
  function storedPodcast(value) {
    if (!value || typeof value !== "object") return null;
    var id = util.id(value.id);
    if (!id) return null;
    var category = util.text(value.category, 60) || "Podcasts";
    var categories = cleanStrings(value.categories, 60, 8);
    if (!categories.length) categories = [category];
    var art = util.httpsUrl(value.art, true);
    var small = util.httpsUrl(value.artSmall, true) || art;
    return {
      id: id,
      title: util.text(value.title, 200) || "Untitled podcast",
      author: util.text(value.author, 160),
      description: util.plain(value.description, 1200),
      category: category,
      categories: categories,
      art: art,
      artSmall: small,
      feed: util.httpsUrl(value.feed, true),
      appleUrl: util.httpsUrl(value.appleUrl, true),
      episodeCount: util.integer(value.episodeCount, 0, 1000000, 0),
      explicit: value.explicit === true
    };
  }

  function storedEpisode(value, requireAudio) {
    if (!value || typeof value !== "object") return null;
    var id = util.id(value.id);
    if (!id) return null;
    var audio = util.httpsUrl(value.audio, false);
    if (requireAudio && !audio) return null;

    var dates = dateInfo(value.published);
    var date = Number(value.date);
    if (!isFinite(date) || date <= 0) date = dates.date;
    if (date > 0) {
      var year = new Date(date).getUTCFullYear();
      if (year < 1990 || year > 2100) date = 0;
    }
    var published = date > 0 ? new Date(date).toISOString() : "";
    var description = util.plain(value.description, 4000);
    var shortDescription = util.plain(value.shortDescription, 280) ||
      util.plain(description, 280);
    var art = util.httpsUrl(value.art, true);
    var small = util.httpsUrl(value.artSmall, true) || art;

    return {
      id: id,
      podcastId: util.id(value.podcastId),
      podcastTitle: util.text(value.podcastTitle, 200),
      podcastAuthor: util.text(value.podcastAuthor, 160),
      title: util.text(value.title, 300) || "Untitled episode",
      description: description,
      shortDescription: shortDescription,
      art: art,
      artSmall: small,
      audio: audio,
      duration: util.integer(value.duration, 0, 604800, 0),
      published: published,
      date: date > 0 ? Math.round(date) : 0,
      explicit: value.explicit === true,
      appleUrl: util.httpsUrl(value.appleUrl, true)
    };
  }

  function normalizePodcast(dto) {
    if (!dto || typeof dto !== "object") return null;
    if (dto.wrapperType === "podcastEpisode" || dto.kind === "podcast-episode") return null;
    var id = util.id(dto.collectionId || dto.trackId);
    if (!id) return null;
    var categories = categoriesOf(dto);
    var category = util.text(dto.primaryGenreName, 60) || categories[0] || "Podcasts";
    var art = artOf(dto, null);

    return storedPodcast({
      id: id,
      title: dto.trackName || dto.collectionName,
      author: dto.artistName,
      description: dto.description || dto.longDescription || dto.shortDescription,
      category: category,
      categories: categories,
      art: art.art,
      artSmall: art.artSmall,
      feed: dto.feedUrl,
      appleUrl: dto.trackViewUrl || dto.collectionViewUrl,
      episodeCount: dto.trackCount,
      explicit: isExplicit(dto)
    });
  }

  function normalizeEpisode(dto, context) {
    if (!dto || typeof dto !== "object") return null;
    if (dto.wrapperType === "track" && dto.kind === "podcast") return null;
    if (dto.wrapperType !== "podcastEpisode" && dto.kind !== "podcast-episode") return null;

    var id = util.id(dto.trackId);
    if (!id) return null;
    var audio = util.httpsUrl(dto.episodeUrl, false);
    if (!audio) return null;

    var info = context || {};
    var art = artOf(dto, info);
    var description = util.plain(dto.description || dto.shortDescription || "", 4000);
    var dates = dateInfo(dto.releaseDate);

    return storedEpisode({
      id: id,
      podcastId: dto.collectionId || info.id || info.podcastId,
      podcastTitle: dto.collectionName || info.title || info.podcastTitle,
      podcastAuthor: dto.artistName || info.author || info.podcastAuthor || "",
      title: dto.trackName,
      description: description,
      shortDescription: dto.shortDescription || description,
      art: art.art,
      artSmall: art.artSmall,
      audio: audio,
      duration: dto.trackTimeMillis ? Math.round(Number(dto.trackTimeMillis) / 1000) : 0,
      published: dates.published,
      date: dates.date,
      explicit: isExplicit(dto),
      appleUrl: dto.trackViewUrl || dto.collectionViewUrl || info.appleUrl
    }, true);
  }

  function dedupeEpisodes(list, limit) {
    if (!Array.isArray(list)) return [];
    var out = [];
    var seen = Object.create(null);
    for (var i = 0; i < list.length; i++) {
      var episode = list[i];
      if (!episode || seen[episode.id]) continue;
      seen[episode.id] = true;
      out.push(episode);
    }
    out.sort(function (a, b) {
      var left = a.date || 0;
      var right = b.date || 0;
      if (left === right) return 0;
      return right - left;
    });
    return limit ? out.slice(0, limit) : out;
  }

  function normalizePodcastList(results, limit) {
    if (!Array.isArray(results)) return [];
    var out = [];
    var seen = Object.create(null);
    for (var i = 0; i < results.length; i++) {
      var podcast = normalizePodcast(results[i]);
      if (!podcast || seen[podcast.id]) continue;
      seen[podcast.id] = true;
      out.push(podcast);
    }
    return limit ? out.slice(0, limit) : out;
  }

  function extractPodcast(results) {
    if (!Array.isArray(results)) return null;
    var i;
    for (i = 0; i < results.length; i++) {
      var item = results[i];
      if (!item || typeof item !== "object") continue;
      if (item.kind === "podcast" || (item.wrapperType === "track" && !item.episodeUrl)) {
        var podcast = normalizePodcast(item);
        if (podcast) return podcast;
      }
    }
    for (i = 0; i < results.length; i++) {
      var episode = results[i];
      if (!episode || typeof episode !== "object" || !episode.collectionId) continue;
      var derived = normalizePodcast({
        collectionId: episode.collectionId,
        collectionName: episode.collectionName,
        artistName: episode.artistName,
        artworkUrl600: episode.artworkUrl600,
        artworkUrl160: episode.artworkUrl160,
        collectionViewUrl: episode.collectionViewUrl,
        feedUrl: episode.feedUrl,
        genres: Array.isArray(episode.genres) ? episode.genres.map(function (genre) {
          return genre && typeof genre === "object" ? genre.name : genre;
        }) : []
      });
      if (derived) return derived;
    }
    return null;
  }

  function validateSeed(raw) {
    if (!raw || typeof raw !== "object") return null;
    if (!Array.isArray(raw.podcasts) || !Array.isArray(raw.categories)) return null;

    var podcasts = [];
    var podcastIds = Object.create(null);
    raw.podcasts.forEach(function (item) {
      var podcast = storedPodcast(item);
      if (!podcast || podcastIds[podcast.id]) return;
      var episodes = [];
      if (Array.isArray(item.episodes)) {
        item.episodes.forEach(function (entry) {
          if (!entry || typeof entry !== "object") return;
          var copy = {
            id: entry.id,
            podcastId: entry.podcastId || podcast.id,
            podcastTitle: entry.podcastTitle || podcast.title,
            podcastAuthor: entry.podcastAuthor || podcast.author,
            title: entry.title,
            description: entry.description,
            shortDescription: entry.shortDescription,
            art: entry.art || podcast.art,
            artSmall: entry.artSmall || podcast.artSmall,
            audio: entry.audio,
            duration: entry.duration,
            published: entry.published,
            date: entry.date,
            explicit: entry.explicit,
            appleUrl: entry.appleUrl
          };
          var episode = storedEpisode(copy, true);
          if (!episode) return;
          episode.podcastId = podcast.id;
          episodes.push(episode);
        });
      }
      podcast.episodes = dedupeEpisodes(episodes, 12);
      podcasts.push(podcast);
      podcastIds[podcast.id] = true;
    });

    if (!podcasts.length) return null;

    var categories = [];
    var categoryIds = Object.create(null);
    raw.categories.forEach(function (item) {
      if (!item || typeof item !== "object") return;
      var id = util.text(item.id, 48).toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "");
      var name = util.text(item.name, 60);
      if (!id || !name || categoryIds[id] || categories.length >= 24) return;
      categoryIds[id] = true;
      categories.push({
        id: id,
        name: name,
        term: util.text(item.term, 80) || name,
        blurb: util.plain(item.blurb, 220)
      });
    });

    var featured = [];
    var featuredSeen = Object.create(null);
    if (Array.isArray(raw.featured)) {
      raw.featured.forEach(function (value) {
        var id = util.id(value);
        if (!id || !podcastIds[id] || featuredSeen[id] || featured.length >= 8) return;
        featuredSeen[id] = true;
        featured.push(id);
      });
    }

    return {
      generatedAt: util.text(raw.generatedAt, 32),
      source: util.text(raw.source, 120),
      featured: featured,
      categories: categories,
      podcasts: podcasts
    };
  }

  class PodcastApi {
    constructor(options) {
      var opts = options || {};
      this._fetch = typeof opts.fetch === "function"
        ? opts.fetch
        : (typeof global.fetch === "function" ? global.fetch.bind(global) : null);
      this._storage = opts.storage || safeStorage(global);
      this._ttlSearch = Number(opts.ttlSearch) > 0 ? Number(opts.ttlSearch) : SEARCH_TTL;
      this._ttlEpisodes = Number(opts.ttlEpisodes) > 0 ? Number(opts.ttlEpisodes) : EPISODES_TTL;
      this._warned = false;
      this._seed = null;
      this._seedPromise = null;
      this._pruneCache();
    }

    _fail(message, name, cause) {
      var error = new Error(message);
      if (name && name !== "Error") error.name = name;
      error.cause = cause || null;
      return error;
    }

    _request(url) {
      var self = this;
      var controller = null;
      var timer = null;

      return Promise.resolve().then(function () {
        if (!self._fetch) {
          throw self._fail("Apple Podcasts is not reachable.", "TypeError");
        }
        if (typeof AbortController !== "function") {
          throw self._fail("Apple Podcasts is not reachable.", "TypeError");
        }
        controller = new AbortController();
        timer = global.setTimeout(function () { controller.abort(); }, REQUEST_TIMEOUT);
        return self._fetch(url, {
          method: "GET",
          mode: "cors",
          credentials: "omit",
          cache: "default",
          redirect: "follow",
          referrerPolicy: "no-referrer",
          signal: controller.signal
        });
      }).then(function (response) {
        if (!response || response.ok === false) {
          if (response && response.status === 404) {
            throw self._fail("Apple Podcasts could not find that podcast.", "Error");
          }
          throw self._fail("Apple Podcasts is not reachable.", "Error");
        }
        return Promise.resolve().then(function () {
          return response.json();
        }).catch(function (error) {
          throw self._fail("Apple Podcasts returned an unexpected response.", "Error", error);
        });
      }).then(function (data) {
        if (!data || typeof data !== "object" || !Array.isArray(data.results)) {
          throw self._fail("Apple Podcasts returned an unexpected response.", "Error");
        }
        return data;
      }).catch(function (error) {
        var isOurs = error && typeof error.message === "string" &&
          error.message.indexOf("Apple Podcasts") === 0;
        if (!isOurs && error && error.name === "AbortError") {
          throw self._fail("Apple Podcasts took too long to respond.", "AbortError", error);
        }
        if (!isOurs && error && error.name === "TypeError") {
          throw self._fail("Apple Podcasts is not reachable.", "TypeError", error);
        }
        if (error instanceof Error) throw error;
        throw self._fail("Apple Podcasts is not reachable.", "Error", error);
      }).finally(function () {
        if (timer) global.clearTimeout(timer);
      });
    }

    _url(path, params) {
      var search = new URLSearchParams();
      Object.keys(params).forEach(function (key) {
        var value = params[key];
        if (value !== undefined && value !== null && value !== "") {
          search.set(key, String(value));
        }
      });
      return API_ORIGIN + path + "?" + search.toString();
    }

    _cacheKey(kind, parts) {
      return CACHE_PREFIX + kind + ":" + parts.join(":");
    }

    _cacheGet(key, ttl) {
      var store = this._storage;
      if (!store) return null;
      var raw;
      try { raw = store.getItem(key); } catch (error) { return null; }
      if (!raw) return null;
      try {
        var row = JSON.parse(raw);
        var at = row ? Number(row.t) : NaN;
        var age = Date.now() - at;
        if (!row || !Object.prototype.hasOwnProperty.call(row, "v") ||
            !isFinite(at) || at <= 0 || !isFinite(age) || age < 0 || age > ttl) {
          return null;
        }
        return row.v;
      } catch (error) {
        this._removeKey(key);
        return null;
      }
    }

    _cacheSet(key, value) {
      var store = this._storage;
      if (!store) {
        this._warnCache();
        return;
      }
      var payload = JSON.stringify({ t: Date.now(), v: compactCache(value) });
      try {
        this._pruneCache(false, payload.length + key.length);
        store.setItem(key, payload);
      } catch (error) {
        /* Quota or private-mode failure: evict the oldest entries and retry
           once, so a full cache cannot silently stop the app from remembering
           new results. */
        try {
          this._pruneCache(true, payload.length + key.length);
          store.setItem(key, payload);
        } catch (retryError) {
          this._warnCache();
          return;
        }
      }
      this._pruneCache(false, 0);
    }

    _removeKey(key) {
      if (!this._storage) return;
      try { this._storage.removeItem(key); } catch (error) {}
    }

    _pruneCache(force, reserveBytes) {
      var store = this._storage;
      if (!store) return;
      var entries = [];
      var totalBytes = 0;
      try {
        for (var i = store.length - 1; i >= 0; i--) {
          var key = store.key(i);
          if (!key || key.indexOf(CACHE_PREFIX) !== 0) continue;
          var raw = null;
          try { raw = store.getItem(key); } catch (error) { raw = null; }
          var row = null;
          try { row = raw ? JSON.parse(raw) : null; } catch (error) { row = null; }
          var at = row ? Number(row.t) : NaN;
          if (!row || !Object.prototype.hasOwnProperty.call(row, "v") ||
              !isFinite(at) || at <= 0 || at > Date.now() + 60000) {
            this._removeKey(key);
            continue;
          }
          var bytes = (key.length + (raw ? raw.length : 0)) * 2;
          totalBytes += bytes;
          entries.push({ key: key, at: at, bytes: bytes });
        }
        var targetCount = force ? Math.max(4, Math.floor(CACHE_MAX_ENTRIES * 0.55))
          : CACHE_MAX_ENTRIES;
        var targetBytes = force ? Math.floor(CACHE_BYTE_LIMIT * 0.6) : CACHE_BYTE_LIMIT;
        entries.sort(function (a, b) { return a.at - b.at; });
        while (entries.length > targetCount ||
               totalBytes + (reserveBytes || 0) > targetBytes) {
          if (!entries.length) break;
          var oldest = entries.shift();
          this._removeKey(oldest.key);
          totalBytes -= oldest.bytes;
        }
      } catch (error) {}
    }

    _warnCache() {
      if (this._warned) return;
      this._warned = true;
      try {
        if (global.console && typeof global.console.warn === "function") {
          global.console.warn("MUZIC podcast cache is unavailable; results will not be remembered.");
        }
      } catch (error) {}
    }

    async searchShows(term, opts) {
      var options = opts || {};
      var query = util.text(term, 200);
      if (!query) return { podcasts: [], cached: false };
      var limit = util.limit(options.limit, 24, 200);
      var country = util.country(options.country);
      var key = this._cacheKey("search", [
        country,
        limit,
        encodeURIComponent(query.toLowerCase())
      ]);

      if (!options.force) {
        var cached = this._cacheGet(key, this._ttlSearch);
        if (cached && Array.isArray(cached.podcasts)) {
          if (cached.podcasts.length && !cached.podcasts.some(function (item) {
            return !!storedPodcast(item);
          })) {
            /* Treat a cache entry full of invalid rows as a miss. */
          } else {
            var cachedList = [];
            var cachedSeen = Object.create(null);
            cached.podcasts.forEach(function (item) {
              var podcast = storedPodcast(item);
              if (!podcast || cachedSeen[podcast.id] || cachedList.length >= limit) return;
              cachedSeen[podcast.id] = true;
              cachedList.push(podcast);
            });
            return { podcasts: cachedList, cached: true };
          }
        }
      }

      var url = this._url("/search", {
        term: query,
        media: "podcast",
        entity: "podcast",
        limit: limit,
        country: country
      });
      var data = await this._request(url);
      var podcasts = normalizePodcastList(data.results, limit);
      this._cacheSet(key, { podcasts: podcasts });
      return { podcasts: podcasts, cached: false };
    }

    async searchEpisodes(term, opts) {
      var options = opts || {};
      var query = util.text(term, 200);
      if (!query) return { episodes: [], cached: false };
      var limit = util.limit(options.limit, 24, 200);
      var country = util.country(options.country);
      var key = this._cacheKey("episodes", [
        country,
        limit,
        encodeURIComponent(query.toLowerCase())
      ]);

      if (!options.force) {
        var cached = this._cacheGet(key, this._ttlEpisodes);
        if (cached && Array.isArray(cached.episodes)) {
          if (cached.episodes.length && !cached.episodes.some(function (item) {
            return !!storedEpisode(item, true);
          })) {
            /* Invalid cache: fall through to the network. */
          } else {
            var cachedList = [];
            var cachedSeen = Object.create(null);
            cached.episodes.forEach(function (item) {
              var episode = storedEpisode(item, true);
              if (!episode || cachedSeen[episode.id] || cachedList.length >= limit) return;
              cachedSeen[episode.id] = true;
              cachedList.push(episode);
            });
            cachedList = dedupeEpisodes(cachedList, limit);
            return { episodes: cachedList, cached: true };
          }
        }
      }

      var url = this._url("/search", {
        term: query,
        media: "podcast",
        entity: "podcastEpisode",
        limit: limit,
        country: country
      });
      var data = await this._request(url);
      var episodes = [];
      data.results.forEach(function (item) {
        var episode = normalizeEpisode(item, {});
        if (episode) episodes.push(episode);
      });
      episodes = dedupeEpisodes(episodes, limit);
      this._cacheSet(key, { episodes: episodes });
      return { episodes: episodes, cached: false };
    }

    async searchAll(term, opts) {
      var shows = this.searchShows(term, opts).then(
        function (result) { return { ok: true, result: result }; },
        function (error) { return { ok: false, error: error }; }
      );
      var episodes = this.searchEpisodes(term, opts).then(
        function (result) { return { ok: true, result: result }; },
        function (error) { return { ok: false, error: error }; }
      );
      var both = await Promise.all([shows, episodes]);

      if (!both[0].ok && !both[1].ok) throw both[0].error;
      var podcastList = both[0].ok ? both[0].result.podcasts : [];
      var episodeList = both[1].ok ? both[1].result.episodes : [];
      var cached;
      if (both[0].ok && both[1].ok) {
        cached = both[0].result.cached && both[1].result.cached;
      } else if (both[0].ok) {
        cached = both[0].result.cached;
      } else {
        cached = both[1].result.cached;
      }
      return {
        podcasts: podcastList,
        episodes: episodeList,
        cached: !!cached
      };
    }

    async episodes(showId, opts) {
      var options = opts || {};
      var id = util.id(showId);
      if (!id) return { podcast: null, episodes: [], cached: false };
      var limit = util.limit(options.limit, 60, 200);
      var country = util.country(options.country);
      var key = this._cacheKey("lookup", [country, limit, id]);

      if (!options.force) {
        var cached = this._cacheGet(key, this._ttlEpisodes);
        if (cached && Array.isArray(cached.episodes)) {
          if (cached.episodes.length && !cached.episodes.some(function (item) {
            return !!storedEpisode(item, true);
          })) {
            /* Invalid cache: fall through. */
          } else {
            var cachedEpisodes = [];
            var cachedSeen = Object.create(null);
            cached.episodes.forEach(function (item) {
              var episode = storedEpisode(item, true);
              if (!episode || cachedSeen[episode.id]) return;
              cachedSeen[episode.id] = true;
              cachedEpisodes.push(episode);
            });
            cachedEpisodes = dedupeEpisodes(cachedEpisodes, limit);
            return {
              podcast: storedPodcast(cached.podcast),
              episodes: cachedEpisodes,
              cached: true
            };
          }
        }
      }

      var url = this._url("/lookup", {
        id: id,
        entity: "podcastEpisode",
        limit: limit,
        country: country
      });
      var data = await this._request(url);
      var podcast = extractPodcast(data.results);
      var context = podcast || {};
      var episodes = [];
      data.results.forEach(function (item) {
        var episode = normalizeEpisode(item, context);
        if (episode) episodes.push(episode);
      });
      episodes = dedupeEpisodes(episodes, limit);
      this._cacheSet(key, { podcast: podcast, episodes: episodes });
      return { podcast: podcast, episodes: episodes, cached: false };
    }

    async podcast(showId, opts) {
      var options = opts || {};
      var id = util.id(showId);
      if (!id) return null;
      var country = util.country(options.country);
      var key = this._cacheKey("podcast", [country, id]);

      if (!options.force) {
        var cached = this._cacheGet(key, this._ttlEpisodes);
        var cachedPodcast = cached ? storedPodcast(cached.podcast) : null;
        if (cachedPodcast) return cachedPodcast;
      }

      var url = this._url("/lookup", {
        id: id,
        entity: "podcastEpisode",
        limit: 1,
        country: country
      });
      var data = await this._request(url);
      var podcast = extractPodcast(data.results);
      this._cacheSet(key, { podcast: podcast });
      return podcast;
    }

    loadSeed() {
      var self = this;
      if (this._seed) return Promise.resolve(this._seed);
      if (this._seedPromise) return this._seedPromise;

      this._seedPromise = this._fetchSeed().then(function (seed) {
        self._seedPromise = null;
        if (seed) self._seed = seed;
        return seed;
      }, function () {
        self._seedPromise = null;
        return null;
      });
      return this._seedPromise;
    }

    _fetchSeed() {
      var self = this;
      var controller = null;
      var timer = null;

      return Promise.resolve().then(function () {
        if (!self._fetch) {
          throw self._fail("Podcast library is unavailable.", "TypeError");
        }
        if (typeof AbortController !== "function") {
          throw self._fail("Podcast library is unavailable.", "TypeError");
        }
        controller = new AbortController();
        timer = global.setTimeout(function () { controller.abort(); }, REQUEST_TIMEOUT);
        return self._fetch("assets/podcast/podcast-seed.json", {
          method: "GET",
          mode: "cors",
          credentials: "omit",
          cache: "default",
          redirect: "follow",
          referrerPolicy: "no-referrer",
          signal: controller.signal
        });
      }).then(function (response) {
        if (!response || response.ok === false) {
          throw self._fail("Podcast library is unavailable.", "Error");
        }
        return response.json();
      }).then(function (raw) {
        var seed = validateSeed(raw);
        if (!seed) throw self._fail("Podcast library is unavailable.", "Error");
        return seed;
      }).catch(function () {
        return null;
      }).finally(function () {
        if (timer) global.clearTimeout(timer);
      });
    }

    seedSync() {
      return this._seed || null;
    }

    clearCache() {
      var store = this._storage;
      if (!store) return;
      var remove = [];
      try {
        for (var i = store.length - 1; i >= 0; i--) {
          var key = store.key(i);
          if (key && key.indexOf("muzic-podcast-api:") === 0) remove.push(key);
        }
      } catch (error) {
        return;
      }
      remove.forEach(function (key) {
        try { store.removeItem(key); } catch (error) {}
      });
    }
  }

  /* Cached lookups can hold up to 120 episode descriptions. Keep the local
     copy small enough that a dozen different shows cannot exhaust the origin's
     storage quota; the live response still carries the full notes. */
  function compactCache(value) {
    if (Array.isArray(value)) return value.map(compactCache);
    if (!value || typeof value !== "object") return value;
    var out = {};
    Object.keys(value).forEach(function (key) {
      var item = value[key];
      if (key === "description" && typeof item === "string") {
        out[key] = item.slice(0, CACHE_DESCRIPTION_LIMIT);
      } else if (key === "shortDescription" && typeof item === "string") {
        out[key] = item.slice(0, CACHE_SHORT_DESCRIPTION_LIMIT);
      } else if (item && typeof item === "object") {
        out[key] = compactCache(item);
      } else {
        out[key] = item;
      }
    });
    return out;
  }

  function safeStorage(scope) {
    try {
      var store = scope.localStorage;
      var test = "__muzic_podcast_api_test__";
      store.setItem(test, "1");
      store.removeItem(test);
      return store;
    } catch (error) {
      return null;
    }
  }

  Muzic.PodcastApi = PodcastApi;
})(window);
