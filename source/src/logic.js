/**
 * Lanternfall is a single-player game that runs entirely in the browser
 * (public/game.js). The room server is not used for gameplay; this file only
 * keeps the template's contract valid. Online leaderboards can build on it later.
 */
export const meta = { game: "Lanternfall: Night Runners", minPlayers: 1, maxPlayers: 1 };
export function setup(players) { return { players: [...players], scores: [] }; }
export function validateAction(state, playerId, action) {
  if (!action || action.type !== "noop") return { ok: false, error: "single-player game: no server actions" };
  return { ok: true };
}
export function applyAction(state) { return { ...state }; }
export function isGameOver() { return { over: false }; }
export function viewFor(state) { return { players: state.players }; }
