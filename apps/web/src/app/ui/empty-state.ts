import { Component, input } from '@angular/core';
import { Icon, type IconName } from './icon';

@Component({
  selector: 'pf-empty-state',
  imports: [Icon],
  template: `
    <span class="icon"><pf-icon [name]="icon()" [size]="28" [stroke]="1.75" /></span>
    <h2 class="pf-h2">{{ title() }}</h2>
    @if (text()) {
      <p class="pf-text pf-muted">{{ text() }}</p>
    }
    <div class="actions"><ng-content /></div>
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      align-items: center;
      text-align: center;
      gap: 10px;
      padding: 40px 12px;
    }
    .icon {
      width: 64px;
      height: 64px;
      border-radius: 20px;
      background: var(--pf-surface);
      display: flex;
      align-items: center;
      justify-content: center;
      margin-bottom: 6px;
    }
    p {
      max-width: 320px;
    }
    .actions {
      display: flex;
      flex-direction: column;
      gap: 8px;
      width: 100%;
      max-width: 320px;
      margin-top: 10px;
    }
    .actions:empty {
      display: none;
    }
  `,
})
export class EmptyState {
  readonly icon = input<IconName>('alert');
  readonly title = input.required<string>();
  readonly text = input<string>();
}
