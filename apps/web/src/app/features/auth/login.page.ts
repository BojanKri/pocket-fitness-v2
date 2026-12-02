import { Component, inject, input, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { IonSpinner } from '@ionic/angular';
import { TranslocoPipe } from '@jsverse/transloco';
import { errorCode, errorKey } from '../../core/api/errors';
import { AuthService } from '../../core/auth/auth.service';
import { homeUrl, safeNext } from '../../core/auth/home';
import { FieldError } from '../../ui/field-error';
import { PAGE } from '../../ui/ionic';
import { PasswordInput } from '../../ui/password-input';

@Component({
  imports: [...PAGE, IonSpinner, ReactiveFormsModule, RouterLink, FieldError, PasswordInput, TranslocoPipe],
  template: `
    <ion-header class="ion-no-border">
      <ion-toolbar>
        <ion-buttons slot="start"><ion-back-button defaultHref="/welcome" text="" /></ion-buttons>
      </ion-toolbar>
    </ion-header>
    <ion-content>
      <div class="pf-page">
        <div class="pf-stack pf-stack--sm">
          <h1 class="pf-h1">{{ 'auth.loginTitle' | transloco }}</h1>
          @if (expired()) {
            <p class="pf-text pf-muted">{{ 'auth.sessionExpired' | transloco }}</p>
          }
        </div>
        <form class="pf-form" [formGroup]="form" (ngSubmit)="submit()" novalidate>
          <div class="pf-field">
            <label for="email">{{ 'auth.email' | transloco }}</label>
            <input
              id="email"
              class="pf-input"
              type="email"
              formControlName="email"
              autocomplete="email"
              inputmode="email"
              autocapitalize="off"
            />
            <pf-field-error [control]="form.controls.email" />
          </div>
          <div class="pf-field">
            <label for="password">{{ 'auth.password' | transloco }}</label>
            <pf-password-input inputId="password" [control]="form.controls.password" />
            <pf-field-error [control]="form.controls.password" />
          </div>
          @if (error()) {
            <p class="pf-field__error" role="alert">{{ error()! | transloco }}</p>
          }
          <button class="pf-btn" type="submit" [disabled]="busy()">
            @if (busy()) {
              <ion-spinner name="crescent" />
            } @else {
              {{ 'auth.login' | transloco }}
            }
          </button>
          <a class="pf-link pf-center" routerLink="/forgot-password">{{ 'auth.forgot' | transloco }}</a>
        </form>
        <div class="pf-spacer"></div>
        <p class="pf-text pf-center pf-muted">
          {{ 'auth.noAccount' | transloco }}
          <a class="pf-link" routerLink="/register" [queryParams]="{ next: next() }">{{
            'auth.register' | transloco
          }}</a>
        </p>
      </div>
    </ion-content>
  `,
})
export default class LoginPage {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly fb = inject(NonNullableFormBuilder);

  readonly next = input<string>();
  readonly expired = input<string>();
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly form = this.fb.group({
    email: ['', [Validators.required, Validators.email]],
    password: ['', Validators.required],
  });

  async submit() {
    this.error.set(null);
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.busy.set(true);
    try {
      const user = await this.auth.login(this.form.getRawValue());
      await this.router.navigateByUrl(safeNext(this.next()) ?? homeUrl(user), { replaceUrl: true });
    } catch (err) {
      this.error.set(errorCode(err) === 'INVALID_CREDENTIALS' ? 'errors.INVALID_CREDENTIALS' : errorKey(err));
    } finally {
      this.busy.set(false);
    }
  }
}
