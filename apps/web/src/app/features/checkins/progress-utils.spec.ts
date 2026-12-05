import { describe, expect, it } from 'vitest';
import type { CheckinProgress } from '@pf/contracts';
import {
  buildPeriods,
  buildTable,
  cellText,
  compare,
  defaultCompare,
  defaultGrain,
  fmtDelta,
  periodEnd,
  periodLabel,
  periodStart,
  type ProgressEntry,
} from './progress-utils';

const Q: CheckinProgress['questions'] = [
  { key: 'w', type: 'NUMBER', label: 'Težina', required: true, options: [], unit: 'kg', removed: false },
  { key: 'e', type: 'SCALE', label: 'Energija', required: true, options: [], unit: null, removed: false },
  {
    key: 's',
    type: 'SINGLE',
    label: 'San',
    required: true,
    options: [
      { key: 'good', label: 'Dobro' },
      { key: 'bad', label: 'Loše' },
    ],
    unit: null,
    removed: false,
  },
  {
    key: 'p',
    type: 'MULTI',
    label: 'Bolovi',
    required: false,
    options: [
      { key: 'back', label: 'Leđa' },
      { key: 'knee', label: 'Kolena' },
    ],
    unit: null,
    removed: false,
  },
  { key: 't', type: 'TEXT', label: 'Napomena', required: false, options: [], unit: null, removed: true },
];

let n = 0;
const entry = (
  date: string,
  answers: ProgressEntry['answers'],
  status: ProgressEntry['status'] = 'SUBMITTED',
  late = false,
): ProgressEntry => ({
  instanceId: `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`,
  date,
  status,
  late,
  answers: status === 'SUBMITTED' ? answers : null,
});

// Dve nedelje: 23.–29.11. i 30.11.–6.12.2026 (ponedeljci 23.11. i 30.11.).
const ENTRIES: ProgressEntry[] = [
  entry('2026-11-23', { w: 83, e: 4, s: 'bad', p: ['back'], t: 'Umorna' }),
  entry('2026-11-24', { w: 82.6, e: 6, s: 'bad', p: ['back', 'knee'] }),
  entry('2026-11-25', null, 'MISSED'),
  entry('2026-11-26', { w: 82.4, e: 5, s: 'good', p: [] }, 'SUBMITTED', true),
  entry('2026-11-30', { w: 81.8, e: 7, s: 'good', p: [] }),
  entry('2026-12-01', { w: 81.6, e: 8, s: 'good', p: ['knee'], t: 'Super' }),
  entry('2026-12-02', null, 'LATE'),
];
const P: CheckinProgress = { questions: Q, entries: ENTRIES };

describe('progress-utils', () => {
  it('podrazumevani prikaz prema rasporedu upitnika', () => {
    const s = (
      recurrence: 'DAILY' | 'EVERY_N_DAYS' | 'WEEKDAYS',
      intervalDays: number | null,
      weekdays: number[] = [],
    ) => defaultGrain({ recurrence, intervalDays, weekdays });
    expect(s('DAILY', null)).toBe('day');
    expect(s('EVERY_N_DAYS', 2)).toBe('day');
    expect(s('EVERY_N_DAYS', 7)).toBe('week');
    expect(s('EVERY_N_DAYS', 30)).toBe('month');
    expect(s('WEEKDAYS', null, [1, 3, 5])).toBe('day');
    expect(s('WEEKDAYS', null, [1])).toBe('week');
  });

  it('granice perioda: nedelja od ponedeljka, mesec do poslednjeg dana (i preko godine)', () => {
    expect(periodStart('2026-12-06', 'week')).toBe('2026-11-30'); // nedelja → ponedeljak pre
    expect(periodStart('2026-11-30', 'week')).toBe('2026-11-30');
    expect(periodEnd('2026-11-30', 'week')).toBe('2026-12-06');
    expect(periodStart('2027-01-01', 'week')).toBe('2026-12-28');
    expect(periodStart('2026-02-17', 'month')).toBe('2026-02-01');
    expect(periodEnd('2026-02-01', 'month')).toBe('2026-02-28');
    expect(periodEnd('2028-02-01', 'month')).toBe('2028-02-29');
  });

  it('periodi: najnoviji prvi, sa popunjenošću (poslato, kasni, propušteno, otvoreno)', () => {
    const ps = buildPeriods(ENTRIES, 'week');
    expect(ps.map((p) => [p.start, p.end, p.due, p.submitted, p.late, p.missed, p.open])).toEqual([
      ['2026-11-30', '2026-12-06', 3, 2, 0, 0, 1],
      ['2026-11-23', '2026-11-29', 4, 3, 1, 1, 0],
    ]);
    expect(buildPeriods(ENTRIES, 'day')).toHaveLength(7);
    expect(buildPeriods(ENTRIES, 'month').map((p) => [p.start, p.due])).toEqual([
      ['2026-12-01', 2],
      ['2026-11-01', 5],
    ]);
  });

  it('nedelje: prosek za broj i skalu sa promenom, izbori po učestalosti, tekst kao broj odgovora', () => {
    const t = buildTable(P, 'week');
    const row = (k: string) => t.rows.find((r) => r.q.key === k)!.cells;
    expect(row('w')).toEqual([
      { kind: 'num', value: 81.7, n: 2, delta: -1 },
      { kind: 'num', value: 82.7, n: 3, delta: null },
    ]);
    expect(row('e')[0]).toMatchObject({ value: 7.5, delta: 2.5 });
    expect(row('s')[1]).toEqual({
      kind: 'choice',
      n: 3,
      options: [
        { key: 'bad', label: 'Loše', count: 2 },
        { key: 'good', label: 'Dobro', count: 1 },
      ],
    });
    expect(cellText(row('s')[1]!, 'week', 'sr')).toBe('Loše 2/3');
    expect(cellText(row('s')[1]!, 'week', 'sr', 2)).toBe('Loše 2/3 · Dobro 1/3');
    // Više izbora: prazan izbor je odgovor (n), ali ne broji opciju.
    expect(row('p')[0]).toMatchObject({ n: 2, options: [{ label: 'Kolena', count: 1 }] });
    expect(row('t')[0]).toMatchObject({ kind: 'text', n: 1 });
    expect(cellText(row('t')[0]!, 'week', 'sr')).toBe('1 ×');
    expect(cellText(row('w')[1]!, 'week', 'sr')).toBe('82,7');
    expect(cellText(row('w')[1]!, 'week', 'en')).toBe('82.7');
  });

  it('dani: tačni odgovori, prazno za propušten/otvoren dan', () => {
    const t = buildTable(P, 'day');
    const row = (k: string) => t.rows.find((r) => r.q.key === k)!.cells;
    expect(t.periods[0]!.start).toBe('2026-12-02');
    expect(row('w')[0]).toEqual({ kind: 'empty' });
    expect(cellText(row('w')[0]!, 'day', 'sr')).toBe('—');
    expect(row('w')[1]).toMatchObject({ value: 81.6, delta: -0.2 });
    expect(cellText(row('p')[5]!, 'day', 'sr')).toBe('Leđa, Kolena');
    expect(cellText(row('t')[1]!, 'day', 'sr')).toBe('Super');
  });

  it('poređenje: podrazumevano najstariji → najnoviji period sa odgovorima, razlika za brojeve', () => {
    const t = buildTable(P, 'week');
    const d = defaultCompare(t)!;
    expect(d).toEqual({ from: '2026-11-23', to: '2026-11-30' });
    const rows = compare(t, d.from, d.to);
    expect(rows.map((r) => [r.q.key, r.diff])).toEqual([
      ['w', -1],
      ['e', 2.5],
      ['s', null],
      ['p', null],
      ['t', null],
    ]);
    expect(defaultCompare(buildTable({ questions: Q, entries: ENTRIES.slice(4, 5) }, 'week'))).toBeNull();
    expect(fmtDelta(-1, 'sr')).toBe('−1');
    expect(fmtDelta(2.5, 'sr')).toBe('+2,5');
  });

  it('naslovi kolona', () => {
    expect(periodLabel({ start: '2026-11-30', end: '2026-12-06' }, 'week', 'sr')).toBe('30.11.–6.12.');
    expect(periodLabel({ start: '2026-12-01', end: '2026-12-31' }, 'month', 'en')).toMatch(/Dec 2026/);
  });
});
