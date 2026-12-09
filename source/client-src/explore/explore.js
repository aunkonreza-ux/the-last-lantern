// Explore mode (Stage 1 prototype): walk Festival Streets in third person, talk to people, light
// the lantern puzzle, open the shrine, and start the chapter 1 chase from the north gate.
// It owns its own THREE.Scene, so the runner's world is never touched.
import * as THREE from 'three';
import { tex, makeCharacter, cloneStatic, toonMaterial } from '../assets.js';
import { GLOW } from '../world.js';
import { save, persist } from '../save.js';
import { audio } from '../audio.js';
import { makeBody, stepBody, stickToWorld } from './controller.js';
import { clearCamera } from './collide.js';
import { FESTIVAL, LINES } from './festival.js';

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
    this.dialog = null; this.near = null; this.events = [];
    this.wireInput();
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
    const wT = tex[D.wall] && tex[D.wall].clone(); if (wT) { wT.wrapS = wT.wrapT = THREE.RepeatWrapping; wT.needsUpdate = true; }
    const wallMat = toonMaterial({ map: wT || null, color: wT ? 0xffffff : 0x6a5070 });
    const roofMat = toonMaterial({ color: D.roof }), stoneMat = toonMaterial({ color: 0x5a4a62 }), woodMat = toonMaterial({ color: 0x6b4a32 });
    for (const b of D.solids) this.addSolid(b, b.stall || b.altar || b.wall || b.clock ? (b.wall || b.altar ? stoneMat : woodMat) : wallMat, roofMat);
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
    face.position.set(0, 4.2, -7.58); sc.add(face);
    // a warm pool of light under the memory and a beacon at the chase gate
    this.memGlow = new THREE.PointLight(0xfff2c0, 0, 6, 1.5); this.memGlow.position.set(-16, 1.4, -30); sc.add(this.memGlow);
    this.memSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: GLOW.warm, color: 0xfff2c0, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.memSprite.position.set(-16, 1.5, -30.2); this.memSprite.scale.setScalar(1.6); sc.add(this.memSprite);
    const beacon = new THREE.PointLight(0xd8f6ff, 2.2, 14, 1.4); beacon.position.set(0, 2.5, -32); sc.add(beacon); this.beacon = beacon;
    // characters
    this.hero = makeCharacter('suzu', { height: 1.6, outline: 0.02, fallbackColor: 0xff5a4a });
    this.hero.loopName = 'idle'; this.hero.play('idle', 0); sc.add(this.hero.root);
    this.npcs = D.npcs.map((n) => {
      const c = makeCharacter(n.model || '__none__', { height: n.model ? 1.72 : 1.65, fallbackColor: n.color });
      c.root.position.set(n.x, 0, n.z); c.root.rotation.y = n.facing; c.loopName = 'idle'; c.play('idle', 0); sc.add(c.root);
      return { def: n, ch: c };
    });
    this.boxes = D.solids.map((b) => ({ minX: b.minX, maxX: b.maxX, minZ: b.minZ, maxZ: b.maxZ }));
    for (const n of D.npcs) this.boxes.push({ minX: n.x - 0.35, maxX: n.x + 0.35, minZ: n.z - 0.35, maxZ: n.z + 0.35 });
    for (const L0 of D.lanterns) this.boxes.push({ minX: L0.x - 0.2, maxX: L0.x + 0.2, minZ: L0.z - 0.2, maxZ: L0.z + 0.2 });
  }
  addSolid(b, mat, roofMat) {
    const h = b.h || 3, w = b.maxX - b.minX, d = b.maxZ - b.minZ;
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), b.stall ? toonMaterial({ color: 0x6b4a32 }) : mat);
    if (mat.map) { const g = m.geometry, uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) { const face = Math.floor(i / 4); const sx = face < 2 ? d : w; uv.setXY(i, uv.getX(i) * sx / 6, uv.getY(i) * h / 6); } }
    m.position.set((b.minX + b.maxX) / 2, h / 2, (b.minZ + b.maxZ) / 2); this.scene.add(m);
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
    this.updateGoal();
  }
  updateGoal() {
    const s = this.st;
    const goal = !s.shrine ? 'Find a way into the shrine' : !s.memory ? 'Something waits in the shrine' : !s.chase ? 'Follow Hikari\'s light through the north gate' : 'Festival Streets is awake again';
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
    if (n.id === 'chase') { this.savePos(); this.emit('chase'); return this.hooks.startChase(this.D.stage); }
    if (n.id === 'memory') { s.memory = true; const fr = save.data.fragments || (save.data.fragments = {}); const list = fr[this.D.id] || (fr[this.D.id] = []); if (!list.includes(0)) list.push(0); const mem = save.data.memories || (save.data.memories = {}); mem[this.D.id] = [...new Set([...(mem[this.D.id] || []), 0])].sort(); persist(); audio.sfx('sfx_dawn', 0.5, 1.2); this.applyState(); this.emit('memory'); return this.say(LINES.memory, () => this.checkRestored()); }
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
    h.update(dt); for (const n of this.npcs) n.ch.update(dt);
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
