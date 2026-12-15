// Explore-mode stealth (Stage 1): Hollows that patrol, see, hear and forget, on the ground plane.
// Pure: no THREE, no DOM, so every rule is unit-tested. explore.js draws what this decides.
//
// A Hollow walks its patrol loop. When it notices the player its awareness (aw, 0..1) rises:
//   patrol -> suspicious (stops, turns, walks to where it last noticed you)
//          -> alert (chases) -> search (lost you: goes to the last place it saw you, looks around)
//          -> back to patrol.
// The player hides by breaking line of sight (buildings, stalls, crates), by walking instead of
// running (running is heard), and by keeping out of lantern light (seen from further away).
import { moveCircle } from './collide.js';

// Base senses and pace (metres, seconds). Difficulty scales these below.
export const HOLLOW = {
  range: 8, fov: 0.8, hearRun: 6, hearWalk: 1.6, near: 1.4,
  notice: 1.3, // seconds of clear view at mid range to go from 0 to fully alert
  forget: 2.2, // seconds for awareness to drain once nothing is sensed
  suspicious: 0.3, alert: 1,
  walk: 1.35, chase: 4.1, turn: 4, radius: 0.35, catchR: 0.8,
  look: 3.5, // how long a search lasts
  light: 1.45, lightR: 3.6, // range multiplier when the player stands in lantern light
};
// Matches the runner's AI_DIFF character: Story notices slowly and forgives; Nightmare does neither.
export const STEALTH_DIFF = {
  story: { sight: 0.7, gain: 0.5, decay: 2, chase: 0.8, caught: 'nudge' },
  easy: { sight: 0.85, gain: 0.8, decay: 1.3, chase: 0.9, caught: 'checkpoint' },
  normal: { sight: 1, gain: 1, decay: 1, chase: 1, caught: 'checkpoint' },
  hard: { sight: 1.12, gain: 1.2, decay: 0.85, chase: 1.05, caught: 'checkpoint' },
  nightmare: { sight: 1.22, gain: 1.4, decay: 0.75, chase: 1.1, caught: 'checkpoint' },
};
export const stealthDiff = (id) => STEALTH_DIFF[id] || STEALTH_DIFF.normal;

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
// facing convention matches the controller: facing 0 looks toward -z, so the forward vector is (-sin, -cos)
const headingTo = (fx, fz, tx, tz) => Math.atan2(-(tx - fx), -(tz - fz));

// Does the segment from (ax, az) to (bx, bz) pass through the box? (slab test, boxes are 2D)
export function segmentHitsBox(ax, az, bx, bz, b) {
  let t0 = 0, t1 = 1;
  const dx = bx - ax, dz = bz - az;
  for (const [p, d, lo, hi] of [[ax, dx, b.minX, b.maxX], [az, dz, b.minZ, b.maxZ]]) {
    if (Math.abs(d) < 1e-9) { if (p <= lo || p >= hi) return false; continue; }
    let u0 = (lo - p) / d, u1 = (hi - p) / d; if (u0 > u1) [u0, u1] = [u1, u0];
    t0 = Math.max(t0, u0); t1 = Math.min(t1, u1); if (t0 >= t1) return false;
  }
  return true;
}
export function lineOfSight(ax, az, bx, bz, boxes) {
  for (const b of boxes) if (segmentHitsBox(ax, az, bx, bz, b)) return false;
  return true;
}

export function makeHollow(def) {
  const p0 = def.path[0], p1 = def.path[1 % def.path.length];
  return { id: def.id, path: def.path, wp: 1 % def.path.length, x: p0[0], z: p0[1], facing: headingTo(p0[0], p0[1], p1[0], p1[1]), st: 'patrol', aw: 0, bx: p0[0], bz: p0[1], t: 0, speed: 0, seeing: 0, heard: false, wait: def.wait || 0.8, pause: 0 };
}

// What the Hollow senses this frame: 0 = nothing, otherwise how strongly (1 = point blank, in the open).
// player = { x, z, speed, running, lit }
export function senses(h, player, boxes, D) {
  const dx = player.x - h.x, dz = player.z - h.z, dist = Math.hypot(dx, dz);
  let see = 0;
  const range = HOLLOW.range * D.sight * (player.lit ? HOLLOW.light : 1);
  if (dist < range) {
    const off = Math.abs(wrap(headingTo(h.x, h.z, player.x, player.z) - h.facing));
    const inCone = off < HOLLOW.fov || dist < HOLLOW.near; // too close to miss, whatever the angle
    if (inCone && lineOfSight(h.x, h.z, player.x, player.z, boxes)) see = 1 - (dist / range) * 0.7;
  }
  let hear = 0;
  const hr = player.running ? HOLLOW.hearRun : player.speed > 0.2 ? HOLLOW.hearWalk : 0;
  if (hr && dist < hr * D.sight) hear = 0.45 * (1 - dist / (hr * D.sight)) + 0.15;
  return { see, hear, dist };
}

// One step of one Hollow. Returns 'caught' when it reaches an unhidden player while alert.
export function stepHollow(h, player, boxes, bounds, D, dt) {
  h.t += dt;
  const s = senses(h, player, boxes, D);
  h.seeing = s.see; h.heard = s.hear > 0;
  const sense = Math.max(s.see, s.hear);
  if (sense > 0) {
    h.aw = Math.min(1, h.aw + (sense * D.gain / HOLLOW.notice) * dt);
    if (s.see > 0 || h.st !== 'alert') { h.bx = player.x; h.bz = player.z; } // remembers where it noticed you
  } else h.aw = Math.max(0, h.aw - (D.decay / HOLLOW.forget) * dt * (h.st === 'alert' ? 0.6 : 1));

  // state changes
  const prev = h.st;
  if (h.aw >= HOLLOW.alert && s.see > 0) h.st = 'alert';
  else if (h.st === 'alert' && s.see === 0) { h.st = 'search'; h.t = 0; }
  else if (h.st === 'patrol' && h.aw >= HOLLOW.suspicious) h.st = 'suspicious';
  else if (h.st === 'suspicious' && h.aw < HOLLOW.suspicious * 0.5) h.st = 'patrol';
  else if (h.st === 'search' && h.aw <= 0 && h.t > HOLLOW.look) h.st = 'patrol';
  if (h.st !== prev) h.pause = h.st === 'suspicious' ? 0.5 : 0;

  // where to go and how fast
  let tx = h.x, tz = h.z, v = 0;
  if (h.st === 'alert') { tx = player.x; tz = player.z; v = HOLLOW.chase * D.chase; }
  else if (h.st === 'suspicious' || h.st === 'search') { tx = h.bx; tz = h.bz; v = HOLLOW.walk * (h.st === 'search' ? 1.25 : 0.8); }
  else {
    const w = h.path[h.wp]; tx = w[0]; tz = w[1]; v = HOLLOW.walk;
    if (Math.hypot(tx - h.x, tz - h.z) < 0.3) {
      if (h.pause <= 0) h.pause = h.wait;
      h.wp = (h.wp + 1) % h.path.length;
    }
  }
  if (h.pause > 0) { h.pause -= dt; v = 0; }
  const d = Math.hypot(tx - h.x, tz - h.z);
  if (h.st === 'search' && d < 0.4) { v = 0; h.facing += dt * 1.6; } // looks around where it lost you
  if (d > 0.05) {
    const want = headingTo(h.x, h.z, tx, tz);
    h.facing = wrap(h.facing + Math.max(-1, Math.min(1, wrap(want - h.facing))) * Math.min(1, HOLLOW.turn * dt) * 2);
    if (v > 0) {
      const step = Math.min(d, v * dt);
      const m = moveCircle(h.x, h.z, (tx - h.x) / d * step, (tz - h.z) / d * step, HOLLOW.radius, boxes, bounds);
      h.speed = Math.hypot(m.x - h.x, m.z - h.z) / Math.max(1e-6, dt); h.x = m.x; h.z = m.z;
    } else h.speed = 0;
  } else h.speed = 0;

  if (h.st === 'alert' && s.dist < HOLLOW.catchR) return 'caught';
  return null;
}

// After a catch: every Hollow forgets and walks back to its loop.
export function calm(h) { h.aw = 0; h.st = 'patrol'; h.pause = 1; h.t = 0; }

// Is the point inside any lantern's light?
export function inLight(x, z, lights) {
  for (const L of lights) if (Math.hypot(x - L.x, z - L.z) < HOLLOW.lightR) return true;
  return false;
}
