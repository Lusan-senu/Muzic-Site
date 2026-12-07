/* MUZIC live radio — MapLibre GL JS globe engine.
   A thin, dependency-free wrapper around the vendored window.maplibregl build.
   The map is created lazily so route switches and hidden containers cost
   nothing, and all station data is handled as GeoJSON values (never HTML).

   Public API:
     new Muzic.RadioGlobe(container, { isDark, onSelect })
     setStations(stations, favouriteIds, currentStationId)
     setFavourites(favouriteIds) / setCurrent(id) / setTheme(isDark)
     flyToStation(station) / zoomIn() / zoomOut() / resetView()
     resize() / start() / stop() / destroy() */
(function (global) {
  "use strict";

  var Muzic = global.Muzic = global.Muzic || {};
  var doc = global.document;

  var DARK_STYLE_URL = "https://basemaps.cartocdn.com/gl/dark-matter-nolabels-gl-style/style.json";
  var LIGHT_STYLE_URL = "https://basemaps.cartocdn.com/gl/positron-nolabels-gl-style/style.json";

  var STATION_SOURCE = "muzic-stations";
  var STATION_LAYER = "muzic-stations-dots";
  var PULSE_LAYER = "muzic-selected-pulse";
  var OVERLAY_CLASS = "radio-globe-overlay";
  var OVERLAY_FADE_MS = 360;

  var MAX_STATIONS = 6000;
  var MAX_ZOOM = 18;
  var MIN_ZOOM = 1;

  var INITIAL_CENTER = [0, 20];
  var INITIAL_ZOOM = 1.5;

  var DOT_DARK = "#AAB1BA";
  var DOT_LIGHT = "#59636E";
  var FAVOURITE = "#FF3366";
  var ACCENT_DARK = "#62CDA8";
  var ACCENT_LIGHT = "#0F8F68";
  var STROKE_DARK = "#000000";
  var STROKE_LIGHT = "#FFFFFF";

  var FLY_TO_ZOOM = 5;
  var FLY_TO_DURATION = 1800;

  var AUTO_ROTATE_MAX_ZOOM = 3.5;
  var AUTO_ROTATE_STEP_DEGREES = 18;
  var AUTO_ROTATE_STEP_MS = 9000;
  var AUTO_ROTATE_IDLE_MS = 2600;
  var AUTO_ROTATE_FRAME_MS = 120;

  var PULSE_PERIOD_MS = 2400;
  var PULSE_FRAME_MS = 120;

  var EMPTY_COLLECTION = { type: "FeatureCollection", features: [] };

  /* A tiny style used only while the CARTO document is in flight. It gives
     MapLibre the real globe projection immediately, so the fallback canvas
     places dots on the globe instead of on a flat mercator rectangle. */
  function placeholderStyle() {
    return {
      version: 8,
      name: "MUZIC loading globe",
      sources: {},
      layers: [],
      projection: { type: "globe" }
    };
  }

  function isReducedMotion() {
    return !!(global.matchMedia &&
      global.matchMedia("(prefers-reduced-motion: reduce)").matches);
  }

  function normalizeId(value) {
    return value === undefined || value === null ? "" : String(value);
  }

  function normalizeIds(value) {
    var set = new Set();
    if (!value) return set;
    if (typeof value.forEach === "function" && typeof value.has === "function") {
      value.forEach(function (id) {
        if (id !== undefined && id !== null) set.add(String(id));
      });
      return set;
    }
    if (Array.isArray(value)) {
      for (var i = 0; i < value.length; i++) {
        if (value[i] !== undefined && value[i] !== null) set.add(String(value[i]));
      }
    }
    return set;
  }

  function validPoint(station) {
    if (!station || typeof station !== "object") return null;
    if (station.lat === null || station.lat === undefined || station.lat === "" ||
        station.lon === null || station.lon === undefined || station.lon === "") {
      return null;
    }
    var lat = Number(station.lat);
    var lon = Number(station.lon);
    if (!isFinite(lat) || !isFinite(lon)) return null;
    if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
    if (lat === 0 && lon === 0) return null;
    var id = station.id;
    if (id === undefined || id === null) return null;
    id = String(id);
    if (!id) return null;
    return { id: id, lat: lat, lon: lon, station: station };
  }

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function setsEqual(a, b) {
    if (a === b) return true;
    if (!a || !b || a.size !== b.size) return false;
    var equal = true;
    a.forEach(function (id) {
      if (!b.has(id)) equal = false;
    });
    return equal;
  }

  /* Approximate the far side of the globe while the real globe projection is
     still being loaded. MapLibre's own occlusion test takes over once ready. */
  function angularDistance(lat1, lon1, lat2, lon2) {
    var rad = Math.PI / 180;
    var dLat = (lat2 - lat1) * rad;
    var dLon = (lon2 - lon1) * rad;
    var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(lat1 * rad) * Math.cos(lat2 * rad) *
      Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return Math.acos(Math.max(-1, Math.min(1, 1 - 2 * a))) / rad;
  }

  class RadioGlobe {
    constructor(container, options) {
      if (!container || !container.nodeType) {
        throw new TypeError("Muzic.RadioGlobe needs a container element.");
      }

      this.options = options || {};
      this.isDark = this.options.isDark !== false;

      /* The globe needs a real element host. The old canvas-based globe was
         handed a <canvas>; keep that integration working by mounting the map
         over its parent and hiding the now-unused canvas. The documented
         contract is still a plain empty <div>. */
      this.container = container;
      this._legacyCanvas = null;
      if (container.tagName === "CANVAS") {
        this._legacyCanvas = container;
        container.style.display = "none";
        this.container = container.parentElement || container;
      }

      this._map = null;
      this._styleReady = false;
      this._placeholderStyle = false;
      this._destroyed = false;
      this._started = false;

      this._stationList = [];
      this._stationsById = new Map();
      this._stationSource = null;
      this._favouriteIds = new Set();
      this._currentId = "";

      this._pulseRaf = 0;
      this._pulseLast = 0;

      this._rotationTimer = 0;
      this._rotationRaf = 0;
      this._rotationLast = 0;
      this._gestureDepth = 0;
      this._panelOpen = false;

      this._overlay = null;
      this._overlayCtx = null;
      this._overlayDpr = 1;
      this._overlayVisible = false;
      this._overlayRaf = 0;
      this._overlayHideTimer = 0;
      this._overlayReadyTimer = 0;

      this._hoverRaf = 0;
      this._hoverPoint = null;
      this._styleToken = 0;

      this._reduceMotion = isReducedMotion();
      this._motionQuery = global.matchMedia
        ? global.matchMedia("(prefers-reduced-motion: reduce)")
        : null;
      this._onMotionChange = this._onMotionChange.bind(this);
      this._onVisibilityChange = this._onVisibilityChange.bind(this);
      this._onWindowResize = this._resizeFromBoundary.bind(this);
      this._onCanvasLeave = this._onCanvasLeave.bind(this);

      if (this._motionQuery) {
        if (typeof this._motionQuery.addEventListener === "function") {
          this._motionQuery.addEventListener("change", this._onMotionChange);
        } else if (typeof this._motionQuery.addListener === "function") {
          this._motionQuery.addListener(this._onMotionChange);
        }
      }
      if (doc) doc.addEventListener("visibilitychange", this._onVisibilityChange);

      this._observeSize();
    }

    /* ---- public API ----------------------------------------------------- */

    setStations(stations, favouriteIds, currentStationId) {
      if (this._destroyed) return;

      var list = Array.isArray(stations) ? stations : [];
      var nextFavourites = arguments.length > 1
        ? normalizeIds(favouriteIds)
        : this._favouriteIds;
      var nextCurrent = arguments.length > 2
        ? normalizeId(currentStationId)
        : this._currentId;
      var sameList = this._stationSource === list;

      if (sameList && setsEqual(this._favouriteIds, nextFavourites) &&
          this._currentId === nextCurrent) {
        return;
      }

      if (!sameList) {
        var next = [];
        var byId = new Map();

        for (var i = 0; i < list.length && next.length < MAX_STATIONS; i++) {
          var point = validPoint(list[i]);
          if (!point || byId.has(point.id)) continue;
          byId.set(point.id, point);
          next.push(point);
        }

        this._stationList = next;
        this._stationsById = byId;
        this._stationSource = list;
      }

      this._favouriteIds = nextFavourites;
      this._currentId = nextCurrent;

      this._applyData();
      this._restartPulse();
    }

    setFavourites(favouriteIds) {
      if (this._destroyed) return;
      var next = normalizeIds(favouriteIds);
      if (setsEqual(this._favouriteIds, next)) return;
      this._favouriteIds = next;
      this._applyData();
    }

    setCurrent(currentStationId) {
      if (this._destroyed) return;
      var id = normalizeId(currentStationId);
      if (id === this._currentId) return;
      this._currentId = id;
      this._applyData();
      this._restartPulse();
    }

    setTheme(isDark) {
      if (this._destroyed) return;
      isDark = !!isDark;
      if (isDark === this.isDark) return;
      this.isDark = isDark;

      var map = this._map;
      if (!map) return;

      this._styleReady = false;
      this._stopAutoRotation(false);
      this._stopPulse();
      this._showOverlay();
      this._scheduleOverlay();
      this._applyCartoStyle(map);
    }

    /* While the station browser is open the camera and pulse can rest: the
       visitor is reading a list, not exploring the globe. */
    setPanelOpen(isOpen) {
      if (this._destroyed) return;
      var next = !!isOpen;
      if (next === this._panelOpen) return;
      this._panelOpen = next;
      if (next) {
        this._stopAutoRotation(false);
      } else if (this._started) {
        this._scheduleRotation(AUTO_ROTATE_IDLE_MS);
      }
      this._restartPulse();
    }

    flyToStation(station) {
      if (this._destroyed) return;
      var point = validPoint(station);
      if (!point) return;
      var map = this._ensureMap();
      if (!map) return;

      this._stopAutoRotation(true);
      map.flyTo({
        center: [point.lon, point.lat],
        zoom: Math.max(map.getZoom(), FLY_TO_ZOOM),
        duration: FLY_TO_DURATION,
        essential: true
      });
    }

    zoomIn() {
      this._zoomBy(1);
    }

    zoomOut() {
      this._zoomBy(-1);
    }

    resetView() {
      if (this._destroyed) return;
      var map = this._ensureMap();
      if (!map) return;

      this._stopAutoRotation(true);
      map.easeTo({
        center: INITIAL_CENTER.slice(),
        zoom: INITIAL_ZOOM,
        bearing: 0,
        pitch: 0,
        duration: 850,
        essential: true
      });
    }

    resize() {
      if (this._destroyed) return;
      var rect = this.container && this.container.getBoundingClientRect
        ? this.container.getBoundingClientRect()
        : null;
      if (!rect || rect.width < 1 || rect.height < 1) return;

      if (this._map) {
        this._map.resize();
      } else {
        this._ensureMap();
      }
      this._resizeOverlay();
    }

    start() {
      if (this._destroyed) return;
      this._started = true;
      this.resize();
      this._restartPulse();
      this._scheduleRotation(700);
    }

    stop() {
      if (this._destroyed) return;
      this._started = false;
      this._stopAutoRotation(true);
      this._stopPulse();
      this._paintPulseHidden();
      this._cancelOverlayFrame();
    }

    destroy() {
      if (this._destroyed) return;
      this._started = false;
      this._destroyed = true;
      this._styleToken++;

      this._stopAutoRotation(false);
      this._stopPulse();
      this._clearRotationTimer();
      this._cancelOverlayFrame();
      if (this._overlayHideTimer) {
        global.clearTimeout(this._overlayHideTimer);
        this._overlayHideTimer = 0;
      }
      if (this._overlayReadyTimer) {
        global.clearTimeout(this._overlayReadyTimer);
        this._overlayReadyTimer = 0;
      }
      if (this._hoverRaf) {
        global.cancelAnimationFrame(this._hoverRaf);
        this._hoverRaf = 0;
      }

      if (this._resizeObserver) {
        this._resizeObserver.disconnect();
        this._resizeObserver = null;
      }
      global.removeEventListener("resize", this._onWindowResize);
      if (doc) doc.removeEventListener("visibilitychange", this._onVisibilityChange);
      if (this._motionQuery) {
        if (typeof this._motionQuery.removeEventListener === "function") {
          this._motionQuery.removeEventListener("change", this._onMotionChange);
        } else if (typeof this._motionQuery.removeListener === "function") {
          this._motionQuery.removeListener(this._onMotionChange);
        }
      }

      var map = this._map;
      this._map = null;
      this._styleReady = false;
      if (map) {
        try { map.remove(); } catch (error) {}
      }

      this._stationList = [];
      this._stationsById.clear();
      this._stationSource = null;
      this._favouriteIds.clear();
      this._currentId = "";
      if (this._overlay && this._overlay.parentNode) {
        this._overlay.parentNode.removeChild(this._overlay);
      }
      this._overlay = null;
      this._overlayCtx = null;
      this.options.onSelect = null;
      if (this._legacyCanvas) this._legacyCanvas.style.display = "";
      this._legacyCanvas = null;
      this.container = null;
    }

    /* ---- map lifecycle -------------------------------------------------- */

    _styleUrl() {
      return this.isDark ? DARK_STYLE_URL : LIGHT_STYLE_URL;
    }

    _ensureMap() {
      if (this._map || this._destroyed) return this._map;
      var lib = global.maplibregl;
      if (!lib || typeof lib.Map !== "function") return null;
      var container = this.container;
      if (!container || container.isConnected === false) return null;

      var rect = container.getBoundingClientRect();
      if (!rect || rect.width < 1 || rect.height < 1) return null;

      var map;
      try {
        map = new lib.Map({
          container: container,
          style: placeholderStyle(),
          center: INITIAL_CENTER.slice(),
          zoom: INITIAL_ZOOM,
          minZoom: MIN_ZOOM,
          maxZoom: MAX_ZOOM,
          bearing: 0,
          pitch: 0,
          maxPitch: 60,
          attributionControl: false,
          logoPosition: "bottom-left",
          renderWorldCopies: false,
          dragRotate: true,
          pitchWithRotate: true,
          touchZoomRotate: true,
          touchPitch: true,
          doubleClickZoom: true,
          boxZoom: true,
          keyboard: true,
          cooperativeGestures: false,
          fadeDuration: 0,
          maxTileCacheSize: 90
        });
      } catch (error) {
        return null;
      }

      this._map = map;
      this._styleReady = false;
      this._placeholderStyle = true;

      /* The placeholder style already requests globe; repeat defensively for
         browsers/distributions that ignore it. */
      try { map.setProjection({ type: "globe" }); } catch (error) {}

      this._createOverlay();
      this._showOverlay();

      var self = this;
      map.on("style.load", function () { self._onStyleLoad(); });
      map.on("click", function (event) { self._onMapClick(event); });
      map.on("mousemove", function (event) { self._onMapMove(event); });
      map.on("sourcedata", function (event) {
        if (event && event.sourceId === STATION_SOURCE && event.isSourceLoaded) {
          self._hideOverlay();
        }
      });
      map.on("move", function () { self._scheduleOverlay(); });
      map.on("resize", function () { self._resizeOverlay(); });
      map.on("moveend", function () { self._onCameraIdle(); });
      map.on("zoom", function () {
        if (self._map && self._map.getZoom() >= AUTO_ROTATE_MAX_ZOOM) {
          self._stopAutoRotation(false);
        }
      });
      map.on("dragstart", function (event) { self._onGestureStart(event); });
      map.on("dragend", function (event) { self._onGestureEnd(event); });
      map.on("zoomstart", function (event) { self._onGestureStart(event); });
      map.on("zoomend", function (event) { self._onGestureEnd(event); });
      map.on("rotatestart", function (event) { self._onGestureStart(event); });
      map.on("rotateend", function (event) { self._onGestureEnd(event); });
      map.on("pitchstart", function (event) { self._onGestureStart(event); });
      map.on("pitchend", function (event) { self._onGestureEnd(event); });

      if (map.getCanvas()) {
        map.getCanvas().addEventListener("mouseleave", this._onCanvasLeave);
      }

      /* Do not depend on the trivial placeholder style firing style.load:
         start the real CARTO style immediately after the map exists. The
         canvas overlay is already covering the dots in the meantime. */
      this._placeholderStyle = false;
      global.setTimeout(function () {
        if (!self._destroyed && self._map === map) self._applyCartoStyle(map);
      }, 0);

      return map;
    }

    _applyCartoStyle(map) {
      if (!map || this._destroyed) return;
      var url = this._styleUrl();
      try {
        /* Pass the URL rather than a parsed object: MapLibre validates and
           fetches the document itself, and the service worker keeps this
           request cache-first after the first visit. */
        map.setStyle(url, { diff: false });
      } catch (error) {
        /* A style that cannot be reloaded must not break the page. */
        try { map.setStyle(this._styleUrl(), { diff: false }); } catch (ignored) {}
      }
    }

    _onStyleLoad() {
      var map = this._map;
      if (!map || this._destroyed) return;

      /* The tiny placeholder style has no sources or layers. Ignore its
         style.load event; _ensureMap applies the real CARTO style directly. */
      var loadedStyle = null;
      try { loadedStyle = map.getStyle(); } catch (error) {}
      if (loadedStyle && loadedStyle.name === "MUZIC loading globe") return;

      /* CARTO styles are mercator; switch to MapLibre's globe projection after
         every (re)load, including theme switches. */
      try {
        if (typeof map.setProjection === "function") {
          map.setProjection({ type: "globe" });
        }
      } catch (error) {}

      this._addStationLayers();
    }

    _addStationLayers() {
      var map = this._map;
      if (!map || this._destroyed) return;

      this._styleReady = false;

      try {
        if (map.getLayer(STATION_LAYER)) map.removeLayer(STATION_LAYER);
        if (map.getLayer(PULSE_LAYER)) map.removeLayer(PULSE_LAYER);
        if (map.getSource(STATION_SOURCE)) map.removeSource(STATION_SOURCE);
      } catch (error) {}

      var accent = this.isDark ? ACCENT_DARK : ACCENT_LIGHT;
      var dot = this.isDark ? DOT_DARK : DOT_LIGHT;
      var stroke = this.isDark ? STROKE_DARK : STROKE_LIGHT;

      try {
        map.addSource(STATION_SOURCE, {
          type: "geojson",
          data: this._buildFeatureCollection(),
          buffer: 32,
          tolerance: 0.4
        });

        /* Soft accent ring behind the selected dot. A transparent fill keeps
           only the expanding stroke visible. */
        map.addLayer({
          id: PULSE_LAYER,
          type: "circle",
          source: STATION_SOURCE,
          filter: ["==", ["get", "selected"], true],
          paint: {
            "circle-color": "rgba(0,0,0,0)",
            "circle-radius": 14,
            "circle-stroke-color": accent,
            "circle-stroke-width": 1.5,
            "circle-stroke-opacity": 0
          }
        });

        map.addLayer({
          id: STATION_LAYER,
          type: "circle",
          source: STATION_SOURCE,
          paint: {
            "circle-color": [
              "case",
              ["get", "selected"], accent,
              ["get", "fav"], FAVOURITE,
              dot
            ],
            "circle-radius": [
              "interpolate", ["linear"], ["zoom"],
              0, ["case", ["get", "selected"], 3.3, ["get", "fav"], 2.46, 2.2],
              5, ["case", ["get", "selected"], 4.8, ["get", "fav"], 3.58, 3.2],
              12, ["case", ["get", "selected"], 7.5, ["get", "fav"], 5.6, 5],
              18, ["case", ["get", "selected"], 12, ["get", "fav"], 8.96, 8]
            ],
            "circle-stroke-color": stroke,
            "circle-stroke-width": [
              "interpolate", ["linear"], ["zoom"],
              0, 0.4,
              8, 0.8,
              18, 1.4
            ],
            "circle-stroke-opacity": 0.5,
            "circle-opacity": [
              "interpolate", ["linear"], ["zoom"],
              0, 0.68,
              5, 0.76,
              18, 0.9
            ]
          },
          layout: {
            /* Draw the selected station above its neighbours in the same
               circle layer. */
            "circle-sort-key": ["case", ["get", "selected"], 1, 0]
          }
        });

        this._styleReady = true;
        this._restartPulse();
        this._hideOverlayWhenReady();
        if (this._started && !(doc && doc.hidden)) this._scheduleRotation(900);
      } catch (error) {
        this._styleReady = false;
        this._showOverlay();
      }
    }

    /* ---- data ----------------------------------------------------------- */

    _buildFeatureCollection() {
      var features = [];
      var selectedId = this._currentId;

      for (var i = 0; i < this._stationList.length; i++) {
        var point = this._stationList[i];
        features.push({
          type: "Feature",
          geometry: {
            type: "Point",
            coordinates: [point.lon, point.lat]
          },
          properties: {
            id: point.id,
            fav: this._favouriteIds.has(point.id),
            selected: point.id === selectedId
          }
        });
      }

      if (!features.length) return EMPTY_COLLECTION;
      return { type: "FeatureCollection", features: features };
    }

    _applyData() {
      if (this._styleReady && this._map) {
        var source = this._map.getSource(STATION_SOURCE);
        if (source && typeof source.setData === "function") {
          source.setData(this._buildFeatureCollection());
        }
      }
      this._scheduleOverlay();
    }

    /* ---- lightweight canvas dots ---------------------------------------- */

    _createOverlay() {
      if (this._overlay || !this.container || !doc) return;
      var canvas = doc.createElement("canvas");
      canvas.className = OVERLAY_CLASS;
      canvas.setAttribute("aria-hidden", "true");
      canvas.hidden = true;
      this.container.appendChild(canvas);
      this._overlay = canvas;
      try {
        this._overlayCtx = canvas.getContext("2d", { alpha: true });
      } catch (error) {
        this._overlayCtx = null;
      }
      this._resizeOverlay();
    }

    _resizeOverlay() {
      var canvas = this._overlay;
      var container = this.container;
      if (!canvas || !container || !container.getBoundingClientRect) return;
      var rect = container.getBoundingClientRect();
      var dpr = Math.min(global.devicePixelRatio || 1, 2);
      var width = Math.max(1, Math.round((rect.width || container.clientWidth || 1) * dpr));
      var height = Math.max(1, Math.round((rect.height || container.clientHeight || 1) * dpr));
      this._overlayDpr = dpr;
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      if (this._overlayVisible) this._scheduleOverlay();
    }

    _cancelOverlayFrame() {
      if (this._overlayRaf) {
        global.cancelAnimationFrame(this._overlayRaf);
        this._overlayRaf = 0;
      }
    }

    _scheduleOverlay() {
      if (!this._overlayVisible || this._overlayRaf || this._destroyed) return;
      var self = this;
      this._overlayRaf = global.requestAnimationFrame(function () {
        self._overlayRaf = 0;
        self._drawOverlay();
      });
    }

    _showOverlay() {
      if (this._styleReady || this._destroyed) return;
      if (!this._overlay) this._createOverlay();
      if (!this._overlay) return;
      if (this._overlayHideTimer) {
        global.clearTimeout(this._overlayHideTimer);
        this._overlayHideTimer = 0;
      }
      if (this._overlayReadyTimer) {
        global.clearTimeout(this._overlayReadyTimer);
        this._overlayReadyTimer = 0;
      }
      this._overlay.hidden = false;
      this._overlayVisible = true;
      this._overlay.style.opacity = "1";
      this._resizeOverlay();
      this._scheduleOverlay();
    }

    /* The style and station layers are attached before the GeoJSON source is
       parsed. Keep the fallback dots until that source reports loaded, with a
       generous fallback so the map is never left looking empty. */
    _hideOverlayWhenReady() {
      if (!this._overlayVisible) return;
      var map = this._map;
      try {
        if (map && typeof map.isSourceLoaded === "function" &&
            map.isSourceLoaded(STATION_SOURCE)) {
          this._hideOverlay();
          return;
        }
      } catch (error) {}
      if (this._overlayReadyTimer) global.clearTimeout(this._overlayReadyTimer);
      var self = this;
      this._overlayReadyTimer = global.setTimeout(function () {
        self._overlayReadyTimer = 0;
        self._hideOverlay();
      }, 20000);
    }

    _hideOverlay() {
      if (this._overlayReadyTimer) {
        global.clearTimeout(this._overlayReadyTimer);
        this._overlayReadyTimer = 0;
      }
      this._overlayVisible = false;
      this._cancelOverlayFrame();
      if (!this._overlay || this._destroyed) return;
      this._overlay.style.opacity = "0";
      var self = this;
      this._overlayHideTimer = global.setTimeout(function () {
        self._overlayHideTimer = 0;
        if (!self._overlayVisible && self._overlay) self._overlay.hidden = true;
      }, OVERLAY_FADE_MS);
    }

    _isPointVisible(map, lon, lat, center) {
      var transform = map.transform;
      if (transform && typeof transform.isLocationOccluded === "function") {
        try {
          if (transform.isLocationOccluded({ lng: lon, lat: lat })) return false;
        } catch (error) {}
      }
      if (center) {
        var distance = angularDistance(center.lat, center.lng, lat, lon);
        /* Before the globe transform exists MapLibre projects the far side of
           the planet onto the same pixels. Hide that approximation; the real
           MapLibre layer replaces this canvas within a frame or two. */
        if (distance > 96) return false;
      }
      return true;
    }

    _drawOverlay() {
      var map = this._map;
      var canvas = this._overlay;
      var ctx = this._overlayCtx;
      if (!map || !canvas || !ctx || !this._overlayVisible || this._destroyed) return;

      var dpr = this._overlayDpr || 1;
      var width = canvas.width / dpr;
      var height = canvas.height / dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);
      if (!width || !height || !this._stationList.length) return;

      var zoom = map.getZoom();
      var center = map.getCenter();
      var baseRadius = Math.min(6.5, Math.max(1.7, 1.8 + zoom * 0.3));
      var alpha = this.isDark ? 0.78 : 0.72;
      var baseColor = this.isDark ? DOT_DARK : DOT_LIGHT;
      var favColor = FAVOURITE;
      var accent = this.isDark ? ACCENT_DARK : ACCENT_LIGHT;
      var selectedId = this._currentId;

      var paths = { base: [], fav: [], selected: [] };
      var i;
      for (i = 0; i < this._stationList.length; i++) {
        var point = this._stationList[i];
        if (!this._isPointVisible(map, point.lon, point.lat, center)) continue;
        var projected;
        try {
          projected = map.project([point.lon, point.lat]);
        } catch (error) {
          continue;
        }
        if (!projected || !isFinite(projected.x) || !isFinite(projected.y)) continue;
        if (projected.x < -baseRadius || projected.x > width + baseRadius ||
            projected.y < -baseRadius || projected.y > height + baseRadius) {
          continue;
        }
        if (point.id === selectedId) paths.selected.push(projected);
        else if (this._favouriteIds.has(point.id)) paths.fav.push(projected);
        else paths.base.push(projected);
      }

      function paint(points, color, radius) {
        if (!points.length) return;
        ctx.beginPath();
        for (var j = 0; j < points.length; j++) {
          var p = points[j];
          ctx.moveTo(p.x + radius, p.y);
          ctx.arc(p.x, p.y, radius, 0, Math.PI * 2);
        }
        ctx.fillStyle = color;
        ctx.fill();
      }

      ctx.globalAlpha = alpha;
      paint(paths.base, baseColor, baseRadius);
      ctx.globalAlpha = Math.min(1, alpha + 0.08);
      paint(paths.fav, favColor, baseRadius * 1.14);
      paint(paths.selected, accent, baseRadius * 1.5);
      ctx.globalAlpha = 1;
    }

    /* ---- interaction ---------------------------------------------------- */

    _queryStations(point, padding) {
      var map = this._map;
      if (!map || !this._styleReady || !map.getLayer(STATION_LAYER)) return [];
      var box = padding
        ? [[point.x - padding, point.y - padding], [point.x + padding, point.y + padding]]
        : point;
      try {
        return map.queryRenderedFeatures(box, { layers: [STATION_LAYER] });
      } catch (error) {
        return [];
      }
    }

    _onMapClick(event) {
      if (this._destroyed) return;
      var station = this._stationAt(event.point);
      if (!station) return;
      if (typeof this.options.onSelect === "function") {
        this.options.onSelect(station.station);
      }
    }

    _stationAt(point) {
      var hit = this._queryStations(point, 5)[0];
      if (hit && hit.properties) {
        var direct = this._stationsById.get(normalizeId(hit.properties.id));
        if (direct) return direct;
      }

      /* Globe dots are only a couple of pixels wide at world zoom, and
         queryRenderedFeatures can miss them. Fall back to the nearest
         projected station, but never through the back of the planet. */
      var map = this._map;
      if (!map) return null;
      var transform = map.transform;
      var best = null;
      var bestDistance = 12 * 12;

      for (var i = 0; i < this._stationList.length; i++) {
        var candidate = this._stationList[i];
        var projected;
        try {
          projected = map.project([candidate.lon, candidate.lat]);
        } catch (error) {
          continue;
        }
        var dx = projected.x - point.x;
        var dy = projected.y - point.y;
        var distance = dx * dx + dy * dy;
        if (distance >= bestDistance) continue;
        if (transform && typeof transform.isLocationOccluded === "function") {
          try {
            if (transform.isLocationOccluded({ lng: candidate.lon, lat: candidate.lat })) {
              continue;
            }
          } catch (error) {}
        }
        best = candidate;
        bestDistance = distance;
      }

      return best;
    }

    _onMapMove(event) {
      if (this._destroyed || !this._styleReady) return;
      this._hoverPoint = event.point;
      if (this._hoverRaf) return;
      var self = this;
      this._hoverRaf = global.requestAnimationFrame(function () {
        self._hoverRaf = 0;
        var point = self._hoverPoint;
        if (!point || self._destroyed) return;
        var hit = self._queryStations(point, 4).length > 0;
        self._setCursor(hit ? "pointer" : "");
      });
    }

    _onCanvasLeave() {
      this._setCursor("");
    }

    _setCursor(value) {
      var map = this._map;
      if (!map) return;
      var canvas = map.getCanvas();
      if (canvas && canvas.style.cursor !== value) canvas.style.cursor = value;
    }

    /* ---- camera --------------------------------------------------------- */

    _zoomBy(delta) {
      if (this._destroyed) return;
      var map = this._ensureMap();
      if (!map) return;
      this._stopAutoRotation(true);
      map.easeTo({
        zoom: clamp(map.getZoom() + delta, MIN_ZOOM, MAX_ZOOM),
        duration: 380,
        essential: true
      });
    }

    _onGestureStart(event) {
      /* Programmatic camera moves have no originalEvent; never let them
         pause or cancel the gentle auto-rotation. */
      if (!event || !event.originalEvent || this._destroyed) return;
      this._gestureDepth++;
      this._stopAutoRotation(false);
      this._setCursor("");
    }

    _onGestureEnd(event) {
      /* Some MapLibre end events (notably wheel zoomend) do not carry an
         originalEvent, so only the start side filters programmatic moves. */
      if (this._destroyed || this._gestureDepth <= 0) return;
      this._gestureDepth--;
      if (this._gestureDepth === 0) this._scheduleRotation(AUTO_ROTATE_IDLE_MS);
    }

    _onCameraIdle() {
      if (this._destroyed || !this._started) return;
      if (this._gestureDepth > 0 || this._rotationRaf) return;
      if (this._map && this._map.getZoom() >= AUTO_ROTATE_MAX_ZOOM) {
        this._stopAutoRotation(false);
        return;
      }
      this._scheduleRotation(AUTO_ROTATE_IDLE_MS);
    }

    _canAutoRotate() {
      if (!this._started || this._destroyed || this._reduceMotion) return false;
      if (!this._styleReady || this._panelOpen) return false;
      if (doc && doc.hidden) return false;
      if (this._gestureDepth > 0) return false;
      var map = this._map;
      if (!map) return false;
      if (map.getZoom() >= AUTO_ROTATE_MAX_ZOOM) return false;
      return true;
    }

    _scheduleRotation(delay) {
      this._clearRotationTimer();
      if (!this._canAutoRotate()) return;
      var self = this;
      this._rotationTimer = global.setTimeout(function () {
        self._rotationTimer = 0;
        self._startAutoRotation();
      }, delay);
    }

    _clearRotationTimer() {
      if (this._rotationTimer) {
        global.clearTimeout(this._rotationTimer);
        this._rotationTimer = 0;
      }
    }

    _startAutoRotation() {
      if (this._rotationRaf || !this._canAutoRotate()) return;
      var map = this._map;
      if (!map) return;

      /* Let any fly-to or drag inertia settle before taking over the camera. */
      if (typeof map.isMoving === "function" && map.isMoving()) {
        this._scheduleRotation(1200);
        return;
      }

      this._rotationLast = 0;
      var self = this;
      var step = AUTO_ROTATE_STEP_DEGREES / AUTO_ROTATE_STEP_MS;

      var loop = function (now) {
        if (!self._rotationRaf) return;
        if (!self._canAutoRotate()) {
          self._stopAutoRotation(false);
          return;
        }
        if (!self._rotationLast) {
          self._rotationLast = now;
          self._rotationRaf = global.requestAnimationFrame(loop);
          return;
        }
        var elapsed = now - self._rotationLast;
        if (elapsed < AUTO_ROTATE_FRAME_MS) {
          self._rotationRaf = global.requestAnimationFrame(loop);
          return;
        }
        elapsed = Math.min(400, elapsed);
        self._rotationLast = now;
        if (elapsed > 0) {
          try {
            var center = map.getCenter();
            map.jumpTo({ center: [center.lng + step * elapsed, center.lat] });
          } catch (error) {
            self._stopAutoRotation(false);
            return;
          }
        }
        /* A zoom event or stop() may have cancelled us during jumpTo. */
        if (self._rotationRaf) {
          self._rotationRaf = global.requestAnimationFrame(loop);
        }
      };

      this._rotationRaf = global.requestAnimationFrame(loop);
    }

    _stopAutoRotation(cancelCamera) {
      this._clearRotationTimer();
      if (this._rotationRaf) {
        global.cancelAnimationFrame(this._rotationRaf);
        this._rotationRaf = 0;
      }
      this._rotationLast = 0;
      if (cancelCamera && this._map && typeof this._map.stop === "function") {
        try { this._map.stop(); } catch (error) {}
      }
    }

    /* ---- pulse ---------------------------------------------------------- */

    _pulseLayerReady() {
      return this._styleReady && this._map && this._map.getLayer(PULSE_LAYER);
    }

    _paintPulseHidden() {
      if (!this._pulseLayerReady()) return;
      this._map.setPaintProperty(PULSE_LAYER, "circle-radius", 14);
      this._map.setPaintProperty(PULSE_LAYER, "circle-stroke-opacity", 0);
    }

    _paintPulseStill() {
      if (!this._pulseLayerReady()) return;
      this._map.setPaintProperty(PULSE_LAYER, "circle-radius", 16);
      this._map.setPaintProperty(PULSE_LAYER, "circle-stroke-opacity", 0.42);
    }

    _updatePulse(now) {
      if (!this._pulseLayerReady()) return;
      if (!this._currentId) {
        this._paintPulseHidden();
        return;
      }
      /* Soft radar ring: expand while fading, then restart. */
      var phase = (now % PULSE_PERIOD_MS) / PULSE_PERIOD_MS;
      this._map.setPaintProperty(PULSE_LAYER, "circle-radius", 13 + 15 * phase);
      this._map.setPaintProperty(PULSE_LAYER, "circle-stroke-opacity", 0.45 * (1 - phase));
    }

    _stopPulse() {
      if (this._pulseRaf) {
        global.cancelAnimationFrame(this._pulseRaf);
        this._pulseRaf = 0;
      }
      this._pulseLast = 0;
    }

    _restartPulse() {
      this._stopPulse();
      if (!this._pulseLayerReady()) return;
      if (!this._started || this._destroyed || (doc && doc.hidden)) {
        this._paintPulseHidden();
        return;
      }
      if (!this._currentId || this._reduceMotion || this._panelOpen) {
        this._paintPulseStill();
        return;
      }

      var self = this;
      var loop = function (now) {
        if (!self._pulseRaf || self._destroyed) return;
        self._pulseRaf = global.requestAnimationFrame(loop);
        if (now - self._pulseLast < PULSE_FRAME_MS) return;
        self._pulseLast = now;
        self._updatePulse(now);
      };
      this._pulseLast = 0;
      this._pulseRaf = global.requestAnimationFrame(loop);
    }

    /* ---- environment ---------------------------------------------------- */

    _onMotionChange() {
      this._reduceMotion = isReducedMotion();
      if (this._reduceMotion) {
        this._stopAutoRotation(false);
      } else if (this._started) {
        this._scheduleRotation(AUTO_ROTATE_IDLE_MS);
      }
      this._restartPulse();
    }

    _onVisibilityChange() {
      if (this._destroyed) return;
      if (doc && doc.hidden) {
        this._stopAutoRotation(false);
        this._stopPulse();
        this._paintPulseHidden();
        this._cancelOverlayFrame();
        this._pulseLast = 0;
        return;
      }
      if (this._started) {
        this._scheduleRotation(AUTO_ROTATE_IDLE_MS);
        this._restartPulse();
        this.resize();
        this._scheduleOverlay();
      }
    }

    _resizeFromBoundary() {
      this.resize();
    }

    _observeSize() {
      var self = this;
      if (global.ResizeObserver) {
        this._resizeObserver = new global.ResizeObserver(function () {
          self.resize();
        });
        this._resizeObserver.observe(this.container);
      } else {
        global.addEventListener("resize", this._onWindowResize, { passive: true });
      }
    }
  }

  Muzic.RadioGlobe = RadioGlobe;
})(window);
