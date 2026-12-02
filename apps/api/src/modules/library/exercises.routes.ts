import type { FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import {
  CreateExerciseBody,
  Exercise,
  ExerciseList,
  ExerciseListQuery,
  IdParams,
  UpdateExerciseBody,
} from '@pf/contracts';
import { authOf, requireApprovedCoach } from '../../plugins/auth.js';
import { forbidden, notFound } from '../../lib/errors.js';
import type { App } from '../../types.js';
import {
  canEditExercise,
  listExercises,
  ownerFilter,
  toExerciseDto,
  visibleOwnerIds,
} from './exercises.service.js';

/** Trener mora biti odobren; klijent vidi biblioteku read-only. */
async function requireLibraryAccess(req: FastifyRequest) {
  const auth = authOf(req);
  if (auth.role === 'COACH' && auth.coachStatus !== 'APPROVED') {
    throw forbidden('Coach account is not approved yet', 'COACH_NOT_APPROVED');
  }
}

async function findVisible(app: App, req: FastifyRequest, id: string) {
  const auth = authOf(req);
  const row = await app.db.exercise.findFirst({
    where: { id, ...ownerFilter(await visibleOwnerIds(app.db, auth)) },
  });
  if (!row) throw notFound('Exercise not found');
  return row;
}

async function findEditable(app: App, req: FastifyRequest, id: string) {
  const row = await findVisible(app, req, id);
  if (!canEditExercise(row, authOf(req))) throw forbidden('You cannot edit this exercise');
  return row;
}

/** /api/exercises – zajednička biblioteka + trenerove vežbe (P18, P19). */
export const exerciseRoutes: FastifyPluginAsyncZod = async (app) => {
  const tags = ['library'];
  app.addHook('onRequest', app.authenticate);
  app.addHook('onRequest', requireLibraryAccess);

  app.get(
    '/',
    { schema: { tags, querystring: ExerciseListQuery, response: { 200: ExerciseList } } },
    async (req) => ({
      items: await listExercises(app.db, authOf(req), req.query),
    }),
  );

  app.get('/:id', { schema: { tags, params: IdParams, response: { 200: Exercise } } }, async (req) => {
    const auth = authOf(req);
    const row = await findVisible(app, req, req.params.id);
    const copy =
      row.ownerId === null && auth.role === 'COACH'
        ? await app.db.exercise.findFirst({
            where: { ownerId: auth.userId, copiedFromId: row.id, archivedAt: null },
            select: { id: true },
          })
        : null;
    return toExerciseDto(row, auth, copy?.id ?? null);
  });

  app.post(
    '/',
    {
      onRequest: [requireApprovedCoach],
      schema: { tags, body: CreateExerciseBody, response: { 201: Exercise } },
    },
    async (req, reply) => {
      const auth = authOf(req);
      const { shared, ...data } = req.body;
      if (shared && !auth.isAdmin) throw forbidden('Only admins can add to the shared library');
      const row = await app.db.exercise.create({ data: { ...data, ownerId: shared ? null : auth.userId } });
      reply.status(201);
      return toExerciseDto(row, auth);
    },
  );

  app.patch(
    '/:id',
    { schema: { tags, params: IdParams, body: UpdateExerciseBody, response: { 200: Exercise } } },
    async (req) => {
      await findEditable(app, req, req.params.id);
      const row = await app.db.exercise.update({ where: { id: req.params.id }, data: req.body });
      return toExerciseDto(row, authOf(req));
    },
  );

  for (const [path, archivedAt] of [
    ['/:id/archive', () => new Date()],
    ['/:id/unarchive', () => null],
  ] as const) {
    app.post(path, { schema: { tags, params: IdParams, response: { 200: Exercise } } }, async (req) => {
      await findEditable(app, req, req.params.id);
      const row = await app.db.exercise.update({
        where: { id: req.params.id },
        data: { archivedAt: archivedAt() },
      });
      return toExerciseDto(row, authOf(req));
    });
  }

  app.post(
    '/:id/copy',
    {
      onRequest: [requireApprovedCoach],
      schema: {
        tags,
        summary: '"Kopiraj u moju" – trener dobija svoju izmenjivu kopiju zajedničke vežbe',
        params: IdParams,
        response: { 200: Exercise, 201: Exercise },
      },
    },
    async (req, reply) => {
      const auth = authOf(req);
      const source = await findVisible(app, req, req.params.id);
      if (source.ownerId !== null) throw forbidden('Only shared exercises can be copied');
      const existing = await app.db.exercise.findFirst({
        where: { ownerId: auth.userId, copiedFromId: source.id, archivedAt: null },
      });
      if (existing) return toExerciseDto(existing, auth);
      const copy = await app.db.exercise.create({
        data: {
          ownerId: auth.userId,
          copiedFromId: source.id,
          name: source.name,
          description: source.description,
          muscles: source.muscles,
          pattern: source.pattern,
          equipment: source.equipment,
          videoUrl: source.videoUrl,
        },
      });
      reply.status(201);
      return toExerciseDto(copy, auth);
    },
  );
};
