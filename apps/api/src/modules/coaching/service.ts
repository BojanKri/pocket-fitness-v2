import type { ClientSummary } from '@pf/contracts';
import type { Db } from '../../db.js';
import { conflict } from '../../lib/errors.js';
import { iso, isoOrNull } from '../../lib/time.js';
import { dateToDb, localDate } from '../../lib/tz.js';
import { notify } from '../notifications/service.js';

/**
 * Prekid saradnje (P13). Istorija ostaje; klijent je vidi read-only, trener u arhivi "Bivši klijenti".
 * Buduće zakazane sesije (od danas, zona klijenta) se otkazuju – bez posebne notifikacije po sesiji.
 */
export async function endCoaching(db: Db, linkId: string, endedById: string) {
  await db.$transaction(async (tx) => {
    const ended = await tx.coachClient.updateMany({
      where: { id: linkId, status: 'ACTIVE' },
      data: { status: 'ENDED', endedAt: new Date(), endedById },
    });
    if (ended.count === 0) throw conflict('Coaching is already ended');
    const link = await tx.coachClient.findUniqueOrThrow({
      where: { id: linkId },
      include: { coach: { select: { name: true } }, client: { select: { name: true, timezone: true } } },
    });
    await tx.trainingSession.updateMany({
      where: {
        coachId: link.coachId,
        clientId: link.clientId,
        status: 'SCHEDULED',
        date: { gte: dateToDb(localDate(new Date(), link.client.timezone)) },
      },
      data: {
        status: 'CANCELLED',
        cancelledAt: new Date(),
        cancelledById: endedById,
        cancelReason: 'COACHING_ENDED',
      },
    });
    // Check-in dodele se završavaju; neposlate instance od danas se brišu.
    const today = dateToDb(localDate(new Date(), link.client.timezone));
    await tx.checkinAssignment.updateMany({
      where: { coachId: link.coachId, clientId: link.clientId, status: { not: 'ENDED' } },
      data: { status: 'ENDED', endedAt: new Date() },
    });
    await tx.checkinInstance.deleteMany({
      where: {
        assignment: { coachId: link.coachId, clientId: link.clientId },
        submittedAt: null,
        dueDate: { gte: today },
      },
    });
    await tx.rescheduleRequest.updateMany({
      where: { status: 'PENDING', session: { coachId: link.coachId, clientId: link.clientId } },
      data: { status: 'CANCELLED' },
    });
    const byCoach = endedById === link.coachId;
    await notify(tx, [byCoach ? link.clientId : link.coachId], 'COACHING_ENDED', {
      byCoach,
      coachId: link.coachId,
      coachName: link.coach.name,
      clientId: link.clientId,
      clientName: link.client.name,
    });
  });
}

/** Aktivni klijenti, ili bivši (bez onih sa kojima je saradnja ponovo aktivna). */
export async function listClients(
  db: Db,
  coachId: string,
  status: 'ACTIVE' | 'ENDED',
): Promise<ClientSummary[]> {
  const links = await db.coachClient.findMany({
    where: { coachId, status },
    orderBy: status === 'ACTIVE' ? { client: { name: 'asc' } } : { endedAt: 'desc' },
    include: { client: { select: { id: true, name: true, email: true } } },
  });
  let rows = links;
  if (status === 'ENDED') {
    const active = new Set(
      (
        await db.coachClient.findMany({ where: { coachId, status: 'ACTIVE' }, select: { clientId: true } })
      ).map((l) => l.clientId),
    );
    const seen = new Set<string>();
    rows = links.filter((l) => !active.has(l.clientId) && !seen.has(l.clientId) && seen.add(l.clientId));
  }
  return rows.map((l) => ({
    id: l.client.id,
    name: l.client.name,
    email: l.client.email,
    status: l.status,
    startedAt: iso(l.startedAt),
    endedAt: isoOrNull(l.endedAt),
  }));
}
