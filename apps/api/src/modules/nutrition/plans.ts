import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  CommentBody,
  CreateMealPlanBody,
  IdParams,
  MealPlan,
  MealPlanList,
  MealPlanListQuery,
  MealTemplate,
  MealTemplateList,
  Ok,
  SaveMealPlanBody,
  SaveMealTemplateBody,
  type MealPlan as MealPlanDto,
} from '@pf/contracts';
import type { Db, Prisma } from '../../db.js';
import { forbidden, notFound } from '../../lib/errors.js';
import { iso, isoOrNull } from '../../lib/time.js';
import { authOf, requireApprovedCoach } from '../../plugins/auth.js';
import { canCoachManageClient } from '../coaching/policy.js';
import { notify } from '../notifications/service.js';
import {
  assertFoodsAvailable,
  loadFoods,
  normalizePlan,
  planFoodIds,
  resolveItems,
  resolveVariants,
  type StoredItem,
  type StoredVariant,
} from './plan-service.js';

const include = {
  coach: { select: { id: true, name: true } },
  client: { select: { id: true, name: true } },
  comments: { orderBy: { createdAt: 'asc' }, include: { author: { select: { id: true, name: true } } } },
} satisfies Prisma.MealPlanInclude;
type Row = Prisma.MealPlanGetPayload<{ include: typeof include }>;

async function toDto(db: Db, row: Row, viewerId: string): Promise<MealPlanDto> {
  const variants = row.variants as unknown as StoredVariant[];
  const foods = await loadFoods(db, planFoodIds(variants));
  return {
    id: row.id,
    name: row.name,
    notes: row.notes,
    status: row.status,
    coach: row.coach,
    client: row.client,
    updatedAt: iso(row.updatedAt),
    variants: resolveVariants(variants, foods),
    comments: row.comments.map((c) => ({
      id: c.id,
      author: c.author,
      body: c.body,
      createdAt: iso(c.createdAt),
      editedAt: isoOrNull(c.editedAt),
      mine: c.authorId === viewerId,
    })),
    editable: row.coachId === viewerId,
  };
}

/** /api/meal-plans – planovi ishrane (P11). Trener pravi i menja; klijent čita i komentariše. */
export const mealPlanRoutes: FastifyPluginAsyncZod = async (app) => {
  const tags = ['nutrition'];
  app.addHook('onRequest', app.authenticate);

  const load = async (userId: string, id: string) => {
    const row = await app.db.mealPlan.findFirst({
      where: { id, OR: [{ coachId: userId }, { clientId: userId }] },
      include,
    });
    if (!row) throw notFound('Meal plan not found');
    return row;
  };
  const loadOwn = async (userId: string, id: string) => {
    const row = await load(userId, id);
    if (row.coachId !== userId) throw forbidden('Only the coach can change the plan');
    return row;
  };
  /** Aktivni plan je jedan po klijentu; aktiviranje arhivira ostale i obaveštava klijenta. */
  const activate = async (
    tx: Prisma.TransactionClient,
    row: { id: string; clientId: string; name: string },
    coachName: string,
  ) => {
    await tx.mealPlan.updateMany({
      where: { clientId: row.clientId, status: 'ACTIVE', id: { not: row.id } },
      data: { status: 'ARCHIVED' },
    });
    await tx.mealPlan.update({ where: { id: row.id }, data: { status: 'ACTIVE' } });
    await notify(tx, [row.clientId], 'MEAL_PLAN_ASSIGNED', { planId: row.id, planName: row.name, coachName });
  };

  app.get(
    '/',
    { schema: { tags, querystring: MealPlanListQuery, response: { 200: MealPlanList } } },
    async (req) => {
      const { userId, role } = authOf(req);
      const rows = await app.db.mealPlan.findMany({
        where:
          role === 'COACH'
            ? { coachId: userId, ...(req.query.clientId ? { clientId: req.query.clientId } : {}) }
            : { clientId: userId },
        orderBy: [{ status: 'asc' }, { updatedAt: 'desc' }],
        include: { client: { select: { id: true, name: true } } },
        take: 200,
      });
      return {
        items: rows.map((r) => ({
          id: r.id,
          name: r.name,
          status: r.status,
          client: r.client,
          updatedAt: iso(r.updatedAt),
          variantCount: (r.variants as unknown as unknown[]).length,
        })),
      };
    },
  );

  app.get('/:id', { schema: { tags, params: IdParams, response: { 200: MealPlan } } }, async (req) => {
    const { userId } = authOf(req);
    return toDto(app.db, await load(userId, req.params.id), userId);
  });

  app.post(
    '/',
    {
      onRequest: [requireApprovedCoach],
      schema: { tags, body: CreateMealPlanBody, response: { 201: MealPlan } },
    },
    async (req, reply) => {
      const coachId = authOf(req).userId;
      const { clientId, ...body } = req.body;
      if (!(await canCoachManageClient(app.db, coachId, clientId))) throw notFound('Client not found');
      const variants = normalizePlan(body);
      await assertFoodsAvailable(app.db, planFoodIds(variants), [coachId, clientId]);
      const coach = await app.db.user.findUniqueOrThrow({ where: { id: coachId }, select: { name: true } });
      const id = await app.db.$transaction(async (tx) => {
        const row = await tx.mealPlan.create({
          data: {
            coachId,
            clientId,
            name: body.name,
            notes: body.notes,
            variants: variants as unknown as Prisma.InputJsonValue,
          },
        });
        await activate(tx, row, coach.name);
        return row.id;
      });
      reply.status(201);
      return toDto(app.db, await load(coachId, id), coachId);
    },
  );

  app.put(
    '/:id',
    { schema: { tags, params: IdParams, body: SaveMealPlanBody, response: { 200: MealPlan } } },
    async (req) => {
      const coachId = authOf(req).userId;
      const row = await loadOwn(coachId, req.params.id);
      const variants = normalizePlan(req.body);
      await assertFoodsAvailable(app.db, planFoodIds(variants), [coachId, row.clientId]);
      await app.db.mealPlan.update({
        where: { id: row.id },
        data: {
          name: req.body.name,
          notes: req.body.notes,
          variants: variants as unknown as Prisma.InputJsonValue,
        },
      });
      return toDto(app.db, await load(coachId, row.id), coachId);
    },
  );

  app.post(
    '/:id/activate',
    { schema: { tags, params: IdParams, response: { 200: MealPlan } } },
    async (req) => {
      const coachId = authOf(req).userId;
      const row = await loadOwn(coachId, req.params.id);
      if (!(await canCoachManageClient(app.db, coachId, row.clientId))) throw forbidden('Coaching has ended');
      await app.db.$transaction((tx) => activate(tx, row, row.coach.name));
      return toDto(app.db, await load(coachId, row.id), coachId);
    },
  );

  app.post(
    '/:id/archive',
    { schema: { tags, params: IdParams, response: { 200: MealPlan } } },
    async (req) => {
      const coachId = authOf(req).userId;
      const row = await loadOwn(coachId, req.params.id);
      await app.db.mealPlan.update({ where: { id: row.id }, data: { status: 'ARCHIVED' } });
      return toDto(app.db, await load(coachId, row.id), coachId);
    },
  );

  app.delete('/:id', { schema: { tags, params: IdParams, response: { 200: Ok } } }, async (req) => {
    const row = await loadOwn(authOf(req).userId, req.params.id);
    await app.db.mealPlan.delete({ where: { id: row.id } });
    return { ok: true as const };
  });

  // ---------- Komentari na planu (P16) ----------

  app.post(
    '/:id/comments',
    { schema: { tags, params: IdParams, body: CommentBody, response: { 200: MealPlan } } },
    async (req) => {
      const { userId } = authOf(req);
      const row = await load(userId, req.params.id);
      const author = userId === row.coachId ? row.coach : row.client;
      await app.db.$transaction(async (tx) => {
        await tx.comment.create({ data: { authorId: userId, mealPlanId: row.id, body: req.body.body } });
        await notify(tx, [userId === row.coachId ? row.clientId : row.coachId], 'MEAL_PLAN_COMMENT', {
          planId: row.id,
          planName: row.name,
          authorName: author.name,
          preview: req.body.body.slice(0, 120),
        });
      });
      return toDto(app.db, await load(userId, row.id), userId);
    },
  );

  app.delete(
    '/:id/comments/:commentId',
    { schema: { tags, params: IdParams.extend({ commentId: z.uuid() }), response: { 200: MealPlan } } },
    async (req) => {
      const { userId } = authOf(req);
      const r = await app.db.comment.deleteMany({
        where: { id: req.params.commentId, mealPlanId: req.params.id, authorId: userId },
      });
      if (r.count === 0) throw notFound('Comment not found');
      return toDto(app.db, await load(userId, req.params.id), userId);
    },
  );
};

/** /api/meal-templates – trenerovi šabloni obroka. */
export const mealTemplateRoutes: FastifyPluginAsyncZod = async (app) => {
  const tags = ['nutrition'];
  app.addHook('onRequest', app.authenticate);
  app.addHook('onRequest', requireApprovedCoach);

  const dto = async (rows: { id: string; name: string; items: unknown }[]) => {
    const foods = await loadFoods(app.db, [
      ...new Set(rows.flatMap((r) => (r.items as StoredItem[]).map((i) => i.foodId))),
    ]);
    return rows.map((r) => ({ id: r.id, name: r.name, ...resolveItems(r.items as StoredItem[], foods) }));
  };

  app.get('/', { schema: { tags, response: { 200: MealTemplateList } } }, async (req) => ({
    items: await dto(
      await app.db.mealTemplate.findMany({
        where: { ownerId: authOf(req).userId },
        orderBy: { name: 'asc' },
      }),
    ),
  }));

  app.post(
    '/',
    { schema: { tags, body: SaveMealTemplateBody, response: { 201: MealTemplate } } },
    async (req, reply) => {
      const coachId = authOf(req).userId;
      await assertFoodsAvailable(
        app.db,
        req.body.items.map((i) => i.foodId),
        [coachId],
      );
      const row = await app.db.mealTemplate.create({
        data: { ownerId: coachId, name: req.body.name, items: req.body.items },
      });
      reply.status(201);
      return (await dto([row]))[0]!;
    },
  );

  app.put(
    '/:id',
    { schema: { tags, params: IdParams, body: SaveMealTemplateBody, response: { 200: MealTemplate } } },
    async (req) => {
      const coachId = authOf(req).userId;
      await assertFoodsAvailable(
        app.db,
        req.body.items.map((i) => i.foodId),
        [coachId],
      );
      const r = await app.db.mealTemplate.updateMany({
        where: { id: req.params.id, ownerId: coachId },
        data: { name: req.body.name, items: req.body.items },
      });
      if (r.count === 0) throw notFound('Meal template not found');
      return (await dto([await app.db.mealTemplate.findUniqueOrThrow({ where: { id: req.params.id } })]))[0]!;
    },
  );

  app.delete('/:id', { schema: { tags, params: IdParams, response: { 200: Ok } } }, async (req) => {
    const r = await app.db.mealTemplate.deleteMany({
      where: { id: req.params.id, ownerId: authOf(req).userId },
    });
    if (r.count === 0) throw notFound('Meal template not found');
    return { ok: true as const };
  });
};
