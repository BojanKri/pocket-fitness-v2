import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { IdParams, NotificationList, NotificationListQuery, Ok } from '@pf/contracts';
import { authOf } from '../../plugins/auth.js';
import { notFound } from '../../lib/errors.js';
import { iso, isoOrNull } from '../../lib/time.js';

export const notificationRoutes: FastifyPluginAsyncZod = async (app) => {
  const tags = ['notifications'];
  app.addHook('onRequest', app.authenticate);

  app.get(
    '/',
    { schema: { tags, querystring: NotificationListQuery, response: { 200: NotificationList } } },
    async (req) => {
      const { userId } = authOf(req);
      const [rows, unread] = await Promise.all([
        app.db.notification.findMany({
          where: { userId, ...(req.query.before ? { createdAt: { lt: new Date(req.query.before) } } : {}) },
          orderBy: { createdAt: 'desc' },
          take: req.query.limit,
        }),
        app.db.notification.count({ where: { userId, readAt: null } }),
      ]);
      return {
        unread,
        items: rows.map((n) => ({
          id: n.id,
          type: n.type,
          data: (n.data ?? {}) as Record<string, unknown>,
          readAt: isoOrNull(n.readAt),
          createdAt: iso(n.createdAt),
        })),
      };
    },
  );

  app.post('/:id/read', { schema: { tags, params: IdParams, response: { 200: Ok } } }, async (req) => {
    const r = await app.db.notification.updateMany({
      where: { id: req.params.id, userId: authOf(req).userId },
      data: { readAt: new Date() },
    });
    if (r.count === 0) throw notFound('Notification not found');
    return { ok: true as const };
  });

  app.post('/read-all', { schema: { tags, response: { 200: Ok } } }, async (req) => {
    await app.db.notification.updateMany({
      where: { userId: authOf(req).userId, readAt: null },
      data: { readAt: new Date() },
    });
    return { ok: true as const };
  });
};
