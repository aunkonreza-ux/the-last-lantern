// Optional tilt steering. Never turns itself on: the player picks it in Settings (and on iPhone
// grants motion access). It only produces a steering target; the same movement code as touch uses it.
import { save, persist } from './save.js';
const SENS = { low: 30, medium: 20, high: 13 }; // degrees of tilt for full left/right
export const gyro = {
  active: false, gamma: 0, filt: 0, neutral: 0, seen: false, lastT: 0, msg: '',
  available() { return typeof window !== 'undefined' && 'DeviceOrientationEvent' in window; },
  onEvent: null,
  // must be called from a tap (iOS asks for permission only then)
  async enable() {
    if (!this.available()) { this.msg = 'This device or browser has no motion sensor. Touch steering stays on.'; return false; }
    try {
      const DOE = window.DeviceOrientationEvent;
      if (typeof DOE.requestPermission === 'function') {
        const r = await DOE.requestPermission();
        if (r !== 'granted') { this.msg = 'Motion access was not allowed. Touch steering stays on. You can allow it later in Settings.'; return false; }
      }
    } catch (e) { this.msg = 'Motion access could not be requested here. Touch steering stays on.'; return false; }
    this.listen();
    // wait briefly for a reading; desktop browsers have the API but no sensor
    const ok = await new Promise((res) => { const t0 = performance.now(); const chk = () => { if (this.seen) res(true); else if (performance.now() - t0 > 1500) res(false); else setTimeout(chk, 100); }; chk(); });
    if (!ok) { this.stopListen(); this.msg = 'No tilt readings came from this device. Touch steering stays on.'; return false; }
    this.calibrate(); this.msg = 'Tilt steering is on. Hold the phone the way you like and tap Calibrate.';
    return true;
  },
  listen() {
    if (this.onEvent) return;
    this.onEvent = (e) => {
      if (e.gamma == null) return;
      // keep "left/right tilt" correct if the screen is rotated
      const ang = (screen.orientation && screen.orientation.angle) || window.orientation || 0;
      let g = e.gamma; if (ang === 90) g = e.beta; else if (ang === -90 || ang === 270) g = -e.beta; else if (ang === 180) g = -e.gamma;
      this.gamma = g; this.seen = true; this.lastT = performance.now();
    };
    window.addEventListener('deviceorientation', this.onEvent);
  },
  stopListen() { if (this.onEvent) window.removeEventListener('deviceorientation', this.onEvent); this.onEvent = null; this.seen = false; },
  calibrate() { this.neutral = this.gamma; this.filt = this.gamma; save.data.settings.gyroNeutral = this.neutral; persist(); },
  start() { this.active = save.data.settings.steerMode === 'tilt' && !!this.onEvent; if (this.active && save.data.settings.gyroAutoCal !== false) this.calibrate(); else if (this.active) this.neutral = save.data.settings.gyroNeutral || 0; },
  // smoothed steering target in -1..1 (time based, so the same at any frame rate)
  target(dt) {
    if (!this.active) return null;
    if (performance.now() - this.lastT > 1000) return null; // sensor went quiet: fall back to touch
    this.filt += (this.gamma - this.filt) * (1 - Math.exp(-dt / 0.12)); // removes sensor jitter, ~120 ms
    const s = save.data.settings; const range = SENS[s.gyroSens] || SENS.medium; const dz = s.gyroDead == null ? 2 : s.gyroDead;
    let d = this.filt - this.neutral; d = Math.abs(d) <= dz ? 0 : d - Math.sign(d) * dz;
    const v = Math.max(-1, Math.min(1, d / range));
    return Math.sign(v) * Math.pow(Math.abs(v), 1.25); // gentle near the middle, strong at big tilts
  },
};
