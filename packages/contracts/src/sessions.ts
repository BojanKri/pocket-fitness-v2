import { z } from 'zod';
import { DateOnly } from './common.js';
import { ExerciseTarget, WorkoutFocus } from './library.js';

/** P7: Uživo · Online uživo (opcioni link za poziv) · Samostalni trening. */
export const SessionType = z.enum(['IN_PERSON', 'ONLINE_LIVE', 'SELF_GUIDED']);
export type SessionType = z.infer<typeof SessionType>;

export const SessionStatus = z.enum(['SCHEDULED', 'COMPLETED', 'CANCELLED', 'MISSED']);
export type SessionStatus = z.infer<typeof SessionStatus>;

export const RescheduleStatus = z.enum(['PENDING', 'ACCEPTED', 'REJECTED', 'CANCELLED']);
export type RescheduleStatus = z.infer<typeof RescheduleStatus>;

/** Kopija treninga u sesiji; `key` vežbe je stabilan i koristi se za čekiranje. */
export const SessionWorkout = z.object({
  name: z.string(),
  description: z.string().nullable(),
  focuses: z.array(WorkoutFocus),
  blocks: z.array(
    z.object({
      title: z.string(),
      items: z.array(
        z.object({
          note: z.string().nullable(),
          exercises: z.array(
            z.object({
              key: z.string(),
              exerciseId: z.uuid(),
              name: z.string(),
              videoUrl: z.string().nullable(),
              prescription: z.string(),
              /** Starije sesije nemaju strukturisano propisivanje. */
              target: ExerciseTarget.nullable().default(null),
            }),
          ),
        }),
      ),
    }),
  ),
});
export type SessionWorkout = z.infer<typeof SessionWorkout>;

const Person = z.object({ id: z.uuid(), name: z.string() });

export const SessionSummary = z.object({
  id: z.uuid(),
  type: SessionType,
  status: SessionStatus,
  /** Lokalni datum klijenta. */
  date: DateOnly,
  /** null = bez termina (ceo dan). */
  startAt: z.iso.datetime().nullable(),
  endAt: z.iso.datetime().nullable(),
  title: z.string().nullable(),
  workoutName: z.string().nullable(),
  coach: Person,
  client: Person,
  meetingUrl: z.string().nullable(),
  progress: z.object({ done: z.number().int(), total: z.number().int() }),
  commentCount: z.number().int(),
  pendingReschedule: z.boolean(),
});
export type SessionSummary = z.infer<typeof SessionSummary>;

export const SessionList = z.object({ items: z.array(SessionSummary) });
export type SessionList = z.infer<typeof SessionList>;

export const SessionListQuery = z.object({
  from: DateOnly,
  to: DateOnly,
  clientId: z.uuid().optional(),
});
export type SessionListQuery = z.input<typeof SessionListQuery>;

export const Comment = z.object({
  id: z.uuid(),
  author: Person,
  body: z.string(),
  createdAt: z.iso.datetime(),
  editedAt: z.iso.datetime().nullable(),
  mine: z.boolean(),
});
export type Comment = z.infer<typeof Comment>;

export const RescheduleRequest = z.object({
  id: z.uuid(),
  status: RescheduleStatus,
  date: DateOnly,
  startAt: z.iso.datetime().nullable(),
  endAt: z.iso.datetime().nullable(),
  message: z.string().nullable(),
  createdAt: z.iso.datetime(),
});
export type RescheduleRequest = z.infer<typeof RescheduleRequest>;

/** Šta trenutni korisnik sme da uradi sa sesijom (pravila P10 – server je jedini izvor istine). */
export const SessionPermissions = z.object({
  complete: z.boolean(),
  cancel: z.boolean(),
  reschedule: z.boolean(),
  requestReschedule: z.boolean(),
  respondToRequest: z.boolean(),
  markMissed: z.boolean(),
  edit: z.boolean(),
  check: z.boolean(),
  /** Upis urađenih serija: klijent; kod treninga uživo/online i trener. */
  logSets: z.boolean(),
  /** Ocena posle treninga: klijent, kad je trening završen. */
  feedback: z.boolean(),
  comment: z.boolean(),
});
export type SessionPermissions = z.infer<typeof SessionPermissions>;

/** Urađena serija (šta je stvarno podignuto). */
export const LoggedSet = z.object({
  exerciseKey: z.string(),
  setIndex: z.number().int(),
  reps: z.number().int().nullable(),
  seconds: z.number().int().nullable(),
  kg: z.number().nullable(),
});
export type LoggedSet = z.infer<typeof LoggedSet>;

/** "Prošli put": serije iste vežbe iz poslednje ranije sesije klijenta. */
export const PreviousSets = z.object({
  date: DateOnly,
  sets: z.array(LoggedSet.omit({ exerciseKey: true })),
});
export type PreviousSets = z.infer<typeof PreviousSets>;

/** Korišćene težine jedne vežbe: treninzi od najnovijeg (po ključu vežbe u sesiji). */
export const ExerciseWeights = z.object({
  exerciseId: z.uuid(),
  name: z.string(),
  sessions: z.array(
    z.object({
      sessionId: z.uuid(),
      key: z.string(),
      date: DateOnly,
      sets: z.array(LoggedSet.omit({ exerciseKey: true })),
    }),
  ),
});
export type ExerciseWeights = z.infer<typeof ExerciseWeights>;

export const WeightsQuery = z.object({
  /** Trener: obavezno; klijent: samo svoj (može da se izostavi). */
  clientId: z.uuid().optional(),
  /** Od datuma (lokalni datum klijenta); bez = sve. */
  from: DateOnly.optional(),
});
export type WeightsQuery = z.input<typeof WeightsQuery>;

export const WeightsResponse = z.object({
  client: z.object({ id: z.uuid(), name: z.string() }),
  items: z.array(ExerciseWeights),
});
export type WeightsResponse = z.infer<typeof WeightsResponse>;

/** Poslednje težine za izabrane vežbe (npr. pri zakazivanju). */
export const LastSetsQuery = z.object({
  clientId: z.uuid(),
  /** Id-jevi vežbi odvojeni zarezom. */
  exerciseIds: z
    .string()
    .max(40 * 80)
    .transform((s) => s.split(',').filter(Boolean))
    .pipe(z.array(z.uuid()).min(1).max(80)),
});
export type LastSetsQuery = z.input<typeof LastSetsQuery>;
export const LastSetsResponse = z.object({ items: z.record(z.string(), PreviousSets) });
export type LastSetsResponse = z.infer<typeof LastSetsResponse>;

/** Ocena klijenta posle treninga. */
export const SessionFeedback = z.object({
  /** Koliko je bilo teško, 1–10. */
  rpe: z.number().int().min(1).max(10),
  /** Kako se osećao/la, 1 (loše) – 5 (odlično). */
  feeling: z.number().int().min(1).max(5).nullable(),
  durationMin: z.number().int().min(1).max(600).nullable(),
  note: z.string().nullable(),
  at: z.iso.datetime(),
});
export type SessionFeedback = z.infer<typeof SessionFeedback>;

export const SessionDetail = SessionSummary.extend({
  notes: z.string().nullable(),
  workout: SessionWorkout.nullable(),
  checks: z.array(z.string()),
  sets: z.array(LoggedSet),
  /** Po ključu vežbe u ovoj sesiji. */
  previous: z.record(z.string(), PreviousSets),
  feedback: SessionFeedback.nullable(),
  comments: z.array(Comment),
  pendingRequest: RescheduleRequest.nullable(),
  completedAt: z.iso.datetime().nullable(),
  cancelledAt: z.iso.datetime().nullable(),
  cancelReason: z.string().nullable(),
  missedAt: z.iso.datetime().nullable(),
  missedAuto: z.boolean(),
  can: SessionPermissions,
});
export type SessionDetail = z.infer<typeof SessionDetail>;

/** Termin: lokalni datum (bez termina) ili tačan početak + trajanje. */
const When = {
  date: DateOnly,
  startAt: z.iso.datetime().optional(),
  durationMin: z.number().int().min(10).max(480).optional(),
};

export const CreateSessionsBody = z
  .object({
    /** Više klijenata odjednom → po jedna sesija za svakog (P6). */
    clientIds: z.array(z.uuid()).min(1).max(30),
    type: SessionType,
    ...When,
    title: z.string().trim().max(80).optional(),
    notes: z.string().trim().max(2000).optional(),
    meetingUrl: z
      .string()
      .trim()
      .max(500)
      .refine((v) => /^https?:\/\//i.test(v), { message: 'Must be an http(s) link' })
      .optional(),
    workoutTemplateId: z.uuid().optional(),
  })
  .refine((b) => !b.startAt || b.durationMin, {
    message: 'durationMin is required with startAt',
    path: ['durationMin'],
  });
export type CreateSessionsBody = z.input<typeof CreateSessionsBody>;

export const UpdateSessionBody = z.object({
  title: z.string().trim().max(80).nullable().optional(),
  notes: z.string().trim().max(2000).nullable().optional(),
  meetingUrl: z
    .string()
    .trim()
    .max(500)
    .refine((v) => /^https?:\/\//i.test(v), { message: 'Must be an http(s) link' })
    .nullable()
    .optional(),
  /** Zamena treninga drugim šablonom. */
  workoutTemplateId: z.uuid().nullable().optional(),
});
export type UpdateSessionBody = z.input<typeof UpdateSessionBody>;

export const RescheduleBody = z.object(When);
export type RescheduleBody = z.input<typeof RescheduleBody>;

export const RescheduleRequestBody = z.object({ ...When, message: z.string().trim().max(500).optional() });
export type RescheduleRequestBody = z.input<typeof RescheduleRequestBody>;

export const CancelSessionBody = z.object({ reason: z.string().trim().max(500).optional() });
export const CheckBody = z.object({ checked: z.boolean() });
/** Upis ili brisanje (done: false) jedne serije. */
export const LogSetBody = z.object({
  exerciseKey: z.string().min(1).max(40),
  setIndex: z.number().int().min(0).max(19),
  done: z.boolean(),
  reps: z.number().int().min(0).max(500).nullable().default(null),
  seconds: z.number().int().min(0).max(7200).nullable().default(null),
  kg: z.number().min(0).max(1000).nullable().default(null),
});
export type LogSetBody = z.input<typeof LogSetBody>;
export const FeedbackBody = z.object({
  rpe: z.number().int().min(1).max(10),
  feeling: z.number().int().min(1).max(5).nullable().default(null),
  durationMin: z.number().int().min(1).max(600).nullable().default(null),
  note: z.string().trim().max(1000).nullable().default(null),
});
export type FeedbackBody = z.input<typeof FeedbackBody>;
export const CommentBody = z.object({ body: z.string().trim().min(1).max(2000) });
export const SaveAsTemplateBody = z.object({ name: z.string().trim().min(1).max(80) });
