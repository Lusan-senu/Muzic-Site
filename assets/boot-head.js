/* Pre-paint boot: theme, js marker, and early radio resource hints.
   Kept as a blocking head script so the theme is correct before first paint. */
(function () {
  "use strict";

  var root = document.documentElement;
  var saved = null;
  try { saved = localStorage.getItem("muzic-theme"); } catch (error) {}
  if (saved !== "light" && saved !== "dark") {
    saved = window.matchMedia && window.matchMedia("(prefers-color-scheme: light)").matches
      ? "light" : "dark";
  }
  root.dataset.theme = saved;
  root.className += " js";

  if (!/^#\/?radio(?:[/?]|$)/i.test(location.hash || "")) return;
  [
    ["preconnect", "https://basemaps.cartocdn.com", true],
    ["preconnect", "https://tiles.basemaps.cartocdn.com", true],
    ["preconnect", "https://all.api.radio-browser.info", true],
    ["preload", "assets/vendor/maplibre-gl.js", false, "script"],
    ["preload", "assets/vendor/maplibre-gl.css", false, "style"]
  ].forEach(function (hint) {
    var link = document.createElement("link");
    link.rel = hint[0];
    link.href = hint[1];
    if (hint[2]) link.crossOrigin = "anonymous";
    if (hint[3]) link.as = hint[3];
    document.head.appendChild(link);
  });
})();
