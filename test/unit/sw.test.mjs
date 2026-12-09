// Service worker install: built by tools/build.mjs into dist/sw.js (run npm run build first).
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import vm from 'node:vm';

const root = new URL('../../', import.meta.url).pathname;
let code;
before(() => {
  if (!existsSync(root + 'dist/sw.js')) execFileSync('node', ['tools/build.mjs'], { cwd: root });
  code = readFileSync(root + 'dist/sw.js', 'utf8');
});

function worker(missing = new Set()) {
  const handlers = {}, stores = new Map(); let skipped = 0;
  const cache = (name) => {
    if (!stores.has(name)) stores.set(name, new Map());
    const m = stores.get(name);
    const get = async (u) => { if (missing.has(u)) throw new TypeError('404 ' + u); return 'body:' + u; };
    return {
      add: async (u) => { m.set(u, await get(u)); },
      addAll: async (us) => { const got = await Promise.all(us.map(get)); us.forEach((u, i) => m.set(u, got[i])); },
      put: async (u, v) => { m.set(u, v); },
    };
  };
  const self = { addEventListener: (t, f) => { handlers[t] = f; }, skipWaiting: () => { skipped++; }, clients: { claim: async () => {} }, location: { origin: 'https://x' } };
  const caches = { open: async (n) => cache(n), keys: async () => [...stores.keys()], delete: async (n) => stores.delete(n) };
  vm.runInNewContext(code, { self, caches, location: self.location, URL, Promise, console });
  const fire = async (type, data) => { let p = null; handlers[type]({ data, waitUntil: (x) => { p = x; } }); return p; };
  return { fire, stores, skipped: () => skipped, handlers };
}

test('install succeeds when an optional file fails to download', async () => {
  const w = worker(new Set(['assets/story/m_fest.jpg']));
  await w.fire('install');
  const [c] = [...w.stores.values()];
  assert.ok(c.has('game.js') && c.has('./'));
  assert.ok(c.has('assets/models/suzu.glb'));
  assert.ok(!c.has('assets/story/m_fest.jpg'));
});
test('install fails (old version keeps working) when a core file is missing', async () => {
  const w = worker(new Set(['game.js']));
  await assert.rejects(w.fire('install'));
});
test('a new version never takes over mid-session on its own', async () => {
  const w = worker();
  await w.fire('install');
  assert.equal(w.skipped(), 0);
  await w.fire('message', 'skipWaiting');
  assert.equal(w.skipped(), 1);
});
test('cache name follows the content and old caches are removed on activate', async () => {
  const name = code.match(/const CACHE = "([^"]+)"/)[1];
  assert.match(name, /^lanternfall-v\d+\.\d+\.\d+-[0-9a-f]{12}$/);
  const w = worker();
  await (await w.stores, w.fire('install'));
  w.stores.set('lanternfall-v3.12.0-p1', new Map());
  await w.fire('activate');
  assert.deepEqual([...w.stores.keys()], [name]);
});
test('precache lists every built file', () => {
  const list = JSON.parse(code.match(/const REST = (\[.*\]);/)[1]);
  const core = JSON.parse(code.match(/const CORE = (\[.*\]);/)[1]);
  const assets = JSON.parse(readFileSync(root + 'dist/assets/list.json', 'utf8'));
  for (const a of assets) assert.ok(list.includes('assets/' + a), a);
  for (const f of ['./', 'game.js', 'asmr.js', 'style.css']) assert.ok(core.includes(f), f);
});
