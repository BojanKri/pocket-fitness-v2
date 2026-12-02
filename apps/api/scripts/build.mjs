// `npm run build -w @pf/api` – produkcijski bundle (esbuild): dist/server.js i dist/seed-prod.js.
// @pf/contracts (TypeScript izvor u workspace-u) i generisani Prisma klijent ulaze u bundle;
// npm paketi ostaju spoljni (instalirani u node_modules).
import { build } from 'esbuild';
import { readFileSync, rmSync } from 'node:fs';
import { URL } from 'node:url';

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const external = [...Object.keys(pkg.dependencies ?? {}), ...Object.keys(pkg.devDependencies ?? {})].filter(
  (d) => d !== '@pf/contracts',
);

rmSync(new URL('../dist', import.meta.url), { recursive: true, force: true });
await build({
  entryPoints: { server: 'src/server.ts', 'seed-prod': 'prisma/seed-prod.ts' },
  outdir: 'dist',
  bundle: true,
  platform: 'node',
  target: 'node24',
  format: 'esm',
  sourcemap: true,
  // Podputanje paketa (npr. "@prisma/client/runtime/…") je takođe spolja.
  external: [...external, ...external.map((d) => `${d}/*`)],
  logLevel: 'info',
});
