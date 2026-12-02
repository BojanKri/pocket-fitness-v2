import { existsSync } from 'node:fs';
import { loadEnv } from './env.js';
import { createDb } from './db.js';
import { createLocalMailer } from './lib/mailer.js';
import { buildApp } from './app.js';
import { resolveVapid } from './lib/vapid.js';

if (existsSync('.env')) process.loadEnvFile('.env');
const baseEnv = loadEnv();
const db = createDb(baseEnv.DATABASE_URL);
// Bez VAPID ključeva u okruženju: iz baze (ili se generišu jednom).
const env = await resolveVapid(db, baseEnv);
const mailer = createLocalMailer({ dir: env.MAIL_MODE === 'dev' ? env.MAIL_DIR : undefined });

const app = await buildApp({ env, db, mailer });

const close = async (signal: string) => {
  app.log.info(`${signal} – gasim`);
  await app.close();
  await db.$disconnect();
  process.exit(0);
};
process.on('SIGINT', () => void close('SIGINT'));
process.on('SIGTERM', () => void close('SIGTERM'));

await app.listen({ port: env.PORT, host: env.HOST });
