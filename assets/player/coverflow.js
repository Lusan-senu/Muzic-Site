/* MUZIC web player — 3D coverflow.
   A horizontal stack of album covers drawn as thin slabs. Every slab turns
   edge-on to the viewer (spine text showing, like records on a shelf) and the
   one in the middle swings round to face you. Scrolling is native, so touch,
   trackpads and momentum all work; only the transforms are computed here.

   Markup contract (owned by player-app.js):
     viewport  .grid-wrap   – the scroll container
     stage     .album-grid  – holds .tile children, one per album
   Each .tile gets a front plus the two side faces that make up the slab:
   .tile-front, .tile-spine, .tile-edge. Only the side facing the camera is
   painted. */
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
      this.caption = viewport.parentElement
        ? viewport.parentElement.querySelector(".flow-caption")
        : null;
      this.options = options || {};
      this.onActivate = this.options.onActivate || function () {};
      this.onFocus = this.options.onFocus || function () {};
      /* Vertical wheel is the shelf's only while the pointer is genuinely
         over a cover (or the compressed strip). Elsewhere it belongs to the
         page, so scrolling up and down cannot drag the shelf to its end. */
      this.shouldCaptureWheel = this.options.shouldCaptureWheel ||
        function () { return true; };

      this.tiles = [];
      this.focusIndex = -1;
      this.focusKey = "";

      /* geometry, set by layout() */
      this.size = 240;
      this.step = 40;      /* gap between neighbouring slabs */
      this.open = 160;     /* room kept either side of the centred cover */
      this.scrollStep = 70; /* scroll distance for one album */
      this.angle = 78;     /* degrees a slab is turned edge-on */
      this.reach = 12;
      this.lift = 0;       /* upward offset so the flow hugs the top */
      /* The tile boxes stay at a fixed size; the shrink to the header strip is
         a transform scale. That keeps text, spines and shadows out of the
         per-frame layout/paint path. */
      this.baseSize = 0;
      this.baseThick = 10;
      this.baseSpine = 8;
      this.scale = 1;
      this.morph = 0;
      this.fullSize = 0;
      this.stripHeight = 150;
      this._baseWidth = 0;
      this._perspective = 0;
      this._captionLift = -1;
      this._tiny = false;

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
      this._lastWidth = 0;
      this._pageMorphing = false;
      this._frozenStep = 0;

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
        var left = viewport.scrollLeft;
        if (!this._writing) {
          /* The visitor is dragging a scrollbar, swiping or using a trackpad. */
          this._lastInput = Date.now();
          this._animating = false;
          this._target = left;
          this._scheduleSnap(150);
        }
        this._queueRender(false, left);
      }, { passive: true });

      viewport.addEventListener("wheel", (event) => {
        if (!this.tiles.length) return;

        var dx = event.deltaX;
        var dy = event.deltaY;
        var horizontal = Math.abs(dx) > Math.abs(dy);
        /* Horizontal gestures always browse. Vertical gestures only browse
           when over a cover or the compact strip; otherwise the page scrolls. */
        if (!horizontal && !this.shouldCaptureWheel(event)) return;
        var delta = horizontal ? dx : dy;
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
        this._observer = new ResizeObserver((entries) => {
          var entry = entries[entries.length - 1];
          var box = entry && entry.contentRect;
          /* Use the measured box instead of reading clientWidth/clientHeight
             in a rAF: the observer has already run layout, so this avoids a
             forced synchronous reflow on every morph frame. */
          this.layout(box ? box.width : 0, box ? box.height : 0);
        });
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

    layout(measuredWidth, measuredHeight) {
      var width = measuredWidth || this.viewport.clientWidth;
      var height = measuredHeight || this.viewport.clientHeight;
      if (width < 2 || height < 2) return;

      /* Preserve the visitor's position inside the shelf while the stage
         changes height. Scaling scrollLeft by the same ratio keeps a focused
         album centred without snapping it to a neighbour mid-morph. */
      var previousStep = this.scrollStep;
      var previousLeft = this.viewport.scrollLeft;

      var rawSize = clamp(Math.min(height * 0.65, width * 0.5), 56, 420);
      if (!this.fullSize || rawSize > this.fullSize + 12 || this.morph < 0.02) {
        this.fullSize = rawSize;
      }
      var size = rawSize;
      if (this.morph > 0.0005) {
        var stripSize = clamp(
          Math.min(this.stripHeight * 0.65, width * 0.5), 56, 420
        );
        size = this.fullSize + (stripSize - this.fullSize) * this.morph;
      }
      this.size = size;
      this.step = clamp(size * 0.2, 24, 84);
      this.open = size * 0.6;
      var nextScrollStep = Math.max(42, this.step * 1.5);
      this.scrollStep =
        this._pageMorphing && this._frozenStep > 0 ? this._frozenStep : nextScrollStep;
      this.reach = clamp(Math.ceil(width / 2 / this.step) + 3, 6, 12);

      /* Below this size the vertical spine labels are unreadable anyway;
         dropping them avoids laying out and rasterising text on every visible
         slab of the collapsed strip. */
      var tiny = size < 110;
      if (tiny !== this._tiny) {
        this._tiny = tiny;
        this.stage.classList.toggle("is-flow-tiny", tiny);
      }

      var style = this.stage.style;
      /* The CSS box is the largest cover the flow has shown. It only grows in
         coarse steps (or resets when the width changes), so shrinking during
         the scroll morph costs one transform per tile instead of a full
         relayout of every cover face, spine and label. */
      var base = this.baseSize;
      var baseWidthChanged = width !== this._baseWidth;
      /* While the stage is collapsing, never touch the tile CSS box: a change
         here restyles every cover face and is the biggest jank source. On the
         way back up, grow it in coarse steps so the shelf stays crisp without
         relayouting on each frame. */
      var growStep = this.morph < 0.02 ? 0.5 : 48;
      if (!base || baseWidthChanged || size > base + growStep) {
        this._baseWidth = width;
        base = size;
        this.baseSize = base;
        this.baseThick = clamp(base * 0.034, 7, 17);
        this.baseSpine = Math.max(9, this.baseThick * 0.7);
        style.setProperty("--cover", Math.round(base) + "px");
        style.setProperty("--thick", this.baseThick.toFixed(1) + "px");
        style.setProperty("--spine-size", this.baseSpine.toFixed(1) + "px");
      }
      this.scale = this.size / this.baseSize;

      /* Pull the covers toward the top of the viewport. The empty band that
         used to sit above the flow is reclaimed, and the caption below is
         lifted over the now-empty lower part of the flow viewport. Write the
         lift on the caption itself: setting it on the library view would make
         the whole coverflow subtree inherit a new value every frame. */
      this.lift = Math.max(0, height / 2 - size / 2 - 48);
      var bottomGap = Math.max(0, height / 2 - size / 2 + this.lift);
      var captionLift = Math.max(0, bottomGap - 24);
      var caption = this.caption;
      if (caption && Math.abs(captionLift - this._captionLift) > 1.5) {
        this._captionLift = captionLift;
        caption.style.setProperty("--flow-caption-lift", captionLift.toFixed(1) + "px");
      }

      var viewportWidthChanged = width !== this._lastWidth;
      if (viewportWidthChanged) {
        this._lastWidth = width;
        style.width = width + "px";
      }
      if (viewportWidthChanged || this.scrollStep !== previousStep) this._sizeSizer(width);
      var perspective = Math.round(size * 3.4);
      if (perspective !== this._perspective) {
        this._perspective = perspective;
        style.perspective = perspective + "px";
      }
      if (this.tiles.length && previousStep > 0) {
        var nextLeft = previousLeft * (this.scrollStep / previousStep);
        if (Math.abs(nextLeft - previousLeft) > 0.35) {
          nextLeft = clamp(nextLeft, 0, this._maxScroll());
          previousLeft = nextLeft;
          this._write(nextLeft);
        }
      }
      /* Render in the observer/rAF callback (after layout, before paint) so
         the shelf never trails the stage by a frame. Cancel any render the
         scroll event queued for the same frame, and use the scroll offset we
         already know instead of reading scrollLeft again (a read here would
         force a synchronous layout). */
      if (this._frame) {
        window.cancelAnimationFrame(this._frame);
        this._frame = 0;
      }
      this._queuedLeft = null;
      this._render(previousLeft);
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

    /* Stop any pending wheel glide/snap. The page calls this when its own
       scroll starts so the shelf stays on the album the visitor left it on. */
    settleMotion() {
      window.clearTimeout(this._snapTimer);
      this._animating = false;
    }

    /* Player page tells the shelf how far the stage has collapsed, so the
       covers shrink on a straight ramp instead of inheriting the jumpy flex
       height (and on phones, where width caps the cover size, without
       freezing for the first half of the gesture). */
    setMorph(progress, stripHeight) {
      this.morph = clamp(progress, 0, 1);
      if (stripHeight > 0) this.stripHeight = stripHeight;
    }

    /* The page morph changes the visual step every frame. Freeze the
       scroll-to-album mapping for its duration so we do not rewrite
       scrollLeft (and the sizer width) on every frame; restore it once. */
    setPageMorphing(active) {
      active = !!active;
      if (active === this._pageMorphing) return;
      this._pageMorphing = active;
      if (active) {
        this._frozenStep = this.scrollStep;
      } else {
        this._frozenStep = 0;
        this.refresh();
      }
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
      var next = clamp(left, 0, this._maxScroll());
      this._writing = true;
      this.viewport.scrollLeft = next;
      /* Scroll events fire asynchronously, so release the flag afterwards. */
      window.requestAnimationFrame(() => { this._writing = false; });
      this._queueRender(false, next);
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

    _queueRender(force, left) {
      if (force) this._forceRender = true;
      if (typeof left === "number") this._queuedLeft = left;
      if (this._frame) return;
      this._frame = window.requestAnimationFrame(() => {
        this._frame = 0;
        var queued = this._queuedLeft;
        this._queuedLeft = null;
        this._render(queued);
      });
    }

    _transformFor(d) {
      var abs = Math.abs(d);
      var sign = d < 0 ? -1 : 1;
      var near = smooth(Math.min(abs, 1));        /* 0 at the centre, 1 once past a neighbour */
      var x = sign * (near * this.open + Math.max(abs - 1, 0) * this.step);
      var focus = 1 - near;
      var z = focus * this.size * 0.16;
      var scale = this.scale * (1 + focus * 0.04);
      var turn = this.angle * near * -sign; /* left slabs turn one way, right the other */
      return "translate3d(" + x.toFixed(1) + "px," + (-this.lift).toFixed(1) + "px," + z.toFixed(1) + "px) rotateY(" +
        (turn).toFixed(2) + "deg) scale(" + scale.toFixed(4) + ")";
    }

    _render(scrollLeft) {
      var count = this.tiles.length;
      if (!count) return;

      var left = typeof scrollLeft === "number"
        ? scrollLeft
        : this.viewport.scrollLeft;
      var pos = clamp(left / this.scrollStep, 0, count - 1);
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
        var d = i - pos;
        tile.style.transform = this._transformFor(d);
        /* Only one of the two side faces can face the viewer (or neither,
           when the sleeve is square to the camera). Hidden faces skip
           rasterisation, which matters a lot when the strip is dense. */
        var side = d < -0.04 ? "left" : (d > 0.04 ? "right" : "center");
        if (tile._flowSide !== side) {
          tile._flowSide = side;
          tile.classList.toggle("is-face-left", side === "left");
          tile.classList.toggle("is-face-right", side === "right");
        }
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
