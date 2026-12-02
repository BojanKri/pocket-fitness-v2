import { randomBytes } from 'node:crypto';
import type { z } from 'zod';
import type { Macros, MacroTargets, PlanVariant, SaveMealPlanBody, VariantKind } from '@pf/contracts';
import type { Db, Prisma } from '../../db.js';
import { AppError } from '../../lib/errors.js';
import { ownersWhere } from './foods.js';

export interface StoredItem {
  foodId: string;
  amount: number;
}
export interface StoredOption {
  key: string;
  name: string | null;
  items: StoredItem[];
}
export interface StoredMeal {
  key: string;
  name: string;
  time: string | null;
  options: StoredOption[];
}
export interface StoredVariant {
  key: string;
  name: string;
  kind: VariantKind;
  targets: MacroTargets | null;
  meals: StoredMeal[];
}

type FoodRow = Prisma.FoodGetPayload<object>;
export const newKey = () => randomBytes(6).toString('base64url');

export const ZERO: Macros = { kcal: 0, protein: 0, carbs: 0, fat: 0 };
const r1 = (n: number) => Math.round(n * 10) / 10;
export const roundMacros = (m: Macros): Macros => ({
  kcal: Math.round(m.kcal),
  protein: r1(m.protein),
  carbs: r1(m.carbs),
  fat: r1(m.fat),
});
export const addMacros = (a: Macros, b: Macros): Macros => ({
  kcal: a.kcal + b.kcal,
  protein: a.protein + b.protein,
  carbs: a.carbs + b.carbs,
  fat: a.fat + b.fat,
});
/** Vrednosti namirnice su na 100 g/ml. */
export const macrosOf = (f: Pick<FoodRow, 'kcal' | 'protein' | 'carbs' | 'fat'>, amount: number): Macros => ({
  kcal: (f.kcal * amount) / 100,
  protein: (f.protein * amount) / 100,
  carbs: (f.carbs * amount) / 100,
  fat: (f.fat * amount) / 100,
});

/** Ulazni plan → sačuvani oblik sa jedinstvenim ključevima (postojeći ključevi se zadržavaju). */
export function normalizePlan(body: z.output<typeof SaveMealPlanBody>): StoredVariant[] {
  const used = new Set<string>();
  const k = (given?: string) => {
    const key = given && !used.has(given) ? given : newKey();
    used.add(key);
    return key;
  };
  return body.variants.map((v) => ({
    key: k(v.key),
    name: v.name,
    kind: v.kind,
    targets: v.targets,
    meals: v.meals.map((m) => ({
      key: k(m.key),
      name: m.name,
      time: m.time,
      options: m.options.map((o) => ({ key: k(o.key), name: o.name, items: o.items })),
    })),
  }));
}

export const planFoodIds = (variants: StoredVariant[]) => [
  ...new Set(
    variants.flatMap((v) => v.meals.flatMap((m) => m.options.flatMap((o) => o.items.map((i) => i.foodId)))),
  ),
];

/** Namirnice u planu: zajednička baza, trenerova ili klijentova lična. */
export async function assertFoodsAvailable(db: Db, ids: string[], owners: string[]) {
  if (!ids.length) return;
  const n = await db.food.count({ where: { id: { in: ids }, ...ownersWhere([null, ...owners]) } });
  if (n !== ids.length) throw new AppError(400, 'FOOD_NOT_AVAILABLE', 'Some foods are not available');
}

export async function loadFoods(db: Db, ids: string[]) {
  const rows = ids.length ? await db.food.findMany({ where: { id: { in: ids } } }) : [];
  return new Map(rows.map((f) => [f.id, f]));
}

const foodRef = (f: FoodRow) => ({
  id: f.id,
  nameEn: f.nameEn,
  nameSr: f.nameSr,
  unit: f.unit,
  servingName: f.servingName,
  servingSize: f.servingSize,
});

export function resolveItems(items: StoredItem[], foods: Map<string, FoodRow>) {
  const out = items
    .map((i) => {
      const f = foods.get(i.foodId);
      return f ? { food: foodRef(f), amount: i.amount, macros: roundMacros(macrosOf(f, i.amount)) } : null;
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);
  return { items: out, macros: roundMacros(out.reduce((s, i) => addMacros(s, i.macros), ZERO)) };
}

export function resolveVariants(variants: StoredVariant[], foods: Map<string, FoodRow>): PlanVariant[] {
  return variants.map((v) => {
    const meals = v.meals.map((m) => ({
      key: m.key,
      name: m.name,
      time: m.time,
      options: m.options.map((o) => ({ key: o.key, name: o.name, ...resolveItems(o.items, foods) })),
    }));
    const totals = roundMacros(
      meals.reduce((s, m) => (m.options[0] ? addMacros(s, m.options[0].macros) : s), ZERO),
    );
    return { key: v.key, name: v.name, kind: v.kind, targets: v.targets, totals, meals };
  });
}
