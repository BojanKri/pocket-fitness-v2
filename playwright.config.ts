import { defineConfig, devices } from '@playwright/test';

/** E2E nad lokalnim dev stekom (`npm run dev` mora da radi). */
export default defineConfig({
  testDir: 'apps/web/e2e',
  outputDir: '.data/e2e-results',
  timeout: 60_000,
  fullyParallel: false,
  reporter: [['list']],
  use: {
    baseURL: process.env.BASE_URL ?? 'http://localhost:4200',
    locale: 'sr-RS',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'mobile-360', use: { ...devices['Pixel 5'], viewport: { width: 360, height: 780 } } },
    { name: 'mobile-390', use: { ...devices['iPhone 13'], browserName: 'chromium' } },
    // Tablet: samo "dan trenera" i "dan klijenta" (Faza 6).
    {
      name: 'tablet-768',
      testMatch: /phase6\.spec\.ts/,
      use: { ...devices['iPad Mini'], browserName: 'chromium', viewport: { width: 768, height: 1024 } },
    },
  ],
});
