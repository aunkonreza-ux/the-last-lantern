// Permanent progression: Lantern Embers, skill upgrades, cosmetics, reward tokens,
// Recovery Charms and raid keys. Run energy is NOT stored here (it lives on the Game).
import { save, persist } from './save.js';

export const SKILLS = {
  magnet: { id: 'magnet', name: 'Spirit Pull', glyph: '✦', color: '#7af7ff', instant: true, base: 6, per: 1.2, unit: 's', up: 'Pull radius +15% and lasts longer',
    desc: 'Draws every nearby light and energy toward you.' },
  glide:  { id: 'glide', name: 'Sky Lantern Glide', glyph: '⇡', color: '#ffd27a', base: 3.5, per: 0.6, unit: 's', up: 'Glides for longer',
    desc: 'Float above the street. Ground obstacles and grabbing Hollows can\'t touch you.' },
  dash:   { id: 'dash', name: 'Comet Rush', glyph: '»', color: '#ff9a7a', base: 1.6, per: 0.3, unit: 's', up: 'Rushes further',
    desc: 'A burst of speed that smashes through anything in the way.' },
  shield: { id: 'shield', name: 'Lantern Ward', glyph: '◈', color: '#8ab8ff', base: 8, per: 2, unit: 's', up: 'Lasts longer, and at level 3+ blocks two hits',
    desc: 'A ward of light that blocks the next hit.' },
  slow:   { id: 'slow', name: 'Still Dusk', glyph: '⧗', color: '#c9a2ff', base: 4, per: 0.8, unit: 's', up: 'Holds time for longer',
    desc: 'Slows Hollows, shockwaves and falling lanterns.' },
  surge:  { id: 'surge', name: 'Ember Surge', glyph: '✚', color: '#ffb05a', instant: true, base: 7, per: 1.5, unit: 's', up: 'Doubles energy for longer',
    desc: 'Every bit of energy you collect counts double.' },
};
export const UP_COST = [25, 45, 75, 115, 170]; // embers for levels 1..5
export const MAX_LV = 5;

export const COSMETICS = [
  // kind: lantern (glow colour), outfit (character tint), trail (running sparks)
  { id: 'l_default', kind: 'lantern', name: 'Hikari\'s Lantern', color: null, cost: 0 },
  { id: 'l_rose', kind: 'lantern', name: 'Rose Lantern', color: 0xff8ab8, cost: 2 },
  { id: 'l_jade', kind: 'lantern', name: 'Jade Lantern', color: 0x7affc0, cost: 3 },
  { id: 'l_violet', kind: 'lantern', name: 'Night Violet Lantern', color: 0xb28aff, cost: 4 },
  { id: 'l_star', kind: 'lantern', name: 'Wishing Star Lantern', color: 0xfff3a0, cost: 0, how: 'Complete a Wishing Stars event' },
  { id: 'l_colossus', kind: 'lantern', name: 'Colossus Ember Lantern', color: 0xff5a3a, cost: 0, how: 'Defeat a raid boss' },
  { id: 'o_default', kind: 'outfit', name: 'Courier Coat', tint: null, cost: 0 },
  { id: 'o_midnight', kind: 'outfit', name: 'Midnight Coat', tint: 0x8a9cff, cost: 3 },
  { id: 'o_sakura', kind: 'outfit', name: 'Sakura Coat', tint: 0xffb8d0, cost: 3 },
  { id: 'o_gold', kind: 'outfit', name: 'Festival Gold Coat', tint: 0xffe08a, cost: 0, how: 'Win a Nine Lanterns Race' },
  { id: 't_none', kind: 'trail', name: 'No trail', color: null, cost: 0 },
  { id: 't_ember', kind: 'trail', name: 'Ember Trail', color: 0xffa040, cost: 2 },
  { id: 't_frost', kind: 'trail', name: 'Frost Trail', color: 0x9ff6ff, cost: 2 },
  { id: 't_petal', kind: 'trail', name: 'Petal Trail', color: 0xff9ad0, cost: 0, how: 'Reach 2000 m in Endless Pursuit' },
];

export function P() {
  const d = save.data;
  d.embers = d.embers || 0; d.upg = d.upg || {}; d.tokens = d.tokens || 0;
  if (d.charms) { d.tokens += d.charms; d.charms = 0; } // v3.1: recovery charms became costume tokens (no lives any more)
  d.cos = d.cos || { owned: ['l_default', 'o_default', 't_none'], lantern: 'l_default', outfit: 'o_default', trail: 't_none' };
  d.raid = d.raid || { keys: 0, wins: 0, best: 0 };
  d.race = d.race || { best: 0, wins: 0, bestRank: 0 };
  return d;
}
export const lv = (id) => P().upg[id] || 0;
export function skillDur(id) { const s = SKILLS[id]; return +(s.base + s.per * lv(id)).toFixed(1); }
export function buyUpgrade(id) {
  const d = P(); const l = lv(id); if (l >= MAX_LV) return false; const c = UP_COST[l];
  if (d.embers < c) return false; d.embers -= c; d.upg[id] = l + 1; persist(); return true;
}
export function addEmbers(n) { const d = P(); d.embers += Math.max(0, Math.round(n)); persist(); }
export function owns(id) { return P().cos.owned.includes(id); }
export function unlockCos(id) { const d = P(); if (!d.cos.owned.includes(id)) { d.cos.owned.push(id); persist(); return true; } return false; }
export function buyCos(id) {
  const c = COSMETICS.find((x) => x.id === id); const d = P();
  if (!c || owns(id) || c.how || d.tokens < c.cost) return false;
  d.tokens -= c.cost; d.cos.owned.push(id); persist(); return true;
}
export function equip(id) { const c = COSMETICS.find((x) => x.id === id); if (!c || !owns(id)) return; P().cos[c.kind] = id; persist(); }
export function equipped(kind) { const d = P(); return COSMETICS.find((x) => x.id === d.cos[kind]) || COSMETICS.find((x) => x.kind === kind); }
