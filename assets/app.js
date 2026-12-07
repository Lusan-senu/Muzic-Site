/* MUZIC site — theme, floating header, parallax, reveals. No dependencies. */
(function () {
  "use strict";

  var reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var root = document.documentElement;

  /* Missing capture assets should disappear instead of showing a broken
     image. Inline onerror handlers are disallowed by the site CSP. */
  document.querySelectorAll(".phone-shot, .media-poster").forEach(function (image) {
    var remove = function () { image.remove(); };
    if (image.complete && image.naturalWidth === 0) remove();
    else image.addEventListener("error", remove);
  });

  /* Year in the footer */
  var year = document.getElementById("year");
  if (year) year.textContent = String(new Date().getFullYear());

  /* ---- Theme ------------------------------------------------------------- */
  var themeMeta = document.getElementById("theme-color");
  var themeButtons = document.querySelectorAll("[data-theme-toggle]");

  var syncTheme = function () {
    var theme = root.dataset.theme === "light" ? "light" : "dark";
    root.style.colorScheme = theme;
    if (themeMeta) {
      themeMeta.setAttribute("content", theme === "light" ? "#f6faf8" : "#060a0c");
    }
    themeButtons.forEach(function (button) {
      button.setAttribute(
        "aria-label",
        theme === "dark" ? "Switch to light theme" : "Switch to dark theme"
      );
      button.setAttribute("title", theme === "dark" ? "Light theme" : "Dark theme");
    });
  };

  themeButtons.forEach(function (button) {
    button.addEventListener("click", function () {
      var next = root.dataset.theme === "light" ? "dark" : "light";
      root.dataset.theme = next;
      try { localStorage.setItem("muzic-theme", next); } catch (e) {}
      syncTheme();
    });
  });
  syncTheme();

  /* Keep every open tab (and every standalone page) on the same theme. */
  window.addEventListener("storage", function (event) {
    if (event.key !== "muzic-theme") return;
    if (event.newValue !== "light" && event.newValue !== "dark") return;
    root.dataset.theme = event.newValue;
    syncTheme();
  });

  /* Follow the OS theme only while the visitor has not chosen one. */
  var schemeQuery = window.matchMedia ? window.matchMedia("(prefers-color-scheme: light)") : null;
  if (schemeQuery && schemeQuery.addEventListener) {
    schemeQuery.addEventListener("change", function (event) {
      var saved = null;
      try { saved = localStorage.getItem("muzic-theme"); } catch (e) {}
      if (saved === "light" || saved === "dark") return;
      root.dataset.theme = event.matches ? "light" : "dark";
      syncTheme();
    });
  }

  /* ---- Header <-> floating page switcher ---------------------------------- */
  var head = document.getElementById("site-head");
  var bottomNav = document.getElementById("bottom-nav");
  var mini = document.getElementById("mini-player");

  var applyChrome = function () {
    var view = document.body.dataset.view || "home";
    var isPlayer = view === "player";
    var isRadio = view === "radio";
    var isPodcast = view === "podcast";
    var atTop = window.scrollY < 60;
    var hasMini = !!mini && !mini.hidden;
    var hasRadio = document.body.classList.contains("has-radio");

    /* The top pill only exists while the page is at the top. The bottom
       switcher takes over after scrolling, and is always available on the
       player and radio pages (which have no top bar at all). The podcast
       room has its own top bar and folder tabs, so both site bars stay out
       of its way. */
    var showTop = !isPlayer && !isRadio && !isPodcast && atTop;
    var showBottom = !isPodcast && (isPlayer || isRadio || !atTop || hasMini || hasRadio);

    if (head) head.classList.toggle("is-hidden", !showTop);
    if (bottomNav) bottomNav.classList.toggle("is-visible", showBottom);
  };

  /* ---- Policy contents highlight ------------------------------------------ */
  var tocItems = [];
  document.querySelectorAll(".toc a[href^='#']").forEach(function (link) {
    var section = document.getElementById(link.getAttribute("href").slice(1));
    if (section) tocItems.push({ link: link, section: section });
  });

  var updateToc = function () {
    if (!tocItems.length) return;
    /* On the SPA shell the policy lives in a hidden view; measuring it while
       another view is visible would mark the wrong entry. */
    if (document.body.dataset.view && document.body.dataset.view !== "privacy") return;
    var marker = window.innerHeight * 0.35;
    var active = tocItems[0];
    tocItems.forEach(function (item) {
      if (item.section.getBoundingClientRect().top <= marker) active = item;
    });
    var atBottom = window.innerHeight + window.scrollY >=
      document.documentElement.scrollHeight - 4;
    if (atBottom) active = tocItems[tocItems.length - 1];
    tocItems.forEach(function (item) {
      if (item === active) item.link.setAttribute("aria-current", "true");
      else item.link.removeAttribute("aria-current");
    });
  };

  /* ---- Scroll: header state + parallax ------------------------------------ */
  var parallax = document.querySelectorAll("[data-parallax]");

  var scrollFrame = 0;
  var updateScroll = function () {
    scrollFrame = 0;
    var y = window.scrollY;
    var view = document.body.dataset.view || "home";
    /* The parallax orbs only exist on the marketing page. Writing --sy on the
       root invalidates styles for every element, so never touch it on the
       player or radio views (their scroll is already busy with the coverflow
       morph). */
    if (parallax.length && view !== "player" && view !== "radio" && view !== "podcast") {
      root.style.setProperty("--sy", String(y));
    }
    applyChrome();
    updateToc();
  };

  /* Coalesce scroll work into one frame: reading scrollY inside the event can
     force a synchronous layout of the 3D shelf before the browser has painted
     the previous frame. */
  var onScroll = function () {
    var view = document.body.dataset.view || "home";
    /* The player and radio views have a fixed bottom switcher: scrolling does
       not change their chrome, and their morph has its own rAF in the player
       controller. Skip the extra scroll frame entirely. */
    if (view === "player" || view === "radio" || view === "podcast") return;
    if (scrollFrame) return;
    scrollFrame = window.requestAnimationFrame(updateScroll);
  };

  window.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("resize", applyChrome, { passive: true });
  document.addEventListener("muzic:route", applyChrome);
  window.addEventListener("muzic:minichange", applyChrome);
  window.addEventListener("muzic:radiochange", applyChrome);
  applyChrome();
  onScroll();

  /* ---- Reveal on first view ----------------------------------------------- */
  var revealables = document.querySelectorAll("[data-reveal]");
  if ("IntersectionObserver" in window && !reduceMotion) {
    var revealObserver = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add("is-in");
          revealObserver.unobserve(entry.target);
        }
      });
    }, { rootMargin: "0px 0px -8% 0px", threshold: 0.05 });
    revealables.forEach(function (el) { revealObserver.observe(el); });
  } else {
    revealables.forEach(function (el) { el.classList.add("is-in"); });
  }

  /* ==========================================================================
     ASCII headset hero — disabled for now, kept for a future release.
     It activates only when both the markup (#ascii-stage / #ascii-headset) and
     window.MUZIC_HEADSET (assets/headset-frames.js, built with
     tools/make_website_headset.py) are present. Neither is loaded today.
     ========================================================================== */
  var ascii = document.getElementById("ascii-headset");
  var stage = document.getElementById("ascii-stage");
  var headset = window.MUZIC_HEADSET;
  if (ascii && stage && headset && headset.data && headset.data.length) {
    var CELL_ASPECT = 0.62; /* same as AsciiHeadset.kt */
    var FONT = 'ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, ' +
               '"DejaVu Sans Mono", monospace';
    var measure = document.createElement("canvas").getContext("2d");
    var current = -1;
    var spinTarget = 1;
    var spin = 1;

    var fit = function () {
      var box = stage.getBoundingClientRect();
      if (!box.width || !box.height) return;
      var cellW = Math.min(
        (box.width * 0.97) / headset.cols,
        ((box.height * 0.97) / headset.rows) * CELL_ASPECT
      );
      var cellH = cellW / CELL_ASPECT;
      var size = cellH * 1.02;
      ascii.style.fontSize = size + "px";
      ascii.style.lineHeight = cellH + "px";
      if (measure) {
        measure.font = size + "px " + FONT;
        ascii.style.letterSpacing = (cellW - measure.measureText("M").width) + "px";
      }
    };

    var show = function (index) {
      if (index === current) return;
      current = index;
      ascii.textContent = headset.data[index];
    };

    var caption = stage.parentElement
      ? stage.parentElement.querySelector(".ascii-caption")
      : null;

    var updateAsciiScroll = function () {
      var box = stage.getBoundingClientRect();
      var vw = window.innerWidth;
      var vh = window.innerHeight;
      var p = 0;
      if (!reduceMotion) {
        p = Math.max(0, Math.min(1, (window.scrollY - 32) / (vh * 0.78)));
      }
      var e = p * p * (3 - 2 * p);
      var scale = 1 + 2.25 * e;
      var dx = (box.left + box.width / 2 - vw / 2) * (1 - e);
      var dy = (box.top + box.height / 2 - vh / 2) * (1 - e) - vh * 0.05 * e;

      ascii.style.transform =
        "translate3d(" + dx.toFixed(1) + "px," + dy.toFixed(1) + "px,0) scale(" +
        scale.toFixed(3) + ")";
      ascii.style.opacity = (1 - 0.96 * Math.pow(e, 0.38)).toFixed(3);
      spinTarget = 1 - 0.68 * e;
      if (caption) caption.style.opacity = Math.max(0, 1 - e * 3.2).toFixed(3);
    };

    show(0);
    fit();
    updateAsciiScroll();
    window.addEventListener("resize", function () { fit(); updateAsciiScroll(); });
    window.addEventListener("scroll", updateAsciiScroll, { passive: true });

    if (!reduceMotion) {
      var period = (headset.count / headset.fps) * 1000;
      var phase = 0;
      var last = 0;
      var running = false;
      var raf = 0;

      var tick = function (now) {
        if (!last) last = now;
        var dt = Math.min(now - last, 120);
        last = now;
        spin += (spinTarget - spin) * 0.06;
        phase = (phase + dt * spin) % period;
        show(Math.floor((phase / period) * headset.count) % headset.count);
        raf = window.requestAnimationFrame(tick);
      };

      var play = function () {
        if (running) return;
        running = true;
        last = 0;
        raf = window.requestAnimationFrame(tick);
      };

      var pause = function () {
        running = false;
        window.cancelAnimationFrame(raf);
      };

      play();

      document.addEventListener("visibilitychange", function () {
        if (document.hidden) pause();
        else play();
      });
    }
  }

  /* ---- Home hero + feature clips -----------------------------------------
     The hero frame and each feature tile ship with CSS art. A real capture
     fades in only once its file exists, so a missing asset never shows a
     black video box or a broken image. */
  var heroShot = document.querySelector(".phone-shot");
  if (heroShot) {
    if (heroShot.complete && heroShot.naturalWidth) {
      heroShot.classList.add("is-loaded");
    } else {
      heroShot.addEventListener("load", function () {
        heroShot.classList.add("is-loaded");
      });
    }
  }

  document.querySelectorAll(".feature-media").forEach(function (media) {
    var video = media.querySelector("video");
    if (!video) return;

    var reveal = function () { media.classList.add("is-live"); };
    video.addEventListener("loadeddata", reveal);
    if (video.readyState >= 2) reveal();

    if (reduceMotion || !("IntersectionObserver" in window)) return;

    var clipObserver = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        var el = entry.target.querySelector("video");
        if (!el) return;
        var attempt = el.play();
        if (attempt && attempt.catch) attempt.catch(function () {});
      });
    }, { threshold: 0.6 });

    clipObserver.observe(media);
  });
})();
