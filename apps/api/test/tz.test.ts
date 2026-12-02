import { describe, expect, it } from 'vitest';
import { addDaysToDate, endOfLocalDay, localDate, startOfLocalDay } from '../src/lib/tz.js';

describe('vremenske zone', () => {
  it('lokalni datum zavisi od zone', () => {
    const t = new Date('2026-12-01T23:30:00Z');
    expect(localDate(t, 'UTC')).toBe('2026-12-01');
    expect(localDate(t, 'Europe/Belgrade')).toBe('2026-12-02');
    expect(localDate(t, 'America/New_York')).toBe('2026-12-01');
  });

  it('početak i kraj lokalnog dana', () => {
    expect(startOfLocalDay('2026-12-01', 'Europe/Belgrade').toISOString()).toBe('2026-11-30T23:00:00.000Z');
    expect(endOfLocalDay('2026-12-01', 'Europe/Belgrade').toISOString()).toBe('2026-12-01T23:00:00.000Z');
    expect(startOfLocalDay('2026-07-01', 'Europe/Belgrade').toISOString()).toBe('2026-06-30T22:00:00.000Z');
    expect(startOfLocalDay('2026-12-01', 'America/New_York').toISOString()).toBe('2026-12-01T05:00:00.000Z');
  });

  it('dan prelaska na letnje vreme ima 23 sata', () => {
    const start = startOfLocalDay('2026-03-29', 'Europe/Belgrade');
    const end = endOfLocalDay('2026-03-29', 'Europe/Belgrade');
    expect((end.getTime() - start.getTime()) / 3_600_000).toBe(23);
  });

  it('sabiranje dana preko granice meseca i godine', () => {
    expect(addDaysToDate('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDaysToDate('2026-03-01', -1)).toBe('2026-02-28');
  });
});
