import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AlertController, IonContent } from '@ionic/angular';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { Api } from '../../core/api/api.service';
import { AuthService } from '../../core/auth/auth.service';
import { NotificationsStore } from '../../core/notifications/notifications.store';
import { PlatformService } from '../../core/platform/platform.service';
import { Toasts } from '../../core/ui/toast.service';
import { Avatar } from '../../ui/avatar';
import { Icon } from '../../ui/icon';

@Component({
  imports: [IonContent, RouterLink, Avatar, Icon, TranslocoPipe],
  template: `
    <ion-content>
      @let user = auth.user()!;
      <div class="pf-page pf-page--tab">
        <h1 class="pf-h1">{{ 'tabs.profile' | transloco }}</h1>

        <div class="pf-card">
          <div class="pf-between" style="justify-content: flex-start; gap: 14px">
            <pf-avatar [name]="user.name" [size]="56" />
            <div class="pf-stack" style="gap: 2px; min-width: 0">
              <span class="pf-h2">{{ user.name }}</span>
              <span class="pf-small pf-muted">{{ user.email }}</span>
            </div>
          </div>
          <div class="pf-between" style="justify-content: flex-start; gap: 6px">
            <span class="pf-pill">{{ 'enum.role.' + user.role | transloco }}</span>
            @if (user.isAdmin) {
              <span class="pf-pill pf-pill--accent">Admin</span>
            }
          </div>
        </div>

        <ul class="pf-list">
          <li>
            <a class="pf-row" routerLink="/notifications">
              <span class="pf-row__icon"><pf-icon name="bell" [stroke]="1.75" /></span>
              <span class="pf-row__body"
                ><span class="pf-row__title">{{ 'notifications.title' | transloco }}</span></span
              >
              <span class="pf-row__end">
                @if (notifications.unread() > 0) {
                  <span class="pf-badge">{{ notifications.unread() }}</span>
                }
                <pf-icon name="chevron" [size]="18" />
              </span>
            </a>
          </li>
          @if (auth.isClient()) {
            <li>
              <a class="pf-row" routerLink="/my-profile">
                <span class="pf-row__icon"><pf-icon name="profile" [stroke]="1.75" /></span>
                <span class="pf-row__body">
                  <span class="pf-row__title">{{ 'profile.myData' | transloco }}</span>
                  <span class="pf-row__sub">{{ 'profile.myDataSub' | transloco }}</span>
                </span>
                <span class="pf-row__end"><pf-icon name="chevron" [size]="18" /></span>
              </a>
            </li>
          }
          @if (auth.isCoach()) {
            <li>
              <a class="pf-row" routerLink="/invites">
                <span class="pf-row__icon"><pf-icon name="ticket" [stroke]="1.75" /></span>
                <span class="pf-row__body"
                  ><span class="pf-row__title">{{ 'invites.title' | transloco }}</span></span
                >
                <span class="pf-row__end"><pf-icon name="chevron" [size]="18" /></span>
              </a>
            </li>
            <li>
              <a class="pf-row" routerLink="/my-nutrition">
                <span class="pf-row__icon"><pf-icon name="nutrition" [stroke]="1.75" /></span>
                <span class="pf-row__body">
                  <span class="pf-row__title">{{ 'nutrition.myNutrition' | transloco }}</span>
                  <span class="pf-row__sub">{{ 'nutrition.myNutritionSub' | transloco }}</span>
                </span>
                <span class="pf-row__end"><pf-icon name="chevron" [size]="18" /></span>
              </a>
            </li>
          }
          @if (auth.isAdmin()) {
            <li>
              <a class="pf-row" routerLink="/admin/coaches">
                <span class="pf-row__icon"><pf-icon name="admin" [stroke]="1.75" /></span>
                <span class="pf-row__body"
                  ><span class="pf-row__title">{{ 'admin.title' | transloco }}</span></span
                >
                <span class="pf-row__end"><pf-icon name="chevron" [size]="18" /></span>
              </a>
            </li>
          }
          <li>
            <a class="pf-row" routerLink="/settings">
              <span class="pf-row__icon"><pf-icon name="settings" [stroke]="1.75" /></span>
              <span class="pf-row__body"
                ><span class="pf-row__title">{{ 'settings.title' | transloco }}</span></span
              >
              <span class="pf-row__end"><pf-icon name="chevron" [size]="18" /></span>
            </a>
          </li>
          <li>
            <a class="pf-row" routerLink="/change-password">
              <span class="pf-row__icon"><pf-icon name="key" [stroke]="1.75" /></span>
              <span class="pf-row__body"
                ><span class="pf-row__title">{{ 'password.title' | transloco }}</span></span
              >
              <span class="pf-row__end"><pf-icon name="chevron" [size]="18" /></span>
            </a>
          </li>
          @if (!platform.standalone() && (platform.canPromptInstall() || platform.isIos)) {
            <li>
              <button type="button" class="pf-row" (click)="install()">
                <span class="pf-row__icon"><pf-icon name="download" [stroke]="1.75" /></span>
                <span class="pf-row__body">
                  <span class="pf-row__title">{{ 'install.title' | transloco }}</span>
                  <span class="pf-row__sub">{{ 'install.sub' | transloco }}</span>
                </span>
              </button>
            </li>
          }
        </ul>

        @if (auth.isClient()) {
          <section class="pf-stack pf-stack--sm">
            <h2 class="pf-eyebrow">{{ 'profile.coachSection' | transloco }}</h2>
            @if (user.coach; as coach) {
              <ul class="pf-list">
                <li class="pf-row" style="cursor: default">
                  <pf-avatar [name]="coach.name" />
                  <span class="pf-row__body"
                    ><span class="pf-row__title">{{ coach.name }}</span></span
                  >
                </li>
                <li>
                  <button type="button" class="pf-row pf-row--danger" (click)="endCoaching(coach.name)">
                    <span class="pf-row__icon"><pf-icon name="userX" [stroke]="1.75" /></span>
                    <span class="pf-row__body"
                      ><span class="pf-row__title">{{ 'profile.endCoaching' | transloco }}</span></span
                    >
                  </button>
                </li>
              </ul>
            } @else {
              <a class="pf-btn pf-btn--secondary" routerLink="/invite">
                <pf-icon name="ticket" [size]="18" /> {{ 'invite.enterCode' | transloco }}
              </a>
            }
          </section>
        }

        <button type="button" class="pf-btn pf-btn--outline" (click)="auth.logout()">
          <pf-icon name="logout" [size]="18" /> {{ 'profile.logout' | transloco }}
        </button>
      </div>
    </ion-content>
  `,
})
export default class ProfilePage {
  protected readonly auth = inject(AuthService);
  protected readonly notifications = inject(NotificationsStore);
  protected readonly platform = inject(PlatformService);
  private readonly api = inject(Api);
  private readonly alerts = inject(AlertController);
  private readonly t = inject(TranslocoService);
  private readonly toasts = inject(Toasts);

  ionViewWillEnter() {
    void this.notifications.refresh();
  }

  async install() {
    if (this.platform.canPromptInstall()) {
      await this.platform.promptInstall();
      return;
    }
    const alert = await this.alerts.create({
      header: this.t.translate('install.title'),
      message: this.t.translate('install.iosSteps'),
      buttons: [this.t.translate('common.ok')],
    });
    await alert.present();
  }

  async endCoaching(coachName: string) {
    const alert = await this.alerts.create({
      header: this.t.translate('profile.endCoachingConfirmTitle'),
      message: this.t.translate('profile.endCoachingConfirmText', { name: coachName }),
      buttons: [
        { text: this.t.translate('common.cancel'), role: 'cancel' },
        { text: this.t.translate('profile.endCoaching'), role: 'destructive' },
      ],
    });
    await alert.present();
    const { role } = await alert.onDidDismiss();
    if (role !== 'destructive') return;
    try {
      await this.api.me.endCoaching();
      await this.auth.reloadUser();
      await this.toasts.show('profile.endCoachingDone');
    } catch (err) {
      await this.toasts.error(err);
    }
  }
}
