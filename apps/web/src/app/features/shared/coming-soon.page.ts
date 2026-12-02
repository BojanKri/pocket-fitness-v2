import { Component, computed, input } from '@angular/core';
import { IonContent } from '@ionic/angular';
import { TranslocoPipe } from '@jsverse/transloco';
import { EmptyState } from '../../ui/empty-state';
import type { IconName } from '../../ui/icon';

type Feature = 'training' | 'nutrition' | 'checkin' | 'calendar' | 'library';
const ICON: Record<Feature, IconName> = {
  training: 'training',
  nutrition: 'nutrition',
  checkin: 'checkin',
  calendar: 'calendar',
  library: 'library',
};

/** Tabovi čije funkcije dolaze u kasnijim fazama. */
@Component({
  imports: [IonContent, EmptyState, TranslocoPipe],
  template: `
    <ion-content>
      <div class="pf-page pf-page--tab">
        <h1 class="pf-h1">{{ 'tabs.' + feature() | transloco }}</h1>
        <pf-empty-state
          [icon]="icon()"
          [title]="'soon.' + feature() + '.title' | transloco"
          [text]="'soon.' + feature() + '.text' | transloco"
        />
      </div>
    </ion-content>
  `,
})
export default class ComingSoonPage {
  /** Iz `data` rute (withComponentInputBinding). */
  readonly feature = input.required<Feature>();
  protected readonly icon = computed(() => ICON[this.feature()]);
}
