/* MUZIC web player — local library.
   File ingestion, metadata, dedupe, object-URL lifetime and persistence live
   here. The UI never touches File objects directly; it listens to events. */
(function (global) {
  "use strict";

  var Muzic = global.Muzic = global.Muzic || {};

  function uniqueId() {
    if (global.crypto && crypto.randomUUID) return crypto.randomUUID();
    return "track-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2);
  }

  function pathOf(file) {
    return file.webkitRelativePath || file._muzicPath || file.name;
  }

  function fileKey(file) {
    return [file.name, file.size, file.lastModified || 0].join("|");
  }

  function looseFileKey(name, size) {
    return String(name || "").toLowerCase() + "|" + Number(size || 0);
  }

  function entryFile(entry, prefix) {
    return new Promise(function (resolve) {
      entry.file(function (file) {
        file._muzicPath = prefix + entry.name;
        resolve(file);
      }, function () {
        resolve(null);
      });
    });
  }

  function readEntry(entry, prefix) {
    if (!entry) return Promise.resolve([]);

    if (entry.isFile) {
      return entryFile(entry, prefix).then(function (file) {
        return file && Muzic.Metadata.isAudioFile(file) ? [{ file: file, path: prefix + entry.name }] : [];
      });
    }

    if (!entry.isDirectory) return Promise.resolve([]);

    return new Promise(function (resolve) {
      var reader = entry.createReader();
      var children = [];
      var nextPrefix = prefix + entry.name + "/";

      function readBatch() {
        reader.readEntries(function (batch) {
          if (!batch.length) {
            Promise.all(children.map(function (child) {
              return readEntry(child, nextPrefix);
            })).then(function (groups) {
              resolve([].concat.apply([], groups));
            });
            return;
          }
          children = children.concat([].slice.call(batch));
          readBatch();
        }, function () {
          resolve([]);
        });
      }

      readBatch();
    });
  }

  function revokeTrack(track) {
    if (track.url) URL.revokeObjectURL(track.url);
  }

  /* Keep a small cover thumbnail instead of the full embedded artwork. A
     1000×1000 JPEG can be hundreds of KB; a 512 px WebP is usually 20–45 KB,
     and it is stored once per album rather than once per track. */
  function coverThumbnail(blob) {
    if (!blob) return Promise.resolve(null);
    if (blob.size <= 48 * 1024) return Promise.resolve(blob);

    return new Promise(function (resolve) {
      var url = URL.createObjectURL(blob);
      var image = new Image();

      function finish(result) {
        URL.revokeObjectURL(url);
        resolve(result && result.size < blob.size ? result : null);
      }

      image.onload = function () {
        try {
          var max = 512;
          var sourceWidth = image.naturalWidth || image.width || 1;
          var sourceHeight = image.naturalHeight || image.height || 1;
          var scale = Math.min(1, max / Math.max(sourceWidth, sourceHeight));
          var width = Math.max(1, Math.round(sourceWidth * scale));
          var height = Math.max(1, Math.round(sourceHeight * scale));

          var canvas = document.createElement("canvas");
          canvas.width = width;
          canvas.height = height;
          var context = canvas.getContext("2d");
          if (!context) return finish(null);
          context.drawImage(image, 0, 0, width, height);

          if (!canvas.toBlob) return finish(null);

          canvas.toBlob(function (webp) {
            if (webp) return finish(webp);
            canvas.toBlob(function (jpeg) {
              finish(jpeg);
            }, "image/jpeg", 0.78);
          }, "image/webp", 0.72);
        } catch (error) {
          finish(null);
        }
      };

      image.onerror = function () { finish(null); };
      image.src = url;
    });
  }

  function norm(value) {
    var text = String(value || "");
    if (text.normalize) text = text.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    return text.toLowerCase().replace(/\s+/g, " ").trim();
  }

  /* Tracks of one album share a cover, so the cover is stored once. */
  function albumKeyFor(meta, fallbackId) {
    if (!meta || !meta.album) return "t:" + fallbackId;
    return "a:" + norm(meta.albumArtist || meta.artist) + "|" + norm(meta.album);
  }

  function handleError(code, message) {
    var error = new Error(message || code);
    error.code = code;
    return error;
  }

  async function resolveHandlePath(root, path) {
    if (!root || !path) return null;
    var parts = String(path).split("/").filter(Boolean);
    if (parts.length && parts[0] === root.name) parts.shift();
    if (!parts.length) return null;

    var directory = root;
    try {
      for (var i = 0; i < parts.length - 1; i++) {
        directory = await directory.getDirectoryHandle(parts[i]);
      }
      return await directory.getFileHandle(parts[parts.length - 1]);
    } catch (error) {
      return null;
    }
  }

  class Library extends EventTarget {
    constructor(store) {
      super();
      this.store = store || null;
      this.tracks = [];
      this._keys = new Set();
      this._byKey = new Map();
      this._byLooseKey = new Map();
      this._importing = false;
      this._order = 0;
      this._initialized = false;
      this.roots = new Map();        /* id -> { id, name, handle } */
      this._covers = new Map();      /* albumKey -> { blob, url } */
      this._coverJobs = new Map();   /* albumKey -> Promise */
      this._savedCovers = new Set(); /* albumKeys already in IndexedDB */
    }

    get importing() {
      return this._importing;
    }

    async init() {
      if (this._initialized) return this.tracks;
      this._initialized = true;

      if (!this.store) return this.tracks;

      var opened = await this.store.open();
      if (!opened || !this.store.available) return this.tracks;

      var rootRecords = await this.store.getAll("roots");
      rootRecords.forEach((record) => {
        if (record && record.handle) this.roots.set(record.id, record);
      });

      var coverRecords = await this.store.getAll("covers");
      coverRecords.forEach((record) => {
        if (!record || !record.blob) return;
        this._covers.set(record.key, {
          blob: record.blob,
          url: URL.createObjectURL(record.blob)
        });
        this._savedCovers.add(record.key);
      });

      var records = await this.store.loadTracks();
      var restored = [];

      for (var r = 0; r < records.length; r++) {
        var record = records[r];
        if (!record) continue;

        /* Records written by the first version carried their own copy of the
           folder handle and cover. Fold them into the shared stores once. */
        if (!record.rootId && record.rootHandle) {
          var legacyRoot = await this._registerRoot(record.rootHandle);
          if (legacyRoot) record.rootId = legacyRoot.id;
        }
        if (record.cover && !record.albumKey) {
          record.albumKey = "t:" + record.id;
        }
        if (record.cover && record.albumKey && !this._covers.has(record.albumKey)) {
          this._covers.set(record.albumKey, {
            blob: record.cover,
            url: URL.createObjectURL(record.cover)
          });
        }

        var track = this._restoreTrack(record);
        if (!track) continue;
        var key = record.key || [record.path, record.size, record.lastModified].join("|");
        if (this._keys.has(key)) continue;
        this._keys.add(key);
        this._byKey.set(key, track);
        this._byLooseKey.set(looseFileKey(track.name, track.size), track);
        this.tracks.push(track);
        this._order = Math.max(this._order, (record.order || 0) + 1);
        restored.push(track);
      }

      if (restored.length) {
        this.dispatchEvent(new CustomEvent("restore", {
          detail: { tracks: restored }
        }));
      }
      return this.tracks;
    }

    /* A linked folder is stored once. Tracks only remember its id. */
    async _registerRoot(handle) {
      if (!handle) return null;
      for (var existing of this.roots.values()) {
        try {
          if (existing.handle === handle || await existing.handle.isSameEntry(handle)) {
            return existing;
          }
        } catch (error) { /* keep looking */ }
      }
      var root = { id: uniqueId(), name: handle.name || "Music", handle: handle };
      this.roots.set(root.id, root);
      if (this.store) await this.store.put("roots", root);
      return root;
    }

    async addFiles(files) {
      var entries = [];
      for (var i = 0; i < files.length; i++) {
        var file = files[i];
        if (Muzic.Metadata.isAudioFile(file)) {
          entries.push({ file: file, path: pathOf(file) });
        }
      }
      return this.addEntries(entries);
    }

    /* Walk a folder handle and return importable entries. */
    async _collectDirectory(handle, root) {
      var entries = [];

      async function walk(directory, prefix) {
        for await (var child of directory.values()) {
          if (child.kind === "file") {
            if (!Muzic.Metadata.isAudioName(child.name)) continue;
            var file = await child.getFile();
            file._muzicPath = prefix + child.name;
            entries.push({
              file: file,
              handle: child,
              root: root,
              path: prefix + child.name
            });
          } else if (child.kind === "directory") {
            await walk(child, prefix + child.name + "/");
          }
        }
      }

      await walk(handle, handle.name + "/");
      return entries;
    }

    async addDirectory(handle) {
      var root = await this._registerRoot(handle);
      var entries = await this._collectDirectory(handle, root);
      return this.addEntries(entries);
    }

    /* Individual files picked with showOpenFilePicker keep a durable handle. */
    async addHandles(handles) {
      var entries = [];
      for (var i = 0; i < handles.length; i++) {
        var handle = handles[i];
        if (!handle || handle.kind !== "file") continue;
        var file = await handle.getFile();
        if (!Muzic.Metadata.isAudioFile(file)) continue;
        file._muzicPath = file.name;
        entries.push({ file: file, handle: handle, root: null, path: file.name });
      }
      return this.addEntries(entries);
    }

    async addDataTransfer(dataTransfer) {
      var items = dataTransfer.items
        ? Array.prototype.filter.call(dataTransfer.items, function (item) { return item.kind === "file"; })
        : [];
      if (!items.length) return this.addFiles(dataTransfer.files);

      /* DataTransfer items expire at the first await, so start every lookup now. */
      var handleJobs = items.map(function (item) {
        return typeof item.getAsFileSystemHandle === "function"
          ? item.getAsFileSystemHandle().catch(function () { return null; })
          : Promise.resolve(null);
      });
      var legacyEntries = items.map(function (item) {
        return item.webkitGetAsEntry ? item.webkitGetAsEntry() : null;
      });

      var handles = await Promise.all(handleJobs);

      /* Chrome/Edge: dropped items come with durable handles, so a dropped
         folder is remembered exactly like one picked with "Add folder". */
      if (handles.length && handles.every(Boolean)) {
        var all = [];
        for (var i = 0; i < handles.length; i++) {
          var handle = handles[i];
          if (handle.kind === "directory") {
            var root = await this._registerRoot(handle);
            all = all.concat(await this._collectDirectory(handle, root));
          } else {
            var file = await handle.getFile();
            if (Muzic.Metadata.isAudioFile(file)) {
              file._muzicPath = file.name;
              all.push({ file: file, handle: handle, root: null, path: file.name });
            }
          }
        }
        return this.addEntries(all);
      }

      var reads = legacyEntries.filter(Boolean).map(function (entry) {
        return readEntry(entry, "");
      });
      if (!reads.length) return this.addFiles(dataTransfer.files);

      var groups = await Promise.all(reads);
      return this.addEntries([].concat.apply([], groups));
    }

    async addEntries(entries) {
      if (!entries.length) {
        this.dispatchEvent(new CustomEvent("importend", {
          detail: { total: 0, added: 0, updated: 0, skipped: 0, saved: 0, unsaved: 0, sessionOnly: 0 }
        }));
        return { added: 0, skipped: 0 };
      }

      if (this.store && !this.store.available) {
        await this.store.open();
      }

      this._importing = true;
      var total = entries.length;
      var added = 0;
      var updated = 0;
      var skipped = 0;
      var sessionOnly = 0;
      var processed = 0;
      var nextToProcess = 0;
      var nextToEmit = 0;
      var results = new Array(total);
      var saveQueue = [];

      this.dispatchEvent(new CustomEvent("importstart", { detail: { total: total } }));

      /* Read four files at a time, but publish tracks in the order the user
         picked them. Completion order should never reshuffle the shelf. */
      var emitReady = () => {
        while (nextToEmit < total && results[nextToEmit]) {
          var result = results[nextToEmit++];

          if (result.updated && result.track) {
            updated++;
            this.dispatchEvent(new CustomEvent("trackupdate", {
              detail: { track: result.track }
            }));
            if (this.store) saveQueue.push({ track: result.track, key: result.key });
            continue;
          }

          if (result.track) {
            /* Order follows the user's selection, not whichever metadata read
               happened to finish first. */
            result.track.order = this._order++;
            this.tracks.push(result.track);
            added++;
            if (result.track.handle) {
              if (this.store) saveQueue.push({ track: result.track, key: result.key });
            } else {
              /* No durable handle (plain picker / drag-drop). Keep the audio
                 for this visit, but still persist lightweight metadata so the
                 songs are visible after a reload. */
              sessionOnly++;
              if (this.store) saveQueue.push({ track: result.track, key: result.key });
            }
            this.dispatchEvent(new CustomEvent("track", { detail: { track: result.track } }));
          } else {
            skipped++;
          }
        }
      };

      var processEntry = async (index) => {
        var entry = entries[index];
        var file = entry.file;
        var key = fileKey(file);
        var loose = looseFileKey(file.name, file.size);
        var existing = this._byKey.get(key) || this._byLooseKey.get(loose) || null;

        if (existing && (existing.handle || existing.url)) {
          results[index] = { skipped: true };
        } else {
          try {
            var meta = await Muzic.Metadata.read(file);
            var albumKey = albumKeyFor(meta, key);
            var cover = await this._coverFor(albumKey, meta.picture);
            meta.picture = undefined; /* drop the full-size art right away */

            if (existing) {
              /* Re-adding the same file revives a metadata-only record after a
                 reload, and upgrades it to a durable handle when the browser
                 can provide one. */
              if (existing.url) URL.revokeObjectURL(existing.url);
              existing.file = file;
              existing.url = URL.createObjectURL(file);
              existing.name = file.name;
              existing.key = key;
              existing.path = entry.path || existing.path;
              existing.handle = entry.handle || existing.handle || null;
              if (entry.root) {
                existing.rootId = entry.root.id;
                existing.rootHandle = entry.root.handle;
              }
              existing.sessionOnly = !existing.handle;
              existing.needsReselect = false;
              existing.persisted = false;
              existing.size = file.size;
              existing.lastModified = file.lastModified || existing.lastModified;
              existing.title = meta.title || existing.title;
              existing.artist = meta.artist || existing.artist;
              existing.album = meta.album || existing.album;
              existing.albumArtist = meta.albumArtist || existing.albumArtist;
              existing.year = meta.year || existing.year;
              existing.track = meta.track || existing.track;
              existing.genre = meta.genre || existing.genre;

              existing.albumKey = albumKey;
              if (cover) {
                existing.coverBlob = cover.blob;
                existing.coverUrl = cover.url;
              }

              this._keys.add(key);
              this._byKey.set(key, existing);
              this._byLooseKey.set(loose, existing);
              results[index] = { updated: true, track: existing, key: key };
            } else {
              var track = this._createTrack(file, entry.path, meta, entry.handle, entry.root, albumKey, cover);
              track.key = key;
              this._keys.add(key);
              this._byKey.set(key, track);
              this._byLooseKey.set(loose, track);
              results[index] = { key: key, track: track };
            }
          } catch (error) {
            /* Let the same file be retried if the read failed. */
            if (!existing) this._keys.delete(key);
            results[index] = { skipped: true };
            this.dispatchEvent(new CustomEvent("trackerror", {
              detail: { file: file, error: error }
            }));
          }
        }

        processed++;
        emitReady();
        this.dispatchEvent(new CustomEvent("importprogress", {
          detail: { loaded: processed, total: total, added: added, skipped: skipped, phase: "read" }
        }));
      };

      var worker = async () => {
        while (nextToProcess < total) {
          var index = nextToProcess++;
          await processEntry(index);
        }
      };

      var workers = [];
      for (var n = 0; n < Math.min(4, total); n++) workers.push(worker());
      await Promise.all(workers);

      /* A metadata read cannot normally leave a hole, but flush defensively. */
      emitReady();

      var saved = 0;
      var unsaved = 0;
      var saveDone = 0;
      var saveTotal = saveQueue.length;

      if (saveTotal) {
        this.dispatchEvent(new CustomEvent("saveprogress", {
          detail: { loaded: 0, total: saveTotal }
        }));

        /* Persist four records at a time. Starting thousands of thumbnail
           decodes at once would spike memory even though the records are tiny. */
        var saveNext = 0;
        var saveWorker = async () => {
          while (saveNext < saveQueue.length) {
            var item = saveQueue[saveNext++];
            var ok = await this._saveTrack(item.track, item.key);
            saveDone++;
            if (ok) saved++;
            else unsaved++;
            this.dispatchEvent(new CustomEvent("saveprogress", {
              detail: { loaded: saveDone, total: saveTotal, saved: saved, unsaved: unsaved }
            }));
          }
        };

        var saveWorkers = [];
        for (var s = 0; s < Math.min(4, saveTotal); s++) saveWorkers.push(saveWorker());
        await Promise.all(saveWorkers);
      }

      this._importing = false;
      var result = {
        added: added,
        updated: updated,
        skipped: skipped,
        saved: saved,
        unsaved: unsaved,
        sessionOnly: sessionOnly
      };
      this.dispatchEvent(new CustomEvent("importend", {
        detail: {
          total: total,
          added: added,
          updated: updated,
          skipped: skipped,
          saved: saved,
          unsaved: unsaved,
          sessionOnly: sessionOnly
        }
      }));
      return result;
    }

    /* One cover per album: decode and shrink it once, share it afterwards. */
    _coverFor(albumKey, picture) {
      var cached = this._covers.get(albumKey);
      if (cached) return Promise.resolve(cached);
      if (!picture || !picture.data || !picture.data.length) return Promise.resolve(null);

      var job = this._coverJobs.get(albumKey);
      if (job) return job;

      var raw = new Blob([picture.data], { type: picture.mime || "image/jpeg" });
      job = coverThumbnail(raw).then((thumb) => {
        var blob = thumb || raw;
        var entry = { blob: blob, url: URL.createObjectURL(blob) };
        this._covers.set(albumKey, entry);
        this._coverJobs.delete(albumKey);
        return entry;
      }).catch(() => {
        this._coverJobs.delete(albumKey);
        return null;
      });
      this._coverJobs.set(albumKey, job);
      return job;
    }

    _createTrack(file, path, meta, handle, root, albumKey, cover) {
      var id = uniqueId();
      return {
        id: id,
        file: file,
        name: file.name,
        handle: handle || null,
        rootId: root ? root.id : "",
        rootHandle: root ? root.handle : null,
        sessionOnly: !handle,
        path: path || pathOf(file),
        url: URL.createObjectURL(file),
        albumKey: albumKey || ("t:" + id),
        coverBlob: cover ? cover.blob : null,
        coverUrl: cover ? cover.url : "",
        title: meta.title || "Untitled",
        artist: meta.artist || "Unknown artist",
        album: meta.album || "",
        albumArtist: meta.albumArtist || "",
        year: meta.year || "",
        track: meta.track || "",
        genre: meta.genre || "",
        duration: 0,
        size: file.size,
        lastModified: file.lastModified || 0,
        order: 0,
        persisted: false
      };
    }

    _restoreTrack(record) {
      if (!record) return null;

      var hasHandle = !!record.handle;
      var root = record.rootId ? this.roots.get(record.rootId) : null;
      var cover = record.albumKey ? this._covers.get(record.albumKey) : null;
      var track = {
        id: record.id || uniqueId(),
        file: null,
        name: record.name || String(record.path || "Audio").split("/").pop(),
        handle: record.handle || null,
        rootId: root ? root.id : "",
        rootHandle: root ? root.handle : (record.rootHandle || null),
        albumKey: record.albumKey || ("t:" + (record.id || "")),
        sessionOnly: !hasHandle,
        needsReselect: !hasHandle,
        path: record.path || (record.handle && record.handle.name) || "Audio",
        url: "",
        coverBlob: cover ? cover.blob : null,
        coverUrl: cover ? cover.url : "",
        title: record.title || "Untitled",
        artist: record.artist || "Unknown artist",
        album: record.album || "",
        albumArtist: record.albumArtist || "",
        year: record.year || "",
        track: record.track || "",
        genre: record.genre || "",
        duration: record.duration || 0,
        size: record.size || 0,
        lastModified: record.lastModified || 0,
        order: record.order || 0,
        persisted: true,
        needsPermission: hasHandle
      };
      return track;
    }

    async _saveTrack(track, key) {
      if (!this.store || !track) return false;

      await this.store.requestPersistence();

      /* Only metadata, one tiny thumbnail per album and a file handle are
         kept. The audio itself stays on disk; the handle lets the browser
         reopen the same file after a reload without copying anything. */
      if (track.coverBlob && track.albumKey && !this._savedCovers.has(track.albumKey)) {
        this._savedCovers.add(track.albumKey);
        var coverSaved = await this.store.put("covers", {
          key: track.albumKey,
          blob: track.coverBlob
        });
        if (!coverSaved) this._savedCovers.delete(track.albumKey);
      }

      var record = {
        id: track.id,
        key: key,
        order: track.order,
        name: track.name,
        path: track.path,
        title: track.title,
        artist: track.artist,
        album: track.album,
        albumArtist: track.albumArtist,
        albumKey: track.albumKey,
        year: track.year,
        track: track.track,
        genre: track.genre,
        duration: track.duration || 0,
        size: track.size,
        lastModified: track.lastModified || 0,
        handle: track.handle || null,
        rootId: track.rootId || "",
        playable: !!track.handle
      };

      var saved = false;
      try {
        saved = await this.store.putTrack(record);
      } catch (error) {
        saved = false;
      }
      track.persisted = saved;
      if (!saved) {
        this.dispatchEvent(new CustomEvent("storageerror", {
          detail: { track: track }
        }));
      }
      return saved;
    }

    /* ---- Reconnect after a reload --------------------------------------- */

    /* How many linked folders still need the browser's read permission. Chrome
       only lets a page ask for it from a click, so the UI offers one button. */
    async accessSummary() {
      var pending = 0;
      var granted = 0;
      for (var root of this.roots.values()) {
        var state = "prompt";
        try { state = await root.handle.queryPermission({ mode: "read" }); } catch (error) {}
        if (state === "granted") granted++;
        else pending++;
      }
      return { roots: this.roots.size, pending: pending, granted: granted };
    }

    /* Call from a click. Asks once per folder, then looks for new music. */
    async reconnect() {
      var outcome = { granted: 0, denied: 0, added: 0, removed: 0 };
      for (var root of this.roots.values()) {
        var state = "prompt";
        try {
          state = await root.handle.queryPermission({ mode: "read" });
          if (state !== "granted") state = await root.handle.requestPermission({ mode: "read" });
        } catch (error) { state = "denied"; }

        if (state !== "granted") { outcome.denied++; continue; }
        outcome.granted++;
        var synced = await this.syncRoot(root);
        outcome.added += synced.added;
        outcome.removed += synced.removed;
      }
      this.dispatchEvent(new CustomEvent("access", { detail: outcome }));
      return outcome;
    }

    /* Rescan every folder that is already readable, without prompting. */
    async syncAll() {
      var outcome = { added: 0, removed: 0 };
      for (var root of this.roots.values()) {
        var state = "prompt";
        try { state = await root.handle.queryPermission({ mode: "read" }); } catch (error) {}
        if (state !== "granted") continue;
        var synced = await this.syncRoot(root);
        outcome.added += synced.added;
        outcome.removed += synced.removed;
      }
      return outcome;
    }

    /* Compare a linked folder with the library by path. Only files that are
       new get their tags read, so a rescan of thousands of tracks is quick. */
    async syncRoot(root) {
      var known = new Map();
      this.tracks.forEach(function (track) {
        if (track.rootId === root.id) known.set(track.path, track);
      });

      var seen = new Set();
      var fresh = [];
      var complete = true;

      async function walk(directory, prefix) {
        for await (var child of directory.values()) {
          if (child.kind === "file") {
            if (!Muzic.Metadata.isAudioName(child.name)) continue;
            var path = prefix + child.name;
            seen.add(path);
            if (!known.has(path)) fresh.push({ handle: child, path: path });
          } else if (child.kind === "directory") {
            await walk(child, prefix + child.name + "/");
          }
        }
      }

      try {
        await walk(root.handle, root.handle.name + "/");
      } catch (error) {
        complete = false; /* drive unplugged, folder renamed: change nothing */
      }

      var entries = [];
      for (var i = 0; i < fresh.length; i++) {
        try {
          var file = await fresh[i].handle.getFile();
          file._muzicPath = fresh[i].path;
          entries.push({ file: file, handle: fresh[i].handle, root: root, path: fresh[i].path });
        } catch (error) { /* unreadable, skip */ }
      }

      var removedIds = [];
      if (complete && seen.size) {
        known.forEach(function (track, path) {
          if (!seen.has(path)) removedIds.push(track.id);
        });
      }
      if (removedIds.length) this.removeTracks(removedIds);

      var added = 0;
      if (entries.length) {
        var result = await this.addEntries(entries);
        added = result.added || 0;
      }
      return { added: added, removed: removedIds.length };
    }

    removeTracks(ids) {
      var drop = new Set(ids);
      var removed = this.tracks.filter(function (track) { return drop.has(track.id); });
      if (!removed.length) return;
      this.tracks = this.tracks.filter(function (track) { return !drop.has(track.id); });
      removed.forEach((track) => {
        if (track.url) URL.revokeObjectURL(track.url);
        this._keys.delete(track.key);
        this._byKey.delete(track.key);
        this._byLooseKey.delete(looseFileKey(track.name, track.size));
      });
      if (this.store) this.store.removeMany("tracks", ids);
      this.dispatchEvent(new CustomEvent("trackremove", { detail: { ids: ids } }));
    }

    /* Resolve a restored File System Access handle into a playable object URL.
       The browser prompts for read permission the first time after a reload. */
    async ensurePlayable(track) {
      if (!track) throw handleError("missing", "No track selected");
      if (track.url) return track;
      if (!track.handle) throw handleError("reselect", "Re-add this music to play it");

      var handle = track.handle;
      var root = track.rootHandle || (handle.kind === "directory" ? handle : null);
      var permission = "granted";

      try {
        if (root && typeof root.queryPermission === "function") {
          permission = await root.queryPermission({ mode: "read" });
          if (permission !== "granted" && typeof root.requestPermission === "function") {
            permission = await root.requestPermission({ mode: "read" });
          }
        } else if (typeof handle.queryPermission === "function") {
          permission = await handle.queryPermission({ mode: "read" });
          if (permission !== "granted" && typeof handle.requestPermission === "function") {
            permission = await handle.requestPermission({ mode: "read" });
          }
        }
      } catch (error) {
        permission = "denied";
      }

      var file = null;
      var fileHandle = handle;

      try {
        file = await fileHandle.getFile();
      } catch (error) {
        file = null;
      }

      /* If the direct file handle lost its permission, walk down from the
         remembered folder handle and reopen the same relative path. */
      if (!file && root) {
        var resolved = await resolveHandlePath(root, track.path);
        if (resolved) {
          fileHandle = resolved;
          track.handle = resolved;
          try { file = await resolved.getFile(); } catch (error) { file = null; }
        }
      }

      if (!file) {
        if (permission !== "granted") {
          throw handleError("permission", "Folder access was not granted");
        }
        throw handleError("missing", "This file is no longer available");
      }

      track.file = file;
      track.url = URL.createObjectURL(file);
      track.size = file.size;
      track.lastModified = file.lastModified || track.lastModified;
      track.persisted = true;
      track.needsPermission = false;
      track.needsReselect = false;
      track.sessionOnly = false;
      this.dispatchEvent(new CustomEvent("trackupdate", { detail: { track: track } }));
      return track;
    }

    async persistTrack(track) {
      if (!track || !track.file || !this.store || !track.handle) return false;
      var key = fileKey(track.file);
      return this._saveTrack(track, key);
    }

    clear() {
      this.tracks.forEach(revokeTrack);
      this._covers.forEach(function (cover) { URL.revokeObjectURL(cover.url); });
      this._covers.clear();
      this._coverJobs.clear();
      this._savedCovers.clear();
      this.roots.clear();
      this.tracks = [];
      this._keys.clear();
      this._byKey.clear();
      this._byLooseKey.clear();
      this._order = 0;
      if (this.store) this.store.clear();
      this.dispatchEvent(new CustomEvent("clear"));
    }
  }

  Muzic.Library = Library;
})(window);
