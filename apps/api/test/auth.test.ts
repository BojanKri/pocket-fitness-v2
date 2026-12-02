import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  closeTestApp,
  createTestApp,
  login,
  refreshCookieOf,
  register,
  resetDb,
  type TestCtx,
} from './helpers.js';

let ctx: TestCtx;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(() => closeTestApp(ctx));
beforeEach(() => resetDb(ctx.db));

describe('registracija i prijava', () => {
  it('klijent se registruje, dobija access token i httpOnly refresh kolačić', async () => {
    const res = await ctx.app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: {
        email: '  Mina@Test.Local ',
        password: 'password123',
        name: 'Mina',
        role: 'CLIENT',
        locale: 'sr',
      },
    });
    expect(res.statusCode).toBe(201);
    const body = res.json();
    expect(body.user).toMatchObject({
      email: 'mina@test.local',
      role: 'CLIENT',
      locale: 'sr',
      isAdmin: false,
      coach: null,
      coachStatus: null,
      onboardingDone: false,
    });
    const cookie = String(res.headers['set-cookie']);
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Strict');
    expect(cookie).toContain('Path=/api/auth');
  });

  it('isti email (bez obzira na velika slova) → 409 EMAIL_TAKEN', async () => {
    await register(ctx.app, { role: 'CLIENT', email: 'a@test.local' });
    const res = await ctx.app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: { email: 'A@TEST.local', password: 'password123', name: 'X', role: 'CLIENT' },
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe('EMAIL_TAKEN');
  });

  it('neispravan unos → 400 VALIDATION sa detaljima', async () => {
    const res = await ctx.app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: { email: 'nije-email', password: 'kratka', name: '', role: 'ADMIN' },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe('VALIDATION');
    expect(res.json().error.details.length).toBeGreaterThanOrEqual(3);
  });

  it('pogrešna lozinka i nepostojeći nalog daju istu grešku', async () => {
    await register(ctx.app, { role: 'CLIENT', email: 'b@test.local' });
    for (const email of ['b@test.local', 'nema@test.local']) {
      const res = await ctx.app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { email, password: 'pogresna-lozinka' },
      });
      expect(res.statusCode).toBe(401);
      expect(res.json().error.code).toBe('INVALID_CREDENTIALS');
    }
  });

  it('zaštićena ruta bez tokena ili sa lošim tokenom → 401', async () => {
    expect((await ctx.app.inject({ method: 'GET', url: '/api/me' })).statusCode).toBe(401);
    const bad = await ctx.app.inject({
      method: 'GET',
      url: '/api/me',
      headers: { authorization: 'Bearer xyz' },
    });
    expect(bad.statusCode).toBe(401);
    expect(bad.json().error.code).toBe('UNAUTHORIZED');
  });
});

describe('refresh tokeni', () => {
  it('refresh rotira token; stari token posle isteka grace perioda gasi celu sesiju', async () => {
    const s = await register(ctx.app, { role: 'CLIENT' });
    const r1 = await ctx.app.inject({
      method: 'POST',
      url: '/api/auth/refresh',
      headers: { cookie: s.cookie },
    });
    expect(r1.statusCode).toBe(200);
    const newCookie = refreshCookieOf(r1);
    expect(newCookie).not.toBe(s.cookie);

    // Napadač koristi stari (već potrošeni) token posle 30 s.
    await ctx.db.refreshToken.updateMany({
      where: { usedAt: { not: null } },
      data: { usedAt: new Date(Date.now() - 60_000) },
    });
    const reuse = await ctx.app.inject({
      method: 'POST',
      url: '/api/auth/refresh',
      headers: { cookie: s.cookie },
    });
    expect(reuse.statusCode).toBe(401);
    // ...i zato više ne važi ni novi token iz iste porodice.
    const r2 = await ctx.app.inject({
      method: 'POST',
      url: '/api/auth/refresh',
      headers: { cookie: newCookie },
    });
    expect(r2.statusCode).toBe(401);
  });

  it('istovremeni refresh iz dva taba ne gasi sesiju', async () => {
    const s = await register(ctx.app, { role: 'CLIENT' });
    const r1 = await ctx.app.inject({
      method: 'POST',
      url: '/api/auth/refresh',
      headers: { cookie: s.cookie },
    });
    const r2 = await ctx.app.inject({
      method: 'POST',
      url: '/api/auth/refresh',
      headers: { cookie: s.cookie },
    });
    expect(r1.statusCode).toBe(200);
    expect(r2.statusCode).toBe(401);
    const r3 = await ctx.app.inject({
      method: 'POST',
      url: '/api/auth/refresh',
      headers: { cookie: refreshCookieOf(r1) },
    });
    expect(r3.statusCode).toBe(200);
  });

  it('logout gasi refresh token', async () => {
    const s = await register(ctx.app, { role: 'CLIENT' });
    const out = await ctx.app.inject({
      method: 'POST',
      url: '/api/auth/logout',
      headers: { cookie: s.cookie },
    });
    expect(out.statusCode).toBe(200);
    const r = await ctx.app.inject({
      method: 'POST',
      url: '/api/auth/refresh',
      headers: { cookie: s.cookie },
    });
    expect(r.statusCode).toBe(401);
  });
});

describe('lozinka', () => {
  it('zaboravljena lozinka: mejl sa linkom, nova lozinka radi, link je jednokratan', async () => {
    await register(ctx.app, { role: 'CLIENT', email: 'c@test.local', locale: 'sr', name: 'Ceca' });
    const res = await ctx.app.inject({
      method: 'POST',
      url: '/api/auth/forgot-password',
      payload: { email: 'C@test.local' },
    });
    expect(res.statusCode).toBe(200);
    const mail = ctx.mailer.recent()[0]!;
    expect(mail.to).toBe('c@test.local');
    expect(mail.subject).toContain('nova lozinka');
    const token = new URL(mail.text.match(/https?:\/\/\S+/)![0]).searchParams.get('token')!;

    const reset = await ctx.app.inject({
      method: 'POST',
      url: '/api/auth/reset-password',
      payload: { token, password: 'nova-lozinka-1' },
    });
    expect(reset.statusCode).toBe(200);
    await login(ctx.app, 'c@test.local', 'nova-lozinka-1');

    const again = await ctx.app.inject({
      method: 'POST',
      url: '/api/auth/reset-password',
      payload: { token, password: 'jos-jedna-123' },
    });
    expect(again.statusCode).toBe(400);
    expect(again.json().error.code).toBe('TOKEN_INVALID');
  });

  it('zaboravljena lozinka za nepostojeći nalog: 200 i bez mejla', async () => {
    const before = ctx.mailer.recent().length;
    const res = await ctx.app.inject({
      method: 'POST',
      url: '/api/auth/forgot-password',
      payload: { email: 'nema@test.local' },
    });
    expect(res.statusCode).toBe(200);
    expect(ctx.mailer.recent().length).toBe(before);
  });

  it('promena lozinke: traži staru, gasi ostale sesije, vraća novu', async () => {
    const s = await register(ctx.app, { role: 'CLIENT', email: 'd@test.local' });
    const other = await login(ctx.app, 'd@test.local', 'password123');

    const wrong = await ctx.app.inject({
      method: 'POST',
      url: '/api/auth/change-password',
      headers: s.auth,
      payload: { currentPassword: 'pogresna', newPassword: 'nova-lozinka-2' },
    });
    expect(wrong.statusCode).toBe(400);

    await new Promise((r) => setTimeout(r, 1100)); // JWT iat ima sekundnu preciznost
    const ok = await ctx.app.inject({
      method: 'POST',
      url: '/api/auth/change-password',
      headers: s.auth,
      payload: { currentPassword: 'password123', newPassword: 'nova-lozinka-2' },
    });
    expect(ok.statusCode).toBe(200);
    const fresh = ok.json().accessToken as string;
    expect((await ctx.app.inject({ method: 'GET', url: '/api/me', headers: s.auth })).statusCode).toBe(401);
    expect(
      (await ctx.app.inject({ method: 'GET', url: '/api/me', headers: { authorization: `Bearer ${fresh}` } }))
        .statusCode,
    ).toBe(200);
    const r = await ctx.app.inject({
      method: 'POST',
      url: '/api/auth/refresh',
      headers: { cookie: other.cookie },
    });
    expect(r.statusCode).toBe(401);
  });
});

describe('nalog', () => {
  it('izmena jezika, zone i teme', async () => {
    const s = await register(ctx.app, { role: 'CLIENT' });
    const res = await ctx.app.inject({
      method: 'PATCH',
      url: '/api/me',
      headers: s.auth,
      payload: { locale: 'sr', timezone: 'Europe/Vienna', theme: 'DARK' },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ locale: 'sr', timezone: 'Europe/Vienna', theme: 'DARK' });
    const bad = await ctx.app.inject({
      method: 'PATCH',
      url: '/api/me',
      headers: s.auth,
      payload: { timezone: 'Mars/Base' },
    });
    expect(bad.statusCode).toBe(400);
  });
});
