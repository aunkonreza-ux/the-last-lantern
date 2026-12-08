// Item pickups, the quick hotbar and every item's in-run effect.
// Installed onto Game.prototype so game.js stays readable.
import * as THREE from 'three';
import { TUNING as T } from './config.js';
import { GLOW } from './world.js';
import { audio } from './audio.js';
import { save } from './save.js';
import { ITEMS, STAGE_ITEMS, DROPS, add, consume, count, granted, grant, hotbar } from './items.js';

const HW = T.streetHalfWidth;
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
let sheet = null;
const ICONS = {};
function iconTex(id) {
  if (ICONS[id]) return ICONS[id];
  if (!sheet) { sheet = new THREE.TextureLoader().load('assets/ui/items.jpg'); sheet.colorSpace = THREE.SRGBColorSpace; }
  const k = ITEMS[id].icon; const t = sheet.clone(); t.needsUpdate = true;
  t.repeat.set(1 / 3, 1 / 3); t.offset.set((k % 3) / 3, 1 - (Math.floor(k / 3) + 1) / 3);
  return (ICONS[id] = t); // one texture per item type, reused
}
const COOLDOWN = 0.9; // seconds between any two items

export function installItems(Game) {
  const P = Game.prototype;

  P.initItems = function () {
    this.pickups = []; this.projectiles = []; this.itemCD = 0; this.shieldT = 0; this.songT = 0; this.seals = [];
    this.dropT = rand(16, 24);
    if (this.mode === 'stage') {
      for (const [id, frac, n] of STAGE_ITEMS[this.stage.id] || []) {
        const key = `${this.stage.id}:${id}:${frac}`;
        if (!granted(key)) this.pickups.push({ id, n, key, z: -frac * this.stage.length, story: true });
      }
    }
    if (!this.shield) {
      this.shield = new THREE.Mesh(new THREE.SphereGeometry(1.05, 24, 16), new THREE.MeshBasicMaterial({ color: 0x6af0ff, transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending }));
    }
    this.shield.visible = false; this.scene.add(this.shield);
  };
  P.cleanupItems = function () {
    for (const pk of this.pickups || []) if (pk.mesh) this.scene.remove(pk.mesh);
    for (const pr of this.projectiles || []) this.scene.remove(pr.mesh);
    for (const s of this.seals || []) this.scene.remove(s.mesh);
    if (this.shield) this.scene.remove(this.shield);
    this.pickups = []; this.projectiles = []; this.seals = [];
  };
  P.songK = function () { return this.songT > 0 ? 0.5 : 1; };

  // ---------- pickups ----------
  P.makePickupMesh = function (id) {
    const g = new THREE.Group();
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: GLOW.warm, color: ITEMS[id].color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    halo.scale.set(2.8, 2.8, 1); g.add(halo);
    const icon = new THREE.Sprite(new THREE.SpriteMaterial({ map: iconTex(id), transparent: false, depthWrite: true }));
    icon.scale.set(1.05, 1.05, 1); g.add(icon);
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.75, 0.9, 32), new THREE.MeshBasicMaterial({ color: ITEMS[id].color, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }));
    g.add(ring); g.userData.ring = ring;
    return g;
  };
  P.updatePickups = function (dt) {
    const p = this.p;
    if (this.state === 'run' && !this.tutorial && !this.sealed) {
      this.dropT -= dt;
      if (this.dropT <= 0) {
        this.dropT = rand(20, 30);
        const tot = DROPS.reduce((a, d) => a + d[1], 0); let r = Math.random() * tot; let pick = DROPS[0];
        for (const d of DROPS) { r -= d[1]; if (r <= 0) { pick = d; break; } }
        this.pickups.push({ id: pick[0], n: pick[2], z: p.z - T.spawnAhead + 5, story: false });
      }
    }
    for (const pk of this.pickups) {
      if (pk.done) continue;
      if (!pk.mesh && pk.z > p.z - T.spawnAhead) {
        pk.x = rand(-HW + 1.2, HW - 1.2); pk.y = 1.2;
        pk.mesh = this.makePickupMesh(pk.id); pk.mesh.position.set(pk.x, pk.y, pk.z); this.scene.add(pk.mesh);
      }
      if (!pk.mesh) continue;
      pk.mesh.position.y = pk.y + Math.sin(this.time * 3 + pk.z) * 0.18;
      const ring = pk.mesh.userData.ring; ring.rotation.z += dt * 2; ring.lookAt(this.camera.position);
      // gentle magnet so story items are easy to grab
      const dz = pk.z - p.z;
      if (dz < 0 && dz > -6) pk.x += clamp(p.x - pk.x, -2.2 * dt, 2.2 * dt);
      pk.mesh.position.x = pk.x;
      if (Math.abs(pk.x - p.x) < 1.25 && Math.abs(dz) < 1.25) this.takePickup(pk);
      else if (dz > 6) { pk.done = true; this.scene.remove(pk.mesh); }
    }
    this.pickups = this.pickups.filter((pk) => !pk.done);
  };
  P.takePickup = function (pk) {
    pk.done = true; this.scene.remove(pk.mesh);
    const total = add(pk.id, pk.n); if (pk.key) grant(pk.key);
    const it = ITEMS[pk.id];
    this.shards.burst(pk.x, pk.y, pk.z, [it.color, 0xffffff, 0xffd070], 22, 5);
    audio.sfx('sfx_orb', 1, 0.8); audio.sfx('sfx_dawn', 0.3, 1.8);
    this.ui.itemGet(pk.id, pk.n, total, pk.story);
    this.ui.renderHotbar(this);
  };

  // ---------- using items ----------
  P.canUseItem = function (id) {
    return !!id && this.state === 'run' && !this.sealed && this.itemCD <= 0 && count(id) > 0 && ITEMS[id].kind !== 'relic';
  };
  P.useSlot = function (i) { const id = hotbar()[i]; return this.useItem(id); };
  P.useItem = function (id) {
    if (!this.canUseItem(id)) { if (id && this.sealed) this.ui.pop('Not now. Just reach her.', 'bad'); return false; }
    if (!consume(id)) return false;
    this.itemCD = COOLDOWN; this.lastItem = id;
    const fx = this['fx_' + id]; if (fx) fx.call(this);
    this.ui.renderHotbar(this);
    return true;
  };
  P.threatsAhead = function (range) {
    const p = this.p; const list = [];
    for (const s of this.stalkers) if (!s.dead && s.state !== 'flee') list.push({ kind: 's', o: s, x: s.x, z: s.z, y: 1 });
    for (const m of this.moths) if (!m.dead && !m.passed) list.push({ kind: 'm', o: m, x: m.x, z: m.z, y: m.y });
    for (const l of this.lanterns) if (!l.dead) list.push({ kind: 'l', o: l, x: l.x, z: l.z, y: l.y });
    if (this.boss && !(this.boss.walk > 0)) list.push({ kind: 'b', o: this.boss, x: this.boss.x, z: this.boss.z, y: 2.5 });
    return list.filter((t) => Math.abs(t.z - p.z) < range);
  };
  P.hitThreat = function (t, power) {
    if (t.kind === 's') this.shatterStalker(t.o);
    else if (t.kind === 'm') this.burnMoth(t.o);
    else if (t.kind === 'l') this.freeLantern(t.o);
    else if (t.kind === 'b') this.staggerBoss(power);
  };
  P.staggerBoss = function (sec) {
    const b = this.boss; if (!b || b.walk > 0) return;
    b.stagger = Math.max(b.stagger, sec); b.slamT = Math.max(b.slamT, sec + 1.5);
    if (this.variant === 'raid') { this.raidDmg += Math.round(sec * 25); this.raidCheck(); }
    b.char.play('hit', 0.05, { once: true });
    for (const r of this.rings) { r.dead = true; this.scene.remove(r.mesh); }
    this.meter += 20; this.shards.burst(b.x, 3, b.z, [0xffffff, 0x9ff6ff], 24, 7);
    this.addScore(600, 'STAGGER', 'cyan'); this.ui.impact();
  };
  P.trail = function (from, to, color, life = 0.25) {
    const d = new THREE.Vector3().subVectors(to, from); const len = d.length();
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, len, 6, 1, true), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending }));
    m.position.copy(from).addScaledVector(d, 0.5); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
    this.scene.add(m); this.projectiles.push({ mesh: m, t: life, life, fade: true });
  };

  P.fx_axe = function () {
    const p = this.p; this.player.play('slash', 0.06, { once: true, speed: 1.5 });
    audio.sfx('sfx_burst', 1, 0.7); this.addShake(0.5); this.ui.flash('cyan'); this.ui.slashFx();
    const arc = new THREE.Mesh(new THREE.RingGeometry(1.6, 3.6, 40, 1, Math.PI * 0.15, Math.PI * 0.7), new THREE.MeshBasicMaterial({ color: 0x9ff6ff, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }));
    arc.rotation.x = -Math.PI / 2; arc.position.set(p.x, 1.0, p.z - 1); this.scene.add(arc); this.projectiles.push({ mesh: arc, t: 0.35, life: 0.35, fade: true, grow: 1.8 });
    for (const o of this.obstacles) { if (o.userData.dead) continue; const dz = p.z - o.position.z; if (dz > -1 && dz < 7 && Math.abs(o.position.x - p.x) < 4) this.breakObstacle(o); }
    for (const t of this.threatsAhead(10)) if (t.kind === 'b' || (p.z - t.z > -3 && Math.abs(t.x - p.x) < 4.5)) this.hitThreat(t, 2.2);
  };
  P.fx_shard = function () {
    const R = 12; audio.sfx('sfx_dawn', 0.7, 1.3); this.ui.flash('white'); this.addShake(0.4);
    this.burstRing.position.set(this.p.x, 0.3, this.p.z); this.burstT = 0.5; this.burstR = R;
    for (const t of this.threatsAhead(R)) if (t.kind !== 'b') this.hitThreat(t);
    this.meter += 30; this.player.play('cast', 0.08, { once: true, speed: 1.6 });
  };
  P.fx_talisman = function () {
    const p = this.p; const ts = this.threatsAhead(30).filter((t) => t.kind === 's' || t.kind === 'b' || t.kind === 'l');
    ts.sort((a, b) => Math.abs(a.z - p.z) - Math.abs(b.z - p.z)); const t = ts[0];
    this.player.play('throw', 0.06, { once: true, speed: 1.5 });
    audio.sfx('sfx_dash', 0.8, 0.7);
    if (!t) { this.ui.pop('No Hollow nearby', 'bad'); return; }
    const circle = new THREE.Mesh(new THREE.RingGeometry(0.9, 1.3, 6), new THREE.MeshBasicMaterial({ color: 0xff5a5a, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }));
    circle.rotation.x = -Math.PI / 2; this.scene.add(circle);
    this.trail(new THREE.Vector3(p.x, p.y + 1.2, p.z), new THREE.Vector3(t.x, t.y, t.z), 0xff6a6a);
    if (t.kind === 's') { t.o.state = 'stun'; t.o.t = 5; t.o.char.play('hit', 0.05, { once: true }); this.seals.push({ mesh: circle, o: t.o, t: 5 }); }
    else if (t.kind === 'b') { this.staggerBoss(4); this.seals.push({ mesh: circle, o: t.o, t: 4, big: true }); }
    else { this.freeLantern(t.o); this.seals.push({ mesh: circle, o: t.o, t: 0.6 }); }
    this.addScore(300, 'SEALED', 'gold');
  };
  P.fx_bomb = function () {
    const p = this.p; this.player.play('throw', 0.06, { once: true, speed: 1.4 });
    const m = new THREE.Group(); m.add(new THREE.Mesh(new THREE.SphereGeometry(0.32, 12, 8), new THREE.MeshBasicMaterial({ color: 0xffa040 })));
    const h = new THREE.Sprite(new THREE.SpriteMaterial({ map: GLOW.warm, color: 0xffa040, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })); h.scale.set(1.6, 1.6, 1); m.add(h);
    m.position.set(p.x, p.y + 1.4, p.z); this.scene.add(m);
    const sp = this.curSpeed || 10;
    this.projectiles.push({ mesh: m, kind: 'bomb', x: p.x, y: p.y + 1.4, z: p.z, vx: 0, vy: 6, vz: -(sp + 12 / 0.8), t: 0.8 });
    audio.sfx('sfx_dash', 0.7, 0.6);
  };
  P.explode = function (x, z) {
    const R = 5; audio.sfx('sfx_burst', 1, 0.6); this.addShake(0.6); this.ui.impact();
    this.shards.burst(x, 0.8, z, [0xffa040, 0xffd070, 0xffffff, 0x3a1a0a], 40, 9);
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.8, 1, 40), new THREE.MeshBasicMaterial({ color: 0xffb060, transparent: true, opacity: 1, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }));
    ring.rotation.x = -Math.PI / 2; ring.position.set(x, 0.4, z); this.scene.add(ring); this.projectiles.push({ mesh: ring, t: 0.4, life: 0.4, fade: true, grow: R });
    for (const o of this.obstacles) if (!o.userData.dead && Math.hypot(o.position.x - x, o.position.z - z) < R) this.breakObstacle(o);
    for (const t of this.threatsAhead(60)) if (Math.hypot(t.x - x, t.z - z) < R + (t.kind === 'b' ? 2 : 0)) this.hitThreat(t, 2.5);
  };
  P.fx_kunai = function () {
    const p = this.p; this.player.play('throw', 0.05, { once: true, speed: 1.8 });
    const m = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.7, 6), new THREE.MeshBasicMaterial({ color: 0xc58bff }));
    m.rotation.x = -Math.PI / 2; m.position.set(p.x, p.y + 1.2, p.z - 0.6); this.scene.add(m);
    this.projectiles.push({ mesh: m, kind: 'kunai', x: p.x, y: p.y + 1.2, z: p.z - 0.6, vz: -((this.curSpeed || 10) + 45), t: 0.9 });
    audio.sfx('sfx_dash', 0.6, 1.8);
  };
  P.fx_charm = function () {
    this.shieldT = 10; this.shield.visible = true; audio.sfx('sfx_dawn', 0.5, 1.6); this.ui.pop('WARD UP', 'cyan');
  };
  P.fx_arrow = function () {
    const p = this.p; const ts = this.threatsAhead(70).filter((t) => t.z < p.z + 2 || t.kind === 'b');
    ts.sort((a, b) => a.z - b.z); const t = ts[0];
    this.player.play('throw', 0.05, { once: true, speed: 1.6 });
    audio.sfx('sfx_near', 1, 1.4);
    const to = t ? new THREE.Vector3(t.x, t.y, t.z) : new THREE.Vector3(p.x, 1.4, p.z - 60);
    this.trail(new THREE.Vector3(p.x, p.y + 1.3, p.z), to, 0x9ff6ff, 0.35);
    if (t) { this.hitThreat(t, 2.5); this.shards.burst(t.x, t.y, t.z, [0x9ff6ff, 0xffffff], 18, 6); }
    else this.ui.pop('Nothing to hit', 'bad');
  };
  P.fx_song = function () {
    this.songT = 6; audio.sfx('sfx_dawn', 0.6, 0.8); this.ui.pop('SLOW SONG', 'gold'); this.ui.caption('Miu', 'La, la, laaa... see? Everything slows down when you listen.');
  };
  // relic: takes the first stumble that would let a pursuer close in. Never saves you from a hard crash or a capture.
  P.tryCrane = function () {
    if (count('crane') <= 0) return false;
    consume('crane'); this.p.invuln = 1.2; if (this.pd != null) this.pd = Math.max(this.pd, 12);
    for (const s of this.stalkers) if (!s.dead && s.z - this.p.z < 6) { s.state = 'stun'; s.t = 1.2; s.z = this.p.z + 8; }
    this.ui.flash('white'); this.ui.banner('THE PAPER CRANE UNFOLDS', 'It catches your stumble and scares the Hollows back');
    audio.sfx('sfx_dawn', 1, 1.1); this.shards.burst(this.p.x, 1.5, this.p.z, [0xffffff, 0xffd070], 40, 6);
    this.ui.renderHotbar(this); return true;
  };
  P.tryShield = function () {
    if (this.shieldT <= 0) return false;
    if (this.shieldHits > 1) { this.shieldHits--; this.p.invuln = 0.8; this.ui.pop('WARD HOLDS', 'cyan'); return true; }
    this.shieldT = 0; this.shieldHits = 0; this.shield.visible = false; this.p.invuln = 0.8;
    this.ui.pop('BLOCKED', 'cyan'); audio.sfx('sfx_near', 1, 0.8); this.shards.burst(this.p.x, 1, this.p.z, [0x6af0ff, 0xffffff], 20, 5);
    return true;
  };

  P.updateItems = function (dt) {
    const p = this.p;
    if (this.itemCD > 0) this.itemCD -= dt;
    if (this.songT > 0) { this.songT -= dt; }
    if (this.shieldT > 0) { this.shieldT -= dt; this.shield.position.set(p.x, p.y + 0.95, p.z); this.shield.material.opacity = 0.16 + Math.sin(this.time * 8) * 0.06 + (this.shieldT < 2 ? Math.sin(this.time * 30) * 0.08 : 0); if (this.shieldT <= 0) this.shield.visible = false; }
    this.updatePickups(dt);
    for (const s of this.seals) {
      s.t -= dt; const o = s.o; const x = o.x, z = o.z;
      s.mesh.position.set(x, 0.12, z); s.mesh.rotation.z += dt * 3; s.mesh.scale.setScalar(s.big ? 2.4 : 1);
      if (s.t <= 0 || o.dead) { s.dead = true; this.scene.remove(s.mesh); }
    }
    this.seals = this.seals.filter((s) => !s.dead);
    for (const pr of this.projectiles) {
      pr.t -= dt;
      if (pr.fade) { const k = Math.max(0, pr.t / pr.life); pr.mesh.material.opacity = k; if (pr.grow) pr.mesh.scale.setScalar(1 + (1 - k) * pr.grow); }
      else if (pr.kind === 'bomb') {
        pr.vy -= 18 * dt; pr.x += pr.vx * dt; pr.y = Math.max(0.3, pr.y + pr.vy * dt); pr.z += pr.vz * dt;
        pr.mesh.position.set(pr.x, pr.y, pr.z);
        if (pr.t <= 0) { this.explode(pr.x, pr.z); }
      } else if (pr.kind === 'kunai') {
        pr.z += pr.vz * dt; pr.mesh.position.set(pr.x, pr.y, pr.z);
        for (const t of this.threatsAhead(80)) {
          if (Math.abs(t.z - pr.z) < 1.6 && Math.abs(t.x - pr.x) < (t.kind === 'b' ? 2.5 : 1.3)) { this.hitThreat(t, 1.2); pr.t = 0; break; }
        }
        for (const o of this.obstacles) if (!o.userData.dead && Math.abs(o.position.z - pr.z) < 1 && Math.abs(o.position.x - pr.x) < o.userData.hx) { this.breakObstacle(o); pr.t = 0; break; }
      }
      if (pr.t <= 0) { pr.dead = true; this.scene.remove(pr.mesh); }
    }
    this.projectiles = this.projectiles.filter((pr) => !pr.dead);
  };
}
