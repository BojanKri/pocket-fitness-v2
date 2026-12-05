import { Component, computed, inject, input, resource, signal, viewChild } from '@angular/core';
import { valueOf } from '../../ui/resource';
import { Router, RouterLink } from '@angular/router';
import { ActionSheetController, AlertController } from '@ionic/angular';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import type { CheckinAssignmentDetail } from '@pf/contracts';
import { Api } from '../../core/api/api.service';
import { AuthService } from '../../core/auth/auth.service';
import { Toasts } from '../../core/ui/toast.service';
import { EmptyState } from '../../ui/empty-state';
import { Icon } from '../../ui/icon';
import { PAGE } from '../../ui/ionic';
import { Segmented } from '../../ui/segmented';
import { STATUS_CLASS, scheduleLabel, shortDate, statusKey } from './checkin-utils';
import { ProgressView } from './progress-view';
import { TrendChart } from './trend-chart';

type Tab = 'answers' | 'progress' | 'trend';

/**
 * Dodela check-in-a: raspored, statistika, odgovori po danima, napredak (trener: tabela, poređenje, PDF),
 * trend (skala/broj), radnje trenera.
 */
@Component({
  imports: [...PAGE, RouterLink, EmptyState, Icon, Segmented, TrendChart, ProgressView, TranslocoPipe],
  template: `
    <ion-header class="ion-no-border">
      <ion-toolbar>
        <ion-buttons slot="start"
          ><ion-back-button [defaultHref]="auth.isCoach() ? '/t/clients' : '/c/checkin'" text=""
        /></ion-buttons>
        <ion-title>{{ 'checkins.title' | transloco }}</ion-title>
      </ion-toolbar>
    </ion-header>
    <ion-content>
      <div class="pf-page">
        @if (data.isLoading() && !valueOf(data)) {
          <div class="pf-skeleton" style="height: 140px"></div>
          <div class="pf-skeleton" style="height: 240px"></div>
        } @else if (valueOf(data); as d) {
          @let a = d.assignment;
          <section class="pf-card head">
            <div class="pf-between">
              <span
                class="pf-pill"
                [class.pf-pill--ok]="a.status === 'ACTIVE'"
                [class.pf-pill--warn]="a.status === 'PAUSED'"
                >{{ 'checkins.assignmentStatus.' + a.status | transloco }}</span
              >
              @if (isCoach() && a.status !== 'ENDED') {
                <button
                  type="button"
                  class="pf-icon-btn"
                  (click)="actions()"
                  [attr.aria-label]="'checkins.actions' | transloco"
                >
                  <pf-icon name="more" />
                </button>
              }
            </div>
            <h1 class="pf-h2" style="margin: 0">{{ a.name }}</h1>
            <span class="pf-small pf-muted"
              >{{ isCoach() ? a.client.name : a.coach.name }} · {{ schedule() }}</span
            >
            <span class="pf-small pf-muted">
              {{ 'checkins.since' | transloco: { date: date(a.startDate) } }}
              @if (a.endDate) {
                · {{ 'checkins.until' | transloco: { date: date(a.endDate) } }}
              }
              @if (a.nextDue) {
                · {{ 'checkins.next' | transloco: { date: date(a.nextDue) } }}
              }
            </span>
            <div class="stats">
              <span
                ><strong>{{ a.stats.submitted }}</strong
                ><span class="pf-small pf-muted">{{ 'checkins.stats.submitted' | transloco }}</span></span
              >
              <span
                ><strong>{{ a.stats.late }}</strong
                ><span class="pf-small pf-muted">{{ 'checkins.stats.late' | transloco }}</span></span
              >
              <span
                ><strong>{{ a.stats.missed }}</strong
                ><span class="pf-small pf-muted">{{ 'checkins.stats.missed' | transloco }}</span></span
              >
              <span
                ><strong>{{ a.stats.open }}</strong
                ><span class="pf-small pf-muted">{{ 'checkins.stats.open' | transloco }}</span></span
              >
            </div>
          </section>

          <pf-segmented [options]="tabs()" [value]="tab()" (valueChange)="chosenTab.set($event)" />

          @if (tab() === 'answers') {
            @if (!d.instances.length) {
              <pf-empty-state
                icon="checkin"
                [title]="'checkins.noInstances' | transloco"
                [text]="a.nextDue ? ('checkins.next' | transloco: { date: date(a.nextDue) }) : ''"
              />
            } @else {
              <ul class="pf-list">
                @for (i of d.instances; track i.id) {
                  <li>
                    <a class="pf-row" [routerLink]="['/checkins/responses', i.id]">
                      <span class="pf-row__body">
                        <span class="pf-row__title">{{ date(i.dueDate, true) }}</span>
                        @if (i.commentCount) {
                          <span class="pf-row__sub"
                            ><pf-icon name="comment" [size]="14" /> {{ i.commentCount }}</span
                          >
                        }
                      </span>
                      <span class="pf-pill" [class]="cls(i.status)">{{
                        statusKey(i.status, i.late) | transloco
                      }}</span>
                    </a>
                  </li>
                }
              </ul>
            }
          } @else if (tab() === 'progress') {
            <pf-progress-view [assignment]="a" />
          } @else {
            @if (trend.isLoading() && !valueOf(trend)) {
              <div class="pf-skeleton" style="height: 220px"></div>
            } @else if (!valueOf(trend)?.series?.length) {
              <pf-empty-state
                icon="trend"
                [title]="'checkins.trend.noSeries' | transloco"
                [text]="'checkins.trend.noSeriesText' | transloco"
              />
            } @else {
              @for (s of valueOf(trend)!.series; track s.key) {
                <section class="pf-card chart"><pf-trend-chart [series]="s" [lang]="lang()" /></section>
              }
            }
          }
        }
      </div>
    </ion-content>
  `,
  styles: `
    .head {
      gap: 8px;
    }
    .stats {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 8px;
      margin-top: 6px;
      > span {
        display: flex;
        flex-direction: column;
        gap: 2px;
        strong {
          font-size: 20px;
        }
      }
    }
    .chart {
      padding: 16px 16px 12px;
    }
    .pf-row__sub {
      display: inline-flex;
      align-items: center;
      gap: 4px;
    }
  `,
})
export default class CheckinAssignmentPage {
  protected readonly valueOf = valueOf;
  private readonly api = inject(Api);
  private readonly router = inject(Router);
  private readonly t = inject(TranslocoService);
  private readonly sheets = inject(ActionSheetController);
  private readonly alerts = inject(AlertController);
  private readonly toasts = inject(Toasts);
  protected readonly auth = inject(AuthService);

  readonly id = input.required<string>();
  /** ?tab=progress|trend (deep link, npr. iz profila klijenta). */
  readonly tabParam = input<string>(undefined, { alias: 'tab' });
  protected readonly chosenTab = signal<Tab | null>(null);
  protected readonly tab = computed<Tab>(() => {
    const t = this.chosenTab() ?? this.tabParam();
    if (t === 'trend') return 'trend';
    // Napredak vidi samo trener.
    if (t === 'progress' && this.isCoach()) return 'progress';
    return 'answers';
  });
  private readonly progressView = viewChild(ProgressView);
  protected readonly data = resource({
    params: () => this.id(),
    loader: ({ params }) => this.api.checkins.assignment(params),
  });
  protected readonly trend = resource({
    params: () => (this.tab() === 'trend' ? this.id() : undefined),
    loader: ({ params }) => this.api.checkins.trend(params),
  });
  protected readonly isCoach = computed(
    () => valueOf(this.data)?.assignment.coach.id === this.auth.user()?.id,
  );
  protected readonly tabs = computed(() => [
    { value: 'answers' as Tab, label: this.t.translate('checkins.answersTab') },
    ...(this.isCoach()
      ? [{ value: 'progress' as Tab, label: this.t.translate('checkins.progressTab') }]
      : []),
    { value: 'trend' as Tab, label: this.t.translate('checkins.trendTab') },
  ]);
  protected readonly statusKey = statusKey;
  protected readonly lang = () => this.t.getActiveLang();
  protected readonly schedule = computed(() => {
    const a = valueOf(this.data)?.assignment;
    return a ? scheduleLabel(a, (k, p) => this.t.translate(k, p), this.lang()) : '';
  });

  protected cls(s: keyof typeof STATUS_CLASS) {
    return STATUS_CLASS[s];
  }
  protected date(d: string, _long = false) {
    return shortDate(d, this.lang());
  }

  ionViewWillEnter() {
    if (valueOf(this.data)) this.data.reload();
    if (valueOf(this.trend)) this.trend.reload();
    this.progressView()?.reload();
  }

  async actions() {
    const d = valueOf(this.data);
    if (!d) return;
    const a = d.assignment;
    const sheet = await this.sheets.create({
      header: a.name,
      buttons: [
        { text: this.t.translate('checkins.edit'), data: 'edit' },
        a.status === 'PAUSED'
          ? { text: this.t.translate('checkins.resume'), data: 'resume' }
          : { text: this.t.translate('checkins.pause'), data: 'pause' },
        { text: this.t.translate('checkins.end'), role: 'destructive', data: 'end' },
        { text: this.t.translate('common.cancel'), role: 'cancel' },
      ],
    });
    await sheet.present();
    const { data } = await sheet.onDidDismiss<'edit' | 'pause' | 'resume' | 'end'>();
    if (!data) return;
    if (data === 'edit') {
      await this.router.navigate(['/checkins', a.id, 'edit']);
      return;
    }
    if (data === 'end') {
      const alert = await this.alerts.create({
        header: this.t.translate('checkins.endTitle'),
        message: this.t.translate('checkins.endText'),
        buttons: [
          { text: this.t.translate('common.cancel'), role: 'cancel' },
          { text: this.t.translate('checkins.end'), role: 'destructive' },
        ],
      });
      await alert.present();
      if ((await alert.onDidDismiss()).role !== 'destructive') return;
    }
    try {
      const updated = await this.api.checkins.transition(a.id, data);
      this.data.set({ ...d, assignment: updated } satisfies CheckinAssignmentDetail);
      this.data.reload();
      await this.toasts.show(`checkins.done.${data}`);
    } catch (err) {
      await this.toasts.error(err);
    }
  }
}
