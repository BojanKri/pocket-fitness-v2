import { Component, computed, input } from '@angular/core';

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const first = parts[0]?.[0] ?? '?';
  const last = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? '') : '';
  return (first + last).toUpperCase();
}

@Component({
  selector: 'pf-avatar',
  template: `{{ text() }}`,
  host: {
    'aria-hidden': 'true',
    '[style.width.px]': 'size()',
    '[style.height.px]': 'size()',
    '[style.font-size.px]': 'size() * 0.36',
  },
  styles: `
    :host {
      flex: none;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      border-radius: 50%;
      background: var(--pf-surface-2);
      color: var(--pf-ink);
      font-weight: 600;
      letter-spacing: 0.01em;
    }
    :host(.inverse) {
      background: var(--pf-hero-line);
      color: var(--pf-hero-ink);
    }
  `,
})
export class Avatar {
  readonly name = input.required<string>();
  readonly size = input(40);
  protected readonly text = computed(() => initials(this.name()));
}
