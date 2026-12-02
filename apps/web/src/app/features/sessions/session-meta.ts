import type { SessionStatus, SessionSummary, SessionType } from '@pf/contracts';
import type { IconName } from '../../ui/icon';

export const SESSION_TYPES: SessionType[] = ['IN_PERSON', 'ONLINE_LIVE', 'SELF_GUIDED'];

export const TYPE_ICON: Record<SessionType, IconName> = {
  IN_PERSON: 'clients',
  ONLINE_LIVE: 'video',
  SELF_GUIDED: 'run',
};

export const STATUS_PILL: Record<SessionStatus, string> = {
  SCHEDULED: '',
  COMPLETED: 'pf-pill--ok',
  CANCELLED: '',
  MISSED: 'pf-pill--warn',
};

/** Naslov sesije: ručni naslov, pa naziv treninga, pa tip. */
export const sessionTitle = (s: Pick<SessionSummary, 'title' | 'workoutName'>) => s.title ?? s.workoutName;

/** Sesija koja traži pažnju (propuštena ili zahtev za pomeranje) – narandžasta tačka u kalendaru. */
export const needsAttention = (s: SessionSummary) => s.status === 'MISSED' || s.pendingReschedule;
