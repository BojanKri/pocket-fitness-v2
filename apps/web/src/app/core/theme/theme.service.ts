import { Injectable, signal } from '@angular/core';
import type { Theme } from '@pf/contracts';

const STORAGE_KEY = 'pf.theme';

/** Svetla/tamna tema: izbor korisnika ili podešavanje telefona (SYSTEM). */
@Injectable({ providedIn: 'root' })
export class ThemeService {
  private readonly media = window.matchMedia('(prefers-color-scheme: dark)');
  readonly theme = signal<Theme>((localStorage.getItem(STORAGE_KEY) as Theme | null) ?? 'SYSTEM');
  readonly isDark = signal(false);

  constructor() {
    this.media.addEventListener('change', () => this.apply());
    this.apply();
  }

  set(theme: Theme) {
    this.theme.set(theme);
    localStorage.setItem(STORAGE_KEY, theme);
    this.apply();
  }

  private apply() {
    const t = this.theme();
    const dark = t === 'DARK' || (t === 'SYSTEM' && this.media.matches);
    this.isDark.set(dark);
    document.documentElement.classList.toggle('pf-dark', dark);
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#0B0B0C' : '#FFFFFF');
  }
}
