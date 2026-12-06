/* MUZIC live radio — stream engine.
   One <audio> element, one live stream at a time. It owns buffering and error
   state, the optional station queue, the Media Session bridge and the sleep
   timer. It has no DOM knowledge beyond its audio element. */
(function (global) {
  "use strict";

  var Muzic = global.Muzic = global.Muzic || {};

  function canPlayHls() {
    try {
      var probe = document.createElement("audio");
      return !!probe.canPlayType("application/vnd.apple.mpegurl") ||
        !!probe.canPlayType("audio/mpegurl");
    } catch (error) {
      return false;
    }
  }

  var VOLUME_KEY = "muzic-radio-volume-v2";
  var LEGACY_VOLUME_KEY = "muzic-radio-volume";
  var DEFAULT_VOLUME = 0.85;

  function parseVolume(raw) {
    /* localStorage.getItem() returns null when a key is absent. Number(null)
       is 0, which used to leave every new visitor permanently muted. Only a
       real, non-empty numeric string is a valid saved level. */
    if (raw === null || raw === undefined) return null;
    var text = String(raw).trim();
    if (!text) return null;
    var value = Number(text);
    if (!isFinite(value) || value < 0 || value > 1) return null;
    return value;
  }

  function readVolume() {
    try {
      var current = parseVolume(localStorage.getItem(VOLUME_KEY));
      if (current !== null) return current;

      /* Carry over a deliberate old setting, but never the accidental 0 that
         older versions could write just because the key was missing. */
      var legacy = parseVolume(localStorage.getItem(LEGACY_VOLUME_KEY));
      if (legacy !== null && legacy > 0) {
        try { localStorage.setItem(VOLUME_KEY, String(legacy)); } catch (error) {}
        return legacy;
      }
    } catch (error) {}
    return DEFAULT_VOLUME;
  }

  function errorMessage(error, insecureTried) {
    if (!error) return "This stream could not be opened.";
    switch (error.code) {
      case 1: return "Playback was interrupted.";
      case 2:
        return insecureTried
          ? "Couldn't reach this station's secure stream. It publishes an insecure HTTP address, and browsers block that on a secure page."
          : "Couldn't reach this stream. It may be offline or unavailable in your region.";
      case 3: return "Your browser cannot decode this stream's audio format.";
      case 4:
        return insecureTried
          ? "This station only offers an insecure HTTP stream. The secure site tried its HTTPS address, but it could not be played."
          : "This stream is unavailable right now. The station may be offline or using a format this browser cannot play.";
      default: return "This stream is unavailable right now.";
    }
  }

  class RadioAudio extends EventTarget {
    constructor(audio) {
      super();
      this.audio = audio || new Audio();
      this.audio.preload = "none";
      this.station = null;
      this.queue = [];
      this.index = -1;
      this.playing = false;
      this.buffering = false;
      this.error = null;
      this.sleepUntil = 0;
      this._timer = 0;
      this._loadToken = 0;
      this._volume = readVolume();
      this._muted = this._volume === 0;
      this._lastAudible = this._volume > 0 ? this._volume : DEFAULT_VOLUME;
      this._intentionalStop = false;
      this._insecureTried = false;
      this._hls = canPlayHls();

      this._applyVolume();
      this._bindAudio();
      this._bindMediaSession();
    }

    _applyVolume() {
      /* Keep <audio>.muted false so the volume level remains the single source
         of truth, and make sure a loaded stream always starts audible. */
      if (!this.audio) return;
      this.audio.muted = false;
      this.audio.volume = (!this._muted && this._volume > 0) ? this._volume : 0;
    }

    _saveVolume() {
      try { localStorage.setItem(VOLUME_KEY, String(this._volume)); } catch (error) {}
    }

    _errorText(error) {
      return errorMessage(error, this._insecureTried);
    }

    get current() {
      return this.station;
    }

    _emit(name, detail) {
      this.dispatchEvent(new CustomEvent(name, { detail: detail || {} }));
    }

    _setState(patch) {
      if (Object.prototype.hasOwnProperty.call(patch, "playing")) this.playing = !!patch.playing;
      if (Object.prototype.hasOwnProperty.call(patch, "buffering")) this.buffering = !!patch.buffering;
      if (Object.prototype.hasOwnProperty.call(patch, "error")) this.error = patch.error || null;
      this._emit("state", {
        playing: this.playing,
        buffering: this.buffering,
        error: this.error
      });
    }

    _bindAudio() {
      var audio = this.audio;

      audio.addEventListener("loadstart", () => {
        this._setState({ buffering: true, error: null });
      });
      audio.addEventListener("waiting", () => {
        this._setState({ buffering: true });
      });
      audio.addEventListener("playing", () => {
        this._applyVolume();
        if ("mediaSession" in navigator) navigator.mediaSession.playbackState = "playing";
        this._setState({ playing: true, buffering: false, error: null });
      });
      audio.addEventListener("pause", () => {
        if ("mediaSession" in navigator) navigator.mediaSession.playbackState = "paused";
        this._setState({ playing: false, buffering: false });
      });
      audio.addEventListener("canplay", () => {
        this._setState({ buffering: false });
      });
      audio.addEventListener("stalled", () => {
        if (!audio.paused) this._setState({ buffering: true });
      });
      audio.addEventListener("ended", () => {
        this._setState({ playing: false, buffering: false });
        if (this.queue.length > 1) this.next(false);
      });
      audio.addEventListener("error", () => {
        if (this._intentionalStop) return;
        this._setState({
          playing: false,
          buffering: false,
          error: this._errorText(audio.error)
        });
      });
    }

    _bindMediaSession() {
      if (!("mediaSession" in navigator)) return;
      var session = navigator.mediaSession;
      var bind = function (action, handler) {
        try { session.setActionHandler(action, handler); } catch (error) {}
      };
      bind("play", () => this.play());
      bind("pause", () => this.pause());
      bind("stop", () => this.stop());
      bind("previoustrack", () => this.previous());
      bind("nexttrack", () => this.next(true));
    }

    _updateMediaSession() {
      if (!("mediaSession" in navigator)) return;
      var station = this.station;
      if (!station) {
        navigator.mediaSession.metadata = null;
        return;
      }
      var artwork = [];
      if (station.favicon && /^https:\/\//i.test(station.favicon)) {
        artwork = [{ src: station.favicon, sizes: "512x512" }];
      }
      try {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: station.name,
          artist: Muzic.RadioUtil.place(station) || "Live radio",
          album: "MUZIC · Live radio",
          artwork: artwork
        });
      } catch (error) {}
    }

    setQueue(stations, startIndex) {
      this.queue = Array.isArray(stations) ? stations.slice() : [];
      this.index = Math.max(-1, Math.min(this.queue.length - 1, Number(startIndex)));
      this._emit("queue", { queue: this.queue.slice(), index: this.index });
    }

    _streamUrl(station) {
      /* GitHub Pages is HTTPS and browsers refuse mixed-content audio, so the
         site always tries the HTTPS form of a station's stream. An HTTP-only
         station is reported clearly instead of silently failing. */
      var original = Muzic.RadioUtil.httpUrl(station.streamOriginal || station.stream);
      var upgraded = Muzic.RadioUtil.upgradedUrl(station.stream, true);
      if (!upgraded) {
        return { url: "", reason: "This station does not publish a playable stream address." };
      }
      return {
        url: upgraded,
        insecure: original.indexOf("http://") === 0
      };
    }

    playStation(station, queue, index) {
      if (!station) return;
      if (Array.isArray(queue) && queue.length) {
        var found = Math.max(0, queue.findIndex(function (entry) { return entry.id === station.id; }));
        this.setQueue(queue, index === undefined ? found : index);
      } else if (!this.queue.length) {
        this.setQueue([station], 0);
      }

      var same = this.station && this.station.id === station.id;
      if (same && this.audio.src && !this.audio.paused && !this.error) {
        this._emit("stationchange", { station: this.station, queue: this.queue.slice(), index: this.index });
        return;
      }

      this.station = station;
      this.error = null;
      this._intentionalStop = false;
      this._emit("stationchange", { station: station, queue: this.queue.slice(), index: this.index });
      this._updateMediaSession();
      this._load(true);
    }

    _load(autoplay) {
      var station = this.station;
      if (!station) return;
      if (station.hls && !this._hls) {
        this._setState({
          playing: false,
          buffering: false,
          error: "HLS radio streams are not supported by this browser."
        });
        return;
      }

      var resolved = this._streamUrl(station);
      if (!resolved.url) {
        this._setState({ playing: false, buffering: false, error: resolved.reason });
        return;
      }

      var token = ++this._loadToken;
      this._insecureTried = !!resolved.insecure;
      this._setState({ buffering: true, error: null });
      this.audio.src = resolved.url;
      this._applyVolume();
      this.audio.load();

      if (!autoplay) return;
      var attempt = this.audio.play();
      if (attempt && attempt.catch) {
        attempt.catch((error) => {
          if (token !== this._loadToken) return;
          if (error && error.name === "AbortError") return;
          if (error && error.name === "NotAllowedError") {
            this._setState({
              playing: false,
              buffering: false,
              error: "Tap play to start the live stream."
            });
            return;
          }
          this._setState({
            playing: false,
            buffering: false,
            error: this._errorText(this.audio.error)
          });
        });
      }
    }

    play() {
      if (!this.station) return Promise.resolve();
      if (this.audio.src && this.audio.paused) {
        this._intentionalStop = false;
        var attempt = this.audio.play();
        if (attempt && attempt.catch) {
          attempt.catch((error) => {
            if (error && error.name === "AbortError") return;
            this._setState({
              playing: false,
              buffering: false,
              error: this._errorText(this.audio.error)
            });
          });
        }
        return attempt || Promise.resolve();
      }
      this._load(true);
      return Promise.resolve();
    }

    pause() {
      this.audio.pause();
    }

    toggle() {
      if (!this.station) return;
      if (this.playing || (!this.audio.paused && !this.error)) this.pause();
      else this.play();
    }

    stop() {
      this._intentionalStop = true;
      this._loadToken++;
      this.audio.pause();
      this.audio.removeAttribute("src");
      this.audio.load();
      this.station = null;
      this.queue = [];
      this.index = -1;
      this.setSleepTimer(0);
      this._setState({ playing: false, buffering: false, error: null });
      this._emit("stationchange", { station: null, queue: [], index: -1 });
      if ("mediaSession" in navigator) navigator.mediaSession.metadata = null;
    }

    retry() {
      if (!this.station) return;
      this._intentionalStop = false;
      this._load(true);
    }

    next(manual) {
      if (this.queue.length < 2) return;
      var index = this.index + 1;
      if (index >= this.queue.length) {
        if (!manual) return;
        index = 0;
      }
      this.index = index;
      this.station = this.queue[index];
      this.error = null;
      this._emit("stationchange", { station: this.station, queue: this.queue.slice(), index: this.index });
      this._updateMediaSession();
      this._load(true);
    }

    previous() {
      if (this.queue.length < 2) return;
      var index = this.index - 1;
      if (index < 0) index = this.queue.length - 1;
      this.index = index;
      this.station = this.queue[index];
      this.error = null;
      this._emit("stationchange", { station: this.station, queue: this.queue.slice(), index: this.index });
      this._updateMediaSession();
      this._load(true);
    }

    setSleepTimer(minutes) {
      if (this._timer) {
        global.clearInterval(this._timer);
        this._timer = 0;
      }
      var safe = Number(minutes);
      if (!isFinite(safe) || safe <= 0) {
        this.sleepUntil = 0;
        this._emit("sleep", { remaining: 0, minutes: 0 });
        return;
      }
      this.sleepUntil = Date.now() + safe * 60000;
      var tick = () => {
        var remaining = Math.max(0, this.sleepUntil - Date.now());
        this._emit("sleep", {
          remaining: remaining,
          minutes: Math.ceil(remaining / 60000)
        });
        if (remaining <= 0) {
          global.clearInterval(this._timer);
          this._timer = 0;
          this.sleepUntil = 0;
          this.pause();
          this._emit("sleep", { remaining: 0, minutes: 0, expired: true });
        }
      };
      tick();
      this._timer = global.setInterval(tick, 1000);
    }

    get sleepRemaining() {
      return this.sleepUntil ? Math.max(0, this.sleepUntil - Date.now()) : 0;
    }

    setVolume(value) {
      var volume = Number(value);
      if (!isFinite(volume)) return;
      volume = Math.max(0, Math.min(1, volume));
      this._volume = volume;
      if (volume > 0) {
        this._muted = false;
        this._lastAudible = volume;
      } else {
        /* An explicit 0 is a real user choice, so persist it and keep it. */
        this._muted = true;
      }
      this._applyVolume();
      this._saveVolume();
      this._emit("volume", { volume: this._volume, muted: this._muted });
    }

    toggleMute() {
      if (this._muted || this._volume <= 0) {
        this._muted = false;
        if (this._volume <= 0) this._volume = this._lastAudible || DEFAULT_VOLUME;
        this._saveVolume();
      } else {
        this._muted = true;
      }
      this._applyVolume();
      this._emit("volume", { volume: this._volume, muted: this._muted });
    }

    get volume() {
      return this._volume;
    }

    get muted() {
      return this._muted;
    }
  }

  Muzic.RadioAudio = RadioAudio;
})(window);
