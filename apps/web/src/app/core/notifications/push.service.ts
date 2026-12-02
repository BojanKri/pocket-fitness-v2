import { Injectable, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { SwPush } from '@angular/service-worker';
import { Api } from '../api/api.service';
import { PlatformService } from '../platform/platform.service';

export type PushState = 'unsupported' | 'needs-install' | 'denied' | 'off' | 'on';
const DISMISS_KEY = 'pf.pushPromptDismissed';

/**
 * Web Push na ovom uređaju (Angular service worker). Dozvola se traži samo na akciju korisnika.
 * Napomena: service worker radi samo u produkcionom build-u (`npm run preview`), ne u `ng serve`.
 */
@Injectable({ providedIn: 'root' })
export class PushService {
  private readonly sw = inject(SwPush);
  private readonly api = inject(Api);
  private readonly platform = inject(PlatformService);

  private readonly browserSupport = 'PushManager' in window && 'Notification' in window;
  private readonly permission = signal<NotificationPermission>(
    this.browserSupport ? Notification.permission : 'denied',
  );
  private readonly subscription = toSignal(this.sw.subscription, { initialValue: null });
  private readonly dismissed = signal(localStorage.getItem(DISMISS_KEY) === '1');
  readonly busy = signal(false);

  readonly state = computed<PushState>(() => {
    // iPhone: push radi samo iz aplikacije dodate na početni ekran (iOS 16.4+).
    if (this.platform.isIos && !this.platform.standalone()) return 'needs-install';
    if (!this.browserSupport || !this.sw.isEnabled) return 'unsupported';
    if (this.permission() === 'denied') return 'denied';
    return this.subscription() ? 'on' : 'off';
  });

  /** Kartica "Uključi obaveštenja" na ekranu Danas. */
  readonly shouldPrompt = computed(() => this.state() === 'off' && !this.dismissed());

  dismissPrompt(): void {
    localStorage.setItem(DISMISS_KEY, '1');
    this.dismissed.set(true);
  }

  async enable(): Promise<PushState | 'error'> {
    this.busy.set(true);
    try {
      const { publicKey } = await this.api.push.publicKey();
      if (!publicKey) return 'unsupported';
      // Browser ponekad nikad ne odgovori (npr. bez push servisa) – ne vrtimo dugme zauvek.
      const sub = await Promise.race([
        this.sw.requestSubscription({ serverPublicKey: publicKey }),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), 20_000)),
      ]);
      await this.api.push.subscribe(sub.toJSON() as Parameters<Api['push']['subscribe']>[0]);
      return 'on';
    } catch {
      return Notification.permission === 'denied' ? 'denied' : 'error';
    } finally {
      this.permission.set(Notification.permission);
      this.busy.set(false);
    }
  }

  async disable(): Promise<void> {
    const sub = this.subscription();
    if (!sub) return;
    this.busy.set(true);
    try {
      await this.api.push.unsubscribe(sub.endpoint).catch(() => undefined);
      await this.sw.unsubscribe().catch(() => undefined);
    } finally {
      this.busy.set(false);
    }
  }

  /** Posle prijave/obnove sesije: osveži pretplatu ovog uređaja na serveru (ključevi se mogu promeniti). */
  async sync(): Promise<void> {
    const sub = this.subscription();
    if (sub)
      await this.api.push
        .subscribe(sub.toJSON() as Parameters<Api['push']['subscribe']>[0])
        .catch(() => undefined);
  }

  /** Pri odjavi: sledeći korisnik na istom uređaju ne sme da dobija tuđa obaveštenja. */
  async detach(): Promise<void> {
    await this.disable();
  }
}
