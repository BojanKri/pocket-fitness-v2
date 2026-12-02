import { existsSync, copyFileSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { parseEnv } from 'node:util';

export const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const apiDir = join(root, 'apps', 'api');
export const webDir = join(root, 'apps', 'web');
export const dataDir = join(root, '.data');

/**
 * Čita apps/api/.env (pravi ga iz .env.example ako ne postoji).
 * Vraća objekat i NE menja process.env – te vrednosti su samo za API proces.
 */
export function loadApiEnv() {
  const envFile = join(apiDir, '.env');
  if (!existsSync(envFile)) {
    copyFileSync(join(apiDir, '.env.example'), envFile);
    console.log('[env] napravljen apps/api/.env iz .env.example');
  }
  const env = parseEnv(readFileSync(envFile, 'utf8'));
  if (!env.DATABASE_URL) throw new Error('DATABASE_URL nije podešen u apps/api/.env');
  return env;
}

/** Lokalno: ako u apps/api/.env nema VAPID ključeva, generiše ih (Web Push). Vraća ažurirani env. */
export async function ensureVapidKeys(env) {
  if (env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY) return env;
  const webpush = await import('web-push');
  const keys = webpush.generateVAPIDKeys();
  const envFile = join(apiDir, '.env');
  let text = readFileSync(envFile, 'utf8');
  const set = (name, value) => {
    const re = new RegExp(`^${name}=.*$`, 'm');
    text = re.test(text) ? text.replace(re, `${name}=${value}`) : `${text.trimEnd()}\n${name}=${value}\n`;
  };
  set('VAPID_PUBLIC_KEY', keys.publicKey);
  set('VAPID_PRIVATE_KEY', keys.privateKey);
  if (!env.VAPID_SUBJECT) set('VAPID_SUBJECT', 'mailto:admin@pocket.local');
  writeFileSync(envFile, text);
  console.log('[env] generisani VAPID ključevi za Web Push u apps/api/.env');
  return parseEnv(text);
}
