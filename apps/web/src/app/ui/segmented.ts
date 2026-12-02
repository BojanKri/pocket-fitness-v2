import { Component, input, model } from '@angular/core';

export interface SegmentOption<T extends string> {
  value: T;
  label: string;
}

/** Segmentni izbor (npr. Aktivni / Bivši). Tastatura: Tab + Enter/Space. */
@Component({
  selector: 'pf-segmented',
  template: `
    @for (o of options(); track o.value) {
      <button
        type="button"
        role="radio"
        [attr.aria-checked]="o.value === value()"
        [class.on]="o.value === value()"
        (click)="value.set(o.value)"
      >
        {{ o.label }}
      </button>
    }
  `,
  host: { role: 'radiogroup', '[attr.aria-label]': 'label()' },
  styles: `
    :host {
      display: grid;
      grid-auto-flow: column;
      grid-auto-columns: minmax(0, 1fr);
      gap: 2px;
      padding: 3px;
      border-radius: 14px;
      background: var(--pf-surface);
    }
    button {
      height: 38px;
      border: 0;
      border-radius: 11px;
      background: transparent;
      color: var(--pf-muted);
      font: 600 14px var(--pf-font);
      cursor: pointer;
    }
    button.on {
      background: var(--pf-bg);
      color: var(--pf-ink);
      box-shadow: 0 1px 3px rgba(0, 0, 0, 0.08);
    }
    :host-context(.pf-dark) button.on {
      background: var(--pf-surface-2);
    }
  `,
})
export class Segmented<T extends string> {
  readonly options = input.required<SegmentOption<T>[]>();
  readonly label = input<string>();
  readonly value = model.required<T>();
}
