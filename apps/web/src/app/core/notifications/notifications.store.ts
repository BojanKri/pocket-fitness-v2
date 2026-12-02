import { Injectable, effect, inject, signal, untracked } from '@angular/core';
import type { Notification } from '@pf/contracts';
import { Api } from '../api/api.service';

/**
 * Broj nepročitanih i lista. Osvežava se pri ulasku na ekran i povratku u aplikaciju
 * (bez polling-a); realtime (SSE) i push dolaze u sledećem koraku.
 */
@Injectable({ providedIn: 'root' })
export class NotificationsStore {
  private readonly api = inject(Api);
  readonly items = signal<Notification[]>([]);
  readonly unread = signal(0);
  readonly loading = signal(false);
  readonly loaded = signal(false);
  /** Notifikacije stigle uživo, sa rednim brojem – više brzih događaja se ne spaja u jedan. */
  readonly events = signal<{ seq: number; n: Notification }[]>([]);
  private seq = 0;

  async refresh(): Promise<void> {
    this.loading.set(true);
    try {
      const r = await this.api.notifications.list();
      this.items.set(r.items);
      this.unread.set(r.unread);
      this.loaded.set(true);
    } catch {
      // Tiho: broj na tabu nije kritičan.
    } finally {
      this.loading.set(false);
    }
  }

  async markRead(n: Notification): Promise<void> {
    if (n.readAt) return;
    const now = new Date().toISOString();
    this.items.update((list) => list.map((x) => (x.id === n.id ? { ...x, readAt: now } : x)));
    this.unread.update((u) => Math.max(0, u - 1));
    await this.api.notifications.read(n.id).catch(() => undefined);
  }

  async markAllRead(): Promise<void> {
    const now = new Date().toISOString();
    this.items.update((list) => list.map((x) => ({ ...x, readAt: x.readAt ?? now })));
    this.unread.set(0);
    await this.api.notifications.readAll().catch(() => undefined);
  }

  /** Nova notifikacija stigla uživo (SSE). */
  receive(n: Notification, unread: number): void {
    this.items.update((list) => (list.some((x) => x.id === n.id) ? list : [n, ...list]));
    this.unread.set(unread);
    this.events.update((list) => [...list.slice(-19), { seq: ++this.seq, n }]);
  }

  reset(): void {
    this.items.set([]);
    this.unread.set(0);
    this.loaded.set(false);
  }
}

/**
 * Poziva onChange kad stignu nove notifikacije o sesijama (set id-jeva sesija).
 * Poziva se u konstruktoru komponente (injection kontekst).
 */
export function watchSessionEvents(onChange: (sessionIds: Set<string>) => void) {
  const store = inject(NotificationsStore);
  let last = untracked(() => store.events().at(-1)?.seq ?? 0);
  effect(() => {
    const fresh = store.events().filter((e) => e.seq > last);
    if (!fresh.length) return;
    last = fresh[fresh.length - 1]!.seq;
    const ids = new Set(
      fresh.map((e) => e.n.data['sessionId']).filter((x): x is string => typeof x === 'string'),
    );
    if (ids.size) untracked(() => onChange(ids));
  });
}
