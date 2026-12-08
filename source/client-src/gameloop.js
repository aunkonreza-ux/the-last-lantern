// Endless modes: Pursuit -> Lantern Awakening -> Retaliation -> next cycle.
// Also: energy formations, pursuer types, new route patterns, temporary skills,
// Wishing Stars, raid fragments, the Nine Lanterns Race, and the raid boss.
import * as THREE from 'three';
import { TUNING as T, STAGES } from './config.js';
import { GLOW, makeObstacle } from './world.js';
import { haptics } from './haptics.js';
import { audio } from './audio.js';
import { decorateMonster } from './monsters.js';
import { save, persist } from './save.js';
import { SKILLS, skillDur, lv, P, addEmbers, unlockCos, equipped } from './progress.js';

const HW = T.streetHalfWidth;
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const RIVALS = ['Aoi', 'Ren', 'Tomo', 'Hana', 'Kaito', 'Mei', 'Sora', 'Yuki', 'Nao', 'Riku', 'Emi', 'Haru'];
export const RAID_BOSS = { id: 'colossus', name: 'THE HOLLOW COLOSSUS', hint: 'Survive, gather energy, then AWAKEN to hurt it. 8 allies are fighting with you.', hp: 3000, slamEvery: 4.4, ringSpeed: 9, ring: 'mix', tint: 0x7a5aff, height: 4.6, raid: true };
export const RELEASES = {
  focus:   { id: 'focus', name: 'FOCUSED STRIKE', share: 0.35, tip: 'one huge hit on the strongest target' },
  wave:    { id: 'wave', name: 'SPIRIT WAVE', share: 0.3, tip: 'hits everything ahead' },
  nova:    { id: 'nova', name: 'LANTERN NOVA', share: 0.5, tip: 'blast all around, clears hazards' },
  barrage: { id: 'barrage', name: 'RAPID BARRAGE', share: 0.2, tip: '5 quick bolts' },
};

function glyphTex(glyph, color) {
  const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d');
  const g = x.createRadialGradient(64, 64, 10, 64, 64, 62); g.addColorStop(0, 'rgba(255,255,255,.95)'); g.addColorStop(0.55, color); g.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = g; x.beginPath(); x.arc(64, 64, 62, 0, 7); x.fill();
  x.strokeStyle = '#fff'; x.lineWidth = 5; x.beginPath(); x.arc(64, 64, 44, 0, 7); x.stroke();
  x.fillStyle = '#1a0a2a'; x.font = 'bold 60px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(glyph, 64, 68);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
const texCache = {};

export function dressHero(ch) {
  const o = equipped('outfit'); if (!o || !o.tint) return;
  const t = new THREE.Color(o.tint);
  ch.root.traverse((m) => { if (m.isMesh && !m.userData.isOutline && m.material && m.material.color) { m.material = m.material.clone(); m.material.color.multiply(t); } });
}
export function lanternTint() { const l = equipped('lantern'); return l && l.color ? new THREE.Color(l.color) : null; }

// day/night timing (the escape phase is about a minute)
export const DAY = { escape: 60, perDay: 6, autoNight: 5 };

export function installLoop(Game) {
  const P_ = Game.prototype;

  P_.initLoop = function (variant) {
    this.variant = this.mode === 'survival' ? (variant || 'pursuit') : null;
    this.loopOn = !!this.variant;
    this.energy = 0; this.energyTotal = 0; this.bank = 0; this.chain = 0; this.chainT = 0; this.wake = 0; this.cycle = 1;
    this.awakened = false; this.awakeT = 0; this.wakeReady = false; this.intensity = 0; this.waveT = 0; this.breatherT = 4;
    this.gems = []; this.sPicks = []; this.heldSkill = null; this.activeSkills = {}; this.drops = [];
    this.stars = null; this.starsDone = 0; this.raidFound = false; this.eventCD = 25; this.collapses = []; this.gates = [];
    this.recovered = 0; this.avoided = 0; this.lastPatternZ = 0;
    this.trailCol = (equipped('trail') || {}).color || null; this.trailT = 0;
    if (this.variant === 'race') this.initRace();
    if (this.variant === 'raid') {
      this.stage = { ...STAGES[4], fragments: null, beats: null, boss: RAID_BOSS, pursuers: { stalker: { max: 3, every: 6 }, moth: { max: 1, every: 9 } } };
      this.world.build(this.stage); this.raidDmg = 0; this.allyDmg = 0; this.raidT = 0; this.allies = RIVALS.slice().sort(() => Math.random() - 0.5).slice(0, 8).map((n) => ({ n, dmg: 0, rate: rand(0.45, 1.25) }));
      this.raidSpawnT = 6;
    }
  };
  P_.cleanupLoop = function () {
    for (const g of this.gems || []) if (g.mesh) this.scene.remove(g.mesh);
    for (const s of this.sPicks || []) if (s.mesh) this.scene.remove(s.mesh);
    for (const d of this.drops || []) { this.scene.remove(d.mesh); this.scene.remove(d.marker); }
    for (const c of this.collapses || []) this.scene.remove(c.mesh);
    for (const g of this.gates || []) this.scene.remove(g.mesh);
    if (this.glideFx) this.glideFx.visible = false;
    this.gems = []; this.sPicks = []; this.drops = []; this.collapses = []; this.gates = [];
    this.awakeT = 0; this.ui.retaliation && this.ui.retaliation(null);
  };

  // ---------------- energy ----------------
  P_.energyMult = function () { return (1 + Math.min(2, this.chain / 12)) * (this.activeSkills.surge > 0 ? 2 : 1) * (this.status && this.status.daze > 0 ? 0.5 : 1); };
  P_.onEnergy = function (n, chainable = true) {
    if (!this.loopOn) return;
    if (chainable) { this.chain++; this.chainT = 0.9; }
    const v = n * this.energyMult(); this.energy += v; this.energyTotal += v;
    if (!this.awakened) this.wake += v * 0.18;
  };
  P_.spawnGem = function (kind, x, y, z) {
    const big = kind === 'crystal';
    const m = new THREE.Group();
    const core = new THREE.Mesh(big ? new THREE.OctahedronGeometry(0.42) : new THREE.IcosahedronGeometry(0.36), new THREE.MeshBasicMaterial({ color: big ? 0xff7ad8 : 0x7affff }));
    if (big) core.scale.set(0.8, 1.5, 0.8); m.add(core);
    const h = new THREE.Sprite(new THREE.SpriteMaterial({ map: GLOW.cyan, color: big ? 0xff7ad8 : 0x7affff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    h.scale.setScalar(big ? 3.2 : 2.4); m.add(h);
    m.position.set(x, y, z); this.scene.add(m);
    this.gems.push({ kind, mesh: m, x, y, z, v: big ? 15 : 5 });
  };
  P_.updateGems = function (dt) {
    const p = this.p; const mag = this.activeSkills.magnet > 0 ? 6 + lv('magnet') * 0.9 : 0;
    for (const g of this.gems) {
      if (g.dead) continue;
      g.mesh.rotation.y += dt * 2.5;
      if (mag && Math.hypot(g.x - p.x, g.z - p.z) < mag) { g.x += (p.x - g.x) * Math.min(1, dt * 8); g.z += (p.z - g.z) * Math.min(1, dt * 8); g.y += (p.y + 1 - g.y) * Math.min(1, dt * 8); }
      g.mesh.position.set(g.x, g.y + Math.sin(this.time * 3 + g.z) * 0.12, g.z);
      if (Math.abs(g.x - p.x) < 1.1 && Math.abs(g.z - p.z) < 1.1 && Math.abs(g.y - (p.y + 0.9)) < 1.3) {
        g.dead = true; this.scene.remove(g.mesh);
        if (g.kind === 'raid') { const d = P(); d.raid.keys++; persist(); this.raidKeyGot = true; this.ui.banner('RAID KEY FOUND', 'Open RAIDS on the home screen after this run'); audio.sfx('sfx_dawn', 0.8, 0.7); this.shards.burst(g.x, g.y, g.z, [0x9a6aff, 0xffffff], 30, 7); continue; }
        this.onEnergy(g.v, false);
        this.shards.burst(g.x, g.y, g.z, g.kind === 'crystal' ? [0xff7ad8, 0xffffff] : [0x7affff, 0xffffff], 16, 5);
        audio.sfx('sfx_orb', 0.9, g.kind === 'crystal' ? 0.6 : 0.85);
        this.ui.pop(`${g.kind === 'crystal' ? 'CRYSTAL' : 'CLUSTER'} +${Math.round(g.v * this.energyMult())}`, g.kind === 'crystal' ? 'gold' : 'cyan');
      } else if (g.z > p.z + 6) { g.dead = true; this.scene.remove(g.mesh); }
    }
    this.gems = this.gems.filter((g) => !g.dead);
  };

  // ---------------- route patterns (endless modes only) ----------------
  P_.loopPattern = function (z) {
    if (!this.loopOn || this.bossPhase && this.variant !== 'raid') return 0;
    // long set pieces must fit in the straight before the next corner (a collapse or barrier inside a turn is unfair)
    if (this.route) for (let k = 0; k <= 36; k += 4) if (this.routeBusy(z - k, 8, this.exitRoom ? this.exitRoom() : 6)) return 0;
    const lvl = Math.min(1, (this.cycle - 1) / 4 + this.intensity * 0.3);
    if (this.breatherT > 0) { // breathing room: an easy energy trail and nothing else
      const ph = rand(0, 6); for (let i = 0; i < 10; i++) this.orbs.spawn(Math.sin(ph + i * 0.4) * (HW - 1.2), 1, z - i * 2.2);
      return 26;
    }
    const r = Math.random();
    if (r < 0.16) { // split route: safe left/right with a trail, risky side holds a crystal behind obstacles
      const safe = Math.random() < 0.5 ? -1 : 1;
      for (let i = 0; i < 4; i++) { const o = makeObstacle('crates'); o.position.set(0, 0, z - i * 4.5); o.rotation.y = 0; this.scene.add(o); this.obstacles.push(o); }
      for (let i = 0; i < 8; i++) this.orbs.spawn(safe * 2.4, 1, z + 2 - i * 2.2);
      this.place(Math.random() < 0.5 ? 'gear' : 'lantern', -safe * 2.6, z - 4);
      this.spawnGem('crystal', -safe * 2.6, 1.1, z - 11);
      if (lvl > 0.3) this.place('low', 0, z - 20);
      return 34;
    }
    if (r < 0.3) { // collapsing street: cracks glow, then drop. Jump or be off it when it falls
      const jd = (this.runSpeed || 10) * 2 * T.jumpVelocity / T.gravity; // how far a plain jump carries you at this speed
      const len = Math.min(5 + lvl * 3, jd * 0.55); const mesh = new THREE.Mesh(new THREE.PlaneGeometry(HW * 2 + 0.4, len), new THREE.MeshBasicMaterial({ color: 0xff5a3a, transparent: true, opacity: 0.35, depthWrite: false }));
      mesh.rotation.x = -Math.PI / 2; mesh.position.set(0, 0.04, z - len / 2); this.scene.add(mesh);
      this.collapses.push({ mesh, z0: z, z1: z - len, state: 'warn' });
      for (let i = 0; i < 5; i++) this.orbs.spawn(0, 1.4 + Math.sin(i / 4 * Math.PI) * 1.5, z + 2 - i * (len + 4) / 4);
      return 24;
    }
    if (r < 0.44) { // moving magical barrier sliding across the street
      const mesh = new THREE.Group(); const w = 2.6;
      const bar = new THREE.Mesh(new THREE.BoxGeometry(w, 2.0, 0.3), new THREE.MeshBasicMaterial({ color: 0xc58bff, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false }));
      bar.position.y = 1; mesh.add(bar); mesh.position.set(0, 0, z); this.scene.add(mesh);
      this.gates.push({ mesh, z, w, ph: rand(0, 6), sp: 1.2 + lvl * 1.2 });
      this.spawnGem('cluster', rand(-HW + 1, HW - 1), 1.2, z - 3);
      return 22;
    }
    if (r < 0.56 && lvl > 0.15) { // narrow passage: walls leave one lane
      const lane = rand(-HW + 1.6, HW - 1.6);
      for (const s of [-1, 1]) { const x = lane + s * 2.4; if (Math.abs(x) < HW - 0.5) this.place('crates', x, z); if (Math.abs(lane + s * 3.6) < HW - 0.4) this.place('crates', lane + s * 3.6, z - 1); }
      for (let i = 0; i < 6; i++) this.orbs.spawn(lane, 1, z + 4 - i * 1.6);
      if (Math.random() < 0.5) this.spawnGem('cluster', lane, 1.2, z - 6);
      return 22;
    }
    if (r < 0.66) { // risky cluster right next to where a Hollow will be
      const x = rand(-HW + 1, HW - 1); this.spawnGem('cluster', x, 1.1, z); this.spawnGem('cluster', x, 2.6, z - 3);
      this.place(this.pick(this.stage.obstacles, true), x > 0 ? x - 2.2 : x + 2.2, z + 1);
      return 18;
    }
    return 0; // let the normal patterns run
  };
  P_.updateHazards = function (dt) {
    const p = this.p;
    for (const c of this.collapses) {
      const ahead = p.z - c.z0; // >0 when collapse is still ahead
      if (c.state === 'warn' && !c.told && ahead < (this.curSpeed || 10) * 1.3) { c.told = true; this.ui.warn && this.ui.warn('jump'); }
      if (c.state === 'warn') { c.mesh.material.opacity = 0.3 + Math.abs(Math.sin(this.time * 12)) * 0.4; if (ahead < (this.curSpeed || 10) * 0.25) { c.state = 'fall'; c.mesh.material.color.setHex(0x05020a); c.mesh.material.opacity = 0.95; this.addShake(0.3); audio.sfx('sfx_hit', 0.5, 0.5); this.shards.burst(p.x, 0.2, c.z0, [0x5a3a2a, 0x2a1a10], 18, 5); } }
      else if (c.state === 'fall') {
        if (p.z < c.z0 && p.z > c.z1 && p.y < 0.15 && !(this.activeSkills.glide > 0) && !c.hit) { c.hit = true; if (this.hitPlayer('collapse', this.diffId === 'story' || this.diffId === 'easy' ? 'minor' : 'hard')) { p.vy = T.jumpVelocity * 0.8; } }
        if (p.z < c.z1 - 1 && !c.hit && !c.ok) { c.ok = true; this.avoided++; this.addScore(150, 'LEAP!', 'cyan'); this.bumpCombo(2); }
      }
      if (c.z1 > p.z + 15) { c.dead = true; this.scene.remove(c.mesh); }
    }
    this.collapses = this.collapses.filter((c) => !c.dead);
    const sk = this.songK ? this.songK() * (this.activeSkills.slow > 0 ? 0.4 : 1) : 1;
    for (const g of this.gates) {
      g.ph += dt * g.sp * sk; const x = Math.sin(g.ph) * (HW - g.w / 2); g.mesh.position.x = x;
      if (!g.done && Math.abs(g.z - p.z) < 0.5) {
        g.done = true;
        if (Math.abs(x - p.x) < g.w / 2 + 0.3 && p.dashT <= 0 && this.dawnT <= 0 && !(this.activeSkills.glide > 0) && !(this.activeSkills.dash > 0)) this.hitPlayer('gate', this.diffId === 'hard' || this.diffId === 'nightmare' ? 'hard' : 'minor'); // a stumble on gentler levels, a crash on Hard and Nightmare
        else { this.avoided++; this.addScore(120, 'SLIPPED PAST', 'cyan'); }
      }
      if (g.z > p.z + 15) { g.dead = true; this.scene.remove(g.mesh); }
    }
    this.gates = this.gates.filter((g) => !g.dead);
    // ranged Hollows' ink shots
    for (const d of this.drops) {
      d.t -= dt * sk; d.mesh.position.y = Math.max(0.5, 0.5 + d.t / d.t0 * 9);
      d.marker.material.opacity = 0.35 + (1 - d.t / d.t0) * 0.6;
      if (d.t <= 0 && !d.done) { d.done = true; this.shards.burst(d.x, 0.4, d.z, [0x2a0a3a, 0xb07aff], 14, 5); if (Math.abs(d.x - p.x) < 1.0 && Math.abs(d.z - p.z) < 1.3 && !(this.activeSkills.glide > 0)) this.hitPlayer('ink'); }
      if (d.t < -0.25) { d.dead = true; this.scene.remove(d.mesh); this.scene.remove(d.marker); }
    }
    this.drops = this.drops.filter((d) => !d.dead);
  };
  P_.dropAt = function (x, z, t0, color = 0xb07aff) {
    const mesh = new THREE.Sprite(new THREE.SpriteMaterial({ map: GLOW.warm, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    mesh.scale.set(1.4, 1.4, 1); mesh.position.set(x, 9, z);
    const marker = new THREE.Mesh(new THREE.RingGeometry(0.7, 1.0, 24), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.6, depthWrite: false, side: THREE.DoubleSide }));
    marker.rotation.x = -Math.PI / 2; marker.position.set(x, 0.05, z);
    this.scene.add(mesh, marker); this.drops.push({ mesh, marker, x, z, t: t0, t0 });
  };

  // ---------------- pursuer types ----------------
  P_.stalkerKind = function () {
    const r = Math.random(), c = this.cycle || 1;
    if (!this.loopOn) return r < 0.25 && this.distance > 250 ? 'agile' : 'runner';
    if (r > 0.78) return 'agile';
    if (c >= 3 && r < 0.18) return 'elite';
    if (r < 0.3 + Math.min(0.1, c * 0.02)) return 'spitter';
    if (r < 0.5) return 'brute';
    return 'runner';
  };
  P_.dressStalker = function (s, kind) {
    s.kind = kind || this.stalkerKind(); s.spd = 1; s.armor = 0;
    const tint = (hex) => s.char.root.traverse((o) => { if (o.isMesh && !o.userData.isOutline && o.material && o.material.color) { o.material = o.material.clone(); o.material.color.multiply(new THREE.Color(hex)); } });
    if (s.kind === 'brute') { s.char.root.scale.setScalar(1.35); s.spd = 0.93; s.armor = 1; tint(0xff9a8a); }
    else if (s.kind === 'spitter') { s.spd = 0.95; s.fireT = rand(1.5, 3); tint(0xb0a0ff); }
    else if (s.kind === 'elite') { s.spd = 1.08; s.armor = 1; tint(0xffd070); const h = new THREE.Sprite(new THREE.SpriteMaterial({ map: GLOW.warm, color: 0xffc040, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })); h.scale.setScalar(2.4); h.position.y = 1.2; s.char.root.add(h); }
    else if (s.kind === 'agile') { s.char.root.scale.setScalar(0.92); s.spd = 1.02; tint(0x9affd0); }
    else s.spd = 1 + Math.min(0.06, (this.cycle || 1) * 0.015);
    decorateMonster(s);
    if (s.kind === 'elite' && s.name && this.state === 'run') this.ui.pop('ELITE: ' + s.name.toUpperCase(), 'gold');
  };
  P_.updateKinds = function (dt) {
    const p = this.p;
    for (const s of this.stalkers) {
      if (s.dead || s.state !== 'chase') continue;
      if (s.kind === 'spitter') {
        // ranged: hangs back and lobs ink where Suzu is heading
        if (s.z - p.z < 9) s.z += (this.runSpeed * 0.12) * dt;
        s.fireT -= dt * (this.songK ? this.songK() : 1);
        // it only fires at what it can see, aimed at where it last saw you (ai.js)
        if (s.fireT <= 0 && this.state === 'run' && !this.awakened && s.ai && s.ai.st === 'alert' && this.time - s.ai.seen < 0.5) { s.fireT = rand(2.2, 3.4) / (1 + this.intensity * 0.5); const lead = (this.curSpeed || 10) * 1.1; this.dropAt(clamp(s.ai.bx + s.ai.bvx * 0.8 + rand(-0.6, 0.6), -HW + 0.8, HW - 0.8), p.z - lead, 1.1); s.char.play('cast', 0.1, { once: true }); }
      } else if (s.kind === 'brute') {
        for (const o of this.obstacles) if (!o.userData.dead && Math.abs(o.position.z - s.z) < 1.2 && Math.abs(o.position.x - s.x) < o.userData.hx + 0.8) { this.breakObstacle(o, true); this.addShake(0.15); }
      }
    }
  };

  // ---------------- intensity, waves and the awakening gauge ----------------
  P_.wakeNeed = function () { return 100; };
  P_.updateLoop = function (dt) {
    if (!this.loopOn || this.state !== 'run') return;
    const p = this.p;
    if (this.chainT > 0) { this.chainT -= dt; if (this.chainT <= 0) this.chain = 0; }
    // pursuit intensity: surges with short breathers between them, rising each cycle
    if (this.breatherT > 0) this.breatherT -= dt;
    else { this.waveT += dt; this.intensity = clamp(0.2 + this.waveT / 30 + (this.cycle - 1) * 0.12, 0, 1.4); if (this.waveT > 26 + this.cycle * 2) { this.waveT = 0; this.breatherT = 5; this.ui.whisper('...a moment to breathe.'); } }
    for (const k of Object.keys(this.spawnTimers)) if (this.breatherT <= 0) this.spawnTimers[k] -= dt * this.intensity * 0.6; else this.spawnTimers[k] = Math.max(this.spawnTimers[k], 1.5);
    // awakening gauge: earned by surviving distance, energy and freeing Hollows
    if (!this.awakened) {
      // the day (escape) lasts about DAY.escape seconds, a little longer on later days
      this.wake += dt / (DAY.escape + (this.cycle - 1) * DAY.perDay) * 100;
      if (this.wake >= 100 && !this.wakeReady) { this.wakeReady = true; this.wake = 100; this.ui.banner('LANTERN AWAKENING READY', 'Tap AWAKEN to turn on them!'); this._tip = null; this._tipUntil = 0; this._tipGapUntil = 0; this.tip('awaken', 'Release Your Energy! Tap AWAKEN', 'dawn'); audio.sfx('sfx_dawn', 0.6, 1.3); }
      this.wake = Math.min(100, this.wake);
      // night falls on its own if you don't tap AWAKEN
      if (this.wakeReady) { this.readyT = (this.readyT || 0) + dt; if (this.readyT > DAY.autoNight && this.canAwaken()) { this.ui.banner('NIGHT FALLS', 'Your lantern wakes up!'); this.awaken(); } } else this.readyT = 0;
    }
    // temporary skills
    for (const k of Object.keys(this.activeSkills)) { if (this.activeSkills[k] > 0) { this.activeSkills[k] -= dt; if (this.activeSkills[k] <= 0) this.skillEnd(k); } }
    if (this.activeSkills.dash > 0) { p.dashT = Math.max(p.dashT, 0.1); }
    if (this.activeSkills.glide > 0) { p.y += (2.5 - p.y) * Math.min(1, dt * 6); p.vy = 0; if (this.glideFx) this.glideFx.position.set(p.x, p.y + 0.2, p.z); }
    this.updateGems(dt); this.updateHazards(dt); this.updateKinds(dt); this.updateSkillPicks(dt); this.updateStars(dt);
    // occasional events (only one at a time)
    this.eventCD -= dt;
    if (this.eventCD <= 0 && !this.stars && !this.awakened && this.breatherT <= 0 && !(this.danger && this.danger.on)) { // no bonus events while you are fighting to recover
      this.eventCD = rand(30, 45);
      if (this.distance > 300 && Math.random() < 0.5) this.startStars();
      else if (this.variant !== 'raid' && !this.raidFound && this.distance > 500 && Math.random() < 0.4) this.spawnRaidFragment();
    }
    // skill pickups
    this.skillT = (this.skillT == null ? 8 : this.skillT) - dt;
    if (this.skillT <= 0) { this.skillT = rand(11, 17) * (this.D ? this.D.pickups.skills : 1); const ids = Object.keys(SKILLS); this.spawnSkillPick(ids[Math.floor(Math.random() * ids.length)]); }
    if (this.trailCol && (this.trailT -= dt) <= 0) { this.trailT = 0.05; this.shards.burst(p.x, p.y + 0.3, p.z + 0.4, [this.trailCol], 1, 1); }
    if (this.variant === 'race') this.updateRace(dt);
    if (this.variant === 'raid') this.updateRaid(dt);
    if (this.awakened) this.updateAwake(dt);
  };

  // ---------------- Lantern Awakening + retaliation ----------------
  P_.canAwaken = function () { return this.loopOn && this.wakeReady && !this.awakened && this.state === 'run' && !this.sealed; };
  P_.awaken = function () {
    this.tipDone && this.tipDone('awaken');
    if (!this.canAwaken()) return false;
    this.wakeReady = false; this.awakened = true; this.bank = this.energy; this.energy = 0; this.timing = 0;
    this.ui.cutin(this.hero, 'LANTERN AWAKENING!'); haptics.fire('night'); this.anim && this.anim.event('dawn');
    this.state = 'cutin'; this.cutinT = T.cutinTime; this.timeScale = 0.06; this.awakenStart = true;
    audio.sfx('sfx_dawn', 1); this.player.play('cast', 0.1, { once: true, speed: 1.4 });
    return true;
  };
  // called from startDawn (reused Dawnbreak flow): stretch it and add the retaliation panel
  P_.onDawnStart = function () {
    if (!this.awakenStart) return;
    this.awakenStart = false; this.dawnT = (9 + Math.min(3, this.bank / 120)) * (this.D ? this.D.night : 1); this.awakeT = this.dawnT;
    // more Hollows to turn on: they spawn ahead and flee
    const n = 2 + Math.min(4, this.cycle);
    for (let i = 0; i < n; i++) { this.spawnStalker(true); const s = this.stalkers[this.stalkers.length - 1]; s.state = 'flee'; s.z = this.p.z - Math.min(14 + i * 6, Math.max(6, this.roomAhead() - 2 - i)); s.x = rand(-HW + 1, HW - 1); s.char.play('run', 0.1, { speed: 1.4 }); }
    this.ui.retaliation(this);
    this._tip = null; this._tipUntil = 0; this._tipGapUntil = 0; this.tip('release', 'Tap a Power When the Ring Turns Green', 'orb');
  };
  P_.updateAwake = function (dt) {
    this.timing = (this.timing + dt * 1.4) % 1; // the pulsing ring: tap when it is full for a PERFECT
    if (this.dawnT <= 0) this.endAwake();
  };
  P_.release = function (id) {
    this.tipDone && this.tipDone('release');
    const R = RELEASES[id]; if (!this.awakened || !R || this.state !== 'run') return false;
    if (this.bank < 4) { this.ui.pop('No energy left', 'bad'); return false; }
    const spent = Math.max(4, this.bank * R.share); this.bank -= spent;
    // timing ring (driven by game time, so frame drops don't change it): full = PERFECT, most of the way = GOOD
    const perfect = this.timing > 0.82 || this.timing < 0.06; const good = !perfect && this.timing > 0.55;
    const k = perfect ? 1.5 : good ? 1 : 0.6;
    this.ui.pop(perfect ? 'PERFECT! ×1.5' : good ? 'GOOD' : 'MISS · weak hit', perfect ? 'gold' : good ? 'cyan' : 'bad');
    const p = this.p; const targets = this.retTargets();
    const hit = (t, dmg) => this.retHit(t, dmg);
    this.player.play(id === 'barrage' ? 'throw' : id === 'focus' ? 'slash' : 'cast', 0.05, { once: true, speed: 1.8 });
    if (id === 'focus') {
      const t = targets.sort((a, b) => b.w - a.w)[0];
      if (t) { this.trail(new THREE.Vector3(p.x, p.y + 1.3, p.z), new THREE.Vector3(t.x, t.y, t.z), 0xffe08a, 0.4); hit(t, spent * 3.0 * k); }
      this.ui.slashFx(); this.addShake(0.6); audio.sfx('sfx_burst', 1, 0.7);
    } else if (id === 'wave') {
      const ring = new THREE.Mesh(new THREE.RingGeometry(1.5, 2.2, 40, 1, Math.PI * 0.1, Math.PI * 0.8), new THREE.MeshBasicMaterial({ color: 0x9ff6ff, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }));
      ring.rotation.x = -Math.PI / 2; ring.position.set(p.x, 1, p.z - 2); this.scene.add(ring); this.projectiles.push({ mesh: ring, t: 0.5, life: 0.5, fade: true, grow: 10 });
      for (const t of targets) if (t.z < p.z + 1 && t.z > p.z - 34) hit(t, spent * 1.2 * k);
      audio.sfx('sfx_burst', 0.9, 1.1); this.addShake(0.4);
    } else if (id === 'nova') {
      this.burstRing.position.set(p.x, 0.3, p.z); this.burstT = 0.5; this.burstR = 16; this.ui.flash('white'); this.ui.impact();
      for (const t of targets) if (Math.hypot(t.x - p.x, t.z - p.z) < 16 + (t.kind === 'b' ? 4 : 0)) hit(t, spent * 1.0 * k);
      for (const o of this.obstacles) if (!o.userData.dead && Math.abs(o.position.z - p.z) < 16) this.breakObstacle(o);
      for (const d of this.drops) d.t = Math.max(d.t, 5); for (const r of this.rings) { r.dead = true; this.scene.remove(r.mesh); }
      audio.sfx('sfx_dawn', 1, 0.8); this.addShake(0.8);
    } else if (id === 'barrage') {
      const ts = targets.sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z));
      for (let i = 0; i < 5; i++) {
        const t = ts[i % Math.max(1, ts.length)];
        setTimeout(() => { if (!this.awakened && i > 0) return; const to = t ? new THREE.Vector3(t.x, t.y, t.z) : new THREE.Vector3(this.p.x + rand(-3, 3), 1.5, this.p.z - 25); this.trail(new THREE.Vector3(this.p.x, this.p.y + 1.3, this.p.z), to, 0xc58bff, 0.25); if (t && !t.o.dead) hit(t, spent * 0.36 * k); audio.sfx('sfx_dash', 0.5, 1.8 + i * 0.1); }, i * 110);
      }
    }
    this.ui.retaliation(this);
    return true;
  };
  P_.retTargets = function () {
    const L = [];
    for (const s of this.stalkers) if (!s.dead) L.push({ kind: 's', o: s, x: s.x, y: 1, z: s.z, w: s.kind === 'elite' ? 3 : s.kind === 'brute' ? 2 : 1 });
    for (const m of this.moths) if (!m.dead) L.push({ kind: 'm', o: m, x: m.x, y: m.y, z: m.z, w: 1 });
    for (const l of this.lanterns) if (!l.dead) L.push({ kind: 'l', o: l, x: l.x, y: l.y, z: l.z, w: 1 });
    if (this.boss && !(this.boss.walk > 0)) L.push({ kind: 'b', o: this.boss, x: this.boss.x, y: 2.6, z: this.boss.z, w: 10 });
    return L;
  };
  P_.retHit = function (t, dmg) {
    this.shards.burst(t.x, t.y, t.z, [0xffffff, 0xffd070, 0x9ff6ff], 14, 6);
    if (t.kind === 's') { if (t.o.armor > 0 && dmg < 30) { t.o.armor--; t.o.state = 'stun'; t.o.t = 1; this.ui.pop('ARMOR BROKEN', 'cyan'); } else this.shatterStalker(t.o); }
    else if (t.kind === 'm') this.burnMoth(t.o);
    else if (t.kind === 'l') this.freeLantern(t.o);
    else if (t.kind === 'b') this.damageBoss(dmg);
  };
  P_.damageBoss = function (dmg) {
    const b = this.boss; if (!b) return;
    if (this.variant === 'raid') {
      dmg = Math.round(dmg); this.raidDmg += dmg; this.ui.pop(`-${dmg}`, 'gold'); b.stagger = Math.max(b.stagger, 0.6);
      b.char.play('hit', 0.04, { once: true }); this.ui.impact(); this.raidCheck();
    } else this.staggerBoss(1.2);
  };
  P_.endAwake = function () {
    this.awakened = false; this.awakeT = 0;
    const left = Math.round(this.bank); if (left > 0) this.addScore(left * 10, 'UNSPENT ENERGY', 'gold');
    this.bank = 0; this.cycle++; this.wake = 0; this.breatherT = 5; this.waveT = 0;
    this.ui.retaliation(null); this.ui.banner('CYCLE ' + this.cycle, 'They are coming back, faster.');
  };

  // ---------------- temporary skill pickups ----------------
  P_.spawnSkillPick = function (id) {
    const S = SKILLS[id]; const tx = texCache[id] || (texCache[id] = glyphTex(S.glyph, S.color));
    const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: tx, transparent: true, depthWrite: false })); m.scale.setScalar(1.5);
    const x = rand(-HW + 1.2, HW - 1.2), z = this.p.z - T.spawnAhead + 4; m.position.set(x, 1.3, z); this.scene.add(m);
    this.sPicks.push({ id, mesh: m, x, z });
  };
  P_.updateSkillPicks = function () {
    const p = this.p;
    for (const s of this.sPicks) {
      if (s.dead) continue; s.mesh.position.y = 1.3 + Math.sin(this.time * 3 + s.z) * 0.15;
      if (Math.abs(s.x - p.x) < 1.2 && Math.abs(s.z - p.z) < 1.2) { s.dead = true; this.scene.remove(s.mesh); this.gotSkill(s.id); }
      else if (s.z > p.z + 6) { s.dead = true; this.scene.remove(s.mesh); }
    }
    this.sPicks = this.sPicks.filter((s) => !s.dead);
  };
  P_.gotSkill = function (id) {
    const S = SKILLS[id]; audio.sfx('sfx_orb', 1, 1.2);
    if (S.instant) { this.activateSkill(id); return; }
    this.heldSkill = id; this.ui.pop(`${S.name}: tap the skill button`, 'cyan'); this.ui.skillSlot(this);
  };
  P_.useHeldSkill = function () { if (!this.heldSkill || this.state !== 'run' || this.sealed) return false; const id = this.heldSkill; this.heldSkill = null; this.activateSkill(id); this.ui.skillSlot(this); return true; };
  P_.activateSkill = function (id) {
    const d = skillDur(id); this.activeSkills[id] = d; const S = SKILLS[id];
    this.ui.pop(S.name.toUpperCase(), 'gold');
    if (id === 'shield') { this.shieldT = d; this.shield.visible = true; this.shieldHits = lv('shield') >= 3 ? 2 : 1; }
    if (id === 'slow') this.songT = Math.max(this.songT, d);
    if (id === 'dash') { this.ui.speedLines(d); audio.sfx('sfx_dash', 0.9); }
    if (id === 'glide') { if (!this.glideFx) { this.glideFx = new THREE.Sprite(new THREE.SpriteMaterial({ map: GLOW.warm, color: 0xffd27a, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })); this.glideFx.scale.set(3, 1.2, 1); } this.glideFx.visible = true; this.scene.add(this.glideFx); }
  };
  P_.skillEnd = function (id) {
    delete this.activeSkills[id]; this.ui.pop(SKILLS[id].name + ' faded', '');
    if (id === 'glide') { if (this.glideFx) this.glideFx.visible = false; this.p.vy = -2; }
  };

  // ---------------- Wishing Stars (collect all five) ----------------
  P_.startStars = function () {
    this.stars = { got: 0, list: [] }; this.ui.banner('WISHING STARS', 'Catch all 5 stars for a rare reward!'); audio.sfx('sfx_dawn', 0.7, 1.6); this.ui.flash('white');
    const p = this.p;
    for (let i = 0; i < 5; i++) {
      const z = p.z - 70 - i * 70, hard = i >= 2;
      const x = rand(-HW + 1, HW - 1), y = hard && i % 2 ? 2.7 : 1.2;
      const g = new THREE.Group(); const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.38), new THREE.MeshBasicMaterial({ color: 0xfff3a0 })); g.add(core);
      const h = new THREE.Sprite(new THREE.SpriteMaterial({ map: GLOW.warm, color: 0xfff0a0, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })); h.scale.setScalar(3.4); g.add(h);
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.3, 10, 8, 1, true), new THREE.MeshBasicMaterial({ color: 0xfff3a0, transparent: true, opacity: 0.3, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide })); beam.position.y = 5; g.add(beam);
      g.position.set(x, y, z); this.scene.add(g); this.stars.list.push({ g, x, y, z });
      if (hard) this.place(this.pick(this.stage.obstacles, true), x + (x > 0 ? -2.2 : 2.2), z + 1.5);
    }
    this.ui.stars(this.stars);
  };
  P_.updateStars = function () {
    const st = this.stars; if (!st) return; const p = this.p;
    for (const s of st.list) {
      if (s.done) continue; s.g.rotation.y += 0.05;
      if (Math.abs(s.x - p.x) < 1.1 && Math.abs(s.z - p.z) < 1.1 && Math.abs(s.y - (p.y + 0.9)) < 1.2) {
        s.done = true; this.scene.remove(s.g); st.got++; audio.sfx('sfx_dawn', 0.6, 1.4 + st.got * 0.1);
        this.shards.burst(s.x, s.y, s.z, [0xfff3a0, 0xffffff], 22, 6); this.ui.stars(st);
        if (st.got === 5) this.starsWin();
      } else if (s.z > p.z + 3) { // missed one: the wish is lost (nothing else is taken away)
        for (const o of st.list) if (!o.done) this.scene.remove(o.g);
        this.stars = null; this.ui.stars(null); this.ui.banner('WISH LOST', 'You missed a star. Your other rewards are safe.'); return;
      }
    }
  };
  P_.starsWin = function () {
    this.stars = null; this.starsDone++; this.ui.stars(null);
    const d = P(); d.tokens += 3; addEmbers(60);
    const cos = unlockCos('l_star') ? ' + Wishing Star Lantern' : '';
    persist(); this.ui.flash('white'); this.ui.wishReward('All 5 stars!', `3 costume tokens, 60 embers${cos}`); this.addScore(5000, 'WISH GRANTED', 'gold');
  };
  P_.spawnRaidFragment = function () {
    this.raidFound = true; const z = this.p.z - 90, x = rand(-HW + 1, HW - 1);
    const g = new THREE.Group(); const c = new THREE.Mesh(new THREE.TetrahedronGeometry(0.5), new THREE.MeshBasicMaterial({ color: 0x9a6aff })); g.add(c);
    const h = new THREE.Sprite(new THREE.SpriteMaterial({ map: GLOW.cyan, color: 0x9a6aff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })); h.scale.setScalar(3.6); g.add(h);
    g.position.set(x, 1.3, z); this.scene.add(g);
    this.gems.push({ kind: 'raid', mesh: g, x, y: 1.3, z, v: 0 });
    this.ui.banner('RAID FRAGMENT AHEAD', 'Grab it to unlock a raid boss');
  };

  // ---------------- Nine Lanterns Race ----------------
  P_.initRace = function () {
    const best = Math.max(700, P().race.best || 0);
    const names = RIVALS.slice().sort(() => Math.random() - 0.5).slice(0, 8);
    this.rivals = names.map((n, i) => { const skill = rand(0.45, 1.35) * (0.8 + i * 0.05); return { n, d: 0, end: Math.round(best * skill * rand(0.85, 1.15)), spd: rand(0.96, 1.04), out: false }; });
  };
  P_.updateRace = function (dt) {
    for (const r of this.rivals) { if (r.out) continue; r.d += (this.curSpeed || 10) * r.spd * dt; if (r.d >= r.end) { r.d = r.end; r.out = true; this.ui.pop(`${r.n} is out at ${r.end} m`, ''); } }
  };
  P_.raceRank = function () { const me = this.distance; return 1 + this.rivals.filter((r) => r.d > me).length; };

  // ---------------- raid ----------------
  P_.updateRaid = function (dt) {
    this.raidT += dt;
    if (!this.boss && !this.raidOver) { this.raidSpawnT -= dt; if (this.raidSpawnT <= 0) { this.bossPhase = true; this.spawnBoss(); this.bossPhase = true; } return; }
    if (!this.boss) return;
    // allies chip in over time (their attacks arrive in bursts)
    this.allyTick = (this.allyTick || 3) - dt;
    if (this.allyTick <= 0) { this.allyTick = rand(3, 5); const a = this.allies[Math.floor(Math.random() * this.allies.length)]; const dmg = Math.round(RAID_BOSS.hp * 0.0105 * a.rate * rand(0.7, 1.3) * 4); a.dmg += dmg; this.allyDmg += dmg; this.ui.pop(`${a.n} hits for ${dmg}`, 'cyan'); this.raidCheck(); }
    // in the second half it starts raining ink
    const hpK = 1 - (this.raidDmg + this.allyDmg) / RAID_BOSS.hp;
    if (hpK < 0.5 && !this.awakened) { this.raidRainT = (this.raidRainT || 2) - dt; if (this.raidRainT <= 0) { this.raidRainT = rand(1.6, 2.4); this.dropAt(clamp(this.p.x + rand(-1.5, 1.5), -HW + 0.8, HW - 0.8), this.p.z - (this.curSpeed || 10) * 1.1, 1.1, 0xff5a8a); } }
    if (this.raidT > 210 && !this.raidOver) { this.raidOver = 'escaped'; this.ui.banner('THE COLOSSUS RETREATS', 'Time is up'); setTimeout(() => this.state === 'run' && this.clear(), 1200); }
  };
  P_.raidCheck = function () {
    const tot = this.raidDmg + this.allyDmg; const b = this.boss; if (!b) return;
    this.ui.bossBar(Math.max(0, RAID_BOSS.hp - tot), RAID_BOSS.hp);
    if (tot >= RAID_BOSS.hp && !this.raidOver) {
      this.raidOver = 'won'; this.defeatAnim(b); this.shards.burst(b.x, 2, b.z, [0xffffff, 0x9a6aff, 0xffd070], 90, 12); this.boss = null; this.bossPhase = false;
      this.ui.flash('white'); this.ui.banner('COLOSSUS DEFEATED', 'You and your 8 allies freed it'); this.addScore(10000, 'RAID CLEAR', 'gold');
      setTimeout(() => this.state === 'run' && this.clear(), 1800);
    }
  };

  // ---------------- end of run: rewards ----------------
  P_.loopRewards = function (r) {
    const d = P(); const lines = [];
    let embers = Math.floor(this.distance / 40) + (this.freed || 0);
    if (this.loopOn) embers += (this.cycle - 1) * 8 + Math.floor(this.energyTotal / 25);
    if (r.cleared && this.mode === 'stage') embers += 20;
    if (this.variant === 'race') {
      const rank = this.raceRank(); r.raceRank = rank; r.rivals = this.rivals.map((x) => ({ n: x.n, d: Math.round(x.d) }));
      const tok = rank === 1 ? 3 : rank <= 3 ? 2 : rank <= 6 ? 1 : 0; d.tokens += tok; embers += (10 - rank) * 4;
      if (rank === 1) { d.race.wins++; if (unlockCos('o_gold')) lines.push('Unlocked: Festival Gold Coat'); }
      if (rank <= 3) embers += 15;
      d.race.best = Math.max(d.race.best, Math.round(this.distance)); d.race.bestRank = d.race.bestRank ? Math.min(d.race.bestRank, rank) : rank;
      lines.push(`Race place: ${rank} of 9` + (tok ? ` · +${tok} costume token${tok > 1 ? 's' : ''}` : ''));
    }
    if (this.variant === 'raid') {
      const tot = this.raidDmg + this.allyDmg; r.raid = { you: this.raidDmg, allies: this.allies.map((a) => ({ n: a.n, dmg: a.dmg })), won: this.raidOver === 'won' };
      d.raid.best = Math.max(d.raid.best, this.raidDmg);
      if (r.raid.won) { d.raid.wins++; d.tokens += 4; embers += 60; lines.push('Raid cleared: +4 costume tokens'); if (unlockCos('l_colossus')) lines.push('Unlocked: Colossus Ember Lantern'); }
      else { embers += Math.floor(this.raidDmg / 40); lines.push(`Raid: ${Math.round(tot / RAID_BOSS.hp * 100)}% of its strength broken. Try again with your next raid key.`); }
    }
    if (this.variant === 'pursuit' && this.distance >= 2000 && unlockCos('t_petal')) lines.push('Unlocked: Petal Trail');
    for (const g of this.gems) { /* nothing: unclaimed gems are simply gone */ }
    if (this.raidKeyGot) lines.push('Raid key found! Open RAIDS on the home screen.');
    if (this.starsDone) lines.push(`Wishing Stars completed: ${this.starsDone}`);
    const dm = this.D ? Math.max(0.6, this.D.mult) : 1; embers = Math.round(embers * dm); // difficulty reward multiplier (Story/Easy still progress)
    d.embers += embers; persist();
    lines.unshift(`+${embers} Lantern Embers (you have ${d.embers})`);
    r.loop = this.loopOn ? { cycles: this.cycle - 1, energy: Math.round(this.energyTotal), avoided: this.avoided, time: Math.round(this.time) } : null;
    r.extra = lines;
  };
}
