// Tiny static server for the built app (build/). Reads files per request, so
// rebuilding while it runs never crashes it (unlike `vite preview`). SPA fallback.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';

const root = new URL('../build/', import.meta.url).pathname;
const port = +(process.env.PORT || 4180);
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json' };

http.createServer(async (req, res) => {
  const url = decodeURIComponent((req.url || '/').split('?')[0]);
  const path = normalize(join(root, url)).startsWith(root) ? normalize(join(root, url)) : root;
  for (const p of [path, join(path, 'index.html'), join(root, '200.html')]) {
    try {
      const body = await readFile(p);
      const ext = extname(p);
      res.writeHead(200, { 'content-type': types[ext] || 'application/octet-stream', 'cache-control': p.includes('/immutable/') ? 'public, max-age=31536000, immutable' : 'no-cache' });
      res.end(body);
      return;
    } catch { /* try next */ }
  }
  res.writeHead(404); res.end('not found');
}).listen(port, '0.0.0.0', () => console.log(`nook build on http://0.0.0.0:${port}`));
