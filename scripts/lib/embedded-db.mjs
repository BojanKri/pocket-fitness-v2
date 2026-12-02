// Lokalni Postgres iz node_modules (embedded-postgres) – bez instalacije i admin prava.
import EmbeddedPostgres from 'embedded-postgres';
import { existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';

/**
 * @param {{ url: string, dataDir: string, reset?: boolean, log?: (msg: string) => void }} opts
 * @returns {Promise<{ stop: () => Promise<void> }>}
 */
export async function startEmbeddedDb({ url, dataDir, reset = false, log = () => {} }) {
  const { port, username, password, pathname } = new URL(url);
  const database = decodeURIComponent(pathname.slice(1));

  if (reset && existsSync(dataDir)) {
    log(`brišem ${dataDir}`);
    rmSync(dataDir, { recursive: true, force: true });
  }

  const db = new EmbeddedPostgres({
    databaseDir: dataDir,
    port: Number(port),
    user: decodeURIComponent(username),
    password: decodeURIComponent(password),
    persistent: true,
    // Na Windows-u je podrazumevano WIN1252 – srpska slova (č, ć, đ…) se ne mogu upisati.
    initdbFlags: ['--encoding=UTF8', '--locale=C'],
    onLog: () => {},
    onError: (e) => log(String(e)),
  });

  if (!existsSync(join(dataDir, 'PG_VERSION'))) {
    log('inicijalizujem novu bazu…');
    await db.initialise();
  }
  await db.start();

  const client = db.getPgClient();
  await client.connect();
  const exists = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [database]);
  if (exists.rowCount === 0) {
    await client.query(`CREATE DATABASE "${database.replaceAll('"', '""')}"`);
    log(`napravljena baza "${database}"`);
  }
  await client.end();

  log(`Postgres radi na portu ${port}`);
  return { stop: () => db.stop() };
}
