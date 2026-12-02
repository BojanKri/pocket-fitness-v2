import { Component, inject, input, resource, signal } from '@angular/core';
import { valueOf } from '../../ui/resource';
import { Router, RouterLink } from '@angular/router';
import { IonSpinner } from '@ionic/angular';
import { TranslocoPipe } from '@jsverse/transloco';
import { Api } from '../../core/api/api.service';
import { AuthService } from '../../core/auth/auth.service';
import { Toasts } from '../../core/ui/toast.service';
import { EmptyState } from '../../ui/empty-state';
import { Icon } from '../../ui/icon';
import { PAGE } from '../../ui/ionic';
import { Video } from '../../ui/video';

@Component({
  imports: [...PAGE, IonSpinner, RouterLink, EmptyState, Icon, Video, TranslocoPipe],
  template: `
    <ion-header class="ion-no-border">
      <ion-toolbar>
        <ion-buttons slot="start"><ion-back-button [defaultHref]="backHref()" text="" /></ion-buttons>
        @if (valueOf(ex)?.editable) {
          <ion-buttons slot="end">
            <a class="pf-btn pf-btn--ghost pf-btn--sm" [routerLink]="['/exercises', id(), 'edit']">{{
              'common.edit' | transloco
            }}</a>
          </ion-buttons>
        }
      </ion-toolbar>
    </ion-header>
    <ion-content>
      <div class="pf-page">
        @if (ex.isLoading() && !valueOf(ex)) {
          <div class="pf-skeleton" style="height: 40px; width: 70%"></div>
          <div class="pf-skeleton" style="aspect-ratio: 16/9"></div>
        } @else if (ex.error() || !valueOf(ex)) {
          <pf-empty-state icon="alert" [title]="'errors.NOT_FOUND' | transloco" />
        } @else {
          @let e = valueOf(ex)!;
          <div class="pf-stack pf-stack--sm">
            <div class="pf-between" style="justify-content: flex-start; gap: 6px; flex-wrap: wrap">
              <span class="pf-pill">{{ badge() | transloco }}</span>
              @if (e.archived) {
                <span class="pf-pill pf-pill--warn">{{ 'library.badge.ARCHIVED' | transloco }}</span>
              }
            </div>
            <h1 class="pf-h1">{{ e.name }}</h1>
          </div>

          @if (e.videoUrl) {
            <pf-video [url]="e.videoUrl" [title]="e.name" />
          } @else {
            <div class="pf-card pf-card--outline pf-center">
              <span class="pf-text pf-muted">{{ 'exercise.noVideo' | transloco }}</span>
              @if (e.editable) {
                <a
                  class="pf-btn pf-btn--secondary pf-btn--sm"
                  style="align-self: center"
                  [routerLink]="['/exercises', id(), 'edit']"
                >
                  <pf-icon name="play" [size]="16" /> {{ 'exercise.addVideo' | transloco }}
                </a>
              }
            </div>
          }

          @if (e.muscles.length) {
            <section class="pf-stack pf-stack--sm">
              <h2 class="pf-eyebrow">{{ 'exercise.muscles' | transloco }}</h2>
              <div class="pf-between" style="justify-content: flex-start; flex-wrap: wrap; gap: 6px">
                @for (m of e.muscles; track m) {
                  <span class="pf-pill">{{ 'enum.muscle.' + m | transloco }}</span>
                }
              </div>
            </section>
          }
          @if (e.pattern || e.equipment) {
            <ul class="pf-list">
              @if (e.pattern) {
                <li class="pf-row" style="cursor: default">
                  <span class="pf-row__body"
                    ><span class="pf-row__sub">{{ 'exercise.pattern' | transloco }}</span></span
                  >
                  <span class="pf-h3">{{ 'enum.pattern.' + e.pattern | transloco }}</span>
                </li>
              }
              @if (e.equipment) {
                <li class="pf-row" style="cursor: default">
                  <span class="pf-row__body"
                    ><span class="pf-row__sub">{{ 'exercise.equipment' | transloco }}</span></span
                  >
                  <span class="pf-h3">{{ 'enum.equipment.' + e.equipment | transloco }}</span>
                </li>
              }
            </ul>
          }
          @if (e.description) {
            <section class="pf-stack pf-stack--sm">
              <h2 class="pf-eyebrow">{{ 'exercise.description' | transloco }}</h2>
              <p class="pf-text" style="white-space: pre-line">{{ e.description }}</p>
            </section>
          }

          <div class="pf-spacer"></div>
          @if (auth.isCoach() && e.source === 'SHARED') {
            @if (e.myCopyId) {
              <a class="pf-btn pf-btn--secondary" [routerLink]="['/exercises', e.myCopyId]">{{
                'exercise.openCopy' | transloco
              }}</a>
            } @else if (!e.editable) {
              <p class="pf-small pf-muted pf-center">{{ 'exercise.sharedHint' | transloco }}</p>
              <button type="button" class="pf-btn" (click)="copy()" [disabled]="busy()">
                @if (busy()) {
                  <ion-spinner name="crescent" />
                } @else {
                  <pf-icon name="copy" [size]="18" /> {{ 'exercise.copy' | transloco }}
                }
              </button>
            }
          }
          @if (e.editable) {
            <button
              type="button"
              class="pf-btn pf-btn--outline"
              (click)="toggleArchive(!e.archived)"
              [disabled]="busy()"
            >
              <pf-icon [name]="e.archived ? 'unarchive' : 'archive'" [size]="18" />
              {{ (e.archived ? 'library.unarchive' : 'library.archive') | transloco }}
            </button>
          }
        }
      </div>
    </ion-content>
  `,
})
export default class ExerciseDetailPage {
  protected readonly valueOf = valueOf;
  private readonly api = inject(Api);
  private readonly router = inject(Router);
  private readonly toasts = inject(Toasts);
  protected readonly auth = inject(AuthService);

  readonly id = input.required<string>();
  protected readonly busy = signal(false);
  protected readonly ex = resource({
    params: () => this.id(),
    loader: ({ params }) => this.api.exercises.get(params),
  });
  protected readonly backHref = () => (this.auth.isCoach() ? '/t/library' : '/exercises');

  ionViewWillEnter() {
    if (valueOf(this.ex)) this.ex.reload();
  }

  protected badge() {
    const e = valueOf(this.ex)!;
    if (e.source === 'SHARED') return 'library.badge.SHARED';
    return this.auth.isClient() ? 'library.badge.COACH' : 'library.badge.MINE';
  }

  async copy() {
    this.busy.set(true);
    try {
      const copy = await this.api.exercises.copy(this.id());
      await this.toasts.show('exercise.copied');
      await this.router.navigate(['/exercises', copy.id], { replaceUrl: true });
    } catch (err) {
      await this.toasts.error(err);
    } finally {
      this.busy.set(false);
    }
  }

  async toggleArchive(archived: boolean) {
    this.busy.set(true);
    try {
      this.ex.set(await this.api.exercises.archive(this.id(), archived));
      await this.toasts.show(archived ? 'library.archivedToast' : 'library.unarchivedToast');
    } catch (err) {
      await this.toasts.error(err);
    } finally {
      this.busy.set(false);
    }
  }
}
