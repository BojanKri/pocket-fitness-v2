import { Component, inject, resource, signal } from '@angular/core';
import { valueOf } from '../../ui/resource';
import {
  AlertController,
  IonRefresher,
  IonRefresherContent,
  type RefresherCustomEvent,
} from '@ionic/angular';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import type { CoachRequest, CoachStatus } from '@pf/contracts';
import { Api } from '../../core/api/api.service';
import { relativeTime } from '../../core/i18n/format';
import { Toasts } from '../../core/ui/toast.service';
import { Avatar } from '../../ui/avatar';
import { EmptyState } from '../../ui/empty-state';
import { PAGE } from '../../ui/ionic';
import { Segmented } from '../../ui/segmented';

/** Admin: zahtevi trenera – odobri / odbij (P4). */
@Component({
  imports: [...PAGE, IonRefresher, IonRefresherContent, Avatar, EmptyState, Segmented, TranslocoPipe],
  template: `
    <ion-header class="ion-no-border">
      <ion-toolbar>
        <ion-buttons slot="start"><ion-back-button defaultHref="/t/profile" text="" /></ion-buttons>
        <ion-title>{{ 'admin.title' | transloco }}</ion-title>
      </ion-toolbar>
    </ion-header>
    <ion-content>
      <ion-refresher slot="fixed" (ionRefresh)="refresh($event)"><ion-refresher-content /></ion-refresher>
      <div class="pf-page">
        <pf-segmented
          [options]="[
            { value: 'PENDING', label: 'admin.status.PENDING' | transloco },
            { value: 'APPROVED', label: 'admin.status.APPROVED' | transloco },
            { value: 'REJECTED', label: 'admin.status.REJECTED' | transloco },
          ]"
          [(value)]="status"
        />
        @if (requests.isLoading() && !valueOf(requests)) {
          <div class="pf-skeleton" style="height: 140px"></div>
        } @else if (valueOf(requests)?.items?.length === 0) {
          <pf-empty-state icon="admin" [title]="'admin.empty.' + status() | transloco" />
        } @else {
          @for (r of valueOf(requests)?.items; track r.userId) {
            <article class="pf-card">
              <div class="pf-between" style="justify-content: flex-start; gap: 12px">
                <pf-avatar [name]="r.name" [size]="44" />
                <div class="pf-stack" style="gap: 2px; min-width: 0">
                  <span class="pf-h3">{{ r.name }}</span>
                  <span class="pf-small pf-muted">{{ r.email }}</span>
                </div>
              </div>
              @if (r.headline) {
                <p class="pf-text">{{ r.headline }}</p>
              }
              <p class="pf-small pf-muted" style="margin: 0">
                {{ 'admin.requested' | transloco: { when: time(r.createdAt) } }}
              </p>
              @if (r.status !== 'APPROVED') {
                <div class="pf-between">
                  @if (r.status === 'PENDING') {
                    <button
                      type="button"
                      class="pf-btn pf-btn--outline pf-btn--sm"
                      style="flex: 1"
                      (click)="reject(r)"
                      [disabled]="busyId() === r.userId"
                    >
                      {{ 'admin.reject' | transloco }}
                    </button>
                  }
                  <button
                    type="button"
                    class="pf-btn pf-btn--sm"
                    style="flex: 1"
                    (click)="approve(r)"
                    [disabled]="busyId() === r.userId"
                  >
                    {{ 'admin.approve' | transloco }}
                  </button>
                </div>
              }
            </article>
          }
        }
      </div>
    </ion-content>
  `,
})
export default class CoachRequestsPage {
  protected readonly valueOf = valueOf;
  private readonly api = inject(Api);
  private readonly alerts = inject(AlertController);
  private readonly t = inject(TranslocoService);
  private readonly toasts = inject(Toasts);

  protected readonly status = signal<CoachStatus>('PENDING');
  protected readonly busyId = signal<string | null>(null);
  protected readonly requests = resource({
    params: () => this.status(),
    loader: ({ params }) => this.api.admin.coachRequests(params),
  });

  protected time(iso: string) {
    return relativeTime(iso, this.t.getActiveLang());
  }

  async refresh(e: RefresherCustomEvent) {
    this.requests.reload();
    await e.target.complete();
  }

  async approve(r: CoachRequest) {
    await this.run(r, () => this.api.admin.approve(r.userId), 'admin.approved');
  }

  async reject(r: CoachRequest) {
    const alert = await this.alerts.create({
      header: this.t.translate('admin.rejectTitle', { name: r.name }),
      inputs: [
        { name: 'reason', type: 'textarea', placeholder: this.t.translate('admin.reasonPlaceholder') },
      ],
      buttons: [
        { text: this.t.translate('common.cancel'), role: 'cancel' },
        { text: this.t.translate('admin.reject'), role: 'destructive' },
      ],
    });
    await alert.present();
    const { role, data } = await alert.onDidDismiss<{ values: { reason?: string } }>();
    if (role !== 'destructive') return;
    const reason = data?.values?.reason?.trim() || undefined;
    await this.run(r, () => this.api.admin.reject(r.userId, reason), 'admin.rejected');
  }

  private async run(r: CoachRequest, action: () => Promise<unknown>, doneKey: string) {
    this.busyId.set(r.userId);
    try {
      await action();
      await this.toasts.show(doneKey, { name: r.name });
      this.requests.reload();
    } catch (err) {
      await this.toasts.error(err);
    } finally {
      this.busyId.set(null);
    }
  }
}
