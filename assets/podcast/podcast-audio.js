/* MUZIC podcasts — playback engine.
   Owns the single podcast <audio> element, the queue, progress persistence,
   the Media Session bridge and the sleep timer. It has no DOM knowledge
   beyond its audio element. */
(function (global) {
  "use strict";

  var Muzic = global.Muzic = global.Muzic || {};

  var ERROR_TEXT = "This episode could not be played.";
  var AUTOPLAY_BLOCKED = "Tap play to start this episode.";
  var DEFAULT_VOLUME = 0.9;
  var DEFAULT_RATE = 1;
  var DEFAULT_SKIP_FORWARD = 30;
  var DEFAULT_SKIP_BACK = 15;

  function clamp(value, min, max, fallback) {
    var number = Number(value);
    if (value === null || value === undefined || value === "" || !isFinite(number)) {
      number = fallback;
    }
    if (!isFinite(number)) number = fallback;
    return Math.max(min, Math.min(max, number));
  }

  function seconds(value) {
    var number = Number(value);
    return isFinite(number) && number > 0 ? number : 0;
  }

  class PodcastAudio {
    constructor(audioElement, store) {
      this.audio = audioElement ||
        (typeof global.Audio === "function" ? new global.Audio() : null);
      this.store = store || null;

      this._listeners = Object.create(null);
      this._queue = [];
      this._index = -1;
      this._episode = null;
      this._playing = false;
      this._buffering = false;
      this._error = null;
      this._errorEmitted = false;
      this._duration = 0;
      this._rate = DEFAULT_RATE;
      this._volume = DEFAULT_VOLUME;
      this._muted = false;

      this._generation = 0;
      this._expectedSrc = "";
      this._pendingStartAt = null;
      this._pendingToken = 0;
      this._lastTimeEmit = 0;
      this._lastProgressSave = 0;
      this._lastPositionState = 0;
      this._completed = false;

      this._listenTimer = 0;
      this._lastListenAt = 0;
      this._listenAccum = 0;

      this._sleepUntil = 0;
      this._sleepAtEnd = false;
      this._sleepTimer = 0;
      this._sleepFadeSeconds = 0;
      this._sleepFadeTimer = 0;
      this._sleepFadeToken = 0;
      this._sleepFadeActive = false;
      this._sleepFadeStartedAt = 0;
      this._sleepFadeDuration = 0;

      this._externalPause = false;
      this._windowHandlers = [];

      if (this.audio) {
        try { this.audio.preload = "metadata"; } catch (error) {}
      }

      var settings = this._settings();
      this._rate = settings.rate;
      this._volume = settings.volume;
      this._muted = settings.muted;
      this._applyPlaybackPrefs();

      this._bindAudio();
      this._bindMediaSession();
      this._bindWindow();
    }

    /* ---------------------------------------------------------------- state */

    get episode() {
      return this._episode;
    }

    get queue() {
      return this._queue.slice();
    }

    get playing() {
      if (this._error) return false;
      var audio = this.audio;
      if (audio) {
        try {
          if (audio.ended) return false;
        } catch (error) {}
      }
      return !!this._playing;
    }

    get position() {
      var position = this._positionValue();
      return position > 0 ? position : 0;
    }

    get duration() {
      var duration = 0;
      try {
        if (this.audio && isFinite(this.audio.duration)) duration = this.audio.duration;
      } catch (error) {}
      if (!(duration > 0)) duration = this._duration;
      if (!(duration > 0) && this._episode) duration = seconds(this._episode.duration);
      return duration > 0 ? duration : 0;
    }

    get rate() {
      return this._rate;
    }

    get volume() {
      return this._volume;
    }

    get muted() {
      return this._muted;
    }

    get buffering() {
      return this._buffering;
    }

    get error() {
      return this._error;
    }

    get sleepAtEnd() {
      return this._sleepAtEnd;
    }

    get sleepRemaining() {
      if (this._sleepUntil) {
        return Math.max(0, this._sleepUntil - Date.now());
      }
      if (this._sleepAtEnd) {
        var duration = this.duration;
        if (duration > 0) {
          return Math.max(0, (duration - this.position) * 1000);
        }
      }
      return 0;
    }

    get sleepFadeSeconds() {
      return this._sleepFadeSeconds;
    }

    state() {
      return {
        episode: this._episode,
        queue: this._queue.slice(),
        playing: this.playing,
        buffering: !!this._buffering,
        position: this.position,
        duration: this.duration,
        rate: this._rate,
        volume: this._volume,
        muted: this._muted,
        error: this._error,
        sleepRemaining: this.sleepRemaining,
        sleepAtEnd: this._sleepAtEnd,
        sleepFadeSeconds: this._sleepFadeSeconds,
        canNext: (this._index >= 0 || !!this._episode) &&
          this._index + 1 < this._queue.length,
        canPrevious: !!this._episode
      };
    }

    /* -------------------------------------------------------------- events */

    on(name, handler) {
      var key = String(name || "");
      if (!key || typeof handler !== "function") return function () {};
      if (!this._listeners[key]) this._listeners[key] = [];
      this._listeners[key].push(handler);

      var listeners = this._listeners;
      return function () {
        var list = listeners[key];
        if (!list) return;
        var index = list.indexOf(handler);
        if (index >= 0) list.splice(index, 1);
      };
    }

    _emit(name, detail) {
      var list = this._listeners[name];
      if (!list || !list.length) return;
      var snapshot = list.slice();
      for (var i = 0; i < snapshot.length; i++) {
        try { snapshot[i](detail || {}); } catch (error) {}
      }
    }

    _announce() {
      if (typeof global.dispatchEvent !== "function" || typeof global.CustomEvent !== "function") {
        return;
      }
      try {
        global.dispatchEvent(new global.CustomEvent("muzic:podcastchange", {
          detail: { playing: this.playing, episode: this._episode }
        }));
      } catch (error) {}
    }

    _change() {
      this._emit("change", this.state());
      this._announce();
    }

    /* --------------------------------------------------------------- store */

    _storeCall(name, args) {
      try {
        if (this.store && typeof this.store[name] === "function") {
          return this.store[name].apply(this.store, args || []);
        }
      } catch (error) {}
      return undefined;
    }

    _hasStore(name) {
      try {
        return !!(this.store && typeof this.store[name] === "function");
      } catch (error) {
        return false;
      }
    }

    _settings() {
      var raw = this._storeCall("settings", []);
      var source = raw && typeof raw === "object" ? raw : {};
      return {
        skipForward: clamp(source.skipForward, 1, 3600, DEFAULT_SKIP_FORWARD),
        skipBack: clamp(source.skipBack, 1, 3600, DEFAULT_SKIP_BACK),
        rate: clamp(source.rate, 0.5, 3, DEFAULT_RATE),
        autoplayNext: source.autoplayNext !== false,
        volume: clamp(source.volume, 0, 1, DEFAULT_VOLUME),
        muted: source.muted === true
      };
    }

    _updateSettings(patch) {
      this._storeCall("updateSettings", [patch]);
    }

    _persistProgress() {
      var episode = this._episode;
      if (!episode) return;

      var position = this.position;
      var duration = this.duration;
      if (!isFinite(position) || position < 0) position = 0;
      if (!isFinite(duration) || duration < 0) duration = 0;
      if (duration > 0 && position > duration) position = duration;

      var completed = duration > 0 && position / duration >= 0.95;
      this._completed = completed;

      if (this._hasStore("saveProgress")) {
        this._storeCall("saveProgress", [episode, position, duration, { completed: completed }]);
      } else if (completed) {
        this._storeCall("markPlayed", [episode]);
      }
    }

    _savePlayerState() {
      if (!this._episode && !this._queue.length) return;
      var position = this._pendingStartAt !== null ? this._pendingStartAt : this.position;
      this._storeCall("savePlayerState", [{
        episode: this._episode,
        queue: this._queue.slice(),
        position: position,
        rate: this._rate,
        updated: Date.now()
      }]);
    }

    /* ------------------------------------------------------------- listening */

    _startListening() {
      if (this._listenTimer) return;
      this._lastListenAt = Date.now();
      var self = this;
      this._listenTimer = global.setInterval(function () {
        self._listenTick();
      }, 1000);
      if (this._listenTimer && typeof this._listenTimer.unref === "function") {
        this._listenTimer.unref();
      }
    }

    _stopListening(flush) {
      if (this._listenTimer) {
        global.clearInterval(this._listenTimer);
        this._listenTimer = 0;
      }
      if (flush) this._flushListening();
      this._lastListenAt = 0;
    }

    _listenTick() {
      if (!this.playing) return;
      var now = Date.now();
      if (this._lastListenAt > 0) {
        var delta = now - this._lastListenAt;
        if (delta > 0 && delta < 60000) this._listenAccum += delta;
      }
      this._lastListenAt = now;
      if (this._listenAccum >= 10000) {
        var whole = Math.floor(this._listenAccum / 1000);
        if (whole > 0) {
          this._listenAccum -= whole * 1000;
          this._storeCall("addListening", [whole]);
        }
      }
    }

    _flushListening() {
      var whole = Math.floor(this._listenAccum / 1000);
      this._listenAccum -= whole * 1000;
      if (this._listenTimer) this._lastListenAt = Date.now();
      if (whole > 0) this._storeCall("addListening", [whole]);
    }

    /* ---------------------------------------------------------------- audio */

    _positionValue() {
      var position = 0;
      try {
        if (this.audio && isFinite(this.audio.currentTime)) position = this.audio.currentTime;
      } catch (error) {}
      return position;
    }

    _mediaIsCurrent() {
      if (!this._expectedSrc) return true;
      var current = "";
      try {
        if (this.audio) current = this.audio.currentSrc || this.audio.src || "";
      } catch (error) {}
      if (!current) return true;
      return current === this._expectedSrc;
    }

    _applyPlaybackPrefs() {
      if (!this.audio) return;
      try { this.audio.volume = this._volume; } catch (error) {}
      try { this.audio.muted = this._muted; } catch (error) {}
      try { this.audio.playbackRate = this._rate; } catch (error) {}
    }

    _bindAudio() {
      var audio = this.audio;
      if (!audio || typeof audio.addEventListener !== "function") return;
      var self = this;

      audio.addEventListener("loadstart", function () {
        if (!self._episode || !self._mediaIsCurrent()) return;
        self._buffering = true;
        self._error = null;
        self._errorEmitted = false;
        self._change();
      });

      audio.addEventListener("play", function () {
        if (!self._episode || !self._mediaIsCurrent()) return;
        self._playing = true;
        self._buffering = false;
        self._error = null;
        self._errorEmitted = false;
        self._startListening();
        self._updateSessionPlayback("playing");
        self._updatePositionState(false);
        self._change();
      });

      audio.addEventListener("playing", function () {
        if (!self._episode || !self._mediaIsCurrent()) return;
        self._playing = true;
        self._buffering = false;
        self._error = null;
        self._startListening();
        self._updateSessionPlayback("playing");
        self._change();
      });

      audio.addEventListener("pause", function () {
        if (!self._episode || !self._mediaIsCurrent()) return;
        self._playing = false;
        self._buffering = false;
        self._stopListening(true);
        self._persistProgress();
        self._savePlayerState();
        self._updateSessionPlayback("paused");
        self._updatePositionState(true);
        self._change();
      });

      audio.addEventListener("waiting", function () {
        if (!self._episode || !self._mediaIsCurrent()) return;
        self._buffering = true;
        self._change();
      });

      audio.addEventListener("stalled", function () {
        if (!self._episode || !self._mediaIsCurrent()) return;
        if (audio.paused) return;
        self._buffering = true;
        self._change();
      });

      audio.addEventListener("canplay", function () {
        if (!self._episode || !self._mediaIsCurrent()) return;
        self._buffering = false;
        self._change();
      });

      audio.addEventListener("loadedmetadata", function () {
        if (!self._episode || !self._mediaIsCurrent()) return;
        self._onLoadedMetadata(self._generation);
      });

      audio.addEventListener("durationchange", function () {
        if (!self._episode || !self._mediaIsCurrent()) return;
        self._duration = seconds(audio.duration);
        self._updateMediaSession();
        self._change();
      });

      audio.addEventListener("timeupdate", function () {
        if (!self._episode || !self._mediaIsCurrent()) return;
        self._onTimeUpdate();
      });

      audio.addEventListener("seeked", function () {
        if (!self._episode || !self._mediaIsCurrent()) return;
        self._lastTimeEmit = 0;
        self._emit("time", { position: self.position, duration: self.duration });
        self._updatePositionState(true);
        self._change();
      });

      audio.addEventListener("ended", function () {
        if (!self._episode || !self._mediaIsCurrent()) return;
        self._onEnded();
      });

      audio.addEventListener("error", function () {
        if (!self._episode || !self._mediaIsCurrent()) return;
        self._fail(ERROR_TEXT);
      });
    }

    _onLoadedMetadata(token) {
      this._duration = seconds(this.audio ? this.audio.duration : 0);
      if (this._pendingStartAt !== null && this._pendingToken === token) {
        var target = this._pendingStartAt;
        var duration = this.duration;
        if (duration > 0 && target >= duration - 1) target = 0;
        if (duration > 0) target = Math.min(target, duration);
        target = Math.max(0, target);
        try {
          if (this.audio) this.audio.currentTime = target;
        } catch (error) {}
        this._pendingStartAt = null;
      }
      this._lastTimeEmit = 0;
      this._emit("time", { position: this.position, duration: this.duration });
      this._updateMediaSession();
      this._updatePositionState(true);
      this._savePlayerState();
      this._change();
    }

    _onTimeUpdate() {
      var now = Date.now();
      if (now - this._lastTimeEmit >= 250) {
        this._lastTimeEmit = now;
        this._emit("time", { position: this.position, duration: this.duration });
        this._updatePositionState(false);
      }
      if (this.playing && now - this._lastProgressSave >= 5000) {
        this._lastProgressSave = now;
        this._persistProgress();
        this._savePlayerState();
      }
      if (!this._completed) {
        var duration = this.duration;
        if (duration > 0 && this.position / duration >= 0.95) this._persistProgress();
      }
    }

    _onEnded() {
      var episode = this._episode;
      if (!episode) return;

      this._playing = false;
      this._buffering = false;
      this._stopListening(true);
      this._persistProgress();
      this._updateSessionPlayback("paused");

      if (this._sleepAtEnd) {
        this._stopSleepClock();
        this._sleepUntil = 0;
        this._sleepAtEnd = false;
        try { if (this.audio) this.audio.pause(); } catch (error) {}
        this._savePlayerState();
        this._emit("sleep", { reason: "episode" });
        this._change();
        return;
      }

      var settings = this._settings();
      if (settings.autoplayNext && this._index >= 0 && this._index < this._queue.length - 1) {
        this._index++;
        this._loadEpisode(this._queue[this._index], true, null);
        return;
      }

      this._savePlayerState();
      this._emit("ended", { episode: episode });
      this._change();
    }

    _fail(message) {
      var text = message || ERROR_TEXT;
      var first = this._error !== text || !this._errorEmitted;

      this._playing = false;
      this._buffering = false;
      this._error = text;
      this._stopListening(true);
      try { if (this.audio) this.audio.pause(); } catch (error) {}
      this._updateSessionPlayback("paused");
      if (first) {
        this._errorEmitted = true;
        this._emit("error", { error: text, episode: this._episode });
      }
      this._change();
    }

    _requestPlay(token) {
      if (!this.audio) return Promise.resolve();
      var self = this;
      var result;

      try {
        result = this.audio.play();
      } catch (error) {
        if (token === this._generation) this._fail(ERROR_TEXT);
        return Promise.resolve();
      }

      if (this.audio && token === this._generation && !this._error) {
        this._playing = true;
        this._startListening();
        this._updateSessionPlayback("playing");
        this._change();
      }

      if (!result || typeof result.then !== "function") {
        return Promise.resolve();
      }

      return result.then(function () {}, function (error) {
        if (token !== self._generation) return;
        if (error && error.name === "AbortError") return;
        if (error && error.name === "NotAllowedError") {
          self._playing = false;
          self._buffering = false;
          self._error = AUTOPLAY_BLOCKED;
          self._errorEmitted = true;
          self._stopListening(true);
          self._updateSessionPlayback("paused");
          self._emit("error", { error: AUTOPLAY_BLOCKED, episode: self._episode });
          self._change();
          return;
        }
        self._fail(ERROR_TEXT);
      });
    }

    /* --------------------------------------------------------------- queue */

    _findEpisodeIndex(id) {
      var key = String(id);
      for (var i = 0; i < this._queue.length; i++) {
        if (String(this._queue[i].id) === key) return i;
      }
      return -1;
    }

    _setQueue(episode, list) {
      var items = [];
      if (Array.isArray(list)) {
        for (var i = 0; i < list.length; i++) {
          if (list[i] && typeof list[i] === "object") items.push(list[i]);
        }
      }
      var index = -1;
      var key = String(episode.id);
      for (var j = 0; j < items.length; j++) {
        if (String(items[j].id) === key) {
          index = j;
          items[j] = episode;
          break;
        }
      }
      if (index < 0) {
        items.unshift(episode);
        index = 0;
      }
      this._queue = items;
      this._index = index;
    }

    setQueue(list) {
      var items = [];
      if (Array.isArray(list)) {
        for (var i = 0; i < list.length; i++) {
          if (list[i] && typeof list[i] === "object") items.push(list[i]);
        }
      }
      this._queue = items;
      this._index = this._episode ? this._findEpisodeIndex(this._episode.id) : -1;
      if (this._index >= 0) this._queue[this._index] = this._episode;
      this._savePlayerState();
      this._change();
      return this._queue.slice();
    }

    enqueue(episode, opts) {
      if (!episode || typeof episode !== "object") return -1;
      if (this._findEpisodeIndex(episode.id) >= 0) return -1;

      if (this._episode && this._findEpisodeIndex(this._episode.id) < 0) {
        this._queue.unshift(this._episode);
      }
      this._index = this._episode ? this._findEpisodeIndex(this._episode.id) : -1;

      var options = opts || {};
      var index = options.next && this._index >= 0
        ? this._index + 1
        : this._queue.length;
      this._queue.splice(index, 0, episode);
      if (this._episode) this._index = this._findEpisodeIndex(this._episode.id);

      this._savePlayerState();
      this._change();
      return index;
    }

    removeFromQueue(episodeId) {
      if (episodeId === null || episodeId === undefined) return false;
      var index = this._findEpisodeIndex(episodeId);
      if (index < 0) return false;

      var key = String(episodeId);
      var current = !!this._episode && String(this._episode.id) === key;
      this._queue.splice(index, 1);

      if (current) {
        /* The episode keeps playing but is no longer in the queue. Point the
           index at the slot just before the item that followed it so next()
           and canNext still work. */
        this._index = index - 1;
      } else if (this._index > index) {
        this._index--;
      }
      if (!this._queue.length) this._index = -1;

      this._savePlayerState();
      this._change();
      return true;
    }

    moveInQueue(episodeId, delta) {
      if (episodeId === null || episodeId === undefined) return false;
      var index = this._findEpisodeIndex(episodeId);
      if (index < 0) return false;

      var step = Number(delta);
      if (!isFinite(step) || step === 0) return false;
      var distance = Math.max(1, Math.floor(Math.abs(step)));
      var target = index + (step < 0 ? -distance : distance);
      if (target < 0) target = 0;
      if (target >= this._queue.length) target = this._queue.length - 1;
      if (target === index) return false;

      var item = this._queue.splice(index, 1)[0];
      this._queue.splice(target, 0, item);

      if (this._episode) {
        var current = this._findEpisodeIndex(this._episode.id);
        if (current >= 0) this._index = current;
      }

      this._savePlayerState();
      this._change();
      return true;
    }

    clearQueue(options) {
      var keepCurrent = !(options && options.keepCurrent === false);
      if (keepCurrent && this._episode) {
        this._queue = [this._episode];
        this._index = 0;
      } else {
        this._queue = [];
        this._index = -1;
      }
      this._savePlayerState();
      this._change();
    }

    playNext(episode) {
      if (!episode || typeof episode !== "object") return -1;
      if (this._findEpisodeIndex(episode.id) >= 0) return -1;

      var index = this._episode ? this._findEpisodeIndex(this._episode.id) : -1;
      var at = 0;
      if (index >= 0) {
        at = index + 1;
      } else if (this._episode && this._index >= 0) {
        at = this._index + 1;
      }
      if (at < 0) at = 0;
      if (at > this._queue.length) at = this._queue.length;

      this._queue.splice(at, 0, episode);

      this._savePlayerState();
      this._change();
      return at;
    }

    playEpisode(episode, opts) {
      if (!episode || typeof episode !== "object") return;

      var options = opts || {};
      var autoplay = options.autoplay !== false;
      var startAt = options.startAt === undefined || options.startAt === null
        ? null
        : Number(options.startAt);
      if (startAt !== null && !isFinite(startAt)) startAt = null;

      var same = !!(this._episode &&
        String(this._episode.id) === String(episode.id) &&
        this._episode.audio === episode.audio);

      if (Array.isArray(options.queue)) {
        this._setQueue(episode, options.queue);
      } else if (!same || !this._queue.length) {
        this._setQueue(episode, [episode]);
      } else {
        this._index = this._findEpisodeIndex(episode.id);
      }

      if (same && this._expectedSrc) {
        if (startAt !== null) {
          var metadataReady = false;
          try {
            metadataReady = !!(this.audio && this.audio.readyState >= 1 &&
              isFinite(this.audio.duration));
          } catch (metadataError) {}
          if (!metadataReady) {
            this._pendingStartAt = startAt;
            this._pendingToken = this._generation;
          }
          this.seek(startAt);
        }
        if (autoplay) this.play();
        else this.pause();
        this._updateMediaSession();
        this._savePlayerState();
        this._change();
        return;
      }

      this._clearSleepTimer(true);
      this._loadEpisode(episode, autoplay, startAt);
    }

    _loadEpisode(episode, autoplay, startAt) {
      if (this._episode &&
          String(this._episode.id) !== String(episode.id)) {
        this._persistProgress();
        this._savePlayerState();
      }
      this._stopListening(true);

      var token = ++this._generation;

      this._episode = episode;
      this._playing = false;
      this._buffering = !!autoplay;
      this._error = null;
      this._errorEmitted = false;
      this._completed = false;
      this._duration = seconds(episode.duration);
      this._pendingStartAt = startAt === null || startAt === undefined
        ? null
        : Math.max(0, Number(startAt) || 0);
      this._pendingToken = token;
      this._expectedSrc = "";
      this._lastTimeEmit = 0;
      this._lastProgressSave = 0;
      this._listenAccum = 0;

      this._applyPlaybackPrefs();
      this._updateMediaSession();

      var src = typeof episode.audio === "string" ? episode.audio : "";
      if (!src) {
        this._fail(ERROR_TEXT);
        return;
      }

      try {
        this.audio.src = src;
        this._expectedSrc = this.audio.src || src;
        try { this.audio.currentTime = 0; } catch (positionError) {}
        this.audio.load();
        this._applyPlaybackPrefs();
        if (this._sleepFadeActive) {
          this._applySleepFadeVolume(this._sleepFadeProgress());
        }
      } catch (error) {
        this._fail(ERROR_TEXT);
        return;
      }

      this._savePlayerState();
      this._change();

      if (autoplay) this._requestPlay(token);
    }

    play() {
      if (!this._episode || !this.audio) return Promise.resolve();
      if (!this._expectedSrc && this._episode.audio) {
        this._loadEpisode(this._episode, true, null);
        return Promise.resolve();
      }
      if (this.audio.ended) this.seek(0);
      return this._requestPlay(this._generation);
    }

    pause() {
      if (!this.audio) return;
      this._playing = false;
      try { this.audio.pause(); } catch (error) {}
      this._stopListening(true);
      this._persistProgress();
      this._savePlayerState();
      this._updateSessionPlayback("paused");
      this._updatePositionState(true);
      this._change();
    }

    toggle() {
      if (!this._episode) return;
      if (this.playing) this.pause();
      else this.play();
    }

    stop() {
      this._generation++;
      this._clearSleepTimer(true);
      this._playing = false;
      this._buffering = false;
      this._error = null;
      this._errorEmitted = false;

      try {
        if (this.audio) {
          this.audio.pause();
          if (typeof this.audio.removeAttribute === "function") {
            this.audio.removeAttribute("src");
          } else {
            this.audio.src = "";
          }
          this.audio.load();
        }
      } catch (error) {}

      this._stopListening(true);
      this._persistProgress();
      this._episode = null;
      this._queue = [];
      this._index = -1;
      this._expectedSrc = "";
      this._pendingStartAt = null;
      this._pendingToken = 0;
      this._duration = 0;
      this._completed = false;

      this._updateMediaSession();
      this._storeCall("savePlayerState", [null]);
      this._change();
    }

    next(manual) {
      if (!this._queue.length) return false;
      var index = this._index + 1;
      if (index >= this._queue.length) {
        if (manual) this.pause();
        return false;
      }
      this._clearSleepTimer(true);
      this._index = index;
      this._loadEpisode(this._queue[index], true, null);
      return true;
    }

    previous() {
      if (!this._episode) {
        if (this._queue.length) {
          this._index = 0;
          this._loadEpisode(this._queue[0], true, null);
        }
        return;
      }
      if (this.position > 5) {
        this.seek(0);
        return;
      }
      if (this._findEpisodeIndex(this._episode.id) < 0 && this._index >= 0) {
        /* Current was removed from the queue. _index points at the item just
           before the slot it used to occupy. */
        this._clearSleepTimer(true);
        this._loadEpisode(this._queue[this._index], true, null);
        return;
      }
      if (this._index > 0) {
        this._clearSleepTimer(true);
        this._index--;
        this._loadEpisode(this._queue[this._index], true, null);
        return;
      }
      this.seek(0);
    }

    seek(secondsValue) {
      if (!this._episode || !this.audio) return;
      if (secondsValue === null || secondsValue === undefined || secondsValue === "") return;
      var target = Number(secondsValue);
      if (!isFinite(target)) return;
      var duration = this.duration;
      if (duration > 0) target = Math.min(target, duration);
      target = Math.max(0, target);
      try {
        this.audio.currentTime = target;
      } catch (error) {
        return;
      }
      this._lastTimeEmit = 0;
      this._emit("time", { position: target, duration: duration });
      this._updatePositionState(true);
      this._change();
    }

    seekToPercent(percent) {
      if (percent === null || percent === undefined || percent === "") return;
      var value = Number(percent);
      if (!isFinite(value)) return;
      value = Math.max(0, Math.min(100, value));
      this.seek(this.duration * (value / 100));
    }

    skip(deltaSeconds) {
      var settings = this._settings();
      var delta = deltaSeconds;
      if (delta === undefined || delta === null) delta = settings.skipForward;
      delta = Number(delta);
      if (!isFinite(delta) || delta === 0) return;
      this.seek(this.position + delta);
    }

    seekBy(deltaSeconds) {
      this.skip(deltaSeconds);
    }

    /* ---------------------------------------------------------- preferences */

    setRate(rate) {
      var value = Number(rate);
      if (rate === null || rate === undefined || rate === "" || !isFinite(value)) return;
      value = Math.max(0.5, Math.min(3, value));
      this._rate = value;
      try { if (this.audio) this.audio.playbackRate = value; } catch (error) {}
      this._updateSettings({ rate: value });
      this._savePlayerState();
      this._emit("rate", { rate: value });
      this._updatePositionState(true);
      this._change();
    }

    setVolume(volume) {
      var value = Number(volume);
      if (volume === null || volume === undefined || volume === "" || !isFinite(value)) return;
      value = Math.max(0, Math.min(1, value));
      this._volume = value;
      if (value > 0) this._muted = false;
      try { if (this.audio) this.audio.volume = value; } catch (error) {}
      try { if (this.audio) this.audio.muted = this._muted; } catch (error) {}
      if (this._sleepFadeActive) {
        this._applySleepFadeVolume(this._sleepFadeProgress());
      }
      this._updateSettings({ volume: value, muted: this._muted });
      this._emit("volume", { volume: value, muted: this._muted });
      this._change();
    }

    setMuted(muted) {
      this._muted = !!muted;
      try { if (this.audio) this.audio.muted = this._muted; } catch (error) {}
      this._updateSettings({ muted: this._muted });
      this._emit("volume", { volume: this._volume, muted: this._muted });
      this._change();
    }

    /* ----------------------------------------------------------- sleep timer */

    sleepTimer(minutes) {
      var value = Number(minutes);
      if (!isFinite(value)) value = 0;

      this._cancelSleepFade();
      this._stopSleepClock();
      this._sleepUntil = 0;
      this._sleepAtEnd = false;

      if (value === -1) {
        this._sleepAtEnd = true;
        this._change();
        return;
      }
      if (value <= 0) {
        this._change();
        return;
      }

      this._sleepUntil = Date.now() + value * 60000;
      var self = this;
      this._sleepTimer = global.setInterval(function () {
        self._sleepTick();
      }, 1000);
      if (this._sleepTimer && typeof this._sleepTimer.unref === "function") {
        this._sleepTimer.unref();
      }
      this._maybeStartSleepFade();
      this._change();
    }

    clearSleepTimer() {
      this._clearSleepTimer(false);
    }

    _clearSleepTimer(silent) {
      this._cancelSleepFade();
      this._stopSleepClock();
      this._sleepUntil = 0;
      this._sleepAtEnd = false;
      if (!silent) this._change();
    }

    _stopSleepClock() {
      if (this._sleepTimer) {
        global.clearInterval(this._sleepTimer);
        this._sleepTimer = 0;
      }
    }

    setSleepFade(secondsValue) {
      if (secondsValue === null || secondsValue === undefined || secondsValue === "") return;
      var value = Number(secondsValue);
      if (!isFinite(value)) return;
      value = Math.max(0, Math.min(30, value));
      this._sleepFadeSeconds = value;
      if (value === 0) this._cancelSleepFade();
      this._change();
    }

    _sleepFadeProgress() {
      if (!this._sleepFadeActive || !(this._sleepFadeDuration > 0)) return 0;
      var elapsed = Date.now() - this._sleepFadeStartedAt;
      return Math.max(0, Math.min(1, elapsed / this._sleepFadeDuration));
    }

    _applySleepFadeVolume(progress) {
      var ratio = clamp(progress, 0, 1, 0);
      var value = this._volume * (1 - ratio);
      if (!isFinite(value)) value = 0;
      value = Math.max(0, Math.min(1, value));
      try { if (this.audio) this.audio.volume = value; } catch (error) {}
    }

    _restoreVolume() {
      try { if (this.audio) this.audio.volume = this._volume; } catch (error) {}
    }

    _cancelSleepFade() {
      this._stopSleepFadeClock();
      if (!this._sleepFadeActive) return;
      this._sleepFadeActive = false;
      this._sleepFadeStartedAt = 0;
      this._sleepFadeDuration = 0;
      this._restoreVolume();
    }

    _stopSleepFadeClock() {
      if (this._sleepFadeTimer) {
        global.clearInterval(this._sleepFadeTimer);
        this._sleepFadeTimer = 0;
      }
      this._sleepFadeToken++;
    }

    _maybeStartSleepFade() {
      if (this._sleepAtEnd || !this._sleepUntil) return;
      if (this._sleepFadeActive || this._sleepFadeSeconds <= 0) return;
      var remaining = this._sleepUntil - Date.now();
      if (remaining <= 0) return;
      if (remaining > this._sleepFadeSeconds * 1000) return;
      this._startSleepFade(remaining);
    }

    _startSleepFade(remaining) {
      var wait = Number(remaining);
      if (!isFinite(wait) || wait <= 0) wait = 0;
      var duration = Math.min(this._sleepFadeSeconds * 1000, wait);
      if (!(duration > 0)) duration = 1;

      this._sleepFadeActive = true;
      this._sleepFadeStartedAt = Date.now();
      this._sleepFadeDuration = duration;
      var token = ++this._sleepFadeToken;
      this._applySleepFadeVolume(0);

      var self = this;
      this._sleepFadeTimer = global.setInterval(function () {
        self._sleepFadeTick(token);
      }, 100);
      if (this._sleepFadeTimer && typeof this._sleepFadeTimer.unref === "function") {
        this._sleepFadeTimer.unref();
      }
    }

    _sleepFadeTick(token) {
      if (token !== this._sleepFadeToken || !this._sleepFadeActive) return;
      if (!this._sleepUntil) {
        this._cancelSleepFade();
        return;
      }

      var now = Date.now();
      if (now >= this._sleepUntil) {
        this._finishSleep("timer");
        return;
      }

      var progress = this._sleepFadeDuration > 0
        ? (now - this._sleepFadeStartedAt) / this._sleepFadeDuration
        : 1;
      if (progress >= 1) {
        this._finishSleep("timer");
        return;
      }
      this._applySleepFadeVolume(progress);
    }

    _finishSleep(reason) {
      var wasFading = this._sleepFadeActive;
      this._stopSleepFadeClock();
      if (wasFading) {
        try { if (this.audio) this.audio.volume = 0; } catch (error) {}
      }
      this._sleepFadeActive = false;
      this._sleepFadeStartedAt = 0;
      this._sleepFadeDuration = 0;

      this._stopSleepClock();
      this._sleepUntil = 0;
      this._sleepAtEnd = false;
      this._playing = false;
      try { if (this.audio) this.audio.pause(); } catch (error) {}
      this._stopListening(true);
      this._persistProgress();
      this._savePlayerState();
      if (wasFading) this._restoreVolume();
      this._updateSessionPlayback("paused");
      this._emit("sleep", { reason: reason || "timer" });
      this._change();
    }

    _sleepTick() {
      if (!this._sleepUntil) return;
      if (Date.now() >= this._sleepUntil) {
        this._finishSleep("timer");
        return;
      }
      this._maybeStartSleepFade();
    }

    /* -------------------------------------------------------- media session */

    _bindMediaSession() {
      var nav = global.navigator;
      if (!nav || !("mediaSession" in nav) || !nav.mediaSession) return;
      var session = nav.mediaSession;
      var self = this;
      var bind = function (action, handler) {
        try {
          if (typeof session.setActionHandler === "function") {
            session.setActionHandler(action, handler);
          }
        } catch (error) {}
      };

      bind("play", function () { self.play(); });
      bind("pause", function () { self.pause(); });
      bind("stop", function () { self.stop(); });
      bind("previoustrack", function () { self.previous(); });
      bind("nexttrack", function () { self.next(true); });
      bind("seekbackward", function (details) {
        var offset = details && details.seekOffset > 0
          ? details.seekOffset
          : self._settings().skipBack;
        self.seekBy(-offset);
      });
      bind("seekforward", function (details) {
        var offset = details && details.seekOffset > 0
          ? details.seekOffset
          : self._settings().skipForward;
        self.seekBy(offset);
      });
      bind("seekto", function (details) {
        if (details && typeof details.seekTime === "number") self.seek(details.seekTime);
      });
    }

    _updateMediaSession() {
      var nav = global.navigator;
      if (!nav || !("mediaSession" in nav) || !nav.mediaSession) return;
      var session = nav.mediaSession;
      var episode = this._episode;

      if (!episode) {
        try { session.metadata = null; } catch (error) {}
        return;
      }
      if (typeof global.MediaMetadata !== "function") return;

      var artwork = this._artwork(episode);
      try {
        session.metadata = new global.MediaMetadata({
          title: episode.title || "Episode",
          artist: episode.podcastAuthor || episode.podcastTitle || "Podcast",
          album: episode.podcastTitle || "MUZIC Podcasts",
          artwork: artwork
        });
      } catch (error) {}
    }

    _artwork(episode) {
      var big = "";
      var small = "";
      if (typeof episode.art === "string" && /^https:\/\//i.test(episode.art)) big = episode.art;
      if (typeof episode.artSmall === "string" && /^https:\/\//i.test(episode.artSmall)) {
        small = episode.artSmall;
      }

      var list = [];
      if (big) list.push({ src: big, sizes: "600x600" });
      if (small && small !== big) list.push({ src: small, sizes: "160x160" });
      if (!big && small) list.push({ src: small, sizes: "160x160" });
      return list;
    }

    _updateSessionPlayback(state) {
      var nav = global.navigator;
      if (!nav || !("mediaSession" in nav) || !nav.mediaSession) return;
      try { nav.mediaSession.playbackState = state; } catch (error) {}
    }

    _updatePositionState(force) {
      var nav = global.navigator;
      if (!nav || !("mediaSession" in nav) || !nav.mediaSession) return;
      var session = nav.mediaSession;
      if (typeof session.setPositionState !== "function") return;
      var duration = this.duration;
      if (!(duration > 0)) return;

      var now = Date.now();
      if (!force && now - this._lastPositionState < 900) return;
      this._lastPositionState = now;

      try {
        session.setPositionState({
          duration: duration,
          playbackRate: this._rate || 1,
          position: Math.min(Math.max(0, this.position), duration)
        });
      } catch (error) {}
    }

    /* -------------------------------------------------------------- window */

    _bindWindow() {
      if (typeof global.addEventListener !== "function") return;
      var self = this;

      var external = function (event) {
        var detail = event && event.detail;
        if (detail && detail.playing === false) return;
        if (!self._episode || self._externalPause) return;
        self._externalPause = true;
        try { self.pause(); } finally { self._externalPause = false; }
      };

      var persist = function () {
        self._flushListening();
        self._persistProgress();
        self._savePlayerState();
      };

      this._windowHandlers = [
        ["muzic:localplay", external],
        ["muzic:radiochange", external],
        ["pagehide", persist],
        ["beforeunload", persist]
      ];

      for (var i = 0; i < this._windowHandlers.length; i++) {
        try {
          global.addEventListener(this._windowHandlers[i][0], this._windowHandlers[i][1]);
        } catch (error) {}
      }
    }
  }

  Muzic.PodcastAudio = PodcastAudio;
})(window);
