// Explore mode (Stage 1 prototype): walk Festival Streets in third person, talk to people, light
// the lantern puzzle, open the shrine, and start the chapter 1 chase from the north gate.
// It owns its own THREE.Scene, so the runner's world is never touched.
import * as THREE from 'three';
import { tex, models, makeCharacter, cloneStatic, toonMaterial } from '../assets.js';
import { GLOW } from '../world.js';
import { save, persist } from '../save.js';
import { audio } from '../audio.js';
import { makeBody, stepBody, stickToWorld } from './controller.js';
import { clearCamera } from './collide.js';
import { FESTIVAL, LINES, ART, PROPS, STEALTH } from './festival.js';
import { makeHollow, stepHollow, calm, inLight, stealthDiff, HOLLOW } from './stealth.js';

const $ = (s) => document.querySelector(s);
const CAM = { dist: 6, height: 2.9, look: 1.25, follow: 1.6, dragIdle: 1.5 };

export function districtState(id = FESTIVAL.id) {
  const d = save.data.districts || (save.data.districts = {});
  const s = d[id] || (d[id] = {});
  s.lit = s.lit || []; s.talked = s.talked || {};
  for (const k of ['shrine', 'memory', 'chase', 'restored']) s[k] = !!s[k];
  return s;
}

export class ExploreMode {
  constructor(camera, ui, hooks) {
    this.camera = camera; this.ui = ui; this.hooks = hooks; this.D = FESTIVAL;
    this.scene = null; this.active = false;
    this.stick = { x: 0, y: 0 }; this.keys = new Set(); this.yaw = 0; this.dragAt = -99; this.time = 0;
    this.dialog = null; this.near = null; this.events = []; this.extras = []; this.hollows = null; this.heat = 0;
    this.wireInput();
  }

  // ---------- art ----------
  // what to download before the first build; main.js filters it by the files the build shipped
  artList() {
    const l = [];
    for (const [name, file] of Object.entries(ART.tex)) if (!tex[name]) l.push({ kind: 'tex', name, file });
    for (const [name, file] of Object.entries(ART.models)) if (!models[name]) l.push({ kind: 'model', name, file });
    return l;
  }
  // a static art prop, scaled to a height and then down (never up) to fit a footprint
  prop(name, x, z, { h = 2, w = 0, d = 0, facing = 0, outline = 0.012 } = {}) {
    const p = cloneStatic(name, { height: h, outline }); if (!p) return null;
    const sz = p.userData.size, sw = facing % Math.PI ? sz.z : sz.x, sd = facing % Math.PI ? sz.x : sz.z;
    const k = Math.min(1, w ? w / sw : 1, d ? d / sd : 1); p.scale.setScalar(k);
    p.position.set(x, 0, z); p.rotation.y = facing; this.scene.add(p); return p;
  }
  // a picture on a building face; facing is the direction it looks
  panel(name, x, y, z, w, h, facing) {
    const t = tex[name]; if (!t) return null;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), toonMaterial({ map: t, color: 0xffffff, rimStrength: 0 }));
    m.position.set(x, y, z); m.rotation.y = facing; this.scene.add(m); return m;
  }

  // ---------- building ----------
  build() {
    const D = this.D, sc = this.scene = new THREE.Scene();
    sc.fog = new THREE.Fog(D.fog, D.fogNear, D.fogFar); sc.background = new THREE.Color(D.fog);
    this.hemi = new THREE.HemisphereLight(D.ambient, 0x241834, 1.25); sc.add(this.hemi);
    this.sun = new THREE.DirectionalLight(D.sun, 1.4); this.sun.position.set(-8, 14, -6); sc.add(this.sun);
    const B = D.bounds, W = B.maxX - B.minX, L = B.maxZ - B.minZ, cx = (B.minX + B.maxX) / 2, cz = (B.minZ + B.maxZ) / 2;
    // sky: a cylinder around the district
    const skyT = tex[D.sky];
    const sky = new THREE.Mesh(new THREE.CylinderGeometry(90, 90, 70, 40, 1, true), new THREE.MeshBasicMaterial({ map: skyT || null, color: skyT ? 0xffffff : D.fog, side: THREE.BackSide, fog: false, depthWrite: false }));
    sky.position.set(cx, 20, cz); sky.renderOrder = -10; sc.add(sky);
    // ground
    const gT = tex[D.ground] && tex[D.ground].clone(); if (gT) { gT.wrapS = gT.wrapT = THREE.RepeatWrapping; gT.repeat.set(W / 8, L / 8); gT.needsUpdate = true; }
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(W + 40, L + 40), toonMaterial({ map: gT || null, color: gT ? 0xffffff : 0x445066, rimStrength: 0 }));
    ground.rotation.x = -Math.PI / 2; ground.position.set(cx, 0, cz); sc.add(ground);
    // buildings, walls, stalls
    const rep = (t) => { if (!t) return null; t = t.clone(); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.needsUpdate = true; return t; };
    // machiya fronts are one picture per storey pair, so they tile across but stretch up; the old facade tiles both ways
    const machiya = rep(tex.mk_machiya), wT = machiya || rep(tex[D.wall]), sT = rep(tex.mk_stone);
    const wallMat = toonMaterial({ map: wT || null, color: wT ? 0xffffff : 0x6a5070 }); wallMat.userData.tile = machiya ? [5, 0] : [6, 6];
    const roofMat = toonMaterial({ color: D.roof }), woodMat = toonMaterial({ color: 0x6b4a32 });
    const stoneMat = toonMaterial({ map: sT || null, color: sT ? 0xffffff : 0x5a4a62 }); stoneMat.userData.tile = [3, 0];
    const art = (n) => !!models[n];
    this.artProps = {};
    for (const b of D.solids) {
      const hide = (b.stall && art('mk_stall')) || (b.altar && art('mk_hokora')) || (b.clock && art('mk_clock'));
      const m = this.addSolid(b, b.stall || b.altar || b.wall || b.clock ? (b.wall || b.altar ? stoneMat : woodMat) : wallMat, roofMat, hide);
      if (hide) m.visible = false;
    }
    // art props over the greybox boxes they replace (the boxes still collide)
    for (const b of D.solids) {
      const cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2, w = b.maxX - b.minX, d = b.maxZ - b.minZ;
      if (b.stall) this.prop('mk_stall', cx, cz, { h: 3, w: w + 0.4, d: d + 1 });
      else if (b.altar) this.prop('mk_hokora', cx, cz, { h: 2.6, w: w + 0.4, d: d + 1.2 });
      else if (b.clock) this.artProps.clock = this.prop('mk_clock', cx, cz, { h: 4.8 });
    }
    const T = PROPS.torii; this.prop('mk_torii', T.x, T.z, { h: T.h, w: T.w + 0.6 });
    const Wl = PROPS.well; this.artProps.well = this.prop('mk_well', Wl.x, Wl.z, { h: Wl.h, w: Wl.r * 2.4, d: Wl.r * 2.4, facing: Wl.facing });
    for (const [x, z, f] of PROPS.posts) this.prop('mk_post', x, z, { h: 2.7, facing: f, outline: 0 });
    for (const [m, x, z, h, f] of PROPS.dressing) this.prop(m, x, z, { h, facing: f, outline: 0 }); // small set dressing skips the outline pass to save triangles
    this.extras = models.mk_villager ? PROPS.extras.map((e, i) => {
      const c = makeCharacter('mk_villager', { height: 1.6, faceFlip: false });
      if (c.mixer && !c.has('idle')) { const first = Object.values(c.actions)[0]; if (first) c.actions.idle = first; }
      c.root.position.set(e.x, 0, e.z); c.root.rotation.y = e.facing; c.loopName = 'idle'; c.play('idle', 0);
      if (c.mixer) c.mixer.setTime(i * 1.3); // not in step with each other
      sc.add(c.root); return c;
    }) : [];
    // the mural and the workshop front are pictures on their buildings
    for (const b of D.solids) {
      const cz = (b.minZ + b.maxZ) / 2, d = b.maxZ - b.minZ;
      if (b.mural) this.panel('mk_mural', b.maxX + 0.02, 3.4, cz, Math.min(d - 0.6, 9), Math.min(d - 0.6, 9) * 0.56, Math.PI / 2);
      if (b.workshop) this.panel('mk_workshop', b.minX - 0.02, 3.3, cz, d - 1.2, Math.min(b.h - 1, d - 1.2), -Math.PI / 2);
    }
    this.gateMesh = this.addSolid(D.gate, toonMaterial({ color: 0x9a2a2a }), null);
    // lantern props along the walls and crates by the stalls
    for (const [x, z] of [[-13.6, -12], [13.6, -14], [-13.6, 8], [13.6, 11], [-3.6, -24], [3.6, -26]]) { const l = cloneStatic('lantern', { height: 1.1 }); if (l) { l.position.set(x, 2.6, z); sc.add(l); } }
    for (const [x, z, r] of [[-9.8, -2, 0.3], [9.8, 5, -0.4], [-4.2, 5.6, 1.1], [12, -20.5, 0]]) { const c = cloneStatic('crates', { height: 1.1 }); if (c) { c.position.set(x, 0, z); c.rotation.y = r; sc.add(c); } }
    // the three puzzle lanterns: a post, a paper shade and a light
    this.lanternObjs = D.lanterns.map((L0) => {
      const g = new THREE.Group(); g.position.set(L0.x, 0, L0.z);
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 2.2, 8), woodMat); post.position.y = 1.1; g.add(post);
      const shade = new THREE.Mesh(new THREE.SphereGeometry(0.32, 14, 10), new THREE.MeshBasicMaterial({ color: 0x3a3040 })); shade.position.y = 2.35; shade.scale.y = 1.25; g.add(shade);
      const light = new THREE.PointLight(L0.color, 0, 9, 1.6); light.position.y = 2.3; g.add(light);
      sc.add(g); return { def: L0, shade, light };
    });
    // the clock face
    const cv = document.createElement('canvas'); cv.width = 128; cv.height = 64; this.clockCanvas = cv;
    this.clockTex = new THREE.CanvasTexture(cv);
    const face = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.7), new THREE.MeshBasicMaterial({ map: this.clockTex, fog: false }));
    // with the clock model the time shows on a plate under its face; the greybox post wears it on top
    if (this.artProps.clock) { face.scale.setScalar(0.5); face.position.set(0, 2.05, -7.62); } else face.position.set(0, 4.2, -7.58);
    sc.add(face);
    // a warm pool of light under the memory and a beacon at the chase gate
    this.memGlow = new THREE.PointLight(0xfff2c0, 0, 6, 1.5); this.memGlow.position.set(-16, 1.4, -30); sc.add(this.memGlow);
    this.memSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: GLOW.warm, color: 0xfff2c0, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.memSprite.position.set(-16, 1.5, -30.2); this.memSprite.scale.setScalar(1.6); sc.add(this.memSprite);
    const beacon = new THREE.PointLight(0xd8f6ff, 2.2, 14, 1.4); beacon.position.set(0, 2.5, -32); sc.add(beacon); this.beacon = beacon;
    // characters
    this.hero = makeCharacter('suzu', { height: 1.6, outline: 0.02, fallbackColor: 0xff5a4a });
    this.hero.loopName = 'idle'; this.hero.play('idle', 0); sc.add(this.hero.root);
    this.npcs = D.npcs.map((n) => {
      const c = makeCharacter(n.model && models[n.model] ? n.model : '__none__', { height: n.model === 'mk_fuyu' ? 1.66 : 1.72, fallbackColor: n.color, faceFlip: !/^mk_/.test(n.model || '') });
      // generated characters carry one idle clip under their own name
      if (c.mixer && !c.has('idle')) { const first = Object.values(c.actions)[0]; if (first) c.actions.idle = first; }
      c.root.position.set(n.x, 0, n.z); c.root.rotation.y = n.facing; c.loopName = 'idle'; c.play('idle', 0); sc.add(c.root);
      return { def: n, ch: c };
    });
    this.boxes = D.solids.map((b) => ({ minX: b.minX, maxX: b.maxX, minZ: b.minZ, maxZ: b.maxZ }));
    for (const n of D.npcs) this.boxes.push({ minX: n.x - 0.35, maxX: n.x + 0.35, minZ: n.z - 0.35, maxZ: n.z + 0.35 });
    if (this.artProps.well) this.boxes.push({ minX: Wl.x - Wl.r, maxX: Wl.x + Wl.r, minZ: Wl.z - Wl.r, maxZ: Wl.z + Wl.r });
    for (const [m, x, z, , , r] of PROPS.dressing) if (models[m] && r) this.boxes.push({ minX: x - r, maxX: x + r, minZ: z - r, maxZ: z + r });
    for (const e of this.extras.length ? PROPS.extras : []) this.boxes.push({ minX: e.x - 0.3, maxX: e.x + 0.3, minZ: e.z - 0.3, maxZ: e.z + 0.3 });
    for (const [x, z] of models.mk_post ? PROPS.posts : []) this.boxes.push({ minX: x - 0.2, maxX: x + 0.2, minZ: z - 0.2, maxZ: z + 0.2 });
    for (const [x, z] of STEALTH.cover) {
      this.boxes.push({ minX: x - 0.5, maxX: x + 0.5, minZ: z - 0.5, maxZ: z + 0.5 });
      const c = cloneStatic('crates', { height: 1.3, outline: 0 }); if (c) { c.position.set(x, 0, z); c.rotation.y = (x * 7) % 1.5; sc.add(c); }
      else { const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1.3, 1), woodMat); m.position.set(x, 0.65, z); sc.add(m); }
    }
    this.buildHollows();
    for (const L0 of D.lanterns) this.boxes.push({ minX: L0.x - 0.2, maxX: L0.x + 0.2, minZ: L0.z - 0.2, maxZ: L0.z + 0.2 });
  }
  // Hollow figures, their awareness eyes and their sight cones on the ground. Hidden until stealth starts.
  buildHollows() {
    const cone = new THREE.CircleGeometry(HOLLOW.range, 24, Math.PI / 2 - HOLLOW.fov, HOLLOW.fov * 2); cone.rotateX(-Math.PI / 2);
    this.hollowObjs = STEALTH.hollows.map(() => {
      const ch = makeCharacter('stalker', { height: 1.85, fallbackColor: 0x2a1a3a });
      ch.loopName = 'run'; ch.play('run', 0);
      const eye = new THREE.Sprite(new THREE.SpriteMaterial({ map: GLOW.warm, color: 0xffc040, transparent: true, opacity: 0.4, depthWrite: false, blending: THREE.AdditiveBlending }));
      eye.scale.setScalar(0.6); eye.position.y = 2.05; ch.root.add(eye);
      const fan = new THREE.Mesh(cone, new THREE.MeshBasicMaterial({ color: 0xffe070, transparent: true, opacity: 0.1, depthWrite: false }));
      fan.position.y = 0.04; fan.renderOrder = 2;
      ch.root.visible = fan.visible = false; this.scene.add(ch.root); this.scene.add(fan);
      return { ch, eye, fan };
    });
  }
  // Hikari's light won't show itself while a Hollow is onto you: lose them first
  get hunted() { return !!(this.hollows && this.hollows.some((h) => h.aw >= 0.3)); }
  get stealthOn() { const s = this.st; return !!(s.shrine && s.memory && !s.chase); }
  // start or stop the patrols to match the saved state
  syncStealth() {
    const on = this.stealthOn;
    if (on && !this.hollows) this.hollows = STEALTH.hollows.map(makeHollow);
    if (!on) this.hollows = null;
    for (const o of this.hollowObjs || []) o.ch.root.visible = o.fan.visible = on;
    const el = $('#ex-heat'); if (el) el.classList.toggle('on', on);
    if (!on) this.heat = 0;
  }
  caught(h) {
    const D = stealthDiff(save.data.difficulty);
    this.emit('caught'); audio.sfx('sfx_hiss', 0.6, 0.7);
    if (D.caught === 'nudge') {
      // Story: a scare and a push away, never a reset
      const dx = this.body.x - h.x, dz = this.body.z - h.z, d = Math.hypot(dx, dz) || 1;
      this.body.x += dx / d * 1.6; this.body.z += dz / d * 1.6; this.body.vx = this.body.vz = 0;
      calm(h); h.pause = 2.5;
      if (!this.st.nudged) { this.st.nudged = true; persist(); this.say(LINES.caughtStory); }
      return;
    }
    const C = STEALTH.checkpoint;
    this.body.x = C.x; this.body.z = C.z; this.body.facing = C.facing; this.body.vx = this.body.vz = 0; this.yaw = C.facing;
    this.hollows = STEALTH.hollows.map(makeHollow); this.heat = 0;
    this.st.caught = (this.st.caught || 0) + 1; persist();
    this.snapCamera(); this.say(LINES.caught);
  }
  updateHollows(dt) {
    if (!this.hollows) return;
    const D = stealthDiff(save.data.difficulty), b = this.body, s = this.st;
    const lights = s.shrine ? this.D.lanterns : this.D.lanterns.filter((L) => s.lit.includes(L.id));
    const player = { x: b.x, z: b.z, speed: b.speed, running: b.speed > 3.5, lit: inLight(b.x, b.z, lights) };
    const boxes = this.solidBoxes(); let heat = 0, hit = null;
    for (const h of this.hollows) {
      if (!this.dialog && stepHollow(h, player, boxes, this.D.bounds, D, dt) === 'caught' && !hit) hit = h;
      heat = Math.max(heat, h.aw);
    }
    this.heat += (heat - this.heat) * Math.min(1, dt * 6);
    this.hollows.forEach((h, i) => {
      const o = this.hollowObjs[i]; o.ch.root.position.set(h.x, 0, h.z); o.ch.root.rotation.y = h.facing;
      o.fan.position.set(h.x, 0.04, h.z); o.fan.rotation.y = h.facing;
      o.ch.play('run', 0.2, { speed: h.speed > 0.1 ? Math.max(0.35, Math.min(1.1, h.speed / 4.5)) : 0.15 }); o.ch.update(dt);
      const c = h.st === 'alert' ? 0xff3a3a : h.st === 'patrol' ? 0xffd27a : 0xffa030;
      o.eye.material.color.setHex(c); o.eye.material.opacity = 0.35 + h.aw * 0.65; o.fan.material.color.setHex(c); o.fan.material.opacity = 0.12 + h.aw * 0.16;
    });
    const bar = $('#ex-heat i'); if (bar) bar.style.width = Math.round(this.heat * 100) + '%';
    if (hit) this.caught(hit);
  }

  addSolid(b, mat, roofMat, bare = false) {
    const h = b.h || 3, w = b.maxX - b.minX, d = b.maxZ - b.minZ;
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), b.stall ? toonMaterial({ color: 0x6b4a32 }) : mat);
    // tile = [metres per repeat across, metres per repeat up]; 0 up means one picture over the full height
    if (mat.map) { const [tu, tv] = mat.userData.tile || [6, 6], uv = m.geometry.attributes.uv; for (let i = 0; i < uv.count; i++) { const face = Math.floor(i / 4); const sx = face < 2 ? d : w; uv.setXY(i, uv.getX(i) * Math.max(1, Math.round(sx / tu)), uv.getY(i) * (tv ? h / tv : 1)); } }
    m.position.set((b.minX + b.maxX) / 2, h / 2, (b.minZ + b.maxZ) / 2); this.scene.add(m);
    if (bare) return m;
    if (b.stall) { const cloth = new THREE.Mesh(new THREE.BoxGeometry(w + 0.6, 0.12, d + 0.8), toonMaterial({ color: b.stall })); cloth.position.set(m.position.x, h + 0.35, m.position.z); this.scene.add(cloth); }
    else if (roofMat && h > 5) { const roof = new THREE.Mesh(new THREE.BoxGeometry(w + 0.8, 0.5, d + 0.8), roofMat); roof.position.set(m.position.x, h + 0.25, m.position.z); this.scene.add(roof); }
    return m;
  }

  // ---------- state ----------
  get st() { return districtState(this.D.id); }
  solidBoxes() { return this.st.shrine ? this.boxes : [...this.boxes, this.D.gate]; }
  applyState() {
    const s = this.st, D = this.D;
    this.gateMesh.visible = !s.shrine;
    for (const o of this.lanternObjs) { const on = s.lit.includes(o.def.id) || s.shrine; o.light.intensity = on ? 3 : 0; o.shade.material.color.set(on ? o.def.color : 0x3a3040); }
    this.memGlow.intensity = s.shrine && !s.memory ? 2.4 : 0;
    this.memSprite.visible = s.shrine && !s.memory;
    const g = this.clockCanvas.getContext('2d'); g.fillStyle = '#1a1030'; g.fillRect(0, 0, 128, 64); g.fillStyle = s.restored ? '#ffd27a' : '#d8f6ff'; g.font = 'bold 40px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(s.restored ? '6:18' : '6:17', 64, 34); this.clockTex.needsUpdate = true;
    this.scene.fog.color.set(s.restored ? 0x8a5a6a : D.fog); this.scene.background.set(s.restored ? 0x8a5a6a : D.fog);
    this.hemi.intensity = s.restored ? 1.6 : 1.25;
    this.syncStealth();
    this.updateGoal();
  }
  updateGoal() {
    const s = this.st;
    const goal = !s.shrine ? 'Find a way into the shrine' : !s.memory ? 'Something waits in the shrine' : !s.chase ? (this.hollows ? 'Slip past the Hollows to the north gate' : 'Follow Hikari\'s light through the north gate') : 'Festival Streets is awake again';
    const el = $('#ex-goal'); if (el) el.textContent = goal;
  }

  // ---------- enter / leave ----------
  enter() {
    if (!this.scene) this.build();
    const s = this.st, P = s.pos || this.D.spawn;
    this.body = makeBody(P.x, P.z, P.facing || 0); this.yaw = this.body.facing;
    this.hero.root.position.set(this.body.x, 0, this.body.z); this.hero.root.rotation.y = this.body.facing;
    this.applyState(); this.active = true; this.dialog = null; this.stick.x = this.stick.y = 0; this.keys.clear();
    this.ui.show('explore'); this.showSay(null);
    audio.playMusic(s.restored ? 'mus_sunrise' : 'mus_story');
    if (!s.visited) { s.visited = true; persist(); this.say(LINES.arrive); }
    this.snapCamera();
  }
  leave() { this.active = false; this.savePos(); }
  savePos() { if (this.body) { this.st.pos = { x: +this.body.x.toFixed(2), z: +this.body.z.toFixed(2), facing: +this.body.facing.toFixed(2) }; persist(); } }
  // the chase set piece ended: the director hands back the run result
  onChaseEnd(cleared) {
    const s = this.st;
    if (cleared && !s.chase) { s.chase = true; persist(); }
    this.enter();
    // stand the player back at the gate, facing the square
    this.body.x = 0; this.body.z = -28.5; this.body.facing = Math.PI; this.yaw = Math.PI; this.snapCamera();
    this.say(cleared ? LINES.chaseWin : LINES.chaseLose, () => this.checkRestored());
  }
  checkRestored() {
    const s = this.st;
    if (!s.restored && s.memory && s.chase) { s.restored = true; save.data.flags = save.data.flags || {}; save.data.flags.market_restored = true; persist(); this.applyState(); audio.playMusic('mus_sunrise'); this.say(LINES.restored); this.emit('restored'); }
  }
  emit(type) { this.events.push(type); }

  // ---------- interaction ----------
  findNear() {
    const b = this.body, s = this.st; let best = null, bd = 1e9;
    const consider = (kind, id, x, z, r, label) => { const d = Math.hypot(x - b.x, z - b.z); if (d < r && d < bd) { bd = d; best = { kind, id, label }; } };
    for (const n of this.npcs) consider('npc', n.def.id, n.def.x, n.def.z, 2.0, 'TALK');
    for (const o of this.lanternObjs) if (!s.shrine && !s.lit.includes(o.def.id)) consider('lantern', o.def.id, o.def.x, o.def.z, 1.9, 'LIGHT');
    for (const sp of this.D.spots) { if (sp.needs && !s[sp.needs]) continue; if (sp.id === 'memory' && s.memory) continue; consider('spot', sp.id, sp.x, sp.z, sp.r, sp.label); }
    return best;
  }
  act() {
    if (!this.active) return;
    if (this.dialog) return this.advance();
    const n = this.near = this.findNear(); if (!n) return; // fresh check: the player may have moved since the last frame
    const s = this.st;
    audio.sfx('sfx_click', 0.5);
    if (n.kind === 'npc') {
      const seen = s.talked[n.id] || 0; s.talked[n.id] = seen + 1; persist();
      const after = s.restored && LINES[n.id + 'After'];
      const lines = after || (n.id === 'shop' && seen > 0 ? LINES.shop2 : LINES[n.id]);
      const npc = this.npcs.find((x) => x.def.id === n.id); if (npc) npc.ch.root.rotation.y = Math.atan2(-(this.body.x - npc.def.x), -(this.body.z - npc.def.z)) + Math.PI;
      this.emit('talk:' + n.id); return this.say(lines);
    }
    if (n.kind === 'lantern') return this.light(n.id);
    if (n.id === 'chase' && this.hunted) { this.emit('hunted'); return this.say(LINES.hunted); }
    if (n.id === 'chase') { this.savePos(); this.emit('chase'); return this.hooks.startChase(this.D.stage); }
    if (n.id === 'memory') { s.memory = true; const fr = save.data.fragments || (save.data.fragments = {}); const list = fr[this.D.id] || (fr[this.D.id] = []); if (!list.includes(0)) list.push(0); const mem = save.data.memories || (save.data.memories = {}); mem[this.D.id] = [...new Set([...(mem[this.D.id] || []), 0])].sort(); persist(); audio.sfx('sfx_dawn', 0.5, 1.2); this.applyState(); this.emit('memory'); return this.say(LINES.memory, () => { this.checkRestored(); if (this.stealthOn) { this.emit('stealth'); this.say(LINES.stealth); } }); }
    if (n.id === 'clock') return this.say(s.restored ? LINES.clockAfter : LINES.clock);
    if (LINES[n.id]) return this.say(LINES[n.id]);
  }
  light(id) {
    const s = this.st, want = this.D.order[s.lit.length];
    if (id !== want) { s.lit = []; persist(); this.applyState(); audio.sfx('sfx_hiss', 0.5); this.emit('lit:wrong'); return this.say(LINES.litWrong); }
    s.lit.push(id); audio.sfx('sfx_orb', 0.6, 0.9 + s.lit.length * 0.1); this.emit('lit:' + id);
    if (s.lit.length === this.D.order.length) { s.shrine = true; persist(); this.applyState(); audio.sfx('sfx_dawn', 0.5); this.emit('shrine'); return this.say(LINES.solved); }
    persist(); this.applyState();
  }
  say(lines, then) { if (!lines || !lines.length) { if (then) then(); return; } this.dialog = { lines, i: 0, then }; this.showSay(lines[0]); }
  advance() {
    const d = this.dialog; if (!d) return;
    d.i++;
    if (d.i >= d.lines.length) { this.dialog = null; this.showSay(null); if (d.then) d.then(); return; }
    this.showSay(d.lines[d.i]);
  }
  showSay(line) {
    const el = $('#ex-say'); if (!el) return;
    if (!line) { el.classList.remove('show'); return; }
    el.innerHTML = (line[0] ? `<span class="src">${line[0]}</span>` : '') + line[1].replace(/</g, '&lt;');
    el.classList.toggle('narr', !line[0]); el.classList.add('show');
  }

  // ---------- input ----------
  wireInput() {
    const root = $('#s-explore'); if (!root) return;
    const stick = $('#ex-stick'), knob = $('#ex-knob');
    let sid = null, sx = 0, sy = 0, cid = null, cx = 0;
    const R = 54;
    root.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button')) return;
      if (e.clientX < innerWidth * 0.5 && sid === null) {
        sid = e.pointerId; sx = e.clientX; sy = e.clientY;
        stick.style.left = sx + 'px'; stick.style.top = sy + 'px'; stick.classList.add('on'); knob.style.transform = 'translate(-50%,-50%)';
      } else if (cid === null) { cid = e.pointerId; cx = e.clientX; }
      root.setPointerCapture && root.setPointerCapture(e.pointerId);
    });
    root.addEventListener('pointermove', (e) => {
      if (e.pointerId === sid) {
        let dx = e.clientX - sx, dy = e.clientY - sy; const d = Math.hypot(dx, dy); if (d > R) { dx *= R / d; dy *= R / d; }
        this.stick.x = dx / R; this.stick.y = dy / R; knob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
      } else if (e.pointerId === cid) { this.orbit((e.clientX - cx) * 0.008); cx = e.clientX; }
    });
    const up = (e) => { if (e.pointerId === sid) { sid = null; this.stick.x = this.stick.y = 0; stick.classList.remove('on'); } if (e.pointerId === cid) cid = null; };
    root.addEventListener('pointerup', up); root.addEventListener('pointercancel', up);
    $('#ex-act').addEventListener('click', (e) => { e.stopPropagation(); this.act(); });
    $('#ex-say').addEventListener('click', (e) => { e.stopPropagation(); this.advance(); });
    $('#ex-back').addEventListener('click', (e) => { e.stopPropagation(); this.leave(); this.hooks.exit(); });
    addEventListener('keydown', (e) => {
      if (!this.active) return;
      const k = e.key.toLowerCase(); this.keys.add(k);
      if ((k === 'e' || k === 'enter' || k === ' ') && !e.repeat) this.act();
      if (k === 'q') this.orbit(-0.25);
      if (k === 'escape') { this.leave(); this.hooks.exit(); }
    });
    addEventListener('keyup', (e) => this.keys.delete(e.key.toLowerCase()));
  }
  orbit(d) { this.yaw -= d; this.dragAt = this.time; }
  input() {
    let x = this.stick.x, y = this.stick.y; const k = this.keys;
    if (k.has('a') || k.has('arrowleft')) x -= 1; if (k.has('d') || k.has('arrowright')) x += 1;
    if (k.has('w') || k.has('arrowup')) y -= 1; if (k.has('s') || k.has('arrowdown')) y += 1;
    const m = Math.hypot(x, y); if (m > 1) { x /= m; y /= m; }
    if (k.has('shift') && m > 0) { x *= 0.5; y *= 0.5; } // walk
    return { x, y };
  }

  // ---------- per frame ----------
  update(dt) {
    if (!this.active) return;
    this.time += dt;
    const inp = this.dialog ? { x: 0, y: 0 } : this.input();
    const dir = stickToWorld(inp.x, inp.y, this.yaw);
    stepBody(this.body, dir, dt, this.solidBoxes(), this.D.bounds);
    const b = this.body, h = this.hero;
    h.root.position.set(b.x, 0, b.z); h.root.rotation.y = b.facing;
    if (b.speed > 0.4) { h.loopName = 'run'; h.play('run', 0.2, { speed: Math.max(0.45, Math.min(1.15, b.speed / 5.6)) }); }
    else { h.loopName = 'idle'; h.play('idle', 0.25); }
    h.update(dt); for (const n of this.npcs) n.ch.update(dt); for (const e of this.extras) e.update(dt);
    this.updateHollows(dt);
    // camera eases in behind the player while moving, unless the player turned it recently
    if (b.speed > 0.5 && this.time - this.dragAt > CAM.dragIdle) { let d = b.facing - this.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); this.yaw += d * Math.min(1, CAM.follow * dt * (b.speed / 5.6)); }
    this.placeCamera(Math.min(1, dt * 10));
    // context button
    const near = this.dialog ? null : this.findNear(); this.near = near;
    const btn = $('#ex-act'); if (btn) { const label = this.dialog ? 'NEXT' : near ? near.label : ''; if (btn.textContent !== label) btn.textContent = label; btn.classList.toggle('on', !!label); }
    const t = performance.now() / 1000; for (const o of this.lanternObjs) if (o.light.intensity > 0) o.light.intensity = 2.6 + Math.sin(t * 7 + o.def.x) * 0.4;
    this.beacon.intensity = 1.8 + Math.sin(t * 2) * 0.6;
    if (this.memSprite.visible) this.memSprite.scale.setScalar(1.5 + Math.sin(t * 3) * 0.2);
  }
  placeCamera(k) {
    const b = this.body, ox = Math.sin(this.yaw) * CAM.dist, oz = Math.cos(this.yaw) * CAM.dist;
    const f = clearCamera(b.x, b.z, b.x + ox, b.z + oz, this.solidBoxes(), this.D.bounds);
    const tx = b.x + ox * f, tz = b.z + oz * f, ty = CAM.height * (0.6 + 0.4 * f);
    const c = this.camera;
    if (k >= 1) c.position.set(tx, ty, tz); else c.position.set(c.position.x + (tx - c.position.x) * k, c.position.y + (ty - c.position.y) * k, c.position.z + (tz - c.position.z) * k);
    c.lookAt(b.x, CAM.look, b.z);
  }
  snapCamera() { this.camera.fov = 60; this.camera.updateProjectionMatrix(); this.placeCamera(1); }
  render(renderer) { renderer.render(this.scene, this.camera); }
}
