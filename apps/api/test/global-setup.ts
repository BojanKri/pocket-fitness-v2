// Pokreće zaseban embedded Postgres za testove (port 54339, sveža baza svaki put) i primenjuje migracije.
import { execSync } from 'node:child_process';
import { join } from 'node:path';
import type { TestProject } from 'vitest/node';
// @ts-expect-error – .mjs skripta bez tipova
import { startEmbeddedDb } from '../../../scripts/lib/embedded-db.mjs';

const TEST_DB_URL = 'postgresql://pf:pf@localhost:54339/pocket_fitness_test';

declare module 'vitest' {
  export interface ProvidedContext {
    dbUrl: string;
  }
}

export default async function setup(project: TestProject) {
  const db = await startEmbeddedDb({
    url: TEST_DB_URL,
    dataDir: join(import.meta.dirname, '..', '..', '..', '.data', 'postgres-test'),
    reset: true,
  });
  execSync('npx prisma migrate deploy', {
    cwd: join(import.meta.dirname, '..'),
    env: { ...process.env, DATABASE_URL: TEST_DB_URL },
    stdio: 'ignore',
  });
  project.provide('dbUrl', TEST_DB_URL);
  return async () => {
    await db.stop();
  };
}
