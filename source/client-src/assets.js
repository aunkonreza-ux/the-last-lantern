import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';

export const ASSET_ROOT = 'assets/';
export const tex = {};      // name -> THREE.Texture
export const models = {};   // name -> { scene, animations } (template)
export const images = {};   // name -> url (for UI)
export const rimUniform = { value: new THREE.Color(0xffb38a) };
export const outlineState = { enabled: true };

let gradient3 = null;
export function gradientMap() {
  if (gradient3) return gradient3;
  const data = new Uint8Array([70, 150, 235, 255]);
  gradient3 = new THREE.DataTexture(data, 4, 1, THREE.RedFormat);
  gradient3.minFilter = gradient3.magFilter = THREE.NearestFilter;
  gradient3.needsUpdate = true;
  return gradient3;
}

export function toonMaterial(opts = {}) {
  const { rimStrength = 1, ...rest } = opts;
  const m = new THREE.MeshToonMaterial({ gradientMap: gradientMap(), ...rest });
  addRim(m, rimStrength);
  return m;
}

export function addRim(mat, strength = 1) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uRim = rimUniform;
    sh.uniforms.uRimK = { value: strength };
    sh.fragmentShader = 'uniform vec3 uRim; uniform float uRimK;\n' + sh.fragmentShader.replace(
      '#include <opaque_fragment>',
      'float rimF = 1.0 - max(dot(normal, normalize(vViewPosition)), 0.0);\n' +
      'outgoingLight += uRim * uRimK * smoothstep(0.55, 0.95, rimF) * 0.85;\n#include <opaque_fragment>');
  };
  mat.customProgramCacheKey = () => 'rim' + strength;
}

const outlineMats = new Map();
function outlineMaterial(width) {
  const key = width.toFixed(4);
  if (outlineMats.has(key)) return outlineMats.get(key);
  const m = new THREE.MeshBasicMaterial({ color: 0x150b22, side: THREE.BackSide });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>',
      `vec3 transformed = vec3(position) + normalize(normal) * ${width.toFixed(5)};`);
  };
  m.customProgramCacheKey = () => 'ol' + key;
  outlineMats.set(key, m);
  return m;
}

// Convert any loaded model to toon shading + inverted-hull outline.
export function toonify(root, { outline = 0.018, rim = 1, emissiveBoost = 0 } = {}) {
  const meshes = [];
  root.traverse((o) => { if (o.isMesh) meshes.push(o); });
  root.updateWorldMatrix(true, true);
  for (const mesh of meshes) {
    const old = mesh.material;
    const mats = Array.isArray(old) ? old : [old];
    const nm = mats.map((m) => {
      // some generated models bake their colour into the emissive slot instead of the base colour
      if (!m.map && m.emissiveMap) m.map = m.emissiveMap;
      const t = toonMaterial({ map: m.map || null, color: m.map ? 0xffffff : (m.color || new THREE.Color(0xffffff)), rimStrength: rim, side: THREE.FrontSide });
      if (m.map) { m.map.colorSpace = THREE.SRGBColorSpace; m.map.anisotropy = 2; }
      if (emissiveBoost) { t.emissive = new THREE.Color(0xffffff); t.emissiveMap = m.map; t.emissiveIntensity = emissiveBoost; }
      return t;
    });
    mesh.material = Array.isArray(old) ? nm : nm[0];
    mesh.frustumCulled = false;
    if (outline > 0) {
      const ws = new THREE.Vector3(); if (mesh.isSkinnedMesh) ws.copy(root.scale); else mesh.getWorldScale(ws);
      const w = outline / Math.max(1e-4, (ws.x + ws.y + ws.z) / 3);
      let ol;
      if (mesh.isSkinnedMesh) { ol = new THREE.SkinnedMesh(mesh.geometry, outlineMaterial(w)); ol.bind(mesh.skeleton, mesh.bindMatrix); }
      else ol = new THREE.Mesh(mesh.geometry, outlineMaterial(w));
      ol.position.copy(mesh.position); ol.quaternion.copy(mesh.quaternion); ol.scale.copy(mesh.scale);
      ol.frustumCulled = false; ol.userData.isOutline = true; ol.renderOrder = -1;
      mesh.parent.add(ol);
    }
  }
  return root;
}

export function setOutlines(root, on) {
  root.traverse((o) => { if (o.userData.isOutline) o.visible = on; });
}

// ---------- loading ----------
const gltfLoader = new GLTFLoader();
// The runner moves the character itself, so clips must not slide the hips forward or sideways.
// Keep the hips' height (needed for slides and rolls) and pin X/Z to the first frame.
function stripRootMotion(clips) {
  for (const c of clips) {
    for (const t of c.tracks) {
      if (!/hips\.position$/i.test(t.name)) continue;
      const v = t.values; const x0 = v[0], z0 = v[2];
      for (let i = 0; i < v.length; i += 3) { v[i] = x0; v[i + 2] = z0; }
    }
  }
}
const texLoader = new THREE.TextureLoader();

export function loadTexture(name, file, { repeat = false, srgb = true } = {}) {
  return new Promise((res) => {
    texLoader.load(ASSET_ROOT + file, (t) => {
      if (srgb) t.colorSpace = THREE.SRGBColorSpace;
      if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; }
      t.anisotropy = 4;
      tex[name] = t; res(t);
    }, undefined, () => { console.warn('texture missing', file); res(null); });
  });
}

export function loadModel(name, file) {
  return new Promise((res) => {
    gltfLoader.load(ASSET_ROOT + file, (g) => { stripRootMotion(g.animations); g.scene.traverse((o) => { if (o.geometry) o.geometry.userData.shared = true; }); models[name] = { scene: g.scene, animations: g.animations }; res(models[name]); },
      undefined, () => { console.warn('model missing', file); res(null); });
  });
}

export function preloadImage(name, file) {
  images[name] = ASSET_ROOT + file;
  return new Promise((res) => { const i = new Image(); i.onload = i.onerror = () => res(); i.src = images[name]; });
}

export async function loadAll(list, onProgress) {
  let done = 0; const total = list.length;
  onProgress && onProgress(0);
  const failed = [];
  await Promise.all(list.map(async (it) => {
    if (it.kind === 'tex') { if (!(await loadTexture(it.name, it.file, it))) failed.push(it.file); }
    else if (it.kind === 'model') { if (!(await loadModel(it.name, it.file))) failed.push(it.file); }
    else if (it.kind === 'img') await preloadImage(it.name, it.file);
    else if (it.kind === 'fetch') { try { await fetch(ASSET_ROOT + it.file); } catch (e) {} }
    done++; onProgress && onProgress(done / total);
  }));
  return failed;
}

// Bounding box from mesh geometry in bind pose (skinned boxes are unreliable before the first frame)
export function modelBox(root) {
  root.updateWorldMatrix(true, true);
  const box = new THREE.Box3();
  root.traverse((o) => {
    if (!o.isMesh) return;
    o.geometry.computeBoundingBox();
    box.union(o.geometry.boundingBox.clone().applyMatrix4(o.isSkinnedMesh ? o.bindMatrix : o.matrixWorld));
  });
  return box;
}

// ---------- instances ----------
// Returns { root, mixer, actions, play(name, fade) }
export function makeCharacter(name, { height = 1.7, outline = 0.02, faceFlip = true, fallbackColor = 0x7a4fd0 } = {}) {
  const tpl = models[name];
  const root = new THREE.Group();
  let inner, mixer = null; const actions = {};
  if (tpl) {
    inner = SkeletonUtils.clone(tpl.scene);
    const box = modelBox(inner);
    const h = Math.max(0.01, box.max.y - box.min.y);
    const s = height / h;
    inner.scale.setScalar(s);
    inner.position.y = -box.min.y * s;
    if (faceFlip) inner.rotation.y = Math.PI;
    root.add(inner);
    toonify(inner, { outline });
    inner.traverse((o) => { if (o.isMesh && !o.userData.isOutline) o.castShadow = true; });
    if (tpl.animations.length) {
      mixer = new THREE.AnimationMixer(inner);
      for (const clip of tpl.animations) {
        let n = clip.name.toLowerCase();
        if (n.includes('runfast')) { if (actions.run) continue; n = 'run'; }
        actions[n] = mixer.clipAction(clip);
      }
    }
  } else {
    inner = fallbackFigure(height, fallbackColor, outline);
    root.add(inner);
  }
  let current = null;
  const api = {
    root, mixer, actions, inner,
    has(n) { return !!actions[n]; },
    play(n, fade = 0.18, { once = false, speed = 1 } = {}) {
      const ALIAS = { fall: 'hit', slam: 'cast', cast: 'hit', jump: 'run', victory: 'idle', slash: 'cast', throw: 'cast', slide: 'run', roll: 'run', vault: 'jump', sprint: 'run', strike: 'cast' };
      let a = actions[n]; let k = n;
      while (!a && ALIAS[k]) { k = ALIAS[k]; a = actions[k]; } if (!a || current === a) { if (a) a.timeScale = speed; return; }
      a.reset(); a.timeScale = speed;
      if (once) { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; } else a.setLoop(THREE.LoopRepeat, Infinity);
      a.fadeIn(fade).play();
      if (current) current.fadeOut(fade);
      current = a;
    },
    update(dt) { if (mixer) mixer.update(dt); else proceduralRun(inner, dt); },
    loopName: 'run',
  };
  if (mixer) mixer.addEventListener('finished', () => { if (api.loopName) { current = null; api.play(api.loopName, 0.2); } });
  return api;
}

function fallbackFigure(h, color, outline) {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(h * 0.16, h * 0.42, 4, 10), toonMaterial({ color }));
  body.position.y = h * 0.45; g.add(body);
  const head = new THREE.Mesh(new THREE.SphereGeometry(h * 0.14, 14, 10), toonMaterial({ color: 0xffe0cc }));
  head.position.y = h * 0.86; g.add(head);
  const legL = new THREE.Mesh(new THREE.CapsuleGeometry(h * 0.05, h * 0.25, 3, 6), toonMaterial({ color: 0x222233 }));
  legL.position.set(-h * 0.07, h * 0.17, 0); g.add(legL);
  const legR = legL.clone(); legR.position.x = h * 0.07; g.add(legR);
  g.userData.legs = [legL, legR]; g.userData.t = 0;
  toonify(g, { outline });
  return g;
}
function proceduralRun(g, dt) {
  if (!g.userData.legs) return;
  g.userData.t += dt * 12;
  g.userData.legs[0].rotation.x = Math.sin(g.userData.t) * 0.7;
  g.userData.legs[1].rotation.x = -Math.sin(g.userData.t) * 0.7;
}

const protoCache = new Map();
export function cloneStatic(name, { height = 1, outline = 0.015, faceFlip = false } = {}) {
  const tpl = models[name];
  if (!tpl) return null;
  const key = name + '|' + height + '|' + outline;
  let proto = protoCache.get(key);
  if (!proto) {
    const inner = tpl.scene.clone(true);
    const box = modelBox(inner);
    const h = Math.max(0.01, box.max.y - box.min.y);
    const s = height / h; inner.scale.setScalar(s);
    const c = box.getCenter(new THREE.Vector3());
    inner.position.set(-c.x * s, -box.min.y * s, -c.z * s);
    if (faceFlip) inner.rotation.y = Math.PI;
    proto = new THREE.Group(); proto.add(inner);
    toonify(inner, { outline });
    proto.userData.size = box.getSize(new THREE.Vector3()).multiplyScalar(s);
    protoCache.set(key, proto);
  }
  const root = proto.clone(true);
  root.userData.size = proto.userData.size;
  return root;
}
