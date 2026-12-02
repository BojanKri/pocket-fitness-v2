import { HttpClient } from '@angular/common/http';
import { Injectable, inject, isDevMode } from '@angular/core';
import {
  provideTransloco,
  TranslocoService,
  type Translation,
  type TranslocoLoader,
} from '@jsverse/transloco';
import type { Locale } from '@pf/contracts';

export const LANGS: readonly Locale[] = ['sr', 'en'];
const STORAGE_KEY = 'pf.lang';

@Injectable({ providedIn: 'root' })
class HttpLoader implements TranslocoLoader {
  private readonly http = inject(HttpClient);
  getTranslation(lang: string) {
    return this.http.get<Translation>(`/i18n/${lang}.json`);
  }
}

/** Jezik telefona (P26): srpski za sr/hr/bs/sh/cnr, inače engleski. Izbor gosta pamti se lokalno. */
export function detectLang(
  saved: string | null = localStorage.getItem(STORAGE_KEY),
  languages: readonly string[] = navigator.languages?.length ? navigator.languages : [navigator.language],
): Locale {
  if (saved === 'sr' || saved === 'en') return saved;
  return languages.some((l) => /^(sr|hr|bs|sh|cnr)\b/i.test(l)) ? 'sr' : 'en';
}

export function rememberLang(lang: Locale) {
  localStorage.setItem(STORAGE_KEY, lang);
}

export function deviceTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Belgrade';
  } catch {
    return 'Europe/Belgrade';
  }
}

export const provideI18n = () =>
  provideTransloco({
    config: {
      availableLangs: [...LANGS],
      defaultLang: detectLang(),
      fallbackLang: 'en',
      reRenderOnLangChange: true,
      prodMode: !isDevMode(),
      missingHandler: { useFallbackTranslation: true },
    },
    loader: HttpLoader,
  });

/** Postavlja jezik i učitava prevod pre prikaza (app initializer). */
export async function setLang(transloco: TranslocoService, lang: Locale) {
  transloco.setActiveLang(lang);
  document.documentElement.lang = lang;
  await new Promise<void>((resolve) =>
    transloco.load(lang).subscribe({ complete: () => resolve(), error: () => resolve() }),
  );
}
