import { Component } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { PAGE } from '../../ui/ionic';
import { ExerciseList } from './exercise-list';

/** Biblioteka vežbi kao zasebna stranica (klijent: read-only, sa videom). */
@Component({
  imports: [...PAGE, ExerciseList, TranslocoPipe],
  template: `
    <ion-header class="ion-no-border">
      <ion-toolbar>
        <ion-buttons slot="start"><ion-back-button defaultHref="/" text="" /></ion-buttons>
        <ion-title>{{ 'clientTraining.libraryTitle' | transloco }}</ion-title>
      </ion-toolbar>
    </ion-header>
    <ion-content>
      <div class="pf-page"><pf-exercise-list /></div>
    </ion-content>
  `,
})
export default class ExercisesPage {}
