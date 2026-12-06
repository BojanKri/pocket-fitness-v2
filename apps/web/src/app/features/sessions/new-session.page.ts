import { Component, computed, effect, inject, input, resource, signal, untracked } from '@angular/core';
import { valueOf } from '../../ui/resource';
import { NavController } from '@ionic/angular';
import { IonSpinner } from '@ionic/angular';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import type { SessionType } from '@pf/contracts';
import { Api } from '../../core/api/api.service';
import { Toasts } from '../../core/ui/toast.service';
import { ChipSelect } from '../../ui/chip-select';
import { EmptyState } from '../../ui/empty-state';
import { Icon } from '../../ui/icon';
import { PAGE } from '../../ui/ionic';
import { addDays, combine, dowLetter, fmtDay, minutesOfDay, todayStr } from './dates';
import { effectiveTarget, setsText, targetLabels } from '../library/target';
import { SESSION_TYPES, TYPE_ICON } from './session-meta';
import { setsLine, shortDate } from './weights';

const HOURS = Array.from({ length: 16 }, (_, i) => 6 + i);
const MINUTES = ['00', '15', '30', '45'];
const DURATIONS = ['30', '45', '60', '75', '90'];

/** Nova sesija u 3 koraka (mockup "Nova sesija"). Više klijenata → po jedna sesija za svakog (P6). */
@Component({
  imports: [...PAGE, IonSpinner, ChipSelect, EmptyState, Icon, TranslocoPipe],
  templateUrl: './new-session.page.html',
  styles: `
    .steps {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 6px;
      span {
        display: flex;
        flex-direction: column;
        gap: 6px;
        font-size: 12px;
        font-weight: 500;
        color: var(--pf-muted);
      }
      span::before {
        content: '';
        height: 4px;
        border-radius: 2px;
        background: var(--pf-line);
      }
      span.on {
        color: var(--pf-ink);
        font-weight: 600;
      }
      span.on::before {
        background: var(--pf-accent);
      }
    }
    .types {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 8px;
    }
    .type {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 6px;
      padding: 14px 6px;
      border: 1px solid var(--pf-line);
      border-radius: 16px;
      background: var(--pf-bg);
      color: var(--pf-ink);
      font: 600 13px var(--pf-font);
      cursor: pointer;
    }
    .type.on {
      border: 2px solid var(--pf-ink);
      background: var(--pf-surface);
      padding: 13px 5px;
    }
    .dates {
      display: flex;
      gap: 6px;
      overflow-x: auto;
      margin: 0 calc(-1 * var(--pf-gutter));
      padding: 0 var(--pf-gutter);
      scrollbar-width: none;
    }
    .date {
      flex: none;
      width: 52px;
      height: 64px;
      border: 1px solid var(--pf-line);
      border-radius: 16px;
      background: var(--pf-bg);
      color: var(--pf-ink);
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 2px;
      font: 700 17px var(--pf-font);
      cursor: pointer;
      small {
        font-size: 12px;
        font-weight: 600;
        color: var(--pf-muted);
      }
    }
    .date.on {
      background: var(--pf-inv);
      border-color: var(--pf-inv);
      color: var(--pf-on-inv);
      small {
        color: inherit;
        opacity: 0.7;
      }
    }
    .review {
      display: grid;
      grid-template-columns: auto 1fr;
      gap: 10px 16px;
      dt {
        color: var(--pf-muted);
        font-size: 14px;
      }
      dd {
        margin: 0;
        font-weight: 600;
      }
    }
    .last {
      gap: 10px;
      h2 {
        margin: 0;
      }
    }
    .last__row {
      display: flex;
      flex-direction: column;
      gap: 1px;
      padding-top: 8px;
      border-top: 1px solid var(--pf-line);
    }
    .last__name {
      font-weight: 600;
    }
    .footer {
      position: sticky;
      bottom: 0;
      display: flex;
      gap: 8px;
      padding: 12px 0 calc(12px + env(safe-area-inset-bottom));
      background: var(--pf-bg);
    }
  `,
})
export default class NewSessionPage {
  protected readonly valueOf = valueOf;
  private readonly api = inject(Api);
  private readonly nav = inject(NavController);
  private readonly t = inject(TranslocoService);
  private readonly toasts = inject(Toasts);

  /** Query parametri iz kalendara: ?date=&time=&clientId= */
  readonly date = input<string>();
  readonly time = input<string>();
  readonly clientId = input<string>();

  protected readonly step = signal(1);
  protected readonly clientIds = signal<string[]>([]);
  protected readonly type = signal<SessionType>('IN_PERSON');
  protected readonly day = signal(todayStr());
  protected readonly allDay = signal(false);
  protected readonly hour = signal<string | null>(null);
  protected readonly minute = signal('00');
  protected readonly duration = signal('60');
  protected readonly meetingUrl = signal('');
  protected readonly templateId = signal<string | null>(null);
  protected readonly title = signal('');
  protected readonly notes = signal('');
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly types = SESSION_TYPES;
  protected readonly typeIcon = TYPE_ICON;
  protected readonly days = Array.from({ length: 21 }, (_, i) => addDays(todayStr(), i));
  protected readonly minutes = MINUTES.map((m) => ({ value: m, label: `:${m}` }));
  protected readonly durations = DURATIONS.map((d) => ({ value: d, label: `${d} min` }));

  protected readonly clients = resource({ loader: () => this.api.coach.clients('ACTIVE') });
  protected readonly templates = resource({ loader: () => this.api.workouts.list() });
  /** Zauzeti sati izabranog dana (sve moje sesije). */
  private readonly daySessions = resource({
    params: () => ({ from: this.day(), to: this.day() }),
    loader: ({ params }) => this.api.sessions.list(params),
  });

  protected readonly clientOptions = computed(() =>
    (valueOf(this.clients)?.items ?? []).map((c) => ({ value: c.id, label: c.name })),
  );
  protected readonly hourOptions = computed(() => {
    const busy = new Set<number>();
    for (const s of valueOf(this.daySessions)?.items ?? []) {
      if (!s.startAt || s.status === 'CANCELLED') continue;
      const start = minutesOfDay(s.startAt);
      const end = s.endAt ? start + (Date.parse(s.endAt) - Date.parse(s.startAt)) / 60_000 : start + 60;
      for (const h of HOURS) if (h * 60 < end && (h + 1) * 60 > start) busy.add(h);
    }
    return HOURS.map((h) => ({
      value: String(h).padStart(2, '0'),
      label: `${String(h).padStart(2, '0')}${busy.has(h) ? ' •' : ''}`,
    }));
  });
  protected readonly timeStr = computed(() => (this.hour() ? `${this.hour()}:${this.minute()}` : null));
  protected readonly templateName = computed(
    () => valueOf(this.templates)?.items.find((w) => w.id === this.templateId())?.name ?? null,
  );
  /** Jedan klijent + trening: šta je propisano i koje je težine klijent poslednji put koristio. */
  protected readonly lastWeights = resource({
    params: () => {
      const ids = this.clientIds();
      const templateId = this.templateId();
      return ids.length === 1 && templateId ? { clientId: ids[0]!, templateId } : undefined;
    },
    loader: async ({ params }) => {
      const w = await this.api.workouts.get(params.templateId);
      const all = w.blocks.flatMap((b) => b.items.flatMap((i) => i.exercises));
      const unique = [...new Map(all.map((e) => [e.exercise.id, e])).values()];
      const last = unique.length
        ? (
            await this.api.sessions.lastSets(
              params.clientId,
              unique.map((e) => e.exercise.id),
            )
          ).items
        : {};
      return unique.map((e) => ({
        id: e.exercise.id,
        name: e.exercise.name,
        plan: effectiveTarget(e),
        last: last[e.exercise.id] ?? null,
      }));
    },
  });

  protected planText(t: NonNullable<ReturnType<typeof effectiveTarget>>) {
    return setsText(
      t,
      targetLabels((k) => this.t.translate(k)),
      this.t.getActiveLang(),
    );
  }

  protected lastText(p: { date: string; sets: Parameters<typeof setsLine>[0] }) {
    const lang = this.t.getActiveLang();
    return `${shortDate(p.date, lang)}: ${setsLine(p.sets, lang)}`;
  }

  protected readonly clientNames = computed(() =>
    (valueOf(this.clients)?.items ?? [])
      .filter((c) => this.clientIds().includes(c.id))
      .map((c) => c.name)
      .join(', '),
  );

  constructor() {
    effect(() => {
      const d = this.date();
      const tm = this.time();
      const c = this.clientId();
      untracked(() => {
        if (d && d >= todayStr()) this.day.set(d);
        if (tm && /^\d{2}:\d{2}$/.test(tm)) {
          this.hour.set(tm.slice(0, 2));
          this.minute.set(MINUTES.includes(tm.slice(3)) ? tm.slice(3) : '00');
        }
        if (c) this.clientIds.set([c]);
      });
    });
  }

  protected lang() {
    return this.t.getActiveLang();
  }
  protected dow(d: string) {
    return dowLetter(d, this.lang());
  }
  protected dayNum(d: string) {
    return Number(d.slice(8, 10));
  }
  protected dayLong(d: string) {
    return fmtDay(d, this.lang());
  }

  protected next() {
    this.error.set(null);
    if (this.step() === 1) {
      if (!this.clientIds().length) return this.error.set('newSession.pickClient');
      if (!this.allDay() && !this.timeStr()) return this.error.set('newSession.pickTime');
    }
    this.step.update((s) => Math.min(3, s + 1));
  }

  protected back() {
    this.step.update((s) => Math.max(1, s - 1));
  }

  protected async submit() {
    this.busy.set(true);
    this.error.set(null);
    try {
      const startAt = this.allDay() || !this.timeStr() ? undefined : combine(this.day(), this.timeStr()!);
      const r = await this.api.sessions.create({
        clientIds: this.clientIds(),
        type: this.type(),
        date: this.day(),
        ...(startAt ? { startAt, durationMin: Number(this.duration()) } : {}),
        ...(this.title().trim() ? { title: this.title().trim() } : {}),
        ...(this.notes().trim() ? { notes: this.notes().trim() } : {}),
        ...(this.type() === 'ONLINE_LIVE' && this.meetingUrl().trim()
          ? { meetingUrl: this.meetingUrl().trim() }
          : {}),
        ...(this.templateId() ? { workoutTemplateId: this.templateId()! } : {}),
      });
      await this.toasts.show('newSession.scheduled', { n: r.items.length });
      this.nav.back();
    } catch (err) {
      await this.toasts.error(err);
    } finally {
      this.busy.set(false);
    }
  }
}
