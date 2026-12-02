import { Component, effect, inject, input, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Location } from '@angular/common';
import { IonSpinner } from '@ionic/angular';
import { TranslocoPipe } from '@jsverse/transloco';
import type { FoodUnit } from '@pf/contracts';
import { Api } from '../../core/api/api.service';
import { AuthService } from '../../core/auth/auth.service';
import { Toasts } from '../../core/ui/toast.service';
import { FieldError } from '../../ui/field-error';
import { PAGE } from '../../ui/ionic';
import { Segmented } from '../../ui/segmented';

const num = (max: number) => ['', [Validators.required, Validators.min(0), Validators.max(max)]];
const optNum = (min: number, max: number) => ['', [Validators.min(min), Validators.max(max)]];
const toNum = (v: string | number) => (v === '' || v === null ? null : Number(v));

/** Nova namirnica (/foods/new) ili izmena (/foods/:id/edit). Vrednosti na 100 g / 100 ml. */
@Component({
  imports: [...PAGE, IonSpinner, ReactiveFormsModule, FieldError, Segmented, TranslocoPipe],
  template: `
    <ion-header class="ion-no-border">
      <ion-toolbar>
        <ion-buttons slot="start"
          ><ion-back-button [defaultHref]="auth.isCoach() ? '/t/library' : '/c/nutrition'" text=""
        /></ion-buttons>
        <ion-title>{{ (id() ? 'foods.editTitle' : 'foods.newTitle') | transloco }}</ion-title>
      </ion-toolbar>
    </ion-header>
    <ion-content>
      <div class="pf-page">
        @if (loading()) {
          <div class="pf-skeleton" style="height: 420px"></div>
        } @else {
          <form class="pf-form" [formGroup]="form" (ngSubmit)="save()" novalidate>
            <div class="pf-field">
              <label for="nameEn">{{ 'foods.nameEn' | transloco }}</label>
              <input id="nameEn" class="pf-input" formControlName="nameEn" maxlength="80" />
              <pf-field-error [control]="form.controls.nameEn" />
            </div>
            <div class="pf-field">
              <label for="nameSr">{{ 'foods.nameSr' | transloco }}</label>
              <input id="nameSr" class="pf-input" formControlName="nameSr" maxlength="80" />
            </div>
            <div class="pf-field">
              <label for="brand">{{ 'foods.brand' | transloco }}</label>
              <input id="brand" class="pf-input" formControlName="brand" maxlength="60" />
            </div>
            <div class="pf-field">
              <span class="pf-field__label">{{ 'foods.per100' | transloco }}</span>
              <pf-segmented
                [options]="[
                  { value: 'G', label: '100 g' },
                  { value: 'ML', label: '100 ml' },
                ]"
                [value]="unit()"
                (valueChange)="unit.set($event)"
              />
            </div>
            <div class="grid">
              @for (f of macroFields; track f) {
                <div class="pf-field">
                  <label [for]="f">{{ 'foods.' + f | transloco }}</label>
                  <input
                    [id]="f"
                    class="pf-input"
                    type="number"
                    inputmode="decimal"
                    min="0"
                    step="0.1"
                    [formControlName]="f"
                  />
                  <pf-field-error [control]="form.controls[f]" />
                </div>
              }
            </div>
            <div class="grid">
              <div class="pf-field">
                <label for="servingName">{{ 'foods.servingName' | transloco }}</label>
                <input
                  id="servingName"
                  class="pf-input"
                  formControlName="servingName"
                  maxlength="40"
                  [placeholder]="'foods.servingNamePlaceholder' | transloco"
                />
              </div>
              <div class="pf-field">
                <label for="servingSize"
                  >{{ 'foods.servingSize' | transloco }} ({{ unit() === 'G' ? 'g' : 'ml' }})</label
                >
                <input
                  id="servingSize"
                  class="pf-input"
                  type="number"
                  inputmode="decimal"
                  min="1"
                  formControlName="servingSize"
                />
                <pf-field-error [control]="form.controls.servingSize" />
              </div>
            </div>
            @if (!id() && auth.isAdmin()) {
              <label class="pf-between" style="justify-content: flex-start; gap: 12px">
                <input
                  type="checkbox"
                  style="width: 22px; height: 22px; accent-color: var(--pf-accent); flex: none"
                  [checked]="shared()"
                  (change)="shared.set($any($event.target).checked)"
                />
                <span class="pf-small">{{ 'foods.shared' | transloco }}</span>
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
  styles: `
    .grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 12px;
    }
  `,
})
export default class FoodEditPage {
  private readonly api = inject(Api);
  private readonly toasts = inject(Toasts);
  private readonly location = inject(Location);
  protected readonly auth = inject(AuthService);

  readonly id = input<string>();
  protected readonly loading = signal(false);
  protected readonly busy = signal(false);
  protected readonly shared = signal(false);
  protected readonly unit = signal<FoodUnit>('G');
  protected readonly macroFields = ['kcal', 'protein', 'carbs', 'fat', 'fiber'] as const;

  protected readonly form = inject(NonNullableFormBuilder).group({
    nameEn: ['', [Validators.required, Validators.maxLength(80)]],
    nameSr: [''],
    brand: [''],
    kcal: num(1000),
    protein: num(1000),
    carbs: num(1000),
    fat: num(1000),
    fiber: optNum(0, 1000),
    servingName: [''],
    servingSize: optNum(1, 2000),
  });

  constructor() {
    effect(() => {
      const id = this.id();
      if (!id) return;
      this.loading.set(true);
      this.api.nutrition
        .food(id)
        .then((f) => {
          this.unit.set(f.unit);
          this.form.patchValue({
            nameEn: f.nameEn,
            nameSr: f.nameSr ?? '',
            brand: f.brand ?? '',
            kcal: String(f.kcal),
            protein: String(f.protein),
            carbs: String(f.carbs),
            fat: String(f.fat),
            fiber: f.fiber === null ? '' : String(f.fiber),
            servingName: f.servingName ?? '',
            servingSize: f.servingSize === null ? '' : String(f.servingSize),
          });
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
    const servingSize = toNum(v.servingSize);
    const body = {
      nameEn: v.nameEn.trim(),
      nameSr: v.nameSr.trim() || null,
      brand: v.brand.trim() || null,
      unit: this.unit(),
      kcal: Number(v.kcal),
      protein: Number(v.protein),
      carbs: Number(v.carbs),
      fat: Number(v.fat),
      fiber: toNum(v.fiber),
      servingName: servingSize ? v.servingName.trim() || null : null,
      servingSize,
    };
    this.busy.set(true);
    try {
      const id = this.id();
      if (id) await this.api.nutrition.updateFood(id, body);
      else await this.api.nutrition.createFood({ ...body, shared: this.shared() });
      await this.toasts.show('foods.saved');
      this.location.back();
    } catch (err) {
      await this.toasts.error(err);
    } finally {
      this.busy.set(false);
    }
  }
}
