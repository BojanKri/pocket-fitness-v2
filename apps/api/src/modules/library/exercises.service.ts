import type { z } from 'zod';
import type { Exercise as ExerciseDto, ExerciseListQuery } from '@pf/contracts';
import type { Db, Prisma } from '../../db.js';
import type { AuthContext } from '../../types.js';
import { iso } from '../../lib/time.js';

type Row = Prisma.ExerciseGetPayload<object>;

/**
 * Ko vidi koje vežbe (P19):
 * - trener: zajedničke + svoje;
 * - klijent: zajedničke + vežbe svog aktivnog trenera (read-only);
 * - admin uređuje zajedničke.
 */
export async function visibleOwnerIds(db: Db, auth: AuthContext): Promise<(string | null)[]> {
  if (auth.role === 'COACH') return [null, auth.userId];
  const link = await db.coachClient.findFirst({
    where: { clientId: auth.userId, status: 'ACTIVE' },
    select: { coachId: true },
  });
  return link ? [null, link.coachId] : [null];
}

export function ownerFilter(ownerIds: (string | null)[]): Prisma.ExerciseWhereInput {
  const ids = ownerIds.filter((x): x is string => x !== null);
  return {
    OR: [
      ...(ownerIds.includes(null) ? [{ ownerId: null }] : []),
      ...(ids.length ? [{ ownerId: { in: ids } }] : []),
    ],
  };
}

export const canEditExercise = (row: Pick<Row, 'ownerId'>, auth: AuthContext) =>
  row.ownerId === null ? auth.isAdmin : row.ownerId === auth.userId;

export function toExerciseDto(row: Row, auth: AuthContext, myCopyId: string | null = null): ExerciseDto {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    muscles: row.muscles,
    pattern: row.pattern,
    equipment: row.equipment,
    videoUrl: row.videoUrl,
    source: row.ownerId === null ? 'SHARED' : 'MINE',
    editable: canEditExercise(row, auth),
    myCopyId,
    archived: row.archivedAt !== null,
    updatedAt: iso(row.updatedAt),
  };
}

/** Lista za biblioteku i picker. Zajednička vežba koju je trener kopirao prikazuje se samo kao njegova kopija. */
export async function listExercises(
  db: Db,
  auth: AuthContext,
  q: z.output<typeof ExerciseListQuery>,
): Promise<ExerciseDto[]> {
  const owners = await visibleOwnerIds(db, auth);
  const scoped =
    q.source === 'SHARED'
      ? owners.filter((o) => o === null)
      : q.source === 'MINE'
        ? owners.filter((o) => o !== null)
        : owners;
  if (scoped.length === 0) return [];

  const rows = await db.exercise.findMany({
    where: {
      AND: [
        ownerFilter(scoped),
        q.archived ? { archivedAt: { not: null } } : { archivedAt: null },
        q.q ? { name: { contains: q.q, mode: 'insensitive' } } : {},
        q.muscle ? { muscles: { has: q.muscle } } : {},
        q.pattern ? { pattern: q.pattern } : {},
        q.equipment ? { equipment: q.equipment } : {},
      ],
    },
    orderBy: { name: 'asc' },
    take: 500,
  });

  let copies = new Map<string, string>();
  if (auth.role === 'COACH') {
    const mine = await db.exercise.findMany({
      where: { ownerId: auth.userId, copiedFromId: { not: null }, archivedAt: null },
      select: { id: true, copiedFromId: true },
    });
    copies = new Map(mine.map((c) => [c.copiedFromId!, c.id]));
  }
  return rows
    .filter((r) => !(r.ownerId === null && copies.has(r.id) && q.source !== 'SHARED'))
    .map((r) => toExerciseDto(r, auth, r.ownerId === null ? (copies.get(r.id) ?? null) : null));
}
