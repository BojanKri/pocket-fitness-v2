import { type AbstractControl, FormControl, FormGroup, Validators } from '@angular/forms';
import type { ClientProfile, Experience, Goal, Sex, UpdateClientProfileBody } from '@pf/contracts';

export const SEXES: Sex[] = ['FEMALE', 'MALE'];
export const GOALS: Goal[] = [
  'LOSE_FAT',
  'BUILD_MUSCLE',
  'RECOMPOSITION',
  'GET_STRONGER',
  'IMPROVE_FITNESS',
  'HEALTH',
  'OTHER',
];
export const EXPERIENCES: Experience[] = ['BEGINNER', 'INTERMEDIATE', 'ADVANCED'];

/** Datum rođenja: ne u budućnosti i ne pre 1900. */
const birthDateValidator = (c: AbstractControl<string>) => {
  const v = c.value;
  if (!v) return null;
  return v > new Date().toISOString().slice(0, 10) || v < '1900-01-01' ? { birthDate: true } : null;
};

/** Forma profila klijenta (P17) – deli je onboarding i "Moji podaci". */
export function createProfileForm() {
  return new FormGroup({
    birthDate: new FormControl('', { nonNullable: true, validators: birthDateValidator }),
    sex: new FormControl<Sex | null>(null),
    heightCm: new FormControl<number | null>(null, [Validators.min(100), Validators.max(250)]),
    startWeightKg: new FormControl<number | null>(null, [Validators.min(25), Validators.max(350)]),
    goal: new FormControl<Goal | null>(null),
    goalText: new FormControl('', { nonNullable: true, validators: Validators.maxLength(500) }),
    experience: new FormControl<Experience | null>(null),
    healthNotes: new FormControl('', { nonNullable: true, validators: Validators.maxLength(2000) }),
    allergies: new FormControl('', { nonNullable: true, validators: Validators.maxLength(1000) }),
  });
}

export type ProfileForm = ReturnType<typeof createProfileForm>;
export type ProfileField = keyof ProfileForm['controls'];

export function fillProfileForm(form: ProfileForm, p: ClientProfile) {
  form.patchValue({
    birthDate: p.birthDate ?? '',
    sex: p.sex,
    heightCm: p.heightCm,
    startWeightKg: p.startWeightKg,
    goal: p.goal,
    goalText: p.goalText ?? '',
    experience: p.experience,
    healthNotes: p.healthNotes ?? '',
    allergies: p.allergies ?? '',
  });
}

/** Samo navedena polja, prazni stringovi → null. */
export function profilePatch(form: ProfileForm, fields: readonly ProfileField[]): UpdateClientProfileBody {
  const v = form.getRawValue();
  const out: Record<string, unknown> = {};
  for (const f of fields) {
    const value = v[f];
    if (typeof value === 'string') out[f] = value.trim() === '' ? null : value.trim();
    else if (typeof value === 'number') out[f] = Number.isFinite(value) ? value : null;
    else out[f] = value ?? null;
  }
  return out as UpdateClientProfileBody;
}
