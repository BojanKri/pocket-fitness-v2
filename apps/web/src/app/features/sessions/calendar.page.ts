import { Component, computed, effect, inject, resource, signal, untracked, viewChild } from '@angular/core';
import { valueOf } from '../../ui/resource';
import { Router, RouterLink } from '@angular/router';
import {
  AlertController,
  IonContent,
  IonFab,
  IonFabButton,
  IonItem,
  IonItemOption,
  IonItemOptions,
  IonItemSliding,
  IonModal,
  IonRefresher,
  IonRefresherContent,
  type RefresherCustomEvent,
} from '@ionic/angular';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import type { SessionSummary, SessionType } from '@pf/contracts';
import { Api } from '../../core/api/api.service';
import { AuthService } from '../../core/auth/auth.service';
import { watchSessionEvents } from '../../core/notifications/notifications.store';
import { Toasts } from '../../core/ui/toast.service';
import { ChipSelect, type ChipOption } from '../../ui/chip-select';
import { EmptyState } from '../../ui/empty-state';
import { Icon } from '../../ui/icon';
import { Segmented } from '../../ui/segmented';
import {
  addDays,
  addMonths,
  dowLetter,
  fmtDay,
  fmtMonth,
  fmtTime,
  minutesOfDay,
  monthGrid,
  todayStr,
  weekDays,
} from './dates';
import { needsAttention, SESSION_TYPES, sessionTitle, STATUS_PILL, TYPE_ICON } from './session-meta';

type View = 'day' | 'agenda';
const PX = 1; // px po minutu (60 px po satu)
const GUTTER = 52;

interface Placed {
  s: SessionSummary;
  top: number;
  height: number;
  col: number;
  cols: number;
}

/** Blokovi koji se preklapaju idu jedan pored drugog (kolone u okviru grupe preklapanja). */
function layout(items: SessionSummary[], dayStartMin: number): Placed[] {
  const sorted = [...items].sort((a, b) => a.startAt!.localeCompare(b.startAt!));
  const out: Placed[] = [];
  let group: Placed[] = [];
  let groupEnd = -1;
  let colEnds: number[] = [];
  const flush = () => {
    for (const p of group) p.cols = colEnds.length;
    out.push(...group);
    group = [];
    colEnds = [];
  };
  for (const s of sorted) {
    const start = minutesOfDay(s.startAt!);
    const end = s.endAt ? start + (Date.parse(s.endAt) - Date.parse(s.startAt!)) / 60_000 : start + 60;
    if (start >= groupEnd && group.length) flush();
    let col = colEnds.findIndex((e) => e <= start);
    if (col === -1) {
      col = colEnds.length;
      colEnds.push(end);
    } else colEnds[col] = end;
    groupEnd = Math.max(groupEnd, end);
    group.push({
      s,
      top: (start - dayStartMin) * PX,
      height: Math.max(28, (end - start) * PX - 2),
      col,
      cols: 1,
    });
  }
  flush();
  return out;
}

/** Kalendar: trener (tab Kalendar, podrazumevano Dan) i klijent (tab Trening, podrazumevano Agenda). */
@Component({
  imports: [
    IonContent,
    IonFab,
    IonFabButton,
    IonItem,
    IonItemOption,
    IonItemOptions,
    IonItemSliding,
    IonModal,
    IonRefresher,
    IonRefresherContent,
    RouterLink,
    ChipSelect,
    EmptyState,
    Icon,
    Segmented,
    TranslocoPipe,
  ],
  templateUrl: './calendar.page.html',
  styleUrl: './calendar.page.scss',
})
export default class CalendarPage {
  protected readonly valueOf = valueOf;
  private readonly api = inject(Api);
  private readonly router = inject(Router);
  private readonly t = inject(TranslocoService);
  private readonly alerts = inject(AlertController);
  private readonly toasts = inject(Toasts);
  protected readonly auth = inject(AuthService);
  private readonly content = viewChild(IonContent);
  private scrolledFor = '';

  protected readonly coach = this.auth.isCoach();
  private readonly viewKey = `pf.calView.${this.coach ? 'coach' : 'client'}`;
  protected readonly selected = signal(todayStr());
  protected readonly today = signal(todayStr());
  protected readonly view = signal<View>(
    (localStorage.getItem(this.viewKey) as View | null) ?? (this.coach ? 'day' : 'agenda'),
  );
  protected readonly filter = signal<SessionType | null>(null);
  protected readonly nowMin = signal(minutesOfDay(new Date().toISOString()));

  protected readonly week = computed(() => weekDays(this.selected()));
  protected readonly sessions = resource({
    params: () => ({ from: this.week()[0]!, to: this.week()[6]! }),
    loader: ({ params }) => this.api.sessions.list(params),
  });
  private readonly visible = computed(() =>
    (valueOf(this.sessions)?.items ?? []).filter((s) => !this.filter() || s.type === this.filter()),
  );
  protected readonly byDay = computed(() => {
    const m = new Map<string, SessionSummary[]>();
    for (const s of this.visible()) m.set(s.date, [...(m.get(s.date) ?? []), s]);
    return m;
  });
  protected readonly dayItems = computed(() => this.byDay().get(this.selected()) ?? []);
  protected readonly untimed = computed(() => this.dayItems().filter((s) => !s.startAt));

  /** Vremenska osa: 06–22 h, proširena ako ima ranijih/kasnijih termina. */
  protected readonly hours = computed(() => {
    const timed = this.dayItems().filter((s) => s.startAt);
    const first = Math.min(6, ...timed.map((s) => Math.floor(minutesOfDay(s.startAt!) / 60)));
    const last = Math.max(22, ...timed.map((s) => Math.ceil(minutesOfDay(s.endAt ?? s.startAt!) / 60)));
    return Array.from({ length: last - first + 1 }, (_, i) => first + i);
  });
  protected readonly placed = computed(() =>
    layout(
      this.dayItems().filter((s) => s.startAt),
      this.hours()[0]! * 60,
    ),
  );
  protected readonly gutter = GUTTER;
  protected readonly nowTop = computed(() => (this.nowMin() - this.hours()[0]! * 60) * PX);

  protected readonly typeOptions = computed<ChipOption<'ALL' | SessionType>[]>(() => [
    { value: 'ALL', label: this.t.translate('calendar.filterAll') },
    ...SESSION_TYPES.map((v) => ({ value: v, label: this.t.translate(`sessions.type.${v}`) })),
  ]);

  // Izbor meseca (bottom sheet)
  protected readonly monthOpen = signal(false);
  protected readonly monthCursor = signal(todayStr());
  protected readonly monthPick = signal(todayStr());
  protected readonly monthDays = computed(() => monthGrid(this.monthCursor()));
  protected readonly monthSessions = resource({
    params: () =>
      this.monthOpen() ? { from: this.monthDays()[0]!.date, to: this.monthDays()[41]!.date } : undefined,
    loader: ({ params }) => this.api.sessions.list(params),
  });
  protected readonly monthCounts = computed(() => {
    const m = new Map<string, { n: number; warn: boolean }>();
    for (const s of valueOf(this.monthSessions)?.items ?? []) {
      if (s.status === 'CANCELLED') continue;
      const c = m.get(s.date) ?? { n: 0, warn: false };
      m.set(s.date, { n: c.n + 1, warn: c.warn || needsAttention(s) });
    }
    return m;
  });

  protected readonly lang = () => this.t.getActiveLang();
  protected readonly typeIcon = TYPE_ICON;
  protected readonly statusPill = STATUS_PILL;
  protected readonly titleOf = sessionTitle;
  protected readonly attention = needsAttention;

  constructor() {
    const timer = setInterval(() => {
      this.nowMin.set(minutesOfDay(new Date().toISOString()));
      this.today.set(todayStr());
    }, 60_000);
    // Nova notifikacija o sesiji → osveži nedelju (bez polling-a).
    watchSessionEvents(() => this.sessions.reload());
    effect((onCleanup) => onCleanup(() => clearInterval(timer)));
    // Dan: skroluj do prve sesije (ili do sada) – jednom po izabranom danu.
    effect(() => {
      const placed = this.placed();
      const key = this.view() + this.selected();
      if (this.view() !== 'day' || !valueOf(this.sessions) || this.scrolledFor === key) return;
      this.scrolledFor = key;
      const tops = placed.map((p) => p.top);
      if (this.selected() === this.today()) tops.push(this.nowTop());
      if (!tops.length) return;
      const target = Math.max(0, Math.min(...tops) + 340);
      setTimeout(() => void this.content()?.scrollToPoint(0, target, 300), 50);
    });
  }

  ionViewWillEnter() {
    this.sessions.reload();
  }

  async refresh(e: RefresherCustomEvent) {
    this.sessions.reload();
    await e.target.complete();
  }

  protected setView(v: View) {
    this.view.set(v);
    localStorage.setItem(this.viewKey, v);
  }

  protected setFilter(v: ('ALL' | SessionType)[]) {
    const x = v[0];
    this.filter.set(!x || x === 'ALL' ? null : x);
  }

  protected shiftWeek(n: number) {
    this.selected.update((d) => addDays(d, 7 * n));
  }

  /** Zauzetost dana 0–1: minuti termina / 8 h (sesija bez termina ≈ 1 h). */
  protected load(date: string): number {
    const items = (this.byDay().get(date) ?? []).filter((s) => s.status !== 'CANCELLED');
    const min = items.reduce(
      (n, s) => n + (s.startAt && s.endAt ? (Date.parse(s.endAt) - Date.parse(s.startAt)) / 60_000 : 60),
      0,
    );
    return Math.min(1, min / 480);
  }

  protected loadPct(date: string) {
    return Math.round(this.load(date) * 100);
  }

  protected readonly hasWeekItems = computed(() => this.visible().length > 0);

  protected dayHasWarn(date: string) {
    return (this.byDay().get(date) ?? []).some(needsAttention);
  }

  protected dow(date: string) {
    return dowLetter(date, this.lang());
  }

  protected dayNum(date: string) {
    return Number(date.slice(8, 10));
  }

  protected month() {
    return fmtMonth(this.selected(), this.lang());
  }

  protected dayLabel(date: string) {
    return fmtDay(date, this.lang());
  }

  protected time(s: SessionSummary) {
    return s.startAt ? fmtTime(s.startAt, this.lang()) : this.t.translate('sessions.allDay');
  }

  protected range(s: SessionSummary) {
    return s.startAt && s.endAt
      ? `${fmtTime(s.startAt, this.lang())}–${fmtTime(s.endAt, this.lang())}`
      : this.time(s);
  }

  /** Za trenera: ime klijenta; za klijenta: naziv treninga. */
  protected heading(s: SessionSummary) {
    return this.coach ? s.client.name : (sessionTitle(s) ?? this.t.translate(`sessions.type.${s.type}`));
  }

  protected sub(s: SessionSummary) {
    const type = this.t.translate(`sessions.typeShort.${s.type}`);
    return this.coach ? [sessionTitle(s), type].filter(Boolean).join(' · ') : type;
  }

  protected open(s: SessionSummary) {
    void this.router.navigate(['/sessions', s.id]);
  }

  /** Dodir na prazno mesto na osi → nova sesija u tom terminu (zaokruženo na pola sata). */
  protected scheduleAt(ev: MouseEvent) {
    if (!this.coach) return;
    const y = ev.offsetY;
    const min = this.hours()[0]! * 60 + Math.floor(y / PX / 30) * 30;
    const time = `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
    void this.router.navigate(['/sessions/new'], { queryParams: { date: this.selected(), time } });
  }

  protected newSession() {
    void this.router.navigate(['/sessions/new'], { queryParams: { date: this.selected() } });
  }

  protected async quickReschedule(s: SessionSummary, sliding: IonItemSliding) {
    await sliding.close();
    await this.router.navigate(['/sessions', s.id], { queryParams: { action: 'reschedule' } });
  }

  protected async quickCancel(s: SessionSummary, sliding: IonItemSliding) {
    await sliding.close();
    const alert = await this.alerts.create({
      header: this.t.translate('sessions.cancelTitle'),
      inputs: [{ name: 'reason', type: 'text', placeholder: this.t.translate('sessions.cancelReason') }],
      buttons: [
        { text: this.t.translate('sessions.keep'), role: 'cancel' },
        { text: this.t.translate('sessions.actions.cancel'), role: 'destructive' },
      ],
    });
    await alert.present();
    const r = await alert.onDidDismiss<{ values: { reason?: string } }>();
    if (r.role !== 'destructive') return;
    try {
      await this.api.sessions.cancel(s.id, r.data?.values?.reason?.trim() || undefined);
      await this.toasts.show('sessions.done.cancelled');
      this.sessions.reload();
    } catch (err) {
      await this.toasts.error(err);
    }
  }

  // ---------- Mesec ----------

  protected openMonth() {
    this.monthCursor.set(this.selected());
    this.monthPick.set(this.selected());
    this.monthOpen.set(true);
  }

  protected shiftMonth(n: number) {
    this.monthCursor.update((m) => addMonths(m, n));
  }

  protected applyMonth(date: string) {
    this.selected.set(date);
    this.monthOpen.set(false);
  }

  protected pickLabel() {
    return fmtDay(this.monthPick(), this.lang(), { day: 'numeric', month: 'short' });
  }

  protected monthTitle() {
    return fmtMonth(this.monthCursor(), this.lang());
  }

  protected dots(date: string) {
    return Array.from({ length: Math.min(3, this.monthCounts().get(date)?.n ?? 0) });
  }
}
