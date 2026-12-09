// Builds the playable site into dist/:
//   - game.js bundled from source/client-src/main.js (esbuild 0.24.2, three 0.170.0, see source/BUILD.md)
//   - the hand-written static files from the repo root (index.html, style.css, asmr.js, manifest, icons, assets)
//   - assets/list.json and sw.js, generated from what ends up in dist/
// Run: npm run build   (or: node tools/build.mjs [outDir])
import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = process.argv[2] ? join(process.cwd(), process.argv[2]) : join(root, 'dist');
const src = join(root, 'source/client-src');
const VERSION = readFileSync(join(src, 'config.js'), 'utf8').match(/VERSION = '([^']+)'/)[1];

// Static files copied as they are. Everything else at the root (source/, tools/, test/ ...) is not published.
const STATIC = ['index.html', 'style.css', 'asmr.js', 'manifest.webmanifest', '.nojekyll', 'icons', 'assets'];
// Files the game cannot start offline without. If any of these fails to download the service worker
// does not install (and the previous version keeps working). Everything else is cached one by one.
const CORE = ['./', 'game.js', 'asmr.js', 'style.css', 'manifest.webmanifest', 'assets/list.json'];

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
for (const f of STATIC) {
  const from = join(root, f);
  if (!existsSync(from)) throw new Error('missing static file: ' + f);
  cpSync(from, join(out, f), { recursive: true, filter: (p) => !p.endsWith(sep + 'list.json') || !p.includes(sep + 'assets' + sep) });
}

await build({
  entryPoints: [join(src, 'main.js')], bundle: true, minify: true, format: 'esm', target: ['safari15'],
  outfile: join(out, 'game.js'), legalComments: 'eof', logLevel: 'warning',
});

const walk = (d) => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
const posix = (p) => p.split(sep).join('/');
const assetFiles = walk(join(out, 'assets')).map((p) => posix(relative(join(out, 'assets'), p))).filter((f) => f !== 'list.json').sort();
writeFileSync(join(out, 'assets/list.json'), JSON.stringify(assetFiles));

const all = walk(out).map((p) => posix(relative(out, p))).filter((f) => f !== 'sw.js' && f !== '.nojekyll').sort();
// The cache name follows the content, so it changes exactly when a file changes (no hand bumping).
const hash = createHash('sha256');
for (const f of all) { hash.update(f + '\0'); hash.update(readFileSync(join(out, f))); }
const id = hash.digest('hex').slice(0, 12);
const rest = all.filter((f) => f !== 'index.html' && !CORE.includes(f));
let total = 0; for (const f of all) total += statSync(join(out, f)).size;

const sw = readFileSync(join(root, 'tools/sw.template.js'), 'utf8')
  .replace('__CACHE__', JSON.stringify(`lanternfall-v${VERSION}-${id}`))
  .replace('__CORE__', JSON.stringify(CORE))
  .replace('__REST__', JSON.stringify(rest));
writeFileSync(join(out, 'sw.js'), sw);
console.log(`built v${VERSION} into ${posix(relative(root, out)) || '.'}: ${all.length + 1} files, ${(total / 1048576).toFixed(2)} MB, cache ${id}`);
