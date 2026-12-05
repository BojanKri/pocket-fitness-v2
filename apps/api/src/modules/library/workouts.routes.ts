import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  IdParams,
  Ok,
  SaveWorkoutBody,
  Workout,
  WorkoutList,
  WorkoutListQuery,
  type ExerciseTarget,
  type Workout as WorkoutDto,
} from '@pf/contracts';
import type { Db, Prisma } from '../../db.js';
import { AppError, notFound } from '../../lib/errors.js';
import { iso } from '../../lib/time.js';
import { authOf, requireApprovedCoach } from '../../plugins/auth.js';
import { ownerFilter } from './exercises.service.js';

type Body = z.output<typeof SaveWorkoutBody>;

const include = {
  blocks: {
    orderBy: { position: 'asc' },
    include: {
      items: {
        orderBy: { position: 'asc' },
        include: {
          exercises: {
            orderBy: { position: 'asc' },
            include: { exercise: { select: { id: true, name: true, videoUrl: true, archivedAt: true } } },
          },
        },
      },
    },
  },
} satisfies Prisma.WorkoutTemplateInclude;

type Full = Prisma.WorkoutTemplateGetPayload<{ include: typeof include }>;

function toDto(t: Full): WorkoutDto {
  return {
    id: t.id,
    name: t.name,
    description: t.description,
    focuses: t.focuses,
    archived: t.archivedAt !== null,
    updatedAt: iso(t.updatedAt),
    blocks: t.blocks.map((b) => ({
      title: b.title,
      items: b.items.map((it) => ({
        note: it.note,
        exercises: it.exercises.map((e) => ({
          prescription: e.prescription,
          target: (e.target ?? null) as ExerciseTarget | null,
          exercise: {
            id: e.exercise.id,
            name: e.exercise.name,
            videoUrl: e.exercise.videoUrl,
            archived: e.exercise.archivedAt !== null,
          },
        })),
      })),
    })),
  };
}

/** Sve vežbe u šablonu moraju biti trenerove ili zajedničke. */
async function assertExercisesAvailable(db: Db, coachId: string, body: Body) {
  const ids = [
    ...new Set(body.blocks.flatMap((b) => b.items.flatMap((i) => i.exercises.map((e) => e.exerciseId)))),
  ];
  if (ids.length === 0) return;
  const found = await db.exercise.count({ where: { id: { in: ids }, ...ownerFilter([null, coachId]) } });
  if (found !== ids.length)
    throw new AppError(400, 'EXERCISE_NOT_AVAILABLE', 'Some exercises are not available');
}

const blocksCreate = (body: Body) => ({
  create: body.blocks.map((b, bi) => ({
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
});

/** /api/workouts – trenerovi šabloni treninga (blokovi → stavke → vežbe; superset = više vežbi u stavci). */
export const workoutRoutes: FastifyPluginAsyncZod = async (app) => {
  const tags = ['library'];
  app.addHook('onRequest', app.authenticate);
  app.addHook('onRequest', requireApprovedCoach);

  const findOwn = async (coachId: string, id: string) => {
    const t = await app.db.workoutTemplate.findFirst({ where: { id, ownerId: coachId }, include });
    if (!t) throw notFound('Workout not found');
    return t;
  };

  app.get(
    '/',
    { schema: { tags, querystring: WorkoutListQuery, response: { 200: WorkoutList } } },
    async (req) => {
      const { q, focus, archived } = req.query;
      const rows = await app.db.workoutTemplate.findMany({
        where: {
          ownerId: authOf(req).userId,
          archivedAt: archived ? { not: null } : null,
          ...(q ? { name: { contains: q, mode: 'insensitive' } } : {}),
          ...(focus ? { focuses: { has: focus } } : {}),
        },
        orderBy: { updatedAt: 'desc' },
        take: 300,
        include: { blocks: { select: { items: { select: { _count: { select: { exercises: true } } } } } } },
      });
      return {
        items: rows.map((t) => ({
          id: t.id,
          name: t.name,
          focuses: t.focuses,
          blockCount: t.blocks.length,
          exerciseCount: t.blocks.reduce(
            (n, b) => n + b.items.reduce((m, i) => m + i._count.exercises, 0),
            0,
          ),
          archived: t.archivedAt !== null,
          updatedAt: iso(t.updatedAt),
        })),
      };
    },
  );

  app.get('/:id', { schema: { tags, params: IdParams, response: { 200: Workout } } }, async (req) =>
    toDto(await findOwn(authOf(req).userId, req.params.id)),
  );

  app.post(
    '/',
    { schema: { tags, body: SaveWorkoutBody, response: { 201: Workout } } },
    async (req, reply) => {
      const coachId = authOf(req).userId;
      const body = req.body;
      await assertExercisesAvailable(app.db, coachId, body);
      const t = await app.db.workoutTemplate.create({
        data: {
          ownerId: coachId,
          name: body.name,
          description: body.description,
          focuses: body.focuses,
          blocks: blocksCreate(body),
        },
        include,
      });
      reply.status(201);
      return toDto(t);
    },
  );

  app.put(
    '/:id',
    {
      schema: {
        tags,
        summary: 'Čuva ceo šablon (zamenjuje blokove)',
        params: IdParams,
        body: SaveWorkoutBody,
        response: { 200: Workout },
      },
    },
    async (req) => {
      const coachId = authOf(req).userId;
      await findOwn(coachId, req.params.id);
      const body = req.body;
      await assertExercisesAvailable(app.db, coachId, body);
      const t = await app.db.$transaction(async (tx) => {
        await tx.workoutBlock.deleteMany({ where: { templateId: req.params.id } });
        return tx.workoutTemplate.update({
          where: { id: req.params.id },
          data: {
            name: body.name,
            description: body.description,
            focuses: body.focuses,
            blocks: blocksCreate(body),
          },
          include,
        });
      });
      return toDto(t);
    },
  );

  app.post(
    '/:id/duplicate',
    {
      schema: {
        tags,
        params: IdParams,
        body: z.object({ name: z.string().trim().min(1).max(80) }),
        response: { 201: Workout },
      },
    },
    async (req, reply) => {
      const coachId = authOf(req).userId;
      const src = await findOwn(coachId, req.params.id);
      const t = await app.db.workoutTemplate.create({
        data: {
          ownerId: coachId,
          name: req.body.name,
          description: src.description,
          focuses: src.focuses,
          blocks: {
            create: src.blocks.map((b) => ({
              position: b.position,
              title: b.title,
              items: {
                create: b.items.map((it) => ({
                  position: it.position,
                  note: it.note,
                  exercises: {
                    create: it.exercises.map((e) => ({
                      position: e.position,
                      exerciseId: e.exerciseId,
                      prescription: e.prescription,
                      ...(e.target ? { target: e.target as Prisma.InputJsonValue } : {}),
                    })),
                  },
                })),
              },
            })),
          },
        },
        include,
      });
      reply.status(201);
      return toDto(t);
    },
  );

  for (const [path, archivedAt] of [
    ['/:id/archive', () => new Date()],
    ['/:id/unarchive', () => null],
  ] as const) {
    app.post(path, { schema: { tags, params: IdParams, response: { 200: Ok } } }, async (req) => {
      await findOwn(authOf(req).userId, req.params.id);
      await app.db.workoutTemplate.update({
        where: { id: req.params.id },
        data: { archivedAt: archivedAt() },
      });
      return { ok: true as const };
    });
  }

  app.delete('/:id', { schema: { tags, params: IdParams, response: { 200: Ok } } }, async (req) => {
    await findOwn(authOf(req).userId, req.params.id);
    await app.db.workoutTemplate.delete({ where: { id: req.params.id } });
    return { ok: true as const };
  });
};
