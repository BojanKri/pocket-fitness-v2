import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { CreateMealPlanBody, Food, MealPlan, NutritionDay } from '@pf/contracts';
import { addDaysToDate, localDate } from '../src/lib/tz.js';
import { runNutritionJobs } from '../src/modules/nutrition/jobs.js';
import {
  closeTestApp,
  createTestApp,
  makeAdmin,
  makeApprovedCoach,
  makeLinkedClient,
  register,
  resetDb,
  type Session,
  type TestCtx,
} from './helpers.js';

let ctx: TestCtx;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(() => closeTestApp(ctx));
beforeEach(() => resetDb(ctx.db));

const TZ = 'Europe/Belgrade';
const today = () => localDate(new Date(), TZ);
const call = (
  method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE',
  url: string,
  s: Session,
  payload?: object,
) => ctx.app.inject({ method, url, headers: s.auth, ...(payload ? { payload } : {}) });
const day = async (s: Session, q = '') =>
  (await call('GET', `/api/nutrition/day?date=${today()}${q}`, s)).json() as NutritionDay;

async function food(s: Session, nameEn: string, kcal: number, extra: Record<string, unknown> = {}) {
  const r = await call('POST', '/api/foods', s, { nameEn, kcal, protein: 10, carbs: 20, fat: 5, ...extra });
  expect(r.statusCode, r.body).toBe(201);
  return r.json() as Food;
}

async function setup() {
  const admin = await makeAdmin(ctx);
  const coach = await makeApprovedCoach(ctx, 'Marko');
  const mina = await makeLinkedClient(ctx, coach, 'Mina');
  const oats = await food(admin, 'Oats', 400, { nameSr: 'Ovsene pahuljice', shared: true });
  const chicken = await food(admin, 'Chicken', 100, { protein: 22, carbs: 0, fat: 2, shared: true });
  const shake = await food(coach, 'Coach shake', 200);
  const plan = (over: Partial<CreateMealPlanBody> = {}): CreateMealPlanBody => ({
    clientId: mina.user.id,
    name: 'Plan A',
    variants: [
      {
        name: 'Trening dan',
        kind: 'TRAINING',
        targets: { kcal: 2200, protein: 160, carbs: 240, fat: 70 },
        meals: [
          {
            name: 'Doručak',
            time: '08:00',
            options: [
              { name: 'Ovsena', items: [{ foodId: oats.id, amount: 100 }] },
              { name: 'Šejk', items: [{ foodId: shake.id, amount: 50 }] },
            ],
          },
          { name: 'Ručak', options: [{ items: [{ foodId: chicken.id, amount: 200 }] }] },
        ],
      },
      {
        name: 'Dan odmora',
        kind: 'REST',
        targets: { kcal: 1800, protein: 140, carbs: 160, fat: 60 },
        meals: [{ name: 'Doručak', options: [{ items: [{ foodId: oats.id, amount: 60 }] }] }],
      },
    ],
    ...over,
  });
  return { admin, coach, mina, oats, chicken, shake, plan };
}

describe('namirnice (P12)', () => {
  it('klijent: zajednička + trenerova + lična; trener: zajednička + svoja (+ klijentova uz clientId); usvajanje', async () => {
    const { coach, mina } = await setup();
    const other = await makeApprovedCoach(ctx, 'Drugi');
    await food(other, 'Other secret', 100);
    const granola = await food(mina, 'Granola', 450);

    const names = (items: Food[]) => items.map((f) => f.nameEn).sort();
    expect(names((await call('GET', '/api/foods', mina)).json().items)).toEqual([
      'Chicken',
      'Coach shake',
      'Granola',
      'Oats',
    ]);
    const forClient = (await call('GET', '/api/foods', mina)).json().items as Food[];
    expect(forClient.find((f) => f.nameEn === 'Coach shake')).toMatchObject({
      source: 'COACH',
      editable: false,
    });
    expect(forClient.find((f) => f.nameEn === 'Granola')).toMatchObject({ source: 'MINE', editable: true });
    expect(names((await call('GET', '/api/foods', coach)).json().items)).toEqual([
      'Chicken',
      'Coach shake',
      'Oats',
    ]);
    expect(names((await call('GET', `/api/foods?clientId=${mina.user.id}`, coach)).json().items)).toContain(
      'Granola',
    );
    expect(names((await call('GET', '/api/foods?q=ovsene', mina)).json().items)).toEqual(['Oats']);
    expect((await call('GET', `/api/foods/${granola.id}`, mina)).json()).toMatchObject({
      nameEn: 'Granola',
      editable: true,
    });
    expect((await call('GET', `/api/foods/${granola.id}`, other)).statusCode).toBe(404);

    const adopted = await call('POST', `/api/foods/${granola.id}/adopt`, coach);
    expect(adopted.json()).toMatchObject({ nameEn: 'Granola', source: 'MINE', editable: true });
    expect((await call('POST', `/api/foods/${granola.id}/adopt`, other)).statusCode).toBe(404);
  });

  it('zajedničke menja samo admin; klijent ne može da menja trenerove', async () => {
    const { coach, mina, oats, shake } = await setup();
    expect((await call('PATCH', `/api/foods/${oats.id}`, coach, { kcal: 1 })).statusCode).toBe(403);
    expect((await call('PATCH', `/api/foods/${shake.id}`, mina, { kcal: 1 })).statusCode).toBe(403);
    expect(
      (
        await call('POST', '/api/foods', coach, {
          nameEn: 'X',
          kcal: 1,
          protein: 0,
          carbs: 0,
          fat: 0,
          shared: true,
        })
      ).statusCode,
    ).toBe(403);
  });
});

describe('plan ishrane (P11)', () => {
  it('trener pravi plan: makroi se računaju, klijent obavešten, samo jedan aktivan', async () => {
    const { coach, mina, plan } = await setup();
    const r = await call('POST', '/api/meal-plans', coach, plan());
    expect(r.statusCode, r.body).toBe(201);
    const p = r.json() as MealPlan;
    expect(p).toMatchObject({ status: 'ACTIVE', editable: true, client: { name: 'Mina' } });
    const v = p.variants[0]!;
    expect(v.meals[0]!.options.map((o) => o.macros.kcal)).toEqual([400, 100]);
    expect(v.totals.kcal).toBe(600); // prva opcija doručka (400) + ručak (200)
    expect(v.meals[0]!.key).toMatch(/^[\w-]{8}$/);
    expect((await call('GET', '/api/notifications', mina)).json().items[0]).toMatchObject({
      type: 'MEAL_PLAN_ASSIGNED',
      data: { planName: 'Plan A' },
    });

    const second = (
      await call('POST', '/api/meal-plans', coach, plan({ name: 'Plan B' }))
    ).json() as MealPlan;
    const list = (await call('GET', '/api/meal-plans', mina)).json().items as {
      name: string;
      status: string;
    }[];
    expect(list.find((x) => x.name === 'Plan A')!.status).toBe('ARCHIVED');
    expect(list.find((x) => x.name === 'Plan B')!.status).toBe('ACTIVE');
    await call('POST', `/api/meal-plans/${p.id}/activate`, coach);
    expect(((await call('GET', `/api/meal-plans/${second.id}`, coach)).json() as MealPlan).status).toBe(
      'ARCHIVED',
    );
  });

  it('izmena čuva ključeve; klijent ne menja; tuđ trener ne vidi; tuđe namirnice nisu dozvoljene', async () => {
    const { coach, mina, plan } = await setup();
    const other = await makeApprovedCoach(ctx, 'Drugi');
    const foreign = await food(other, 'Foreign', 100);
    const p = (await call('POST', '/api/meal-plans', coach, plan())).json() as MealPlan;
    const keyBefore = p.variants[0]!.meals[0]!.key;
    const body = plan();
    body.variants[0]!.key = p.variants[0]!.key;
    body.variants[0]!.meals[0]!.key = keyBefore;
    const put = await call('PUT', `/api/meal-plans/${p.id}`, coach, {
      name: 'Plan A2',
      variants: body.variants,
    });
    expect(put.json().variants[0].meals[0].key).toBe(keyBefore);
    expect(
      (await call('PUT', `/api/meal-plans/${p.id}`, mina, { name: 'x', variants: body.variants })).statusCode,
    ).toBe(403);
    expect((await call('GET', `/api/meal-plans/${p.id}`, other)).statusCode).toBe(404);
    const bad = plan();
    bad.variants[0]!.meals[0]!.options[0]!.items[0]!.foodId = foreign.id;
    const r = await call('POST', '/api/meal-plans', coach, bad);
    expect(r.json().error.code).toBe('FOOD_NOT_AVAILABLE');
  });

  it('komentari na planu stižu drugoj strani', async () => {
    const { coach, mina, plan } = await setup();
    const p = (await call('POST', '/api/meal-plans', coach, plan())).json() as MealPlan;
    const c = await call('POST', `/api/meal-plans/${p.id}/comments`, mina, { body: 'Može li bez laktoze?' });
    expect(c.json().comments[0]).toMatchObject({ mine: true, body: 'Može li bez laktoze?' });
    expect((await call('GET', '/api/notifications', coach)).json().items[0]).toMatchObject({
      type: 'MEAL_PLAN_COMMENT',
      data: { authorName: 'Mina' },
    });
  });
});

describe('dan ishrane i dnevnik', () => {
  it('varijanta po kalendaru: trening danas → Trening dan, inače Dan odmora; cilj iz plana', async () => {
    const { coach, mina, plan } = await setup();
    await call('POST', '/api/meal-plans', coach, plan());
    let d = await day(mina);
    expect(d.variants.map((v) => v.name)).toEqual(['Trening dan', 'Dan odmora']);
    expect(d.variants.find((v) => v.key === d.variantKey)!.kind).toBe('REST');
    expect(d.goal).toMatchObject({ kcal: 1800, source: 'PLAN' });

    await call('POST', '/api/sessions', coach, {
      clientIds: [mina.user.id],
      type: 'SELF_GUIDED',
      date: today(),
    });
    d = await day(mina);
    expect(d).toMatchObject({ hasTraining: true, goal: { kcal: 2200, source: 'PLAN' } });
    expect(d.meals.map((m) => m.name)).toEqual(['Doručak', 'Ručak']);
  });

  it('cilj: trenerov ima prednost nad planom; bez plana – sopstveni cilj klijenta', async () => {
    const { coach, mina, plan } = await setup();
    const loner = await register(ctx.app, { role: 'CLIENT' });
    await call('PUT', '/api/nutrition/goal', loner, { kcal: 2500, protein: 180, carbs: 250, fat: 80 });
    expect((await day(loner)).goal).toMatchObject({ kcal: 2500, source: 'SELF' });

    await call('POST', '/api/meal-plans', coach, plan());
    await call('PUT', '/api/nutrition/goal', coach, {
      clientId: mina.user.id,
      kcal: 2000,
      protein: 150,
      carbs: 200,
      fat: 60,
    });
    expect((await day(mina)).goal).toMatchObject({ kcal: 2000, source: 'COACH' });
  });

  it('obrok iz plana jednim dodirom; isti dodir poništava, druga opcija zamenjuje', async () => {
    const { coach, mina, plan } = await setup();
    const p = (await call('POST', '/api/meal-plans', coach, plan())).json() as MealPlan;
    const v = p.variants[0]!;
    const meal = v.meals[0]!;
    const tap = (optionKey: string) =>
      call('POST', '/api/nutrition/log/from-plan', mina, {
        date: today(),
        planId: p.id,
        variantKey: v.key,
        mealKey: meal.key,
        optionKey,
      });

    let d = (await tap(meal.options[0]!.key)).json() as NutritionDay;
    expect(d.totals.kcal).toBe(400);
    expect(d.meals[0]!.loggedOptionKey).toBe(meal.options[0]!.key);
    expect(d.entries[0]).toMatchObject({ mealName: 'Doručak', name: 'Oats', amount: 100 });

    d = (await tap(meal.options[1]!.key)).json();
    expect(d.totals.kcal).toBe(100);
    expect(d.meals[0]!.loggedOptionKey).toBe(meal.options[1]!.key);

    d = (await tap(meal.options[1]!.key)).json();
    expect(d.entries).toHaveLength(0);
    expect(d.meals[0]!.loggedOptionKey).toBeNull();
  });

  it('ručni unos, izmena količine, brisanje, kopiraj juče, voda; trener samo gleda', async () => {
    const { coach, mina, oats } = await setup();
    await ctx.db.user.update({ where: { id: mina.user.id }, data: { locale: 'sr' } });
    const yesterday = addDaysToDate(today(), -1);
    let d = (
      await call('POST', '/api/nutrition/log', mina, {
        date: yesterday,
        mealName: 'Doručak',
        foodId: oats.id,
        amount: 50,
      })
    ).json() as NutritionDay;
    expect(d.entries[0]).toMatchObject({ name: 'Ovsene pahuljice', macros: { kcal: 200 } });
    d = (await call('PATCH', `/api/nutrition/log/${d.entries[0]!.id}`, mina, { amount: 100 })).json();
    expect(d.totals).toMatchObject({ kcal: 400, protein: 10 });

    d = (await call('POST', '/api/nutrition/log/copy-day', mina, { from: yesterday, to: today() })).json();
    expect(d).toMatchObject({ date: today(), totals: { kcal: 400 } });
    await call('PUT', '/api/nutrition/water', mina, { date: today(), ml: 750 });
    expect((await day(mina)).waterMl).toBe(750);

    const asCoach = await day(coach, `&clientId=${mina.user.id}`);
    expect(asCoach).toMatchObject({ editable: false, totals: { kcal: 400 } });
    // Trenerov upis ide u njegov dnevnik – klijentov ne dira ni preko clientId-a.
    await call('POST', '/api/nutrition/log', coach, {
      clientId: mina.user.id,
      date: today(),
      mealName: 'X',
      foodId: oats.id,
      amount: 10,
    });
    expect((await day(mina)).totals.kcal).toBe(400);
    for (const r of [
      await call('PATCH', `/api/nutrition/log/${d.entries[0]!.id}`, coach, { amount: 1 }),
      await call('DELETE', `/api/nutrition/log/${d.entries[0]!.id}`, coach),
    ])
      expect(r.statusCode).toBe(404);
    expect(
      (await call('DELETE', `/api/nutrition/log/${d.entries[0]!.id}`, mina)).json().entries,
    ).toHaveLength(0);
  });

  it('trener vodi svoju ishranu: dnevnik, voda, sopstveni cilj; klijent to ne vidi', async () => {
    const { coach, mina, oats, shake } = await setup();
    let d = (
      await call('POST', '/api/nutrition/log', coach, {
        date: today(),
        mealName: 'Doručak',
        foodId: shake.id,
        amount: 50,
      })
    ).json() as NutritionDay;
    expect(d).toMatchObject({ editable: true, plan: null, totals: { kcal: 100 } });
    d = (await call('PATCH', `/api/nutrition/log/${d.entries[0]!.id}`, coach, { amount: 100 })).json();
    expect(d.totals.kcal).toBe(200);
    await call('POST', '/api/nutrition/log', coach, {
      date: today(),
      mealName: 'Ručak',
      foodId: oats.id,
      amount: 100,
    });
    expect((await call('PUT', '/api/nutrition/water', coach, { date: today(), ml: 500 })).statusCode).toBe(
      200,
    );
    expect(
      (await call('PUT', '/api/nutrition/goal', coach, { kcal: 2600, protein: 190, carbs: 280, fat: 80 }))
        .statusCode,
    ).toBe(200);
    expect(await day(coach)).toMatchObject({
      editable: true,
      totals: { kcal: 600 },
      waterMl: 500,
      goal: { kcal: 2600, source: 'SELF' },
      reminderTime: null,
    });

    // Klijentkinja ne vidi trenerov dan, a trenerov cilj za sebe nije cilj za nju.
    expect(await day(mina, `&clientId=${coach.user.id}`)).toMatchObject({ totals: { kcal: 0 }, goal: null });
    // Kopiraj juče radi i treneru; podsetnik ostaje samo klijentima.
    const tomorrow = addDaysToDate(today(), 1);
    d = (await call('POST', '/api/nutrition/log/copy-day', coach, { from: today(), to: tomorrow })).json();
    expect(d).toMatchObject({ date: tomorrow, totals: { kcal: 600 } });
    expect((await call('PUT', '/api/nutrition/reminder', coach, { time: '07:00' })).statusCode).toBe(403);
  });

  it('šabloni obroka (trener)', async () => {
    const { coach, oats, chicken } = await setup();
    const t = await call('POST', '/api/meal-templates', coach, {
      name: 'Ovsena',
      items: [
        { foodId: oats.id, amount: 80 },
        { foodId: chicken.id, amount: 100 },
      ],
    });
    expect(t.json()).toMatchObject({ name: 'Ovsena', macros: { kcal: 420 } });
    expect((await call('GET', '/api/meal-templates', coach)).json().items).toHaveLength(1);
    expect((await call('DELETE', `/api/meal-templates/${t.json().id}`, coach)).statusCode).toBe(200);
  });
});

describe('jutarnji podsetnik', () => {
  it('šalje se jednom dnevno, samo uz aktivan plan, posle zadatog vremena', async () => {
    const { coach, mina, plan } = await setup();
    const at = (hhmm: string) => new Date(`${today()}T${hhmm}:00+01:00`);
    expect((await runNutritionJobs(ctx.db, at('07:05'))).sent).toBe(0); // još nema plana
    await call('POST', '/api/meal-plans', coach, plan());
    expect((await runNutritionJobs(ctx.db, at('06:55'))).sent).toBe(0);
    expect((await runNutritionJobs(ctx.db, at('07:05'))).sent).toBe(1);
    expect((await runNutritionJobs(ctx.db, at('08:00'))).sent).toBe(0);
    expect((await call('GET', '/api/notifications', mina)).json().items[0].type).toBe('NUTRITION_REMINDER');

    await call('PUT', '/api/nutrition/reminder', mina, { time: null });
    await ctx.db.clientProfile.update({
      where: { userId: mina.user.id },
      data: { nutritionReminderSentOn: null },
    });
    expect((await runNutritionJobs(ctx.db, at('07:05'))).sent).toBe(0);
  });
});
