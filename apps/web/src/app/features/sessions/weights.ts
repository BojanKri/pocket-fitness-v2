import type { ExerciseWeights, PreviousSets } from '@pf/contracts';
import { fmtKg, fmtSeconds } from '../library/target';
import { addDays, fromDateStr } from './dates';

/** Korišćene težine: period, tekst serija, najveća težina i smer. */

export type WeightsPeriod = '4w' | '8w' | '3m' | 'all';
export const WEIGHT_PERIODS: WeightsPeriod[] = ['4w', '8w', '3m', 'all'];

/** Početni datum perioda (uključivo); `all` = bez ograničenja. */
export function periodFrom(p: WeightsPeriod, today: string): string | undefined {
  if (p === 'all') return undefined;
  if (p === '3m') {
    const d = fromDateStr(today);
    d.setMonth(d.getMonth() - 3);
    return addDays(
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`,
      1,
    );
  }
  return addDays(today, -(p === '4w' ? 28 : 56) + 1);
}

type Done = PreviousSets['sets'][number];

/** Tvrdi razmak: serija se ne lomi u dva reda ("60 × 8"). */
const NB = String.fromCharCode(160);

/** Jedna serija, težina prva: "85 × 5" · "20 × 45 s" · "12" · "45 s". */
export function setText(s: Done, lang = 'sr'): string {
  const what = (s.seconds !== null ? fmtSeconds(s.seconds) : s.reps !== null ? String(s.reps) : '–').replace(
    ' ',
    NB,
  );
  return s.kg !== null ? `${fmtKg(s.kg, lang)}${NB}×${NB}${what}` : what;
}

export const setsLine = (sets: Done[], lang = 'sr') => sets.map((s) => setText(s, lang)).join(' · ');

const maxOf = (sets: Done[]) => {
  const kgs = sets.map((s) => s.kg).filter((k): k is number => k !== null);
  return kgs.length ? Math.max(...kgs) : null;
};

/** Najveća težina u periodu (null = vežba bez tega). */
export const maxKg = (e: ExerciseWeights) => maxOf(e.sessions.flatMap((s) => s.sets));

/** Najveća težina na najnovijem treningu prema najstarijem u periodu. */
export function trend(e: ExerciseWeights): 'up' | 'down' | 'same' | null {
  const withKg = e.sessions.map((s) => maxOf(s.sets)).filter((k): k is number => k !== null);
  if (withKg.length < 2) return null;
  const newest = withKg[0]!;
  const oldest = withKg.at(-1)!;
  return newest > oldest ? 'up' : newest < oldest ? 'down' : 'same';
}

export const shortDate = (date: string, lang = 'sr') =>
  new Intl.DateTimeFormat(lang === 'sr' ? 'sr-Latn-RS' : 'en-GB', { day: 'numeric', month: 'short' }).format(
    fromDateStr(date),
  );

/** Pretraga bez dijakritika i velikih slova. */
export const fold = (s: string) =>
  s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replaceAll('đ', 'dj');
