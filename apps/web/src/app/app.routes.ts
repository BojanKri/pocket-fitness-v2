import type { Routes } from '@angular/router';
import { adminOnly, areaGuard, authOnly, guestOnly, homeRedirect, unsavedChanges } from './core/auth/guards';

const page = (load: () => Promise<{ default: unknown }>) => ({ loadComponent: load as never });

export const routes: Routes = [
  { path: '', pathMatch: 'full', canActivate: [homeRedirect], children: [] },

  // Javno
  { path: 'welcome', canActivate: [guestOnly], ...page(() => import('./features/auth/welcome.page')) },
  { path: 'login', canActivate: [guestOnly], ...page(() => import('./features/auth/login.page')) },
  { path: 'register', canActivate: [guestOnly], ...page(() => import('./features/auth/register.page')) },
  { path: 'forgot-password', ...page(() => import('./features/auth/forgot-password.page')) },
  { path: 'reset-password', ...page(() => import('./features/auth/reset-password.page')) },
  { path: 'invite', ...page(() => import('./features/invite/invite-code.page')) },
  { path: 'invite/:code', ...page(() => import('./features/invite/invite.page')) },

  // Pre ulaska u aplikaciju
  {
    path: 'pending',
    canActivate: [areaGuard('pending')],
    ...page(() => import('./features/coach/pending.page')),
  },
  {
    path: 'onboarding',
    canActivate: [areaGuard('onboarding')],
    ...page(() => import('./features/client/onboarding.page')),
  },

  // Klijent: Danas · Trening · Ishrana · Check-in · Profil
  {
    path: 'c',
    canActivate: [areaGuard('client')],
    ...page(() => import('./features/client/client-tabs')),
    children: [
      { path: 'today', ...page(() => import('./features/client/client-today.page')) },
      { path: 'training', ...page(() => import('./features/sessions/calendar.page')) },
      { path: 'nutrition', ...page(() => import('./features/nutrition/nutrition-day.page')) },
      { path: 'checkin', ...page(() => import('./features/checkins/my-checkins.page')) },
      { path: 'profile', ...page(() => import('./features/profile/profile.page')) },
      { path: '', pathMatch: 'full', redirectTo: 'today' },
    ],
  },

  // Trener: Danas · Kalendar · Klijenti · Biblioteka · Profil
  {
    path: 't',
    canActivate: [areaGuard('coach')],
    ...page(() => import('./features/coach/coach-tabs')),
    children: [
      { path: 'today', ...page(() => import('./features/coach/coach-today.page')) },
      { path: 'calendar', ...page(() => import('./features/sessions/calendar.page')) },
      { path: 'clients', ...page(() => import('./features/coach/clients.page')) },
      { path: 'library', ...page(() => import('./features/library/library.page')) },
      { path: 'profile', ...page(() => import('./features/profile/profile.page')) },
      { path: '', pathMatch: 'full', redirectTo: 'today' },
    ],
  },

  // Podstranice
  {
    path: 'notifications',
    canActivate: [authOnly],
    ...page(() => import('./features/notifications/notifications.page')),
  },
  { path: 'settings', canActivate: [authOnly], ...page(() => import('./features/profile/settings.page')) },
  {
    path: 'change-password',
    canActivate: [authOnly],
    ...page(() => import('./features/profile/change-password.page')),
  },
  {
    path: 'my-profile',
    canActivate: [areaGuard('client')],
    ...page(() => import('./features/client/my-profile.page')),
  },
  {
    path: 'invites',
    canActivate: [areaGuard('coach')],
    ...page(() => import('./features/coach/invites.page')),
  },
  {
    path: 'admin/coaches',
    canActivate: [areaGuard('coach'), adminOnly],
    ...page(() => import('./features/admin/coach-requests.page')),
  },

  // Biblioteka (Faza 2): vežbe vide klijent i trener; menja samo trener.
  {
    path: 'exercises',
    canActivate: [areaGuard('member')],
    ...page(() => import('./features/library/exercises.page')),
  },
  {
    path: 'exercises/new',
    canActivate: [areaGuard('coach')],
    ...page(() => import('./features/library/exercise-edit.page')),
  },
  {
    path: 'exercises/:id',
    canActivate: [areaGuard('member')],
    ...page(() => import('./features/library/exercise-detail.page')),
  },
  {
    path: 'exercises/:id/edit',
    canActivate: [areaGuard('coach')],
    ...page(() => import('./features/library/exercise-edit.page')),
  },
  {
    path: 'workouts/new',
    canActivate: [areaGuard('coach')],
    canDeactivate: [unsavedChanges],
    ...page(() => import('./features/library/workout-builder.page')),
  },
  {
    path: 'workouts/:id',
    canActivate: [areaGuard('coach')],
    canDeactivate: [unsavedChanges],
    ...page(() => import('./features/library/workout-builder.page')),
  },

  // Sesije (Faza 3)
  {
    path: 'sessions/new',
    canActivate: [areaGuard('coach')],
    ...page(() => import('./features/sessions/new-session.page')),
  },
  {
    path: 'sessions/:id',
    canActivate: [areaGuard('member')],
    ...page(() => import('./features/sessions/session-detail.page')),
  },
  {
    path: 'sessions/:id/edit',
    canActivate: [areaGuard('coach')],
    ...page(() => import('./features/sessions/session-edit.page')),
  },

  // Ishrana (Faza 4)
  {
    path: 'foods',
    canActivate: [areaGuard('member')],
    ...page(() => import('./features/nutrition/foods.page')),
  },
  {
    path: 'foods/new',
    canActivate: [areaGuard('member')],
    ...page(() => import('./features/nutrition/food-edit.page')),
  },
  {
    path: 'foods/:id/edit',
    canActivate: [areaGuard('member')],
    ...page(() => import('./features/nutrition/food-edit.page')),
  },
  {
    path: 'meal-plans/new',
    canActivate: [areaGuard('coach')],
    canDeactivate: [unsavedChanges],
    ...page(() => import('./features/nutrition/meal-plan.page')),
  },
  {
    path: 'meal-plans/:id',
    canActivate: [areaGuard('member')],
    canDeactivate: [unsavedChanges],
    ...page(() => import('./features/nutrition/meal-plan.page')),
  },
  {
    path: 'clients/:id',
    canActivate: [areaGuard('coach')],
    ...page(() => import('./features/coach/client-profile.page')),
  },
  // Korišćene težine (dnevnik serija): trener za klijenta, klijent za sebe.
  {
    path: 'clients/:id/weights',
    canActivate: [areaGuard('coach')],
    ...page(() => import('./features/sessions/weights.page')),
  },
  {
    path: 'my-weights',
    canActivate: [areaGuard('client')],
    ...page(() => import('./features/sessions/weights.page')),
  },
  {
    path: 'clients/:id/meal-plans',
    canActivate: [areaGuard('coach')],
    ...page(() => import('./features/nutrition/meal-plans.page')),
  },
  {
    path: 'clients/:id/nutrition',
    canActivate: [areaGuard('coach')],
    ...page(() => import('./features/nutrition/nutrition-day.page')),
  },
  // Trener vodi svoju ishranu (dnevnik, voda, sopstveni cilj).
  {
    path: 'my-nutrition',
    canActivate: [areaGuard('coach')],
    ...page(() => import('./features/nutrition/nutrition-day.page')),
  },

  // Check-in (Faza 5)
  {
    path: 'checkins/new',
    canActivate: [areaGuard('coach')],
    canDeactivate: [unsavedChanges],
    ...page(() => import('./features/checkins/checkin-assign.page')),
  },
  {
    path: 'checkins/responses/:id',
    canActivate: [areaGuard('member')],
    ...page(() => import('./features/checkins/checkin-response.page')),
  },
  {
    path: 'checkins/responses/:id/fill',
    canActivate: [areaGuard('client')],
    ...page(() => import('./features/checkins/checkin-fill.page')),
  },
  {
    path: 'checkins/:id',
    canActivate: [areaGuard('member')],
    ...page(() => import('./features/checkins/checkin-assignment.page')),
  },
  {
    path: 'checkins/:id/edit',
    canActivate: [areaGuard('coach')],
    canDeactivate: [unsavedChanges],
    ...page(() => import('./features/checkins/checkin-assign.page')),
  },
  {
    path: 'clients/:id/checkins',
    canActivate: [areaGuard('coach')],
    ...page(() => import('./features/checkins/client-checkins.page')),
  },
  {
    path: 'checkin-templates/new',
    canActivate: [areaGuard('coach')],
    canDeactivate: [unsavedChanges],
    ...page(() => import('./features/checkins/checkin-template.page')),
  },
  {
    path: 'checkin-templates/:id',
    canActivate: [areaGuard('coach')],
    canDeactivate: [unsavedChanges],
    ...page(() => import('./features/checkins/checkin-template.page')),
  },

  { path: '**', redirectTo: '' },
];
