# Game source (v3.12.0)

## Building (since Stage 0)

The live site is built from this source by CI. Nothing built is committed any more.

```sh
npm ci
npm run build        # dist/: game.js from client-src, static files from the repo root, list.json, sw.js
npm test             # unit tests (save v2, rank cap, auto quality, service worker)
npm run test:browser # headless Chrome: smoke, save, run lifecycle (Playwright)
npm run bot          # 360-run bot playtest compared with the 3.12.0 baseline (test/bot/)
npm run serve        # http://localhost:8081/ (add ?debug=1 for the debug overlay)
```

`tools/build.mjs` replaces `client-src/build.mjs` (kept for reference; it has hard-coded paths
from the old sandbox). `.github/workflows/pages.yml` builds, tests and publishes `dist/` on every
push to main; `.github/workflows/ci.yml` runs the same tests plus the bot comparison on pull requests.
The 3.12.0 release as it was shipped (hand-built `game.js`) is commit b80e15a, tagged `v3.12.0`.


`client-src/` is the original modular source of the game, recovered from the
Higgsfield site "lanternfall-run" (app/client-src) at version 3.5.2.
Versions 3.6.0 to 3.12.0 had been patched straight into the built `game.js`;
they have since been ported back here, one commit per version:

- 3.6 / 3.7: enemy perception, dodgeable Moth, enemy looks (`ai.js`)
- 3.8: relaxed Story Mode (`storymode.js`)
- 3.9: Flow skill chain (`flow.js`)
- 3.10 / 3.11: ASMR audio layer install hook (`asmr.js` itself stays at the repo root)
- 3.12: longer tutorial (slide, corner, strike), scrapes, toast queue,
  race rank, story bubble layout, difficulty retune

### How the port was checked

Each version was checked against the shipped bundle for that version. Both
were re-minified with esbuild 0.28.2 and compared token by token with
identifiers normalised. The only differences left in 3.12.0 are two that
mean the same thing:

- `gloamNotice`: `!(!a || !b) && (...)` versus `!a || !b || (...)`
- the shipped `flowAdd` takes an unused second parameter

For that comparison the three new modules were pasted into `game.js` just
before `installItems(Game)`, which is where the shipped patches put them.
A normal esbuild build keeps them as separate modules. That changes the
order of the bundle, not what it does, and a browser smoke test of the
normal build (load, title screen, start the first stage) showed no errors.

## Reproducible build (verified)

At v3.5.2, building `client-src/main.js` with these exact tools gave a `game.js`
that was byte-identical to the shipped v3.5.2 bundle (commit c419ab0,
sha256 6b0eddb0e1332df93c7a7184818fc66ec305fcc03a2ef9f8317cec6ae7cafb2b):

- esbuild 0.24.2
- three 0.170.0
- options: bundle, minify, format esm, target safari15, legalComments eof

```js
import { build } from 'esbuild';
await build({ entryPoints: ['source/client-src/main.js'], bundle: true, minify: true,
  format: 'esm', target: ['safari15'], outfile: 'game.js', legalComments: 'eof' });
```

`client-src/build.mjs` is the original script; it has hard-coded paths from
the Higgsfield sandbox and also regenerates `sw.js` and `assets/list.json`.

`package.json`, `scripts/`, `src/` and `design/` came along from the same
site (its Cloudflare worker wrapper and design notes) and are kept for
reference. `design/assets.csv` lists where each asset came from.
