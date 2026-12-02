// `npm run db` – pokreće samo lokalni Postgres (Ctrl+C gasi).
// `npm run db:reset` – briše lokalnu bazu, pravi novu, primenjuje migracije i seed.
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { startEmbeddedDb } from './lib/embedded-db.mjs';
import { apiDir, dataDir, loadApiEnv } from './lib/env.mjs';

const reset = process.argv.includes('--reset');
const env = loadApiEnv();
const log = (m) => console.log(`[db] ${m}`);

const db = await startEmbeddedDb({ url: env.DATABASE_URL, dataDir: join(dataDir, 'postgres'), reset, log });

const shutdown = async () => {
  log('gasim…');
  await db.stop();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

if (reset) {
  const run = (script) => {
    const r = spawnSync(`npm run ${script}`, { cwd: apiDir, stdio: 'inherit', shell: true });
    if (r.status !== 0) throw new Error(`npm run ${script} nije uspeo`);
  };
  run('db:deploy');
  run('db:seed');
  await shutdown();
} else {
  log('Ctrl+C za gašenje');
}
