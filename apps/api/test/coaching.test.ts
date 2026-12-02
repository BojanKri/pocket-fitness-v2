import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  closeTestApp,
  createTestApp,
  makeAdmin,
  makeApprovedCoach,
  makeLinkedClient,
  register,
  resetDb,
  type Session,
  type TestCtx,
} from './helpers.js';

let ctx: TestCtx;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(() => closeTestApp(ctx));
beforeEach(() => resetDb(ctx.db));

const get = (url: string, s?: Session) => ctx.app.inject({ method: 'GET', url, headers: s?.auth });
const post = (url: string, s?: Session, payload: object = {}) =>
  ctx.app.inject({ method: 'POST', url, headers: s?.auth, payload });
const notifications = async (s: Session) => (await get('/api/notifications', s)).json();

describe('odobravanje trenera (P4)', () => {
  it('novi trener čeka odobrenje, admin dobija notifikaciju i odobrava ga', async () => {
    const admin = await makeAdmin(ctx);
    const coach = await register(ctx.app, { role: 'COACH', name: 'Marko', headline: 'Trener · Beograd' });
    expect(coach.user.coachStatus).toBe('PENDING');

    const blocked = await post('/api/coach/invites', coach);
    expect(blocked.statusCode).toBe(403);
    expect(blocked.json().error.code).toBe('COACH_NOT_APPROVED');

    const n = await notifications(admin);
    expect(n.unread).toBe(1);
    expect(n.items[0]).toMatchObject({
      type: 'COACH_REQUEST',
      data: { coachId: coach.user.id, coachName: 'Marko' },
    });

    const list = (await get('/api/admin/coach-requests', admin)).json();
    expect(list.items.map((i: { userId: string }) => i.userId)).toEqual([coach.user.id]);

    const ok = await post(`/api/admin/coach-requests/${coach.user.id}/approve`, admin);
    expect(ok.statusCode).toBe(200);
    expect(ok.json().status).toBe('APPROVED');
    expect((await post(`/api/admin/coach-requests/${coach.user.id}/approve`, admin)).statusCode).toBe(409);

    expect((await get('/api/me', coach)).json().coachStatus).toBe('APPROVED');
    expect((await post('/api/coach/invites', coach)).statusCode).toBe(201);
    expect((await notifications(coach)).items[0].type).toBe('COACH_APPROVED');
  });

  it('odbijanje sa razlogom', async () => {
    const admin = await makeAdmin(ctx);
    const coach = await register(ctx.app, { role: 'COACH' });
    const res = await post(`/api/admin/coach-requests/${coach.user.id}/reject`, admin, {
      reason: 'Nepoznat',
    });
    expect(res.json().status).toBe('REJECTED');
    expect((await notifications(coach)).items[0]).toMatchObject({
      type: 'COACH_REJECTED',
      data: { reason: 'Nepoznat' },
    });
  });
});

describe('pozivnice (P3)', () => {
  it('javni pregled, registracija sa kodom povezuje klijenta, kod je jednokratan', async () => {
    const coach = await makeApprovedCoach(ctx, 'Marko Ilić');
    const inv = (await post('/api/coach/invites', coach, { forName: 'Mina' })).json();
    expect(inv).toMatchObject({ status: 'PENDING', forName: 'Mina' });
    expect(inv.code).toMatch(/^[A-HJKMNP-Z2-9]{8}$/);
    const days = (Date.parse(inv.expiresAt) - Date.parse(inv.createdAt)) / 86_400_000;
    expect(days).toBeCloseTo(7, 3);

    // Kod se prihvata i sa crticom/malim slovima, kako ga korisnik prepiše.
    const pretty = `${inv.code.slice(0, 4)}-${inv.code.slice(4)}`.toLowerCase();
    const preview = await get(`/api/invites/${pretty}`);
    expect(preview.statusCode).toBe(200);
    expect(preview.json()).toMatchObject({ status: 'PENDING', coach: { name: 'Marko Ilić' } });

    const client = await register(ctx.app, { role: 'CLIENT', name: 'Mina', inviteCode: pretty });
    expect(client.user.coach).toEqual({ id: coach.user.id, name: 'Marko Ilić' });

    const invites = (await get('/api/coach/invites', coach)).json().items;
    expect(invites[0]).toMatchObject({
      status: 'ACCEPTED',
      acceptedBy: { id: client.user.id, name: 'Mina' },
    });
    expect((await notifications(coach)).items[0]).toMatchObject({
      type: 'INVITE_ACCEPTED',
      data: { clientName: 'Mina' },
    });

    const second = await ctx.app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: {
        email: 'x@test.local',
        password: 'password123',
        name: 'X',
        role: 'CLIENT',
        inviteCode: inv.code,
      },
    });
    expect(second.statusCode).toBe(400);
    expect(second.json().error.code).toBe('INVITE_INVALID');
    // Neuspela registracija ne ostavlja nalog.
    expect(await ctx.db.user.count({ where: { email: 'x@test.local' } })).toBe(0);
  });

  it('postojeći klijent bez trenera prihvata pozivnicu posle prijave', async () => {
    const coach = await makeApprovedCoach(ctx);
    const client = await register(ctx.app, { role: 'CLIENT' });
    const inv = (await post('/api/coach/invites', coach)).json();
    const res = await post(`/api/invites/${inv.code}/accept`, client);
    expect(res.statusCode).toBe(200);
    expect(res.json().coach.id).toBe(coach.user.id);
  });

  it('istekla, poništena i tuđa pozivnica', async () => {
    const coach = await makeApprovedCoach(ctx);
    const other = await makeApprovedCoach(ctx, 'Drugi');
    const client = await register(ctx.app, { role: 'CLIENT' });

    const expired = (await post('/api/coach/invites', coach)).json();
    await ctx.db.invite.update({
      where: { id: expired.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    expect((await get(`/api/invites/${expired.code}`)).json().status).toBe('EXPIRED');
    const r1 = await post(`/api/invites/${expired.code}/accept`, client);
    expect(r1.json().error.code).toBe('INVITE_EXPIRED');

    const revoked = (await post('/api/coach/invites', coach)).json();
    expect(
      (
        await ctx.app.inject({
          method: 'DELETE',
          url: `/api/coach/invites/${revoked.id}`,
          headers: other.auth,
        })
      ).statusCode,
    ).toBe(404);
    const del = await ctx.app.inject({
      method: 'DELETE',
      url: `/api/coach/invites/${revoked.id}`,
      headers: coach.auth,
    });
    expect(del.json().status).toBe('REVOKED');
    expect((await post(`/api/invites/${revoked.code}/accept`, client)).json().error.code).toBe(
      'INVITE_INVALID',
    );

    expect((await get('/api/invites/ZZZZZZZZ')).statusCode).toBe(404);
    expect((await get('/api/invites/nije-kod')).statusCode).toBe(400);
  });

  it('klijent može imati samo jednog aktivnog trenera (P5)', async () => {
    const a = await makeApprovedCoach(ctx, 'A');
    const b = await makeApprovedCoach(ctx, 'B');
    const client = await makeLinkedClient(ctx, a);
    const inv = (await post('/api/coach/invites', b)).json();
    const res = await post(`/api/invites/${inv.code}/accept`, client);
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe('ALREADY_HAS_COACH');
    // Pozivnica nije potrošena neuspelim pokušajem.
    expect((await get(`/api/invites/${inv.code}`)).json().status).toBe('PENDING');
  });
});

describe('prekid saradnje (P13)', () => {
  it('trener prekida: klijent ostaje bez trenera, trener ga vidi u arhivi; ponovno povezivanje ga vraća', async () => {
    const coach = await makeApprovedCoach(ctx);
    const client = await makeLinkedClient(ctx, coach, 'Luka');
    expect(
      (await get('/api/coach/clients', coach)).json().items.map((c: { name: string }) => c.name),
    ).toEqual(['Luka']);

    expect((await post(`/api/coach/clients/${client.user.id}/end`, coach)).statusCode).toBe(200);
    expect((await get('/api/me', client)).json().coach).toBeNull();
    expect((await get('/api/coach/clients', coach)).json().items).toEqual([]);
    const ended = (await get('/api/coach/clients?status=ENDED', coach)).json().items;
    expect(ended).toHaveLength(1);
    expect(ended[0]).toMatchObject({ id: client.user.id, status: 'ENDED' });
    expect((await notifications(client)).items[0]).toMatchObject({
      type: 'COACHING_ENDED',
      data: { byCoach: true },
    });
    expect((await post(`/api/coach/clients/${client.user.id}/end`, coach)).statusCode).toBe(404);

    const inv = (await post('/api/coach/invites', coach)).json();
    expect((await post(`/api/invites/${inv.code}/accept`, client)).statusCode).toBe(200);
    expect((await get('/api/coach/clients', coach)).json().items).toHaveLength(1);
    expect((await get('/api/coach/clients?status=ENDED', coach)).json().items).toEqual([]);
  });

  it('klijent prekida saradnju; trener dobija notifikaciju', async () => {
    const coach = await makeApprovedCoach(ctx);
    const client = await makeLinkedClient(ctx, coach);
    expect((await post('/api/me/coach/end', client)).statusCode).toBe(200);
    expect((await notifications(coach)).items[0]).toMatchObject({
      type: 'COACHING_ENDED',
      data: { byCoach: false },
    });
    expect((await post('/api/me/coach/end', client)).statusCode).toBe(404);
  });
});

describe('onboarding klijenta (P17)', () => {
  it('čuvanje profila i završetak onboarding-a', async () => {
    const client = await register(ctx.app, { role: 'CLIENT' });
    const res = await ctx.app.inject({
      method: 'PATCH',
      url: '/api/me/client-profile',
      headers: client.auth,
      payload: {
        birthDate: '1995-03-20',
        sex: 'FEMALE',
        heightCm: 170,
        startWeightKg: 62.5,
        goal: 'BUILD_MUSCLE',
        allergies: 'Kikiriki',
      },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      birthDate: '1995-03-20',
      heightCm: 170,
      startWeightKg: 62.5,
      onboardingCompletedAt: null,
    });
    expect((await get('/api/me', client)).json().onboardingDone).toBe(false);

    const done = await ctx.app.inject({
      method: 'PATCH',
      url: '/api/me/client-profile',
      headers: client.auth,
      payload: { experience: 'BEGINNER', completeOnboarding: true },
    });
    expect(done.json().onboardingCompletedAt).not.toBeNull();
    expect(done.json().goal).toBe('BUILD_MUSCLE');
    expect((await get('/api/me', client)).json().onboardingDone).toBe(true);
  });

  it('preskakanje onboarding-a', async () => {
    const client = await register(ctx.app, { role: 'CLIENT' });
    const res = await post('/api/me/client-profile/skip-onboarding', client);
    expect(res.json().onboardingDone).toBe(true);
  });
});

describe('matrica pristupa', () => {
  it('svaka uloga dobija 403 na tuđim rutama', async () => {
    const admin = await makeAdmin(ctx);
    const coach = await makeApprovedCoach(ctx);
    const pending = await register(ctx.app, { role: 'COACH' });
    const client = await makeLinkedClient(ctx, coach);

    const cases: [string, 'GET' | 'POST', string, Session, number][] = [
      ['klijent → trenerove rute', 'GET', '/api/coach/clients', client, 403],
      ['klijent → pozivnice', 'POST', '/api/coach/invites', client, 403],
      ['klijent → admin', 'GET', '/api/admin/coach-requests', client, 403],
      ['trener → admin', 'GET', '/api/admin/coach-requests', coach, 403],
      ['trener → profil klijenta (sopstveni)', 'GET', '/api/me/client-profile', coach, 403],
      ['trener → prihvatanje pozivnice', 'POST', '/api/invites/SARA2345/accept', coach, 403],
      ['trener na čekanju → klijenti', 'GET', '/api/coach/clients', pending, 403],
      ['admin → admin', 'GET', '/api/admin/coach-requests', admin, 200],
      ['admin je i trener', 'GET', '/api/coach/clients', admin, 200],
      ['trener → klijenti', 'GET', '/api/coach/clients', coach, 200],
      ['klijent → profil', 'GET', '/api/me/client-profile', client, 200],
    ];
    for (const [name, method, url, s, status] of cases) {
      const res = await ctx.app.inject({
        method,
        url,
        headers: s.auth,
        payload: method === 'POST' ? {} : undefined,
      });
      expect(res.statusCode, name).toBe(status);
    }
  });

  it('trener ne može da prekine saradnju sa tuđim klijentom', async () => {
    const a = await makeApprovedCoach(ctx, 'A');
    const b = await makeApprovedCoach(ctx, 'B');
    const client = await makeLinkedClient(ctx, a);
    expect((await post(`/api/coach/clients/${client.user.id}/end`, b)).statusCode).toBe(404);
    expect((await get('/api/me', client)).json().coach.id).toBe(a.user.id);
  });

  it('notifikacije: čitanje svojih, tuđe → 404', async () => {
    const admin = await makeAdmin(ctx);
    const other = await makeAdmin(ctx);
    await register(ctx.app, { role: 'COACH' });
    // admin ima 2 nepročitane: registracija "other" i novog trenera.
    const before = await notifications(admin);
    expect(before.unread).toBe(2);
    const n = before.items[0];
    expect((await post(`/api/notifications/${n.id}/read`, other)).statusCode).toBe(404);
    expect((await post(`/api/notifications/${n.id}/read`, admin)).statusCode).toBe(200);
    expect((await notifications(admin)).unread).toBe(1);
    await post('/api/notifications/read-all', admin);
    expect((await notifications(admin)).unread).toBe(0);
  });
});
