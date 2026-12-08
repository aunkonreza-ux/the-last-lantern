// Monster looks: each class gets its own silhouette built on the shared rig (armour, horns,
// masks, blades, capes and glowing eyes attached to the bones, so they move with the animation).
import * as THREE from 'three';
import { GLOW } from './world.js';
import { toonMaterial } from './assets.js';

const _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _s = new THREE.Vector3(), _e = new THREE.Euler();
export const ELITE_NAMES = ['Kagetsu the Gilded', 'Raiko of the Ninth Gate', 'Shiranui the Pale Flame', 'Madame Kurenai'];

function bone(root, name) { let b = null; root.traverse((o) => { if (!b && o.isBone && o.name === name) b = o; }); return b; }
// attach obj to a bone, placed in character space (forward is -z, up is +y, metres)
export function attach(root, boneName, obj, off = [0, 0, 0], rot = [0, 0, 0]) {
  const b = bone(root, boneName); if (!b) { obj.position.set(off[0], 1.2 + off[1], off[2]); obj.rotation.set(...rot); root.add(obj); return obj; }
  root.updateMatrixWorld(true);
  const holder = new THREE.Group(); b.add(holder);
  // anchor = the bone position in character space, plus the offset
  b.getWorldPosition(_p); root.worldToLocal(_p); _p.x += off[0]; _p.y += off[1]; _p.z += off[2];
  root.localToWorld(_p); b.worldToLocal(_p); holder.position.copy(_p);
  root.getWorldQuaternion(_q); _q.multiply(_q2.setFromEuler(_e.set(...rot)));
  b.getWorldQuaternion(_q2); holder.quaternion.copy(_q2.invert().multiply(_q));
  b.getWorldScale(_s); const rs = new THREE.Vector3(); root.getWorldScale(rs); holder.scale.set(rs.x / _s.x, rs.y / _s.y, rs.z / _s.z);
  holder.add(obj); return holder;
}
const GEOS = new Map();
export function GEO(type, args) { const k = type + args.join(','); let g = GEOS.get(k); if (!g) { g = new THREE[type](...args); g.userData.shared = true; GEOS.set(k, g); } return g; }
export const basic = (c, o = {}) => new THREE.MeshBasicMaterial({ color: c, ...o });
export function glowSprite(color, size, map = GLOW.warm) { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })); s.scale.setScalar(size); return s; }
function eyes(root, color, gap = 0.07, size = 0.16, y = 0.15) {
  for (const sx of [-1, 1]) { const e = new THREE.Mesh(GEO('SphereGeometry', [0.028, 8, 6]), basic(color)); e.scale.set(1.6, 0.7, 0.6); const g = new THREE.Group(); g.add(e); g.add(glowSprite(color, size)); attach(root, 'Head', g, [sx * gap, y, -0.11]); }
}
function cone(r, h, c, seg = 6) { return new THREE.Mesh(GEO('ConeGeometry', [r, h, seg]), toonMaterial({ color: c })); }
let MASK = null;
function maskTexture() {
  if (MASK) return MASK;
  const c = document.createElement('canvas'); c.width = 128; c.height = 160; const g = c.getContext('2d');
  g.fillStyle = '#f4ecdf'; g.beginPath(); g.ellipse(64, 80, 56, 74, 0, 0, Math.PI * 2); g.fill();
  g.strokeStyle = '#c0162a'; g.lineWidth = 5; g.beginPath(); g.moveTo(26, 52); g.quadraticCurveTo(44, 38, 58, 56); g.moveTo(102, 52); g.quadraticCurveTo(84, 38, 70, 56); g.stroke();
  g.fillStyle = '#120818'; g.beginPath(); g.ellipse(44, 70, 12, 6, -0.2, 0, Math.PI * 2); g.ellipse(84, 70, 12, 6, 0.2, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#c0162a'; g.fillRect(60, 18, 8, 26); g.beginPath(); g.moveTo(40, 118); g.quadraticCurveTo(64, 132, 88, 118); g.lineTo(84, 124); g.quadraticCurveTo(64, 138, 44, 124); g.fill();
  MASK = new THREE.CanvasTexture(c); MASK.colorSpace = THREE.SRGBColorSpace; return MASK;
}

export function decorateMonster(s) {
  const root = s.char.root; const k = s.kind;
  const parts = new THREE.Group(); parts.name = 'monster-parts';
  if (k === 'runner') { // Shadow Stalker: thin, fast, long swept spikes, twin cyan-white eyes, trailing rags
    root.scale.set(0.9, 1.07, 0.9);
    eyes(root, 0xbff6ff, 0.06, 0.2);
    for (let i = 0; i < 3; i++) attach(root, 'Head', cone(0.035, 0.42, 0x120a1e), [(i - 1) * 0.06, 0.16, 0.1], [1.9 + i * 0.05, (i - 1) * 0.25, 0]);
    for (const sx of [-1, 1]) { const rag = new THREE.Mesh(GEO('PlaneGeometry', [0.14, 0.7]), basic(0x140a20, { side: THREE.DoubleSide, transparent: true, opacity: 0.85 })); attach(root, 'Spine02', rag, [sx * 0.1, -0.25, 0.14], [0.35, 0, sx * 0.15]); }
    s.animSpeed = 1.35;
  } else if (k === 'brute') { // Armoured Brute: heavy plates, horned helm, glowing forge cracks
    for (const sx of [-1, 1]) {
      const pad = new THREE.Mesh(GEO('SphereGeometry', [0.14, 10, 8, 0, Math.PI * 2, 0, Math.PI / 2]), toonMaterial({ color: 0x3a3442 })); pad.scale.set(1.2, 0.8, 1.1);
      attach(root, sx < 0 ? 'LeftArm' : 'RightArm', pad, [0, 0.05, 0]);
      const spike = cone(0.05, 0.22, 0x8a8494); attach(root, sx < 0 ? 'LeftArm' : 'RightArm', spike, [sx * 0.04, 0.2, 0], [0, 0, -sx * 0.4]);
      const horn = cone(0.05, 0.38, 0xd8cfb8); attach(root, 'Head', horn, [sx * 0.12, 0.22, 0.02], [-0.3, 0, -sx * 0.9]);
    }
    const plate = new THREE.Mesh(GEO('BoxGeometry', [0.42, 0.34, 0.12]), toonMaterial({ color: 0x2e2a36 })); attach(root, 'Spine02', plate, [0, 0.22, -0.14]);
    for (let i = 0; i < 3; i++) { const crack = new THREE.Mesh(GEO('BoxGeometry', [0.02, 0.22, 0.02]), basic(0xff7a2a)); attach(root, 'Spine02', crack, [-0.1 + i * 0.1, 0.22, -0.205], [0, 0, (i - 1) * 0.5]); }
    attach(root, 'Spine02', glowSprite(0xff6a20, 0.5), [0, 0.22, -0.25]);
    const visor = new THREE.Mesh(GEO('BoxGeometry', [0.24, 0.06, 0.04]), basic(0xff5a20)); attach(root, 'Head', visor, [0, 0.15, -0.13]);
    s.animSpeed = 0.82;
  } else if (k === 'spitter') { // Phantom Hunter: floating, white mask, long ghostly ribbons, violet flame
    const mask = new THREE.Mesh(GEO('PlaneGeometry', [0.26, 0.33]), new THREE.MeshBasicMaterial({ map: maskTexture(), transparent: true, side: THREE.DoubleSide }));
    attach(root, 'Head', mask, [0, 0.1, -0.14], [0, Math.PI, 0]);
    for (let i = 0; i < 4; i++) { const rib = new THREE.Mesh(GEO('PlaneGeometry', [0.1, 1.0]), basic(0x9a5aff, { transparent: true, opacity: 0.55, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false })); attach(root, 'Head', rib, [(i - 1.5) * 0.09, -0.4, 0.12], [0.25, 0, (i - 1.5) * 0.12]); }
    const fire = glowSprite(0xa060ff, 1.2); fire.position.y = 0.15; root.add(fire); s.fire = fire;
    s.hover = 0.45; s.animSpeed = 0.6;
  } else if (k === 'agile') { // Agile Demon: swept horns, forearm blades, spine ridge, green marks
    for (const sx of [-1, 1]) {
      attach(root, 'Head', cone(0.03, 0.5, 0x1c2a24), [sx * 0.08, 0.2, 0.06], [1.2, 0, -sx * 0.25]);
      const blade = new THREE.Mesh(GEO('ConeGeometry', [0.03, 0.55, 4]), toonMaterial({ color: 0xbff5e0 })); attach(root, sx < 0 ? 'LeftForeArm' : 'RightForeArm', blade, [0, -0.05, 0.05], [Math.PI * 0.95, 0, 0]);
      attach(root, 'Head', glowSprite(0x5affb0, 0.12), [sx * 0.06, 0.15, -0.12]);
    }
    for (let i = 0; i < 3; i++) attach(root, 'Spine0' + (i < 2 ? '1' : '2'), cone(0.035, 0.16, 0x1c2a24), [0, i * 0.08, 0.13], [-0.6, 0, 0]);
    attach(root, 'Spine02', glowSprite(0x3aff9a, 0.4), [0, 0, -0.16]);
    s.animSpeed = 1.25;
  } else if (k === 'elite') { // Elite Pursuer: gold armour, crest crown, red cape, single burning eye, a name
    s.name = ELITE_NAMES[Math.floor(Math.random() * ELITE_NAMES.length)];
    for (let i = 0; i < 5; i++) attach(root, 'Head', cone(0.025, 0.2 + (i === 2 ? 0.14 : 0), 0xffc040), [(i - 2) * 0.06, 0.26, 0], [0, 0, (2 - i) * 0.25]);
    for (const sx of [-1, 1]) { const pad = new THREE.Mesh(GEO('SphereGeometry', [0.17, 10, 8, 0, Math.PI * 2, 0, Math.PI / 2]), toonMaterial({ color: 0xd8a030 })); pad.scale.set(1.2, 0.8, 1.1); attach(root, sx < 0 ? 'LeftArm' : 'RightArm', pad, [0, 0.05, 0]); }
    const cape = new THREE.Mesh(GEO('PlaneGeometry', [0.55, 1.05]), toonMaterial({ color: 0x9a1020, side: THREE.DoubleSide })); attach(root, 'Spine02', cape, [0, -0.45, 0.16], [0.18, 0, 0]);
    const eye = new THREE.Group(); eye.add(new THREE.Mesh(GEO('SphereGeometry', [0.035, 8, 6]), basic(0xfff0a0))); eye.add(glowSprite(0xffb020, 0.3)); attach(root, 'Head', eye, [0, 0.16, -0.12]);
    s.animSpeed = 1.1;
  }
  return parts;
}
