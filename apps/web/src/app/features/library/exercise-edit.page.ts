import { Component, computed, effect, inject, input, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { toSignal } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { IonSpinner } from '@ionic/angular';
import { TranslocoPipe } from '@jsverse/transloco';
import type { Equipment, MovementPattern, MuscleGroup } from '@pf/contracts';
import { Api } from '../../core/api/api.service';
import { AuthService } from '../../core/auth/auth.service';
import { Toasts } from '../../core/ui/toast.service';
import { ChipSelect } from '../../ui/chip-select';
import { FieldError } from '../../ui/field-error';
import { Icon } from '../../ui/icon';
import { PAGE } from '../../ui/ionic';
import { Video, youtubeSearchUrl } from '../../ui/video';
import { chipOptions } from './labels';

const httpUrl = (c: { value: string }) =>
  !c.value || /^https?:\/\//i.test(c.value.trim()) ? null : { server: 'exercise.invalidVideo' };

/** Nova vežba (/exercises/new) ili izmena (/exercises/:id/edit). */
@Component({
  imports: [...PAGE, IonSpinner, ReactiveFormsModule, ChipSelect, FieldError, Icon, Video, TranslocoPipe],
  template: `
    <ion-header class="ion-no-border">
      <ion-toolbar>
        <ion-buttons slot="start"><ion-back-button defaultHref="/t/library" text="" /></ion-buttons>
        <ion-title>{{ (id() ? 'exercise.editTitle' : 'exercise.newTitle') | transloco }}</ion-title>
      </ion-toolbar>
    </ion-header>
    <ion-content>
      <div class="pf-page">
        @if (loading()) {
          <div class="pf-skeleton" style="height: 320px"></div>
        } @else {
          <form class="pf-form" [formGroup]="form" (ngSubmit)="save()" novalidate>
            <div class="pf-field">
              <label for="name">{{ 'exercise.name' | transloco }}</label>
              <input
                id="name"
                class="pf-input"
                formControlName="name"
                [placeholder]="'exercise.namePlaceholder' | transloco"
              />
              <pf-field-error [control]="form.controls.name" />
            </div>
            <div class="pf-field">
              <span class="pf-field__label">{{ 'exercise.muscles' | transloco }}</span>
              <pf-chip-select
                [options]="labels.muscles()"
                [(value)]="muscles"
                [label]="'exercise.muscles' | transloco"
              />
            </div>
            <div class="pf-field">
              <span class="pf-field__label">{{ 'exercise.pattern' | transloco }}</span>
              <pf-chip-select
                [options]="labels.patterns()"
                [multiple]="false"
                [(value)]="pattern"
                [label]="'exercise.pattern' | transloco"
              />
            </div>
            <div class="pf-field">
              <span class="pf-field__label">{{ 'exercise.equipment' | transloco }}</span>
              <pf-chip-select
                [options]="labels.equipment()"
                [multiple]="false"
                [(value)]="equipment"
                [label]="'exercise.equipment' | transloco"
              />
            </div>
            <div class="pf-field">
              <label for="videoUrl">{{ 'exercise.videoUrl' | transloco }}</label>
              <input
                id="videoUrl"
                class="pf-input"
                type="url"
                inputmode="url"
                formControlName="videoUrl"
                placeholder="https://youtu.be/…"
                autocapitalize="off"
              />
              <span class="pf-field__hint">{{ 'exercise.videoHint' | transloco }}</span>
              <pf-field-error [control]="form.controls.videoUrl" />
              @if (form.controls.name.value.trim()) {
                <a
                  class="pf-link"
                  style="align-self: flex-start"
                  [href]="youtube()"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <pf-icon name="external" [size]="14" /> {{ 'exercise.searchYoutube' | transloco }}
                </a>
              }
            </div>
            @if (videoValue()) {
              <pf-video [url]="videoValue()" />
            }
            <div class="pf-field">
              <label for="description">{{ 'exercise.description' | transloco }}</label>
              <textarea
                id="description"
                class="pf-input"
                rows="4"
                formControlName="description"
                [placeholder]="'exercise.descriptionPlaceholder' | transloco"
              ></textarea>
              <pf-field-error [control]="form.controls.description" />
            </div>
            @if (!id() && auth.isAdmin()) {
              <label
                class="pf-card pf-card--outline"
                style="flex-direction: row; align-items: center; cursor: pointer"
              >
                <input
                  type="checkbox"
                  style="width: 22px; height: 22px; accent-color: var(--pf-accent); flex: none"
                  [checked]="shared()"
                  (change)="shared.set($any($event.target).checked)"
                />
                <span class="pf-small">{{ 'exercise.shared' | transloco }}</span>
              </label>
            }
            <button class="pf-btn" type="submit" [disabled]="busy()">
              @if (busy()) {
                <ion-spinner name="crescent" />
              } @else {
                {{ 'common.save' | transloco }}
              }
            </button>
          </form>
        }
      </div>
    </ion-content>
  `,
})
export default class ExerciseEditPage {
  private readonly api = inject(Api);
  private readonly router = inject(Router);
  private readonly toasts = inject(Toasts);
  protected readonly auth = inject(AuthService);
  protected readonly labels = chipOptions();

  /** Prazno = nova vežba. */
  readonly id = input<string>();
  protected readonly loading = signal(false);
  protected readonly busy = signal(false);
  protected readonly shared = signal(false);
  protected readonly muscles = signal<MuscleGroup[]>([]);
  protected readonly pattern = signal<MovementPattern[]>([]);
  protected readonly equipment = signal<Equipment[]>([]);

  protected readonly form = inject(NonNullableFormBuilder).group({
    name: ['', [Validators.required, Validators.maxLength(80)]],
    description: ['', Validators.maxLength(2000)],
    videoUrl: ['', [Validators.maxLength(500), httpUrl]],
  });
  private readonly videoRaw = toSignal(this.form.controls.videoUrl.valueChanges, { initialValue: '' });
  private readonly nameRaw = toSignal(this.form.controls.name.valueChanges, { initialValue: '' });
  protected readonly videoValue = computed(() => {
    const v = this.videoRaw().trim();
    return /^https?:\/\/.+\..+/i.test(v) ? v : null;
  });
  protected readonly youtube = computed(() => youtubeSearchUrl(this.nameRaw().trim()));

  constructor() {
    effect(() => {
      const id = this.id();
      if (!id) return;
      this.loading.set(true);
      this.api.exercises
        .get(id)
        .then((e) => {
          this.form.patchValue({
            name: e.name,
            description: e.description ?? '',
            videoUrl: e.videoUrl ?? '',
          });
          this.muscles.set(e.muscles);
          this.pattern.set(e.pattern ? [e.pattern] : []);
          this.equipment.set(e.equipment ? [e.equipment] : []);
        })
        .catch((err) => this.toasts.error(err))
        .finally(() => this.loading.set(false));
    });
  }

  async save() {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const v = this.form.getRawValue();
    const body = {
      name: v.name.trim(),
      description: v.description.trim() || null,
      videoUrl: v.videoUrl.trim() || null,
      muscles: this.muscles(),
      pattern: this.pattern()[0] ?? null,
      equipment: this.equipment()[0] ?? null,
    };
    this.busy.set(true);
    try {
      const id = this.id();
      const saved = id
        ? await this.api.exercises.update(id, body)
        : await this.api.exercises.create({ ...body, shared: this.shared() });
      await this.toasts.show('exercise.saved');
      await this.router.navigate(['/exercises', saved.id], { replaceUrl: true });
    } catch (err) {
      await this.toasts.error(err);
    } finally {
      this.busy.set(false);
    }
  }
}
