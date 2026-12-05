import { describe, expect, it } from 'vitest';
import {
  blankSet,
  extrasText,
  fmtSeconds,
  isUniform,
  newTarget,
  parseNum,
  parsePrescription,
  parseReps,
  setsText,
  targetText,
} from './target';

const L = { max: 'max', rest: 'odmor', tempo: 'tempo', warmup: 'zag.' };

describe('parsiranje unosa', () => {
  it('brojevi i ponavljanja', () => {
    expect(parseNum('62,5')).toBe(62.5);
    expect(parseNum('')).toBeNull();
    expect(parseNum('abc')).toBeNull();
    expect(parseNum('7.6', true)).toBe(8);
    expect(parseReps('8')).toEqual({ reps: 8, repsMax: null });
    expect(parseReps('8-12')).toEqual({ reps: 8, repsMax: 12 });
    expect(parseReps('8 – 12')).toEqual({ reps: 8, repsMax: 12 });
    expect(parseReps('max')).toEqual({ reps: null, repsMax: null });
    expect(parseReps('12-8')).toBeNull();
    expect(parseReps('x')).toBeNull();
  });

  it('stari tekst → cilj (samo kad se ceo razume)', () => {
    expect(parsePrescription('5 × 5')).toEqual(
      newTarget(Array.from({ length: 5 }, () => blankSet({ reps: 5 }))),
    );
    expect(parsePrescription('3x8-10')!.sets[0]).toMatchObject({ reps: 8, repsMax: 10 });
    expect(parsePrescription('3 × max')!.sets).toHaveLength(3);
    expect(parsePrescription('4 × 8 @ 62,5 kg')!.sets[3]).toMatchObject({ reps: 8, kg: 62.5 });
    expect(parsePrescription('30 s')).toMatchObject({ mode: 'TIME', sets: [{ seconds: 30 }] });
    expect(parsePrescription('3 × 45 s')!.sets).toHaveLength(3);
    expect(parsePrescription('4 × 8 @ 60 kg · odmor 90 s')).toBeNull();
    expect(parsePrescription('do otkaza')).toBeNull();
    expect(parsePrescription('')).toBeNull();
  });
});

describe('prikaz cilja', () => {
  it('iste serije: "3 × 8–12 @ 60 kg"', () => {
    const t = newTarget(Array.from({ length: 3 }, () => blankSet({ reps: 8, repsMax: 12, kg: 60 })));
    expect(isUniform(t)).toBe(true);
    expect(setsText(t, L)).toBe('3 × 8–12 @ 60 kg');
    expect(targetText({ ...t, rpe: 8.5, restSec: 90, tempo: '3010' }, L)).toBe(
      '3 × 8–12 @ 60 kg · RPE 8,5 · odmor 1:30 · tempo 3010',
    );
  });

  it('različite serije i zagrevanje', () => {
    const t = newTarget([
      blankSet({ reps: 10, kg: 40, warmup: true }),
      blankSet({ reps: 6, kg: 80 }),
      blankSet({ reps: null, kg: 70 }),
    ]);
    expect(isUniform(t)).toBe(false);
    expect(setsText(t, L)).toBe('zag. 10 × 40 kg + 6 × 80 kg · max × 70 kg');
    const pyramid = newTarget([
      blankSet({ reps: 5, kg: 50, warmup: true }),
      ...Array.from({ length: 4 }, () => blankSet({ reps: 5, kg: 80 })),
    ]);
    expect(setsText(pyramid, L)).toBe('zag. 5 × 50 kg + 4 × 5 @ 80 kg');
  });

  it('na vreme i bez dodataka', () => {
    const t = newTarget([blankSet({ seconds: 45 }), blankSet({ seconds: 45 })], 'TIME');
    expect(setsText(t, L)).toBe('2 × 45 s');
    expect(extrasText(t, L)).toBe('');
    expect(fmtSeconds(120)).toBe('2 min');
    expect(fmtSeconds(150)).toBe('2:30');
  });
});
