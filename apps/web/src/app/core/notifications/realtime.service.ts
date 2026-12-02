import { Injectable, inject, signal } from '@angular/core';
import type { RealtimeEvent } from '@pf/contracts';
import { AuthService } from '../auth/auth.service';
import { Toasts } from '../ui/toast.service';
import { TranslocoService } from '@jsverse/transloco';
import { notificationKey, notificationParams } from './notification-meta';
import { NotificationsStore } from './notifications.store';

const MAX_BACKOFF = 30_000;

/**
 * Veza uživo sa /api/events (Server-Sent Events). Koristi fetch umesto EventSource da bi access token
 * išao u Authorization zaglavlje (ne u URL). Sama se ponovo povezuje (backoff) i osvežava token na 401.
 */
@Injectable({ providedIn: 'root' })
export class RealtimeService {
  private readonly auth = inject(AuthService);
  private readonly store = inject(NotificationsStore);
  private readonly toasts = inject(Toasts);
  private readonly t = inject(TranslocoService);

  readonly connected = signal(false);
  private abort: AbortController | null = null;
  private connectedOnce = false;

  constructor() {
    window.addEventListener('online', () => {
      if (this.abort) this.restart();
    });
  }

  start(): void {
    if (this.abort) return;
    this.abort = new AbortController();
    this.connectedOnce = false;
    void this.loop(this.abort.signal);
  }

  stop(): void {
    this.abort?.abort();
    this.abort = null;
    this.connected.set(false);
  }

  private restart(): void {
    this.stop();
    this.start();
  }

  private async loop(signal: AbortSignal): Promise<void> {
    let attempt = 0;
    while (!signal.aborted) {
      try {
        const res = await this.open(signal);
        if (res === 'unauthorized') {
          if (!(await this.auth.refresh())) return;
          continue;
        }
        if (res === 'ok') attempt = 0;
      } catch {
        // mreža / server – pokušaj ponovo
      }
      this.connected.set(false);
      if (signal.aborted) return;
      const delay = Math.min(MAX_BACKOFF, 1000 * 2 ** attempt++) * (0.75 + Math.random() * 0.5);
      await new Promise((r) => setTimeout(r, delay));
    }
  }

  private async open(signal: AbortSignal): Promise<'ok' | 'unauthorized' | 'failed'> {
    const token = this.auth.accessToken();
    if (!token) return 'unauthorized';
    const res = await fetch('/api/events', {
      headers: { Authorization: `Bearer ${token}`, Accept: 'text/event-stream' },
      cache: 'no-store',
      signal,
    });
    if (res.status === 401) return 'unauthorized';
    if (!res.ok || !res.body) return 'failed';

    this.connected.set(true);
    // Posle prekida veze: dohvati ono što je možda propušteno.
    if (this.connectedOnce) void this.store.refresh();
    this.connectedOnce = true;

    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return 'ok';
      buffer += value;
      let sep: number;
      while ((sep = buffer.indexOf('\n\n')) >= 0) {
        this.handle(buffer.slice(0, sep));
        buffer = buffer.slice(sep + 2);
      }
    }
  }

  private handle(block: string): void {
    let event = 'message';
    let data = '';
    for (const line of block.split('\n')) {
      if (line.startsWith('event:')) event = line.slice(6).trim();
      else if (line.startsWith('data:')) data += line.slice(5).trim();
    }
    if (event !== 'notification' || !data) return;
    const e = JSON.parse(data) as RealtimeEvent;
    this.store.receive(e.notification, e.unread);
    if (document.visibilityState === 'visible') {
      const params = notificationParams(
        e.notification,
        this.t.getActiveLang(),
        this.t.translate('sessions.untitled'),
      );
      void this.toasts.show(notificationKey(e.notification), params);
    }
  }
}
