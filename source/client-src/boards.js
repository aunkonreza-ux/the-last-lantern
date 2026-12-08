// Leaderboards: one independent board per difficulty. Local today; the Board interface
// (list / submit / best) is what an online service would implement later.
import { save, persist } from './save.js';
import { DIFF_ORDER } from './difficulty.js';

const SALT = 'lanternfall-board-v1';
function sig(e) { // integrity check: the entry's difficulty and numbers are signed together
  const s = [SALT, e.diff, e.name, e.score, e.distance, e.days, e.date, e.mode].join('|');
  let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(36);
}
const RIVALS = { story: 1500, easy: 3000, normal: 6000, hard: 9500, nightmare: 14000 };
const RIVAL_NAMES = ['Aoi', 'Ren', 'Hana', 'Kaito', 'Mei'];
function rivals(diff) { // computer couriers, labelled as such, so a new board is not empty
  const top = RIVALS[diff] || 6000;
  return RIVAL_NAMES.map((n, i) => ({ name: n, cpu: true, score: Math.round(top * (1 - i * 0.18)), distance: Math.round(top / 9 * (1 - i * 0.15)), days: Math.max(1, 4 - i), date: '', diff, mode: 'cpu' }));
}

export const LocalBoard = {
  store() { const d = save.data; if (!d.boards || typeof d.boards !== 'object') d.boards = {}; return d.boards; },
  raw(diff) { const b = this.store(); return Array.isArray(b[diff]) ? b[diff] : (b[diff] = []); },
  // only entries recorded on this board's difficulty with a valid signature count
  valid(diff) { return this.raw(diff).filter((e) => e && e.diff === diff && e.sig === sig(e) && Number.isFinite(e.score) && e.score >= 0); },
  list(diff, withRivals = true) {
    const mine = this.valid(diff).map((e) => ({ ...e, me: true }));
    const all = withRivals ? mine.concat(rivals(diff)) : mine;
    return all.sort((a, b) => b.score - a.score || b.distance - a.distance);
  },
  best(diff) { const v = this.valid(diff); return v.length ? v.reduce((a, b) => (b.score > a.score ? b : a)) : null; },
  submit(run) {
    if (!DIFF_ORDER.includes(run.diff)) return null; // a run without a locked difficulty is rejected
    const e = { name: String(run.name || 'Courier').slice(0, 14), score: Math.round(run.score), distance: Math.round(run.distance), days: run.days | 0, date: new Date().toISOString().slice(0, 10), diff: run.diff, mode: run.mode || 'run' };
    e.sig = sig(e);
    const prev = this.best(run.diff);
    const L = this.raw(run.diff); L.push(e); L.sort((a, b) => b.score - a.score); L.length = Math.min(L.length, 25);
    persist();
    const rank = this.list(run.diff).findIndex((x) => x.me && x.sig === e.sig && x.score === e.score) + 1;
    return { rank, pb: !prev || e.score > prev.score, entry: e };
  },
};
export const Boards = LocalBoard; // swap for an online implementation with the same methods later
