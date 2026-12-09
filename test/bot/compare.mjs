// Gate check: does a build play the same as the 3.12.0 baseline?
// Runs are seeded, but a page carries state from run to run (pools, route caches), so single runs
// are not reproducible across builds. The comparison is statistical, per skill and difficulty.
// Usage: node test/bot/compare.mjs <baseline.jsonl> <candidate.jsonl>
import { readFileSync } from 'node:fs';

export const TOL = {
  clearAll: 0.10,   // clear rate over a whole skill profile (180 runs): within 10 points
  clearGroup: 0.25, // clear rate in one skill x difficulty cell (36 runs): within 25 points
  distAll: 0.08,    // mean share of the chapter reached, per skill profile
  stumbleAll: 0.25, // stumbles per minute, per skill profile, relative
  errors: 0,        // bot runs that threw
};

const read = (f) => readFileSync(f, 'utf8').split('\n').filter((l) => l.startsWith('{')).map((l) => JSON.parse(l));
const mean = (a) => a.reduce((s, x) => s + x, 0) / (a.length || 1);

export function stats(rows) {
  const ok = rows.filter((r) => !r.err);
  const cell = (R) => ({ n: R.length, clear: mean(R.map((r) => (r.outcome === 'CLEAR' ? 1 : 0))), dist: mean(R.map((r) => Math.min(1, r.dist / r.len))),
    stumble: R.reduce((s, r) => s + r.stumbles, 0) / (R.reduce((s, r) => s + r.time, 0) / 60 || 1), medT: [...R.map((r) => r.time)].sort((a, b) => a - b)[R.length >> 1] });
  const out = { errors: rows.length - ok.length, skills: {}, cells: {} };
  for (const sk of [...new Set(ok.map((r) => r.skill || 'casual'))]) {
    const R = ok.filter((r) => (r.skill || 'casual') === sk); out.skills[sk] = cell(R);
    for (const d of ['story', 'easy', 'normal', 'hard', 'nightmare']) { const C = R.filter((r) => r.diff === d); if (C.length) out.cells[sk + '/' + d] = cell(C); }
  }
  return out;
}

export function compare(base, cand) {
  const A = stats(base), B = stats(cand), lines = [], fails = [];
  const pct = (x) => (x * 100).toFixed(0) + '%';
  if (B.errors > TOL.errors) fails.push(`${B.errors} bot runs threw`);
  for (const sk of Object.keys(A.skills)) {
    const a = A.skills[sk], b = B.skills[sk];
    if (!b) { fails.push('missing skill ' + sk); continue; }
    lines.push(`${sk.padEnd(8)} all       clear ${pct(a.clear)} -> ${pct(b.clear)}  reached ${pct(a.dist)} -> ${pct(b.dist)}  stumbles/min ${a.stumble.toFixed(2)} -> ${b.stumble.toFixed(2)}`);
    if (Math.abs(a.clear - b.clear) > TOL.clearAll) fails.push(`${sk}: clear rate moved ${pct(a.clear)} -> ${pct(b.clear)}`);
    if (Math.abs(a.dist - b.dist) > TOL.distAll) fails.push(`${sk}: distance reached moved ${pct(a.dist)} -> ${pct(b.dist)}`);
    if (Math.abs(a.stumble - b.stumble) > TOL.stumbleAll * a.stumble) fails.push(`${sk}: stumbles/min moved ${a.stumble.toFixed(2)} -> ${b.stumble.toFixed(2)}`);
  }
  for (const k of Object.keys(A.cells)) {
    const a = A.cells[k], b = B.cells[k]; if (!b) continue;
    lines.push(`${k.padEnd(18)} n=${String(b.n).padStart(3)} clear ${pct(a.clear).padStart(4)} -> ${pct(b.clear).padStart(4)}  reached ${pct(a.dist)} -> ${pct(b.dist)}  median time ${a.medT}s -> ${b.medT}s`);
    if (Math.abs(a.clear - b.clear) > TOL.clearGroup) fails.push(`${k}: clear rate moved ${pct(a.clear)} -> ${pct(b.clear)}`);
  }
  return { ok: fails.length === 0, lines, fails };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [bf, cf] = process.argv.slice(2);
  if (!bf || !cf) { console.error('usage: node test/bot/compare.mjs <baseline.jsonl> <candidate.jsonl>'); process.exit(2); }
  const r = compare(read(bf), read(cf));
  console.log(r.lines.join('\n'));
  console.log(r.ok ? '\nPASS: plays the same as the baseline within tolerance' : '\nFAIL:\n  ' + r.fails.join('\n  '));
  process.exit(r.ok ? 0 : 1);
}
