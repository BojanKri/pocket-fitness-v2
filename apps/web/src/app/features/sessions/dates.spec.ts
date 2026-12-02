import { addDays, addMonths, combine, fmtMonth, monthGrid, weekDays, weekStart } from './dates';

describe('datumi kalendara', () => {
  it('nedelja počinje ponedeljkom', () => {
    expect(weekStart('2026-12-01')).toBe('2026-11-30');
    expect(weekStart('2026-12-06')).toBe('2026-11-30');
    expect(weekStart('2026-12-07')).toBe('2026-12-07');
    expect(weekDays('2026-12-03')).toEqual([
      '2026-11-30',
      '2026-12-01',
      '2026-12-02',
      '2026-12-03',
      '2026-12-04',
      '2026-12-05',
      '2026-12-06',
    ]);
  });

  it('mesec: 42 dana od ponedeljka, sa oznakom tekućeg meseca', () => {
    const g = monthGrid('2026-12-15');
    expect(g).toHaveLength(42);
    expect(g[0]).toEqual({ date: '2026-11-30', inMonth: false });
    expect(g[1]).toEqual({ date: '2026-12-01', inMonth: true });
    expect(g.filter((c) => c.inMonth)).toHaveLength(31);
  });

  it('sabiranje dana i meseci', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addMonths('2026-12-15', 1)).toBe('2027-01-01');
    expect(addMonths('2026-01-31', -1)).toBe('2025-12-01');
  });

  it('naslov meseca bez tačke na kraju, velikim slovom', () => {
    expect(fmtMonth('2026-12-01', 'sr')).toBe('Decembar 2026');
    expect(fmtMonth('2026-12-01', 'en')).toBe('December 2026');
  });

  it('datum + vreme → ISO u lokalnoj zoni', () => {
    const iso = combine('2026-12-01', '18:30');
    const d = new Date(iso);
    expect([d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes()]).toEqual([
      2026, 11, 1, 18, 30,
    ]);
  });
});
