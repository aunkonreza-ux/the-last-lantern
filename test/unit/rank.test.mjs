import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { capRank, RANKS } from '../../source/client-src/config.js';

test('failed chapter runs are capped at C (was a no-op in 3.12.0)', () => {
  for (const r of ['S', 'A', 'B']) assert.equal(capRank(r, false, 'stage'), 'C');
  assert.equal(capRank('C', false, 'stage'), 'C');
  assert.equal(capRank('D', false, 'stage'), 'D');
});
test('cleared runs and endless modes keep their rank', () => {
  for (const [r] of RANKS) { assert.equal(capRank(r, true, 'stage'), r); assert.equal(capRank(r, false, 'survival'), r); }
});
test('Game.finish uses the cap', () => {
  const src = readFileSync(new URL('../../source/client-src/game.js', import.meta.url), 'utf8');
  assert.match(src, /rank = capRank\(rank, cleared, this\.mode\)/);
  assert.doesNotMatch(src, /'C' > rank \? rank : rank/);
});
