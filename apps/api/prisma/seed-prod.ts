// Produkcijski seed (hosting): samo admin nalog iz okruženja + zajednička biblioteka vežbi i namirnica.
// Bez demo naloga. Idempotentno – pokreće se pri svakom startu servisa.
import { createDb } from '../src/db.js';
import { hashPassword } from '../src/lib/password.js';
import { SHARED_EXERCISES } from './seed-data/exercises.js';
import { SHARED_FOODS } from './seed-data/foods.js';

const db = createDb(process.env.DATABASE_URL!);
const log = (m: string) => console.log(`[seed-prod] ${m}`);

// Admin (trener + admin): pravi se samo ako ga nema; lozinka se kasnije menja u aplikaciji.
const email = process.env.SEED_ADMIN_EMAIL?.trim().toLowerCase();
const password = process.env.SEED_ADMIN_PASSWORD;
if (email && password) {
  if (password.length < 8) throw new Error('SEED_ADMIN_PASSWORD mora imati bar 8 znakova');
  const exists = await db.user.findUnique({ where: { email }, select: { id: true } });
  if (!exists) {
    await db.user.create({
      data: {
        email,
        name: process.env.SEED_ADMIN_NAME?.trim() || 'Admin',
        role: 'COACH',
        isAdmin: true,
        locale: 'sr',
        passwordHash: await hashPassword(password),
        coachProfile: { create: { status: 'APPROVED', headline: 'Personalni trener' } },
      },
    });
    log(`napravljen admin nalog ${email}`);
  }
} else {
  log('SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD nisu zadati – admin nalog se ne pravi');
}

const existingExercises = new Set(
  (await db.exercise.findMany({ where: { ownerId: null }, select: { name: true } })).map((e) => e.name),
);
const exercises = SHARED_EXERCISES.filter(([name]) => !existingExercises.has(name));
if (exercises.length) {
  await db.exercise.createMany({
    data: exercises.map(([name, muscles, pattern, equipment]) => ({ name, muscles, pattern, equipment })),
  });
  log(`dodato zajedničkih vežbi: ${exercises.length}`);
}

const existingFoods = new Set(
  (await db.food.findMany({ where: { ownerId: null }, select: { nameEn: true } })).map((f) => f.nameEn),
);
const foods = SHARED_FOODS.filter(([en]) => !existingFoods.has(en));
if (foods.length) {
  await db.food.createMany({
    data: foods.map(([nameEn, nameSr, kcal, protein, carbs, fat, fiber, extra]) => ({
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
  log(`dodato zajedničkih namirnica: ${foods.length}`);
}

await db.$disconnect();
