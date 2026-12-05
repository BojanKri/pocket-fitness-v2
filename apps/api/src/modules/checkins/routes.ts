import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  AnswerCheckinBody,
  CheckinAssignment,
  CheckinAssignmentDetail,
  CheckinAssignmentList,
  CheckinAssignmentQuery,
  CheckinInstance,
  CheckinProgress,
  CheckinTemplate,
  CheckinTemplateList,
  CheckinTrend,
  CommentBody,
  CreateCheckinAssignmentBody,
  IdParams,
  MyCheckins,
  Ok,
  ReminderBody,
  SaveCheckinTemplateBody,
  UpdateCheckinAssignmentBody,
  type CheckinAnswer,
  type CheckinInstance as InstanceDto,
  type CheckinQuestion,
} from '@pf/contracts';
import type { Prisma } from '../../db.js';
import { badRequest, conflict, forbidden, notFound } from '../../lib/errors.js';
import { iso, isoOrNull } from '../../lib/time.js';
import { addDaysToDate, dateToDb, dbToDate, localDate } from '../../lib/tz.js';
import { authOf, requireApprovedCoach, requireClient } from '../../plugins/auth.js';
import { canCoachManageClient, canCoachViewClient } from '../coaching/policy.js';
import { notify } from '../notifications/service.js';
import { answerUntil, canAnswer, instanceStatus, isLate } from './rules.js';
import {
  assignmentDto,
  assignmentInclude,
  dropOpenFrom,
  ensureInstances,
  instanceInclude,
  instanceSummary,
  mergeQuestions,
  PROGRESS_LIMIT,
  normalizeQuestions,
  validateAnswers,
  type AssignmentRow,
  type InstanceRow,
} from './service.js';

/** /api/checkin-templates – trenerovi šabloni upitnika. */
export const checkinTemplateRoutes: FastifyPluginAsyncZod = async (app) => {
  const tags = ['checkins'];
  app.addHook('onRequest', app.authenticate);
  app.addHook('onRequest', requireApprovedCoach);

  const dto = (r: Prisma.CheckinTemplateGetPayload<object>) => ({
    id: r.id,
    name: r.name,
    description: r.description,
    questions: r.questions as unknown as CheckinQuestion[],
    updatedAt: iso(r.updatedAt),
  });
  const own = async (ownerId: string, id: string) => {
    const row = await app.db.checkinTemplate.findFirst({ where: { id, ownerId } });
    if (!row) throw notFound('Template not found');
    return row;
  };

  app.get('/', { schema: { tags, response: { 200: CheckinTemplateList } } }, async (req) => ({
    items: (
      await app.db.checkinTemplate.findMany({
        where: { ownerId: authOf(req).userId },
        orderBy: { name: 'asc' },
      })
    ).map(dto),
  }));

  app.post(
    '/',
    { schema: { tags, body: SaveCheckinTemplateBody, response: { 201: CheckinTemplate } } },
    async (req, reply) => {
      const { name, description, questions } = req.body;
      const row = await app.db.checkinTemplate.create({
        data: { ownerId: authOf(req).userId, name, description, questions: normalizeQuestions(questions) },
      });
      reply.status(201);
      return dto(row);
    },
  );

  app.put(
    '/:id',
    { schema: { tags, params: IdParams, body: SaveCheckinTemplateBody, response: { 200: CheckinTemplate } } },
    async (req) => {
      await own(authOf(req).userId, req.params.id);
      const { name, description, questions } = req.body;
      return dto(
        await app.db.checkinTemplate.update({
          where: { id: req.params.id },
          data: { name, description, questions: normalizeQuestions(questions) },
        }),
      );
    },
  );

  app.delete('/:id', { schema: { tags, params: IdParams, response: { 200: Ok } } }, async (req) => {
    await own(authOf(req).userId, req.params.id);
    await app.db.checkinTemplate.delete({ where: { id: req.params.id } });
    return { ok: true as const };
  });
};

/** /api/checkins – dodele (trener), popunjavanje (klijent), pregled, trend i komentari. */
export const checkinRoutes: FastifyPluginAsyncZod = async (app) => {
  const tags = ['checkins'];
  app.addHook('onRequest', app.authenticate);

  const todayOf = (tz: string) => localDate(new Date(), tz);

  const loadAssignment = async (userId: string, id: string) => {
    const row = await app.db.checkinAssignment.findFirst({
      where: { id, OR: [{ coachId: userId }, { clientId: userId }] },
      include: assignmentInclude,
    });
    if (!row) throw notFound('Check-in not found');
    return row;
  };
  const loadOwnAssignment = async (userId: string, id: string) => {
    const row = await loadAssignment(userId, id);
    if (row.coachId !== userId) throw forbidden('Only the coach can change the check-in');
    return row;
  };
  const withStats = async (rows: AssignmentRow[]) => {
    const instances = await app.db.checkinInstance.findMany({
      where: { assignmentId: { in: rows.map((r) => r.id) } },
      select: { assignmentId: true, dueDate: true, submittedAt: true, late: true },
    });
    return rows.map((r) =>
      assignmentDto(
        r,
        instances.filter((i) => i.assignmentId === r.id),
      ),
    );
  };
  const one = async (row: AssignmentRow) => (await withStats([row]))[0]!;

  // ---------- Dodele ----------

  app.get(
    '/assignments',
    { schema: { tags, querystring: CheckinAssignmentQuery, response: { 200: CheckinAssignmentList } } },
    async (req) => {
      const { userId, role } = authOf(req);
      const { clientId } = req.query;
      if (role === 'COACH' && clientId && !(await canCoachViewClient(app.db, userId, clientId)))
        throw notFound('Client not found');
      const where: Prisma.CheckinAssignmentWhereInput =
        role === 'COACH' ? { coachId: userId, ...(clientId ? { clientId } : {}) } : { clientId: userId };
      await ensureInstances(app.db, where);
      const rows = await app.db.checkinAssignment.findMany({
        where,
        include: assignmentInclude,
        orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
        take: 100,
      });
      return { items: await withStats(rows) };
    },
  );

  app.post(
    '/assignments',
    {
      onRequest: [requireApprovedCoach],
      schema: { tags, body: CreateCheckinAssignmentBody, response: { 201: CheckinAssignment } },
    },
    async (req, reply) => {
      const { userId } = authOf(req);
      const b = req.body;
      if (!(await canCoachManageClient(app.db, userId, b.clientId))) throw notFound('Client not found');
      const client = await app.db.user.findUniqueOrThrow({
        where: { id: b.clientId },
        select: { timezone: true },
      });
      if (b.startDate < todayOf(client.timezone)) throw badRequest('Start date cannot be in the past');
      if (
        b.templateId &&
        !(await app.db.checkinTemplate.findFirst({ where: { id: b.templateId, ownerId: userId } }))
      )
        throw notFound('Template not found');
      const questions = normalizeQuestions(b.questions);
      const row = await app.db.$transaction(async (tx) => {
        const template = b.saveAsTemplate
          ? await tx.checkinTemplate.create({ data: { ownerId: userId, name: b.name, questions } })
          : null;
        const created = await tx.checkinAssignment.create({
          data: {
            coachId: userId,
            clientId: b.clientId,
            templateId: template?.id ?? b.templateId,
            name: b.name,
            questions,
            recurrence: b.recurrence,
            intervalDays: b.recurrence === 'EVERY_N_DAYS' ? b.intervalDays : null,
            weekdays: b.recurrence === 'WEEKDAYS' ? [...new Set(b.weekdays)].sort() : [],
            startDate: dateToDb(b.startDate),
            endDate: b.endDate ? dateToDb(b.endDate) : null,
          },
          include: assignmentInclude,
        });
        await notify(tx, [b.clientId], 'CHECKIN_ASSIGNED', {
          assignmentId: created.id,
          name: created.name,
          coachName: created.coach.name,
        });
        return created;
      });
      await ensureInstances(app.db, { id: row.id });
      reply.status(201);
      return one(row);
    },
  );

  app.get(
    '/assignments/:id',
    { schema: { tags, params: IdParams, response: { 200: CheckinAssignmentDetail } } },
    async (req) => {
      const { userId } = authOf(req);
      await ensureInstances(app.db, { id: req.params.id });
      const row = await loadAssignment(userId, req.params.id);
      const instances = await app.db.checkinInstance.findMany({
        where: { assignmentId: row.id },
        include: instanceInclude,
        orderBy: { dueDate: 'desc' },
        take: 180,
      });
      return { assignment: await one(row), instances: instances.map((i) => instanceSummary(i)) };
    },
  );

  app.patch(
    '/assignments/:id',
    {
      schema: {
        tags,
        params: IdParams,
        body: UpdateCheckinAssignmentBody,
        response: { 200: CheckinAssignment },
      },
    },
    async (req) => {
      const { userId } = authOf(req);
      const row = await loadOwnAssignment(userId, req.params.id);
      if (row.status === 'ENDED') throw conflict('The check-in has ended');
      const b = req.body;
      const today = todayOf(row.client.timezone);
      const merged = {
        recurrence: b.recurrence ?? row.recurrence,
        intervalDays: b.intervalDays !== undefined ? b.intervalDays : row.intervalDays,
        weekdays: b.weekdays ?? row.weekdays,
        startDate: b.startDate ?? dbToDate(row.startDate),
        endDate: b.endDate !== undefined ? b.endDate : row.endDate ? dbToDate(row.endDate) : null,
      };
      if (merged.recurrence === 'EVERY_N_DAYS' && !merged.intervalDays)
        throw badRequest('intervalDays is required');
      if (merged.recurrence === 'WEEKDAYS' && merged.weekdays.length === 0)
        throw badRequest('Pick a weekday');
      if (b.startDate && b.startDate !== dbToDate(row.startDate) && b.startDate < today)
        throw badRequest('Start date cannot be in the past');
      if (merged.endDate && merged.endDate < merged.startDate)
        throw badRequest('End date must be after start date');
      const scheduleChanged =
        b.recurrence !== undefined ||
        b.intervalDays !== undefined ||
        b.weekdays !== undefined ||
        b.startDate !== undefined ||
        b.endDate !== undefined;
      const questions = b.questions ? normalizeQuestions(b.questions) : undefined;
      await app.db.$transaction(async (tx) => {
        await tx.checkinAssignment.update({
          where: { id: row.id },
          data: {
            ...(b.name ? { name: b.name } : {}),
            ...(questions ? { questions, version: { increment: 1 } } : {}),
            ...(scheduleChanged
              ? {
                  recurrence: merged.recurrence,
                  intervalDays: merged.recurrence === 'EVERY_N_DAYS' ? merged.intervalDays : null,
                  weekdays: merged.recurrence === 'WEEKDAYS' ? [...new Set(merged.weekdays)].sort() : [],
                  startDate: dateToDb(merged.startDate),
                  endDate: merged.endDate ? dateToDb(merged.endDate) : null,
                  generatedThrough: dateToDb(addDaysToDate(today, -1)),
                }
              : {}),
          },
        });
        if (scheduleChanged) await dropOpenFrom(tx, row.id, today);
      });
      await ensureInstances(app.db, { id: row.id });
      return one(await loadAssignment(userId, row.id));
    },
  );

  const transition = (action: 'pause' | 'resume' | 'end') =>
    app.post(
      `/assignments/:id/${action}`,
      { schema: { tags, params: IdParams, response: { 200: CheckinAssignment } } },
      async (req) => {
        const { userId } = authOf(req);
        const row = await loadOwnAssignment(userId, req.params.id);
        const today = todayOf(row.client.timezone);
        const ok =
          (action === 'pause' && row.status === 'ACTIVE') ||
          (action === 'resume' && row.status === 'PAUSED') ||
          (action === 'end' && row.status !== 'ENDED');
        if (!ok) throw conflict(`Cannot ${action} this check-in`);
        await app.db.$transaction(async (tx) => {
          if (action === 'resume') {
            // Period pauze se preskače: instance kreću od danas.
            await tx.checkinAssignment.update({
              where: { id: row.id },
              data: {
                status: 'ACTIVE',
                pausedAt: null,
                generatedThrough: dateToDb(addDaysToDate(today, -1)),
              },
            });
            return;
          }
          await tx.checkinAssignment.update({
            where: { id: row.id },
            data:
              action === 'pause'
                ? { status: 'PAUSED', pausedAt: new Date() }
                : { status: 'ENDED', endedAt: new Date() },
          });
          await dropOpenFrom(tx, row.id, today);
        });
        if (action === 'resume') await ensureInstances(app.db, { id: row.id });
        return one(await loadAssignment(userId, row.id));
      },
    );
  transition('pause');
  transition('resume');
  transition('end');

  app.get(
    '/assignments/:id/trend',
    { schema: { tags, params: IdParams, response: { 200: CheckinTrend } } },
    async (req) => {
      const row = await loadAssignment(authOf(req).userId, req.params.id);
      const submitted = await app.db.checkinInstance.findMany({
        where: { assignmentId: row.id, submittedAt: { not: null } },
        orderBy: { dueDate: 'asc' },
        select: { id: true, dueDate: true, answers: true },
        take: 365,
      });
      const current = (row.questions as unknown as CheckinQuestion[]).filter(
        (q) => q.type === 'SCALE' || q.type === 'NUMBER',
      );
      return {
        series: current.map((q) => ({
          key: q.key,
          label: q.label,
          type: q.type as 'SCALE' | 'NUMBER',
          unit: q.unit,
          points: submitted.flatMap((i) => {
            const v = (i.answers as Record<string, CheckinAnswer> | null)?.[q.key];
            return typeof v === 'number' ? [{ date: dbToDate(i.dueDate), value: v, instanceId: i.id }] : [];
          }),
        })),
      };
    },
  );

  app.get(
    '/assignments/:id/progress',
    {
      schema: {
        tags,
        summary: 'Napredak (trener): svi rokovi do danas sa statusom i odgovorima – tabela, poređenje, PDF',
        params: IdParams,
        response: { 200: CheckinProgress },
      },
    },
    async (req) => {
      const { userId } = authOf(req);
      await ensureInstances(app.db, { id: req.params.id });
      const row = await loadAssignment(userId, req.params.id);
      if (row.coachId !== userId) throw forbidden('Only the coach sees the progress view');
      const today = localDate(new Date(), row.client.timezone);
      const rows = await app.db.checkinInstance.findMany({
        where: { assignmentId: row.id, dueDate: { lte: dateToDb(today) } },
        orderBy: { dueDate: 'desc' },
        select: { id: true, dueDate: true, answers: true, questions: true, submittedAt: true, late: true },
        take: PROGRESS_LIMIT,
      });
      rows.reverse();
      return {
        questions: mergeQuestions(
          row.questions as unknown as CheckinQuestion[],
          rows.map((r) => r.questions as unknown as CheckinQuestion[] | null),
          rows.map((r) => r.answers as Record<string, CheckinAnswer> | null),
        ),
        entries: rows.map((r) => {
          const date = dbToDate(r.dueDate);
          return {
            instanceId: r.id,
            date,
            status: instanceStatus({ dueDate: date, submitted: !!r.submittedAt }, today),
            late: r.late,
            answers: r.submittedAt ? (r.answers as Record<string, CheckinAnswer> | null) : null,
          };
        }),
      };
    },
  );

  // ---------- Klijent ----------

  app.get(
    '/my',
    { onRequest: [requireClient], schema: { tags, response: { 200: MyCheckins } } },
    async (req) => {
      const { userId } = authOf(req);
      await ensureInstances(app.db, { clientId: userId });
      const user = await app.db.user.findUniqueOrThrow({
        where: { id: userId },
        select: { timezone: true, clientProfile: { select: { checkinReminderTime: true } } },
      });
      const today = todayOf(user.timezone);
      const [open, recent, assignments] = await Promise.all([
        app.db.checkinInstance.findMany({
          where: {
            clientId: userId,
            submittedAt: null,
            dueDate: { gte: dateToDb(addDaysToDate(today, -2)) },
          },
          include: instanceInclude,
          orderBy: { dueDate: 'asc' },
        }),
        app.db.checkinInstance.findMany({
          where: {
            clientId: userId,
            OR: [{ submittedAt: { not: null } }, { dueDate: { lt: dateToDb(addDaysToDate(today, -2)) } }],
          },
          include: instanceInclude,
          orderBy: { dueDate: 'desc' },
          take: 30,
        }),
        app.db.checkinAssignment.findMany({
          where: { clientId: userId, status: { not: 'ENDED' } },
          include: assignmentInclude,
          orderBy: { createdAt: 'desc' },
        }),
      ]);
      return {
        open: open.map((i) => instanceSummary(i)),
        recent: recent.map((i) => instanceSummary(i)),
        assignments: (await withStats(assignments)).filter((a) => a.status !== 'ENDED'),
        reminderTime: user.clientProfile?.checkinReminderTime ?? null,
      };
    },
  );

  app.put(
    '/reminder',
    { onRequest: [requireClient], schema: { tags, body: ReminderBody, response: { 200: Ok } } },
    async (req) => {
      const { userId } = authOf(req);
      await app.db.clientProfile.upsert({
        where: { userId },
        create: { userId, checkinReminderTime: req.body.time },
        update: { checkinReminderTime: req.body.time },
      });
      return { ok: true as const };
    },
  );

  // ---------- Instance ----------

  const detailInclude = {
    ...instanceInclude,
    assignment: {
      select: { ...instanceInclude.assignment.select, coach: { select: { id: true, name: true } } },
    },
    comments: { orderBy: { createdAt: 'asc' }, include: { author: { select: { id: true, name: true } } } },
  } satisfies Prisma.CheckinInstanceInclude;

  const loadInstance = async (userId: string, id: string) => {
    const row = await app.db.checkinInstance.findFirst({
      where: { id, OR: [{ clientId: userId }, { assignment: { coachId: userId } }] },
      include: detailInclude,
    });
    if (!row) throw notFound('Check-in not found');
    return row;
  };
  const detail = (row: Awaited<ReturnType<typeof loadInstance>>, viewerId: string): InstanceDto => ({
    ...instanceSummary(row as unknown as InstanceRow),
    canAnswer: row.clientId === viewerId && instanceSummary(row as unknown as InstanceRow).canAnswer,
    coach: row.assignment.coach,
    questions: (row.questions ?? row.assignment.questions) as unknown as CheckinQuestion[],
    answers: row.answers as Record<string, CheckinAnswer> | null,
    answerUntil: answerUntil(dbToDate(row.dueDate)),
    comments: row.comments.map((c) => ({
      id: c.id,
      author: c.author,
      body: c.body,
      createdAt: iso(c.createdAt),
      editedAt: isoOrNull(c.editedAt),
      mine: c.authorId === viewerId,
    })),
  });

  app.get(
    '/instances/:id',
    { schema: { tags, params: IdParams, response: { 200: CheckinInstance } } },
    async (req) => {
      const { userId } = authOf(req);
      const row = await loadInstance(userId, req.params.id);
      // Trener je video novi odgovor → nestaje iz "traži pažnju".
      if (row.assignment.coachId === userId && row.submittedAt && !row.coachSeenAt)
        await app.db.checkinInstance.update({ where: { id: row.id }, data: { coachSeenAt: new Date() } });
      return detail(row, userId);
    },
  );

  app.put(
    '/instances/:id/answers',
    {
      onRequest: [requireClient],
      schema: { tags, params: IdParams, body: AnswerCheckinBody, response: { 200: CheckinInstance } },
    },
    async (req) => {
      const { userId } = authOf(req);
      const row = await loadInstance(userId, req.params.id);
      if (row.clientId !== userId) throw forbidden('Only the client answers the check-in');
      const today = todayOf(row.client.timezone);
      const due = dbToDate(row.dueDate);
      if (!canAnswer(due, today)) throw conflict('The check-in is closed', 'CHECKIN_CLOSED');
      // Prvo slanje: trenutna pitanja dodele; izmena: ista pitanja na koja je već odgovoreno.
      const questions = (row.questions ?? row.assignment.questions) as unknown as CheckinQuestion[];
      const answers = validateAnswers(questions, req.body.answers);
      const first = !row.submittedAt;
      await app.db.$transaction(async (tx) => {
        await tx.checkinInstance.update({
          where: { id: row.id },
          data: {
            answers,
            questions: questions as unknown as Prisma.InputJsonValue,
            ...(first ? { submittedAt: new Date(), late: isLate(due, today) } : {}),
          },
        });
        if (first)
          await notify(tx, [row.assignment.coachId], 'CHECKIN_SUBMITTED', {
            instanceId: row.id,
            name: row.assignment.name,
            clientName: row.client.name,
            late: isLate(due, today),
            ...(isLate(due, today) ? { variant: 'late' } : {}),
          });
      });
      return detail(await loadInstance(userId, row.id), userId);
    },
  );

  app.post(
    '/instances/:id/comments',
    { schema: { tags, params: IdParams, body: CommentBody, response: { 200: CheckinInstance } } },
    async (req) => {
      const { userId } = authOf(req);
      const row = await loadInstance(userId, req.params.id);
      const isCoach = userId === row.assignment.coachId;
      await app.db.$transaction(async (tx) => {
        await tx.comment.create({
          data: { authorId: userId, checkinInstanceId: row.id, body: req.body.body },
        });
        await notify(tx, [isCoach ? row.clientId : row.assignment.coachId], 'CHECKIN_COMMENT', {
          instanceId: row.id,
          name: row.assignment.name,
          authorName: isCoach ? row.assignment.coach.name : row.client.name,
          preview: req.body.body.slice(0, 120),
        });
      });
      return detail(await loadInstance(userId, row.id), userId);
    },
  );

  app.delete(
    '/instances/:id/comments/:commentId',
    {
      schema: { tags, params: IdParams.extend({ commentId: z.uuid() }), response: { 200: CheckinInstance } },
    },
    async (req) => {
      const { userId } = authOf(req);
      const r = await app.db.comment.deleteMany({
        where: { id: req.params.commentId, checkinInstanceId: req.params.id, authorId: userId },
      });
      if (r.count === 0) throw notFound('Comment not found');
      return detail(await loadInstance(userId, req.params.id), userId);
    },
  );
};
