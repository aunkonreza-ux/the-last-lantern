// Save v2: the 11 cases from the Phase 0 package (Revision 0.1, section 10.6), plus a few more.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../../source/client-src/save.js';
import { makeDisk, page } from './fakes.mjs';

const { save } = S;
const boot = async (disk, opts) => { S.setBackends(page(disk, opts)); await S.loadSave(); return save; };
const tick = () => new Promise((r) => setTimeout(r, 0));

// A v1 save as 3.12.0 wrote it.
function v1(over = {}) {
  const d = S.defaultSave();
  for (const k of ['flags', 'missions', 'memories', 'relationships', 'choices', 'skills', 'loadout', 'districts']) delete d[k];
  d.v = 1;
  return Object.assign(d, over);
}
const midGame = () => v1({ unlocked: { stage: 3, survival: true, kenta: true, burst: true, dawn: true }, stats: { runs: 14, lumen: 0, bestDistance: 1200 },
  fragments: { market: [0, 2] }, embers: 140, upg: { focus: 2 }, tokens: 3, cos: { owned: ['l_default', 'o_default', 't_none', 'l_jade'], lantern: 'l_jade', outfit: 'o_default', trail: 't_none' },
  raid: { keys: 1, wins: 0, best: 300 }, race: { best: 900, wins: 1, bestRank: 2 }, best: { market: 9000, canal: 4000, spire: 0, survival: 0 } });
const complete = () => v1({ unlocked: { stage: 6, survival: true, kenta: true, burst: true, dawn: true }, stats: { runs: 80, lumen: 0, bestDistance: 3000 },
  fragments: { market: [0, 1, 2], canal: [2, 1, 0], spire: [0, 1, 2], theatre: [0, 1, 2], windows: [0, 1, 2, 2] } });

test('1. fresh install: defaults at schema v2, first record written', async () => {
  const disk = makeDisk();
  const s = await boot(disk);
  assert.equal(s.data.v, 2);
  assert.deepEqual(s.data.skills, { points: 0, spent: {} });
  assert.equal(s.rev, 1);
  const rec = JSON.parse(disk.local.get(S.KEY));
  assert.ok(S.valid(rec)); assert.equal(rec.schema, 2);
  assert.equal(disk.local.has(S.V1_BACKUP_KEY), false);
});

test('2. mid-game v1 (stage 3, Kenta unlocked): all progress kept, correct starter points, v1 backed up', async () => {
  const disk = makeDisk(); const old = midGame();
  disk.local.set(S.V1_KEY, JSON.stringify(old)); disk.idb.set(S.V1_KEY, structuredClone(old));
  const s = await boot(disk); await S.flush();
  const d = s.data;
  for (const k of Object.keys(old)) if (k !== 'v') assert.deepEqual(d[k], old[k], 'kept ' + k);
  assert.equal(d.v, 2);
  assert.equal(d.skills.points, 2); // two chapters cleared
  assert.deepEqual(d.memories, { market: [0, 2] });
  assert.deepEqual(JSON.parse(disk.local.get(S.V1_BACKUP_KEY)), old);
  assert.deepEqual(disk.idb.get(S.V1_BACKUP_KEY), old);
  assert.deepEqual(JSON.parse(disk.local.get(S.V1_KEY)), old, 'v1 record untouched');
  // and the migrated save is what loads next time
  const again = await boot(disk); assert.equal(again.data.skills.points, 2); assert.equal(again.rev, 1);
});

test('3. complete v1 (all stages and fragments): memories populated, no duplicates', async () => {
  const disk = makeDisk(); disk.local.set(S.V1_KEY, JSON.stringify(complete()));
  const s = await boot(disk);
  assert.deepEqual(s.data.memories, { market: [0, 1, 2], canal: [0, 1, 2], spire: [0, 1, 2], theatre: [0, 1, 2], windows: [0, 1, 2] });
  assert.equal(s.data.skills.points, 5);
});

test('4. page killed mid IndexedDB write: next launch loads the highest valid rev', async () => {
  const disk = makeDisk();
  await boot(disk); save.data.stats.runs = 1; S.persist(); await S.flush(); // rev 2 everywhere
  // second page: IndexedDB writes never finish (tab killed while writing)
  disk.locks.clear(); S.setBackends(page(disk, { idbHang: true })); await S.loadSave();
  assert.equal(save.rev, 2);
  save.data.stats.runs = 2; S.persist(); save.data.stats.runs = 3; S.persist(); // rev 3, 4 only in localStorage
  assert.equal(disk.idb.get(S.KEY).rev, 2);
  disk.locks.clear(); // the killed tab's lock is gone
  const s = await boot(disk);
  assert.equal(s.rev, 4); assert.equal(s.data.stats.runs, 3);
});

test('5. older rev in IndexedDB, newer in localStorage: newer wins (and the reverse)', async () => {
  const disk = makeDisk();
  const a = S.defaultSave(); a.stats.runs = 5; const b = S.defaultSave(); b.stats.runs = 9;
  disk.idb.set(S.KEY, S.envelope(5, a)); disk.local.set(S.KEY, JSON.stringify(S.envelope(9, b)));
  assert.equal((await boot(disk)).data.stats.runs, 9);
  const disk2 = makeDisk();
  disk2.idb.set(S.KEY, S.envelope(9, b)); disk2.local.set(S.KEY, JSON.stringify(S.envelope(5, a)));
  assert.equal((await boot(disk2)).data.stats.runs, 9);
});

test('6. device clock moved backwards: rev decides, no rollback', async () => {
  const disk = makeDisk();
  const older = S.defaultSave(); older.stats.runs = 1; const newer = S.defaultSave(); newer.stats.runs = 2;
  disk.idb.set(S.KEY, S.envelope(10, older, Date.parse('2030-01-01')));
  disk.local.set(S.KEY, JSON.stringify(S.envelope(11, newer, Date.parse('2001-01-01'))));
  const s = await boot(disk); assert.equal(s.rev, 11); assert.equal(s.data.stats.runs, 2);
  S.persist(); assert.equal(JSON.parse(disk.local.get(S.KEY)).rev, 12);
});

test('7. corrupt or truncated record: checksum fails, previous valid save used, player told', async () => {
  const disk = makeDisk();
  const good = S.defaultSave(); good.stats.runs = 4;
  disk.idb.set(S.KEY, S.envelope(4, good));
  const newer = JSON.stringify(S.envelope(5, Object.assign(S.defaultSave(), { stats: { runs: 5, lumen: 0, bestDistance: 0 } })));
  disk.local.set(S.KEY, newer.slice(0, newer.length - 40)); // truncated
  let s = await boot(disk);
  assert.equal(s.data.stats.runs, 4); assert.equal(s.rev, 4);
  assert.ok(s.notices.some((n) => n.id === 'corrupt'));
  // tampered (valid JSON, wrong checksum)
  const t = S.envelope(6, S.defaultSave()); t.data.stats.runs = 999; disk.local.set(S.KEY, JSON.stringify(t)); disk.locks.clear();
  s = await boot(disk); assert.equal(s.data.stats.runs, 4); assert.ok(s.notices.some((n) => n.id === 'corrupt'));
});

test('8. localStorage full: IndexedDB copy used, warning shown', async () => {
  const disk = makeDisk();
  await boot(disk); disk.locks.clear();
  S.setBackends(page(disk, { localFull: true })); await S.loadSave();
  save.data.stats.runs = 7; S.persist(); await S.flush();
  assert.ok(save.notices.some((n) => n.id === 'full'));
  assert.equal(JSON.parse(disk.local.get(S.KEY)).rev, 1, 'localStorage still holds the old copy');
  disk.locks.clear();
  const s = await boot(disk); assert.equal(s.data.stats.runs, 7); assert.equal(s.rev, 2);
});

test('9. two tabs open: one writer, the other is read-only and told', async () => {
  const disk = makeDisk();
  const A = page(disk), B = page(disk);
  S.setBackends(A); await S.loadSave(); assert.equal(save.readOnly, false);
  save.data.stats.runs = 3; S.persist(); await S.flush();
  S.setBackends(B); await S.loadSave();
  assert.equal(save.readOnly, true); assert.ok(save.notices.some((n) => n.id === 'twoTabs'));
  const before = disk.local.get(S.KEY);
  save.data.stats.runs = 100; S.persist(); await S.flush();
  assert.equal(disk.local.get(S.KEY), before, 'read-only tab wrote nothing');
  assert.equal(disk.idb.get(S.KEY).data.stats.runs, 3);
});

test('10. save from a newer schema: loaded read-only with a warning, never downgraded', async () => {
  const disk = makeDisk();
  const future = Object.assign(S.defaultSave(), { v: 3, newThing: { a: 1 } });
  const rec = { ...S.envelope(20, future), schema: 3 };
  disk.local.set(S.KEY, JSON.stringify(rec));
  const s = await boot(disk);
  assert.equal(s.readOnly, true); assert.ok(s.notices.some((n) => n.id === 'newer'));
  assert.deepEqual(s.data.newThing, { a: 1 });
  S.persist(); await S.flush();
  assert.equal(disk.local.get(S.KEY), JSON.stringify(rec)); assert.equal(disk.idb.has(S.KEY), false);
});

test('11. migration run twice: identical result', () => {
  for (const old of [v1(), midGame(), complete()]) {
    const once = S.migrate(old), twice = S.migrate(once);
    assert.deepEqual(twice, once);
    assert.deepEqual(S.MIGRATIONS[1](once), once, 'the v1->v2 step itself is idempotent');
  }
});

test('write queue: one IndexedDB write in flight, newer snapshot replaces a queued one', async () => {
  const disk = makeDisk(); const P = page(disk);
  const writes = []; let active = 0, maxActive = 0;
  const realSet = P.idb.set;
  P.idb.set = async (k, v) => { active++; maxActive = Math.max(maxActive, active); writes.push(v.rev); await tick(); await realSet(k, v); active--; };
  S.setBackends(P); await S.loadSave(); await S.flush();
  for (let i = 0; i < 10; i++) S.persist();
  await S.flush();
  assert.equal(maxActive, 1);
  assert.ok(writes.length < 11, 'queued snapshots were coalesced: ' + writes.join(','));
  assert.equal(disk.idb.get(S.KEY).rev, 11);
  assert.deepEqual(writes, [...writes].sort((a, b) => a - b), 'revs reach IndexedDB in order');
});

test('migration failure keeps the original and tells the player', async () => {
  const disk = makeDisk(); const old = midGame();
  disk.local.set(S.V1_KEY, JSON.stringify(old));
  const step = S.MIGRATIONS[1]; S.MIGRATIONS[1] = () => { throw new Error('boom'); };
  try {
    const s = await boot(disk);
    assert.ok(s.notices.some((n) => n.id === 'migrateFailed'));
    assert.equal(s.data.unlocked.stage, 3); assert.equal(s.data.embers, 140);
    assert.deepEqual(JSON.parse(disk.local.get(S.V1_KEY)), old);
    assert.deepEqual(JSON.parse(disk.local.get(S.V1_BACKUP_KEY)), old);
  } finally { S.MIGRATIONS[1] = step; }
});

test('v1 killed mid-write: localStorage copy (written first) wins over the older IndexedDB copy', async () => {
  const disk = makeDisk();
  disk.idb.set(S.V1_KEY, v1({ stats: { runs: 4, lumen: 0, bestDistance: 0 } }));
  disk.local.set(S.V1_KEY, JSON.stringify(v1({ stats: { runs: 5, lumen: 0, bestDistance: 0 } })));
  assert.equal((await boot(disk)).data.stats.runs, 5);
});
