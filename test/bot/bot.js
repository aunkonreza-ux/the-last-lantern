// Casual-player bot + metrics. Injected into the game page (?debug=1).
(function () {
  const B = (window.BOT = {});
  B.seed = function (s) {
    let a = s >>> 0;
    Math.random = function () {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  };
  // skill: R reaction secs, miss probabilities
  B.profiles = {
    casual: { R: 0.55, turnMiss: 0.06, obMiss: 0.1, dodgeMiss: 0.3, jitter: 0.5, parry: 0, strike: 0.15 },
    skilled: { R: 0.35, turnMiss: 0.01, obMiss: 0.02, dodgeMiss: 0.08, jitter: 0.2, parry: 0.35, strike: 0.4 },
    novice: { R: 0.75, turnMiss: 0.12, obMiss: 0.18, dodgeMiss: 0.45, jitter: 0.8, parry: 0, strike: 0.08 },
  };
  B.run = function (opt) {
    const g = __game, S = __save;
    if (!B.snap) B.snap = JSON.stringify(S.data);
    S.data = JSON.parse(B.snap);
    B.seed(opt.seed || 1);
    S.data.difficulty = opt.diff;
    S.data.tutorialDone = true; S.data.unlocked = S.data.unlocked || {}; S.data.unlocked.dawn = true;
    if (S.data.tips) for (const k of Object.keys(S.data.tips)) S.data.tips[k] = 1;
    const P = B.profiles[opt.skill || 'casual'];
    if (!g.__realStep) { g.__realStep = g.step.bind(g); g.step = function () {}; }
    g.beforeBoss = () => false;
    g.start(opt.mode || 'stage', opt.stage || 0, 'suzu');
    g.tutorial = null;
    const M = { diff: opt.diff, stage: opt.stage, stumbles: 0, captures: 0, crashes: 0, dangerT: 0, dangerEps: 0,
      gl: { quiet: 0, presence: 0, attention: 0, pursuit: 0, danger: 0 }, sightings: 0, alerts: 0, windups: 0,
      moths: 0, mothDives: 0, fronts: 0, ringHits: 0, rings: 0, captureCause: null, outcome: 'timeout', wallHits: 0, statusT: 0,
      quietStreak: 0, longestQuiet: 0, banners: [] };
    const oc = g.collide; g.collide = function (e, s) { M.stumbles++; M.lastHit = e; M.hits=M.hits||{}; M.hits[e]=(M.hits[e]||0)+1; return oc.call(this, e, s); };
    const ocap = g.capture; g.capture = function () { M.captures++; M.captureCause = M.lastHit; return ocap.call(this); };
    const ocr = g.crash; g.crash = function (e) { M.crashes++; M.crashCause = e; return ocr.call(this, e); };
    const ob = g.ui.banner.bind(g.ui); g.ui.banner = (a, b) => { M.banners.push([+g.time.toFixed(1), a]); return ob(a, b); };
    const seenW = new WeakSet(), seenM = new WeakSet(), seenF = new WeakSet(), seenR = new WeakSet(), seenA = new WeakSet(), seenD = new WeakSet();
    const pend = []; // delayed reactions [t, fn]
    const decided = new WeakSet();
    let lastSight = null, wasDanger = false, turnDecided = {};
    const dt = 1 / 60, maxT = opt.maxT || 400;
    const realST = window.setTimeout; window.setTimeout = (fn, ms) => { pend.push([g.time + (ms || 0) / 1000, fn]); return 0; };
    for (let i = 0; i < maxT * 60; i++) {
      if (g.state === 'dying' || g.state === 'clear' || g.state === 'idle') break;
      if (g.state !== 'run' && g.state !== 'cutin') { g.__realStep(dt); continue; }
      const p = g.p, sp = g.curSpeed || 10, t = g.time;
      // delayed actions
      for (let k = pend.length - 1; k >= 0; k--) if (pend[k][0] <= t) { const f = pend[k][1]; pend.splice(k, 1); try { f(); } catch (e) {} }
      // turns
      const r = g.route;
      if (r && r.corners[r.seg]) {
        const c = r.corners[r.seg];
        if (c.kind !== 'bend' && !turnDecided[c.i + c.kind]) {
          const a = c.zc - p.z; // negative ahead
          if (a > -sp * (P.R + 0.6)) {
            turnDecided[c.i + c.kind] = 1;
            const dir = c.kind === 'T' ? (c.dead === 'L' ? 'R' : c.dead === 'R' ? 'L' : c.risky || 'L') : c.kind;
            if (Math.random() > P.turnMiss) pend.push([t + P.R, () => { g.queueTurn ? g.queueTurn(dir) : (r.queued = dir); }]);
          }
        }
      }
      // obstacles: decide once each, R seconds before contact
      for (const o of g.obstacles) {
        const u = o.userData; if (u.dead || decided.has(o)) continue;
        const dz = p.z - o.position.z; // >0 ahead
        if (dz > 0 && dz < sp * (P.R + 0.35)) {
          decided.add(o);
          if (Math.random() < P.obMiss) continue;
          const ox = o.position.x;
          if (u.overhead || u.type === 'beam') { pend.push([t + P.R * 0.6, () => g.slide()]); continue; }
          if (u.type === 'low' || u.low && u.hx > 3) { pend.push([t + P.R * 0.6, () => g.jump()]); continue; }
          if (Math.abs(p.targetX - ox) < u.hx + 0.6) {
            // choose free x
            let best = null;
            for (let x = -3.6; x <= 3.6; x += 0.3) {
              let ok = true;
              for (const q of g.obstacles) { const v = q.userData; if (v.dead) continue; const d2 = p.z - q.position.z; if (d2 < 0 || d2 > 14) continue; if (v.overhead || v.type === 'low' || v.type === 'beam') continue; if (Math.abs(x - q.position.x) < v.hx + 0.6) { ok = false; break; } }
              if (ok && (best == null || Math.abs(x - p.x) < Math.abs(best - p.x))) best = x;
            }
            const jit = (Math.random() - 0.5) * P.jitter;
            if (best != null) pend.push([t + P.R * 0.5, () => { p.targetX = Math.max(-3.75, Math.min(3.75, best + jit)); }]);
            else pend.push([t + P.R * 0.6, () => g.jump()]);
          }
        }
      }
      // hovering lantern hollows ahead
      for (const L of g.lanterns || []) {
        if (L.dead || decided.has(L)) continue;
        const dz = p.z - L.z;
        if (dz > 0 && dz < sp * (P.R + 0.35)) {
          decided.add(L);
          if (Math.random() < P.dodgeMiss) continue;
          pend.push([t + P.R * 0.5, () => { if (Math.abs(L.x - p.x) < 1.6) p.targetX = L.x > 0 ? L.x - 2.4 : L.x + 2.4; }]);
        }
      }
      // fronts (oncoming hazards)
      for (const f of g.fronts || []) {
        if (f.dead) continue;
        if (!seenF.has(f)) { seenF.add(f); M.fronts++; }
        const dz = p.z - f.z;
        if (dz > 0 && dz < sp * (P.R + 0.5) && !decided.has(f)) {
          decided.add(f);
          if (Math.random() < P.dodgeMiss) continue;
          pend.push([t + P.R * 0.5, () => { p.targetX = f.x > 0 ? -2.6 : 2.6; }]);
        }
      }
      // stalker attacks
      for (const e of g.stalkers) {
        if (e.ai && e.ai.st === 'alert' && !seenA.has(e)) { seenA.add(e); M.alerts++; }
        if (e.state === 'windup' && !seenW.has(e)) {
          seenW.add(e); M.windups++;
          if (Math.random() > P.dodgeMiss) pend.push([t + Math.min(P.R, (e.wT0 || 0.5) * 0.85), () => { const cx = e.commitX != null ? e.commitX : e.x; if (Math.abs(cx - p.x) < 1.9) p.targetX = cx > 0 ? cx - 2.6 : cx + 2.6; }]);
        }
        if (e.state !== 'windup') seenW.delete && 0;
        if (e.state === 'chase' && seenW.has(e)) seenW.delete(e);
      }
      // moths
      for (const m of g.moths || []) {
        if (!seenM.has(m)) { seenM.add(m); M.moths++; }
        if (m.ph === 'dive' && !seenD.has(m)) {
          seenD.add(m); M.mothDives++;
          if (Math.random() > P.dodgeMiss) pend.push([t + P.R * 0.7, () => { if (Math.abs(m.ax - p.x) < 1.6) p.targetX = m.ax > 0 ? m.ax - 2.4 : m.ax + 2.4; }]);
        }
        if (m.ph === 'drift' && seenD.has(m)) seenD.delete(m);
      }
      // boss rings
      for (const l of g.rings || []) {
        if (!seenR.has(l)) { seenR.add(l); M.rings++;
          if (l.type === 'gap') { if (Math.random() > P.dodgeMiss * 0.6) pend.push([t + P.R, () => { p.targetX = l.gapX; }]); }
        }
        if (l.type !== 'gap' && !decided.has(l) && l.z - p.z < 3.2 && l.z > p.z) { decided.add(l); if (Math.random() > P.dodgeMiss * 0.6) g.jump(); }
      }
      // Clock Keeper duel: step out of telegraphed sweeps (skilled players sometimes parry instead),
      // and strike in the moment after a sweep lands or while the face is open
      const kd = g.boss && g.boss.duel;
      if (kd) {
        const a = kd.atk;
        if (a && !decided.has(a)) {
          decided.add(a); M.sweeps = (M.sweeps || 0) + 1;
          const inZ = (x) => a.zones.some((z) => Math.abs(x - z.x) < z.w / 2 + 0.3);
          if (P.parry && Math.random() < P.parry) pend.push([a.at - 0.1, () => { if (g.boss && g.boss.duel === kd) { g.strikeDown(); g.strikeUp(); } }]);
          else if (Math.random() > P.dodgeMiss) pend.push([t + Math.min(P.R, (a.at - t) * 0.8), () => {
            if (!inZ(p.x)) return; let best = null;
            for (let x = -3.7; x <= 3.7; x += 0.3) if (!inZ(x) && (best == null || Math.abs(x - p.x) < Math.abs(best - p.x))) best = x;
            if (best != null) p.targetX = best;
          }]);
        }
        if ((kd.openT > 0 || kd.state === 'broken' || kd.D.anyTime) && g.cb && g.cb.gapT <= 0 && Math.random() < P.strike) { g.strike(); M.strikes = (M.strikes || 0) + 1; }
      }
      // use Dawnbreak on bosses when the glow is full
      if (g.bossPhase && g.boss && !(g.boss.walk > 0) && g.canUse && g.canUse('dawn') && Math.random() < 0.02) { M.dawns=(M.dawns||0)+1; g.useAbility('dawn'); }
      // metrics
      if (g.bossPhase) M.bossT = (M.bossT||0) + dt;
      if (kd) M.duelStats = { ...kd.stats };
      const st = g.gloamStage ? g.gloamStage() : 'quiet';
      const gst = g.gloamActive && g.gloamActive() ? st : 'quiet';
      M.gl[gst] = (M.gl[gst] || 0) + dt;
      const dOn = g.danger && g.danger.on; if (dOn) M.dangerT += dt; if (dOn && !wasDanger) M.dangerEps++; wasDanger = dOn;
      if (g.gl && g.gl.sight && g.gl.sight !== lastSight) { M.sightings++; } lastSight = g.gl && g.gl.sight;
      if (g.status && Object.keys(g.status).length) M.statusT += dt;
      const threat = dOn || g.stalkers.some(e => e.ai && (e.ai.st === 'alert') && e.z - p.z < 25) || (g.moths || []).some(m => m.ph === 'dive') || (g.fronts || []).length || (g.rings||[]).length;
      if (!threat) { M.quietStreak += dt; M.longestQuiet = Math.max(M.longestQuiet, M.quietStreak); } else M.quietStreak = 0;
      g.__realStep(dt);
    }
    M.outcome = g.state === 'clear' ? 'CLEAR' : g.state === 'dying' ? (g.endReason || 'died') : g.state;
    M.endReason = g.endReason || g.crashReason;
    M.cleared = !!(g.stageClear || g.cleared || (g.endReason === 'clear') || (g.endReason === 'win'));
    M.time = +g.time.toFixed(1); M.dist = Math.round(g.distance); M.len = g.stage && g.stage.length;
    M.energy = Math.round(g.energyTotal || 0); M.bossHp = g.boss ? g.boss.hp : null; const kd = g.boss && g.boss.duel; if (kd || M.sweeps) M.duel = kd ? kd.stats : M.duelStats; M.bossT = +(M.bossT||0).toFixed(1); M.orbs = g.orbCount;
    for (const k in M.gl) M.gl[k] = +M.gl[k].toFixed(1);
    M.dangerT = +M.dangerT.toFixed(1); M.longestQuiet = +M.longestQuiet.toFixed(1); M.statusT = +M.statusT.toFixed(1);
    M.banners = M.banners.map(b => b[1]).filter(b => b !== 'DAWNBREAK UNLOCKED').slice(0, 40);
    window.setTimeout = realST;
    g.collide = oc; g.capture = ocap; g.crash = ocr; g.ui.banner = ob;
    return M;
  };
})();
