// Auto quality: steps down a tier after two slow 2-second windows, and (new in Stage 0) steps
// back up after a sustained fast stretch, so one stutter no longer costs a whole session.
// Pure: main.js feeds it one average frame time per 2-second window.
export const TIERS = ['high', 'medium', 'low'];
export const AQ = {
  slowMs: 19.5,     // a window averaging slower than this counts as slow
  slowWindows: 2,   // consecutive slow windows before stepping down
  fastMs: 14.5,     // a window averaging faster than this counts as fast (headroom above 60 fps)
  fastWindows: 8,   // consecutive fast windows (16 s) before stepping up
  coolSec: 30,      // never step up within this long of the last step down
  maxUps: 2,        // after this many failed step-ups to a tier (it was slow again), stop trying it
};

export function makeAutoQuality(tier = 'high') { return { tier, slow: 0, fast: 0, downAt: -Infinity, fails: {} }; }

// Returns the new tier when it changes, otherwise null. now is in seconds.
export function autoQualityWindow(s, avgMs, now) {
  const i = TIERS.indexOf(s.tier);
  if (avgMs > AQ.slowMs) { s.slow++; s.fast = 0; } else { s.slow = 0; if (avgMs < AQ.fastMs) s.fast++; else s.fast = 0; }
  if (s.slow >= AQ.slowWindows) {
    s.slow = 0; s.fast = 0;
    if (i < TIERS.length - 1) {
      if (s.upAt !== undefined && now - s.upAt < 60) s.fails[s.tier] = (s.fails[s.tier] || 0) + 1; // the last step up did not hold
      s.tier = TIERS[i + 1]; s.downAt = now; return s.tier;
    }
    return null;
  }
  if (s.fast >= AQ.fastWindows && i > 0 && now - s.downAt >= AQ.coolSec) {
    const up = TIERS[i - 1]; s.fast = 0;
    if ((s.fails[up] || 0) >= AQ.maxUps) return null;
    s.tier = up; s.upAt = now; return s.tier;
  }
  return null;
}
