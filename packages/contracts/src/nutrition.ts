import { z } from 'zod';
import { DateOnly } from './common.js';
import { Comment } from './sessions.js';

export const FoodUnit = z.enum(['G', 'ML']);
export type FoodUnit = z.infer<typeof FoodUnit>;

/** SHARED = zajednička baza; COACH = trenerova (klijent samo čita); MINE = moja (trener ili klijent). */
export const FoodSource = z.enum(['SHARED', 'COACH', 'MINE']);
export type FoodSource = z.infer<typeof FoodSource>;

export const Macros = z.object({
  kcal: z.number(),
  protein: z.number(),
  carbs: z.number(),
  fat: z.number(),
});
export type Macros = z.infer<typeof Macros>;

/** Ciljevi su celi brojevi (kcal, g). */
export const MacroTargets = z.object({
  kcal: z.number().int().min(500).max(10000),
  protein: z.number().int().min(0).max(600),
  carbs: z.number().int().min(0).max(1500),
  fat: z.number().int().min(0).max(500),
});
export type MacroTargets = z.infer<typeof MacroTargets>;

// ---------- Namirnice ----------

export const Food = z.object({
  id: z.uuid(),
  nameEn: z.string(),
  nameSr: z.string().nullable(),
  brand: z.string().nullable(),
  /** Vrednosti na 100 g ili 100 ml. */
  unit: FoodUnit,
  kcal: z.number(),
  protein: z.number(),
  carbs: z.number(),
  fat: z.number(),
  fiber: z.number().nullable(),
  servingName: z.string().nullable(),
  servingSize: z.number().nullable(),
  source: FoodSource,
  editable: z.boolean(),
  archived: z.boolean(),
});
export type Food = z.infer<typeof Food>;

export const FoodList = z.object({ items: z.array(Food) });
export type FoodList = z.infer<typeof FoodList>;

export const FoodListQuery = z.object({
  q: z.string().trim().max(80).optional(),
  source: FoodSource.optional(),
  /** Trener: i lične namirnice ovog klijenta (za "usvoji"). */
  clientId: z.uuid().optional(),
});
export type FoodListQuery = z.input<typeof FoodListQuery>;

const per100 = z.number().min(0).max(1000);
const foodFields = {
  nameEn: z.string().trim().min(1).max(80),
  nameSr: z.string().trim().max(80).nullable(),
  brand: z.string().trim().max(60).nullable(),
  unit: FoodUnit,
  kcal: z.number().min(0).max(1000),
  protein: per100,
  carbs: per100,
  fat: per100,
  fiber: per100.nullable(),
  servingName: z.string().trim().max(40).nullable(),
  servingSize: z.number().min(1).max(2000).nullable(),
};

export const CreateFoodBody = z.object({
  ...foodFields,
  nameSr: foodFields.nameSr.default(null),
  brand: foodFields.brand.default(null),
  unit: foodFields.unit.default('G'),
  fiber: foodFields.fiber.default(null),
  servingName: foodFields.servingName.default(null),
  servingSize: foodFields.servingSize.default(null),
  /** Samo admin: zajednička baza. */
  shared: z.boolean().default(false),
});
export type CreateFoodBody = z.input<typeof CreateFoodBody>;

export const UpdateFoodBody = z.object(foodFields).partial();
export type UpdateFoodBody = z.input<typeof UpdateFoodBody>;

// ---------- Plan ishrane (P11) ----------

export const VariantKind = z.enum(['ANY', 'TRAINING', 'REST']);
export type VariantKind = z.infer<typeof VariantKind>;

const Key = z.string().min(1).max(40);
const Amount = z.number().min(1).max(5000);

export const PlanItemInput = z.object({ foodId: z.uuid(), amount: Amount });
export const PlanOptionInput = z.object({
  key: Key.optional(),
  name: z.string().trim().max(60).nullable().default(null),
  items: z.array(PlanItemInput).min(1).max(30),
});
export const PlanMealInput = z.object({
  key: Key.optional(),
  name: z.string().trim().min(1).max(40),
  time: z
    .string()
    .regex(/^\d{2}:\d{2}$/)
    .nullable()
    .default(null),
  /** 1..n alternativa; klijent bira jednu. */
  options: z.array(PlanOptionInput).min(1).max(6),
});
export const PlanVariantInput = z.object({
  key: Key.optional(),
  name: z.string().trim().min(1).max(40),
  /** Za predlog varijante po kalendaru: dan sa treningom / dan odmora. */
  kind: VariantKind.default('ANY'),
  targets: MacroTargets.nullable().default(null),
  meals: z.array(PlanMealInput).max(10),
});

export const SaveMealPlanBody = z.object({
  name: z.string().trim().min(1).max(80),
  notes: z.string().trim().max(2000).nullable().default(null),
  variants: z.array(PlanVariantInput).min(1).max(7),
});
export type SaveMealPlanBody = z.input<typeof SaveMealPlanBody>;

export const CreateMealPlanBody = SaveMealPlanBody.extend({ clientId: z.uuid() });
export type CreateMealPlanBody = z.input<typeof CreateMealPlanBody>;

const FoodRef = z.object({
  id: z.uuid(),
  nameEn: z.string(),
  nameSr: z.string().nullable(),
  unit: FoodUnit,
  servingName: z.string().nullable(),
  servingSize: z.number().nullable(),
});

export const PlanOption = z.object({
  key: z.string(),
  name: z.string().nullable(),
  items: z.array(z.object({ food: FoodRef, amount: z.number(), macros: Macros })),
  macros: Macros,
});
export type PlanOption = z.infer<typeof PlanOption>;

export const PlanMeal = z.object({
  key: z.string(),
  name: z.string(),
  time: z.string().nullable(),
  options: z.array(PlanOption),
});
export type PlanMeal = z.infer<typeof PlanMeal>;

export const PlanVariant = z.object({
  key: z.string(),
  name: z.string(),
  kind: VariantKind,
  targets: MacroTargets.nullable(),
  /** Zbir prvih opcija svih obroka. */
  totals: Macros,
  meals: z.array(PlanMeal),
});
export type PlanVariant = z.infer<typeof PlanVariant>;

export const MealPlanStatus = z.enum(['ACTIVE', 'ARCHIVED']);
export type MealPlanStatus = z.infer<typeof MealPlanStatus>;

const Person = z.object({ id: z.uuid(), name: z.string() });

export const MealPlan = z.object({
  id: z.uuid(),
  name: z.string(),
  notes: z.string().nullable(),
  status: MealPlanStatus,
  coach: Person,
  client: Person,
  updatedAt: z.iso.datetime(),
  variants: z.array(PlanVariant),
  comments: z.array(Comment),
  editable: z.boolean(),
});
export type MealPlan = z.infer<typeof MealPlan>;

export const MealPlanSummary = MealPlan.pick({
  id: true,
  name: true,
  status: true,
  client: true,
  updatedAt: true,
}).extend({
  variantCount: z.number().int(),
});
export type MealPlanSummary = z.infer<typeof MealPlanSummary>;
export const MealPlanList = z.object({ items: z.array(MealPlanSummary) });
export type MealPlanList = z.infer<typeof MealPlanList>;
export const MealPlanListQuery = z.object({ clientId: z.uuid().optional() });

// ---------- Šabloni obroka ----------

export const MealTemplate = z.object({
  id: z.uuid(),
  name: z.string(),
  items: z.array(z.object({ food: FoodRef, amount: z.number(), macros: Macros })),
  macros: Macros,
});
export type MealTemplate = z.infer<typeof MealTemplate>;
export const MealTemplateList = z.object({ items: z.array(MealTemplate) });
export const SaveMealTemplateBody = z.object({
  name: z.string().trim().min(1).max(60),
  items: z.array(PlanItemInput).min(1).max(30),
});
export type SaveMealTemplateBody = z.input<typeof SaveMealTemplateBody>;

// ---------- Dan ishrane (dnevnik + cilj + plan) ----------

export const GoalSourceOut = z.enum(['COACH', 'PLAN', 'SELF']);
export type GoalSourceOut = z.infer<typeof GoalSourceOut>;

export const FoodLogEntry = z.object({
  id: z.uuid(),
  mealName: z.string(),
  foodId: z.uuid().nullable(),
  name: z.string(),
  amount: z.number(),
  unit: FoodUnit,
  macros: Macros,
  planMealKey: z.string().nullable(),
  createdAt: z.iso.datetime(),
});
export type FoodLogEntry = z.infer<typeof FoodLogEntry>;

export const NutritionDay = z.object({
  date: DateOnly,
  goal: MacroTargets.extend({ source: GoalSourceOut }).nullable(),
  totals: Macros,
  waterMl: z.number().int(),
  plan: z.object({ id: z.uuid(), name: z.string() }).nullable(),
  /** Predložena (ili izabrana) varijanta: dan sa treningom → TRAINING, inače REST. */
  variantKey: z.string().nullable(),
  variants: z.array(z.object({ key: z.string(), name: z.string(), kind: VariantKind })),
  meals: z.array(PlanMeal.extend({ loggedOptionKey: z.string().nullable() })),
  entries: z.array(FoodLogEntry),
  hasTraining: z.boolean(),
  /** Vlasnik dana sme da menja dnevnik (klijent, ili trener svoj); trener dan klijenta samo gleda. */
  editable: z.boolean(),
  /** Jutarnji podsetnik klijenta (HH:mm) ili null. */
  reminderTime: z.string().nullable(),
});
export type NutritionDay = z.infer<typeof NutritionDay>;

export const NutritionDayQuery = z.object({
  date: DateOnly,
  clientId: z.uuid().optional(),
  variant: Key.optional(),
});
export type NutritionDayQuery = z.input<typeof NutritionDayQuery>;

export const LogFoodBody = z.object({
  date: DateOnly,
  mealName: z.string().trim().min(1).max(40),
  foodId: z.uuid(),
  amount: Amount,
});
export type LogFoodBody = z.input<typeof LogFoodBody>;

export const LogFromPlanBody = z.object({
  date: DateOnly,
  planId: z.uuid(),
  variantKey: Key,
  mealKey: Key,
  optionKey: Key,
});
export type LogFromPlanBody = z.input<typeof LogFromPlanBody>;

export const UpdateLogEntryBody = z.object({ amount: Amount });
export const CopyDayBody = z.object({ from: DateOnly, to: DateOnly });
export type CopyDayBody = z.input<typeof CopyDayBody>;
export const WaterBody = z.object({ date: DateOnly, ml: z.number().int().min(0).max(10000) });
export type WaterBody = z.input<typeof WaterBody>;

export const GoalBody = MacroTargets.extend({ clientId: z.uuid().optional() });
export type GoalBody = z.input<typeof GoalBody>;

export const ReminderBody = z.object({
  time: z
    .string()
    .regex(/^\d{2}:\d{2}$/)
    .nullable(),
});
export type ReminderBody = z.input<typeof ReminderBody>;
