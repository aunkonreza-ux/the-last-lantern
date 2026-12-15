import { CHASE, STATUS } from './gamechase.js';
import { STAGES, HEROES, PURSUERS, ACHIEVEMENTS, SURVIVAL, VERSION } from './config.js';
import { save, persist, resetSave } from './save.js';
import { images } from './assets.js';
import { audio } from './audio.js';
import { SKILLS, UP_COST, MAX_LV, COSMETICS, P as PROG, lv, skillDur, buyUpgrade, owns, buyCos, equip, equipped } from './progress.js';
import { DIFFICULTY, DIFF_ORDER, diffOf } from './difficulty.js';
import { Boards } from './boards.js';
import { gyro } from './gyro.js';
import { haptics } from './haptics.js';
import { ITEMS, KEY_ITEMS, CATS, RARITY, KIND, count, hotbar, setSlot, iconStyle } from './items.js';

export const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];

export class UI {
  constructor() {
    this.current = 'loading'; this.prev = 'menu'; this.hooks = {};
    this.hudCache = {};
    $('#ver').textContent = VERSION;
    document.addEventListener('click', (e) => {
      const b = e.target.closest('[data-go]'); if (!b) return;
      audio.sfx('sfx_click', 0.6);
      const go = b.dataset.go;
      if (go === 'back') this.show(this.prev === 'pause' ? 'pause' : 'menu');
      else this.show(go);
    });
    $('#s-title').addEventListener('click', () => { audio.sfx('sfx_click', 0.6); this.show('menu'); });
    // pause
    $('#btn-pause').addEventListener('pointerdown', (e) => { e.stopPropagation(); this.hooks.pause && this.hooks.pause(); });
    $('#p-resume').addEventListener('click', () => this.hooks.resume && this.hooks.resume());
    $('#p-restart').addEventListener('click', () => this.hooks.restart && this.hooks.restart());
    $('#p-quit').addEventListener('click', () => this.hooks.quit && this.hooks.quit());
    // results
    $('#r-retry').addEventListener('click', () => this.hooks.restart && this.hooks.restart());
    $('#r-next').addEventListener('click', () => this.hooks.next && this.hooks.next());
    $('#r-menu').addEventListener('click', () => this.hooks.quit && this.hooks.quit());
    $('#r-share').addEventListener('click', () => this.share());
    // abilities
    for (const b of $$('.ab')) {
      b.addEventListener('pointerdown', (e) => { e.stopPropagation(); e.preventDefault(); this.hooks.ability && this.hooks.ability(b.dataset.ab); });
    }
    const sb = $('#ab-strike');
    sb.addEventListener('pointerdown', (e) => { e.stopPropagation(); e.preventDefault(); sb.classList.add('held'); this.hooks.strikeDown && this.hooks.strikeDown(); });
    for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) sb.addEventListener(ev, (e) => { e.stopPropagation(); if (!sb.classList.contains('held')) return; sb.classList.remove('held'); this.hooks.strikeUp && this.hooks.strikeUp(); });
    $('#ab-awaken').addEventListener('pointerdown', (e) => { e.stopPropagation(); e.preventDefault(); this.hooks.awaken && this.hooks.awaken(); });
    for (const b of $$('#retal [data-rel]')) b.addEventListener('pointerdown', (e) => { e.stopPropagation(); e.preventDefault(); this.hooks.release && this.hooks.release(b.dataset.rel); });
    $('#skill-slot').addEventListener('pointerdown', (e) => { e.stopPropagation(); e.preventDefault(); this.hooks.skill && this.hooks.skill(); });
    this.bindSettings();
    if (new URLSearchParams(location.search).get('debug') === '1') $('#debug').classList.remove('hidden');
  }

  setArt() {
    const k = images.keyart; if (k) { $('#s-title').style.backgroundImage = `url(${k})`; $('#s-menu').style.backgroundImage = `url(${k})`; }
    if (images.logo) { $('#title-logo').src = images.logo; $('#menu-logo').src = images.logo; }
    this.refreshMenuHero();
  }
  refreshMenuHero() { const h = HEROES[save.data.hero] || HEROES.suzu; if (images[h.portrait]) $('#menu-portrait').src = images[h.portrait]; }

  show(name) {
    if (name === this.current) return;
    if (name === 'settings') this.prev = this.current; else if (name !== 'pause') this.prev = this.current;
    for (const s of $$('.screen')) s.classList.remove('show');
    const el = $('#s-' + name); if (el) el.classList.add('show');
    this.current = name;
    document.body.classList.toggle('on-hud', name === 'hud');
    if (name === 'stages') this.renderStages();
    if (name === 'chars') this.renderChars();
    if (name === 'records') this.renderRecords();
    if (name === 'boards') this.renderBoards();
    if (name === 'storymenu' && this.hooks.storymenu) this.hooks.storymenu();
    if (name === 'settings') this.syncSettings();
    if (name === 'inventory') this.renderInventory();
    if (name === 'upgrades') this.renderUpgrades();
    if (name === 'wardrobe') this.renderWardrobe();
    if (name === 'raids') this.renderRaids();
    if (name === 'menu') { this.refreshMenuHero(); audio.playMusic('mus_menu'); }
    if (name === 'hud') { this.applyHanded(); this.renderHotbar(); }
    this.hooks.screen && this.hooks.screen(name);
  }

  loading(p, text) { $('#load-bar').style.width = Math.round(p * 100) + '%'; $('#load-text').textContent = text || `Loading… ${Math.round(p * 100)}%`; }
  loadFailed(msg) { $('#load-text').textContent = msg; const b = $('#load-retry'); b.classList.remove('hidden'); b.onclick = () => location.reload(); }

  renderStages() {
    const L = $('#stage-list'); L.innerHTML = '';
    STAGES.forEach((st, i) => {
      const locked = i + 1 > save.data.unlocked.stage;
      const b = document.createElement('button');
      b.className = 'card-stage' + (locked ? ' locked' : '');
      b.style.backgroundImage = `url(assets/ui/card_${st.sky}.jpg)`;
      b.innerHTML = `<div class="best">BEST ${save.data.best[st.id] || 0}${save.data.bestRank[st.id] ? ' · ' + save.data.bestRank[st.id] : ''}</div><div class="n">${st.name}</div><div class="small">${locked ? 'Clear the previous stage to unlock' : st.sub}</div>`;
      b.onclick = () => { if (locked) return this.toast('Clear the previous stage first'); audio.sfx('sfx_click', 0.6); this.hooks.play('stage', i); };
      L.appendChild(b);
    });
    const locked = !save.data.unlocked.survival;
    const b = document.createElement('button');
    b.className = 'card-stage' + (locked ? ' locked' : '');
    b.style.backgroundImage = `url(assets/ui/card_sky3.jpg)`; b.style.backgroundPosition = '30% 50%';
    b.innerHTML = `<div class="best">BEST ${save.data.best.survival || 0}</div><div class="n">Endless Pursuit</div><div class="small">${locked ? 'Clear Festival Streets to unlock' : 'Run, gather energy, AWAKEN and turn on them. Endless cycles.'}</div>`;
    b.onclick = () => { if (locked) return this.toast('Clear Festival Streets to unlock'); audio.sfx('sfx_click', 0.6); this.hooks.play('survival', 0, 'pursuit'); };
    L.appendChild(b);
    const rc = document.createElement('button'); const rb = PROG().race;
    rc.className = 'card-stage' + (locked ? ' locked' : ''); rc.style.backgroundImage = `url(assets/ui/card_sky2.jpg)`;
    rc.innerHTML = `<div class="best">BEST ${rb.best || 0} m${rb.bestRank ? ' · best place ' + rb.bestRank : ''}</div><div class="n">Nine Lanterns Race</div><div class="small">${locked ? 'Clear Festival Streets to unlock' : 'You and 8 rival couriers. Last lantern still running wins.'}</div>`;
    rc.onclick = () => { if (locked) return this.toast('Clear Festival Streets to unlock'); audio.sfx('sfx_click', 0.6); this.hooks.play('survival', 0, 'race'); };
    L.appendChild(rc);
  }

  renderChars() {
    const L = $('#char-list'); L.innerHTML = '';
    for (const h of Object.values(HEROES)) {
      const locked = h.id === 'kenta' && !save.data.unlocked.kenta;
      const d = document.createElement('button');
      d.className = 'char' + (save.data.hero === h.id ? ' sel' : '') + (locked ? ' locked' : '');
      d.innerHTML = `<img src="${images[h.portrait] || ''}" alt=""><div class="info"><div class="nm">${locked ? '???' : h.name}</div><div class="ds">${locked ? 'Clear The River of Names to unlock.' : h.title + '. ' + h.blurb}</div>${save.data.hero === h.id ? '<span class="tag">SELECTED</span>' : (locked ? '' : '<span class="tag">TAP TO SELECT</span>')}</div>`;
      d.onclick = () => { if (locked) return this.toast('Clear The River of Names to unlock Kenta'); save.data.hero = h.id; persist(); audio.sfx('sfx_click', 0.6); this.renderChars(); };
      L.appendChild(d);
    }
    for (const p of Object.values(PURSUERS)) {
      const d = document.createElement('div'); d.className = 'char';
      d.innerHTML = `<img src="${images[p.portrait] || ''}" alt=""><div class="info"><div class="nm" style="color:#ff9ae0">${p.name}</div><div class="ds">${p.blurb}</div></div>`;
      L.appendChild(d);
    }
  }

  // ---------------- difficulty picker ----------------
  pickDifficulty(go) {
    let cur = DIFF_ORDER.includes(save.data.difficulty) ? save.data.difficulty : 'normal';
    const back = this.current === 'difficulty' ? 'menu' : this.current;
    const L = $('#diff-list');
    const draw = () => {
      L.innerHTML = '';
      for (const id of DIFF_ORDER) {
        const D = DIFFICULTY[id]; const b = document.createElement('button');
        b.className = 'diff' + (id === cur ? ' sel' : ''); b.style.setProperty('--c', D.color); b.dataset.d = id;
        b.innerHTML = `<div class="dn">${D.name}</div><div class="dm">×${D.mult} score</div><div class="dd">${D.desc}<br><span class="dx">${D.expect}</span></div><div class="dl"><span class="pips">${[1, 2, 3, 4, 5].map((k) => `<i class="${k <= D.pips ? 'on' : ''}"></i>`).join('')}</span><span>Challenge: ${D.challenge}</span></div>`;
        b.onclick = () => { cur = id; audio.sfx('sfx_click', 0.5); draw(); };
        L.appendChild(b);
      }
      $('#diff-go').textContent = go ? 'RUN ON ' + DIFFICULTY[cur].name.toUpperCase() : 'SET ' + DIFFICULTY[cur].name.toUpperCase();
    };
    draw();
    $('#diff-go').onclick = () => { save.data.difficulty = cur; persist(); audio.sfx('sfx_click', 0.6); if (go) go(cur); else { this.show('menu'); this.toast('Difficulty: ' + DIFFICULTY[cur].name); } };
    $('#diff-back').onclick = () => this.show(back === 'loading' ? 'menu' : back);
    this.show('difficulty');
  }

  // ---------------- leaderboards ----------------
  renderBoards(sel) {
    const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const cur = sel || this._board || (DIFF_ORDER.includes(save.data.difficulty) ? save.data.difficulty : 'normal'); this._board = cur;
    const T = $('#board-tabs'); T.innerHTML = '';
    for (const id of DIFF_ORDER) { const b = document.createElement('button'); b.textContent = DIFFICULTY[id].name; b.style.setProperty('--c', DIFFICULTY[id].color); if (id === cur) b.className = 'sel'; b.onclick = () => { audio.sfx('sfx_click', 0.4); this.renderBoards(id); }; T.appendChild(b); }
    const nm = $('#board-name'); nm.value = save.data.playerName || 'Courier';
    nm.onchange = () => { save.data.playerName = nm.value.trim().slice(0, 14) || 'Courier'; persist(); };
    const MODES = [['all', 'All'], ['survival', 'Endless'], ['race', 'Race'], ['story', 'Chapters']];
    const mode = this._bmode || 'all'; const M = $('#board-modes'); M.innerHTML = '';
    for (const [k, l] of MODES) { const b = document.createElement('button'); b.textContent = l; if (k === mode) b.className = 'sel'; b.onclick = () => { this._bmode = k; this.renderBoards(cur); }; M.appendChild(b); }
    const inMode = (r) => mode === 'all' || (mode === 'story' ? !['survival', 'race', 'cpu'].includes(r.mode) : r.mode === mode);
    const cpu = $('#board-cpu'); if (save.data.boardCpu === undefined) save.data.boardCpu = true; cpu.checked = !!save.data.boardCpu;
    cpu.onchange = () => { save.data.boardCpu = cpu.checked; persist(); this.renderBoards(cur); };
    const mine = Boards.list(cur, false).filter(inMode); const pb = mine[0];
    const modeName = { survival: 'Endless', race: 'Race' };
    $('#board-pb').textContent = pb ? `Your best on ${DIFFICULTY[cur].name}: ${pb.score.toLocaleString()} · ${pb.distance} m · ${pb.days} day${pb.days > 1 ? 's' : ''}` : `No ${mode === 'all' ? '' : MODES.find((m) => m[0] === mode)[1] + ' '}run on ${DIFFICULTY[cur].name} yet.`;
    const rows = Boards.list(cur, !!save.data.boardCpu && mode !== 'story').filter((r) => r.cpu ? (mode === 'all' || mode === 'survival') : inMode(r)).slice(0, 20);
    $('#board-list').innerHTML = rows.length ? '<table><tr><th>#</th><th>Name</th><th style="text-align:right">Score</th><th style="text-align:right">Dist</th><th style="text-align:right">Days</th><th style="text-align:right">Date</th></tr>' +
      rows.map((r, i) => `<tr class="${r.me ? 'me' : 'cpu'}"><td>${i + 1}</td><td>${esc(r.name)}${r.cpu ? '<span class="tag">CPU</span>' : `<span class="tag">${modeName[r.mode] || 'Chapter'}</span>`}</td><td class="n">${r.score.toLocaleString()}</td><td class="n">${r.distance} m</td><td class="n">${r.days}</td><td class="n">${r.date ? r.date.slice(5) : '—'}</td></tr>`).join('') + '</table>' : '<div class="small" style="opacity:.7;padding:12px 0">No scores here yet. Finish a run on this difficulty to get on the board.</div>';
  }

  renderRecords() {
    const s = save.data;
    let h = '<table>';
    for (const st of STAGES) h += `<tr><td>${st.name}</td><td>${s.best[st.id] || 0}</td></tr>`;
    h += `<tr><td>Survival</td><td>${s.best.survival || 0}</td></tr><tr><td>Longest run</td><td>${s.stats.bestDistance} m</td></tr><tr><td>Runs played</td><td>${s.stats.runs}</td></tr><tr><td>Lumen collected</td><td>${s.stats.lumen}</td></tr></table>`;
    h += '<h2 style="font-size:18px;margin:6px 0">ACHIEVEMENTS</h2>';
    for (const a of ACHIEVEMENTS) { const got = !!s.achievements[a.id]; h += `<div class="ach ${got ? 'got' : ''}"><div class="ic">${got ? '★' : '·'}</div><div>${a.name}<small>${a.desc}</small></div></div>`; }
    $('#records').innerHTML = h;
  }

  bindSettings() {
    const s = () => save.data.settings;
    $('#set-music').addEventListener('input', (e) => { s().music = +e.target.value; audio.applySettings(); persist(); });
    for (const [id, k] of [['#set-master', 'master'], ['#set-monsters', 'monsters'], ['#set-steer', 'steer'], ['#set-swipe', 'swipe']]) $(id).addEventListener('input', (e) => { s()[k] = +e.target.value; audio.applySettings(); persist(); });
    for (const [id, k] of [['#set-noflash', 'noFlash'], ['#set-reducemotion', 'reduceMotion'], ['#set-contrast', 'hiContrast'], ['#set-assist', 'assistTurns']]) $(id).addEventListener('change', (e) => { s()[k] = e.target.checked; persist(); this.applyAccess(); });
    for (const b of $$('#set-tipsize button')) b.addEventListener('click', () => { s().tipSize = +b.dataset.v; persist(); this.syncSettings(); });
    $('#set-sfx').addEventListener('input', (e) => { s().sfx = +e.target.value; audio.applySettings(); persist(); });
    $('#set-sfx').addEventListener('change', () => audio.sfx('sfx_orb', 0.6));
    $('#set-mute').addEventListener('change', (e) => { s().mute = e.target.checked; audio.applySettings(); persist(); });
    $('#set-reducefx').addEventListener('change', (e) => { s().reduceFx = e.target.checked; document.body.classList.toggle('reduce-fx', s().reduceFx); persist(); });
    $('#set-left').addEventListener('change', (e) => { s().leftHanded = e.target.checked; this.applyHanded(); persist(); });
    for (const k of ['slide', 'roll', 'autoVault', 'holdJump', 'strikeBtn']) { const el = $('#set-mv-' + k); if (el) el.addEventListener('change', (e) => { s()[k] = e.target.checked; persist(); this.applyHanded(); }); }
    for (const b of $$('#set-quality button')) b.addEventListener('click', () => { s().quality = b.dataset.q; persist(); this.syncSettings(); this.hooks.quality && this.hooks.quality(); });
    // ---- controls: touch or tilt, calibration, haptics ----
    for (const b of $$('#set-steermode button')) b.addEventListener('click', async () => {
      if (b.dataset.v === 'tilt') {
        $('#set-gyro-msg').textContent = 'Asking for motion access...';
        const ok = await gyro.enable(); // this tap is what lets iPhone ask for permission
        s().steerMode = ok ? 'tilt' : 'touch'; $('#set-gyro-msg').textContent = gyro.msg;
      } else { s().steerMode = 'touch'; gyro.stopListen(); gyro.active = false; $('#set-gyro-msg').textContent = 'Touch steering: drag your finger left and right.'; }
      persist(); this.syncSettings();
    });
    $('#set-calibrate').addEventListener('click', () => { if (!gyro.seen) { $('#set-gyro-msg').textContent = 'No tilt readings yet. Pick TILT again to allow motion access.'; return; } gyro.calibrate(); $('#set-gyro-msg').textContent = 'Calibrated. This is now "straight ahead".'; });
    for (const b of $$('#set-gyrosens button')) b.addEventListener('click', () => { s().gyroSens = b.dataset.v; persist(); this.syncSettings(); });
    $('#set-gyrodead').addEventListener('input', (e) => { s().gyroDead = +e.target.value; persist(); });
    $('#set-gyroauto').addEventListener('change', (e) => { s().gyroAutoCal = e.target.checked; persist(); });
    $('#set-haptics').addEventListener('change', (e) => {
      s().haptics = e.target.checked; persist();
      if (e.target.checked) { if (haptics.supported) haptics.fire('counter'); else $('#set-haptics-msg').textContent = 'This browser does not support vibration (iPhone browsers do not), so nothing will happen here. The setting is saved for other devices.'; }
    });
    $('#set-meter').addEventListener('change', (e) => { s().showMeter = e.target.checked; persist(); });
    $('#set-retips').addEventListener('click', () => { save.data.tips = {}; persist(); this.toast('Control tips will show again'); });
    $('#reset-save').addEventListener('click', () => {
      if (this._resetArm) { resetSave(); this.toast('Progress reset'); this._resetArm = false; $('#reset-save').textContent = 'Reset progress'; }
      else { this._resetArm = true; $('#reset-save').textContent = 'Tap again to confirm'; setTimeout(() => { this._resetArm = false; $('#reset-save').textContent = 'Reset progress'; }, 3000); }
    });
  }
  syncSettings() {
    const s = save.data.settings;
    $('#set-music').value = s.music; $('#set-sfx').value = s.sfx; $('#set-mute').checked = s.mute;
    $('#set-master').value = s.master ?? 1; $('#set-monsters').value = s.monsters ?? 0.9; $('#set-steer').value = s.steer || 1; $('#set-swipe').value = s.swipe || 1;
    $('#set-noflash').checked = !!s.noFlash; $('#set-reducemotion').checked = !!s.reduceMotion; $('#set-contrast').checked = !!s.hiContrast; $('#set-assist').checked = !!s.assistTurns;
    for (const b of $$('#set-tipsize button')) b.classList.toggle('on', +b.dataset.v === (s.tipSize || 1));
    $('#set-quality-desc').textContent = ({ auto: 'Auto: starts on High and steps down by itself if the game runs slowly on this phone.', ultra: 'Ultra: glow, outlines and real shadows. For fast phones and computers.', high: 'High: glow and outlines, simple shadows.', medium: 'Medium: no glow, fewer particles. Smoother on mid-range phones.', low: 'Low: no glow, no outlines, fewest particles. For older phones.' })[s.quality] || '';
    this.applyAccess();
    $('#set-reducefx').checked = s.reduceFx; $('#set-left').checked = s.leftHanded;
    for (const k of ['slide', 'roll', 'autoVault', 'holdJump', 'strikeBtn']) { const el = $('#set-mv-' + k); if (el) el.checked = s[k] !== false; }
    for (const b of $$('#set-quality button')) b.classList.toggle('on', b.dataset.q === s.quality);
    document.body.classList.toggle('reduce-fx', s.reduceFx);
    const tilt = s.steerMode === 'tilt';
    for (const b of $$('#set-steermode button')) b.classList.toggle('on', b.dataset.v === (tilt ? 'tilt' : 'touch'));
    $('#set-gyro-box').classList.toggle('hidden', !tilt);
    for (const b of $$('#set-gyrosens button')) b.classList.toggle('on', b.dataset.v === (s.gyroSens || 'medium'));
    $('#set-gyrodead').value = s.gyroDead == null ? 2 : s.gyroDead; $('#set-gyroauto').checked = s.gyroAutoCal !== false;
    $('#set-haptics').checked = !!s.haptics; $('#set-meter').checked = !!s.showMeter;
  }
  applyAccess() { const s = save.data.settings; const b = document.body.classList; b.toggle('no-flash', !!s.noFlash); b.toggle('reduce-motion', !!s.reduceMotion); b.toggle('hi-contrast', !!s.hiContrast); document.documentElement.style.setProperty('--tip-scale', s.tipSize || 1); }
  applyHanded() { $('#ab-strike').classList.toggle('hidden', save.data.settings.strikeBtn === false); $('#hud-bottom').classList.toggle('left', !!save.data.settings.leftHanded); $('#hotbar').classList.toggle('right', !!save.data.settings.leftHanded); }

  // ---------- items ----------
  renderHotbar() {
    const H = $('#hotbar'); const hb = hotbar();
    if (!this._hbBuilt) {
      this._hbBuilt = true;
      for (let i = 0; i < 4; i++) {
        const b = document.createElement('button'); b.className = 'hb'; b.dataset.slot = i;
        b.addEventListener('pointerdown', (e) => { e.stopPropagation(); e.preventDefault(); this.hooks.item && this.hooks.item(i); });
        H.appendChild(b);
      }
    }
    [...H.children].forEach((b, i) => {
      const id = hb[i]; const n = id ? count(id) : 0;
      b.className = 'hb' + (!id ? ' empty' : n <= 0 ? ' none' : '');
      b.style.cssText = id ? iconStyle(id) : '';
      b.innerHTML = id ? `<div class="cd"></div><i>${i + 1}</i><b>${n}</b>` : '';
      b.setAttribute('aria-label', id ? `${ITEMS[id].name}, ${n} left` : 'Empty slot');
    });
    this.hudCache.itemcd = -1;
  }
  itemGet(id, n, total, story) {
    const it = ITEMS[id]; const el = $('#itemget');
    el.style.setProperty('--rc', RARITY[it.rarity].color);
    el.innerHTML = `<div class="ic" style="${iconStyle(id)}"></div><div><div class="t1">${it.name} +${n}</div><div class="t2">${story ? 'Story item · ' : ''}${RARITY[it.rarity].name} · you have ${total} · kept between chapters</div></div>`;
    el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
    clearTimeout(this._ig); this._ig = setTimeout(() => el.classList.remove('show'), 2400);
  }
  bossName(n) { const el = $('#bossbar span'); if (el) el.textContent = n; }
  letterbox(on) { document.body.classList.toggle('letterbox', !!on); }
  slashFx() { if (save.data.settings.reduceFx) return; const el = $('#fx-slash'); el.classList.remove('go'); void el.offsetWidth; el.classList.add('go'); }
  renderInventory(tab, sel) {
    this.invTab = tab || this.invTab || 'weapons';
    const T = $('#inv-tabs'); T.innerHTML = '';
    for (const [id, label] of CATS) {
      const b = document.createElement('button'); b.textContent = label; b.className = id === this.invTab ? 'on' : '';
      b.onclick = () => { audio.sfx('sfx_click', 0.5); this.renderInventory(id); }; T.appendChild(b);
    }
    const G = $('#inv-grid'), D = $('#inv-detail'); G.innerHTML = ''; D.innerHTML = '';
    G.className = 'inv-grid';
    if (this.invTab === 'key') {
      G.className = 'inv-list';
      for (const k of KEY_ITEMS) {
        const open = k.need(); const d = document.createElement('div'); d.className = 'inv-key' + (open ? '' : ' locked');
        d.innerHTML = open ? `<img src="assets/story/${k.img}.jpg" alt=""><div><b>${k.name}</b><div class="small">${KIND[k.kind]}</div><div>${k.desc}</div></div>` : `<div style="width:84px;height:84px;border-radius:10px;background:#1a1030;display:flex;align-items:center;justify-content:center;font-size:28px">?</div><div><b>???</b><div>Keep following the story.</div></div>`;
        G.appendChild(d);
      }
      D.style.display = 'none'; return;
    }
    if (this.invTab === 'memories') {
      G.className = 'inv-list';
      for (const st of STAGES) {
        if (!st.fragments) continue;
        const got = (save.data.fragments && save.data.fragments[st.id]) || [];
        const d = document.createElement('div'); d.className = 'inv-key' + (got.length ? '' : ' locked');
        d.innerHTML = `<div style="width:84px;height:84px;border-radius:10px;background:radial-gradient(circle,#ffd070,#5a3a10 70%);display:flex;align-items:center;justify-content:center;font-weight:900;color:#140a22;font-size:20px;flex:none">${got.length}/3</div><div><b>${st.name}</b><div class="small">${KIND.chapter}</div>${(st.fragText || []).map((t, i) => `<div>${got.includes(i) ? '◆ ' + t : '◇ ???'}</div>`).join('')}</div>`;
        G.appendChild(d);
      }
      D.style.display = 'none'; return;
    }
    D.style.display = '';
    const list = Object.values(ITEMS).filter((it) => it.cat === this.invTab);
    const owned = list.filter((it) => count(it.id) > 0);
    this.invSel = sel || (list.find((it) => it.id === this.invSel) ? this.invSel : (owned[0] || list[0]).id);
    const hb = hotbar();
    for (const it of list) {
      const n = count(it.id); const c = document.createElement('button');
      c.className = 'inv-cell' + (n ? '' : ' zero') + (it.id === this.invSel ? ' sel' : '');
      c.style.cssText = iconStyle(it.id); c.style.setProperty('--rc', RARITY[it.rarity].color);
      const si = hb.indexOf(it.id);
      c.innerHTML = `${si >= 0 ? `<span class="slot">SLOT ${si + 1}</span>` : ''}<b>×${n}</b>`;
      c.onclick = () => { audio.sfx('sfx_click', 0.5); this.renderInventory(this.invTab, it.id); };
      G.appendChild(c);
    }
    const it = ITEMS[this.invSel]; const n = count(it.id); const r = RARITY[it.rarity];
    let h = `<h3>${it.name}</h3><div class="rar" style="color:${r.color}">${r.name.toUpperCase()}</div><div class="kind">${KIND[it.kind]}</div><div>${it.desc}</div><div class="ab2">${it.ability}</div><div>You have <b>${n}</b>.</div><span class="kept">Kept between chapters until you use it</span>`;
    if (it.kind !== 'relic') {
      h += '<div class="slots">' + [0, 1, 2, 3].map((i) => `<button data-s="${i}" class="${hb[i] === it.id ? 'on' : ''}">Slot ${i + 1}</button>`).join('') + '</div><div class="small" style="margin-top:4px">Put it in a quick slot to use it during a run.</div>';
    } else h += '<div class="small" style="margin-top:6px">Relics work by themselves. You don\'t need to equip them.</div>';
    D.innerHTML = h;
    for (const b of D.querySelectorAll('.slots button')) b.onclick = () => { audio.sfx('sfx_click', 0.5); setSlot(+b.dataset.s, it.id); this.renderInventory(this.invTab, it.id); };
  }

  // ---------- in-run ----------
  onRunStart(game) {
    this.hudCache = {};
    $('#bossbar').classList.add('hidden'); this.bossStagger(null);
    $('#pops').innerHTML = ''; this.prompt(null); $('#caption').classList.remove('show'); this.dawn(false); $('#fx-danger').style.opacity = 0;
    $('#ab-burst').classList.toggle('lock', !save.data.unlocked.burst);
    const lo = !!game.loopOn;
    $('#loopbar').classList.toggle('hidden', !lo); $('#ab-awaken').classList.add('hidden'); this.retaliation(null); this.skillSlot(game); this.stars(null); $('#status-chips').innerHTML = ''; this.hudCache.st = '';
    $('#raceboard').classList.toggle('hidden', game.variant !== 'race'); $('#skill-chips').innerHTML = '';
    this.show('hud');
  }
  hudLoop(g) {
    const c = this.hudCache; const set = (k, v, fn) => { if (c[k] !== v) { c[k] = v; fn(v); } };
    set('lpE', Math.floor(g.awakened ? g.bank : g.energy), (v) => $('#lp-energy').textContent = (g.awakened ? 'BANK ' : 'ENERGY ') + v);
    set('lpM', g.energyMult().toFixed(1), (v) => $('#lp-mult').textContent = '×' + v);
    set('lpC', g.cycle, (v) => $('#lp-cycle').textContent = 'CYCLE ' + v);
    set('lpW', Math.floor(g.awakened ? g.dawnT / (g.awakeT || 1) * 100 : g.wake), (v) => $('#lp-wake').style.width = v + '%');
    set('lpI', Math.round(Math.min(1, g.intensity / 1.4) * 20), (v) => $('#lp-int').style.width = (v * 5) + '%');
    set('lpR', g.canAwaken(), (v) => { $('#ab-awaken').classList.toggle('hidden', !v); $('#loopbar').classList.toggle('ready', v); });
    set('lpCh', Object.entries(g.activeSkills).map(([k, t]) => k + Math.ceil(t)).join(), () => {
      $('#skill-chips').innerHTML = Object.entries(g.activeSkills).filter(([, t]) => t > 0).map(([k, t]) => `<span style="--c:${SKILLS[k].color}">${SKILLS[k].glyph} ${SKILLS[k].name} ${Math.ceil(t)}s</span>`).join('');
    });
    if (g.awakened) { const t = g.timing; $('#rt-ring').style.transform = `scale(${t})`; $('#rt-ring').style.background = t > 0.82 || t < 0.06 ? '#7affc0' : t > 0.55 ? '#ffd070' : '#8a8098'; set('rtB', Math.floor(g.bank), (v) => $('#rt-bank').textContent = v); }
    if (g.variant === 'race' && g.rivals) {
      set('race', Math.floor(g.distance / 5) + ':' + g.rivals.filter((r) => r.out).length, () => {
        const rows = g.rivals.map((r) => ({ n: r.n, d: Math.floor(r.d), out: r.out })).concat([{ n: 'YOU', d: Math.floor(g.distance), me: true }]).sort((a, b) => b.d - a.d);
        // show your rank, then only the rows around you
        const me = rows.findIndex((r) => r.me), suf = (me + 1) % 100 > 10 && (me + 1) % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][(me + 1) % 10] || 'th';
        $('#raceboard').innerHTML = `<div class="rk"><b>${me + 1}${suf}</b> / ${rows.length}</div>` + rows.map((r, i) => [r, i]).slice(Math.max(0, me - 1), me + 2).map(([r, i]) => `<div class="${r.me ? 'me' : ''} ${r.out ? 'out' : ''}"><span>${i + 1}. ${r.n}</span><span>${r.d}</span></div>`).join('');
      });
    }
  }
  retaliation(g) {
    const on = !!(g && g.awakened); $('#retal').classList.toggle('hidden', !on); document.body.classList.toggle('awake', on);
    if (on) { $('#rt-bank').textContent = Math.floor(g.bank); for (const b of $$('#retal [data-rel]')) b.disabled = g.bank < 4; }
  }
  skillSlot(g) {
    const id = g && g.heldSkill; const el = $('#skill-slot'); el.classList.toggle('hidden', !id);
    if (id) { const S = SKILLS[id]; el.style.setProperty('--c', S.color); el.querySelector('b').textContent = S.glyph; el.querySelector('small').textContent = S.name; }
  }
  stars(st) { const el = $('#stars-ui'); el.classList.toggle('hidden', !st); if (st) el.textContent = '★'.repeat(st.got) + '☆'.repeat(5 - st.got); }
  // soft chevrons at the screen edges when a corner or junction is coming (not a big arrow)
  turnCue(dirs, chosen) {
    if (dirs !== undefined) this._cue = dirs;
    const L = $('#cue-l'), R = $('#cue-r'); const d = this._cue;
    if (!d) { L.className = R.className = 'cue'; this._cue = null; return; }
    L.className = 'cue l' + (d.includes('L') ? ' on' : '') + (chosen === 'L' ? ' pick' : '');
    R.className = 'cue r' + (d.includes('R') ? ' on' : '') + (chosen === 'R' ? ' pick' : '');
  }
  frontWarn(name, tip, hard) {
    const el = $('#front-warn'); el.querySelector('.f1').textContent = (hard ? '⚠ ' : '▲ ') + name.toUpperCase() + ' AHEAD';
    el.querySelector('.f2').textContent = tip; el.classList.toggle('hard', !!hard);
    el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
  }
  statusChips(g) {
    const ids = Object.keys(g.status || {}); const key = ids.map((i) => i + Math.ceil(g.status[i] * 2)).join(',');
    if (this.hudCache.st === key) return; this.hudCache.st = key;
    $('#status-chips').innerHTML = ids.map((i) => { const S = STATUS[i]; const k = Math.max(0, g.status[i] / S.dur); return `<div class="st-chip" style="--c:${S.color}"><b>${S.icon}</b><span>${S.name}</span><em>${Math.ceil(g.status[i])}s</em><i style="width:${k * 100}%"></i></div>`; }).join('');
  }
  wishReward(a, b) { const el = $('#wish'); el.querySelector('.w1').textContent = a; el.querySelector('.w2').textContent = b; el.classList.remove('hidden'); clearTimeout(this._wt); this._wt = setTimeout(() => el.classList.add('hidden'), 3800); }
  renderUpgrades() {
    const d = PROG(); const L = $('#upg-list');
    L.innerHTML = `<div class="inv-note" style="font-size:15px">Lantern Embers: <b style="color:#ffb54a">${d.embers}</b></div>`;
    for (const S of Object.values(SKILLS)) {
      const l = lv(S.id); const cost = l < MAX_LV ? UP_COST[l] : null;
      const r = document.createElement('div'); r.className = 'upg'; r.style.setProperty('--c', S.color);
      r.innerHTML = `<div class="gl">${S.glyph}</div><div><b>${S.name}</b><div class="small">${S.desc}</div><div class="small">Lasts ${skillDur(S.id)}s · ${S.up}</div><div class="pips">${'●'.repeat(l)}${'○'.repeat(MAX_LV - l)}</div></div><button ${cost == null || d.embers < cost ? 'disabled' : ''}>${cost == null ? 'MAX' : 'UP · ' + cost}</button>`;
      r.querySelector('button').onclick = () => { if (buyUpgrade(S.id)) { audio.sfx('sfx_dawn', 0.5, 1.5); this.renderUpgrades(); } else this.toast('Not enough embers yet'); };
      L.appendChild(r);
    }
  }
  renderWardrobe() {
    const d = PROG(); const L = $('#ward-list');
    L.innerHTML = `<div class="inv-note" style="font-size:15px">Costume tokens: <b style="color:#ffd070">${d.tokens}</b></div>`;
    const names = { lantern: 'LANTERN COLOUR', outfit: 'OUTFIT', trail: 'RUNNING TRAIL' };
    for (const kind of ['lantern', 'outfit', 'trail']) {
      const h = document.createElement('div'); h.className = 'set-h'; h.textContent = names[kind]; L.appendChild(h);
      for (const c of COSMETICS.filter((x) => x.kind === kind)) {
        const have = owns(c.id), on = equipped(kind).id === c.id; const col = c.color || c.tint;
        const r = document.createElement('div'); r.className = 'upg';
        r.innerHTML = `<div class="sw" style="background:${col ? '#' + col.toString(16).padStart(6, '0') : 'linear-gradient(135deg,#ffd070,#9ff6ff)'}"></div><div><b>${c.name}</b><div class="small">${have ? (on ? 'Wearing' : 'Owned') : c.how ? 'Earn it: ' + c.how : c.cost + ' tokens'}</div></div><button ${(!have && (c.how || d.tokens < c.cost)) || on ? 'disabled' : ''}>${on ? 'ON' : have ? 'WEAR' : c.how ? 'LOCKED' : 'GET'}</button>`;
        r.querySelector('button').onclick = () => { if (!have) { if (!buyCos(c.id)) return this.toast('Not enough tokens yet'); } equip(c.id); audio.sfx('sfx_click', 0.6); this.renderWardrobe(); this.hooks.dress && this.hooks.dress(); };
        L.appendChild(r);
      }
    }
  }
  renderRaids() {
    const d = PROG(); const L = $('#raid-body');
    L.innerHTML = `<div class="inv-key"><img src="assets/ui/p_warden.jpg" alt=""><div><b>THE HOLLOW COLOSSUS</b><div class="small">A giant Hollow made of every lantern that was never lit. You fight it with 8 allied couriers. Their hits arrive during the fight; your Lantern Awakening attacks do the most damage.</div></div></div>
      <div class="inv-note">Raid keys: <b>${d.raid.keys}</b> · Wins: <b>${d.raid.wins}</b> · Your best damage: <b>${d.raid.best}</b></div>
      <div class="inv-note">Find raid keys as purple fragments in Endless Pursuit or the Nine Lanterns Race. Rewards: costume tokens, a Recovery Charm and the Colossus Ember Lantern.</div>`;
    const b = document.createElement('button'); b.className = 'btn big primary'; b.textContent = d.raid.keys > 0 ? 'START RAID (uses 1 key)' : 'NO RAID KEY YET';
    b.onclick = () => { if (d.raid.keys <= 0) return this.toast('Find a purple raid fragment in Endless Pursuit first'); d.raid.keys--; persist(); this.hooks.play('survival', 0, 'raid'); };
    L.appendChild(b);
  }
  hud(g) {
    const c = this.hudCache;
    const set = (k, v, fn) => { if (c[k] !== v) { c[k] = v; fn(v); } };
    set('score', Math.floor(g.score), (v) => $('#score').textContent = v.toLocaleString());
    set('mult', g.mult, (v) => $('#mult').textContent = 'x' + v);
    set('style', g.styleLetter(), (v) => $('#style').textContent = v);
    // pursuer distance meter (replaces hearts): full = far away, empty = right behind you
    const pursued = g.danger && (g.lead || g.danger.on);
    set('chOn', !!pursued, (v) => $('#chase').classList.toggle('hidden', !v));
    const exact = !!save.data.settings.showMeter; set('chEx', exact, (v) => $('#chase').classList.toggle('noexact', !v));
    if (pursued) {
      const k = Math.max(0, Math.min(1, (g.pd - CHASE.dangerDist) / (CHASE.normalDist - CHASE.dangerDist)));
      set('chK', Math.round(k * 40), (v) => $('#ch-fill').style.width = (v / 40 * 100) + '%');
      const st = g.danger.on ? 'DANGER' : exact ? 'SAFE' : ({ pursuit: 'HUNTED', attention: 'WATCHED', presence: 'UNEASY' })[g.gl && g.gl.stage] || 'SAFE';
      set('chD', st, (v) => { $('#chase').classList.toggle('on', v === 'DANGER'); $('#ch-l').textContent = v; });
    }
    this.statusChips(g);
    const m = Math.floor(g.meter);
    set('meter', m, (v) => { $('#meter').style.width = v + '%'; $('#meter-pct').textContent = v; $('.meter').classList.toggle('full', v >= 100); });
    let label, prog;
    if (g.mode === 'survival') { label = `${{ pursuit: 'PURSUIT', race: 'RACE', raid: 'RAID' }[g.variant] || 'SURVIVAL'} · ${Math.floor(g.distance)} m`; prog = (g.distance % SURVIVAL.cycleEvery) / SURVIVAL.cycleEvery; }
    else if (g.bossPhase) { label = g.stage && g.stage.boss && g.stage.boss.duel ? 'BOSS · STOP THE CLOCK' : 'BOSS · BREAK THE MASK'; prog = 1; }
    else { label = `${g.stage.name.toUpperCase()} · ${Math.floor(g.distance)} / ${g.stage.length} m`; prog = Math.min(1, g.distance / g.stage.length); }
    set('label', label, (v) => $('#prog-label').textContent = v);
    set('prog', Math.round(prog * 200), (v) => $('#prog-bar').style.width = (v / 2) + '%');
    set('itemcd', Math.ceil(Math.max(0, g.itemCD) * 20), (v) => { for (const b of $('#hotbar').children) { const cd = b.firstElementChild; if (cd && cd.classList.contains('cd')) cd.style.setProperty('--cd', v / 18); } });
    if (g.loopOn) this.hudLoop(g);
    set('strikeHeavy', !!(g.cb && g.cb.holding && g.cb.holdT >= 0.38), (v) => $('#ab-strike').classList.toggle('charged', v));
    set('hbsealed', !!g.sealed, (v) => $('#hotbar').classList.toggle('sealed', v));
    for (const id of ['dash', 'burst', 'dawn']) set('ab' + id, g.canUse(id), (v) => $('#ab-' + id).classList.toggle('ready', v));
    set('dawnlock', !!save.data.unlocked.dawn, (v) => $('#ab-dawn').classList.toggle('lock', !v));
    // pursuer radar + danger vignette
    // each dot is [distance, awareness state]; the dot shows how aware that monster is
    const ds = g.stalkers.filter((s) => s.state !== 'flee' && !s.dead && !s.hidden && (exact || !s.lead)).map((s) => [s.z - g.p.z, s.ai ? s.ai.st : 'alert']).filter((d) => d[0] > -1).sort((a, b) => a[0] - b[0]).slice(0, 4);
    if (g.boss) ds.unshift([Math.max(0, g.boss.z - g.p.z - 4), 'alert']);
    const dots = this._dots || (this._dots = [...document.querySelectorAll('#radar .track i')]);
    set('radarOn', ds.length > 0, (v) => $('#radar').classList.toggle('on', v));
    dots.forEach((d, i) => { if (i < ds.length) { d.style.display = 'block'; d.style.top = (100 - Math.max(0, Math.min(1, ds[i][0] / 26)) * 100) + '%'; if (d.dataset.st !== ds[i][1]) d.dataset.st = ds[i][1]; } else d.style.display = 'none'; });
    let danger = ds.length ? Math.max(0, 1 - ds[0][0] / 7) : 0;
    if (g.danger && g.danger.on) danger = Math.max(danger, 0.45 + Math.max(0, 1 - (g.pd - CHASE.dangerDist) / 4) * 0.35);
    if (save.data.settings.reduceFx) danger *= 0.4;
    set('danger', Math.round(danger * 20), (v) => $('#fx-danger').style.opacity = v / 20);
  }
  pop(text, cls = '') {
    // the same popup several times in one moment (e.g. five Hollows stunned at once) becomes one line with a count
    const key = String(text).replace(/\+\d+/, ''); const now = performance.now();
    if (this._popKey === key && now - this._popAt < 250 && this._popEl && this._popEl.isConnected) { this._popN++; this._popEl.textContent = text + ' ×' + this._popN; return; }
    const d = document.createElement('div'); d.className = 'pop ' + (cls || ''); d.textContent = text;
    this._popKey = key; this._popAt = now; this._popEl = d; this._popN = 1;
    const P = $('#pops'); P.appendChild(d); while (P.children.length > 3) P.removeChild(P.firstChild);
    setTimeout(() => d.remove(), 950);
  }
  banner(a, b) {
    // two banners never fight: a new one waits until the last has been readable for 1.2 s (run-ending ones show at once)
    const now = performance.now();
    // the same banner twice within 3.5 s is dropped
    if (a === this._banLast && now - this._banLastAt < 3500) return;
    const urgent = /CAPTURED|HARD IMPACT|STAGE CLEAR/.test(a);
    if (!urgent && this._banAt && now - this._banAt < 1200) { clearTimeout(this._banQ); this._banQ = setTimeout(() => this.banner(a, b), 1200 - (now - this._banAt) + 20); return; }
    clearTimeout(this._banQ); this._banAt = now; this._banLast = a; this._banLastAt = now; if (this._capUntil && this._capUntil > now) this._capUntil = Math.max(this._capUntil, now + 2400 + 2000); // the story line waits, then gets its full time
    this._banUntil = now + 2300; document.body.classList.add('banner-on'); this._msgTick(); const el = $('#banner'); el.querySelector('.b1').textContent = a; el.querySelector('.b2').textContent = b || ''; el.classList.remove('show'); void el.offsetWidth; el.classList.add('show'); }
  prompt(text, kind, ttl) { const el = $('#prompt'); clearTimeout(this._promptT); if (!text) { el.classList.add('hidden'); return; } el.dataset.k = kind || ''; el.querySelector('.txt').textContent = text; el.classList.remove('hidden'); if (ttl) this._promptT = setTimeout(() => el.classList.add('hidden'), ttl * 1000); }
  warn(dir) { const el = $('#warn-' + dir); if (!el) return; el.classList.remove('show'); void el.offsetWidth; el.classList.add('show'); }
  // Clock Keeper stagger meter under the boss bar: null hides it, open makes it pulse
  bossStagger(k, open) { const el = $('#boss-stag'); if (!el) return; const row = el.parentElement; row.classList.toggle('hidden', k == null); if (k == null) return; el.style.width = (Math.min(1, k) * 100) + '%'; row.classList.toggle('open', !!open); }
  bossBar(hp, max) { $('#bossbar').classList.remove('hidden'); $('#boss-hp').style.width = (hp / max * 100) + '%'; }
  flash(color) {
    if (save.data.settings.noFlash) return;
    if (save.data.settings.reduceFx) return;
    const el = $('#fx-flash'); el.className = 'fx-flash';
    el.style.background = color === 'red' ? 'rgba(255,40,80,.55)' : color === 'soft' ? 'rgba(255,170,120,.22)' : color === 'cyan' ? 'rgba(143,244,255,.6)' : 'rgba(255,250,235,.95)';
    void el.offsetWidth; el.classList.add('go');
  }
  impact() {
    if (save.data.settings.reduceFx) return;
    const el = $('#fx-flash'); el.className = 'fx-flash'; void el.offsetWidth; el.classList.add('impact');
    setTimeout(() => { el.className = 'fx-flash'; }, 130);
  }
  speedLines(sec) { const el = $('#fx-speed'); el.classList.add('on'); clearTimeout(this._sl); this._sl = setTimeout(() => el.classList.remove('on'), sec * 1000); }
  dawn(on) { $('#fx-dawn').classList.toggle('on', on); if (on) this.speedLines(6); }
  cutin(hero, name) {
    const el = $('#cutin'); $('#cutin-img').src = images[hero.cutin] || ''; el.querySelector('.cutin-name').textContent = name || 'DAWNBREAK!';
    el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
    clearTimeout(this._ci); this._ci = setTimeout(() => el.classList.remove('show'), 1150);
  }
  fade() { this.flash('white'); }
  achieve(id) {
    if (save.data.achievements[id]) return;
    save.data.achievements[id] = Date.now(); persist();
    const a = ACHIEVEMENTS.find((x) => x.id === id); if (a) this.toast('★ ' + a.name + (this.current === 'hud' ? '' : ' — ' + a.desc));
  }
  toast(t) {
    // toasts queue (at most 3, no repeats) instead of overwriting each other
    const el = $('#toast'), q = this._tq = this._tq || [];
    if (el.classList.contains('show') || this._tBusy) { if (q.length < 3 && !q.includes(t) && el.textContent !== t) q.push(t); return; }
    this._tBusy = true; el.textContent = t; el.classList.add('show'); clearTimeout(this._tt);
    this._tt = setTimeout(() => { el.classList.remove('show'); setTimeout(() => { this._tBusy = false; const n = q.shift(); if (n) this.toast(n); }, 450); }, 2600);
  }

  caption(who, text, gold) {
    const el = $('#caption'); this._capUntil = performance.now() + 3800 + (this._banUntil && this._banUntil > performance.now() ? this._banUntil - performance.now() : 0);
    el.innerHTML = (who ? `<span class="src">${who}</span>` : '') + text.replace(/</g, '&lt;');
    el.classList.toggle('gold', !!gold); el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
    document.body.classList.add('cap-on'); this._msgTick();
  }
  // one small clock keeps the top-of-screen messages in order (banner first, then the story line)
  _msgTick() {
    if (this._msgTimer) return;
    const tick = () => {
      const now = performance.now(); const b = document.body.classList;
      if (!(this._banUntil > now)) b.remove('banner-on');
      if (!(this._capUntil > now)) { $('#caption').classList.remove('show'); b.remove('cap-on'); }
      if (this._banUntil > now || this._capUntil > now) this._msgTimer = setTimeout(tick, 150); else this._msgTimer = null;
    };
    this._msgTimer = setTimeout(tick, 150);
  }
  abilitiesSealed(on) { for (const b of $$('.ab')) b.classList.toggle('sealed', on); }
  whisper(text) { const el = $('#whisper'); el.textContent = text; el.classList.remove('show'); void el.offsetWidth; el.classList.add('show'); }
  results(r) {
    this.last = r; $('#fx-danger').style.opacity = 0; $('#fx-dawn').classList.remove('on');
    $('#res-portrait').src = images[r.hero.portrait] || '';
    $('#res-title').textContent = r.variant === 'raid' ? (r.raid && r.raid.won ? 'RAID CLEARED' : 'RAID OVER') : r.variant === 'race' ? `PLACE ${r.raceRank} OF 9` : r.cleared ? (r.stage.boss && r.stage.boss.final ? 'HIKARI IS SAFE' : r.stage.calm ? 'GOOD MORNING' : 'DISTRICT RESTORED') : (r.endReason === 'crash' ? 'CRASHED!' : r.endReason === 'caught' ? 'CAPTURED!' : (r.mode === 'survival' ? 'RUN OVER' : 'CAPTURED!'));
    $('#res-stage').textContent = (r.mode === 'survival' ? ({ pursuit: 'Endless Pursuit', race: 'Nine Lanterns Race', raid: 'Raid' }[r.variant] || 'Survival') : r.stage.name) + ' · ' + r.hero.name;
    $('#res-rank').textContent = r.rank;
    $('#res-pb').classList.toggle('hidden', !r.isPB);
    $('#res-best').textContent = 'Personal best ' + r.best.toLocaleString();
    { const D = diffOf(r.diff); let t = `Difficulty: ${D.name} · score ×${D.mult}`; if (r.board && r.board.rank) t += ` · #${r.board.rank} on the ${D.name} board` + (r.board.pb ? ' · NEW BEST' : ''); let el = $('#res-diff'); if (!el) { el = document.createElement('div'); el.id = 'res-diff'; el.className = 'res-diff'; $('#res-best').after(el); } el.textContent = t; }
    $('#res-stats').innerHTML = `<div>Distance <b>${r.distance} m</b></div><div>Light gathered <b>${r.orbs}</b></div>${r.hasFrags ? `<div>Memory fragments <b>${r.frags}/3</b></div>` : ''}<div>Hollows freed <b>${r.freed}</b></div><div>Near misses <b>${r.nearMisses}</b></div><div>Max combo <b>${r.maxCombo}</b></div>`;
    let ex = '';
    if (r.loop) ex += `<div>Cycles survived <b>${r.loop.cycles}</b> · Energy <b>${r.loop.energy}</b> · Time <b>${r.loop.time}s</b> · Hazards dodged <b>${r.loop.avoided}</b></div>`;
    if (r.rivals) ex += '<div class="small">' + r.rivals.concat([{ n: 'You', d: r.distance }]).sort((a, b) => b.d - a.d).map((x, i) => `${i + 1}. ${x.n} ${x.d} m`).join(' · ') + '</div>';
    if (r.raid) ex += '<div class="small">Damage: You ' + r.raid.you + ' · ' + r.raid.allies.map((a) => a.n + ' ' + a.dmg).join(' · ') + '</div>';
    $('#res-unlocks').innerHTML = '<div class="res-extra">' + ex + (r.extra || []).map((u) => `<div>${u}</div>`).join('') + '</div>' + r.unlocks.map((u) => `<div>${u}</div>`).join('');
    const hasNext = r.cleared && r.mode === 'stage' && r.stageIndex + 1 < STAGES.length;
    $('#r-next').classList.toggle('hidden', !hasNext);
    if (r.mode === 'stage') { const prev = save.data.bestRank[r.stage.id]; if (!prev || 'SABCD'.indexOf(r.rank) < 'SABCD'.indexOf(prev)) { save.data.bestRank[r.stage.id] = r.rank; persist(); } }
    this.show('results');
    // count-up
    const el = $('#res-score'); const t0 = performance.now(); const dur = 900;
    const tick = () => { const k = Math.min(1, (performance.now() - t0) / dur); el.textContent = Math.floor(r.score * (1 - Math.pow(1 - k, 3))).toLocaleString(); if (k < 1) requestAnimationFrame(tick); };
    tick();
    audio.playMusic('mus_menu');
  }

  async share() {
    const r = this.last; if (!r) return;
    const where = r.mode === 'survival' ? `Survival (${r.distance} m)` : r.stage.name;
    const text = `I scored ${r.score.toLocaleString()} (rank ${r.rank}) in Lanternfall: Night Runners, ${where}, as ${r.hero.name}. Can you beat me?`;
    const url = location.origin + '/';
    try {
      if (navigator.share) { await navigator.share({ title: 'Lanternfall challenge', text, url }); return; }
    } catch (e) { if (e && e.name === 'AbortError') return; }
    try { await navigator.clipboard.writeText(text + ' ' + url); this.toast('Challenge copied! Paste it to a friend.'); }
    catch (e) { this.toast('Could not share on this device'); }
  }

  debug(text) { const el = $('#debug'); if (!el.classList.contains('hidden')) el.textContent = text; }
}
