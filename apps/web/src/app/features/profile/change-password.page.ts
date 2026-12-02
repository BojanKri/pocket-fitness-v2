import { Component, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { NavController } from '@ionic/angular';
import { IonSpinner } from '@ionic/angular';
import { TranslocoPipe } from '@jsverse/transloco';
import { Api } from '../../core/api/api.service';
import { errorCode, errorKey } from '../../core/api/errors';
import { AuthService } from '../../core/auth/auth.service';
import { Toasts } from '../../core/ui/toast.service';
import { FieldError } from '../../ui/field-error';
import { PAGE } from '../../ui/ionic';
import { PasswordInput } from '../../ui/password-input';
import { sameAs } from '../../ui/validators';

@Component({
  imports: [...PAGE, IonSpinner, ReactiveFormsModule, FieldError, PasswordInput, TranslocoPipe],
  template: `
    <ion-header class="ion-no-border">
      <ion-toolbar>
        <ion-buttons slot="start"><ion-back-button defaultHref="/" text="" /></ion-buttons>
        <ion-title>{{ 'password.title' | transloco }}</ion-title>
      </ion-toolbar>
    </ion-header>
    <ion-content>
      <div class="pf-page">
        <p class="pf-text pf-muted">{{ 'password.text' | transloco }}</p>
        <form class="pf-form" [formGroup]="form" (ngSubmit)="submit()" novalidate>
          <div class="pf-field">
            <label for="current">{{ 'password.current' | transloco }}</label>
            <pf-password-input inputId="current" [control]="form.controls.currentPassword" />
            <pf-field-error [control]="form.controls.currentPassword" />
          </div>
          <div class="pf-field">
            <label for="new">{{ 'reset.newPassword' | transloco }}</label>
            <pf-password-input
              inputId="new"
              autocomplete="new-password"
              [control]="form.controls.newPassword"
            />
            <span class="pf-field__hint">{{ 'register.passwordHint' | transloco }}</span>
            <pf-field-error [control]="form.controls.newPassword" />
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
              {{ 'common.save' | transloco }}
            }
          </button>
        </form>
      </div>
    </ion-content>
  `,
})
export default class ChangePasswordPage {
  private readonly api = inject(Api);
  private readonly auth = inject(AuthService);
  private readonly nav = inject(NavController);
  private readonly toasts = inject(Toasts);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly form = inject(NonNullableFormBuilder).group({
    currentPassword: ['', Validators.required],
    newPassword: ['', [Validators.required, Validators.minLength(8), Validators.maxLength(128)]],
    confirm: ['', [Validators.required, sameAs('newPassword')]],
  });

  async submit() {
    this.form.controls.confirm.updateValueAndValidity();
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const { currentPassword, newPassword } = this.form.getRawValue();
    this.busy.set(true);
    this.error.set(null);
    try {
      this.auth.setSession(await this.api.auth.changePassword({ currentPassword, newPassword }));
      await this.toasts.show('password.changed');
      this.nav.back();
    } catch (err) {
      if (errorCode(err) === 'INVALID_CREDENTIALS') {
        this.form.controls.currentPassword.setErrors({ server: 'password.wrongCurrent' });
        this.form.controls.currentPassword.markAsTouched();
      } else {
        this.error.set(errorKey(err));
      }
    } finally {
      this.busy.set(false);
    }
  }
}
