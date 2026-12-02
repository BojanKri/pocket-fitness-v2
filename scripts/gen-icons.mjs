// Generiše PNG ikonice za PWA iz SVG izvora (apps/web/public/icons).
import sharp from 'sharp';
import { join } from 'node:path';
import { root } from './lib/env.mjs';

const dir = join(root, 'apps', 'web', 'public', 'icons');
const out = [
  ['icon.svg', 'icon-192.png', 192],
  ['icon.svg', 'icon-512.png', 512],
  ['icon.svg', 'favicon-32.png', 32],
  ['maskable.svg', 'maskable-512.png', 512],
  // iOS sam zaobljuje ivice – puna pozadina bez providnosti.
  ['maskable.svg', 'apple-touch-icon.png', 180],
  // Android statusna traka: samo bela silueta na providnom.
  ['badge.svg', 'badge-96.png', 96],
];
for (const [src, dst, size] of out) {
  await sharp(join(dir, src), { density: 384 }).resize(size, size).png().toFile(join(dir, dst));
  console.log(`icons/${dst} (${size}px)`);
}
