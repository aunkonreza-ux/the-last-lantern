// The Gloam: a presence more than a monster. It is never explained in text.
// heat (0..1) rises with your mistakes and with a bright lantern, and falls while you run clean.
// Stages: quiet -> presence -> attention -> pursuit -> danger -> capture.
import * as THREE from 'three';
import { TUNING as T } from './config.js';
import { GLOW } from './world.js';
import { audio } from './audio.js';
import { haptics } from './haptics.js';
import { STORY } from './storymode.js';

const HW = T.streetHalfWidth;
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export const GLOAM = {
  stumble: 0.42, scrape: 0.16, knock: 0.22,   // heat added by mistakes
  lightPull: 0.014,                           // per second while your lantern burns very bright
  decay: 0.03,                                // per second of clean running
  stages: { presence: 0.08, attention: 0.3, pursuit: 0.55 },
  sightGap: { presence: [13, 20], attention: [7, 11] },
};
// per difficulty: how fast it gets interested, how fast it loses you, how many stumbles it takes, how close it dares
export const GLOAM_DIFF = {
  story:     { heat: 0.4,  decay: 2.4, strikes: 4, near: 1.6 },
  easy:      { heat: 0.8,  decay: 1.35, strikes: 4, near: 1.18 },
  normal:    { heat: 1,    decay: 1,   strikes: 3, near: 1 },
  hard:      { heat: 1.15, decay: 0.8, strikes: 2, near: 0.92 },
  nightmare: { heat: 1.3,  decay: 0.7, strikes: 2, near: 0.88 },
};

// a tall, thin, hunched figure in a long tattered veil, a crown of three backward hooks and one pale vertical eye
let SHADOW_TEX = null;
function shadowTex() {
  if (SHADOW_TEX) return SHADOW_TEX;
  const c = document.createElement('canvas'); c.width = 32; c.height = 128; const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 0, 128); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.55, 'rgba(0,0,0,0.6)'); g.addColorStop(1, 'rgba(0,0,0,0.95)');
  x.fillStyle = g; x.fillRect(0, 0, 32, 128);
  const h = x.createLinearGradient(0, 0, 32, 0); h.addColorStop(0, 'rgba(0,0,0,1)'); h.addColorStop(0.5, 'rgba(0,0,0,0)'); h.addColorStop(1, 'rgba(0,0,0,1)');
  x.globalCompositeOperation = 'destination-out'; x.fillStyle = h; x.fillRect(0, 0, 32, 128);
  SHADOW_TEX = new THREE.CanvasTexture(c); return SHADOW_TEX;
}
export function buildGloam() {
  const root = new THREE.Group(); root.name = 'gloam';
  const dark = new THREE.MeshBasicMaterial({ color: 0x06050b, transparent: true, opacity: 0, depthWrite: true });
  const veil = new THREE.MeshBasicMaterial({ color: 0x0b0914, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false });
  const body = new THREE.Group(); root.add(body);
  const cloak = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.62, 2.3, 7, 1, true), dark); cloak.position.y = 1.15; body.add(cloak);
  const chest = new THREE.Mesh(new THREE.SphereGeometry(0.3, 8, 6), dark); chest.scale.set(1.1, 0.8, 0.8); chest.position.set(0, 2.25, 0.06); body.add(chest);
  const neck = new THREE.Group(); neck.position.set(0, 2.42, 0.12); body.add(neck);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.2, 8, 6), dark); head.scale.set(0.85, 1.5, 0.95); head.position.set(0, 0.2, 0.08); neck.add(head);
  for (const s of [-1, 0, 1]) { const hk = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.55, 4), dark); hk.position.set(s * 0.1, 0.48, -0.08); hk.rotation.set(-0.9 - Math.abs(s) * 0.2, 0, s * 0.35); neck.add(hk); }
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0xdff6ff, transparent: true, opacity: 0, fog: false, depthWrite: false });
  const eye = new THREE.Mesh(new THREE.PlaneGeometry(0.045, 0.19), eyeMat); eye.position.set(0, 0.24, 0.27); neck.add(eye);
  const glowMat = new THREE.SpriteMaterial({ map: GLOW.cyan || GLOW.warm, color: 0x9fdcff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
  const glow = new THREE.Sprite(glowMat); glow.scale.setScalar(0.7); glow.position.set(0, 0.24, 0.3); neck.add(glow);
  const arms = [];
  for (const s of [-1, 1]) { const a = new THREE.Group(); a.position.set(s * 0.34, 2.18, 0.05); const m = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.05, 1.7, 5), dark); m.position.y = -0.85; a.add(m); a.rotation.z = s * 0.08; body.add(a); arms.push(a); }
  const veils = [];
  for (let i = 0; i < 4; i++) { const v = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 1.5), veil); v.position.set((i - 1.5) * 0.28, 0.55, -0.32); v.rotation.y = (i - 1.5) * 0.4; body.add(v); veils.push(v); }
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 1), new THREE.MeshBasicMaterial({ map: shadowTex(), transparent: true, opacity: 0, depthWrite: false, color: 0x000000 }));
  shadow.rotation.x = -Math.PI / 2; shadow.renderOrder = 2;
  root.traverse((o) => { o.frustumCulled = false; if (o.geometry) o.geometry.userData.shared = true; });
  shadow.geometry.userData.shared = true;
  return { root, body, neck, eye, glow, arms, veils, shadow, mats: { dark, veil, eye: eyeMat, glow: glowMat, shadow: shadow.material } };
}

export function installGloam(Game) {
  const P = Game.prototype;
  P.gloamCfg = function () { return GLOAM_DIFF[this.diffId] || GLOAM_DIFF.normal; };
  P.initGloam = function () {
    if (!this.gm) this.gm = buildGloam();
    const g = this.gm; this.scene.add(g.root); this.scene.add(g.shadow);
    g.root.visible = false; g.shadow.visible = false;
    this.gl = { heat: 0, stage: 'quiet', sightT: rand(10, 16), sight: null, stumbleZ: null, strikes: 0, stepT: 0, breathT: rand(6, 10), duck: 0, flick: 1, fog: null, capT: 0 };
  };
  P.cleanupGloam = function () {
    if (this.gm) { this.scene.remove(this.gm.root); this.scene.remove(this.gm.shadow); }
    audio.duck && audio.duck(0, 0.3);
    this.restoreFog(); this.gl = null; this.gFlick = 1;
    document.body.classList.remove('gl-presence', 'gl-attention', 'gl-pursuit', 'captured');
  };
  P.restoreFog = function () { const gl = this.gl; if (gl && gl.fog && gl.fog.obj) { gl.fog.obj.near = gl.fog.near; gl.fog.obj.far = gl.fog.far; } };
  P.gloamActive = function () {
    return this.state === 'run' && this.hasPursuers && this.hasPursuers() && !this.stage.calm && !(this.tutorial && this.tutorial.step < 7)
      && !this.awakened && !(this.dawnT > 0) && !this.bossPhase && this.variant !== 'raid';
  };
  // something it can feel: a mistake. kind: 'stumble' | 'scrape' | 'knock'
  P.gloamNotice = function (kind) {
    if (this.aiNoise) this.aiNoise(this.p.x, kind === 'stumble' ? 1.2 : 0.7); // monsters hear it too (ai.js)
    const gl = this.gl;
    if (gl) gl.dX = this.p.x; // where it last heard you
    if (!gl || !this.gloamActive()) return;
    gl.heat = clamp(gl.heat + (GLOAM[kind] || 0.2) * this.gloamCfg().heat, 0, 1);
    if (kind === 'stumble') { gl.stumbleZ = this.p.z; gl.inspect = true; }
    gl.calmT = 0;
  };
  // it keeps closer when it is hunting you (outside danger only: danger has its own distances)
  P.gloamTarget = function (pdT) {
    const gl = this.gl; if (!gl || !this.gloamActive() || (this.danger && this.danger.on)) return pdT;
    return Math.max(4, pdT * this.gloamCfg().near - gl.heat * 2.2);
  };
  P.gloamStage = function () {
    const gl = this.gl; if (!gl) return 'quiet';
    if (this.danger && this.danger.on) return 'danger';
    const S = GLOAM.stages; return gl.heat >= S.pursuit ? 'pursuit' : gl.heat >= S.attention ? 'attention' : gl.heat >= S.presence ? 'presence' : 'quiet';
  };

  P.updateGloam = function (dt) {
    const gl = this.gl; if (!gl) return; const p = this.p; const g = this.gm; const cfg = this.gloamCfg();
    const active = this.gloamActive();
    if (!active) {
      // night belongs to you: it withdraws
      if (this.awakened || this.dawnT > 0) gl.heat = Math.max(0, gl.heat - dt * 0.5);
    } else {
      gl.calmT = (gl.calmT || 0) + dt;
      if (this.glowK > 0.85) gl.heat += GLOAM.lightPull * cfg.heat * dt;            // drawn to a very bright lantern
      if (!(this.danger && this.danger.on) && gl.calmT > 2) gl.heat -= GLOAM.decay * cfg.decay * dt; // clean running shakes it off
      gl.heat = clamp(gl.heat, 0, 1);
    }
    const stage = active ? this.gloamStage() : 'quiet';
    if (stage !== gl.stage) {
      const b = document.body.classList; for (const s of ['presence', 'attention', 'pursuit']) b.toggle('gl-' + s, stage === s || (s === 'pursuit' && stage === 'danger'));
      if (gl.stage === 'danger' && stage !== 'danger') { gl.sightT = rand(1.5, 3); gl.inspect = true; } // it lost you, and goes looking
      gl.stage = stage;
    }

    // ---- sightings: far ahead in the fog, at the edge of the street ----
    gl.sightT -= dt;
    const gap = GLOAM.sightGap[stage] || (this.sty && stage === 'quiet' ? STORY.sightGap : null); // Story Mode: an occasional distant glimpse
    if (!gl.sight && gap && gl.sightT <= 0 && active) {
      const d = rand(48, 64); const room = this.roomAhead ? this.roomAhead() : 999;
      if (room > d + 8 && !(this.routeBusy && this.routeBusy(p.z - d))) this.gloamSight(d);
      gl.sightT = rand(...gap);
    }
    if (gl.sight) this.updateSight(dt); else if (!gl.cap) g.root.visible = false;

    // ---- behind you: a long shadow and footsteps ----
    const chasing = active && (stage === 'pursuit' || stage === 'danger') && this.pd != null;
    const close = chasing ? clamp(1 - (this.pd - 2.4) / 9, 0, 1) : 0;
    gl.close = gl.close == null ? close : gl.close + (close - gl.close) * Math.min(1, dt * 2.5);
    const sm = g.mats.shadow; const so = chasing ? 0.32 + gl.close * 0.45 : 0;
    sm.opacity += (so - sm.opacity) * Math.min(1, dt * 2);
    g.shadow.visible = sm.opacity > 0.01;
    if (g.shadow.visible) {
      const L = 6 + gl.close * 14; const bz = p.z + (this.pd || 8);
      const lx = this.lead ? this.lead.x : p.x;
      g.shadow.scale.set(1.2 + gl.close * 0.8, L, 1); g.shadow.position.set(lx + Math.sin(this.time * 1.3) * 0.15, 0.04, bz - L / 2);
    }
    if (chasing && !(this.leadLost > 0)) {
      gl.stepT -= dt;
      if (gl.stepT <= 0) {
        gl.stepT = stage === 'danger' ? rand(0.26, 0.34) : rand(0.38, 0.7) * (Math.random() < 0.15 ? 2.2 : 1); // irregular, then relentless
        const pan = this.lead ? clamp((this.lead.x - p.x) / HW, -1, 1) : 0;
        (audio.sfxPan || audio.sfx).call(audio, 'sfx_hit', (0.05 + gl.close * 0.2) * (this.sty ? 0.6 : 1), 0.4 + Math.random() * 0.06, pan, true);
      }
      gl.breathT -= dt;
      if (gl.breathT <= 0) { gl.breathT = rand(5, 9) - gl.close * 2.5; (audio.sfxPan || audio.sfx).call(audio, 'sfx_hiss', (0.12 + gl.close * 0.25) * (this.sty ? 0.55 : 1), 0.5, 0, true); }
    }
    // ---- atmosphere: music falls toward silence, fog closes in, the lantern flickers ----
    const tension = active ? Math.max(gl.close * 0.9, stage === 'attention' ? 0.25 : stage === 'presence' ? 0.1 : 0, gl.sight ? 0.35 * gl.sight.a : 0) : 0;
    const duck = clamp(tension, 0, 0.85) * (this.sty ? 0.45 : 1);
    if (Math.abs(duck - gl.duck) > 0.03) { gl.duck = duck; audio.duck && audio.duck(duck, 0.6); }
    const fog = this.realScene && this.realScene.fog;
    if (fog) {
      if (!gl.fog || gl.fog.obj !== fog) gl.fog = { obj: fog, near: fog.near, far: fog.far };
      const fk = (gl.fk || 0) + (tension - (gl.fk || 0)) * Math.min(1, dt * 0.8); gl.fk = fk;
      const blur = this.status && this.status.blur > 0 ? 0.5 : 1; // the ink-blur status shares the fog
      const soft = this.sty ? 0.5 : 1; // Story Mode: the dark closes in only half as far
      fog.near = gl.fog.near * (1 - fk * 0.35 * soft) * blur; fog.far = gl.fog.far * (1 - fk * 0.28 * soft) * blur;
    }
    const fl = tension > 0.2 ? (Math.sin(this.time * 31) * Math.sin(this.time * 7.3) > 0.55 ? 1 - tension * 0.45 : 1) : 1;
    this.gFlick = (this.gFlick || 1) + (fl - (this.gFlick || 1)) * Math.min(1, dt * 18);
  };

  P.gloamSight = function (d) {
    const gl = this.gl; const g = this.gm; const p = this.p;
    const side = Math.random() < 0.5 ? -1 : 1;
    gl.sight = { t: 0, a: 0, x: side * (HW - rand(0.2, 0.6)), z: p.z - d, phase: 'in', hold: rand(2.2, 3.6) * (this.sty ? 1.6 : 1), inspect: !!gl.inspect, look: 0, side, walk: gl.stage === 'attention' && Math.random() < 0.7 ? rand(1.6, 2.6) : 0, gait: 0, twT: rand(0.8, 2), tw: 0 };
    gl.inspect = false;
    g.root.visible = true; g.root.position.set(gl.sight.x, 0, gl.sight.z); g.root.rotation.y = 0;
  };
  P.updateSight = function (dt) {
    const gl = this.gl; const s = gl.sight; const g = this.gm; const p = this.p;
    s.t += dt; const dz = p.z - s.z; // metres between you and it (positive = it is ahead)
    if (s.phase === 'in') { s.a = Math.min(1, s.a + dt / 1.4); if (s.a >= 1) s.phase = 'watch'; }
    else if (s.phase === 'watch') { s.hold -= dt; if (s.hold <= 0) s.phase = 'out'; }
    if (dz < 24 && s.phase !== 'out') s.phase = 'out';
    if (s.phase === 'out') { s.a -= dt / (dz < 24 ? 0.45 : 0.9); s.rise = (s.rise || 0) + dt * 0.8; }
    if (s.a <= 0 || dz < 6 || !this.gloamActive()) { gl.sight = null; g.root.visible = false; return; }
    // searching: it inspects the ground, then lifts its head; it turns between the street and your light; it hesitates
    const k = s.a; const m = g.mats;
    m.dark.opacity = 0.93 * k; m.veil.opacity = 0.55 * k; m.eye.opacity = k * (0.65 + 0.35 * Math.sin(s.t * 1.7)); m.glow.opacity = k * 0.6; g.glow.scale.setScalar(1.1);
    const inspecting = s.inspect && s.t < 1.9;
    g.body.rotation.x = inspecting ? 0.55 : 0.12 + Math.sin(s.t * 0.9) * 0.04;
    const toYou = Math.atan2(p.x - s.x, p.z - s.z); // yaw that faces you (it looks along +z, down the street toward you)
    let want;
    if (inspecting) want = -s.side * 0.6;
    else if (s.t < 2.4) want = Math.sin(s.t * 1.1) * 0.9 - s.side * 0.3; // scanning
    // drawn to your light; with a dim lantern far away it looks where it last heard you
    else want = this.glowK > 0.55 || dz < 26 || gl.stage === 'pursuit' || gl.stage === 'danger' ? toYou * (this.glowK > 0.6 ? 1 : 0.7)
      : Math.atan2((gl.dX != null ? gl.dX : s.x) - s.x, Math.max(4, dz)) + Math.sin(s.t * 0.9) * 0.35;
    s.look += (want - s.look) * Math.min(1, dt * (s.t < 2.4 ? 1.6 : 3.2));
    g.neck.rotation.y = s.look; g.neck.rotation.z = Math.sin(s.t * 0.7) * 0.18; g.neck.rotation.x = inspecting ? 0.5 : 0;
    g.body.rotation.y = s.look * 0.35;
    // it rises out of the ground as it appears, and can take a few lurching steps across the street
    const emerge = s.phase === 'in' ? (1 - s.a) : 0;
    let bob = 0, sway = 0;
    if (s.walk > 0 && s.phase === 'watch' && !inspecting) {
      const v = 1.1; const dx = -s.side * v * dt; s.x += dx; s.walk -= dt; s.gait += v * dt * 3.1; // gait follows distance moved
      bob = Math.abs(Math.sin(s.gait)) * 0.14; sway = Math.sin(s.gait) * 0.12;
      for (let i = 0; i < g.arms.length; i++) g.arms[i].rotation.x = Math.sin(s.gait + i * Math.PI) * 0.25;
      if (s.walk <= 0) s.hold = Math.max(s.hold, 1.2); // stops, as if it heard something
    }
    // unnatural breathing and sudden head twitches
    const br = Math.sin(s.t * 1.3) * 0.5 + Math.sin(s.t * 3.7) * 0.2; g.body.scale.set(1 + br * 0.03, 1 + br * 0.015, 1 + br * 0.03);
    s.twT -= dt; if (s.twT <= 0) { s.twT = rand(1.2, 2.6); s.tw = (Math.random() < 0.5 ? -1 : 1) * rand(0.35, 0.6); }
    s.tw *= Math.exp(-dt * 2.5); g.neck.rotation.z += s.tw;
    g.body.rotation.z = sway;
    g.root.position.set(s.x, -emerge * 1.6 + bob + (s.rise || 0) * 0.5, s.z);
    g.root.scale.setScalar(1 + (s.rise || 0) * 0.15);
    for (let i = 0; i < g.veils.length; i++) g.veils[i].rotation.x = 0.15 + Math.sin(s.t * 2.2 + i) * 0.12;
    if (!(bob || sway)) for (const a of g.arms) a.rotation.x = Math.sin(s.t * 0.8 + a.position.x) * 0.06;
  };

  // the capture: it reaches you. A short look back, darkness, then the results screen with Retry.
  P.gloamCapture = function () {
    const gl = this.gl; if (!gl) return; const g = this.gm; const p = this.p;
    gl.sight = null; gl.cap = { t: 0 };
    g.root.visible = true; g.root.scale.setScalar(1.08); g.root.position.set(p.x + 0.3, 0, p.z + 2.2); g.root.rotation.y = Math.PI;
    g.body.rotation.set(0.35, 0, 0); g.neck.rotation.set(0.35, 0, 0);
    const m = g.mats; m.dark.opacity = 0.97; m.veil.opacity = 0.7; m.eye.opacity = 1; m.glow.opacity = 0.9; g.glow.scale.setScalar(0.7);
    gl.cap.z0 = p.z + 3.4; g.root.position.z = gl.cap.z0; g.root.position.y = -0.8;
    document.body.classList.add('captured'); haptics.fire('capture');
    audio.duck && audio.duck(1, 0.25);
  };
  // capture timeline (real seconds): rises behind you, rears up, lunges, then its arms close around you
  P.updateGloamCapture = function (dt) {
    const gl = this.gl; if (!gl || !gl.cap) return; const g = this.gm; const p = this.p; const c = gl.cap; c.t += dt; const t = c.t;
    const k1 = Math.min(1, t / 0.35), k2 = clamp((t - 0.35) / 0.3, 0, 1), k3 = clamp((t - 0.65) / 0.35, 0, 1);
    g.root.position.y = -0.8 * (1 - k1 * k1);
    g.root.position.z = c.z0 - (c.z0 - (p.z + 1.05)) * (k2 * k2 * (3 - 2 * k2)); // never closer than ~1 m: it seizes, it doesn't merge
    g.root.position.x = p.x + 0.3 * (1 - k2);
    g.body.rotation.x = 0.35 * k1 - 0.25 * k1 * (1 - k2) + 0.5 * k2;   // rears back, then drives forward
    g.neck.rotation.x = 0.35 + 0.3 * k2;
    for (const a of g.arms) { a.rotation.x = -0.4 * k1 - 1.2 * k2 - 0.4 * k3; a.rotation.z = (a.position.x > 0 ? -1 : 1) * 0.6 * k3; }
    g.mats.eye.opacity = 0.5 + 0.5 * k1; g.mats.glow.opacity = 0.4 + 0.6 * k2;
  };
  P.updateCaptureCam = function (tgt, look) {
    const gl = this.gl; if (!gl || !gl.cap || this.endReason !== 'caught') return false; const p = this.p;
    gl.cap.t += 1 / 60;
    // ahead of the hero, looking back at them and at what stands behind them
    tgt.set(p.x - 1.6, 2.0, p.z - 4.2); look.set(p.x, 1.5, p.z + 1.4);
    return true;
  };
}
