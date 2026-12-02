import type { Me } from '@pf/contracts';

/** Početna ruta za korisnika – jedino mesto koje odlučuje gde ko "živi" u aplikaciji. */
export function homeUrl(user: Me | null): string {
  if (!user) return '/welcome';
  if (user.role === 'CLIENT') return user.onboardingDone ? '/c/today' : '/onboarding';
  return user.coachStatus === 'APPROVED' ? '/t/today' : '/pending';
}

/** Dozvoljava samo interne putanje (sprečava open redirect preko ?next=). */
export function safeNext(next: string | null | undefined): string | null {
  if (!next || !next.startsWith('/') || next.startsWith('//')) return null;
  return next;
}
