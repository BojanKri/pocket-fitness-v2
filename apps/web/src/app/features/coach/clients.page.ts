import { Component, inject, resource, signal } from '@angular/core';
import { valueOf } from '../../ui/resource';
import { RouterLink } from '@angular/router';
import { IonContent, IonRefresher, IonRefresherContent, type RefresherCustomEvent } from '@ionic/angular';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import type { ClientSummary, CoachClientStatus } from '@pf/contracts';
import { Api } from '../../core/api/api.service';
import { shortDate } from '../../core/i18n/format';
import { Avatar } from '../../ui/avatar';
import { EmptyState } from '../../ui/empty-state';
import { Icon } from '../../ui/icon';
import { Segmented } from '../../ui/segmented';

/** Aktivni klijenti i arhiva "Bivši klijenti" (P13). Pun profil klijenta dolazi u Fazi 6. */
@Component({
  imports: [
    IonContent,
    IonRefresher,
    IonRefresherContent,
    RouterLink,
    Avatar,
    EmptyState,
    Icon,
    Segmented,
    TranslocoPipe,
  ],
  template: `
    <ion-content>
      <ion-refresher slot="fixed" (ionRefresh)="refresh($event)"><ion-refresher-content /></ion-refresher>
      <div class="pf-page pf-page--tab">
        <div class="pf-between">
          <h1 class="pf-h1">{{ 'tabs.clients' | transloco }}</h1>
          <a class="pf-btn pf-btn--sm" routerLink="/invites" [queryParams]="{ new: 1 }">
            <pf-icon name="plus" [size]="18" /> {{ 'clients.invite' | transloco }}
          </a>
        </div>
        <pf-segmented
          [options]="[
            { value: 'ACTIVE', label: 'clients.active' | transloco },
            { value: 'ENDED', label: 'clients.ended' | transloco },
          ]"
          [(value)]="status"
        />
        @if (clients.isLoading() && !valueOf(clients)) {
          @for (i of [1, 2, 3]; track i) {
            <div class="pf-skeleton" style="height: 64px"></div>
          }
        } @else if (clients.error()) {
          <pf-empty-state icon="alert" [title]="'errors.NETWORK' | transloco">
            <button type="button" class="pf-btn pf-btn--secondary" (click)="clients.reload()">
              {{ 'common.retry' | transloco }}
            </button>
          </pf-empty-state>
        } @else if (valueOf(clients)?.items?.length === 0) {
          @if (status() === 'ACTIVE') {
            <pf-empty-state
              icon="clients"
              [title]="'clients.emptyTitle' | transloco"
              [text]="'clients.emptyText' | transloco"
            >
              <a class="pf-btn" routerLink="/invites" [queryParams]="{ new: 1 }">{{
                'invites.new' | transloco
              }}</a>
            </pf-empty-state>
          } @else {
            <pf-empty-state
              icon="clients"
              [title]="'clients.emptyEndedTitle' | transloco"
              [text]="'clients.emptyEndedText' | transloco"
            />
          }
        } @else {
          <ul class="pf-list">
            @for (c of valueOf(clients)?.items; track c.id) {
              <li>
                <a class="pf-row" [routerLink]="['/clients', c.id]">
                  <pf-avatar [name]="c.name" />
                  <span class="pf-row__body">
                    <span class="pf-row__title">{{ c.name }}</span>
                    <span class="pf-row__sub">{{ since(c) }}</span>
                  </span>
                  <span class="pf-row__end"><pf-icon name="chevron" [size]="18" /></span>
                </a>
              </li>
            }
          </ul>
        }
      </div>
    </ion-content>
  `,
})
export default class ClientsPage {
  protected readonly valueOf = valueOf;
  private readonly api = inject(Api);
  private readonly t = inject(TranslocoService);

  protected readonly status = signal<CoachClientStatus>('ACTIVE');
  protected readonly clients = resource({
    params: () => this.status(),
    loader: ({ params }) => this.api.coach.clients(params),
  });

  ionViewWillEnter() {
    this.clients.reload();
  }

  protected since(c: ClientSummary) {
    const lang = this.t.getActiveLang();
    return c.status === 'ACTIVE'
      ? this.t.translate('clients.since', { date: shortDate(c.startedAt, lang) })
      : this.t.translate('clients.endedOn', { date: shortDate(c.endedAt ?? c.startedAt, lang) });
  }

  async refresh(e: RefresherCustomEvent) {
    this.clients.reload();
    await e.target.complete();
  }
}
