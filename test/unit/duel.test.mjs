import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDuel, stepDuel, hitKeeper, crack, press, planAttack, phaseOf, inZones, KEEPER, DUEL_DIFF } from '../../source/client-src/duel.js';

const DT = 1 / 60;
const fixed = () => 0.5;
// run the duel until an event of `type` shows up; inp(t) gives the player's state each frame
function until(d, type, inp, maxT = 10, clock = { t: 0 }) {
  for (let i = 0; i < maxT / DT; i++) {
    clock.t += DT;
    const ev = stepDuel(d, { x: 0, safe: false, ...inp(clock.t, d), time: clock.t }, DT, fixed);
    const e = ev.find((x) => x.type === type); if (e) return e;
  }
  return null;
}

test('a sweep is telegraphed on your lane, then hits if you stay in it', () => {
  const d = makeDuel('normal');
  const w = until(d, 'wind', () => ({ x: 1 }));
  assert.ok(w, 'telegraph shown');
  assert.ok(inZones(1, w.zones));
  assert.equal(d.state, 'wind');
  assert.ok(until(d, 'hit', () => ({ x: 1 })), 'standing still gets hit');
  assert.equal(d.stats.hit, 1);
});

test('stepping out of the glow early is a dodge; at the last moment it is a perfect dodge', () => {
  const clock = { t: 0 };
  const d = makeDuel('normal');
  until(d, 'wind', () => ({ x: 0 }), 10, clock);
  const at = d.atk.at;
  // leave right after the telegraph: plain dodge
  assert.ok(until(d, 'dodge', () => ({ x: 3 }), 3, clock));
  assert.equal(d.stats.perfect, 0);
  // next sweep: wait inside, leave 0.15 s before impact
  const c2 = { t: clock.t }; const d2 = makeDuel('normal');
  until(d2, 'wind', () => ({ x: 0 }), 10, c2);
  const at2 = d2.atk.at;
  const e = until(d2, 'perfect', (t) => ({ x: t < at2 - 0.15 ? 0 : 3 }), 3, c2);
  assert.ok(e, 'perfect dodge'); assert.ok(at > 0);
  assert.equal(d2.meter > 15, true, 'perfect dodge fills the stagger meter');
});

test('STRIKE pressed just before impact parries; too early does not', () => {
  const c = { t: 0 }; const d = makeDuel('normal');
  until(d, 'wind', () => ({ x: 0 }), 10, c);
  const at = d.atk.at; let pressed = false;
  const e = until(d, 'parry', (t) => { if (!pressed && t >= at - 0.1) { pressed = true; press(d, t); } return { x: 0 }; }, 3, c);
  assert.ok(e, 'parried'); assert.equal(d.stats.hit, 0);
  assert.ok(d.meter >= 30);

  const c2 = { t: 0 }; const d2 = makeDuel('normal');
  until(d2, 'wind', () => ({ x: 0 }), 10, c2);
  press(d2, d2.atk.at - 0.6);
  assert.ok(until(d2, 'hit', () => ({ x: 0 }), 3, c2), 'a press 0.6 s early is not a parry');
});

test('i-frames (roll, dash, Dawnbreak) avoid a hit without a perfect', () => {
  const c = { t: 0 }; const d = makeDuel('normal');
  until(d, 'wind', () => ({ x: 0 }), 10, c);
  assert.ok(until(d, 'dodge', () => ({ x: 0, safe: true }), 3, c));
  assert.equal(d.stats.hit, 0);
});

test('strikes only fill the meter right after a sweep lands (any time on Story)', () => {
  const d = makeDuel('normal');
  assert.deepEqual(hitKeeper(d, false).map((e) => e.type), ['clang']);
  assert.equal(d.meter, 0);
  const c = { t: 0 };
  until(d, 'wind', () => ({ x: 0 }), 10, c);
  until(d, 'dodge', () => ({ x: 3 }), 3, c);
  hitKeeper(d, false);
  assert.equal(d.meter, KEEPER.gain.hit);
  const s = makeDuel('story');
  hitKeeper(s, false);
  assert.ok(s.meter > KEEPER.gain.hit, 'Story: strikes always count, and count more');
});

test('a full meter opens the face; a strike on it takes an hour and moves the phase on', () => {
  const d = makeDuel('normal');
  d.openT = 1; d.meter = 95;
  const ev = hitKeeper(d, true);
  assert.ok(ev.some((e) => e.type === 'break'));
  assert.equal(d.state, 'broken');
  assert.equal(phaseOf(d), 0);
  const ev2 = hitKeeper(d, false);
  assert.deepEqual(ev2.map((e) => e.type), ['crack']);
  assert.equal(d.hp, KEEPER.hp - 1);
  assert.equal(phaseOf(d), 1);
  assert.equal(d.state, 'reel');
  assert.equal(d.meter, 0);
});

test('the face closes again if you miss the window', () => {
  const d = makeDuel('normal'); d.openT = 1; d.meter = 99; hitKeeper(d, true);
  assert.ok(until(d, 'mend', () => ({ x: 0 }), DUEL_DIFF.normal.exposed + 0.5));
  assert.equal(d.state, 'idle'); assert.equal(d.hp, KEEPER.hp);
});

test('Dawnbreak cracks the face whether it is open or not, and the last hour ends the duel', () => {
  const d = makeDuel('story');
  assert.equal(crack(d)[0].type, 'crack');
  assert.equal(crack(d)[0].type, 'crack');
  assert.equal(crack(d)[0].type, 'defeat');
  assert.equal(d.state, 'done');
  assert.deepEqual(stepDuel(d, { x: 0, time: 1 }, DT), []);
});

test('phases change the pattern: double sweep follows you, the hour toll leaves one gap', () => {
  const d = makeDuel('normal');
  assert.equal(planAttack(d, 0, fixed).length, 1);
  d.hp = 2; const dbl = planAttack(d, 0, fixed);
  assert.equal(dbl.length, 2); assert.ok(dbl[1].follow);
  d.hp = 1; const toll = planAttack(d, 2, fixed);
  const gap = toll[0].gap;
  assert.ok(gap < 0, 'gap on the far side from the player');
  assert.ok(!inZones(gap, toll[0].zones), 'the gap is safe');
  assert.ok(inZones(2, toll[0].zones), 'where you stand is not');
  assert.ok(inZones(gap, toll[1].zones), 'then the gap is swept');
});

test('Story gives longer telegraphs and wider windows than Nightmare', () => {
  const s = DUEL_DIFF.story, n = DUEL_DIFF.nightmare;
  assert.ok(s.wind > n.wind && s.parry > n.parry && s.perfect > n.perfect && s.exposed > n.exposed);
});
