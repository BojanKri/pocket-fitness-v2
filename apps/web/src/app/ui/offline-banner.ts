import { Component, inject } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { PlatformService } from '../core/platform/platform.service';
import { Icon } from './icon';

@Component({
  selector: 'pf-offline-banner',
  imports: [Icon, TranslocoPipe],
  template: `
    @if (!platform.online()) {
      <div class="banner" role="status">
        <pf-icon name="offline" [size]="16" />
        {{ 'app.offline' | transloco }}
      </div>
    }
  `,
  styles: `
    .banner {
      position: fixed;
      z-index: 1000;
      left: 50%;
      transform: translateX(-50%);
      top: calc(8px + env(safe-area-inset-top));
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 8px 14px;
      border-radius: 999px;
      background: var(--pf-inv);
      color: var(--pf-on-inv);
      font-size: 13px;
      font-weight: 600;
      box-shadow: 0 6px 20px rgba(0, 0, 0, 0.2);
      white-space: nowrap;
    }
  `,
})
export class OfflineBanner {
  protected readonly platform = inject(PlatformService);
}
