/* MUZIC web player — playback engine.
   Owns the single <audio> element, the queue, shuffle/repeat order and the
   Media Session bridge. It has no DOM knowledge beyond that element. */
(function (global) {
  "use strict";

  var Muzic = global.Muzic = global.Muzic || {};

  function shuffleInPlace(items) {
    for (var i = items.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var value = items[i];
      items[i] = items[j];
      items[j] = value;
    }
    return items;
  }

  class AudioEngine extends EventTarget {
    constructor(audio) {
      super();
      this.audio = audio;
      this.queue = [];
      this.index = -1;
      this.shuffle = false;
      this.repeat = "off";
      this._shuffleOrder = [];
      this._shufflePos = -1;
      this._volume = 0.82;
      this._muted = false;
      this._positionTick = 0;
      this._loadToken = 0;
      this.resolveTrack = null;

      try {
        var saved = localStorage.getItem("muzic-player-volume");
        if (saved !== null) {
          var parsed = Number(saved);
          if (isFinite(parsed) && parsed >= 0 && parsed <= 1) this._volume = parsed;
        }
      } catch (error) { /* private mode */ }

      this._bindAudio();
      this._bindMediaSession();
      this.audio.volume = this._volume;
    }

    get track() {
      return this.index >= 0 && this.queue[this.index] ? this.queue[this.index] : null;
    }

    get playing() {
      return !this.audio.paused && !this.audio.ended && this.audio.readyState > 2;
    }

    get volume() {
      return this._volume;
    }

    get muted() {
      return this._muted;
    }

    _emit(name, detail) {
      this.dispatchEvent(new CustomEvent(name, { detail: detail || {} }));
    }

    _bindAudio() {
      var audio = this.audio;

      audio.addEventListener("play", () => {
        if ("mediaSession" in navigator) navigator.mediaSession.playbackState = "playing";
        this._emit("state", { playing: true });
      });
      audio.addEventListener("pause", () => {
        if ("mediaSession" in navigator) navigator.mediaSession.playbackState = "paused";
        this._emit("state", { playing: false });
      });
      audio.addEventListener("loadedmetadata", () => {
        if (this.track) {
          this.track.duration = isFinite(audio.duration) ? audio.duration : 0;
          this._emit("duration", { track: this.track, duration: this.track.duration });
        }
      });
      audio.addEventListener("timeupdate", () => {
        this._emit("time", {
          current: audio.currentTime || 0,
          duration: isFinite(audio.duration) ? audio.duration : 0
        });
        this._updatePositionState();
      });
      audio.addEventListener("ended", () => {
        this._emit("state", { playing: false });
        this.next(false);
      });
      audio.addEventListener("error", () => {
        this._emit("error", {
          track: this.track,
          code: audio.error ? audio.error.code : 0
        });
      });
    }

    _bindMediaSession() {
      if (!("mediaSession" in navigator)) return;
      var session = navigator.mediaSession;

      var bind = function (action, handler) {
        try { session.setActionHandler(action, handler); } catch (error) { /* unsupported */ }
      };

      bind("play", () => this.play());
      bind("pause", () => this.pause());
      bind("previoustrack", () => this.previous());
      bind("nexttrack", () => this.next(true));
      bind("seekbackward", (details) => this.seekBy(-(details.seekOffset || 10)));
      bind("seekforward", (details) => this.seekBy(details.seekOffset || 10));
      bind("seekto", (details) => {
        if (typeof details.seekTime === "number") this.seek(details.seekTime);
      });
    }

    _updateMediaSession() {
      if (!("mediaSession" in navigator)) return;
      var track = this.track;
      if (!track) {
        navigator.mediaSession.metadata = null;
        return;
      }

      var artwork = [];
      if (track.coverUrl) {
        artwork = [{ src: track.coverUrl, sizes: "512x512",
          type: (track.coverBlob && track.coverBlob.type) || "image/jpeg" }];
      }
      try {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: track.title,
          artist: track.artist,
          album: track.album || "MUZIC",
          artwork: artwork
        });
      } catch (error) { /* older browser */ }
    }

    _updatePositionState() {
      if (!("mediaSession" in navigator) || !navigator.mediaSession.setPositionState) return;
      if (!this.track || !isFinite(this.audio.duration) || this.audio.duration <= 0) return;

      var now = Date.now();
      if (now - this._positionTick < 900) return;
      this._positionTick = now;
      try {
        navigator.mediaSession.setPositionState({
          duration: this.audio.duration,
          playbackRate: this.audio.playbackRate || 1,
          position: Math.min(this.audio.currentTime || 0, this.audio.duration)
        });
      } catch (error) { /* ignore */ }
    }

    setQueue(tracks) {
      var currentId = this.track ? this.track.id : "";
      this.queue = tracks ? tracks.slice() : [];
      if (!currentId) {
        this.index = -1;
        return;
      }
      this.index = this.queue.findIndex(function (track) { return track.id === currentId; });
      if (this.index < 0) {
        this.index = -1;
        this.audio.pause();
        this.audio.removeAttribute("src");
        this.audio.load();
        this._emit("trackchange", { track: null });
      } else if (this.shuffle) {
        this._rebuildShuffle(true);
      }
    }

    /* Let the library turn a restored File System handle into a playable URL
       just before the engine needs it. */
    setTrackResolver(resolver) {
      this.resolveTrack = typeof resolver === "function" ? resolver : null;
    }

    playTrack(track, queue) {
      if (queue) this.setQueue(queue);
      var index = this.queue.findIndex(function (item) { return item.id === track.id; });
      if (index < 0) index = -1;

      if (index >= 0 && index === this.index && this.audio.src) {
        this.toggle();
        return;
      }
      this._load(index, true);
    }

    /* Restore the last track without starting playback (browsers require a
       gesture for audio anyway). The saved position is applied as soon as the
       browser knows the duration. */
    prepare(track, queue, position) {
      if (!track) return;
      this.setQueue(queue);
      var index = this.queue.findIndex(function (item) { return item.id === track.id; });
      if (index < 0) return;

      this.index = index;
      this.audio.src = track.url;
      this.audio.load();
      this.audio.volume = this._muted ? 0 : this._volume;
      if (this.shuffle) this._rebuildShuffle(true);

      this._emit("trackchange", { track: track });
      this._updateMediaSession();

      var target = Math.max(0, Number(position) || 0);
      if (target > 0) {
        var applyPosition = () => {
          try {
            var duration = isFinite(this.audio.duration) ? this.audio.duration : target;
            /* A track saved right at its end should start over instead of
               reopening on a dead playhead. */
            var position = duration > 0 && target >= duration - 1 ? 0 : Math.min(target, duration);
            this.audio.currentTime = position;
          } catch (error) { /* metadata may be gone */ }
          this.audio.removeEventListener("loadedmetadata", applyPosition);
        };
        this.audio.addEventListener("loadedmetadata", applyPosition);
      }
    }

    async _load(index, autoplay) {
      var track = this.queue[index];
      if (!track) return;

      var token = ++this._loadToken;

      if (!track.url && this.resolveTrack) {
        try {
          await this.resolveTrack(track);
        } catch (error) {
          if (token === this._loadToken) {
            this._emit("trackunavailable", { track: track, error: error });
          }
          return;
        }
      }

      if (token !== this._loadToken) return;
      if (!track.url) {
        this._emit("trackunavailable", { track: track });
        return;
      }

      this.index = index;
      this.audio.src = track.url;
      this.audio.load();
      this.audio.volume = this._muted ? 0 : this._volume;
      if (this.shuffle) this._rebuildShuffle(true);

      this._emit("trackchange", { track: track });
      this._updateMediaSession();

      if (autoplay) {
        this.play();
      }
    }

    play() {
      if (!this.track) return Promise.resolve();
      var result = this.audio.play();
      if (result && result.catch) {
        result.catch((error) => {
          this._emit("playerror", { error: error });
        });
      }
      return result || Promise.resolve();
    }

    pause() {
      this.audio.pause();
    }

    toggle() {
      if (this.playing) this.pause();
      else this.play();
    }

    stop() {
      this.audio.pause();
      this.audio.removeAttribute("src");
      this.audio.load();
      this.index = -1;
      this._shuffleOrder = [];
      this._shufflePos = -1;
      this._emit("trackchange", { track: null });
      this._emit("state", { playing: false });
      if ("mediaSession" in navigator) navigator.mediaSession.metadata = null;
    }

    next(manual) {
      if (!this.queue.length) return;

      if (this.repeat === "one" && manual === false) {
        this.seek(0);
        this.play();
        return;
      }

      if (this.queue.length === 1) {
        if (manual || this.repeat === "all") {
          this.seek(0);
          this.play();
        } else {
          this._emit("state", { playing: false });
        }
        return;
      }

      var nextIndex = -1;

      if (this.shuffle) {
        if (!this._shuffleOrder.length) this._rebuildShuffle(false);
        this._shufflePos++;
        if (this._shufflePos >= this._shuffleOrder.length) {
          if (this.repeat === "all" || manual) {
            this._rebuildShuffle(false);
            this._shufflePos = 0;
          } else {
            this.audio.pause();
            this._emit("state", { playing: false });
            return;
          }
        }
        nextIndex = this._shuffleOrder[this._shufflePos];
      } else {
        nextIndex = this.index + 1;
        if (nextIndex >= this.queue.length) {
          if (this.repeat === "all" || manual) nextIndex = 0;
          else {
            this._emit("state", { playing: false });
            return;
          }
        }
      }

      if (this.queue[nextIndex]) this._load(nextIndex, true);
    }

    previous() {
      if (!this.queue.length) return;

      if (this.audio.currentTime > 4) {
        this.seek(0);
        return;
      }

      var previousIndex = -1;

      if (this.shuffle) {
        if (!this._shuffleOrder.length) this._rebuildShuffle(true);
        this._shufflePos--;
        if (this._shufflePos < 0) {
          if (this.repeat !== "all") {
            this._shufflePos = 0;
            this.seek(0);
            return;
          }
          this._rebuildShuffle(false);
          this._shufflePos = this._shuffleOrder.length - 1;
        }
        previousIndex = this._shuffleOrder[this._shufflePos];
      } else {
        previousIndex = this.index - 1;
        if (previousIndex < 0) previousIndex = this.queue.length - 1;
      }

      if (this.queue[previousIndex]) this._load(previousIndex, true);
    }

    _rebuildShuffle(includeCurrentFirst) {
      var current = this.index;
      var rest = [];
      for (var i = 0; i < this.queue.length; i++) {
        if (i !== current) rest.push(i);
      }
      shuffleInPlace(rest);

      if (includeCurrentFirst && current >= 0) {
        this._shuffleOrder = [current].concat(rest);
        this._shufflePos = 0;
      } else {
        this._shuffleOrder = rest;
        this._shufflePos = -1;
      }
    }

    setShuffle(enabled) {
      this.shuffle = !!enabled;
      if (this.shuffle) this._rebuildShuffle(true);
      else {
        this._shuffleOrder = [];
        this._shufflePos = -1;
      }
      this._emit("mode", { shuffle: this.shuffle, repeat: this.repeat });
    }

    setRepeat(mode) {
      this.repeat = mode === "all" || mode === "one" ? mode : "off";
      this._emit("mode", { shuffle: this.shuffle, repeat: this.repeat });
    }

    seek(seconds) {
      if (!this.track || !isFinite(this.audio.duration)) return;
      this.audio.currentTime = Math.max(0, Math.min(seconds, this.audio.duration));
    }

    seekBy(offset) {
      if (!this.track) return;
      this.seek((this.audio.currentTime || 0) + offset);
    }

    setVolume(value) {
      this._volume = Math.max(0, Math.min(1, Number(value)));
      this._muted = this._volume === 0;
      this.audio.volume = this._volume;
      try { localStorage.setItem("muzic-player-volume", String(this._volume)); } catch (error) {}
      this._emit("volume", { volume: this._volume, muted: this._muted });
    }

    toggleMute() {
      this._muted = !this._muted;
      this.audio.volume = this._muted ? 0 : this._volume;
      this._emit("volume", { volume: this._volume, muted: this._muted });
    }
  }

  Muzic.AudioEngine = AudioEngine;
})(window);
