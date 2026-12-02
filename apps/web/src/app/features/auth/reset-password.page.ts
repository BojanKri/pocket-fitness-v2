import { Component, inject, input, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { IonSpinner } from '@ionic/angular';
import { TranslocoPipe } from '@jsverse/transloco';
import { Api } from '../../core/api/api.service';
import { errorKey } from '../../core/api/errors';
import { EmptyState } from '../../ui/empty-state';
import { FieldError } from '../../ui/field-error';
import { PAGE } from '../../ui/ionic';
import { PasswordInput } from '../../ui/password-input';
import { sameAs } from '../../ui/validators';

@Component({
  imports: [
    ...PAGE,
    IonSpinner,
    ReactiveFormsModule,
    RouterLink,
    FieldError,
    PasswordInput,
    EmptyState,
    TranslocoPipe,
  ],
  template: `
    <ion-header class="ion-no-border">
      <ion-toolbar>
        <ion-buttons slot="start"><ion-back-button defaultHref="/login" text="" /></ion-buttons>
      </ion-toolbar>
    </ion-header>
    <ion-content>
      <div class="pf-page">
        @if (done()) {
          <pf-empty-state
            icon="check"
            [title]="'reset.doneTitle' | transloco"
            [text]="'reset.doneText' | transloco"
          >
            <a class="pf-btn" routerLink="/login" [replaceUrl]="true">{{ 'auth.login' | transloco }}</a>
          </pf-empty-state>
        } @else if (!token()) {
          <pf-empty-state icon="alert" [title]="'errors.TOKEN_INVALID' | transloco">
            <a class="pf-btn" routerLink="/forgot-password">{{ 'reset.requestNew' | transloco }}</a>
          </pf-empty-state>
        } @else {
          <h1 class="pf-h1">{{ 'reset.title' | transloco }}</h1>
          <form class="pf-form" [formGroup]="form" (ngSubmit)="submit()" novalidate>
            <div class="pf-field">
              <label for="password">{{ 'reset.newPassword' | transloco }}</label>
              <pf-password-input
                inputId="password"
                autocomplete="new-password"
                [control]="form.controls.password"
              />
              <pf-field-error [control]="form.controls.password" />
            </div>
            <div class="pf-field">
              <label for="confirm">{{ 'reset.confirm' | transloco }}</label>
              <pf-password-input
                inputId="confirm"
                autocomplete="new-password"
                [control]="form.controls.confirm"
              />
              <pf-field-error [control]="form.controls.confirm" />
            </div>
            @if (error()) {
              <p class="pf-field__error" role="alert">{{ error()! | transloco }}</p>
            }
            <button class="pf-btn" type="submit" [disabled]="busy()">
              @if (busy()) {
                <ion-spinner name="crescent" />
              } @else {
                {{ 'reset.submit' | transloco }}
              }
            </button>
          </form>
        }
      </div>
    </ion-content>
  `,
})
export default class ResetPasswordPage {
  private readonly api = inject(Api);
  readonly token = input<string>();
  protected readonly done = signal(false);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly form = inject(NonNullableFormBuilder).group({
    password: ['', [Validators.required, Validators.minLength(8), Validators.maxLength(128)]],
    confirm: ['', [Validators.required, sameAs('password')]],
  });

  async submit() {
    this.form.controls.confirm.updateValueAndValidity();
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.busy.set(true);
    this.error.set(null);
    try {
      await this.api.auth.resetPassword(this.token()!, this.form.getRawValue().password);
      this.done.set(true);
    } catch (err) {
      this.error.set(errorKey(err));
    } finally {
      this.busy.set(false);
    }
  }
}
