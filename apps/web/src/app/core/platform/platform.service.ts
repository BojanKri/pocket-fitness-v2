import { Injectable, signal } from '@angular/core';

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

/** Mreža i instalacija PWA ("Dodaj na početni ekran" – bitno za push na iPhone-u). */
@Injectable({ providedIn: 'root' })
export class PlatformService {
  readonly online = signal(navigator.onLine);
  readonly standalone = signal(
    window.matchMedia('(display-mode: standalone)').matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true,
  );
  readonly isIos = /iphone|ipad|ipod/i.test(navigator.userAgent);
  /** Android/Chrome: browser nudi instalaciju. */
  readonly canPromptInstall = signal(false);
  private deferred: BeforeInstallPromptEvent | null = null;

  constructor() {
    window.addEventListener('online', () => this.online.set(true));
    window.addEventListener('offline', () => this.online.set(false));
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      this.deferred = e as BeforeInstallPromptEvent;
      this.canPromptInstall.set(true);
    });
    window.addEventListener('appinstalled', () => {
      this.standalone.set(true);
      this.canPromptInstall.set(false);
    });
  }

  async promptInstall(): Promise<boolean> {
    if (!this.deferred) return false;
    await this.deferred.prompt();
    const { outcome } = await this.deferred.userChoice;
    this.deferred = null;
    this.canPromptInstall.set(false);
    return outcome === 'accepted';
  }

  async share(data: {
    title?: string;
    text?: string;
    url?: string;
  }): Promise<'shared' | 'copied' | 'failed'> {
    if (navigator.share) {
      try {
        await navigator.share(data);
        return 'shared';
      } catch (e) {
        if ((e as DOMException).name === 'AbortError') return 'failed';
      }
    }
    return (await this.copy(data.url ?? data.text ?? '')) ? 'copied' : 'failed';
  }

  async copy(text: string): Promise<boolean> {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      return false;
    }
  }
}
