// Persistent inventory: items are kept in the save until the player deploys them.
// Counts are written to the save the moment they change, so finishing, restarting
// or closing the app never loses an item. Story pickups are granted once (grants{}).
import { save, persist } from './save.js';

export const RARITY = { common: { name: 'Common', color: '#9fb4d8' }, rare: { name: 'Rare', color: '#5fe3ff' }, epic: { name: 'Epic', color: '#c58bff' }, legendary: { name: 'Legendary', color: '#ffc65a' } };
export const KIND = { consumable: 'Consumable · used when you deploy it', relic: 'Relic · triggers itself when needed', permanent: 'Permanent equipment', key: 'Key story object', chapter: 'Chapter collectible' };

export const ITEMS = {
  axe:      { id: 'axe', name: 'Spirit Axe', cat: 'weapons', rarity: 'epic', kind: 'consumable', icon: 0, color: 0x9ff6ff,
    desc: 'An old festival axe that remembers every lantern it ever cut loose.', ability: 'Heavy cleave: a wide arc that smashes every barrier and Hollow just ahead, and staggers bosses.' },
  shard:    { id: 'shard', name: 'Lantern Shard', cat: 'magic', rarity: 'rare', kind: 'consumable', icon: 1, color: 0xffc060,
    desc: 'A sliver of the great festival lantern, still warm.', ability: 'Spirit burst: frees every Hollow within 12 m and refills 30% glow.' },
  talisman: { id: 'talisman', name: 'Sealing Talisman', cat: 'magic', rarity: 'rare', kind: 'consumable', icon: 2, color: 0xff5a5a,
    desc: 'Hikari wrote these for the festival guards. Her brush strokes never shake.', ability: 'Thrown seal: binds the closest Hollow, or the boss, in a sealing circle for 5 s.' },
  bomb:     { id: 'bomb', name: 'Spirit Bomb', cat: 'weapons', rarity: 'common', kind: 'consumable', icon: 3, color: 0xffa040,
    desc: 'A festival firework, refilled with spirit light.', ability: 'Lobbed 12 m ahead, bursts after a moment: clears obstacles and Hollows in a 5 m blast.' },
  kunai:    { id: 'kunai', name: 'Shadow Kunai', cat: 'weapons', rarity: 'common', kind: 'consumable', icon: 4, color: 0xb07aff,
    desc: 'Light, fast and quiet. Found in bundles of three.', ability: 'Fast throw straight ahead: frees the first Hollow it hits and interrupts a boss attack.' },
  charm:    { id: 'charm', name: 'Protective Charm', cat: 'magic', rarity: 'rare', kind: 'consumable', icon: 5, color: 0x6af0ff,
    desc: 'Stitched by Mother for both girls, the year of the flood.', ability: 'Ward: a shield for 10 s that blocks the next hit.' },
  arrow:    { id: 'arrow', name: 'Spirit Arrow', cat: 'weapons', rarity: 'rare', kind: 'consumable', icon: 6, color: 0x9ff6ff,
    desc: 'Light shaped into a line, aimed at whatever is furthest away.', ability: 'Long shot: hits the furthest threat ahead (lantern, moth or boss), freeing it or staggering it.' },
  crane:    { id: 'crane', name: 'Hikari\'s Paper Crane', cat: 'relics', rarity: 'legendary', kind: 'relic', icon: 7, color: 0xffd070,
    desc: 'She folded one every night you were sick. This one she kept.', ability: 'Relic: the next time you stumble while you are not already in danger, the crane catches you and scares the Hollows back. It cannot save you from a hard crash or from being caught. Used up automatically.' },
  song:     { id: 'song', name: 'Miu\'s Song Sheet', cat: 'relics', rarity: 'epic', kind: 'consumable', icon: 8, color: 0xffe08a,
    desc: 'The first new song in ten thousand evenings.', ability: 'Slow song: for 6 s every Hollow, shockwave and falling lantern moves at half speed.' },
};
export const KEY_ITEMS = [
  { id: 'lantern', name: 'Hikari\'s Unfinished Lantern', kind: 'permanent', img: 'm_unfinished', need: () => true, desc: 'Your glow. It grows warmer as you understand the people of Amahara.' },
  { id: 'journal', name: 'Mother\'s Journal', kind: 'key', img: 'm_journal', need: () => !!(save.data.story && save.data.story.ch4), desc: 'The truth about the Last Lantern: it feeds on tomorrow.' },
  { id: 'ribbon', name: 'Hikari\'s Cyan Ribbon', kind: 'key', img: 'm_hands', need: () => !!(save.data.story && save.data.story.ch5), desc: 'She tied it on every morning. She gave it to you at the top of the tower.' },
];
export const CATS = [['weapons', 'Weapons'], ['magic', 'Magic'], ['relics', 'Relics'], ['key', 'Key items'], ['memories', 'Memories']];

// Story pickups: granted once per save. Guaranteed at these points of each district.
export const STAGE_ITEMS = {
  market:  [['axe', 0.42, 1], ['charm', 0.7, 1]],
  canal:   [['talisman', 0.35, 2], ['kunai', 0.6, 3]],
  theatre: [['song', 0.3, 1], ['bomb', 0.65, 2]],
  windows: [['crane', 0.45, 1], ['arrow', 0.7, 2]],
  spire:   [['shard', 0.15, 2], ['axe', 0.35, 1]],
};
// Random drops in any run (weights).
export const DROPS = [['kunai', 3, 3], ['bomb', 3, 1], ['charm', 2, 1], ['shard', 2, 1], ['talisman', 2, 1], ['arrow', 2, 1], ['axe', 0.6, 1]];

function inv() { const d = save.data; d.inv = d.inv || {}; d.hotbar = d.hotbar || [null, null, null, null]; d.grants = d.grants || {}; return d; }
export function count(id) { return inv().inv[id] || 0; }
export function add(id, n = 1) {
  const d = inv(); d.inv[id] = (d.inv[id] || 0) + n;
  if (!d.hotbar.includes(id)) { const i = d.hotbar.indexOf(null); if (i >= 0 && ITEMS[id].kind !== 'relic') d.hotbar[i] = id; }
  persist(); return d.inv[id];
}
export function consume(id) {
  const d = inv(); if (!(d.inv[id] > 0)) return false;
  d.inv[id]--; persist(); return true;
}
export function granted(key) { return !!inv().grants[key]; }
export function grant(key) { inv().grants[key] = true; persist(); }
export function hotbar() { return inv().hotbar; }
export function setSlot(i, id) { const d = inv(); const j = d.hotbar.indexOf(id); if (j >= 0) d.hotbar[j] = null; d.hotbar[i] = id; persist(); }
export function iconStyle(id) { const k = ITEMS[id].icon; return `background-image:url(assets/ui/items.jpg);background-size:300% 300%;background-position:${(k % 3) * 50}% ${Math.floor(k / 3) * 50}%`; }
