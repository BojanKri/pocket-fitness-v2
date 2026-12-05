import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import {
  CopyDayBody,
  GoalBody,
  IdParams,
  LogFoodBody,
  LogFromPlanBody,
  NutritionDay,
  NutritionDayQuery,
  Ok,
  ReminderBody,
  UpdateLogEntryBody,
  WaterBody,
  type MacroTargets,
  type NutritionDay as NutritionDayDto,
} from '@pf/contracts';
import type { Db } from '../../db.js';
import { AppError, forbidden, notFound } from '../../lib/errors.js';
import { iso } from '../../lib/time.js';
import { dateToDb, localDate } from '../../lib/tz.js';
import { authOf } from '../../plugins/auth.js';
import { canCoachViewClient } from '../coaching/policy.js';
import { foodOwners, ownersWhere } from './foods.js';
import {
  addMacros,
  loadFoods,
  macrosOf,
  planFoodIds,
  resolveVariants,
  roundMacros,
  ZERO,
  type StoredVariant,
} from './plan-service.js';

const mealKeyOf = (planId: string, mealKey: string, optionKey: string) => `${planId}:${mealKey}:${optionKey}`;

async function activePlan(db: Db, clientId: string) {
  return db.mealPlan.findFirst({ where: { clientId, status: 'ACTIVE' }, orderBy: { updatedAt: 'desc' } });
}

/** Varijanta za dan: izabrana, ili po kalendaru (trening → TRAINING, inače REST), ili prva. */
function pickVariant(variants: StoredVariant[], requested: string | undefined, hasTraining: boolean) {
  return (
    variants.find((v) => v.key === requested) ??
    variants.find((v) => v.kind === (hasTraining ? 'TRAINING' : 'REST')) ??
    variants[0] ??
    null
  );
}

/** Cilj (P14): trenerov → iz plana (varijanta dana) → klijentov sopstveni. */
async function effectiveGoal(db: Db, clientId: string, date: string, variant: StoredVariant | null) {
  const latest = (source: 'COACH' | 'SELF') =>
    db.macroGoal.findFirst({
      where: { clientId, source, validFrom: { lte: dateToDb(date) } },
      orderBy: [{ validFrom: 'desc' }, { createdAt: 'desc' }],
    });
  const pick = (g: MacroTargets) => ({ kcal: g.kcal, protein: g.protein, carbs: g.carbs, fat: g.fat });
  const coach = await latest('COACH');
  if (coach) return { ...pick(coach), source: 'COACH' as const };
  if (variant?.targets) return { ...pick(variant.targets), source: 'PLAN' as const };
  const self = await latest('SELF');
  return self ? { ...pick(self), source: 'SELF' as const } : null;
}

export async function buildDay(
  db: Db,
  clientId: string,
  date: string,
  viewerId: string,
  requested?: string,
): Promise<NutritionDayDto> {
  const [plan, entries, water, sessions, profile] = await Promise.all([
    activePlan(db, clientId),
    db.foodLogEntry.findMany({ where: { clientId, date: dateToDb(date) }, orderBy: { createdAt: 'asc' } }),
    db.waterLog.findUnique({ where: { clientId_date: { clientId, date: dateToDb(date) } } }),
    db.trainingSession.count({ where: { clientId, date: dateToDb(date), status: { not: 'CANCELLED' } } }),
    db.clientProfile.findUnique({ where: { userId: clientId }, select: { nutritionReminderTime: true } }),
  ]);
  const hasTraining = sessions > 0;
  const stored = (plan?.variants ?? []) as unknown as StoredVariant[];
  const variant = pickVariant(stored, requested, hasTraining);
  const resolved = variant
    ? resolveVariants([variant], await loadFoods(db, planFoodIds([variant])))[0]!
    : null;

  const logged = new Map<string, string>();
  for (const e of entries) {
    if (!e.planMealKey) continue;
    const [, mealKey, optionKey] = e.planMealKey.split(':');
    if (mealKey && optionKey) logged.set(mealKey, optionKey);
  }
  const dtoEntries = entries.map((e) => ({
    id: e.id,
    mealName: e.mealName,
    foodId: e.foodId,
    name: e.name,
    amount: e.amount,
    unit: e.unit,
    macros: roundMacros({ kcal: e.kcal, protein: e.protein, carbs: e.carbs, fat: e.fat }),
    planMealKey: e.planMealKey,
    createdAt: iso(e.createdAt),
  }));
  return {
    date,
    goal: await effectiveGoal(db, clientId, date, variant),
    totals: roundMacros(dtoEntries.reduce((s, e) => addMacros(s, e.macros), ZERO)),
    waterMl: water?.ml ?? 0,
    plan: plan ? { id: plan.id, name: plan.name } : null,
    variantKey: variant?.key ?? null,
    variants: stored.map((v) => ({ key: v.key, name: v.name, kind: v.kind })),
    meals: (resolved?.meals ?? []).map((m) => ({ ...m, loggedOptionKey: logged.get(m.key) ?? null })),
    entries: dtoEntries,
    hasTraining,
    editable: viewerId === clientId,
    reminderTime: profile?.nutritionReminderTime ?? null,
  };
}

/** /api/nutrition – dan ishrane (klijent, ili trener za sebe), dnevnik, voda, ciljevi, podsetnik. */
export const nutritionRoutes: FastifyPluginAsyncZod = async (app) => {
  const tags = ['nutrition'];
  app.addHook('onRequest', app.authenticate);

  /**
   * Čiji dan: bez `clientId` sopstveni (klijent, ali i trener koji vodi svoju ishranu);
   * trener sa `clientId` – dan svog (i bivšeg) klijenta, samo za čitanje.
   * Dnevnik, vodu i sopstveni cilj svako menja samo sebi.
   */
  const clientFor = async (userId: string, role: string, clientId?: string) => {
    if (role === 'CLIENT' || !clientId) return userId;
    if (!(await canCoachViewClient(app.db, userId, clientId))) throw notFound('Client not found');
    return clientId;
  };
  const clientOnly = (role: string) => {
    if (role !== 'CLIENT') throw forbidden('Only clients have a nutrition reminder', 'NOT_A_CLIENT');
  };
  const localeOf = async (id: string) =>
    (await app.db.user.findUniqueOrThrow({ where: { id }, select: { locale: true } })).locale;

  app.get(
    '/day',
    { schema: { tags, querystring: NutritionDayQuery, response: { 200: NutritionDay } } },
    async (req) => {
      const { userId, role } = authOf(req);
      const clientId = await clientFor(userId, role, req.query.clientId);
      return buildDay(app.db, clientId, req.query.date, userId, req.query.variant);
    },
  );

  app.post('/log', { schema: { tags, body: LogFoodBody, response: { 200: NutritionDay } } }, async (req) => {
    const auth = authOf(req);
    const { owners } = await foodOwners(app.db, auth);
    const food = await app.db.food.findFirst({ where: { id: req.body.foodId, ...ownersWhere(owners) } });
    if (!food) throw new AppError(400, 'FOOD_NOT_AVAILABLE', 'Food not available');
    const locale = await localeOf(auth.userId);
    const m = macrosOf(food, req.body.amount);
    await app.db.foodLogEntry.create({
      data: {
        clientId: auth.userId,
        date: dateToDb(req.body.date),
        mealName: req.body.mealName,
        foodId: food.id,
        name: (locale === 'sr' && food.nameSr) || food.nameEn,
        amount: req.body.amount,
        unit: food.unit,
        ...m,
      },
    });
    return buildDay(app.db, auth.userId, req.body.date, auth.userId);
  });

  app.post(
    '/log/from-plan',
    {
      schema: {
        tags,
        summary: 'Obrok iz plana jednim dodirom; ponovni dodir iste opcije poništava unos',
        body: LogFromPlanBody,
        response: { 200: NutritionDay },
      },
    },
    async (req) => {
      const { userId } = authOf(req);
      const b = req.body;
      const plan = await app.db.mealPlan.findFirst({ where: { id: b.planId, clientId: userId } });
      if (!plan) throw notFound('Meal plan not found');
      const variants = plan.variants as unknown as StoredVariant[];
      const meal = variants.find((v) => v.key === b.variantKey)?.meals.find((m) => m.key === b.mealKey);
      const option = meal?.options.find((o) => o.key === b.optionKey);
      if (!meal || !option) throw notFound('Meal not found');

      const prefix = `${plan.id}:${meal.key}:`;
      const existing = await app.db.foodLogEntry.findMany({
        where: { clientId: userId, date: dateToDb(b.date), planMealKey: { startsWith: prefix } },
        select: { id: true, planMealKey: true },
      });
      const sameOption = existing.some((e) => e.planMealKey === mealKeyOf(plan.id, meal.key, option.key));
      const foods = await loadFoods(
        app.db,
        option.items.map((i) => i.foodId),
      );
      const locale = await localeOf(userId);
      await app.db.$transaction(async (tx) => {
        await tx.foodLogEntry.deleteMany({ where: { id: { in: existing.map((e) => e.id) } } });
        if (sameOption) return;
        await tx.foodLogEntry.createMany({
          data: option.items.flatMap((i) => {
            const f = foods.get(i.foodId);
            if (!f) return [];
            return [
              {
                clientId: userId,
                date: dateToDb(b.date),
                mealName: meal.name,
                foodId: f.id,
                name: (locale === 'sr' && f.nameSr) || f.nameEn,
                amount: i.amount,
                unit: f.unit,
                ...macrosOf(f, i.amount),
                planMealKey: mealKeyOf(plan.id, meal.key, option.key),
              },
            ];
          }),
        });
      });
      return buildDay(app.db, userId, b.date, userId, b.variantKey);
    },
  );

  app.patch(
    '/log/:id',
    { schema: { tags, params: IdParams, body: UpdateLogEntryBody, response: { 200: NutritionDay } } },
    async (req) => {
      const { userId } = authOf(req);
      const e = await app.db.foodLogEntry.findFirst({ where: { id: req.params.id, clientId: userId } });
      if (!e) throw notFound('Entry not found');
      const k = req.body.amount / e.amount;
      await app.db.foodLogEntry.update({
        where: { id: e.id },
        data: {
          amount: req.body.amount,
          kcal: e.kcal * k,
          protein: e.protein * k,
          carbs: e.carbs * k,
          fat: e.fat * k,
        },
      });
      return buildDay(app.db, userId, e.date.toISOString().slice(0, 10), userId);
    },
  );

  app.delete(
    '/log/:id',
    { schema: { tags, params: IdParams, response: { 200: NutritionDay } } },
    async (req) => {
      const { userId } = authOf(req);
      const e = await app.db.foodLogEntry.findFirst({ where: { id: req.params.id, clientId: userId } });
      if (!e) throw notFound('Entry not found');
      await app.db.foodLogEntry.delete({ where: { id: e.id } });
      return buildDay(app.db, userId, e.date.toISOString().slice(0, 10), userId);
    },
  );

  app.post(
    '/log/copy-day',
    { schema: { tags, summary: '"Kopiraj juče"', body: CopyDayBody, response: { 200: NutritionDay } } },
    async (req) => {
      const { userId } = authOf(req);
      const source = await app.db.foodLogEntry.findMany({
        where: { clientId: userId, date: dateToDb(req.body.from) },
      });
      if (source.length) {
        await app.db.foodLogEntry.createMany({
          data: source.map(({ id: _id, createdAt: _c, date: _d, ...e }) => ({
            ...e,
            date: dateToDb(req.body.to),
          })),
        });
      }
      return buildDay(app.db, userId, req.body.to, userId);
    },
  );

  app.put('/water', { schema: { tags, body: WaterBody, response: { 200: Ok } } }, async (req) => {
    const { userId } = authOf(req);
    const date = dateToDb(req.body.date);
    await app.db.waterLog.upsert({
      where: { clientId_date: { clientId: userId, date } },
      create: { clientId: userId, date, ml: req.body.ml },
      update: { ml: req.body.ml },
    });
    return { ok: true as const };
  });

  app.put(
    '/goal',
    {
      schema: {
        tags,
        summary: 'Bez clientId: sopstveni cilj (klijent ili trener); trener sa clientId: cilj trenera (P14)',
        body: GoalBody,
        response: { 200: Ok },
      },
    },
    async (req) => {
      const { userId, role } = authOf(req);
      const { clientId: target, ...g } = req.body;
      const clientId = await clientFor(userId, role, target);
      const tz = (
        await app.db.user.findUniqueOrThrow({ where: { id: clientId }, select: { timezone: true } })
      ).timezone;
      await app.db.macroGoal.create({
        data: {
          ...g,
          clientId,
          // Trener za klijenta → cilj trenera; svako za sebe (i trener) → sopstveni.
          source: clientId === userId ? 'SELF' : 'COACH',
          validFrom: dateToDb(localDate(new Date(), tz)),
          createdById: userId,
        },
      });
      return { ok: true as const };
    },
  );

  app.put(
    '/reminder',
    {
      schema: {
        tags,
        summary: 'Jutarnji podsetnik (HH:mm ili null)',
        body: ReminderBody,
        response: { 200: Ok },
      },
    },
    async (req) => {
      const { userId, role } = authOf(req);
      clientOnly(role);
      await app.db.clientProfile.upsert({
        where: { userId },
        create: { userId, nutritionReminderTime: req.body.time },
        update: { nutritionReminderTime: req.body.time },
      });
      return { ok: true as const };
    },
  );
};
