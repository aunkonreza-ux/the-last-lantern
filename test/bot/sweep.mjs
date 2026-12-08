// Runs the whole bot plan against a built site and writes one JSON line per run.
// Usage: node test/bot/sweep.mjs <siteDir> <out.jsonl> [shards] [plan.json]
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runPlan } from './runner.mjs';
import { serve } from './serve.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const [dir, out, shards = '4', planFile = join(here, 'plan.json')] = process.argv.slice(2);
if (!dir || !out) { console.error('usage: node test/bot/sweep.mjs <siteDir> <out.jsonl> [shards] [plan.json]'); process.exit(2); }
const plan = JSON.parse(readFileSync(planFile, 'utf8'));
const s = await serve(resolve(dir));
const t0 = Date.now();
const { rows, errors } = await runPlan(s.base, plan, { shards: +shards, onProgress: (d, n) => { if (d % 20 === 0 || d === n) console.error(`${d}/${n} runs, ${((Date.now() - t0) / 1000).toFixed(0)} s`); } });
await s.close();
writeFileSync(out, rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
if (errors.length) { console.error('page errors:', errors.slice(0, 5)); process.exitCode = 1; }
