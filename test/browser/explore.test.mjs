// Stage 1 preview: walk Festival Streets, solve the lantern puzzle, take the memory, run the chase
// and come back to a restored district. Drives the real game in headless Chrome.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { setup, open, newContext } from './helpers.mjs';

let env, ctx, page, errors;
before(async () => {
  env = await setup(); ctx = await newContext(env.browser);
  ({ page, errors } = await open(ctx, env.base, { init: `if (!sessionStorage.s) { sessionStorage.s = 1; localStorage.clear(); }` }));
  await page.evaluate(() => { __save.data.story = { prologue: 1 }; __save.data.tutorialDone = true; __ui.show('menu'); });
});
after(async () => { assert.deepEqual(errors, []); await ctx.close(); await env.close(); });

const X = (fn, arg) => page.evaluate(fn, arg);
const state = () => X(() => { const e = __explore(); const s = __save.data.districts.market; return { active: e.active, ui: __ui.current, scene: __director.scene, x: e.body.x, z: e.body.z, dialog: !!e.dialog, near: e.near && e.near.id, s: JSON.parse(JSON.stringify(s)) }; });
const closeDialog = () => X(() => { const e = __explore(); let n = 0; while (e.dialog && n++ < 20) e.advance(); });
const goTo = (x, z) => X(([x, z]) => { const e = __explore(); e.body.x = x; e.body.z = z; e.body.vx = e.body.vz = 0; }, [x, z]);
// Walks with the stick for a fixed amount of game time (steps the mode directly, so a slow CI
// machine walks the same distance as a fast one).
const walk = (sec, yaw) => X(([sec, yaw]) => { const e = __explore(); if (yaw !== null) { e.yaw = yaw; e.dragAt = e.time; } e.stick.y = -1; for (let i = 0; i < sec * 60; i++) e.update(1 / 60); e.stick.y = 0; for (let i = 0; i < 30; i++) e.update(1 / 60); }, [sec, yaw]);
const actAt = async (x, z) => { await goTo(x, z); await X(() => __explore().act()); };

test('menu button opens the district with its arrival line', async () => {
  await page.click('#m-explore');
  await page.waitForFunction(() => __explore() && __explore().active);
  const s = await state();
  assert.equal(s.ui, 'explore'); assert.equal(s.scene, 'explore'); assert.ok(s.dialog);
  assert.match(await page.textContent('#ex-say'), /6:17/);
  await closeDialog();
});

test('the stick moves the player and walls stop them', async () => {
  const a = await state();
  await walk(0.9, null);
  const b = await state();
  assert.ok(b.z < a.z - 1.5, `moved ${a.z} -> ${b.z}`);
  // the shrine gate is closed: walking north into it stops at the gate
  await goTo(-16, -20); await walk(1.5, 0);
  const c = await state(); assert.ok(c.z > -22.4, 'blocked by the gate at ' + c.z);
});

test('lantern puzzle: a wrong order resets, the mural order opens the shrine', async () => {
  await actAt(-12, -12.8); // red first: wrong
  let s = await state(); assert.deepEqual(s.s.lit, []); await closeDialog();
  await actAt(0, -17.8); s = await state(); assert.deepEqual(s.s.lit, ['gold']);
  await actAt(11.5, -12.8); s = await state(); assert.deepEqual(s.s.lit, ['gold', 'blue']);
  await actAt(-12, -12.8); s = await state(); assert.equal(s.s.shrine, true); await closeDialog();
  // now the gate is open and the memory can be reached on foot
  await goTo(-16, -20); await walk(1.5, 0);
  s = await state(); assert.ok(s.z < -24, 'walked through the gate to ' + s.z);
  await actAt(-16, -28.5); s = await state(); assert.equal(s.s.memory, true);
  assert.deepEqual(await X(() => __save.data.fragments.market), [0]);
  await closeDialog();
});

test('after the memory Hollows patrol: caught on Normal means the shrine gate, on Story only a nudge', async () => {
  const info = await X(() => ({ n: __explore().hollows && __explore().hollows.length, goal: document.querySelector('#ex-goal').textContent, heat: document.querySelector('#ex-heat').classList.contains('on') }));
  assert.equal(info.n, 2); assert.match(info.goal, /Hollows/); assert.ok(info.heat, 'heat bar shown');
  const was = await X(() => __save.data.difficulty);
  // stand 2.5 m in front of the street patrol and wait
  const standBefore = (diff) => X((diff) => {
    __save.data.difficulty = diff; const e = __explore(); e.events.length = 0;
    const h = e.hollows[0]; h.pause = 0; e.body.x = h.x - Math.sin(h.facing) * 2.5; e.body.z = h.z - Math.cos(h.facing) * 2.5; e.body.vx = e.body.vz = 0;
    for (let i = 0; i < 600 && !e.events.includes('caught'); i++) e.update(1 / 60);
    return { caught: e.events.includes('caught'), x: e.body.x, z: e.body.z, n: e.st.caught || 0, dialog: !!e.dialog };
  }, diff);
  const a = await standBefore('normal');
  assert.ok(a.caught, 'caught on Normal'); assert.deepEqual([a.x, a.z], [-16, -20.6]); assert.equal(a.n, 1); assert.ok(a.dialog);
  await closeDialog();
  const b = await standBefore('story');
  assert.ok(b.caught, 'touched on Story'); assert.notDeepEqual([b.x, b.z], [-16, -20.6]); assert.equal(b.n, 1, 'no reset on Story');
  await closeDialog();
  // the north gate won't start the chase while a Hollow is onto you
  await X(() => { __explore().hollows[0].aw = 0.8; });
  await actAt(0, -31);
  assert.equal(await X(() => __game.state === 'run'), false);
  assert.match(await page.textContent('#ex-say'), /hunting you/);
  await closeDialog();
  await X(() => { for (const h of __explore().hollows) h.aw = 0; });
  await X((was) => { __save.data.difficulty = was; }, was);
});

test('the north gate starts the chapter 1 chase, and clearing it returns to a restored district', async () => {
  await actAt(0, -31);
  await page.waitForFunction(() => __game.state === 'run');
  assert.equal(await X(() => __director.run.returnTo), 'explore');
  await X(() => { const g = __game; g.tutorial = null; g.clear(); for (let k = 0; k < 600 && g.state !== 'idle'; k++) g.step(1 / 60); });
  await page.waitForFunction(() => __explore().active);
  let s = await state();
  assert.equal(s.ui, 'explore'); assert.equal(s.s.chase, true); assert.ok(s.z > -30);
  await closeDialog(); s = await state();
  assert.equal(s.s.restored, true);
  assert.equal(await X(() => __save.data.flags.market_restored), true);
  await closeDialog();
});

test('quitting a chase from pause goes back to the district', async () => {
  await actAt(0, -31);
  await page.waitForFunction(() => __game.state === 'run');
  await X(() => { __ui.hooks.pause(); __ui.hooks.quit(); });
  const s = await state(); assert.equal(s.active, true); assert.equal(s.ui, 'explore');
});

test('progress and position survive a reload; back button returns to the menu', async () => {
  await goTo(2, 8); await X(() => __explore().savePos());
  await page.reload(); await page.waitForFunction(() => window.__explore && __explore());
  const d = await X(() => __save.data.districts.market);
  assert.ok(d.shrine && d.memory && d.chase && d.restored); assert.deepEqual([d.pos.x, d.pos.z], [2, 8]);
  await X(() => __ui.show('menu')); await page.click('#m-explore'); await page.waitForFunction(() => __explore().active);
  const s = await state(); assert.deepEqual([s.x, s.z], [2, 8]);
  await page.click('#ex-back');
  assert.equal(await X(() => __ui.current), 'menu'); assert.equal(await X(() => __explore().active), false);
});
