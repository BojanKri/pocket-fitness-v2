import { Component, inject } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { FieldError } from '../../ui/field-error';
import { PAGE } from '../../ui/ionic';
import { formatCode, normalizeCode } from './invite-code';

/** Ručni unos koda (kad klijent nema link, npr. trener mu je kod rekao). */
@Component({
  imports: [...PAGE, ReactiveFormsModule, FieldError, TranslocoPipe],
  template: `
    <ion-header class="ion-no-border">
      <ion-toolbar>
        <ion-buttons slot="start"><ion-back-button defaultHref="/" text="" /></ion-buttons>
      </ion-toolbar>
    </ion-header>
    <ion-content>
      <div class="pf-page">
        <div class="pf-stack pf-stack--sm">
          <h1 class="pf-h1">{{ 'inviteCode.title' | transloco }}</h1>
          <p class="pf-text pf-muted">{{ 'inviteCode.text' | transloco }}</p>
        </div>
        <form class="pf-form" [formGroup]="form" (ngSubmit)="submit()" novalidate>
          <div class="pf-field">
            <label for="code" class="pf-visually-hidden">{{ 'register.inviteCode' | transloco }}</label>
            <input
              id="code"
              class="pf-input pf-code-input"
              formControlName="code"
              autocomplete="one-time-code"
              autocapitalize="characters"
              spellcheck="false"
              placeholder="ABCD-EFGH"
              maxlength="9"
            />
            <pf-field-error [control]="form.controls.code" />
          </div>
          <button class="pf-btn" type="submit">{{ 'common.continue' | transloco }}</button>
        </form>
      </div>
    </ion-content>
  `,
})
export default class InviteCodePage {
  private readonly router = inject(Router);
  protected readonly form = inject(NonNullableFormBuilder).group({
    code: ['', [Validators.required, Validators.pattern(/^[A-Z0-9]{4}-[A-Z0-9]{4}$/)]],
  });

  constructor() {
    this.form.controls.code.valueChanges.subscribe((v) => {
      const f = formatCode(v);
      if (f !== v) this.form.controls.code.setValue(f, { emitEvent: false });
    });
  }

  submit() {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    void this.router.navigate(['/invite', normalizeCode(this.form.getRawValue().code)]);
  }
}
