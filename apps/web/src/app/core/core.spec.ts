import { HttpErrorResponse } from '@angular/common/http';
import type { Me } from '@pf/contracts';
import { formatCode, normalizeCode } from '../features/invite/invite-code';
import { initials } from '../ui/avatar';
import { errorCode } from './api/errors';
import { homeUrl, safeNext } from './auth/home';
import { shortDate } from './i18n/format';
import { detectLang } from './i18n/i18n';

const me = (over: Partial<Me>): Me => ({
  id: '00000000-0000-4000-8000-000000000000',
  email: 'a@b.c',
  name: 'Ana',
  role: 'CLIENT',
  isAdmin: false,
  locale: 'sr',
  timezone: 'Europe/Belgrade',
  theme: 'SYSTEM',
  plan: 'FREE',
  coachStatus: null,
  coach: null,
  onboardingDone: true,
  ...over,
});

describe('homeUrl – gde ko "živi" u aplikaciji', () => {
  it('gost → welcome', () => expect(homeUrl(null)).toBe('/welcome'));
  it('klijent bez onboarding-a → onboarding', () =>
    expect(homeUrl(me({ onboardingDone: false }))).toBe('/onboarding'));
  it('klijent → tabovi klijenta', () => expect(homeUrl(me({}))).toBe('/c/today'));
  it('trener na čekanju ili odbijen → pending', () => {
    expect(homeUrl(me({ role: 'COACH', coachStatus: 'PENDING' }))).toBe('/pending');
    expect(homeUrl(me({ role: 'COACH', coachStatus: 'REJECTED' }))).toBe('/pending');
  });
  it('odobren trener → tabovi trenera', () =>
    expect(homeUrl(me({ role: 'COACH', coachStatus: 'APPROVED' }))).toBe('/t/today'));
});

describe('safeNext – bez open redirect-a', () => {
  it('dozvoljava interne putanje', () => expect(safeNext('/invite/ABCDEFGH')).toBe('/invite/ABCDEFGH'));
  it('odbija spoljne i protokol-relativne', () => {
    expect(safeNext('https://evil.example')).toBeNull();
    expect(safeNext('//evil.example')).toBeNull();
    expect(safeNext(undefined)).toBeNull();
  });
});

describe('detectLang (P26)', () => {
  it('sačuvan izbor ima prednost', () => expect(detectLang('en', ['sr-RS'])).toBe('en'));
  it('srpski za sr/hr/bs/sh/cnr', () => {
    for (const l of ['sr-Latn-RS', 'hr-HR', 'bs', 'sh', 'cnr-ME']) expect(detectLang(null, [l])).toBe('sr');
  });
  it('inače engleski', () => expect(detectLang(null, ['de-DE', 'fr'])).toBe('en'));
});

describe('kod pozivnice', () => {
  it('formatira dok se kuca', () => {
    expect(formatCode('abcd')).toBe('ABCD');
    expect(formatCode('abcde')).toBe('ABCD-E');
    expect(formatCode('ab cd-ef gh ij')).toBe('ABCD-EFGH');
  });
  it('normalizuje za API', () => expect(normalizeCode('abcd-efgh')).toBe('ABCDEFGH'));
});

describe('ostalo', () => {
  it('inicijali', () => {
    expect(initials('Marko Ilić')).toBe('MI');
    expect(initials('Ana')).toBe('A');
    expect(initials('  Jovan  Petar Ristić ')).toBe('JR');
  });
  it('kod greške iz odgovora API-ja', () => {
    expect(errorCode(new HttpErrorResponse({ status: 0 }))).toBe('NETWORK');
    expect(
      errorCode(
        new HttpErrorResponse({ status: 409, error: { error: { code: 'EMAIL_TAKEN', message: 'x' } } }),
      ),
    ).toBe('EMAIL_TAKEN');
    expect(errorCode(new HttpErrorResponse({ status: 502, error: '<html>' }))).toBe('INTERNAL');
  });
  it('datum bez godine u tekućoj godini', () => {
    const now = new Date('2026-12-01T10:00:00Z');
    expect(shortDate('2026-12-08T10:00:00Z', 'en', now)).toBe('8 Dec');
    expect(shortDate('2025-12-08T10:00:00Z', 'en', now)).toBe('8 Dec 2025');
  });
});
