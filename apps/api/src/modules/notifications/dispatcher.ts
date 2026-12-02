import pg from 'pg';
import type { NotificationType } from '@pf/contracts';
import type { Db } from '../../db.js';
import type { PushSender } from '../../lib/push.js';
import { iso } from '../../lib/time.js';
import type { RealtimeHub } from './realtime.js';
import { pushPayload } from './texts.js';

export const CHANNEL = 'pf_notification';

interface Deps {
  db: Db;
  hub: RealtimeHub;
  push: PushSender | null;
  log: { info: (o: object, m?: string) => void; warn: (o: object, m?: string) => void };
}

/**
 * Isporuka novih notifikacija: SSE (otvorene veze) + Web Push (svi uređaji primaoca).
 * Poziva se iz LISTEN petlje – tek posle commit-a transakcije koja je notifikaciju upisala.
 */
export async function deliver({ db, hub, push, log }: Deps, ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const rows = await db.notification.findMany({
    where: { id: { in: ids } },
    include: {
      user: {
        select: {
          id: true,
          locale: true,
          timezone: true,
          pushSubscriptions: { select: { id: true, endpoint: true, p256dh: true, auth: true } },
        },
      },
    },
  });

  for (const n of rows) {
    const data = (n.data ?? {}) as Record<string, unknown>;
    if (hub.connections() > 0) {
      const unread = await db.notification.count({ where: { userId: n.userId, readAt: null } });
      hub.publish(n.userId, {
        type: 'notification',
        unread,
        notification: { id: n.id, type: n.type, data, readAt: null, createdAt: iso(n.createdAt) },
      });
    }
    if (!push) continue;
    const payload = pushPayload(
      { id: n.id, type: n.type as NotificationType, data },
      n.user.locale,
      n.user.timezone,
    );
    for (const sub of n.user.pushSubscriptions) {
      const result = await push.send(sub, payload);
      if (result === 'ok') {
        await db.pushSubscription.update({ where: { id: sub.id }, data: { lastUsedAt: new Date() } });
      } else if (result === 'gone') {
        await db.pushSubscription.delete({ where: { id: sub.id } }).catch(() => undefined);
        log.info({ userId: n.userId }, 'push subscription expired – removed');
      } else {
        log.warn({ userId: n.userId }, 'push send failed');
      }
    }
  }
}

/**
 * Stalna veza sa LISTEN na kanal notifikacija; sama se ponovo povezuje.
 * SSE radi i sa više API instanci (svaka svojim vezama). Push bi tada slala svaka instanca –
 * pre produkcije sa više instanci push prelazi u pg-boss posao (Faza 7).
 */
export function startNotificationListener(databaseUrl: string, deps: Deps) {
  let client: pg.Client | null = null;
  let stopped = false;
  let retry: NodeJS.Timeout | undefined;
  let attempt = 0;

  const connect = async () => {
    if (stopped) return;
    const c = new pg.Client({ connectionString: databaseUrl });
    client = c;
    c.on('notification', (msg) => {
      if (msg.channel !== CHANNEL || !msg.payload) return;
      let ids: string[];
      try {
        ids = JSON.parse(msg.payload) as string[];
      } catch {
        return;
      }
      deliver(deps, ids).catch((err: unknown) => deps.log.warn({ err }, 'notification delivery failed'));
    });
    c.on('error', (err) => {
      deps.log.warn({ err }, 'notification listener error – reconnecting');
      scheduleReconnect();
    });
    try {
      await c.connect();
      await c.query(`LISTEN ${CHANNEL}`);
      attempt = 0;
    } catch (err) {
      deps.log.warn({ err }, 'notification listener could not connect – retrying');
      scheduleReconnect();
    }
  };

  const scheduleReconnect = () => {
    if (stopped || retry) return;
    const old = client;
    client = null;
    void old?.end().catch(() => undefined);
    const delay = Math.min(30_000, 500 * 2 ** attempt++);
    retry = setTimeout(() => {
      retry = undefined;
      void connect();
    }, delay);
  };

  const ready = connect();
  return {
    ready,
    async stop() {
      stopped = true;
      if (retry) clearTimeout(retry);
      await client?.end().catch(() => undefined);
    },
  };
}
