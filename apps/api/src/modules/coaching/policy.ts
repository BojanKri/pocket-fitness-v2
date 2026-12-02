import type { Db } from '../../db.js';

/**
 * Autorizacija trener ↔ klijent na jednom mestu.
 * - manage: aktivna veza (zakazivanje, planovi, izmene).
 * - view:   aktivna ili bivša veza (arhiva "Bivši klijenti", read-only – P13).
 */
export async function canCoachManageClient(db: Db, coachId: string, clientId: string): Promise<boolean> {
  const link = await db.coachClient.findFirst({
    where: { coachId, clientId, status: 'ACTIVE' },
    select: { id: true },
  });
  return !!link;
}

export async function canCoachViewClient(db: Db, coachId: string, clientId: string): Promise<boolean> {
  const link = await db.coachClient.findFirst({ where: { coachId, clientId }, select: { id: true } });
  return !!link;
}
