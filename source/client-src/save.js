// Progress + settings: IndexedDB primary, localStorage backup.
const KEY = 'lanternfall-save-v1';
const DB = 'lanternfall', STORE = 'kv';

export function defaultSave() {
  return {
    v: 1,
    unlocked: { stage: 1, survival: false, kenta: false, burst: false, dawn: false },
    best: { market: 0, canal: 0, spire: 0, survival: 0 },
    bestRank: {},
    achievements: {},
    hero: 'suzu',
    tutorialDone: false,
    stats: { runs: 0, lumen: 0, bestDistance: 0 },
    settings: { master: 1, music: 0.7, sfx: 0.9, monsters: 0.9, mute: false, noFlash: false, reduceMotion: false, tipSize: 1, hiContrast: false, steer: 1, swipe: 1, assistTurns: false, haptics: false, steerMode: 'touch', gyroSens: 'medium', gyroDead: 2, gyroAutoCal: true, showMeter: false, quality: 'auto', reduceFx: false, leftHanded: false, slide: true, roll: true, autoVault: true, holdJump: true, strikeBtn: true },
    inv: {}, hotbar: [null, null, null, null], grants: {}, fragments: {}, story: {},
  };
}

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

function openDB() {
  return new Promise((res, rej) => {
    if (!('indexedDB' in self)) return rej(new Error('no idb'));
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}

async function idbGet() {
  const db = await openDB();
  return new Promise((res, rej) => {
    const t = db.transaction(STORE, 'readonly').objectStore(STORE).get(KEY);
    t.onsuccess = () => res(t.result);
    t.onerror = () => rej(t.error);
  });
}
async function idbSet(v) {
  const db = await openDB();
  return new Promise((res, rej) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(v, KEY);
    tx.oncomplete = () => res();
    tx.onerror = () => rej(tx.error);
  });
}

export const save = { data: defaultSave() };

export async function loadSave() {
  let raw = null;
  try { raw = await idbGet(); } catch (e) { /* fall back */ }
  if (!raw) { try { raw = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) {} }
  save.data = merge(defaultSave(), raw);
  return save.data;
}

let pending = null;
export function persist() {
  const snap = JSON.parse(JSON.stringify(save.data));
  try { localStorage.setItem(KEY, JSON.stringify(snap)); } catch (e) {}
  clearTimeout(pending);
  pending = setTimeout(() => { idbSet(snap).catch(() => {}); }, 50);
}

export function resetSave() {
  const settings = save.data.settings;
  save.data = defaultSave();
  save.data.settings = settings;
  persist();
}
