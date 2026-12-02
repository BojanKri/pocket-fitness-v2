import { Component, input } from '@angular/core';

/** Znak aplikacije (isti kao PWA ikonica) + ime. */
@Component({
  selector: 'pf-brand',
  template: `
    <span class="mark" [style.width.px]="size()" [style.height.px]="size()">
      <svg
        [attr.width]="size() * 0.56"
        [attr.height]="size() * 0.56"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="2.2"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <path d="M6.5 6.5v11M17.5 6.5v11M3 9.5v5M21 9.5v5M6.5 12h11" />
      </svg>
    </span>
    @if (showName()) {
      <span class="name">Pocket Fitness</span>
    }
  `,
  styles: `
    :host {
      display: inline-flex;
      align-items: center;
      gap: 10px;
    }
    .mark {
      border-radius: 28%;
      background: #0b0b0c;
      color: var(--pf-accent);
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }
    :host-context(.pf-dark) .mark {
      background: var(--pf-surface-2);
    }
    .name {
      font-size: 16px;
      font-weight: 600;
    }
  `,
})
export class Brand {
  readonly size = input(36);
  readonly showName = input(true);
}
