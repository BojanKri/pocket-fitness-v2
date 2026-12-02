import { inject } from '@angular/core';
import { Router, type CanActivateFn, type CanDeactivateFn } from '@angular/router';
import { AuthService } from './auth.service';
import { homeUrl } from './home';

/** "/" vodi korisnika na njegov početni ekran. */
export const homeRedirect: CanActivateFn = () => inject(Router).parseUrl(homeUrl(inject(AuthService).user()));

/** Samo za neprijavljene (welcome, login, registracija). */
export const guestOnly: CanActivateFn = () => {
  const user = inject(AuthService).user();
  return user ? inject(Router).parseUrl(homeUrl(user)) : true;
};

export const authOnly: CanActivateFn = (_route, state) => {
  if (inject(AuthService).user()) return true;
  return inject(Router).createUrlTree(['/login'], { queryParams: { next: state.url } });
};

/**
 * Oblast aplikacije: klijent (posle onboarding-a) ili odobreni trener.
 * Svako ko ne pripada oblasti ide na svoj početni ekran.
 */
export function areaGuard(area: 'client' | 'coach' | 'member' | 'onboarding' | 'pending'): CanActivateFn {
  return (_route, state) => {
    const user = inject(AuthService).user();
    const router = inject(Router);
    if (!user) return router.createUrlTree(['/login'], { queryParams: { next: state.url } });
    const allowed = {
      client: user.role === 'CLIENT' && user.onboardingDone,
      onboarding: user.role === 'CLIENT',
      coach: user.role === 'COACH' && user.coachStatus === 'APPROVED',
      member:
        (user.role === 'CLIENT' && user.onboardingDone) ||
        (user.role === 'COACH' && user.coachStatus === 'APPROVED'),
      pending: user.role === 'COACH' && user.coachStatus !== 'APPROVED',
    }[area];
    return allowed ? true : router.parseUrl(homeUrl(user));
  };
}

export const adminOnly: CanActivateFn = () => {
  const auth = inject(AuthService);
  return auth.isAdmin() ? true : inject(Router).parseUrl(homeUrl(auth.user()));
};

/** Stranice sa formom koja se čuva ručno (npr. workout builder) pitaju pre izlaska. */
export const unsavedChanges: CanDeactivateFn<{ canLeave(): Promise<boolean> }> = (c) => c.canLeave();
