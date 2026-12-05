import { Component, computed, inject, resource, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonRefresher, IonRefresherContent, type RefresherCustomEvent } from '@ionic/angular';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import type { AttentionItem, SessionSummary } from '@pf/contracts';
import { Api } from '../../core/api/api.service';
import { AuthService } from '../../core/auth/auth.service';
import { relativeTime } from '../../core/i18n/format';
import { watchSessionEvents } from '../../core/notifications/notifications.store';
import { EmptyState } from '../../ui/empty-state';
import { valueOf } from '../../ui/resource';
import { Icon, type IconName } from '../../ui/icon';
import { fmtTime, todayStr } from '../sessions/dates';
import { SessionCard } from '../sessions/session-card';
import { sessionTitle } from '../sessions/session-meta';
import { shortDate } from '../checkins/checkin-utils';
import { Greeting } from '../shared/greeting';
import { PushCard } from '../shared/push-card';

/** Koliko stavki "traži pažnju" se vidi pre "Prikaži još". */
const ATTENTION_LIMIT = 6;

interface Row {
  key: string;
  icon: IconName;
  title: string;
  sub: string;
  link: string[];
  warn: boolean;
}

/** Danas (trener): šta traži pažnju + vremenska linija današnjih termina. */
@Component({
  imports: [
    IonContent,
    IonRefresher,
    IonRefresherContent,
    RouterLink,
    EmptyState,
    Icon,
    Greeting,
    PushCard,
    SessionCard,
    TranslocoPipe,
  ],
  template: `
    <ion-content>
      <ion-refresher slot="fixed" (ionRefresh)="refresh($event)"><ion-refresher-content /></ion-refresher>
      <div class="pf-page pf-page--tab">
        <pf-greeting [name]="auth.user()!.name" />
        <pf-push-card />

        @if ((valueOf(requests)?.items?.length ?? 0) > 0) {
          <a class="pf-card pf-card--warn" routerLink="/admin/coaches" style="text-decoration: none">
            <div class="pf-between">
              <div class="pf-stack" style="gap: 2px">
                <span class="pf-h3">{{
                  'today.coachRequests' | transloco: { n: valueOf(requests)!.items.length }
                }}</span>
                <span class="pf-small pf-muted">{{ 'today.coachRequestsText' | transloco }}</span>
              </div>
              <pf-icon name="chevron" />
            </div>
          </a>
        }

        <section class="pf-stack pf-stack--sm" aria-labelledby="attention-h">
          <h2 class="pf-eyebrow" id="attention-h">
            {{ 'today.attention' | transloco }}
            @if (rows().length) {
              <span class="count">{{ rows().length }}</span>
            }
          </h2>
          @if (attention.isLoading() && !valueOf(attention)) {
            <div class="pf-skeleton" style="height: 120px"></div>
          } @else if (rows().length) {
            <ul class="pf-list">
              @for (r of shownRows(); track r.key) {
                <li>
                  <a class="pf-row" [routerLink]="r.link">
                    <span class="pf-row__icon" [class.warn]="r.warn"
                      ><pf-icon [name]="r.icon" [stroke]="1.75"
                    /></span>
                    <span class="pf-row__body">
                      <span class="pf-row__title">{{ r.title }}</span>
                      <span class="pf-row__sub">{{ r.sub }}</span>
                    </span>
                    <span class="pf-row__end"><pf-icon name="chevron" [size]="18" /></span>
                  </a>
                </li>
              }
            </ul>
            @if (rows().length > shownRows().length) {
              <button
                type="button"
                class="pf-link pf-small"
                style="align-self: center"
                (click)="showAll.set(true)"
              >
                {{ 'today.showMore' | transloco: { n: rows().length - shownRows().length } }}
              </button>
            }
          } @else {
            <div class="pf-card calm">
              <pf-icon name="check" [size]="20" />
              <span class="pf-small">{{ 'today.allCalm' | transloco }}</span>
            </div>
          }
        </section>

        <section class="pf-stack pf-stack--sm" aria-labelledby="sessions-h">
          <div class="pf-between">
            <h2 class="pf-eyebrow" id="sessions-h">{{ 'today.coachSessions' | transloco }}</h2>
            <a class="pf-btn pf-btn--ghost pf-btn--sm" routerLink="/sessions/new"
              ><pf-icon name="plus" [size]="16" /> {{ 'calendar.schedule' | transloco }}</a
            >
          </div>
          @if (sessions.isLoading() && !valueOf(sessions)) {
            <div class="pf-skeleton" style="height: 96px"></div>
            <div class="pf-skeleton" style="height: 96px"></div>
          } @else if (timeline().length) {
            <ol class="timeline">
              @for (t of timeline(); track t.s.id) {
                <li [class.past]="t.state === 'past'" [class.now]="t.state === 'now'">
                  <span class="time">
                    <strong>{{ t.time }}</strong>
                    @if (t.state === 'now') {
                      <span class="tag">{{ 'today.now' | transloco }}</span>
                    } @else if (t.state === 'next') {
                      <span class="tag tag--next">{{ 'today.next' | transloco }}</span>
                    }
                  </span>
                  <span class="rail" aria-hidden="true"><span class="dot"></span></span>
                  <pf-session-card [session]="t.s" />
                </li>
              }
            </ol>
          } @else {
            <pf-empty-state icon="calendar" [title]="'today.noSessionsToday' | transloco" />
          }
        </section>

        <a class="pf-row own" routerLink="/my-nutrition">
          <span class="pf-row__icon"><pf-icon name="nutrition" [stroke]="1.75" /></span>
          <span class="pf-row__body">
            <span class="pf-row__title">{{ 'nutrition.myNutrition' | transloco }}</span>
            <span class="pf-row__sub">{{ ownNutrition() }}</span>
          </span>
          <span class="pf-row__end"><pf-icon name="chevron" [size]="18" /></span>
        </a>

        @if ((valueOf(clients)?.items?.length ?? 1) === 0) {
          <div class="pf-card pf-card--hero">
            <h2 class="pf-h2">{{ 'today.inviteTitle' | transloco }}</h2>
            <p class="pf-text pf-muted">{{ 'today.inviteText' | transloco }}</p>
            <a class="pf-btn pf-btn--accent" routerLink="/invites" [queryParams]="{ new: 1 }">
              <pf-icon name="plus" [size]="18" /> {{ 'invites.new' | transloco }}
            </a>
          </div>
        } @else {
          <a class="pf-row invite" routerLink="/invites" [queryParams]="{ new: 1 }">
            <span class="pf-row__icon"><pf-icon name="plus" [stroke]="1.75" /></span>
            <span class="pf-row__body">
              <span class="pf-row__title">{{ 'today.inviteTitle' | transloco }}</span>
              <span class="pf-row__sub">{{
                'today.clientsCount' | transloco: { n: valueOf(clients)?.items?.length ?? 0 }
              }}</span>
            </span>
            <span class="pf-row__end"><pf-icon name="chevron" [size]="18" /></span>
          </a>
        }
      </div>
    </ion-content>
  `,
  styles: `
    .count {
      display: inline-grid;
      place-items: center;
      min-width: 20px;
      height: 20px;
      margin-left: 6px;
      padding: 0 6px;
      border-radius: 10px;
      background: var(--pf-warn-bg);
      color: var(--pf-warn);
      font-size: 12px;
      letter-spacing: 0;
    }
    .warn {
      background: var(--pf-warn-bg);
      color: var(--pf-warn);
    }
    .calm {
      flex-direction: row;
      align-items: center;
      gap: 10px;
      padding: 14px 18px;
      color: var(--pf-ok);
      background: var(--pf-ok-bg);
      .pf-small {
        color: var(--pf-ink);
      }
    }
    .timeline {
      list-style: none;
      margin: 0;
      padding: 0;
      display: flex;
      flex-direction: column;
      li {
        display: grid;
        grid-template-columns: 52px 16px minmax(0, 1fr);
        gap: 8px;
        padding-bottom: 12px;
      }
      li:last-child .rail::after {
        display: none;
      }
      .past .time {
        color: var(--pf-muted);
      }
    }
    .time {
      display: flex;
      flex-direction: column;
      align-items: flex-end;
      gap: 4px;
      padding-top: 18px;
      font-size: 14px;
    }
    .tag {
      padding: 2px 6px;
      border-radius: 6px;
      background: var(--pf-accent);
      color: var(--pf-on-accent);
      font-size: 11px;
      font-weight: 700;
      &--next {
        background: var(--pf-surface-2);
        color: var(--pf-ink);
      }
    }
    .rail {
      position: relative;
      display: flex;
      justify-content: center;
      &::after {
        content: '';
        position: absolute;
        top: 34px;
        bottom: -12px;
        width: 2px;
        background: var(--pf-line);
      }
    }
    .dot {
      margin-top: 22px;
      width: 12px;
      height: 12px;
      border-radius: 50%;
      background: var(--pf-bg);
      border: 2px solid var(--pf-muted);
      z-index: 1;
    }
    .now .dot {
      background: var(--pf-accent);
      border-color: var(--pf-accent);
    }
    .past .dot {
      background: var(--pf-muted);
    }
    .invite,
    .own {
      background: var(--pf-surface);
    }
  `,
})
export default class CoachTodayPage {
  protected readonly valueOf = valueOf;
  private readonly api = inject(Api);
  private readonly t = inject(TranslocoService);
  protected readonly auth = inject(AuthService);
  private readonly now = signal(Date.now());

  protected readonly clients = resource({ loader: () => this.api.coach.clients('ACTIVE') });
  protected readonly requests = resource({
    params: () => (this.auth.isAdmin() ? 'PENDING' : undefined),
    loader: ({ params }) => this.api.admin.coachRequests(params),
  });
  protected readonly attention = resource({ loader: () => this.api.coach.attention() });
  protected readonly sessions = resource({
    params: () => ({ from: todayStr(), to: todayStr() }),
    loader: ({ params }) => this.api.sessions.list(params),
  });
  /** Trenerova sopstvena ishrana danas (kratak pregled; detalj na /my-nutrition). */
  protected readonly ownDay = resource({
    params: () => ({ date: todayStr() }),
    loader: ({ params }) => this.api.nutrition.day(params),
  });
  protected readonly ownNutrition = computed(() => {
    const d = valueOf(this.ownDay);
    if (!d) return this.t.translate('nutrition.myNutritionSub');
    const kcal = Math.round(d.totals.kcal);
    return this.t.translate('today.ownNutrition', {
      kcal: d.goal ? `${kcal} / ${d.goal.kcal}` : kcal,
      water: d.waterMl,
    });
  });

  private lang() {
    return this.t.getActiveLang();
  }
  private when(s: SessionSummary) {
    const lang = this.lang();
    const day = shortDate(s.date, lang);
    return s.startAt ? `${day} ${fmtTime(s.startAt, lang)}` : day;
  }
  private what(s: SessionSummary) {
    return sessionTitle(s) ?? this.t.translate(`sessions.type.${s.type}`);
  }

  protected readonly rows = computed<Row[]>(() =>
    (valueOf(this.attention)?.items ?? []).map((a: AttentionItem): Row => {
      switch (a.kind) {
        case 'RESCHEDULE':
          return {
            key: `r${a.session.id}`,
            icon: 'clock',
            title: this.t.translate('today.request', { name: a.session.client.name }),
            sub: `${this.what(a.session)} · ${this.when(a.session)}`,
            link: ['/sessions', a.session.id],
            warn: true,
          };
        case 'OUTCOME':
          return {
            key: `o${a.session.id}`,
            icon: 'check',
            title: this.t.translate('today.needsOutcome', { name: a.session.client.name }),
            sub: `${this.what(a.session)} · ${this.when(a.session)}`,
            link: ['/sessions', a.session.id],
            warn: true,
          };
        case 'CHECKIN':
          return {
            key: `c${a.instance.id}`,
            icon: 'checkin',
            title: this.t.translate('today.newCheckin', { name: a.instance.client.name }),
            sub: `${a.instance.name} · ${shortDate(a.instance.dueDate, this.lang())}${
              a.instance.late ? ` · ${this.t.translate('checkins.stats.late')}` : ''
            }`,
            link: ['/checkins/responses', a.instance.id],
            warn: false,
          };
        case 'INACTIVE':
          return {
            key: `i${a.client.id}`,
            icon: 'hourglass',
            title: this.t.translate('today.inactive', { name: a.client.name, n: a.days }),
            sub: a.lastActiveAt
              ? this.t.translate('today.lastActive', { when: relativeTime(a.lastActiveAt, this.lang()) })
              : this.t.translate('today.neverActive'),
            link: ['/clients', a.client.id],
            warn: false,
          };
      }
    }),
  );

  protected readonly showAll = signal(false);
  protected readonly shownRows = computed(() =>
    this.showAll() ? this.rows() : this.rows().slice(0, ATTENTION_LIMIT),
  );

  /** Termini danas: bez termina prvi, zatim po vremenu; prošli / u toku / sledeći. */
  protected readonly timeline = computed(() => {
    const now = this.now();
    const items = (valueOf(this.sessions)?.items ?? [])
      .filter((s) => s.status !== 'CANCELLED')
      .sort((a, b) => (a.startAt ?? '').localeCompare(b.startAt ?? ''));
    let nextMarked = false;
    return items.map((s) => {
      const start = s.startAt ? Date.parse(s.startAt) : null;
      const end = s.endAt ? Date.parse(s.endAt) : start;
      let state: 'past' | 'now' | 'next' | 'later' | 'allDay' = 'allDay';
      if (start !== null) {
        if (end !== null && end <= now) state = 'past';
        else if (start <= now) state = 'now';
        else if (!nextMarked) {
          state = 'next';
          nextMarked = true;
        } else state = 'later';
      }
      return {
        s,
        state,
        time: s.startAt ? fmtTime(s.startAt, this.lang()) : this.t.translate('today.allDay'),
      };
    });
  });

  constructor() {
    watchSessionEvents(() => {
      this.sessions.reload();
      this.attention.reload();
    });
  }

  ionViewWillEnter() {
    this.now.set(Date.now());
    this.clients.reload();
    this.requests.reload();
    this.sessions.reload();
    this.attention.reload();
    this.ownDay.reload();
  }

  async refresh(e: RefresherCustomEvent) {
    this.ionViewWillEnter();
    await e.target.complete();
  }
}
