import type { Locale, NotificationType } from '@pf/contracts';

type Data = Record<string, unknown>;
type Text = (d: Data, f: Fmt) => string;
interface Fmt {
  /** Termin sesije: "uto 2. dec 18:00" ili "uto 2. dec" (bez termina). */
  when: string;
  /** Novi termin (pomeranje). */
  whenNew: string;
  /** Samo vreme početka: "18:00". */
  time: string;
  what: string;
}

/**
 * Tekst push notifikacije na jeziku i u zoni primaoca. In-app tekstove pravi web (i18n) iz istih podataka –
 * ključevi su u apps/web/public/i18n (notifications.types.*); držati ih usklađenim.
 */
const TEXTS: Record<Locale, Record<string, Text>> = {
  sr: {
    COACH_REQUEST: (d) => `${d['coachName']} traži nalog trenera`,
    COACH_APPROVED: () => 'Tvoj nalog trenera je odobren',
    COACH_REJECTED: () => 'Tvoj nalog trenera nije odobren',
    INVITE_ACCEPTED: (d) => `${d['clientName']} je prihvatio/la tvoju pozivnicu`,
    COACHING_ENDED_byCoach: (d) => `${d['coachName']} je prekinuo/la saradnju`,
    COACHING_ENDED_byClient: (d) => `${d['clientName']} je prekinuo/la saradnju`,
    SESSION_SCHEDULED: (d, f) => `${d['coachName']} je zakazao/la trening: ${f.what}, ${f.when}`,
    SESSION_CANCELLED_byCoach: (d, f) => `${d['coachName']} je otkazao/la trening ${f.when}`,
    SESSION_CANCELLED_byClient: (d, f) => `${d['clientName']} je otkazao/la trening ${f.when}`,
    SESSION_RESCHEDULED_byCoach: (d, f) => `${d['coachName']} je pomerio/la trening na ${f.whenNew}`,
    SESSION_RESCHEDULED_byClient: (d, f) => `${d['clientName']} je pomerio/la trening na ${f.whenNew}`,
    SESSION_COMPLETED_byClient: (d, f) => `${d['clientName']} je završio/la trening: ${f.what}`,
    SESSION_MISSED_client: (_d, f) => `Trening ${f.when} je označen kao propušten`,
    SESSION_MISSED_coach: (d, f) => `${d['clientName']} je propustio/la samostalni trening ${f.when}`,
    SESSION_REMINDER: (_d, f) => `Trening počinje za 30 min (${f.time}): ${f.what}`,
    SESSION_OUTCOME_REMINDER: (d, f) => `Označi ishod treninga: ${d['clientName']}, ${f.when}`,
    RESCHEDULE_REQUESTED: (d, f) => `${d['clientName']} traži pomeranje treninga na ${f.whenNew}`,
    RESCHEDULE_ACCEPTED: (d, f) => `${d['coachName']} je prihvatio/la pomeranje na ${f.whenNew}`,
    RESCHEDULE_REJECTED: (d, f) => `${d['coachName']} nije prihvatio/la pomeranje treninga ${f.when}`,
    SESSION_COMMENT: (d) => `${d['authorName']}: ${d['preview']}`,
    SESSION_FEEDBACK: (d, f) => `${d['clientName']} je ocenio/la trening: ${f.what} (težina ${d['rpe']}/10)`,
    MEAL_PLAN_ASSIGNED: (d) => `${d['coachName']} ti je dodelio/la plan ishrane: ${d['planName']}`,
    MEAL_PLAN_COMMENT: (d) => `${d['authorName']}: ${d['preview']}`,
    NUTRITION_REMINDER: () => 'Dobro jutro! Pogledaj današnji plan ishrane.',
    CHECKIN_ASSIGNED: (d) => `${d['coachName']} ti je dodelio/la check-in: ${d['name']}`,
    CHECKIN_SUBMITTED: (d) => `${d['clientName']} je poslao/la check-in: ${d['name']}`,
    CHECKIN_SUBMITTED_late: (d) => `${d['clientName']} je poslao/la check-in (zakasnelo): ${d['name']}`,
    CHECKIN_REMINDER: (d) => `Check-in za popunjavanje: ${d['count']}`,
    CHECKIN_COMMENT: (d) => `${d['authorName']}: ${d['preview']}`,
  },
  en: {
    COACH_REQUEST: (d) => `${d['coachName']} requested a coach account`,
    COACH_APPROVED: () => 'Your coach account was approved',
    COACH_REJECTED: () => "Your coach account wasn't approved",
    INVITE_ACCEPTED: (d) => `${d['clientName']} accepted your invite`,
    COACHING_ENDED_byCoach: (d) => `${d['coachName']} ended the coaching`,
    COACHING_ENDED_byClient: (d) => `${d['clientName']} ended the coaching`,
    SESSION_SCHEDULED: (d, f) => `${d['coachName']} scheduled a session: ${f.what}, ${f.when}`,
    SESSION_CANCELLED_byCoach: (d, f) => `${d['coachName']} cancelled the session on ${f.when}`,
    SESSION_CANCELLED_byClient: (d, f) => `${d['clientName']} cancelled the session on ${f.when}`,
    SESSION_RESCHEDULED_byCoach: (d, f) => `${d['coachName']} moved the session to ${f.whenNew}`,
    SESSION_RESCHEDULED_byClient: (d, f) => `${d['clientName']} moved the session to ${f.whenNew}`,
    SESSION_COMPLETED_byClient: (d, f) => `${d['clientName']} completed: ${f.what}`,
    SESSION_MISSED_client: (_d, f) => `The session on ${f.when} was marked as missed`,
    SESSION_MISSED_coach: (d, f) => `${d['clientName']} missed a self-guided session on ${f.when}`,
    SESSION_REMINDER: (_d, f) => `Session starts in 30 min (${f.time}): ${f.what}`,
    SESSION_OUTCOME_REMINDER: (d, f) => `Mark the outcome: ${d['clientName']}, ${f.when}`,
    RESCHEDULE_REQUESTED: (d, f) => `${d['clientName']} asks to move the session to ${f.whenNew}`,
    RESCHEDULE_ACCEPTED: (d, f) => `${d['coachName']} accepted the move to ${f.whenNew}`,
    RESCHEDULE_REJECTED: (d, f) => `${d['coachName']} declined moving the session on ${f.when}`,
    SESSION_COMMENT: (d) => `${d['authorName']}: ${d['preview']}`,
    SESSION_FEEDBACK: (d, f) => `${d['clientName']} rated the session: ${f.what} (effort ${d['rpe']}/10)`,
    MEAL_PLAN_ASSIGNED: (d) => `${d['coachName']} assigned you a meal plan: ${d['planName']}`,
    MEAL_PLAN_COMMENT: (d) => `${d['authorName']}: ${d['preview']}`,
    NUTRITION_REMINDER: () => "Good morning! Check today's meal plan.",
    CHECKIN_ASSIGNED: (d) => `${d['coachName']} assigned you a check-in: ${d['name']}`,
    CHECKIN_SUBMITTED: (d) => `${d['clientName']} submitted a check-in: ${d['name']}`,
    CHECKIN_SUBMITTED_late: (d) => `${d['clientName']} submitted a check-in (late): ${d['name']}`,
    CHECKIN_REMINDER: (d) => `Check-ins to fill in: ${d['count']}`,
    CHECKIN_COMMENT: (d) => `${d['authorName']}: ${d['preview']}`,
  },
};

/** Ključ teksta: tip + varijanta (ko je uradio / kome je namenjeno). */
export function textKey(type: NotificationType, data: Data): string {
  if (type === 'COACHING_ENDED') return `COACHING_ENDED_${data['byCoach'] ? 'byCoach' : 'byClient'}`;
  const variant = data['variant'];
  return typeof variant === 'string' && TEXTS.en[`${type}_${variant}`] ? `${type}_${variant}` : type;
}

const intlLocale = (l: Locale) => (l === 'sr' ? 'sr-Latn-RS' : 'en-GB');

function formatWhen(date: unknown, startAt: unknown, locale: Locale, tz: string): string {
  const loc = intlLocale(locale);
  if (typeof startAt === 'string') {
    return new Intl.DateTimeFormat(loc, {
      timeZone: tz,
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(startAt));
  }
  if (typeof date === 'string') {
    return new Intl.DateTimeFormat(loc, {
      timeZone: 'UTC',
      weekday: 'short',
      day: 'numeric',
      month: 'short',
    }).format(new Date(`${date}T00:00:00Z`));
  }
  return '';
}

export function notificationText(
  type: NotificationType,
  data: Data,
  locale: Locale,
  tz = 'Europe/Belgrade',
): string {
  const key = textKey(type, data);
  const fn = TEXTS[locale][key] ?? TEXTS.en[key];
  if (!fn) return 'Pocket Fitness';
  const startAt = typeof data['startAt'] === 'string' ? new Date(data['startAt']) : null;
  return fn(data, {
    when: formatWhen(data['date'], data['startAt'], locale, tz),
    whenNew: formatWhen(data['newDate'], data['newStartAt'], locale, tz),
    time: startAt
      ? new Intl.DateTimeFormat(intlLocale(locale), {
          timeZone: tz,
          hour: '2-digit',
          minute: '2-digit',
        }).format(startAt)
      : '',
    what:
      typeof data['what'] === 'string' && data['what']
        ? data['what']
        : locale === 'sr'
          ? 'trening'
          : 'session',
  });
}

/** Ekran koji se otvara klikom na notifikaciju (isto pravilo kao na webu). */
export function notificationUrl(type: NotificationType, data: Data): string {
  if (typeof data['sessionId'] === 'string') return `/sessions/${data['sessionId']}`;
  if (type === 'MEAL_PLAN_COMMENT' && typeof data['planId'] === 'string')
    return `/meal-plans/${data['planId']}`;
  if (type === 'MEAL_PLAN_ASSIGNED' || type === 'NUTRITION_REMINDER') return '/c/nutrition';
  if ((type === 'CHECKIN_SUBMITTED' || type === 'CHECKIN_COMMENT') && typeof data['instanceId'] === 'string')
    return `/checkins/responses/${data['instanceId']}`;
  if (type === 'CHECKIN_ASSIGNED' || type === 'CHECKIN_REMINDER') return '/c/checkin';
  switch (type) {
    case 'COACH_REQUEST':
      return '/admin/coaches';
    case 'INVITE_ACCEPTED':
      return '/t/clients';
    case 'COACH_APPROVED':
      return '/t/today';
    case 'COACHING_ENDED':
      return data['byCoach'] ? '/notifications' : '/t/clients';
    default:
      return '/notifications';
  }
}

/** Payload u formatu koji Angular service worker (ngsw) sam prikazuje i obrađuje klik. */
export function pushPayload(
  n: { id: string; type: NotificationType; data: Data },
  locale: Locale,
  tz = 'Europe/Belgrade',
): string {
  return JSON.stringify({
    notification: {
      title: 'Pocket Fitness',
      body: notificationText(n.type, n.data, locale, tz),
      icon: '/icons/icon-192.png',
      badge: '/icons/badge-96.png',
      tag: n.id,
      lang: locale,
      data: {
        notificationId: n.id,
        onActionClick: {
          default: { operation: 'navigateLastFocusedOrOpen', url: notificationUrl(n.type, n.data) },
        },
      },
    },
  });
}
