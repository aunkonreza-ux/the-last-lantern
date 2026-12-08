// Run lifecycle regressions: boss timers, the scene director, and the failed-run rank cap.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { setup, open, newContext } from './helpers.mjs';

let env, ctx, page, errors;
before(async () => { env = await setup(); ctx = await newContext(env.browser); ({ page, errors } = await open(ctx, env.base)); });
after(async () => { assert.deepEqual(errors, []); await ctx.close(); await env.close(); });

test('boss timers run on game time: frozen while paused, dropped on restart', async () => {
  const r = await page.evaluate(async () => {
    const g = __game, S = __save; S.data.tutorialDone = true; S.data.unlocked.dawn = true;
    g.beforeBoss = () => false;
    g.start('stage', 4, 'suzu'); // Theatre Row: a boss with phases and captions
    g.spawnBoss(); const b = g.boss;
    const caps = []; const oc = g.ui.caption.bind(g.ui); g.ui.caption = (w, t) => { caps.push(t); return oc(w, t); };
    g.state = 'run'; g.meter = 100; g.startDawn(); // cracks the mask: phase captions are scheduled
    const scheduled = g.timers.length;
    await new Promise((res) => setTimeout(res, 2500)); // real time passes while "paused" (no steps)
    const whilePaused = caps.length;
    g.start('stage', 4, 'suzu'); // restart
    const after = g.timers.length;
    for (let i = 0; i < 60 * 6; i++) g.step(1 / 60);
    g.ui.caption = oc;
    return { scheduled, whilePaused, after, total: caps.length, hasBoss: !!b };
  });
  assert.ok(r.hasBoss); assert.ok(r.scheduled > 0, 'captions scheduled on the run clock');
  assert.equal(r.whilePaused, 0, 'nothing fired while no game time passed');
  assert.equal(r.after, 0, 'restart drops the old run\'s timers');
  assert.equal(r.total, 0, 'old captions never reach the new run');
});

test('boss timers fire after the right amount of game time', async () => {
  const r = await page.evaluate(() => {
    const g = __game; g.start('stage', 0, 'suzu'); g.tutorial = null;
    const log = []; g.after(0.5, () => log.push(+g.time.toFixed(2)));
    for (let i = 0; i < 60; i++) g.step(1 / 60);
    return log;
  });
  assert.equal(r.length, 1); assert.ok(r[0] >= 0.5 && r[0] < 0.55, String(r[0]));
});

test('scene director: 200 run start/finish cycles, rewards paid exactly once each', async () => {
  const r = await page.evaluate(() => {
    const g = __game, S = __save, D = __director;
    S.data.tutorialDone = true;
    const startRuns = D.runs, startFin = D.finished;
    let results = 0; const ur = g.ui.results; g.ui.results = () => { results++; };
    let expected = 0, double = 0;
    for (let i = 0; i < 200; i++) {
      const stage = i % 6; S.data.unlocked.stage = 6;
      g.start('stage', stage, 'suzu'); g.tutorial = null;
      for (let k = 0; k < 30; k++) g.step(1 / 60);
      g.distance = 400;
      const before = S.data.embers || 0;
      if (i % 3 === 0) { g.clear(); } else { g.die('test'); }
      for (let k = 0; k < 400 && g.state !== 'idle'; k++) g.step(1 / 60);
      const once = (S.data.embers || 0) - before;
      g.finish(true); g.finish(false); // late or duplicate finishes must be ignored
      if ((S.data.embers || 0) - before !== once) double++;
      if (once > 0) expected++;
      if (i % 50 === 49) { g.start('stage', 0, 'suzu'); D.abandon('quit'); g.finish(true); } // quit mid-run: no rewards, late finish ignored
    }
    g.ui.results = ur;
    return { runs: D.runs - startRuns, finished: D.finished - startFin, results, double, expected, ignored: D.ignored };
  });
  assert.equal(r.runs, 204); assert.equal(r.finished, 200); assert.equal(r.results, 200);
  assert.equal(r.double, 0); assert.equal(r.expected, 200);
  assert.ok(r.ignored >= 404);
});

test('failed chapter run with a high score ranks C at best', async () => {
  const r = await page.evaluate(() => {
    const g = __game; let R = null; const ur = g.ui.results; g.ui.results = (x) => { R = x; };
    g.start('stage', 0, 'suzu'); g.tutorial = null; g.score = g.stage.par * 2; g.die('test');
    for (let k = 0; k < 400 && g.state !== 'idle'; k++) g.step(1 / 60);
    g.ui.results = ur; return R && R.rank;
  });
  assert.equal(r, 'C');
});
