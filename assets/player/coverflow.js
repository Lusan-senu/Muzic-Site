/* MUZIC web player — 3D coverflow.
   A horizontal stack of album covers drawn as thin slabs. Every slab turns
   edge-on to the viewer (spine text showing, like records on a shelf) and the
   one in the middle swings round to face you. Scrolling is native, so touch,
   trackpads and momentum all work; only the transforms are computed here.

   Markup contract (owned by player-app.js):
     viewport  .grid-wrap   – the scroll container
     stage     .album-grid  – holds .tile children, one per album
   Each .tile gets four faces: .tile-front, .tile-back, .tile-spine, .tile-edge. */
(function (global) {
  "use strict";

  var Muzic = global.Muzic = global.Muzic || {};

  var reduceMotion = global.matchMedia
    ? global.matchMedia("(prefers-reduced-motion: reduce)")
    : { matches: false };

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function smooth(t) {
    t = clamp(t, 0, 1);
    return t * t * (3 - 2 * t);
  }

  class Coverflow {
    constructor(viewport, stage, options) {
      this.viewport = viewport;
      this.stage = stage;
      this.options = options || {};
      this.onActivate = this.options.onActivate || function () {};
      this.onFocus = this.options.onFocus || function () {};

      this.tiles = [];
      this.focusIndex = -1;
      this.focusKey = "";

      /* geometry, set by layout() */
      this.size = 240;
      this.thick = 10;
      this.step = 40;      /* gap between neighbouring slabs */
      this.open = 160;     /* room kept either side of the centred cover */
      this.scrollStep = 70; /* scroll distance for one album */
      this.angle = 78;     /* degrees a slab is turned edge-on */
      this.reach = 12;
      this.lift = 0;       /* upward offset so the flow hugs the top */

      this._frame = 0;
      this._range = [0, -1];
      this._target = 0;
      this._animating = false;
      this._writing = false;
      this._snapTimer = 0;
      this._touching = false;
      this._dragging = false;
      this._dragMoved = false;
      this._lastInput = 0;
      this._resizeFrame = 0;

      /* Native scrolling needs real width, so the stage rides a sizer. */
      this.sizer = document.createElement("div");
      this.sizer.className = "flow-sizer";
      viewport.insertBefore(this.sizer, stage);
      this.sizer.appendChild(stage);

      this._bind();
      this.layout();
    }

    /* ---- setup ----------------------------------------------------------- */

    _bind() {
      var viewport = this.viewport;

      viewport.addEventListener("scroll", () => {
        if (!this._writing) {
          /* The visitor is dragging a scrollbar, swiping or using a trackpad. */
          this._lastInput = Date.now();
          this._animating = false;
          this._target = viewport.scrollLeft;
          this._scheduleSnap(150);
        }
        this._queueRender();
      }, { passive: true });

      viewport.addEventListener("wheel", (event) => {
        if (!this.tiles.length) return;
        var delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
        if (!delta) return;
        event.preventDefault();
        this._lastInput = Date.now();

        /* One mouse-wheel notch (~100) moves one album; trackpads send many
           small deltas and glide the same way. */
        var unit = event.deltaMode === 1 ? 33 : 1;
        var base = this._animating ? this._target : viewport.scrollLeft;
        this._moveTo(base + delta * unit * (this.scrollStep / 100), false);
        this._scheduleSnap(170);
      }, { passive: false });

      viewport.addEventListener("touchstart", () => {
        this._touching = true;
        this._animating = false;
        window.clearTimeout(this._snapTimer);
      }, { passive: true });
      var touchDone = () => {
        this._touching = false;
        this._scheduleSnap(120);
      };
      viewport.addEventListener("touchend", touchDone, { passive: true });
      viewport.addEventListener("touchcancel", touchDone, { passive: true });

      /* Mouse drag (touch already scrolls natively). */
      var startX = 0;
      var startLeft = 0;
      viewport.addEventListener("pointerdown", (event) => {
        if (event.pointerType !== "mouse" || event.button !== 0) return;
        this._dragging = true;
        this._dragMoved = false;
        startX = event.clientX;
        startLeft = viewport.scrollLeft;
        this._animating = false;
        window.clearTimeout(this._snapTimer);
      });
      window.addEventListener("pointermove", (event) => {
        if (!this._dragging) return;
        var dx = event.clientX - startX;
        if (!this._dragMoved && Math.abs(dx) > 5) {
          this._dragMoved = true;
          viewport.classList.add("is-dragging");
        }
        if (this._dragMoved) {
          this._lastInput = Date.now();
          this._write(startLeft - dx * 1.3);
        }
      });
      var dragEnd = () => {
        if (!this._dragging) return;
        this._dragging = false;
        viewport.classList.remove("is-dragging");
        if (this._dragMoved) this._scheduleSnap(30);
        /* Keep the flag until after the click that follows pointerup. */
        window.setTimeout(() => { this._dragMoved = false; }, 0);
      };
      window.addEventListener("pointerup", dragEnd);
      window.addEventListener("pointercancel", dragEnd);

      viewport.addEventListener("keydown", (event) => {
        var key = event.key;
        var handled = true;
        if (key === "ArrowLeft") this.goToIndex(this.focusIndex - 1);
        else if (key === "ArrowRight") this.goToIndex(this.focusIndex + 1);
        else if (key === "PageUp") this.goToIndex(this.focusIndex - 5);
        else if (key === "PageDown") this.goToIndex(this.focusIndex + 5);
        else if (key === "Home") this.goToIndex(0);
        else if (key === "End") this.goToIndex(this.tiles.length - 1);
        else if (key === "Enter") this._activate(this.focusIndex);
        else handled = false;
        if (handled) {
          event.preventDefault();
          event.stopPropagation();
          this._lastInput = Date.now();
        }
      });

      this.stage.addEventListener("click", (event) => {
        var tile = event.target.closest(".tile");
        if (!tile || this._dragMoved) return;
        var index = this.tiles.indexOf(tile);
        if (index < 0) return;
        this._lastInput = Date.now();
        /* First tap brings a cover to the middle, a tap on the middle plays it. */
        if (index === this.focusIndex) this._activate(index);
        else this.goToIndex(index);
      });

      if ("ResizeObserver" in window) {
        this._observer = new ResizeObserver(() => this.refresh());
        this._observer.observe(viewport);
      }
    }

    /* ---- geometry ---------------------------------------------------------- */

    refresh() {
      if (this._resizeFrame) return;
      this._resizeFrame = window.requestAnimationFrame(() => {
        this._resizeFrame = 0;
        this.layout();
      });
    }

    layout() {
      var width = this.viewport.clientWidth;
      var height = this.viewport.clientHeight;
      if (width < 2 || height < 2) return;

      var size = clamp(Math.min(height * 0.65, width * 0.5), 100, 420);
      this.size = size;
      this.thick = clamp(size * 0.034, 7, 17);
      this.step = clamp(size * 0.2, 24, 84);
      this.open = size * 0.6;
      this.scrollStep = Math.max(42, this.step * 1.5);
      this.reach = clamp(Math.ceil(width / 2 / this.step) + 3, 6, 40);

      /* Pull the covers toward the top of the viewport. The empty band that
         used to sit above the flow is reclaimed, and the caption below is
         lifted over the now-empty lower part of the flow viewport. */
      this.lift = Math.max(0, height / 2 - size / 2 - 48);
      var bottomGap = Math.max(0, height / 2 - size / 2 + this.lift);
      var captionLift = Math.max(0, bottomGap - 24);
      var libraryView = this.viewport.parentElement;
      if (libraryView) {
        libraryView.style.setProperty("--flow-caption-lift", captionLift.toFixed(1) + "px");
      }

      var style = this.stage.style;
      style.setProperty("--cover", Math.round(size) + "px");
      style.setProperty("--thick", this.thick.toFixed(1) + "px");
      style.setProperty("--spine-size", Math.max(9, this.thick * 0.7).toFixed(1) + "px");
      style.width = width + "px";
      style.perspective = Math.round(size * 3.4) + "px";

      this._sizeSizer(width);
      this._queueRender(true);
    }

    _sizeSizer(width) {
      var count = this.tiles.length;
      var span = count > 1 ? (count - 1) * this.scrollStep : 0;
      this.sizer.style.width = (span + (width || this.viewport.clientWidth)) + "px";
    }

    /* Call after the .tile children changed (render, import, search). */
    sync() {
      var wasKey = this.focusKey;
      this.tiles = Array.prototype.slice.call(this.stage.querySelectorAll(".tile"));
      this.tiles.forEach(function (tile, index) {
        tile.id = "tile-" + index;
        tile.classList.add("is-off");
        tile.classList.remove("is-focus");
      });
      this._range = [0, -1];
      this.focusIndex = -1;
      this.focusKey = "";
      this._sizeSizer();

      var restore = wasKey ? this.indexOfKey(wasKey) : -1;
      if (restore >= 0) this._write(restore * this.scrollStep);
      else this._write(Math.min(this.viewport.scrollLeft, this._maxScroll()));
      this._queueRender(true);
    }

    _maxScroll() {
      return Math.max(0, (this.tiles.length - 1) * this.scrollStep);
    }

    /* ---- moving ------------------------------------------------------------ */

    indexOfKey(key) {
      for (var i = 0; i < this.tiles.length; i++) {
        if (this.tiles[i].dataset.key === key) return i;
      }
      return -1;
    }

    idleFor() {
      return Date.now() - this._lastInput;
    }

    focusOn(key, animate) {
      var index = this.indexOfKey(key);
      if (index < 0) return;
      this.goToIndex(index, animate === false);
    }

    goToIndex(index, immediate) {
      if (!this.tiles.length) return;
      index = clamp(Math.round(index), 0, this.tiles.length - 1);
      this._moveTo(index * this.scrollStep, !!immediate);
    }

    _activate(index) {
      var tile = this.tiles[index];
      if (tile) this.onActivate(tile.dataset.key, tile);
    }

    _write(left) {
      this._writing = true;
      this.viewport.scrollLeft = clamp(left, 0, this._maxScroll());
      /* Scroll events fire asynchronously, so release the flag afterwards. */
      window.requestAnimationFrame(() => { this._writing = false; });
      this._queueRender();
    }

    _moveTo(left, immediate) {
      this._target = clamp(left, 0, this._maxScroll());
      if (immediate || reduceMotion.matches) {
        this._animating = false;
        this._write(this._target);
        return;
      }
      if (this._animating) return;
      this._animating = true;
      var tick = () => {
        if (!this._animating) return;
        var current = this.viewport.scrollLeft;
        var next = current + (this._target - current) * 0.2;
        if (Math.abs(this._target - next) < 0.6) {
          next = this._target;
          this._animating = false;
        }
        this._write(next);
        if (this._animating) window.requestAnimationFrame(tick);
      };
      window.requestAnimationFrame(tick);
    }

    _scheduleSnap(delay) {
      window.clearTimeout(this._snapTimer);
      this._snapTimer = window.setTimeout(() => {
        if (this._touching || this._dragging || !this.tiles.length) return;
        var base = this._animating ? this._target : this.viewport.scrollLeft;
        this.goToIndex(base / this.scrollStep);
      }, delay);
    }

    /* ---- drawing ----------------------------------------------------------- */

    _queueRender(force) {
      if (force) this._forceRender = true;
      if (this._frame) return;
      this._frame = window.requestAnimationFrame(() => {
        this._frame = 0;
        this._render();
      });
    }

    _transformFor(d) {
      var abs = Math.abs(d);
      var sign = d < 0 ? -1 : 1;
      var near = smooth(Math.min(abs, 1));        /* 0 at the centre, 1 once past a neighbour */
      var x = sign * (near * this.open + Math.max(abs - 1, 0) * this.step);
      var focus = 1 - near;
      var z = focus * this.size * 0.16;
      var scale = 1 + focus * 0.04;
      var turn = this.angle * near * -sign; /* left slabs turn one way, right the other */
      return "translate3d(" + x.toFixed(1) + "px," + (-this.lift).toFixed(1) + "px," + z.toFixed(1) + "px) rotateY(" +
        (turn).toFixed(2) + "deg) scale(" + scale.toFixed(3) + ")";
    }

    _render() {
      var count = this.tiles.length;
      if (!count) return;

      var pos = clamp(this.viewport.scrollLeft / this.scrollStep, 0, count - 1);
      var lo = Math.max(0, Math.floor(pos - this.reach));
      var hi = Math.min(count - 1, Math.ceil(pos + this.reach));

      /* Park tiles that slid out of range. */
      var prev = this._range;
      for (var p = prev[0]; p <= prev[1]; p++) {
        if ((p < lo || p > hi) && this.tiles[p]) this.tiles[p].classList.add("is-off");
      }
      this._range = [lo, hi];

      for (var i = lo; i <= hi; i++) {
        var tile = this.tiles[i];
        if (tile.classList.contains("is-off")) tile.classList.remove("is-off");
        tile.style.transform = this._transformFor(i - pos);
      }

      var nearest = clamp(Math.round(pos), 0, count - 1);
      if (nearest !== this.focusIndex || this._forceRender) {
        this._forceRender = false;
        var old = this.tiles[this.focusIndex];
        if (old) old.classList.remove("is-focus");
        this.focusIndex = nearest;
        var current = this.tiles[nearest];
        current.classList.add("is-focus");
        this.viewport.setAttribute("aria-activedescendant", current.id);
        if (current.dataset.key !== this.focusKey) {
          this.focusKey = current.dataset.key;
          this.onFocus(this.focusKey, current);
        }
      }
    }
  }

  Muzic.Coverflow = Coverflow;
})(window);
