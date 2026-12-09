// Explore-mode collision: the player is a circle on the ground plane, the district is a set of
// axis-aligned boxes (buildings, stalls, walls) inside rectangular bounds. Pure, no THREE.
// A box is { minX, maxX, minZ, maxZ } (y is ignored: everything is full height for now).

// Pushes a circle at (x, z) with radius r out of one box. Returns the corrected point or null.
export function pushOut(x, z, r, b) {
  const cx = Math.max(b.minX, Math.min(x, b.maxX)), cz = Math.max(b.minZ, Math.min(z, b.maxZ));
  const dx = x - cx, dz = z - cz, d2 = dx * dx + dz * dz;
  if (d2 >= r * r) return null;
  if (d2 > 1e-12) { const d = Math.sqrt(d2), k = (r - d) / d; return { x: x + dx * k, z: z + dz * k }; }
  // centre inside the box: leave by the nearest face
  const opts = [[b.minX - r - x, 0], [b.maxX + r - x, 0], [0, b.minZ - r - z], [0, b.maxZ + r - z]];
  let best = opts[0]; for (const o of opts) if (Math.abs(o[0]) + Math.abs(o[1]) < Math.abs(best[0]) + Math.abs(best[1])) best = o;
  return { x: x + best[0], z: z + best[1] };
}

// Moves a circle by (dx, dz) and slides it along whatever it hits. Large moves are split into
// steps no longer than the radius, so a fast player can never pass through a thin wall.
export function moveCircle(x, z, dx, dz, r, boxes, bounds) {
  const len = Math.hypot(dx, dz), n = Math.max(1, Math.ceil(len / (r * 0.9)));
  let hit = false;
  for (let s = 0; s < n; s++) {
    x += dx / n; z += dz / n;
    for (let pass = 0; pass < 3; pass++) {
      let moved = false;
      for (const b of boxes) { const p = pushOut(x, z, r, b); if (p) { x = p.x; z = p.z; moved = hit = true; } }
      if (!moved) break;
    }
    if (bounds) {
      const cx = Math.max(bounds.minX + r, Math.min(x, bounds.maxX - r)), cz = Math.max(bounds.minZ + r, Math.min(z, bounds.maxZ - r));
      if (cx !== x || cz !== z) { x = cx; z = cz; hit = true; }
    }
  }
  return { x, z, hit };
}

export function insideAny(x, z, boxes, pad = 0) {
  for (const b of boxes) if (x > b.minX - pad && x < b.maxX + pad && z > b.minZ - pad && z < b.maxZ + pad) return true;
  return false;
}

// Third-person camera: pulls in along the line to the player until the camera is clear of walls.
export function clearCamera(px, pz, cx, cz, boxes, bounds, minDist = 1.2) {
  const dx = cx - px, dz = cz - pz, dist = Math.hypot(dx, dz);
  if (dist < 1e-6) return 1;
  const steps = 24;
  let k = 1;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps, x = px + dx * t, z = pz + dz * t;
    const out = bounds && (x < bounds.minX || x > bounds.maxX || z < bounds.minZ || z > bounds.maxZ);
    if (out || insideAny(x, z, boxes, 0.25)) { k = Math.max(minDist / dist, (i - 1) / steps); break; }
  }
  return k;
}
