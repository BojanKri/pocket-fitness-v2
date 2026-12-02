import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { Ok, PushPublicKey, PushSubscribeBody, PushUnsubscribeBody, type RealtimeEvent } from '@pf/contracts';
import { authOf } from '../../plugins/auth.js';

/** /api/push – Web Push pretplate uređaja. */
export const pushRoutes: FastifyPluginAsyncZod = async (app) => {
  const tags = ['push'];

  app.get('/public-key', { schema: { tags, response: { 200: PushPublicKey } } }, async () => ({
    publicKey: app.push?.publicKey ?? null,
  }));

  app.post(
    '/subscriptions',
    {
      onRequest: [app.authenticate],
      schema: {
        tags,
        summary: 'Pretplata ovog uređaja; isti endpoint prelazi na trenutno prijavljenog korisnika',
        body: PushSubscribeBody,
        response: { 200: Ok },
      },
    },
    async (req) => {
      const { userId } = authOf(req);
      const { endpoint, keys } = req.body;
      const userAgent = req.headers['user-agent']?.slice(0, 300) ?? null;
      await app.db.pushSubscription.upsert({
        where: { endpoint },
        create: { userId, endpoint, p256dh: keys.p256dh, auth: keys.auth, userAgent },
        update: { userId, p256dh: keys.p256dh, auth: keys.auth, userAgent },
      });
      return { ok: true as const };
    },
  );

  app.post(
    '/subscriptions/remove',
    { onRequest: [app.authenticate], schema: { tags, body: PushUnsubscribeBody, response: { 200: Ok } } },
    async (req) => {
      await app.db.pushSubscription.deleteMany({
        where: { endpoint: req.body.endpoint, userId: authOf(req).userId },
      });
      return { ok: true as const };
    },
  );
};

/**
 * /api/events – Server-Sent Events za prijavljenog korisnika (nove notifikacije uživo, bez polling-a).
 * Veza se sama zatvara posle 15 min; klijent se ponovo povezuje sa svežim access tokenom.
 */
export const eventRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    '/',
    { onRequest: [app.authenticate], config: { rateLimit: false }, schema: { hide: true } },
    async (req, reply) => {
      const { userId } = authOf(req);
      reply.hijack();
      const res = reply.raw;
      res.writeHead(200, {
        'content-type': 'text/event-stream; charset=utf-8',
        'cache-control': 'no-cache, no-transform',
        connection: 'keep-alive',
        'x-accel-buffering': 'no',
      });
      res.write('retry: 5000\n\nevent: ready\ndata: {}\n\n');

      const write = (chunk: string) => {
        if (!res.writableEnded) res.write(chunk);
      };
      const unsubscribe = app.realtime.subscribe(userId, {
        send: (event: RealtimeEvent) => write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`),
        close: () => res.end(),
      });
      const ping = setInterval(() => write(': ping\n\n'), 25_000);
      const maxAge = setTimeout(() => res.end(), 15 * 60_000);
      req.raw.on('close', () => {
        clearInterval(ping);
        clearTimeout(maxAge);
        unsubscribe();
      });
    },
  );
};
