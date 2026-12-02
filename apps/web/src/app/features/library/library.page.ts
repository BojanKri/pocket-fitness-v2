import { Component, computed, inject, resource, signal, viewChild } from '@angular/core';
import { valueOf } from '../../ui/resource';
import { Router, RouterLink } from '@angular/router';
import {
  ActionSheetController,
  AlertController,
  IonContent,
  IonRefresher,
  IonRefresherContent,
  type RefresherCustomEvent,
} from '@ionic/angular';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import type { WorkoutFocus, WorkoutSummary } from '@pf/contracts';
import { Api } from '../../core/api/api.service';
import { Toasts } from '../../core/ui/toast.service';
import { ChipSelect } from '../../ui/chip-select';
import { EmptyState } from '../../ui/empty-state';
import { Icon } from '../../ui/icon';
import { Segmented } from '../../ui/segmented';
import { CheckinTemplateList } from '../checkins/checkin-template-list';
import { FoodList } from '../nutrition/food-list';
import { ExerciseList } from './exercise-list';
import { chipOptions } from './labels';

type Tab = 'workouts' | 'exercises' | 'foods' | 'checkins';
const TAB_KEY = 'pf.libraryTab';

/** Trenerov tab "Biblioteka": šabloni treninga i vežbe. */
@Component({
  imports: [
    IonContent,
    IonRefresher,
    IonRefresherContent,
    RouterLink,
    ChipSelect,
    EmptyState,
    Icon,
    Segmented,
    ExerciseList,
    FoodList,
    CheckinTemplateList,
    TranslocoPipe,
  ],
  template: `
    <ion-content>
      <ion-refresher slot="fixed" (ionRefresh)="refresh($event)"><ion-refresher-content /></ion-refresher>
      <div class="pf-page pf-page--tab">
        <div class="pf-between">
          <h1 class="pf-h1">{{ 'library.title' | transloco }}</h1>
          @if (tab() === 'workouts') {
            <a class="pf-btn pf-btn--sm" routerLink="/workouts/new"
              ><pf-icon name="plus" [size]="18" /> {{ 'library.newWorkout' | transloco }}</a
            >
          } @else if (tab() === 'exercises') {
            <a class="pf-btn pf-btn--sm" routerLink="/exercises/new"
              ><pf-icon name="plus" [size]="18" /> {{ 'library.newExercise' | transloco }}</a
            >
          } @else if (tab() === 'checkins') {
            <a class="pf-btn pf-btn--sm" routerLink="/checkin-templates/new"
              ><pf-icon name="plus" [size]="18" /> {{ 'checkins.templates.newShort' | transloco }}</a
            >
          } @else {
            <a class="pf-btn pf-btn--sm" routerLink="/foods/new"
              ><pf-icon name="plus" [size]="18" /> {{ 'library.newFood' | transloco }}</a
            >
          }
        </div>
        <pf-segmented
          [options]="[
            { value: 'workouts', label: 'library.workouts' | transloco },
            { value: 'exercises', label: 'library.exercises' | transloco },
            { value: 'foods', label: 'library.foods' | transloco },
            { value: 'checkins', label: 'library.checkins' | transloco },
          ]"
          [value]="tab()"
          (valueChange)="setTab($event)"
        />

        @if (tab() === 'workouts') {
          <div class="pf-input-wrap">
            <input
              class="pf-input"
              type="search"
              [value]="q()"
              (input)="q.set($any($event.target).value)"
              [placeholder]="'common.search' | transloco"
              [attr.aria-label]="'common.search' | transloco"
            />
          </div>
          <pf-chip-select
            [options]="focusOptions()"
            [multiple]="false"
            [scroll]="true"
            [value]="focus() ? [focus()!] : []"
            (valueChange)="focus.set($event[0] ?? null)"
          />
          @if (workouts.isLoading() && !valueOf(workouts)) {
            @for (i of [1, 2, 3]; track i) {
              <div class="pf-skeleton" style="height: 88px"></div>
            }
          } @else if (filtered().length === 0) {
            @if (archived()) {
              <pf-empty-state icon="archive" [title]="'library.emptyArchiveTitle' | transloco" />
            } @else if (!q() && !focus()) {
              <pf-empty-state
                icon="training"
                [title]="'library.emptyWorkoutsTitle' | transloco"
                [text]="'library.emptyWorkoutsText' | transloco"
              >
                <a class="pf-btn" routerLink="/workouts/new">{{ 'library.newWorkout' | transloco }}</a>
              </pf-empty-state>
            } @else {
              <pf-empty-state
                icon="search"
                [title]="'exercise.emptyTitle' | transloco"
                [text]="'exercise.emptyText' | transloco"
              />
            }
          } @else {
            @for (w of filtered(); track w.id) {
              <article class="pf-card card">
                <a class="card__main" [routerLink]="['/workouts', w.id]">
                  <span class="pf-h3">{{ w.name }}</span>
                  <span class="pf-small pf-muted">{{
                    'library.stats' | transloco: { blocks: w.blockCount, exercises: w.exerciseCount }
                  }}</span>
                  @if (w.focuses.length) {
                    <span class="focuses">
                      @for (f of w.focuses; track f) {
                        <span class="pf-pill">{{ 'enum.focus.' + f | transloco }}</span>
                      }
                    </span>
                  }
                </a>
                <button
                  type="button"
                  class="pf-icon-btn"
                  [attr.aria-label]="'common.more' | transloco"
                  (click)="actions(w)"
                >
                  <pf-icon name="more" />
                </button>
              </article>
            }
          }
          <button type="button" class="pf-link pf-center" (click)="archived.set(!archived())">
            {{ (archived() ? 'library.workouts' : 'library.showArchived') | transloco }}
          </button>
        } @else if (tab() === 'exercises') {
          <pf-exercise-list />
        } @else if (tab() === 'foods') {
          <pf-food-list />
        } @else {
          <pf-checkin-template-list />
        }
      </div>
    </ion-content>
  `,
  styles: `
    .card {
      flex-direction: row;
      align-items: flex-start;
      gap: 8px;
      padding: 16px 8px 16px 20px;
    }
    .card__main {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: 4px;
      color: inherit;
      text-decoration: none;
    }
    .focuses {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      margin-top: 6px;
    }
  `,
})
export default class LibraryPage {
  protected readonly valueOf = valueOf;
  private readonly api = inject(Api);
  private readonly router = inject(Router);
  private readonly sheets = inject(ActionSheetController);
  private readonly alerts = inject(AlertController);
  private readonly t = inject(TranslocoService);
  private readonly toasts = inject(Toasts);
  private readonly exerciseList = viewChild(ExerciseList);
  private readonly foodList = viewChild(FoodList);
  private readonly templateList = viewChild(CheckinTemplateList);

  protected readonly tab = signal<Tab>((sessionStorage.getItem(TAB_KEY) as Tab | null) ?? 'workouts');
  protected readonly q = signal('');
  protected readonly focus = signal<WorkoutFocus | null>(null);
  protected readonly archived = signal(false);
  protected readonly focusOptions = chipOptions().focuses;

  protected readonly workouts = resource({
    params: () => ({ archived: String(this.archived()) }),
    loader: ({ params }) => this.api.workouts.list(params),
  });
  protected readonly filtered = computed(() => {
    const q = this.q().trim().toLowerCase();
    const f = this.focus();
    return (valueOf(this.workouts)?.items ?? []).filter(
      (w) => (!q || w.name.toLowerCase().includes(q)) && (!f || w.focuses.includes(f)),
    );
  });

  ionViewWillEnter() {
    this.workouts.reload();
    this.exerciseList()?.reload();
    this.foodList()?.reload();
    this.templateList()?.reload();
  }

  protected setTab(tab: Tab) {
    this.tab.set(tab);
    sessionStorage.setItem(TAB_KEY, tab);
  }

  async refresh(e: RefresherCustomEvent) {
    this.workouts.reload();
    this.exerciseList()?.reload();
    this.foodList()?.reload();
    this.templateList()?.reload();
    await e.target.complete();
  }

  async actions(w: WorkoutSummary) {
    const sheet = await this.sheets.create({
      header: w.name,
      buttons: [
        { text: this.t.translate('library.duplicate'), data: 'duplicate' },
        { text: this.t.translate(w.archived ? 'library.unarchive' : 'library.archive'), data: 'archive' },
        { text: this.t.translate('common.delete'), role: 'destructive', data: 'delete' },
        { text: this.t.translate('common.cancel'), role: 'cancel' },
      ],
    });
    await sheet.present();
    const { data } = await sheet.onDidDismiss();
    try {
      if (data === 'duplicate') {
        const copy = await this.api.workouts.duplicate(
          w.id,
          this.t.translate('library.duplicateName', { name: w.name }),
        );
        await this.toasts.show('library.duplicated');
        await this.router.navigate(['/workouts', copy.id]);
      } else if (data === 'archive') {
        await this.api.workouts.archive(w.id, !w.archived);
        await this.toasts.show(w.archived ? 'library.unarchivedToast' : 'library.archivedToast');
        this.workouts.reload();
      } else if (data === 'delete') {
        const alert = await this.alerts.create({
          header: this.t.translate('library.deleteTitle'),
          message: this.t.translate('library.deleteText'),
          buttons: [
            { text: this.t.translate('common.cancel'), role: 'cancel' },
            { text: this.t.translate('common.delete'), role: 'destructive' },
          ],
        });
        await alert.present();
        if ((await alert.onDidDismiss()).role !== 'destructive') return;
        await this.api.workouts.delete(w.id);
        await this.toasts.show('library.deleted');
        this.workouts.reload();
      }
    } catch (err) {
      await this.toasts.error(err);
    }
  }
}
