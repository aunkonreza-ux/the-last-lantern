// Scene director (Stage 0 stub). Owns "which scene is the player in" and the life of a run,
// so later stages can add explore, hub and mission scenes around the existing runner without
// touching Game itself. For now it has one job beyond bookkeeping: a run starts once and
// finishes at most once, so its rewards can never be paid twice.
export class SceneDirector {
  constructor() {
    this.scene = 'boot';
    this.run = null;       // { id, mode, idx, hero, variant, finished, outcome }
    this.runs = 0;         // runs started
    this.finished = 0;     // runs whose rewards were paid
    this.ignored = 0;      // duplicate finishes that were dropped
    this.listeners = [];
  }
  on(fn) { this.listeners.push(fn); }
  emit(ev) { for (const f of this.listeners) try { f(ev, this); } catch (e) { console.error(e); } }
  enter(scene) {
    if (scene === this.scene) return;
    const from = this.scene; this.scene = scene;
    this.emit({ type: 'scene', from, to: scene });
  }
  // Wraps game.start and game.finish. Anything that starts a run (menus, retry, tests) goes through here.
  attach(game) {
    const start = game.start, finish = game.finish, d = this;
    game.start = function (mode, idx, heroId, variant) {
      if (d.run && !d.run.finished) d.abandon('restart');
      d.run = { id: ++d.runs, mode, idx, hero: heroId, variant: variant || null, finished: false, outcome: null };
      d.enter('run');
      d.emit({ type: 'runStart', run: d.run });
      return start.apply(this, arguments);
    };
    game.finish = function (cleared) {
      const r = d.run;
      if (!r || r.finished) { d.ignored++; return; }
      r.finished = true; r.outcome = cleared ? 'clear' : 'fail';
      d.finished++;
      const out = finish.apply(this, arguments);
      if (d.scene === 'run') d.enter('results');
      d.emit({ type: 'runEnd', run: r });
      return out;
    };
    this.game = game;
    return this;
  }
  // Leaving a run without finishing it (quit to menu): no rewards, and a late finish is ignored.
  abandon(why = 'quit') {
    const r = this.run; if (!r || r.finished) return;
    r.finished = true; r.outcome = why;
    this.emit({ type: 'runEnd', run: r });
  }
}
