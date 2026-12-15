// Close combat: STRIKE (tap) makes a 3-hit combo, holding STRIKE charges a heavy slam.
// Hollows stagger and get knocked back on the first hit and are freed on the next.
import * as THREE from 'three';
import { haptics } from './haptics.js';
import { audio } from './audio.js';
import { save } from './save.js';

const COMBO_WINDOW = 0.9, HIT_GAP = 0.28, HEAVY_HOLD = 0.38, HEAVY_COST = 15;

export function installCombat(Game) {
  const P = Game.prototype;
  P.initCombat = function () {
    this.cb = { step: 0, windowT: 0, gapT: 0, holdT: 0, holding: false };
    if (!this.slashArc) {
      this.slashArc = new THREE.Mesh(new THREE.RingGeometry(2.3, 2.9, 36, 1, 0, Math.PI * 1.3), new THREE.MeshBasicMaterial({ color: 0xbff8ff, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }));
      this.slashArc.rotation.x = -Math.PI / 2;
    }
    this.scene.add(this.slashArc); this.slashArc.material.opacity = 0;
  };
  P.cleanupCombat = function () { if (this.slashArc) this.scene.remove(this.slashArc); };
  P.strikeDown = function () { if (this.state !== 'run' || this.sealed) return; this.duelPress && this.duelPress(); this.cb.holding = true; this.cb.holdT = 0; };
  P.strikeUp = function () {
    const cb = this.cb; if (!cb || !cb.holding) return; cb.holding = false;
    if (this.state !== 'run' || this.sealed) return;
    if (cb.holdT >= HEAVY_HOLD) this.heavy(); else this.strike();
  };
  P.strike = function () {
    const cb = this.cb; if (cb.gapT > 0) return false;
    cb.step = cb.windowT > 0 ? (cb.step % 3) + 1 : 1; cb.windowT = COMBO_WINDOW; cb.gapT = HIT_GAP;
    const fin = cb.step === 3;
    this.player.play(fin ? 'cast' : 'slash', 0.04, { once: true, speed: fin ? 2.2 : 2.6 + cb.step * 0.2 }); this.anim && this.anim.event('strike', { step: cb.step, fin });
    audio.sfx('sfx_dash', 0.7, 1.5 + cb.step * 0.15);
    this.swing(fin ? 3.6 : 2.9, fin ? 1 : 0, fin);
    return true;
  };
  P.heavy = function () {
    if (this.meter < HEAVY_COST) { this.ui.pop('Need 15% glow for a heavy strike', 'bad'); return this.strike(); }
    this.meter -= HEAVY_COST; this.cb.step = 0; this.cb.gapT = 0.5;
    this.player.play('cast', 0.05, { once: true, speed: 1.8 }); this.anim && this.anim.event('heavy');
    audio.sfx('sfx_burst', 1, 0.75); this.addShake(0.6); this.ui.impact();
    this.swing(4.6, 2, true, true);
  };
  // spin-slash around Suzu: works on Hollows behind her too, since they chase from behind
  P.swing = function (R, power, finisher, heavy) {
    const p = this.p; let hits = 0;
    const arc = this.slashArc; arc.position.set(p.x, 0.9, p.z); arc.scale.setScalar(R / 2.9); arc.rotation.z = Math.random() * 6; arc.material.opacity = 0.6;
    arc.material.color.setHex(heavy ? 0xffd070 : 0xbff8ff); this.arcT = 0.18;
    for (const s of this.stalkers) {
      if (s.dead || s.state === 'flee') continue;
      const d = Math.hypot(s.x - p.x, s.z - p.z); if (d > R + 0.4) continue;
      hits++;
      const counter = (s.state === 'chase' || s.state === 'windup' || s.state === 'lunge' || s.state === 'recover') && s.z - p.z < 4.5;
      if (s.mark) s.mark.visible = false;
      if (s.armor > 0 && !heavy) { s.armor--; s.state = 'stun'; s.t = 1.2; s.z = Math.max(s.z, p.z + 4); s.char.play('hit', 0.04, { once: true }); this.addScore(200, 'ARMOR BREAK', 'cyan'); }
      else if (s.state === 'stun' || finisher || heavy) { this.shatterStalker(s); if (counter) this.addScore(400, 'COUNTER!', 'cyan'); }
      else {
        s.state = 'stun'; s.t = 1.4; s.z = Math.max(s.z, p.z + 4 + power * 2); // knockback
        s.char.play('hit', 0.04, { once: true, speed: 1.4 });
        this.shards.burst(s.x, 1.1, s.z, [0x9ff6ff, 0x1a0a2a], 12, 5);
        this.addScore(counter ? 450 : 150, counter ? 'COUNTER!' : 'HIT', counter ? 'cyan' : '');
        if (counter) { this.slowT = Math.max(this.slowT, 0.3); haptics.fire('counter'); }
      }
    }
    for (const l of this.lanterns) if (!l.dead && Math.hypot(l.x - p.x, l.z - p.z) < R + 0.6) { this.freeLantern(l); hits++; }
    for (const m of this.moths) if (!m.dead && m.y < 3 && Math.hypot(m.x - p.x, m.z - p.z) < R + 0.6) { this.burnMoth(m); hits++; }
    if (finisher || heavy) for (const o of this.obstacles) {
      if (o.userData.dead || o.userData.overhead || o.userData.type === 'low') continue;
      const dz = p.z - o.position.z; if (dz > -1 && dz < R && Math.abs(o.position.x - p.x) < o.userData.hx + 1) { this.breakObstacle(o); hits++; }
    }
    const b = this.boss;
    if (b && !(b.walk > 0) && Math.abs(b.z - p.z) < R + 2.2) {
      hits++; this.meter += heavy ? 18 : finisher ? 10 : 5; if (this.variant === 'raid') this.damageBoss(heavy ? 60 : finisher ? 25 : 8);
      if (b.duel) this.duelHit(b, heavy || finisher); else b.stagger = Math.max(b.stagger, heavy ? 1.6 : finisher ? 0.9 : 0.35);
      b.char.play('hit', 0.04, { once: true, speed: 1.5 });
      this.shards.burst(b.x, 2.4, b.z, [0xffffff, 0x9ff6ff, 0x1a0a2a], heavy ? 30 : 14, 7);
      this.addScore(heavy ? 500 : 200, heavy ? 'HEAVY HIT' : 'HIT', 'cyan');
    }
    if (hits) {
      this.bumpCombo(hits); this.slowT = Math.max(this.slowT, heavy ? 0.12 : 0.05); // hit-stop
      this.addShake(heavy ? 0.5 : 0.18 + hits * 0.05); audio.sfx('sfx_hit', 0.55, 1.6);
      if (finisher || heavy) this.ui.slashFx();
    }
  };
  P.updateCombat = function (dt) {
    const cb = this.cb; if (!cb) return;
    if (cb.windowT > 0) { cb.windowT -= dt; if (cb.windowT <= 0) cb.step = 0; }
    if (cb.gapT > 0) cb.gapT -= dt;
    if (cb.holding) { cb.holdT += dt; }
    if (this.arcT > 0) { this.arcT -= dt; const k = Math.max(0, this.arcT / 0.18); this.slashArc.material.opacity = k * 0.6; this.slashArc.rotation.z += dt * 18; this.slashArc.position.set(this.p.x, 0.9 + this.p.y, this.p.z); }
  };
}
