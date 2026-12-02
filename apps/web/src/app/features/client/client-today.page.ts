import { Component, computed, inject, resource, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonRefresher, IonRefresherContent, type RefresherCustomEvent } from '@ionic/angular';
import { TranslocoPipe } from '@jsverse/transloco';
import type { NutritionDay } from '@pf/contracts';
import { Api } from '../../core/api/api.service';
import { AuthService } from '../../core/auth/auth.service';
import { watchSessionEvents } from '../../core/notifications/notifications.store';
import { Toasts } from '../../core/ui/toast.service';
import { Avatar } from '../../ui/avatar';
import { valueOf } from '../../ui/resource';
import { Icon } from '../../ui/icon';
import { MacroSummary } from '../nutrition/macro-summary';
import { todayStr } from '../sessions/dates';
import { SessionCard } from '../sessions/session-card';
import { Greeting } from '../shared/greeting';
import { PushCard } from '../shared/push-card';

type Meal = NutritionDay['meals'][number];

/** Danas (klijent): današnji trening, check-in, ishrana (prsten, voda, obroci iz plana jednim dodirom), trener. */
@Component({
  imports: [
    IonContent,
    IonRefresher,
    IonRefresherContent,
    RouterLink,
    Avatar,
    Icon,
    MacroSummary,
    Greeting,
    PushCard,
    SessionCard,
    TranslocoPipe,
  ],
  template: `
    <ion-content>
      <ion-refresher slot="fixed" (ionRefresh)="refresh($event)"><ion-refresher-content /></ion-refresher>
      @let user = auth.user()!;
      <div class="pf-page pf-page--tab">
        <pf-greeting [name]="user.name" />
        <pf-push-card />

        @if (!user.coach) {
          <div class="pf-card pf-card--hero">
            <span class="pf-small pf-muted">{{ 'today.noCoachEyebrow' | transloco }}</span>
            <h2 class="pf-h2">{{ 'today.noCoachTitle' | transloco }}</h2>
            <p class="pf-text pf-muted">{{ 'today.noCoachText' | transloco }}</p>
            <a class="pf-btn pf-btn--accent" routerLink="/invite">
              <pf-icon name="ticket" [size]="18" /> {{ 'invite.enterCode' | transloco }}
            </a>
          </div>
        } @else {
          <!-- Trening -->
          <section class="pf-stack pf-stack--sm" aria-labelledby="training-h">
            <h2 class="pf-eyebrow" id="training-h">{{ 'today.clientNext' | transloco }}</h2>
            @if (sessions.isLoading() && !valueOf(sessions)) {
              <div class="pf-skeleton" style="height: 110px"></div>
            } @else if (sessionItems().length) {
              @for (s of sessionItems(); track s.id; let first = $first) {
                <pf-session-card [session]="s" [hero]="first && s.status === 'SCHEDULED'" />
              }
            } @else {
              <a class="pf-row soft" routerLink="/c/training">
                <span class="pf-row__icon"><pf-icon name="training" [stroke]="1.75" /></span>
                <span class="pf-row__body">
                  <span class="pf-row__title">{{ 'today.noSessionTitle' | transloco }}</span>
                  <span class="pf-row__sub">{{ 'today.seeCalendar' | transloco }}</span>
                </span>
                <span class="pf-row__end"><pf-icon name="chevron" [size]="18" /></span>
              </a>
            }
          </section>

          <!-- Check-in -->
          @if (checkinOpen().length) {
            @let first = checkinOpen()[0]!;
            <a class="pf-card checkin" [routerLink]="['/checkins/responses', first.id, 'fill']">
              <span class="pf-row__icon"><pf-icon name="checkin" [stroke]="1.75" /></span>
              <span class="pf-stack" style="gap: 2px; flex: 1; min-width: 0">
                <span class="pf-h3">{{ first.name }}</span>
                <span class="pf-small pf-muted">{{
                  (checkinOpen().length > 1
                    ? 'today.checkinMany'
                    : first.status === 'LATE'
                      ? 'today.checkinLate'
                      : 'today.checkinToday'
                  ) | transloco: { n: checkinOpen().length }
                }}</span>
              </span>
              <span class="pf-btn pf-btn--sm">{{ 'checkins.fill' | transloco }}</span>
            </a>
          }
        }

        <!-- Ishrana -->
        <section class="pf-stack pf-stack--sm" aria-labelledby="nutrition-h">
          <div class="pf-between">
            <h2 class="pf-eyebrow" id="nutrition-h">{{ 'today.nutrition' | transloco }}</h2>
            <a class="pf-link pf-small" routerLink="/c/nutrition">{{ 'today.openNutrition' | transloco }}</a>
          </div>
          @if (day.isLoading() && !valueOf(day)) {
            <div class="pf-skeleton" style="height: 170px"></div>
          } @else if (valueOf(day); as d) {
            <pf-macro-summary [totals]="d.totals" [goal]="d.goal" />
            <div class="pf-between water">
              <span class="pf-small">
                <pf-icon name="water" [size]="16" /> {{ 'nutrition.water' | transloco }}
                <strong>{{ d.waterMl }} ml</strong>
              </span>
              <span class="water__btns">
                <button
                  type="button"
                  class="pf-icon-btn pf-icon-btn--filled"
                  (click)="water(-250)"
                  aria-label="−250 ml"
                  [disabled]="d.waterMl === 0"
                >
                  −
                </button>
                <button
                  type="button"
                  class="pf-icon-btn pf-icon-btn--filled"
                  (click)="water(250)"
                  aria-label="+250 ml"
                >
                  <pf-icon name="plus" [size]="18" />
                </button>
              </span>
            </div>
            @if (d.plan && d.meals.length) {
              <div class="pf-card meals">
                <span class="pf-small pf-muted">{{
                  'today.planVariant' | transloco: { name: variantName(d) }
                }}</span>
                <ul>
                  @for (m of d.meals; track m.key) {
                    <li>
                      <span class="meal">
                        <span class="pf-text"
                          >{{ m.name }}
                          @if (m.time) {
                            <span class="pf-small pf-muted"> · {{ m.time }}</span>
                          }
                        </span>
                        <span class="pf-small pf-muted">{{ round(option(m).macros.kcal) }} kcal</span>
                      </span>
                      <button
                        type="button"
                        class="pf-icon-btn"
                        [class.logged]="!!m.loggedOptionKey"
                        [attr.aria-pressed]="!!m.loggedOptionKey"
                        [attr.aria-label]="
                          (m.loggedOptionKey ? 'today.unlogMeal' : 'today.logMeal')
                            | transloco: { name: m.name }
                        "
                        [disabled]="busy()"
                        (click)="toggle(d, m)"
                      >
                        <pf-icon [name]="m.loggedOptionKey ? 'check' : 'plus'" [size]="18" />
                      </button>
                    </li>
                  }
                </ul>
              </div>
            }
          }
        </section>

        @if (user.coach; as coach) {
          <div class="pf-card pf-card--outline coach">
            <pf-avatar [name]="coach.name" [size]="40" />
            <div class="pf-stack" style="gap: 2px">
              <span class="pf-small pf-muted">{{ 'today.yourCoach' | transloco }}</span>
              <span class="pf-h3">{{ coach.name }}</span>
            </div>
          </div>
        }
      </div>
    </ion-content>
  `,
  styles: `
    .coach {
      flex-direction: row;
      align-items: center;
      gap: 12px;
    }
    .soft {
      background: var(--pf-surface);
    }
    .checkin {
      flex-direction: row;
      align-items: center;
      gap: 12px;
      padding: 16px;
      text-decoration: none;
      color: inherit;
      .pf-row__icon {
        background: var(--pf-accent-soft);
        color: var(--pf-accent);
      }
    }
    .water {
      padding: 0 4px;
      .pf-small {
        display: inline-flex;
        align-items: center;
        gap: 6px;
      }
    }
    .water__btns {
      display: inline-flex;
      gap: 6px;
      .pf-icon-btn {
        width: 40px;
        height: 40px;
        font-size: 20px;
      }
    }
    .meals {
      gap: 8px;
      padding: 14px 12px 8px 18px;
      ul {
        list-style: none;
        margin: 0;
        padding: 0;
        display: flex;
        flex-direction: column;
      }
      li {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        padding: 4px 0;
      }
      .meal {
        display: flex;
        flex-direction: column;
        min-width: 0;
      }
      .pf-icon-btn {
        flex: none;
        border: 1.5px solid var(--pf-line);
        /* Uneto = stanje "gotovo" – ista zelena kao Poslato / Završeno. */
        &.logged {
          background: var(--pf-ok-bg);
          border-color: var(--pf-ok-bg);
          color: var(--pf-ok);
        }
      }
    }
  `,
})
export default class ClientTodayPage {
  protected readonly valueOf = valueOf;
  private readonly api = inject(Api);
  private readonly toasts = inject(Toasts);
  protected readonly auth = inject(AuthService);
  protected readonly busy = signal(false);
  protected readonly round = Math.round;

  private readonly hasCoach = computed(() => !!this.auth.user()?.coach);
  protected readonly sessions = resource({
    params: () => (this.hasCoach() ? { from: todayStr(), to: todayStr() } : undefined),
    loader: ({ params }) => this.api.sessions.list(params),
  });
  protected readonly checkins = resource({
    params: () => (this.hasCoach() ? true : undefined),
    loader: () => this.api.checkins.my(),
  });
  protected readonly day = resource({
    params: () => ({ date: todayStr() }),
    loader: ({ params }) => this.api.nutrition.day(params),
  });

  protected readonly sessionItems = computed(() =>
    (valueOf(this.sessions)?.items ?? []).filter((s) => s.status !== 'CANCELLED'),
  );
  protected readonly checkinOpen = computed(() => valueOf(this.checkins)?.open ?? []);

  protected variantName(d: NutritionDay) {
    return d.variants.find((v) => v.key === d.variantKey)?.name ?? '';
  }
  protected option(m: Meal) {
    return m.options.find((o) => o.key === m.loggedOptionKey) ?? m.options[0]!;
  }

  constructor() {
    watchSessionEvents(() => this.sessions.reload());
  }

  ionViewWillEnter() {
    this.sessions.reload();
    this.checkins.reload();
    this.day.reload();
  }

  async refresh(e: RefresherCustomEvent) {
    this.ionViewWillEnter();
    await e.target.complete();
  }

  /** Jednim dodirom: unesi obrok iz plana (prva ili već uneta opcija); ponovni dodir poništava. */
  async toggle(d: NutritionDay, m: Meal) {
    if (!d.plan || !d.variantKey) return;
    this.busy.set(true);
    try {
      this.day.set(
        await this.api.nutrition.logFromPlan({
          date: d.date,
          planId: d.plan.id,
          variantKey: d.variantKey,
          mealKey: m.key,
          optionKey: this.option(m).key,
        }),
      );
    } catch (err) {
      await this.toasts.error(err);
    } finally {
      this.busy.set(false);
    }
  }

  async water(delta: number) {
    const d = valueOf(this.day);
    if (!d) return;
    const ml = Math.max(0, d.waterMl + delta);
    this.day.set({ ...d, waterMl: ml });
    await this.api.nutrition.water({ date: d.date, ml }).catch((err) => this.toasts.error(err));
  }
}
