import { Component, inject } from '@angular/core';
import { Router } from '@angular/router';
import { IonRefresher, IonRefresherContent, type RefresherCustomEvent } from '@ionic/angular';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import type { Notification } from '@pf/contracts';
import { relativeTime } from '../../core/i18n/format';
import {
  NOTIFICATION_ICON,
  notificationKey,
  notificationParams,
  notificationTarget,
} from '../../core/notifications/notification-meta';
import { NotificationsStore } from '../../core/notifications/notifications.store';
import { EmptyState } from '../../ui/empty-state';
import { Icon } from '../../ui/icon';
import { PAGE } from '../../ui/ionic';

@Component({
  imports: [...PAGE, IonRefresher, IonRefresherContent, EmptyState, Icon, TranslocoPipe],
  template: `
    <ion-header class="ion-no-border">
      <ion-toolbar>
        <ion-buttons slot="start"><ion-back-button defaultHref="/" text="" /></ion-buttons>
        <ion-title>{{ 'notifications.title' | transloco }}</ion-title>
        @if (store.unread() > 0) {
          <ion-buttons slot="end">
            <button type="button" class="pf-btn pf-btn--ghost pf-btn--sm" (click)="store.markAllRead()">
              {{ 'notifications.readAll' | transloco }}
            </button>
          </ion-buttons>
        }
      </ion-toolbar>
    </ion-header>
    <ion-content>
      <ion-refresher slot="fixed" (ionRefresh)="refresh($event)"><ion-refresher-content /></ion-refresher>
      <div class="pf-page">
        @if (!store.loaded()) {
          @for (i of [1, 2, 3]; track i) {
            <div class="pf-skeleton" style="height: 64px"></div>
          }
        } @else if (store.items().length === 0) {
          <pf-empty-state
            icon="bell"
            [title]="'notifications.emptyTitle' | transloco"
            [text]="'notifications.emptyText' | transloco"
          />
        } @else {
          <ul class="pf-list">
            @for (n of store.items(); track n.id) {
              <li>
                <button type="button" class="pf-row" (click)="open(n)">
                  <span class="pf-row__icon"><pf-icon [name]="icon[n.type]" [stroke]="1.75" /></span>
                  <span class="pf-row__body">
                    <span class="pf-text" [style.font-weight]="n.readAt ? 400 : 600">{{
                      key(n) | transloco: params(n)
                    }}</span>
                    <span class="pf-row__sub">{{ time(n.createdAt) }}</span>
                  </span>
                  @if (!n.readAt) {
                    <span class="pf-dot" [attr.aria-label]="'notifications.unread' | transloco"></span>
                  }
                </button>
              </li>
            }
          </ul>
        }
      </div>
    </ion-content>
  `,
})
export default class NotificationsPage {
  protected readonly store = inject(NotificationsStore);
  private readonly router = inject(Router);
  private readonly t = inject(TranslocoService);
  protected readonly icon = NOTIFICATION_ICON;
  protected params(n: Notification) {
    return notificationParams(n, this.t.getActiveLang(), this.t.translate('sessions.untitled'));
  }
  protected readonly key = notificationKey;

  ionViewWillEnter() {
    void this.store.refresh();
  }

  protected time(iso: string) {
    return relativeTime(iso, this.t.getActiveLang());
  }

  async refresh(e: RefresherCustomEvent) {
    await this.store.refresh();
    await e.target.complete();
  }

  async open(n: Notification) {
    void this.store.markRead(n);
    const url = notificationTarget(n);
    if (url) await this.router.navigateByUrl(url);
  }
}
