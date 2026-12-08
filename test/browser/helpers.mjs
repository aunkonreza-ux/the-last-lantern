import { chromium } from 'playwright';
import { existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { serve } from '../bot/serve.mjs';
import { launchOptions } from '../bot/runner.mjs';

const root = new URL('../../', import.meta.url).pathname;

export async function setup() {
  if (!existsSync(root + 'dist/game.js')) execFileSync('node', ['tools/build.mjs'], { cwd: root, stdio: 'inherit' });
  const srv = await serve(root + 'dist');
  const browser = await chromium.launch(launchOptions());
  return { base: srv.base, browser, close: async () => { await browser.close(); await srv.close(); } };
}

// Opens the game with ?debug=1 and waits until it has booted. Returns { page, errors }.
export async function open(ctx, base, { init } = {}) {
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
  if (init) await page.addInitScript(init);
  await page.goto(base + '/index.html?debug=1');
  await page.waitForFunction(() => window.__game && window.__director, null, { timeout: 180000 });
  return { page, errors };
}
export const newContext = (browser) => browser.newContext({ viewport: { width: 390, height: 664 } });
