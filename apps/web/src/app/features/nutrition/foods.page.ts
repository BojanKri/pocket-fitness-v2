import { Component, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { Icon } from '../../ui/icon';
import { PAGE } from '../../ui/ionic';
import { FoodList } from './food-list';

/** Klijent: pregled namirnica i lične namirnice (/foods). */
@Component({
  imports: [...PAGE, RouterLink, Icon, FoodList, TranslocoPipe],
  template: `
    <ion-header class="ion-no-border">
      <ion-toolbar>
        <ion-buttons slot="start"><ion-back-button defaultHref="/c/nutrition" text="" /></ion-buttons>
        <ion-title>{{ 'library.foods' | transloco }}</ion-title>
        <ion-buttons slot="end">
          <a class="pf-icon-btn" routerLink="/foods/new" [attr.aria-label]="'library.newFood' | transloco"
            ><pf-icon name="plus"
          /></a>
        </ion-buttons>
      </ion-toolbar>
    </ion-header>
    <ion-content>
      <div class="pf-page"><pf-food-list /></div>
    </ion-content>
  `,
})
export default class FoodsPage {
  private readonly list = viewChild(FoodList);
  ionViewWillEnter() {
    this.list()?.reload();
  }
}
