import { Component, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { IonContent, IonSpinner } from '@ionic/angular';
import { TranslocoPipe } from '@jsverse/transloco';
import { Api } from '../../core/api/api.service';
import { AuthService } from '../../core/auth/auth.service';
import { homeUrl } from '../../core/auth/home';
import { Toasts } from '../../core/ui/toast.service';
import { Icon } from '../../ui/icon';
import { ProfileFields } from './profile-fields';
import { createProfileForm, fillProfileForm, profilePatch, type ProfileField } from './profile-form';

const STEPS: { id: string; fields: ProfileField[] }[] = [
  { id: 'about', fields: ['birthDate', 'sex'] },
  { id: 'body', fields: ['heightCm', 'startWeightKg'] },
  { id: 'goal', fields: ['goal', 'goalText'] },
  { id: 'experience', fields: ['experience'] },
  { id: 'health', fields: ['healthNotes', 'allergies'] },
];

/** Preskočiv onboarding klijenta (P17). Svaki korak se čuva odmah – može se nastaviti kasnije. */
@Component({
  imports: [IonContent, IonSpinner, Icon, ProfileFields, TranslocoPipe],
  template: `
    <ion-content>
      <div class="pf-page pf-page--full">
        <div class="pf-between" style="margin-top: -8px">
          @if (index() > 0) {
            <button
              type="button"
              class="pf-icon-btn"
              style="margin-left: -10px"
              [attr.aria-label]="'common.back' | transloco"
              (click)="index.set(index() - 1)"
            >
              <pf-icon name="chevron" [size]="24" style="transform: scaleX(-1)" />
            </button>
          } @else {
            <span></span>
          }
          <button
            type="button"
            class="pf-btn pf-btn--ghost pf-btn--sm pf-muted"
            (click)="skip()"
            [disabled]="busy()"
          >
            {{ 'onboarding.skip' | transloco }}
          </button>
        </div>
        <div class="pf-stack pf-stack--sm">
          <div
            class="pf-steps"
            role="progressbar"
            [attr.aria-valuenow]="index() + 1"
            aria-valuemin="1"
            [attr.aria-valuemax]="steps.length"
          >
            @for (s of steps; track s.id; let i = $index) {
              <span [class.is-done]="i <= index()"></span>
            }
          </div>
          <span class="pf-small pf-muted">{{
            'onboarding.stepOf' | transloco: { n: index() + 1, total: steps.length }
          }}</span>
        </div>
        <div class="pf-stack pf-stack--sm">
          <h1 class="pf-h1">{{ 'onboarding.' + step().id + '.title' | transloco }}</h1>
          <p class="pf-text pf-muted">{{ 'onboarding.' + step().id + '.text' | transloco }}</p>
        </div>
        <pf-profile-fields [form]="form" [fields]="step().fields" />
        <div class="pf-spacer"></div>
        <button type="button" class="pf-btn" (click)="next()" [disabled]="busy()">
          @if (busy()) {
            <ion-spinner name="crescent" />
          } @else {
            {{ (isLast() ? 'onboarding.finish' : 'common.continue') | transloco }}
          }
        </button>
      </div>
    </ion-content>
  `,
})
export default class OnboardingPage {
  private readonly api = inject(Api);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly toasts = inject(Toasts);

  protected readonly steps = STEPS;
  protected readonly index = signal(0);
  protected readonly step = computed(() => STEPS[this.index()]!);
  protected readonly isLast = computed(() => this.index() === STEPS.length - 1);
  protected readonly busy = signal(false);
  protected readonly form = createProfileForm();

  constructor() {
    // Nastavak ranije započetog onboarding-a.
    void this.api.me.clientProfile().then(
      (p) => fillProfileForm(this.form, p),
      () => undefined,
    );
  }

  async next() {
    const fields = this.step().fields;
    const invalid = fields.filter((f) => this.form.controls[f].invalid);
    if (invalid.length) {
      invalid.forEach((f) => this.form.controls[f].markAsTouched());
      return;
    }
    this.busy.set(true);
    try {
      await this.api.me.updateClientProfile({
        ...profilePatch(this.form, fields),
        completeOnboarding: this.isLast(),
      });
      if (this.isLast()) {
        await this.finish(await this.auth.reloadUser());
      } else {
        this.index.update((i) => i + 1);
      }
    } catch (err) {
      await this.toasts.error(err);
    } finally {
      this.busy.set(false);
    }
  }

  async skip() {
    this.busy.set(true);
    try {
      await this.finish(await this.api.me.skipOnboarding());
    } catch (err) {
      await this.toasts.error(err);
    } finally {
      this.busy.set(false);
    }
  }

  private async finish(me: Awaited<ReturnType<Api['me']['get']>>) {
    this.auth.setUser(me);
    await this.router.navigateByUrl(homeUrl(me), { replaceUrl: true });
  }
}
