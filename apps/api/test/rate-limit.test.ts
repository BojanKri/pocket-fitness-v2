import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeTestApp, createTestApp, resetDb, type TestCtx } from './helpers.js';

let ctx: TestCtx;
beforeAll(async () => {
  ctx = await createTestApp({ rateLimit: true });
  await resetDb(ctx.db);
});
afterAll(() => closeTestApp(ctx));

const login = (email: string) =>
  ctx.app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { email, password: 'pogresna-lozinka' },
  });

describe('ograničenje pokušaja prijave', () => {
  it('po nalogu sa iste IP: 11. pokušaj → 429; drugi nalog sa iste IP nije blokiran', async () => {
    for (let i = 0; i < 10; i++) expect((await login('meta@test.local')).statusCode).toBe(401);
    const blocked = await login('META@test.local');
    expect(blocked.statusCode).toBe(429);
    expect(blocked.json().error.code).toBe('RATE_LIMITED');
    expect((await login('drugi@test.local')).statusCode).toBe(401);
  });
});
