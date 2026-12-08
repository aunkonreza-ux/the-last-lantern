// Flow (3.9): a skill chain. Every scoring move is tagged with a kind (evade, slide, vault,
// turn, strike, outsmart, light); new kinds in one chain light the FLOW bar. A chain is banked
// for points when it runs out, half-saved on a stumble, and personal records are kept per stage.
import { audio } from './audio.js';
import { save, persist } from './save.js';
import { $ } from './ui.js';

export const FLOW = {
  kinds: ['evade', 'slide', 'vault', 'turn', 'strike', 'trick', 'light'],
  names: { evade: 'EVADE', slide: 'SLIDE', vault: 'VAULT', turn: 'TURN', strike: 'STRIKE', trick: 'OUTSMART', light: 'STREAK' },
  flowAt: 4,       // kinds in one chain for IN THE FLOW
  perfectAt: 6,    // kinds for PERFECT FLOW
  bankMin: 6,      // shortest chain that is banked
  streakStep: 10,  // orbs per light-streak bonus
};

export function installFlow(Game) {
  const P = Game.prototype; const baseAddScore = P.addScore, baseBumpCombo = P.bumpCombo;

  // addScore carries the label and bumpCombo the chain step; whichever comes second tags the move
  P.addScore = function (base, label, cls) {
    const r = baseAddScore.call(this, base, label, cls);
    if (this._fpend === this.time) { this._fpend = null; this.flowTagged(label || ''); }
    else { this._ftag = label; this._ftagT = this.time; }
    return r;
  };
  P.bumpCombo = function (n = 1) {
    baseBumpCombo.call(this, n);
    if (this.sty) this.comboT = Math.max(this.comboT, 4.6); // Story Mode: chains last longer
    if (!this.fl || this.state !== 'run') return;
    if (n === 0.25) return this.flowOrb(); // an energy orb
    if (this._ftag != null && this._ftagT === this.time) { this.flowTagged(this._ftag); this._ftag = null; }
    else this._fpend = this.time;
  };
  P.flowTagged = function (label) { const k = this.flowKind(label); if (k && this.fl && this.state === 'run') this.flowAdd(k); };
  P.flowKind = function (label) {
    return /^IT\b|^$/.test(label) ? 'trick' // "IT TOOK THE WRONG TURN!", "IT HIT THE WALL" and unlabelled bonuses
      : /NEAR MISS|DODGE|AVOIDED|LEAP/.test(label) ? 'evade'
      : /SLIDE/.test(label) ? 'slide'
      : /VAULT/.test(label) ? 'vault'
      : /TURN/.test(label) ? 'turn'
      : /HIT|BREAK|FREED/.test(label) ? 'strike'
      : /MEMORY|STREAK/.test(label) ? 'light'
      : null;
  };
  // records are kept per stage, and per survival variant
  P.flowKey = function () { return this.mode === 'survival' ? (this.variant && this.variant !== 'pursuit' ? this.variant : 'survival') : this.stage && this.stage.id; };

  P.flowInit = function () {
    save.data.records = save.data.records || {};
    const key = this.flowKey(); const rec = save.data.records[key] = save.data.records[key] || {};
    this.fl = { set: new Set(), last: null, streak: 0, bestStreak: 0, bestFlow: 0, banked: 0, chains: 0, rec: Object.assign({}, rec), saidChain: false, saidDist: false, on: false };
    this.flowStats = null; this.flowHud();
    const best = [];
    if (rec.chain >= 10) best.push('chain ' + rec.chain);
    if (this.mode === 'survival' && rec.dist >= 150) best.push(rec.dist + ' m');
    if (best.length && !this.sty && !this.tutorial) setTimeout(() => { if (this.state === 'run') this.ui.whisper('Your best here: ' + best.join(' · ')); }, 2600);
  };
  P.flowAdd = function (k) {
    const F = this.fl; const fresh = !F.set.has(k);
    F.last = k;
    if (k === 'evade') this.flowPulse('evade');
    if (k === 'slide' || k === 'vault') audio.sfx('sfx_near', 0.35, k === 'slide' ? 0.8 : 1.25);
    if (!fresh) return;
    F.set.add(k); baseBumpCombo.call(this, 1); // a new kind is worth an extra chain step
    const n = F.set.size;
    F.bestFlow = Math.max(F.bestFlow, n);
    if (F.set.size > 1) audio.sfx('sfx_orb', 0.35, 1.1 + n * 0.12);
    if (n === FLOW.flowAt) { F.on = true; this.addScore(250, 'IN THE FLOW', 'gold'); this.ui.flash('cyan'); this.flowPulse('flow'); }
    else if (n === FLOW.perfectAt) { this.addScore(800, 'PERFECT FLOW', 'gold'); audio.sfx('sfx_dawn', 0.3, 1.6); this.flowPulse('flow'); }
    this.flowHud();
  };
  // energy orbs in a row make a light streak
  P.flowOrb = function () {
    const F = this.fl; F.streak++; F.bestStreak = Math.max(F.bestStreak, F.streak);
    if (F.streak % FLOW.streakStep === 0) { this.addScore(40 * (F.streak / FLOW.streakStep), 'LIGHT STREAK ' + F.streak, 'cyan'); this.bumpCombo(1); }
  };
  P.flowMissOrb = function () { if (this.fl && this.state === 'run') this.fl.streak = 0; };
  // the chain ends: bank it if long enough (half on a stumble); force banks it outside a run (stage clear)
  P.flowEnd = function (stumble, force) {
    const F = this.fl; const n = Math.floor(this.combo);
    if (!F) return;
    if (n >= FLOW.bankMin && (force || this.state === 'run')) {
      const kinds = F.set.size; const pts = Math.round(n * 20 * (1 + 0.2 * kinds) * (stumble ? 0.5 : 1));
      this.combo = 0; this._ftag = this._fpend = null;
      baseAddScore.call(this, pts, stumble ? `CHAIN ${n} SAVED` : `CHAIN ${n} COMPLETE`, 'gold');
      F.banked += pts; F.chains++;
      if (!stumble) audio.sfx('sfx_orb', 0.5, 0.7);
    }
    F.set.clear(); F.last = null; F.on = false; this.flowHud(); this.flowPulse(null);
  };
  // beating your record during the run
  P.flowTick = function () {
    const F = this.fl; if (!F || this.state !== 'run') return;
    const R = F.rec;
    if (!F.saidChain && R.chain >= 10 && this.combo > R.chain) { F.saidChain = true; this.ui.pop('NEW BEST CHAIN!', 'gold'); audio.sfx('sfx_dawn', 0.25, 1.4); }
    if (!F.saidDist && this.mode === 'survival' && R.dist >= 150 && this.distance > R.dist) { F.saidDist = true; this.ui.pop('PAST YOUR BEST ' + R.dist + ' m', 'gold'); audio.sfx('sfx_dawn', 0.25, 1.2); }
  };
  // the FLOW bar under the score: one pip per kind
  P.flowHud = function () {
    let el = $('#flow');
    if (!el) {
      const box = $('.scorebox'); if (!box) return;
      el = document.createElement('div'); el.id = 'flow'; el.className = 'flow';
      el.innerHTML = '<span class="fl-l">FLOW</span>' + FLOW.kinds.map((k) => `<i data-k="${k}" title="${FLOW.names[k]}"></i>`).join('');
      box.appendChild(el);
    }
    const F = this.fl; const set = F ? F.set : new Set(); const n = set.size;
    el.classList.toggle('on', n >= FLOW.flowAt); el.classList.toggle('some', n > 0);
    el.querySelectorAll('i').forEach((i) => i.classList.toggle('lit', set.has(i.dataset.k)));
  };
  // light streaks at the screen edge
  P.flowPulse = function (kind) {
    let el = $('#fx-flow');
    if (!el) {
      el = document.createElement('div'); el.id = 'fx-flow'; el.className = 'fx-flow';
      const flash = $('#fx-flash'); if (flash) flash.before(el); else document.body.appendChild(el);
    }
    el.classList.toggle('hold', !!(this.fl && this.fl.on));
    if (kind === 'evade' || kind === 'flow') { el.classList.remove('pulse'); el.offsetWidth; el.classList.add('pulse'); } // restart the animation
    else if (kind === null) el.classList.remove('pulse');
  };
  // results screen lines and personal records
  P.flowResults = function (R) {
    const F = this.fl; if (!F || this.tutorial) return;
    const key = this.flowKey(); const rec = save.data.records[key] = save.data.records[key] || {}; const news = [];
    const best = (k, v, label, unit) => {
      if (v > 0 && v > (rec[k] || 0) && (rec[k] || 0) > 0) news.push(`New record: ${label} <b>${v}${unit || ''}</b> (was ${rec[k]}${unit || ''})`);
      rec[k] = Math.max(rec[k] || 0, v);
    };
    best('chain', Math.floor(this.maxCombo), 'longest chain'); best('flow', F.bestFlow, 'flow moves'); best('streak', F.bestStreak, 'light streak');
    best('near', this.nearMisses, 'near misses'); best('dist', Math.round(this.distance), 'distance', ' m');
    persist();
    this.flowStats = { bestFlow: F.bestFlow, bestStreak: F.bestStreak, banked: F.banked, chains: F.chains };
    const lines = [];
    if (F.chains) lines.push(`Chains banked <b>${F.chains}</b> (+${F.banked.toLocaleString()}) · Best flow <b>${F.bestFlow}/${FLOW.kinds.length}</b> · Light streak <b>${F.bestStreak}</b>`);
    R.extra = (R.extra || []).concat(lines, news.slice(0, 2).map((t) => `<span class="rec">★ ${t}</span>`));
    F.set = new Set(); F.on = false; this.flowHud(); this.flowPulse(null);
  };
}
