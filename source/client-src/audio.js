// Web Audio: music loops + SFX. Starts only after the first tap (iOS rule).
import { save } from './save.js';

export class AudioSys {
  constructor() {
    this.ctx = null; this.buffers = {}; this.music = null; this.musicName = null;
    this.pendingMusic = null; this.unlocked = false; this.urls = {};
  }
  register(name, url) { this.urls[name] = url; }
  // one unlock at a time: repeated taps share the same promise
  unlock() { return this.unlocked ? Promise.resolve() : this._unlocking || (this._unlocking = this._unlock().finally(() => this._unlocking = null)); }
  async _unlock() {
    if (this.unlocked || this.ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain(); this.master.connect(this.ctx.destination);
    this.duckGain = this.ctx.createGain(); this.duckGain.connect(this.master);
    this.musicGain = this.ctx.createGain(); this.musicGain.connect(this.duckGain);
    this.sfxGain = this.ctx.createGain(); this.sfxGain.connect(this.master);
    this.monGain = this.ctx.createGain(); this.monGain.connect(this.master);
    // iOS needs a sound started inside the gesture
    const b = this.ctx.createBuffer(1, 1, 22050); const s = this.ctx.createBufferSource();
    s.buffer = b; s.connect(this.master); s.start(0);
    if (this.ctx.state === 'suspended') await this.ctx.resume().catch(() => {});
    this.unlocked = true;
    this.applySettings();
    if (this.story) this.storyNodes(); // Story Mode ambience (storymode.js)
    this.decodeAll();
    if (this.pendingMusic) this.playMusic(this.pendingMusic);
  }
  async decodeAll() {
    for (const [name, url] of Object.entries(this.urls)) {
      if (this.buffers[name]) continue;
      try {
        const ab = await (await fetch(url)).arrayBuffer();
        this.buffers[name] = await new Promise((res, rej) => this.ctx.decodeAudioData(ab, res, rej));
        if (this.pendingMusic === name && this.musicName !== name) this.playMusic(name);
      } catch (e) { console.warn('audio decode failed', name); }
    }
  }
  applySettings() {
    if (!this.ctx) return;
    const s = save.data.settings;
    this.master.gain.value = s.mute ? 0 : (s.master == null ? 1 : s.master);
    this.monGain.gain.value = s.monsters == null ? 0.9 : s.monsters;
    this.musicGain.gain.value = s.music * 0.55;
    this.sfxGain.gain.value = s.sfx;
  }
  playMusic(name) {
    this.pendingMusic = name;
    if (!this.ctx || !this.buffers[name]) return;
    if (this.musicName === name && this.music) return;
    this.stopMusic();
    const src = this.ctx.createBufferSource();
    src.buffer = this.buffers[name]; src.loop = true;
    const g = this.ctx.createGain(); g.gain.value = 0;
    g.gain.linearRampToValueAtTime(1, this.ctx.currentTime + 0.8);
    src.connect(g); g.connect(this.musicGain); src.start();
    src.playbackRate.value = this.musicRate || 1;
    this.music = { src, g }; this.musicName = name;
  }
  setMusicRate(r) { this.musicRate = r; if (this.music && this.music.src) this.music.src.playbackRate.value = r; }
  stopMusic() {
    if (this.music) {
      const { src, g } = this.music; const t = this.ctx.currentTime;
      g.gain.cancelScheduledValues(t); g.gain.setValueAtTime(g.gain.value, t);
      g.gain.linearRampToValueAtTime(0, t + 0.4); src.stop(t + 0.45);
    }
    this.music = null; this.musicName = null;
  }
  sfx(name, vol = 1, rate = 1) {
    if (!this.ctx || !this.buffers[name]) return;
    const src = this.ctx.createBufferSource(); src.buffer = this.buffers[name];
    src.playbackRate.value = rate;
    const g = this.ctx.createGain(); g.gain.value = vol * (this.story && name === 'sfx_hiss' ? 0.65 : 1);
    src.connect(g); g.connect(name === 'sfx_hiss' ? this.monGain : this.sfxGain); src.start();
  }
  // a sound placed left or right (pan -1..1); mon routes it through the monster-voice volume
  sfxPan(name, vol = 1, rate = 1, pan = 0, mon = false) {
    if (!this.ctx || !this.buffers[name]) return;
    const src = this.ctx.createBufferSource(); src.buffer = this.buffers[name]; src.playbackRate.value = rate;
    const g = this.ctx.createGain(); g.gain.value = vol * (this.story && mon ? 0.7 : 1); src.connect(g);
    let out = g; if (this.ctx.createStereoPanner) { const p = this.ctx.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, pan)); g.connect(p); out = p; }
    out.connect(mon ? this.monGain : this.sfxGain); src.start();
  }
  // music falls toward silence when something is close (k 0..1)
  duck(k, time = 0.6) {
    if (!this.ctx || !this.duckGain) return; const t = this.ctx.currentTime;
    this.duckGain.gain.cancelScheduledValues(t); this.duckGain.gain.setTargetAtTime(1 - Math.max(0, Math.min(1, k)), t, time / 3);
  }
  suspend() { if (this.ctx && this.ctx.state === 'running') this.ctx.suspend().catch(() => {}); }
  resume() { if (this.ctx && this.ctx.state !== 'running') this.ctx.resume().catch(() => {}); }
}
export const audio = new AudioSys();
