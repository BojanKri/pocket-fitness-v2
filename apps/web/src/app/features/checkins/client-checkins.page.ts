import { Component, computed, inject, input, resource } from '@angular/core';
import { valueOf } from '../../ui/resource';
import { RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import type { CheckinAssignment } from '@pf/contracts';
import { Api } from '../../core/api/api.service';
import { EmptyState } from '../../ui/empty-state';
import { Icon } from '../../ui/icon';
import { PAGE } from '../../ui/ionic';
import { scheduleLabel, shortDate } from './checkin-utils';

/** Trener: check-in dodele jednog klijenta (/clients/:id/checkins). */
@Component({
  imports: [...PAGE, RouterLink, EmptyState, Icon, TranslocoPipe],
  template: `
    <ion-header class="ion-no-border">
      <ion-toolbar>
        <ion-buttons slot="start"><ion-back-button defaultHref="/t/clients" text="" /></ion-buttons>
        <ion-title>{{ 'checkins.title' | transloco }}</ion-title>
      </ion-toolbar>
    </ion-header>
    <ion-content>
      <div class="pf-page">
        <div class="pf-between">
          <span class="pf-h2">{{ clientName() }}</span>
          <a class="pf-btn pf-btn--sm" routerLink="/checkins/new" [queryParams]="{ clientId: id() }">
            <pf-icon name="plus" [size]="18" /> {{ 'checkins.assign' | transloco }}
          </a>
        </div>
        @if (list.isLoading() && !valueOf(list)) {
          <div class="pf-skeleton" style="height: 120px"></div>
        } @else if (!valueOf(list)?.items?.length) {
          <pf-empty-state
            icon="checkin"
            [title]="'checkins.coachEmptyTitle' | transloco"
            [text]="'checkins.coachEmptyText' | transloco"
          >
            <a class="pf-btn" routerLink="/checkins/new" [queryParams]="{ clientId: id() }">{{
              'checkins.assign' | transloco
            }}</a>
          </pf-empty-state>
        } @else {
          @for (a of valueOf(list)!.items; track a.id) {
            <a class="pf-card card" [routerLink]="['/checkins', a.id]">
              <span class="pf-between">
                <span class="pf-h3">{{ a.name }}</span>
                <span
                  class="pf-pill"
                  [class.pf-pill--ok]="a.status === 'ACTIVE'"
                  [class.pf-pill--warn]="a.status === 'PAUSED'"
                  >{{ 'checkins.assignmentStatus.' + a.status | transloco }}</span
                >
              </span>
              <span class="pf-small pf-muted"
                >{{ schedule(a) }}
                @if (a.nextDue) {
                  · {{ 'checkins.next' | transloco: { date: date(a.nextDue) } }}
                }
              </span>
              <span class="pf-small">
                {{
                  'checkins.statsLine'
                    | transloco: { submitted: a.stats.submitted, missed: a.stats.missed, open: a.stats.open }
                }}
              </span>
            </a>
          }
        }
      </div>
    </ion-content>
  `,
  styles: `
    .card {
      gap: 6px;
      color: inherit;
      text-decoration: none;
    }
  `,
})
export default class ClientCheckinsPage {
  protected readonly valueOf = valueOf;
  private readonly api = inject(Api);
  private readonly t = inject(TranslocoService);
  readonly id = input.required<string>();

  protected readonly list = resource({
    params: () => this.id(),
    loader: ({ params }) => this.api.checkins.assignments(params),
  });
  private readonly clients = resource({ loader: () => this.api.coach.clients('ACTIVE') });
  protected readonly clientName = computed(
    () =>
      valueOf(this.list)?.items[0]?.client.name ??
      valueOf(this.clients)?.items.find((c) => c.id === this.id())?.name ??
      '',
  );

  protected schedule(a: CheckinAssignment) {
    return scheduleLabel(a, (k, p) => this.t.translate(k, p), this.t.getActiveLang());
  }
  protected date(d: string) {
    return shortDate(d, this.t.getActiveLang());
  }
  ionViewWillEnter() {
    if (valueOf(this.list)) this.list.reload();
  }
}
