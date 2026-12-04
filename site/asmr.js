/* The Last Lantern - ASMR audio layer (v3.10.0)
 *
 * Everything here is synthesised in the browser at load time (no extra downloads):
 * surface footsteps, cloth/hair/lantern Foley, ambience per chapter, energy pickups,
 * combat layers, Gloam's sound identity, boss voices, a Story Mode piano layer and a
 * dynamic mixer with independent buses and a limiter.
 *
 * game.js calls window.LLASMR(GameClass, audio, save, persist) once, after its own
 * mixins. This file only wraps existing methods (it never changes game rules), and
 * every hook is wrapped in try/catch so a sound problem can never stop gameplay.
 * ASMR detail "Off" gives back the original 3.8 sound exactly.
 */
(function () {
  "use strict";
  var SR = 24000; // synthesis rate for one-shots (resampled by the browser on playback)
  var LEVEL_NAMES = ["OFF", "SUBTLE", "IMMERSIVE", "ENHANCED"];
  var DETAIL = [0, 0.55, 1, 1.3];
  var LEVEL_DESC = [
    "Off: the original game sounds only.",
    "Subtle: footsteps, pickups and combat layers, with very few small details.",
    "Immersive: adds cloth, hair, lantern and surface details, and living ambience.",
    "Enhanced: every detail layer, plus HRTF 3D positioning for Gloam and enemies (best with headphones).",
  ];
  var MOBILE = /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent || "");

  /* ------------------------------------------------------------------ DSP */
  var R = Math.random;
  function rr(a, b) { return a + (b - a) * R(); }
  function pick(a) { return a[Math.floor(R() * a.length)]; }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function arr(sec) { return new Float32Array(Math.max(1, Math.ceil(sec * SR))); }
  function coef(type, f, q) {
    var w = (2 * Math.PI * Math.min(f, SR * 0.45)) / SR, c = Math.cos(w), s = Math.sin(w), al = s / (2 * q);
    var b0, b1, b2;
    if (type === "lp") { b0 = (1 - c) / 2; b1 = 1 - c; b2 = b0; }
    else if (type === "hp") { b0 = (1 + c) / 2; b1 = -(1 + c); b2 = b0; }
    else { b0 = al; b1 = 0; b2 = -al; }
    var a0 = 1 + al;
    return [b0 / a0, b1 / a0, b2 / a0, (-2 * c) / a0, (1 - al) / a0];
  }
  // biquad in place; f may be a function of normalised time (0..1) for sweeps
  function filt(x, type, f, q, from, to) {
    from = from || 0; to = to || x.length;
    var n = to - from, k = typeof f === "function" ? null : coef(type, f, q);
    var x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (var i = from; i < to; i++) {
      if (!k || (i - from) % 32 === 0) { if (typeof f === "function") k = coef(type, f((i - from) / n), q); }
      var xi = x[i], y = k[0] * xi + k[1] * x1 + k[2] * x2 - k[3] * y1 - k[4] * y2;
      x2 = x1; x1 = xi; y2 = y1; y1 = y; x[i] = y;
    }
    return x;
  }
  function noise(len) { var x = new Float32Array(len); for (var i = 0; i < len; i++) x[i] = R() * 2 - 1; return x; }
  // add a filtered noise burst with exponential decay at time t (s)
  function burst(out, t, dur, amp, type, f, q, att) {
    var s = Math.floor(t * SR), n = Math.floor(dur * SR); if (s >= out.length) return;
    var b = noise(n); filt(b, type, f, q);
    att = att || 0.0008;
    var na = Math.max(1, att * SR), tau = dur / 5;
    for (var i = 0; i < n && s + i < out.length; i++) {
      var e = (i < na ? i / na : 1) * Math.exp(-(i / SR) / tau);
      out[s + i] += b[i] * e * amp;
    }
  }
  // grain of filtered noise with raised-cosine window
  function grain(out, t, dur, amp, type, f, q) {
    var s = Math.floor(t * SR), n = Math.floor(dur * SR); if (s >= out.length || n < 2) return;
    var b = noise(n); filt(b, type, f, q);
    for (var i = 0; i < n && s + i < out.length; i++) out[s + i] += b[i] * amp * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n));
  }
  // damped sinusoid partials (modal synthesis)
  function modes(out, t, fs, decs, amps, att, glide) {
    var s = Math.floor(t * SR); att = att || 0.001;
    for (var m = 0; m < fs.length; m++) {
      var f = fs[m], d = decs[m], a = amps[m], ph = R() * 6.283, n = Math.min(out.length - s, Math.floor(d * 7 * SR));
      var na = Math.max(1, att * SR), w = (2 * Math.PI * f) / SR;
      for (var i = 0; i < n; i++) {
        var e = (i < na ? i / na : 1) * Math.exp(-(i / SR) / d);
        if (glide) w = (2 * Math.PI * f * (1 + glide * Math.exp(-(i / SR) / 0.03))) / SR;
        ph += w; out[s + i] += Math.sin(ph) * e * a;
      }
    }
  }
  function tone(out, t, dur, f0, f1, amp, att, rel, type) {
    var s = Math.floor(t * SR), n = Math.floor(dur * SR), ph = 0, na = Math.max(1, att * SR), nr = Math.max(1, rel * SR);
    for (var i = 0; i < n && s + i < out.length; i++) {
      var u = i / n, f = f0 * Math.pow(f1 / f0, u); ph += (2 * Math.PI * f) / SR;
      var e = Math.min(1, i / na, (n - i) / nr), v = Math.sin(ph);
      if (type === "tri") v = (2 / Math.PI) * Math.asin(v);
      out[s + i] += v * e * amp;
    }
  }
  function sprinkle(out, t0, t1, count, amp, f, q) { for (var i = 0; i < count; i++) burst(out, rr(t0, t1), rr(0.002, 0.006), amp * rr(0.3, 1), "bp", f * rr(0.7, 1.4), q); }
  function norm(x, peak) {
    var m = 0; for (var i = 0; i < x.length; i++) { var a = Math.abs(x[i]); if (a > m) m = a; }
    if (m > 0) { var k = peak / m; for (var j = 0; j < x.length; j++) x[j] *= k; }
    var f = Math.min(x.length, Math.floor(0.004 * SR)); for (var e = 0; e < f; e++) x[x.length - 1 - e] *= e / f;
    return x;
  }
  function envApply(x, fn) { var n = x.length; for (var i = 0; i < n; i++) x[i] *= fn(i / n, i / SR); return x; }
  function rev(x) { var y = new Float32Array(x.length); for (var i = 0; i < x.length; i++) y[i] = x[x.length - 1 - i]; return y; }
  function mixInto(out, x, t, g) { var s = Math.floor(t * SR); for (var i = 0; i < x.length && s + i < out.length; i++) out[s + i] += x[i] * g; }

  /* ------------------------------------------------------- sound recipes */
  // C major pentatonic, two octaves from C5; transposed at play time to the music's key
  var PENT = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];
  function hz(semi, base) { return (base || 523.25) * Math.pow(2, semi / 12); }

  var SURF = {
    stone: function (out, t, k) {
      burst(out, t, 0.004, 0.55 * k, "bp", rr(2600, 3800), 0.9);
      modes(out, t, [rr(95, 130), rr(210, 260)], [0.028, 0.014], [0.5 * k, 0.18 * k]);
      burst(out, t, 0.03, 0.3 * k, "bp", rr(700, 1100), 1.1);
      sprinkle(out, t, t + 0.06, Math.floor(rr(3, 8)), 0.12 * k, 3500, 1.5);
    },
    wood: function (out, t, k) {
      var f0 = rr(150, 215);
      modes(out, t, [f0, f0 * 2.27, f0 * 3.93, f0 * 5.6], [0.085, 0.045, 0.028, 0.016], [0.55 * k, 0.28 * k, 0.14 * k, 0.07 * k]);
      modes(out, t, [rr(70, 92)], [0.055], [0.35 * k]);
      burst(out, t, 0.006, 0.4 * k, "bp", rr(1500, 2200), 1.6);
    },
    metal: function (out, t, k) {
      modes(out, t, [rr(105, 130)], [0.04], [0.45 * k]);
      var b = rr(480, 620);
      modes(out, t, [b, b * 1.59, b * 2.14, b * 2.83, b * 3.61], [0.16, 0.11, 0.08, 0.06, 0.04], [0.09 * k, 0.07 * k, 0.05 * k, 0.035 * k, 0.02 * k]);
      burst(out, t, 0.004, 0.42 * k, "bp", rr(3800, 5200), 1.2);
      burst(out, t, 0.025, 0.2 * k, "bp", 1200, 1);
    },
  };
  function stepRecipe(surf, heavy) {
    return function () {
      var o = arr(heavy ? 0.5 : 0.32), toe = rr(0.042, 0.07);
      SURF[surf](o, 0.002, 1);
      if (heavy) { SURF[surf](o, 0.018, 0.85); modes(o, 0.002, [rr(60, 75)], [0.09], [0.6]); burst(o, 0.01, 0.12, 0.25, "lp", 500, 0.7); }
      else SURF[surf](o, toe, rr(0.45, 0.62));
      burst(o, toe * 0.6, 0.05, 0.06, "bp", 2600, 0.8, 0.01); // shoe friction
      return norm(o, heavy ? 0.95 : 0.8);
    };
  }
  function scuffRecipe(surf) {
    return function () {
      var d = rr(0.11, 0.18), o = arr(d + 0.05), n = Math.floor(d * SR), b = noise(n);
      filt(b, "bp", function (u) { return 1100 + 1800 * u; }, 0.8);
      for (var i = 0; i < n; i++) { var u = i / n; o[i] += b[i] * Math.sin(Math.PI * Math.pow(u, 0.6)) * 0.6; }
      if (surf === "stone") sprinkle(o, 0, d, 14, 0.18, 3800, 1.4);
      if (surf === "wood") { var p = 0, f = rr(800, 1150); for (var t = 0.02; t < d * 0.8; t += 1 / (f * rr(0.08, 0.12))) burst(o, t, 0.004, 0.25, "bp", f, 7); }
      if (surf === "metal") { filt(b, "bp", 3200, 3); mixInto(o, b, 0, 0.3); modes(o, 0.01, [rr(1400, 1700), 2300], [0.08, 0.05], [0.05, 0.03]); }
      return norm(o, 0.7);
    };
  }
  function slideRecipe(surf) {
    return function () {
      var d = 0.78, o = arr(d + 0.05), n = Math.floor(d * SR), b = noise(n);
      filt(b, "bp", surf === "metal" ? 3200 : surf === "wood" ? 950 : 1700, surf === "metal" ? 2 : 0.7);
      filt(b, "lp", 6000, 0.7);
      for (var i = 0; i < n; i++) { var u = i / n; o[i] += b[i] * Math.min(1, u * 14) * Math.pow(1 - u, 1.3) * (0.85 + 0.15 * Math.sin(u * 60)); }
      if (surf === "stone") sprinkle(o, 0.02, d * 0.85, 40, 0.16, 3600, 1.3);
      if (surf === "wood") for (var t = 0.05; t < d * 0.7; t += rr(0.05, 0.09)) modes(o, t, [rr(160, 220)], [0.03], [0.08]);
      if (surf === "metal") modes(o, 0.02, [rr(1100, 1300), 1900, 2700], [0.3, 0.2, 0.12], [0.04, 0.03, 0.02]);
      return norm(o, 0.65);
    };
  }
  function creak() {
    var d = rr(0.25, 0.55), o = arr(d + 0.1), f0 = rr(28, 40), f1 = f0 * rr(1.2, 1.9), t = 0.01, res = [rr(380, 480), rr(820, 950), rr(1300, 1500)];
    while (t < d) {
      var u = t / d, a = Math.sin(Math.PI * u);
      var s = Math.floor(t * SR); if (s < o.length) o[s] += a * rr(0.6, 1);
      t += 1 / (f0 + (f1 - f0) * u) * rr(0.85, 1.15);
    }
    var y = new Float32Array(o.length);
    for (var r = 0; r < res.length; r++) { var c = new Float32Array(o); filt(c, "bp", res[r], 9); mixInto(y, c, 0, [1, 0.6, 0.3][r]); }
    return norm(y, 0.6);
  }
  function cloth(len) {
    return function () {
      var o = arr(len + 0.05), g = Math.floor(rr(3, 6) * (len / 0.18));
      for (var i = 0; i < g; i++) grain(o, rr(0, len * 0.8), rr(0.02, 0.07), rr(0.3, 1), "bp", rr(1600, 3800), 0.6);
      filt(o, "hp", 700, 0.7);
      return norm(o, 0.6);
    };
  }
  function hair() { var o = arr(0.2); grain(o, 0, 0.18, 1, "hp", 5200, 0.7); grain(o, 0.04, 0.12, 0.6, "bp", 7000, 0.8); return norm(o, 0.45); }
  function whoosh(d, f0, f1, f2, q) {
    return function () {
      var dd = d * rr(0.85, 1.15), o = arr(dd + 0.05), n = Math.floor(dd * SR), b = noise(n);
      filt(b, "bp", function (u) { return u < 0.5 ? f0 + (f1 - f0) * (u * 2) : f1 + (f2 - f1) * ((u - 0.5) * 2); }, q);
      for (var i = 0; i < n; i++) { var u = i / n; o[i] = b[i] * Math.pow(Math.sin(Math.PI * u), 1.6); }
      return norm(o, 0.7);
    };
  }
  function jingle() {
    var o = arr(0.35), n = Math.floor(rr(1, 3));
    for (var i = 0; i < n; i++) { var b = rr(2600, 3300); modes(o, i * rr(0.03, 0.06), [b, b * 1.48, b * 2.1, b * 2.7], [0.07, 0.05, 0.035, 0.02], [0.3, 0.2, 0.12, 0.06]); }
    return norm(o, 0.5);
  }
  function thump() { var o = arr(0.3); modes(o, 0, [rr(68, 88), rr(140, 170)], [0.08, 0.03], [0.8, 0.25]); burst(o, 0, 0.05, 0.3, "lp", 500, 0.7); return norm(o, 0.8); }
  function slap() { var o = arr(0.25); burst(o, 0, 0.012, 0.7, "bp", rr(1200, 1800), 0.8); modes(o, 0, [rr(260, 330), rr(600, 700)], [0.05, 0.02], [0.4, 0.15]); return norm(o, 0.75); }
  function lap() {
    var o = arr(0.6), n = Math.floor(0.45 * SR), b = noise(n); filt(b, "lp", rr(380, 600), 0.8);
    for (var i = 0; i < n; i++) { var u = i / n; o[i] += b[i] * Math.pow(Math.sin(Math.PI * u), 2) * 0.8; }
    for (var k = 0; k < Math.floor(rr(2, 6)); k++) tone(o, rr(0.08, 0.35), 0.014, rr(300, 700), rr(800, 1400), 0.12, 0.002, 0.008);
    return norm(o, 0.6);
  }
  function drip() { var o = arr(0.25); tone(o, 0, 0.03, rr(900, 1300), rr(2200, 3000), 0.6, 0.001, 0.02); burst(o, 0.006, 0.05, 0.15, "bp", 2500, 1.2); return norm(o, 0.55); }
  function chime(semi, rare) {
    return function () {
      var f = hz(semi), o = arr(rare ? 2 : 1.4);
      modes(o, 0, [f, f * 2.0, f * 2.76, f * 5.4, f * 8.93], [1.1, 0.6, 0.45, 0.22, 0.1], [0.6, 0.06, 0.18, 0.08, 0.03], 0.002);
      if (rare) modes(o, 0.004, [f * 1.003, f * 3.01], [1.4, 0.5], [0.3, 0.05], 0.003);
      return norm(o, 0.6);
    };
  }
  function contact() { var o = arr(0.06); burst(o, 0, 0.003, 0.6, "hp", 3000, 0.7); tone(o, 0, 0.012, 2200, 2000, 0.3, 0.0005, 0.008); return norm(o, 0.5); }
  function shimmer(len) {
    return function () {
      var L = arr(len), Rr = arr(len), n = Math.floor(len * 70);
      for (var i = 0; i < n; i++) {
        var t = Math.pow(R(), 1.8) * len * 0.9, f = rr(4200, 9000), side = R() < 0.5 ? L : Rr;
        modes(side, t, [f], [rr(0.006, 0.018)], [rr(0.1, 0.35) * (1 - t / len)]);
      }
      norm(L, 0.4); norm(Rr, 0.4); return [L, Rr];
    };
  }
  function absorb() {
    var d = 0.32, o = arr(d + 0.02), n = Math.floor(d * SR), b = noise(n);
    filt(b, "bp", function (u) { return 4200 - 3500 * u; }, 1.6);
    for (var i = 0; i < n; i++) { var u = i / n; o[i] += b[i] * Math.pow(u, 1.8) * (u > 0.94 ? (1 - u) / 0.06 : 1); }
    tone(o, 0.05, d - 0.06, 950, 320, 0.15, 0.08, 0.02);
    return norm(o, 0.5);
  }
  function complete() { var o = arr(0.8); tone(o, 0, 0.75, hz(0, 523.25), hz(0, 523.25), 0.4, 0.02, 0.6); tone(o, 0.02, 0.7, hz(7), hz(7), 0.25, 0.03, 0.55); return norm(o, 0.45); }
  function pad(semis, d) {
    return function () { var o = arr(d); for (var s = 0; s < semis.length; s++) { tone(o, 0, d, hz(semis[s], 261.63), hz(semis[s], 261.63) * 1.002, 0.25, d * 0.3, d * 0.6, "tri"); } filt(o, "lp", 1800, 0.7); return norm(o, 0.5); };
  }
  function swing(heavy) {
    return function () {
      var d = heavy ? rr(0.3, 0.38) : rr(0.15, 0.2), o = arr(d + 0.05), n = Math.floor(d * SR), b = noise(n);
      var f0 = heavy ? 260 : 700, f1 = heavy ? 950 : 2600;
      filt(b, "bp", function (u) { return u < 0.55 ? f0 + (f1 - f0) * (u / 0.55) : f1 - (f1 - f0 * 1.2) * ((u - 0.55) / 0.45); }, heavy ? 1.1 : 1.6);
      for (var i = 0; i < n; i++) { var u = i / n; o[i] = b[i] * Math.pow(Math.sin(Math.PI * Math.pow(u, 0.8)), 2); }
      if (heavy) modes(o, d * 0.4, [rr(55, 70)], [0.12], [0.25]);
      return norm(o, 0.75);
    };
  }
  function hitBody() { var o = arr(0.35); modes(o, 0, [rr(80, 110), rr(170, 210)], [0.07, 0.03], [0.7, 0.25]); burst(o, 0, 0.06, 0.5, "lp", 1200, 0.7); sprinkle(o, 0.01, 0.2, 18, 0.15, 2600, 1.2); return norm(o, 0.85); }
  function armor() { var o = arr(1.2), b = rr(360, 500); modes(o, 0, [b, b * 1.47, b * 2.09, b * 2.56, b * 3.3, b * 4.1], [0.5, 0.4, 0.3, 0.22, 0.15, 0.1], [0.4, 0.3, 0.2, 0.14, 0.09, 0.05]); burst(o, 0, 0.006, 0.6, "bp", 4000, 1); burst(o, 0, 0.05, 0.3, "lp", 300, 0.7); return norm(o, 0.8); }
  function counter() { var o = arr(1.2), w = rev(whoosh(0.22, 600, 3000, 1500, 1.4)()); mixInto(o, w, 0, 0.6); var f = hz(12); modes(o, w.length / SR - 0.01, [f, f * 2.76, f * 5.4], [0.7, 0.3, 0.12], [0.5, 0.15, 0.06], 0.001); return norm(o, 0.7); }
  function shatter() {
    var o = arr(1.1);
    for (var i = 0; i < 26; i++) { var f = rr(2200, 6500); modes(o, Math.pow(R(), 1.5) * 0.5, [f, f * 1.7], [rr(0.03, 0.12), 0.03], [rr(0.1, 0.3), 0.06]); }
    var n = Math.floor(0.9 * SR), b = noise(n); filt(b, "bp", function (u) { return 5000 - 4000 * u; }, 0.8);
    for (var j = 0; j < n; j++) { var u = j / n; o[j] += b[j] * 0.25 * Math.sin(Math.PI * u) * (1 - u); }
    return norm(o, 0.7);
  }
  function boom() { var o = arr(1.4); tone(o, 0, 1.2, 62, 38, 0.8, 0.004, 1.1); burst(o, 0, 0.4, 0.4, "lp", 220, 0.7); return norm(o, 0.85); }
  function chop() { var o = arr(0.6); modes(o, 0, [rr(150, 180), 420], [0.1, 0.05], [0.7, 0.3]); burst(o, 0, 0.01, 0.6, "bp", 2500, 1); modes(o, 0.003, [rr(1150, 1300), 2900, 4300], [0.25, 0.15, 0.08], [0.15, 0.1, 0.05]); return norm(o, 0.85); }
  function whistle() { var o = arr(0.32); tone(o, 0, 0.28, rr(3000, 3500), rr(2200, 2600), 0.35, 0.02, 0.1); grain(o, 0, 0.28, 0.25, "bp", 3000, 2); return norm(o, 0.55); }
  function twang() { // Karplus-Strong bowstring
    var f = rr(105, 140), N = Math.floor(SR / f), d = 0.6, o = arr(d), buf = noise(N);
    for (var i = 0; i < o.length; i++) { var j = i % N, nx = (j + 1) % N; var v = buf[j]; buf[j] = 0.497 * (buf[j] + buf[nx]); o[i] = v * Math.exp(-i / SR / 0.18); }
    filt(o, "lp", 2500, 0.7); return norm(o, 0.7);
  }
  function thunk() { var o = arr(0.25); modes(o, 0, [rr(500, 650), rr(1300, 1500)], [0.05, 0.02], [0.5, 0.2]); burst(o, 0, 0.004, 0.6, "bp", 5000, 1.2); return norm(o, 0.7); }
  function paper() { var o = arr(0.45); for (var i = 0; i < 22; i++) grain(o, rr(0, 0.38), rr(0.008, 0.03), rr(0.3, 1), "bp", rr(2400, 4800), 1.1); return norm(o, 0.55); }
  function fuse() { var o = arr(0.7); var n = noise(Math.floor(0.65 * SR)); filt(n, "hp", 3500, 0.7); mixInto(o, n, 0, 0.12); sprinkle(o, 0, 0.65, 50, 0.4, 4000, 1.4); return norm(o, 0.5); }
  function rush() {
    var d = 0.85, o = arr(d + 0.05), n = Math.floor(d * SR), b = noise(n);
    filt(b, "bp", function (u) { return 450 + 1300 * Math.sin(Math.PI * Math.min(1, u * 1.4)); }, 0.8);
    for (var i = 0; i < n; i++) { var u = i / n; o[i] = b[i] * Math.min(1, u * 8) * Math.pow(1 - u, 0.7) * (0.8 + 0.2 * Math.sin(i / SR * 2 * Math.PI * 13)); }
    return norm(o, 0.7);
  }
  // Gloam
  function eStep() { var o = arr(0.3); burst(o, 0, 0.05, 0.6, "lp", rr(300, 450), 0.8, 0.004); grain(o, 0.005, 0.09, 0.3, "bp", rr(1800, 2600), 0.8); sprinkle(o, 0.01, 0.12, 6, 0.2, 2600, 1.2); return norm(o, 0.6); }
  function gStep() { var o = arr(0.45); burst(o, 0, 0.09, 0.7, "lp", rr(180, 280), 0.8, 0.012); burst(o, 0.02, 0.14, 0.25, "bp", rr(500, 700), 0.7, 0.03); if (R() < 0.5) grain(o, 0.08, 0.3, 0.2, "lp", 900, 0.7); return norm(o, 0.75); }
  function breath(inhale, f1, f2) {
    return function () {
      var d = rr(1, 1.5), o = arr(d), n = Math.floor(d * SR), b = noise(n), c = new Float32Array(b);
      filt(b, "bp", f1 * rr(0.9, 1.1), 3); filt(c, "bp", f2 * rr(0.9, 1.1), 4);
      for (var i = 0; i < n; i++) { var u = i / n, e = inhale ? Math.pow(Math.sin(Math.PI * u), 1.5) * (u < 0.55 ? u / 0.55 : 1) : Math.pow(Math.sin(Math.PI * Math.pow(u, 0.5)), 2); o[i] = (b[i] + c[i] * 0.6) * e; }
      filt(o, "lp", 3000, 0.7); return norm(o, 0.5);
    };
  }
  function whisper() {
    var d = rr(0.7, 1.1), o = arr(d), t = 0.02;
    while (t < d - 0.1) { var l = rr(0.04, 0.16); grain(o, t, l, rr(0.4, 1), pick(["hp", "bp"]), rr(2200, 6500), rr(0.8, 2.5)); t += l * rr(0.6, 1.3); }
    return norm(o, 0.45);
  }
  function gRev() {
    var o = arr(1.6), f = rr(180, 260);
    modes(o, 0, [f, f * 2.4, f * 3.7, f * 5.1], [0.5, 0.35, 0.2, 0.12], [0.5, 0.25, 0.12, 0.06]);
    burst(o, 0, 1, 0.25, "bp", 1200, 0.6, 0.002); filt(o, "lp", 2500, 0.7);
    return norm(rev(o), 0.55);
  }
  function gRes() {
    var d = 2.4, L = arr(d), Rr = arr(d), fs = [311.1, 440, 466.2];
    for (var s = 0; s < fs.length; s++) { tone(L, 0, d, fs[s], fs[s] * 0.997, 0.2, 0.9, 1.8); tone(Rr, 0.05, d - 0.05, fs[s] * 1.004, fs[s], 0.2, 0.9, 1.8); }
    var tr = function (u, t) { return 0.8 + 0.2 * Math.sin(t * 2 * Math.PI * 4.6); };
    envApply(L, tr); envApply(Rr, tr); norm(L, 0.4); norm(Rr, 0.4); return [L, Rr];
  }
  // Bosses
  function bStep(heavy) {
    return function () {
      var o = arr(heavy ? 0.8 : 0.3);
      if (heavy) { tone(o, 0, 0.5, rr(52, 60), 38, 0.9, 0.003, 0.4); burst(o, 0, 0.15, 0.4, "lp", 400, 0.7); sprinkle(o, 0.02, 0.35, 20, 0.12, 2500, 1.2); modes(o, 0.01, [rr(380, 450), 700, 1050], [0.15, 0.1, 0.06], [0.08, 0.05, 0.03]); }
      else { burst(o, 0, 0.004, 0.5, "bp", 3000, 1); modes(o, 0, [rr(150, 190)], [0.03], [0.5]); grain(o, 0.01, 0.12, 0.25, "hp", 4000, 0.7); }
      return norm(o, heavy ? 0.9 : 0.6);
    };
  }
  function hum() { var o = arr(1.4), f = 261.63, n = o.length, ph = 0; for (var i = 0; i < n; i++) { var t = i / SR, v = f * (1 + 0.006 * Math.sin(t * 2 * Math.PI * 5.2)); ph += (2 * Math.PI * v) / SR; var e = Math.min(1, t / 0.25, (n - i) / SR / 0.5); o[i] = (Math.sin(ph) + 0.3 * Math.sin(2 * ph) + 0.12 * Math.sin(3 * ph)) * e * 0.4; } grain(o, 0, 1.3, 0.08, "bp", 1800, 1); filt(o, "lp", 2400, 0.7); return norm(o, 0.45); }
  function rattle() { var o = arr(0.5); for (var i = 0; i < Math.floor(rr(6, 12)); i++) { var b = rr(1500, 2800); modes(o, rr(0, 0.35), [b, b * 1.6], [0.03, 0.02], [rr(0.2, 0.5), 0.15]); } return norm(o, 0.5); }
  function rise(light) {
    return function () {
      var d = 0.65, o = arr(d + 0.05), n = Math.floor(d * SR), b = noise(n);
      if (light) { for (var k = 0; k < 7; k++) modes(o, k * 0.08, [hz(PENT[k + 2])], [0.25], [0.12 + k * 0.03]); }
      else { filt(b, "bp", function (u) { return 150 + 800 * u * u; }, 1.2); for (var i = 0; i < n; i++) { var u = i / n; o[i] += b[i] * u * u * 0.8; } tone(o, 0, d, 48, 85, 0.4, 0.3, 0.02); }
      return norm(o, 0.7);
    };
  }
  function bSlam(light) {
    return function () {
      var o = arr(1.8);
      if (light) { var semis = [0, 7, 12, 16, 19]; for (var s = 0; s < semis.length; s++) modes(o, s * 0.012, [hz(semis[s], 261.63), hz(semis[s], 261.63) * 2.76], [1, 0.3], [0.25, 0.05], 0.004); burst(o, 0, 0.2, 0.25, "lp", 600, 0.7); }
      else { tone(o, 0, 1.5, 58, 30, 1, 0.003, 1.3); burst(o, 0, 0.02, 0.7, "bp", 1500, 0.8); burst(o, 0, 0.5, 0.5, "lp", 300, 0.7); sprinkle(o, 0.05, 0.9, 50, 0.15, 2200, 1.1); }
      return norm(o, 0.9);
    };
  }
  function crack() { var o = arr(0.9); for (var i = 0; i < 9; i++) { var f = rr(1800, 4200); modes(o, rr(0, 0.05), [f, f * 1.5], [0.15, 0.06], [0.3, 0.1]); } burst(o, 0, 0.01, 0.7, "hp", 2500, 0.7); return norm(o, 0.7); }
  function release(semis, d) {
    return function () { var o = arr(d); for (var k = 0; k < semis.length; k++) { var f = hz(semis[k], 523.25); modes(o, k * (d / (semis.length + 2)), [f, f * 2.76, f * 5.4], [1.4, 0.5, 0.2], [0.35, 0.1, 0.04], 0.002); } var p = pad([0, 7, 12], d)(); mixInto(o, p, 0, 0.5); return norm(o, 0.6); };
  }
  // Ambience one-shots
  function cricket() { var o = arr(1.6), f = rr(4300, 4900), t = 0.02; while (t < 1.4) { for (var p = 0; p < 3; p++) tone(o, t + p * 0.022, 0.014, f, f, 0.35, 0.002, 0.004); t += rr(0.28, 0.4); } return norm(o, 0.35); }
  function furin() { var o = arr(2.2); for (var i = 0; i < Math.floor(rr(1, 4)); i++) { var f = rr(2100, 3400); modes(o, rr(0, 0.5), [f, f * 2.32, f * 4.25], [0.9, 0.4, 0.15], [0.4, 0.12, 0.04], 0.001); } return norm(o, 0.4); }
  function bellFar() { var o = arr(3.6), f = rr(92, 110); modes(o, 0, [f, f * 2.01, f * 2.76, f * 4.1, f * 5.4], [2.5, 1.6, 1, 0.6, 0.35], [0.5, 0.25, 0.3, 0.1, 0.06], 0.004); filt(o, "lp", 1800, 0.7); return norm(o, 0.5); }
  function bamboo() { var o = arr(0.6); for (var i = 0; i < Math.floor(rr(1, 4)); i++) modes(o, i * rr(0.08, 0.16), [rr(400, 480), rr(1050, 1200), 1900], [0.07, 0.04, 0.02], [0.5, 0.25, 0.08]); return norm(o, 0.5); }
  function bird() { var o = arr(1.1), t = 0.01, n = Math.floor(rr(2, 6)), f = rr(2600, 4200); for (var i = 0; i < n; i++) { var l = rr(0.04, 0.1); tone(o, t, l, f * rr(0.9, 1.1), f * rr(1.2, 1.6), 0.4, 0.004, 0.02); t += l + rr(0.03, 0.12); } return norm(o, 0.4); }
  function tick() { var o = arr(0.3); burst(o, 0, 0.003, 0.7, "bp", rr(2500, 3500), 1.4); modes(o, 0, [rr(1900, 2300), 3300], [0.05, 0.02], [0.15, 0.06]); return norm(o, 0.5); }
  function gear() { var o = arr(0.6); for (var t = 0; t < 0.45; t += rr(0.035, 0.05)) { burst(o, t, 0.003, 0.5, "bp", rr(2000, 3000), 1.6); modes(o, t, [rr(700, 800)], [0.02], [0.08]); } return norm(o, 0.5); }
  function leaves() { var o = arr(1); for (var i = 0; i < 40; i++) grain(o, Math.pow(R(), 0.8) * 0.85, rr(0.01, 0.05), rr(0.2, 1), "bp", rr(3000, 6500), 0.9); return norm(o, 0.4); }
  function piano() { // additive piano note at C4, transposed on playback
    var d = 2.6, o = arr(d), f = 261.63, B = 0.0004;
    for (var k = 1; k <= 9; k++) { var fk = f * k * Math.sqrt(1 + B * k * k); modes(o, 0, [fk, fk * 1.0015], [1.6 / Math.pow(k, 0.7), 1.4 / Math.pow(k, 0.7)], [0.5 / Math.pow(k, 1.2), 0.25 / Math.pow(k, 1.2)], 0.003); }
    burst(o, 0, 0.02, 0.05, "bp", 2000, 0.8); filt(o, "lp", 3500, 0.7); return norm(o, 0.6);
  }

  var RECIPES = [
    // highest priority first: footsteps and movement
    ["step_stone", 8, stepRecipe("stone")], ["step_wood", 8, stepRecipe("wood")], ["step_metal", 8, stepRecipe("metal")],
    ["land_stone", 3, stepRecipe("stone", true)], ["land_wood", 3, stepRecipe("wood", true)], ["land_metal", 3, stepRecipe("metal", true)],
    ["cloth", 8, cloth(0.18)], ["clothLong", 3, cloth(0.42)], ["hair", 3, hair], ["jingle", 4, jingle],
    ["scuff_stone", 4, scuffRecipe("stone")], ["scuff_wood", 4, scuffRecipe("wood")], ["scuff_metal", 4, scuffRecipe("metal")],
    ["creak", 5, creak], ["whoosh", 6, whoosh(0.26, 380, 1300, 500, 1.2)], ["whooshLow", 3, whoosh(0.36, 200, 700, 260, 1)],
    ["thump", 3, thump], ["slap", 3, slap], ["grit", 4, function () { var o = arr(0.12); sprinkle(o, 0, 0.09, 10, 0.5, 3800, 1.4); return norm(o, 0.5); }],
    ["slide_stone", 2, slideRecipe("stone")], ["slide_wood", 2, slideRecipe("wood")], ["slide_metal", 2, slideRecipe("metal")],
    // energy
    ["p_contact", 3, contact], ["shimmer", 3, shimmer(0.45)], ["shimmerLong", 1, shimmer(1.1)], ["absorb", 2, absorb], ["complete", 1, complete],
  ];
  for (var pi = 0; pi < PENT.length; pi++) RECIPES.push(["chime" + pi, 1, chime(PENT[pi])], ["rchime" + pi, 1, chime(PENT[pi], true)]);
  RECIPES.push(
    ["warm", 1, pad([-12, -5, 0], 1.8)],
    // combat
    ["swing", 6, swing(false)], ["swingHeavy", 3, swing(true)], ["hitBody", 4, hitBody], ["armor", 2, armor], ["counter", 2, counter],
    ["shatter", 2, shatter], ["boom", 2, boom], ["chop", 2, chop], ["whistle", 2, whistle], ["twang", 2, twang], ["thunk", 2, thunk],
    ["paper", 3, paper], ["fuse", 1, fuse], ["rush", 2, rush],
    // Gloam
    ["g_step", 5, gStep], ["e_step", 4, eStep], ["g_breath", 3, breath(true, 520, 1500)], ["g_exhale", 2, breath(false, 420, 1200)], ["g_whisper", 3, whisper],
    ["g_rev", 2, gRev], ["g_res", 1, gRes],
    // bosses
    ["b_stepHeavy", 3, bStep(true)], ["b_stepLight", 3, bStep(false)], ["b_breath", 2, breath(true, 300, 800)], ["b_hum", 2, hum],
    ["b_rattle", 3, rattle], ["b_rise", 2, rise(false)], ["b_riseLight", 2, rise(true)], ["b_slam", 1, bSlam(false)], ["b_chord", 1, bSlam(true)],
    ["b_crack", 2, crack], ["b_defeat", 1, release([12, 9, 7, 4, 2, 0], 4)], ["b_phase", 1, release([0, 7, 12, 19], 3)],
    // ambience
    ["a_cricket", 2, cricket], ["a_furin", 2, furin], ["a_bell", 1, bellFar], ["a_lap", 4, lap], ["a_drip", 4, drip], ["a_bamboo", 3, bamboo],
    ["a_bird", 3, bird], ["a_tick", 2, tick], ["a_gear", 2, gear], ["a_chain", 2, rattle], ["a_leaves", 3, leaves],
    ["piano", 1, piano]
  );

  /* ---------------------------------------------------------- the layer */
  window.LLASMR = function install(Game, G, Save, persist) {
    try { build(Game, G, Save, persist); } catch (e) { console.warn("ASMR audio layer disabled:", e); }
  };

  function build(Game, G, Save, persist) {
    var P = Game.prototype;
    var A = (window.__asmr = {
      bank: {}, last: {}, voices: 0, hrtfVoices: 0, ready: false, stack: [], log: null,
      stats: { steps: 0, dropped: 0, played: 0 }, surface: "stone", stageId: null,
    });
    var S = function () { return (Save.data && Save.data.settings) || {}; };
    A.level = function () { var v = S().asmr; return v == null ? 2 : v; };
    A.on = function () { return !!G.ctx && A.ready && A.level() > 0; };
    A.D = function () { return DETAIL[A.level()] || 0; };
    var MAXV = MOBILE ? 22 : 34;

    /* ---- graph ---- */
    function setup() {
      var c = G.ctx; if (!c || A.bus) return;
      var lim = c.createDynamicsCompressor();
      lim.threshold.value = -5; lim.knee.value = 4; lim.ratio.value = 14; lim.attack.value = 0.002; lim.release.value = 0.2;
      try { G.master.disconnect(); } catch (e) {}
      G.master.connect(lim); lim.connect(c.destination); A.lim = lim;
      var mk = function (to) { var g = c.createGain(); g.connect(to); return g; };
      A.musicMix = c.createGain();
      try { G.duckGain.disconnect(); G.duckGain.connect(A.musicMix); A.musicMix.connect(G.master); } catch (e) { A.musicMix = null; }
      A.ambDuck = mk(G.master);
      A.bus = { amb: mk(A.ambDuck), foley: mk(G.master), combat: mk(G.master), enemy: mk(G.monGain), ui: G.sfxGain, music: mk(A.musicMix || G.master) };
      // shared reverb (generated impulse at the context rate)
      try {
        var sr = c.sampleRate, len = Math.floor(sr * 1.9), ir = c.createBuffer(2, len, sr);
        for (var ch = 0; ch < 2; ch++) {
          var d = ir.getChannelData(ch), lp = 0;
          for (var i = 0; i < len; i++) { var t = i / sr; lp += (R() * 2 - 1 - lp) * (0.5 * Math.exp(-t / 0.6) + 0.05); d[i] = lp * Math.exp(-t / 0.42) * (i < sr * 0.012 ? i / (sr * 0.012) : 1); }
        }
        A.verb = c.createConvolver(); A.verb.buffer = ir;
        A.verbIn = c.createGain(); A.verbOut = c.createGain(); A.verbOut.gain.value = 0.5;
        A.verbIn.connect(A.verb); A.verb.connect(A.verbOut); A.verbOut.connect(G.master);
      } catch (e) { A.verb = null; }
      applyMix();
      generate();
    }
    function applyMix() {
      if (!A.bus) return;
      var s = S(), c = G.ctx, t = c.currentTime;
      var set = function (g, v) { g.gain.cancelScheduledValues(t); g.gain.setTargetAtTime(v, t, 0.05); };
      set(A.bus.amb, (s.amb == null ? 0.8 : s.amb) * 0.9);
      set(A.bus.foley, (s.foley == null ? 0.9 : s.foley) * 0.85);
      set(A.bus.combat, (s.combat == null ? 0.9 : s.combat) * 0.85);
      set(A.bus.enemy, 1);
      set(A.bus.music, (s.music == null ? 0.8 : s.music) * 0.55);
    }

    /* ---- bank generation, spread over idle time so loading never stutters ---- */
    function generate() {
      var jobs = []; RECIPES.forEach(function (r) { for (var v = 0; v < r[1]; v++) jobs.push([r[0], r[2]]); });
      var c = G.ctx, i = 0;
      function chunk() {
        var t0 = performance.now();
        while (i < jobs.length && performance.now() - t0 < 6) {
          var j = jobs[i++];
          try {
            var x = j[1](), two = Array.isArray(x), b = c.createBuffer(two ? 2 : 1, (two ? x[0] : x).length, SR);
            if (two) { b.getChannelData(0).set(x[0]); b.getChannelData(1).set(x[1]); } else b.getChannelData(0).set(x);
            (A.bank[j[0]] || (A.bank[j[0]] = [])).push(b);
          } catch (e) { /* a failed recipe only loses that sound */ }
          if (i === 30) A.ready = true; // footsteps & movement are first in the list
        }
        if (i < jobs.length) setTimeout(chunk, 4); else { A.ready = true; A.genMs = Math.round(performance.now() - A.genT0); }
      }
      A.genT0 = performance.now(); setTimeout(chunk, 30);
    }

    /* ---- voices ---- */
    // o: bus, gain, rate, rj (rate jitter), gj (gain jitter), pan, pos {dx,dz}, hrtf, send, lp, when, prio
    function play(name, o) {
      o = o || {};
      var c = G.ctx, list = A.bank[name]; if (!c || !list || !list.length || !A.bus) return null;
      if (A.voices >= MAXV && !o.prio) { A.stats.dropped++; return null; }
      var idx = Math.floor(R() * list.length);
      if (list.length > 1 && idx === A.last[name]) idx = (idx + 1) % list.length;
      A.last[name] = idx;
      var src = c.createBufferSource(); src.buffer = list[idx];
      var rate = (o.rate || 1) * (1 + (R() * 2 - 1) * (o.rj == null ? 0.04 : o.rj));
      src.playbackRate.value = clamp(rate, 0.25, 4);
      var g = c.createGain(), gain = (o.gain == null ? 1 : o.gain) * (1 + (R() * 2 - 1) * (o.gj == null ? 0.12 : o.gj));
      var node = g, dist = 0, pan = o.pan || 0;
      if (o.pos) {
        var dx = o.pos.dx || 0, dz = o.pos.dz || 0; dist = Math.sqrt(dx * dx + dz * dz);
        pan = clamp(dx / Math.max(3, Math.abs(dz) * 0.5 + 3), -1, 1) * 0.9;
        var ref = o.ref || 4; gain *= ref / (ref + Math.max(0, dist - ref) * (o.roll || 1));
      }
      g.gain.value = Math.max(0, gain);
      src.connect(g);
      if (o.lp || dist > 10) {
        var f = c.createBiquadFilter(); f.type = "lowpass";
        f.frequency.value = o.lp || clamp(16000 / (1 + (dist - 10) / 9), 900, 16000); g.connect(f); node = f;
      }
      var out = node, hr = false;
      if (o.hrtf && o.pos && A.level() >= 3 && A.hrtfVoices < (MOBILE ? 2 : 6) && c.createPanner) {
        try {
          var p = c.createPanner(); p.panningModel = "HRTF"; p.distanceModel = "inverse"; p.refDistance = 1e6; p.rolloffFactor = 0;
          var x = o.pos.dx || 0, z = o.pos.dz || 0, y = o.pos.dy || 0.4;
          if (p.positionX) { p.positionX.value = x; p.positionY.value = y; p.positionZ.value = z; } else p.setPosition(x, y, z);
          node.connect(p); out = p; hr = true; A.hrtfVoices++;
        } catch (e) { out = node; }
      }
      if (!hr && pan && c.createStereoPanner) { var sp = c.createStereoPanner(); sp.pan.value = clamp(pan, -1, 1); node.connect(sp); out = sp; }
      out.connect(A.bus[o.bus || "foley"] || A.bus.foley);
      var send = o.send == null ? 0.12 : o.send;
      if (A.verb && send > 0) { var sg = c.createGain(); sg.gain.value = send * (A.verbK || 1); out.connect(sg); sg.connect(A.verbIn); }
      A.voices++; A.stats.played++;
      src.onended = function () { A.voices--; if (hr) A.hrtfVoices--; try { out.disconnect(); } catch (e) {} };
      src.start(o.when || 0);
      if (A.log) A.log.push([+(c.currentTime.toFixed(3)), name, +gain.toFixed(3), o.bus || "foley"]);
      return src;
    }
    A.play = play;
    var now = function () { return G.ctx ? G.ctx.currentTime : 0; };
    var later = function (sec) { return now() + sec; };

    // music key, to keep chimes and piano in tune with whatever track is playing
    var KEY = { mus_story: [0, [0, 2, 4, 7, 9]], mus_game: [5, [0, 2, 5, 7, 10]], mus_hikari: [2, [0, 2, 4, 7, 9]], mus_sunrise: [2, [0, 2, 5, 7, 10]], mus_boss: [2, [0, 2, 5, 7, 12]], mus_menu: [7, [0, 3, 5, 7, 10]] };
    function keyShift() { var k = KEY[G.musicName] || KEY.mus_story; return k[0] > 6 ? k[0] - 12 : k[0]; }
    function semiRate(semi) { return Math.pow(2, semi / 12); }

    /* ---- sample routing of the original sounds ---- */
    var origSfx = G.sfx, origPan = G.sfxPan;
    function rawSample(bus, name, vol, rate, pan) {
      var c = G.ctx; if (!c || !G.buffers[name]) return;
      if (A.voices >= MAXV + 6) return;
      var n = c.createBufferSource(); n.buffer = G.buffers[name]; n.playbackRate.value = rate || 1;
      var g = c.createGain(); g.gain.value = vol; n.connect(g); var out = g;
      if (pan && c.createStereoPanner) { var p = c.createStereoPanner(); p.pan.value = clamp(pan, -1, 1); g.connect(p); out = p; }
      out.connect(bus); A.voices++; n.onended = function () { A.voices--; }; n.start();
    }
    var BUSOF = {
      strike: "combat", heavy: "combat", swing: "combat", doBurst: "combat", shatterStalker: "combat", burnMoth: "combat", freeLantern: "combat",
      release: "combat", fx_axe: "combat", fx_bomb: "combat", explode: "combat", fx_kunai: "combat", fx_arrow: "combat", fx_talisman: "combat",
      fx_shard: "combat", enemyCrash: "combat", spawnRing: "combat",
      jump: "foley", slide: "foley", roll: "foley", turnAt: "foley", wallHit: "foley", collide: "foley", crash: "foley", useAbility: "foley", activateSkill: "foley",
      updateOrbs: "foley", updateGems: "foley",
    };
    // rules: context -> function(name, vol, rate, game) returning false (handled), or a volume factor
    var RULES = {};
    G.sfx = function (name, vol, rate) {
      if (vol == null) vol = 1; if (rate == null) rate = 1;
      if (!A.on() || !A.bus) return origSfx.call(G, name, vol, rate);
      try {
        var cx = A.stack[A.stack.length - 1], r = cx && RULES[cx.n] ? RULES[cx.n](name, vol, rate, cx.g) : 1;
        if (r === false) return;
        var bus = name === "sfx_hiss" ? G.monGain : A.bus[BUSOF[cx && cx.n]] || G.sfxGain;
        if (name === "sfx_hiss" && G.story) vol *= 0.65;
        rawSample(bus, name, vol * r, rate, 0);
      } catch (e) { origSfx.call(G, name, vol, rate); }
    };
    G.sfxPan = function (name, vol, rate, pan, mon) {
      if (!A.on() || !A.bus) return origPan.call(G, name, vol, rate, pan, mon);
      try {
        var cx = A.stack[A.stack.length - 1], r = cx && RULES[cx.n] ? RULES[cx.n](name, vol, rate, cx.g, pan) : 1;
        if (r === false) return;
        rawSample(mon ? G.monGain : G.sfxGain, name, (vol == null ? 1 : vol) * r * (G.story && mon ? 0.7 : 1), rate, pan);
      } catch (e) { origPan.call(G, name, vol, rate, pan, mon); }
    };

    /* ---- method wrapping ---- */
    function wrap(name, after, before) {
      var orig = P[name]; if (typeof orig !== "function" || orig.__asmr) return;
      P[name] = function () {
        var pre; if (before && A.on()) { try { pre = before.apply(this, arguments); } catch (e) {} }
        A.stack.push({ n: name, g: this });
        var res;
        try { res = orig.apply(this, arguments); } finally { A.stack.pop(); }
        if (after && A.on()) { try { after.call(this, res, arguments, pre); } catch (e) { if (A.debug) console.warn("asmr", name, e); } }
        return res;
      };
      P[name].__asmr = true;
    }
    var ctxOnly = ["collide", "capture", "crash", "wallHit", "queueTurn", "updateDeadWall", "updateActorRoute", "takePickup", "takeFragment", "gotSkill",
      "fx_shard", "fx_charm", "fx_song", "tryCrane", "tryShield", "freeLantern", "release", "awaken", "steerStalker", "enemyCrash", "updateChase",
      "aiPerceive", "aiMoth", "aiMothDone", "aiFx", "updatePursuers", "updateObstacles", "applyStatus", "spawnFront", "updateHazards", "aiAstray",
      "aiLeadTarget", "activateSkill", "startStars", "updateStars", "explode", "updateLoop", "burnMoth", "spawnStalker", "spawnMoth", "clearStatus", "spawnRing", "swing"];

    /* ================================================== movement Foley */
    function surfOf(g) {
      var st = g.stage || {};
      return st.ground === "ground2" ? "wood" : st.ground === "ground3" ? "metal" : "stone";
    }
    function hero(g) { return (g.hero && g.hero.id) || "suzu"; }
    var M = { lastStep: 0, n: 0, feet: {}, wasAir: false, prevVy: 0, prevVx: 0, stumble: 0, turnT: 0, nextDeep: 10, jingleIn: 7, airT: 0 };

    function footstep(g, foot) {
      var p = g.p, D = A.D(), surf = A.surface, sp = g.curSpeed || 10;
      var k = clamp((sp - 6) / 12, 0, 1), acc = g.anim ? g.anim.acc || 0 : 0;
      var t = now(); if (t - M.lastStep < 0.07) return; M.lastStep = t; M.n++; A.stats.steps++;
      var pan = (foot === "L" ? -0.07 : 0.07) + clamp(p.x / 12, -0.15, 0.15);
      var gain = (0.42 + 0.38 * k) * (g.sty ? 0.85 : 1) * (p.dashT > 0 ? 1.15 : 1);
      var rate = (surf === "wood" ? 0.96 : 1) * (0.97 + 0.07 * k) * (hero(g) === "kenta" ? 0.92 : 1);
      play("step_" + surf, { gain: gain, rate: rate, pan: pan, rj: 0.05, gj: 0.15, send: surf === "metal" ? 0.22 : 0.1 });
      if (acc < -6 || (M.turnT > 0 && t - M.turnT < 0.25)) play("scuff_" + surf, { gain: 0.22 + 0.15 * D, pan: pan, rate: rr(0.95, 1.08) });
      if (D <= 0) return;
      if (surf === "stone" && R() < 0.45 * D) play("grit", { gain: 0.18 * D, pan: pan, when: later(0.015) });
      if (surf === "wood") {
        if (R() < 0.07 * D * (1 + k)) play("creak", { gain: 0.16 * D, pan: pan * 3, when: later(0.03), rate: rr(0.85, 1.2) });
        if (--M.nextDeep <= 0) { M.nextDeep = Math.floor(rr(12, 22)); play("step_wood", { gain: gain * 0.6, rate: 0.72, pan: pan, send: 0.2 }); }
        if (g.stage && g.stage.sideStyle === "canal" && R() < 0.22 * D) play("a_lap", { bus: "amb", gain: 0.12 * D, pan: pick([-0.5, 0.5]), lp: 900, when: later(0.06) });
      }
      if (surf === "metal" && R() < 0.12 * D) play("b_rattle", { gain: 0.05 * D, pan: pan, rate: 1.5 });
      // cloth swish with the arm swing on every step; hair now and then
      if (M.n % 2 === 0) play("cloth", { gain: (0.07 + 0.06 * k) * D, pan: -pan * 2, rate: rr(0.9, 1.15), send: 0.02 });
      if (M.n % 6 === 0) play("hair", { gain: 0.05 * D, rate: rr(0.9, 1.1), send: 0 });
      if (--M.jingleIn <= 0) { M.jingleIn = Math.floor(rr(10, 18)); play("jingle", { gain: 0.07 * D, pan: 0.25, rate: hero(g) === "kenta" ? 0.8 : 1 }); }
    }
    function landing(g, v) {
      var D = A.D(), k = clamp(v / 9, 0.2, 1.3), surf = A.surface;
      play("land_" + surf, { gain: 0.4 + 0.45 * k, rate: 1.05 - 0.12 * k, prio: true, send: 0.14 });
      play("cloth", { gain: (0.12 + 0.12 * k) * Math.max(0.5, D), when: later(0.01) });
      if (D > 0) { play("jingle", { gain: 0.09 * D * k, when: later(0.03) }); if (surf === "wood" && R() < 0.4 * D) play("creak", { gain: 0.14 * D, when: later(0.08) }); }
      if (k > 0.9) play("thump", { gain: 0.25 * k, rate: 0.9 });
      M.lastStep = now();
    }

    // Footsteps follow the actual run animation. Each foot's height is sampled from the
    // skeleton against the run clip's phase, so we learn at which phase each foot plants
    // (per hero model), then trigger on the animation clock crossing those phases. This
    // stays in sync at any frame rate, including slow phones.
    var NB = 24;
    function learnFeet(g, run, ph) {
      var B = g.anim && g.anim.B; if (!B || !B.LeftFoot || !B.RightFoot) return null;
      var key = (g.hero && g.hero.model) || "suzu";
      var L = A.learn[key] || (A.learn[key] = { L: [], R: [], frames: 0, contacts: null });
      var b = Math.min(NB - 1, Math.floor(ph * NB)), y0 = g.player.root.position.y || 0;
      [["L", B.LeftFoot], ["R", B.RightFoot]].forEach(function (f) {
        var y = f[1].matrixWorld.elements[13] - y0, a = L[f[0]];
        a[b] = a[b] == null ? y : a[b] * 0.8 + y * 0.2;
      });
      if (++L.frames % 30 === 0) {
        var out = [];
        ["L", "R"].forEach(function (k) {
          var a = L[k]; for (var i = 0; i < NB; i++) if (a[i] == null) return;
          var lo = Math.min.apply(null, a), hi = Math.max.apply(null, a); if (hi - lo < 0.04) return;
          var thr = lo + 0.3 * (hi - lo);
          for (var j = 0; j < NB; j++) { var pj = a[(j + NB - 1) % NB]; if (pj >= thr && a[j] < thr) out.push([(j + (pj - thr) / Math.max(1e-4, pj - a[j]) - 1 + NB) % NB / NB, k]); }
        });
        if (out.length >= 2) L.contacts = out;
      }
      return L.contacts;
    }
    A.learn = {};
    function trackFeet(g) {
      var p = g.p, ch = g.player, run = ch && ch.actions && ch.actions.run;
      if (!run) return;
      var dur = run.getClip().duration || 1, ph = (run.time % dur) / dur, prev = M.ph; M.ph = ph;
      var grounded = p.y <= 0.02 && !(p.vy > 0.01);
      var ok = g.state === "run" && grounded && !(p.slideT > 0) && !(p.rollT > 0) && !(p.climbT > 0) && (g.curSpeed || 0) > 2 &&
        run.isRunning && run.isRunning() && run.getEffectiveWeight() > 0.5;
      var learned = ok ? learnFeet(g, run, ph) : (A.learn[(g.hero && g.hero.model) || "suzu"] || {}).contacts;
      var contacts = learned || [[0.05, "L"], [0.55, "R"]];
      A.footMode = learned ? "skeleton-learned" : "clock-default";
      if (!ok || prev == null) return;
      for (var i = 0; i < contacts.length; i++) {
        var c = contacts[i][0];
        if (prev <= ph ? prev < c && c <= ph : c > prev || c <= ph) footstep(g, contacts[i][1]);
      }
    }

    function movementFrame(g) {
      var p = g.p, air = p.y > 0.05;
      if (air) { M.airT += A.frameDt || 0; M.prevVy = p.vy; }
      if (M.wasAir && !air && g.state === "run" && M.airT > 0.12) landing(g, Math.abs(M.prevVy || 6));
      if (!air) M.airT = 0;
      M.wasAir = air;
      // lateral steering: foot friction on quick changes of direction
      var vx = p.vx || 0, dvx = Math.abs(vx - M.prevVx);
      if (!air && g.state === "run" && dvx > 3.5 && Math.abs(vx) > 5 && now() - M.turnT > 0.35 && (Math.sign(vx) !== Math.sign(M.prevVx) || dvx > 7)) {
        M.turnT = now();
        if (R() < 0.7) play("scuff_" + A.surface, { gain: 0.14 + 0.1 * A.D(), pan: clamp(vx / 30, -0.3, 0.3), rate: rr(0.95, 1.1) });
        play("cloth", { gain: 0.08 * A.D(), pan: clamp(-vx / 30, -0.3, 0.3) });
      }
      M.prevVx = vx;
      // stumble recovery
      if (M.stumble > 0 && !(p.stumbleT > 0) && g.state === "run") {
        play("step_" + A.surface, { gain: 0.35, rate: 1.06, when: later(0.02) });
        play("step_" + A.surface, { gain: 0.3, rate: 1.0, when: later(0.16) });
        play("clothLong", { gain: 0.12 * Math.max(0.5, A.D()), when: later(0.05) });
      }
      M.stumble = p.stumbleT || 0;
    }

    RULES.jump = function (n) { return n === "sfx_dash" ? false : 1; };
    wrap("jump", function () {
      var p = this.p; if (!(p.vy > 0)) return;
      var D = A.D(), surf = A.surface;
      if (p.vaultT > 0) { // vault: hands on the crate, body over, landing comes from the physics
        play("scuff_" + surf, { gain: 0.3 });
        play("slap", { gain: 0.45, when: later(0.12) });
        play("whoosh", { gain: 0.22, rate: 1.2, when: later(0.14) });
        play("clothLong", { gain: 0.16 * Math.max(0.6, D), when: later(0.1) });
        return;
      }
      play("scuff_" + surf, { gain: 0.32, rate: 1.1 });
      play("step_" + surf, { gain: 0.3, rate: 1.12 });
      play("whoosh", { gain: 0.14 + 0.06 * D, rate: 1.3, when: later(0.02) });
      play("cloth", { gain: 0.14 * Math.max(0.5, D), when: later(0.03) });
      if (D > 0) play("hair", { gain: 0.08 * D, when: later(0.06) });
    });
    RULES.slide = function (n) { return n === "sfx_dash" ? false : 1; };
    wrap("slide", function (ok) {
      if (!ok) return; var surf = A.surface;
      play("slide_" + surf, { gain: 0.5, rate: rr(0.95, 1.05), prio: true });
      play("clothLong", { gain: 0.18 * Math.max(0.6, A.D()) });
      play("whoosh", { gain: 0.12, rate: 0.8 });
    });
    RULES.roll = function (n) { return n === "sfx_dash" ? false : 1; };
    wrap("roll", function (ok, args) {
      if (!ok) return; var dir = args[0] || 1;
      play("whoosh", { gain: 0.3, rate: 1.1, pan: dir * 0.3 });
      play("clothLong", { gain: 0.22 * Math.max(0.6, A.D()), pan: dir * 0.2 });
      play("thump", { gain: 0.18, rate: 1.3, when: later(0.18) });
      play("step_" + A.surface, { gain: 0.35, when: later(0.4) });
      if (A.D() > 0) play("hair", { gain: 0.08 * A.D(), when: later(0.1), pan: dir * 0.3 });
    });
    RULES.useAbility = function (n) { return n === "sfx_dash" ? 0.55 : 1; };
    wrap("useAbility", function (ok, args) {
      if (!ok) return;
      if (args[0] === "dash") {
        var dur = (this.hero && this.hero.dashDuration) || 0.6;
        play("rush", { gain: 0.5, rate: 0.85 / Math.max(0.6, dur) * 0.75 + 0.3, prio: true, send: 0.2 });
        play("shimmer", { gain: 0.25 * Math.max(0.5, A.D()), rate: semiRate(keyShift()) });
        play("cloth", { gain: 0.15 });
      } else if (args[0] === "dawn") { play("warm", { bus: "combat", gain: 0.35, rate: semiRate(keyShift()), send: 0.4 }); }
    });
    RULES.turnAt = function (n) { return n === "sfx_dash" ? 0.45 : 1; };
    wrap("turnAt", function () {
      M.turnT = now();
      play("scuff_" + A.surface, { gain: 0.42, rate: rr(0.9, 1.05), prio: true });
      play("clothLong", { gain: 0.14 * Math.max(0.6, A.D()), when: later(0.03) });
      play("step_" + A.surface, { gain: 0.35, when: later(0.09), rate: 1.05 });
    });
    RULES.collide = function (n) { return n === "sfx_hit" ? 0.6 : 1; };
    wrap("collide", function () {
      var p = this.p; if (!(p.stumbleT > 0)) return;
      var surf = A.surface;
      play("step_" + surf, { gain: 0.55, rate: 1.1, prio: true });
      play("scuff_" + surf, { gain: 0.4, when: later(0.07) });
      play("step_" + surf, { gain: 0.45, rate: 0.95, when: later(0.15) });
      play("thump", { gain: 0.3 });
      play("clothLong", { gain: 0.2 * Math.max(0.6, A.D()), when: later(0.02) });
      if (A.D() > 0) play("jingle", { gain: 0.14 * A.D(), when: later(0.05) });
    });
    RULES.crash = function () { return 1; };
    wrap("crash", function () { play("land_" + A.surface, { gain: 0.9, rate: 0.8, prio: true }); play("thump", { gain: 0.6, rate: 0.8, when: later(0.05) }); play("clothLong", { gain: 0.25, when: later(0.04) }); });

    /* ================================================== energy pickups */
    var E = { chain: 0, lastT: 0, pend: null };
    function pickupNormal(g) {
      var t = now(), D = A.D(), ks = keyShift();
      E.chain = t - E.lastT < 0.75 ? E.chain + 1 : 0; E.lastT = t;
      var cyc = E.chain % 16, idx = cyc < 9 ? cyc : 16 - cyc; // climb the scale, then drift back down
      var vol = 0.26 + 0.04 * Math.min(4, E.chain) / 4;
      play("p_contact", { bus: "foley", gain: 0.22, send: 0 });
      play("chime" + idx, { bus: "foley", gain: vol, rate: semiRate(ks), rj: 0.003, send: 0.25 });
      if (D > 0) play("shimmer", { bus: "foley", gain: 0.12 * D, rate: rr(0.95, 1.1), when: later(0.02), send: 0.1 });
      if (D > 0.5 && R() < 0.5) play("absorb", { bus: "foley", gain: 0.08 * D, rate: rr(1.05, 1.3), when: later(0.03), send: 0 });
      if (E.chain > 0 && E.chain % 5 === 4) play("chime" + Math.max(0, idx - 2), { bus: "foley", gain: vol * 0.55, rate: semiRate(ks), when: later(0.04), send: 0.3 });
      clearTimeout(E.pend);
      E.pend = setTimeout(function () { if (A.on() && E.chain >= 2) play("complete", { bus: "foley", gain: 0.16 + Math.min(0.08, E.chain * 0.01), rate: semiRate(ks + (E.chain >= 8 ? 7 : 0)), send: 0.35 }); }, 520);
    }
    RULES.updateOrbs = function (n, v, r, g) { if (n === "sfx_orb" && Math.abs(v - 0.45) < 1e-6) { pickupNormal(g); return false; } return 1; };
    RULES.updateGems = function (n, v, rate) {
      if (n !== "sfx_orb" || Math.abs(v - 0.9) > 1e-6) return 1;
      var ks = keyShift(), crystal = rate < 0.7, D = A.D();
      play("p_contact", { bus: "foley", gain: 0.3, rate: 0.8, send: 0 });
      if (crystal) { // rare: a slow three-note bloom with a warm swell, more distinct but not louder
        play("rchime0", { bus: "foley", gain: 0.34, rate: semiRate(ks), rj: 0, send: 0.4 });
        play("rchime3", { bus: "foley", gain: 0.26, rate: semiRate(ks), rj: 0, when: later(0.09), send: 0.4 });
        play("rchime7", { bus: "foley", gain: 0.22, rate: semiRate(ks), rj: 0, when: later(0.18), send: 0.45 });
        play("warm", { bus: "foley", gain: 0.22, rate: semiRate(ks), when: later(0.05), send: 0.3 });
        play("shimmerLong", { bus: "foley", gain: 0.16 * Math.max(0.6, D), when: later(0.12), send: 0.2 });
        play("absorb", { bus: "foley", gain: 0.12, rate: 0.8, when: later(0.3) });
      } else {
        play("rchime2", { bus: "foley", gain: 0.3, rate: semiRate(ks), rj: 0, send: 0.35 });
        play("rchime4", { bus: "foley", gain: 0.22, rate: semiRate(ks), rj: 0, when: later(0.06), send: 0.35 });
        play("shimmer", { bus: "foley", gain: 0.15 * Math.max(0.6, D), when: later(0.04) });
        play("absorb", { bus: "foley", gain: 0.1, when: later(0.12) });
      }
      return 0.35; // keep a little of the original sparkle underneath
    };
    RULES.takeFragment = function (n) { return n === "sfx_orb" ? 0.6 : 1; };
    wrap("takeFragment", function () { play("rchime5", { bus: "foley", gain: 0.25, rate: semiRate(keyShift()), send: 0.5 }); play("shimmerLong", { bus: "foley", gain: 0.15 }); });

    /* ================================================== combat */
    var heroSwing = function (g) { return hero(g) === "kenta" ? { rate: 0.82, low: true } : { rate: 1.08, low: false }; };
    RULES.strike = function (n) { return n === "sfx_dash" ? 0.35 : 1; };
    wrap("strike", function (ok) {
      if (!ok) return; var cb = this.cb || {}, step = cb.step || 1, hs = heroSwing(this), D = A.D();
      play("cloth", { bus: "combat", gain: 0.14 * Math.max(0.6, D), rate: 1.2 }); // 1 initial movement (sleeve)
      play(step === 3 ? "swingHeavy" : "swing", { bus: "combat", gain: 0.45, rate: hs.rate * (1 + (step - 1) * 0.07), when: later(0.03), send: 0.06 }); // 2 swing
      if (hero(this) === "suzu" && D > 0) play("jingle", { bus: "combat", gain: 0.1 * D, when: later(0.05) });
      play("cloth", { bus: "combat", gain: 0.08 * D, when: later(0.26), rate: 0.9 }); // 5 recovery
    });
    RULES.heavy = function (n) { return n === "sfx_burst" ? 0.6 : 1; };
    wrap("heavy", function () {
      if (!this.cb || this.cb.step !== 0) return; var hs = heroSwing(this);
      play("clothLong", { bus: "combat", gain: 0.18 });
      play("swingHeavy", { bus: "combat", gain: 0.55, rate: hs.rate * 0.85, when: later(0.02), send: 0.15 });
      play("land_" + A.surface, { bus: "combat", gain: 0.4, rate: 0.85, when: later(0.12) });
    });
    // contact, impact resonance: read what swing() hit from its score labels
    var hitInfo = null;
    wrap("addScore", null, function (pts, label) { if (hitInfo && label) hitInfo.push(label); });
    RULES.swing = function (n) { return n === "sfx_hit" ? 0.35 : 1; };
    var origSwing = P.swing;
    if (origSwing) P.swing = function () {
      var boss = this.boss, st0 = boss ? boss.stagger : 0; hitInfo = [];
      A.stack.push({ n: "swing", g: this });
      var res;
      try { res = origSwing.apply(this, arguments); } finally { A.stack.pop(); }
      try {
        if (A.on()) {
          var labs = hitInfo, heavyHit = !!arguments[3], D = A.D();
          var hitBoss = boss && boss.stagger > st0;
          if (labs.indexOf("COUNTER!") >= 0) { play("counter", { bus: "combat", gain: 0.42, rate: semiRate(keyShift()), send: 0.35, prio: true }); }
          if (labs.indexOf("ARMOR BREAK") >= 0) play("armor", { bus: "combat", gain: 0.5, rate: rr(0.95, 1.08), send: 0.25, prio: true });
          if (labs.indexOf("HIT") >= 0 || labs.indexOf("COUNTER!") >= 0) play("hitBody", { bus: "combat", gain: 0.55, rate: rr(0.9, 1.1), send: 0.12 });
          if (labs.indexOf("BREAK") >= 0) play("chop", { bus: "combat", gain: 0.35, rate: 1.3 });
          if (hitBoss) {
            var bid = (this.stage.boss && this.stage.boss.id) || "warden";
            play(bid === "song" ? "b_crack" : "armor", { bus: "combat", gain: heavyHit ? 0.6 : 0.42, rate: bid === "song" ? 1 : 0.75, send: 0.3, prio: true });
          }
          if (labs.length && (heavyHit || hitBoss) && D > 0) play("boom", { bus: "combat", gain: 0.3 * D, rate: 1.2, when: later(0.02), send: 0.3 }); // 4 impact resonance
        }
      } catch (e) {}
      hitInfo = null; return res;
    };
    if (P.swing) P.swing.__asmr = true;
    ctxOnly.splice(ctxOnly.indexOf("swing"), 1);
    RULES.shatterStalker = function (n) { return n === "sfx_burst" ? 0.6 : 1; };
    wrap("shatterStalker", function () { play("shatter", { bus: "combat", gain: 0.4, send: 0.35 }); play("rchime" + Math.floor(rr(4, 8)), { bus: "combat", gain: 0.18, rate: semiRate(keyShift()), when: later(0.15), send: 0.5 }); });
    wrap("burnMoth", function (r, args) { if (args[1]) return; play("paper", { bus: "combat", gain: 0.3, rate: 0.8 }); play("fuse", { bus: "combat", gain: 0.2, rate: 1.4 }); });
    wrap("freeLantern", function () { play("paper", { bus: "combat", gain: 0.35 }); play("chime" + Math.floor(rr(3, 9)), { bus: "combat", gain: 0.2, rate: semiRate(keyShift()), send: 0.4 }); });
    wrap("doBurst", function () { play("whooshLow", { bus: "combat", gain: 0.4, rate: 0.8, send: 0.3 }); play("shimmerLong", { bus: "combat", gain: 0.2 }); });
    // items: each weapon gets its own identity on top of its original sample
    RULES.fx_axe = function () { return 0.6; };
    wrap("fx_axe", function () { play("swingHeavy", { bus: "combat", gain: 0.55, rate: 0.7 }); play("chop", { bus: "combat", gain: 0.6, when: later(0.16), send: 0.25 }); play("boom", { bus: "combat", gain: 0.3, when: later(0.18) }); });
    RULES.fx_kunai = function () { return 0.5; };
    wrap("fx_kunai", function () { play("cloth", { bus: "combat", gain: 0.15, rate: 1.3 }); play("whistle", { bus: "combat", gain: 0.35, when: later(0.02) }); play("thunk", { bus: "combat", gain: 0.3, when: later(0.22) }); });
    RULES.fx_arrow = function () { return 0.5; };
    wrap("fx_arrow", function () { play("twang", { bus: "combat", gain: 0.5 }); play("whistle", { bus: "combat", gain: 0.3, rate: 0.8, when: later(0.03) }); });
    RULES.fx_bomb = function () { return 0.6; };
    wrap("fx_bomb", function () { play("fuse", { bus: "combat", gain: 0.3 }); play("whooshLow", { bus: "combat", gain: 0.3, rate: 1.2 }); });
    RULES.explode = function () { return 0.75; };
    wrap("explode", function () { play("boom", { bus: "combat", gain: 0.6, send: 0.35, prio: true }); play("grit", { bus: "combat", gain: 0.35, when: later(0.08) }); });
    RULES.fx_talisman = function () { return 0.5; };
    wrap("fx_talisman", function () { play("paper", { bus: "combat", gain: 0.4 }); play("rchime2", { bus: "combat", gain: 0.22, rate: semiRate(keyShift()), when: later(0.25), send: 0.45 }); play("rchime5", { bus: "combat", gain: 0.18, rate: semiRate(keyShift()), when: later(0.38), send: 0.45 }); });
    wrap("fx_shard", function () { [0, 2, 4].forEach(function (k, i) { play("rchime" + (k + 3), { bus: "combat", gain: 0.2, rate: semiRate(keyShift()), when: later(i * 0.06), send: 0.4 }); }); play("shimmerLong", { bus: "combat", gain: 0.2 }); });
    wrap("fx_charm", function () { play("warm", { bus: "combat", gain: 0.28, rate: semiRate(keyShift()), send: 0.3 }); play("shimmerLong", { bus: "combat", gain: 0.15 }); });
    RULES.enemyCrash = function () { return 0.7; };
    wrap("enemyCrash", function () { play("hitBody", { bus: "combat", gain: 0.3, rate: 0.85 }); play("chop", { bus: "combat", gain: 0.2, rate: 0.9, when: later(0.02) }); });

    /* ================================================== enemies (positional) */
    var Ene = { steps: new WeakMap(), flut: null, lastT: 0 };
    function enemyFrame(g) {
      var p = g.p, D = A.D(), list = [];
      (g.stalkers || []).forEach(function (s) { if (!s.dead && s.char) { var dz = s.z - p.z, dx = s.x - p.x, d = Math.hypot(dx, dz); if (d < 22) list.push([d, s, dx, dz]); } });
      list.sort(function (a, b) { return a[0] - b[0]; });
      var t = now();
      list.slice(0, MOBILE ? 2 : 3).forEach(function (e) {
        var s = e[1], run = s.char.actions && s.char.actions.run; if (!run || !run.isRunning || !run.isRunning()) return;
        if (s.state === "stun" || s.state === "flee" || e[0] > 16) return;
        var dur = run.getClip().duration || 1, ph = (run.time % dur) / dur, st = Ene.steps.get(s) || { ph: null, t: 0 }; var prev = st.ph; st.ph = ph; Ene.steps.set(s, st);
        if (prev == null || !((prev < 0.5 && ph >= 0.5) || prev > ph)) return;
        if (t - st.t < 0.24 || t - Ene.lastT < 0.15) return; // never a machine-gun of steps
        st.t = t; Ene.lastT = t;
        var heavy = s.kind === "brute", light = s.kind === "runner";
        play(heavy ? "b_stepHeavy" : "e_step", { bus: "enemy", gain: (heavy ? 0.18 : light ? 0.1 : 0.13) * (g.sty ? 0.6 : 1), rate: heavy ? 1.35 : light ? 1.25 : rr(0.95, 1.05), pos: { dx: e[2], dz: e[3] }, ref: 5, hrtf: true, send: 0.2 });
        if (D > 0.9 && R() < 0.08) play("g_exhale", { bus: "enemy", gain: 0.07, rate: 1.3, pos: { dx: e[2], dz: e[3], dy: 1.6 }, hrtf: true });
      });
      // one shared wing-flutter voice follows the nearest moth
      var near = null, nd = 30;
      (g.moths || []).forEach(function (m) { if (!m.dead) { var d = Math.hypot(m.x - p.x, m.z - p.z); if (d < nd) { nd = d; near = m; } } });
      flutter(near, near ? { dx: near.x - p.x, dz: near.z - p.z } : null, g);
    }
    function flutter(m, pos, g) {
      var c = G.ctx;
      if (!Ene.flut) {
        try {
          var n = c.createBufferSource(), len = c.sampleRate * 2, b = c.createBuffer(1, len, c.sampleRate), d = b.getChannelData(0);
          for (var i = 0; i < len; i++) { var t = i / c.sampleRate; d[i] = (R() * 2 - 1) * Math.pow(0.5 + 0.5 * Math.sin(t * 2 * Math.PI * 17), 3); }
          n.buffer = b; n.loop = true;
          var f = c.createBiquadFilter(); f.type = "bandpass"; f.frequency.value = 900; f.Q.value = 0.7;
          var gg = c.createGain(); gg.gain.value = 0; var pn = c.createStereoPanner ? c.createStereoPanner() : null;
          n.connect(f); f.connect(gg); if (pn) { gg.connect(pn); pn.connect(A.bus.enemy); } else gg.connect(A.bus.enemy);
          n.start(); Ene.flut = { g: gg, p: pn };
        } catch (e) { Ene.flut = { g: null }; }
      }
      if (!Ene.flut.g) return;
      var t = now(), v = 0;
      if (m && pos) { var d = Math.hypot(pos.dx, pos.dz); v = 0.16 * (4 / (4 + Math.max(0, d - 4))) * (g.sty ? 0.6 : 1) * (A.D() > 0 ? 1 : 0.6); if (Ene.flut.p) Ene.flut.p.pan.setTargetAtTime(clamp(pos.dx / 6, -0.9, 0.9), t, 0.08); }
      Ene.flut.g.gain.setTargetAtTime(v, t, 0.12);
    }

    /* ================================================== Gloam */
    var GL = { drone: null, lastStage: "quiet", sight: null, silenceT: -99, wasClose: 0, whisperT: 0, revT: 0 };
    function gloamNodes() {
      var c = G.ctx; if (GL.drone) return GL.drone;
      try {
        var g = c.createGain(); g.gain.value = 0; g.connect(A.bus.enemy);
        var o1 = c.createOscillator(), o2 = c.createOscillator(); o1.frequency.value = 41.2; o2.frequency.value = 43.65;
        var og = c.createGain(); og.gain.value = 0.35; o1.connect(og); o2.connect(og); og.connect(g);
        var len = c.sampleRate * 3, b = c.createBuffer(1, len, c.sampleRate), d = b.getChannelData(0), lp = 0;
        for (var i = 0; i < len; i++) { lp += ((R() * 2 - 1) - lp) * 0.02; d[i] = lp * 4; }
        var ns = c.createBufferSource(); ns.buffer = b; ns.loop = true;
        var nf = c.createBiquadFilter(); nf.type = "bandpass"; nf.frequency.value = 140; nf.Q.value = 0.8;
        var lfo = c.createOscillator(); lfo.frequency.value = 0.09; var lg = c.createGain(); lg.gain.value = 60; lfo.connect(lg); lg.connect(nf.frequency);
        var ng = c.createGain(); ng.gain.value = 0.5; ns.connect(nf); nf.connect(ng); ng.connect(g);
        o1.start(); o2.start(); ns.start(); lfo.start();
        GL.drone = { g: g };
      } catch (e) { GL.drone = { g: null }; }
      return GL.drone;
    }
    RULES.updateGloam = function (n, v, rate, g, pan) {
      // replace the old recycled thud/hiss with Gloam's own padded steps and breath
      var close = (g.gl && g.gl.close) || 0, sty = g.sty ? 0.6 : 1;
      if (n === "sfx_hit") {
        var side = R() < 0.18 ? -(pan || 0) - pick([-0.6, 0.6]) : pan || 0; // sometimes from the wrong side
        var dz = 4 + (1 - close) * 14;
        play("g_step", { bus: "enemy", gain: (0.12 + close * 0.3) * sty, rate: rr(0.75, 0.9), pos: { dx: side * 5, dz: dz }, ref: 6, hrtf: true, send: 0.45 - close * 0.25 });
        return false;
      }
      if (n === "sfx_hiss") {
        play(R() < 0.5 ? "g_breath" : "g_exhale", { bus: "enemy", gain: (0.18 + close * 0.3) * sty, rate: rr(0.7, 0.85), pos: { dx: pick([-2, 2]) * (1 - close), dz: 2 + (1 - close) * 6, dy: 1.8 }, hrtf: true, send: 0.3 });
        if (!g.sty && close > 0.45 && A.D() > 0.5 && R() < 0.5) play("g_whisper", { bus: "enemy", gain: 0.06 + close * 0.08, pos: { dx: pick([-1.2, 1.2]), dz: 1.5, dy: 1.7 }, hrtf: true, send: 0.15, when: later(0.4) });
        return false;
      }
      return 1;
    };
    wrap("updateGloam");
    function gloamFrame(g) {
      var gl = g.gl, dn = gloamNodes(), t = now(), D = A.D(), sty = g.sty ? 0.5 : 1;
      if (!gl || !dn.g) { if (dn.g) dn.g.gain.setTargetAtTime(0, t, 0.8); return; }
      var stage = gl.stage || "quiet", close = gl.close || 0;
      var base = { quiet: 0, presence: 0.05, attention: 0.11, pursuit: 0.17, danger: 0.22 }[stage] || 0;
      var lvl = (base + close * 0.18 + (gl.sight ? 0.06 * gl.sight.a : 0)) * sty;
      dn.g.gain.setTargetAtTime(g.state === "run" || g.state === "dying" ? lvl : 0, t, 1.2);
      // a sighting: a faint resonance from where it stands, sometimes a reversed swell
      if (gl.sight && GL.sight !== gl.sight) {
        GL.sight = gl.sight; var pos = { dx: gl.sight.x - g.p.x, dz: gl.sight.z - g.p.z, dy: 2 };
        play("g_res", { bus: "enemy", gain: 0.5 * sty, pos: pos, ref: 20, roll: 0.5, hrtf: true, send: 0.5 });
        if (R() < 0.45 * Math.max(0.4, D)) play("g_rev", { bus: "enemy", gain: 0.3 * sty, pos: { dx: pick([-8, 8]), dz: rr(-10, 10) }, ref: 8, send: 0.6, when: later(rr(0.8, 2)) });
      }
      if (!gl.sight) GL.sight = null;
      if (gl.sight && gl.sight.phase === "watch" && t - GL.whisperT > rr(3, 6)) {
        GL.whisperT = t;
        play(g.sty ? "g_exhale" : pick(["g_breath", "g_whisper"]), { bus: "enemy", gain: 0.35 * sty, pos: { dx: gl.sight.x - g.p.x, dz: gl.sight.z - g.p.z, dy: 2 }, ref: 14, roll: 0.6, hrtf: true, send: 0.6 });
      }
      // unexplained distant texture while it is paying attention (no source on screen)
      if ((stage === "attention" || stage === "presence") && !gl.sight && D > 0.5 && t - GL.revT > rr(14, 26)) {
        GL.revT = t; play("g_rev", { bus: "enemy", gain: 0.18 * sty, pos: { dx: pick([-12, 12]), dz: rr(-14, 14) }, ref: 8, send: 0.7 });
      }
      // brief silence as it gets close: the world holds its breath, then comes back
      if (close > 0.65 && GL.wasClose <= 0.65 && t - GL.silenceT > 12) {
        GL.silenceT = t; var floor = g.sty ? 0.45 : 0.08;
        [A.ambDuck, A.musicMix].forEach(function (n) { if (!n) return; n.gain.cancelScheduledValues(t); n.gain.setTargetAtTime(floor, t, 0.08); n.gain.setTargetAtTime(1, t + 1.1, 0.6); });
      }
      GL.wasClose = close;
      GL.lastStage = stage;
    }
    RULES.gloamCapture = function () { return 1; };
    wrap("gloamCapture", function () { play("boom", { bus: "enemy", gain: 0.45, rate: 0.7, prio: true, send: 0.5 }); play("g_exhale", { bus: "enemy", gain: 0.4, rate: 0.7, pos: { dx: 0.3, dz: 1.2, dy: 1.6 }, hrtf: true }); });
    wrap("cleanupGloam", function () { GL.sight = null; if (GL.drone && GL.drone.g) GL.drone.g.gain.setTargetAtTime(0, now(), 0.5); });

    /* ================================================== bosses */
    var BS = { boss: null, ph: null, breathT: 0, teleFired: false, stagger: 0, hp: 0 };
    function bossKind(g) { return (g.stage && g.stage.boss && g.stage.boss.id) === "song" ? "light" : "heavy"; }
    function bossFrame(g) {
      var b = g.boss, t = now(), sty = g.sty ? 0.7 : 1;
      if (!b || b !== BS.boss) { BS.boss = b; BS.ph = null; BS.teleFired = false; BS.stagger = b ? b.stagger : 0; BS.breathT = t + 2; if (!b) return; }
      var light = bossKind(g) === "light", pos = { dx: b.x - g.p.x, dz: b.z - g.p.z, dy: 2.5 };
      var run = b.char && b.char.actions && b.char.actions.run;
      if (run && run.isRunning && run.isRunning() && !(b.stagger > 0)) {
        var dur = run.getClip().duration || 1, ph = (run.time % dur) / dur, prev = BS.ph; BS.ph = ph;
        if (prev != null && ((prev < 0.5 && ph >= 0.5) || prev > ph)) {
          play(light ? "b_stepLight" : "b_stepHeavy", { bus: "enemy", gain: (light ? 0.3 : 0.55) * sty, rate: light ? rr(1, 1.15) : rr(0.85, 0.95), pos: pos, ref: 8, send: 0.3 });
          if (!light && A.D() > 0) play("b_rattle", { bus: "enemy", gain: 0.12 * A.D() * sty, rate: 0.7, pos: pos, ref: 8, when: later(0.04) });
        }
      }
      if (t > BS.breathT) { // idle breathing / humming
        BS.breathT = t + (light ? rr(3.5, 6) : rr(3, 4.5));
        play(light ? "b_hum" : "b_breath", { bus: "enemy", gain: (light ? 0.2 : 0.3) * sty, rate: light ? semiRate(keyShift() + pick([0, 2, 4, 7])) : rr(0.6, 0.7), pos: pos, ref: 8, send: 0.4 });
      }
      // attack anticipation: synced to the same slam timer the animation uses
      if (!(b.walk > 0) && b.slamT < 0.65 && b.slamT > 0 && !BS.teleFired && g.state === "run") {
        BS.teleFired = true;
        play(light ? "b_riseLight" : "b_rise", { bus: "enemy", gain: 0.4 * sty, rate: light ? semiRate(keyShift()) : 1, pos: pos, ref: 8, send: 0.35, prio: true });
      }
      if (b.slamT > 0.7) BS.teleFired = false;
      if (b.stagger > BS.stagger + 0.05 && A.D() > 0) play(light ? "a_furin" : "b_rattle", { bus: "enemy", gain: 0.2, pos: pos, when: later(0.12) }); // hit reaction settle
      BS.stagger = b.stagger;
    }
    RULES.spawnRing = function (n) { return n === "sfx_hit" ? 0.45 : 1; };
    wrap("spawnRing", function (r, args) {
      var b = args[0] || this.boss, light = bossKind(this) === "light", pos = b ? { dx: b.x - this.p.x, dz: b.z - this.p.z } : null;
      play(light ? "b_chord" : "b_slam", { bus: "enemy", gain: (light ? 0.45 : 0.7) * (this.sty ? 0.7 : 1), rate: light ? semiRate(keyShift()) : 1, pos: pos, ref: 10, send: 0.45, prio: true });
    });
    RULES.spawnBoss = function () { return 0.6; };
    wrap("spawnBoss", function () { var light = bossKind(this) === "light"; play(light ? "b_phase" : "boom", { bus: "enemy", gain: 0.45, rate: semiRate(keyShift()), send: 0.5, prio: true }); });
    wrap("enterPhase", function (r, args) { if (!(args[0] > 0)) return; play("b_phase", { bus: "enemy", gain: 0.42, rate: semiRate(keyShift()), send: 0.55, prio: true }); play("a_bell", { bus: "amb", gain: 0.35, send: 0.6, when: later(0.3) }); });
    wrap("startWalk", function () { play("b_defeat", { bus: "enemy", gain: 0.45, rate: semiRate(keyShift()), send: 0.6, prio: true }); });
    wrap("defeatAnim", function (r, args) { if (!args[0]) return; play("b_defeat", { bus: "enemy", gain: 0.5, rate: semiRate(keyShift()), send: 0.6, prio: true }); play("boom", { bus: "enemy", gain: 0.3, rate: 0.6, when: later(0.4) }); });

    /* ================================================== ambience */
    var AMB = {
      market: { wind: 0.5, windF: 520, verb: 0.9, ev: [["a_cricket", 9, 0.25, 14], ["a_furin", 4, 0.3, 10], ["paper", 5, 0.16, 6], ["creak", 3, 0.13, 8], ["a_bell", 0.7, 0.22, 60], ["a_leaves", 2, 0.14, 7]] },
      canal: { wind: 0.4, windF: 380, verb: 1.1, ev: [["a_lap", 16, 0.26, 4], ["a_drip", 7, 0.18, 5], ["a_bamboo", 4, 0.22, 9], ["creak", 4, 0.14, 6], ["a_cricket", 6, 0.2, 16], ["a_furin", 1.5, 0.22, 14]] },
      theatre: { wind: 0.45, windF: 600, verb: 1.2, ev: [["a_cricket", 6, 0.2, 14], ["creak", 5, 0.15, 7], ["clothLong", 3, 0.12, 8], ["paper", 4, 0.15, 6], ["a_furin", 2, 0.24, 12], ["a_bell", 0.5, 0.2, 60]] },
      windows: { wind: 0.5, windF: 450, verb: 1.1, ev: [["creak", 5, 0.15, 8], ["a_furin", 4, 0.28, 10], ["a_cricket", 5, 0.18, 14], ["a_leaves", 3, 0.13, 8], ["a_drip", 2, 0.12, 6]] },
      spire: { wind: 0.85, windF: 700, verb: 1.6, clock: true, ev: [ ["a_gear", 5, 0.2, 9], ["a_chain", 3, 0.16, 10], ["a_bell", 1.6, 0.28, 30], ["creak", 3, 0.12, 8]] },
      morning: { wind: 0.3, windF: 420, verb: 0.8, ev: [["a_bird", 22, 0.24, 14], ["a_leaves", 6, 0.16, 8], ["a_furin", 3, 0.26, 10], ["a_bell", 0.8, 0.18, 70]] },
    };
    var AB = { bed: null, id: null, next: {}, tick: 0, lastFrame: 0 };
    function windBed() {
      if (AB.bed) return AB.bed;
      var c = G.ctx;
      try {
        var len = c.sampleRate * 4, b = c.createBuffer(2, len, c.sampleRate);
        for (var ch = 0; ch < 2; ch++) { var d = b.getChannelData(ch), a = 0, o = 0; for (var i = 0; i < len; i++) { a = 0.985 * a + 0.15 * (R() * 2 - 1); o = 0.9 * o + 0.1 * a; d[i] = o * 1.2; } }
        var s = c.createBufferSource(); s.buffer = b; s.loop = true;
        var f = c.createBiquadFilter(); f.type = "bandpass"; f.frequency.value = 500; f.Q.value = 0.55;
        var lfo = c.createOscillator(); lfo.frequency.value = 0.07; var lg = c.createGain(); lg.gain.value = 180; lfo.connect(lg); lg.connect(f.frequency);
        var g = c.createGain(); g.gain.value = 0;
        var gust = c.createOscillator(); gust.frequency.value = 0.045; var gg = c.createGain(); gg.gain.value = 0.25; var gm = c.createGain(); gm.gain.value = 0.75;
        gust.connect(gg); gg.connect(gm.gain);
        s.connect(f); f.connect(gm); gm.connect(g); g.connect(A.bus.amb);
        s.start(); lfo.start(); gust.start();
        AB.bed = { g: g, f: f };
      } catch (e) { AB.bed = { g: null }; }
      return AB.bed;
    }
    function ambFrame(g) {
      var t = now(), st = g.stage || {}, id = st.id || "market", cfg = AMB[id] || AMB.market, D = A.D(), bed = windBed();
      if (id !== AB.id) { AB.id = id; AB.next = {}; A.verbK = cfg.verb; if (bed.f) bed.f.frequency.setTargetAtTime(cfg.windF, t, 1); }
      var running = g.state === "run" || g.state === "cutin";
      if (bed.g) bed.g.gain.setTargetAtTime(running ? cfg.wind * 0.12 * (0.6 + 0.4 * Math.min(1, D)) : 0, t, 1.2);
      if (!running || D <= 0) return;
      if (cfg.clock && t > (AB.tick || 0)) { // the tower clock: steady tick-tock from one place
        AB.tock = !AB.tock; AB.tick = t + 0.75;
        play("a_tick", { bus: "amb", gain: 0.13 * Math.min(1, D + 0.2), rate: AB.tock ? 0.88 : 1, rj: 0.005, gj: 0.03, pan: -0.55, send: 0.6 });
      }
      for (var i = 0; i < cfg.ev.length; i++) {
        var e = cfg.ev[i], n = e[0];
        if (AB.next[n] == null) AB.next[n] = t + rr(0.5, 60 / e[1]);
        if (t < AB.next[n]) continue;
        AB.next[n] = t + (60 / (e[1] * Math.max(0.4, D))) * rr(0.5, 1.5);
        var side = R() < 0.5 ? -1 : 1, dist = rr(2, e[3]);
        play(n, { bus: "amb", gain: e[2] * Math.min(1, D + 0.2) * (g.sty ? 1.1 : 1), pos: { dx: side * dist, dz: rr(-dist, dist) }, ref: 3, rate: rr(0.9, 1.1), send: 0.35 + dist / 30 });
      }
    }

    /* ================================================== music & tension */
    var MU = { mix: 1, tension: 0, nextPiano: 0, beatT: 0, tbed: null };
    function tensionBed() {
      if (MU.tbed) return MU.tbed; var c = G.ctx;
      try {
        var len = c.sampleRate * 3, b = c.createBuffer(1, len, c.sampleRate), d = b.getChannelData(0), lp = 0;
        for (var i = 0; i < len; i++) { lp += ((R() * 2 - 1) - lp) * 0.04; d[i] = lp * 3; }
        var s = c.createBufferSource(); s.buffer = b; s.loop = true; var f = c.createBiquadFilter(); f.type = "lowpass"; f.frequency.value = 260;
        var g = c.createGain(); g.gain.value = 0; s.connect(f); f.connect(g); g.connect(A.bus.music); s.start();
        MU.tbed = { g: g, f: f };
      } catch (e) { MU.tbed = { g: null }; }
      return MU.tbed;
    }
    function musicFrame(g) {
      var t = now(), gl = g.gl, stage = gl ? gl.stage : "quiet", close = gl ? gl.close || 0 : 0;
      var running = g.state === "run" || g.state === "cutin";
      var tension = Math.max(close, { quiet: 0, presence: 0.15, attention: 0.35, pursuit: 0.6, danger: 0.85 }[stage] || 0, g.boss ? 0.55 : 0);
      if (!running) tension = 0;
      tension *= g.sty ? 0.5 : 1;
      MU.tension += (tension - MU.tension) * Math.min(1, (A.frameDt || 0.016) * 0.6); // gradual, never abrupt
      var tb = tensionBed();
      if (tb.g) { tb.g.gain.setTargetAtTime(MU.tension * 0.2, t, 0.8); tb.f.frequency.setTargetAtTime(180 + MU.tension * 500, t, 1); }
      // a slow low heartbeat once tension is real
      var gt = (gl && !g.boss ? Math.max(close, { attention: 0.35, pursuit: 0.6, danger: 0.85 }[stage] || 0) : 0) * (g.sty ? 0.5 : 1);
      if (gt > 0.35 && MU.tension > 0.35 && t > MU.beatT && running) {
        MU.beatT = t + 1.25 - gt * 0.45;
        play("thump", { bus: "music", gain: 0.25 * MU.tension, rate: 0.55, send: 0, rj: 0.01 }); play("thump", { bus: "music", gain: 0.16 * MU.tension, rate: 0.5, when: later(0.24), send: 0 });
      }
      // calm exploration: let the world lead and the music sit back
      var calm = g.sty ? g.sty.calmK || 0 : 0, target = 1;
      if (running && !g.boss && stage === "quiet") target = g.sty ? 1 - 0.32 * calm * Math.min(1, A.D()) : 1 - 0.12 * Math.min(1, A.D());
      if (Math.abs(target - MU.mix) > 0.02 && A.musicMix && now() - GL.silenceT > 2.5) { MU.mix = target; A.musicMix.gain.setTargetAtTime(target, t, 2); }
      // Story Mode: sparse piano phrases in the current track's key while things are calm
      if (G.story && running && calm > 0.6 && !g.boss && stage === "quiet" && A.level() >= 2) {
        if (!MU.nextPiano) MU.nextPiano = t + rr(4, 8);
        if (t > MU.nextPiano) {
          MU.nextPiano = t + rr(5, 11);
          var k = KEY[G.musicName] || KEY.mus_story, sc = k[1], root = k[0], n = Math.floor(rr(1, 4)), deg = Math.floor(rr(0, sc.length));
          for (var i = 0; i < n; i++) {
            var semi = root + sc[(deg + i * 2) % sc.length] + (R() < 0.3 ? 12 : 0);
            play("piano", { bus: "music", gain: 0.2 * (1 - i * 0.15), rate: semiRate(semi), rj: 0, when: later(i * rr(0.35, 0.6)), send: 0.6, pan: rr(-0.3, 0.3) });
          }
        }
      } else MU.nextPiano = 0;
    }

    /* ================================================== frame + lifecycle */
    wrap("step", function () {
      var t = now(); A.frameDt = A._lastT ? Math.min(0.1, t - A._lastT) : 0.016; A._lastT = t; AB.lastFrame = performance.now();
      A.surface = surfOf(this);
      var p0 = performance.now();
      trackFeet(this); movementFrame(this); enemyFrame(this); gloamFrame(this); bossFrame(this); ambFrame(this); musicFrame(this);
      A.prof = (A.prof || 0) + performance.now() - p0; A.profN = (A.profN || 0) + 1;
    });
    wrap("start", function () { M.feet = {}; M.n = 0; E.chain = 0; BS.boss = null; AB.id = null; MU.mix = 1; if (A.musicMix) A.musicMix.gain.setTargetAtTime(1, now(), 0.3); });
    // menus / pause: fade beds when the game loop stops calling step
    setInterval(function () {
      if (!G.ctx || !A.bus) return;
      if (performance.now() - AB.lastFrame > 400) {
        var t = now();
        [AB.bed, GL.drone, MU.tbed].forEach(function (b) { if (b && b.g) b.g.gain.setTargetAtTime(0, t, 0.4); });
        if (Ene.flut && Ene.flut.g) Ene.flut.g.gain.setTargetAtTime(0, t, 0.2);
      }
    }, 250);

    ctxOnly.forEach(function (n) { wrap(n); });
    Object.keys(RULES).forEach(function (n) { wrap(n); });

    /* ---- engine hooks: unlock and settings ---- */
    var origUnlock = G.unlock;
    G.unlock = async function () {
      var r = await origUnlock.apply(G, arguments);
      try { setup(); } catch (e) { console.warn("ASMR setup failed", e); }
      return r;
    };
    var origApply = G.applySettings;
    G.applySettings = function () { origApply.apply(G, arguments); try { applyMix(); } catch (e) {} };
    if (G.ctx) setup();

    /* ---- settings UI (rows live in index.html) ---- */
    function bindUI() {
      var $ = function (s) { return document.querySelector(s); };
      var sync = function () {
        var s = S();
        [["#set-amb", "amb", 0.8], ["#set-foley", "foley", 0.9], ["#set-combat", "combat", 0.9]].forEach(function (r) { var el = $(r[0]); if (el) el.value = s[r[1]] == null ? r[2] : s[r[1]]; });
        var lv = A.level();
        document.querySelectorAll("#set-asmr button").forEach(function (b) { b.classList.toggle("on", +b.dataset.v === lv); });
        var d = $("#set-asmr-desc"); if (d) d.textContent = LEVEL_DESC[lv];
      };
      [["#set-amb", "amb"], ["#set-foley", "foley"], ["#set-combat", "combat"]].forEach(function (r) {
        var el = $(r[0]); if (!el) return;
        el.addEventListener("input", function () { S()[r[1]] = +el.value; applyMix(); persist && persist(); });
        el.addEventListener("change", function () {
          if (r[1] === "foley") { play("step_" + A.surface, { gain: 0.6 }); play("step_" + A.surface, { gain: 0.5, when: later(0.3) }); }
          if (r[1] === "combat") play("swing", { bus: "combat", gain: 0.5 });
          if (r[1] === "amb") play("a_furin", { bus: "amb", gain: 0.4 });
        });
      });
      document.querySelectorAll("#set-asmr button").forEach(function (b) {
        b.addEventListener("click", function () {
          S().asmr = +b.dataset.v; persist && persist(); sync(); applyMix();
          if (A.on()) { play("chime4", { bus: "ui", gain: 0.3, rate: semiRate(keyShift()) }); play("shimmer", { bus: "ui", gain: 0.15 }); }
        });
      });
      document.querySelectorAll('[data-go="settings"]').forEach(function (b) { b.addEventListener("click", function () { setTimeout(sync, 0); }); });
      sync();
    }
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", bindUI); else bindUI();
    A.LEVEL_NAMES = LEVEL_NAMES;
  }
})();
