import { Component, computed, effect, inject, input, resource, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import type { CheckinAssignment } from '@pf/contracts';
import { Api } from '../../core/api/api.service';
import { Toasts } from '../../core/ui/toast.service';
import { EmptyState } from '../../ui/empty-state';
import { Icon } from '../../ui/icon';
import { valueOf } from '../../ui/resource';
import { Segmented } from '../../ui/segmented';
import { todayStr } from '../sessions/dates';
import { STATUS_CLASS, scheduleLabel, statusKey } from './checkin-utils';
import { exportProgressPdf, pdfFileName } from './progress-pdf';
import {
  GRAINS,
  answeredPeriods,
  buildTable,
  cellText,
  compare,
  defaultCompare,
  defaultGrain,
  fmtDelta,
  periodLabel,
  type Cell,
  type Grain,
  type Period,
} from './progress-utils';

/** Napredak (trener): poređenje dva perioda + tabela po danima/nedeljama/mesecima + PDF. */
@Component({
  selector: 'pf-progress-view',
  imports: [RouterLink, EmptyState, Icon, Segmented, TranslocoPipe],
  templateUrl: './progress-view.html',
  styleUrl: './progress-view.scss',
})
export class ProgressView {
  private readonly api = inject(Api);
  private readonly t = inject(TranslocoService);
  private readonly toasts = inject(Toasts);

  readonly assignment = input.required<CheckinAssignment>();

  protected readonly data = resource({
    params: () => this.assignment().id,
    loader: ({ params }) => this.api.checkins.progress(params),
  });
  protected readonly p = computed(() => valueOf(this.data));

  /** Izbor korisnika; dok ga nema, podrazumevano prema rasporedu. */
  private readonly chosenGrain = signal<Grain | null>(null);
  protected readonly grain = computed(() => this.chosenGrain() ?? defaultGrain(this.assignment()));
  protected readonly grainOptions = computed(() =>
    GRAINS.map((g) => ({ value: g, label: this.t.translate(`checkins.progress.grain.${g}`) })),
  );

  protected readonly table = computed(() => {
    const p = this.p();
    return p ? buildTable(p, this.grain()) : null;
  });
  /** Za izbor "od – do": hronološki. */
  protected readonly choices = computed(() => {
    const t = this.table();
    return t ? [...answeredPeriods(t)].reverse() : [];
  });
  protected readonly from = signal<string | null>(null);
  protected readonly to = signal<string | null>(null);
  protected readonly cmp = computed(() => {
    const t = this.table();
    const f = this.from();
    const to = this.to();
    if (!t || !f || !to) return null;
    return {
      from: t.periods.find((p) => p.key === f)!,
      to: t.periods.find((p) => p.key === to)!,
      rows: compare(t, f, to),
    };
  });
  protected readonly busy = signal(false);

  constructor() {
    // Nova podela (ili novi podaci) → podrazumevano poređenje "od početka do sada".
    effect(() => {
      const t = this.table();
      const d = t ? defaultCompare(t) : null;
      this.from.set(d?.from ?? null);
      this.to.set(d?.to ?? null);
    });
  }

  reload() {
    if (this.p()) this.data.reload();
  }

  protected lang() {
    return this.t.getActiveLang();
  }
  protected setGrain(g: Grain) {
    this.chosenGrain.set(g);
  }
  protected label(p: Pick<Period, 'start' | 'end'>) {
    return periodLabel(p, this.grain(), this.lang());
  }
  protected text(c: Cell, maxOptions = 1) {
    return cellText(c, this.grain(), this.lang(), maxOptions);
  }
  protected delta(c: Cell) {
    return c.kind === 'num' && c.delta !== null ? fmtDelta(c.delta, this.lang()) : '';
  }
  protected diff(x: number | null) {
    return x === null ? '' : fmtDelta(x, this.lang());
  }
  /** Skala 1–10: jačina boje ćelije. */
  protected level(c: Cell, type: string) {
    return type === 'SCALE' && c.kind === 'num' ? Math.round(c.value * 3) : 0;
  }
  protected fill(p: Period) {
    const extra = [
      p.late ? `${p.late} ${this.t.translate('checkins.progress.lateShort')}` : '',
      p.missed ? `${p.missed} ${this.t.translate('checkins.progress.missedShort')}` : '',
    ].filter(Boolean);
    return [`${p.submitted}/${p.due}`, ...extra].join(' · ');
  }
  protected dayFill(p: Period) {
    const e = p.entries[0]!;
    return { key: statusKey(e.status, e.late), cls: STATUS_CLASS[e.status] };
  }
  protected pick(which: 'from' | 'to', e: Event) {
    const v = (e.target as HTMLSelectElement).value;
    (which === 'from' ? this.from : this.to).set(v);
  }

  async pdf() {
    const t = this.table();
    const a = this.assignment();
    if (!t || this.busy()) return;
    this.busy.set(true);
    try {
      const notes = await this.api.coach
        .client(a.client.id)
        .then((c) => c.notes)
        .catch(() => null);
      const tr = (k: string, p?: Record<string, unknown>) => this.t.translate<string>(k, p);
      const input = {
        assignment: a,
        table: t,
        grain: this.grain(),
        compare: this.from() && this.to() ? { from: this.from()!, to: this.to()! } : null,
        schedule: scheduleLabel(a, tr, this.lang()),
        notes,
        lang: this.lang(),
        t: tr,
        today: todayStr(),
      };
      const r = await exportProgressPdf(input, pdfFileName(tr('checkins.progress.fileName'), input));
      if (r === 'downloaded') await this.toasts.show('checkins.progress.pdfReady');
    } catch (err) {
      await this.toasts.error(err);
    } finally {
      this.busy.set(false);
    }
  }
}
