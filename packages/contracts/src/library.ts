import { z } from 'zod';

export const MuscleGroup = z.enum([
  'CHEST',
  'BACK',
  'LATS',
  'TRAPS',
  'SHOULDERS',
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
]);
export type MuscleGroup = z.infer<typeof MuscleGroup>;

export const MovementPattern = z.enum([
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
]);
export type MovementPattern = z.infer<typeof MovementPattern>;

export const Equipment = z.enum([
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
]);
export type Equipment = z.infer<typeof Equipment>;

export const WorkoutFocus = z.enum([
  'PUSH',
  'PULL',
  'LEGS',
  'UPPER',
  'LOWER',
  'FULL_BODY',
  'CORE',
  'CARDIO',
  'MOBILITY',
]);
export type WorkoutFocus = z.infer<typeof WorkoutFocus>;

/** Video je samo link (P18), http(s). */
const VideoUrl = z
  .string()
  .trim()
  .max(500)
  .refine((v) => /^https?:\/\//i.test(v), { message: 'Must be an http(s) link' });

// ---------- Vežbe ----------

export const ExerciseSource = z.enum(['SHARED', 'MINE']);
export type ExerciseSource = z.infer<typeof ExerciseSource>;

export const Exercise = z.object({
  id: z.uuid(),
  name: z.string(),
  description: z.string().nullable(),
  muscles: z.array(MuscleGroup),
  pattern: MovementPattern.nullable(),
  equipment: Equipment.nullable(),
  videoUrl: z.string().nullable(),
  /** SHARED = zajednička biblioteka; MINE = trenerova (za klijenta: od njegovog trenera). */
  source: ExerciseSource,
  /** Trenutni korisnik sme da je menja (vlasnik ili admin za zajedničke). */
  editable: z.boolean(),
  /** Za zajedničku vežbu: id trenerove kopije, ako postoji. */
  myCopyId: z.uuid().nullable(),
  archived: z.boolean(),
  updatedAt: z.iso.datetime(),
});
export type Exercise = z.infer<typeof Exercise>;

export const ExerciseList = z.object({ items: z.array(Exercise) });
export type ExerciseList = z.infer<typeof ExerciseList>;

export const ExerciseListQuery = z.object({
  q: z.string().trim().max(80).optional(),
  source: ExerciseSource.optional(),
  muscle: MuscleGroup.optional(),
  pattern: MovementPattern.optional(),
  equipment: Equipment.optional(),
  archived: z.stringbool().default(false),
});
export type ExerciseListQuery = z.input<typeof ExerciseListQuery>;

const exerciseFields = {
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().max(2000).nullable(),
  muscles: z.array(MuscleGroup).max(8),
  pattern: MovementPattern.nullable(),
  equipment: Equipment.nullable(),
  videoUrl: VideoUrl.nullable(),
};

export const CreateExerciseBody = z.object({
  ...exerciseFields,
  description: exerciseFields.description.default(null),
  muscles: exerciseFields.muscles.default([]),
  pattern: exerciseFields.pattern.default(null),
  equipment: exerciseFields.equipment.default(null),
  videoUrl: exerciseFields.videoUrl.default(null),
  /** Samo admin: dodaje u zajedničku biblioteku. */
  shared: z.boolean().default(false),
});
export type CreateExerciseBody = z.input<typeof CreateExerciseBody>;

export const UpdateExerciseBody = z.object(exerciseFields).partial();
export type UpdateExerciseBody = z.input<typeof UpdateExerciseBody>;

// ---------- Šabloni treninga ----------

/** Propisana serija: ponavljanja (ili raspon), vreme (za vežbe na vreme) i opterećenje. */
export const TargetSet = z.object({
  /** REPS: broj ponavljanja; null = "max" (koliko može). */
  reps: z.number().int().min(1).max(200).nullable().default(null),
  /** Gornja granica raspona (npr. 8–12). */
  repsMax: z.number().int().min(1).max(200).nullable().default(null),
  /** TIME: trajanje serije u sekundama. */
  seconds: z.number().int().min(1).max(3600).nullable().default(null),
  kg: z.number().min(0).max(1000).nullable().default(null),
  warmup: z.boolean().default(false),
});
export type TargetSet = z.infer<typeof TargetSet>;

/** Strukturisano propisivanje vežbe; `prescription` (slobodan tekst) ostaje kao dodatna napomena. */
export const ExerciseTarget = z.object({
  mode: z.enum(['REPS', 'TIME']).default('REPS'),
  sets: z.array(TargetSet).min(1).max(12),
  rpe: z.number().min(1).max(10).multipleOf(0.5).nullable().default(null),
  restSec: z.number().int().min(0).max(900).nullable().default(null),
  tempo: z.string().trim().max(12).nullable().default(null),
});
export type ExerciseTarget = z.infer<typeof ExerciseTarget>;

export const WorkoutItemExerciseInput = z.object({
  exerciseId: z.uuid(),
  prescription: z.string().trim().max(200).default(''),
  target: ExerciseTarget.nullable().default(null),
});

export const WorkoutItemInput = z.object({
  note: z.string().trim().max(500).nullable().default(null),
  /** 1 vežba = obična stavka; 2+ = superset. */
  exercises: z.array(WorkoutItemExerciseInput).min(1).max(6),
});

export const WorkoutBlockInput = z.object({
  title: z.string().trim().min(1).max(60),
  items: z.array(WorkoutItemInput).max(30),
});

export const SaveWorkoutBody = z.object({
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().max(1000).nullable().default(null),
  focuses: z.array(WorkoutFocus).max(5).default([]),
  blocks: z.array(WorkoutBlockInput).max(12),
});
export type SaveWorkoutBody = z.input<typeof SaveWorkoutBody>;

export const WorkoutExerciseRef = z.object({
  id: z.uuid(),
  name: z.string(),
  videoUrl: z.string().nullable(),
  archived: z.boolean(),
});

export const Workout = z.object({
  id: z.uuid(),
  name: z.string(),
  description: z.string().nullable(),
  focuses: z.array(WorkoutFocus),
  archived: z.boolean(),
  updatedAt: z.iso.datetime(),
  blocks: z.array(
    z.object({
      title: z.string(),
      items: z.array(
        z.object({
          note: z.string().nullable(),
          exercises: z.array(
            z.object({
              exercise: WorkoutExerciseRef,
              prescription: z.string(),
              target: ExerciseTarget.nullable(),
            }),
          ),
        }),
      ),
    }),
  ),
});
export type Workout = z.infer<typeof Workout>;

export const WorkoutSummary = z.object({
  id: z.uuid(),
  name: z.string(),
  focuses: z.array(WorkoutFocus),
  blockCount: z.number().int(),
  exerciseCount: z.number().int(),
  archived: z.boolean(),
  updatedAt: z.iso.datetime(),
});
export type WorkoutSummary = z.infer<typeof WorkoutSummary>;

export const WorkoutList = z.object({ items: z.array(WorkoutSummary) });
export type WorkoutList = z.infer<typeof WorkoutList>;

export const WorkoutListQuery = z.object({
  q: z.string().trim().max(80).optional(),
  focus: WorkoutFocus.optional(),
  archived: z.stringbool().default(false),
});
export type WorkoutListQuery = z.input<typeof WorkoutListQuery>;
