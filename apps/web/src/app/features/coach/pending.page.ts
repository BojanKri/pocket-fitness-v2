import { Component, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { IonContent, IonSpinner } from '@ionic/angular';
import { TranslocoPipe } from '@jsverse/transloco';
import { AuthService } from '../../core/auth/auth.service';
import { homeUrl } from '../../core/auth/home';
import { Toasts } from '../../core/ui/toast.service';
import { Brand } from '../../ui/brand';
import { EmptyState } from '../../ui/empty-state';

/** Trener čeka odobrenje admina (P4) ili je odbijen. */
@Component({
  imports: [IonContent, IonSpinner, Brand, EmptyState, TranslocoPipe],
  template: `
    <ion-content>
      <div class="pf-page pf-page--full">
        <pf-brand />
        <div class="pf-spacer"></div>
        @let status = auth.user()?.coachStatus;
        <pf-empty-state
          [icon]="status === 'REJECTED' ? 'userX' : 'hourglass'"
          [title]="'pending.' + status + '.title' | transloco"
          [text]="'pending.' + status + '.text' | transloco: { name: auth.user()?.name }"
        >
          @if (status === 'PENDING') {
            <button type="button" class="pf-btn" (click)="check()" [disabled]="busy()">
              @if (busy()) {
                <ion-spinner name="crescent" />
              } @else {
                {{ 'pending.check' | transloco }}
              }
            </button>
          }
          <button type="button" class="pf-btn pf-btn--ghost" (click)="auth.logout()">
            {{ 'profile.logout' | transloco }}
          </button>
        </pf-empty-state>
        <div class="pf-spacer"></div>
      </div>
    </ion-content>
  `,
})
export default class PendingPage {
  protected readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly toasts = inject(Toasts);
  protected readonly busy = signal(false);

  async check() {
    this.busy.set(true);
    try {
      const me = await this.auth.reloadUser();
      if (me.coachStatus === 'APPROVED') await this.router.navigateByUrl(homeUrl(me), { replaceUrl: true });
      else await this.toasts.show('pending.stillPending');
    } catch (err) {
      await this.toasts.error(err);
    } finally {
      this.busy.set(false);
    }
  }
}
