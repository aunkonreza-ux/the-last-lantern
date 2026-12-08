// Haptics: OFF by default. Only a few meaningful moments, never for steering or running.
// Uses the Vibration API where the browser has it (Android Chrome); iPhone browsers don't offer it,
// so there it silently does nothing.
import { save } from './save.js';
const PATTERNS = { impact: 35, heavy: [60, 40, 70], counter: 20, special: 30, capture: [90, 60, 140], night: [25, 40, 25] };
let last = 0;
export const haptics = {
  supported: typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function',
  fire(kind) {
    if (!save.data.settings.haptics || !this.supported) return;
    const now = performance.now(); if (now - last < 300) return; last = now; // never a buzz storm
    try { navigator.vibrate(PATTERNS[kind] || 25); } catch (e) { /* not allowed here: ignore */ }
  },
  stop() { if (this.supported) try { navigator.vibrate(0); } catch (e) {} },
};
