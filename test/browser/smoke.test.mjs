// The built game loads, reaches the title screen, starts chapter 1, and registers its service worker.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { setup, open, newContext } from './helpers.mjs';

let env;
before(async () => { env = await setup(); });
after(async () => { await env.close(); });

test('load, title, start chapter 1, service worker', async () => {
  const ctx = await newContext(env.browser);
  const { page, errors } = await open(ctx, env.base);
  assert.equal(await page.evaluate(() => __ui.current), 'title');
  const st = await page.evaluate(() => { __save.data.tutorialDone = true; __game.start('stage', 0, 'suzu'); for (let i = 0; i < 120; i++) __game.step(1 / 60); return { state: __game.state, dist: __game.distance, scene: __director.scene }; });
  assert.equal(st.state, 'run'); assert.ok(st.dist > 5); assert.equal(st.scene, 'run');
  const sw = await page.evaluate(async () => { const r = await navigator.serviceWorker.ready; return !!r.active; });
  assert.ok(sw, 'service worker active');
  assert.deepEqual(errors, []);
  await ctx.close();
});
