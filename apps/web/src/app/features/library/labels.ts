import { inject } from '@angular/core';
import { TranslocoService } from '@jsverse/transloco';
import type { Equipment, Exercise, MovementPattern, MuscleGroup, WorkoutFocus } from '@pf/contracts';
import type { ChipOption } from '../../ui/chip-select';

export const MUSCLES: MuscleGroup[] = [
  'CHEST',
  'BACK',
  'LATS',
  'SHOULDERS',
  'TRAPS',
  'BICEPS',
  'TRICEPS',
  'FOREARMS',
  'CORE',
  'OBLIQUES',
  'LOWER_BACK',
  'GLUTES',
  'QUADS',
  'HAMSTRINGS',
  'CALVES',
  'ADDUCTORS',
  'ABDUCTORS',
  'HIP_FLEXORS',
  'FULL_BODY',
];
export const PATTERNS: MovementPattern[] = [
  'PUSH',
  'PULL',
  'SQUAT',
  'HINGE',
  'LUNGE',
  'CARRY',
  'ROTATION',
  'CORE',
  'CARDIO',
  'MOBILITY',
  'ISOLATION',
];
export const EQUIPMENT: Equipment[] = [
  'BODYWEIGHT',
  'BARBELL',
  'DUMBBELL',
  'KETTLEBELL',
  'CABLE',
  'MACHINE',
  'BAND',
  'SMITH',
  'BENCH',
  'BALL',
  'OTHER',
];
export const FOCUSES: WorkoutFocus[] = [
  'PUSH',
  'PULL',
  'LEGS',
  'UPPER',
  'LOWER',
  'FULL_BODY',
  'CORE',
  'CARDIO',
  'MOBILITY',
];

/** Prevedene opcije za čipove; poziva se u injection kontekstu (polje komponente). */
export function chipOptions() {
  const t = inject(TranslocoService);
  const make =
    <T extends string>(prefix: string, values: T[]) =>
    (): ChipOption<T>[] =>
      values.map((value) => ({ value, label: t.translate(`${prefix}.${value}`) }));
  return {
    muscles: make('enum.muscle', MUSCLES),
    patterns: make('enum.pattern', PATTERNS),
    equipment: make('enum.equipment', EQUIPMENT),
    focuses: make('enum.focus', FOCUSES),
  };
}

/** Kratak opis vežbe za listu: "Grudi · Triceps · Šipka". */
export function exerciseSubline(e: Pick<Exercise, 'muscles' | 'equipment'>, t: TranslocoService): string {
  const parts = e.muscles.slice(0, 3).map((m) => t.translate(`enum.muscle.${m}`));
  if (e.equipment) parts.push(t.translate(`enum.equipment.${e.equipment}`));
  return parts.join(' · ');
}
