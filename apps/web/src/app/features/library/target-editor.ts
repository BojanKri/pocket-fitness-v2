import { Component, computed, input, output, signal } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import type { ExerciseTarget, TargetSet } from '@pf/contracts';
import { Icon } from '../../ui/icon';
import { Segmented } from '../../ui/segmented';
import {
  blankSet,
  fmtSeconds,
  isUniform,
  newTarget,
  parseNum,
  parsePrescription,
  parseReps,
  repsText,
} from './target';

const QUICK = ['3 × 10', '3 × 12', '4 × 8', '5 × 5', '3 × 8–12', '3 × max', '3 × 30 s'];
const RPES = [6, 6.5, 7, 7.5, 8, 8.5, 9, 9.5, 10];
const RESTS = [30, 45, 60, 90, 120, 150, 180, 240, 300];
const MAX_SETS = 12;

/** Propisane serije jedne vežbe: iste za sve serije ili različite po seriji; RPE, odmor, tempo. */
@Component({
  selector: 'pf-target-editor',
  imports: [Icon, Segmented, TranslocoPipe],
  template: `
    @let t = target();
    @let mode = t?.mode ?? 'REPS';
    <pf-segmented
      class="mode"
      [options]="modes()"
      [value]="mode"
      (valueChange)="setMode($event)"
      [label]="'target.mode' | transloco"
    />

    <div class="quick" role="group" [attr.aria-label]="'target.quick' | transloco">
      @for (q of quick; track q) {
        <button type="button" class="chip" (click)="applyQuick(q)">{{ q }}</button>
      }
    </div>

    @if (!perSet()) {
      <div class="uni">
        <div class="cell">
          <span class="lbl" [id]="uid() + '-sets'">{{ 'target.sets' | transloco }}</span>
          <div class="stepper" role="group" [attr.aria-labelledby]="uid() + '-sets'">
            <button
              type="button"
              class="pf-icon-btn"
              [attr.aria-label]="'target.fewerSets' | transloco"
              [disabled]="!t"
              (click)="setCount((t?.sets?.length ?? 0) - 1)"
            >
              −
            </button>
            <output class="count">{{ t?.sets?.length ?? '–' }}</output>
            <button
              type="button"
              class="pf-icon-btn"
              [attr.aria-label]="'target.moreSets' | transloco"
              [disabled]="(t?.sets?.length ?? 0) >= maxSets"
              (click)="setCount((t?.sets?.length ?? 0) + 1)"
            >
              +
            </button>
          </div>
        </div>
        <div class="cell">
          @if (mode === 'TIME') {
            <label class="lbl" [for]="uid() + '-sec'">{{ 'target.seconds' | transloco }}</label>
            <input
              class="pf-input sm"
              [id]="uid() + '-sec'"
              inputmode="numeric"
              [value]="t?.sets?.[0]?.seconds ?? ''"
              (change)="setAll({ seconds: sec($any($event.target).value) })"
              placeholder="30"
            />
          } @else {
            <label class="lbl" [for]="uid() + '-reps'">{{ 'target.reps' | transloco }}</label>
            <input
              class="pf-input sm"
              [id]="uid() + '-reps'"
              inputmode="text"
              [value]="t ? repsText(t.sets[0]!) : ''"
              (change)="setReps(-1, $any($event.target))"
              [placeholder]="'target.repsPlaceholder' | transloco"
            />
          }
        </div>
        <div class="cell">
          <label class="lbl" [for]="uid() + '-kg'">{{ 'target.kg' | transloco }}</label>
          <input
            class="pf-input sm"
            [id]="uid() + '-kg'"
            inputmode="decimal"
            [value]="t?.sets?.[0]?.kg ?? ''"
            (change)="setAll({ kg: kg($any($event.target).value) })"
            placeholder="–"
          />
        </div>
      </div>
    } @else if (t) {
      <table class="sets">
        <thead>
          <tr>
            <th scope="col">#</th>
            <th scope="col">{{ (mode === 'TIME' ? 'target.seconds' : 'target.reps') | transloco }}</th>
            <th scope="col">{{ 'target.kg' | transloco }}</th>
            <th scope="col">
              <span class="pf-visually-hidden">{{ 'target.warmup' | transloco }}</span>
            </th>
            <th scope="col">
              <span class="pf-visually-hidden">{{ 'builder.remove' | transloco }}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          @for (s of t.sets; track $index; let i = $index) {
            <tr>
              <td class="n">{{ s.warmup ? ('target.warmupShort' | transloco) : workNo(t, i) }}</td>
              <td>
                @if (mode === 'TIME') {
                  <input
                    class="pf-input sm"
                    inputmode="numeric"
                    [attr.aria-label]="('target.seconds' | transloco) + ' ' + (i + 1)"
                    [value]="s.seconds ?? ''"
                    (change)="setOne(i, { seconds: sec($any($event.target).value) })"
                  />
                } @else {
                  <input
                    class="pf-input sm"
                    [attr.aria-label]="('target.reps' | transloco) + ' ' + (i + 1)"
                    [value]="repsText(s)"
                    (change)="setReps(i, $any($event.target))"
                    [placeholder]="'target.max' | transloco"
                  />
                }
              </td>
              <td>
                <input
                  class="pf-input sm"
                  inputmode="decimal"
                  [attr.aria-label]="('target.kg' | transloco) + ' ' + (i + 1)"
                  [value]="s.kg ?? ''"
                  (change)="setOne(i, { kg: kg($any($event.target).value) })"
                  placeholder="–"
                />
              </td>
              <td>
                <button
                  type="button"
                  class="wu"
                  [class.on]="s.warmup"
                  [attr.aria-pressed]="s.warmup"
                  [attr.aria-label]="('target.warmup' | transloco) + ' ' + (i + 1)"
                  (click)="setOne(i, { warmup: !s.warmup })"
                >
                  {{ 'target.warmupShort' | transloco }}
                </button>
              </td>
              <td>
                <button
                  type="button"
                  class="pf-icon-btn"
                  [disabled]="t.sets.length < 2"
                  [attr.aria-label]="('target.removeSet' | transloco) + ' ' + (i + 1)"
                  (click)="removeSet(i)"
                >
                  <pf-icon name="close" [size]="16" />
                </button>
              </td>
            </tr>
          }
        </tbody>
      </table>
      <button
        type="button"
        class="pf-btn pf-btn--ghost pf-btn--sm"
        [disabled]="t.sets.length >= maxSets"
        (click)="setCount(t.sets.length + 1)"
      >
        + {{ 'target.addSet' | transloco }}
      </button>
    }

    @if (t) {
      <div class="row">
        <button type="button" class="pf-link" (click)="togglePerSet()">
          {{ (perSet() ? 'target.sameForAll' : 'target.perSet') | transloco }}
        </button>
        <button type="button" class="pf-link muted" (click)="changed.emit(null)">
          {{ 'target.clear' | transloco }}
        </button>
      </div>

      <div class="extras">
        <div class="cell">
          <label class="lbl" [for]="uid() + '-rpe'">RPE</label>
          <select
            class="pf-input sm"
            [id]="uid() + '-rpe'"
            (change)="setExtra({ rpe: num($any($event.target).value) })"
          >
            <option value="" [selected]="t.rpe === null">–</option>
            @for (r of rpes; track r) {
              <option [value]="r" [selected]="t.rpe === r">{{ r }}</option>
            }
          </select>
        </div>
        <div class="cell">
          <label class="lbl" [for]="uid() + '-rest'">{{ 'target.rest' | transloco }}</label>
          <select
            class="pf-input sm"
            [id]="uid() + '-rest'"
            (change)="setExtra({ restSec: num($any($event.target).value) })"
          >
            <option value="" [selected]="t.restSec === null">–</option>
            @for (r of rests(t.restSec); track r) {
              <option [value]="r" [selected]="t.restSec === r">{{ fmtSeconds(r) }}</option>
            }
          </select>
        </div>
        <div class="cell">
          <label class="lbl" [for]="uid() + '-tempo'">{{ 'target.tempoLabel' | transloco }}</label>
          <input
            class="pf-input sm"
            [id]="uid() + '-tempo'"
            maxlength="12"
            [value]="t.tempo ?? ''"
            (change)="setExtra({ tempo: $any($event.target).value.trim() || null })"
            placeholder="3010"
          />
        </div>
      </div>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .quick {
      display: flex;
      gap: 6px;
      overflow-x: auto;
      scrollbar-width: none;
      margin: 0 -2px;
      padding: 0 2px;
    }
    .chip {
      flex: none;
      height: 34px;
      padding: 0 12px;
      border: 1px solid var(--pf-line);
      border-radius: 999px;
      background: var(--pf-bg);
      color: var(--pf-ink);
      font: 600 13px var(--pf-font);
      cursor: pointer;
      white-space: nowrap;
    }
    .uni,
    .extras {
      display: grid;
      grid-template-columns: 1.15fr 1fr 1fr;
      gap: 8px;
    }
    .cell {
      display: flex;
      flex-direction: column;
      gap: 4px;
      min-width: 0;
    }
    .lbl {
      font-size: 12px;
      font-weight: 600;
      color: var(--pf-muted);
    }
    .pf-input.sm {
      min-height: 44px;
      padding: 0 10px;
      border-radius: 12px;
      font-size: 16px;
      text-align: center;
    }
    select.pf-input.sm {
      text-align-last: center;
    }
    .stepper {
      display: flex;
      align-items: center;
      justify-content: space-between;
      height: 44px;
      border-radius: 12px;
      background: var(--pf-surface);
    }
    .stepper .pf-icon-btn {
      width: 40px;
      height: 44px;
      font-size: 20px;
    }
    .count {
      font-weight: 700;
      font-size: 17px;
    }
    .sets {
      width: 100%;
      border-collapse: collapse;
    }
    .sets th {
      font-size: 12px;
      font-weight: 600;
      color: var(--pf-muted);
      text-align: center;
      padding-bottom: 4px;
    }
    .sets td {
      padding: 3px 2px;
    }
    .sets td.n {
      width: 28px;
      text-align: center;
      font-weight: 700;
      color: var(--pf-muted);
      font-size: 13px;
    }
    .wu {
      width: 36px;
      height: 36px;
      border: 1px solid var(--pf-line);
      border-radius: 10px;
      background: transparent;
      color: var(--pf-muted);
      font: 700 12px var(--pf-font);
      cursor: pointer;
    }
    .wu.on {
      background: var(--pf-ink);
      border-color: var(--pf-ink);
      color: var(--pf-bg);
    }
    .row {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      gap: 8px 12px;
    }
    .pf-link {
      white-space: nowrap;
      border: 0;
      background: none;
      padding: 0;
      font: 600 14px var(--pf-font);
      cursor: pointer;
    }
    .pf-link.muted {
      color: var(--pf-muted);
    }
  `,
})
export class TargetEditor {
  readonly target = input.required<ExerciseTarget | null>();
  /** Prefiks za id-jeve polja (više editora na ekranu). */
  readonly uid = input.required<string>();
  readonly modeLabels = input.required<{ REPS: string; TIME: string }>();
  readonly changed = output<ExerciseTarget | null>();

  protected readonly quick = QUICK;
  protected readonly rpes = RPES;
  protected readonly maxSets = MAX_SETS;
  protected readonly repsText = repsText;
  protected readonly fmtSeconds = fmtSeconds;

  /** Ručno izabran prikaz po serijama; različite serije ga uvek uključuju. */
  private readonly perSetChosen = signal(false);
  protected readonly perSet = computed(() => {
    const t = this.target();
    return !!t && (this.perSetChosen() || !isUniform(t));
  });
  protected readonly modes = computed(() => {
    const l = this.modeLabels();
    return [
      { value: 'REPS' as const, label: l.REPS },
      { value: 'TIME' as const, label: l.TIME },
    ];
  });

  protected rests(current: number | null) {
    return current !== null && !RESTS.includes(current) ? [...RESTS, current].sort((a, b) => a - b) : RESTS;
  }

  protected num = (v: string) => (v === '' ? null : Number(v));
  protected kg = (v: string) => {
    const n = parseNum(v);
    return n !== null && n <= 1000 ? n : null;
  };
  protected sec = (v: string) => {
    const n = parseNum(v, true);
    return n && n <= 3600 ? n : null;
  };

  /** Redni broj radne serije (zagrevanje se ne broji). */
  protected workNo(t: ExerciseTarget, i: number) {
    return t.sets.slice(0, i + 1).filter((s) => !s.warmup).length;
  }

  private emit(fn: (t: ExerciseTarget) => ExerciseTarget) {
    this.changed.emit(fn(this.target() ?? newTarget([blankSet()])));
  }

  protected setMode(mode: ExerciseTarget['mode']) {
    if ((this.target()?.mode ?? 'REPS') === mode) return;
    this.emit((t) => ({
      ...t,
      mode,
      sets: t.sets.map((s) => ({ ...s, reps: null, repsMax: null, seconds: mode === 'TIME' ? 30 : null })),
    }));
  }

  protected applyQuick(q: string) {
    const parsed = parsePrescription(q)!;
    const t = this.target();
    const kg = t && isUniform(t) ? t.sets[0]!.kg : null;
    this.perSetChosen.set(false);
    this.changed.emit({
      ...parsed,
      sets: parsed.sets.map((s) => ({ ...s, kg })),
      rpe: t?.rpe ?? null,
      restSec: t?.restSec ?? null,
      tempo: t?.tempo ?? null,
    });
  }

  protected setCount(n: number) {
    if (n < 1) return this.changed.emit(null);
    this.emit((t) => {
      const sets = t.sets.slice(0, n);
      const last = t.sets.at(-1) ?? blankSet();
      while (sets.length < Math.min(n, MAX_SETS)) sets.push({ ...last, warmup: false });
      return { ...t, sets };
    });
  }

  protected setAll(patch: Partial<TargetSet>) {
    this.emit((t) => ({ ...t, sets: t.sets.map((s) => ({ ...s, ...patch })) }));
  }

  protected setOne(i: number, patch: Partial<TargetSet>) {
    this.emit((t) => ({ ...t, sets: t.sets.map((s, j) => (j === i ? { ...s, ...patch } : s)) }));
  }

  /** i = -1 → sve serije. Neispravan unos vraća prethodnu vrednost. */
  protected setReps(i: number, el: HTMLInputElement) {
    const r = parseReps(el.value);
    const t = this.target();
    if (!r) {
      el.value = t ? repsText(t.sets[Math.max(i, 0)]!) : '';
      return;
    }
    if (i < 0) this.setAll(r);
    else this.setOne(i, r);
  }

  protected removeSet(i: number) {
    this.emit((t) => ({ ...t, sets: t.sets.filter((_, j) => j !== i) }));
  }

  protected setExtra(patch: Partial<Pick<ExerciseTarget, 'rpe' | 'restSec' | 'tempo'>>) {
    this.emit((t) => ({ ...t, ...patch }));
  }

  protected togglePerSet() {
    const t = this.target();
    if (!this.perSet()) return this.perSetChosen.set(true);
    // Nazad na "iste za sve": prva radna serija važi za sve.
    this.perSetChosen.set(false);
    if (t && !isUniform(t)) {
      const base = { ...(t.sets.find((s) => !s.warmup) ?? t.sets[0]!), warmup: false };
      const n = t.sets.filter((s) => !s.warmup).length || 1;
      this.changed.emit({ ...t, sets: Array.from({ length: n }, () => ({ ...base })) });
    }
  }
}
