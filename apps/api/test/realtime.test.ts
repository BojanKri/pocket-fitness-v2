import { createECDH, randomBytes } from 'node:crypto';
import * as webpush from 'web-push';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { RealtimeEvent } from '@pf/contracts';
import { loadEnv } from '../src/env.js';
import { createWebPushSender, pushOptions } from '../src/lib/push.js';
import { notify } from '../src/modules/notifications/service.js';
import {
  closeTestApp,
  createTestApp,
  fakePush,
  makeAdmin,
  register,
  resetDb,
  waitFor,
  type TestCtx,
} from './helpers.js';

const push = fakePush();
let ctx: TestCtx;
beforeAll(async () => {
  ctx = await createTestApp({ push });
});
afterAll(() => closeTestApp(ctx));
beforeEach(async () => {
  await resetDb(ctx.db);
  push.sent.length = 0;
  push.respond('ok');
});

const subscribeBody = (endpoint = `https://push.example/${randomBytes(6).toString('hex')}`) => ({
  endpoint,
  keys: { p256dh: 'BPublicKey', auth: 'authSecret' },
});

describe('isporuka uživo (LISTEN/NOTIFY → SSE hub)', () => {
  it('admin dobija događaj čim se trener registruje', async () => {
    const admin = await makeAdmin(ctx);
    const events: RealtimeEvent[] = [];
    const off = ctx.app.realtime.subscribe(admin.user.id, { send: (e) => events.push(e), close: () => {} });
    await register(ctx.app, { role: 'COACH', name: 'Novi Trener' });
    const e = await waitFor(() => events[0]);
    off();
    expect(e.type).toBe('notification');
    expect(e.notification).toMatchObject({
      type: 'COACH_REQUEST',
      data: { coachName: 'Novi Trener' },
      readAt: null,
    });
    expect(e.unread).toBe(1);
  });

  it('poništena transakcija ne šalje ništa', async () => {
    const admin = await makeAdmin(ctx);
    const events: RealtimeEvent[] = [];
    const off = ctx.app.realtime.subscribe(admin.user.id, { send: (e) => events.push(e), close: () => {} });
    await expect(
      ctx.db.$transaction(async (tx) => {
        await notify(tx, [admin.user.id], 'COACH_REQUEST', { coachName: 'X' });
        throw new Error('rollback');
      }),
    ).rejects.toThrow('rollback');
    await new Promise((r) => setTimeout(r, 400));
    off();
    expect(events).toHaveLength(0);
    expect(await ctx.db.notification.count()).toBe(0);
  });

  it('SSE: /api/events šalje ready pa notifikaciju', async () => {
    const admin = await makeAdmin(ctx);
    const url = await ctx.app.listen({ port: 0, host: '127.0.0.1' });
    const ac = new AbortController();
    const res = await fetch(`${url}/api/events`, { headers: admin.auth, signal: ac.signal });
    expect(res.headers.get('content-type')).toContain('text/event-stream');
    const reader = res.body!.getReader();
    const decoder = new TextDecoder();
    let text = '';
    const readUntil = async (needle: string) => {
      while (!text.includes(needle)) {
        const { value, done } = await reader.read();
        if (done) break;
        text += decoder.decode(value, { stream: true });
      }
    };
    await readUntil('event: ready');
    await register(ctx.app, { role: 'COACH', name: 'Uživo' });
    await readUntil('event: notification');
    ac.abort();
    const data = text.split('event: notification\ndata: ')[1]!.split('\n')[0]!;
    expect(JSON.parse(data)).toMatchObject({ type: 'notification', notification: { type: 'COACH_REQUEST' } });
  });

  it('SSE bez tokena → 401', async () => {
    const res = await ctx.app.inject({ method: 'GET', url: '/api/events' });
    expect(res.statusCode).toBe(401);
  });
});

describe('Web Push', () => {
  it('javni ključ', async () => {
    const res = await ctx.app.inject({ method: 'GET', url: '/api/push/public-key' });
    expect(res.json()).toEqual({ publicKey: 'test-public-key' });
  });

  it('push na sve uređaje primaoca, na njegovom jeziku, sa linkom na ekran', async () => {
    const admin = await makeAdmin(ctx);
    await ctx.db.user.update({ where: { id: admin.user.id }, data: { locale: 'sr' } });
    for (const body of [subscribeBody(), subscribeBody()]) {
      const r = await ctx.app.inject({
        method: 'POST',
        url: '/api/push/subscriptions',
        headers: admin.auth,
        payload: body,
      });
      expect(r.statusCode).toBe(200);
    }
    await register(ctx.app, { role: 'COACH', name: 'Petar Jović' });
    await waitFor(() => push.sent.length === 2);
    const payload = JSON.parse(push.sent[0]!.payload);
    expect(payload.notification.body).toBe('Petar Jović traži nalog trenera');
    expect(payload.notification.data.onActionClick.default).toEqual({
      operation: 'navigateLastFocusedOrOpen',
      url: '/admin/coaches',
    });
    // Uspešno slanje beleži lastUsedAt na obe pretplate.
    const deadline = Date.now() + 3000;
    let used = 0;
    while (used < 2 && Date.now() < deadline) {
      used = await ctx.db.pushSubscription.count({
        where: { userId: admin.user.id, lastUsedAt: { not: null } },
      });
      if (used < 2) await new Promise((r) => setTimeout(r, 50));
    }
    expect(used).toBe(2);
  });

  it('istekla pretplata (410) se briše', async () => {
    const admin = await makeAdmin(ctx);
    await ctx.app.inject({
      method: 'POST',
      url: '/api/push/subscriptions',
      headers: admin.auth,
      payload: subscribeBody(),
    });
    push.respond('gone');
    await register(ctx.app, { role: 'COACH' });
    await waitFor(() => push.sent.length === 1);
    const deadline = Date.now() + 3000;
    while ((await ctx.db.pushSubscription.count()) > 0 && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 50));
    }
    expect(await ctx.db.pushSubscription.count()).toBe(0);
  });

  it('isti uređaj prelazi na novog korisnika; odjava uređaja', async () => {
    const a = await register(ctx.app, { role: 'CLIENT' });
    const b = await register(ctx.app, { role: 'CLIENT' });
    const body = subscribeBody('https://push.example/shared-device');
    await ctx.app.inject({ method: 'POST', url: '/api/push/subscriptions', headers: a.auth, payload: body });
    await ctx.app.inject({ method: 'POST', url: '/api/push/subscriptions', headers: b.auth, payload: body });
    const sub = await ctx.db.pushSubscription.findUniqueOrThrow({ where: { endpoint: body.endpoint } });
    expect(sub.userId).toBe(b.user.id);
    // Tuđa pretplata se ne može obrisati.
    await ctx.app.inject({
      method: 'POST',
      url: '/api/push/subscriptions/remove',
      headers: a.auth,
      payload: { endpoint: body.endpoint },
    });
    expect(await ctx.db.pushSubscription.count()).toBe(1);
    await ctx.app.inject({
      method: 'POST',
      url: '/api/push/subscriptions/remove',
      headers: b.auth,
      payload: { endpoint: body.endpoint },
    });
    expect(await ctx.db.pushSubscription.count()).toBe(0);
  });

  it('neispravna pretplata → 400', async () => {
    const a = await register(ctx.app, { role: 'CLIENT' });
    const r = await ctx.app.inject({
      method: 'POST',
      url: '/api/push/subscriptions',
      headers: a.auth,
      payload: { endpoint: 'nije-url', keys: {} },
    });
    expect(r.statusCode).toBe(400);
  });
});

describe('pravi Web Push pošiljalac (VAPID + enkripcija)', () => {
  const vapid = webpush.generateVAPIDKeys();
  const env = loadEnv({
    NODE_ENV: 'test',
    DATABASE_URL: 'postgresql://x:y@localhost:1/z',
    JWT_SECRET: 'x'.repeat(32),
    APP_URL: 'http://localhost:4200',
    VAPID_PUBLIC_KEY: vapid.publicKey,
    VAPID_PRIVATE_KEY: vapid.privateKey,
  });
  const ecdh = createECDH('prime256v1');
  ecdh.generateKeys();
  const target = {
    endpoint: 'https://fcm.googleapis.com/fcm/send/abc',
    p256dh: ecdh.getPublicKey().toString('base64url'),
    auth: randomBytes(16).toString('base64url'),
  };

  it('zahtev je šifrovan (aes128gcm) i potpisan VAPID-om', () => {
    const req = webpush.generateRequestDetails(
      { endpoint: target.endpoint, keys: { p256dh: target.p256dh, auth: target.auth } },
      JSON.stringify({ notification: { title: 'Hi' } }),
      pushOptions(env),
    );
    expect(req.method).toBe('POST');
    expect(req.headers['Content-Encoding']).toBe('aes128gcm');
    expect(String(req.headers['Authorization'])).toMatch(/^vapid t=.+, k=/);
    expect(req.headers['TTL']).toBe(86400);
    expect(Buffer.from(req.body as Buffer).toString()).not.toContain('Hi');
  });

  it('ishod slanja: 201 → ok, 410/404 → gone, ostalo → error', async () => {
    const fail = (statusCode: number) => async () => {
      throw new webpush.WebPushError('x', statusCode, {}, '', target.endpoint);
    };
    const ok = createWebPushSender(env, async () => ({ statusCode: 201, body: '', headers: {} }))!;
    expect(await ok.send(target, '{}')).toBe('ok');
    expect(await createWebPushSender(env, fail(410))!.send(target, '{}')).toBe('gone');
    expect(await createWebPushSender(env, fail(404))!.send(target, '{}')).toBe('gone');
    expect(await createWebPushSender(env, fail(500))!.send(target, '{}')).toBe('error');
  });

  it('bez VAPID ključeva push je isključen', () => {
    expect(createWebPushSender({ ...env, VAPID_PUBLIC_KEY: undefined })).toBeNull();
  });
});
