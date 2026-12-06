/* MUZIC web player — local tag reader.
   No uploads, no dependencies. Reads just enough of a local file to pull out
   the common fields and embedded cover art, then falls back to the filename. */
(function (global) {
  "use strict";

  var Muzic = global.Muzic = global.Muzic || {};

  var AUDIO_EXT = /\.(mp3|mp2|m4a|m4b|aac|flac|ogg|oga|opus|wav|wave|webm|weba|aif|aiff|aifc|alac|ape)$/i;
  var UTF8 = new TextDecoder("utf-8");
  var LATIN1 = new TextDecoder("windows-1252");
  var UTF16LE = new TextDecoder("utf-16le");
  var UTF16BE = new TextDecoder("utf-16be");

  var ID3_FIELDS = {
    TIT2: "title", TT2: "title",
    TPE1: "artist", TP1: "artist",
    TALB: "album", TAL: "album",
    TPE2: "albumArtist", TP2: "albumArtist",
    TRCK: "track", TRK: "track",
    TDRC: "year", TYER: "year", TYE: "year",
    TCON: "genre", TCO: "genre"
  };

  var MP4_FIELDS = {
    "\u00A9nam": "title",
    "\u00A9ART": "artist",
    "\u00A9alb": "album",
    "aART": "albumArtist",
    "\u00A9day": "year",
    "\u00A9gen": "genre",
    "gnre": "genre"
  };

  var GENERIC_FOLDERS = /^(music|musik|audio|songs|downloads|desktop|documents|library|música|musique)$/i;

  function isAudioFile(file) {
    return !!file && (AUDIO_EXT.test(file.name || "") ||
      (file.type || "").indexOf("audio/") === 0 ||
      (file.type || "") === "application/ogg");
  }

  function bytesOf(buffer) {
    return new Uint8Array(buffer);
  }

  function readRange(file, start, end) {
    return file.slice(start, Math.min(end, file.size)).arrayBuffer().then(bytesOf);
  }

  function ascii(bytes, start, length) {
    var out = "";
    var end = Math.min(bytes.length, start + length);
    for (var i = start; i < end; i++) out += String.fromCharCode(bytes[i]);
    return out;
  }

  function startsWith(bytes, text) {
    if (bytes.length < text.length) return false;
    for (var i = 0; i < text.length; i++) {
      if (bytes[i] !== text.charCodeAt(i)) return false;
    }
    return true;
  }

  function u16be(bytes, offset) {
    return (bytes[offset] << 8) | bytes[offset + 1];
  }

  function u24be(bytes, offset) {
    return (bytes[offset] << 16) | (bytes[offset + 1] << 8) | bytes[offset + 2];
  }

  function u32be(bytes, offset) {
    return ((bytes[offset] * 0x1000000) + (bytes[offset + 1] << 16) +
      (bytes[offset + 2] << 8) + bytes[offset + 3]) >>> 0;
  }

  function u32le(bytes, offset) {
    return (bytes[offset] + (bytes[offset + 1] << 8) +
      (bytes[offset + 2] << 16) + (bytes[offset + 3] * 0x1000000)) >>> 0;
  }

  function u64be(bytes, offset) {
    var high = u32be(bytes, offset);
    var low = u32be(bytes, offset + 4);
    return high * 0x100000000 + low;
  }

  function syncSafe(bytes, offset) {
    return ((bytes[offset] & 0x7f) << 21) |
      ((bytes[offset + 1] & 0x7f) << 14) |
      ((bytes[offset + 2] & 0x7f) << 7) |
      (bytes[offset + 3] & 0x7f);
  }

  function clean(value) {
    if (!value) return "";
    return String(value)
      .replace(/\u0000/g, " / ")
      .replace(/\s*\/\s*(\/\s*)+/g, " / ")
      .replace(/^\s*\/\s*|\s*\/\s*$/g, "")
      .replace(/\s+/g, " ")
      .trim();
  }

  function decodeText(bytes, encoding) {
    if (!bytes || !bytes.length) return "";
    var body = bytes;
    if (encoding === 1) {
      if (body.length >= 2 && body[0] === 0xff && body[1] === 0xfe) {
        body = body.subarray(2);
        return clean(UTF16LE.decode(body));
      }
      if (body.length >= 2 && body[0] === 0xfe && body[1] === 0xff) {
        body = body.subarray(2);
        return clean(UTF16BE.decode(body));
      }
      return clean(UTF16LE.decode(body));
    }
    if (encoding === 2) return clean(UTF16BE.decode(body));
    if (encoding === 3) return clean(UTF8.decode(body));
    return clean(LATIN1.decode(body));
  }

  function decodeTextFrame(bytes) {
    if (!bytes || !bytes.length) return "";
    return decodeText(bytes.subarray(1), bytes[0]);
  }

  function findTerminator(bytes, start, encoding) {
    var wide = encoding === 1 || encoding === 2;
    if (wide) {
      for (var i = start; i + 1 < bytes.length; i += 2) {
        if (bytes[i] === 0 && bytes[i + 1] === 0) return i;
      }
      return bytes.length;
    }
    for (var j = start; j < bytes.length; j++) {
      if (bytes[j] === 0) return j;
    }
    return bytes.length;
  }

  function sniffMime(bytes, fallback) {
    if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
      return "image/jpeg";
    }
    if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 &&
      bytes[2] === 0x4e && bytes[3] === 0x47) {
      return "image/png";
    }
    if (bytes.length >= 12 && ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 4) === "WEBP") {
      return "image/webp";
    }
    if (bytes.length >= 6 && ascii(bytes, 0, 3) === "GIF") return "image/gif";
    return fallback || "image/jpeg";
  }

  function parseId3Picture(body, version2) {
    if (!body || body.length < 4) return null;
    var encoding = body[0];
    var cursor = 1;
    var mime = "image/jpeg";

    if (version2) {
      var format = ascii(body, cursor, 3).toUpperCase();
      cursor += 3;
      if (format === "PNG") mime = "image/png";
      else if (format === "GIF") mime = "image/gif";
    } else {
      var mimeEnd = findTerminator(body, cursor, 0);
      mime = ascii(body, cursor, mimeEnd - cursor) || mime;
      cursor = mimeEnd + 1;
    }

    if (cursor >= body.length) return null;
    cursor++; /* picture type */
    var descriptionEnd = findTerminator(body, cursor, encoding);
    cursor = descriptionEnd + (encoding === 1 || encoding === 2 ? 2 : 1);
    if (cursor >= body.length) return null;

    var data = body.subarray(cursor);
    if (!data.length) return null;
    return {
      data: data,
      mime: sniffMime(data, mime)
    };
  }

  function findFirstId3Frame(bytes, version) {
    var header = version === 2 ? 6 : 10;
    var limit = Math.min(bytes.length - header, 300);
    for (var i = 10; i < limit; i++) {
      var id = version === 2 ? ascii(bytes, i, 3) : ascii(bytes, i, 4);
      if (version === 2 ? /^[A-Z0-9]{3}$/.test(id) : /^[A-Z0-9]{4}$/.test(id)) {
        var size = version === 2
          ? u24be(bytes, i + 3)
          : (version === 3 ? u32be(bytes, i + 4) : syncSafe(bytes, i + 4));
        if (size > 0 && i + header + size <= bytes.length) return i;
      }
    }
    return 10;
  }

  async function readId3(file) {
    var header = await readRange(file, 0, 10);
    if (header.length < 10 || !startsWith(header, "ID3")) return null;
    var version = header[3];
    if (version < 2 || version > 4) return null;
    var tagSize = Math.min(syncSafe(header, 6) + 10, 32 * 1024 * 1024);
    var bytes = await readRange(file, 0, tagSize);
    var fields = {};
    var picture = null;
    var offset = findFirstId3Frame(bytes, version);
    var headerSize = version === 2 ? 6 : 10;

    while (offset + headerSize <= bytes.length) {
      if (bytes[offset] === 0) break;
      var id = version === 2 ? ascii(bytes, offset, 3) : ascii(bytes, offset, 4);
      if (!(version === 2 ? /^[A-Z0-9]{3}$/.test(id) : /^[A-Z0-9]{4}$/.test(id))) break;

      var frameSize = version === 2
        ? u24be(bytes, offset + 3)
        : (version === 3 ? u32be(bytes, offset + 4) : syncSafe(bytes, offset + 4));
      if (frameSize <= 0 || offset + headerSize + frameSize > bytes.length) break;

      var flags = version === 2 ? 0 : (bytes[offset + 8] << 8) | bytes[offset + 9];
      var bodyStart = offset + headerSize;
      var body = bytes.subarray(bodyStart, bodyStart + frameSize);
      var compressed = version === 3 ? (flags & 0x0080) !== 0 : (flags & 0x0008) !== 0;
      var encrypted = version === 3 ? (flags & 0x0040) !== 0 : (flags & 0x0004) !== 0;

      if (!compressed && !encrypted) {
        if (ID3_FIELDS[id]) fields[ID3_FIELDS[id]] = decodeTextFrame(body);
        if (id === "APIC" || id === "PIC") {
          picture = parseId3Picture(body, version === 2);
        }
      }
      offset = bodyStart + frameSize;
    }

    if (!fields.title && !fields.artist && !fields.album && !picture) return null;
    fields.picture = picture || undefined;
    return fields;
  }

  function parseFlacPicture(bytes) {
    if (!bytes || bytes.length < 32) return null;
    var cursor = 0;
    cursor += 4; /* picture type (front cover, back cover, artist…) */
    var mimeLength = u32be(bytes, cursor);
    cursor += 4;
    if (cursor + mimeLength > bytes.length) return null;
    var mime = ascii(bytes, cursor, mimeLength);
    cursor += mimeLength;
    var descriptionLength = u32be(bytes, cursor);
    cursor += 4 + descriptionLength;
    cursor += 16; /* width, height, depth, colours */
    if (cursor + 4 > bytes.length) return null;
    var dataLength = u32be(bytes, cursor);
    cursor += 4;
    if (!dataLength || cursor + dataLength > bytes.length) return null;
    var data = bytes.subarray(cursor, cursor + dataLength);
    return { data: data, mime: sniffMime(data, mime) };
  }

  function parseVorbisComments(bytes, fields) {
    if (!bytes || bytes.length < 8) return;
    var cursor = 0;
    var vendorLength = u32le(bytes, cursor);
    cursor += 4 + vendorLength;
    if (cursor + 4 > bytes.length) return;
    var count = u32le(bytes, cursor);
    cursor += 4;

    for (var i = 0; i < count && cursor + 4 <= bytes.length; i++) {
      var length = u32le(bytes, cursor);
      cursor += 4;
      if (!length || cursor + length > bytes.length) break;
      var line = UTF8.decode(bytes.subarray(cursor, cursor + length));
      cursor += length;
      var split = line.indexOf("=");
      if (split < 1) continue;
      var key = line.slice(0, split).toUpperCase();
      var value = line.slice(split + 1);
      var field = {
        TITLE: "title",
        ARTIST: "artist",
        ALBUM: "album",
        ALBUMARTIST: "albumArtist",
        DATE: "year",
        TRACKNUMBER: "track",
        GENRE: "genre"
      }[key];
      if (field && !fields[field]) fields[field] = clean(value);
    }
  }

  async function readFlac(file) {
    var bytes = await readRange(file, 0, Math.min(file.size, 16 * 1024 * 1024));
    if (bytes.length < 4 || !startsWith(bytes, "fLaC")) return null;
    var fields = {};
    var picture = null;
    var offset = 4;

    while (offset + 4 <= bytes.length) {
      var flags = bytes[offset];
      var type = flags & 0x7f;
      var length = u24be(bytes, offset + 1);
      var start = offset + 4;
      var end = start + length;
      if (end > bytes.length) break;

      if (type === 4) parseVorbisComments(bytes.subarray(start, end), fields);
      if (type === 6) picture = parseFlacPicture(bytes.subarray(start, end));

      offset = end;
      if (flags & 0x80) break;
    }

    if (!fields.title && !fields.artist && !fields.album && !picture) return null;
    fields.picture = picture || undefined;
    return fields;
  }

  function findAtom(bytes, type, start, end) {
    var offset = start;
    while (offset + 8 <= end) {
      var size = u32be(bytes, offset);
      var headerSize = 8;
      if (size === 1) {
        if (offset + 16 > end) return null;
        size = u64be(bytes, offset + 8);
        headerSize = 16;
      } else if (size === 0) {
        size = end - offset;
      }
      if (size < headerSize || offset + size > end) return null;
      var atomType = ascii(bytes, offset + 4, 4);
      if (atomType === type) {
        return {
          type: atomType,
          start: offset,
          bodyStart: offset + headerSize,
          end: offset + size
        };
      }
      offset += size;
    }
    return null;
  }

  function mp4DataValue(bytes, item) {
    var data = findAtom(bytes, "data", item.bodyStart, item.end);
    if (!data || data.bodyStart + 8 > data.end) return null;
    return {
      type: u32be(bytes, data.bodyStart),
      value: bytes.subarray(data.bodyStart + 8, data.end)
    };
  }

  async function readMp4(file) {
    var offset = 0;
    var moov = null;
    var guard = 0;

    while (offset + 8 <= file.size && guard++ < 64) {
      var head = await readRange(file, offset, offset + 16);
      if (head.length < 8) break;
      var size = u32be(head, 0);
      var headerSize = 8;
      if (size === 1) {
        if (head.length < 16) break;
        size = u64be(head, 8);
        headerSize = 16;
      } else if (size === 0) {
        size = file.size - offset;
      }
      if (size < headerSize) break;

      if (ascii(head, 4, 4) === "moov") {
        var readSize = Math.min(size, 32 * 1024 * 1024);
        moov = await readRange(file, offset, offset + readSize);
        var moovHeader = size === 1 ? 16 : 8;
        var bodyStart = moovHeader;
        var moovEnd = Math.min(moov.length, size);
        var udta = findAtom(moov, "udta", bodyStart, moovEnd);
        var meta = udta ? findAtom(moov, "meta", udta.bodyStart, udta.end) : null;
        if (!meta) meta = findAtom(moov, "meta", bodyStart, moovEnd);
        if (!meta) break;
        var ilst = findAtom(moov, "ilst", meta.bodyStart + 4, meta.end);
        if (!ilst) break;

        var fields = {};
        var picture = null;
        var cursor = ilst.bodyStart;
        while (cursor + 8 <= ilst.end) {
          var itemSize = u32be(moov, cursor);
          var itemHeader = 8;
          if (itemSize === 1) {
            itemSize = u64be(moov, cursor + 8);
            itemHeader = 16;
          }
          if (itemSize < itemHeader || cursor + itemSize > ilst.end) break;
          var item = {
            bodyStart: cursor + itemHeader,
            end: cursor + itemSize
          };
          var itemType = ascii(moov, cursor + 4, 4);
          var value = mp4DataValue(moov, item);

          if (value && MP4_FIELDS[itemType]) {
            fields[MP4_FIELDS[itemType]] = clean(UTF8.decode(value.value));
          } else if (value && itemType === "trkn") {
            if (value.value.length >= 4) fields.track = String(u16be(value.value, 2));
          } else if (value && itemType === "covr" && value.value.length > 8) {
            picture = {
              data: value.value,
              mime: sniffMime(value.value, value.type === 14 ? "image/png" : "image/jpeg")
            };
          }
          cursor += itemSize;
        }

        if (!fields.title && !fields.artist && !fields.album && !picture) return null;
        fields.picture = picture || undefined;
        return fields;
      }
      offset += size;
    }
    return null;
  }

  function filenameInfo(file) {
    var path = file.webkitRelativePath || file._muzicPath || "";
    var parts = path.split("/").filter(Boolean);
    var folder = parts.length > 1 ? parts[parts.length - 2] : "";

    var base = (file.name || "Untitled").replace(/\.[^.]+$/, "");
    base = base.replace(/^\s*\d{1,3}[\s._-]+/, "").trim();

    var split = base.split(/\s+[-–—]\s+/);
    var title = base;
    var artist = "";
    if (split.length >= 2) {
      artist = split[0].trim();
      title = split.slice(1).join(" - ").trim();
    }

    return {
      title: title || base || "Untitled",
      artist: artist,
      album: folder && !GENERIC_FOLDERS.test(folder) ? folder : "",
      albumArtist: "",
      genre: "",
      year: "",
      track: "",
      picture: undefined
    };
  }

  async function readMetadata(file) {
    var fallback = filenameInfo(file);
    var tags = null;

    try {
      var head = await readRange(file, 0, 12);
      if (startsWith(head, "ID3")) tags = await readId3(file);
      else if (startsWith(head, "fLaC")) tags = await readFlac(file);
      else if (ascii(head, 4, 4) === "ftyp") tags = await readMp4(file);
    } catch (error) {
      if (global.console && console.warn) {
        console.warn("MUZIC: could not read tags for", file.name, error);
      }
    }

    var merged = {};
    Object.keys(fallback).forEach(function (key) {
      merged[key] = fallback[key];
    });
    if (tags) {
      Object.keys(tags).forEach(function (key) {
        if (key === "picture") {
          if (tags.picture) merged.picture = tags.picture;
        } else if (tags[key]) {
          merged[key] = tags[key];
        }
      });
    }
    return merged;
  }

  Muzic.Metadata = {
    isAudioFile: isAudioFile,
    isAudioName: function (name) { return AUDIO_EXT.test(name || ""); },
    read: readMetadata
  };
})(window);
