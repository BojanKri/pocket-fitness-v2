import * as webpush from 'web-push';
import type { Db } from '../db.js';
import type { Env } from '../env.js';

const KEY = 'vapid';
type Keys = { publicKey: string; privateKey: string };

/**
 * VAPID ključevi za Web Push: iz okruženja ako su zadati, inače iz baze (SystemSetting),
 * a ako ih nema ni tamo – generišu se jednom i čuvaju. Tako hosting ne traži ručno kopiranje ključeva,
 * a pretplate na uređajima ostaju važeće posle restarta.
 */
export async function resolveVapid(db: Db, env: Env): Promise<Env> {
  if (env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY) return env;
  const existing = await db.systemSetting.findUnique({ where: { key: KEY } });
  let keys = existing?.value as Keys | undefined;
  if (!keys?.publicKey || !keys.privateKey) {
    const generated = webpush.generateVAPIDKeys();
    // upsert sa praznim update-om: ako je druga instanca upravo upisala ključeve, oni pobeđuju.
    const row = await db.systemSetting.upsert({
      where: { key: KEY },
      create: { key: KEY, value: { publicKey: generated.publicKey, privateKey: generated.privateKey } },
      update: {},
    });
    keys = row.value as Keys;
  }
  return { ...env, VAPID_PUBLIC_KEY: keys.publicKey, VAPID_PRIVATE_KEY: keys.privateKey };
}
