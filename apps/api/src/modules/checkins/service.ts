import { randomBytes } from 'node:crypto';
import type {
  CheckinAnswer,
  CheckinAssignment as AssignmentDto,
  CheckinInstanceSummary,
  CheckinQuestion,
  CheckinQuestionInput,
  CheckinStats,
} from '@pf/contracts';
import type { Db, Prisma } from '../../db.js';
import { badRequest } from '../../lib/errors.js';
import { iso, isoOrNull } from '../../lib/time.js';
import { addDaysToDate, dateToDb, dbToDate, localDate } from '../../lib/tz.js';
import { canAnswer, dueDates, instanceStatus, nextDueDate } from './rules.js';

export const newKey = () => randomBytes(5).toString('hex');

/** Čuva postojeće ključeve (trend i odgovori prate pitanje po ključu), nove dodeljuje. */
export function normalizeQuestions(input: CheckinQuestionInput[]): CheckinQuestion[] {
  const used = new Set<string>();
  const keyOf = (given: string | undefined, set: Set<string>) => {
    const key = given && !set.has(given) ? given : newKey();
    set.add(key);
    return key;
  };
  return input.map((q) => {
    const choice = q.type === 'SINGLE' || q.type === 'MULTI';
    const optKeys = new Set<string>();
    return {
      key: keyOf(q.key, used),
      type: q.type,
      label: q.label.trim(),
      required: q.required ?? true,
      options: choice
        ? (q.options ?? []).map((o) => ({ key: keyOf(o.key, optKeys), label: o.label.trim() }))
        : [],
      unit: q.type === 'NUMBER' ? q.unit?.trim() || null : null,
    };
  });
}

const invalid = (label: string) => badRequest(`Invalid answer: ${label}`, 'VALIDATION');

/** Proverava i čisti odgovore prema pitanjima; nepoznati ključevi se odbacuju. */
export function validateAnswers(
  questions: CheckinQuestion[],
  answers: Record<string, CheckinAnswer>,
): Record<string, CheckinAnswer> {
  const out: Record<string, CheckinAnswer> = {};
  for (const q of questions) {
    let v = answers[q.key] ?? null;
    if (typeof v === 'string') v = v.trim() || null;
    if (Array.isArray(v) && v.length === 0) v = null;
    if (v === null) {
      if (q.required) throw invalid(q.label);
      out[q.key] = null;
      continue;
    }
    const keys = new Set(q.options.map((o) => o.key));
    switch (q.type) {
      case 'TEXT':
        if (typeof v !== 'string') throw invalid(q.label);
        break;
      case 'SINGLE':
        if (typeof v !== 'string' || !keys.has(v)) throw invalid(q.label);
        break;
      case 'MULTI':
        if (!Array.isArray(v) || v.some((k) => !keys.has(k))) throw invalid(q.label);
        v = [...new Set(v)];
        break;
      case 'SCALE':
        if (typeof v !== 'number' || !Number.isInteger(v) || v < 1 || v > 10) throw invalid(q.label);
        break;
      case 'NUMBER':
        if (typeof v !== 'number' || !Number.isFinite(v) || Math.abs(v) > 1_000_000) throw invalid(q.label);
        v = Math.round(v * 100) / 100;
        break;
    }
    out[q.key] = v;
  }
  return out;
}

// ---------- Instance ----------

export const assignmentInclude = {
  coach: { select: { id: true, name: true } },
  client: { select: { id: true, name: true, timezone: true } },
} satisfies Prisma.CheckinAssignmentInclude;
export type AssignmentRow = Prisma.CheckinAssignmentGetPayload<{ include: typeof assignmentInclude }>;

export const scheduleOf = (a: {
  recurrence: AssignmentRow['recurrence'];
  intervalDays: number | null;
  weekdays: number[];
  startDate: Date;
  endDate: Date | null;
}) => ({
  recurrence: a.recurrence,
  intervalDays: a.intervalDays,
  weekdays: a.weekdays,
  startDate: dbToDate(a.startDate),
  endDate: a.endDate ? dbToDate(a.endDate) : null,
});

/**
 * Pravi instance do "danas" (zona klijenta) za aktivne dodele. Idempotentno (unique + skipDuplicates);
 * pauzirane dodele ne napreduju, a nastavak preskače period pauze (generatedThrough = juče).
 */
export async function ensureInstances(
  db: Db,
  where: Prisma.CheckinAssignmentWhereInput = {},
  now = new Date(),
) {
  // Najkasniji mogući lokalni datum (UTC+14) – grubi filter, tačno po zoni ispod.
  const latest = dateToDb(addDaysToDate(now.toISOString().slice(0, 10), 1));
  const rows = await db.checkinAssignment.findMany({
    where: {
      ...where,
      status: 'ACTIVE',
      startDate: { lte: latest },
      OR: [{ generatedThrough: null }, { generatedThrough: { lt: latest } }],
    },
    select: {
      id: true,
      clientId: true,
      recurrence: true,
      intervalDays: true,
      weekdays: true,
      startDate: true,
      endDate: true,
      generatedThrough: true,
      client: { select: { timezone: true } },
    },
  });
  let created = 0;
  for (const a of rows) {
    const today = localDate(now, a.client.timezone);
    const s = scheduleOf(a);
    const from = a.generatedThrough ? addDaysToDate(dbToDate(a.generatedThrough), 1) : s.startDate;
    if (from > today) continue;
    const dates = dueDates(s, from, today);
    if (dates.length) {
      const r = await db.checkinInstance.createMany({
        data: dates.map((d) => ({ assignmentId: a.id, clientId: a.clientId, dueDate: dateToDb(d) })),
        skipDuplicates: true,
      });
      created += r.count;
    }
    await db.checkinAssignment.update({ where: { id: a.id }, data: { generatedThrough: dateToDb(today) } });
  }
  return { created };
}

/** Briše neposlate instance od danas (pauza, kraj, izmena rasporeda); prošle ostaju (kasne/propuštene). */
export async function dropOpenFrom(db: Prisma.TransactionClient | Db, assignmentId: string, today: string) {
  await db.checkinInstance.deleteMany({
    where: { assignmentId, submittedAt: null, dueDate: { gte: dateToDb(today) } },
  });
}

type InstanceLike = { dueDate: Date; submittedAt: Date | null; late: boolean };

export function statsOf(instances: InstanceLike[], today: string): CheckinStats {
  const stats = { submitted: 0, late: 0, missed: 0, open: 0 };
  for (const i of instances) {
    const st = instanceStatus({ dueDate: dbToDate(i.dueDate), submitted: !!i.submittedAt }, today);
    if (st === 'SUBMITTED') {
      stats.submitted++;
      if (i.late) stats.late++;
    } else if (st === 'MISSED') stats.missed++;
    else stats.open++;
  }
  return stats;
}

export function assignmentDto(
  row: AssignmentRow,
  instances: InstanceLike[],
  now = new Date(),
): AssignmentDto {
  const today = localDate(now, row.client.timezone);
  const s = scheduleOf(row);
  const ended = row.status === 'ENDED' || (!!s.endDate && s.endDate < today);
  return {
    ...s,
    id: row.id,
    name: row.name,
    coach: row.coach,
    client: { id: row.client.id, name: row.client.name },
    status: ended ? 'ENDED' : row.status,
    questions: row.questions as unknown as CheckinQuestion[],
    version: row.version,
    templateId: row.templateId,
    stats: statsOf(instances, today),
    nextDue: row.status === 'ACTIVE' && !ended ? nextDueDate(s, today) : null,
    createdAt: iso(row.createdAt),
  };
}

export const instanceInclude = {
  assignment: { select: { id: true, name: true, coachId: true, questions: true, status: true } },
  client: { select: { id: true, name: true, timezone: true } },
  _count: { select: { comments: true } },
} satisfies Prisma.CheckinInstanceInclude;
export type InstanceRow = Prisma.CheckinInstanceGetPayload<{ include: typeof instanceInclude }>;

export function instanceSummary(row: InstanceRow, now = new Date()): CheckinInstanceSummary {
  const today = localDate(now, row.client.timezone);
  const due = dbToDate(row.dueDate);
  return {
    id: row.id,
    assignmentId: row.assignmentId,
    name: row.assignment.name,
    client: { id: row.client.id, name: row.client.name },
    dueDate: due,
    status: instanceStatus({ dueDate: due, submitted: !!row.submittedAt }, today),
    late: row.late,
    submittedAt: isoOrNull(row.submittedAt),
    canAnswer: canAnswer(due, today),
    commentCount: row._count.comments,
  };
}

// ---------- Napredak ----------

/** Koliko poslednjih rokova ulazi u napredak (svaki dan ≈ 2 godine). */
export const PROGRESS_LIMIT = 730;

/**
 * Pitanja za napredak: trenutna (redom), pa uklonjena koja imaju bar jedan odgovor, uz oznaku `removed`.
 * Opcije su unija po ključu (stare opcije ostaju da bi stari odgovori imali naziv); važi najnoviji naziv.
 * `snapshots` i `answers` su poređani od najstarijeg ka najnovijem.
 */
export function mergeQuestions(
  current: CheckinQuestion[],
  snapshots: (CheckinQuestion[] | null)[],
  answers: (Record<string, CheckinAnswer> | null)[],
): (CheckinQuestion & { removed: boolean })[] {
  const answered = new Set<string>();
  for (const a of answers)
    for (const [k, v] of Object.entries(a ?? {}))
      if (v !== null && v !== '' && !(Array.isArray(v) && !v.length)) answered.add(k);

  const out = new Map<string, CheckinQuestion & { removed: boolean }>(
    current.map((q) => [q.key, { ...q, options: [...q.options], removed: false }]),
  );
  // Od najnovijeg ka najstarijem: prvi naziv koji vidimo je najnoviji.
  for (const snap of [...snapshots].reverse()) {
    for (const q of snap ?? []) {
      const known = out.get(q.key);
      if (!known) {
        if (answered.has(q.key)) out.set(q.key, { ...q, options: [...q.options], removed: true });
        continue;
      }
      if (known.type !== q.type) continue;
      for (const o of q.options)
        if (!known.options.some((k) => k.key === o.key)) known.options.push({ ...o });
    }
  }
  return [...out.values()];
}
