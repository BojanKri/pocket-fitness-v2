import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent } from '@ionic/angular';
import { TranslocoPipe } from '@jsverse/transloco';
import { Brand } from '../../ui/brand';
import { Icon } from '../../ui/icon';

@Component({
  imports: [IonContent, RouterLink, Brand, Icon, TranslocoPipe],
  template: `
    <ion-content>
      <div class="pf-page pf-page--full">
        <pf-brand />
        <div class="hero">
          <h1 class="pf-h1 title">{{ 'welcome.title' | transloco }}</h1>
          <p class="pf-text pf-muted">{{ 'welcome.text' | transloco }}</p>
        </div>
        <ul class="pf-list">
          @for (f of features; track f.key) {
            <li class="pf-row" style="cursor: default">
              <span class="pf-row__icon"><pf-icon [name]="f.icon" [stroke]="1.75" /></span>
              <span class="pf-row__body">
                <span class="pf-row__title">{{ 'welcome.' + f.key + '.title' | transloco }}</span>
                <span class="pf-small pf-muted">{{ 'welcome.' + f.key + '.text' | transloco }}</span>
              </span>
            </li>
          }
        </ul>
        <div class="pf-spacer"></div>
        <div class="pf-stack pf-stack--sm">
          <a class="pf-btn" routerLink="/register">{{ 'welcome.createAccount' | transloco }}</a>
          <a class="pf-btn pf-btn--ghost" routerLink="/login">{{ 'welcome.login' | transloco }}</a>
          <a class="pf-btn pf-btn--ghost pf-small" routerLink="/invite">
            <pf-icon name="ticket" [size]="18" /> {{ 'welcome.haveCode' | transloco }}
          </a>
        </div>
      </div>
    </ion-content>
  `,
  styles: `
    .hero {
      display: flex;
      flex-direction: column;
      gap: 10px;
      margin-top: 16px;
    }
    .title {
      font-size: 34px;
    }
    .pf-row__title {
      white-space: normal;
    }
  `,
})
export default class WelcomePage {
  protected readonly features = [
    { key: 'f1', icon: 'calendar' },
    { key: 'f2', icon: 'nutrition' },
    { key: 'f3', icon: 'checkin' },
  ] as const;
}
