import { z } from 'zod';
import { Notification } from './notifications.js';

/** Javni VAPID ključ; null kad push nije podešen na serveru. */
export const PushPublicKey = z.object({ publicKey: z.string().nullable() });
export type PushPublicKey = z.infer<typeof PushPublicKey>;

/** Oblik PushSubscription.toJSON() iz browsera. */
export const PushSubscribeBody = z.object({
  endpoint: z.url().max(1000),
  keys: z.object({
    p256dh: z.string().min(1).max(200),
    auth: z.string().min(1).max(100),
  }),
});
export type PushSubscribeBody = z.input<typeof PushSubscribeBody>;

export const PushUnsubscribeBody = z.object({ endpoint: z.url().max(1000) });
export type PushUnsubscribeBody = z.input<typeof PushUnsubscribeBody>;

/** Događaji na /api/events (Server-Sent Events). */
export const RealtimeEvent = z.discriminatedUnion('type', [
  z.object({ type: z.literal('notification'), notification: Notification, unread: z.number().int() }),
]);
export type RealtimeEvent = z.infer<typeof RealtimeEvent>;
