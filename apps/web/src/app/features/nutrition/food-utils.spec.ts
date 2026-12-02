import { describe, expect, it } from 'vitest';
import { macroLine, macrosFor, matchesFood, sortFoods } from './food-utils';

const f = (nameEn: string, nameSr: string | null = null) => ({ nameEn, nameSr });

describe('food-utils', () => {
  it('pretraga bez dijakritika, po oba naziva', () => {
    expect(matchesFood(f('Chicken breast', 'Pileće belo meso'), 'pilece')).toBe(true);
    expect(matchesFood(f('Chicken breast', 'Pileće belo meso'), 'chick')).toBe(true);
    expect(matchesFood(f('Lettuce', 'Zelena salata Đ'), 'dj')).toBe(true);
    expect(matchesFood(f('Rice'), 'oats')).toBe(false);
    expect(matchesFood(f('Rice'), '  ')).toBe(true);
  });

  it('sortira po nazivu koji korisnik vidi', () => {
    const items = [
      f('Apple', 'Jabuka'),
      f('Ajvar', 'Ajvar'),
      f('Zucchini', 'Tikvica'),
      f('Bacon', 'Slanina'),
    ];
    expect(sortFoods(items, 'sr').map((x) => x.nameSr)).toEqual(['Ajvar', 'Jabuka', 'Slanina', 'Tikvica']);
    expect(sortFoods(items, 'en').map((x) => x.nameEn)).toEqual(['Ajvar', 'Apple', 'Bacon', 'Zucchini']);
  });

  it('makroi po količini i kratak zapis', () => {
    const m = macrosFor({ kcal: 380, protein: 13, carbs: 60, fat: 7 }, 80);
    expect(m.kcal).toBeCloseTo(304);
    expect(macroLine(m, { protein: 'P', carbs: 'UH', fat: 'M' })).toBe('P 10 · UH 48 · M 6');
  });
});
