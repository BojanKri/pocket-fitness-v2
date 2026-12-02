// `npm run dev` – diže lokalni Postgres, primenjuje migracije, pa pokreće API i web.
import { join } from 'node:path';
import { existsSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { startEmbeddedDb } from './lib/embedded-db.mjs';
import { apiDir, dataDir, ensureVapidKeys, loadApiEnv, root, webDir } from './lib/env.mjs';

const env = await ensureVapidKeys(loadApiEnv());
const firstRun = !existsSync(join(dataDir, 'postgres', 'PG_VERSION'));
const db = await startEmbeddedDb({
  url: env.DATABASE_URL,
  dataDir: join(dataDir, 'postgres'),
  log: (m) => console.log(`[db] ${m}`),
});

const npm = (args, cwd) => spawnSync(`npm ${args.join(' ')}`, { cwd, stdio: 'inherit', shell: true });
// Generisani Prisma klijent nije u gitu, a Prisma 7 ga ne pravi sam posle migracije.
if (npm(['run', 'db:generate'], apiDir).status !== 0) process.exit(1);
if (npm(['run', 'db:deploy'], apiDir).status !== 0) process.exit(1);
if (firstRun) npm(['run', 'db:seed'], apiDir);

const colors = { api: '\x1b[36m', web: '\x1b[35m' };
const children = [];
function start(name, cwd) {
  if (!existsSync(join(cwd, 'package.json'))) return;
  // Vrednosti iz apps/api/.env (PORT, HOST…) dobija samo API – ng serve bi inače uzeo PORT=3000.
  const childEnv = { ...process.env, ...(name === 'api' ? env : {}), FORCE_COLOR: '1' };
  // stdin 'ignore': na Windows-u API (tsx) inače visi na startu dok je stdin otvoren pipe.
  const child = spawn('npm run dev', { cwd, shell: true, env: childEnv, stdio: ['ignore', 'pipe', 'pipe'] });
  const prefix = `${colors[name]}[${name}]\x1b[0m `;
  const pipe = (stream, out) => {
    let buf = '';
    stream.on('data', (d) => {
      buf += d;
      const lines = buf.split(/\r?\n/);
      buf = lines.pop() ?? '';
      for (const l of lines) out.write(prefix + l + '\n');
    });
  };
  pipe(child.stdout, process.stdout);
  pipe(child.stderr, process.stderr);
  children.push(child);
}

start('api', apiDir);
start('web', webDir);
console.log(`[dev] Web http://localhost:4200 · API http://localhost:${env.PORT ?? 3000}/api/docs · ${root}`);

let stopping = false;
async function shutdown() {
  if (stopping) return;
  stopping = true;
  for (const c of children) {
    if (process.platform === 'win32')
      spawnSync('taskkill', ['/pid', String(c.pid), '/T', '/F'], { stdio: 'ignore' });
    else c.kill('SIGTERM');
  }
  await db.stop();
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
