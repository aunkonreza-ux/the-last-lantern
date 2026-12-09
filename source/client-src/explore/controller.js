// Explore-mode movement. Pure: takes a stick vector and the camera yaw, returns the new body state.
// Camera yaw θ: the camera sits at player + (sin θ, ·, cos θ) · distance and looks at the player,
// so pushing the stick up moves away from the camera.
import { moveCircle } from './collide.js';

export const MOVE = {
  radius: 0.35,
  walk: 2.2,         // m/s at a light push
  run: 5.6,          // m/s at a full push
  runAt: 0.65,       // stick magnitude where walking turns into running
  dead: 0.12,        // stick dead zone
  accel: 22,         // m/s² towards the target velocity
  decel: 28,         // m/s² when the stick is released
  turn: 12,          // facing follows velocity at this rate (1/s)
};

export function makeBody(x = 0, z = 0, facing = 0) { return { x, z, vx: 0, vz: 0, facing, speed: 0 }; }

// stick: { x, y } with y < 0 meaning "up" (screen space), magnitude 0..1
export function stickToWorld(sx, sy, yaw) {
  const m = Math.min(1, Math.hypot(sx, sy));
  if (m < MOVE.dead) return { x: 0, z: 0, m: 0 };
  const k = (m - MOVE.dead) / (1 - MOVE.dead) / m; // rescale past the dead zone
  const fwd = -sy * k, right = sx * k;
  // forward = (-sin θ, -cos θ), right = (cos θ, -sin θ)
  return { x: -Math.sin(yaw) * fwd + Math.cos(yaw) * right, z: -Math.cos(yaw) * fwd - Math.sin(yaw) * right, m: Math.min(1, m * k) };
}

export function stepBody(b, dir, dt, boxes, bounds) {
  const m = dir.m;
  const target = m <= 0 ? 0 : m < MOVE.runAt ? MOVE.walk * Math.max(0.5, m / MOVE.runAt) : MOVE.run;
  const len = Math.hypot(dir.x, dir.z) || 1;
  const tx = m > 0 ? dir.x / len * target : 0, tz = m > 0 ? dir.z / len * target : 0;
  const a = (m > 0 ? MOVE.accel : MOVE.decel) * dt;
  const ex = tx - b.vx, ez = tz - b.vz, e = Math.hypot(ex, ez);
  if (e <= a) { b.vx = tx; b.vz = tz; } else { b.vx += ex / e * a; b.vz += ez / e * a; }
  const r = moveCircle(b.x, b.z, b.vx * dt, b.vz * dt, MOVE.radius, boxes, bounds);
  // keep only the velocity that actually happened (sliding along walls, no pushing into them)
  if (dt > 0) { b.vx = (r.x - b.x) / dt; b.vz = (r.z - b.z) / dt; }
  b.x = r.x; b.z = r.z;
  b.speed = Math.hypot(b.vx, b.vz);
  if (b.speed > 0.3) {
    const want = Math.atan2(-b.vx, -b.vz);
    let d = want - b.facing; d = Math.atan2(Math.sin(d), Math.cos(d));
    b.facing += d * Math.min(1, MOVE.turn * dt);
  }
  return b;
}
