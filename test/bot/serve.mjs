// Minimal static file server for tests (no caching, so a rebuilt dist/ is always what is served).
import { createServer } from 'node:http';
import { createReadStream, statSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.jpg': 'image/jpeg', '.glb': 'model/gltf-binary', '.m4a': 'audio/mp4', '.mp3': 'audio/mpeg' };

export function serve(dir, port = 0) {
  const server = createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p.endsWith('/')) p += 'index.html';
    const file = normalize(join(dir, p));
    if (!file.startsWith(normalize(dir))) { res.writeHead(403); return res.end(); }
    let st; try { st = statSync(file); } catch { res.writeHead(404); return res.end('not found'); }
    if (!st.isFile()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream', 'content-length': st.size, 'cache-control': 'no-store' });
    createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve({ server, base: `http://localhost:${server.address().port}`, close: () => new Promise((r) => server.close(r)) })));
}

// CLI: node test/bot/serve.mjs <dir> [port]
if (import.meta.url === `file://${process.argv[1]}`) {
  const [dir = 'dist', port = '8081'] = process.argv.slice(2);
  const s = await serve(join(process.cwd(), dir), +port);
  console.log(`serving ${dir} at ${s.base}/`);
}
