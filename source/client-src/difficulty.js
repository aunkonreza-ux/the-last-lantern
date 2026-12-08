// One place for difficulty. Each level sets real game parameters; applyDifficulty() rebuilds the
// shared tuning tables from their normal values every time a run starts, so nothing stacks.
import { TUNING as T, SURVIVAL } from './config.js';
import { CHASE, KINDS } from './gamechase.js';
import { ROUTE } from './route.js';
import { DAY } from './gameloop.js';

export const DIFF_ORDER = ['story', 'easy', 'normal', 'hard', 'nightmare'];
export const DIFFICULTY = {
  story: { expect: 'Missed corners only knock you down. Crashes never end the run. Long warnings.', reaction: 1.4, statusDur: 0.5, fronts: 0.5, name: 'Story', desc: 'Enjoy the tale. Slow monsters, wide gaps, no instant crashes.', challenge: 'Very low', pips: 1, color: '#8ff4ff', mult: 0.5,
    speed: { base: 0.82, max: 0.75, ramp: 0.6, perDay: 0.3 }, obstacles: { gap: 1.45, complex: 0.35 },
    route: { gap: 1.3, junction: 0.35, dead: 0.1, safeLanterns: true }, monsters: { close: 0.6, aggression: 0.55, recover: 0.55, spawn: 1.6, chase: 0.94 },
    collision: { hardWall: 99, hardObstacle: 99, danger: 1.25 }, pickups: { energy: 1.35, skills: 0.7 }, escape: 45, night: 1.3, boss: 1.4 },
  easy: { expect: 'Only very fast crashes end the run. Plenty of energy. Short monster effects.', reaction: 1.2, statusDur: 0.7, fronts: 0.75, name: 'Easy', desc: 'Forgiving walls and patient monsters. Good for learning turns.', challenge: 'Low', pips: 2, color: '#9dffb0', mult: 0.75,
    speed: { base: 0.9, max: 0.88, ramp: 0.8, perDay: 0.6 }, obstacles: { gap: 1.2, complex: 0.7 },
    route: { gap: 1.12, junction: 0.7, dead: 0.3, safeLanterns: true }, monsters: { close: 0.8, aggression: 0.8, recover: 0.8, spawn: 1.25, chase: 0.97 },
    collision: { hardWall: 16, hardObstacle: 15, danger: 1.1 }, pickups: { energy: 1.15, skills: 0.85 }, escape: 52, night: 1.15, boss: 1.2 },
  normal: { expect: 'Fast crashes end the run. One stumble is safe, two in a row and you are caught.', reaction: 1, statusDur: 1, fronts: 1, name: 'Normal', desc: 'The way the city was meant to be run.', challenge: 'Medium', pips: 3, color: '#ffd070', mult: 1,
    speed: { base: 1, max: 1, ramp: 1, perDay: 1 }, obstacles: { gap: 1, complex: 1 },
    route: { gap: 1, junction: 1, dead: 0.45, safeLanterns: true }, monsters: { close: 1, aggression: 1, recover: 1, spawn: 1, chase: 1 },
    collision: { hardWall: 13, hardObstacle: 12, danger: 1 }, pickups: { energy: 1, skills: 1 }, escape: 60, night: 1, boss: 1 },
  hard: { expect: 'Less time to react, more dead ends, quicker monsters, longer effects.', reaction: 0.9, statusDur: 1.1, fronts: 1.2, name: 'Hard', desc: 'Faster streets, more dead ends, monsters that never give up.', challenge: 'High', pips: 4, color: '#ff9a4a', mult: 1.4,
    speed: { base: 1.08, max: 1.1, ramp: 1.2, perDay: 1.3 }, obstacles: { gap: 0.85, complex: 1 },
    route: { gap: 0.88, junction: 1.2, dead: 0.55, safeLanterns: true }, monsters: { close: 1.15, aggression: 1.25, recover: 1.25, spawn: 0.8, chase: 1.02 },
    collision: { hardWall: 12, hardObstacle: 11, danger: 0.9 }, pickups: { energy: 0.9, skills: 1.2 }, escape: 66, night: 0.9, boss: 0.85 },
  nightmare: { expect: 'Fastest streets, fewest safe paths, smartest hunters. Warnings stay on, never blind turns.', reaction: 0.85, statusDur: 1.2, fronts: 1.35, name: 'Nightmare', desc: 'For legends. Few safe paths, brutal crashes, relentless hunters. Still fair: every warning stays.', challenge: 'Extreme', pips: 5, color: '#ff4a6a', mult: 2,
    speed: { base: 1.15, max: 1.2, ramp: 1.4, perDay: 1.6 }, obstacles: { gap: 0.72, complex: 1 },
    route: { gap: 0.78, junction: 1.4, dead: 0.7, safeLanterns: true }, monsters: { close: 1.3, aggression: 1.5, recover: 1.5, spawn: 0.65, chase: 1.04 },
    collision: { hardWall: 11, hardObstacle: 10, danger: 0.85 }, pickups: { energy: 0.8, skills: 1.4 }, escape: 72, night: 0.8, boss: 0.7 },
};
export const diffOf = (id) => DIFFICULTY[id] || DIFFICULTY.normal;

let BASE = null;
const clone = (o) => JSON.parse(JSON.stringify(o));
function snapshot() { BASE = { CHASE: clone(CHASE), KINDS: clone(KINDS), ROUTE: clone(ROUTE), DAY: clone(DAY), SURVIVAL: clone(SURVIVAL), orbValue: T.orbValue }; }
function reset(target, src) { for (const k of Object.keys(src)) target[k] = clone(src[k]); }

export function applyDifficulty(id) {
  if (!BASE) snapshot();
  const D = diffOf(id);
  reset(CHASE, BASE.CHASE); reset(ROUTE, BASE.ROUTE); reset(DAY, BASE.DAY); reset(SURVIVAL, BASE.SURVIVAL);
  for (const k of Object.keys(BASE.KINDS)) Object.assign(KINDS[k], clone(BASE.KINDS[k]));
  // running speed
  SURVIVAL.baseSpeed *= D.speed.base; SURVIVAL.maxSpeed *= D.speed.max; SURVIVAL.speedRamp *= D.speed.ramp;
  // monsters: how fast they close in, how long until you shake them, how often they grab
  CHASE.closeSpeed *= D.monsters.close; CHASE.recoverTime *= D.monsters.recover; CHASE.recoverDist *= D.monsters.recover;
  CHASE.dangerDist *= D.collision.danger; CHASE.hardSpeed = D.collision.hardObstacle;
  for (const k of Object.keys(KINDS)) { const K = KINDS[k]; K.cd /= D.monsters.aggression; K.react /= Math.sqrt(D.monsters.aggression); }
  // streets: corner spacing, how many junctions, how many dead ends, crash speed at walls
  ROUTE.gap = ROUTE.gap.map((g) => g * D.route.gap); ROUTE.deadChance = D.route.dead; ROUTE.hardWallSpeed = D.collision.hardWall;
  const M = ROUTE.mix; const j = Math.min(0.6, M.junction * D.route.junction); const rest = 1 - j; const bt = M.bend + M.turn;
  ROUTE.mix = { bend: M.bend / bt * rest, turn: M.turn / bt * rest, junction: j };
  // day escape length and energy
  ROUTE.swipeRange = BASE.ROUTE.swipeRange * D.reaction; ROUTE.cueAt = 30 * D.reaction;
  DAY.escape = D.escape; DAY.perDay = BASE.DAY.perDay * D.speed.perDay;
  T.orbValue = BASE.orbValue * D.pickups.energy;
  return D;
}
