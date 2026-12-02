import type { FoodUnit, Macros } from '@pf/contracts';

/** Naziv namirnice na jeziku korisnika (P26: EN + SR). */
export const foodName = (f: { nameEn: string; nameSr: string | null }, lang: string) =>
  (lang === 'sr' && f.nameSr) || f.nameEn;

export const unitLabel = (u: FoodUnit) => (u === 'ML' ? 'ml' : 'g');
export const fmtAmount = (amount: number, unit: FoodUnit) => `${Math.round(amount)} ${unitLabel(unit)}`;

/** Vrednosti namirnice su na 100 g/ml. */
export const macrosFor = (f: Macros, amount: number): Macros => ({
  kcal: (f.kcal * amount) / 100,
  protein: (f.protein * amount) / 100,
  carbs: (f.carbs * amount) / 100,
  fat: (f.fat * amount) / 100,
});

/** "P 32 · UH 70 · M 12" */
export const macroLine = (m: Macros, short: { protein: string; carbs: string; fat: string }) =>
  `${short.protein} ${Math.round(m.protein)} · ${short.carbs} ${Math.round(m.carbs)} · ${short.fat} ${Math.round(m.fat)}`;

const norm = (s: string) => s.toLowerCase().replace(/đ/g, 'dj').normalize('NFD').replace(/[̀-ͯ]/g, '');

/** Pretraga bez dijakritika, po oba naziva. */
export const matchesFood = (
  f: { nameEn: string; nameSr: string | null; brand?: string | null },
  q: string,
) => {
  const n = norm(q.trim());
  return !n || norm(`${f.nameEn} ${f.nameSr ?? ''} ${f.brand ?? ''}`).includes(n);
};

/** Sortiranje po nazivu koji korisnik vidi. */
export const sortFoods = <T extends { nameEn: string; nameSr: string | null }>(items: T[], lang: string) =>
  [...items].sort((a, b) =>
    foodName(a, lang).localeCompare(foodName(b, lang), lang === 'sr' ? 'sr-Latn' : 'en'),
  );
