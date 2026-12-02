// Lokalni podaci za razvoj. Idempotentno: može se pokretati više puta.
import { existsSync } from 'node:fs';
import { createDb } from '../src/db.js';
import { hashPassword } from '../src/lib/password.js';
import { addDays } from '../src/lib/time.js';
import { SHARED_EXERCISES } from './seed-data/exercises.js';
import { SHARED_FOODS } from './seed-data/foods.js';
import { addDaysToDate, dateToDb, localDate, startOfLocalDay } from '../src/lib/tz.js';
import { snapshotFromTemplate } from '../src/modules/sessions/service.js';
import { normalizeQuestions } from '../src/modules/checkins/service.js';

if (existsSync('.env')) process.loadEnvFile('.env');
const db = createDb(process.env.DATABASE_URL!);

const DEMO_PASSWORD = 'demo12345';

type Seed = {
  email: string;
  name: string;
  role: 'COACH' | 'CLIENT';
  password?: string;
  isAdmin?: boolean;
  coachStatus?: 'PENDING' | 'APPROVED';
  headline?: string;
  locale?: 'en' | 'sr';
};

async function upsertUser(s: Seed) {
  const passwordHash = await hashPassword(s.password ?? DEMO_PASSWORD);
  const user = await db.user.upsert({
    where: { email: s.email },
    update: {},
    create: {
      email: s.email,
      name: s.name,
      role: s.role,
      isAdmin: s.isAdmin ?? false,
      locale: s.locale ?? 'sr',
      passwordHash,
      ...(s.role === 'COACH'
        ? { coachProfile: { create: { status: s.coachStatus ?? 'APPROVED', headline: s.headline ?? null } } }
        : { clientProfile: { create: {} } }),
    },
  });
  return user;
}

async function link(coachId: string, clientId: string) {
  const active = await db.coachClient.findFirst({ where: { clientId, status: 'ACTIVE' } });
  if (!active) await db.coachClient.create({ data: { coachId, clientId } });
}

async function completeOnboarding(
  userId: string,
  data: Parameters<typeof db.clientProfile.update>[0]['data'],
) {
  await db.clientProfile.update({ where: { userId }, data: { ...data, onboardingCompletedAt: new Date() } });
}

const admin = await upsertUser({
  email: (process.env.SEED_ADMIN_EMAIL ?? 'admin@pocket.local').toLowerCase(),
  password: process.env.SEED_ADMIN_PASSWORD ?? 'admin12345',
  name: process.env.SEED_ADMIN_NAME ?? 'Admin',
  role: 'COACH',
  isAdmin: true,
  coachStatus: 'APPROVED',
  headline: 'Personalni trener',
});

const marko = await upsertUser({
  email: 'marko@pocket.local',
  name: 'Marko Ilić',
  role: 'COACH',
  headline: 'Personalni trener · Beograd',
});
await upsertUser({
  email: 'petar@pocket.local',
  name: 'Petar Jović',
  role: 'COACH',
  coachStatus: 'PENDING',
  headline: 'Kondicioni trener · Novi Sad',
});

const clients = await Promise.all(
  [
    ['mina@pocket.local', 'Mina Marković'],
    ['luka@pocket.local', 'Luka Petrović'],
    ['ana@pocket.local', 'Ana Savić'],
    ['jovan@pocket.local', 'Jovan Ristić'],
    ['ivana@pocket.local', 'Ivana Nikolić'],
    ['sara@pocket.local', 'Sara Kovač'],
  ].map(([email, name]) => upsertUser({ email: email!, name: name!, role: 'CLIENT' })),
);
const [mina, luka, ana, jovan, ivana] = clients;

for (const c of [mina!, luka!, ana!]) await link(marko.id, c.id);
for (const c of [jovan!, ivana!]) await link(admin.id, c.id);
// Sara nema trenera: vidi "Čeka se poziv trenera". Onboarding nije prošla.

await completeOnboarding(mina!.id, {
  birthDate: new Date('1996-04-12T00:00:00Z'),
  sex: 'FEMALE',
  heightCm: 168,
  startWeightKg: 64,
  goal: 'BUILD_MUSCLE',
  experience: 'INTERMEDIATE',
  allergies: 'Kikiriki',
});
await completeOnboarding(luka!.id, {
  sex: 'MALE',
  heightCm: 182,
  startWeightKg: 88,
  goal: 'LOSE_FAT',
  experience: 'BEGINNER',
});
await db.clientProfile.update({ where: { userId: ana!.id }, data: { onboardingSkippedAt: new Date() } });

if (!(await db.invite.findFirst({ where: { coachId: marko.id, status: 'PENDING' } }))) {
  await db.invite.create({
    data: { code: 'SARA2345', coachId: marko.id, forName: 'Sara', expiresAt: addDays(new Date(), 7) },
  });
}

// ---------- Biblioteka treninga (Faza 2) ----------
const existingShared = new Set(
  (await db.exercise.findMany({ where: { ownerId: null }, select: { name: true } })).map((e) => e.name),
);
const missing = SHARED_EXERCISES.filter(([name]) => !existingShared.has(name));
if (missing.length) {
  await db.exercise.createMany({
    data: missing.map(([name, muscles, pattern, equipment]) => ({ name, muscles, pattern, equipment })),
  });
}
const shared = new Map(
  (await db.exercise.findMany({ where: { ownerId: null }, select: { id: true, name: true } })).map((e) => [
    e.name,
    e.id,
  ]),
);
const ex = (name: string, prescription: string) => {
  const exerciseId = shared.get(name);
  if (!exerciseId) throw new Error(`Seed: nema zajedničke vežbe "${name}"`);
  return { exerciseId, prescription };
};
type DemoItem = { exerciseId: string; prescription: string }[];
const demo: {
  name: string;
  focuses: ('PUSH' | 'PULL' | 'LEGS' | 'UPPER' | 'LOWER')[];
  blocks: [string, DemoItem[]][];
}[] = [
  {
    name: 'Push A — snaga',
    focuses: ['PUSH', 'UPPER'],
    blocks: [
      ['Aktivacija', [[ex('Band Pull-Apart', '2 × 15')], [ex('Band External Rotation', '2 × 12')]]],
      [
        'Glavni deo',
        [
          [ex('Barbell Bench Press', '4 × 6 @ RPE 8 · odmor 2–3 min')],
          [ex('Incline Dumbbell Press', '3 × 10'), ex('Chest Dip', '3 × max')],
          [ex('Seated Dumbbell Shoulder Press', '3 × 8–10')],
        ],
      ],
      ['Završnica', [[ex('Triceps Pushdown', '2 × 15 · bez odmora')]]],
    ],
  },
  {
    name: 'Pull A',
    focuses: ['PULL', 'UPPER'],
    blocks: [
      ['Zagrevanje', [[ex('Face Pull', '2 × 15')]]],
      [
        'Glavni deo',
        [
          [ex('Pull-Up', '4 × 6–8')],
          [ex('Barbell Row', '4 × 8')],
          [ex('Seated Cable Row', '3 × 12'), ex('Hammer Curl', '3 × 12')],
        ],
      ],
    ],
  },
  {
    name: 'Noge — osnovni',
    focuses: ['LEGS', 'LOWER'],
    blocks: [
      ['Zagrevanje', [[ex('Bodyweight Squat', '2 × 15')], [ex('Glute Bridge', '2 × 12')]]],
      [
        'Glavni deo',
        [
          [ex('Back Squat', '5 × 5 · odmor 3 min')],
          [ex('Romanian Deadlift', '3 × 8')],
          [ex('Walking Lunge', '3 × 10 po nozi')],
        ],
      ],
      ['Završnica', [[ex('Standing Calf Raise', '3 × 15'), ex('Plank', '3 × 45 s')]]],
    ],
  },
];
if ((await db.workoutTemplate.count({ where: { ownerId: marko.id } })) === 0) {
  for (const w of demo) {
    await db.workoutTemplate.create({
      data: {
        ownerId: marko.id,
        name: w.name,
        focuses: w.focuses,
        blocks: {
          create: w.blocks.map(([title, items], bi) => ({
            position: bi,
            title,
            items: {
              create: items.map((exs, ii) => ({
                position: ii,
                exercises: { create: exs.map((e, ei) => ({ position: ei, ...e })) },
              })),
            },
          })),
        },
      },
    });
  }
}

// ---------- Ishrana (Faza 4) ----------
const existingFoods = new Set(
  (await db.food.findMany({ where: { ownerId: null }, select: { nameEn: true } })).map((f) => f.nameEn),
);
const newFoods = SHARED_FOODS.filter(([en]) => !existingFoods.has(en));
if (newFoods.length) {
  await db.food.createMany({
    data: newFoods.map(([nameEn, nameSr, kcal, protein, carbs, fat, fiber, extra]) => ({
      nameEn,
      nameSr,
      kcal,
      protein,
      carbs,
      fat,
      fiber,
      unit: extra?.ml ? ('ML' as const) : ('G' as const),
      servingName: extra?.serving?.[0] ?? null,
      servingSize: extra?.serving?.[1] ?? null,
    })),
  });
}
const foodId = new Map(
  (await db.food.findMany({ where: { ownerId: null }, select: { id: true, nameEn: true } })).map((f) => [
    f.nameEn,
    f.id,
  ]),
);
const it = (name: string, amount: number) => {
  const id = foodId.get(name);
  if (!id) throw new Error(`Seed: nema namirnice "${name}"`);
  return { foodId: id, amount };
};
if ((await db.mealPlan.count({ where: { clientId: mina!.id } })) === 0) {
  const k = () => Math.random().toString(36).slice(2, 10);
  const opt = (name: string | null, items: { foodId: string; amount: number }[]) => ({
    key: k(),
    name,
    items,
  });
  const breakfast = () => ({
    key: k(),
    name: 'Doručak',
    time: '08:00',
    options: [
      opt('Ovsena kaša', [it('Rolled oats', 80), it('Greek yogurt 2%', 180), it('Blueberries', 100)]),
      opt('Jaja i hleb', [it('Egg, whole', 165), it('Whole wheat bread', 70), it('Tomato', 100)]),
    ],
  });
  const snack = () => ({
    key: k(),
    name: 'Užina',
    time: '11:00',
    options: [opt(null, [it('Protein bar', 60), it('Apple', 150)])],
  });
  const lunch = (side: number) => ({
    key: k(),
    name: 'Ručak',
    time: '14:00',
    options: [
      opt('Piletina i pirinač', [
        it('Chicken breast, raw', 180),
        it('Basmati rice, cooked', side),
        it('Mixed salad', 150),
        it('Olive oil', 10),
      ]),
      opt('Losos i krompir', [it('Salmon, raw', 150), it('Potato, boiled', side + 50), it('Broccoli', 150)]),
      opt('Junetina i testenina', [
        it('Ground beef 5% fat, raw', 150),
        it('Pasta, cooked', side),
        it('Tomato passata', 100),
      ]),
    ],
  });
  const dinner = () => ({
    key: k(),
    name: 'Večera',
    time: '19:30',
    options: [
      opt(null, [it('Tuna in water, canned', 120), it('Mixed salad', 200), it('Whole wheat bread', 35)]),
    ],
  });
  const plan = await db.mealPlan.create({
    data: {
      coachId: marko.id,
      clientId: mina!.id,
      name: 'Plan – mišićna masa',
      notes: 'Pij 2,5 l vode dnevno. Užina može i pre treninga.',
      variants: [
        {
          key: k(),
          name: 'Trening dan',
          kind: 'TRAINING',
          targets: { kcal: 2100, protein: 150, carbs: 230, fat: 65 },
          meals: [breakfast(), snack(), lunch(220), dinner()],
        },
        {
          key: k(),
          name: 'Dan odmora',
          kind: 'REST',
          targets: { kcal: 1800, protein: 140, carbs: 170, fat: 60 },
          meals: [breakfast(), lunch(150), dinner()],
        },
      ],
    },
  });
  await db.notification.create({
    data: {
      userId: mina!.id,
      type: 'MEAL_PLAN_ASSIGNED',
      data: { planId: plan.id, planName: plan.name, coachName: marko.name },
    },
  });
  await db.food.create({
    data: {
      ownerId: mina!.id,
      nameEn: 'Homemade granola',
      nameSr: 'Domaća granola',
      kcal: 450,
      protein: 12,
      carbs: 55,
      fat: 19,
      fiber: 7,
    },
  });
}
if ((await db.macroGoal.count({ where: { clientId: luka!.id } })) === 0) {
  await db.macroGoal.create({
    data: {
      clientId: luka!.id,
      source: 'SELF',
      kcal: 2400,
      protein: 170,
      carbs: 250,
      fat: 75,
      validFrom: new Date('2026-01-01T00:00:00Z'),
      createdById: luka!.id,
    },
  });
}

// ---------- Sesije (Faza 3): nedelja oko današnjeg dana, zona Beograd ----------
if ((await db.trainingSession.count({ where: { coachId: marko.id } })) === 0) {
  const tz = 'Europe/Belgrade';
  const now = new Date();
  const today = localDate(now, tz);
  const templates = new Map(
    (
      await db.workoutTemplate.findMany({ where: { ownerId: marko.id }, select: { id: true, name: true } })
    ).map((t) => [t.name, t.id]),
  );
  const at = (dayOffset: number, hh: number, mm = 0) =>
    new Date(startOfLocalDay(addDaysToDate(today, dayOffset), tz).getTime() + (hh * 60 + mm) * 60_000);
  const plan: {
    client: { id: string };
    type: 'IN_PERSON' | 'ONLINE_LIVE' | 'SELF_GUIDED';
    day: number;
    start?: [number, number];
    min?: number;
    template?: string;
    title?: string;
    meetingUrl?: string;
  }[] = [
    { client: ana!, type: 'IN_PERSON', day: -1, start: [17, 0], min: 60, template: 'Noge — osnovni' },
    { client: ana!, type: 'IN_PERSON', day: 0, start: [7, 0], min: 60, template: 'Pull A' },
    { client: mina!, type: 'IN_PERSON', day: 0, start: [18, 0], min: 75, template: 'Push A — snaga' },
    { client: luka!, type: 'SELF_GUIDED', day: 0, title: 'Kardio 30 min' },
    {
      client: luka!,
      type: 'ONLINE_LIVE',
      day: 1,
      start: [9, 30],
      min: 60,
      template: 'Pull A',
      meetingUrl: 'https://meet.example.com/pocket-demo',
    },
    { client: mina!, type: 'SELF_GUIDED', day: 2, template: 'Noge — osnovni' },
    { client: ana!, type: 'IN_PERSON', day: 3, start: [17, 30], min: 60, template: 'Push A — snaga' },
  ];
  for (const p of plan) {
    const startAt = p.start ? at(p.day, p.start[0], p.start[1]) : null;
    const endAt = startAt ? new Date(startAt.getTime() + (p.min ?? 60) * 60_000) : null;
    const templateId = p.template ? templates.get(p.template) : undefined;
    // Jutarnji današnji termin je već prošao → završen (demo istorije).
    const done = p.day === 0 && endAt !== null && endAt < now;
    await db.trainingSession.create({
      data: {
        coachId: marko.id,
        clientId: p.client.id,
        type: p.type,
        status: done ? 'COMPLETED' : 'SCHEDULED',
        completedAt: done ? endAt : null,
        completedById: done ? marko.id : null,
        date: dateToDb(addDaysToDate(today, p.day)),
        startAt,
        endAt,
        title: p.title ?? null,
        meetingUrl: p.meetingUrl ?? null,
        workoutTemplateId: templateId ?? null,
        workout: templateId ? await snapshotFromTemplate(db, marko.id, templateId) : undefined,
      },
    });
  }
}

// ---------- Check-in (Faza 5): Markovi šabloni + Minina dnevna dodela sa nedelju dana istorije ----------
if ((await db.checkinTemplate.count({ where: { ownerId: marko.id } })) === 0) {
  const daily = normalizeQuestions([
    { type: 'SCALE', label: 'Kako ocenjuješ energiju danas?', required: true },
    { type: 'SCALE', label: 'Kvalitet sna', required: true },
    { type: 'NUMBER', label: 'Jutarnja težina', unit: 'kg', required: true },
    {
      type: 'SINGLE',
      label: 'Da li si se držao/la plana ishrane?',
      required: true,
      options: [{ label: 'Potpuno' }, { label: 'Uglavnom' }, { label: 'Ne baš' }],
    },
    { type: 'TEXT', label: 'Nešto što treba da znam?', required: false },
  ]);
  const weekly = normalizeQuestions([
    { type: 'NUMBER', label: 'Obim struka', unit: 'cm', required: true },
    {
      type: 'MULTI',
      label: 'Šta ti je bilo teško ove nedelje?',
      required: false,
      options: [{ label: 'Ishrana' }, { label: 'Treninzi' }, { label: 'San' }, { label: 'Stres' }],
    },
    { type: 'SCALE', label: 'Zadovoljstvo napretkom', required: true },
    { type: 'TEXT', label: 'Najveća pobeda ove nedelje', required: false },
  ]);
  const tDaily = await db.checkinTemplate.create({
    data: {
      ownerId: marko.id,
      name: 'Dnevni check-in',
      description: 'Kratko, svako jutro.',
      questions: daily,
    },
  });
  await db.checkinTemplate.create({
    data: { ownerId: marko.id, name: 'Nedeljni pregled', description: 'Nedeljom uveče.', questions: weekly },
  });

  const tz = 'Europe/Belgrade';
  const today = localDate(new Date(), tz);
  const a = await db.checkinAssignment.create({
    data: {
      coachId: marko.id,
      clientId: mina!.id,
      templateId: tDaily.id,
      name: tDaily.name,
      questions: daily,
      recurrence: 'DAILY',
      weekdays: [],
      startDate: dateToDb(addDaysToDate(today, -7)),
      generatedThrough: dateToDb(today),
    },
  });
  const [energy, sleep, weight, plan, note] = daily;
  // dan → [energija, san, težina, plan, poslato dan kasnije?]; -5 propušten, -1 i danas otvoreni.
  const history: Record<number, [number, number, number, number, boolean]> = {
    [-7]: [6, 7, 64.2, 1, false],
    [-6]: [7, 6, 64.0, 0, false],
    [-4]: [5, 5, 63.9, 2, false],
    [-3]: [7, 8, 63.7, 0, false],
    [-2]: [8, 8, 63.6, 0, true],
  };
  for (let d = -7; d <= 0; d++) {
    const h = history[d];
    const due = addDaysToDate(today, d);
    await db.checkinInstance.create({
      data: {
        assignmentId: a.id,
        clientId: mina!.id,
        dueDate: dateToDb(due),
        ...(h
          ? {
              questions: daily,
              answers: {
                [energy!.key]: h[0],
                [sleep!.key]: h[1],
                [weight!.key]: h[2],
                [plan!.key]: plan!.options[h[3]]!.key,
                [note!.key]: d === -3 ? 'Odličan trening nogu, malo me bole kolena.' : null,
              },
              submittedAt: startOfLocalDay(addDaysToDate(due, h[4] ? 1 : 0), tz),
              late: h[4],
              // Trener je video sve osim poslednjeg (demo "novi odgovor" na Danas).
              coachSeenAt: d < -2 ? new Date() : null,
            }
          : {}),
      },
    });
  }
}

// ---------- Faza 6: aktivnost i napomene (demo "traži pažnju" i profila klijenta) ----------
{
  const DAY = 86_400_000;
  const monthAgo = new Date(Date.now() - 30 * DAY);
  await db.coachClient.updateMany({
    where: { coachId: marko.id, status: 'ACTIVE', startedAt: { gt: monthAgo } },
    data: { startedAt: monthAgo },
  });
  await db.user.update({ where: { id: mina!.id }, data: { lastActiveAt: new Date() } });
  await db.user.update({ where: { id: luka!.id }, data: { lastActiveAt: new Date(Date.now() - DAY) } });
  await db.user.update({ where: { id: ana!.id }, data: { lastActiveAt: new Date(Date.now() - 4 * DAY) } });
  await db.coachClient.updateMany({
    where: { coachId: marko.id, clientId: mina!.id, coachNotes: null },
    data: { coachNotes: 'Levo koleno – bez dubokih čučnjeva do kraja meseca. Voli jutarnje termine.' },
  });
}

console.log(`Seed gotov.
  Admin (trener+admin): ${admin.email} / lozinka iz SEED_ADMIN_PASSWORD
  Trener:               marko@pocket.local / ${DEMO_PASSWORD}  (klijenti: Mina, Luka, Ana)
  Trener na čekanju:    petar@pocket.local / ${DEMO_PASSWORD}
  Klijent bez trenera:  sara@pocket.local / ${DEMO_PASSWORD}  (pozivnica: /invite/SARA2345)
  Biblioteka:           ${shared.size} zajedničkih vežbi; Marko ima 3 šablona treninga i 7 demo sesija; Mina ima plan ishrane i dnevni check-in`);

await db.$disconnect();
