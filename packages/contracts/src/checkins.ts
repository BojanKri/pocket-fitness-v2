import { z } from 'zod';
import { DateOnly } from './common.js';
import { Comment } from './sessions.js';

const Person = z.object({ id: z.uuid(), name: z.string() });

// ---------- Pitanja (P15) ----------

/** Tekst · jedan izbor · više izbora · skala 1–10 · broj. */
export const QuestionType = z.enum(['TEXT', 'SINGLE', 'MULTI', 'SCALE', 'NUMBER']);
export type QuestionType = z.infer<typeof QuestionType>;

const Key = z.string().regex(/^[a-z0-9]{1,24}$/);

export const CheckinOption = z.object({ key: Key, label: z.string() });
export type CheckinOption = z.infer<typeof CheckinOption>;

export const CheckinQuestion = z.object({
  key: Key,
  type: QuestionType,
  label: z.string(),
  required: z.boolean(),
  /** Samo za SINGLE/MULTI. */
  options: z.array(CheckinOption),
  /** Samo za NUMBER (npr. "kg"). */
  unit: z.string().nullable(),
});
export type CheckinQuestion = z.infer<typeof CheckinQuestion>;

/** Ulaz: ključevi su opcioni (server dodeljuje nove, postojeće čuva – trend prati pitanje po ključu). */
export const CheckinQuestionInput = z
  .object({
    key: Key.optional(),
    type: QuestionType,
    label: z.string().trim().min(1).max(200),
    required: z.boolean().default(true),
    options: z
      .array(z.object({ key: Key.optional(), label: z.string().trim().min(1).max(100) }))
      .max(10)
      .default([]),
    unit: z.string().trim().max(12).nullable().default(null),
  })
  .refine((q) => (q.type === 'SINGLE' || q.type === 'MULTI' ? q.options.length >= 2 : true), {
    message: 'Choice questions need at least 2 options',
    path: ['options'],
  });
export type CheckinQuestionInput = z.input<typeof CheckinQuestionInput>;

const Questions = z.array(CheckinQuestionInput).min(1).max(30);

// ---------- Šabloni ----------

export const CheckinTemplate = z.object({
  id: z.uuid(),
  name: z.string(),
  description: z.string().nullable(),
  questions: z.array(CheckinQuestion),
  updatedAt: z.iso.datetime(),
});
export type CheckinTemplate = z.infer<typeof CheckinTemplate>;
export const CheckinTemplateList = z.object({ items: z.array(CheckinTemplate) });
export type CheckinTemplateList = z.infer<typeof CheckinTemplateList>;

export const SaveCheckinTemplateBody = z.object({
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().max(500).nullable().default(null),
  questions: Questions,
});
export type SaveCheckinTemplateBody = z.input<typeof SaveCheckinTemplateBody>;

// ---------- Raspored i dodela ----------

export const CheckinRecurrence = z.enum(['DAILY', 'EVERY_N_DAYS', 'WEEKDAYS']);
export type CheckinRecurrence = z.infer<typeof CheckinRecurrence>;

export const CheckinSchedule = z.object({
  recurrence: CheckinRecurrence,
  /** EVERY_N_DAYS: 2–30. */
  intervalDays: z.number().int().min(2).max(30).nullable(),
  /** WEEKDAYS: ISO dani (1 = pon … 7 = ned). */
  weekdays: z.array(z.number().int().min(1).max(7)),
  startDate: DateOnly,
  endDate: DateOnly.nullable(),
});
export type CheckinSchedule = z.infer<typeof CheckinSchedule>;

const scheduleRefine = <T extends z.ZodType<Partial<CheckinSchedule>>>(schema: T) =>
  schema
    .refine((s) => s.recurrence !== 'EVERY_N_DAYS' || !!s.intervalDays, {
      message: 'intervalDays is required',
      path: ['intervalDays'],
    })
    .refine((s) => s.recurrence !== 'WEEKDAYS' || (s.weekdays?.length ?? 0) > 0, {
      message: 'Pick at least one weekday',
      path: ['weekdays'],
    })
    .refine((s) => !s.startDate || !s.endDate || s.endDate >= s.startDate, {
      message: 'End date must be after start date',
      path: ['endDate'],
    });

export const CheckinAssignmentStatus = z.enum(['ACTIVE', 'PAUSED', 'ENDED']);
export type CheckinAssignmentStatus = z.infer<typeof CheckinAssignmentStatus>;

export const CheckinStats = z.object({
  submitted: z.number().int(),
  late: z.number().int(),
  missed: z.number().int(),
  open: z.number().int(),
});
export type CheckinStats = z.infer<typeof CheckinStats>;

export const CheckinAssignment = CheckinSchedule.extend({
  id: z.uuid(),
  name: z.string(),
  coach: Person,
  client: Person,
  /** ENDED i kad je prošao krajnji datum. */
  status: CheckinAssignmentStatus,
  questions: z.array(CheckinQuestion),
  version: z.number().int(),
  templateId: z.uuid().nullable(),
  stats: CheckinStats,
  /** Sledeći rok od danas (zona klijenta); null ako ga nema. */
  nextDue: DateOnly.nullable(),
  createdAt: z.iso.datetime(),
});
export type CheckinAssignment = z.infer<typeof CheckinAssignment>;
export const CheckinAssignmentList = z.object({ items: z.array(CheckinAssignment) });
export type CheckinAssignmentList = z.infer<typeof CheckinAssignmentList>;
export const CheckinAssignmentQuery = z.object({ clientId: z.uuid().optional() });

export const CreateCheckinAssignmentBody = scheduleRefine(
  CheckinSchedule.extend({
    clientId: z.uuid(),
    name: z.string().trim().min(1).max(80),
    questions: Questions,
    templateId: z.uuid().nullable().default(null),
    /** Sačuvaj i kao šablon (P15 / stari "save as template"). */
    saveAsTemplate: z.boolean().default(false),
  }),
);
export type CreateCheckinAssignmentBody = z.input<typeof CreateCheckinAssignmentBody>;

/** Izmena dodele: pitanja važe za buduće (neposlate) instance; raspored se primenjuje od danas. */
export const UpdateCheckinAssignmentBody = scheduleRefine(
  CheckinSchedule.extend({
    name: z.string().trim().min(1).max(80),
    questions: Questions,
  }).partial(),
);
export type UpdateCheckinAssignmentBody = z.input<typeof UpdateCheckinAssignmentBody>;

// ---------- Instance i odgovori ----------

/** PENDING = rok danas · LATE = posle roka, još može (2 dana) · SUBMITTED · MISSED. */
export const CheckinStatus = z.enum(['PENDING', 'LATE', 'SUBMITTED', 'MISSED']);
export type CheckinStatus = z.infer<typeof CheckinStatus>;

export const CheckinAnswer = z.union([z.string().max(2000), z.array(Key).max(10), z.number(), z.null()]);
export type CheckinAnswer = z.infer<typeof CheckinAnswer>;

export const CheckinInstanceSummary = z.object({
  id: z.uuid(),
  assignmentId: z.uuid(),
  name: z.string(),
  client: Person,
  dueDate: DateOnly,
  status: CheckinStatus,
  /** Poslat posle roka. */
  late: z.boolean(),
  submittedAt: z.iso.datetime().nullable(),
  /** Klijent može da pošalje ili izmeni (do kraja roka za kašnjenje). */
  canAnswer: z.boolean(),
  commentCount: z.number().int(),
});
export type CheckinInstanceSummary = z.infer<typeof CheckinInstanceSummary>;

export const CheckinInstance = CheckinInstanceSummary.extend({
  coach: Person,
  /** Poslato: pitanja u trenutku slanja; inače trenutna pitanja dodele. */
  questions: z.array(CheckinQuestion),
  answers: z.record(z.string(), CheckinAnswer).nullable(),
  /** Poslednji krajnji datum za slanje (zakasnelo). */
  answerUntil: DateOnly,
  comments: z.array(Comment),
});
export type CheckinInstance = z.infer<typeof CheckinInstance>;

export const AnswerCheckinBody = z.object({ answers: z.record(Key, CheckinAnswer) });
export type AnswerCheckinBody = z.infer<typeof AnswerCheckinBody>;

export const CheckinAssignmentDetail = z.object({
  assignment: CheckinAssignment,
  instances: z.array(CheckinInstanceSummary),
});
export type CheckinAssignmentDetail = z.infer<typeof CheckinAssignmentDetail>;

/** Klijent: šta treba popuniti (danas + zakasnelo) i skorašnja istorija. */
export const MyCheckins = z.object({
  open: z.array(CheckinInstanceSummary),
  recent: z.array(CheckinInstanceSummary),
  assignments: z.array(CheckinAssignment),
  reminderTime: z.string().nullable(),
});
export type MyCheckins = z.infer<typeof MyCheckins>;

/**
 * Napredak: svi rokovi do danas (sa statusom) i odgovori, za tabelu i poređenje perioda.
 * Pitanja: trenutna (redom), pa uklonjena koja imaju odgovore (`removed`); opcije su unija po ključu.
 */
export const CheckinProgress = z.object({
  questions: z.array(CheckinQuestion.extend({ removed: z.boolean() })),
  /** Rastuće po datumu. */
  entries: z.array(
    z.object({
      instanceId: z.uuid(),
      date: DateOnly,
      status: CheckinStatus,
      late: z.boolean(),
      answers: z.record(z.string(), CheckinAnswer).nullable(),
    }),
  ),
});
export type CheckinProgress = z.infer<typeof CheckinProgress>;

/** Trend: skala i broj, po ključu pitanja. */
export const CheckinTrend = z.object({
  series: z.array(
    z.object({
      key: Key,
      label: z.string(),
      type: z.enum(['SCALE', 'NUMBER']),
      unit: z.string().nullable(),
      points: z.array(z.object({ date: DateOnly, value: z.number(), instanceId: z.uuid() })),
    }),
  ),
});
export type CheckinTrend = z.infer<typeof CheckinTrend>;
