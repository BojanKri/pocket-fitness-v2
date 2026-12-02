// `npm run preview` – produkcioni build weba (sa service worker-om → Web Push) na http://localhost:4300,
// /api se prosleđuje API-ju (localhost:3000, mora da radi preko `npm run dev`).
// `--public`: za tunel ka telefonu – blokira /api/dev (mailbox sa linkovima) i /api/docs.
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer, request } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';
import { webDir } from './lib/env.mjs';

const PORT = Number(process.env.PREVIEW_PORT ?? 4300);
const API = { host: '127.0.0.1', port: Number(process.env.API_PORT ?? 3000) };
const isPublic = process.argv.includes('--public');
const dist = join(webDir, 'dist', 'web', 'browser');

if (!existsSync(join(dist, 'index.html'))) {
  console.error('[preview] nema build-a – pokreni: npm run build -w @pf/web');
  process.exit(1);
}

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.txt': 'text/plain; charset=utf-8',
};

function serveFile(res, file) {
  const name = file.slice(dist.length + 1).replaceAll('\\', '/');
  const hashed = /-[A-Za-z0-9_-]{8,}\.(js|css)$/.test(name) || name.startsWith('media/');
  res.writeHead(200, {
    'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
    'cache-control': hashed ? 'public, max-age=31536000, immutable' : 'no-cache',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'strict-origin-when-cross-origin',
  });
  createReadStream(file).pipe(res);
}

function proxy(req, res) {
  const upstream = request(
    {
      ...API,
      method: req.method,
      path: req.url,
      headers: { ...req.headers, host: `${API.host}:${API.port}` },
    },
    (up) => {
      res.writeHead(up.statusCode ?? 502, up.headers);
      up.pipe(res); // radi i za SSE (stream)
    },
  );
  upstream.on('error', () => {
    if (!res.headersSent) res.writeHead(502, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: { code: 'INTERNAL', message: 'API is not running' } }));
  });
  req.pipe(upstream);
  res.on('close', () => upstream.destroy());
}

createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://x');
  if (url.pathname.startsWith('/api/')) {
    if (isPublic && /^\/api\/(dev|docs)(\/|$)/.test(url.pathname)) {
      res.writeHead(404).end();
      return;
    }
    proxy(req, res);
    return;
  }
  const path = normalize(join(dist, decodeURIComponent(url.pathname)));
  if (!path.startsWith(dist + sep) && path !== dist) {
    res.writeHead(400).end();
    return;
  }
  if (existsSync(path) && statSync(path).isFile()) return serveFile(res, path);
  // SPA: nepoznate rute bez ekstenzije → index.html
  if (!extname(url.pathname)) return serveFile(res, join(dist, 'index.html'));
  res.writeHead(404).end();
}).listen(PORT, () => {
  console.log(
    `[preview] http://localhost:${PORT}${isPublic ? ' (javni režim: /api/dev i /api/docs blokirani)' : ''}`,
  );
});
