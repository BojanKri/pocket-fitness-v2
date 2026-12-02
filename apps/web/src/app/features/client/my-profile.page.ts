import { Component, inject, signal } from '@angular/core';
import { IonSpinner, NavController } from '@ionic/angular';
import { TranslocoPipe } from '@jsverse/transloco';
import { Api } from '../../core/api/api.service';
import { Toasts } from '../../core/ui/toast.service';
import { PAGE } from '../../ui/ionic';
import { ProfileFields } from './profile-fields';
import { createProfileForm, fillProfileForm, profilePatch, type ProfileField } from './profile-form';

const ALL: ProfileField[] = [
  'birthDate',
  'sex',
  'heightCm',
  'startWeightKg',
  'goal',
  'goalText',
  'experience',
  'healthNotes',
  'allergies',
];

/** Klijent menja podatke iz onboarding-a. Trener ih vidi u profilu klijenta. */
@Component({
  imports: [...PAGE, IonSpinner, ProfileFields, TranslocoPipe],
  template: `
    <ion-header class="ion-no-border">
      <ion-toolbar>
        <ion-buttons slot="start"><ion-back-button defaultHref="/c/profile" text="" /></ion-buttons>
        <ion-title>{{ 'profile.myData' | transloco }}</ion-title>
      </ion-toolbar>
    </ion-header>
    <ion-content>
      <div class="pf-page">
        @if (loading()) {
          <div class="pf-skeleton" style="height: 320px"></div>
        } @else {
          <p class="pf-text pf-muted">{{ 'profile.myDataText' | transloco }}</p>
          <h2 class="pf-eyebrow">{{ 'onboarding.about.title' | transloco }}</h2>
          <pf-profile-fields [form]="form" [fields]="['birthDate', 'sex', 'heightCm', 'startWeightKg']" />
          <h2 class="pf-eyebrow">{{ 'profileForm.goal' | transloco }}</h2>
          <pf-profile-fields [form]="form" [fields]="['goal', 'goalText']" />
          <h2 class="pf-eyebrow">{{ 'profileForm.experience' | transloco }}</h2>
          <pf-profile-fields [form]="form" [fields]="['experience']" />
          <h2 class="pf-eyebrow">{{ 'onboarding.health.title' | transloco }}</h2>
          <pf-profile-fields [form]="form" [fields]="['healthNotes', 'allergies']" />
          <button type="button" class="pf-btn" (click)="save()" [disabled]="busy()">
            @if (busy()) {
              <ion-spinner name="crescent" />
            } @else {
              {{ 'common.save' | transloco }}
            }
          </button>
        }
      </div>
    </ion-content>
  `,
})
export default class MyProfilePage {
  private readonly api = inject(Api);
  private readonly nav = inject(NavController);
  private readonly toasts = inject(Toasts);
  protected readonly form = createProfileForm();
  protected readonly loading = signal(true);
  protected readonly busy = signal(false);

  constructor() {
    this.api.me
      .clientProfile()
      .then((p) => fillProfileForm(this.form, p))
      .catch((err) => this.toasts.error(err))
      .finally(() => this.loading.set(false));
  }

  async save() {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.busy.set(true);
    try {
      await this.api.me.updateClientProfile(profilePatch(this.form, ALL));
      await this.toasts.show('common.saved');
      this.nav.back();
    } catch (err) {
      await this.toasts.error(err);
    } finally {
      this.busy.set(false);
    }
  }
}
