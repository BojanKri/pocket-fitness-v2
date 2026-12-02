import { Component, inject, resource } from '@angular/core';
import { valueOf } from '../../ui/resource';
import { RouterLink } from '@angular/router';
import {
  AlertController,
  IonContent,
  IonRefresher,
  IonRefresherContent,
  type RefresherCustomEvent,
} from '@ionic/angular';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import type { CheckinInstanceSummary } from '@pf/contracts';
import { Api } from '../../core/api/api.service';
import { Toasts } from '../../core/ui/toast.service';
import { EmptyState } from '../../ui/empty-state';
import { Icon } from '../../ui/icon';
import { todayStr } from '../sessions/dates';
import { STATUS_CLASS, scheduleLabel, shortDate, statusKey } from './checkin-utils';

/** Klijent – tab Check-in: šta treba popuniti, istorija, aktivne dodele, jutarnji podsetnik. */
@Component({
  imports: [IonContent, IonRefresher, IonRefresherContent, RouterLink, EmptyState, Icon, TranslocoPipe],
  template: `
    <ion-content>
      <ion-refresher slot="fixed" (ionRefresh)="refresh($event)"><ion-refresher-content /></ion-refresher>
      <div class="pf-page pf-page--tab">
        <h1 class="pf-h1">{{ 'tabs.checkin' | transloco }}</h1>
        @if (data.isLoading() && !valueOf(data)) {
          <div class="pf-skeleton" style="height: 140px"></div>
          <div class="pf-skeleton" style="height: 200px"></div>
        } @else if (valueOf(data); as d) {
          @if (d.open.length) {
            <section class="pf-stack">
              <h2 class="pf-eyebrow">{{ 'checkins.toFill' | transloco }}</h2>
              @for (i of d.open; track i.id) {
                <a class="pf-card pf-card--hero open" [routerLink]="['/checkins/responses', i.id, 'fill']">
                  <span class="pf-between">
                    <span class="pf-h3">{{ i.name }}</span>
                    <span class="pf-pill" [class]="cls(i)">{{
                      statusKey(i.status, i.late) | transloco
                    }}</span>
                  </span>
                  <span class="pf-small pf-muted">{{ dueLabel(i) }}</span>
                  <span class="pf-btn pf-btn--accent pf-btn--sm" style="align-self: flex-start"
                    >{{ 'checkins.fill' | transloco }} <pf-icon name="arrow" [size]="16"
                  /></span>
                </a>
              }
            </section>
          } @else if (d.assignments.length) {
            <pf-empty-state icon="check" [title]="'checkins.allDone' | transloco" [text]="nextText()" />
          } @else {
            <pf-empty-state
              icon="checkin"
              [title]="'checkins.noneTitle' | transloco"
              [text]="'checkins.noneText' | transloco"
            />
          }

          @if (d.recent.length) {
            <section class="pf-stack">
              <h2 class="pf-eyebrow">{{ 'checkins.history' | transloco }}</h2>
              <ul class="pf-list">
                @for (i of d.recent; track i.id) {
                  <li>
                    <a class="pf-row" [routerLink]="['/checkins/responses', i.id]">
                      <span class="pf-row__body">
                        <span class="pf-row__title">{{ i.name }}</span>
                        <span class="pf-row__sub"
                          >{{ date(i.dueDate) }}
                          @if (i.commentCount) {
                            · <pf-icon name="comment" [size]="13" /> {{ i.commentCount }}
                          }
                        </span>
                      </span>
                      <span class="pf-pill" [class]="cls(i)">{{
                        statusKey(i.status, i.late) | transloco
                      }}</span>
                    </a>
                  </li>
                }
              </ul>
            </section>
          }

          @if (d.assignments.length) {
            <section class="pf-stack">
              <h2 class="pf-eyebrow">{{ 'checkins.mine' | transloco }}</h2>
              <ul class="pf-list">
                @for (a of d.assignments; track a.id) {
                  <li>
                    <a class="pf-row" [routerLink]="['/checkins', a.id]">
                      <span class="pf-row__body">
                        <span class="pf-row__title">{{ a.name }}</span>
                        <span class="pf-row__sub"
                          >{{ schedule(a) }}
                          @if (a.status === 'PAUSED') {
                            · {{ 'checkins.assignmentStatus.PAUSED' | transloco }}
                          }
                        </span>
                      </span>
                      <span class="pf-row__end"><pf-icon name="chevron" [size]="18" /></span>
                    </a>
                  </li>
                }
              </ul>
            </section>
            <button type="button" class="pf-row reminder" (click)="setReminder()">
              <span class="pf-row__icon"><pf-icon name="bell" [stroke]="1.75" /></span>
              <span class="pf-row__body">
                <span class="pf-row__title">{{ 'checkins.reminder' | transloco }}</span>
                <span class="pf-row__sub">{{ d.reminderTime ?? ('nutrition.reminderOff' | transloco) }}</span>
              </span>
              <span class="pf-row__end"><pf-icon name="chevron" [size]="18" /></span>
            </button>
          }
        }
      </div>
    </ion-content>
  `,
  styles: `
    .open {
      gap: 8px;
      text-decoration: none;
    }
    .reminder {
      background: var(--pf-surface);
    }
  `,
})
export default class MyCheckinsPage {
  protected readonly valueOf = valueOf;
  private readonly api = inject(Api);
  private readonly t = inject(TranslocoService);
  private readonly alerts = inject(AlertController);
  private readonly toasts = inject(Toasts);

  protected readonly data = resource({ loader: () => this.api.checkins.my() });
  protected readonly statusKey = statusKey;

  private lang() {
    return this.t.getActiveLang();
  }
  protected cls(i: CheckinInstanceSummary) {
    return STATUS_CLASS[i.status];
  }
  protected date(d: string) {
    return shortDate(d, this.lang());
  }
  protected schedule(a: Parameters<typeof scheduleLabel>[0]) {
    return scheduleLabel(a, (k, p) => this.t.translate(k, p), this.lang());
  }
  protected dueLabel(i: CheckinInstanceSummary) {
    return i.dueDate === todayStr()
      ? this.t.translate('checkins.dueToday')
      : this.t.translate('checkins.dueWas', { date: this.date(i.dueDate) });
  }
  protected nextText() {
    const next = (valueOf(this.data)?.assignments ?? [])
      .map((a) => a.nextDue)
      .filter((d): d is string => !!d && d > todayStr())
      .sort()[0];
    return next ? this.t.translate('checkins.next', { date: this.date(next) }) : '';
  }

  ionViewWillEnter() {
    if (valueOf(this.data)) this.data.reload();
  }
  async refresh(e: RefresherCustomEvent) {
    this.data.reload();
    await e.target.complete();
  }

  async setReminder() {
    const alert = await this.alerts.create({
      header: this.t.translate('checkins.reminder'),
      message: this.t.translate('nutrition.reminderHint'),
      inputs: [{ name: 'time', type: 'time', value: valueOf(this.data)?.reminderTime ?? '07:00' }],
      buttons: [
        { text: this.t.translate('common.cancel'), role: 'cancel' },
        { text: this.t.translate('common.save'), role: 'confirm' },
      ],
    });
    await alert.present();
    const r = await alert.onDidDismiss<{ values: { time?: string } }>();
    if (r.role !== 'confirm') return;
    const v = r.data?.values?.time ?? '';
    try {
      await this.api.checkins.reminder(/^\d{2}:\d{2}$/.test(v) ? v : null);
      await this.toasts.show('nutrition.reminderSaved');
      this.data.reload();
    } catch (err) {
      await this.toasts.error(err);
    }
  }
}
