import { Component, inject, input } from '@angular/core';
import { IonSpinner } from '@ionic/angular';
import { TranslocoPipe } from '@jsverse/transloco';
import { PushService } from '../../core/notifications/push.service';
import { Toasts } from '../../core/ui/toast.service';
import { Icon } from '../../ui/icon';

/**
 * Obaveštenja na ovom uređaju.
 * - prompt: kartica na "Danas" dok push nije uključen (može "Ne sada").
 * - settings: stanje + uključi/isključi u Podešavanjima.
 */
@Component({
  selector: 'pf-push-card',
  imports: [IonSpinner, Icon, TranslocoPipe],
  template: `
    @if (mode() === 'settings' || push.shouldPrompt()) {
      @let state = push.state();
      <div class="pf-card" [class.pf-card--accent]="mode() === 'prompt'">
        <div class="pf-between" style="justify-content: flex-start; gap: 12px">
          <span class="pf-row__icon"><pf-icon name="bell" [stroke]="1.75" /></span>
          <span class="pf-h3">{{ 'push.title' | transloco }}</span>
        </div>
        <p class="pf-text pf-muted" style="margin: 0">
          {{ (mode() === 'prompt' ? 'push.promptText' : 'push.state.' + state) | transloco }}
        </p>
        @if (state === 'off') {
          <div class="pf-between">
            @if (mode() === 'prompt') {
              <button type="button" class="pf-btn pf-btn--ghost pf-btn--sm" (click)="push.dismissPrompt()">
                {{ 'push.notNow' | transloco }}
              </button>
            }
            <button
              type="button"
              class="pf-btn pf-btn--sm"
              style="flex: 1"
              (click)="enable()"
              [disabled]="push.busy()"
            >
              @if (push.busy()) {
                <ion-spinner name="crescent" />
              } @else {
                {{ 'push.enable' | transloco }}
              }
            </button>
          </div>
        } @else if (state === 'on' && mode() === 'settings') {
          <button
            type="button"
            class="pf-btn pf-btn--outline pf-btn--sm"
            (click)="push.disable()"
            [disabled]="push.busy()"
          >
            {{ 'push.disable' | transloco }}
          </button>
        }
      </div>
    }
  `,
})
export class PushCard {
  readonly mode = input<'prompt' | 'settings'>('prompt');
  protected readonly push = inject(PushService);
  private readonly toasts = inject(Toasts);

  async enable() {
    const r = await this.push.enable();
    if (r === 'on') await this.toasts.show('push.enabled');
    else if (r === 'error') await this.toasts.show('push.failed');
  }
}
