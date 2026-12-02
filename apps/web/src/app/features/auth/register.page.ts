import { Component, computed, effect, inject, input, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { IonSpinner } from '@ionic/angular';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import type { InvitePreview, Locale, Role } from '@pf/contracts';
import { Api } from '../../core/api/api.service';
import { errorCode, errorKey } from '../../core/api/errors';
import { AuthService } from '../../core/auth/auth.service';
import { homeUrl, safeNext } from '../../core/auth/home';
import { deviceTimeZone } from '../../core/i18n/i18n';
import { FieldError } from '../../ui/field-error';
import { PAGE } from '../../ui/ionic';
import { PasswordInput } from '../../ui/password-input';
import { formatCode, normalizeCode } from '../invite/invite-code';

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
        @if (!role()) {
          <div class="pf-stack pf-stack--sm">
            <h1 class="pf-h1">{{ 'register.whoTitle' | transloco }}</h1>
            <p class="pf-text pf-muted">{{ 'register.whoText' | transloco }}</p>
          </div>
          <div class="pf-choices">
            @for (r of roles; track r) {
              <button type="button" class="pf-choice" (click)="chosenRole.set(r)">
                <span class="pf-choice__body">
                  <span class="pf-choice__title">{{ 'register.role.' + r + '.title' | transloco }}</span>
                  <span class="pf-choice__sub">{{ 'register.role.' + r + '.text' | transloco }}</span>
                </span>
              </button>
            }
          </div>
        } @else {
          <div class="pf-stack pf-stack--sm">
            <h1 class="pf-h1">
              {{ (role() === 'COACH' ? 'register.coachTitle' : 'register.clientTitle') | transloco }}
            </h1>
            @if (role() === 'COACH') {
              <p class="pf-text pf-muted">{{ 'register.coachText' | transloco }}</p>
            }
          </div>
          @if (invite(); as inv) {
            <div class="pf-card pf-card--accent">
              <p class="pf-text">{{ 'register.joiningCoach' | transloco: { name: inv.coach.name } }}</p>
            </div>
          }
          <form class="pf-form" [formGroup]="form" (ngSubmit)="submit()" novalidate>
            <div class="pf-field">
              <label for="name">{{ 'register.name' | transloco }}</label>
              <input
                id="name"
                class="pf-input"
                formControlName="name"
                autocomplete="name"
                autocapitalize="words"
              />
              <pf-field-error [control]="form.controls.name" />
            </div>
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
              <pf-password-input
                inputId="password"
                autocomplete="new-password"
                [control]="form.controls.password"
              />
              <span class="pf-field__hint">{{ 'register.passwordHint' | transloco }}</span>
              <pf-field-error [control]="form.controls.password" />
            </div>
            @if (role() === 'COACH') {
              <div class="pf-field">
                <label for="headline">{{ 'register.headline' | transloco }}</label>
                <input
                  id="headline"
                  class="pf-input"
                  formControlName="headline"
                  [placeholder]="'register.headlinePlaceholder' | transloco"
                />
                <pf-field-error [control]="form.controls.headline" />
              </div>
            } @else if (!code()) {
              <div class="pf-field">
                <label for="invite">{{ 'register.inviteCode' | transloco }}</label>
                <input
                  id="invite"
                  class="pf-input pf-code-input"
                  formControlName="inviteCode"
                  autocomplete="off"
                  autocapitalize="characters"
                  placeholder="ABCD-EFGH"
                  maxlength="9"
                />
                <span class="pf-field__hint">{{ 'register.inviteHint' | transloco }}</span>
                <pf-field-error [control]="form.controls.inviteCode" />
              </div>
            }
            @if (error()) {
              <p class="pf-field__error" role="alert">{{ error()! | transloco }}</p>
            }
            <button class="pf-btn" type="submit" [disabled]="busy()">
              @if (busy()) {
                <ion-spinner name="crescent" />
              } @else {
                {{ 'register.submit' | transloco }}
              }
            </button>
            @if (!code()) {
              <button type="button" class="pf-link pf-center" (click)="chosenRole.set(null)">
                {{ 'register.changeRole' | transloco }}
              </button>
            }
          </form>
        }
        <div class="pf-spacer"></div>
        <p class="pf-text pf-center pf-muted">
          {{ 'auth.haveAccount' | transloco }}
          <a class="pf-link" routerLink="/login" [queryParams]="{ next: next() }">{{
            'auth.login' | transloco
          }}</a>
        </p>
      </div>
    </ion-content>
  `,
})
export default class RegisterPage {
  private readonly api = inject(Api);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly transloco = inject(TranslocoService);
  private readonly fb = inject(NonNullableFormBuilder);

  /** Query parametri: ?code= (iz pozivnice), ?next= */
  readonly code = input<string>();
  readonly next = input<string>();

  protected readonly roles: Role[] = ['CLIENT', 'COACH'];
  protected readonly chosenRole = signal<Role | null>(null);
  protected readonly role = computed<Role | null>(() => (this.code() ? 'CLIENT' : this.chosenRole()));
  protected readonly invite = signal<InvitePreview | null>(null);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly form = this.fb.group({
    name: ['', [Validators.required, Validators.maxLength(80)]],
    email: ['', [Validators.required, Validators.email]],
    password: ['', [Validators.required, Validators.minLength(8), Validators.maxLength(128)]],
    headline: ['', Validators.maxLength(80)],
    inviteCode: ['', Validators.pattern(/^[A-Za-z0-9]{4}-?[A-Za-z0-9]{4}$/)],
  });

  constructor() {
    effect(() => {
      const code = this.code();
      if (code)
        void this.api.invites.preview(code).then(
          (p) => this.invite.set(p),
          () => this.invite.set(null),
        );
    });
    // Kod se prikazuje kao ABCD-EFGH dok se kuca.
    this.form.controls.inviteCode.valueChanges.subscribe((v) => {
      const f = formatCode(v);
      if (f !== v) this.form.controls.inviteCode.setValue(f, { emitEvent: false });
    });
  }

  async submit() {
    this.error.set(null);
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const v = this.form.getRawValue();
    const role = this.role()!;
    const inviteCode = role === 'CLIENT' ? normalizeCode(this.code() ?? v.inviteCode) : '';
    this.busy.set(true);
    try {
      const user = await this.auth.register({
        email: v.email,
        password: v.password,
        name: v.name,
        role,
        locale: this.transloco.getActiveLang() as Locale,
        timezone: deviceTimeZone(),
        ...(role === 'COACH' && v.headline ? { headline: v.headline } : {}),
        ...(inviteCode ? { inviteCode } : {}),
      });
      await this.router.navigateByUrl(safeNext(this.next()) ?? homeUrl(user), { replaceUrl: true });
    } catch (err) {
      const code = errorCode(err);
      if (code === 'EMAIL_TAKEN') {
        this.form.controls.email.setErrors({ server: 'errors.EMAIL_TAKEN' });
        this.form.controls.email.markAsTouched();
      } else if ((code === 'INVITE_INVALID' || code === 'INVITE_EXPIRED') && !this.code()) {
        this.form.controls.inviteCode.setErrors({ server: `errors.${code}` });
        this.form.controls.inviteCode.markAsTouched();
      } else {
        this.error.set(errorKey(err));
      }
    } finally {
      this.busy.set(false);
    }
  }
}
