// Story Mode (3.8): a relaxed, cinematic difficulty. Runs alternate between calm stretches
// (no new monsters, fireflies, a warm tone, temple bells) and short active stretches. Every
// behaviour change is gated on this.sty (the game) or audio.story (sound), so the other
// difficulties are untouched.
import * as THREE from 'three';
import { ABILITIES } from './config.js';
import { GLOW } from './world.js';
import { audio, AudioSys } from './audio.js';
import { CHASE } from './gamechase.js';

const rand = (a, b) => a + Math.random() * (b - a);

export const STORY = {
  first: 16,            // seconds of calm at the start of a stage
  calm: [20, 30],       // calm stretch length
  active: [22, 32],     // active stretch length
  preBoss: 12,          // seconds of calm before a boss
  beat: 8,              // calm after a story caption
  sightGap: [20, 34],   // seconds between distant Gloam glimpses while it is quiet
  calmLines: [
    'The lanterns hum softly overhead. Nothing follows you here.',
    'A warm breeze drifts through the street. Take a breath.',
    'Fireflies wander between the eaves.',
    'For a moment, the whole city is quiet.',
    'Somewhere far away, a temple bell answers the night.',
    'The shadows have lost your trail. Enjoy the view.',
  ],
  stirLines: [
    'Something stirs in the dark behind you...',
    'The air turns cold. Shadows are waking.',
    'A whisper slides along the rooftops...',
  ],
};

export function installStoryMode(Game) {
  const P = Game.prototype;

  P.storyInit = function () {
    const on = this.diffId === 'story';
    // the ability buttons show the cheaper Story Mode cost
    for (const id of ['dash', 'burst']) { const el = document.querySelector('#ab-' + id + ' small'); if (el) el.textContent = Math.round(ABILITIES[id].cost * (on ? 0.8 : 1)); }
    document.body.classList.toggle('story-mode', on);
    if (audio.storyMode) audio.storyMode(on);
    if (!on) { this.sty = null; this.storyFliesOff(); return; }
    const timed = this.mode === 'stage' && !this.stage.calm;
    this.sty = { phase: 'calm', t: timed ? STORY.first : 1e9, calmK: 1, bellT: rand(5, 9), line: Math.floor(rand(0, STORY.calmLines.length)), flyT: 0 };
    if (this.world && this.world.baseFog) this.world.baseFog.lerp(new THREE.Color(0xffa860), 0.14); // a warmer dusk
    this.storyFlies();
  };
  P.storyEnd = function () { if (audio.storyMode) audio.storyMode(false); this.storyFliesOff(); };

  // start (or extend) a calm stretch; line false = no whisper
  P.storyCalm = function (t, line) {
    const S = this.sty; if (!S) return;
    if (S.phase === 'calm') S.t = Math.max(S.t, t);
    else { S.phase = 'calm'; S.t = t; if (line !== false) this.ui.whisper(line || STORY.calmLines[S.line++ % STORY.calmLines.length]); }
  };
  // a story caption buys a short calm so it can be read
  P.storyBeat = function () { if (this.sty && !this.bossPhase) this.storyCalm(STORY.beat, false); };

  P.storyUpdate = function (dt) {
    const S = this.sty; if (!S) return;
    this.storyFlyUpdate(dt);
    if (this.state !== 'run') return;
    const danger = this.danger && this.danger.on;
    if (this.mode === 'stage' && !this.stage.calm && !this.bossPhase && !this.tutorial) {
      const left = this.stage.length - this.distance;
      if (this.stage.boss && !S.preBoss && left > 0 && left < (this.runSpeed || 10) * STORY.preBoss) { S.preBoss = 1; this.storyCalm(STORY.preBoss + 6, 'The street falls silent. Something waits ahead. Gather your light.'); }
      S.t -= dt;
      if (S.t <= 0) {
        if (S.phase === 'calm') { S.phase = 'active'; S.t = rand(...STORY.active); this.ui.whisper(STORY.stirLines[Math.floor(rand(0, STORY.stirLines.length))]); }
        else this.storyCalm(rand(...STORY.calm));
      }
    }
    const calm = S.phase === 'calm' && !danger && !this.bossPhase;
    if (calm) { // hold back spawns, fronts and surges, and let the Gloam cool
      for (const k of Object.keys(this.spawnTimers)) this.spawnTimers[k] = Math.max(this.spawnTimers[k], 2.5);
      this.frontT = Math.max(this.frontT, 5); this.surgeT = Math.max(this.surgeT, 6);
      if (this.gl) this.gl.heat = Math.max(0, this.gl.heat - dt * 0.05);
    }
    S.calmK += ((calm ? 1 : 0) - S.calmK) * Math.min(1, dt * 0.6);
    const gs = this.gl ? this.gl.stage : 'quiet';
    const tension = danger || this.bossPhase ? 1 : gs === 'pursuit' ? 0.7 : gs === 'attention' ? 0.35 : 0;
    if (audio.storyTone) audio.storyTone(S.calmK, tension);
    S.bellT -= dt;
    if (S.bellT <= 0) { S.bellT = rand(10, 18); if (S.calmK > 0.5 && audio.storyBell) audio.storyBell(); }
    // outside danger the lead pursuer melts away after a moment
    const L = this.lead;
    if (L && !danger && !L.dead && !this.boss) {
      L.stFade = (L.stFade || 0) + dt;
      if (L.stFade > 1.4) {
        L.dead = true; this.shards.burst(L.x, 1, L.z, [0x5a2a8a, 0x9ff6ff, 0x1a0a2a], 12, 2);
        this.scene.remove(L.char.root); if (L.mark) this.scene.remove(L.mark);
        this.lead = null; this.pd = CHASE.normalDist + 6; this.ui.whisper('It melts back into the dusk.');
      }
    }
  };

  // fireflies that drift around you
  P.storyFlies = function () {
    if (!this.styFly) {
      let n = 64; const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
      const pts = new THREE.Points(g, new THREE.PointsMaterial({ map: GLOW.warm, size: 0.44, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: 0xffd480, opacity: 0.8 }));
      pts.frustumCulled = false;
      this.styFly = { pts, n, ph: new Float32Array(n * 2) };
    }
    const F = this.styFly; const p = this.p; const a = F.pts.geometry.attributes.position.array;
    for (let i = 0; i < F.n; i++) {
      a[i * 3] = rand(-7.5, 7.5); a[i * 3 + 1] = rand(0.5, 5.5); a[i * 3 + 2] = (p ? p.z : 0) - rand(-6, 62);
      F.ph[i * 2] = rand(0, 6.28); F.ph[i * 2 + 1] = rand(0.5, 1.4);
    }
    F.pts.geometry.attributes.position.needsUpdate = true;
    this.scene.add(F.pts);
  };
  P.storyFliesOff = function () { if (this.styFly) this.scene.remove(this.styFly.pts); };
  P.storyFlyUpdate = function (dt) {
    const F = this.styFly; if (!F || !this.p) return;
    const a = F.pts.geometry.attributes.position.array; const pz = this.p.z; const t = this.time;
    for (let i = 0; i < F.n; i++) {
      const ph = F.ph[i * 2], sp = F.ph[i * 2 + 1];
      a[i * 3] += Math.cos(t * 0.6 * sp + ph) * 0.35 * dt;
      a[i * 3 + 1] += Math.sin(t * 0.9 * sp + ph * 1.7) * 0.25 * dt;
      if (a[i * 3 + 2] > pz + 6) a[i * 3 + 2] -= 68; // wrap ahead of you
      if (a[i * 3 + 1] < 0.3) a[i * 3 + 1] = 0.3;
    }
    F.pts.geometry.attributes.position.needsUpdate = true;
    const k = this.sty ? this.sty.calmK : 0.5;
    F.pts.material.opacity = (0.4 + 0.45 * k) * (0.82 + Math.sin(t * 2.3) * 0.18);
    F.pts.material.size = 0.38 + 0.1 * k;
  };
  // abilities cost 20% less in Story Mode (Dawnbreak excepted)
  P.abCost = function (id) { return ABILITIES[id].cost * (this.sty && id !== 'dawn' ? 0.8 : 1); };
}

// Story Mode sound: a low-pass on the music that opens up with tension, a soft wind bed and temple bells
Object.assign(AudioSys.prototype, {
  storyMode(on) { this.story = !!on; if (this.ctx) this.storyNodes(); },
  storyNodes() {
    const ctx = this.ctx; const t = ctx.currentTime;
    if (this.story && !this.tone) {
      this.tone = ctx.createBiquadFilter(); this.tone.type = 'lowpass'; this.tone.frequency.value = 20000; this.tone.Q.value = 0.3;
      try { this.musicGain.disconnect(); this.musicGain.connect(this.tone); this.tone.connect(this.duckGain); } catch { this.tone = null; }
    }
    if (this.story && !this.amb) {
      const g = ctx.createGain(); g.gain.value = 0; g.connect(this.sfxGain);
      // brown-ish noise through a slowly swept band-pass: wind between the houses
      const len = ctx.sampleRate * 4; const buf = ctx.createBuffer(1, len, ctx.sampleRate); const d = buf.getChannelData(0);
      let a = 0, b = 0;
      for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; a = 0.985 * a + 0.15 * w; b = 0.9 * b + 0.1 * a; d[i] = b * 0.9; }
      const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 380; bp.Q.value = 0.6;
      const lfo = ctx.createOscillator(); lfo.frequency.value = 0.06;
      const depth = ctx.createGain(); depth.gain.value = 160; lfo.connect(depth); depth.connect(bp.frequency);
      const out = ctx.createGain(); out.gain.value = 0.16;
      src.connect(bp); bp.connect(out); out.connect(g); src.start(); lfo.start();
      this.amb = { g, k: -1 };
    }
    if (this.amb) { this.amb.g.gain.cancelScheduledValues(t); this.amb.g.gain.setTargetAtTime(this.story ? 0.5 : 0, t, 0.8); this.amb.k = -1; }
    if (this.tone && !this.story) { this.tone.frequency.cancelScheduledValues(t); this.tone.frequency.setTargetAtTime(20000, t, 0.3); this.toneF = 20000; }
  },
  // calm (0..1) and tension (0..1): calm and quiet = muffled music and more wind
  storyTone(calm, tension) {
    if (!this.ctx || !this.story || !this.tone) return;
    const k = Math.max(1 - calm, tension);
    const f = Math.exp(Math.log(3200) + (Math.log(20000) - Math.log(3200)) * k); const t = this.ctx.currentTime;
    if (Math.abs(f - (this.toneF || 20000)) / f > 0.04) { this.toneF = f; this.tone.frequency.setTargetAtTime(f, t, 0.5); }
    if (this.amb && Math.abs(this.amb.k - k) > 0.05) { this.amb.k = k; this.amb.g.gain.setTargetAtTime(0.18 + 0.42 * (1 - k), t, 1); }
  },
  storyBell() {
    if (!this.ctx || !this.amb) return;
    const ctx = this.ctx; const t = ctx.currentTime + 0.05; const f0 = [196, 220, 247, 262, 294][Math.floor(Math.random() * 5)];
    for (const [mul, vol, dur] of [[1, 0.05, 5.5], [2.76, 0.02, 3.2], [5.4, 0.009, 1.8], [0.5, 0.025, 6.5]]) { // bell partials
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = f0 * mul;
      const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.03); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      let out = g;
      if (ctx.createStereoPanner) { const pan = ctx.createStereoPanner(); pan.pan.value = Math.random() * 1.4 - 0.7; g.connect(pan); out = pan; }
      o.connect(g); out.connect(this.amb.g); o.start(t); o.stop(t + dur + 0.1);
    }
  },
});
