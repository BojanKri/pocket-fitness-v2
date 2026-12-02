import { Component, input } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { TranslocoPipe } from '@jsverse/transloco';
import { FieldError } from '../../ui/field-error';
import { EXPERIENCES, GOALS, SEXES, type ProfileField, type ProfileForm } from './profile-form';

/** Polja profila klijenta; prikazuje samo tražena (koraci onboarding-a ili cela forma). */
@Component({
  selector: 'pf-profile-fields',
  imports: [ReactiveFormsModule, FieldError, TranslocoPipe],
  template: `
    <div class="pf-form" [formGroup]="form()">
      @if (has('birthDate')) {
        <div class="pf-field">
          <label for="birthDate">{{ 'profileForm.birthDate' | transloco }}</label>
          <input id="birthDate" class="pf-input" type="date" formControlName="birthDate" />
          <pf-field-error [control]="form().controls.birthDate" />
        </div>
      }
      @if (has('sex')) {
        <fieldset class="pf-choices">
          <legend class="pf-field__label" style="margin-bottom: 6px">
            {{ 'profileForm.sex' | transloco }}
          </legend>
          @for (s of sexes; track s) {
            <label class="pf-choice">
              <input type="radio" name="sex" formControlName="sex" [value]="s" />
              <span class="pf-choice__body"
                ><span class="pf-choice__title">{{ 'enum.sex.' + s | transloco }}</span></span
              >
              <span class="pf-choice__dot"></span>
            </label>
          }
        </fieldset>
      }
      @if (has('heightCm')) {
        <div class="pf-field">
          <label for="heightCm">{{ 'profileForm.height' | transloco }}</label>
          <div class="pf-input-wrap">
            <input
              id="heightCm"
              class="pf-input"
              type="number"
              inputmode="numeric"
              formControlName="heightCm"
              min="100"
              max="250"
            />
            <span class="pf-input-wrap__unit">cm</span>
          </div>
          <pf-field-error [control]="form().controls.heightCm" />
        </div>
      }
      @if (has('startWeightKg')) {
        <div class="pf-field">
          <label for="startWeightKg">{{ 'profileForm.weight' | transloco }}</label>
          <div class="pf-input-wrap">
            <input
              id="startWeightKg"
              class="pf-input"
              type="number"
              inputmode="decimal"
              step="0.1"
              formControlName="startWeightKg"
              min="25"
              max="350"
            />
            <span class="pf-input-wrap__unit">kg</span>
          </div>
          <pf-field-error [control]="form().controls.startWeightKg" />
        </div>
      }
      @if (has('goal')) {
        <fieldset class="pf-choices">
          <legend class="pf-visually-hidden">{{ 'profileForm.goal' | transloco }}</legend>
          @for (g of goals; track g) {
            <label class="pf-choice">
              <input type="radio" name="goal" formControlName="goal" [value]="g" />
              <span class="pf-choice__body">
                <span class="pf-choice__title">{{ 'enum.goal.' + g + '.title' | transloco }}</span>
                <span class="pf-choice__sub">{{ 'enum.goal.' + g + '.sub' | transloco }}</span>
              </span>
              <span class="pf-choice__dot"></span>
            </label>
          }
        </fieldset>
      }
      @if (has('goalText')) {
        <div class="pf-field">
          <label for="goalText">{{ 'profileForm.goalText' | transloco }}</label>
          <textarea
            id="goalText"
            class="pf-input"
            formControlName="goalText"
            rows="3"
            [placeholder]="'profileForm.goalTextPlaceholder' | transloco"
          ></textarea>
          <pf-field-error [control]="form().controls.goalText" />
        </div>
      }
      @if (has('experience')) {
        <fieldset class="pf-choices">
          <legend class="pf-visually-hidden">{{ 'profileForm.experience' | transloco }}</legend>
          @for (e of experiences; track e) {
            <label class="pf-choice">
              <input type="radio" name="experience" formControlName="experience" [value]="e" />
              <span class="pf-choice__body">
                <span class="pf-choice__title">{{ 'enum.experience.' + e + '.title' | transloco }}</span>
                <span class="pf-choice__sub">{{ 'enum.experience.' + e + '.sub' | transloco }}</span>
              </span>
              <span class="pf-choice__dot"></span>
            </label>
          }
        </fieldset>
      }
      @if (has('healthNotes')) {
        <div class="pf-field">
          <label for="healthNotes">{{ 'profileForm.healthNotes' | transloco }}</label>
          <textarea
            id="healthNotes"
            class="pf-input"
            formControlName="healthNotes"
            rows="3"
            [placeholder]="'profileForm.healthNotesPlaceholder' | transloco"
          ></textarea>
          <pf-field-error [control]="form().controls.healthNotes" />
        </div>
      }
      @if (has('allergies')) {
        <div class="pf-field">
          <label for="allergies">{{ 'profileForm.allergies' | transloco }}</label>
          <textarea
            id="allergies"
            class="pf-input"
            formControlName="allergies"
            rows="2"
            [placeholder]="'profileForm.allergiesPlaceholder' | transloco"
          ></textarea>
          <pf-field-error [control]="form().controls.allergies" />
        </div>
      }
    </div>
  `,
})
export class ProfileFields {
  readonly form = input.required<ProfileForm>();
  readonly fields = input.required<readonly ProfileField[]>();
  protected readonly sexes = SEXES;
  protected readonly goals = GOALS;
  protected readonly experiences = EXPERIENCES;
  protected has(f: ProfileField) {
    return this.fields().includes(f);
  }
}
