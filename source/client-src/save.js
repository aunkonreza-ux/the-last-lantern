// Progress + settings, save format v2.
//
// Every save is an envelope { schema, rev, savedAt, sum, data }:
// - rev is a counter that goes up by one on every save. Load picks the highest valid rev found in
//   localStorage or IndexedDB; savedAt only breaks ties (device clocks can move backwards).
// - sum is a checksum of rev + data. A record that fails it is ignored and the player is told.
// localStorage is written synchronously on every save. IndexedDB goes through a queue with one
// write in flight at a time; a newer snapshot replaces any queued one, so writes never interleave.
// A v1 save (lanternfall-save-v1) is copied to lanternfall-save-v1-backup in both stores before it
// is migrated, and is never modified or deleted.
export const SCHEMA = 2;
export const KEY = 'lanternfall-save-v2';
export const V1_KEY = 'lanternfall-save-v1';
export const V1_BACKUP_KEY = 'lanternfall-save-v1-backup';
const DB = 'lanternfall', STORE = 'kv';

export function defaultSave() {
  return {
    v: SCHEMA,
    unlocked: { stage: 1, survival: false, kenta: false, burst: false, dawn: false },
    best: { market: 0, canal: 0, spire: 0, survival: 0 },
    bestRank: {},
    achievements: {},
    hero: 'suzu',
    tutorialDone: false,
    stats: { runs: 0, lumen: 0, bestDistance: 0 },
    settings: { master: 1, music: 0.7, sfx: 0.9, monsters: 0.9, mute: false, noFlash: false, reduceMotion: false, tipSize: 1, hiContrast: false, steer: 1, swipe: 1, assistTurns: false, haptics: false, steerMode: 'touch', gyroSens: 'medium', gyroDead: 2, gyroAutoCal: true, showMeter: false, quality: 'auto', reduceFx: false, leftHanded: false, slide: true, roll: true, autoVault: true, holdJump: true, strikeBtn: true },
    inv: {}, hotbar: [null, null, null, null], grants: {}, fragments: {}, story: {},
    // v2: adventure state (empty until later stages use it)
    flags: {}, missions: {}, memories: {}, relationships: {}, choices: {},
    skills: { points: 0, spent: {} }, loadout: {}, districts: {},
  };
}

const clone = (o) => JSON.parse(JSON.stringify(o));

function merge(base, data) {
  if (!data || typeof data !== 'object') return base;
  for (const k of Object.keys(base)) {
    if (data[k] === undefined) continue;
    if (base[k] && typeof base[k] === 'object' && !Array.isArray(base[k])) base[k] = merge(base[k], data[k]);
    else base[k] = data[k];
  }
  for (const k of Object.keys(data)) if (base[k] === undefined) base[k] = data[k];
  return base;
}

// ---------- migrations: one pure, idempotent step per version ----------
// Skill points a returning player starts with: one per chapter already cleared.
export function starterPoints(d) { return Math.max(0, ((d.unlocked && d.unlocked.stage) || 1) - 1); }

export const MIGRATIONS = {
  // v1 -> v2: every existing field is kept; new adventure fields are added.
  1: (d) => {
    const o = clone(d);
    for (const k of ['flags', 'missions', 'relationships', 'choices', 'loadout', 'districts']) if (!o[k] || typeof o[k] !== 'object') o[k] = {};
    o.memories = o.memories && typeof o.memories === 'object' ? o.memories : {};
    for (const [stage, list] of Object.entries(o.fragments || {})) {
      if (!Array.isArray(list)) continue;
      o.memories[stage] = [...new Set([...(o.memories[stage] || []), ...list])].sort((a, b) => a - b);
    }
    if (!o.skills || typeof o.skills !== 'object') o.skills = { points: starterPoints(o), spent: {} };
    o.v = 2;
    return o;
  },
};

// Applies every step from the save's version up to SCHEMA. Running it twice gives the same result.
export function migrate(data) {
  let d = clone(data); let v = d.v || 1;
  while (v < SCHEMA) {
    const step = MIGRATIONS[v]; if (!step) throw new Error('no migration from v' + v);
    d = step(d); v = d.v;
  }
  return d;
}

// ---------- integrity ----------
export function checksum(rev, data) {
  const s = rev + ':' + JSON.stringify(data);
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(16);
}
export function envelope(rev, data, savedAt = Date.now()) { return { schema: SCHEMA, rev, savedAt, sum: checksum(rev, data), data }; }
export function valid(rec) {
  return !!rec && typeof rec === 'object' && Number.isInteger(rec.rev) && rec.data && typeof rec.data === 'object' && rec.sum === checksum(rec.rev, rec.data);
}
// Highest rev wins; savedAt only breaks a tie.
export function newest(records) {
  let best = null;
  for (const r of records) if (r && (!best || r.rev > best.rev || (r.rev === best.rev && (r.savedAt || 0) > (best.savedAt || 0)))) best = r;
  return best;
}

// ---------- storage backends (replaceable in tests) ----------
function browserLocal() {
  try { const ls = self.localStorage; if (!ls) return null; return { get: (k) => ls.getItem(k), set: (k, v) => ls.setItem(k, v) }; } catch (e) { return null; }
}
function browserIdb() {
  if (typeof indexedDB === 'undefined') return null;
  let dbp = null;
  const open = () => dbp || (dbp = new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => res(r.result);
    r.onerror = () => { dbp = null; rej(r.error); };
  }));
  return {
    get: async (k) => { const db = await open(); return new Promise((res, rej) => { const t = db.transaction(STORE, 'readonly').objectStore(STORE).get(k); t.onsuccess = () => res(t.result); t.onerror = () => rej(t.error); }); },
    set: async (k, v) => { const db = await open(); return new Promise((res, rej) => { const tx = db.transaction(STORE, 'readwrite'); tx.objectStore(STORE).put(v, k); tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error); }); },
  };
}
function browserLocks() { try { return (typeof navigator !== 'undefined' && navigator.locks) || null; } catch (e) { return null; } }

let io = null;
const backends = () => io || (io = { local: browserLocal(), idb: browserIdb(), locks: browserLocks() });
export function setBackends(b) { io = b; resetState(); }

// ---------- state ----------
export const save = { data: defaultSave(), rev: 0, readOnly: false, notices: [] };
let queued = null, inFlight = null, warnedFull = false;
function resetState() { save.data = defaultSave(); save.rev = 0; save.readOnly = false; save.notices = []; queued = null; inFlight = null; warnedFull = false; }
const notice = (id, text) => { if (!save.notices.some((n) => n.id === id)) save.notices.push({ id, text }); };
export const NOTICE = {
  corrupt: 'A damaged save copy was skipped; your latest good progress was loaded.',
  full: 'Device storage is full. Progress is still saved in the game database.',
  newer: 'This save comes from a newer version of the game. It is loaded read-only so nothing is lost.',
  migrateFailed: 'Your save could not be updated. Your old save is kept safe and was loaded as it was.',
  twoTabs: 'The game is open in another tab. Progress here is not saved.',
};

function parse(raw) {
  if (raw == null) return null;
  if (typeof raw === 'string') { try { return JSON.parse(raw); } catch (e) { return { corrupt: true }; } }
  return raw;
}

// One writer: a Web Lock held for the life of the page. A second tab becomes read-only.
async function takeWriterLock(locks) {
  if (!locks || !locks.request) return true;
  return new Promise((resolve) => {
    locks.request('lanternfall-save-writer', { ifAvailable: true }, (lock) => {
      resolve(!!lock);
      return lock ? new Promise(() => {}) : undefined; // keep it until the page goes away
    }).catch(() => resolve(true));
  });
}

export async function loadSave() {
  const { local, idb, locks } = backends();
  resetState();
  const recs = []; let bad = 0;
  const consider = (raw) => { const r = parse(raw); if (r == null) return; if (valid(r)) recs.push(r); else bad++; };
  try { if (local) consider(local.get(KEY)); } catch (e) {}
  try { if (idb) consider(await idb.get(KEY)); } catch (e) {}
  const best = newest(recs);
  if (best) {
    save.rev = best.rev;
    if ((best.schema || 0) > SCHEMA || (best.data.v || 0) > SCHEMA) { save.readOnly = true; notice('newer', NOTICE.newer); save.data = merge(defaultSave(), clone(best.data)); }
    else save.data = merge(defaultSave(), migrate(best.data));
  } else {
    // no v2 save yet: look for a v1 save to migrate
    // v1 had no revision: localStorage was written first on every save, so it wins unless IndexedDB
    // has seen more runs (localStorage full or cleared).
    const read = async (store, key) => { try { const r = store && parse(await store.get(key)); return r && !r.corrupt && typeof r === 'object' ? r : null; } catch (e) { return null; } };
    const runs = (d) => (d && d.stats && d.stats.runs) || 0;
    const l1 = await read(local, V1_KEY), i1 = await read(idb, V1_KEY);
    let v1 = l1 && i1 ? (runs(i1) > runs(l1) ? i1 : l1) : l1 || i1;
    if (!v1) v1 = (await read(idb, V1_BACKUP_KEY)) || (await read(local, V1_BACKUP_KEY));
    if (v1 && !v1.corrupt && typeof v1 === 'object') {
      try { if (local && local.get(V1_BACKUP_KEY) == null) local.set(V1_BACKUP_KEY, JSON.stringify(v1)); } catch (e) {}
      try { if (idb && (await idb.get(V1_BACKUP_KEY)) == null) await idb.set(V1_BACKUP_KEY, clone(v1)); } catch (e) {}
      try { save.data = merge(defaultSave(), migrate(v1)); }
      catch (e) { notice('migrateFailed', NOTICE.migrateFailed); save.data = merge(defaultSave(), clone(v1)); save.data.v = SCHEMA; }
    }
  }
  if (bad) notice('corrupt', NOTICE.corrupt);
  if (!save.readOnly && !(await takeWriterLock(locks))) { save.readOnly = true; notice('twoTabs', NOTICE.twoTabs); }
  if (!save.readOnly && !best && !bad) persist(); // first v2 record (fresh install or migrated)
  return save.data;
}

function pump() {
  const { idb } = backends();
  if (inFlight || !queued || !idb) { if (!idb) queued = null; return inFlight || Promise.resolve(); }
  const rec = queued; queued = null;
  inFlight = Promise.resolve().then(() => idb.set(KEY, rec)).catch(() => {}).then(() => { inFlight = null; return pump(); });
  return inFlight;
}

export function persist() {
  if (save.readOnly) return;
  save.rev++;
  const rec = envelope(save.rev, clone(save.data));
  const { local } = backends();
  try { if (local) local.set(KEY, JSON.stringify(rec)); }
  catch (e) { if (!warnedFull) { warnedFull = true; notice('full', NOTICE.full); } }
  queued = rec; // replaces any older snapshot still waiting
  pump();
}

// Resolves once every queued save has reached IndexedDB. Called at checkpoints and on pagehide.
export function flush() { return pump(); }

export function takeNotices() { const n = save.notices; save.notices = []; return n; }

export function resetSave() {
  const settings = save.data.settings;
  save.data = defaultSave();
  save.data.settings = settings;
  persist();
}

if (typeof addEventListener === 'function' && typeof document !== 'undefined') {
  addEventListener('pagehide', () => { flush(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
}
