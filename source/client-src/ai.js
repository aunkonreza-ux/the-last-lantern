// Enemy perception (3.6): monsters act on what they can see, hear and remember.
// Each stalker carries s.ai: an awareness level (aw), a last known position (bx, bvx),
// and a state: unaware -> suspicious -> alert -> lost -> investigate -> search -> unaware.
// Breaking line of sight (corners, tall obstacles, sliding under cover) makes them guess.
import * as THREE from 'three';
import { TUNING as T } from './config.js';
import { GLOW } from './world.js';
import { audio } from './audio.js';
import { CHASE, OBST, KINDS } from './gamechase.js';
import { attach, GEO, basic, glowSprite } from './monsters.js';

const HW = T.streetHalfWidth;
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// per difficulty: how well they see, how fast they notice and forget, how they commit and guess
export const AI_DIFF = {
  story:     { sight: 0.72, gain: 0.6, decay: 1.5, commit: 1.3, recover: 1.45, guess: 0.4, search: 0.65, predict: 0, acc: 0.8, habit: 0 },
  easy:      { sight: 0.85, gain: 0.8, decay: 1.25, commit: 1.15, recover: 1.2, guess: 0.48, search: 0.8, predict: 0.25, acc: 0.9, habit: 0.3 },
  normal:    { sight: 1, gain: 1, decay: 1, commit: 1, recover: 1, guess: 0.55, search: 1, predict: 0.5, acc: 1, habit: 0.6 },
  hard:      { sight: 1.12, gain: 1.2, decay: 0.85, commit: 0.94, recover: 0.9, guess: 0.63, search: 1.25, predict: 0.8, acc: 1.08, habit: 0.8 },
  nightmare: { sight: 1.22, gain: 1.4, decay: 0.75, commit: 0.9, recover: 0.85, guess: 0.7, search: 1.45, predict: 1, acc: 1.15, habit: 1 },
};
// per enemy kind: senses and reflexes
export const AI_KIND = {
  runner:  { range: 30, fov: 0.8, notice: 0.55, forget: 1.5, search: 3.2, acc: 24, turn: 5, windup: 0.48, recover: 0.9, aim: 2.2, stalk: 1 },
  agile:   { range: 26, fov: 0.95, notice: 0.32, forget: 1, search: 2.4, acc: 40, turn: 10, windup: 0.4, recover: 0.7, aim: 3.5 },
  brute:   { range: 24, fov: 0.6, notice: 0.8, forget: 2.2, search: 4, acc: 11, turn: 2.6, windup: 0.62, recover: 1.7, aim: 1 },
  elite:   { range: 36, fov: 1, notice: 0.28, forget: 2.6, search: 5, acc: 32, turn: 8, windup: 0.4, recover: 0.85, aim: 3, smart: 1 },
  spitter: { range: 40, fov: 1.15, notice: 0.45, forget: 1.8, search: 3, acc: 18, turn: 4.5, windup: 0.48, recover: 0.9, aim: 2, sense: 1 },
};
// how many dives a moth makes before it leaves, by difficulty (3.7)
const MOTH_DIVES = { story: 1, easy: 1, normal: 2, hard: 2, nightmare: 3 };
// chase speed multiplier by awareness state
const AI_PACE = { alert: 1, suspicious: 0.95, investigate: 0.97, lost: 0.93, search: 0.8, unaware: 0.72 };

export function installAI(Game) {
  const P = Game.prototype;
  P.aiCfg = function () { return AI_DIFF[this.diffId] || AI_DIFF.normal; };
  P.aiK = function (s) { return AI_KIND[s.kind] || AI_KIND.runner; };

  P.aiInit = function (s) {
    const p = this.p;
    // a small eye glow that shows the monster's awareness
    const eye = new THREE.Sprite(new THREE.SpriteMaterial({ map: GLOW.warm, color: 0xffc040, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
    eye.scale.setScalar(0.5); eye.position.y = 2.05; s.char.root.add(eye);
    s.ai = { st: 'investigate', aw: 0.6, bx: clamp(p.x + rand(-1.5, 1.5), -HW + 0.5, HW - 0.5), bvx: 0, seen: -99, vis: false, acc: Math.random() * 0.1, face: 0, blind: 0, stalk: 0, lostAt: 0, sT: 0, flare: 0, eye };
  };

  // 0 = cannot see you; otherwise how clearly (closer is clearer)
  P.aiSees = function (s, K, D) {
    const p = this.p; const dz = s.z - p.z; const dx = p.x - s.x;
    if (dz < -0.4) return Math.abs(dz) < 1.2 && Math.abs(dx) < 1.2 ? 0.5 : 0; // you are behind it
    const dist = Math.hypot(dz, dx); const glow = this.glowK || 0;
    const range = K.range * D.sight * (0.78 + 0.5 * glow) * (p.slideT > 0 ? 0.8 : 1) * (p.stumbleT > 0 ? 1.25 : 1);
    if (dist > range || (dist > 2 && Math.abs(Math.atan2(dx, Math.max(0.01, dz)) - s.ai.face) > K.fov)) return 0;
    // a corner between you blocks the view
    const R = this.route;
    if (R) {
      const seg = this.segOfZ(s.z);
      for (let i = seg; i < R.seg; i++) { const c = R.corners[i]; if (c && c.kind !== 'bend') return 0; }
    }
    // tall cover blocks the view (and low cover does while you slide); a spitter senses a bright light anyway
    if (!(K.sense && glow > 0.45)) for (const o of this.obstacles) {
      const u = o.userData; if (u.dead || u.overhead) continue;
      const oz = o.position.z; if (oz >= s.z - 0.3 || oz <= p.z + 0.3) continue;
      const mat = (OBST[u.type] || OBST.crates).mat; if (mat === 'hanging') continue;
      const tall = mat === 'wood' || mat === 'stone';
      if ((!tall && !(p.slideT > 0)) || (tall && p.y > 1.5)) continue;
      const lx = s.x + dx * (s.z - oz) / (s.z - p.z);
      if (Math.abs(lx - o.position.x) < u.hx - 0.05) return 0;
    }
    return 1 - dist / range * 0.6;
  };

  P.aiPerceive = function (s, dt) {
    if (!s.ai) this.aiInit(s);
    const a = s.ai; const K = this.aiK(s); const D = this.aiCfg(); const p = this.p;
    a.acc += dt;
    if (a.acc >= 0.1) { // think ten times a second
      const h = a.acc; a.acc = 0;
      if (a.blind > 0) a.blind -= h;
      if (a.stalk > 0) a.stalk -= h;
      const see = a.blind > 0 ? 0 : this.aiSees(s, K, D); const was = a.st;
      a.vis = see > 0;
      if (a.vis) {
        a.aw = Math.min(1.25, a.aw + h * D.gain * (0.5 + see) / K.notice);
        if (a.aw >= 0.35) { const [, hx, hvx] = this.pastX((KINDS[s.kind] || KINDS.runner).react); a.bx = hx; a.bvx = hvx; a.seen = this.time; }
      } else {
        a.aw = Math.max(0, a.aw - h * 0.33 * D.decay / K.forget);
        if (this.time - a.seen < 0.6) a.bx = clamp(a.bx + a.bvx * h, -HW + 0.5, HW - 0.5); // keeps going where you were heading
        else a.bvx *= 0.5;
      }
      let st = a.st;
      if (a.vis && a.aw >= 1) st = 'alert';
      else if (a.vis) st = was === 'alert' ? 'alert' : 'suspicious';
      else if (was === 'alert') { st = 'lost'; a.lostAt = this.time; }
      else if (was === 'suspicious') { st = 'investigate'; a.lostAt = this.time; }
      else if ((was === 'lost' || was === 'investigate') && this.time - a.lostAt > K.forget) { st = 'search'; a.sT = K.search * D.search; }
      else if (was === 'search') { a.sT -= h; if (a.sT <= 0) st = 'unaware'; }
      if (st !== was) {
        const dz = s.z - p.z;
        if (st === 'alert') {
          a.flare = 1;
          if (K.stalk && was !== 'lost' && dz > 7) a.stalk = rand(0.5, 1.2) / D.gain; // runners creep a moment before they charge
          if (dz < 28 && !s.lead && this.time - (this._aiCueT || -9) > 1.2) { this._aiCueT = this.time; audio.sfx('sfx_hiss', 0.28, was === 'search' || was === 'lost' ? 1.15 : 1.5); }
        } else if (st === 'search' && was === 'lost' && dz < 24 && !s.lead && this.state === 'run' && this.time - (this._aiLostT || -9) > 6) {
          this._aiLostT = this.time; this.ui.pop('IT LOST YOU', 'cyan');
        }
        a.st = st;
      }
    }
    // where it faces: the strike line, a sweeping search, or where it thinks you are
    const want = s.state === 'windup' || s.state === 'lunge' ? Math.atan2(s.commitX - s.x, 3)
      : a.st === 'search' || a.st === 'unaware' ? Math.sin(this.time * 1.4 + s.wob) * 0.75
      : Math.atan2(a.bx - s.x, Math.max(2, s.z - p.z));
    a.face += clamp(want - a.face, -K.turn * dt, K.turn * dt);
    this.aiEye(s, dt); this.aiFxUpdate(s, dt);
    if (!s.lead && s.z - p.z < 30) this.aiIntro(s.kind);
  };

  P.aiEye = function (s, dt) {
    const a = s.ai; const eye = a.eye; if (!eye) return;
    const st = a.st; let op = 0, col = 0xffc040;
    if (st === 'alert') { op = 0.55 + a.flare * 0.4; col = 0xff3e3a; }
    else if (st === 'suspicious' || st === 'investigate') { op = 0.35 + Math.sin(this.time * 6) * 0.15; col = 0xffb440; }
    else if (st === 'lost' || st === 'search') { op = 0.25 + Math.sin(this.time * 2.5) * 0.12; col = 0x9fb4ff; }
    if (s.state === 'windup') { op = 1; col = 0xff3e3a; }
    a.flare *= Math.exp(-dt * 2.5);
    eye.material.opacity += (op - eye.material.opacity) * Math.min(1, dt * 8); eye.material.color.setHex(col);
    eye.scale.setScalar(0.45 + a.flare * 0.35); eye.visible = eye.material.opacity > 0.02;
  };

  // where it steers toward
  P.aiAimX = function (s, K) {
    const a = s.ai; const D = this.aiCfg();
    if (s.lead) return a.bx + Math.sin(s.wob * 0.8) * 0.6;
    if (a.st === 'search') return clamp(a.bx + Math.sin(this.time * 1.3 + s.wob) * 2.2, -HW + 0.6, HW - 0.6);
    if (a.st === 'unaware') return s.x + Math.sin(s.wob * 0.7) * 0.8;
    return a.bx + a.bvx * K.antic * (0.4 + 0.6 * D.predict) + Math.sin(s.wob * 1.1) * 0.35;
  };
  P.aiAccel = function (s) { return this.aiK(s).acc * this.aiCfg().acc; };
  P.aiSpeed = function (s) { const a = s.ai; return a ? (a.stalk > 0 ? 0.96 : AI_PACE[a.st] || 1) : 1; };
  // it only strikes at what it has just seen
  P.aiCanStrike = function (s) { const a = s.ai; return !!a && a.st === 'alert' && !(a.stalk > 0) && this.time - a.seen < 0.4 && Math.abs(s.x - a.bx) < 1.7; };
  P.aiCommitX = function (s, K) {
    const a = s.ai; const leads = s.kind === 'elite' || s.kind === 'agile';
    return clamp(a.bx + (leads ? a.bvx * K.antic * (0.4 + 0.6 * this.aiCfg().predict) : 0), -HW + 0.5, HW - 0.5);
  };
  P.aiWindup = function (s) { return this.aiK(s).windup * this.aiCfg().commit; };
  P.aiRecover = function (s, missed) {
    const t = this.aiK(s).recover * this.aiCfg().recover * (missed ? 1.3 : 1);
    if (missed && s.ai) { s.ai.blind = 0.45; s.ai.aw = Math.min(s.ai.aw, 0.7); } // a miss leaves it off balance
    return t;
  };
  P.aiDodged = function (s) {
    this.addScore(150, 'DODGED!', 'cyan'); this.bumpCombo(2); this.nearMisses++;
    if (this.danger && this.danger.on) this.danger.t += CHASE.recoverTime * 0.18;
  };

  // a noise at x (a stumble, a scrape): nearby monsters come to look
  P.aiNoise = function (x, loud) {
    const D = this.aiCfg();
    for (const s of this.stalkers || []) {
      const a = s.ai;
      if (!a || s.dead || s.state === 'astray' || Math.abs(s.z - this.p.z) > 16 * loud * D.sight) continue;
      a.aw = Math.max(a.aw, Math.min(0.95, a.aw + 0.45 * loud));
      if (!a.vis) { a.bx = clamp(x + rand(-0.7, 0.7), -HW + 0.5, HW - 0.5); a.bvx = 0; a.lostAt = this.time; a.st = 'investigate'; }
    }
  };

  // you took a corner: monsters that were watching remember which way
  P.aiTurned = function (c, dir) {
    if (c.kind === 'T') {
      const D = this.aiCfg();
      for (const s of this.stalkers || []) if (s.ai && !s.dead && s.ai.st === 'alert' && s.ai.vis && s.z - this.p.z < (s.lead ? 10.5 : this.aiK(s).smart ? 12 : 8) * D.sight) s.ai.saw = c.i;
    }
    if (c.kind === 'T') { c.turnT = this.time; this.aiHabit = this.aiHabit || { L: 0, R: 0 }; this.aiHabit[dir]++; }
    if (this.gl) this.gl.calmT = Math.max(this.gl.calmT || 0, 2.1);
  };

  // a monster reaches a T junction it did not see you take: it guesses. true = it went the wrong way
  P.aiJunction = function (s, c) {
    const a = s.ai;
    if (!a || this.boss || c.kind !== 'T' || !c.choice || a.saw === c.i || a.seen > (c.turnT || 0) + 0.05) return false;
    const D = this.aiCfg(); const K = this.aiK(s);
    let right = D.guess + (K.smart ? 0.15 : 0) + (this.glowK || 0) * 0.2; // a bright lantern leaves a trail
    const hab = this.aiHabit;
    if (K.smart && hab && hab.L + hab.R >= 2) { // elites learn your habits
      const fav = hab.L === hab.R ? null : hab.L > hab.R ? 'L' : 'R';
      if (fav) right += (fav === c.choice ? 0.25 : -0.15) * D.habit;
    }
    if (Math.random() < clamp(right, 0.15, 0.9)) { s.z += 1.2; return false; }
    const dz = s.z - this.p.z;
    if (s.lead) {
      if (this.danger && this.danger.on && dz < 5) return false;
      this.leadLost = rand(3, 4.5) / Math.sqrt(D.search);
      s.hidden = true; s.char.root.visible = false; if (s.mark) s.mark.visible = false;
      this.ui.pop('IT TOOK THE WRONG TURN!', 'cyan'); this.addScore(300, '', 'cyan'); this.bumpCombo(2);
      return true;
    }
    s.state = 'astray'; s.t = rand(2.5, 4) / Math.sqrt(D.search);
    s.hidden = true; s.char.root.visible = false; if (s.mark) s.mark.visible = false;
    if (dz < 34) { this.ui.pop('IT TOOK THE WRONG TURN!', 'cyan'); this.addScore(250, '', 'cyan'); this.bumpCombo(2); }
    return true;
  };

  // off down the wrong branch: it either gives up or finds your trail again
  P.aiAstray = function (s, dt, speed) {
    s.t -= dt; s.z -= speed * 0.92 * dt;
    if (s.t > 0) return;
    const D = this.aiCfg();
    if (Math.random() > 0.35 * D.search || this.dawnT > 0 || this.awakened || this.state !== 'run') {
      s.dead = true; this.scene.remove(s.char.root); if (s.mark) this.scene.remove(s.mark); return;
    }
    s.state = 'chase'; s.hidden = false; s.char.root.visible = true;
    s.z = this.p.z + rand(24, 30); s.x = rand(-HW + 1, HW - 1); s.vx = 0; s.seg = this.segOfZ(s.z); s.age = 0;
    if (s.ai) { s.ai.st = 'investigate'; s.ai.aw = 0.5; s.ai.lostAt = this.time; s.ai.bx = clamp(this.p.x + rand(-1.5, 1.5), -HW + 0.5, HW - 0.5); }
    audio.sfx('sfx_hiss', 0.5, 0.9); this.ui.warn('behind');
  };

  // the lead pursuer lost you: it drops back until it picks up the trail
  P.aiLeadTarget = function (pdT, dt) {
    const L = this.lead;
    if (this.leadLost > 0) {
      this.leadLost -= dt;
      if (this.danger && this.danger.on) this.danger.t += dt * 0.8;
      if (this.gl) this.gl.heat = Math.max(0, this.gl.heat - dt * 0.05);
      if (this.leadLost <= 0 || !L || L.dead || this.state !== 'run') {
        this.leadLost = 0;
        if (L && !L.dead) {
          L.hidden = false; L.char.root.visible = true;
          if (L.ai) { L.ai.st = 'investigate'; L.ai.aw = 0.5; L.ai.lostAt = this.time; L.ai.bx = clamp(this.p.x + rand(-1.5, 1.5), -HW + 0.5, HW - 0.5); }
          if (this.state === 'run') { this.ui.whisper('It found your trail again...'); audio.sfx('sfx_hiss', 0.6, 0.8); }
        }
      } else return Math.max(pdT, 17);
    }
    if (L && L.ai && !L.ai.vis && (L.ai.st === 'lost' || L.ai.st === 'search' || L.ai.st === 'investigate')) {
      if (this.danger && this.danger.on) this.danger.t += dt * 0.35;
      return pdT + 2.5;
    }
    return pdT;
  };

  // ---------------- 3.7: the Moth drifts, then telegraphs a straight dive with a ring on the ground ----------------
  P.aiMoth = function (m, dt, tt, speed) {
    const D = this.aiCfg(); const p = this.p; const tel = 0.85 * D.commit;
    m.ph = m.ph || 'drift';
    if (m.ph === 'drift') {
      if (m.w0 == null) m.w0 = rand(0, 6);
      const want = clamp(this.pastX(0.35)[1] + Math.sin(m.t * 2.1 + m.w0) * 1.3, -HW + 0.5, HW - 0.5);
      m.x += clamp((want - m.x) * 3, -8, 8) * dt;
      m.y += (3.4 + Math.sin(m.t * 3.2) * 0.35 - m.y) * Math.min(1, dt * 2.2);
      if (tt <= tel) { // commit: pick the landing spot and show it
        const [, hx, hvx] = this.pastX(0.12);
        m.ax = clamp(hx + hvx * 0.22 * (0.4 + 0.5 * D.predict) + rand(-0.3, 0.3) / D.acc, -HW + 0.5, HW - 0.5);
        m.ph = 'dive'; m.flare = 1;
        m.mk = this.makeMark(); m.mk.material.color.setHex(0xc06cff); m.mk.scale.setScalar(1.25); this.scene.add(m.mk);
        audio.sfx('sfx_hiss', 0.32, 1.9);
      }
    } else {
      const k = Math.max(tt, 0.05);
      m.x += (m.ax - m.x) / k * dt; m.y += (1.05 - m.y) / k * dt;
      if (m.mk) { m.mk.position.set(m.ax, 0.06, p.z - speed * tt); m.mk.material.opacity = 0.4 + Math.sin(this.time * 26) * 0.25; m.mk.scale.setScalar(1.25 - 0.25 * (1 - tt / tel)); }
    }
    m.flare = (m.flare || 0) * Math.exp(-dt * 3);
  };
  P.aiMothMarkOff = function (m) { if (m.mk) { this.scene.remove(m.mk); m.mk = null; } };
  P.aiMothPass = function (m) { m.passed = true; m.passes = (m.passes || 0) + 1; this.aiMothMarkOff(m); };
  // after a pass it may circle back from the side for another dive
  P.aiMothDone = function (m) {
    const z = this.aheadZ(46, 30);
    if ((m.passes || 1) < (MOTH_DIVES[this.diffId] || 2) && z != null && this.state === 'run' && !(this.dawnT > 0) && !this.awakened) {
      const side = Math.random() < 0.5 ? -1 : 1;
      m.passed = false; m.ph = 'drift'; m.nearChecked = false; m.x = side * (HW + 4); m.y = 5.2; m.z = z; m.t = 0;
      this.ui.warn(side < 0 ? 'left' : 'right'); audio.sfx('sfx_hiss', 0.3, 1.5);
    } else { m.dead = true; this.scene.remove(m.root); this.aiMothMarkOff(m); }
  };
  P.aiMothClean = function () { for (const m of this.moths) if (m.dead) this.aiMothMarkOff(m); };
  P.aiMothDress = function (m) {
    m.mats = [];
    m.root.traverse((o) => { if (o.isMesh && !o.userData.isOutline && o.material && o.material.emissive) { o.material = o.material.clone(); m.mats.push(o.material); } });
    const core = glowSprite(0xff9840, 2.1); core.material.opacity = 0.5; core.position.set(0, 0.2, 0.4); m.root.add(core);
    const halo = glowSprite(0xb468ff, 1.2); halo.material.opacity = 0.5; halo.position.set(0, 0.5, 0.2); m.root.add(halo);
    m.glow = core;
  };
  P.aiMothFx = function (m, dt) {
    const diving = m.ph === 'dive';
    m.dT = (m.dT || 0) - dt;
    if (m.dT <= 0 && Math.abs(m.z - this.p.z) < 45) { m.dT = 0.07; this.shards.burst(m.x, m.y, m.z + 0.4, diving ? [0xff9840, 0xffd070] : [0xb468ff, 0x7ed4ff], 1, 0.6); }
    const e = diving ? 0.55 + 0.4 * Math.sin(this.time * 30) : 0;
    for (const mat of m.mats || []) mat.emissive.setRGB(e, e * 0.4, 0);
    if (m.glow) m.glow.material.opacity = diving ? 0.85 : 0.45 + Math.sin(m.t * 5) * 0.15;
  };

  // ---------------- 3.7: each enemy class gets its own glow, ribbons and trail ----------------
  P.aiDress = function (s) {
    const root = s.char.root; const kind = s.kind;
    const fx = { t: Math.random() * 6, rib: [], pulse: [], orb: [], mats: [], eT: 0, rate: 0.2, col: [0xb468ff] };
    s.fx = fx;
    const tint = { runner: 0x2a1450, brute: 0x40200c, agile: 0x45181a, elite: 0x40300c, spitter: 0x103050 }[kind];
    if (tint != null) root.traverse((o) => { if (o.isMesh && !o.userData.isOutline && o.material && o.material.emissive && o.material.map) { o.material = o.material.clone(); o.material.emissive.setHex(tint); } });
    // a glowing ribbon on a bone; fixed ones do not sway
    const rib = (col, w, h, op, boneName, off, rot, fixed) => {
      const m = new THREE.Mesh(GEO('PlaneGeometry', [w, h]), basic(col, { side: THREE.DoubleSide, transparent: true, opacity: op, blending: THREE.AdditiveBlending, depthWrite: false }));
      attach(root, boneName, m, off, rot);
      if (!fixed) fx.rib.push({ m, b: rot[0], i: fx.rib.length });
    };
    const pulse = (col, size, op, boneName, off) => { const g = glowSprite(col, size); g.material.opacity = op; attach(root, boneName, g, off); fx.pulse.push(g); };
    if (kind === 'runner') {
      rib(0x8b32d8, 0.18, 1.4, 0.6, 'Spine02', [-0.12, -0.1, 0.16], [0.9, 0, -0.2]);
      rib(0xc06cff, 0.14, 1.1, 0.5, 'Spine02', [0.12, -0.1, 0.16], [0.9, 0, 0.2]);
      rib(0x8b32d8, 0.12, 1.7, 0.45, 'Head', [0, 0, 0.14], [0.7, 0, 0]);
      pulse(0xc06cff, 0.9, 0.7, 'Spine02', [0, 0.1, 0.22]);
      fx.col = [0xb468ff, 0x502060]; fx.rate = 0.16;
    } else if (kind === 'brute') {
      pulse(0xff6a20, 1.4, 0.8, 'Spine02', [0, 0.1, 0.24]);
      rib(0xff5a20, 0.05, 0.55, 0.95, 'Spine02', [-0.12, 0.08, 0.215], [0, 0, 0.5], 1); // cracks in the armour
      rib(0xff5a20, 0.05, 0.6, 0.95, 'Spine02', [0, 0.1, 0.215], [0, 0, -0.15], 1);
      rib(0xff5a20, 0.05, 0.5, 0.95, 'Spine02', [0.12, 0.06, 0.215], [0, 0, -0.55], 1);
      rib(0xffb440, 0.3, 0.12, 0.8, 'Spine02', [0, 0.32, 0.215], [0, 0, 0], 1);
      pulse(0xffb440, 0.5, 0.6, 'Head', [0, 0.25, 0.1]);
      fx.col = [0xff6a20, 0xffb440]; fx.rate = 0.14;
    } else if (kind === 'agile') {
      rib(0xff2838, 0.06, 1.9, 0.7, 'Spine01', [-0.14, -0.05, 0.18], [1.35, 0, -0.05]);
      rib(0xff2838, 0.06, 1.9, 0.7, 'Spine01', [0.14, -0.05, 0.18], [1.35, 0, 0.05]);
      rib(0xffb440, 0.04, 1.3, 0.55, 'Spine02', [0, 0.1, 0.2], [1.2, 0, 0]);
      fx.col = [0xff2838, 0xffb440]; fx.rate = 0.1;
    } else if (kind === 'elite') {
      for (let i = 0; i < 3; i++) { const o = glowSprite(0xffcc70, 0.38); o.material.opacity = 0.9; root.add(o); fx.orb.push(o); } // orbiting lights
      pulse(0xffcc70, 1.2, 0.5, 'Spine02', [0, 0.1, 0.2]);
      rib(0xffcc70, 0.62, 1.12, 0.3, 'Spine02', [0, -0.45, 0.175], [0.18, 0, 0], 1); // a gold-framed banner
      rib(0xffcc70, 0.04, 1.1, 0.9, 'Spine02', [-0.29, -0.45, 0.18], [0.18, 0, 0], 1);
      rib(0xffcc70, 0.04, 1.1, 0.9, 'Spine02', [0.29, -0.45, 0.18], [0.18, 0, 0], 1);
      rib(0xffcc70, 0.6, 0.04, 0.9, 'Spine02', [0, -0.98, 0.2], [0.18, 0, 0], 1);
      fx.col = [0xffcc70, 0xff8250]; fx.rate = 0.14;
    } else if (kind === 'spitter') {
      rib(0xa060ff, 0.2, 1.6, 0.5, 'Spine02', [-0.12, -0.2, 0.16], [0.8, 0, -0.2]);
      rib(0xa060ff, 0.2, 1.8, 0.45, 'Spine02', [0, -0.2, 0.18], [0.8, 0, 0]);
      rib(0xa060ff, 0.2, 1.6, 0.5, 'Spine02', [0.12, -0.2, 0.16], [0.8, 0, 0.2]);
      fx.col = [0xa060ff, 0xddffff]; fx.rate = 0.2;
      root.traverse((o) => { if (o.isMesh && !o.userData.isOutline && o.material && o.material.emissive) { o.material = o.material.clone(); o.material.transparent = true; fx.mats.push(o.material); } }); // it flickers
    }
  };
  P.aiFxUpdate = function (s, dt) {
    const fx = s.fx; if (!fx || s.hidden || s.z - this.p.z > 46) return;
    fx.t += dt; const t = fx.t;
    for (const r of fx.rib) { r.m.rotation.x = r.b + Math.sin(t * 7 + r.i * 1.7) * 0.22; r.m.scale.y = 1 + Math.sin(t * 5 + r.i) * 0.12; }
    for (const g of fx.pulse) g.material.opacity = 0.55 + 0.25 * Math.sin(t * 4 + 1);
    fx.orb.forEach((o, i) => { const a = t * 2.4 + i * 2.094; o.position.set(Math.cos(a) * 0.8, 1.55 + Math.sin(a * 1.3) * 0.15, Math.sin(a) * 0.8); });
    for (const m of fx.mats) m.opacity = 0.78 + 0.16 * Math.sin(t * 13);
    fx.eT -= dt;
    if (fx.eT <= 0 && s.state !== 'stun') { fx.eT = fx.rate; this.shards.burst(s.x + rand(-0.2, 0.2), 0.6 + Math.random() * 0.9, s.z + 0.5, fx.col, 1, 0.7); }
  };
  // readable tells: the brute stamps before it charges and staggers after a miss
  P.aiFx = function (s, what) {
    const kind = s.kind; const sh = this.shards;
    if (what === 'windup') {
      if (kind === 'brute') { sh.burst(s.x, 0.3, s.z, [0xc0c0c0, 0x808080, 0xff6a20], 10, 3.5); this.addShake(0.12); audio.sfx('sfx_hit', 0.4, 0.5); }
      else sh.burst(s.x, 1.1, s.z, s.fx ? s.fx.col : [0xffffff], 6, 3);
    } else if (what === 'miss') {
      if (kind === 'brute') { sh.burst(s.x, 0.2, s.z - 1, [0xc0c0c0, 0x808080], 16, 5); this.addShake(0.28); audio.sfx('sfx_hit', 0.7, 0.45); }
      else sh.burst(s.x, 0.4, s.z - 0.6, [0xffffff, 0xc0c0c0], 6, 3);
    }
  };
  // the first time you meet each enemy, one line on how to beat it
  P.aiIntro = function (kind) {
    const seen = this._aiSeen = this._aiSeen || {};
    const line = {
      runner: 'SHADOW STALKER: it only hunts what it can see',
      brute: 'ARMOURED BRUTE: slow to turn, helpless after a miss',
      agile: 'AGILE DEMON: fast, but it cannot change course mid-leap',
      elite: 'ELITE: it learns which way you like to turn',
      spitter: 'PHANTOM HUNTER: it throws fire where it last saw you',
      moth: 'MOTH HOLLOW: when the ring appears, step out of it',
    }[kind];
    if (line && !seen[kind]) { seen[kind] = 1; this.ui.whisper(line); }
  };
}
