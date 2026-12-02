import { Injectable, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import type { AuthResponse, LoginBody, Me, RegisterBody } from '@pf/contracts';
import { Api } from '../api/api.service';
import { PushService } from '../notifications/push.service';

const SESSION_HINT = 'pf.session';

/**
 * Sesija: access token samo u memoriji, refresh token u httpOnly kolačiću (JS ga ne vidi).
 * Pri startu aplikacije `restore()` pokušava refresh – tako sesija preživi zatvaranje PWA.
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly api = inject(Api);
  private readonly router = inject(Router);
  private readonly push = inject(PushService);

  private token: string | null = null;
  private refreshing: Promise<boolean> | null = null;

  readonly user = signal<Me | null>(null);
  readonly isLoggedIn = computed(() => this.user() !== null);
  readonly isClient = computed(() => this.user()?.role === 'CLIENT');
  readonly isCoach = computed(() => this.user()?.role === 'COACH');
  readonly isAdmin = computed(() => this.user()?.isAdmin === true);

  accessToken(): string | null {
    return this.token;
  }

  /**
   * Gost nema refresh kolačić – ne šaljemo zahtev koji bi sigurno vratio 401.
   * Oznaka nije tajna (sam token je u httpOnly kolačiću), samo nagoveštaj da sesija možda postoji.
   */
  async restore(): Promise<void> {
    if (localStorage.getItem(SESSION_HINT)) await this.refresh();
  }

  /** Jedan refresh u isto vreme; svi zahtevi koji dobiju 401 čekaju isti. */
  refresh(): Promise<boolean> {
    this.refreshing ??= this.api.auth
      .refresh()
      .then((r) => {
        this.setSession(r);
        return true;
      })
      .catch(() => {
        this.clear();
        return false;
      })
      .finally(() => (this.refreshing = null));
    return this.refreshing;
  }

  async login(body: LoginBody): Promise<Me> {
    return this.setSession(await this.api.auth.login(body));
  }

  async register(body: RegisterBody): Promise<Me> {
    return this.setSession(await this.api.auth.register(body));
  }

  async logout(): Promise<void> {
    try {
      // Dok je token još važeći: ovaj uređaj više ne prima push za ovog korisnika.
      await this.push.detach();
      await this.api.auth.logout();
    } finally {
      this.clear();
      await this.router.navigateByUrl('/welcome', { replaceUrl: true });
    }
  }

  /** Refresh nije uspeo usred rada (npr. sesija ugašena na drugom uređaju). */
  async sessionExpired(): Promise<void> {
    this.clear();
    await this.router.navigate(['/login'], { queryParams: { expired: 1 }, replaceUrl: true });
  }

  setSession(r: AuthResponse): Me {
    this.token = r.accessToken;
    this.user.set(r.user);
    localStorage.setItem(SESSION_HINT, '1');
    return r.user;
  }

  setUser(me: Me): void {
    this.user.set(me);
  }

  async reloadUser(): Promise<Me> {
    const me = await this.api.me.get();
    this.user.set(me);
    return me;
  }

  private clear(): void {
    this.token = null;
    this.user.set(null);
    localStorage.removeItem(SESSION_HINT);
  }
}
