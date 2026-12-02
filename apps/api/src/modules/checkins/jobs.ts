import type { Db } from '../../db.js';
import { addDaysToDate, dateToDb, localDate, localTime } from '../../lib/tz.js';
import { notify } from '../notifications/service.js';
import { ensureInstances } from './service.js';

/** Podsetnik se šalje u roku od 3 h posle zadatog vremena (ako je server bio ugašen – ne kasnije). */
const WINDOW_MIN = 180;
const toMin = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/**
 * Check-in poslovi (P15): pravi današnje instance za aktivne dodele i šalje jutarnji podsetnik
 * (podrazumevano 07:00, klijent menja ili isključuje) ako ima šta da se popuni – jednom dnevno.
 */
export async function runCheckinJobs(db: Db, now = new Date()) {
  const { created } = await ensureInstances(db, {}, now);
  const rows = await db.clientProfile.findMany({
    where: {
      checkinReminderTime: { not: null },
      user: { checkinInstances: { some: { submittedAt: null } } },
    },
    select: { userId: true, checkinReminderTime: true, user: { select: { timezone: true } } },
  });
  let sent = 0;
  for (const r of rows) {
    const tz = r.user.timezone;
    const diff = toMin(localTime(now, tz)) - toMin(r.checkinReminderTime!);
    if (diff < 0 || diff > WINDOW_MIN) continue;
    const todayStr = localDate(now, tz);
    const today = dateToDb(todayStr);
    // Otvoreno: rok danas ili zakasnelo (prethodna 2 dana).
    const count = await db.checkinInstance.count({
      where: {
        clientId: r.userId,
        submittedAt: null,
        dueDate: { gte: dateToDb(addDaysToDate(todayStr, -2)), lte: today },
      },
    });
    if (count === 0) continue;
    await db.$transaction(async (tx) => {
      const claimed = await tx.clientProfile.updateMany({
        where: {
          userId: r.userId,
          OR: [{ checkinReminderSentOn: null }, { checkinReminderSentOn: { lt: today } }],
        },
        data: { checkinReminderSentOn: today },
      });
      if (claimed.count === 0) return;
      await notify(tx, [r.userId], 'CHECKIN_REMINDER', { count });
      sent++;
    });
  }
  return { created, sent };
}
