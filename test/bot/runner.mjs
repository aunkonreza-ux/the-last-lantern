// Runs the playtest bot (bot.js) over a plan of seeded runs in headless Chrome, in parallel shards.
// Each run is deterministic: bot.js seeds Math.random and steps the game at a fixed 1/60 s.
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
export const BOT = readFileSync(join(here, 'bot.js'), 'utf8');

export function launchOptions() {
  const o = { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--mute-audio'] };
  if (process.env.CHROME_PATH) o.executablePath = process.env.CHROME_PATH;
  return o;
}

async function shard(browser, base, runs, onRow) {
  const page = await browser.newPage({ viewport: { width: 390, height: 664 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
  const load = async () => {
    await page.goto(base + '/index.html?debug=1');
    await page.waitForFunction(() => window.__game, null, { timeout: 180000 });
    await page.addScriptTag({ content: BOT });
  };
  await load();
  let n = 0;
  for (const r of runs) {
    if (n++ % 6 === 5) await load(); // fresh page now and then, as in the 3.12 sweep
    try {
      const m = await page.evaluate((r) => { const m = BOT.run(r); m.skill = r.skill || 'casual'; m.seed = r.seed; m.score = Math.round(__game.score); delete m.banners; return m; }, r);
      onRow(m);
    } catch (e) { onRow({ err: String(e).slice(0, 200), ...r }); await load(); }
  }
  await page.close();
  return errors;
}

// Runs every entry of plan against the site served at base. Returns { rows, errors } with rows in plan order.
export async function runPlan(base, plan, { shards = 4, onProgress } = {}) {
  const browser = await chromium.launch(launchOptions());
  const rows = new Array(plan.length); let done = 0;
  const parts = Array.from({ length: shards }, (_, s) => plan.map((r, i) => [r, i]).filter(([, i]) => i % shards === s));
  const errs = await Promise.all(parts.map((part) => {
    let k = 0;
    return shard(browser, base, part.map(([r]) => r), (row) => { rows[part[k++][1]] = row; done++; onProgress && onProgress(done, plan.length); });
  }));
  await browser.close();
  return { rows, errors: errs.flat() };
}
