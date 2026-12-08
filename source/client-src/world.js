import * as THREE from 'three';
import { tex, models, toonMaterial, toonify, rimUniform, cloneStatic } from './assets.js';
import { TUNING } from './config.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const HW = TUNING.streetHalfWidth;
const SEG = 10;           // building segment length
const NSEG = 16;          // segments per side

function glowTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'); const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(200,255,255,0.8)');
  gr.addColorStop(0.6, 'rgba(90,230,255,0.25)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function warmGlowTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'); const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,240,200,1)'); gr.addColorStop(0.3, 'rgba(255,170,80,0.8)');
  gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
export const GLOW = { cyan: null, warm: null };
function petalTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 32; const g = c.getContext('2d');
  g.translate(16, 16); g.rotate(0.6); const gr = g.createRadialGradient(0, 0, 0, 0, 0, 12);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0.0)');
  g.fillStyle = gr; g.beginPath(); g.ellipse(0, 0, 12, 6, 0, 0, Math.PI * 2); g.fill();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function rayTexture() {
  const c = document.createElement('canvas'); c.width = 64; c.height = 256; const g = c.getContext('2d');
  const gv = g.createLinearGradient(0, 0, 0, 256); gv.addColorStop(0, 'rgba(255,255,255,0)'); gv.addColorStop(0.35, 'rgba(255,255,255,0.55)'); gv.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gv; g.fillRect(0, 0, 64, 256);
  g.globalCompositeOperation = 'destination-in';
  const gh = g.createLinearGradient(0, 0, 64, 0); gh.addColorStop(0, 'rgba(0,0,0,0)'); gh.addColorStop(0.5, 'rgba(0,0,0,1)'); gh.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gh; g.fillRect(0, 0, 64, 256);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
const FX = {
  market: { garland: [0xffb040, 0xff6a5a, 0xffe08a], rope: 0x3a2030, particle: 'petal', pColor: 0xffb0c8, ray: 0xffa070 },
  canal:  { garland: [0x9ff6ff, 0xffffff, 0xffc070], rope: 0x10202a, particle: 'firefly', pColor: 0xb8fff0, ray: 0x9fd8ff },
  theatre: { garland: [0xff4a4a, 0xffc040, 0xffe0a0], rope: 0x2a0a10, particle: 'petal', pColor: 0xffd070, ray: 0xffa050 },
  windows: { garland: [0xffffff, 0xdff6ff, 0xffe0a0], rope: 0x101020, particle: 'firefly', pColor: 0xffffff, ray: 0xa0c0ff },
  morning: { garland: [0xffd070, 0xff8a6a, 0x9ff6ff], rope: 0x3a2030, particle: 'petal', pColor: 0xffd0e0, ray: 0xffe0a0 },
  spire:  { garland: [0xff70d0, 0xffb040, 0x9ff6ff], rope: 0x1a0a2a, particle: 'ember', pColor: 0xff8ad8, ray: 0xff9ae0 },
};
const DAWN_FOG = new THREE.Color(0xffd6a0), DAWN_RIM = new THREE.Color(0xfff2c0);
const GARL_N = 8, GARL_L = 9, GARL_GAP = 20;

// Build an InstancedMesh (+ outline) from a single-mesh GLB, scaled to height.
function instancedFromModel(name, height, count, outline = 0.02) {
  const tpl = models[name]; if (!tpl) return null;
  let src = null; tpl.scene.traverse((o) => { if (o.isMesh && !src) src = o; });
  if (!src) return null;
  const geo = src.geometry.clone();
  src.updateWorldMatrix(true, false); geo.applyMatrix4(src.matrixWorld);
  geo.computeBoundingBox(); const bb = geo.boundingBox;
  const s = height / (bb.max.y - bb.min.y);
  const c = bb.getCenter(new THREE.Vector3());
  geo.translate(-c.x, -bb.min.y, -c.z); geo.scale(s, s, s);
  const map = src.material.map || null; if (map) map.colorSpace = THREE.SRGBColorSpace;
  const mat = toonMaterial({ map, color: map ? 0xffffff : src.material.color });
  const mesh = new THREE.InstancedMesh(geo, mat, count);
  const olMat = new THREE.MeshBasicMaterial({ color: 0x150b22, side: THREE.BackSide });
  olMat.onBeforeCompile = (sh) => { sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', `vec3 transformed = vec3(position) + normalize(normal) * ${outline.toFixed(4)};`); };
  olMat.customProgramCacheKey = () => 'olinst' + outline;
  const ol = new THREE.InstancedMesh(geo, olMat, count);
  ol.userData.isOutline = true;
  mesh.frustumCulled = ol.frustumCulled = false;
  geo.computeBoundingBox();
  return { mesh, ol, size: geo.boundingBox.getSize(new THREE.Vector3()) };
}

export class World {
  constructor(scene, skyScene = scene) {
    this.scene = scene;
    this.group = new THREE.Group(); scene.add(this.group);
    // sky, far spires and floating lanterns live in world space and follow the camera (drawn once per frame)
    this.skyGroup = new THREE.Group(); skyScene.add(this.skyGroup); this.skyYaw = 0;
    GLOW.cyan = GLOW.cyan || glowTexture(); GLOW.warm = GLOW.warm || warmGlowTexture();
    this.hemi = new THREE.HemisphereLight(0xffffff, 0x302040, 1.2); scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xffffff, 1.6); this.sun.position.set(-6, 10, -8); scene.add(this.sun); scene.add(this.sun.target);
    // Ultra tier: a real shadow map that follows the runner (characters cast, the street receives)
    const sc = this.sun.shadow; sc.mapSize.set(1024, 1024); sc.camera.left = -9; sc.camera.right = 9; sc.camera.top = 12; sc.camera.bottom = -12; sc.camera.near = 1; sc.camera.far = 40; sc.bias = -0.0015; sc.normalBias = 0.03;
    this.stage = null; this.dawn = 0;
  }

  build(stage) {
    this.clear();
    this.stage = stage;
    const sc = this.scene;
    sc.fog = new THREE.Fog(stage.fog, stage.fogNear, stage.fogFar);
    this.baseFog = new THREE.Color(stage.fog);
    sc.background = new THREE.Color(stage.fog);
    this.hemi.color.set(stage.ambient); this.hemi.groundColor.set(0x241834);
    this.sun.color.set(stage.sun);
    rimUniform.value.set(stage.rim);
    this.baseRim = new THREE.Color(stage.rim);

    // Sky arc, centred on -z (the run direction)
    const skyT = tex[stage.sky];
    const arc = 2.3, R = 190, H = R * arc / (21 / 9);
    const skyGeo = new THREE.CylinderGeometry(R, R, H, 40, 1, true, Math.PI - arc / 2, arc);
    const uv = skyGeo.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - uv.getX(i));
    this.skyMat = new THREE.MeshBasicMaterial({ map: skyT || null, color: skyT ? 0xffffff : stage.fog, side: THREE.BackSide, fog: false, depthWrite: false });
    this.sky = new THREE.Mesh(skyGeo, this.skyMat);
    this.sky.position.y = H * 0.5 - 28; this.sky.renderOrder = -10; this.sky.frustumCulled = false;
    this.skyGroup.add(this.sky);

    // Ground
    const gT = tex[stage.ground]; if (gT) { gT.wrapS = gT.wrapT = THREE.RepeatWrapping; gT.repeat.set(2, 200 / (HW * 2) * 2 / 2); }
    this.groundMat = toonMaterial({ map: gT || null, color: gT ? 0xffffff : 0x445066, rimStrength: 0 });
    this.ground = new THREE.Mesh(new THREE.PlaneGeometry(HW * 2 + 0.6, 200), this.groundMat); this.ground.receiveShadow = true;
    this.ground.rotation.x = -Math.PI / 2; this.group.add(this.ground);

    // Curbs (glowing amber trim lines)
    const curbGeo = new THREE.BoxGeometry(0.35, 0.25, 200);
    const curbMat = toonMaterial({ color: 0x3b3150 });
    this.curbs = [-1, 1].map((s) => { const m = new THREE.Mesh(curbGeo, curbMat); m.position.set(s * (HW + 0.45), 0.12, 0); this.group.add(m); return m; });
    const lineMat = new THREE.MeshBasicMaterial({ color: 0xffc070 });
    this.lines = [-1, 1].map((s) => { const m = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.02, 200), lineMat); m.position.set(s * (HW + 0.28), 0.26, 0); this.group.add(m); return m; });

    // Side style
    this.buildSides(stage);

    // floating lanterns / fireflies
    const N = 140; const pos = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) { pos[i * 3] = (Math.random() * 2 - 1) * 60; pos[i * 3 + 1] = 6 + Math.random() * 30; pos[i * 3 + 2] = -Math.random() * 160; }
    const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.floaters = new THREE.Points(pg, new THREE.PointsMaterial({ map: GLOW.warm, size: 2.2, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: stage.id === 'canal' ? 0x9fe8ff : 0xffc080 }));
    this.floaters.frustumCulled = false; this.skyGroup.add(this.floaters);
    this.buildAtmosphere(stage);
  }

  // Lantern garlands strung across the street, drifting petals / fireflies / embers,
  // and soft light shafts in the sky. All instanced or point sprites: ~5 draw calls.
  buildAtmosphere(stage) {
    const fx = FX[stage.id] || FX.market; this.fx = fx;
    const span = (HW + 1.4) * 2;
    // rope: one sagging tube, instanced per garland
    const pts = []; for (let i = 0; i <= 16; i++) { const t = i / 16; pts.push(new THREE.Vector3(-span / 2 + span * t, -Math.sin(Math.PI * t) * 1.1, 0)); }
    const ropeGeo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, 0.035, 4, false);
    this.ropes = new THREE.InstancedMesh(ropeGeo, new THREE.MeshBasicMaterial({ color: fx.rope }), GARL_N);
    const lg = new THREE.SphereGeometry(0.26, 10, 8); lg.scale(1, 1.3, 1);
    this.garl = new THREE.InstancedMesh(lg, new THREE.MeshBasicMaterial({ color: 0xffffff }), GARL_N * GARL_L);
    const glowG = new THREE.BufferGeometry(); glowG.setAttribute('position', new THREE.BufferAttribute(new Float32Array(GARL_N * GARL_L * 3), 3));
    this.garlGlow = new THREE.Points(glowG, new THREE.PointsMaterial({ map: GLOW.warm, size: 1.6, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: fx.garland[0] }));
    this.garlGlow.frustumCulled = false;
    const col = new THREE.Color();
    for (let i = 0; i < GARL_N * GARL_L; i++) { col.set(fx.garland[i % fx.garland.length]); this.garl.setColorAt(i, col); }
    this.garlData = []; for (let g = 0; g < GARL_N; g++) { this.garlData.push({ z: -10 - g * GARL_GAP, y: 5.6 + Math.random() * 1.2 }); this.placeGarland(g); }
    this.group.add(this.ropes, this.garl, this.garlGlow);
    // particles near the camera
    const NPt = 160; const pp = new Float32Array(NPt * 3); this.pVel = new Float32Array(NPt * 3);
    for (let i = 0; i < NPt; i++) {
      pp[i * 3] = (Math.random() * 2 - 1) * 9; pp[i * 3 + 1] = Math.random() * 8; pp[i * 3 + 2] = -Math.random() * 40;
      const up = fx.particle === 'ember' ? 1 : fx.particle === 'firefly' ? 0.1 : -1;
      this.pVel[i * 3] = (Math.random() - 0.3) * 1.2; this.pVel[i * 3 + 1] = up * (0.6 + Math.random() * 0.9); this.pVel[i * 3 + 2] = (Math.random() - 0.5) * 0.6;
    }
    const pgeo = new THREE.BufferGeometry(); pgeo.setAttribute('position', new THREE.BufferAttribute(pp, 3));
    this.parts = new THREE.Points(pgeo, new THREE.PointsMaterial({ map: fx.particle === 'petal' ? (GLOW.petal = GLOW.petal || petalTexture()) : GLOW.warm,
      size: fx.particle === 'petal' ? 0.32 : 0.42, transparent: true, depthWrite: false, opacity: 0.9,
      blending: fx.particle === 'petal' ? THREE.NormalBlending : THREE.AdditiveBlending, color: fx.pColor }));
    this.parts.frustumCulled = false; this.parts.userData.base = 0; this.group.add(this.parts);
    // light shafts in the sky
    GLOW.ray = GLOW.ray || rayTexture();
    this.rays = new THREE.Group();
    for (let i = 0; i < 4; i++) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(14 + i * 4, 90), new THREE.MeshBasicMaterial({ map: GLOW.ray, color: fx.ray, transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
      m.position.set(-30 + i * 22, 30, -150); m.rotation.z = 0.35 - i * 0.18; m.userData.ph = i * 1.7; m.renderOrder = -5; this.rays.add(m);
    }
    this.skyGroup.add(this.rays);
    // District of Empty Windows: memories glowing in the house windows along the street
    this.memWin = null;
    if (stage.memWindows) {
      const loader = this._tl || (this._tl = new THREE.TextureLoader());
      const imgs = stage.memWindows; const N = 6;
      this.memWin = [];
      for (let i = 0; i < N; i++) {
        const side = i % 2 ? 1 : -1; const g = new THREE.Group();
        const frame = new THREE.Mesh(new THREE.PlaneGeometry(4.0, 2.6), new THREE.MeshBasicMaterial({ color: 0xffd890, fog: false }));
        const t = loader.load('assets/story/' + imgs[i % imgs.length] + '.jpg'); t.colorSpace = THREE.SRGBColorSpace; (this.memWinTex || (this.memWinTex = [])).push(t);
        const pic = new THREE.Mesh(new THREE.PlaneGeometry(3.7, 2.3), new THREE.MeshBasicMaterial({ map: t, fog: false }));
        pic.position.z = 0.02; g.add(frame, pic);
        const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: GLOW.warm, color: 0xffd890, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending }));
        halo.scale.set(7, 5, 1); halo.position.z = 0.3; g.add(halo);
        g.rotation.y = side < 0 ? Math.PI / 2 : -Math.PI / 2;
        const d = { g, side, z: -30 - i * 26 }; g.position.set(side * (HW + 1.1), 3.4, d.z);
        this.group.add(g); this.memWin.push(d);
      }
    }
  }

  setSky(name) {
    const t = tex[name]; if (!t || !this.skyMat) return;
    this.skyMat.map = t; this.skyMat.needsUpdate = true;
  }

  placeGarland(g) {
    const d = this.garlData[g]; const span = (HW + 1.4) * 2; const m = this._m || (this._m = new THREE.Matrix4());
    const p = this._p || (this._p = new THREE.Vector3()); const q = this._q || (this._q = new THREE.Quaternion()); const one = this._one || (this._one = new THREE.Vector3(1, 1, 1));
    p.set(0, d.y, d.z); m.compose(p, q, one); this.ropes.setMatrixAt(g, m);
    const gp = this.garlGlow.geometry.attributes.position;
    for (let k = 0; k < GARL_L; k++) {
      const t = (k + 1) / (GARL_L + 1); const x = -span / 2 + span * t; const y = d.y - Math.sin(Math.PI * t) * 1.1 - 0.35;
      p.set(x, y, d.z); m.compose(p, q, one); this.garl.setMatrixAt(g * GARL_L + k, m); gp.setXYZ(g * GARL_L + k, x, y, d.z);
    }
    this.ropes.instanceMatrix.needsUpdate = true; this.garl.instanceMatrix.needsUpdate = true; gp.needsUpdate = true;
  }

  buildSides(stage) {
    const style = stage.sideStyle;
    const wT = tex[stage.wall];
    if (wT) { wT.wrapS = wT.wrapT = THREE.RepeatWrapping; }
    this.blocks = null; this.water = null; this.props = null;
    if (style === 'houses' || style === 'spires') {
      const geo = new THREE.BoxGeometry(1, 1, 1); geo.translate(0, 0.5, 0);
      const mat = toonMaterial({ map: wT || null, color: wT ? 0xffffff : 0x556080, rimStrength: 0.6 });
      const r1 = new THREE.ConeGeometry(0.78, 0.2, 4, 1); r1.rotateY(Math.PI / 4); r1.translate(0, 0.1, 0);
      const r2 = new THREE.CylinderGeometry(0.34, 0.34, 0.12, 4, 1); r2.rotateY(Math.PI / 4); r2.translate(0, 0.24, 0);
      const r3 = new THREE.ConeGeometry(0.52, 0.22, 4, 1); r3.rotateY(Math.PI / 4); r3.translate(0, 0.41, 0);
      const roofGeo = mergeGeometries([r1.toNonIndexed(), r2.toNonIndexed(), r3.toNonIndexed()]);
      const eaveGeo = new THREE.SphereGeometry(0.28, 8, 6); eaveGeo.scale(1, 1.3, 1);
      this.eaves = new THREE.InstancedMesh(eaveGeo, new THREE.MeshBasicMaterial({ color: (FX[stage.id] || FX.market).garland[0] }), NSEG * 2 * 2);
      this.eaves.frustumCulled = false;
      const roofMat = toonMaterial({ color: stage.roof || (style === 'spires' ? 0x3a2a55 : 0x2b3350), rimStrength: 0.15 });
      const n = NSEG * 2;
      this.blocks = new THREE.InstancedMesh(geo, mat, n);
      this.roofs = new THREE.InstancedMesh(roofGeo, roofMat, n);
      this.blockData = [];
      for (let i = 0; i < n; i++) {
        const side = i % 2 ? 1 : -1; const k = Math.floor(i / 2);
        this.blockData.push({ side, z: -k * SEG, h: 0, w: 0 });
        this.placeBlock(i, -k * SEG);
      }
      this.blocks.frustumCulled = this.roofs.frustumCulled = false;
      this.group.add(this.blocks, this.roofs, this.eaves);
      if (style === 'spires') {
        // distant clock spires
        const sp = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.6, 1, 1, 6).translate(0, 0.5, 0), toonMaterial({ color: 0x2a1c40 }), 10);
        const m = new THREE.Matrix4();
        for (let i = 0; i < 10; i++) { const s = i % 2 ? 1 : -1; m.compose(new THREE.Vector3(s * (35 + Math.random() * 30), -20, -60 - i * 14), new THREE.Quaternion(), new THREE.Vector3(5, 60 + Math.random() * 40, 5)); sp.setMatrixAt(i, m); }
        sp.frustumCulled = false; this.farSpires = sp; this.skyGroup.add(sp);
      }
    }
    if (style === 'canal') {
      const wGeo = new THREE.PlaneGeometry(14, 200); wGeo.rotateX(-Math.PI / 2);
      this.waterMat = new THREE.MeshBasicMaterial({ color: 0x1b5a7a, transparent: true, opacity: 0.92 });
      this.water = [-1, 1].map((s) => { const m = new THREE.Mesh(wGeo, this.waterMat); m.position.set(s * (HW + 7.6), -0.4, 0); this.group.add(m); return m; });
      // bamboo walls beyond water
      const geo = new THREE.PlaneGeometry(1, 1); geo.translate(0, 0.5, 0);
      if (wT) wT.repeat.set(6, 1);
      const mat = toonMaterial({ map: wT || null, color: wT ? 0xffffff : 0x2a5a40, side: THREE.DoubleSide, rimStrength: 0 });
      this.bambooWalls = [-1, 1].map((s) => { const m = new THREE.Mesh(geo, mat); m.scale.set(200, 14, 1); m.rotation.y = s * Math.PI / 2 * -1; m.position.set(s * (HW + 14), -0.4, -60); this.group.add(m); return m; });
      // reflections of lanterns on water: glow points
    }
    // Side props (instanced)
    const propName = stage.sideProps && stage.sideProps[0];
    const NP = 10;
    const prop = propName === 'lantern' ? instancedFromModel('lantern', 2.8, NP, 0.025) : propName === 'bamboo' ? instancedFromModel('bamboo', 1.0, NP, 0.02) : null;
    if (prop) {
      this.props = prop; this.propData = [];
      for (let i = 0; i < NP; i++) { const side = i % 2 ? 1 : -1; this.propData.push({ side, z: -i * 14 - 4 }); this.placeProp(i); }
      this.group.add(prop.mesh, prop.ol);
      // warm glow sprites for lantern posts
      if (propName === 'lantern') {
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(NP * 3), 3));
        this.propGlow = new THREE.Points(g, new THREE.PointsMaterial({ map: GLOW.warm, size: 3.2, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: 0xffb060 }));
        this.propGlow.frustumCulled = false; this.group.add(this.propGlow);
      }
    }
  }

  placeBlock(i, z) {
    const d = this.blockData[i]; const m = new THREE.Matrix4();
    const spires = this.stage.sideStyle === 'spires';
    d.z = z; d.h = spires ? 8 + Math.random() * 16 : 4.5 + Math.random() * 6.5; d.w = 6 + Math.random() * 3;
    const x = d.side * (HW + 1.2 + d.w / 2 + (spires ? 4 : 0));
    const y = spires ? -14 : 0; const h = spires ? d.h + 14 : d.h;
    m.compose(new THREE.Vector3(x, y, z - SEG / 2), new THREE.Quaternion(), new THREE.Vector3(d.w, h, SEG - 0.6));
    this.blocks.setMatrixAt(i, m);
    m.compose(new THREE.Vector3(x, y + h, z - SEG / 2), new THREE.Quaternion(), new THREE.Vector3(d.w * 1.35, 3 + Math.random() * 2, (SEG - 0.6) * 1.35));
    this.roofs.setMatrixAt(i, m);
    if (this.eaves) {
      const ex = d.side * (HW + 1.05), ey = y + h - 0.5;
      m.makeTranslation(ex, ey, z - 1.6); this.eaves.setMatrixAt(i * 2, m);
      m.makeTranslation(ex, ey, z - SEG + 1.6); this.eaves.setMatrixAt(i * 2 + 1, m);
      this.eaves.instanceMatrix.needsUpdate = true;
    }
    this.blocks.instanceMatrix.needsUpdate = true; this.roofs.instanceMatrix.needsUpdate = true;
  }

  placeProp(i) {
    const d = this.propData[i]; const m = new THREE.Matrix4();
    const x = d.side * (HW + 0.9);
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), d.side > 0 ? -Math.PI / 2 : Math.PI / 2);
    m.compose(new THREE.Vector3(x, 0, d.z), q, new THREE.Vector3(1, 1, 1));
    this.props.mesh.setMatrixAt(i, m); this.props.ol.setMatrixAt(i, m);
    this.props.mesh.instanceMatrix.needsUpdate = true; this.props.ol.instanceMatrix.needsUpdate = true;
    if (this.propGlow) { const p = this.propGlow.geometry.attributes.position; p.setXYZ(i, x - d.side * 0.6, 2.0, d.z); p.needsUpdate = true; }
  }

  update(dt, pz, time) {
    if (!this.stage) return;
    this.ground.position.z = pz - 70;
    if (this.groundMat.map) this.groundMat.map.offset.y = -(pz - 70) / (HW * 2 + 0.6) * 1;
    for (const c of this.curbs) c.position.z = pz - 70;
    for (const l of this.lines) l.position.z = pz - 70;
    if (this.water) for (const w of this.water) w.position.z = pz - 70;
    if (this.bambooWalls) for (const w of this.bambooWalls) w.position.z = pz - 70;
    this.floaters.position.y = Math.sin(time * 0.3) * 0.6;
    if (this.blocks) {
      for (let i = 0; i < this.blockData.length; i++) {
        const d = this.blockData[i];
        if (d.z - SEG > pz + 12) this.placeBlock(i, d.z - NSEG * SEG);
      }
    }
    if (this.props) {
      for (let i = 0; i < this.propData.length; i++) {
        const d = this.propData[i];
        if (d.z > pz + 12) { d.z -= this.propData.length * 14; this.placeProp(i); }
      }
    }
    if (this.garl) {
      for (let g = 0; g < GARL_N; g++) { const d = this.garlData[g]; if (d.z > pz + 10) { d.z -= GARL_N * GARL_GAP; d.y = 5.6 + Math.random() * 1.2; this.placeGarland(g); } }
      this.garlGlow.material.opacity = 0.75 + Math.sin(time * 3.1) * 0.12;
    }
    if (this.parts) {
      const a = this.parts.geometry.attributes.position.array, v = this.pVel; const zc = pz;
      for (let i = 0; i < a.length; i += 3) {
        a[i] += (v[i] + Math.sin(time * 1.3 + i) * 0.5) * dt; a[i + 1] += v[i + 1] * dt; a[i + 2] += v[i + 2] * dt;
        if (a[i + 1] < 0) a[i + 1] += 8; else if (a[i + 1] > 8.5) a[i + 1] -= 8.5;
        if (a[i] > 9) a[i] -= 18; else if (a[i] < -9) a[i] += 18;
        if (a[i + 2] > zc + 4) a[i + 2] -= 44; else if (a[i + 2] < zc - 40) a[i + 2] += 44;
      }
      this.parts.geometry.attributes.position.needsUpdate = true;
      if (this.fx.particle === 'firefly') this.parts.material.opacity = 0.6 + Math.sin(time * 4) * 0.3;
    }
    if (this.memWin) for (const d of this.memWin) { if (d.z > pz + 10) { d.z -= this.memWin.length * 26; d.g.position.z = d.z; } }
    if (this.rays) { for (const r of this.rays.children) r.material.opacity = (0.16 + Math.sin(time * 0.5 + r.userData.ph) * 0.07) * (1 + this.dawn * 1.5); }
    if (this.waterMat) this.waterMat.color.setHSL(0.55, 0.6, 0.26 + Math.sin(time * 1.3) * 0.02);
    // Dawn tint
    const k = this.dawn;
    if (this.scene.fog) {
      this.scene.fog.color.copy(this.baseFog).lerp(DAWN_FOG, k * 0.7);
      this.scene.background.copy(this.scene.fog.color);
    }
    this.skyMat.color.setRGB(1 + k * 0.25, 1 + k * 0.15, 1 - k * 0.1);
    this.hemi.intensity = 1.2 + k * 0.9;
    rimUniform.value.copy(this.baseRim).lerp(DAWN_RIM, k);
  }

  // keep the sky arc in front of the camera, lagging a little behind turns so you feel them
  followCamera(pos, yaw, dt, halfFov) {
    let d = yaw - this.skyYaw; d = Math.atan2(Math.sin(d), Math.cos(d));
    this.skyYaw += d * Math.min(1, dt * 1.2);
    const lim = Math.max(0, 1.12 - halfFov); d = yaw - this.skyYaw; d = Math.atan2(Math.sin(d), Math.cos(d));
    if (Math.abs(d) > lim) this.skyYaw = yaw - Math.sign(d) * lim;
    this.skyGroup.position.set(pos.x, 0, pos.z); this.skyGroup.rotation.y = this.skyYaw;
  }
  snapSky(pos, yaw) { this.skyYaw = yaw; this.skyGroup.position.set(pos.x, 0, pos.z); this.skyGroup.rotation.y = yaw; }

  clear() {
    // the street is rebuilt for every run: free the old buffers on the GPU (shared ones are kept)
    const free = (root) => root.traverse((o) => { if (o.geometry && !o.geometry.userData.shared) o.geometry.dispose(); });
    for (const c of [...this.group.children]) { this.group.remove(c); free(c); }
    for (const c of [...this.skyGroup.children]) { this.skyGroup.remove(c); free(c); }
    if (this.memWinTex) { for (const t of this.memWinTex) t.dispose(); this.memWinTex = null; }
    this.eaves = null;
    this.blocks = this.props = this.water = this.propGlow = this.farSpires = this.bambooWalls = null;
    this.garl = this.parts = this.rays = this.memWin = null;
  }
}

// ---------- obstacle + orb factories ----------
export function makeObstacle(type) {
  let root = null, hx = 0.6, hz = 0.6, h = 1.2, low = false;
  if (type === 'crates') { root = cloneStatic('crates', { height: 1.35 }); if (root) { hx = root.userData.size.x / 2 * 0.85; hz = root.userData.size.z / 2 * 0.85; } h = 1.35; }
  else if (type === 'lantern') { root = cloneStatic('lantern', { height: 2.7 }); hx = 0.45; hz = 0.45; h = 2.7; }
  else if (type === 'gear') { root = cloneStatic('gear', { height: 1.8 }); if (root) { hx = Math.min(1.2, root.userData.size.x / 2 * 0.8); hz = Math.min(0.9, root.userData.size.z / 2 * 0.8); } h = 1.8; }
  else if (type === 'bamboo') { root = cloneStatic('bamboo', { height: 0.95 }); if (root) { hx = root.userData.size.x / 2 * 0.9; hz = Math.min(0.6, root.userData.size.z / 2 * 0.8); } h = 0.95; low = true; }
  if (type === 'beam') {
    // overhead festival beam hung with paper charms: slide under it
    const g = new THREE.Group(); const width = HW * 2 + 0.6;
    const postMat = toonMaterial({ color: 0x6a2a2a }); const beamMat = toonMaterial({ color: 0xb8342a });
    for (const sx of [-1, 1]) { const p = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.15, 2.0, 8), postMat); p.position.set(sx * width / 2, 1.0, 0); g.add(p); }
    const bm = new THREE.Mesh(new THREE.BoxGeometry(width, 0.28, 0.32), beamMat); bm.position.y = 1.62; g.add(bm);
    const top = new THREE.Mesh(new THREE.BoxGeometry(width + 0.5, 0.14, 0.5), postMat); top.position.y = 1.86; g.add(top);
    const pap = new THREE.MeshBasicMaterial({ color: 0xfff0d0 }); const red = new THREE.MeshBasicMaterial({ color: 0xff5a4a });
    const n = Math.floor(width / 0.45);
    for (let i = 0; i < n; i++) { const c = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.42 + (i % 3) * 0.08, 0.02), i % 4 === 0 ? red : pap); c.position.set(-width / 2 + 0.25 + i * 0.45, 1.25 - (i % 3) * 0.04, 0.12); g.add(c); }
    const lampMat = new THREE.MeshBasicMaterial({ color: 0xffb860 });
    for (const lx of [-HW * 0.5, 0, HW * 0.5]) { const l = new THREE.Mesh(new THREE.SphereGeometry(0.2, 10, 8), lampMat); l.scale.y = 1.3; l.position.set(lx, 1.15, 0.05); g.add(l); }
    toonify(g, { outline: 0.025, rim: 0.6 });
    g.userData = { type: 'beam', hx: width / 2, hz: 0.3, h: 1.9, low: false, overhead: true };
    return g;
  }
  if (type === 'low' || !root) {
    // code-made paper-charm rope barrier across most of the street
    const g = new THREE.Group();
    const postMat = toonMaterial({ color: 0x5a3a2a });
    const ropeMat = toonMaterial({ color: 0xd8c39a });
    const width = type === 'low' ? HW * 1.7 : 1.4;
    for (const s of [-1, 1]) { const p = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 0.9, 6), postMat); p.position.set(s * width / 2, 0.45, 0); g.add(p); }
    const rope = new THREE.Mesh(new THREE.BoxGeometry(width, 0.09, 0.09), ropeMat); rope.position.y = 0.72; g.add(rope);
    const charmMat = new THREE.MeshBasicMaterial({ color: 0xff6a5a });
    const n = Math.floor(width / 0.6);
    for (let i = 0; i < n; i++) { const c = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.3, 0.02), charmMat); c.position.set(-width / 2 + 0.3 + i * 0.6, 0.52, 0); g.add(c); }
    toonify(g, { outline: 0.025, rim: 0.6 });
    root = g; hx = width / 2; hz = 0.25; h = 0.8; low = true; type = type === 'low' ? 'low' : type;
  }
  root.userData = { ...root.userData, type, hx, hz, h, low, vaultable: type === 'crates' || type === 'gear' };
  return root;
}

export class OrbPool {
  constructor(scene, n = 90) {
    this.n = n;
    const geo = new THREE.OctahedronGeometry(0.22, 0);
    this.mesh = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ color: 0xc8ffff }), n);
    this.mesh.frustumCulled = false;
    const pg = new THREE.BufferGeometry(); this.halo = new Float32Array(n * 3);
    pg.setAttribute('position', new THREE.BufferAttribute(this.halo, 3));
    this.points = new THREE.Points(pg, new THREE.PointsMaterial({ map: GLOW.cyan, size: 1.3, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: 0x9ff6ff }));
    this.points.frustumCulled = false;
    scene.add(this.mesh, this.points);
    this.items = Array.from({ length: n }, () => ({ alive: false, x: 0, y: 0, z: 0, phase: 0 }));
    this.m = new THREE.Matrix4(); this.q = new THREE.Quaternion(); this.v = new THREE.Vector3(); this.s = new THREE.Vector3(1, 1, 1);
    this.hideAll();
  }
  hideAll() { for (let i = 0; i < this.n; i++) { this.items[i].alive = false; } this.sync(0); }
  spawn(x, y, z) {
    const it = this.items.find((o) => !o.alive); if (!it) return;
    it.alive = true; it.x = x; it.y = y; it.z = z; it.phase = Math.random() * 6;
  }
  sync(time) {
    const p = this.points.geometry.attributes.position;
    for (let i = 0; i < this.n; i++) {
      const it = this.items[i];
      if (!it.alive) { this.m.makeScale(0, 0, 0); this.mesh.setMatrixAt(i, this.m); p.setXYZ(i, 0, -50, 0); continue; }
      const y = it.y + Math.sin(time * 3 + it.phase) * 0.12;
      this.q.setFromAxisAngle(this.v.set(0, 1, 0), time * 2.5 + it.phase);
      this.m.compose(this.v.set(it.x, y, it.z), this.q, this.s.set(1, 1.4, 1));
      this.mesh.setMatrixAt(i, this.m); p.setXYZ(i, it.x, y, it.z);
    }
    this.mesh.instanceMatrix.needsUpdate = true; p.needsUpdate = true;
  }
  dispose(scene) { scene.remove(this.mesh, this.points); }
}
