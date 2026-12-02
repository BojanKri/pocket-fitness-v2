import type { CheckinSchedule, CheckinStatus } from '@pf/contracts';
import { addDaysToDate } from '../../lib/tz.js';

/**
 * Pravila check-in-a (P15) kao čiste funkcije nad lokalnim datumima klijenta ("YYYY-MM-DD").
 * - rok je dan instance (do 23:59);
 * - naredna 2 dana se može poslati sa oznakom "zakasnelo";
 * - posle toga je propušten.
 */
export const LATE_DAYS = 2;

const toUtc = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
export const daysBetween = (from: string, to: string) => Math.round((toUtc(to) - toUtc(from)) / 86_400_000);
/** ISO dan u nedelji: 1 = ponedeljak … 7 = nedelja. */
export const isoWeekday = (d: string) => new Date(toUtc(d)).getUTCDay() || 7;

type Schedule = Pick<CheckinSchedule, 'recurrence' | 'intervalDays' | 'weekdays' | 'startDate' | 'endDate'>;

export function occursOn(s: Schedule, date: string): boolean {
  if (date < s.startDate || (s.endDate && date > s.endDate)) return false;
  switch (s.recurrence) {
    case 'DAILY':
      return true;
    case 'EVERY_N_DAYS':
      return daysBetween(s.startDate, date) % (s.intervalDays ?? 1) === 0;
    case 'WEEKDAYS':
      return s.weekdays.includes(isoWeekday(date));
  }
}

/** Datumi rokova u [from, to] (uključivo). */
export function dueDates(s: Schedule, from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from < s.startDate ? s.startDate : from; d <= to; d = addDaysToDate(d, 1)) {
    if (s.endDate && d > s.endDate) break;
    if (occursOn(s, d)) out.push(d);
  }
  return out;
}

/** Prvi rok na dan `from` ili posle (traži do godinu dana unapred). */
export function nextDueDate(s: Schedule, from: string): string | null {
  const start = from < s.startDate ? s.startDate : from;
  for (let i = 0, d = start; i < 370; i++, d = addDaysToDate(d, 1)) {
    if (s.endDate && d > s.endDate) return null;
    if (occursOn(s, d)) return d;
  }
  return null;
}

/** Poslednji dan kad se još može poslati (zakasnelo). */
export const answerUntil = (dueDate: string) => addDaysToDate(dueDate, LATE_DAYS);

export function instanceStatus(i: { dueDate: string; submitted: boolean }, today: string): CheckinStatus {
  if (i.submitted) return 'SUBMITTED';
  if (today <= i.dueDate) return 'PENDING';
  return today <= answerUntil(i.dueDate) ? 'LATE' : 'MISSED';
}

/** Klijent šalje ili menja odgovor od dana roka do kraja perioda za kašnjenje. */
export const canAnswer = (dueDate: string, today: string) =>
  today >= dueDate && today <= answerUntil(dueDate);

/** Odgovor je zakasneo ako je prvi put poslat posle dana roka. */
export const isLate = (dueDate: string, submittedOn: string) => submittedOn > dueDate;
