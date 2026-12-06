import { Component, computed, effect, inject, input, resource, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import {
  ActionSheetController,
  AlertController,
  IonRefresher,
  IonRefresherContent,
  IonSpinner,
  type RefresherCustomEvent,
} from '@ionic/angular';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import type { CheckinAssignment, ClientDetail } from '@pf/contracts';
import { Api } from '../../core/api/api.service';
import { relativeTime, shortDate as isoShortDate } from '../../core/i18n/format';
import { Toasts } from '../../core/ui/toast.service';
import { Avatar } from '../../ui/avatar';
import { EmptyState } from '../../ui/empty-state';
import { valueOf } from '../../ui/resource';
import { Icon } from '../../ui/icon';
import { PAGE } from '../../ui/ionic';
import { Segmented } from '../../ui/segmented';
import { scheduleLabel, shortDate } from '../checkins/checkin-utils';
import { MacroSummary } from '../nutrition/macro-summary';
import { addDays, todayStr } from '../sessions/dates';
import { SessionCard } from '../sessions/session-card';

type Tab = 'overview' | 'training' | 'nutrition' | 'checkins';
const TABS: Tab[] = ['overview', 'training', 'nutrition', 'checkins'];

/** Profil klijenta kod trenera: Pregled · Treninzi · Ishrana · Check-in + privatne napomene (P17). */
@Component({
  imports: [
    ...PAGE,
    IonRefresher,
    IonRefresherContent,
    IonSpinner,
    RouterLink,
    Avatar,
    EmptyState,
    Icon,
    Segmented,
    MacroSummary,
    SessionCard,
    TranslocoPipe,
  ],
  template: `
    <ion-header class="ion-no-border">
      <ion-toolbar>
        <ion-buttons slot="start"><ion-back-button defaultHref="/t/clients" text="" /></ion-buttons>
        <ion-title>{{ c()?.name }}</ion-title>
        @if (active()) {
          <ion-buttons slot="end">
            <button
              type="button"
              class="pf-icon-btn"
              (click)="actions()"
              [attr.aria-label]="'clientProfile.actions' | transloco"
            >
              <pf-icon name="more" />
            </button>
          </ion-buttons>
        }
      </ion-toolbar>
    </ion-header>
    <ion-content>
      <ion-refresher slot="fixed" (ionRefresh)="refresh($event)"><ion-refresher-content /></ion-refresher>
      <div class="pf-page">
        @if (detail.isLoading() && !c()) {
          <div class="pf-skeleton" style="height: 88px"></div>
          <div class="pf-skeleton" style="height: 240px"></div>
        } @else if (c(); as c) {
          <div class="head">
            <pf-avatar [name]="c.name" [size]="56" />
            <div class="pf-stack" style="gap: 2px; min-width: 0">
              <span class="pf-h2" style="margin: 0">{{ c.name }}</span>
              <span class="pf-small pf-muted ellipsis">{{ c.email }}</span>
              <span class="pf-small pf-muted">
                @if (c.status === 'ENDED') {
                  <span class="pf-pill pf-pill--warn">{{ 'clientProfile.ended' | transloco }}</span>
                }
                {{ 'clients.since' | transloco: { date: isoDate(c.startedAt) } }} ·
                {{
                  c.lastActiveAt
                    ? ('clientProfile.active' | transloco: { when: ago(c.lastActiveAt) })
                    : ('today.neverActive' | transloco)
                }}
              </span>
            </div>
          </div>

          <pf-segmented
            [options]="tabOptions()"
            [value]="tab()"
            (valueChange)="setTab($event)"
            [label]="'clientProfile.tabs' | transloco"
          />

          @switch (tab()) {
            @case ('overview') {
              <section class="stats" [attr.aria-label]="'clientProfile.stats30' | transloco">
                <div class="stat">
                  <strong>{{ c.stats.sessionsCompleted }}</strong><span>{{
                    'clientProfile.stat.completed' | transloco
                  }}</span>
                </div>
                <div class="stat">
                  <strong>{{ c.stats.sessionsMissed }}</strong><span>{{
                    'clientProfile.stat.missed' | transloco
                  }}</span>
                </div>
                <div class="stat">
                  <strong>{{ c.stats.sessionsUpcoming }}</strong><span>{{
                    'clientProfile.stat.upcoming' | transloco
                  }}</span>
                </div>
                <div class="stat">
                  <strong>{{ c.stats.checkinsSubmitted }}</strong><span>{{
                    'clientProfile.stat.checkins' | transloco
                  }}</span>
                </div>
                <div class="stat">
                  <strong>{{ c.stats.checkinsMissed }}</strong><span>{{
                    'clientProfile.stat.checkinsMissed' | transloco
                  }}</span>
                </div>
                <div class="stat">
                  <strong>{{ c.stats.foodLogDays7 }}/7</strong
                  ><span>{{ 'clientProfile.stat.foodLog' | transloco }}</span>
                </div>
              </section>
              <span class="pf-small pf-muted" style="margin-top: -12px">{{
                'clientProfile.stats30' | transloco
              }}</span>

              <section class="pf-stack pf-stack--sm">
                <h2 class="pf-eyebrow">{{ 'clientProfile.profile' | transloco }}</h2>
                @if (facts().length) {
                  <dl class="pf-card facts">
                    @for (f of facts(); track f.label) {
                      <div>
                        <dt class="pf-small pf-muted">{{ f.label | transloco }}</dt>
                        <dd>{{ f.value }}</dd>
                      </div>
                    }
                  </dl>
                } @else {
                  <p class="pf-small pf-muted" style="margin: 0">
                    {{ 'clientProfile.noProfile' | transloco }}
                  </p>
                }
              </section>

              <section class="pf-stack pf-stack--sm">
                <h2 class="pf-eyebrow">
                  <label for="notes">{{ 'clientProfile.notes' | transloco }}</label>
                </h2>
                <textarea
                  id="notes"
                  class="pf-input notes"
                  rows="4"
                  maxlength="5000"
                  [value]="notes()"
                  (input)="notes.set($any($event.target).value)"
                  [placeholder]="'clientProfile.notesPlaceholder' | transloco"
                ></textarea>
                <div class="pf-between">
                  <span class="pf-small pf-muted">{{ 'clientProfile.notesPrivate' | transloco }}</span>
                  <button
                    type="button"
                    class="pf-btn pf-btn--sm"
                    [disabled]="!notesDirty() || saving()"
                    (click)="saveNotes()"
                  >
                    @if (saving()) {
                      <ion-spinner name="crescent" />
                    } @else {
                      {{ 'common.save' | transloco }}
                    }
                  </button>
                </div>
              </section>
            }
            @case ('training') {
              <a class="pf-card pf-card--outline weights" [routerLink]="['/clients', c.id, 'weights']">
                <span class="pf-row__icon"><pf-icon name="trend" [stroke]="1.75" /></span>
                <span class="pf-stack" style="gap: 2px; flex: 1">
                  <span class="pf-h3">{{ 'weights.title' | transloco }}</span>
                  <span class="pf-small pf-muted">{{ 'weights.entryCoach' | transloco }}</span>
                </span>
                <pf-icon name="chevron" [size]="18" />
              </a>
              <div class="pf-between">
                <h2 class="pf-eyebrow">{{ 'clientProfile.upcoming' | transloco }}</h2>
                @if (active()) {
                  <a
                    class="pf-btn pf-btn--ghost pf-btn--sm"
                    routerLink="/sessions/new"
                    [queryParams]="{ clientId: c.id }"
                  >
                    <pf-icon name="plus" [size]="16" /> {{ 'calendar.schedule' | transloco }}
                  </a>
                }
              </div>
              @if (sessions.isLoading() && !valueOf(sessions)) {
                <div class="pf-skeleton" style="height: 96px"></div>
              } @else {
                @for (s of upcoming(); track s.id) {
                  <pf-session-card [session]="s" />
                } @empty {
                  <p class="pf-small pf-muted" style="margin: 0">
                    {{ 'clientProfile.noUpcoming' | transloco }}
                  </p>
                }
                <h2 class="pf-eyebrow">{{ 'clientProfile.recent' | transloco }}</h2>
                @for (s of recent(); track s.id) {
                  <pf-session-card [session]="s" />
                } @empty {
                  <p class="pf-small pf-muted" style="margin: 0">
                    {{ 'clientProfile.noRecent' | transloco }}
                  </p>
                }
              }
            }
            @case ('nutrition') {
              @if (valueOf(day); as d) {
                <span class="pf-small pf-muted">{{ 'clientProfile.todayMacros' | transloco }}</span>
                <pf-macro-summary [totals]="d.totals" [goal]="d.goal" />
              } @else if (day.isLoading()) {
                <div class="pf-skeleton" style="height: 170px"></div>
              }
              <ul class="pf-list">
                <li>
                  <a class="pf-row" [routerLink]="['/clients', c.id, 'nutrition']">
                    <span class="pf-row__icon"><pf-icon name="nutrition" [stroke]="1.75" /></span>
                    <span class="pf-row__body">
                      <span class="pf-row__title">{{ 'clientProfile.diary' | transloco }}</span>
                      <span class="pf-row__sub">{{
                        'clientProfile.diarySub' | transloco: { n: c.stats.foodLogDays7 }
                      }}</span>
                    </span>
                    <span class="pf-row__end"><pf-icon name="chevron" [size]="18" /></span>
                  </a>
                </li>
                <li>
                  <a
                    class="pf-row"
                    [routerLink]="
                      c.activePlan ? ['/meal-plans', c.activePlan.id] : ['/clients', c.id, 'meal-plans']
                    "
                  >
                    <span class="pf-row__icon"><pf-icon name="target" [stroke]="1.75" /></span>
                    <span class="pf-row__body">
                      <span class="pf-row__title">{{
                        c.activePlan?.name ?? ('clientProfile.noPlan' | transloco)
                      }}</span>
                      <span class="pf-row__sub">{{
                        (c.activePlan ? 'clientProfile.activePlan' : 'clientProfile.createPlan') | transloco
                      }}</span>
                    </span>
                    <span class="pf-row__end"><pf-icon name="chevron" [size]="18" /></span>
                  </a>
                </li>
                <li>
                  <a class="pf-row" [routerLink]="['/clients', c.id, 'meal-plans']">
                    <span class="pf-row__icon"><pf-icon name="library" [stroke]="1.75" /></span>
                    <span class="pf-row__body"
                      ><span class="pf-row__title">{{ 'clients.plans' | transloco }}</span></span
                    >
                    <span class="pf-row__end"><pf-icon name="chevron" [size]="18" /></span>
                  </a>
                </li>
              </ul>
            }
            @case ('checkins') {
              <div class="pf-between">
                <h2 class="pf-eyebrow">{{ 'checkins.title' | transloco }}</h2>
                @if (active()) {
                  <a
                    class="pf-btn pf-btn--ghost pf-btn--sm"
                    routerLink="/checkins/new"
                    [queryParams]="{ clientId: c.id }"
                  >
                    <pf-icon name="plus" [size]="16" /> {{ 'checkins.assign' | transloco }}
                  </a>
                }
              </div>
              @if (assignments.isLoading() && !valueOf(assignments)) {
                <div class="pf-skeleton" style="height: 96px"></div>
              } @else {
                @for (a of valueOf(assignments)?.items ?? []; track a.id) {
                  <article class="pf-card card">
                    <a class="card__main" [routerLink]="['/checkins', a.id]">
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
                      <span class="pf-small">{{
                        'checkins.statsLine'
                          | transloco
                            : { submitted: a.stats.submitted, missed: a.stats.missed, open: a.stats.open }
                      }}</span>
                    </a>
                    @if (a.stats.submitted > 0) {
                      <a
                        class="pf-btn pf-btn--secondary pf-btn--sm card__progress"
                        [routerLink]="['/checkins', a.id]"
                        [queryParams]="{ tab: 'progress' }"
                      >
                        <pf-icon name="trend" [size]="16" /> {{ 'checkins.progressTab' | transloco }}
                      </a>
                    }
                  </article>
                } @empty {
                  <pf-empty-state
                    icon="checkin"
                    [title]="'checkins.coachEmptyTitle' | transloco"
                    [text]="'checkins.coachEmptyText' | transloco"
                  />
                }
              }
            }
          }
        }
      </div>
    </ion-content>
  `,
  styles: `
    .weights {
      flex-direction: row;
      align-items: center;
      gap: 12px;
      padding: 12px 14px;
      text-decoration: none;
      color: inherit;
    }
    .head {
      display: flex;
      align-items: center;
      gap: 14px;
    }
    .ellipsis {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .stats {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 8px;
    }
    .stat {
      display: flex;
      flex-direction: column;
      gap: 2px;
      padding: 12px 14px;
      border-radius: 16px;
      background: var(--pf-surface);
      strong {
        font-size: 22px;
      }
      span {
        font-size: 12px;
        color: var(--pf-muted);
        line-height: 1.3;
      }
    }
    .facts {
      margin: 0;
      gap: 12px;
      div {
        display: flex;
        flex-direction: column;
        gap: 2px;
      }
      dd {
        margin: 0;
        font-size: 15px;
        white-space: pre-line;
      }
    }
    .notes {
      min-height: 110px;
      padding: 14px 16px;
    }
    .card {
      gap: 10px;
    }
    .card__main {
      display: flex;
      flex-direction: column;
      gap: 6px;
      color: inherit;
      text-decoration: none;
    }
    .card__progress {
      align-self: flex-start;
    }
  `,
})
export default class ClientProfilePage {
  protected readonly valueOf = valueOf;
  private readonly api = inject(Api);
  private readonly router = inject(Router);
  private readonly t = inject(TranslocoService);
  private readonly sheets = inject(ActionSheetController);
  private readonly alerts = inject(AlertController);
  private readonly toasts = inject(Toasts);

  readonly id = input.required<string>();
  /** ?tab=training|nutrition|checkins (deep link). */
  readonly tabParam = input<string>(undefined, { alias: 'tab' });
  protected readonly tab = signal<Tab>('overview');
  protected readonly notes = signal('');
  private readonly savedNotes = signal('');
  protected readonly saving = signal(false);
  protected readonly notesDirty = computed(() => this.notes().trim() !== this.savedNotes());

  protected readonly detail = resource({
    params: () => this.id(),
    loader: ({ params }) => this.api.coach.client(params),
  });
  protected readonly c = computed<ClientDetail | undefined>(() => valueOf(this.detail));
  protected readonly active = computed(() => this.c()?.status === 'ACTIVE');
  protected readonly sessions = resource({
    params: () =>
      this.tab() === 'training'
        ? { from: addDays(todayStr(), -30), to: addDays(todayStr(), 40), clientId: this.id() }
        : undefined,
    loader: ({ params }) => this.api.sessions.list(params),
  });
  protected readonly day = resource({
    params: () => (this.tab() === 'nutrition' ? { date: todayStr(), clientId: this.id() } : undefined),
    loader: ({ params }) => this.api.nutrition.day(params),
  });
  protected readonly assignments = resource({
    params: () => (this.tab() === 'checkins' ? this.id() : undefined),
    loader: ({ params }) => this.api.checkins.assignments(params),
  });

  protected readonly tabOptions = computed(() =>
    TABS.map((v) => ({ value: v, label: this.t.translate(`clientProfile.tab.${v}`) })),
  );
  protected readonly upcoming = computed(() =>
    (valueOf(this.sessions)?.items ?? [])
      .filter((s) => s.date >= todayStr() && s.status === 'SCHEDULED')
      .sort((a, b) => (a.date + (a.startAt ?? '')).localeCompare(b.date + (b.startAt ?? ''))),
  );
  protected readonly recent = computed(() =>
    (valueOf(this.sessions)?.items ?? [])
      .filter((s) => !(s.date >= todayStr() && s.status === 'SCHEDULED'))
      .sort((a, b) => (b.date + (b.startAt ?? '')).localeCompare(a.date + (a.startAt ?? '')))
      .slice(0, 10),
  );
  protected readonly facts = computed(() => {
    const p = this.c()?.profile;
    if (!p) return [];
    const age = p.birthDate
      ? Math.floor((Date.now() - Date.parse(p.birthDate)) / (365.25 * 86_400_000))
      : null;
    const rows: { label: string; value: string | null }[] = [
      {
        label: 'profileForm.goal',
        value: p.goal
          ? this.t.translate(`enum.goal.${p.goal}.title`) + (p.goalText ? ` – ${p.goalText}` : '')
          : p.goalText,
      },
      {
        label: 'profileForm.experience',
        value: p.experience ? this.t.translate(`enum.experience.${p.experience}.title`) : null,
      },
      { label: 'clientProfile.age', value: age !== null ? String(age) : null },
      { label: 'profileForm.sex', value: p.sex ? this.t.translate(`enum.sex.${p.sex}`) : null },
      { label: 'profileForm.height', value: p.heightCm ? `${p.heightCm} cm` : null },
      { label: 'profileForm.weight', value: p.startWeightKg ? `${p.startWeightKg} kg` : null },
      { label: 'profileForm.allergies', value: p.allergies },
      { label: 'profileForm.healthNotes', value: p.healthNotes },
    ];
    return rows.filter((r): r is { label: string; value: string } => !!r.value);
  });

  constructor() {
    effect(() => {
      const t = this.tabParam();
      if (t && (TABS as string[]).includes(t)) this.tab.set(t as Tab);
    });
    effect(() => {
      const n = this.c()?.notes ?? '';
      this.notes.set(n);
      this.savedNotes.set(n);
    });
  }

  private lang() {
    return this.t.getActiveLang();
  }
  protected isoDate(iso: string) {
    return isoShortDate(iso, this.lang());
  }
  protected ago(iso: string) {
    return relativeTime(iso, this.lang());
  }
  protected date(d: string) {
    return shortDate(d, this.lang());
  }
  protected schedule(a: CheckinAssignment) {
    return scheduleLabel(a, (k, p) => this.t.translate(k, p), this.lang());
  }

  protected setTab(tab: Tab) {
    this.tab.set(tab);
    void this.router.navigate([], {
      queryParams: { tab: tab === 'overview' ? null : tab },
      replaceUrl: true,
    });
  }

  ionViewWillEnter() {
    // Osvežava ono što je već učitano (ostali tabovi se učitavaju pri otvaranju).
    for (const r of [this.detail, this.sessions, this.day, this.assignments])
      if (r.status() !== 'idle') r.reload();
  }

  async refresh(e: RefresherCustomEvent) {
    this.ionViewWillEnter();
    await e.target.complete();
  }

  async saveNotes() {
    this.saving.set(true);
    try {
      const notes = this.notes().trim();
      await this.api.coach.saveNotes(this.id(), notes || null);
      this.savedNotes.set(notes);
      await this.toasts.show('clientProfile.notesSaved');
    } catch (err) {
      await this.toasts.error(err);
    } finally {
      this.saving.set(false);
    }
  }

  async actions() {
    const c = this.c();
    if (!c) return;
    const sheet = await this.sheets.create({
      header: c.name,
      subHeader: c.email,
      buttons: [
        { text: this.t.translate('clients.scheduleSession'), data: 'session' },
        { text: this.t.translate('checkins.assignTitle'), data: 'checkin' },
        { text: this.t.translate('plans.new'), data: 'plan' },
        { text: this.t.translate('clients.endCoaching'), role: 'destructive', data: 'end' },
        { text: this.t.translate('common.cancel'), role: 'cancel' },
      ],
    });
    await sheet.present();
    const { data } = await sheet.onDidDismiss();
    if (data === 'session')
      await this.router.navigate(['/sessions/new'], { queryParams: { clientId: c.id } });
    if (data === 'checkin')
      await this.router.navigate(['/checkins/new'], { queryParams: { clientId: c.id } });
    if (data === 'plan') await this.router.navigate(['/meal-plans/new'], { queryParams: { clientId: c.id } });
    if (data === 'end') await this.end(c);
  }

  private async end(c: ClientDetail) {
    const alert = await this.alerts.create({
      header: this.t.translate('clients.endConfirmTitle', { name: c.name }),
      message: this.t.translate('clients.endConfirmText'),
      buttons: [
        { text: this.t.translate('common.cancel'), role: 'cancel' },
        { text: this.t.translate('clients.endCoaching'), role: 'destructive' },
      ],
    });
    await alert.present();
    if ((await alert.onDidDismiss()).role !== 'destructive') return;
    try {
      await this.api.coach.endClient(c.id);
      await this.toasts.show('clients.ended_toast', { name: c.name });
      this.detail.reload();
    } catch (err) {
      await this.toasts.error(err);
    }
  }
}
