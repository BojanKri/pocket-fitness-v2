import { Component, computed, input } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import type { Macros, NutritionDay } from '@pf/contracts';

const R = 52;
const C = 2 * Math.PI * R;

/** Prsten kalorija ka cilju + trake proteina, UH i masti (mockup "Plan ishrane"). */
@Component({
  selector: 'pf-macro-summary',
  imports: [TranslocoPipe],
  template: `
    <div class="pf-card pf-card--hero sum">
      <div class="ring" role="img" [attr.aria-label]="ringLabel()">
        <svg viewBox="0 0 120 120" aria-hidden="true">
          <circle cx="60" cy="60" [attr.r]="r" class="track" />
          <circle
            cx="60"
            cy="60"
            [attr.r]="r"
            class="fill"
            [class.over]="over()"
            [attr.stroke-dasharray]="c"
            [attr.stroke-dashoffset]="offset()"
          />
        </svg>
        <span class="ring__value">{{ round(totals().kcal) }}</span>
        <span class="ring__unit">
          @if (goal()) {
            / {{ goal()!.kcal }}
          }
          kcal</span
        >
      </div>
      <div class="bars">
        @for (b of bars(); track b.key) {
          <div class="bar">
            <span class="bar__label">
              <span>{{ 'nutrition.' + b.key | transloco }}</span>
              <span class="pf-muted"
                >{{ round(b.value) }}
                @if (b.goal) {
                  / {{ b.goal }}
                }
                g</span
              >
            </span>
            <span class="bar__track"><span [style.width.%]="b.pct"></span></span>
          </div>
        }
        @if (goal(); as g) {
          <span class="pf-small pf-muted">
            {{ 'nutrition.goalSource.' + g.source | transloco }} ·
            {{
              (over() ? 'nutrition.over' : 'nutrition.remaining')
                | transloco: { n: abs(g.kcal - round(totals().kcal)) }
            }}
          </span>
        } @else {
          <span class="pf-small pf-muted">{{ 'nutrition.noGoal' | transloco }}</span>
        }
      </div>
    </div>
  `,
  styles: `
    .sum {
      flex-direction: row;
      align-items: center;
      gap: 18px;
    }
    .ring {
      position: relative;
      width: 120px;
      height: 120px;
      flex: none;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      svg {
        position: absolute;
        inset: 0;
        transform: rotate(-90deg);
      }
      circle {
        fill: none;
        stroke-width: 10;
        stroke-linecap: round;
      }
      .track {
        stroke: var(--pf-hero-line);
      }
      .fill {
        stroke: var(--pf-accent-on-hero);
        transition: stroke-dashoffset 0.4s;
      }
      .fill.over {
        stroke: var(--pf-warn);
      }
      &__value {
        font-size: 26px;
        font-weight: 700;
        font-variant-numeric: tabular-nums;
      }
      &__unit {
        font-size: 12px;
        color: var(--pf-hero-muted);
      }
    }
    .bars {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .bar {
      display: flex;
      flex-direction: column;
      gap: 4px;
      &__label {
        display: flex;
        justify-content: space-between;
        font-size: 13px;
        font-weight: 600;
      }
      &__track {
        height: 6px;
        border-radius: 3px;
        background: var(--pf-hero-line);
        overflow: hidden;
        span {
          display: block;
          height: 100%;
          background: var(--pf-hero-ink);
        }
      }
    }
  `,
})
export class MacroSummary {
  readonly totals = input.required<Macros>();
  readonly goal = input<NutritionDay['goal']>(null);
  protected readonly r = R;
  protected readonly c = C;
  protected readonly round = Math.round;
  protected readonly abs = Math.abs;

  protected readonly over = computed(() => !!this.goal() && this.totals().kcal > this.goal()!.kcal);
  protected readonly offset = computed(() => {
    const g = this.goal()?.kcal;
    const pct = g ? Math.min(1, this.totals().kcal / g) : 0;
    return C * (1 - pct);
  });
  protected readonly bars = computed(() => {
    const t = this.totals();
    const g = this.goal();
    return (['protein', 'carbs', 'fat'] as const).map((key) => ({
      key,
      value: t[key],
      goal: g?.[key] ?? null,
      pct: g?.[key] ? Math.min(100, (t[key] / g[key]) * 100) : 0,
    }));
  });
  protected readonly ringLabel = computed(
    () => `${Math.round(this.totals().kcal)}${this.goal() ? ` / ${this.goal()!.kcal}` : ''} kcal`,
  );
}
