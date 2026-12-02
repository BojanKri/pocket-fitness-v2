import { z } from 'zod';
import { DateOnly } from './common.js';

export const Sex = z.enum(['MALE', 'FEMALE']);
export const Goal = z.enum([
  'LOSE_FAT',
  'BUILD_MUSCLE',
  'RECOMPOSITION',
  'GET_STRONGER',
  'IMPROVE_FITNESS',
  'HEALTH',
  'OTHER',
]);
export const Experience = z.enum(['BEGINNER', 'INTERMEDIATE', 'ADVANCED']);
export type Sex = z.infer<typeof Sex>;
export type Goal = z.infer<typeof Goal>;
export type Experience = z.infer<typeof Experience>;

const fields = {
  birthDate: DateOnly.nullable(),
  sex: Sex.nullable(),
  heightCm: z.number().int().min(100).max(250).nullable(),
  startWeightKg: z.number().min(25).max(350).nullable(),
  goal: Goal.nullable(),
  goalText: z.string().trim().max(500).nullable(),
  experience: Experience.nullable(),
  healthNotes: z.string().trim().max(2000).nullable(),
  allergies: z.string().trim().max(1000).nullable(),
};

export const ClientProfile = z.object({
  ...fields,
  onboardingCompletedAt: z.iso.datetime().nullable(),
  onboardingSkippedAt: z.iso.datetime().nullable(),
});
export type ClientProfile = z.infer<typeof ClientProfile>;

export const UpdateClientProfileBody = z.object(fields).partial().extend({
  /** true = korisnik je završio onboarding ovim čuvanjem. */
  completeOnboarding: z.boolean().optional(),
});
export type UpdateClientProfileBody = z.input<typeof UpdateClientProfileBody>;
