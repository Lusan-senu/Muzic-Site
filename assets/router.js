/* MUZIC site — hash router for the views.
   The landing page, player, privacy policy and terms live in one document so
   audio keeps playing and the theme never has to be re-applied between pages.
   player.html, privacy.html and terms.html redirect here so direct links work. */
(function (global) {
  "use strict";

  var Muzic = global.Muzic = global.Muzic || {};
  var reduceMotion = window.matchMedia &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  var ROUTES = {
    home: {
      hash: "#/",
      title: "MUZIC — your music, your way",
      description: "MUZIC is a fast, private music player for Android. Offline playback, a real equalizer and lyrics that follow. No account, no ads, no tracking."
    },
    player: {
      hash: "#/player",
      title: "MUZIC — web player",
      description: "Play the music on your device in a local-first web player. Album covers scroll in 3D, files never leave your browser."
    },
    radio: {
      hash: "#/radio",
      title: "MUZIC — live radio",
      description: "Explore live radio stations from around the world on an interactive globe. Search by genre, country or language. Free, no account."
    },
    podcast: {
      hash: "#/podcast",
      title: "MUZIC — podcasts",
      description: "A free, local-first podcast player. Follow shows, search episodes, build a queue and pick up where you left off. No account, no ads."
    },
    privacy: {
      hash: "#/privacy",
      title: "Privacy Policy — MUZIC",
      description: "How the MUZIC Android music player handles your data, the permissions it asks for, and the third-party services it can talk to."
    },
    terms: {
      hash: "#/terms",
      title: "Terms of Service — MUZIC",
      description: "The rules for using the MUZIC Android music player, including the trial, the one-time unlock and third-party services."
    }
  };

  var current = "";
  var lastRouteHash = "";
  var descriptionMeta = document.querySelector('meta[name="description"]');

  function routeFromHash(hash) {
    var path = String(hash || "").replace(/^#\/?/, "").split(/[/?]/)[0].toLowerCase();
    if (path === "player" || path === "privacy" || path === "radio" ||
        path === "podcast" || path === "terms") return path;
    return "home";
  }

  function isRouteHash(hash) {
    if (typeof hash !== "string") return false;
    if (hash.indexOf("#/") === 0) return true;
    /* Older links used #player / #privacy without the slash. */
    var bare = hash.replace(/^#/, "").toLowerCase();
    return bare === "player" || bare === "privacy" || bare === "radio" ||
      bare === "podcast" || bare === "terms";
  }

  function panelFor(view) {
    return document.querySelector('[data-view-panel="' + view + '"]');
  }

  function instantTop() {
    try {
      window.scrollTo({ top: 0, left: 0, behavior: "instant" });
    } catch (error) {
      window.scrollTo(0, 0);
    }
  }

  function scrollToSection(element) {
    if (!element) return;
    element.scrollIntoView({
      behavior: reduceMotion ? "auto" : "smooth",
      block: "start"
    });
  }

  function show(view, options) {
    var settings = options || {};
    var target = ROUTES[view] ? view : "home";
    var previous = current;
    var changed = previous !== target;
    current = target;

    document.documentElement.dataset.view = target;
    document.body.dataset.view = target;
    document.body.classList.toggle("view-home", target === "home");
    document.body.classList.toggle("view-player", target === "player");
    document.body.classList.toggle("view-radio", target === "radio");
    document.body.classList.toggle("view-podcast", target === "podcast");
    document.body.classList.toggle("view-privacy", target === "privacy" || target === "terms");
    document.body.classList.toggle("player-page", target === "player");
    document.body.classList.toggle("radio-page", target === "radio");
    document.body.classList.toggle("podcast-page", target === "podcast");

    document.querySelectorAll("[data-view-panel]").forEach(function (panel) {
      panel.hidden = panel.dataset.viewPanel !== target;
    });

    document.querySelectorAll("[data-nav]").forEach(function (link) {
      var active = link.dataset.nav === target;
      if (active) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    });

    document.title = ROUTES[target].title;
    if (descriptionMeta) descriptionMeta.setAttribute("content", ROUTES[target].description);

    if (changed || settings.scrollTop) instantTop();

    document.dispatchEvent(new CustomEvent("muzic:route", {
      detail: {
        view: target,
        previous: previous,
        initial: !!settings.initial,
        section: settings.section || ""
      }
    }));

    if (settings.section) {
      var section = document.getElementById(settings.section);
      if (section) {
        window.requestAnimationFrame(function () { scrollToSection(section); });
      }
    }
  }

  function handleHash(options) {
    var settings = options || {};
    var hash = global.location.hash || "";

    if (isRouteHash(hash)) {
      var view = routeFromHash(hash);
      var shouldTop = current !== view || lastRouteHash !== hash;
      lastRouteHash = hash;
      show(view, { initial: !!settings.initial, scrollTop: shouldTop });
      return;
    }

    var id = hash.replace(/^#/, "");
    var element = id ? document.getElementById(id) : null;

    if (!element) {
      lastRouteHash = "";
      if (!current) show("home", { initial: !!settings.initial });
      return;
    }

    var panel = element.closest("[data-view-panel]");
    var view = panel ? panel.dataset.viewPanel : (current || "home");

    if (current !== view) {
      show(view, { initial: !!settings.initial, scrollTop: false });
    } else if (!current) {
      show(view, { initial: !!settings.initial, scrollTop: false });
    }

    lastRouteHash = "";
    window.requestAnimationFrame(function () { scrollToSection(element); });
  }

  global.addEventListener("hashchange", function () { handleHash(); });

  var bootView = (function () {
    var hash = global.location.hash || "";
    if (isRouteHash(hash)) return routeFromHash(hash);
    if (hash.length > 1) {
      var element = document.getElementById(hash.slice(1));
      if (element) {
        var panel = element.closest("[data-view-panel]");
        if (panel) return panel.dataset.viewPanel;
      }
    }
    return "home";
  })();

  show(bootView, { initial: true, scrollTop: true });

  Muzic.Router = {
    go: function (view) {
      var target = ROUTES[view] ? view : "home";
      global.location.hash = ROUTES[target].hash;
    },
    current: function () { return current; }
  };
})(window);
