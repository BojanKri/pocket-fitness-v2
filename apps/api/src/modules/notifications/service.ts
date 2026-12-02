import type { NotificationType } from '@pf/contracts';
import type { Db } from '../../db.js';
import { CHANNEL } from './dispatcher.js';

type Tx = Pick<Db, 'notification' | 'user' | '$executeRaw'>;

/**
 * Upisuje in-app notifikacije i javlja ih preko pg_notify. Postgres isporučuje NOTIFY tek posle
 * commit-a, pa SSE i push (dispatcher.ts) nikad ne pošalju nešto što je transakcija poništila.
 * Pravilo: korisnik ne dobija notifikaciju za sopstvenu akciju – pozivalac ne šalje sebi.
 */
export async function notify(
  db: Tx,
  userIds: string[],
  type: NotificationType,
  data: Record<string, unknown>,
) {
  if (userIds.length === 0) return;
  const rows = await db.notification.createManyAndReturn({
    data: userIds.map((userId) => ({ userId, type, data: data as object })),
    select: { id: true },
  });
  // Payload NOTIFY-a je ograničen na 8000 bajtova – šaljemo samo id-jeve, u paketima.
  for (let i = 0; i < rows.length; i += 100) {
    const ids = JSON.stringify(rows.slice(i, i + 100).map((r) => r.id));
    await db.$executeRaw`SELECT pg_notify(${CHANNEL}, ${ids})`;
  }
}

export async function notifyAdmins(
  db: Tx,
  type: NotificationType,
  data: Record<string, unknown>,
  exceptUserId?: string,
) {
  const admins = await db.user.findMany({ where: { isAdmin: true }, select: { id: true } });
  await notify(
    db,
    admins.map((a) => a.id).filter((id) => id !== exceptUserId),
    type,
    data,
  );
}
