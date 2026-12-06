/* MUZIC live radio — Radio Browser client.
   Public directory, no account and no key. Requests go straight from the
   browser to a Radio Browser mirror over HTTPS and are retried on another
   mirror if one is unreachable. Everything the directory returns is treated
   as untrusted text: URLs are parsed and restricted to http(s), numbers are
   clamped, and the page controller renders with textContent only. */
(function (global) {
  "use strict";

  var Muzic = global.Muzic = global.Muzic || {};

  var MIRROR_KEY = "muzic-radio-mirror";
  var DEFAULT_MIRRORS = [
    "https://all.api.radio-browser.info",
    "https://de1.api.radio-browser.info",
    "https://de2.api.radio-browser.info"
  ];
  var MAX_TAG_LENGTH = 48;
  var MAX_NAME_LENGTH = 180;

  var util = Muzic.RadioUtil = {
    text: function (value, limit) {
      var text = typeof value === "string" ? value.trim() : "";
      return limit ? text.slice(0, limit) : text;
    },

    number: function (value, min, max) {
      var number = Number(value);
      if (!isFinite(number)) return min;
      return Math.max(min, Math.min(max, Math.round(number)));
    },

    httpUrl: function (value) {
      var text = util.text(value);
      if (!text) return "";
      try {
        var url = new URL(text);
        if (url.protocol !== "http:" && url.protocol !== "https:") return "";
        if (!url.hostname || url.username || url.password) return "";
        return url.href;
      } catch (error) {
        return "";
      }
    },

    /* On an HTTPS page browsers block mixed-content audio and images. Upgrade
       player-supplied URLs where possible; the caller still keeps the original
       so it can explain why an HTTP-only station will not play. */
    upgradedUrl: function (value, securePage) {
      var url = util.httpUrl(value);
      if (!url) return "";
      if (!securePage || url.indexOf("http://") !== 0) return url;
      return "https://" + url.slice(7);
    },

    place: function (station) {
      if (!station) return "";
      var parts = [];
      if (station.state) parts.push(station.state);
      parts.push(station.countryName || station.countryCode);
      return parts.filter(Boolean).join(", ");
    },

    host: function (url) {
      try { return new URL(url).hostname.replace(/^www\./i, ""); } catch (error) { return ""; }
    },

    uuid: function (value) {
      var text = util.text(value);
      return /^[A-Za-z0-9-]{1,64}$/.test(text) ? text : "";
    }
  };

  function RadioError(message, cause) {
    this.name = "RadioError";
    this.message = message || "The radio directory is unavailable.";
    this.cause = cause || null;
    if (Error.captureStackTrace) Error.captureStackTrace(this, RadioError);
  }
  RadioError.prototype = Object.create(Error.prototype);
  RadioError.prototype.constructor = RadioError;

  function normalize(dto) {
    if (!dto || typeof dto !== "object") return null;
    var id = util.uuid(dto.stationuuid);
    if (!id) return null;

    var original = util.httpUrl(dto.url_resolved) || util.httpUrl(dto.url);
    if (!original) return null;

    var tags = [];
    var seen = Object.create(null);
    util.text(dto.tags, 600).split(",").forEach(function (tag) {
      var clean = util.text(tag, MAX_TAG_LENGTH);
      var key = clean.toLowerCase();
      if (!clean || seen[key] || tags.length >= 12) return;
      seen[key] = true;
      tags.push(clean);
    });

    var lat = Number(dto.geo_lat);
    var lon = Number(dto.geo_long);
    var hasGeo = isFinite(lat) && isFinite(lon) &&
      Math.abs(lat) <= 90 && Math.abs(lon) <= 180 &&
      !(lat === 0 && lon === 0);

    return {
      id: id,
      name: util.text(dto.name, MAX_NAME_LENGTH) || "Unknown station",
      stream: original,
      streamOriginal: original,
      homepage: util.httpUrl(dto.homepage),
      favicon: util.httpUrl(dto.favicon),
      tags: tags,
      countryCode: util.text(dto.countrycode, 2).toUpperCase(),
      countryName: util.text(dto.country, 80),
      state: util.text(dto.state, 80),
      language: util.text(dto.language, 60),
      codec: util.text(dto.codec, 20).toUpperCase(),
      bitrate: util.number(dto.bitrate, 0, 10000),
      hls: Number(dto.hls) === 1,
      votes: util.number(dto.votes, 0, 100000000),
      clicks: util.number(dto.clickcount, 0, 100000000),
      online: Number(dto.lastcheckok) === 0 ? false : true,
      lat: hasGeo ? lat : null,
      lon: hasGeo ? lon : null
    };
  }

  function normalizeList(list) {
    if (!Array.isArray(list)) return [];
    var out = [];
    var seen = Object.create(null);
    for (var i = 0; i < list.length; i++) {
      var station = normalize(list[i]);
      if (!station || seen[station.id]) continue;
      seen[station.id] = true;
      out.push(station);
    }
    return out;
  }

  class RadioApi {
    constructor() {
      this.base = "";
      this._mirrors = null;
      this._clicked = Object.create(null);
      this._securePage = global.location.protocol === "https:";
      this._lastMirror = "";
      try { this._lastMirror = localStorage.getItem(MIRROR_KEY) || ""; } catch (error) {}
      if (this._lastMirror && !this._isMirror(this._lastMirror)) this._lastMirror = "";
    }

    _isMirror(value) {
      try {
        var url = new URL(value);
        return url.protocol === "https:" && /^[a-z0-9-]+\.api\.radio-browser\.info$/i.test(url.hostname);
      } catch (error) {
        return false;
      }
    }

    _candidates() {
      var list = [];
      if (this._lastMirror) list.push(this._lastMirror);
      if (this.base) list.push(this.base);
      if (this._mirrors) list = list.concat(this._mirrors);
      list = list.concat(DEFAULT_MIRRORS);
      var seen = Object.create(null);
      return list.filter(function (base) {
        if (!base || seen[base] || !/^https:\/\/[a-z0-9-]+\.api\.radio-browser\.info$/i.test(base)) return false;
        seen[base] = true;
        return true;
      });
    }

    async _discoverMirrors() {
      var saved = this._mirrors;
      if (saved) return saved;
      try {
        var response = await this._fetchRaw("https://all.api.radio-browser.info/json/servers", 7000);
        var rows = await response.json();
        var names = [];
        if (Array.isArray(rows)) {
          rows.forEach(function (row) {
            var name = row && typeof row.name === "string" ? row.name.trim() : "";
            if (/^[a-z0-9-]+\.api\.radio-browser\.info$/i.test(name)) names.push("https://" + name);
          });
        }
        var seen = Object.create(null);
        this._mirrors = names.filter(function (name) {
          if (seen[name]) return false;
          seen[name] = true;
          return true;
        });
        if (this._mirrors.length) return this._mirrors;
      } catch (error) { /* use the fixed mirrors */ }
      this._mirrors = DEFAULT_MIRRORS.slice();
      return this._mirrors;
    }

    _fetchRaw(url, timeout) {
      var controller = new AbortController();
      var timer = global.setTimeout(function () { controller.abort(); }, timeout || 14000);
      return global.fetch(url, {
        method: "GET",
        mode: "cors",
        credentials: "omit",
        cache: "default",
        redirect: "follow",
        referrerPolicy: "no-referrer",
        signal: controller.signal
      }).finally(function () { global.clearTimeout(timer); });
    }

    async _get(path, params, options) {
      var settings = options || {};
      var query = "";
      if (params) {
        var search = new URLSearchParams();
        Object.keys(params).forEach(function (key) {
          var value = params[key];
          if (value !== undefined && value !== null && value !== "") search.set(key, String(value));
        });
        query = "?" + search.toString();
      }

      var bases = this._candidates();
      var lastError = null;
      for (var attempt = 0; attempt < bases.length; attempt++) {
        var base = bases[attempt];
        try {
          var response = await this._fetchRaw(base + path + query, settings.timeout || 14000);
          if (!response.ok) throw new Error("HTTP " + response.status);
          var data = await response.json();
          this.base = base;
          this._lastMirror = base;
          try { localStorage.setItem(MIRROR_KEY, base); } catch (error) {}
          return data;
        } catch (error) {
          lastError = error;
          if (this._lastMirror === base) this._lastMirror = "";
          if (this.base === base) this.base = "";
        }
      }

      /* Every fixed mirror failed. Ask the directory for its current server
         list once and try whatever it reports. */
      var mirrors = await this._discoverMirrors();
      for (var i = 0; i < mirrors.length; i++) {
        var mirror = mirrors[i];
        try {
          var fresh = await this._fetchRaw(mirror + path + query, settings.timeout || 14000);
          if (!fresh.ok) throw new Error("HTTP " + fresh.status);
          var payload = await fresh.json();
          this.base = mirror;
          this._lastMirror = mirror;
          return payload;
        } catch (error) {
          lastError = error;
        }
      }

      throw new RadioError(
        "The radio directory could not be reached. Check your connection and try again.",
        lastError
      );
    }

    requireSecureStream(station) {
      if (!station) return "";
      return util.upgradedUrl(station.stream, this._securePage);
    }

    async popular(limit) {
      var count = Math.max(1, Math.min(100, Number(limit) || 24));
      var rows = await this._get("/json/stations/topclick/" + count, null, { timeout: 14000 });
      return normalizeList(rows).slice(0, count);
    }

    async globeStations(limit) {
      var count = Math.max(100, Math.min(2000, Number(limit) || 700));
      var rows = await this._get("/json/stations/search", {
        has_geo_info: "true",
        hidebroken: "true",
        order: "clickcount",
        reverse: "true",
        limit: count
      }, { timeout: 22000 });
      return normalizeList(rows).filter(function (station) {
        return station.lat !== null && station.lon !== null;
      });
    }

    async search(filters, options) {
      var settings = options || {};
      var limit = Math.max(1, Math.min(250, Number(settings.limit) || 100));
      var offset = Math.max(0, Number(settings.offset) || 0);
      var sort = filters.sort || "popular";
      var params = {
        hidebroken: filters.onlyOnline ? "true" : "false",
        order: sort === "name" ? "name" : (sort === "votes" ? "votes" : "clickcount"),
        reverse: sort === "name" ? "false" : "true",
        limit: limit,
        offset: offset
      };
      if (filters.query) params.name = filters.query;
      if (filters.countryCode) params.countrycode = filters.countryCode;
      if (filters.tag) params.tag = filters.tag;
      if (filters.language) params.language = filters.language;
      if (filters.codec) params.codec = filters.codec;
      if (filters.minBitrate > 0) params.bitrateMin = String(filters.minBitrate);
      if (filters.onlyHttps) params.is_https = "true";
      var rows = await this._get("/json/stations/search", params, { timeout: 18000 });
      return normalizeList(rows).filter(function (station) {
        return !filters.onlyOnline || station.online;
      });
    }

    async station(uuid) {
      var id = util.uuid(uuid);
      if (!id) return null;
      var rows = await this._get("/json/stations/byuuid", { uuids: id }, { timeout: 12000 });
      var list = normalizeList(rows);
      return list.length ? list[0] : null;
    }

    async tags(limit) {
      var rows = await this._get("/json/tags", {
        order: "stationcount",
        reverse: "true",
        hidebroken: "true",
        limit: Math.max(1, Math.min(500, Number(limit) || 180))
      }, { timeout: 16000 });
      if (!Array.isArray(rows)) return [];
      var out = [];
      var seen = Object.create(null);
      rows.forEach(function (row) {
        var name = util.text(row && row.name, 60);
        var key = name.toLowerCase();
        if (!name || seen[key]) return;
        seen[key] = true;
        out.push({ name: name, count: util.number(row.stationcount, 0, 100000) });
      });
      out.sort(function (a, b) { return b.count - a.count; });
      return out;
    }

    async countries(limit) {
      var rows = await this._get("/json/countries", {
        order: "stationcount",
        reverse: "true",
        hidebroken: "true",
        limit: Math.max(1, Math.min(500, Number(limit) || 160))
      }, { timeout: 16000 });
      if (!Array.isArray(rows)) return [];
      var out = [];
      var seen = Object.create(null);
      rows.forEach(function (row) {
        var code = util.text(row && row.iso_3166_1, 2).toUpperCase();
        if (!code || seen[code]) return;
        seen[code] = true;
        out.push({
          code: code,
          name: util.text(row.name, 80) || code,
          count: util.number(row.stationcount, 0, 100000)
        });
      });
      out.sort(function (a, b) { return b.count - a.count; });
      return out;
    }

    async languages(limit) {
      var rows = await this._get("/json/languages", {
        order: "stationcount",
        reverse: "true",
        hidebroken: "true",
        limit: Math.max(1, Math.min(500, Number(limit) || 120))
      }, { timeout: 16000 });
      if (!Array.isArray(rows)) return [];
      var out = [];
      var seen = Object.create(null);
      rows.forEach(function (row) {
        var name = util.text(row && row.name, 60);
        var key = name.toLowerCase();
        if (!name || seen[key]) return;
        seen[key] = true;
        out.push({ name: name, count: util.number(row.stationcount, 0, 100000) });
      });
      out.sort(function (a, b) { return b.count - a.count; });
      return out;
    }

    async stats() {
      var row = await this._get("/json/stats", null, { timeout: 9000 });
      if (!row || typeof row !== "object") return null;
      return {
        stations: util.number(row.stations, 0, 10000000),
        countries: util.number(row.countries, 0, 10000)
      };
    }

    /* Fire-and-forget play accounting, once per station per page session. The
       directory only records the UUID; no visitor identifier is sent. */
    recordClick(uuid) {
      var id = util.uuid(uuid);
      if (!id || this._clicked[id]) return;
      this._clicked[id] = true;
      var bases = this._candidates();
      if (!bases.length) return;
      var url = bases[0] + "/json/url/" + encodeURIComponent(id);
      global.fetch(url, {
        mode: "cors",
        credentials: "omit",
        referrerPolicy: "no-referrer",
        keepalive: true
      }).catch(function () {
        delete this._clicked[id];
      }.bind(this));
    }
  }

  RadioApi.prototype.normalize = normalize;
  Muzic.RadioApi = RadioApi;
  Muzic.RadioError = RadioError;
})(window);
