import { Component, inject, input } from '@angular/core';
import { IonLabel, IonTabBar, IonTabButton, IonTabs } from '@ionic/angular';
import { TranslocoPipe } from '@jsverse/transloco';
import { NotificationsStore } from '../../core/notifications/notifications.store';
import { Icon, type IconName } from '../../ui/icon';

export interface TabDef {
  id: string;
  icon: IconName;
  label: string;
  /** Prikazuje broj nepročitanih notifikacija. */
  badge?: boolean;
}

@Component({
  selector: 'pf-tabs-layout',
  imports: [IonTabs, IonTabBar, IonTabButton, IonLabel, Icon, TranslocoPipe],
  template: `
    <ion-tabs>
      <ion-tab-bar slot="bottom">
        @for (tab of tabs(); track tab.id) {
          <ion-tab-button [tab]="tab.id">
            <span class="icon">
              <pf-icon [name]="tab.icon" [size]="24" [stroke]="1.75" />
              @if (tab.badge && notifications.unread() > 0) {
                <span
                  class="badge"
                  [attr.aria-label]="'notifications.unreadCount' | transloco: { n: notifications.unread() }"
                ></span>
              }
            </span>
            <ion-label>{{ tab.label | transloco }}</ion-label>
          </ion-tab-button>
        }
      </ion-tab-bar>
    </ion-tabs>
  `,
  styles: `
    .icon {
      position: relative;
      display: inline-flex;
    }
    .badge {
      position: absolute;
      top: -1px;
      right: -3px;
      width: 9px;
      height: 9px;
      border-radius: 50%;
      background: var(--pf-accent);
      border: 2px solid var(--pf-bg);
    }
  `,
})
export class TabsLayout {
  readonly tabs = input.required<TabDef[]>();
  protected readonly notifications = inject(NotificationsStore);
}
