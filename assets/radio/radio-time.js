/* MUZIC live radio — station local time.
   Mirrors the Android radio screen: use a state/province mapping where it
   matters, a country mapping next, and finally the station's longitude as a
   whole-hour estimate. Intl handles daylight saving; a plain UTC offset is the
   fallback when the browser does not know a zone. */
(function (global) {
  "use strict";

  var Muzic = global.Muzic = global.Muzic || {};

  var US = {
    california: "America/Los_Angeles", ca: "America/Los_Angeles",
    washington: "America/Los_Angeles", wa: "America/Los_Angeles",
    oregon: "America/Los_Angeles", or: "America/Los_Angeles",
    nevada: "America/Los_Angeles", nv: "America/Los_Angeles",
    "new york": "America/New_York", ny: "America/New_York",
    florida: "America/New_York", fl: "America/New_York",
    massachusetts: "America/New_York", ma: "America/New_York",
    pennsylvania: "America/New_York", pa: "America/New_York",
    georgia: "America/New_York", ga: "America/New_York",
    illinois: "America/Chicago", il: "America/Chicago",
    texas: "America/Chicago", tx: "America/Chicago",
    colorado: "America/Denver", co: "America/Denver",
    arizona: "America/Phoenix", az: "America/Phoenix",
    hawaii: "Pacific/Honolulu", hi: "Pacific/Honolulu",
    alaska: "America/Anchorage", ak: "America/Anchorage"
  };

  var CANADA = {
    "british columbia": "America/Vancouver", bc: "America/Vancouver",
    alberta: "America/Edmonton", ab: "America/Edmonton",
    ontario: "America/Toronto", on: "America/Toronto",
    quebec: "America/Toronto", qc: "America/Toronto"
  };

  var AUSTRALIA = {
    "new south wales": "Australia/Sydney", nsw: "Australia/Sydney",
    victoria: "Australia/Melbourne", vic: "Australia/Melbourne",
    queensland: "Australia/Brisbane", qld: "Australia/Brisbane",
    "western australia": "Australia/Perth", wa: "Australia/Perth",
    "south australia": "Australia/Adelaide", sa: "Australia/Adelaide"
  };

  var COUNTRIES = {
    GB: "Europe/London", UK: "Europe/London", IE: "Europe/Dublin",
    DE: "Europe/Berlin", FR: "Europe/Paris", IT: "Europe/Rome",
    ES: "Europe/Madrid", PT: "Europe/Lisbon", NL: "Europe/Amsterdam",
    BE: "Europe/Brussels", SE: "Europe/Stockholm", NO: "Europe/Oslo",
    DK: "Europe/Copenhagen", FI: "Europe/Helsinki", PL: "Europe/Warsaw",
    CZ: "Europe/Prague", AT: "Europe/Vienna", CH: "Europe/Zurich",
    GR: "Europe/Athens", TR: "Europe/Istanbul", RU: "Europe/Moscow",
    JP: "Asia/Tokyo", KR: "Asia/Seoul", CN: "Asia/Shanghai", HK: "Asia/Shanghai",
    TW: "Asia/Taipei", IN: "Asia/Kolkata", SG: "Asia/Singapore",
    MY: "Asia/Kuala_Lumpur", TH: "Asia/Bangkok", ID: "Asia/Jakarta",
    PH: "Asia/Manila", VN: "Asia/Ho_Chi_Minh", AE: "Asia/Dubai",
    SA: "Asia/Riyadh", IL: "Asia/Jerusalem", ZA: "Africa/Johannesburg",
    EG: "Africa/Cairo", MX: "America/Mexico_City", BR: "America/Sao_Paulo",
    AR: "America/Argentina/Buenos_Aires", CL: "America/Santiago",
    CO: "America/Bogota", PE: "America/Lima", NZ: "Pacific/Auckland"
  };

  var NAMES = [
    [/united kingdom|britain|england/i, "Europe/London"],
    [/germany/i, "Europe/Berlin"],
    [/france/i, "Europe/Paris"],
    [/japan/i, "Asia/Tokyo"],
    [/italy/i, "Europe/Rome"],
    [/spain/i, "Europe/Madrid"],
    [/brazil/i, "America/Sao_Paulo"],
    [/india/i, "Asia/Kolkata"],
    [/russia/i, "Europe/Moscow"],
    [/china/i, "Asia/Shanghai"]
  ];

  function findZone(station) {
    if (!station) return "";
    var state = String(station.state || "").trim().toLowerCase();
    var code = String(station.countryCode || "").trim().toUpperCase();
    var country = String(station.countryName || "").trim();

    if (code === "US" || /united states|usa/i.test(country)) {
      if (US[state]) return US[state];
    }
    if (code === "CA" || /canada/i.test(country)) {
      if (CANADA[state]) return CANADA[state];
    }
    if (code === "AU" || /australia/i.test(country)) {
      if (AUSTRALIA[state]) return AUSTRALIA[state];
    }
    if (COUNTRIES[code]) return COUNTRIES[code];

    for (var i = 0; i < NAMES.length; i++) {
      if (NAMES[i][0].test(country)) return NAMES[i][1];
    }
    return "";
  }

  function pad(value) {
    return value < 10 ? "0" + value : String(value);
  }

  /* Intl formatters are relatively expensive to construct. The radio page
     calls this every 30 s and for every visible station row, so reuse one
     formatter per time zone instead of building a new object each time. */
  var FORMATTERS = new Map();

  function formatterFor(zone) {
    var formatter = FORMATTERS.get(zone);
    if (formatter) return formatter;
    formatter = new Intl.DateTimeFormat("en-GB", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      timeZone: zone
    });
    FORMATTERS.set(zone, formatter);
    return formatter;
  }

  function offsetTime(station) {
    var lon = Number(station && station.lon);
    if (!isFinite(lon)) return "";
    var offset = Math.max(-12, Math.min(14, Math.round(lon / 15)));
    var now = new Date();
    var shifted = new Date(now.getTime() + now.getTimezoneOffset() * 60000 + offset * 3600000);
    return pad(shifted.getHours()) + ":" + pad(shifted.getMinutes());
  }

  function format(station) {
    var zone = findZone(station);
    if (zone) {
      try {
        return formatterFor(zone).format(new Date());
      } catch (error) { /* fall through to longitude */ }
    }
    return offsetTime(station);
  }

  Muzic.RadioTime = {
    zone: findZone,
    format: format
  };
})(window);
