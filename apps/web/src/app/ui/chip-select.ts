import { Component, input, model } from '@angular/core';

export interface ChipOption<T extends string> {
  value: T;
  label: string;
}

/**
 * Čipovi za izbor (fokus treninga, mišići, oprema…). `multiple=false` → najviše jedan izbor, ponovni dodir poništava.
 * `scroll` → jedan red sa horizontalnim skrolom (filteri iznad liste).
 */
@Component({
  selector: 'pf-chip-select',
  template: `
    @for (o of options(); track o.value) {
      <button
        type="button"
        class="chip"
        [class.on]="value().includes(o.value)"
        [attr.aria-pressed]="value().includes(o.value)"
        (click)="toggle(o.value)"
      >
        {{ o.label }}
      </button>
    }
  `,
  host: { role: 'group', '[attr.aria-label]': 'label()', '[class.scroll]': 'scroll()' },
  styles: `
    :host {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }
    :host(.scroll) {
      flex-wrap: nowrap;
      overflow-x: auto;
      scrollbar-width: none;
      margin: 0 calc(-1 * var(--pf-gutter));
      padding: 0 var(--pf-gutter);
    }
    :host(.scroll)::-webkit-scrollbar {
      display: none;
    }
    .chip {
      flex: none;
      height: 36px;
      padding: 0 14px;
      border: 1px solid var(--pf-line);
      border-radius: 999px;
      background: var(--pf-bg);
      color: var(--pf-ink);
      font: 500 14px var(--pf-font);
      cursor: pointer;
      white-space: nowrap;
      -webkit-tap-highlight-color: transparent;
    }
    .chip.on {
      background: var(--pf-inv);
      border-color: var(--pf-inv);
      color: var(--pf-on-inv);
    }
  `,
})
export class ChipSelect<T extends string> {
  readonly options = input.required<ChipOption<T>[]>();
  readonly multiple = input(true);
  readonly scroll = input(false);
  readonly label = input<string>();
  readonly value = model<T[]>([]);

  protected toggle(v: T) {
    const cur = this.value();
    if (cur.includes(v)) this.value.set(cur.filter((x) => x !== v));
    else this.value.set(this.multiple() ? [...cur, v] : [v]);
  }
}
