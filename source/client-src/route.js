// The route: the run is a chain of straight streets joined by gentle bends, sharp 90° corners
// and T-junctions (one branch can be a dead end). Everything keeps simple "track" coordinates
// (x across the street, z along the route); each street segment has its own frame that places
// it in the world. The renderer draws each segment's region with its own frame and clipping
// planes, so the next street really does open off to the side and the camera turns with you.
import * as THREE from 'three';
import { TUNING as T } from './config.js';
import { audio } from './audio.js';
import { save } from './save.js';
import { GLOW, OrbPool } from './world.js';
import { cloneStatic, toonMaterial } from './assets.js';
import { CHASE } from './gamechase.js';

const HW = T.streetHalfWidth;
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const H90 = Math.PI / 2;

// all route tuning in one place
export const ROUTE = {
  firstCorner: 120,      // metres of straight street before the first corner
  gap: [70, 115],        // metres between corners on day 1 (shrinks on later days)
  bendGap: [38, 58],
  bendAngle: [0.3, 0.5], // radians for gentle bends
  mix: { bend: 0.3, turn: 0.4, junction: 0.3 }, // chance of each corner kind
  deadChance: 0.45,      // a junction has a dead-end branch (otherwise one branch is risky but richer)
  deadDepth: [24, 32],   // how far into the dead-end branch the wall stands
  branchLen: 48,         // length of branch-specific content after a junction
  window: -HW * 0.35,    // a queued turn fires this far before the corner centre
  swipeRange: 34,        // a sideways swipe means "turn" when a corner is this close
  turnRate: 5.2,         // rad/s the body swings through a corner
  hardWallSpeed: 13,     // missing a corner at this speed or faster ends the run
  lookAhead: 280,
};
export const LAYER = { L: 1, R: 2, ACTOR: 6 };
const ALL = 0xffffffff;
const I4 = new THREE.Matrix4();
const _m4 = new THREE.Matrix4(), _box = new THREE.Box3(); const CULL_M = 14; // metres of slack around each region's stretch
const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _q = new THREE.Quaternion();

export function phiOf(c, dir) {
  if (c.kind === 'bend') return c.ang;
  const d = c.kind === 'T' ? (dir || c.choice) : c.kind;
  return d === 'L' ? H90 : d === 'R' ? -H90 : null;
}
export function frameAfter(F, zc, phi) {
  const m = new THREE.Matrix4().makeTranslation(0, 0, zc).multiply(new THREE.Matrix4().makeRotationY(phi)).multiply(new THREE.Matrix4().makeTranslation(0, 0, -zc));
  return F.clone().multiply(m);
}
function setLayer(o, l) { o.traverse((c) => c.layers.set(l)); }

export function installRoute(Game) {
  const P = Game.prototype;

  P.initRoute = function () {
    const R = this.route = { corners: [], frames: [new THREE.Matrix4()], seg: 0, genZ: -(ROUTE.firstCorner + rand(0, 25)), queued: null, psi: 0, scrape: false,
      deadWall: null, camYaw: 0, skyYaw: 0, cue: null, built: 0, turns: 0, crashes: 0 };
    if (this.mode === 'stage' && this.tutorial) R.genZ = -(ROUTE.firstCorner + 90);
    this.track.matrix.identity();
    this.orbsL = this.orbsL || new OrbPool(this.scene, 60); this.orbsR = this.orbsR || new OrbPool(this.scene, 60);
    for (const [pool, l] of [[this.orbsL, LAYER.L], [this.orbsR, LAYER.R]]) { pool.mesh.layers.set(l); pool.points.layers.set(l); pool.hideAll(); }
    this.genRoute();
  };
  P.cleanupRoute = function () {
    const R = this.route; if (!R) return;
    for (const c of R.corners) for (const o of c.objs || []) { this.scene.remove(o); o.traverse((m) => { if (m.geometry && !m.geometry.userData.shared) m.geometry.dispose(); }); }
    if (this.orbsL) { this.orbsL.hideAll(); this.orbsR.hideAll(); }
    this.ui.turnCue && this.ui.turnCue(null);
    this.route = null; this.track.matrix.identity();
  };

  // ---------------- generation ----------------
  P.routeDiff = function (z) { return clamp(-z / 2200, 0, 1) * 0.6 + clamp(((this.cycle || 1) - 1) * 0.2, 0, 0.6); };
  P.genRoute = function () {
    const R = this.route; const limit = this.p.z - ROUTE.lookAhead;
    if (self.__LF_NOTURNS) { R.genZ = -1e9; return; } // test hook: straight streets
    while (R.genZ > limit) {
      const z = R.genZ;
      if (this.mode === 'stage' && (-z > this.stage.length - 90 || this.stage.calm)) { R.genZ = -1e9; break; }
      const diff = this.routeDiff(z); const prev = R.corners[R.corners.length - 1];
      let kind; const r = Math.random(); const M = ROUTE.mix;
      if (this.variant === 'raid') kind = 'bend';
      else if (r < M.bend) kind = 'bend';
      else if (r < M.bend + M.turn + diff * 0.1 || (prev && prev.kind === 'T')) kind = Math.random() < 0.5 ? 'L' : 'R';
      else kind = 'T';
      const c = { i: R.corners.length, zc: z, kind, ang: kind === 'bend' ? (Math.random() < 0.5 ? 1 : -1) * rand(...ROUTE.bendAngle) : 0, choice: null, done: false, objs: [] };
      if (kind === 'T' && this.tutorial) kind = Math.random() < 0.5 ? 'L' : 'R'; // the tutorial teaches plain turns only
      c.kind = kind;
      if (kind === 'T') { const b = Math.random() < 0.5 ? 'L' : 'R'; if (Math.random() < ROUTE.deadChance + diff * 0.15) c.dead = b; else c.risky = b; }
      R.corners.push(c);
      const g = kind === 'bend' ? rand(...ROUTE.bendGap) : rand(...ROUTE.gap) * (1 - diff * 0.35);
      R.genZ = z - g;
    }
  };
  // a zone the generic spawners must leave alone (corner squares and junction branches)
  P.routeBusy = function (z, before = 7, after = 5) {
    const R = this.route; if (!R) return null;
    for (let i = R.seg; i < R.corners.length; i++) {
      const c = R.corners[i]; if (c.zc > z + 80) continue; if (c.zc < z - 80) break;
      if (c.kind === 'bend') { if (z < c.zc + 4 && z > c.zc - 4) return c; continue; }
      const end = c.kind === 'T' ? ROUTE.branchLen + 6 : HW + after;
      if (z < c.zc + HW + before && z > c.zc - end) return c;
    }
    return null;
  };
  // room after a corner: about one second of running, so nothing waits right at the exit of a turn
  P.exitRoom = function () { return Math.max(6, (this.runSpeed || 10) * (this.sty ? 2 : 1.0)); };
  P.safeZ = function (z, after = 5) { for (let k = 0; k < 6; k++) { const c = this.routeBusy(z, 7, after); if (!c) return z; z = c.zc - (c.kind === 'T' ? ROUTE.branchLen + 8 : c.kind === 'bend' ? 5 : HW + after + 2); } return z; };
  // room ahead in the current street before the next sharp corner (for things that come at you)
  P.roomAhead = function () {
    const R = this.route; if (!R) return 999;
    for (let i = R.seg; i < R.corners.length; i++) { const c = R.corners[i]; if (c.kind !== 'bend') return this.p.z - (c.zc + HW + 4); }
    return 999;
  };
  P.aheadZ = function (d, min = 22) { const room = this.roomAhead(); if (room < min) return null; return this.p.z - Math.min(d, room); };

  // junction branches: each branch gets its own content, drawn only in that branch
  P.buildBranches = function (c) {
    c.built = true;
    for (const b of ['L', 'R']) {
      const layer = LAYER[b]; const pool = b === 'L' ? this.orbsL : this.orbsR;
      const add = (o) => { setLayer(o, layer); o.userData.branch = b; o.userData.corner = c.i; this.scene.add(o); c.objs.push(o); return o; };
      const mouth = c.zc - HW - 1.5;
      if (c.dead === b) {
        // warning signs at the mouth: red talismans, a dead lantern, no light
        for (const s of [-1, 1]) {
          const strip = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 1.6), new THREE.MeshBasicMaterial({ color: 0xff2a3a, side: THREE.DoubleSide }));
          strip.position.set(s * (HW + 0.15), 2.2, mouth - 1); strip.rotation.y = H90; add(strip);
          const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: GLOW.warm, color: 0xff2030, transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending }));
          glow.scale.set(2.2, 2.2, 1); glow.position.set(s * (HW - 0.2), 2.2, mouth - 1); if (!this.D || this.D.route.safeLanterns) add(glow); // Nightmare: fainter warnings
        }
        const mark = new THREE.Mesh(new THREE.RingGeometry(0.9, 1.25, 3), new THREE.MeshBasicMaterial({ color: 0xff2a3a, transparent: true, opacity: 0.7, depthWrite: false, side: THREE.DoubleSide }));
        mark.rotation.x = -H90; mark.position.set(0, 0.04, mouth - 3); add(mark);
        const D = rand(...ROUTE.deadDepth); c.deadZ = c.zc - D;
        const wall = new THREE.Group();
        const brick = new THREE.Mesh(new THREE.BoxGeometry(HW * 2 + 2.6, 2.4, 0.9), toonMaterial({ color: 0x5a3a48 }));
        brick.position.y = 1.2; wall.add(brick);
        const cap = new THREE.Mesh(new THREE.BoxGeometry(HW * 2 + 2.8, 0.25, 1.1), toonMaterial({ color: 0x2a1a28 })); cap.position.y = 2.45; wall.add(cap);
        for (let k = 0; k < 4; k++) { const t = new THREE.Mesh(new THREE.PlaneGeometry(0.45, 1.1), new THREE.MeshBasicMaterial({ color: 0xff3040, side: THREE.DoubleSide })); t.position.set(-HW + 1 + k * (HW * 2 - 2) / 3, 1.3, 0.47); wall.add(t); }
        wall.position.set(0, 0, c.deadZ); add(wall); c.wall = wall;
        for (let k = 0; k < 6; k++) pool.spawn(rand(-1.5, 1.5), 1, mouth - 4 - k * 2.4);
        continue;
      }
      // open branch: warm lanterns at the mouth (safe) or cyan light spilling out (risky, richer)
      const risky = c.risky === b;
      for (const s of [-1, 1]) {
        const lt = cloneStatic('lantern', { height: 2.4, outline: 0.02 });
        if (lt) { lt.position.set(s * (HW + 0.6), 0, mouth - 0.5); lt.rotation.y = s > 0 ? -H90 : H90; add(lt); }
        const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: risky ? GLOW.cyan : GLOW.warm, color: risky ? 0x9ff6ff : 0xffb060, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
        glow.scale.setScalar(3.4); glow.position.set(s * (HW - 0.1), 2.2, mouth - 0.5); add(glow);
      }
      const obs = this.stage.obstacles.filter((t) => t !== 'low' && t !== 'beam');
      const n = risky ? 3 : 1;
      for (let k = 0; k < n; k++) {
        const z = mouth - 12 - k * 11; const x = rand(-HW + 1.2, HW - 1.2);
        const o = this.place(obs[Math.floor(Math.random() * obs.length)] || 'crates', x, z, true); add(o);
        for (let q = 0; q < (risky ? 7 : 4); q++) pool.spawn(x > 0 ? x - 2.4 : x + 2.4, 1, z + 5 - q * 2);
      }
      if (risky) for (let q = 0; q < 10; q++) pool.spawn(Math.sin(q * 0.6) * 2.4, 1 + (q % 3 === 0 ? 1.2 : 0), mouth - 2 - q * 1.6);
    }
  };

  // ---------------- frames ----------------
  P.frameOf = function (k) {
    const R = this.route; if (!R) return I4;
    if (R.frames[k]) return R.frames[k];
    const prev = this.frameOf(k - 1); const c = R.corners[k - 1];
    if (!c) return prev; const phi = phiOf(c);
    if (phi == null) return null;
    return (R.frames[k] = frameAfter(prev, c.zc, phi));
  };
  // which street segment a track position belongs to (for things that follow you around corners)
  P.segOfZ = function (z, decide = false) {
    const R = this.route; if (!R) return 0; let k = R.seg;
    while (k > 0 && R.corners[k - 1].zc < z) k--;
    while (R.corners[k] && R.corners[k].zc > z) {
      const c = R.corners[k];
      if (c.kind === 'T' && !c.choice) { if (!decide) break; c.choice = c.dead === 'L' ? 'R' : c.dead === 'R' ? 'L' : (Math.random() < 0.5 ? 'L' : 'R'); }
      k++;
    }
    return k;
  };
  P.trackToWorld = function (v, seg) { const F = this.frameOf(seg == null ? (this.route ? this.route.seg : 0) : seg) || I4; return v.applyMatrix4(F); };

  // ---------------- turning ----------------
  P.nextTurnCorner = function () {
    const R = this.route; if (!R) return null;
    for (let i = R.seg; i < R.corners.length; i++) { const c = R.corners[i]; if (c.kind !== 'bend') return c; }
    return null;
  };
  P.autopilot = function () {
    const p = this.p;
    return !!((this.tutorial && (this.tutorial.step < 4 || this.tutorial.assist)) || this.awakened || this.dawnT > 0 || this.bossPhase || this.cine || this.state === 'cutin' || (p && p.knockT > 0));
  };
  P.turnNear = function () {
    const c = this.nextTurnCorner(); if (!c || this.autopilot()) return false;
    const u = c.zc - this.p.z; return u > -ROUTE.swipeRange && u < HW;
  };
  P.queueTurn = function (dir) {
    const R = this.route; if (!R) return false;
    R.queued = dir; this.ui.turnCue && this.ui.turnCue(undefined, dir);
    audio.sfx('sfx_click', 0.25, dir === 'L' ? 0.9 : 1.1);
    return true;
  };
  P.allowed = function (c, dir) { return c.kind === 'T' || c.kind === dir; };
  P.turnAt = function (c, dir) {
    const R = this.route, p = this.p;
    const phi = c.kind === 'bend' ? c.ang : (dir === 'L' ? H90 : -H90);
    if (c.kind === 'T') c.choice = dir;
    const u = c.zc - p.z, x = p.x; const cs = Math.cos(phi), sn = Math.sin(phi);
    const x2 = x * cs + u * sn, u2 = -x * sn + u * cs;
    p.x = x2; p.z = c.zc - u2; c.done = true; R.seg = c.i + 1; this.frameOf(R.seg);
    R.psi -= phi; R.scrape = false; R.queued = null;
    // carry the camera smoothing and steering across the corner
    p.targetX = clamp(p.x, -HW + 0.45, HW - 0.45); if (this.input) { this.input.startX = this.input.lastX || this.input.startX; this.input.startPX = p.targetX; }
    if (c.kind === 'bend') return;
    R.turns++;
    this.aiTurned(c, dir); // monsters that saw the turn remember it
    audio.sfx('sfx_dash', 0.55, 0.85); this.shards.burst(p.x, 0.15, p.z, [0xd8c8b0, 0xffffff], 10, 3);
    if (Math.abs(x2) > HW - 0.45) { this.wallHit('corner', 'light'); p.x = clamp(p.x, -HW + 0.5, HW - 0.5); }
    else if (!this.autopilot() && !R.assisted) { const clean = Math.abs(x2) < 1.4; this.addScore(clean ? 120 : 60, clean ? 'CLEAN TURN' : 'TURN', clean ? 'cyan' : ''); this.bumpCombo(clean ? 2 : 1); }
    this.tipDone(c.kind === 'T' ? 'junction' : 'turn'); if (c.kind === 'T' && c.dead && c.dead !== dir) this.tipDone('deadend');
    if (c.kind === 'T') {
      if (c.dead === dir) { R.deadWall = { z: c.deadZ, c, warned: false, climb: false }; this.ui.banner('DEAD END!', 'Jump just before the wall to climb over'); audio.sfx('sfx_hiss', 0.8, 0.7); }
      else if (c.risky === dir) this.ui.whisper('A risky path... but the light is brighter here.');
      // the other branch is gone once you are past it
      const other = dir === 'L' ? 'R' : 'L'; const pool = other === 'L' ? this.orbsL : this.orbsR;
      setTimeout(() => { if (this.route !== R) return; for (const o of c.objs) if (o.userData.branch === other) this.scene.remove(o); for (const it of pool.items) if (it.alive && it.z <= c.zc && it.z >= c.zc - ROUTE.branchLen - 6) it.alive = false; }, 2500);
    }
    // phantoms reappear around the corner; clumsy chasers can skid into the wall (handled per enemy)
    for (const s of this.stalkers) if (s.kind === 'spitter' && !s.dead && s.state === 'chase' && s.z - p.z > 7 && s.ai && this.time - s.ai.seen < 1.5) { s.z = p.z + 6.5; s.x = rand(-1, 1); this.shards.burst(s.x, 1, s.z, [0xb07aff, 0x2a0a3a], 12, 4); }
  };
  // light: stumble; medium: hit the wall and recoil; heavy: knocked down; hard: the run ends
  P.wallHit = function (kind, level) {
    const p = this.p; const R = this.route;
    if (level === 'hard') { R.crashes++; this.hitPlayer('wall', 'hard'); return; }
    const got = this.hitPlayer(kind, 'minor'); if (!got) return;
    R.crashes++;
    if (level === 'medium' || level === 'heavy') {
      p.knockT = level === 'heavy' ? 1.0 : 0.55; p.stumbleT = Math.max(p.stumbleT, p.knockT + 0.2);
      this.addShake(level === 'heavy' ? 0.9 : 0.6); this.shards.burst(p.x, 1.2, p.z - 0.6, [0xffd070, 0xaaaaaa, 0xffffff], 22, 6);
      audio.sfx('sfx_hit', 1, level === 'heavy' ? 0.55 : 0.75);
      if (level === 'heavy' && this.danger && this.danger.on) this.pd = Math.min(this.pd, CHASE.dangerDist + 0.6);
      this.player.play('hit', 0.04, { once: true, speed: 0.9 }); this.anim && this.anim.event('knock', { len: p.knockT + 0.2 });
    }
  };

  P.routeMove = function (speed, dt) {
    const R = this.route, p = this.p; if (!R || Math.abs(R.psi) < 1e-3) { if (R) R.psi = 0; return false; }
    const sx = -Math.sin(R.psi), sz = -Math.cos(R.psi);
    p.x += sx * speed * dt; p.z += sz * speed * dt; p.vx = sx * speed * 0.35;
    const step = ROUTE.turnRate * (0.75 + speed / 40) * dt;
    R.psi = Math.abs(R.psi) <= step ? 0 : R.psi - Math.sign(R.psi) * step;
    p.targetX = clamp(p.x, -HW + 0.45, HW - 0.45);
    if (Math.abs(p.x) > HW - 0.45) {
      if (!R.scrape && Math.abs(R.psi) > 0.25) { R.scrape = true; this.wallHit('wall', 'light'); this.ui.pop('CLIPPED THE WALL', 'bad'); }
      p.x = clamp(p.x, -HW + 0.45, HW - 0.45);
    }
    return true;
  };

  P.updateRoute = function (dt) {
    const R = this.route, p = this.p; if (!R || this.state !== 'run' && this.state !== 'cutin') return;
    this.genRoute();
    for (let i = R.seg; i < R.corners.length; i++) { const c = R.corners[i]; if (c.zc < p.z - 170) break; if (c.kind === 'T' && !c.built) this.buildBranches(c); }
    const c = R.corners[R.seg]; if (!c) return;
    const u = c.zc - p.z;
    if (c.kind === 'bend') { if (u >= 0) this.turnAt(c, null); return this.cueFor(null); }
    // HUD cue + first-time tip as a corner approaches
    const cueAt = ROUTE.cueAt || 30;
    if (u > -cueAt && u < HW) {
      this.cueFor(c);
      if (u > -cueAt + 4 && !this.autopilot()) { const tips = save.data.tips || {};
        if (c.kind === 'T' && c.dead && tips.junction) this.tip('deadend', 'Avoid the Dead End! Red marks = no way out', 'turn');
        else this.tip(c.kind === 'T' ? 'junction' : 'turn', c.kind === 'T' ? 'Choose Your Route!' : `Swipe ${c.kind === 'L' ? 'Left' : 'Right'} to Turn`, c.kind === 'T' ? 'turn' : 'turn' + c.kind); }
    } else this.cueFor(null);
    const auto = this.autopilot();
    const best = c.kind === 'T' ? (c.dead === 'L' ? 'R' : c.dead === 'R' ? 'L' : (c.risky || 'L')) : c.kind;
    // assisted turning (accessibility): corners turn by themselves; at a junction a swipe picks, or the safe way is taken
    if (!auto && save.data.settings.assistTurns && !R.queued && u >= ROUTE.window) { R.assisted = true; this.turnAt(c, best); R.assisted = false; return; }
    if (auto && u >= ROUTE.window && !(p.knockT > 0.35)) { if (p.knockT > 0) { p.x = 0; p.z = c.zc; } this.turnAt(c, best); return; }
    if (R.queued && u >= ROUTE.window) {
      if (this.allowed(c, R.queued)) this.turnAt(c, R.queued);
      else { R.queued = null; this.wallHit('wall', 'medium'); this.ui.pop('WRONG WAY!', 'bad'); }
      return;
    }
    if (u > HW - 0.55 && p.knockT > 0) { p.z = c.zc - (HW - 0.55); return; } // already down: no second hit
    if (u > HW - 0.55) {
      // ran straight into the wall at the end of the street
      p.z = c.zc - (HW - 0.55) + 0.9;
      const fast = (this.curSpeed || 0) >= ROUTE.hardWallSpeed;
      this.wallHit('wall', fast ? 'hard' : 'heavy');
      if (this.state === 'run') { this.ui.pop('MISSED THE TURN!', 'bad'); this.gloamNotice && this.gloamNotice('knock'); p.knockT = Math.max(p.knockT || 0, 0.9); p.x = clamp(p.x, -1, 1); }
    }
  };
  P.cueFor = function (c) {
    const R = this.route; const key = c ? c.i + c.kind : null; if (R.cue === key) return; R.cue = key;
    if (this.ui.turnCue) this.ui.turnCue(c ? (c.kind === 'T' ? 'LR' : c.kind) : null, null);
  };
  // dead-end wall: climb it (jump in time) or crash into it
  P.updateDeadWall = function () {
    const R = this.route, p = this.p; const w = R && R.deadWall; if (!w || this.state !== 'run') return;
    const d = p.z - w.z;
    if (d < 9 && !w.warned) { w.warned = true; this.ui.prompt('JUMP!', 'swipe'); }
    if (d < 7.5 && (p.y > 0.25 || p.vaultT > 0)) w.climb = true;
    if (d < 0.9) {
      R.deadWall = null; this.ui.prompt(null); if (w.c.wall) w.c.wall.userData.passed = true;
      if (w.climb || p.y > 1.5 || this.autopilot() || p.dashT > 0) {
        p.climbT = 0.75; p.y = Math.max(p.y, 0.5); p.vy = Math.max(p.vy, 7); this.player.play('vault', 0.05, { once: true, speed: 2.4 });
        this.addScore(250, 'CLIMBED OVER!', 'gold'); audio.sfx('sfx_dash', 0.6, 0.7);
        this.surging = Math.max(this.surging || 0, 3); this.ui.whisper('That cost you time... it is closer!');
      } else {
        p.z = w.z + 1.0;
        this.wallHit('wall', (this.curSpeed || 0) >= ROUTE.hardWallSpeed ? 'hard' : 'heavy');
        if (this.state === 'run') { p.climbT = 1.2; p.knockT = Math.max(p.knockT || 0, 0.6); this.ui.pop('DEAD END!', 'bad'); this.gloamNotice && this.gloamNotice('knock'); }
      }
    }
  };

  // enemies follow the same streets: they slide to the middle at corners, swing round, and
  // the clumsy ones can skid into the outside wall
  P.updateActorRoute = function (s, dt) {
    const R = this.route; if (!R) return;
    const seg = this.segOfZ(s.z, this.awakened || s.state === 'flee');
    const c = R.corners[seg];
    if (c && c.kind !== 'bend' && Math.abs(s.z - c.zc) < HW + 3) s.x += (0 - s.x) * Math.min(1, dt * 5);
    if (s.seg != null && seg > s.seg) {
      const cc = R.corners[seg - 1]; const phi = phiOf(cc) || 0;
      s.yawOff = (s.yawOff || 0) - phi;
      // a monster that did not see your turn may take the wrong branch (ai.js)
      if (!(s.state === 'chase' && this.aiJunction(s, cc)) && cc.kind !== 'bend' && s.state === 'chase' && !s.lead) {
        const skid = s.kind === 'brute' ? 0.6 : s.kind === 'runner' ? 0.35 : 0;
        if (Math.random() < skid) { s.state = 'stun'; s.t = 1.1; s.fall = 0.5; s.char.play('hit', 0.04, { once: true }); this.shards.burst(s.x, 1, s.z, [0xaaaaaa, 0x1a0a2a], 14, 5); audio.sfx('sfx_hit', 0.5, 0.7); this.addScore(250, 'IT HIT THE WALL', 'gold'); this.bumpCombo(2); }
        if (s.kind === 'elite') { s.z -= 2.5; } // takes the inside line
      }
      if (s.lead && cc.kind !== 'bend' && s.kind === 'runner' && Math.random() < 0.3 && !(this.danger && this.danger.on)) { this.pd += 3; this.ui.pop('IT SKIDDED!', 'cyan'); }
    }
    s.seg = seg;
    if (s.yawOff) s.yawOff = Math.abs(s.yawOff) < 0.02 ? 0 : s.yawOff * Math.exp(-dt * 7);
  };

  // ---------------- camera ----------------
  P.updateRouteCamera = function (dt, tgt, look) {
    // tgt/look are in the player's track frame; returns them in world space with collision kept inside the streets
    const R = this.route; const F = this.frameOf(R ? R.seg : 0) || I4;
    tgt.applyMatrix4(F); look.applyMatrix4(F);
  };
  P.keepCameraInStreet = function (pos) {
    const R = this.route; if (!R) return pos;
    let k = R.seg; let behindWall = false; const c = R.corners[k - 1];
    if (c) { const Fp = this.frameOf(k - 1); if (Fp) { const pl = this.cornerPlanes(Fp, c, phiOf(c)); if (pl.before.distanceToPoint(pos) > 0) k = k - 1; else behindWall = c.kind !== 'bend'; } }
    const F = this.frameOf(k) || I4; const inv = this._inv || (this._inv = new THREE.Matrix4()); inv.copy(F).invert();
    _v.copy(pos).applyMatrix4(inv);
    _v.x = clamp(_v.x, -HW - 0.7, HW - (-0.7)); _v.y = Math.max(_v.y, 0.9);
    if (behindWall) _v.z = Math.min(_v.z, c.zc + HW + 0.6);
    return pos.copy(_v.applyMatrix4(F));
  };

  // ---------------- rendering ----------------
  P.cornerPlanes = function (F, c, phi) {
    const C = new THREE.Vector3(0, 0, c.zc).applyMatrix4(F);
    _q.setFromRotationMatrix(F);
    const fin = new THREE.Vector3(0, 0, -1).applyQuaternion(_q);
    const fout = new THREE.Vector3(-Math.sin(phi), 0, -Math.cos(phi)).applyQuaternion(_q);
    const nb = fin.clone().add(fout).normalize();
    const before = new THREE.Plane(nb.clone().negate(), nb.dot(C));
    const after = new THREE.Plane(nb.clone(), -nb.dot(C));
    const rin = new THREE.Vector3(1, 0, 0).applyQuaternion(_q);
    const side = phi > 0 ? new THREE.Plane(rin.clone().negate(), rin.dot(C)) : new THREE.Plane(rin.clone(), -rin.dot(C));
    return { before, after, side, C };
  };
  P.buildRegions = function () {
    const R = this.route; const out = [];
    if (!R || !this.p || this.state === 'idle') return [{ F: I4, planes: [], mask: ALL & ~(1 << LAYER.ACTOR) | 1, d: 0 }];
    const p = this.p;
    const maskFor = (k) => { const c = R.corners[k - 1]; return 1 | (c && c.kind === 'T' && c.choice ? 1 << LAYER[c.choice] : 0); };
    const startPlanes = (k, F) => {
      const c = R.corners[k - 1]; if (!c) return [];
      const Fp = this.frameOf(k - 1); if (!Fp) return [];
      const pl = this.cornerPlanes(Fp, c, phiOf(c)); return c.kind === 'T' ? [pl.after, pl.side] : [pl.after];
    };
    const region = (k, F, planes, mask, depth, d) => {
      const c = R.corners[k]; const pl = planes.slice();
      if (c && c.zc > p.z - 115) {
        if (c.kind === 'T' && !c.choice) {
          const a = this.cornerPlanes(F, c, H90), b = this.cornerPlanes(F, c, -H90);
          pl.push(a.before, b.before);
          if (depth > 0) {
            out.push({ F: frameAfter(F, c.zc, H90), planes: [a.after, a.side], mask: 1 | (1 << LAYER.L), d: d + 1, zHi: c.zc, zLo: -Infinity });
            out.push({ F: frameAfter(F, c.zc, -H90), planes: [b.after, b.side], mask: 1 | (1 << LAYER.R), d: d + 1, zHi: c.zc, zLo: -Infinity });
          }
        } else {
          const phi = phiOf(c); const cp = this.cornerPlanes(F, c, phi);
          pl.push(cp.before);
          if (depth > 0) region(k + 1, frameAfter(F, c.zc, phi), c.kind === 'T' ? [cp.after, cp.side] : [cp.after], 1 | (c.kind === 'T' ? 1 << LAYER[c.choice] : 0), depth - 1, d + 1);
        }
      }
      const prev = R.corners[k - 1];
      out.push({ F, planes: pl, mask, d, zHi: prev ? prev.zc : Infinity, zLo: c && c.zc > p.z - 115 ? c.zc : -Infinity });
    };
    const k = R.seg; const F = this.frameOf(k) || I4;
    region(k, F, startPlanes(k, F), maskFor(k), 2, 0);
    // the street you just left (and the other junction branch) while it is still in view
    const pc = R.corners[k - 1];
    if (pc && p.z - pc.zc > -45) {
      const Fp = this.frameOf(k - 1);
      if (Fp) {
        const pl = this.cornerPlanes(Fp, pc, phiOf(pc));
        const prevPlanes = startPlanes(k - 1, Fp);
        if (pc.kind === 'T') {
          const a = this.cornerPlanes(Fp, pc, H90), b = this.cornerPlanes(Fp, pc, -H90);
          const pz = R.corners[k - 2] ? R.corners[k - 2].zc : Infinity;
          out.push({ F: Fp, planes: prevPlanes.concat([a.before, b.before]), mask: maskFor(k - 1), d: -1, zHi: pz, zLo: pc.zc });
          const other = pc.choice === 'L' ? 'R' : 'L'; const o = other === 'L' ? a : b;
          out.push({ F: frameAfter(Fp, pc.zc, other === 'L' ? H90 : -H90), planes: [o.after, o.side], mask: 1 | (1 << LAYER[other]), d: -1, zHi: pc.zc, zLo: -Infinity });
        } else out.push({ F: Fp, planes: prevPlanes.concat([pl.before]), mask: maskFor(k - 1), d: -1, zHi: R.corners[k - 2] ? R.corners[k - 2].zc : Infinity, zLo: pc.zc });
      }
    }
    // far regions first, the street you are in last (keeps glows and see-through effects right)
    out.sort((a, b) => (b.d === 0 ? -1 : a.d === 0 ? 1 : b.d - a.d));
    return out;
  };
  // track-space z extent of each street piece, cached until it moves; pieces holding lights, very long
  // pieces and instanced batches are never skipped (hiding a light would change every material's shader)
  P.trackZBounds = function () {
    const out = this._zbOut || (this._zbOut = []); out.length = 0; const inv = _m4;
    for (const o of this.track.children) {
      const u = o.userData; if (u.noCull) continue;
      if (u._zbz !== o.position.z || !u._zb) {
        let light = false, inst = false; o.traverse((c) => { if (c.isLight) light = true; if (c.isInstancedMesh || c.isPoints) inst = true; });
        if (light || inst) { u.noCull = true; continue; }
        o.updateWorldMatrix(true, true); inv.copy(this.track.matrixWorld).invert();
        _box.setFromObject(o); if (_box.isEmpty()) { u._zb = null; u._zbz = o.position.z; continue; }
        _box.applyMatrix4(inv); u._zb = [_box.min.z, _box.max.z]; u._zbz = o.position.z;
      }
      if (u._zb && u._zb[1] - u._zb[0] < 160) out.push([o, u._zb[0], u._zb[1]]);
    }
    return out;
  };
  P.actorGroups = function () {
    const groups = new Map(); const R = this.route;
    const add = (obj, seg) => { if (!obj) return; if (!groups.has(seg)) groups.set(seg, []); groups.get(seg).push(obj); };
    const ps = R ? R.seg : 0;
    if (this.player) { add(this.player.root, ps); add(this.glow, ps); add(this.burstRing, ps); }
    for (const s of this.stalkers || []) if (!s.dead) { add(s.char.root, s.seg == null ? ps : s.seg); if (s.mark) add(s.mark, s.seg == null ? ps : s.seg); }
    for (const f of this.fronts || []) if (!f.dead) { add(f.root, f.seg == null ? ps : f.seg); if (f.lane) add(f.lane, f.seg == null ? ps : f.seg); }
    return groups;
  };
  P.markActor = function (obj) { if (obj) setLayer(obj, LAYER.ACTOR); };
  // draw the frame: sky once, then every street region with its own frame and clipping, then the characters
  P.renderWorld = function (renderer, target) {
    const scene = this.realScene, cam = this.camera, track = this.track;
    renderer.setRenderTarget(target || null);
    const bg = scene.background && scene.background.isColor ? scene.background : null;
    if (bg) renderer.setClearColor(bg, 1);
    renderer.clear();
    const ac = renderer.autoClear; renderer.autoClear = false;
    const camMask = cam.layers.mask; const sm = renderer.shadowMap; const smAuto = sm.autoUpdate;
    const sceneBg = scene.background; scene.background = null;
    // 1) sky (world space, follows the camera)
    track.visible = false; renderer.clippingPlanes = []; cam.layers.mask = 1; sm.autoUpdate = false;
    renderer.render(scene, cam);
    track.visible = true; const sky = this.world.skyGroup; if (sky) sky.visible = false;
    for (const o of this.realExtras || []) o.visible = false;
    // 2) street regions
    const regions = this.buildRegions();
    const zb = regions.length > 1 ? this.trackZBounds() : null; const hid = [];
    for (let i = 0; i < regions.length; i++) {
      const r = regions[i];
      track.matrix.copy(r.F); track.matrixWorldNeedsUpdate = true;
      renderer.clippingPlanes = r.planes; cam.layers.mask = r.mask;
      // each region only shows its own stretch of street (the clipping planes hide the rest anyway):
      // skip drawing the pieces that lie wholly outside it instead of drawing them and clipping every pixel
      if (zb && r.zHi != null) for (const [o, lo, hi] of zb) if (o.visible && (hi < r.zLo - CULL_M || lo > r.zHi + CULL_M)) { o.visible = false; hid.push(o); }
      if (i === regions.length - 1 && sm.enabled) sm.needsUpdate = true;
      renderer.render(scene, cam);
      for (const o of hid) o.visible = true; hid.length = 0;
    }
    // 3) characters, each in the street it is in (never clipped)
    renderer.clippingPlanes = []; cam.layers.mask = 1 << LAYER.ACTOR;
    const groups = this.p && this.state !== 'idle' ? this.actorGroups() : null;
    if (groups) {
      const all = [], was = new Map(); for (const l of groups.values()) all.push(...l);
      for (const o of all) was.set(o, o.visible);
      for (const [seg, list] of groups) {
        const F = this.frameOf(seg) || I4; track.matrix.copy(F); track.matrixWorldNeedsUpdate = true;
        for (const o of all) o.visible = false; for (const o of list) o.visible = was.get(o);
        renderer.render(scene, cam);
      }
      for (const o of all) o.visible = was.get(o);
    } else renderer.render(scene, cam);
    // restore
    if (sky) sky.visible = true; for (const o of this.realExtras || []) o.visible = true;
    const F = this.frameOf(this.route ? this.route.seg : 0) || I4; track.matrix.copy(F); track.matrixWorldNeedsUpdate = true;
    scene.background = sceneBg; cam.layers.mask = camMask; renderer.clippingPlanes = []; renderer.autoClear = ac; sm.autoUpdate = smAuto;
  };
}
