import * as webpush from 'web-push';
import type { Env } from '../env.js';

export interface PushTarget {
  endpoint: string;
  p256dh: string;
  auth: string;
}

/** 'gone' = pretplata više ne postoji (404/410) i treba je obrisati. */
export type PushResult = 'ok' | 'gone' | 'error';

export interface PushSender {
  readonly publicKey: string;
  send(target: PushTarget, payload: string): Promise<PushResult>;
}

export type PushTransport = typeof webpush.sendNotification;

/** Opcije slanja: VAPID potpis, push servis čuva poruku 24 h ako je uređaj offline. */
export function pushOptions(env: Env): webpush.RequestOptions {
  return {
    vapidDetails: {
      subject: env.VAPID_SUBJECT,
      publicKey: env.VAPID_PUBLIC_KEY!,
      privateKey: env.VAPID_PRIVATE_KEY!,
    },
    TTL: 24 * 3600,
    urgency: 'normal',
    timeout: 10_000,
  };
}

/** Pravi Web Push preko VAPID-a; null kad ključevi nisu podešeni. */
export function createWebPushSender(
  env: Env,
  transport: PushTransport = webpush.sendNotification,
): PushSender | null {
  if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY) return null;
  const options = pushOptions(env);
  return {
    publicKey: env.VAPID_PUBLIC_KEY,
    async send(target, payload) {
      try {
        await transport(
          { endpoint: target.endpoint, keys: { p256dh: target.p256dh, auth: target.auth } },
          payload,
          options,
        );
        return 'ok';
      } catch (err) {
        const status = (err as { statusCode?: number }).statusCode;
        return status === 404 || status === 410 ? 'gone' : 'error';
      }
    },
  };
}
