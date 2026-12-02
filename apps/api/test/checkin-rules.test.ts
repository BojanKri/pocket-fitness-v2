import { describe, expect, it } from 'vitest';
import {
  answerUntil,
  canAnswer,
  dueDates,
  instanceStatus,
  isLate,
  isoWeekday,
  nextDueDate,
  occursOn,
} from '../src/modules/checkins/rules.js';

const base = { intervalDays: null, weekdays: [] as number[], startDate: '2026-12-01', endDate: null };

describe('check-in raspored (P15)', () => {
  it('svaki dan, od početka do opcionog kraja', () => {
    const s = { ...base, recurrence: 'DAILY' as const, endDate: '2026-12-03' };
    expect(occursOn(s, '2026-11-30')).toBe(false);
    expect(dueDates(s, '2026-11-28', '2026-12-10')).toEqual(['2026-12-01', '2026-12-02', '2026-12-03']);
    expect(nextDueDate(s, '2026-12-04')).toBeNull();
  });

  it('na N dana, računato od početka', () => {
    const s = { ...base, recurrence: 'EVERY_N_DAYS' as const, intervalDays: 3 };
    expect(dueDates(s, '2026-12-01', '2026-12-10')).toEqual([
      '2026-12-01',
      '2026-12-04',
      '2026-12-07',
      '2026-12-10',
    ]);
    expect(nextDueDate(s, '2026-12-05')).toBe('2026-12-07');
  });

  it('određeni dani u nedelji (ISO: 1 = ponedeljak)', () => {
    expect(isoWeekday('2026-12-01')).toBe(2); // utorak
    expect(isoWeekday('2026-12-06')).toBe(7); // nedelja
    const s = { ...base, recurrence: 'WEEKDAYS' as const, weekdays: [1, 4] };
    expect(dueDates(s, '2026-12-01', '2026-12-14')).toEqual([
      '2026-12-03',
      '2026-12-07',
      '2026-12-10',
      '2026-12-14',
    ]);
  });

  it('prelaz meseca i godine', () => {
    const s = { ...base, recurrence: 'EVERY_N_DAYS' as const, intervalDays: 7, startDate: '2026-12-28' };
    expect(dueDates(s, '2026-12-28', '2027-01-12')).toEqual(['2026-12-28', '2027-01-04', '2027-01-11']);
  });
});

describe('check-in status: na vreme → kasni 2 dana → propušten', () => {
  const due = '2026-12-10';
  it.each([
    ['2026-12-10', 'PENDING', true],
    ['2026-12-11', 'LATE', true],
    ['2026-12-12', 'LATE', true],
    ['2026-12-13', 'MISSED', false],
  ] as const)('danas %s → %s', (today, status, can) => {
    expect(instanceStatus({ dueDate: due, submitted: false }, today)).toBe(status);
    expect(canAnswer(due, today)).toBe(can);
  });

  it('poslato je poslato; zakasnelo ako je prvo slanje posle roka', () => {
    expect(instanceStatus({ dueDate: due, submitted: true }, '2026-12-20')).toBe('SUBMITTED');
    expect(isLate(due, '2026-12-10')).toBe(false);
    expect(isLate(due, '2026-12-11')).toBe(true);
    expect(answerUntil(due)).toBe('2026-12-12');
    expect(canAnswer(due, '2026-12-09')).toBe(false);
  });
});
