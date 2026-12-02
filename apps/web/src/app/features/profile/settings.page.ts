import { Component, computed, inject, linkedSignal } from '@angular/core';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import type { Locale, Theme, UpdateMeBody } from '@pf/contracts';
import { Api } from '../../core/api/api.service';
import { AuthService } from '../../core/auth/auth.service';
import { deviceTimeZone, rememberLang } from '../../core/i18n/i18n';
import { ThemeService } from '../../core/theme/theme.service';
import { Toasts } from '../../core/ui/toast.service';
import { PAGE } from '../../ui/ionic';
import { Segmented } from '../../ui/segmented';
import { PushCard } from '../shared/push-card';

@Component({
  imports: [...PAGE, Segmented, PushCard, TranslocoPipe],
  template: `
    <ion-header class="ion-no-border">
      <ion-toolbar>
        <ion-buttons slot="start"><ion-back-button defaultHref="/" text="" /></ion-buttons>
        <ion-title>{{ 'settings.title' | transloco }}</ion-title>
      </ion-toolbar>
    </ion-header>
    <ion-content>
      <div class="pf-page">
        <pf-push-card mode="settings" />
        <section class="pf-stack pf-stack--sm">
          <h2 class="pf-eyebrow">{{ 'settings.language' | transloco }}</h2>
          <pf-segmented
            [options]="langOptions"
            [label]="'settings.language' | transloco"
            [value]="lang()"
            (valueChange)="setLang($event)"
          />
        </section>
        <section class="pf-stack pf-stack--sm">
          <h2 class="pf-eyebrow">{{ 'settings.theme' | transloco }}</h2>
          <pf-segmented
            [options]="themeOptions()"
            [label]="'settings.theme' | transloco"
            [value]="theme()"
            (valueChange)="setTheme($event)"
          />
        </section>
        <section class="pf-stack pf-stack--sm">
          <h2 class="pf-eyebrow">{{ 'settings.timezone' | transloco }}</h2>
          <div class="pf-card">
            <span class="pf-h3">{{ auth.user()!.timezone }}</span>
            <span class="pf-small pf-muted">{{ 'settings.timezoneText' | transloco }}</span>
            @if (deviceTz !== auth.user()!.timezone) {
              <button
                type="button"
                class="pf-btn pf-btn--outline pf-btn--sm"
                (click)="save({ timezone: deviceTz })"
              >
                {{ 'settings.useDeviceTz' | transloco: { tz: deviceTz } }}
              </button>
            }
          </div>
        </section>
      </div>
    </ion-content>
  `,
})
export default class SettingsPage {
  protected readonly auth = inject(AuthService);
  private readonly api = inject(Api);
  private readonly themeService = inject(ThemeService);
  private readonly t = inject(TranslocoService);
  private readonly toasts = inject(Toasts);

  protected readonly deviceTz = deviceTimeZone();
  protected readonly lang = linkedSignal(() => this.auth.user()!.locale);
  protected readonly theme = linkedSignal(() => this.auth.user()!.theme);
  // Nazivi jezika uvek na svom jeziku.
  protected readonly langOptions: { value: Locale; label: string }[] = [
    { value: 'sr', label: 'Srpski' },
    { value: 'en', label: 'English' },
  ];
  protected readonly themeOptions = computed(() => {
    this.lang();
    return (['SYSTEM', 'LIGHT', 'DARK'] as Theme[]).map((v) => ({
      value: v,
      label: this.t.translate(`settings.themes.${v}`),
    }));
  });

  setLang(locale: Locale) {
    this.lang.set(locale);
    rememberLang(locale);
    void this.save({ locale });
  }

  setTheme(theme: Theme) {
    this.theme.set(theme);
    this.themeService.set(theme);
    void this.save({ theme });
  }

  async save(body: UpdateMeBody) {
    try {
      this.auth.setUser(await this.api.me.update(body));
    } catch (err) {
      await this.toasts.error(err);
    }
  }
}
