/* MUZIC web player — local persistence.
   IndexedDB keeps lightweight library records (metadata, a small cover
   thumbnail and — for folders — File System Access handles) plus the last
   playback state. Audio bytes are never copied into browser storage; the
   browser reads the original files directly from disk. */
(function (global) {
  "use strict";

  var Muzic = global.Muzic = global.Muzic || {};
  var DB_NAME = "muzic-web";
  var DB_VERSION = 4;
  var TRACK_STORE = "tracks";
  var STATE_STORE = "state";
  var ROOT_STORE = "roots";   /* linked music folders (one handle each) */
  var COVER_STORE = "covers"; /* one small thumbnail per album, not per track */

  function requestPromise(request) {
    return new Promise(function (resolve, reject) {
      request.onsuccess = function () { resolve(request.result); };
      request.onerror = function () { reject(request.error); };
    });
  }

  function transactionDone(transaction) {
    return new Promise(function (resolve, reject) {
      transaction.oncomplete = function () { resolve(); };
      transaction.onerror = function () { reject(transaction.error); };
      transaction.onabort = function () {
        reject(transaction.error || new Error("IndexedDB transaction aborted"));
      };
    });
  }

  class Store {
    constructor() {
      this.db = null;
      this.available = false;
      this._opening = null;
      this._persistencePromise = null;
    }

    open() {
      if (this._opening) return this._opening;
      if (!("indexedDB" in global)) {
        this._opening = Promise.resolve(false);
        return this._opening;
      }

      this._opening = new Promise((resolve) => {
        var request;
        try {
          request = indexedDB.open(DB_NAME, DB_VERSION);
        } catch (error) {
          resolve(false);
          return;
        }

        request.onupgradeneeded = function () {
          var db = request.result;
          var transaction = request.transaction;
          var oldVersion = request.oldVersion || 0;
          /* Version 1/2 stored entire audio files inside IndexedDB. That made
             a 10 GB music folder cost another ~10 GB of disk. Drop those old
             blob records on upgrade so the space is reclaimed. */
          if (db.objectStoreNames.contains("meta")) db.deleteObjectStore("meta");
          if (db.objectStoreNames.contains("handles")) db.deleteObjectStore("handles");
          if (oldVersion < 3 && db.objectStoreNames.contains(TRACK_STORE)) {
            db.deleteObjectStore(TRACK_STORE);
          }
          if (!db.objectStoreNames.contains(TRACK_STORE)) {
            db.createObjectStore(TRACK_STORE, { keyPath: "id" });
          }
          if (!db.objectStoreNames.contains(ROOT_STORE)) {
            db.createObjectStore(ROOT_STORE, { keyPath: "id" });
          }
          if (!db.objectStoreNames.contains(COVER_STORE)) {
            db.createObjectStore(COVER_STORE, { keyPath: "key" });
          }
          if (!db.objectStoreNames.contains(STATE_STORE)) {
            db.createObjectStore(STATE_STORE);
          } else if (oldVersion < 3) {
            try { transaction.objectStore(STATE_STORE).clear(); } catch (error) {}
          }
        };

        request.onsuccess = function () {
          this.db = request.result;
          this.available = true;
          this.db.onversionchange = () => {
            try { this.db.close(); } catch (error) {}
            this.db = null;
            this.available = false;
          };
          resolve(true);
        }.bind(this);

        request.onerror = function () {
          resolve(false);
        };

        request.onblocked = function () {
          resolve(false);
        };
      });

      return this._opening;
    }

    _transaction(storeNames, mode) {
      if (!this.available || !this.db) throw new Error("Local storage is not open");
      return this.db.transaction(storeNames, mode);
    }

    async loadTracks() {
      if (!this.available) return [];
      try {
        var transaction = this._transaction(TRACK_STORE, "readonly");
        var records = await requestPromise(
          transaction.objectStore(TRACK_STORE).getAll()
        );
        return records.sort(function (a, b) {
          return (a.order || 0) - (b.order || 0);
        });
      } catch (error) {
        return [];
      }
    }

    async putTrack(record) {
      if (!this.available || !record) return false;
      try {
        var transaction = this._transaction(TRACK_STORE, "readwrite");
        transaction.objectStore(TRACK_STORE).put(record);
        await transactionDone(transaction);
        return true;
      } catch (error) {
        return false;
      }
    }

    async deleteTrack(id) {
      if (!this.available) return false;
      try {
        var transaction = this._transaction(TRACK_STORE, "readwrite");
        transaction.objectStore(TRACK_STORE).delete(id);
        await transactionDone(transaction);
        return true;
      } catch (error) {
        return false;
      }
    }

    async loadState() {
      if (!this.available) return null;
      try {
        var transaction = this._transaction(STATE_STORE, "readonly");
        var state = await requestPromise(
          transaction.objectStore(STATE_STORE).get("playback")
        );
        return state || null;
      } catch (error) {
        return null;
      }
    }

    async saveState(state) {
      if (!this.available) return false;
      try {
        var transaction = this._transaction(STATE_STORE, "readwrite");
        transaction.objectStore(STATE_STORE).put(state, "playback");
        await transactionDone(transaction);
        return true;
      } catch (error) {
        return false;
      }
    }

    /* Generic helpers for the roots / covers stores. */
    async getAll(storeName) {
      if (!this.available) return [];
      try {
        var transaction = this._transaction(storeName, "readonly");
        return await requestPromise(transaction.objectStore(storeName).getAll());
      } catch (error) {
        return [];
      }
    }

    async put(storeName, record) {
      if (!this.available || !record) return false;
      try {
        var transaction = this._transaction(storeName, "readwrite");
        transaction.objectStore(storeName).put(record);
        await transactionDone(transaction);
        return true;
      } catch (error) {
        return false;
      }
    }

    async removeMany(storeName, keys) {
      if (!this.available || !keys || !keys.length) return false;
      try {
        var transaction = this._transaction(storeName, "readwrite");
        var objectStore = transaction.objectStore(storeName);
        keys.forEach(function (key) { objectStore.delete(key); });
        await transactionDone(transaction);
        return true;
      } catch (error) {
        return false;
      }
    }

    async clear() {
      if (!this.available) return false;
      try {
        var transaction = this._transaction(
          [TRACK_STORE, STATE_STORE, ROOT_STORE, COVER_STORE], "readwrite");
        transaction.objectStore(TRACK_STORE).clear();
        transaction.objectStore(STATE_STORE).clear();
        transaction.objectStore(ROOT_STORE).clear();
        transaction.objectStore(COVER_STORE).clear();
        await transactionDone(transaction);
        return true;
      } catch (error) {
        return false;
      }
    }

    requestPersistence() {
      if (this._persistencePromise) return this._persistencePromise;
      if (!navigator.storage || typeof navigator.storage.persist !== "function") {
        this._persistencePromise = Promise.resolve(false);
        return this._persistencePromise;
      }
      this._persistencePromise = navigator.storage.persist().catch(function () {
        return false;
      });
      return this._persistencePromise;
    }

    async estimate() {
      if (!navigator.storage || typeof navigator.storage.estimate !== "function") {
        return null;
      }
      try {
        return await navigator.storage.estimate();
      } catch (error) {
        return null;
      }
    }
  }

  Muzic.Store = Store;
})(window);
