import type { Notification } from '@pf/contracts';
import type { IconName } from '../../ui/icon';

type N = Pick<Notification, 'type' | 'data'>;

const VARIANTS: Partial<Record<Notification['type'], string[]>> = {
  SESSION_CANCELLED: ['byCoach', 'byClient'],
  SESSION_RESCHEDULED: ['byCoach', 'byClient'],
  SESSION_MISSED: ['client', 'coach'],
  CHECKIN_SUBMITTED: ['late'],
};

/** i18n ključ teksta (tip + varijanta). Isto pravilo ima API za push (notifications/texts.ts). */
export function notificationKey(n: N): string {
  if (n.type === 'COACHING_ENDED') {
    return `notifications.types.COACHING_ENDED_${n.data['byCoach'] ? 'byCoach' : 'byClient'}`;
  }
  const v = n.data['variant'];
  if (typeof v === 'string' && VARIANTS[n.type]?.includes(v)) return `notifications.types.${n.type}_${v}`;
  return `notifications.types.${n.type}`;
}

const intlLocale = (l: string) => (l === 'sr' ? 'sr-Latn-RS' : 'en-GB');

/** Termin sesije u zoni uređaja: "uto 2. dec 18:00" ili "uto 2. dec" (bez termina). */
export function formatWhen(date: unknown, startAt: unknown, lang: string): string {
  if (typeof startAt === 'string') {
    return new Intl.DateTimeFormat(intlLocale(lang), {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(startAt));
  }
  if (typeof date === 'string') {
    return new Intl.DateTimeFormat(intlLocale(lang), {
      timeZone: 'UTC',
      weekday: 'short',
      day: 'numeric',
      month: 'short',
    }).format(new Date(`${date}T00:00:00Z`));
  }
  return '';
}

/** Parametri za i18n tekst: podaci notifikacije + formatirani termini. */
export function notificationParams(n: N, lang: string, fallbackWhat: string): Record<string, unknown> {
  const d = n.data;
  return {
    ...d,
    what: typeof d['what'] === 'string' && d['what'] ? d['what'] : fallbackWhat,
    when: formatWhen(d['date'], d['startAt'], lang),
    whenNew: formatWhen(d['newDate'], d['newStartAt'], lang),
    time:
      typeof d['startAt'] === 'string'
        ? new Intl.DateTimeFormat(intlLocale(lang), { hour: '2-digit', minute: '2-digit' }).format(
            new Date(d['startAt']),
          )
        : '',
  };
}

/** Ekran koji otvara klik na notifikaciju. */
export function notificationTarget(n: N): string | null {
  if (typeof n.data['sessionId'] === 'string') return `/sessions/${n.data['sessionId']}`;
  if (n.type === 'MEAL_PLAN_COMMENT' && typeof n.data['planId'] === 'string')
    return `/meal-plans/${n.data['planId']}`;
  if (n.type === 'MEAL_PLAN_ASSIGNED' || n.type === 'NUTRITION_REMINDER') return '/c/nutrition';
  if (
    (n.type === 'CHECKIN_SUBMITTED' || n.type === 'CHECKIN_COMMENT') &&
    typeof n.data['instanceId'] === 'string'
  )
    return `/checkins/responses/${n.data['instanceId']}`;
  if (n.type === 'CHECKIN_ASSIGNED' || n.type === 'CHECKIN_REMINDER') return '/c/checkin';
  switch (n.type) {
    case 'COACH_REQUEST':
      return '/admin/coaches';
    case 'INVITE_ACCEPTED':
      return '/t/clients';
    case 'COACH_APPROVED':
      return '/t/today';
    case 'COACHING_ENDED':
      return n.data['byCoach'] ? null : '/t/clients';
    default:
      return null;
  }
}

export const NOTIFICATION_ICON: Record<Notification['type'], IconName> = {
  COACH_REQUEST: 'admin',
  COACH_APPROVED: 'userCheck',
  COACH_REJECTED: 'userX',
  INVITE_ACCEPTED: 'ticket',
  COACHING_ENDED: 'userX',
  SESSION_SCHEDULED: 'calendar',
  SESSION_CANCELLED: 'close',
  SESSION_RESCHEDULED: 'clock',
  SESSION_COMPLETED: 'check',
  SESSION_MISSED: 'alert',
  SESSION_REMINDER: 'bell',
  SESSION_OUTCOME_REMINDER: 'clock',
  RESCHEDULE_REQUESTED: 'clock',
  RESCHEDULE_ACCEPTED: 'check',
  RESCHEDULE_REJECTED: 'close',
  SESSION_COMMENT: 'comment',
  SESSION_FEEDBACK: 'trend',
  MEAL_PLAN_ASSIGNED: 'nutrition',
  MEAL_PLAN_COMMENT: 'comment',
  NUTRITION_REMINDER: 'nutrition',
  CHECKIN_ASSIGNED: 'checkin',
  CHECKIN_SUBMITTED: 'checkin',
  CHECKIN_REMINDER: 'checkin',
  CHECKIN_COMMENT: 'comment',
};
