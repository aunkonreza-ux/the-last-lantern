import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeAutoQuality, autoQualityWindow, AQ } from '../../source/client-src/autoquality.js';

// feeds one 2-second window per call
function play(s, frames, t0 = 0) { const out = []; let t = t0; for (const ms of frames) { t += 2; const r = autoQualityWindow(s, ms, t); if (r) out.push([t, r]); } return { out, t }; }

test('steps down after two slow windows (unchanged behaviour)', () => {
  const s = makeAutoQuality('high');
  assert.deepEqual(play(s, [25, 25]).out, [[4, 'medium']]);
});
test('a transient stutter no longer costs the whole session: quality steps back up', () => {
  const s = makeAutoQuality('high');
  const a = play(s, [25, 25]); // stutter -> medium at t=4
  const b = play(s, Array(30).fill(12), a.t); // smooth for a minute
  assert.equal(s.tier, 'high');
  const [[t]] = b.out; assert.ok(t - 4 >= AQ.coolSec, 'waits for the cool-down');
});
test('does not step up on frames that are merely OK', () => {
  const s = makeAutoQuality('medium');
  play(s, Array(40).fill(16.5));
  assert.equal(s.tier, 'medium');
});
test('a slow window resets the fast streak', () => {
  const s = makeAutoQuality('medium');
  play(s, [...Array(7).fill(12), 21, ...Array(7).fill(12)]);
  assert.equal(s.tier, 'medium');
});
test('stops retrying a tier that keeps failing (no oscillation)', () => {
  // a phone that is too slow for high (25 ms) but smooth on medium (12 ms)
  const s = makeAutoQuality('high'); let changes = 0;
  for (let t = 2; t < 1200; t += 2) if (autoQualityWindow(s, s.tier === 'high' ? 25 : 12, t)) changes++;
  assert.equal(s.tier, 'medium');
  assert.ok(changes <= 2 * AQ.maxUps + 1, 'changes: ' + changes);
});
test('never goes above high or below low', () => {
  const s = makeAutoQuality('high'); play(s, Array(50).fill(10)); assert.equal(s.tier, 'high');
  const l = makeAutoQuality('low'); play(l, Array(50).fill(40)); assert.equal(l.tier, 'low');
});
