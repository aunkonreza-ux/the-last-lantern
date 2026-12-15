// The Clock Keeper duel (Stage 1): telegraphed sweeps you can parry or perfect-dodge, a stagger
// meter, a weak point that opens when the meter breaks, and phases driven by the boss's health.
// Pure: no THREE, no DOM, so every rule is unit-tested. gameduel.js draws what this decides.
//
// Loop:  idle -> wind (a lane on the road glows: the hands are coming) -> impact -> idle ...
//        when the stagger meter fills: broken (the clock face opens, strikes crack it)
//        a crack costs one hour of health and moves to the next phase.
// Story never needs a parry or a perfect dodge: ordinary strikes fill the meter faster there,
// and Dawnbreak still cracks the face at any time, as it does for every boss.

export const KEEPER = {
  hp: 3,
  every: [2.4, 2.0, 1.7],   // seconds between attacks, per phase
  wind: 0.95,               // telegraph before impact
  halfW: 1.25,              // half width of one sweep, metres
  parry: 0.22,              // STRIKE pressed this long before impact (and still in the lane) deflects it
  late: 0.05,               // ... or this long after, a little grace for touch screens
  perfect: 0.3,             // leaving the lane this close to impact is a perfect dodge
  gain: { parry: 34, perfect: 20, hit: 8, heavy: 20 },
  punish: 0.9,              // after a sweep lands the Keeper is open to strikes for this long
  decay: 4,                 // meter drains per second while nothing lands
  exposed: 3.5,             // seconds the face stays open
  stagger: 1.6,             // seconds the Keeper reels after a crack
  roadW: 3.9,               // half width of the road (HW in game.js)
};

// Phase patterns. A pattern is a list of sweeps; each sweep is a list of zones {x, w} and a delay.
// 0: one sweep on your lane.  1: two sweeps, the second follows where you dodged.
// 2: the hour toll, the whole road except one gap, then a sweep on the gap.
export const PATTERNS = ['single', 'double', 'toll'];

export const DUEL_DIFF = {
  story: { wind: 1.5, every: 1.4, parry: 0.34, perfect: 0.42, gain: 1.8, exposed: 5.5, anyTime: true },
  easy: { wind: 1.2, every: 1.15, parry: 0.28, perfect: 0.36, gain: 1.3, exposed: 4.5 },
  normal: { wind: 1, every: 1, parry: 0.22, perfect: 0.3, gain: 1, exposed: 3.5 },
  hard: { wind: 0.88, every: 0.92, parry: 0.2, perfect: 0.27, gain: 0.9, exposed: 3.1 },
  nightmare: { wind: 0.78, every: 0.82, parry: 0.17, perfect: 0.24, gain: 0.8, exposed: 2.7 },
};
export const duelDiff = (id) => DUEL_DIFF[id] || DUEL_DIFF.normal;

const clampX = (x, K) => Math.max(-K.roadW + K.halfW * 0.6, Math.min(K.roadW - K.halfW * 0.6, x));
export const inZones = (x, zones) => zones.some((z) => Math.abs(x - z.x) < z.w / 2);

export function makeDuel(diffId, K = KEEPER) {
  return { K, D: duelDiff(diffId), hp: K.hp, state: 'idle', t: 2.2, meter: 0, exposedT: 0, queue: [], atk: null,
    wasIn: false, leftAt: -9, pressAt: -9, openT: 0, stats: { parry: 0, perfect: 0, dodge: 0, hit: 0, crack: 0 } };
}
export const phaseOf = (d) => Math.min(PATTERNS.length - 1, d.K.hp - Math.max(1, d.hp));

// Plan the sweeps of the next attack from where the player is now.
export function planAttack(d, px, rnd = Math.random) {
  const K = d.K, pat = PATTERNS[phaseOf(d)], wind = K.wind * d.D.wind;
  if (pat === 'single') return [{ zones: [{ x: clampX(px, K), w: K.halfW * 2 }], wind }];
  if (pat === 'double') return [{ zones: [{ x: clampX(px, K), w: K.halfW * 2 }], wind }, { follow: true, wind: wind * 0.8 }];
  // toll: the whole road rings except a gap away from you, then the gap itself is swept
  const side = px > 0 ? -1 : 1, gx = clampX(side * (1 + rnd() * 1.6), K), gw = 2.4;
  const L = (gx - gw / 2) + K.roadW, R = K.roadW - (gx + gw / 2);
  const zones = [];
  if (L > 0.05) zones.push({ x: -K.roadW + L / 2, w: L });
  if (R > 0.05) zones.push({ x: K.roadW - R / 2, w: R });
  return [{ zones, wind: wind * 1.25, gap: gx }, { zones: [{ x: gx, w: K.halfW * 2 }], wind: wind * 0.9 }];
}

// The player pressed STRIKE (press time, not release, so a held heavy still parries).
export function press(d, time) { d.pressAt = time; }

// Advance the duel. inp = { x, time, safe } where safe means the player can't be hit right now
// (dash, roll i-frames, Dawnbreak). Returns a list of events for the game to show:
//   {type:'wind', zones}  {type:'parry'|'perfect'|'dodge'|'hit'}  {type:'break'}  {type:'mend'}
// Strikes between sweeps clang off; right after a sweep lands they fill the meter.
export function stepDuel(d, inp, dt, rnd = Math.random) {
  const ev = [], K = d.K;
  if (d.state === 'done') return ev;
  if (d.state === 'reel') { d.t -= dt; if (d.t <= 0) { d.state = 'idle'; d.t = 0.8; } return ev; }
  if (d.state === 'broken') {
    d.exposedT -= dt;
    if (d.exposedT <= 0) { d.state = 'idle'; d.t = 1; d.meter = 0; ev.push({ type: 'mend' }); }
    return ev;
  }
  d.meter = Math.max(0, d.meter - K.decay * dt);
  if (d.openT > 0) d.openT -= dt;
  if (d.state === 'idle') {
    d.t -= dt;
    if (d.t <= 0) { d.queue = planAttack(d, inp.x, rnd); startSweep(d, inp, ev); }
    return ev;
  }
  // wind: track when the player leaves the lane, then resolve at impact
  const a = d.atk, inside = inZones(inp.x, a.zones);
  if (d.wasIn && !inside) d.leftAt = inp.time;
  d.wasIn = inside;
  if (inp.time < a.at) return ev;
  const D = d.D;
  let r;
  if (inside && d.pressAt >= a.at - D.parry && d.pressAt <= a.at + K.late) r = 'parry';
  else if (inside && inp.safe) r = 'dodge';
  else if (inside) r = 'hit';
  else r = inp.time - d.leftAt <= D.perfect && a.at - a.t0 > D.perfect * 0.5 ? 'perfect' : 'dodge';
  d.stats[r]++; ev.push({ type: r, zones: a.zones });
  if (r === 'parry' || r === 'perfect') addMeter(d, K.gain[r], ev);
  d.atk = null; d.openT = K.punish;
  if (d.state === 'broken') return ev;
  if (d.queue.length) startSweep(d, inp, ev);
  else { d.state = 'idle'; d.t = K.every[phaseOf(d)] * D.every * (0.85 + rnd() * 0.3); }
  return ev;
}

function startSweep(d, inp, ev) {
  const s = d.queue.shift();
  const zones = s.follow ? [{ x: clampX(inp.x, d.K), w: d.K.halfW * 2 }] : s.zones;
  d.atk = { zones, at: inp.time + s.wind, t0: inp.time };
  d.wasIn = inZones(inp.x, zones); d.leftAt = -9; d.state = 'wind';
  ev.push({ type: 'wind', zones, wind: s.wind });
}

function addMeter(d, v, ev) {
  d.meter = Math.min(100, d.meter + v * d.D.gain);
  if (d.meter >= 100 && d.state !== 'broken') {
    d.state = 'broken'; d.exposedT = d.D.exposed; d.atk = null; d.queue = [];
    ev.push({ type: 'break' });
  }
}

// The player's strike landed on the Keeper. Returns the events it caused.
export function hitKeeper(d, heavy) {
  const ev = [];
  if (d.state === 'done' || d.state === 'reel') return ev;
  if (d.state === 'broken') return crack(d, ev);
  // strikes only bite in the moment after a sweep lands (on Story, any time)
  if (!(d.openT > 0 || d.D.anyTime)) { ev.push({ type: 'clang' }); return ev; }
  addMeter(d, heavy ? d.K.gain.heavy : d.K.gain.hit, ev);
  return ev;
}

// One hour off the clock: from a strike on the open face, or from Dawnbreak at any time.
export function crack(d, ev = []) {
  if (d.state === 'done') return ev;
  d.hp--; d.stats.crack++; d.meter = 0; d.atk = null; d.queue = []; d.exposedT = 0;
  if (d.hp <= 0) { d.state = 'done'; ev.push({ type: 'defeat' }); }
  else { d.state = 'reel'; d.t = d.K.stagger; ev.push({ type: 'crack', phase: phaseOf(d) }); }
  return ev;
}
