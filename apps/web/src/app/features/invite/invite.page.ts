import { Component, computed, inject, input, resource, signal } from '@angular/core';
import { valueOf } from '../../ui/resource';
import { Router, RouterLink } from '@angular/router';
import { IonContent, IonSpinner } from '@ionic/angular';
import { TranslocoPipe } from '@jsverse/transloco';
import { Api } from '../../core/api/api.service';
import { errorCode } from '../../core/api/errors';
import { AuthService } from '../../core/auth/auth.service';
import { homeUrl } from '../../core/auth/home';
import { Toasts } from '../../core/ui/toast.service';
import { Avatar } from '../../ui/avatar';
import { Brand } from '../../ui/brand';
import { EmptyState } from '../../ui/empty-state';
import { Icon } from '../../ui/icon';
import { normalizeCode } from './invite-code';

/** "Marko Ilić te poziva da treniraš sa njim" – javni ekran pozivnice (P3). */
@Component({
  imports: [IonContent, IonSpinner, RouterLink, Avatar, Brand, EmptyState, Icon, TranslocoPipe],
  template: `
    <ion-content>
      <div class="pf-page pf-page--full">
        <pf-brand />
        @if (preview.isLoading()) {
          <div class="pf-stack">
            <div class="pf-skeleton" style="width: 72px; height: 72px; border-radius: 50%"></div>
            <div class="pf-skeleton" style="height: 72px"></div>
            <div class="pf-skeleton" style="height: 220px"></div>
          </div>
        } @else if (preview.error() || !valueOf(preview)) {
          <pf-empty-state
            icon="ticket"
            [title]="'invite.notFoundTitle' | transloco"
            [text]="'invite.notFoundText' | transloco"
          >
            <a class="pf-btn" routerLink="/invite">{{ 'invite.enterCode' | transloco }}</a>
            <a class="pf-btn pf-btn--ghost" routerLink="/">{{ 'common.home' | transloco }}</a>
          </pf-empty-state>
        } @else if (valueOf(preview)!.status !== 'PENDING') {
          <pf-empty-state
            icon="clock"
            [title]="'invite.status.' + valueOf(preview)!.status + '.title' | transloco"
            [text]="
              'invite.status.' + valueOf(preview)!.status + '.text'
                | transloco: { name: valueOf(preview)!.coach.name }
            "
          >
            <a class="pf-btn pf-btn--ghost" routerLink="/">{{ 'common.home' | transloco }}</a>
          </pf-empty-state>
        } @else {
          @let inv = valueOf(preview)!;
          <div class="pf-stack">
            <pf-avatar [name]="inv.coach.name" [size]="72" />
            <div class="pf-stack pf-stack--sm">
              <h1 class="pf-h1">{{ 'invite.title' | transloco: { name: inv.coach.name } }}</h1>
              @if (inv.coach.headline) {
                <p class="pf-text pf-muted">{{ inv.coach.headline }}</p>
              }
            </div>
          </div>
          <ul class="pf-list">
            @for (b of benefits; track b.key) {
              <li class="pf-row" style="cursor: default; align-items: flex-start">
                <span class="pf-row__icon"><pf-icon [name]="b.icon" [stroke]="1.75" /></span>
                <span class="pf-row__body">
                  <span class="pf-row__title">{{ 'invite.' + b.key + '.title' | transloco }}</span>
                  <span class="pf-small pf-muted">{{ 'invite.' + b.key + '.text' | transloco }}</span>
                </span>
              </li>
            }
          </ul>
          <div class="pf-spacer"></div>
          <div class="pf-stack pf-stack--sm">
            @if (!auth.user()) {
              <a class="pf-btn" routerLink="/register" [queryParams]="{ code: inv.code }">{{
                'invite.createAccount' | transloco
              }}</a>
              <a
                class="pf-btn pf-btn--ghost"
                routerLink="/login"
                [queryParams]="{ next: '/invite/' + inv.code }"
              >
                {{ 'invite.haveAccount' | transloco }}
              </a>
            } @else if (auth.isCoach()) {
              <div class="pf-card pf-card--outline">
                <p class="pf-text">{{ 'invite.forClientsOnly' | transloco }}</p>
              </div>
            } @else if (auth.user()!.coach) {
              <div class="pf-card pf-card--warn">
                <p class="pf-text">
                  {{ 'invite.alreadyHasCoach' | transloco: { name: auth.user()!.coach!.name } }}
                </p>
              </div>
              <a class="pf-btn pf-btn--ghost" routerLink="/">{{ 'common.home' | transloco }}</a>
            } @else {
              <button class="pf-btn" type="button" (click)="accept(inv.code)" [disabled]="busy()">
                @if (busy()) {
                  <ion-spinner name="crescent" />
                } @else {
                  {{ 'invite.accept' | transloco }}
                }
              </button>
            }
            <p class="pf-small pf-muted pf-center">{{ 'invite.validDays' | transloco: { n: daysLeft() } }}</p>
          </div>
        }
      </div>
    </ion-content>
  `,
})
export default class InvitePage {
  protected readonly valueOf = valueOf;
  private readonly api = inject(Api);
  private readonly router = inject(Router);
  private readonly toasts = inject(Toasts);
  protected readonly auth = inject(AuthService);

  readonly code = input.required<string>();
  protected readonly busy = signal(false);
  protected readonly preview = resource({
    params: () => normalizeCode(this.code()),
    loader: ({ params }) => this.api.invites.preview(params),
  });
  protected readonly daysLeft = computed(() => {
    const exp = valueOf(this.preview)?.expiresAt;
    return exp ? Math.max(1, Math.ceil((Date.parse(exp) - Date.now()) / 86_400_000)) : 0;
  });
  protected readonly benefits = [
    { key: 'b1', icon: 'calendar' },
    { key: 'b2', icon: 'nutrition' },
    { key: 'b3', icon: 'checkin' },
  ] as const;

  async accept(code: string) {
    this.busy.set(true);
    try {
      const me = await this.api.invites.accept(code);
      this.auth.setUser(me);
      await this.toasts.show('invite.accepted', { name: me.coach?.name });
      await this.router.navigateByUrl(homeUrl(me), { replaceUrl: true });
    } catch (err) {
      await this.toasts.error(err);
      if (errorCode(err) !== 'NETWORK') this.preview.reload();
    } finally {
      this.busy.set(false);
    }
  }
}
