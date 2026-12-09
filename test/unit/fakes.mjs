// In-memory stand-ins for localStorage, IndexedDB and Web Locks, shared between "page loads".
export function makeDisk() { return { local: new Map(), idb: new Map(), locks: new Set() }; }

// One page's view of the disk. opts.idbHang: IndexedDB writes never complete (the tab is killed
// mid-write). opts.localFull: localStorage throws QuotaExceededError on every write.
export function page(disk, opts = {}) {
  return {
    local: {
      get: (k) => (disk.local.has(k) ? disk.local.get(k) : null),
      set: (k, v) => { if (opts.localFull) { const e = new Error('QuotaExceededError'); e.name = 'QuotaExceededError'; throw e; } disk.local.set(k, String(v)); },
    },
    idb: {
      get: async (k) => (disk.idb.has(k) ? structuredClone(disk.idb.get(k)) : undefined),
      set: (k, v) => (opts.idbHang ? new Promise(() => {}) : Promise.resolve().then(() => { disk.idb.set(k, structuredClone(v)); })),
    },
    locks: opts.noLocks ? null : {
      request: (name, o, cb) => {
        if (disk.locks.has(name)) return Promise.resolve(cb(null));
        disk.locks.add(name); const lock = { name };
        const p = cb(lock); opts.release = () => disk.locks.delete(name); return Promise.resolve(p && p.then ? undefined : p);
      },
    },
  };
}
