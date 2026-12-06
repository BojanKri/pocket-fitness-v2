import type { ExerciseWeights, PreviousSets } from '@pf/contracts';
import type { Db } from '../../db.js';
import { dateToDb, dbToDate } from '../../lib/tz.js';

/** Upisane serije iz sesija koje nisu otkazane. */
const notCancelled = { status: { not: 'CANCELLED' as const } };

const setFields = {
  sessionId: true,
  exerciseId: true,
  exerciseKey: true,
  setIndex: true,
  reps: true,
  seconds: true,
  kg: true,
  session: { select: { date: true } },
} as const;

/**
 * Poslednje upisane serije za svaku vežbu (iz najskorije sesije klijenta u kojoj je vežba rađena).
 * `exclude`: sesija koja se ne računa i najkasniji datum (za "prošli put" u samoj sesiji).
 */
export async function lastSets(
  db: Db,
  clientId: string,
  exerciseIds: string[],
  exclude?: { sessionId: string; upTo: Date },
): Promise<Map<string, PreviousSets>> {
  const out = new Map<string, PreviousSets>();
  if (!exerciseIds.length) return out;
  const logs = await db.sessionSetLog.findMany({
    where: {
      clientId,
      exerciseId: { in: [...new Set(exerciseIds)] },
      ...(exclude ? { sessionId: { not: exclude.sessionId } } : {}),
      session: { ...notCancelled, ...(exclude ? { date: { lte: exclude.upTo } } : {}) },
    },
    select: setFields,
    orderBy: [{ session: { date: 'desc' } }, { updatedAt: 'desc' }],
    take: 2000,
  });
  const source = new Map<string, string>(); // exerciseId → sessionId:exerciseKey
  for (const l of logs) {
    const tag = `${l.sessionId}:${l.exerciseKey}`;
    if (!source.has(l.exerciseId)) {
      source.set(l.exerciseId, tag);
      out.set(l.exerciseId, { date: dbToDate(l.session.date), sets: [] });
    }
    if (source.get(l.exerciseId) !== tag) continue;
    out.get(l.exerciseId)!.sets.push({ setIndex: l.setIndex, reps: l.reps, seconds: l.seconds, kg: l.kg });
  }
  for (const p of out.values()) p.sets.sort((a, b) => a.setIndex - b.setIndex);
  return out;
}

/**
 * Korišćene težine po vežbama od datuma `from` (ili sve): za svaku vežbu treninzi od najnovijeg,
 * sa upisanim serijama. Vežbe: najčešće rađene prve, pa najskorije.
 */
export async function weightsFor(db: Db, clientId: string, from?: string): Promise<ExerciseWeights[]> {
  const logs = await db.sessionSetLog.findMany({
    where: { clientId, session: { ...notCancelled, ...(from ? { date: { gte: dateToDb(from) } } : {}) } },
    select: setFields,
    orderBy: [
      { session: { date: 'desc' } },
      { session: { createdAt: 'desc' } },
      { sessionId: 'asc' },
      { exerciseKey: 'asc' },
      { setIndex: 'asc' },
    ],
    take: 10_000,
  });
  const names = new Map(
    (
      await db.exercise.findMany({
        where: { id: { in: [...new Set(logs.map((l) => l.exerciseId))] } },
        select: { id: true, name: true },
      })
    ).map((e) => [e.id, e.name]),
  );
  const byExercise = new Map<string, ExerciseWeights>();
  for (const l of logs) {
    let ex = byExercise.get(l.exerciseId);
    if (!ex) {
      ex = { exerciseId: l.exerciseId, name: names.get(l.exerciseId) ?? '—', sessions: [] };
      byExercise.set(l.exerciseId, ex);
    }
    // Ista vežba dva puta u istoj sesiji = dva unosa (po ključu vežbe).
    let s = ex.sessions.at(-1);
    if (!s || s.sessionId !== l.sessionId || s.key !== l.exerciseKey) {
      s = { sessionId: l.sessionId, key: l.exerciseKey, date: dbToDate(l.session.date), sets: [] };
      ex.sessions.push(s);
    }
    s.sets.push({ setIndex: l.setIndex, reps: l.reps, seconds: l.seconds, kg: l.kg });
  }
  return [...byExercise.values()].sort(
    (a, b) =>
      b.sessions.length - a.sessions.length ||
      b.sessions[0]!.date.localeCompare(a.sessions[0]!.date) ||
      a.name.localeCompare(b.name),
  );
}
