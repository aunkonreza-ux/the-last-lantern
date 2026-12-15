import * as THREE from 'three';
import { applyDifficulty, diffOf, DIFF_ORDER } from './difficulty.js';
import { Boards } from './boards.js';
import { haptics } from './haptics.js';
import { gyro } from './gyro.js';
import { TUNING as T, ABILITIES, HEROES, STAGES, SURVIVAL, STYLE, RANKS, capRank } from './config.js';
import { World, makeObstacle, OrbPool, GLOW } from './world.js';
import { makeCharacter, cloneStatic, toonMaterial, setOutlines, outlineState } from './assets.js';
import { audio } from './audio.js';
import { save, persist } from './save.js';
import { installItems } from './gameitems.js';
import { installCombat } from './gamecombat.js';
import { installDuel } from './gameduel.js';
import { installLoop, dressHero, lanternTint } from './gameloop.js';
import { installChase, CHASE, OBST, STATUS } from './gamechase.js';
import { installRoute, ROUTE, LAYER } from './route.js';
import { installGloam } from './gloam.js';
import { installAI } from './ai.js';
import { installStoryMode } from './storymode.js';
import { installFlow } from './flow.js';
import { HeroAnimator, BossAnimator, heroMaterials, heroDress, heroDressUpdate } from './anim.js';

const HW = T.streetHalfWidth;
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

function blobTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(10,0,20,0.55)'); gr.addColorStop(1, 'rgba(10,0,20,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c);
}
let BLOB = null;
function blob(size) {
  BLOB = BLOB || blobTexture();
  const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.MeshBasicMaterial({ map: BLOB, transparent: true, depthWrite: false }));
  m.rotation.x = -Math.PI / 2; m.position.y = 0.03; return m;
}

class Shards {
  constructor(scene, n = 160) {
    this.n = n; this.mesh = new THREE.InstancedMesh(new THREE.TetrahedronGeometry(0.14), new THREE.MeshBasicMaterial({ color: 0xffffff }), n);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
    this.mesh.frustumCulled = false; scene.add(this.mesh);
    this.p = Array.from({ length: n }, () => ({ life: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, r: 0 }));
    this.m = new THREE.Matrix4(); this.q = new THREE.Quaternion(); this.e = new THREE.Euler(); this.c = new THREE.Color(); this.i = 0;
    this.scale = 1;
  }
  burst(x, y, z, color, count = 18, power = 6) {
    count = Math.round(count * this.scale);
    for (let k = 0; k < count; k++) {
      const p = this.p[this.i = (this.i + 1) % this.n];
      p.life = rand(0.5, 0.9); p.x = x; p.y = y; p.z = z; p.vx = rand(-1, 1) * power; p.vy = rand(0.2, 1.3) * power; p.vz = rand(-1, 1) * power; p.r = rand(0, 6);
      this.mesh.setColorAt(this.i, this.c.set(Array.isArray(color) ? color[k % color.length] : color));
    }
    this.mesh.instanceColor.needsUpdate = true;
  }
  update(dt) {
    for (let i = 0; i < this.n; i++) {
      const p = this.p[i];
      if (p.life <= 0) { this.m.makeScale(0, 0, 0); this.mesh.setMatrixAt(i, this.m); continue; }
      p.life -= dt; p.vy -= 16 * dt; p.x += p.vx * dt; p.y = Math.max(0.05, p.y + p.vy * dt); p.z += p.vz * dt; p.r += dt * 8;
      const s = Math.max(0, Math.min(1, p.life * 2));
      this.q.setFromEuler(this.e.set(p.r, p.r * 0.7, 0));
      this.m.compose(new THREE.Vector3(p.x, p.y, p.z), this.q, new THREE.Vector3(s, s, s));
      this.mesh.setMatrixAt(i, this.m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

const ease = (k) => k * k * (3 - 2 * k);
export class Game {
  constructor(scene, camera, ui) {
    // track space: everything on the route lives here; each street segment is drawn with its own frame
    this.realScene = scene; this.track = new THREE.Group(); this.track.matrixAutoUpdate = false; scene.add(this.track);
    // anything taken out of the street and not put back within a few seconds has its GPU buffers freed
    // (models' shared geometry is kept); stops memory growing run after run
    const trash = this._trash = [];
    const baseRemove = this.track.remove.bind(this.track);
    this.track.remove = (...objs) => { for (const o of objs) if (o) trash.push({ o, t: performance.now() }); return baseRemove(...objs); };
    this._emptyTrash = (force) => {
      const now = performance.now(); let k = 0;
      for (const it of trash) {
        if (!force && now - it.t < 3000) { trash[k++] = it; continue; }
        if (it.o.parent) continue; // put back in the scene: keep it
        it.o.traverse((m) => { const g = m.geometry; if (g && !(g.userData && g.userData.shared) && !m.isInstancedMesh && !m.isPoints && !m.isSprite) g.dispose(); });
      }
      trash.length = k;
    };
    for (const k of ['fog', 'background']) Object.defineProperty(this.track, k, { get: () => this.realScene[k], set: (v) => { this.realScene[k] = v; }, configurable: true });
    scene = this.track;
    this.scene = scene; this.camera = camera; this.ui = ui;
    this.world = new World(scene, this.realScene);
    this.orbs = new OrbPool(scene);
    this.shards = new Shards(scene);
    this.state = 'idle'; this.timeScale = 1; this.paused = false;
    this.shake = 0; this.camPos = new THREE.Vector3(0, 4, 8); this.camLook = new THREE.Vector3();
    this.input = { dragging: false, startX: 0, startPX: 0, startY: 0, startT: 0, jumped: false };
    this.rings = [];
    // player glow sprite
    this.glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: GLOW.cyan, color: 0x9ff6ff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.burstRing = new THREE.Mesh(new THREE.RingGeometry(0.85, 1, 48), new THREE.MeshBasicMaterial({ color: 0x9ff6ff, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.burstRing.rotation.x = -Math.PI / 2; scene.add(this.burstRing);
    this.markActor(this.glow); this.markActor(this.burstRing);
  }

  // ---------------- run setup ----------------
  start(mode, stageIndex, heroId, variant) {
    this.cleanup();
    // difficulty is locked for the whole run
    this.diffId = DIFF_ORDER.includes(save.data.difficulty) ? save.data.difficulty : 'normal';
    this.D = applyDifficulty(this.diffId);
    gyro.start(); // tilt steering (if chosen) re-centres on how you hold the phone now
    this.mode = mode; this.stageIndex = stageIndex;
    this.stage = mode === 'survival' ? STAGES[0] : STAGES[stageIndex];
    this.survivalCycle = 0;
    this.hero = HEROES[heroId] || HEROES.suzu;
    this.world.build(this.stage);
    this.distance = 0; this.time = 0; this.score = 0; this.meter = 0; this.combo = 0; this.comboT = 0; this.maxCombo = 0;
    this.nearMisses = 0; this.shatters = 0; this.orbCount = 0; this.fullGlowT = 0; this.dawnShatters = 0; this.slowT = 0;
    this.dawnT = 0; this.cutinT = 0; this.endT = 0;
    this.timers = [];
    this.p = { x: 0, y: 0, z: 0, vy: 0, vx: 0, targetX: 0, knockT: 0, climbT: 0, invuln: 0, dashT: 0, stumbleT: 0, slideT: 0, rollT: 0, rollCD: 0, vaultT: 0, holdT: 0, iframe: 0 };
    this.obstacles = []; this.stalkers = []; this.moths = []; this.lanterns = []; this.rain = []; this.rings = []; this.boss = null; this.bossPhase = false; this.sealed = false; this.sunrise = false;
    this.spawnTimers = { stalker: 4, moth: 6, lantern: 7 };
    this.initLoop(variant);
    this.initChase();
    this.initGloam();
    // set before the route is built, so the tutorial's first corners are simple L/R turns
    this.tutorial = (this.mode === 'stage' && this.stageIndex === 0 && !save.data.tutorialDone) ? { step: 0, t: 0, moved: 0, orbs: 0 } : null;
    this.initRoute();
    this.storyInit();
    this.flowInit();
    this.initItems();
    this.initCombat();
    this.nextPatternZ = -30;
    // story: in-run captions and memory fragments for this district
    this.beatIdx = 0; this.fragsFound = 0; this.freed = 0;
    const have = (save.data.fragments && save.data.fragments[this.stage.id]) || [];
    this.frags = this.mode === 'stage' ? (this.stage.fragments || []).map((f, i) => ({ f, i, got: have.includes(i), mesh: null, done: have.includes(i) })) : [];
    // Hikari's unfinished lantern grows warmer as the story goes on
    const prog = clamp((save.data.unlocked.stage - 1) / 5, 0, 1);
    this.lanternColor = new THREE.Color(0xd8f6ff).lerp(new THREE.Color(0xffc060), prog);
    this.glow.material.color.copy(this.lanternColor); this.burstRing.material.color.copy(this.lanternColor);
    this.player = makeCharacter(this.hero.model, { height: this.hero.height, outline: 0.022, fallbackColor: heroId === 'kenta' ? 0x1e3a8a : 0xff5a4a });
    this.player.root.add(blob(1.1)); dressHero(this.player);
    // readable at any glow: soft rim + colour floor, a hip lantern that lights the hero, a scarf that trails
    this.anim = new HeroAnimator(this.player, this.hero.model); heroMaterials(this.player.root, 0xffc890);
    this.dress = heroDress(this.player, heroId === 'kenta' ? { accent: 0x1f8a8a, lantern: 0xffd27a } : { accent: 0xf2ece0, lantern: 0xffc070 });
    const lt = lanternTint(); if (lt) { this.lanternColor.copy(lt); this.glow.material.color.copy(lt); this.burstRing.material.color.copy(lt); }
    this.player.root.traverse((o) => { if (o.userData.isOutline) o.userData.keepOutline = true; });
    this.player.play('run', 0);
    this.scene.add(this.player.root); this.markActor(this.player.root);
    this.scene.add(this.glow);
    this.orbs.hideAll();
    this.tutorial = (this.mode === 'stage' && this.stageIndex === 0 && !save.data.tutorialDone) ? { step: 0, t: 0, moved: 0, orbs: 0 } : null;
    this.state = 'run'; this.timeScale = 1;
    this.camPos.set(0, 3.1, 5.4); this.camLook.set(0, 1.25, -7); this.camera.fov = 68; this.camera.updateProjectionMatrix(); this.world.snapSky(this.camPos, 0);
    audio.playMusic(this.stage.music);
    this.ui.onRunStart(this);
    if (this.tutorial) this.tutorialStep(0);
    else if (this.variant) this.ui.banner({ pursuit: 'ENDLESS PURSUIT', race: 'NINE LANTERNS RACE', raid: 'RAID' }[this.variant], { pursuit: 'Gather energy, survive, then AWAKEN', race: 'Outlast 8 rivals', raid: 'The Hollow Colossus is coming' }[this.variant]);
    else this.ui.banner(this.stage.name, this.stage.goal || this.stage.sub);
    save.data.stats.runs++; persist();
  }

  cleanup() {
    this.timers = []; // nothing scheduled by the last run may fire in the next one
    for (const d of this.dying || []) this.scene.remove(d.root); this.dying = [];
    const rm = (o) => o && this.scene.remove(o.root || o);
    if (this.player) rm(this.player);
    for (const o of this.obstacles || []) this.scene.remove(o);
    for (const s of this.stalkers || []) { rm(s.char); if (s.mark) this.scene.remove(s.mark); }
    for (const m of this.moths || []) { this.scene.remove(m.root); if (m.mk) this.scene.remove(m.mk); }
    for (const l of this.lanterns || []) this.scene.remove(l.root);
    for (const r of this.rain || []) { this.scene.remove(r.mesh); this.scene.remove(r.marker); }
    this.lanterns = []; this.rain = [];
    for (const r of this.rings || []) this.scene.remove(r.mesh);
    if (this.boss) { this.cleanupDuel(this.boss); rm(this.boss.char); }
    this.scene.remove(this.glow);
    for (const fr of this.frags || []) if (fr.mesh) this.scene.remove(fr.mesh);
    this.frags = [];
    this.obstacles = []; this.stalkers = []; this.moths = []; this.rings = []; this.boss = null;
    this.cleanupItems();
    this.cleanupCombat();
    this.cleanupLoop && this.p && this.cleanupLoop();
    this.cleanupChase && this.p && this.cleanupChase();
    this.cleanupGloam && this.cleanupGloam();
    this.storyEnd && this.storyEnd();
    this.cleanupRoute && this.cleanupRoute();
    this._emptyTrash && this._emptyTrash(true);
    if (this.world.snapSky) this.world.snapSky(new THREE.Vector3(0, 0, 0), 0);
    this.world.dawn = 0; if (this.cine) { this.cine = null; this.ui.letterbox(false); }
  }

  get runSpeed() {
    let base, ramp, max = 99;
    if (this.mode === 'survival') { base = SURVIVAL.baseSpeed; ramp = SURVIVAL.speedRamp; max = SURVIVAL.maxSpeed; }
    else { const D = this.D || diffOf('normal'); base = this.stage.baseSpeed * D.speed.base; ramp = this.stage.speedRamp * D.speed.ramp; }
    const perDay = this.loopOn ? Math.max(0, (this.cycle || 1) - 1) * 0.5 * (this.D ? this.D.speed.perDay : 1) : 0;
    let v = Math.min(max, base + this.distance * ramp + perDay);
    if (this.tutorial && this.tutorial.step < 7) v *= 0.8;
    if (this.p.stumbleT > 0) v *= 0.55;
    if (this.p.knockT > 0) v *= 0.3;
    if (this.p.climbT > 0) v *= 0.55;
    return v;
  }
  get glowK() { return this.meter / 100; }
  heroAbility(id) {
    if (id === 'dash') return save.data.unlocked.dash !== false;
    if (id === 'burst') return save.data.unlocked.burst;
    if (id === 'dawn') return save.data.unlocked.dawn;
  }

  // ---------------- input ----------------
  pointerDown(x, y) {
    const i = this.input; i.dragging = true; i.startX = x; i.startY = y; i.startPX = this.p ? this.p.targetX : 0; i.startT = performance.now(); i.jumped = false; i.lastX = x;
  }
  pointerMove(x, y) {
    const i = this.input; if (!i.dragging || !this.p) return;
    const w = window.innerWidth; i.lastX = x;
    const inv = this.status && this.status.invert > 0 ? -1 : 1;
    const dx = inv * (x - i.startX) / w * (HW * 2) * T.dragSensitivity * (save.data.settings.steer || 1) * this.hero.lateralMul;
    if (!(gyro.active && gyro.seen)) this.p.targetX = clamp(i.startPX + dx, -HW + 0.45, HW - 0.45); // tilt mode: fingers only swipe
    const dt = performance.now() - i.startT, ddx = x - i.startX, ddy = i.startY - y;
    const sw = 1 / (save.data.settings.swipe || 1); // swipe sensitivity: higher = shorter swipes count
    if (!i.jumped && ddy > 38 * sw && dt < 320 / sw && Math.abs(ddy) > Math.abs(ddx)) { i.jumped = true; this.jump(); this.input.holding = true; }
    if (!i.jumped && -ddy > 38 * sw && dt < 320 / sw && Math.abs(ddy) > Math.abs(ddx)) { i.jumped = true; this.slide(); }
    if (!i.turned && this.turnNear() && Math.abs(ddx) > 0.09 * w * sw && dt < 360 / sw && Math.abs(ddx) > 1.4 * Math.abs(ddy)) { i.turned = true; i.rolled = true; this.queueTurn(inv * ddx < 0 ? 'L' : 'R'); return; }
    if (!i.rolled && !i.turned && Math.abs(ddx) > 0.2 * w && dt < 200 && Math.abs(ddx) > 2 * Math.abs(ddy)) { i.rolled = true; this.roll(Math.sign(ddx)); }
  }
  pointerUp() { this.input.dragging = false; this.input.holding = false; this.input.rolled = false; this.input.turned = false; }
  moveOn(k) { const s = save.data.settings; return s[k] !== false; }
  slide() {
    const p = this.p; if (this.state !== 'run' || !this.moveOn('slide') || p.slideT > 0) return false;
    if (p.y > 0.05) p.vy = Math.min(p.vy, -14); // fast-fall into the slide
    p.slideT = 0.8; p.vaultT = 0; this.player.play('slide', 0.06, { once: true, speed: 1.9 });
    audio.sfx('sfx_dash', 0.45, 0.8); this.shards.burst(p.x, 0.1, p.z, [0xd8c8b0, 0xffffff], 8, 3);
    return true;
  }
  roll(dir) {
    const p = this.p; if (this.state !== 'run' || !this.moveOn('roll') || p.rollCD > 0 || p.y > 0.3) return false;
    p.rollT = 0.5; p.rollCD = 1.0; p.iframe = Math.max(p.iframe, 0.45); p.slideT = 0;
    p.targetX = clamp(p.targetX + dir * 2.4, -HW + 0.45, HW - 0.45); p.rollDir = dir;
    this.player.play('roll', 0.05, { once: true, speed: 3.4 }); audio.sfx('sfx_dash', 0.6, 1.2); this.anim && this.anim.event('roll', { dir });
    return true;
  }
  steerKey(dir) { if (this.status && this.status.invert > 0) dir = -dir; if (this.p && this.turnNear()) { this.queueTurn(dir < 0 ? 'L' : 'R'); return; } if (this.p) this.p.targetX = clamp(this.p.targetX + dir * 1.6, -HW + 0.45, HW - 0.45); }

  jump() {
    if (this.state !== 'run' || this.p.y > 0.05) return;
    if (this.status && this.status.nojump > 0) { this.ui.pop('JUMP SEALED!', 'bad'); audio.sfx('sfx_hit', 0.3, 1.8); return; }
    const p = this.p; p.slideT = 0;
    // contextual vault: jumping right in front of a crate stack or gear lets Suzu vault it
    if (this.moveOn('autoVault')) {
      const o = this.obstacles.find((o) => { const u = o.userData; const dz = p.z - o.position.z; return !u.dead && u.vaultable && dz > 0 && dz < 4.2 && Math.abs(o.position.x - p.x) < u.hx + 0.5; });
      if (o) {
        o.userData.vaultMe = true; p.vaultT = 0.62; p.vy = T.jumpVelocity * 1.12; p.holdT = 0;
        this.player.play('vault', 0.05, { once: true, speed: 3.6 }); audio.sfx('sfx_dash', 0.5, 1.6);
        this.tipDone('vault');
        return;
      }
    }
    p.vy = T.jumpVelocity; p.holdT = this.moveOn('holdJump') ? 0.24 : 0; this.player.play('jump', 0.08, { once: true, speed: 1.3 }); this.anim && this.anim.event('jump');
    audio.sfx('sfx_dash', 0.35, 1.4);
    if (this.tutorial && this.tutorial.step === 2) this.tutorial.jumped = true;
  }

  canUse(id) {
    if (this.state !== 'run' || !this.heroAbility(id) || this.sealed) return false;
    if (id === 'dawn' && this.dawnT > 0) return false;
    if (id === 'dash' && this.p.dashT > 0) return false;
    return this.meter >= this.abCost(id);
  }

  useAbility(id) {
    if (!this.canUse(id)) return false;
    this.meter -= this.abCost(id); this.tipDone(id);
    if (id === 'dash') {
      this.p.dashT = this.hero.dashDuration; audio.sfx('sfx_dash', 0.9);
      this.ui.speedLines(this.hero.dashDuration);
      if (this.tutorial && this.tutorial.step === 5) this.tutorialStep(6);
    } else if (id === 'burst') {
      this.doBurst(); haptics.fire('special'); this.anim && this.anim.event('burst');
    } else if (id === 'dawn') {
      if (this.awaitDawn) { this.awaitDawn = false; this.ui.prompt(null); }
      this.state = 'cutin'; this.cutinT = T.cutinTime; this.timeScale = 0.06;
      this.ui.cutin(this.hero); haptics.fire('night'); this.anim && this.anim.event('dawn');
      audio.sfx('sfx_dawn', 1);
      this.player.play('cast', 0.1, { once: true, speed: 1.4 });
    }
    return true;
  }

  doBurst() {
    const R = this.hero.burstRadius, stun = this.hero.burstStun;
    audio.sfx('sfx_burst', 1);
    this.burstRing.position.set(this.p.x, 0.3, this.p.z); this.burstRing.scale.setScalar(0.5); this.burstRing.material.opacity = 1;
    this.burstT = 0.5; this.burstR = R;
    this.player.play('cast', 0.08, { once: true, speed: 1.6 });
    this.addShake(0.35); this.ui.flash('cyan');
    for (const s of this.stalkers) {
      const d = Math.hypot(s.x - this.p.x, s.z - this.p.z);
      if (d < R && s.state !== 'flee') { s.state = 'stun'; s.t = stun; s.char.play('hit', 0.1, { once: true }); this.addScore(150, 'STUN'); }
    }
    for (const m of this.moths) if (!m.dead && Math.hypot(m.x - this.p.x, m.z - this.p.z) < R + 2) this.burnMoth(m);
    for (const l of this.lanterns) if (!l.dead && Math.hypot(l.x - this.p.x, l.z - this.p.z) < R + 2) this.freeLantern(l);
    for (const o of this.obstacles) {
      if (o.userData.dead) continue;
      const dz = this.p.z - o.position.z;
      if (dz > 0 && dz < R && Math.abs(o.position.x - this.p.x) < R) this.breakObstacle(o);
    }
  }

  // contextual tips: one at a time in the top bar, gone after the action or a few seconds,
  // never shown again once learned (or after three showings)
  tip(id, text, kind, info = false) {
    const t = save.data.tips || (save.data.tips = {}); if (this.tutorial || t[id] || this._tip === id) return false;
    if (this._tip && this._tipUntil > this.time) return false; // another tip is still up
    if (this._tipGapUntil > this.time) return false; // a short breather between tips
    if (info) { t[id] = true; persist(); }
    const seen = save.data.tipSeen || (save.data.tipSeen = {}); seen[id] = (seen[id] || 0) + 1;
    if (seen[id] > 3) { t[id] = true; persist(); return; }
    this._tip = id; this._tipUntil = this.time + (this.sty ? 6.5 : 4.5); this._tipGapUntil = this.time + (this.sty ? 8.5 : 6); this.ui.prompt(text, kind || (id === 'slide' ? 'down' : id === 'turn' ? 'turn' : 'swipe'));
  }
  // the rest of the game is taught when it first matters (one short line in the top bar)
  lessons() {
    if (this.state !== 'run' || this.tutorial || this.cine) return;
    const p = this.p;
    if (this.meter >= ABILITIES.dash.cost && this.heroAbility('dash') && this.time > 8) this.tip('dash', 'Tap DASH to Burst Ahead!', 'dash');
    else if (this.meter >= 60 && this.time > 8) this.tip('glow', 'More Light = Faster Monsters!', 'glow', true);
    if (this.danger && this.danger.on && this.danger.t > 1.6) this.tip('recover', 'Recover Before It Catches You!', 'glow', true);
    if (this.orbCount === 0 && this.time > 3) this.tip('energy', 'Collect Energy!', 'orb');
  }
  tipDone(id) {
    const t = save.data.tips || (save.data.tips = {}); if (t[id]) return;
    t[id] = true; persist(); if (this._tip === id) { this._tip = null; this.ui.prompt(null); }
  }
  // ---------------- tutorial ----------------
  tutorialStep(n) {
    const tu = this.tutorial; if (!tu) return;
    // skip the slide and strike lessons when those moves are switched off
    while ((n === 3 && !this.moveOn('slide')) || (n === 6 && !this.moveOn('strikeBtn'))) n++;
    tu.step = n; tu.t = 0; tu.done0 = tu.turns = this.route ? this.route.turns : 0;
    const msgs = [
      ['Drag to Steer', 'drag'],
      ['Collect Energy!', 'orb'],
      ['Swipe Up to Jump!', 'swipe'],
      ['Swipe Down to Slide!', 'down'],
      ['A corner is coming. Watch the arrow!', 'turn'],
      ['Tap DASH to Burst Ahead!', 'dash'],
      ['Tap STRIKE to Free the Hollow!', 'strike'],
      ['Avoid the Monsters! Move when they lunge', 'glow'],
    ];
    if (n < msgs.length) this.ui.prompt(msgs[n][0], msgs[n][1]);
    if (n === 1) for (let i = 0; i < 8; i++) this.orbs.spawn(this.p.x, 1, this.p.z - 18 - i * 2.4);
    if (n === 2) { const o = makeObstacle('low'); o.position.set(0, 0, this.p.z - 26); this.scene.add(o); this.obstacles.push(o); tu.barrier = o; }
    if (n === 3) { const o = this.place('beam', 0, this.p.z - 28); tu.barrier = o; }
    if (n === 4) { tu.assist = false; tu.cued = false; this.orbLine(this.p.x, this.p.z - 20, 6); }
    if (n === 5) { this.meter = Math.max(this.meter, 30); }
    if (n === 6) {
      // one lantern-bearer straight ahead to strike
      const k = this.lanterns.length; this.spawnLantern(); tu.lantern = this.lanterns.length > k ? this.lanterns[k] : null;
      if (tu.lantern) { tu.lantern.x = Math.max(-2.6, Math.min(2.6, this.p.x)); tu.lantern.z = this.p.z - 30; tu.lantern.root.position.set(tu.lantern.x, tu.lantern.y, tu.lantern.z); }
    }
    if (n === 7) { this.spawnStalker(true); this.spawnTimers.stalker = 6; }
    if (n >= 8) {
      this.ui.prompt(null); this.tutorial = null; save.data.tutorialDone = true; persist();
      // a breather before the real run starts
      this.frontT = Math.max(this.frontT || 0, 14); this.spawnTimers.stalker = Math.max(this.spawnTimers.stalker, 7); this.spawnTimers.moth = Math.max(this.spawnTimers.moth || 0, 10); this.spawnTimers.lantern = Math.max(this.spawnTimers.lantern || 0, 12);
      this.surgeT = Math.max(this.surgeT || 0, 12); this.leadT = Math.max(this.leadT || 0, 8); this._beatAt = this.time - 3;
      this.ui.banner("YOU'RE READY!", 'Run clean. Every stumble lets it catch up.');
    }
  }
  updateTutorial(dt) {
    const tu = this.tutorial; if (!tu) return;
    tu.t += dt;
    const p = this.p, n = tu.step;
    if (n === 0) {
      tu.moved += Math.abs(p.vx) * dt; if ((tu.moved > 3 && tu.t > 1) || tu.t > 9) this.tutorialStep(1);
      if (tu.t > 4.5 && !tu.nag) { tu.nag = true; this.ui.prompt('Drag left or right anywhere on the screen', 'drag'); }
    }
    else if (n === 1) { if (tu.orbs >= 5 || tu.t > 7) this.tutorialStep(2); }
    else if (n === 2 || n === 3) { if (tu.barrier && tu.barrier.position.z > p.z + 2) { this.tipDone(n === 2 ? 'jump' : 'slide'); this.tutorialStep(n + 1); } }
    else if (n === 4) {
      const R = this.route, c = R && R.corners[R.seg];
      if (!R) return this.tutorialStep(5);
      if (R.turns > tu.turns) { this.ui.pop('NICE TURN!', 'cyan'); this.tipDone('turn'); return this.tutorialStep(5); }
      if (tu.assist) return tu.t > 2 && this.tutorialStep(5);
      if ((c && c.kind !== 'bend' ? c.zc - p.z : -999) > -(ROUTE.cueAt || 30) && !tu.cued && c) { tu.cued = true; this.ui.prompt(`Swipe ${c.kind === 'L' ? 'Left' : 'Right'} to Turn!`, 'turn' + c.kind); }
      // missed it (or too slow): the next corner is taken for you
      if (p.knockT > 0 || tu.t > 40) { tu.assist = true; tu.t = 0; this.ui.prompt('Swipe toward the arrow just before the corner', 'turn'); }
    }
    else if (n === 5) { this.meter = Math.max(this.meter, 26); if (tu.t > 8) this.tutorialStep(6); }
    else if (n === 6) { if (!tu.lantern || tu.lantern.dead || tu.lantern.z > p.z + 2 || tu.t > 9) { if (tu.lantern && tu.lantern.dead) this.tipDone('strike'); this.tutorialStep(7); } }
    else if (n === 7) { if (tu.t > 7) this.tutorialStep(8); }
  }

  // ---------------- spawning ----------------
  spawnPatterns() {
    if (this.tutorial && this.tutorial.step < 7) { this.nextPatternZ = Math.min(this.nextPatternZ, this.p.z - 40); return; }
    while (this.nextPatternZ > this.p.z - T.spawnAhead) {
      const after = this.exitRoom ? this.exitRoom() : 6; const busy = this.routeBusy(this.nextPatternZ, 8, after);
      if (busy) { const nz = this.safeZ(this.nextPatternZ, after + 1); this.nextPatternZ = nz < this.nextPatternZ ? nz : this.nextPatternZ - 4; continue; }
      const z = this.nextPatternZ;
      if (this.loopOn) { const gap = this.loopPattern(z); if (gap) { this.nextPatternZ -= gap; continue; } }
      const st = this.stage; const obs = st.obstacles;
      const diff = clamp(this.distance / 1000, 0, 1);
      let r = Math.random(); if (r >= 0.28 && r < 0.48 && this.D && Math.random() > this.D.obstacles.complex) r = 0.1; // simpler patterns on easier levels
      if (r >= 0.64 && r < 0.8 && this.sty && Math.random() < 0.5) r = 0.9; // Story Mode: fewer tight patterns
      const bossy = this.bossPhase;
      if (bossy) {
        this.orbLine(rand(-HW + 1, HW - 1), z, 7);
        if (Math.random() < 0.4) this.place(obs[Math.floor(Math.random() * obs.length)], rand(-HW + 1, HW - 1), z - 8);
      } else if (r < 0.28) {
        const x = rand(-HW + 1, HW - 1); this.place(this.pick(obs), x, z);
        this.orbLine(x > 0 ? x - 2.4 : x + 2.4, z + 4, 6);
      } else if (r < 0.48) {
        const gap = rand(-1.5, 1.5);
        this.place(this.pick(obs, true), gap - 2.6, z); this.place(this.pick(obs, true), gap + 2.6, z);
        this.orbLine(gap, z + 5, 6);
      } else if (r < 0.64 && this.moveOn('slide') && !this.tutorial && Math.random() < 0.45) {
        this.place('beam', 0, z);
        for (let i = 0; i < 5; i++) this.orbs.spawn(this.p.targetX * 0.3, 0.45, z + 3 - i * 1.4);
      } else if (r < 0.64 && obs.includes('low')) {
        this.place('low', 0, z);
        for (let i = 0; i < 5; i++) this.orbs.spawn(rand(-1, 1) * 0.3 + this.p.targetX * 0.3, 1.0 + Math.sin(i / 4 * Math.PI) * 1.6, z + 3 - i * 1.5);
      } else if (r < 0.8) {
        // slalom
        for (let i = 0; i < 3; i++) this.place(this.pick(obs, true), (i % 2 ? 1 : -1) * rand(1.2, 2.8), z - i * 7);
        for (let i = 0; i < 9; i++) this.orbs.spawn(Math.sin(i * 0.7) * 2, 1, z + 2 - i * 2.2);
      } else {
        const ph = rand(0, 6); for (let i = 0; i < 12; i++) this.orbs.spawn(Math.sin(ph + i * 0.45) * (HW - 1), 1, z - i * 2);
        if (diff > 0.3) this.place(this.pick(obs, true), rand(-HW + 1, HW - 1), z - 26);
      }
      const [g0, g1] = st.obstacleGap;
      this.nextPatternZ -= (rand(g0, g1) * (1.15 - diff * 0.3) + (r >= 0.64 && r < 0.8 ? 14 : 0)) * (this.D ? this.D.obstacles.gap : 1);
    }
  }
  pick(list, solid = false) {
    const l = solid ? list.filter((t) => t !== 'low' && t !== 'beam') : list;
    return l[Math.floor(Math.random() * l.length)];
  }
  place(type, x, z) {
    const o = makeObstacle(type);
    const hx = o.userData.hx;
    if (type !== 'low' && type !== 'beam') x = clamp(x, -HW + hx * 0.6, HW - hx * 0.6); else x = 0;
    o.position.set(x, 0, z); if (type !== 'low' && type !== 'lantern' && type !== 'beam') o.rotation.y = rand(-0.3, 0.3);
    this.scene.add(o); this.obstacles.push(o); return o;
  }
  orbLine(x, z, n) { for (let i = 0; i < n; i++) this.orbs.spawn(x, 1, z - i * 2.2); }

  spawnStalker(force = false, kind = null) {
    const ch = makeCharacter('stalker', { height: 1.85, outline: 0.022, fallbackColor: 0x2a1240 });
    ch.root.add(blob(1.0));
    if (!outlineState.enabled) setOutlines(ch.root, false);
    ch.play('run', 0, { speed: 1.1 });
    const s = { char: ch, x: rand(-HW + 1, HW - 1), z: this.p.z + T.stalkerSpawnBehind, state: 'chase', t: 0, wob: rand(0, 6) };
    this.dressStalker(s, kind); this.aiDress(s); s.baseScale = ch.root.scale.y;
    this.markActor(ch.root); s.seg = this.segOfZ(s.z);
    if (s.animSpeed) ch.play('run', 0, { speed: s.animSpeed });
    ch.root.position.set(s.x, 0, s.z);
    this.scene.add(ch.root); this.stalkers.push(s);
    audio.sfx('sfx_hiss', 0.55, rand(0.9, 1.15));
    if (!force) this.ui.warn('behind');
  }

  spawnLantern() {
    let root = cloneStatic('hollow', { height: 1.35, outline: 0.02 });
    if (!root) { root = new THREE.Group(); root.add(new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 0.9, 8), toonMaterial({ color: 0x2a1240 }))); }
    setOutlines(root, false);
    const eye = new THREE.Sprite(new THREE.SpriteMaterial({ map: GLOW.warm, color: 0xff5a2a, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    eye.scale.set(1.8, 1.8, 1); eye.position.set(0, 0.7, 0.3); root.add(eye);
    const lz = this.aheadZ(60, 30); if (lz == null) return;
    const l = { root, eye, x: rand(-HW + 1, HW - 1), y: 1.25, z: lz, t: rand(0, 6), dead: false };
    root.position.set(l.x, l.y, l.z); this.scene.add(root); this.lanterns.push(l);
  }
  freeLantern(l, hitYou) {
    l.dead = true; this.scene.remove(l.root);
    this.shards.burst(l.x, l.y, l.z, [0xffd070, 0xff6a3a, 0x1a0a2a], 20, 5);
    if (hitYou) return; // it burst against you: no reward for being hit
    this.addScore(250, 'FREED', 'gold'); this.bumpCombo(2); this.freed++; audio.sfx('sfx_burst', 0.5, 1.2);
  }
  updateLanterns(dt) {
    const p = this.p;
    for (const l of this.lanterns) {
      if (l.dead) continue;
      l.t += dt; const dz = p.z - l.z; // >0 ahead
      if (dz > 3.5 && dz < 30) l.x += clamp(this.pastX(this.sty ? 0.7 : 0.4)[1] - l.x, -(this.sty ? 0.75 : 1.5) * dt, (this.sty ? 0.75 : 1.5) * dt); // follows where you were, so a late swerve beats it
      const glare = dz > 0 && dz < 9;
      l.eye.material.opacity = glare ? 0.7 + Math.sin(l.t * 20) * 0.3 : 0.6;
      l.root.position.set(l.x, l.y + Math.sin(l.t * 2.4) * 0.25, l.z);
      l.root.rotation.y = Math.PI + Math.sin(l.t * 1.3) * 0.3;
      if (Math.abs(dz) < 0.8 && Math.abs(l.x - p.x) < 0.9 && p.y < 1.5 && !(p.slideT > 0)) {
        if (p.dashT > 0 || this.dawnT > 0) this.freeLantern(l);
        else if (!l.hit) { l.hit = true; if (this.hitPlayer('lantern')) this.freeLantern(l, true); }
      }
      if (dz < -6) { l.dead = true; this.scene.remove(l.root); }
    }
    this.lanterns = this.lanterns.filter((l) => !l.dead);
  }
  updateRain(dt) {
    const p = this.p; const b = this.boss;
    const ph = b && this.stage.boss.phases ? this.stage.boss.phases[Math.min(this.stage.boss.phases.length - 1, this.stage.boss.hp - Math.max(1, b.hp))] : null;
    const every = b && b.walk > 0 ? 1.9 : ph && ph.rain;
    if (every && this.state === 'run' && this.dawnT <= 0) {
      this.rainT = (this.rainT || 0) - dt;
      if (this.rainT <= 0) {
        this.rainT = every * rand(0.8, 1.2);
        const x = clamp(p.x + this.pastX(0.2)[2] * 0.9 + rand(-1, 1), -HW + 0.8, HW - 0.8), z = p.z - this.curSpeed * 1.1;
        const mesh = new THREE.Sprite(new THREE.SpriteMaterial({ map: GLOW.warm, color: 0xffffff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
        mesh.scale.set(1.6, 2.0, 1); mesh.position.set(x, 12, z);
        const marker = new THREE.Mesh(new THREE.RingGeometry(0.7, 1.0, 28), new THREE.MeshBasicMaterial({ color: 0xff4a6a, transparent: true, opacity: 0.8, depthWrite: false, side: THREE.DoubleSide }));
        marker.rotation.x = -Math.PI / 2; marker.position.set(x, 0.05, z);
        this.scene.add(mesh, marker); this.rain.push({ mesh, marker, x, z, t: 1.1 });
      }
    }
    for (const r of this.rain) {
      r.t -= dt * this.songK(); r.mesh.position.y = Math.max(0.6, 0.6 + r.t / 1.1 * 11.4); r.marker.material.opacity = 0.4 + (1 - r.t) * 0.6;
      if (r.t <= 0 && !r.done) {
        r.done = true; this.shards.burst(r.x, 0.4, r.z, [0xffffff, 0xffd070], 14, 5);
        if (Math.abs(r.x - p.x) < 1.0 && Math.abs(r.z - p.z) < 1.3 && p.dashT <= 0) this.hitPlayer('rain');
      }
      if (r.t < -0.25) { r.dead = true; this.scene.remove(r.mesh); this.scene.remove(r.marker); }
    }
    this.rain = this.rain.filter((r) => !r.dead);
  }

  spawnMoth() {
    const mz = this.aheadZ(50, 30); if (mz == null) return;
    const side = Math.random() < 0.5 ? -1 : 1;
    let root = cloneStatic('moth', { height: 1.7, outline: 0.02 });
    if (!root) { root = new THREE.Group(); const b = new THREE.Mesh(new THREE.OctahedronGeometry(0.6), toonMaterial({ color: 0x2a1240 })); b.scale.set(1.8, 0.4, 1); root.add(b); }
    const m = { root, x: side * (HW + 5), y: 5.5, z: mz, dead: false, side, passed: false, t: 0 };
    if (!outlineState.enabled) setOutlines(root, false);
    root.position.set(m.x, m.y, m.z); this.scene.add(root); this.moths.push(m);
    this.aiMothDress(m); this.aiIntro('moth');
    this.ui.warn(side < 0 ? 'left' : 'right');
    audio.sfx('sfx_hiss', 0.4, 1.4);
  }

  spawnBoss() {
    const B = this.stage.boss;
    const ch = makeCharacter('warden', { height: B.height || 3.8, outline: 0.035, fallbackColor: 0x301848 });
    if (B.tint) { const t = new THREE.Color(B.tint); ch.root.traverse((o) => { if (o.isMesh && !o.userData.isOutline && o.material && o.material.color) { o.material = o.material.clone(); o.material.color.multiply(t); } }); }
    ch.root.add(blob(2.6)); ch.play('run', 0, { speed: 0.9 }); const banim = new BossAnimator(ch);
    this.boss = { char: ch, x: -3, z: this.p.z + 14, hp: B.hp, slamT: 3, stagger: 0, walk: 0, anim: banim };
    ch.root.position.set(0, 0, this.boss.z); this.scene.add(ch.root);
    this.bossPhase = true;
    this.ui.banner(B.name || 'BOSS', B.hint || 'Break it with Dawnbreak!');
    this.ui.bossBar(this.boss.hp, B.hp); this.ui.bossName(B.name || 'BOSS');
    audio.sfx('sfx_hiss', 1, 0.6); this.addShake(0.6);
    this.meter = Math.max(this.meter, 50);
    if (B.duel) this.spawnDuel(this.boss);
    if (B.phases) this.enterPhase(0);
    // short intro shot: letterbox, slow motion, camera swings round to face it
    this.cine = { t: 2.4, b: this.boss }; this.boss.slamT += 2.4; this.ui.letterbox(true);
  }
  // a defeated boss sinks to its knees, bows and dissolves instead of vanishing
  defeatAnim(b) {
    const root = b.char.root; const mats = [];
    root.traverse((o) => { if (o.isMesh && o.material) { o.material = o.material.clone(); o.material.transparent = true; mats.push(o.material); } });
    (this.dying || (this.dying = [])).push({ root, char: b.char, mats, t: 0, y0: root.position.y, sc: root.scale.x });
    b.char.play('hit', 0.1, { once: true, speed: 0.6 }); b.char.loopName = null;
  }
  updateDying(dt) {
    if (!this.dying || !this.dying.length) return;
    for (const d of this.dying) {
      d.t += dt; const k = Math.min(1, d.t / 1.6);
      d.root.position.y = d.y0 - ease(k) * 1.2; d.root.rotation.x = -ease(Math.min(1, k * 1.6)) * 0.45;
      for (const m of d.mats) m.opacity = 1 - Math.max(0, (k - 0.35) / 0.65);
      d.char.update(dt * 0.5);
      if (k >= 1) { this.scene.remove(d.root); d.done = true; }
    }
    this.dying = this.dying.filter((d) => !d.done);
  }
  enterPhase(i) {
    const ph = this.stage.boss.phases[i]; if (!ph) return;
    if (ph.sky && i > 0) { this.world.setSky(ph.sky); this.ui.flash('white'); }
    ph.lines.forEach(([who, text], k) => this.after(1.4 + k * 3.8, () => this.state === 'run' && this.ui.caption(who, text)));
  }
  startWalk() {
    // Final phase: Suzu puts her power away and walks to her sister.
    const b = this.boss; b.walk = 13; b.walk0 = 13; this.sealed = true;
    for (const r of this.rings) { r.dead = true; this.scene.remove(r.mesh); }
    this.ui.banner('LOWER YOUR LIGHT', 'Don\'t fight back. Just reach her.');
    this.ui.abilitiesSealed(true);
    const lines = [['Suzu', 'You don\'t have to protect me anymore.'], ['Hikari', 'I don\'t know how to stop.'], ['Suzu', 'Then let me show you how to walk beside me instead.']];
    lines.forEach(([who, text], k) => this.after(2.6 + k * 3.6, () => this.boss === b && this.ui.caption(who, text)));
    audio.playMusic('mus_hikari');
  }
  endWalk() {
    const b = this.boss; this.boss = null; this.sealed = false; this.ui.abilitiesSealed(false);
    this.scene.remove(b.char.root);
    this.shards.burst(b.x, 2, b.z, [0xffffff, 0xfff2c0, 0xffd070], 90, 12);
    this.ui.flash('white'); this.ui.impact(); this.addScore(8000, 'HIKARI', 'gold'); this.ui.achieve('dawnbringer');
    this.sunrise = true; this.world.setSky('sky_sunrise');
    for (const s of this.stalkers) this.shatterStalker(s);
    for (const l of this.lanterns) if (!l.dead) this.freeLantern(l);
    audio.playMusic('mus_sunrise');
    this.after(1.6, () => this.state === 'run' && this.clear());
  }

  // Run-time timers: counted in game time, so they freeze while paused and are dropped when the
  // run ends or restarts (setTimeout kept running through pauses and leaked into the next run).
  after(sec, fn) { (this.timers || (this.timers = [])).push({ at: this.time + sec, fn }); }
  runTimers() {
    const ts = this.timers; if (!ts || !ts.length) return;
    const due = []; this.timers = [];
    for (const t of ts) (t.at <= this.time ? due : this.timers).push(t);
    due.sort((a, b) => a.at - b.at);
    for (const t of due) t.fn();
  }

  // ---------------- scoring ----------------
  get mult() { return 1 + Math.min(3, Math.floor(this.combo / 5) * 0.5); }
  addScore(base, label, cls) {
    const v = Math.round(base * this.mult * (this.D ? this.D.mult : 1)); this.score += v;
    if (label) this.ui.pop(`${label} +${v}`, cls);
  }
  bumpCombo(n = 1) {
    // clean moves while it's closing in push it back
    if (n >= 1 && this.state === 'run' && this.danger && this.danger.on && !this.sty) { this.danger.t += 0.5 * Math.min(n, 2); this.danger.d0 -= 6 * Math.min(n, 2); if (this.time - (this._shakeOffAt || -9) > 2.5) { this._shakeOffAt = this.time; this.ui.pop('SHAKING IT OFF', 'cyan'); } }
    this.combo += n; this.comboT = T.comboTimeout; this.maxCombo = Math.max(this.maxCombo, this.combo); }
  styleLetter() { let s = 'D'; for (const [l, c] of STYLE) if (this.combo >= c) s = l; return s; }
  addShake(v) { if (!save.data.settings.reduceFx) this.shake = Math.max(this.shake, v * (this.sty ? 0.4 : 1)); }

  // every collision goes through here. sev: 'minor' (stumble -> danger -> capture) or 'hard' (run over)
  hitPlayer(kind, sev = 'minor') {
    const p = this.p;
    if (p.invuln > 0 || p.dashT > 0 || p.iframe > 0 || this.dawnT > 0 || this.state !== 'run') return false;
    if (this.tutorial) { p.stumbleT = 0.5; p.invuln = 0.6; this.player.play('hit', 0.08, { once: true }); return true; }
    if (sev !== 'hard' && this.tryShield()) return true;
    this.collide(kind, sev);
    return true;
  }
  // a glancing hit on an obstacle's edge: costs half the combo and a short stumble, never a capture step
  scrape(o) {
    const p = this.p;
    this.combo = Math.floor(this.combo / 2); p.stumbleT = Math.max(p.stumbleT, 0.25); this.addShake(0.18); this.ui.pop('SCRAPE!', 'bad'); audio.sfx('sfx_hit', 0.35, 1.3);
    this.shards.burst(p.x, 0.9, p.z - 0.3, [0xffd070, 0xaaaaaa], 8, 3); if (this.gloamNotice) this.gloamNotice('scrape');
    this.anim && this.anim.event('stumble', { kind: 'side', side: p.x > o.position.x ? 1 : -1 });
  }
  // how bad an obstacle hit is, from the obstacle's own setting (OBST in gamechase.js)
  obstacleSeverity(o, dx) {
    const u = o.userData; const info = OBST[u.type] || OBST.crates;
    if (info.severity === 'hard') return 'hard';
    if (info.severity === 'minor') return 'minor';
    const headOn = dx < u.hx * 0.5 + 0.1;
    return headOn && (this.curSpeed || 0) >= CHASE.hardSpeed ? 'hard' : 'minor';
  }
  breakObstacle(o, quiet) {
    o.userData.dead = true; this.scene.remove(o);
    this.shards.burst(o.position.x, 0.8, o.position.z, [0xffc070, 0x8a5a3a, 0x9ff6ff], 16, 5);
    if (quiet) return; // smashed by your body or by a Hollow: not a reward
    this.addScore(50, 'BREAK'); this.bumpCombo();
  }
  burnMoth(m, hitYou) {
    m.dead = true; this.scene.remove(m.root);
    this.shards.burst(m.x, m.y, m.z, [0x2a1240, 0xff5ad0, 0x9ff6ff], 20, 6);
    if (hitYou) return;
    this.addScore(T.mothBurnScore, 'FREED'); this.freed++; this.bumpCombo(2); audio.sfx('sfx_burst', 0.5, 1.4);
  }
  shatterStalker(s) {
    s.dead = true; this.scene.remove(s.char.root); if (s.mark) this.scene.remove(s.mark);
    this.shards.burst(s.x, 1, s.z, [0x1a0a2a, 0x5a2a8a, 0xfff2c0, 0x9ff6ff], 26, 7);
    this.shatters++; this.dawnShatters++;
    this.addScore(T.shatterScore, 'FREED', 'gold'); this.freed++;
    this.shards.burst(s.x, 1.6, s.z, [0xffd070, 0xfff2c0], 12, 3);
    if (Math.random() < 0.3) this.ui.whisper(['...thank you.', '...I remember now.', '...I can let go.', '...it doesn\'t hurt anymore.'][Math.floor(Math.random() * 4)]); this.bumpCombo(3);
    audio.sfx('sfx_burst', 0.8, 0.8); this.addShake(0.25); this.ui.impact();
  }

  die(reason) {
    this.endReason = reason || this.crashReason || null;
    this.state = 'dying'; this.endT = 1.6; this.timeScale = 0.35;
    this.player.loopName = null;
    this.player.play('fall', 0.1, { once: true });
    this.ui.prompt(null);
  }
  clear() {
    this.state = 'clear'; this.endT = 2.2;
    this.player.loopName = 'idle';
    this.player.play('victory', 0.2, { once: false });
    this.ui.banner('STAGE CLEAR!', this.stage.name);
    this.timeScale = 1;
  }

  // ---------------- main step ----------------
  step(dt) {
    if (this.state === 'idle') return;
    const realDt = dt;
    if (this.state === 'cutin') {
      this.cutinT -= realDt;
      if (this.cutinT <= 0) this.startDawn();
    }
    if (this.slowT > 0) { this.slowT -= realDt; }
    if (this.cine) { this.cine.t -= realDt; if (this.cine.t <= 0 || !this.boss) { this.cine = null; this.ui.letterbox(false); } }
    const ts = this.cine ? 0.3 : this.state === 'cutin' ? 0.06 : this.state === 'dying' ? 0.35 : (this.slowT > 0 ? 0.35 : 1);
    dt *= ts;
    this.time += dt;
    this.runTimers();
    const p = this.p;

    if (this.state === 'run' || this.state === 'cutin') {
      let speed = this.runSpeed;
      if (p.dashT > 0) { speed *= ABILITIES.dash.speedMul; p.dashT -= dt; }
      if (this.dawnT > 0) speed *= 1.2;
      speed *= this.statusMul();
      this.curSpeed = speed;
      this.distance += speed * dt;
      if (!this.routeMove(speed, dt)) {
        p.z -= speed * dt;
        // lateral
        const maxV = T.lateralSpeed * this.hero.lateralMul * (p.rollT > 0 ? 1.6 : 1) * this.statusMul();
        // tilt steering just moves the target; the body always follows the same smooth controller
        const tilt = this.state === 'run' && !(p.knockT > 0) ? gyro.target(dt) : null;
        if (tilt != null) p.targetX = clamp((this.status && this.status.invert > 0 ? -tilt : tilt) * (HW - 0.45), -HW + 0.45, HW - 0.45);
        // a critically damped follow: quick, no overshoot, the same at 30, 60 or 120 frames per second
        const n = Math.max(1, Math.ceil(dt * 120 - 0.01)); const h = dt / n; const c = p.rollT > 0 ? 44 : 30, a = c / 4;
        for (let i = 0; i < n; i++) {
          const want = clamp((p.targetX - p.x) * a, -maxV, maxV);
          p.vx += (want - p.vx) * (1 - Math.exp(-h * c));
          if (p.stumbleT > 0) p.vx += Math.sin(this.time * 19) * 16 * h; // a stumble makes you wobble
          p.x += p.vx * h; if (Math.abs(p.x) > HW - 0.45) { p.x = clamp(p.x, -HW + 0.45, HW - 0.45); p.vx = 0; }
        }
      }
      if (p.knockT > 0) p.knockT -= dt;
      if (p.climbT > 0) { p.climbT -= dt; }
      this.updateRoute(dt); this.updateDeadWall();
    if ((this._trashT = (this._trashT || 0) + dt) > 2) { this._trashT = 0; this._emptyTrash(); }
    if (this._tip && this.time > this._tipUntil) { this._tip = null; this.ui.prompt(null); }
    this.lessons(); // tips time out (game time, so pausing keeps them)
      // vertical
      if (p.holdT > 0) { p.holdT -= dt; if (!(this.input.holding || this.keyHold)) p.holdT = 0; }
      if (p.slideT > 0) { p.slideT -= dt; if (p.slideT <= 0 && this.state === 'run' && p.y <= 0) this.player.play('run', 0.15); }
      if (p.rollT > 0) { p.rollT -= dt; if (p.rollT <= 0 && this.state === 'run') this.player.play('run', 0.12); }
      if (p.rollCD > 0) p.rollCD -= dt;
      if (p.vaultT > 0) p.vaultT -= dt;
      if (p.iframe > 0) p.iframe -= dt;
      if (p.y > 0 || p.vy > 0) { p.vy -= T.gravity * (p.holdT > 0 && p.vy > 0 ? 0.45 : 1) * dt; p.y += p.vy * dt; if (p.y <= 0) { this.anim && this.anim.event('land', { v: -p.vy }); p.y = 0; p.vy = 0; if (this.state === 'run' && p.slideT <= 0) this.player.play('run', 0.12); } }
      if (p.invuln > 0) p.invuln -= dt;
      if (p.stumbleT > 0) { p.stumbleT -= dt; if (p.stumbleT <= 0 && this.state === 'run') this.player.play('run', 0.15); }
      this.updateTutorial(dt);
      this.unlockDawnMoment();
      this.spawnPatterns();
      this.updateObstacles(dt);
      this.updateOrbs(dt);
      this.updatePursuers(dt);
      this.updateLanterns(dt);
      this.updateRain(dt);
      this.updateDawn(dt);
      this.updateStory(dt);
      this.updateItems(dt);
      this.updateCombat(dt);
      this.updateLoop(dt);
      this.updateChase(dt);
      this.updateGloam(dt);
      this.storyUpdate(dt);
      // combo decay
      if (this.comboT > 0) { this.comboT -= dt; if (this.comboT <= 0) { this.flowEnd(); this.combo = 0; } } // a chain that runs out is banked
      this.flowTick();
      this.meter = clamp(this.meter, 0, 100);
      if (this.meter >= 100) { this.fullGlowT += dt; if (this.fullGlowT >= 10) this.ui.achieve('brightest'); }
      this.score += speed * dt * 1; // 1 point per metre
      // goals
      if (this.mode === 'stage' && this.state === 'run') {
        if (this.stage.boss) { if (!this.bossPhase && this.distance >= this.stage.length) { if (!(this.beforeBoss && this.beforeBoss())) this.spawnBoss(); } }
        else if (this.distance >= this.stage.length) this.clear();
      }
      if (this.mode === 'survival' && this.variant !== 'raid') {
        const cyc = Math.floor(this.distance / SURVIVAL.cycleEvery);
        if (cyc !== this.survivalCycle) { this.survivalCycle = cyc; const L = STAGES.filter((s) => !s.calm); this.switchEnv(L[cyc % L.length]); }
      }
    } else if (this.state === 'dying' || this.state === 'clear') {
      if (this.state === 'clear') { p.z -= 4 * dt; }
      this.endT -= realDt;
      if (this.endT <= 0) this.finish(this.state === 'clear');
    }

    // visuals
    this.player.root.position.set(p.x, p.y, p.z);
    const psi = this.route ? this.route.psi : 0;
    if (psi) { this.player.root.rotation.y = psi; this.player.root.rotation.z = clamp(-psi * 0.22, -0.3, 0.3); }
    else {
      const k = 1 - Math.exp(-dt * 10); const sp = Math.max(6, this.curSpeed || 10);
      this._yaw = (this._yaw || 0) + (-Math.atan2(p.vx, sp) * 0.9 - (this._yaw || 0)) * k;
      this._lean = (this._lean || 0) + (-clamp(p.vx * 0.018, -0.22, 0.22) - (this._lean || 0)) * k;
      this.player.root.rotation.y = this._yaw; this.player.root.rotation.z = this._lean;
      // losing balance: pitch forward and sway, then settle
      this.player.root.rotation.x = p.stumbleT > 0 ? Math.sin(Math.min(1, p.stumbleT / 0.65) * Math.PI) * 0.28 : 0;
    }
    if (p.knockT > 0) this.player.root.rotation.x = -Math.min(0.5, p.knockT * 0.6);
    if (p.climbT > 0) p.y = Math.max(p.y, Math.sin(Math.min(1, 1 - p.climbT / 0.75) * Math.PI) * 2.7);
    if (p.rollT > 0 && !this.player.has('roll')) this.player.root.rotation.z = -(p.rollDir || 1) * (1 - p.rollT / 0.5) * Math.PI * 2;
    if (p.slideT > 0 && !this.player.has('slide')) this.player.root.rotation.x = -0.9; else if (!(p.knockT > 0) && !(p.stumbleT > 0)) this.player.root.rotation.x = 0;
    this.player.root.visible = !(p.invuln > 0 && Math.floor(this.time * 20) % 2 === 0);
    const gsc = (p.dashT > 0 ? 1.6 : 1) * (this.curSpeed ? this.curSpeed / 10 : 1) ** 0.5;
    this.player.update(dt * gsc);
    if (this.anim) {
      let turn = 0; const R = this.route;
      if (R && this.nextTurnCorner) { const c = this.nextTurnCorner(); if (c) { const u = c.zc - p.z; const dir = R.queued || (c.kind === 'L' || c.kind === 'R' ? c.kind : null); if (dir && u > -14 && u < 2) turn = (dir === 'R' ? 1 : -1) * clamp((u + 14) / 10, 0, 1); } }
      const running = this.state === 'run' || this.state === 'cutin';
      const ast = { dt, gsc, speed: running ? (this.curSpeed || 0) : 0, vx: p.vx || 0, vy: p.vy || 0, airborne: p.y > 0.05, dash: p.dashT > 0, hold: this.cb && this.cb.holding ? this.cb.holdT / 0.38 : 0, turn, rootLean: this.player.root.rotation.z, mode: this.state === 'clear' ? 'idle' : 'run', time: this.time };
      this.anim.update(ast); heroDressUpdate(this.dress, ast);
    }
    this.updateDying(dt);
    if (this.state === 'dying' && this.updateGloamCapture) this.updateGloamCapture(dt / 0.35);
    this.glow.position.set(p.x, p.y + 1.0, p.z + 0.1);
    const gs = 0.6 + this.glowK * 2.2 + (this.dawnT > 0 ? 1.5 : 0);
    this.glow.scale.set(gs, gs, 1); this.glow.material.opacity = (0.35 + this.glowK * 0.6) * (this.gFlick || 1);
    if (this.burstT > 0) { this.burstT -= dt; const k = 1 - this.burstT / 0.5; this.burstRing.scale.setScalar(0.5 + k * this.burstR); this.burstRing.material.opacity = 1 - k; this.burstRing.position.set(p.x, 0.3, p.z); }
    this.world.dawn += ((this.dawnT > 0 || this.sunrise ? 1 : 0) - this.world.dawn) * Math.min(1, dt * 3);
    this.world.update(dt, p.z, this.time);
    this.orbs.sync(this.time); if (this.orbsL) { this.orbsL.sync(this.time); this.orbsR.sync(this.time); }
    this.shards.update(dt);
    this.updateCamera(realDt);
    this.ui.hud(this);
  }

  updateStory(dt) {
    if (this.mode !== 'stage') return;
    const st = this.stage, L = st.length, d = this.distance;
    const beats = st.beats || [];
    if (this.beatIdx < beats.length && d >= beats[this.beatIdx][0] * L && !this.tutorial && !(this.time - (this._beatAt || -99) < 7)) {
      this._beatAt = this.time;
      const [, who, text] = beats[this.beatIdx++]; this.ui.caption(who, text); if (this.sty) this.storyBeat();
    }
    const p = this.p;
    for (const fr of this.frags) {
      if (fr.done) continue;
      const z = -fr.f * L;
      if (!fr.mesh && z > p.z - T.spawnAhead) {
        fr.x = rand(-HW + 1.2, HW - 1.2); fr.y = fr.i === 1 ? 2.4 : 1.1; fr.z = z;
        const g = new THREE.Group();
        const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.34), new THREE.MeshBasicMaterial({ color: 0xffd070 }));
        core.scale.set(1, 1.35, 1); g.add(core);
        const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: GLOW.warm, color: 0xffc060, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
        halo.scale.set(2.6, 2.6, 1); g.add(halo);
        const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.35, 9, 8, 1, true), new THREE.MeshBasicMaterial({ color: 0xffd890, transparent: true, opacity: 0.25, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
        beam.position.y = 4.2; g.add(beam);
        g.position.set(fr.x, fr.y, fr.z); this.scene.add(g); fr.mesh = g;
        if (fr.i !== 1) this.place(this.pick(st.obstacles, true), fr.x + (fr.x > 0 ? -2.2 : 2.2), fr.z - 0.5);
      }
      if (fr.mesh) {
        fr.mesh.rotation.y += dt * 2; fr.mesh.position.y = fr.y + Math.sin(this.time * 3 + fr.i) * 0.15;
        const dx = fr.x - p.x, dz = fr.z - p.z, dy = fr.y - (p.y + 0.9);
        if (Math.abs(dx) < 1.0 && Math.abs(dz) < 1.0 && Math.abs(dy) < 1.1) this.takeFragment(fr);
        else if (fr.z > p.z + 6) { this.scene.remove(fr.mesh); fr.mesh = null; fr.done = true; }
      }
    }
  }
  takeFragment(fr) {
    fr.done = true; this.scene.remove(fr.mesh); fr.mesh = null; this.fragsFound++;
    const id = this.stage.id; save.data.fragments = save.data.fragments || {};
    const list = save.data.fragments[id] = save.data.fragments[id] || [];
    if (!list.includes(fr.i)) list.push(fr.i);
    persist();
    this.shards.burst(fr.x, fr.y, fr.z, [0xffd070, 0xfff2c0, 0xffffff], 26, 6);
    this.addScore(1000, 'MEMORY FRAGMENT', 'gold'); this.bumpCombo(3); this.meter += 15;
    audio.sfx('sfx_orb', 1, 0.6); audio.sfx('sfx_dawn', 0.35, 1.5);
    this.ui.caption('Memory ' + list.length + '/3', (this.stage.fragText || [])[fr.i] || '', true);
    if (list.length === 3) setTimeout(() => this.ui.toast('Memory unlocked! Read it in STORY › Memories'), 1800);
    const all = Object.values(save.data.fragments).reduce((a, l) => a + l.length, 0);
    if (all >= 15) this.ui.achieve('keeper');
  }

  switchEnv(stage) {
    this.ui.fade();
    setTimeout(() => {
      const keepFog = stage; this.stage = { ...stage, pursuers: { stalker: { max: 3, every: 7 }, moth: { max: 2, every: 6 } } };
      this.world.build(this.stage); audio.playMusic(keepFog.music === 'mus_boss' ? 'mus_boss' : 'mus_game');
    }, 250);
  }

  updateObstacles(dt) {
    const p = this.p;
    for (const o of this.obstacles) {
      if (o.userData.dead) continue;
      const u = o.userData;
      if (u.branch && this.route && this.route.corners[u.corner] && this.route.corners[u.corner].choice !== u.branch) continue;
      const dz = Math.abs(o.position.z - p.z), dx = Math.abs(o.position.x - p.x);
      if (this.state === 'run' && !this.tutorial && o.position.z < p.z) {
        const ahead = p.z - o.position.z;
        if (u.overhead && ahead < 24) this.tip('slide', 'Swipe Down to Slide!');
        else if (u.vaultable && ahead < 14 && dx < u.hx + 0.6 && this.moveOn('autoVault')) this.tip('vault', 'Swipe Up to Vault!');
      }
      const r = T.playerRadius;
      const overlapping = dz < u.hz + r * 0.7 && dx < u.hx + r * 0.7;
      if (overlapping) {
        if (u.low && p.y > u.h * 0.55) { /* vaulted */ u.vaulted = true; }
        else if (u.overhead && p.slideT > 0) { u.slid = true; }
        else if (u.vaultMe && p.vaultT > 0) { u.vaulted = true; }
        else if (u.overhead && p.iframe > 0) { /* rolled through */ }
        else if (this.activeSkills && this.activeSkills.glide > 0 && u.h < 2.4) { u.vaulted = true; }
        else if (p.dashT > 0 || this.dawnT > 0) { this.breakObstacle(o); continue; }
        else if (!u.hitDone && !u.overhead && this.D && dx > u.hx + r * 0.7 - (this.D.collision.graze || 0)) { u.hitDone = true; this.scrape(o); }
        else if (!u.hitDone) { u.hitDone = true; const sev = this.obstacleSeverity(o, dx); if (this.hitPlayer(u.type === 'beam' ? 'beam' : 'obstacle', sev) && u.type !== 'low' && this.state === 'run') this.breakObstacle(o, true); }
      }
      // near miss when we pass it
      if (!u.passed && o.position.z > p.z + u.hz + 0.3) {
        u.passed = true;
        if (!u.hitDone && this.state === 'run') {
          const clearance = dx - (u.hx + r);
          if (u.overhead && !u.slid && this._tip === 'slide') { this._tip = null; this.ui.prompt(null); }
          if (u.slid) { this.nearMisses++; this.bumpCombo(2); this.addScore(T.nearMissScore, 'SLIDE!', 'cyan'); this.tipDone('slide'); }
          else if (u.vaulted) { this.nearMisses++; this.bumpCombo(u.vaultMe ? 2 : 1); this.addScore(T.nearMissScore * (u.vaultMe ? 1 : 0.6), u.vaultMe ? 'VAULT!' : 'VAULT', u.vaultMe ? 'cyan' : ''); }
          else if (!u.low && clearance < T.nearMissDist && clearance > -0.2) {
            this.nearMisses++; this.bumpCombo(2); this.addScore(T.nearMissScore, 'NEAR MISS!', 'cyan');
            audio.sfx('sfx_near', 0.8); this.slowT = Math.max(this.slowT, T.slowmoNearMiss);
            if (this.nearMisses >= 10) this.ui.achieve('close_call');
          }
        }
      }
    }
    // despawn
    this.obstacles = this.obstacles.filter((o) => {
      if (o.userData.dead) return false;
      if (o.position.z > p.z + T.despawnBehind) { this.scene.remove(o); return false; }
      return true;
    });
  }

  updateOrbs(dt) {
    const p = this.p; const magnet = this.dawnT > 0 ? 3.5 : 1.1;
    const pools = [this.orbs];
    // junction branches have their own light: only the branch you took counts
    if (this.route && this.orbsL) {
      const R = this.route; for (let i = Math.max(0, R.seg - 2); i < R.seg; i++) { const c = R.corners[i]; if (c && c.kind === 'T' && c.choice) pools.push(c.choice === 'L' ? this.orbsL : this.orbsR); }
    }
    for (const pool of pools) for (const it of pool.items) {
      if (!it.alive) continue;
      if (it.z > p.z + 8) { it.alive = false; this.flowMissOrb(); continue; } // a missed orb breaks the light streak
      const dx = it.x - p.x, dy = it.y - (p.y + 1), dz = it.z - p.z;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 < magnet * magnet) {
        it.alive = false; this.meter += T.orbValue; this.orbCount++; this.onEnergy(1); if (this.orbCount === 3) this.tipDone('energy');
        this.score += Math.round(T.orbScore * this.mult); this.bumpCombo(0.25);
        audio.sfx('sfx_orb', 0.45, 1 + Math.min(0.5, (this.combo % 10) * 0.05));
        if (this.tutorial) this.tutorial.orbs++;
        save.data.stats.lumen++;
      }
    }
  }

  updatePursuers(dt) {
    const p = this.p; const g = this.glowK;
    const tutorialHold = this.tutorial && this.tutorial.step < 7;
    const defs = this.stage.pursuers || {};
    if (!tutorialHold && this.dawnT <= 0 && this.state === 'run') {
      for (const [id, def] of Object.entries(defs)) {
        const maxN = this.bossPhase ? Math.min(1, def.max) : this.sty ? Math.ceil(def.max * 0.5) : def.max;
        const count = id === 'stalker' ? this.stalkers.filter((s) => !s.lead).length : id === 'lantern' ? this.lanterns.length : this.moths.length;
        this.spawnTimers[id] -= dt * (1 + g * T.glowSpawnBonus) * this.songK();
        if (this.spawnTimers[id] <= 0) {
          this.spawnTimers[id] = def.every * rand(0.8, 1.2) * (this.D ? this.D.monsters.spawn : 1);
          if (count < maxN) { if (id === 'stalker') this.spawnStalker(); else if (id === 'lantern') this.spawnLantern(); else this.spawnMoth(); }
        }
      }
    }
    // stalkers
    const speed = this.runSpeed;
    for (const s of this.stalkers) {
      if (s.dead) continue;
      const dz = s.z - p.z; s.wob += dt;
      if (s.state === 'chase' || s.state === 'windup' || s.state === 'lunge' || s.state === 'recover') {
        this.steerStalker(s, dt, speed); if (s.dead) continue;
      } else if (s.state === 'astray') {
        this.aiAstray(s, dt, speed); if (s.dead) continue; // took the wrong branch at a junction
      } else if (s.state === 'stun') {
        s.t -= dt; s.z -= speed * 0.35 * dt; s.fall = (s.fall || 0) * Math.exp(-dt * 1.5);
        if (s.t <= 0) { s.state = 'chase'; s.fall = 0; s.char.play('run', 0.2, { speed: 1.1 }); }
      } else if (s.state === 'flee') {
        s.z -= speed * 0.7 * dt;
        s.x += Math.sin(s.wob * 2) * 2 * dt; s.x = clamp(s.x, -HW + 0.6, HW - 0.6);
        if (Math.abs(s.z - p.z) < 1.3 && Math.abs(s.x - p.x) < 1.3) this.shatterStalker(s);
      }
      this.updateActorRoute(s, dt);
      s.char.root.position.set(s.x, (s.y || 0) + (s.hover ? s.hover + Math.sin(s.wob * 3) * 0.12 : 0), s.z);
      s.char.root.rotation.y = (s.yawOff || 0) - (s.ai ? s.ai.face * 0.8 : 0); // turns its head where it is looking
      if (s.kind === 'brute' && s.state === 'chase' && (s.stepT = (s.stepT || 0) - dt) <= 0) { s.stepT = 0.42; const d = s.z - p.z; if (d < 14 && d > 0) { audio.sfx('sfx_hit', 0.25 * (1 - d / 14), 0.42); this.addShake(0.06 * (1 - d / 14)); } }
      s.char.root.rotation.x = s.state === 'stun' ? -(s.fall || 0) : 0;
      s.char.root.rotation.z = s.state === 'chase' ? clamp(-(s.vx || 0) * 0.03, -0.3, 0.3) : 0;
      s.char.update(dt);
    }
    this.stalkers = this.stalkers.filter((s) => !s.dead);
    // moths
    for (const m of this.moths) {
      if (m.dead) continue;
      m.t += dt;
      const dz = p.z - m.z; // >0 while moth is ahead
      if (!m.passed) {
        const closing = speed + 9; const tt = Math.max(0.15, dz / closing);
        this.aiMoth(m, dt, tt, speed); // drifts, then a telegraphed straight dive (ai.js)
        m.z += 9 * dt * this.songK();
        if (dz < -1) this.aiMothPass(m);
        const d = Math.hypot(m.x - p.x, m.z - p.z), dy = Math.abs(m.y - (p.y + (p.slideT > 0 ? 0.2 : 1)));
        if (d < 0.9 && dy < 1.0 && this.state === 'run') { if (this.hitPlayer('moth')) { this.burnMoth(m, true); continue; } }
        if (dz < 0.2 && !m.nearChecked) { m.nearChecked = true; if (d >= 0.9 && d < 2.0 && this.state === 'run') { this.nearMisses++; this.bumpCombo(2); this.addScore(T.nearMissScore, 'NEAR MISS!', 'cyan'); audio.sfx('sfx_near', 0.8); this.slowT = Math.max(this.slowT, T.slowmoNearMiss); } }
      } else {
        m.y += 6 * dt; m.z += 6 * dt;
        if (m.z > p.z + 14) this.aiMothDone(m); // may circle back for another dive
      }
      m.root.position.set(m.x, m.y + Math.sin(m.t * 9) * 0.15, m.z);
      m.root.rotation.z = Math.sin(m.t * 18) * 0.25; m.root.scale.x = (1 + Math.sin(m.t * 18) * 0.18) * (1 + (m.ph === 'dive' ? 0.25 : 0) + (m.flare || 0) * 0.3);
      this.aiMothFx(m, dt);
      m.root.rotation.y = Math.PI;
    }
    this.aiMothClean(); this.moths = this.moths.filter((m) => !m.dead);
    // boss
    const b = this.boss;
    if (b) {
      b.char.update(dt);
      if (b.duel) this.updateDuel(b, dt, speed);
      else if (b.walk > 0) {
        b.walk -= dt; const k = 1 - b.walk / b.walk0;
        const target = p.z - (16 - k * 13.5); b.z += (target - b.z) * Math.min(1, dt * 2); b.x += (p.x * 0.2 - b.x) * Math.min(1, dt);
        b.char.root.rotation.y = Math.PI;
        if (b.walk <= 0) { this.endWalk(); }
        else b.char.root.position.set(b.x, 0, b.z);
      } else if (b.stagger > 0) { b.stagger -= dt; b.z -= speed * 0.4 * dt; }
      else {
        const target = p.z + 3.2; b.z -= speed * dt; b.z += (target - b.z) * Math.min(1, dt * 1.2);
        const side = p.x > 0 ? -1 : 1; b.x += (side * 2.6 - b.x) * Math.min(1, dt * 1.5);
        b.slamT -= dt * this.songK();
        if (b.slamT <= 0 && this.state === 'run' && this.dawnT <= 0) {
          b.slamT = this.stage.boss.slamEvery * rand(0.85, 1.15) * (b.hp === 1 ? 0.75 : 1) * (this.D ? this.D.boss : 1);
          b.char.play('slam', 0.1, { once: true, speed: 1.4 }); b.anim && b.anim.event('slam');
          this.after(this.sty ? 0.8 : 0.45, () => { if (this.boss === b && this.state === 'run') { this.spawnRing(b); b.char.play('run', 0.3, { speed: 0.9 }); } });
          if (this.stage.boss.ring !== 'gap') this.ui.warn('jump');
        }
      }
      if (this.boss === b && !(b.walk > 0)) b.char.root.position.set(b.x, 0, b.z);
      // boss body language: breathing, head tracking you, rearing up before a slam, flinching, rage at low health
      if (b.anim && this.boss === b) {
        const maxHp = this.variant === 'raid' ? (b.maxHp || b.hp) : this.stage.boss.hp; const lowHp = this.variant === 'raid' ? ((this.raidDmg + (this.allyDmg || 0)) / Math.max(1, b.hpMax || 3000)) > 0.5 : (b.hp <= 1 && maxHp > 1);
        b.anim.update({ dt, tele: b.walk > 0 || b.stagger > 0 ? 0 : clamp(1 - b.slamT / 0.6, 0, 1), rage: lowHp ? 1 : 0, lookX: p.x - b.x });
      }
    }
    for (const r of this.rings) {
      r.z -= (speed + this.stage.boss.ringSpeed * this.songK() / Math.sqrt(this.D ? this.D.boss : 1)) * dt; r.mesh.position.z = r.z; r.mesh.position.x = 0;
      const k = clamp((r.z0 - r.z) / 4, 0, 1); if (r.type !== 'gap') r.mesh.scale.set(k, 1, 1); else r.mesh.scale.set(1, k, 1);
      if (!r.done && r.z < p.z) {
        r.done = true;
        const hit = r.type === 'gap' ? Math.abs(p.x - r.gapX) > 1.0 : p.y < 0.35;
        if (hit && p.dashT <= 0 && this.dawnT <= 0) this.hitPlayer('ring');
        else { this.nearMisses++; this.bumpCombo(2); this.addScore(T.nearMissScore, 'DODGE!', 'cyan'); audio.sfx('sfx_near', 0.8); }
      }
      if (r.z < p.z - 30) { r.dead = true; this.scene.remove(r.mesh); }
    }
    this.rings = this.rings.filter((r) => !r.dead);
  }

  spawnRing(b) {
    const B = this.stage.boss; const g = new THREE.Group();
    const type = B.ring === 'gap' ? 'gap' : B.ring === 'mix' && b.hp < B.hp && Math.random() < 0.5 ? 'gap' : 'jump';
    const rz = this.p.z + (this.sty ? 18 : 14); let gapX = 0;
    if (type === 'jump') {
      const band = new THREE.Mesh(new THREE.BoxGeometry(HW * 2 + 0.8, 0.5, 0.35), new THREE.MeshBasicMaterial({ color: 0xff3ac8, transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false }));
      band.position.y = 0.25; g.add(band);
      const top = new THREE.Mesh(new THREE.BoxGeometry(HW * 2 + 0.8, 0.12, 0.5), new THREE.MeshBasicMaterial({ color: 0x1a0a2a })); top.position.y = 0.06; g.add(top);
    } else {
      // a wall of sound with one gap: steer through it (jumping won't help)
      gapX = rand(-HW + 1.4, HW - 1.4); const gw = 2.4;
      const mat = new THREE.MeshBasicMaterial({ color: 0xff6aa0, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false });
      const L = (gapX - gw / 2) - (-HW - 0.4), R = (HW + 0.4) - (gapX + gw / 2);
      if (L > 0.05) { const m = new THREE.Mesh(new THREE.BoxGeometry(L, 2.6, 0.3), mat); m.position.set(-HW - 0.4 + L / 2, 1.3, 0); g.add(m); }
      if (R > 0.05) { const m = new THREE.Mesh(new THREE.BoxGeometry(R, 2.6, 0.3), mat); m.position.set(HW + 0.4 - R / 2, 1.3, 0); g.add(m); }
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: GLOW.cyan, color: 0xffffff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      halo.scale.set(3, 3, 1); halo.position.set(gapX, 1.3, 0); g.add(halo);
    }
    g.position.set(0, 0, rz); this.scene.add(g);
    this.rings.push({ mesh: g, z: rz, z0: rz, done: false, type, gapX });
    this.addShake(0.5); audio.sfx('sfx_hit', 0.7, 0.6);
    this.shards.burst(b.x, 0.3, b.z - 1, [0x1a0a2a, 0xff3ac8], 22, 6);
  }

  startDawn() {
    // your light wins: night (and Dawnbreak) clears any curse you were carrying
    for (const id of Object.keys(this.status || {})) this.clearStatus(id, true);
    this.state = 'run'; this.timeScale = 1;
    this.dawnT = T.dawnDuration; this.dawnShatters = 0;
    this.ui.flash('white'); this.addShake(0.8); this.ui.speedLines(1.2); this.ui.dawn(true);
    const p = this.p; let i = 0;
    for (const s of this.stalkers) { s.state = 'flee'; s.z = p.z - Math.min(12 + i * 7, Math.max(6, this.roomAhead() - 2 - i)); s.x = rand(-HW + 1, HW - 1); i++; s.char.play('run', 0.1, { speed: 1.4 }); }
    for (const m of this.moths) if (!m.dead) this.burnMoth(m);
    for (const l of this.lanterns) if (!l.dead) this.freeLantern(l);
    for (let k = 0; k < 10; k++) this.orbs.spawn(rand(-HW + 1, HW - 1), 1, p.z - 10 - k * 3);
    this.onDawnStart();
    if (this.boss && this.boss.duel) this.duelDawn(this.boss);
    else if (this.boss && !(this.boss.walk > 0) && this.variant !== 'raid') {
      const b = this.boss, B = this.stage.boss; b.hp--; b.stagger = this.sty ? 3.2 : 2.2; b.char.play('hit', 0.05, { once: true }); b.anim && b.anim.event('hit', { heavy: true });
      this.shards.burst(b.x, 3, b.z, [0xffffff, 0xfff2c0, 0x1a0a2a], 40, 9);
      this.ui.bossBar(b.hp, B.hp); this.addScore(2000, 'MASK CRACK!', 'gold'); this.ui.impact();
      for (const r of this.rings) { r.dead = true; this.scene.remove(r.mesh); }
      if (b.hp > 0) {
        if (B.phases) this.enterPhase(B.hp - b.hp);
        else if (B.cracks && B.cracks[B.hp - b.hp - 1]) { const [who, text] = B.cracks[B.hp - b.hp - 1]; this.after(0.6, () => this.ui.caption(who, text)); }
      } else if (B.final) {
        this.after(0.9, () => { if (this.boss === b) this.startWalk(); });
      } else {
        this.defeatAnim(b); this.shards.burst(b.x, 2, b.z, [0xffffff, 0xfff2c0, 0x9ff6ff], 80, 12); this.boss = null;
        this.addScore(5000, 'SONG FINISHED', 'gold');
        if (B.cracks) { const last = B.cracks[B.cracks.length - 1]; this.ui.caption(last[0], last[1]); }
        this.after(0.9, () => this.state === 'run' && this.clear());
      }
    }
  }
  updateDawn(dt) {
    if (this.dawnT <= 0) return;
    this.dawnT -= dt;
    if (this.dawnShatters >= 4) this.ui.achieve('shatter');
    if (this.dawnT <= 0) {
      this.ui.dawn(false);
      for (const s of this.stalkers) if (s.state === 'flee') { s.dead = true; this.scene.remove(s.char.root); this.shards.burst(s.x, 1, s.z, [0x1a0a2a, 0x5a2a8a], 10, 3); }
      this.spawnTimers.stalker = 3;
    }
  }

  updateCamera(dt) {
    const p = this.p; if (!p) return;
    const cutin = this.state === 'cutin';
    const bossCam = this.bossPhase && this.boss && !this.boss.duel; // the Keeper stays ahead: the run camera frames it, and stays under the hanging lanterns
    const tgt = this._ct || (this._ct = new THREE.Vector3()); const look = this._cl || (this._cl = new THREE.Vector3());
    const cine = this.cine && this.boss;
    const R = this.route; const psi = R ? R.psi : 0;
    // wider framing as a corner or junction comes up, so you can read the way ahead
    let wide = 0;
    if (R && !cine && !cutin && !bossCam) { const c = this.nextTurnCorner(); if (c) { const u = c.zc - p.z; if (u > -26 && u < HW + 1) wide = clamp((u + 26) / 14, 0, 1); } }
    this._wide = (this._wide || 0) + (wide - (this._wide || 0)) * Math.min(1, dt * 3);
    const back = 5.4 + this._wide * 1.4, up = 3.1 + this._wide * 0.7;
    // the camera swings with the body through a corner (a little behind it)
    const a = psi * 0.8; const sb = Math.sin(a), cb = Math.cos(a);
    if (cine) { const b = this.boss; tgt.set(b.x + 2.6, 3.0, b.z - 9.5); } else if (cutin) tgt.set(p.x + 1.6, p.y + 1.5, p.z - 3.2); else if (bossCam) tgt.set(p.x * 0.4, 5.0 + p.y * 0.3, p.z + 8.2); else tgt.set(p.x * 0.6 + sb * back, up + p.y * 0.35 - (p.slideT > 0 ? 0.5 : 0), p.z + cb * back);
    if (this.state === 'dying' && this.updateCaptureCam && this.updateCaptureCam(tgt, look)) { /* look-back at what caught you */ }
    else if (cine) look.set(this.boss.x, 2.6, this.boss.z); else if (cutin) look.set(p.x, p.y + 1.3, p.z); else look.set(p.x * 0.75 - sb * 7, 1.25 + p.y * 0.3, p.z - cb * 7);
    if (this._camOverride) { const o = this._camOverride, p2 = this.p; tgt.set(p2.x + o[0], o[1], p2.z + o[2]); look.set(p2.x + o[3], o[4], p2.z + o[5]); } // test hook
    // track space -> world (the street you are in)
    const F = this.frameOf(R ? R.seg : 0); if (F) { tgt.applyMatrix4(F); look.applyMatrix4(F); }
    if (this._camReset) { this._camReset = false; this.camPos.copy(tgt); this.camLook.copy(look); }
    const k = 1 - Math.exp(-dt * (cutin ? 10 : cine ? 4 : 7));
    this.camPos.lerp(tgt, k); this.camLook.lerp(look, Math.min(1, k * 1.3));
    if (R) this.keepCameraInStreet(this.camPos); // never inside a wall
    this.camera.position.copy(this.camPos);
    if (this.shake > 0) { this.shake = Math.max(0, this.shake - dt * 3.2); const s = Math.min(0.6, this.shake) * 0.16; const t = this.time; this.camera.position.x += (Math.sin(t * 23) * 0.6 + Math.sin(t * 37) * 0.4) * s; this.camera.position.y += (Math.sin(t * 29) * 0.6 + Math.sin(t * 13) * 0.4) * s * 0.7; }
    if (this.status && this.status.daze > 0) { const w = Math.min(1, this.status.daze) * 0.6; this.camera.position.x += Math.sin(this.time * 2.3) * w; this.camera.position.y += Math.sin(this.time * 3.1) * w * 0.4; }
    this.camera.lookAt(this.camLook);
    if (psi && !save.data.settings.reduceMotion) this.camera.rotateZ(clamp(-psi * 0.09, -0.14, 0.14)); // bank into the turn
    if (this.status && this.status.daze > 0) this.camera.rotateZ(Math.sin(this.time * 1.7) * 0.12 * Math.min(1, this.status.daze));
    const fovT = (this.p.dashT > 0 || this.dawnT > 0) ? 78 : (this.danger && this.danger.on ? 72 : 68) + this._wide * 5;
    this.camera.fov += (fovT - this.camera.fov) * Math.min(1, dt * 5); this.camera.updateProjectionMatrix();
    // the sky follows where the camera looks
    const fx = this.camLook.x - this.camPos.x, fz = this.camLook.z - this.camPos.z;
    const halfH = Math.atan(Math.tan(this.camera.fov * Math.PI / 360) * this.camera.aspect);
    this.world.followCamera(this.camPos, Math.atan2(-fx, -fz), dt, halfH);
  }

  finish(cleared) {
    if (cleared) this.flowEnd(false, true); // bank the chain you finished with
    this.state = 'idle'; this.cleanupGloam && this.cleanupGloam(); this.storyEnd();
    const id = this.mode === 'survival' ? (this.variant && this.variant !== 'pursuit' ? this.variant : 'survival') : this.stage.id;
    const par = this.mode === 'survival' ? SURVIVAL.par : this.stage.par;
    const score = Math.round(this.score);
    let rank = 'D'; for (const [l, k] of RANKS) if (score >= par * k) { rank = l; break; }
    rank = capRank(rank, cleared, this.mode); // a failed chapter can earn at most C
    const prev = save.data.best[id] || 0; const isPB = score > prev;
    if (isPB) save.data.best[id] = score;
    save.data.stats.bestDistance = Math.max(save.data.stats.bestDistance, Math.round(this.distance));
    const unlocks = [];
    if (cleared && this.mode === 'stage') {
      const ach = { market: 'first_light', canal: 'night_owl' }[this.stage.id];
      if (ach) this.ui.achieve(ach);
      if (this.hero.id === 'kenta') this.ui.achieve('duo');
      if (save.data.unlocked.stage < this.stageIndex + 2 && this.stageIndex + 1 < STAGES.length) { save.data.unlocked.stage = this.stageIndex + 2; unlocks.push(`Stage ${this.stageIndex + 2}: ${STAGES[this.stageIndex + 1].name}`); }
      if (this.stageIndex === 0) {
        if (!save.data.unlocked.survival) { save.data.unlocked.survival = true; unlocks.push('Survival mode'); }
        if (!save.data.unlocked.burst) { save.data.unlocked.burst = true; unlocks.push('Ability: Lantern Burst'); }
      }
      if (this.stageIndex === 1 && !save.data.unlocked.kenta) { save.data.unlocked.kenta = true; unlocks.push('Hero: Kenta'); }
    }
    if (this.mode === 'survival' && this.distance >= 1500) this.ui.achieve('marathon');
    persist();
    const R = ({
      cleared, mode: this.mode, stage: this.stage, stageIndex: this.stageIndex, hero: this.hero, score, rank, isPB, best: Math.max(prev, score),
      distance: Math.round(this.distance), orbs: this.orbCount, freed: this.freed, frags: ((save.data.fragments || {})[this.stage.id] || []).length, hasFrags: this.mode === 'stage' && !!this.stage.fragments, nearMisses: this.nearMisses, shatters: this.shatters, maxCombo: Math.floor(this.maxCombo), unlocks,
    });
    R.variant = this.variant; R.endReason = cleared ? null : this.endReason; this.loopRewards(R); this.flowResults(R);
    R.diff = this.diffId; R.diffName = this.D.name; R.diffMult = this.D.mult;
    if (this.variant !== 'raid' && !this.tutorial && score > 0) {
      const days = R.loop ? R.loop.cycles + 1 : 1;
      R.board = Boards.submit({ name: save.data.playerName || 'Courier', score, distance: this.distance, days, diff: this.diffId, mode: id });
    }
    persist();
    this.ui.results(R);
  }

  unlockDawnMoment() {
    if (save.data.unlocked.dawn || this.mode !== 'stage' || this.stageIndex !== 0) return;
    if (this.distance > this.stage.length * 0.55 && this.state === 'run') {
      save.data.unlocked.dawn = true; persist();
      this.meter = 100;
      this.ui.banner('DAWNBREAK UNLOCKED', 'Full glow? Tap DAWN to turn the chase around!');
      this.ui.prompt('Tap DAWN!', 'dawn');
      this.awaitDawn = true;
      if (this.stalkers.length < 2) { this.spawnStalker(true); this.spawnStalker(true); }
    }
  }
}
installItems(Game);
installCombat(Game);
installDuel(Game);
installLoop(Game);
installChase(Game);
installRoute(Game);
installGloam(Game);
installAI(Game);
installStoryMode(Game);
installFlow(Game);
// 3.10: the ASMR audio layer (asmr.js, loaded as its own script) wraps game and audio methods
if (window.LLASMR) window.LLASMR(Game, audio, save, persist);
