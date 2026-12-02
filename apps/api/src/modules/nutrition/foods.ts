import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import {
  CreateFoodBody,
  Food,
  FoodList,
  FoodListQuery,
  IdParams,
  UpdateFoodBody,
  type Food as FoodDto,
} from '@pf/contracts';
import type { Db, Prisma } from '../../db.js';
import { forbidden, notFound } from '../../lib/errors.js';
import { authOf } from '../../plugins/auth.js';
import type { AuthContext } from '../../types.js';
import { canCoachViewClient } from '../coaching/policy.js';

type Row = Prisma.FoodGetPayload<object>;

/** Ko vidi koje namirnice (P12): zajednička + trenerova + lične klijenta. */
export async function foodOwners(
  db: Db,
  auth: AuthContext,
): Promise<{ owners: (string | null)[]; coachId: string | null }> {
  if (auth.role === 'COACH') return { owners: [null, auth.userId], coachId: auth.userId };
  const link = await db.coachClient.findFirst({
    where: { clientId: auth.userId, status: 'ACTIVE' },
    select: { coachId: true },
  });
  return { owners: [null, auth.userId, ...(link ? [link.coachId] : [])], coachId: link?.coachId ?? null };
}

export const ownersWhere = (owners: (string | null)[]): Prisma.FoodWhereInput => ({
  OR: [
    ...(owners.includes(null) ? [{ ownerId: null }] : []),
    { ownerId: { in: owners.filter((o): o is string => o !== null) } },
  ],
});

export function toFoodDto(row: Row, auth: AuthContext, coachId: string | null): FoodDto {
  const source =
    row.ownerId === null
      ? 'SHARED'
      : row.ownerId === auth.userId
        ? 'MINE'
        : row.ownerId === coachId
          ? 'COACH'
          : 'MINE';
  return {
    id: row.id,
    nameEn: row.nameEn,
    nameSr: row.nameSr,
    brand: row.brand,
    unit: row.unit,
    kcal: row.kcal,
    protein: row.protein,
    carbs: row.carbs,
    fat: row.fat,
    fiber: row.fiber,
    servingName: row.servingName,
    servingSize: row.servingSize,
    source,
    editable: row.ownerId === null ? auth.isAdmin : row.ownerId === auth.userId,
    archived: row.archivedAt !== null,
  };
}

/** /api/foods */
export const foodRoutes: FastifyPluginAsyncZod = async (app) => {
  const tags = ['nutrition'];
  app.addHook('onRequest', app.authenticate);

  const findEditable = async (auth: AuthContext, id: string) => {
    const row = await app.db.food.findUnique({ where: { id } });
    if (!row) throw notFound('Food not found');
    if (row.ownerId === null ? !auth.isAdmin : row.ownerId !== auth.userId)
      throw forbidden('You cannot edit this food');
    return row;
  };

  app.get('/', { schema: { tags, querystring: FoodListQuery, response: { 200: FoodList } } }, async (req) => {
    const auth = authOf(req);
    const { owners, coachId } = await foodOwners(app.db, auth);
    const { q, source, clientId } = req.query;
    if (clientId) {
      if (auth.role !== 'COACH' || !(await canCoachViewClient(app.db, auth.userId, clientId)))
        throw notFound('Client not found');
      owners.push(clientId);
    }
    const scoped =
      source === 'SHARED'
        ? [null]
        : source === 'MINE'
          ? [auth.userId]
          : source === 'COACH'
            ? coachId && coachId !== auth.userId
              ? [coachId]
              : []
            : owners;
    if (scoped.length === 0) return { items: [] };
    const rows = await app.db.food.findMany({
      where: {
        AND: [
          ownersWhere(scoped),
          { archivedAt: null },
          q
            ? {
                OR: [
                  { nameEn: { contains: q, mode: 'insensitive' } },
                  { nameSr: { contains: q, mode: 'insensitive' } },
                ],
              }
            : {},
        ],
      },
      orderBy: { nameEn: 'asc' },
      take: 1000,
    });
    return { items: rows.map((r) => toFoodDto(r, auth, coachId)) };
  });

  app.get('/:id', { schema: { tags, params: IdParams, response: { 200: Food } } }, async (req) => {
    const auth = authOf(req);
    const { owners, coachId } = await foodOwners(app.db, auth);
    const row = await app.db.food.findFirst({ where: { AND: [{ id: req.params.id }, ownersWhere(owners)] } });
    if (!row) throw notFound('Food not found');
    return toFoodDto(row, auth, coachId);
  });

  app.post('/', { schema: { tags, body: CreateFoodBody, response: { 201: Food } } }, async (req, reply) => {
    const auth = authOf(req);
    const { shared, ...data } = req.body;
    if (shared && !auth.isAdmin) throw forbidden('Only admins can add to the shared foods');
    if (auth.role === 'COACH' && auth.coachStatus !== 'APPROVED')
      throw forbidden('Coach account is not approved yet', 'COACH_NOT_APPROVED');
    const row = await app.db.food.create({ data: { ...data, ownerId: shared ? null : auth.userId } });
    reply.status(201);
    return toFoodDto(row, auth, null);
  });

  app.patch(
    '/:id',
    { schema: { tags, params: IdParams, body: UpdateFoodBody, response: { 200: Food } } },
    async (req) => {
      const auth = authOf(req);
      await findEditable(auth, req.params.id);
      return toFoodDto(
        await app.db.food.update({ where: { id: req.params.id }, data: req.body }),
        auth,
        null,
      );
    },
  );

  app.post('/:id/archive', { schema: { tags, params: IdParams, response: { 200: Food } } }, async (req) => {
    const auth = authOf(req);
    await findEditable(auth, req.params.id);
    return toFoodDto(
      await app.db.food.update({ where: { id: req.params.id }, data: { archivedAt: new Date() } }),
      auth,
      null,
    );
  });

  app.post(
    '/:id/adopt',
    {
      schema: {
        tags,
        summary: 'Trener usvaja klijentovu ličnu namirnicu (kopija u svojoj bazi)',
        params: IdParams,
        response: { 201: Food },
      },
    },
    async (req, reply) => {
      const auth = authOf(req);
      if (auth.role !== 'COACH') throw forbidden('Coaches only');
      const row = await app.db.food.findUnique({ where: { id: req.params.id } });
      if (!row || !row.ownerId || !(await canCoachViewClient(app.db, auth.userId, row.ownerId)))
        throw notFound('Food not found');
      const {
        id: _id,
        ownerId: _o,
        createdAt: _c,
        updatedAt: _u,
        archivedAt: _a,
        copiedFromId: _f,
        ...data
      } = row;
      const copy = await app.db.food.create({
        data: { ...data, ownerId: auth.userId, copiedFromId: row.id },
      });
      reply.status(201);
      return toFoodDto(copy, auth, auth.userId);
    },
  );
};
