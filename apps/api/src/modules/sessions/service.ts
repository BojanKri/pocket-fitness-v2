import { randomBytes } from 'node:crypto';
import type {
  ExerciseTarget,
  NotificationType,
  PreviousSets,
  SessionDetail,
  SessionSummary,
  SessionWorkout,
} from '@pf/contracts';
import type { Db, Prisma } from '../../db.js';
import { AppError, notFound } from '../../lib/errors.js';
import { iso, isoOrNull } from '../../lib/time.js';
import { dbToDate } from '../../lib/tz.js';
import { notify } from '../notifications/service.js';
import { permissions, type RuleSession } from './rules.js';

type Tx = Pick<Db, 'notification' | 'user' | '$executeRaw'>;

export const summaryInclude = {
  coach: { select: { id: true, name: true } },
  client: { select: { id: true, name: true, timezone: true } },
  _count: {
    select: { checks: true, comments: true, rescheduleRequests: { where: { status: 'PENDING' } } },
  },
} satisfies Prisma.TrainingSessionInclude;

export const detailInclude = {
  ...summaryInclude,
  checks: { select: { exerciseKey: true } },
  setLogs: {
    select: { exerciseKey: true, setIndex: true, reps: true, seconds: true, kg: true },
    orderBy: [{ exerciseKey: 'asc' }, { setIndex: 'asc' }],
  },
  comments: { orderBy: { createdAt: 'asc' }, include: { author: { select: { id: true, name: true } } } },
  rescheduleRequests: { where: { status: 'PENDING' }, orderBy: { createdAt: 'desc' }, take: 1 },
} satisfies Prisma.TrainingSessionInclude;

type SummaryRow = Prisma.TrainingSessionGetPayload<{ include: typeof summaryInclude }>;
type DetailRow = Prisma.TrainingSessionGetPayload<{ include: typeof detailInclude }>;

/** Kopija treninga iz sesije; starije kopije nemaju `target` (dopuni se null). */
export function workoutOf(row: { workout: unknown }): SessionWorkout | null {
  const w = (row.workout ?? null) as SessionWorkout | null;
  if (!w) return null;
  return {
    ...w,
    blocks: w.blocks.map((b) => ({
      ...b,
      items: b.items.map((i) => ({
        ...i,
        exercises: i.exercises.map((e) => ({ ...e, target: e.target ?? null })),
      })),
    })),
  };
}

/** Sve vežbe iz kopije treninga (ključ → vežba). */
export const sessionExercises = (w: SessionWorkout | null) =>
  w ? w.blocks.flatMap((b) => b.items.flatMap((i) => i.exercises)) : [];
const exerciseCount = (w: SessionWorkout | null) =>
  w ? w.blocks.reduce((n, b) => n + b.items.reduce((m, i) => m + i.exercises.length, 0), 0) : 0;

export function toSummary(row: SummaryRow): SessionSummary {
  const w = workoutOf(row);
  return {
    id: row.id,
    type: row.type,
    status: row.status,
    date: dbToDate(row.date),
    startAt: isoOrNull(row.startAt),
    endAt: isoOrNull(row.endAt),
    title: row.title,
    workoutName: w?.name ?? null,
    coach: row.coach,
    client: { id: row.client.id, name: row.client.name },
    meetingUrl: row.meetingUrl,
    progress: { done: row._count.checks, total: exerciseCount(w) },
    commentCount: row._count.comments,
    pendingReschedule: row._count.rescheduleRequests > 0,
  };
}

export const ruleSession = (row: SummaryRow): RuleSession => ({
  type: row.type,
  status: row.status,
  date: dbToDate(row.date),
  startAt: row.startAt,
  endAt: row.endAt,
  coachId: row.coachId,
  clientId: row.clientId,
  hasPendingRequest: row._count.rescheduleRequests > 0,
});

export function toDetail(
  row: DetailRow,
  viewerId: string,
  now = new Date(),
  previous: Record<string, PreviousSets> = {},
): SessionDetail {
  const req = row.rescheduleRequests[0];
  return {
    ...toSummary(row),
    notes: row.notes,
    workout: workoutOf(row),
    checks: row.checks.map((c) => c.exerciseKey),
    sets: row.setLogs,
    previous,
    feedback:
      row.feedbackAt && row.feedbackRpe !== null
        ? {
            rpe: row.feedbackRpe,
            feeling: row.feedbackFeeling,
            durationMin: row.feedbackDurationMin,
            note: row.feedbackNote,
            at: iso(row.feedbackAt),
          }
        : null,
    comments: row.comments.map((c) => ({
      id: c.id,
      author: c.author,
      body: c.body,
      createdAt: iso(c.createdAt),
      editedAt: isoOrNull(c.editedAt),
      mine: c.authorId === viewerId,
    })),
    pendingRequest: req
      ? {
          id: req.id,
          status: req.status,
          date: dbToDate(req.date),
          startAt: isoOrNull(req.startAt),
          endAt: isoOrNull(req.endAt),
          message: req.message,
          createdAt: iso(req.createdAt),
        }
      : null,
    completedAt: isoOrNull(row.completedAt),
    cancelledAt: isoOrNull(row.cancelledAt),
    cancelReason: row.cancelReason,
    missedAt: isoOrNull(row.missedAt),
    missedAuto: row.missedAt !== null && row.missedById === null,
    can: permissions(ruleSession(row), { userId: viewerId }, now, row.client.timezone),
  };
}

/** Sesija koju korisnik sme da vidi (trener ili klijent te sesije). */
export async function loadForUser(db: Db, userId: string, id: string): Promise<DetailRow> {
  const row = await db.trainingSession.findFirst({
    where: { id, OR: [{ coachId: userId }, { clientId: userId }] },
    include: detailInclude,
  });
  if (!row) throw notFound('Session not found');
  return row;
}

/**
 * "Prošli put": za svaku vežbu iz sesije – serije iste vežbe iz poslednje ranije sesije klijenta
 * u kojoj su upisane (po ključu vežbe u ovoj sesiji).
 */
export async function previousSets(
  db: Db,
  row: Pick<DetailRow, 'id' | 'clientId' | 'date' | 'workout'>,
): Promise<Record<string, PreviousSets>> {
  const exercises = sessionExercises(workoutOf(row));
  if (!exercises.length) return {};
  const logs = await db.sessionSetLog.findMany({
    where: {
      clientId: row.clientId,
      exerciseId: { in: [...new Set(exercises.map((e) => e.exerciseId))] },
      sessionId: { not: row.id },
      session: { date: { lte: row.date }, status: { not: 'CANCELLED' } },
    },
    select: {
      sessionId: true,
      exerciseId: true,
      exerciseKey: true,
      setIndex: true,
      reps: true,
      seconds: true,
      kg: true,
      session: { select: { date: true } },
    },
    orderBy: [{ session: { date: 'desc' } }, { updatedAt: 'desc' }],
    take: 1000,
  });
  const byExercise = new Map<string, PreviousSets>();
  const source = new Map<string, string>(); // exerciseId → sessionId:exerciseKey
  for (const l of logs) {
    const tag = `${l.sessionId}:${l.exerciseKey}`;
    if (!source.has(l.exerciseId)) {
      source.set(l.exerciseId, tag);
      byExercise.set(l.exerciseId, { date: dbToDate(l.session.date), sets: [] });
    }
    if (source.get(l.exerciseId) !== tag) continue;
    byExercise
      .get(l.exerciseId)!
      .sets.push({ setIndex: l.setIndex, reps: l.reps, seconds: l.seconds, kg: l.kg });
  }
  const out: Record<string, PreviousSets> = {};
  for (const e of exercises) {
    const p = byExercise.get(e.exerciseId);
    if (p) out[e.key] = { ...p, sets: [...p.sets].sort((a, b) => a.setIndex - b.setIndex) };
  }
  return out;
}

/** Detalj sesije sa "prošli put" (jedan dodatni upit). */
export async function detailFor(db: Db, row: DetailRow, viewerId: string, now = new Date()) {
  return toDetail(row, viewerId, now, await previousSets(db, row));
}

export const notAllowed = () =>
  new AppError(403, 'SESSION_ACTION_NOT_ALLOWED', 'This action is not allowed now');
export const invalidTime = () => new AppError(400, 'INVALID_TIME', 'Choose a time in the future');

/** Kopija šablona za sesiju; svaka vežba dobija stabilan ključ za čekiranje. */
export async function snapshotFromTemplate(
  db: Db,
  coachId: string,
  templateId: string,
): Promise<SessionWorkout> {
  const t = await db.workoutTemplate.findFirst({
    where: { id: templateId, ownerId: coachId },
    include: {
      blocks: {
        orderBy: { position: 'asc' },
        include: {
          items: {
            orderBy: { position: 'asc' },
            include: {
              exercises: {
                orderBy: { position: 'asc' },
                include: { exercise: { select: { id: true, name: true, videoUrl: true } } },
              },
            },
          },
        },
      },
    },
  });
  if (!t) throw notFound('Workout not found');
  return {
    name: t.name,
    description: t.description,
    focuses: t.focuses,
    blocks: t.blocks.map((b) => ({
      title: b.title,
      items: b.items.map((it) => ({
        note: it.note,
        exercises: it.exercises.map((e) => ({
          key: randomBytes(6).toString('base64url'),
          exerciseId: e.exercise.id,
          name: e.exercise.name,
          videoUrl: e.exercise.videoUrl,
          prescription: e.prescription,
          target: (e.target ?? null) as ExerciseTarget | null,
        })),
      })),
    })),
  };
}

/** Podaci za tekst notifikacije o sesiji (web i push ih formatiraju po jeziku i zoni primaoca). */
export function sessionData(
  row: Pick<SummaryRow, 'id' | 'type' | 'title' | 'date' | 'startAt' | 'coach' | 'client' | 'workout'>,
  extra: Record<string, unknown> = {},
) {
  return {
    sessionId: row.id,
    sessionType: row.type,
    what: row.title ?? workoutOf(row)?.name ?? null,
    date: dbToDate(row.date),
    startAt: isoOrNull(row.startAt),
    coachName: row.coach.name,
    clientName: row.client.name,
    ...extra,
  };
}

/** Obaveštava "drugu stranu" (nikad onoga ko je akciju napravio). */
export async function notifyOther(
  db: Tx,
  row: Pick<SummaryRow, 'coachId' | 'clientId'>,
  actorId: string,
  type: NotificationType,
  data: Record<string, unknown>,
) {
  const to = actorId === row.coachId ? row.clientId : row.coachId;
  await notify(db, [to], type, { ...data, variant: actorId === row.coachId ? 'byCoach' : 'byClient' });
}
