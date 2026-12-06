import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  CancelSessionBody,
  CheckBody,
  CommentBody,
  CreateSessionsBody,
  FeedbackBody,
  IdParams,
  LastSetsQuery,
  LastSetsResponse,
  LogSetBody,
  Ok,
  RescheduleBody,
  RescheduleRequestBody,
  SaveAsTemplateBody,
  SessionDetail,
  SessionList,
  SessionListQuery,
  UpdateSessionBody,
  WeightsQuery,
  WeightsResponse,
  Workout,
  type SessionPermissions,
} from '@pf/contracts';
import { Prisma } from '../../db.js';
import { badRequest, forbidden, notFound } from '../../lib/errors.js';
import { addDaysToDate, dateToDb, localDate } from '../../lib/tz.js';
import { authOf, requireApprovedCoach } from '../../plugins/auth.js';
import { notify } from '../notifications/service.js';
import { canCoachViewClient } from '../coaching/policy.js';
import { validReschedule } from './rules.js';
import { lastSets, weightsFor } from './weights.js';
import {
  detailFor,
  invalidTime,
  loadForUser,
  notAllowed,
  notifyOther,
  sessionData,
  sessionExercises,
  snapshotFromTemplate,
  summaryInclude,
  toDetail,
  toSummary,
  workoutOf,
} from './service.js';

type When = { date: string; startAt?: string | undefined; durationMin?: number | undefined };

/** Termin u zoni klijenta: sa vremenom (datum se računa iz početka) ili ceo dan. */
function resolveWhen(w: When, clientTz: string, fallbackMin = 60) {
  if (!w.startAt) return { date: w.date, startAt: null, endAt: null };
  const startAt = new Date(w.startAt);
  return {
    date: localDate(startAt, clientTz),
    startAt,
    endAt: new Date(startAt.getTime() + (w.durationMin ?? fallbackMin) * 60_000),
  };
}

const durationOf = (s: { startAt: Date | null; endAt: Date | null }) =>
  s.startAt && s.endAt ? Math.round((s.endAt.getTime() - s.startAt.getTime()) / 60_000) : 60;

const KeyParams = IdParams.extend({ key: z.string().min(1).max(40) });
const RequestParams = IdParams.extend({ requestId: z.uuid() });
const CommentParams = IdParams.extend({ commentId: z.uuid() });

/** /api/sessions – zakazani treninzi (Faza 3). Pravila u rules.ts; svaka akcija proverava `can`. */
export const sessionRoutes: FastifyPluginAsyncZod = async (app) => {
  const tags = ['sessions'];
  app.addHook('onRequest', app.authenticate);
  app.addHook('onRequest', async (req) => {
    const auth = authOf(req);
    if (auth.role === 'COACH' && auth.coachStatus !== 'APPROVED')
      throw forbidden('Coach account is not approved yet', 'COACH_NOT_APPROVED');
  });

  const detail = async (userId: string, id: string) =>
    detailFor(app.db, await loadForUser(app.db, userId, id), userId);
  const guard = async (userId: string, id: string, action: keyof SessionPermissions) => {
    const row = await loadForUser(app.db, userId, id);
    if (!toDetail(row, userId).can[action]) throw notAllowed();
    return row;
  };

  app.get(
    '/',
    { schema: { tags, querystring: SessionListQuery, response: { 200: SessionList } } },
    async (req) => {
      const { userId, role } = authOf(req);
      const { from, to, clientId } = req.query;
      if (to < from || addDaysToDate(from, 70) < to) throw badRequest('Range must be 0–70 days');
      const rows = await app.db.trainingSession.findMany({
        where: {
          ...(role === 'COACH'
            ? { coachId: userId, ...(clientId ? { clientId } : {}) }
            : { clientId: userId }),
          date: { gte: dateToDb(from), lte: dateToDb(to) },
        },
        orderBy: [{ date: 'asc' }, { startAt: { sort: 'asc', nulls: 'first' } }],
        include: summaryInclude,
        take: 1000,
      });
      return { items: rows.map(toSummary) };
    },
  );

  // ---------- Korišćene težine (dnevnik serija) ----------

  /** Čiji se podaci čitaju: klijent samo svoje; trener klijenta sa kojim ima (ili je imao) vezu. */
  const weightsClient = async (userId: string, role: string, clientId: string | undefined) => {
    if (role === 'CLIENT') {
      if (clientId && clientId !== userId) throw notFound('Client not found');
      return userId;
    }
    if (!clientId) throw badRequest('clientId is required');
    if (!(await canCoachViewClient(app.db, userId, clientId))) throw notFound('Client not found');
    return clientId;
  };

  app.get(
    '/weights',
    { schema: { tags, querystring: WeightsQuery, response: { 200: WeightsResponse } } },
    async (req) => {
      const { userId, role } = authOf(req);
      const clientId = await weightsClient(userId, role, req.query.clientId);
      const client = await app.db.user.findUniqueOrThrow({
        where: { id: clientId },
        select: { id: true, name: true },
      });
      return { client, items: await weightsFor(app.db, clientId, req.query.from) };
    },
  );

  app.get(
    '/last-sets',
    { schema: { tags, querystring: LastSetsQuery, response: { 200: LastSetsResponse } } },
    async (req) => {
      const { userId, role } = authOf(req);
      const clientId = await weightsClient(userId, role, req.query.clientId);
      return { items: Object.fromEntries(await lastSets(app.db, clientId, req.query.exerciseIds)) };
    },
  );

  app.get('/:id', { schema: { tags, params: IdParams, response: { 200: SessionDetail } } }, async (req) =>
    detail(authOf(req).userId, req.params.id),
  );

  app.post(
    '/',
    {
      onRequest: [requireApprovedCoach],
      schema: {
        tags,
        summary: 'Zakazivanje; više klijenata → po jedna sesija za svakog (P6)',
        body: CreateSessionsBody,
        response: { 201: SessionList },
      },
    },
    async (req, reply) => {
      const coachId = authOf(req).userId;
      const b = req.body;
      const links = await app.db.coachClient.findMany({
        where: { coachId, status: 'ACTIVE', clientId: { in: b.clientIds } },
        include: { client: { select: { id: true, timezone: true } } },
      });
      if (links.length !== new Set(b.clientIds).size) throw notFound('Client not found');
      const workout = b.workoutTemplateId
        ? await snapshotFromTemplate(app.db, coachId, b.workoutTemplateId)
        : null;
      const now = new Date();

      const ids = await app.db.$transaction(async (tx) => {
        const created: string[] = [];
        for (const { client } of links) {
          const when = resolveWhen(b, client.timezone);
          if (when.date < localDate(now, client.timezone) || (when.startAt && when.startAt <= now))
            throw invalidTime();
          const s = await tx.trainingSession.create({
            data: {
              coachId,
              clientId: client.id,
              type: b.type,
              date: dateToDb(when.date),
              startAt: when.startAt,
              endAt: when.endAt,
              title: b.title || null,
              notes: b.notes || null,
              meetingUrl: b.type === 'ONLINE_LIVE' ? (b.meetingUrl ?? null) : null,
              workout: workout ?? undefined,
              workoutTemplateId: b.workoutTemplateId ?? null,
            },
            include: summaryInclude,
          });
          await notify(tx, [client.id], 'SESSION_SCHEDULED', sessionData(s));
          created.push(s.id);
        }
        return created;
      });
      const rows = await app.db.trainingSession.findMany({
        where: { id: { in: ids } },
        include: summaryInclude,
      });
      reply.status(201);
      return { items: rows.map(toSummary) };
    },
  );

  app.patch(
    '/:id',
    { schema: { tags, params: IdParams, body: UpdateSessionBody, response: { 200: SessionDetail } } },
    async (req) => {
      const { userId } = authOf(req);
      const row = await guard(userId, req.params.id, 'edit');
      const b = req.body;
      const workout =
        b.workoutTemplateId === undefined
          ? undefined
          : b.workoutTemplateId === null
            ? null
            : await snapshotFromTemplate(app.db, userId, b.workoutTemplateId);
      await app.db.$transaction(async (tx) => {
        await tx.trainingSession.update({
          where: { id: row.id },
          data: {
            ...(b.title !== undefined ? { title: b.title || null } : {}),
            ...(b.notes !== undefined ? { notes: b.notes || null } : {}),
            ...(b.meetingUrl !== undefined && row.type === 'ONLINE_LIVE' ? { meetingUrl: b.meetingUrl } : {}),
            ...(workout !== undefined
              ? { workout: workout ?? Prisma.DbNull, workoutTemplateId: b.workoutTemplateId ?? null }
              : {}),
          },
        });
        // Novi trening = staro čekiranje više ne važi.
        if (workout !== undefined) {
          await tx.sessionCheck.deleteMany({ where: { sessionId: row.id } });
          await tx.sessionSetLog.deleteMany({ where: { sessionId: row.id } });
        }
      });
      return detail(userId, row.id);
    },
  );

  // ---------- Promena statusa ----------

  app.post(
    '/:id/complete',
    { schema: { tags, params: IdParams, response: { 200: SessionDetail } } },
    async (req) => {
      const { userId } = authOf(req);
      const row = await guard(userId, req.params.id, 'complete');
      await app.db.$transaction(async (tx) => {
        const r = await tx.trainingSession.updateMany({
          where: { id: row.id, status: 'SCHEDULED' },
          data: { status: 'COMPLETED', completedAt: new Date(), completedById: userId },
        });
        if (r.count === 0) throw notAllowed();
        // Trener završava kad je trening sa njim – klijenta ne obaveštavamo; klijent javlja treneru.
        if (userId === row.clientId)
          await notifyOther(tx, row, userId, 'SESSION_COMPLETED', sessionData(row));
      });
      return detail(userId, row.id);
    },
  );

  app.post(
    '/:id/cancel',
    { schema: { tags, params: IdParams, body: CancelSessionBody, response: { 200: SessionDetail } } },
    async (req) => {
      const { userId } = authOf(req);
      const row = await guard(userId, req.params.id, 'cancel');
      await app.db.$transaction(async (tx) => {
        const r = await tx.trainingSession.updateMany({
          where: { id: row.id, status: { in: ['SCHEDULED', 'MISSED'] } },
          data: {
            status: 'CANCELLED',
            cancelledAt: new Date(),
            cancelledById: userId,
            cancelReason: req.body.reason || null,
          },
        });
        if (r.count === 0) throw notAllowed();
        await tx.rescheduleRequest.updateMany({
          where: { sessionId: row.id, status: 'PENDING' },
          data: { status: 'CANCELLED' },
        });
        await notifyOther(
          tx,
          row,
          userId,
          'SESSION_CANCELLED',
          sessionData(row, { reason: req.body.reason || null }),
        );
      });
      return detail(userId, row.id);
    },
  );

  app.post(
    '/:id/missed',
    { schema: { tags, params: IdParams, response: { 200: SessionDetail } } },
    async (req) => {
      const { userId } = authOf(req);
      const row = await guard(userId, req.params.id, 'markMissed');
      await app.db.$transaction(async (tx) => {
        const r = await tx.trainingSession.updateMany({
          where: { id: row.id, status: 'SCHEDULED' },
          data: { status: 'MISSED', missedAt: new Date(), missedById: userId },
        });
        if (r.count === 0) throw notAllowed();
        await notify(tx, [row.clientId], 'SESSION_MISSED', sessionData(row, { variant: 'client' }));
      });
      return detail(userId, row.id);
    },
  );

  app.post(
    '/:id/reschedule',
    {
      schema: {
        tags,
        summary: 'Direktno pomeranje (P10)',
        params: IdParams,
        body: RescheduleBody,
        response: { 200: SessionDetail },
      },
    },
    async (req) => {
      const { userId } = authOf(req);
      const row = await guard(userId, req.params.id, 'reschedule');
      const when = resolveWhen(req.body, row.client.timezone, durationOf(row));
      if (!validReschedule(row.status, when, new Date(), row.client.timezone)) throw invalidTime();
      await app.db.$transaction(async (tx) => {
        const r = await tx.trainingSession.updateMany({
          where: { id: row.id, status: { in: ['SCHEDULED', 'MISSED'] } },
          data: {
            status: 'SCHEDULED',
            date: dateToDb(when.date),
            startAt: when.startAt,
            endAt: when.endAt,
            missedAt: null,
            missedById: null,
            clientReminderSentAt: null,
            coachReminderSentAt: null,
          },
        });
        if (r.count === 0) throw notAllowed();
        await tx.rescheduleRequest.updateMany({
          where: { sessionId: row.id, status: 'PENDING' },
          data: { status: 'CANCELLED' },
        });
        await notifyOther(
          tx,
          row,
          userId,
          'SESSION_RESCHEDULED',
          sessionData(row, { newDate: when.date, newStartAt: when.startAt?.toISOString() ?? null }),
        );
      });
      return detail(userId, row.id);
    },
  );

  // ---------- Zahtev za pomeranje (klijent → trener, uživo/online) ----------

  app.post(
    '/:id/reschedule-requests',
    { schema: { tags, params: IdParams, body: RescheduleRequestBody, response: { 200: SessionDetail } } },
    async (req) => {
      const { userId } = authOf(req);
      const row = await guard(userId, req.params.id, 'requestReschedule');
      const when = resolveWhen(req.body, row.client.timezone, durationOf(row));
      if (!validReschedule(row.status, when, new Date(), row.client.timezone)) throw invalidTime();
      await app.db.$transaction(async (tx) => {
        await tx.rescheduleRequest.create({
          data: {
            sessionId: row.id,
            requestedById: userId,
            date: dateToDb(when.date),
            startAt: when.startAt,
            endAt: when.endAt,
            message: req.body.message || null,
          },
        });
        await notify(
          tx,
          [row.coachId],
          'RESCHEDULE_REQUESTED',
          sessionData(row, {
            newDate: when.date,
            newStartAt: when.startAt?.toISOString() ?? null,
            message: req.body.message || null,
          }),
        );
      });
      return detail(userId, row.id);
    },
  );

  const respond = (decision: 'accept' | 'reject' | 'withdraw') =>
    app.post(
      `/:id/reschedule-requests/:requestId/${decision}`,
      { schema: { tags, params: RequestParams, response: { 200: SessionDetail } } },
      async (req) => {
        const { userId } = authOf(req);
        const row = await loadForUser(app.db, userId, req.params.id);
        const request = await app.db.rescheduleRequest.findFirst({
          where: { id: req.params.requestId, sessionId: row.id, status: 'PENDING' },
        });
        if (!request) throw notFound('Request not found');
        if (
          decision === 'withdraw'
            ? userId !== request.requestedById
            : !toDetail(row, userId).can.respondToRequest
        ) {
          throw notAllowed();
        }
        const status = decision === 'accept' ? 'ACCEPTED' : decision === 'reject' ? 'REJECTED' : 'CANCELLED';
        if (decision === 'accept') {
          const target = { date: request.date.toISOString().slice(0, 10), startAt: request.startAt };
          if (!validReschedule(row.status, target, new Date(), row.client.timezone)) throw invalidTime();
        }
        await app.db.$transaction(async (tx) => {
          const r = await tx.rescheduleRequest.updateMany({
            where: { id: request.id, status: 'PENDING' },
            data: { status, respondedAt: new Date() },
          });
          if (r.count === 0) throw notAllowed();
          if (decision === 'withdraw') return;
          const data = sessionData(row, {
            newDate: request.date.toISOString().slice(0, 10),
            newStartAt: request.startAt?.toISOString() ?? null,
          });
          if (decision === 'accept') {
            await tx.trainingSession.update({
              where: { id: row.id },
              data: {
                status: 'SCHEDULED',
                date: request.date,
                startAt: request.startAt,
                endAt: request.endAt,
                missedAt: null,
                missedById: null,
                clientReminderSentAt: null,
                coachReminderSentAt: null,
              },
            });
          }
          await notify(
            tx,
            [row.clientId],
            decision === 'accept' ? 'RESCHEDULE_ACCEPTED' : 'RESCHEDULE_REJECTED',
            data,
          );
        });
        return detail(userId, row.id);
      },
    );
  respond('accept');
  respond('reject');
  respond('withdraw');

  // ---------- Čekiranje vežbi (P8) ----------

  app.put(
    '/:id/checks/:key',
    { schema: { tags, params: KeyParams, body: CheckBody, response: { 200: Ok } } },
    async (req) => {
      const { userId } = authOf(req);
      const row = await guard(userId, req.params.id, 'check');
      const w = (row.workout ?? null) as { blocks: { items: { exercises: { key: string }[] }[] }[] } | null;
      const exists = w?.blocks.some((b) =>
        b.items.some((i) => i.exercises.some((e) => e.key === req.params.key)),
      );
      if (!exists) throw notFound('Exercise not found in this session');
      if (req.body.checked) {
        await app.db.sessionCheck.upsert({
          where: { sessionId_exerciseKey: { sessionId: row.id, exerciseKey: req.params.key } },
          create: { sessionId: row.id, exerciseKey: req.params.key },
          update: {},
        });
      } else {
        await app.db.sessionCheck.deleteMany({ where: { sessionId: row.id, exerciseKey: req.params.key } });
      }
      return { ok: true as const };
    },
  );

  // ---------- Dnevnik serija ----------

  app.put(
    '/:id/sets',
    { schema: { tags, params: IdParams, body: LogSetBody, response: { 200: SessionDetail } } },
    async (req) => {
      const { userId } = authOf(req);
      const row = await guard(userId, req.params.id, 'logSets');
      const b = req.body;
      const ex = sessionExercises(workoutOf(row)).find((e) => e.key === b.exerciseKey);
      if (!ex) throw notFound('Exercise not found in this session');
      const where = { sessionId: row.id, exerciseKey: b.exerciseKey };
      await app.db.$transaction(async (tx) => {
        // Brzi uzastopni upisi: jedan po jedan po sesiji, da brojanje serija bude tačno.
        await tx.$queryRaw`SELECT 1 FROM "TrainingSession" WHERE id = ${row.id}::uuid FOR UPDATE`;
        const before = await tx.sessionSetLog.count({ where });
        if (b.done) {
          const data = { reps: b.reps, seconds: b.seconds, kg: b.kg, loggedById: userId };
          await tx.sessionSetLog.upsert({
            where: { sessionId_exerciseKey_setIndex: { ...where, setIndex: b.setIndex } },
            create: {
              ...where,
              setIndex: b.setIndex,
              exerciseId: ex.exerciseId,
              clientId: row.clientId,
              ...data,
            },
            update: data,
          });
        } else {
          await tx.sessionSetLog.deleteMany({ where: { ...where, setIndex: b.setIndex } });
        }
        // Sve propisane serije upisane → vežba je urađena; ako se neka poništi, više nije.
        const planned = ex.target?.sets.length ?? 0;
        if (!planned) return;
        const after = await tx.sessionSetLog.count({ where });
        if (after >= planned && before < planned)
          await tx.sessionCheck.upsert({
            where: { sessionId_exerciseKey: where },
            create: where,
            update: {},
          });
        else if (after < planned && before >= planned) await tx.sessionCheck.deleteMany({ where });
      });
      return detail(userId, row.id);
    },
  );

  // ---------- Ocena posle treninga ----------

  app.put(
    '/:id/feedback',
    { schema: { tags, params: IdParams, body: FeedbackBody, response: { 200: SessionDetail } } },
    async (req) => {
      const { userId } = authOf(req);
      const row = await guard(userId, req.params.id, 'feedback');
      const b = req.body;
      await app.db.$transaction(async (tx) => {
        await tx.trainingSession.update({
          where: { id: row.id },
          data: {
            feedbackRpe: b.rpe,
            feedbackFeeling: b.feeling,
            feedbackDurationMin: b.durationMin,
            feedbackNote: b.note || null,
            feedbackAt: row.feedbackAt ?? new Date(),
          },
        });
        // Trener dobija obaveštenje samo prvi put (izmene ocene ga ne uznemiravaju).
        if (!row.feedbackAt)
          await notifyOther(tx, row, userId, 'SESSION_FEEDBACK', sessionData(row, { rpe: b.rpe }));
      });
      return detail(userId, row.id);
    },
  );

  // ---------- Komentari (P16) ----------

  app.post(
    '/:id/comments',
    { schema: { tags, params: IdParams, body: CommentBody, response: { 200: SessionDetail } } },
    async (req) => {
      const { userId } = authOf(req);
      const row = await guard(userId, req.params.id, 'comment');
      const author = userId === row.coachId ? row.coach : row.client;
      await app.db.$transaction(async (tx) => {
        await tx.comment.create({ data: { authorId: userId, sessionId: row.id, body: req.body.body } });
        await notifyOther(
          tx,
          row,
          userId,
          'SESSION_COMMENT',
          sessionData(row, { authorName: author.name, preview: req.body.body.slice(0, 120) }),
        );
      });
      return detail(userId, row.id);
    },
  );

  app.patch(
    '/:id/comments/:commentId',
    { schema: { tags, params: CommentParams, body: CommentBody, response: { 200: SessionDetail } } },
    async (req) => {
      const { userId } = authOf(req);
      await loadForUser(app.db, userId, req.params.id);
      const r = await app.db.comment.updateMany({
        where: { id: req.params.commentId, sessionId: req.params.id, authorId: userId },
        data: { body: req.body.body, editedAt: new Date() },
      });
      if (r.count === 0) throw notFound('Comment not found');
      return detail(userId, req.params.id);
    },
  );

  app.delete(
    '/:id/comments/:commentId',
    { schema: { tags, params: CommentParams, response: { 200: SessionDetail } } },
    async (req) => {
      const { userId } = authOf(req);
      await loadForUser(app.db, userId, req.params.id);
      const r = await app.db.comment.deleteMany({
        where: { id: req.params.commentId, sessionId: req.params.id, authorId: userId },
      });
      if (r.count === 0) throw notFound('Comment not found');
      return detail(userId, req.params.id);
    },
  );

  // ---------- Sačuvaj trening iz sesije kao šablon ----------

  app.post(
    '/:id/save-as-template',
    {
      onRequest: [requireApprovedCoach],
      schema: {
        tags,
        params: IdParams,
        body: SaveAsTemplateBody,
        response: { 201: Workout.pick({ id: true, name: true }) },
      },
    },
    async (req, reply) => {
      const { userId } = authOf(req);
      const row = await loadForUser(app.db, userId, req.params.id);
      if (row.coachId !== userId) throw forbidden();
      const w = row.workout as {
        description: string | null;
        focuses: never[];
        blocks: {
          title: string;
          items: {
            note: string | null;
            exercises: { exerciseId: string; prescription: string; target?: object | null }[];
          }[];
        }[];
      } | null;
      if (!w) throw badRequest('Session has no workout');
      const t = await app.db.workoutTemplate.create({
        data: {
          ownerId: userId,
          name: req.body.name,
          description: w.description,
          focuses: w.focuses,
          blocks: {
            create: w.blocks.map((b, bi) => ({
              position: bi,
              title: b.title,
              items: {
                create: b.items.map((it, ii) => ({
                  position: ii,
                  note: it.note,
                  exercises: {
                    create: it.exercises.map((e, ei) => ({
                      position: ei,
                      exerciseId: e.exerciseId,
                      prescription: e.prescription,
                      ...(e.target ? { target: e.target } : {}),
                    })),
                  },
                })),
              },
            })),
          },
        },
      });
      reply.status(201);
      return { id: t.id, name: t.name };
    },
  );
};
