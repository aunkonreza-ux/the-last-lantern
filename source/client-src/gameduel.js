// The Clock Keeper in the runner: draws and wires the pure duel rules in duel.js.
// Its sweeps glow on the road before they land. STRIKE just before impact parries; leaving the
// lane at the last moment is a perfect dodge. Both fill the stagger meter; when it breaks the
// clock face opens and a strike on it takes an hour off the clock. Dawnbreak also cracks it.
import * as THREE from 'three';
import { TUNING as T } from './config.js';
import { audio } from './audio.js';
import { haptics } from './haptics.js';
import { makeDuel, stepDuel, hitKeeper, crack, press, KEEPER, phaseOf } from './duel.js';

const HW = T.streetHalfWidth;
const LANE_LEN = 12;

function makeFace() {
  const g = new THREE.Group();
  const mat = (c, o = 1) => new THREE.MeshBasicMaterial({ color: c, transparent: o < 1, opacity: o, side: THREE.DoubleSide, depthWrite: o === 1 });
  const disc = new THREE.Mesh(new THREE.CircleGeometry(0.9, 40), mat(0xf3e2b8)); g.add(disc);
  const rim = new THREE.Mesh(new THREE.RingGeometry(0.88, 1.04, 40), mat(0x8a6a2a)); rim.position.z = 0.01; g.add(rim);
  for (let i = 0; i < 12; i++) {
    const t = new THREE.Mesh(new THREE.PlaneGeometry(0.05, i % 3 ? 0.1 : 0.2), mat(0x3a2a18));
    const a = i / 12 * Math.PI * 2; t.position.set(Math.sin(a) * 0.74, Math.cos(a) * 0.74, 0.015); t.rotation.z = -a; g.add(t);
  }
  const hand = (len, wid) => { const h = new THREE.Group(); const m = new THREE.Mesh(new THREE.PlaneGeometry(wid, len), mat(0x1a1008)); m.position.y = len / 2; m.position.z = 0.02; h.add(m); g.add(h); return h; };
  g.userData.hour = hand(0.45, 0.07); g.userData.min = hand(0.7, 0.045);
  g.userData.hour.rotation.z = -(6 + 17 / 60) / 12 * Math.PI * 2; g.userData.min.rotation.z = -17 / 60 * Math.PI * 2; // 6:17
  const glow = new THREE.Mesh(new THREE.RingGeometry(1.05, 1.5, 40), new THREE.MeshBasicMaterial({ color: 0xffd070, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
  g.add(glow); g.userData.glow = glow;
  // cracks: one per hour struck
  g.userData.cracks = [0, 1, 2].map((i) => { const c = new THREE.Mesh(new THREE.PlaneGeometry(0.05, 0.9), mat(0x2a1a10)); c.position.z = 0.03; c.rotation.z = 0.6 + i * 2.1; c.visible = false; g.add(c); return c; });
  return g;
}

export function installDuel(Game) {
  const P = Game.prototype;
  P.spawnDuel = function (b) {
    const B = this.stage.boss;
    b.duel = makeDuel(this.diffId, { ...KEEPER, hp: B.hp, roadW: HW });
    b.face = makeFace(); this.scene.add(b.face);
    b.lanes = []; b.slamT = 9;
    this.ui.bossStagger && this.ui.bossStagger(0, false);
  };
  P.cleanupDuel = function (b) {
    if (!b || !b.duel) return;
    if (b.face) this.scene.remove(b.face);
    for (const l of b.lanes || []) this.scene.remove(l.mesh);
    b.lanes = []; this.ui.bossStagger && this.ui.bossStagger(null);
  };
  P.laneMesh = function (z) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1, LANE_LEN), new THREE.MeshBasicMaterial({ color: 0xff5a3a, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
    m.rotation.x = -Math.PI / 2; m.scale.x = z.w; m.position.set(z.x, 0.06, 0); this.scene.add(m); return m;
  };
  P.updateDuel = function (b, dt, speed) {
    const p = this.p, d = b.duel;
    // it backs down the road ahead of you, facing you, off to one side: in reach of a strike
    const reel = d.state === 'reel';
    const target = p.z - (reel ? 7 : 4.6); b.z -= speed * dt; b.z += (target - b.z) * Math.min(1, dt * 1.4);
    const side = p.x > 0 ? -1 : 1; b.x += (side * 2.2 - b.x) * Math.min(1, dt * 1.3);
    b.char.root.rotation.y = Math.PI;
    let ev = [];
    if (this.state === 'run' && !this.cine) ev = stepDuel(d, { x: p.x, time: this.time, safe: p.dashT > 0 || p.iframe > 0 || this.dawnT > 0 }, dt * this.songK());
    for (const e of ev) this.duelEvent(b, e);
    b.slamT = d.atk ? d.atk.at - this.time : 9; // drives the rear-up in BossAnimator
    // telegraph lanes ride along with the player and brighten as impact nears
    for (const l of b.lanes) {
      l.mesh.position.z = p.z - LANE_LEN * 0.4;
      if (l.flash > 0) { l.flash -= dt; l.mesh.material.color.setHex(0xfff2c0); l.mesh.material.opacity = Math.max(0, l.flash / 0.25) * 0.9; if (l.flash <= 0) l.dead = true; }
      else if (d.atk) { const k = 1 - Math.max(0, d.atk.at - this.time) / Math.max(0.01, d.atk.at - d.atk.t0); l.mesh.material.opacity = 0.18 + k * 0.5 + (k > 0.7 ? Math.sin(this.time * 40) * 0.12 : 0); }
      if (l.dead) this.scene.remove(l.mesh);
    }
    b.lanes = b.lanes.filter((l) => !l.dead);
    // the face floats above its shoulders; it glows while open
    const f = b.face; if (f) {
      const h = (this.stage.boss.height || 3.4) + 0.9;
      f.position.set(b.x, h + Math.sin(this.time * 2) * 0.08, b.z + 0.2);
      const open = d.state === 'broken';
      f.userData.glow.material.opacity += ((open ? 0.85 + Math.sin(this.time * 9) * 0.15 : d.meter / 100 * 0.35) - f.userData.glow.material.opacity) * Math.min(1, dt * 8);
      f.scale.setScalar(open ? 0.95 : 0.75);
      f.userData.min.rotation.z -= dt * (open ? 0 : 0.4 + phaseOf(d) * 0.5) * (d.atk ? 4 : 1);
    }
    this.ui.bossStagger && this.ui.bossStagger(d.meter / 100, d.state === 'broken');
  };
  P.duelEvent = function (b, e) {
    const p = this.p;
    if (e.type === 'wind') {
      for (const l of b.lanes) l.dead = true;
      for (const z of e.zones) b.lanes.push({ mesh: this.laneMesh(z), flash: 0 });
      b.char.play('slam', 0.1, { once: true, speed: 1.1 / Math.max(0.5, e.wind) }); b.anim && b.anim.event('slam');
      audio.sfx('sfx_orb', 0.5, 0.55); if (!this.sty) haptics.fire('counter');
      return;
    }
    if (e.type === 'parry' || e.type === 'perfect' || e.type === 'dodge' || e.type === 'hit') {
      for (const l of b.lanes) l.flash = 0.25;
      this.addShake(0.35); audio.sfx('sfx_hit', 0.6, 0.55);
      for (const z of e.zones || []) this.shards.burst(z.x, 0.4, p.z, [0xfff2c0, 0xffb040], 10, 5);
    }
    if (e.type === 'hit') { this.hitPlayer('keeper'); return; }
    if (e.type === 'parry') {
      this.addScore(600, 'PARRY!', 'gold'); this.bumpCombo(2); this.slowT = Math.max(this.slowT, 0.25); haptics.fire('counter');
      audio.sfx('sfx_burst', 0.7, 1.6); this.shards.burst(p.x, 1.2, p.z + 0.6, [0xffffff, 0xffd070], 24, 8); this.ui.flash && this.ui.flash('cyan');
      b.char.play('hit', 0.04, { once: true, speed: 1.6 }); b.anim && b.anim.event('hit');
      this.anim && this.anim.event('strike', { step: 3, fin: true });
    } else if (e.type === 'perfect') {
      this.addScore(400, 'PERFECT DODGE', 'cyan'); this.bumpCombo(2); this.slowT = Math.max(this.slowT, 0.4); this.meter = Math.min(100, this.meter + 6);
      audio.sfx('sfx_near', 0.9, 1.2); haptics.fire('counter'); this.ui.speedLines && this.ui.speedLines(0.4);
    } else if (e.type === 'dodge') { this.nearMisses++; this.bumpCombo(1); this.addScore(T.nearMissScore, 'DODGE', ''); }
    else if (e.type === 'break') {
      for (const l of b.lanes) l.dead = true;
      this.ui.banner('THE FACE IS OPEN', 'Strike the clock now!'); audio.sfx('sfx_dawn', 0.6, 1.4); this.addShake(0.5);
      b.char.play('hit', 0.05, { once: true, speed: 0.7 }); b.anim && b.anim.event('hit', { heavy: true });
    } else if (e.type === 'clang') { if (this.time - (b.clangAt || -9) > 0.6) { b.clangAt = this.time; this.ui.pop('CLANG: wait for its swing', ''); audio.sfx('sfx_hit', 0.3, 2.2); } }
    else if (e.type === 'mend') { this.ui.pop('IT CLOSED', 'bad'); audio.sfx('sfx_hiss', 0.5, 0.8); }
    else if (e.type === 'crack' || e.type === 'defeat') this.keeperCracked(b, e);
  };
  // STRIKE pressed: remember when, for parries (the swing itself runs as usual)
  P.duelPress = function () { const b = this.boss; if (b && b.duel) press(b.duel, this.time); };
  // a swing reached the Keeper
  P.duelHit = function (b, heavy) { for (const e of hitKeeper(b.duel, heavy)) this.duelEvent(b, e); };
  // Dawnbreak: always cracks the face, open or not (the Story-safe way through)
  P.duelDawn = function (b) { for (const e of crack(b.duel)) this.duelEvent(b, e); };
  P.keeperCracked = function (b, e) {
    const B = this.stage.boss, d = b.duel; b.hp = d.hp;
    for (const l of b.lanes) l.dead = true;
    if (b.face) { b.face.userData.cracks.forEach((c, i) => { c.visible = i < d.stats.crack; }); }
    this.ui.bossBar(Math.max(0, b.hp), B.hp); this.addScore(2000, 'HOUR STRUCK!', 'gold'); this.ui.impact(); this.ui.flash('white');
    this.shards.burst(b.x, (B.height || 3.4) + 0.9, b.z, [0xffffff, 0xfff2c0, 0xc8a060], 40, 9);
    b.char.play('hit', 0.05, { once: true }); b.anim && b.anim.event('hit', { heavy: true }); audio.sfx('sfx_dawn', 0.8, 0.9);
    if (e.type === 'crack') { if (B.phases) this.enterPhase(B.hp - b.hp); return; }
    // the last hour: the clock stops fighting and lets go
    this.defeatAnim(b); this.cleanupDuel(b); this.boss = null;
    this.addScore(5000, 'TIME MOVES AGAIN', 'gold');
    if (B.cracks) { const last = B.cracks[B.cracks.length - 1]; this.ui.caption(last[0], last[1]); }
    this.after(0.9, () => this.state === 'run' && this.clear());
  };
}
