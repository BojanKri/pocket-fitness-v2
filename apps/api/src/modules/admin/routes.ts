import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { CoachRequest, CoachRequestList, CoachRequestQuery, IdParams, RejectCoachBody } from '@pf/contracts';
import { authOf, requireAdmin } from '../../plugins/auth.js';
import { conflict, notFound } from '../../lib/errors.js';
import { iso, isoOrNull } from '../../lib/time.js';
import type { Db } from '../../db.js';
import { notify } from '../notifications/service.js';

async function loadRequest(db: Db, userId: string): Promise<CoachRequest> {
  const p = await db.coachProfile.findUnique({ where: { userId }, include: { user: true } });
  if (!p) throw notFound('Coach not found');
  return toDto(p);
}

function toDto(p: {
  userId: string;
  headline: string | null;
  status: CoachRequest['status'];
  createdAt: Date;
  reviewedAt: Date | null;
  user: { name: string; email: string };
}): CoachRequest {
  return {
    userId: p.userId,
    name: p.user.name,
    email: p.user.email,
    headline: p.headline,
    status: p.status,
    createdAt: iso(p.createdAt),
    reviewedAt: isoOrNull(p.reviewedAt),
  };
}

/** /api/admin – odobravanje trenera (P4). */
export const adminRoutes: FastifyPluginAsyncZod = async (app) => {
  const tags = ['admin'];
  app.addHook('onRequest', app.authenticate);
  app.addHook('onRequest', requireAdmin);

  app.get(
    '/coach-requests',
    { schema: { tags, querystring: CoachRequestQuery, response: { 200: CoachRequestList } } },
    async (req) => {
      const rows = await app.db.coachProfile.findMany({
        where: { status: req.query.status },
        orderBy: { createdAt: req.query.status === 'PENDING' ? 'asc' : 'desc' },
        include: { user: true },
        take: 200,
      });
      return { items: rows.map(toDto) };
    },
  );

  const review =
    (decision: 'APPROVED' | 'REJECTED') => async (userId: string, adminId: string, reason?: string) => {
      const updated = await app.db.coachProfile.updateMany({
        where: { userId, status: { not: decision } },
        data: {
          status: decision,
          reviewedAt: new Date(),
          reviewedById: adminId,
          rejectionReason: reason ?? null,
        },
      });
      if (updated.count === 0) {
        const exists = await app.db.coachProfile.findUnique({ where: { userId }, select: { userId: true } });
        if (!exists) throw notFound('Coach not found');
        throw conflict(`Coach is already ${decision.toLowerCase()}`);
      }
      await notify(app.db, [userId], decision === 'APPROVED' ? 'COACH_APPROVED' : 'COACH_REJECTED', {
        reason: reason ?? null,
      });
      return loadRequest(app.db, userId);
    };

  app.post(
    '/coach-requests/:id/approve',
    { schema: { tags, params: IdParams, response: { 200: CoachRequest } } },
    async (req) => review('APPROVED')(req.params.id, authOf(req).userId),
  );

  app.post(
    '/coach-requests/:id/reject',
    { schema: { tags, params: IdParams, body: RejectCoachBody, response: { 200: CoachRequest } } },
    async (req) => review('REJECTED')(req.params.id, authOf(req).userId, req.body.reason),
  );
};
