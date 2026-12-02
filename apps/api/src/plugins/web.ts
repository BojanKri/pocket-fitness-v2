import { createReadStream, existsSync, statSync } from 'node:fs';
import { extname, join, normalize, resolve, sep } from 'node:path';
import type { FastifyBaseLogger, FastifyReply, FastifyRequest } from 'fastify';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.txt': 'text/plain; charset=utf-8',
};

/** Vraća odgovor za web zahtev, ili null kad zahtev nije za web (API, ne-GET). */
export type WebHandler = (req: FastifyRequest, reply: FastifyReply) => FastifyReply | null;

/**
 * Hosting: API služi i build-ovanu web aplikaciju (isti domen → refresh kolačić ostaje SameSite=strict).
 * Fajlovi sa hešom u imenu se keširaju trajno; index.html, ngsw.json i service worker nikad.
 * Sve što nije /api i nije fajl vraća index.html (Angular rute). Koristi ga "not found" handler.
 */
export function createWebHandler(dir: string, log: FastifyBaseLogger): WebHandler | null {
  const root = resolve(dir);
  const index = join(root, 'index.html');
  if (!existsSync(index)) {
    log.warn({ dir: root }, 'WEB_DIR nema index.html – web se ne služi');
    return null;
  }
  log.info({ dir: root }, 'web aplikacija se služi sa API-ja');
  return (req, reply) => {
    let path: string;
    try {
      path = decodeURIComponent((req.url.split('?')[0] ?? '/').replace(/^\/+/, ''));
    } catch {
      return null;
    }
    if ((req.method !== 'GET' && req.method !== 'HEAD') || path === 'api' || path.startsWith('api/'))
      return null;
    const file = normalize(join(root, path));
    const inside = file === root || file.startsWith(root + sep);
    const isFile = inside && existsSync(file) && statSync(file).isFile();
    // Nepostojeći fajl sa ekstenzijom (npr. stari chunk posle novog deploy-a) je 404, a ne index.html.
    if (!isFile && extname(path)) return reply.code(404).type('text/plain; charset=utf-8').send('Not found');
    const target = isFile ? file : index;
    const name = target.slice(root.length + 1).replaceAll('\\', '/');
    const hashed = /-[A-Za-z0-9_-]{8,}\.(js|css)$/.test(name) || name.startsWith('media/');
    return reply
      .code(200)
      .header('content-type', TYPES[extname(target)] ?? 'application/octet-stream')
      .header('cache-control', hashed ? 'public, max-age=31536000, immutable' : 'no-cache')
      .send(createReadStream(target));
  };
}
