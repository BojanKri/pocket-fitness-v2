import { Component, inject, isDevMode, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { IonSpinner } from '@ionic/angular';
import { TranslocoPipe } from '@jsverse/transloco';
import { Api } from '../../core/api/api.service';
import { errorKey } from '../../core/api/errors';
import { EmptyState } from '../../ui/empty-state';
import { FieldError } from '../../ui/field-error';
import { PAGE } from '../../ui/ionic';

@Component({
  imports: [...PAGE, IonSpinner, ReactiveFormsModule, RouterLink, FieldError, EmptyState, TranslocoPipe],
  template: `
    <ion-header class="ion-no-border">
      <ion-toolbar>
        <ion-buttons slot="start"><ion-back-button defaultHref="/login" text="" /></ion-buttons>
      </ion-toolbar>
    </ion-header>
    <ion-content>
      <div class="pf-page">
        @if (sent()) {
          <pf-empty-state
            icon="mail"
            [title]="'forgot.sentTitle' | transloco"
            [text]="'forgot.sentText' | transloco"
          >
            <a class="pf-btn" routerLink="/login" [replaceUrl]="true">{{
              'forgot.backToLogin' | transloco
            }}</a>
            @if (dev) {
              <a class="pf-btn pf-btn--ghost" href="/api/dev/mailbox" target="_blank" rel="noopener">{{
                'forgot.devMailbox' | transloco
              }}</a>
            }
          </pf-empty-state>
        } @else {
          <div class="pf-stack pf-stack--sm">
            <h1 class="pf-h1">{{ 'forgot.title' | transloco }}</h1>
            <p class="pf-text pf-muted">{{ 'forgot.text' | transloco }}</p>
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
            @if (error()) {
              <p class="pf-field__error" role="alert">{{ error()! | transloco }}</p>
            }
            <button class="pf-btn" type="submit" [disabled]="busy()">
              @if (busy()) {
                <ion-spinner name="crescent" />
              } @else {
                {{ 'forgot.submit' | transloco }}
              }
            </button>
          </form>
        }
      </div>
    </ion-content>
  `,
})
export default class ForgotPasswordPage {
  private readonly api = inject(Api);
  protected readonly dev = isDevMode();
  protected readonly sent = signal(false);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly form = inject(NonNullableFormBuilder).group({
    email: ['', [Validators.required, Validators.email]],
  });

  async submit() {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.busy.set(true);
    this.error.set(null);
    try {
      await this.api.auth.forgotPassword(this.form.getRawValue().email);
      this.sent.set(true);
    } catch (err) {
      this.error.set(errorKey(err));
    } finally {
      this.busy.set(false);
    }
  }
}
