import type { SessionPermissions, SessionStatus, SessionType } from '@pf/contracts';
import { addDaysToDate, endOfLocalDay, localDate, startOfLocalDay } from '../../lib/tz.js';

/**
 * Pravila statusa sesije (P10) – jedini izvor istine; API ih proverava, a web prikazuje samo dozvoljene akcije.
 *
 * |                    | Uživo / Online uživo                          | Samostalni                                   |
 * |--------------------|-----------------------------------------------|----------------------------------------------|
 * | Završava           | trener, posle pola termina                    | klijent ili trener, od početka termina       |
 * | Otkazuje           | oba                                           | oba                                          |
 * | Pomera             | trener; klijent šalje zahtev                  | klijent i trener                             |
 * | Auto "propušteno"  | nikad (treneru podsetnik 24 h posle termina)  | da, ako nije završeno do 23:59 (zona klijenta)|
 * | Ručno "propušteno" | trener, posle kraja termina                   | trener                                       |
 * | Propuštenu         | oba mogu da otkažu ili pomere (od sutra)      | isto                                         |
 * Bez termina: "termin" je ceo lokalni dan klijenta.
 */
export interface RuleSession {
  type: SessionType;
  status: SessionStatus;
  date: string;
  startAt: Date | null;
  endAt: Date | null;
  coachId: string;
  clientId: string;
  hasPendingRequest: boolean;
}

export interface RuleActor {
  userId: string;
}

const isLive = (t: SessionType) => t !== 'SELF_GUIDED';

/** Početak i kraj "termina": tačan termin ili ceo lokalni dan klijenta. */
export function slot(s: Pick<RuleSession, 'date' | 'startAt' | 'endAt'>, tz: string) {
  const start = s.startAt ?? startOfLocalDay(s.date, tz);
  const end = s.endAt ?? endOfLocalDay(s.date, tz);
  return { start, end, mid: new Date((start.getTime() + end.getTime()) / 2) };
}

export function permissions(
  s: RuleSession,
  actor: RuleActor,
  now: Date,
  clientTz: string,
): SessionPermissions {
  const coach = actor.userId === s.coachId;
  const client = actor.userId === s.clientId;
  const { start, end, mid } = slot(s, clientTz);
  const scheduled = s.status === 'SCHEDULED';
  const open = scheduled || s.status === 'MISSED';
  const dayStart = startOfLocalDay(s.date, clientTz);

  return {
    complete:
      scheduled &&
      (isLive(s.type) ? coach && now >= (s.startAt ? mid : dayStart) : (coach || client) && now >= start),
    cancel: open && (coach || client),
    // Klijent direktno pomera samostalni trening i bilo koju propuštenu sesiju; uživo/online šalje zahtev.
    reschedule: open && (coach || (client && (!isLive(s.type) || s.status === 'MISSED'))),
    requestReschedule: client && scheduled && isLive(s.type) && !s.hasPendingRequest,
    respondToRequest: coach && open && s.hasPendingRequest,
    markMissed: coach && scheduled && now >= (isLive(s.type) ? end : start),
    edit: coach && scheduled,
    check: client && (scheduled || s.status === 'COMPLETED') && now >= dayStart,
    // Serije upisuje klijent; kod treninga uživo/online i trener (radi zajedno sa klijentom).
    logSets:
      (client || (coach && isLive(s.type))) && (scheduled || s.status === 'COMPLETED') && now >= dayStart,
    feedback: client && s.status === 'COMPLETED',
    comment: coach || client,
  };
}

/**
 * Novi termin pri pomeranju: mora biti u budućnosti; propuštena sesija se pomera najranije za sutra
 * (lokalni dan klijenta).
 */
export function validReschedule(
  status: SessionStatus,
  target: { date: string; startAt: Date | null },
  now: Date,
  clientTz: string,
): boolean {
  const today = localDate(now, clientTz);
  const minDate = status === 'MISSED' ? addDaysToDate(today, 1) : today;
  const date = target.startAt ? localDate(target.startAt, clientTz) : target.date;
  if (date < minDate) return false;
  return !target.startAt || target.startAt > now;
}

/** Samostalni trening koji nije završen do kraja lokalnog dana klijenta postaje propušten. */
export const isAutoMissed = (s: Pick<RuleSession, 'type' | 'status' | 'date'>, now: Date, clientTz: string) =>
  s.type === 'SELF_GUIDED' && s.status === 'SCHEDULED' && now >= endOfLocalDay(s.date, clientTz);
