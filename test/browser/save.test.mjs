// Save v2 in a real browser: v1 migration, a tab killed mid-write, two tabs.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { setup, open, newContext } from './helpers.mjs';

let env;
before(async () => { env = await setup(); });
after(async () => { await env.close(); });

const readStores = (page) => page.evaluate(async () => {
  const db = await new Promise((res, rej) => { const r = indexedDB.open('lanternfall', 1); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const get = (k) => new Promise((res) => { const t = db.transaction('kv', 'readonly').objectStore('kv').get(k); t.onsuccess = () => res(t.result); });
  const ls = JSON.parse(localStorage.getItem('lanternfall-save-v2') || 'null');
  const out = { ls: ls && ls.rev, idb: ((await get('lanternfall-save-v2')) || {}).rev, v1backup: !!(await get('lanternfall-save-v1-backup')), lsBackup: !!localStorage.getItem('lanternfall-save-v1-backup') };
  db.close(); return out;
});

test('a 3.12.0 (v1) save is migrated, backed up and kept', async () => {
  const ctx = await newContext(env.browser);
  const v1 = { v: 1, unlocked: { stage: 4, survival: true, kenta: true, burst: true, dawn: true }, tutorialDone: true, stats: { runs: 30, lumen: 0, bestDistance: 2000 }, fragments: { market: [0, 1, 2] }, embers: 77 };
  const { page, errors } = await open(ctx, env.base, { init: `if (!sessionStorage.seeded) { sessionStorage.seeded = 1; localStorage.setItem('lanternfall-save-v1', ${JSON.stringify(JSON.stringify(v1))}); }` });
  const d = await page.evaluate(() => ({ v: __save.data.v, stage: __save.data.unlocked.stage, embers: __save.data.embers, pts: __save.data.skills.points, mem: __save.data.memories, rev: __save.rev }));
  assert.deepEqual(d, { v: 2, stage: 4, embers: 77, pts: 3, mem: { market: [0, 1, 2] }, rev: 1 });
  await page.waitForTimeout(200);
  const s = await readStores(page);
  assert.equal(s.ls, 1); assert.equal(s.idb, 1); assert.ok(s.v1backup && s.lsBackup);
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('lanternfall-save-v1')).embers), 77, 'v1 record untouched');
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('tab killed right after saving: the next launch loads the newest save', async () => {
  const ctx = await newContext(env.browser);
  let { page } = await open(ctx, env.base);
  await page.evaluate(() => { for (let i = 1; i <= 25; i++) { __save.data.stats.lumen = i; __persist(); } });
  await page.close({ runBeforeUnload: false }); // no pagehide flush to rely on
  ({ page } = await open(ctx, env.base));
  const d = await page.evaluate(() => ({ lumen: __save.data.stats.lumen, rev: __save.rev, ro: __save.readOnly }));
  assert.equal(d.lumen, 25); assert.equal(d.ro, false);
  await ctx.close();
});

test('two tabs: the second is read-only and says so', async () => {
  const ctx = await newContext(env.browser);
  const a = await open(ctx, env.base);
  const b = await open(ctx, env.base);
  assert.equal(await a.page.evaluate(() => __save.readOnly), false);
  assert.equal(await b.page.evaluate(() => __save.readOnly), true);
  await ctx.close();
});
