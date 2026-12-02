import { provideHttpClient, withFetch, withInterceptors } from '@angular/common/http';
import {
  type ApplicationConfig,
  inject,
  isDevMode,
  provideAppInitializer,
  provideBrowserGlobalErrorListeners,
} from '@angular/core';
import { provideRouter, RouteReuseStrategy, withComponentInputBinding } from '@angular/router';
import { provideServiceWorker } from '@angular/service-worker';
import { IonicRouteStrategy, provideIonicAngular } from '@ionic/angular';
import { TranslocoService } from '@jsverse/transloco';
import { routes } from './app.routes';
import { authInterceptor } from './core/auth/auth.interceptor';
import { AuthService } from './core/auth/auth.service';
import { detectLang, provideI18n, setLang } from './core/i18n/i18n';
import { ThemeService } from './core/theme/theme.service';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(routes, withComponentInputBinding()),
    provideHttpClient(withFetch(), withInterceptors([authInterceptor])),
    // Jedan izgled na svim platformama (iOS stil, sopstvena tema).
    provideIonicAngular({ mode: 'ios', swipeBackEnabled: true }),
    { provide: RouteReuseStrategy, useClass: IonicRouteStrategy },
    provideI18n(),
    provideServiceWorker('ngsw-worker.js', {
      enabled: !isDevMode(),
      registrationStrategy: 'registerWhenStable:30000',
    }),
    // Pre prvog prikaza: vrati sesiju iz refresh kolačića i učitaj jezik.
    provideAppInitializer(async () => {
      const auth = inject(AuthService);
      const transloco = inject(TranslocoService);
      const theme = inject(ThemeService);
      await auth.restore();
      const user = auth.user();
      if (user) theme.set(user.theme);
      await setLang(transloco, user?.locale ?? detectLang());
    }),
  ],
};
