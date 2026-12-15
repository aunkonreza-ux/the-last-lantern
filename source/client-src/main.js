import { diffOf } from './difficulty.js';
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { Pass } from 'three/examples/jsm/postprocessing/Pass.js';
// draws the route: each street region with its own frame (see route.js)
class RoutePass extends Pass { constructor() { super(); this.needsSwap = false; } render(renderer, writeBuffer, readBuffer) { game.renderWorld(renderer, this.renderToScreen ? null : readBuffer); } }
function draw() { if (composer && QUALITY[quality].bloom) composer.render(); else game.renderWorld(renderer, null); }
import { GradeShader } from './grade.js';
import { TUNING, QUALITY, STAGES, HEROES, VERSION } from './config.js';
import { loadSave, save, persist, takeNotices, flush } from './save.js';
import { loadAll, models, tex, images, setOutlines, outlineState, makeCharacter, cloneStatic } from './assets.js';
import { makeObstacle } from './world.js';
import { audio } from './audio.js';
import { gyro } from './gyro.js';
import { UI } from './ui.js';
import { Game } from './game.js';
import { Menu3D } from './menu3d.js';
import { Story, CHAPTERS, MEMORIES, chapterAfter, chapterMid, seen } from './story.js';
import { makeAutoQuality, autoQualityWindow } from './autoquality.js';
import { SceneDirector } from './director.js';
import { ExploreMode } from './explore/explore.js';

const ui = new UI();
const director = new SceneDirector();
const canvas = document.getElementById('view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', alpha: false, stencil: false });
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.info.autoReset = false;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(68, innerWidth / innerHeight, 0.1, 400);
let composer = null, bloom = null, grade = null;
let quality = 'high'; let lock30 = false; let runStartedAt = 0;
let shadowsOn = false;

function applyQuality() {
  const pref = save.data.settings.quality;
  if (pref !== 'auto') { quality = pref; lock30 = false; }
  const q = QUALITY[quality];
  outlineState.enabled = q.outlines;
  scene.traverse((o) => { if (o.userData.isOutline && !o.userData.keepOutline) o.visible = q.outlines; });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, q.dpr));
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  if (q.bloom) {
    if (!composer) {
      const rt = new THREE.WebGLRenderTarget(innerWidth, innerHeight, { type: THREE.HalfFloatType, samples: 4 });
      composer = new EffectComposer(renderer, rt);
      composer.addPass(new RoutePass());
      bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth / 2, innerHeight / 2), 0.65, 0.35, 0.78);
      composer.addPass(bloom); composer.addPass(new OutputPass()); grade = new ShaderPass(GradeShader); composer.addPass(grade);
    }
    composer.setPixelRatio(Math.min(window.devicePixelRatio, q.dpr));
    composer.setSize(innerWidth, innerHeight);
    bloom.resolution.set(innerWidth / 2, innerHeight / 2);
  }
  document.body.classList.toggle('css-vignette', !q.bloom);
  const rs = !!q.realShadows;
  if (rs !== shadowsOn) {
    shadowsOn = rs; renderer.shadowMap.enabled = rs; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    scene.traverse((o) => { if (o.material) for (const m of [].concat(o.material)) m.needsUpdate = true; });
  }
  if (game) game.world.sun.castShadow = rs;
  if (game) { game.shards.scale = q.particles; }
}
addEventListener('resize', applyQuality);

let game = null;
let explore = null;
const files = { list: [] };
const has = (f) => files.list.includes(f);

// -------- asset lists --------
const MODEL_FILES = ['suzu', 'kenta', 'stalker', 'warden', 'moth', 'hollow', 'lantern', 'crates', 'bamboo', 'gear'];
function coreList() {
  const l = [];
  for (const n of ['keyart', 'logo', 'p_suzu', 'p_kenta', 'p_stalker', 'p_moth', 'p_warden', 'p_hikari', 'cut_suzu', 'cut_kenta']) {
    const f = n === 'logo' ? 'ui/logo.png' : `ui/${n}.jpg`; if (has(f)) l.push({ kind: 'img', name: n, file: f });
  }
  for (const t of ['sky1', 'ground1', 'facade1']) l.push({ kind: 'tex', name: t, file: `tex/${t}.jpg`, repeat: true });
  for (const m of ['suzu', 'stalker', 'lantern', 'crates']) if (has(`models/${m}.glb`)) l.push({ kind: 'model', name: m, file: `models/${m}.glb` });
  return l;
}
function laterList() {
  const l = [];
  for (const t of ['sky2', 'sky3', 'ground2', 'wall2', 'ground3', 'wall3', 'sky_theatre', 'sky_windows', 'sky_sunrise', 'wall_theatre', 'wall_windows']) if (!tex[t]) l.push({ kind: 'tex', name: t, file: `tex/${t}.jpg`, repeat: true });
  for (const m of MODEL_FILES) if (!models[m] && has(`models/${m}.glb`)) l.push({ kind: 'model', name: m, file: `models/${m}.glb` });
  return l;
}
let laterPromise = null;

let booted = false;
async function boot() {
  if (booted) return; booted = true; // never initialise twice
  const slow = setTimeout(() => ui.loading(0, 'Still loading… a slow connection can take a minute.'), 25000);
  try { await bootInner(); } catch (e) { console.error(e); ui.loadFailed('Something went wrong while loading. Check your connection and try again.'); }
  clearTimeout(slow);
}
async function bootInner() {
  await loadSave();
  ui.syncSettings();
  for (const n of takeNotices()) ui.toast(n.text);
  try { files.list = await (await fetch('assets/list.json', { cache: 'no-cache' })).json(); } catch (e) { files.list = []; }
  for (const a of ['mus_menu', 'mus_game', 'mus_boss', 'mus_story', 'mus_hikari', 'mus_sunrise']) audio.register(a, `assets/audio/${a}.m4a`);
  for (const a of ['sfx_orb', 'sfx_dash', 'sfx_burst', 'sfx_dawn', 'sfx_hit', 'sfx_near', 'sfx_click', 'sfx_hiss']) audio.register(a, `assets/audio/${a}.mp3`);
  const failed = await loadAll(coreList(), (p) => ui.loading(p * 0.95));
  if (failed.length > 3 || failed.some((f) => /suzu|stalker/.test(f))) { ui.loadFailed(`Couldn't download ${failed.length} game file${failed.length > 1 ? 's' : ''}. Check your connection and try again.`); return; }
  ui.loading(1);
  ui.setArt();
  game = new Game(scene, camera, ui);
  director.attach(game);
  // Stage 1 preview: walkable Festival Streets. Its chase is the chapter run, and the run hands back to it.
  explore = new ExploreMode(camera, ui, {
    startChase: (idx) => startRun('stage', idx, undefined, { returnTo: 'explore' }),
    exit: () => { director.enter('menu'); ui.show('menu'); },
  });
  // checkpoint: a finished run's rewards go to IndexedDB now, and any save warning is shown
  director.on((ev) => { if (ev.type === 'runEnd') { flush(); for (const n of takeNotices()) ui.toast(n.text); } });
  menu3d = new Menu3D(game, camera);
  game.beforeBoss = () => {
    const ch = chapterMid(game.stage.id);
    if (!ch || seen(ch.id) || game.mode !== 'stage') return false;
    paused = true;
    story.play(ch.id, () => { ui.show('hud'); paused = false; last = performance.now(); game.spawnBoss(); audio.playMusic(game.stage.music); });
    return true;
  };
  if (new URLSearchParams(location.search).get('debug') === '1') { window.__game = game; window.__menu = menu3d; window.__THREE = THREE; window.__save = save; window.__renderer = renderer; window.__ui = ui; window.__director = director; window.__explore = () => explore; window.__persist = persist; window.__gyro = gyro; window.__storyP = () => story; window.__audio = audio; }
  applyQuality();
  wireGame();
  ui.show('title');
  laterPromise = loadAll(laterList());
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) navigator.serviceWorker.register('sw.js').catch(() => {});
  requestAnimationFrame(loop);
}

// Compile every shader and upload every texture before the run starts, so the first
// moth, boss or stage prop does not cause a stutter mid-run.
function prewarm() {
  const tmp = [];
  for (const [name, m] of Object.entries(models)) {
    if (!m || !m.scene) continue;
    const skinned = m.animations && m.animations.length;
    const c = skinned ? makeCharacter(name).root : cloneStatic(name);
    if (!c) continue;
    c.position.set(0, 0.5, camera.position.z - 6); scene.add(c); tmp.push(c);
  }
  for (const t of ['crates', 'lantern', 'gear', 'bamboo', 'low']) { try { const o = makeObstacle(t); const r = o && (o.root || o.mesh || o); if (r && r.isObject3D) { r.position.set(0, 0.5, camera.position.z - 6); scene.add(r); tmp.push(r); } } catch (e) {} }
  for (const t of Object.values(tex)) if (t && t.isTexture) renderer.initTexture(t);
  renderer.compile(scene, camera);
  if (composer && QUALITY[quality].bloom) composer.render(); else renderer.render(scene, camera);
  for (const c of tmp) scene.remove(c);
}

// -------- game wiring --------
let lastRun = null;
let menu3d = null;
const MENU_LIVE = ['menu'];
function continueIndex() { const s = save.data; let i = Math.min(STAGES.length - 1, (s.unlocked.stage || 1) - 1); return i; }
function refreshContinue() {
  const i = continueIndex(); const st = STAGES[i]; const el = document.getElementById('m-cont-sub'); if (el) el.textContent = (save.data.stats.runs ? 'Chapter ' + (i + 1) + ' · ' : 'Begin · ') + st.name;
  const fresh = (save.data.unlocked.stage || 1) <= 1 && !save.data.stats.runs;
  const ns = document.getElementById('m-new-sub'); if (ns) ns.textContent = fresh ? 'start the story' : save.data.unlocked.survival ? 'Endless Pursuit · progress kept' : 'Chapter 1 again · progress kept';
  const ds = document.getElementById('m-diff-sub'); if (ds) ds.textContent = diffOf(save.data.difficulty).name;
  const rb = document.getElementById('m-raids'); if (rb) rb.classList.toggle('locked', !save.data.unlocked.survival);
}
let story = null;
async function startRun(mode, idx, variant, opts = {}) {
  if (mode === 'stage' && idx === 0 && !seen('prologue')) { story.play('prologue', () => startRun(mode, idx, variant, opts)); return; }
  let heroId = save.data.hero; if (heroId === 'kenta' && !save.data.unlocked.kenta) heroId = 'suzu';
  const needs = mode === 'stage' && idx > 0 || heroId === 'kenta' || mode === 'survival';
  if (needs && laterPromise) { ui.show('loading'); ui.loading(0.5); await laterPromise; }
  lastRun = { mode, idx, variant, opts };
  if (explore && explore.active) explore.leave();
  game.start(mode, idx, heroId, variant);
  if (opts.returnTo) director.run.returnTo = opts.returnTo;
  applyQuality();
  prewarm();
  paused = false; runStartedAt = performance.now(); perf.aq.slow = 0; perf.aq.fast = 0;
}
let paused = false;
function wireGame() {
  story = new Story(ui);
  const showResults = ui.results.bind(ui);
  ui.results = (r) => {
    if (director.run && director.run.returnTo === 'explore') { director.enter('explore'); explore.onChaseEnd(!!r.cleared); return; }
    const ch = r.cleared && r.mode === 'stage' && chapterAfter(r.stage.id);
    if (ch && !seen(ch.id)) { setTimeout(() => story.play(ch.id, () => { showResults(r); }), 300); }
    else showResults(r);
  };
  ui.hooks.storymenu = () => {
    const L = document.getElementById('story-list'); L.innerHTML = '';
    const sec = (t) => { const d = document.createElement('div'); d.className = 'story-sec'; d.textContent = t; L.appendChild(d); };
    const card = (ch, open, lockMsg, sub) => {
      const b = document.createElement('button'); b.className = 'story-card' + (open ? '' : ' locked');
      b.style.backgroundImage = `url(assets/story/${ch.panels[0].img}.jpg)`;
      b.innerHTML = `<span>${open ? (ch.sub ? ch.title + ' · ' + ch.sub : ch.title) : '???'}</span><small>${open ? (sub || 'Tap to read') : lockMsg}</small>`;
      b.onclick = () => { if (!open) return ui.toast(lockMsg); story.play(ch.id, () => ui.show('storymenu')); };
      L.appendChild(b);
    };
    sec('THE LAST LANTERN');
    for (const ch of CHAPTERS) card(ch, ch.id === 'prologue' || seen(ch.id), 'Keep playing the story to unlock');
    sec('MEMORIES · collect all 3 memory fragments in a district');
    for (const m of MEMORIES) { const n = (save.data.fragments && save.data.fragments[m.stage] || []).length; card(m, n >= 3 || seen(m.id), `${n}/3 fragments found in this district`, ''); }
  };

  ui.hooks.startNow = (mode, idx, variant) => startRun(mode, idx, variant); // direct start (tests, retry)
  ui.hooks.play = (mode, idx, variant) => ui.pickDifficulty(() => startRun(mode, idx, variant));
  ui.hooks.awaken = () => { if (!paused) game.awaken(); };
  ui.hooks.release = (id) => { if (!paused) game.release(id); };
  ui.hooks.skill = () => { if (!paused) game.useHeldSkill(); };
  ui.hooks.dress = () => { if (menu3d) { menu3d.heroId = null; } };
  ui.hooks.strikeDown = () => { if (!paused) game.strikeDown(); };
  ui.hooks.strikeUp = () => { if (!paused) game.strikeUp(); };
  ui.hooks.item = (i) => { if (!paused && game.state === 'run') game.useSlot(i); };
  ui.hooks.ability = (id) => { if (!paused && game.useAbility(id) === false) { /* not ready */ } };
  ui.hooks.pause = () => { if (game.state === 'idle') return; paused = true; audio.suspend(); ui.show('pause'); };
  ui.hooks.resume = () => { paused = false; audio.resume(); ui.show('hud'); last = performance.now(); };
  ui.hooks.restart = () => { audio.resume(); if (lastRun) { if (lastRun.variant === 'raid') { const d = save.data; if (!(d.raid && d.raid.keys > 0)) { ui.toast('No raid key left'); return; } d.raid.keys--; persist(); } startRun(lastRun.mode, lastRun.idx, lastRun.variant); } };
  ui.hooks.next = () => { if (lastRun) startRun('stage', lastRun.idx + 1); };
  ui.hooks.quit = () => { audio.resume(); paused = false; const back = director.run && !director.run.finished && director.run.returnTo === 'explore'; director.abandon('quit'); game.cleanup(); game.state = 'idle'; if (back) { director.enter('explore'); explore.enter(); } else ui.show('menu'); };
  ui.hooks.quality = () => { const q = save.data.settings.quality; quality = QUALITY[q] ? q : 'high'; applyQuality(); };
  ui.hooks.screen = (name) => {
    if (name !== 'hud' && name !== 'pause') director.enter(name);
    if (name !== 'loading') audio.unlock();
    if (MENU_LIVE.includes(name)) { if (menu3d.enter()) { document.getElementById('s-menu').classList.add('live'); applyQuality(); } refreshContinue(); }
    else if (name === 'hud' || name === 'story' || name === 'loading' || name === 'explore') { menu3d.leave(); }
  };
  document.getElementById('m-continue').addEventListener('click', () => { audio.sfx('sfx_click', 0.6); menu3d.react('cont'); const i = continueIndex(); setTimeout(() => ui.pickDifficulty(() => startRun('stage', i)), 350); });
  // NEW RUN: a fresh attempt that never touches saved progress. First time ever it starts the story.
  document.getElementById('m-new').addEventListener('click', () => {
    audio.sfx('sfx_click', 0.6); menu3d.react('newgame');
    const fresh = (save.data.unlocked.stage || 1) <= 1 && !save.data.stats.runs;
    if (fresh) return setTimeout(() => story.play('prologue', () => ui.pickDifficulty(() => startRun('stage', 0))), 300);
    if (save.data.unlocked.survival) return ui.pickDifficulty(() => startRun('survival', 0, 'pursuit'));
    ui.pickDifficulty(() => startRun('stage', 0));
  });
  document.getElementById('m-explore').addEventListener('click', async () => {
    audio.sfx('sfx_click', 0.6);
    const go = async () => {
      // the district's own art downloads the first time the player walks in
      const art = explore.scene ? [] : explore.artList().filter((it) => has(`${it.file}`));
      if (laterPromise || art.length) { ui.show('loading'); ui.loading(0.3); await Promise.all([laterPromise, loadAll(art, (p) => ui.loading(0.3 + p * 0.65))]); }
      director.enter('explore'); explore.enter();
    };
    if (!seen('prologue')) story.play('prologue', go); else go();
  });
  document.getElementById('m-diff').addEventListener('click', () => { audio.sfx('sfx_click', 0.6); ui.pickDifficulty(null); });
  for (const b of document.querySelectorAll('#s-menu [data-r]')) b.addEventListener('pointerenter', () => menu3d.react(b.dataset.r));
}

// -------- input --------
// tilt steering chosen earlier: iPhone needs a tap before it sends motion again, so ask on the first tap
let tiltTried = false;
function wakeTilt() {
  if (tiltTried || !save.data || !save.data.settings || save.data.settings.steerMode !== 'tilt' || gyro.onEvent) return; tiltTried = true;
  const DOE = window.DeviceOrientationEvent; if (!DOE) return;
  if (typeof DOE.requestPermission === 'function') DOE.requestPermission().then((r) => { if (r === 'granted') gyro.listen(); }).catch(() => {});
  else gyro.listen();
}
const unlockOnce = () => { audio.unlock(); wakeTilt(); };
addEventListener('pointerdown', unlockOnce, { passive: true });
addEventListener('touchend', unlockOnce, { passive: true });
canvas.addEventListener('pointerdown', (e) => { if (ui.current === 'menu' && menu3d && menu3d.active) { menu3d.react(['cont', 'newgame', 'inventory', 'storymenu'][Math.floor(Math.random() * 4)]); return; } if (game && !paused) game.pointerDown(e.clientX, e.clientY); });
addEventListener('pointermove', (e) => { if (game && !paused) game.pointerMove(e.clientX, e.clientY); });
addEventListener('pointerup', () => game && game.pointerUp());
addEventListener('pointercancel', () => game && game.pointerUp());
document.getElementById('s-hud').addEventListener('pointerdown', (e) => { if (e.target.closest('button')) return; if (game && !paused) game.pointerDown(e.clientX, e.clientY); });
addEventListener('keydown', (e) => {
  if (!game || game.state === 'idle') return;
  if (e.key === 'ArrowLeft' || e.key === 'a') game.steerKey(-1);
  if (e.key === 'ArrowRight' || e.key === 'd') game.steerKey(1);
  if (e.key === 'ArrowUp' || e.key === 'w' || e.key === ' ') { game.keyHold = true; if (!e.repeat) game.jump(); }
  if (e.key === 'ArrowDown' || e.key === 's') game.slide();
  if ((e.key === 'f' || e.key === 'j') && !e.repeat) game.strikeDown();
  if (e.key === 'r') game.awaken(); if (e.key === 'g') game.useHeldSkill();
  const rel = { '8': 'focus', '9': 'wave', '0': 'nova', '-': 'barrage' }[e.key]; if (rel) game.release(rel);
  if (e.key === 'q') game.roll(-1); if (e.key === 'e') game.roll(1);
  if (e.key === '1') game.useAbility('dash'); if (e.key === '2') game.useAbility('burst'); if (e.key === '3') game.useAbility('dawn');
  const slot = { '4': 0, '5': 1, '6': 2, '7': 3, z: 0, x: 1, c: 2, v: 3 }[e.key]; if (slot !== undefined && !paused) game.useSlot(slot);
  if (e.key === 'Escape') ui.hooks.pause();
});
addEventListener('keyup', (e) => { if (game && (e.key === 'ArrowUp' || e.key === 'w' || e.key === ' ')) game.keyHold = false; if (game && (e.key === 'f' || e.key === 'j')) game.strikeUp(); });
document.addEventListener('gesturestart', (e) => e.preventDefault());
document.addEventListener('touchmove', (e) => { if (!e.target.closest('.panel, .mh-scroll')) e.preventDefault(); }, { passive: false });
document.addEventListener('dblclick', (e) => e.preventDefault());
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { audio.suspend(); if (game && game.state !== 'idle' && !paused) ui.hooks.pause(); }
  else if (!paused) audio.resume();
});

// -------- loop --------
let last = performance.now(), acc = 0, lastRender = 0;
const perf = { frames: 0, t0: performance.now(), avg: 16.7, fps: 0, aq: makeAutoQuality('high') };
function loop(now) {
  requestAnimationFrame(loop);
  let dt = Math.min(0.1, (now - last) / 1000); last = now;
  const active = ui.current === 'hud' || ui.current === 'pause';
  if (explore && explore.active && ui.current === 'explore') {
    const fm = now - lastRender; lastRender = now;
    explore.update(dt); renderer.info.reset(); explore.render(renderer);
    if (debugOn) { if (fm < 1000) frameLog[frameLogN++ % frameLog.length] = fm; const pc = framePercentiles(), i = renderer.info.render; ui.debug(`FPS ${(1000 / Math.max(1, fm)).toFixed(0)}  frame ${fm.toFixed(1)} ms\nlast ${pc.n} frames: p50 ${pc.p50} p95 ${pc.p95} p99 ${pc.p99} ms\ndraw calls ${i.calls}  tris ${i.triangles}\nexplore  dpr ${renderer.getPixelRatio().toFixed(2)}\nv${VERSION}`); }
    return;
  }
  if (game && !active && menu3d && menu3d.active && ui.current === 'menu') {
    menu3d.update(dt);
    draw();
    return;
  }
  if (!game || !active) return;
  const frameMs = now - lastRender; lastRender = now;
  if (!paused) {
    // Variable step split into sub-steps of at most 1/60 s: motion advances every
    // displayed frame, so 60, 90 and 120 Hz screens all stay smooth (no judder).
    const n = Math.min(6, Math.max(1, Math.ceil(dt / TUNING.fixedStep - 0.01)));
    const h = dt / n;
    for (let k = 0; k < n; k++) game.step(h);
  }
  renderer.info.reset();
  if (shadowsOn && game.p) { const p = game.p, sun = game.world.sun; sun.position.set(p.x - 6, 10, p.z - 8 + 4); sun.target.position.set(p.x, 0, p.z + 4); sun.target.updateMatrixWorld(); }
  draw();
  // perf + auto quality
  perf.frames++;
  if (now - perf.t0 > 2000) {
    perf.fps = perf.frames * 1000 / (now - perf.t0); perf.avg = (now - perf.t0) / perf.frames; perf.frames = 0; perf.t0 = now;
    // Auto quality: ignore the first 4 s of a run (loading hitches), then step down a tier after
    // two slow 2-second windows, and back up after a sustained fast stretch (autoquality.js).
    if (save.data.settings.quality === 'auto' && !paused && game.state === 'run' && now - runStartedAt > 4000) {
      perf.aq.tier = quality;
      const t = autoQualityWindow(perf.aq, perf.avg, now / 1000);
      if (t) { quality = t; applyQuality(); }
    }
  }
  if (debugOn) {
    const i = renderer.info.render;
    if (!paused && frameMs < 1000) { frameLog[frameLogN++ % frameLog.length] = frameMs; }
    const pc = framePercentiles();
    ui.debug(`FPS ${perf.fps.toFixed(1)}  frame ${frameMs.toFixed(1)} ms\nlast ${pc.n} frames: p50 ${pc.p50} p95 ${pc.p95} p99 ${pc.p99} ms\ndraw calls ${i.calls}  tris ${i.triangles}\nquality ${quality}  dpr ${renderer.getPixelRatio().toFixed(2)}\nv${VERSION}${game.stage ? '  ' + game.stage.id : ''}`);
  }
}
const debugOn = new URLSearchParams(location.search).get('debug') === '1';
// ?debug=1: frame-time percentiles over the last ~10 s of play, for the device baseline
const frameLog = new Float32Array(600); let frameLogN = 0, pcCache = null, pcAt = 0;
function framePercentiles() {
  if (pcCache && frameLogN - pcAt < 30) return pcCache;
  const n = Math.min(frameLogN, frameLog.length), v = Array.from(frameLog.subarray(0, n)).sort((x, y) => x - y);
  const q = (k) => (n ? v[Math.min(n - 1, Math.floor(k * n))].toFixed(1) : '-');
  pcAt = frameLogN; pcCache = { n, p50: q(0.5), p95: q(0.95), p99: q(0.99) };
  if (window.__game) window.__frames = { ...pcCache, quality, stage: game && game.stage && game.stage.id };
  return pcCache;
}
boot();
