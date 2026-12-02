import { inject } from 'vitest';
import type { AuthResponse, RegisterBody } from '@pf/contracts';
import { buildApp } from '../src/app.js';
import { createDb, type Db } from '../src/db.js';
import { loadEnv } from '../src/env.js';
import { createLocalMailer, type Mailer } from '../src/lib/mailer.js';
import type { PushResult, PushSender, PushTarget } from '../src/lib/push.js';
import type { App } from '../src/types.js';

export interface TestCtx {
  app: App;
  db: Db;
  mailer: Mailer;
}

/** Lažni Web Push: pamti poslato; sledeći rezultat se može podesiti. */
export function fakePush() {
  const sent: { target: PushTarget; payload: string }[] = [];
  let next: PushResult = 'ok';
  const sender: PushSender & { sent: typeof sent; respond: (r: PushResult) => void } = {
    publicKey: 'test-public-key',
    sent,
    respond: (r) => (next = r),
    async send(target, payload) {
      sent.push({ target, payload });
      return next;
    },
  };
  return sender;
}

export async function createTestApp(
  opts: { push?: PushSender | null; rateLimit?: boolean } = {},
): Promise<TestCtx> {
  const env = loadEnv({
    NODE_ENV: 'test',
    LOG_LEVEL: 'silent',
    DATABASE_URL: inject('dbUrl'),
    JWT_SECRET: 'test-secret-test-secret-test-secret-123',
    APP_URL: 'http://localhost:4200',
    MAIL_MODE: 'memory',
    RATE_LIMIT: opts.rateLimit ? 'true' : 'false',
    JOBS: 'false',
  });
  const db = createDb(env.DATABASE_URL);
  const mailer = createLocalMailer();
  const app = await buildApp({ env, db, mailer, push: opts.push ?? null, logger: false });
  await app.ready();
  return { app, db, mailer };
}

export async function closeTestApp(ctx: TestCtx) {
  await ctx.app.close();
  await ctx.db.$disconnect();
}

export async function resetDb(db: Db) {
  const tables = await db.$queryRaw<{ tablename: string }[]>`
    SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  if (tables.length) {
    await db.$executeRawUnsafe(`TRUNCATE ${tables.map((t) => `"${t.tablename}"`).join(', ')} CASCADE`);
  }
}

let counter = 0;
export interface Session {
  token: string;
  cookie: string;
  user: AuthResponse['user'];
  auth: { authorization: string };
}

/** Kolačić iz set-cookie zaglavlja, spreman za `cookie` zaglavlje sledećeg zahteva. */
export function refreshCookieOf(res: { headers: Record<string, unknown> }): string {
  const raw = res.headers['set-cookie'];
  const list = Array.isArray(raw) ? raw : [raw];
  const c = list.find((v): v is string => typeof v === 'string' && v.startsWith('pf_refresh='));
  if (!c) throw new Error('No refresh cookie');
  return c.split(';')[0]!;
}

function toSession(res: { json: () => unknown; headers: Record<string, unknown> }): Session {
  const body = res.json() as AuthResponse;
  return {
    token: body.accessToken,
    cookie: refreshCookieOf(res),
    user: body.user,
    auth: { authorization: `Bearer ${body.accessToken}` },
  };
}

export async function register(
  app: App,
  body: Partial<RegisterBody> & Pick<RegisterBody, 'role'>,
): Promise<Session> {
  counter++;
  const res = await app.inject({
    method: 'POST',
    url: '/api/auth/register',
    payload: {
      email: `user${counter}@test.local`,
      password: 'password123',
      name: `User ${counter}`,
      ...body,
    },
  });
  if (res.statusCode !== 201) throw new Error(`register failed: ${res.statusCode} ${res.body}`);
  return toSession(res);
}

export async function login(app: App, email: string, password: string): Promise<Session> {
  const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password } });
  if (res.statusCode !== 200) throw new Error(`login failed: ${res.statusCode} ${res.body}`);
  return toSession(res);
}

export async function makeAdmin(ctx: TestCtx): Promise<Session> {
  const s = await register(ctx.app, { role: 'COACH', name: 'Admin' });
  await ctx.db.user.update({ where: { id: s.user.id }, data: { isAdmin: true } });
  await ctx.db.coachProfile.update({ where: { userId: s.user.id }, data: { status: 'APPROVED' } });
  return s;
}

export async function makeApprovedCoach(ctx: TestCtx, name = 'Coach'): Promise<Session> {
  const s = await register(ctx.app, { role: 'COACH', name });
  await ctx.db.coachProfile.update({ where: { userId: s.user.id }, data: { status: 'APPROVED' } });
  return s;
}

/** Trener napravi pozivnicu, novi klijent se registruje sa kodom. */
export async function makeLinkedClient(ctx: TestCtx, coach: Session, name = 'Client'): Promise<Session> {
  const inv = await ctx.app.inject({
    method: 'POST',
    url: '/api/coach/invites',
    headers: coach.auth,
    payload: {},
  });
  return register(ctx.app, { role: 'CLIENT', name, inviteCode: inv.json().code });
}

/** Čeka da uslov postane tačan (isporuka ide asinhrono preko LISTEN/NOTIFY). */
export async function waitFor<T>(fn: () => T | undefined | false, timeout = 3000): Promise<T> {
  const start = Date.now();
  for (;;) {
    const v = fn();
    if (v) return v;
    if (Date.now() - start > timeout) throw new Error('waitFor timeout');
    await new Promise((r) => setTimeout(r, 25));
  }
}
