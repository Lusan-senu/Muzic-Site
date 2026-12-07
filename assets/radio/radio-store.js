/* MUZIC live radio — local persistence.
   Favourites, recently played stations and small directory responses live in
   localStorage. Streams are never stored; a snapshot is a plain, validated
   object so a corrupted or hand-edited entry cannot inject markup or a
   javascript: URL into the page. */
(function (global) {
  "use strict";

  var Muzic = global.Muzic = global.Muzic || {};
  var util = Muzic.RadioUtil;
  if (!util) return;

  var PREFIX = "muzic-radio-v1:";
  var CACHE_PREFIX = PREFIX + "cache:";
  var FAVOURITES_KEY = PREFIX + "favourites";
  var RECENTS_KEY = PREFIX + "recents";
  var FAVOURITES_LIMIT = 300;
  var RECENTS_LIMIT = 40;
  /* Directory snapshots are safe to show long after their short freshness TTL.
     Keep them for a month, then drop them so localStorage stays bounded. */
  var STALE_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

  function storage() {
    try {
      var test = "__muzic_radio_test__";
      global.localStorage.setItem(test, "1");
      global.localStorage.removeItem(test);
      return global.localStorage;
    } catch (error) {
      return null;
    }
  }

  function readJson(key) {
    var store = storage();
    if (!store) return null;
    try {
      var raw = store.getItem(key);
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" ? parsed : null;
    } catch (error) {
      return null;
    }
  }

  function writeJson(key, value) {
    var store = storage();
    if (!store) return false;
    try {
      store.setItem(key, JSON.stringify(value));
      return true;
    } catch (error) {
      /* Quota or private mode: the live directory still works, it just will
         not be remembered. */
      return false;
    }
  }

  function cleanTags(value) {
    if (!Array.isArray(value)) return [];
    var seen = Object.create(null);
    var tags = [];
    value.forEach(function (tag) {
      var clean = util.text(tag, 48);
      var key = clean.toLowerCase();
      if (!clean || seen[key] || tags.length >= 12) return;
      seen[key] = true;
      tags.push(clean);
    });
    return tags;
  }

  function snapshot(value) {
    if (!value || typeof value !== "object") return null;
    var id = util.uuid(value.id);
    var stream = util.httpUrl(value.stream || value.streamOriginal);
    if (!id || !stream) return null;

    var lat = Number(value.lat);
    var lon = Number(value.lon);
    var hasGeo = isFinite(lat) && isFinite(lon) &&
      Math.abs(lat) <= 90 && Math.abs(lon) <= 180 &&
      !(lat === 0 && lon === 0);

    return {
      id: id,
      name: util.text(value.name, 180) || "Unknown station",
      stream: stream,
      streamOriginal: util.httpUrl(value.streamOriginal) || stream,
      homepage: util.httpUrl(value.homepage),
      favicon: util.httpUrl(value.favicon),
      tags: cleanTags(value.tags),
      countryCode: util.text(value.countryCode, 2).toUpperCase(),
      countryName: util.text(value.countryName, 80),
      state: util.text(value.state, 80),
      language: util.text(value.language, 60),
      codec: util.text(value.codec, 20).toUpperCase(),
      bitrate: util.number(value.bitrate, 0, 10000),
      hls: !!value.hls,
      votes: util.number(value.votes, 0, 100000000),
      clicks: util.number(value.clicks, 0, 100000000),
      online: value.online !== false,
      lat: hasGeo ? lat : null,
      lon: hasGeo ? lon : null
    };
  }

  function snapshotList(value, limit) {
    if (!Array.isArray(value)) return [];
    var out = [];
    var seen = Object.create(null);
    value.forEach(function (entry) {
      var clean = snapshot(entry);
      if (!clean || seen[clean.id] || out.length >= limit) return;
      seen[clean.id] = true;
      out.push(clean);
    });
    return out;
  }

  function cacheEntry(name, maxAgeMs) {
    var row = readJson(CACHE_PREFIX + name);
    if (!row || !Object.prototype.hasOwnProperty.call(row, "data")) return null;
    var at = Number(row.at);
    var age = Date.now() - at;
    if (!isFinite(at) || at <= 0 || !isFinite(age) || age < 0 || age > maxAgeMs) return null;
    return { data: row.data, age: age, at: at };
  }

  /* Drop malformed, future-dated or month-old snapshots once per page load.
     A bad entry can therefore never accumulate forever or crash a reader. */
  function pruneCaches() {
    var store = storage();
    if (!store) return;
    var remove = [];
    try {
      for (var i = 0; i < store.length; i++) {
        var key = store.key(i);
        if (!key || key.indexOf(CACHE_PREFIX) !== 0) continue;
        var row = readJson(key);
        var at = row ? Number(row.at) : NaN;
        var age = Date.now() - at;
        if (!row || !Object.prototype.hasOwnProperty.call(row, "data") ||
            !isFinite(at) || at <= 0 || !isFinite(age) || age < 0 || age > STALE_MAX_AGE_MS) {
          remove.push(key);
        }
      }
      remove.forEach(function (key) {
        try { store.removeItem(key); } catch (error) {}
      });
    } catch (error) {}
  }

  class RadioStore {
    constructor() {
      this._favourites = snapshotList(readJson(FAVOURITES_KEY), FAVOURITES_LIMIT);
      this._recents = snapshotList(readJson(RECENTS_KEY), RECENTS_LIMIT);
      this._favouriteIds = new Set(this._favourites.map(function (station) { return station.id; }));
      pruneCaches();
    }

    favourites() {
      return this._favourites.slice();
    }

    favouriteIds() {
      return new Set(this._favouriteIds);
    }

    isFavourite(id) {
      return this._favouriteIds.has(id);
    }

    toggleFavourite(station) {
      var clean = snapshot(station);
      if (!clean) return false;
      if (this._favouriteIds.has(clean.id)) {
        this._favouriteIds.delete(clean.id);
        this._favourites = this._favourites.filter(function (entry) {
          return entry.id !== clean.id;
        });
        this._saveFavourites();
        return false;
      }
      this._favouriteIds.add(clean.id);
      this._favourites = [clean].concat(this._favourites.filter(function (entry) {
        return entry.id !== clean.id;
      })).slice(0, FAVOURITES_LIMIT);
      this._saveFavourites();
      return true;
    }

    _saveFavourites() {
      writeJson(FAVOURITES_KEY, this._favourites);
    }

    recents() {
      return this._recents.slice();
    }

    addRecent(station) {
      var clean = snapshot(station);
      if (!clean) return;
      this._recents = [clean].concat(this._recents.filter(function (entry) {
        return entry.id !== clean.id;
      })).slice(0, RECENTS_LIMIT);
      writeJson(RECENTS_KEY, this._recents);
    }

    clearHistory() {
      this._recents = [];
      try {
        var store = storage();
        if (store) store.removeItem(RECENTS_KEY);
      } catch (error) {}
    }

    cachedEntry(name, maxAgeMs) {
      var limit = Number(maxAgeMs);
      if (!isFinite(limit) || limit <= 0) limit = STALE_MAX_AGE_MS;
      return cacheEntry(name, Math.min(limit, STALE_MAX_AGE_MS));
    }

    cached(name, maxAgeMs) {
      var entry = this.cachedEntry(name, maxAgeMs);
      return entry ? entry.data : null;
    }

    cachedStale(name, maxAgeMs) {
      var limit = Number(maxAgeMs);
      if (!isFinite(limit) || limit <= 0) limit = STALE_MAX_AGE_MS;
      return this.cached(name, Math.min(limit, STALE_MAX_AGE_MS));
    }

    cache(name, data) {
      writeJson(CACHE_PREFIX + name, { at: Date.now(), data: data });
    }
  }

  Muzic.RadioStore = RadioStore;
  Muzic.RadioUtil.snapshot = snapshot;
})(window);
