/* MUZIC podcasts — local-first library.
   Follows, likes, the play queue, progress, settings and listening stats live
   in localStorage under one namespace. Every read is re-validated, every
   getter returns a clone, and a corrupted or hand-edited entry is treated as
   missing rather than trusted. Storage is best-effort: if the browser refuses
   to persist, the in-memory state still works for this page session. */
(function (global) {
  "use strict";

  var Muzic = global.Muzic = global.Muzic || {};

  var PREFIX = "muzic-podcast:v1:";
  var KEYS = {
    follows: PREFIX + "FOLLOWS",
    liked: PREFIX + "LIKED",
    queue: PREFIX + "QUEUE",
    history: PREFIX + "HISTORY",
    player: PREFIX + "PLAYER",
    settings: PREFIX + "SETTINGS",
    stats: PREFIX + "STATS",
    searches: PREFIX + "SEARCHES",
    playlists: PREFIX + "PLAYLISTS"
  };
  var FOLLOW_LIMIT = 200;
  var LIKED_LIMIT = 500;
  var QUEUE_LIMIT = 100;
  var HISTORY_LIMIT = 120;
  var SEARCH_LIMIT = 8;
  var PLAYLIST_LIMIT = 24;
  var PLAYLIST_EPISODE_LIMIT = 120;
  var PLAYLIST_NAME_LIMIT = 60;
  var SESSION_GAP_MS = 30 * 60 * 1000;
  var DEFAULT_SETTINGS = {
    skipForward: 30,
    skipBack: 15,
    rate: 1,
    autoplayNext: true,
    volume: 0.9,
    muted: false,
    sleepFade: 10
  };

  function text(value, limit) {
    var out = typeof value === "string" ? value.trim() : "";
    out = out.replace(/\u0000/g, "")
      .replace(/[\u202A-\u202E\u2066-\u2069]/g, "");
    return limit ? out.slice(0, limit) : out;
  }

  function description(value, limit) {
    var out = typeof value === "string" ? value : "";
    if (limit) out = out.slice(0, Math.max(limit * 8, 4096));
    out = out.replace(/\u0000/g, "")
      .replace(/[\u202A-\u202E\u2066-\u2069]/g, "")
      .replace(/\r\n?/g, "\n")
      .replace(/[\u0008\u000b\u000c\u000e-\u001f]/g, " ")
      .replace(/[ \t\f\v]+/g, " ")
      .trim();
    return limit ? out.slice(0, limit).trim() : out;
  }

  function idString(value) {
    var id = typeof value === "number" && isFinite(value)
      ? String(value)
      : text(value, 80);
    return /^[A-Za-z0-9_-]{1,80}$/.test(id) ? id : "";
  }

  function number(value, min, max, fallback) {
    var out = Number(value);
    if (!isFinite(out)) return fallback === undefined ? min : fallback;
    return Math.max(min, Math.min(max, out));
  }

  function integer(value, min, max, fallback) {
    var out = Number(value);
    if (!isFinite(out)) return fallback === undefined ? min : fallback;
    return Math.round(Math.max(min, Math.min(max, out)));
  }

  function httpsUrl(value, upgrade) {
    var raw = text(value, 2048);
    if (!raw) return "";
    try {
      var url = new URL(raw);
      if (url.protocol === "http:" && upgrade) url.protocol = "https:";
      if (url.protocol !== "https:") return "";
      if (!url.hostname || url.username || url.password) return "";
      return url.href;
    } catch (error) {
      return "";
    }
  }

  function stringList(value, limit, max) {
    if (!Array.isArray(value)) return [];
    var out = [];
    var seen = Object.create(null);
    for (var i = 0; i < value.length; i++) {
      var item = text(value[i], limit);
      var key = item.toLowerCase();
      if (!item || seen[key] || out.length >= max) continue;
      seen[key] = true;
      out.push(item);
    }
    return out;
  }

  function episodeDate(value) {
    var time = Number(value.date);
    if (!isFinite(time) || time <= 0) {
      var parsed = Date.parse(value.published);
      time = isFinite(parsed) ? parsed : 0;
    }
    if (time > 0) {
      var year = new Date(time).getUTCFullYear();
      if (year < 1990 || year > 2100) time = 0;
    }
    return time > 0 ? Math.round(time) : 0;
  }

  function podcastSnapshot(value) {
    if (!value || typeof value !== "object") return null;
    var id = idString(value.id);
    if (!id) return null;
    var category = text(value.category, 60) || "Podcasts";
    var categories = stringList(value.categories, 60, 8);
    if (!categories.length) categories = [category];
    var art = httpsUrl(value.art, true);
    var small = httpsUrl(value.artSmall, true) || art;
    return {
      id: id,
      title: text(value.title, 200) || "Untitled podcast",
      author: text(value.author, 160),
      description: description(value.description, 800),
      category: category,
      categories: categories,
      art: art,
      artSmall: small,
      feed: httpsUrl(value.feed, true),
      appleUrl: httpsUrl(value.appleUrl, true),
      episodeCount: integer(value.episodeCount, 0, 1000000, 0),
      explicit: value.explicit === true
    };
  }

  function episodeSnapshot(value, requireAudio) {
    if (!value || typeof value !== "object") return null;
    var id = idString(value.id);
    if (!id) return null;
    var audio = httpsUrl(value.audio, false);
    if (requireAudio && !audio) return null;
    var date = episodeDate(value);
    var full = description(value.description, 500);
    var short = description(value.shortDescription, 160) || full.slice(0, 160);
    var art = httpsUrl(value.art, true);
    var small = httpsUrl(value.artSmall, true) || art;
    return {
      id: id,
      podcastId: idString(value.podcastId),
      podcastTitle: text(value.podcastTitle, 200),
      podcastAuthor: text(value.podcastAuthor, 160),
      title: text(value.title, 300) || "Untitled episode",
      description: full,
      shortDescription: short,
      art: art,
      artSmall: small,
      audio: audio,
      duration: integer(value.duration, 0, 604800, 0),
      published: date > 0 ? new Date(date).toISOString() : "",
      date: date,
      explicit: value.explicit === true,
      appleUrl: httpsUrl(value.appleUrl, true)
    };
  }

  function podcastList(value, max) {
    if (!Array.isArray(value)) return [];
    var out = [];
    var seen = Object.create(null);
    for (var i = 0; i < value.length; i++) {
      var podcast = podcastSnapshot(value[i]);
      if (!podcast || seen[podcast.id] || out.length >= max) continue;
      seen[podcast.id] = true;
      out.push(podcast);
    }
    return out;
  }

  function episodeList(value, max, requireAudio) {
    if (!Array.isArray(value)) return [];
    var out = [];
    var seen = Object.create(null);
    for (var i = 0; i < value.length; i++) {
      var episode = episodeSnapshot(value[i], requireAudio);
      if (!episode || seen[episode.id] || out.length >= max) continue;
      seen[episode.id] = true;
      out.push(episode);
    }
    return out;
  }

  function historyList(value) {
    if (!Array.isArray(value)) return [];
    var out = [];
    var seen = Object.create(null);
    for (var i = 0; i < value.length; i++) {
      var row = value[i];
      if (!row || typeof row !== "object") continue;
      var episode = episodeSnapshot(row.episode, false);
      if (!episode || seen[episode.id]) continue;
      var duration = integer(row.duration, 0, 604800, 0);
      var position = number(row.position, 0, duration > 0 ? duration : 604800, 0);
      var updated = Number(row.updated);
      if (!isFinite(updated) || updated <= 0) updated = 0;
      seen[episode.id] = true;
      out.push({
        episode: episode,
        position: position,
        duration: duration,
        completed: row.completed === true,
        updated: Math.round(updated)
      });
    }
    out.sort(function (a, b) { return (b.updated || 0) - (a.updated || 0); });
    return out.slice(0, HISTORY_LIMIT);
  }

  function settingsObject(value) {
    var raw = value && typeof value === "object" ? value : {};
    var out = {
      skipForward: integer(raw.skipForward, 5, 300, DEFAULT_SETTINGS.skipForward),
      skipBack: integer(raw.skipBack, 5, 300, DEFAULT_SETTINGS.skipBack),
      rate: number(raw.rate, 0.5, 3, DEFAULT_SETTINGS.rate),
      autoplayNext: typeof raw.autoplayNext === "boolean" ? raw.autoplayNext : DEFAULT_SETTINGS.autoplayNext,
      volume: number(raw.volume, 0, 1, DEFAULT_SETTINGS.volume),
      muted: typeof raw.muted === "boolean" ? raw.muted : DEFAULT_SETTINGS.muted,
      sleepFade: integer(raw.sleepFade, 0, 30, DEFAULT_SETTINGS.sleepFade)
    };
    return out;
  }

  function statsObject(value) {
    var raw = value && typeof value === "object" ? value : {};
    var updated = Number(raw.updated);
    return {
      seconds: integer(raw.seconds, 0, 1000000000000, 0),
      completed: integer(raw.completed, 0, 1000000, 0),
      sessions: integer(raw.sessions, 0, 1000000, 0),
      updated: isFinite(updated) && updated > 0 ? Math.round(updated) : 0
    };
  }

  function searchList(value) {
    if (!Array.isArray(value)) return [];
    var out = [];
    var seen = Object.create(null);
    for (var i = 0; i < value.length; i++) {
      var term = text(value[i], 80);
      var key = term.toLowerCase();
      if (!term || seen[key] || out.length >= SEARCH_LIMIT) continue;
      seen[key] = true;
      out.push(term);
    }
    return out;
  }

  function playlistId(value) {
    var id = text(value, 80);
    return /^pl_[a-z0-9]{1,32}_[A-Za-z0-9]{1,32}$/.test(id) ? id : "";
  }

  function timestamp(value, fallback) {
    var out = Number(value);
    if (!isFinite(out) || out <= 0) return fallback || 0;
    return Math.round(Math.min(out, 8640000000000000));
  }

  function randomToken(length) {
    var alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
    var out = "";
    for (var i = 0; i < length; i++) {
      out += alphabet.charAt(Math.floor(Math.random() * alphabet.length));
    }
    return out;
  }

  function playlistName(value) {
    var out = description(value, 200).replace(/\s+/g, " ").trim();
    return out ? out.slice(0, PLAYLIST_NAME_LIMIT).trim() : "";
  }

  function playlistObject(value) {
    if (!value || typeof value !== "object") return null;
    var id = playlistId(value.id);
    if (!id) return null;
    var created = timestamp(value.createdAt, 0);
    var updated = timestamp(value.updatedAt, created);
    return {
      id: id,
      name: playlistName(value.name) || "New playlist",
      episodes: episodeList(value.episodes, PLAYLIST_EPISODE_LIMIT, false),
      createdAt: created,
      updatedAt: updated
    };
  }

  function playlistOrder(a, b) {
    var update = (b.updatedAt || 0) - (a.updatedAt || 0);
    if (update) return update;
    var created = (b.createdAt || 0) - (a.createdAt || 0);
    if (created) return created;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  }

  function playlistList(value, max) {
    if (!Array.isArray(value)) return [];
    var out = [];
    var seen = Object.create(null);
    for (var i = 0; i < value.length; i++) {
      var playlist = playlistObject(value[i]);
      if (!playlist || seen[playlist.id] || out.length >= max) continue;
      seen[playlist.id] = true;
      out.push(playlist);
    }
    out.sort(playlistOrder);
    return out;
  }

  function playerObject(value, keepUpdated) {
    if (!value || typeof value !== "object") return null;
    var episode = value.episode ? episodeSnapshot(value.episode, true) : null;
    var queue = episodeList(value.queue, QUEUE_LIMIT, true);
    if (!episode && !queue.length) return null;
    var duration = episode ? episode.duration : 0;
    var position = number(value.position, 0, duration > 0 ? duration : 604800, 0);
    var updated = Number(value.updated);
    if (!keepUpdated || !isFinite(updated) || updated <= 0) updated = Date.now();
    return {
      episode: episode,
      queue: queue,
      position: position,
      rate: number(value.rate, 0.5, 3, 1),
      updated: Math.round(updated)
    };
  }

  function clone(value) {
    if (value === undefined) return undefined;
    try { return JSON.parse(JSON.stringify(value)); } catch (error) { return null; }
  }

  function xmlEscape(value) {
    return String(value === undefined || value === null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&apos;");
  }

  function safeStorage(scope) {
    try {
      var store = scope.localStorage;
      var test = "__muzic_podcast_store_test__";
      store.setItem(test, "1");
      store.removeItem(test);
      return store;
    } catch (error) {
      return null;
    }
  }

  class PodcastStore {
    constructor() {
      this._storage = safeStorage(global);
      this._warned = false;
      this._follows = podcastList(this._read(KEYS.follows), FOLLOW_LIMIT);
      this._liked = episodeList(this._read(KEYS.liked), LIKED_LIMIT, false);
      this._liked.sort(function (a, b) { return (b.date || 0) - (a.date || 0); });
      this._queue = episodeList(this._read(KEYS.queue), QUEUE_LIMIT, true);
      this._history = historyList(this._read(KEYS.history));
      this._player = playerObject(this._read(KEYS.player), true);
      this._settings = settingsObject(this._read(KEYS.settings));
      this._stats = statsObject(this._read(KEYS.stats));
      this._searches = searchList(this._read(KEYS.searches));
      this._playlists = playlistList(this._read(KEYS.playlists), PLAYLIST_LIMIT);
      this._listeningSession = false;
    }

    _read(key) {
      if (!this._storage) return null;
      try {
        var raw = this._storage.getItem(key);
        if (!raw) return null;
        var parsed = JSON.parse(raw);
        return parsed && typeof parsed === "object" ? parsed : null;
      } catch (error) {
        return null;
      }
    }

    _write(key, value) {
      if (!this._storage) {
        this._warnStorage();
        return false;
      }
      try {
        this._storage.setItem(key, JSON.stringify(value));
        return true;
      } catch (error) {
        this._warnStorage();
        return false;
      }
    }

    _remove(key) {
      if (!this._storage) return;
      try { this._storage.removeItem(key); } catch (error) {}
    }

    _warnStorage() {
      if (this._warned) return;
      this._warned = true;
      try {
        if (global.console && typeof global.console.warn === "function") {
          global.console.warn("MUZIC podcast storage is unavailable; changes will not be saved.");
        }
      } catch (error) {}
    }

    _notify(key) {
      try {
        if (typeof global.dispatchEvent !== "function" ||
            typeof global.CustomEvent !== "function") return;
        global.dispatchEvent(new global.CustomEvent("muzic:podcaststore", {
          detail: { key: key }
        }));
      } catch (error) {}
    }

    follows() {
      return clone(this._follows);
    }

    isFollowing(id) {
      var key = idString(id);
      if (!key) return false;
      return this._follows.some(function (podcast) { return podcast.id === key; });
    }

    follow(podcast) {
      var clean = podcastSnapshot(podcast);
      if (!clean || this.isFollowing(clean.id)) return false;
      this._follows.unshift(clean);
      if (this._follows.length > FOLLOW_LIMIT) this._follows.length = FOLLOW_LIMIT;
      this._write(KEYS.follows, this._follows);
      this._notify("follows");
      return true;
    }

    unfollow(id) {
      var key = idString(id);
      if (!key) return false;
      var before = this._follows.length;
      this._follows = this._follows.filter(function (podcast) {
        return podcast.id !== key;
      });
      if (this._follows.length === before) return false;
      this._write(KEYS.follows, this._follows);
      this._notify("follows");
      return true;
    }

    toggleFollow(podcast) {
      var clean = podcastSnapshot(podcast);
      if (!clean) return false;
      if (this.isFollowing(clean.id)) {
        this.unfollow(clean.id);
        return false;
      }
      this.follow(clean);
      return this.isFollowing(clean.id);
    }

    likedEpisodes() {
      return clone(this._liked);
    }

    isLiked(id) {
      var key = idString(id);
      if (!key) return false;
      return this._liked.some(function (episode) { return episode.id === key; });
    }

    toggleLike(episode) {
      var clean = episodeSnapshot(episode, false);
      if (!clean) return false;
      if (this.isLiked(clean.id)) {
        this._liked = this._liked.filter(function (item) {
          return item.id !== clean.id;
        });
        this._write(KEYS.liked, this._liked);
        this._notify("liked");
        return false;
      }
      this._liked.unshift(clean);
      this._liked.sort(function (a, b) { return (b.date || 0) - (a.date || 0); });
      if (this._liked.length > LIKED_LIMIT) this._liked.length = LIKED_LIMIT;
      this._write(KEYS.liked, this._liked);
      this._notify("liked");
      return true;
    }

    queue() {
      return clone(this._queue);
    }

    setQueue(list) {
      this._queue = episodeList(list, QUEUE_LIMIT, true);
      this._write(KEYS.queue, this._queue);
      this._notify("queue");
    }

    _queueIndex(id) {
      var key = idString(id);
      if (!key) return -1;
      for (var i = 0; i < this._queue.length; i++) {
        if (this._queue[i].id === key) return i;
      }
      return -1;
    }

    _nextIndex() {
      var current = this._player && this._player.episode ? this._player.episode.id : "";
      var at = current ? this._queueIndex(current) : -1;
      return at >= 0 ? at + 1 : 0;
    }

    enqueue(episode, opts) {
      var clean = episodeSnapshot(episode, true);
      if (!clean || this.isQueued(clean.id)) return -1;
      var next = !!(opts && opts.next);
      var index = next ? this._nextIndex() : this._queue.length;
      if (this._queue.length >= QUEUE_LIMIT) {
        if (!next) return -1;
        if (index < this._queue.length) {
          this._queue.pop();
        } else {
          this._queue.shift();
          index = Math.max(0, index - 1);
        }
      }
      if (index > this._queue.length) index = this._queue.length;
      this._queue.splice(index, 0, clean);
      if (this._queue.length > QUEUE_LIMIT) this._queue.length = QUEUE_LIMIT;
      this._write(KEYS.queue, this._queue);
      this._notify("queue");
      return index;
    }

    enqueueMany(list, opts) {
      var clean = episodeList(list, QUEUE_LIMIT, true);
      if (!clean.length) return 0;
      var existing = Object.create(null);
      this._queue.forEach(function (episode) { existing[episode.id] = true; });
      clean = clean.filter(function (episode) {
        if (existing[episode.id]) return false;
        existing[episode.id] = true;
        return true;
      });
      if (!clean.length) return 0;

      var next = !!(opts && opts.next);
      var index = next ? this._nextIndex() : this._queue.length;
      if (!next) {
        clean = clean.slice(0, Math.max(0, QUEUE_LIMIT - this._queue.length));
      } else {
        clean = clean.slice(0, QUEUE_LIMIT);
        if (index > this._queue.length) index = this._queue.length;
        var overflow = this._queue.length + clean.length - QUEUE_LIMIT;
        if (overflow > 0) {
          /* Prefer dropping the tail (items after the insertion point) so
             the currently playing episode and the items before it survive. */
          var after = this._queue.length - index;
          var dropAfter = Math.min(overflow, after);
          if (dropAfter > 0) this._queue.length -= dropAfter;
          overflow -= dropAfter;
          if (overflow > 0) {
            this._queue.splice(0, overflow);
            index = Math.max(0, index - overflow);
          }
        }
      }
      if (!clean.length) return 0;
      if (index > this._queue.length) index = this._queue.length;
      Array.prototype.splice.apply(this._queue, [index, 0].concat(clean));
      if (this._queue.length > QUEUE_LIMIT) this._queue.length = QUEUE_LIMIT;
      this._write(KEYS.queue, this._queue);
      this._notify("queue");
      return clean.length;
    }

    dequeue(id) {
      var index = this._queueIndex(id);
      if (index < 0) return false;
      this._queue.splice(index, 1);
      this._write(KEYS.queue, this._queue);
      this._notify("queue");
      return true;
    }

    moveQueue(id, delta) {
      var index = this._queueIndex(id);
      var step = Number(delta);
      if (index < 0 || !isFinite(step) || step === 0) return false;
      var target = index + (step < 0 ? -1 : 1);
      if (target < 0 || target >= this._queue.length) return false;
      var item = this._queue.splice(index, 1)[0];
      this._queue.splice(target, 0, item);
      this._write(KEYS.queue, this._queue);
      this._notify("queue");
      return true;
    }

    clearQueue() {
      this._queue = [];
      this._remove(KEYS.queue);
      this._notify("queue");
    }

    isQueued(id) {
      return this._queueIndex(id) >= 0;
    }

    saveProgress(episode, position, duration, opts) {
      var clean = episodeSnapshot(episode, false);
      if (!clean) return;
      var pos = Number(position);
      if (!isFinite(pos) || pos < 0) return;
      var total = Number(duration);
      if (!isFinite(total) || total < 0) total = 0;
      if (!total && clean.duration) total = clean.duration;
      if (total > 0) pos = Math.min(pos, total);

      var options = opts || {};
      var completed;
      if (options.completed === true) completed = true;
      else if (options.completed === false) completed = false;
      else completed = total > 0 && pos / total >= 0.95;

      var existing = null;
      for (var i = 0; i < this._history.length; i++) {
        if (this._history[i].episode.id === clean.id) {
          existing = this._history[i];
          break;
        }
      }
      var record = {
        episode: clean,
        position: Math.round(pos),
        duration: total > 0 ? Math.round(total) : 0,
        completed: completed,
        updated: Date.now()
      };
      this._history = this._history.filter(function (row) {
        return row.episode.id !== clean.id;
      });
      this._history.unshift(record);
      if (this._history.length > HISTORY_LIMIT) this._history.length = HISTORY_LIMIT;
      this._write(KEYS.history, this._history);

      if (completed && (!existing || !existing.completed)) {
        this._stats.completed += 1;
        this._write(KEYS.stats, this._stats);
        this._notify("stats");
      }
      this._notify("progress");
    }

    progressFor(id) {
      var key = idString(id);
      if (!key) return null;
      for (var i = 0; i < this._history.length; i++) {
        var row = this._history[i];
        if (row.episode.id !== key) continue;
        return {
          position: row.position,
          duration: row.duration,
          completed: row.completed,
          updated: row.updated
        };
      }
      return null;
    }

    markPlayed(episode) {
      var clean = episodeSnapshot(episode, false);
      if (!clean) return;
      this.saveProgress(clean, clean.duration, clean.duration, { completed: true });
    }

    markUnplayed(id) {
      var key = idString(id);
      if (!key) return;
      var index = -1;
      for (var i = 0; i < this._history.length; i++) {
        if (this._history[i].episode.id === key) {
          index = i;
          break;
        }
      }
      if (index < 0) return;
      var row = this._history.splice(index, 1)[0];
      row.position = 0;
      row.completed = false;
      row.updated = Date.now();
      this._history.unshift(row);
      this._write(KEYS.history, this._history);
      this._notify("progress");
    }

    history() {
      return clone(this._history);
    }

    clearHistory() {
      this._history = [];
      this._remove(KEYS.history);
      this._notify("progress");
    }

    removeProgress(id) {
      var key = idString(id);
      if (!key) return;
      var before = this._history.length;
      this._history = this._history.filter(function (row) {
        return row.episode.id !== key;
      });
      if (this._history.length === before) return;
      this._write(KEYS.history, this._history);
      this._notify("progress");
    }

    savePlayerState(state) {
      if (!state) {
        this._player = null;
        this._remove(KEYS.player);
        this._notify("player");
        return;
      }
      var clean = playerObject(state, false);
      if (!clean) return;
      clean.updated = Date.now();
      this._player = clean;
      this._write(KEYS.player, this._player);
      this._notify("player");
    }

    playerState() {
      return this._player ? clone(this._player) : null;
    }

    settings() {
      return clone(this._settings);
    }

    updateSettings(patch) {
      if (!patch || typeof patch !== "object") return this.settings();
      var next = clone(this._settings);
      var changed = false;
      if (Object.prototype.hasOwnProperty.call(patch, "skipForward")) {
        var forward = integer(patch.skipForward, 5, 300, next.skipForward);
        if (forward !== next.skipForward) { next.skipForward = forward; changed = true; }
      }
      if (Object.prototype.hasOwnProperty.call(patch, "skipBack")) {
        var back = integer(patch.skipBack, 5, 300, next.skipBack);
        if (back !== next.skipBack) { next.skipBack = back; changed = true; }
      }
      if (Object.prototype.hasOwnProperty.call(patch, "rate")) {
        var rate = number(patch.rate, 0.5, 3, next.rate);
        if (rate !== next.rate) { next.rate = rate; changed = true; }
      }
      if (Object.prototype.hasOwnProperty.call(patch, "autoplayNext") &&
          typeof patch.autoplayNext === "boolean" &&
          patch.autoplayNext !== next.autoplayNext) {
        next.autoplayNext = patch.autoplayNext;
        changed = true;
      }
      if (Object.prototype.hasOwnProperty.call(patch, "volume")) {
        var volume = number(patch.volume, 0, 1, next.volume);
        if (volume !== next.volume) { next.volume = volume; changed = true; }
      }
      if (Object.prototype.hasOwnProperty.call(patch, "muted") &&
          typeof patch.muted === "boolean" && patch.muted !== next.muted) {
        next.muted = patch.muted;
        changed = true;
      }
      if (Object.prototype.hasOwnProperty.call(patch, "sleepFade")) {
        var sleepFade = integer(patch.sleepFade, 0, 30, next.sleepFade);
        if (sleepFade !== next.sleepFade) {
          next.sleepFade = sleepFade;
          changed = true;
        }
      }
      if (changed) {
        this._settings = next;
        this._write(KEYS.settings, this._settings);
        this._notify("settings");
      }
      return this.settings();
    }

    stats() {
      return {
        seconds: this._stats.seconds,
        completed: this._stats.completed,
        sessions: this._stats.sessions
      };
    }

    addListening(seconds) {
      var amount = Number(seconds);
      if (!isFinite(amount) || amount <= 0) return;
      amount = Math.min(3600, Math.round(amount));
      if (amount <= 0) return;
      var now = Date.now();
      if (!this._listeningSession || !this._stats.updated ||
          now - this._stats.updated > SESSION_GAP_MS) {
        this._stats.sessions += 1;
      }
      this._listeningSession = true;
      this._stats.seconds += amount;
      this._stats.updated = now;
      this._write(KEYS.stats, this._stats);
      this._notify("stats");
    }

    recentSearches() {
      return this._searches.slice();
    }

    clearRecentSearches() {
      if (!this._searches.length) return false;
      this._searches = [];
      this._remove(KEYS.searches);
      this._notify("searches");
      return true;
    }

    addRecentSearch(term) {
      var clean = text(term, 80);
      if (!clean) return;
      var key = clean.toLowerCase();
      this._searches = [clean].concat(this._searches.filter(function (item) {
        return item.toLowerCase() !== key;
      })).slice(0, SEARCH_LIMIT);
      this._write(KEYS.searches, this._searches);
      this._notify("searches");
    }

    _playlistIndex(id) {
      var key = playlistId(id);
      if (!key) return -1;
      for (var i = 0; i < this._playlists.length; i++) {
        if (this._playlists[i].id === key) return i;
      }
      return -1;
    }

    _playlistNameTaken(name, exceptId) {
      var key = name.toLowerCase();
      for (var i = 0; i < this._playlists.length; i++) {
        var playlist = this._playlists[i];
        if (playlist.id === exceptId) continue;
        if (playlist.name.toLowerCase() === key) return true;
      }
      return false;
    }

    _newPlaylistId() {
      var base = "pl_" + Date.now().toString(36) + "_";
      var id = base + randomToken(5);
      var attempt = 0;
      while (this._playlistIndex(id) >= 0 && attempt < 100) {
        attempt += 1;
        id = base + randomToken(4) + attempt.toString(36);
      }
      return id;
    }

    _sortPlaylists() {
      this._playlists.sort(playlistOrder);
    }

    _savePlaylists() {
      this._sortPlaylists();
      this._write(KEYS.playlists, this._playlists);
      this._notify("playlists");
    }

    playlists() {
      var out = clone(this._playlists) || [];
      out.sort(playlistOrder);
      return out;
    }

    createPlaylist(name) {
      if (this._playlists.length >= PLAYLIST_LIMIT) return null;
      var clean = playlistName(name) || "New playlist";
      if (this._playlistNameTaken(clean, "")) return null;
      var now = Date.now();
      var playlist = {
        id: this._newPlaylistId(),
        name: clean,
        episodes: [],
        createdAt: now,
        updatedAt: now
      };
      this._playlists.unshift(playlist);
      this._savePlaylists();
      return clone(playlist);
    }

    renamePlaylist(id, name) {
      var index = this._playlistIndex(id);
      if (index < 0) return false;
      var clean = playlistName(name);
      if (!clean) return false;
      var playlist = this._playlists[index];
      if (this._playlistNameTaken(clean, playlist.id)) return false;
      if (playlist.name === clean) return true;
      playlist.name = clean;
      playlist.updatedAt = Date.now();
      this._savePlaylists();
      return true;
    }

    deletePlaylist(id) {
      var index = this._playlistIndex(id);
      if (index < 0) return false;
      this._playlists.splice(index, 1);
      this._write(KEYS.playlists, this._playlists);
      this._notify("playlists");
      return true;
    }

    addToPlaylist(id, episode) {
      var index = this._playlistIndex(id);
      if (index < 0) return false;
      var clean = episodeSnapshot(episode, false);
      if (!clean) return false;
      var playlist = this._playlists[index];
      if (playlist.episodes.length >= PLAYLIST_EPISODE_LIMIT) return false;
      for (var i = 0; i < playlist.episodes.length; i++) {
        if (playlist.episodes[i].id === clean.id) return false;
      }
      playlist.episodes.push(clean);
      playlist.updatedAt = Date.now();
      this._savePlaylists();
      return true;
    }

    removeFromPlaylist(id, episodeId) {
      var index = this._playlistIndex(id);
      if (index < 0) return false;
      var key = idString(episodeId);
      if (!key) return false;
      var playlist = this._playlists[index];
      var before = playlist.episodes.length;
      playlist.episodes = playlist.episodes.filter(function (episode) {
        return episode.id !== key;
      });
      if (playlist.episodes.length === before) return false;
      playlist.updatedAt = Date.now();
      this._savePlaylists();
      return true;
    }

    movePlaylistItem(id, episodeId, delta) {
      var index = this._playlistIndex(id);
      if (index < 0) return false;
      var key = idString(episodeId);
      var step = Number(delta);
      if (!key || !isFinite(step) || step === 0) return false;
      var playlist = this._playlists[index];
      var at = -1;
      for (var i = 0; i < playlist.episodes.length; i++) {
        if (playlist.episodes[i].id === key) {
          at = i;
          break;
        }
      }
      if (at < 0) return false;
      var target = at + (step < 0 ? -1 : 1);
      if (target < 0 || target >= playlist.episodes.length) return false;
      var item = playlist.episodes.splice(at, 1)[0];
      playlist.episodes.splice(target, 0, item);
      playlist.updatedAt = Date.now();
      this._savePlaylists();
      return true;
    }

    playlistEpisodes(id) {
      var index = this._playlistIndex(id);
      return index < 0 ? [] : clone(this._playlists[index].episodes);
    }

    clearPlaylists() {
      this._playlists = [];
      this._remove(KEYS.playlists);
      this._notify("playlists");
    }

    insights() {
      var categoryCount = Object.create(null);
      var categoryName = Object.create(null);
      var followsById = Object.create(null);
      var followsByTitle = Object.create(null);

      function addCategory(value, amount) {
        var name = text(value, 60);
        if (!name) return;
        var key = name.toLowerCase();
        if (!categoryName[key]) categoryName[key] = name;
        categoryCount[key] = (categoryCount[key] || 0) + amount;
      }

      this._follows.forEach(function (follow) {
        if (follow.id) followsById[follow.id] = follow;
        var titleKey = follow.title.toLowerCase();
        if (titleKey && !followsByTitle[titleKey]) followsByTitle[titleKey] = follow;
        var categories = follow.categories.length ? follow.categories : [follow.category];
        for (var i = 0; i < categories.length; i++) addCategory(categories[i], 1);
      });

      this._history.forEach(function (row) {
        var episode = row.episode;
        var titleKey = episode.podcastTitle ? episode.podcastTitle.toLowerCase() : "";
        var follow = titleKey ? followsByTitle[titleKey] : null;
        if (!follow) return;
        var categories = follow.categories.length ? follow.categories : [follow.category];
        for (var i = 0; i < categories.length; i++) addCategory(categories[i], 1);
      });

      var topCategories = Object.keys(categoryCount).map(function (key) {
        return { name: categoryName[key], count: categoryCount[key] };
      }).sort(function (a, b) {
        if (b.count !== a.count) return b.count - a.count;
        var left = a.name.toLowerCase();
        var right = b.name.toLowerCase();
        return left < right ? -1 : left > right ? 1 : 0;
      }).slice(0, 5);

      var shows = Object.create(null);
      this._history.forEach(function (row) {
        var episode = row.episode;
        var id = idString(episode.podcastId);
        var title = text(episode.podcastTitle, 200);
        var key = id ? "id:" + id : title ? "title:" + title.toLowerCase() : "";
        if (!key) return;
        var show = shows[key];
        if (!show) {
          var follow = (id && followsById[id]) ||
            (title && followsByTitle[title.toLowerCase()]) || null;
          show = {
            id: id || (follow ? follow.id : ""),
            title: title || (follow ? follow.title : ""),
            author: text(episode.podcastAuthor, 160) || (follow ? follow.author : ""),
            art: httpsUrl(episode.art, true) || (follow ? follow.art : ""),
            artSmall: httpsUrl(episode.artSmall, true) ||
              httpsUrl(episode.art, true) || (follow ? follow.artSmall : ""),
            count: 0
          };
          shows[key] = show;
        }
        show.count += 1;
      });

      var topShows = Object.keys(shows).map(function (key) {
        return shows[key];
      }).sort(function (a, b) {
        if (b.count !== a.count) return b.count - a.count;
        var left = a.title.toLowerCase();
        var right = b.title.toLowerCase();
        return left < right ? -1 : left > right ? 1 : 0;
      }).slice(0, 5);

      return {
        seconds: this._stats.seconds,
        completed: this._stats.completed,
        sessions: this._stats.sessions,
        followed: this._follows.length,
        queued: this._queue.length,
        liked: this._liked.length,
        playlists: this._playlists.length,
        topCategories: topCategories,
        topShows: topShows
      };
    }

    exportOPML() {
      var lines = [
        "<?xml version=\"1.0\" encoding=\"UTF-8\"?>",
        "<opml version=\"2.0\">",
        "  <head>",
        "    <title>MUZIC Podcasts</title>",
        "    <dateCreated>" + xmlEscape(new Date().toUTCString()) + "</dateCreated>",
        "    <ownerName>MUZIC</ownerName>",
        "  </head>",
        "  <body>"
      ];
      this._follows.forEach(function (podcast) {
        var attrs = "text=\"" + xmlEscape(podcast.title) +
          "\" title=\"" + xmlEscape(podcast.title) + "\"";
        if (podcast.feed) {
          attrs += " type=\"rss\" xmlUrl=\"" + xmlEscape(podcast.feed) + "\"";
        }
        if (podcast.appleUrl) {
          attrs += " htmlUrl=\"" + xmlEscape(podcast.appleUrl) + "\"";
        }
        lines.push("    <outline " + attrs + " />");
      });
      lines.push("  </body>");
      lines.push("</opml>");
      return lines.join("\n");
    }

    storageBytes() {
      if (!this._storage) return 0;
      var total = 0;
      try {
        for (var i = 0; i < this._storage.length; i++) {
          var key = this._storage.key(i);
          if (!key || key.indexOf(PREFIX) !== 0) continue;
          var value = this._storage.getItem(key);
          total += (key.length + (value ? value.length : 0)) * 2;
        }
      } catch (error) {
        return 0;
      }
      return total;
    }

    clearAll() {
      var keys = [];
      if (this._storage) {
        try {
          for (var i = this._storage.length - 1; i >= 0; i--) {
            var key = this._storage.key(i);
            if (key && key.indexOf(PREFIX) === 0) keys.push(key);
          }
        } catch (error) {}
        keys.forEach(function (key) {
          try { this._storage.removeItem(key); } catch (error) {}
        }, this);
      }
      this._follows = [];
      this._liked = [];
      this._queue = [];
      this._history = [];
      this._player = null;
      this._settings = clone(DEFAULT_SETTINGS);
      this._stats = { seconds: 0, completed: 0, sessions: 0, updated: 0 };
      this._searches = [];
      this._playlists = [];
      this._listeningSession = false;
      this._notify("all");
    }
  }

  Muzic.PodcastStore = PodcastStore;
})(window);
