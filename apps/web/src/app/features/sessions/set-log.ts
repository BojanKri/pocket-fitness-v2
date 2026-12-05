import { Component, computed, input, output, signal } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import type { ExerciseTarget, LoggedSet, LogSetBody, PreviousSets, TargetSet } from '@pf/contracts';
import { Icon } from '../../ui/icon';
import { fmtKg, parseNum, type TargetLabels } from '../library/target';

type Done = Omit<LoggedSet, 'exerciseKey'>;
interface Row {
  i: number;
  plan: TargetSet | null;
  log: Done | null;
  prev: Done | null;
}
type Field = 'reps' | 'seconds' | 'kg';

/**
 * Serije jedne vežbe u sesiji: vrednosti su unapred popunjene (propisano, pa "prošli put"),
 * pa je upis jedan dodir. Bez prava upisa prikazuje se samo šta je urađeno.
 */
@Component({
  selector: 'pf-set-log',
  imports: [Icon, TranslocoPipe],
  template: `
    @let mode = target()?.mode ?? 'REPS';
    @if (previous(); as p) {
      <span class="prev pf-small pf-muted">
        {{ 'sessions.sets.lastTime' | transloco: { date: prevDate() } }}: {{ doneText(p.sets) }}
      </span>
    }
    @if (canLog()) {
      @if (rows().length) {
        <div
          class="sets"
          role="group"
          [attr.aria-label]="'sessions.sets.title' | transloco: { name: name() }"
        >
          @for (r of rows(); track r.i) {
            <div class="set" [class.done]="r.log">
              <span class="n">{{ r.plan?.warmup ? labels().warmup : workNo(r.i) }}</span>
              <input
                class="pf-input"
                inputmode="numeric"
                [attr.aria-label]="
                  (mode === 'TIME' ? 'sessions.sets.secondsN' : 'sessions.sets.repsN')
                    | transloco: { n: r.i + 1 }
                "
                [value]="value(r, mode === 'TIME' ? 'seconds' : 'reps')"
                (input)="draft(r.i, mode === 'TIME' ? 'seconds' : 'reps', $any($event.target).value)"
                (change)="edited(r)"
                [placeholder]="mode === 'TIME' ? 's' : labels().max"
              />
              <span class="u">{{ mode === 'TIME' ? 's' : '×' }}</span>
              <input
                class="pf-input"
                inputmode="decimal"
                [attr.aria-label]="'sessions.sets.kgN' | transloco: { n: r.i + 1 }"
                [value]="value(r, 'kg')"
                (input)="draft(r.i, 'kg', $any($event.target).value)"
                (change)="edited(r)"
                placeholder="–"
              />
              <span class="u">kg</span>
              <button
                type="button"
                class="tick"
                role="checkbox"
                [attr.aria-checked]="!!r.log"
                [attr.aria-label]="'sessions.sets.doneN' | transloco: { n: r.i + 1 }"
                (click)="toggle(r)"
              >
                <pf-icon name="check" [size]="16" [stroke]="3" />
              </button>
            </div>
          }
        </div>
      }
      <button type="button" class="add" (click)="addRow()" [disabled]="rows().length >= 20">
        + {{ (rows().length ? 'sessions.sets.addSet' : 'sessions.sets.logSets') | transloco }}
      </button>
    } @else if (logged().length) {
      <span class="pf-small done-line">
        <strong>{{ 'sessions.sets.done' | transloco }}:</strong> {{ doneText(logged()) }}
      </span>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .sets {
      display: flex;
      flex-direction: column;
      gap: 6px;
      margin-top: 4px;
    }
    .set {
      display: grid;
      grid-template-columns: 22px minmax(0, 1fr) 14px minmax(0, 1.2fr) 20px 40px;
      align-items: center;
      gap: 6px;
    }
    .n {
      text-align: center;
      font-size: 13px;
      font-weight: 700;
      color: var(--pf-muted);
    }
    .u {
      font-size: 13px;
      color: var(--pf-muted);
      text-align: center;
    }
    .pf-input {
      min-height: 42px;
      padding: 0 6px;
      border-radius: 12px;
      text-align: center;
      background: var(--pf-bg);
      font-size: 16px;
    }
    .done .pf-input {
      color: var(--pf-muted);
    }
    .tick {
      width: 40px;
      height: 40px;
      border: 2px solid var(--pf-line);
      border-radius: 12px;
      background: var(--pf-bg);
      color: var(--pf-line);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 0;
      cursor: pointer;
    }
    .done .tick {
      background: var(--pf-accent);
      border-color: var(--pf-accent);
      color: var(--pf-on-accent);
    }
    .add {
      align-self: flex-start;
      border: 0;
      background: none;
      padding: 6px 0;
      color: var(--pf-ink);
      font: 600 13px var(--pf-font);
      cursor: pointer;
    }
    .done-line {
      color: var(--pf-ink);
    }
  `,
})
export class SetLog {
  readonly name = input.required<string>();
  readonly target = input<ExerciseTarget | null>(null);
  readonly logged = input<Done[]>([]);
  readonly previous = input<PreviousSets | undefined>();
  readonly canLog = input(false);
  readonly labels = input.required<TargetLabels>();
  readonly lang = input('sr');
  readonly logSet = output<Omit<LogSetBody, 'exerciseKey'>>();

  /** Redovi koje je korisnik dodao ("+ serija"). */
  private readonly extra = signal(0);
  /** Izmenjene vrednosti pre upisa: "i:polje" → tekst. */
  private readonly drafts = signal<Record<string, string>>({});

  protected readonly rows = computed<Row[]>(() => {
    const t = this.target();
    const logged = this.logged();
    const prev = this.previous()?.sets ?? [];
    const n = Math.max(t?.sets.length ?? 0, ...logged.map((l) => l.setIndex + 1), this.extra());
    return Array.from({ length: Math.min(n, 20) }, (_, i) => ({
      i,
      plan: t?.sets[i] ?? null,
      log: logged.find((l) => l.setIndex === i) ?? null,
      prev: prev.find((p) => p.setIndex === i) ?? null,
    }));
  });

  protected readonly prevDate = computed(() => {
    const d = this.previous()?.date;
    if (!d) return '';
    const [y, m, day] = d.split('-').map(Number) as [number, number, number];
    return new Intl.DateTimeFormat(this.lang() === 'sr' ? 'sr-Latn-RS' : 'en-GB', {
      day: 'numeric',
      month: 'short',
    }).format(new Date(y, m - 1, day));
  });

  protected workNo(i: number) {
    const sets = this.target()?.sets ?? [];
    return sets.slice(0, i + 1).filter((s) => !s.warmup).length + Math.max(0, i + 1 - sets.length);
  }

  /** Prikazana vrednost: upisano → izmena → propisano → prošli put → prethodni red. */
  protected value(r: Row, f: Field): string {
    const d = this.drafts()[`${r.i}:${f}`];
    if (d !== undefined) return d;
    const v = this.prefill(r, f);
    return v === null
      ? ''
      : f === 'kg'
        ? String(v).replace('.', this.lang() === 'sr' ? ',' : '.')
        : String(v);
  }

  private prefill(r: Row, f: Field): number | null {
    if (r.log) return r.log[f];
    const planned = f === 'kg' ? r.plan?.kg : f === 'reps' ? r.plan?.reps : r.plan?.seconds;
    if (planned !== null && planned !== undefined) return planned;
    if (r.prev?.[f] !== null && r.prev?.[f] !== undefined) return r.prev[f];
    // Dodat red bez plana: kao prethodni.
    const before = r.i > 0 ? this.rows()[r.i - 1] : undefined;
    return before && !r.plan ? this.prefill(before, f) : null;
  }

  protected draft(i: number, f: Field, v: string) {
    this.drafts.update((d) => ({ ...d, [`${i}:${f}`]: v }));
  }

  private read(r: Row) {
    const mode = this.target()?.mode ?? 'REPS';
    const num = (f: Field, int: boolean) => {
      const d = this.drafts()[`${r.i}:${f}`];
      return d !== undefined ? parseNum(d, int) : this.prefill(r, f);
    };
    return {
      setIndex: r.i,
      reps: mode === 'TIME' ? null : num('reps', true),
      seconds: mode === 'TIME' ? num('seconds', true) : null,
      kg: num('kg', false),
    };
  }

  private clearDrafts(i: number) {
    this.drafts.update((d) => Object.fromEntries(Object.entries(d).filter(([k]) => !k.startsWith(`${i}:`))));
  }

  protected toggle(r: Row) {
    if (r.log) this.logSet.emit({ setIndex: r.i, done: false });
    else this.logSet.emit({ ...this.read(r), done: true });
    this.clearDrafts(r.i);
  }

  /** Izmena već upisane serije se odmah čuva. */
  protected edited(r: Row) {
    if (!r.log) return;
    this.logSet.emit({ ...this.read(r), done: true });
    this.clearDrafts(r.i);
  }

  protected addRow() {
    this.extra.set(this.rows().length + 1);
  }

  protected doneText(sets: Done[]) {
    const kgs = sets.map((s) => s.kg);
    const sameKg = kgs.every((k) => k === kgs[0]) && kgs[0] !== null;
    const one = (s: Done) => {
      const what = s.seconds !== null ? `${s.seconds} s` : s.reps !== null ? `${s.reps}` : '–';
      return s.kg !== null && !sameKg ? `${what} × ${fmtKg(s.kg, this.lang())}` : what;
    };
    const list = sets.map(one).join(' · ');
    return sameKg
      ? `${list} × ${fmtKg(kgs[0]!, this.lang())} kg`
      : sets.some((s) => s.kg !== null)
        ? `${list} kg`
        : list;
  }
}
