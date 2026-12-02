import type { Db } from '../../db.js';
import { addDaysToDate, dateToDb, dbToDate, endOfLocalDay } from '../../lib/tz.js';
import { notify } from '../notifications/service.js';
import { isAutoMissed } from './rules.js';
import { runNutritionJobs } from '../nutrition/jobs.js';
import { runCheckinJobs } from '../checkins/jobs.js';
import { sessionData, summaryInclude } from './service.js';

const REMINDER_MIN = 30;
const OUTCOME_AFTER_MS = 24 * 3600_000;

/**
 * Periodični poslovi sesija (P10). Svaki korak "prisvaja" red uslovnim UPDATE-om, pa je bezbedno
 * i kad se pokrene dvaput ili na više instanci (nema duplih notifikacija).
 * - samostalni trening nezavršen do 23:59 (zona klijenta) → propušten; obaveštava oba;
 * - klijentu podsetnik 30 min pre početka;
 * - treneru podsetnik "Označi ishod" 24 h posle termina uživo/online sesije koja je ostala "zakazana".
 */
export async function runSessionJobs(db: Db, now = new Date()) {
  const result = { missed: 0, reminders: 0, outcomeReminders: 0 };
  // Najkasnija moguća "lokalna" granica: datum pre sutrašnjeg UTC (zone idu do UTC+14).
  const latestDate = dateToDb(addDaysToDate(now.toISOString().slice(0, 10), 1));

  const selfGuided = await db.trainingSession.findMany({
    where: { type: 'SELF_GUIDED', status: 'SCHEDULED', date: { lte: latestDate } },
    include: summaryInclude,
  });
  for (const s of selfGuided) {
    if (!isAutoMissed({ type: s.type, status: s.status, date: dbToDate(s.date) }, now, s.client.timezone))
      continue;
    await db.$transaction(async (tx) => {
      const r = await tx.trainingSession.updateMany({
        where: { id: s.id, status: 'SCHEDULED' },
        data: { status: 'MISSED', missedAt: now, missedById: null },
      });
      if (r.count === 0) return;
      await notify(tx, [s.clientId], 'SESSION_MISSED', sessionData(s, { variant: 'client', auto: true }));
      await notify(tx, [s.coachId], 'SESSION_MISSED', sessionData(s, { variant: 'coach', auto: true }));
      result.missed++;
    });
  }

  const soon = await db.trainingSession.findMany({
    where: {
      status: 'SCHEDULED',
      clientReminderSentAt: null,
      startAt: { gt: now, lte: new Date(now.getTime() + REMINDER_MIN * 60_000) },
    },
    include: summaryInclude,
  });
  for (const s of soon) {
    await db.$transaction(async (tx) => {
      const r = await tx.trainingSession.updateMany({
        where: { id: s.id, clientReminderSentAt: null },
        data: { clientReminderSentAt: now },
      });
      if (r.count === 0) return;
      await notify(tx, [s.clientId], 'SESSION_REMINDER', sessionData(s));
      result.reminders++;
    });
  }

  const outcome = await db.trainingSession.findMany({
    where: {
      type: { in: ['IN_PERSON', 'ONLINE_LIVE'] },
      status: 'SCHEDULED',
      coachReminderSentAt: null,
      date: { lte: latestDate },
      OR: [{ endAt: { lte: new Date(now.getTime() - OUTCOME_AFTER_MS) } }, { endAt: null }],
    },
    include: summaryInclude,
  });
  for (const s of outcome) {
    const end = s.endAt ?? endOfLocalDay(dbToDate(s.date), s.client.timezone);
    if (now.getTime() - end.getTime() < OUTCOME_AFTER_MS) continue;
    await db.$transaction(async (tx) => {
      const r = await tx.trainingSession.updateMany({
        where: { id: s.id, coachReminderSentAt: null, status: 'SCHEDULED' },
        data: { coachReminderSentAt: now },
      });
      if (r.count === 0) return;
      await notify(tx, [s.coachId], 'SESSION_OUTCOME_REMINDER', sessionData(s));
      result.outcomeReminders++;
    });
  }
  return result;
}

/** Pokreće poslove svakog minuta (bez preklapanja). */
export function startSessionJobs(db: Db, log: { warn: (o: object, m: string) => void }) {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await runSessionJobs(db);
      await runNutritionJobs(db);
      await runCheckinJobs(db);
    } catch (err) {
      log.warn({ err }, 'session jobs failed');
    } finally {
      running = false;
    }
  };
  const timer = setInterval(() => void tick(), 60_000);
  void tick();
  return () => clearInterval(timer);
}
