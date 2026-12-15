// Explore-mode stealth: sight, cover, hearing, light, forgetting, catching, difficulty.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { segmentHitsBox, lineOfSight, makeHollow, senses, stepHollow, stealthDiff, HOLLOW, inLight } from '../../source/client-src/explore/stealth.js';

const N = stealthDiff('normal');
const box = (minX, maxX, minZ, maxZ) => ({ minX, maxX, minZ, maxZ });
const bounds = box(-30, 30, -30, 30);
// a Hollow at the origin facing -z (facing 0), standing still on a one-point path
const hollow = (x = 0, z = 0, facing = 0) => { const h = makeHollow({ id: 't', path: [[x, z]] }); h.facing = facing; return h; };
const still = (x, z, o = {}) => ({ x, z, speed: 0, running: false, lit: false, ...o });
const run = (h, p, sec, boxes = [], D = N) => { let r = null; for (let i = 0; i < sec * 60 && !r; i++) r = stepHollow(h, p, boxes, bounds, D, 1 / 60); return r; };

test('segment against a box', () => {
  const b = box(-1, 1, -1, 1);
  assert.equal(segmentHitsBox(-3, 0, 3, 0, b), true);
  assert.equal(segmentHitsBox(-3, 2, 3, 2, b), false);
  assert.equal(segmentHitsBox(-3, -3, 3, 3, b), true);
  assert.equal(segmentHitsBox(2, 2, 3, 3, b), false);
  assert.equal(lineOfSight(-3, 0, 3, 0, [b]), false);
});

test('sees in front, not behind, not through cover', () => {
  const h = hollow();
  assert.ok(senses(h, still(0, -5), [], N).see > 0, 'in front');
  assert.equal(senses(h, still(0, 5), [], N).see, 0, 'behind');
  assert.equal(senses(h, still(6, -1), [], N).see, 0, 'outside the cone');
  assert.equal(senses(h, still(0, -5), [box(-1, 1, -3, -2)], N).see, 0, 'crate in between');
  assert.equal(senses(h, still(0, -12), [], N).see, 0, 'out of range');
  assert.ok(senses(h, still(0.5, 1), [], N).see > 0, 'too close to miss, even behind');
});

test('lantern light makes you visible from further away', () => {
  const h = hollow(); const far = HOLLOW.range * 1.2;
  assert.equal(senses(h, still(0, -far), [], N).see, 0);
  assert.ok(senses(h, still(0, -far, { lit: true }), [], N).see > 0);
  assert.equal(inLight(1, 1, [{ x: 0, z: 0 }]), true);
  assert.equal(inLight(9, 9, [{ x: 0, z: 0 }]), false);
});

test('running is heard behind it, walking close behind is not', () => {
  const h = hollow();
  assert.ok(senses(h, still(0, 4, { speed: 5.6, running: true }), [], N).hear > 0, 'running is heard');
  assert.equal(senses(h, still(0, 4, { speed: 2 }), [], N).hear, 0, 'walking at 4 m is not');
});

test('awareness builds to an alert and a chase, then a catch', () => {
  const h = hollow();
  const p = still(0, -4);
  const r = run(h, p, 6);
  assert.equal(r, 'caught');
  assert.equal(h.st, 'alert');
});

test('a short glimpse only makes it suspicious, and it forgets', () => {
  const h = hollow();
  run(h, still(0, -6), 1);
  assert.equal(h.st, 'suspicious', 'glimpse at 6 m: ' + h.aw.toFixed(2));
  run(h, still(40, 40), 6); // gone
  assert.equal(h.st, 'patrol');
  assert.equal(h.aw, 0);
});

test('breaking line of sight turns a chase into a search, then back to patrol', () => {
  const h = hollow(0, 0); const p = still(0, -6);
  for (let i = 0; i < 600 && h.st !== 'alert'; i++) stepHollow(h, p, [], bounds, N, 1 / 60);
  assert.equal(h.st, 'alert');
  const wall = box(-3, 3, -9, -8.5);
  const hide = still(0, -10);
  run(h, hide, 0.1, [wall]);
  assert.equal(h.st, 'search');
  run(h, still(-25, -25), 12, [wall]);
  assert.equal(h.st, 'patrol');
});

test('the player can outrun a chasing Hollow', () => {
  assert.ok(HOLLOW.chase * stealthDiff('nightmare').chase < 5.6, 'slower than a running player');
});

test('it walks its patrol loop', () => {
  const h = makeHollow({ id: 'p', path: [[0, 0], [6, 0]], wait: 0.2 });
  const far = still(50, 50);
  run(h, far, 6);
  assert.ok(h.x > 4 || h.wp === 0, 'reached the far point: ' + h.x.toFixed(2));
  run(h, far, 3);
  assert.ok(h.x < 1.5, 'came back: ' + h.x.toFixed(2));
});

test('Story notices more slowly than Nightmare and never resets', () => {
  const time = (D) => { const h = hollow(); let t = 0; while (h.st !== 'alert' && t < 20) { stepHollow(h, still(0, -6), [], bounds, D, 1 / 60); t += 1 / 60; } return t; };
  const ts = time(stealthDiff('story')), tn = time(stealthDiff('nightmare'));
  assert.ok(ts > tn * 1.8, `story ${ts.toFixed(2)} s vs nightmare ${tn.toFixed(2)} s`);
  assert.equal(stealthDiff('story').caught, 'nudge');
  for (const d of ['easy', 'normal', 'hard', 'nightmare']) assert.equal(stealthDiff(d).caught, 'checkpoint');
});
