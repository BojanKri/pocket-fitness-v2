import type { ExerciseWeights } from '@pf/contracts';
import { describe, expect, it } from 'vitest';
import { fold, maxKg, periodFrom, setsLine, setText, trend } from './weights';

const set = (kg: number | null, reps: number | null = 5, seconds: number | null = null) => ({
  setIndex: 0,
  reps,
  seconds,
  kg,
});
const ex = (...sessions: (number | null)[][]): ExerciseWeights => ({
  exerciseId: '00000000-0000-4000-8000-000000000000',
  name: 'Squat',
  sessions: sessions.map((kgs, i) => ({
    sessionId: '00000000-0000-4000-8000-000000000001',
    key: `k${i}`,
    date: `2026-12-0${5 - i}`,
    sets: kgs.map((k) => set(k)),
  })),
});

describe('korišćene težine', () => {
  it('period: 4 i 8 nedelja, 3 meseca, sve', () => {
    expect(periodFrom('4w', '2026-12-06')).toBe('2026-11-09');
    expect(periodFrom('8w', '2026-12-06')).toBe('2026-10-12');
    expect(periodFrom('3m', '2026-12-06')).toBe('2026-09-07');
    expect(periodFrom('all', '2026-12-06')).toBeUndefined();
  });

  it('tekst serija: težina pa ponavljanja/vreme (bez loma unutar serije)', () => {
    const NB = String.fromCharCode(160);
    const plain = (s: string) => s.replaceAll(NB, ' ');
    expect(setText(set(62.5, 7))).toBe(`62,5${NB}×${NB}7`);
    expect(setText(set(null, 12))).toBe('12');
    expect(plain(setText(set(20, null, 45)))).toBe('20 × 45 s');
    expect(setText(set(20, null, 45))).not.toContain(' ');
    expect(setText(set(null, null, 90))).toBe('1:30');
    expect(plain(setsLine([set(60, 8), set(62.5, 7)]))).toBe('60 × 8 · 62,5 × 7');
  });

  it('najveća težina i smer (najnoviji prema najstarijem treningu)', () => {
    expect(maxKg(ex([85, 85], [80, 82.5]))).toBe(85);
    expect(trend(ex([85], [80]))).toBe('up');
    expect(trend(ex([75], [80]))).toBe('down');
    expect(trend(ex([80], [null], [80]))).toBe('same');
    expect(trend(ex([80]))).toBeNull();
    expect(maxKg(ex([null]))).toBeNull();
  });

  it('pretraga bez dijakritika', () => {
    expect(fold('Čučanj sa šipkom')).toBe('cucanj sa sipkom');
    expect(fold('Đak')).toBe('djak');
  });
});
