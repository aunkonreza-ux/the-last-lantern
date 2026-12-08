# Recovered source (v3.5.2)

`client-src/` is the original modular source of the game, recovered from the
Higgsfield site "lanternfall-run" (app/client-src). It is version 3.5.2.
Versions 3.6.0 to 3.12.0 were patched directly into the built `game.js`, so
they still have to be ported here (Phase A, task A2).

## Reproducible build (verified)

Building `client-src/main.js` with these exact tools gives a `game.js` that is
byte-identical to the shipped v3.5.2 bundle (commit c419ab0,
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
