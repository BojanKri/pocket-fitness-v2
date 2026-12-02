import {
  Component,
  ElementRef,
  computed,
  inject,
  input,
  signal,
  afterNextRender,
  DestroyRef,
} from '@angular/core';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import type { CheckinTrend } from '@pf/contracts';
import { fmtNumber, shortDate } from './checkin-utils';

type Series = CheckinTrend['series'][number];

const H = 150;
const PAD = { top: 12, right: 14, bottom: 24, left: 34 };
const DAY = 86_400_000;
const t = (d: string) => Date.parse(`${d}T00:00:00Z`);

/** "Lepi" korak ose (1, 2, 2.5, 5 × 10^n). */
function niceStep(range: number, ticks: number) {
  const raw = range / Math.max(1, ticks);
  const p = 10 ** Math.floor(Math.log10(raw));
  const m = raw / p;
  return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * p;
}

/**
 * Trend jednog pitanja (skala ili broj): jedna serija, zato bez legende – naslov kartice je naziv.
 * Linija 2px + blaga površina, tanka mreža, krstić koji se lepi za najbliži dan (pokazivač i strelice),
 * i prikaz kao tabela (pristupačnost).
 */
@Component({
  selector: 'pf-trend-chart',
  imports: [TranslocoPipe],
  template: `
    @let s = series();
    <div class="head">
      <span class="pf-h3">{{ s.label }}</span>
      @if (last(); as l) {
        <span class="headline">
          <strong>{{ fmt(l.value) }}</strong>
          @if (delta(); as d) {
            <span class="pf-small pf-muted">{{ d }}</span>
          }
        </span>
      }
    </div>
    @if (s.points.length < 2) {
      <p class="pf-small pf-muted" style="margin: 0">{{ 'checkins.trend.notEnough' | transloco }}</p>
    } @else {
      <div class="plot">
        <svg
          [attr.width]="w()"
          [attr.height]="H"
          [attr.viewBox]="'0 0 ' + w() + ' ' + H"
          role="img"
          tabindex="0"
          [attr.aria-label]="ariaLabel()"
          (pointermove)="hover($event)"
          (pointerdown)="hover($event)"
          (pointerleave)="active.set(null)"
          (blur)="active.set(null)"
          (keydown)="key($event)"
        >
          @for (tk of yTicks(); track tk) {
            <line
              class="grid"
              [attr.x1]="PAD.left"
              [attr.x2]="w() - PAD.right"
              [attr.y1]="y(tk)"
              [attr.y2]="y(tk)"
            />
            <text class="tick" [attr.x]="PAD.left - 8" [attr.y]="y(tk) + 4" text-anchor="end">
              {{ fmt(tk, false) }}
            </text>
          }
          <text class="tick" [attr.x]="PAD.left" [attr.y]="H - 6">{{ date(s.points[0]!.date) }}</text>
          <text class="tick" [attr.x]="w() - PAD.right" [attr.y]="H - 6" text-anchor="end">
            {{ date(s.points.at(-1)!.date) }}
          </text>
          <path class="area" [attr.d]="areaPath()" />
          <path class="line" [attr.d]="linePath()" />
          @if (showMarkers()) {
            @for (p of xy(); track p.i) {
              <circle class="dot" [attr.cx]="p.x" [attr.cy]="p.y" r="4" />
            }
          } @else {
            <circle class="dot" [attr.cx]="xy().at(-1)!.x" [attr.cy]="xy().at(-1)!.y" r="4" />
          }
          @if (activePoint(); as a) {
            <line
              class="cross"
              [attr.x1]="a.x"
              [attr.x2]="a.x"
              [attr.y1]="PAD.top"
              [attr.y2]="H - PAD.bottom"
            />
            <circle class="dot dot--active" [attr.cx]="a.x" [attr.cy]="a.y" r="5" />
          }
        </svg>
        @if (activePoint(); as a) {
          <div class="tip" [style.left.px]="tipLeft(a.x)" role="status">
            <strong>{{ fmt(a.value) }}</strong>
            <span class="pf-muted">{{ date(a.date, true) }}</span>
          </div>
        }
      </div>
      <button
        type="button"
        class="pf-link pf-small"
        style="align-self: flex-start"
        (click)="table.set(!table())"
        [attr.aria-expanded]="table()"
      >
        {{ (table() ? 'checkins.trend.hideTable' : 'checkins.trend.showTable') | transloco }}
      </button>
      @if (table()) {
        <table class="tbl">
          <thead>
            <tr>
              <th scope="col">{{ 'checkins.trend.date' | transloco }}</th>
              <th scope="col">{{ 'checkins.trend.value' | transloco }}</th>
            </tr>
          </thead>
          <tbody>
            @for (p of s.points; track p.instanceId) {
              <tr>
                <td>{{ date(p.date, true) }}</td>
                <td>{{ fmt(p.value) }}</td>
              </tr>
            }
          </tbody>
        </table>
      }
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .head {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      gap: 12px;
    }
    .headline {
      display: inline-flex;
      align-items: baseline;
      gap: 6px;
      white-space: nowrap;
      strong {
        font-size: 20px;
      }
    }
    .plot {
      position: relative;
    }
    svg {
      display: block;
      touch-action: pan-y;
      outline: none;
      &:focus-visible {
        box-shadow: 0 0 0 2px var(--pf-accent);
        border-radius: 8px;
      }
    }
    .grid {
      stroke: var(--pf-line);
      stroke-width: 1;
    }
    .tick {
      fill: var(--pf-muted);
      font: 500 11px var(--pf-font);
    }
    .line {
      fill: none;
      stroke: var(--pf-accent);
      stroke-width: 2;
      stroke-linejoin: round;
      stroke-linecap: round;
    }
    .area {
      fill: var(--pf-accent);
      opacity: 0.1;
    }
    .dot {
      fill: var(--pf-accent);
      stroke: var(--pf-surface);
      stroke-width: 2;
    }
    .cross {
      stroke: var(--pf-muted);
      stroke-width: 1;
    }
    .tip {
      position: absolute;
      top: 0;
      transform: translateX(-50%);
      display: flex;
      flex-direction: column;
      align-items: center;
      padding: 6px 10px;
      border-radius: 10px;
      background: var(--pf-bg);
      box-shadow: 0 4px 16px rgb(0 0 0 / 0.12);
      font-size: 12px;
      pointer-events: none;
      white-space: nowrap;
      strong {
        font-size: 15px;
        color: var(--pf-ink);
      }
    }
    .tbl {
      width: 100%;
      border-collapse: collapse;
      font-size: 14px;
      th,
      td {
        text-align: left;
        padding: 6px 0;
        border-bottom: 1px solid var(--pf-line);
      }
      th {
        color: var(--pf-muted);
        font-weight: 600;
      }
      td:last-child,
      th:last-child {
        text-align: right;
      }
    }
  `,
})
export class TrendChart {
  readonly series = input.required<Series>();
  readonly lang = input('sr');
  protected readonly H = H;
  protected readonly PAD = PAD;
  protected readonly w = signal(320);
  protected readonly active = signal<number | null>(null);
  protected readonly table = signal(false);
  private readonly i18n = inject(TranslocoService);

  constructor() {
    const el = inject(ElementRef).nativeElement as HTMLElement;
    const ro = new ResizeObserver(([e]) => e && this.w.set(Math.max(200, Math.floor(e.contentRect.width))));
    afterNextRender(() => ro.observe(el));
    inject(DestroyRef).onDestroy(() => ro.disconnect());
  }

  private readonly domain = computed(() => {
    const s = this.series();
    if (s.type === 'SCALE') return { min: 1, max: 10, step: 3 };
    const vs = s.points.map((p) => p.value);
    let min = Math.min(...vs);
    let max = Math.max(...vs);
    if (min === max) {
      min -= 1;
      max += 1;
    }
    const step = niceStep(max - min, 3);
    return { min: Math.floor(min / step) * step, max: Math.ceil(max / step) * step, step };
  });
  protected readonly yTicks = computed(() => {
    const { min, max, step } = this.domain();
    if (this.series().type === 'SCALE') return [1, 4, 7, 10];
    const out: number[] = [];
    for (let v = min; v <= max + step / 2; v += step) out.push(Math.round(v * 100) / 100);
    return out;
  });
  protected y(v: number) {
    const { min, max } = this.domain();
    return PAD.top + (1 - (v - min) / (max - min)) * (H - PAD.top - PAD.bottom);
  }
  protected readonly xy = computed(() => {
    const pts = this.series().points;
    const t0 = t(pts[0]!.date);
    const span = Math.max(DAY, t(pts.at(-1)!.date) - t0);
    const inner = this.w() - PAD.left - PAD.right;
    return pts.map((p, i) => ({
      ...p,
      i,
      x: PAD.left + ((t(p.date) - t0) / span) * inner,
      y: this.y(p.value),
    }));
  });
  protected readonly linePath = computed(() =>
    this.xy()
      .map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)},${p.y.toFixed(1)}`)
      .join(' '),
  );
  protected readonly areaPath = computed(() => {
    const pts = this.xy();
    const base = H - PAD.bottom;
    return `${this.linePath()} L${pts.at(-1)!.x.toFixed(1)},${base} L${pts[0]!.x.toFixed(1)},${base} Z`;
  });
  protected readonly showMarkers = computed(() => (this.w() - PAD.left - PAD.right) / this.xy().length >= 14);
  protected readonly activePoint = computed(() => {
    const i = this.active();
    return i === null ? null : (this.xy()[i] ?? null);
  });
  protected readonly last = computed(() => this.series().points.at(-1) ?? null);
  protected readonly delta = computed(() => {
    const pts = this.series().points;
    if (pts.length < 2) return null;
    const d = pts.at(-1)!.value - pts[0]!.value;
    const sign = d > 0 ? '+' : d < 0 ? '−' : '±';
    return this.i18n.translate('checkins.trend.since', {
      delta: `${sign}${this.fmt(Math.abs(d), this.series().type === 'NUMBER')}`,
      date: this.date(pts[0]!.date),
    });
  });
  protected readonly ariaLabel = computed(() => {
    const s = this.series();
    const l = s.points.at(-1);
    return `${s.label}: ${s.points.length} · ${l ? this.fmt(l.value) : ''}`;
  });

  protected fmt(v: number, unit = true) {
    const s = this.series();
    const n = fmtNumber(v, this.lang());
    if (!unit) return n;
    return s.type === 'SCALE' ? `${n}/10` : s.unit ? `${n} ${s.unit}` : n;
  }
  protected date(d: string, long = false) {
    return long ? shortDate(d, this.lang()) : shortDate(d, this.lang()).replace(/^[^,\s]+[,\s]+/, '');
  }
  protected tipLeft(x: number) {
    return Math.min(this.w() - 56, Math.max(56, x));
  }

  protected hover(e: PointerEvent) {
    const rect = (e.currentTarget as SVGElement).getBoundingClientRect();
    const x = e.clientX - rect.left;
    let best = 0;
    for (const p of this.xy()) if (Math.abs(p.x - x) < Math.abs(this.xy()[best]!.x - x)) best = p.i;
    this.active.set(best);
  }
  protected key(e: KeyboardEvent) {
    const n = this.xy().length;
    const cur = this.active() ?? n - 1;
    if (e.key === 'ArrowLeft') this.active.set(Math.max(0, cur - 1));
    else if (e.key === 'ArrowRight') this.active.set(Math.min(n - 1, cur + 1));
    else if (e.key === 'Escape') this.active.set(null);
    else return;
    e.preventDefault();
  }
}
