import { Component, computed, inject, input, resource } from '@angular/core';
import { valueOf } from '../../ui/resource';
import { RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { Api } from '../../core/api/api.service';
import { shortDate } from '../../core/i18n/format';
import { EmptyState } from '../../ui/empty-state';
import { Icon } from '../../ui/icon';
import { PAGE } from '../../ui/ionic';

/** Trener: planovi ishrane jednog klijenta (/clients/:id/meal-plans). */
@Component({
  imports: [...PAGE, RouterLink, EmptyState, Icon, TranslocoPipe],
  template: `
    <ion-header class="ion-no-border">
      <ion-toolbar>
        <ion-buttons slot="start"><ion-back-button defaultHref="/t/clients" text="" /></ion-buttons>
        <ion-title>{{ 'plans.title' | transloco }}</ion-title>
      </ion-toolbar>
    </ion-header>
    <ion-content>
      <div class="pf-page">
        <div class="pf-between">
          <span class="pf-h2">{{ clientName() }}</span>
          <a class="pf-btn pf-btn--sm" routerLink="/meal-plans/new" [queryParams]="{ clientId: id() }">
            <pf-icon name="plus" [size]="18" /> {{ 'plans.new' | transloco }}
          </a>
        </div>
        @if (plans.isLoading() && !valueOf(plans)) {
          <div class="pf-skeleton" style="height: 88px"></div>
          <div class="pf-skeleton" style="height: 88px"></div>
        } @else if (!valueOf(plans)?.items?.length) {
          <pf-empty-state
            icon="nutrition"
            [title]="'plans.emptyTitle' | transloco"
            [text]="'plans.emptyText' | transloco"
          >
            <a class="pf-btn" routerLink="/meal-plans/new" [queryParams]="{ clientId: id() }">{{
              'plans.new' | transloco
            }}</a>
          </pf-empty-state>
        } @else {
          @for (p of valueOf(plans)!.items; track p.id) {
            <a class="pf-card card" [routerLink]="['/meal-plans', p.id]">
              <span class="pf-between">
                <span class="pf-h3">{{ p.name }}</span>
                <span class="pf-pill" [class.pf-pill--ok]="p.status === 'ACTIVE'">{{
                  'plans.status.' + p.status | transloco
                }}</span>
              </span>
              <span class="pf-small pf-muted">
                {{ 'plans.variants' | transloco: { n: p.variantCount } }} ·
                {{ 'plans.updated' | transloco: { date: date(p.updatedAt) } }}
              </span>
            </a>
          }
          <a class="pf-link pf-center" [routerLink]="['/clients', id(), 'nutrition']"
            >{{ 'clients.nutrition' | transloco }} →</a
          >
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
export default class MealPlansPage {
  protected readonly valueOf = valueOf;
  private readonly api = inject(Api);
  private readonly t = inject(TranslocoService);
  readonly id = input.required<string>();

  protected readonly plans = resource({
    params: () => this.id(),
    loader: ({ params }) => this.api.nutrition.plans(params),
  });
  private readonly clients = resource({ loader: () => this.api.coach.clients('ACTIVE') });
  protected readonly clientName = computed(
    () =>
      valueOf(this.plans)?.items[0]?.client.name ??
      valueOf(this.clients)?.items.find((c) => c.id === this.id())?.name ??
      '',
  );

  protected date(iso: string) {
    return shortDate(iso, this.t.getActiveLang());
  }

  ionViewWillEnter() {
    if (valueOf(this.plans)) this.plans.reload();
  }
}
