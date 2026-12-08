// Enemy steering, enemy-vs-obstacle collisions, the pursuer-distance/danger/capture
// system (no hearts), minor vs hard collisions, front enemies and status effects.
import * as THREE from 'three';
import { TUNING as T } from './config.js';
import { GLOW } from './world.js';
import { makeCharacter, cloneStatic, toonMaterial, setOutlines, outlineState } from './assets.js';
import { audio } from './audio.js';
import { save } from './save.js';
import { count, consume } from './items.js';
import { haptics } from './haptics.js';

const HW = T.streetHalfWidth;
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = (k) => k * k * (3 - 2 * k);

// ---- all the tuning in one place ----
export const CHASE = {
  normalDist: 9.5,      // how far behind the lead pursuer trails when you run clean
  surgeDist: 6.5,       // its periodic catch-up attempts
  dangerDist: 2.6,      // after a minor collision it is right behind you
  closeSpeed: 14,       // m/s it closes in when you stumble
  retreatSpeed: 1.6,    // m/s it falls back while you recover
  recoverTime: 6.5,     // seconds of clean running to escape
  recoverDist: 95,      // ...or this many metres, whichever comes first
  stumbleSlow: 0.55,    // speed multiplier while stumbling
  stumbleTime: 0.65,
  hardSpeed: 12,        // head-on hits at or above this speed are hard crashes
  stunByObstacle: { wood: 2.2, low: 1.4, stone: 3.0, hanging: 2.6 },
};
// how each obstacle behaves when something hits it
export const OBST = {
  crates: { mat: 'wood', severity: 'speed' }, bamboo: { mat: 'low', severity: 'minor' }, low: { mat: 'low', severity: 'minor' },
  lantern: { mat: 'stone', severity: 'speed' }, gear: { mat: 'stone', severity: 'hard' }, beam: { mat: 'hanging', severity: 'speed' },
};
// enemy personalities: reaction delay, steering spring, anticipation, grab cooldown, obstacle skill
export const KINDS = {
  runner:  { name: 'Shadow Stalker', react: 0.42, stiff: 9, damp: 2.6, maxLat: 7.5, antic: 0.0, cd: 1.8, avoid: 'none', stunnable: true },
  agile:   { name: 'Agile Demon', react: 0.2, stiff: 15, damp: 6, maxLat: 9, antic: 0.25, cd: 2.4, avoid: 'agile', stunnable: true },
  brute:   { name: 'Armoured Brute', react: 0.65, stiff: 4, damp: 3.4, maxLat: 4.5, antic: 0.0, cd: 3.4, avoid: 'smash', stunnable: true },
  elite:   { name: 'Elite Pursuer', react: 0.14, stiff: 16, damp: 7.5, maxLat: 9.5, antic: 0.55, cd: 2.2, avoid: 'elite', stunnable: false },
  spitter: { name: 'Phantom Hunter', react: 0.5, stiff: 7, damp: 4, maxLat: 6, antic: 0.15, cd: 9, avoid: 'blink', stunnable: true },
};
export const STATUS = {
  blur:   { name: 'Blurred', icon: '◌', color: '#9fb4ff', dur: 5, sfx: 1.5, on: 'A cloud of ink blurs your sight!', off: 'Your eyes clear' },
  invert: { name: 'Reversed', icon: '⇄', color: '#d98aff', dur: 4.5, sfx: 0.7, on: 'LEFT and RIGHT are swapped!', off: 'Steering back to normal' },
  slow:   { name: 'Frozen', icon: '❄', color: '#8ff4ff', dur: 4, sfx: 0.6, on: 'Frost slows you down!', off: 'The frost melts' },
  nojump: { name: 'Jump sealed', icon: '⛓', color: '#ffb54a', dur: 4.5, sfx: 0.8, on: 'Your jump is sealed!', off: 'You can jump again' },
  daze:   { name: 'Dizzy', icon: '✺', color: '#ff8ab8', dur: 5, sfx: 1.2, on: 'The world spins! Energy halved', off: 'The spinning stops' },
};
export const FRONT = {
  wisp:   { name: 'Shadow Wisp', status: 'blur', speed: 4, hit: 0.8, y: 1.3, tint: 0x6a5aff, model: 'moth', h: 1.2, tip: 'zigzags · slide under or dodge' },
  spirit: { name: 'Twisting Spirit', status: 'invert', speed: 3, hit: 0.85, y: 1.05, tint: 0xc070ff, model: 'hollow', h: 1.1, tip: 'drifts between lanes · slide under or dodge' },
  frost:  { name: 'Frost Guardian', status: 'slow', speed: 2, hit: 0.85, y: 0, tint: 0x9fe8ff, model: 'stalker', h: 1.9, tip: 'walks one lane · dodge or roll' },
  knight: { name: 'Sealed Knight', status: 'nojump', speed: 2.5, hit: 1.1, y: 0, tint: 0x8a8aa8, model: 'stalker', h: 2.2, tip: 'swings its shield · dodge or roll' },
  dazer:  { name: 'Dizzy Lantern', status: 'daze', speed: 3, hit: 0.85, y: 1.15, tint: 0xff8ab8, model: 'hollow', h: 1.2, tip: 'bobs up and down · dodge' },
  beast:  { name: 'Charging Beast', status: null, hard: true, speed: 10, hit: 1.6, y: 0, tint: 0xff5a3a, model: 'stalker', h: 2.6, tip: 'charges down a lane · get out of its lane!' },
};

export function installChase(Game) {
  const P = Game.prototype;

  P.initChase = function () {
    this.pd = CHASE.normalDist + 6; this.pdTarget = CHASE.normalDist; this.danger = { on: false, t: 0, d0: 0 }; this.lead = null; this.leadT = 2;
    this.surgeT = rand(10, 16); this.surging = 0; this.status = {}; this.fronts = []; this.frontT = this.mode === 'stage' ? rand(16, 22) : rand(9, 13);
    this.xHist = []; this.leadLost = 0; this.aiHabit = { L: 0, R: 0 }; this.stepT = 0; this.crashReason = null;
    document.body.classList.remove('st-blur', 'st-invert', 'st-slow', 'st-daze', 'st-nojump', 'danger');
  };
  P.cleanupChase = function () {
    for (const f of this.fronts || []) { this.scene.remove(f.root); if (f.lane) this.scene.remove(f.lane); }
    for (const s of this.stalkers || []) if (s.mark) this.scene.remove(s.mark);
    this.fronts = []; this.status = {}; this.danger = { on: false, t: 0 };
    document.body.classList.remove('st-blur', 'st-invert', 'st-slow', 'st-daze', 'st-nojump', 'danger');
    if (this.scene.fog && this._fogFar) { this.scene.fog.far = this._fogFar; this._fogFar = null; }
    audio.setMusicRate && audio.setMusicRate(1);
  };
  P.hasPursuers = function () { return !!(this.stage.pursuers && this.stage.pursuers.stalker) || !!this.boss; };

  // ---------------- player x history for delayed, imperfect tracking ----------------
  P.recordX = function () { this.xHist.push([this.time, this.p.x, this.p.vx]); if (this.xHist.length > 90) this.xHist.shift(); };
  P.pastX = function (delay) {
    const t = this.time - delay; const H = this.xHist;
    for (let i = H.length - 1; i >= 0; i--) if (H[i][0] <= t) return H[i];
    return H[0] || [this.time, this.p.x, this.p.vx];
  };

  // ---------------- one stalker's brain ----------------
  P.steerStalker = function (s, dt, speed) {
    const p = this.p; const K = KINDS[s.kind] || KINDS.runner; const sk = this.songK() * (this.activeSkills && this.activeSkills.slow > 0 ? 0.7 : 1);
    s.vx = s.vx || 0; s.y = s.y || 0; s.cd = (s.cd || 0) - dt;
    this.aiPerceive(s, dt); // what it can see, hear and remember (ai.js)
    const z0 = s.z;
    if (s.state === 'chase') {
      if (s.lead) {
        // the lead pursuer keeps the distance the danger system asks for
        const want = p.z + this.pd;
        s.z = want + (s.z - want) * Math.exp(-dt * 9); // eases toward the distance the danger system asks for
      } else {
        let v = speed * (0.975 + this.glowK * T.glowSpeedBonus) * sk * (s.spd || 1) * (this.D ? this.D.monsters.chase : 1);
        const dz = s.z - p.z;
        if (dz > 16 && this.aiSpeed(s) > 0.94) v += T.rubberBand;
        if (p.dashT > 0) v = speed * 0.9;
        if (s.kind === 'spitter' && dz < 9) v = speed * 0.95;
        s.age = (s.age || 0) + dt; const tired = s.age > 20 || (s.grabs || 0) >= 3; // chasers give up after a while so new ones can come
        if (tired) v = speed * 0.86;
        v *= this.aiSpeed(s); // unsure monsters slow down
        if (dz < 3.2) v = Math.min(v, speed * 1.0); // hold just behind and look for an opening
        s.z -= v * dt;
        if (dz > 48) { s.dead = true; this.scene.remove(s.char.root); if (s.mark) this.scene.remove(s.mark); return; }
        // decide to grab: needs to be close, roughly in line, and off cooldown
        if (dz < 3.4 && dz > 0.6 && !tired && s.cd <= 0 && this.aiCanStrike(s) && this.state === 'run' && !this.awakened && s.kind !== 'spitter') {
          s.state = 'windup'; s.t = s.wT0 = this.aiWindup(s);
          s.commitX = this.aiCommitX(s, K); // aims where it last saw you (elites and agiles lead the target)
          s.char.play('cast', 0.08, { once: true, speed: 1.4 });
          s.mark = s.mark || this.makeMark(); s.mark.visible = true; this.scene.add(s.mark);
          this.aiFx(s, 'windup');
          audio.sfx('sfx_hiss', 0.5, 1.3);
        }
      }
      // imperfect lateral steering: react to where you WERE, with inertia (so it can overshoot)
      if (s.dodgeX == null) {
        const tx = this.aiAimX(s, K); const A = this.aiAccel(s);
        const acc = clamp((tx - s.x) * K.stiff - s.vx * K.damp, -A, A);
        s.vx = clamp(s.vx + acc * dt, -K.maxLat, K.maxLat);
      } else { s.vx += ((s.dodgeX - s.x) * 14 - s.vx * 6) * dt; if (Math.abs(s.dodgeX - s.x) < 0.2 || s.dodgeT <= 0) s.dodgeX = null; s.dodgeT -= dt; }
      s.x = clamp(s.x + s.vx * dt, -HW + 0.45, HW - 0.45);
    } else if (s.state === 'windup') {
      s.t -= dt; s.z = Math.max(s.z - speed * dt, p.z + 1.2); // stays committed behind you
      // early in the wind-up it can still correct its aim if it sees you move
      if (s.t > s.wT0 * 0.6 && s.ai && s.ai.vis) s.commitX = clamp(s.commitX + clamp(this.aiCommitX(s, K) - s.commitX, -this.aiK(s).aim * dt, this.aiK(s).aim * dt), -HW + 0.5, HW - 0.5);
      s.x += (s.commitX - s.x) * Math.min(1, dt * 3);
      if (s.mark) { s.mark.position.set(s.commitX, 0.06, p.z - 0.2); s.mark.material.opacity = s.t > s.wT0 * 0.6 ? 0.35 + Math.sin(this.time * 12) * 0.1 : 0.5 + Math.sin(this.time * 30) * 0.3; }
      if (s.t <= 0) { s.state = 'lunge'; s.t = 0.26; s.char.play('slam', 0.04, { once: true, speed: 1.8 }); }
    } else if (s.state === 'lunge') {
      s.t -= dt; s.z += ((p.z - 0.3) - s.z) * Math.min(1, dt * 14); s.x += (s.commitX - s.x) * Math.min(1, dt * 10); s.z -= speed * dt * 0.2;
      if (s.t <= 0) {
        if (s.mark) s.mark.visible = false;
        s.hitOk = Math.abs(p.x - s.commitX) < 0.85 && p.y < 1.1 && !(p.slideT > 0 && s.kind !== 'brute') && this.state === 'run' && !(p.invuln > 0) && this.hitPlayer('grab');
        if (!s.hitOk && this.state === 'run' && !(p.invuln > 0)) this.aiDodged(s);
        this.aiFx(s, s.hitOk ? 'hit' : 'miss');
        s.state = 'recover'; s.t = this.aiRecover(s, !s.hitOk); s.cd = K.cd; s.grabs = (s.grabs || 0) + 1; s.char.play('hit', 0.08, { once: true, speed: 1.1 });
      }
    } else if (s.state === 'recover') {
      s.t -= dt; s.z -= speed * 0.55 * dt; s.vx *= 0.9; // stumbles back after the grab
      if (s.t <= 0) { s.state = 'chase'; s.char.play('run', 0.2, { speed: 1.1 }); }
    }
    if (!s.hidden) this.enemyVsObstacles(s, z0, dt);
    // visible jump arc for agile hops and blink hops
    if (s.jumpT > 0) { s.jumpT -= dt; const k = 1 - s.jumpT / 0.6; s.y = Math.sin(k * Math.PI) * (s.blink ? 2.4 : 1.6); if (s.jumpT <= 0) { s.y = 0; s.blink = false; } }
    if (s.slideT > 0) { s.slideT -= dt; s.char.root.scale.y = (s.baseScale || 1) * 0.55; if (s.slideT <= 0) s.char.root.scale.y = s.baseScale || 1; }
  };
  P.makeMark = function () {
    const m = new THREE.Mesh(new THREE.RingGeometry(0.55, 0.85, 24), new THREE.MeshBasicMaterial({ color: 0xff3a5a, transparent: true, opacity: 0.7, depthWrite: false, side: THREE.DoubleSide }));
    m.rotation.x = -Math.PI / 2; this.markActor(m); return m;
  };

  // ---------------- enemies hitting obstacles ----------------
  P.enemyVsObstacles = function (s, z0, dt) {
    const K = KINDS[s.kind] || KINDS.runner;
    for (const o of this.obstacles) {
      const u = o.userData; if (u.dead) continue;
      const ox = o.position.x, oz = o.position.z; const info = OBST[u.type] || OBST.crates;
      const ahead = s.z - oz; // >0: obstacle is in front of the enemy
      const inPath = Math.abs(s.x - ox) < u.hx + 0.45;
      // look-ahead avoidance (visible: hop, slide or side-step)
      if (ahead > 0 && ahead < (K.avoid === 'elite' ? 10 : 5.5) && inPath && !s['av' + o.id]) {
        s['av' + o.id] = true;
        if (K.avoid === 'agile') { if (info.mat === 'hanging') { s.slideT = 0.7; s.char.play('slide', 0.05, { once: true, speed: 2 }); } else if (info.mat === 'low' || info.mat === 'wood') { s.jumpT = 0.6; s.char.play('jump', 0.05, { once: true, speed: 1.4 }); } else this.sideStep(s, o); }
        else if (K.avoid === 'elite') { if (info.mat === 'hanging') { s.slideT = 0.7; } else this.sideStep(s, o); }
        else if (K.avoid === 'blink') { s.jumpT = 0.6; s.blink = true; this.shards.burst(s.x, 1, s.z, [0xb07aff, 0x2a0a3a], 10, 4); }
      }
      // crossing it this frame?
      const crossed = z0 > oz + u.hz * 0 && s.z <= oz + 0.0 || Math.abs(s.z - oz) < u.hz + 0.2;
      if (!crossed || !inPath || s['hit' + o.id]) continue;
      if (s.jumpT > 0 && info.mat !== 'stone') continue; if (s.slideT > 0 && info.mat === 'hanging') continue;
      s['hit' + o.id] = true;
      this.enemyCrash(s, o, info);
    }
  };
  P.sideStep = function (s, o) {
    const u = o.userData; const side = s.x >= o.position.x ? 1 : -1; let tx = o.position.x + side * (u.hx + 0.9);
    if (Math.abs(tx) > HW - 0.5) tx = o.position.x - side * (u.hx + 0.9);
    s.dodgeX = clamp(tx, -HW + 0.5, HW - 0.5); s.dodgeT = 1.2;
  };
  P.enemyCrash = function (s, o, info) {
    const K = KINDS[s.kind] || KINDS.runner; const ox = o.position.x, oz = o.position.z;
    if (s.kind === 'brute' && info.mat !== 'stone') { // heavy: smashes wood, rope and beams
      this.breakObstacle(o, true); this.addShake(0.15); s.spd = (s.spd || 1) * 0.97; this.shards.burst(ox, 1, oz, [0x8a5a3a, 0xffc070], 16, 6); return;
    }
    if (!K.stunnable) { // elite: shrugs it off, only loses a little ground
      this.shards.burst(s.x, 1, s.z, [0xffd070], 8, 3); s.z += 1.5; return;
    }
    const st = s.kind === 'brute' ? 1.2 : CHASE.stunByObstacle[info.mat] || 2;
    s.state = 'stun'; s.t = st; s.stunKind = info.mat; s.cd = Math.max(s.cd || 0, 1);
    s.z += info.mat === 'stone' ? 3 : 2; s.vx = 0; if (s.mark) s.mark.visible = false;
    s.char.play('hit', 0.04, { once: true, speed: info.mat === 'low' ? 1.6 : 1 });
    s.fall = info.mat === 'low' ? 0.9 : info.mat === 'hanging' ? 0.6 : 0.35; // tip-over angle for the reaction
    this.shards.burst(s.x, 1, s.z, info.mat === 'stone' ? [0xaaaaaa, 0x1a0a2a] : [0x8a5a3a, 0x1a0a2a], 14, 5);
    audio.sfx('sfx_hit', 0.5, s.kind === 'brute' ? 0.6 : 1.1);
    if (info.mat === 'wood' && s.kind !== 'brute') this.breakObstacle(o, true);
    const words = { wood: 'IT CRASHED INTO CRATES', low: 'IT TRIPPED', stone: 'IT HIT A PILLAR', hanging: 'IT HIT THE LINE' }[info.mat] || 'IT\'S STUNNED';
    this.addScore(300, words, 'gold'); this.bumpCombo(2);
    if (s.lead) { this.pd += 6; if (this.danger.on) this.danger.t = Math.max(this.danger.t, CHASE.recoverTime * 0.7); this.ui.whisper('It stumbled. Now\'s your chance!'); }
  };

  // ---------------- pursuer distance, danger and capture ----------------
  P.updateChase = function (dt) {
    const p = this.p; if (this.state !== 'run') return;
    this.recordX();
    const pursued = this.hasPursuers() && !(this.tutorial && this.tutorial.step < 7) && !this.stage.calm;
    // lead pursuer: always one Hollow trailing you when this district has pursuers
    if (pursued && !this.boss) {
      if (this.lead && (this.lead.dead || this.lead.state === 'flee' || !this.stalkers.includes(this.lead))) this.lead = null;
      // Story Mode: no lead pursuer outside danger
      if (!this.lead && this.dawnT <= 0 && !this.awakened && !(this.sty && !(this.danger && this.danger.on))) { this.leadT -= dt; if (this.leadT <= 0) { this.spawnStalker(true, 'runner'); const s = this.stalkers[this.stalkers.length - 1]; s.lead = true; s.z = p.z + 22; this.lead = s; this.leadT = 5; } }
    }
    // distance target
    if (this.danger.on) {
      this.danger.t += dt; const k = clamp(this.danger.t / CHASE.recoverTime, 0, 1);
      const dk = clamp((this.distance - this.danger.d0) / CHASE.recoverDist, 0, 1); const rk = Math.max(k, dk);
      this.pdTarget = CHASE.dangerDist + (CHASE.normalDist - CHASE.dangerDist) * smooth(clamp((rk - 0.4) / 0.6, 0, 1));
      if (rk >= 1) { this.danger.on = false; this.ui.banner('RECOVERED!', 'It\'s falling behind'); this.tipDone('recover'); this.addScore(500, 'ESCAPE', 'cyan'); document.body.classList.remove('danger'); audio.setMusicRate && audio.setMusicRate(1); }
      // footsteps get louder the closer it is
      this.stepT -= dt; if (this.stepT <= 0) { this.stepT = 0.32; audio.sfx('sfx_hit', 0.18 * (1 - rk) + 0.04, 0.45); }
    } else {
      this.surgeT -= dt;
      if (this.surgeT <= 0 && this.breatherT == null || this.surgeT <= 0 && this.breatherT <= 0) { this.surging = 2.5; this.surgeT = rand(12, 18); if (pursued) this.ui.warn('behind'); }
      if (this.surging > 0) this.surging -= dt;
      this.pdTarget = this.surging > 0 ? CHASE.surgeDist : CHASE.normalDist;
    }
    if (this.gloamTarget) this.pdTarget = this.gloamTarget(this.pdTarget);
    this.pdTarget = this.aiLeadTarget(this.pdTarget, dt);
    const sp = this.pdTarget < this.pd ? CHASE.closeSpeed : CHASE.retreatSpeed;
    this.pd += clamp(this.pdTarget - this.pd, -sp * dt, sp * dt);
    this.updateStatus(dt);
    this.updateFronts(dt);
  };
  // the only place collisions are judged: minor => danger (or capture), hard => run over
  P.collide = function (kind, sev) {
    const p = this.p; let heavy = false;
    // 3.12: on levels with soft collisions a hard hit becomes a heavy stumble ('first' = only outside danger)
    if (sev === 'hard' && !this.sty && this.D && (this.D.collision.soft === true || (this.D.collision.soft === 'first' && !(this.danger && this.danger.on)))) { sev = 'minor'; heavy = true; }
    if (sev === 'hard' && this.sty) sev = 'minor'; // Story Mode: nothing ends the run in one hit
    if (sev === 'hard') { this.crash(kind); return; }
    if (heavy) { p.knockT = Math.max(p.knockT || 0, 0.75); this.ui.flash('red'); this.ui.pop('HEAVY HIT!', 'bad'); haptics.fire('heavy'); }
    if (this.tryCrane()) return;
    p.invuln = this.sty ? 2.2 : heavy ? 1.6 : 1.0; p.stumbleT = CHASE.stumbleTime * (this.sty ? 0.7 : 1); this.flowEnd(true); this.combo = 0; this.slowT = 0.2; // a stumble saves half the chain
    audio.sfx('sfx_hit', this.sty ? 0.6 : 0.9); this.addShake(0.5); if (!heavy) this.ui.flash(this.sty ? 'soft' : 'red'); if (!heavy) this.ui.pop(this.sty ? 'OOPS!' : 'STUMBLE!', 'bad'); haptics.fire('impact');
    this.gloamNotice && this.gloamNotice('stumble');
    if (this.anim) this.anim.event('stumble', { kind: kind === 'wall' || kind === 'corner' ? 'side' : kind === 'beam' || kind === 'hanging' || kind === 'gate' ? 'front' : kind === 'obstacle' || kind === 'low' || kind === 'bamboo' ? 'slip' : null, side: p.x > 0 ? 1 : -1 });
    this.player.play('hit', 0.06, { once: true, speed: 1.3 });
    const pursued = this.hasPursuers() && !this.stage.calm;
    if (!pursued) return;
    const strikes = this.gloamCfg ? this.gloamCfg().strikes : 2;
    if (this.danger.on) {
      this.danger.strikes = (this.danger.strikes || 1) + 1;
      if (this.danger.strikes >= strikes) { this.capture(); return; }
      // a forgiving level gives one more chance: it lunges closer and recovery starts over
      if (this.sty) { // Story Mode: it only edges closer, and keeps most of your recovery
        this.danger.t *= 0.4; this.danger.d0 = this.distance - (this.distance - this.danger.d0) * 0.4; this.pd = Math.min(this.pd, CHASE.dangerDist + 1.2);
        this.ui.banner('IT\'S GETTING CLOSER', `${strikes - this.danger.strikes} more stumble${strikes - this.danger.strikes > 1 ? 's' : ''} before it reaches you. Run clean and it fades.`); audio.sfx('sfx_hiss', 0.55, 0.7);
      } else {
        this.danger.t = 0; this.danger.d0 = this.distance; this.pd = Math.min(this.pd, CHASE.dangerDist + 0.4);
        this.ui.banner(strikes - this.danger.strikes > 1 ? 'IT\'S GAINING ON YOU!' : 'IT\'S RIGHT BEHIND YOU!', strikes - this.danger.strikes > 1 ? `${strikes - this.danger.strikes} more stumbles and it reaches you` : 'One more stumble and it reaches you'); audio.sfx('sfx_hiss', 1, 0.7);
      }
      return;
    }
    this.danger = { on: true, t: 0, d0: this.distance, strikes: 1 }; this.pdTarget = CHASE.dangerDist;
    if (!this.lead && !this.boss) { this.spawnStalker(true, 'runner'); const s = this.stalkers[this.stalkers.length - 1]; s.lead = true; s.z = p.z + 12; this.lead = s; this.pd = 12; }
    document.body.classList.add('danger');
    if (this.sty) this.ui.banner('SOMETHING STIRS BEHIND YOU', 'Keep running clean and it will fade away');
    else this.ui.banner('IT\'S CLOSING IN!', 'Recover: don\'t hit anything until it falls back');
    audio.sfx('sfx_hiss', this.sty ? 0.5 : 1, 0.8); audio.setMusicRate && audio.setMusicRate(this.sty ? 1.02 : 1.07);
  };
  P.capture = function () {
    const who = this.boss || this.lead; this.crashReason = 'caught';
    if (who && who.char) { who.char.play('slam', 0.04, { once: true, speed: 1.6 }); if (who.z !== undefined) { who.z = this.p.z + 0.7; who.x = this.p.x; } }
    this.ui.flash('red'); this.addShake(0.6); this.ui.banner('CAPTURED!', `${['', 'One', 'Two', 'Three'][this.danger.strikes || 2] || 'Too many'} stumbles before you recovered let it reach you`);
    this.gloamCapture && this.gloamCapture(); this.anim && this.anim.event('caught');
    audio.sfx('sfx_hiss', 1, 0.6); document.body.classList.remove('danger');
    this.die('caught');
  };
  P.crash = function (kind) {
    this.crashReason = 'crash';
    this.ui.flash('red'); this.ui.impact(); this.addShake(1.0); audio.sfx('sfx_hit', 1, 0.6); haptics.fire('heavy');
    const what = { obstacle: 'You ran straight into it', beam: 'You ran into the beam', collapse: 'The street gave way', gate: 'The barrier hit you', beast: 'The beast ran you down', wall: 'You ran straight into the wall', corner: 'You hit the corner' }[kind] || 'A hard crash';
    this.ui.banner('HARD IMPACT!', what); document.body.classList.remove('danger');
    this.die('crash');
  };

  // ---------------- front enemies ----------------
  P.updateFronts = function (dt) {
    const p = this.p;
    // fairness: never in a dead end or with a corner coming up soon (one threat at a time)
    const blocked = this.tutorial || this.stage.calm || this.bossPhase || this.awakened || this.dawnT > 0 || this.sealed || this.cine || this.distance < (this.mode === 'stage' ? 140 : 70) || (this.route && (this.route.deadWall || (this.roomAhead && this.roomAhead() < 45)));
    this.frontT -= dt;
    if (this.frontT <= 0 && !blocked && !this.fronts.length && !Object.keys(this.status).length) {
      // fairness: no front enemy right before a collapse or a moving gate
      const busy = (this.collapses || []).some((c) => p.z - c.z0 < 55 && p.z - c.z0 > -5) || (this.gates || []).some((g) => p.z - g.z < 55 && p.z - g.z > -5);
      if (!busy) {
        const pool = ['wisp', 'spirit', 'frost', 'knight', 'dazer'];
        if (this.distance > 400 || (this.cycle || 1) >= 2) pool.push('beast');
        this.spawnFront(pool[Math.floor(Math.random() * pool.length)]);
      }
      this.frontT = (this.mode === 'stage' ? rand(15, 24) : rand(9, 14)) / (this.D ? this.D.fronts : 1);
    }
    for (const f of this.fronts) {
      if (f.dead) continue; const F = FRONT[f.type]; f.t += dt;
      const sk = this.songK() * (this.activeSkills && this.activeSkills.slow > 0 ? 0.5 : 1);
      f.z += F.speed * dt * sk;
      if (f.type === 'wisp') f.x = clamp(f.bx + Math.sin(f.t * 2.6) * 2.4, -HW + 0.6, HW - 0.6);
      else if (f.type === 'spirit') { f.lt -= dt; if (f.lt <= 0) { f.lt = 1.3; f.tx = clamp(rand(-HW + 1, HW - 1), -HW + 1, HW - 1); } f.x += (f.tx - f.x) * Math.min(1, dt * 1.5); }
      else if (f.type === 'dazer') f.yy = F.y + Math.sin(f.t * 3) * 0.5;
      else if (f.type === 'knight') { f.swing = Math.sin(f.t * 2.2) > 0.6 ? 1.6 : 1.0; }
      f.root.position.set(f.x, f.yy != null ? f.yy : F.y, f.z);
      if (f.lane) { f.lane.position.set(f.x, 0.05, f.z - 18); f.lane.material.opacity = 0.25 + Math.abs(Math.sin(f.t * 8)) * 0.3; }
      if (f.char) f.char.update(dt);
      const dz = f.z - p.z; // <0 while it is still ahead of you
      if (Math.abs(dz) < 0.9 && this.state === 'run') {
        const w = F.hit * (f.swing || 1); const fy = f.yy != null ? f.yy : F.y;
        const headY = p.y + (p.slideT > 0 ? 0.3 : 1.0);
        const vertical = F.y > 0 ? Math.abs(fy - headY) < 0.8 : p.y < 1.3;
        if (Math.abs(f.x - p.x) < w && vertical && !f.hitDone) {
          f.hitDone = true;
          if (!(p.invuln > 0 || p.dashT > 0 || p.iframe > 0 || this.dawnT > 0 || (this.activeSkills && (this.activeSkills.glide > 0 || this.activeSkills.dash > 0)))) {
            if (this.tryShield()) { /* blocked */ }
            else if (F.hard) { if (this.sty) this.collide('beast', 'minor'); else this.collide('beast', 'hard'); }
            else this.applyStatus(F.status, f);
          }
        } else if (!f.passDone && dz > 1) { f.passDone = true; this.addScore(120, 'AVOIDED', 'cyan'); this.bumpCombo(1); }
      }
      if (dz > 8) { f.dead = true; this.scene.remove(f.root); if (f.lane) this.scene.remove(f.lane); }
    }
    this.fronts = this.fronts.filter((f) => !f.dead);
  };
  P.spawnFront = function (type) {
    const F = FRONT[type]; const p = this.p; let root, ch = null;
    if (F.model === 'stalker') { ch = makeCharacter('stalker', { height: F.h, outline: 0.022, fallbackColor: F.tint }); root = ch.root; ch.play(type === 'beast' ? 'run' : 'run', 0, { speed: type === 'beast' ? 1.5 : 0.6 }); }
    else { root = cloneStatic(F.model, { height: F.h, outline: 0.02 }) || new THREE.Mesh(new THREE.OctahedronGeometry(0.5), toonMaterial({ color: F.tint })); }
    if (!outlineState.enabled) setOutlines(root, false);
    root.traverse((o) => { if (o.isMesh && !o.userData.isOutline && o.material && o.material.color) { o.material = o.material.clone(); o.material.color.multiply(new THREE.Color(F.tint)); } });
    root.rotation.y = F.model === 'moth' ? 0 : Math.PI; // facing you
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: GLOW.warm, color: F.tint, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })); halo.scale.setScalar(F.h * 1.6); halo.position.y = F.y > 0 ? 0 : F.h * 0.6; root.add(halo);
    const x = type === 'beast' ? clamp(p.x + rand(-1, 1), -HW + 1.6, HW - 1.6) : rand(-HW + 1, HW - 1);
    const fz = this.aheadZ(78, 34); if (fz == null) return;
    const f = { type, root, char: ch, x, bx: x, tx: x, lt: 1, z: fz, t: 0, seg: this.route ? this.route.seg : 0 };
    if (type === 'beast') { root.scale.set(1.5, 1, 1.2); const lane = new THREE.Mesh(new THREE.PlaneGeometry(F.hit * 2, 36), new THREE.MeshBasicMaterial({ color: 0xff3a2a, transparent: true, opacity: 0.4, depthWrite: false })); lane.rotation.x = -Math.PI / 2; this.scene.add(lane); f.lane = lane; }
    this.scene.add(root); this.fronts.push(f); this.markActor(root); if (f.lane) this.markActor(f.lane);
    this.ui.frontWarn(F.name, F.tip, F.hard);
    audio.sfx('sfx_hiss', 0.6, type === 'beast' ? 0.55 : 1.5);
  };

  // ---------------- status effects ----------------
  P.applyStatus = function (id, src) {
    const S = STATUS[id]; if (!S) return;
    // never stack two control-disrupting effects: a second one becomes a mild slow instead
    const severe = (k) => k === 'invert' || k === 'blur' || k === 'nojump' || k === 'daze';
    if (severe(id) && Object.keys(this.status).some(severe)) { id = 'slow'; }
    const S2 = STATUS[id];
    this.status[id] = S2.dur * (this.D ? this.D.statusDur : 1); document.body.classList.add('st-' + id);
    this.ui.banner(S2.name.toUpperCase(), S2.on + ' (' + Math.round(this.status[id]) + 's)'); this.ui.flash('cyan'); audio.sfx('sfx_hiss', 0.9, S2.sfx); audio.sfx('sfx_hit', 0.5, 1.4);
    this.player.play('hit', 0.06, { once: true, speed: 1.4 });
    if (src) this.shards.burst(src.x, 1.2, src.z, [new THREE.Color(S2.color).getHex(), 0xffffff], 22, 5);
    // blur: the fog closes in (applied with the other fog changes in gloam.js)
    if (id === 'invert') { this.input.startX = this.input.lastX || this.input.startX; this.input.startPX = this.p.targetX; }
  };
  P.updateStatus = function (dt) {
    for (const id of Object.keys(this.status)) {
      this.status[id] -= dt;
      if (this.status[id] <= 0) this.clearStatus(id);
    }
  };
  P.clearStatus = function (id, quiet) {
    delete this.status[id]; document.body.classList.remove('st-' + id);
    if (id === 'invert') { this.input.startX = this.input.lastX || this.input.startX; this.input.startPX = this.p.targetX; }
    if (!quiet) { this.ui.pop(STATUS[id].off, 'cyan'); audio.sfx('sfx_orb', 0.6, 1.6); }
  };
  P.statusMul = function () { return this.status.slow > 0 ? 0.78 : 1; };
}
