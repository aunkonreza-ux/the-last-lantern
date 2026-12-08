// A light procedural animation layer on top of the baked clips (all our characters share one
// 24-bone rig). After the mixer poses the skeleton, this adds lean, twist, head stabilisation,
// landing weight, stumble and hit variety, attack wind-ups and boss telegraphs. It never moves
// the character itself: gameplay movement stays exactly as it was.
import * as THREE from 'three';

const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
const _e = new THREE.Euler(); const _qp = new THREE.Quaternion(), _qr = new THREE.Quaternion(), _q = new THREE.Quaternion(), _ax = new THREE.Vector3(), _v = new THREE.Vector3();
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const ease = (k) => k * k * (3 - 2 * k);
// 0 -> 1 -> 0 over a timer that counts down from len (quick attack, slower release)
const env = (t, len, att = 0.25) => { if (!(t > 0)) return 0; const u = 1 - t / len; return u < att ? ease(u / att) : ease(1 - (u - att) / (1 - att)); };

// rotate a bone about an axis given in the character's own space (x right, y up, z back)
function rot(bone, rootQinv, axis, ang) {
  if (!bone || !ang) return;
  bone.parent.getWorldQuaternion(_qp); _qp.premultiply(rootQinv);
  _ax.copy(axis).applyQuaternion(_qp.invert());
  _q.setFromAxisAngle(_ax, ang); bone.quaternion.premultiply(_q);
}
const BONES = ['Hips', 'Spine', 'Spine01', 'Spine02', 'neck', 'Head', 'LeftShoulder', 'RightShoulder', 'LeftArm', 'RightArm', 'LeftForeArm', 'RightForeArm', 'LeftUpLeg', 'RightUpLeg', 'LeftLeg', 'RightLeg', 'LeftFoot', 'RightFoot'];
export function findBones(inner) {
  const b = {}; inner.traverse((o) => { if (o.isBone && BONES.includes(o.name) && !b[o.name]) b[o.name] = o; });
  return b;
}

// how fast the feet travel along the ground in the run clip at normal playback (m/s), per model
const STRIDE = {};
export function measureStride(ch, key) {
  if (STRIDE[key] != null) return STRIDE[key];
  const a = ch.actions && ch.actions.run; const B = findBones(ch.inner); const foot = B.LeftFoot;
  if (!a || !foot) return (STRIDE[key] = 0);
  const T = a.getClip().duration; const n = 48; const pts = [];
  a.reset(); a.setLoop(THREE.LoopRepeat, Infinity); a.timeScale = 1; a.setEffectiveWeight(1); a.play();
  for (let i = 0; i <= n; i++) { ch.mixer.setTime(T * i / n); ch.root.updateMatrixWorld(true); foot.getWorldPosition(_v); ch.root.worldToLocal(_v); pts.push(_v.clone()); }
  a.stop();
  const minY = Math.min(...pts.map((p) => p.y)); const vs = [];
  for (let i = 0; i < n; i++) if (pts[i].y < minY + 0.05 && pts[i + 1].y < minY + 0.05) { const v = (pts[i + 1].z - pts[i].z) / (T / n); if (v > 0) vs.push(v); }
  STRIDE[key] = vs.length ? vs.reduce((s, v) => s + v, 0) / vs.length : 0;
  return STRIDE[key];
}


// three.js only rewrites a bone when the clip's value changes. A bone whose track is constant (this rig's
// Spine) is written once and then left alone, so offsets we add would pile up frame after frame and fold the
// body over. Each frame, a bone the mixer did not rewrite is put back to its clean pose before we add ours.
function poseBegin(self) {
  const B = self.B; const P = self._pose || (self._pose = {});
  for (const n in B) { const b = B[n], r = P[n];
    if (r && b.quaternion.equals(r.out)) b.quaternion.copy(r.base);
    if (r && b.position.equals(r.outP)) b.position.copy(r.baseP);
    if (!r) P[n] = { base: b.quaternion.clone(), out: new THREE.Quaternion(), baseP: b.position.clone(), outP: new THREE.Vector3() };
    else { r.base.copy(b.quaternion); r.baseP.copy(b.position); } }
}
function poseEnd(self) { const B = self.B; const P = self._pose; for (const n in B) { P[n].out.copy(B[n].quaternion); P[n].outP.copy(B[n].position); } }

// ---------------- the hero ----------------
export class HeroAnimator {
  constructor(ch, key) {
    this.ch = ch; this.B = findBones(ch.inner); this.ok = !!(this.B.Spine && this.B.Head);
    this.stride = this.ok ? measureStride(ch, key) : 0;
    this.t = 0; this.lean = 0; this.pitch = 0; this.twist = 0; this.prevSpeed = 0; this.acc = 0;
    this.T = {}; // event timers
    this.hit = null; this.strikeSide = 1; this.rootQinv = new THREE.Quaternion();
  }
  hipUnit() { // metres per unit of the hips' parent space
    if (this._hu) return this._hu; const r = new THREE.Vector3(), w = new THREE.Vector3();
    this.ch.root.getWorldScale(r); this.B.Hips.parent.getWorldScale(w); return (this._hu = Math.max(1e-4, w.y / Math.max(1e-4, r.y)));
  }
  event(kind, data = {}) {
    const T = this.T;
    if (kind === 'land') T.land = 0.26 * clamp(data.v / 9, 0.5, 1.2), this.landK = clamp(data.v / 9, 0.4, 1.1);
    else if (kind === 'jump') T.take = 0.22;
    else if (kind === 'stumble') { this.hit = data.kind || ['slip', 'front', 'side'][Math.floor(Math.random() * 3)]; this.hitSide = data.side || (Math.random() < 0.5 ? -1 : 1); T.hit = this.hit === 'slip' ? 0.75 : 0.6; T.hitLen = T.hit; }
    else if (kind === 'knock') { this.hit = 'knock'; T.hit = data.len || 1.0; T.hitLen = T.hit; }
    else if (kind === 'strike') { this.strikeSide = data.step === 2 ? -1 : 1; T.strike = 0.28; this.strikeFin = !!data.fin; }
    else if (kind === 'heavy') { T.heavy = 0.5; }
    else if (kind === 'burst') T.burst = 0.6;
    else if (kind === 'dawn') T.dawn = 1.1;
    else if (kind === 'roll') { T.roll = 0.5; this.rollDir = data.dir || 1; }
    else if (kind === 'caught') T.caught = 1.6;
  }
  // st: { dt, speed, vx, airborne, vy, dash, hold (0..1 heavy charge), turn (-1..1 upcoming corner), stumble, knock, mode }
  update(st) { if (!this.ok) return; poseBegin(this); this.pose(st); poseEnd(this); }
  pose(st) {
    const dt = st.dt; const B = this.B; const T = this.T; this.t += dt;
    for (const k in T) if (T[k] > 0 && k !== 'hitLen') T[k] -= dt;
    const run = this.ch.actions.run;
    // feet keep pace with the ground: the run cycle follows the real speed
    // (measured in game: the clip's planted foot matches the ground best at ~1.1x the raw clip estimate)
    // Above the fastest believable cadence the legs reach further instead of cycling faster.
    let reach = 1;
    if (run && this.stride > 0 && st.mode !== 'idle') {
      const eff = st.speed / (this.stride * 1.1);
      run.timeScale = clamp(eff, 0.55, 2.2) / (st.gsc || 1);
      reach = st.airborne ? 1 : 1 + (clamp(eff / 2.2, 1, 1.75) - 1) * clamp(run.getEffectiveWeight(), 0, 1);
    }
    this.reach = (this.reach || 1) + (reach - (this.reach || 1)) * (1 - Math.exp(-dt * 6));
    if (!this.avg) this.avg = [];
    [B.LeftUpLeg, B.RightUpLeg, B.LeftLeg, B.RightLeg].forEach((b, i) => {
      if (!b) return; const a = this.avg[i] || (this.avg[i] = b.quaternion.clone());
      a.slerp(b.quaternion, 1 - Math.exp(-dt * 2.5)); // the leg's average pose over a few strides
      const r = i < 2 ? this.reach : 1 + (this.reach - 1) * 0.5; // thighs swing wider, knees a little
      if (r > 1.001) { _q.copy(a).slerp(b.quaternion, r); b.quaternion.copy(_q); }
    });
    const root = this.ch.root; root.updateMatrixWorld(true); root.getWorldQuaternion(this.rootQinv); this.rootQinv.invert(); const Q = this.rootQinv;
    const k = 1 - Math.exp(-dt * 8);
    if (st.mode === 'idle') {
      const br = Math.sin(this.t * 1.6);
      rot(B.Spine01, Q, X, br * 0.025); rot(B.LeftShoulder, Q, Z, br * 0.02); rot(B.RightShoulder, Q, Z, -br * 0.02);
      rot(B.Head, Q, Y, Math.sin(this.t * 0.37) * 0.12); rot(B.Head, Q, X, Math.sin(this.t * 0.53) * 0.04);
      return;
    }
    // acceleration leans the body forward, braking straightens it
    const acc = (st.speed - this.prevSpeed) / Math.max(1e-3, dt); this.prevSpeed = st.speed;
    this.acc += (clamp(acc, -20, 30) - this.acc) * (1 - Math.exp(-dt * 4));
    const wantPitch = clamp(this.acc * 0.006, -0.06, 0.12) + (st.dash ? 0.32 : 0) + clamp((st.speed - 10) * 0.01, 0, 0.08);
    this.pitch += (wantPitch - this.pitch) * k;
    // leaning into sideways movement and into corners; shoulders twist toward the turn before it happens
    const wantLean = clamp(st.vx * 0.045, -0.2, 0.2) + st.turn * 0.16; // turn: +1 = a right turn is coming
    this.lean += (wantLean - this.lean) * k;
    this.twist += (-st.turn * 0.32 - this.twist) * (1 - Math.exp(-dt * 5));
    let pitch = this.pitch, lean = this.lean, twist = this.twist, head = 0, armOut = 0, armBack = 0, hips = 0, legBack = 0;
    // jump: a stretch on take-off, a tuck in the air, weight on landing
    if (T.take > 0) pitch -= env(T.take, 0.22, 0.3) * 0.18;
    if (st.airborne) { pitch += clamp(-st.vy * 0.015, -0.08, 0.12); armOut += 0.18; }
    if (T.land > 0) { const e = env(T.land, 0.26, 0.2) * (this.landK || 1); pitch += e * 0.32; hips -= e * 0.1; armOut += e * 0.25; }
    // dash: driven forward, arms swept back
    if (st.dash) armBack += 0.55;
    // stumbles: each one looks different, then the body recovers in stages
    if (T.hit > 0 && this.hit) {
      const len = T.hitLen || 0.6; const u = 1 - T.hit / len; const e = env(T.hit, len, 0.18);
      const flail = Math.sin(u * 22) * (1 - u);
      if (this.hit === 'slip') { pitch += e * 0.42; legBack += e * 0.75; armOut += e * 0.6 + flail * 0.25; head -= e * 0.2; }
      else if (this.hit === 'front') { pitch -= e * 0.38; armOut += e * 0.45; armBack -= e * 0.5; head -= e * 0.25; }
      else if (this.hit === 'side') { lean += -this.hitSide * e * 0.5; twist += this.hitSide * e * 0.35; armOut += e * 0.5 + flail * 0.2; head += this.hitSide * e * 0.3; }
      else if (this.hit === 'knock') { pitch += e * 0.55; armBack -= e * 0.9; hips -= e * 0.15; legBack += e * 0.4; }
    }
    // strikes: light swings twist the shoulders; heavy one coils (while held) then unwinds hard
    if (T.strike > 0) { const e = env(T.strike, 0.28, 0.35); twist += this.strikeSide * e * (this.strikeFin ? 0.7 : 0.45); pitch += e * 0.12; }
    if (st.hold > 0) { const h = ease(clamp(st.hold, 0, 1)); twist -= h * 0.6; pitch += h * 0.15; hips -= h * 0.08; armOut += h * 0.3; }
    if (T.heavy > 0) { const e = env(T.heavy, 0.5, 0.15); twist += e * 0.9; pitch += e * 0.35; hips -= e * 0.1; }
    if (T.burst > 0) { const e = env(T.burst, 0.6, 0.3); armOut += e * 1.1; pitch -= e * 0.25; head -= e * 0.25; }
    if (T.dawn > 0) { const e = env(T.dawn, 1.1, 0.4); armOut += e * 1.3; pitch -= e * 0.35; head -= e * 0.35; }
    if (T.caught > 0) { const e = env(T.caught, 1.6, 0.25); pitch -= e * 0.4; armOut += e * 0.6; head -= e * 0.35; }
    // apply: hips, spine chain (split so it bends instead of hinging), arms, legs, and a head that stays level
    if (B.Hips && hips) B.Hips.position.y += hips / this.hipUnit();
    for (const [b, w] of [[B.Spine, 0.3], [B.Spine01, 0.35], [B.Spine02, 0.35]]) { rot(b, Q, X, -pitch * w); rot(b, Q, Z, -lean * w); rot(b, Q, Y, twist * w); }
    rot(B.LeftArm, Q, Z, -armOut); rot(B.RightArm, Q, Z, armOut);
    rot(B.LeftArm, Q, X, -armBack); rot(B.RightArm, Q, X, -armBack);
    if (legBack) rot(B.LeftUpLeg, Q, X, -legBack);
    // head stabilisation: counter most of the body's lean and twist, look where you are going
    rot(B.Head, Q, Z, lean * 0.7 + (st.rootLean || 0) * 0.6); rot(B.Head, Q, Y, -twist * 0.6 - st.turn * 0.25); rot(B.Head, Q, X, pitch * 0.5 + head);
  }
}

// ---------------- bosses (same rig, bigger and heavier) ----------------
export class BossAnimator {
  constructor(ch) { this.ch = ch; this.B = findBones(ch.inner); this.ok = !!(this.B.Spine && this.B.Head); this.t = 0; this.T = {}; this.rootQinv = new THREE.Quaternion(); this.look = 0; }
  event(kind, data = {}) {
    if (kind === 'hit') { this.T.hit = data.heavy ? 0.7 : 0.3; this.T.hitLen = this.T.hit; this.hitK = data.heavy ? 1 : 0.4; }
    else if (kind === 'slam') this.T.slam = 0.55;
  }
  // st: { dt, tele (0..1 wind-up before a slam), rage (0..1), lookX (target x - boss x), moving }
  update(st) { if (!this.ok) return; poseBegin(this); this.pose(st); poseEnd(this); }
  pose(st) {
    const dt = st.dt; const B = this.B; const T = this.T; this.t += dt;
    for (const k in T) if (T[k] > 0 && k !== 'hitLen') T[k] -= dt;
    const root = this.ch.root; root.updateMatrixWorld(true); root.getWorldQuaternion(this.rootQinv); this.rootQinv.invert(); const Q = this.rootQinv;
    const rage = st.rage || 0; const br = Math.sin(this.t * (1.4 + rage * 1.6));
    let pitch = br * 0.04 + rage * 0.12, arms = br * 0.04, head = 0;
    // telegraph: rears up and lifts its arms before the slam lands, then drives down through it
    const tele = ease(clamp(st.tele || 0, 0, 1)); pitch -= tele * 0.85; arms += tele * 1.6; head -= tele * 0.35;
    if (T.slam > 0) { const e = env(T.slam, 0.55, 0.2); pitch += e * 0.6; arms -= e * 0.4; head += e * 0.25; }
    if (T.hit > 0) { const len = T.hitLen || 0.3; const e = env(T.hit, len, 0.15) * (this.hitK || 1); pitch -= e * 0.4; head -= e * 0.35; arms += e * 0.3; }
    this.look += (clamp(Math.atan2(st.lookX || 0, 10), -0.6, 0.6) - this.look) * (1 - Math.exp(-dt * 3));
    for (const [b, w] of [[B.Spine, 0.3], [B.Spine01, 0.35], [B.Spine02, 0.35]]) rot(b, Q, X, -pitch * w);
    rot(B.LeftArm, Q, Z, -arms); rot(B.RightArm, Q, Z, arms);
    rot(B.Head, Q, Y, this.look + Math.sin(this.t * 0.7) * 0.08); rot(B.Head, Q, X, head);
  }
}

// ---------------- hero look: readable at any glow level ----------------
// keeps the art; adds a soft warm rim, a floor so dark cloth never turns black, and a lantern charm + scarf
export function heroMaterials(root, rimColor) {
  const rim = { value: new THREE.Color(rimColor || 0xffc890) };
  root.traverse((o) => {
    if (!o.isMesh || o.userData.isOutline || !o.material || !(o.material.isMeshToonMaterial || o.material.isMeshStandardMaterial || o.material.isMeshLambertMaterial)) return;
    const m = o.material.clone(); m.userData.heroLook = true;
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uHeroRim = rim;
      sh.fragmentShader = 'uniform vec3 uHeroRim;\n' + sh.fragmentShader.replace('#include <opaque_fragment>',
        'float hRim = 1.0 - max(dot(normal, normalize(vViewPosition)), 0.0);\n' +
        'outgoingLight = max(outgoingLight, diffuseColor.rgb * 0.30);\n' +           // never darker than 30% of its own colour
        'outgoingLight += uHeroRim * smoothstep(0.45, 0.95, hRim) * 0.75;\n' +        // soft edge light separates it from the ground
        '#include <opaque_fragment>');
    };
    m.customProgramCacheKey = () => 'heroLook';
    o.material = m;
  });
  return rim;
}
// geometries are made once per size and reused by every run (no GPU memory growth)
const GEO = new Map();
function geo(key, make) { if (!GEO.has(key)) { const g = make(); g.userData.shared = true; GEO.set(key, g); } return GEO.get(key); }
function ribbonGeo(len, w) { return geo('rib' + len.toFixed(5) + w.toFixed(5), () => { const g = new THREE.PlaneGeometry(w, len, 1, 4); g.translate(0, -len / 2, 0); return g; }); }
export function heroDress(ch, { accent = 0xc8324a, lantern = 0xffc070 } = {}) {
  const B = findBones(ch.inner); const out = { scarf: [], charm: null, light: null };
  if (!B.neck || !B.Hips) return out;
  // bones live inside the scaled model: build in metres, divide by the bone space's scale
  ch.root.updateMatrixWorld(true); const r = new THREE.Vector3(), w = new THREE.Vector3(); ch.root.getWorldScale(r); B.neck.getWorldScale(w); const s = Math.max(1e-4, w.x / Math.max(1e-4, r.x));
  const wh = new THREE.Vector3(); B.Hips.getWorldScale(wh); const sh = Math.max(1e-4, wh.x / Math.max(1e-4, r.x));
  const mat = new THREE.MeshToonMaterial({ color: accent, side: THREE.DoubleSide });
  // scarf: two tails from the back of the neck, each a short chain that trails and swings
  for (const side of [-1, 1]) {
    const chain = []; const base = new THREE.Group(); B.neck.add(base); // base: lined up with the body each frame
    let parent = new THREE.Group(); parent.position.set(side * 0.05 / s, -0.03 / s, 0.09 / s); base.add(parent);
    for (let i = 0; i < 3; i++) {
      const seg = new THREE.Mesh(ribbonGeo(0.2 / s, 0.09 / s), mat); seg.position.y = i ? -0.2 / s : 0; parent.add(seg); chain.push(seg); parent = seg;
    }
    out.scarf.push({ base, chain, side, vx: 0, ax: 0 });
  }
  // a small paper lantern on the hip: the warm light that keeps the hero readable on dark streets
  const anchor = new THREE.Group(); B.Hips.add(anchor); const charm = new THREE.Group(); charm.position.set(-0.17 / sh, -0.02 / sh, 0.04 / sh); anchor.add(charm);
  const paper = new THREE.Mesh(geo('pap' + sh.toFixed(5), () => new THREE.SphereGeometry(0.075 / sh, 10, 8)), new THREE.MeshBasicMaterial({ color: lantern })); paper.scale.y = 1.25; paper.position.y = -0.12 / sh; charm.add(paper);
  const cap = new THREE.Mesh(geo('cap' + sh.toFixed(5), () => new THREE.CylinderGeometry(0.04 / sh, 0.05 / sh, 0.025 / sh, 8)), new THREE.MeshToonMaterial({ color: 0x2a1a12 })); cap.position.y = -0.03 / sh; charm.add(cap);
  const light = new THREE.PointLight(lantern, 0.55, 3.2, 0); // gentle, even pool: lifts the hero and the ground at their feet
  light.position.y = -0.12 / sh; charm.add(light);
  out.anchor = anchor; out.charm = charm; out.paper = paper; out.light = light; out.root = ch.root; out.neck = B.neck; out.hips = B.Hips;
  return out;
}
// secondary motion: tails trail behind with speed and swing with sideways moves; the charm swings like a pendulum
const _wq = new THREE.Quaternion(), _rq = new THREE.Quaternion();
// keep an attachment's axes lined up with the character (x right, y up, z back), whatever the bone's own axes are
function alignToRoot(obj, bone, root) { bone.getWorldQuaternion(_wq); root.getWorldQuaternion(_rq); obj.quaternion.copy(_wq.invert().multiply(_rq)); }
export function heroDressUpdate(d, st) {
  if (!d) return; const dt = st.dt; const t = st.time;
  if (d.root) { for (const s of d.scarf) alignToRoot(s.base, d.neck, d.root); if (d.anchor) alignToRoot(d.anchor, d.hips, d.root); }
  for (const s of d.scarf) {
    const trail = clamp(0.35 + st.speed * 0.06, 0.3, 1.35); // radians back from hanging
    s.ax += ((-st.vx * 0.05) - s.ax) * (1 - Math.exp(-dt * 5));
    for (let i = 0; i < s.chain.length; i++) {
      const seg = s.chain[i]; const ph = t * (9 + st.speed * 0.4) - i * 1.1 + s.side;
      seg.rotation.x = -((i === 0 ? trail : 0.12) + Math.sin(ph) * (0.06 + st.speed * 0.006)); // negative = trails back
      seg.rotation.z = s.ax * (i + 1) * 0.5 + s.side * 0.08;
    }
  }
  if (d.charm) { _e.set(-(clamp(0.15 + st.speed * 0.02, 0, 0.5) + Math.sin(t * 7) * 0.12), 0, clamp(-st.vx * 0.05, -0.4, 0.4)); d.charm.quaternion.setFromEuler(_e); }
  if (d.light) d.light.intensity = 0.55 + Math.sin(t * 13) * 0.03 + Math.sin(t * 5.3) * 0.03;
}
