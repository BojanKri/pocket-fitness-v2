import { z } from 'zod';

/** Tekst notifikacije pravi klijent (i18n) na osnovu tipa i podataka. */
export const NotificationType = z.enum([
  'COACH_REQUEST',
  'COACH_APPROVED',
  'COACH_REJECTED',
  'INVITE_ACCEPTED',
  'COACHING_ENDED',
  'SESSION_SCHEDULED',
  'SESSION_CANCELLED',
  'SESSION_RESCHEDULED',
  'SESSION_COMPLETED',
  'SESSION_MISSED',
  'SESSION_REMINDER',
  'SESSION_OUTCOME_REMINDER',
  'RESCHEDULE_REQUESTED',
  'RESCHEDULE_ACCEPTED',
  'RESCHEDULE_REJECTED',
  'SESSION_COMMENT',
  'SESSION_FEEDBACK',
  'MEAL_PLAN_ASSIGNED',
  'MEAL_PLAN_COMMENT',
  'NUTRITION_REMINDER',
  'CHECKIN_ASSIGNED',
  'CHECKIN_SUBMITTED',
  'CHECKIN_REMINDER',
  'CHECKIN_COMMENT',
]);
export type NotificationType = z.infer<typeof NotificationType>;

export const Notification = z.object({
  id: z.uuid(),
  type: NotificationType,
  data: z.record(z.string(), z.unknown()),
  readAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
});
export type Notification = z.infer<typeof Notification>;

export const NotificationList = z.object({
  items: z.array(Notification),
  unread: z.number().int(),
});

export const NotificationListQuery = z.object({
  before: z.iso.datetime().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(30),
});
export type NotificationList = z.infer<typeof NotificationList>;
