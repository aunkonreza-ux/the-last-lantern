// Explore mode: collision, movement and the Festival Streets layout (pure modules, no browser).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pushOut, moveCircle, insideAny, clearCamera } from '../../source/client-src/explore/collide.js';
import { makeBody, stepBody, stickToWorld, MOVE } from '../../source/client-src/explore/controller.js';
import { FESTIVAL, LINES } from '../../source/client-src/explore/festival.js';

const wall = { minX: -1, maxX: 1, minZ: -5, maxZ: -4 };

test('a circle is pushed out of a box, including from inside it', () => {
  assert.equal(pushOut(0, -2, 0.35, wall), null);
  const p = pushOut(0, -3.8, 0.35, wall); assert.ok(Math.abs(p.z - (-4 + 0.35)) < 1e-9);
  const q = pushOut(0.9, -4.1, 0.35, wall); assert.ok(q.x > 1.34 || q.z > -3.66);
});

test('moving into a wall stops at the wall and slides along it', () => {
  let r = moveCircle(0, 0, 0, -10, 0.35, [wall]);
  assert.ok(r.hit); assert.ok(Math.abs(r.z - (-3.65)) < 1e-6, String(r.z));
  r = moveCircle(0.5, -3.65, 3, -1, 0.35, [wall]); // diagonal into the wall slides sideways
  assert.ok(r.x > 3); assert.ok(!insideAny(r.x, r.z, [wall], 0.34));
});

test('a very fast move never tunnels through a thin wall', () => {
  const thin = { minX: -5, maxX: 5, minZ: -2.05, maxZ: -2 };
  const r = moveCircle(0, 0, 0, -40, 0.35, [thin]);
  assert.ok(r.z > -2, String(r.z));
});

test('bounds keep the player inside the district', () => {
  const r = moveCircle(0, 0, 100, 100, 0.35, [], FESTIVAL.bounds);
  assert.equal(r.x, FESTIVAL.bounds.maxX - 0.35); assert.equal(r.z, FESTIVAL.bounds.maxZ - 0.35);
});

test('stick up moves away from the camera whatever the camera yaw', () => {
  for (const yaw of [0, 0.7, Math.PI / 2, Math.PI, -2]) {
    const d = stickToWorld(0, -1, yaw);
    assert.ok(Math.abs(d.x - -Math.sin(yaw)) < 1e-9 && Math.abs(d.z - -Math.cos(yaw)) < 1e-9);
    const r = stickToWorld(1, 0, yaw); // right is perpendicular
    assert.ok(Math.abs(r.x * d.x + r.z * d.z) < 1e-9);
  }
  assert.equal(stickToWorld(0.05, 0.05, 0).m, 0, 'dead zone');
});

test('light push walks, full push runs, release stops; facing follows movement', () => {
  const b = makeBody();
  for (let i = 0; i < 60; i++) stepBody(b, stickToWorld(0, -0.4, 0), 1 / 60, [], null);
  assert.ok(b.speed > 1 && b.speed <= MOVE.walk + 1e-9, 'walk ' + b.speed);
  for (let i = 0; i < 60; i++) stepBody(b, stickToWorld(0, -1, 0), 1 / 60, [], null);
  assert.ok(Math.abs(b.speed - MOVE.run) < 1e-6, 'run ' + b.speed);
  assert.ok(Math.abs(b.facing) < 0.05, 'faces north ' + b.facing);
  for (let i = 0; i < 30; i++) stepBody(b, stickToWorld(0, 0, 0), 1 / 60, [], null);
  assert.equal(b.speed, 0);
  for (let i = 0; i < 120; i++) stepBody(b, stickToWorld(1, 0, 0), 1 / 60, [], null);
  assert.ok(Math.abs(b.facing - -Math.PI / 2) < 0.05, 'faces east ' + b.facing);
});

test('running into a wall does not build up speed against it', () => {
  const b = makeBody(0, -3);
  for (let i = 0; i < 60; i++) stepBody(b, stickToWorld(0, -1, 0), 1 / 60, [wall], null);
  assert.ok(b.speed < 0.01, String(b.speed));
});

test('Festival Streets layout: spawn, NPCs, lanterns and spots are reachable and not inside solids', () => {
  const solids = FESTIVAL.solids;
  const pts = [FESTIVAL.spawn, ...FESTIVAL.npcs, ...FESTIVAL.lanterns, ...FESTIVAL.spots];
  for (const p of pts) assert.ok(!insideAny(p.x, p.z, solids, 0.3), JSON.stringify(p));
  // walk from the spawn to every point with a simple greedy path through open cells (flood fill)
  const B = FESTIVAL.bounds, step = 0.5, key = (x, z) => x + ',' + z;
  const open = (x, z) => x > B.minX + 0.4 && x < B.maxX - 0.4 && z > B.minZ + 0.4 && z < B.maxZ - 0.4 && !insideAny(x, z, solids, 0.36);
  const seen = new Set(); const q = [[FESTIVAL.spawn.x, FESTIVAL.spawn.z]]; seen.add(key(...q[0]));
  while (q.length) { const [x, z] = q.pop(); for (const [dx, dz] of [[step, 0], [-step, 0], [0, step], [0, -step]]) { const nx = x + dx, nz = z + dz, k = key(nx, nz); if (!seen.has(k) && open(nx, nz)) { seen.add(k); q.push([nx, nz]); } } }
  const near = (p, r) => { for (const k of seen) { const [x, z] = k.split(',').map(Number); if (Math.hypot(x - p.x, z - p.z) < r) return true; } return false; };
  for (const n of FESTIVAL.npcs) assert.ok(near(n, 1.8), 'reach npc ' + n.id);
  for (const l of FESTIVAL.lanterns) assert.ok(near(l, 1.7), 'reach lantern ' + l.id);
  for (const s of FESTIVAL.spots) assert.ok(near(s, s.r - 0.1), 'reach spot ' + s.id);
  // the shrine memory sits behind the gate
  assert.ok(insideAny((FESTIVAL.gate.minX + FESTIVAL.gate.maxX) / 2, (FESTIVAL.gate.minZ + FESTIVAL.gate.maxZ) / 2, solids) === false);
});

test('every NPC and spot has lines', () => {
  for (const n of FESTIVAL.npcs) assert.ok(LINES[n.id] && LINES[n.id].length, n.id);
  for (const s of FESTIVAL.spots) if (!['memory', 'chase'].includes(s.id)) assert.ok(LINES[s.id], s.id);
  assert.deepEqual([...FESTIVAL.order].sort(), FESTIVAL.lanterns.map((l) => l.id).sort());
});

test('camera pulls in instead of going through a wall', () => {
  const k = clearCamera(0, 0, 0, 6, [{ minX: -3, maxX: 3, minZ: 3, maxZ: 5 }], null);
  assert.ok(k < 0.5 && k > 0, String(k));
  assert.equal(clearCamera(0, 0, 0, 6, [], null), 1);
});
