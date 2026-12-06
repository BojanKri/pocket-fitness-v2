import { Component, computed, inject, input, resource, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import type { ExerciseWeights } from '@pf/contracts';
import { Api } from '../../core/api/api.service';
import { AuthService } from '../../core/auth/auth.service';
import { EmptyState } from '../../ui/empty-state';
import { Icon } from '../../ui/icon';
import { PAGE } from '../../ui/ionic';
import { valueOf } from '../../ui/resource';
import { Segmented } from '../../ui/segmented';
import { fmtKg } from '../library/target';
import { todayStr } from './dates';
import {
  fold,
  maxKg,
  periodFrom,
  setsLine,
  shortDate,
  trend,
  WEIGHT_PERIODS,
  type WeightsPeriod,
} from './weights';

/** Koliko treninga po vežbi se vidi pre "Prikaži sve". */
const SHOWN = 3;

/**
 * Korišćene težine po vežbama (iz upisanih serija): trener za klijenta (`/clients/:id/weights`),
 * klijent za sebe (`/my-weights`).
 */
@Component({
  imports: [...PAGE, RouterLink, EmptyState, Icon, Segmented, TranslocoPipe],
  template: `
    <ion-header class="ion-no-border">
      <ion-toolbar>
        <ion-buttons slot="start"><ion-back-button [defaultHref]="backHref()" text="" /></ion-buttons>
        <ion-title>{{ 'weights.title' | transloco }}</ion-title>
      </ion-toolbar>
    </ion-header>
    <ion-content>
      <div class="pf-page">
        @if (coachView && valueOf(data); as d) {
          <p class="pf-text pf-muted who">{{ d.client.name }}</p>
        }
        <pf-segmented
          [options]="periods()"
          [value]="period()"
          (valueChange)="period.set($event)"
          [label]="'weights.period' | transloco"
        />

        @if (data.isLoading() && !valueOf(data)) {
          <div class="pf-skeleton" style="height: 150px"></div>
          <div class="pf-skeleton" style="height: 150px"></div>
        } @else if (data.error()) {
          <pf-empty-state icon="alert" [title]="'errors.NETWORK' | transloco" />
        } @else if (!items().length) {
          <pf-empty-state
            icon="training"
            [title]="'weights.emptyTitle' | transloco"
            [text]="(coachView ? 'weights.emptyTextCoach' : 'weights.emptyText') | transloco"
          />
        } @else {
          @if (items().length > 5) {
            <input
              class="pf-input"
              type="search"
              [attr.aria-label]="'weights.search' | transloco"
              [placeholder]="'weights.search' | transloco"
              [value]="query()"
              (input)="query.set($any($event.target).value)"
            />
          }
          <p class="pf-small pf-muted legend">{{ 'weights.legend' | transloco }}</p>
          @for (e of filtered(); track e.exerciseId) {
            <article class="pf-card ex" [attr.aria-labelledby]="'w-' + e.exerciseId">
              <header class="ex__head">
                <h2 class="pf-h3" [id]="'w-' + e.exerciseId">{{ e.name }}</h2>
                <span class="pf-small pf-muted">{{
                  'weights.times' | transloco: { n: e.sessions.length }
                }}</span>
              </header>
              <ul class="rows">
                @for (s of shown(e); track s.sessionId + s.key) {
                  <li>
                    <a class="row" [routerLink]="['/sessions', s.sessionId]">
                      <span class="row__date">{{ day(s.date) }}</span>
                      <span class="row__sets">{{ line(s.sets) }}</span>
                    </a>
                  </li>
                }
              </ul>
              @if (e.sessions.length > shownCount) {
                <button type="button" class="more" (click)="toggle(e.exerciseId)">
                  {{
                    expanded().has(e.exerciseId)
                      ? ('weights.less' | transloco)
                      : ('weights.more' | transloco: { n: e.sessions.length })
                  }}
                </button>
              }
              @if (maxOf(e); as m) {
                <footer class="ex__foot pf-small">
                  <span
                    ><strong>{{ 'weights.max' | transloco: { kg: kg(m) } }}</strong></span
                  >
                  @if (trendOf(e); as tr) {
                    <span [class]="'trend trend--' + tr">
                      @if (tr !== 'same') {
                        <pf-icon [name]="tr" [size]="14" [stroke]="2.5" />
                      }
                      {{ 'weights.trend.' + tr | transloco }}
                    </span>
                  }
                </footer>
              }
            </article>
          } @empty {
            <p class="pf-small pf-muted">{{ 'weights.noMatch' | transloco }}</p>
          }
        }
      </div>
    </ion-content>
  `,
  styles: `
    .who {
      margin: -8px 0 0;
    }
    .legend {
      margin: 0;
    }
    .ex {
      gap: 8px;
      padding: 14px 16px;
    }
    .ex__head {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 8px;
      h2 {
        margin: 0;
      }
    }
    .rows {
      list-style: none;
      margin: 0;
      padding: 0;
      display: flex;
      flex-direction: column;
    }
    .row {
      display: grid;
      grid-template-columns: 56px minmax(0, 1fr);
      gap: 10px;
      padding: 7px 0;
      border-top: 1px solid var(--pf-line);
      color: var(--pf-ink);
      text-decoration: none;
      font-variant-numeric: tabular-nums;
    }
    .row__date {
      color: var(--pf-muted);
      font-size: 13px;
      padding-top: 1px;
    }
    .row__sets {
      font-size: 15px;
      font-weight: 500;
    }
    .more {
      align-self: flex-start;
      border: 0;
      background: none;
      padding: 2px 0;
      color: var(--pf-ink);
      font: 600 13px var(--pf-font);
      text-decoration: underline;
      cursor: pointer;
    }
    .ex__foot {
      display: flex;
      flex-wrap: wrap;
      gap: 4px 12px;
      align-items: center;
    }
    .trend {
      display: inline-flex;
      align-items: center;
      gap: 3px;
      color: var(--pf-muted);
    }
    .trend--up {
      color: var(--ion-color-success);
    }
    .trend--down {
      color: var(--pf-danger);
    }
  `,
})
export default class WeightsPage {
  protected readonly valueOf = valueOf;
  private readonly api = inject(Api);
  private readonly t = inject(TranslocoService);
  protected readonly coachView = inject(AuthService).isCoach();

  /** Id klijenta (trener); klijent gleda svoje. */
  readonly id = input<string>();

  protected readonly period = signal<WeightsPeriod>('4w');
  protected readonly query = signal('');
  protected readonly expanded = signal<Set<string>>(new Set());
  protected readonly shownCount = SHOWN;

  protected readonly data = resource({
    params: () => ({ clientId: this.id(), from: periodFrom(this.period(), todayStr()) }),
    loader: ({ params }) => this.api.sessions.weights(params),
  });
  protected readonly items = computed(() => valueOf(this.data)?.items ?? []);
  protected readonly filtered = computed(() => {
    const q = fold(this.query().trim());
    return q ? this.items().filter((e) => fold(e.name).includes(q)) : this.items();
  });
  protected readonly periods = computed(() => {
    this.data.value(); // posle učitavanja prevoda
    return WEIGHT_PERIODS.map((p) => ({ value: p, label: this.t.translate(`weights.periods.${p}`) }));
  });
  protected readonly backHref = computed(() =>
    this.id() ? `/clients/${this.id()}?tab=training` : '/c/training',
  );

  ionViewWillEnter() {
    if (valueOf(this.data)) this.data.reload();
  }

  private lang() {
    return this.t.getActiveLang();
  }

  protected shown(e: ExerciseWeights) {
    return this.expanded().has(e.exerciseId) ? e.sessions : e.sessions.slice(0, SHOWN);
  }

  protected toggle(id: string) {
    this.expanded.update((s) => {
      const next = new Set(s);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }

  protected day(d: string) {
    return shortDate(d, this.lang());
  }
  protected line(sets: ExerciseWeights['sessions'][number]['sets']) {
    return setsLine(sets, this.lang());
  }
  protected kg(n: number) {
    return fmtKg(n, this.lang());
  }
  protected maxOf = maxKg;
  protected trendOf = trend;
}
