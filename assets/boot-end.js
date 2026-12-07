/* Post-parse boot: skip-link behaviour and the offline shell registration.
   Kept external so the site can ship script-src 'self' without inline script. */
(function () {
  "use strict";

  var skip = document.querySelector(".skip");
  var main = document.getElementById("main");
  if (skip && main) {
    skip.addEventListener("click", function (event) {
      event.preventDefault();
      main.focus();
      if (main.scrollIntoView) main.scrollIntoView();
    });
  }

  if ("serviceWorker" in navigator && /^https?:$/.test(location.protocol)) {
    window.addEventListener("load", function () {
      navigator.serviceWorker.register("sw.js").catch(function () {});
    });
  }
})();
