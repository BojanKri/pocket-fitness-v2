import { INACTIVE_DAYS, type AttentionItem, type ClientDetail } from '@pf/contracts';
import type { Db } from '../../db.js';
import { notFound } from '../../lib/errors.js';
import { iso, isoOrNull } from '../../lib/time.js';
import { addDaysToDate, dateToDb, dbToDate, localDate } from '../../lib/tz.js';
import { ensureInstances, instanceInclude, instanceSummary } from '../checkins/service.js';
import { LATE_DAYS } from '../checkins/rules.js';
import { summaryInclude, toSummary } from '../sessions/service.js';
import { toClientProfile } from '../users/routes.js';

const DAY = 86_400_000;
/** Neoznačeni ishodi i neviđeni odgovori stariji od ovoga se ne prikazuju. */
const LOOKBACK_DAYS = 30;

/**
 * "Traži pažnju" za trenera (Faza 6): zahtevi za pomeranje, sesije bez ishoda,
 * novi check-in odgovori i klijenti neaktivni INACTIVE_DAYS+ dana.
 */
export async function coachAttention(db: Db, coachId: string, now = new Date()): Promise<AttentionItem[]> {
  const since = new Date(now.getTime() - LOOKBACK_DAYS * DAY);
  const latest = dateToDb(addDaysToDate(now.toISOString().slice(0, 10), 1));

  const [requests, outcomeCandidates, checkins, links] = await Promise.all([
    db.trainingSession.findMany({
      where: { coachId, status: 'SCHEDULED', rescheduleRequests: { some: { status: 'PENDING' } } },
      include: summaryInclude,
      orderBy: [{ date: 'asc' }, { startAt: 'asc' }],
    }),
    db.trainingSession.findMany({
      where: {
        coachId,
        status: 'SCHEDULED',
        type: { in: ['IN_PERSON', 'ONLINE_LIVE'] },
        date: { gte: dateToDb(since.toISOString().slice(0, 10)), lte: latest },
        rescheduleRequests: { none: { status: 'PENDING' } },
      },
      include: summaryInclude,
      orderBy: [{ date: 'asc' }, { startAt: 'asc' }],
    }),
    db.checkinInstance.findMany({
      where: {
        assignment: { coachId },
        submittedAt: { not: null, gte: since },
        coachSeenAt: null,
      },
      include: instanceInclude,
      orderBy: { submittedAt: 'desc' },
      take: 20,
    }),
    db.coachClient.findMany({
      where: { coachId, status: 'ACTIVE' },
      select: { startedAt: true, client: { select: { id: true, name: true, lastActiveAt: true } } },
    }),
  ]);

  const outcome = outcomeCandidates.filter((s) =>
    s.endAt ? s.endAt <= now : dbToDate(s.date) < localDate(now, s.client.timezone),
  );

  const inactive = links
    .map((l) => {
      const ref = Math.max(l.startedAt.getTime(), l.client.lastActiveAt?.getTime() ?? 0);
      return {
        client: { id: l.client.id, name: l.client.name },
        lastActiveAt: isoOrNull(l.client.lastActiveAt),
        days: Math.floor((now.getTime() - ref) / DAY),
      };
    })
    .filter((x) => x.days >= INACTIVE_DAYS)
    .sort((a, b) => b.days - a.days);

  return [
    ...requests.map((s) => ({ kind: 'RESCHEDULE' as const, session: toSummary(s) })),
    ...outcome.map((s) => ({ kind: 'OUTCOME' as const, session: toSummary(s) })),
    ...checkins.map((i) => ({ kind: 'CHECKIN' as const, instance: instanceSummary(i, now) })),
    ...inactive.map((x) => ({ kind: 'INACTIVE' as const, ...x })),
  ];
}

/** Profil klijenta kod trenera: podaci, statistika (30 dana), aktivni plan, napomene. */
export async function clientDetail(
  db: Db,
  coachId: string,
  clientId: string,
  now = new Date(),
): Promise<ClientDetail> {
  const link = await db.coachClient.findFirst({
    where: { coachId, clientId },
    orderBy: { startedAt: 'desc' },
    include: {
      client: {
        select: {
          id: true,
          name: true,
          email: true,
          timezone: true,
          lastActiveAt: true,
          clientProfile: true,
        },
      },
    },
  });
  if (!link) throw notFound('Client not found');
  const tz = link.client.timezone;
  const today = localDate(now, tz);
  const from = dateToDb(addDaysToDate(today, -30));
  await ensureInstances(db, { coachId, clientId }, now);

  const [completed, missed, upcoming, instances, logDays, plan, activeCheckins] = await Promise.all([
    db.trainingSession.count({ where: { coachId, clientId, status: 'COMPLETED', date: { gte: from } } }),
    db.trainingSession.count({ where: { coachId, clientId, status: 'MISSED', date: { gte: from } } }),
    db.trainingSession.count({
      where: { coachId, clientId, status: 'SCHEDULED', date: { gte: dateToDb(today) } },
    }),
    db.checkinInstance.findMany({
      where: { clientId, assignment: { coachId }, dueDate: { gte: from, lte: dateToDb(today) } },
      select: { dueDate: true, submittedAt: true },
    }),
    db.foodLogEntry.groupBy({
      by: ['date'],
      where: { clientId, date: { gte: dateToDb(addDaysToDate(today, -6)), lte: dateToDb(today) } },
    }),
    db.mealPlan.findFirst({
      where: { coachId, clientId, status: 'ACTIVE' },
      select: { id: true, name: true },
    }),
    db.checkinAssignment.count({ where: { coachId, clientId, status: { in: ['ACTIVE', 'PAUSED'] } } }),
  ]);
  const lastOpen = addDaysToDate(today, -LATE_DAYS);

  return {
    id: link.client.id,
    name: link.client.name,
    email: link.client.email,
    timezone: tz,
    status: link.status,
    startedAt: iso(link.startedAt),
    endedAt: isoOrNull(link.endedAt),
    lastActiveAt: isoOrNull(link.client.lastActiveAt),
    profile: link.client.clientProfile ? toClientProfile(link.client.clientProfile) : null,
    notes: link.coachNotes,
    stats: {
      sessionsCompleted: completed,
      sessionsMissed: missed,
      sessionsUpcoming: upcoming,
      checkinsSubmitted: instances.filter((i) => i.submittedAt).length,
      checkinsMissed: instances.filter((i) => !i.submittedAt && dbToDate(i.dueDate) < lastOpen).length,
      foodLogDays7: logDays.length,
    },
    activePlan: plan,
    activeCheckins,
  };
}

/** Napomene se čuvaju na poslednjoj vezi trener–klijent. */
export async function saveCoachNotes(db: Db, coachId: string, clientId: string, notes: string | null) {
  const link = await db.coachClient.findFirst({
    where: { coachId, clientId },
    orderBy: { startedAt: 'desc' },
    select: { id: true },
  });
  if (!link) throw notFound('Client not found');
  await db.coachClient.update({ where: { id: link.id }, data: { coachNotes: notes || null } });
}
