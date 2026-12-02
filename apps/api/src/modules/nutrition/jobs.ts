import type { Db } from '../../db.js';
import { dateToDb, localDate, localTime } from '../../lib/tz.js';
import { notify } from '../notifications/service.js';

/** Podsetnik se šalje u roku od 3 h posle zadatog vremena (ako je server bio ugašen – ne kasnije). */
const WINDOW_MIN = 180;
const toMin = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/**
 * Jutarnji podsetnik za ishranu (podrazumevano 07:00, klijent menja ili isključuje) – samo klijentima
 * sa aktivnim planom; jednom dnevno (uslovni UPDATE "prisvaja" dan).
 */
export async function runNutritionJobs(db: Db, now = new Date()) {
  const rows = await db.clientProfile.findMany({
    where: {
      nutritionReminderTime: { not: null },
      user: { clientMealPlans: { some: { status: 'ACTIVE' } } },
    },
    select: { userId: true, nutritionReminderTime: true, user: { select: { timezone: true } } },
  });
  let sent = 0;
  for (const r of rows) {
    const tz = r.user.timezone;
    const diff = toMin(localTime(now, tz)) - toMin(r.nutritionReminderTime!);
    if (diff < 0 || diff > WINDOW_MIN) continue;
    const today = dateToDb(localDate(now, tz));
    await db.$transaction(async (tx) => {
      const claimed = await tx.clientProfile.updateMany({
        where: {
          userId: r.userId,
          OR: [{ nutritionReminderSentOn: null }, { nutritionReminderSentOn: { lt: today } }],
        },
        data: { nutritionReminderSentOn: today },
      });
      if (claimed.count === 0) return;
      await notify(tx, [r.userId], 'NUTRITION_REMINDER', {});
      sent++;
    });
  }
  return { sent };
}
