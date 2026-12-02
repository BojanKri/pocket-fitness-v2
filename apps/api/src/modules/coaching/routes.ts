import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import {
  ClientDetail,
  ClientList,
  CoachAttention,
  CoachNotesBody,
  ClientListQuery,
  CodeParams,
  CreateInviteBody,
  IdParams,
  Invite,
  InviteList,
  InvitePreview,
  Me,
  Ok,
} from '@pf/contracts';
import { authOf, requireApprovedCoach, requireClient } from '../../plugins/auth.js';
import { notFound } from '../../lib/errors.js';
import { iso } from '../../lib/time.js';
import { loadMe } from '../users/me.js';
import { acceptInvite, createInvite, inviteStatus, revokeInvite, toInviteDto } from './invites.service.js';
import { endCoaching, listClients } from './service.js';
import { clientDetail, coachAttention, saveCoachNotes } from './overview.js';
import { canCoachViewClient } from './policy.js';

/** /api/coach – trenerova strana (samo odobreni treneri). */
export const coachRoutes: FastifyPluginAsyncZod = async (app) => {
  const tags = ['coach'];
  app.addHook('onRequest', app.authenticate);
  app.addHook('onRequest', requireApprovedCoach);

  app.get(
    '/clients',
    { schema: { tags, querystring: ClientListQuery, response: { 200: ClientList } } },
    async (req) => ({
      items: await listClients(app.db, authOf(req).userId, req.query.status),
    }),
  );

  app.post(
    '/clients/:id/end',
    { schema: { tags, summary: 'Trener prekida saradnju (P13)', params: IdParams, response: { 200: Ok } } },
    async (req) => {
      const link = await app.db.coachClient.findFirst({
        where: { coachId: authOf(req).userId, clientId: req.params.id, status: 'ACTIVE' },
      });
      if (!link) throw notFound('Client not found');
      await endCoaching(app.db, link.id, authOf(req).userId);
      return { ok: true as const };
    },
  );

  app.get(
    '/attention',
    { schema: { tags, summary: 'Traži pažnju (Danas trenera)', response: { 200: CoachAttention } } },
    async (req) => ({ items: await coachAttention(app.db, authOf(req).userId) }),
  );

  app.get(
    '/clients/:id',
    {
      schema: {
        tags,
        summary: 'Profil klijenta kod trenera',
        params: IdParams,
        response: { 200: ClientDetail },
      },
    },
    async (req) => clientDetail(app.db, authOf(req).userId, req.params.id),
  );

  app.put(
    '/clients/:id/notes',
    {
      schema: {
        tags,
        summary: 'Privatne napomene trenera (P17)',
        params: IdParams,
        body: CoachNotesBody,
        response: { 200: Ok },
      },
    },
    async (req) => {
      const { userId } = authOf(req);
      if (!(await canCoachViewClient(app.db, userId, req.params.id))) throw notFound('Client not found');
      await saveCoachNotes(app.db, userId, req.params.id, req.body.notes);
      return { ok: true as const };
    },
  );

  app.get('/invites', { schema: { tags, response: { 200: InviteList } } }, async (req) => {
    const rows = await app.db.invite.findMany({
      where: { coachId: authOf(req).userId },
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: { acceptedBy: { select: { id: true, name: true } } },
    });
    return { items: rows.map(toInviteDto) };
  });

  app.post(
    '/invites',
    {
      schema: {
        tags,
        summary: 'Nova lična pozivnica (jednokratna, 7 dana)',
        body: CreateInviteBody,
        response: { 201: Invite },
      },
    },
    async (req, reply) => {
      const invite = await createInvite(app.db, authOf(req).userId, req.body.forName);
      reply.status(201);
      return toInviteDto(invite);
    },
  );

  app.delete('/invites/:id', { schema: { tags, params: IdParams, response: { 200: Invite } } }, async (req) =>
    toInviteDto(await revokeInvite(app.db, authOf(req).userId, req.params.id)),
  );
};

/** /api/invites/:code – javni pregled i prihvatanje pozivnice. */
export const inviteRoutes: FastifyPluginAsyncZod = async (app) => {
  const tags = ['invites'];

  app.get(
    '/:code',
    {
      config: { rateLimit: { max: 30, timeWindow: '1 minute' } },
      schema: {
        tags,
        summary: 'Javno: ko poziva i da li pozivnica važi',
        params: CodeParams,
        response: { 200: InvitePreview },
      },
    },
    async (req) => {
      const invite = await app.db.invite.findUnique({
        where: { code: req.params.code },
        include: {
          coach: { select: { name: true, coachProfile: { select: { headline: true, status: true } } } },
        },
      });
      if (!invite || invite.coach.coachProfile?.status !== 'APPROVED') throw notFound('Invite not found');
      return {
        code: invite.code,
        status: inviteStatus(invite),
        expiresAt: iso(invite.expiresAt),
        coach: { name: invite.coach.name, headline: invite.coach.coachProfile.headline },
      };
    },
  );

  app.post(
    '/:code/accept',
    {
      onRequest: [app.authenticate, requireClient],
      config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
      schema: {
        tags,
        summary: 'Prijavljeni klijent prihvata pozivnicu',
        params: CodeParams,
        response: { 200: Me },
      },
    },
    async (req) => {
      const { userId } = authOf(req);
      const me = await app.db.user.findUniqueOrThrow({ where: { id: userId }, select: { name: true } });
      await app.db.$transaction((tx) => acceptInvite(tx, req.params.code, userId, me.name));
      return loadMe(app.db, userId);
    },
  );
};
