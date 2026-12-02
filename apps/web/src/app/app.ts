import { Component, effect, inject, untracked } from '@angular/core';
import { IonApp, IonRouterOutlet } from '@ionic/angular';
import { TranslocoService } from '@jsverse/transloco';
import { AuthService } from './core/auth/auth.service';
import { setLang } from './core/i18n/i18n';
import { NotificationsStore } from './core/notifications/notifications.store';
import { PushService } from './core/notifications/push.service';
import { RealtimeService } from './core/notifications/realtime.service';
import { ThemeService } from './core/theme/theme.service';
import { OfflineBanner } from './ui/offline-banner';

@Component({
  selector: 'pf-root',
  imports: [IonApp, IonRouterOutlet, OfflineBanner],
  template: `
    <ion-app>
      <pf-offline-banner />
      <ion-router-outlet />
    </ion-app>
  `,
})
export class App {
  private readonly auth = inject(AuthService);
  private readonly notifications = inject(NotificationsStore);
  private readonly theme = inject(ThemeService);
  private readonly transloco = inject(TranslocoService);
  private readonly realtime = inject(RealtimeService);
  private readonly push = inject(PushService);

  constructor() {
    // Podešavanja naloga (jezik, tema) važe čim se korisnik prijavi ili ih promeni.
    effect(() => {
      const user = this.auth.user();
      untracked(() => {
        if (!user) {
          this.notifications.reset();
          return;
        }
        if (user.theme !== this.theme.theme()) this.theme.set(user.theme);
        if (user.locale !== this.transloco.getActiveLang()) void setLang(this.transloco, user.locale);
      });
    });
    // Novi korisnik (prijava/obnova sesije): notifikacije, veza uživo, push pretplata uređaja.
    effect(() => {
      const id = this.auth.user()?.id;
      untracked(() => {
        if (id) {
          void this.notifications.refresh();
          this.realtime.start();
          void this.push.sync();
        } else {
          this.realtime.stop();
        }
      });
    });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && this.auth.isLoggedIn()) void this.notifications.refresh();
    });
  }
}
