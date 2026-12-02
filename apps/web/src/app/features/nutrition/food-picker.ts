import { Component, computed, inject, input, output, resource, signal } from '@angular/core';
import { valueOf } from '../../ui/resource';
import { RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import type { Food, Macros } from '@pf/contracts';
import { Api } from '../../core/api/api.service';
import { ChipSelect } from '../../ui/chip-select';
import { EmptyState } from '../../ui/empty-state';
import { Icon } from '../../ui/icon';
import { fmtAmount, foodName, macroLine, macrosFor, matchesFood, sortFoods, unitLabel } from './food-utils';

/** Izbor namirnice (pretraga bez dijakritika) – za dnevnik i plan ishrane. */
@Component({
  selector: 'pf-food-picker',
  imports: [RouterLink, EmptyState, Icon, TranslocoPipe],
  template: `
    <div class="pf-stack">
      <input
        class="pf-input"
        type="search"
        [value]="q()"
        (input)="q.set($any($event.target).value)"
        [placeholder]="'common.search' | transloco"
        [attr.aria-label]="'common.search' | transloco"
      />
      @if (foods.isLoading() && !valueOf(foods)) {
        <div class="pf-skeleton" style="height: 200px"></div>
      } @else if (!filtered().length) {
        <pf-empty-state icon="nutrition" [title]="'foods.emptyTitle' | transloco" />
      } @else {
        <ul class="pf-list">
          @for (f of filtered(); track f.id) {
            <li>
              <button type="button" class="pf-row" (click)="picked.emit(f)">
                <span class="pf-row__body">
                  <span class="pf-row__title">{{ name(f) }}</span>
                  <span class="pf-row__sub"
                    >{{ round(f.kcal) }} kcal / 100 {{ unit(f) }}
                    @if (f.source !== 'SHARED') {
                      · {{ 'foods.source.' + f.source | transloco }}
                    }
                  </span>
                </span>
                <span class="pf-row__end"><pf-icon name="plus" [size]="18" /></span>
              </button>
            </li>
          }
        </ul>
      }
      @if (allowCreate()) {
        <a class="pf-btn pf-btn--ghost pf-btn--sm" routerLink="/foods/new" style="align-self: center">
          <pf-icon name="plus" [size]="16" /> {{ 'nutrition.newFood' | transloco }}
        </a>
      }
    </div>
  `,
})
export class FoodPicker {
  protected readonly valueOf = valueOf;
  /** Trener: i lične namirnice klijenta. */
  readonly clientId = input<string>();
  readonly allowCreate = input(true);
  readonly picked = output<Food>();
  private readonly api = inject(Api);
  private readonly t = inject(TranslocoService);
  protected readonly q = signal('');
  protected readonly round = Math.round;
  protected readonly foods = resource({
    params: () => ({ clientId: this.clientId() }),
    loader: ({ params }) => this.api.nutrition.foods(params),
  });
  protected readonly filtered = computed(() =>
    sortFoods(
      (valueOf(this.foods)?.items ?? []).filter((f) => matchesFood(f, this.q())),
      this.t.getActiveLang(),
    ).slice(0, 200),
  );
  protected name(f: Food) {
    return foodName(f, this.t.getActiveLang());
  }
  protected unit(f: Food) {
    return unitLabel(f.unit);
  }
}

/** Količina namirnice: brzi izbori (100/150/200, porcija) + pregled makroa. */
@Component({
  selector: 'pf-amount-form',
  imports: [ChipSelect, TranslocoPipe],
  template: `
    <div class="pf-stack">
      <h2 class="pf-h2">{{ name() }}</h2>
      <pf-chip-select
        [options]="quick()"
        [multiple]="false"
        [value]="[String(amount())]"
        (valueChange)="setQuick($event[0])"
      />
      <div class="pf-field">
        <label for="amt">{{ 'nutrition.amount' | transloco }} ({{ unit() }})</label>
        <input
          id="amt"
          class="pf-input"
          type="number"
          inputmode="decimal"
          min="1"
          max="5000"
          [value]="amount()"
          (input)="amount.set(+$any($event.target).value || 0)"
        />
      </div>
      <div class="preview">
        <span
          ><strong>{{ round(preview().kcal) }}</strong> kcal</span
        >
        <span class="pf-muted">{{ line() }}</span>
      </div>
      <button type="button" class="pf-btn" [disabled]="amount() < 1" (click)="confirm.emit(amount())">
        {{ submitLabel() | transloco }}
      </button>
    </div>
  `,
  styles: `
    .preview {
      display: flex;
      justify-content: space-between;
      padding: 14px 16px;
      border-radius: 14px;
      background: var(--pf-surface);
      font-size: 15px;
    }
  `,
})
export class AmountForm {
  readonly food = input.required<
    Pick<Food, 'nameEn' | 'nameSr' | 'unit' | 'servingName' | 'servingSize'> & Macros
  >();
  readonly initial = input(100);
  readonly submitLabel = input('nutrition.add');
  readonly confirm = output<number>();
  private readonly t = inject(TranslocoService);
  protected readonly String = String;
  protected readonly round = Math.round;
  protected readonly amount = signal(100);

  protected readonly unit = computed(() => unitLabel(this.food().unit));
  protected readonly name = computed(() => foodName(this.food(), this.t.getActiveLang()));
  protected readonly quick = computed(() => {
    const f = this.food();
    const opts = [100, 150, 200].map((n) => ({ value: String(n), label: fmtAmount(n, f.unit) }));
    if (f.servingSize) {
      opts.push({
        value: String(f.servingSize),
        label: f.servingName ?? this.t.translate('nutrition.portion'),
      });
    }
    return opts;
  });
  protected readonly preview = computed(() => macrosFor(this.food(), this.amount()));
  protected readonly line = computed(() =>
    macroLine(this.preview(), {
      protein: this.t.translate('nutrition.short.protein'),
      carbs: this.t.translate('nutrition.short.carbs'),
      fat: this.t.translate('nutrition.short.fat'),
    }),
  );

  constructor() {
    queueMicrotask(() => this.amount.set(this.initial()));
  }

  protected setQuick(v: string | undefined) {
    if (v) this.amount.set(Number(v));
  }
}
