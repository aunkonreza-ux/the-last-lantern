# Bot playtest

A scripted player (`bot.js`, from the 3.12 balancing work) plays seeded runs of every chapter at
every difficulty with two skill profiles, in headless Chrome. It is the Gate 0 check that a build
plays the same as 3.12.0.

- `plan.json`: the 360 runs (casual and skilled, 5 difficulties, 6 chapters, seeds 1 to 6)
- `baseline-3.12.0.jsonl`: results of that plan on the shipped 3.12.0 bundle
- `sweep.mjs <siteDir> <out.jsonl> [shards] [plan]`: runs a plan against a built site
- `compare.mjs <baseline> <candidate>`: per skill and difficulty comparison with tolerances (see `TOL`)

```sh
npm run build
node test/bot/sweep.mjs dist /tmp/bot.jsonl 4
node test/bot/compare.mjs test/bot/baseline-3.12.0.jsonl /tmp/bot.jsonl
```

Single runs are not reproducible across builds (a page carries pools and caches from run to run),
so the comparison is statistical. Set `CHROME_PATH` to use an installed Chrome instead of
Playwright's own.
