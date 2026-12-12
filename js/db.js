/*
 * Browser storage in IndexedDB:
 *   handles    the chosen save folder (a FileSystemDirectoryHandle)
 *   docs       every document: { id, title, html, preview, formulas, chars, created, updated }
 *   snapshots  earlier versions: { id, docId, time, title, html, preview, formulas, chars, hash }
 */
(function () {
  'use strict';

  const NAME = 'matheditor';
  const VERSION = 2;
  let dbPromise = null;

  function open() {
    if (!dbPromise) {
      dbPromise = new Promise((resolve, reject) => {
        if (!window.indexedDB) { reject(new Error('IndexedDB is not available')); return; }
        let req;
        try { req = indexedDB.open(NAME, VERSION); } catch (err) { reject(err); return; }
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains('handles')) db.createObjectStore('handles');
          if (!db.objectStoreNames.contains('docs')) db.createObjectStore('docs', { keyPath: 'id' });
          if (!db.objectStoreNames.contains('snapshots')) {
            const snaps = db.createObjectStore('snapshots', { keyPath: 'id', autoIncrement: true });
            snaps.createIndex('docId', 'docId');
          }
        };
        req.onsuccess = () => {
          const db = req.result;
          // Let a newer version of the page (in another tab) upgrade the database.
          db.onversionchange = () => db.close();
          resolve(db);
        };
        req.onerror = () => reject(req.error);
        req.onblocked = () => console.warn('Math Editor: close other tabs of this page to finish the storage upgrade.');
      });
      dbPromise.catch(() => { dbPromise = null; });
    }
    return dbPromise;
  }

  // Runs fn(stores...) in one transaction and resolves with what fn returns (a request or a value).
  async function run(storeNames, mode, fn) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeNames, mode);
      const stores = [].concat(storeNames).map(n => tx.objectStore(n));
      let out;
      try { out = fn.apply(null, stores); } catch (err) { tx.abort(); reject(err); return; }
      tx.oncomplete = () => resolve(out && typeof out === 'object' && 'readyState' in out ? out.result : out);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error('Transaction aborted'));
    });
  }

  const byUpdatedDesc = (a, b) => (b.updated || 0) - (a.updated || 0);

  window.ME_DB = {
    open,

    getHandle: key => run('handles', 'readonly', st => st.get(key)),
    setHandle: (key, value) => run('handles', 'readwrite', st => st.put(value, key)),

    listDocs: () => run('docs', 'readonly', st => st.getAll()).then(list => list.sort(byUpdatedDesc)),
    getDoc: id => run('docs', 'readonly', st => st.get(id)),
    putDoc: doc => run('docs', 'readwrite', st => st.put(doc)),

    // Removes a document and all its versions.
    deleteDoc: id => run(['docs', 'snapshots'], 'readwrite', (docs, snaps) => {
      docs.delete(id);
      const req = snaps.index('docId').openKeyCursor(IDBKeyRange.only(id));
      req.onsuccess = () => {
        const cur = req.result;
        if (cur) { snaps.delete(cur.primaryKey); cur.continue(); }
      };
    }),

    // Adds a version and keeps only the newest `limit` versions of that document.
    addSnapshot: (snap, limit) => run('snapshots', 'readwrite', st => {
      st.add(snap);
      const req = st.index('docId').getAllKeys(IDBKeyRange.only(snap.docId));
      req.onsuccess = () => {
        const keys = req.result; // oldest first: ids grow over time
        for (let i = 0; i < keys.length - limit; i++) st.delete(keys[i]);
      };
    }),

    // Newest first.
    listSnapshots: docId => run('snapshots', 'readonly', st => st.index('docId').getAll(IDBKeyRange.only(docId)))
      .then(list => list.sort((a, b) => (b.time - a.time) || (b.id - a.id))),

    latestSnapshot: docId => run('snapshots', 'readonly', st => {
      const box = { value: null };
      const req = st.index('docId').openCursor(IDBKeyRange.only(docId), 'prev');
      req.onsuccess = () => { if (req.result) box.value = req.result.value; };
      return box;
    }).then(box => box.value)
  };
})();
